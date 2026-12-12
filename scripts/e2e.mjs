#!/usr/bin/env node
/**
 * 端到端验收测试：覆盖九项验收要求。
 * 前提：本地服务器已启动（npm start / node dist/index.js，PORT=8123）。
 * 运行：node --env-file=.env scripts/e2e.mjs
 */
const BASE = process.env.E2E_BASE ?? 'http://localhost:8123'
const WEB = BASE
const results = []
const section = name => { console.log(`\n━━━ ${name} ━━━`); results.push({ name, checks: [] }) }
const check = (label, ok, extra = '') => {
  const s = results[results.length - 1]
  s.checks.push({ label, ok })
  console.log(`${ok ? '✓' : '✗'} ${label}${extra ? ` —— ${extra}` : ''}`)
  if (!ok) process.exitCode = 1
}

const jar = new Map()
async function req(url, { method = 'GET', body, auth, agentToken, project } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth != null) { headers.Cookie = `st_session=${auth}` }
  if (project) headers['X-Project-Id'] = project
  if (agentToken != null) headers.Authorization = `Bearer ${agentToken}`
  const res = await fetch(url.startsWith('http') ? url : BASE + url, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie != null) {
    const m = /st_session=([^;]+)/.exec(setCookie)
    if (m != null) jar.set(auth ?? 'anon', m[1])
  }
  let json = null
  try { json = await res.json() } catch { /* empty */ }
  return { status: res.status, json }
}
const H = jar // 会话令牌池

async function main() {
  // ─── 1. 多人账号注册与项目 ───
  section('多人账号注册与项目邀请')
  const aliceEmail = `alice${Date.now()}@test.dev`
  const r1 = await req(WEB + '/api/auth/register', { method: 'POST', body: { name: 'Alice', email: aliceEmail, password: 'secret6' } })
  check('注册属主 Alice', r1.json?.ok === true, '')
  const alice = r1.json.token
  const p1 = await req(WEB + '/api/projects', { method: 'POST', auth: alice, body: { name: '协作平台验收项目', description: 'e2e 验收' } })
  check('创建项目', p1.json?.ok === true, p1.json?.projectId?.slice(0, 8))
  const projectId = p1.json.projectId

  const invite = await req(WEB + `/api/projects/${projectId}/invites`, { method: 'POST', auth: alice, body: { kind: 'human', role: 'human' } })
  check('生成人类邀请码', typeof invite.json?.code === 'string')
  const bobEmail = `bob${Date.now()}@test.dev`
  const r2 = await req(WEB + '/api/auth/register', { method: 'POST', body: { name: 'Bob', email: bobEmail, password: 'secret6' } })
  const bob = r2.json.token
  const joinR = await req(WEB + `/api/invites/${invite.json.code}/join`, { method: 'POST', auth: bob })
  check('Bob 用邀请码加入项目', joinR.json?.ok === true)
  const members = await req(WEB + `/api/projects/${projectId}/members`, { auth: alice })
  check('成员表包含 Alice 与 Bob', (members.json?.members ?? []).filter(m => m.kind === 'human').length === 2)

  // ─── 2. AI 成员身份与凭证 ───
  section('AI 独立身份与接入凭证生成')
  const routerCreate = await req(WEB + `/api/projects/${projectId}/agents`, { method: 'POST', auth: alice, body: { name: '总工GLM', role: 'router' } })
  check('创建 Router AI 成员（含一次性凭证与接入提示词）', routerCreate.json?.ok === true && typeof routerCreate.json?.token === 'string' && routerCreate.json.prompt.includes('Authorization'))
  const routerToken = routerCreate.json.token
  check('接入指令不泄露令牌', !routerCreate.json.prompt.includes(routerToken) && routerCreate.json.prompt.includes('SUPERNET_TOKEN'))
  const workerCreate = await req(WEB + `/api/projects/${projectId}/agents`, { method: 'POST', auth: bob, body: { name: '工匠GLM', role: 'worker' } })
  check('创建 Worker AI 成员', workerCreate.json?.ok === true)
  const workerToken = workerCreate.json.token
  check('两个 AI 有独立凭证', routerToken !== workerToken)

  // ─── 3. AI 公网接入（heartbeat + overview + 讨论） ───
  section('Codex Cloud 公网接入（两个独立 AI）')
  const hb1 = await req(WEB + '/api/v1/agent/heartbeat', { method: 'POST', agentToken: routerToken, body: { session: 'started' } })
  check('Router 心跳/会话开始', hb1.json?.ok === true, `角色 ${hb1.json?.role}`)
  const hb2 = await req(WEB + '/api/v1/agent/heartbeat', { method: 'POST', agentToken: workerToken, body: { session: 'started' } })
  check('Worker 心跳/会话开始', hb2.json?.ok === true)
  const ov = await req(WEB + '/api/v1/agent/overview', { agentToken: workerToken })
  check('Worker 读取项目概览（规则/成员/上下文）', ov.json?.ok === true && ov.json?.members?.length >= 4, `${ov.json?.members?.length} 名成员`)
  const badT = await req(WEB + '/api/v1/agent/overview', { agentToken: 'sat_invalid_token_x' })
  check('无效令牌被拒绝（401）', badT.status === 401)

  const m1 = await req(WEB + '/api/v1/agent/message', { method: 'POST', agentToken: routerToken, body: { text: '大家好，我是总工。有需求请直接提，我来评估派工。' } })
  check('Router 参与讨论（A2A 消息）', m1.json?.ok === true, `线程 ${m1.json?.thread}`)
  const m2 = await req(WEB + '/api/v1/agent/message', { method: 'POST', agentToken: workerToken, body: { text: '收到，我是工匠。我这边可以执行实现类工单，会随时上报。' } })
  check('Worker 参与讨论（A2A 消息）', m2.json?.ok === true)

  // ─── 4. Router–Worker 任务生命周期 ───
  section('Router–Worker 工单生命周期')
  // 人类提需求（经工作台控制面）
  // 先把会话的 active_project 设好：打开 /app/:projectId 页面
  const shell = await fetch(WEB + `/app/${projectId}`, { headers: { Cookie: `st_session=${alice}` } })
  check('工作台绑定项目且不暴露会话令牌', shell.status === 200 && await shell.text().then(html => html.includes(projectId) && !html.includes(alice)))
  const submit = await req(WEB + '/__dsh_a2a/superagent', { method: 'POST', auth: alice, body: { action: 'request', text: '请给项目写一个 README.md 并提交 PR。' } })
  check('人类提需求（触发入库）', submit.json?.ok === true)
  const state1 = await req(WEB + '/__dsh_a2a/state', { auth: alice })
  check('工作台 state 渲染画布/成员', state1.json?.canvas?.teams?.length === 1 && state1.json?.sessions?.length >= 4)

  // Router 收候选卡并决定
  const group = {type:'create-team',name:'开发组',ids:state1.json.sessions.filter(m=>m.id.startsWith('agent:')).map(m=>m.id)}
  const grouped=await req('/__dsh_a2a/canvas',{auth:alice,project:projectId,method:'POST',body:group})
  const canvas=(await req('/__dsh_a2a/state',{auth:bob,project:projectId})).json.canvas
  check('团队编排保存后其他成员可读', grouped.json.ok && canvas.teams.find(t=>t.name===group.name)?.members.length===2)

  const inb1 = await req(WEB + '/api/v1/agent/inbox', { agentToken: routerToken })
  check('A2A 讨论投递同伴，同时避免给发送者回送', inb1.json.messages.some(m=>m.kind==='message' && m.payload.actor==='工匠GLM') && !inb1.json.messages.some(m=>m.kind==='message'&&m.payload.actor==='总工GLM'))
  const candidates = (inb1.json?.messages ?? []).filter(m => m.kind === 'candidate')
  check('Router 收到候选卡', candidates.length >= 1, `${candidates.length} 张`)
  const cand = candidates[candidates.length - 1]
  const triggerIds = cand.payload?.triggerIds ?? []
  check('候选卡包含原始需求', cand.payload.triggers[0].text.includes('README.md'))
  const tryDecide = agentToken => req(WEB + '/api/v1/agent/decide', { method: 'POST', agentToken, body: {triggerIds, kind:'accept'} })
  check('Worker 不得自行派工', (await tryDecide(workerToken)).status === 403)
  const dec = await req(WEB + '/api/v1/agent/decide', { method: 'POST', agentToken: routerToken, body: { triggerIds, kind: 'accept', member: '工匠GLM', title: '编写 README.md', scope: '编写 README 并开 PR', reason: '明确的文档需求' } })
  check('Router 决定接单并指派 Worker', dec.json?.ok === true, `工单 ${dec.json?.ticketId}`)
  const ticketId = dec.json.ticketId
  check('重复决定不会重开工单', (await tryDecide(routerToken)).json.ok === false)

  // Worker 收派工卡并认领
  const inb2 = await req(WEB + '/api/v1/agent/inbox', { agentToken: workerToken })
  const assignments = (inb2.json?.messages ?? []).filter(m => m.kind === 'assignment')
  check('Worker 收到派工卡', assignments.length >= 1)
  const asg = assignments[assignments.length - 1]
  const ack = await req(WEB + '/api/v1/agent/ack', { method: 'POST', agentToken: workerToken, body: { assignmentId: asg.payload?.assignmentId } })
  check('Worker 认领派工（running）', ack.json?.ok === true)

  const inbox = async agentToken => (await req('/api/v1/agent/inbox', {agentToken})).json.messages
  check('认领后派工卡已读', !(await inbox(workerToken)).some(m => m.id === asg.id))
  const rep1 = await req(WEB + '/api/v1/agent/report', { method: 'POST', agentToken: workerToken, body: { ticketId, state: 'progress', summary: '已克隆仓库，正在编写 README。' } })
  check('Worker 上报 progress', rep1.json?.ok === true)
  const rep2 = await req(WEB + '/api/v1/agent/report', { method: 'POST', agentToken: workerToken, body: { ticketId, state: 'blocked', summary: '需要确认目标分支', question: 'PR 应该发到 main 还是 docs 分支？' } })
  check('Worker blocked 并发起人工决策请求', rep2.json?.ok === true)

  // 人工面板：待你处理 + 回答
  const saView = await req(WEB + '/__dsh_a2a/superagent', { auth: alice })
  const tk = (saView.json?.tickets ?? []).find(t => t.id === ticketId)
  check('面板工单呈待人工（answer/blocked）', tk != null && (tk.attention != null || tk.stage?.stage === 'person'), JSON.stringify(tk?.stage))
  const ansr = await req(WEB + '/__dsh_a2a/superagent', { method: 'POST', auth: alice, body: { action: 'answer', ticket_id: ticketId, text: '发到 main 分支。' } })
  check('人类回答人工决策', ansr.json?.ok === true)

  check('回复送达指定执行者', (await inbox(workerToken)).some(m => m.kind === 'input' && m.payload.text === '发到 main 分支。'))
  const fin = await req(WEB + '/api/v1/agent/report', { method: 'POST', agentToken: workerToken, body: { ticketId, state: 'ready', summary: 'README 完成，PR #12 已开：https://github.com/demo/repo/pull/12' } })
  check('Worker 提交结果（ready 待验收）', fin.json?.ok === true)
  const bind = await req(WEB + '/api/v1/agent/bind-thread', { method: 'POST', agentToken: workerToken, body: { ticketId, thread: 'gh:demo/repo#12', own: true } })
  check('Worker 绑定 PR 线程（工单跟随 PR）', bind.json?.ok === true)

  const panel = async (auth=alice, project=projectId) => (await req('/__dsh_a2a/superagent', {auth, project})).json
  const post = async (action,body={}) => (await req('/__dsh_a2a/superagent', {method:'POST',auth:alice,project:projectId,body:{action,...body}})).json
  const waiting = (await panel()).tickets.find(t=>t.id===ticketId)
  check('绑定的 PR 未合并时保留待验收工单', !waiting.ended && waiting.stage.action === 'review')
  check('过期交付不能被误验收', (await post('approve',{ticket_id:ticketId,reportAt:'stale'})).ok === false)

  // ─── 5. 事件驱动与监控 ───
  section('事件驱动与运行监控')
  const eventsR = await req(WEB + `/api/projects/${projectId}/events`, { auth: alice }).catch(() => ({ status: 404, json: null }))
  check('领域事件接口可用', eventsR.json?.events?.length >= 1, `status ${eventsR.status}`)
  // 通过 state 侧写检查 activity 存在
  const st2 = await req(WEB + '/__dsh_a2a/state', { auth: alice })
  check('活动环有事件记录', (st2.json?.activity ?? []).length >= 3, `${st2.json?.activity?.length} 条`)

  // ─── 6. GitHub 协作（webhook） ───
  section('GitHub 仓库协作（Webhook）')
  const ghBind = await req(WEB + `/api/projects/${projectId}/github`, { method: 'POST', auth: alice, body: { repo: 'demo/repo' } })
  check('绑定 GitHub 仓库', ghBind.json?.ok === true)
  const secret = ghBind.json.secret
  const hookPath = ghBind.json.webhookUrl
  const issueBody = JSON.stringify({ action: 'opened', issue: { number: 5, title: 'Bug: 登录后空白', body: '重现步骤…', html_url: 'https://github.com/demo/repo/issues/5', state: 'open' }, sender: { login: 'alice', type: 'User' } }, null, 2) + '\n'
  const { createHmac } = await import('node:crypto')
  const sig2 = 'sha256=' + createHmac('sha256', secret).update(issueBody).digest('hex')
  const headers = { 'Content-Type': 'application/json', 'X-GitHub-Event': 'issues', 'X-GitHub-Delivery': 'e2e-1-' + Date.now(), 'X-Hub-Signature-256': sig2 }
  const deliver = body => fetch(WEB+hookPath,{method:'POST',headers,body})
  check('签名后更改原始请求体会被拒绝', (await deliver(issueBody.trim())).status===401)
  const gh1 = await deliver(issueBody)
  const gh1j = await gh1.json()
  check('Issue opened 事件验签入库并转触发', gh1.status === 200 && gh1j?.triggers >= 1)
  check('同一个 GitHub delivery 只处理一次', (await (await deliver(issueBody)).json()).deduped===true)
  const inb3 = await req(WEB + '/api/v1/agent/inbox', { agentToken: routerToken })
  const ghCandidates = (inb3.json?.messages ?? []).filter(m => m.kind === 'candidate' && m.payload.thread === 'gh:demo/repo#5' && m.payload.triggers[0].text.includes('登录后空白'))
  check('Router 收到 GitHub 事件候选卡', ghCandidates.length >= 1)
  // PR 合并 → threadClosed → 工单收尾
  const prBody = JSON.stringify({ action: 'closed', pull_request: { number: 12, title: 'docs: README', html_url: 'x', state: 'closed', merged: true }, sender: { login: 'worker-bot', type: 'User' } })
  const sig3 = 'sha256=' + createHmac('sha256', secret).update(prBody).digest('hex')
  const gh2 = await fetch(WEB + hookPath, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': 'pull_request', 'X-GitHub-Delivery': 'e2e-2-' + Date.now(), 'X-Hub-Signature-256': sig3 }, body: prBody })
  check('PR merged 事件送达', gh2.status === 200)
  const saAfter = await req(WEB + '/__dsh_a2a/superagent', { auth: alice })
  const endedTickets = (saAfter.json?.tickets ?? []).filter(t => t.ended != null)
  check('PR 关闭驱动工单收尾（merged）', endedTickets.some(t => t.id === ticketId && t.ended.outcome === 'merged'), `${endedTickets.length} 张已结束`)

  const accept = async payload => (await req('/api/v1/agent/decide', {method:'POST',agentToken:routerToken,body:{triggerIds:payload.triggerIds,kind:'accept',member:'工匠GLM'}})).json.ticketId
  const issue = await accept(ghCandidates[0].payload)
  const job = (await inbox(workerToken)).find(m => m.kind === 'assignment' && m.payload.ticketId===issue)
  await req('/api/v1/agent/ack',{method:'POST',agentToken:workerToken,body:{assignmentId:job.payload.assignmentId}})
  await req('/api/v1/agent/report',{method:'POST',agentToken:workerToken,body:{ticketId:issue,state:'ready',summary:'已修复'}})
  const reportAt = (await panel()).tickets.find(t=>t.id===issue).latestReport.at
  await post('approve',{ticket_id:issue,reportAt})
  check('人工验收通过并归档', (await panel()).tickets.find(t=>t.id===issue).ended?.outcome === 'approved')

  section('项目切换、暂停和人工干预')
  const another = (await req('/api/projects',{method:'POST',auth:alice,body:{name:'第二个项目'}})).json.projectId
  await fetch(WEB+'/app/'+another,{headers:{Cookie:`st_session=${alice}`}})
  check('第二个标签页不会篡改第一个项目上下文', (await panel(alice,another)).tickets.length===0 && (await panel()).tickets.length===2)
  check('项目头不能绕过成员校验', !(await panel(bob,another))?.tickets)
  await post('settings',{settings:{paused:true}})
  await post('request',{text:'暂停时提交'})
  check('暂停期间只排队', !(await inbox(routerToken)).some(m=>m.kind==='candidate'))
  await post('settings',{settings:{paused:false}})
  const pending = (await inbox(routerToken)).find(m=>m.kind==='candidate')
  check('恢复接单自动投递',pending?.payload.triggers[0].text==='暂停时提交')
  const stopId = await accept(pending.payload)
  await post('stop',{ticket_id:stopId,reason:'取消需求'})
  check('人工停止指定工单', (await panel()).tickets.find(t=>t.id===stopId).ended?.outcome==='stopped')
  check('已停止的工单不会留在执行者待办中', !(await inbox(workerToken)).some(m=>m.kind==='assignment' && m.payload.ticketId===stopId))

  const otherRouter = (await req(`/api/projects/${projectId}/agents`,{method:'POST',auth:alice,body:{name:'替班总工',role:'router'}})).json.token
  await post('request',{text:'换班时的需求'})
  const before = (await inbox(routerToken)).find(m=>m.kind==='candidate')
  await post('settings',{settings:{router:'替班总工'}})
  const monitor=await req('/__dsh_a2a/monitor',{auth:alice,project:projectId})
  check('监控提示未连接的新总工', monitor.json.health.some(h=>h.session==='替班总工')&&monitor.json.events.length>0)

  const moved = (await inbox(otherRouter)).find(m=>m.kind==='candidate')
  check('切换总工后原需求交接，旧卡清除', moved?.payload.triggerIds[0] === before.payload.triggerIds[0] && !(await inbox(routerToken)).some(m=>m.id===before.id))
  const invalid = await req('/api/v1/agent/decide',{method:'POST',agentToken:routerToken,body:{triggerIds:before.payload.triggerIds,kind:'ignore'}})
  check('旧总工不能决定已交接的需求', invalid.json.ok===false)
  const afterConnect=await req('/__dsh_a2a/monitor',{auth:alice,project:projectId})
  check('新总工登录后清除未连接提醒', !afterConnect.json.health.some(h=>h.session==='替班总工'))

  // ─── 7. 状态保存与恢复（Agent 会话） ───
  section('Agent 会话状态保存与恢复')
  const saveState = await req(WEB + '/api/v1/agent/state', { method: 'POST', agentToken: workerToken, body: { blob: 'PR 已开，README 完成；等待验收', note: 'worker session end' } })
  check('Worker 保存会话状态', saveState.json?.ok === true)
  const loadState = await req(WEB + '/api/v1/agent/state', { agentToken: workerToken })
  check('Worker 新会话恢复状态', (loadState.json?.state?.blob ?? '').includes('PR 已开'))
  const exitR = await req(WEB + '/api/v1/agent/exit', { method: 'POST', agentToken: workerToken, body: { note: '本次 Codex Cloud 会话结束' } })
  check('Worker 退出（会话结束上报）', exitR.json?.ok === true)

  // ─── 8. 令牌吊销 ───
  section('凭证吊销')
  const agentsList = await req(WEB + `/api/projects/${projectId}/agents`, { auth: alice })
  const workerAgent = (agentsList.json?.agents ?? []).find(a => a.name === '工匠GLM')
  const rotated = (await req(`/api/projects/${projectId}/agents/${workerAgent.id}/rotate`,{method:'POST', auth:bob})).json.token
  check('重置立即使旧令牌失效', rotated && (await req('/api/v1/agent/state',{agentToken:workerToken})).status===401)
  check('新令牌可恢复原会话状态', (await req('/api/v1/agent/state',{agentToken:rotated})).json.state.blob.includes('README'))
  const revoke = await req(WEB + `/api/projects/${projectId}/agents/${workerAgent.id}/revoke`, { method: 'POST', auth: alice })
  check('吊销 Worker 凭证', revoke.json?.ok === true)
  const afterRevoke = await req(WEB + '/api/v1/agent/overview', { agentToken: rotated })
  check('吊销后原令牌失效（401）', afterRevoke.status === 401)

  // ─── 9. 汇总 ───
  console.log('\n━━━ 验收汇总 ━━━')
  const all = results.flatMap(s => s.checks.map(c => ({ s: s.name, ...c })))
  const failed = all.filter(c => !c.ok)
  console.log(`通过 ${all.length - failed.length}/${all.length} 项检查`)
  for (const f of failed) console.log(`✗ 未通过：[${f.s}] ${f.label}`)
  console.log(failed.length === 0 ? '\n✅ 全部验收通过' : '\n❌ 存在未通过项')
}

await main().catch(err => { console.error('E2E 异常：', err); process.exit(1) })
