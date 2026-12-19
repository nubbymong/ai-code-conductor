// macOS and Linux: the CLI check (ipc/cli-handlers.ts IPC.CLI_CHECK) asks the
// launcher's login shell `which claude`. Three outcomes, three answers:
//   - the shell found it: true;
//   - the shell answered and said it is not there (`which` exits with a status):
//     false, a real "not found";
//   - the shell gave no answer (it was stopped at the 5 s limit, or did not
//     start): null, "could not tell". The bottom bar keeps what the dot shows and
//     asks again at the next poll; it never turns red for a login shell that
//     was only slow (2.1.3-beta.40, the CLI dot never starts red).
//
// Host-safe: child_process, the login-shell reads and the probe are stand-ins
// answered here; no shell is started and no file of this computer is read.
//
// Mutant: any failure of the ask read as not found (the two no-answer cases
// answer false).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as nodeOs from 'node:os'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  /** What `which claude` does in the sh-family login shell. */
  which: 'found' as 'found' | 'exit1' | 'timeout' | 'missing-shell',
  /** What a login shell outside the sh family answered, when the case has one: null is no answer (it timed out or did not start); a path of null is an answer with no PATH in it. */
  ownPath: null as { path: string | null; claude: string | null } | null,
  ownPathShell: false,
  asked: [] as string[][],
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => nodeOs.tmpdir(), getVersion: () => '0.0.0' },
}))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (_file: string, args: string[], _opts: unknown, cb: (err: Error | null, out?: { stdout: string; stderr: string }) => void) => {
    h.asked.push(args)
    if (h.which === 'found') cb(null, { stdout: '/usr/local/bin/claude\n', stderr: '' })
    else if (h.which === 'exit1') cb(Object.assign(new Error('Command failed: which claude'), { code: 1, killed: false, signal: null }))
    else if (h.which === 'timeout') cb(Object.assign(new Error('Command failed: which claude'), { code: null, killed: true, signal: 'SIGTERM' }))
    else cb(Object.assign(new Error('spawn /bin/zsh ENOENT'), { code: 'ENOENT', killed: false, signal: null }))
  },
}))
vi.mock('../../../src/main/login-shell', () => ({
  loginShellWithOwnPath: () => h.ownPathShell,
  shFamilyLoginShell: () => '/bin/sh',
}))
vi.mock('../../../src/main/claude-cli-probe', () => ({
  claudeInLoginShellPathAsync: () => Promise.resolve(h.ownPath),
  checkClaudeOnWindowsAsync: vi.fn(),
}))
vi.mock('../../../src/main/spawn-claude-command', () => ({ warmPickerNodeOnWindows: () => Promise.resolve() }))
vi.mock('../../../src/main/claude-launch-walk', () => ({ awaitClaudeLaunchWalk: () => Promise.resolve() }))
vi.mock('../../../src/main/claude-start-lookup', () => ({ claudeStartLookupSettled: () => Promise.resolve(), CLAUDE_START_LOOKUP_WAIT_MS: 15000 }))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'unused' }) }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/claude-headless', () => ({ spawnClaudeHeadless: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => null, prepareHelpWorkspaceAhead: () => Promise.resolve() }))
vi.mock('../../../src/main/start-off-thread', () => ({ startWorkOffThreadOnly: () => false }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => nodeOs.tmpdir() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))

const { registerCliHandlers } = await import('../../../src/main/ipc/cli-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const cliCheck = (): Promise<unknown> => Promise.resolve(h.handlers.get(IPC.CLI_CHECK)!({ sender: {} }))

beforeEach(() => {
  h.which = 'found'
  h.ownPath = null
  h.ownPathShell = false
  h.asked = []
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  h.handlers.clear()
  registerCliHandlers()
})
afterEach(() => {
  Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM)
})

describe('the CLI check on macOS and Linux (IPC.CLI_CHECK)', () => {
  it('the login shell finds claude: true', async () => {
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual([['-l', '-c', 'which claude']])
  })

  it('a login shell outside the sh family names claude in its PATH: true, and the sh-family shell is not asked', async () => {
    h.ownPathShell = true
    h.ownPath = { path: '/home/u/.local/bin:/usr/bin', claude: '/home/u/.local/bin/claude' }
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual([])
  })

  it('the shell answered and claude is not there (which exits with a status): false, a real not found', async () => {
    h.which = 'exit1'
    expect(await cliCheck()).toBe(false)
  })

  // 2.1.3-beta.40, merge check: the user's own shell (fish, nu, tcsh) is asked
  // first. One that gave no answer (timed out, did not start) leaves the question
  // to the sh-family shell's `which`, and a `which` that misses is then no
  // answer to go by either: null. One that answered, with a PATH that has no
  // Claude Code or with no PATH, is an answer, and a `which` that misses is a
  // real not-found. Mutant: the own shell's no-answer read as an answer (the
  // first case answers false).
  it('the user\'s own shell gave no answer and the sh-family shell\'s which then misses: null, could not tell', async () => {
    h.ownPathShell = true
    h.ownPath = null
    h.which = 'exit1'
    expect(await cliCheck()).toBe(null)
    expect(h.asked).toEqual([['-l', '-c', 'which claude']])
  })

  it('the user\'s own shell gave no answer and the sh-family shell\'s which finds it: true', async () => {
    h.ownPathShell = true
    h.ownPath = null
    expect(await cliCheck()).toBe(true)
  })

  it('the user\'s own shell answered, claude is not in its PATH, and which misses: false, a real not found', async () => {
    h.ownPathShell = true
    h.ownPath = { path: '/usr/bin:/bin', claude: null }
    h.which = 'exit1'
    expect(await cliCheck()).toBe(false)
  })

  it('the user\'s own shell answered with no PATH, and which misses: false, a real not found', async () => {
    h.ownPathShell = true
    h.ownPath = { path: null, claude: null }
    h.which = 'exit1'
    expect(await cliCheck()).toBe(false)
  })

  it('the user\'s own shell gave no answer and which was stopped too: null still', async () => {
    h.ownPathShell = true
    h.ownPath = null
    h.which = 'timeout'
    expect(await cliCheck()).toBe(null)
  })

  it('the shell was stopped at its limit with no answer: null, could not tell', async () => {
    h.which = 'timeout'
    expect(await cliCheck()).toBe(null)
  })

  it('the shell did not start: null, could not tell', async () => {
    h.which = 'missing-shell'
    expect(await cliCheck()).toBe(null)
  })
})
