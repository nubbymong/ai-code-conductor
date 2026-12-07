/**
 * 2.1.3-beta.31 (plan step L10.2, planning #543; decision D11): main lays
 * the remote OS of the machine Add recorded over an SSH spawn wherever it
 * builds an SSH target: the spawn's door (its folder and user-name rules),
 * the block bound to the saved config, and the End target rebuilt from the
 * saved config for a session that was left running. A config made in the
 * New Session dialog names no Remote OS; before this lane all three read
 * only the config's own value, so such a config for a Windows machine got
 * the Linux and Mac rules: a drive path refused, the POSIX setup and the
 * POSIX clean-up.
 *
 * Driven through the real handlers on a fake ipcMain, with the real
 * remote-helper module given a machines list (setRemoteHelperDeps), the
 * configs file, the keychain and pty-manager mocked. The usual path's setup
 * and End's clean-up themselves are proved through the real pty-manager in
 * remote-os-windows-machine.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RemoteMachines } from '../../../src/main/remote-helper/machines'
import { machineSystemsOfCards } from '../../../src/shared/remote-os'
import { FakeSsh } from '../remote-helper/fake-ssh'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) }, on: vi.fn() },
  BrowserWindow: class {},
}))
const spawnPty = vi.fn()
const endSshRemoteDetailed = vi.fn()
/** The sessions running now (a partner terminal opens only beside a running session). */
const live = new Set<string>()
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty, writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(), getSshFlow: vi.fn(), endSshRemote: vi.fn(),
  endSshRemoteDetailed, probeTmuxLive: vi.fn(),
  isSessionLiveOrStarting: (id: string) => live.has(id),
  isSessionWritable: (id: string) => live.has(id),
}))
vi.mock('../../../src/main/debug-capture', () => ({ logUserInput: vi.fn(), isDebugModeEnabled: () => false }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/legacy-version-manager', () => ({ isVersionInstalled: () => true, installVersion: vi.fn() }))
vi.mock('../../../src/main/services/pty-integrity-monitor', () => ({ getPtyIntegrityMonitor: () => ({ record: vi.fn(), report: vi.fn() }) }))
vi.mock('../../../src/main/canvas/canvas-session-link', () => ({ noteSessionSpawnForCanvas: vi.fn() }))
let configsOnDisk: unknown = null
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (key: string) => (key === 'configs' ? configsOnDisk : null),
}))
vi.mock('../../../src/main/credential-store', () => ({ loadCredential: () => null }))
vi.mock('../../../src/main/session-state', () => ({ readDetachedRemotesRegistry: () => [] }))
vi.mock('../../../src/main/provider-launch-gate', () => ({ providerLaunchRefusal: () => null, providerProbeRefusal: () => null }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ remoteLaunchRefusal: () => null }) }))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
const { setRemoteHelperDeps, machineSystems } = await import('../../../src/main/remote-helper')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const endRemote = handlers.get('ssh:endRemote')!

const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
/** The owner's rule (6 Dec 2026): a Windows user with a space, an accent and an apostrophe. */
const USER = 'Zoë O\'Neil'
const FOLDER = 'C:\\Users\\Zoë O\'Neil\\My Work'
/** A config made in the New Session dialog: no Remote OS. */
const SSH = { host: 'winbox.lan', port: 22, username: USER, remotePath: FOLDER }
const sshCfg = (id: string, extra: Record<string, unknown> = {}) => ({ id, sessionType: 'ssh', sshConfig: { ...SSH, ...extra } })

/** A machine record as machines.ts keeps one: only the fields the rule reads. */
const record = (o: { user?: string; host?: string; port?: number; flavour?: 'windows' }) => ({ did: 'd'.repeat(32), user: USER, host: 'winbox.lan', port: 22, ...o })
const WINDOWS_RECORD = record({ flavour: 'windows' })
const POSIX_RECORD = record({})
let records: unknown[] = []
let listThrows = false
const plugDeps = () => setRemoteHelperDeps({
  machines: { list: () => { if (listThrows) throw new Error('the remote machines file does not read; it was left as it is'); return records } },
} as never)

beforeEach(() => {
  spawnPty.mockClear()
  endSshRemoteDetailed.mockReset()
  endSshRemoteDetailed.mockResolvedValue({ outcome: 'completed' })
  configsOnDisk = [sshCfg('cfgW')]
  records = [WINDOWS_RECORD]
  listThrows = false
  live.clear()
  plugDeps()
})
afterEach(() => { setRemoteHelperDeps(null) })

const spawned = () => (spawnPty.mock.calls[0][2] as { ssh: Record<string, unknown> }).ssh

describe('machineSystems: each added machine as the rule reads it', () => {
  it('its user@host:port, as its card names it, and whether it is Windows (its record\'s flavour)', () => {
    records = [WINDOWS_RECORD, record({ user: 'dev', host: 'rocky.lan', port: 2222 })]
    expect(machineSystems()).toEqual([{ target: `${USER}@winbox.lan:22`, windows: true }, { target: 'dev@rocky.lan:2222', windows: false }])
  })
  it('none before the deps are plugged in, and none when the records do not read', () => {
    setRemoteHelperDeps(null)
    expect(machineSystems()).toEqual([])
    plugDeps()
    listThrows = true
    expect(machineSystems()).toEqual([])
  })
})

describe('the spawn\'s door: a dialog-made config for a Windows machine gets the Windows rules', () => {
  it('a drive path under a user folder with a space, an accent and an apostrophe is taken, and the spawn reads Windows', async () => {
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })
    expect(spawnPty).toHaveBeenCalledTimes(1)
    expect(spawned().remotePath).toBe(FOLDER)
    expect(spawned().remoteOs).toBe('windows')
    expect(spawned().username).toBe(USER)
  })

  it('the control: with no machine added, the same config is refused at the door, naming the colon', async () => {
    records = []
    await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })).rejects.toThrow(/cannot hold : \(U\+003A\)/)
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a Linux or Mac machine at that target refuses it too, and so do records that do not read', async () => {
    records = [POSIX_RECORD]
    await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })).rejects.toThrow(/cannot hold : \(U\+003A\)/)
    records = [WINDOWS_RECORD]
    listThrows = true
    await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })).rejects.toThrow(/cannot hold : \(U\+003A\)/)
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a Windows machine at another port, user or host does not count', async () => {
    for (const other of [record({ flavour: 'windows', port: 2222 }), record({ flavour: 'windows', user: 'someone' }), record({ flavour: 'windows', host: 'otherbox.lan' })]) {
      records = [other]
      await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })).rejects.toThrow(/cannot hold : \(U\+003A\)/)
    }
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('a Windows machine still refuses the narrow set of folder characters, naming the one refused', async () => {
    for (const [bad, named] of [['C:\\Users\\x\\Work&x', '&'], ['C:\\Work;x', ';'], ['C:\\Work$x', '$'], ['C:\\Work%x', '%'], ['C:\\Work|x', '|']] as const) {
      configsOnDisk = [sshCfg('cfgW', { remotePath: bad })]
      await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, remotePath: bad } }), bad).rejects.toThrow(`cannot hold ${named} (U+`)
    }
    expect(spawnPty).not.toHaveBeenCalled()
  })

  it('and a user name with a character Windows forbids in one, which a Linux door takes', async () => {
    const winbind = 'CORP+jdoe'
    records = [record({ flavour: 'windows', user: winbind })]
    configsOnDisk = [sshCfg('cfgW', { username: winbind, remotePath: '~' })]
    await expect(spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, username: winbind, remotePath: '~' } })).rejects.toThrow(/username has invalid characters: it holds a character Windows forbids/)
    records = [record({ user: winbind })]
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, username: winbind, remotePath: '~' } })
    expect(spawnPty).toHaveBeenCalledTimes(1)
  })

  it('a spawn that names no config goes on with the Windows the door laid over it', async () => {
    await spawn({}, SID, { cwd: 'C:/w', ssh: SSH })
    expect(spawned().remoteOs).toBe('windows')
  })

  it('an SSH block that is not an object is left to the schema, which refuses it', async () => {
    await expect(spawn({}, SID, { cwd: 'C:/w', ssh: 'winbox.lan' })).rejects.toThrow(/Invalid parameters/)
    expect(spawnPty).not.toHaveBeenCalled()
  })
})

describe('the bind to the saved config keeps the resolved remote OS', () => {
  it('the bound block, rebuilt from a saved config that names none, reads Windows', async () => {
    // What the request said is not what the bound block takes: it is built from the saved config.
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, remoteOs: 'unix' } })
    expect(spawned().remoteOs).toBe('windows')
  })

  it('the partner terminal\'s plain shell too', async () => {
    // Its session first: a partner opens only beside a session of its config accepted in this run.
    live.add(SID)
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: SSH })
    spawnPty.mockClear()
    // As the renderer starts it (shared/multi-spawn-rule.ts partnerSshOf): its session's block, plain.
    const r = await spawn({}, `${SID}-partner`, { cwd: 'C:/w', configId: 'cfgW', shellOnly: true, ssh: { ...SSH, detachable: false } })
    expect(r).not.toMatchObject({ started: false })
    expect(spawned().remoteOs).toBe('windows')
    expect(spawned().detachable).toBe(false)
  })

  it('the one-at-a-time rule still compares the blocks as the renderer sent them: a partner opens beside a session started before its machine was added', async () => {
    records = []
    configsOnDisk = [sshCfg('cfgW', { remotePath: '~/work' })]
    const ssh = { ...SSH, remotePath: '~/work' }
    live.add(SID)
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh })
    expect('remoteOs' in spawned()).toBe(false)
    spawnPty.mockClear()
    // The machine is added (as Windows) while the session runs; then its partner is opened.
    records = [WINDOWS_RECORD]
    const r = await spawn({}, `${SID}-partner`, { cwd: 'C:/w', configId: 'cfgW', shellOnly: true, ssh: { ...ssh, detachable: false } })
    expect(r).not.toMatchObject({ started: false })
    expect(spawned().remoteOs).toBe('windows')
  })

  it('a config that says Windows keeps it with no machine added; one that says unix on a Linux machine keeps unix', async () => {
    records = []
    configsOnDisk = [sshCfg('cfgW', { remoteOs: 'windows' })]
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, remoteOs: 'windows' } })
    expect(spawned().remoteOs).toBe('windows')
    spawnPty.mockClear()
    records = [POSIX_RECORD]
    configsOnDisk = [sshCfg('cfgW', { remoteOs: 'unix', remotePath: '~/work' })]
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, remotePath: '~/work' } })
    expect(spawned().remoteOs).toBe('unix')
  })

  it('a Linux machine\'s config is spawned as before, with no remote OS at all', async () => {
    records = [POSIX_RECORD]
    configsOnDisk = [sshCfg('cfgW', { remotePath: '~/work' })]
    await spawn({}, SID, { cwd: 'C:/w', configId: 'cfgW', ssh: { ...SSH, remotePath: '~/work' } })
    expect('remoteOs' in spawned()).toBe(false)
  })
})

describe('the End target of a session left running', () => {
  const endTarget = () => endSshRemoteDetailed.mock.calls[0][1] as { remoteOs?: unknown; host: string } | undefined

  it('rebuilt from a saved config that names none, on a Windows machine, reads Windows (its clean-up is the Windows one)', async () => {
    await endRemote({}, { sessionId: SID, configId: 'cfgW' })
    expect(endTarget()).toMatchObject({ host: 'winbox.lan', remoteOs: 'windows' })
  })

  it('on a Linux machine, or with none added, the config\'s own value, as before', async () => {
    records = [POSIX_RECORD]
    await endRemote({}, { sessionId: SID, configId: 'cfgW' })
    expect(endTarget()?.remoteOs).toBeUndefined()
    endSshRemoteDetailed.mockClear()
    records = []
    configsOnDisk = [sshCfg('cfgW', { remoteOs: 'windows' })]
    await endRemote({}, { sessionId: SID, configId: 'cfgW' })
    expect(endTarget()?.remoteOs).toBe('windows')
  })
})

// Lane L10's fix round (review NIT): the New Session dialog decides Windows from the machine's
// card (shared/remote-os.ts machineSystemsOfCards), main from its record's flavour (machineSystems).
// Over the real RemoteMachines and the records it reads, both say the same of each machine,
// including a POSIX record whose system reads MINGW, which its card shows as the windows kind.
describe('the dialog reads a machine card as main reads its record', () => {
  const SHA = 'a'.repeat(64)
  const helper = (path: string) => ({ path, version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` })
  const WIN = {
    did: 'b'.repeat(32), host: 'win.lan', port: 22, user: 'dev', label: 'Win', addedAt: 1, os: 'Windows', arch: 'AMD64',
    home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, claudePath: null, path: '', lang: null,
    helper: helper('windows-x64/aicc-helper.exe'), check: { at: 1, ok: true },
    flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows',
  }
  const LINUX = {
    did: 'e'.repeat(32), host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1, os: 'Linux', arch: 'x86_64',
    home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null,
    helper: helper('linux-x64/aicc-helper'), check: { at: 1, ok: true },
  }
  /** A record of a build before 2.1.3-beta.30 for a Windows computer reached through Git Bash: POSIX. */
  const MINGW = { ...LINUX, did: 'f'.repeat(32), host: 'gitbash.lan', label: 'Git Bash', os: 'MINGW64_NT-10.0-26100', home: '/c/Users/dev', shell: '/usr/bin/bash' }

  it('Windows for the record of the Windows flavour only, on both sides', () => {
    const file = { value: { v: 1, installId: '1'.repeat(32), machines: [WIN, MINGW, LINUX] } as unknown }
    const machines = new RemoteMachines({ runner: new FakeSsh({ answer: () => ({ code: 1 }) }), store: { read: () => file.value, write: (v: unknown) => { file.value = v } }, bundled: async () => ({ ok: false, why: 'none' }), inUse: () => 0, log: () => {} })
    setRemoteHelperDeps({ machines } as never)
    const cards = machines.views(() => null)
    // The control: every record read, and the MINGW one's card is the windows kind.
    expect(cards.map((c) => [c.target, c.kind])).toEqual([['dev@win.lan:22', 'windows'], ['dev@gitbash.lan:22', 'windows'], ['dev@rocky.lan:22', 'linux']])
    expect(machineSystems()).toEqual([{ target: 'dev@win.lan:22', windows: true }, { target: 'dev@gitbash.lan:22', windows: false }, { target: 'dev@rocky.lan:22', windows: false }])
    expect(machineSystemsOfCards(cards)).toEqual(machineSystems())
  })
})
