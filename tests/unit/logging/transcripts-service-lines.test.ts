/**
 * What the Transcripts service kept in a list of its own is a line of the app
 * log, one line an event (#849): a change of state is said by "[services]
 * logging: a -> b" (createServiceStateLog, as index.ts wires it), and what
 * that line cannot say (a reason, a number, a time) is one [logs] line. What
 * its worker sends is written once, under the worker's own tag when it has
 * one. The logger is the suite's stand-in: every line written is one call.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { logError, logInfo, logWarn } from '../../../src/main/debug-logger'
import { LogSupervisor, type LogSupervisorOptions } from '../../../src/main/logging/log-supervisor'
import { FakeTranscriptsWorkerTransport, type FromTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import type { ForkedTranscriptsWorker } from '../../../src/main/logging/fork-transcripts-worker'
import { createServiceStateLog } from '../../../src/main/services/service-registry'
import { IPC } from '../../../src/shared/ipc-channels'

const written = (): string[] => [logInfo, logWarn, logError].flatMap((f) => vi.mocked(f).mock.calls.map((c) => c.map(String).join(' ')))
const clear = (): void => { for (const f of [logInfo, logWarn, logError]) vi.mocked(f).mockClear() }
/** The lines written that are not the state line. */
const own = (): string[] => written().filter((l) => !l.startsWith('[services] '))

interface Kid { t: FakeTranscriptsWorkerTransport; exit: () => void }
let kids: Kid[] = []
let sup: LogSupervisor
let forkThrows = false

function build(over: Partial<LogSupervisorOptions> = {}): void {
  const state = createServiceStateLog((line) => logInfo(line))
  sup = new LogSupervisor({
    forkChild: () => {
      if (forkThrows) throw new Error('spawn refused')
      let exit = (): void => {}
      const t = new FakeTranscriptsWorkerTransport()
      kids.push({ t, exit: () => exit() })
      return { transport: t, kill: () => {}, onExit: (cb: () => void) => { exit = cb }, pid: () => 4242 } as ForkedTranscriptsWorker
    },
    dbPath: 'fake-transcripts.db',
    // The supervisor says only that its row changed (null), as main reads it: the row as it is at that moment.
    emit: (channel) => { if (channel === IPC.SERVICE_HEALTH_UPDATE) state(sup.getDiagnosticsSnapshot().services) },
    now: () => Date.now(),
    ...over,
  })
  sup.start()
}
const last = (): Kid => kids[kids.length - 1]
const say = (m: FromTranscriptsWorker): void => last().t.emitToMain(m)

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 0, 2, 3, 4, 5)); kids = []; forkThrows = false; clear() })
afterEach(() => { sup?.shutdown(); vi.useRealTimers() })

describe('the state line alone', () => {
  it('a start, ready, a crash and the restart after it add no line of their own', () => {
    build()
    say({ type: 'ready' })
    last().exit()
    vi.advanceTimersByTime(300)
    say({ type: 'ready' })
    expect(written()).toEqual([
      '[services] logging: unknown -> starting',
      '[services] logging: starting -> listening',
      '[services] logging: listening -> crashed',
      '[services] logging: crashed -> restarting',
      '[services] logging: restarting -> listening',
    ])
  })
})

describe('what the state line cannot say', () => {
  it('a worker that could not be forked, with the reason', () => {
    build()
    say({ type: 'ready' })
    last().exit()
    clear()
    forkThrows = true
    vi.advanceTimersByTime(300)
    expect(own()).toEqual(['[logs] transcripts worker could not be forked: spawn refused'])
    expect(vi.mocked(logError)).toHaveBeenCalledTimes(1)
  })

  it('an error the worker reports that answers no question, and never one that does', () => {
    build()
    say({ type: 'ready' })
    clear()
    say({ type: 'error', message: 'failed to open DB: disk full' })
    expect(own()).toEqual(['[logs] transcripts worker: failed to open DB: disk full'])
    expect(vi.mocked(logError)).toHaveBeenCalledTimes(1)
    clear()
    say({ type: 'error', id: 7, message: 'unknown query kind: x' })
    expect(written()).toEqual([])
  })

  it('what the while-down buffer dropped, with the number', () => {
    build({ bufferCapBytes: 600 })
    clear()
    for (let i = 0; i < 4; i++) sup.runAccount(`tab-${i}`, 'someone')
    expect(own()).toEqual([
      '[logs] while-down buffer exceeded 600B: dropped 1 oldest message(s)',
      '[logs] while-down buffer exceeded 600B: dropped 1 oldest message(s)',
    ])
    expect(vi.mocked(logWarn)).toHaveBeenCalledTimes(2)
  })

  it('a worker that stops answering, since when; its answer is the state line', () => {
    build()
    say({ type: 'ready' })
    clear()
    vi.advanceTimersByTime(40_000)
    expect(own()).toEqual(['[logs] transcripts worker has not answered since 2026-01-02T03:04:05.000Z'])
    expect(vi.mocked(logError)).toHaveBeenCalledTimes(1)
    clear()
    say({ type: 'pong' })
    expect(written()).toEqual(['[services] logging: not-answering -> listening'])
  })

  it('giving up after its restarts, and a restart asked for', () => {
    build({ maxRestarts: 1 })
    last().exit()
    vi.advanceTimersByTime(300)
    clear()
    last().exit()
    expect(own()).toEqual(['[logs] transcripts worker failed to recover after 1 restarts; indexing degraded (runs will not be recorded)'])
    clear()
    expect(sup.manualRestart('logging')).toEqual({ ok: true })
    expect(own()).toEqual(['[logs] manual restart requested'])
  })

  it('the restart budget given back', () => {
    build({ stableResetMs: 1000 })
    say({ type: 'ready' })
    last().exit()
    vi.advanceTimersByTime(300)
    say({ type: 'ready' })
    clear()
    vi.advanceTimersByTime(1000)
    expect(written()).toEqual(['[logs] transcripts worker stable; restart budget restored'])
  })

  it('what its worker sends, once, at its own level, under its own tag', () => {
    build()
    say({ type: 'ready' })
    clear()
    say({ type: 'log', entry: { level: 'warn', message: '[tail] transcript file missing, marking failed: a-file' } })
    say({ type: 'log', entry: { level: 'info', message: 'opened' } })
    expect(vi.mocked(logWarn).mock.calls).toEqual([['[tail] transcript file missing, marking failed: a-file']])
    expect(vi.mocked(logInfo).mock.calls).toEqual([['[logs] opened']])
  })
})
