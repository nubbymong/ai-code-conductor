// The logging service on the one supervisor (B9): the restart
// budget is given back after a period of stable running, so a few unrelated
// crashes over days no longer leave session logging degraded for the run.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { LogSupervisor } from '../../../src/main/logging/log-supervisor'
import type { ForkedTranscriptsWorker } from '../../../src/main/logging/fork-transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import { IPC } from '../../../src/shared/ipc-channels'
import { logError, logInfo, logWarn } from '../../../src/main/debug-logger'

/** The app log's lines as written (the suite's stand-in logger), each with its level, oldest first (#849: what the
 *  service says is a line of the log, one an event; a change of state alone is the state line's, not the supervisor's). */
const said: Array<[level: string, line: string]> = []
beforeEach(() => {
  said.length = 0
  for (const [f, level] of [[logInfo, 'info'], [logWarn, 'warn'], [logError, 'error']] as const) {
    vi.mocked(f).mockImplementation((...a: unknown[]) => { said.push([level, a.map(String).join(' ')]) })
  }
})

const STABLE_MS = 5 * 60_000

interface Kid { t: FakeTranscriptsWorkerTransport; exit: () => void; kills: number }

function harness(opts: { maxRestarts?: number; stableResetMs?: number; killExits?: boolean; bufferCapBytes?: number; answers?: boolean } = {}) {
  const { killExits = false, answers = true, ...supOpts } = opts
  const kids: Kid[] = []
  const emitted: Array<{ channel: string; payload: unknown }> = []
  const fork = vi.fn((): ForkedTranscriptsWorker => {
    const t = new FakeTranscriptsWorkerTransport()
    const kid: Kid = { t, exit: () => {}, kills: 0 }
    kids.push(kid)
    // WAIT42 PR 4: a worker that is up answers a ping, as the real one does (the supervisor asks a quiet one every 30 s)
    t.onWorker((m) => { if (answers && m.type === 'ping') t.emitToMain({ type: 'pong' }) })
    return { transport: t, kill: () => { kid.kills++; if (killExits) kid.exit() }, onExit: (cb: () => void) => { kid.exit = cb }, pid: () => 4242 }
  })
  const sup = new LogSupervisor({
    forkChild: fork, dbPath: '/tmp/fake-transcripts.db',
    emit: (channel, payload) => emitted.push({ channel, payload }),
    ...supOpts,
  })
  sup.start()
  const last = () => kids[kids.length - 1]
  const ready = () => last().t.emitToMain({ type: 'ready' })
  const health = () => sup.getDiagnosticsSnapshot().services[0]
  return { sup, fork, kids, emitted, last, ready, health }
}

describe('logging service: the restart budget recovers (B9)', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('a stable period gives the budget back and says so', () => {
    h = harness()
    h.ready()
    h.last().exit()
    vi.advanceTimersByTime(300)
    h.ready()
    expect(h.health().restartCount).toBe(1)
    vi.advanceTimersByTime(STABLE_MS - 1)
    expect(h.health().restartCount).toBe(1)
    h.emitted.length = 0
    vi.advanceTimersByTime(1)
    expect(h.health().restartCount).toBe(0)
    expect(h.health().state).toBe('listening')
    expect(said.at(-1)).toEqual(['info', '[logs] transcripts worker stable; restart budget restored'])
    expect(h.emitted.some((e) => e.channel === IPC.SERVICE_HEALTH_UPDATE)).toBe(true)
  })

  it('crashes far apart never degrade logging for the run', () => {
    h = harness({ maxRestarts: 2 })
    h.ready()
    for (let i = 0; i < 8; i++) {
      h.last().exit()
      vi.advanceTimersByTime(5000)
      h.ready()
      vi.advanceTimersByTime(STABLE_MS)
    }
    expect(h.fork).toHaveBeenCalledTimes(9)
    expect(h.health().state).toBe('listening')
  })

  it('a worker that opens and dies inside the period still uses the budget up', () => {
    h = harness({ maxRestarts: 2 })
    for (let i = 0; i < 3; i++) {
      h.ready()
      vi.advanceTimersByTime(STABLE_MS - 5000)
      h.last().exit()
      vi.advanceTimersByTime(4999)
    }
    expect(h.fork).toHaveBeenCalledTimes(3)
    expect(h.health().state).toBe('degraded')
  })

  it('a worker that never opens gives nothing back', () => {
    h = harness()
    h.ready()
    h.last().exit()
    vi.advanceTimersByTime(300)
    vi.advanceTimersByTime(10 * STABLE_MS)
    expect(h.health().restartCount).toBe(1)
  })

  it('without a stable period the backoff climbs, as before (a ready does not reset it)', () => {
    h = harness()
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()
    h.last().exit()
    vi.advanceTimersByTime(900)          // the second step is 1000ms
    expect(h.fork).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(100)
    expect(h.fork).toHaveBeenCalledTimes(3)
  })

  it('the period is the one given', () => {
    h = harness({ stableResetMs: 2000 })
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()
    vi.advanceTimersByTime(1999)
    expect(h.health().restartCount).toBe(1)
    vi.advanceTimersByTime(1)
    expect(h.health().restartCount).toBe(0)
  })

  it('a Services-panel restart still works, and starts the period over', () => {
    h = harness()
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()
    vi.advanceTimersByTime(STABLE_MS - 1000)
    expect(h.sup.manualRestart('logging')).toEqual({ ok: true })
    expect(h.fork).toHaveBeenCalledTimes(3)
    expect(h.health().restartCount).toBe(0)
    expect(h.kids[1].kills).toBe(1)
    h.ready()                                                 // the new worker is up
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()   // one crash after the manual restart
    vi.advanceTimersByTime(STABLE_MS - 1)
    expect(h.health().restartCount).toBe(1)   // the old period did not carry over
    vi.advanceTimersByTime(1)
    expect(h.health().restartCount).toBe(0)
  })

  it('shutdown leaves no timer behind', () => {
    h = harness()
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()
    h.sup.shutdown()
    vi.advanceTimersByTime(STABLE_MS)
    expect(h.health().restartCount).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

// Review round: a replaced worker's late ready, and a fork that fails.
describe('logging service: a replaced worker\'s late ready', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('after crashes: nothing is shown as listening, nothing is replayed, and no budget comes back', () => {
    h = harness()
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300)      // worker 2: never ready
    h.last().exit(); vi.advanceTimersByTime(1100)     // worker 3: never ready
    expect(h.health().restartCount).toBe(2)
    h.sup.runEnd('s1', 1, 'exited')                   // held until a worker has opened the DB
    h.emitted.length = 0
    h.kids[1].t.emitToMain({ type: 'ready' })         // worker 2's ready, still draining out of its pipe
    expect(h.health().state).toBe('restarting')
    expect(h.last().t.workerMessages.map((m) => m.type)).toEqual(['open'])
    expect(h.emitted).toEqual([])
    vi.advanceTimersByTime(STABLE_MS + 10) // (worker 3 never says ready: at 2 minutes it is named not answering and is sent pings, which the last check leaves out)
    expect(h.health().restartCount).toBe(2)
    expect(said.map((s) => s[1]).filter((l) => l.includes('restart budget restored'))).toEqual([])
    h.ready()                                         // the current worker's own ready is taken
    expect(h.health().state).toBe('listening')
    expect(h.last().t.workerMessages.map((m) => m.type).filter((t) => t !== 'ping')).toEqual(['open', 'run-end'])
  })

  it('after crashes: a replaced worker\'s late ready is sent no follow word; the current worker\'s own ready is (LG1)', () => {
    h = harness()
    h.ready()
    h.sup.setFollow(true)
    h.last().exit(); vi.advanceTimersByTime(300)      // worker 2: never ready
    h.last().exit(); vi.advanceTimersByTime(1100)     // worker 3: never ready
    h.kids[1].t.emitToMain({ type: 'ready' })         // worker 2's ready, still draining out of its pipe
    expect(h.kids[1].t.workerMessages.some((m) => m.type === 'follow')).toBe(false)
    expect(h.last().t.workerMessages.map((m) => m.type)).toEqual(['open'])
    h.ready()
    expect(h.last().t.workerMessages.map((m) => m.type)).toEqual(['open', 'follow'])
  })

  it('after a Services-panel restart: the new worker is still starting', async () => {
    h = harness()
    h.ready()
    expect(h.sup.manualRestart('logging')).toEqual({ ok: true })
    h.kids[0].t.emitToMain({ type: 'ready' })
    expect(h.health().state).toBe('restarting') // from the press to ready (WAIT42 PR 4)
    await expect(h.sup.query('runs', {})).rejects.toThrow('not available')
    h.ready()
    expect(h.health().state).toBe('listening')
  })
})

describe('logging service: a fork that fails', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('on a Services-panel restart: shown as crashed with the reason, then brought up by the backoff', () => {
    h = harness({ killExits: true })
    h.ready()
    h.fork.mockImplementationOnce(() => { throw new Error('no fork') })
    expect(h.sup.manualRestart('logging')).toEqual({ ok: true })
    expect(h.kids[0].kills).toBe(1)
    expect(h.health().state).toBe('crashed')
    expect(h.health().lastError?.message).toBe('fork failed: no fork')
    expect(said.at(-1)).toEqual(['error', '[logs] transcripts worker could not be forked: no fork'])
    vi.advanceTimersByTime(300)
    expect(h.fork).toHaveBeenCalledTimes(3)
    expect(h.health().state).toBe('restarting')
    h.ready()
    expect(h.health().state).toBe('listening')
  })

  it('an ordinary crash is still worded as one', () => {
    h = harness()
    h.ready()
    h.last().exit()
    expect(h.health().lastError?.message).toBe('worker exited')
    expect(said).toEqual([])   // an ordinary crash is the state line's
  })
})

describe('logging service: once degraded, nothing from the dead worker is taken', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })

  it('no heartbeat, no error, no log line and no ready change what the card shows', () => {
    h = harness({ maxRestarts: 0 })
    h.ready()
    h.last().exit()                                   // a budget of 0: degraded for good
    const before = h.sup.getDiagnosticsSnapshot()
    expect(before.services[0].state).toBe('degraded')
    h.emitted.length = 0
    const written = said.length
    h.last().t.emitToMain({ type: 'health', inFlight: 3, tailing: 1, messagesTotal: 99, dbBytes: 5 })
    h.last().t.emitToMain({ type: 'error', message: 'late' })
    h.last().t.emitToMain({ type: 'log', entry: { level: 'warn', message: 'late' } })
    h.last().t.emitToMain({ type: 'ready' })
    expect(h.emitted).toEqual([])
    const after = h.sup.getDiagnosticsSnapshot()
    expect(after.services).toEqual(before.services)
    expect(said).toHaveLength(written)
  })
})

// 2.1.3-beta.42 (#824, review finding): the service's lines and the errors of its queries are read by the
// user as they are written, and its row already says Transcripts. So the lines say transcripts worker and
// indexing, never logging.
describe('the transcripts service says Transcripts and Indexing in its lines and errors (#824)', () => {
  let h: ReturnType<typeof harness> | undefined
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { h?.sup.shutdown(); h = undefined; vi.useRealTimers() })
  const lines = () => said.map((s) => s[1])

  it('the lines of a worker that starts, crashes, comes back and keeps running', () => {
    h = harness()
    h.ready()
    h.last().exit()
    vi.advanceTimersByTime(300)
    h.ready()
    vi.advanceTimersByTime(STABLE_MS)
    expect(lines()).toEqual(['[logs] transcripts worker stable; restart budget restored'])
  })

  it('the line of a worker that is given up on says indexing is degraded, and that runs will not be recorded', () => {
    h = harness({ maxRestarts: 1 })
    h.ready()
    h.last().exit(); vi.advanceTimersByTime(300); h.ready()
    h.last().exit(); vi.advanceTimersByTime(5000)
    expect(h.health().state).toBe('degraded')
    expect(said.at(-1)).toEqual(['error', '[logs] transcripts worker failed to recover after 1 restarts; indexing degraded (runs will not be recorded)'])
  })

  it('the line of a buffer that overflowed while the worker was down', () => {
    h = harness({ bufferCapBytes: 600 })
    for (const id of ['a', 'b', 'c']) h.sup.runStart({ sessionId: id } as never)
    expect(said.at(-1)).toEqual(['warn', '[logs] while-down buffer exceeded 600B: dropped 1 oldest message(s)'])
  })

  it('the errors of a query: the worker is not there, it ran out of time, it exited with the query in flight, the app is quitting', async () => {
    h = harness()
    await expect(h.sup.query('k', {})).rejects.toThrow('transcripts worker not available (state=starting)')
    h.ready()
    const slow = expect(h.sup.query('k', {}, 50)).rejects.toThrow('transcripts query timed out after 50ms (kind=k)')
    vi.advanceTimersByTime(40)
    // the worker is alive, only slow to answer this one: a word of any kind, so the supervisor does not name it silent
    h.last().t.emitToMain({ type: 'health', inFlight: 0, tailing: 0, messagesTotal: 0, dbBytes: 0 })
    vi.advanceTimersByTime(20)
    await slow
    const inFlight = expect(h.sup.query('k', {}, 5000)).rejects.toThrow('transcripts worker exited')
    h.last().exit()
    await inFlight
    vi.advanceTimersByTime(300)
    h.ready()
    const quitting = expect(h.sup.query('k', {}, 5000)).rejects.toThrow('transcripts supervisor is shutting down')
    h.sup.shutdown()
    await quitting
    await expect(h.sup.query('k', {})).rejects.toThrow('transcripts supervisor is shutting down')
  })
})
