/** /__dsh_a2a/* 工作台控制面（nexus-stage 前端契约的兼容实现）。 */
import type { Db } from '../db.js'
import type { App, Ctx } from './http.js'
import { readBody } from './http.js'
import type { Engine } from '../engine/engine.js'
import type { Watchdog } from '../engine/watchdog.js'
import type { StateView } from '../engine/state.js'
import { shortId } from '../util.js'

export interface WorkbenchDeps {
  db: Db
  engine: Engine
  watchdog: Watchdog
  stateView: StateView
}

const SESSION_COOKIE = 'st_session'

async function sessionToken(ctx: Ctx): Promise<string | null> {
  const key = ctx.req.headers['x-api-key'] as string | undefined
  if (key != null && key.startsWith('web_')) return key
  const c = ctx.cookies[SESSION_COOKIE]
  return c != null && c.startsWith('web_') ? c : null
}

async function resolveProject(db: Db, ctx: Ctx): Promise<{ projectId: string; userId: string; name: string } | null> {
  const token = await sessionToken(ctx)
  if (token == null) return null
  const rows = await db.query(
    `SELECT s.user_id, s.active_project, u.name FROM login_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.expires_at > now()`, [token])
  if (rows.length === 0) return null
  const r = rows[0] as Record<string, unknown>
  // Each browser tab sends its project. Legacy API clients still use the session default.
  const project = ctx.req.headers['x-project-id'] ?? r.active_project
  if (typeof project !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(project)) return null
  const member = await db.query(`SELECT 1 FROM members WHERE project_id = $1 AND user_id = $2 AND NOT suspended`, [project, String(r.user_id)])
  if (member.length === 0) return null
  return { projectId: project, userId: String(r.user_id), name: String(r.name) }
}

function unauthorized(ctx: Ctx): void {
  ctx.json({ error: 'unauthorized' }, 401)
}

export function registerWorkbenchRoutes(app: App, deps: WorkbenchDeps): void {
  const { db, engine, stateView } = deps

  const etagFor = (ctx: Ctx): string | null => {
    const inm = ctx.req.headers['if-none-match']
    return inm == null ? null : String(inm)
  }

  const withEtag = async (ctx: Ctx, projectId: string, build: () => Promise<unknown>): Promise<void> => {
    // Tag the version *before* reading, so a concurrent write is never hidden behind a 304.
    const version = await stateView.dbVersion(projectId)
    const etag = `"${projectId}:${version}"`
    ctx.header('ETag', etag)
    if (etagFor(ctx) === etag) {
      ctx.res.writeHead(304, { 'Cache-Control': 'no-store' })
      ctx.res.end()
      return
    }
    const body = await build()
    ctx.json(body)
  }

  app.get('/__dsh_a2a/monitor', async ctx => {
    const p = await resolveProject(db, ctx)
    if (!p) return unauthorized(ctx)
    const [health, events] = await Promise.all([
      deps.watchdog.health(p.projectId), deps.watchdog.recentEvents(p.projectId, 40),
    ])
    ctx.json({ health, events })
  })

  app.get('/__dsh_a2a/state', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    await withEtag(ctx, p.projectId, async () => {
      return stateView.stateBody(p.projectId, p.userId)
    })
  })

  app.get('/__dsh_a2a/superagent', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    await withEtag(ctx, p.projectId, async () => {
      return stateView.saState(p.projectId)
    })
  })

  /** 工作台写动作（SaPane 的 act()）。 */
  app.post('/__dsh_a2a/superagent', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    const b = readBody<{
      action?: string
      text?: string
      thread?: string
      ticket_id?: string
      trigger_id?: string
      reason?: string
      reportAt?: string
      settings?: Record<string, unknown>
    }>(ctx)
    const action = String(b.action ?? '')
    switch (action) {
      case 'message':
      case 'request': {
        const text = String(b.text ?? '').trim()
        if (text.length === 0) return ctx.json({ ok: false, error: '请填写内容' })
        // 新请求 = 新线程；thread 给定时为追加/回复
        const thread = action === 'message' ? 'web:general' : typeof b.thread === 'string' && b.thread.length > 0 ? b.thread : `web:req:${shortId('th')}`
        const r = await engine.receive(p.projectId, {
          source: 'web', ext: shortId('w') + ':' + p.userId.slice(0, 8),
          actorId: p.name, actorKind: 'human', person: true, text, thread,
          threadLabel: action === 'message' ? '项目讨论' : '需求', meta: { userId: p.userId },
        })
        await engine.evaluateDue(p.projectId)
        return ctx.json({ ok: r === 'stored' || r === 'duplicate', stored: r, thread })
      }
      case 'approve':
        return ctx.json(await engine.approve(p.projectId, String(b.ticket_id ?? ''), p.name, String(b.reportAt ?? '')))
      case 'answer': {
        const ticketId = String(b.ticket_id ?? '')
        const text = String(b.text ?? '').trim()
        if (text.length === 0) return ctx.json({ ok: false, error: '请填写回答' })
        const r = await engine.personAnswer(p.projectId, ticketId, text)
        return ctx.json(r)
      }
      case 'retry': {
        const r = await engine.personRetry(p.projectId, String(b.ticket_id ?? ''))
        return ctx.json(r)
      }
      case 'stop': {
        const r = await engine.personStop(p.projectId, String(b.ticket_id ?? ''), String(b.reason ?? '属主在工作台停止'))
        return ctx.json(r)
      }
      case 'reevaluate': {
        const r = await engine.reevaluate(p.projectId, String(b.trigger_id ?? ''))
        await engine.evaluateDue(p.projectId)
        return ctx.json(r)
      }
      case 'settings': {
        const owner = await db.query('SELECT 1 FROM projects WHERE id=$1 AND owner_id=$2',[p.projectId,p.userId])
        if (!owner.length) return ctx.json({error:'只有负责人可以设置团队'},403)
        const s = b.settings ?? {}
        if (s.router && !(await db.query("SELECT 1 FROM agents WHERE project_id=$1 AND name=$2 AND role='router' AND status='active'",[p.projectId,s.router])).length)
          return ctx.json({error:'请指定有效的总工'},400)
        await db.tx(async tx => {
          const cur = await tx.query(`SELECT settings FROM projects WHERE id = $1 FOR UPDATE`, [p.projectId])
          const merged = { ...(((cur.rows[0] as Record<string, unknown>).settings ?? {}) as Record<string, unknown>), ...s }
          if (s.paused != null) merged.paused = s.paused
          if (s.router != null) merged.router = s.router
          if (s.acceptMode != null) merged.acceptMode = s.acceptMode
          await tx.query(`UPDATE projects SET settings = $1 WHERE id = $2`, [JSON.stringify(merged), p.projectId])
          await tx.query(`UPDATE projects SET version = version + 1 WHERE id = $1`, [p.projectId])
        })
        if (s.router != null || s.paused === true) await engine.resetRouting(p.projectId)
        await engine.evaluateDue(p.projectId)
        return ctx.json({ ok: true })
      }
      default:
        return ctx.json({ ok: false, error: `未知动作 ${action}` }, 400)
    }
  })

  /** 画布布局（持久化在 kv）。 */
  app.get('/__dsh_a2a/canvas-layout', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    const rows = await db.query(`SELECT value FROM kv WHERE project_id = $1 AND key = 'canvas-layout'`, [p.projectId])
    const layout = rows.length > 0 ? (rows[0] as Record<string, unknown>).value : undefined
    ctx.json({ layout })
  })

  app.post('/__dsh_a2a/canvas-layout', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    const b = readBody<{ action?: string; layout?: unknown }>(ctx)
    if (b.action === 'save' || b.action === 'load') {
      if (b.action === 'save' && b.layout != null) {
        await db.query(
          `INSERT INTO kv (project_id, key, value) VALUES ($1,'canvas-layout',$2)
           ON CONFLICT (project_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [p.projectId, JSON.stringify(b.layout)])
        return ctx.json({ ok: true, layout: b.layout })
      }
      const rows = await db.query(`SELECT value FROM kv WHERE project_id = $1 AND key = 'canvas-layout'`, [p.projectId])
      return ctx.json({ ok: true, layout: rows.length > 0 ? (rows[0] as Record<string, unknown>).value : undefined })
    }
    ctx.json({ ok: false, error: '未知 action' }, 400)
  })

  // Canvas groups organise project members without changing account permissions.
  app.post('/__dsh_a2a/canvas', async ctx => {
    const p = await resolveProject(db, ctx)
    if (!p) return unauthorized(ctx)
    const b = readBody<{type:string;name?:string;team?:string;ids?:string[];ops?:Array<{op:string;id:string}>}>(ctx)
    const name = String(b.name ?? b.team ?? '').trim()
    if (!name || name.length>40) return ctx.json({error:'请在团队成员页管理项目身份'},400)
    const result = await db.tx(async tx => {
      await tx.query('SELECT id FROM projects WHERE id=$1 FOR UPDATE', [p.projectId])
      const members = (await tx.query(`SELECT user_id,agent_id FROM members WHERE project_id=$1 AND NOT suspended`, [p.projectId])).rows
      const all = members.map(m=>m.agent_id?'agent:'+m.agent_id:'user:'+m.user_id)
      const row = (await tx.query("SELECT value FROM kv WHERE project_id=$1 AND key='groups'", [p.projectId])).rows[0]
      const groups = (row?.value ?? []) as Array<{name:string;ids:string[]}>
      const group = groups.find(g=>g.name===name)
      const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter(i=>all.includes(i)))] : []
      if (name==='main') return {error:'主组包含所有成员，框选卡片后点击建队即可另建分组'}
      if (b.type==='create-team') {
        if (group || ids.length<2) return {error:'请选择至少两名成员并使用新组名'}
        groups.push({name,ids})
      } else if (!group) return {error:'该分组不存在'}
      else if (b.type==='remove-team') groups.splice(groups.indexOf(group),1)
      else if (b.type==='add-member') group.ids=[...new Set([...group.ids,...ids])]
      else if (b.type==='remove-member') group.ids=group.ids.filter(i=>!ids.includes(i))
      else if (b.type==='reorder' && Array.isArray(b.ops)) {
        for (const op of b.ops) {
          group.ids=group.ids.filter(i=>i!==op.id)
          if (op.op==='add' && all.includes(op.id)) group.ids.push(op.id)
        }
      } else return {error:'请在团队成员页配置派工角色'}
      await tx.query(`INSERT INTO kv (project_id,key,value) VALUES ($1,'groups',$2)
        ON CONFLICT (project_id,key) DO UPDATE SET value=EXCLUDED.value`,[p.projectId,JSON.stringify(groups)])
      await tx.query('UPDATE projects SET version=version+1 WHERE id=$1',[p.projectId])
      return {ok:true}
    })
    ctx.json(result, result.ok ? 200 : 400)
  })
}
