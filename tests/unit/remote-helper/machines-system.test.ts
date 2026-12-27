/**
 * What an Add or a Check reads of a machine's system, and when it last
 * answered (2.1.3-beta.23): the probe reads os-release,
 * the device tree's model and Raspberry Pi OS's own file (as the user, never
 * with sudo, writing nothing), the record keeps them with the time the probe
 * answered, and the card's view gives the mark, the system by name and
 * version, the architecture, the board and that time. A Check that cannot
 * reach the machine says so (reachable false) and keeps what the record had,
 * so the card still shows it; a sign-in it refused is not that. A record of
 * an earlier build (none of these fields) reads as a plain Linux machine, last
 * seen at its last passed check, and its next Check fills them.
 *
 * PURE: the real RemoteMachines over a fake ssh (fake-ssh.ts) and a store in memory.
 */
import { describe, it, expect } from 'vitest'
import { RemoteMachines, type MachineStore } from '../../../src/main/remote-helper/machines'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { SYSTEM_READS, scriptText } from '../../../src/main/remote-helper/scripts'
import { FakeSsh, result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { OS_RELEASE } from './os-release-fixtures'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const ARM: BundledHostHelper = { id: 'linux-arm64', path: 'linux-arm64/aicc-helper', file: '/x/linux-arm64/aicc-helper', version: '0.1.0', sha256: 'b'.repeat(64), size: 4096, folder: `0.1.0-${'b'.repeat(12)}` }
const MAC: BundledHostHelper = { id: 'darwin-arm64', path: 'darwin-arm64/aicc-helper', file: '/x/darwin-arm64/aicc-helper', version: '0.1.0', sha256: 'c'.repeat(64), size: 4096, folder: `0.1.0-${'c'.repeat(12)}` }
const CONFIGS = [{ id: 'cfg-key', label: 'Build box', sessionType: 'ssh', sshConfig: { host: 'build.lan', port: 22, username: 'dev' } }]
const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')

type Probe = (n: string) => FakeAnswer
const probeOf = (system: Record<string, string>, arch = 'x86_64'): Probe => (n) => ({
  stdout: result(n, { os: 'Linux', arch, ...system, home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }),
})

function host(probe: Probe, sha = SHA) {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return probe(n)
        case 'install': return { stdout: result(n, { hash: sha }) }
        case 'commit': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${sha}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${sha}\nAICC-RESULT ${n} {"ok":true,"helper":"0.1.0","checks":[{"name":"frames","ok":true}]}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${sha}\n${result(n, {})}` }
        default: return { code: 1 }
      }
    },
  }
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

function machinesOn(ssh: FakeSsh, store: MachineStore, clock: { t: number }, helpers = [HELPER]) {
  return new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, log: () => {}, now: () => clock.t })
}

async function added(probe: Probe, opts: { helpers?: BundledHostHelper[]; sha?: string } = {}) {
  const ssh = new FakeSsh(host(probe, opts.sha))
  const store = memoryStore()
  const clock = { t: 1_750_000_000_000 }
  const m = machinesOn(ssh, store, clock, opts.helpers)
  const q = await m.prepare(CONFIGS, 'cfg-key')
  if (!q.ok) throw new Error(q.message)
  const r = await m.add(q.token)
  expect(r.ok, r.message).toBe(true)
  return { m, ssh, store, clock, view: () => m.views((h) => (h.arch === 'aarch64' ? ARM.sha256 : SHA))[0] }
}

const ROCKY = { 'os-release': hex(OS_RELEASE.rocky), board: '' }
const PI = { 'os-release': hex(OS_RELEASE.debian), board: hex('Raspberry Pi 5 Model B Rev 1.0\0'), 'rpi-os': 'yes' }

describe('the probe reads what the machine is, and nothing more', () => {
  it('os-release (from /etc, else /usr/lib), the device tree\'s model and Raspberry Pi OS\'s own file, each bounded, as hex', () => {
    const t = scriptText('probe')
    for (const read of SYSTEM_READS) expect(t).toContain(`; ${read}`)
    expect(SYSTEM_READS).toEqual([
      'hx() { od -A n -v -t x1 | tr -d "[:space:]"; }',
      'f=/etc/os-release; [ -f "$f" ] || f=/usr/lib/os-release',
      'r os-release "$(head -c 4096 "$f" 2>/dev/null | hx)"',
      'r board "$(head -c 128 /proc/device-tree/model 2>/dev/null | hx)"',
      '[ -f /etc/rpi-issue ] && r rpi-os yes',
      // 2.1.3-beta.29 (plan section 5.4): a Mac's version, on a Mac only, bounded and as hex too.
      '[ "$(uname -s)" = Darwin ] && r macos-version "$(sw_vers -productVersion 2>/dev/null | head -c 64 | hx)"',
    ])
  })

  it('reads as the user only: no sudo, no write, nothing it read used again there', () => {
    const reads = SYSTEM_READS.join('; ')
    expect(reads).not.toMatch(/\bsudo\b|\bsu\b|\bdoas\b|>\s*\/(?!dev\/null)|\brm\b|\bmkdir\b|\bchmod\b|\beval\b|\bsource\b|\. \//)
    // The files are read by head and printed as hex; neither is sourced (os-release is shell syntax).
    expect(reads).not.toMatch(/\.\s+"?\$f/)
    expect(scriptText('probe')).not.toMatch(/\bsudo\b/)
  })
})

describe('an Add keeps the machine\'s system and when it answered', () => {
  it('a Rocky Linux 9.5 server: its mark, its name and version, x86-64, seen at the Add', async () => {
    const { m, clock, view } = await added(probeOf(ROCKY))
    expect(m.list()[0].release).toEqual({ id: 'rocky', version: '9.5', name: 'Rocky Linux', pretty: 'Rocky Linux 9.5 (Blue Onyx)', rpi: false, board: '' })
    expect(m.list()[0].seenAt).toBe(clock.t)
    expect(view()).toMatchObject({ kind: 'rocky', os: 'Rocky Linux 9.5', arch: 'x86-64', lastSeen: clock.t, reachable: true })
    // The address the card shows and filters by: user@host:port.
    // 2.1.3-beta.32: never its config's name; its probe here prints none of its own.
    expect(view()).toMatchObject({ label: 'dev@build.lan', target: 'dev@build.lan:22', name: 'dev@build.lan (dev@build.lan:22)' })
    expect(view()).not.toHaveProperty('system')
    expect(view().board).toBeUndefined()
  })

  // 2.1.3-beta.29 (plan steps L4.1 and L4.2): a Mac has no os-release; its card says macOS with sw_vers's version.
  it('a Mac on Apple silicon: the Mac\'s mark, macOS 15.1 from sw_vers, arm64; an answer that is not a version leaves macOS alone', async () => {
    const macProbe = (version: string): Probe => (n) => ({
      stdout: result(n, { os: 'Darwin', arch: 'arm64', 'os-release': '', board: '', 'macos-version': hex(version), home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin', claude: '/opt/homebrew/bin/claude' }),
    })
    const { m } = await added(macProbe('15.1\n'), { helpers: [HELPER, MAC], sha: MAC.sha256 })
    expect(m.list()[0].release).toEqual({ id: '', version: '15.1', name: '', pretty: '', rpi: false, board: '' })
    expect(m.views(() => MAC.sha256)[0]).toMatchObject({ kind: 'macos', os: 'macOS 15.1', arch: 'arm64', checked: true })
    const { m: other } = await added(macProbe('15.1; reboot\n'), { helpers: [HELPER, MAC], sha: MAC.sha256 })
    expect(other.views(() => MAC.sha256)[0]).toMatchObject({ kind: 'macos', os: 'macOS', arch: 'arm64' })
  })

  // Plan step L5.11: the 32-bit ARM Linux row is on HOLD, so no such machine is added and no card of this build
  // reads 32-bit ARM (machine-kinds.ts still names armv7l and armv8l so, for the row's return).
  it('a 32-bit ARM Linux machine (armv7l or armv8l) is refused while that row is on HOLD, naming the rows this build carries, and nothing is kept', async () => {
    for (const arch of ['armv7l', 'armv8l']) {
      const m = machinesOn(new FakeSsh(host(probeOf(ROCKY, arch))), memoryStore(), { t: 1_750_000_000_000 }, [HELPER, ARM])
      const q = await m.prepare(CONFIGS, 'cfg-key')
      if (!q.ok) throw new Error(q.message)
      expect(await m.add(q.token), arch).toEqual({ ok: false, message: `It is Linux on ${arch}. This build of the app adds only these machines: Linux x86-64; Linux arm64.`, failure: { unsupported: { system: 'Linux', processor: '32-bit ARM' } } })
      expect(m.list(), arch).toEqual([])
    }
  })

  it('a Raspberry Pi 5 on Raspberry Pi OS: the Pi\'s mark, Raspberry Pi OS 12, arm64, and the board beside the address', async () => {
    const { view } = await added(probeOf(PI, 'aarch64'), { helpers: [HELPER, ARM], sha: ARM.sha256 })
    expect(view()).toMatchObject({ kind: 'pi', os: 'Raspberry Pi OS 12', arch: 'arm64', board: 'Raspberry Pi 5', reachable: true })
  })

  it('each realistic system gets its own mark and name', async () => {
    for (const [file, kind, os] of [
      [OS_RELEASE.ubuntu, 'ubuntu', 'Ubuntu 22.04'],
      [OS_RELEASE.debian, 'debian', 'Debian 12'],
      [OS_RELEASE.fedora, 'fedora', 'Fedora 41'],
      [OS_RELEASE.arch, 'linux', 'Arch Linux'],
    ] as const) {
      const { view } = await added(probeOf({ 'os-release': hex(file) }))
      expect(view(), os).toMatchObject({ kind, os })
    }
  })

  it('what the machine says is untrusted: a value with a control character or past its bound is not shown', async () => {
    const bad = hex('NAME="Ubuntu\u001b]0;owned\u0007"\nID="ubuntu;reboot"\nVERSION_ID="22.04"\n')
    const { m, view } = await added(probeOf({ 'os-release': bad, board: hex(`${'X'.repeat(100)}\0`) }))
    expect(m.list()[0].release).toEqual({ id: '', version: '22.04', name: '', pretty: '', rpi: false, board: '' })
    expect(view()).toMatchObject({ kind: 'linux', os: 'Linux' })
    // Not hex at all: nothing read.
    const { view: v2 } = await added(probeOf({ 'os-release': 'ID=ubuntu', board: 'not hex' }))
    expect(v2()).toMatchObject({ kind: 'linux', os: 'Linux' })
  })

  // 2.1.3-beta.29 (plan step L4.1): a Mac has a row now, so a build without its file is what refuses it here.
  it('an Add the machine refuses answers with its sentence only, and keeps nothing', async () => {
    const ssh = new FakeSsh(host((n) => ({ stdout: result(n, { os: 'Darwin', arch: 'arm64', 'os-release': '' }) })))
    const store = memoryStore()
    const m = machinesOn(ssh, store, { t: 5 })
    const q = await m.prepare(CONFIGS, 'cfg-key')
    if (!q.ok) throw new Error(q.message)
    const r = await m.add(q.token)
    expect(r).toEqual({ ok: false, message: 'This build of the app carries no session helper for this kind of machine (Mac, Apple silicon), so nothing was installed on it.' })
    expect(m.list()).toEqual([])
  })
})

describe('a Check', () => {
  it('that answers updates when it was seen, and what it read', async () => {
    const { m, ssh, clock, view } = await added(probeOf(ROCKY))
    const first = clock.t
    clock.t += 60 * 60_000
    ssh.host = host(probeOf({ 'os-release': hex(OS_RELEASE.rocky.replace(/9\.5/g, '9.6')) }))
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(view()).toMatchObject({ os: 'Rocky Linux 9.6', lastSeen: first + 60 * 60_000, reachable: true })
  })

  it('that cannot reach the machine: Not reachable, and the card keeps its system and when it was last seen', async () => {
    const { m, ssh, clock, view } = await added(probeOf(PI, 'aarch64'), { helpers: [HELPER, ARM], sha: ARM.sha256 })
    const seen = clock.t
    clock.t += 3 * 24 * 60 * 60_000
    ssh.host = host(() => ({ code: 255, stderr: 'ssh: connect to host build.lan port 22: Connection timed out' }))
    const r = await m.check(m.list()[0].did)
    expect(r.ok).toBe(false)
    expect(m.list()[0].check).toMatchObject({ ok: false, unreachable: true })
    expect(view()).toMatchObject({ kind: 'pi', os: 'Raspberry Pi OS 12', board: 'Raspberry Pi 5', lastSeen: seen, reachable: false, checked: false })
    // It answers again: reachable, seen now, and nothing of the miss is left.
    clock.t += 1000
    ssh.host = host(probeOf(PI, 'aarch64'), ARM.sha256)
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(m.list()[0].check.unreachable).toBeUndefined()
    expect(view()).toMatchObject({ reachable: true, lastSeen: clock.t })
  })

  it('each way ssh reaches nothing reads Not reachable', async () => {
    for (const r of [
      { code: 255, stderr: 'ssh: connect to host build.lan port 22: No route to host' },
      { code: 255, stderr: 'ssh: connect to host build.lan port 22: Connection refused' },
      { code: 255, stderr: 'ssh: Could not resolve hostname build.lan: No such host is known.' },
    ]) {
      const { m, ssh, view } = await added(probeOf(ROCKY))
      ssh.host = host(() => r)
      await m.check(m.list()[0].did)
      expect(view().reachable, r.stderr).toBe(false)
    }
  })

  it('that the machine answered but did not let in (its key, its host key) is not Not reachable, and was not seen', async () => {
    for (const stderr of ['dev@build.lan: Permission denied (publickey).', '@@@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @@@']) {
      const { m, ssh, clock, view } = await added(probeOf(ROCKY))
      const seen = clock.t
      clock.t += 5000
      ssh.host = host(() => ({ code: 255, stderr }))
      await m.check(m.list()[0].did)
      expect(view(), stderr).toMatchObject({ reachable: true, checked: false, lastSeen: seen })
    }
  })

  it('whose probe answered but was refused there is seen, and keeps the system it read before', async () => {
    const { m, ssh, clock, view } = await added(probeOf(ROCKY))
    clock.t += 7000
    ssh.host = host((n) => ({ stdout: result(n, {}, 'refused home-open-to-others') }))
    await m.check(m.list()[0].did)
    expect(view()).toMatchObject({ reachable: true, checked: false, lastSeen: clock.t, os: 'Rocky Linux 9.5', kind: 'rocky' })
  })
})

describe('a record of an earlier build', () => {
  async function oldRecord(edit: (r: Record<string, unknown>) => void) {
    const { m, store, clock } = await added(probeOf(ROCKY))
    const file = store.value as { machines: Array<Record<string, unknown>> }
    delete file.machines[0].release
    delete file.machines[0].seenAt
    edit(file.machines[0])
    return { m, clock, view: () => m.views(() => SHA)[0] }
  }

  it('reads as a plain Linux machine, last seen at its last passed check', async () => {
    const { m, view } = await oldRecord((r) => { r.check = { at: 1_700_000_000_000, ok: true } })
    expect(m.list()).toHaveLength(1)
    expect(view()).toMatchObject({ kind: 'linux', os: 'Linux', arch: 'x86-64', lastSeen: 1_700_000_000_000, reachable: true, checked: true })
  })

  it('whose last check failed reads as seen at its Add; with no Add time, never', async () => {
    const { view } = await oldRecord((r) => { r.check = { at: 1_700_000_000_000, ok: false, detail: 'x' }; r.addedAt = 1_600_000_000_000 })
    expect(view().lastSeen).toBe(1_600_000_000_000)
    const { view: v2 } = await oldRecord((r) => { r.check = { at: 1_700_000_000_000, ok: false, detail: 'x' }; r.addedAt = 0 })
    expect(v2().lastSeen).toBeUndefined()
  })

  it('a release or a time that is off is dropped, and the machine still reads', async () => {
    const { m, view } = await oldRecord((r) => { r.release = { id: 'rocky', version: '9.5', name: 'Rocky\u0007', pretty: '', rpi: false, board: '' }; r.seenAt = 'yesterday'; r.check = { at: 9, ok: true, unreachable: 'yes' } })
    expect(m.list()).toHaveLength(1)
    expect(m.list()[0].release).toBeUndefined()
    expect(view()).toMatchObject({ kind: 'linux', lastSeen: 9, reachable: true })
  })

  it('gets its system at its next Check', async () => {
    const { m, clock, view } = await oldRecord(() => {})
    clock.t += 1
    expect((await m.check(m.list()[0].did)).ok).toBe(true)
    expect(view()).toMatchObject({ kind: 'rocky', os: 'Rocky Linux 9.5', lastSeen: clock.t })
  })
})
