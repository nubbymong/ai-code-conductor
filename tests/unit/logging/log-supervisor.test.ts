import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LogSupervisor } from '../../../src/main/logging/log-supervisor'
import type { ForkedTranscriptsWorker } from '../../../src/main/logging/fork-transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { ToTranscriptsWorker, FromTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import { IPC } from '../../../src/shared/ipc-channels'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { logError, logWarn } from '../../../src/main/debug-logger'

/** A fake ForkedTranscriptsWorker whose transport the test drives directly:
 *  - `transport` records main->worker posts (workerMessages) and lets the test
 *    emit worker->main messages (emitToMain).
 *  - `triggerExit()` fires the registered onExit callback (simulates a crash).
 *  - `killed` reflects transport.kill(). */
function makeFakeWorker(opts?: { pid?: () => number | null | undefined; withSpawn?: boolean }): {
  worker: ForkedTranscriptsWorker
  transport: FakeTranscriptsWorkerTransport
  emit: (m: FromTranscriptsWorker) => void
  posts: ToTranscriptsWorker[]
  triggerExit: () => void
  /** The utility process has spawned: the handle's spawn callback fires. */
  triggerSpawn: () => void
} {
  const transport = new FakeTranscriptsWorkerTransport()
  let exitCb: (() => void) | null = null
  let spawnCb: (() => void) | null = null
  const worker: ForkedTranscriptsWorker = {
    transport,
    kill: () => transport.kill(),
    onExit: (cb: () => void) => { exitCb = cb },
    pid: (opts?.pid ?? (() => 4242)) as () => number | null,
    ...(opts?.withSpawn ? { onSpawn: (cb: () => void) => { spawnCb = cb } } : {}),
  }
  return {
    worker,
    transport,
    emit: (m) => transport.emitToMain(m),
    posts: transport.workerMessages,
    triggerExit: () => exitCb?.(),
    triggerSpawn: () => spawnCb?.(),
  }
}

interface Harness {
  sup: LogSupervisor
  forkSpy: ReturnType<typeof vi.fn>
  emitted: Array<{ channel: string; payload: unknown }>
  /** The fake worker created by the MOST RECENT fork. */
  current: () => ReturnType<typeof makeFakeWorker>
  /** Advance the injected clock (does NOT advance timers — use vi.advanceTimersByTime for that). */
  tick: (ms: number) => void
}

function makeHarness(opts?: { maxRestarts?: number; bufferCapBytes?: number; notIndexedSnapshot?: () => { conversations: Record<string, Array<[number, number | null]>>; before: number | null }; worker?: Parameters<typeof makeFakeWorker>[0] }): Harness {
  let clock = 1000
  const workers: Array<ReturnType<typeof makeFakeWorker>> = []
  const forkSpy = vi.fn(() => {
    const w = makeFakeWorker(opts?.worker)
    workers.push(w)
    return w.worker
  })
  const emitted: Array<{ channel: string; payload: unknown }> = []
  const sup = new LogSupervisor({
    forkChild: forkSpy as unknown as () => ForkedTranscriptsWorker,
    dbPath: '/tmp/fake-transcripts.db',
    // The supervisor says only that its row changed (null): the row as it is at that moment is what a listener gets.
    emit: (channel, payload) => emitted.push({ channel, payload: channel === IPC.SERVICE_HEALTH_UPDATE ? sup.getDiagnosticsSnapshot() : payload }),
    now: () => clock,
    maxRestarts: opts?.maxRestarts,
    bufferCapBytes: opts?.bufferCapBytes,
    ...(opts?.notIndexedSnapshot ? { notIndexedSnapshot: opts.notIndexedSnapshot } : {}),
  })
  return {
    sup,
    forkSpy,
    emitted,
    current: () => workers[workers.length - 1],
    tick: (ms) => { clock += ms },
  }
}

function lastSnapshot(emitted: Array<{ channel: string; payload: unknown }>): DiagnosticsSnapshot | undefined {
  for (let i = emitted.length - 1; i >= 0; i--) {
    if (emitted[i].channel === IPC.SERVICE_HEALTH_UPDATE) return emitted[i].payload as DiagnosticsSnapshot
  }
  return undefined
}

/** Minimal run-start meta for a session. */
function meta(sessionId: string) {
  return { sessionId, configLabel: 'C', provider: 'claude', startedAt: 1 }
}

describe('LogSupervisor', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('start() forks the worker and sends open with the dbPath; state is starting', () => {
    const h = makeHarness()
    h.sup.start()
    expect(h.forkSpy).toHaveBeenCalledTimes(1)
    expect(h.current().posts).toContainEqual({ type: 'open', dbPath: '/tmp/fake-transcripts.db' })
    expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('starting')
  })

  it('the logging row is a utility process from the start, before the worker is ready', () => {
    // There is no in-process logging, so the row never reads as a fallback.
    const h = makeHarness()
    expect(h.sup.getDiagnosticsSnapshot().services[0].host).toBe('utility-process')
    h.sup.start()
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).toBe('starting')
    expect(svc.host).toBe('utility-process')
  })

  it('surfaces the forked worker pid onto the diagnostics pill at fork', () => {
    const h = makeHarness()
    h.sup.start()
    // The fake worker reports pid 4242 (makeFakeWorker); it should appear without
    // waiting for ready (logging has no bound message — we read the fork pid).
    expect(h.sup.getDiagnosticsSnapshot().services[0].pid).toBe(4242)
  })

  // 2.1.3-beta.5: a utility process has no pid when fork()
  // returns, so the card read "-" for the life of the worker. The pid is asked
  // when the row is built, as the Tokenomics worker's is.
  describe('the worker pid is read when the row is built, not once at fork (#312)', () => {
    /** A pid the process only gets once it has spawned. */
    function lateWorker() {
      const state: { pid: number | undefined } = { pid: undefined }
      const h = makeHarness({ worker: { pid: () => state.pid, withSpawn: true } })
      return { h, state }
    }
    const pidOf = (h: Harness): number | null => h.sup.getDiagnosticsSnapshot().services[0].pid

    it('shows no pid at fork, then the pid on the next row once the process has one', () => {
      const { h, state } = lateWorker()
      h.sup.start()
      expect(pidOf(h)).toBeNull()
      state.pid = 5150
      expect(pidOf(h)).toBe(5150)
    })

    it('pushes the row the moment the process spawns', () => {
      const { h, state } = lateWorker()
      h.sup.start()
      h.emitted.length = 0
      state.pid = 5150
      h.current().triggerSpawn()
      expect(lastSnapshot(h.emitted)?.services[0].pid).toBe(5150)
    })

    it('a handle that cannot say when it spawned shows the pid by the next health beat', () => {
      const state: { pid: number | undefined } = { pid: undefined }
      const h = makeHarness({ worker: { pid: () => state.pid } })
      h.sup.start()
      h.current().emit({ type: 'ready' })
      expect(lastSnapshot(h.emitted)?.services[0].pid).toBeNull()
      state.pid = 6001
      h.current().emit({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
      expect(lastSnapshot(h.emitted)?.services[0].pid).toBe(6001)
    })

    it('a spawn reported by a worker that has been replaced pushes nothing', () => {
      const { h, state } = lateWorker()
      h.sup.start()
      const first = h.current()
      first.triggerExit()
      vi.advanceTimersByTime(60_000)
      h.emitted.length = 0
      state.pid = 5150
      first.triggerSpawn()
      expect(h.emitted).toEqual([])
    })

    it('null for a failed fork, for a pid that is not a process id, and when asking throws', () => {
      let calls = 0
      const h = makeHarness({ worker: { pid: () => { calls++; if (calls === 1) throw new Error('gone'); return calls === 2 ? 0 : -3 } } })
      h.sup.start()
      expect(pidOf(h)).toBeNull() // threw
      expect(pidOf(h)).toBeNull() // 0
      expect(pidOf(h)).toBeNull() // negative
    })

    it('null once the worker has exited', () => {
      const { h, state } = lateWorker()
      state.pid = 5150
      h.sup.start()
      expect(pidOf(h)).toBe(5150)
      h.current().triggerExit()
      expect(pidOf(h)).toBeNull()
    })
  })

  it('computes throughputPerSec from successive health beats (0 on the first)', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    // First beat: no prior sample -> 0.
    h.current().emit({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
    expect(h.sup.getDiagnosticsSnapshot().services[0].throughputPerSec).toBe(0)
    // Second beat 1s later, +10 messages -> 10/s.
    h.tick(1000)
    h.current().emit({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 10, dbBytes: 0 })
    expect(h.sup.getDiagnosticsSnapshot().services[0].throughputPerSec).toBe(10)
    // Idle beat 1s later, counter unchanged -> 0.
    h.tick(1000)
    h.current().emit({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 10, dbBytes: 0 })
    expect(h.sup.getDiagnosticsSnapshot().services[0].throughputPerSec).toBe(0)
  })

  it('on ready -> state listening, host utility-process, startedAt set, health emitted', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).toBe('listening')
    expect(svc.host).toBe('utility-process')
    expect(svc.startedAt).not.toBeNull()
    const snap = lastSnapshot(h.emitted)
    expect(snap?.services[0].state).toBe('listening')
  })

  it('a health beat maps inFlight/messagesTotal->eventsTotal/dbBytes onto the pill + emits', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.tick(500)
    h.current().emit({ type: 'health', inFlight: 3, tailing: 2, messagesTotal: 42, dbBytes: 99999 })
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.inFlight).toBe(3)
    expect(svc.eventsTotal).toBe(42)   // v2: messagesTotal occupies the eventsTotal slot
    expect(svc.dbBytes).toBe(99999)
    expect(svc.lastHeartbeatAt).toBe(1500)
    expect(svc.lastFlushAt).toBe(1500)
    expect(lastSnapshot(h.emitted)?.services[0].dbBytes).toBe(99999)
  })

  it('a log message from the worker is a line of the app log, at its level', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'log', entry: { level: 'warn', message: 'disk slow' } })
    expect(vi.mocked(logWarn)).toHaveBeenCalledWith('[logs] disk slow')
  })

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  it('query() resolves with rows on a matching query-result', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p = h.sup.query('conversation-groups', { limit: 10 })
    const q = h.current().posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>
    expect(q).toBeDefined()
    expect(q.kind).toBe('conversation-groups')
    h.current().emit({ type: 'query-result', id: q.id, rows: [{ slotKey: 'cfg1' }] })
    await expect(p).resolves.toEqual([{ slotKey: 'cfg1' }])
  })

  it('query() rejects when an error message carries the matching id', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p = h.sup.query('search', { query: 'x' })
    const q = h.current().posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>
    h.current().emit({ type: 'error', id: q.id, message: 'bad query' })
    await expect(p).rejects.toThrow(/bad query/)
  })

  it('an error WITHOUT an id is an error line + sets lastError (does not reject queries)', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p = h.sup.query('conversation-groups', {})
    const q = h.current().posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>
    h.current().emit({ type: 'error', message: 'worker hiccup' })
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.lastError?.message).toContain('worker hiccup')
    expect(vi.mocked(logError)).toHaveBeenCalledWith('[logs] transcripts worker: worker hiccup')
    // the unrelated pending query is still resolvable (was not rejected)
    h.current().emit({ type: 'query-result', id: q.id, rows: [] })
    await expect(p).resolves.toEqual([])
  })

  it('pending queries reject on worker exit (no hung promises)', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p1 = h.sup.query('conversation-groups', {})
    const p2 = h.sup.query('search', { query: 'y' })
    const rejected1 = expect(p1).rejects.toThrow()
    const rejected2 = expect(p2).rejects.toThrow()
    h.current().triggerExit()
    await rejected1
    await rejected2
  })

  it('query() while down rejects quickly rather than hanging', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.current().triggerExit()   // worker gone, supervisor in restarting/crashed
    await expect(h.sup.query('conversation-groups', {})).rejects.toThrow()
  })

  it('query() that never gets a response rejects on the safety timeout', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p = h.sup.query('conversation-groups', {})
    const rejected = expect(p).rejects.toThrow(/timeout|timed out/i)
    await vi.advanceTimersByTimeAsync(20_000)
    await rejected
  })

  // ---------------------------------------------------------------------------
  // Restart / degrade
  // ---------------------------------------------------------------------------

  it('restarts the worker on unexpected exit after the first backoff, re-sending open', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    expect(h.forkSpy).toHaveBeenCalledTimes(1)
    h.current().triggerExit()
    expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('crashed')
    vi.advanceTimersByTime(300)   // first backoff = 250ms
    expect(h.forkSpy).toHaveBeenCalledTimes(2)
    expect(h.sup.getDiagnosticsSnapshot().services[0].restartCount).toBe(1)
    // the fresh worker is told to re-open the DB (it re-reconciles itself)
    expect(h.current().posts).toContainEqual({ type: 'open', dbPath: '/tmp/fake-transcripts.db' })
  })

  describe('the row follows the current worker', () => {
    const row = (h: Harness) => h.sup.getDiagnosticsSnapshot().services[0]

    it('a crash leaves no pid or uptime; the next worker has its pid but no uptime until ready', () => {
      const h = makeHarness()
      h.sup.start()
      expect([row(h).pid, row(h).startedAt]).toEqual([4242, null])   // forked, not ready: a live process, no uptime yet
      h.current().emit({ type: 'ready' })
      expect(row(h).startedAt).toBe(1000)
      h.tick(4000)
      h.current().triggerExit()
      expect(row(h)).toMatchObject({ state: 'crashed', pid: null, startedAt: null, lastError: { message: 'worker exited' } })
      vi.advanceTimersByTime(300)   // first backoff: the next worker is forked, not ready yet
      expect(row(h)).toMatchObject({ state: 'restarting', pid: 4242, startedAt: null, restartCount: 1 })
      h.tick(2000)
      h.current().emit({ type: 'ready' })
      expect(row(h)).toMatchObject({ state: 'listening', startedAt: 7000 })
    })

    it('a manual restart shows the new worker with no uptime until it is ready', () => {
      const h = makeHarness()
      h.sup.start()
      h.current().emit({ type: 'ready' })
      h.tick(3000)
      expect(h.sup.manualRestart('logging')).toEqual({ ok: true })
      // WAIT42 PR 4: from the press to ready the row reads restarting, whatever the restart count is
      expect(row(h)).toMatchObject({ state: 'restarting', pid: 4242, startedAt: null })
      h.tick(1000)
      h.current().emit({ type: 'ready' })
      expect(row(h).startedAt).toBe(5000)
    })

    it('a fork that fails leaves no pid or uptime of the worker it was to replace', () => {
      const h = makeHarness()
      h.sup.start()
      h.current().emit({ type: 'ready' })
      h.forkSpy.mockImplementationOnce(() => { throw new Error('spawn refused') })
      h.sup.manualRestart('logging')
      expect(row(h)).toMatchObject({ state: 'crashed', pid: null, startedAt: null, lastError: { message: 'fork failed: spawn refused' } })
    })

    it('a worker that never recovers is degraded with no pid or uptime, and a manual restart brings the pid back but not the uptime', () => {
      const h = makeHarness({ maxRestarts: 1 })
      h.sup.start()
      h.current().emit({ type: 'ready' })
      for (let i = 0; i < 2; i++) { h.current().triggerExit(); vi.advanceTimersByTime(5000) }
      expect(row(h)).toMatchObject({ state: 'degraded', pid: null, startedAt: null })
      h.sup.manualRestart('logging')
      expect(row(h)).toMatchObject({ state: 'restarting', pid: 4242, startedAt: null })
    })
  })

  it('reaches degraded permanently after maxRestarts (no in-process fallback / no further forks)', () => {
    const h = makeHarness({ maxRestarts: 2 })
    h.sup.start()
    for (let i = 0; i < 3; i++) { h.current().triggerExit(); vi.advanceTimersByTime(5000) }
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).toBe('degraded')
    // host stays utility-process (not in-process-fallback): no fallback engine exists, so
    // the pill correctly shows "Degraded" rather than the misleading "Fallback".
    expect(svc.host).toBe('utility-process')
    const forksAtDegrade = h.forkSpy.mock.calls.length
    vi.advanceTimersByTime(60_000)   // no resurrection after permanent degrade
    expect(h.forkSpy).toHaveBeenCalledTimes(forksAtDegrade)
  })

  // ---------------------------------------------------------------------------
  // While-down buffer (run lifecycle + binds)
  // ---------------------------------------------------------------------------

  it('runStart/bindTranscript/runEnd while not-ready buffer, then replay in order on ready', () => {
    const h = makeHarness()
    h.sup.start()
    // not ready yet — everything buffers
    h.sup.runStart(meta('s1'))
    h.sup.bindTranscript('s1', 'C:/t/a.jsonl', 'exact')
    h.sup.runAccount('s1', 'a@b.c')
    h.sup.runEnd('s1', 9, 'exited')
    // nothing forwarded to the worker yet (only the open)
    expect(h.current().posts.some((m) => m.type === 'run-start')).toBe(false)
    h.current().emit({ type: 'ready' })
    const forwarded = h.current().posts.filter((m) => m.type !== 'open')
    // order preserved: run-start -> transcript-bind -> run-account -> run-end
    expect(forwarded.map((m) => m.type)).toEqual(['run-start', 'transcript-bind', 'run-account', 'run-end'])
  })

  it('a transcript-bind sent BEFORE worker-ready is buffered and replayed on ready (boot race)', () => {
    // Regression lock: the deterministic resume-bind (pty-manager Part A) and the
    // exact discovery sources can fire while the worker is still booting. A bind
    // dropped in that window would leave the first/resumed session with nt=0. The
    // supervisor must buffer it and replay it once the worker posts `ready`.
    const h = makeHarness()
    h.sup.start()                                    // starting, not ready
    h.sup.bindTranscript('s1', 'C:/proj/conv.jsonl', 'exact', 'v1')
    // Not forwarded yet — only the `open` reached the booting worker.
    expect(h.current().posts.some((m) => m.type === 'transcript-bind')).toBe(false)
    h.current().emit({ type: 'ready' })
    const bind = h.current().posts.find((m) => m.type === 'transcript-bind') as Extract<ToTranscriptsWorker, { type: 'transcript-bind' }>
    expect(bind).toBeDefined()
    expect(bind.sessionId).toBe('s1')
    expect(bind.path).toBe('C:/proj/conv.jsonl')
    expect(bind.confidence).toBe('exact')
  })

  it('runStart when listening forwards straight to the worker', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.runStart(meta('s1'))
    expect(h.current().posts.some((m) => m.type === 'run-start')).toBe(true)
  })

  it('runAccount when listening forwards a run-account message with the correct sessionId and email', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.runAccount('s1', 'user@example.com')
    const msg = h.current().posts.find((m) => m.type === 'run-account') as Extract<ToTranscriptsWorker, { type: 'run-account' }> | undefined
    expect(msg).toBeDefined()
    expect(msg?.sessionId).toBe('s1')
    expect(msg?.accountEmail).toBe('user@example.com')
  })

  it('renameRun forwards the label, and the user\'s own name only when there is one', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.renameRun('s1', 'APP', 'My chosen name')
    h.sup.renameRun('s1', 'APP')
    h.sup.renameRun('s1', 'APP', '')
    const posts = h.current().posts.filter((m) => m.type === 'run-rename') as Array<Extract<ToTranscriptsWorker, { type: 'run-rename' }>>
    expect(posts).toEqual([
      { type: 'run-rename', sessionId: 's1', configLabel: 'APP', customName: 'My chosen name' },
      { type: 'run-rename', sessionId: 's1', configLabel: 'APP' },
      { type: 'run-rename', sessionId: 's1', configLabel: 'APP' },
    ])
  })

  it('a runStart during a crash window is replayed to the NEXT worker on its ready', () => {
    const h = makeHarness({ maxRestarts: 5 })
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.current().triggerExit()                     // crash -> while-down window opens
    h.sup.runStart(meta('s-during-crash'))        // arrives while down -> buffered
    vi.advanceTimersByTime(300)                   // past the first 250ms backoff
    const fresh = h.current()
    expect(fresh.posts.some((m) => m.type === 'run-start')).toBe(false)
    fresh.emit({ type: 'ready' })
    const replayed = fresh.posts.find((m) => m.type === 'run-start') as Extract<ToTranscriptsWorker, { type: 'run-start' }>
    expect(replayed).toBeDefined()
    expect(replayed.meta.sessionId).toBe('s-during-crash')
  })

  it('exceeding the buffer cap drops the oldest message, bumps dropsTotal, and goes degraded (visible)', () => {
    // Each buffered lifecycle message is estimated at 256B; a 600B cap holds two
    // messages but not three: the third enqueue drops the OLDEST ('a') and keeps
    // the rest ('b','c'), proving drop-oldest (not drop-everything).
    const h = makeHarness({ bufferCapBytes: 600 })
    h.sup.start()   // starting, not ready -> everything buffers
    h.sup.runStart(meta('a'))
    h.sup.runStart(meta('b'))
    h.sup.runStart(meta('c'))
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).toBe('degraded')
    expect(svc.dropsTotal).toBeGreaterThanOrEqual(1)
    expect(vi.mocked(logWarn)).toHaveBeenCalledWith('[logs] while-down buffer exceeded 600B: dropped 1 oldest message(s)')
    // flush: the oldest ('a') was dropped, so only b + c reach the worker
    h.current().emit({ type: 'ready' })
    const starts = h.current().posts.filter((m) => m.type === 'run-start') as Extract<ToTranscriptsWorker, { type: 'run-start' }>[]
    expect(starts.map((s) => s.meta.sessionId)).toEqual(['b', 'c'])
  })

  // ---------------------------------------------------------------------------
  // new-messages fan-out
  // ---------------------------------------------------------------------------

  it('onNewMessages fans out new-messages events; unsubscribe stops delivery; a throwing cb is isolated', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const seen: Array<{ sessionId: string; configId: string | null; count: number }> = []
    const unsub = h.sup.onNewMessages((e) => seen.push(e))
    h.sup.onNewMessages(() => { throw new Error('bad subscriber') })

    expect(() => h.current().emit({ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 3 })).not.toThrow()
    expect(seen).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 3 }])

    unsub()
    h.current().emit({ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 1 })
    expect(seen).toHaveLength(1)
  })

  // ---------------------------------------------------------------------------
  // Shutdown
  // ---------------------------------------------------------------------------

  it('shutdown() posts shutdown, kills the worker, rejects pending queries, and does not restart', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    const p = h.sup.query('conversation-groups', {})
    const rejected = expect(p).rejects.toThrow()
    const w = h.current()
    h.sup.shutdown()
    expect(w.posts).toContainEqual({ type: 'shutdown' })
    expect(w.transport.killed).toBe(true)
    await rejected
    // a worker exit after shutdown must NOT trigger a restart
    const forks = h.forkSpy.mock.calls.length
    w.triggerExit()
    vi.advanceTimersByTime(5000)
    expect(h.forkSpy).toHaveBeenCalledTimes(forks)
  })

  // ---------------------------------------------------------------------------
  // Concurrency regression tests (lock in the load-bearing async paths)
  // ---------------------------------------------------------------------------

  describe('query double-settle safety', () => {
    it('timeout-then-late-result: a late query-result after the timeout is a no-op (no throw, no second settle)', async () => {
      const h = makeHarness({ maxRestarts: 5 })
      h.sup.start()
      h.current().emit({ type: 'ready' })
      const p = h.sup.query('conversation-groups', {})
      const q = h.current().posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>
      expect(q).toBeDefined()

      // Advance past the timeout so the query rejects.
      const rejected = expect(p).rejects.toThrow(/timed out/i)
      await vi.advanceTimersByTimeAsync(20_000)
      await rejected

      // Now emit a late result for the same id — must be silently ignored (no unhandled rejection).
      expect(() => {
        h.current().emit({ type: 'query-result', id: q.id, rows: [{ late: true }] })
      }).not.toThrow()
      // Supervisor remains healthy — the stale result didn't corrupt state.
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('listening')
    })

    it('result-then-timeout: resolving a query clears its timer so the timeout never fires as a second settle', async () => {
      const h = makeHarness()
      h.sup.start()
      h.current().emit({ type: 'ready' })
      const p = h.sup.query('conversation-groups', {})
      const q = h.current().posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>

      // Resolve before the timeout.
      h.current().emit({ type: 'query-result', id: q.id, rows: [{ ok: true }] })
      await expect(p).resolves.toEqual([{ ok: true }])

      // Advance well past the timeout — the timer must have been cleared; no unhandled rejection.
      await vi.advanceTimersByTimeAsync(20_000)
      // If the timer were NOT cleared, the pending.delete(id) guard would have fired but
      // the id is already gone — so this just asserts no crash occurred.
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('listening')
    })
  })

  describe('stale-child exit guard', () => {
    it('a second triggerExit from the OLD worker after a restart does not spawn a third worker or reject queries on the new worker', async () => {
      const h = makeHarness({ maxRestarts: 5 })
      h.sup.start()
      // Bring the first worker up and capture it as "old".
      const old = h.current()
      old.emit({ type: 'ready' })
      expect(h.forkSpy).toHaveBeenCalledTimes(1)

      // Crash the first worker -> backoff -> new worker spawns.
      old.triggerExit()
      await vi.advanceTimersByTimeAsync(500)   // past 250 ms first backoff
      expect(h.forkSpy).toHaveBeenCalledTimes(2)

      // Bring the new worker up and start a query on it.
      const neo = h.current()
      neo.emit({ type: 'ready' })
      const p = h.sup.query('conversation-groups', {})
      const q = neo.posts.find((m) => m.type === 'query') as Extract<ToTranscriptsWorker, { type: 'query' }>
      expect(q).toBeDefined()

      // Fire the OLD worker's exit a SECOND time (stale callback that somehow fires again).
      old.triggerExit()
      await vi.advanceTimersByTimeAsync(500)

      // Must NOT have spawned a third worker.
      expect(h.forkSpy).toHaveBeenCalledTimes(2)

      // The query on the NEW worker must still be resolvable (stale exit didn't reject it).
      neo.emit({ type: 'query-result', id: q.id, rows: [{ stale: false }] })
      await expect(p).resolves.toEqual([{ stale: false }])
    })
  })

  describe('permanent-degrade stickiness', () => {
    it('stale ready and health from a worker after maxRestarts do not flip state back to listening', () => {
      const h = makeHarness({ maxRestarts: 1 })
      h.sup.start()
      // Exhaust restarts: 2 exits -> permanent degrade.
      for (let i = 0; i < 2; i++) { h.current().triggerExit(); vi.advanceTimersByTime(5000) }
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('degraded')

      // Now emit a stale `ready` from the dead worker — the guard must block it.
      h.current().emit({ type: 'ready' })
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('degraded')
      expect(h.sup.getDiagnosticsSnapshot().services[0].host).toBe('utility-process')

      // Emit a stale `health` — must also be ignored.
      h.current().emit({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('degraded')
    })
  })

  describe('manualRestart — recovery from permanent degrade', () => {
    it('revives a permanently-degraded worker: respawns, resets counters, and goes listening on ready', () => {
      const h = makeHarness({ maxRestarts: 1 })
      h.sup.start()
      // Exhaust restarts -> permanent degrade (there is NO in-process fallback).
      for (let i = 0; i < 2; i++) { h.current().triggerExit(); vi.advanceTimersByTime(5000) }
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('degraded')
      const forksAtDegrade = h.forkSpy.mock.calls.length

      // Manual restart is the ONLY way back. It must respawn + reset counters.
      const res = h.sup.manualRestart('logging')
      expect(res).toEqual({ ok: true })
      expect(h.forkSpy.mock.calls.length).toBe(forksAtDegrade + 1)
      expect(h.current().posts).toContainEqual({ type: 'open', dbPath: '/tmp/fake-transcripts.db' })
      expect(h.sup.getDiagnosticsSnapshot().services[0].restartCount).toBe(0)

      // Crucially the terminal degraded flag was cleared: a fresh `ready` now flips
      // back to listening (the permanent-degrade stickiness guard would otherwise
      // swallow it).
      h.current().emit({ type: 'ready' })
      expect(h.sup.getDiagnosticsSnapshot().services[0].state).toBe('listening')
    })

    it('declines an unknown service id', () => {
      const h = makeHarness()
      h.sup.start()
      expect(h.sup.manualRestart('hooks')).toEqual({ ok: false, reason: 'unknown-service' })
    })

    it('declines once shutting down', () => {
      const h = makeHarness()
      h.sup.start()
      h.sup.shutdown()
      expect(h.sup.manualRestart('logging')).toEqual({ ok: false, reason: 'shutting-down' })
    })
  })
})

describe('LogSupervisor: the not-indexed windows (P3.12, Y1)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('each worker it starts gets every window right after open', () => {
    const snapshot = { conversations: { k1: [[1, 2]] as Array<[number, number | null]> }, before: null }
    const h = makeHarness({ notIndexedSnapshot: () => snapshot })
    h.sup.start()
    const posts = h.current().posts as Array<{ type: string }>
    const openAt = posts.findIndex((m) => m.type === 'open')
    expect(posts[openAt + 1]).toEqual({ type: 'not-indexed-windows', ...snapshot, replace: true })
  })
})

// LG1 (2.1.3-beta.39): whether a Logs view is on screen is a STATE the supervisor
// keeps and gives the worker: posted when it is listening, kept while it is not,
// and posted again at every ready, so a worker that was restarted follows if a
// view is on screen. It is not a lifecycle message: never in the while-down buffer.
describe('LogSupervisor: follow (LG1)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const follows = (h: Harness) => h.current().posts.filter((m) => m.type === 'follow')

  it('while listening, each word reaches the worker at once', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setFollow(true)
    expect(follows(h)).toEqual([{ type: 'follow', on: true }])
    h.sup.setFollow(false)
    expect(follows(h)).toEqual([{ type: 'follow', on: true }, { type: 'follow', on: false }])
  })

  it('while the worker is not listening it is kept, and sent once at ready, after what was buffered', () => {
    const h = makeHarness()
    h.sup.start()
    h.sup.runStart(meta('s1'))
    h.sup.setFollow(true)
    h.sup.bindTranscript('s1', 'C:/t/a.jsonl', 'exact')
    h.sup.setFollow(false)
    h.sup.setFollow(true)
    expect(follows(h)).toEqual([])
    h.current().emit({ type: 'ready' })
    expect(h.current().posts.filter((m) => m.type !== 'open').map((m) => m.type)).toEqual(['run-start', 'transcript-bind', 'follow'])
    expect(follows(h)).toEqual([{ type: 'follow', on: true }])
  })

  it('off at ready sends nothing: a worker starts not following', () => {
    const h = makeHarness()
    h.sup.start()
    h.sup.setFollow(true)
    h.sup.setFollow(false)
    h.current().emit({ type: 'ready' })
    expect(follows(h)).toEqual([])
  })

  it('a worker that was restarted is told at its ready if a view is still on screen', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setFollow(true)
    h.current().triggerExit()
    vi.advanceTimersByTime(300)
    const fresh = h.current()
    expect(fresh.posts.some((m) => m.type === 'follow')).toBe(false)
    fresh.emit({ type: 'ready' })
    expect(fresh.posts.filter((m) => m.type === 'follow')).toEqual([{ type: 'follow', on: true }])
  })

  it('a view that went away while the worker was down is not followed by the next one', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setFollow(true)
    h.current().triggerExit()
    h.sup.setFollow(false)
    vi.advanceTimersByTime(300)
    h.current().emit({ type: 'ready' })
    expect(follows(h)).toEqual([])
  })

  it('it is never put in the while-down buffer: a flood of words drops nothing and degrades nothing', () => {
    const h = makeHarness({ bufferCapBytes: 600 })
    h.sup.start()
    h.sup.runStart(meta('a'))
    h.sup.runStart(meta('b'))
    for (let i = 0; i < 50; i++) h.sup.setFollow(i % 2 === 0)
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).not.toBe('degraded')
    expect(svc.dropsTotal).toBe(0)
    h.current().emit({ type: 'ready' })
    const starts = h.current().posts.filter((m) => m.type === 'run-start') as Array<Extract<ToTranscriptsWorker, { type: 'run-start' }>>
    expect(starts.map((s) => s.meta.sessionId)).toEqual(['a', 'b'])
  })

  it('after shutdown it is nothing', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.shutdown()
    const before = h.current().posts.length
    expect(() => h.sup.setFollow(true)).not.toThrow()
    expect(h.current().posts.length).toBe(before)
  })
})

// LOGS40 PR 4: Keep for is a STATE the supervisor keeps and gives the worker, as follow is: posted when it is
// listening, kept while it is not, and posted again at every ready when it names an age. Never in the while-down buffer.
describe('LogSupervisor: retention (LOGS40 PR 4)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const words = (h: Harness) => h.current().posts.filter((m) => m.type === 'retention')

  it('while listening, each word reaches the worker at once, Forever (null) too', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setRetention(90)
    // `chosen`: the user's own choice, its question answered, and not the word a start gives.
    expect(words(h)).toEqual([{ type: 'retention', days: 90, chosen: true }])
    h.sup.setRetention(null)
    expect(words(h)).toEqual([{ type: 'retention', days: 90, chosen: true }, { type: 'retention', days: null, chosen: true }])
  })

  it('while the worker is not listening it is kept, and sent once at ready, after what was buffered', () => {
    const h = makeHarness()
    h.sup.start()
    h.sup.runStart(meta('s1'))
    h.sup.setRetention(365)
    h.sup.setRetention(30)
    expect(words(h)).toEqual([])
    h.current().emit({ type: 'ready' })
    expect(h.current().posts.filter((m) => m.type !== 'open').map((m) => m.type)).toEqual(['run-start', 'retention'])
    expect(words(h)).toEqual([{ type: 'retention', days: 30 }])
  })

  // The settings are saved for any reason (the Logs page's own Chat/Plain switch saves logsView), and main gives the saved age to the
  // supervisor at every save. An age the worker already has is not a new word: the worker starts the delete again from now at each one.
  it('an age that has not changed is not sent again: only a changed age is a word', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setRetention(90)
    h.sup.setRetention(90)
    h.sup.setRetention(90)
    const word = (days: number | null) => ({ type: 'retention', days, chosen: true })
    expect(words(h)).toEqual([word(90)])
    h.sup.setRetention(30)
    expect(words(h)).toEqual([word(90), word(30)])
    h.sup.setRetention(null)
    h.sup.setRetention(null)
    expect(words(h)).toEqual([word(90), word(30), word(null)])
  })

  it('an age said again while the worker is down is still sent once at ready, and not again by a later save', () => {
    const h = makeHarness()
    h.sup.start()
    h.sup.setRetention(null)
    h.sup.setRetention(90)
    h.sup.setRetention(90)
    h.current().emit({ type: 'ready' })
    expect(words(h)).toEqual([{ type: 'retention', days: 90 }])
    h.sup.setRetention(90)
    expect(words(h)).toEqual([{ type: 'retention', days: 90 }])
  })

  it('Forever at ready sends nothing: a worker starts with none', () => {
    const h = makeHarness()
    h.sup.start()
    h.sup.setRetention(90)
    h.sup.setRetention(null)
    h.current().emit({ type: 'ready' })
    expect(words(h)).toEqual([])
  })

  it('a worker that was restarted is told at its ready', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    h.sup.setRetention(90)
    h.current().triggerExit()
    vi.advanceTimersByTime(300)
    const fresh = h.current()
    expect(fresh.posts.some((m) => m.type === 'retention')).toBe(false)
    fresh.emit({ type: 'ready' })
    expect(fresh.posts.filter((m) => m.type === 'retention')).toEqual([{ type: 'retention', days: 90 }])
  })

  it('a word that is none of the three ages is not kept and not sent', () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    for (const days of [0, 1, 45, -90, Number.NaN, 1e9]) h.sup.setRetention(days as never)
    expect(words(h)).toEqual([])
  })

  it('it is never put in the while-down buffer: a flood of words drops nothing and degrades nothing', () => {
    const h = makeHarness({ bufferCapBytes: 600 })
    h.sup.start()
    h.sup.runStart(meta('a'))
    h.sup.runStart(meta('b'))
    for (let i = 0; i < 50; i++) h.sup.setRetention(i % 2 === 0 ? 30 : null)
    const svc = h.sup.getDiagnosticsSnapshot().services[0]
    expect(svc.state).not.toBe('degraded')
    expect(svc.dropsTotal).toBe(0)
  })

  it('a query may be given its own time: a slow one (Reclaim space) is not cut at the usual 15 s', async () => {
    const h = makeHarness()
    h.sup.start()
    h.current().emit({ type: 'ready' })
    let settled: 'no' | 'ok' | 'timeout' = 'no'
    const p = h.sup.query('reclaim', {}, 60_000).then(() => { settled = 'ok' }, () => { settled = 'timeout' })
    const sent = h.current().posts.find((m) => m.type === 'query') as { id: number }
    await vi.advanceTimersByTimeAsync(59_000)
    expect(settled).toBe('no')
    h.current().emit({ type: 'query-result', id: sent.id, rows: [{ before: 2, after: 1 }] })
    await p
    expect(settled).toBe('ok')
    // control: with no time given it is still 15 s
    let plain: 'no' | 'timeout' = 'no'
    const q2 = h.sup.query('storage', {}).catch(() => { plain = 'timeout' })
    await vi.advanceTimersByTimeAsync(15_001)
    await q2
    expect(plain).toBe('timeout')
  })
})
