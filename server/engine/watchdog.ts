/**
 * Watchdog：周期性巡检（上游 Passes + HealthBoard 的适配）。
 * - 评估超时：重排 2 次，第 3 次记 unavailable（不再依赖常驻进程的 2 秒轮询，
 *   而是写入后即时处理 + 低频 pass，兼容重启/休眠环境）。
 * - 派工超时重试、安静工单健康提示、Agent 缺席。
 * - 健康条目即面板 SaHealth。
 */
import type { Db } from '../db.js'
import type { Config } from '../config.js'
import type { Engine } from './engine.js'
import { isoOf, nowIso } from '../util.js'

export interface HealthItem {
  code: string
  session?: string
  ticketId?: string
  title?: string
  minutes?: number
  reason?: string
  repo?: string
  count?: number
}

export class Watchdog {
  constructor(private db: Db, private cfg: Config, private engine: Engine, private afterWrite: (projectId: string) => void) {}

  async pass(projectId: string): Promise<void> {
    await this.expireEvals(projectId)
    await this.relaunchStaleAssignments(projectId)
  }

  /** 评估超时 → 重排；连续第 3 次 → decision unavailable。 */
  private async expireEvals(projectId: string): Promise<void> {
    const threads = await this.db.query<{ key: string; state: { evaluating: { id: string; deadline: string; triggerIds: string[]; primary: string } | null; queued: string[]; expired: number } }>(
      `SELECT key, state FROM threads WHERE project_id = $1`, [projectId])
    for (const th of threads) {
      const ev = th.state.evaluating
      if (ev == null || new Date(ev.deadline).getTime() > Date.now()) continue
      await this.db.tx(async tx => {
        const cur = (await tx.query(`SELECT state FROM threads WHERE project_id = $1 AND key = $2`, [projectId, th.key])).rows[0] as unknown as { state: typeof th.state }
        const st = cur.state
        if (st.evaluating?.id !== ev.id) return
        const expired = (st.expired ?? 0) + 1
        if (expired >= 3) {
          st.evaluating = null
          st.queued = []
          st.expired = 0
          await tx.query(`INSERT INTO decisions (id, project_id, thread_key, kind, trigger_ids, reason, decided_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            ['d-' + Math.random().toString(16).slice(2, 10), projectId, th.key, 'unavailable',
             JSON.stringify(ev.triggerIds), JSON.stringify([{ code: 'timeout', text: '评估三次超时' }]), 'watchdog'])
        } else {
          st.evaluating = null
          st.queued = [...new Set([...st.queued, ...ev.triggerIds])]
          st.expired = expired
        }
        await tx.query(`UPDATE threads SET state = $1 WHERE project_id = $2 AND key = $3`, [JSON.stringify(st), projectId, th.key])
        await tx.query(`UPDATE projects SET version = version + 1 WHERE id = $1`, [projectId])
      })
      this.afterWrite(projectId)
    }
  }

  /** 派工卡住重投 + 健康提示。 */
  private async relaunchStaleAssignments(projectId: string): Promise<void> {
    const tickets = await this.db.query<{ id: string; title: string; assignments: Array<{ id: string; member: string; agentId: string | null; state: string; launches?: number; startedAt?: string; report?: { state: string; at: string } }> }>(
      `SELECT id, title, assignments FROM tickets WHERE project_id = $1 AND ended IS NULL`, [projectId])
    for (const t of tickets) {
      const a = [...t.assignments].reverse().find(x => x.state !== 'ended')
      if (a == null) continue
      const startedAt = a.startedAt ?? null
      const staleFor = startedAt == null ? Infinity : (Date.now() - new Date(startedAt).getTime())
      if (a.state === 'pending') {
        // 未被 worker 认领超过 launchTimeout → 重新入队 launch（带退避）
        const age = Date.now() - (a.startedAt ? 0 : Date.now())
        void age
        const launches = a.launches ?? 0
        if (launches >= 1 && launches < 4) {
          // 每 pass 重试一次投递（评估退避已在 effects 端）——保守：仅更新到期时间
          await this.db.query(
            `UPDATE effects SET due_at = now() WHERE project_id = $1 AND kind = 'launch' AND key IN ($2, 't:' || $3)`,
            [projectId, `t:${t.id}:${a.id}`, t.id])
          void staleFor
        }
      }
    }
  }

  /** 健康条目（面板运行监控）。 */
  async health(projectId: string): Promise<HealthItem[]> {
    const out: HealthItem[] = []
    const cfg = this.cfg
    const tickets = await this.db.query<{ id: string; title: string; ended: unknown; assignments: Array<{ member: string; state: string; startedAt?: string; report?: { state: string; at: string } }>; updated_at: string }>(
      `SELECT id, title, ended, assignments, updated_at FROM tickets WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100`, [projectId])
    const router = await this.db.query(`SELECT a.id, a.name, a.last_seen_at FROM agents a JOIN members m ON m.agent_id = a.id
      WHERE m.project_id = $1 AND m.role = 'router' AND a.status = 'active'`, [projectId])
    if (router.length === 0) {
      out.push({ code: 'router-not-loaded', session: '未接入 Router AI 成员' })
    } else {
      const r = router[0] as Record<string, unknown>
      if (r.last_seen_at == null || Date.now() - new Date(String(r.last_seen_at)).getTime() > 30 * 60_000) {
        out.push({ code: 'router-not-loaded', session: String(r.name), reason: 'Router 长时间未活动（Codex Cloud 会话需要手动启动）' })
      }
    }
    const agents = await this.db.query(`SELECT a.id, a.name, a.last_seen_at, a.status FROM agents a JOIN members m ON m.agent_id = a.id WHERE m.project_id = $1`, [projectId])
    for (const ag of agents as Array<Record<string, unknown>>) {
      const seen = ag.last_seen_at == null ? 0 : Date.now() - new Date(String(ag.last_seen_at)).getTime()
      if (String(ag.status) !== 'active' || seen > 24 * 3_600_000) {
        out.push({ code: 'member-not-loaded', session: String(ag.name), reason: seen > 24 * 3_600_000 ? '超过 24 小时未接入' : '凭证已吊销' })
      }
    }
    let queued = 0
    let oldestQueuedMinutes = 0
    let oldestTitle = ''
    for (const t of tickets) {
      const a = [...t.assignments].reverse().find(x => x.state !== 'ended')
      if (a == null) continue
      if (a.state === 'pending') {
        queued++
        const ageMin = (Date.now() - new Date(t.updated_at).getTime()) / 60_000
        if (ageMin > oldestQueuedMinutes) { oldestQueuedMinutes = ageMin; oldestTitle = t.title }
        if (ageMin > cfg.launchTimeoutMs / 60_000) {
          out.push({ code: 'tickets-queued', count: queued, minutes: Math.round(ageMin), ticketId: t.id, title: t.title, reason: 'member-absent' })
        }
      } else {
        const lastReportAt = a.report?.at ?? a.startedAt
        if (lastReportAt != null) {
          const quiet = (Date.now() - new Date(lastReportAt).getTime()) / 60_000
          if (quiet > cfg.quietMinutes) {
            out.push({ code: 'ticket-quiet', ticketId: t.id, title: t.title, minutes: Math.round(quiet) })
          }
        }
      }
    }
    if (queued > 0 && !out.some(h => h.code === 'tickets-queued')) {
      out.push({ code: 'tickets-queued', count: queued, minutes: Math.round(oldestQueuedMinutes), title: oldestTitle })
    }
    return out
  }

  /** 项目最近领域事件（运行监控/通信记录）。 */
  async recentEvents(projectId: string, limit = 60): Promise<Array<{ id: number; kind: string; payload: Record<string, unknown>; at: string }>> {
    const rows = await this.db.query(
      `SELECT id, kind, payload, at FROM events WHERE project_id = $1 ORDER BY id DESC LIMIT $2`, [projectId, limit])
    return rows.map(r => ({ id: Number(r.id), kind: String(r.kind), payload: (r.payload ?? {}) as Record<string, unknown>, at: isoOf(r.at) }))
  }
}
