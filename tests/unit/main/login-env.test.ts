// beta.32 lane L3, D25 to D27: the PowerShell profile's
// difference. The command's output read back (markers, nonce, strict Base64,
// a value with a newline), the difference against the environment PowerShell
// started with, how a direct start applies it (the app's own names winning,
// PATH around the start's own, the program lookup rule applied again), when
// it is read (no profile file: no run; a changed file: a new read; older than
// ten minutes: a new read; a failure: a minute's wait), what the read at the
// app's start waits for (beta.36 lane SNAPD1: no PowerShell for the profile at
// start where no start of the Claude Code found would use it, and the first
// start that asks reads it) and a reading that
// takes too long (PowerShell, and what its profile started, stopped; the
// reason in the log). No value reaches any log sink. No process starts here:
// the real Windows PowerShell 5.1 run is login-env-powershell.test.ts (CI).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'events'

const spawnMock = vi.hoisted(() => vi.fn())
const execFileMock = vi.hoisted(() => vi.fn())
vi.mock('child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('child_process')>()), spawn: spawnMock, execFile: execFileMock }))
const logInfo = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/debug-logger', () => ({ logInfo, logWarn: logInfo, logError: logInfo }))

import {
  POWERSHELL_PATH_UNKNOWN, PROFILE_FIRST_READ_WAIT_MS, PROFILE_NOT_READ_AT_START, PROFILE_NOT_READ_YET, PROFILE_READ_FAILED, PROFILE_READ_TIMED_OUT, PROFILE_READ_TIMEOUT_MS, PROFILE_READING_MAX_AGE_MS, PROFILE_RETRY_AFTER_FAILURE_MS,
  _beginStartUpReadForTest, _configureLoginEnvForTest, _profileReadSettledForTest, _setProfileReadingForTest,
  awaitProfileRead, captureProfileEnvironment, parseProfileEnvironment, powerShellProfileFiles, profileCaptureCommand, profileChanges, profileForLaunch, profileReadPending,
  withProfileDifference, type ProfileCapture, type ProfileFileLook, type ProfileReading,
} from '../../../src/main/login-env'
import { profileReadWantedAtStart } from '../../../src/main/providers/claude/direct-launch'

const NONCE = '0123456789abcdef0123456789abcdef'
const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')
const block = (vars: Record<string, string>, nonce = NONCE): string =>
  `__CCC_ENV_BEGIN_${nonce}__${Object.entries(vars).map(([k, v]) => `${b64(k)} ${b64(v)};`).join('')}__CCC_ENV_END_${nonce}__`
/** A made-up value no log line may ever carry. */
const SECRET = 'sk-made-up-profile-value-7f3a'

describe('the command PowerShell runs after the profile', () => {
  it('has no double quote, no cmdlet, and the two markers with this nonce; a nonce that is not plain hex is refused', () => {
    const c = profileCaptureCommand(NONCE)
    expect(c).not.toContain('"')
    expect(c).toContain(`__CCC_ENV_BEGIN_${NONCE}__`)
    expect(c).toContain(`__CCC_ENV_END_${NONCE}__`)
    // Only .NET calls and the language: no verb-noun command a profile could redefine.
    expect(c).not.toMatch(/\b(?:Get|Set|Write|Out|Select|ForEach|Where|Remove|New|Import)-[A-Za-z]+/)
    expect(c).toContain("$PSModuleAutoLoadingPreference = 'ModuleQualified'")
    for (const bad of ['', 'xyz', "0123'; calc", '0123456789ABCDEF', 'a'.repeat(65)]) expect(() => profileCaptureCommand(bad), bad).toThrow()
  })

  it('the profile files are the system two, then the user two in the Documents folder (only the system two without it)', () => {
    const ps = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
    expect(powerShellProfileFiles(ps, 'D:\\Docs O\'Neil')).toEqual([
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\profile.ps1',
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Microsoft.PowerShell_profile.ps1',
      'D:\\Docs O\'Neil\\WindowsPowerShell\\profile.ps1',
      'D:\\Docs O\'Neil\\WindowsPowerShell\\Microsoft.PowerShell_profile.ps1',
    ])
    expect(powerShellProfileFiles(ps, null)).toHaveLength(2)
  })
})

describe('reading the output back', () => {
  it('finds the block with text before it and after it (a profile banner, a late write)', () => {
    const out = `Loading personal profile...\r\n${block({ Path: 'C:\\x', FOO: 'bar' })}\r\nbye from the profile\r\n`
    const got = parseProfileEnvironment(out, NONCE)!
    expect([...got.entries()]).toEqual([['PATH', { name: 'Path', value: 'C:\\x' }], ['FOO', { name: 'FOO', value: 'bar' }]])
  })

  it('a block with another nonce is not this reading (a profile that prints a block of its own)', () => {
    const other = 'fedcba9876543210fedcba9876543210'
    expect(parseProfileEnvironment(block({ FOO: 'bar' }, other), NONCE)).toBeNull()
    // The last opening marker with this nonce wins: a forged one printed before is passed over.
    const forged = `__CCC_ENV_BEGIN_${NONCE}__${b64('FOO')} ${b64('forged')};`
    expect(parseProfileEnvironment(forged + block({ FOO: 'real' }), NONCE)!.get('FOO')!.value).toBe('real')
    expect(parseProfileEnvironment(`__CCC_ENV_BEGIN_${NONCE}__${b64('FOO')} ${b64('x')};`, NONCE)).toBeNull()
    expect(parseProfileEnvironment('no block at all', NONCE)).toBeNull()
  })

  it('a value with a newline, an accent, an apostrophe and brackets comes back whole', () => {
    const value = "line one\r\nline two 'O\u2019Neil' caf\u00e9 [x] (y) %z% $w"
    expect(parseProfileEnvironment(block({ MULTI: value }), NONCE)!.get('MULTI')!.value).toBe(value)
  })

  it('anything not strictly two Base64 words fails the whole reading closed', () => {
    const bad = [
      `${b64('A')} ${b64('1')} ${b64('2')};`, // three words
      `${b64('A')};`, // one word
      `${b64('A')} not*base64;`,
      `${b64('A')} ${b64('1').replace(/=+$/, '')}x;`, // does not encode back the same
      `${b64('A=B')} ${b64('1')};`, // a name with =
      `${b64('')} ${b64('1')};`, // an empty name
      `${b64('A')} ${b64('nul\0here')};`,
    ]
    for (const body of bad) expect(parseProfileEnvironment(`__CCC_ENV_BEGIN_${NONCE}__${body}__CCC_ENV_END_${NONCE}__`, NONCE), body).toBeNull()
  })

  it('the difference: set, added and removed names, case-insensitively; drive folders, PSModulePath and PowerShell\'s own processor architecture left out', () => {
    const before = { Path: 'C:\\a', KEEP: 'same', GONE: 'x', Changed: 'old', '=C:': 'C:\\', PSModulePath: 'm1', PROCESSOR_ARCHITECTURE: 'AMD64' }
    const after = parseProfileEnvironment(block({ PATH: 'C:\\pre;C:\\a', KEEP: 'same', CHANGED: 'new', ADDED: SECRET, '=D:': 'D:\\', PSModulePath: 'm2', PROCESSOR_ARCHITECTURE: 'ARM64' }), NONCE)!
    const changes = profileChanges(before, after)
    expect(changes).toEqual(expect.arrayContaining([
      { upper: 'PATH', name: 'PATH', value: 'C:\\pre;C:\\a' },
      { upper: 'CHANGED', name: 'CHANGED', value: 'new' },
      { upper: 'ADDED', name: 'ADDED', value: SECRET },
      { upper: 'GONE', name: 'GONE', value: null },
    ]))
    expect(changes).toHaveLength(4)
  })
})

const reading = (changes: ProfileReading['changes'], startedPath = 'C:\\Windows'): ProfileReading => ({ changes, startedPath, fingerprint: 'f', at: 0 })
const ch = (name: string, value: string | null) => ({ upper: name.toUpperCase(), name, value })

describe('applying it to a direct start', () => {
  const source = { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\someone', HTTPS_PROXY: 'http://old', LANG: 'C' }

  it('the profile\'s names are applied; the app\'s own names win (CCC_, Claude Code\'s folder, the account\'s home and any other name the launch set or removed)', () => {
    const launch = { ...source, USERPROFILE: 'C:\\profiles\\acct', CLAUDE_MULTI_SESSION_ID: 'tab1', CCC_ASK_PROMPT: 'q', CLAUDE_CONFIG_DIR: 'C:\\profiles\\acct\\.claude' }
    delete (launch as Record<string, string>).LANG
    const r = reading([
      ch('HTTPS_PROXY', 'http://proxy'), ch('NEWVAR', SECRET), ch('UserProfile', 'C:\\elsewhere'), ch('HOME', 'C:\\h'), ch('CCC_AGENTS', 'x'),
      ch('CLAUDE_MULTI_SESSION_ID', 'other'), ch('Claude_Config_Dir', 'C:\\x'), ch('LANG', 'en'), ch('NoDefaultCurrentDirectoryInExePath', null),
    ])
    const out = withProfileDifference(launch, source, r)
    expect(out.HTTPS_PROXY).toBe('http://proxy')
    expect(out.NEWVAR).toBe(SECRET)
    // The account's home: the launch set it, so it is the app's, in one spelling.
    expect(out.USERPROFILE).toBe('C:\\profiles\\acct')
    expect(Object.keys(out).filter((k) => k.toUpperCase() === 'USERPROFILE')).toEqual(['USERPROFILE'])
    // Not Claude Code's home on Windows, and not set by the launch: the user's, as through PowerShell.
    expect(out.HOME).toBe('C:\\h')
    expect(out.CCC_AGENTS).toBeUndefined()
    expect(out.CCC_ASK_PROMPT).toBe('q')
    expect(out.CLAUDE_MULTI_SESSION_ID).toBe('tab1')
    expect(out.CLAUDE_CONFIG_DIR).toBe('C:\\profiles\\acct\\.claude')
    expect(Object.keys(out).filter((k) => k.toUpperCase() === 'CLAUDE_CONFIG_DIR')).toEqual(['CLAUDE_CONFIG_DIR'])
    expect(out.LANG).toBeUndefined() // the launch removed it: it stays removed
    expect(out.NoDefaultCurrentDirectoryInExePath).toBe('1')
  })

  it('a tab the app gave no home of its own: the profile\'s home applies as through PowerShell; Claude Code\'s folder added anew never does', () => {
    const out = withProfileDifference({ ...source }, source, reading([ch('USERPROFILE', 'C:\\elsewhere'), ch('CLAUDE_CONFIG_DIR', 'C:\\x')]))
    expect(out.USERPROFILE).toBe('C:\\elsewhere')
    expect(Object.keys(out).some((k) => k.toUpperCase() === 'CLAUDE_CONFIG_DIR')).toBe(false)
  })

  it('a removal by the profile removes the name, in any spelling', () => {
    const out = withProfileDifference({ ...source, https_proxy: 'x' }, { ...source, https_proxy: 'x' }, reading([ch('HTTPS_PROXY', null)]))
    expect(Object.keys(out).some((k) => k.toUpperCase() === 'HTTPS_PROXY')).toBe(false)
  })

  it('the names the caller leaves out are never taken from the profile, neither set nor removed, in any spelling; the rest applies', () => {
    const launch = { ...source, ACCOUNT_DIR: 'C:\\profiles\\acct', Signs_In: 'the-app' }
    const r = reading([ch('Sign_In_Key', SECRET), ch('SIGNS_IN', 'profile'), ch('ACCOUNT_DIR', null), ch('HTTPS_PROXY', 'http://proxy'), ch('NEWVAR', 'kept')])
    const out = withProfileDifference(launch, { ...launch }, r, ['SIGN_IN_KEY', 'SIGNS_IN', 'ACCOUNT_DIR'])
    expect(Object.keys(out).some((k) => k.toUpperCase() === 'SIGN_IN_KEY')).toBe(false)
    expect(out.Signs_In).toBe('the-app')
    expect(out.ACCOUNT_DIR).toBe('C:\\profiles\\acct')
    expect(out.HTTPS_PROXY).toBe('http://proxy')
    expect(out.NEWVAR).toBe('kept')
    // With none left out, the profile's values apply as through PowerShell.
    const all = withProfileDifference(launch, { ...launch }, r)
    expect(all.Sign_In_Key).toBe(SECRET)
    expect(all.SIGNS_IN).toBe('profile')
  })

  it('PATH: what the profile put in front and after goes around the start\'s own PATH; a PATH written anew is the profile\'s', () => {
    const launch = { ...source, Path: 'C:\\Users\\someone\\.local\\bin;C:\\Windows' }
    const around = withProfileDifference(launch, source, reading([ch('PATH', 'D:\\tools;C:\\Windows;E:\\after')]))
    expect(around.Path).toBe('D:\\tools;C:\\Users\\someone\\.local\\bin;C:\\Windows;E:\\after')
    // Only whole folders: C:\Windows inside C:\Windows2 is not the start's PATH.
    const whole = withProfileDifference(launch, source, reading([ch('PATH', 'C:\\Windows2;C:\\Windows')]))
    expect(whole.Path).toBe('C:\\Windows2;C:\\Users\\someone\\.local\\bin;C:\\Windows')
    const anew = withProfileDifference(launch, source, reading([ch('PATH', 'D:\\only')]))
    expect(anew.Path).toBe('D:\\only')
    expect(Object.keys(anew).filter((k) => k.toUpperCase() === 'PATH')).toEqual(['Path'])
  })

  it('PATH keeps the lookup rule after the profile: a relative or bare folder it added is dropped, and the current folder stays out of lookup', () => {
    const out = withProfileDifference({ ...source }, source, reading([ch('PATH', '.;bin;\\\\?\\C:\\x;"D:\\quoted";C:\\Windows'), ch('NoDefaultCurrentDirectoryInExePath', null)]))
    expect(out.Path).toBe('D:\\quoted;C:\\Windows')
    expect(out.NoDefaultCurrentDirectoryInExePath).toBe('1')
  })

  it('no reading (no profile file): the launch environment, the lookup rule applied, and neither argument changed', () => {
    const launch = { ...source }
    const before = JSON.stringify(launch)
    const out = withProfileDifference(launch, source, null)
    expect(out).toEqual({ ...source, NoDefaultCurrentDirectoryInExePath: '1' })
    expect(JSON.stringify(launch)).toBe(before)
  })
})

/** A fake world for the reading: four files, a capture that answers as set. */
function world(over: { files?: Record<string, ProfileFileLook>; capture?: () => Promise<ProfileCapture>; now?: () => number; documents?: () => string | null; env?: () => NodeJS.ProcessEnv } = {}) {
  const files = over.files ?? {}
  const look = vi.fn(async (f: string): Promise<ProfileFileLook> => files[f] ?? { kind: 'missing' })
  const capture = vi.fn(over.capture ?? (async (): Promise<ProfileCapture> => ({ ok: true, startedWith: { Path: 'C:\\Windows' }, after: parseProfileEnvironment(block({ Path: 'D:\\tools;C:\\Windows', SECRET_VAR: SECRET }), NONCE)! })))
  const log = vi.fn()
  _configureLoginEnvForTest({ env: over.env ?? (() => ({ SystemRoot: 'C:\\Windows' })), documents: over.documents ?? (() => 'C:\\Users\\someone\\Documents'), look, capture, log, ...(over.now ? { now: over.now } : {}) })
  return { files, look, capture, log }
}
const USER_PROFILE = 'C:\\Users\\someone\\Documents\\WindowsPowerShell\\Microsoft.PowerShell_profile.ps1'

/** Every line any sink got: the module's log, the app's logger, the console. */
function everyLogLine(...sinks: Array<{ mock: { calls: unknown[][] } }>): string {
  return sinks.flatMap((s) => s.mock.calls.map((c) => c.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))).join('\n')
}

describe('when the profile is read', () => {
  let consoleSpies: Array<ReturnType<typeof vi.spyOn>>
  beforeEach(() => { consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {})) })
  afterEach(() => { for (const s of consoleSpies) s.mockRestore(); _configureLoginEnvForTest(null) })

  it('before any reading a start goes through PowerShell and says so; nothing set up (not Windows): the same, and nothing runs', async () => {
    _configureLoginEnvForTest(null)
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
    const w = world({ files: { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } } })
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    _configureLoginEnvForTest({ platform: 'linux', capture: w.capture })
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
  })

  it('no profile file: nothing is run, and a start applies nothing', async () => {
    const w = world()
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.look).toHaveBeenCalledTimes(4)
    expect(w.capture).not.toHaveBeenCalled()
    expect(profileForLaunch()).toEqual({ ok: true, reading: null })
    await _profileReadSettledForTest()
    expect(w.capture).not.toHaveBeenCalled()
  })

  it('no Documents folder (Electron gives none when it is not there; or not a full path): the system\'s two files are looked at and the profile is read anyway', async () => {
    for (const given of [null, 'Documents']) {
      const w = world({ documents: () => given })
      profileForLaunch()
      await _profileReadSettledForTest()
      expect(w.look.mock.calls.map((c) => c[0]), String(given)).toEqual(['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\profile.ps1', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Microsoft.PowerShell_profile.ps1'])
      expect(w.capture, String(given)).toHaveBeenCalledTimes(1)
      const got = profileForLaunch()
      expect(got.ok && got.reading?.changes.length, String(given)).toBe(2)
      expect(w.log, String(given)).toHaveBeenCalledWith('[login-env] the PowerShell profile changes 2 variables')
      await _profileReadSettledForTest()
      _configureLoginEnvForTest(null)
    }
  })

  it('Windows PowerShell\'s own folder not known: every start goes through PowerShell with the reason, said once, and nothing is run', async () => {
    const w = world({ env: () => ({}) })
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(profileForLaunch()).toEqual({ ok: false, why: POWERSHELL_PATH_UNKNOWN })
    await _profileReadSettledForTest()
    expect(profileForLaunch()).toEqual({ ok: false, why: POWERSHELL_PATH_UNKNOWN })
    await _profileReadSettledForTest()
    expect(w.capture).not.toHaveBeenCalled()
    expect(w.log.mock.calls).toEqual([[`[login-env] ${POWERSHELL_PATH_UNKNOWN}; a Claude Code tab starts through PowerShell until it is`]])
  })

  it('a file there: one read; the next start uses it; the log carries the count, never a name or a value', async () => {
    const w = world({ files: { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } } })
    profileForLaunch()
    await _profileReadSettledForTest()
    const got = profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(got.ok && got.reading?.changes.map((c) => c.upper)).toEqual(['PATH', 'SECRET_VAR'])
    expect(w.log).toHaveBeenCalledWith('[login-env] the PowerShell profile changes 2 variables')
    const lines = everyLogLine(w.log, logInfo, ...consoleSpies)
    expect(lines).not.toContain(SECRET)
    expect(lines).not.toContain('SECRET_VAR')
    expect(lines).not.toContain('D:\\tools')
  })

  it('a file whose date or size changed: read again; the same files, not before ten minutes', async () => {
    let now = 1_000
    const w = world({ files: { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } }, now: () => now })
    profileForLaunch()
    await _profileReadSettledForTest()
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    w.files[USER_PROFILE] = { kind: 'file', size: 11, mtimeMs: 1 }
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(2)
    w.files[USER_PROFILE] = { kind: 'file', size: 11, mtimeMs: 2 }
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(3)
    now += PROFILE_READING_MAX_AGE_MS - 1
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(3)
    now += 2
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(4)
  })

  it('a reading that failed: starts go through PowerShell with the reason, logged once per try, and the next try waits a minute', async () => {
    let now = 0
    const w = world({ files: { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } }, now: () => now, capture: async () => ({ ok: false, why: PROFILE_READ_TIMED_OUT }) })
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_READ_TIMED_OUT })
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(w.log).toHaveBeenCalledWith(`[login-env] ${PROFILE_READ_TIMED_OUT}; a Claude Code tab starts through PowerShell until it is`)
    now += PROFILE_RETRY_AFTER_FAILURE_MS
    profileForLaunch()
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(2)
  })

  it('one reading at a time: starts while one runs share it', async () => {
    let release!: (c: ProfileCapture) => void
    const w = world({ files: { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } }, capture: () => new Promise<ProfileCapture>((r) => { release = r }) })
    profileForLaunch()
    await vi.waitFor(() => expect(w.capture).toHaveBeenCalledTimes(1))
    profileForLaunch()
    profileForLaunch()
    release({ ok: false, why: PROFILE_READ_FAILED })
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
  })

  // Review round 1 (MINOR 1): a tab restored at the app's start asks within a
  // second or two of it, while the first reading still runs. The wait is a
  // caller's (the PTY handler holds a local Claude Code launch as it does for
  // the look for Claude Code): without it that start has no reading and goes
  // through PowerShell for the tab's whole life.
  describe('the first reading, waited for', () => {
    const OK_CAPTURE = async (): Promise<ProfileCapture> => ({ ok: true, startedWith: { Path: 'C:\\Windows' }, after: parseProfileEnvironment(block({ Path: 'D:\\tools;C:\\Windows' }), NONCE)! })
    const FILE = { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } } as Record<string, ProfileFileLook>
    /** The microtasks a settled promise needs to be seen by a waiting one. */
    const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve() }

    it('under way: pending, and a wait ends with the reading, after which a start has it', async () => {
      let release!: (c: ProfileCapture) => void
      const w = world({ files: FILE, capture: () => new Promise<ProfileCapture>((r) => { release = r }) })
      expect(profileReadPending()).toBe(false)
      expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
      await vi.waitFor(() => expect(w.capture).toHaveBeenCalledTimes(1))
      expect(profileReadPending()).toBe(true)
      let ended = false
      const waited = awaitProfileRead().then(() => { ended = true })
      await flush()
      expect(ended).toBe(false)
      release(await OK_CAPTURE())
      await waited
      expect(profileReadPending()).toBe(false)
      expect(profileForLaunch()).toMatchObject({ ok: true })
      expect(w.capture).toHaveBeenCalledTimes(1)
    })

    it('a reading that fails ends the wait too, and the start goes through PowerShell with the reason', async () => {
      let release!: (c: ProfileCapture) => void
      world({ files: FILE, capture: () => new Promise<ProfileCapture>((r) => { release = r }) })
      profileForLaunch()
      await vi.waitFor(() => expect(release).toBeDefined())
      const waited = awaitProfileRead()
      release({ ok: false, why: PROFILE_READ_TIMED_OUT })
      await waited
      expect(profileReadPending()).toBe(false)
      expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_READ_TIMED_OUT })
    })

    it('bounded: a reading that does not end lets the wait go, and that start goes through PowerShell', async () => {
      const w = world({ files: FILE, capture: () => new Promise<ProfileCapture>(() => {}) })
      profileForLaunch()
      await vi.waitFor(() => expect(w.capture).toHaveBeenCalledTimes(1))
      const began = Date.now()
      await awaitProfileRead(40)
      expect(Date.now() - began).toBeGreaterThanOrEqual(30)
      expect(profileReadPending()).toBe(true)
      expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
      // The default bound is the reading's own, and the look before it.
      expect(PROFILE_FIRST_READ_WAIT_MS).toBe(PROFILE_READ_TIMEOUT_MS + 2_000)
    })

    it('nothing to wait for: no reading begun, none needed (no profile file), a reading in hand, a failure, not Windows, switched off', async () => {
      const ends = async (): Promise<boolean> => { let done = false; void awaitProfileRead(5_000).then(() => { done = true }); await flush(); return done }
      // Nothing set up, nothing begun.
      _configureLoginEnvForTest(null)
      expect(profileReadPending()).toBe(false)
      expect(await ends()).toBe(true)
      // No profile file: the look ends it, nothing is run.
      let w = world()
      profileForLaunch()
      await _profileReadSettledForTest()
      expect(w.capture).not.toHaveBeenCalled()
      expect(profileReadPending()).toBe(false)
      expect(await ends()).toBe(true)
      // A reading in hand, and a background one running over it: a start uses the one in hand.
      let release!: (c: ProfileCapture) => void
      let again = false
      w = world({ files: FILE, capture: () => (again ? new Promise<ProfileCapture>((r) => { release = r }) : OK_CAPTURE()) })
      profileForLaunch()
      await _profileReadSettledForTest()
      again = true
      w.files[USER_PROFILE] = { kind: 'file', size: 11, mtimeMs: 1 }
      expect(profileForLaunch()).toMatchObject({ ok: true })
      await vi.waitFor(() => expect(release).toBeDefined())
      expect(profileReadPending()).toBe(false)
      expect(await ends()).toBe(true)
      release(await OK_CAPTURE())
      await _profileReadSettledForTest()
      // A failure.
      w = world({ files: FILE, capture: async () => ({ ok: false, why: PROFILE_READ_FAILED }) })
      profileForLaunch()
      await _profileReadSettledForTest()
      expect(profileReadPending()).toBe(false)
      expect(await ends()).toBe(true)
      // Not Windows, and switched off: nothing runs, so nothing is waited for.
      _configureLoginEnvForTest({ platform: 'linux', look: async () => ({ kind: 'file', size: 1, mtimeMs: 1 }) })
      profileForLaunch()
      expect(profileReadPending()).toBe(false)
      _configureLoginEnvForTest({ allowed: () => false, look: async () => ({ kind: 'file', size: 1, mtimeMs: 1 }) })
      profileForLaunch()
      expect(profileReadPending()).toBe(false)
      expect(await ends()).toBe(true)
    })
  })

  it('the test seam sets a reading, no profile, or a failure for a start', () => {
    _configureLoginEnvForTest({ allowed: () => false })
    _setProfileReadingForTest(reading([]))
    expect(profileForLaunch()).toMatchObject({ ok: true })
    _setProfileReadingForTest(null)
    expect(profileForLaunch()).toEqual({ ok: true, reading: null })
    _setProfileReadingForTest({ failed: PROFILE_READ_FAILED })
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_READ_FAILED })
  })
})

describe('the read at the app\'s start: only where a start of the Claude Code found would use it (beta.36 lane SNAPD1)', () => {
  const FILE = { [USER_PROFILE]: { kind: 'file', size: 10, mtimeMs: 1 } } as Record<string, ProfileFileLook>
  const NPM = 'C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd'
  const NATIVE = 'C:\\Users\\someone\\.local\\bin\\claude.exe'
  /** What main hands the start-up read (index.ts): the launch's own rule, for the Claude Code found. */
  const wantedFor = (claudeBin: string | null, startInPowerShell = false) => () => profileReadWantedAtStart({ claudeBin, startInPowerShell })
  afterEach(() => { _configureLoginEnvForTest(null) })

  it('an npm claude.cmd found at start: no PowerShell runs for the profile, the log says why, and the first start that asks reads it', async () => {
    const w = world({ files: FILE })
    _beginStartUpReadForTest(wantedFor(NPM))
    await _profileReadSettledForTest()
    expect(w.capture).not.toHaveBeenCalled()
    expect(w.look).not.toHaveBeenCalled()
    expect(w.log.mock.calls).toEqual([[PROFILE_NOT_READ_AT_START]])
    // Nothing is under way, so a restored tab is not held for a reading that will not come.
    expect(profileReadPending()).toBe(false)
    // A later consumer (a native claude.exe installed since, the switch turned off) still gets it: this start goes through PowerShell, the next has the reading.
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(profileForLaunch()).toMatchObject({ ok: true })
    expect(w.capture).toHaveBeenCalledTimes(1)
  })

  it('a native claude.exe found at start: the profile is read at start, as before', async () => {
    const w = world({ files: FILE })
    _beginStartUpReadForTest(wantedFor(NATIVE))
    await _profileReadSettledForTest()
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(w.log).toHaveBeenCalledWith('[login-env] the PowerShell profile changes 2 variables')
    expect(w.log).not.toHaveBeenCalledWith(PROFILE_NOT_READ_AT_START)
    expect(profileForLaunch()).toMatchObject({ ok: true })
    expect(w.capture).toHaveBeenCalledTimes(1)
  })

  it('no gate (nothing handed), Claude Code not found, a rule that cannot answer: read at start, as before', async () => {
    for (const wanted of [undefined, wantedFor(null), () => { throw new Error('the lookup broke') }, () => Promise.reject(new Error('the lookup broke'))]) {
      const w = world({ files: FILE })
      _beginStartUpReadForTest(wanted)
      await _profileReadSettledForTest()
      expect(w.capture, String(wanted)).toHaveBeenCalledTimes(1)
      _configureLoginEnvForTest(null)
    }
  })

  it('the switch Start in PowerShell on, or a Claude Code not named by its full path: no start would use the reading, so none is made at start', async () => {
    for (const [bin, onSwitch] of [[NATIVE, true], ['claude.exe', false], [NPM, true]] as const) {
      const w = world({ files: FILE })
      _beginStartUpReadForTest(wantedFor(bin, onSwitch))
      await _profileReadSettledForTest()
      expect(w.capture, `${bin} ${onSwitch}`).not.toHaveBeenCalled()
      _configureLoginEnvForTest(null)
    }
  })

  it('the rule is asked once the start\'s look for Claude Code is over: the read counts as under way meanwhile (a restored tab waits for it), and a start asking meanwhile gets it even when the rule says no', async () => {
    let decide!: (wanted: boolean) => void
    const w = world({ files: FILE })
    _beginStartUpReadForTest(() => new Promise<boolean>((r) => { decide = r }))
    expect(profileReadPending()).toBe(true)
    let ended = false
    const waited = awaitProfileRead().then(() => { ended = true })
    await Promise.resolve()
    expect(ended).toBe(false)
    expect(w.capture).not.toHaveBeenCalled()
    expect(profileForLaunch()).toEqual({ ok: false, why: PROFILE_NOT_READ_YET })
    decide(false)
    await waited
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(w.log).not.toHaveBeenCalledWith(PROFILE_NOT_READ_AT_START)
    expect(profileReadPending()).toBe(false)
    expect(profileForLaunch()).toMatchObject({ ok: true })
  })

  it('a rule that says yes while a restored tab waits: the wait ends with the reading', async () => {
    let decide!: (wanted: boolean) => void
    const w = world({ files: FILE })
    _beginStartUpReadForTest(() => new Promise<boolean>((r) => { decide = r }))
    const waited = awaitProfileRead()
    decide(true)
    await waited
    expect(w.capture).toHaveBeenCalledTimes(1)
    expect(profileForLaunch()).toMatchObject({ ok: true })
  })

  it('off Windows, or with Claude Code switched off: nothing runs, the rule is not even asked', async () => {
    const wanted = vi.fn(() => true)
    for (const over of [{ platform: 'linux' as const }, { allowed: () => false }]) {
      const w = world({ files: FILE })
      _configureLoginEnvForTest({ ...over, look: w.look, capture: w.capture, log: w.log })
      _beginStartUpReadForTest(wanted)
      await _profileReadSettledForTest()
      expect(w.capture).not.toHaveBeenCalled()
      _configureLoginEnvForTest(null)
    }
    expect(wanted).not.toHaveBeenCalled()
  })
})

/** A PowerShell that never answers, as spawn returns it. */
function silentChild(pid = 4321) {
  const child = new EventEmitter() as EventEmitter & { pid: number; exitCode: number | null; signalCode: string | null; stdout: EventEmitter & { destroy: () => void }; kill: () => void }
  child.pid = pid
  child.exitCode = null
  child.signalCode = null
  child.stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  child.kill = vi.fn()
  return child
}

describe('running Windows PowerShell for it', () => {
  beforeEach(() => { spawnMock.mockReset(); execFileMock.mockReset(); vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('starts the system PowerShell by its full path, with the profile, -NonInteractive, no shell, hidden, the lookup rule applied', async () => {
    const child = silentChild()
    spawnMock.mockReturnValue(child)
    const p = captureProfileEnvironment({ SystemRoot: 'C:\\Windows', Path: 'C:\\Windows;rel' }, 10_000, NONCE)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    const [file, args, opts] = spawnMock.mock.calls[0]
    expect(file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(args).toEqual(['-NoLogo', '-NonInteractive', '-Command', profileCaptureCommand(NONCE)])
    expect(args).not.toContain('-NoProfile')
    expect(opts).toMatchObject({ windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    expect(opts.shell).toBeUndefined()
    expect(opts.env.Path).toBe('C:\\Windows')
    expect(opts.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    child.stdout.emit('data', Buffer.from(`banner ${block({ Path: 'C:\\Windows', X: '1' })} trailer`))
    child.emit('close', 0)
    const got = await p
    expect(got.ok && [...got.after.keys()]).toEqual(['PATH', 'X'])
    expect(got.ok && got.startedWith.Path).toBe('C:\\Windows')
  })

  it('no answer in ten seconds: timed out, and PowerShell with what its profile started is stopped by taskkill /T', async () => {
    const child = silentChild(777)
    spawnMock.mockReturnValue(child)
    const p = captureProfileEnvironment({ SystemRoot: 'C:\\Windows' }, 10_000, NONCE)
    await vi.advanceTimersByTimeAsync(9_999)
    expect(execFileMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await p).toEqual({ ok: false, why: PROFILE_READ_TIMED_OUT })
    expect(execFileMock).toHaveBeenCalledTimes(1)
    expect(execFileMock.mock.calls[0][0]).toBe('C:\\Windows\\System32\\taskkill.exe')
    expect(execFileMock.mock.calls[0][1]).toEqual(['/PID', '777', '/T', '/F'])
    // Output after the timeout changes nothing.
    child.stdout.emit('data', Buffer.from(block({ X: '1' })))
    child.emit('close', 0)
  })

  it('an exit with no block, a start that failed, and a system folder that is not plain: failed, never a throw', async () => {
    const child = silentChild()
    spawnMock.mockReturnValue(child)
    const p = captureProfileEnvironment({ SystemRoot: 'C:\\Windows' }, 10_000, NONCE)
    child.stdout.emit('data', Buffer.from('the profile called exit'))
    child.emit('exit', 0)
    await vi.advanceTimersByTimeAsync(300)
    expect(await p).toEqual({ ok: false, why: PROFILE_READ_FAILED })
    spawnMock.mockImplementation(() => { throw new Error('ENOENT') })
    expect(await captureProfileEnvironment({ SystemRoot: 'C:\\Windows' }, 10_000, NONCE)).toEqual({ ok: false, why: PROFILE_READ_FAILED })
    spawnMock.mockReset()
    expect(await captureProfileEnvironment({ SystemRoot: '\\\\server\\share' }, 10_000, NONCE)).toEqual({ ok: false, why: PROFILE_READ_FAILED })
    expect(spawnMock).not.toHaveBeenCalled()
  })
})
