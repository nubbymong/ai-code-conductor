/**
 * An arm64 Linux helper, so a Raspberry Pi can be added (2.1.3-beta.19,
 * section 1.3), against the fake ssh (fake-ssh.ts):
 * Add and Check take a machine whose `uname -m` is x86_64 or aarch64 through
 * the fixed table (manifest.ts HOST_HELPER_ROWS). The host's answer only
 * selects a row and never forms a path; the row's file is the one uploaded,
 * checked against its own manifest entry, and the launcher's hash check and
 * the record use that entry. Any other architecture (armhf, riscv64, ...), or
 * a build without that row's file, is refused with its plain sentence and
 * nothing is uploaded. From 2.1.3-beta.29 (plan step L4.1)
 * a row is the host's system and architecture together: Add also takes a Mac
 * (Darwin on arm64 or x86_64), by its own row. The 32-bit ARM Linux row is on
 * HOLD (plan step L5.11), so armv6l, armv7l and armv8l are refused with the
 * sentence that names the rows this build carries. The question names both files with their sizes and
 * hashes, its token holds both hashes, and a file the question did not name is
 * never sent. The cards and the routing compare each machine with the entry
 * of its own architecture.
 *
 * Also the Pi's setup notes 1, 3, 6, 7 and 8 that name this code (Add, Check,
 * Remove and their fixed scripts): each is pinned here.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createHash } from 'crypto'
import { RemoteMachines, MACHINE_TEXT, consentDetails, type BundledHelpers, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { CHANGED_HOST_HELPER, HOST_HELPER_ROWS, NO_HOST_HELPER, hostHelperRow, type BundledHostHelper, type HostPair, type HostRowId } from '../../../src/main/remote-helper/manifest'
import { HELPER_ONLY_STEP, routeSshTab, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { LOGIND_READS, SCRIPT_NAMES, SETUP_READS, scriptText, type ScriptName } from '../../../src/main/remote-helper/scripts'
import { REMOTE_OTHER_HELPER } from '../../../src/shared/remote-machines'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const X64_BYTES = Buffer.alloc(3 * 1024 * 1024, 7)
const ARM_BYTES = Buffer.alloc(2_936_013, 9)
const X64_SHA = sha(X64_BYTES)
const ARM_SHA = sha(ARM_BYTES)
const helperOf = (arch: 'x86_64' | 'aarch64', bytes: Buffer, version = '0.1.0'): BundledHostHelper => {
  const s = sha(bytes)
  const { id, path } = hostHelperRow('Linux', arch)!
  return { id, path, file: `/app/resources/helper/${path}`, version, sha256: s, size: bytes.length, folder: `${version}-${s.slice(0, 12)}` }
}
const X64 = helperOf('x86_64', X64_BYTES)
const ARM = helperOf('aarch64', ARM_BYTES)

const CONFIGS = [{ id: 'cfg-arm', label: 'Arm board', sessionType: 'ssh', sshConfig: { host: 'arm.lan', port: 22, username: 'dev' } }]

/** A Linux host of architecture `arch` that answers each fixed script as a real
 *  one would: the install reports the hash of the bytes that arrived. */
function host(arch: string, over: Partial<Record<ScriptName, (c: ExecCall) => FakeAnswer>> = {}) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const custom = over[c.script]
      if (custom) return custom(c)
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { os: 'Linux', arch, home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }) }
        case 'install': return { stdout: result(n, { hash: sha(c.stdin) }) }
        case 'commit': case 'discard': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'list': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n{"v":1,"sessions":[],"removed":0,"skipped":0}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${c.values[4]}\n${result(n, {})}` }
        default: return { code: 1 }
      }
    },
  }
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

let logs: string[] = []
beforeEach(() => { logs = [] })

/** The machine list with this build's helpers (`helpers()`, asked at each use)
 *  and the file reader watched: it hands out only the files there are (the
 *  two Linux ones, and the other rows' of OTHER_BYTES). */
function machines(ssh: FakeSsh, helpers: () => BundledHostHelper[] = () => [X64, ARM], store: MachineStore & { value: unknown } = memoryStore()) {
  const files: Record<string, Buffer> = { [X64.file]: X64_BYTES, [ARM.file]: ARM_BYTES }
  for (const [id, b] of Object.entries(OTHER_BYTES)) files[`/app/resources/helper/${id}/aicc-helper`] = b
  const readFile = vi.fn(async (file: string) => {
    const b = files[file]
    if (!b) throw new Error(`ENOENT: ${file}`)
    return b
  })
  const m = new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers: helpers() }), readFile, inUse: () => 0, log: (l) => { logs.push(l) } })
  return { m, readFile, store }
}

/** The Add's answer as it came. */
async function addFull(m: RemoteMachines) {
  const q = await m.prepare(CONFIGS, 'cfg-arm')
  if (!q.ok) throw new Error(q.message)
  return m.add(q.token)
}

/** Its sentence and its outcome. The kind of failure rides beside them (2.1.3-beta.45) and is held below. */
async function addOn(m: RemoteMachines) {
  const { failure: _kind, ...said } = await addFull(m)
  return said
}

/** This build's SHA-256 for an architecture, as the handlers hand it to the
 *  cards and the routing (null: none for it). */
const bundledFor = (helpers: BundledHostHelper[]) => (host: HostPair) => helpers.find((h) => h.id === hostHelperRow(host.os, host.arch)?.id)?.sha256 ?? null

describe('the fixed table', () => {
  it('has exactly two Linux rows: x86_64 takes linux-x64/aicc-helper and aarch64 takes linux-arm64/aicc-helper', () => {
    expect(HOST_HELPER_ROWS.filter((r) => r.os === 'Linux').map((r) => [[...r.arches], r.path, r.name, { ...r.check }])).toEqual([
      [['x86_64'], 'linux-x64/aicc-helper', 'Linux x86-64', { kind: 'elf64', machine: 62 }],
      [['aarch64'], 'linux-arm64/aicc-helper', 'Linux arm64', { kind: 'elf64', machine: 183 }],
    ])
    expect(hostHelperRow('Linux', 'aarch64')?.path).toBe('linux-arm64/aicc-helper')
    expect(hostHelperRow('Linux', 'x86_64')?.path).toBe('linux-x64/aicc-helper')
    // Equality only: nothing near a row's name selects it.
    for (const other of ['arm64', 'AARCH64', ' aarch64', 'aarch64 ', 'aarch64_be', 'armv7l', 'armhf', 'x86_64/../linux-arm64', 'linux-arm64', '', null, undefined, 62]) expect(hostHelperRow('Linux', other), String(other)).toBeNull()
  })
})

describe('Add takes the helper of the machine\'s own architecture', () => {
  it('a machine answering aarch64 gets linux-arm64/aicc-helper: its bytes on standard input, its folder and hash through the launcher, and the record names it', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m, readFile } = machines(ssh)
    const r = await addOn(m)
    // Named as its card names it: the label, then user@host:port (2.1.3-beta.19 release smoke).
    // 2.1.3-beta.32: never its config's name; its probe here prints none of its own.
    expect(r).toEqual({ ok: true, did: m.list()[0].did, message: 'Added dev@arm.lan (dev@arm.lan:22). Its self-test passed.' })
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'setup'])
    // Only the arm64 file is read and sent, exactly its bytes, with its size.
    expect(readFile.mock.calls.map((c) => c[0])).toEqual([ARM.file])
    const install = ssh.calls[1]
    expect(install.stdin.equals(ARM_BYTES)).toBe(true)
    expect(install.values[3]).toBe(String(ARM_BYTES.length))
    // It goes into the arm64 file's own folder, and the launcher checks it against the arm64 entry's hash.
    expect(ssh.calls[2].values[3]).toBe(ARM.folder)
    for (const c of ssh.calls.slice(3).filter((x) => x.script !== 'setup')) expect(c.values.slice(3), c.script).toEqual([ARM.folder, ARM_SHA])
    const [rec] = m.list()
    expect(rec).toMatchObject({ os: 'Linux', arch: 'aarch64', helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: ARM_SHA, folder: ARM.folder }, check: { ok: true } })
    // Its card reads this build's helper, and says the system it is.
    // The card names the architecture as the consent does (2.1.3-beta.19 text smoke #31).
    expect(m.views(bundledFor([X64, ARM]))[0]).toMatchObject({ checked: true, os: 'Linux', arch: 'arm64' })
    expect(m.views(bundledFor([X64, ARM]))[0]).not.toHaveProperty('system')
  })

  it('a machine answering x86_64 gets linux-x64/aicc-helper, as before', async () => {
    const ssh = new FakeSsh(host('x86_64'))
    const { m, readFile } = machines(ssh)
    expect((await addOn(m)).ok).toBe(true)
    expect(readFile.mock.calls.map((c) => c[0])).toEqual([X64.file])
    expect(ssh.calls[1].stdin.equals(X64_BYTES)).toBe(true)
    expect(ssh.calls[2].values[3]).toBe(X64.folder)
    expect(m.list()[0]).toMatchObject({ arch: 'x86_64', helper: { path: 'linux-x64/aicc-helper', sha256: X64_SHA, folder: X64.folder } })
  })

  // Pi note 1: older boards run 32-bit armhf. With the 32-bit ARM Linux row on
  // HOLD (plan step L5.11), armv6l, armv7l and armv8l have no row either, as
  // every other answer here.
  for (const arch of ['armhf', 'armv6l', 'armv7l', 'armv8l', 'aarch64_be', 'arm64', 'i686', 'riscv64', 'x86_64/../linux-arm64', 'linux-arm64', 'AARCH64']) {
    it(`a machine answering ${JSON.stringify(arch)} is refused with its sentence after the probe, and nothing is read, uploaded or kept`, async () => {
      const ssh = new FakeSsh(host(arch))
      const { m, readFile } = machines(ssh)
      expect(await addOn(m)).toEqual({ ok: false, message: MACHINE_TEXT.noRow('Linux', arch, ['Linux x86-64', 'Linux arm64']) })
      expect(MACHINE_TEXT.noRow('Linux', arch, ['Linux x86-64', 'Linux arm64'])).toBe(`It is Linux on ${arch}. This build of the app adds only these machines: Linux x86-64; Linux arm64.`)
      expect(ssh.scripts()).toEqual(['probe'])
      expect(readFile).not.toHaveBeenCalled()
      expect(m.list()).toEqual([])
    })
  }

  it('a build that carries no helper for the machine\'s architecture refuses it with its sentence, and uploads nothing', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m, readFile } = machines(ssh, () => [X64])
    expect(await addOn(m)).toEqual({ ok: false, message: MACHINE_TEXT.noArchHelper('Linux arm64') })
    expect(MACHINE_TEXT.noArchHelper('Linux arm64')).toBe('This build of the app carries no session helper for this kind of machine (Linux arm64), so nothing was installed on it.')
    expect(ssh.scripts()).toEqual(['probe'])
    expect(readFile).not.toHaveBeenCalled()
    expect(m.list()).toEqual([])
  })

  it('a helper handed out under the arm64 architecture but the x86-64 path is never taken for the arm64 row', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const wrong: BundledHostHelper = { ...X64, id: 'linux-arm64' }
    const { m, readFile } = machines(ssh, () => [X64, wrong])
    expect(await addOn(m)).toEqual({ ok: false, message: MACHINE_TEXT.noArchHelper('Linux arm64') })
    expect(readFile).not.toHaveBeenCalled()
    expect(ssh.scripts()).toEqual(['probe'])
  })
})

/** The bytes of a helper of another row of the host table (2.1.3-beta.29,
 *  plan section 5.1), by the row's id. */
const OTHER_BYTES: Partial<Record<HostRowId, Buffer>> = {
  'darwin-arm64': Buffer.alloc(1024, 2), 'darwin-x64': Buffer.alloc(1024, 3),
}
/** A helper of another row of the host table. */
const otherRow = (id: HostRowId): BundledHostHelper => {
  const bytes = OTHER_BYTES[id]!
  const s = sha(bytes)
  const path = `${id}/aicc-helper`
  return { id, path, file: `/app/resources/helper/${path}`, version: '0.1.0', sha256: s, size: bytes.length, folder: `0.1.0-${s.slice(0, 12)}` }
}
/** A probe that answers `os` as its system: a Mac with its own home and zsh. */
const probeAs = (os: string, arch: string) => (c: ExecCall): FakeAnswer => ({
  stdout: result(c.values[0], os === 'Darwin'
    ? { os, arch, home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin:/usr/sbin:/sbin', claude: '/opt/homebrew/bin/claude' }
    : { os, arch, home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }),
})

describe('a row is both of the host\'s answers, and Add takes every row of the table (2.1.3-beta.29, plan sections 5.2 and L4.1)', () => {
  const MAC_ARM = otherRow('darwin-arm64')
  const MAC_X64 = otherRow('darwin-x64')
  // The Mac files come first: a lookup by architecture alone (the Mac Intel file answers x86_64 as the
  // Linux x86-64 one does) would find a Mac file before the Linux one, and the tests below would go red.
  const all = () => [MAC_X64, MAC_ARM, X64, ARM]

  // Plan step L4.1: Add takes a Mac by its row. Before it, each of these was refused with "This preview adds
  // Linux x86-64 or arm64 machines only", even by a build that carried its file.
  for (const [os, arch, file, bytes] of [
    ['Darwin', 'arm64', MAC_ARM, OTHER_BYTES['darwin-arm64']!],
    ['Darwin', 'x86_64', MAC_X64, OTHER_BYTES['darwin-x64']!],
  ] as const) {
    it(`a machine answering ${os} on ${arch} gets ${file.path}: its bytes on standard input, its folder and hash through the launcher, and the record names it`, async () => {
      const ssh = new FakeSsh(host(arch, { probe: probeAs(os, arch) }))
      const { m, readFile } = machines(ssh, all)
      expect((await addOn(m)).ok).toBe(true)
      expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'setup'])
      // Only that row's file is read and sent, exactly its bytes, with its size.
      expect(readFile.mock.calls.map((c) => c[0])).toEqual([file.file])
      expect(ssh.calls[1].stdin.equals(bytes)).toBe(true)
      expect(ssh.calls[1].values[3]).toBe(String(bytes.length))
      // It goes into that file's own folder, and the launcher checks it against that file's hash, never another row's.
      expect(ssh.calls[2].values[3]).toBe(file.folder)
      for (const c of ssh.calls.slice(3).filter((x) => x.script !== 'setup')) expect(c.values.slice(3), c.script).toEqual([file.folder, file.sha256])
      // The record keeps the host's own two answers (never a normalised architecture) and names the row's file.
      expect(m.list()[0]).toMatchObject({ os, arch, helper: { path: file.path, sha256: file.sha256, folder: file.folder }, check: { ok: true } })
      // Its card and its tabs compare it with its own row's entry.
      expect(m.views(bundledFor(all()))[0]).toMatchObject({ checked: true })
    })
  }

  it('the question names every file this build carries, by its row\'s whole name', async () => {
    const { m } = machines(new FakeSsh(host('x86_64')), all)
    const q = await m.prepare(CONFIGS, 'cfg-arm')
    if (!q.ok) throw new Error(q.message)
    expect(q.details[0]).toBe('One file into ~/.aicc in your account there: Mac, Intel (0.0 MB) or Mac, Apple silicon (0.0 MB) or Linux x86-64 (3.0 MB) or Linux arm64 (2.8 MB), whichever the machine says it is.')
    expect(q.details[2]).toBe(`SHA-256 ${MAC_X64.sha256.slice(0, 12)} (Mac, Intel) · ${MAC_ARM.sha256.slice(0, 12)} (Mac, Apple silicon) · ${X64_SHA.slice(0, 12)} (Linux x86-64) · ${ARM_SHA.slice(0, 12)} (Linux arm64)`)
  })

  it('a build that carries no Mac file refuses a Mac with the row\'s whole name, and uploads nothing', async () => {
    const ssh = new FakeSsh(host('arm64', { probe: probeAs('Darwin', 'arm64') }))
    const { m, readFile } = machines(ssh)
    expect(await addOn(m)).toEqual({ ok: false, message: 'This build of the app carries no session helper for this kind of machine (Mac, Apple silicon), so nothing was installed on it.' })
    expect(ssh.scripts()).toEqual(['probe'])
    expect(readFile).not.toHaveBeenCalled()
    expect(m.list()).toEqual([])
  })

  // Plan section 5.1: an answer no row takes is refused with the sentence that names the rows this build carries.
  // Plan step L5.11: the 32-bit ARM Linux row is on HOLD, so armv6l, armv7l and armv8l are such answers, each
  // refused with that one sentence; no sentence names a 32-bit ARM helper, as this build carries none.
  for (const arch of ['armv6l', 'armv7l', 'armv8l']) {
    it(`a Linux machine answering ${arch} has no row while the 32-bit ARM row is on HOLD: refused, naming the rows this build carries`, async () => {
      const ssh = new FakeSsh(host(arch))
      const { m, readFile } = machines(ssh, all)
      expect(await addOn(m)).toEqual({ ok: false, message: `It is Linux on ${arch}. This build of the app adds only these machines: Mac, Intel; Mac, Apple silicon; Linux x86-64; Linux arm64.` })
      expect(ssh.scripts()).toEqual(['probe'])
      expect(readFile).not.toHaveBeenCalled()
      expect(m.list()).toEqual([])
    })
  }

  it('no sentence of the flow names a 32-bit ARM helper while that row is on HOLD', () => {
    expect(Object.keys(MACHINE_TEXT)).not.toContain('armv6')
    for (const [key, v] of Object.entries(MACHINE_TEXT)) expect(String(v), key).not.toMatch(/32-bit ARM|ARMv7/)
  })

  for (const [os, arch] of [['FreeBSD', 'amd64'], ['SunOS', 'i86pc'], ['Darwin', 'aarch64'], ['Linux', 'arm64'], ['', '']]) {
    it(`a machine answering ${JSON.stringify(os)} on ${JSON.stringify(arch)} has no row: refused, naming the rows this build carries`, async () => {
      const ssh = new FakeSsh(host(arch, { probe: probeAs(os, arch) }))
      const { m, readFile } = machines(ssh, all)
      // An empty answer is read as unknown (machines.ts hostText).
      const shown = (s: string) => s || 'unknown'
      expect(await addOn(m)).toEqual({ ok: false, message: `It is ${shown(os)} on ${shown(arch)}. This build of the app adds only these machines: Mac, Intel; Mac, Apple silicon; Linux x86-64; Linux arm64.` })
      expect(ssh.scripts()).toEqual(['probe'])
      expect(readFile).not.toHaveBeenCalled()
      expect(m.list()).toEqual([])
    })
  }

  it('a Linux x86_64 machine gets the Linux x86-64 file, never the Mac Intel one that answers x86_64 too, and the question\'s token holds both by row', async () => {
    const ssh = new FakeSsh(host('x86_64'))
    const { m, readFile } = machines(ssh, all)
    expect((await addOn(m)).ok).toBe(true)
    expect(readFile.mock.calls.map((c) => c[0])).toEqual([X64.file])
    expect(ssh.calls[1].stdin.equals(X64_BYTES)).toBe(true)
    // The setup exec takes the three values every script does, and no helper folder or hash: it does not start the helper.
    for (const c of ssh.calls.slice(3).filter((x) => x.script !== 'setup')) expect(c.values.slice(3), c.script).toEqual([X64.folder, X64_SHA])
    expect(m.list()[0]).toMatchObject({ os: 'Linux', arch: 'x86_64', helper: { path: 'linux-x64/aicc-helper', sha256: X64_SHA, folder: X64.folder } })
  })

  it('a Linux aarch64 machine gets the Linux arm64 file, never the Mac Apple silicon one', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m, readFile } = machines(ssh, all)
    expect((await addOn(m)).ok).toBe(true)
    expect(readFile.mock.calls.map((c) => c[0])).toEqual([ARM.file])
    expect(m.list()[0]).toMatchObject({ os: 'Linux', arch: 'aarch64', helper: { path: 'linux-arm64/aicc-helper', sha256: ARM_SHA } })
  })

  it('a record with neither a system nor an architecture reads Linux x86_64 and linux-x64/aicc-helper, and its card and routing hold it to the Linux x86-64 entry (the system default is load-bearing)', () => {
    const store = memoryStore()
    store.value = {
      v: 1, installId: 'f'.repeat(32),
      machines: [{ did: 'd'.repeat(32), host: 'old.lan', port: 22, user: 'dev', label: 'Old', addedAt: 1, home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null, helper: { version: '0.1.0', sha256: X64_SHA, folder: X64.folder }, check: { at: 1, ok: true } }],
    }
    const { m } = machines(new FakeSsh(host('x86_64')), all, store)
    const [rec] = m.list()
    expect(rec).toMatchObject({ os: 'Linux', arch: 'x86_64', helper: { path: 'linux-x64/aicc-helper', sha256: X64_SHA } })
    // Its card and tab read the hash of the row its own two answers name: with no system read as Linux there is none.
    expect(m.views(bundledFor(all()))[0]).toMatchObject({ checked: true, os: 'Linux', arch: 'x86-64' })
    const tab = { host: 'old.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
    expect(routeSshTab({ platform: 'win32', ssh: tab, shellOnly: false, machine: rec, bundledSha256: bundledFor(all()) })).toMatchObject({ via: 'helper', kind: 'away' })
  })

  it('a record saved with the Mac Intel file named keeps it; one with no file named reads the row of its own two answers', () => {
    const store = memoryStore()
    const rec = (did: string, os: string, path?: string) => ({ did, host: `${did.slice(0, 4)}.lan`, port: 22, user: 'dev', label: did.slice(0, 4), addedAt: 1, os, arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null, helper: { ...(path ? { path } : {}), version: '0.1.0', sha256: X64_SHA, folder: X64.folder }, check: { at: 1, ok: true } })
    store.value = { v: 1, installId: 'f'.repeat(32), machines: [rec('a'.repeat(32), 'Darwin', 'darwin-x64/aicc-helper'), rec('b'.repeat(32), 'Darwin'), rec('c'.repeat(32), 'Linux')] }
    const { m } = machines(new FakeSsh(host('x86_64')), all, store)
    expect(m.list().map((r) => [r.os, r.arch, r.helper.path])).toEqual([
      ['Darwin', 'x86_64', 'darwin-x64/aicc-helper'],
      ['Darwin', 'x86_64', 'darwin-x64/aicc-helper'],
      ['Linux', 'x86_64', 'linux-x64/aicc-helper'],
    ])
  })
})

// 2.1.3-beta.29 (plan step L4.1): manifest.ts says its build-level refusals without the word Linux, and
// from L4.1, which lets Macs in, Add says them as they are (until then they were mapped back to the Linux
// words, bundledHelpersToday, which is gone). The Machines state's why is the same answer
// (remote-machines-arch-handlers.test.ts reads both through the real wiring).
describe('a build with no usable helper, or a changed one, says so without naming a system', () => {
  for (const why of [NO_HOST_HELPER, CHANGED_HOST_HELPER]) {
    it(`Add answers manifest.ts's sentence as it is: ${why}`, async () => {
      const m = new RemoteMachines({ runner: new FakeSsh(host('x86_64')), store: memoryStore(), bundled: async (): Promise<BundledHelpers> => ({ ok: false, why }), inUse: () => 0, log: () => {} })
      expect(await m.prepare(CONFIGS, 'cfg-arm')).toEqual({ ok: false, message: why })
      expect(why).not.toContain('Linux')
    })
  }

  it('the Linux-only build sentences are gone', () => {
    expect(MACHINE_TEXT).not.toHaveProperty('noBuildHelper')
    expect(MACHINE_TEXT).not.toHaveProperty('changedBuildHelper')
  })
})

describe('the question names both files, and its token holds both hashes', () => {
  it('each file with its size and the first 12 of its SHA-256, and that the machine\'s own answer picks one; nothing reaches the machine', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m } = machines(ssh)
    const q = await m.prepare(CONFIGS, 'cfg-arm')
    expect(q).toEqual({ ok: true, token: expect.stringMatching(/^[0-9a-f]{32}$/), target: 'dev@arm.lan:22', details: consentDetails([X64, ARM]) })
    if (!q.ok) return
    // 2.1.3-beta.23: the same question as the card that asks it shows it, under Details.
    // 2.1.3-beta.29 (plan step L4.1): each file by its row's whole name, as Add takes more than Linux machines.
    expect(q.details).toEqual([
      'One file into ~/.aicc in your account there: Linux x86-64 (3.0 MB) or Linux arm64 (2.8 MB), whichever the machine says it is.',
      'No root, no service: nothing runs when no session uses it. Remove takes it away.',
      `SHA-256 ${X64_SHA.slice(0, 12)} (Linux x86-64) · ${ARM_SHA.slice(0, 12)} (Linux arm64)`,
    ])
    expect(ssh.calls).toHaveLength(0)
  })

  it('a build with one file names that one, and says only that kind of machine can be added', () => {
    expect(consentDetails([X64])).toEqual([
      'One file into ~/.aicc in your account there: Linux x86-64 (3.0 MB); this build carries no other, so only a machine of that kind can be added.',
      'No root, no service: nothing runs when no session uses it. Remove takes it away.',
      `SHA-256 ${X64_SHA.slice(0, 12)} (Linux x86-64)`,
    ])
    expect(consentDetails([otherRow('darwin-arm64')])[0]).toBe('One file into ~/.aicc in your account there: Mac, Apple silicon (0.0 MB); this build carries no other, so only a machine of that kind can be added.')
  })

  it('an arm64 file that changed after the question is refused before the machine is reached', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    let now = [X64, ARM]
    const { m, readFile } = machines(ssh, () => now)
    const q = await m.prepare(CONFIGS, 'cfg-arm')
    if (!q.ok) throw new Error(q.message)
    now = [X64, helperOf('aarch64', Buffer.alloc(2_936_013, 8))]
    expect(await m.add(q.token)).toEqual({ ok: false, message: MACHINE_TEXT.changed })
    expect(ssh.calls).toHaveLength(0)
    expect(readFile).not.toHaveBeenCalled()
  })

  it('a file the question did not name is never sent: asked with the x86-64 file only, an arm64 machine gets nothing even once this build has the arm64 file', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    let now = [X64]
    const { m, readFile } = machines(ssh, () => now)
    const q = await m.prepare(CONFIGS, 'cfg-arm')
    if (!q.ok) throw new Error(q.message)
    expect(q.details.join(' ')).not.toContain(ARM_SHA.slice(0, 12))
    expect(q.details.join(' ')).toContain(X64_SHA.slice(0, 12))
    now = [X64, ARM]
    expect(await m.add(q.token)).toEqual({ ok: false, message: MACHINE_TEXT.changed })
    expect(ssh.scripts()).toEqual(['probe'])
    expect(readFile).not.toHaveBeenCalled()
    expect(m.list()).toEqual([])
  })
})

describe('Check, the cards and the routing use the entry of the machine\'s own architecture', () => {
  const tab = { host: 'arm.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
  const route = (machine: RemoteMachineRecord, bundledSha256: (host: HostPair) => string | null) =>
    routeSshTab({ platform: 'win32', ssh: tab, shellOnly: false, machine, bundledSha256 })

  it('an aarch64 machine holding the arm64 entry\'s hash routes through the helper and its card reads this build\'s helper; holding the x86-64 entry\'s it reads another helper', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m, store } = machines(ssh)
    expect((await addOn(m)).ok).toBe(true)
    const asked: string[] = []
    const both = (host: HostPair) => { asked.push(host.arch); return bundledFor([X64, ARM])(host) }
    const [rec] = m.list()
    // Its fake host's Check read nothing from logind (unread): the one-shot hold, as before.
    expect(route(rec, both)).toEqual({ via: 'helper', machine: rec, kind: 'away' })
    expect(asked).toEqual(['aarch64'])
    expect(m.views(both)[0]).toMatchObject({ checked: true })
    // The same machine holding the x86-64 file's hash (as a wrong install would).
    const f = store.value as { machines: RemoteMachineRecord[] }
    f.machines[0].helper = { ...f.machines[0].helper, sha256: X64_SHA }
    const [held] = m.list()
    // 2.1.3-beta.32 (lane L15): the tab's start updates it (route otherHelper), with no Check pressed.
    expect(route(held, both)).toEqual({ via: 'helper', machine: held, kind: 'away', otherHelper: true })
    expect(m.views(both)[0]).toMatchObject({ checked: false, lastCheck: { ok: false, detail: REMOTE_OTHER_HELPER } })
  })

  it('an x86_64 machine is compared with the x86-64 entry only', () => {
    const rec = { did: 'a'.repeat(32), host: 'arm.lan', port: 22, user: 'dev', label: 'x', addedAt: 1, os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/bin/claude', path: '/usr/bin', lang: null, helper: { path: X64.path, version: '0.1.0', sha256: X64_SHA, folder: X64.folder }, check: { at: 1, ok: true } }
    expect(route(rec, bundledFor([X64, ARM]))).toEqual({ via: 'helper', machine: rec, kind: 'away' })
    expect(route({ ...rec, helper: { ...rec.helper, sha256: ARM_SHA } }, bundledFor([X64, ARM]))).toMatchObject({ via: 'helper', otherHelper: true })
    // A build with no helper for that architecture starts nothing (2.1.3-beta.38, the remote cutover: the usual way until then).
    expect(route(rec, bundledFor([ARM]))).toEqual({ via: 'nothing', reason: 'noHelper', why: ROUTE_WHY.noHelper, step: HELPER_ONLY_STEP.noHelper })
  })

  it('Check of an aarch64 machine holding another helper installs the arm64 file first; holding this build\'s, it uploads nothing', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m, store, readFile } = machines(ssh)
    expect((await addOn(m)).ok).toBe(true)
    const did = m.list()[0].did
    ssh.calls.length = 0
    readFile.mockClear()
    expect(await m.check(did)).toEqual({ ok: true, message: 'dev@arm.lan (dev@arm.lan:22) passed its check.' })
    expect(ssh.scripts()).toEqual(['probe', 'version', 'selftest', 'sweep', 'setup'])
    expect(readFile).not.toHaveBeenCalled()
    // After an update that changed the arm64 helper: Check installs this build's.
    const f = store.value as { machines: RemoteMachineRecord[] }
    f.machines[0].helper = { ...f.machines[0].helper, sha256: 'c'.repeat(64), folder: `0.0.9-${'c'.repeat(12)}` }
    ssh.calls.length = 0
    // Its answer says this build's helper was put there (2.1.3-beta.19 text smoke #33).
    expect(await m.check(did)).toEqual({ ok: true, message: 'dev@arm.lan (dev@arm.lan:22): this build\'s session helper is installed there, and it passed its check.' })
    expect(ssh.scripts()).toEqual(['probe', 'install', 'commit', 'version', 'selftest', 'sweep', 'setup'])
    expect(readFile.mock.calls.map((c) => c[0])).toEqual([ARM.file])
    expect(ssh.calls[1].stdin.equals(ARM_BYTES)).toBe(true)
    expect(m.list()[0].helper).toEqual({ path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: ARM_SHA, folder: ARM.folder })
  })

  it('a record saved before 2.1.3-beta.19 (no architecture, no file named) reads x86_64 and linux-x64/aicc-helper, and is compared with the x86-64 entry', () => {
    const store = memoryStore()
    store.value = {
      v: 1, installId: 'f'.repeat(32),
      machines: [{ did: 'a'.repeat(32), host: 'old.lan', port: 22, user: 'dev', label: 'Old', addedAt: 1, os: 'Linux', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null, path: '/usr/bin', lang: null, helper: { version: '0.1.0', sha256: X64_SHA, folder: X64.folder }, check: { at: 1, ok: true } }],
    }
    const { m } = machines(new FakeSsh(host('x86_64')), () => [X64, ARM], store)
    const [rec] = m.list()
    expect(rec).toMatchObject({ arch: 'x86_64', helper: { path: 'linux-x64/aicc-helper', sha256: X64_SHA } })
    expect(m.views(bundledFor([X64, ARM]))[0]).toMatchObject({ checked: true, arch: 'x86-64' })
  })
})

/**
 * The Pi's setup notes that name Add, Check and Remove (the fixed scripts they
 * run on the host and the ssh they run them with). Notes 2, 4, 5 and 9 are
 * the helper's own (helper/src, section 1.1).
 */
describe('the Pi\'s setup notes 3, 6, 7 and 8, as Add, Check and Remove run them', () => {
  const USED: ScriptName[] = ['probe', 'install', 'commit', 'discard', 'remove', 'version', 'selftest', 'list', 'sweep', 'setup']

  it('they run exactly these fixed scripts, and the arm64 Add, Check and Remove run no other', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m } = machines(ssh)
    expect((await addOn(m)).ok).toBe(true)
    const did = m.list()[0].did
    await m.check(did)
    expect((await m.remove(did)).ok).toBe(true)
    for (const s of ssh.scripts()) expect(USED, s).toContain(s)
  })

  it('note 6: no privilege; everything they make or remove is under ~/.aicc/<device id>, but the holders\' own run folder, which only an empty private one is removed from', () => {
    for (const name of USED) {
      const text = scriptText(name)
      expect(text, name).not.toMatch(/\b(sudo|doas|pkexec|su|runuser|chown|chgrp|setcap)\b/)
      // A recursive delete names only the device folder or one of its session folders.
      for (const rm of text.match(/rm -rf -- "[^"]*"/g) ?? []) expect(['rm -rf -- "${HOME:?}/.aicc/${D:?}"', 'rm -rf -- "${A:?}/sessions/${X:?}"'], `${name}: ${rm}`).toContain(rm)
      for (const mk of text.match(/mkdir "[^"]*"/g) ?? []) expect(mk, name).toMatch(/^mkdir "\$(HOME\/\.aicc|A|A\/helper|T)"$/)
      // An emptied folder goes by rmdir: a staged or replaced helper folder,
      // an earlier build's helper folder at a Check (2.1.3-beta.19), ~/.aicc,
      // the run folder, and (2.1.3-beta.20 section 3.1.8) ~/.aicc/accounts
      // once Remove's sign-outs left it empty.
      for (const rd of text.match(/rmdir -- "[^"]*"/g) ?? []) expect(rd, name).toMatch(/^rmdir -- "(\$T|\$Q|\$\{A:\?\}\/helper\/\$\{V:\?\}|\$HOME\/\.aicc|\$HOME\/\.aicc\/accounts|\/tmp\/aicc-\$u)"$/)
      // Every delete and every folder made is one of those: none is spelled another way.
      expect((text.match(/\brm -rf\b/g) ?? []).length, name).toBe((text.match(/rm -rf -- "[^"]*"/g) ?? []).length)
      expect((text.match(/\bmkdir\b/g) ?? []).length, name).toBe((text.match(/mkdir "[^"]*"/g) ?? []).length)
      expect((text.match(/\brmdir\b/g) ?? []).length, name).toBe((text.match(/rmdir -- "[^"]*"/g) ?? []).length)
    }
    // The device folder is the home's own: A is $HOME/.aicc/$D in every script.
    for (const name of USED) expect(scriptText(name), name).toContain('A=$HOME/.aicc/$D')
    // The run folder is removed only once it is the user's, 0700 (pv), and only by rmdir.
    expect(scriptText('remove')).toContain('pv "/tmp/aicc-$u" && rmdir -- "/tmp/aicc-$u" 2>/dev/null')
  })

  // 2.1.3-beta.19 section 1.2: the probe asks logind whether it ends the
  // user's processes at logout (LOGIND_READS: three show-session and
  // show-user reads, one of them labelled logind-kill). Those three are taken
  // out first, and only from the probe; every other loginctl, kill or linger
  // word in any script still fails notes 3 and 7.
  const withoutLogindReads = (name: ScriptName): string => {
    let text = scriptText(name)
    if (name === 'probe') for (const read of LOGIND_READS) text = text.split(`; ${read}`).join('')
    // 2.1.3-beta.42 (lane MACP41, stage 7): and the setup script's own reads (SETUP_READS: launchctl print, pmset -g and one
    // show-session, each only an ask), taken out of that script alone; its text is pinned in machine-setup-check.test.ts.
    if (name === 'setup') for (const read of SETUP_READS) text = text.split(`; ${read}`).join('')
    return text
  }

  it('the probe\'s logind reads only ask, and no other script names loginctl', () => {
    expect(LOGIND_READS).toHaveLength(3)
    for (const read of LOGIND_READS) {
      expect(read).toMatch(/^r (logind-kill|logind-exclude|linger) "\$\(loginctl show-(session|user) (-p [A-Za-z]+ |"\$\(id -un\)" -p Linger )--value <\/dev\/null 2>\/dev\/null\)"$/)
      expect(scriptText('probe')).toContain(`; ${read}`)
    }
    // Every script the app has, not only the ones Add, Check and Remove run:
    // hold, bridge, reads, field, files and unsession too.
    expect(SCRIPT_NAMES).toEqual(expect.arrayContaining(['hold', 'bridge', 'reads', 'field', 'files', 'unsession']))
    for (const name of SCRIPT_NAMES) expect(withoutLogindReads(name), name).not.toMatch(/loginctl|enable-linger|terminate-(session|user)/)
  })

  it('note 3: nothing relies on lingering: no systemd unit, no user runtime folder, no scheduler', () => {
    for (const name of USED) expect(withoutLogindReads(name), name).not.toMatch(/systemctl|systemd-run|loginctl|XDG_RUNTIME_DIR|\/run\/user|crontab|\bnohup\b|\bat\b -|\bdisown\b/)
  })

  it('note 7: no tmux and no other process is touched: nothing is ended, listed or adopted by name', () => {
    for (const name of USED) expect(withoutLogindReads(name), name).not.toMatch(/\b(tmux|screen|kill|pkill|killall|pgrep|pidof|ps|fuser)\b/)
  })

  it('note 8: no listener and no forwarding: every exec is one ssh with every forwarding cleared, and no script opens a port', async () => {
    const ssh = new FakeSsh(host('aarch64'))
    const { m } = machines(ssh)
    expect((await addOn(m)).ok).toBe(true)
    await m.check(m.list()[0].did)
    expect(ssh.calls.length).toBeGreaterThan(5)
    for (const c of ssh.calls) {
      expect(c.args, c.script).toContain('ClearAllForwardings=yes')
      expect(c.args, c.script).toContain('-T')
      for (const flag of ['-L', '-R', '-D', '-W', '-w', '-M', '-f', '-N']) expect(c.args, `${c.script} ${flag}`).not.toContain(flag)
    }
    for (const name of USED) expect(scriptText(name), name).not.toMatch(/\b(nc|ncat|socat|netcat|listen|bind)\b|\/dev\/tcp/)
  })
})

describe('a refused Add says which system it has no build for, in known words only (2.1.3-beta.45)', () => {
  for (const [arch, processor] of [['armv7l', '32-bit ARM'], ['i686', '32-bit x86'], ['x86_64/../linux-arm64', 'other'], ['render@box:/home', 'other']]) {
    it(`${JSON.stringify(arch)} reads ${processor}`, async () => {
      const r = await addFull(machines(new FakeSsh(host(arch))).m)
      expect(r.failure).toEqual({ unsupported: { system: 'Linux', processor } })
    })
  }
})
