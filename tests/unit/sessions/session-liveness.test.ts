/**
 * beta.34 S2.2: isPtySessionLive pinned at the moments
 * plan S2.2 names, written on the base before the session directory takes the
 * fact over (plan risk 7: the canvas must not lose or keep an owner wrongly
 * when liveness moves).
 *
 * The fact is "the session has not ended": a stored mark with exactly two
 * writers in pty-manager.ts, set where a run is adopted and cleared by the
 * session's end. It is NOT "a process is registered" (isSessionWritable), and
 * the two differ at the kill, between the kill and the exit, after a write
 * error, with a parked session end, and in the window between a process's
 * registration and its exit handler (H3). Each moment below also pins the two
 * answers beside it (isSessionWritable, isSessionLiveOrStarting) and how many
 * exits the window was sent, so a step that moves the stores cannot move one
 * answer and leave another.
 *
 * The real pty-manager and session registry, a terminal tab on this computer
 * (node-pty and electron faked; nothing is started). The two-waits pin starts
 * a terminal on an account, so its launch waits out a sign-in refresh and then
 * the project check: the check's verdict is scripted, and nothing of the
 * account's folder is linked, hardened or checked on this machine. A terminal
 * with no account reaches none of the three seams faked for it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir, homedir } from 'os'
import { join } from 'path'
import type { ProjectGateResult } from '../../../src/shared/providers'

const h = vi.hoisted(() => ({
  throwMetaFor: null as string | null,
  /** The project check's verdict for a launch on an account, answered when the case says so. */
  gate: null as Promise<ProjectGateResult> | null,
  gateAsks: 0,
}))

class FakePty {
  pid = 4343
  cols = 80
  rows = 24
  process = 'sh'
  handleFlowControl = false
  dataCbs: Array<(d: string) => void> = []
  exitCbs: Array<(e: { exitCode: number; signal?: number }) => void> = []
  writeError: string | null = null
  resizeError: string | null = null
  kills = 0
  written: string[] = []
  onData(cb: (d: string) => void) { this.dataCbs.push(cb); return { dispose() {} } }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void) { this.exitCbs.push(cb); return { dispose() {} } }
  write(d: string) {
    if (this.writeError) throw Object.assign(new Error(this.writeError), { code: this.writeError })
    this.written.push(d)
  }
  resize() { if (this.resizeError) throw Object.assign(new Error(this.resizeError), { code: this.resizeError }) }
  kill() { this.kills++ }
  pause() {}
  resume() {}
  clear() {}
  /** Its exit is reported: every exit listener, in order. */
  exit(code = 0) { for (const cb of [...this.exitCbs]) cb({ exitCode: code }) }
}
const ptys: FakePty[] = []
vi.mock('electron', () => ({
  BrowserWindow: Object.assign(class {}, { getAllWindows: () => [] }),
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  app: { getPath: () => process.env.TEMP ?? '/tmp' },
}))
vi.mock('node-pty', () => ({ spawn: () => { const p = new FakePty(); ptys.push(p); return p } }))
// The registry is real; its metadata write can be made to throw for one id, to open H3's window (it runs after the
// process is registered and before the live mark; S2.6 ends the run and the session there).
vi.mock('../../../src/main/session-registry', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/session-registry')>()
  return {
    ...real,
    updateSessionMeta: (meta: { id: string }) => {
      if (meta.id === h.throwMetaFor) throw new Error('something between the registration and the exit handler threw')
      return real.updateSessionMeta(meta as never)
    },
  }
})
// A launch on an account only: the project check answers when the case lets it, and the account's folder is not
// linked or checked. Its environment refuses a launch the check refused, in the real refusal's opening words.
vi.mock('../../../src/main/managed-launch-diagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/managed-launch-diagnostics')>()),
  gateManagedLaunchDirs: () => { h.gateAsks++; return h.gate ?? new Promise<never>(() => {}) },
}))
vi.mock('../../../src/main/account-profiles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/account-profiles')>()
  return {
    ...real,
    setupProfileLinks: () => {},
    checkProfileCredentialFolders: () => Promise.resolve(),
  }
})

// The account's start: refused on a refused project verdict, as the app's composition refuses it.
vi.mock('../../../src/main/providers/account-start', async () => {
  const { MANAGED_LAUNCH_REFUSAL } = await import('../../../src/main/launch-refusal')
  return {
    withAccountHome: (env: Record<string, string>, home: string | null, context?: { projectGate?: { status: string } | null }) => {
      if (!home) return env
      if (context?.projectGate?.status === 'refused') throw new Error(`${MANAGED_LAUNCH_REFUSAL}: the project's own settings could redirect this account`)
      return { ...env }
    },
  }
})

const { _setRootsForTest, getProfileConfigDir } = await import('../../../src/main/account-profiles')
const { spawnPty, killPty, writePty, resizePty, beginSpawnPreparation, isSessionWritable, isSessionLiveOrStarting } = await import('../../../src/main/pty-manager')
const { isPtySessionLive } = await import('../../../src/main/session-registry')
const consumers = await import('../../../src/main/profile-consumers')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
// The terminal tab starts no provider, but the spawn path reads the default one: a real one, its spawn surface faked.
const fakeProvider = Object.assign(Object.create(ClaudeProvider.prototype) as object, {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null,
  buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
}) as unknown as import('../../../src/main/providers/types').SessionProvider

const sent: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, payload: unknown) => { sent.push([ch, payload]) } }, isDestroyed: () => false } as never
let sandbox = ''
let seq = 0
let id = ''
const TERMINAL = { shellOnly: true, cwd: homedir() } as const

const exits = (sid: string): unknown[] => sent.filter(([ch]) => ch === `pty:exit:${sid}`).map(([, code]) => code)
/** The three answers at one moment: live (the session has not ended), writable (a process is registered), live or starting. */
function expectAt(moment: string, live: boolean, writable: boolean, liveOrStarting: boolean, exitsSent: number): void {
  expect(isPtySessionLive(id), `${moment}: isPtySessionLive`).toBe(live)
  expect(isSessionWritable(id), `${moment}: isSessionWritable`).toBe(writable)
  expect(isSessionLiveOrStarting(id), `${moment}: isSessionLiveOrStarting`).toBe(liveOrStarting)
  expect(exits(id).length, `${moment}: exits sent to the window`).toBe(exitsSent)
}
/** Every promise a wait's end chains is run (the waits here answer with no timer). */
async function settled(): Promise<void> { for (let i = 0; i < 50; i++) await Promise.resolve() }
/** A started terminal tab whose launch hold has gone (its typed input reaches the process). */
function startTerminal(): FakePty {
  spawnPty(win, id, TERMINAL)
  vi.advanceTimersByTime(400)
  return ptys[ptys.length - 1]
}

beforeEach(() => {
  vi.useFakeTimers()
  sandbox = mkdtempSync(join(tmpdir(), 'ccc-vitest-liveness-'))
  _setRootsForTest({ resourcesDir: sandbox, sharedRoot: join(sandbox, '.claude') })
  registerProvider(fakeProvider)
  ptys.length = 0
  sent.length = 0
  h.throwMetaFor = null
  h.gate = null
  h.gateAsks = 0
  id = `live-pin-${++seq}`
})
afterEach(() => {
  try { killPty(id, { reason: 'close' }) } catch { /* already gone */ }
  for (const p of ptys) p.exit(0)
  consumers._resetProfileConsumersForTest()
  vi.clearAllTimers()
  vi.useRealTimers()
  _setRootsForTest(null)
  try { rmSync(sandbox, { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('isPtySessionLive: the session has not ended (a stored fact, not "a process is registered")', () => {
  it('a close: live from the adoption, through the kill and the wait for the exit, until the exit ends the session', () => {
    const proc = startTerminal()
    expectAt('adopted', true, true, true, 0)
    killPty(id, { reason: 'close' })
    expectAt('at the kill', true, false, false, 0)
    vi.advanceTimersByTime(5_000)
    expectAt('between the kill and the exit', true, false, false, 0)
    proc.exit(0)
    expectAt('after the exit', false, false, false, 1)
  })

  it('a process that ends by itself: its exit is the session\'s end', () => {
    const proc = startTerminal()
    proc.exit(3)
    expectAt('after its own exit', false, false, false, 1)
    expect(exits(id)).toEqual([3])
  })

  it('P3.1, a Restart whose old exit arrives after the next process is adopted: stale, the session stays live', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    expectAt('at the Restart\'s kill', true, false, false, 0)
    const next = startTerminal()
    expectAt('the next process adopted', true, true, true, 0)
    old.exit(0)
    expectAt('the old exit, stale', true, true, true, 0)
    next.exit(0)
    expectAt('the next process\'s exit', false, false, false, 1)
  })

  it('P3.2, a Restart whose old exit arrives before the next spawn: the session ends, then the next spawn makes it live again', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    old.exit(0)
    expectAt('the old exit, before the next spawn', false, false, false, 1)
    startTerminal()
    expectAt('the next process adopted', true, true, true, 1)
  })

  it('P3.3, a Restart whose old exit arrives while the next start is pending: the end is parked, live until the start lands', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, null)
    expectAt('a start pending', true, false, true, 0)
    old.exit(0)
    expectAt('the session end parked on the pending start', true, false, true, 0)
    prep.spawn(TERMINAL)
    expectAt('the start landed (the parked end dropped)', true, true, true, 0)
  })

  it('a parked session end that is let go (the pending start abandoned): the session ends then, once', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, null)
    old.exit(0)
    prep.abandon()
    expectAt('the parked end ran', false, false, false, 1)
  })

  it('two pending starts in a row: the second inherits the parked end, and abandoning it ends the session once', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    beginSpawnPreparation(win, id, null)
    old.exit(0)
    const second = beginSpawnPreparation(win, id, null)
    expectAt('the second start pending, the end handed over', true, false, true, 0)
    second.abandon()
    expectAt('the inherited end ran', false, false, false, 1)
  })

  // Mutation to prove this can fail: re-enter after the first wait without the end it carries (pty-manager.ts
  // deferSpawnUntil, `spawnPtyResolved(..., undefined, ...)`): the second wait holds no end, the refusal finds the
  // session still live and leaves it to an exit that has already come, and the session never ends.
  it('two waits in a row (a sign-in refresh, then the project check on the re-entry): the parked end travels into the second wait, and a launch refused there ends the session once', async () => {
    const profileId = `live-acct-${seq}`
    mkdirSync(getProfileConfigDir(profileId), { recursive: true })
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    let refreshDone!: () => void
    consumers.noteProfileRefreshInFlight(profileId, new Promise<void>((resolve) => { refreshDone = resolve }))
    let answer!: (verdict: ProjectGateResult) => void
    h.gate = new Promise<ProjectGateResult>((resolve) => { answer = resolve })
    spawnPty(win, id, { shellOnly: true, profileId, cwd: sandbox })
    expectAt('the first wait (the refresh)', true, false, true, 0)
    old.exit(0)
    expectAt('the session end parked on the first wait', true, false, true, 0)
    refreshDone()
    await settled()
    expect(h.gateAsks, 'the re-entry was held a second time, by the project check').toBe(1)
    expectAt('the second wait (the project check), the end carried into it', true, false, true, 0)
    expect(consumers.profileConsumerCount(profileId), 'the account is held across both waits').toBeGreaterThan(0)
    answer({ status: 'refused', keys: ['settings.json: apiKeyHelper'] })
    await settled()
    expect(ptys, 'no process started after the waits').toHaveLength(1)
    expectAt('the launch refused after the second wait: the carried end ran', false, false, false, 1)
    expect(exits(id)).toEqual([0])
    expect(consumers.profileConsumerCount(profileId), 'the hold on the account was released').toBe(0)
  })

  it('a fresh pending start: not live (nothing was adopted), but live or starting', () => {
    const prep = beginSpawnPreparation(win, id, null)
    expectAt('a fresh start pending', false, false, true, 0)
    prep.spawn(TERMINAL)
    expectAt('it landed', true, true, true, 0)
  })

  it('P8, a write error: the run ends (S2.6 H4: killed), the session stays live until its exit, which is the session\'s end', () => {
    const proc = startTerminal()
    proc.writeError = 'EPIPE'
    writePty(id, 'ls\r')
    expectAt('after the write error', true, false, false, 0)
    expect(proc.kills, 'the process is killed (before S2.6 H4 it was left running)').toBe(1)
    proc.exit(0)
    expectAt('its exit', false, false, false, 1)
  })

  it('P8, a resize error: as a write error', () => {
    const proc = startTerminal()
    proc.resizeError = 'EIO'
    resizePty(id, 100, 30)
    expectAt('after the resize error', true, false, false, 0)
    expect(proc.kills, 'the process is killed (S2.6 H4)').toBe(1)
    proc.exit(0)
    expectAt('its exit', false, false, false, 1)
  })

  it('H3 (S2.6): a throw after the registration ends the run (killed) and the session: nothing live or held, the tab told once', () => {
    h.throwMetaFor = id
    expect(() => spawnPty(win, id, TERMINAL)).toThrow(/between the registration and the exit handler/)
    const proc = ptys[ptys.length - 1]
    expectAt('after the throw', false, false, false, 1)
    expect(proc.kills, 'its process is killed (before S2.6 it was left for a later kill)').toBe(1)
    killPty(id, { reason: 'close' })
    expectAt('a close finds nothing', false, false, false, 1)
    proc.exit(0)
    expectAt('its exit ends nothing again', false, false, false, 1)
  })

  // S2.6 H3, the callers that end a parked or a fresh session on a failed spawn: the throw after the adoption ended the
  // session already, so each writes its reason only (mutant: `!failed.sessionEnded` dropped, a second end and exit).
  it('H3 on a Restart through a prepared spawn: the session the old exit parked ends once, the tab told once', () => {
    const old = startTerminal()
    killPty(id, { reason: 'restart' })
    const prep = beginSpawnPreparation(win, id, null)
    old.exit(0)
    h.throwMetaFor = id
    expect(() => prep.spawn(TERMINAL)).toThrow(/between the registration and the exit handler/)
    expectAt('after the throw', false, false, false, 1)
    expect(exits(id), 'one exit, the failed start\'s').toEqual([-1])
    ptys[ptys.length - 1].exit(0)
    expectAt('its exit', false, false, false, 1)
  })

  it('H3 on a spawn after a wait (the project check): a fresh session ends once, its reason written, the tab told once', async () => {
    const profileId = `live-acct-${seq}`
    mkdirSync(getProfileConfigDir(profileId), { recursive: true })
    let answer!: (verdict: ProjectGateResult) => void
    h.gate = new Promise<ProjectGateResult>((resolve) => { answer = resolve })
    spawnPty(win, id, { shellOnly: true, profileId, cwd: sandbox })
    expectAt('the wait', false, false, true, 0)
    h.throwMetaFor = id
    answer({ status: 'clean' } as ProjectGateResult)
    await settled()
    expect(ptys, 'the process started after the wait').toHaveLength(1)
    expect(ptys[0].kills, 'and was killed').toBe(1)
    expectAt('after the throw', false, false, false, 1)
    expect(exits(id), 'one exit').toEqual([-1])
    expect(sent.some(([, d]) => JSON.stringify(d ?? null).includes('between the registration and the exit handler')), 'its reason is written').toBe(true)
  })
})

/**
 * How much of a paste of `mark` the process was given: the chunk writes only, each made of the mark alone. The
 * folder line a terminal tab types holds the tab's path, and a test run's home folder is a random temp name that
 * can hold any letter, so a count of the mark's characters across everything written is off by one at random.
 */
const given = (proc: FakePty, mark: string): number =>
  proc.written.filter((s) => s.length > 0 && [...s].every((c) => c === mark)).join('').length

describe('a paste larger than one chunk goes in while its run is current, and only then (writeChunked reads the run)', () => {
  // Mutation to prove this can fail: writeChunked's isAlive always true.
  it('typed into a running terminal: the first chunk at once, the rest only while the run is current', () => {
    const proc = startTerminal()
    writePty(id, 'x'.repeat(600))
    expect(given(proc, 'x'), 'the first chunk, at once').toBe(256)
    killPty(id, { reason: 'close' })
    vi.advanceTimersByTime(1_000)
    expect(given(proc, 'x'), 'nothing more to a run that is no longer current').toBe(256)
    const next = startTerminal()
    writePty(id, 'y'.repeat(600))
    vi.advanceTimersByTime(1_000)
    expect(given(next, 'y'), 'a current run is given all of it').toBe(600)
    expect(given(proc, 'y'), 'and the old run none').toBe(0)
  })

  // Mutation to prove this can fail: the replay hands writeChunked no run.
  it('typed while the launch line is pending: held, then given in full to the run when the hold ends', () => {
    spawnPty(win, id, TERMINAL)
    const proc = ptys[ptys.length - 1]
    writePty(id, 'z'.repeat(600))
    expect(given(proc, 'z'), 'held while the launch line is pending').toBe(0)
    vi.advanceTimersByTime(400)
    vi.advanceTimersByTime(1_000)
    expect(given(proc, 'z')).toBe(600)
  })
})
