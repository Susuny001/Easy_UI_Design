/**
 * Effects：持久化副作用队列（上游 src/app/effects.ts 的适配）。
 * kind/key 唯一；入队在命令事务内，执行在提交后；失败指数退避。
 * 处理时机：每次写入后的 afterWrite + 周期性 pass（Serverless 环境重启后由 pass 恢复执行）。
 */
import type { Db } from '../db.js'
import type { Engine } from './engine.js'
import { nowIso } from '../util.js'

export class Effects {
  private chain: Promise<number> = Promise.resolve(0)

  constructor(private db: Db, private engine: Engine, private bumpLocal: (projectId: string) => void) {}

  /** 处理到期副作用；串行化：并发调用依序各跑一轮，返回各自处理的行数。 */
  async processDue(limit = 50): Promise<number> {
    const run = this.chain.catch(() => 0).then(() => this.runOnce(limit))
    this.chain = run.catch(() => 0)
    return run
  }

  private async runOnce(limit: number): Promise<number> {
    const due = await this.db.query<{ id: number; project_id: string; kind: string; key: string; payload: Record<string, unknown>; attempts: number }>(
      `SELECT id, project_id, kind, key, payload, attempts FROM effects
       WHERE state = 'waiting' AND due_at <= now() ORDER BY id LIMIT $1`, [limit])
    let done = 0
    for (const row of due) {
      try {
        const ok = await this.run(row)
        if (ok) {
          await this.db.query(`UPDATE effects SET state = 'done' WHERE id = $1`, [row.id])
          done++
        }
      } catch (err) {
        const attempts = row.attempts + 1
        const backoff = Math.min(60_000 * 2 ** Math.min(attempts, 6), 3_600_000)
        await this.db.query(
          `UPDATE effects SET attempts = $1, last_error = $2, due_at = now() + ($3 || ' milliseconds')::interval WHERE id = $4`,
          [attempts, String((err as Error).message).slice(0, 300), String(backoff), row.id])
        console.error(`[effects] ${row.kind}/${row.key} 失败（第 ${attempts} 次）：${(err as Error).message}`)
      }
    }
    return done
  }

  private async run(row: { id: number; project_id: string; kind: string; key: string; payload: Record<string, unknown> }): Promise<boolean> {
    const p = row.payload
    switch (row.kind) {
      case 'launch': {
        const ticketId = String(p.ticketId)
        const assignmentId = String(p.assignmentId)
        const t = await this.engine.getTicket(row.project_id, ticketId)
        if (t == null || t.ended !== null) return true // 工单已结束：放弃派工
        const a = t.assignments.find(x => x.id === assignmentId)
        if (a == null || a.state === 'ended') return true
        if (a.agentId == null) {
          // 指派给人类成员：无需邮箱投递
          a.state = 'running'; a.startedAt = nowIso()
          await this.saveAssignment(row.project_id, ticketId, t)
          return true
        }
        const routerName = await this.routerName(row.project_id)
        await this.db.query(
          `INSERT INTO agent_messages (project_id, agent_id, kind, payload) VALUES ($1,$2,'assignment',$3)`,
          [row.project_id, a.agentId, JSON.stringify({
            ticketId, assignmentId, title: t.title, member: a.member,
            scope: t.mandate.scope, channels: t.channels,
            originText: t.inputs.length > 0 ? undefined : undefined,
            brief: `请执行工单「${t.title}」；先 ack 后开工，用 report 上报。`,
            requestedBy: routerName,
            at: nowIso(),
          })])
        const asg = t.assignments.find(x => x.id === assignmentId)
        if (asg != null) { asg.launches = (asg.launches ?? 0) + 1 }
        await this.saveAssignment(row.project_id, ticketId, t)
        this.bumpLocal(row.project_id)
        return true
      }
      case 'delivery': {
        const ticketId = String(p.ticketId)
        const inputId = String(p.inputId)
        const t = await this.engine.getTicket(row.project_id, ticketId)
        if (t == null || t.ended !== null) return true
        const a = [...t.assignments].reverse().find(x => x.state !== 'ended')
        if (a == null || a.agentId == null) return true // 没有可投递的执行者：输入留在工单上
        await this.db.query(
          `INSERT INTO agent_messages (project_id, agent_id, kind, payload) VALUES ($1,$2,'input',$3)`,
          [row.project_id, a.agentId, JSON.stringify({ ticketId, inputId, ...p })])
        return true
      }
      case 'relay': {
        // 目标为 Router：投递候选卡 / 报告转达
        const router = await this.routerAgent(row.project_id)
        if (router == null) return true // 未配置 Router：候选卡留在 effects 中重试，直到 Router 接入
        await this.db.query(
          `INSERT INTO agent_messages (project_id, agent_id, kind, payload) VALUES ($1,$2,'candidate',$3)`,
          [row.project_id, router.id, JSON.stringify(p)])
        return true
      }
      case 'notice': {
        const router = await this.routerAgent(row.project_id)
        if (router == null) return true
        await this.db.query(
          `INSERT INTO agent_messages (project_id, agent_id, kind, payload) VALUES ($1,$2,'notice',$3)`,
          [row.project_id, router.id, JSON.stringify(p)])
        return true
      }
      case 'reply': {
        const outboxId = String(p.outboxId)
        // web 渠道：写入即送达（更新线程 last_at，收据 sent）
        await this.db.query(`UPDATE outbox SET status='sent', sent_at=now() WHERE id = $1 AND status='pending'`, [outboxId])
        return true
      }
      default:
        return true
    }
  }

  private async saveAssignment(projectId: string, ticketId: string, t: { assignments: Array<{ id: string; state: 'pending' | 'running' | 'ended'; startedAt?: string; launches?: number }> }): Promise<void> {
    const full = await this.engine.getTicket(projectId, ticketId)
    if (full == null) return
    full.assignments = full.assignments.map(a => {
      const upd = t.assignments.find(x => x.id === a.id)
      return upd != null ? { ...a, state: upd.state, startedAt: upd.startedAt ?? a.startedAt, launches: upd.launches ?? a.launches } : a
    })
    await this.db.query(
      `UPDATE tickets SET assignments = $1, updated_at = now() WHERE project_id = $2 AND id = $3`,
      [JSON.stringify(full.assignments), projectId, ticketId])
  }

  private async routerAgent(projectId: string): Promise<{ id: string; name: string } | null> {
    const rows = await this.db.query(
      `SELECT a.id, a.name FROM agents a JOIN members m ON m.agent_id = a.id
       WHERE m.project_id = $1 AND m.role = 'router' AND a.status = 'active' ORDER BY a.created_at LIMIT 1`, [projectId])
    return rows.length > 0 ? { id: String((rows[0] as Record<string, unknown>).id), name: String((rows[0] as Record<string, unknown>).name) } : null
  }

  private async routerName(projectId: string): Promise<string> {
    const r = await this.routerAgent(projectId)
    return r?.name ?? 'Router'
  }
}
