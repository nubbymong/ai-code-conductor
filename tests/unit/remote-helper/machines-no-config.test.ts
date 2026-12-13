/**
 * 2.1.3-beta.32 lane L5.4 (plan D38, D41; planning #551): a machine added by
 * itself (Connect) has no saved config. Its sign-in tab, Check, the list of
 * its sessions, End and Remove run from its record alone: its user, address
 * and port, and (Password) its own password in the credential store.
 *
 * And the owner's rule for upgraders (8 Dec 2026): a machine and a config
 * saved by beta.31, and a config saved by the last stable (2.1.2, which kept
 * no machine list), still load, check and sign in with no step of the user's.
 *
 * Against a fake ssh (fake-ssh.ts) and a fake holder: nothing leaves this computer.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type MachinesDeps } from '../../../src/main/remote-helper/machines'
import { machineThenConfigsPassword, type LeaseOptions, type SavedPasswordRead, type SshSignIn } from '../../../src/main/remote-helper/askpass'
import { endRemoteSession, listRemoteSessions, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import { routeSshTab } from '../../../src/main/remote-helper/route'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import type { SshTarget } from '../../../src/main/remote-helper/ssh-exec'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')
/** A port other than 22, so an exec that took it from anywhere but the record would show. */
const PORT = 2222
const TARGET: SshTarget = { host: 'node.lan', port: PORT, user: 'dev' }
const REQ = { host: TARGET.host, user: TARGET.user, port: PORT, signIn: 'key' as const }

let dir = ''
let logs: string[] = []
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-noconfig-')); logs = [] })
afterEach(() => { setRemoteHelperDeps(null); fs.rmSync(dir, { recursive: true, force: true }) })

/** A record as the helper prints it on Linux, kept until it is ended. */
function linuxRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

/** A Linux machine named node; `holder`, once launched, is the one session its helper keeps. */
function host(holder: FakeHolder | null = null) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      const kept = holder && holder.launch && !holder.ended ? [linuxRecord(holder)] : []
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', 'host-name': hex('node'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': case 'discard': case 'remove': case 'unsession': case 'files': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: kept, removed: 0, skipped: 0 })}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, { 'helpers-removed': '', 'helpers-kept': '', 'sessions-removed': '', 'sessions-kept': '' })}` }
        default: return { code: 1 }
      }
    },
    bridge: () => (holder && !holder.ended ? holder.connect() : null),
  }
}

function memoryStore(value: unknown = null): MachineStore & { value: unknown } {
  const s = { value, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

/** The credential store, in memory, by machine id. */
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

/** A sign-in that records each lease, and the password the user typed (`typed`). */
function signIn(typed: string | null = null): SshSignIn & { leases: LeaseOptions[] } {
  const s = {
    leases: [] as LeaseOptions[],
    problem: () => null,
    lease: async (_t: unknown, _v: unknown, o: LeaseOptions = {}) => { s.leases.push({ ...o }); return null },
    retry: () => {},
    typed: () => typed,
    close: async () => {},
  }
  return s
}

function machines(ssh: FakeSsh, store: MachineStore = memoryStore(), pw = passwords()) {
  return new RemoteMachines({
    runner: ssh, store, bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => { logs.push(l) },
    machinePassword: pw.store,
  })
}

/** The session helper's routes, plugged in with this list of machines and this ssh. */
function plugIn(m: RemoteMachines, ssh: FakeSsh): void {
  setRemoteHelperDeps({
    platform: 'win32', settings: () => ({ remoteSessionsThroughHelper: true }), machines: m, runner: ssh, bundledSha256: () => SHA,
    systemPrefersDark: () => true, log: (l) => { logs.push(l) },
  })
}

/** Where an exec went: its port, user and address, as ssh's command line names them. */
const whereTo = (c: ExecCall): string[] => c.args.slice(-7, -1)
const RECORD_TARGET = ['-p', String(PORT), '-l', 'dev', '--', 'node.lan']

/** A sign-in tab's ssh options, as the renderer builds them from the record (no config: no id, no password, no path). */
const fromRecord = (r: { host: string; port: number; user: string }): SSHOptions => ({ host: r.host, port: r.port, username: r.user, remotePath: '' })

describe('a machine with no saved config runs from its record (L5.4)', () => {
  it('Connect by key, then Check, its sessions, End and Remove: every exec goes to the record\'s user, address and port, and no config is asked', async () => {
    const holder = new FakeHolder(remoteSessionId('noconfig-tab'), 'noconfig-tab', dir)
    const ssh = new FakeSsh(host(holder))
    ssh.signIn = signIn()
    const m = machines(ssh)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await m.add(a.ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    expect(m.list()[0]).toMatchObject({ host: 'node.lan', port: PORT, user: 'dev', label: 'node', signIn: 'key' })
    // No config anywhere: the Add list has nothing, and the machine is still listed.
    expect(m.candidates([])).toEqual([])
    expect(m.views(() => SHA).map((v) => v.did)).toEqual([did])

    expect((await m.check(did)).ok).toBe(true)

    plugIn(m, ssh)
    holder.launch = { t: 'term.launch' }
    holder.child = 'running'
    const [listed] = await listRemoteSessions([did])
    expect(listed).toMatchObject({ did, ok: true, sessions: [{ sid: holder.sid, appSessionId: 'noconfig-tab', untilEnded: true, running: true }] })

    const ended = await endRemoteSession(did, holder.sid)
    expect(ended.ok).toBe(true)
    expect(holder.endsAsked).toBe(1)

    holder.ended = true
    expect((await m.remove(did)).ok).toBe(true)
    expect(m.list()).toEqual([])

    expect(ssh.calls.length).toBeGreaterThan(8)
    for (const c of ssh.calls) expect(whereTo(c), c.script).toEqual(RECORD_TARGET)
  })

  it('its sign-in tab: the ssh options the record gives find the machine, and the tab goes through its helper', async () => {
    const ssh = new FakeSsh(host())
    ssh.signIn = signIn()
    const m = machines(ssh)
    const a = await m.connect(REQ)
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    await m.add(a.ask.token)
    const rec = m.list()[0]
    const ssho = fromRecord(rec)
    const found = m.findByTarget(ssho)
    expect(found?.did).toBe(rec.did)
    const route = routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...ssho, detachable: false }, shellOnly: false, machine: found, bundledSha256: () => SHA, passwordSignIn: null })
    expect(route.via).toBe('helper')
    if (route.via === 'helper') expect(route.machine.did).toBe(rec.did)
  })

  it('Password: after a restart of the app, its Check signs in with its own password from the store; no config is read and the user is not asked', async () => {
    const ssh = new FakeSsh(host())
    ssh.signIn = signIn('typed-at-connect')
    const pw = passwords()
    const store = memoryStore()
    const first = machines(ssh, store, pw)
    const a = await first.connect({ ...REQ, signIn: 'password' })
    if (!a.ok || a.kind !== 'new') throw new Error(JSON.stringify(a))
    expect((await first.add(a.ask.token)).ok).toBe(true)
    const did = first.list()[0].did

    // The next run of the app: the same list and store, nothing in memory.
    const again = new FakeSsh(host())
    const sign = signIn(null)
    again.signIn = sign
    const m = machines(again, store, pw)
    let loads = 0
    const load = () => { loads++; return { password: 'a config\'s' } }
    expect(machineThenConfigsPassword(m.machinePasswordFor(TARGET), [], TARGET, load)).toEqual({ password: 'typed-at-connect' })
    expect(loads).toBe(0)
    expect((await m.check(did)).ok).toBe(true)
    // Its Check is not a first connection: the askpass answers from the store, and nothing asks the user.
    expect(sign.leases.every((l) => l.firstConnection !== true)).toBe(true)
    for (const c of again.calls) expect(whereTo(c), c.script).toEqual(RECORD_TARGET)
    // Its sign-in tab goes through its helper as a key machine's does.
    const route = routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...fromRecord(m.list()[0]), detachable: false }, shellOnly: false, machine: m.findByTarget(fromRecord(m.list()[0])), bundledSha256: () => SHA, passwordSignIn: null })
    expect(route.via).toBe('helper')
  })
})

describe('upgraders: what beta.31 and the last stable saved loads, checks and signs in with no step of the user\'s', () => {
  /** A record as beta.31 wrote it: no name of its own, no sign-in, no host keys, no tools. */
  const BETA31 = {
    did: 'd'.repeat(32), host: 'node.lan', port: PORT, user: 'dev', label: 'Node', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
    claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: HELPER.path, version: '0.1.0', sha256: SHA, folder: HELPER.folder }, check: { at: 1, ok: true },
  }
  /** An SSH config as the last stable (2.1.2) and beta.31 saved it, its password under its own id. */
  const CONFIG = { id: 'cfgNode', label: 'Node', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: PORT, username: 'dev', remotePath: '~/work', hasPassword: true } }
  const configPassword = (id: string): SavedPasswordRead => (id === CONFIG.id ? { password: 'config-pw' } : { missing: true })

  it('a beta.31 machine and its config: it loads under its name, its Check passes, and the config\'s password signs it in', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn(null)
    ssh.signIn = sign
    const store = memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [BETA31] })
    const m = machines(ssh, store)
    const rec = m.list()[0]
    expect(rec).toMatchObject({ did: BETA31.did, label: 'Node' })
    expect(rec).not.toHaveProperty('signIn')
    expect(m.views(() => SHA)[0]).toMatchObject({ did: BETA31.did })
    // The machine has no password of its own: the config's is used, as before.
    expect(m.machinePasswordFor(TARGET)).toBeNull()
    expect(machineThenConfigsPassword(m.machinePasswordFor(TARGET), [CONFIG], TARGET, configPassword)).toEqual({ password: 'config-pw' })
    expect((await m.check(BETA31.did)).ok).toBe(true)
    expect(sign.leases.every((l) => l.firstConnection !== true)).toBe(true)
    // The Check names it by what the machine says (D39); a beta.31 label is kept as its name until then.
    expect(m.list()[0]).toMatchObject({ did: BETA31.did, hostName: 'node' })
    // Its config's tab finds it and goes through its helper.
    const route = routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...CONFIG.sshConfig, detachable: false }, shellOnly: false, machine: m.findByTarget(CONFIG.sshConfig), bundledSha256: () => SHA, passwordSignIn: null })
    expect(route.via).toBe('helper')
  })

  // 2.1.3-beta.38 (the remote cutover): its tab kept the usual path until then; now it starts nothing (Needs helper, Install).
  it('the last stable kept no machine list: an empty list loads, its config still signs in from its own password, and its tab starts nothing until its machine is added', () => {
    const m = machines(new FakeSsh(host()), memoryStore(null))
    expect(m.list()).toEqual([])
    expect(m.machinePasswordFor(TARGET)).toBeNull()
    expect(machineThenConfigsPassword(m.machinePasswordFor(TARGET), [CONFIG], TARGET, configPassword)).toEqual({ password: 'config-pw' })
    const route = routeSshTab({ platform: 'win32', switchOn: true, ssh: { ...CONFIG.sshConfig, detachable: false }, shellOnly: false, machine: m.findByTarget(CONFIG.sshConfig), bundledSha256: () => SHA, passwordSignIn: null })
    expect(route.via).toBe('nothing')
  })

  it('the last stable\'s config is on the Add list and adds with its saved password: the user types nothing, and its Check passes', async () => {
    const ssh = new FakeSsh(host())
    const sign = signIn(null)
    ssh.signIn = sign
    const pw = passwords()
    const m = machines(ssh, memoryStore(null), pw)
    expect(m.candidates([CONFIG])).toEqual([{ configId: CONFIG.id, label: 'Node', target: `dev@node.lan:${PORT}`, addable: true }])
    const ask = await m.prepare([CONFIG], CONFIG.id)
    if (!ask.ok) throw new Error(ask.message)
    expect((await m.add(ask.token)).ok).toBe(true)
    const did = m.list()[0].did
    // It signs in from the config, as before: the record names no sign-in of its own, and nothing is kept.
    expect(m.list()[0]).not.toHaveProperty('signIn')
    expect(pw.kept.size).toBe(0)
    expect(machineThenConfigsPassword(m.machinePasswordFor(TARGET), [CONFIG], TARGET, configPassword)).toEqual({ password: 'config-pw' })
    expect((await m.check(did)).ok).toBe(true)
    for (const c of ssh.calls) expect(whereTo(c), c.script).toEqual(RECORD_TARGET)
  })
})
