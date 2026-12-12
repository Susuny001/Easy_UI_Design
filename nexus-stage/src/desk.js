import '../../web/shared.css'
import './desk.css'
import {
  $,
  brand,
  icon,
  avatar,
  api,
  roles,
  escape as e,
  message,
  handle,
  copyButton,
  localPath,
  backLink,
} from '../../web/ui.js'
import { mountBoard } from './project-board'

const id = window.__ST_PROJECT__
const root = '/app/' + id
const projectApi = '/api/projects/' + id
const endpoint = '/__dsh_a2a/superagent'
const params = new URLSearchParams(location.search)
const pages = {
  overview: ['grid', '项目总览'],
  tickets: ['list', '需求与工单'],
  review: ['review', '待我处理'],
  chat: ['chat', '项目讨论'],
  team: ['people', '团队成员'],
  canvas: ['flow', '团队画布'],
  github: ['git', 'GitHub 仓库'],
  activity: ['clock', '运行记录'],
  help: ['help', '使用指南'],
}
const tab =
  params.get('mode') === 'plan'
    ? 'canvas'
    : Object.hasOwn(pages, params.get('tab'))
      ? params.get('tab')
      : 'overview'
const current = location.pathname + location.search
const agentLink = '/agent/' + id + '?from=' + encodeURIComponent(current)
const link = (key) => root + '?tab=' + key
const ticketLink = (t) =>
  link('tickets') + '&ticket=' + encodeURIComponent(t.id) + '&from=' + encodeURIComponent(current)
const scope = { 'X-Project-Id': id }
const control = (action, body = {}) => api(endpoint, { action, ...body }, { headers: scope })
const stamp = (iso) =>
  new Date(iso).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const pill = (label, tone) => `<span class="chip ${tone}"><i class="dot"></i>${label}</span>`
const empty = (symbol, title, description, action = '') =>
  `<div class="empty">${icon(symbol)}<h3>${title}</h3><p>${description}</p>${action}</div>`
const btn = (url, symbol, title, style = '') =>
  `<a class="btn ${style}" href="${e(url)}">${icon(symbol)}${title}</a>`
const more = (url, label = '查看全部') => `<a class="inline more" href="${e(url)}">${label}${icon('chevron')}</a>`
let monitor,
  me,
  project,
  data,
  tag,
  reading = false,
  invitationUrl = ''
const active = () => data.agents.filter((a) => a.status === 'active')
const router = () =>
  active().find((a) => a.role === 'router' && a.name === data.settings.router) ??
  active().find((a) => a.role === 'router')
const workers = () => active().filter((a) => a.role === 'worker')
const needs = (t) => !t.ended && t.stage?.stage === 'person'
const pending = () => data.threads.filter((h) => h.key !== 'web:general' && (h.evaluating || h.queued.length))
const requestButton = `<button class="primary" data-request>${icon('plus')}提交需求</button>`
const addAI = btn(agentLink, 'bot', '接入 AI')
const nav = (key) =>
  `<a class="nav-item" ${tab === key ? 'aria-current="page"' : ''} href="${link(key)}">${icon(pages[key][0])}${pages[key][1]}${key === 'review' ? '<span id="count" hidden></span>' : ''}</a>`
function frame() {
  document.title = pages[tab][1] + ' · ' + project.name
  $('app').innerHTML = `<aside class="sidebar">${brand}
    <a class="project" href="/home" title="切换项目"><span class="project-mark">${icon('folder')}</span><strong>${e(project.name)}</strong>${icon('chevron')}</a>
    <button class="ghost" id="menu" aria-controls="navigation" aria-expanded="false" aria-label="展开导航">${icon('menu')}</button>
    <nav id="navigation" aria-label="项目导航">
      <small>工作台</small>${['overview', 'tickets', 'review', 'chat'].map(nav).join('')}
      <small>协作</small>${['team', 'canvas', 'github', 'activity'].map(nav).join('')}
      <a class="nav-item" href="${e(agentLink)}">${icon('bot')}接入 AI</a>
      ${nav('help')}
    </nav>
    <div class="profile">${avatar(me.user.name)}<div><b>${e(me.user.name)}</b><small>${project.owner ? '项目负责人' : '项目成员'}</small></div>
      <button id="logout" class="ghost" title="退出登录" aria-label="退出登录">${icon('logout')}</button></div>
    </aside>
    <div class="surface">
      <header class="bar"><a href="/home" class="inline">${icon('back')}我的项目</a><span>/</span><b>${e(project.name)}</b>
        <div class="spacer"></div><small id="sync"></small><button class="ghost" id="refresh" aria-label="刷新" title="刷新">${icon('refresh')}</button>
      </header>
      <main><div id="msg" hidden role="status"></div>
        <div id="content"><p class="sub">正在同步工单…</p></div>
      </main>
    </div>
    <dialog id="modal"><form id="request">
      <div class="between"><h2>提交需求</h2><button class="ghost" aria-label="关闭" id="close" type="button">${icon('close')}</button></div>
      <p id="notice" class="sub"></p><label for="goal">希望团队完成什么？</label>
      <textarea id="goal" rows="6" required maxlength="12000" placeholder="描述任务范围、交付物和验收标准。例如：修复手机端导航，提交 PR 并附上测试结果。"></textarea>
      <div role="alert" hidden class="msg err" id="error"></div>
      <button class="primary wide">提交给总工 ${icon('arrow')}</button>
    </form></dialog>`
  $('menu').onclick = () => {
    const open = document.querySelector('.sidebar').classList.toggle('expanded')
    $('menu').setAttribute('aria-expanded', String(open))
    $('menu').setAttribute('aria-label', open ? '收起导航' : '展开导航')
    $('menu').innerHTML = icon(open ? 'close' : 'menu')
  }
  handle($('logout'), async () => {
    await api('/api/auth/logout', {})
    location.replace('/login')
  })
  handle($('refresh'), () => {
    if (tab === 'canvas') return location.reload()
    if (protectedView() && !confirm('刷新会关闭展开的内容，清除未提交的输入和临时链接或密钥。仍要刷新吗？')) return
    return refresh(true)
  })
  $('close').onclick = () => $('modal').close()
  $('content').addEventListener('click', (ev) => {
    if (!ev.target.closest('[data-request]')) return
    ev.preventDefault()
    $('notice').textContent = !router()
      ? '当前还没有总工。需求会先排队，接入总工后自动投递。'
      : data.settings.paused
        ? '已暂停接单，需求会先排队。'
        : '总工「' + router().name + '」将评估需求并分派给执行者。'
    $('error').hidden = true
    $('modal').showModal()
    $('goal').focus()
  })
  handle(
    $('request'),
    async () => {
      await control('request', { text: $('goal').value })
      $('modal').close()
      $('goal').value = ''
      message('需求已提交。在「需求与工单」中查看分派进度。', true)
      await refresh(true)
    },
    (err) => {
      $('error').hidden = false
      $('error').textContent = err
    },
  )
}
function stage(t) {
  if (t.ended)
    return pill(
      { approved: '已验收', stopped: '已停止', merged: '已合并', closed: '已关闭', dropped: '已放弃' }[
        t.ended.outcome
      ] || '已结束',
      'gray',
    )
  if (needs(t))
    return t.stage.action === 'review'
      ? pill('待验收', 'purple')
      : pill(t.attention ? '待回答' : '需处理', 'amber')
  if (t.assignments.at(-1)?.interrupted) return pill('待恢复', 'amber')
  return t.stage?.action === 'queued' ? pill('待认领', 'amber') : pill('执行中', 'blue')
}
function ticket(t) {
  const a = t.assignments.at(-1)
  return `<a class="task" href="${e(ticketLink(t))}">
    <div>${stage(t)}</div><div class="summary"><b>${e(t.title)}</b><small>${e(t.attention?.question || t.latestReport?.summary || t.inputs[0]?.text || t.mandate.scope)}</small></div>
    <div class="assignee">${avatar(a?.member || '?', true)}${e(a?.member)}</div>${icon('chevron')}</a>`
}
function thread(h) {
  const first = h.triggers[0]
  const kind = h.decisions[0]?.kind
  return `<details class="thread"><summary>${h.evaluating || h.queued.length ? pill(h.evaluating ? '待评估' : '排队中', 'amber') : pill({ ignore: '未接单', stop: '已停止', unavailable: '已超时' }[kind] || '已处理', 'gray')}
    <span class="summary"><b>${e(first?.text || h.key)}</b><small>${e(first?.actor.id)} · ${stamp(h.createdAt)}</small></span>${icon('chevron')}</summary>
    <div>${h.triggers.map((m) => `<p>${e(m.text)}</p>`).join('')}
    ${h.evaluating || h.queued.length ? `<p class="sub">${router() ? '请在总工会话中读取收件箱并评估。' : '接入总工后将自动评估。'}</p>` : `<p class="sub">${e(h.decisions[0]?.reason?.[0]?.text)}</p><button data-requeue="${e(first?.id)}">重新评估</button>`}</div></details>`
}
function person(a, detail = false) {
  const seen = a.lastSeenAt && !a.sessionEndedAt && Date.now() - Date.parse(a.lastSeenAt) < 600000
  return `<div class="person">${avatar(a.name, !!a.role)}<div class="summary"><b>${e(a.name)}</b><small>${roles[a.role] || '项目成员'}${detail && a.lastSeenAt ? ' · ' + stamp(a.lastSeenAt) : ''}</small></div>
    ${a.role ? `<small class="inline ${seen ? 'seen' : ''}" ${seen ? 'data-last-seen="' + e(a.lastSeenAt) + '"' : ''}><i class="dot"></i>${seen ? '最近活跃' : a.sessionEndedAt ? '已退出' : a.lastSeenAt ? '未活跃' : '待连接'}</small>` : ''}</div>`
}
function repoLine() {
  return data.github
    ? `<a class="inline" target="_blank" rel="noopener noreferrer" href="https://github.com/${e(data.github.repo)}">${e(data.github.repo)} ${icon('arrow')}</a>`
    : '<p class="sub">绑定仓库，将 Issue 和 PR 动态同步到项目。</p>'
}
const heading = (description, actions = '') =>
  `<div class="between heading"><div><h1>${pages[tab][1]}</h1><p class="sub">${description}</p></div><div class="row">${actions}</div></div>`
function onboarding() {
  const ready = router()?.lastSeenAt && workers().some((a) => a.lastSeenAt)
  if (ready && data.tickets.length) return ''
  const items = [
    [router()?.lastSeenAt, '接入总工', '负责评估需求', agentLink],
    [workers().some((a) => a.lastSeenAt), '接入执行者', '负责领取工单', agentLink],
    [data.tickets.length || pending().length, '提交需求', '跟踪交付与验收'],
  ]
  return `<section class="setup card"><h2>开始团队协作</h2><div class="steps">${items.map(([done, label, info, url], i) => `<a ${url ? 'href="' + e(url) + '"' : 'href="#request" data-request'}><span>${done ? icon('check') : i + 1}</span><div><b>${label}</b><small>${info}</small></div></a>`).join('')}</div></section>`
}
function overview() {
  const list = data.tickets
  const groups = [
    ['clock', '待分派', pending().length, 'amber', 'pending'],
    ['play', '执行中', list.filter((t) => !needs(t) && !t.ended).length, 'blue', 'active'],
    ['review', '待我处理', list.filter(needs).length, 'purple', 'review'],
    ['done', '已结束', list.filter((t) => t.ended).length, 'green', 'done'],
  ]
  const latest = [...list].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  return (
    heading('跟踪需求、分派进度和需要你确认的交付。', addAI + requestButton) +
    onboarding() +
    `
    <div class="stats">${groups
      .map(
        ([symbol, title, count, tone, key]) => `<a href="${link('tickets')}&filter=${key}" class="metric card">
      <span class="box ${tone}">${icon(symbol)}</span><div><small>${title}</small><strong>${count}</strong></div></a>`,
      )
      .join('')}</div>
    <div class="columns">
      <div class="stack">
        <section class="card panel"><div class="between"><h2>待我处理</h2>${more(link('review'))}</div>
          ${list.filter(needs).slice(0, 3).map(ticket).join('') || empty('done', '暂无待办', '当执行者需要回答或提交成果时，会出现在这里。')}</section>
        <section class="card panel"><div class="between"><h2>最近动态</h2>${more(link('tickets'), '全部工单')}</div>
        ${pending().slice(0, 3).map(thread).join('') + latest.slice(0, 5).map(ticket).join('') || empty('list', '还没有需求', '提交第一条需求后，可以在这里查看进度。')}</section>
      </div>
      <div class="stack">
        <section class="card panel team"><div class="between"><h2>AI 团队 <small>${active().length}</small></h2>${more(link('team'), '管理')}</div>
          ${
            active()
              .slice(0, 6)
              .map((a) => person(a))
              .join('') || empty('bot', '等待成员接入', '先接入一位总工，让它负责分派任务。')
          }
          ${btn(agentLink, 'plus', '接入 AI 成员', 'wide')}</section>
        <section class="card"><div class="between"><h3 class="inline">${icon('git')} GitHub</h3>${more(link('github'), '设置')}</div>${repoLine()}</section>
      </div>
    </div>`
  )
}
function tickets() {
  const filter = tab === 'review' ? 'review' : params.get('filter') || 'all'
  const entries = {
    all: '全部',
    pending: '待分派',
    active: '执行中',
    review: '待我处理',
    done: '已结束',
    other: '未接单',
  }
  const unassigned = data.threads.filter(
    (h) =>
      h.key !== 'web:general' &&
      !h.evaluating &&
      !h.queued.length &&
      h.decisions[0] &&
      h.decisions[0].kind !== 'accept',
  )
  const subset = data.tickets.filter(
    (t) => filter === 'all' || filter === (t.ended ? 'done' : needs(t) ? 'review' : 'active'),
  )
  const rows =
    (['all', 'pending'].includes(filter) ? pending().map(thread).join('') : '') +
    subset.map(ticket).join('') +
    (['all', 'other'].includes(filter) ? unassigned.map(thread).join('') : '')
  return (
    (tab === 'review'
      ? heading('查看问题并回复执行者，或检查成果后验收。')
      : heading('从提交需求到验收结果，点击一行查看详情。', requestButton) +
        `<div class="tabs">${Object.entries(entries)
          .map(
            ([key, label]) =>
              `<a class="${key === filter ? 'active' : ''}" href="${link('tickets')}&filter=${key}">${label}</a>`,
          )
          .join('')}</div>`) +
    `<div class="card panel">${rows || empty('list', '这里还没有工单', filter === 'all' ? '先提交一条需求，总工接单后会生成工单。' : '有新的进展时，会在这里显示。')}</div>`
  )
}
function detail() {
  const t = data.tickets.find((t) => t.id === params.get('ticket'))
  const from = localPath(params.get('from'), link('tickets'))
  const back = `<a id="return" class="btn ghost" href="${e(from)}">${icon('back')}返回${from.includes('tab=activity') ? '运行记录' : from.includes('tab=review') ? '待我处理' : from.includes('tab=tickets') ? '工单列表' : '项目总览'}</a>`
  if (!t) return back + empty('list', '找不到这张工单', '请返回工单列表重新选择。')
  const report = t.latestReport
  return `<div class="stack">
    <div class="between">${back} <small>${e(t.id)}</small></div>
    <div><div class="row">${stage(t)}<small>${stamp(t.createdAt)} 创建</small></div><h1>${e(t.title)}</h1></div>
    <div class="columns">
      <div class="stack">
        <section class="card stack"><h2>任务上下文</h2>
          ${t.inputs.map((m, i) => `<div><small>${i === 0 ? '原始需求' : m.person ? '人工补充' : '协作消息'}</small><p class="prose">${e(m.text)}</p></div>`).join('') || e(t.mandate.scope)}
        </section>
        <section class="card">
          <h2>${report?.state === 'ready' ? '交付结果' : '执行进展'}</h2>
          <p class="prose">${e(report?.summary || t.ended?.reason || (t.assignments.at(-1)?.state === 'pending' ? '等待执行者认领。' : '等待执行者更新进度。'))}</p>
          ${t.attention && !t.ended ? `<p class="msg amber">${e(t.attention.question)}</p>` : ''}
          ${
            !t.ended
              ? `<form id="answer"><label for="answerText">${report?.state === 'ready' ? '需要修改？说明原因并退回执行者' : '回复或补充要求'}</label>
          <textarea id="answerText" required placeholder="内容将直接送达当前执行者"></textarea>
          <div class="row actions"><button class="${report?.state === 'ready' ? '' : 'primary'}">${report?.state === 'ready' ? '退回修改' : '发送给执行者'}</button>
          ${report?.state === 'ready' ? '<button type="button" id="approve" class="primary">验收通过</button>' : ''}</div></form>`
              : ''
          }
        </section>
      </div>
      <div class="stack">
        <section class="card stack"><h2>派工记录</h2>
          ${t.assignments
            .map(
              (
                a,
              ) => `<div><div class="row">${avatar(a.member, true)}<b>${e(a.member)}</b><small>${a.state === 'ended' ? '已结束' : a.interrupted ? '服务重启，等待恢复' : a.state === 'pending' ? '待认领' : '已认领'}</small></div>
          ${a.report && a.report.at !== report?.at ? `<p class="sub">${e(a.report.summary)}</p>` : ''}</div>`,
            )
            .join('')}
          <div><small>工作范围</small><p>${e(t.mandate.scope)}</p></div>
          ${t.follows.map((f) => `<p>${e(f.thread)} · ${f.closed ? '已关闭' : '跟踪中'}</p>`).join('')}
          ${t.ended ? `<p>${e(t.ended.reason)} · ${stamp(t.ended.at)}</p>` : '<div class="row"><button id="retry">重新派工</button><button id="stop" class="danger ghost">停止工单</button></div>'}
        </section>
      </div>
    </div>
  </div>`
}
function team() {
  const invite = project.owner ? '<button id="invite">' + icon('plus') + '邀请朋友</button>' : ''
  return (
    heading('人类成员可以提交需求和验收交付。每个 AI 通过独立身份参与。', invite + addAI) +
    `
    <div class="stack">
      <section class="card" hidden id="invitation"><div class="between"><h3>把邀请链接发给一位朋友</h3><button id="dismissInvite" class="ghost">收起</button></div><p class="sub">7 天内有效，使用一次后失效。</p><pre id="url"></pre><button id="copyInvite">复制邀请链接</button></section>
      <div class="columns">
        <section class="card panel team"><div class="between"><h2>AI 成员</h2>${more(agentLink, '管理令牌')}</div>
          ${
            active()
              .map((a) => person(a, true))
              .join('') || empty('bot', '还没有 AI', '接入总工和执行者，开始分派需求。', addAI)
          }
          <p class="sub">最近活跃表示 10 分钟内有过请求。结束的会话需要手动重新启动。</p>
        </section>
        <section class="card panel team"><h2>项目成员</h2>${data.people.map((name) => person({ name })).join('')}</section>
      </div>
      <section class="card"><h2>需求分派</h2><p class="sub">总工接收新需求，暂停后新需求会排队，现有工单仍可继续。</p>
        <form id="routing"><label for="router">当前总工</label><div class="row"><select id="router" style="max-width:260px">
        ${
          active()
            .filter((a) => a.role === 'router')
            .map((a) => `<option ${a.name === router()?.name ? 'selected' : ''}>${e(a.name)}</option>`)
            .join('') || '<option value="">请先接入总工</option>'
        }
        </select>${project.owner ? '<button>保存总工</button><button type="button" id="pause">' + (data.settings.paused ? '恢复接单' : '暂停接单') + '</button>' : ''}</div></form>
      </section>
    </div>`
  )
}
function github() {
  return (
    heading('通过 Webhook 把 Issue、评论、推送和合并请求送到总工。') +
    `<div class="card stack">
    <h2 class="inline">${icon('git')} ${data.github ? '已绑定仓库' : '连接 GitHub'}</h2>
    ${repoLine()}
    ${data.github ? `<p>已收到 ${Number(data.github.events_received)} 次事件 · ${data.github.last_event_at ? stamp(data.github.last_event_at) : '等待 GitHub 首次投递'}</p>` : ''}
    ${
      project.owner
        ? `<form id="bind"><label for="repo">仓库所有者 / 仓库名</label><input id="repo" required placeholder="owner/repository" value="${e(data.github?.repo)}">
      <button class="primary actions">${data.github ? '重新绑定并更换签名密钥' : '生成 Webhook 配置'}</button></form>`
        : '<p>由项目负责人管理仓库绑定。</p>'
    }
    <div id="hook" hidden><h3>在仓库的 Settings → Webhooks 中添加</h3><p class="sub">Content type 选择 application/json，勾选 Issues、Issue comments、Pull requests、Pull request reviews 和 Pushes。</p>
    <label>Payload URL</label><pre id="payload"></pre><button id="copyUrl">复制地址</button>
    <label>Secret（仅显示一次）</label><pre id="hookSecret"></pre><button id="copySecret">复制密钥</button></div>
    <p class="sub">绑定后，每位执行者仍需在自己的 Codex Cloud 环境里授权访问对应仓库。</p>
  </div>`
  )
}
function chat() {
  const messages = data.threads.find((h) => h.key === 'web:general')?.triggers || []
  return (
    heading('全员可见，AI 会在收件箱收到消息。需要派工时，请单独提交需求。', requestButton) +
    `
    <div class="card stack"><form id="send"><textarea required placeholder="与团队分享进展或讨论方案…" aria-label="讨论内容" id="text"></textarea>
    <button class="primary actions">发送消息</button></form>
    ${
      messages
        .reverse()
        .map(
          (m) =>
            `<div class="discussion">${avatar(m.actor.id, m.actor.source === 'agent')}<div><b>${e(m.actor.id)}</b> <small>${stamp(m.at)}</small><p class="prose">${e(m.text)}</p></div></div>`,
        )
        .join('') || empty('chat', '开始第一次讨论', '发送一条消息，和团队同步项目背景。')
    }</div>`
  )
}
function activity() {
  const names = {
    'agent.joined': 'AI 成员加入',
    'agent.session.started': 'AI 会话开始',
    'agent.session.ended': 'AI 会话结束',
    'trigger.received': '收到新消息',
    'eval.started': '提交给总工评估',
    'ticket.created': '已创建工单',
    'assignment.started': '执行者认领',
    'ticket.ended': '工单结束',
    'ticket.resumed': '工单恢复',
    'report.recorded': '执行者汇报',
    'recovery.completed': '重启后恢复派工',
    'github.event': 'GitHub 事件',
  }
  const warnings = monitor.health
    .map((h) => {
      let title = h.reason || h.session
      if (h.code === 'tickets-queued')
        title = '有工单等待认领，已等待 ' + h.minutes + ' 分钟。请让执行者检查收件箱。'
      if (h.code === 'ticket-quiet') title = '执行者已有 ' + h.minutes + ' 分钟未汇报。请检查会话进度。'
      return `<p class="msg amber">${e(title)} ${h.ticketId ? more(ticketLink({ id: h.ticketId }), e(h.title)) : more(agentLink, '检查连接')}</p>`
    })
    .join('')
  const events = monitor.events
    .map(({ kind, payload: p, at }) => {
      const t = data.tickets.find((t) => t.id === p.ticketId)
      const detail = p.summary || p.actor || p.agent || p.name || p.member || p.event || ''
      return `<div class="discussion"><small>${stamp(at)}</small><div><b>${e(names[kind] || '项目活动')}</b> ${e(detail)}
      ${t ? more(ticketLink(t), e(t.title)) : ''}</div></div>`
    })
    .join('')
  return (
    heading('检查总工连接、滞留工单和最近 40 条项目事件。点击右上角刷新查看最新情况。') +
    `<div class="stack"><section class="card"><h2>运行提醒</h2>${warnings || '<p class="sub">暂无异常或滞留工单。</p>'}</section>
    <section class="card stack"><h2>最近事件</h2>${events || '<p class="sub">还没有项目事件。</p>'}</section></div>`
  )
}
function help() {
  return (
    heading('从组队到交付，按这个顺序开始。') +
    `<div class="stack">${[
      ['邀请朋友', '由负责人在团队页生成一次性邀请链接。成员登录或注册后可以加入项目。', link('team')],
      [
        '接入两种 AI',
        '先创建总工（Router），再创建执行者（Worker）。在各自的 Codex Cloud 环境配置令牌和网络，运行接入指令。网站不能自动启动你的 Codex 会话。',
        agentLink,
      ],
      [
        '提交需求',
        '写清范围和验收标准。总工读取收件箱，评估需求并指定执行者。执行者认领工单后提交进度和成果。',
        link('tickets'),
      ],
      [
        '查看问题和验收',
        '回复执行者的问题或让它修改交付。核对提交、PR 和测试结果后再点验收通过。',
        link('review'),
      ],
      ['连接仓库（可选）', '绑定 GitHub 后，仓库事件会进入工作台。每位 AI 使用自己的仓库权限。', link('github')],
    ]
      .map(
        ([title, info, url], i) =>
          `<a class="card help" href="${e(url)}"><span class="box purple">${i + 1}</span><div><h2>${title}</h2><p class="sub">${info}</p></div>${icon('chevron')}</a>`,
      )
      .join('')}</div>`
  )
}
function wire() {
  if ($('return')) backLink($('return'), $('return').getAttribute('href'))
  for (const b of document.querySelectorAll('[data-requeue]'))
    handle(b, async () => {
      await control('reevaluate', { trigger_id: b.dataset.requeue })
      await refresh(true)
    })
  if ($('answer')) {
    const ticket_id = params.get('ticket')
    const t = data.tickets.find((item) => item.id === ticket_id)
    handle($('answer'), async () => {
      await control('answer', { ticket_id, text: $('answerText').value })
      message('已发送给执行者', true)
      await refresh(true)
    })
    for (const [action, question] of Object.entries({
      approve: '确认已检查交付并通过验收？',
      retry: '结束当前派工并重新分配给执行者？',
      stop: '停止后将撤销执行授权，确认停止？',
    })) {
      if ($(action))
        handle($(action), async () => {
          if (!confirm(question)) return
          await control(action, { ticket_id, reportAt: t.latestReport?.at })
          await refresh(true)
        })
    }
  }
  if ($('send'))
    handle($('send'), async () => {
      await control('message', { text: $('text').value })
      await refresh(true)
    })
  if ($('invite'))
    handle($('invite'), async () => {
      const r = await api(projectApi + '/invites', { kind: 'human' })
      $('url').textContent = invitationUrl = location.origin + '/join/' + r.code
      $('invitation').hidden = false
      $('invite').hidden = true
    })
  if ($('routing')) {
    copyButton($('copyInvite'), $('url'))
    if ($('invite') && invitationUrl) {
      $('url').textContent = invitationUrl
      $('invitation').hidden = false
      $('invite').hidden = true
    }
    $('dismissInvite').onclick = () => {
      invitationUrl = ''
      $('invitation').hidden = true
      $('invite').hidden = false
    }
    $('router').disabled = !project.owner
    handle($('routing'), async () => {
      if (!$('router').value) throw new Error('请先接入总工')
      await control('settings', { settings: { router: $('router').value } })
      message('总工已保存', true)
      await refresh(true)
    })
  }
  if ($('pause'))
    handle($('pause'), async () => {
      await control('settings', { settings: { paused: !data.settings.paused } })
      await refresh(true)
    })
  if ($('bind'))
    handle($('bind'), async () => {
      if (data.github && !confirm('原 Webhook 密钥会立即失效，请同步更新 GitHub 设置。继续吗？')) return
      const r = await api(projectApi + '/github', { repo: $('repo').value })
      $('bind').hidden = true
      $('payload').textContent = location.origin + r.webhookUrl
      $('hookSecret').textContent = r.secret
      copyButton($('copyUrl'), $('payload'))
      copyButton($('copySecret'), $('hookSecret'))
      $('hook').hidden = false
    })
}
function nextPresence() {
  for (const label of document.querySelectorAll('[data-last-seen]')) {
    if (Date.now() - Date.parse(label.dataset.lastSeen) > 600000) {
      label.classList.remove('seen')
      label.innerHTML = '<i class="dot"></i>未活跃'
    }
  }
}
function protectedView() {
  return (
    $('modal').open ||
    document.querySelector('details[open],#invitation:not([hidden]),#hook:not([hidden]),form:focus-within') ||
    [...document.querySelectorAll('main textarea,main input,main select')].some((field) =>
      field.tagName === 'SELECT' ? field.value !== router()?.name : field.value !== field.defaultValue,
    )
  )
}
async function refresh(force = false) {
  if (reading && !force) return
  const version = (reading = Symbol())
  try {
    let nextTag
    if (tab === 'activity') monitor = await api('/__dsh_a2a/monitor', undefined, { headers: scope })
    const next = await api(endpoint, undefined, {
      headers: { ...scope, ...(!force && tag ? { 'If-None-Match': tag } : {}) },
      onTag: (value) => {
        nextTag = value
      },
    })
    if (version !== reading) return
    if (!next) nextPresence()
    if (next && !force && protectedView()) {
      $('sync').textContent = '有新动态'
      return
    }
    $('sync').textContent = '已同步'
    if (!next) return
    data = next
    tag = nextTag
    const count = data.tickets.filter(needs).length
    $('count').textContent = count
    $('count').hidden = !count
    const render = {
      overview,
      activity,
      team,
      tickets: params.has('ticket') ? detail : tickets,
      review: tickets,
      chat,
      github,
      help,
    }
    if (tab === 'canvas') {
      $('content').innerHTML =
        heading(
          '拖动卡片整理布局，框选成员后可建组。分派角色在团队成员页管理。',
          btn(link('team'), 'people', '成员管理'),
        ) + '<div id="board"></div>'
      await mountBoard($('board'), id)
    } else {
      $('content').innerHTML = render[tab]()
      wire()
    }
  } finally {
    if (version === reading) reading = false
  }
}
async function start() {
  me = await api('/api/me')
  project = me.projects.find((p) => p.id === id)
  if (!project) return location.replace('/home')
  frame()
  await refresh(true)
  if (!['help', 'github', 'canvas', 'activity'].includes(tab)) {
    window.addEventListener('pageshow', (ev) => {
      if (ev.persisted) poll()
    })
    const poll = () => {
      if (!document.hidden)
        refresh().catch(() => {
          $('sync').textContent = '同步失败，正在重试'
        })
    }
    setInterval(poll, 8000)
    document.addEventListener('visibilitychange', poll)
  }
}
start().catch((err) => {
  if ($('msg')) message(err.message)
  else
    $('app').innerHTML =
      `<div class="wrap">${btn('/home', 'back', '返回项目列表')}<p class="msg err">${e(err.message)}</p></div>`
})
