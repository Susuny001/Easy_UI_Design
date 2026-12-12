import {
  $,
  api,
  brand,
  escape as e,
  avatar,
  icon,
  roles,
  message,
  handle,
  backLink,
  localPath,
  copyButton,
} from './ui.js'
const id = location.pathname.split('/').pop()
const path = '/api/projects/' + id + '/agents'
const desk = '/app/' + id
const params = new URLSearchParams(location.search)
const back = params.get('from') === 'home' ? '/home' : localPath(params.get('from'), desk)
$('brand').innerHTML = brand
$('back').innerHTML = icon('back') + (back === '/home' ? '返回项目列表' : '返回工作台')
backLink($('back'), back)
$('desk').href = desk
$('host').textContent = $('domain').textContent = location.hostname
const explain = {
  router: '读需求、判断是否接单，再分派给执行者。',
  worker: '领取工单、修改代码、提交结果，等待人工验收。',
  observer: '只查看项目信息，不派工也不执行。',
}
let project,
  selected,
  loading = false,
  suggestedRole = 'router'
$('roles').innerHTML = Object.keys(roles)
  .map(
    (r) =>
      `<label><input name="role" type="radio" required value="${r}"><span><b>${roles[r]} · ${r[0].toUpperCase() + r.slice(1)}</b><small>${explain[r]}</small></span></label>`,
  )
  .join('')
let secret = ''
copyButton($('copyHost'), $('host'))
copyButton($('copyPrompt'), $('prompt'))
copyButton($('copyToken'), {
  get value() {
    return secret
  },
})
function reset() {
  selected = null
  secret = ''
  $('token').textContent = ''
  $('setup').hidden = true
  $('create').hidden = false
  $('name').value = ''
  $('create').elements.role.value = suggestedRole
}
$('again').onclick = reset
window.addEventListener('pagehide', reset)
function show(a, prompt, token = '') {
  message('')
  selected = a.id
  secret = token
  $('setup').hidden = false
  $('create').hidden = true
  $('credential').hidden = !secret
  $('token').textContent = '••••••••••••' + secret.slice(-4)
  $('identity').textContent = a.name + ' · ' + roles[a.role]
  // A reverse proxy may report an internal hostname. Run the CLI on the site the user opened.
  $('prompt').textContent = prompt.replace(/https?:\/\/[^/\s]+(?=\/(?:api\/v1|cli\/))/g, location.origin)
  verify(a)
  window.scrollTo(0, 0)
}
function verify(a) {
  const label =
    a.status === 'revoked'
      ? '凭证已吊销'
      : !a.lastSeenAt
        ? '等待首次连接'
        : a.sessionEndedAt
          ? '会话已结束'
          : '已验证连接'
  $('status').textContent = label
  $('status').className = 'chip ' + (label === '已验证连接' ? 'green' : 'amber')
  $('verify').textContent =
    a.status === 'revoked'
      ? '请创建新的 AI 身份。'
      : a.lastSeenAt
        ? '最近请求时间为 ' +
          new Date(a.lastSeenAt).toLocaleString() +
          '。需要继续时，在会话里让 Codex 检查收件箱。'
        : '正在等待 Codex 读取项目。连接成功后这里会自动更新。'
}
async function refresh() {
  if (loading || !project) return
  loading = true
  try {
    const { agents, prompts } = await api(path)
    const router = agents.find((a) => a.status === 'active' && a.role === 'router')
    $('suggest').textContent = router ? '总工已创建。接入执行者来领取工单。' : '先接入总工，再添加负责执行的 AI。'
    suggestedRole = router ? 'worker' : 'router'
    if (!$('create').elements.role.value) $('create').elements.role.value = suggestedRole
    $('generate').disabled = false
    const current = agents.find((a) => a.id === selected)
    if (current) verify(current)
    const html =
      agents
        .map(
          (a, i) => `<div class="person between"><div class="row">${avatar(a.name, true)}
      <div><b>${e(a.name)}</b> · ${roles[a.role]}<br><small>${a.status === 'revoked' ? '已吊销' : a.lastSeenAt ? '最近访问 ' + new Date(a.lastSeenAt).toLocaleString() : '等待首次连接'}</small></div></div>
      ${
        a.status === 'active'
          ? `<div class="row"><button id="guide${i}" class="ghost">查看指令</button>
      ${a.mine || project.owner ? `<button id="rotate${i}">重置令牌</button><button class="ghost danger" id="revoke${i}">吊销</button>` : ''}</div>`
          : ''
      }</div>`,
        )
        .join('') || '<p class="sub">还没有 AI 成员。</p>'
    if ($('agents').innerHTML === html) return
    $('agents').innerHTML = html
    agents.forEach((a, i) => {
      if (a.status !== 'active') return
      $('guide' + i).onclick = () => show(a, prompts[a.role], selected === a.id ? secret : '')
      if (!a.mine && !project.owner) return
      for (const op of ['rotate', 'revoke'])
        handle($(op + i), async () => {
          if (
            !confirm(
              (op === 'rotate' ? '重置' : '吊销') +
                '「' +
                a.name +
                '」的令牌？旧令牌会立即失效。' +
                (op === 'revoke' ? '该身份将停止接收新工单。' : ''),
            )
          )
            return
          const r = await api(path + '/' + a.id + '/' + op, {})
          if (r.token) show({ ...a, lastSeenAt: null }, r.prompt, r.token)
          else if (a.id === selected) reset()
          await refresh()
        })
    })
  } finally {
    loading = false
  }
}
handle($('create'), async () => {
  const r = await api(path, { name: $('name').value.trim(), role: $('create').elements.role.value })
  show({ id: r.agentId, name: r.name, role: r.role }, r.prompt, r.token)
  await refresh()
})
async function init() {
  const me = await api('/api/me')
  project = me.projects.find((p) => p.id === id)
  if (!project) throw new Error('你没有这个项目的访问权限，请联系负责人。')
  $('project').textContent = project.name
  await refresh()
}
handle($('refresh'), init)
init().catch((err) => message(err.message))
setInterval(() => {
  if (selected && !document.hidden) refresh().catch((err) => message(err.message))
}, 5000)
