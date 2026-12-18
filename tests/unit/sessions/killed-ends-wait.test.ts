// 2.1.3-beta.40, lane QSTALL40 (issue 808, round 2): a quit waits, for a moment, for the terminals it killed to report that they ended.
//
// What round 2 read in the crash dumps of a Snap run: now and then a shell ends just as the app quits. node-pty's exit watcher (conpty.cc,
// SetupExitCallback) then queues its JS call, Node runs that call while it frees its environment, JS cannot run any more, the call fails, and
// the process aborts (exit code c0000409, the same stack in two dumps, and a third close in the next run). The app cannot change node-pty's
// C++; it can keep Node's teardown from starting while a terminal it killed has not told the app it ended. Shells end 5-50 ms after the
// pseudo-console is closed, so the wait is a moment: killedEndsWait (sessions/process-gone.ts) answers the promise the will-quit hold waits
// on, or null when nothing is left to wait for, and is bounded.
//
// Real session directory and real process-gone; the process table and the log are the stand-ins. No provider, no window, no process.
import { afterEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ lines: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({
  logWarn: () => {}, logDebug: () => {}, logError: () => {}, logInfo: (m: string) => { h.lines.push(m) },
}))
vi.mock('../../../src/main/process-alive', () => ({ processGone: () => true }))

const dir = await import('../../../src/main/sessions/session-directory')
const gone = await import('../../../src/main/sessions/process-gone')

let n = 0
/** Each terminal a test made: ended after the test, so a test that failed leaves none ending for the next. */
const made: Array<() => void> = []
/** A terminal that records its exit listeners; `exit` reports an exit to each, as node-pty does. `pid` 0 is a helper tab's. */
function stand(pid = 7_100_000 + ++n, canListen = true, more: Record<string, unknown> = {}) {
  const cbs: Array<(e: { exitCode: number }) => void> = []
  const proc = {
    ...more,
    pid,
    onExit: (cb: (e: { exitCode: number }) => void) => {
      if (!canListen) throw new Error('no listener can be added')
      cbs.push(cb)
      return { dispose() {} }
    },
  }
  return { proc: proc as never, exit: (exitCode = 0) => { for (const cb of [...cbs]) cb({ exitCode }) } }
}
/** A run of a fresh tab with its session's exit point armed. `kill` then drops it as a kill does: it is `ending`, its exit not yet heard. */
function run(pid?: number, canListen = true, more: Record<string, unknown> = {}) {
  const id = `killed-${++n}`
  const p = stand(pid, canListen, more)
  const r = dir.adoptRun(id, { ptyProcess: p.proc, window: {} as never, agent: null, appStartedCli: false })
  if (canListen) gone.armSessionExit(r, () => {})
  made.push(p.exit)
  return { id, run: r, exit: p.exit, kill: () => dir.dropRun(id, 'ending') }
}
/** Whether a promise has settled by now (a real timer turn is let by, which every microtask chain finishes within). Real timers only. */
async function settled(p: Promise<unknown>): Promise<boolean> {
  let done = false
  void p.then(() => { done = true })
  await new Promise((r) => setTimeout(r, 0))
  return done
}

afterEach(() => {
  vi.useRealTimers()
  for (const exit of made.splice(0)) { try { exit() } catch { /* already ended */ } }
  h.lines.length = 0
})

describe('killedEndsWait: what the will-quit hold waits on', () => {
  it('is bounded by the one second the finding set, never longer than the session helper\'s own 1.5 s wait', () => {
    expect(gone.KILLED_END_WAIT_MS).toBe(1_000)
  })

  it('answers null when no terminal is waiting to end: the quit is not held', () => {
    expect(gone.killedEndsWait()).toBeNull()
  })

  it('answers null for a terminal that is still its session\'s own (not killed): only a kill puts a run in `ending`', () => {
    const live = run()
    expect(gone.killedEndsWait()).toBeNull()
    live.exit()
  })

  it('answers null for a killed terminal whose exit was already reported', () => {
    const r = run()
    r.kill()
    r.exit()
    expect(dir.endingRuns(r.id)).toEqual([])
    expect(gone.killedEndsWait()).toBeNull()
  })

  it('holds for a killed terminal whose exit is not reported yet, and lets go when it is', async () => {
    const r = run()
    r.kill()
    const wait = gone.killedEndsWait()
    expect(wait, 'something is waited for').not.toBeNull()
    expect(await settled(wait as Promise<void>), 'its exit is not reported').toBe(false)
    r.exit(0)
    await expect(wait).resolves.toBeUndefined()
  })

  it('holds for every killed terminal, not the first one only', async () => {
    const a = run()
    const b = run()
    a.kill()
    b.kill()
    const wait = gone.killedEndsWait() as Promise<void>
    a.exit()
    expect(await settled(wait), 'one of two has ended').toBe(false)
    b.exit()
    expect(await settled(wait), 'both have').toBe(true)
  })

  it('holds for a run a Restart or a replacement left ending as well: any run whose exit is not reported', async () => {
    const id = `killed-${++n}`
    const first = stand()
    const second = stand()
    const r1 = dir.adoptRun(id, { ptyProcess: first.proc, window: {} as never, agent: null, appStartedCli: false })
    gone.armSessionExit(r1, () => {})
    const r2 = dir.adoptRun(id, { ptyProcess: second.proc, window: {} as never, agent: null, appStartedCli: false })
    gone.armSessionExit(r2, () => {})
    expect(dir.endingRuns(id), 'the replaced run is ending').toEqual([r1])
    const wait = gone.killedEndsWait() as Promise<void>
    expect(wait).not.toBeNull()
    first.exit()
    expect(await settled(wait)).toBe(true)
    second.exit()
  })

  it('does not wait for a helper tab\'s terminal (process id 0): its holder reports its end, with the session helper\'s own limit', () => {
    const r = run(0)
    r.kill()
    expect(gone.killedEndsWait()).toBeNull()
    r.exit()
  })

  // The session helper's own terminals (HelperPty) report their end through the helper, which the will-quit hold's other wait covers, and node-pty has
  // no call of its own for them; a HelperPty that fell back to a terminal of the app's own (\`throughHelper\` false) is a node-pty process like any other.
  it('does not wait for a terminal that runs through the session helper (throughHelper): the helper\'s own wait covers it', () => {
    const r = run(undefined, true, { throughHelper: true })
    r.kill()
    expect(gone.killedEndsWait()).toBeNull()
    r.exit()
  })

  it('waits for a helper-kind terminal that fell back to the app\'s own (throughHelper false): node-pty ends it', async () => {
    const r = run(undefined, true, { throughHelper: false })
    r.kill()
    const wait = gone.killedEndsWait() as Promise<void>
    expect(wait).not.toBeNull()
    r.exit()
    expect(await settled(wait)).toBe(true)
  })

  it('does not wait for a terminal whose exit cannot be heard (no listener could be added): it would only run to the bound', () => {
    const r = run(undefined, false)
    r.kill()
    expect(gone.killedEndsWait()).toBeNull()
  })

  it('lets go at the bound, not before, when a terminal never reports its end', async () => {
    vi.useFakeTimers()
    const r = run()
    r.kill()
    const wait = gone.killedEndsWait(1_000) as Promise<void>
    let done = false
    void wait.then(() => { done = true })
    await vi.advanceTimersByTimeAsync(999)
    expect(done, 'one ms before the bound').toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done, 'at the bound').toBe(true)
    r.exit()
  })

  it('uses KILLED_END_WAIT_MS when no limit is given', async () => {
    vi.useFakeTimers()
    const r = run()
    r.kill()
    const wait = gone.killedEndsWait() as Promise<void>
    let done = false
    void wait.then(() => { done = true })
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_WAIT_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
    r.exit()
  })

  it('leaves no timer behind once every terminal has ended', async () => {
    vi.useFakeTimers()
    const r = run()
    r.kill()
    const wait = gone.killedEndsWait(1_000) as Promise<void>
    r.exit()
    await wait
    expect(vi.getTimerCount()).toBe(0)
  })

  it('writes one line when it holds and one when it lets go (at a quit, never per tick), saying how it ended', async () => {
    vi.useFakeTimers()
    const a = run()
    a.kill()
    const wait = gone.killedEndsWait(1_000) as Promise<void>
    expect(h.lines.filter((l) => l.includes('[quit]'))).toHaveLength(1)
    expect(h.lines.join('\n')).toMatch(/holding the quit for 1 killed terminal/)
    await vi.advanceTimersByTimeAsync(400)
    a.exit()
    await wait
    const quit = h.lines.filter((l) => l.includes('[quit]'))
    expect(quit, 'two lines in all').toHaveLength(2)
    expect(quit[1]).toMatch(/all 1 reported their ends/)

    const b = run()
    b.kill()
    const never = gone.killedEndsWait(1_000) as Promise<void>
    await vi.advanceTimersByTimeAsync(1_000)
    await never
    const last = h.lines.filter((l) => l.includes('[quit]')).pop() as string
    expect(last).toMatch(/1 of 1 had not reported their ends after 1000 ms/)
    b.exit()
  })

  it('a line names no session, no path and no process id', async () => {
    const r = run()
    r.kill()
    const wait = gone.killedEndsWait(1_000) as Promise<void>
    r.exit()
    await wait
    for (const line of h.lines) {
      expect(line).not.toContain(r.id)
      expect(line).not.toMatch(/\d{6,}/)
    }
  })
})
