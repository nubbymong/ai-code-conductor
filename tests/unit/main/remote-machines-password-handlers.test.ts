// The Machines page's doors plug in password sign-in (2.1.3-beta.26,
// planning #487): on Windows the machine list's ssh runner gets this run's
// askpass server (remote-helper/askpass.ts AskpassBroker), whose askpass
// program is this computer's own session helper (bundledHelperPath) and whose
// saved password is read from the saved configs and the credential store at
// each ssh, never kept in the runner's environment; the local ssh's version is
// read for it while the remote sessions switch is on, and not otherwise. Off
// Windows nothing of it is made.
//
// PURE: ipcMain is the shared mock; the records file is in memory, ssh a fake
// one, the credential store a map.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ipcMain } from 'electron'
import { FakeSsh } from '../remote-helper/fake-ssh'
import { ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, type SignInLease } from '../../../src/main/remote-helper/askpass'

const h = vi.hoisted(() => {
  const SHA = 'a'.repeat(64)
  return {
    HELPER: { arch: 'x86_64' as const, path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` },
    settings: null as Record<string, unknown> | null,
    configs: [] as unknown[],
    stored: null as unknown,
    ssh: null as unknown,
    runnerArgs: [] as unknown[][],
    creds: {} as Record<string, string>,
    helperAsked: [] as unknown[],
    /** Each `ssh -G` the askpass server's names asked for: the program and its arguments. */
    named: [] as Array<{ file: string; args: string[] }>,
    /** What `ssh -G` prints. */
    sshG: '',
  }
})

// `ssh -G` for the askpass server's names: the runner's own ssh, answered here.
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (file: string, args: string[], _o: unknown, cb: (err: Error | null, stdout: string) => void) => { h.named.push({ file, args: [...args] }); setImmediate(() => cb(null, h.sshG)) },
}))
vi.mock('../../../src/main/ssh-program', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ssh-program')>()),
  sshProgram: () => 'C:\\Windows\\System32\\OpenSSH\\ssh.exe',
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: (name: string) => (name === 'settings' ? h.settings : name === 'configs' ? h.configs : null),
}))
vi.mock('../../../src/main/remote-helper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper')>()),
  setRemoteHelperDeps: () => {},
}))
vi.mock('../../../src/main/remote-helper/machines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/machines')>()),
  fileStore: () => ({ read: () => h.stored, write: (v: unknown) => { h.stored = JSON.parse(JSON.stringify(v)) } }),
}))
vi.mock('../../../src/main/remote-helper/ssh-exec', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/ssh-exec')>()),
  nodeSshRunner: (...a: unknown[]) => { h.runnerArgs.push(a); return h.ssh },
}))
vi.mock('../../../src/main/remote-helper/manifest', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/remote-helper/manifest')>()),
  readBundledLinuxHelpers: async () => ({ ok: true, helpers: [h.HELPER] }),
}))
vi.mock('../../../src/main/credential-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/credential-store')>()),
  loadCredential: (id: string) => h.creds[id] ?? null,
}))
// A file that is there, with a plain ASCII path: this test's own Node.
vi.mock('../../../src/main/session-helper/install', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/install')>()),
  bundledHelperPath: (where: unknown) => { h.helperAsked.push(where); return process.execPath },
}))

const { registerRemoteMachinesHandlers } = await import('../../../src/main/ipc/remote-machines-handlers')

const win = { isDestroyed: () => false, webContents: { mainFrame: {} } } as any
const SECRET = 'a saved password 1'
const PI = { host: 'pi.lan', port: 22, user: 'pi' }
const CONFIGS = [
  { id: 'cfg-key', label: 'Rocky', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } },
  { id: 'cfg-pw', label: 'Pi', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'pi', hasPassword: true } },
]

let ssh: FakeSsh
const signInOf = (): AskpassBroker => {
  const a = h.runnerArgs[h.runnerArgs.length - 1]
  expect(a, 'the runner was made').toBeDefined()
  return a[2] as AskpassBroker
}

beforeEach(() => {
  vi.mocked(ipcMain.handle).mockReset()
  h.settings = { remoteSessionsThroughHelper: true }
  h.configs = CONFIGS
  h.stored = { v: 1, installId: 'f'.repeat(32), machines: [] }
  h.runnerArgs = []
  h.creds = { 'cfg-pw': SECRET }
  h.helperAsked = []
  h.named = []
  h.sshG = ''
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  h.ssh = ssh
})
afterEach(async () => {
  for (const a of h.runnerArgs) await (a[2] as AskpassBroker | undefined)?.close()
  vi.restoreAllMocks()
})

describe('the remote machines\' ssh runner and password sign-in', () => {
  it('on Windows the runner gets this run\'s askpass server, whose program is this computer\'s own session helper', () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const signIn = signInOf()
    expect(signIn).toBeInstanceOf(AskpassBroker)
    expect(signIn.problem()).toBeNull()
    expect(h.helperAsked).toHaveLength(1)
    // Asked with where this build keeps its files, as the installer's own helper is found.
    expect(Object.keys(h.helperAsked[0] as object).sort()).toEqual(['appPath', 'isPackaged', 'resourcesPath'])
  })

  it('its password is the saved config\'s, read from the credential store at each ssh, and is in no variable it gives ssh', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const signIn = signInOf()
    const l = (await signIn.lease(PI, [9, 5])) as SignInLease
    expect(l).toHaveProperty('env')
    expect(JSON.stringify(l.env)).not.toContain(SECRET)
    expect(await signIn.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${Buffer.from("pi@pi.lan's password: ").toString('hex')}`)).toBe(`ok ${Buffer.from(SECRET).toString('hex')}\n`)
    l.end({ code: 0, stderr: '' })
    // Read again at the next ssh: a password saved since is the one given.
    h.creds = { 'cfg-pw': 'another' }
    const next = (await signIn.lease(PI, [9, 5])) as SignInLease
    expect(await signIn.answer(`AICC-ASKPASS 1 ${next.env[ASKPASS_TOKEN_ENV]} ${Buffer.from("pi@pi.lan's password: ").toString('hex')}`)).toBe(`ok ${Buffer.from('another').toString('hex')}\n`)
    next.end({ code: 0, stderr: '' })
    // A key config's machine gets no lease: key sign-in as before.
    expect(await signIn.lease({ host: 'rocky.lan', port: 22, user: 'dev' }, [9, 5])).toBeNull()
  })

  it('a prompt naming the host name ssh\'s configuration gives the machine (an ~/.ssh/config alias) is answered: its names are read by the runner\'s own ssh -G', async () => {
    h.configs = [...CONFIGS, { id: 'cfg-alias', label: 'Alias', sessionType: 'ssh', sshConfig: { host: 'pibox', port: 22, username: 'pi', hasPassword: true } }]
    h.creds = { 'cfg-pw': SECRET, 'cfg-alias': SECRET }
    h.sshG = 'user pi\nhostname 10.0.0.9\nport 22\nhostkeyalias none\n'
    registerRemoteMachinesHandlers(() => win, 'win32')
    const signIn = signInOf()
    const l = (await signIn.lease({ host: 'pibox', port: 22, user: 'pi' }, [9, 5])) as SignInLease
    expect(l).toHaveProperty('env')
    expect(await signIn.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${Buffer.from("pi@10.0.0.9's password: ").toString('hex')}`)).toBe(`ok ${Buffer.from(SECRET).toString('hex')}\n`)
    l.end({ code: 0, stderr: '' })
    expect(h.named).toEqual([{ file: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', args: ['-G', '-p', '22', '-l', 'pi', '--', 'pibox'] }])
  })

  it('the local ssh\'s version is read for it while the switch is on, and not while it is off', async () => {
    ssh.version = async () => [8, 1]
    registerRemoteMachinesHandlers(() => win, 'win32')
    await new Promise((r) => setImmediate(r))
    expect(signInOf().problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
    h.settings = { remoteSessionsThroughHelper: false }
    const asked = vi.fn(async (): Promise<[number, number] | null> => [8, 1])
    ssh.version = asked
    registerRemoteMachinesHandlers(() => win, 'win32')
    await new Promise((r) => setImmediate(r))
    expect(asked).not.toHaveBeenCalled()
    expect(signInOf().problem()).toBeNull()
  })

  it('off Windows no runner and no askpass server are made', () => {
    registerRemoteMachinesHandlers(() => win, 'linux')
    expect(h.runnerArgs).toEqual([])
    expect(h.helperAsked).toEqual([])
  })
})
