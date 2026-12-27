/**
 * 2.1.3-beta.32 lane L5.2 and L5.3 (plan D38, D40, D41, D56, A8, A9):
 * Connect, Add by the machine itself, and the machine's own sign-in.
 * Against a fake ssh (fake-ssh.ts): nothing leaves this computer.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createHash } from 'crypto'
import { CONSENT_TTL_MS, HOST_KEYS_MAX, MACHINE_TEXT, RemoteMachines, hostKeyFingerprint, readHostKeys, type MachineStore, type MachinesDeps } from '../../../src/main/remote-helper/machines'
import { HOST_KEY_READS, HOST_KEY_TYPES, scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsScriptSpec } from '../../../src/main/remote-helper/scripts-windows'
import { ASKPASS_TEXT, machineThenConfigsPassword, type LeaseOptions, type SavedPasswordRead, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import { REMOTE_ADDRESS_MAX } from '../../../src/shared/remote-machines'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')

/** An OpenSSH public key line of `type` whose key bytes are `fill`. */
function keyLine(type: string, fill: number, comment = 'root@box'): { line: string; fingerprint: string } {
  const name = Buffer.from(type, 'latin1')
  const body = Buffer.alloc(32, fill)
  const blob = Buffer.concat([Buffer.from([0, 0, 0, name.length]), name, Buffer.from([0, 0, 0, body.length]), body])
  return { line: `${type} ${blob.toString('base64')} ${comment}`, fingerprint: `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}` }
}
const KEY_A = keyLine('ssh-ed25519', 1)
const KEY_B = keyLine('ssh-ed25519', 2)

/** A Linux host named `name` whose probe prints host key `key`. */
function host(o: { name?: string; key?: string } = {}) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', ...(o.name ? { 'host-name': hex(o.name) } : {}), ...(o.key ? { 'host-key-ed25519': hex(`${o.key}\n`) } : {}), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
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

/** The credential store, in memory: what was saved and removed, by machine id. */
function passwords(available = true) {
  const kept = new Map<string, string>()
  const removed: string[] = []
  const store: NonNullable<MachinesDeps['machinePassword']> = {
    available: () => available,
    read: (did): SavedPasswordRead => (kept.has(did) ? { password: kept.get(did)! } : { missing: true }),
    save: (did, pw) => { kept.set(did, pw); return true },
    remove: (did) => { removed.push(did); kept.delete(did); return true },
  }
  return { store, kept, removed }
}

/** A sign-in that records each lease's options, and the password the user typed (`typed`). */
function signIn(typed: string | null = null): SshSignIn & { leases: LeaseOptions[]; retries: number } {
  const s = {
    leases: [] as LeaseOptions[],
    retries: 0,
    problem: () => null,
    lease: async (_t: unknown, _v: unknown, o: LeaseOptions = {}) => { s.leases.push({ ...o }); return null },
    retry: () => { s.retries++ },
    typed: () => typed,
    close: async () => {},
  }
  return s
}

let logs: string[] = []
function machines(ssh: FakeSsh, store: MachineStore = memoryStore(), pw: ReturnType<typeof passwords> | null = passwords(), more: Partial<MachinesDeps> = {}) {
  return new RemoteMachines({
    runner: ssh, store, bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => { logs.push(l) },
    ...(pw ? { machinePassword: pw.store } : {}),
    ...more,
  })
}
beforeEach(() => { logs = [] })

const REQ = { host: 'node.lan', user: 'dev', port: 22, signIn: 'key' as const }

describe('the probes read the machine\'s ssh host keys (D40)', () => {
  it('the sh probe reads each type\'s public key file, first line, as hex; the Windows probe reads none (its command is at its length bound)', () => {
    const text = scriptText('probe')
    for (const line of HOST_KEY_READS) expect(text).toContain(line)
    for (const t of HOST_KEY_TYPES) expect(text).toContain(`/etc/ssh/ssh_host_${t}_key.pub`)
    expect(HOST_KEY_READS.every((l) => l.includes('| hx)"'))).toBe(true)
    const win = windowsScriptSpec('probe').body.join('\n')
    expect(win).not.toContain('host-key')
  })

  it('a fingerprint is ssh-keygen\'s (SHA256: and the unpadded base64 of the blob\'s hash), for each of the three types', () => {
    expect(hostKeyFingerprint(KEY_A.line)).toBe(KEY_A.fingerprint)
    expect(KEY_A.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/)
    for (const t of ['ecdsa-sha2-nistp256', 'ssh-rsa']) expect(hostKeyFingerprint(keyLine(t, 3).line)).toBe(keyLine(t, 3).fingerprint)
    expect(hostKeyFingerprint(`${KEY_A.line.split(' ').slice(0, 2).join(' ')}`)).toBe(KEY_A.fingerprint)
  })

  it('refuses a line that is not a key of the three types, or whose blob names another type', () => {
    expect(hostKeyFingerprint('')).toBeNull()
    expect(hostKeyFingerprint('ssh-dss AAAA')).toBeNull()
    expect(hostKeyFingerprint('ssh-ed25519 not-base64!')).toBeNull()
    const other = keyLine('ssh-rsa', 4)
    expect(hostKeyFingerprint(other.line.replace(/^ssh-rsa/, 'ssh-ed25519'))).toBeNull()
    expect(hostKeyFingerprint('ssh-ed25519 AAAA')).toBeNull()
  })

  it('readHostKeys: each read once, at most one per type, and nothing from a value that does not read', () => {
    const values = new Map([['host-key-ed25519', hex(`${KEY_A.line}\n`)], ['host-key-ecdsa', hex(KEY_A.line)], ['host-key-rsa', 'zz']])
    expect(readHostKeys(values)).toEqual([KEY_A.fingerprint])
    expect(readHostKeys(new Map())).toEqual([])
    expect(HOST_KEYS_MAX).toBe(3)
  })
})

describe('Connect refuses before contact (D38)', () => {
  const bad: unknown[] = [
    null, 'node.lan', {}, { ...REQ, host: 7 }, { ...REQ, port: 0 }, { ...REQ, port: 65536 }, { ...REQ, port: 22.5 }, { ...REQ, port: '22' },
    { ...REQ, signIn: 'agent' }, { ...REQ, user: null }, { ...REQ, host: 'a'.repeat(REMOTE_ADDRESS_MAX + 1) },
    { ...REQ, host: '-oProxyCommand=x' }, { ...REQ, host: 'node lan' }, { ...REQ, user: '-l' }, { ...REQ, user: '' },
  ]
  it('a request that is not an address, a user, a port and a sign-in by today\'s patterns: target-refused, and no ssh', async () => {
    const ssh = new FakeSsh(host())
    const m = machines(ssh)
    for (const req of bad) {
      const a = await m.connect(req)
      expect(a.ok, JSON.stringify(req)).toBe(false)
      if (!a.ok) {
        expect(a.messageCode, JSON.stringify(req)).toBe('target-refused')
        expect(a.messageData, JSON.stringify(req)).toBeTruthy()
      }
    }
    expect(ssh.calls).toHaveLength(0)
  })

  it('Password where the credential store is not available: password-no-store, and no ssh (D56)', async () => {
    const ssh = new FakeSsh(host())
    ssh.signIn = signIn()
    const a = await machines(ssh, memoryStore(), passwords(false)).connect({ ...REQ, signIn: 'password' })
    expect(a).toMatchObject({ ok: false, messageCode: 'password-no-store' })
    expect(ssh.calls).toHaveLength(0)
    // No store at all is the same.
    expect(await machines(ssh, memoryStore(), null).connect({ ...REQ, signIn: 'password' })).toMatchObject({ ok: false, messageCode: 'password-no-store' })
  })

  // Lane L5's fix round (review NIT; plan D56): Key still connects and adds with no store.
  it('Key where the credential store is not available, or there is none: it connects, Add passes, and nothing is kept', async () => {
    for (const pw of [passwords(false), null]) {
      const ssh = new FakeSsh(host({ name: 'node' }))
      const m = machines(ssh, memoryStore(), pw)
      const a = await m.connect(REQ)
      if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
      expect(await m.add(a.ask.token)).toMatchObject({ ok: true })
      expect(m.list()[0].signIn).toBe('key')
      if (pw) expect(pw.kept.size).toBe(0)
    }
  })

  it('Password where this run has no password sign-in: password-not-usable, with its reason, and no ssh', async () => {
    const ssh = new FakeSsh(host())
    const a = await machines(ssh).connect({ ...REQ, signIn: 'password' })
    expect(a).toMatchObject({ ok: false, messageCode: 'password-not-usable' })
    expect(ssh.calls).toHaveLength(0)
  })

  it('the same user, address and port as a machine added already: that machine, for Open, and no ssh (D40 before contact)', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    const m = machines(ssh)
    const first = await m.connect(REQ)
    if (!first.ok || first.kind !== 'new') throw new Error('not new')
    expect((await m.add(first.ask.token)).ok).toBe(true)
    ssh.calls.length = 0
    const again = await m.connect(REQ)
    expect(again).toEqual({ ok: true, kind: 'existing', existing: { did: m.list()[0].did, name: 'node (dev@node.lan:22)' } })
    expect(ssh.calls).toHaveLength(0)
  })
})

describe('Connect makes the first connection and only looks (D38)', () => {
  it('a new machine: the probe alone, as a first connection; what it read; the question on a one-time token, which Add takes', async () => {
    const ssh = new FakeSsh(host({ name: 'node', key: KEY_A.line }))
    const sign = signIn()
    ssh.signIn = sign
    const store = memoryStore()
    const m = machines(ssh, store)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(ssh.scripts()).toEqual(['probe'])
    expect(sign.leases).toEqual([{ firstConnection: true }])
    expect(sign.retries).toBe(1)
    expect(a.seen).toEqual({ target: 'dev@node.lan:22', hostName: 'node', kind: 'linux', os: 'Linux', arch: 'x86-64' })
    expect(a.ask).toMatchObject({ ok: true, target: 'dev@node.lan:22', seen: { kind: 'linux', os: 'Linux', arch: 'x86-64' } })
    expect(a.ask.token).toMatch(/^[0-9a-f]{32}$/)
    expect(a.ask.details.join(' ')).toContain('the one for this machine')
    // Nothing is kept of it until the user's yes.
    expect(m.list()).toEqual([])
    const lookDid = ssh.calls[0].values[1]
    const done = await m.add(a.ask.token)
    expect(done).toEqual({ ok: true, did: lookDid, message: 'Added node (dev@node.lan:22). Its self-test passed.' })
    expect(ssh.scripts()).toEqual(['probe', 'probe', 'install', 'commit', 'version', 'selftest', 'setup'])
    const rec = m.list()[0]
    expect(rec).toMatchObject({ did: lookDid, label: 'node', hostName: 'node', hostKeys: [KEY_A.fingerprint], signIn: 'key' })
    expect(m.views(() => SHA)[0]).toMatchObject({ signIn: 'key', hostName: 'node' })
    // The token is used once.
    expect((await m.add(a.ask.token)).ok).toBe(false)
  })

  it('a machine that names nothing is user@host; a machine that cannot be reached says so, and nothing is kept', async () => {
    const m = machines(new FakeSsh(host()))
    const a = await m.connect(REQ)
    expect(a.ok && a.kind === 'new' && a.seen.hostName).toBeUndefined()
    const down = new FakeSsh({ answer: () => ({ code: 255, stderr: 'ssh: connect to host node.lan port 22: Connection refused\r\n' }) })
    const n = machines(down)
    const r = await n.connect(REQ)
    expect(r.ok).toBe(false)
    expect(n.list()).toEqual([])
  })

  it('the same host key and the same user as a machine added already, at another address: that machine (D40 after contact)', async () => {
    const ssh = new FakeSsh(host({ name: 'node', key: KEY_A.line }))
    const m = machines(ssh)
    const first = await m.connect(REQ)
    if (!first.ok || first.kind !== 'new') throw new Error('not new')
    await m.add(first.ask.token)
    const did = m.list()[0].did
    const other = await m.connect({ ...REQ, host: '10.0.0.9' })
    expect(other).toMatchObject({ ok: true, kind: 'existing', existing: { did, name: 'node (dev@node.lan:22)' }, seen: { target: 'dev@10.0.0.9:22', hostName: 'node' } })
    // Another user there is another machine; so is another key.
    expect(await m.connect({ ...REQ, host: '10.0.0.9', user: 'ops' })).toMatchObject({ ok: true, kind: 'new' })
    ssh.host = host({ key: KEY_B.line })
    expect(await m.connect({ ...REQ, host: '10.0.0.8' })).toMatchObject({ ok: true, kind: 'new' })
  })

  it('a Check keeps the machine\'s sign-in, and its host keys where it read none', async () => {
    const ssh = new FakeSsh(host({ name: 'node', key: KEY_A.line }))
    const m = machines(ssh)
    const first = await m.connect(REQ)
    if (!first.ok || first.kind !== 'new') throw new Error('not new')
    await m.add(first.ask.token)
    ssh.host = host({ name: 'node' })
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(m.list()[0]).toMatchObject({ signIn: 'key', hostKeys: [KEY_A.fingerprint] })
    ssh.host = host({ name: 'node', key: KEY_B.line })
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(m.list()[0].hostKeys).toEqual([KEY_B.fingerprint])
  })
})

describe('a connection asked for at its own address (the set-up of a saved connection)', () => {
  /** A machine added at node.lan, and the same computer seen again. */
  async function added() {
    const ssh = new FakeSsh(host({ name: 'node', key: KEY_A.line }))
    const m = machines(ssh)
    const first = await m.connect(REQ)
    if (!first.ok || first.kind !== 'new') throw new Error('not new')
    expect((await m.add(first.ask.token)).ok).toBe(true)
    return { ssh, m, did: m.list()[0].did }
  }

  it('a machine with its host key at another address is not taken for it: the question goes on, and each stays under its own address', async () => {
    const { m, did } = await added()
    const other = await m.connect({ ...REQ, host: '10.0.0.9', thisAddress: true })
    if (!other.ok || other.kind !== 'new') throw new Error(JSON.stringify(other))
    const done = await m.add(other.ask.token)
    expect(done).toMatchObject({ ok: true })
    expect(done.ok && done.did).not.toBe(did)
    expect(m.list().map((x) => `${x.user}@${x.host}:${x.port}`).sort()).toEqual(['dev@10.0.0.9:22', 'dev@node.lan:22'])
  })

  it('at the same user, address and port it is still the machine added already', async () => {
    const { m, did } = await added()
    expect(await m.connect({ ...REQ, thisAddress: true })).toMatchObject({ ok: true, kind: 'existing', existing: { did } })
  })

  it('only true counts: any other value leaves the machine added already as the answer', async () => {
    const { m, did } = await added()
    for (const given of ['true', 1, {}, false]) {
      expect(await m.connect({ ...REQ, host: '10.0.0.9', thisAddress: given })).toMatchObject({ ok: true, kind: 'existing', existing: { did } })
    }
  })
})

describe('Stop while a Connect runs (the Add\'s own stop, by the name the window gave it)', () => {
  const NAME = 'ab'.repeat(16)
  /** A machine that never answers its first look until `free` is called. */
  function held() {
    let hold = true
    let reached: () => void = () => {}
    const at = new Promise<void>((r) => { reached = r })
    const ssh = new FakeSsh({ ...host({ name: 'node' }), hang: (c) => { if (!hold || c.script !== 'probe') return false; reached(); return true } })
    ssh.signIn = signIn('typed-pw')
    return { ssh, m: machines(ssh), at, free: () => { hold = false } }
  }

  it.each([
    ['a password', { signIn: 'password' as const, password: 'typed-pw' }],
    ['a key file', { keyFile: '/home/dev/k' }],
  ])('%s: that ssh ends, the Connect says it was stopped, and the address is free at once', async (_what, typed) => {
    const { ssh, m, at, free } = held()
    const first = m.connect({ ...REQ, ...typed, stopToken: NAME })
    await at
    expect(m.stopAdd(NAME)).toBe(true)
    free()
    const second = m.connect(REQ)
    expect(await second).toMatchObject({ ok: true, kind: 'new' })
    expect(ssh.children[0].killed).toBe(true)
    expect(await first).toEqual({ ok: false, message: 'The Add was stopped.' })
    expect(m.stopAdd(NAME)).toBe(false)
  })

  it.each([
    ['this computer\'s ssh version is read', 'version'],
    ['an updated ssh is read again', 'again'],
    ['the helper files are read', 'helpers'],
  ])('works from the first moment: a Stop while %s, no ssh runs, and a press after it goes on', async (_what, at) => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    let waiting = false
    const wait = async (): Promise<void> => { waiting = true; await gate }
    const ssh = new FakeSsh(host({ name: 'node' }))
    ssh.signIn = { ...signIn('typed-pw'), ...(at === 'again' ? { sshTooOld: () => true, noteVersion: () => {} } : {}) }
    let versions = 0
    ssh.version = async () => { if (++versions === (at === 'version' ? 1 : at === 'again' ? 2 : 0)) await wait(); return [9, 5] }
    let reads = 0
    const m = machines(ssh, memoryStore(), passwords(), { bundled: async () => { if (++reads === 1 && at === 'helpers') await wait(); return { ok: true, helpers: [HELPER] } } })
    const req = { ...REQ, signIn: 'password' as const, password: 'typed-pw' }
    const first = m.connect({ ...req, stopToken: NAME })
    await vi.waitFor(() => expect(waiting).toBe(true))
    expect(m.stopAdd(NAME)).toBe(true)
    release()
    expect(await first).toEqual({ ok: false, message: 'The Add was stopped.' })
    expect(ssh.calls).toEqual([])
    expect(m.stopAdd(NAME)).toBe(false)
    expect(await m.connect(req)).toMatchObject({ ok: true, kind: 'new' })
  })

  it('a stopped Connect that ends while a later press holds the address leaves that press its hold', async () => {
    const { ssh, m, at, free } = held()
    const first = m.connect({ ...REQ, stopToken: NAME })
    await at
    expect(m.stopAdd(NAME)).toBe(true)
    const later = 'cd'.repeat(16)
    const second = m.connect({ ...REQ, stopToken: later })
    expect(await first).toEqual({ ok: false, message: 'The Add was stopped.' })
    await vi.waitFor(() => expect(ssh.children).toHaveLength(2))
    free()
    expect(await m.connect(REQ)).toMatchObject({ ok: false, messageCode: 'being-added' })
    expect(m.stopAdd(later)).toBe(true)
    expect(await second).toEqual({ ok: false, message: 'The Add was stopped.' })
  })

  it('a Connect refused before any ssh lets go of its name', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    const m = machines(ssh, memoryStore(), passwords(), { bundled: async () => ({ ok: false, why: 'no helper' }) })
    expect(await m.connect({ ...REQ, stopToken: NAME })).toMatchObject({ ok: false, message: 'no helper' })
    expect(m.stopAdd(NAME)).toBe(false)
  })

  it('a name the door does not take is refused, and nothing is reached', async () => {
    const { ssh, m } = held()
    for (const stopToken of ['x', 42, NAME.toUpperCase()]) expect(await m.connect({ ...REQ, stopToken })).toMatchObject({ ok: false, messageCode: 'target-refused' })
    expect(ssh.calls).toEqual([])
  })
})

describe('a Connect after a stopped Add', () => {
  it('takes the id that Add used, so the machine keeps one folder on the password road too', async () => {
    let stop: () => void = () => {}
    const base = host({ name: 'node' })
    const ssh = new FakeSsh({ answer: (c) => { if (c.script === 'install') { stop(); return {} } return base.answer(c) } })
    ssh.signIn = signIn('typed-pw')
    const m = machines(ssh)
    const asked = async () => {
      const a = await m.connect({ ...REQ, signIn: 'password', password: 'typed-pw' })
      if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
      return a.ask.token
    }
    const first = await asked()
    stop = () => { m.stopAdd(first) }
    expect(await m.add(first)).toMatchObject({ ok: false, message: 'The Add was stopped.' })
    ssh.host = base
    const done = await m.add(await asked())
    expect(done).toMatchObject({ ok: true })
    const ids = [...new Set(ssh.calls.filter((c) => c.script === 'probe').map((c) => c.values[1]))]
    expect(ids).toEqual([done.ok && done.did])
  })
})

describe('Remove of one of two entries of one computer (the same user and a host key in common)', () => {
  const HOMES = [{ home: '.one', on: true }, { home: '.other', on: false }]
  const ACCOUNTS_STAY = ' The accounts stay signed in there, because node (dev@10.0.0.9:22) on the list is the same computer.'
  /** Two entries: dev@node.lan, then the same computer under another address (and, where given, another user or another key). */
  async function two(o: { user?: string; key?: string | null; secondKey?: string; inUse?: (did: string) => number } = {}) {
    const first = o.key === null ? undefined : o.key ?? KEY_A.line
    const ssh = new FakeSsh(host({ name: 'node', ...(first ? { key: first } : {}) }))
    const signOut = vi.fn(async (_m: unknown) => ({ ok: true, message: 'Signed out Own there first.' }))
    const left = vi.fn(async (_m: unknown) => ' Own stays signed in there.')
    const m = machines(ssh, memoryStore(), passwords(), { signOutAccounts: signOut, accountsLeft: left, skillHomes: () => HOMES, ...(o.inUse ? { inUse: o.inUse } : {}) })
    const add = async (req: Record<string, unknown>): Promise<string> => {
      const a = await m.connect(req)
      if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
      const done = await m.add(a.ask.token)
      if (!done.ok || !done.did) throw new Error(JSON.stringify(done))
      return done.did
    }
    const a = await add(REQ)
    if (o.secondKey) ssh.host = host({ name: 'node', key: o.secondKey })
    const b = await add({ ...REQ, host: '10.0.0.9', thisAddress: true, ...(o.user ? { user: o.user } : {}) })
    ssh.calls.length = 0
    return { ssh, m, a, b, signOut, left }
  }
  const views = (m: RemoteMachines) => m.views(() => SHA)

  it('signs no account out and takes no skill away: its own folder goes, it is forgotten, and the answer says why the accounts stay', async () => {
    const { ssh, m, a, b, signOut } = await two()
    expect(await m.remove(a)).toEqual({ ok: true, message: `Removed the session helper from node (dev@node.lan:22).${ACCOUNTS_STAY}` })
    expect(signOut).not.toHaveBeenCalled()
    expect(ssh.scripts()).toEqual(['list', 'remove'])
    expect(ssh.calls[1].values.slice(1, 2)).toEqual([a])
    expect(m.list().map((x) => x.did)).toEqual([b])
  })

  it('Remove anyway says the same in place of the accounts left there', async () => {
    const { ssh, m, a, left } = await two()
    expect(await m.remove(a, { forget: true })).toEqual({ ok: true, message: `The app forgot node (dev@node.lan:22); its folder in ~/.aicc there stays.${ACCOUNTS_STAY}` })
    expect(left).not.toHaveBeenCalled()
    expect(ssh.calls).toEqual([])
  })

  it('is still refused while a tab runs or a session is held on its own entry, and a tab on the other entry holds nothing', async () => {
    let busy = ''
    const { ssh, m, a, b } = await two({ inUse: (did) => (did === busy ? 1 : 0) })
    busy = a
    expect(await m.remove(a)).toMatchObject({ ok: false, message: MACHINE_TEXT.inUse(1) })
    expect(ssh.calls).toEqual([])
    busy = b
    expect((await m.remove(a)).ok).toBe(true)
  })

  it('a Check and a Remove of one entry run every script with its own device id, never the other entry\'s', async () => {
    const { ssh, m, a, b } = await two()
    expect((await m.check(a)).ok).toBe(true)
    expect((await m.remove(a)).ok).toBe(true)
    // The skills of an assistant that is off in the app go at a Check, whichever entry; every other script names its own folder.
    expect(ssh.calls.filter((c) => c.script === 'homeskills').map((c) => c.values.slice(4))).toEqual([['.other', '-']])
    expect(ssh.calls.map((c) => c.values[1]).filter((did) => did === b)).toEqual([])
    expect(m.list().map((x) => x.did)).toEqual([b])
  })

  it.each([
    ['another user', { user: 'ops' }],
    ['another host key', { secondKey: KEY_B.line }],
    ['no host key on record', { key: null }],
  ])('with %s, the other entry is another computer: the accounts are signed out and the skills go', async (_what, o) => {
    const { ssh, m, a, signOut } = await two(o)
    expect(await m.remove(a)).toEqual({ ok: true, message: 'Removed the session helper from node (dev@node.lan:22). Signed out Own there first.' })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(ssh.scripts()).toEqual(['list', 'remove', 'homeskills', 'homeskills'])
  })

  it('one entry alone is as before: signed out, skills taken, and Remove anyway names the accounts left', async () => {
    // A normal Remove of the one entry left: the second Remove, after the first of two entries.
    const t = await two()
    expect((await t.m.remove(t.a)).ok).toBe(true)
    expect(t.signOut).not.toHaveBeenCalled()
    t.ssh.calls.length = 0
    expect(await t.m.remove(t.b)).toEqual({ ok: true, message: 'Removed the session helper from node (dev@10.0.0.9:22). Signed out Own there first.' })
    expect(t.signOut).toHaveBeenCalledTimes(1)
    expect(t.ssh.scripts()).toEqual(['list', 'remove', 'homeskills', 'homeskills'])
    expect(t.m.list()).toEqual([])

    const ssh = new FakeSsh(host({ name: 'node', key: KEY_A.line }))
    const signOut = vi.fn(async () => ({ ok: true, message: '' }))
    const m = machines(ssh, memoryStore(), passwords(), { signOutAccounts: signOut, accountsLeft: async () => ' Own stays signed in there.', skillHomes: () => HOMES })
    const q = await m.connect(REQ)
    if (!q.ok || q.kind !== 'new') throw new Error('not new')
    await m.add(q.ask.token)
    const did = m.list()[0].did
    expect(await m.remove(did, { forget: true })).toEqual({ ok: true, message: 'The app forgot node (dev@node.lan:22); its folder in ~/.aicc there stays. Own stays signed in there.' })
    expect(views(m)).toEqual([])
  })

  /** `two()`, with each removal script held until it is let go, so two Removes overlap, and a sign-out that answers as
   *  the real one does: with the entry's folder gone there, nothing is signed out and it names what stays. */
  async function overlapping(failing?: 'a' | 'b') {
    const t = await two()
    const fails = failing ? t[failing] : ''
    const base = t.ssh.host.answer
    const gone = new Set<string>()
    t.ssh.host.answer = (c) => {
      if (c.script !== 'remove') return base(c)
      if (c.values[1] === fails) return { stdout: result(c.values[0], {}, 'refused not-this-install') }
      gone.add(c.values[1])
      return base(c)
    }
    t.signOut.mockImplementation(async (x: unknown) => ({ ok: true, message: gone.has((x as { did: string }).did) ? 'Own stays signed in there.' : 'Signed out Own there first.' }))
    const held = new Map<string, () => void>()
    t.ssh.host.signIn = (c) => (c.script === 'remove' ? new Promise((done) => { held.set(c.values[1], () => done(null)) }) : Promise.resolve(null))
    const bothHeld = () => vi.waitFor(() => expect(held.size).toBe(2))
    const letGo = (did: string) => held.get(did)!()
    return { ...t, bothHeld, letGo }
  }
  const LAST = 'Removed the session helper from node (dev@10.0.0.9:22). Own stays signed in there.'

  it('two Removes at once end like one after the other: the app\'s skills are taken, and the last answer names what is still signed in there', async () => {
    const { ssh, m, a, b, bothHeld, letGo } = await overlapping()
    const first = m.remove(a)
    const second = m.remove(b)
    await bothHeld()
    letGo(a)
    expect(await first).toEqual({ ok: true, message: `Removed the session helper from node (dev@node.lan:22).${ACCOUNTS_STAY}` })
    expect(ssh.scripts()).not.toContain('homeskills')
    letGo(b)
    expect(await second).toEqual({ ok: true, message: LAST })
    expect(ssh.calls.filter((c) => c.script === 'homeskills').map((c) => c.values[1])).toEqual([b, b])
    expect(m.list()).toEqual([])
  })

  it('Remove anyway of one while the other\'s Remove runs ends the same way', async () => {
    const { ssh, m, a, b, letGo } = await overlapping()
    const first = m.remove(b)
    await vi.waitFor(() => expect(ssh.scripts()).toContain('remove'))
    expect((await m.remove(a, { forget: true })).ok).toBe(true)
    letGo(b)
    expect(await first).toEqual({ ok: true, message: LAST })
    expect(ssh.calls.filter((c) => c.script === 'homeskills').map((c) => c.values[1])).toEqual([b, b])
    expect(m.list()).toEqual([])
  })

  it.each([
    ['ends first', ['a', 'b'] as const],
    ['ends last', ['b', 'a'] as const],
  ])('of two Removes at once, one that fails and %s keeps its entry, and the other leaves the accounts and the skills for it', async (_when, order) => {
    const t = await overlapping('a')
    const answers = { a: t.m.remove(t.a), b: t.m.remove(t.b) }
    await t.bothHeld()
    for (const which of order) {
      t.letGo(t[which])
      await answers[which]
    }
    expect((await answers.a).ok).toBe(false)
    expect(await answers.b).toEqual({ ok: true, message: 'Removed the session helper from node (dev@10.0.0.9:22). The accounts stay signed in there, because node (dev@node.lan:22) on the list is the same computer.' })
    expect(t.signOut).not.toHaveBeenCalled()
    expect(t.ssh.scripts()).not.toContain('homeskills')
    expect(t.m.list().map((x) => x.did)).toEqual([t.a])
  })

  it('the machine as the window sees it says yes where another entry is the same computer, and holds no fingerprint', async () => {
    const { m } = await two()
    expect(views(m).map((v) => v.sameComputerListed)).toEqual([true, true])
    expect(JSON.stringify(views(m))).not.toContain('SHA256:')
    for (const o of [{ user: 'ops' }, { secondKey: KEY_B.line }, { key: null }]) {
      const other = await two(o)
      expect(views(other.m).map((v) => v.sameComputerListed), JSON.stringify(o)).toEqual([undefined, undefined])
    }
  })
})

describe('the machine\'s own sign-in (D41, D56)', () => {
  it('the password typed at Connect signs in its Add, and goes into the credential store under the machine\'s id, never the record', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    const sign = signIn('typed-pw')
    ssh.signIn = sign
    const pw = passwords()
    const store = memoryStore()
    const m = machines(ssh, store, pw)
    const target: SshTarget = { host: 'node.lan', port: 22, user: 'dev' }
    // None typed in the Add panel: the user types it in ssh's own question
    // (step L5.5's panel field is machine-key-file.test.ts's).
    const a = await m.connect({ ...REQ, signIn: 'password' })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect(m.machinePasswordFor(target)).toBeNull()
    let during: SavedPasswordRead = null
    ssh.host = { answer: (c) => { if (c.script === 'install') during = m.machinePasswordFor(target); return host({ name: 'node' }).answer(c) } }
    const done = await m.add(a.ask.token)
    expect(done).toMatchObject({ ok: true })
    expect(during).toEqual({ password: 'typed-pw' })
    // The Add's first connection takes it as the machine's own.
    expect(sign.leases[1]).toEqual({ firstConnection: true, ownPassword: true })
    const did = m.list()[0].did
    expect([...pw.kept]).toEqual([[did, 'typed-pw']])
    expect(m.list()[0].signIn).toBe('password')
    expect(JSON.stringify(store.value)).not.toContain('typed-pw')
    expect(logs.join('\n')).not.toContain('typed-pw')
    // Later ssh to it read the store.
    expect(m.machinePasswordFor(target)).toEqual({ password: 'typed-pw' })
    // Remove takes it out of the store.
    expect((await m.remove(did)).ok).toBe(true)
    expect(pw.removed).toEqual([did])
    expect(m.machinePasswordFor(target)).toBeNull()
  })

  // Lane L5's fix round (review MINOR, plan A9): an abandoned question held
  // the typed password until some later Add, Connect or question purged it.
  // Lane L5's recheck (MAJOR): the test read the real clock, and a run under
  // load whose clock moved between the expiry's read and the timer's saw the
  // timer fire 1 ms early. Its clock is now its own, and moves 1 ms at every
  // read, as a loaded run's does: the timer still fires at the expiry to the
  // millisecond, as hold() reads the clock once.
  it('a question left unanswered drops the password typed at Connect at its expiry, with no later call; one answered in time leaves no timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      let clock = 1_000_000
      const ssh = new FakeSsh(host({ name: 'node' }))
      ssh.signIn = signIn('typed-pw')
      const m = machines(ssh, memoryStore(), passwords(), { now: () => clock++ })
      const inside = m as unknown as { pending: Map<string, { password?: string }>; expiry: Map<string, unknown> }
      const a = await m.connect({ ...REQ, signIn: 'password' })
      if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
      expect([...inside.pending.values()].map((p) => p.password)).toEqual(['typed-pw'])
      await vi.advanceTimersByTimeAsync(CONSENT_TTL_MS - 1)
      expect(inside.pending.size).toBe(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(inside.pending.size).toBe(0)
      expect(inside.expiry.size).toBe(0)
      expect(await m.add(a.ask.token)).toMatchObject({ ok: false, messageCode: 'question-expired' })
      // Answered in time: the token goes with its timer.
      const b = await m.connect({ ...REQ, signIn: 'password' })
      if (!b.ok || b.kind !== 'new') throw new Error(JSON.stringify(b))
      expect(inside.expiry.size).toBe(1)
      expect((await m.add(b.ask.token)).ok).toBe(true)
      expect(inside.pending.size).toBe(0)
      expect(inside.expiry.size).toBe(0)
      // A key's question holds no password, and so no timer.
      ssh.signIn = signIn(null)
      const c = await m.connect({ ...REQ, host: 'other.lan' })
      if (!c.ok || c.kind !== 'new') throw new Error(JSON.stringify(c))
      expect(inside.pending.size).toBe(1)
      expect(inside.expiry.size).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Password and ssh asked for none (a key let them in): it signs in by key, and nothing is kept', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    ssh.signIn = signIn(null)
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password' })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    await m.add(a.ask.token)
    expect(m.list()[0].signIn).toBe('key')
    expect(pw.kept.size).toBe(0)
  })

  it('Remove anyway of a password machine takes its password out too; a key machine\'s Remove leaves the store alone', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    ssh.signIn = signIn('pw')
    const pw = passwords()
    const m = machines(ssh, memoryStore(), pw)
    const a = await m.connect({ ...REQ, signIn: 'password' })
    if (!a.ok || a.kind !== 'new') throw new Error('not new')
    await m.add(a.ask.token)
    const did = m.list()[0].did
    expect((await m.remove(did, { forget: true })).ok).toBe(true)
    expect(pw.removed).toEqual([did])
    const k = machines(new FakeSsh(host()), memoryStore(), pw)
    const b = await k.connect(REQ)
    if (!b.ok || b.kind !== 'new') throw new Error('not new')
    await k.add(b.ask.token)
    expect((await k.remove(k.list()[0].did)).ok).toBe(true)
    expect(pw.removed).toEqual([did])
  })

  it('the askpass: the machine\'s own password first, then the configs\'; a store that did not read says so', () => {
    const t: SshTarget = { host: 'node.lan', port: 22, user: 'dev' }
    const configs = [{ id: 'cfg', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev', hasPassword: true } }]
    const load = () => ({ password: 'config-pw' })
    expect(machineThenConfigsPassword({ password: 'own' }, configs, t, load)).toEqual({ password: 'own' })
    expect(machineThenConfigsPassword('own', configs, t, load)).toEqual({ password: 'own' })
    expect(machineThenConfigsPassword(null, configs, t, load)).toEqual({ password: 'config-pw' })
    expect(machineThenConfigsPassword({ missing: true }, configs, t, load)).toEqual({ password: 'config-pw' })
    expect(machineThenConfigsPassword({ failed: true }, configs, t, load)).toEqual({ problem: ASKPASS_TEXT.unreadable })
    expect(machineThenConfigsPassword(null, [], t, load)).toEqual({ none: true })
  })

  it('a record\'s sign-in and host keys read strictly; a record without them (beta.31 and before) reads as before', () => {
    const base = {
      did: 'd'.repeat(32), host: 'node.lan', port: 22, user: 'dev', label: 'node', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
      claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: HELPER.path, version: '0.1.0', sha256: SHA, folder: HELPER.folder }, check: { at: 1, ok: true },
    }
    const read = (extra: Record<string, unknown>) => machines(new FakeSsh(host()), memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [{ ...base, ...extra }] })).list()[0]
    expect(read({})).not.toHaveProperty('signIn')
    expect(read({})).not.toHaveProperty('hostKeys')
    expect(read({ signIn: 'password', hostKeys: [KEY_A.fingerprint] })).toMatchObject({ signIn: 'password', hostKeys: [KEY_A.fingerprint] })
    expect(read({ signIn: 'agent' })).not.toHaveProperty('signIn')
    expect(read({ hostKeys: ['md5:00'] })).not.toHaveProperty('hostKeys')
    expect(read({ hostKeys: [KEY_A.fingerprint, KEY_A.fingerprint, KEY_B.fingerprint, KEY_B.fingerprint] })).not.toHaveProperty('hostKeys')
    // Either drops alone: the record still reads.
    expect(read({ signIn: 1, hostKeys: 'x' }).did).toBe('d'.repeat(32))
  })
})

// 2.1.3-beta.32 lane L5's fix round (review MINOR; plan D40
// owner comment of 8 Dec): the Add list by machine, which main gives the page.
describe('the Add list by machine (D40)', () => {
  it('one entry per user, address and port, every saved SSH config that reaches it as its second part, and the machine added there', async () => {
    const ssh = new FakeSsh(host({ name: 'node' }))
    const m = machines(ssh)
    const first = await m.connect(REQ)
    if (!first.ok || first.kind !== 'new') throw new Error('not new')
    expect((await m.add(first.ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    const configs = [
      { id: 'cfg-a', label: 'Notes', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev' } },
      { id: 'cfg-b', label: 'Builds', sessionType: 'ssh', active: false, sshConfig: { host: 'node.lan', port: 22, username: 'dev', hasPassword: true } },
      { id: 'cfg-c', label: '', sessionType: 'ssh', sshConfig: { host: 'other.lan', port: 2222, username: 'ops' } },
      { id: 'cfg-d', label: 'Bad', sessionType: 'ssh', sshConfig: { host: '-oProxyCommand=x', port: 22, username: 'dev' } },
      { id: 'cfg-e', label: 'Local', sessionType: 'local' },
      { id: 'cfg-f', label: 'Other user', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'root' } },
    ]
    expect(m.addMachines(configs)).toEqual([
      { target: 'dev@node.lan:22', host: 'node.lan', user: 'dev', port: 22, configs: [{ configId: 'cfg-a', label: 'Notes' }, { configId: 'cfg-b', label: 'Builds' }], did },
      { target: 'ops@other.lan:2222', host: 'other.lan', user: 'ops', port: 2222, configs: [{ configId: 'cfg-c', label: 'ops@other.lan' }] },
      { target: 'root@node.lan:22', host: 'node.lan', user: 'root', port: 22, configs: [{ configId: 'cfg-f', label: 'Other user' }] },
    ])
    expect(m.addMachines(null)).toEqual([])
    expect(m.addMachines('x')).toEqual([])
    // Reading it reaches no machine.
    ssh.calls.length = 0
    m.addMachines(configs)
    expect(ssh.calls).toHaveLength(0)
  })
})
