/**
 * 2.1.3-beta.31 (plan step L10.2): the chain from the machine
 * Add recorded as Windows to what is typed on that machine, for a config
 * made in the New Session dialog (it names no Remote OS).
 *
 * The real spawn and End handlers (ipc/pty-handlers.ts), the real
 * remote-helper module with a machines list plugged in, and the real
 * pty-manager with the Claude provider: (1) a tab on the usual SSH path (the
 * switch off until 2.1.3-beta.38; from then a shape on the NOT-YET list, a
 * post-connect command that opens a shell of its own) is sent the Windows setup,
 * never the POSIX one; (2) End of a
 * session that was left running, rebuilt from the saved config, sends the
 * Windows clean-up, never the tmux kill. The control of each: the same
 * config on a Linux machine takes the POSIX ones, as before.
 *
 * node-pty and child_process are faked (nothing is dialled), the configs
 * file and the keychain are mocked, os.platform is linux.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('os', async (importOriginal) => ({ ...(await importOriginal<typeof import('os')>()), platform: () => 'linux' }))
const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  writes: [] as string[],
  execs: [] as Array<{ bin: string; args: string[] }>,
  configs: [] as unknown[],
}))
vi.mock('node-pty', () => ({
  spawn: () => ({
    pid: 4242, process: 'ssh',
    onData: () => ({ dispose: () => {} }),
    onExit: () => ({ dispose: () => {} }),
    write: (d: string) => { h.writes.push(d) },
    resize: () => {}, kill: () => {}, on: () => {},
  }),
}))
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (bin: string, args: string[], _opts: unknown, cb?: (err: Error | null, stdout: string) => void) => {
    h.execs.push({ bin, args })
    queueMicrotask(() => cb?.(null, ''))
    return { unref: () => {} }
  },
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: () => {} },
  BrowserWindow: class {},
  nativeTheme: { shouldUseDarkColors: false, on: () => {} },
  app: { getPath: () => '/tmp', getVersion: () => '0.0.0', isPackaged: false },
}))
vi.mock('../../../src/main/watchdog/watchdog-manager', () => ({ getWatchdogManager: () => null }))
vi.mock('../../../src/main/config-manager', async (orig) => ({ ...(await orig<Record<string, unknown>>()), readConfig: (key: string) => (key === 'configs' ? h.configs : null) }))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-state', async (orig) => ({ ...(await orig<Record<string, unknown>>()), readDetachedRemotesRegistry: () => [] }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ remoteLaunchRefusal: () => null, launchRefusal: () => null, localLaunchRefusal: () => null }) }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => null }))
vi.mock('../../../src/main/canvas/canvas-session-link', async (orig) => ({ ...(await orig<Record<string, unknown>>()), noteSessionSpawnForCanvas: () => {} }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { getSshFlow, killPty } = await import('../../../src/main/pty-manager')
const { setRemoteHelperDeps } = await import('../../../src/main/remote-helper')
const { registerProvider } = await import('../../../src/main/providers')
const { ClaudeProvider } = await import('../../../src/main/providers/claude')
const { buildWindowsRemoteSessionCleanupCommand, buildRemoteTmuxKillCommand } = await import('../../../src/main/providers/claude/ssh-shim')
registerProvider(new ClaudeProvider())
const fakeWin = { webContents: { send: () => {} }, isDestroyed: () => false }
registerPtyHandlers(() => fakeWin as never)
const spawn = h.handlers.get('pty:spawn')
const endRemote = h.handlers.get('ssh:endRemote')
if (typeof spawn !== 'function' || typeof endRemote !== 'function') throw new Error('ipcMain was not captured: abort')

/** The owner's rule (6 Dec 2026): a user folder with a space, an accent and an apostrophe. */
const FOLDER = 'C:\\Users\\Zoë O\'Neil\\My Work'
/** A config made in the New Session dialog: no Remote OS. */
const SSH = { host: 'winbox.lan', port: 22, username: 'zoe', remotePath: FOLDER }
/** A post-connect command that opens a shell of its own: not through the helper yet. On the Windows machine it is cmd's; on the Linux machine of the controls, su's. */
const OPENS = 'cmd /k'
const OPENS_POSIX = 'su -'
const SHA = 'a'.repeat(64)
/** A machine whose last Check read it and whose helper is this build's: the route reads its post-connect command (2.1.3-beta.39, LEG39 PR 5). */
const record = (flavour?: 'windows') => ({
  did: 'd'.repeat(32), user: 'zoe', host: 'winbox.lan', port: 22, label: 'Box', addedAt: 1, path: '', lang: null, claudePath: null,
  helper: { path: 'helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  ...(flavour
    ? { os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\zoe', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, flavour, outerShell: 'cmd', systemRoot: 'C:\\Windows' }
    : { os: 'Linux', arch: 'x86_64', home: '/home/zoe', shell: '/bin/zsh', shellIsSh: false }),
})
let records: unknown[] = []
/** The machine is added (a machine not added starts nothing from 2.1.3-beta.38). */
const findOf = (t: { host: string; port: number; username: string }) => (records as Array<{ host: string; port: number; user: string }>).find((m) => m.host === t.host && m.port === t.port && m.user === t.username)
const plugDeps = () => setRemoteHelperDeps({
  machines: { list: () => records, findByTarget: findOf },
  runner: {},
  bundledSha256: () => SHA,
  settings: () => ({}),
  log: () => {},
  platform: 'linux',
} as never)
const SID = 'b1b2c3d4e5f6a1b2c3d4e5f6'
/** A session left running in an earlier run: this run started nothing for it. */
const LEFT = 'c1b2c3d4e5f6a1b2c3d4e5f6'

beforeEach(() => {
  h.writes = []
  h.execs = []
  h.configs = [{ id: 'cfgW', sessionType: 'ssh', sshConfig: { ...SSH, postCommand: OPENS } }]
  records = [record('windows')]
  plugDeps()
})
afterEach(() => {
  killPty(SID)
  setRemoteHelperDeps(null)
  vi.useRealTimers()
})

describe('the usual SSH path on a machine added as Windows', () => {
  // 2.1.3-beta.38 (the remote cutover, ADR-046): no switch sends a tab there.
  // The config's post-connect command opens a shell of its own, so its route
  // is the NOT-YET key `postCommandOpens` (cmd /k on the Windows machine, su - on the
  // Linux machine of the control): the usual SSH path, as the switch off made it
  // until then. 2.1.3-beta.39 (lane LEG39): a saved password was this test's NOT-YET
  // shape until PR 5 lifted it onto the session helper, and the control's login
  // shell outside the sh family (`postCommandShell`) until PR 2 did; no expected
  // value changed.
  const launch = async (): Promise<string[]> => {
    vi.useFakeTimers()
    const r = await spawn({}, SID, { cwd: '/w', configId: 'cfgW', ssh: { ...SSH, postCommand: OPENS } })
    expect(r).not.toMatchObject({ started: false })
    const flow = getSshFlow(SID)
    expect(flow, 'the usual SSH path started a flow').toBeDefined()
    h.writes = []
    flow!.launchClaude()
    vi.advanceTimersByTime(300)
    return h.writes.slice()
  }

  it('a dialog-made config is sent the Windows setup (PowerShell), with its drive path', async () => {
    const writes = await launch()
    const setup = writes.find((w) => w.includes('powershell'))
    expect(setup, 'a PowerShell setup was typed').toBeDefined()
    expect(writes.some((w) => w.includes('base64 -d'))).toBe(false)
  })

  it('the control: on a Linux machine the drive path is refused at the door, and a home folder gets the POSIX setup', async () => {
    records = [record()]
    await expect(spawn({}, SID, { cwd: '/w', configId: 'cfgW', ssh: { ...SSH } })).rejects.toThrow(/cannot hold : \(U\+003A\)/)
    h.configs = [{ id: 'cfgW', sessionType: 'ssh', sshConfig: { ...SSH, postCommand: OPENS_POSIX, remotePath: '~/My Work' } }]
    vi.useFakeTimers()
    await spawn({}, SID, { cwd: '/w', configId: 'cfgW', ssh: { ...SSH, postCommand: OPENS_POSIX, remotePath: '~/My Work' } })
    h.writes = []
    getSshFlow(SID)!.launchClaude()
    vi.advanceTimersByTime(300)
    expect(h.writes.some((w) => w.includes('powershell'))).toBe(false)
    expect(h.writes.length).toBeGreaterThan(0)
  })
})

describe('End of a session left running on a machine added as Windows', () => {
  it('rebuilt from a dialog-made config, it sends the Windows clean-up, no tmux kill', async () => {
    await expect(endRemote({}, { sessionId: LEFT, configId: 'cfgW' })).resolves.toMatchObject({ outcome: 'completed' })
    expect(h.execs).toHaveLength(1)
    const command = h.execs[0].args[h.execs[0].args.length - 1]
    expect(command).toBe(buildWindowsRemoteSessionCleanupCommand(LEFT))
    expect(command).not.toContain('kill-session')
  })

  it('the control: on a Linux machine, the tmux kill and file removal as before', async () => {
    records = [record()]
    h.configs = [{ id: 'cfgW', sessionType: 'ssh', sshConfig: { ...SSH, remotePath: '~/My Work' } }]
    await endRemote({}, { sessionId: LEFT, configId: 'cfgW' })
    expect(h.execs[0].args[h.execs[0].args.length - 1]).toBe(buildRemoteTmuxKillCommand(LEFT))
  })
})
