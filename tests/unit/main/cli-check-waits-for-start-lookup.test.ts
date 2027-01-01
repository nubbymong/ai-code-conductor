// Windows, at start: the bottom bar asks cli:check as soon as it mounts, and
// the app has not yet read the user's PATH from the registry (the folder that
// holds claude.exe is often only there). The check walked the short PATH and
// answered "not found" for a Claude Code that was installed and whose tabs
// were coming back; the bar took it as final and asked again 30 s later.
//
// The check (ipc/cli-handlers.ts IPC.CLI_CHECK) now waits for the start's own
// look for Claude Code (providers/claude/start-lookup.ts claudeStartLookupSettled: its
// walk and, when that finds none, the PATH refresh and the first lookup), at
// most that wait's own bound, and walks PATH after it. After the first
// refresh it never waits; a refresh that fails or never ends never holds the
// answer.
//
// The REAL handler, the real start lookup and the real PATH walk over a PATH
// this test sets. Host-safe: every file test, the registry read and the
// PowerShell profile question are stand-ins answered here; nothing is
// started, no file of this computer is read, and PATH is put back after each
// case.
//
// Mutants, each shown red: the check does not wait for the refresh (the
// first two cases); the wait has no bound (the bound case).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as nodeOs from 'node:os'

const h = vi.hoisted(() => ({
  /** The files the PATH walk finds, lower-cased. */
  present: new Set<string>(),
  /** The walks of PATH the check made, by the names each was for. */
  walks: [] as string[],
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  /** The looks for node.exe the check made, by the environment each was given. */
  nodeLooks: [] as unknown[],
  /** What was logged. */
  log: [] as string[],
  /** What the PowerShell profile question answers when a case lets it be asked. */
  profile: 'none' as 'none' | 'failed',
}))

vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), platform: () => 'win32' as NodeJS.Platform }))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => nodeOs.tmpdir(), getVersion: () => '0.0.0' },
}))
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  const stat = (p: string): Promise<boolean> => Promise.resolve(h.present.has(p.toLowerCase()))
  return {
    ...real,
    folderFileTest: (_stat?: unknown, deadline?: Parameters<typeof real.folderFileTest>[1]) => real.folderFileTest(stat, deadline),
    findOnWindowsPathAsync: (names: readonly string[], env: NodeJS.ProcessEnv, test?: (p: string) => Promise<boolean>, order?: 'folder' | 'name') => {
      h.walks.push(names.join(','))
      return real.findOnWindowsPathAsync(names, env, test ?? stat, order)
    },
    findWithPowerShellProfile: () => Promise.resolve({ outcome: h.profile }),
  }
})
// The look for node.exe the check makes beside its own walk never ends here: the check does not wait for it.
vi.mock('../../../src/main/providers/claude/launch-command', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/providers/claude/launch-command')>()),
  warmPickerNodeOnWindows: (env: unknown) => { h.nodeLooks.push(env); return new Promise<void>(() => { /* never */ }) },
}))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'unused' }) }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/claude-headless', () => ({ spawnClaudeHeadless: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => null, prepareHelpWorkspaceAhead: () => Promise.resolve() }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => nodeOs.tmpdir() }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (line: string) => { h.log.push(line) },
  logWarn: (line: string) => { h.log.push(line) },
  logError: vi.fn(),
}))

const { startClaudeLookup, CLAUDE_START_LOOKUP_WAIT_MS, _resetClaudeStartLookupForTest } = await import('../../../src/main/providers/claude/start-lookup')
const { _resetClaudeWindowsLookupForTest, setClaudeProfileLookupAllowed, PROFILE_RETRY_AFTER_FAILURE_MS } = await import('../../../src/main/claude-cli-probe')
const { _resetFolderFileTestForTest } = await import('../../../src/main/windows-programs')
const { registerCliHandlers } = await import('../../../src/main/ipc/cli-handlers')
// The app asks the session's own package what a start waits for: Claude Code's real one is registered.
const { registerClaudeStartMembers } = await import('../../helpers/claude-start-members')
registerClaudeStartMembers()
const { registerProvider, _resetProviderRegistryForTest } = await import('../../../src/main/providers/core')
const { IPC } = await import('../../../src/shared/ipc-channels')

const SHORT = 'C:\\Windows\\System32'
const TOOLS = 'C:\\Tools'
const CLAUDE = `${TOOLS}\\claude.exe`
const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const savedPath = process.env.PATH

const cliCheck = (): Promise<unknown> => Promise.resolve(h.handlers.get(IPC.CLI_CHECK)!({ sender: {} }))

/** The start, as main begins it on Windows with Claude Code on: its walk finds
 *  none on the short PATH, so PATH is refreshed by `refresh`. */
function startPending(refresh: () => Promise<unknown>): void {
  startClaudeLookup({
    claudeOn: () => true,
    onPath: () => Promise.resolve(false),
    refreshPath: refresh,
    lookup: () => Promise.resolve(null),
    versionProbe: () => Promise.resolve(null),
  }, 'win32')
}

/** What the registry read adds: the folder of claude.exe, and the file in it. */
function registryAddsClaude(): void {
  process.env.PATH = `${SHORT};${TOOLS}`
  h.present = new Set([CLAUDE.toLowerCase()])
}

beforeEach(() => {
  vi.useFakeTimers()
  h.present = new Set()
  h.walks = []
  h.nodeLooks = []
  h.log = []
  h.profile = 'none'
  _resetClaudeStartLookupForTest()
  _resetClaudeWindowsLookupForTest()
  _resetFolderFileTestForTest()
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  process.env.PATH = SHORT
  h.handlers.clear()
  registerCliHandlers()
})
afterEach(() => {
  _resetClaudeStartLookupForTest()
  vi.useRealTimers()
  Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM)
  if (savedPath === undefined) delete process.env.PATH
  else process.env.PATH = savedPath
})

describe('the CLI check at start, Windows (IPC.CLI_CHECK)', () => {
  // Mutation to prove this can fail: take lookAhead out of Claude Code's package.
  it('a check also looks for node.exe, once, for the next launch, and answers without waiting for it', async () => {
    registryAddsClaude()
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBe(true)
    expect(h.nodeLooks).toHaveLength(1)
    expect(h.nodeLooks[0]).toBe(process.env)
  })

  it('while the start\'s PATH refresh runs the check does not walk; after it, the walk sees the new PATH and says found', async () => {
    let finishRefresh!: () => void
    startPending(() => new Promise<void>((resolve) => { finishRefresh = () => { registryAddsClaude(); resolve() } }))
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(4000) // the app reads the registry 4 s in
    expect(answer, 'no answer yet: nothing says "not found" on the short PATH').toBe('not answered yet')
    expect(h.walks, 'and PATH is not walked before the refresh').toEqual([])
    finishRefresh()
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBe(true)
    expect(h.walks.length, 'the walk ran once the refresh had ended').toBeGreaterThan(0)
  })

  it('a check asked before the refresh and one asked while it still runs both wait, and both see the new PATH', async () => {
    let finishRefresh!: () => void
    startPending(() => new Promise<void>((resolve) => { finishRefresh = () => { registryAddsClaude(); resolve() } }))
    const answers: unknown[] = []
    void cliCheck().then((a) => { answers.push(a) })
    await vi.advanceTimersByTimeAsync(2000)
    void cliCheck().then((a) => { answers.push(a) })
    await vi.advanceTimersByTimeAsync(1000)
    expect(answers).toEqual([])
    finishRefresh()
    await vi.advanceTimersByTimeAsync(1)
    expect(answers).toEqual([true, true])
  })

  it('a refresh that never ends is passed at the start lookup\'s own bound: the check then walks the PATH there is, and says so once', async () => {
    startPending(() => new Promise<void>(() => { /* the registry read never answers */ }))
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(CLAUDE_START_LOOKUP_WAIT_MS - 1)
    expect(answer, 'not before the bound').toBe('not answered yet')
    await vi.advanceTimersByTimeAsync(1)
    expect(answer, 'at the bound: the short PATH has no Claude Code').toBe(false)
    expect(h.walks.length, 'the walk ran at the bound').toBeGreaterThan(0)
    const said = h.log.filter((l) => /\[cli\]/.test(l))
    expect(said, 'the wait that ended at its bound is in the log, once').toHaveLength(1)
    expect(said[0]).toBe(`[cli] The check waited ${CLAUDE_START_LOOKUP_WAIT_MS / 1000} s for the start's look for Claude Code (PATH from the registry) and walks the PATH there is`)
    // A second check, asked after the start's own deadline, waits for nothing.
    await vi.advanceTimersByTimeAsync(CLAUDE_START_LOOKUP_WAIT_MS)
    let second: unknown = 'not answered yet'
    void cliCheck().then((a) => { second = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(second).toBe(false)
  })

  it('a refresh that fails does not block the answer: the check walks the PATH there is', async () => {
    startPending(() => Promise.reject(new Error('registry unreadable')))
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBe(false)
  })

  it('after the first refresh a check never waits, even while a later start step runs', async () => {
    startPending(() => { registryAddsClaude(); return Promise.resolve() })
    await vi.advanceTimersByTimeAsync(1)
    let first: unknown = 'not answered yet'
    void cliCheck().then((a) => { first = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(first).toBe(true)
    // The next poll, 30 s on: Claude Code has gone from PATH; the answer is at once, with no timer needed.
    h.present = new Set()
    let second: unknown = 'not answered yet'
    void cliCheck().then((a) => { second = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(second).toBe(false)
  })

  // 2.1.3-beta.40: "could not tell" is not "not found". When the walk finds none and the question to the user's PowerShell profile
  // got no answer (it did not start, or timed out), the check answers null, so the bar's dot is not turned red for a Claude Code that
  // is installed; the confirm 2 s later reads the same kept failure, so it answers null too. A question that was answered, with
  // no Claude Code in it, is a real "not there": false. Mutant: the failed question read as none (the first case answers false).
  it('the PowerShell profile question got no answer: null, also when the bar asks again; the profile answered without Claude Code: false', async () => {
    setClaudeProfileLookupAllowed(() => true)
    h.profile = 'failed'
    let first: unknown = 'not answered yet'
    void cliCheck().then((a) => { first = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(first, 'no answer to go by: not "not found"').toBe(null)
    let confirm: unknown = 'not answered yet'
    void cliCheck().then((a) => { confirm = a })
    await vi.advanceTimersByTimeAsync(2000)
    expect(confirm, 'the confirm 2 s later reads the same kept failure').toBe(null)
    // The profile now answers, with no Claude Code in it: a real not-found, once the retry is due.
    _resetClaudeWindowsLookupForTest()
    setClaudeProfileLookupAllowed(() => true)
    h.profile = 'none'
    let none: unknown = 'not answered yet'
    void cliCheck().then((a) => { none = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(none, 'asked and not there').toBe(false)
  })

  // Merge check: the null is for as long as a retry is still to come. The profile
  // is asked once more a few minutes after the first failure; when that fails too
  // nothing is left to ask until a check the user asks for, so the answer is
  // false: the dot goes red, reads Not found and opens the install help. Without
  // it a PC with no Claude Code and a PowerShell that never answers sat on the grey
  // Checking CLI dot for the whole run, and the bar never led to the help.
  it('the retry of the profile question failed too: false from then on, the dot goes red; before that, null', async () => {
    setClaudeProfileLookupAllowed(() => true)
    h.profile = 'failed'
    /** The check, asked `afterMs` later than the last. */
    const ask = async (afterMs: number): Promise<unknown> => {
      await vi.advanceTimersByTimeAsync(afterMs)
      let answer: unknown = 'not answered yet'
      void cliCheck().then((a) => { answer = a })
      await vi.advanceTimersByTimeAsync(1)
      return answer
    }
    expect(await ask(0), 'the first failure: a retry is still to come').toBe(null)
    expect(await ask(PROFILE_RETRY_AFTER_FAILURE_MS - 1000), 'just before the retry is due').toBe(null)
    expect(await ask(2000), 'the retry was asked and failed too: nothing is left to ask').toBe(false)
    expect(await ask(30_000), 'and the next poll').toBe(false)
    expect(await ask(PROFILE_RETRY_AFTER_FAILURE_MS * 3), 'and for as long as it goes on').toBe(false)
  })

  it('the retry is answered, with no Claude Code in it: false, as before', async () => {
    setClaudeProfileLookupAllowed(() => true)
    h.profile = 'failed'
    let first: unknown = 'not answered yet'
    void cliCheck().then((a) => { first = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(first).toBe(null)
    h.profile = 'none'
    await vi.advanceTimersByTimeAsync(PROFILE_RETRY_AFTER_FAILURE_MS)
    let second: unknown = 'not answered yet'
    void cliCheck().then((a) => { second = a })
    await vi.advanceTimersByTimeAsync(1)
    // It answered, with none in it: a real not-found.
    expect(second).toBe(false)
  })

  it('a walk that finds Claude Code answers true whatever the profile question did', async () => {
    setClaudeProfileLookupAllowed(() => true)
    h.profile = 'failed'
    registryAddsClaude()
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBe(true)
  })

  it('a start whose first walk found Claude Code holds nothing: the check answers at once', async () => {
    h.present = new Set([CLAUDE.toLowerCase()])
    process.env.PATH = `${SHORT};${TOOLS}`
    startClaudeLookup({
      claudeOn: () => true,
      onPath: () => Promise.resolve(true),
      refreshPath: () => new Promise<void>(() => { /* never asked */ }),
      lookup: () => Promise.resolve(null),
      versionProbe: () => Promise.resolve(null),
    }, 'win32')
    let answer: unknown = 'not answered yet'
    void cliCheck().then((a) => { answer = a })
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toBe(true)
  })
})

describe('the CLI check and path ask Claude Code\'s package alone', () => {
  // Mutation to prove this can fail: have the check, or the path, wait for every package's.
  it('another assistant\'s wait that never ends holds neither of them', async () => {
    h.present = new Set([CLAUDE.toLowerCase()])
    process.env.PATH = `${SHORT};${TOOLS}`
    const never = new Promise<void>(() => {})
    registerProvider({ id: 'codex', startWaits: () => [{ hold: "another's look", pending: () => true, wait: () => never, settled: () => never, beforeAnyLaunch: true }] } as never)
    try {
      let answer: unknown = 'not answered yet'
      void cliCheck().then((a) => { answer = a })
      let shown: unknown = 'not answered yet'
      void Promise.resolve(h.handlers.get(IPC.CLI_PATH)!({ sender: {} })).then((p) => { shown = p })
      await vi.advanceTimersByTimeAsync(1)
      expect(answer).toBe(true)
      expect(shown).toBe('unused')
    } finally {
      _resetProviderRegistryForTest()
      registerClaudeStartMembers()
    }
  })
})
