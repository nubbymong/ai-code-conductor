/**
 * 2.1.3-beta.39 (lane CPC39): the step phase of a container tab's start (session.ts RemoteHelperPty, RemoteSessionOptions.step).
 *
 * A container config's own command runs first ON THE MACHINE, as a one-shot step session of its own (a nested RemoteHelperPty,
 * id stepPtyId(tab id), its own holder), and only exit status 0 lets the tab open its container. This file drives the real
 * RemoteHelperPty against the fake ssh and the fake holder, with a stand-in container whose `open` is a spy, so each outcome is
 * read at the one place that matters: whether the container was opened, and what the tab was told.
 *
 * - exit 0: the container is opened once, after the step ended, and the step's log line says so;
 * - exit 3, Ctrl-C (130), an exit frame with no status, a lost link: the container is never opened, `refused` gets
 *   containerCommandFailed with words that name how the step ended, and the tab shows Command failed, Retry;
 * - a step that never started (its hold failed): its own notice is the tab's, the tab ends with its exit, the container is
 *   never opened and no state of the container is said;
 * - a tab closed, or ended, while the step runs: the step's holder ends, the container is never opened;
 * - what is typed and sized while the step runs is the step's.
 *
 * Mutants this must catch (each red): a step whose missing status reads as 0; a lost link read as a success; the container opened
 * before the step ended; the step not told of a close; a refusal naming another reason.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { testReach } from './reach-fixtures'
import { provisionalRecord } from '../../../src/main/remote-helper/container'
import { RemoteHelperPty, machineStepLaunchSpec, remoteSessionId, stepFailureWhy, stepPtyId, type ContainerStart } from '../../../src/main/remote-helper/session'
import { LOST_EXIT_CODE, NO_EXIT_CODE } from '../../../src/main/session-helper/helper-pty'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'ops', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const COMMAND = 'cd /srv && docker compose up -d'
const ID = 'tab-step-phase'

async function until(ok: () => boolean, ms = 8000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let store = ''
afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

interface Rig {
  pty: RemoteHelperPty
  step: FakeHolder
  ssh: FakeSsh
  open: ReturnType<typeof vi.fn>
  refused: ReturnType<typeof vi.fn>
  logs: string[]
  shown: () => string
  exits: number[]
}

/** One container tab with a step. `hold`: false makes the machine's hold fail (the step never starts). */
function rig(o: { hold?: boolean } = {}): Rig {
  store = mkdtempSync(join(tmpdir(), 'rh-step-'))
  const step = new FakeHolder(remoteSessionId(stepPtyId(ID)), stepPtyId(ID), store)
  const logs: string[] = []
  const ssh = new FakeSsh({
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'hold') {
        if (o.hold === false) return { stdout: result(n, {}, 'refused no-helper') }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...step.record(), endpoint: `/tmp/aicc-0/${step.sid}-0123456789abcdef.sock` })}\n` }
      }
      return { code: 1 }
    },
    // A holder that vanished answers no bridge (the launcher finds none: exit 3).
    bridge: () => (step.gone ? null : step.connect()),
  })
  const open = vi.fn(async () => ({ ok: false as const, reason: 'containerStopped' as const, why: 'its container is stopped (a stand-in)' }))
  const refused = vi.fn()
  const container: ContainerStart = { open, rebuild: () => { throw new Error('not reached') }, refused }
  const made = machineStepLaunchSpec(MACHINE, COMMAND, 'sh', {}, 80, 24)
  const outer = machineStepLaunchSpec(MACHINE, 'true', 'sh', {}, 80, 24).spec
  const pty = new RemoteHelperPty({
    appPtyId: ID, machine: MACHINE, installId: 'f'.repeat(32), runner: ssh, spec: outer, log: (m) => logs.push(m), container,
    step: { spec: made.spec, machine: MACHINE }, reach: testReach({ runner: ssh, machine: MACHINE, installId: 'f'.repeat(32), quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  })
  let text = ''
  pty.onData((d) => { text += d })
  const exits: number[] = []
  pty.onExit((e) => { exits.push(e.exitCode) })
  return { pty, step, ssh, open, refused, logs, shown: () => text, exits }
}

describe('a container tab\'s step: the container is opened only when the command ended with status 0', () => {
  it('status 0: the container is opened once, after the step ended; the step\'s output is the tab\'s', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    expect(r.open).not.toHaveBeenCalled()
    r.step.output('Starting web\r\n')
    await until(() => r.shown().includes('Starting web'))
    r.step.exitChild(0)
    await until(() => r.open.mock.calls.length === 1)
    expect(r.logs).toContain(`[remote-helper] ${ID}: its post-connect command ended on the machine with exit status 0`)
    expect(r.refused).toHaveBeenCalledTimes(1)
    // The stand-in container is stopped, so the tab says Stopped (its own reason), never Command failed.
    expect(r.refused.mock.calls[0][0]).toBe('containerStopped')
    r.pty.kill()
    await r.pty.ended
  })

  it.each([
    ['exit status 3', () => 3, (h: FakeHolder) => h.exitChild(3)],
    ['Ctrl-C (130)', () => 130, (h: FakeHolder) => h.exitChild(130)],
    ['an exit with no status', () => NO_EXIT_CODE, (h: FakeHolder) => h.attached?.sendJson({ t: 'term.exit' })],
    ['a lost link', () => LOST_EXIT_CODE, (h: FakeHolder) => h.vanish()],
  ] as const)('%s: the container is never opened, the refusal is containerCommandFailed with the words of how it ended, and the tab says Command failed, Retry', async (_name, code, end) => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    r.step.output('the command printed this\r\n')
    end(r.step)
    try { await until(() => r.shown().includes('Command failed')) } catch (err) { throw new Error(`${(err as Error).message}: shown ${JSON.stringify(r.shown())}, logs ${JSON.stringify(r.logs)}, exits ${JSON.stringify(r.exits)}`) }
    expect(r.open).not.toHaveBeenCalled()
    expect(r.refused).toHaveBeenCalledTimes(1)
    expect(r.refused.mock.calls[0][0]).toBe('containerCommandFailed')
    expect(r.refused.mock.calls[0][1]).toBe(stepFailureWhy(code()))
    expect(r.shown()).toContain('the command printed this')
    expect(r.shown()).toContain('Command failed: Retry')
    expect(r.logs.some((l) => l.includes(`${ID}: nothing started, because ${stepFailureWhy(code())}`))).toBe(true)
    r.pty.kill()
    await r.pty.ended
  }, 20_000)

  it('a step whose link dropped and whose attach again finds the program already over with no status in the reply: it fails closed (no status), the container is never opened', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    // The program ended while no connection was attached, and the holder's record has no status to give (a stand-in for a reply with no code).
    r.step.child = 'exited'
    r.step.code = null
    r.step.dropAll()
    try { await until(() => r.shown().includes('Command failed')) } catch (err) { throw new Error(`${(err as Error).message}: shown ${JSON.stringify(r.shown())}, logs ${JSON.stringify(r.logs)}, opens ${r.open.mock.calls.length}`) }
    expect(r.open).not.toHaveBeenCalled()
    expect(r.refused).toHaveBeenCalledTimes(1)
    expect(r.refused.mock.calls[0][0]).toBe('containerCommandFailed')
    expect(r.refused.mock.calls[0][1]).toBe(stepFailureWhy(NO_EXIT_CODE))
    r.pty.kill()
    await r.pty.ended
  }, 20_000)

  it.each([
    ['status 0: the container is opened', 0],
    ['status 3: the refusal names the status', 3],
  ] as const)('a step so short that its end arrives with the reply to the attach did run (%s)', async (_name, code) => {
    const r = rig()
    r.step.output('the command printed this\r\n')
    r.step.endsBehindAttach = code
    await until(() => r.exits.length === 1 || r.open.mock.calls.length === 1 || r.shown().includes('Command failed'))
    expect(r.logs.filter((l) => l.includes('did not run on the machine'))).toEqual([])
    expect(r.logs).toContain(`[remote-helper] ${ID}: its post-connect command ended on the machine with exit status ${code}`)
    expect(r.shown()).toContain('the command printed this')
    if (code === 0) expect(r.open).toHaveBeenCalledTimes(1)
    else {
      await until(() => r.refused.mock.calls.length === 1)
      expect(r.open).not.toHaveBeenCalled()
      expect(r.refused.mock.calls[0][1]).toBe(stepFailureWhy(code))
    }
    r.pty.kill()
    await r.pty.ended
  }, 20_000)

  it('the words say how the step ended, and a status is never read as another', () => {
    expect(stepFailureWhy(3)).toBe('its config\'s post-connect command ended with exit status 3 on the machine, so nothing was started in its container')
    expect(stepFailureWhy(1)).toContain('exit status 1')
    expect(stepFailureWhy(130)).toBe('its config\'s post-connect command was stopped (Ctrl-C) on the machine, so nothing was started in its container')
    // -1 is the link's loss and also what the machine's holder reports when it cannot read a status: the words say both, never only the link.
    expect(stepFailureWhy(LOST_EXIT_CODE)).toBe('its config\'s post-connect command did not end with a status on the machine (the link dropped, or no status could be read), so nothing was started in its container')
    expect(stepFailureWhy(NO_EXIT_CODE)).toBe('its config\'s post-connect command ended on the machine with no exit status, so nothing was started in its container')
    expect(NO_EXIT_CODE).not.toBe(0)
    expect(NO_EXIT_CODE).not.toBe(LOST_EXIT_CODE)
  })

  it('a step that never started (its hold failed): its own notice is the tab\'s, the tab ends, the container is never opened and no state of it is said', async () => {
    const r = rig({ hold: false })
    await until(() => r.exits.length === 1)
    expect(r.shown()).toContain('could not start through the session helper')
    expect(r.open).not.toHaveBeenCalled()
    expect(r.refused).not.toHaveBeenCalled()
    expect(r.shown()).not.toContain('Command failed')
    expect(r.logs.some((l) => l.includes('its post-connect command ended on the machine'))).toBe(false)
    // And one line of the app's own says how the tab ended: the command did not run, and with what status its start ended.
    expect(r.logs).toContain(`[remote-helper] ${ID}: its post-connect command did not run on the machine; the tab ends with that start's exit status ${r.exits[0]}`)
    expect(r.step.attached).toBeNull()
  })

  it('a tab closed while the step runs ends the step on the machine and opens nothing', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    r.pty.kill()
    await until(() => r.step.ended)
    await r.pty.ended
    expect(r.open).not.toHaveBeenCalled()
    expect(r.refused).not.toHaveBeenCalled()
  })

  it('End asked while the step runs ends the step\'s session and opens nothing', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    const ended = await r.pty.end()
    expect(ended).toEqual({ ok: true })
    await until(() => r.step.ended)
    await r.pty.ended
    expect(r.open).not.toHaveBeenCalled()
  })

  it('what is typed and sized while the step runs is the step\'s, and goes nowhere else', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    r.pty.write('y\r')
    r.pty.resize(120, 40)
    await until(() => r.step.input.length > 0)
    expect(Buffer.concat(r.step.input).toString()).toBe('y\r')
    await until(() => r.step.size?.cols === 120)
    expect(r.step.size).toEqual({ cols: 120, rows: 40 })
    r.step.exitChild(0)
    await until(() => r.open.mock.calls.length === 1)
    r.pty.kill()
    await r.pty.ended
  })

  it('a step with no container to gate is refused when the tab is made: the gate cannot be skipped by an option set alone', () => {
    store = mkdtempSync(join(tmpdir(), 'rh-step-'))
    const made = machineStepLaunchSpec(MACHINE, COMMAND, 'sh', {}, 80, 24)
    const outer = machineStepLaunchSpec(MACHINE, 'true', 'sh', {}, 80, 24).spec
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    expect(() => new RemoteHelperPty({ appPtyId: ID, machine: MACHINE, installId: 'f'.repeat(32), runner: ssh, spec: outer, log: () => {}, step: { spec: made.spec, machine: MACHINE } })).toThrow(/step/)
    expect(ssh.calls).toEqual([])
  })

  it('the step is its own session: its id is the tab\'s with :step, its holder the away kind, and the tab\'s own session is not started by it', async () => {
    const r = rig()
    await until(() => r.step.attached !== null && r.step.launch !== null)
    expect(stepPtyId(ID)).toBe(`${ID}:step`)
    expect(remoteSessionId(stepPtyId(ID))).not.toBe(remoteSessionId(ID))
    expect(r.ssh.calls.map((c) => c.script)).toEqual(['hold', 'bridge'])
    // The hold's kind value: away (the step is never kept).
    expect(r.ssh.calls[0].values[7]).toBe('away')
    expect(r.ssh.calls[0].values[5]).toBe(remoteSessionId(stepPtyId(ID)))
    // The step's launch holds the command only in its variable, and no sudo answer.
    const launch = r.step.launch as { argv: string[]; env: Record<string, string> }
    expect(launch.env.AICC_POST_CONNECT).toBe(COMMAND)
    expect(JSON.stringify(launch.argv)).not.toContain('docker compose')
    expect(r.step.attached?.ackedCaps).not.toContain('sudo')
    r.pty.kill()
    await r.pty.ended
  })
})

// The container tab's own record is the PROVISIONAL one (a Linux container's: the Windows fields are gone, its os is the sh table's), but its
// step runs on the MACHINE, with the machine's own record: a Windows machine's step is a Windows program, which a launch check against the
// provisional record's (unix) rules refuses ("the program is not named by an absolute path"). Found by the upgrade spec on the windows-x64 leg.
describe('a container tab on a Windows machine: the step runs from the machine\'s own record, never the provisional one', () => {
  const WIN_SHA = 'b'.repeat(64)
  const WIN: RemoteMachineRecord = {
    ...MACHINE, host: 'win.lan', user: 'ops', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
    claudePath: 'C:\\Users\\ops\\claude.exe', path: '', helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: WIN_SHA, folder: `0.1.0-${WIN_SHA.slice(0, 12)}`, hashes: [WIN_SHA, 'c'.repeat(64), 'd'.repeat(64)] },
    flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
  }

  it('the tab is made with the provisional record and the step with the machine\'s: nothing throws, and the step\'s launch is a Windows program', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-step-'))
    const provisional = provisionalRecord(WIN)
    expect(provisional.flavour).toBeUndefined()
    const made = machineStepLaunchSpec(WIN, 'echo ok', 'cmd', {}, 80, 24)
    expect(made.spec.argv[0]).toBe('C:\\Windows\\System32\\cmd.exe')
    const outer = machineStepLaunchSpec(MACHINE, 'true', 'sh', {}, 80, 24).spec
    const ssh = new FakeSsh({ answer: () => ({ code: 1 }) })
    const container: ContainerStart = { open: vi.fn(async () => ({ ok: false as const, reason: 'containerStopped' as const, why: 'a stand-in' })), rebuild: () => { throw new Error('not reached') }, refused: vi.fn() }
    let pty: RemoteHelperPty | undefined
    expect(() => {
      pty = new RemoteHelperPty({
        appPtyId: ID, machine: provisional, installId: 'f'.repeat(32), runner: ssh, spec: outer, log: () => {}, container,
        step: { spec: made.spec, machine: WIN }, reach: testReach({ runner: ssh, machine: WIN, installId: 'f'.repeat(32), quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      })
    }).not.toThrow()
    pty?.kill()
    await pty?.ended
  })
})
