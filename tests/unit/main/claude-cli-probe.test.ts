/**
 * Phase 7 item B — the main-side "is the Claude CLI installed?" probe.
 *
 * The gate first-run setup hard-stops on. Three things must hold or the stop is
 * either useless, a brick, or a denial of service:
 *  - it must probe the way the setup PTY LAUNCHES (a POSIX login shell, so a
 *    Homebrew/nvm install is seen), otherwise it reports "missing" for a CLI
 *    that works fine;
 *  - it must fail CLOSED, so a probe that throws blocks rather than waves
 *    through;
 *  - it must NOT BLOCK THE MAIN PROCESS (adversarial review, 2026-09-01 — DoS).
 *    The original used `execFileSync`: up to three sequential 8s probes, each
 *    freezing every IPC handler, every PTY pump and the window itself. The
 *    channel that reaches it (`setup:probeCli`) is ungated, so any renderer
 *    could hang the app on demand, and a slow login shell hung it by accident.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

/** One recorded spawn, with its completion under the test's control. */
interface Call { bin: string; args: string[]; done: (err: unknown, stdout: string) => void }

const exec = vi.hoisted(() => ({ calls: [] as Array<{ bin: string; args: string[]; done: (err: unknown, stdout: string) => void }>, kills: [] as string[] }))
const platform = vi.hoisted(() => ({ value: 'win32' as NodeJS.Platform }))

/** The interactive question (spawn, a session of its own): what it prints, or
 *  nothing; it ends at once. */
const rc = vi.hoisted(() => ({ calls: [] as Array<{ bin: string; args: string[] }>, answer: '' }))

// No *Sync call: if the module reaches for one this mock does not provide it
// and the import fails loudly, which is the point.
vi.mock('child_process', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    execFile: (bin: string, args: string[], _opts: unknown, cb: (err: unknown, stdout: string) => void) => {
      exec.calls.push({ bin, args, done: cb })
      return { unref() {}, kill: (signal: string) => { exec.kills.push(signal); return true } }
    },
    spawn: (bin: string, args: string[]) => {
      rc.calls.push({ bin, args })
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
      const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: () => true })
      queueMicrotask(() => { if (rc.answer) stdout.emit('data', rc.answer); child.emit('exit'); child.emit('close') })
      return child
    },
  }
})
vi.mock('os', () => ({ platform: () => platform.value }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
// Windows: the in-process PATH walk (windows-programs.ts), answered by the test.
const walk = vi.hoisted(() => ({ calls: [] as unknown[][], answer: null as string | null }))
// Windows: the question put to Windows PowerShell with the user's profile
// (windows-programs.ts findWithPowerShellProfile, its own suite), answered by
// the test: `answer` (a path, or null for "named none"), or `fail` for no
// answer to go by; `hold` keeps it running until the test settles it (with
// the answer set at that moment).
const profile = vi.hoisted(() => ({
  calls: [] as unknown[][],
  answer: null as string | null,
  fail: false,
  hold: false,
  release: [] as Array<() => void>,
}))
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  type Lookup = import('../../../src/main/windows-programs').PowerShellProfileLookup
  const outcome = (): Lookup => (profile.fail ? { outcome: 'failed' } : profile.answer ? { outcome: 'found', path: profile.answer } : { outcome: 'none' })
  return {
    ...(await importOriginal<typeof import('../../../src/main/windows-programs')>()),
    findOnWindowsPathAsync: async (...a: unknown[]) => { walk.calls.push(a); return walk.answer },
    findWithPowerShellProfile: (...a: unknown[]) => {
      profile.calls.push(a)
      if (!profile.hold) return Promise.resolve(outcome())
      return new Promise<Lookup>((resolve) => { profile.release.push(() => resolve(outcome())) })
    },
  }
})

const {
  probeClaudeCli, _resetClaudeCliProbeForTest, findClaudeOnWindowsAsync, recentClaudeOnWindows, _resetClaudeWindowsLookupForTest, CLAUDE_LOOKUP_REUSE_MS,
  CLAUDE_WINDOWS_NAMES, CLAUDE_PROFILE_PROBE, setClaudeProfileLookupAllowed, keptClaudeFromPowerShellProfile, startClaudeProfileLookup, claudeFromPowerShellProfile,
  claudeFromPowerShellProfileForLaunch, PROFILE_RETRY_AFTER_FAILURE_MS, claudeFoundByLastProbe,
} = await import('../../../src/main/claude-cli-probe')
const { noteWindowsPathRefresh } = await import('../../../src/main/windows-programs')
const { declareInstallFolder, programToRun, _resetInstallFoldersForTest } = await import('../../../src/main/assistant-install-folder')

const calls = (): Call[] => exec.calls as Call[]

/** Settle the Nth outstanding spawn the way a real one would. */
function answer(index: number, stdout: string | null): void {
  const call = calls()[index]
  expect(call, `no spawn #${index} was made`).toBeDefined()
  if (stdout === null) call.done(Object.assign(new Error('exit 1'), { code: 1 }), '')
  else call.done(null, stdout)
}

/** What a sh-family login shell prints for the probe's question: the program
 *  `command -v` found and its PATH, between the markers. */
const marked = (found: string, pathValue = ''): string => `__CCC_LOGIN_PATH_BEGIN__${found}__CCC_LOGIN_PATH_NEXT__${pathValue}__CCC_LOGIN_PATH_END__`
/** The login shell's answer to the Nth spawn: it found `found`. */
const shellSays = (index: number, found: string): void => answer(index, marked(found))

/** Let the awaited microtasks between two sequential probes run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

// SHELL is set per case below and put back after, so nothing leaks into the next file's process state.
const savedShell = process.env.SHELL
beforeEach(() => {
  exec.calls.length = 0
  exec.kills.length = 0
  walk.calls.length = 0
  walk.answer = null
  profile.calls.length = 0
  profile.answer = null
  profile.fail = false
  profile.hold = false
  profile.release.length = 0
  rc.calls.length = 0
  rc.answer = ''
  _resetClaudeCliProbeForTest()
  _resetClaudeWindowsLookupForTest()
})
afterEach(() => {
  if (savedShell === undefined) delete process.env.SHELL
  else process.env.SHELL = savedShell
})

describe('probeClaudeCli on Windows: the probe finds Claude Code only in PATH\'s folders', () => {
  beforeEach(() => { platform.value = 'win32' })

  it('reports the full path the in-process PATH walk finds, starting no process', async () => {
    walk.answer = 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd'
    const p = probeClaudeCli()
    await settle()
    expect(calls(), 'no process (no `where`) is started').toHaveLength(0)
    const result = await p
    expect(rc.calls, 'no login shell is asked on Windows').toEqual([])
    expect(result.installed).toBe(true)
    expect(result.path).toBe('C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd')
    // claude.exe in any folder first, then claude.cmd, then claude.bat
    expect(walk.calls).toHaveLength(1)
    expect(walk.calls[0][0]).toEqual(['claude.exe', 'claude.cmd', 'claude.bat'])
    expect(walk.calls[0][3]).toBe('name')
  })

  it('nothing in PATH\'s folders -> NOT installed, never a bare name, and no process', async () => {
    const p = probeClaudeCli()
    await settle()
    expect(calls()).toHaveLength(0)
    const result = await p
    expect(result.installed).toBe(false)
    expect(result.path).toBeUndefined()
  })
})

describe('a found Claude Code is reused for the same PATH, briefly', () => {
  const env = { PATH: 'C:\\Tools;C:\\Npm' }

  it('the same PATH within the reuse window: the answer, read with no walk', async () => {
    walk.answer = 'C:\\Tools\\claude.exe'
    expect(await findClaudeOnWindowsAsync(env, undefined, () => 1_000)).toBe('C:\\Tools\\claude.exe')
    walk.calls.length = 0
    expect(recentClaudeOnWindows({ Path: 'C:\\Tools;C:\\Npm' }, () => 1_000 + CLAUDE_LOOKUP_REUSE_MS - 1)).toBe('C:\\Tools\\claude.exe')
    expect(walk.calls).toEqual([])
  })

  it('another PATH, the window passed, or a clock gone backwards: no answer', async () => {
    walk.answer = 'C:\\Tools\\claude.exe'
    await findClaudeOnWindowsAsync(env, undefined, () => 1_000)
    expect(recentClaudeOnWindows({ PATH: 'C:\\Npm;C:\\Tools' }, () => 1_000)).toBeNull()
    expect(recentClaudeOnWindows(env, () => 1_000 + CLAUDE_LOOKUP_REUSE_MS)).toBeNull()
    expect(recentClaudeOnWindows(env, () => 999)).toBeNull()
  })

  it('answers are kept per PATH value: a profile run\'s PATH, which adds its own folder, keeps its own', async () => {
    const profile = { PATH: 'C:\\Tools;C:\\Npm;C:\\profiles\\p1\\.local\\bin' }
    walk.answer = 'C:\\Tools\\claude.exe'
    await findClaudeOnWindowsAsync(env, undefined, () => 1_000)
    walk.answer = 'C:\\profiles\\p1\\.local\\bin\\claude.exe'
    await findClaudeOnWindowsAsync(profile, undefined, () => 1_000)
    expect(recentClaudeOnWindows(env, () => 2_000)).toBe('C:\\Tools\\claude.exe')
    expect(recentClaudeOnWindows(profile, () => 2_000)).toBe('C:\\profiles\\p1\\.local\\bin\\claude.exe')
  })

  it('not found is never reused, and a later miss forgets an earlier find', async () => {
    walk.answer = null
    expect(await findClaudeOnWindowsAsync(env, undefined, () => 1_000)).toBeNull()
    expect(recentClaudeOnWindows(env, () => 1_000)).toBeNull()
    walk.answer = 'C:\\Tools\\claude.exe'
    await findClaudeOnWindowsAsync(env, undefined, () => 2_000)
    walk.answer = null
    await findClaudeOnWindowsAsync(env, undefined, () => 3_000)
    expect(recentClaudeOnWindows(env, () => 3_000)).toBeNull()
  })
})

// 2.1.1-beta.3 (F26): Claude Code on PATH only through the user's PowerShell
// profile (fnm plus an npm-installed claude.cmd). beta.2 walked only the
// app's own PATH, so every check said "not found" and every start refused.
describe('Windows: Claude Code that only the PowerShell profile puts on PATH', () => {
  const FNM = 'C:\\Users\\me\\AppData\\Local\\fnm_multishells\\1234_1700000000\\claude.cmd'
  const FNM2 = 'C:\\Users\\me\\AppData\\Local\\fnm_multishells\\5678_1700000999\\claude.cmd'
  const env = { PATH: 'C:\\Windows\\System32;C:\\Tools' }
  const exists = (present: boolean) => async (): Promise<boolean> => present
  /** Settle the oldest question still held, with the answer set now. */
  const releaseOne = (): void => { const r = profile.release.shift(); expect(r, 'no question is held').toBeDefined(); r!() }
  beforeEach(() => {
    platform.value = 'win32'
    setClaudeProfileLookupAllowed(() => true)
  })
  afterEach(() => { vi.useRealTimers() })

  // Mutation to prove this can fail: drop the profile fallback from
  // findClaudeOnWindowsWithSource (beta.2's behaviour).
  it('the walk finds none and the profile finds it: the setup probe reports it installed, by its full path', async () => {
    profile.answer = FNM
    const result = await probeClaudeCli()
    expect(result).toEqual({ installed: true, path: FNM, probe: CLAUDE_PROFILE_PROBE })
    expect(walk.calls).toHaveLength(1)
    expect(profile.calls).toHaveLength(1)
    expect(profile.calls[0][0]).toEqual(CLAUDE_WINDOWS_NAMES)
    expect(calls(), 'no process of this module (the question is windows-programs.ts\'s)').toHaveLength(0)
  })

  it('the walk finds it: the profile is never asked', async () => {
    walk.answer = 'C:\\Tools\\claude.exe'
    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: 'C:\\Tools\\claude.exe' })
    expect(await findClaudeOnWindowsAsync(env)).toBe('C:\\Tools\\claude.exe')
    expect(profile.calls).toEqual([])
  })

  // Mutation to prove this can fail: forget a miss (keep only found answers).
  it('a miss in the profile too is kept for the run: the CLI check, a start and a background run do not ask again', async () => {
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    expect(profile.calls).toHaveLength(1)
    expect(keptClaudeFromPowerShellProfile()).toBeNull()
    for (let i = 0; i < 5; i++) expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    startClaudeProfileLookup()
    expect(claudeFromPowerShellProfileForLaunch()).toBeNull()
    expect(await claudeFromPowerShellProfile()).toBeNull()
    expect(profile.calls).toHaveLength(1)
  })

  // Mutation to prove this can fail: ignore windowsPathRefreshCount.
  it('it is asked again only after a check the user asked for, which brings PATH up to date first', async () => {
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    expect(profile.calls).toHaveLength(1)
    noteWindowsPathRefresh()
    expect(keptClaudeFromPowerShellProfile()).toBeUndefined()
    profile.answer = FNM
    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: FNM })
    expect(profile.calls).toHaveLength(2)
    // and that answer is kept in turn
    expect(await findClaudeOnWindowsAsync(env, exists(true))).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
  })

  // Mutation to prove this can fail: drop the in-flight join.
  it('one question at a time: overlapping checks and starts share it', async () => {
    profile.hold = true
    profile.answer = FNM
    const checks = Array.from({ length: 5 }, () => findClaudeOnWindowsAsync(env))
    for (let i = 0; i < 3; i++) startClaudeProfileLookup()
    await settle()
    expect(profile.calls).toHaveLength(1)
    for (const r of profile.release) r()
    expect(await Promise.all(checks)).toEqual(Array(5).fill(FNM))
    expect(profile.calls).toHaveLength(1)
  })

  // Second trigger. Mutation to prove this can fail: join the question
  // running whatever the count of checks.
  it('a check the user asks for while a question started before it is still running waits for it, then asks once more, and keeps that answer', async () => {
    profile.hold = true
    profile.answer = null
    const boot = findClaudeOnWindowsAsync(env)
    await settle()
    expect(profile.calls).toHaveLength(1)
    // The user edits the profile, then presses Check again: PATH is brought up to date first.
    noteWindowsPathRefresh()
    const check = findClaudeOnWindowsAsync(env)
    const overlapping = findClaudeOnWindowsAsync(env)
    startClaudeProfileLookup()
    await settle()
    expect(profile.calls, 'still one question at a time').toHaveLength(1)
    releaseOne()
    expect(await boot).toBeNull()
    await settle()
    expect(profile.calls, 'asked once more, for the check').toHaveLength(2)
    profile.answer = FNM
    releaseOne()
    expect(await check).toBe(FNM)
    expect(await overlapping).toBe(FNM)
    expect(keptClaudeFromPowerShellProfile()).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
  })

  // First trigger. Mutation to prove this can fail: read only the current
  // answer on the start path.
  it('a check about another provider makes the kept answer stale, not wrong: a start still names it, and one new question runs in the background', async () => {
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env, undefined, () => 1_000)).toBe(FNM)
    expect(profile.calls).toHaveLength(1)
    // Another provider's Check again (or its setup page) brings PATH up to date: the count moves.
    noteWindowsPathRefresh()
    profile.hold = true
    expect(recentClaudeOnWindows(env, () => 1_000)).toBe(FNM)
    expect(claudeFromPowerShellProfileForLaunch()).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
    expect(recentClaudeOnWindows(env, () => 1_000)).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
    profile.answer = FNM2
    releaseOne()
    await settle()
    expect(recentClaudeOnWindows(env, () => 1_000)).toBe(FNM2)
    expect(keptClaudeFromPowerShellProfile()).toBe(FNM2)
    expect(profile.calls).toHaveLength(2)
  })

  it('a kept path is used while it is still a file, and asked again once it is gone', async () => {
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env)).toBe(FNM)
    expect(await findClaudeOnWindowsAsync(env, exists(true))).toBe(FNM)
    expect(profile.calls).toHaveLength(1)
    profile.answer = null
    expect(await findClaudeOnWindowsAsync(env, exists(false))).toBeNull()
    expect(profile.calls).toHaveLength(2)
    expect(keptClaudeFromPowerShellProfile()).toBeNull()
  })

  it('a recent answer is the profile\'s only after a recent walk of the same PATH found none: another PATH is walked first', async () => {
    profile.answer = FNM
    await findClaudeOnWindowsAsync(env, undefined, () => 1_000)
    expect(recentClaudeOnWindows(env, () => 1_000)).toBe(FNM)
    expect(recentClaudeOnWindows({ PATH: 'C:\\profiles\\p1\\.local\\bin;C:\\Tools' }, () => 1_000)).toBeNull()
    expect(recentClaudeOnWindows(env, () => 1_000 + CLAUDE_LOOKUP_REUSE_MS)).toBeNull()
  })

  // Mutation to prove this can fail: keep a question with no answer for the
  // run, like a miss.
  it('a question with no answer to go by (timed out at sign-in, say) is not kept like a miss: asked once more after a few minutes, never on every 30 s check', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    profile.fail = true
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    expect(profile.calls).toHaveLength(1)
    expect(keptClaudeFromPowerShellProfile()).toBeNull()
    vi.setSystemTime(1_000_000 + PROFILE_RETRY_AFTER_FAILURE_MS - 1)
    for (let i = 0; i < 3; i++) expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    startClaudeProfileLookup()
    expect(claudeFromPowerShellProfileForLaunch()).toBeNull()
    expect(profile.calls, 'not within the floor').toHaveLength(1)
    vi.setSystemTime(1_000_000 + PROFILE_RETRY_AFTER_FAILURE_MS)
    profile.fail = false
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env)).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
    expect(PROFILE_RETRY_AFTER_FAILURE_MS).toBeGreaterThanOrEqual(2 * 60_000)
  })

  it('a second question with no answer for the same count is kept like a miss, until a check the user asks for', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000_000)
    profile.fail = true
    await findClaudeOnWindowsAsync(env)
    vi.setSystemTime(1_000_000 + PROFILE_RETRY_AFTER_FAILURE_MS)
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    expect(profile.calls).toHaveLength(2)
    vi.setSystemTime(1_000_000 + 20 * PROFILE_RETRY_AFTER_FAILURE_MS)
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    startClaudeProfileLookup()
    expect(profile.calls).toHaveLength(2)
    noteWindowsPathRefresh()
    profile.fail = false
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env)).toBe(FNM)
    expect(profile.calls).toHaveLength(3)
  })

  it('a question with no answer after one that named a path keeps that path: a start is not refused for it', async () => {
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env, exists(true))).toBe(FNM)
    noteWindowsPathRefresh()
    profile.fail = true
    expect(await findClaudeOnWindowsAsync(env, exists(true))).toBe(FNM)
    expect(profile.calls).toHaveLength(2)
    expect(keptClaudeFromPowerShellProfile()).toBe(FNM)
    expect(claudeFromPowerShellProfileForLaunch()).toBe(FNM)
  })

  // Mutation to prove this can fail: drop profileLookupMayRun from
  // claudeFromPowerShellProfile.
  it('never while Claude Code is switched off, nor before main has set its rule; nothing is kept then', async () => {
    _resetClaudeWindowsLookupForTest()
    profile.answer = FNM
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    startClaudeProfileLookup()
    expect(claudeFromPowerShellProfileForLaunch()).toBeNull()
    setClaudeProfileLookupAllowed(() => false)
    expect(await probeClaudeCli()).toMatchObject({ installed: false })
    startClaudeProfileLookup()
    expect(claudeFromPowerShellProfileForLaunch()).toBeNull()
    setClaudeProfileLookupAllowed(() => { throw new Error('cannot read') })
    expect(await findClaudeOnWindowsAsync(env)).toBeNull()
    expect(profile.calls).toEqual([])
    expect(keptClaudeFromPowerShellProfile()).toBeUndefined()
    setClaudeProfileLookupAllowed(() => true)
    expect(await findClaudeOnWindowsAsync(env)).toBe(FNM)
    expect(profile.calls).toHaveLength(1)
    // and a path kept while it was on is not named for a start once it is off
    setClaudeProfileLookupAllowed(() => false)
    expect(claudeFromPowerShellProfileForLaunch()).toBeNull()
  })
})

describe('probeClaudeCli on POSIX', () => {
  beforeEach(() => { platform.value = 'darwin'; process.env.SHELL = '/bin/zsh' })

  it('asks the LOGIN shell first, so a Homebrew/nvm install is seen', async () => {
    const p = probeClaudeCli()
    shellSays(0, '/opt/homebrew/bin/claude')
    const result = await p
    expect(result.installed).toBe(true)
    expect(result.path).toBe('/opt/homebrew/bin/claude')
    expect(calls()[0].bin).toBe('/bin/zsh')
    expect(calls()[0].args).toEqual(['-l', '-c', expect.stringContaining('command -v claude')])
  })

  it('falls back to `which` when the login shell probe cannot run', async () => {
    const p = probeClaudeCli()
    answer(0, null)
    await settle()
    answer(1, '/usr/local/bin/claude\n')
    const result = await p
    expect(result.installed).toBe(true)
    expect(calls()[1].bin).toBe('which')
  })

  it('both misses -> NOT installed', async () => {
    const p = probeClaudeCli()
    answer(0, null)
    await settle()
    answer(1, null)
    expect((await p).installed).toBe(false)
  })
})

// ── The DoS fixes (adversarial review, 2026-09-01) ──────────────────────────

describe('probeClaudeCli does not block the main process', () => {
  // Mutation to prove this can fail: restore `execFileSync` in
  // claude-cli-probe.ts — the module then spawns synchronously and this grep
  // finds the call.
  it('the module uses NO synchronous spawn — a *Sync probe freezes every IPC handler for up to 24s', () => {
    const src = fs.readFileSync(
      path.join(__dirname, '../../../src/main/claude-cli-probe.ts'),
      'utf8',
    )
    // Comments are allowed to NAME the old API (they explain the fix); code is
    // not. Strip comments, then look.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code).not.toMatch(/execFileSync|spawnSync|execSync/)
    expect(code).toMatch(/\bexecFile\b/)
  })

  // The spawn-counting checks run on the POSIX branch, which still starts a
  // probe process; the Windows branch starts none (its walk is in-process).
  it('the probe is genuinely deferred — nothing has resolved while the spawn is outstanding', async () => {
    platform.value = 'darwin'
    process.env.SHELL = '/bin/zsh'
    let settled = false
    void probeClaudeCli().then(() => { settled = true })
    // A sync probe would already have produced a result by here.
    expect(calls()).toHaveLength(1)
    await settle()
    expect(settled).toBe(false)
    shellSays(0, '/usr/local/bin/claude')
    await settle()
    expect(settled).toBe(true)
  })
})

describe('overlapping probes coalesce onto ONE probe', () => {
  beforeEach(() => { platform.value = 'darwin'; process.env.SHELL = '/bin/zsh' })
  // Mutation to prove this can fail: drop the `inFlight` guard and call
  // runProbe() directly — the spawn count becomes 20 (or 40 on the miss path).
  it('twenty concurrent callers spawn one process and share one answer', async () => {
    const promises = Array.from({ length: 20 }, () => probeClaudeCli())
    expect(calls()).toHaveLength(1)
    shellSays(0, '/usr/local/bin/claude')
    const results = await Promise.all(promises)
    expect(calls()).toHaveLength(1)
    for (const r of results) expect(r).toEqual(results[0])
  })

  it('the guard COALESCES rather than caches — the next call after it settles re-probes', async () => {
    const first = probeClaudeCli()
    shellSays(0, '/usr/local/bin/claude')
    expect((await first).installed).toBe(true)

    const second = probeClaudeCli()
    expect(calls()).toHaveLength(2)
    shellSays(1, '/opt/elsewhere/claude')
    expect((await second).path).toBe('/opt/elsewhere/claude')
  })

  it('on Windows, twenty concurrent callers share one PATH walk', async () => {
    platform.value = 'win32'
    walk.answer = 'C:\\Tools\\claude.exe'
    const results = await Promise.all(Array.from({ length: 20 }, () => probeClaudeCli()))
    expect(walk.calls).toHaveLength(1)
    for (const r of results) expect(r).toEqual(results[0])
  })
})

// The one marked question (lane FLT43): the answer is read between the markers
// only, and the PATH the shell gave is kept for the app's own starts.
describe('a login shell whose profile prints (POSIX)', () => {
  const miss = (stdout: string): void => calls()[calls().length - 1].done(Object.assign(new Error('exit 1'), { code: 1 }), stdout)
  beforeEach(async () => {
    platform.value = 'darwin'
    process.env.SHELL = '/bin/zsh'
    const login = await import('../../../src/main/login-shell')
    login._resetKeptLoginShellPathForTest()
  })
  const kept = async (): Promise<string | null> => (await import('../../../src/main/login-shell')).keptLoginShellPath()

  it.each([
    ['a line of its own before the answer', 'welcome to this machine\n'],
    ['a line shaped like the answer', '/usr/local/bin/brew\n'],
  ])('%s is not read: only the text between the markers is', async (_label, noise) => {
    const p = probeClaudeCli()
    answer(0, `${noise}${marked('/opt/homebrew/bin/claude', '/opt/homebrew/bin:/usr/bin')}`)
    expect(await p).toMatchObject({ installed: true, path: '/opt/homebrew/bin/claude' })
    expect(await kept()).toBe('/opt/homebrew/bin:/usr/bin')
  })

  it('the question asks command -v and prints the shell\'s PATH, and ends with command -v\'s status', async () => {
    const p = probeClaudeCli()
    answer(0, marked('/opt/homebrew/bin/claude', '/usr/bin'))
    await p
    const command = calls()[0].args[2]
    expect(calls()[0].args.slice(0, 2)).toEqual(['-l', '-c'])
    expect(command).toContain('command -v claude')
    expect(command).toContain('"$PATH" __CCC_LOGIN_PATH_END__')
    expect(command.endsWith('(exit $s)')).toBe(true)
  })

  it('reads only what the markers hold: a program named there is found, whatever the exit status', async () => {
    const p = probeClaudeCli()
    miss(marked('/opt/homebrew/bin/claude', '/usr/bin'))
    expect(await p).toMatchObject({ installed: true, path: '/opt/homebrew/bin/claude' })
  })

  // nvm's own usual place is .zshrc or .bashrc, which `-l -c` does not read.
  it('a Claude Code only the interactive shell knows is found, its PATH kept and handed to headless runs', async () => {
    rc.answer = marked('/ccc-none/nvm/bin/claude', '/ccc-none/nvm/bin:/usr/bin')
    const p = probeClaudeCli()
    miss(marked('', '/usr/bin'))
    expect(await p).toEqual({ installed: true, path: '/ccc-none/nvm/bin/claude', probe: "/bin/zsh -lic 'command -v claude'" })
    expect(rc.calls.map((c) => [c.bin, c.args.slice(0, 3)])).toEqual([['/bin/zsh', ['-l', '-i', '-c']]])
    expect(calls(), 'no `which` after it').toHaveLength(1)
    expect(await kept()).toBe('/ccc-none/nvm/bin:/usr/bin')
    expect(claudeFoundByLastProbe()).toBe('/ccc-none/nvm/bin/claude')
  })

  it('a plain not found stays one when the interactive shell finds none either: `which` is asked then', async () => {
    rc.answer = marked('', '/usr/bin')
    const p = probeClaudeCli()
    miss(marked('', '/usr/bin'))
    await vi.waitFor(() => expect(calls()).toHaveLength(2))
    expect(calls()[1].bin).toBe('which')
    answer(1, null)
    expect(await p).toMatchObject({ installed: false })
    expect(rc.calls).toHaveLength(1)
    expect(claudeFoundByLastProbe()).toBeNull()
  })

  // The launcher's shell of a fish user is not their own: what it gives never
  // replaces what fish gave.
  it('a fish user\'s kept PATH stays fish\'s when the launcher\'s own shell answers with another', async () => {
    process.env.SHELL = '/usr/bin/fish'
    // fish is asked as an interactive login shell: its PATH holds no claude.
    rc.answer = '__CCC_LOGIN_PATH_BEGIN__/ccc-none/fish/bin__CCC_LOGIN_PATH_END__'
    const p = probeClaudeCli()
    await vi.waitFor(() => expect(calls()).toHaveLength(1))
    expect(calls()[0].bin).toBe('/bin/zsh')
    answer(0, marked('/a/claude', '/ccc-none/launcher/bin'))
    expect(await p).toMatchObject({ installed: true, path: '/a/claude' })
    expect(await kept()).toBe('/ccc-none/fish/bin')
  })

  it('a plain not found stays one, whatever the profile printed, and the PATH it gave is kept', async () => {
    const p = probeClaudeCli()
    miss(`welcome\n${marked('', '/opt/tools:rel:/usr/bin')}`)
    await vi.waitFor(() => expect(calls()).toHaveLength(2))
    answer(1, null)
    expect(await p).toMatchObject({ installed: false })
    expect(await kept()).toBe('/opt/tools:/usr/bin')
  })

  it('no answer keeps the PATH given before: a shell ended at its limit, or a line with no markers', async () => {
    const first = probeClaudeCli()
    answer(0, marked('/a/claude', '/a'))
    await first
    const second = probeClaudeCli()
    calls()[1].done(Object.assign(new Error('ended'), { code: null, killed: true, signal: 'SIGTERM' }), marked('', '/b'))
    await vi.waitFor(() => expect(calls()).toHaveLength(3))
    answer(2, null)
    await second
    expect(await kept()).toBe('/a')
    expect(rc.calls, 'found, or no answer at all: no interactive question').toEqual([])
    const third = probeClaudeCli()
    answer(3, 'only a line the profile printed\n')
    await vi.waitFor(() => expect(calls()).toHaveLength(5))
    answer(4, null)
    expect(await third).toMatchObject({ installed: false })
    // Status 0 with no marked answer is no answer to go by: the interactive question follows it.
    expect(rc.calls).toHaveLength(1)
    expect(await kept()).toBe('/a')
  })

  // One rule with the CLI check: found means the marked answer names something, so a program that is only an alias or
  // a function starts no interactive shell. It is found with no path: a bare name is not a program the app runs.
  it('a program the shell names by its name alone (an alias or a function) is found, and no interactive shell is asked', async () => {
    const p = probeClaudeCli()
    answer(0, marked('claude', '/ccc-none/usr'))
    expect(await p).toEqual({ installed: true, probe: "/bin/zsh -lc 'command -v claude'" })
    expect(rc.calls).toEqual([])
    expect(calls()).toHaveLength(1)
  })

  it('a `which` that ends with a status names nothing, whatever it printed', async () => {
    const p = probeClaudeCli()
    miss(marked('', ''))
    await vi.waitFor(() => expect(calls()).toHaveLength(2))
    expect(calls()[1].bin).toBe('which')
    calls()[1].done(Object.assign(new Error('exit 1'), { code: 1 }), '/a/line/it/printed/claude\n')
    expect(await p).toMatchObject({ installed: false })
  })

  it('a `which` that never answers is given up one second past its 8 s, and its process killed with SIGKILL', async () => {
    vi.useFakeTimers()
    try {
      let settled: unknown = 'still waiting'
      void probeClaudeCli().then((r) => { settled = r })
      miss(marked('', ''))
      await vi.advanceTimersByTimeAsync(0)
      expect(calls()[1]?.bin).toBe('which')
      await vi.advanceTimersByTimeAsync(8_999)
      expect(settled).toBe('still waiting')
      expect(exec.kills).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toMatchObject({ installed: false })
      expect(exec.kills).toEqual(['SIGKILL'])
    } finally {
      vi.useRealTimers()
    }
  })
})

// What a shell names may be an alias's line, a bare name, a path under the folder it ran in, or a line with a
// control character. None of those is a program the app starts, whoever asks to run it.
describe('a program a shell names is handed on to be run only when it is a full path', () => {
  const NOT_A_PROGRAM = ["alias claude='/ccc-none/claude'", 'claude', './claude', '../bin/claude', '/ccc-none/cl\u001baude']
  for (const os of ['darwin', 'linux']) {
    it(`${os}: the login shell's answer`, async () => {
      platform.value = os
      process.env.SHELL = '/bin/zsh'
      for (const said of NOT_A_PROGRAM) {
        exec.calls.length = 0
        _resetClaudeCliProbeForTest()
        const p = probeClaudeCli()
        answer(0, marked(said, '/ccc-none/usr'))
        const result = await p
        expect(result.path, said).toBeUndefined()
        expect(result.installed, said).toBe(true)
        expect(claudeFoundByLastProbe(), said).toBeNull()
      }
    })

    it(`${os}: the answer of \`which\``, async () => {
      platform.value = os
      process.env.SHELL = '/bin/zsh'
      for (const said of NOT_A_PROGRAM) {
        exec.calls.length = 0
        _resetClaudeCliProbeForTest()
        const p = probeClaudeCli()
        answer(0, null)
        await settle()
        answer(1, `${said}\n`)
        const result = await p
        expect(result.path, said).toBeUndefined()
        expect(result.installed, said).toBe(false)
      }
    })
  }
})

// Where its installer puts it (the package's installFolder, assistant-install-folder.ts): asked after the login shell
// and `which`, never before them, and only when the shell answered.
describe('probeClaudeCli on POSIX: the installer\'s own folder', () => {
  const HOME = '/ccc-none/home'
  const IN_FOLDER = `${HOME}/.local/bin/claude`
  const savedHome = process.env.HOME
  beforeEach(() => {
    platform.value = 'linux'
    process.env.SHELL = '/bin/bash'
    process.env.HOME = HOME
    _resetInstallFoldersForTest()
    declareInstallFolder({ program: 'claude', folders: { linux: ['.local', 'bin'] } })
    vi.spyOn(fs.promises, 'stat').mockImplementation((async (p: unknown) => {
      if (p === IN_FOLDER) return { isFile: () => true, uid: 0 }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }) as never)
    vi.spyOn(fs.promises, 'access').mockImplementation(async () => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    _resetInstallFoldersForTest()
    if (savedHome === undefined) delete process.env.HOME
    else process.env.HOME = savedHome
  })

  /** A probe whose login shell and `which` both answer that there is none. */
  const bothMiss = async () => {
    const p = probeClaudeCli()
    answer(calls().length - 1, null)
    await settle()
    answer(calls().length - 1, null)
    return p
  }

  it('neither names one: it is found there, by its full path, for a headless run and a session too', async () => {
    const result = await bothMiss()
    expect(result).toMatchObject({ installed: true, path: IN_FOLDER })
    expect(claudeFoundByLastProbe()).toBe(IN_FOLDER)
    expect(programToRun('claude')).toBe(IN_FOLDER)
  })

  it('the login shell names one: that one is taken, and the folder\'s answer is forgotten', async () => {
    await bothMiss()
    const p = probeClaudeCli()
    shellSays(calls().length - 1, '/opt/homebrew/bin/claude')
    expect((await p).path).toBe('/opt/homebrew/bin/claude')
    expect(programToRun('claude')).toBe('claude')
  })

  it('the login shell gave no answer: it may name another, so the folder is not asked', async () => {
    const p = probeClaudeCli()
    calls()[0].done(Object.assign(new Error('timed out'), { code: null, killed: true, signal: 'SIGKILL' }), '')
    await settle()
    answer(calls().length - 1, null)
    expect((await p).installed).toBe(false)
    expect(fs.promises.stat).not.toHaveBeenCalled()
    expect(programToRun('claude')).toBe('claude')
  })
})
