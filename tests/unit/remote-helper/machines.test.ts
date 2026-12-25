/**
 * Remote step 1's Add, Check and Remove (plan 2.1.3-beta.17, section A2),
 * against a fake ssh (fake-ssh.ts): nothing is uploaded
 * without the user's yes; the host's hash is compared with the installer's
 * manifest, and a mismatch stops the Add and removes the upload (and what the
 * Add made); a failed self-test leaves the machine added but not checked;
 * Remove is refused while a tab or a held session runs there. The records
 * file: only a missing one is made (with a new install id); one that does not
 * read, or does not hold this install's records, is left as it is and every
 * use of it throws, so no added machine or install id is lost.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { RemoteMachines, MACHINE_TEXT, NO_CLI_FOUND, RECORDS_UNREAD, fileStore, sizeText, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { hostHelperRow, hostHelperRowById, type BundledHostHelper, type HostHelperRow, type HostRowId } from '../../../src/main/remote-helper/manifest'
import { HELPER_ONLY_STEP, routeSshTab, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { SWEEP_SESSIONS_MAX } from '../../../src/main/remote-helper/scripts'
import { SID_RE } from '../../../src/main/session-helper/protocol'
import { remoteHelperCommands } from '../../../src/main/remote-helper/session'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { REMOTE_NO_CLAUDE_NOTE, REMOTE_NO_CLI_NOTE, REMOTE_OTHER_HELPER } from '../../../src/shared/remote-machines'
import { DeviceTree, FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { ASKING_WINDOW_MS, ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, type LeaseOptions, type SavedPassword, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import { KEY_SIGN_IN_REFUSED, USER_SSH_10_REFUSED, newNonce, runScript, sshFailure, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { RemoteSignInQuestion } from '../../../src/shared/remote-sign-in'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const BYTES = Buffer.alloc(4096, 7)

const CONFIGS = [
  { id: 'cfg-key', label: 'Rocky', sessionType: 'ssh', sshConfig: { host: 'rocky.lan', port: 22, username: 'dev' } },
  { id: 'cfg-pass', label: 'Pi', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'pi', hasPassword: true } },
  { id: 'cfg-win', label: 'Win', sessionType: 'ssh', sshConfig: { host: 'win.lan', port: 22, username: 'u', remoteOs: 'windows' } },
  { id: 'cfg-bad', label: 'Bad', sessionType: 'ssh', sshConfig: { host: 'bad host;rm', port: 22, username: 'u' } },
  { id: 'cfg-local', label: 'Local', sessionType: 'local' },
]

/** A Linux host that answers every script as asked; `over` changes one answer. */
function linuxHost(over: Partial<Record<ExecCall['script'], (c: ExecCall) => FakeAnswer>> = {}) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const custom = over[c.script]
      if (custom) return custom(c)
      const n = c.values[0]
      switch (c.script) {
        // 2.1.3-beta.32: the machine's own name is Rocky (hex,
        // as the probe prints it), so an Add names it so, as its config did before.
        case 'probe': return { stdout: `Welcome!\n${result(n, { os: 'Linux', arch: 'x86_64', 'host-name': Buffer.from('Rocky').toString('hex'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': '/home/dev/.npm-global/bin:/usr/bin:/bin', 'il-claude': '/home/dev/.npm-global/bin/claude' })}` }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, { 'helpers-removed': '', 'helpers-kept': '', 'sessions-removed': '', 'sessions-kept': '' })}` }
        default: return { code: 1 }
      }
    },
  }
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

let inUse = 0
let logs: string[] = []
function machines(ssh: FakeSsh, store: MachineStore = memoryStore(), bundled: () => BundledHostHelper = () => HELPER) {
  return new RemoteMachines({
    runner: ssh,
    store,
    bundled: async () => ({ ok: true, helpers: [bundled()] }),
    readFile: async () => BYTES,
    inUse: () => inUse,
    log: (line) => { logs.push(line) },
  })
}

beforeEach(() => { inUse = 0; logs = [] })

/** The build after an update (the cases): another helper file. */
const UPDATED: BundledHostHelper = { ...HELPER, version: '0.2.0', sha256: 'c'.repeat(64), folder: `0.2.0-${'c'.repeat(12)}` }

/** A kept session's own files as a launch on machine `rec` writes them:
 *  settings.json and mcp.json from the Claude package's
 *  own launch, and the clipboard stand-in's xclip in the form the `files`
 *  script writes it (scripts.ts CLIP_STAND_IN). Each names the helper in the
 *  record's folder, by the path the launch's commands give it. */
function launchFiles(rec: RemoteMachineRecord, sid: string): { settings: string; mcp: string; standIn: string } {
  const helper = remoteHelperCommands(rec, sid)
  const launch = claudeRemoteLaunch.launch({ reconnect: false, cwd: '/home/dev', settings: null, tools: true }, rec, helper, [])
  const file = (name: string): string => {
    const f = launch.files.find((x) => x.name === name)
    if (!f) throw new Error(`the launch wrote no ${name}`)
    return f.content
  }
  return { settings: file('settings.json'), mcp: file('mcp.json'), standIn: `#!/bin/sh\nexec '${helper.helperPath}' clip --store '${helper.store}' --session '${sid}' --as xclip -- "$@"\n` }
}

/** A machine added with HELPER (4 KB on the machine), its device folder a
 *  DeviceTree with only that helper, and this build now carrying UPDATED: its
 *  next Check installs UPDATED, then sweeps. */
async function updatedMachine() {
  let bundled = HELPER
  const ssh = new FakeSsh(linuxHost())
  const m = machines(ssh, memoryStore(), () => bundled)
  const q = await m.prepare(CONFIGS, 'cfg-key')
  if (!q.ok) throw new Error(q.message)
  await m.add(q.token)
  const did = m.list()[0].did
  const tree = new DeviceTree(['owner', `helper/${HELPER.folder}/aicc-helper`, 'sessions/', 'store/'], { [`helper/${HELPER.folder}/aicc-helper`]: 'x'.repeat(4096) })
  const updated = linuxHost({
    install: (c) => ({ stdout: result(c.values[0], { hash: UPDATED.sha256 }) }),
    version: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${UPDATED.sha256}\naicc-helper 0.2.0\n` }),
  })
  ssh.host = { answer: (c) => tree.answer(c) ?? updated.answer(c) }
  bundled = UPDATED
  ssh.calls.length = 0
  logs = []
  return { m, did, tree, ssh, SID: 'rm0123456789abcdef0123456789abcd' }
}

describe('remote machines: the records file', () => {
  const ID = 'e'.repeat(32)
  /** A store holding `value`, its writes watched. */
  function holding(value: unknown) {
    const write = vi.fn()
    return { store: { read: () => value, write }, write }
  }

  it('a store whose read fails (a busy file): every use throws, and nothing is written', () => {
    const write = vi.fn()
    const busy = Object.assign(new Error('EBUSY: resource busy or locked, open'), { code: 'EBUSY' })
    const m = machines(new FakeSsh(linuxHost()), { read: () => { throw busy }, write })
    expect(() => m.list()).toThrow('EBUSY')
    expect(() => m.installId()).toThrow('EBUSY')
    expect(write).not.toHaveBeenCalled()
  })

  const unread: Array<[string, unknown]> = [
    ['an empty object', {}],
    ['no install id', { v: 1, machines: [] }],
    ['an install id that is not one', { v: 1, installId: 'not-an-id', machines: [] }],
    ['no list of machines', { v: 1, installId: ID }],
    ['a list that is not one', { v: 1, installId: ID, machines: 'x' }],
    ['not an object', 'remote machines'],
  ]
  for (const [name, value] of unread) {
    it(`a records file holding ${name}: every use throws, and it is not written over`, () => {
      const { store, write } = holding(value)
      const m = machines(new FakeSsh(linuxHost()), store)
      expect(() => m.list()).toThrow(RECORDS_UNREAD)
      expect(() => m.installId()).toThrow(RECORDS_UNREAD)
      expect(() => m.findByTarget({ host: 'rocky.lan', port: 22, username: 'dev' })).toThrow(RECORDS_UNREAD)
      expect(write).not.toHaveBeenCalled()
    })
  }

  it('no records yet (null): the first use makes this install\'s id, once', () => {
    const store = memoryStore()
    const m = machines(new FakeSsh(linuxHost()), store)
    expect(m.list()).toEqual([])
    const id = m.installId()
    expect(id).toMatch(/^[0-9a-f]{32}$/)
    expect(store.value).toEqual({ v: 1, installId: id, machines: [] })
    expect(m.installId()).toBe(id)
  })

  describe('fileStore, on a real file', () => {
    let dir = ''
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'rh-records-')) })
    afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })
    /** fileStore on `file`, its writes watched (they still run). */
    function onFile(file: string) {
      const real = fileStore(file)
      const write = vi.fn((v: Parameters<MachineStore['write']>[0]) => real.write(v))
      return { store: { read: real.read, write }, write }
    }

    it('a missing file reads as no records: the first use makes the file, with an install id', async () => {
      const file = join(dir, 'data', 'remote-machines.json')
      expect(fileStore(file).read()).toBeNull()
      const { store, write } = onFile(file)
      const m = machines(new FakeSsh(linuxHost()), store)
      const id = m.installId()
      // 2.1.3-beta.34: the write runs off the main thread; it is on the disk once it settles.
      await write.mock.results[0].value
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ v: 1, installId: id, machines: [] })
    })

    it('a file that does not parse throws, and its bytes are unchanged', () => {
      const file = join(dir, 'remote-machines.json')
      writeFileSync(file, 'not json')
      const { store, write } = onFile(file)
      expect(() => store.read()).toThrow()
      const m = machines(new FakeSsh(linuxHost()), store)
      expect(() => m.list()).toThrow()
      expect(write).not.toHaveBeenCalled()
      expect(readFileSync(file, 'utf8')).toBe('not json')
    })

    it('a path that cannot be read (a folder) throws, and nothing is written', () => {
      const file = join(dir, 'remote-machines.json')
      mkdirSync(file)
      const { store, write } = onFile(file)
      const m = machines(new FakeSsh(linuxHost()), store)
      expect(() => m.list()).toThrow()
      expect(write).not.toHaveBeenCalled()
      expect(existsSync(`${file}.${process.pid}.tmp`)).toBe(false)
    })

    it('a write then a read gives back the same records', async () => {
      const file = join(dir, 'remote-machines.json')
      const value = { v: 1 as const, installId: ID, machines: [] }
      await fileStore(file).write(value)
      expect(fileStore(file).read()).toEqual(value)
      expect(machines(new FakeSsh(linuxHost()), fileStore(file)).installId()).toBe(ID)
    })
  })
})

describe('remote machines: the Add list', () => {
  it('offers each saved SSH config, and says why a password or broken one cannot be added (from 2.1.3-beta.30 a Windows one is offered)', () => {
    const c = machines(new FakeSsh(linuxHost())).candidates(CONFIGS)
    expect(c.map((x) => [x.configId, x.addable])).toEqual([['cfg-key', true], ['cfg-pass', false], ['cfg-win', true], ['cfg-bad', false]])
    expect(c[1].why).toMatch(/password/)
    expect(c[2].why).toBeUndefined()
    expect(c[3].why).toMatch(/host name/)
  })

  // 2.1.3-beta.30 (plan step L5.4): a config whose remote OS is Windows is
  // offered as any other; its question is for a Windows machine (plan C12),
  // so a build that carries no Windows helper says so at prepare, before
  // anything reaches the machine. The same config on a Unix remote asks the
  // question for a Linux machine or a Mac.
  it('a key sign-in config whose remote OS is Windows is offered; a build with no Windows helper says so before anything reaches the machine', async () => {
    const config = (remoteOs: string) => [{ id: 'cfg-host', label: 'Host', sessionType: 'ssh', sshConfig: { host: 'host.lan', port: 22, username: 'dev', remoteOs } }]
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    expect(m.candidates(config('windows'))[0]).toEqual({ configId: 'cfg-host', label: 'Host', target: 'dev@host.lan:22', addable: true })
    expect(m.candidates(config('unix'))[0]).toEqual({ configId: 'cfg-host', label: 'Host', target: 'dev@host.lan:22', addable: true })
    expect(await m.prepare(config('windows'), 'cfg-host')).toEqual({ ok: false, message: 'This build of the app carries no session helper for a Windows machine, so its remote OS set to Windows cannot be added from it.', messageCode: 'no-system-helper' })
    expect(ssh.calls).toEqual([])
    expect((await m.prepare(config('unix'), 'cfg-host')).ok).toBe(true)
  })
})

describe('remote machines: a config that keeps a password (2.1.3-beta.26)', () => {
  /** A sign-in the app can run, which keeps each target the user pressed Add or Check for. */
  function signInOf(retried: SshTarget[], problem: string | null = null): SshSignIn {
    return { problem: () => problem, lease: async () => null, retry: (t) => { retried.push(t) }, close: async () => {} }
  }

  it('is offered where the app can run its sign-in, and is added as a key config is', async () => {
    const ssh = new FakeSsh(linuxHost())
    ssh.signIn = signInOf([])
    const m = machines(ssh)
    expect(m.candidates(CONFIGS).map((x) => [x.configId, x.addable])).toEqual([['cfg-key', true], ['cfg-pass', true], ['cfg-win', true], ['cfg-bad', false]])
    const q = await m.prepare(CONFIGS, 'cfg-pass')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    expect(m.list().map((x) => [x.host, x.user])).toEqual([['pi.lan', 'pi']])
  })

  it('Add and Check are the user\'s own press: a password the machine refused earlier is tried again, and only then', async () => {
    const retried: SshTarget[] = []
    const ssh = new FakeSsh(linuxHost())
    ssh.signIn = signInOf(retried)
    const m = machines(ssh)
    const PI = { host: 'pi.lan', port: 22, user: 'pi' }
    const q = await m.prepare(CONFIGS, 'cfg-pass')
    if (!q.ok) throw new Error(q.message)
    // Asking the question is no press of Add.
    expect(retried).toEqual([])
    await m.add(q.token)
    expect(retried).toEqual([PI])
    // A token with no question asked is not one either.
    await m.add('f'.repeat(32))
    expect(retried).toEqual([PI])
    const did = m.list()[0].did
    expect((await m.check(did)).ok).toBe(true)
    expect(retried).toEqual([PI, PI])
    await m.check('0'.repeat(32))
    expect(retried).toEqual([PI, PI])
  })

  it('an Add\'s first connection says whether the config it is from keeps a password; nothing else is a first connection', async () => {
    const seen: Array<{ probe: boolean; o: LeaseOptions }> = []
    const ssh = new FakeSsh(linuxHost())
    ssh.signIn = { problem: () => null, lease: async (_t, _v, o) => { seen.push({ probe: ssh.calls.length === 0, o: o ?? {} }); return null }, retry: () => {}, close: async () => {} }
    const m = machines(ssh)
    const add = async (configId: string) => {
      const q = await m.prepare(CONFIGS, configId)
      if (!q.ok) throw new Error(q.message)
      expect((await m.add(q.token)).ok).toBe(true)
    }
    await add('cfg-key')
    expect(seen[0]).toEqual({ probe: true, o: { firstConnection: true } })
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.slice(1).every((x) => !x.probe && x.o.firstConnection === undefined && x.o.ownPassword === undefined)).toBe(true)
    seen.length = 0
    ssh.calls.length = 0
    await add('cfg-pass')
    expect(seen[0]).toEqual({ probe: true, o: { firstConnection: true, ownPassword: true } })
    // A Check is no first connection.
    seen.length = 0
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((x) => x.o.firstConnection === undefined)).toBe(true)
  })

  it('the Add list asks the sign-in about the config\'s own machine, so configs that keep different passwords say so', () => {
    const asked: Array<SshTarget | undefined> = []
    const ssh = new FakeSsh(linuxHost())
    ssh.signIn = { problem: (t) => { asked.push(t); return t ? 'two or more of its saved configs keep different passwords' : null }, lease: async () => null, retry: () => {}, close: async () => {} }
    const c = machines(ssh).candidates(CONFIGS)
    expect(c.find((x) => x.configId === 'cfg-pass')).toMatchObject({ addable: false, why: 'It signs in with a password, which the session helper cannot use from this app now: two or more of its saved configs keep different passwords.' })
    expect(asked).toEqual([{ host: 'pi.lan', port: 22, user: 'pi' }])
  })
})

describe('remote machines: a key with a passphrase, asked once for what the user started (the password sign-in recheck, F2)', () => {
  const PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
  const KEY_FILE = 'C:\\Users\\dev/.ssh/id_ed25519'
  const PASSPHRASE_PROMPT = `Enter passphrase for key '${KEY_FILE}': `
  const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
  const DENIED: FakeAnswer = { code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey).\r\n' }

  /** The app's real askpass server for a key config, its dialog answering
   *  without Keep, and a host whose every ssh asks for the key's passphrase
   *  (no agent): an ssh with no askpass, or one the askpass tells no, is
   *  refused; one given the passphrase goes on to the host's answer. `saved`
   *  is what the configs of that machine keep (none, or, as the second
   *  recheck's F1 has it, another config's password the app cannot use). */
  function passphraseHost(saved: SavedPassword = { none: true }, hostOver: Parameters<typeof linuxHost>[0] = {}) {
    let clock = 5_000_000
    const asked: RemoteSignInQuestion[] = []
    const broker = new AskpassBroker({
      platform: process.platform,
      program: () => PROGRAM,
      exists: () => true,
      password: () => saved,
      log: () => {},
      now: () => clock,
      ask: async (q) => { asked.push(q); return { answer: 'the passphrase', keep: false } },
    })
    const signedIn: string[] = []
    const ssh = new FakeSsh({
      ...linuxHost(hostOver),
      signIn: async (c) => {
        const token = c.env?.[ASKPASS_TOKEN_ENV]
        if (!token) return DENIED
        const reply = await broker.answer(`AICC-ASKPASS 1 ${token} ${hex(PASSPHRASE_PROMPT)}`)
        if (reply !== `ok ${hex('the passphrase')}\n`) return DENIED
        signedIn.push(c.script)
        return null
      },
    })
    ssh.signIn = broker
    return { broker, ssh, asked, signedIn, later: (ms: number) => { clock += ms } }
  }

  it('an Add asks once for all its ssh, and a Check later asks once for all of its own, with Keep unticked', async () => {
    const { broker, ssh, asked, signedIn, later } = passphraseHost()
    try {
      const m = machines(ssh)
      const q = await m.prepare(CONFIGS, 'cfg-key')
      if (!q.ok) throw new Error(q.message)
      const added = await m.add(q.token)
      expect(added.ok, added.message).toBe(true)
      // Every ssh of the Add signed in with the passphrase, and the user was asked once.
      expect(ssh.scripts().length).toBeGreaterThan(2)
      expect(signedIn).toEqual(ssh.scripts())
      expect(asked).toEqual([{ kind: 'passphrase', machine: 'dev@rocky.lan:22', subject: KEY_FILE, firstConnection: true }])
      // That ssh keeps the user's own sign-in methods and turns off only keyboard-interactive (F3), with accept-new on the first connection.
      const probe = ssh.calls[0].args
      expect(probe).toContain('KbdInteractiveAuthentication=no')
      expect(probe).toContain('BatchMode=no')
      expect(probe).toContain('StrictHostKeyChecking=accept-new')
      expect(probe.some((a) => a.startsWith('PreferredAuthentications='))).toBe(false)
      // Past that window: a Check is another press, asked once for all of its own ssh.
      later(ASKING_WINDOW_MS + 1)
      ssh.calls.length = 0
      signedIn.length = 0
      const checked = await m.check(m.list()[0].did)
      expect(checked.ok, checked.message).toBe(true)
      expect(ssh.scripts()).toContain('sweep')
      expect(signedIn).toEqual(ssh.scripts())
      expect(asked).toHaveLength(2)
      expect(asked[1]).toMatchObject({ kind: 'passphrase', firstConnection: false })
      // Past its window nothing of it is held: an automatic ssh asks nothing and signs in by key as before.
      later(ASKING_WINDOW_MS + 1)
      const auto = await runScript(ssh, { host: 'rocky.lan', port: 22, user: 'dev' }, 'version', [newNonce(), m.list()[0].did, m.installId(), HELPER.folder, HELPER.sha256])
      expect(auto.code).toBe(255)
      expect(sshFailure(auto)).toBe(KEY_SIGN_IN_REFUSED)
      expect(asked).toHaveLength(2)
    } finally {
      await broker.close()
    }
  })

  // An Add from a key config whose
  // key has a passphrase, on a machine where another config keeps a password
  // the app cannot use. Its probe is a first connection and was asked for the
  // passphrase; its install was not, and ran with key sign-in only (the
  // machine was held to it), so the key could not load and the Add failed
  // after the user had answered. Such a machine is not held back.
  it('an Add from a key config with a passphrase, on a machine where another config keeps a password the app cannot use, asks once and every ssh of it signs in with that passphrase; so does a Check later', async () => {
    for (const saved of [{ problem: ASKPASS_TEXT.unreadable }, { problem: ASKPASS_TEXT.differ }, { password: 'x'.repeat(1025) }] satisfies SavedPassword[]) {
      const { broker, ssh, asked, signedIn, later } = passphraseHost(saved)
      try {
        const m = machines(ssh)
        const q = await m.prepare(CONFIGS, 'cfg-key')
        if (!q.ok) throw new Error(q.message)
        const added = await m.add(q.token)
        expect(added.ok, added.message).toBe(true)
        expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'setup'])
        // The probe is the first connection; every later step is not, and each got the passphrase with no second dialog.
        expect(signedIn).toEqual(ssh.scripts())
        expect(asked).toEqual([{ kind: 'passphrase', machine: 'dev@rocky.lan:22', subject: KEY_FILE, firstConnection: true }])
        for (const call of ssh.calls) expect(call.args).toContain('BatchMode=no')
        // A Check later is another press: asked once for all its ssh.
        later(ASKING_WINDOW_MS + 1)
        ssh.calls.length = 0
        signedIn.length = 0
        const checked = await m.check(m.list()[0].did)
        expect(checked.ok, checked.message).toBe(true)
        expect(signedIn).toEqual(ssh.scripts())
        expect(asked).toHaveLength(2)
        expect(asked[1]).toMatchObject({ kind: 'passphrase', firstConnection: false })
      } finally {
        await broker.close()
      }
    }
  })

  it('an Add from that key config that fails after its probe cleans up over ssh that sign in with the same passphrase, asked once', async () => {
    const { broker, ssh, asked, signedIn } = passphraseHost({ problem: ASKPASS_TEXT.unreadable }, { install: (c) => ({ stdout: result(c.values[0], { hash: 'b'.repeat(64) }) }) })
    try {
      const m = machines(ssh)
      const q = await m.prepare(CONFIGS, 'cfg-key')
      if (!q.ok) throw new Error(q.message)
      const r = await m.add(q.token)
      expect(r).toEqual({ ok: false, message: MACHINE_TEXT.hashMismatch('b'.repeat(64)) })
      expect(ssh.scripts()).toEqual(['probe', 'install', 'discard', 'remove'])
      expect(signedIn).toEqual(ssh.scripts())
      expect(asked).toHaveLength(1)
      expect(m.list()).toEqual([])
    } finally {
      await broker.close()
    }
  })

  // The recheck at the lane merge, F5: a Remove is the user's own press too.
  // Past the Add's window it got key sign-in only, so its list failed with
  // "could not be reached", and Remove anyway forgot the machine and left
  // ~/.aicc there.
  it('a Remove past the Add\'s window asks once, and its list and remove ssh both sign in with that passphrase', async () => {
    const { broker, ssh, asked, signedIn, later } = passphraseHost()
    try {
      const m = machines(ssh)
      const q = await m.prepare(CONFIGS, 'cfg-key')
      if (!q.ok) throw new Error(q.message)
      const added = await m.add(q.token)
      expect(added.ok, added.message).toBe(true)
      expect(asked).toHaveLength(1)
      later(ASKING_WINDOW_MS + 1)
      ssh.calls.length = 0
      signedIn.length = 0
      const removed = await m.remove(m.list()[0].did)
      expect(removed.ok, removed.message).toBe(true)
      expect(removed.message).toBe('Removed the session helper from Rocky (dev@rocky.lan:22).')
      expect(ssh.scripts()).toEqual(['list', 'remove'])
      expect(signedIn).toEqual(['list', 'remove'])
      expect(asked).toHaveLength(2)
      expect(asked[1]).toEqual({ kind: 'passphrase', machine: 'dev@rocky.lan:22', subject: KEY_FILE, firstConnection: false })
      expect(m.list()).toEqual([])
    } finally {
      await broker.close()
    }
  })
})

// At the unit level: its first dispatch
// went red here (the automatic ssh after a refused Check got an askpass and
// a dialog for a password, within the asking window that Check opened).
describe('remote machines: a saved password the machine refuses (the password sign-in live check)', () => {
  const PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
  const PI: SshTarget = { host: 'pi.lan', port: 22, user: 'pi' }
  const PROMPT = "pi@pi.lan's password: "
  const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
  const DENIED: FakeAnswer = { code: 255, stderr: 'pi@pi.lan: Permission denied (password).\r\n' }

  /** The app's real askpass server for the Pi's password config (it keeps
   *  `saved`), whose dialog keeps a passphrase and answers no password, and
   *  a host that takes `right` and no key: an ssh with no askpass is
   *  refused; one whose askpass gives `right` at ssh's own password prompt
   *  goes on to the host's answer. */
  function passwordHost(right: string) {
    let clock = 7_000_000
    let saved = right
    const asked: RemoteSignInQuestion[] = []
    const broker = new AskpassBroker({
      platform: process.platform,
      program: () => PROGRAM,
      exists: () => true,
      password: () => ({ password: saved }),
      log: () => {},
      now: () => clock,
      ask: async (q) => { asked.push(q); return q.kind === 'passphrase' ? { answer: 'a kept passphrase', keep: true } : null },
    })
    const ssh = new FakeSsh({
      ...linuxHost(),
      signIn: async (c) => {
        const token = c.env?.[ASKPASS_TOKEN_ENV]
        if (!token) return DENIED
        const reply = await broker.answer(`AICC-ASKPASS 1 ${token} ${hex(PROMPT)}`)
        return reply === `ok ${hex(right)}\n` ? null : DENIED
      },
    })
    ssh.signIn = broker
    return { broker, ssh, asked, save: (p: string) => { saved = p }, later: (ms: number) => { clock += ms } }
  }

  it('Check says it did not take it; an automatic ssh within the window that Check opened, and past it with a passphrase kept, signs in by key exactly as before, asks nothing and says why; the next Check tries it again, and the right one signs in', async () => {
    const { broker, ssh, asked, save, later } = passwordHost('the right password')
    try {
      const m = machines(ssh)
      const q = await m.prepare(CONFIGS, 'cfg-pass')
      if (!q.ok) throw new Error(q.message)
      const added = await m.add(q.token)
      expect(added.ok, added.message).toBe(true)
      const did = m.list()[0].did
      later(ASKING_WINDOW_MS + 1)
      save('a wrong password')
      const wrong = await m.check(did)
      expect(wrong.ok).toBe(false)
      expect(wrong.message).toContain(ASKPASS_TEXT.passwordRefused)
      // What an automatic step's ssh (an exec of the helper's version) was before 2.1.3-beta.26.
      const values = [newNonce(), did, m.installId(), HELPER.folder, HELPER.sha256]
      const plain = new FakeSsh({ answer: () => ({ code: 0 }) })
      await runScript(plain, PI, 'version', values)
      expect(plain.calls[0].args).toContain('BatchMode=yes')
      const automatic = async (when: string) => {
        ssh.calls.length = 0
        const auto = await runScript(ssh, PI, 'version', values)
        expect(ssh.calls[0].args, when).toEqual(plain.calls[0].args)
        expect(ssh.calls[0].env, when).toEqual(plain.calls[0].env)
        expect(auto.code, when).toBe(255)
        expect(sshFailure(auto), when).toBe(ASKPASS_TEXT.notSent(ASKPASS_TEXT.refusedBefore))
      }
      await automatic('within the window the Check opened')
      // A key passphrase the user kept for the run, at a tab they opened on another machine.
      const ROCKY: SshTarget = { host: 'rocky.lan', port: 22, user: 'dev' }
      broker.asking(ROCKY)
      const tab = await broker.lease(ROCKY, [9, 5])
      if (tab === null || 'keyOnly' in tab) throw new Error('the tab got no askpass')
      expect(await broker.answer(`AICC-ASKPASS 1 ${tab.env[ASKPASS_TOKEN_ENV]} ${hex("Enter passphrase for key 'id_ed25519': ")}`)).toBe(`ok ${hex('a kept passphrase')}\n`)
      tab.end({ code: 0, stderr: '' })
      later(ASKING_WINDOW_MS + 1)
      await automatic('past that window, with a passphrase kept for the run')
      expect(asked.map((x) => x.kind)).toEqual(['passphrase'])
      // The user's next Check sends it again: refused again.
      const again = await m.check(did)
      expect(again.ok).toBe(false)
      expect(again.message).toContain(ASKPASS_TEXT.passwordRefused)
      save('the right password')
      const right = await m.check(did)
      expect(right.ok, right.message).toBe(true)
      expect(asked.map((x) => x.kind)).toEqual(['passphrase'])
    } finally {
      await broker.close()
    }
  })

  // The recheck at the lane merge, F5: a Remove opens the asking window
  // (asking), not a retry, so a saved password the machine refused stays held
  // back: the Remove's ssh signs in by key as before and sends it no more.
  it('a Remove after the machine refused its saved password does not send it again, and says why', async () => {
    const { broker, ssh, asked, save, later } = passwordHost('the right password')
    try {
      const m = machines(ssh)
      const q = await m.prepare(CONFIGS, 'cfg-pass')
      if (!q.ok) throw new Error(q.message)
      expect((await m.add(q.token)).ok).toBe(true)
      const did = m.list()[0].did
      later(ASKING_WINDOW_MS + 1)
      save('a wrong password')
      expect((await m.check(did)).message).toContain(ASKPASS_TEXT.passwordRefused)
      later(ASKING_WINDOW_MS + 1)
      ssh.calls.length = 0
      const removed = await m.remove(did)
      expect(removed).toMatchObject({ ok: false, notAnswering: true })
      expect(removed.message).toContain(`could not be reached: ${ASKPASS_TEXT.notSent(ASKPASS_TEXT.refusedBefore)}.`)
      expect(removed.message).not.toContain(ASKPASS_TEXT.passwordRefused)
      expect(ssh.scripts()).toEqual(['list'])
      expect(ssh.calls[0].args).toContain('BatchMode=yes')
      expect(ssh.calls[0].env?.[ASKPASS_TOKEN_ENV]).toBeUndefined()
      expect(asked).toEqual([])
      expect(m.list().map((x) => x.did)).toEqual([did])
    } finally {
      await broker.close()
    }
  })
})

describe('remote machines: nothing is uploaded without a yes', () => {
  it('Add with no token, a made-up token or a used token starts no ssh at all', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    // 2.1.3-beta.32 (plan D57): with its code, Question expired.
    expect(await m.add(undefined)).toEqual({ ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' })
    expect(await m.add('f'.repeat(32))).toEqual({ ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' })
    const q = await m.prepare(CONFIGS, 'cfg-key')
    expect(q.ok).toBe(true)
    // The question names the file's size and hash and where it goes (the
    // lines under its card's Details), and starts nothing.
    if (q.ok) expect(q.details[2]).toContain(`SHA-256 ${SHA.slice(0, 12)}`)
    if (q.ok) expect(q.details[0].startsWith('One file into ~/.aicc in your account there: ')).toBe(true)
    // Its card names the account, host and port, as Remove does: two saved
    // configs for one host differ by account (the beta.17 release smoke).
    if (q.ok) expect(q.target).toBe('dev@rocky.lan:22')
    expect(q).not.toHaveProperty('text')
    expect(ssh.calls).toHaveLength(0)
    if (!q.ok) return
    await m.add(q.token)
    const n = ssh.calls.length
    expect(n).toBeGreaterThan(0)
    expect(await m.add(q.token)).toEqual({ ok: false, message: MACHINE_TEXT.noConsent, messageCode: 'question-expired' })
    expect(ssh.calls).toHaveLength(n)
  })

  it('a config that cannot be added gets no question', async () => {
    const m = machines(new FakeSsh(linuxHost()))
    expect((await m.prepare(CONFIGS, 'cfg-pass')).ok).toBe(false)
    expect((await m.prepare(CONFIGS, 'nope')).ok).toBe(false)
  })
})

describe('remote machines: Add', () => {
  it('probes, uploads by standard input, compares the hash with the manifest, commits, then version and self-test, and keeps a checked record', async () => {
    const ssh = new FakeSsh(linuxHost())
    const store = memoryStore()
    const m = machines(ssh, store)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r.ok).toBe(true)
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'setup'])
    // The first connection takes a host key it does not know yet; later ones do not.
    expect(ssh.calls[0].args).toContain('StrictHostKeyChecking=accept-new')
    expect(ssh.calls[3].args).toContain('StrictHostKeyChecking=yes')
    // The file goes on standard input, exactly its bytes; its size is a value.
    const install = ssh.calls[1]
    expect(install.stdin.equals(BYTES)).toBe(true)
    expect(install.values[3]).toBe('4096')
    // commit names the install's nonce and the version-hash folder.
    expect(ssh.calls[2].values.slice(3)).toEqual([HELPER.folder, install.values[0]])
    const [rec] = m.list()
    expect(rec).toMatchObject({ host: 'rocky.lan', port: 22, user: 'dev', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.npm-global/bin/claude', path: '/home/dev/.npm-global/bin:/usr/bin:/bin', helper: { version: '0.1.0', sha256: SHA, folder: HELPER.folder }, check: { ok: true } })
    // Every exec of the machine names the same device id and this install's id.
    const did = rec.did
    expect(ssh.calls.every((c) => c.values[1] === did && c.values[2] === m.installId())).toBe(true)
    expect(m.candidates(CONFIGS)[0]).toMatchObject({ addable: false, why: 'Added already.', whyCode: 'added-already' })
  })

  it('a hash that is not the manifest\'s stops the Add: the upload is removed, then the folder the Add made, and nothing is kept', async () => {
    const ssh = new FakeSsh(linuxHost({ install: (c) => ({ stdout: result(c.values[0], { hash: 'b'.repeat(64) }) }) }))
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r).toEqual({ ok: false, message: MACHINE_TEXT.hashMismatch('b'.repeat(64)) })
    expect(ssh.scripts()).toEqual(['probe', 'install', 'discard', 'remove'])
    // discard names the upload's own nonce.
    expect(ssh.calls[2].values[3]).toBe(ssh.calls[1].values[0])
    expect(m.list()).toEqual([])
  })

  it('a host with no hash tool gets nothing kept either', async () => {
    const ssh = new FakeSsh(linuxHost({ install: (c) => ({ stdout: result(c.values[0], { hash: 'none' }) }) }))
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect(await m.add(q.token)).toEqual({ ok: false, message: MACHINE_TEXT.noHashTool })
    expect(ssh.scripts()).toEqual(['probe', 'install', 'discard', 'remove'])
    expect(m.list()).toEqual([])
  })

  // 2.1.3-beta.38 (the remote cutover): its tabs took the usual path until then; now they start nothing (Not checked, Check).
  it('a failed self-test leaves the machine added but not checked, and its tabs start nothing', async () => {
    const ssh = new FakeSsh(linuxHost({ selftest: (c) => ({ code: 1, stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\nAICC-RESULT ${c.values[0]} {"ok":false,"helper":"0.1.0","checks":[{"name":"pty","ok":false}]}\n` }) }))
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/not checked/)
    const [rec] = m.list()
    expect(rec.check).toMatchObject({ ok: false, detail: 'its self-test failed (pty)' })
    const route = routeSshTab({ platform: 'win32', ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }, shellOnly: false, machine: m.findByTarget({ host: 'rocky.lan', port: 22, username: 'dev' }), bundledSha256: () => SHA })
    expect(route).toEqual({ via: 'nothing', reason: 'notChecked', why: ROUTE_WHY.notChecked, step: HELPER_ONLY_STEP.notChecked })
  })

  // 2.1.3-beta.29 (plan step L4.1): a Mac has a row now; a build that carries no file for it refuses it.
  it('a machine whose row this build carries no file for is not used, and nothing is uploaded to it', async () => {
    const ssh = new FakeSsh(linuxHost({ probe: (c) => ({ stdout: result(c.values[0], { os: 'Darwin', arch: 'arm64', home: '/Users/n', shell: '/bin/zsh', path: '/usr/bin' }) }) }))
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect(await m.add(q.token)).toEqual({ ok: false, message: MACHINE_TEXT.noArchHelper('Mac, Apple silicon') })
    expect(ssh.scripts()).toEqual(['probe'])
  })

  it('a refused key sign-in says so and uploads nothing', async () => {
    const ssh = new FakeSsh(linuxHost({ probe: () => ({ code: 255, stderr: 'dev@rocky.lan: Permission denied (publickey).' }) }))
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/key sign-in/)
    expect(ssh.scripts()).toEqual(['probe'])
  })
})

describe('remote machines: Remove', () => {
  async function added() {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    ssh.calls.length = 0
    return { ssh, m, did: m.list()[0].did }
  }

  it('is refused while a tab runs through the helper there, with no ssh started', async () => {
    const { ssh, m, did } = await added()
    inUse = 2
    expect(await m.remove(did)).toEqual({ ok: false, message: MACHINE_TEXT.inUse(2) })
    expect(ssh.calls).toHaveLength(0)
    expect(m.list()).toHaveLength(1)
  })

  it('is refused while the helper there still lists a session', async () => {
    const { ssh, m, did } = await added()
    ssh.host = linuxHost({ list: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n{"v":1,"sessions":[{"v":1,"session":"rm0123456789abcdef0123456789abcd","label":"tab","pid":4242,"endpoint":"/tmp/aicc-1000/rm0123456789abcdef0123456789abcd-0123456789abcdef.sock","nonce":"${'c'.repeat(32)}","helper":"0.1.0","started":1,"away":120,"attached":false,"child":"running","code":null}],"removed":0,"skipped":0}\n` }) })
    expect(await m.remove(did)).toEqual({ ok: false, message: MACHINE_TEXT.holds(1) })
    expect(ssh.scripts()).toEqual(['list'])
    expect(m.list()).toHaveLength(1)
  })

  // 2.1.3-beta.19 section 1.2: closing the tab lets go of a session kept until
  // it is ended, and no clock ends it, so the refusal names End on the card.
  it('is refused while the helper there lists a session kept until it is ended, naming End on the card', async () => {
    const { ssh, m, did } = await added()
    ssh.host = linuxHost({ list: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n{"v":1,"sessions":[{"v":1,"session":"rm0123456789abcdef0123456789abcd","label":"tab","pid":4242,"endpoint":"/tmp/aicc-1000/rm0123456789abcdef0123456789abcd-0123456789abcdef.sock","nonce":"${'c'.repeat(32)}","helper":"0.1.0","started":1,"away":null,"lifetime":"until-ended","attached":false,"child":"running","code":null}],"removed":0,"skipped":0}\n` }) })
    expect(await m.remove(did)).toEqual({
      ok: false,
      message: 'The session helper on this machine still holds a session. End it first: a session kept until it is ended is listed on this machine\'s card, with End; a plain SSH tab\'s ends when you close the tab, or two minutes after a lost connection.',
    })
    expect(ssh.scripts()).toEqual(['list'])
    expect(m.list()).toHaveLength(1)
    expect(MACHINE_TEXT.holds(2)).toBe('The session helper on this machine still holds 2 sessions. End them first: a session kept until it is ended is listed on this machine\'s card, with End; a plain SSH tab\'s ends when you close the tab, or two minutes after a lost connection.')
  })

  it('lists, then runs the one removal script with this machine\'s device id and this install\'s id, and forgets it', async () => {
    const { ssh, m, did } = await added()
    const r = await m.remove(did)
    // Named as its card names it: the label, then user@host:port (2.1.3-beta.19 release smoke).
    expect(r).toEqual({ ok: true, message: 'Removed the session helper from Rocky (dev@rocky.lan:22).' })
    expect(ssh.scripts()).toEqual(['list', 'remove'])
    expect(ssh.calls[1].values.slice(1)).toEqual([did, m.installId()])
    expect(m.list()).toEqual([])
  })

  it('a removal the host refuses (another install\'s folder) keeps the record and says why', async () => {
    const { ssh, m, did } = await added()
    ssh.host = linuxHost({ remove: (c) => ({ stdout: result(c.values[0], {}, 'refused not-this-install') }) })
    const r = await m.remove(did)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/another install/)
    // It answered: the card does not ask the not-answering question (2.1.3-beta.20 section 5).
    expect(r.notAnswering).toBeUndefined()
    expect(m.list()).toHaveLength(1)
  })

  // 2.1.3-beta.20 section 5 (frame 4): a machine that does not answer is
  // marked so, and its card asks again in the not-answering words, with
  // Remove anyway (forget). Nothing is removed and the record is kept.
  it('a machine that does not answer: marked notAnswering, nothing removed, the record kept', async () => {
    const { ssh, m, did } = await added()
    ssh.host = linuxHost({ list: () => ({ stdout: '', stderr: 'ssh: connect to host rocky.lan port 22: Connection timed out', code: 255 }) })
    const r = await m.remove(did)
    expect(r.ok).toBe(false)
    expect(r.notAnswering).toBe(true)
    expect(r.message).toMatch(/^rocky\.lan could not be reached: /)
    expect(ssh.scripts()).toEqual(['list'])
    expect(m.list()).toHaveLength(1)
  })

  it('a device id that breaks its pattern starts nothing', async () => {
    const { ssh, m } = await added()
    expect((await m.remove('../x')).ok).toBe(false)
    expect((await m.remove('')).ok).toBe(false)
    expect((await m.check('ABC')).ok).toBe(false)
    expect(ssh.calls).toHaveLength(0)
  })
})

describe('remote machines: Check', () => {
  it('runs probe, version and self-test again, uploading nothing while the machine has this helper', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    ssh.calls.length = 0
    const r = await m.check(m.list()[0].did)
    expect(r.ok).toBe(true)
    // 2.1.3-beta.18 (plan section 3.2): last, the session folders whose holder is gone.
    expect(ssh.scripts()).toEqual(['probe', 'version', 'selftest', 'sweep', 'setup'])
    expect(ssh.calls[3].values.slice(1)).toEqual([m.list()[0].did, m.installId(), HELPER.folder, SHA])
  })

  // 2.1.3-beta.25: named, per folder. The owner's rule
  // (#442): a removal on a machine may be silent in a beta, never at stable.
  it('names each session folder its sweep removed (one log line each, and one sentence with their size in its answer) and each it kept (a log line only); a sweep that fails changes nothing of its answer', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    // Add sweeps nothing: a machine just added has no session.
    expect(ssh.scripts()).not.toContain('sweep')
    const did = m.list()[0].did
    const [A, B, K] = [`rm${'a'.repeat(30)}`, `rm${'b'.repeat(30)}`, `rm${'c'.repeat(30)}`]
    const swept = (lines: Record<string, string>) => (c: ExecCall): FakeAnswer => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${result(c.values[0], lines)}` })
    const passed = 'Rocky (dev@rocky.lan:22) passed its check.'
    const removedA = `[remote-helper] rocky.lan: removed the session folder sessions/${A} (3072 bytes); its session has ended`
    const keptK = `[remote-helper] rocky.lan: kept the session folder sessions/${K}; its session is still running there`
    const cases: Array<[(c: ExecCall) => FakeAnswer, string, string[]]> = [
      [swept({ 'sessions-removed': `${A}:3072 ${B}:2048`, 'sessions-kept': K }), `${passed} Removed the files of 2 ended sessions there (5 KB).`, [removedA, `[remote-helper] rocky.lan: removed the session folder sessions/${B} (2048 bytes); its session has ended`, keptK]],
      [swept({ 'sessions-removed': `${A}:3072`, 'sessions-kept': '' }), `${passed} Removed the files of an ended session there (3 KB).`, [removedA]],
      [swept({ 'sessions-removed': '', 'sessions-kept': K }), passed, [keptK]],
      [swept({ 'sessions-removed': '', 'sessions-kept': '' }), passed, []],
      [(c) => ({ stdout: result(c.values[0], {}, 'refused sessions-folder-not-private') }), passed, ['[remote-helper] rocky.lan: its session folders were not checked (the sessions folder there is not a private folder of yours)']],
      [() => ({ code: 255, stderr: 'Connection reset' }), passed, ['[remote-helper] rocky.lan: its session folders were not checked (ssh could not connect to it)']],
      [() => ({ code: 0, stdout: 'nothing marked' }), passed, ['[remote-helper] rocky.lan: its session folders were not checked (no answer)']],
      // The review of #475, from here on. One byte is said as one byte.
      [swept({ 'sessions-removed': `${A}:1`, 'sessions-kept': '' }), `${passed} Removed the files of an ended session there (1 KB).`, [`[remote-helper] rocky.lan: removed the session folder sessions/${A} (1 byte); its session has ended`]],
      // A refusal after the helper lines comes before the session folders' loop: they were not checked.
      [(c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${result(c.values[0], { 'helpers-removed': '', 'helpers-kept': '' }, 'refused sessions-folder-not-private')}` }), passed, ['[remote-helper] rocky.lan: its session folders were not checked (the sessions folder there is not a private folder of yours)']],
      // The launcher's hash check failed, so the script ran nothing.
      [(c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} mismatch ${'b'.repeat(64)}\n` }), passed, ['[remote-helper] rocky.lan: its session folders were not checked (no answer)']],
      // The link dropped after the helper lines: the session folders' loop may have run on the machine.
      [(c) => ({ code: 255, stderr: 'Connection reset', stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\nAICC-RESULT ${c.values[0]} helpers-removed\nAICC-RESULT ${c.values[0]} helpers-kept\n` }), passed, ['[remote-helper] rocky.lan: its answer ended before it named the session folders it went through (ssh could not connect to it); any it removed are not named']],
      // The whole answer came, then ssh failed: every folder is named, and nothing says the answer was cut.
      [(c) => ({ code: 255, stderr: 'Connection reset', stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${result(c.values[0], { 'sessions-removed': `${A}:3072`, 'sessions-kept': '' })}` }), `${passed} Removed the files of an ended session there (3 KB).`, [removedA]],
    ]
    for (const [sweep, message, said] of cases) {
      ssh.host = linuxHost({ sweep })
      logs = []
      expect(await m.check(did)).toEqual({ ok: true, message })
      expect(logs.filter((l) => l.includes('rocky.lan: '))).toEqual(said)
    }
  })

  // The review of #475: a well-formed word past the most one Check names is
  // more than the app names, not a word it does not read.
  it('names at most as many folders of each kind as one Check removes, and counts well-formed words past that as more, not as words it does not read', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const sids = Array.from({ length: SWEEP_SESSIONS_MAX + 2 }, (_, i) => `rm${String(i).padStart(30, '0')}`)
    const copies = Array.from({ length: 65 }, (_, i) => `0.0.${i}-${'e'.repeat(12)}`)
    ssh.host = linuxHost({ sweep: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${result(c.values[0], { 'helpers-removed': '', 'helpers-kept': copies.join(' '), 'sessions-removed': '', 'sessions-kept': sids.join(' ') })}` }) })
    logs = []
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(logs.filter((l) => l.includes('rocky.lan: its answer'))).toEqual([
      '[remote-helper] rocky.lan: its answer listed 1 more earlier helper folder(s) than this app names from one Check',
      '[remote-helper] rocky.lan: its answer listed 2 more session folder(s) than this app names from one Check',
    ])
    expect(logs.filter((l) => l.includes(': kept the session folder sessions/'))).toHaveLength(SWEEP_SESSIONS_MAX)
    expect(logs.filter((l) => l.includes(': kept the earlier session helper folder helper/'))).toHaveLength(64)
  })

  it('reads the session folders its sweep names strictly: a word that is not a session id\'s name with a plain size is never named, only counted in the log', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const [A, K] = [`rm${'a'.repeat(30)}`, `rm${'c'.repeat(30)}`]
    ssh.host = linuxHost({ sweep: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${result(c.values[0], { 'sessions-removed': `../../etc:1 ${A}:12x short:5 _${'a'.repeat(9)}:5 ${A}:4096`, 'sessions-kept': `x;rm ${K}/.. ${K}` })}` }) })
    logs = []
    expect(await m.check(m.list()[0].did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of an ended session there (4 KB).' })
    expect(logs.filter((l) => l.includes('session folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the session folder sessions/${A} (4096 bytes); its session has ended`,
      `[remote-helper] rocky.lan: kept the session folder sessions/${K}; its session is still running there`,
      '[remote-helper] rocky.lan: its answer named 6 session folder(s) in a form this app does not read',
    ])
  })

  it('a machine holding another helper than this build\'s (after an update) reads not checked on its card, with the line that Check updates it', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const at = m.list()[0].check.at
    expect(m.views(() => SHA)[0]).toMatchObject({ checked: true, lastCheck: { at, ok: true } })
    // PR 763 fix round 9: the card's name, for its Remove question, is the
    // notices' (machineName): its label, then user@host:port. Red on 38e0edcb.
    expect(m.views(() => SHA)[0].name).toBe('Rocky (dev@rocky.lan:22)')
    expect(m.views(() => 'b'.repeat(64))[0]).toMatchObject({ checked: false, lastCheck: { at, ok: false, detail: REMOTE_OTHER_HELPER } })
    // A build with no Linux helper: nothing to compare with (the page says the build has none).
    expect(m.views(() => null)[0]).toMatchObject({ checked: true })
    // 2.1.3-beta.32 (lane L15): its tabs wait for the update a
    // tab's start runs there (route otherHelper), no longer the usual path until Check.
    expect(routeSshTab({ platform: 'win32', ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }, shellOnly: false, machine: m.list()[0], bundledSha256: () => 'b'.repeat(64) })).toMatchObject({ via: 'helper', otherHelper: true })
    // The compare is by the file's SHA-256: here the machine's helper and the
    // build's are both 0.1.0, so neither line may claim another version.
    expect(m.list()[0].helper.version).toBe('0.1.0')
    expect(`${REMOTE_OTHER_HELPER} | ${ROUTE_WHY.oldHelper}`).not.toMatch(/version/i)
  })

  it('Check on a machine holding another helper installs this build\'s first (probe, install, commit, version, self-test), and the record takes its version, hash and folder', async () => {
    const NEW_SHA = 'c'.repeat(64)
    const NEW: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.2.0', sha256: NEW_SHA, size: 4096, folder: `0.2.0-${NEW_SHA.slice(0, 12)}` }
    let bundled = HELPER
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh, memoryStore(), () => bundled)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    // An update: the app now carries 0.2.0.
    bundled = NEW
    ssh.calls.length = 0
    ssh.host = linuxHost({
      install: (c) => ({ stdout: result(c.values[0], { hash: NEW_SHA }) }),
      version: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${NEW_SHA}\naicc-helper 0.2.0\n` }),
    })
    const r = await m.check(m.list()[0].did)
    expect(r.ok).toBe(true)
    // Then the sweep (2.1.3-beta.18 section 3.2), through the helper just put in place,
    // and (2.1.3-beta.32, plan D34) the tools mode of that 0.2.0 helper.
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'sweep', 'tools', 'setup'])
    expect(ssh.calls[2].values.slice(3)).toEqual([NEW.folder, ssh.calls[1].values[0]])
    expect(ssh.calls[3].values.slice(3)).toEqual([NEW.folder, NEW_SHA])
    expect(ssh.calls[5].values.slice(3)).toEqual([NEW.folder, NEW_SHA])
    expect(m.list()[0].helper).toEqual({ path: 'linux-x64/aicc-helper', version: '0.2.0', sha256: NEW_SHA, folder: NEW.folder })
    expect(m.views(() => NEW_SHA)[0]).toMatchObject({ checked: true, helperVersion: '0.2.0' })
  })

  // 2.1.3-beta.19 (the host lines after an update: helper/0.1.0-<earlier hash>
  // stayed beside this build's folder until Remove); per folder and named from
  // 2.1.3-beta.24 (the owner, 2026-11-26: "This needs to
  // not be something that happens silently in the final version"). A kept
  // session runs the helper its launch named, so an earlier folder that a held
  // session's own files name stays, and one no held session names goes at the
  // same Check. The Check's answer names what it removed, with the size, and
  // what it kept; the log has one line for each folder.
  it('after an update, the earlier folder a held session\'s files name stays and an older one that none names goes, both named in the answer and one log line each; the first goes, named, at a Check after its session ends; this build\'s folder, sessions/, store/ and the owner stay; Remove still takes everything', async () => {
    const NEW_SHA = 'c'.repeat(64)
    const NEW: BundledHostHelper = { ...HELPER, version: '0.2.0', sha256: NEW_SHA, folder: `0.2.0-${NEW_SHA.slice(0, 12)}` }
    const OLDER = `0.0.9-${'d'.repeat(12)}`
    let bundled = HELPER
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh, memoryStore(), () => bundled)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const did = m.list()[0].did
    const SID = 'rm0123456789abcdef0123456789abcd'
    // The kept session's own files, as its launch by the first build wrote them.
    const files = launchFiles(m.list()[0], SID)
    // The machine: this install's marker, the first build's helper (1.2 MB)
    // and an older build's (2 MB), the kept session (its record, and its
    // settings.json and mcp.json, which name the first build's helper), the
    // store's lock, a staging folder an upload left, and a folder of a name
    // no helper folder has.
    const tree = new DeviceTree(['owner', `helper/${HELPER.folder}/aicc-helper`, `helper/${OLDER}/aicc-helper`, 'helper/.new-0123abcd/aicc-helper', 'helper/notes_1/', 'sessions/', `sessions/${SID}/settings.json`, `sessions/${SID}/mcp.json`, 'store/', 'store/.lock', `store/${SID}.json`], {
      [`helper/${HELPER.folder}/aicc-helper`]: 'x'.repeat(1_258_291),
      [`helper/${OLDER}/aicc-helper`]: 'x'.repeat(2_097_152),
      [`sessions/${SID}/settings.json`]: files.settings,
      [`sessions/${SID}/mcp.json`]: files.mcp,
    })
    const updated = linuxHost({
      install: (c) => ({ stdout: result(c.values[0], { hash: NEW_SHA }) }),
      version: (c) => ({ stdout: `AICC-HASH ${c.values[0]} ok ${NEW_SHA}\naicc-helper 0.2.0\n` }),
    })
    ssh.host = { answer: (c) => tree.answer(c) ?? updated.answer(c) }
    bundled = NEW
    // The update's Check, while the kept session's holder has its record.
    ssh.calls.length = 0
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check. Removed 1 earlier copy of the session helper there (2.0 MB). Kept 1 earlier copy that a session kept there may still use; a Check after that session ends removes it.' })
    // No exec of its own: the clean-up is the Check's own sweep, over the Check's connection
    // (then, 2.1.3-beta.32 plan D34, the 0.2.0 helper's tools mode).
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'sweep', 'tools', 'setup'])
    expect(tree.names('helper')).toEqual(['.new-0123abcd', HELPER.folder, NEW.folder, 'notes_1'])
    expect(tree.names(`sessions/${SID}`)).toEqual(['mcp.json', 'settings.json'])
    expect(logs.filter((l) => l.includes('helper folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the earlier session helper folder helper/${OLDER} (2097152 bytes); no session kept there uses it`,
      `[remote-helper] rocky.lan: kept the earlier session helper folder helper/${HELPER.folder}; a session kept there may still use it`,
    ])
    // Its holder ends (list mode drops its record); the next Check finds none.
    tree.paths.delete(`store/${SID}.json`)
    ssh.calls.length = 0
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: `Rocky (dev@rocky.lan:22) passed its check. Removed 1 earlier copy of the session helper there (1.2 MB). Removed the files of an ended session there (${sizeText(Buffer.byteLength(files.settings) + Buffer.byteLength(files.mcp))}).` })
    expect(ssh.scripts()).toEqual(['probe', 'version', 'selftest', 'sweep', 'tools', 'setup'])
    expect(ssh.calls[3].values.slice(3)).toEqual([NEW.folder, NEW_SHA])
    expect(tree.names('helper')).toEqual(['.new-0123abcd', NEW.folder, 'notes_1'])
    expect(tree.names('')).toEqual(['helper', 'owner', 'sessions', 'store'])
    expect(tree.names('store')).toEqual(['.lock'])
    // The ended session's folder goes at that Check too, named.
    expect(logs.filter((l) => l.includes('folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the earlier session helper folder helper/${HELPER.folder} (1258291 bytes); no session kept there uses it`,
      `[remote-helper] rocky.lan: removed the session folder sessions/${SID} (${Buffer.byteLength(files.settings) + Buffer.byteLength(files.mcp)} bytes); its session has ended`,
    ])
    // A Check with nothing earlier left removes nothing, says nothing of it and logs no helper line.
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check.' })
    expect(tree.names('helper')).toEqual(['.new-0123abcd', NEW.folder, 'notes_1'])
    expect(logs.filter((l) => l.includes('folder'))).toEqual([])
    // Remove still takes everything.
    ssh.calls.length = 0
    expect((await m.remove(did)).ok).toBe(true)
    expect(ssh.scripts()).toEqual(['list', 'remove'])
    expect([...tree.paths]).toEqual([])
    expect(m.list()).toEqual([])
  })

  it('a home folder that changed stops the machine until it is added again', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    ssh.host = linuxHost({ probe: (c) => ({ stdout: result(c.values[0], { os: 'Linux', arch: 'x86_64', home: '/srv/other', shell: '/bin/bash', path: '/usr/bin' }) }) })
    const r = await m.check(m.list()[0].did)
    expect(r.ok).toBe(false)
    expect(m.list()[0].check.ok).toBe(false)
  })

  // 2.1.3-beta.29 (plan step L4.10): the launcher's first checks (scripts.ts
  // EXISTING, at the start of LAUNCH) refuse before it prints its hash line,
  // in the script's own words. On the macOS legs' folder check, an access list
  // on ~/.aicc was refused that way, and the Check said the helper file there
  // had not passed its hash check (no answer). The same line refuses a Linux
  // ~/.aicc that is not private, so both systems are checked here.
  const MAC: BundledHostHelper = { ...HELPER, id: 'darwin-arm64', path: 'darwin-arm64/aicc-helper', file: '/x/darwin-arm64/aicc-helper' }
  const macProbe = (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], { os: 'Darwin', arch: 'arm64', 'host-name': Buffer.from('Rocky').toString('hex'), home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin', claude: '/opt/homebrew/bin/claude' }) })
  /** A machine added from `host` with `helper` for its row, its Add checked, and the calls cleared. */
  async function addedAndChecked(ssh: FakeSsh, helper: BundledHostHelper = HELPER) {
    const m = machines(ssh, memoryStore(), () => helper)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    expect(m.list()[0].check.ok).toBe(true)
    ssh.calls.length = 0
    return { m, did: m.list()[0].did }
  }

  for (const [system, probe, helper] of [['Linux', undefined, HELPER], ['Mac', macProbe, MAC]] as const) {
    it(`a ${system} machine whose launcher refuses ~/.aicc as not private: the Check names that reason, not a hash check`, async () => {
      const host = (over: Parameters<typeof linuxHost>[0] = {}) => linuxHost({ ...(probe ? { probe } : {}), ...over })
      const ssh = new FakeSsh(host())
      const { m, did } = await addedAndChecked(ssh, helper)
      ssh.host = host({ version: (c) => ({ stdout: `Welcome!\n${result(c.values[0], {}, 'refused aicc-folder-not-private')}` }) })
      const r = await m.check(did)
      expect(r).toEqual({ ok: false, message: 'Rocky (dev@rocky.lan:22) did not pass its check: ~/.aicc there is not a private folder of yours' })
      expect(ssh.scripts()).toEqual(['probe', 'version'])
      expect(m.list()[0].check).toEqual({ at: expect.any(Number), ok: false, detail: '~/.aicc there is not a private folder of yours' })
    })
  }

  it('a launcher that refuses at the self-test is named the same way', async () => {
    const ssh = new FakeSsh(linuxHost())
    const { m, did } = await addedAndChecked(ssh)
    ssh.host = linuxHost({ selftest: (c) => ({ stdout: result(c.values[0], {}, 'refused device-folder-not-private') }) })
    const r = await m.check(did)
    expect(r).toEqual({ ok: false, message: 'Rocky (dev@rocky.lan:22) did not pass its check: the helper\'s folder there is not a private folder of yours' })
    expect(ssh.scripts()).toEqual(['probe', 'version', 'selftest'])
  })

  it('a hash line that is not ok still reads as a hash failure at either step, naming its state, even beside a refusal; an answer with neither reads as no answer', async () => {
    const HASH_FAILED = 'the helper file there did not pass its hash check'
    const cases: Array<[ExecCall['script'], (c: ExecCall) => FakeAnswer, string]> = [
      ['version', (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} mismatch ${'b'.repeat(64)}\n` }), `${HASH_FAILED} (mismatch)`],
      ['version', (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} no-tool\n` }), `${HASH_FAILED} (no-tool)`],
      ['version', (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} mismatch ${'b'.repeat(64)}\n${result(c.values[0], {}, 'refused aicc-folder-not-private')}` }), `${HASH_FAILED} (mismatch)`],
      ['version', () => ({ stdout: 'Welcome!\n' }), `${HASH_FAILED} (no answer)`],
      ['selftest', (c) => ({ code: 97, stdout: `AICC-HASH ${c.values[0]} missing\n` }), `${HASH_FAILED} (missing)`],
      ['selftest', () => ({ stdout: 'Welcome!\n' }), `${HASH_FAILED} (no answer)`],
    ]
    for (const [script, answer, detail] of cases) {
      const ssh = new FakeSsh(linuxHost())
      const { m, did } = await addedAndChecked(ssh)
      ssh.host = linuxHost({ [script]: answer })
      expect(await m.check(did), `${script}: ${detail}`).toEqual({ ok: false, message: `Rocky (dev@rocky.lan:22) did not pass its check: ${detail}` })
    }
  })
})

// A Check removes the earlier builds' helper folders that
// no kept session uses, keeps the others, and names both in its answer.
describe('remote machines: a Check names the earlier helper copies it removes and keeps', () => {
  // A kept session runs the earlier helper by the path its launch wrote in
  // three places; each one alone keeps that folder.
  for (const [what, file] of [['settings.json (status line and hooks)', 'settings.json'], ['mcp.json (the Conductor\'s tools)', 'mcp.json'], ['clipboard stand-in', 'bin/xclip']] as const) {
    it(`a held session whose ${what} alone names the earlier helper keeps that folder, and the answer says one copy was kept`, async () => {
      const { m, did, tree, SID } = await updatedMachine()
      const files = launchFiles(m.list()[0], SID)
      tree.paths.add(`sessions/${SID}/${file}`)
      tree.contents.set(`sessions/${SID}/${file}`, file === 'settings.json' ? files.settings : file === 'mcp.json' ? files.mcp : files.standIn)
      tree.paths.add(`store/${SID}.json`)
      expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check. Kept 1 earlier copy that a session kept there may still use; a Check after that session ends removes it.' })
      expect(tree.names('helper')).toEqual([HELPER.folder, UPDATED.folder])
    })
  }

  it('a held session whose files name only this build\'s helper keeps no earlier folder: it goes at that Check, named with its size', async () => {
    const { m, did, tree, SID } = await updatedMachine()
    const files = launchFiles({ ...m.list()[0], helper: { ...m.list()[0].helper, folder: UPDATED.folder } }, SID)
    tree.paths.add(`sessions/${SID}/settings.json`)
    tree.contents.set(`sessions/${SID}/settings.json`, files.settings)
    tree.paths.add(`store/${SID}.json`)
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check. Removed 1 earlier copy of the session helper there (4 KB).' })
    expect(tree.names('helper')).toEqual([UPDATED.folder])
    expect(logs.filter((l) => l.includes('helper folder'))).toEqual([`[remote-helper] rocky.lan: removed the earlier session helper folder helper/${HELPER.folder} (4096 bytes); no session kept there uses it`])
  })

  // What the sweep cannot read keeps every earlier folder, and says so.
  for (const [what, setUp] of [
    ['a held session whose folder is not there', (t: DeviceTree, sid: string) => { t.paths.add(`store/${sid}.json`) }],
    ['a holder\'s record still being written', (t: DeviceTree, sid: string) => { t.paths.add(`store/${sid}.json.4242.tmp`) }],
    ['a store that is not a folder', (t: DeviceTree) => { t.paths.delete('store/'); t.paths.add('store') }],
  ] as const) {
    it(`${what}: the earlier folder stays, and the answer says one copy was kept`, async () => {
      const { m, did, tree, SID } = await updatedMachine()
      setUp(tree, SID)
      const r = await m.check(did)
      expect(r.message).toMatch(/ Kept 1 earlier copy that a session kept there may still use; a Check after that session ends removes it\.$/)
      expect(r.message).not.toContain('Removed')
      expect(tree.names('helper')).toEqual([HELPER.folder, UPDATED.folder])
    })
  }

  it('a Check that does not pass after its sweep still names what the sweep removed', async () => {
    const { m, did, tree, ssh } = await updatedMachine()
    // Neither assistant is found there any more: the Check fails after its sweep.
    const base = ssh.host
    ssh.host = { answer: (c) => (c.script === 'probe' ? { stdout: result(c.values[0], { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', claude: '' }) } : base.answer(c)) }
    expect(await m.check(did)).toEqual({ ok: false, message: 'Rocky (dev@rocky.lan:22) did not pass its check: Neither Claude Code nor Codex was found on it (not on the PATH of its login shell). Removed 1 earlier copy of the session helper there (4 KB).' })
    expect(tree.names('helper')).toEqual([UPDATED.folder])
  })

  // 2.1.3-beta.25 phase 2, fix round 1 (finding 5): a machine with Codex and
  // no Claude Code passes its Check, so its Codex tabs run there; a Claude
  // Code tab on it is refused by Claude Code's own launch (remote-launch.test.ts).
  it('a machine with Codex alone passes its Check, its record naming no Claude Code and its Codex', async () => {
    const { m, did, ssh } = await updatedMachine()
    const base = ssh.host
    ssh.host = { answer: (c) => (c.script === 'probe' ? { stdout: result(c.values[0], { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', claude: '', 'il-path': '/home/dev/.npm-global/bin:/usr/bin:/bin', 'il-codex': '/home/dev/.npm-global/bin/codex', 'il-codex-version': 'codex-cli 0.157.1' }) } : base.answer(c)) }
    const r = await m.check(did)
    expect(r.ok).toBe(true)
    expect(r.message).toMatch(/^Rocky \(dev@rocky\.lan:22\): this build's session helper is installed there, and it passed its check\./)
    const record = m.list()[0]
    expect(record.check.ok).toBe(true)
    expect(record.claudePath).toBeNull()
    expect(record.codex?.path).toBe('/home/dev/.npm-global/bin/codex')
  })

  it('a sweep with no answer claims no removal; its answer is read strictly: a word that is not a helper folder\'s name and a plain size is never named, only counted in the log', async () => {
    const { m, did, ssh } = await updatedMachine()
    const base = ssh.host
    // The link drops at the sweep.
    ssh.host = { answer: (c) => (c.script === 'sweep' ? { code: 255, stderr: 'Connection reset' } : base.answer(c)) }
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check.' })
    expect(logs.filter((l) => l.includes('helper folder'))).toEqual([])
    // An answer naming things no helper folder is called, and sizes that are not plain digits.
    ssh.host = {
      answer: (c) => (c.script === 'sweep'
        ? { stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n${result(c.values[0], { 'helpers-removed': `../../etc:1 0.1.0-${'a'.repeat(12)}:12x 0.1.0-${'b'.repeat(12)}:2048`, 'helpers-kept': `x;rm 0.1.0-${'e'.repeat(11)}`, 'sessions-removed': '', 'sessions-kept': '' })}` }
        : base.answer(c)),
    }
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed 1 earlier copy of the session helper there (2 KB).' })
    expect(logs.filter((l) => l.includes('helper folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the earlier session helper folder helper/0.1.0-${'b'.repeat(12)} (2048 bytes); no session kept there uses it`,
      '[remote-helper] rocky.lan: its answer named 4 earlier helper folder(s) in a form this app does not read',
    ])
  })

  // The review of #475: a dropped link does not stop the script on the
  // machine, so a sweep cut after its helper lines may still have gone
  // through the session folders. The log says any it removed are not named,
  // never that they were not checked (an earlier test of this case, updated
  // on purpose).
  it('a sweep whose link drops after it removed a copy, before its end line, still names that copy, and logs that any session folder it removed is not named', async () => {
    const { m, did, ssh } = await updatedMachine()
    const base = ssh.host
    ssh.host = { answer: (c) => (c.script === 'sweep' ? { code: 255, stderr: 'Connection reset', stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\n${`AICC-RESULT ${c.values[0]} helpers-removed ${HELPER.folder}:4096\n`}` } : base.answer(c)) }
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check. Removed 1 earlier copy of the session helper there (4 KB).' })
    expect(logs.filter((l) => l.includes('folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the earlier session helper folder helper/${HELPER.folder} (4096 bytes); no session kept there uses it`,
      '[remote-helper] rocky.lan: its answer ended before it named the session folders it went through (ssh could not connect to it); any it removed are not named',
    ])
  })

  it('a sweep whose link drops inside its removed line (no line end after it) names none of that line: a cut word could name a wrong size; the log says any folder it removed is not named', async () => {
    const { m, did, ssh } = await updatedMachine()
    const base = ssh.host
    // The line was cut inside its last word: 2600 arrived as 26.
    ssh.host = { answer: (c) => (c.script === 'sweep' ? { code: 255, stderr: 'Connection reset', stdout: `AICC-HASH ${c.values[0]} ok ${c.values[4]}\nAICC-RESULT ${c.values[0]} helpers-removed ${HELPER.folder}:4096 0.0.8-${'8'.repeat(12)}:26` } : base.answer(c)) }
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check.' })
    expect(logs.filter((l) => l.includes('folder'))).toEqual(['[remote-helper] rocky.lan: its answer ended before it named the earlier helper folders and session folders it went through (ssh could not connect to it); any it removed are not named'])
  })

  it('a size is said in KB under 0.1 MB, rounded up, and in MB with one decimal from 0.1 MB', () => {
    expect(sizeText(0)).toBe('0 KB')
    expect(sizeText(1023)).toBe('1 KB')
    expect(sizeText(1024)).toBe('1 KB')
    // 0.1 MB is 104857.6 bytes.
    expect(sizeText(104_857)).toBe('103 KB')
    expect(sizeText(104_858)).toBe('0.1 MB')
    expect(sizeText(1_258_291)).toBe('1.2 MB')
  })

  it('more than one copy: the answer counts them and adds their sizes', async () => {
    const { m, did, tree } = await updatedMachine()
    for (const [v, n] of [[`0.0.8-${'8'.repeat(12)}`, 1_048_576], [`0.0.9-rc.1-${'9'.repeat(12)}`, 1_572_864]] as const) {
      tree.paths.add(`helper/${v}/aicc-helper`)
      tree.contents.set(`helper/${v}/aicc-helper`, 'x'.repeat(n))
    }
    // 4 KB + 1 MB + 1.5 MB.
    expect((await m.check(did)).message).toBe('Rocky (dev@rocky.lan:22): this build\'s session helper is installed there, and it passed its check. Removed 3 earlier copies of the session helper there (2.5 MB).')
    expect(tree.names('helper')).toEqual([UPDATED.folder])
    expect(logs.filter((l) => l.includes('removed the earlier'))).toHaveLength(3)
  })

  it('Add never sweeps: a machine just added has no earlier copy, and its answer names none', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect(await m.add(q.token)).toEqual({ ok: true, did: m.list()[0].did, message: 'Added Rocky (dev@rocky.lan:22). Its self-test passed.' })
    expect(ssh.scripts()).not.toContain('sweep')
  })

  // Remote parity: the clean-up is the Linux helper's, as the helper is
  // (the build here carries the Linux x86-64 helper only). A machine whose probe now answers
  // as macOS, or as a Windows host (Git Bash as its SSH shell, or no /bin/sh
  // at all), gets no install and no sweep: nothing there is removed and the
  // answer claims nothing of it.
  for (const [what, probe] of [
    ['macOS', (n: string): FakeAnswer => ({ stdout: result(n, { os: 'Darwin', arch: 'arm64', home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin' }) })],
    ['a Windows host whose SSH shell is Git Bash', (n: string): FakeAnswer => ({ stdout: result(n, { os: 'MINGW64_NT-10.0-26100', arch: 'x86_64', home: '/c/Users/dev', user: 'dev', shell: '/usr/bin/bash', path: '/usr/bin:/bin' }) })],
    ['a Windows host with no /bin/sh', (): FakeAnswer => ({ code: 1, stderr: 'The system cannot find the path specified.' })],
  ] as const) {
    it(`a Check on ${what} installs nothing, sweeps nothing and claims no removal`, async () => {
      const { m, did, tree, ssh } = await updatedMachine()
      const base = ssh.host
      ssh.host = { answer: (c) => (c.script === 'probe' ? probe(c.values[0]) : base.answer(c)) }
      const before = [...tree.paths].sort()
      const r = await m.check(did)
      expect(r.ok).toBe(false)
      expect(ssh.scripts()).toEqual(['probe'])
      expect(r.message).not.toMatch(/Removed|Kept/)
      expect([...tree.paths].sort()).toEqual(before)
    })
  }
})

// 2.1.3-beta.25: the folders that ended sessions left (a
// quit, or a dropped connection, before the session's own end could remove
// them) go only at a Check the user started, and the Check names them: its
// answer says how many and their size, and the log has one line per folder.
describe('remote machines: a Check names the ended sessions\' folders it removes', () => {
  /** A machine added with this build's helper, whose sessions folder holds two
   *  ended sessions' folders (no holder record), a kept session's (its
   *  holder's record in the store) and a folder of a name no session id has. */
  async function withSessions() {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const [GONE, HELD, GONE2] = [`rm${'1'.repeat(30)}`, `rm${'2'.repeat(30)}`, `rm${'3'.repeat(30)}`]
    const tree = new DeviceTree(['owner', `helper/${HELPER.folder}/aicc-helper`, 'sessions/', `sessions/${GONE}/settings.json`, `sessions/${GONE}/mcp.json`, `sessions/${GONE}/bin/xclip`, `sessions/${GONE2}/settings.json`, `sessions/${HELD}/settings.json`, 'sessions/notes/', 'store/', `store/${HELD}.json`], {
      [`sessions/${GONE}/settings.json`]: 'x'.repeat(2000),
      [`sessions/${GONE}/mcp.json`]: 'x'.repeat(1000),
      [`sessions/${GONE}/bin/xclip`]: 'x'.repeat(100),
      [`sessions/${GONE2}/settings.json`]: 'y'.repeat(50_000),
      [`sessions/${HELD}/settings.json`]: 'z'.repeat(10),
    })
    const host = linuxHost()
    ssh.host = { answer: (c) => tree.answer(c) ?? host.answer(c) }
    ssh.calls.length = 0
    logs = []
    return { m, did: m.list()[0].did, tree, ssh, GONE, HELD, GONE2 }
  }

  it('each ended session\'s folder goes at the Check, named with its size (one log line each, one sentence in the answer); a kept session\'s folder stays (a log line only), and a folder of another name is left and not named', async () => {
    const { m, did, tree, ssh, GONE, HELD, GONE2 } = await withSessions()
    // 3100 + 50000 bytes.
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of 2 ended sessions there (52 KB).' })
    // No exec of its own: the Check's own sweep, over the Check's connection.
    expect(ssh.scripts()).toEqual(['probe', 'version', 'selftest', 'sweep', 'setup'])
    expect(tree.names('sessions')).toEqual(['notes', HELD])
    expect(logs.filter((l) => l.includes('session folder'))).toEqual([
      `[remote-helper] rocky.lan: removed the session folder sessions/${GONE} (3100 bytes); its session has ended`,
      `[remote-helper] rocky.lan: removed the session folder sessions/${GONE2} (50000 bytes); its session has ended`,
      `[remote-helper] rocky.lan: kept the session folder sessions/${HELD}; its session is still running there`,
    ])
    // Its holder ends (list mode drops its record): the next Check removes its folder, named.
    tree.paths.delete(`store/${HELD}.json`)
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of an ended session there (1 KB).' })
    expect(tree.names('sessions')).toEqual(['notes'])
    expect(logs.filter((l) => l.includes('session folder'))).toEqual([`[remote-helper] rocky.lan: removed the session folder sessions/${HELD} (10 bytes); its session has ended`])
    // Nothing left to remove: the answer and the log say nothing of it.
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check.' })
    expect(logs.filter((l) => l.includes('session folder'))).toEqual([])
  })

  it('a sweep whose link drops after its session folders\' lines, before its end line, still names the folders it removed, and its log does not say they were not checked', async () => {
    const { m, did, ssh, GONE, HELD } = await withSessions()
    const n = (c: ExecCall) => c.values[0]
    ssh.host = { answer: (c) => (c.script === 'sweep' ? { code: 255, stderr: 'Connection reset', stdout: `AICC-HASH ${n(c)} ok ${c.values[4]}\nAICC-RESULT ${n(c)} helpers-removed\nAICC-RESULT ${n(c)} helpers-kept\nAICC-RESULT ${n(c)} sessions-removed ${GONE}:3100\nAICC-RESULT ${n(c)} sessions-kept ${HELD}\n` } : linuxHost().answer(c)) }
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of an ended session there (4 KB).' })
    expect(logs.filter((l) => l.includes('rocky.lan: '))).toEqual([
      `[remote-helper] rocky.lan: removed the session folder sessions/${GONE} (3100 bytes); its session has ended`,
      `[remote-helper] rocky.lan: kept the session folder sessions/${HELD}; its session is still running there`,
      '[remote-helper] rocky.lan: its answer ended before its last line (ssh could not connect to it)',
    ])
  })

  // The review of #475: the sweep stops at as many removals as the app names
  // from one answer (scripts.ts SWEEP_SESSIONS_MAX), so every folder that
  // goes is named, and the rest wait for the next Check.
  it('a Check removes at most 1024 ended sessions\' folders, each one named; the next Check removes the rest', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    const did = m.list()[0].did
    expect(SWEEP_SESSIONS_MAX).toBe(1024)
    const sids = Array.from({ length: 1025 }, (_, i) => `rm${String(i).padStart(30, '0')}`)
    const tree = new DeviceTree(['owner', `helper/${HELPER.folder}/aicc-helper`, 'sessions/', 'store/', ...sids.map((s) => `sessions/${s}/settings.json`)], Object.fromEntries(sids.map((s) => [`sessions/${s}/settings.json`, 'x'.repeat(1024)])))
    const host = linuxHost()
    ssh.host = { answer: (c) => tree.answer(c) ?? host.answer(c) }
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of 1024 ended sessions there (1.0 MB).' })
    // The last in the order the folder lists them stays, unread.
    expect(tree.names('sessions')).toEqual([sids[1024]])
    const said = logs.filter((l) => l.includes('rocky.lan: '))
    expect(said).toHaveLength(1024)
    expect(said.every((l, i) => l === `[remote-helper] rocky.lan: removed the session folder sessions/${sids[i]} (1024 bytes); its session has ended`)).toBe(true)
    logs = []
    expect(await m.check(did)).toEqual({ ok: true, message: 'Rocky (dev@rocky.lan:22) passed its check. Removed the files of an ended session there (1 KB).' })
    expect(tree.names('sessions')).toEqual([])
    expect(logs.filter((l) => l.includes('rocky.lan: '))).toEqual([`[remote-helper] rocky.lan: removed the session folder sessions/${sids[1024]} (1024 bytes); its session has ended`])
  })

  it('a Check that does not pass after its sweep still names the ended sessions\' folders it removed', async () => {
    const { m, did, ssh } = await withSessions()
    const base = ssh.host
    // Claude Code is not found there any more: the Check fails after its sweep.
    ssh.host = { answer: (c) => (c.script === 'probe' ? { stdout: result(c.values[0], { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', claude: '' }) } : base.answer(c)) }
    expect(await m.check(did)).toEqual({ ok: false, message: 'Rocky (dev@rocky.lan:22) did not pass its check: Neither Claude Code nor Codex was found on it (not on the PATH of its login shell). Removed the files of 2 ended sessions there (52 KB).' })
  })

  it('Add removes no session folder: a machine just added runs no sweep', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect(await m.add(q.token)).toEqual({ ok: true, did: m.list()[0].did, message: 'Added Rocky (dev@rocky.lan:22). Its self-test passed.' })
    expect(ssh.scripts()).not.toContain('sweep')
  })
})

// Found by the beta.17 final-head review: with no ssh on this computer, Add
// and Check said the host did not answer its questions ("is /bin/sh there?")
// and Remove that it did not say whether the folder went: the real cause was
// in no answer and no log line.
describe('remote machines: no ssh on this computer', () => {
  const noSsh = () => { throw new Error('ssh was not found in a folder PATH names (ssh.exe).') }
  const named = /^rocky\.lan could not be reached: ssh could not be started on this computer/
  // The error ssh's start got goes to the log, so a blocked ssh.exe is told
  // from a missing one.
  const logged = (): string[] => logs.filter((l) => l === '[remote-helper] rocky.lan: ssh could not be started on this computer: ssh was not found in a folder PATH names (ssh.exe).')

  it('Add says ssh could not be started here, not that the host did not answer, logs why, and starts nothing', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    ssh.sshPath = noSsh
    const r = await m.add(q.token)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(named)
    expect(r.message).toMatch(/is its folder on PATH as a full path\? Restart the app after a change to PATH\)\.$/)
    expect(r.message).not.toMatch(/bin\/sh/)
    expect(logged()).toHaveLength(1)
    expect(ssh.calls).toHaveLength(0)
    expect(m.list()).toHaveLength(0)
  })

  it('Check and Remove of a machine added while ssh was there say the same, and the machine is kept', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    ssh.calls.length = 0
    ssh.sshPath = noSsh
    const did = m.list()[0].did
    const c = await m.check(did)
    expect(c.ok).toBe(false)
    expect(c.message).toMatch(/^Rocky \(dev@rocky\.lan:22\) did not pass its check: rocky\.lan could not be reached: ssh could not be started on this computer/)
    expect(c.message).not.toMatch(/bin\/sh/)
    expect(logged()).toHaveLength(1)
    const r = await m.remove(did)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(named)
    expect(logged()).toHaveLength(2)
    expect(ssh.calls).toHaveLength(0)
    expect(m.list()).toHaveLength(1)
  })
})

// 2.1.3-beta.29 (plan decision D7, step L4.4): a machine where neither CLI is
// found fails its Check, except on a host table row with no vendor CLI build:
// such a machine passes on the helper's self-test, its plain terminals run
// through the helper, and its card says so. A CLI found there anyway takes the
// usual rules. No row of the shipped table is such a row while the 32-bit ARM
// Linux row is on HOLD (plan step L5.11), so these tests give the rule a row of
// their own (NO_CLI_ROW, never shipped): they load a fresh machines.ts against
// the table with that row added, and only here.
describe('a machine where neither CLI is found', () => {
  const NO_CLI_ROW: HostHelperRow = Object.freeze({
    id: 'test-no-cli' as string as HostRowId, os: 'Linux', arches: Object.freeze(['riscv64']), name: 'Linux test row',
    path: 'test-no-cli/aicc-helper', dev: 'helper/target/test-no-cli/aicc-helper', check: Object.freeze({ kind: 'elf64', machine: 243 } as const), vendorCli: false,
  })
  const NO_CLI: BundledHostHelper = { ...HELPER, id: NO_CLI_ROW.id, path: NO_CLI_ROW.path, file: `/x/${NO_CLI_ROW.path}` }
  const ARCH = NO_CLI_ROW.arches[0]
  const MANIFEST = '../../../src/main/remote-helper/manifest'
  let Machines: typeof RemoteMachines
  beforeAll(async () => {
    vi.resetModules()
    vi.doMock(MANIFEST, async (importOriginal) => {
      const real = await importOriginal<typeof import('../../../src/main/remote-helper/manifest')>()
      const rows: readonly HostHelperRow[] = Object.freeze([...real.HOST_HELPER_ROWS, NO_CLI_ROW])
      return {
        ...real,
        HOST_HELPER_ROWS: rows,
        hostHelperRow: (os: unknown, arch: unknown) => rows.find((r) => r.os === os && r.arches.some((a) => a === arch)) ?? null,
        hostHelperRowById: (id: unknown) => rows.find((r) => r.id === id) ?? null,
      }
    })
    Machines = (await import('../../../src/main/remote-helper/machines')).RemoteMachines
  })
  afterAll(() => {
    vi.doUnmock(MANIFEST)
    vi.resetModules()
  })
  const probe = (arch: string, found: Record<string, string> = {}) => (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], { os: 'Linux', arch, home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', ...found }) })
  async function addedOn(arch: string, helper: BundledHostHelper, found: Record<string, string> = {}) {
    const ssh = new FakeSsh(linuxHost({ probe: probe(arch, found) }))
    const m = new Machines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [helper] }), readFile: async () => BYTES, inUse: () => inUse, log: (line) => { logs.push(line) } })
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    return { m, r, ssh }
  }
  const terminalOnly = (machine: RemoteMachineRecord) => routeSshTab({ platform: 'win32', ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }, shellOnly: true, machine, bundledSha256: () => SHA })

  it('the tests\' row is not a row of the shipped table, and no shipped row is one with no vendor CLI build', () => {
    expect(hostHelperRowById(NO_CLI_ROW.id)).toBeNull()
    expect(hostHelperRow('Linux', ARCH)).toBeNull()
    for (const arch of ['armv7l', 'armv8l']) expect(hostHelperRow('Linux', arch), arch).toBeNull()
  })

  it('a machine on a row with no vendor CLI build is checked on the helper\'s self-test; its card says what runs there, and a Terminal only tab goes through the helper', async () => {
    const { m, r } = await addedOn(ARCH, NO_CLI)
    expect(r.ok, r.message).toBe(true)
    const rec = m.list()[0]
    expect(rec.check.ok).toBe(true)
    expect(rec.check.detail).toBeUndefined()
    expect(rec.claudePath).toBeNull()
    expect(rec.codex).toBeUndefined()
    expect((await m.check(rec.did)).ok).toBe(true)
    expect(m.views(() => SHA)[0]).toMatchObject({ checked: true, noCliNote: REMOTE_NO_CLI_NOTE })
    expect(terminalOnly(m.list()[0])).toMatchObject({ via: 'helper', kind: 'away' })
  })

  it('an x86-64 machine (a row with a vendor CLI build) is not checked, with the exported sentence, and its card has no such line', async () => {
    const { m } = await addedOn('x86_64', HELPER)
    const rec = m.list()[0]
    expect(rec.check).toEqual({ at: rec.check.at, ok: false, detail: NO_CLI_FOUND })
    // 2.1.3-beta.32: its probe here prints no name of its own, so it is user@host.
    expect(await m.check(rec.did)).toEqual({ ok: false, message: `dev@rocky.lan (dev@rocky.lan:22) did not pass its check: ${NO_CLI_FOUND}` })
    expect(m.views(() => SHA)[0].noCliNote).toBeUndefined()
    // 2.1.3-beta.38 (the remote cutover): the usual path until then; nothing starts now.
    expect(terminalOnly(m.list()[0])).toMatchObject({ via: 'nothing' })
  })

  it('a machine on that row where a CLI is found has no such line', async () => {
    const { m } = await addedOn(ARCH, NO_CLI, { 'il-path': '/home/dev/.local/bin:/usr/bin:/bin', 'il-claude': '/home/dev/.local/bin/claude' })
    expect(m.list()[0].claudePath).toBe('/home/dev/.local/bin/claude')
    expect(m.views(() => SHA)[0]).toMatchObject({ checked: true })
    expect(m.views(() => SHA)[0].noCliNote).toBeUndefined()
  })

  // Review of L4 (MINOR 1): the line says Terminal only tabs run through the
  // session helper here, which is so only while the last Check passed (route.ts
  // sends them the usual way for a machine not checked or holding another file).
  it('a machine on that row whose last Check did not pass has no such line (its ssh could not be started)', async () => {
    const { m, ssh } = await addedOn(ARCH, NO_CLI)
    ssh.sshPath = () => { throw new Error('ssh was not found in a folder PATH names (ssh.exe).') }
    expect((await m.check(m.list()[0].did)).ok).toBe(false)
    expect(m.list()[0].check.ok).toBe(false)
    const v = m.views(() => SHA)[0]
    expect(v.checked).toBe(false)
    expect(v.noCliNote).toBeUndefined()
    // 2.1.3-beta.38 (the remote cutover): the usual path until then; nothing starts now.
    expect(terminalOnly(m.list()[0])).toMatchObject({ via: 'nothing' })
  })

  // The same line, for a machine this computer started ssh for and could not reach:
  // the record is marked unreachable (a different record from the case above, where no
  // run started), the card reads Not reachable, and route.ts sends its tabs the usual way.
  it('a machine on that row that could not be reached has no such line, and its card reads Not reachable', async () => {
    const { m, ssh } = await addedOn(ARCH, NO_CLI)
    ssh.host = linuxHost({ probe: () => ({ stdout: '', stderr: 'ssh: connect to host rocky.lan port 22: Connection timed out', code: 255 }) })
    expect((await m.check(m.list()[0].did)).ok).toBe(false)
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
    const v = m.views(() => SHA)[0]
    expect(v).toMatchObject({ checked: false, reachable: false })
    expect(v.noCliNote).toBeUndefined()
    // 2.1.3-beta.38 (the remote cutover): the usual path until then; nothing started.
    // 2.1.3-beta.42 (lane REACH41, PR 1): a Check that only did not reach the machine says nothing of it, so the tab goes through the helper and the start's own connection looks.
    expect(terminalOnly(m.list()[0])).toMatchObject({ via: 'helper' })
  })

  // Review of L4 (round 2, NIT): an app build with no file for the machine's row (a record
  // an app build that had the row's file added) keeps the record's own passing Check,
  // yet route.ts sends its tabs the usual way ('noHelper'), so the line must not show.
  it('a checked machine on that row where this build carries no file for its row has no such line', async () => {
    const { m } = await addedOn(ARCH, NO_CLI)
    expect(m.views(() => SHA)[0].noCliNote).toBe(REMOTE_NO_CLI_NOTE)
    expect(m.views(() => null)[0].noCliNote).toBeUndefined()
    expect(routeSshTab({ platform: 'win32', ssh: { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }, shellOnly: true, machine: m.list()[0], bundledSha256: () => null })).toMatchObject({ via: 'nothing' })
  })

  it('a machine on that row holding another helper file than the app carries has no such line', async () => {
    const { m } = await addedOn(ARCH, NO_CLI)
    expect(m.views(() => SHA)[0].noCliNote).toBe(REMOTE_NO_CLI_NOTE)
    const v = m.views(() => 'b'.repeat(64))[0]
    expect(v).toMatchObject({ checked: false, lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER } })
    expect(v.noCliNote).toBeUndefined()
  })

  it('a machine on that row where only Codex is found has no such line', async () => {
    const { m } = await addedOn(ARCH, NO_CLI, { 'il-path': '/home/dev/.npm-global/bin:/usr/bin:/bin', 'il-codex': '/home/dev/.npm-global/bin/codex', 'il-codex-version': 'codex-cli 0.157.1' })
    expect(m.list()[0].claudePath).toBeNull()
    expect(m.list()[0].codex?.path).toBe('/home/dev/.npm-global/bin/codex')
    expect(m.views(() => SHA)[0]).toMatchObject({ checked: true })
    expect(m.views(() => SHA)[0].noCliNote).toBeUndefined()
  })

  // 2.1.3-beta.30 (plan step L5.8): a Check that passes on a row
  // with a vendor CLI build but finds no Claude Code says so on the card, in one
  // quiet line, as its Claude Code tabs then do not go through the helper (the
  // owner's rule: a fallback says why on the tab or on the card).
  it('a machine on a row with a vendor CLI build whose Check passed and found no Claude Code says so on its card', async () => {
    const otherOnly = { 'il-path': '/home/dev/.npm-global/bin:/usr/bin:/bin', 'il-codex': '/home/dev/.npm-global/bin/codex', 'il-codex-version': 'codex-cli 0.157.1' }
    const { m, ssh } = await addedOn('x86_64', HELPER, otherOnly)
    expect(m.list()[0]).toMatchObject({ claudePath: null, check: { ok: true } })
    const v = m.views(() => SHA)[0]
    expect(v).toMatchObject({ checked: true, noClaudeNote: REMOTE_NO_CLAUDE_NOTE })
    expect(v.noCliNote).toBeUndefined()
    expect(REMOTE_NO_CLAUDE_NOTE).toBe('Its last Check found no Claude Code on the PATH of its login shell, so Claude Code tabs here do not go through the session helper. Press Check once it is there.')
    // No file of this build for its row, or another file there: its Check is not this build's, no line.
    expect(m.views(() => null)[0].noClaudeNote).toBeUndefined()
    expect(m.views(() => 'b'.repeat(64))[0].noClaudeNote).toBeUndefined()
    // A Check that did not pass says its own reason, not this line.
    ssh.sshPath = () => { throw new Error('ssh was not found in a folder PATH names (ssh.exe).') }
    expect((await m.check(m.list()[0].did)).ok).toBe(false)
    expect(m.views(() => SHA)[0].noClaudeNote).toBeUndefined()
  })

  it('a machine where Claude Code is found has no such line, and a machine on the row with no vendor CLI build has its own line only', async () => {
    const found = await addedOn('x86_64', HELPER, { 'il-path': '/home/dev/.local/bin:/usr/bin:/bin', 'il-claude': '/home/dev/.local/bin/claude' })
    expect(found.m.list()[0].claudePath).toBe('/home/dev/.local/bin/claude')
    expect(found.m.views(() => SHA)[0]).toMatchObject({ checked: true })
    expect(found.m.views(() => SHA)[0].noClaudeNote).toBeUndefined()
    const none = await addedOn(ARCH, NO_CLI)
    expect(none.m.views(() => SHA)[0]).toMatchObject({ checked: true, noCliNote: REMOTE_NO_CLI_NOTE })
    expect(none.m.views(() => SHA)[0].noClaudeNote).toBeUndefined()
  })

  it('the card line names what runs there and that none of it is kept', () => {
    expect(REMOTE_NO_CLI_NOTE).toMatch(/^Claude Code and \S+ have no build for this system\. Terminal only tabs and the partner terminal run through the session helper here, and end when their tab closes\.$/)
    expect(REMOTE_NO_CLI_NOTE).not.toContain(String.fromCharCode(0x2014))
  })
})

// 2.1.3-beta.30 (plan lane L1): a Windows record's Codex path is
// a Windows path, as its other host paths are (host-flavour.ts); the rest of
// what a Windows record holds is machines-windows-record.test.ts's.
describe('a Windows record\'s Codex is read with the Windows path rules', () => {
  const WIN_REC = {
    did: 'b'.repeat(32), host: 'win.lan', port: 22, user: 'dev', label: 'Win box', addedAt: 1, os: 'Windows', arch: 'AMD64',
    home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, claudePath: null, path: '', lang: null,
    helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    flavour: 'windows', outerShell: 'powershell', systemRoot: 'C:\\Windows',
  }
  const listOf = (rec: Record<string, unknown>): RemoteMachineRecord[] => {
    const store = { value: { v: 1, installId: 'f'.repeat(32), machines: [rec] } as unknown, read: () => store.value, write: (v: unknown) => { store.value = v } }
    return new RemoteMachines({ runner: new FakeSsh({ answer: () => ({ code: 1 }) }), store, bundled: async () => ({ ok: false, why: 'none' }), inUse: () => 0, log: () => {} }).list()
  }

  it('a Windows path reads; a POSIX one, or one written with /, is dropped and the record still reads', () => {
    const codex = { path: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd', version: '0.157.1' }
    expect(listOf({ ...WIN_REC, codex })[0].codex).toEqual(codex)
    for (const path of ['/usr/bin/codex', 'C:/Users/dev/codex.cmd', 'C:\\Users\\dev\\codex.cmd.']) {
      const [rec] = listOf({ ...WIN_REC, codex: { ...codex, path } })
      expect(rec, path).toBeDefined()
      expect(rec.codex, path).toBeUndefined()
    }
  })

  it('a POSIX record\'s Codex path is read as before: a Windows path there is dropped', () => {
    const posix = { ...WIN_REC, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', path: '/usr/bin', helper: { ...WIN_REC.helper, path: 'linux-x64/aicc-helper' }, flavour: undefined }
    expect(listOf({ ...posix, codex: { path: '/usr/bin/codex', version: null } })[0].codex).toEqual({ path: '/usr/bin/codex', version: null })
    expect(listOf({ ...posix, codex: { path: 'C:\\Users\\dev\\codex.cmd', version: null } })[0].codex).toBeUndefined()
  })
})

describe('remote machines: a user name the ssh here does not take (2.1.3-beta.30, C14)', () => {
  const ODD = [{ id: 'cfg-odd', label: 'Odd', sessionType: 'ssh', sshConfig: { host: 'corp.lan', port: 22, username: "o'brien" } }]
  const CORP = [{ id: 'cfg-corp', label: 'Corp', sessionType: 'ssh', sshConfig: { host: 'corp.lan', port: 22, username: 'CORP\\dev' } }]

  it('Add asks its question for a name its command line refuses (named in a file there), and for a backslash from 10.6', async () => {
    for (const [configs, id, version] of [[ODD, 'cfg-odd', [9, 5]], [ODD, 'cfg-odd', [10, 1]], [CORP, 'cfg-corp', [10, 6]]] as const) {
      const ssh = new FakeSsh(linuxHost())
      ssh.version = async () => [...version] as [number, number]
      expect((await machines(ssh).prepare(configs, id)).ok, `${id} ${version}`).toBe(true)
    }
  })

  it('with 10.0, which checks the file too, says why in the app\'s words, reaching nothing', async () => {
    const ssh = new FakeSsh(linuxHost())
    ssh.version = async () => [10, 0]
    expect(await machines(ssh).prepare(ODD, 'cfg-odd')).toEqual({ ok: false, message: `It cannot be added: ${USER_SSH_10_REFUSED}.`, messageCode: 'target-refused', messageData: USER_SSH_10_REFUSED.replace(/\.$/, '') })
    expect(ssh.calls).toEqual([])
  })

  it('a Check of such a machine after ssh was updated to 10.0 fails with those words, not a thrown error', async () => {
    const ssh = new FakeSsh(linuxHost())
    const m = machines(ssh)
    const q = await m.prepare(ODD, 'cfg-odd')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    const calls = ssh.calls.length
    ssh.version = async () => [10, 0]
    const did = m.list()[0].did
    const r = await m.check(did)
    expect(r.ok).toBe(false)
    expect(r.message.endsWith(` did not pass its check: corp.lan could not be reached: ${USER_SSH_10_REFUSED}.`), r.message).toBe(true)
    expect(m.list()[0].check).toMatchObject({ ok: false, detail: `corp.lan could not be reached: ${USER_SSH_10_REFUSED}.` })
    expect(ssh.calls).toHaveLength(calls)
  })
})

// LEFT44 (c): the skills an assistant takes from its own folder on a machine (`homeskills` with no names takes the app's own
// marked ones away): Remove does it in every such folder, a Check in those of the assistants that are off in the app.
describe('remote machines: the app\'s skills on a machine', () => {
  const HOMES = [{ home: '.codex', on: true }, { home: '.other', on: false }]
  const taken = (ssh: FakeSsh): string[][] => ssh.calls.filter((c) => c.script === 'homeskills').map((c) => c.values.slice(4))
  async function added(homeskills: (c: ExecCall) => FakeAnswer = (c) => ({ stdout: result(c.values[0], {}) })) {
    const host = linuxHost({ homeskills })
    const ssh = new FakeSsh(host)
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => BYTES, inUse: () => inUse, log: (line) => { logs.push(line) }, skillHomes: () => HOMES })
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    await m.add(q.token)
    expect(taken(ssh), 'an Add takes nothing away').toEqual([])
    ssh.calls.length = 0
    logs = []
    return { ssh, m, did: m.list()[0].did }
  }

  it('Remove takes them out of every such folder, after the removal, and then forgets the machine', async () => {
    const { ssh, m, did } = await added()
    expect((await m.remove(did)).ok).toBe(true)
    expect(ssh.scripts()).toEqual(['list', 'remove', 'homeskills', 'homeskills'])
    expect(taken(ssh)).toEqual([['.codex', '-'], ['.other', '-']])
    expect(m.list()).toEqual([])
    expect(logs.filter((l) => l.includes('the app\'s skills'))).toEqual([])
  })

  it.each([
    ['the machine refuses', (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], {}, 'refused home-open-to-others') }), 'not all taken away'],
    ['one could not be removed', (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], { left: 'skill' }) }), 'a skill folder of the app could not be removed'],
    ['a skills folder is a link', (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], { skills: 'linked' }) }), 'the skills folder there is a link'],
    ['there is no answer', (): FakeAnswer => ({ code: 1 }), 'not all taken away'],
  ])('a Remove where %s is logged, and the machine is still removed', async (_what, answer, words) => {
    const { m, did } = await added(answer)
    expect((await m.remove(did)).ok).toBe(true)
    expect(m.list()).toEqual([])
    expect(logs.some((l) => l.includes('the app\'s skills') && l.includes(words)), logs.join('\n')).toBe(true)
  })

  it('a removal the machine refuses takes nothing away', async () => {
    const { ssh, m, did } = await added()
    ssh.host = linuxHost({ remove: (c) => ({ stdout: result(c.values[0], {}, 'refused not-this-install') }) })
    expect((await m.remove(did)).ok).toBe(false)
    expect(taken(ssh)).toEqual([])
  })

  it('a Check takes them out of the folders of the assistants that are off in the app, and of no other', async () => {
    const { ssh, m, did } = await added()
    expect((await m.check(did)).ok).toBe(true)
    expect(taken(ssh)).toEqual([['.other', '-']])
  })

  it('a session id the script takes goes with it', async () => {
    const { ssh, m, did } = await added()
    await m.remove(did)
    for (const c of ssh.calls.filter((x) => x.script === 'homeskills')) expect(c.values[3]).toMatch(SID_RE)
  })
})
