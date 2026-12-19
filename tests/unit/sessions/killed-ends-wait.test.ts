// 2.1.3-beta.40, lane QSTALL40 (issue 808, round 2): a quit waits, for a moment, for the terminals it killed to report that they ended.
//
// What round 2 read in the crash dumps of a Snap run: now and then a shell ends just as the app quits. node-pty's exit watcher (conpty.cc,
// SetupExitCallback) then queues its JS call, Node runs that call while it frees its environment, JS cannot run any more, the call fails, and
// the process aborts (exit code c0000409, the same stack in two dumps, and a third close in the next run). The app cannot change node-pty's
// C++; it can keep Node's teardown from starting while that call is still to come. killedEndsWait (sessions/process-gone.ts) answers the
// promise the will-quit hold waits on, or null when nothing is left to wait for, and is bounded.
//
// What it waits for is the exit CALL, not the 'exit' event (round 3): node-pty keeps the code its exit call brings, and emits 'exit' when the
// terminal's output closes, which can come before the call (its bundled console host: an exit with no known code) or after it. In CI the calls of the
// terminals a quit killed came 43-322 ms after their kills, and the longest of 11 held closes was held 224 ms (run 50449139111). So a terminal
// is over when node-pty has its code; only one whose code cannot be read is over at its 'exit'.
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
  const cbs: Array<(e: { exitCode: number | undefined }) => void> = []
  const proc = {
    ...more,
    pid,
    onExit: (cb: (e: { exitCode: number | undefined }) => void) => {
      if (!canListen) throw new Error('no listener can be added')
      cbs.push(cb)
      return { dispose() {} }
    },
  }
  const report = (exitCode: number | undefined): void => { for (const cb of [...cbs]) cb({ exitCode }) }
  return { proc: proc as never, exit: (exitCode = 0) => report(exitCode), exitNoCode: () => report(undefined) }
}
/** node-pty's Windows agent as the terminal holds it: `exitCode` is undefined until its exit call has run (windowsPtyAgent.js). */
const agentOf = (exitCode?: number): { exitCode: number | undefined } => ({ exitCode })
/** A run of a fresh tab with its session's exit point armed. `kill` then drops it as a kill does: it is `ending`, its exit not yet heard. */
function run(pid?: number, canListen = true, more: Record<string, unknown> = {}) {
  const id = `killed-${++n}`
  const p = stand(pid, canListen, more)
  const r = dir.adoptRun(id, { ptyProcess: p.proc, window: {} as never, agent: null, appStartedCli: false })
  if (canListen) gone.armSessionExit(r, () => {})
  made.push(p.exit)
  return { id, run: r, exit: p.exit, exitNoCode: p.exitNoCode, kill: () => dir.dropRun(id, 'ending') }
}
/** Whether a promise has settled by now (a real timer turn is let by, which every microtask chain finishes within). Real timers only. */
async function settled(p: Promise<unknown>): Promise<boolean> {
  let done = false
  void p.then(() => { done = true })
  await new Promise((r) => setTimeout(r, 0))
  return done
}

afterEach(() => {
  // An exit with no code is remembered for the bound's length: let the fake clock run it out, so none is left for the next test.
  if (vi.isFakeTimers()) vi.advanceTimersByTime(gone.KILLED_END_WAIT_MS)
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

// Round 3 (the round-2 check's first finding): the crash is node-pty's exit CALL, not its 'exit' event. The call brings the code; the event comes when the
// output closes. On the bundled console host (every in-app tab of the second provider) the event can come first, with no code: the call is still to come.
describe('an exit with no known code is not finished: node-pty\'s exit call is still to come', () => {
  /** Whether `p` has settled, read after `ms` of the fake clock. */
  async function doneAfter(state: { done: boolean }, ms: number): Promise<boolean> { await vi.advanceTimersByTimeAsync(ms); return state.done }
  const watch = (p: Promise<void>): { done: boolean } => { const s = { done: false }; void p.then(() => { s.done = true }); return s }

  it('a killed terminal that reports exit(undefined) holds the quit until node-pty has the code', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, true, { _agent: agent })
    r.kill()
    const s = watch(gone.killedEndsWait() as Promise<void>)
    r.exitNoCode()
    expect(await doneAfter(s, 300), 'its exit was heard, its code is not known').toBe(false)
    agent.exitCode = 1
    expect(await doneAfter(s, 2 * gone.KILLED_END_LOOK_MS), 'the exit call has run').toBe(true)
  })

  it('and lets go at the bound, not before, when the code never comes', async () => {
    vi.useFakeTimers()
    const r = run(undefined, true, { _agent: agentOf() })
    r.kill()
    const s = watch(gone.killedEndsWait() as Promise<void>)
    await vi.advanceTimersByTimeAsync(400)
    r.exitNoCode()
    expect(await doneAfter(s, gone.KILLED_END_WAIT_MS - 401), 'one ms before the bound').toBe(false)
    expect(await doneAfter(s, 1), 'at the bound').toBe(true)
  })

  it('holds for a killed run whose exit with no code was walked just before will-quit: it left `ending` already', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, true, { _agent: agent })
    r.kill()
    r.exitNoCode()
    expect(dir.endingRuns(r.id), 'it is ending no more').toEqual([])
    const wait = gone.killedEndsWait()
    expect(wait, 'it is waited for all the same').not.toBeNull()
    const s = watch(wait as Promise<void>)
    expect(await doneAfter(s, 200)).toBe(false)
    agent.exitCode = 0
    expect(await doneAfter(s, 2 * gone.KILLED_END_LOOK_MS)).toBe(true)
  })

  it('holds for a program that quit by itself with no code just before will-quit (never killed, never `ending`)', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, true, { _agent: agent })
    r.exitNoCode()
    const wait = gone.killedEndsWait()
    expect(wait).not.toBeNull()
    const s = watch(wait as Promise<void>)
    agent.exitCode = 0
    expect(await doneAfter(s, 2 * gone.KILLED_END_LOOK_MS)).toBe(true)
  })

  it('an exit with no code heard longer ago than the bound is not waited for: a tab that ended so an hour ago never holds a quit', async () => {
    vi.useFakeTimers()
    const r = run(undefined, true, { _agent: agentOf() })
    r.kill()
    r.exitNoCode()
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_WAIT_MS - 1)
    expect(gone.killedEndsWait(), 'inside it').not.toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(gone.killedEndsWait(), 'past it').toBeNull()
  })

  it('a code-less exit whose code came since is not waited for', () => {
    const agent = agentOf()
    const r = run(undefined, true, { _agent: agent })
    r.kill()
    r.exitNoCode()
    agent.exitCode = 1
    expect(gone.killedEndsWait()).toBeNull()
  })

  it('a code that cannot be read (no agent on the terminal): the terminal is let go of the bound\'s length after its exit, inside the hold\'s own bound', async () => {
    vi.useFakeTimers()
    const r = run()
    r.kill()
    r.exitNoCode()
    await vi.advanceTimersByTimeAsync(400)
    const s = watch(gone.killedEndsWait() as Promise<void>)
    expect(await doneAfter(s, gone.KILLED_END_WAIT_MS - 401)).toBe(false)
    expect(await doneAfter(s, 1 + gone.KILLED_END_LOOK_MS)).toBe(true)
  })

  it('an exit with no code of a terminal through the session helper is not waited for: node-pty has no call for it', () => {
    const r = run(undefined, true, { throughHelper: true })
    r.kill()
    r.exitNoCode()
    expect(gone.killedEndsWait()).toBeNull()
  })
})

// The other order, Windows' own console host: the call runs a few ms after the kill, and 'exit' waits for the output to close, at most node-pty's own
// 1,000 ms flush. On the bundled host the event came about 2.85 s after a kill in 8 of 10 (run 50449139111) and was not seen in the other 2: a hold on
// 'exit' would always run to its bound there.
describe('a terminal whose exit call has run holds nothing, whether or not its exit event has come', () => {
  it('answers null when node-pty has the code of every killed terminal already', () => {
    const r = run(undefined, true, { _agent: agentOf(1) })
    r.kill()
    expect(dir.endingRuns(r.id), 'its exit event is still to come').toHaveLength(1)
    expect(gone.killedEndsWait()).toBeNull()
  })

  it('lets go as soon as node-pty has the code, with no exit event', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, true, { _agent: agent })
    r.kill()
    const wait = gone.killedEndsWait() as Promise<void>
    let done = false
    void wait.then(() => { done = true })
    await vi.advanceTimersByTimeAsync(30)
    expect(done).toBe(false)
    agent.exitCode = 1
    await vi.advanceTimersByTimeAsync(2 * gone.KILLED_END_LOOK_MS)
    expect(done).toBe(true)
    expect(vi.getTimerCount(), 'and leaves no timer').toBe(0)
  })

  it('waits for a terminal whose exit cannot be heard when its code can be read', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, false, { _agent: agent })
    r.kill()
    const wait = gone.killedEndsWait()
    expect(wait).not.toBeNull()
    agent.exitCode = 1
    await vi.advanceTimersByTimeAsync(2 * gone.KILLED_END_LOOK_MS)
    await expect(wait).resolves.toBeUndefined()
  })

  it('reads the code of the app\'s own terminal under a helper tab that fell back to it (usualPty)', async () => {
    vi.useFakeTimers()
    const agent = agentOf()
    const r = run(undefined, true, { throughHelper: false, usualPty: { _agent: agent } })
    r.kill()
    const wait = gone.killedEndsWait() as Promise<void>
    r.exitNoCode()
    let done = false
    void wait.then(() => { done = true })
    await vi.advanceTimersByTimeAsync(200)
    expect(done).toBe(false)
    agent.exitCode = 0
    await vi.advanceTimersByTimeAsync(2 * gone.KILLED_END_LOOK_MS)
    expect(done).toBe(true)
  })

  it('the line at the end says how long after their kills the terminals ended, the first and the last', async () => {
    vi.useFakeTimers()
    const [first, last] = [agentOf(), agentOf()]
    const a = run(undefined, true, { _agent: first })
    const b = run(undefined, true, { _agent: last })
    for (const r of [a, b]) { r.kill(); gone.confirmEndAtGrace(r.run) }
    await vi.advanceTimersByTimeAsync(100)
    expect(gone.killedEndsWait()).not.toBeNull()
    first.exitCode = 1
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_LOOK_MS)
    last.exitCode = 1
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_LOOK_MS)
    const [l1, l2] = [100 + gone.KILLED_END_LOOK_MS, 100 + 2 * gone.KILLED_END_LOOK_MS]
    expect(h.lines.filter((l) => l.includes('[quit]')).pop()).toBe(`[quit] all 2 reported their ends after ${l2 - 100} ms (${l1} to ${l2} ms after their kills)`)
  })

  // Run 50449139111 printed "132 to 126 ms": the terminals are killed at different times, so the first to end is not the one that took least.
  it('and gives the shortest and the longest, not the first and the last to end, when they were killed at different times', async () => {
    vi.useFakeTimers()
    const [early, late] = [agentOf(), agentOf()]
    const a = run(undefined, true, { _agent: early })
    const b = run(undefined, true, { _agent: late })
    a.kill(); gone.confirmEndAtGrace(a.run)
    await vi.advanceTimersByTimeAsync(50)
    b.kill(); gone.confirmEndAtGrace(b.run)
    expect(gone.killedEndsWait()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(50)
    early.exitCode = 1
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_LOOK_MS)
    late.exitCode = 1
    await vi.advanceTimersByTimeAsync(gone.KILLED_END_LOOK_MS)
    expect(h.lines.filter((l) => l.includes('[quit]')).pop()).toBe('[quit] all 2 reported their ends after 70 ms (70 to 110 ms after their kills)')
  })
})
