// The process's reported exit and the directory (S2.6): the run leaves its record's `ending` whatever the
// walk of the process-gone rows does (process-gone.ts, `exited`).
//
// `exited` walks the rows, then tells the directory the run's exit was heard (runGone): in a try/finally, so
// that a throw from the walk itself can never leave the run in `ending` with its record kept for good. Since R1
// every row of a walk has its own try (release-table.ts walkRow), so no row of the real table can throw out of
// the walk: the finally is the guard of a throw the rows cannot make (a change to the walk itself). This file
// pins it with a stubbed walk that throws, and pins R1's reach beside it (a row that throws, the real walk).
//
// Real session directory and real process-gone; the release table's walk is the one stand-in, and only in the
// first test. No provider, no window, no process is started.
import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  /** The walk of the process-gone rows throws this, when set (a stand-in for a fault of the walk itself). */
  walkThrows: null as Error | null,
  errors: [] as string[],
}))
vi.mock('../../../src/main/debug-logger', () => ({
  logWarn: () => {}, logInfo: () => {}, logDebug: () => {}, logError: (m: string) => { h.errors.push(m) },
}))
vi.mock('../../../src/main/process-alive', () => ({ processGone: () => true }))
vi.mock('../../../src/main/sessions/release-table', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/sessions/release-table')>()
  return {
    ...real,
    walkProcessGone: ((rows, sessionEnd, gone) => {
      if (h.walkThrows) throw h.walkThrows
      real.walkProcessGone(rows, sessionEnd, gone)
    }) as typeof real.walkProcessGone,
  }
})

const dir = await import('../../../src/main/sessions/session-directory')
const gone = await import('../../../src/main/sessions/process-gone')

let n = 0
/** A process that records its exit listeners; `exit` reports an exit to each, as node-pty does. */
function stand() {
  const cbs: Array<(e: { exitCode: number }) => void> = []
  const proc = { pid: 4_100_000 + ++n, onExit: (cb: (e: { exitCode: number }) => void) => { cbs.push(cb); return { dispose() {} } } }
  return { proc: proc as never, exit: (exitCode = 0) => { for (const cb of [...cbs]) cb({ exitCode }) } }
}
/** A run of a fresh tab with its session's exit point armed, then killed (it is `ending`: its exit is not yet heard). */
function killedRun(onSessionEnd: () => void = () => {}) {
  const id = `walk-${++n}`
  const p = stand()
  const run = dir.adoptRun(id, { ptyProcess: p.proc, window: {} as never, agent: null, appStartedCli: false })
  gone.armSessionExit(run, onSessionEnd)
  dir.dropRun(id, 'ending')
  return { id, run, exit: p.exit }
}

afterEach(() => {
  h.walkThrows = null
  h.errors.length = 0
})

describe('a process\'s exit reaches the directory whatever the walk does', () => {
  it('a walk that throws: the error still reaches the caller, and the run has left `ending`, its `ended` true, its record gone', async () => {
    const { id, run, exit } = killedRun()
    expect(dir.endingRuns(id), 'killed, its exit not heard').toEqual([run])
    h.walkThrows = new Error('the walk itself threw')
    expect(() => exit(0), 'the error is the caller\'s, not swallowed').toThrow('the walk itself threw')
    expect(dir.endingRuns(id), 'the run is ending no more').toEqual([])
    expect(run.phase).toBe('ended')
    await expect(run.ended, 'its exit was heard').resolves.toBe(true)
    expect(dir.session(id), 'nothing of the tab is kept').toBeUndefined()
  })

  it('a row of the real walk that throws (R1): the walk goes on, nothing escapes, the run has left `ending`', async () => {
    let reached = 0
    const { id, run, exit } = killedRun(() => { reached++; throw new Error('the session\'s end threw') })
    expect(() => exit(0), 'no throw reaches the caller: each row has its own try').not.toThrow()
    expect(reached, 'the session\'s exit point was reached once').toBe(1)
    expect(h.errors.some((m) => m.includes('threw: the session\'s end threw')), 'logged by the row\'s name').toBe(true)
    expect(dir.endingRuns(id)).toEqual([])
    await expect(run.ended).resolves.toBe(true)
    expect(dir.session(id)).toBeUndefined()
  })
})
