/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): a start that waits. A tab its machine keeps (SSH Persistent, until it is ended) whose own
 * first try does not reach the machine does not end and does not start anything behind the user's back: it waits on the machine's
 * one owner of the tries (reach.ts) and only attaches (RemoteDriver.attachOnly). Against a fake ssh and a fake holder, on a fake
 * clock for the owner.
 *
 * - ten restored tabs on one dead machine make one try, then wait, and the machine back attaches each to its own session;
 * - back with the session: attached, no hold and no launch; back without it: Ended where a session ran there, and nothing launched;
 * - a tab that never ran waits too: the machine back, its launch was not made (never Ended), and its own Restart starts it;
 * - a holder whose hold was lost with nothing launched in it is not attached to: Ended or Launch not made, and the user's Restart
 *   ends that holder and starts;
 * - closed, ended or restarted while it waits: it finishes in the same turn, with no ssh started, and a late answer starts nothing;
 * - a machine that answers a start with a refusal of its own, or ssh stopped on its own account, ends the start as it always did.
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
import type { TabStanding } from '../../../src/shared/reach-view'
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

/** One machine and the tabs it keeps. `up`: whether anything on it answers; `bridgeDown`: its execs answer but a link to a holder does not get through; `gone`: sessions it no longer holds; `stray`: holders made by a hold whose link was lost, with nothing launched in them. */
function world(ids: string[]) {
  const holders = new Map(ids.map((id) => [id, holderFor(id)]))
  const state = { up: true, bridgeDown: false, stderr: TIMED_OUT, gone: new Set<string>(), stray: new Set<string>(), holdsAnswered: 0, holdsLost: 0 }
  const down = () => ({ code: 255, stderr: state.stderr })
  const ssh = new FakeSsh({
    answer: (c) => {
      if (!state.up) return down()
      const n = c.values[0]
      if (c.script === 'hold') {
        const [hid, held] = [...holders.entries()].find(([, x]) => c.values.includes(x.sid))!
        let h = held
        // A hold on a session whose holder ended makes a new one, as the helper does (a stray holder that was ended is no longer stray).
        if (h.ended) { state.stray.delete(h.sid); h = holderFor(hid); holders.set(hid, h) }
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
    bridgeCut: () => (state.up && !state.bridgeDown ? undefined : { code: 255, stderr: state.stderr }),
  })
  return { holders, state, ssh }
}

interface Tab { pty: RemoteHelperPty; seen: { exit: number | null; shown: string }; standing: Array<TabStanding | null> }

function tab(w: ReturnType<typeof world>, id: string, reach: ReturnType<typeof testReach>, o: { restored?: boolean; ranBefore?: boolean; replaceKept?: boolean } = {}): Tab {
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const standing: Array<TabStanding | null> = []
  const pty = new RemoteHelperPty({
    appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind: 'until-ended', signals: signals(), log: (m) => logs.push(m), reach,
    ...(o.restored ? { restored: true } : {}), ...(o.ranBefore ? { ranBefore: true } : {}), ...(o.replaceKept ? { replaceKept: true } : {}),
    onStanding: (s) => { standing.push(s) },
  })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen, standing }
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
const last = (t: Tab) => t.standing.at(-1) ?? null

/** Tabs that ran on the machine and were let go of (a quit): their sessions stay there, kept. */
async function ranAndLetGo(w: ReturnType<typeof world>, ids: string[], reach: ReturnType<typeof testReach>): Promise<void> {
  const tabs = ids.map((id) => tab(w, id, reach))
  for (const id of ids) await until(`${id} attached`, () => w.holders.get(id)!.attached !== null)
  for (const t of tabs) t.pty.kill()
  await new Promise((r) => setTimeout(r, 100))
}

describe('a start that does not reach its machine waits, and only attaches', () => {
  it('ten restored tabs on one dead machine make one look between them, wait, and are attached to their own sessions when it answers: nothing is started', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `start-ten-${i}`)
    const w = world(ids)
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    await ranAndLetGo(w, ids, reach)
    const holds = count(w, 'hold')
    const lists = count(w, 'list')
    const launched = ids.map((id) => launches(w.holders.get(id)!))
    // The app is restarted with the machine silent.
    w.state.up = false
    const tabs = ids.map((id) => tab(w, id, reach, { restored: true, ranBefore: true }))
    await until('all wait', () => tabs.every((t) => last(t) === 'waiting'))
    // One look, not ten tries: the owner's list went out once for all of them (the tabs joined it), then the first tab that waits made its
    // own first attach (the machine's first try, reach.ts): two lists in all, never one for each tab; and no hold exec at all went out.
    expect(count(w, 'list') - lists).toBeLessThanOrEqual(2)
    expect(count(w, 'hold') - holds).toBe(0)
    await tickOwner(clock, 0)
    await tickOwner(clock, 20 * S)
    expect(count(w, 'hold') - holds).toBe(0)
    for (const t of tabs) expect(t.seen.exit).toBeNull()
    // The machine answers: each is attached to its own session. No hold, no launch.
    w.state.up = true
    for (let i = 0; i < 40 && ids.some((id) => w.holders.get(id)!.attached === null); i++) await tickOwner(clock, 5 * S)
    for (const id of ids) await until(`${id} attached again`, () => w.holders.get(id)!.attached !== null)
    expect(count(w, 'hold') - holds).toBe(0)
    expect(ids.map((id) => launches(w.holders.get(id)!))).toEqual(launched)
    for (const t of tabs) { expect(last(t)).toBeNull(); expect(t.seen.exit).toBeNull() }
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    for (const t of tabs) t.pty.kill()
  })

  it('back without its session, where a session ran there: Ended, and nothing is launched or held', async () => {
    const id = 'start-ended'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    await ranAndLetGo(w, [id], reach)
    const holder = w.holders.get(id)!
    const holds = count(w, 'hold')
    const launched = launches(holder)
    w.state.up = false
    const t = tab(w, id, reach, { restored: true, ranBefore: true })
    await until('waits', () => last(t) === 'waiting')
    // The machine is back and its session is gone there.
    w.state.up = true
    w.state.gone.add(id)
    for (let i = 0; i < 40 && last(t) === 'waiting'; i++) await tickOwner(clock, 5 * S)
    await until('ended', () => last(t) === 'ended')
    expect(t.standing).toEqual(['waiting', 'ended'])
    // No hold exec at all: its first try was a look, and the rest only lists and attaches.
    expect(count(w, 'hold') - holds).toBe(0)
    expect(launches(holder)).toBe(launched)
    expect(t.seen.shown).toContain('is over')
    expect(t.seen.shown).toContain('Restart')
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('a tab that never ran waits too: the machine back, its launch was not made (never Ended), nothing is launched, and its Restart starts it', async () => {
    const id = 'start-never'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('waits', () => last(t) === 'waiting')
    expect(count(w, 'hold')).toBe(1)
    w.state.up = true
    for (let i = 0; i < 40 && last(t) === 'waiting'; i++) await tickOwner(clock, 5 * S)
    await until('launch not made', () => last(t) === 'notMade')
    expect(t.standing).toEqual(['waiting', 'notMade'])
    expect(t.standing).not.toContain('ended')
    expect(launches(holder)).toBe(0)
    expect(count(w, 'hold')).toBe(1)
    expect(t.seen.shown).toContain('Restart')
    // Its own Restart: a new start, which holds and launches as a start does.
    const again = tab(w, id, reach)
    await until('started', () => holder.attached !== null)
    expect(launches(holder)).toBe(1)
    expect(count(w, 'hold')).toBe(2)
    again.pty.kill()
  })

  it('a hold whose link was lost with nothing launched is not attached to: Ended or Launch not made, and the user\'s Restart ends that holder and starts', async () => {
    const id = 'start-stray'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const holder = w.holders.get(id)!
    // The hold made its holder, and the link was lost before its answer: the machine holds a holder with nothing launched in it.
    w.state.up = false
    const t = tab(w, id, reach)
    await until('waits', () => last(t) === 'waiting')
    w.state.stray.add(holder.sid)
    w.state.up = true
    for (let i = 0; i < 40 && last(t) === 'waiting'; i++) await tickOwner(clock, 5 * S)
    await until('settled', () => last(t) === 'notMade' || last(t) === 'ended')
    expect(launches(holder)).toBe(0)
    expect(holder.attached).toBeNull()
    expect(holder.endsAsked).toBe(0)
    // Restart: the user's own start ends the holder left there (it is still there for the Restart to find), and starts.
    const again = tab(w, id, reach, { replaceKept: true })
    await until('started', () => w.holders.get(id)!.attached !== null)
    expect(holder.endsAsked).toBe(1)
    expect(holder.ended).toBe(true)
    const fresh = w.holders.get(id)!
    expect(fresh).not.toBe(holder)
    expect(launches(fresh)).toBe(1)
    again.pty.kill()
  })
})

describe('a start that adopts a session its machine keeps waits when its first attach does not get through', () => {
  it('a restored tab whose hold finds its session kept, and whose first attach times out, waits (no exit, no note) and attaches to the SAME holder when it can: nothing is launched', async () => {
    const id = 'start-adopt'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const holder = w.holders.get(id)!
    await ranAndLetGo(w, [id], reach)
    expect(launches(holder)).toBe(1)
    const holdsBefore = count(w, 'hold')
    w.state.bridgeDown = true
    const t = tab(w, id, reach, { restored: true })
    await until('waits', () => last(t) === 'waiting' || t.seen.exit !== null)
    expect(t.seen.exit).toBeNull()
    expect(last(t)).toBe('waiting')
    expect(t.seen.shown).not.toContain('could not start')
    w.state.bridgeDown = false
    for (let i = 0; i < 40 && holder.attached === null; i++) await tickOwner(clock, 5 * S)
    await until('attached', () => holder.attached !== null)
    expect(t.seen.exit).toBeNull()
    expect(launches(holder)).toBe(1)
    expect(count(w, 'hold') - holdsBefore).toBeLessThanOrEqual(1)
    t.pty.kill()
  })
})

describe('leaving while a start waits', () => {
  it('close, End and Restart each finish in the same turn with the machine silent, start no ssh, and a late answer starts nothing', async () => {
    const w = world(['start-close', 'start-end', 'start-restart'])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    const closed = tab(w, 'start-close', reach)
    const ended = tab(w, 'start-end', reach)
    const restarted = tab(w, 'start-restart', reach)
    await until('all wait', () => [closed, ended, restarted].every((t) => last(t) === 'waiting'))
    const calls = w.ssh.calls.length
    closed.pty.kill()
    const endAnswer = ended.pty.end()
    restarted.pty.kill()
    await Promise.resolve()
    const answer = await Promise.race([endAnswer, new Promise<'late'>((r) => setTimeout(() => r('late'), 500))])
    expect(answer).not.toBe('late')
    expect(answer).toMatchObject({ ok: false })
    await until('exits', () => [closed, ended, restarted].every((t) => t.seen.exit !== null))
    expect(w.ssh.calls.length).toBe(calls)
    expect([closed, ended, restarted].map(last)).toEqual([null, null, null])
    // The machine answers late: nothing attaches, nothing starts.
    w.state.up = true
    await tickOwner(clock, 10 * S)
    await tickOwner(clock, 60 * S)
    for (const id of ['start-close', 'start-end', 'start-restart']) {
      expect(w.holders.get(id)!.attached).toBeNull()
      expect(launches(w.holders.get(id)!)).toBe(0)
    }
    expect(w.ssh.calls.length).toBe(calls)
    expect(count(w, 'hold')).toBe(3)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('a restored tab closed while its machine\'s shared first look is out starts nothing and does not hold the others back', async () => {
    const ids = ['start-gate-a', 'start-gate-b']
    const w = world(ids)
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    const a = tab(w, ids[0], reach, { restored: true })
    const b = tab(w, ids[1], reach, { restored: true })
    b.pty.kill()
    await until('a waits', () => last(a) === 'waiting')
    await until('b ends', () => b.seen.exit !== null)
    expect(count(w, 'hold')).toBe(0)
    expect(launches(w.holders.get(ids[1])!)).toBe(0)
    a.pty.kill()
    await until('a ends', () => a.seen.exit !== null)
  })
})

describe('what a start that waits does not do', () => {
  it('ssh that stopped on its own account (a refused sign-in) ends the start as it always did: no wait, nothing in the lists', async () => {
    const id = 'start-final'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    w.state.stderr = 'dev@pi.lan: Permission denied (publickey).\r\n'
    const t = tab(w, id, reach)
    await until('ends', () => t.seen.exit !== null)
    expect(t.standing).toEqual([])
    expect(count(w, 'hold')).toBe(1)
  })

  it('a tab that is not kept starts as it did: a start that does not reach its machine ends, and waits for nothing', async () => {
    const id = 'start-away'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    w.state.up = false
    const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
    const standing: Array<TabStanding | null> = []
    const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind: 'away', signals: signals(), log: (m) => logs.push(m), reach, onStanding: (s) => { standing.push(s) } })
    let exit: number | null = null
    pty.onExit((e) => { exit = e.exitCode })
    await until('ends', () => exit !== null)
    expect(standing).toEqual([])
    expect(count(w, 'hold')).toBe(1)
    expect(reach.snapshot()).toMatchObject({ waiters: 0 })
    void MIN
  })
})
