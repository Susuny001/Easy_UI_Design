/**
 * 状态序列化：把 Neon 中的领域状态渲染成 Nexus 工作台的两个契约
 * （workbench.ts 的 StateBody 与 wb-superagent.ts 的 SaState）。
 * 304 缓存：内存版本号与 projects.version 同步，空闲轮询不触库。
 */
import type { Db } from '../db.js'
import type { Engine } from './engine.js'
import { hashId } from '../util.js'

export class VersionCache {
  private versions = new Map<string, number>()
  get(projectId: string): number | undefined { return this.versions.get(projectId) }
  set(projectId: string, v: number): void { this.versions.set(projectId, v) }
  bump(projectId: string): void { this.versions.set(projectId, (this.versions.get(projectId) ?? 0) + 1) }
}

export class StateView {
  constructor(private db: Db, private engine: Engine) {}

  async dbVersion(projectId: string): Promise<number> {
    const rows = await this.db.query(`SELECT version FROM projects WHERE id = $1`, [projectId])
    return rows.length > 0 ? Number((rows[0] as Record<string, unknown>).version) : 0
  }

  /** GET /__dsh_a2a/state 响应体。 */
  async stateBody(projectId: string, userId: string): Promise<Record<string, unknown>> {
    const [proj, members, agents, tickets, events, outbox, dispatches] = await Promise.all([
      this.db.query(`SELECT name, slug, description, settings FROM projects WHERE id = $1`, [projectId]),
      this.db.query(`SELECT id, kind, user_id, agent_id, role, display_name, suspended FROM members WHERE project_id = $1 ORDER BY created_at`, [projectId]),
      this.db.query(`SELECT id, name, role, status, last_seen_at FROM agents WHERE project_id = $1`, [projectId]),
      this.engine.listTickets(projectId),
      this.db.query(`SELECT id, kind, payload, at FROM events WHERE project_id = $1 ORDER BY id DESC LIMIT 40`, [projectId]),
      this.db.query(`SELECT id, kind, status, created_at, sent_at, text, ticket_id FROM outbox WHERE project_id = $1 ORDER BY created_at DESC LIMIT 30`, [projectId]),
      this.db.query(`SELECT am.id, am.kind, am.created_at, am.read_at, a.name AS agent FROM agent_messages am JOIN agents a ON a.id = am.agent_id WHERE am.project_id = $1 ORDER BY am.id DESC LIMIT 30`, [projectId]),
    ])
    const agentRows = agents as Array<Record<string, unknown>>
    const memberRows = members as Array<Record<string, unknown>>
    const live = (name: string): boolean => {
      const ag = agentRows.find(a => String(a.name) === name)
      if (ag == null) return false
      if (String(ag.status) !== 'active') return false
      const seen = ag.last_seen_at == null ? 0 : Date.now() - new Date(String(ag.last_seen_at)).getTime()
      return seen < 10 * 60_000
    }
    const teamName = 'main'
    const sessionRows = memberRows.map(m => ({
      id: m.kind === 'agent' ? `agent:${String(m.agent_id)}` : `user:${String(m.user_id)}`,
      label: String(m.display_name),
      name: String(m.display_name),
      team: teamName,
      description: m.kind === 'agent' ? `AI 成员（${String(m.role)}）` : '人类成员',
      joined: true,
      live: m.kind === 'agent' ? live(String(m.display_name)) : String(m.user_id) === userId,
    }))
    const canvasMembers = memberRows.map(m => ({
      id: m.kind === 'agent' ? `agent:${String(m.agent_id)}` : `user:${String(m.user_id)}`,
      team: teamName,
      joined: true,
      live: m.kind === 'agent' ? live(String(m.display_name)) : String(m.user_id) === userId,
      remote: m.kind === 'agent',
    }))
    const activity = (events as Array<Record<string, unknown>>).slice().reverse().map(e => {
      const p = (e.payload ?? {}) as Record<string, unknown>
      return {
        ts: new Date(String(e.at)).getTime(),
        dir: String(e.kind).startsWith('trigger.') ? 'in' : 'out',
        team: teamName,
        peer: String(p.actor ?? p.member ?? p.ticketId ?? 'platform'),
        ok: true,
      }
    })
    const tasks = (dispatches as Array<Record<string, unknown>>).map(d => ({
      taskId: `dm-${String(d.id)}`,
      team: String(d.agent),
      startedAt: new Date(String(d.created_at)).getTime(),
      status: d.read_at == null ? 'pending' : 'done',
      brief: `${String(d.kind)} → ${String(d.agent)}`,
      direction: 'outbound',
      settleable: false,
    }))
    const remote = agentRows.map(a => ({
      memberRef: `agent:${String(a.id)}`,
      team: teamName,
      name: String(a.name),
      origin: 'codex-cloud',
      via: String(a.status) === 'active' ? '凭证有效' : '凭证已吊销',
    }))
    return {
      zone: 'superteam',
      version: '1.0.0',
      sessions: sessionRows,
      canvas: {
        teams: [{
          name: teamName,
          team: teamName,
          members: canvasMembers,
          superagentTeam: true,
        }],
        revision: 1,
      },
      peers: [],
      remote,
      activity,
      tasks,
      tasksDead: [],
      archived: [],
      scopeHints: { hint: '成员可拖入团队画布编排；AI 成员通过「接入我的 AI」加入。' },
      registry: { teams: [{ team: teamName, members: memberRows.map(m => String(m.display_name)), live: sessionRows.filter(s => s.live).length }] },
    }
  }

  /** GET /__dsh_a2a/superagent 响应体（SaState）。 */
  async saState(projectId: string): Promise<Record<string, unknown>> {
    const [projRows, tickets, threads, decisions, triggers, members, agents, healths] = await Promise.all([
      this.db.query(`SELECT settings FROM projects WHERE id = $1`, [projectId]),
      this.engine.listTickets(projectId),
      this.db.query(`SELECT project_id, key, ref_source, ref_id, label, created_at, last_at, state FROM threads WHERE project_id = $1 ORDER BY last_at DESC NULLS LAST LIMIT 30`, [projectId]),
      this.db.query(`SELECT id, thread_key, kind, at, trigger_ids, ticket_id, reason, decided_by FROM decisions WHERE project_id = $1 ORDER BY at DESC LIMIT 60`, [projectId]),
      this.db.query(`SELECT id, source, actor_id, actor_kind, person, at, thread_key, text FROM triggers WHERE project_id = $1 ORDER BY at DESC LIMIT 120`, [projectId]),
      this.db.query(`SELECT id, kind, role, display_name FROM members WHERE project_id = $1 AND suspended = false`, [projectId]),
      this.db.query(`SELECT a.id, a.name, a.role, a.status FROM agents a JOIN members m ON m.agent_id = a.id WHERE m.project_id = $1`, [projectId]),
      this.engine ? this.db.query(`SELECT 1`).then(() => []) : [],
    ])
    void healths
    const settings = ((projRows[0] as Record<string, unknown> | undefined)?.settings ?? {}) as Record<string, unknown>
    const memberRows = members as Array<Record<string, unknown>>
    const agentRows = agents as Array<Record<string, unknown>>
    const routerName = String(settings.router ?? (agentRows.find(a => String(a.role) === 'router') ?? { name: memberRows.find(m => String(m.role) === 'router')?.display_name ?? '' }).name ?? '')
    const triggerList = triggers as Array<Record<string, unknown>>
    const decisionList = decisions as Array<Record<string, unknown>>
    const threadRows = threads as Array<Record<string, unknown>>

    const saThreads = threadRows.map(th => {
      const state = (th.state ?? {}) as { subscriptions?: string[]; evaluating?: { id: string; deadline: string } | null; queued?: string[] }
      const thKey = String(th.key)
      const thTriggers = triggerList
        .filter(t => String(t.thread_key) === thKey)
        .slice(0, 12).reverse()
        .map(t => ({
          id: String(t.id),
          actor: { source: String(t.source), id: String(t.actor_id) },
          at: String(t.at),
          text: String(t.text),
          disposition: { person: t.person === true },
        }))
      const thDecisions = decisionList
        .filter(d => String(d.thread_key) === thKey)
        .slice(0, 8)
        .map(d => ({
          id: String(d.id), kind: String(d.kind), at: String(d.at),
          ticketId: d.ticket_id == null ? undefined : String(d.ticket_id),
          triggerIds: (d.trigger_ids ?? []) as string[],
          reason: d.reason ?? undefined,
        }))
      return {
        key: thKey,
        ref: { source: String(th.ref_source), id: String(th.ref_id) },
        createdAt: String(th.created_at),
        lastAt: th.last_at == null ? null : String(th.last_at),
        evaluating: state.evaluating == null ? null : { id: state.evaluating.id, deadline: state.evaluating.deadline },
        triggers: thTriggers,
        decisions: thDecisions,
        replies: [],
      }
    })

    const saTickets = tickets.map(t => {
      const stage = this.engine.stageOf(t)
      const last = t.assignments.length > 0 ? t.assignments[t.assignments.length - 1] : undefined
      return {
        id: t.id,
        title: t.title,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        mandate: {
          strength: t.mandate.strength, scope: t.mandate.scope,
          basis: { via: t.mandate.basis.via },
          actor: t.mandate.actor,
        },
        channels: t.channels,
        ended: t.ended ?? undefined,
        attention: last?.question != null ? { question: last.question } : undefined,
        follows: t.follows.map(f => ({ thread: f.thread, closed: f.closed })),
        delivery: t.delivery ?? undefined,
        assignments: t.assignments.map(a => ({
          id: a.id, state: a.state,
          report: a.report == null ? undefined : { state: a.report.state, summary: a.report.summary, at: a.report.at },
        })),
        inputs: t.inputs.map(i => ({ id: i.id, text: i.text, person: i.person, read: i.readAt != null })),
        stage,
      }
    })

    return {
      settings: {
        router: routerName,
        members: memberRows.filter(m => String(m.role) !== 'human').map(m => String(m.display_name)),
        acceptMode: String(settings.acceptMode ?? 'manual'),
        paused: settings.paused === true,
        sources: { workbench: true, a2a: true },
        remoteMembers: agentRows.map(a => ({
          ref: `agent:${String(a.id)}`, key: String(a.status) === 'active' ? 'pinned' : 'revoked', url: '/api/v1',
        })),
        allowed: { github: [] },
      },
      policyVersion: 'v1-' + hashId('policy', projectId).slice(0, 8),
      teams: [{ id: '' }],
      threads: saThreads,
      tickets: saTickets,
      health: [],
      a2a: { enabled: true, address: null, health: {} },
      executor: {
        bindings: tickets.flatMap(t => {
          const a = [...t.assignments].reverse().find(x => x.state !== 'ended')
          return a != null ? [{ member: a.member, ticketId: t.id, at: a.startedAt ?? t.updated_at }] : []
        }),
      },
    }
  }
}
