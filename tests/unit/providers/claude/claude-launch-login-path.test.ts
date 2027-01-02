// A Claude session's launch line is written for the sh family, so off Windows
// its launcher is a sh-family shell whatever the user's login shell is
// (login-shell.ts shFamilyLoginShell). For a user whose login shell is fish or
// PowerShell, the PATH that shell builds is where their Claude Code (and an
// npm install's node) lives. So the launcher carries that PATH, reads no
// profile of its own, and the launch names the Claude Code found in it by its
// full path; the CLI checks ask the same question, so they never say
// installed for a Claude Code no session can start. Another login shell
// outside the sh family is asked the same way; when it reports no PATH, the
// launch and the checks both stay on the launcher's own login profile. No
// shell runs here: child_process is mocked (the login shell's answer is the
// test's), and so are the file tests.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { flatLaunch } from '../../../helpers/flat-launch'

const h = vi.hoisted(() => ({
  platform: 'darwin' as NodeJS.Platform,
  /** /bin/* shells that exist. */
  present: new Set<string>(['/bin/bash', '/bin/zsh', '/bin/sh']),
  /** Files a user may run. */
  runnable: new Set<string>(),
  /** Files nobody may run. */
  plain: new Set<string>(),
  /** Files with a run bit that only another user may run (owner-only, not ours). */
  othersOnly: new Set<string>(),
  /** What the login shell prints, or an Error it fails with. */
  loginShellOut: '' as string | Error,
  /** The claude a login shell names (`command -v claude`), by shell. */
  which: new Map<string, string>(),
  sync: [] as Array<{ file: string; args: string[]; opts: Record<string, unknown> }>,
  async: [] as Array<{ file: string; args: string[]; opts: Record<string, unknown> }>,
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
}))

vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  return { ...real, platform: () => h.platform, homedir: () => '/home/u' }
})
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const answer = (p: string) => {
    if (h.runnable.has(String(p))) return { isFile: () => true, mode: 0o100755 }
    if (h.plain.has(String(p))) return { isFile: () => true, mode: 0o100644 }
    if (h.othersOnly.has(String(p))) return { isFile: () => true, mode: 0o100744 }
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  }
  /** Whether this user may run `p`: only the runnable files. */
  const access = (p: string) => {
    answer(p)
    if (!h.runnable.has(p)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
  }
  const owned = (p: unknown) => String(p).startsWith('/')
  return {
    ...real,
    existsSync: (p: string) => (String(p).startsWith('/bin/') ? h.present.has(String(p)) : real.existsSync(p)),
    statSync: (p: string, ...rest: unknown[]) => (owned(p) ? answer(String(p)) : (real.statSync as (...a: unknown[]) => unknown)(p, ...rest)),
    accessSync: (p: string, ...rest: unknown[]) => (owned(p) ? access(String(p)) : (real.accessSync as (...a: unknown[]) => unknown)(p, ...rest)),
    promises: {
      ...real.promises,
      stat: async (p: string, ...rest: unknown[]) => (owned(p) ? answer(String(p)) : (real.promises.stat as (...a: unknown[]) => unknown)(p, ...rest)),
      access: async (p: string, ...rest: unknown[]) => (owned(p) ? access(String(p)) : (real.promises.access as (...a: unknown[]) => unknown)(p, ...rest)),
    },
  }
})
/** child_process: no process starts. A login shell asked for its PATH answers
 *  with `loginShellOut`; one asked for claude (login-shell.ts
 *  findInLoginShell, or the launch's own `command -v`) with `which`. */
function childProcessMock(real: typeof import('child_process')): Record<string, unknown> {
  const reply = (file: string, args: string[]): { err: Error | null; out: string } => {
    if (file === 'which') return { err: new Error('exit 1'), out: '' }
    if (String(args[args.length - 1]).includes('command -v claude')) {
      const w = h.which.get(file)
      // The question prints its answer between markers.
      const said = (found: string): string => `__CCC_LOGIN_PATH_BEGIN__${found}__CCC_LOGIN_PATH_NEXT____CCC_LOGIN_PATH_END__`
      // A shell that finds nothing exits with status 1: node reports it as an error whose code is that number (the CLI check
      // reads it as the shell's answer, "not there"; an error with no status is a shell that gave none, which it reads as null).
      return w ? { err: null, out: said(w) } : { err: Object.assign(new Error('exit 1'), { code: 1 }), out: said('') }
    }
    return h.loginShellOut instanceof Error ? { err: h.loginShellOut, out: '' } : { err: null, out: h.loginShellOut }
  }
  return {
    ...real,
    // An interactive question is started by spawn, in a session of its own:
    // an exit status is its output and no error, a failure to run is an error.
    spawn: (file: string, args: string[], opts: Record<string, unknown>) => {
      h.async.push({ file, args, opts })
      const r = reply(file, args)
      const stdout = Object.assign(new EventEmitter(), { setEncoding: () => {}, destroy: () => {} })
      const child = Object.assign(new EventEmitter(), { stdout, pid: undefined, kill: () => true })
      queueMicrotask(() => {
        if (r.err && typeof (r.err as { code?: unknown }).code !== 'number') { child.emit('error', r.err); return }
        if (r.out) stdout.emit('data', r.out)
        child.emit('exit')
        child.emit('close')
      })
      return child
    },
    execFile: (file: string, args: string[], opts: Record<string, unknown>, cb?: (e: unknown, out: unknown, err?: unknown) => void) => {
      h.async.push({ file, args, opts })
      const r = reply(file, args)
      queueMicrotask(() => cb?.(r.err, r.out, ''))
      return { pid: 1 }
    },
    execFileSync: (file: string, args: string[], opts: Record<string, unknown>) => {
      h.sync.push({ file, args, opts })
      const r = reply(file, args)
      if (r.err) throw r.err
      return r.out
    },
  }
}
vi.mock('child_process', async (importOriginal) => childProcessMock(await importOriginal<typeof import('child_process')>()))
vi.mock('node:child_process', async (importOriginal) => childProcessMock(await importOriginal<typeof import('child_process')>()))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn() },
  app: { getVersion: () => '0.0.0', getPath: () => '' },
  BrowserWindow: { getAllWindows: () => [] },
}))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../../src/main/pty-manager', () => ({ resolveClaudeForPty: () => ({ cmd: 'unused' }) }))
vi.mock('../../../../src/main/providers/account-start', () => ({ withAccountHome: (env: Record<string, string>) => env }))
vi.mock('../../../../src/main/claude-headless', () => ({ spawnClaudeHeadless: vi.fn() }))
vi.mock('../../../../src/main/ipc/setup-handlers', () => ({ getResourcesDirectory: () => '/res' }))
vi.mock('../../../../src/main/help-workspace', () => ({ ensureHelpWorkspace: () => null }))
vi.mock('../../../../src/main/provider-launch-gate', () => ({ providerProbeRefusal: () => null, providerLaunchRefusal: () => null }))

const { buildClaudeLocalSpawn: buildClaudeParts, CLAUDE_SPAWN_PART, claudeTerminalTabEnv, claudeSignInTabPath, elevatedKeptVariables, resolveClaudeBinary } = await import('../../../../src/main/providers/claude/spawn')
const buildClaudeLocalSpawn = flatLaunch(CLAUDE_SPAWN_PART, buildClaudeParts, { terminalTabEnv: claudeTerminalTabEnv, terminalTabKeeps: elevatedKeptVariables, signInTabPath: claudeSignInTabPath })
const { registerCliHandlers } = await import('../../../../src/main/ipc/cli-handlers')
const { probeClaudeCli, claudeInLoginShellPathAsync, recentClaudeInLoginShellPath, _resetClaudeCliProbeForTest, _resetClaudeLoginShellLookupForTest, CLAUDE_LOOKUP_REUSE_MS } = await import('../../../../src/main/claude-cli-probe')
const { LOGIN_SHELL_PATH_COMMAND, loginShellFindCommand } = await import('../../../../src/main/login-shell')
const { IPC } = await import('../../../../src/shared/ipc-channels')

const BASE_OPTS = { sessionId: 'ses-1', cwd: '/work/project', cols: 80, rows: 24 }
const APP_OWNED = {
  CLAUDE_MULTI_SESSION_ID: 'ses-1',
  CLAUDE_CODE_DISABLE_MOUSE: '1',
  CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN: '1',
  CLAUDE_CODE_DISABLE_MOUSE_CLICKS: '1',
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
  // Every case here is off Windows, where Claude Code's redraws are drawn whole.
  CLAUDE_CODE_FORCE_SYNC_OUTPUT: '1',
}
const FISH = '/opt/homebrew/bin/fish'
const APP_PATH = '/usr/bin:/bin'
/** The login shell's own PATH, as its profile builds it (a relative entry included). */
const OWN_PATH = '/Users/u/.local/bin:rel/bin:/opt/homebrew/bin:/usr/bin:/bin'
const OWN_PATH_ABSOLUTE = '/Users/u/.local/bin:/opt/homebrew/bin:/usr/bin:/bin'
const answered = (pathValue: string) => `Welcome to fish\n__CCC_LOGIN_PATH_BEGIN__${pathValue}__CCC_LOGIN_PATH_END__`

const saved = { shell: process.env.SHELL, path: process.env.PATH }
function restore(name: 'SHELL' | 'PATH', value: string | undefined): void {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

beforeEach(() => {
  h.platform = 'darwin'
  h.runnable = new Set(['/Users/u/.local/bin/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude', 'rel/bin/claude'])
  h.plain = new Set()
  h.othersOnly = new Set()
  h.loginShellOut = answered(OWN_PATH)
  h.which = new Map()
  h.sync.length = 0
  h.async.length = 0
  _resetClaudeLoginShellLookupForTest()
  _resetClaudeCliProbeForTest()
})
afterEach(() => {
  vi.restoreAllMocks()
  restore('SHELL', saved.shell)
  restore('PATH', saved.path)
})

describe('a Claude session of a user whose login shell is not of the sh family', () => {
  // A launch never starts the login shell in place (it would hold the main
  // process for as long as the shell's start-up files take). pty:spawn holds
  // it while the question is asked off the event loop
  // (providers/claude/launch-walk.ts), so the launch is built with the answer kept; these
  // cases ask the question first, as that hold does.
  const loginQuestions = () => h.async.filter((c) => c.args[0] === '-l' && c.args[c.args.length - 1] === LOGIN_SHELL_PATH_COMMAND)
  const prepare = (source: NodeJS.ProcessEnv) => claudeInLoginShellPathAsync(source, h.platform)

  it('the launcher carries the PATH that login shell builds, reads no profile of its own, and the launch names the Claude Code found in it', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH, HOME: '/home/u' }
    await prepare(source)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toEqual({
      cmd: '/bin/zsh',
      args: [],
      env: { ...source, ...APP_OWNED, PATH: OWN_PATH_ABSOLUTE },
    })
    expect(resolveClaudeBinary(undefined, source)).toEqual({ cmd: '/Users/u/.local/bin/claude', args: [] })
    // The question went to the user's own login shell (fish: as an interactive
    // login shell, in a session of its own), from the home folder, off the event
    // loop.
    expect(h.sync).toEqual([])
    expect(loginQuestions()).toHaveLength(1)
    expect(h.async[0].file).toBe(FISH)
    expect(h.async[0].args).toEqual(['-l', '-i', '-c', LOGIN_SHELL_PATH_COMMAND])
    expect(h.async[0].opts).toMatchObject({ cwd: '/home/u', env: source, detached: true })
    expect(source).toEqual({ SHELL: FISH, PATH: APP_PATH, HOME: '/home/u' })
  })

  it('a PowerShell user on Linux gets the same, under bash', async () => {
    h.platform = 'linux'
    const source = { SHELL: '/usr/bin/pwsh', PATH: APP_PATH }
    await prepare(source)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ cmd: '/bin/bash', args: [], env: { PATH: OWN_PATH_ABSOLUTE } })
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('/Users/u/.local/bin/claude')
    expect(h.sync).toEqual([])
    expect(loginQuestions().map((c) => [c.file, c.args])).toEqual([['/usr/bin/pwsh', ['-l', '-c', LOGIN_SHELL_PATH_COMMAND]]])
    // It waits at most 8 s for its answer.
    expect(loginQuestions()[0].opts).toMatchObject({ timeout: 8000 })
  })

  it('a launch with no answer kept starts no shell in place: it takes the sh-family login shell\'s own PATH, and the question it started is read by the next launch', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toEqual({ cmd: '/bin/zsh', args: ['-l'], env: { ...source, ...APP_OWNED } })
    expect(resolveClaudeBinary(undefined, source)).toEqual({ cmd: 'claude', args: [] })
    expect(h.sync).toEqual([])
    await new Promise((r) => setTimeout(r, 0))
    expect(loginQuestions()).toHaveLength(1)
    expect(h.sync).toEqual([])
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ args: [], env: { PATH: OWN_PATH_ABSOLUTE } })
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('/Users/u/.local/bin/claude')
    expect(loginQuestions()).toHaveLength(1)
    expect(h.sync).toEqual([])
  })

  it('launches asked for together while the shell is slow share one question, a cold launch and a prepared one alike', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    const prepared = [prepare(source), prepare({ ...source }), prepare({ ...source })]
    buildClaudeLocalSpawn({ ...BASE_OPTS }, source)
    buildClaudeLocalSpawn({ ...BASE_OPTS }, { ...source })
    const answers = await Promise.all(prepared)
    expect(answers[1]).toBe(answers[0])
    expect(answers[2]).toBe(answers[0])
    expect(answers[0]).toEqual({ path: OWN_PATH_ABSOLUTE, claude: '/Users/u/.local/bin/claude' })
    expect(loginQuestions()).toHaveLength(1)
    expect(h.sync).toEqual([])
    // The question ended: a later one (another PATH here) is its own.
    await prepare({ SHELL: FISH, PATH: '/usr/bin' })
    expect(loginQuestions()).toHaveLength(2)
  })

  it('no answer from that login shell, or no Claude Code in its PATH: the sh-family login shell builds the PATH, and Claude Code is named as before', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    h.loginShellOut = new Error('timed out')
    await prepare(source)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toEqual({ cmd: '/bin/zsh', args: ['-l'], env: { ...source, ...APP_OWNED } })
    expect(resolveClaudeBinary(undefined, source)).toEqual({ cmd: 'claude', args: [] })
    _resetClaudeLoginShellLookupForTest()
    h.loginShellOut = answered('/usr/bin:/bin')
    await prepare(source)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toEqual({ cmd: '/bin/zsh', args: ['-l'], env: { ...source, ...APP_OWNED } })
    expect(resolveClaudeBinary(undefined, source)).toEqual({ cmd: 'claude', args: [] })
    expect(h.sync).toEqual([])
  })

  // 2.1.3-beta.40, merge check: the result tells a shell that gave no answer (it
  // timed out or did not start: null) from one that answered with no PATH in it
  // (an exit status, or markers with nothing between them: path null). The CLI
  // check reads the first as no answer to go by and the second as an answer; the
  // launch reads both as none (below).
  it('the result tells no answer (null) from an answer with no PATH in it', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    const ask = async (out: string | Error) => {
      _resetClaudeLoginShellLookupForTest()
      h.loginShellOut = out
      return claudeInLoginShellPathAsync(source, 'darwin')
    }
    // No answer: stopped at its limit, did not start.
    expect(await ask(Object.assign(new Error('timed out'), { killed: true, code: null, signal: 'SIGTERM' }))).toBeNull()
    expect(await ask(Object.assign(new Error('spawn fish ENOENT'), { code: 'ENOENT', killed: false, signal: null }))).toBeNull()
    expect(await ask(new Error('no status at all'))).toBeNull()
    // An answer with no PATH: it exited with a status, or printed nothing the app can read.
    expect(await ask(Object.assign(new Error('exit 2'), { code: 2, killed: false, signal: null }))).toEqual({ path: null, claude: null })
    expect(await ask('nothing the app can read')).toEqual({ path: null, claude: null })
    expect(await ask('__CCC_LOGIN_PATH_BEGIN____CCC_LOGIN_PATH_END__')).toEqual({ path: null, claude: null })
    // An answer with a PATH, with Claude Code in it or not.
    expect(await ask(answered(OWN_PATH))).toEqual({ path: OWN_PATH_ABSOLUTE, claude: '/Users/u/.local/bin/claude' })
    h.runnable = new Set()
    expect(await ask(answered(OWN_PATH))).toEqual({ path: OWN_PATH_ABSOLUTE, claude: null })
  })

  it('a launch reads an answer with no PATH as it reads none: the launcher builds its own', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    h.loginShellOut = 'nothing the app can read'
    await claudeInLoginShellPathAsync(source, 'darwin')
    expect(recentClaudeInLoginShellPath(source, 'darwin')).toBeNull()
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toEqual({ cmd: '/bin/zsh', args: ['-l'], env: { ...source, ...APP_OWNED } })
  })

  it('a Claude Code only in a relative entry of that PATH is never named', async () => {
    h.runnable = new Set(['rel/bin/claude'])
    const source = { SHELL: FISH, PATH: APP_PATH }
    await prepare(source)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ args: ['-l'], env: { PATH: APP_PATH } })
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('claude')
  })

  it('a file in that PATH that nobody may run is passed over for the next folder\'s', async () => {
    h.runnable = new Set(['/opt/homebrew/bin/claude'])
    h.plain = new Set(['/Users/u/.local/bin/claude'])
    const source = { SHELL: FISH, PATH: APP_PATH }
    await prepare(source)
    buildClaudeLocalSpawn({ ...BASE_OPTS }, source)
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('/opt/homebrew/bin/claude')
  })

  it('a file in that PATH that only another user may run is passed over for the next folder\'s, at the launch and in the check', async () => {
    h.runnable = new Set(['/opt/homebrew/bin/claude'])
    h.othersOnly = new Set(['/Users/u/.local/bin/claude'])
    const source = { SHELL: FISH, PATH: APP_PATH }
    await prepare(source)
    buildClaudeLocalSpawn({ ...BASE_OPTS }, source)
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('/opt/homebrew/bin/claude')
    _resetClaudeLoginShellLookupForTest()
    expect(await claudeInLoginShellPathAsync(source, 'darwin')).toEqual({ path: OWN_PATH_ABSOLUTE, claude: '/opt/homebrew/bin/claude' })
  })

  it('the login shell is asked once per answer\'s life: a second launch reuses it, and one a minute later asks again, off the event loop', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH }
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    await prepare(source)
    buildClaudeLocalSpawn({ ...BASE_OPTS }, source)
    h.loginShellOut = new Error('a second question would fail')
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ args: [], env: { PATH: OWN_PATH_ABSOLUTE } })
    expect(loginQuestions()).toHaveLength(1)
    now += CLAUDE_LOOKUP_REUSE_MS
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ args: ['-l'] })
    await new Promise((r) => setTimeout(r, 0))
    // Asked again: an interactive fish that gave no PATH, then fish as a login shell.
    expect(loginQuestions().map((c) => c.args.slice(0, -1))).toEqual([['-l', '-i', '-c'], ['-l', '-i', '-c'], ['-l', '-c']])
    expect(h.sync).toEqual([])
  })

  it('a sh-family login shell, a terminal tab and an elevated tab ask nothing and keep what they had', () => {
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, { SHELL: '/bin/zsh', PATH: APP_PATH })).toMatchObject({ cmd: '/bin/zsh', args: ['-l'], env: { PATH: APP_PATH } })
    expect(resolveClaudeBinary(undefined, { SHELL: '/bin/zsh', PATH: APP_PATH }).cmd).toBe('claude')
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS, shellOnly: true }, { SHELL: FISH, PATH: APP_PATH })).toMatchObject({ cmd: FISH, args: ['-l'], env: { PATH: APP_PATH } })
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS, shellOnly: true, elevated: true }, { SHELL: FISH, PATH: APP_PATH })).toMatchObject({ cmd: 'sudo', args: ['env', 'CLAUDE_CODE_DISABLE_MOUSE=1', 'CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1', 'CLAUDE_CODE_DISABLE_MOUSE_CLICKS=1', 'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1', 'CLAUDE_CODE_FORCE_SYNC_OUTPUT=1', FISH, '-l'] })
    expect(h.sync).toEqual([])
    expect(h.async).toEqual([])
  })

  // The app types Claude Code's launch line (sh syntax)
  // into a sign-in tab, so it runs under the Claude session's launcher with
  // that session's PATH, never the user's fish, and never elevated.
  it('a sign-in tab of a fish user runs under the Claude session\'s launcher, with the PATH fish builds', async () => {
    const source = { SHELL: FISH, PATH: APP_PATH, HOME: '/home/u' }
    await prepare(source)
    const session = buildClaudeLocalSpawn({ ...BASE_OPTS }, source)
    expect(session).toEqual({ cmd: '/bin/zsh', args: [], env: { ...source, ...APP_OWNED, PATH: OWN_PATH_ABSOLUTE } })
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS, shellOnly: true, signIn: true }, source)).toEqual(session)
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS, shellOnly: true, signIn: true, elevated: true }, source)).toEqual(session)
    expect(h.sync).toEqual([])
  })
})

describe('the CLI checks ask what the launch will run', () => {
  // The CLI check reads process.platform (the setup probe os.platform()):
  // both run as macOS here, and are put back after.
  const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
  beforeEach(() => {
    process.env.SHELL = FISH
    process.env.PATH = APP_PATH
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
  })
  afterEach(() => { Object.defineProperty(process, 'platform', hostPlatform) })

  it('the CLI check: Claude Code in that login shell\'s PATH is installed, with no other question asked', async () => {
    registerCliHandlers()
    // Registration starts the question off the event loop, and the check joins
    // it (one question for both); settle it, then let the check ask afresh.
    await new Promise((r) => setTimeout(r, 0))
    _resetClaudeLoginShellLookupForTest()
    const check = h.handlers.get(IPC.CLI_CHECK)!
    h.async.length = 0
    expect(await check()).toBe(true)
    expect(h.async.map((c) => [c.file, c.args])).toEqual([[FISH, ['-l', '-i', '-c', LOGIN_SHELL_PATH_COMMAND]]])
  })

  it('the CLI check: none in that PATH -> the sh-family launcher\'s own login shell is asked, never the user\'s', async () => {
    h.runnable = new Set()
    h.which.set('/bin/zsh', '/usr/local/bin/claude')
    h.which.set(FISH, '/somewhere/claude')
    registerCliHandlers()
    await new Promise((r) => setTimeout(r, 0))
    _resetClaudeLoginShellLookupForTest()
    const check = h.handlers.get(IPC.CLI_CHECK)!
    h.async.length = 0
    expect(await check()).toBe(true)
    expect(h.async.map((c) => c.file)).toEqual([FISH, '/bin/zsh'])
    expect(h.async[1].args).toEqual(['-l', '-c', loginShellFindCommand('claude')])
    h.which.delete('/bin/zsh')
    expect(await check()).toBe(false)
  })

  it('the setup probe reports the Claude Code the launch will name', async () => {
    const r = await probeClaudeCli()
    expect(r).toMatchObject({ installed: true, path: '/Users/u/.local/bin/claude' })
    h.runnable = new Set()
    h.which.set('/bin/zsh', '/usr/local/bin/claude')
    h.which.set(FISH, '/somewhere/claude')
    _resetClaudeCliProbeForTest()
    expect(await probeClaudeCli()).toMatchObject({ installed: true, path: '/usr/local/bin/claude' })
    expect(h.async.some((c) => c.file === FISH && c.args.some((a) => a.includes('command -v claude')))).toBe(false)
  })

  it('a launch right after the CLI check uses its answer and asks nothing on the event loop', async () => {
    registerCliHandlers()
    expect(await h.handlers.get(IPC.CLI_CHECK)!()).toBe(true)
    // The same login shell and PATH the check was asked under (beforeEach).
    const source = { SHELL: FISH, PATH: APP_PATH }
    expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source)).toMatchObject({ cmd: '/bin/zsh', args: [], env: { PATH: OWN_PATH_ABSOLUTE } })
    expect(resolveClaudeBinary(undefined, source).cmd).toBe('/Users/u/.local/bin/claude')
    expect(h.sync).toEqual([])
  })

  // The real probe and handler, with the shells' answers as the stand-ins give them:
  // the user's own shell that gave no answer leaves a `which` that misses as no
  // answer too; one that answered leaves it a real not-found.
  it('the user\'s own shell timed out or did not start, and which misses: null; it answered, and which misses: false', async () => {
    h.runnable = new Set()
    registerCliHandlers()
    await new Promise((r) => setTimeout(r, 0))
    const check = h.handlers.get(IPC.CLI_CHECK)!
    const noAnswer: Array<[string, Error]> = [
      ['timed out', Object.assign(new Error('timed out'), { killed: true, code: null, signal: 'SIGTERM' })],
      ['did not start', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT', killed: false, signal: null })],
    ]
    for (const [why, err] of noAnswer) {
      _resetClaudeLoginShellLookupForTest()
      h.loginShellOut = err
      expect(await check(), why).toBe(null)
    }
    for (const out of [answered('/usr/bin:/bin'), 'nothing the app can read', Object.assign(new Error('exit 3'), { code: 3, killed: false, signal: null })]) {
      _resetClaudeLoginShellLookupForTest()
      h.loginShellOut = out
      expect(await check(), String(out)).toBe(false)
    }
  })

  it('another login shell outside the sh family that reports no PATH: the CLI check and the launch both stay on the launcher\'s own login shell', async () => {
    h.loginShellOut = new Error('no answer')
    h.which.set('/bin/zsh', '/usr/local/bin/claude')
    registerCliHandlers()
    // Let the ask registration starts settle first, so its answer cannot land
    // after the ones below.
    await new Promise((r) => setTimeout(r, 0))
    const check = h.handlers.get(IPC.CLI_CHECK)!
    for (const shell of ['/opt/homebrew/bin/nu', '/bin/tcsh']) {
      process.env.SHELL = shell
      _resetClaudeLoginShellLookupForTest()
      h.async.length = 0
      h.sync.length = 0
      // The check: the user's shell is asked, gives nothing, and the launcher's
      // own login shell answers -- never the user's shell for claude itself.
      expect(await check(), shell).toBe(true)
      expect(h.async.map((c) => [c.file, c.args]), shell).toEqual([[shell, ['-l', '-c', LOGIN_SHELL_PATH_COMMAND]], ['/bin/zsh', ['-l', '-c', loginShellFindCommand('claude')]]])
      // The launch: the same login shell builds the PATH, and Claude Code is named.
      const source = { SHELL: shell, PATH: APP_PATH }
      expect(buildClaudeLocalSpawn({ ...BASE_OPTS }, source), shell).toEqual({ cmd: '/bin/zsh', args: ['-l'], env: { ...source, ...APP_OWNED } })
      expect(resolveClaudeBinary(undefined, source), shell).toEqual({ cmd: 'claude', args: [] })
      expect(h.sync, shell).toEqual([])
    }
  })
})
