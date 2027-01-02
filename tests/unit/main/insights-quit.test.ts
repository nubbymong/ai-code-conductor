// [host] #317: an Insights report starts Claude Code in a node-pty terminal of
// main's own (insights-runner.ts, spawnClaudeInsights), outside pty-manager,
// so killAllPty never reached it. A normal quit while a report ran left
// Claude Code and its console host running after the app had gone (seen on
// the beta.6 VM smoke: a 120x30 headless conhost). The quit teardown now calls
// killInsightsPty, and the terminal's start reads the
// quit hold (quit-hold.ts) in the same step as its spawn. A run whose terminal
// is ended at quit is never answered: it is not recorded as a failure the
// user did not have, nor carried on, and the next start records it as
// interrupted.
//
// index.ts cannot be imported in a unit test (it boots the app), so the quit
// teardown is cut out of its source and run against fakes, as
// other quit teardown tests do (tests/helpers/main-index-cut.ts).
// The kill it calls is the REAL one, on the real insights-runner module. Its
// PTY, the Claude Code resolution, the KPI extraction and the first-start
// warm-up are faked, as in insights-first-start.test.ts. Nothing is started.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, statSync, utimesSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { MAIN_INDEX, runCut, quitTeardownSource } from '../../helpers/main-index-cut'

const RESOLVED = 'C:\\Users\\A\\.local\\bin\\claude.exe'
type FakePty = {
  pid: number
  /** Its exit listeners, as node-pty keeps them: every one is told. */
  exits: Array<(e: { exitCode: number }) => void>
  exit: (e: { exitCode: number }) => void
  onData: ReturnType<typeof vi.fn>
  onExit: ReturnType<typeof vi.fn>
  write: ReturnType<typeof vi.fn>
  kill: ReturnType<typeof vi.fn>
}
const h = vi.hoisted(() => ({
  resourcesDir: '',
  installPath: '',
  profileDir: {} as Record<string, string>,
  profiles: [] as Array<{ id: string; name?: string; accountEmail: string; isPrimary?: boolean }>,
  ptys: [] as FakePty[],
  killThrows: false,
  killExitCode: 1,
  warm: 0,
  gate: null as null | Promise<void>,
}))

vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => h.resourcesDir,
  registerSetupHandlers: () => {},
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  getProfileConfigDir: (id: string) => h.profileDir[id] ?? '',
  getPrimaryProfileId: () => h.profiles.find((p) => p.isPrimary)?.id ?? h.profiles[0]?.id ?? null,
  setupProfileLinks: () => {},
  listProfiles: () => h.profiles,
}))
vi.mock('../../../src/main/update-watcher', () => ({ getInstallPath: () => h.installPath, getProjectRootPath: () => '' }))
vi.mock('../../../src/main/providers/claude/launch-walk', () => ({ awaitClaudeLaunchWalk: async () => {} }))
// The account's start is the real composition. The door in front of it asks which package keeps the home, and these
// cases' homes are stand-in folders outside the accounts' root, so it is passed over (account-start.test.ts).
vi.mock('../../../src/main/providers/account-start', async () => ({
  withAccountHome: (await vi.importActual<typeof import('../../../src/main/providers/claude/account-home')>('../../../src/main/providers/claude/account-home')).withProfileHome,
}))
vi.mock('../../../src/main/pty-manager', async () => ({
  resolveClaudeForPty: () => ({ cmd: RESOLVED, args: [] }),
}))
// A terminal that runs until it is killed; a kill reports its exit (with
// `killExitCode`) a moment later, as node-pty does.
vi.mock('node-pty', () => ({
  spawn: () => {
    const p: FakePty = {
      pid: 7_400_000 + h.ptys.length,
      exits: [],
      exit: (e) => { for (const cb of [...p.exits]) cb(e) },
      onData: vi.fn(),
      onExit: vi.fn((cb: (e: { exitCode: number }) => void) => { p.exits.push(cb) }),
      write: vi.fn(),
      kill: vi.fn(() => {
        if (h.killThrows) throw new Error('the terminal has already gone')
        const exitCode = h.killExitCode
        setTimeout(() => p.exit({ exitCode }), 0)
      }),
    }
    h.ptys.push(p)
    return p
  },
}))
vi.mock('../../../src/main/claude-headless', () => ({
  spawnClaudeHeadless: async () => ({ code: 0, stdout: '{}', stderr: '' }),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
// The warm-up answers (once its gate opens), whatever the quit: so these
// cases see the terminal's own read of the quit hold. The real warm-up's
// latch holds a caller after the quit as well (first-start-warmup.ts).
vi.mock('../../../src/main/first-start-warmup', () => ({
  warmFirstStart: async () => {
    h.warm++
    if (h.gate) await h.gate
    return { outcome: 'ran', exitCode: 0, timedOut: false }
  },
}))

import * as insights from '../../../src/main/insights-runner'
import { logInfo } from '../../../src/main/debug-logger'
import { beginQuitHold, _resetQuitHoldForTest } from '../../../src/main/quit-hold'
import { killedEndsWait } from '../../../src/main/sessions/process-gone'
import { composeProviders } from '../../../src/main/providers/compose'
import { _resetProfileConsumersForTest } from '../../../src/main/profile-consumers'
import { _resetProjectScanStateForTest } from '../../../src/main/managed-launch-diagnostics'

const TEARDOWN = quitTeardownSource()

/** Runs the quit teardown once; returns the steps it took that these cases
 *  watch, in order. killInsightsPty is the real one. With `withFlush`, the
 *  provider CLI flush sets the real quit hold, as its flush of the
 *  first-start warm-ups does. With `killAllThrows`, killAllPty throws. */
function quitTeardown(opts: { withFlush?: boolean; killAllThrows?: boolean } = {}): string[] {
  const order: string[] = []
  runCut<() => void>(TEARDOWN, {
    killInsightsPty: () => { order.push('killInsightsPty'); insights.killInsightsPty() },
    killAllPty: () => { order.push('killAllPty'); if (opts.killAllThrows) throw new Error('a session would not end') },
    closeDebugLogger: () => { order.push('closeDebugLogger') },
    ...(opts.withFlush ? { flushPendingProviderCliKills: () => { order.push('flushPendingProviderCliKills'); beginQuitHold() } } : {}),
  })()
  return order
}

/** 'pending' when `p` has not settled once every step it could take has run. */
async function stateOf(p: unknown): Promise<'pending' | 'settled'> {
  return Promise.race([Promise.resolve(p).then(() => 'settled' as const, () => 'settled' as const), new Promise<'pending'>((r) => setTimeout(() => r('pending'), 30))])
}

let tmpRoot = ''
let next = 0
/** A fresh account for each run: a run the hold keeps waiting keeps its
 *  account's lock for the rest of the file. */
function account(primary = false): string {
  const id = `acct${++next}`
  const dir = join(tmpRoot, 'profiles', id)
  mkdirSync(join(dir, '.claude', 'usage-data'), { recursive: true })
  writeFileSync(join(dir, '.claude', 'usage-data', 'report.html'), '<html><body>r</body></html>')
  h.profileDir[id] = dir
  h.profiles.push({ id, name: id, accountEmail: `${id}@example.com`, isPrimary: primary })
  return id
}

/** Starts a report and waits for its terminal. */
async function reportRunning(): Promise<{ run: Promise<unknown>; pty: FakePty; profileId: string }> {
  const before = h.ptys.length
  const profileId = account()
  const run = insights.runInsights(() => null, { profileId })
  await vi.waitFor(() => expect(h.ptys.length).toBe(before + 1))
  return { run, pty: h.ptys[before], profileId }
}

/** The catalogue's run for `profileId`, as it is on disk now. */
function runOf(profileId: string) {
  return insights.getCatalogue().runs.find((r) => r.profileId === profileId)
}

beforeAll(() => { composeProviders() })
beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), 'insights-quit-'))
  h.resourcesDir = join(tmpRoot, 'resources')
  mkdirSync(h.resourcesDir, { recursive: true })
  h.installPath = join(tmpRoot, 'install')
  mkdirSync(h.installPath, { recursive: true })
  h.profileDir = {}
  h.profiles = []
  h.ptys.length = 0
  h.killThrows = false
  h.killExitCode = 1
  h.warm = 0
  h.gate = null
  vi.mocked(logInfo).mockClear()
  _resetQuitHoldForTest()
  _resetProfileConsumersForTest()
  _resetProjectScanStateForTest()
  account(true)
})
afterEach(async () => {
  // Nothing an earlier case started is left for the next one.
  h.killThrows = false
  insights.killInsightsPty()
  await new Promise((r) => setTimeout(r, 5))
  for (const p of h.ptys) p.exit({ exitCode: 1 }) // each has ended, also one whose kill threw: none is left for the next case's wait
  _resetQuitHoldForTest()
  _resetProjectScanStateForTest()
  try { rmSync(tmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
})

// 2.1.3-beta.45 (#904): a report run used the account, so it says so as it ends.
describe('a report that ends says which account it used', () => {
  it('its profile, when the run is over', async () => {
    const { setRunEndedListener } = await import('../../../src/main/usage/run-ended')
    const heard: unknown[] = []
    setRunEndedListener((a) => { heard.push(a) })
    try {
      const { run, pty, profileId } = await reportRunning()
      expect(heard).toEqual([])
      pty.exit({ exitCode: 1 })
      await run
      await new Promise((r) => setTimeout(r, 20))
      expect(heard).toContainEqual({ profileId })
    } finally {
      setRunEndedListener(null)
    }
  })
})

describe('a normal quit ends the Insights report terminal that is running', () => {
  it('the quit teardown kills it exactly once, before killAllPty and before the debug logger closes', async () => {
    const { pty } = await reportRunning()
    const order = quitTeardown()
    expect(pty.kill).toHaveBeenCalledTimes(1) // beta.6: 0, Claude Code and its conhost left running
    expect(order.filter((o) => o === 'killInsightsPty')).toHaveLength(1)
    // Before killAllPty, so a throw there cannot skip it; its line is logged
    // while the log is still open, and says a kill was sent (node-pty on
    // Windows holds the kill of a terminal that has shown no output yet).
    expect(order.indexOf('killInsightsPty')).toBeLessThan(order.indexOf('killAllPty'))
    expect(order.indexOf('killInsightsPty')).toBeLessThan(order.indexOf('closeDebugLogger'))
    expect(logInfo).toHaveBeenCalledWith('[insights] kill sent to 1 /insights terminal(s) at quit')
  })

  it('the run of a terminal ended at quit is never answered, and the next start records it as interrupted', async () => {
    const { run, pty, profileId } = await reportRunning()
    quitTeardown()
    await vi.waitFor(() => expect(pty.kill).toHaveBeenCalledTimes(1))
    // The killed terminal has reported its exit by now; the run still waits,
    // as a start the quit hold stops does. Before: recorded as failed, with
    // the terminal's last output as the error, for a report the user ended.
    expect(await stateOf(run)).toBe('pending')
    expect(runOf(profileId)).toMatchObject({ status: 'running', statusMessage: 'Step 1/3: Generating report...' })
    expect(runOf(profileId)?.error).toBeUndefined()
    // What the next start writes for it (index.ts runs this at start-up).
    insights.cleanupStuckRuns()
    expect(runOf(profileId)).toMatchObject({ status: 'failed', error: 'Interrupted by app restart' })
  })

  it('a terminal ended at quit that reports exit code 0 is not taken for a finished report', async () => {
    h.killExitCode = 0
    const { run, pty, profileId } = await reportRunning()
    quitTeardown()
    await vi.waitFor(() => expect(pty.kill).toHaveBeenCalledTimes(1))
    // Before: the run went on to step 2, archived the PREVIOUS report.html
    // under this run's id, and went on to the KPI step.
    expect(await stateOf(run)).toBe('pending')
    const id = runOf(profileId)?.id
    expect(id).toBeTruthy()
    expect(runOf(profileId)).toMatchObject({ status: 'running', statusMessage: 'Step 1/3: Generating report...' })
    expect(existsSync(join(h.resourcesDir, 'insights', id!, 'report.html'))).toBe(false)
  })

  it('reports running for two accounts at once: both terminals are killed', async () => {
    const first = await reportRunning()
    const second = await reportRunning()
    quitTeardown()
    expect(first.pty.kill).toHaveBeenCalledTimes(1)
    expect(second.pty.kill).toHaveBeenCalledTimes(1)
  })

  it('with no report running, the teardown kills nothing and does not throw', () => {
    expect(() => quitTeardown()).not.toThrow()
    expect(h.ptys).toHaveLength(0)
  })

  it('a terminal that already ended on its own is not killed at quit', async () => {
    const { run, pty } = await reportRunning()
    pty.exit?.({ exitCode: 0 })
    await run
    quitTeardown()
    expect(pty.kill).not.toHaveBeenCalled()
  })

  it('the kill is safe twice: a second call does not kill again', async () => {
    const { pty } = await reportRunning()
    quitTeardown()
    expect(() => insights.killInsightsPty()).not.toThrow()
    expect(pty.kill).toHaveBeenCalledTimes(1)
  })

  it('a terminal whose kill throws (already gone) does not stop the rest of the teardown', async () => {
    h.killThrows = true
    const { pty } = await reportRunning()
    let order: string[] = []
    expect(() => { order = quitTeardown() }).not.toThrow()
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(order.at(-1)).toBe('closeDebugLogger')
  })

  it('a killAllPty that throws does not skip it: the report terminal is ended first', async () => {
    const { pty } = await reportRunning()
    expect(() => quitTeardown({ killAllThrows: true })).toThrow('a session would not end')
    expect(pty.kill).toHaveBeenCalledTimes(1)
  })

  it('the teardown takes the kill from insights-runner (the function these cases run)', () => {
    expect(MAIN_INDEX).toMatch(/import \{[^}]*\bkillInsightsPty\b[^}]*\} from '\.\/insights-runner'/)
  })
})

describe('no Insights report terminal starts once the quit teardown has run', () => {
  it('a report asked for after the teardown starts no terminal, and its start is never answered', async () => {
    expect(quitTeardown({ withFlush: true })).toContain('flushPendingProviderCliKills')
    const run = insights.runInsights(() => null, { profileId: account() })
    await vi.waitFor(() => expect(h.warm).toBe(1))
    expect(await stateOf(run)).toBe('pending')
    expect(h.ptys).toHaveLength(0) // beta.6, with the warm-up answering: a terminal nothing would end
  })

  it('a quit while a report waits for its first start: the start makes no terminal after the teardown', async () => {
    let release!: () => void
    h.gate = new Promise<void>((r) => { release = r })
    const run = insights.runInsights(() => null, { profileId: account() })
    await vi.waitFor(() => expect(h.warm).toBe(1))
    quitTeardown({ withFlush: true })
    release()
    expect(await stateOf(run)).toBe('pending')
    expect(h.ptys).toHaveLength(0) // beta.6, with the warm-up answering: a terminal started after the teardown
  })

  it('before the teardown, the same report makes its terminal (the control)', async () => {
    await reportRunning()
    expect(h.ptys).toHaveLength(1)
  })
})

// QSTALL40 (issue 808, round 3): as the setup terminal, it is in no session's record, and node-pty reports its end by a call into JS that must not be left to
// run at Node's teardown: its kill at the quit tells the will-quit hold.
describe('the will-quit hold waits for the report terminals the quit killed', () => {
  it('holds until every one has reported its end, then lets go', async () => {
    const [a, b] = [await reportRunning(), await reportRunning()]
    expect(killedEndsWait(), 'running: nothing was killed').toBeNull()
    for (const { pty } of [a, b]) pty.kill.mockImplementation(() => {}) // a kill whose end is still to come
    quitTeardown()
    const wait = killedEndsWait()
    expect(wait).not.toBeNull()
    a.pty.exit({ exitCode: 1 })
    expect(await stateOf(wait), 'one of two has ended').toBe('pending')
    b.pty.exit({ exitCode: 1 })
    await expect(wait).resolves.toBeUndefined()
  })

  it('one through the session helper is not waited for: its holder reports its end, in the helper\'s own wait', async () => {
    const { pty } = await reportRunning()
    Object.assign(pty, { throughHelper: true })
    pty.kill.mockImplementation(() => {})
    quitTeardown()
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(killedEndsWait()).toBeNull()
  })

  // The recheck's NIT: the two kills the report makes ITSELF (its time limit, and 10 s after /exit did not end it) take the terminal out of the
  // running ones first, so a quit a few tenths of a second later finds nothing to kill (killInsightsPty) and, before this, nothing to wait for.
  it('a report that ended at its time limit: a quit just after still waits for the terminal the limit killed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      const { run, pty } = await reportRunning()
      pty.kill.mockImplementation(() => {}) // a kill whose end is still to come
      await vi.advanceTimersByTimeAsync(600_000)
      expect(pty.kill, 'the limit killed the terminal').toHaveBeenCalledTimes(1)
      expect(quitTeardown().includes('killInsightsPty'), 'the quit runs').toBe(true)
      expect(pty.kill, 'the quit finds nothing to kill: the limit took it out of the running ones').toHaveBeenCalledTimes(1)
      const wait = killedEndsWait()
      expect(wait, 'the hold waits for the end of the terminal the limit killed').not.toBeNull()
      pty.exit({ exitCode: 1 })
      await expect(wait).resolves.toBeUndefined()
      vi.useRealTimers()
      await run
    } finally {
      vi.useRealTimers()
    }
  })

  it('a report whose /exit did not end it: a quit just after the 10 s kill still waits for that terminal', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    try {
      const { run, pty, profileId } = await reportRunning()
      pty.kill.mockImplementation(() => {})
      await vi.advanceTimersByTimeAsync(20_000) // no prompt: /insights goes out at the 20 s fallback
      const report = join(h.profileDir[profileId], '.claude', 'usage-data', 'report.html')
      const later = new Date(statSync(report).mtimeMs + 60_000)
      utimesSync(report, later, later) // the report is written: the poll sees it, /exit goes 2 s later, the kill 10 s after that
      await vi.advanceTimersByTimeAsync(20_000)
      expect(pty.write).toHaveBeenCalledWith('/exit\r')
      expect(pty.kill, '/exit did not end it: it was killed after 10 s').toHaveBeenCalledTimes(1)
      quitTeardown()
      expect(pty.kill, 'the quit finds nothing to kill').toHaveBeenCalledTimes(1)
      const wait = killedEndsWait()
      expect(wait, 'the hold waits for the end of the terminal that kill ended').not.toBeNull()
      pty.exit({ exitCode: 1 })
      await expect(wait).resolves.toBeUndefined()
      vi.useRealTimers()
      await run
    } finally {
      vi.useRealTimers()
    }
  })
})
