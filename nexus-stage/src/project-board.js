import { createPlanningView } from './planning-view'
import { createSaveLoop } from './layout-wire'
import { api } from '../../web/ui.js'

export async function mountBoard(host, id) {
  const call = (path, body, options) =>
    api('/__dsh_a2a/' + path, body, { headers: { 'X-Project-Id': id }, ...options })
  const board = createPlanningView({
    onDirty: () => save.markDirty(),
    onLampClick: () => save.retry(),
    async onCanvasAction(action) {
      try {
        await call('canvas', action)
        await load()
        return true
      } catch (err) {
        board.notice('error', err.message)
        return false
      }
    },
    viewportStore: {
      get: (bucket) => JSON.parse(sessionStorage.getItem('board:' + id + bucket) || 'null'),
      set: (bucket, v) => sessionStorage.setItem('board:' + id + bucket, JSON.stringify(v)),
    },
  })
  const save = createSaveLoop({
    snapshot: () => board.snapshotDoc(),
    send: (layout, options) => call('canvas-layout', { action: 'save', layout }, options),
    schedule(fn, ms) {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    now: Date.now,
    onLamp: (status) => board.setLamp(status),
    onAdopt: (layout) => board.adoptExternalLayout(layout),
    onHttpError: () => board.notice('error', '布局未保存，请重试'),
  })
  const load = async () => {
    const state = await call('state')
    board.reconcile({ sessions: state.sessions, teams: state.canvas.teams, peerCount: 0 })
  }
  host.append(board.root)
  board.activate()
  board.adoptExternalLayout((await call('canvas-layout')).layout ?? null)
  await load()
  window.addEventListener('pagehide', () => save.flush())
}
