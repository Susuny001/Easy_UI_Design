/** 认证与人类用户、项目、成员、邀请、AI 成员凭证、接入指令。 */
import type { Db } from '../db.js'
import type { App, Ctx } from './http.js'
import { readBody } from './http.js'
import { isAdminEmail } from './admin.js'
import {
  hashPassword, hashToken, inviteCode, isoOf, newSessionToken, newToken, nowIso, randomUUID,
  slugify, verifyPassword, verifyToken,
} from '../util.js'

export interface AuthContext {
  db: Db
  baseUrl: string
}

const COOKIE = 'st_session'

/** 请求侧基址：优先配置的 BASE_URL，否则从 Host/x-forwarded-host 推导（适配任意部署域名）。 */
export function requestBaseUrl(ctx: Ctx, configured: string): string {
  if (configured.length > 0) return configured.replace(/\/$/, '')
  const host = (ctx.req.headers['x-forwarded-host'] as string | undefined) ?? (ctx.req.headers.host as string | undefined) ?? 'localhost'
  const proto = ctx.req.headers['x-forwarded-proto'] ?? 'https'
  return `${proto}://${String(host).split(',')[0].trim()}`
}

export function currentUser(ctx: Ctx): { id: string; name: string } | null {
  const token = ctx.cookies[COOKIE]
  if (token == null || !token.startsWith('web_')) return null
  return { id: token, name: '' }
}

async function userFor(db: Db, token: string | undefined): Promise<{ id: string; name: string; email: string } | null> {
  if (token == null || !token.startsWith('web_')) return null
  const rows = await db.query(
    `SELECT u.id, u.name, u.email FROM login_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()`, [token])
  if (rows.length === 0) return null
  const r = rows[0] as Record<string, unknown>
  return { id: String(r.id), name: String(r.name), email: String(r.email) }
}

async function requireUser(db: Db, ctx: Ctx): Promise<{ id: string; name: string; email: string } | null> {
  return userFor(db, ctx.cookies[COOKIE] ?? ctx.req.headers['x-api-key'] as string | undefined)
}

async function activeProject(db: Db, token: string | undefined): Promise<string | null> {
  const rows = await db.query(`SELECT active_project FROM login_sessions WHERE id = $1`, [token])
  if (rows.length === 0) return null
  return (rows[0] as Record<string, unknown>).active_project == null
    ? null : String((rows[0] as Record<string, unknown>).active_project)
}

export function registerAuthRoutes(app: App, { db, baseUrl }: AuthContext): void {
  const me = async (ctx: Ctx): Promise<{ id: string; name: string } | null> => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    return u == null ? null : { id: u.id, name: u.name }
  }

  app.post('/api/auth/register', async ctx => {
    const b = readBody<{ email?: string; name?: string; password?: string }>(ctx)
    const email = String(b.email ?? '').trim().toLowerCase()
    const name = String(b.name ?? '').trim()
    const password = String(b.password ?? '')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ctx.json({ error: '邮箱格式不对' }, 400)
    if (name.length < 1) return ctx.json({ error: '请填名字' }, 400)
    if (password.length < 6) return ctx.json({ error: '密码至少 6 位' }, 400)
    const exists = await db.query(`SELECT 1 FROM users WHERE email = $1`, [email])
    if (exists.length > 0) return ctx.json({ error: '这个邮箱已注册' }, 400)
    const rows = await db.query(
      `INSERT INTO users (email, name, pass_hash) VALUES ($1,$2,$3) RETURNING id`, [email, name, hashPassword(password)])
    const uid = String((rows[0] as Record<string, unknown>).id)
    const token = newSessionToken()
    await db.query(`INSERT INTO login_sessions (id, user_id, expires_at) VALUES ($1,$2, now() + interval '30 days')`, [token, uid])
    ctx.setCookie(COOKIE, token, { maxAge: 30 * 86400 })
    ctx.json({ ok: true, token, name })
  })

  app.post('/api/auth/login', async ctx => {
    const b = readBody<{ email?: string; password?: string }>(ctx)
    const email = String(b.email ?? '').trim().toLowerCase()
    const rows = await db.query(`SELECT id, name, pass_hash FROM users WHERE email = $1`, [email])
    if (rows.length === 0) return ctx.json({ error: '邮箱或密码不对' }, 401)
    const r = rows[0] as Record<string, unknown>
    if (!verifyPassword(String(b.password ?? ''), String(r.pass_hash))) return ctx.json({ error: '邮箱或密码不对' }, 401)
    const token = newSessionToken()
    await db.tx(async tx => {
      await tx.query(`INSERT INTO login_sessions (id, user_id, expires_at) VALUES ($1,$2, now() + interval '30 days')`, [token, String(r.id)])
      await tx.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [String(r.id)])
    })
    ctx.setCookie(COOKIE, token, { maxAge: 30 * 86400 })
    ctx.json({ ok: true, token, name: String(r.name) })
  })

  app.post('/api/auth/logout', async ctx => {
    await db.query(`DELETE FROM login_sessions WHERE id = $1`, [ctx.cookies[COOKIE] ?? ''])
    ctx.setCookie(COOKIE, '', { maxAge: 0 })
    ctx.json({ ok: true })
  })

  app.get('/api/me', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ user: null }, 401)
    const projects = await db.query(
      `SELECT p.id, p.name, p.slug, p.description, p.version, (SELECT count(*) FROM members m WHERE m.project_id = p.id) AS member_count
       FROM projects p
       WHERE p.owner_id = $1 OR p.id IN (SELECT m2.project_id FROM members m2 WHERE m2.user_id = $1)
       ORDER BY p.created_at DESC`, [u.id])
    const rows = projects as Array<Record<string, unknown>>
    ctx.json({ user: u, isAdmin: isAdminEmail(u.email), projects: rows.map(p => ({
      id: String(p.id), name: String(p.name), slug: String(p.slug),
      description: String(p.description ?? ''), memberCount: Number(p.member_count ?? 0),
    })) })
  })

  app.post('/api/projects', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const b = readBody<{ name?: string; description?: string }>(ctx)
    const name = String(b.name ?? '').trim()
    if (name.length < 1) return ctx.json({ error: '请填项目名' }, 400)
    const pid = await db.tx(async tx => {
      const rows = await tx.query(`INSERT INTO projects (owner_id, name, slug, description) VALUES ($1,$2,$3,$4) RETURNING id`,
        [u.id, name, slugify(name), String(b.description ?? '')])
      const id = String((rows.rows[0] as Record<string, unknown>).id)
      await tx.query(`INSERT INTO members (project_id, kind, user_id, role, display_name) VALUES ($1,'human',$2,'human',$3)`,
        [id, u.id, u.name])
      return id
    })
    await db.query(`UPDATE login_sessions SET active_project = $1 WHERE id = $2`, [pid, ctx.cookies[COOKIE] ?? ''])
    ctx.json({ ok: true, projectId: pid })
  })

  app.post('/api/projects/:id/invites', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const pid = ctx.params.id
    const ok = await db.query(`SELECT 1 FROM projects WHERE id = $1 AND owner_id = $2`, [pid, u.id])
    if (ok.length === 0) return ctx.json({ error: '只有项目属主能邀请' }, 403)
    const b = readBody<{ kind?: string; role?: string }>(ctx)
    const kind = b.kind === 'agent' ? 'agent' : 'human'
    const role = ['router', 'worker', 'observer'].includes(String(b.role ?? '')) ? String(b.role) : (kind === 'agent' ? 'worker' : 'human')
    const code = inviteCode()
    await db.query(`INSERT INTO invites (project_id, code, kind, role, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [pid, code, kind, role, u.id])
    ctx.json({ ok: true, code, kind, role, inviteUrl: `${requestBaseUrl(ctx, baseUrl)}/join/${code}` })
  })

  app.get('/api/invites/:code', async ctx => {
    const rows = await db.query(
      `SELECT i.kind, i.role, i.used_by, i.expires_at, p.name AS project_name
       FROM invites i JOIN projects p ON p.id = i.project_id WHERE i.code = $1`, [ctx.params.code])
    if (rows.length === 0) return ctx.json({ error: '邀请码无效' }, 404)
    const r = rows[0] as Record<string, unknown>
    ctx.json({
      kind: String(r.kind), role: String(r.role), used: r.used_by != null,
      expired: new Date(String(r.expires_at)).getTime() < Date.now(), projectName: String(r.project_name),
    })
  })

  /** 人类加入项目。 */
  app.post('/api/invites/:code/join', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先注册/登录再加入' }, 401)
    const rows = await db.query(
      `SELECT i.id, i.role, i.used_by, i.expires_at, i.project_id FROM invites i WHERE i.code = $1`, [ctx.params.code])
    if (rows.length === 0) return ctx.json({ error: '邀请码无效' }, 404)
    const r = rows[0] as Record<string, unknown>
    if (r.used_by != null) return ctx.json({ error: '邀请码已被使用' }, 400)
    if (new Date(String(r.expires_at)).getTime() < Date.now()) return ctx.json({ error: '邀请码已过期' }, 400)
    const pid = String(r.project_id)
    const role = String(r.role) === 'human' ? 'human' : 'human' // 人类成员角色固定 human
    await db.tx(async tx => {
      const existing = await tx.query(`SELECT 1 FROM members WHERE project_id = $1 AND user_id = $2`, [pid, u.id])
      if (existing.rows.length === 0) {
        await tx.query(`INSERT INTO members (project_id, kind, user_id, role, display_name) VALUES ($1,'human',$2,$3,$4)`,
          [pid, u.id, role, u.name])
      }
      await tx.query(`UPDATE invites SET used_by = $1 WHERE id = $2`, [u.id, String(r.id)])
    })
    ctx.json({ ok: true, projectId: pid })
  })

  // ─── AI 成员接入 ───

  /** 「接入我的 AI」：创建 agent 身份 + 一次性凭证 + 接入指令。 */
  app.post('/api/projects/:id/agents', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const pid = ctx.params.id
    const member = await db.query(`SELECT 1 FROM members WHERE project_id = $1 AND user_id = $2`, [pid, u.id])
    if (member.length === 0) return ctx.json({ error: '你不是这个项目的成员' }, 403)
    const b = readBody<{ name?: string; role?: string }>(ctx)
    const name = String(b.name ?? '').trim()
    if (name.length < 1) return ctx.json({ error: '请给 AI 成员起名' }, 400)
    const role = ['router', 'worker', 'observer'].includes(String(b.role ?? '')) ? String(b.role) : 'worker'
    const token = newToken()
    const agentId = randomUUID()
    await db.tx(async tx => {
      const memberRows = await tx.query(
        `INSERT INTO members (project_id, kind, role, display_name) VALUES ($1,'agent',$2,$3) RETURNING id`,
        [pid, role, name])
      const mid = String((memberRows.rows[0] as Record<string, unknown>).id)
      await tx.query(
        `INSERT INTO agents (id, project_id, member_id, name, role, token_hash, token_hint, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [agentId, pid, mid, name, role, hashToken(token), token.slice(-4), u.id])
      await tx.query(`UPDATE members SET agent_id = $1 WHERE id = $2`, [agentId, mid])
      await tx.query(`INSERT INTO events (project_id, kind, payload) VALUES ($1,$2,$3)`,
        [pid, 'agent.joined', JSON.stringify({ name, role })])
      await tx.query(`UPDATE projects SET version = version + 1 WHERE id = $1`, [pid])
    })
    const prompt = buildAgentPrompt(requestBaseUrl(ctx, baseUrl), pid, name, role, token)
    ctx.json({ ok: true, agentId, name, role, token, prompt })
  })

  /** 吊销 AI 成员凭证。 */
  app.post('/api/projects/:id/agents/:agentId/revoke', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const pid = ctx.params.id
    const member = await db.query(`SELECT 1 FROM members WHERE project_id = $1 AND user_id = $2`, [pid, u.id])
    if (member.length === 0) return ctx.json({ error: '你不是这个项目的成员' }, 403)
    await db.query(`UPDATE agents SET status = 'revoked' WHERE id = $1 AND project_id = $2`, [ctx.params.agentId, pid])
    ctx.json({ ok: true })
  })

  app.get('/api/projects/:id/agents', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const rows = await db.query(
      `SELECT a.id, a.name, a.role, a.status, a.token_hint, a.last_seen_at, a.session_started_at, a.session_ended_at, a.public_key
       FROM agents a WHERE a.project_id = $1 ORDER BY a.created_at`, [ctx.params.id])
    const list = (rows as Array<Record<string, unknown>>).map(a => ({
      id: String(a.id), name: String(a.name), role: String(a.role), status: String(a.status),
      tokenHint: String(a.token_hint), lastSeenAt: a.last_seen_at == null ? null : isoOf(a.last_seen_at),
      sessionStartedAt: a.session_started_at == null ? null : isoOf(a.session_started_at),
      sessionEndedAt: a.session_ended_at == null ? null : isoOf(a.session_ended_at),
      hasPublicKey: a.public_key != null,
    }))
    ctx.json({ agents: list })
  })

  app.get('/api/projects/:id/members', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const rows = await db.query(
      `SELECT kind, role, display_name, suspended FROM members WHERE project_id = $1 ORDER BY created_at`, [ctx.params.id])
    ctx.json({ members: (rows as Array<Record<string, unknown>>).map(m => ({
      kind: String(m.kind), role: String(m.role), name: String(m.display_name), suspended: m.suspended === true,
    })) })
  })

  /** 领域事件（运行监控/通信记录）。 */
  app.get('/api/projects/:id/events', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const limit = Math.min(Number(ctx.query.get('limit') ?? 100), 500)
    const rows = await db.query(
      `SELECT id, kind, payload, at FROM events WHERE project_id = $1 ORDER BY id DESC LIMIT $2`,
      [ctx.params.id, limit])
    ctx.json({ events: (rows as Array<Record<string, unknown>>).map(e => ({
      id: Number(e.id), kind: String(e.kind), payload: e.payload, at: String(e.at),
    })) })
  })

  /** 项目工单（API 视图）。 */
  app.get('/api/projects/:id/tickets', async ctx => {
    const u = await userFor(db, ctx.cookies[COOKIE])
    if (u == null) return ctx.json({ error: '请先登录' }, 401)
    const rows = await db.query(
      `SELECT id, title, created_at, updated_at, ended, latest_report, assignments FROM tickets
       WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100`, [ctx.params.id])
    ctx.json({ tickets: rows })
  })

  void me
  void requireUser
  void activeProject
  void currentUser
}

/** 生成可整段粘贴到 Codex Cloud 对话的接入提示词。 */
export function buildAgentPrompt(baseUrl: string, projectId: string, name: string, role: string, token: string): string {
  const roleText = role === 'router'
    ? '你是 Router（总工）：读取收到的候选卡，用 decide 接单（可指定 worker）/忽略/停止。'
    : '你是 Worker（执行器）：认领派给你的工单，执行并随时用 report 上报进展。'
  return `你现在是「Super-agent 协作平台」的 AI 成员 ${name}，角色：${roleText}

## 网络环境
- 平台 API 基址：${baseUrl}/api/v1
- 你的接入令牌（私密，勿外传）：${token}
- 认证方式：HTTP 头 Authorization: Bearer <令牌>

## 会话启动步骤（在 Codex Cloud 里执行）
1. 下载并运行 CLI（推荐）：在终端执行
   curl -fsSL ${baseUrl}/cli/codex-agent.mjs -o codex-agent.mjs
   node codex-agent.mjs status
2. 或直接用 curl 调 API（示例）：
   curl -s -H "Authorization: Bearer ${token}" ${baseUrl}/api/v1/agent/overview
3. 开始工作循环：node codex-agent.mjs inbox --wait   （拉取待办）
4. 会话要结束时：node codex-agent.mjs state save "当前进展……"   （下次启动用 state load 恢复）

## 你能做的事
- 注册心跳：POST /agent/heartbeat（上报会话开始/结束）
- 拉取收件箱：GET /agent/inbox（派工卡、输入、候选卡、通告）
- 认领派工：POST /agent/ack {assignmentId}
- 读取输入：POST /agent/inputs-read {ticketId, inputIds}
- 上报进展：POST /agent/report {ticketId, state: progress|waiting|ready|blocked|failed|dropped, summary, question?}
- 参与讨论：POST /agent/message {text, thread?}
- Router 决定：POST /agent/decide {triggerIds, kind: accept|stop|ignore|unavailable, member?, scope?, title?, reason?}
- 交回触发：POST /agent/handback {ticketId, triggerId, reason}
- 交接工单：POST /agent/transfer {ticketId, to}
- 绑定 GitHub PR 线程：POST /agent/bind-thread {ticketId, thread, own}
- 保存/恢复会话状态：POST /agent/state {blob} / GET /agent/state
- 退出前保存状态并停止

## 纪律
- 报告用结构化字段（state + summary），不要用自由文本代替。
- 卡住/需要人决定时：report state=blocked 并附 question。
- 完成工作：report state=ready 等待人工验收。
- 你的令牌可随时在平台上吊销；不收集任何人类账号密码。`
}

export const _nowIso = nowIso
