// Run against the local API with a disposable test database. No external credentials required.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const url = new URL(process.env.E2E_BASE ?? 'http://127.0.0.1:8123')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Only run this test on a local server')
const range = (n) => Array.from({ length: n }, (_, i) => i)
const batch = (n, fn) => Promise.all(range(n).map(fn))
async function call(path, identity, body) {
  const headers = { 'Content-Type': 'application/json' }
  if (identity?.startsWith('web_')) headers.Cookie = 'st_session=' + identity
  else if (identity) headers.Authorization = 'Bearer ' + identity
  const res = await fetch(new URL(path, url), {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
  })
  const data = await res.json()
  assert(res.ok && data.ok !== false, path + ' failed (' + res.status + '): ' + data.error)
  return data
}

const users = await batch(
  5,
  async (i) =>
    (
      await call('/api/auth/register', null, {
        name: 'User ' + i,
        email: randomUUID() + '@test.invalid',
        password: randomUUID(),
      })
    ).token,
)
const owner = users[0]
const { projectId } = await call('/api/projects', owner, { name: '团队并发测试' })
const project = '/api/projects/' + projectId
await batch(4, async (i) => {
  const { code } = await call(project + '/invites', owner, { kind: 'human' })
  await call('/api/invites/' + code + '/join', users[i + 1], {})
})
const agent = (identity, cmd, body) => call('/api/v1/agent/' + cmd, identity, body)
const [router, ...workers] = await batch(
  10,
  async (i) =>
    (
      await call(project + '/agents', users[i % 5], {
        name: i ? 'Worker ' + i : 'Router',
        role: i ? 'worker' : 'router',
      })
    ).token,
)
await batch(10, async (i) => {
  const token = [router, ...workers][i]
  await agent(token, 'heartbeat', { session: 'started' })
  assert.equal((await agent(token, 'overview')).members.length, 15)
})
const desk = '/__dsh_a2a/superagent'
await batch(9, (i) => call(desk, owner, { action: 'request', text: 'goal ' + (i + 1) }))
const inbox = async (token) => (await agent(token, 'inbox')).messages
const pending = (await inbox(router)).filter((m) => m.kind === 'candidate')
assert.equal(pending.length, 9)
await batch(9, (i) => {
  const { triggers, triggerIds } = pending[i].payload
  return agent(router, 'decide', {
    triggerIds,
    kind: 'accept',
    member: triggers[0].text.replace('goal', 'Worker'),
  })
})
await batch(9, async (i) => {
  const token = workers[i]
  const cards = (await inbox(token)).filter((m) => m.kind === 'assignment')
  assert.equal(cards.length, 1)
  const { assignmentId, ticketId, originText } = cards[0].payload
  assert.equal(originText, 'goal ' + (i + 1))
  await agent(token, 'ack', { assignmentId })
  await agent(token, 'report', { ticketId, state: 'ready', summary: 'delivered ' + originText })
})
const { tickets } = await call(desk, owner)
assert.equal(tickets.length, 9)
assert(
  tickets.every((t) => t.stage.action === 'review' && t.latestReport.summary === 'delivered ' + t.inputs[0].text),
)
await batch(9, (i) =>
  call(desk, owner, { action: 'approve', ticket_id: tickets[i].id, reportAt: tickets[i].latestReport.at }),
)
assert((await call(desk, owner)).tickets.every((t) => t.ended?.outcome === 'approved'))
console.log('通过 5 名人类、1 名总工、9 名执行者的并发接单、交付和验收测试')
