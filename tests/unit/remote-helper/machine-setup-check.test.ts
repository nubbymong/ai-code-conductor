/**
 * 2.1.3-beta.42 (lane MACP41, stage 7): what a Check keeps of what the machine
 * needs (src/shared/machine-setup.ts), through the real RemoteMachines over a
 * fake ssh. PURE: nothing reaches a machine.
 *
 * - The `setup` script is one more exec of a Check whose self-test passed, on a
 *   Mac, a Linux machine and (machines-windows-provision.test.ts) a Windows
 *   PC. It is its own exec for two reasons, written where they hold: the
 *   Windows probe has 19 characters of room left in its command, and a Mac has
 *   no `timeout` to bound a read made inside the probe.
 * - Each answer is kept as fine, missing or not read. A read that fails, runs
 *   out of time, answers a refusal or prints what is not one of the answers is
 *   NOT READ: never missing, and never a failed Check.
 * - A record from before this build has none: it reads as not read.
 * - Nothing is on screen: the view of a machine holds no word of it.
 * - What is logged is the three states, in one line, and nothing the machine
 *   printed (no user name, path, uid, host or raw text).
 * - The exec is bounded by REMOTE_SETUP_TIMEOUT_MS, so a read that hangs ends
 *   the Check's extra step, not the Check.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { BundledHostHelper } from '../../../src/main/remote-helper/manifest'
import { REMOTE_SETUP_TIMEOUT_MS, setupFromAnswer } from '../../../src/main/remote-helper/setup-reads'
import { scriptText } from '../../../src/main/remote-helper/scripts'
import { setupStateOf } from '../../../src/shared/machine-setup'
import { FakeSsh, result, type ExecCall, type FakeAnswer, type FakeHost } from './fake-ssh'

const SHA = 'a'.repeat(64)
const HELPER: BundledHostHelper = { id: 'linux-x64', path: 'linux-x64/aicc-helper', file: '/x/linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, size: 4096, folder: `0.1.0-${SHA.slice(0, 12)}` }
const MAC_HELPER: BundledHostHelper = { ...HELPER, id: 'darwin-arm64', path: 'darwin-arm64/aicc-helper', file: '/x/darwin-arm64/aicc-helper' }
const CONFIGS = [{ id: 'cfg-key', label: 'Ubuntu', sessionType: 'ssh', sshConfig: { host: 'ubuntu.lan', port: 22, username: 'dev' } }]
const hex = (s: string): string => Buffer.from(s, 'utf8').toString('hex')

const LINUX = { os: 'Linux', arch: 'x86_64', home: '/home/dev', user: 'dev', shell: '/bin/bash', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/usr/bin/claude' }
const MAC = { os: 'Darwin', arch: 'arm64', home: '/Users/dev', user: 'dev', shell: '/bin/zsh', path: '/usr/bin:/bin', lang: 'C.UTF-8', claude: '/opt/homebrew/bin/claude' }

/** A machine's answers; `setup` is what its `setup` script prints (undefined: that exec fails with exit 1, as an older fake did). */
function host(probe: Record<string, string>, setup: ((c: ExecCall) => FakeAnswer) | undefined, extra: Partial<FakeHost> = {}, selftestOk = true): FakeHost {
  return {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      switch (c.script) {
        case 'probe': return { stdout: result(n, { ...probe, 'logind-kill': '', 'logind-exclude': '', linger: '' }) }
        case 'install': return { stdout: result(n, { hash: SHA }) }
        case 'commit': case 'remove': return { stdout: result(n, {}) }
        case 'version': return { stdout: `AICC-HASH ${n} ok ${SHA}\naicc-helper 0.1.0\n` }
        case 'selftest': return { stdout: `AICC-HASH ${n} ok ${SHA}\nAICC-RESULT ${n} {"ok":${selftestOk},"helper":"0.1.0","checks":[{"name":"frames","ok":${selftestOk}}]}\n` }
        case 'sweep': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${result(n, {})}` }
        case 'setup': return setup ? setup(c) : { code: 1 }
        default: return { code: 1 }
      }
    },
    ...extra,
  }
}

function memoryStore(): MachineStore & { value: unknown } {
  const s = { value: null as unknown, read: () => s.value, write: (v: unknown) => { s.value = JSON.parse(JSON.stringify(v)) } }
  return s as MachineStore & { value: unknown }
}

let logs: string[] = []
/**
 * The ids the app draws in this file are not random: each starts with the worst case for the log tests below ("600", the sleep time of
 * one of them), so a test that looks for a number in a line that holds the machine's id fails every run if it is careless, and not
 * only on the rare run whose random id happened to hold the digits (review of stage 7, fix round 2).
 */
let idCount = 0
const nextId = (): string => `600f312d${(++idCount).toString(16).padStart(24, '0')}`
function machines(ssh: FakeSsh, store: MachineStore = memoryStore()): RemoteMachines {
  return new RemoteMachines({ runner: ssh, store, bundled: async () => ({ ok: true, helpers: [HELPER, MAC_HELPER] }), readFile: async () => Buffer.alloc(4096, 7), inUse: () => 0, random: nextId, log: (l) => { logs.push(l) } })
}

async function added(probe: Record<string, string>, setup: ((c: ExecCall) => FakeAnswer) | undefined, store = memoryStore(), extra: Partial<FakeHost> = {}) {
  logs = []
  const ssh = new FakeSsh(host(probe, setup, extra))
  const m = machines(ssh, store)
  const q = await m.prepare(CONFIGS, 'cfg-key')
  if (!q.ok) throw new Error(q.message)
  const r = await m.add(q.token)
  expect(r.ok, r.message).toBe(true)
  return { m, ssh, store, record: m.list()[0] as RemoteMachineRecord }
}

const says = (lines: Record<string, string>) => (c: ExecCall): FakeAnswer => ({ stdout: result(c.values[0], lines) })

/** What a Linux machine's setup script prints: logind's two properties, the two sleep targets' words and the sessions' types (a server: one tty session). */
const LINUX_SAYS = (action: string, extra: Partial<Record<'masked' | 'sessions', string>> = {}): Record<string, string> => ({
  'setup-idle': hex(`IdleAction=${action}\nIdleActionUSec=30min\n`),
  'setup-masked': hex(extra.masked ?? 'static\nstatic\n'),
  'setup-sessions': hex(extra.sessions ?? 'ok\nType=tty\n'),
})

afterEach(() => { vi.useRealTimers() })

describe('a Mac\'s Check keeps its desktop sign-in and its sleep', () => {
  it('a desktop signed in (exit 0) and a Mac that never sleeps (sleep 0): fine and fine', async () => {
    const { record } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                0') }))
    expect(record.setup).toEqual({ desktop: 'fine', sleep: 'fine' })
  })

  it('no desktop sign-in (exit 125) and a Mac that sleeps after 1 minute: missing and missing', async () => {
    const { record } = await added(MAC, says({ 'setup-desktop': '125', 'setup-pmset': hex(' sleep                1 (sleep prevented by powerd)') }))
    expect(record.setup).toEqual({ desktop: 'missing', sleep: 'missing', sleepSeconds: 60 })
  })

  // Review of stage 7, finding 3: the number of the sleep is kept beside its state, for the page's "Sleeps after 10 min".
  it('a Mac that sleeps after 10 minutes keeps 600 seconds beside missing; one that never sleeps keeps no number', async () => {
    const a = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                10') }))
    expect(a.record.setup).toEqual({ desktop: 'fine', sleep: 'missing', sleepSeconds: 600 })
    const b = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                0') }))
    expect(b.record.setup).toEqual({ desktop: 'fine', sleep: 'fine' })
    expect(b.record.setup).not.toHaveProperty('sleepSeconds')
  })

  it('the number is in the record\'s file, and a saved one is read again as it was', async () => {
    const { store } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                10') }))
    expect(machines(new FakeSsh(host(MAC, undefined)), store).list()[0].setup).toEqual({ desktop: 'fine', sleep: 'missing', sleepSeconds: 600 })
  })

  it('the number is never in the log line; the view carries it beside the missing sleep, for the page\'s "Sleeps after 10 min"', async () => {
    const { record, m } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                10') }))
    // The machine's own 8-character id is in every line and may hold any digits (here it starts 600): it is taken out first, and the number is
    // looked for as plain digits (a leak such as '600s' is no word of its own).
    const text = logs.join('\n').replace(/\b[0-9a-f]{8}\b/g, '<id>')
    expect(text).toContain('<id>')
    expect(text).not.toMatch(/600|sleepSeconds/)
    expect(m.views(() => SHA)[0].setup).toEqual({ system: 'mac', desktop: 'fine', sleep: 'missing', sleepSeconds: 600 })
    expect(record.setup?.sleepSeconds).toBe(600)
  })

  it('each reading is its own: a desktop that did not read does not hide a sleep that did', async () => {
    const { record } = await added(MAC, says({ 'setup-desktop': '127', 'setup-pmset': hex(' sleep                0') }))
    expect(record.setup).toEqual({ desktop: 'not-read', sleep: 'fine' })
  })

  it('the setup exec takes its three values and nothing else, after the self-test, and it is the last exec of the Check', async () => {
    const { ssh } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }))
    const calls = ssh.calls.filter((c) => c.script === 'setup')
    expect(calls).toHaveLength(1)
    expect(calls[0].values).toHaveLength(3)
    expect(ssh.scripts().slice(-1)).toEqual(['setup'])
    expect(ssh.scripts().indexOf('setup')).toBeGreaterThan(ssh.scripts().indexOf('selftest'))
  })
})

// 2.1.3-beta.44: from macOS 15.4 the Mac asks, on its own screen, before a program may use its pasteboard.
describe('a Mac\'s view says what it may ask before a paste, by the version the Check read and what a paste there showed', () => {
  const on = (version: string | undefined) => ({ ...MAC, ...(version === undefined ? {} : { 'macos-version': hex(version + '\n') }) })
  const reads = says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep                0') })
  const said = (m: RemoteMachines) => { const v = m.views(() => SHA)[0]; return v.lastPicture ?? (v.setup?.asksFirst ? 'may-ask' : undefined) }

  it.each([['14.7.2', undefined], ['15.3', undefined], ['15.4', 'may-ask'], ['15.4.1', 'may-ask'], ['26.0', 'may-ask'], [undefined, undefined], ['a beta', undefined]] as const)('macOS %s: %s', async (version, want) => {
    const { m } = await added(on(version), reads)
    expect(said(m)).toBe(want)
  })

  it('a picture that reached its pasteboard ends the line, a refusal changes it, and both are read again after a restart of the app', async () => {
    const { m, record, store } = await added(on('15.4'), reads)
    const again = () => machines(new FakeSsh(host(on('15.4'), reads)), store)
    m.notePicture(record.did, 'refused')
    expect(said(m)).toBe('refused')
    await vi.waitFor(() => expect(said(again())).toBe('refused'))
    m.notePicture(record.did, 'put')
    expect(said(m)).toBe('put')
    await vi.waitFor(() => expect(again().list()[0].lastPicture).toBe('put'))
  })

  it('a refusal is said on any version it was read on', async () => {
    const { m, record } = await added(on('14.7'), reads)
    m.notePicture(record.did, 'refused')
    expect(said(m)).toBe('refused')
  })

  it('a Check forgets a refusal, which it cannot read, and keeps a picture that went through', async () => {
    const { m, record } = await added(on('15.4'), reads)
    m.notePicture(record.did, 'refused')
    expect((await m.check(record.did)).ok).toBe(true)
    expect(said(m)).toBe('may-ask')
    m.notePicture(record.did, 'put')
    expect((await m.check(record.did)).ok).toBe(true)
    expect(said(m)).toBe('put')
    expect(m.list()[0].lastPicture).toBe('put')
  })

  it('a Linux machine is never said to ask first, whatever its release', async () => {
    const { m } = await added({ ...LINUX, 'macos-version': hex('15.4\n') }, says(LINUX_SAYS('ignore')))
    expect(m.views(() => SHA)[0].setup).not.toHaveProperty('asksFirst')
  })
})

describe('a Linux machine\'s Check keeps its idle action as its sleep', () => {
  it('ignore: fine; suspend: missing; and it keeps no desktop and no ssh start', async () => {
    const a = await added(LINUX, says(LINUX_SAYS('ignore')))
    expect(a.record.setup).toEqual({ sleep: 'fine' })
    const b = await added(LINUX, says(LINUX_SAYS('suspend')))
    expect(b.record.setup).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })

  it('a Linux machine\'s answer that names a desktop or an ssh start is not kept (a Linux laptop\'s lid is not a reading)', async () => {
    const { record } = await added(LINUX, says({ ...LINUX_SAYS('ignore'), 'setup-desktop': '0', 'setup-start': hex('2'), 'setup-lid': hex('suspend') }))
    expect(record.setup).toEqual({ sleep: 'fine' })
  })
})

// Review of stage 7 recheck, NIT 6: a machine with no systemctl (elogind) has sleep targets that cannot be masked; a systemctl that is there and
// gave no answer is a failed read, and a failed read is never missing.
describe('a Linux machine\'s systemctl: not there is not an answer that failed', () => {
  it('suspend with no systemctl on the machine (exit 127, nothing printed): missing, as before', async () => {
    const { record } = await added(LINUX, says({ ...LINUX_SAYS('suspend', { masked: '' }), 'setup-maskexit': '127' }))
    expect(record.setup).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })

  it('suspend with a systemctl that gave no answer (out of time, an error, cut, or no line of its exit at all): not read, never missing', async () => {
    for (const lines of [
      { ...LINUX_SAYS('suspend', { masked: '' }), 'setup-maskexit': '124' },
      { ...LINUX_SAYS('suspend', { masked: '' }), 'setup-maskexit': '1' },
      { ...LINUX_SAYS('suspend', { masked: hex('static\n') }), 'setup-maskexit': '0' },
      LINUX_SAYS('suspend', { masked: '' }),
    ]) {
      const { record } = await added(LINUX, says(lines))
      expect(record.setup, JSON.stringify(lines)).toEqual({ sleep: 'not-read' })
    }
  })

  it('the two targets masked and a suspend: fine, with the systemctl\'s own exit of 1', async () => {
    const { record } = await added(LINUX, says({ ...LINUX_SAYS('suspend', { masked: 'masked\nmasked\n' }), 'setup-maskexit': '1' }))
    expect(record.setup).toEqual({ sleep: 'fine' })
  })
})

// Review of stage 7 recheck, MINOR 2: a WSL distribution added through its own ssh server, and a container with its own systemd, do not govern
// the sleep of the machine they run on: logind's answer there says nothing of it.
describe('a Linux machine that does not govern its own sleep reads sleep as not read', () => {
  const WSL = { ...LINUX, kernel: hex('5.15.167.4-microsoft-standard-WSL2'), 'ssh-connection': 'yes' }

  it('a WSL distribution through its own ssh server, with logind ignoring idleness (what read fine), is not read; its record says it is one', async () => {
    const { record } = await added(WSL, says(LINUX_SAYS('ignore')))
    expect(record.wslOwnServer).toBe(true)
    expect(record.setup).toEqual({ sleep: 'not-read' })
  })

  it('a WSL distribution set to suspend (what read missing), with the targets open or masked, is not read either', async () => {
    expect((await added(WSL, says(LINUX_SAYS('suspend')))).record.setup).toEqual({ sleep: 'not-read' })
    expect((await added(WSL, says(LINUX_SAYS('suspend', { masked: 'masked\nmasked\n' })))).record.setup).toEqual({ sleep: 'not-read' })
  })

  it('a machine that is not WSL reads as before (ignore: fine; suspend: missing), the same answers', async () => {
    expect((await added(LINUX, says(LINUX_SAYS('ignore')))).record.setup).toEqual({ sleep: 'fine' })
    expect((await added(LINUX, says(LINUX_SAYS('suspend')))).record.setup).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })

  it('a container (the detect read exits 0) is not read; any other exit, or no line of it, changes nothing', async () => {
    expect((await added(LINUX, says({ ...LINUX_SAYS('ignore'), 'setup-container': '0' }))).record.setup).toEqual({ sleep: 'not-read' })
    expect((await added(LINUX, says({ ...LINUX_SAYS('suspend'), 'setup-container': '0' }))).record.setup).toEqual({ sleep: 'not-read' })
    for (const exit of ['1', '127', '124']) expect((await added(LINUX, says({ ...LINUX_SAYS('ignore'), 'setup-container': exit }))).record.setup, exit).toEqual({ sleep: 'fine' })
    expect((await added(LINUX, says(LINUX_SAYS('ignore')))).record.setup).toEqual({ sleep: 'fine' })
  })

  it('setupFromAnswer takes the probe\'s own word for WSL, and only for a Linux machine\'s sleep', () => {
    const values = new Map(Object.entries(LINUX_SAYS('ignore')))
    expect(setupFromAnswer('Linux', values)).toEqual({ sleep: 'fine' })
    expect(setupFromAnswer('Linux', values, { wsl: true })).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Darwin', new Map([['setup-desktop', '0'], ['setup-pmset', hex(' sleep 0')]]), { wsl: true })).toEqual({ desktop: 'fine', sleep: 'fine' })
  })
})

describe('a read that fails is not read, and the Check still passes', () => {
  const cases: Array<[string, (c: ExecCall) => FakeAnswer]> = [
    ['the exec fails (exit 1, nothing printed)', () => ({ code: 1 })],
    ['the exec is refused (an end line that is not ok)', (c) => ({ stdout: `AICC-RESULT ${c.values[0]} end refused bad-home\n` })],
    ['the exec ends with no end line (it was cut)', (c) => ({ stdout: `AICC-RESULT ${c.values[0]} setup-desktop 125\n` })],
    ['its values are not the form the host prints', says({ 'setup-desktop': 'Could not print domain', 'setup-pmset': 'not hex at all' })],
    ['its values are empty (each tool printed nothing)', says({ 'setup-desktop': '', 'setup-pmset': '' })],
    ['it answers under another nonce', () => ({ stdout: result('f'.repeat(32), { 'setup-desktop': '125', 'setup-pmset': hex(' sleep 9') }) })],
  ]
  for (const [name, answer] of cases) {
    it(`${name}: every reading is not read, never missing`, async () => {
      const { record } = await added(MAC, answer)
      expect(record.check.ok).toBe(true)
      expect(record.setup).toEqual({ desktop: 'not-read', sleep: 'not-read' })
    })
  }

  it('a Mac\'s exec that the fake does not know (an older fake answers it with exit 1) is not read the same way', async () => {
    const { record } = await added(MAC, undefined)
    expect(record.check.ok).toBe(true)
    expect(record.setup).toEqual({ desktop: 'not-read', sleep: 'not-read' })
  })
})

describe('a Check that did not pass runs no setup exec and keeps the earlier reading', () => {
  it('the self-test fails: no setup exec; the earlier reading stays', async () => {
    const store = memoryStore()
    const first = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }), store)
    expect(first.record.setup).toEqual({ desktop: 'fine', sleep: 'fine' })
    logs = []
    const bad = new FakeSsh(host(MAC, says({ 'setup-desktop': '125', 'setup-pmset': hex(' sleep 9') }), {}, false))
    const again = machines(bad, store)
    const r = await again.check(again.list()[0].did)
    expect(r.ok).toBe(false)
    expect(bad.scripts()).not.toContain('setup')
    expect(again.list()[0].setup).toEqual({ desktop: 'fine', sleep: 'fine' })
  })

  it('a Check that passes and reads again takes the new reading, not the old one', async () => {
    const store = memoryStore()
    await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }), store)
    const ssh = new FakeSsh(host(MAC, says({ 'setup-desktop': '125', 'setup-pmset': hex(' sleep 5') })))
    const again = machines(ssh, store)
    expect((await again.check(again.list()[0].did)).ok).toBe(true)
    expect(again.list()[0].setup).toEqual({ desktop: 'missing', sleep: 'missing', sleepSeconds: 300 })
  })

  it('a Check that passes and cannot read takes not read: the earlier reading is not this Check\'s', async () => {
    const store = memoryStore()
    await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }), store)
    const ssh = new FakeSsh(host(MAC, () => ({ code: 1 })))
    const again = machines(ssh, store)
    expect((await again.check(again.list()[0].did)).ok).toBe(true)
    expect(again.list()[0].setup).toEqual({ desktop: 'not-read', sleep: 'not-read' })
  })
})

describe('an old record has no field and reads as not read', () => {
  it('a record saved by an earlier build reads with no setup, and each reading is not read', async () => {
    const { store } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }))
    const file = store.value as { machines: Array<Record<string, unknown>> }
    delete file.machines[0].setup
    const again = machines(new FakeSsh(host(MAC, undefined)), store)
    const rec = again.list()[0]
    expect(rec).toBeDefined()
    expect(rec.setup).toBeUndefined()
    expect(setupStateOf(rec.setup, 'desktop')).toBe('not-read')
    expect(setupStateOf(rec.setup, 'sleep')).toBe('not-read')
  })

  it('a saved field is read strictly: states it does not know are not read, readings its system has no use for are dropped', async () => {
    const { store } = await added(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }))
    const file = store.value as { machines: Array<Record<string, unknown>> }
    file.machines[0].setup = { desktop: 'fine', sleep: 'sometimes', sshStart: 'fine', other: 'x' }
    const rec = machines(new FakeSsh(host(MAC, undefined)), store).list()[0]
    expect(rec.setup).toEqual({ desktop: 'fine', sleep: 'not-read' })
  })

  it('a saved field that is no object leaves the record as it was: it reads, with none', async () => {
    const { store } = await added(LINUX, says(LINUX_SAYS('ignore')))
    const file = store.value as { machines: Array<Record<string, unknown>> }
    file.machines[0].setup = 'fine'
    const rec = machines(new FakeSsh(host(LINUX, undefined)), store).list()[0]
    expect(rec).toBeDefined()
    expect(rec.setup).toBeUndefined()
  })

  it('a saved reading stays across a read of the file', async () => {
    const { store } = await added(LINUX, says(LINUX_SAYS('hibernate')))
    expect(machines(new FakeSsh(host(LINUX, undefined)), store).list()[0].setup).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })
})

describe('the view of a machine holds the readings of its own system (stage 8 draws them)', () => {
  it('a Mac\'s view names its system and holds its two readings and the time beside a missing sleep, and nothing the machine printed', async () => {
    const { m } = await added(MAC, says({ 'setup-desktop': '125', 'setup-pmset': hex(' sleep 3 (sleep prevented by powerd)') }))
    const v = m.views(() => SHA)[0]
    expect(v.setup).toEqual({ system: 'mac', desktop: 'missing', sleep: 'missing', sleepSeconds: 180 })
    expect(JSON.stringify(v)).not.toMatch(/powerd|launchctl|pmset/)
  })

  it('a Linux machine\'s view holds its one reading, and a reading that was not read stays not read', async () => {
    const { m } = await added(LINUX, says({ 'setup-idle': hex('IdleAction=lock\nIdleActionUSec=30min\n') }))
    expect(m.views(() => SHA)[0].setup).toEqual({ system: 'linux', sleep: 'not-read' })
    expect((await added(LINUX, says(LINUX_SAYS('suspend')))).m.views(() => SHA)[0].setup).toEqual({ system: 'linux', sleep: 'missing', sleepSeconds: 1800 })
  })

  it('a machine whose record has no field has no setup in its view (a record from before this build)', async () => {
    const { store } = await added(LINUX, says(LINUX_SAYS('ignore')))
    const file = store.value as { machines: Array<Record<string, unknown>> }
    delete file.machines[0].setup
    expect(machines(new FakeSsh(host(LINUX, undefined)), store).views(() => SHA)[0]).not.toHaveProperty('setup')
  })

  it('a machine that read fine and one that read missing have views of the same keys', async () => {
    const a = await added(LINUX, says(LINUX_SAYS('ignore')))
    const b = await added(LINUX, says(LINUX_SAYS('suspend')))
    expect(Object.keys(a.m.views(() => SHA)[0]).sort()).toEqual(Object.keys(b.m.views(() => SHA)[0]).sort())
  })
})

describe('what is logged is the three states and nothing the machine printed', () => {
  it('one line per Check, of the readings and their states, named by the first eight characters of the machine\'s id', async () => {
    const { record } = await added(MAC, says({ 'setup-desktop': '125', 'setup-pmset': hex(' sleep 0') }))
    const lines = logs.filter((l) => /setup/.test(l))
    expect(lines).toEqual([`[remote-helper] setup ${record.did.slice(0, 8)}: desktop missing, sleep fine`])
  })

  it('a Check that could not read says so in the same words', async () => {
    const { record } = await added(MAC, () => ({ code: 1 }))
    expect(logs.filter((l) => /setup/.test(l))).toEqual([`[remote-helper] setup ${record.did.slice(0, 8)}: desktop not-read, sleep not-read`])
  })

  it('no log line holds a canary the machine printed, a user name, a home folder, a uid or its host, in a setup line or anywhere', async () => {
    const canary = 'canary-7f3a9'
    const { record } = await added({ ...MAC, user: 'zed-user-q9' }, says({ 'setup-desktop': '125', 'setup-pmset': hex(` sleep 3 (sleep prevented by ${canary}, /Users/zed-user-q9, uid 501)`), 'setup-idle': hex(canary), 'setup-masked': hex(canary), 'setup-sessions': hex(canary) }))
    const all = logs.join('\n')
    for (const bad of [canary, 'zed-user-q9', '/Users/', 'uid 501', hex(canary).slice(0, 12)]) expect(all, bad).not.toContain(bad)
    for (const l of logs.filter((x) => /setup/.test(x))) {
      expect(l).not.toContain('ubuntu.lan')
      expect(l).toMatch(new RegExp(`^\\[remote-helper\\] setup ${record.did.slice(0, 8)}: (desktop|sleep) (fine|missing|not-read)(, (desktop|sleep) (fine|missing|not-read))?$`))
    }
  })
})

describe('the Check stays within its time: a read that never answers is cut at the setup limit', () => {
  it('the limit is 20 seconds or less', () => {
    expect(REMOTE_SETUP_TIMEOUT_MS).toBeGreaterThan(0)
    expect(REMOTE_SETUP_TIMEOUT_MS).toBeLessThanOrEqual(20_000)
  })

  it('a setup exec the host never answers is ended at the limit, the Check passes, and every reading is not read', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    logs = []
    const ssh = new FakeSsh(host(MAC, says({ 'setup-desktop': '0', 'setup-pmset': hex(' sleep 0') }), { hang: (c) => c.script === 'setup' }))
    const m = machines(ssh)
    // The question needs real turns of the loop (setImmediate is not held); the clock is turned by hand.
    const prepared = m.prepare(CONFIGS, 'cfg-key')
    let waited = 0
    let q: Awaited<typeof prepared> | undefined
    prepared.then((v) => { q = v })
    for (let i = 0; i < 200 && !q; i++) { await vi.advanceTimersByTimeAsync(0); await new Promise((r) => setImmediate(r)) }
    if (!q || !q.ok) throw new Error('the question was not answered')
    let done: Awaited<ReturnType<RemoteMachines['add']>> | undefined
    m.add(q.token).then((v) => { done = v })
    while (!done && waited <= 120_000) { await vi.advanceTimersByTimeAsync(250); waited += 250; await new Promise((r) => setImmediate(r)) }
    expect(done?.ok, done?.message).toBe(true)
    expect(waited).toBeGreaterThanOrEqual(REMOTE_SETUP_TIMEOUT_MS - 250)
    // The exec is ended at the limit; ssh gets a moment to go (EXIT_AFTER_OUTPUT_MS) before the Check goes on.
    expect(waited).toBeLessThanOrEqual(REMOTE_SETUP_TIMEOUT_MS + 3_000)
    expect(m.list()[0].check.ok).toBe(true)
    expect(m.list()[0].setup).toEqual({ desktop: 'not-read', sleep: 'not-read' })
  })
})

describe('the setup script\'s own text: read-only, five commands, and the helper\'s rules', () => {
  const text = scriptText('setup')

  it('it takes the nonce, device id and install id only, and ends with the end line of every script', () => {
    expect(text.startsWith('N=$1; D=$2; I=$3')).toBe(true)
    expect(text).toContain('r end ok')
  })

  it('it reads the desktop with `launchctl print gui/<uid>`, the Mac\'s sleep with `pmset -g custom`, and a Linux machine\'s with loginctl and systemctl, and prints no lid setting', () => {
    expect(text).toContain('launchctl print "gui/$u"')
    expect(text).toContain('pmset -g custom')
    expect(text).not.toMatch(/HandleLidSwitch|lid/i)
  })

  // Review of stage 7, finding 2 (and its NIT on the word `sleep`): logind's idle action alone says nothing of a machine whose sleep
  // targets are masked, nor of a desktop's own automatic suspend. Three more asks, all reads: the targets' state (`systemctl is-enabled`,
  // which prints masked for a masked unit), the sessions (`loginctl list-sessions`) and their types (`loginctl show-session <ids> -p Type`).
  it('a Linux machine\'s reads are logind\'s two idle properties, the two sleep targets\' state, and the sessions\' types', () => {
    expect(text).toContain('$W loginctl show-session -p IdleAction -p IdleActionUSec')
    expect(text).toContain('$W systemctl is-enabled sleep.target suspend.target')
    expect(text).toContain('$W loginctl list-sessions --no-legend')
    expect(text).toContain('$W loginctl show-session $ids -p Type')
    // whether the machine is a container (WSL included, on a systemd that is its own): only the exit status of the one fixed question
    expect(text).toContain('$W systemd-detect-virt --container --quiet >/dev/null 2>&1 </dev/null; r setup-container $?')
  })

  it('the session ids the script hands to loginctl are the host\'s own words kept to letters and digits, at most sixteen, and hold no other word', () => {
    // At most sixteen: the list is read as far as a seventeenth line and, with more than sixteen ids or an id dropped, the script gives no `ok` (return 1).
    expect(text).toContain('head -n 17 | while read -r a b')
    expect(text).toContain('set -- $ids; [ $# -le 16 ] || return 1')
    // Written out, not as a range (a range follows the host's locale: scripts-locale-ranges.test.ts), and with the ( bash 3.2 needs inside a command substitution.
    expect(text).toContain('("") ;; (*[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789]*) printf "! ";; (*) printf "%s " "$a";; esac')
    expect(text).toContain('case "$ids" in (*!*) return 1;; esac')
    expect(text).toContain('grep "^Type="')
  })

  // Review of stage 7, finding 1: `pmset -g` gives the settings of the power source in use right now, so a MacBook checked on its
  // battery read the battery's sleep time, and the row's own place ("on power adapter") could not clear it. The reading is the AC
  // block's `sleep` line of `pmset -g custom` (the live job printed "AC Power:" then ` sleep                0` on its runner).
  it('the Mac\'s sleep is read from `pmset -g custom`, the AC Power block\'s `sleep` line only, and not from `pmset -g` (the source in use now)', () => {
    expect(text).toContain('$W pmset -g custom')
    expect(text).not.toMatch(/\$W pmset -g(?! custom)/)
    expect(text).toContain('/^AC Power:/')
    const line = text.split('; ').find((l) => l.includes('setup-pmset')) ?? ''
    expect(line).toContain('grep "^ *sleep "')
    expect(line.indexOf('/^AC Power:/'), 'the block is taken before the sleep line').toBeLessThan(line.indexOf('grep "^ *sleep "'))
  })

  it('it changes nothing: no write, no setting, no kill of anything but its own timer', () => {
    expect(text).not.toMatch(/ > ?[^/&]|>>|\btee\b|\brm\b|\bmv\b|\bcp\b|\bchmod\b|\bmkdir\b|\btouch\b|--set|\bsetenv\b|(?<![-\w])pmset -[a-fh-z]|(?<![-\w])pmset (?!-g custom)|launchctl (?!print)|loginctl (?!show-session|list-sessions)|systemctl (?!is-enabled sleep\.target suspend\.target)|systemd-(?!detect-virt --container --quiet)|\bsudo\b|\beval\b/)
  })

  it('every host value is printed as hex or as an exit number, never as the text the machine printed', () => {
    const prints = [...text.matchAll(/r (setup-[a-z]+) ([^;]*)/g)].map((m) => [m[1], m[2]])
    expect(prints.map((p) => p[0]).sort()).toEqual(['setup-container', 'setup-desktop', 'setup-idle', 'setup-masked', 'setup-maskexit', 'setup-pmset', 'setup-sessions'])
    // The exit statuses (digits) are the desktop's, and the systemctl's, which says only whether it was there (127) or not.
    for (const [key, how] of prints) expect(how, key).toMatch(key === 'setup-desktop' || key === 'setup-container' ? /^\$\?$/ : key === 'setup-maskexit' ? /^\$e$/ : /\| hx\)"$/)
  })

  it('every read is run under a bound: `timeout 3` where there is a timeout (a Mac has none, and the exec\'s own limit ends it there)', () => {
    expect(text).toContain('W=command; command -v timeout >/dev/null 2>&1 && W="timeout 3"')
    for (const cmd of ['launchctl print', 'pmset -g custom', 'loginctl show-session', 'loginctl list-sessions', 'systemctl is-enabled', 'systemd-detect-virt --container --quiet']) expect(text, cmd).toContain(`$W ${cmd}`)
    expect(text).not.toMatch(/\bkill\b|\bsleep [0-9]/)
  })

  it('the reads one system makes, each at its bound, end inside the exec\'s limit: five on a Linux machine, two on a Mac', () => {
    const reads = (text.match(/\$W [a-z]/g) ?? []).length
    expect(reads, 'launchctl and pmset (a Mac), five of loginctl, systemctl and systemd-detect-virt (Linux)').toBe(7)
    // five reads, each ended at 3 s where there is a timeout, and at least three more seconds for the ssh connection before them
    expect(5 * 3_000 + 3_000).toBeLessThanOrEqual(REMOTE_SETUP_TIMEOUT_MS)
  })

  // A script's text holds no backslash (scriptTextProblem), so printf cannot be given a \n; an echo of the host's own text would read its
  // backslashes in a sh whose echo does (dash, macOS's sh): a user name `CORP\carol` would end a list at `\c`. The text goes through `pt`.
  it('no text the host printed goes through echo: it is printed by printf "%s" (an echo may read the backslashes in it)', () => {
    expect(text).not.toMatch(/echo "\$/)
    expect(text).toContain('pt() { printf "%s" "$1"; echo; }')
    expect(text).toContain('pt "$l" | head -n 17')
    expect(text).toContain('pt "$p" | sed -n')
    expect(text).toContain('pt "$t" | grep "^Type="')
  })

  it('it makes the checks every script makes first (the home, the device folder), so it reads nothing for a machine whose home is not private', () => {
    expect(text).toContain('A=$HOME/.aicc/$D')
    expect(text).toContain('no home-not-yours')
  })
})

// What a real runner printed. The live job (F25, run 50741198477) ran the script on a Mac, a Windows PC and an Ubuntu machine; these are the
// answers of its result lines, as the script printed them, and what this build reads from them. The Mac's `pmset -g` printed
// ` sleep                0 (sleep prevented by powerd, addonsd)` with its line end, which this build first read as not read.
describe('the answers the runners printed, read as the app reads them', () => {
  const RUNNER = (lines: Record<string, string>): ReadonlyMap<string, string> => new Map(Object.entries(lines))

  it('a macOS 15 runner: a desktop signed in (exit 0) and sleep 0: fine and fine', () => {
    const line = ` sleep                0 (sleep prevented by powerd, addonsd)\n`
    expect(hex(line)).toBe('20736c65657020202020202020202020202020202020302028736c6565702070726576656e74656420627920706f776572642c206164646f6e7364290a')
    expect(setupFromAnswer('Darwin', RUNNER({ 'setup-desktop': '0', 'setup-pmset': hex(line) }))).toEqual({ desktop: 'fine', sleep: 'fine' })
  })

  it('an Ubuntu runner: IdleAction ignore, no sleep targets masked and no desktop session: fine', () => {
    expect(setupFromAnswer('Linux', RUNNER(LINUX_SAYS('ignore')))).toEqual({ sleep: 'fine' })
  })

  it('an Ubuntu desktop: IdleAction ignore but a wayland session: not read (its own automatic suspend is not seen); with the targets masked: fine', () => {
    expect(setupFromAnswer('Linux', RUNNER(LINUX_SAYS('ignore', { sessions: 'ok\nType=tty\nType=wayland\n' })))).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', RUNNER(LINUX_SAYS('ignore', { sessions: 'ok\nType=wayland\n', masked: 'masked\nmasked\n' })))).toEqual({ sleep: 'fine' })
  })

  it('a server set to suspend with its sleep targets masked: fine; with them open: missing', () => {
    expect(setupFromAnswer('Linux', RUNNER(LINUX_SAYS('suspend', { masked: 'masked\nmasked\n' })))).toEqual({ sleep: 'fine' })
    expect(setupFromAnswer('Linux', RUNNER(LINUX_SAYS('suspend')))).toEqual({ sleep: 'missing', sleepSeconds: 1800 })
  })

  it('a Windows 2025 runner: the sshd service\'s start 3 (Manual) and powercfg\'s five values with the AC index 0: missing and fine', () => {
    const NEVER = '0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000'
    expect(setupFromAnswer('Windows', RUNNER({ 'setup-start': '33', 'setup-sshd': '1', 'setup-sleep': NEVER, 'setup-hibernate': NEVER }))).toEqual({ sshStart: 'missing', sleep: 'fine' })
    // the same runner's answer with no sshd process or no hibernate answer: not read, never fine or missing
    expect(setupFromAnswer('Windows', RUNNER({ 'setup-start': '33', 'setup-sshd': '0', 'setup-sleep': NEVER, 'setup-hibernate': NEVER }))).toEqual({ sshStart: 'not-read', sleep: 'fine' })
    expect(setupFromAnswer('Windows', RUNNER({ 'setup-start': '33', 'setup-sshd': '1', 'setup-sleep': NEVER }))).toEqual({ sshStart: 'missing', sleep: 'not-read' })
  })

  it('an answer that is not there reads as not read, for each system', () => {
    expect(setupFromAnswer('Darwin', undefined)).toEqual({ desktop: 'not-read', sleep: 'not-read' })
    expect(setupFromAnswer('Windows', RUNNER({}))).toEqual({ sshStart: 'not-read', sleep: 'not-read' })
    expect(setupFromAnswer('Linux', RUNNER({ 'setup-idle': 'zz' }))).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('Linux', RUNNER({}))).toEqual({ sleep: 'not-read' })
    expect(setupFromAnswer('FreeBSD', RUNNER(LINUX_SAYS('ignore')))).toEqual({})
  })
})
