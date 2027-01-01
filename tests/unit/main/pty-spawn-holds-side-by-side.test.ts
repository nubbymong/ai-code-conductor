/**
 * The holds pty:spawn puts on a local launch before its
 * spawn, on the clock.
 *
 * The Snap e2e's first Claude Code tab (runs 47213031983 and 47213083589)
 * waited 5.4 to 5.5 s in main between its request and its spawn; the forced
 * red's tab then started without the resume list: the scripts folders' check (one cold
 * Windows PowerShell call at start) had not answered, the tab's wait ran out
 * its own 5 s bound, and the other holds ran after it, one after another.
 * Here:
 *
 * - a launch waits for the scripts folders' check at most its own bound,
 *   counted from its ask (script-folders.ts SCRIPT_FOLDERS_LAUNCH_WAIT_MS),
 *   as before #513: never a deadline counted from the check's start, under
 *   which a tab asked late into a slow check would start without its status
 *   line for the session's whole life;
 * - the holds it was held for run side by side, so it waits for the longest
 *   of them, not their sum. The trade, decided: pty-manager reads the
 *   scripts at the spawn, so a check that ends past the launch's own bound,
 *   in the time the other holds took one after another before #513, no
 *   longer reaches it;
 * - a sign-in tab is not held for the scripts folders, whose scripts it never
 *   runs;
 * - the session folders have one bound for the whole launch
 *   (SPAWN_FOLDERS_WAIT_MS across its hold and the ask again after the
 *   holds), so work that does not answer holds it once, not twice;
 * - a hold that took SPAWN_HOLD_LOG_MS or longer, or whose wait ended with
 *   what it waited for still pending, says so in one line.
 *
 * Driven through the REAL pty:spawn handler on a fake ipcMain, with the REAL
 * scripts-folders module (its check over a stand-in rule that never answers,
 * on a fresh temp folder). The other holds are stand-ins that end on the
 * fake clock; pty-manager is faked (a Set of session ids with a PTY, one of
 * spawns it is still preparing), so nothing spawns, no PowerShell starts and
 * no folder's access list is read or changed. setTimeout, clearTimeout,
 * performance and Date are fake; setImmediate is real.
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
// The Ask Conductor mod's look-ahead and folder build write under the resources
// folder; this file mocks that folder to a bare path, which on Windows is the
// drive root (C:\res, F:\res). Answered at once here, so nothing is written.
vi.mock('../../../src/main/ask-conductor/ask-mod', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ask-conductor/ask-mod')>()),
  askModAhead: vi.fn(async () => null),
  askModForLaunch: vi.fn(() => null),
}))
import nodeFs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  app: { getVersion: () => '0.0.0-test' },
}))
const live = new Set<string>()
const pending = new Set<string>()
/** Each spawn that ran: its session id and when (the fake performance clock). */
const spawned: Array<{ sid: string; at: number }> = []
let preparations = 0
/** What a test reads at each spawn (`probe`), kept in `seen`: what the
 *  launch would find then, as pty-manager reads it at its spawn. */
const atSpawn = { probe: null as (() => unknown) | null, seen: [] as unknown[] }
const spawnNow = (sid: string): void => {
  live.add(sid)
  spawned.push({ sid, at: performance.now() })
  if (atSpawn.probe) atSpawn.seen.push(atSpawn.probe())
}
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: (_w: unknown, s: string) => spawnNow(s),
  writePty: vi.fn(), resizePty: vi.fn(),
  killPty: (id: string) => { live.delete(id); pending.delete(id) },
  getSshFlow: () => undefined, endSshRemote: vi.fn(),
  beginSpawnPreparation: (_w: unknown, sid: string) => {
    preparations += 1
    pending.add(sid)
    return { get current() { return pending.has(sid) }, spawn: () => { pending.delete(sid); spawnNow(sid) }, abandon: () => { pending.delete(sid) } }
  },
  isSessionWritable: (id: string) => live.has(id),
  isSessionLiveOrStarting: (id: string) => live.has(id) || pending.has(id),
  endAgentRunsInFolder: async () => true,
}))
/** The other holds, as their modules time them (each stand-in on the fake clock):
 *  - the session folders' owner-only step: work that ends `ms` after it is
 *    set (then nothing is wanted), or never; one work for every caller (a
 *    call while it runs joins it, as the real one joins the same folder-rights runs
 *    and the same rebuild), each call waiting at most the `waitMs` it is
 *    given and answering whether the work ended in time
 *    (spawn-folders-ahead.ts hardenSpawnFoldersAhead);
 *  - the start's profile steps run from the start (index.ts), whoever waits,
 *    and end at `settled`;
 *  - the start's look for Claude Code runs from the start too, and here never
 *    answers: a launch's wait ends at its own bound, `ms` from the call
 *    (providers/claude/start-lookup.ts awaitClaudeStartLookup);
 *  - the launch's own walk of PATH: pending until a wait for it has ended,
 *    `ms` from the call (providers/claude/launch-walk.ts). */
const holds = vi.hoisted(() => ({
  folders: { want: false, work: null as Promise<void> | null, asked: [] as number[] },
  steps: { pending: false, settled: Promise.resolve() as Promise<void> },
  lookup: { pending: false, ms: 0 },
  walk: { pending: false, ms: 0 },
}))
/** `ms` from now on the fake clock, then `end`. */
const endsIn = (ms: number, end: () => void = () => {}): Promise<void> =>
  new Promise<void>((resolve) => { setTimeout(() => { end(); resolve() }, ms) })
vi.mock('../../../src/main/spawn-folders-ahead', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/spawn-folders-ahead')>()
  return {
    ...real,
    spawnFoldersWantHardeningAhead: () => holds.folders.want,
    // With nothing wanted, done at once, as the real one is. Each call's
    // `waitMs` is kept, so a test can read what each wait was given.
    hardenSpawnFoldersAhead: (waitMs: number = real.SPAWN_FOLDERS_WAIT_MS): Promise<boolean> => {
      holds.folders.asked.push(waitMs)
      const work = holds.folders.want ? holds.folders.work : null
      if (!work) return Promise.resolve(true)
      return new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), waitMs)
        void work.then(() => { clearTimeout(timer); resolve(true) })
      })
    },
  }
})
vi.mock('../../../src/main/providers/claude/launch-walk', () => ({
  armClaudeLaunchWalk: () => {},
  claudeLaunchWalkPending: () => holds.walk.pending,
  awaitClaudeLaunchWalk: () => (holds.walk.pending ? endsIn(holds.walk.ms, () => { holds.walk.pending = false }) : Promise.resolve()),
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/account-profiles')>()),
  startProfileStepsPending: () => holds.steps.pending,
  startProfileStepsSettled: () => holds.steps.settled,
}))
vi.mock('../../../src/main/providers/claude/start-lookup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/start-lookup')>()),
  claudeStartLookupPending: () => holds.lookup.pending,
  awaitClaudeStartLookup: () => endsIn(holds.lookup.ms),
}))
const logged = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { logged.push(String(m)) }, logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn(async () => ({ ok: true })) }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: vi.fn(() => '/res/help'), helpWorkspaceDir: (dir: string) => `${dir}/help` }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/hooks')>()),
  getGateway: () => null,
}))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ launchRefusal: () => null, remoteLaunchRefusal: () => null, snapshot: () => ({ accounts: [] }) }),
}))

// The scripts folders' check itself: not a stand-in.
const { secureScriptFolders, scriptFoldersDeployed, checkDeployedScript, __resetScriptFoldersForTests, SCRIPT_FOLDERS_LAUNCH_WAIT_MS } = await import('../../../src/main/script-folders')
const { SPAWN_FOLDERS_WAIT_MS } = await import('../../../src/main/spawn-folders-ahead')
const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
// Claude Code's accounts sign in in a tab on this computer
// (SessionProvider.localSignInTab, asked by local-sign-in-tab.ts), so the real
// rule makes the sign-in tab below a Claude Code launch, as in the app.
// Its start waits are the real package's too (tests/helpers/claude-start-members.ts).
;(await import('../../helpers/claude-start-members')).registerClaudeStartMembers({ localSignInTab: true })

const S = 'c1d2e3f4a5b6c1d2e3f4a5b6'
const CLAUDE_TAB = { cwd: 'C:/w' }
/** A sign-in tab on this computer (useAddAccount, useReauthAccount). */
const SIGN_IN_TAB = { cwd: 'C:/w', shellOnly: true, provider: 'claude', localAccountSignIn: true, profileId: 'p1' }

const PREFIX = 'ccc-spawn-holds-'
const made: string[] = []
/** A fresh resources folder for the real check (it makes the folder; the rule reads nothing). */
function resourcesFolder(): string {
  const dir = nodeFs.realpathSync.native(nodeFs.mkdtempSync(join(tmpdir(), PREFIX)))
  made.push(dir)
  return dir
}
/** The start's check of the scripts folders, begun now, whose owner-only
 *  call never answers: a cold Windows PowerShell that has not come back. */
function aCheckThatNeverAnswers(): void {
  void secureScriptFolders(resourcesFolder(), () => new Promise(() => {}))
}

const outcome = async (p: unknown): Promise<string> => {
  try {
    const r = await p as { refused?: { code?: string }; started?: boolean } | undefined
    return r?.refused?.code ?? (r?.started === false ? 'not-started' : 'started')
  } catch (e) {
    return `threw: ${(e as Error).message}`
  }
}
/** Let every promise the handler waits on, other than the fake clock, settle (setImmediate is real). */
const settle = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)) }
/** What a spawn has answered by now; 'still held' while it waits. */
const asItStands = (p: Promise<string>): Promise<string> => Promise.race([p, settle().then(() => 'still held')])
/** Move the fake clock on by `ms`, running what falls due, then let the handler go on. */
const after = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); await settle() }

/** The session folders wanted, by work that ends `ms` from now (then they
 *  are wanted no more), or by work that never answers. */
function foldersWork(ms: number | 'never'): void {
  holds.folders.want = true
  holds.folders.work = ms === 'never' ? new Promise<void>(() => {}) : endsIn(ms, () => { holds.folders.want = false })
}

/** Each hold, made to take `ms` for a launch asked for now. */
const HOLDS: Record<string, (ms: number) => void> = {
  "the scripts folders' check": (ms) => {
    // The real check, begun now, whose call never answers: a launch asked for
    // now is held its whole bound from its ask, which is this test's 5 s.
    expect(ms).toBe(SCRIPT_FOLDERS_LAUNCH_WAIT_MS)
    aCheckThatNeverAnswers()
  },
  "the session folders' owner-only step": (ms) => foldersWork(ms),
  "the start's profile steps": (ms) => { holds.steps.pending = true; holds.steps.settled = endsIn(ms, () => { holds.steps.pending = false }) },
  "the start's look for Claude Code": (ms) => { holds.lookup.pending = true; holds.lookup.ms = ms },
  'the walk of PATH': (ms) => { holds.walk.pending = true; holds.walk.ms = ms },
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] })
  live.clear(); pending.clear(); spawned.length = 0; preparations = 0
  atSpawn.probe = null; atSpawn.seen = []
  logged.length = 0
  holds.folders.want = false; holds.folders.work = null; holds.folders.asked = []
  holds.steps.pending = false; holds.steps.settled = Promise.resolve()
  holds.lookup.pending = false; holds.lookup.ms = 0
  holds.walk.pending = false; holds.walk.ms = 0
  __resetScriptFoldersForTests()
})
afterEach(() => {
  vi.useRealTimers()
  __resetScriptFoldersForTests()
})
afterAll(() => {
  // TEST CLEANUP GUARD: only this suite's own folders, by their prefix and parent.
  const root = join(nodeFs.realpathSync.native(tmpdir()), PREFIX)
  for (const dir of made) if (dir.startsWith(root)) nodeFs.rmSync(dir, { recursive: true, force: true })
})

describe('the scripts folders\' check, when it does not come in its usual time (the Snap e2e\'s first tab)', () => {
  // The evidence: the tab, asked about 3 s after the app's start while a
  // check that did not answer within its bound ran, spawned 5.4 to 5.5 s
  // after its ask: its 5 s for the check, then 0.4 to 0.5 s more (the other
  // holds one after another, and the IPC; not split). Mutations to prove
  // this can fail: await the holds one after another, as before #513 (the
  // spawn then runs 5.4 s after the ask); bound the wait from the check's
  // start, not from the ask (it then runs 2 s after the ask).
  it('a check that never answers: the tab spawns 5 s from its ask, not 5 s plus the other holds', async () => {
    aCheckThatNeverAnswers()
    await after(3000)
    HOLDS["the session folders' owner-only step"](1300)
    HOLDS["the start's look for Claude Code"](400)
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(SCRIPT_FOLDERS_LAUNCH_WAIT_MS - 1)
    expect(await asItStands(started), 'held for the check, its whole bound from the ask').toBe('still held')
    expect(preparations).toBe(1)
    await after(1)
    expect(await asItStands(started), 'started at the bound, the other holds run beside it').toBe('started')
    expect(spawned).toEqual([{ sid: S, at: asked + SCRIPT_FOLDERS_LAUNCH_WAIT_MS }])
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 400 ms for the start's look for Claude Code (still pending when the wait ended)`,
      `[spawn] Session ${S}: held 1300 ms for the session folders' owner-only step (no longer pending)`,
      `[spawn] Session ${S}: held ${SCRIPT_FOLDERS_LAUNCH_WAIT_MS} ms for the scripts folders' check (still pending when the wait ended)`,
    ])
  })

  // The case a deadline counted from the check's start would lose: the
  // check ends 6 s after it began, the tab was asked 3 s in, so its own 5 s
  // bound covers the end, and it starts with its scripts (the status line's
  // and the resume list's, read at its spawn as pty-manager reads them).
  // Mutation to prove this can fail: bound the wait from the check's start
  // (the tab then starts 2 s after its ask, while the check still runs, with
  // no script deployed to run).
  it('a check that ends 6 s after it began, with the tab asked 3 s in: the tab waits for it and starts with its scripts', async () => {
    let answer = (): void => {}
    const res = resourcesFolder()
    const began = performance.now()
    const checked = secureScriptFolders(res, (dirs) => new Promise((resolve) => {
      answer = () => resolve(dirs.map((d) => { nodeFs.mkdirSync(d, { recursive: true, mode: 0o700 }); return { dir: d, ok: true } }))
    }))
    const script = join(res, 'scripts', 'resume-picker.js')
    atSpawn.probe = () => checkDeployedScript(script)
    await after(3000)
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(3000)
    expect(await asItStands(started), 'still held 3 s after its ask, within its bound').toBe('still held')
    answer()
    await checked
    nodeFs.writeFileSync(script, '// the app\'s\n', { mode: 0o600 })
    scriptFoldersDeployed()
    expect(await asItStands(started)).toBe('started')
    expect(spawned, 'started as the deploys ended, 6 s after the check began').toEqual([{ sid: S, at: began + 6000 }])
    expect(asked).toBe(began + 3000)
    expect(atSpawn.seen, 'the script may be run at its spawn').toEqual([{ ok: true }])
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 3000 ms for the scripts folders' check (no longer pending)`,
    ])
  })

  // The trade decided in #513 (CONTEXT.d/2026-12-03-b28-snap-d1-holds.md):
  // pty-manager reads the scripts at the spawn, not when the hold ends.
  // Before #513 a launch whose own 5 s ran out still had the other holds,
  // one after another, before its spawn, and a check that ended in that
  // time reached it by chance. Side by side, that time is the saving, and a
  // check that ends in it no longer reaches the launch: it starts without
  // its scripts, as one past its 5 s always could. Mutation to prove this
  // can fail: await the holds one after another, as before #513 (the spawn
  // then runs 5.4 s after the ask, with the script there to run).
  it('a check that ends 5.2 s after the ask, past the tab\'s own 5 s but before the other holds one after another would have ended: the tab starts at its 5 s, without its scripts (the trade decided in #513)', async () => {
    let answer = (): void => {}
    const res = resourcesFolder()
    const checked = secureScriptFolders(res, (dirs) => new Promise((resolve) => {
      answer = () => resolve(dirs.map((d) => { nodeFs.mkdirSync(d, { recursive: true, mode: 0o700 }); return { dir: d, ok: true } }))
    }))
    const script = join(res, 'scripts', 'resume-picker.js')
    atSpawn.probe = () => checkDeployedScript(script)
    await after(3000)
    HOLDS["the session folders' owner-only step"](1300)
    HOLDS["the start's look for Claude Code"](400)
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(SCRIPT_FOLDERS_LAUNCH_WAIT_MS + 200)
    answer()
    await checked
    nodeFs.writeFileSync(script, '// the app\'s\n', { mode: 0o600 })
    scriptFoldersDeployed()
    await after(200)
    expect(await asItStands(started)).toBe('started')
    expect(spawned, 'started at its own 5 s, not once the other holds would have ended one after another').toEqual([{ sid: S, at: asked + SCRIPT_FOLDERS_LAUNCH_WAIT_MS }])
    expect(atSpawn.seen, 'the script is not there to run at its spawn: the check had not ended').toEqual([{ ok: false, absent: true }])
    expect(checkDeployedScript(script), 'by the time the holds one after another would have ended, it is').toEqual({ ok: true })
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 400 ms for the start's look for Claude Code (still pending when the wait ended)`,
      `[spawn] Session ${S}: held 1300 ms for the session folders' owner-only step (no longer pending)`,
      `[spawn] Session ${S}: held ${SCRIPT_FOLDERS_LAUNCH_WAIT_MS} ms for the scripts folders' check (still pending when the wait ended)`,
    ])
  })

  // What the hold is for is kept: a check that comes in its usual time is
  // waited for. Mutation to prove this can fail: never hold for the check.
  it('a check that answers in its usual time is still waited for, and the tab starts once it and the deploys have run', async () => {
    let answer = (): void => {}
    const began = performance.now()
    const checked = secureScriptFolders(resourcesFolder(), (dirs) => new Promise((resolve) => {
      answer = () => resolve(dirs.map((d) => { nodeFs.mkdirSync(d, { recursive: true }); return { dir: d, ok: true } }))
    }))
    await after(500)
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(1000)
    expect(await asItStands(started), 'held for the check').toBe('still held')
    answer()
    await checked
    expect(await asItStands(started), 'and for the deploys after it').toBe('still held')
    scriptFoldersDeployed()
    expect(await asItStands(started)).toBe('started')
    expect(spawned, 'started as the deploys ended, 1.5 s after the check began').toEqual([{ sid: S, at: began + 1500 }])
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 1000 ms for the scripts folders' check (no longer pending)`,
    ])
  })

  // A sign-in tab runs Claude Code with no settings and no resume list
  // (local-sign-in-tab.ts localSignInLine): none of the scripts the check
  // is for. Mutation to prove this can fail: drop !options?.shellOnly from
  // holdForScripts.
  it('a sign-in tab is not held for it', async () => {
    aCheckThatNeverAnswers()
    await after(1000)
    expect(await asItStands(outcome(spawn({}, S, SIGN_IN_TAB)))).toBe('started')
    expect(preparations).toBe(0)
  })
})

describe('the holds a first tab is held for run side by side: it waits for the longest, not the sum', () => {
  // One after another, a hold whose clock starts at its own call (a bound,
  // or work begun there) began only once the hold before it was over, and
  // the first tab paid both: in the evidence, the scripts folders' 5 s, then
  // what the others took. Mutation to prove each can fail: await the holds
  // one after another, in the order before #513. Where a hold whose clock
  // starts at its own call (the scripts folders' bound, the look for Claude
  // Code) comes second in that order, the spawn then runs at 13 s; otherwise
  // it still runs at 8 s, and the lines then say a hold took only what was
  // left of it, or say nothing of it, not its own time.
  const pairs: Array<[string, string]> = [
    // The scripts folders' check (a launch held its whole bound) and the
    // session folders made owner-only.
    ["the scripts folders' check", "the session folders' owner-only step"],
    ["the scripts folders' check", "the start's look for Claude Code"],
    ["the start's look for Claude Code", "the session folders' owner-only step"],
    ["the start's profile steps", "the session folders' owner-only step"],
    ["the start's profile steps", "the start's look for Claude Code"],
    // The steps the longer one: a launch that names no account still waits
    // for them in full (mutation: hold for them without awaiting them).
    ["the session folders' owner-only step", "the start's profile steps"],
    ["the start's look for Claude Code", "the start's profile steps"],
  ]
  for (const [fiveSeconds, eightSeconds] of pairs) {
    it(`${fiveSeconds} (5 s) and ${eightSeconds} (8 s): the spawn runs at 8 s, not 13 s`, async () => {
      HOLDS[fiveSeconds](5000)
      HOLDS[eightSeconds](8000)
      const asked = performance.now()
      const started = outcome(spawn({}, S, CLAUDE_TAB))
      await after(7999)
      expect(await asItStands(started)).toBe('still held')
      await after(1)
      expect(await asItStands(started), 'started when the longer hold ended').toBe('started')
      expect(spawned).toEqual([{ sid: S, at: asked + 8000 }])
      // One line for each, with its own time.
      const lines = logged.filter((l) => l.startsWith('[spawn]'))
      expect(lines).toHaveLength(2)
      expect(lines.find((l) => l.includes(`for ${fiveSeconds} (`))).toContain(`held 5000 ms for ${fiveSeconds} (`)
      expect(lines.find((l) => l.includes(`for ${eightSeconds} (`))).toContain(`held 8000 ms for ${eightSeconds} (`)
    })
  }
})

describe('what is said of the holds', () => {
  // A warm start's holds (the scripts folders' check takes 1.0 to 1.6 s from
  // its start) write nothing. Mutation to prove this can fail: say every
  // hold, whatever it took (the usual start would then write a line per
  // launch); or bring SPAWN_HOLD_LOG_MS back to 250 ms.
  it('a hold that took less than SPAWN_HOLD_LOG_MS and is no longer pending says nothing; one that took that long or longer says its name, its time and that it is no longer pending', async () => {
    const { SPAWN_HOLD_LOG_MS } = await import('../../../src/main/ipc/pty-handlers')
    expect(SPAWN_HOLD_LOG_MS).toBe(1000)
    HOLDS["the start's profile steps"](SPAWN_HOLD_LOG_MS - 1)
    HOLDS["the session folders' owner-only step"](SPAWN_HOLD_LOG_MS)
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(SPAWN_HOLD_LOG_MS)
    expect(await asItStands(started)).toBe('started')
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held ${SPAWN_HOLD_LOG_MS} ms for the session folders' owner-only step (no longer pending)`,
    ])
  })

  // A 500 ms hold whose wait ends with what it waited for still pending
  // (the stand-in look for Claude Code, which never answers). Mutation to
  // prove this can fail: say a hold only when it took SPAWN_HOLD_LOG_MS or
  // longer (drop `pending ||`).
  it('a hold whose wait ended with what it waited for still pending is said however short it was', async () => {
    HOLDS["the start's look for Claude Code"](500)
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(500)
    expect(await asItStands(started)).toBe('started')
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 500 ms for the start's look for Claude Code (still pending when the wait ended)`,
    ])
  })
})

describe('the launch\'s own walk of PATH', () => {
  // The log's name for it, which the package gives (providers/claude/start.ts).
  // Mutation to prove this can fail: give the wait any other name there.
  it('a hold for it is said by that name', async () => {
    const { SPAWN_HOLD_LOG_MS } = await import('../../../src/main/ipc/pty-handlers')
    HOLDS['the walk of PATH'](SPAWN_HOLD_LOG_MS)
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(SPAWN_HOLD_LOG_MS)
    expect(await asItStands(started)).toBe('started')
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held ${SPAWN_HOLD_LOG_MS} ms for the walk of PATH (no longer pending)`,
    ])
  })
})

describe('the session folders: one bound for the whole launch, not one per ask', () => {
  // The review's probe: a launch held for the folders, whose work does not
  // answer, ran out its bound at 10 s, then asked again after the holds,
  // joined the same work and waited a fresh 10 s: the spawn at 20 s, with
  // two lines. Mutation to prove this can fail: ask again whenever the
  // folders are still wanted (drop `spawnFoldersWaitLeftMs > 0`, or leave
  // the bound at its whole on a wait that ran out).
  it('work that does not answer holds the launch SPAWN_FOLDERS_WAIT_MS once: the spawn runs at that bound, the folders are not asked again, and one line says the wait ran out', async () => {
    foldersWork('never')
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(SPAWN_FOLDERS_WAIT_MS - 1)
    expect(await asItStands(started)).toBe('still held')
    await after(1)
    expect(await asItStands(started), 'started at the bound, not a second bound later').toBe('started')
    expect(spawned).toEqual([{ sid: S, at: asked + SPAWN_FOLDERS_WAIT_MS }])
    expect(holds.folders.asked, 'asked once, with the whole bound').toEqual([SPAWN_FOLDERS_WAIT_MS])
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held ${SPAWN_FOLDERS_WAIT_MS} ms for the session folders' owner-only step (still pending when the wait ended)`,
    ])
  })

  // Folders done in time (3 s), a longer hold (the start's profile steps,
  // 8 s), and meanwhile the folders come to want doing again by work that
  // does not answer: the ask again waits what is left of the bound, 7 s, so
  // the spawn runs at 15 s, not 18 s. Mutation to prove this can fail: give
  // the ask again the whole bound (hardenSpawnFoldersAhead(SPAWN_FOLDERS_WAIT_MS)).
  it('folders done in time, then wanted again while a longer hold runs: the ask again waits only what the first wait left of the bound', async () => {
    foldersWork(3000)
    HOLDS["the start's profile steps"](8000)
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(6000)
    foldersWork('never')
    await after(2000 + (SPAWN_FOLDERS_WAIT_MS - 3000) - 1)
    expect(await asItStands(started)).toBe('still held')
    await after(1)
    expect(await asItStands(started)).toBe('started')
    expect(spawned).toEqual([{ sid: S, at: asked + 8000 + SPAWN_FOLDERS_WAIT_MS - 3000 }])
    expect(holds.folders.asked).toEqual([SPAWN_FOLDERS_WAIT_MS, SPAWN_FOLDERS_WAIT_MS - 3000])
    expect(logged.filter((l) => l.startsWith('[spawn]'))).toEqual([
      `[spawn] Session ${S}: held 3000 ms for the session folders' owner-only step (no longer pending)`,
      `[spawn] Session ${S}: held 8000 ms for the start's profile steps (no longer pending)`,
      `[spawn] Session ${S}: held ${SPAWN_FOLDERS_WAIT_MS - 3000} ms for the session folders' owner-only step (still pending when the wait ended)`,
    ])
  })

  // What the ask again is for is kept: a launch held only by another hold,
  // whose folders come to want doing while it waits, waits for them with the
  // whole bound. Mutations to prove this can fail: count the bound from the
  // launch's ask rather than from its waits for the folders; ask again only
  // for a launch held for the folders.
  it('a launch held only by another hold, whose folders come to want doing meanwhile, waits for them with the whole bound', async () => {
    HOLDS["the start's profile steps"](4000)
    const asked = performance.now()
    const started = outcome(spawn({}, S, CLAUDE_TAB))
    await after(2000)
    foldersWork('never')
    await after(2000 + SPAWN_FOLDERS_WAIT_MS - 1)
    expect(await asItStands(started)).toBe('still held')
    await after(1)
    expect(await asItStands(started)).toBe('started')
    expect(spawned).toEqual([{ sid: S, at: asked + 4000 + SPAWN_FOLDERS_WAIT_MS }])
    expect(holds.folders.asked).toEqual([SPAWN_FOLDERS_WAIT_MS])
  })
})
