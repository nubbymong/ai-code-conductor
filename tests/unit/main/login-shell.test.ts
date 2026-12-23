import { describe, it, expect, vi, beforeEach } from 'vitest'
import { execFileSync } from 'node:child_process'

/** Each question put to a login shell, by child_process.execFile or (an
 *  interactive one) by spawn, answered by the case: `reply` calls back at
 *  once; a case that sets none never answers. No process is started. */
const exec = vi.hoisted(() => ({
  calls: [] as Array<{ how: 'execFile' | 'spawn'; file: string; args: string[]; opts: Record<string, unknown>; ended: boolean; killed: string[] }>,
  reply: null as null | ((call: number, done: (err: unknown, stdout: string) => void) => void),
  /** What ends a spawned question whose process was stopped. */
  close: [] as Array<() => void>,
}))
vi.mock('child_process', async (importOriginal) => {
  const { EventEmitter } = await import('node:events')
  return {
    ...(await importOriginal<typeof import('child_process')>()),
    execFile: (file: string, args: string[], opts: Record<string, unknown>, done: (err: unknown, stdout: string) => void) => {
      const call = { how: 'execFile' as const, file, args, opts, ended: false, killed: [] as string[] }
      exec.calls.push(call)
      const n = exec.calls.length - 1
      queueMicrotask(() => exec.reply?.(n, done))
      return { stdin: { end: () => { call.ended = true } } }
    },
    spawn: (file: string, args: string[], opts: Record<string, unknown>) => {
      const call = { how: 'spawn' as const, file, args, opts, ended: false, killed: [] as string[] }
      exec.calls.push(call)
      const n = exec.calls.length - 1
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
      // No pid: a stop signals the child itself, never a process group.
      const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: (signal: string) => { call.killed.push(signal); return true } })
      const close = (): void => { child.emit('exit'); child.emit('close') }
      exec.close[n] = close
      queueMicrotask(() => exec.reply?.(n, (_err, out) => { if (out) stdout.emit('data', out); close() }))
      return child
    },
  }
})

import {
  defaultLoginShell, localSessionShell, isShFamilyShell, shFamilyLoginShell,
  LOGIN_SHELL_PATH_COMMAND, extractLoginShellPath, loginShellWithOwnPath, findOnPosixPath, findOnPosixPathAsync,
  loginShellPathReadAsync, LOGIN_SHELL_PATH_TIMEOUT_MS, loginShellFindCommand, readLoginShellFind,
  keepLoginShellPath, keptLoginShellPath, _resetKeptLoginShellPathForTest, withPathFolders, withLoginShellFolders,
} from '../../../src/main/login-shell'

// The three CLI probes (cli:check, the setup probe, the setup PTY) used to fall
// back to /bin/zsh on every non-Windows platform and the local session launch
// to /bin/bash. On a Linux box without zsh and without $SHELL the probe was an
// ENOENT reported as "Claude CLI not found"; without bash the launch was the
// ENOENT instead (final adversarial pass, 2.1.1). One rule for all of them.
const has = (...paths: string[]) => (p: string) => paths.includes(p)
const none = () => false

describe('defaultLoginShell', () => {
  it('honours $SHELL on every platform, without touching the filesystem', () => {
    const boom = () => { throw new Error('must not stat when $SHELL is set') }
    expect(defaultLoginShell({ SHELL: '/usr/local/bin/fish' }, 'linux', boom)).toBe('/usr/local/bin/fish')
    expect(defaultLoginShell({ SHELL: '/bin/bash' }, 'darwin', boom)).toBe('/bin/bash')
  })

  it('macOS without $SHELL is zsh, the platform default shell, without a stat', () => {
    const boom = () => { throw new Error('darwin needs no stat') }
    expect(defaultLoginShell({}, 'darwin', boom)).toBe('/bin/zsh')
    expect(defaultLoginShell({ SHELL: '' }, 'darwin', boom)).toBe('/bin/zsh')
  })

  it('Linux without $SHELL takes the first of bash, zsh, sh that exists', () => {
    expect(defaultLoginShell({}, 'linux', has('/bin/bash', '/bin/zsh', '/bin/sh'))).toBe('/bin/bash')
    expect(defaultLoginShell({ SHELL: '' }, 'linux', has('/bin/bash'))).toBe('/bin/bash')
    // a zsh-only box keeps working (the old code ran zsh there; the first fix
    // of this pass would have dropped it to sh -- re-attack finding)
    expect(defaultLoginShell({}, 'linux', has('/bin/zsh', '/bin/sh'))).toBe('/bin/zsh')
    expect(defaultLoginShell({}, 'linux', has('/bin/sh'))).toBe('/bin/sh')
    expect(defaultLoginShell({}, 'linux', none)).toBe('/bin/sh')
    expect(defaultLoginShell({}, 'freebsd', none)).toBe('/bin/sh')
  })

  it('never assumes a shell that is not there', () => {
    // the old fallback: zsh unconditionally, present or not
    expect(defaultLoginShell({}, 'linux', has('/bin/bash', '/bin/sh'))).not.toBe('/bin/zsh')
    expect(defaultLoginShell({}, 'linux', none)).not.toBe('/bin/zsh')
    expect(defaultLoginShell({}, 'linux', none)).not.toBe('/bin/bash')
  })

  it('the defaults read the real process (env, platform) and the real filesystem', () => {
    // Not a re-derivation of the rule: it pins that a zero-argument call is
    // wired to process.env / process.platform / fs, which the call sites rely on.
    const r = defaultLoginShell()
    if (process.env.SHELL) expect(r).toBe(process.env.SHELL)
    else if (process.platform === 'darwin') expect(r).toBe('/bin/zsh')
    else expect(['/bin/bash', '/bin/zsh', '/bin/sh']).toContain(r)
  })
})

// PR-level ADR-009 round 1 (A1): the shell a local session's PTY runs, and
// whether it is of the sh family (Alt+V types a path only into one off Windows).
describe('localSessionShell and isShFamilyShell', () => {
  it('a local session runs PowerShell on Windows and the login shell elsewhere', () => {
    // On Windows by its full path in the system folder (windows-programs.ts systemTool).
    expect(localSessionShell({ SHELL: '/usr/bin/fish', SystemRoot: 'C:\\Windows' }, 'win32', none)).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(isShFamilyShell(localSessionShell({ SystemRoot: 'C:\\Windows' }, 'win32', none))).toBe(false)
    expect(localSessionShell({ SHELL: '/usr/bin/fish' }, 'linux', none)).toBe('/usr/bin/fish')
    expect(localSessionShell({}, 'darwin', none)).toBe('/bin/zsh')
    expect(localSessionShell({}, 'linux', has('/bin/bash'))).toBe('/bin/bash')
  })

  it('the sh family by basename: sh, bash, zsh, dash, ksh, and no other', () => {
    for (const s of ['/bin/sh', '/bin/bash', '/usr/local/bin/zsh', '/bin/dash', '/bin/ksh', 'bash']) expect(isShFamilyShell(s), s).toBe(true)
    for (const s of ['/usr/bin/fish', '/usr/bin/nu', '/usr/bin/elvish', '/usr/bin/pwsh', '/usr/bin/tcsh', '/bin/csh', '/usr/bin/xonsh', '/bin/bash5', '/bin/mksh', 'powershell.exe', '', '/bin/']) expect(isShFamilyShell(s), s).toBe(false)
  })
})

// A Claude session's launch line is written for the sh family, so the shell
// its launcher runs is always one: the login shell when it is of the family,
// else the same fallback with $SHELL set aside. A terminal tab is unaffected.
describe('a launch line is typed only into a sh-family shell', () => {
  it('keeps $SHELL when it is of the sh family', () => {
    for (const s of ['/bin/bash', '/usr/local/bin/zsh', '/bin/sh', '/bin/dash', '/bin/ksh']) {
      expect(shFamilyLoginShell({ SHELL: s }, 'linux', none), s).toBe(s)
      expect(shFamilyLoginShell({ SHELL: s }, 'darwin', none), s).toBe(s)
    }
  })

  it('sets aside a non-sh $SHELL (fish, pwsh, nu, tcsh, csh, elvish, xonsh) for the fallback', () => {
    for (const s of ['/opt/homebrew/bin/fish', '/usr/local/bin/pwsh', '/usr/bin/nu', '/bin/tcsh', '/bin/csh', '/usr/bin/elvish', '/usr/bin/xonsh']) {
      expect(shFamilyLoginShell({ SHELL: s }, 'darwin', none), s).toBe('/bin/zsh')
      expect(shFamilyLoginShell({ SHELL: s }, 'linux', has('/bin/bash', '/bin/zsh')), s).toBe('/bin/bash')
      expect(shFamilyLoginShell({ SHELL: s }, 'linux', has('/bin/zsh')), s).toBe('/bin/zsh')
      expect(shFamilyLoginShell({ SHELL: s }, 'linux', none), s).toBe('/bin/sh')
      expect(isShFamilyShell(shFamilyLoginShell({ SHELL: s }, 'freebsd', none)), s).toBe(true)
    }
  })

  it('without $SHELL it is the login shell fallback; a terminal tab still gets the user\'s own shell', () => {
    expect(shFamilyLoginShell({}, 'darwin', none)).toBe('/bin/zsh')
    expect(shFamilyLoginShell({}, 'linux', has('/bin/bash'))).toBe('/bin/bash')
    expect(localSessionShell({ SHELL: '/usr/bin/fish' }, 'linux', none)).toBe('/usr/bin/fish')
  })
})

describe('the PATH a login shell outside the sh family builds', () => {
  it('is asked through /bin/sh by its full path in one single-quoted word, which every shell family passes on as written', () => {
    expect(LOGIN_SHELL_PATH_COMMAND).toBe(`/bin/sh -c 'printf "%s%s%s" __CCC_LOGIN_PATH_BEGIN__ "$PATH" __CCC_LOGIN_PATH_END__'`)
  })

  it('is read between the last opening marker and the next closing one, absolute entries only', () => {
    expect(extractLoginShellPath('hello\n__CCC_LOGIN_PATH_BEGIN__/a:rel:/b__CCC_LOGIN_PATH_END__bye')).toBe('/a:/b')
    expect(extractLoginShellPath('__CCC_LOGIN_PATH_BEGIN__/x__CCC_LOGIN_PATH_END__ __CCC_LOGIN_PATH_BEGIN__/y__CCC_LOGIN_PATH_END__')).toBe('/y')
    expect(extractLoginShellPath('no markers')).toBeNull()
    expect(extractLoginShellPath('__CCC_LOGIN_PATH_BEGIN__/a\n/b__CCC_LOGIN_PATH_END__')).toBeNull()
    expect(extractLoginShellPath('__CCC_LOGIN_PATH_BEGIN__rel:.:__CCC_LOGIN_PATH_END__')).toBeNull()
    expect(extractLoginShellPath('__CCC_LOGIN_PATH_BEGIN__/a')).toBeNull()
  })

  it('is asked only of a login shell outside the sh family, and never on Windows', () => {
    expect(loginShellWithOwnPath({ SHELL: '/opt/homebrew/bin/fish' }, 'darwin')).toBe('/opt/homebrew/bin/fish')
    expect(loginShellWithOwnPath({ SHELL: '/usr/bin/pwsh' }, 'linux')).toBe('/usr/bin/pwsh')
    for (const s of ['/bin/bash', '/bin/zsh', '/bin/sh', '/usr/bin/dash', '/bin/ksh']) expect(loginShellWithOwnPath({ SHELL: s }, 'linux'), s).toBeNull()
    expect(loginShellWithOwnPath({}, 'darwin', none)).toBeNull()
    expect(loginShellWithOwnPath({ SHELL: '/opt/homebrew/bin/fish' }, 'win32')).toBeNull()
  })
})

describe('a program found in a POSIX PATH without a shell', () => {
  it('the first absolute folder holding it as a file someone may run, in PATH order; never a relative entry or a name with a separator', async () => {
    const runnable = (p: string) => ['rel/claude', '/b/claude', '/c/claude'].includes(p)
    expect(findOnPosixPath('claude', 'rel:/a:/b:/c', runnable)).toBe('/b/claude')
    expect(await findOnPosixPathAsync('claude', 'rel:/a:/b:/c', async (p) => runnable(p))).toBe('/b/claude')
    expect(findOnPosixPath('claude', 'rel:/a', runnable)).toBeNull()
    expect(findOnPosixPath('../claude', '/b', () => true)).toBeNull()
    expect(findOnPosixPath('', '/b', () => true)).toBeNull()
  })
})

const BEGIN = '__CCC_LOGIN_PATH_BEGIN__'
const END = '__CCC_LOGIN_PATH_END__'

describe('the question a login shell is put (child_process answered by the test)', () => {
  beforeEach(() => {
    exec.calls.length = 0
    exec.reply = (_n, done) => done(null, `${BEGIN}/a${END}`)
  })

  it('is ended with SIGKILL at its limit, so a shell that ignores SIGTERM cannot hold the wait', async () => {
    expect(await loginShellPathReadAsync('/usr/bin/pwsh', {})).toEqual({ outcome: 'path', path: '/a' })
    expect(exec.calls).toHaveLength(1)
    expect(exec.calls[0].opts).toMatchObject({ timeout: LOGIN_SHELL_PATH_TIMEOUT_MS, killSignal: 'SIGKILL' })
    // Its input is ended: a profile that asks a question reads its end at once.
    expect(exec.calls[0].ended).toBe(true)
  })
})

const NEXT = '__CCC_LOGIN_PATH_NEXT__'

describe('the PATH a login shell gave, kept for the app\'s own starts', () => {
  beforeEach(() => _resetKeptLoginShellPathForTest())

  it('keeps absolute folders only, takes a newer answer, and never no answer', () => {
    expect(keptLoginShellPath()).toBeNull()
    keepLoginShellPath('rel:/a:.:/b')
    expect(keptLoginShellPath()).toBe('/a:/b')
    keepLoginShellPath(null)
    keepLoginShellPath('rel:.')
    expect(keptLoginShellPath()).toBe('/a:/b')
    keepLoginShellPath('/c')
    expect(keptLoginShellPath()).toBe('/c')
  })

  it('a shell that is not the user\'s own never replaces what the user\'s own shell gave', () => {
    keepLoginShellPath('/fallback', false)
    expect(keptLoginShellPath()).toBe('/fallback')
    keepLoginShellPath('/own')
    keepLoginShellPath('/fallback/again', false)
    expect(keptLoginShellPath()).toBe('/own')
  })

  it('is kept from the PATH question, and not from a question with no PATH', async () => {
    exec.reply = (_n, done) => done(null, `${BEGIN}/from/the/question${END}`)
    await loginShellPathReadAsync('/usr/bin/fish', {})
    expect(keptLoginShellPath()).toBe('/from/the/question')
    exec.reply = (_n, done) => done(Object.assign(new Error('exit 1'), { code: 1 }), '')
    await loginShellPathReadAsync('/usr/bin/fish', {})
    expect(keptLoginShellPath()).toBe('/from/the/question')
  })
})

describe('the question a sh-family login shell is put for a program', () => {
  it('is read between the last opening marker and the next closing one: what command -v found, and the PATH', () => {
    expect(readLoginShellFind(`x\n${BEGIN}/a/claude${NEXT}/a:rel${END}y`)).toEqual({ found: '/a/claude', path: '/a' })
    expect(readLoginShellFind(`${BEGIN}${NEXT}/a${END}`)).toEqual({ found: '', path: '/a' })
    expect(readLoginShellFind(`${BEGIN}claude${NEXT}${END}`)).toEqual({ found: 'claude', path: null })
    expect(readLoginShellFind('/a/claude\n')).toBeNull()
    expect(readLoginShellFind(`${BEGIN}/a/claude${END}`)).toBeNull()
    expect(readLoginShellFind(`${BEGIN}/a/claude${NEXT}/a`)).toBeNull()
  })

  it('names a plain program only', () => {
    expect(() => loginShellFindCommand('claude; rm -r x')).toThrow(/plain program name/)
    expect(() => loginShellFindCommand('../claude')).toThrow(/plain program name/)
    expect(() => loginShellFindCommand('')).toThrow(/plain program name/)
  })

  // A real sh, on the CI runners: the line as it is written, also in a shell
  // whose profile stops at the first failure (set -e).
  it.skipIf(process.platform === 'win32')('a real sh prints the program and the PATH, and exits with command -v\'s status', () => {
    for (const prefix of ['', 'set -eu; ']) {
      const run = (program: string): { status: number; out: string } => {
        try {
          return { status: 0, out: execFileSync('/bin/sh', ['-c', prefix + loginShellFindCommand(program)], { env: { PATH: '/usr/bin:/bin' }, encoding: 'utf8' }) }
        } catch (err) {
          const e = err as { status: number; stdout: string }
          return { status: e.status, out: e.stdout }
        }
      }
      expect(run('sh')).toMatchObject({ status: 0 })
      expect(readLoginShellFind(run('sh').out)?.found).toMatch(/\/sh$/)
      const missing = run('ccc-no-such-program')
      expect(missing.status).not.toBe(0)
      expect(readLoginShellFind(missing.out)).toEqual({ found: '', path: '/usr/bin:/bin' })
    }
  })
})

// The one way a folder goes on a POSIX PATH: the headless run, a review or
// analysis, the sign-in check and npm all use these two.
describe('the folders added to a PATH', () => {
  beforeEach(() => _resetKeptLoginShellPathForTest())

  it('puts the first ones ahead and the others after the PATH\'s own, in order, with none twice', () => {
    const env = { PATH: '/usr/bin:/a', HOME: '/h' }
    expect(withPathFolders(env, ['/first', '/a'], ['/usr/bin', '/b', '/first', '/c'])).toEqual({ PATH: '/first:/usr/bin:/a:/b:/c', HOME: '/h' })
    expect(env.PATH).toBe('/usr/bin:/a')
  })

  it.each([
    ['nothing to add', { PATH: '/usr/bin:/a' }, ['/a'], ['/usr/bin']],
    ['no PATH at all', {}, ['/first'], ['/b']],
    ['an empty PATH', { PATH: '' }, ['/first'], ['/b']],
  ] as Array<[string, Record<string, string>, string[], string[]]>)('%s: the environment itself', (_label, env, first, after) => {
    expect(withPathFolders(env, first, after)).toBe(env)
  })

  it('adds what the login shell gave after the PATH\'s own folders, and nothing before any answer', () => {
    const env = { PATH: '/usr/bin:/bin' }
    expect(withLoginShellFolders(env)).toBe(env)
    keepLoginShellPath('/bin:/opt/homebrew/bin:rel:/home/u/nodes/bin:/usr/bin')
    expect(withLoginShellFolders(env)).toEqual({ PATH: '/usr/bin:/bin:/opt/homebrew/bin:/home/u/nodes/bin' })
    expect(env).toEqual({ PATH: '/usr/bin:/bin' })
  })
})

// fish: nvm.fish (and much else a user writes) is set up for an interactive
// fish only, so that one is asked first.
describe('fish asked for the PATH it builds', () => {
  beforeEach(() => {
    exec.calls.length = 0
    exec.close.length = 0
    exec.reply = (_n, done) => done(null, `${BEGIN}/nvm/bin:/usr/bin${END}`)
    _resetKeptLoginShellPathForTest()
  })

  it('an interactive login fish first, in a session of its own with no terminal; its PATH ends the question', async () => {
    expect(await loginShellPathReadAsync('/opt/homebrew/bin/fish', {})).toEqual({ outcome: 'path', path: '/nvm/bin:/usr/bin' })
    expect(exec.calls).toHaveLength(1)
    expect(exec.calls[0]).toMatchObject({ how: 'spawn', args: ['-l', '-i', '-c', LOGIN_SHELL_PATH_COMMAND] })
    expect(exec.calls[0].opts).toMatchObject({ detached: true, stdio: ['ignore', 'pipe', 'ignore'] })
    expect(keptLoginShellPath()).toBe('/nvm/bin:/usr/bin')
  })

  it('asked a second time, as a login shell, only when the first answer had no PATH', async () => {
    exec.reply = (n, done) => done(null, n === 0 ? 'only what config.fish printed' : `${BEGIN}/usr/bin${END}`)
    expect(await loginShellPathReadAsync('/usr/bin/fish', {})).toEqual({ outcome: 'path', path: '/usr/bin' })
    expect(exec.calls.map((c) => [c.how, c.args.slice(0, -1)])).toEqual([['spawn', ['-l', '-i', '-c']], ['execFile', ['-l', '-c']]])
    expect(exec.calls[1].opts.timeout).toBeLessThanOrEqual(LOGIN_SHELL_PATH_TIMEOUT_MS)
    expect(exec.calls[1].opts.killSignal).toBe('SIGKILL')
  })

  it('both inside the one limit: the first is stopped with SIGKILL after 5 s, the second gets the rest', async () => {
    vi.useFakeTimers()
    try {
      exec.reply = (n, done) => { if (n > 0) done(null, `${BEGIN}/usr/bin${END}`) }
      const read = loginShellPathReadAsync('/usr/bin/fish', {})
      await vi.advanceTimersByTimeAsync(4999)
      expect(exec.calls[0].killed).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(exec.calls[0].killed).toEqual(['SIGKILL'])
      exec.close[0]()
      expect(await read).toEqual({ outcome: 'path', path: '/usr/bin' })
      expect(exec.calls[1].opts.timeout).toBe(LOGIN_SHELL_PATH_TIMEOUT_MS - 5000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('any other shell is asked once, as a login shell', async () => {
    for (const shell of ['/usr/local/bin/pwsh', '/usr/bin/nu', '/usr/bin/fishy']) await loginShellPathReadAsync(shell, {})
    expect(exec.calls.map((c) => [c.how, c.args.slice(0, -1)])).toEqual(Array(3).fill(['execFile', ['-l', '-c']]))
  })
})
