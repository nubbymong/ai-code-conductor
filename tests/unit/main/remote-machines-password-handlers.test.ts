// The Machines page's doors plug in password sign-in (2.1.3-beta.26):
// the machine list's ssh runner gets this run's askpass
// server (remote-helper/askpass.ts AskpassBroker), whose askpass program is
// this computer's own session helper (bundledHelperPath) and whose saved
// password is read from the saved configs and the credential store at each
// ssh, never kept in the runner's environment; the local ssh's version is
// read for it while the remote sessions switch is on, and not otherwise. On
// Windows, macOS and Linux alike from 2.1.3-beta.30 (until
// then off Windows nothing of it was made), with the short-name lookup
// (cmd.exe) on Windows only.
//
// PURE: ipcMain is the shared mock; the records file is in memory, ssh a fake
// one, the credential store a map, and the one Windows helper path below is
// there by the file system's word (fs.statSync), on every host.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ipcMain } from 'electron'
import { FakeSsh } from '../remote-helper/fake-ssh'
import { ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, type SignInLease } from '../../../src/main/remote-helper/askpass'
import { IPC } from '../../../src/shared/ipc-channels'

const h = vi.hoisted(() => {
  const SHA = 'a'.repeat(64)
  return {
    HELPER: { id: 'linux-x64' as const, path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` },
    settings: null as Record<string, unknown> | null,
    configs: [] as unknown[],
    stored: null as unknown,
    ssh: null as unknown,
    runnerArgs: [] as unknown[][],
    creds: {} as Record<string, string>,
    /** 2.1.3-beta.30 (lane L8 part 2, item E): the credential store does not read. */
    storeFails: false,
    /** 2.1.3-beta.44: what the computer's key store is said to be, and each machine password kept. */
    keyStore: 'own' as 'own' | 'none' | 'closed',
    kept: [] as string[],
    helperAsked: [] as unknown[],
    /** The session helper program's path (default: this test's own Node). */
    helperPath: null as string | null,
    /** The session helper as the app's Windows build places it, in a folder
     *  whose name has a letter outside ASCII: a full drive path, on every host. */
    WIN_HELPER: `C:\\Users\\J${String.fromCodePoint(0xfc)}rgen\\AppData\\Local\\Programs\\AI Code Conductor\\resources\\helper\\aicc-helper.exe`,
    /** What cmd.exe's short-name lookup prints. */
    shortName: '',
    /** How many times the handlers built the short-name lookup (askpass.ts windowsShortPath). */
    shortLookups: 0,
    /** Each `ssh -G` the askpass server's names asked for: the program and its arguments. */
    named: [] as Array<{ file: string; args: string[] }>,
    /** What `ssh -G` prints. */
    sshG: '',
    /** 2.1.3-beta.39 (lane LEG39, PR 5): the owner-only copy of the program (askpass-copy.ts): what each maker the handlers built was given, each program asked for, and what the copy answers. */
    copyDeps: [] as Array<{ folder: () => string | null; secure: (dir: string) => Promise<boolean>; log: (m: string) => void }>,
    copyAsked: [] as string[],
    copy: null as { path: string; check: () => Promise<boolean> } | null,
    /** What the owner-only rule answers for a folder. */
    secureAnswer: 'ok' as 'ok' | 'refused' | 'throws',
    secured: [] as string[][],
    /** What the folders' own rights rule (secureOwnerOnlyFolders) was asked: never the copy's folder (it reads what is inside as well). */
    foldersOnly: [] as string[][],
  }
})

// `ssh -G` for the askpass server's names: the runner's own ssh, answered here.
vi.mock('child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('child_process')>()),
  execFile: (file: string, args: string[], _o: unknown, cb: (err: Error | null, stdout: string) => void) => { h.named.push({ file, args: [...args] }); setImmediate(() => cb(null, /cmd\.exe$/i.test(file) ? h.shortName : h.sshG)) },
}))
// The short-name lookup is built where the handlers plug it in, so a test can
// say it is built on Windows and on no other system (probe P2).
vi.mock('../../../src/main/remote-helper/askpass', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/askpass')>()
  return { ...real, windowsShortPath: (...a: Parameters<typeof real.windowsShortPath>) => { h.shortLookups++; return real.windowsShortPath(...a) } }
})
// The askpass server's check that its program is there (askpass.ts, fs.statSync)
// says WIN_HELPER is a file: a full drive path can be a real file only on
// Windows, and this test runs on Linux CI too. Every other path is the real
// file system's.
vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const statSync = ((file: unknown, ...rest: unknown[]) => (file === h.WIN_HELPER ? { isFile: () => true } : (real.statSync as (...a: unknown[]) => unknown)(file, ...rest))) as typeof real.statSync
  return { ...real, statSync, default: { ...real, statSync } }
})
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
  readBundledHostHelpers: async () => ({ ok: true, helpers: [h.HELPER] }),
}))
vi.mock('../../../src/main/credential-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/credential-store')>()),
  loadCredential: (id: string) => h.creds[id] ?? null,
  // 2.1.3-beta.30 (lane L8 part 2, item E): none saved is not a store that does not read.
  readCredential: (id: string) => (h.storeFails ? { failed: true } : h.creds[id] ? { password: h.creds[id] } : { missing: true }),
  saveMachineCredential: (did: string, password: string) => { h.kept.push(`${did} ${password}`); return true },
}))
vi.mock('../../../src/main/key-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/key-store')>()),
  keyStoreKind: () => h.keyStore,
}))
// The owner-only copy of the program (askpass-copy.ts) is made by a maker the handlers build, with the folder and the app's own owner-only rule:
// stood in for here, so a test never makes a folder or starts the rule's PowerShell on the host.
vi.mock('../../../src/main/remote-helper/askpass-copy', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/askpass-copy')>()
  return {
    ...real,
    askpassCopyMaker: (deps: (typeof h.copyDeps)[number]) => { h.copyDeps.push(deps); return async (program: string) => { h.copyAsked.push(program); return h.copy } },
  }
})
vi.mock('../../../src/main/owner-only-folders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/owner-only-folders')>()),
  // The rule the copy's folder is made owner-only by reads what is directly inside it too (secureScriptFoldersRule, inside: true): an entry
  // another account made there before the rights were written is taken over or refuses the folder. The folders' own rights rule is not it.
  secureScriptFoldersRule: async (dirs: readonly string[]) => {
    h.secured.push([...dirs])
    if (h.secureAnswer === 'throws') throw new Error('the rule broke')
    return dirs.map((dir) => ({ dir, ok: h.secureAnswer === 'ok', detail: '' }))
  },
  secureOwnerOnlyFolders: async (dirs: readonly string[]) => {
    h.foldersOnly.push([...dirs])
    return dirs.map((dir) => ({ dir, ok: true, detail: '' }))
  },
}))
// A file that is there, with a plain ASCII path: this test's own Node.
vi.mock('../../../src/main/session-helper/install', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/session-helper/install')>()),
  bundledHelperPath: (where: unknown) => { h.helperAsked.push(where); return h.helperPath ?? process.execPath },
}))

const { keepMachinePassword, registerRemoteMachinesHandlers } = await import('../../../src/main/ipc/remote-machines-handlers')

const win = { isDestroyed: () => false, webContents: { mainFrame: {}, send: vi.fn() } } as any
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
  h.settings = {}
  h.configs = CONFIGS
  h.stored = { v: 1, installId: 'f'.repeat(32), machines: [] }
  h.runnerArgs = []
  h.creds = { 'cfg-pw': SECRET }
  h.storeFails = false
  h.keyStore = 'own'
  h.kept = []
  h.helperAsked = []
  h.named = []
  h.sshG = ''
  h.helperPath = null
  h.shortName = ''
  h.shortLookups = 0
  h.copyDeps = []
  h.copyAsked = []
  h.copy = null
  h.secureAnswer = 'ok'
  h.secured = []
  h.foldersOnly = []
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
    expect(h.helperAsked.length).toBeGreaterThan(0)
    // Asked with where this build keeps its files, as the installer's own helper is found.
    for (const w of h.helperAsked) expect(Object.keys(w as object).sort()).toEqual(['appPath', 'isPackaged', 'resourcesPath'])
  })

  // 2.1.3-beta.44: a password answered to ssh's own question was not typed into one of the app's forms, which ask first.
  it('a password answered to ssh is kept on a computer with no key store only once the person has said so', () => {
    const did = 'd'.repeat(32)
    h.keyStore = 'none'
    expect(keepMachinePassword(did, 'made-up')).toBe(false)
    expect(h.kept).toEqual([])
    h.settings = { noKeyStoreAccepted: true }
    expect(keepMachinePassword(did, 'made-up')).toBe(true)
    h.keyStore = 'own'
    h.settings = {}
    expect(keepMachinePassword(did, 'made-up')).toBe(true)
    expect(h.kept).toEqual([`${did} made-up`, `${did} made-up`])
  })

  // 2.1.3-beta.32 step L5.5: the runner's key file (the
  // fourth argument, ssh-exec.ts nodeSshRunner), read from the record of
  // the machine added at that user, address and port at each ssh.
  it('the runner\'s key file is the record\'s of the machine added at that user, address and port, read at each ssh; none for any other', () => {
    const KEY = `/home/zo${String.fromCodePoint(0xeb)} o'brien/.ssh/id ed25519`
    const SHA = 'a'.repeat(64)
    const rec = {
      did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1, os: 'Linux', arch: 'x86_64',
      home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude', path: '/usr/bin:/bin', lang: null,
      helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    }
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [{ ...rec, keyFile: KEY }] }
    registerRemoteMachinesHandlers(() => win, 'win32')
    const keyFile = h.runnerArgs[h.runnerArgs.length - 1][3] as (t: { host: string; port: number; user: string }) => string | null
    expect(keyFile).toBeTypeOf('function')
    expect(keyFile({ host: 'rocky.lan', port: 22, user: 'dev' })).toBe(KEY)
    expect(keyFile({ host: 'rocky.lan', port: 2222, user: 'dev' })).toBeNull()
    expect(keyFile({ host: 'rocky.lan', port: 22, user: 'root' })).toBeNull()
    expect(keyFile(PI)).toBeNull()
    // Read at each ssh: the record as it is now (a beta.31 one has none: the user's own keys).
    h.stored = { v: 1, installId: 'f'.repeat(32), machines: [rec] }
    expect(keyFile({ host: 'rocky.lan', port: 22, user: 'dev' })).toBeNull()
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

  // 2.1.3-beta.30 (lane L8 part 2, item E): a config that says it keeps a
  // password, with none saved for it on this computer (copied or restored
  // without it), read as "could not be read". It reads as none saved now, and
  // says to save one; only a credential store that does not read says that.
  it('a config that keeps a password with none saved on this computer reads as none saved, and says to save one; only a store that does not read is unreadable', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const signIn = signInOf()
    h.creds = {}
    expect(signIn.problem(PI)).toBe(ASKPASS_TEXT.notSaved)
    expect(ASKPASS_TEXT.notSaved).toBe('no password is saved for it on this computer; save one in the config')
    h.storeFails = true
    expect(signIn.problem(PI)).toBe(ASKPASS_TEXT.unreadable)
    h.storeFails = false
    h.creds = { 'cfg-pw': SECRET }
    expect(signIn.problem(PI)).toBeNull()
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

  it('a machine its ssh configuration reaches through a jump host or a proxy command gets no askpass: key sign-in as before, read by the same one ssh -G (the password sign-in recheck, F7)', async () => {
    for (const line of ['proxyjump j@jump.lan:22', 'proxycommand nc %h %p']) {
      h.named = []
      h.sshG = `user pi\nhostname pi.lan\nport 22\n${line}\n`
      registerRemoteMachinesHandlers(() => win, 'win32')
      const signIn = signInOf()
      expect(await signIn.lease(PI, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.viaJump })
      expect(await signIn.lease(PI, [9, 5])).toEqual({ keyOnly: ASKPASS_TEXT.viaJump })
      expect(h.named).toEqual([{ file: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', args: ['-G', '-p', '22', '-l', 'pi', '--', 'pi.lan'] }])
    }
    // With neither: the askpass, and the names read by that same ssh -G.
    h.named = []
    h.sshG = 'user pi\nhostname pi.lan\nport 22\nproxyusefdpass no\n'
    registerRemoteMachinesHandlers(() => win, 'win32')
    const l = (await signInOf().lease(PI, [9, 5])) as SignInLease
    expect(l).toHaveProperty('env')
    l.end({ code: 0, stderr: '' })
    expect(h.named).toHaveLength(1)
  })

  // 2.1.3-beta.38 (the remote cutover): read at every start (its off half,
  // not read while the switch was off, went with the switch).
  it('the local ssh\'s version is read for it at start-up', async () => {
    ssh.version = async () => [8, 1]
    registerRemoteMachinesHandlers(() => win, 'win32')
    await new Promise((r) => setImmediate(r))
    expect(signInOf().problem()).toBe(ASKPASS_TEXT.oldSsh([8, 1]))
  })

  it('a passphrase the user types: asked in the app window, answered from the app window only, and only once', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const signIn = signInOf()
    const handler = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === IPC.REMOTE_SIGN_IN_ANSWER)?.[1] as (e: unknown, a: unknown) => boolean
    expect(handler, 'the answer door is registered').toBeTypeOf('function')
    vi.mocked(win.webContents.send).mockClear()
    const ROCKY = { host: 'rocky.lan', port: 22, user: 'dev' }
    signIn.retry(ROCKY)
    const l = (await signIn.lease(ROCKY, [9, 5])) as SignInLease
    const reply = signIn.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${Buffer.from("Enter passphrase for key 'id_ed25519': ").toString('hex')}`)
    await vi.waitFor(() => expect(win.webContents.send).toHaveBeenCalledTimes(1))
    const [channel, ask] = vi.mocked(win.webContents.send).mock.calls[0] as [string, { id: string; kind: string; machine: string; subject: string }]
    expect(channel).toBe(IPC.REMOTE_SIGN_IN_ASK)
    expect(ask).toMatchObject({ kind: 'passphrase', machine: 'dev@rocky.lan:22', subject: 'id_ed25519' })
    // Another frame of the window, or another sender: refused, and the question stays open.
    expect(handler({ sender: win.webContents, senderFrame: {} }, { id: ask.id, answer: 'forged', keep: true })).toBe(false)
    expect(handler({ sender: {}, senderFrame: win.webContents.mainFrame }, { id: ask.id, answer: 'forged', keep: true })).toBe(false)
    expect(handler({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, { id: ask.id, answer: 'the passphrase', keep: false })).toBe(true)
    expect(await reply).toBe(`ok ${Buffer.from('the passphrase').toString('hex')}\n`)
    expect(handler({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, { id: ask.id, answer: 'again', keep: false })).toBe(false)
    l.end({ code: 0, stderr: '' })
  })

  it('a helper program in a folder whose name has a letter outside ASCII is given to ssh by the short name cmd.exe gives it (probe P2)', async () => {
    // The Windows build's own path shape on every host. A folder made here
    // under os.tmpdir() is a full drive path only on Windows ("/tmp/..." on
    // Linux), and windowsShortPath never asks cmd.exe about a path that is not
    // one (askpass.ts), so on Linux such a test never reached the lookup.
    h.helperPath = h.WIN_HELPER
    // Any plain ASCII file that is there stands for its short name.
    h.shortName = `${process.execPath}\r\n`
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    try {
      registerRemoteMachinesHandlers(() => win, 'win32')
      const signIn = signInOf()
      // Looked up at start-up, before anything asks (the route's first tab).
      await vi.waitFor(() => expect(h.named.length).toBe(1))
      await vi.waitFor(() => expect(signIn.problem()).toBeNull())
      const cmd = h.named.filter((n) => /cmd\.exe$/i.test(n.file))
      expect(cmd).toEqual([{ file: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/v:off', '/s', '/c', `"for %I in ("${h.helperPath}") do @echo %~sI"`] }])
      expect(h.shortLookups).toBe(1)
      const l = (await signIn.lease(PI, [9, 5])) as SignInLease
      expect(l.env.SSH_ASKPASS).toBe(process.execPath)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): where cmd.exe gives no short name, Windows asks for an owner-only copy of the program in a folder of plain ASCII.
  it('a helper program in a folder with a letter outside ASCII and no short name is given to ssh as the owner-only copy of it', async () => {
    h.helperPath = h.WIN_HELPER
    h.shortName = ''
    h.copy = { path: 'C:\\ProgramData\\aicc-askpass-0123456789ab\\aicc-helper-aaaaaaaaaaaa.exe', check: async () => true }
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    try {
      registerRemoteMachinesHandlers(() => win, 'win32')
      const signIn = signInOf()
      await signIn.warm()
      expect(signIn.problem()).toBeNull()
      expect(h.copyAsked).toEqual([h.WIN_HELPER])
      expect(h.copyDeps).toHaveLength(1)
      const l = (await signIn.lease(PI, [9, 5])) as SignInLease
      expect(l.env.SSH_ASKPASS).toBe(h.copy.path)
      expect(JSON.stringify(l.env)).not.toContain(SECRET)
      // No copy to make: the folder's name is the problem, as before.
      h.copy = null
      h.copyAsked = []
      registerRemoteMachinesHandlers(() => win, 'win32')
      const none = signInOf()
      await none.warm()
      expect(h.copyAsked).toEqual([h.WIN_HELPER])
      expect(none.problem()).toBe(ASKPASS_TEXT.nonAscii)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('the copy\'s folder is the app\'s own account folder under ProgramData, and the rule that makes it owner-only is the app\'s own, never one the copy trusts without reading it back', async () => {
    registerRemoteMachinesHandlers(() => win, 'win32')
    const deps = h.copyDeps[h.copyDeps.length - 1]
    expect(deps).toBeDefined()
    vi.stubEnv('ProgramData', 'C:\\ProgramData')
    try {
      expect(deps.folder()).toMatch(/^C:\\ProgramData\\aicc-askpass-[0-9a-f]{12}$/)
    } finally {
      vi.unstubAllEnvs()
    }
    expect(await deps.secure('C:\\ProgramData\\aicc-askpass-0123456789ab')).toBe(true)
    expect(h.secured).toEqual([['C:\\ProgramData\\aicc-askpass-0123456789ab']])
    expect(h.foldersOnly).toEqual([])
    h.secureAnswer = 'refused'
    expect(await deps.secure('C:\\ProgramData\\aicc-askpass-0123456789ab')).toBe(false)
    h.secureAnswer = 'throws'
    expect(await deps.secure('C:\\ProgramData\\aicc-askpass-0123456789ab')).toBe(false)
  })

  it('off Windows no copy is ever asked for (macOS and Linux start an askpass from any folder)', async () => {
    h.helperPath = h.WIN_HELPER
    h.shortName = ''
    for (const p of ['darwin', 'linux'] as const) {
      registerRemoteMachinesHandlers(() => win, p)
      await signInOf().warm()
    }
    expect(h.copyAsked).toEqual([])
    expect(h.copyDeps).toEqual([])
  })

  // 2.1.3-beta.30 (plan step L2.2): until then off Windows no
  // runner and no askpass server were made, so a machine there saw no saved
  // password and no dialog. The lease below stops at the jump host check,
  // after the saved password is read and before any server starts, so it
  // runs the same on every host (a socket's folder made on a Windows host
  // for an app told it runs on Linux would land at the drive's root).
  it('on macOS and Linux the runner gets this run\'s askpass server too, its saved password is read at each ssh, and cmd.exe is never asked for a short name', async () => {
    h.sshG = 'user pi\nhostname pi.lan\nport 22\nproxyjump j@jump.lan:22\n'
    for (const p of ['darwin', 'linux'] as const) {
      h.helperAsked = []
      h.named = []
      registerRemoteMachinesHandlers(() => win, p)
      const signIn = signInOf()
      expect(signIn, p).toBeInstanceOf(AskpassBroker)
      expect(signIn.problem(), p).toBeNull()
      expect(h.helperAsked.length, p).toBeGreaterThan(0)
      // A machine whose config keeps a password reaches the jump host check,
      // which only a saved password or the user's own answer does; a key
      // config's machine gets no lease.
      expect(await signIn.lease(PI, [9, 5]), p).toEqual({ keyOnly: ASKPASS_TEXT.viaJump })
      expect(await signIn.lease({ host: 'rocky.lan', port: 22, user: 'dev' }, [9, 5]), p).toBeNull()
      expect(h.named, p).toEqual([{ file: 'C:\\Windows\\System32\\OpenSSH\\ssh.exe', args: ['-G', '-p', '22', '-l', 'pi', '--', 'pi.lan'] }])
      expect(h.named.some((n) => /cmd\.exe$/i.test(n.file)), p).toBe(false)
    }
  })

  // Probe P2 is the Windows ssh client's limit (fix round 1 of L2): an app in a
  // folder whose name has a letter outside ASCII, on macOS or Linux, is given to
  // ssh as it is, so password sign-in stays on and nothing asks cmd.exe for a
  // short name. Two layers keep it so, and this test holds both: the handlers
  // build the lookup on Windows only (shortLookups), and the askpass server
  // looks none up off Windows (no cmd.exe in what ssh -G's runner was asked).
  it('on macOS and Linux an app folder with a letter outside ASCII keeps password sign-in on, and cmd.exe is never asked for a short name', async () => {
    // WIN_HELPER: a path with a letter outside ASCII that the fs fake reports as a file.
    h.helperPath = h.WIN_HELPER
    h.shortName = `${process.execPath}\r\n`
    h.sshG = 'user pi\nhostname pi.lan\nport 22\nproxyjump j@jump.lan:22\n'
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    try {
      for (const p of ['darwin', 'linux'] as const) {
        h.named = []
        registerRemoteMachinesHandlers(() => win, p)
        const signIn = signInOf()
        await signIn.warm()
        expect(signIn.problem(), p).toBeNull()
        // Past the plain-ASCII check, at the jump host check; no reason blames Windows.
        expect(await signIn.lease(PI, [9, 5]), p).toEqual({ keyOnly: ASKPASS_TEXT.viaJump })
        expect(h.named.some((n) => /cmd\.exe$/i.test(n.file)), p).toBe(false)
      }
      expect(h.shortLookups).toBe(0)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  // The whole sign-in question off Windows needs a real socket in a private
  // folder, which Node listens on only on macOS and Linux: there it runs as
  // the Windows passphrase test above does, with the app told the system it
  // runs on. On a Windows host it is skipped (the named-pipe case above).
  it.skipIf(process.platform === 'win32')('on this macOS or Linux host, a passphrase is asked in the app window and answered from it, as on Windows', async () => {
    registerRemoteMachinesHandlers(() => win, process.platform)
    const signIn = signInOf()
    const handler = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === IPC.REMOTE_SIGN_IN_ANSWER)?.[1] as (e: unknown, a: unknown) => boolean
    expect(handler, 'the answer door is registered').toBeTypeOf('function')
    vi.mocked(win.webContents.send).mockClear()
    const ROCKY = { host: 'rocky.lan', port: 22, user: 'dev' }
    signIn.retry(ROCKY)
    const l = (await signIn.lease(ROCKY, [9, 5])) as SignInLease
    expect(l).toHaveProperty('env')
    const reply = signIn.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${Buffer.from("Enter passphrase for key 'id_ed25519': ").toString('hex')}`)
    await vi.waitFor(() => expect(win.webContents.send).toHaveBeenCalledTimes(1))
    const [channel, ask] = vi.mocked(win.webContents.send).mock.calls[0] as [string, { id: string; kind: string; machine: string; subject: string }]
    expect(channel).toBe(IPC.REMOTE_SIGN_IN_ASK)
    expect(ask).toMatchObject({ kind: 'passphrase', machine: 'dev@rocky.lan:22', subject: 'id_ed25519' })
    expect(handler({ sender: win.webContents, senderFrame: win.webContents.mainFrame }, { id: ask.id, answer: 'the passphrase', keep: false })).toBe(true)
    expect(await reply).toBe(`ok ${Buffer.from('the passphrase').toString('hex')}\n`)
    l.end({ code: 0, stderr: '' })
  })
})
