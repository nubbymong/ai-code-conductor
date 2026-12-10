/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4 and D5): the
 * install step on this computer (src/main/program-update.ts).
 *
 * - The provider's argv runs as it is: argv[0] the program by its full path,
 *   every other element one whole argument, no shell; on macOS and Linux the
 *   program's own folder first on PATH.
 * - On Windows a bare name is looked for only in the folders PATH names in
 *   full (the Feature Guide's promise), an .exe before a .cmd; a .cmd starts
 *   only through the system cmd.exe with plain arguments, by the app's
 *   reviewed route (windowsStartCommand), and the child's own lookups stay
 *   in PATH's full folders. Anything cmd.exe would read as its own is
 *   refused, and nothing starts.
 * - How it ended is said in the machine's own words: Permission denied,
 *   Timed out, Not found, or its last line; a clean exit is ok.
 *
 * Nothing is started: the run and the PATH walk are fakes.
 *
 * Mutants this must catch: a shell; a bare name started as it is (the
 * current folder searched); a cmd line built from a token with `&`, `|`,
 * `%`, `^`, a quote or a space; a refused argv that still runs; a non-zero
 * exit read as ok; a time-out read as a plain failure; a taskkill that
 * failed, or that ended nothing, leaving the program (and so the step, and
 * the tab's Updating) running for good; a run that waits for its own end
 * after the grace kill, which never comes while a program the step started
 * holds its output (npm's node.exe under cmd.exe), so program-update:run
 * never answers.
 */
import { describe, it, expect, vi } from 'vitest'
const cp = vi.hoisted(() => ({ calls: [] as Array<{ file: string; args: string[]; opts: Record<string, unknown> }>, stdinEnded: 0, hang: false, fail: false, deaf: false, killed: 0, finish: null as null | ((code: number | null) => void) }))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  // The real run's one start, faked: what it is handed, then a clean exit;
  // or (cp.hang) a program that runs until it is ended, by its own kill
  // or by the tree's end (cp.finish); with cp.deaf its own kill ends it but
  // its run never ends (a program it started holds its output pipes).
  execFile: (file: string, args: string[], opts: Record<string, unknown>, done: (e: unknown, out: string, err: string) => void) => {
    cp.calls.push({ file, args, opts })
    if (!cp.hang) {
      // cp.fail: a program that ends in an error (a taskkill that failed).
      queueMicrotask(() => done(cp.fail ? Object.assign(new Error('failed'), { code: 1 }) : null, 'ok', ''))
      return { stdin: { end: () => { cp.stdinEnded++ } } }
    }
    cp.finish = (code) => done(Object.assign(new Error('ended'), { code, killed: code === null }), '', '')
    return { pid: 4242, stdin: { end: () => { cp.stdinEnded++ } }, kill: () => { cp.killed++; if (!cp.deaf) cp.finish?.(null) } }
  },
}))
import { endWindowsTree, localUpdateCommand, makeRunLocal, runLocal, runLocalUpdate, LOCAL_UPDATE_TIMEOUT_MS, STEP_MAY_STILL_RUN, type LocalRun } from '../../../src/main/program-update'

const WIN_ENV = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Program Files\\nodejs;.\\bin' }
/** The PATH walk: npm.cmd in the Node.js folder, as its installer puts it. */
const findNpm = vi.fn(async (names: readonly string[]) => (names.includes('npm.cmd') ? 'C:\\Program Files\\nodejs\\npm.cmd' : null))

describe('localUpdateCommand', () => {
  it('runs the argv as it is on macOS and Linux (no shell), its own folder first on PATH', async () => {
    expect(await localUpdateCommand(['/opt/node/bin/npm', 'install', '-g', 'pkg@1.2.3'], 'linux', { PATH: '/usr/bin' })).toEqual({ file: '/opt/node/bin/npm', args: ['install', '-g', 'pkg@1.2.3'], env: { PATH: '/opt/node/bin:/usr/bin' } })
    expect(await localUpdateCommand(['/usr/local/bin/brew', 'upgrade', '--cask', 'x'], 'darwin', {})).toEqual({ file: '/usr/local/bin/brew', args: ['upgrade', '--cask', 'x'], env: { PATH: '/usr/local/bin' } })
  })

  it('a program not named by its full path off Windows is not looked for: Not found', async () => {
    expect(await localUpdateCommand(['npm', 'install'], 'linux', { PATH: '/usr/bin' })).toEqual({ refused: 'Not found' })
    expect(await localUpdateCommand(['./npm', 'install'], 'darwin', { PATH: '/usr/bin' })).toEqual({ refused: 'Not found' })
  })

  it('an .exe on Windows by its full path runs as it is, the child\'s lookups kept to PATH\'s full folders', async () => {
    const cmd = await localUpdateCommand(['C:\\Tools\\up.exe', 'update'], 'win32', WIN_ENV, findNpm)
    expect(cmd).toMatchObject({ file: 'C:\\Tools\\up.exe', args: ['update'] })
    expect((cmd as { verbatim?: true }).verbatim).toBeUndefined()
    expect((cmd as { env: Record<string, string> }).env).toMatchObject({ NoDefaultCurrentDirectoryInExePath: '1', PATH: 'C:\\Program Files\\nodejs' })
  })

  it('a bare npm.cmd on Windows: found in PATH\'s full folders (an .exe first), then through the system cmd.exe', async () => {
    findNpm.mockClear()
    const cmd = await localUpdateCommand(['npm.cmd', 'install', '-g', '@scope/pkg@1.2.3'], 'win32', WIN_ENV, findNpm)
    expect(findNpm).toHaveBeenCalledWith(['npm.exe', 'npm.cmd'], WIN_ENV)
    expect(cmd).toMatchObject({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/v:off', '/s', '/c', '""C:\\Program Files\\nodejs\\npm.cmd" install -g @scope/pkg@1.2.3"'], verbatim: true })
    expect((cmd as { env: Record<string, string> }).env.NoDefaultCurrentDirectoryInExePath).toBe('1')
  })

  it('a bare name found in no folder PATH names in full is not started: Not found', async () => {
    expect(await localUpdateCommand(['npm.cmd', 'install'], 'win32', WIN_ENV, async () => null)).toEqual({ refused: 'Not found' })
    expect(await localUpdateCommand(['npm.cmd', 'install'], 'win32', WIN_ENV, async () => { throw new Error('walk') })).toEqual({ refused: 'Not found' })
  })

  it('a relative path, or a name with odd characters, is never looked for', async () => {
    const find = vi.fn(async (_names: readonly string[]) => 'C:\\Program Files\\nodejs\\npm.cmd')
    for (const bad of ['bin\\npm.cmd', '.\\npm.cmd', 'npm cmd', 'npm&.cmd']) {
      expect(await localUpdateCommand([bad, 'install'], 'win32', WIN_ENV, find), bad).toEqual({ refused: 'Not allowed' })
    }
    expect(find).not.toHaveBeenCalled()
  })

  it('a command file whose argv holds anything cmd.exe reads is refused', async () => {
    for (const bad of ['1.2.3&calc', 'a|b', '%PATH%', 'a^b', 'a"b', 'a b', '!x!', 'a<b', 'a>b', '(x)']) {
      expect(await localUpdateCommand(['npm.cmd', 'install', bad], 'win32', WIN_ENV, findNpm), bad).toEqual({ refused: 'Not allowed' })
    }
  })

  it('a hostile SystemRoot names no cmd.exe: refused', async () => {
    expect(await localUpdateCommand(['npm.cmd', 'i'], 'win32', { ...WIN_ENV, SystemRoot: 'C:\\evil" & calc' }, findNpm)).toEqual({ refused: 'Not allowed' })
  })

  it('an empty argv, or an element with a NUL or a line break, is refused', async () => {
    expect(await localUpdateCommand([], 'linux')).toEqual({ refused: 'Not allowed' })
    expect(await localUpdateCommand(['/bin/x', 'a\nb'], 'linux')).toEqual({ refused: 'Not allowed' })
    expect(await localUpdateCommand(['/bin/x', ''], 'linux')).toEqual({ refused: 'Not allowed' })
  })
})

describe('runLocalUpdate', () => {
  const ok: LocalRun = async () => ({ code: 0, stdout: 'added 1 package', stderr: '', timedOut: false })

  it('a clean exit is ok; the argv reaches the run unchanged, bounded', async () => {
    const run = vi.fn(ok)
    expect(await runLocalUpdate(['/opt/bin/npm', 'install', '-g', 'pkg@1.2.3'], 'linux', run, LOCAL_UPDATE_TIMEOUT_MS, { PATH: '/usr/bin' })).toEqual({ ok: true })
    expect(run).toHaveBeenCalledWith({ file: '/opt/bin/npm', args: ['install', '-g', 'pkg@1.2.3'], env: { PATH: '/opt/bin:/usr/bin' } }, LOCAL_UPDATE_TIMEOUT_MS)
  })

  it('a refusal starts nothing', async () => {
    const run = vi.fn(ok)
    const r = await runLocalUpdate(['npm.cmd', 'install', '1.2.3&calc'], 'win32', run, LOCAL_UPDATE_TIMEOUT_MS, WIN_ENV, findNpm)
    expect(r).toEqual({ ok: false, reason: 'Not allowed', line: 'Not allowed' })
    expect(run).not.toHaveBeenCalled()
  })

  it('a failure says the machine\'s reason, and keeps its last line', async () => {
    const r = await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => ({ code: 243, stdout: '', stderr: 'npm error code EACCES\nnpm error path /usr/lib/node_modules', timedOut: false }))
    expect(r).toEqual({ ok: false, reason: 'Permission denied', line: 'npm error path /usr/lib/node_modules' })
  })

  it('a time-out says Timed out; a program that did not start says Not found', async () => {
    expect(await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => ({ code: null, stdout: '', stderr: '', timedOut: true }))).toEqual({ ok: false, reason: 'Timed out', line: 'Timed out' })
    const gone = await runLocalUpdate(['/gone/npm', 'i'], 'linux', async () => ({ code: null, stdout: '', stderr: '', timedOut: false, error: 'ENOENT: spawn /gone/npm ENOENT' }))
    expect(gone.ok).toBe(false)
    expect(gone.ok ? '' : gone.reason).toBe('Not found')
  })

  it('a run that throws says No answer', async () => {
    const r = await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => { throw new Error('boom') })
    expect(r).toEqual({ ok: false, reason: 'No answer', line: 'boom' })
  })
})

describe('runLocal: the one real start', () => {
  it('execFile with the command\'s own environment, no shell, no window, bounded, its input closed', async () => {
    cp.calls = []
    cp.stdinEnded = 0
    const env = { PATH: '/opt/bin:/usr/bin' }
    expect(await runLocal({ file: '/opt/bin/npm', args: ['install'], env }, 1234)).toEqual({ code: 0, stdout: 'ok', stderr: '', timedOut: false })
    expect(cp.calls).toHaveLength(1)
    expect(cp.calls[0]).toMatchObject({ file: '/opt/bin/npm', args: ['install'] })
    expect(cp.calls[0].opts).toMatchObject({ env, windowsHide: true })
    expect(cp.calls[0].opts.shell).toBeUndefined()
    expect(cp.calls[0].opts.windowsVerbatimArguments).toBeUndefined()
    expect(cp.stdinEnded).toBe(1)
    await runLocal({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], env, verbatim: true }, 1000)
    expect(cp.calls[1].opts.windowsVerbatimArguments).toBe(true)
  })

  it('past its time the whole tree ends: on Windows by its pid (npm runs under cmd.exe), elsewhere the program itself', async () => {
    cp.calls = []
    cp.hang = true
    cp.killed = 0
    try {
      const endTree = vi.fn(() => { cp.finish?.(1); return true })
      const r = await makeRunLocal('win32', endTree)({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], env: {}, verbatim: true }, 5)
      expect(endTree).toHaveBeenCalledWith(4242, expect.any(Function))
      expect(cp.killed).toBe(0)
      expect(r.timedOut).toBe(true)
      // No taskkill to start: the program itself is ended.
      const none = vi.fn(() => false)
      expect((await makeRunLocal('win32', none)({ file: 'C:\\x\\npm.exe', args: [], env: {} }, 5)).timedOut).toBe(true)
      expect(cp.killed).toBe(1)
      const posix = vi.fn(() => true)
      expect((await makeRunLocal('linux', posix)({ file: '/opt/bin/npm', args: [], env: {} }, 5)).timedOut).toBe(true)
      expect(posix).not.toHaveBeenCalled()
      expect(cp.killed).toBe(2)
    } finally {
      cp.hang = false
      cp.finish = null
    }
  })

  it('a taskkill that ends nothing is backed by ending the program itself after its grace, so the step always ends', async () => {
    cp.calls = []
    cp.hang = true
    cp.killed = 0
    try {
      // A taskkill that started and ended nothing: the run would never answer.
      const endNothing = vi.fn(() => true)
      const r = await makeRunLocal('win32', endNothing, 5)({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], env: {}, verbatim: true }, 5)
      expect(endNothing).toHaveBeenCalledWith(4242, expect.any(Function))
      expect(cp.killed).toBe(1)
      expect(r.timedOut).toBe(true)
      // A taskkill that ended the tree: the grace does not end it again.
      cp.killed = 0
      const ends = vi.fn(() => { cp.finish?.(1); return true })
      expect((await makeRunLocal('win32', ends, 5)({ file: 'C:\\x\\npm.exe', args: [], env: {} }, 5)).timedOut).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(cp.killed).toBe(0)
    } finally {
      cp.hang = false
      cp.finish = null
    }
  })

  it('a taskkill that failed ends the program itself at once, without waiting for the grace', async () => {
    cp.calls = []
    cp.hang = true
    cp.killed = 0
    try {
      const failing = vi.fn((_pid: number, onFailed: () => void) => { onFailed(); return true })
      const r = await makeRunLocal('win32', failing, 600_000)({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], env: {}, verbatim: true }, 5)
      expect(cp.killed).toBe(1)
      expect(r.timedOut).toBe(true)
    } finally {
      cp.hang = false
      cp.finish = null
    }
  })

  it('a step whose programs outlive the grace kill (its run never ends) still answers, as timed out, saying they may still run', async () => {
    cp.calls = []
    cp.hang = true
    cp.deaf = true
    cp.killed = 0
    const noAnswer = () => new Promise<'no answer'>((resolve) => setTimeout(() => resolve('no answer'), 500))
    try {
      // On Windows: the taskkill ended nothing, and ending cmd.exe does not
      // end the run (npm's node.exe holds its output).
      const endNothing = vi.fn(() => true)
      const win = await Promise.race([makeRunLocal('win32', endNothing, 5)({ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d'], env: {}, verbatim: true }, 5), noAnswer()])
      expect(win).toEqual({ code: null, stdout: '', stderr: '', timedOut: true, stillRunning: true })
      expect(cp.killed).toBe(1)
      // No taskkill to start, and on macOS and Linux: the program is ended,
      // and the run answers a grace later all the same.
      const none = await Promise.race([makeRunLocal('win32', vi.fn(() => false), 5)({ file: 'C:\\x\\npm.exe', args: [], env: {} }, 5), noAnswer()])
      expect(none).toMatchObject({ timedOut: true, stillRunning: true })
      const posix = await Promise.race([makeRunLocal('linux', vi.fn(() => true), 5)({ file: '/opt/bin/npm', args: [], env: {} }, 5), noAnswer()])
      expect(posix).toMatchObject({ timedOut: true, stillRunning: true })
      expect(cp.killed).toBe(3)
      // The tab leaves Updating: Update failed, Timed out, and the line says so.
      expect(await runLocalUpdate(['/opt/bin/npm', 'i'], 'linux', async () => ({ code: null, stdout: '', stderr: 'npm warn still going', timedOut: true, stillRunning: true }))).toEqual({ ok: false, reason: 'Timed out', line: STEP_MAY_STILL_RUN })
      expect(STEP_MAY_STILL_RUN).toBe('Timed out; its programs may still be running')
    } finally {
      cp.hang = false
      cp.deaf = false
      cp.finish = null
    }
  })

  it('the real taskkill reports its own failure to the caller, and its success to no one', async () => {
    cp.calls = []
    const failed = vi.fn()
    cp.fail = true
    try {
      expect(endWindowsTree(4242, { SystemRoot: 'C:\\Windows' }, failed)).toBe(true)
      await Promise.resolve()
      await Promise.resolve()
      expect(failed).toHaveBeenCalledTimes(1)
    } finally {
      cp.fail = false
    }
    const fine = vi.fn()
    expect(endWindowsTree(4242, { SystemRoot: 'C:\\Windows' }, fine)).toBe(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(fine).not.toHaveBeenCalled()
  })

  it('the tree is ended by the system taskkill by its full path, and by nothing without a plain system folder', () => {
    cp.calls = []
    expect(endWindowsTree(4242, { SystemRoot: 'C:\\Windows' })).toBe(true)
    expect(cp.calls).toHaveLength(1)
    expect(cp.calls[0]).toMatchObject({ file: 'C:\\Windows\\System32\\taskkill.exe', args: ['/pid', '4242', '/T', '/F'] })
    expect(cp.calls[0].opts.shell).toBeUndefined()
    expect(endWindowsTree(4242, { SystemRoot: '..\\evil' })).toBe(false)
    expect(cp.calls).toHaveLength(1)
  })
})
