/**
 * GitHub Webhook：/hooks/github/:projectId，HMAC-SHA256 验签，X-GitHub-Delivery 去重。
 * 事件 → 领域 Trigger：issue/PR/评论/push/CI；PR 关闭/合并 → threadClosed → 工单收尾。
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { Db } from '../db.js'
import type { App, Ctx } from './http.js'
import type { Engine } from '../engine/engine.js'
import type { Effects } from '../engine/effects.js'

export interface GithubDeps {
  db: Db
  engine: Engine
  effects: Effects
}

export function registerGithubRoutes(app: App, deps: GithubDeps): void {
  const { db, engine, effects } = deps

  const verify = (secret: string, body: string, signature: string | undefined): boolean => {
    if (signature == null) return false
    const mac = 'sha256=' + createHmac('sha256', secret).update(body, 'utf8').digest('hex')
    const a = Buffer.from(mac, 'utf8')
    const b = Buffer.from(signature, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
  }

  app.post('/hooks/github/:projectId', async ctx => {
    const projectId = ctx.params.projectId
    const hook = await db.query(`SELECT repo, secret FROM github_hooks WHERE project_id = $1`, [projectId])
    if (hook.length === 0) return ctx.json({ error: '这个项目没有绑定 GitHub 仓库' }, 404)
    const repo = String((hook[0] as Record<string, unknown>).repo)
    const secret = String((hook[0] as Record<string, unknown>).secret)
    const raw = typeof ctx.body === 'string' ? ctx.body : JSON.stringify(ctx.body ?? {})
    const sig = (ctx.req.headers['x-hub-signature-256'] as string | undefined) ?? (ctx.req.headers['x-hub-signature'] as string | undefined)
    if (!verify(secret, raw, sig)) return ctx.json({ error: '签名不对' }, 401)
    const delivery = String(ctx.req.headers['x-github-delivery'] ?? '')
    const event = String(ctx.req.headers['x-github-event'] ?? 'push')
    const payload = (ctx.body ?? {}) as Record<string, unknown>
    if (delivery.length > 0) {
      const dup = await db.query(`SELECT 1 FROM github_events WHERE delivery_id = $1`, [delivery])
      if (dup.length > 0) return ctx.json({ ok: true, deduped: true })
      await db.query(`INSERT INTO github_events (delivery_id, project_id, event, payload) VALUES ($1,$2,$3,$4)`,
        [delivery, projectId, event, JSON.stringify(payload)])
    }
    await db.query(`UPDATE github_hooks SET events_received = events_received + 1, last_event_at = now() WHERE project_id = $1`, [projectId])
    let created = 0
    const p = payload as {
      action?: string
      issue?: { number: number; title: string; html_url: string; state: string; body?: string }
      pull_request?: { number: number; title: string; html_url: string; state: string; merged?: boolean; body?: string }
      comment?: { body: string; html_url: string }
      sender?: { login: string; type?: string }
      repository?: { full_name: string }
      commits?: Array<{ message: string }>
      ref?: string
    }
    const actor = p.sender?.login ?? 'github'
    const isBot = (p.sender?.type ?? 'User') === 'Bot'
    const mkThread = (n: number): string => `gh:${repo}#${n}`
    const base = { source: 'github', actorId: actor, actorKind: 'github', person: !isBot, meta: { repo, event } }

    try {
      if (event === 'issues' && p.issue != null) {
        const n = p.issue.number
        const text = p.action === 'opened'
          ? `Issue #${n}「${p.issue.title}」${p.issue.body ?? ''}`
          : `Issue #${n} ${p.action ?? ''}（${p.issue.state}）`
        const r = await engine.receive(projectId, {
          ...base, ext: `issue:${n}:${p.action ?? 'update'}:${delivery}`, text, thread: mkThread(n),
          threadLabel: `#${n} ${p.issue.title}`, threadRef: { source: 'github', id: String(n) },
        })
        if (r === 'stored') created++
        if ((p.action === 'closed' || p.action === 'reopened') && p.issue.state === 'closed') {
          await engine.threadClosed(projectId, mkThread(n), 'closed')
        }
      } else if (event === 'issue_comment' && p.comment != null && p.issue != null) {
        const n = p.issue.number
        const r = await engine.receive(projectId, {
          ...base, ext: `comment:${p.comment.html_url}`, text: `评论 #${n}：${p.comment.body}`,
          thread: mkThread(n), threadLabel: `#${n} ${p.issue.title}`, threadRef: { source: 'github', id: String(n) },
        })
        if (r === 'stored') created++
      } else if (event === 'pull_request' && p.pull_request != null) {
        const n = p.pull_request.number
        const text = p.action === 'opened'
          ? `PR #${n}「${p.pull_request.title}」${p.pull_request.body ?? ''}`
          : `PR #${n} ${p.action ?? ''}${p.pull_request.merged === true ? '（已合并）' : ''}`
        const r = await engine.receive(projectId, {
          ...base, ext: `pull:${n}:${p.action ?? 'update'}:${delivery}`, text, thread: mkThread(n),
          threadLabel: `PR #${n} ${p.pull_request.title}`, threadRef: { source: 'github', id: String(n) },
        })
        if (r === 'stored') created++
        if (p.action === 'closed') {
          await engine.threadClosed(projectId, mkThread(n), p.pull_request.merged === true ? 'merged' : 'closed')
        }
      } else if (event === 'pull_request_review' && p.pull_request != null) {
        const n = p.pull_request.number
        const r = await engine.receive(projectId, {
          ...base, ext: `review:${n}:${delivery}`, text: `PR #${n} 收到 review（${p.action ?? ''}）`,
          thread: mkThread(n), threadLabel: `PR #${n} ${p.pull_request.title}`, threadRef: { source: 'github', id: String(n) },
        })
        if (r === 'stored') created++
      } else if (event === 'push') {
        const count = p.commits?.length ?? 0
        const r = await engine.receive(projectId, {
          ...base, ext: `push:${p.ref ?? ''}:${delivery}`, text: `push 到 ${p.ref ?? '?'}：${count} 个提交`,
          thread: `gh:${repo}:push`, threadLabel: `${repo} 提交流`, threadRef: { source: 'github', id: 'push' },
        })
        if (r === 'stored') created++
      } else {
        // 其他事件记为事件日志
        await engine.recordEvent(projectId, 'github.event', { event, actor, repo })
      }
    } catch (err) {
      console.error('[github] 事件转换失败', (err as Error).message)
    }
    await engine.evaluateDue(projectId)
    await effects.processDue()
    ctx.json({ ok: true, event, triggers: created })
  })

  /** 项目绑定 GitHub 仓库（成员操作，绑定后用 secret 配置 GitHub Webhook）。 */
  app.post('/api/projects/:id/github', async ctx => {
    const token = ctx.cookies['st_session'] ?? (ctx.req.headers['x-api-key'] as string | undefined) ?? ''
    const session = await db.query(
      `SELECT s.user_id FROM login_sessions s JOIN members m ON m.project_id = $1 AND m.user_id = s.user_id
       WHERE s.id = $2 AND s.expires_at > now()`, [ctx.params.id, token])
    if (session.length === 0) return ctx.json({ error: '请先登录且为项目成员' }, 401)
    const b = (ctx.body ?? {}) as { repo?: string }
    const repo = String(b.repo ?? '').trim()
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return ctx.json({ error: '仓库格式应为 owner/name' }, 400)
    const secret = 'whsec_' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
    await db.query(
      `INSERT INTO github_hooks (project_id, repo, secret) VALUES ($1,$2,$3)
       ON CONFLICT (project_id) DO UPDATE SET repo = EXCLUDED.repo, secret = EXCLUDED.secret`,
      [ctx.params.id, repo, secret])
    ctx.json({ ok: true, repo, secret, webhookUrl: `/hooks/github/${ctx.params.id}` })
  })
}
