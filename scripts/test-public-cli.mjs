/** 公网 CLI 冒烟：真实下载 CLI → 用新 AI 成员跑 status/inbox/message/state。 */
const BASE = 'https://37pbgeew20guhzamzh7.traesite.cn'
const email = `cli${Date.now()}@t.dev`

async function api(path, { method = 'GET', body, cookie, token } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (cookie != null) headers.Cookie = `st_session=${cookie}`
  if (token != null) headers.Authorization = `Bearer ${token}`
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => null) }
}

// 1. 下载 CLI（走公网）
const cliRes = await fetch(`${BASE}/cli/codex-agent.mjs`)
const cliText = await cliRes.text()
console.log('✓ CLI 公网下载:', cliRes.status, cliText.length, '字节')
await (await import('node:fs/promises')).writeFile('/tmp/codex-agent.mjs', cliText)

// 2. 注册 + 项目 + AI 成员
await api('/api/auth/register', { method: 'POST', body: { name: 'CLI 冒烟员', email, password: 'secret6' } })
const login = await api('/api/auth/login', { method: 'POST', body: { email, password: 'secret6' } })
const cookie = login.json.token
const proj = await api('/api/projects', { method: 'POST', cookie, body: { name: 'CLI 冒烟项目' } })
const pid = proj.json.projectId
await fetch(`${BASE}/app/${pid}`, { headers: { Cookie: `st_session=${cookie}` } })
const agent = await api(`/api/projects/${pid}/agents`, { method: 'POST', cookie, body: { name: '云工匠', role: 'worker' } })
const token = agent.json.token
console.log('✓ 创建 AI 成员「云工匠」:', agent.json.role, '提示词含公网地址:', agent.json.prompt.includes(BASE))

// 3. CLI: status / message / state
const { execSync } = await import('node:child_process')
const env = { ...process.env, SUPERNET_URL: `${BASE}/api/v1`, SUPERNET_TOKEN: token }
const run = args => execSync(`node /tmp/codex-agent.mjs ${args}`, { env, encoding: 'utf8' })
const st = run('status')
console.log('✓ CLI status:', JSON.parse(st).ok === true)
const msg = run('message -- 大家好，我是云工匠，通过公网 CLI 报到。')
console.log('✓ CLI 参与讨论:', JSON.parse(msg).ok === true)
const sv = run('state save -- Codex Cloud 会话结束前保存')
console.log('✓ CLI 保存状态:', JSON.parse(sv).ok === true)
const ld = JSON.parse(run('state load'))
console.log('✓ CLI 恢复状态:', (ld.state?.note ?? '').includes('Codex Cloud'))
console.log('\n✅ 公网 CLI 冒烟全部通过')
