import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TokenomicsSupervisor } from '../../../src/main/tokenomics/tk-supervisor'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import type { ForkedTkWorker } from '../../../src/main/tokenomics/fork-tokenomics-worker'
import { IPC } from '../../../src/shared/ipc-channels'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { tkFolders } from '../../helpers/tk-folders'

// The service's own lines in the main debug log, kept out of the real logger.
const logs = vi.hoisted(() => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => logs)

function fakeFork() {
  const t = new FakeTkWorkerTransport()
  t.onWorker((m) => {
    if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
    if (m.type === 'query') t.emitToMain({ type: 'query-result', id: m.id, rows: [{ ok: m.kind }] })
  })
  return { transport: t, kill: () => t.kill(), onExit: () => {}, _t: t }
}

// No account folders named yet, as the service starts one before its first look.
const baseOpts = () => ({ dbPath: ':memory:', pricing: {}, configs: [], ...tkFolders('/c', '/x', null), emit: () => {} })

describe('TokenomicsSupervisor', () => {
  it('starts, opens, and resolves queries', async () => {
    const sup = new TokenomicsSupervisor({ forkChild: fakeFork as any, ...baseOpts() })
    sup.start()
    const rows = await sup.query('summary', {})
    expect(rows).toEqual([{ ok: 'summary' }])
  })

  it('query rejects (never hangs) when worker not listening', async () => {
    const sup = new TokenomicsSupervisor({ forkChild: (() => { const t = new FakeTkWorkerTransport(); return { transport: t, kill: () => {}, onExit: () => {} } }) as any, ...baseOpts() })
    // not started -> not listening
    await expect(sup.query('summary', {})).rejects.toThrow()
  })

  it('forwards index-progress + index-complete to subscribers + tracks status', async () => {
    const fork = fakeFork()
    const sup = new TokenomicsSupervisor({ forkChild: (() => fork) as any, ...baseOpts() })
    let done = false
    const progresses: any[] = []
    sup.onIndexProgress((p) => progresses.push(p))
    sup.onIndexComplete(() => { done = true })
    sup.start()
    fork._t.emitToMain({ type: 'index-progress', filesDone: 1, filesTotal: 2, eventsIngested: 3, phase: 'initial' })
    fork._t.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 0, eventsTotal: 5 })
    expect(progresses).toHaveLength(1)
    expect(done).toBe(true)
    expect(sup.getIndexStatus().firstIndexComplete).toBe(true)
  })

  it('reports firstIndexComplete after a DRAINED sweep, including a reopen with firstIndex:false', () => {
    const fork = fakeFork()
    const sup = new TokenomicsSupervisor({ forkChild: (() => fork) as any, ...baseOpts() })
    sup.start()
    fork._t.emitToMain({ type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 9 })
    expect(sup.getIndexStatus().firstIndexComplete).toBe(true)
  })

  it('a sweep that finished WITHOUT draining does not count as a first index', () => {
    // This is the one that matters. A sweep finishing is not the same as every
    // file having been read: a per-tick byte budget means a multi-GB rollout
    // needs tens of sweeps. Latching on the message put the dashboard up over a
    // fraction of the user's spend and presented it as the whole figure.
    const fork = fakeFork()
    const sup = new TokenomicsSupervisor({ forkChild: (() => fork) as any, ...baseOpts() })
    sup.start()
    fork._t.emitToMain({ type: 'index-complete', firstIndex: false, drained: false, filesFailed: 0, eventsTotal: 3 })
    expect(sup.getIndexStatus().firstIndexComplete).toBe(false)
    expect(sup.getIndexStatus().indexing).toBe(true)
    // ...and the honest signal still arrives once the tree really is drained.
    fork._t.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 0, eventsTotal: 20 })
    expect(sup.getIndexStatus().firstIndexComplete).toBe(true)
  })

  it('query timeout rejects without hanging', async () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 }) /* never answers queries */ })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts(), queryTimeoutMs: 30 })
    sup.start()
    await expect(sup.query('summary', {})).rejects.toThrow(/timed out/)
  })

  it('surfaces an uncorrelated worker error as a fatal index status (stops indexing)', () => {
    const t = new FakeTkWorkerTransport()
    // Emulate a failed DB open: worker stays alive, never posts `ready`, and
    // posts an UNcorrelated error (no id).
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'error', message: 'open failed: disk I/O error' }) })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    const errs: any[] = []
    sup.onIndexError((s) => errs.push(s))
    sup.start()
    expect(errs).toHaveLength(1)
    expect(errs[0].error).toMatch(/open failed/)
    const status = sup.getIndexStatus()
    expect(status.error).toMatch(/open failed/)
    expect(status.indexing).toBe(false)          // no perpetual spinner
    expect(status.firstIndexComplete).toBe(false)
  })

  it('a correlated error still rejects its query and is NOT treated as fatal', async () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => {
      if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
      if (m.type === 'query') t.emitToMain({ type: 'error', id: m.id, message: 'bad query' })
    })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    const errs: any[] = []
    sup.onIndexError((s) => errs.push(s))
    sup.start()
    await expect(sup.query('summary', {})).rejects.toThrow(/bad query/)
    expect(errs).toHaveLength(0)
    expect(sup.getIndexStatus().error ?? null).toBe(null)
  })

  it('takes a completed index from the ready message, before any sweep runs', () => {
    // The supervisor learned this ONLY from a fresh index-complete, so a machine
    // whose index had been complete for months still showed "Indexing usage
    // data" on every launch — and showed it forever if the sweep wedged. The
    // line that fixed it had no test at all: deleting it left the whole suite
    // green, which is the state that lets a fix quietly stop working.
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 4200 }) })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    sup.start()
    const status = sup.getIndexStatus()
    expect(status.firstIndexComplete).toBe(true)
    expect(status.indexing).toBe(false)
    expect(status.eventsTotal).toBe(4200)
  })

  it('a ready that reports no completed index leaves the page indexing', () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 }) })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    sup.start()
    expect(sup.getIndexStatus().firstIndexComplete).toBe(false)
    expect(sup.getIndexStatus().indexing).toBe(true)
  })

  it('shutdown rejects pending queries and is safe', async () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 }) })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts(), queryTimeoutMs: 5000 })
    sup.start()
    const p = sup.query('summary', {})
    sup.shutdown()
    await expect(p).rejects.toThrow()
    expect(() => sup.shutdown()).not.toThrow()
  })

  // Mutation: one naming kept for all assistants while the worker is not ready turns this red: only the last is sent.
  it('keeps the latest naming of each assistant\'s account folders for a worker that is not ready yet', () => {
    const t = new FakeTkWorkerTransport()
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    sup.start()
    sup.setAccountFolders('codex', [{ dir: '/r/a', accountKey: 'codex:acct-a' }])
    sup.setAccountFolders('kite', [{ dir: '/k/a', accountKey: 'kite:acct-k' }])
    sup.setAccountFolders('codex', [{ dir: '/r/b', accountKey: 'codex:acct-b' }])
    const named = (): ToTkWorker[] => t.workerMessages.filter((m) => m.type === 'set-account-folders')
    expect(named()).toEqual([])
    t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
    expect(named()).toEqual([
      { type: 'set-account-folders', id: 'kite', dirs: [{ dir: '/k/a', accountKey: 'kite:acct-k' }] },
      { type: 'set-account-folders', id: 'codex', dirs: [{ dir: '/r/b', accountKey: 'codex:acct-b' }] },
    ])
    sup.shutdown()
  })

  // WP2 plan A13: each Codex account writes its transcripts in its own realm.
  // Usage track MP9: each folder goes with whose sessions it holds.
  it('hands the worker the Codex account folders with their account keys at open, and every change after', () => {
    const t = new FakeTkWorkerTransport()
    const seen: any[] = []
    t.onWorker((m) => {
      seen.push(m)
      if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
    })
    const A = { dir: '/r/a/sessions', accountKey: 'codex:acct-a' }
    const B = { dir: '/r/b/sessions', accountKey: 'codex:acct-b' }
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts(), accountFolders: [{ id: 'codex', dirs: [A] }] })
    sup.start()
    expect(seen.find((m) => m.type === 'open')).toMatchObject({ assistants: [{ id: 'claude', dir: '/c' }, { id: 'codex', dir: '/x' }], accountFolders: [{ id: 'codex', dirs: [A] }] })
    const next = [A, B]
    sup.setAccountFolders('codex', next)
    expect(seen.at(-1)).toEqual({ type: 'set-account-folders', id: 'codex', dirs: [A, B] })
    // A copy: the caller's array changing later changes nothing sent.
    next[1].accountKey = 'codex:acct-z'
    expect(seen.at(-1).dirs[1].accountKey).toBe('codex:acct-b')
  })

  it('a restarted worker is opened with the folders as they were set, whatever the caller changed since', async () => {
    const t = new FakeTkWorkerTransport()
    const seen: any[] = []
    let exit: () => void = () => {}
    t.onWorker((m) => {
      seen.push(m)
      if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
    })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: (cb: () => void) => { exit = cb } })) as any, ...baseOpts() })
    sup.start()
    const next = [{ dir: '/r/a/sessions', accountKey: 'codex:acct-a' }]
    sup.setAccountFolders('codex', next)
    next[0].accountKey = 'codex:acct-z'
    exit()
    for (let i = 0; i < 100 && seen.filter((m) => m.type === 'open').length < 2; i++) await new Promise((r) => setTimeout(r, 10))
    expect(seen.filter((m) => m.type === 'open').at(-1).accountFolders).toEqual([{ id: 'codex', dirs: [{ dir: '/r/a/sessions', accountKey: 'codex:acct-a' }] }])
    sup.shutdown()
  })

  // MP9 round 1 (Q-4): the worker is told whether the account folders have
  // been named, so it does not settle the one-off attribution before.
  it('opens the worker saying whether the account folders are named yet, and a restarted one as they are now', async () => {
    const t = new FakeTkWorkerTransport()
    const seen: any[] = []
    let exit: () => void = () => {}
    t.onWorker((m) => {
      seen.push(m)
      if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
    })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: (cb: () => void) => { exit = cb } })) as any, ...baseOpts() })
    sup.start()
    expect(seen.find((m) => m.type === 'open').accountFolders).toEqual([])
    sup.setAccountFolders('codex', [])
    exit()
    for (let i = 0; i < 100 && seen.filter((m) => m.type === 'open').length < 2; i++) await new Promise((r) => setTimeout(r, 10))
    expect(seen.filter((m) => m.type === 'open').at(-1).accountFolders).toEqual([{ id: 'codex', dirs: [] }])
    sup.shutdown()
    // Given at construction: named from the start.
    const t2 = new FakeTkWorkerTransport()
    const seen2: any[] = []
    t2.onWorker((m) => { seen2.push(m) })
    const sup2 = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t2, kill: () => {}, onExit: () => {} })) as any, ...baseOpts(), accountFolders: [{ id: 'codex', dirs: [] }] })
    sup2.start()
    expect(seen2.find((m) => m.type === 'open').accountFolders).toEqual([{ id: 'codex', dirs: [] }])
    sup2.shutdown()
  })

  it('reports the one-off account attribution while the worker says it runs, and not after', () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => { if (m.type === 'open') t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 3 }) })
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts() })
    sup.start()
    expect(sup.getIndexStatus().accountReread).toBeNull()
    t.emitToMain({ type: 'index-progress', filesDone: 1, filesTotal: 4, eventsIngested: 0, phase: 'incremental', accountReread: { stage: 'reread', done: 1, total: 4 } })
    expect(sup.getIndexStatus().accountReread).toEqual({ stage: 'reread', done: 1, total: 4 })
    t.emitToMain({ type: 'index-progress', filesDone: 4, filesTotal: 4, eventsIngested: 0, phase: 'incremental', accountReread: null })
    expect(sup.getIndexStatus().accountReread).toBeNull()
  })
})

// The usage index on the one supervisor (B9): its while-down
// buffer is bounded, and its restart budget is given back after a period of
// stable running (it had no way back at all then: it had no manual restart).
const STABLE_MS = 5 * 60_000

interface Kid { t: FakeTkWorkerTransport; got: ToTkWorker[]; exit: () => void; kills: number }

function harness(opts: { maxRestarts?: number; stableResetMs?: number; autoReady?: boolean; watching?: boolean; now?: () => number; queryTimeoutMs?: number; emit?: (channel: string, payload: unknown) => void } = {}) {
  const { autoReady = true, emit: heard, ...supOpts } = opts
  const kids: Kid[] = []
  const fork = vi.fn((): ForkedTkWorker => {
    const t = new FakeTkWorkerTransport()
    const kid: Kid = { t, got: t.workerMessages, exit: () => {}, kills: 0 }
    t.onWorker((m) => {
      if (m.type === 'open' && autoReady) t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
      if (m.type === 'query') t.emitToMain({ type: 'query-result', id: m.id, rows: [{ ok: m.kind }] })
    })
    kids.push(kid)
    return { transport: t, kill: () => { kid.kills++ }, onExit: (cb: () => void) => { kid.exit = cb } }
  })
  // The supervisor says only that its row changed (null); a test that listens gets the row as it is at that moment.
  const sup: TokenomicsSupervisor = new TokenomicsSupervisor({
    forkChild: fork, dbPath: ':memory:', pricing: {}, configs: [], ...tkFolders('/c', '/x'),
    emit: (channel: string) => heard?.(channel, sup.getDiagnosticsSnapshot()), ...supOpts,
  })
  sup.start()
  const last = () => kids[kids.length - 1]
  const ready = () => last().t.emitToMain({ type: 'ready', firstIndexComplete: false, eventsTotal: 0 })
  return { sup, fork, kids, last, ready }
}

const price = (n: number) => ({ m: { input: n, output: n } }) as never
const config = (id: string) => [{ configId: id, label: id, workingDirectory: `/w/${id}` }]

describe('usage index: the while-down buffer is bounded (B9)', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('keeps the latest of each kind, however many arrive while the worker is not ready', () => {
    h = harness({ autoReady: false })
    for (let i = 0; i < 500; i++) h.sup.setPricing(price(i))
    for (let i = 0; i < 300; i++) h.sup.setConfigs(config(`c${i}`))
    for (let i = 0; i < 200; i++) h.sup.reindex()
    h.sup.setAccountFolders('codex', [{ dir: '/r/a/sessions', accountKey: 'codex:acct-a' }])
    h.sup.setAccountFolders('codex', [{ dir: '/r/b/sessions', accountKey: 'codex:acct-b' }])
    expect(h.kids[0].got.map((m) => m.type)).toEqual(['open'])   // nothing sent before ready
    h.ready()
    expect(h.kids[0].got.slice(1)).toEqual([
      { type: 'set-pricing', pricing: price(499) },
      { type: 'set-configs', configs: config('c299') },
      { type: 'reindex' },
      { type: 'set-account-folders', id: 'codex', dirs: [{ dir: '/r/b/sessions', accountKey: 'codex:acct-b' }] },
    ])
  })

  it('a newer message of a kind takes the place in the order of its newest arrival', () => {
    h = harness({ autoReady: false })
    h.sup.setPricing(price(1))
    h.sup.reindex()
    h.sup.setConfigs(config('a'))
    h.sup.setPricing(price(2))
    h.ready()
    expect(h.kids[0].got.slice(1)).toEqual([
      { type: 'reindex' },
      { type: 'set-configs', configs: config('a') },
      { type: 'set-pricing', pricing: price(2) },
    ])
  })

  it('stays bounded across a crash window too, and the next worker gets the latest', () => {
    h = harness()
    h.kids[0].exit()                       // down: a restart is 250ms away
    for (let i = 0; i < 1000; i++) h.sup.setPricing(price(i))
    vi.advanceTimersByTime(300)
    expect(h.fork).toHaveBeenCalledTimes(2)
    expect(h.kids[1].got).toEqual([
      expect.objectContaining({ type: 'open', pricing: price(999) }),
      { type: 'set-pricing', pricing: price(999) },
    ])
  })

  it('a listening worker is sent every message at once, as before', () => {
    h = harness()
    h.sup.setPricing(price(1))
    h.sup.setPricing(price(2))
    h.sup.reindex()
    h.sup.reindex()
    expect(h.kids[0].got.slice(1).map((m) => m.type)).toEqual(['set-pricing', 'set-pricing', 'reindex', 'reindex'])
  })
})

describe('usage index: the restart budget recovers (B9)', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('crashes far apart never degrade the index for the run', async () => {
    h = harness({ maxRestarts: 2 })
    for (let i = 0; i < 8; i++) {
      h.last().exit()
      vi.advanceTimersByTime(5000)         // forked again; it opens and is ready
      vi.advanceTimersByTime(STABLE_MS)
    }
    expect(h.fork).toHaveBeenCalledTimes(9)
    await expect(h.sup.query('summary', {})).resolves.toEqual([{ ok: 'summary' }])
  })

  it('a worker that opens and dies inside the period still uses the budget up', async () => {
    h = harness({ maxRestarts: 2 })
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(STABLE_MS - 5000)
      h.last().exit()
      vi.advanceTimersByTime(4999)
    }
    expect(h.fork).toHaveBeenCalledTimes(3)
    await expect(h.sup.query('summary', {})).rejects.toThrow('degraded=true')
    vi.advanceTimersByTime(10 * STABLE_MS)
    expect(h.fork).toHaveBeenCalledTimes(3)   // degraded until a restart is asked for
  })

  it('a worker that never becomes ready gives nothing back', () => {
    h = harness({ maxRestarts: 1, autoReady: false })
    h.last().exit()
    vi.advanceTimersByTime(300)            // forked again, never ready
    vi.advanceTimersByTime(10 * STABLE_MS)
    h.last().exit()                        // the budget of 1 is still spent
    vi.advanceTimersByTime(60_000)
    expect(h.fork).toHaveBeenCalledTimes(2)
  })

  it('the period is the one given', () => {
    h = harness({ maxRestarts: 1, stableResetMs: 2000 })
    h.last().exit(); vi.advanceTimersByTime(300)   // the one restart is spent; ready on open
    vi.advanceTimersByTime(2000)                   // stable for the period given
    h.last().exit(); vi.advanceTimersByTime(300)   // so this crash is restarted too
    expect(h.fork).toHaveBeenCalledTimes(3)
  })

  it('a ready starts the backoff over at once, as before', () => {
    h = harness()
    h.last().exit(); vi.advanceTimersByTime(300)   // 250ms, ready on open
    h.last().exit(); vi.advanceTimersByTime(300)   // 250ms again: the ready reset the step
    expect(h.fork).toHaveBeenCalledTimes(3)
  })

  it('without a ready the backoff climbs, as before', () => {
    h = harness({ autoReady: false })
    h.last().exit(); vi.advanceTimersByTime(300)
    h.last().exit(); vi.advanceTimersByTime(900)   // the second step is 1000ms
    expect(h.fork).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(100)
    expect(h.fork).toHaveBeenCalledTimes(3)
  })

  it('shutdown leaves no timer behind, and a late exit forks nothing', () => {
    h = harness()
    h.last().exit(); vi.advanceTimersByTime(300)
    const kid = h.last()
    h.sup.shutdown()
    expect(kid.got.at(-1)).toEqual({ type: 'shutdown' })
    expect(kid.kills).toBe(1)
    kid.exit()
    vi.advanceTimersByTime(STABLE_MS)
    expect(h.fork).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})

// Review round: a replaced worker's late ready, what the service says in the
// debug log, and a fork that fails.
describe('usage index: a replaced worker\'s late ready', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('is not the current worker\'s: nothing is sent, nothing is listening, and no budget comes back', async () => {
    h = harness({ maxRestarts: 1, autoReady: false })
    h.ready()                                       // worker 1 is up
    h.last().exit(); vi.advanceTimersByTime(300)    // worker 2: the one restart is spent, and it is never ready
    h.sup.setPricing(price(7))                      // held for a worker that is ready
    h.kids[0].t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 5 })   // worker 1's, still draining
    expect(h.kids[1].got.map((m) => m.type)).toEqual(['open'])
    await expect(h.sup.query('summary', {})).rejects.toThrow('not ready')
    expect(h.sup.getIndexStatus().firstIndexComplete).toBe(false)
    vi.advanceTimersByTime(STABLE_MS + 10)
    h.last().exit()
    vi.advanceTimersByTime(60_000)
    expect(h.fork).toHaveBeenCalledTimes(2)         // the budget of 1 is still spent
  })

  it('the current worker\'s own ready is taken as before', async () => {
    h = harness({ autoReady: false })
    h.last().exit(); vi.advanceTimersByTime(300)
    h.sup.setPricing(price(7))
    h.ready()
    expect(h.kids[1].got.map((m) => m.type)).toEqual(['open', 'set-pricing'])
  })
})

describe('usage index: what it says in the debug log', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => { vi.useFakeTimers(); logs.logInfo.mockClear(); logs.logError.mockClear() })
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('a stable period that gives a used budget back is logged', () => {
    h = harness()
    h.last().exit(); vi.advanceTimersByTime(250)    // one restart used; ready on open
    vi.advanceTimersByTime(STABLE_MS - 1)
    expect(logs.logInfo).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(logs.logInfo.mock.calls).toEqual([['[tokenomics] worker stable; restart budget restored']])
  })

  it('with nothing used, nothing is logged', () => {
    h = harness()
    vi.advanceTimersByTime(2 * STABLE_MS)
    expect(logs.logInfo).not.toHaveBeenCalled()
  })

  it('a crash restart whose fork fails is logged with the reason, and the backoff forks the next', async () => {
    h = harness()
    h.fork.mockImplementationOnce(() => { throw new Error('no fork') })
    h.last().exit()
    expect(logs.logError).not.toHaveBeenCalled()    // an ordinary exit says nothing here, as before
    vi.advanceTimersByTime(250)
    expect(logs.logError.mock.calls).toEqual([['[tokenomics] worker could not be forked:', 'no fork']])
    await expect(h.sup.query('summary', {})).rejects.toThrow('not ready')
    vi.advanceTimersByTime(1000)                    // the second step of the backoff
    expect(h.fork).toHaveBeenCalledTimes(3)
    await expect(h.sup.query('summary', {})).resolves.toEqual([{ ok: 'summary' }])
  })
})

// The usage index as one row in the service registry
// (src/main/services/service-registry.ts): where the worker is now, told to
// the Services view when it changes.
const rowOf = (sup: TokenomicsSupervisor) => sup.getDiagnosticsSnapshot().services[0]

describe('usage index: its Services row', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('is one Tokenomics row on a utility process, with no list of lines of its own', () => {
    h = harness()
    const snap = h.sup.getDiagnosticsSnapshot()
    expect(snap.services).toHaveLength(1)
    expect('log' in snap).toBe(false)
    const r = snap.services[0]
    expect([r.id, r.label, r.host]).toEqual(['tokenomics', 'Tokenomics', 'utility-process'])
  })

  it('reads stopped before it is started, starting once forked, listening once ready, stopped after shutdown', () => {
    const t = new FakeTkWorkerTransport()
    const sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => {}, onExit: () => {} })) as any, ...baseOpts(), now: () => 5000 })
    expect(rowOf(sup).state).toBe('stopped')
    sup.start()
    expect([rowOf(sup).state, rowOf(sup).startedAt]).toEqual(['starting', null])
    t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 4200 })
    const r = rowOf(sup)
    expect([r.state, r.startedAt, r.eventsTotal, r.lastHeartbeatAt, r.lastError]).toEqual(['listening', 5000, 4200, 5000, null])
    sup.shutdown()
    expect(rowOf(sup).state).toBe('stopped')
  })

  it('reads crashed with the reason while the worker is down, and restarting once the next is forked', () => {
    h = harness({ autoReady: false })
    h.ready()
    h.last().exit()
    let r = rowOf(h.sup)
    expect([r.state, r.lastError?.message]).toEqual(['crashed', 'worker exited'])
    vi.advanceTimersByTime(300)                     // the backoff forks the next
    r = rowOf(h.sup)
    expect([r.state, r.restartCount]).toEqual(['restarting', 1])
    h.ready()
    expect(rowOf(h.sup).state).toBe('listening')
  })

  it('its start time is the ready time of the current worker: each ready sets it, and a worker that is down or not ready has none', () => {
    let clock = 1000
    h = harness({ autoReady: false, now: () => clock })
    expect(rowOf(h.sup).startedAt).toBeNull()       // forked, not ready yet
    h.ready()
    expect(rowOf(h.sup).startedAt).toBe(1000)
    clock = 5000
    h.last().exit()                                 // crashed: no worker, so no age to show
    expect(rowOf(h.sup).startedAt).toBeNull()
    vi.advanceTimersByTime(300)                     // the next is forked, and is not ready yet
    expect(rowOf(h.sup).startedAt).toBeNull()
    clock = 6000
    h.ready()                                       // a crash restart starts the age over
    expect(rowOf(h.sup).startedAt).toBe(6000)
    clock = 9000
    expect(h.sup.manualRestart('tokenomics')).toEqual({ ok: true })
    expect(rowOf(h.sup).startedAt).toBeNull()       // a manual restart does too, from the press
    clock = 9500
    h.ready()
    expect(rowOf(h.sup).startedAt).toBe(9500)
  })

  it('reads degraded once the restart budget is spent', () => {
    h = harness({ maxRestarts: 1, autoReady: false })
    h.last().exit(); vi.advanceTimersByTime(300)    // the one restart
    h.last().exit(); vi.advanceTimersByTime(60_000)
    expect(h.fork).toHaveBeenCalledTimes(2)
    expect(rowOf(h.sup).state).toBe('degraded')
  })

  it('reads degraded, with the worker\'s own error, when the worker is alive but never ready', () => {
    h = harness({ autoReady: false })
    h.last().t.emitToMain({ type: 'error', message: 'open failed: disk I/O error' })
    const r = rowOf(h.sup)
    expect([r.state, r.lastError?.message]).toEqual(['degraded', 'open failed: disk I/O error'])
  })

  it('an error from a worker that is listening leaves the row listening, with the error shown', () => {
    h = harness()
    h.last().t.emitToMain({ type: 'error', message: 'worker handling failed: x' })
    const r = rowOf(h.sup)
    expect([r.state, r.lastError?.message]).toEqual(['listening', 'worker handling failed: x'])
  })

  it('tells the Services view each time the row changes, and only on that channel', () => {
    const pushed: string[] = []
    const channels = new Set<string>()
    h = harness({
      autoReady: false,
      emit: (channel, payload) => { channels.add(channel); pushed.push((payload as DiagnosticsSnapshot).services[0].state) },
    })
    expect(pushed).toEqual(['starting'])
    h.ready()
    expect(pushed).toEqual(['starting', 'listening'])
    h.last().exit()
    expect(pushed.at(-1)).toBe('crashed')
    vi.advanceTimersByTime(300)
    expect(pushed.at(-1)).toBe('restarting')
    h.last().t.emitToMain({ type: 'error', message: 'open failed' })
    expect(pushed.at(-1)).toBe('degraded')
    expect([...channels]).toEqual([IPC.SERVICE_HEALTH_UPDATE])
  })

  it('a window that is gone does not break the service', async () => {
    h = harness({ emit: () => { throw new Error('window gone') } })
    await expect(h.sup.query('summary', {})).resolves.toEqual([{ ok: 'summary' }])
    h.last().exit(); vi.advanceTimersByTime(300)
    expect(h.fork).toHaveBeenCalledTimes(2)
  })

  it('counts the queries the worker has not answered yet as in flight', async () => {
    h = harness()
    expect(rowOf(h.sup).inFlight).toBe(0)
    h.last().t.onWorker(() => {})                   // from here the worker answers nothing
    const first = h.sup.query('summary', {})
    const second = h.sup.query('by-model', {})
    // Each is rejected below; a failed expectation must not leave one unhandled.
    first.catch(() => {}); second.catch(() => {})
    expect(rowOf(h.sup).inFlight).toBe(2)
    h.sup.shutdown()                                // both are rejected
    await expect(first).rejects.toThrow('shut down')
    await expect(second).rejects.toThrow('shut down')
    expect(rowOf(h.sup).inFlight).toBe(0)
  })

  it('shutdown tells the Services view the row is stopped', () => {
    const pushed: string[] = []
    h = harness({ emit: (_channel, payload) => { pushed.push((payload as DiagnosticsSnapshot).services[0].state) } })
    pushed.length = 0
    h.sup.shutdown()
    expect(pushed).toEqual(['stopped'])
  })
})

// Until the registry there was no way back for a usage index that ran out of
// restarts: it stayed degraded until the app was relaunched.
describe('usage index: a restart asked for from the Services panel', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('answers unknown-service for any id but its own, and restarts nothing', () => {
    h = harness()
    for (const id of ['hooks', 'logging', 'watchdog', '', 'Tokenomics']) {
      expect(h.sup.manualRestart(id)).toEqual({ ok: false, reason: 'unknown-service' })
    }
    expect(h.fork).toHaveBeenCalledTimes(1)
    expect(h.kids[0].kills).toBe(0)
  })

  it('replaces the worker: the old one is killed, the new one is opened, and queries work again', async () => {
    h = harness()
    expect(h.sup.manualRestart('tokenomics')).toEqual({ ok: true })
    expect(h.fork).toHaveBeenCalledTimes(2)
    expect(h.kids[0].kills).toBe(1)
    expect(h.kids[1].got[0]).toMatchObject({ type: 'open', dbPath: ':memory:' })
    expect(rowOf(h.sup).state).toBe('listening')
    await expect(h.sup.query('summary', {})).resolves.toEqual([{ ok: 'summary' }])
  })

  it('rejects at once the queries the old worker had not answered', async () => {
    h = harness()
    h.kids[0].t.onWorker(() => {})                  // from here the first worker answers nothing
    const unanswered = h.sup.query('summary', {})
    h.sup.manualRestart('tokenomics')
    await expect(unanswered).rejects.toThrow('tokenomics worker restarted')
  })

  it('revives an index whose restart budget was spent, with the budget whole again', async () => {
    h = harness({ maxRestarts: 1 })
    h.last().exit(); vi.advanceTimersByTime(300)    // the one restart
    h.last().exit(); vi.advanceTimersByTime(60_000)
    expect(rowOf(h.sup).state).toBe('degraded')
    await expect(h.sup.query('summary', {})).rejects.toThrow('degraded=true')
    expect(h.sup.manualRestart('tokenomics')).toEqual({ ok: true })
    const r = rowOf(h.sup)
    expect([r.state, r.restartCount]).toEqual(['listening', 0])
    await expect(h.sup.query('summary', {})).resolves.toEqual([{ ok: 'summary' }])
    h.last().exit(); vi.advanceTimersByTime(300)    // a later crash is restarted again
    expect(h.fork).toHaveBeenCalledTimes(4)
  })

  it('is declined while shutting down, and forks nothing', () => {
    h = harness()
    h.sup.shutdown()
    expect(h.sup.manualRestart('tokenomics')).toEqual({ ok: false, reason: 'shutting-down' })
    expect(h.fork).toHaveBeenCalledTimes(1)
  })

  it('is refused on a supervisor that was never started, as its stopped row says, and forks nothing', () => {
    const fork = vi.fn()
    const pushed: unknown[] = []
    const sup = new TokenomicsSupervisor({ forkChild: fork as never, ...baseOpts(), emit: (_channel, payload) => { pushed.push(payload) } })
    try {
      expect(rowOf(sup).state).toBe('stopped')
      expect(sup.manualRestart('tokenomics')).toEqual({ ok: false, reason: 'stopped' })
      expect(fork).not.toHaveBeenCalled()
      expect(rowOf(sup).state).toBe('stopped')
      expect(pushed).toEqual([])
    } finally {
      sup.shutdown()
    }
  })

  it('when the new fork fails the row reads crashed with the reason, and the backoff forks the next', () => {
    h = harness()
    h.fork.mockImplementationOnce(() => { throw new Error('no fork') })
    expect(h.sup.manualRestart('tokenomics')).toEqual({ ok: true })
    const r = rowOf(h.sup)
    expect([r.state, r.lastError?.message]).toEqual(['crashed', 'fork failed: no fork'])
    vi.advanceTimersByTime(300)
    expect(rowOf(h.sup).state).toBe('listening')
  })

  it('a replaced worker\'s late error is not held against the new one', () => {
    h = harness({ autoReady: false })
    h.ready()
    h.sup.manualRestart('tokenomics')               // worker 2 is forked, not ready yet
    h.kids[0].t.emitToMain({ type: 'error', message: 'late, from the old worker' })
    expect(h.sup.getIndexStatus().error).toBeNull()
    const r = rowOf(h.sup)
    expect([r.state, r.lastError]).toEqual(['starting', null])
  })

  it('tells the Services view the row changed', () => {
    const pushed: string[] = []
    h = harness({ autoReady: false, emit: (_channel, payload) => { pushed.push((payload as DiagnosticsSnapshot).services[0].state) } })
    h.ready()
    pushed.length = 0
    h.sup.manualRestart('tokenomics')
    expect(pushed.length).toBeGreaterThan(0)
    expect(pushed.at(-1)).toBe('starting')
  })
})

// Review round on the registry PR: what a replaced worker may still change, how
// the row follows the counters, and what a shut down worker leaves on the row.
// Answers to queries are keyed by request id, and a restart or exit rejects every
// pending query at once (ids are never reused), so a replaced worker cannot
// settle one that is still pending: those messages need no identity check.
describe('usage index: a replaced worker\'s late messages', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => { vi.useFakeTimers(); logs.logInfo.mockClear() })
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('a late health, progress or completion changes nothing and tells nobody; its log lines are still forwarded', () => {
    const pushed: DiagnosticsSnapshot[] = []
    h = harness({ autoReady: false, emit: (_c, payload) => { pushed.push(payload as DiagnosticsSnapshot) } })
    h.ready()
    h.sup.manualRestart('tokenomics')               // worker 2 is forked
    h.ready()                                       // and ready
    const progress = vi.fn(); const complete = vi.fn()
    h.sup.onIndexProgress(progress); h.sup.onIndexComplete(complete)
    pushed.length = 0
    const old = h.kids[0].t
    old.emitToMain({ type: 'health', eventsTotal: 999, filesTracked: 1, dbBytes: 1 })
    old.emitToMain({ type: 'index-progress', filesDone: 9, filesTotal: 9, eventsIngested: 9, phase: 'initial' })
    old.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 3, eventsTotal: 777, walk: { at: 1, ms: 1, transcripts: { dirs: 1, entries: 1, files: 1 }, rollouts: { dirs: 1, entries: 1, files: 1 }, filesRead: 1 } })
    vi.advanceTimersByTime(1000)
    expect(progress).not.toHaveBeenCalled()
    expect(complete).not.toHaveBeenCalled()
    expect(h.sup.getIndexStatus()).toMatchObject({ eventsTotal: 0, filesDone: 0, filesFailed: 0, lastIndexAt: null, firstIndexComplete: false })
    expect(rowOf(h.sup).eventsTotal).toBe(0)
    expect(h.sup.getLastWalkStats()).toBeNull()       // a replaced worker's walk figures are not the row's
    expect(pushed).toEqual([])
    old.emitToMain({ type: 'log', entry: { level: 'info', message: 'late line' } })
    expect(logs.logInfo).toHaveBeenCalledWith('[tokenomics worker]', 'late line')
  })

  it('the current worker\'s own health and completion are taken as before', () => {
    h = harness()
    h.last().t.emitToMain({ type: 'health', eventsTotal: 40, filesTracked: 1, dbBytes: 1 })
    expect(rowOf(h.sup).eventsTotal).toBe(40)
    h.last().t.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 0, eventsTotal: 55 })
    expect(h.sup.getIndexStatus().eventsTotal).toBe(55)
  })
})

describe('usage index: its row follows the counters', () => {
  let h: ReturnType<typeof harness> | undefined
  let pushed: DiagnosticsSnapshot[] = []
  const emit = (_c: string, payload: unknown) => { pushed.push(payload as DiagnosticsSnapshot) }
  const lastRow = () => pushed[pushed.length - 1].services[0]
  beforeEach(() => { vi.useFakeTimers(); pushed = [] })
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('a counter moving pushes nothing: Events and In flight are on the row for the next read of it', async () => {
    h = harness({ emit })
    h.last().t.onWorker(() => {})                   // from here the worker answers nothing
    pushed.length = 0
    h.last().t.emitToMain({ type: 'health', eventsTotal: 50, filesTracked: 1, dbBytes: 1 })
    expect(rowOf(h.sup).eventsTotal).toBe(50)
    h.last().t.emitToMain({ type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 80 })
    expect(rowOf(h.sup).eventsTotal).toBe(80)
    const asked = [0, 1, 2, 3, 4].map(() => h!.sup.query('summary', {}))
    expect(rowOf(h.sup).inFlight).toBe(5)
    for (let id = 1; id <= 5; id++) h.last().t.emitToMain({ type: 'query-result', id, rows: [] })
    await Promise.all(asked)
    expect(rowOf(h.sup).inFlight).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(pushed).toEqual([])
  })

  it('a query that fails or times out is no longer in flight, and neither is pushed', async () => {
    h = harness({ emit, queryTimeoutMs: 30 })
    h.last().t.onWorker(() => {})
    pushed.length = 0
    const failing = h.sup.query('summary', {}).catch(() => {})
    expect(rowOf(h.sup).inFlight).toBe(1)
    h.last().t.emitToMain({ type: 'error', id: 1, message: 'boom' })
    await failing
    expect(rowOf(h.sup).inFlight).toBe(0)
    const timing = h.sup.query('summary', {}).catch(() => {})
    expect(rowOf(h.sup).inFlight).toBe(1)
    vi.advanceTimersByTime(30)                      // timed out
    await timing
    expect(rowOf(h.sup).inFlight).toBe(0)
    expect(pushed).toEqual([])
  })

  it('shutdown leaves no timer behind, and pushes the stopped row and nothing after it', () => {
    h = harness({ emit })
    h.last().t.onWorker(() => {})
    h.sup.query('summary', {}).catch(() => {})
    pushed.length = 0
    h.sup.shutdown()
    expect(pushed.map((s) => s.services[0].state)).toEqual(['stopped'])
    vi.advanceTimersByTime(STABLE_MS)
    expect(pushed).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a shut down worker leaves no uptime on the row, and the stopped push says so', () => {
    h = harness({ emit })
    expect(rowOf(h.sup).startedAt).not.toBeNull()
    h.sup.shutdown()
    expect(rowOf(h.sup)).toMatchObject({ state: 'stopped', startedAt: null })
    expect(lastRow()).toMatchObject({ state: 'stopped', startedAt: null })
  })
})

// 2.1.3-beta.4: Tokenomics as an optional service. What the supervisor
// gained for it: the page's Rescan, the last full pass's walk figures (for
// the Services panel), a status as each worker comes up, and attributions
// carried from a supervisor that was stopped.
describe('usage index: the optional service (2.1.3-beta.4)', () => {
  const SESSION_A = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
  const SESSION_B = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e'
  /** A worker the test makes ready itself. */
  function manual() {
    const t = new FakeTkWorkerTransport()
    const seen: ToTkWorker[] = []
    t.onWorker((m) => { seen.push(m) })
    const fork = { transport: t, kill: () => t.kill(), onExit: () => {} } as unknown as ForkedTkWorker
    const ready = (firstIndexComplete = false) => t.emitToMain({ type: 'ready', firstIndexComplete, eventsTotal: 4 })
    return { t, seen, fork, ready }
  }
  const WALK = { at: 1_700_000_000_000, ms: 42, transcripts: { dirs: 5, entries: 12, files: 6 }, rollouts: { dirs: 4, entries: 6, files: 1 }, filesRead: 7 }

  it('Rescan is sent to a listening worker at once, and held once for one that is not', () => {
    const w = manual()
    const sup = new TokenomicsSupervisor({ forkChild: () => w.fork, ...baseOpts() })
    sup.start()
    // Not ready yet: held, and three asks are one. Each says a worker will read it.
    expect([sup.rescan(), sup.rescan(), sup.rescan()]).toEqual([true, true, true])
    expect(w.seen.filter((m) => m.type === 'rescan')).toHaveLength(0)
    w.ready()
    expect(w.seen.filter((m) => m.type === 'rescan')).toHaveLength(1)
    expect(sup.rescan()).toBe(true)
    expect(w.seen.filter((m) => m.type === 'rescan')).toHaveLength(2)
    sup.shutdown()
  })

  it('Rescan is refused, and nothing is held, once no worker will come to read it: the restarts are used up, or it is shutting down', () => {
    vi.useFakeTimers()
    try {
      const held = (sup: TokenomicsSupervisor): string[] => (sup as unknown as { buffer: ToTkWorker[] }).buffer.map((m) => m.type)
      const h = harness({ maxRestarts: 1, autoReady: false })
      // Down and being started again: one will come, so it is held.
      h.last().exit()
      expect(h.sup.rescan()).toBe(true)
      expect(held(h.sup)).toEqual(['rescan'])
      vi.advanceTimersByTime(300)            // the one restart: forked again, never ready
      expect(h.fork).toHaveBeenCalledTimes(2)
      h.last().exit()                        // the restarts are used up
      vi.advanceTimersByTime(60_000)
      expect(h.fork).toHaveBeenCalledTimes(2)
      const before = held(h.sup)
      expect(h.sup.rescan()).toBe(false)
      expect(held(h.sup)).toEqual(before)
      h.sup.shutdown()

      // Shutting down: refused, whatever its worker was doing.
      const up = harness()
      expect(up.sup.rescan()).toBe(true)
      up.sup.shutdown()
      expect(up.sup.rescan()).toBe(false)
      expect(up.kids[0].got.filter((m) => m.type === 'rescan')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  // A worker that cannot open its database stays alive and is never ready,
  // so nothing would ever read a Rescan held for it. One being started, or
  // between a crash and its restart, is still held for as before.
  it('Rescan is refused, and nothing is held, while the worker is alive but could not open its database; a worker started again takes it', () => {
    vi.useFakeTimers()
    try {
      const held = (sup: TokenomicsSupervisor): string[] => (sup as unknown as { buffer: ToTkWorker[] }).buffer.map((m) => m.type)
      const h = harness({ autoReady: false })
      h.last().t.emitToMain({ type: 'error', message: 'open failed: disk I/O error' })
      expect(h.sup.getIndexStatus().error).toMatch(/open failed/)
      expect(h.sup.rescan()).toBe(false)
      expect(held(h.sup)).toEqual([])
      // That worker exits: one will be started, so a Rescan is held for it.
      h.last().exit()
      expect(h.sup.rescan()).toBe(true)
      expect(held(h.sup)).toEqual(['rescan'])
      vi.advanceTimersByTime(300)
      expect(h.fork).toHaveBeenCalledTimes(2)
      h.ready()
      expect(h.kids[1].got.filter((m) => m.type === 'rescan')).toHaveLength(1)
      expect(h.sup.rescan()).toBe(true)
      expect(h.kids[1].got.filter((m) => m.type === 'rescan')).toHaveLength(2)
      h.sup.shutdown()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps what the last full pass touched, readable as a copy; a pass with no walk leaves it', () => {
    const w = manual()
    const sup = new TokenomicsSupervisor({ forkChild: () => w.fork, ...baseOpts() })
    sup.start()
    w.ready()
    expect(sup.getLastWalkStats()).toBeNull()
    w.t.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 0, eventsTotal: 5, walk: WALK })
    expect(sup.getLastWalkStats()).toEqual(WALK)
    // A pass over the reported transcripts alone walks nothing and says nothing.
    w.t.emitToMain({ type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 6 })
    expect(sup.getLastWalkStats()).toEqual(WALK)
    // The next full pass replaces it.
    const next = { ...WALK, at: WALK.at + 300_000, transcripts: { dirs: 6, entries: 14, files: 7 }, filesRead: 1 }
    w.t.emitToMain({ type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 7, walk: next })
    expect(sup.getLastWalkStats()).toEqual(next)
    // A copy: changing what was handed out changes nothing kept.
    sup.getLastWalkStats()!.transcripts.files = 999
    expect(sup.getLastWalkStats()!.transcripts.files).toBe(7)
    sup.shutdown()
  })

  it('figures that are not well formed are not kept', () => {
    const w = manual()
    const sup = new TokenomicsSupervisor({ forkChild: () => w.fork, ...baseOpts() })
    sup.start()
    w.ready()
    w.t.emitToMain({ type: 'index-complete', firstIndex: true, drained: true, filesFailed: 0, eventsTotal: 5, walk: WALK })
    const bad: unknown[] = [
      null, 'walk', {}, { ...WALK, transcripts: undefined }, { ...WALK, rollouts: { dirs: 1, entries: 1 } },
      { ...WALK, transcripts: { dirs: -1, entries: 1, files: 1 } }, { ...WALK, transcripts: { dirs: 1.5, entries: 1, files: 1 } },
      { ...WALK, filesRead: 'many' }, { ...WALK, ms: Number.NaN }, { ...WALK, at: -5 },
    ]
    for (const walk of bad) {
      w.t.emitToMain({ type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 5, walk: walk as never })
      expect(sup.getLastWalkStats(), JSON.stringify(walk)).toEqual(WALK)
    }
    sup.shutdown()
  })

  it('says what the index holds each time a worker comes up', () => {
    const w = manual()
    const sup = new TokenomicsSupervisor({ forkChild: () => w.fork, ...baseOpts() })
    const statuses: Array<{ firstIndexComplete: boolean; indexing: boolean; eventsTotal: number }> = []
    const off = sup.onIndexReady((s) => statuses.push(s))
    sup.start()
    expect(statuses).toHaveLength(0)
    w.ready(true)
    expect(statuses).toHaveLength(1)
    expect(statuses[0]).toMatchObject({ firstIndexComplete: true, indexing: false, eventsTotal: 4 })
    off()
    w.ready(true)
    expect(statuses).toHaveLength(1)
    sup.shutdown()
  })

  it('attributions handed over from a stopped supervisor are sent when the worker is ready, with the ones made since', () => {
    const w = manual()
    const sup = new TokenomicsSupervisor({
      forkChild: () => w.fork, ...baseOpts(),
      // One well formed, and three that are not: dropped.
      sessionAccounts: [[SESSION_A, 'claude:acct-a'], ['not-a-session', 'claude:acct-a'], [SESSION_B, 'bogus'], [SESSION_B, '']],
    })
    sup.start()
    sup.setSessionAccount(SESSION_B, 'claude:acct-b')
    expect(sup.keptSessionAccounts()).toEqual([[SESSION_A, 'claude:acct-a'], [SESSION_B, 'claude:acct-b']])
    expect(w.seen.filter((m) => m.type === 'set-session-account')).toHaveLength(0)
    w.ready()
    expect(w.seen.filter((m) => m.type === 'set-session-account')).toEqual([
      { type: 'set-session-account', sessionId: SESSION_A, accountKey: 'claude:acct-a' },
      { type: 'set-session-account', sessionId: SESSION_B, accountKey: 'claude:acct-b' },
    ])
    // Still kept after a shutdown, for the next supervisor.
    sup.shutdown()
    expect(sup.keptSessionAccounts()).toHaveLength(2)
  })
})

// TK1: the worker watches only when told to. The supervisor opens it with the
// flag, tells it to watch once, keeps that across a restart, and knows when it
// is ready to be asked.
describe('usage index: watching on demand (TK1)', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  const opened = (kid: { got: ToTkWorker[] }) => kid.got.find((m) => m.type === 'open') as Extract<ToTkWorker, { type: 'open' }>
  const watches = (kid: { got: ToTkWorker[] }) => kid.got.filter((m) => m.type === 'watch')

  it('opens the worker not watching unless it was made watching, and always says which', () => {
    h = harness()
    expect(opened(h.kids[0]).watch).toBe(false)
    h.sup.shutdown()
    h = harness({ watching: true })
    expect(opened(h.kids[0]).watch).toBe(true)
  })

  it('setWatching tells a listening worker once, and a worker restarted after a crash is opened watching', () => {
    h = harness()
    expect(h.sup.isWatching()).toBe(false)
    h.sup.setWatching()
    h.sup.setWatching()
    expect(h.sup.isWatching()).toBe(true)
    expect(watches(h.kids[0])).toHaveLength(1)
    h.last().exit(); vi.advanceTimersByTime(300)
    expect(h.fork).toHaveBeenCalledTimes(2)
    expect(opened(h.kids[1]).watch).toBe(true)
  })

  it('setWatching is held until the worker is ready, then sent once', () => {
    h = harness({ autoReady: false })
    h.sup.setWatching()
    expect(h.kids[0].got.map((m) => m.type)).toEqual(['open'])
    expect(opened(h.kids[0]).watch).toBe(false)
    h.ready()
    expect(watches(h.kids[0])).toHaveLength(1)
  })

  it('a supervisor shut down is told nothing', () => {
    h = harness()
    h.sup.shutdown()
    h.sup.setWatching()
    expect(watches(h.kids[0])).toHaveLength(0)
  })

  it('the transcript a session reported is sent again at ready with its account, and only when there is one', () => {
    h = harness({ autoReady: false })
    const A = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    const B = '7d2a9e10-4b3c-4d5e-8f60-718293a4b5c6'
    h.sup.setSessionAccount(A, 'claude:acct-a', '/p/a.jsonl')
    h.sup.setSessionAccount(B, 'claude:acct-a')
    h.ready()
    expect(h.kids[0].got.filter((m) => m.type === 'set-session-account')).toEqual([
      { type: 'set-session-account', sessionId: A, accountKey: 'claude:acct-a', transcriptPath: '/p/a.jsonl' },
      { type: 'set-session-account', sessionId: B, accountKey: 'claude:acct-a' },
    ])
    // To a worker that is listening it goes at once, path and all.
    h.sup.setSessionAccount(A, 'claude:acct-b', '/q/a.jsonl')
    expect(h.kids[0].got.filter((m) => m.type === 'set-session-account').at(-1)).toEqual({ type: 'set-session-account', sessionId: A, accountKey: 'claude:acct-b', transcriptPath: '/q/a.jsonl' })
    // And again to a restarted one: the latest per session, its path with it.
    h.last().exit(); vi.advanceTimersByTime(300)
    h.ready()
    expect(h.kids[1].got.filter((m) => m.type === 'set-session-account')).toEqual([
      { type: 'set-session-account', sessionId: B, accountKey: 'claude:acct-a' },
      { type: 'set-session-account', sessionId: A, accountKey: 'claude:acct-b', transcriptPath: '/q/a.jsonl' },
    ])
  })

  it('what a stopped supervisor kept is handed on with its paths', () => {
    h = harness()
    const A = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    h.sup.setSessionAccount(A, 'claude:acct-a', '/p/a.jsonl')
    expect(h.sup.keptSessionAccounts()).toEqual([[A, 'claude:acct-a', '/p/a.jsonl']])
    const handedOn = new TokenomicsSupervisor({
      forkChild: (() => { throw new Error('never started') }) as never, dbPath: ':memory:', pricing: {}, configs: [], ...tkFolders('/c', '/x'), emit: () => {},
      sessionAccounts: [[A, 'claude:acct-a', '/p/a.jsonl']],
    })
    expect(handedOn.keptSessionAccounts()).toEqual([[A, 'claude:acct-a', '/p/a.jsonl']])
    handedOn.shutdown()
  })

  it('a path is not kept for a session that is dropped, and the paths are bounded as the accounts are', () => {
    h = harness({ autoReady: false })
    const id = (i: number) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`
    for (let i = 0; i <= 4096; i++) h.sup.setSessionAccount(id(i), 'claude:acct-a', `/p/${i}.jsonl`)
    const kept = h.sup.keptSessionAccounts()
    expect(kept).toHaveLength(4096)
    expect(kept[0]).toEqual([id(1), 'claude:acct-a', '/p/1.jsonl'])
    expect(kept.at(-1)).toEqual([id(4096), 'claude:acct-a', '/p/4096.jsonl'])
    expect(kept.some(([sessionId]) => sessionId === id(0))).toBe(false)
  })

  describe('whenReady', () => {
    it('is settled at once for a worker that is listening', async () => {
      h = harness()
      await expect(h.sup.whenReady()).resolves.toBeUndefined()
    })

    it('waits for ready, and then resolves', async () => {
      h = harness({ autoReady: false })
      let done = false
      const w = h.sup.whenReady().then(() => { done = true })
      await Promise.resolve()
      expect(done).toBe(false)
      h.ready()
      await w
      expect(done).toBe(true)
      // No timer is left behind by the wait.
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1)
    })

    it('rejects when the worker reports a fault before it is ready, not after the timeout', async () => {
      h = harness({ autoReady: false })
      const w = h.sup.whenReady()
      h.last().t.emitToMain({ type: 'error', message: 'open failed: disk I/O error' })
      await expect(w).rejects.toThrow('open failed')
    })

    it('rejects after the query timeout when nothing comes', async () => {
      h = harness({ autoReady: false, queryTimeoutMs: 5000 })
      const w = h.sup.whenReady()
      const failed = expect(w).rejects.toThrow('not ready after 5000ms')
      await vi.advanceTimersByTimeAsync(5000)
      await failed
    })

    /** What a call to whenReady has come to after the microtasks ran and no
     *  timer was moved: still 'waiting', or the reason it was refused. */
    const outcomeNow = async (sup: TokenomicsSupervisor): Promise<string> => {
      let outcome = 'waiting'
      void sup.whenReady().then(() => { outcome = 'ready' }, (e: Error) => { outcome = e.message })
      await Promise.resolve()
      return outcome
    }

    it('rejects at once, not after the timeout, when the restarts were already used up', async () => {
      h = harness({ maxRestarts: 1, autoReady: false, queryTimeoutMs: 5000 })
      h.last().exit(); vi.advanceTimersByTime(300)    // the one restart
      h.last().exit(); vi.advanceTimersByTime(60_000)
      expect(rowOf(h.sup).state).toBe('degraded')
      expect(await outcomeNow(h.sup)).toBe('tokenomics worker out of restarts')
    })

    it('rejects at once, not after the timeout, when the worker reported a fault before the call and never became ready', async () => {
      h = harness({ autoReady: false, queryTimeoutMs: 5000 })
      h.last().t.emitToMain({ type: 'error', message: 'open failed: disk I/O error' })
      expect(await outcomeNow(h.sup)).toBe('open failed: disk I/O error')
    })

    it('a worker that exited and is to be forked again is still waited for', async () => {
      h = harness({ autoReady: false, queryTimeoutMs: 5000 })
      h.last().exit()                                  // exited; the next one is forked after the backoff
      expect(await outcomeNow(h.sup)).toBe('waiting')
      vi.advanceTimersByTime(300)
      h.ready()
      await vi.advanceTimersByTimeAsync(0)
      expect(await outcomeNow(h.sup)).toBe('ready')
    })

    it('a worker that is ready and then reports an error is still ready', async () => {
      h = harness()
      h.last().t.emitToMain({ type: 'error', message: 'worker handling failed: x' })
      expect(await outcomeNow(h.sup)).toBe('ready')
    })

    it('rejects when the supervisor is shut down meanwhile, and at once after', async () => {
      h = harness({ autoReady: false })
      const w = h.sup.whenReady()
      h.sup.shutdown()
      await expect(w).rejects.toThrow('shut')
      await expect(h.sup.whenReady()).rejects.toThrow('shut')
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('its Services row is an on-demand one, whatever its state', () => {
    h = harness()
    const row = (h.sup.getDiagnosticsSnapshot().services[0]) as { onDemand?: boolean; state: string }
    expect(row.state).toBe('listening')
    expect(row.onDemand).toBe(true)
    h.sup.shutdown()
    expect((h.sup.getDiagnosticsSnapshot().services[0] as { onDemand?: boolean }).onDemand).toBe(true)
  })
})

// TKST43: a long step of making the store smaller (the switch, the VACUUM)
// answers nothing while it runs. The worker says so before it starts, and again
// when it is back.
describe("a worker that cannot answer for a while (TKST43)", () => {
  let sup: TokenomicsSupervisor | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { sup?.shutdown(); sup = undefined; vi.useRealTimers() })

  /** A ready worker that answers only when the test says so. */
  function quiet(watching = false) {
    const t = new FakeTkWorkerTransport()
    let exit: () => void = () => {}
    t.onWorker((m) => { if (m.type === "open") t.emitToMain({ type: "ready", firstIndexComplete: true, eventsTotal: 1 }) })
    sup = new TokenomicsSupervisor({ forkChild: (() => ({ transport: t, kill: () => t.kill(), onExit: (cb: () => void) => { exit = cb } })) as any, ...baseOpts(), watching })
    sup.start()
    const asked = () => t.workerMessages.flatMap((m) => (m.type === "query" ? [m.id] : []))
    const answer = () => { for (const id of asked()) t.emitToMain({ type: "query-result", id, rows: [{ id }] }) }
    /** What a question came to, as it stands. */
    const ask = () => {
      const state: { rows?: unknown[]; error?: string } = {}
      sup!.query("summary", {}).then((rows) => { state.rows = rows }, (err: Error) => { state.error = err.message })
      return state
    }
    return { t, ask, answer, sup, exit: () => exit() }
  }

  it("questions asked before it said so and while it is away are answered when it is back, with no error", async () => {
    const w = quiet()
    const before = w.ask()
    w.t.emitToMain({ type: "away" })
    const during = w.ask()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect([before, during]).toEqual([{}, {}])
    w.t.emitToMain({ type: "back" })
    w.answer()
    await vi.advanceTimersByTimeAsync(0)
    expect([before.error, during.error]).toEqual([undefined, undefined])
    expect([before.rows, during.rows]).toEqual([[{ id: 1 }], [{ id: 2 }]])
  })

  it("once it is back the clocks run again, the whole of the usual time", async () => {
    const w = quiet()
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(14_000)
    w.t.emitToMain({ type: "away" })
    await vi.advanceTimersByTimeAsync(60_000)
    w.t.emitToMain({ type: "back" })
    await vi.advanceTimersByTimeAsync(14_000)
    expect(q).toEqual({})
    await vi.advanceTimersByTimeAsync(1_000)
    expect(q.error).toMatch(/timed out after 15000ms/)
  })

  it("the clocks are held ten minutes at most, then the usual error stands", async () => {
    const w = quiet()
    w.t.emitToMain({ type: "away" })
    const q = w.ask()
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 14_000)
    expect(q).toEqual({})
    await vi.advanceTimersByTimeAsync(1_000)
    expect(q.error).toMatch(/timed out/)
    // One asked after the hold ran out has its clock, though no word of "back" came.
    const later = w.ask()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(later.error).toMatch(/timed out/)
  })

  it("what waits for it runs at once when it is not away, and otherwise once it is back or gone", async () => {
    const w = quiet()
    const ran: string[] = []
    w.sup!.whenBack(() => ran.push("now"))
    expect(ran).toEqual(["now"])
    w.t.emitToMain({ type: "away" })
    w.sup!.whenBack(() => ran.push("back"))
    vi.advanceTimersByTime(11 * 60_000)
    // The cap frees the questions only: the worker is still in its step.
    expect(ran).toEqual(["now"])
    w.t.emitToMain({ type: "back" })
    expect(ran).toEqual(["now", "back"])
    w.t.emitToMain({ type: "away" })
    w.sup!.whenBack(() => ran.push("gone"))
    w.exit()
    // Not in the middle of the exit: what waited may shut the service down.
    expect(ran).toEqual(["now", "back"])
    await vi.advanceTimersByTimeAsync(0)
    expect(ran).toEqual(["now", "back", "gone"])
  })

  it("a back that says another long step follows: the clocks run between the two, and what waits for the worker waits for both", async () => {
    const w = quiet()
    const ran: string[] = []
    const q = w.ask()
    w.t.emitToMain({ type: "away" })
    w.sup!.whenBack(() => ran.push("asked during the first"))
    await vi.advanceTimersByTimeAsync(60_000)
    w.t.emitToMain({ type: "back", again: true })
    w.sup!.whenBack(() => ran.push("asked between"))
    expect(ran).toEqual([])
    // Between the two it answers, so a question's clock runs.
    await vi.advanceTimersByTimeAsync(15_000)
    expect(q.error).toMatch(/timed out/)
    w.t.emitToMain({ type: "away" })
    w.t.emitToMain({ type: "back" })
    expect(ran).toEqual(["asked during the first", "asked between"])
  })

  /** As `quiet`, with each worker forked kept, to be heard from after it is replaced. */
  function each() {
    const kids: Array<{ t: FakeTkWorkerTransport; killed: () => void }> = []
    sup = new TokenomicsSupervisor({ forkChild: (() => {
      const t = new FakeTkWorkerTransport()
      const kid = { t, killed: () => {} }
      t.onWorker((m) => { if (m.type === "open") t.emitToMain({ type: "ready", firstIndexComplete: true, eventsTotal: 1 }) })
      kids.push(kid)
      return { transport: t, kill: () => { t.kill(); kid.killed() }, onExit: () => {} }
    }) as any, ...baseOpts() })
    sup.start()
    const ran: string[] = []
    const waits = (as: string) => sup!.whenBack(() => ran.push(as))
    const restart = () => expect(sup!.manualRestart("tokenomics")).toEqual({ ok: true })
    return { kids, ran, waits, restart, sup }
  }

  it("a replaced worker's late word that it cannot answer does not hold the new one", () => {
    const w = each()
    w.restart()
    w.kids[0].t.emitToMain({ type: "away" })
    w.waits("now")
    expect(w.ran).toEqual(["now"])
  })

  it("a replaced worker's late word that it is back changes nothing for the new one", async () => {
    const w = each()
    w.restart()
    w.kids[1].t.emitToMain({ type: "away" })
    w.waits("back")
    let failed = ""
    w.sup!.query("summary", {}).catch((err: Error) => { failed = err.message })
    w.kids[0].t.emitToMain({ type: "back" })
    await vi.advanceTimersByTimeAsync(60_000)
    expect([w.ran, failed]).toEqual([[], ""])
  })

  it("a word drained out of a worker as it is replaced is not held against the new one", () => {
    const w = each()
    w.kids[0].killed = () => w.kids[0].t.emitToMain({ type: "away" })
    w.restart()
    w.waits("now")
    expect(w.ran).toEqual(["now"])
  })

  it("what waits for it runs after a restart asked for while it is away", async () => {
    const w = each()
    w.kids[0].t.emitToMain({ type: "away" })
    w.waits("restarted")
    w.restart()
    await vi.advanceTimersByTimeAsync(0)
    expect(w.ran).toEqual(["restarted"])
  })

  it("shut down while it is away, no timer is left", () => {
    const w = each()
    w.sup!.query("summary", {}).catch(() => {})
    w.kids[0].t.emitToMain({ type: "away" })
    w.sup!.shutdown()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("the open says whether the page is on screen, and each change is told once", () => {
    const w = quiet()
    const open = w.t.workerMessages.find((m) => m.type === "open") as { onScreen?: boolean }
    expect(open.onScreen).toBe(false)
    const told = () => w.t.workerMessages.filter((m) => m.type === "page")
    w.sup!.setOnScreen(true)
    w.sup!.setOnScreen(true)
    w.sup!.setOnScreen(false)
    expect(told()).toEqual([{ type: "page", onScreen: true }, { type: "page", onScreen: false }])
    sup!.shutdown()
    const held = quiet(true)
    expect((held.t.workerMessages.find((m) => m.type === "open") as { onScreen?: boolean }).onScreen).toBe(true)
  })
})
