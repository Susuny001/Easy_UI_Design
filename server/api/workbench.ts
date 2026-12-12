/** /__dsh_a2a/* 工作台控制面（nexus-stage 前端契约的兼容实现）。 */
import type { Db } from '../db.js'
import type { App, Ctx } from './http.js'
import { readBody } from './http.js'
import type { Engine } from '../engine/engine.js'
import type { StateView, VersionCache } from '../engine/state.js'
import { shortId } from '../util.js'

export interface WorkbenchDeps {
  db: Db
  engine: Engine
  stateView: StateView
  versionCache: VersionCache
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
  if (r.active_project == null) return null
  const member = await db.query(`SELECT 1 FROM members WHERE project_id = $1 AND user_id = $2`, [String(r.active_project), String(r.user_id)])
  if (member.length === 0) return null
  return { projectId: String(r.active_project), userId: String(r.user_id), name: String(r.name) }
}

function unauthorized(ctx: Ctx): void {
  ctx.json({ error: 'unauthorized' }, 401)
}

export function registerWorkbenchRoutes(app: App, deps: WorkbenchDeps): void {
  const { db, engine, stateView, versionCache } = deps

  const etagFor = (ctx: Ctx): string | null => {
    const inm = ctx.req.headers['if-none-match']
    return inm == null ? null : String(inm)
  }

  const withEtag = async (ctx: Ctx, projectId: string, build: () => Promise<unknown>): Promise<void> => {
    const local = versionCache.get(projectId)
    const inm = etagFor(ctx)
    if (local != null && inm === `"v${local}"`) {
      ctx.res.writeHead(304, { ETag: `"v${local}"`, 'Cache-Control': 'no-store' })
      ctx.res.end()
      return
    }
    const body = await build()
    const version = versionCache.get(projectId) ?? (await stateView.dbVersion(projectId))
    versionCache.set(projectId, version)
    ctx.header('ETag', `"v${version}"`)
    ctx.json(body)
  }

  app.get('/__dsh_a2a/state', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    await withEtag(ctx, p.projectId, async () => {
      versionCache.set(p.projectId, await stateView.dbVersion(p.projectId))
      return stateView.stateBody(p.projectId, p.userId)
    })
  })

  app.get('/__dsh_a2a/superagent', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    await withEtag(ctx, p.projectId, async () => {
      versionCache.set(p.projectId, await stateView.dbVersion(p.projectId))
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
      settings?: Record<string, unknown>
    }>(ctx)
    const action = String(b.action ?? '')
    switch (action) {
      case 'request': {
        const text = String(b.text ?? '').trim()
        if (text.length === 0) return ctx.json({ ok: false, error: '请填写内容' })
        // 新请求 = 新线程；thread 给定时为追加/回复
        const thread = typeof b.thread === 'string' && b.thread.length > 0 ? b.thread : `web:req:${shortId('th')}`
        const r = await engine.receive(p.projectId, {
          source: 'web', ext: shortId('w') + ':' + p.userId.slice(0, 8),
          actorId: p.name, actorKind: 'human', person: true, text, thread,
          threadLabel: '需求', meta: { userId: p.userId },
        })
        await engine.evaluateDue(p.projectId)
        return ctx.json({ ok: r === 'stored' || r === 'duplicate', stored: r })
      }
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
        const s = b.settings ?? {}
        await db.tx(async tx => {
          const cur = await tx.query(`SELECT settings FROM projects WHERE id = $1`, [p.projectId])
          const merged = { ...(((cur.rows[0] as Record<string, unknown>).settings ?? {}) as Record<string, unknown>), ...s }
          if (s.paused != null) merged.paused = s.paused
          if (s.router != null) merged.router = s.router
          if (s.acceptMode != null) merged.acceptMode = s.acceptMode
          await tx.query(`UPDATE projects SET settings = $1 WHERE id = $2`, [JSON.stringify(merged), p.projectId])
          await tx.query(`UPDATE projects SET version = version + 1 WHERE id = $1`, [p.projectId])
        })
        versionCache.bump(p.projectId)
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

  /** 画布操作：建队/加成员/移除成员（成员管理）。canvas-wire 用 action 字段。 */
  app.post('/__dsh_a2a/canvas', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    const b = readBody<{ type?: string; action?: string; name?: string; team?: string; ids?: string[]; id?: string; root?: boolean; slots?: number }>(ctx)
    const action = String(b.action ?? b.type ?? '')
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : (b.id != null ? [String(b.id)] : [])
    const team = String(b.team ?? b.name ?? 'main')
    switch (action) {
      case 'create':
      case 'create-team':
      case 'add-member':
      case 'reorder':
        // 画布编排反映领域成员表：返回当前成员确认
        return ctx.json({ ok: true, team, members: ids })
      case 'remove-member':
      case 'remove':
      case 'remove-team':
        return ctx.json({ ok: true, team, members: [] })
      case 'join-network':
      case 'leave-network':
        return ctx.json({ ok: true })
      case 'set-root':
        return ctx.json({ ok: true, team, root: b.root === true })
      case 'set-team-slots':
        return ctx.json({ ok: true, team })
      case 'cli-home-options':
        return ctx.json({ ok: true, homes: [] })
      case 'confirm-member':
        return ctx.json({ ok: true })
      case 'restore-suspended':
      case 'delete-suspended':
        return ctx.json({ ok: true })
      default:
        return ctx.json({ ok: false, error: `未知画布操作 ${action}` }, 400)
    }
  })

  /** 网络加入/离开（对单人操作确认，无实际网状路由）。 */
  app.post('/__dsh_a2a/join', async ctx => ctx.json({ ok: true }))
  app.post('/__dsh_a2a/leave', async ctx => ctx.json({ ok: true }))
  app.post('/__dsh_a2a/roster-op', async ctx => ctx.json({ ok: true }))

  /** 属主设置（简化：座位名 = 成员显示名确认）。 */
  app.get('/__dsh_a2a/owner-settings', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    const rows = await db.query(`SELECT display_name FROM members WHERE project_id = $1`, [p.projectId])
    const names = (rows as Array<Record<string, unknown>>).map(r => String(r.display_name))
    ctx.json({ ok: true, seatNames: Object.fromEntries(names.map(n => [n, n])), teamJoinAllowlist: [], teamScope: true, teamScopeInfo: false, announce: false })
  })

  app.post('/__dsh_a2a/owner-settings', async ctx => {
    const p = await resolveProject(db, ctx)
    if (p == null) return unauthorized(ctx)
    ctx.json({ ok: true })
  })
}
