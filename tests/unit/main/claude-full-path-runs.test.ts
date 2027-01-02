// The Claude Code runs the app starts itself on macOS and Linux (a headless run, the sign-in read) start the program by
// its full path with no shell. Every program and shell is a stand-in: nothing is started and no real folder is read.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  env: {} as Record<string, string>,
  /** The full path the sh-family login shell names for `claude`; null for its plain "not found". */
  named: null as string | null,
  /** While set, the login shell's answer waits for it. */
  answering: null as Promise<void> | null,
  /** How often the login shell was asked for `claude`. */
  asked: 0,
  /** What the installer's folder holds. */
  installed: null as string | null,
  /** The files a PATH search may run. */
  present: new Set<string>(),
  searched: [] as string[],
  /** While true, a file question never answers (a PATH folder on a mount that is gone). */
  stalled: false,
  /** While set, a file question's answer waits for it. */
  holding: null as Promise<void> | null,
  /** A login shell outside the sh family (fish), and the PATH it builds; null for a user who has none. */
  ownShell: null as string | null,
  ownPath: null as string | null,
  spawned: [] as Array<{ file: string; args: string[]; opts: { env: Record<string, string>; shell?: boolean } }>,
}))

vi.mock('os', async (importOriginal) => {
  const real = await importOriginal<typeof import('os')>()
  const platform = (): NodeJS.Platform => 'linux'
  return { ...real, platform, default: { ...real, platform } }
})
vi.mock('child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('child_process')>()
  const spawn = (file: string, args: string[], opts: { env: Record<string, string> }): unknown => {
    h.spawned.push({ file, args, opts })
    const child = { pid: 1, stdin: null, stdout: null, stderr: null, kill: () => true, on: (event: string, done: (code: number) => void) => { if (event === 'close') queueMicrotask(() => done(0)); return child } }
    return child
  }
  // Only `which` is asked here (claude-cli-probe.ts): a plain miss.
  const execFile = (_file: string, _args: string[], _opts: unknown, cb: (e: Error, out: string) => void): object => {
    queueMicrotask(() => cb(Object.assign(new Error('not found'), { code: 1 }), ''))
    return {}
  }
  return { ...real, spawn, execFile }
})
vi.mock('../../../src/main/login-shell', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/login-shell')>()
  return {
    ...real,
    loginShellWithOwnPath: () => h.ownShell,
    loginShellPathReadAsync: async () => (h.ownPath ? { outcome: 'path', path: h.ownPath } : { outcome: 'silent' }),
    shFamilyLoginShell: () => '/bin/zsh',
    findInLoginShell: async () => {
      h.asked++
      if (h.answering) await h.answering
      return { status: h.named ? 'ok' : 'miss', said: { found: h.named ?? '', path: null }, files: [h.named], interactive: false, askedInteractive: false }
    },
    findOnPosixPathAsync: (name: string, pathValue: string) => real.findOnPosixPathAsync(name, pathValue, async (p) => {
      h.searched.push(p)
      if (h.stalled) await new Promise<never>(() => {})
      if (h.holding) await h.holding
      return h.present.has(p)
    }),
  }
})
vi.mock('../../../src/main/assistant-install-folder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/assistant-install-folder')>()),
  findInInstallFolder: async () => h.installed,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))
vi.mock('../../../src/main/providers/account-start', () => ({ withAccountHome: () => ({ ...h.env }) }))
vi.mock('../../../src/main/managed-launch-diagnostics', () => ({ AUTH_STATUS_LAUNCH_ID: 'auth-status', gateManagedLaunch: async () => ({ status: 'clean' }), peekGateVerdict: () => undefined }))
vi.mock('../../../src/main/profile-consumers', () => ({ acquireProfileConsumer: () => null, holdProfileForRun: async () => () => {}, pendingProfileRefresh: () => null }))
vi.mock('../../../src/main/profile-id', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../src/main/profile-id')>()), profileIdFromHome: () => null }))

const { spawnClaudeHeadless, _setProbeWaitForTest } = await import('../../../src/main/claude-headless')
const { claudeAuthStatusCommand } = await import('../../../src/main/account-web/claude-cli-auth')
const { probeClaudeCli, claudeFoundByLastProbe, claudeInLoginShellPathAsync, recentClaudeInLoginShellPath, _resetClaudeCliProbeForTest, _resetClaudeLoginShellLookupForTest } = await import('../../../src/main/claude-cli-probe')
const { installedPathOf, _resetInstallFoldersForTest } = await import('../../../src/main/assistant-install-folder')
const { keepLoginShellPath, _resetKeptLoginShellPathForTest } = await import('../../../src/main/login-shell')
const { beginQuitHold, _resetQuitHoldForTest } = await import('../../../src/main/quit-hold')

const NONE = 'Claude Code was not found in the folders your login shell names. Install it, or add its folder to PATH, then try again.'
const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  Object.assign(h, { env: { PATH: '/usr/bin:/bin', HOME: '/home/u' }, named: null, answering: null, asked: 0, holding: null, installed: null, present: new Set<string>(), searched: [], stalled: false, ownShell: null, ownPath: null, spawned: [] })
  _resetClaudeCliProbeForTest()
  _resetInstallFoldersForTest()
  _resetKeptLoginShellPathForTest()
  _resetClaudeLoginShellLookupForTest()
  _setProbeWaitForTest(null)
})
afterEach(() => {
  Object.defineProperty(process, 'platform', hostPlatform)
  _resetQuitHoldForTest()
})

const run = (signal?: AbortSignal) => spawnClaudeHeadless(['--version'], 10_000, undefined, null, signal)
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 20))

describe('a headless run off Windows starts Claude Code by its full path', () => {
  it('starts the full path the login shell named, with no shell, its folder first on PATH', async () => {
    h.named = '/opt/tools/bin/claude'
    h.present.add(h.named)
    await probeClaudeCli()
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => [s.file, s.args])).toEqual([['/opt/tools/bin/claude', ['--version']]])
    expect(h.spawned[0].opts.shell).toBeUndefined()
    expect(h.spawned[0].opts.env.PATH).toBe('/opt/tools/bin:/usr/bin:/bin')
  })

  it('a run that comes before the probe has answered waits for it and starts', async () => {
    let answer = (): void => {}
    h.answering = new Promise<void>((r) => { answer = r })
    h.named = '/opt/tools/bin/claude'
    h.present.add(h.named)
    const probe = probeClaudeCli()
    const running = run()
    await tick()
    expect(h.spawned).toEqual([])
    answer()
    expect((await running).code).toBe(0)
    await probe
    expect(h.spawned.map((s) => s.file)).toEqual(['/opt/tools/bin/claude'])
  })

  it('a probe under way names the one that starts, also when a folder of PATH holds another', async () => {
    let answer = (): void => {}
    h.answering = new Promise<void>((r) => { answer = r })
    h.named = '/opt/tools/bin/claude'
    h.present = new Set([h.named, '/usr/bin/claude'])
    const probe = probeClaudeCli()
    const running = run()
    await tick()
    expect(h.spawned).toEqual([])
    answer()
    expect((await running).code).toBe(0)
    await probe
    expect(h.spawned.map((s) => s.file)).toEqual(['/opt/tools/bin/claude'])
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual(['/opt/tools/bin/claude', '/opt/tools/bin/claude'])
  })

  it('a probe under way that finds none: the one in a folder of PATH starts, and the login shell is asked once', async () => {
    let answer = (): void => {}
    h.answering = new Promise<void>((r) => { answer = r })
    h.present.add('/usr/bin/claude')
    const probe = probeClaudeCli()
    const running = run()
    await tick()
    answer()
    expect((await running).code).toBe(0)
    await probe
    expect(h.spawned.map((s) => s.file)).toEqual(['/usr/bin/claude'])
    expect(h.asked).toBe(1)
  })

  it('once the app is quitting, a lookup under way asks no login shell and nothing starts', async () => {
    let go = (): void => {}
    h.holding = new Promise<void>((r) => { go = r })
    h.named = '/opt/tools/bin/claude'
    void run()
    await tick()
    expect(h.searched.length).toBeGreaterThan(0)
    beginQuitHold()
    h.present.add(h.named)
    go()
    await tick()
    expect([h.asked, h.spawned]).toEqual([0, []])
  })

  it('with nothing known and no probe under way, it asks and starts what the probe finds', async () => {
    h.named = '/opt/tools/bin/claude'
    h.present.add(h.named)
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual(['/opt/tools/bin/claude'])
  })

  it('a Claude Code kept in its installer\'s folder starts', async () => {
    h.installed = '/home/u/.local/bin/claude'
    h.present.add(h.installed)
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual(['/home/u/.local/bin/claude'])
    expect(h.spawned[0].opts.env.PATH).toBe('/home/u/.local/bin:/usr/bin:/bin')
  })

  it('a Claude Code in a folder only the login shell\'s PATH names starts', async () => {
    keepLoginShellPath('/opt/homebrew/bin:/usr/bin')
    h.present = new Set(['/opt/homebrew/bin/claude'])
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual(['/opt/homebrew/bin/claude'])
    expect(h.spawned[0].opts.env.PATH).toBe('/opt/homebrew/bin:/usr/bin:/bin')
  })

  it('searches absolute PATH entries only, and the run\'s PATH keeps only those', async () => {
    h.env.PATH = '.::relative/bin:/usr/bin'
    h.present = new Set(['claude', './claude', 'relative/bin/claude', '/usr/bin/claude'])
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual(['/usr/bin/claude'])
    expect(h.spawned[0].opts.env.PATH).toBe('/usr/bin')
    expect(h.searched.filter((p) => !p.startsWith('/'))).toEqual([])
  })

  it('with none found, nothing starts and the run says so', async () => {
    const res = await run()
    expect(res).toEqual({ code: 1, stdout: '', stderr: NONE })
    expect(h.spawned).toEqual([])
  })

  it('a probe that gives no answer within the wait: nothing starts', async () => {
    h.answering = new Promise<void>(() => {})
    _setProbeWaitForTest(30)
    const res = await run()
    expect(res).toEqual({ code: 1, stdout: '', stderr: NONE })
    expect(h.spawned).toEqual([])
  })

  it('a file question that never answers: the run ends at the bound, with the same sentence', async () => {
    h.stalled = true
    _setProbeWaitForTest(30)
    expect(await run()).toEqual({ code: 1, stdout: '', stderr: NONE })
    expect(h.spawned).toEqual([])
  }, 3_000)

  it('a run aborted while a file question is out answers at once and starts nothing', async () => {
    h.stalled = true
    const ac = new AbortController()
    const running = run(ac.signal)
    await tick()
    ac.abort()
    expect(await running).toEqual({ code: 1, stdout: '', stderr: '\nAborted' })
    expect(h.spawned).toEqual([])
  }, 3_000)

  it('a run aborted while it waits answers at once and starts nothing', async () => {
    h.answering = new Promise<void>(() => {})
    const ac = new AbortController()
    const running = run(ac.signal)
    await tick()
    ac.abort()
    expect(await running).toEqual({ code: 1, stdout: '', stderr: '\nAborted' })
    expect(h.spawned).toEqual([])
  })
})

describe('a Claude Code kept from before, whose file is gone', () => {
  const OLD = '/opt/tools/bin/claude'
  const NEW = '/usr/bin/claude'
  /** The one kept is gone and another PATH folder holds one. */
  const moved = (): void => { Object.assign(h, { named: null, installed: null, ownPath: null, present: new Set([NEW]) }) }

  it('what the CLI check kept is looked for again: the one in another PATH folder starts', async () => {
    h.named = OLD
    h.present.add(OLD)
    await probeClaudeCli()
    moved()
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual([NEW])
    expect(claudeFoundByLastProbe()).toBeNull()
  })

  it('what the installer\'s folder held is looked for again', async () => {
    h.installed = '/home/u/.local/bin/claude'
    h.present.add(h.installed)
    await probeClaudeCli()
    moved()
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual([NEW])
    expect(installedPathOf('claude')).toBeNull()
  })

  it('what a fish login shell answered is looked for again', async () => {
    h.ownShell = '/usr/bin/fish'
    h.ownPath = '/opt/tools/bin'
    h.present.add(OLD)
    await claudeInLoginShellPathAsync(h.env, 'linux')
    moved()
    expect((await run()).code).toBe(0)
    expect(h.spawned.map((s) => s.file)).toEqual([NEW])
    expect(recentClaudeInLoginShellPath(h.env, 'linux')).toBeUndefined()
  })

  it('the sign-in read starts the one found now', async () => {
    h.named = OLD
    h.present.add(OLD)
    await probeClaudeCli()
    moved()
    expect((await claudeAuthStatusCommand({ PATH: '/usr/bin' }, 'linux')).file).toBe(NEW)
  })
})

describe('the sign-in read off Windows starts Claude Code by its full path', () => {
  it('the full path and no shell, the login shell\'s folders on its PATH', async () => {
    h.named = '/opt/tools/bin/claude'
    h.present.add(h.named)
    await probeClaudeCli()
    keepLoginShellPath('/opt/node/bin')
    const got = await claudeAuthStatusCommand({ PATH: '/usr/bin:relative' }, 'linux')
    expect(got.file).toBe('/opt/tools/bin/claude')
    expect(got.args).toEqual(['auth', 'status'])
    expect(got.options).not.toHaveProperty('shell')
    expect((got.options.env as Record<string, string>).PATH).toBe('/opt/tools/bin:/usr/bin:/opt/node/bin')
  })

  it('a run before the probe has answered waits for it', async () => {
    let answer = (): void => {}
    h.answering = new Promise<void>((r) => { answer = r })
    h.named = '/opt/tools/bin/claude'
    h.present = new Set([h.named, '/usr/bin/claude'])
    const probe = probeClaudeCli()
    let got = null as string | null
    const asked = claudeAuthStatusCommand({ PATH: '/usr/bin' }, 'linux').then((c) => { got = c.file })
    await tick()
    expect(got).toBeNull()
    answer()
    await asked
    await probe
    expect(got).toBe('/opt/tools/bin/claude')
    expect(h.asked).toBe(1)
  })

  it('with nothing known and no probe under way, it asks and names what the probe finds', async () => {
    h.named = '/opt/tools/bin/claude'
    h.present.add(h.named)
    expect((await claudeAuthStatusCommand({ PATH: '/usr/bin' }, 'linux')).file).toBe('/opt/tools/bin/claude')
  })

  it('with none found it rejects with the sentence', async () => {
    await expect(claudeAuthStatusCommand({ PATH: '/usr/bin' }, 'linux')).rejects.toThrow(NONE)
  })
})
