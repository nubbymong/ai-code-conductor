/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): THE DOT. How a start that started nothing reads in the tab's header dot, reported by the
 * start itself (RemoteSessionOptions.onNothing; index.ts sends it to the window with the flow state): RED where the machine was not
 * reached (no answer, no name, a link lost, this computer's own ssh), a RING where it answered and refused (a refused sign-in,
 * a changed host key, a launcher that refused, no session of the tab held there). Never green. A tab that
 * waits for its machine reads by how its first try ended, and the reading goes when the tab attaches.
 *
 * - shared/machine-reach.ts startedNothingAs: the kind of each state of how far a try got;
 * - a new tab on a machine that does not answer: unreached while it waits; the machine back with no session of it: refused (a ring)
 *   and Launch not made;
 * - a restored tab that waits and then attaches: unreached, then cleared;
 * - a start the machine refused in its own words (a refused sign-in; a launcher that exits with a refusal): refused;
 * - a connection refused (a port with no listener) while the tab WAITS reads unreached (red): nothing of the machine answered and the
 *   app is still trying; the ring is for a start that ended on the machine's own answer.
 *
 * Mutants this must catch: a refused sign-in read as not reached (red); a timed-out start read as a refusal (a ring); a reading left
 * after the tab attached; no reading at all (green).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteStatusLine } from '../../../src/main/providers/types'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId } from '../../../src/main/remote-helper/session'
import { setHeldLinkNotice, setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { HookEventFrame } from '../../../src/main/session-helper/protocol'
import { REACH_STATES, startedNothingAs } from '../../../src/shared/machine-reach'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { FakeClock, testReach, tickOwner } from './reach-fixtures'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const INSTALL = 'f'.repeat(32)
const S = 1000
const MIN = 60 * S
const TIMED_OUT = 'ssh: connect to host pi.lan port 22: Connection timed out\r\n'

let store = ''
let logs: string[] = []
beforeEach(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-start-')); logs = [] })
afterEach(() => { setLinkRetryNotice(undefined); setHeldLinkNotice(undefined); fs.rmSync(store, { recursive: true, force: true }) })

function signals() {
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: (_id: string, _line: RemoteStatusLine) => {},
    event: (_id: string, _e: HookEventFrame) => {},
    serve: () => true,
    ended: () => {},
    account: () => {},
    started: () => {},
  }
  return deps
}

function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

function linuxRecord(h: FakeHolder, child?: 'waiting'): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended', ...(child ? { child } : {}) }
}

/** One machine and the tabs it keeps. `up`: whether anything on it answers; `gone`: sessions it no longer holds; `stray`: holders made by a hold whose link was lost, with nothing launched in them. */
function world(ids: string[]) {
  const holders = new Map(ids.map((id) => [id, holderFor(id)]))
  const state = { up: true, stderr: TIMED_OUT, gone: new Set<string>(), stray: new Set<string>(), holdsAnswered: 0, holdsLost: 0 }
  const down = () => ({ code: 255, stderr: state.stderr })
  const ssh = new FakeSsh({
    answer: (c) => {
      if (!state.up) return down()
      const n = c.values[0]
      if (c.script === 'hold') {
        const h = [...holders.values()].find((x) => c.values.includes(x.sid))!
        if (state.stray.has(h.sid)) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        if (h.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        state.holdsAnswered += 1
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(h))}\n` }
      }
      if (c.script === 'list') {
        const sessions = [...holders.entries()].filter(([id, h]) => (h.launch && !h.ended && !state.gone.has(id)) || state.stray.has(h.sid)).map(([id, h]) => (state.stray.has(h.sid) && !h.launch ? linuxRecord(h, 'waiting') : linuxRecord(h)))
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      return { stdout: result(n, {}) }
    },
    bridge: (call) => {
      const entry = [...holders.entries()].find(([, x]) => call.values.includes(x.sid))
      return entry && !entry[1].ended && !state.gone.has(entry[0]) ? entry[1].connect() : null
    },
    bridgeCut: () => (state.up ? undefined : { code: 255, stderr: state.stderr }),
  })
  return { holders, state, ssh }
}

type Reading = 'unreached' | 'refused' | null
interface Tab { pty: RemoteHelperPty; seen: { exit: number | null; shown: string }; readings: Reading[] }

function tab(w: ReturnType<typeof world>, id: string, reach: ReturnType<typeof testReach>, o: { restored?: boolean; ranBefore?: boolean; replaceKept?: boolean } = {}): Tab {
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const readings: Reading[] = []
  const pty = new RemoteHelperPty({
    appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind: 'until-ended', signals: signals(), log: (m) => logs.push(m), reach,
    ...(o.restored ? { restored: true } : {}), ...(o.ranBefore ? { ranBefore: true } : {}), ...(o.replaceKept ? { replaceKept: true } : {}),
    onNothing: (how) => { readings.push(how) },
  })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen, readings }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length
const count = (w: ReturnType<typeof world>, script: string) => w.ssh.calls.filter((c) => c.script === script).length


/** Tabs that ran on the machine and were let go of (a quit): their sessions stay there, kept. */
async function ranAndLetGo(w: ReturnType<typeof world>, ids: string[], reach: ReturnType<typeof testReach>): Promise<void> {
  const tabs = ids.map((id) => tab(w, id, reach))
  for (const id of ids) await until(`${id} attached`, () => w.holders.get(id)!.attached !== null)
  for (const t of tabs) t.pty.kill()
  await new Promise((r) => setTimeout(r, 100))
}

describe('startedNothingAs: the kind of each state of how far a try got', () => {
  it('red where the machine was not reached, a ring where it answered and refused, a ring where nothing says', () => {
    const red = ['name', 'silent', 'ping', 'lost', 'this-pc']
    const ring = ['refused', 'sign-in', 'host-key', 'helper']
    expect([...red, ...ring].sort()).toEqual([...REACH_STATES].sort())
    for (const s of REACH_STATES) expect(startedNothingAs(s), s).toBe(red.includes(s) ? 'unreached' : 'refused')
    expect(startedNothingAs(undefined)).toBe('refused')
  })
})

describe('the reading a start reports', () => {
  it('a new tab on a machine that does not answer reads unreached while it waits; the machine back with no session of it reads refused (a ring), its launch not made', async () => {
    const id = 'dot-new'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    const t = tab(w, id, reach)
    await until('unreached', () => t.readings.at(-1) === 'unreached')
    w.state.up = true
    for (let i = 0; i < 40 && t.readings.at(-1) === 'unreached'; i++) await tickOwner(clock, 5 * S)
    await until('refused', () => t.readings.at(-1) === 'refused')
    expect(t.readings).toEqual(['unreached', 'refused'])
    expect(t.readings).not.toContain(null)
  })

  it('a restored tab that waits and is attached when the machine answers: unreached, then cleared', async () => {
    const id = 'dot-attached'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    await ranAndLetGo(w, [id], reach)
    w.state.up = false
    const t = tab(w, id, reach, { restored: true, ranBefore: true })
    await until('unreached', () => t.readings.at(-1) === 'unreached')
    w.state.up = true
    for (let i = 0; i < 40 && w.holders.get(id)!.attached === null; i++) await tickOwner(clock, 5 * S)
    await until('attached', () => w.holders.get(id)!.attached !== null)
    expect(t.readings).toEqual(['unreached', null])
    t.pty.kill()
  })

  it('a refused sign-in at its start reads refused (a ring), and the tab ends as it did', async () => {
    const id = 'dot-signin'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.stderr = 'dev@pi.lan: Permission denied (publickey).\r\n'
    w.state.up = false
    const t = tab(w, id, reach)
    await until('ended', () => t.seen.exit !== null)
    expect(t.readings).toEqual(['refused'])
  })

  it('a connection refused (a port with no listener) reads unreached (red) while the tab waits for it: it is still trying, and nothing of the machine answered', async () => {
    const id = 'dot-conn-refused'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.stderr = 'ssh: connect to host pi.lan port 22: Connection refused\r\n'
    w.state.up = false
    const t = tab(w, id, reach)
    await until('unreached', () => t.readings.at(-1) === 'unreached')
    for (let i = 0; i < 6; i++) await tickOwner(clock, 5 * S)
    expect(t.readings).toEqual(['unreached'])
    expect(t.seen.exit).toBeNull()
    t.pty.kill()
  })

  it('a tab that waited on a refused port, whose machine then refuses its sign-in, stays (Needs Check): nothing new is read, and the window reads Needs Check from main\'s view', async () => {
    const id = 'dot-refused-then-signin'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.stderr = 'ssh: connect to host pi.lan port 22: Connection refused\r\n'
    w.state.up = false
    const t = tab(w, id, reach)
    await until('unreached', () => t.readings.at(-1) === 'unreached')
    w.state.stderr = 'dev@pi.lan: Permission denied (publickey).\r\n'
    for (let i = 0; i < 40 && !logs.some((l) => l.includes('stopped trying (a final answer)')); i++) await tickOwner(clock, 5 * S)
    expect(logs.some((l) => l.includes('stopped trying (a final answer)'))).toBe(true)
    // A start that waited stays at a final answer: its terminal is not ended, its reading is the one it had.
    expect(t.seen.exit).toBeNull()
    expect(t.readings).toEqual(['unreached'])
    t.pty.kill()
  })

  it('a launcher that answered and refused (an exit of its own, not ssh\'s) reads refused, and the tab ends', async () => {
    const id = 'dot-launcher'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const answered = w.ssh.host.answer
    w.ssh.host = { ...w.ssh.host, answer: (c) => (c.script === 'hold' ? { code: 1, stderr: 'aicc: the session helper in this folder is not the one this app installed\r\n' } : answered(c)) }
    const t = tab(w, id, reach)
    await until('ended', () => t.seen.exit !== null)
    expect(t.readings).toEqual(['refused'])
  })
})
