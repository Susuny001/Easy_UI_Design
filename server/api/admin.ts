/**
 * 管理员能力（按用户要求写死：仅此邮箱为站点管理员，不分发他人）。
 * 可看所有用户与最近登录时间、删除他人账号。
 */
import type { Db } from '../db.js'
import type { App, Ctx } from './http.js'
import { isoOf } from '../util.js'

/** 站点管理员邮箱（写死）。 */
export const ADMIN_EMAILS = new Set(['susuny001@gmail.com'])

export function isAdminEmail(email: string): boolean {
  return ADMIN_EMAILS.has(email.trim().toLowerCase())
}

export function registerAdminRoutes(app: App, db: Db): void {
  /** 当前登录用户（cookie 或 X-API-Key），返回邮箱供管理员判定。 */
  const currentUser = async (ctx: Ctx): Promise<{ id: string; email: string } | null> => {
    const token = ctx.cookies['st_session'] ?? (ctx.req.headers['x-api-key'] as string | undefined)
    if (token == null || !token.startsWith('web_')) return null
    const rows = await db.query(
      `SELECT u.id, u.email FROM login_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.expires_at > now()`, [token])
    if (rows.length === 0) return null
    const r = rows[0] as Record<string, unknown>
    return { id: String(r.id), email: String(r.email) }
  }
  const requireAdmin = async (ctx: Ctx): Promise<{ id: string; email: string } | null> => {
    const u = await currentUser(ctx)
    if (u == null) { ctx.json({ error: '请先登录' }, 401); return null }
    if (!isAdminEmail(u.email)) { ctx.json({ error: '仅站点管理员可访问' }, 403); return null }
    return u
  }

  /** 全站用户列表 + 最近登录时间。 */
  app.get('/api/admin/users', async ctx => {
    const me = await requireAdmin(ctx)
    if (me == null) return
    const rows = await db.query(
      `SELECT u.id, u.name, u.email, u.created_at, u.last_login_at,
              (SELECT count(*)::int FROM members m WHERE m.user_id = u.id) AS member_of,
              (SELECT count(*)::int FROM projects p WHERE p.owner_id = u.id) AS owned,
              EXISTS (SELECT 1 FROM login_sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS online
       FROM users u ORDER BY u.created_at`)
    ctx.json({
      users: (rows as Array<Record<string, unknown>>).map(u => ({
        id: String(u.id), name: String(u.name), email: String(u.email),
        createdAt: isoOf(u.created_at),
        lastLoginAt: u.last_login_at == null ? null : isoOf(u.last_login_at),
        memberOf: Number(u.member_of ?? 0), owned: Number(u.owned ?? 0),
        online: u.online === true, isSelf: String(u.id) === me.id,
      })),
    })
  })

  /** 删除他人账号：会话、成员关系、其名下项目（级联工单等）一并清理。 */
  app.post('/api/admin/users/:id/delete', async ctx => {
    const me = await requireAdmin(ctx)
    if (me == null) return
    const targetId = ctx.params.id
    if (targetId === me.id) return ctx.json({ error: '不能删除自己' }, 400)
    const target = await db.query(`SELECT id, email, name FROM users WHERE id = $1`, [targetId])
    if (target.length === 0) return ctx.json({ error: '用户不存在' }, 404)
    const t = target[0] as Record<string, unknown>
    if (isAdminEmail(String(t.email))) return ctx.json({ error: '不能删除管理员账号' }, 400)
    await db.tx(async tx => {
      await tx.query(`DELETE FROM invites WHERE created_by = $1`, [targetId])
      await tx.query(`UPDATE agents SET created_by = NULL WHERE created_by = $1`, [targetId])
      await tx.query(`DELETE FROM login_sessions WHERE user_id = $1`, [targetId])
      await tx.query(`DELETE FROM members WHERE user_id = $1`, [targetId])
      await tx.query(`DELETE FROM projects WHERE owner_id = $1`, [targetId])
      await tx.query(`DELETE FROM users WHERE id = $1`, [targetId])
    })
    ctx.json({ ok: true, deleted: String(t.email) })
  })
}
