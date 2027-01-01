// macOS and Linux: the CLI check (ipc/cli-handlers.ts IPC.CLI_CHECK) asks the
// launcher's login shell `command -v claude` (login-shell.ts
// findInLoginShell), and once more as an interactive login shell when that
// finds none. Three outcomes, three answers:
//   - the shell found it (its marked answer names something): true;
//   - the shell answered and said it is not there (a marked answer that names
//     nothing, or it exits with a status): false, a real "not found";
//   - the shell gave no answer (it was stopped at the 5 s limit, did not
//     start, or ended with status 0 and no marked answer): null, "could not
//     tell". The bottom bar keeps what the dot shows and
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
  /** What the interactive question prints (nothing: no answer to go by). */
  interactive: '',
  /** What the plain question does in the sh-family login shell. */
  which: 'found' as 'found' | 'exit1' | 'exit1-named' | 'unmarked' | 'alias' | 'timeout' | 'missing-shell',
  /** What a login shell outside the sh family answered, when the case has one: null is no answer (it timed out or did not start); a path of null is an answer with no PATH in it. */
  ownPath: null as { path: string | null; claude: string | null } | null,
  ownPathShell: false,
  /** Each question put, by the way it was: 'plain' (`-l -c`) or 'interactive' (`-l -i -c`). */
  asked: [] as string[],
  timeouts: [] as unknown[],
}))

/** What the login shell prints for the question, between the markers. */
const marked = vi.hoisted(() => (found: string, pathValue: string): string => `__CCC_LOGIN_PATH_BEGIN__${found}__CCC_LOGIN_PATH_NEXT__${pathValue}__CCC_LOGIN_PATH_END__`)

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: vi.fn() },
  app: { getPath: () => nodeOs.tmpdir(), getVersion: () => '0.0.0' },
}))
vi.mock('child_process', async (importOriginal) => {
  const { EventEmitter } = await import('node:events')
  return {
    ...(await importOriginal<typeof import('child_process')>()),
    execFile: (_file: string, args: string[], opts: { timeout?: number }, cb: (err: Error | null, stdout: string) => void) => {
      h.asked.push(args[1] === '-c' ? 'plain' : args.join(' '))
      h.timeouts.push(opts.timeout)
      const failed = (e: object): Error => Object.assign(new Error('Command failed'), e)
      queueMicrotask(() => {
        if (h.which === 'found') cb(null, marked('/usr/local/bin/claude', '/usr/local/bin'))
        else if (h.which === 'exit1') cb(failed({ code: 1, killed: false, signal: null }), marked('', '/usr/bin'))
        else if (h.which === 'exit1-named') cb(failed({ code: 1, killed: false, signal: null }), marked('/ccc-none/bin/claude', '/usr/bin'))
        // A program that is only an alias or a function: the shell names it by its name, with no path.
        else if (h.which === 'alias') cb(null, marked('claude', '/ccc-none/usr'))
        // Status 0 and no marked answer: a profile that hands over to another shell.
        else if (h.which === 'unmarked') cb(null, 'only what a profile printed\n')
        else if (h.which === 'timeout') cb(failed({ code: null, killed: true, signal: 'SIGKILL' }), '')
        else cb(failed({ code: 'ENOENT', killed: false, signal: null }), '')
      })
      return { stdin: { end: () => {} }, kill: () => true }
    },
    spawn: (_file: string, args: string[]) => {
      h.asked.push(args[1] === '-i' ? 'interactive' : args.join(' '))
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
      const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: () => true })
      queueMicrotask(() => { if (h.interactive) stdout.emit('data', h.interactive); child.emit('exit'); child.emit('close') })
      return child
    },
  }
})
// The real questions, put to the stand-ins above; which shell is asked is the case's.
vi.mock('../../../src/main/login-shell', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/login-shell')>()),
  loginShellWithOwnPath: () => h.ownPathShell,
  shFamilyLoginShell: () => '/bin/sh',
}))
vi.mock('../../../src/main/claude-cli-probe', () => ({
  claudeInLoginShellPathAsync: () => Promise.resolve(h.ownPath),
  checkClaudeOnWindowsAsync: vi.fn(),
}))
vi.mock('../../../src/main/providers/claude/launch-command', () => ({ warmPickerNodeOnWindows: () => Promise.resolve() }))
vi.mock('../../../src/main/providers/claude/launch-walk', () => ({ awaitClaudeLaunchWalk: () => Promise.resolve() }))
vi.mock('../../../src/main/providers/claude/start-lookup', () => ({ claudeStartLookupSettled: () => Promise.resolve(), CLAUDE_START_LOOKUP_WAIT_MS: 15000 }))
vi.mock('../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'unused' }) }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/claude-headless', () => ({ spawnClaudeHeadless: vi.fn() }))
vi.mock('../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => null, prepareHelpWorkspaceAhead: () => Promise.resolve() }))
vi.mock('../../../src/main/start-off-thread', () => ({ startWorkOffThreadOnly: () => false }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => nodeOs.tmpdir() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { registerCliHandlers } = await import('../../../src/main/ipc/cli-handlers')
const { _resetKeptLoginShellPathForTest, keepLoginShellPath, keptLoginShellPath } = await import('../../../src/main/login-shell')
const { IPC } = await import('../../../src/shared/ipc-channels')
const { declareInstallFolder, programToRun, _resetInstallFoldersForTest } = await import('../../../src/main/assistant-install-folder')

const ORIGINAL_PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const cliCheck = (): Promise<unknown> => Promise.resolve(h.handlers.get(IPC.CLI_CHECK)!({ sender: {} }))

beforeEach(() => {
  h.which = 'found'
  h.ownPath = null
  h.ownPathShell = false
  h.asked = []
  h.timeouts = []
  h.interactive = ''
  _resetKeptLoginShellPathForTest()
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  h.handlers.clear()
  registerCliHandlers()
})
afterEach(() => {
  Object.defineProperty(process, 'platform', ORIGINAL_PLATFORM)
})

describe('the CLI check on macOS and Linux (IPC.CLI_CHECK)', () => {
  it('the login shell finds claude: true, asked once, within 5 s', async () => {
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual(['plain'])
    expect(h.timeouts).toEqual([5000])
  })

  // nvm's own usual place is .zshrc or .bashrc, which `-l -c` does not read.
  it('claude only the interactive shell knows: true, and the next check puts no interactive question again', async () => {
    const { promises } = await import('fs')
    const stat = vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => {
      if (p === '/ccc-none/nvm/bin/claude') return { isFile: () => true }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }) as never)
    const access = vi.spyOn(promises, 'access').mockImplementation(async () => {})
    try {
      h.which = 'exit1'
      h.interactive = marked('/ccc-none/nvm/bin/claude', '/ccc-none/nvm/bin:/usr/bin')
      expect(await cliCheck()).toBe(true)
      expect(h.asked).toEqual(['plain', 'interactive'])
      // Its folder is kept: found there, and no interactive shell again.
      expect(await cliCheck()).toBe(true)
      expect(h.asked).toEqual(['plain', 'interactive', 'plain'])
    } finally {
      stat.mockRestore()
      access.mockRestore()
    }
  })

  // The check runs every 30 s and an interactive shell runs .bashrc or .zshrc whole.
  it('claude nowhere: false, and the interactive question is not put again for five minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      h.which = 'exit1'
      h.interactive = marked('', '/ccc-none/usr')
      expect(await cliCheck()).toBe(false)
      vi.setSystemTime(Date.now() + 5 * 60_000 - 1)
      expect(await cliCheck()).toBe(false)
      expect(h.asked).toEqual(['plain', 'interactive', 'plain'])
      vi.setSystemTime(Date.now() + 1)
      expect(await cliCheck()).toBe(false)
      expect(h.asked).toEqual(['plain', 'interactive', 'plain', 'plain', 'interactive'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('Windows asks no login shell', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    await cliCheck()
    expect(h.asked).toEqual([])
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
    expect(h.asked).toEqual(['plain', 'interactive'])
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

  // The launcher's sh-family shell is not the user's own: what it gives never
  // replaces what fish gave.
  it('a fish user\'s kept PATH survives a check in which the sh-family shell answers with another', async () => {
    h.ownPathShell = true
    h.ownPath = { path: '/ccc-none/fish/bin', claude: null }
    keepLoginShellPath('/ccc-none/fish/bin')
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual(['plain'])
    expect(keptLoginShellPath()).toBe('/ccc-none/fish/bin')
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

  it('the shell was stopped at its limit with no answer: null, could not tell, and no second question', async () => {
    h.which = 'timeout'
    expect(await cliCheck()).toBe(null)
    expect(h.asked).toEqual(['plain'])
  })

  it('the shell did not start: null, could not tell', async () => {
    h.which = 'missing-shell'
    expect(await cliCheck()).toBe(null)
  })

  // One rule with the probe behind the setup page: found means the marked
  // answer names something, whatever the exit status says.
  it('status 0 with no marked answer is no answer: the interactive question follows, and with none there either: null', async () => {
    h.which = 'unmarked'
    expect(await cliCheck()).toBe(null)
    expect(h.asked).toEqual(['plain', 'interactive'])
  })

  it('a program the shell names by its name alone (an alias or a function): true, and no interactive shell is asked', async () => {
    h.which = 'alias'
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual(['plain'])
  })

  it('a program named between the markers is found, whatever the exit status, and no second question', async () => {
    h.which = 'exit1-named'
    expect(await cliCheck()).toBe(true)
    expect(h.asked).toEqual(['plain'])
  })
})

// Where its installer puts it (the package's installFolder): the check asks there only when the shells answered and
// named none, and keeps the full path for what the app then starts.
describe('the CLI check: the installer\'s own folder', () => {
  const IN_FOLDER = '/ccc-none/home/.local/bin/claude'
  const savedHome = process.env.HOME
  beforeEach(async () => {
    const { promises } = await import('fs')
    process.env.HOME = '/ccc-none/home'
    _resetInstallFoldersForTest()
    declareInstallFolder({ program: 'claude', folders: { linux: ['.local', 'bin'] } })
    vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => {
      if (p === IN_FOLDER) return { isFile: () => true, uid: 0 }
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }) as never)
    vi.spyOn(promises, 'access').mockImplementation(async () => {})
    h.interactive = marked('', '/ccc-none/usr')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    _resetInstallFoldersForTest()
    if (savedHome === undefined) delete process.env.HOME
    else process.env.HOME = savedHome
  })

  it('the shells name none and the folder holds it: true, and it is what the app starts', async () => {
    h.which = 'exit1'
    expect(await cliCheck()).toBe(true)
    expect(programToRun('claude')).toBe(IN_FOLDER)
  })

  it('the login shell names one again: the folder\'s answer is forgotten', async () => {
    h.which = 'exit1'
    await cliCheck()
    h.which = 'found'
    expect(await cliCheck()).toBe(true)
    expect(programToRun('claude')).toBe('claude')
  })

  it('the login shell gave no answer: null, and the folder is not asked', async () => {
    h.which = 'timeout'
    expect(await cliCheck()).toBe(null)
    expect(programToRun('claude')).toBe('claude')
  })

  it('the user\'s own shell gave no answer and which misses: null, and the folder is not asked', async () => {
    h.ownPathShell = true
    h.ownPath = null
    h.which = 'exit1'
    expect(await cliCheck()).toBe(null)
    expect(programToRun('claude')).toBe('claude')
  })
})
