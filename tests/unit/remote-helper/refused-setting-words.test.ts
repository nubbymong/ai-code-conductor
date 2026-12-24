/**
 * 2.1.3-beta.42 (lane MACP41, stage 9, #814): where a machine whose record already knows its system refuses a connection, the
 * note of a tab that started nothing names the setting no Check can read and its place, as something to check. A machine whose
 * system is not known yet, a Linux machine and a refusal of another kind say the built words alone. A Check's answer names no
 * setting (the page draws it in a toast of one cut line that goes in 4 s and takes no hover); its record keeps how far the try
 * got, so the machine's bar names it (lane MACP43: machines-owner-needs-check.test.tsx). PURE: the real RemoteMachines and the real tab start over a fake ssh; nothing reaches a
 * machine.
 */
import { describe, it, expect, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { CLAUDE_REMOTE_ACCOUNTS } from '../../../src/main/providers/claude/remote-launch'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId, type RemoteSessionOptions } from '../../../src/main/remote-helper/session'
import { ASKPASS_TEXT, ASKPASS_TOKEN_ENV, AskpassBroker, type AskpassDeps } from '../../../src/main/remote-helper/askpass'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { FakeSsh, result, type ExecCall, type FakeAnswer, type FakeHost } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'
import { testReach } from './reach-fixtures'
import { FakeHolder } from '../main/session-helper-fake-holder'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const MAC_HELPER: BundledHostHelper = { ...HELPER, id: 'darwin-arm64', path: 'darwin-arm64/aicc-helper', file: '/x/darwin-arm64/aicc-helper' }
const LOGIN = 'Check Remote Login: System Settings, General, Sharing, Remote Login'
const KEY = 'For an administrator, check the key file: C:\\ProgramData\\ssh\\administrators_authorized_keys'
const REFUSED = 'ssh: connect to host mac.lan port 22: Connection refused\r\n'
const DENIED = 'dev@win.lan: Permission denied (publickey,password,keyboard-interactive).\r\n'

const BASE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
  claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: 'C.UTF-8',
  helper: { version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const MAC: RemoteMachineRecord = { ...BASE, host: 'mac.lan', os: 'Darwin', arch: 'arm64', home: '/Users/dev', shell: '/bin/zsh', claudePath: '/opt/homebrew/bin/claude' }
const WIN_SHA = 'b'.repeat(64)
const WIN: RemoteMachineRecord = {
  ...BASE, host: 'win.lan', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\claude.exe', path: '', helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: WIN_SHA, folder: `0.1.0-${WIN_SHA.slice(0, 12)}`, hashes: [WIN_SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}

/** A tab tied to one of this computer's accounts: its first exec there is the read of the machine's accounts. */
const ON_AN_ACCOUNT: Partial<RemoteSessionOptions> = {
  account: { profileId: 'profile-work', via: { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [{ id: 'profile-work', accountEmail: 'work@example.com', name: 'Work' }] }, signIn: false },
}

/** What the tab of `machine` prints when every exec of it ends as ssh's own failure `stderr` says. */
async function noteOf(machine: RemoteMachineRecord, stderr: string, extra: Partial<RemoteSessionOptions> = {}): Promise<string> {
  const ssh = machine.flavour === 'windows' ? new FakeWindowsSsh({ answer: () => ({ code: 255, stderr }) }) : new FakeSsh({ answer: () => ({ code: 255, stderr }) })
  const spec = remoteLaunchSpec(machine, { program: machine.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: 'tab-refused', machine, installId: 'f'.repeat(32), runner: ssh, spec, log: () => {}, reach: testReach({ runner: ssh, machine, installId: 'f'.repeat(32), quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), ...extra })
  let out = ''
  pty.onData((d) => { out += d })
  let exit: number | null = null
  pty.onExit((e) => { exit = e.exitCode })
  const start = Date.now()
  while (exit === null) {
    if (Date.now() - start > 4000) throw new Error(`no exit: ${out}`)
    await new Promise((r) => setTimeout(r, 10))
  }
  return out.replace(/\r\n/g, ' ')
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

/** A Mac that answers every script of an Add, then (`down`) refuses the connection. */
function macHost(down: () => boolean) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      if (down()) return { code: 255, stderr: REFUSED }
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Darwin', arch: 'arm64', home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin', claude: '/opt/homebrew/bin/claude' }) }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
        default: return { code: 1 }
      }
    },
  }
}

const CONFIGS = [{ id: 'cfg-mac', label: 'Mac', sessionType: 'ssh', sshConfig: { host: 'mac.lan', port: 22, username: 'dev' } }]

describe('a tab that started nothing on a machine that refused the connection', () => {
  it('a Mac: the setting and its place, then the next step', async () => {
    const note = await noteOf(MAC, REFUSED)
    expect(note).toContain(`could not start through the session helper on mac.lan: mac.lan could not be reached: it refused the connection. ${LOGIN}. Press Check on the Machines page, then Restart.`)
  })

  it('a Windows PC that refused the sign-in: the key file', async () => {
    const note = await noteOf(WIN, DENIED)
    expect(note).toContain(`. ${KEY}. Press Check on the Machines page`)
  })

  it('a Windows PC that refused the connection, and a Linux machine, say the built words alone', async () => {
    const win = await noteOf(WIN, 'ssh: connect to host win.lan port 22: Connection refused\r\n')
    expect(win).toContain('it refused the connection. Press Check on the Machines page')
    expect(win).not.toContain('Check the key')
    const lin = await noteOf(BASE, 'ssh: connect to host rocky.lan port 22: Connection refused\r\n')
    expect(lin).toContain('it refused the connection. Press Check on the Machines page')
    expect(lin).not.toContain('Check Remote Login')
    expect(lin).not.toContain('administrator')
  })
})

describe('a tab on an account that started nothing because the machine refused the accounts read', () => {
  const NOT_READ = 'so this tab started nothing.'
  const NEXT = 'Press Check on the Machines page, then Restart.'

  it('a Mac that refused the connection: the setting and its place, then the next step', async () => {
    const note = await noteOf(MAC, REFUSED, ON_AN_ACCOUNT)
    expect(note).toContain(`mac.lan could not be reached: it refused the connection), ${NOT_READ} ${LOGIN}. ${NEXT}`)
  })

  it('a Mac that did not answer: Remote Login and the firewall', async () => {
    const note = await noteOf(MAC, 'ssh: connect to host mac.lan port 22: Operation timed out\r\n', ON_AN_ACCOUNT)
    expect(note).toContain(`mac.lan could not be reached: it did not answer), ${NOT_READ} ${LOGIN}. Check the firewall: System Settings, Network, Firewall. ${NEXT}`)
  })

  it('a Windows PC that refused the key: the key file', async () => {
    const note = await noteOf(WIN, DENIED, ON_AN_ACCOUNT)
    expect(note).toContain(`${NOT_READ} ${KEY}. ${NEXT}`)
  })

  it('a Linux machine says the built words alone', async () => {
    const note = await noteOf(BASE, 'ssh: connect to host rocky.lan port 22: Connection refused\r\n', ON_AN_ACCOUNT)
    expect(note).toContain(`${NOT_READ} ${NEXT}`)
    expect(note).not.toContain('Check Remote Login')
  })

  it('a tab its machine keeps, refused the sign-in: the setting is named once', async () => {
    const note = await noteOf(MAC, 'dev@mac.lan: Permission denied (publickey,password,keyboard-interactive).\r\n', { ...ON_AN_ACCOUNT, kind: 'until-ended' })
    expect(note.split(LOGIN)).toHaveLength(2)
    // Lane MACP43: the next step once too, and no doubled full stop.
    expect(note.split('Press Check on the Machines page')).toHaveLength(2)
    expect(note).not.toContain('..')
  })
})

const brokers: AskpassBroker[] = []
afterEach(async () => { for (const b of brokers.splice(0)) await b.close() })
const ASKPASS_PROGRAM = process.platform === 'win32' ? 'C:\\aicc\\aicc-helper.exe' : '/opt/aicc/aicc-helper'

/** The app's own askpass (the real broker). `saved`: the password its configs keep; `typed`: what the user answers a dialog with
 *  (null cancels it). `asked`: the user is at that machine (a press there), so a dialog may be shown. */
function askpass(o: { saved?: string; typed?: string | null; asked?: boolean; host: string }): AskpassBroker {
  const b = new AskpassBroker({
    platform: process.platform, program: () => ASKPASS_PROGRAM, exists: () => true,
    password: () => (o.saved === undefined ? { none: true } : { password: o.saved }),
    log: () => {}, ask: async () => (o.typed === null || o.typed === undefined ? null : { answer: o.typed, keep: false }),
  } as unknown as AskpassDeps)
  brokers.push(b)
  if (o.asked !== false) b.retry({ host: o.host, port: 22, user: 'dev' })
  return b
}

/** A tab of `machine` whose every ssh puts `prompt` to the askpass and is then refused the sign-in. */
async function noteAsked(machine: RemoteMachineRecord, broker: AskpassBroker, prompt: string, extra: Partial<RemoteSessionOptions> = {}): Promise<string> {
  const refusal = { code: 255, stderr: `dev@${machine.host}: Permission denied (publickey,password).\r\n` }
  const host: FakeHost = { answer: () => refusal }
  const ssh: FakeSsh = machine.flavour === 'windows' ? new FakeWindowsSsh(host) : new FakeSsh(host)
  host.signIn = async (c: ExecCall) => {
    const token = c.env?.[ASKPASS_TOKEN_ENV]
    if (token) await broker.answer(`AICC-ASKPASS 1 ${token} ${Buffer.from(prompt, 'utf8').toString('hex')}`)
    // A cancelled password question ends that ssh on this computer (the broker's abort): it says nothing more.
    return ssh.children[ssh.calls.indexOf(c)].killed ? { code: 255 } : refusal
  }
  ssh.signIn = broker
  const spec = remoteLaunchSpec(machine, { program: machine.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: 'tab-asked', machine, installId: 'f'.repeat(32), runner: ssh, spec, log: () => {}, reach: testReach({ runner: ssh, machine, installId: 'f'.repeat(32), quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), ...extra })
  let out = ''
  pty.onData((d) => { out += d })
  let exit: number | null = null
  pty.onExit((e) => { exit = e.exitCode })
  const start = Date.now()
  while (exit === null) {
    if (Date.now() - start > 4000) throw new Error(`no exit: ${out}`)
    await new Promise((r) => setTimeout(r, 10))
  }
  return out.replace(/\r\n/g, ' ')
}

/** A Mac tab whose hold signs in and answers with its holder's record, and whose bridge's own ssh is then refused the sign-in.
 *  `asks`: that ssh put a password question to the askpass first. */
async function noteAtTheBridge(broker: AskpassBroker, asks: boolean): Promise<{ note: string; scripts: string[] }> {
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-bridge-'))
  const holder = new FakeHolder(remoteSessionId('tab-bridge'), 'tab-bridge', store)
  const record = { ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` }
  const ssh = new FakeSsh({
    answer: (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify(record)}\n` } : { stdout: result(c.values[0], {}) }),
    bridgeSignIn: async (c) => {
      const token = c.env?.[ASKPASS_TOKEN_ENV]
      if (asks && token) await broker.answer(`AICC-ASKPASS 1 ${token} ${Buffer.from(`dev@${MAC.host}'s password: `, 'utf8').toString('hex')}`)
      return { code: 255, stderr: `dev@${MAC.host}: Permission denied (publickey,password).\r\n` }
    },
  })
  ssh.signIn = broker
  const spec = remoteLaunchSpec(MAC, { program: MAC.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const pty = new RemoteHelperPty({ appPtyId: 'tab-bridge', machine: MAC, installId: 'f'.repeat(32), runner: ssh, spec, log: () => {}, reach: testReach({ runner: ssh, machine: MAC, installId: 'f'.repeat(32), quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
  let out = ''
  pty.onData((d) => { out += d })
  let exit: number | null = null
  pty.onExit((e) => { exit = e.exitCode })
  const start = Date.now()
  while (exit === null) {
    if (Date.now() - start > 4000) throw new Error(`no exit: ${out}`)
    await new Promise((r) => setTimeout(r, 10))
  }
  fs.rmSync(store, { recursive: true, force: true })
  return { note: out.replace(/\r\n/g, ' '), scripts: ssh.scripts() }
}

describe('a setting is named only where the machine refused something', () => {
  const password = (host: string) => `dev@${host}'s password: `
  const PASSPHRASE = "Enter passphrase for key '/home/u/.ssh/id_ed25519': "
  const noSetting = (note: string) => {
    expect(note).not.toContain('Check Remote Login')
    expect(note).not.toContain('administrator, check')
  }

  it('a password question the user cancels, on a Mac and on a Windows PC', async () => {
    for (const m of [MAC, WIN]) {
      const note = await noteAsked(m, askpass({ host: m.host, typed: null }), password(m.host))
      expect(note, m.host).toContain(ASKPASS_TEXT.cancelled)
      noSetting(note)
    }
  })

  it('a passphrase question the user cancels, on a Mac and on a Windows PC', async () => {
    for (const m of [MAC, WIN]) {
      const note = await noteAsked(m, askpass({ host: m.host, typed: null }), PASSPHRASE)
      expect(note, m.host).toContain(ASKPASS_TEXT.cancelled)
      noSetting(note)
    }
  })

  it('a question nobody was asked: the step was not the user\'s', async () => {
    const note = await noteAsked(WIN, askpass({ host: WIN.host, saved: 'pw', asked: false }), PASSPHRASE)
    expect(note).toContain('sign-in needed')
    noSetting(note)
  })

  it('a saved password a Windows PC refused, and the next start that holds it back', async () => {
    const broker = askpass({ host: WIN.host, saved: 'not it' })
    const first = await noteAsked(WIN, broker, password(WIN.host))
    expect(first).toContain(ASKPASS_TEXT.passwordRefused)
    noSetting(first)
    const next = await noteAsked(WIN, broker, password(WIN.host))
    expect(next).toContain(ASKPASS_TEXT.refusedBefore)
    noSetting(next)
  })

  it('a typed password a Windows PC refused', async () => {
    const note = await noteAsked(WIN, askpass({ host: WIN.host, typed: 'not it' }), password(WIN.host))
    expect(note).toContain(ASKPASS_TEXT.typedRefused)
    noSetting(note)
  })

  it('the same on a tab on an account, and on a restored tab its machine keeps', async () => {
    noSetting(await noteAsked(WIN, askpass({ host: WIN.host, typed: null }), password(WIN.host), ON_AN_ACCOUNT))
    noSetting(await noteAsked(WIN, askpass({ host: WIN.host, typed: null }), password(WIN.host), { kind: 'until-ended', restored: true }))
    noSetting(await noteAsked(WIN, askpass({ host: WIN.host, saved: 'not it' }), password(WIN.host), ON_AN_ACCOUNT))
  })

  it('a refused key sign-in still names it: a wrong passphrase on a Windows PC', async () => {
    const note = await noteAsked(WIN, askpass({ host: WIN.host, typed: 'wrong' }), PASSPHRASE)
    expect(note).toContain(ASKPASS_TEXT.passphraseRefused)
    expect(note).toContain(KEY)
  })

  it('the hold signed in and the bridge\'s own password question was cancelled: nothing is named', async () => {
    const { note, scripts } = await noteAtTheBridge(askpass({ host: MAC.host, typed: null }), true)
    expect(scripts.slice(0, 2), 'the hold answered before the bridge was refused').toEqual(['hold', 'bridge'])
    expect(note).toContain(ASKPASS_TEXT.cancelled)
    noSetting(note)
  })

  it('the hold signed in and the bridge was refused the key with nothing asked: Remote Login is named', async () => {
    const { note } = await noteAtTheBridge(askpass({ host: MAC.host, typed: null }), false)
    expect(note).toContain(LOGIN)
  })

  it('a saved password a Mac refused still names Remote Login, which also says who may sign in', async () => {
    const note = await noteAsked(MAC, askpass({ host: MAC.host, saved: 'not it' }), password(MAC.host))
    expect(note).toContain(ASKPASS_TEXT.passwordRefused)
    expect(note).toContain(LOGIN)
  })
})

describe('a Check of a machine that refused the connection', () => {
  it('a Mac: the answer and the record say the built words alone', async () => {
    let down = false
    const ssh = new FakeSsh(macHost(() => down))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [MAC_HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    const q = await m.prepare(CONFIGS, 'cfg-mac')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    const did = m.list()[0].did
    down = true
    const r = await m.check(did)
    expect(r.ok).toBe(false)
    expect(r.message?.endsWith(' did not pass its check: mac.lan could not be reached: it refused the connection.')).toBe(true)
    expect(r.message).not.toContain('Remote Login')
    expect(m.list()[0].check.detail).toBe('mac.lan could not be reached: it refused the connection.')
    // Lane MACP43: how far it got is kept, closed, and the card is given it with its last Check.
    expect(m.list()[0].check.reach).toEqual({ how: 'refused' })
    expect(m.views(() => SHA)[0].lastCheck.reach).toEqual({ how: 'refused' })
  })

  // Lane MACP43: what the sign-in was not given is kept too, so a cancelled question names no setting on the page.
  it.each([
    ['a password question the user cancels', { typed: null }, 'not-given'],
    ['a saved password the Mac refuses', { saved: 'not it' }, 'password'],
  ] as const)('%s: the record says the sign-in was refused, and how', async (_name, ask, missed) => {
    let down = false
    const host: FakeHost = macHost(() => down)
    const ssh = new FakeSsh(host)
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [MAC_HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    const q = await m.prepare(CONFIGS, 'cfg-mac')
    if (!q.ok) throw new Error(q.message)
    expect((await m.add(q.token)).ok).toBe(true)
    down = true
    const broker = askpass({ host: MAC.host, ...ask })
    ssh.signIn = broker
    host.signIn = async (c: ExecCall) => {
      const token = c.env?.[ASKPASS_TOKEN_ENV]
      if (token) await broker.answer(`AICC-ASKPASS 1 ${token} ${Buffer.from(`dev@${MAC.host}'s password: `, 'utf8').toString('hex')}`)
      return ssh.children[ssh.calls.indexOf(c)].killed ? { code: 255 } : { code: 255, stderr: `dev@${MAC.host}: Permission denied (publickey,password).\r\n` }
    }
    expect((await m.check(m.list()[0].did)).ok).toBe(false)
    expect(m.list()[0].check.reach).toEqual({ how: 'sign-in', missed })
  })

  // The record is a file: what it holds of a failed Check is read strictly.
  it.each([
    ['a state this build does not know: nothing is kept', { how: 'somewhere', missed: 'password' }, undefined],
    ['a miss it does not know: the state alone', { how: 'sign-in', missed: 'somehow' }, { how: 'sign-in' }],
  ])('a record with %s', (_name, reach, want) => {
    const store = memoryStore()
    store.value = { v: 1, installId: 'f'.repeat(32), machines: [{ ...MAC, check: { at: 1, ok: false, detail: 'refused.', reach } }] }
    const m = new RemoteMachines({ runner: new FakeSsh(macHost(() => true)), store, bundled: async () => ({ ok: true, helpers: [MAC_HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    expect(m.list()[0].check.reach).toEqual(want)
  })

  it('at Add, with no record yet, nothing is added to the words', async () => {
    const ssh = new FakeSsh(macHost(() => true))
    const m = new RemoteMachines({ runner: ssh, store: memoryStore(), bundled: async () => ({ ok: true, helpers: [MAC_HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    const q = await m.prepare(CONFIGS, 'cfg-mac')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r.ok).toBe(false)
    expect(r.message).toContain('it refused the connection.')
    expect(r.message).not.toContain('Remote Login')
  })
})
