// 2.1.3-beta.43 (ADR-061): the one awaited step before a held terminal's
// launch (HelperPtyDriver.prepareHooks, where the address of the holder's tool
// events port is asked). The holder is the fake one; nothing is started.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { HelperPty, type HelperPtyDriver } from '../../../src/main/session-helper/helper-pty'
import { heldSessionId } from '../../../src/main/session-helper/protocol'
import { FakeHolder } from './session-helper-fake-holder'

vi.mock('node-pty', () => ({ spawn: () => { throw new Error('node-pty is not used in this file') } }))

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 4000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

const folders: string[] = []
const rigs: Array<{ h: FakeHolder; conns: HolderConnection[] }> = []
afterEach(async () => {
  for (const r of rigs.splice(0)) {
    r.h.vanish()
    for (const c of r.conns) c.close()
  }
  await tick(10)
  for (const f of folders.splice(0)) rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

/** A terminal launched through one fake holder, whose driver has `prepare` as
 *  its awaited step. `steps` records the driver's calls in order. */
function rig(prepare: (conn: HolderConnection) => Promise<void>) {
  const store = mkdtempSync(join(tmpdir(), 'aicc-helper-prepare-'))
  folders.push(store)
  const app = 'abcdef0123456789abcdefc9'
  const h = new FakeHolder(heldSessionId(app), app, store)
  const conns: HolderConnection[] = []
  const steps: string[] = []
  const logs: string[] = []
  const driver: HelperPtyDriver = {
    hold: async () => { h.writeRecord(); return h.record() },
    connect: async (record) => {
      const c = await HolderConnection.open({ record, os: 'windows', openStream: async () => h.connect(), replyTimeoutMs: 2000, pingEveryMs: 0 })
      conns.push(c)
      return c
    },
    prepareHooks: (conn) => { steps.push('prepare'); return prepare(conn) },
    launchArgs: () => { steps.push('launchArgs'); return { argv: ['C:\\Windows\\System32\\cmd.exe'] } },
    beforeLaunch: () => { steps.push('beforeLaunch') },
    launched: () => { steps.push('launched') },
    direct: () => ({ pid: 1, cols: 80, rows: 24, process: 'x', handleFlowControl: false, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), resize() {}, clear() {}, write() {}, kill() {}, pause() {}, resume() {} }) as unknown as IPty,
    ending: () => {},
    attachedChanged: () => {},
    log: (m) => logs.push(m),
    now: () => 1_000_000,
  }
  const p = new HelperPty({ sid: h.sid, label: app, spec: { argv: ['C:\\Windows\\System32\\cmd.exe'], cwd: 'C:\\Users\\someone', env: { Path: 'C:\\Windows' }, cols: 80, rows: 24 }, driver })
  const exits: number[] = []
  p.onExit((e) => exits.push(e.exitCode))
  rigs.push({ h, conns })
  return { h, p, conns, steps, logs, exits }
}

function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void
  const wait = new Promise<void>((r) => { open = r })
  return { wait, open }
}

describe('the awaited step before a held launch', () => {
  it('comes after the connection and before the launch arguments; the launch waits for it', async () => {
    const g = gate()
    let connected = false
    const r = rig(async (conn) => { connected = !conn.isClosed; await g.wait })
    await until(() => r.steps.includes('prepare'), 'the step')
    await tick(30)
    expect(connected).toBe(true)
    expect(r.steps).toEqual(['prepare'])
    expect(r.h.launch).toBeNull()
    g.open()
    await until(() => r.p.isAttached, 'the terminal to attach')
    expect(r.steps).toEqual(['prepare', 'launchArgs', 'beforeLaunch', 'launched'])
  })

  it('a tab closed during it ends as now: its holder is ended and nothing is launched', async () => {
    const g = gate()
    const r = rig(() => g.wait)
    await until(() => r.steps.includes('prepare'), 'the step')
    r.p.kill()
    await until(() => r.exits.length === 1, 'the exit')
    g.open()
    await tick(30)
    expect(r.h.ended).toBe(true)
    expect(r.h.launch).toBeNull()
    expect(r.steps).toEqual(['prepare'])
  })

  it('one that fails changes nothing: it is logged, and the launch goes on', async () => {
    const r = rig(async () => { throw new Error('no answer') })
    await until(() => r.p.isAttached, 'the terminal to attach')
    expect(r.h.launch).not.toBeNull()
    expect(r.steps).toEqual(['prepare', 'launchArgs', 'beforeLaunch', 'launched'])
    expect(r.logs.filter((l) => l.includes('before the launch: no answer'))).toHaveLength(1)
  })
})
