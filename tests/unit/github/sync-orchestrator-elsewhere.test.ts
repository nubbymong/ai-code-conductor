/**
 * The sync orchestrator keeps no tick for a session that has moved to another
 * machine (PARI42 pull request 1, #828 and #829).
 *
 * A session is registered while it runs here. If its tab is later started on a
 * machine, its timer would go on firing: the branch is read in a folder here and the
 * pull request of that branch is fetched, for a session whose folder is elsewhere.
 * The orchestrator asks its host at the start of each sync whether the session still
 * runs here; when it does not, the session is dropped there and then, and nothing is
 * read, fetched or emitted for it again.
 *
 * Time is a fake clock; nothing is read from disk and nothing is sent.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { SyncOrchestrator, type SyncStateEvent } from '../../../src/main/github/session/sync-orchestrator'
import type { CacheStore } from '../../../src/main/github/cache/cache-store'

const cacheStore = {
  load: async () => ({ repos: {}, lru: [] }),
  update: async (fn: (c: { repos: Record<string, unknown>; lru: string[] }) => Promise<void> | void) => { await fn({ repos: {}, lru: [] }) },
} as unknown as CacheStore

const INTEGRATION = { enabled: true, autoDetected: false } as const

interface Rig {
  orch: SyncOrchestrator
  away: { value: boolean }
  states: SyncStateEvent[]
  fetched: string[]
  branchReads: string[]
}

function rig(opts: { ask?: boolean; isElsewhere?: (id: string) => boolean | Promise<boolean> } = {}): Rig {
  const withAsk = opts.ask ?? true
  const away = { value: false }
  const states: SyncStateEvent[] = []
  const fetched: string[] = []
  const branchReads: string[] = []
  const orch = new SyncOrchestrator({
    cacheStore,
    getConfig: async () => null,
    emitData: () => {},
    emitSyncState: (p) => { states.push(p) },
    getBranch: async (id) => { branchReads.push(id); return 'main' },
    ...(withAsk ? { isElsewhere: opts.isElsewhere ?? (async () => away.value) } : {}),
    fetchers: {
      pr: async (ctx) => { fetched.push(`pr:${ctx.sessionId}`); return { status: 'empty' } },
      runs: async (ctx) => { fetched.push(`runs:${ctx.sessionId}`); return { status: 'ok', data: [] } },
      reviews: async () => ({ status: 'ok', data: [] }),
    },
  })
  return { orch, away, states, fetched, branchReads }
}

const turns = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0) }

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('a session that has moved to a machine is not synced again', () => {
  it('control: while it runs here the first sync is made at once and the next one at the background interval', async () => {
    const r = rig()
    r.orch.registerSession({ sessionId: 's1', slug: 'o/r', branch: 'main', integration: INTEGRATION })
    await turns()
    expect(r.fetched.filter((f) => f.startsWith('pr:'))).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 5_000)
    expect(r.fetched.filter((f) => f.startsWith('pr:')).length).toBeGreaterThanOrEqual(2)
    r.orch.unregisterSession('s1')
  })

  it('once its tab is started on a machine the next tick reads no branch, fetches nothing and emits nothing', async () => {
    const r = rig()
    r.orch.registerSession({ sessionId: 's1', slug: 'o/r', branch: 'main', integration: INTEGRATION })
    await turns()
    const before = { fetched: r.fetched.length, branches: r.branchReads.length, states: r.states.length }
    r.away.value = true
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(r.fetched.length).toBe(before.fetched)
    expect(r.branchReads.length).toBe(before.branches)
    expect(r.states.length).toBe(before.states)
    expect(vi.getTimerCount(), 'no timer is left armed for it').toBe(0)
  })

  it('a press of Sync now for it fetches nothing either, and arms no timer', async () => {
    const r = rig()
    r.orch.registerSession({ sessionId: 's1', slug: 'o/r', branch: 'main', integration: INTEGRATION })
    await turns()
    const fetchedBefore = r.fetched.length
    r.away.value = true
    await r.orch.syncNow('s1')
    expect(r.fetched.length).toBe(fetchedBefore)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(r.fetched.length).toBe(fetchedBefore)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('another session, still here, goes on syncing', async () => {
    // The host answers per session, and only s1 has moved.
    const moved = { value: false }
    const r = rig({ isElsewhere: async (id) => moved.value && id === 's1' })
    r.orch.registerSession({ sessionId: 's1', slug: 'o/r', branch: 'main', integration: INTEGRATION })
    r.orch.registerSession({ sessionId: 's2', slug: 'o/r2', branch: 'main', integration: INTEGRATION })
    await turns()
    r.fetched.length = 0
    moved.value = true
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 5_000)
    expect(r.fetched.some((f) => f.endsWith(':s1'))).toBe(false)
    expect(r.fetched.some((f) => f.endsWith(':s2'))).toBe(true)
    r.orch.stop()
  })

  it('a host that does not ask (none given) syncs as before', async () => {
    const r = rig({ ask: false })
    r.orch.registerSession({ sessionId: 's1', slug: 'o/r', branch: 'main', integration: INTEGRATION })
    await turns()
    expect(r.fetched.length).toBeGreaterThan(0)
    r.orch.stop()
  })
})
