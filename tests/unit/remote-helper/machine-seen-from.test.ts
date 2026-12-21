/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): the record on THIS computer remembers the address this computer reached the machine from at
 * its last success (`seenFrom`), so the Machines page can say Address changed when the machine is out and the address differs.
 *
 * - `seenFrom` is an optional field of the record, read strictly when the file is read: an IP address as text (isIpAddressText:
 *   at most 45 characters, no zone, no brackets, no spaces), anything else is dropped (the record stays whole).
 * - `noteSeenFrom(did, address)` writes it after a success, and only when it differs (the same place, the first 64 bits of an
 *   IPv6 address, is the same): no write for the same address, for something that is no address, for a machine not added.
 * - A Check (which makes its record afresh from its probe) keeps it, whether it passed or not.
 * - The log line of a write names the machine and says the address was kept, and carries neither the old address nor the new one.
 * - The record is in this computer's remote-machines.json; nothing here touches the shared resources folder.
 */
import { describe, it, expect } from 'vitest'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const SHA = 'a'.repeat(64)
const DID = '0123456789abcdef0123456789abcdef'
const INSTALL = 'f'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: DID, host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}

function rig(records: unknown[]): { m: RemoteMachines; writes: () => number; stored: () => Array<Record<string, unknown>>; logs: string[] } {
  const s: { value: unknown; writes: number } = { value: { v: 1, installId: INSTALL, machines: records }, writes: 0 }
  const store: MachineStore = { read: () => s.value, write: (v) => { s.writes++; s.value = JSON.parse(JSON.stringify(v)) } }
  const logs: string[] = []
  const m = new RemoteMachines({ runner: undefined as never, store, bundled: async () => ({ ok: true, helpers: [] }), inUse: () => 0, log: (l: string) => logs.push(l) })
  return { m, writes: () => s.writes, stored: () => (s.value as { machines: Array<Record<string, unknown>> }).machines, logs }
}

describe('seenFrom is read strictly when the file is read', () => {
  it('keeps an address of either family, and drops what is not one, leaving the record whole', () => {
    for (const ok of ['192.0.2.7', '2001:db8::7', '2001:db8:0:0:0:0:0:7', '::ffff:192.0.2.7', '2001:db8:1234:5678:9abc:def0:1234:5678']) {
      expect(rig([{ ...MACHINE, seenFrom: ok }]).m.get(DID)?.seenFrom, ok).toBe(ok)
    }
    const odd: unknown[] = [
      '', ' ', '192.0.2.7 ', ' 192.0.2.7', '192.0.2.7\n', '192.0.2.07', '256.0.0.1', '1.2.3', '1.2.3.4.5', 'pi.lan', '-oProxyCommand=id', '$(id)',
      'fe80::1%eth0', '[::1]', '2001:db8::7::8', ':::', 'g::1', '1:2:3:4:5:6:7:8:9', 'a'.repeat(46), '1'.repeat(300), '192.0.2.7'.repeat(10),
      5, null, true, {}, [], ['192.0.2.7'], { address: '192.0.2.7' },
    ]
    for (const bad of odd) {
      const got = rig([{ ...MACHINE, seenFrom: bad }]).m.get(DID)
      expect(got, JSON.stringify(bad)).toBeDefined()
      expect(got?.host).toBe('pi.lan')
      expect(got, JSON.stringify(bad)).not.toHaveProperty('seenFrom')
    }
  })

  it('a record that has none has none', () => {
    expect(rig([MACHINE]).m.get(DID)).not.toHaveProperty('seenFrom')
  })
})

describe('noteSeenFrom', () => {
  it('writes the address of a success when none was remembered, and when it differs, and says so without the address', () => {
    const t = rig([MACHINE])
    t.m.noteSeenFrom(DID, '192.0.2.50')
    expect(t.writes()).toBe(1)
    expect(t.m.get(DID)?.seenFrom).toBe('192.0.2.50')
    t.m.noteSeenFrom(DID, '198.51.100.9')
    expect(t.writes()).toBe(2)
    expect(t.m.get(DID)?.seenFrom).toBe('198.51.100.9')
    // The machine is named (by its host, as every line of this file does); neither address is in any line.
    expect(t.logs.length).toBeGreaterThan(0)
    for (const line of t.logs) {
      expect(line).not.toContain('192.0.2.50')
      expect(line).not.toContain('198.51.100.9')
      expect(line).toContain(DID.slice(0, 8))
    }
  })

  it('writes nothing for the same address, and for the same first 64 bits of an IPv6 one (privacy addresses change the rest)', () => {
    const t = rig([{ ...MACHINE, seenFrom: '2001:db8:1:2:aaaa:bbbb:cccc:dddd' }])
    t.m.noteSeenFrom(DID, '2001:db8:1:2:aaaa:bbbb:cccc:dddd')
    t.m.noteSeenFrom(DID, '2001:db8:1:2:1111:2222:3333:4444')
    expect(t.writes()).toBe(0)
    expect(t.m.get(DID)?.seenFrom).toBe('2001:db8:1:2:aaaa:bbbb:cccc:dddd')
    // A different network, or a different family, is a change.
    t.m.noteSeenFrom(DID, '2001:db8:1:3:aaaa:bbbb:cccc:dddd')
    expect(t.writes()).toBe(1)
    t.m.noteSeenFrom(DID, '192.0.2.7')
    expect(t.writes()).toBe(2)
    expect(t.m.get(DID)?.seenFrom).toBe('192.0.2.7')
  })

  it('writes nothing for what is no address, or for a machine that is not added', () => {
    const t = rig([MACHINE])
    for (const bad of ['', 'pi.lan', '-oProxyCommand=id', '192.0.2.7\n', 'fe80::1%eth0', '[::1]', 'a'.repeat(46), 5, null, undefined, {}]) t.m.noteSeenFrom(DID, bad as unknown as string)
    t.m.noteSeenFrom('e'.repeat(32), '192.0.2.7')
    t.m.noteSeenFrom('not a did' as string, '192.0.2.7')
    t.m.noteSeenFrom(5 as unknown as string, '192.0.2.7')
    expect(t.writes()).toBe(0)
    expect(t.stored()[0]).not.toHaveProperty('seenFrom')
  })

  it('touches nothing else in the record: not its Check, its helper, its name', () => {
    const t = rig([{ ...MACHINE, check: { at: 5, ok: false, detail: 'it refused', unreachable: true } }])
    const before = JSON.parse(JSON.stringify(t.m.get(DID)))
    t.m.noteSeenFrom(DID, '192.0.2.7')
    expect(JSON.parse(JSON.stringify(t.m.get(DID)))).toEqual({ ...before, seenFrom: '192.0.2.7' })
  })
})

describe('a Check keeps it', () => {
  function host(passes: boolean): { answer: (c: ExecCall) => FakeAnswer } {
    return {
      answer: (c) => {
        if (!passes) return { code: 255, stderr: 'ssh: connect to host pi.lan port 22: Connection timed out\r\n' }
        const n = c.values[0]
        switch (c.script) {
          case 'probe': return { stdout: result(n, { os: 'Linux', arch: 'aarch64', 'host-name': Buffer.from('Pi').toString('hex'), home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '', 'il-path': '/usr/bin:/bin', 'il-claude': '/home/dev/.local/bin/claude' }) }
          case 'install': return { stdout: result(n, { hash: SHA }) }
          case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
          case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
          case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
          case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
          default: return { code: 1 }
        }
      },
    }
  }
  function checkable(passes: boolean): { m: RemoteMachines; get: () => RemoteMachineRecord | undefined } {
    const runner = new FakeSsh(host(passes))
    const helper = { id: 'linux-arm64', path: 'linux-arm64/aicc-helper', file: '/x/linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: MACHINE.helper.folder }
    const s: { value: unknown } = { value: { v: 1, installId: INSTALL, machines: [{ ...MACHINE, seenFrom: '192.0.2.50' }] } }
    const store: MachineStore = { read: () => s.value, write: (v) => { s.value = JSON.parse(JSON.stringify(v)) } }
    const m = new RemoteMachines({ runner, store, bundled: async () => ({ ok: true, helpers: [helper] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {} })
    return { m, get: () => m.get(DID) }
  }

  it('a Check that passed leaves the address it remembered, and so does one that could not reach the machine', async () => {
    for (const passes of [true, false]) {
      const t = checkable(passes)
      const out = await t.m.check(DID)
      expect(out.ok, String(passes)).toBe(passes)
      expect(t.get()?.seenFrom, `check passes: ${passes}`).toBe('192.0.2.50')
    }
  })
})
