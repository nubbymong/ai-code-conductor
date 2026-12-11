/**
 * 2.1.3-beta.32 lane L5.1 (plan D39, D43, A7, A8; planning #551): a machine is
 * named after itself, never after the saved config it was picked from; the
 * user can rename it, and a Check never replaces a name the user set. Against
 * a fake ssh (fake-ssh.ts): nothing leaves this computer.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { RemoteMachines, machineNameProblem, namedRecord, ownName, readHostName, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { HOST_NAME_READS, scriptText } from '../../../src/main/remote-helper/scripts'
import { windowsScriptSpec } from '../../../src/main/remote-helper/scripts-windows'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { REMOTE_MACHINE_NAME_MAX } from '../../../src/shared/remote-machines'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const CONFIGS = [{ id: 'cfg-field', label: 'Field Notes', sessionType: 'ssh', sshConfig: { host: 'node.lan', port: 22, username: 'dev' } }]
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')

/** A Linux host that names itself `name` (absent: prints no name). */
function host(name: { value?: string; selftestOk?: boolean } = {}) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'x86_64', ...(name.value !== undefined ? { 'host-name': name.value } : {}), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":${name.selftestOk === false ? 'false' : 'true'},"helper":"0.1.0","checks":[{"name":"frames","ok":${name.selftestOk === false ? 'false' : 'true'}}]}\n` }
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

let logs: string[] = []
function machines(ssh: FakeSsh, store: MachineStore = memoryStore()) {
  return new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers: [HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: (l) => { logs.push(l) } })
}
beforeEach(() => { logs = [] })

async function added(name: { value?: string; selftestOk?: boolean } = {}) {
  const ssh = new FakeSsh(host(name))
  const store = memoryStore()
  const m = machines(ssh, store)
  const q = await m.prepare(CONFIGS, 'cfg-field')
  if (!q.ok) throw new Error(q.message)
  const r = await m.add(q.token)
  return { ssh, store, m, r, did: m.list()[0]?.did }
}

/** A record as beta.31 wrote it: named after the config it was added from, no own name, no flag. */
function beta31Record(did: string): Record<string, unknown> {
  return {
    did, host: 'node.lan', port: 22, user: 'dev', label: 'Field Notes', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true,
    claudePath: '/usr/bin/claude', path: '/usr/bin:/bin', lang: null, helper: { path: HELPER.path, version: '0.1.0', sha256: SHA, folder: HELPER.folder },
    check: { at: 1, ok: true }, seenAt: 1,
  }
}

describe('the probes read the machine\'s own name', () => {
  it('the sh probe reads a Mac\'s LocalHostName, else hostname, else uname -n, as hex', () => {
    const text = scriptText('probe')
    for (const line of HOST_NAME_READS) expect(text).toContain(line)
    expect(text).toContain('scutil --get LocalHostName')
    expect(text).toContain('hn=$(hostname ')
    expect(text).toContain('uname -n')
    expect(text).toContain('r host-name "$(printf "%s" "$hn" | head -c 256 | hx)"')
    // Its own variable: the checks keep the home folder's real path in `h`.
    for (const line of HOST_NAME_READS) expect(line).not.toMatch(/(^|[;&|] *)h=/)
    // after `hx` is defined, so the read can use it
    expect(text.indexOf('hx() {')).toBeLessThan(text.indexOf('r host-name'))
  })
  it('the Windows probe reads its ComputerName, as hex', () => {
    expect(windowsScriptSpec('probe').body).toContain("AiccOut 'host-name' (AiccHex $env:COMPUTERNAME)")
  })
})

describe('readHostName: text from another machine', () => {
  it('takes one plain name', () => {
    expect(readHostName(hex('render-node'))).toBe('render-node')
    expect(readHostName(hex('  render-node  '))).toBe('render-node')
  })
  it('takes the first line only', () => {
    expect(readHostName(hex('box-1\nsecond line'))).toBe('box-1')
    expect(readHostName(hex('box-1\r\n'))).toBe('box-1')
  })
  it('refuses a name with a control or format character', () => {
    expect(readHostName(hex('box\u0007bell'))).toBeNull()
    expect(readHostName(hex('box\u001b[31mred'))).toBeNull()
    expect(readHostName(hex('evil‮gnp.exe'))).toBeNull()
    expect(readHostName(hex('zero​width'))).toBeNull()
  })
  it('cuts a long name to REMOTE_MACHINE_NAME_MAX characters, never in the middle of one', () => {
    expect(readHostName(hex('x'.repeat(200)))).toBe('x'.repeat(REMOTE_MACHINE_NAME_MAX))
    // 70 letters then 20 four-byte characters: 150 bytes, 90 characters; the
    // cut at 80 keeps 10 of them whole.
    const face = String.fromCodePoint(0x1f600)
    const cut = readHostName(hex(`${'a'.repeat(70)}${face.repeat(20)}`))!
    expect(Array.from(cut)).toHaveLength(REMOTE_MACHINE_NAME_MAX)
    expect(cut).toBe(`${'a'.repeat(70)}${face.repeat(10)}`)
    expect(readHostName(hex('é'.repeat(100)))).toBe('é'.repeat(REMOTE_MACHINE_NAME_MAX))
  })
  it('missing, empty, not hex, over the read bound or not UTF-8: none', () => {
    expect(readHostName(undefined)).toBeNull()
    expect(readHostName('')).toBeNull()
    expect(readHostName(hex('   '))).toBeNull()
    expect(readHostName('zz')).toBeNull()
    expect(readHostName(hex('y'.repeat(300)))).toBeNull()
    expect(readHostName('ff fe')).toBeNull()
    expect(readHostName('fffe')).toBeNull()
  })
})

describe('Add names the machine after itself', () => {
  it('a new Add stores the machine\'s own name, not the saved config\'s', async () => {
    const { m, r, did } = await added({ value: hex('render-node') })
    expect(r.ok).toBe(true)
    expect(r.did).toBe(did)
    const [rec] = m.list()
    expect(rec.label).toBe('render-node')
    expect(rec.hostName).toBe('render-node')
    expect(rec.customName).toBeUndefined()
    expect(JSON.stringify(m.list())).not.toContain('Field Notes')
    expect(r.message).toContain('render-node (dev@node.lan:22)')
    const [view] = m.views(() => SHA)
    expect(view).toMatchObject({ label: 'render-node', hostName: 'render-node', name: 'render-node (dev@node.lan:22)' })
    expect(view.customName).toBeUndefined()
  })
  it('a machine that names nothing is user@host, still never the config\'s name', async () => {
    const { m } = await added()
    expect(m.list()[0].label).toBe('dev@node.lan')
    expect(m.list()[0].hostName).toBeUndefined()
  })
  it('the Add list still names each config by its own name (what the user picks from)', async () => {
    const m = machines(new FakeSsh(host()))
    expect(m.candidates(CONFIGS)[0].label).toBe('Field Notes')
  })
})

describe('Check and the machine\'s own name (D43)', () => {
  it('a machine added before this beta, named after a config, takes its own name at its next Check that passes', async () => {
    const did = '0123456789abcdef0123456789abcdef'
    const store = memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [beta31Record(did)] })
    const ssh = new FakeSsh(host({ value: hex('render-node') }))
    const m = machines(ssh, store)
    // beta.31's record loads as it was, with no step from the user.
    expect(m.list()[0]).toMatchObject({ did, label: 'Field Notes' })
    expect(m.views(() => SHA)[0].name).toBe('Field Notes (dev@node.lan:22)')
    const r = await m.check(did)
    expect(r.ok).toBe(true)
    expect(m.list()[0]).toMatchObject({ label: 'render-node', hostName: 'render-node' })
  })
  it('a Check that does not pass keeps the name it had', async () => {
    const did = '0123456789abcdef0123456789abcdef'
    const store = memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [beta31Record(did)] })
    const m = machines(new FakeSsh(host({ value: hex('render-node'), selftestOk: false })), store)
    const r = await m.check(did)
    expect(r.ok).toBe(false)
    expect(m.list()[0].label).toBe('Field Notes')
    expect(m.list()[0].hostName).toBeUndefined()
  })
  it('a Check that cannot reach the machine keeps the name it had', async () => {
    const { m, ssh, did } = await added({ value: hex('render-node') })
    ssh.host = { answer: () => ({ code: 255, stderr: 'ssh: connect to host node.lan port 22: Connection refused\n' }) }
    expect((await m.check(did)).ok).toBe(false)
    expect(m.list()[0]).toMatchObject({ label: 'render-node', hostName: 'render-node' })
  })
  it('a Check keeps a name the user set, and records the machine\'s own name beside it', async () => {
    const { m, ssh, did } = await added({ value: hex('render-node') })
    expect((await m.rename(did, 'Node')).ok).toBe(true)
    ssh.host = host({ value: hex('render-node-2') })
    expect((await m.check(did)).ok).toBe(true)
    expect(m.list()[0]).toMatchObject({ label: 'Node', customName: true, hostName: 'render-node-2' })
  })
  it('a rename made while a Check runs is not overwritten by that Check', async () => {
    const { m, ssh, did } = await added({ value: hex('render-node') })
    const inner = host({ value: hex('render-node') })
    let renamed = false
    ssh.host = { answer: (c) => { if (c.script === 'selftest' && !renamed) { renamed = true; void m.rename(did, 'Mid-check') } return inner.answer(c) } }
    expect((await m.check(did)).ok).toBe(true)
    expect(renamed).toBe(true)
    expect(m.list()[0]).toMatchObject({ label: 'Mid-check', customName: true })
  })
})

describe('Rename (D39, A8)', () => {
  it('sets the user\'s name, kept in the record with its flag; nothing reaches the machine', async () => {
    const { m, ssh, store, did } = await added({ value: hex('render-node') })
    const before = ssh.calls.length
    const r = await m.rename(did, '  My Node  ')
    expect(r).toMatchObject({ ok: true, did })
    expect(ssh.calls.length).toBe(before)
    expect(m.list()[0]).toMatchObject({ label: 'My Node', customName: true, hostName: 'render-node' })
    expect(JSON.stringify(store.value)).toContain('"customName":true')
    expect(m.views(() => SHA)[0]).toMatchObject({ label: 'My Node', customName: true, name: 'My Node (dev@node.lan:22)' })
  })
  it('an empty name returns the machine to its own name, else user@host', async () => {
    const { m, did } = await added({ value: hex('render-node') })
    await m.rename(did, 'Node')
    expect((await m.rename(did, '   ')).ok).toBe(true)
    expect(m.list()[0].label).toBe('render-node')
    expect(m.list()[0].customName).toBeUndefined()
    const plain = await added()
    await plain.m.rename(plain.did, 'X')
    await plain.m.rename(plain.did, '')
    expect(plain.m.list()[0].label).toBe('dev@node.lan')
  })
  it('refuses a name over the bound, with a control character, or not text, and changes nothing', async () => {
    const { m, did } = await added({ value: hex('render-node') })
    for (const bad of ['x'.repeat(REMOTE_MACHINE_NAME_MAX + 1), 'two\nlines', 'tab\there', 'rtl‮flip', 42, null, undefined, {}]) {
      const r = await m.rename(did, bad)
      expect(r.ok).toBe(false)
      expect(r.message).toMatch(/^That name was not taken: /)
    }
    expect((await m.rename(did, 'x'.repeat(REMOTE_MACHINE_NAME_MAX))).ok).toBe(true)
    expect(m.list()[0].label).toBe('x'.repeat(REMOTE_MACHINE_NAME_MAX))
  })
  it('a device id that is not on the list, or not one, is refused', async () => {
    const { m } = await added()
    expect((await m.rename('f'.repeat(32), 'A')).ok).toBe(false)
    expect((await m.rename('../x', 'A')).ok).toBe(false)
  })
  it('machineNameProblem and ownName', () => {
    expect(machineNameProblem('')).toBeNull()
    expect(machineNameProblem('Node')).toBeNull()
    expect(machineNameProblem('a\u0000b')).not.toBeNull()
    expect(ownName({ hostName: 'box', user: 'u', host: 'h' })).toBe('box')
    expect(ownName({ user: 'u', host: 'h' })).toBe('u@h')
  })
})

describe('the records file keeps the name and its flag strictly', () => {
  it('a stored flag whose name is over the bound reads as no flag; a stored own name over the bound is dropped', () => {
    const did = '0123456789abcdef0123456789abcdef'
    const rec = { ...beta31Record(did), label: 'y'.repeat(150), customName: true, hostName: 'z'.repeat(150) }
    const m = machines(new FakeSsh(host()), memoryStore({ v: 1, installId: 'f'.repeat(32), machines: [rec] }))
    const [r] = m.list()
    expect(r.customName).toBeUndefined()
    expect(r.hostName).toBeUndefined()
    expect(r.label).toBe('y'.repeat(150))
  })
  it('namedRecord: an Add takes the machine\'s own name, a passed Check takes it unless the user named it', () => {
    const base = { did: 'a'.repeat(32), host: 'h', port: 22, user: 'u', label: 'old', addedAt: 0, os: 'Linux', arch: 'x86_64', home: '/h', shell: '/bin/sh', shellIsSh: true, claudePath: null, path: '', lang: null, helper: { path: 'p', version: '0.1.0', sha256: SHA, folder: HELPER.folder }, check: { at: 1, ok: true } } as RemoteMachineRecord
    expect(namedRecord({ ...base, hostName: 'own' }, null).label).toBe('own')
    expect(namedRecord(base, null).label).toBe('u@h')
    expect(namedRecord({ ...base, hostName: 'own' }, { ...base, label: 'mine', customName: true })).toMatchObject({ label: 'mine', customName: true, hostName: 'own' })
    expect(namedRecord({ ...base, hostName: 'own' }, { ...base, label: 'config name' })).toMatchObject({ label: 'own', hostName: 'own' })
    expect(namedRecord({ ...base, hostName: 'own', check: { at: 2, ok: false } }, { ...base, label: 'config name' })).toMatchObject({ label: 'config name' })
  })
})
