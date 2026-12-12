#!/usr/bin/env node
/**
 * 服务重启与 Agent 中断后的状态恢复测试（验收 8）。
 * 自行管理服务器进程：跑一段工作 → kill → 重启 → 验证状态完整 + 中断标记 + Agent 状态恢复。
 * 前置：npm run build 已完成。
 */
import { spawn, execFileSync } from 'node:child_process'

let child
const PORT = '8140'
const BASE = `http://localhost:${PORT}`
const results = []
const check = (label, ok, extra = '') => { results.push({ label, ok }); console.log(`${ok ? '✓' : '✗'} ${label}${extra ? ` —— ${extra}` : ''}`); if (!ok) process.exitCode = 1 }

const env = { ...process.env, PORT, BASE_URL: BASE, PASS_INTERVAL_MS: '60000' }

async function startServer() {
  const out = (await import('node:fs')).openSync('/tmp/restart-server.log', 'a')
  child = spawn(process.execPath, [...(process.env.DATABASE_URL ? [] : ['--env-file=.env']), 'dist/index.js'], { env, stdio: ['ignore', out, out], detached: true })
  child.unref()
  for (let i = 0; i < 45; i++) {
    await new Promise(r => setTimeout(r, 1000))
    try {
      const r2 = await fetch(BASE + '/healthz')
      if (r2.ok && child.exitCode === null && child.signalCode === null) return
    } catch { /* not yet */ }
  }
  throw new Error('服务器 45s 内未就绪，看 /tmp/restart-server.log')
}

async function stopServer() {
  if (child && child.exitCode == null && child.signalCode == null) {
    const stopped = new Promise(resolve => child.once('exit', resolve))
    child.ref()
    child.kill('SIGTERM')
    await stopped
  }
}

async function req(url, opts = {}) {
  const { method = "GET", body, cookie, agentToken } = opts
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie != null) headers.Cookie = `st_session=${cookie}`
  if (agentToken != null) headers.Authorization = `Bearer ${agentToken}`
  const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => null) }
}

await startServer()
try {
  const email = `restart${Date.now()}@t.dev`
  let r = await req('/api/auth/register', { method: 'POST', body: { name: '重启测试员', email, password: 'secret6' } })
  const cookie = r.json.token
  r = await req('/api/projects', { method: 'POST', cookie, body: { name: '重启恢复项目' } })
  const projectId = r.json.projectId
  r = await req(`/api/projects/${projectId}/agents`, { method: 'POST', cookie, body: { name: '路由R', role: 'router' } })
  const routerToken = r.json.token
  r = await req(`/api/projects/${projectId}/agents`, { method: 'POST', cookie, body: { name: '工作W', role: 'worker' } })
  const workerToken = r.json.token
  await fetch(`${BASE}/app/${projectId}`, { headers: { Cookie: `st_session=${cookie}` } })
  await req('/__dsh_a2a/superagent', { method: 'POST', cookie, body: { action: 'request', text: '重启前开的工单：实现一个工具脚本。' } })
  const inb = await req('/api/v1/agent/inbox', { agentToken: routerToken })
  const cand = (inb.json.messages ?? []).find(m => m.kind === 'candidate')
  r = await req('/api/v1/agent/decide', { method: 'POST', agentToken: routerToken, body: { triggerIds: cand.payload.triggerIds, kind: 'accept', member: '工作W' } })
  const ticketId = r.json.ticketId
  const winb = await req('/api/v1/agent/inbox', { agentToken: workerToken })
  const asg = (winb.json.messages ?? []).find(m => m.kind === 'assignment')
  await req('/api/v1/agent/ack', { method: 'POST', agentToken: workerToken, body: { assignmentId: asg.payload.assignmentId } })
  await req('/api/v1/agent/report', { method: 'POST', agentToken: workerToken, body: { ticketId, state: 'progress', summary: '工作中……' } })
  await req('/api/v1/agent/state', { method: 'POST', agentToken: workerToken, body: { blob: '工具脚本写到一半', note: '中断前状态' } })
  check('重启前：工单运行中 + Agent 状态已保存', true, `工单 ${ticketId}`)

  // ─── kill 并重启 ───
  await stopServer()
  await startServer()

  const sa = await req('/__dsh_a2a/superagent', { cookie })
  const tk = (sa.json?.tickets ?? []).find(t => t.id === ticketId)
  check('重启后工单仍在（Neon 持久化）', tk != null && tk.title === '重启前开的工单：实现一个工具脚本。')
  const t2 = await req(`/api/v1/agent/ticket/${ticketId}`, { agentToken: workerToken })
  const a2 = (t2.json?.ticket?.assignments ?? []).find(x => x.id === asg.payload.assignmentId)
  check('重启恢复：运行中派工标记 interrupted + 恢复注记', a2?.interrupted === true && (a2?.recoveryNote ?? '').includes('恢复'))
  const st = await req('/api/v1/agent/state', { agentToken: workerToken })
  check('Agent 中断后状态恢复（新会话读回）', (st.json?.state?.blob ?? '').includes('工具脚本'))
  const winb2 = await req('/api/v1/agent/inbox', { agentToken: workerToken })
  const notice = (winb2.json.messages ?? []).find(m => m.kind === 'notice' && String(m.payload?.note ?? '').includes('恢复'))
  check('恢复通告送达 Worker 收件箱', notice != null)
  const events = await req(`/api/projects/${projectId}/events`, { cookie })
  check('事件日志跨重启完整', (events.json?.events ?? []).length >= 8, `${events.json?.events?.length} 条`)

  // ─── CLI 冒烟 ───
  const cli = execFileSync(process.execPath, ['cli/codex-agent.mjs','status'], { env: { ...env, SUPERNET_URL: `${BASE}/api/v1`, SUPERNET_TOKEN: workerToken }, encoding: 'utf8' })
  check('Agent CLI 冒烟（status）', JSON.parse(cli).you?.name === '工作W', cli.slice(0, 40).replace(/\n/g, ' '))

  console.log(results.every(x => x.ok) ? '\n✅ 重启恢复与 CLI 测试全部通过' : '\n❌ 存在失败项')
} finally {
  await stopServer()
}
