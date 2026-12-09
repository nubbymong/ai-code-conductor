/**
 * 2.1.3-beta.32 step L5.5 (planning #551; the approved mockup v3's Add
 * panel, plan section L5.5): the machine's own sign-in, as the Add panel
 * gives it.
 *
 * 1. A key file: its path goes through the one ssh argv builder (ssh-exec.ts
 *    execArgv) as -i <path> plus IdentitiesOnly=yes, two options of one
 *    argument each; a path with a space, an accent and an apostrophe stays
 *    one argument, on a POSIX remote and a Windows remote alike; Connect,
 *    Add, Check and every later ssh to that machine get it (the runner's
 *    keyFile: the record's, read at each ssh); the app never opens or reads
 *    the file (a spy on every fs function sees no call naming it). None
 *    given, and every record before this step: the user's own keys and
 *    agent, exactly as before.
 * 2. A password typed in the panel: Connect's first contact gives it to ssh
 *    through the askpass (AskpassBroker.give: no question comes up), Add
 *    keeps it in the credential store under the machine's id, and it is in
 *    no record, answer or log line.
 * 4. The record says the sign-in that worked (AskpassBroker.signedInBy): a
 *    saved config's password is a password, never "key".
 * 5. Fill from config's saved password: Connect's first contact takes the
 *    filled config's saved password only where that config keeps one for
 *    exactly this user, address and port (ownPassword: a known host key
 *    only), read from the credential store at the ssh, never copied.
 *
 * The fix round after the independent review adds: no reading from the
 * askpass (a jump host, a proxy command) reads key and keeps no password
 * (finding 1); a key that failed and a password answered in ssh's question
 * is the machine's, kept under its id (finding 7); and a saved password
 * that is not sent to a host key not known yet leaves Connect to look again
 * as ssh asks, with no second look for a key that changed (finding 3).
 *
 * Against a fake ssh (fake-ssh.ts) and a real askpass server; nothing leaves
 * this computer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

// Every function of fs, watched: a call that names the key file (its
// marker) is recorded. The modules under test read fs through 'fs'.
const fsSeen = vi.hoisted(() => {
  const MARK = 'aicc-l55-key'
  const calls: string[] = []
  const names = (a: unknown): boolean => (typeof a === 'string' && a.includes(MARK)) || (a instanceof URL && decodeURIComponent(a.href).includes(MARK)) || (Buffer.isBuffer(a) && a.toString('utf8').includes(MARK))
  const wrap = (real: Record<string, unknown>, where: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(real)) {
      out[k] = typeof v === 'function' && /^[a-z]/.test(k)
        ? function (this: unknown, ...args: unknown[]) { if (args.some(names)) calls.push(`${where}.${k}`); return (v as (...a: unknown[]) => unknown).apply(this, args) }
        : v
    }
    if (real.promises && typeof real.promises === 'object') out.promises = wrap(real.promises as Record<string, unknown>, `${where}.promises`)
    return out
  }
  return { MARK, calls, wrap }
})
vi.mock('fs', async (importOriginal) => {
  const w = fsSeen.wrap(await importOriginal<Record<string, unknown>>(), 'fs')
  return { ...w, default: w }
})
vi.mock('fs/promises', async (importOriginal) => {
  const w = fsSeen.wrap(await importOriginal<Record<string, unknown>>(), 'fs/promises')
  return { ...w, default: w }
})

import * as fs from 'fs'
import { IDENTITIES_ONLY_OPTION, execArgv, hostKeyNotKnown, keyFileOf, keyFileProblem, nodeSshRunner, openScriptStream, runScript, type SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { RemoteMachines, configKeepsPassword, type MachineStore, type MachinesDeps } from '../../../src/main/remote-helper/machines'
import { ASKING_WINDOW_MS, ASKPASS_TOKEN_ENV, AskpassBroker, machineThenConfigsPassword, type LeaseOptions, type SavedPasswordRead, type SignInLease, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { REMOTE_KEY_FILE_MAX } from '../../../src/shared/remote-machines'
import { MACHINE_REASON_WORDS, machineReasonText } from '../../../src/shared/machine-reason-words'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const N = '0'.repeat(32)
const D = '1'.repeat(32)
const I = '2'.repeat(32)
const SID = `rm${'3'.repeat(30)}`
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')
const E_DIAERESIS = String.fromCodePoint(0xeb)
/** A key file on this computer, as Windows names one and as macOS or Linux
 *  does: a space, an accent and an apostrophe in each (the marker is in its
 *  name, for the fs spy). */
const KEY_WIN = `C:\\Users\\Zo${E_DIAERESIS} O'Brien\\.ssh\\${fsSeen.MARK} ed25519`
const KEY_POSIX = `/home/zo${E_DIAERESIS} o'brien/.ssh/${fsSeen.MARK} ed25519`
const T: SshTarget = { host: 'node.lan', port: 22, user: 'dev' }
const SECRET = `pa ss'w${E_DIAERESIS}rd`
const PROMPT = "dev@node.lan's password: "

/** The path after -i, where -i <path> -o IdentitiesOnly=yes stand together, once; null where there is no -i. */
function keyArg(args: readonly string[]): string | null {
  const i = args.indexOf('-i')
  if (i < 0) {
    expect(args).not.toContain(IDENTITIES_ONLY_OPTION)
    return null
  }
  expect(args.filter((a) => a === '-i')).toHaveLength(1)
  expect(args.slice(i + 2, i + 4)).toEqual(['-o', IDENTITIES_ONLY_OPTION])
  expect(args.filter((a) => a === IDENTITIES_ONLY_OPTION)).toHaveLength(1)
  // Options, all of them, before the target.
  expect(i).toBeLessThan(args.indexOf('--'))
  return args[i + 1]
}

/** A Linux host named `name`. */
function host(name = 'node') {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', 'host-name': hex(name), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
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

function memoryStore(value: unknown = null): MachineStore & { value: unknown } {
  const s = { value, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

/** The credential store, in memory: what was saved, by machine id. */
function passwords() {
  const kept = new Map<string, string>()
  const store: NonNullable<MachinesDeps['machinePassword']> = {
    available: () => true,
    read: (did): SavedPasswordRead => (kept.has(did) ? { password: kept.get(did)! } : { missing: true }),
    save: (did, pw) => { kept.set(did, pw); return true },
    remove: (did) => { kept.delete(did); return true },
  }
  return { store, kept }
}

/** A sign-in that records each lease's options and each password given; the
 *  password given is the one the user typed (typed); `by` says how the
 *  machine let ssh in (signedInBy), else a password where one was given. */
function signIn(o: { by?: 'key' | 'password' | null; give?: false } = {}) {
  const s = {
    leases: [] as LeaseOptions[],
    given: [] as Array<[SshTarget, string]>,
    held: null as string | null,
    problem: () => null,
    lease: async (_t: unknown, _v: unknown, opts: LeaseOptions = {}) => { s.leases.push({ ...opts }); return null },
    retry: () => {},
    asking: () => {},
    typed: () => s.held,
    ...(o.give === false ? {} : { give: (t: SshTarget, pw: string) => { s.given.push([t, pw]); s.held = pw; return true } }),
    signedInBy: () => (o.by !== undefined ? o.by : s.held ? 'password' as const : 'key' as const),
    close: async () => {},
  }
  return s as SshSignIn & typeof s
}

let logs: string[] = []
function machines(ssh: FakeSsh, store: MachineStore = memoryStore(), pw: ReturnType<typeof passwords> = passwords()) {
  const m = new RemoteMachines({
    runner: ssh, store, bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => { logs.push(l) },
    machinePassword: pw.store,
  })
  // As remote-machines-handlers.ts plugs it in: every ssh to a machine reads its key file here.
  ssh.keyFile = (t) => m.keyFileFor(t)
  return m
}
beforeEach(() => { logs = []; fsSeen.calls.length = 0 })

const REQ = { host: 'node.lan', user: 'dev', port: 22, signIn: 'key' as const }

describe('the fs spy itself', () => {
  it('records a call that names the key file, and nothing else', () => {
    expect(fs.existsSync(KEY_POSIX)).toBe(false)
    fs.existsSync('/not-the-key')
    expect(fsSeen.calls).toEqual(['fs.existsSync'])
  })
})

describe('the one ssh argv builder: a key file is -i <path> plus IdentitiesOnly=yes', () => {
  it('two options, one argument each, before the target; a path with a space, an accent and an apostrophe stays one argument', () => {
    expect(IDENTITIES_ONLY_OPTION).toBe('IdentitiesOnly=yes')
    for (const keyFile of [KEY_WIN, KEY_POSIX, '~/.ssh/id_ed25519']) {
      const a = execArgv(T, { version: [9, 6], keyFile }, 'CMD')
      expect(keyArg(a)).toBe(keyFile)
      expect(a.filter((x) => x === keyFile)).toHaveLength(1)
      expect(a.slice(-3)).toEqual(['--', 'node.lan', 'CMD'])
      // Nothing else changes: without those four arguments it is the argv with none.
      const i = a.indexOf('-i')
      expect([...a.slice(0, i), ...a.slice(i + 4)]).toEqual(execArgv(T, { version: [9, 6] }, 'CMD'))
    }
    // With an askpass's password options too.
    const p = execArgv(T, { version: [9, 6], keyFile: KEY_POSIX, password: true, userOnly: true, noPassword: true }, 'C')
    expect(keyArg(p)).toBe(KEY_POSIX)
  })

  it('none given: no -i and no IdentitiesOnly, the argv exactly as before (the user\'s own keys and agent)', () => {
    const a = execArgv(T, { version: [9, 6] }, 'CMD')
    expect(keyArg(a)).toBeNull()
    expect(execArgv(T, { version: [9, 6], keyFile: undefined }, 'CMD')).toEqual(a)
  })

  it('a path ssh would read as its own, or that is not one plain line, is refused before anything starts', () => {
    const bad: Array<[unknown, RegExp]> = [
      ['', /no key file path/], [42, /no key file path/], [null, /no key file path/],
      ['x'.repeat(REMOTE_KEY_FILE_MAX + 1), /over 1024 characters/],
      ['/home/dev/.ssh/a\nb', /control or invisible/], ['/home/dev/.ssh/a\0', /control or invisible/], [`/home/dev/.ssh/a${String.fromCharCode(0x200b)}`, /control or invisible/],
      [' /home/dev/.ssh/k', /white space/], ['/home/dev/.ssh/k ', /white space/],
      ['-oProxyCommand=evil', /starts with a dash/],
      ['/home/%u/.ssh/k', /% or \$\{/], ['/home/${HOME}/.ssh/k', /% or \$\{/],
    ]
    for (const [k, why] of bad) {
      expect(keyFileProblem(k), JSON.stringify(k)).toMatch(why)
      if (typeof k === 'string') expect(() => execArgv(T, { version: [9, 6], keyFile: k }, 'C'), JSON.stringify(k)).toThrow('The machine cannot be reached through the session helper: ')
    }
    expect(keyFileProblem('x'.repeat(REMOTE_KEY_FILE_MAX))).toBeNull()
    for (const k of [KEY_WIN, KEY_POSIX, '~/.ssh/id_ed25519', 'id_rsa']) expect(keyFileProblem(k), k).toBeNull()
  })
})

describe('every ssh the runner starts gets its key file (runScript, openScriptStream), on a POSIX and a Windows remote', () => {
  it('a one-shot exec on a POSIX machine and on a Windows machine', async () => {
    const posix = new FakeSsh({ answer: () => ({ stdout: '' }) })
    posix.keyFile = () => KEY_WIN
    await runScript(posix, T, 'probe', [N, D, I])
    const win = new FakeWindowsSsh({ answer: () => ({ stdout: '' }) })
    win.keyFile = () => KEY_POSIX
    await runScript(win, T, 'probe', [N, D, I, 'claude'], { host: { flavour: 'windows', outerShell: 'powershell' } })
    expect(win.windows).toEqual([true])
    expect(keyArg(posix.calls[0].args)).toBe(KEY_WIN)
    expect(keyArg(win.calls[0].args)).toBe(KEY_POSIX)
    expect(fsSeen.calls).toEqual([])
  })

  it('a bridge (a tab\'s stream)', async () => {
    const ssh = new FakeSsh({ answer: () => ({ stdout: '' }) })
    ssh.keyFile = () => KEY_WIN
    const opened = await openScriptStream(ssh, T, 'bridge', [N, D, I, HELPER.folder, SHA, SID], N, 5_000)
    await opened.result
    expect(ssh.calls[0].script).toBe('bridge')
    expect(keyArg(ssh.calls[0].args)).toBe(KEY_WIN)
    expect(fsSeen.calls).toEqual([])
  })

  it('none from the runner (no resolver, null, one that throws): no -i', async () => {
    for (const keyFile of [undefined, () => null, () => { throw new Error('records unread') }]) {
      const ssh = new FakeSsh({ answer: () => ({ stdout: '' }) })
      if (keyFile) ssh.keyFile = keyFile
      expect(keyFileOf(ssh, T)).toBeUndefined()
      await runScript(ssh, T, 'probe', [N, D, I])
      expect(keyArg(ssh.calls[0].args)).toBeNull()
    }
  })

  it('nodeSshRunner hands its key file resolver on, and has none when given none', () => {
    const resolve = (t: SshTarget) => (t.host === 'node.lan' ? KEY_POSIX : null)
    const r = nodeSshRunner(() => 'ssh', {}, undefined, resolve)
    expect(keyFileOf(r, T)).toBe(KEY_POSIX)
    expect(keyFileOf(r, { ...T, host: 'other.lan' })).toBeUndefined()
    expect(nodeSshRunner(() => 'ssh', {}).keyFile).toBeUndefined()
  })
})

describe('a key file given at Connect (machines.ts)', () => {
  it('Connect\'s look, Add and every later Check pass it; the record keeps the path; the file is never opened', async () => {
    const ssh = new FakeSsh(host())
    const store = memoryStore()
    const m = machines(ssh, store)
    const a = await m.connect({ ...REQ, keyFile: KEY_WIN })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(ssh.calls.length).toBeGreaterThan(0)
    for (const c of ssh.calls) expect(keyArg(c.args), c.script).toBe(KEY_WIN)
    // Connect over: nothing is held for that address until Add.
    expect(m.keyFileFor(T)).toBeNull()
    const looked = ssh.calls.length
    expect((await m.add(a.ask.token)).ok).toBe(true)
    expect(ssh.calls.length).toBeGreaterThan(looked)
    expect(m.list()[0]).toMatchObject({ keyFile: KEY_WIN, signIn: 'key' })
    expect(m.keyFileFor(T)).toBe(KEY_WIN)
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    for (const c of ssh.calls) expect(keyArg(c.args), c.script).toBe(KEY_WIN)
    // A Check keeps it (withConnectOf), and so does a rename.
    expect(m.list()[0].keyFile).toBe(KEY_WIN)
    expect((await m.rename(m.list()[0].did, 'Node')).ok).toBe(true)
    expect(m.list()[0].keyFile).toBe(KEY_WIN)
    // Another user at that address is another machine: not its key file.
    expect(m.keyFileFor({ ...T, user: 'root' })).toBeNull()
    expect(fsSeen.calls).toEqual([])
  })

  it('none given: no -i at Connect, Add or Check, and the record has no key file field', async () => {
    const ssh = new FakeSsh(host())
    const m = machines(ssh)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m.add(a.ask.token)).ok).toBe(true)
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    for (const c of ssh.calls) expect(keyArg(c.args), c.script).toBeNull()
    expect(m.list()[0]).not.toHaveProperty('keyFile')
    expect(m.keyFileFor(T)).toBeNull()
  })

  it('an upgraded beta.31 record (no sign-in, no key file) reads as Key with the user\'s own keys; a key file that breaks the rule in a record is not read', async () => {
    const ssh = new FakeSsh(host())
    const store = memoryStore()
    const m = machines(ssh, store)
    const a = await m.connect({ ...REQ, keyFile: KEY_POSIX })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m.add(a.ask.token)).ok).toBe(true)
    const file = store.value as { machines: Array<Record<string, unknown>> }
    // As beta.31 wrote it: no sign-in, no host keys, no key file.
    delete file.machines[0].signIn
    delete file.machines[0].keyFile
    delete file.machines[0].hostKeys
    expect(m.list()[0].signIn).toBeUndefined()
    expect(m.list()[0].keyFile).toBeUndefined()
    expect(m.keyFileFor(T)).toBeNull()
    expect(m.machinePasswordFor(T)).toBeNull()
    ssh.calls.length = 0
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    for (const c of ssh.calls) expect(keyArg(c.args), c.script).toBeNull()
    // A record edited by hand: a key file ssh would read as an option is dropped on read
    // (the Check wrote the file anew: this edits the one there now).
    const now = store.value as { machines: Array<Record<string, unknown>> }
    expect(now).not.toBe(file)
    now.machines[0].keyFile = '-oProxyCommand=evil'
    expect(store.value).toBe(now)
    expect(m.list()[0].keyFile).toBeUndefined()
    expect(m.keyFileFor(T)).toBeNull()
  })

  it('Connect refuses, before contact and with its code, a key file that breaks the rule and a key file on the Password side', async () => {
    const ssh = new FakeSsh(host())
    ssh.signIn = signIn()
    const m = machines(ssh)
    const r = await m.connect({ ...REQ, keyFile: '-oProxyCommand=evil' })
    expect(r).toMatchObject({ ok: false, messageCode: 'key-file-refused', messageData: 'the key file path starts with a dash' })
    expect(r.ok ? '' : r.message).toBe('That key file cannot be given to ssh: the key file path starts with a dash.')
    expect(await m.connect({ ...REQ, keyFile: 42 })).toMatchObject({ ok: false, messageCode: 'key-file-refused' })
    expect(await m.connect({ ...REQ, signIn: 'password', keyFile: KEY_WIN })).toMatchObject({ ok: false, messageCode: 'target-refused' })
    expect(ssh.calls).toHaveLength(0)
    expect(machineReasonText('key-file-refused')).toBe(MACHINE_REASON_WORDS['key-file-refused'].line)
  })
})

describe('a password typed in the Add panel (machines.ts)', () => {
  it('Connect gives it to the askpass for this machine, Add keeps it under the machine\'s id; it is in no record, answer or log line', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn()
    ssh.signIn = sign
    const pw = passwords()
    const store = memoryStore()
    const m = machines(ssh, store, pw)
    const a = await m.connect({ ...REQ, signIn: 'password', password: SECRET })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(sign.given).toEqual([[T, SECRET]])
    // The look's first connection takes no saved password: the askpass answers ssh's prompt with what was given.
    expect(sign.leases[0]).toEqual({ firstConnection: true })
    expect(JSON.stringify(a)).not.toContain(SECRET)
    expect((await m.add(a.ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    expect([...pw.kept]).toEqual([[did, SECRET]])
    expect(m.list()[0].signIn).toBe('password')
    expect(m.machinePasswordFor(T)).toEqual({ password: SECRET })
    expect(JSON.stringify(store.value)).not.toContain(SECRET)
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.join('\n')).not.toContain(SECRET)
    expect(ssh.calls.map((c) => c.args.join(' ')).join('\n')).not.toContain(SECRET)
  })

  it('Connect refuses, before contact, a password ssh cannot take, and a password on the Key side; neither is ever said back', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn()
    ssh.signIn = sign
    const m = machines(ssh)
    const broken = `${SECRET}\nsecond line`
    const r = await m.connect({ ...REQ, signIn: 'password', password: broken })
    expect(r).toMatchObject({ ok: false, messageCode: 'password-refused', messageData: 'it holds a line break' })
    expect(JSON.stringify(r)).not.toContain(SECRET)
    expect(await m.connect({ ...REQ, signIn: 'password', password: 'x'.repeat(1025) })).toMatchObject({ ok: false, messageCode: 'password-refused', messageData: 'it is longer than 1024 bytes' })
    expect(await m.connect({ ...REQ, signIn: 'password', password: '' })).toMatchObject({ ok: false, messageCode: 'password-refused' })
    expect(await m.connect({ ...REQ, password: SECRET })).toMatchObject({ ok: false, messageCode: 'target-refused' })
    expect(sign.given).toEqual([])
    expect(ssh.calls).toHaveLength(0)
    expect(logs.join('\n')).not.toContain(SECRET)
  })
})

describe('the askpass: a password given before ssh asks (give), and how the machine let ssh in (signedInBy)', () => {
  const PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
  const brokers: AskpassBroker[] = []
  afterEach(async () => { for (const b of brokers.splice(0)) await b.close() })
  function broker() {
    let clock = 1_000_000
    const asked: unknown[] = []
    const b = new AskpassBroker({
      platform: process.platform, program: () => PROGRAM, exists: () => true, password: () => ({ none: true }),
      log: (l) => { logs.push(l) }, ask: async (q) => { asked.push(q); return null }, now: () => clock,
    })
    brokers.push(b)
    return { b, asked, later: (ms: number) => { clock += ms } }
  }
  async function leaseOf(b: AskpassBroker, o: { firstConnection?: boolean } = {}): Promise<SignInLease> {
    const l = await b.lease(T, [9, 5], o)
    if (l === null || 'keyOnly' in l) throw new Error(`no lease: ${JSON.stringify(l)}`)
    return l
  }
  const prompt = (b: AskpassBroker, l: SignInLease) => b.answer(`AICC-ASKPASS 1 ${l.env[ASKPASS_TOKEN_ENV]} ${hex(PROMPT)}`)

  it('answers ssh\'s password prompt on a first connection, after accept-new, with no question; the machine let it in with a password', async () => {
    const { b, asked } = broker()
    expect(b.give(T, SECRET)).toBe(true)
    const l = await leaseOf(b, { firstConnection: true })
    expect(l.acceptNew).toBe(true)
    expect(l.noPassword).toBeUndefined()
    expect(await prompt(b, l)).toBe(`ok ${hex(SECRET)}\n`)
    expect(asked).toEqual([])
    expect(b.typed(T)).toBe(SECRET)
    expect(l.end({ code: 0, stderr: '' })).toBeNull()
    expect(b.signedInBy(T)).toBe('password')
    // Another machine's is its own.
    expect(b.signedInBy({ ...T, port: 2222 })).toBeNull()
    expect(logs.join('\n')).not.toContain(SECRET)
  })

  it('one the machine refuses is dropped at once, and nothing reads as signed in; one past the asking window is held no more', async () => {
    const { b, later } = broker()
    expect(b.give(T, SECRET)).toBe(true)
    const l = await leaseOf(b, { firstConnection: true })
    expect(await prompt(b, l)).toBe(`ok ${hex(SECRET)}\n`)
    l.end({ code: 255, stderr: 'dev@node.lan: Permission denied (publickey,password).' })
    expect(b.typed(T)).toBeNull()
    expect(b.signedInBy(T)).toBeNull()
    expect(b.give(T, SECRET)).toBe(true)
    later(ASKING_WINDOW_MS + 1)
    expect(b.typed(T)).toBeNull()
  })

  it('refuses what ssh\'s question would refuse: nothing, a line break, over 1024 bytes', () => {
    const { b } = broker()
    for (const bad of ['', 'a\nb', 'a\rb', 'a\0b', 'x'.repeat(1025)]) {
      expect(b.give(T, bad), JSON.stringify(bad.slice(0, 8))).toBe(false)
      expect(b.typed(T)).toBeNull()
    }
  })

  it('a machine that let ssh in with no password reads key; a press of Check or Add (retry) and close() forget it', async () => {
    const { b } = broker()
    b.retry(T)
    const l = await leaseOf(b)
    expect(l.end({ code: 0, stderr: '' })).toBeNull()
    expect(b.signedInBy(T)).toBe('key')
    b.retry(T)
    expect(b.signedInBy(T)).toBeNull()
    const again = await leaseOf(b)
    again.end({ code: 0, stderr: '' })
    expect(b.signedInBy(T)).toBe('key')
    await b.close()
    expect(b.signedInBy(T)).toBeNull()
  })
})

describe('the sign-in that worked is recorded (item 4)', () => {
  const CONFIGS = [{ id: 'cfg-pw', label: 'Node', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev', hasPassword: true } }]

  it('a machine added from a saved config whose password let it in reads password, never key; with no reading it keeps the rule before', async () => {
    for (const [by, want] of [['password', 'password'], ['key', 'key'], [null, undefined]] as const) {
      const ssh = new FakeSsh(host())
      ssh.signIn = signIn({ by })
      const pw = passwords()
      const m = machines(ssh, memoryStore(), pw)
      const ask = await m.prepare(CONFIGS, 'cfg-pw')
      if (!ask.ok) throw new Error(JSON.stringify(ask))
      expect((await m.add(ask.token)).ok).toBe(true)
      expect(m.list()[0].signIn, String(by)).toBe(want)
      // Its password stays the config's: nothing is copied under the machine.
      expect([...pw.kept]).toEqual([])
    }
  })

  it('Connect: Key chosen and a password let it in reads password; Password chosen, typed, and a key let it in reads key and keeps no password', async () => {
    const one = new FakeSsh(host())
    one.signIn = signIn({ by: 'password' })
    const m1 = machines(one)
    const a = await m1.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m1.add(a.ask.token)).ok).toBe(true)
    expect(m1.list()[0].signIn).toBe('password')

    const two = new FakeSsh(host())
    two.signIn = signIn({ by: 'key' })
    const pw = passwords()
    const m2 = machines(two, memoryStore(), pw)
    const b = await m2.connect({ ...REQ, signIn: 'password', password: SECRET })
    if (!b.ok || b.kind !== 'new') throw new Error(JSON.stringify(b))
    expect((await m2.add(b.ask.token)).ok).toBe(true)
    expect(m2.list()[0].signIn).toBe('key')
    expect([...pw.kept]).toEqual([])
  })
})

describe('Fill from config\'s saved password (item 5)', () => {
  const pwCfg = (id: string, s: Record<string, unknown>) => ({ id, label: id, sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev', hasPassword: true, ...s } })
  const CONFIGS = [
    pwCfg('cfg-pw', {}),
    pwCfg('cfg-other-host', { host: 'other.lan' }),
    pwCfg('cfg-other-port', { port: 2222 }),
    pwCfg('cfg-other-user', { username: 'root' }),
    pwCfg('cfg-key', { hasPassword: undefined }),
    // A stable user's config saved by an older build, with no port: 22, as the askpass reads it.
    { id: 'cfg-legacy', label: 'Legacy', sessionType: 'ssh', sshConfig: { host: 'node.lan', username: 'dev', hasPassword: true } },
    { id: 'cfg-local', label: 'Local', sessionType: 'local' },
  ]

  it('Connect\'s first contact takes the filled config\'s saved password, read at the ssh, only for exactly that machine; nothing is copied', async () => {
    for (const id of ['cfg-pw', 'cfg-legacy']) {
      const ssh = new FakeSsh(host())
      const sign = signIn({ by: 'password' })
      ssh.signIn = sign
      const pw = passwords()
      const store = memoryStore()
      const m = machines(ssh, store, pw)
      const a = await m.connect({ ...REQ, signIn: 'password', fromConfig: id }, CONFIGS)
      if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
      expect(sign.leases[0], id).toEqual({ firstConnection: true, ownPassword: true })
      expect(sign.given).toEqual([])
      const before = sign.leases.length
      expect((await m.add(a.ask.token)).ok).toBe(true)
      expect(sign.leases[before], id).toEqual({ firstConnection: true, ownPassword: true })
      expect(m.list()[0].signIn).toBe('password')
      expect([...pw.kept]).toEqual([])
      expect(JSON.stringify(store.value)).not.toContain(id)
      // Its next ssh reads the config's, through the machine's own first (none there).
      expect(machineThenConfigsPassword(m.machinePasswordFor(T), CONFIGS, T, (c) => (c === id ? { password: 'saved' } : { missing: true }))).toEqual({ password: 'saved' })
    }
  })

  it('not for another machine\'s config, a config with no password, an id that is not there, the Key side, or with a password typed', async () => {
    const cases: Array<[Record<string, unknown>, unknown]> = [
      [{ signIn: 'password', fromConfig: 'cfg-other-host' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-other-port' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-other-user' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-key' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-local' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-gone' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-pw' }, undefined],
      [{ signIn: 'key', fromConfig: 'cfg-pw' }, CONFIGS],
      [{ signIn: 'password', fromConfig: 'cfg-pw', password: SECRET }, CONFIGS],
    ]
    for (const [req, configs] of cases) {
      const ssh = new FakeSsh(host())
      const sign = signIn()
      ssh.signIn = sign
      const a = await machines(ssh).connect({ ...REQ, ...req }, configs)
      expect(a.ok, JSON.stringify(req)).toBe(true)
      expect(sign.leases[0], JSON.stringify(req)).toEqual({ firstConnection: true })
    }
  })

  it('a config id of the wrong shape is refused before contact', async () => {
    for (const fromConfig of ['../x', '', 'a b', 'x'.repeat(129), 5, null]) {
      const ssh = new FakeSsh(host())
      ssh.signIn = signIn()
      expect(await machines(ssh).connect({ ...REQ, signIn: 'password', fromConfig }, CONFIGS), JSON.stringify(fromConfig)).toMatchObject({ ok: false, messageCode: 'target-refused' })
      expect(ssh.calls).toHaveLength(0)
    }
  })

  it('configKeepsPassword: only an SSH config that keeps a password for exactly that user, address and port', () => {
    expect(configKeepsPassword(CONFIGS, 'cfg-pw', T)).toBe(true)
    expect(configKeepsPassword(CONFIGS, 'cfg-legacy', T)).toBe(true)
    expect(configKeepsPassword(CONFIGS, 'cfg-legacy', { ...T, port: 2222 })).toBe(false)
    for (const id of ['cfg-other-host', 'cfg-other-port', 'cfg-other-user', 'cfg-key', 'cfg-local', 'nope']) expect(configKeepsPassword(CONFIGS, id, T), id).toBe(false)
    expect(configKeepsPassword(null, 'cfg-pw', T)).toBe(false)
    expect(configKeepsPassword({ 'cfg-pw': CONFIGS[0] }, 'cfg-pw', T)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// The fix round of step L5.5 (the independent review's findings 1, 3 and 7).
// ---------------------------------------------------------------------------

describe('the sign-in that worked, where the askpass gives no reading (fix round, finding 1)', () => {
  const PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\resources\\helper\\aicc-helper.exe' : '/opt/aicc/resources/helper/aicc-helper'
  const brokers: AskpassBroker[] = []
  afterEach(async () => { for (const b of brokers.splice(0)) await b.close() })
  /** A real askpass whose `ssh -G` reading says the machine is reached through a jump host (or none was read): it gives no lease. */
  function jumpBroker(jump: boolean | null): AskpassBroker {
    const b = new AskpassBroker({
      platform: process.platform, program: () => PROGRAM, exists: () => true, password: () => ({ none: true }),
      jump: async () => jump, log: (l) => { logs.push(l) }, ask: async () => null, now: () => 1_000_000,
    })
    brokers.push(b)
    return b
  }

  it.each([['a jump host or a proxy command', true], ['a configuration ssh -G did not read', null]] as const)('a password typed for a machine reached through %s was never sent: the key let it in, so it reads key and keeps no password', async (_why, jump) => {
    const b = jumpBroker(jump)
    const ssh = new FakeSsh(host())
    ssh.signIn = b
    const pw = passwords()
    const store = memoryStore()
    const m = machines(ssh, store, pw)
    const a = await m.connect({ ...REQ, signIn: 'password', password: SECRET })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    // The askpass held the password and gave no lease: nothing went to the machine.
    expect(b.typed(T)).toBe(SECRET)
    expect(b.signedInBy(T)).toBeNull()
    expect((await m.add(a.ask.token)).ok).toBe(true)
    expect(m.list()[0].signIn).toBe('key')
    expect([...pw.kept]).toEqual([])
    expect(JSON.stringify(store.value)).not.toContain(SECRET)
    expect(logs.join('\n')).not.toContain(SECRET)
  })

  it('a sign-in with no reading at all (no signedInBy) keeps the rule before: what was typed reads password', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn()
    delete (sign as { signedInBy?: unknown }).signedInBy
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password', password: SECRET })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m.add(a.ask.token)).ok).toBe(true)
    expect(m.list()[0].signIn).toBe('password')
    expect([...pw.kept]).toEqual([[m.list()[0].did, SECRET]])
  })

  it('Add keeps a typed password only when Add\'s own ssh signed in with it', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn({ by: 'password' })
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password', password: SECRET })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    // Between the question and the yes the machine took a key (an agent loaded, say): Add's ssh sent no password.
    sign.signedInBy = () => 'key'
    expect((await m.add(a.ask.token)).ok).toBe(true)
    expect(m.list()[0].signIn).toBe('key')
    expect([...pw.kept]).toEqual([])
  })
})

describe('Key chosen, the key failed, and the user typed the password in ssh\'s question (fix round, finding 7)', () => {
  it('the password that let the machine in is the machine\'s: it reads password and the answer is kept under its id, so no step asks again', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn({ by: 'password' })
    // The user's answer to ssh's question, held for the run, as the real askpass holds it.
    const lease = sign.lease
    sign.lease = async (t, v, o) => { sign.held = SECRET; return lease(t, v, o) }
    ssh.signIn = sign
    const pw = passwords()
    const store = memoryStore()
    const m = machines(ssh, store, pw)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(sign.given).toEqual([])
    expect((await m.add(a.ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    expect(m.list()[0].signIn).toBe('password')
    expect([...pw.kept]).toEqual([[did, SECRET]])
    expect(m.machinePasswordFor(T)).toEqual({ password: SECRET })
    expect(JSON.stringify(store.value)).not.toContain(SECRET)
    expect(logs.join('\n')).not.toContain(SECRET)
  })

  // Round F4n finding 5, scope honesty: Connect checks the credential store only
  // on the Password side. On the Key side the answer to ssh's question may meet a
  // store that cannot keep it (Linux with no keyring). The record still reads
  // password, because that is what let the machine in; nothing is kept, Add logs
  // that, and the machine asks at each press (machinePasswordFor finds none).
  it('where the credential store cannot keep the answer, the record still reads password, nothing is kept, Add logs it and the machine asks at each press', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn({ by: 'password' })
    const lease = sign.lease
    sign.lease = async (t, v, o) => { sign.held = SECRET; return lease(t, v, o) }
    ssh.signIn = sign
    const pw = passwords()
    pw.store.available = () => false
    pw.store.save = () => false
    const store = memoryStore()
    const m = machines(ssh, store, pw)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m.add(a.ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    expect(m.list()[0].signIn).toBe('password')
    expect([...pw.kept]).toEqual([])
    expect(m.machinePasswordFor(T)).toEqual({ missing: true })
    expect(logs.some((l) => l.includes(`(${did.slice(0, 8)}): its password could not be kept in the credential store; its next sign-in asks for it`))).toBe(true)
    expect(JSON.stringify(store.value)).not.toContain(SECRET)
    expect(logs.join('\n')).not.toContain(SECRET)
  })

  it('a key that let it in keeps no password, whatever was held', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn({ by: 'key' })
    sign.held = SECRET
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    const before = sign.leases.length
    expect((await m.add(a.ask.token)).ok).toBe(true)
    // What was held is not the machine's, so Add's first connection takes no saved password either.
    expect(sign.leases[before]).toEqual({ firstConnection: true })
    expect(m.list()[0].signIn).toBe('key')
    expect([...pw.kept]).toEqual([])
  })
})

describe('hostKeyNotKnown: strict checking found no key for the machine (fix round, finding 3)', () => {
  const r = (stderr: string, code: number | null = 255) => ({ code, stderr })
  it('is true for a host key not known, with the line ends of any platform; false for a key that changed, any other end, or another exit', () => {
    expect(hostKeyNotKnown(r('No ED25519 host key is known for node.lan and you have requested strict checking.\r\nHost key verification failed.\r\n'))).toBe(true)
    expect(hostKeyNotKnown(r('Host key verification failed.\n'))).toBe(true)
    expect(hostKeyNotKnown(r('@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@\nHost key verification failed.\n'))).toBe(false)
    expect(hostKeyNotKnown(r('Host key for node.lan has changed and you have requested strict checking.\nHost key verification failed.\n'))).toBe(false)
    expect(hostKeyNotKnown(r('Host key for node.lan was revoked and you have requested strict checking.\nHost key verification failed.\n'))).toBe(false)
    expect(hostKeyNotKnown(r('Offending ED25519 key in /home/dev/.ssh/known_hosts:3\nHost key verification failed.\n'))).toBe(false)
    expect(hostKeyNotKnown(r('dev@node.lan: Permission denied (publickey,password).'))).toBe(false)
    expect(hostKeyNotKnown(r('Host key verification failed.\n', 1))).toBe(false)
    expect(hostKeyNotKnown(r('Host key verification failed.\n', null))).toBe(false)
  })

  // Round F4n finding 4: the other two ways OpenSSH refuses a revoked key, both
  // ending in the same "Host key verification failed." (the strings are in
  // ssh.exe: HOST_REVOKED's banner and its "is marked as revoked" line, and the
  // RevokedHostKeys line). A revoked key is no key "not known yet".
  it('is false for a key OpenSSH refuses as revoked: its own banner and "marked as revoked" line, the RevokedHostKeys line, each alone and together', () => {
    const END = 'Host key verification failed.\r\n'
    const BANNER = '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@       WARNING: REVOKED HOST KEY DETECTED!               @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n'
    const MARKED = 'The ED25519 host key for node.lan is marked as revoked.\r\n'
    const BY_FILE = 'Host key ED25519 SHA256:abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG revoked by file /home/dev/.ssh/revoked_keys\r\n'
    // OpenSSH's own HOST_REVOKED output, whole.
    expect(hostKeyNotKnown(r(`${BANNER}${MARKED}This could mean that a stolen key is being used to\r\nimpersonate this host.\r\n${END}`))).toBe(false)
    // Each of its lines alone, and the RevokedHostKeys line.
    expect(hostKeyNotKnown(r(`${BANNER}${END}`))).toBe(false)
    expect(hostKeyNotKnown(r(`${MARKED}${END}`))).toBe(false)
    expect(hostKeyNotKnown(r(`${BY_FILE}${END}`))).toBe(false)
    // The same, with a Unix line end.
    expect(hostKeyNotKnown(r(`${MARKED.replace(/\r/g, '')}${END.replace(/\r/g, '')}`))).toBe(false)
    // The words that mean "not known" still do, beside them: a key not known is not a revoked one.
    expect(hostKeyNotKnown(r(`No ED25519 host key is known for node.lan and you have requested strict checking.\r\n${END}`))).toBe(true)
  })
})

describe('Fill from config\'s saved password on a host key not known yet (fix round, finding 3)', () => {
  const CONFIGS = [{ id: 'cfg-pw', label: 'cfg-pw', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev', hasPassword: true } }]
  const UNKNOWN_KEY = 'No ED25519 host key is known for node.lan and you have requested strict checking.\r\nHost key verification failed.\r\n'
  const CHANGED_KEY = '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@\r\nHost key for node.lan has changed and you have requested strict checking.\r\nHost key verification failed.\r\n'
  /** A host whose key ssh does not know until a connection with accept-new keeps it; `never`: it never will (a changed key). */
  function strictHost(stderr: string, never = false) {
    const base = host()
    let known = false
    return {
      answer: (c: ExecCall): FakeAnswer => {
        if (!never && c.args.includes('StrictHostKeyChecking=accept-new')) known = true
        if (c.args.includes('StrictHostKeyChecking=yes') && !known) return { code: 255, stderr }
        return base.answer(c)
      },
    }
  }
  /** A sign-in that gives a lease (a password one: strict host key checking) only where the saved password is taken;
   *  without it, ssh's question is answered with the user's password (`typed`) or a key lets the machine in. */
  function ownSignIn(o: { by?: 'key' | 'password'; typed?: boolean } = {}) {
    const s = signIn({ by: o.by ?? 'password' })
    s.lease = async (_t, _v, opts = {}) => { s.leases.push({ ...opts }); if (!opts.ownPassword && o.typed !== false) s.held = SECRET; return opts.ownPassword ? { env: {}, end: () => null } : null }
    return s
  }
  const strictOf = (c: ExecCall) => c.args.find((a) => a.startsWith('StrictHostKeyChecking='))

  it('the saved password stays home; Connect asks again as ssh asks (accept-new, the user\'s own question), and what they type is the machine\'s', async () => {
    const ssh = new FakeSsh(strictHost(UNKNOWN_KEY))
    const sign = ownSignIn()
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw' }, CONFIGS)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(sign.leases).toEqual([{ firstConnection: true, ownPassword: true }, { firstConnection: true }])
    expect(ssh.calls.map(strictOf).slice(0, 2)).toEqual(['StrictHostKeyChecking=yes', 'StrictHostKeyChecking=accept-new'])
    expect(logs.some((l) => l.includes('saved password was not sent'))).toBe(true)
    expect((await m.add(a.ask.token)).ok).toBe(true)
    // The question's password is the machine's, kept under its id; the config's saved one was never copied.
    expect([...pw.kept]).toEqual([[m.list()[0].did, SECRET]])
    expect(m.list()[0].signIn).toBe('password')
    expect(logs.join('\n')).not.toContain(SECRET)
  })

  it('the second look is the user\'s own: a key that lets the machine in leaves Add no saved password to take either', async () => {
    const ssh = new FakeSsh(strictHost(UNKNOWN_KEY))
    const sign = ownSignIn({ by: 'key', typed: false })
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw' }, CONFIGS)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    const before = sign.leases.length
    expect((await m.add(a.ask.token)).ok).toBe(true)
    // Add's first connection: no saved password (the config's is not in play any more), and none is kept.
    expect(sign.leases[before]).toEqual({ firstConnection: true })
    expect(m.list()[0].signIn).toBe('key')
    expect([...pw.kept]).toEqual([])
  })

  it('a host key that is known takes the saved password at once, with no second look', async () => {
    const ssh = new FakeSsh(host())
    const sign = ownSignIn()
    ssh.signIn = sign
    const a = await machines(ssh).connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw' }, CONFIGS)
    expect(a.ok).toBe(true)
    expect(sign.leases).toEqual([{ firstConnection: true, ownPassword: true }])
  })

  it('a host key that has CHANGED is not asked again: the refusal stands and no second ssh is started', async () => {
    const ssh = new FakeSsh(strictHost(CHANGED_KEY, true))
    const sign = ownSignIn()
    ssh.signIn = sign
    const a = await machines(ssh).connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw' }, CONFIGS)
    expect(a).toMatchObject({ ok: false })
    expect(JSON.stringify(a)).toContain('host key')
    expect(sign.leases).toEqual([{ firstConnection: true, ownPassword: true }])
    expect(ssh.calls).toHaveLength(1)
  })

  // Round F4n finding 4: OpenSSH refuses a revoked key before any sign-in, in every
  // StrictHostKeyChecking mode, so no password goes. Read as "not known yet" it
  // cost a second ssh to the machine and a log line that was not true.
  it.each([
    ['its own banner and "marked as revoked" line', '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@       WARNING: REVOKED HOST KEY DETECTED!               @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\nThe ED25519 host key for node.lan is marked as revoked.\r\nThis could mean that a stolen key is being used to\r\nimpersonate this host.\r\nHost key verification failed.\r\n'],
    ['the RevokedHostKeys line', 'Host key ED25519 SHA256:abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG revoked by file /home/dev/.ssh/revoked_keys\r\nHost key verification failed.\r\n'],
  ])('a host key that is REVOKED (%s) is not asked again: the refusal stands, no second ssh, and no log line says it is not known yet', async (_why, stderr) => {
    const ssh = new FakeSsh(strictHost(stderr, true))
    const sign = ownSignIn()
    ssh.signIn = sign
    const a = await machines(ssh).connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw' }, CONFIGS)
    expect(a).toMatchObject({ ok: false })
    expect(JSON.stringify(a)).toContain('host key')
    expect(sign.leases).toEqual([{ firstConnection: true, ownPassword: true }])
    expect(ssh.calls).toHaveLength(1)
    expect(strictOf(ssh.calls[0])).toBe('StrictHostKeyChecking=yes')
    expect(logs.some((l) => l.includes('host key is not known yet'))).toBe(false)
  })

  it('a password typed in the panel is no saved password: the first look is accept-new from the start, as before', async () => {
    const ssh = new FakeSsh(strictHost(UNKNOWN_KEY, true))
    const sign = ownSignIn()
    ssh.signIn = sign
    // Nothing here is the saved password's: ownPassword is false, so the lease gives accept-new from the start.
    const a = await machines(ssh).connect({ ...REQ, signIn: 'password', fromConfig: 'cfg-pw', password: SECRET }, CONFIGS)
    expect(a.ok).toBe(true)
    expect(sign.leases).toEqual([{ firstConnection: true }])
    expect(strictOf(ssh.calls[0])).toBe('StrictHostKeyChecking=accept-new')
  })
})
