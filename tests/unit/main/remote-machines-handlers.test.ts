// The Machines page's doors for remote machines (plan 2.1.3-beta.17, section
// A2), as machines-handlers.test.ts pins This computer's:
// exactly the five machines:remote:* channels; each answers only the app
// window's main frame (a stranger's state shows nothing, and a stranger's
// Add, Check or Remove starts no ssh); a config id, token or device id that
// breaks its pattern is refused before the machine list is asked; on
// Windows, macOS and Linux alike (2.1.3-beta.30; until then
// on Windows only) the PTY manager is plugged in with the saved settings,
// the state's switch follows them, and each action reaches the machine list;
// a run with no folder for the records says every action is not available
// and plugs in nothing; the cards read this build's helper hash.
//
// PURE: ipcMain is the shared mock; handlers are captured and called
// directly. The records file is in memory and ssh is a fake one. The one
// exception is the last block (Remove and the app's record of a machine's
// sessions): it writes a session-accounts.json in a temp folder of its own.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { dialog, ipcMain } from 'electron'
import { IPC } from '../../../src/shared/ipc-channels'
import { REMOTE_OTHER_HELPER, type RemoteActionResult, type RemoteMachinesState } from '../../../src/shared/remote-machines'
import { MACHINES_NO_ANSWER } from '../../../src/shared/machines'
import { accountKeyOf, accountsInUse } from '../../../src/shared/account-views'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { initSessionAccounts, noteSavedSessions, sessionAccountEntries, _resetSessionAccountsForTest } from '../../../src/main/session-accounts'
import { accountSettingsFindingsFor, recordAccountSettingsFindings, _resetManagedLaunchStateForTest } from '../../../src/main/managed-launch-state'
import { FakeSsh, result } from '../remote-helper/fake-ssh'

const h = vi.hoisted(() => {
  const SHA = 'a'.repeat(64)
  return {
    SHA,
    HELPER: { id: 'linux-x64' as const, path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` },
    settings: null as Record<string, unknown> | null,
    configs: [] as unknown[],
    stored: null as unknown,
    ssh: null as unknown,
    setDeps: (() => {}) as (d: unknown) => void,
  }
})

// The notice before macOS asks about the local network: who it was told of; while `hold` is set, the answer waits for it.
const notice = vi.hoisted(() => ({ hosts: [] as unknown[], hold: null as Promise<void> | null }))
vi.mock('../../../src/main/mac-permission', () => ({ beforeLocalNetwork: (host: unknown) => { notice.hosts.push(host); return notice.hold } }))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (name: string) => (name === 'settings' ? h.settings : name === 'configs' ? h.configs : null),
}))
/** Each read of machines' accounts that was asked for. */
const accountReads = vi.hoisted(() => [] as unknown[])
vi.mock('../../../src/main/remote-helper', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/remote-helper')>()
  return {
    ...actual,
    setRemoteHelperDeps: (d: unknown) => h.setDeps(d),
    readRemoteAccounts: (dids?: string[]) => { accountReads.push(dids); return actual.readRemoteAccounts(dids) },
  }
})
vi.mock('../../../src/main/remote-helper/machines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/machines')>()),
  fileStore: () => ({ read: () => h.stored, write: (v: unknown) => { h.stored = JSON.parse(JSON.stringify(v)) } }),
}))
vi.mock('../../../src/main/remote-helper/ssh-exec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/ssh-exec')>()),
  nodeSshRunner: () => h.ssh,
}))
vi.mock('../../../src/main/remote-helper/manifest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/manifest')>()),
  readBundledHostHelpers: async () => ({ ok: true, helpers: [h.HELPER] }),
}))

const { registerRemoteMachinesHandlers, logMachines, REMOTE_NOT_AVAILABLE, REMOTE_STATE_UNREAD, REMOTE_REMOVE_TIMEOUT_MS } = await import('../../../src/main/ipc/remote-machines-handlers')
const { setLogNames, forgetLogFacts, lineFacts } = await import('../../../src/main/log-facts')
const { MACHINES_NOT_APP } = await import('../../../src/main/ipc/machines-handlers')
const { RemoteMachines } = await import('../../../src/main/remote-helper/machines')
const { remoteHelperPty, setRemoteMachinesUnavailable } = await import('../../../src/main/remote-helper')
const { pingOnce } = await import('../../../src/main/host-ping')
const { addressToward } = await import('../../../src/main/remote-helper/reach-address')

type Handler = (event: unknown, ...args: unknown[]) => Promise<any>
const handlers = new Map<string, Handler>()

// The app's own window: its web contents and that web contents' main frame.
const frame = { id: 'main-frame' }
const webContents = { mainFrame: frame }
const win = { isDestroyed: () => false, webContents } as any
const appEvent = { sender: webContents, senderFrame: frame }
const strangers = [
  { sender: { mainFrame: frame }, senderFrame: frame },      // another web contents
  { sender: webContents, senderFrame: { id: 'sub-frame' } }, // a frame inside the window
  { sender: webContents, senderFrame: null },
  { sender: 'anyone' },                                      // not a web contents at all
]

const DID = '0123456789abcdef0123456789abcdef'
const TOKEN = 'c'.repeat(32)
const record = (sha256 = h.SHA) => ({
  did: DID, host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1, os: 'Linux', arch: 'x86_64',
  home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude', path: '/usr/bin:/bin', lang: null,
  helper: { version: '0.1.0', sha256, folder: `0.1.0-${sha256.slice(0, 12)}` }, check: { at: 1, ok: true },
})
const CONFIGS = [{ id: 'cfg-key', label: 'Pi', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'pi' } }]

let ssh: FakeSsh
let deps: Array<Record<string, any>>

function register(platform: NodeJS.Platform = 'win32'): void {
  registerRemoteMachinesHandlers(() => win, platform)
}
const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(appEvent, ...args)

/** Each of the machine list's own methods, watched (they still run). */
function watch() {
  const p = RemoteMachines.prototype
  return {
    views: vi.spyOn(p, 'views'), candidates: vi.spyOn(p, 'candidates'), prepare: vi.spyOn(p, 'prepare'),
    add: vi.spyOn(p, 'add'), check: vi.spyOn(p, 'check'), remove: vi.spyOn(p, 'remove'), stopAdd: vi.spyOn(p, 'stopAdd'),
  }
}

beforeEach(() => {
  handlers.clear()
  vi.mocked(ipcMain.handle).mockReset()
  vi.mocked(ipcMain.handle).mockImplementation(((channel: string, fn: Handler) => { handlers.set(channel, fn) }) as any)
  h.settings = {}
  h.configs = CONFIGS
  h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record()] }
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  h.ssh = ssh
  deps = []
  h.setDeps = (d) => { deps.push(d as Record<string, any>) }
})
afterEach(() => vi.restoreAllMocks())

describe('registerRemoteMachinesHandlers', () => {
  it('registers exactly the nineteen machines:remote:* channels and the upgrade migration\'s two (2.1.3-beta.39: a container\'s entry saved; 2.1.3-beta.34 lane MB: a machine\'s memory; 2.1.3-beta.32: Rename and Connect, and step L5.5\'s Browse for a key file; 2.1.3-beta.19 section 1.2: the kept sessions, End of one, End of a tab\'s own; 2.1.3-beta.20 section 3: the accounts and a sign-out; 2.1.3-beta.26: a sign-in answer; and a restart of a CLI on its machine; 2.1.3-beta.45: Stop while an Add runs)', () => {
    register()
    expect([...handlers.keys()].sort()).toEqual([
      IPC.MACHINES_REMOTE_STATE, IPC.MACHINES_REMOTE_PREPARE, IPC.MACHINES_REMOTE_ADD, IPC.MACHINES_REMOTE_CHECK, IPC.MACHINES_REMOTE_REMOVE,
      IPC.MACHINES_REMOTE_SESSIONS, IPC.MACHINES_REMOTE_END_SESSION, IPC.MACHINES_REMOTE_END_TAB,
      IPC.MACHINES_REMOTE_ACCOUNTS, IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT,
      IPC.REMOTE_SIGN_IN_ANSWER, IPC.MACHINES_REMOTE_RESTART_PROGRAM,
      // 2.1.3-beta.32: Rename.
      IPC.MACHINES_REMOTE_RENAME, IPC.MACHINES_REMOTE_CONNECT,
      // 2.1.3-beta.32 step L5.5: Browse for the Add panel's key file.
      IPC.MACHINES_REMOTE_PICK_KEY_FILE,
      // 2.1.3-beta.34 (lane MB): a machine's memory for the Memory page.
      IPC.MACHINES_REMOTE_MEMORY,
      // 2.1.3-beta.45: Stop, while an Add runs.
      IPC.MACHINES_REMOTE_ADD_STOP,
      // 2.1.3-beta.39 (containers under machines): save one container's entry.
      IPC.MACHINES_REMOTE_SAVE_CONTAINER,
      // 2.1.3-beta.38 (the upgrade migration): its two doors, registered with the machines list they need.
      IPC.UPGRADE_MOVE_PLAN, IPC.UPGRADE_MOVE_ANSWER,
    ].sort())
    expect([...handlers.keys()].filter((c) => !c.startsWith('upgrade:move:')).every((c) => c.startsWith('machines:remote:'))).toBe(true)
  })
})

describe('the machines the app log names (#849)', () => {
  it('are read again once the list is there, though a line was written before it', () => {
    const fields = (): string => lineFacts('[remote-helper] dev@rocky.lan:22 answered', { clean: (t) => t }).fields
    // As at the app's start: the log is handed the list, and writes a line while the list is empty.
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [] }
    register()
    setLogNames({ machines: logMachines, accounts: () => [] })
    expect(fields()).toBe('')
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record()] }
    register()
    expect(fields()).toBe('machine=Rocky')
    forgetLogFacts()
  })
})

describe('the notice before macOS asks about the local network', () => {
  beforeEach(() => { notice.hosts.length = 0; notice.hold = null })

  it('at Connect, Add\'s prepare and a Check the user pressed, told of the machine reached; never for a reading', async () => {
    register()
    await call(IPC.MACHINES_REMOTE_STATE)
    expect(notice.hosts).toEqual([])
    await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key')
    await call(IPC.MACHINES_REMOTE_CONNECT, { host: 'build.lan', user: 'dev', port: 22, signIn: 'key' })
    await call(IPC.MACHINES_REMOTE_CHECK, DID)
    expect(notice.hosts).toEqual(['pi.lan', 'build.lan', 'rocky.lan'])
  })

  it('each waits for it before it reaches the machine', async () => {
    register()
    const w = watch()
    let release: () => void = () => {}
    notice.hold = new Promise<void>((r) => { release = r })
    const all = [call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key'), call(IPC.MACHINES_REMOTE_CHECK, DID)]
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(w.prepare).not.toHaveBeenCalled()
    expect(w.check).not.toHaveBeenCalled()
    release()
    await Promise.all(all)
    expect(w.prepare).toHaveBeenCalledTimes(1)
    expect(w.check).toHaveBeenCalledTimes(1)
  })
})

describe('who may ask', () => {
  it('the state, asked by anything but the app window\'s main frame, is not available and shows no machine or candidate', async () => {
    register()
    const w = watch()
    for (const stranger of strangers) {
      const s = (await handlers.get(IPC.MACHINES_REMOTE_STATE)!(stranger)) as RemoteMachinesState
      expect(s.available).toBe(false)
      expect(s.machines).toEqual([])
      expect(s.candidates).toEqual([])
      expect(s.addMachines).toBeUndefined()
      expect(s.bundledCode).toBe('remote-not-available')
    }
    expect(w.views).not.toHaveBeenCalled()
    expect(w.candidates).not.toHaveBeenCalled()
    // The app's own window is shown both.
    const own = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(own.available).toBe(true)
    expect(own.machines.map((m) => m.did)).toEqual([DID])
    expect(own.candidates.map((c) => c.configId)).toEqual(['cfg-key'])
    // 2.1.3-beta.32 (plan D40): the Add list by machine, from the same saved configs.
    expect(own.addMachines).toEqual([{ target: 'pi@pi.lan:22', host: 'pi.lan', user: 'pi', port: 22, configs: [{ configId: 'cfg-key', label: 'Pi' }] }])
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5, fix round): the Add list is built from the sign-in's reading of the ssh's version, which only an ssh the app
  // runs for a machine updates. Where that version is what stops a password config, the state reads the ssh again first.
  it('the state reads the local ssh again before it builds the Add list where its version is what stops a password sign-in, and not otherwise', async () => {
    register()
    const noted: Array<[number, number] | null> = []
    let tooOld = true
    ssh.signIn = { problem: () => null, sshTooOld: () => tooOld, noteVersion: (v: [number, number] | null) => { noted.push(v) }, lease: async () => null, retry: () => {}, close: async () => {} }
    ssh.version = async () => [9, 5]
    await call(IPC.MACHINES_REMOTE_STATE)
    expect(noted).toEqual([[9, 5]])
    tooOld = false
    await call(IPC.MACHINES_REMOTE_STATE)
    expect(noted).toEqual([[9, 5]])
  })

  it('prepare, add, check and remove, asked by anything else, answer that only the app window can ask, and start no ssh', async () => {
    register()
    const w = watch()
    for (const stranger of strangers) {
      expect(await handlers.get(IPC.MACHINES_REMOTE_PREPARE)!(stranger, 'cfg-key')).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
      expect(await handlers.get(IPC.MACHINES_REMOTE_ADD)!(stranger, TOKEN)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
      expect(await handlers.get(IPC.MACHINES_REMOTE_ADD_STOP)!(stranger, TOKEN)).toBe(false)
      expect(await handlers.get(IPC.MACHINES_REMOTE_CHECK)!(stranger, DID)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
      expect(await handlers.get(IPC.MACHINES_REMOTE_REMOVE)!(stranger, DID)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    }
    expect(w.prepare).not.toHaveBeenCalled()
    expect(w.add).not.toHaveBeenCalled()
    expect(w.stopAdd).not.toHaveBeenCalled()
    expect(w.check).not.toHaveBeenCalled()
    expect(w.remove).not.toHaveBeenCalled()
    expect(ssh.calls).toHaveLength(0)
  })

  it('refuses every action while there is no window', async () => {
    registerRemoteMachinesHandlers(() => null, 'win32')
    const w = watch()
    expect(await call(IPC.MACHINES_REMOTE_CHECK, DID)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(await call(IPC.MACHINES_REMOTE_REMOVE, DID)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    expect(((await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState).machines).toEqual([])
    expect(w.check).not.toHaveBeenCalled()
    expect(w.remove).not.toHaveBeenCalled()
    expect(ssh.calls).toHaveLength(0)
  })
})

describe('what each door takes', () => {
  it('a config id, token or device id that breaks its pattern is refused before the machine list is asked', async () => {
    register()
    const w = watch()
    for (const id of [undefined, null, 42, {}, '', 'a b', '../x', 'cfg;rm', 'cfg\n', 'x'.repeat(129)]) {
      expect(await call(IPC.MACHINES_REMOTE_PREPARE, id), `prepare ${JSON.stringify(id)}`).toEqual({ ok: false, message: 'That is not a saved config this computer has.', messageCode: 'config-not-found' })
    }
    for (const token of [undefined, 7, '', 'c'.repeat(31), 'c'.repeat(33), 'C'.repeat(32), 'g'.repeat(32), `${'c'.repeat(31)}\n`]) {
      expect(await call(IPC.MACHINES_REMOTE_ADD, token), `add ${JSON.stringify(token)}`).toEqual({ ok: false, message: 'Nothing was sent: the question was not answered.', messageCode: 'refused' })
      expect(await call(IPC.MACHINES_REMOTE_ADD_STOP, token), `add-stop ${JSON.stringify(token)}`).toBe(false)
    }
    for (const did of [undefined, 7, '', 'ABC', DID.toUpperCase(), `${DID}0`, DID.slice(1), '../x', `${DID.slice(1)}\n`]) {
      expect(await call(IPC.MACHINES_REMOTE_CHECK, did), `check ${JSON.stringify(did)}`).toEqual({ ok: false, message: 'That machine is not on this computer\'s list.', messageCode: 'machine-not-listed' })
      expect(await call(IPC.MACHINES_REMOTE_REMOVE, did), `remove ${JSON.stringify(did)}`).toEqual({ ok: false, message: 'That machine is not on this computer\'s list.', messageCode: 'machine-not-listed' })
    }
    expect(w.prepare).not.toHaveBeenCalled()
    expect(w.add).not.toHaveBeenCalled()
    expect(w.stopAdd).not.toHaveBeenCalled()
    expect(w.check).not.toHaveBeenCalled()
    expect(w.remove).not.toHaveBeenCalled()
    expect(ssh.calls).toHaveLength(0)
  })

  it('well-formed values reach the machine list', async () => {
    register()
    const w = watch()
    expect((await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key')).ok).toBe(true)
    await call(IPC.MACHINES_REMOTE_ADD, TOKEN)
    expect(await call(IPC.MACHINES_REMOTE_ADD_STOP, TOKEN)).toBe(false)
    await call(IPC.MACHINES_REMOTE_CHECK, DID)
    expect(w.stopAdd).toHaveBeenCalledWith(TOKEN)
    expect(w.prepare).toHaveBeenCalledWith(CONFIGS, 'cfg-key')
    expect(w.add).toHaveBeenCalledWith(TOKEN)
    expect(w.check).toHaveBeenCalledWith(DID)
  })
})

// 2.1.3-beta.30 (plan step L2.2): until then on Windows only;
// an app on macOS or Linux got `available: false` and every action refused.
describe('every system', () => {
  it('on Windows, macOS and Linux alike the PTY manager is plugged in once with the app\'s system, the state lists the machines, and each action reaches the machine list', async () => {
    const w = watch()
    for (const p of ['win32', 'darwin', 'linux'] as const) {
      deps = []
      handlers.clear()
      register(p)
      expect(deps, p).toHaveLength(1)
      expect(deps[0].platform, p).toBe(p)
      expect(deps[0].runner, p).toBe(ssh)
      expect(deps[0].machines, p).toBeInstanceOf(RemoteMachines)
      // 2.1.3-beta.42 (REACH41 PR 6, review round 2): the app's own wiring hands the owner of the tries its one ping and its address reader. Nothing
      // else proves it (the owner's tests pass their own fakes), and without them the released app has no Ping only and no Address changed.
      expect(deps[0].reachPing, p).toBe(pingOnce)
      expect(deps[0].reachAddress, p).toBe(addressToward)
      const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
      expect(s, p).toMatchObject({ available: true })
      expect(s, p).not.toHaveProperty('switchOn')
      expect(s.machines.map((m) => m.did), p).toEqual([DID])
      expect(s.candidates.map((c) => c.configId), p).toEqual(['cfg-key'])
      expect((await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key')).ok, p).toBe(true)
      await call(IPC.MACHINES_REMOTE_CHECK, DID)
    }
    expect(w.prepare.mock.calls).toEqual([[CONFIGS, 'cfg-key'], [CONFIGS, 'cfg-key'], [CONFIGS, 'cfg-key']])
    expect(w.check.mock.calls).toEqual([[DID], [DID], [DID]])
  })

  // 2.1.3-beta.32 (plan D38, A8, A9): Connect and Rename.
  it('Connect and Rename, asked by anything else, answer that only the app window can ask, and start no ssh; from the app window Connect takes its four fields to the list', async () => {
    register()
    const connect = vi.spyOn(RemoteMachines.prototype, 'connect')
    const rename = vi.spyOn(RemoteMachines.prototype, 'rename')
    for (const stranger of strangers) {
      expect(await handlers.get(IPC.MACHINES_REMOTE_CONNECT)!(stranger, { host: 'build.lan', user: 'dev', port: 22, signIn: 'key' })).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
      expect(await handlers.get(IPC.MACHINES_REMOTE_RENAME)!(stranger, DID, 'x')).toMatchObject({ ok: false, message: MACHINES_NOT_APP })
    }
    expect(connect).not.toHaveBeenCalled()
    expect(rename).not.toHaveBeenCalled()
    expect(ssh.calls).toHaveLength(0)
    // A request the list refuses before contact starts no ssh either.
    expect(await call(IPC.MACHINES_REMOTE_CONNECT, { host: 'build lan', user: 'dev', port: 22, signIn: 'key' })).toMatchObject({ ok: false, messageCode: 'target-refused' })
    expect(connect).toHaveBeenCalledTimes(1)
    expect(ssh.calls).toHaveLength(0)
  })

  // 2.1.3-beta.32 step L5.5: Connect gets the saved configs,
  // read here, for Fill from config's saved password (machines.ts
  // configKeepsPassword); the request goes on as it came.
  it('Connect from the app window takes the request and the saved configs to the list', async () => {
    register()
    const connect = vi.spyOn(RemoteMachines.prototype, 'connect').mockResolvedValue({ ok: false, message: 'x' })
    const req = { host: 'pi.lan', user: 'pi', port: 22, signIn: 'password', fromConfig: 'cfg-key' }
    await call(IPC.MACHINES_REMOTE_CONNECT, req)
    expect(connect.mock.calls).toEqual([[req, CONFIGS]])
  })

  // 2.1.3-beta.32 step L5.5: Browse for the Add panel's key
  // file. The system's picker over the app window, from the app window only;
  // the answer is the path or null, and the file is never opened here.
  it('Browse for a key file: the system picker over the app window, from the app window only; the path picked, or null', async () => {
    register()
    const pick = handlers.get(IPC.MACHINES_REMOTE_PICK_KEY_FILE)!
    const KEY = `C:\\Users\\Zo${String.fromCodePoint(0xeb)} O'Brien\\.ssh\\id ed25519`
    const open = vi.mocked(dialog.showOpenDialog)
    open.mockReset()
    for (const stranger of strangers) expect(await pick(stranger)).toBeNull()
    expect(open).not.toHaveBeenCalled()
    open.mockResolvedValue({ canceled: false, filePaths: [KEY] } as never)
    expect(await pick(appEvent)).toBe(KEY)
    expect(open).toHaveBeenCalledTimes(1)
    const [over, options] = open.mock.calls[0] as unknown as [unknown, { properties: string[]; defaultPath: string; title: string }]
    expect(over).toBe(win)
    expect(options.properties).toEqual(['openFile', 'showHiddenFiles', 'dontAddToRecent'])
    expect(options.defaultPath.endsWith('.ssh')).toBe(true)
    expect(options.title).toBe('Key file')
    open.mockResolvedValue({ canceled: true, filePaths: [] } as never)
    expect(await pick(appEvent)).toBeNull()
    open.mockResolvedValue({ canceled: false, filePaths: [] } as never)
    expect(await pick(appEvent)).toBeNull()
    open.mockRejectedValue(new Error('no picker'))
    expect(await pick(appEvent)).toBeNull()
    expect(ssh.calls).toHaveLength(0)
  })

  it('a run with no folder for the records (a data root that is not a full path): every action says it is not available, the state shows nothing, and the PTY manager is not plugged in', async () => {
    vi.stubEnv('CCC_E2E_DATA_DIR', 'not-a-full-path')
    try {
      register('linux')
      const w = watch()
      expect(await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key')).toEqual({ ok: false, message: REMOTE_NOT_AVAILABLE, messageCode: 'remote-not-available' })
      expect(await call(IPC.MACHINES_REMOTE_ADD, TOKEN)).toEqual({ ok: false, message: REMOTE_NOT_AVAILABLE, messageCode: 'remote-not-available' })
      expect(await call(IPC.MACHINES_REMOTE_CHECK, DID)).toEqual({ ok: false, message: REMOTE_NOT_AVAILABLE, messageCode: 'remote-not-available' })
      expect(await call(IPC.MACHINES_REMOTE_REMOVE, DID)).toEqual({ ok: false, message: REMOTE_NOT_AVAILABLE, messageCode: 'remote-not-available' })
      const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
      expect(s).toMatchObject({ available: false, machines: [], candidates: [], bundled: { ok: false, why: REMOTE_NOT_AVAILABLE }, bundledCode: 'remote-not-available' })
      expect(deps).toEqual([])
      expect(Object.values(w).every((s) => s.mock.calls.length === 0)).toBe(true)
      expect(ssh.calls).toHaveLength(0)
      // 2.1.3-beta.38 fix round (the remote cutover): an SSH tab of such a run
      // starts nothing and says why on its tab (Launch not made), never the
      // old path's null with no deps.
      const tabSends: Array<[string, unknown]> = []
      const tabWin = { isDestroyed: () => false, webContents: { send: (ch: string, d: unknown) => { tabSends.push([ch, d]) } } } as never
      expect(remoteHelperPty(tabWin, 'rm-unavailable', { ssh: { host: 'pi.lan', port: 22, username: 'pi', remotePath: '~' } } as never, 80, 24)).not.toBeNull()
      expect(tabSends.find(([ch]) => ch === 'pty:usualPathNote:rm-unavailable')?.[1]).toMatch(/^launch: This tab cannot start through the session helper now: .*this run of the app has no folder to keep the list of other machines in\.$/)
      expect(ssh.calls).toHaveLength(0)
    } finally {
      vi.unstubAllEnvs()
      setRemoteMachinesUnavailable(null)
    }
    // Its words name no system: the app on any of them may be such a run.
    expect(REMOTE_NOT_AVAILABLE).not.toMatch(/Windows|macOS|Linux/)
  })

  it('on Windows the PTY manager is plugged in once; its settings() reads the saved settings at each spawn, and the state names no switch', async () => {
    register('win32')
    expect(deps).toHaveLength(1)
    const d = deps[0]
    expect(d.platform).toBe('win32')
    expect(d.runner).toBe(ssh)
    expect(d.machines).toBeInstanceOf(RemoteMachines)
    expect(typeof d.systemPrefersDark).toBe('function')
    // What a tab through the helper is sent is counted, and fed to its
    // Watchdog, by the one output pipeline (session-output.ts), as every other
    // tab's output is (beta.33 lane S1): the deps carry no count or feed of
    // their own, only the Watchdog's arm.
    expect(d).not.toHaveProperty('onOutput')
    expect(typeof d.watchdog?.arm).toBe('function')
    expect(d.watchdog).not.toHaveProperty('feed')
    // 2.1.3-beta.38 (the remote cutover): the state carries no switch.
    h.settings = { theme: 'light' }
    expect(d.settings()).toEqual({ theme: 'light' })
    h.settings = {}
    expect(d.settings()).toEqual({})
    expect(await call(IPC.MACHINES_REMOTE_STATE)).not.toHaveProperty('switchOn')
  })
})

// 2.1.3-beta.39 (containers under machines): the machines answer carries each
// machine's container entries, and one door saves an entry from the app window.
describe('containers under machines (2.1.3-beta.39)', () => {
  const ENTRY = { name: 'web', engine: 'docker', sudo: true, mode: 'start', shell: 'sh', image: 'registry.example/team/web:2', addedAt: 9 }
  const SAVE = { did: DID, name: 'maps-dev', engine: 'podman', mode: 'join', sudo: false, shell: 'bash' }
  const withEntries = (): void => { h.stored = { v: 1, installId: 'f'.repeat(32), machines: [{ ...record(), containers: [ENTRY, { name: 'ccc-test', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 10 }] }] } }

  it('the answer holds each machine\'s entries: name, engine, sudo, mode, shell and the image; never a time, an id or a secret', async () => {
    withEntries()
    register()
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines[0].containers).toEqual([
      { name: 'web', engine: 'docker', sudo: true, mode: 'start', shell: 'sh', image: 'registry.example/team/web:2' },
      { name: 'ccc-test', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' },
    ])
    for (const e of s.machines[0].containers!) expect(Object.keys(e).every((k) => ['name', 'engine', 'sudo', 'mode', 'shell', 'image'].includes(k))).toBe(true)
    expect(JSON.stringify(s.machines[0].containers)).not.toMatch(/addedAt|password|"id"/i)
  })

  it('a machine with no entries has no containers field', async () => {
    register()
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines[0]).not.toHaveProperty('containers')
  })

  it('an entry that does not read in the file is not in the answer', async () => {
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [{ ...record(), containers: [ENTRY, { ...ENTRY, name: 'bad;name' }, { ...ENTRY, name: 'with-id', id: 'f'.repeat(64) }] }] }
    register()
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines[0].containers!.map((e) => e.name)).toEqual(['web'])
  })

  it('Save refuses anything but the app window, writes nothing and starts no ssh', async () => {
    register()
    const before = JSON.stringify(h.stored)
    const save = vi.spyOn(RemoteMachines.prototype, 'saveContainer')
    for (const stranger of strangers) {
      expect(await handlers.get(IPC.MACHINES_REMOTE_SAVE_CONTAINER)!(stranger, SAVE)).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    }
    expect(save).not.toHaveBeenCalled()
    expect(JSON.stringify(h.stored)).toBe(before)
    expect(ssh.calls).toHaveLength(0)
  })

  it('Save refuses every request outside its schema before the machine list is asked', async () => {
    register()
    const save = vi.spyOn(RemoteMachines.prototype, 'saveContainer')
    const before = JSON.stringify(h.stored)
    const bad: unknown[] = [
      undefined, null, 3, 'maps-dev', [], [SAVE],
      { ...SAVE, sudoPassword: 'hunter2' }, { ...SAVE, id: 'f'.repeat(64) }, { ...SAVE, dir: '/srv' }, { ...SAVE, addedAt: 1 }, { ...SAVE, image: 'img:1' },
      { ...SAVE, did: 'abc' }, { ...SAVE, did: undefined }, { ...SAVE, name: 'a b' }, { ...SAVE, name: undefined }, { ...SAVE, engine: 'lxc' },
      { ...SAVE, mode: 'exec' }, { ...SAVE, sudo: 'yes' }, { ...SAVE, shell: 'zsh' },
    ]
    for (const b of bad) expect(await call(IPC.MACHINES_REMOTE_SAVE_CONTAINER, b), JSON.stringify(b)).toMatchObject({ ok: false, messageCode: 'refused' })
    expect(save).not.toHaveBeenCalled()
    expect(JSON.stringify(h.stored)).toBe(before)
    expect(ssh.calls).toHaveLength(0)
  })

  it('a request of its schema reaches the machine list, writes the entry, shows in the answer, and starts no ssh', async () => {
    register()
    const save = vi.spyOn(RemoteMachines.prototype, 'saveContainer')
    const r = await call(IPC.MACHINES_REMOTE_SAVE_CONTAINER, SAVE)
    expect(r.ok).toBe(true)
    expect(save).toHaveBeenCalledWith(SAVE)
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s.machines[0].containers).toEqual([{ name: 'maps-dev', engine: 'podman', sudo: false, mode: 'join', shell: 'bash' }])
    expect(((h.stored as any).machines[0].containers[0]).addedAt).toEqual(expect.any(Number))
    expect(ssh.calls).toHaveLength(0)
  })

  it('a machine that is not on the list: refused with its code', async () => {
    register()
    expect(await call(IPC.MACHINES_REMOTE_SAVE_CONTAINER, { ...SAVE, did: '2'.repeat(32) })).toMatchObject({ ok: false, messageCode: 'machine-not-listed' })
  })

  it('a records file that does not read: refused, and the file is not written', async () => {
    const kept = { installId: 'not an install id', machines: 'not a list' }
    h.stored = kept
    register()
    expect((await call(IPC.MACHINES_REMOTE_SAVE_CONTAINER, SAVE)).ok).toBe(false)
    expect(h.stored).toBe(kept)
  })
})

describe('the cards', () => {
  it('read this build\'s helper hash: a machine holding another reads not checked, with the line that Check updates it', async () => {
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record('b'.repeat(64))] }
    register()
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    // 2.1.3-beta.32 (plan D57): Needs Check's code, never the 232-character sentence drawn.
    expect(s.machines[0]).toMatchObject({ did: DID, checked: false, lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER }, lastCheckCode: 'other-helper' })
    expect(s.machines[0].lastCheckData).toBeUndefined()
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [record()] }
    expect(((await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState).machines[0]).toMatchObject({ checked: true })
  })

  it('a records file that does not read: the section stays and says so, Add is off, and the file is not written', async () => {
    const kept = { installId: 'not an install id', machines: 'not a list' }
    h.stored = kept
    register()
    const s = (await call(IPC.MACHINES_REMOTE_STATE)) as RemoteMachinesState
    expect(s).toEqual({ available: true, bundled: { ok: false, why: REMOTE_STATE_UNREAD }, bundledCode: 'remote-state-unread', machines: [], candidates: [] })
    expect(h.stored).toBe(kept)
    // Each action refuses, and none writes the file or starts an ssh.
    expect((await call(IPC.MACHINES_REMOTE_PREPARE, 'cfg-key')).ok).toBe(false)
    expect((await call(IPC.MACHINES_REMOTE_CHECK, DID)).ok).toBe(false)
    expect((await call(IPC.MACHINES_REMOTE_REMOVE, DID)).ok).toBe(false)
    expect(h.stored).toBe(kept)
    expect(ssh.calls).toHaveLength(0)
  })
})

// 2.1.3-beta.20 section 3 (Sign in on this machine): the accounts list and a
// sign-out answer only the app window, take a device id and a profile id of
// their shapes and a confirmation that is a boolean, and start no ssh
// otherwise; Remove's options pass only `forget: true`.
describe('the accounts doors (2.1.3-beta.20 section 3)', () => {
  it('asked by anything but the app window: no accounts, no sign-out, no ssh', async () => {
    register()
    for (const stranger of strangers) {
      expect(await handlers.get(IPC.MACHINES_REMOTE_ACCOUNTS)!(stranger)).toEqual({ machines: [] })
      expect(await handlers.get(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT)!(stranger, { did: DID, profileId: 'profile-a' })).toEqual({ ok: false, message: MACHINES_NOT_APP, messageCode: 'refused' })
    }
    expect(ssh.calls).toHaveLength(0)
  })

  it('a sign-out with a device id, profile id or confirmation of another shape is refused before anything is asked', async () => {
    register()
    for (const req of [undefined, null, 7, 'x', {}, { did: 'ABC', profileId: 'profile-a' }, { did: DID }, { did: DID, profileId: '../x' }, { did: DID, profileId: 'Profile' }, { did: DID, profileId: 'p'.repeat(129) }]) {
      expect((await call(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, req)).ok, JSON.stringify(req)).toBe(false)
    }
    expect(await call(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, { did: DID, profileId: 'profile-a', confirmMachineOwn: 'yes' })).toEqual({ ok: false, message: 'That sign-out was not asked for as the app asks it.', messageCode: 'refused' })
    expect(ssh.calls).toHaveLength(0)
  })

  it('Remove takes `forget` only as true: then the machine is forgotten without reaching it', async () => {
    register()
    const w = watch()
    await call(IPC.MACHINES_REMOTE_REMOVE, DID, { forget: 'yes' })
    expect(w.remove).toHaveBeenLastCalledWith(DID, {})
    expect(ssh.calls.length).toBeGreaterThan(0)
    const before = ssh.calls.length
    const r = await call(IPC.MACHINES_REMOTE_REMOVE, DID, { forget: true })
    expect(w.remove).toHaveBeenLastCalledWith(DID, { forget: true })
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/forgot Rocky .*its folder in ~\/\.aicc there stays/)
    expect(ssh.calls.length).toBe(before)
    expect((h.stored as { machines: unknown[] }).machines).toEqual([])
  })
})

// 2.1.3-beta.20 fix round (NIT-10): Remove and Sign out wait as long as their
// execs may run, so their answer never says "no answer" while they still run.
describe('the accounts doors wait for their execs (NIT-10)', () => {
  it('Remove waits past its list, its sign-outs and its removal; Sign out past its list, reads and two sign-outs', async () => {
    const handlersModule = await import('../../../src/main/ipc/remote-machines-handlers')
    const { EXEC_TIMEOUT_MS } = await import('../../../src/main/remote-helper/ssh-exec')
    const { REMOVE_SIGN_OUT_EXEC_MS, SIGN_OUT_EXEC_MS } = await import('../../../src/main/remote-helper/host-accounts')
    expect(handlersModule.REMOTE_REMOVE_TIMEOUT_MS).toBeGreaterThan(2 * EXEC_TIMEOUT_MS + REMOVE_SIGN_OUT_EXEC_MS)
    expect(handlersModule.REMOTE_SIGN_OUT_TIMEOUT_MS).toBeGreaterThan(3 * EXEC_TIMEOUT_MS + 2 * SIGN_OUT_EXEC_MS)
    expect(REMOVE_SIGN_OUT_EXEC_MS).toBeGreaterThan(handlersModule.REMOTE_ACTION_TIMEOUT_MS)
  })
})

// Round 2 (R1): Adopt answers only the app window, and takes a device id and
// 1 to 64 profile ids of this computer's shape, nothing else, before
// anything is asked.
describe('the Adopt door (round 2, R1)', () => {
  it('asked by anything but the app window, or with values of another shape, adopts nothing and starts no ssh', async () => {
    register()
    for (const stranger of strangers) {
      expect(await handlers.get(IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT)!(stranger, { did: DID, profileIds: ['profile-a'] })).toEqual({ ok: false, message: MACHINES_NOT_APP, adopted: [] })
    }
    for (const req of [undefined, null, 'x', {}, { did: 'ABC', profileIds: ['profile-a'] }, { did: DID }, { did: DID, profileIds: [] }, { did: DID, profileIds: 'profile-a' }, { did: DID, profileIds: ['../x'] }, { did: DID, profileIds: ['profile-a', 7] }, { did: DID, profileIds: Array.from({ length: 65 }, (_, i) => `profile-${i}`) }]) {
      const r = await call(IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT, req)
      expect(r.ok, JSON.stringify(req)).toBe(false)
      expect(r.adopted).toEqual([])
    }
    expect(ssh.calls).toHaveLength(0)
  })
})

// 2.1.3-beta.34 (lane MB): a machine's memory for the Memory page, through
// its helper's memory mode (machine-memory.test.ts holds the mode's line).
describe('the memory door (lane MB)', () => {
  const LINE = '{"v":1,"sep":"/","global":null,"projects":[{"key":"-home-dev-app","path":"~/app","gone":false,"notes":2,"in_index":1,"note_bytes":30}],"truncated":false}'
  it('asked by anything but the app window, or with a device id of another shape, reads nothing and starts no ssh', async () => {
    register()
    const read = vi.spyOn(RemoteMachines.prototype, 'readMemory')
    for (const stranger of strangers) expect(await handlers.get(IPC.MACHINES_REMOTE_MEMORY)!(stranger, DID)).toEqual({ ok: false, why: 'not-read' })
    for (const did of [undefined, null, 42, 'ABC', DID.toUpperCase(), `${DID}0`]) expect(await call(IPC.MACHINES_REMOTE_MEMORY, did)).toEqual({ ok: false, why: 'not-read' })
    expect(read).not.toHaveBeenCalled()
    expect(ssh.calls).toHaveLength(0)
  })

  it('a machine whose Check passed is read through its helper; one whose Check did not is Not connected, with no ssh', async () => {
    ssh = new FakeSsh({ answer: (c) => (c.script === 'memory' ? { stdout: `AICC-HASH ${c.values[0]} ok ${h.SHA}\n${LINE}\n` } : { code: 1 }) })
    h.ssh = ssh
    register()
    const r = await call(IPC.MACHINES_REMOTE_MEMORY, DID)
    expect(r.ok).toBe(true)
    expect(r.read.projects[0]).toMatchObject({ key: '-home-dev-app', path: '~/app', notes: 2, inIndex: 1 })
    expect(ssh.scripts()).toEqual(['memory'])
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [{ ...record(), check: { at: 2, ok: false } }] }
    handlers.clear()
    register()
    expect(await call(IPC.MACHINES_REMOTE_MEMORY, DID)).toEqual({ ok: false, why: 'not-connected' })
    expect(ssh.scripts()).toEqual(['memory'])
  })

  it('a read that throws is Not read', async () => {
    register()
    vi.spyOn(RemoteMachines.prototype, 'readMemory').mockRejectedValueOnce(new Error('x'))
    expect(await call(IPC.MACHINES_REMOTE_MEMORY, DID)).toEqual({ ok: false, why: 'not-read' })
  })
})

// 2.1.3-beta.31, lane L1 (the independent recheck's finding 1):
// a machine off the list takes the app's record of its sessions with it, so a
// session left running there stops counting its account as In use. The left-
// running list is read against the record and never asks whether the machine
// is still listed, so only the record's own forgetting stops that count.
describe('Remove forgets the record of the machine\'s sessions (lane L1)', () => {
  const [, OTHER] = PROVIDER_IDS
  const ACCOUNT = 'acct-0123456789abcdef'
  let recordDir = ''

  beforeEach(() => {
    recordDir = mkdtempSync(join(tmpdir(), 'remote-remove-record-'))
    initSessionAccounts({ file: () => join(recordDir, 'session-accounts.json'), primaryProfileId: () => 'profile-primary1', profileProviderId: () => PROVIDER_IDS[0] })
    // A session on the machine through the helper: its tab saved, then closed
    // with the session left running (the save's left-running list names it).
    noteSavedSessions({ sessions: [{ id: 't1', label: 'Build', sessionType: 'ssh', remoteVia: 'helper', remoteDid: DID, provider: OTHER, providerAccountId: ACCOUNT }], activeSessionId: null, savedAt: 1 })
    noteSavedSessions({ sessions: [], activeSessionId: null, savedAt: 2, detachedRemotes: [{ sessionId: 't1', mux: 'helper', did: DID, label: 'Build' }] })
  })
  afterEach(() => {
    _resetSessionAccountsForTest()
    _resetManagedLaunchStateForTest()
    rmSync(recordDir, { recursive: true, force: true })
  })

  /** The accounts in use, from what the page reads: the left-running list and the record. */
  const inUse = (): string[] => [...accountsInUse({ leftRunning: [{ sessionId: 't1', label: 'Build', did: DID }], record: sessionAccountEntries() })]

  /** A machine that answers a Remove's list and removal as a Linux host does. */
  const answering = (): FakeSsh => new FakeSsh({
    answer: (c) => c.script === 'list'
      ? { stdout: `AICC-HASH ${c.values[0]} ok ${h.SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
      : c.script === 'remove' ? { stdout: result(c.values[0], {}) } : { code: 1 },
  })

  it('the record names the session before a Remove, and its account is In use', () => {
    expect(inUse()).toEqual([accountKeyOf(OTHER, ACCOUNT)])
  })

  it('Remove: the machine is off the list and its left-running session no longer counts its account', async () => {
    h.ssh = answering()
    register()
    const r = await call(IPC.MACHINES_REMOTE_REMOVE, DID)
    expect(r.ok, r.message).toBe(true)
    expect((h.stored as { machines: unknown[] }).machines).toEqual([])
    expect(sessionAccountEntries()).toEqual([])
    expect(inUse()).toEqual([])
  })

  it('Remove anyway: the same, without reaching the machine', async () => {
    register()
    const r = await call(IPC.MACHINES_REMOTE_REMOVE, DID, { forget: true })
    expect(r.ok, r.message).toBe(true)
    expect(ssh.calls).toHaveLength(0)
    expect(sessionAccountEntries()).toEqual([])
    expect(inUse()).toEqual([])
  })

  it('a Remove that failed forgot nothing: the machine stays listed and the session still counts', async () => {
    // The default fake refuses the connection: the answer says the machine did not answer, and offers Remove anyway.
    register()
    const r = await call(IPC.MACHINES_REMOTE_REMOVE, DID)
    expect(r.ok).toBe(false)
    expect((h.stored as { machines: unknown[] }).machines).toHaveLength(1)
    expect(sessionAccountEntries()).toHaveLength(1)
    expect(inUse()).toEqual([accountKeyOf(OTHER, ACCOUNT)])
  })

  // 2.1.3-beta.42 (#846): the line a start on a machine left on an account's details goes with the machine.
  it('Remove takes the machine\'s settings lines with it: this computer\'s line and another machine\'s stay', async () => {
    const line = (title: string) => [{ id: 'settings-copy-refused' as const, severity: 'warning' as const, title, detail: title, action: title }]
    const elsewhere = 'acct-fedcba9876543210'
    recordAccountSettingsFindings(ACCOUNT, line('here'))
    recordAccountSettingsFindings(ACCOUNT, line('gone'), DID)
    recordAccountSettingsFindings(ACCOUNT, line('kept'), 'f'.repeat(32))
    recordAccountSettingsFindings(elsewhere, line('gone'), DID)
    register()
    expect((await call(IPC.MACHINES_REMOTE_REMOVE, DID, { forget: true })).ok).toBe(true)
    expect(accountSettingsFindingsFor(ACCOUNT)?.findings.map((f) => f.title)).toEqual(['kept', 'here'])
    expect(accountSettingsFindingsFor(elsewhere)).toBeNull()
  })

  it('another machine\'s session is not forgotten with this one\'s', async () => {
    noteSavedSessions({ sessions: [{ id: 't2', label: 'Other', sessionType: 'ssh', remoteVia: 'helper', remoteDid: 'f'.repeat(32), provider: OTHER, providerAccountId: ACCOUNT }], activeSessionId: null, savedAt: 3 })
    noteSavedSessions({ sessions: [], activeSessionId: null, savedAt: 4, detachedRemotes: [{ sessionId: 't2', mux: 'helper', did: 'f'.repeat(32), label: 'Other' }] })
    register()
    expect((await call(IPC.MACHINES_REMOTE_REMOVE, DID, { forget: true })).ok).toBe(true)
    expect(sessionAccountEntries().map((e) => e.sessionId)).toEqual(['t2'])
  })

  // Lane L12a: the record goes in the machine list's `forgotten` hook, when
  // the machine leaves the list, not on the door's answer. A Remove whose
  // sign-outs outlive the door's wait (REMOTE_REMOVE_TIMEOUT_MS) gets "no
  // answer" from the door and still forgets the machine when it ends.
  it('a Remove that outlives the door\'s wait: the door says no answer, and when the Remove ends the machine is off the list and its session no longer counts', async () => {
    h.ssh = answering()
    register()
    // The list's own Remove, held until the door has answered, then run as it is.
    const original = RemoteMachines.prototype.remove
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const late: { remove?: Promise<RemoteActionResult> } = {}
    vi.spyOn(RemoteMachines.prototype, 'remove').mockImplementation(function (this: InstanceType<typeof RemoteMachines>, ...args: Parameters<typeof original>) {
      late.remove = held.then(() => original.apply(this, args))
      return late.remove
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let answered: RemoteActionResult
    try {
      const asked = call(IPC.MACHINES_REMOTE_REMOVE, DID)
      await vi.advanceTimersByTimeAsync(REMOTE_REMOVE_TIMEOUT_MS)
      answered = await asked
    } finally {
      vi.useRealTimers()
    }
    expect(answered).toEqual({ ok: false, message: MACHINES_NO_ANSWER, messageCode: 'no-answer' })
    // The Remove still runs: nothing is forgotten yet.
    expect((h.stored as { machines: unknown[] }).machines).toHaveLength(1)
    expect(inUse()).toEqual([accountKeyOf(OTHER, ACCOUNT)])
    release()
    const done = await late.remove!
    expect(done.ok, done.message).toBe(true)
    expect((h.stored as { machines: unknown[] }).machines).toEqual([])
    expect(sessionAccountEntries()).toEqual([])
    expect(inUse()).toEqual([])
  })
})

// 2.1.3-beta.39 (containers under machines, PR 2): what the sweep of a machine's containers (container.ts sweepContainers)
// may cost a Check and a Remove. Per entry its reads can take minutes on an engine that does not answer; neither door
// may be held by it (the review's finding: both waited for it inside their own answer windows).
const { CONTAINER_SWEEP_WAIT_MS } = await import('../../../src/main/remote-helper/container')
describe('a machine\'s containers at a Check and a Remove (2.1.3-beta.39)', () => {
  const ENTRY = { name: 'box', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 1 }
  const ID = 'ab'.repeat(32)
  /** A machine with one container entry that answers its first read, and whose helper files are never read: a sweep that hangs there. */
  function hangingSweep(): void {
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [{ ...record(), containers: [ENTRY] }] }
    ssh = new FakeSsh({
      answer: (c) => {
        if (c.script === 'container') return { stdout: result(c.values[0], { id: ID, state: 'running', platform: 'linux', sudo: 'plain', mac: '0' }) }
        if (c.container && c.script === 'probe') return { stdout: result(c.values[0], { os: 'Linux', arch: 'x86_64', home: '/root', shell: '/bin/sh', path: '/usr/bin:/bin' }) }
        if (c.script === 'list') return { stdout: `AICC-HASH ${c.values[0]} ok ${h.SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
        if (c.script === 'remove') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
    })
    h.ssh = ssh
    const real = RemoteMachines.prototype.containerDeps
    vi.spyOn(RemoteMachines.prototype, 'containerDeps').mockImplementation(function (this: InstanceType<typeof RemoteMachines>) { return { ...real.call(this), bundled: () => new Promise(() => {}) } })
  }
  const settled = (p: Promise<unknown>, ms = 1500): Promise<'answered' | 'hung'> => Promise.race([p.then(() => 'answered' as const), new Promise<'hung'>((r) => setTimeout(() => r('hung'), ms))])

  it('a Check that passed answers at once: the sweep of its containers runs after the answer, not inside it', async () => {
    hangingSweep()
    register()
    vi.spyOn(RemoteMachines.prototype, 'check').mockResolvedValue({ ok: true, message: '' } as never)
    expect(await settled(call(IPC.MACHINES_REMOTE_CHECK, DID))).toBe('answered')
    // The sweep did start (it read the container on the machine), and its hang costs the Check nothing.
    for (let i = 0; i < 100 && !ssh.scripts().includes('container'); i++) await new Promise((r) => setTimeout(r, 10))
    expect(ssh.scripts()).toContain('container')
  })

  it('a Remove whose sweep hangs is not held by it: the sweep is let go of at its bound and the machine goes', async () => {
    hangingSweep()
    register()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let answered: RemoteActionResult
    try {
      const asked = call(IPC.MACHINES_REMOTE_REMOVE, DID)
      await vi.advanceTimersByTimeAsync(CONTAINER_SWEEP_WAIT_MS + 1)
      answered = await asked
    } finally {
      vi.useRealTimers()
    }
    expect(answered.ok, answered.message).toBe(true)
    expect((h.stored as { machines: unknown[] }).machines).toEqual([])
  })

  it('the Remove door waits for its sweep as well as for its own work', async () => {
    const { EXEC_TIMEOUT_MS } = await import('../../../src/main/remote-helper/ssh-exec')
    const { REMOVE_SIGN_OUT_EXEC_MS } = await import('../../../src/main/remote-helper/host-accounts')
    expect(REMOTE_REMOVE_TIMEOUT_MS).toBe(EXEC_TIMEOUT_MS + REMOVE_SIGN_OUT_EXEC_MS + EXEC_TIMEOUT_MS + 60_000 + CONTAINER_SWEEP_WAIT_MS)
  })
})

// 2.1.3-beta.45: a machine just added said "0 signed in" until a Check or a restart, though its Claude Code is signed in.
describe('a machine just added', () => {
  it('has its accounts read once, and one that was not added is not read', async () => {
    register()
    const add = vi.spyOn(RemoteMachines.prototype, 'add').mockResolvedValueOnce({ ok: false, message: 'no' } as never)
    accountReads.length = 0
    expect((await call(IPC.MACHINES_REMOTE_ADD, TOKEN)).ok).toBe(false)
    expect(accountReads).toEqual([])
    add.mockResolvedValueOnce({ ok: true, did: DID } as never)
    expect((await call(IPC.MACHINES_REMOTE_ADD, TOKEN)).ok).toBe(true)
    expect(accountReads).toEqual([[DID]])
  })
})
