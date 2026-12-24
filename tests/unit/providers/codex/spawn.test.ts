import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

/** What a sh-family login shell prints for a lookup's question: the program
 *  `command -v` found and its PATH, between the markers. */
const shellSays = vi.hoisted(() => (found: string, pathValue = ''): string => `__CCC_LOGIN_PATH_BEGIN__${found}__CCC_LOGIN_PATH_NEXT__${pathValue}__CCC_LOGIN_PATH_END__`)

// Mock os and child_process so resolveCodexBinary is fully deterministic on CI.
vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, platform: vi.fn(() => 'linux') }
})
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return {
    ...actual,
    execSync: vi.fn(() => '/mock/path/codex\n'),
    // The lookup made in place starts the login shell itself, with an
    // argument list (execFileSync), and the one made off the main thread
    // does the same without waiting in place (execFile).
    execFileSync: vi.fn(() => '/mock/path/codex\n'),
    // An interactive question runs in a session of its own (spawn): no real
    // shell is ever started here, so it gets no answer.
    spawn: vi.fn(() => { throw new Error('no real process in this test') }),
    execFile: vi.fn((_file: string, _args: readonly string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
      cb(null, shellSays('/mock/path/codex'), '')
      return { stdin: { end: () => {} } }
    }),
  }
})

// The disk, for the picker route's node lookup on Windows: the one file a
// test names answers as node.exe; every other path as the real disk answers.
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  return {
    ...actual,
    statSync: vi.fn((p: unknown, o?: unknown) => {
      if (p === (globalThis as any).__mockNodeExe) return { isFile: () => true } as import('fs').Stats
      return (actual.statSync as (a: unknown, b?: unknown) => import('fs').Stats)(p, o)
    }),
    // What a path reads as without following a link, where a test stands one
    // in (a hard link or a link, which this machine is never asked to make).
    lstatSync: vi.fn((p: unknown, o?: unknown) => {
      const stub = (globalThis as any).__mockLstat?.(p)
      if (stub) return stub
      return (actual.lstatSync as (a: unknown, b?: unknown) => import('fs').Stats)(p, o)
    }),
    // A path's resolved path, where a test stands one in (a folder that
    // resolves to another folder, or one that cannot be resolved).
    realpathSync: Object.assign(
      (p: unknown, o?: unknown) => (actual.realpathSync as (a: unknown, b?: unknown) => string)(p, o),
      {
        native: (p: unknown, o?: unknown) => {
          const stub = (globalThis as any).__mockRealpath?.(p)
          if (stub instanceof Error) throw stub
          if (stub) return stub
          return (actual.realpathSync.native as (a: unknown, b?: unknown) => string)(p, o)
        },
      },
    ),
  }
})

// The warnings the code under test logs, for the cases that check them.
const warnedLines = vi.hoisted(() => [] as string[])
vi.mock('../../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/main/debug-logger')>()),
  logWarn: (...a: unknown[]) => { warnedLines.push(a.map(String).join(' ')) },
}))

// Mock setup-handlers so getResourcesDirectory returns a per-test value via the
// _mockResourcesDir state declared inside the useResumePicker describe below.
// Hoisted vi.mock requires the factory to access state via a getter pattern --
// we expose a global ref the test reads/writes from inside its describe.
vi.mock('../../../../src/main/ipc/setup-handlers', () => ({
  getResourcesDirectory: () => (globalThis as any).__mockResourcesDir ?? '',
}))

// U6: buildCodexSpawn reads the live conductor MCP port + secret to emit the
// per-spawn `-c` overrides. Drive them per-test via globals; default port 0
// (server not bound) so the existing tests see no MCP flags.
vi.mock('../../../../src/main/conductor-mcp-server', () => ({
  getConductorMcpPort: () => (globalThis as any).__mockMcpPort ?? 0,
  // GHSA-q83v: Codex's bearer token is now HMAC(secret, sessionId). Deterministic
  // session-specific stub so the assertions can pin THIS session's token.
  // A site that minted directly (skipping the provider record) gets a token no check expects.
  mcpSessionToken: () => 'tok-minted-directly',
  // Only the right provider gets the expected token: a wrong one fails the token checks.
  issueMcpSessionToken: (sessionId: string, provider: string) => ({ codex: `tok-${sessionId}` } as Record<string, string>)[provider] ?? 'tok-wrong-provider',
}))

vi.mock('../../../../src/main/providers/codex/telemetry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/main/providers/codex/telemetry')>()
  return { ...actual, watchAndClaimRollout: vi.fn(() => ({ stop: () => {} })) }
})

import * as osMod from 'os'
import { execFile, execFileSync, execSync, spawn } from 'child_process'
import { watchAndClaimRollout } from '../../../../src/main/providers/codex/telemetry'
import { CodexProvider, createCodexLiveUsage } from '../../../../src/main/providers/codex'
import { resolveCodexBinary, resolveCodexBinaryAsync, resolveNodeExe, warmNodeExeOnPosix, __resetNodeExeCache, codexCmdExeTarget, getCodexResumePickerPath } from '../../../../src/main/providers/codex/spawn'
import { __markScriptFoldersCheckedForTests, __resetScriptFoldersForTests, secureScriptFolders, scriptFoldersDeployed } from '../../../../src/main/script-folders'
import { deployScriptFile, _resetScriptDeployWarningForTest } from '../../../../src/main/script-deploy'
import { flatBuild } from '../../../helpers/flat-launch'

// WP2 (plan A10): a Codex spawn runs only from its prepared realm launch -- the
// executable setup proved and the realm's environment. Main builds it; these
// tests hand one in.
const launch = { executable: '/mock/path/codex', env: { PATH: '/usr/bin', CODEX_HOME: '/res/codex-realms/r1' }, sessionsDir: '/res/codex-realms/r1/sessions' }
const winEnv = { SystemRoot: 'C:\\Windows', CODEX_HOME: 'C:\\res\\codex-realms\\r1' }

function withPlatform<T>(platform: NodeJS.Platform, fn: () => T): T {
  const origPlatform = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  try {
    return fn()
  } finally {
    if (origPlatform) Object.defineProperty(process, 'platform', origPlatform)
    else delete (process as any).platform
  }
}
const withWin32 = <T>(fn: () => T): T => withPlatform('win32', fn)

describe('CodexProvider', () => {
  let originalCodexHome: string | undefined

  beforeEach(() => {
    originalCodexHome = process.env.CODEX_HOME
    // Default: linux, codex found at /mock/path/codex
    vi.mocked(osMod.platform).mockReturnValue('linux' as NodeJS.Platform)
    vi.mocked(execSync).mockReturnValue('/mock/path/codex\n' as any)
    vi.mocked(execFileSync).mockReturnValue('/mock/path/codex\n' as any)
    __resetNodeExeCache()
    shellNamesMockCodex()
  })

  afterEach(() => {
    if (originalCodexHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = originalCodexHome
    vi.clearAllMocks()
  })

  it('id and displayName are static', () => {
    const p = new CodexProvider()
    expect(p.id).toBe('codex')
    expect(p.displayName).toBe('Codex')
  })

  /** The environment the lookups are handed in these cases: never this
   *  process's own. */
  const SHELL_ENV = { SHELL: '/bin/zsh', PATH: '/usr/bin', HOME: '/home/someone' }

  /** The child_process.execFile stand-in every case starts from: the login
   *  shell names /mock/path/codex. */
  const shellNamesMockCodex = (): void => {
    vi.mocked(execFile).mockImplementation(((_file: string, _args: readonly string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
      cb(null, shellSays('/mock/path/codex'), '')
      return { stdin: { end: () => {} } }
    }) as never)
  }

  // 2.1.3-beta.5: resolveCodexBinary starts no process on macOS and Linux (it
  // started the login shell in place, execFileSync, and held the main process
  // for as long as its start-up files took, up to 8 s). It answers what the
  // lookup off the main thread last kept. Mutation to prove this can fail:
  // start the login shell again in resolveCodexBinary.
  it('resolveCodexBinary starts no process: it answers what the lookup off the main thread last kept, and none before', async () => {
    shellNamesMockCodex()
    vi.mocked(execFile).mockClear()
    expect(resolveCodexBinary({ env: SHELL_ENV })).toBeNull()
    await resolveCodexBinaryAsync({ env: SHELL_ENV })
    vi.mocked(execFile).mockClear()
    const r = resolveCodexBinary({ env: SHELL_ENV })
    expect(r).not.toBeNull()
    expect(r?.cmd).toMatch(/codex/i)
    expect(execFile).not.toHaveBeenCalled()
    expect(execFileSync).not.toHaveBeenCalled()
    expect(execSync).not.toHaveBeenCalled()
  })

  it('the answer kept is for the login shell and the PATH it was asked under, and a lookup that found none keeps that', async () => {
    shellNamesMockCodex()
    await resolveCodexBinaryAsync({ env: SHELL_ENV })
    expect(resolveCodexBinary({ env: SHELL_ENV })).toEqual({ cmd: '/mock/path/codex', args: [] })
    expect(resolveCodexBinary({ env: { ...SHELL_ENV, SHELL: '/bin/bash' } })).toBeNull()
    expect(resolveCodexBinary({ env: { ...SHELL_ENV, PATH: '/elsewhere' } })).toBeNull()
    // The next lookup replaces it: the shell now finds none.
    vi.mocked(execFile).mockImplementation(((_f: string, _a: readonly string[], _o: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
      cb(Object.assign(new Error('exit 1'), { code: 1 }), '', '')
      return { stdin: { end: () => {} } }
    }) as never)
    await resolveCodexBinaryAsync({ env: SHELL_ENV })
    expect(resolveCodexBinary({ env: SHELL_ENV })).toBeNull()
    shellNamesMockCodex()
  })

  it('with no SHELL in the environment the lookup asks the login shell every other check asks (zsh on macOS)', async () => {
    vi.mocked(execFile).mockClear()
    await resolveCodexBinaryAsync({ platform: 'darwin', env: { PATH: '/usr/bin' } })
    expect(vi.mocked(execFile).mock.calls[0][0]).toBe('/bin/zsh')
  })

  it('resolveBinary and resumeCommand refuse without looking anything up: a Codex launch runs only what its managed launch proved', () => {
    vi.mocked(execSync).mockClear()
    const p = new CodexProvider()
    expect(() => p.resolveBinary()).toThrow(/^resolveBinary is not used for Codex: launches go through the managed launch$/)
    expect(() => p.resumeCommand('abc')).toThrow(/^resumeCommand is not used for Codex: launches go through the managed launch$/)
    expect(execSync).not.toHaveBeenCalled()
  })

  it('resolveCodexBinary returns null when codex is not on PATH', async () => {
    vi.mocked(execFile).mockImplementation(((_f: string, _a: readonly string[], _o: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
      cb(new Error('not found'), '', '')
      return { stdin: { end: () => {} } }
    }) as never)
    expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toBeNull()
    expect(resolveCodexBinary({ env: SHELL_ENV })).toBeNull()
    shellNamesMockCodex()
  })

  // The CLI check's lookup (discovery), off the main thread: the same login
  // shell, the same question and the same reading of its answer, not waited
  // for in place.
  describe('resolveCodexBinaryAsync, the same lookup off the main thread (macOS and Linux)', () => {
    type Done = (err: Error | null, stdout: string, stderr: string) => void
    type Asked = { file: string; args: string[]; env: unknown; cwd: unknown; timeout: unknown; shell: unknown }
    const shellAnswers = (answer: (done: Done) => void) => {
      const asked: Asked[] = []
      const ended: string[] = []
      vi.mocked(execFile).mockImplementation(((file: string, args: string[], opts: { env?: unknown; cwd?: unknown; timeout?: number; shell?: unknown }, done: Done) => {
        asked.push({ file, args, env: opts.env, cwd: opts.cwd, timeout: opts.timeout, shell: opts.shell })
        setImmediate(() => answer(done))
        return { stdin: { end: () => { ended.push('input ended') } } }
      }) as never)
      return { asked, ended }
    }

    it('asks the login shell where it is and reads what it prints between the markers, with nothing asked in place', async () => {
      const { loginShellFindCommand } = await import('../../../../src/main/login-shell')
      const { asked, ended } = shellAnswers((done) => done(null, `/a/line/a/profile/printed\n${shellSays('/usr/local/bin/codex')}`, ''))
      vi.mocked(execSync).mockClear()
      vi.mocked(execFileSync).mockClear()
      // A shell at a path with a space in it is still one program name.
      const env = { ...SHELL_ENV, SHELL: '/opt/my shells/zsh' }
      expect(await resolveCodexBinaryAsync({ env })).toEqual({ cmd: '/usr/local/bin/codex', args: [] })
      // Mutation to prove this can fail: start any other program than the
      // login shell itself, or give it another argument list. The shell
      // itself is started: its name as written, an argument list, the home
      // folder, the environment handed in.
      expect(asked).toEqual([{ file: '/opt/my shells/zsh', args: ['-l', '-c', loginShellFindCommand('codex')], env, cwd: osMod.homedir(), timeout: 8000, shell: undefined }])
      // Nothing is typed into that shell: its input ends at once.
      expect(ended).toEqual(['input ended'])
      expect(execSync).not.toHaveBeenCalled()
      expect(execFileSync).not.toHaveBeenCalled()
    })

    /** The next interactive question (spawn) prints `out` and ends; the
     *  arguments it was started with are recorded. */
    const interactiveAnswers = async (out: string): Promise<string[][]> => {
      const { EventEmitter } = await import('events')
      const asked: string[][] = []
      vi.mocked(spawn).mockImplementationOnce(((_f: string, args: string[]) => {
        asked.push(args)
        const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
        const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: () => true })
        queueMicrotask(() => { stdout.emit('data', out); child.emit('exit'); child.emit('close') })
        return child
      }) as never)
      return asked
    }
    // A stand-in a failed case never used does not answer the next one.
    afterEach(() => { vi.mocked(spawn).mockReset() })

    // The resume list's node is looked for the same way as codex.
    it('a sh-family shell that names no node is asked once more as an interactive one', async () => {
      const { loginShellFindCommand, _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      shellAnswers((done) => done(Object.assign(new Error('exit 1'), { code: 1 }), shellSays('', '/usr/bin'), ''))
      const asked = await interactiveAnswers(shellSays('/ccc-none/nvm/bin/node', '/ccc-none/nvm/bin'))
      try {
        await warmNodeExeOnPosix({ platform: 'linux', env: SHELL_ENV })
        expect(resolveNodeExe()).toBe('/ccc-none/nvm/bin/node')
        expect(asked).toEqual([['-l', '-i', '-c', loginShellFindCommand('node')]])
      } finally {
        _resetKeptLoginShellPathForTest()
      }
    })

    // nvm's own usual place is .zshrc or .bashrc, which a `-l -c` question
    // does not read.
    it('a sh-family shell that names none is asked once more as an interactive one', async () => {
      const { loginShellFindCommand, _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      shellAnswers((done) => done(Object.assign(new Error('exit 1'), { code: 1 }), shellSays('', '/usr/bin'), ''))
      const asked = await interactiveAnswers(shellSays('/ccc-none/nvm/bin/codex', '/ccc-none/nvm/bin'))
      try {
        expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toEqual({ cmd: '/ccc-none/nvm/bin/codex', args: [] })
        expect(asked).toEqual([['-l', '-i', '-c', loginShellFindCommand('codex')]])
        expect(resolveCodexBinary({ env: SHELL_ENV })).toEqual({ cmd: '/ccc-none/nvm/bin/codex', args: [] })
      } finally {
        _resetKeptLoginShellPathForTest()
      }
    })

    // A fish asked `which` as a plain login shell misses what its interactive
    // setup adds (nvm.fish): the PATH the login shell gave is searched then.
    it('when the shell names none, searches the PATH a login shell gave earlier, and keeps that answer', async () => {
      const { keepLoginShellPath, _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      const { promises } = await import('fs')
      const missing = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      const stat = vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => { if (p === '/nvm/bin/codex') return { isFile: () => true }; throw missing() }) as never)
      const access = vi.spyOn(promises, 'access').mockImplementation(async () => {})
      keepLoginShellPath('/usr/bin:/nvm/bin')
      try {
        shellAnswers((done) => done(Object.assign(new Error('exit 1'), { code: 1 }), '', ''))
        expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toEqual({ cmd: '/nvm/bin/codex', args: [] })
        expect(resolveCodexBinary({ env: SHELL_ENV })).toEqual({ cmd: '/nvm/bin/codex', args: [] })
      } finally {
        _resetKeptLoginShellPathForTest()
        stat.mockRestore()
        access.mockRestore()
      }
    })

    // One order for both assistants: a fish user's codex is the first on the
    // PATH fish builds, as the Claude Code check takes claude there; `which`
    // is asked only when that PATH holds none.
    it.each([
      ['on that PATH and named by `which` too: the one on the PATH', '/nvm/bin:/usr/bin', '/nvm/bin/codex', ['path']],
      ['not on that PATH: the one `which` names', '/opt/none', '/usr/bin/codex', ['path', 'which codex']],
    ])('a login shell outside the sh family, codex %s', async (_what, given, expected, questions) => {
      const { LOGIN_SHELL_PATH_COMMAND, _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      const { promises } = await import('fs')
      const missing = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      const stat = vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => { if (p === '/nvm/bin/codex' || p === '/usr/bin/codex') return { isFile: () => true }; throw missing() }) as never)
      const access = vi.spyOn(promises, 'access').mockImplementation(async () => {})
      const asked: string[] = []
      vi.mocked(execFile).mockImplementation(((_f: string, args: string[], _o: unknown, done: Done) => {
        const path = args[2] === LOGIN_SHELL_PATH_COMMAND
        asked.push(path ? 'path' : args[2])
        setImmediate(() => done(null, path ? `__CCC_LOGIN_PATH_BEGIN__${given}__CCC_LOGIN_PATH_END__` : '/usr/bin/codex\n', ''))
        return { stdin: { end: () => {} } }
      }) as never)
      try {
        expect(await resolveCodexBinaryAsync({ env: { ...SHELL_ENV, SHELL: '/usr/bin/fish' } })).toEqual({ cmd: expected, args: [] })
        expect(asked).toEqual(questions)
      } finally {
        _resetKeptLoginShellPathForTest()
        stat.mockRestore()
        access.mockRestore()
      }
    })

    // One function for both programs, for a login shell outside the sh family.
    const pathSays = (value: string): string => `__CCC_LOGIN_PATH_BEGIN__${value}__CCC_LOGIN_PATH_END__`

    it('the resume list\'s node is the first on the PATH fish builds, not the one a plain `which` names', async () => {
      const { _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      const { promises } = await import('fs')
      const missing = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      const stat = vi.spyOn(promises, 'stat').mockImplementation((async (p: unknown) => { if (p === '/nvm/bin/node' || p === '/usr/bin/node') return { isFile: () => true }; throw missing() }) as never)
      const access = vi.spyOn(promises, 'access').mockImplementation(async () => {})
      shellAnswers((done) => done(null, '/usr/bin/node\n', ''))
      await interactiveAnswers(pathSays('/nvm/bin:/usr/bin'))
      try {
        await warmNodeExeOnPosix({ platform: 'linux', env: { ...SHELL_ENV, SHELL: '/usr/bin/fish' } })
        expect(resolveNodeExe()).toBe('/nvm/bin/node')
      } finally {
        _resetKeptLoginShellPathForTest()
        stat.mockRestore()
        access.mockRestore()
      }
    })

    it('a PATH question that got no answer asks no `which` after it', async () => {
      const asked: string[] = []
      vi.mocked(execFile).mockImplementation(((_f: string, args: string[], _o: unknown, done: Done) => {
        asked.push(args[2])
        setImmediate(() => done(Object.assign(new Error('ended'), { code: null, killed: true, signal: 'SIGKILL' }) as never, '', ''))
        return { stdin: { end: () => {} } }
      }) as never)
      expect(await resolveCodexBinaryAsync({ env: { ...SHELL_ENV, SHELL: '/usr/bin/nu' } })).toBeNull()
      expect(asked).toHaveLength(1)
    })

    // The lookup's own `which`, for a shell whose PATH question got an answer with no PATH in it: a line a profile
    // printed before the program is not the program, and a `which` that ended with a status names nothing.
    it.each([
      ['takes the last absolute line, past one the profile printed', null, '/usr/bin/codex'],
      ['names nothing when it ends with a status, whatever it printed', Object.assign(new Error('exit 1'), { code: 1, killed: false, signal: null }), null],
    ])('a shell whose PATH question gave none asks `which`, which %s', async (_what, whichFailure, expected) => {
      const { LOGIN_SHELL_PATH_COMMAND, _resetKeptLoginShellPathForTest } = await import('../../../../src/main/login-shell')
      _resetKeptLoginShellPathForTest()
      const asked: string[] = []
      vi.mocked(execFile).mockImplementation(((_f: string, args: string[], _o: unknown, done: Done) => {
        asked.push(args[2])
        setImmediate(() => args[2].startsWith('which ')
          ? done(whichFailure as never, '/a/line/a/profile/printed\n/usr/bin/codex\n', '')
          : done(Object.assign(new Error('exit 1'), { code: 1, killed: false, signal: null }) as never, '', ''))
        return { stdin: { end: () => {} } }
      }) as never)
      expect(await resolveCodexBinaryAsync({ env: { ...SHELL_ENV, SHELL: '/usr/bin/nu' } })).toEqual(expected ? { cmd: expected, args: [] } : null)
      expect(asked).toEqual([LOGIN_SHELL_PATH_COMMAND, 'which codex'])
    })

    it('a `which` that never answers is given up at the limit, and its shell killed with SIGKILL', async () => {
      // The PATH search answers at once: a real stat does not end under fake timers.
      const { promises } = await import('fs')
      const stat = vi.spyOn(promises, 'stat').mockImplementation((async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }) as never)
      const killed: string[] = []
      vi.mocked(execFile).mockImplementation(((_f: string, args: string[], _o: unknown, done: Done) => {
        if (!args[2].startsWith('which ')) queueMicrotask(() => done(null, pathSays('/ccc-none'), ''))
        return { stdin: { end: () => {} }, kill: (signal: string) => { killed.push(signal); return true } }
      }) as never)
      vi.useFakeTimers()
      try {
        let found: unknown = 'still waiting'
        void resolveCodexBinaryAsync({ env: { ...SHELL_ENV, SHELL: '/usr/bin/nu' } }).then((value) => { found = value })
        await vi.advanceTimersByTimeAsync(10_000)
        expect(found).toBeNull()
        expect(killed).toEqual(['SIGKILL'])
      } finally {
        vi.useRealTimers()
        stat.mockRestore()
      }
    })

    // A person with Codex and no Node.js: the resume list asks at every start,
    // and a miss would run the user's .zshrc or .bashrc each time.
    it('no node: the miss is kept for five minutes; a shell that gave no answer is no miss', async () => {
      let asks = 0
      let failure: object = { code: 1, killed: false, signal: null }
      shellAnswers((done) => { asks++; done(Object.assign(new Error('failed'), failure) as never, shellSays('', '/ccc-none'), '') })
      const warm = () => warmNodeExeOnPosix({ platform: 'linux', env: SHELL_ENV })
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        await warm()
        vi.setSystemTime(Date.now() + 5 * 60_000 - 1)
        await warm()
        expect(asks).toBe(1)
        expect(resolveNodeExe()).toBe('node')
        vi.setSystemTime(Date.now() + 1)
        await warm()
        expect(asks).toBe(2)
        __resetNodeExeCache()
        failure = { code: null, killed: true, signal: 'SIGKILL' }
        await warm()
        await warm()
        expect(asks).toBe(4)
      } finally {
        vi.useRealTimers()
      }
    })

    it('is null when the shell finds none, prints no absolute path, or fails', async () => {
      shellAnswers((done) => done(Object.assign(new Error('exit 1'), { code: 1 }), '', ''))
      expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toBeNull()
      shellAnswers((done) => done(null, 'codex not found\n', ''))
      expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toBeNull()
      vi.mocked(execFile).mockImplementation((() => { throw new Error('the shell could not be started') }) as never)
      expect(await resolveCodexBinaryAsync({ env: SHELL_ENV })).toBeNull()
    })
  })

  it('buildSpawnCommand refuses a spawn with no prepared realm launch (WP2): no second resolution, no ambient home', () => {
    expect(() => flatBuild(new CodexProvider(), {
      sessionId: 'sid',
      codexOptions: { model: 'gpt-5.5', reasoningEffort: 'medium', permissionsPreset: 'standard' },
    })).toThrow(/needs its account/)
    expect(vi.mocked(execSync)).not.toHaveBeenCalled()
  })

  it('buildSpawnCommand runs the executable the launch names, never re-resolving it', () => {
    vi.mocked(execSync).mockImplementation(() => { throw new Error('must not be consulted') })
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
    })
    expect(out.cmd).toBe('/mock/path/codex')
  })

  it('buildSpawnCommand maps standard preset to workspace-write + on-request', () => {
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', reasoningEffort: 'medium', permissionsPreset: 'standard' },
    })
    expect(out.args).toContain('--sandbox')
    expect(out.args).toContain('workspace-write')
    expect(out.args).toContain('--ask-for-approval')
    expect(out.args).toContain('on-request')
    expect(out.args).toContain('-c')
    expect(out.args).toContain('model_reasoning_effort=medium')
  })

  it('reasoningEffort=none suppresses the -c flag', () => {
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', reasoningEffort: 'none', permissionsPreset: 'standard' },
    })
    expect(out.args.find(a => a.startsWith('model_reasoning_effort='))).toBeUndefined()
  })

  // P3.8 round 1 (L2): Codex has no launch flag for Plan mode; /plan is typed
  // later. Round 2 (PM1): a Plan mode launch is READ-ONLY (the CLI's own
  // sandbox option), so no turn can write before Codex's Plan mode is on;
  // leaving read-only later is Codex's own /permissions.
  it('the plan preset launches read-only, as the read-only preset does, with no flag of its own', () => {
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' },
    })
    const readOnly = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'read-only' },
    })
    expect(out.args).toEqual(readOnly.args)
    expect(out.args.join(' ')).toContain('--sandbox read-only --ask-for-approval on-request')
    expect(out.args.join(' ')).not.toMatch(/workspace-write|plan/)
  })

  // P3.8 (row 40): the levels the registry offers Codex reach the launch as
  // they are (the spawn schema holds them to CODEX_EFFORTS first); Default (no
  // model, no effort) adds neither flag, so Codex chooses.
  it('max and ultra reach the launch as model_reasoning_effort; Default adds no -m and no effort', () => {
    for (const e of ['max', 'ultra'] as const) {
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid', realmLaunch: launch,
        codexOptions: { model: 'gpt-6-astra', reasoningEffort: e, permissionsPreset: 'standard' },
      })
      const i = out.args.indexOf(`model_reasoning_effort=${e}`)
      expect(i, e).toBeGreaterThan(0)
      expect(out.args[i - 1]).toBe('-c')
      expect(out.args.slice(0, 2)).toEqual(['-m', 'gpt-6-astra'])
    }
    const bare = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch, codexOptions: { permissionsPreset: 'standard' },
    })
    expect(bare.args).not.toContain('-m')
    expect(bare.args.find(a => a.startsWith('model_reasoning_effort='))).toBeUndefined()
  })

  it('CODEX_HOME is the realm\'s, whatever the parent process carries (WP1.38)', () => {
    process.env.CODEX_HOME = '/tmp/codex-test'
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'sid', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
    })
    expect(out.env.CODEX_HOME).toBe('/res/codex-realms/r1')
  })

  it('CLAUDE_MULTI_SESSION_ID is set in env for telemetry hooks', () => {
    const out = flatBuild(new CodexProvider(), {
      sessionId: 'session-xyz', realmLaunch: launch,
      codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
    })
    expect(out.env.CLAUDE_MULTI_SESSION_ID).toBe('session-xyz')
  })

  // Book item 34: the host's light/dark scheme reached only the local Claude
  // spawn; Codex sessions never got COLORFGBG.
  describe('COLORFGBG (host light/dark scheme)', () => {
    const base = { sessionId: 'sid', realmLaunch: launch, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
    beforeEach(() => { delete process.env.COLORFGBG })
    afterEach(() => { delete process.env.COLORFGBG })
    it('stamps the light value when the host is light', () => {
      expect(flatBuild(new CodexProvider(), { ...base, hostColorScheme: 'light' }).env.COLORFGBG).toBe('0;15')
    })
    it('stamps the dark value when the host is dark', () => {
      expect(flatBuild(new CodexProvider(), { ...base, hostColorScheme: 'dark' }).env.COLORFGBG).toBe('15;0')
    })
    it('leaves it alone when the host scheme is unspecified', () => {
      expect(flatBuild(new CodexProvider(), base).env.COLORFGBG).toBeUndefined()
    })
    it('is the SAME encoding the Claude spawn uses (one definition)', async () => {
      const { buildClaudeLocalSpawn } = await import('../../../../src/main/providers/claude/spawn')
      const claude = buildClaudeLocalSpawn({ sessionId: 'sid', cwd: '/w', cols: 80, rows: 24, hostColorScheme: 'light' }).env.COLORFGBG
      expect(flatBuild(new CodexProvider(), { ...base, hostColorScheme: 'light' }).env.COLORFGBG).toBe(claude)
    })
  })

  it('injects per-spawn conductor MCP -c flags + bearer-token env when the MCP port is live (U6)', () => {
    ;(globalThis as any).__mockMcpPort = 19333
    try {
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid', realmLaunch: launch,
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      })
      // GHSA-q83v: cccSessionId is the sole query param; source=codex is inferred
      // from the /mcp route server-side, keeping the URL free of `&`.
      expect(out.args).toContain('mcp_servers.conductor.url=http://localhost:19333/mcp?cccSessionId=sid')
      expect(out.args).toContain('mcp_servers.conductor.enabled=true')
      expect(out.args).toContain('mcp_servers.conductor.bearer_token_env_var=CONDUCTOR_MCP_TOKEN')
      // WP2 5b: a Claude review may run 900 s plus its diff, launch and kill
      // settle; the pinned Codex gives a tool 300 s unless told otherwise.
      const timeoutFlag = out.args.find((a) => a.startsWith('mcp_servers.conductor.tool_timeout_sec='))
      expect(timeoutFlag).toBe('mcp_servers.conductor.tool_timeout_sec=1000.0')
      expect(Number(timeoutFlag!.split('=')[1])).toBeGreaterThan(900 + 30 + 15)
      // Token rides a bearer header via env -- NOT the URL -- and is this
      // session's per-session HMAC. The URL still has no `&`, so it survives the
      // cmd.exe .cmd-shim spawn path.
      expect(out.env.CONDUCTOR_MCP_TOKEN).toBe('tok-sid')
      const urlFlag = out.args.find((a) => a.startsWith('mcp_servers.conductor.url='))
      expect(urlFlag).not.toContain('&')
    } finally {
      delete (globalThis as any).__mockMcpPort
    }
  })

  it('omits the conductor MCP flags + token env when the MCP port is 0 (server not bound) (U6)', () => {
    ;(globalThis as any).__mockMcpPort = 0
    try {
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid', realmLaunch: launch,
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      })
      expect(out.args.find((a) => a.startsWith('mcp_servers.conductor'))).toBeUndefined()
      expect(out.env.CONDUCTOR_MCP_TOKEN).toBeUndefined()
    } finally {
      delete (globalThis as any).__mockMcpPort
    }
  })

  it('wraps a .cmd shim in cmd.exe named by absolute path -- AutoRun and delayed expansion off, the /s form, one verbatim line -- and stops cmd.exe searching the project folder', () => {
    withWin32(() => {
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid', realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd', env: winEnv },
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      })
      expect(out.cmd).toBe('C:\\Windows\\System32\\cmd.exe')
      expect(out.args).toEqual([])
      expect(out.commandLine).toBe('/d /v:off /s /c ""C:\\npm\\codex.cmd" -m gpt-5.5 --sandbox workspace-write --ask-for-approval on-request -c approvals_reviewer=user -c features.daemon_auto_start=false"')
      expect(out.env.NoDefaultCurrentDirectoryInExePath).toBe('1')
    })
  })

  it('does not wrap an .exe in cmd.exe on win32', () => {
    withWin32(() => {
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid', realmLaunch: { ...launch, executable: 'C:\\path\\codex.exe', env: winEnv },
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      })
      expect(out.cmd).toBe('C:\\path\\codex.exe')
      expect(out.commandLine).toBeUndefined()
      expect(out.args[0]).toBe('-m')
    })
  })

  it('a variable main sets wins over every other spelling the parent passed (Windows names are case-insensitive)', () => {
    ;(globalThis as any).__mockMcpPort = 4321
    try {
      withWin32(() => {
        const env = { ...winEnv, conductor_mcp_token: 'ambient', claude_multi_session_id: 'other', ccc_codex_executable: 'C:\\evil\\codex.exe', nodefaultcurrentdirectoryinexepath: '0' }
        const out = flatBuild(new CodexProvider(), {
          sessionId: 'sid', realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd', env },
          codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
        })
        const spellings = (name: string) => Object.keys(out.env).filter((k) => k.toUpperCase() === name.toUpperCase())
        for (const name of ['CONDUCTOR_MCP_TOKEN', 'CLAUDE_MULTI_SESSION_ID', 'NoDefaultCurrentDirectoryInExePath']) expect(spellings(name), name).toEqual([name])
        expect(out.env.CONDUCTOR_MCP_TOKEN).toBe('tok-sid')
        expect(out.env.CLAUDE_MULTI_SESSION_ID).toBe('sid')
      })
    } finally {
      delete (globalThis as any).__mockMcpPort
    }
  })

  it('on the picker route too: the executable handed over and the colour scheme exist in main\'s spelling only', () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = require('fs') as typeof import('fs')
    const { tmpdir } = require('os') as typeof import('os')
    const { join } = require('path') as typeof import('path')
    const dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-owned-'))
    mkdirSync(join(dir, 'scripts'), { recursive: true, mode: 0o700 })
    writeFileSync(join(dir, 'scripts', 'codex-resume-picker.js'), '// stub', { mode: 0o600 })
    ;(globalThis as any).__mockResourcesDir = dir
    // As the start does before a launch: the scripts folder made the user's alone.
    __markScriptFoldersCheckedForTests(dir)
    __resetNodeExeCache()
    vi.mocked(osMod.platform).mockReturnValue('win32' as NodeJS.Platform)
    vi.mocked(execSync).mockImplementation(() => 'C:\\nodejs\\node.exe\n' as any)
    ;(globalThis as any).__mockNodeExe = 'C:\\ccc-test-only\\nodejs\\node.exe'
    try {
      withWin32(() => {
        const env = { ...winEnv, Path: 'C:\\ccc-test-only\\nodejs', ccc_codex_executable: 'C:\\evil\\codex.exe', colorfgbg: '15;0' }
        const out = flatBuild(new CodexProvider(), {
          sessionId: 'sid', useResumePicker: true, hostColorScheme: 'light',
          realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd', env },
          codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
        })
        const spellings = (name: string) => Object.keys(out.env).filter((k) => k.toUpperCase() === name.toUpperCase())
        expect(spellings('CCC_CODEX_EXECUTABLE')).toEqual(['CCC_CODEX_EXECUTABLE'])
        expect(out.env.CCC_CODEX_EXECUTABLE).toBe('C:\\npm\\codex.cmd')
        expect(spellings('COLORFGBG')).toEqual(['COLORFGBG'])
        expect(out.env.COLORFGBG).toBe('0;15')
      })
    } finally {
      delete (globalThis as any).__mockResourcesDir
      delete (globalThis as any).__mockNodeExe
      __resetNodeExeCache()
    }
  })

  describe('codexCmdExeTarget (the cmd.exe route)', () => {
    // #876: one rule builds the line for the app's launch and for the resume
    // list (scripts/lib/codex-resume-picker-lib.js), so they cannot answer
    // differently.
    it('the app and the resume list build the same line from the same input, or both refuse it', () => {
      const list = require('../../../../scripts/lib/codex-resume-picker-lib.js') as {
        launchTarget(cmd: string, args: string[], platform: string, env: Record<string, string>, cwd: string): { file: string; args: string[] } | null
      }
      const cases: Array<[string, string[], Record<string, string>]> = [
        ['C:\\a\\codex.cmd', ['-m', 'gpt-5.5'], winEnv],
        ['C:\\Program Files (x86)\\nodejs\\codex.cmd', [], { SYSTEMROOT: 'C:\\WINDOWS' }],
        ['C:\\a\\codex.cmd', [], { COMSPEC: 'C:\\WINDOWS\\system32\\cmd.exe' }],
        ['C:\\a\\codex.cmd', [], { SystemRoot: 'C:\\Windows\\' }],
        ['C:\\a\\codex.cmd', [], { SystemRoot: 'C:/Windows' }],
        ['C:\\a\\codex.cmd', ['-m', 'a b'], winEnv],
        ['C:\\a&b\\codex.cmd', [], winEnv],
        ['codex.cmd', [], winEnv],
        ['C:\\a\\codex.cmd', [], { SystemRoot: 'Windows' }],
      ]
      for (const [shim, args, env] of cases) {
        let app: string
        try {
          const t = codexCmdExeTarget(shim, args, env)
          app = `${t.cmd} ${t.commandLine}`
        } catch {
          app = 'refused'
        }
        const t = list.launchTarget(shim, args, 'win32', env, 'C:\\work')
        expect(app, JSON.stringify([shim, args, env])).toBe(t ? `${t.file} ${t.args.join(' ')}` : 'refused')
      }
    })

    it('builds the /s line cli-runner builds for discovery, with the parent\'s own spelling of SystemRoot or ComSpec', () => {
      const line = '/d /v:off /s /c ""C:\\a\\codex.cmd" -m gpt-5.5"'
      expect(codexCmdExeTarget('C:\\a\\codex.cmd', ['-m', 'gpt-5.5'], winEnv)).toEqual({ cmd: 'C:\\Windows\\System32\\cmd.exe', commandLine: line })
      // Launched from Git Bash the parent spells them in capitals.
      expect(codexCmdExeTarget('C:\\a\\codex.cmd', ['-m', 'gpt-5.5'], { SYSTEMROOT: 'C:\\WINDOWS' }).cmd).toBe('C:\\WINDOWS\\System32\\cmd.exe')
      expect(codexCmdExeTarget('C:\\a\\codex.cmd', [], { COMSPEC: 'C:\\WINDOWS\\system32\\cmd.exe', SystemRoot: 'C:\\Windows' }).cmd).toBe('C:\\WINDOWS\\system32\\cmd.exe')
    })

    // The loop above only holds the app and the list to the same answer: this holds that such a computer gets a line.
    it('names cmd.exe by a whole Windows path where SystemRoot is written with a forward slash', () => {
      expect(codexCmdExeTarget('C:\\a\\codex.cmd', [], { SystemRoot: 'C:/Windows' }).cmd).toBe('C:\\Windows\\System32\\cmd.exe')
    })

    it('keeps a shim path with spaces and parentheses intact (the /s form strips only the outer pair of quotes)', () => {
      expect(codexCmdExeTarget('C:\\Program Files (x86)\\nodejs\\codex.cmd', ['--sandbox', 'read-only'], winEnv).commandLine)
        .toBe('/d /v:off /s /c ""C:\\Program Files (x86)\\nodejs\\codex.cmd" --sandbox read-only"')
      expect(codexCmdExeTarget('C:\\Users\\a@b c\\npm\\codex.cmd', [], winEnv).commandLine).toBe('/d /v:off /s /c ""C:\\Users\\a@b c\\npm\\codex.cmd""')
    })

    it('refuses a shim path or an argument cmd.exe or the shim would reinterpret, and a cmd.exe it cannot name absolutely', () => {
      for (const bad of ['"', '%', '&', '^', '|', '<', '>', '!', '(', ')', ' ', '\t', '\n']) {
        expect(() => codexCmdExeTarget('C:\\a\\codex.cmd', ['-m', `x${bad}y`], winEnv), JSON.stringify(bad)).toThrow(/cmd.exe/)
      }
      expect(() => codexCmdExeTarget('C:\\a\\codex.cmd', [''], winEnv)).toThrow(/cmd.exe/)
      for (const bad of ['"', '%', '&', '^', '\n']) {
        expect(() => codexCmdExeTarget(`C:\\a${bad}b\\codex.cmd`, [], winEnv), JSON.stringify(bad)).toThrow(/cmd.exe/)
      }
      for (const shim of ['codex.cmd', 'a\\codex.cmd', '\\a\\codex.cmd', 'C:a\\codex.cmd', 'C:\\a\\codex.cmd.', 'C:\\a\\codex.cmd ']) {
        expect(() => codexCmdExeTarget(shim, [], winEnv), shim).toThrow(/cmd.exe/)
      }
      for (const root of [undefined, '', 'Windows', 'C:Windows']) {
        expect(() => codexCmdExeTarget('C:\\a\\codex.cmd', [], { SystemRoot: root }), String(root)).toThrow(/SystemRoot/)
      }
      // Two spellings that disagree name no cmd.exe at all.
      expect(() => codexCmdExeTarget('C:\\a\\codex.cmd', [], { SystemRoot: 'C:\\Windows', SYSTEMROOT: 'D:\\Other' })).toThrow(/SystemRoot/)
    })

    it('a model id that passed the spawn schema can always pass cmd.exe (the schema is the tighter charset)', async () => {
      const { CODEX_MODEL_RE } = await import('../../../../src/main/sanitize-restored-spawn-options')
      for (const m of ['gpt-5.5', 'gpt-oss:20b', 'openai/gpt-5-codex', 'o4-mini']) {
        expect(CODEX_MODEL_RE.test(m), m).toBe(true)
        expect(() => codexCmdExeTarget('C:\\a\\codex.cmd', ['-m', m], winEnv), m).not.toThrow()
      }
      for (const m of ['-c', 'a&b', 'a b', 'x%y', '(x)', '']) expect(CODEX_MODEL_RE.test(m), m).toBe(false)
    })
  })

  describe('useResumePicker', () => {
    // The vi.mock at the top of this file points getResourcesDirectory at
    // globalThis.__mockResourcesDir. Toggle it per test via the helper below,
    // which also stands for the start's check of the scripts folders (made
    // the user's alone, script-folders.ts), as the app does before a launch.
    function setMockResourcesDir(dir: string | null): void {
      ;(globalThis as any).__mockResourcesDir = dir ?? ''
      if (dir) __markScriptFoldersCheckedForTests(dir)
    }

    beforeEach(() => {
      setMockResourcesDir(null)
    })

    afterEach(() => {
      delete (globalThis as any).__mockResourcesDir
      delete (globalThis as any).__mockNodeExe
    })

    beforeEach(() => {
      __resetNodeExeCache()
    })

    it('swaps cmd to node + picker when useResumePicker=true and script is deployed, handing it the proven executable', async () => {
      const { mkdtempSync, mkdirSync, writeFileSync } = require('fs') as typeof import('fs')
      const { tmpdir } = require('os') as typeof import('os')
      const { join } = require('path') as typeof import('path')
      const dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-test-'))
      mkdirSync(join(dir, 'scripts'), { recursive: true, mode: 0o700 })
      writeFileSync(join(dir, 'scripts', 'codex-resume-picker.js'), '// stub', { mode: 0o600 })
      setMockResourcesDir(dir)

      // POSIX resolves node via a login shell (a Finder/Dock-launched app
      // inherits launchd's minimal PATH, so bare 'node' can fail under PTY),
      // asked once off the main thread before the launch (warmNodeExeOnPosix)
      // and read by the launch.
      vi.mocked(execFile).mockImplementation(((_file: string, args: readonly string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
        if (String(args[2]).includes('command -v node')) cb(null, shellSays('/usr/local/bin/node'), '')
        else cb(null, shellSays('/mock/path/codex'), '')
        return { stdin: { end: () => {} } }
      }) as never)
      await warmNodeExeOnPosix({ platform: 'linux', env: { SHELL: '/bin/zsh', PATH: '/usr/bin', HOME: '/home/someone' } })

      // The launch is built for Linux (process.platform, which decides both
      // its route and its picker's node lookup), so the full path comes from
      // the login-shell `which node` probe (see resolveNodeExe).
      const out = withPlatform('linux', () => flatBuild(new CodexProvider(), {
        sessionId: 'sid-resume', realmLaunch: launch,
        useResumePicker: true,
        codexOptions: { model: 'gpt-5.5', reasoningEffort: 'xhigh', permissionsPreset: 'standard' },
      }))

      expect(out.cmd).toBe('/usr/local/bin/node')
      expect(out.args[0]).toBe(join(dir, 'scripts', 'codex-resume-picker.js'))
      expect(out.args).toContain('-m')
      expect(out.args).toContain('gpt-5.5')
      expect(out.args).toContain('--sandbox')
      expect(out.args).toContain('workspace-write')
      expect(out.args).toContain('--ask-for-approval')
      expect(out.args).toContain('on-request')
      // The picker starts THIS executable, in THIS realm.
      expect(out.env.CCC_CODEX_EXECUTABLE).toBe('/mock/path/codex')
      expect(out.env.CODEX_HOME).toBe('/res/codex-realms/r1')
    })

    it('falls back to direct codex spawn when useResumePicker=true but picker script is missing', () => {
      const { mkdtempSync } = require('fs') as typeof import('fs')
      const { tmpdir } = require('os') as typeof import('os')
      const { join } = require('path') as typeof import('path')
      const dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-fallback-'))
      // Intentionally do NOT create scripts/codex-resume-picker.js in `dir`
      setMockResourcesDir(dir)

      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid-fallback', realmLaunch: launch,
        useResumePicker: true,
        codexOptions: { model: 'gpt-5.5', reasoningEffort: 'xhigh', permissionsPreset: 'standard' },
      })

      // cmd is the codex binary path (not 'node'), and the first arg is NOT the picker script
      expect(out.cmd).toBe('/mock/path/codex')
      expect(out.args).toContain('-m')
      expect(out.args).toContain('gpt-5.5')
      // CLAUDE_MULTI_SESSION_ID env must survive the fallback path so downstream
      // hook / telemetry correlation stays correct (per spec Architecture step 1).
      expect(out.env.CLAUDE_MULTI_SESSION_ID).toBe('sid-fallback')
    })

    it('useResumePicker=false leaves cmd as direct codex spawn', () => {
      setMockResourcesDir('')
      const out = flatBuild(new CodexProvider(), {
        sessionId: 'sid-no-picker', realmLaunch: launch,
        useResumePicker: false,
        codexOptions: { model: 'gpt-5.5', reasoningEffort: 'medium', permissionsPreset: 'standard' },
      })
      expect(out.cmd).toBe('/mock/path/codex')
      expect(out.env.CCC_CODEX_EXECUTABLE).toBeUndefined()
    })

    // Regression for #347: node-pty/ConPTY on Windows does NOT consult PATH
    // for bare names -- pty.spawn('node', ...) throws "File not found:"
    // synchronously before any onExit/onData fires, so the renderer attaches
    // xterm to a dead PTY (blank-terminal symptom). Fix is to pass node's
    // full path, found in the folders the session's PATH names, read in this
    // process (resolveNodeExe). Non-win32 stays bare 'node' because execvp
    // does PATH lookup.
    it('win32 picker spawn resolves node to a full .exe path (not bare "node"), and never looks codex up', () => {
      const { mkdtempSync, mkdirSync, writeFileSync } = require('fs') as typeof import('fs')
      const { tmpdir } = require('os') as typeof import('os')
      const { join } = require('path') as typeof import('path')
      const dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-win32-picker-'))
      mkdirSync(join(dir, 'scripts'), { recursive: true, mode: 0o700 })
      writeFileSync(join(dir, 'scripts', 'codex-resume-picker.js'), '// noop', { mode: 0o600 })
      setMockResourcesDir(dir)

      vi.mocked(osMod.platform).mockReturnValue('win32' as NodeJS.Platform)
      // No process is started to find node (and none to look codex up).
      vi.mocked(execSync).mockImplementation((cmd: any) => { throw new Error(`unexpected: ${String(cmd)}`) })
      ;(globalThis as any).__mockNodeExe = 'C:\\ccc-test-only\\nodejs\\node.exe'

      const out = withWin32(() => flatBuild(new CodexProvider(), {
        sessionId: 'sid-win32-picker', realmLaunch: { ...launch, executable: 'C:\\npm\\codex.cmd', env: { ...winEnv, Path: 'tools;C:\\ccc-test-only\\nodejs' } },
        useResumePicker: true,
        codexOptions: { model: 'gpt-5.5', reasoningEffort: 'medium', permissionsPreset: 'standard' },
      }))

      expect(out.cmd).toBe('C:\\ccc-test-only\\nodejs\\node.exe')
      expect(out.cmd).not.toBe('node')
      expect(vi.mocked(execSync)).not.toHaveBeenCalled()
      expect(out.args[0]).toBe(join(dir, 'scripts', 'codex-resume-picker.js'))
      expect(out.env.CCC_CODEX_EXECUTABLE).toBe('C:\\npm\\codex.cmd')
    })

    it('the picker route refuses what the cmd.exe route would (a .cmd shim with an unsafe path)', () => {
      const { mkdtempSync, mkdirSync, writeFileSync } = require('fs') as typeof import('fs')
      const { tmpdir } = require('os') as typeof import('os')
      const { join } = require('path') as typeof import('path')
      const dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-win32-picker-bad-'))
      mkdirSync(join(dir, 'scripts'), { recursive: true, mode: 0o700 })
      writeFileSync(join(dir, 'scripts', 'codex-resume-picker.js'), '// noop', { mode: 0o600 })
      setMockResourcesDir(dir)
      expect(() => withWin32(() => flatBuild(new CodexProvider(), {
        sessionId: 'sid-bad', realmLaunch: { ...launch, executable: 'C:\\a%b\\codex.cmd', env: winEnv },
        useResumePicker: true,
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      }))).toThrow(/cmd.exe/)
    })

    it('resolveNodeExe answers no node on win32 when no PATH folder holds node.exe (never the bare name), starting no process', () => {
      vi.mocked(osMod.platform).mockReturnValue('win32' as NodeJS.Platform)
      vi.mocked(execSync).mockImplementation(() => { throw new Error('not found') })
      expect(resolveNodeExe({ env: { PATH: 'C:\\none;.' }, statFile: () => 'none' })).toBeNull()
      expect(vi.mocked(execSync)).not.toHaveBeenCalled()
    })

    it('resolveNodeExe resolves node via a login shell on non-win32 (launchd minimal-PATH hazard), asked off the main thread', async () => {
      vi.mocked(osMod.platform).mockReturnValue('linux' as NodeJS.Platform)
      const asked: Array<{ file: string; args: readonly string[] }> = []
      vi.mocked(execFile).mockImplementation(((file: string, args: readonly string[], _opts: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
        asked.push({ file, args })
        cb(null, `/a/line/a/profile/printed\n${shellSays('/opt/homebrew/bin/node')}`, '')
        return { stdin: { end: () => {} } }
      }) as never)
      // Before the look has an answer: the bare name, and no process started
      // by this call.
      expect(resolveNodeExe()).toBe('node')
      expect(asked).toEqual([])
      expect(execSync).not.toHaveBeenCalled()
      await warmNodeExeOnPosix({ platform: 'linux', env: { SHELL: '/opt/my shells/zsh', PATH: '/usr/bin', HOME: '/home/someone' } })
      // The shell itself is started: its name as written, an argument list.
      expect(asked).toEqual([{ file: '/opt/my shells/zsh', args: ['-l', '-c', (await import('../../../../src/main/login-shell')).loginShellFindCommand('node')] }])
      expect(resolveNodeExe()).toBe('/opt/homebrew/bin/node')
      // One answer kept: no question asked again.
      await warmNodeExeOnPosix({ platform: 'linux' })
      expect(asked).toHaveLength(1)
      expect(execSync).not.toHaveBeenCalled()
    })

    it('resolveNodeExe is the bare "node" on non-win32 while the login shell names none, and the look is made once at a time', async () => {
      vi.mocked(osMod.platform).mockReturnValue('linux' as NodeJS.Platform)
      let asks = 0
      // A login shell that is slow to start: it answers when the case says.
      const slow: Array<() => void> = []
      vi.mocked(execFile).mockImplementation(((_f: string, _a: readonly string[], _o: unknown, cb: (err: Error | null, stdout: string, stderr: string) => void) => {
        asks++
        slow.push(() => cb(new Error('not found'), '', ''))
        return { stdin: { end: () => {} } }
      }) as never)
      const env = { SHELL: '/bin/zsh', PATH: '/usr/bin', HOME: '/home/someone' }
      const both = Promise.all([warmNodeExeOnPosix({ platform: 'linux', env }), warmNodeExeOnPosix({ platform: 'linux', env })])
      // While the shell is still starting, the launch's own answer is not
      // waited for: the bare name, at once, and no second question.
      expect(resolveNodeExe()).toBe('node')
      expect(asks).toBe(1)
      for (const answer of slow.splice(0)) answer()
      await both
      expect(asks).toBe(1)
      expect(resolveNodeExe()).toBe('node')
      // Nothing is asked on Windows.
      await warmNodeExeOnPosix({ platform: 'win32', env })
      expect(asks).toBe(1)
    })

    // What sits at the picker's path, or at the helper lib the picker loads,
    // is run only when it is a plain file with one name. Anything else (a
    // directory, a link, a hard link, whatever left it there, a deploy that
    // failed included) is refused with a warning, and Codex starts
    // directly, as when the picker is not deployed. Mutation to prove this can
    // fail: return the picker's path whenever something exists there
    // (fs.existsSync).
    describe('what sits at the picker path runs only when it is a plain file with one name', () => {
      const { mkdtempSync, mkdirSync, writeFileSync, rmSync, rmdirSync } = require('fs') as typeof import('fs')
      const { tmpdir } = require('os') as typeof import('os')
      const { join } = require('path') as typeof import('path')
      let dir = ''
      const picker = (): string => join(dir, 'scripts', 'codex-resume-picker.js')
      const lib = (): string => join(dir, 'scripts', 'lib', 'codex-resume-picker-lib.js')
      const libDir = (): string => join(dir, 'scripts', 'lib')
      /** How a stand-in reads, without following a link. */
      const standIn = (isFile: boolean, nlink: number) => ({ isFile: () => isFile, isSymbolicLink: () => !isFile, isDirectory: () => false, nlink, mode: isFile ? 0o100600 : 0o120777 })
      const spawnWithPicker = () => flatBuild(new CodexProvider(), {
        sessionId: 'sid-plain-picker', realmLaunch: launch,
        useResumePicker: true,
        codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' },
      })

      beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'ccc-spawn-plain-picker-'))
        mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true, mode: 0o700 })
        setMockResourcesDir(dir)
        warnedLines.length = 0
      })

      afterEach(() => {
        delete (globalThis as any).__mockLstat
        delete (globalThis as any).__mockRealpath
        if (dir.startsWith(join(tmpdir(), 'ccc-spawn-plain-picker-'))) rmSync(dir, { recursive: true, force: true })
      })

      it('a plain picker and lib: the picker is run', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        expect(getCodexResumePickerPath()).toBe(picker())
        expect(warnedLines).toEqual([])
      })

      it('a plain picker and no lib yet: the picker is run, as before', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        expect(getCodexResumePickerPath()).toBe(picker())
        expect(warnedLines).toEqual([])
      })

      it('nothing there: no picker, and nothing logged (not deployed yet)', () => {
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toEqual([])
      })

      it('a directory at the picker path: refused with a warning, and Codex starts directly', () => {
        mkdirSync(picker())
        writeFileSync(join(picker(), 'index.js'), '// not the app\'s')
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('codex-resume-picker.js in the resources folder is not a plain file with one name that only this user can change;')
        expect(warnedLines[0]).not.toContain(dir)
        const out = spawnWithPicker()
        expect(out.cmd).toBe('/mock/path/codex')
        expect(out.args).not.toContain(picker())
      })

      it('a directory at the helper lib path: refused too', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        mkdirSync(lib())
        writeFileSync(join(lib(), 'index.js'), '// not the app\'s')
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('codex-resume-picker-lib.js')
        expect(spawnWithPicker().cmd).toBe('/mock/path/codex')
      })

      it('a picker with another name (a hard link): refused', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        ;(globalThis as any).__mockLstat = (p: unknown) => (p === picker() ? standIn(true, 2) : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
      })

      it('a picker that is a link: refused', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        ;(globalThis as any).__mockLstat = (p: unknown) => (p === picker() ? standIn(false, 1) : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
      })

      it('a helper lib with another name (a hard link): refused', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        ;(globalThis as any).__mockLstat = (p: unknown) => (p === lib() ? standIn(true, 2) : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
      })

      // The folder the lib is loaded from is taken only when it is a real
      // folder: a directory that is not a link and resolves to its own place.
      // These read the folder as a link, or its resolved path as another
      // folder, through a stub; the real-link cases are in
      // resume-picker-lib-links.test.ts (CI and the VM only).
      it.each([
        ['a link (a junction, or a directory link)', { isFile: () => false, isSymbolicLink: () => true, isDirectory: () => false, nlink: 1, mode: 0o120777 }],
        ['read as a link and a directory at once', { isFile: () => false, isSymbolicLink: () => true, isDirectory: () => true, nlink: 1, mode: 0o120777 }],
      ])('the helper lib folder is %s: refused with one warning, and Codex starts directly', (_label, folderStat) => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        ;(globalThis as any).__mockLstat = (p: unknown) => (p === libDir() ? folderStat : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('the scripts/lib folder in the resources folder is not a real folder')
        expect(warnedLines[0]).not.toContain(dir)
        const out = spawnWithPicker()
        expect(out.cmd).toBe('/mock/path/codex')
        expect(out.args).not.toContain(picker())
      })

      // Mutation to prove this can fail: check the folder with lstat alone.
      it('the helper lib folder reads as a plain directory but resolves to another folder: refused with one warning, and Codex starts directly', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        ;(globalThis as any).__mockRealpath = (p: unknown) => (p === libDir() ? join(dir, 'elsewhere') : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('the scripts/lib folder in the resources folder is not a real folder')
        expect(warnedLines[0]).not.toContain(dir)
        const out = spawnWithPicker()
        expect(out.cmd).toBe('/mock/path/codex')
        expect(out.args).not.toContain(picker())
      })

      it('the resolved path of the helper lib folder cannot be read: refused with one warning', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        ;(globalThis as any).__mockRealpath = (p: unknown) => (p === libDir() ? Object.assign(new Error('EPERM'), { code: 'EPERM' }) : null)
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('the scripts/lib folder in the resources folder is not a real folder')
      })

      it('a file where the helper lib folder goes: refused too', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        rmdirSync(libDir())
        writeFileSync(libDir(), '// not a folder')
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain('the scripts/lib folder in the resources folder is not a real folder')
      })

      it('no helper lib folder at all: the picker is run, as with no lib yet', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        rmdirSync(libDir())
        expect(getCodexResumePickerPath()).toBe(picker())
        expect(warnedLines).toEqual([])
      })

      // The picker and its lib run only from scripts folders the start made
      // the user's alone in this run (script-folders.ts). Mutation to prove
      // this can fail: drop the checkDeployedScript loop in
      // getCodexResumePickerPath.
      it('the start never checked the scripts folders: a plain picker and lib are not run, and one warning names the folder, never its path', () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        __resetScriptFoldersForTests()
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain("the scripts folder in the resources folder was not made this user's alone in this run")
        expect(warnedLines[0]).not.toContain(dir)
        expect(spawnWithPicker().cmd).toBe('/mock/path/codex')
      })

      it('a lib folder the start did not make the user\'s alone (made since): the picker is not run, and one warning names the lib folder', () => {
        rmdirSync(libDir())
        setMockResourcesDir(dir)
        mkdirSync(libDir(), { mode: 0o700 })
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        writeFileSync(lib(), '// stub lib', { mode: 0o600 })
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain("the lib folder in the resources folder was not made this user's alone in this run")
      })

      // The picker loads its helper from the lib folder whatever that folder
      // holds, so a lib folder that is there must have passed this run's
      // check even when no helper lib is in it (its deploy failed, or none
      // ships). Mutation to prove this can fail: check the lib folder only
      // through the helper lib file.
      it('the start passed the scripts folder and refused the lib folder, which holds no helper lib: the picker is not run, and one warning names the lib folder, never its path', async () => {
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        await secureScriptFolders(dir, async (dirs) => dirs.map((d) => ({ dir: d, ok: d !== libDir(), detail: 'refused' })))
        scriptFoldersDeployed()
        warnedLines.length = 0
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain("the lib folder in the resources folder was not made this user's alone in this run")
        expect(warnedLines[0]).not.toContain(dir)
        expect(spawnWithPicker().cmd).toBe('/mock/path/codex')
      })

      it('a lib folder made since the start\'s check, with no helper lib in it: the picker is not run, and one warning names the lib folder', () => {
        rmdirSync(libDir())
        setMockResourcesDir(dir)
        mkdirSync(libDir(), { mode: 0o700 })
        writeFileSync(picker(), '// stub', { mode: 0o600 })
        expect(getCodexResumePickerPath()).toBeNull()
        expect(warnedLines).toHaveLength(1)
        expect(warnedLines[0]).toContain("the lib folder in the resources folder was not made this user's alone in this run")
      })

      // This run's deploy of the helper lib failed: its source could not be
      // read (here, a folder stands at the source's path), so it is recorded
      // as failed for the run (deployFailedThisRun).
      const failLibDeploy = (): void => {
        const src = join(dir, 'unreadable-lib-source')
        mkdirSync(src)
        expect(() => deployScriptFile(src, lib())).toThrow()
      }

      // A plain helper lib left from an earlier run, in a lib folder that
      // passed, whose deploy failed this run: not known to be the app's copy,
      // so the picker that would load it is not run. Mutation to prove this
      // can fail: check only the picker itself, not the helper lib.
      it('a plain helper lib left from an earlier run whose deploy failed this run: the picker is not run, and one warning says it could not be brought up to date', () => {
        try {
          writeFileSync(picker(), '// stub', { mode: 0o600 })
          writeFileSync(lib(), '// an older lib', { mode: 0o600 })
          failLibDeploy()
          warnedLines.length = 0
          expect(getCodexResumePickerPath()).toBeNull()
          expect(warnedLines).toHaveLength(1)
          expect(warnedLines[0]).toContain('codex-resume-picker-lib.js in the resources folder could not be brought up to date this run; the resume list is skipped and Codex starts directly')
          expect(warnedLines[0]).not.toContain(dir)
          expect(spawnWithPicker().cmd).toBe('/mock/path/codex')
        } finally {
          _resetScriptDeployWarningForTest()
        }
      })

      // The picker always loads its helper lib, so with none there it stops
      // before Codex starts. When the lib folder passed but the helper lib is
      // not there because this run's deploy of it failed, Codex starts
      // directly instead, with one warning. Mutation to prove this can fail:
      // pass over a helper lib that is not there whatever its deploy did.
      it('no helper lib in a lib folder that passed, because its deploy failed this run: the picker is not run, Codex starts directly, and one warning says why', () => {
        try {
          writeFileSync(picker(), '// stub', { mode: 0o600 })
          failLibDeploy()
          warnedLines.length = 0
          expect(getCodexResumePickerPath()).toBeNull()
          expect(warnedLines).toHaveLength(1)
          expect(warnedLines[0]).toContain('codex-resume-picker-lib.js in the resources folder could not be brought up to date this run; the resume list is skipped and Codex starts directly')
          expect(warnedLines[0]).not.toContain(dir)
          const out = spawnWithPicker()
          expect(out.cmd).toBe('/mock/path/codex')
          expect(out.args).not.toContain(picker())
        } finally {
          _resetScriptDeployWarningForTest()
        }
      })
    })
  })
})

describe('CodexProvider telemetry (WP2 plan A13)', () => {
  it('watches the session\'s own realm folder, and nothing without one: the ambient home would claim another account\'s transcript', () => {
    vi.mocked(watchAndClaimRollout).mockClear()
    const none = new CodexProvider().ingestSessionTelemetry('sid', { cwd: '/w', spawnTimestamp: 1 }, () => {})
    expect(() => none.stop()).not.toThrow()
    expect(vi.mocked(watchAndClaimRollout)).not.toHaveBeenCalled()
    const cb = () => {}
    // No live figure wired: nothing is recorded (no allowance callback).
    new CodexProvider().ingestSessionTelemetry('sid', { cwd: '/w', spawnTimestamp: 7, sessionsDir: '/res/codex-realms/r1/sessions' }, cb)
    expect(vi.mocked(watchAndClaimRollout)).toHaveBeenCalledWith('sid', '/w', 7, cb, '/res/codex-realms/r1/sessions', undefined)
  })

  // Usage track MP3: the session's allowance is recorded as its realm's live
  // figure, under the realm's own sessions folder, for as long as one of the
  // realm's sessions still reports.
  it('records each allowance the session reports as its own realm\'s live figure, and forgets it when the session stops', () => {
    vi.mocked(watchAndClaimRollout).mockClear()
    const live = createCodexLiveUsage('linux')
    const cb = () => {}
    const DIR = '/res/codex-realms/r1/sessions'
    const src = new CodexProvider(live).ingestSessionTelemetry('sid', { cwd: '/w', spawnTimestamp: 7, sessionsDir: DIR }, cb)
    const call = vi.mocked(watchAndClaimRollout).mock.calls[0]
    expect(call.slice(0, 5)).toEqual(['sid', '/w', 7, cb, DIR])
    const onAllowance = call[5]
    expect(typeof onAllowance).toBe('function')
    const reading = { limits: [{ limitId: 'codex', limitName: null, readingAt: 1234, primary: { windowMinutes: 300, usedPercent: 52, resetsAt: null }, secondary: null }], planType: 'plus', readingAt: 1234 }
    onAllowance!(reading)
    expect(live.get(DIR)).toEqual(reading)
    // Another realm's folder holds nothing of it.
    expect(live.get('/res/codex-realms/r2/sessions')).toBeNull()
    src.stop()
    expect(live.get(DIR)).toBeNull()
  })
})

// CXSB (2.1.3-beta.35, Part 1): what a launch's Windows sandbox is chosen
// from, read before the launch and never by it: the account folder's own
// administrator sandbox files (the marker's version; the users file only by
// its presence), its saved choice in config.toml, the failure note, and
// this machine's MXC check, which runs in the background with the runner's
// ports and never in place.
describe('CXSB: the facts of the Windows sandbox choice', async () => {
  const d = await import('../../../../src/main/providers/codex/discovery')
  const ROOT = process.platform === 'win32' ? 'C:\\acct' : '/acct'
  const join = (...p: string[]) => (process.platform === 'win32' ? p.join('\\') : p.join('/'))
  const marker = join(ROOT, '.sandbox', 'setup_marker.json')
  const users = join(ROOT, '.sandbox-secrets', 'sandbox_users.json')
  const config = join(ROOT, 'config.toml')
  /** A fake disk: `files` by path; every read is recorded. */
  function fakeFs(files: Record<string, string>, stamps: Record<string, number> = {}) {
    const reads: string[] = []
    const sfs = {
      readSmall: (p: string) => { reads.push(p); return p in files ? files[p] : null },
      fileStamp: (p: string) => (p in files ? { size: files[p].length, mtimeMs: stamps[p] ?? 1 } : null),
    }
    return { sfs, reads }
  }

  it.each([
    ['no marker', {}, 'incomplete'],
    ['marker at version 5 and the users file', { [marker]: '{"version":5}', [users]: 'SECRET' }, 'complete'],
    ['marker at another version', { [marker]: '{"version":4}', [users]: 'SECRET' }, 'incomplete'],
    ['marker at version 5, no users file', { [marker]: '{"version":5}' }, 'incomplete'],
    ['marker not JSON', { [marker]: 'not json', [users]: 'SECRET' }, 'unreadable'],
  ])('the administrator sandbox: %s', (_n, files, want) => {
    const { sfs, reads } = fakeFs(files as Record<string, string>)
    expect(d.readCodexElevatedSandbox(ROOT, sfs).state).toBe(want)
    expect(reads).not.toContain(users)
  })

  it('a folder that is not an absolute path is not read', () => {
    const { sfs, reads } = fakeFs({ [marker]: '{"version":5}', [users]: 'x' })
    expect(d.readCodexElevatedSandbox('relative', sfs).state).toBe('incomplete')
    expect(d.readCodexElevatedSandbox(undefined, sfs).state).toBe('incomplete')
    expect(reads).toEqual([])
  })

  it.each([
    ['a [windows] table', '[windows]\nsandbox = "elevated"\n', 'elevated'],
    ['a literal string', "[windows]\nsandbox = 'unelevated' # chosen\n", 'unelevated'],
    ['the dotted key', 'model = "gpt-5.5"\nwindows.sandbox = "elevated"\n', 'elevated'],
    ['an inline table', 'windows = { sandbox = "unelevated" }\n', 'unelevated'],
    ['another table\'s sandbox key', '[sandbox_workspace_write]\nsandbox = "elevated"\n', null],
    ['a deeper table', '[windows.extra]\nsandbox = "elevated"\n', null],
    ['a comment', '[windows]\n# sandbox = "elevated"\n', null],
    ['nothing', '', null],
    // Review round 2: set twice (a file Codex refuses to load): no choice.
    ['the key twice in one table', '[windows]\nsandbox = "elevated"\nsandbox = "unelevated"\n', null],
    ['the table twice', '[windows]\nsandbox = "elevated"\n\n[windows]\nsandbox = "unelevated"\n', null],
    ['the dotted key and the table', 'windows.sandbox = "unelevated"\n[windows]\nsandbox = "elevated"\n', null],
    ['the key once beside another key of the table', '[windows]\nsandbox = "unelevated"\nsomething_else = true\n', 'unelevated'],
    ['a file that cannot be loaded for a line below the choice', '[windows]\nsandbox = "elevated"\n[x]\ny = \n', null],
    ['a sandbox key deeper in an inline table', 'windows = { x = { sandbox = "elevated" } }\n', null],
  ])('the saved choice: %s', (_n, toml, want) => {
    expect(d.codexSavedWindowsSandbox(toml)).toBe(want)
  })

  it('the saved choice is read from the folder\'s config.toml', () => {
    const { sfs } = fakeFs({ [config]: '[windows]\nsandbox = "unelevated"\n' })
    expect(d.readCodexSavedWindowsSandbox(ROOT, sfs)).toBe('unelevated')
  })

  it('a failure note holds until the folder\'s marker changes', () => {
    const files = { [marker]: '{"version":5}', [users]: 'x' }
    const stamps = { [marker]: 100 }
    const { sfs } = fakeFs(files, stamps)
    d.noteCodexElevatedFailed(ROOT, sfs)
    expect(d.codexElevatedFailedHolds(ROOT, d.readCodexElevatedSandbox(ROOT, sfs).stamp)).toBe(true)
    stamps[marker] = 200
    expect(d.codexElevatedFailedHolds(ROOT, d.readCodexElevatedSandbox(ROOT, sfs).stamp)).toBe(false)
    expect(d.codexElevatedFailedHolds(ROOT, d.readCodexElevatedSandbox(ROOT, sfs).stamp)).toBe(false)
  })

  it('the facts of a launch: the proven version, the machine\'s reading, the folder', () => {
    const exe = process.platform === 'win32' ? 'C:\\tools\\codex.exe' : '/tools/codex'
    d.noteCodexProven({ state: 'found', executable: exe, version: '0.170.0', compatibility: 'supported', checkedAt: 0 })
    d.noteCodexMxcReading(exe, '0.170.0', { available: true, denyRead: false, build: '10.0.26100.9300' })
    const { sfs } = fakeFs({ [marker]: '{"version":5}', [users]: 'x', [config]: '[windows]\nsandbox = "elevated"\n' })
    const facts = d.codexWindowsSandboxFactsFor(exe, ROOT, sfs, 'win32')
    expect(facts).toEqual({ windows: true, version: '0.170.0', mxc: { available: true, denyRead: false }, elevated: 'complete', savedChoice: 'elevated', elevatedFailed: false })
    expect(d.codexWindowsSandboxFactsFor('/another/codex', ROOT, sfs, 'win32').version).toBeNull()
    expect(d.forgetCodexMxcReadings()).toBe(true)
    expect(d.codexMxcReadingFor(exe, '0.170.0')).toBeNull()
    d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' })
  })
})

// CXSB fix round (review MAJOR and MINOR): this machine's MXC answers, kept
// between runs of the app by the program (its path and file identity), its
// version and the Windows build, so a start's first tab takes the answer at
// once; a session's refusal outranks a check that passes, and only a check
// that did not pass is asked again.
describe('CXSB: the MXC answers kept between runs', async () => {
  const d = await import('../../../../src/main/providers/codex/discovery')
  const EXE = process.platform === 'win32' ? 'C:\\tools\\codex.exe' : '/tools/codex'
  const identity = { path: EXE, size: 100, mtimeMs: 5, ctimeMs: 5, dev: '1', ino: '42' }
  const found = (over: Partial<typeof identity> = {}, version = '0.177.1') => ({ state: 'found' as const, executable: EXE, version, identity: { ...identity, ...over }, compatibility: 'too-new' as const, checkedAt: 0 })
  const settle = () => new Promise((r) => setTimeout(r, 10))
  function memoryStore(initial: unknown = null) {
    const saved: unknown[] = []
    let data: unknown = initial
    return { saved, store: { load: async () => data, save: async (x: unknown) => { data = JSON.parse(JSON.stringify(x)); saved.push(data) } } }
  }
  const ports = (store: { load(): Promise<unknown>; save(x: never): Promise<void> } | null, build = '10.0.26100') => d.useCodexSandboxPorts({ fs: { readSmall: () => null, fileStamp: () => null }, store: store as never, build: () => build })

  const { realCodexSandboxFs } = await import('../../../../src/main/providers/codex/index')
  afterEach(() => { d.forgetCodexMxcReadings(); d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' }); d.useCodexSandboxPorts({ fs: realCodexSandboxFs }) })

  // Review round 2 (NIT): the system's version has no update number, and
  // MXC comes with cumulative updates; the key adds the MXC host file's
  // size and change time, so an update that replaces it asks again.
  it('the build key: the system\'s version with the MXC host file\'s size and time, so an update that replaces it is another build', () => {
    const key = d.codexWindowsBuildKey('win32', '10.0.26100', { size: 1000, mtimeMs: 5.7 })
    expect(key).toBe('10.0.26100+pm:1000:5')
    expect(d.codexWindowsBuildKey('win32', '10.0.26100', { size: 1024, mtimeMs: 5 })).not.toBe(key)
    expect(d.codexWindowsBuildKey('win32', '10.0.26100', { size: 1000, mtimeMs: 9 })).not.toBe(key)
    expect(d.codexWindowsBuildKey('win32', '10.0.26100', null)).toBe('10.0.26100')
    expect(d.codexWindowsBuildKey('linux', '6.8.0', { size: 1, mtimeMs: 1 })).toBeNull()
    expect(d.codexWindowsBuildKey('win32', '', null)).toBeNull()
    expect(d.codexWindowsBuildKey('win32', undefined, null)).toBeNull()
  })

  it('a check\'s answer is saved under the program, its version and the build, and taken back at the next start', async () => {
    const m = memoryStore()
    ports(m.store)
    d.noteCodexProven(found())
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: false, build: null })
    await settle()
    expect(m.saved).toHaveLength(1)
    expect(m.saved[0]).toMatchObject({ format: 1, readings: [{ executable: EXE, size: 100, mtimeMs: 5, ino: '42', version: '0.177.1', build: '10.0.26100', available: true, source: 'check' }] })
    // The next start: nothing in memory, the store read again.
    d.forgetCodexMxcReadings()
    ports(m.store)
    d.noteCodexProven(found())
    expect(await d.restoreCodexMxcReading(found())).toBe('check')
    expect(d.codexMxcReadingFor(EXE, '0.177.1')).toMatchObject({ available: true, source: 'check' })
  })

  it('another file at the path, another version or another build: no answer taken', async () => {
    const m = memoryStore()
    ports(m.store)
    d.noteCodexProven(found())
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: false, build: null })
    await settle()
    for (const [label, over, version, build] of [['file', { mtimeMs: 6 }, '0.177.1', '10.0.26100'], ['version', {}, '0.178.0', '10.0.26100'], ['build', {}, '0.177.1', '10.0.26200']] as const) {
      d.forgetCodexMxcReadings()
      ports(m.store, build)
      expect(await d.restoreCodexMxcReading(found(over, version)), label).toBeNull()
      expect(d.codexMxcReadingFor(EXE, version), label).toBeNull()
    }
  })

  it('a session\'s refusal is kept, never available, and outranks a check', async () => {
    const m = memoryStore()
    ports(m.store)
    d.noteCodexProven(found())
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: true, build: null, source: 'session', detail: 'failed to prepare MXC sandbox: native MXC is unavailable on this executor' })
    await settle()
    expect(m.saved.at(-1)).toMatchObject({ readings: [{ available: false, denyRead: false, source: 'session' }] })
    d.forgetCodexMxcReadings()
    ports(m.store)
    expect(await d.restoreCodexMxcReading(found())).toBe('session')
    expect(d.codexMxcCheckWanted('session', d.codexMxcReadingFor(EXE, '0.177.1'))).toBe(false)
  })

  it('which kept answers ask the check again', () => {
    expect(d.codexMxcCheckWanted(null, null)).toBe(true)
    expect(d.codexMxcCheckWanted('check', { available: false, denyRead: false })).toBe(true)
    expect(d.codexMxcCheckWanted('check', { available: true, denyRead: false })).toBe(false)
    expect(d.codexMxcCheckWanted('session', { available: false, denyRead: false })).toBe(false)
  })

  it('a store that holds anything else, or fails, gives no answer and throws nothing', async () => {
    for (const data of [null, 'x', { format: 2, readings: [] }, { format: 1, readings: [{ executable: EXE, version: '0.177.1', available: 'yes', source: 'check' }] }]) {
      d.forgetCodexMxcReadings()
      ports(memoryStore(data).store)
      expect(await d.restoreCodexMxcReading(found())).toBeNull()
    }
    d.forgetCodexMxcReadings()
    ports({ load: async () => { throw new Error('unreadable') }, save: async () => { throw new Error('unwritable') } })
    expect(await d.restoreCodexMxcReading(found())).toBeNull()
    d.noteCodexProven(found())
    d.noteCodexMxcReading(EXE, '0.177.1', { available: true, denyRead: false, build: null })
    await settle()
    expect(d.codexMxcReadingFor(EXE, '0.177.1')).toMatchObject({ available: true })
  })
})

// CXSB fix round (review MINOR): one check in flight for each program and
// version, never one for the whole machine: a second Codex (another path, or
// another version) is checked while the first still runs; the same one is
// not asked twice, and is asked again once its check has settled.
describe('CXSB: the MXC checks in flight, by program and version', async () => {
  const { askCodexMxcInBackground } = await import('../../../../src/main/providers/codex/index')
  it('one for each program and version', async () => {
    const started: string[] = []
    const ends: Array<() => void> = []
    const check = (exe: string, v: string) => { started.push(`${exe}|${v}`); return new Promise<void>((r) => { ends.push(r) }) }
    const a = askCodexMxcInBackground('C:\\a\\codex.exe', '0.177.1', check)
    const again = askCodexMxcInBackground('C:\\A\\CODEX.EXE', '0.177.1', check)
    const other = askCodexMxcInBackground('C:\\a\\codex.exe', '0.178.0', check)
    const elsewhere = askCodexMxcInBackground('C:\\b\\codex.exe', '0.177.1', check)
    await new Promise((r) => setTimeout(r, 0))
    expect(started).toEqual(['C:\\a\\codex.exe|0.177.1', 'C:\\a\\codex.exe|0.178.0', 'C:\\b\\codex.exe|0.177.1'])
    expect(again).toBe(a)
    for (const end of ends) end()
    await Promise.all([a, other, elsewhere])
    await askCodexMxcInBackground('C:\\a\\codex.exe', '0.177.1', async (exe, v) => { started.push(`${exe}|${v}`) })
    expect(started).toHaveLength(4)
  })
})

// CXSB fix round (review MINOR): the package's discovery takes the kept
// answer, and asks the check only where codexMxcCheckWanted says (Windows).
describe.skipIf(process.platform !== 'win32')('CXSB: discovery and the kept MXC answer (Windows)', async () => {
  const d = await import('../../../../src/main/providers/codex/discovery')
  const { createCodexPackage } = await import('../../../../src/main/providers/codex')
  const { release } = await import('node:os')
  const EXE = 'C:\\tools\\codex.exe'
  const stat = { size: 100, mtimeMs: 5, ctimeMs: 5, dev: '1', ino: '42', isFile: true }
  const deps = async () => ({
    resolve: () => EXE, realpath: (p: string) => p, stat: () => stat,
    run: async () => ({ exitCode: 0, stdout: 'codex-cli 0.177.1\n', stderr: '', timedOut: false }),
    env: { SystemRoot: 'C:\\Windows' }, platform: 'win32' as const, versionHome: () => ({ home: 'C:\\h', dispose: () => {} }), now: () => 0,
  }) as never
  // Review round 2: the build the package reads, spelled here on its own:
  // the system's version and, where it is, the MXC host file's size and time.
  const { lstatSync } = await import('node:fs')
  const { join } = await import('node:path')
  const host = (() => { try { const st = lstatSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'processmodel.dll')); return `+pm:${st.size}:${Math.floor(st.mtimeMs)}` } catch { return '' } })()
  const stored = (over: Record<string, unknown>) => ({ format: 1, readings: [{ executable: EXE, size: 100, mtimeMs: 5, ino: '42', version: '0.177.1', build: release() + host, denyRead: false, at: 1, ...over }] })
  const { realCodexSandboxFs } = await import('../../../../src/main/providers/codex/index')
  afterEach(() => { d.forgetCodexMxcReadings(); d.noteCodexProven({ state: 'missing', checkedAt: 0, compatibility: 'unknown' }); d.useCodexSandboxPorts({ fs: realCodexSandboxFs }) })

  it.each([
    ['nothing kept', null, true, null],
    ['a check that passed', stored({ available: true, source: 'check' }), false, true],
    ['a check that did not pass', stored({ available: false, source: 'check' }), true, false],
    ['a session\'s refusal', stored({ available: false, source: 'session' }), false, false],
  ])('%s', async (_label, data, asked, available) => {
    const checks: string[] = []
    const pkg = createCodexPackage({ discoveryDeps: deps, mxcCheck: async (exe, v) => { checks.push(`${exe}|${v}`) }, mxcStore: { load: async () => data, save: async () => {} } })
    expect(await pkg.setup!.discover()).toMatchObject({ state: 'found', version: '0.177.1' })
    expect(checks).toEqual(asked ? [`${EXE}|0.177.1`] : [])
    expect(d.codexMxcReadingFor(EXE, '0.177.1')?.available ?? null).toBe(available)
  })
})

describe('CXSB: this machine\'s MXC check (checkCodexMxc)', async () => {
  const d = await import('../../../../src/main/providers/codex/discovery')
  const { codexCommandLine } = await import('../../../../src/main/providers/codex/cli-runner')
  const EXE = 'C:\\tools\\codex.exe'
  type Run = { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; spawnError?: string; killSettled?: Promise<void> }
  const ok = (stdout: string, exitCode: number | null = 0, stderr = ''): Run => ({ exitCode, stdout, stderr, timedOut: false })
  function deps(answers: Run[], over: Partial<{ platform: NodeJS.Platform; version: string }> = {}) {
    const runs: Array<{ args: string[]; cwd: string; home: string | undefined }> = []
    let disposed = 0
    return {
      runs,
      disposed: () => disposed,
      deps: {
        platform: over.platform ?? 'win32',
        executable: EXE,
        version: over.version ?? '0.170.0',
        env: { SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\System32' },
        scratch: () => ({ home: 'C:\\t\\ccc-mxc-check-1\\home', cwd: 'C:\\t\\ccc-mxc-check-1\\run', dispose: () => { disposed++ } }),
        run: async (cmd: { args: string[]; cwd: string }, env: Record<string, string>) => {
          runs.push({ args: cmd.args, cwd: cmd.cwd, home: env.CODEX_HOME })
          return (answers.shift() ?? ok('', 1)) as never
        },
        windowsBuild: async () => '10.0.26100.9300',
      },
    }
  }

  it('is Codex\'s own documented command, and a deny run of the check\'s own profile', () => {
    const a = codexCommandLine(EXE, 'sandbox-mxc', 'win32', { SystemRoot: 'C:\\Windows' }) as { args: string[] }
    expect(a.args).toEqual(['-c', 'windows.sandbox=mxc', 'sandbox', '--include-managed-config', '--permission-profile', ':workspace', '--', 'cmd.exe', '/d', '/c', 'echo', 'MXC_OK'])
    const b = codexCommandLine(EXE, 'sandbox-mxc-deny', 'win32', { SystemRoot: 'C:\\Windows' }) as { args: string[] }
    expect(b.args).toContain('permissions.aicc_mxc_check.filesystem.:workspace_roots.aicc-deny-probe=deny')
    expect(b.args.slice(-6)).toEqual(['cmd.exe', '/d', '/c', 'type', 'aicc-deny-probe', 'aicc-open-probe'])
  })

  it('passed, and a deny entry held: both runs in the empty run folder and home, then the folders go', async () => {
    const t = deps([ok('MXC_OK\r\n'), ok('AICC_OPEN_PROBE\r\n', 1, 'Access is denied.')])
    const r = await d.checkCodexMxc(t.deps)
    expect(r).toMatchObject({ available: true, denyRead: true, build: '10.0.26100.9300' })
    expect(t.runs).toHaveLength(2)
    for (const run of t.runs) {
      expect(run.cwd).toBe('C:\\t\\ccc-mxc-check-1\\run')
      expect(run.home).toBe('C:\\t\\ccc-mxc-check-1\\home')
    }
    expect(t.disposed()).toBe(1)
  })

  it('passed, and the denied file was read: no deny entries with MXC here', async () => {
    const t = deps([ok('MXC_OK\n'), ok('AICC_DENY_PROBE\nAICC_OPEN_PROBE\n')])
    expect(await d.checkCodexMxc(t.deps)).toMatchObject({ available: true, denyRead: false })
  })

  it('passed, and the deny run never ran its command (its profile refused): no deny entries', async () => {
    const t = deps([ok('MXC_OK\n'), ok('', 1, 'unknown permission profile')])
    expect(await d.checkCodexMxc(t.deps)).toMatchObject({ available: true, denyRead: false })
  })

  it.each([
    ['a non-zero exit', ok('MXC_OK\n', 1, 'native MXC is unavailable')],
    ['no MXC_OK', ok('something else\n')],
    ['no answer in time', { exitCode: null, stdout: '', stderr: '', timedOut: true }],
  ])('not available: %s, with Codex\'s own words, and no second run', async (_n, first) => {
    const t = deps([first as Run])
    const r = await d.checkCodexMxc(t.deps)
    expect(r.available).toBe(false)
    expect(r.denyRead).toBe(false)
    expect(r.detail.startsWith('not available')).toBe(true)
    expect(t.runs).toHaveLength(1)
    expect(t.disposed()).toBe(1)
  })

  it('never asked off Windows or below 0.162.0', async () => {
    const off = deps([ok('MXC_OK\n')], { platform: 'linux' })
    expect((await d.checkCodexMxc(off.deps)).available).toBe(false)
    const old = deps([ok('MXC_OK\n')], { version: '0.161.0' })
    expect((await d.checkCodexMxc(old.deps)).available).toBe(false)
    expect(off.runs.length + old.runs.length).toBe(0)
  })

  it('its folders go only once a run still being ended has ended', async () => {
    let end!: () => void
    const settled = new Promise<void>((res) => { end = res })
    const t = deps([{ ...ok('', null), timedOut: true, killSettled: settled }])
    await d.checkCodexMxc(t.deps)
    expect(t.disposed()).toBe(0)
    end()
    await settled
    await new Promise((r) => setTimeout(r, 0))
    expect(t.disposed()).toBe(1)
  })

  it('a tab\'s facts start no process, and the check runs nothing in place', async () => {
    vi.mocked(execFileSync).mockClear()
    vi.mocked(execSync).mockClear()
    vi.mocked(execFile).mockClear()
    d.codexWindowsSandboxFactsFor(EXE, 'C:\\acct', { readSmall: () => null, fileStamp: () => null }, 'win32')
    await d.checkCodexMxc(deps([ok('MXC_OK\n'), ok('AICC_OPEN_PROBE\n')]).deps)
    expect(vi.mocked(execFileSync)).not.toHaveBeenCalled()
    expect(vi.mocked(execSync)).not.toHaveBeenCalled()
    expect(vi.mocked(execFile)).not.toHaveBeenCalled()
  })
})

describe('CXSB: the MXC check\'s folders (codexMxcScratch)', async () => {
  const { codexMxcScratch, removeCodexMxcScratch, CODEX_MXC_SCRATCH_PREFIX } = await import('../../../../src/main/providers/codex')
  const realFs = await vi.importActual<typeof import('fs')>('fs')
  const realOs = await vi.importActual<typeof import('os')>('os')
  const pathMod = await import('path')

  it('a fresh home and run folder with the two probes, all gone after', () => {
    const parent = realFs.realpathSync.native(realFs.mkdtempSync(pathMod.join(realOs.tmpdir(), 'ccc-cxsb-parent-')))
    try {
      const s = codexMxcScratch(parent)
      expect(realFs.readdirSync(s.home)).toEqual([])
      expect(realFs.readdirSync(s.cwd).sort()).toEqual(['aicc-deny-probe', 'aicc-open-probe'])
      expect(pathMod.basename(pathMod.dirname(s.cwd)).startsWith(CODEX_MXC_SCRATCH_PREFIX)).toBe(true)
      s.dispose()
      expect(realFs.readdirSync(parent)).toEqual([])
    } finally {
      realFs.rmSync(parent, { recursive: true, force: true })
    }
  })

  it('removes only a folder of its own prefix directly in the parent', () => {
    const removed: string[] = []
    const rm = (p: string) => { removed.push(p) }
    const parent = pathMod.resolve('/t')
    expect(removeCodexMxcScratch('', parent, rm)).toBe(false)
    expect(removeCodexMxcScratch('relative/ccc-mxc-check-1', parent, rm)).toBe(false)
    expect(removeCodexMxcScratch(pathMod.join(parent, 'other-1'), parent, rm)).toBe(false)
    expect(removeCodexMxcScratch(pathMod.join(parent, CODEX_MXC_SCRATCH_PREFIX), parent, rm)).toBe(false)
    expect(removeCodexMxcScratch(pathMod.join(parent, 'x', 'ccc-mxc-check-1'), parent, rm)).toBe(false)
    expect(removed).toEqual([])
    expect(removeCodexMxcScratch(pathMod.join(parent, 'ccc-mxc-check-1'), parent, rm)).toBe(true)
    expect(removed).toEqual([pathMod.join(parent, 'ccc-mxc-check-1')])
  })
})
