/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): a tab whose session its machine keeps (SSH Persistent, kept until it is ended)
 * waits on the machine's one owner of the tries (src/main/remote-helper/reach.ts) when its link drops, instead of ending
 * after its own 95 s. Against a fake ssh and a fake holder; the owner's clock is a fake one (nothing waits for real, but the
 * fake ssh's own I/O is real, a few milliseconds each).
 *
 * - the quick tries over, the tab stays and stands as waiting (main's view, PR 3: it says no `gaveup` of itself), and is attached again by itself when its
 *   machine answers (`back`); nothing is started: no hold, no launch;
 * - its session gone from the machine's list ends it as it always did (the session is over there);
 * - ten tabs on one dead machine make one try, not ten: one list for each try, one attach of a tab's own;
 * - a final answer (a refused sign-in) ends the tab at once and no try follows by itself, however long;
 * - a tab closed while it waits ends its wait and leaves nothing armed, and so does an End: neither hangs on a silent machine;
 * - a session another connection took never waits on the owner (it is Disconnected, as it was);
 * - no pty:heldLink is ever said for a far tab: its link is the owner's word (pty:linkRetry), never this computer's.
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
import { REACH_SCHEDULE } from '../../../src/main/remote-helper/reach'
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
const HOUR = 60 * MIN
const TIMED_OUT = 'ssh: connect to host pi.lan port 22: Connection timed out\r\n'

let store = ''
let logs: string[] = []
beforeEach(() => { store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-reach-')); logs = [] })
afterEach(() => { setLinkRetryNotice(undefined); setHeldLinkNotice(undefined); fs.rmSync(store, { recursive: true, force: true }) })

function signals() {
  const endings: Array<[string, boolean]> = []
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: (_id: string, _line: RemoteStatusLine) => {},
    event: (_id: string, _e: HookEventFrame) => {},
    serve: () => true,
    ended: (id, runsOn) => { endings.push([id, runsOn === true]) },
    account: () => {},
    started: () => {},
  }
  return { deps, endings }
}

function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

function linuxRecord(h: FakeHolder): Record<string, unknown> {
  return { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
}

/** One machine and the tabs it keeps; `state.up` is whether anything on it answers, `state.gone` the sessions it no longer holds. */
function world(ids: string[]) {
  const holders = new Map(ids.map((id) => [id, holderFor(id)]))
  const state = { up: true, stderr: TIMED_OUT, gone: new Set<string>() }
  const down = () => ({ code: 255, stderr: state.stderr })
  const ssh = new FakeSsh({
    answer: (c) => {
      if (!state.up) return down()
      const n = c.values[0]
      if (c.script === 'hold') {
        const h = [...holders.values()].find((x) => c.values.includes(x.sid))!
        if (h.launch && !h.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(h))}\n` }
      }
      if (c.script === 'list') {
        const sessions = [...holders.entries()].filter(([id, h]) => h.launch && !h.ended && !state.gone.has(id)).map(([, h]) => linuxRecord(h))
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

/** A tab on the world's machine, kept until it is ended, waiting on `reach`. */
function tab(w: ReturnType<typeof world>, id: string, reach: ReturnType<typeof testReach>) {
  const s = signals()
  const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
  const standing: Array<string | null> = []
  const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: w.ssh, spec, kind: 'until-ended', signals: s.deps, log: (m) => logs.push(m), reach, onStanding: (x) => { standing.push(x) } })
  const seen = { exit: null as number | null, shown: '' }
  pty.onData((d) => { seen.shown += d })
  pty.onExit((e) => { seen.exit = e.exitCode })
  return { pty, seen, signals: s, standing }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function tick(clock: FakeClock, ms: number, _step = 0): Promise<void> { await tickOwner(clock, ms) }

const launches = (h: FakeHolder) => h.requests.filter((r) => r.t === 'term.launch').length
const count = (w: ReturnType<typeof world>, script: string) => w.ssh.calls.filter((c) => c.script === script).length

function words(id: string): string[] {
  const out: string[] = []
  setLinkRetryNotice((sid, word) => { if (sid === id) out.push(word) })
  return out
}

describe('a tab its machine keeps waits on the machine\'s one owner of the tries', () => {
  it('past the quick tries it stays, stands as waiting, says no Disconnected, and attaches again by itself when its machine answers: nothing is started', async () => {
    const id = 'reach-stays'
    const said = words(id)
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    const holds = count(w, 'hold')
    const launched = launches(holder)
    // The link drops and the machine answers nothing.
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 94 * S, 1 * S)
    expect(said).toEqual(['retrying'])
    await tick(clock, 2 * S, 1 * S)
    // It stands as waiting for its machine (main's view says so), and says no `gaveup`: Disconnected with a Reconnect that restarts is gone.
    expect(said).toEqual(['retrying'])
    expect(t.standing.at(-1)).toBe('waiting')
    // Two hours of silence: it waits, says nothing more, and ends nothing.
    await tick(clock, 2 * HOUR, 5 * MIN)
    expect(said.filter((x) => x === 'gaveup')).toHaveLength(0)
    expect(t.seen.exit).toBeNull()
    expect(holder.endsAsked).toBe(0)
    // The machine answers: its next try attaches it, on the holder it has.
    w.state.up = true
    await tick(clock, 6 * MIN, 1 * MIN)
    await until('attached again', () => holder.attached !== null)
    expect(said.at(-1)).toBe('back')
    expect(t.seen.exit).toBeNull()
    expect(t.seen.shown).not.toContain('no longer attached')
    // Nothing was started by it: no new hold, no new launch.
    expect(count(w, 'hold')).toBe(holds)
    expect(launches(holder)).toBe(launched)
    expect(w.ssh.scripts()).not.toContain('unsession')
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    t.pty.kill()
  })

  it('a drop soon after a long outage ended is told like the first: the tab says it waits, and what is typed meanwhile is kept to 1 MB', async () => {
    const id = 'reach-cap'
    const said = words(id)
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 200 * S)
    expect(said).toEqual(['retrying'])
    // The machine is back, the tab attached; 10 s later the link drops again.
    w.state.up = true
    for (let i = 0; i < 40 && holder.attached === null; i++) await tick(clock, 5 * S)
    await until('attached again', () => holder.attached !== null)
    await tick(clock, 10 * S)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 2 * HOUR)
    expect(said.slice(-2)).toEqual(['back', 'retrying'])
    expect(t.standing.at(-1)).toBe('waiting')
    expect(t.seen.exit).toBeNull()
    // Four megabytes typed while it waits: a megabyte is kept, the rest is dropped, as for a tab whose link is off.
    const typedBefore = holder.input.reduce((n, b) => n + b.length, 0)
    for (let i = 0; i < 40; i++) t.pty.write('x'.repeat(100_000))
    w.state.up = true
    await tick(clock, 6 * MIN)
    await until('attached once more', () => holder.attached !== null)
    await new Promise((r) => setTimeout(r, 400))
    const typed = holder.input.reduce((n, b) => n + b.length, 0) - typedBefore
    expect(typed).toBeGreaterThan(0)
    expect(typed).toBeLessThanOrEqual(1024 * 1024)
    t.pty.kill()
  })

  it('a tab\'s first attach lets go of the machine\'s answer: the list asked for after it is a new look, and names the session', async () => {
    const id = 'reach-start'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    // The machine's list is asked for: no session yet. The answer is kept for 10 s.
    const before = await reach.ask(MACHINE.did)
    expect(before?.listing.ok && before.listing.sessions.length).toBe(0)
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    const after = await reach.ask(MACHINE.did)
    expect(after?.listing.ok && after.listing.sessions.length).toBe(1)
    t.pty.kill()
  })

  it('a link that came up to the machine meanwhile (another tab\'s start) adds one try: the tab that waits is attached at once, not at the next scheduled try', async () => {
    const a = 'reach-linked-a'
    const b = 'reach-linked-b'
    const w = world([a, b])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const ta = tab(w, a, reach)
    const holderA = w.holders.get(a)!
    await until('attached', () => holderA.attached !== null)
    w.state.up = false
    holderA.attached!.close()
    await tick(clock, 0)
    // Past the quick tries: the next scheduled try is 55 s away.
    await tick(clock, 100 * S)
    expect(ta.seen.exit).toBeNull()
    w.state.up = true
    const tb = tab(w, b, reach)
    await until('the second tab attached', () => w.holders.get(b)!.attached !== null)
    await tick(clock, 5 * S)
    await until('the tab that waited attached again', () => holderA.attached !== null)
    expect(ta.seen.exit).toBeNull()
    ta.pty.kill()
    tb.pty.kill()
  })

  it('its session gone from the machine\'s list ends it as it always did: the session is over there, and nothing is started', async () => {
    const id = 'reach-gone'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    const holds = count(w, 'hold')
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 20 * S, 1 * S)
    expect(t.seen.exit).toBeNull()
    // The machine is back, and its list holds no such session.
    w.state.up = true
    w.state.gone.add(id)
    await tick(clock, 40 * S, 1 * S)
    await until('the tab ended', () => t.seen.exit !== null)
    expect(t.seen.shown).toContain(`[This tab's session on pi.lan is over: no session helper holds it there any more`)
    expect(count(w, 'hold')).toBe(holds)
    expect(launches(holder)).toBe(1)
    await until('the tab\'s end told', () => t.signals.endings.length > 0)
    expect(t.signals.endings).toEqual([[id, false]])
  })

  it('ten tabs on one dead machine make one try at a time: one list for each try, one attach of a tab\'s own, not ten', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `reach-ten-${i}`)
    const w = world(ids)
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const tabs = ids.map((id) => tab(w, id, reach))
    await until('all attached', () => ids.every((id) => w.holders.get(id)!.attached !== null))
    const bridges = count(w, 'bridge')
    const lists = count(w, 'list')
    w.state.up = false
    for (const id of ids) w.holders.get(id)!.attached!.close()
    await tick(clock, 0)
    await tick(clock, 96 * S, 1 * S)
    // The first try is the first tab's own attach; the others wait for its result. Then the owner's tries are lists.
    expect(count(w, 'bridge') - bridges).toBeLessThanOrEqual(1)
    expect(count(w, 'list') - lists).toBe(7)
    // The machine answers: each tab attaches once, in turn, with no further list.
    w.state.up = true
    await tick(clock, 70 * S, 1 * S)
    await until('all attached again', () => ids.every((id) => w.holders.get(id)!.attached !== null))
    expect(tabs.every((x) => x.seen.exit === null)).toBe(true)
    expect(count(w, 'bridge') - bridges).toBeLessThanOrEqual(1 + 10)
    expect(count(w, 'hold')).toBe(10)
    for (const x of tabs) x.pty.kill()
  })

  it('a refused sign-in parks the tab (it does not exit), and no try follows by itself, however long; a press goes on, and the machine back, it attaches to the same holder', async () => {
    const id = 'reach-final'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    w.state.stderr = 'dev@pi.lan: Permission denied (publickey).\r\n'
    holder.attached!.close()
    await tick(clock, 0)
    await until('the machine needs a Check', () => reach.stateOf(MACHINE.did)?.mode === 'needs-check')
    const execs = w.ssh.calls.length
    await tick(clock, 12 * HOUR, 30 * MIN)
    // The tab stays (its terminal did not exit) and nothing is tried: the wait is parked, with no timer.
    expect(t.seen.exit).toBeNull()
    expect(w.ssh.calls.length).toBe(execs)
    expect(reach.snapshot()).toMatchObject({ waiters: 1, timers: 0 })
    // A press goes on through the owner; still refused, it parks again with no tries by itself.
    reach.press(MACHINE.did)
    await tick(clock, 30 * S, 1 * S)
    expect(reach.stateOf(MACHINE.did)?.mode).toBe('needs-check')
    expect(t.seen.exit).toBeNull()
    // The machine back, a press: the same holder is attached to.
    w.state.up = true
    w.state.stderr = ''
    reach.press(MACHINE.did)
    await tick(clock, 70 * S, 1 * S)
    await until('attached again', () => holder.attached !== null)
    expect(t.seen.exit).toBeNull()
    expect(count(w, 'hold')).toBe(1)
    t.pty.kill()
  })

  it('a tab closed while it waits ends its wait, and nothing stays armed', async () => {
    const id = 'reach-closed'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 120 * S, 1 * S)
    expect(reach.snapshot().waiters).toBe(1)
    t.pty.kill()
    await until('the tab ended', () => t.seen.exit !== null)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
    const execs = w.ssh.calls.length
    await tick(clock, 2 * HOUR, 10 * MIN)
    expect(w.ssh.calls.length).toBe(execs)
    expect(holder.endsAsked).toBe(0)
  })

  it('a machine removed while it waits ends the wait with a line of its own that says that and nothing else', async () => {
    const id = 'reach-removed'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 120 * S, 1 * S)
    expect(reach.snapshot().waiters).toBe(1)
    reach.forget(MACHINE.did)
    await until('the tab ended', () => t.seen.exit !== null)
    expect(t.seen.shown).toContain('[pi.lan was removed while this tab waited for it.]')
    // None of what is true of the other ends: it is not "no longer attached", there is no Reconnect and no Machines page to list it.
    expect(t.seen.shown).not.toContain('no longer attached')
    expect(t.seen.shown).not.toContain('Reconnect')
    expect(t.seen.shown).not.toContain('Machines page')
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
  })

  it('an End while it waits ends the wait at once, does not hang on a silent machine, and leaves nothing armed', async () => {
    const id = 'reach-end'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 120 * S)
    expect(reach.snapshot().waiters).toBe(1)
    const answer = await Promise.race([t.pty.end(), new Promise<string>((r) => setTimeout(() => r('hung'), 4000))])
    expect(answer).not.toBe('hung')
    await until('the tab ended', () => t.seen.exit !== null)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
    const execs = w.ssh.calls.length
    await tick(clock, 2 * HOUR, 10 * MIN)
    expect(w.ssh.calls.length).toBe(execs)
  })

  it('a session another connection took never waits on the owner: the tab stays as taken, and nothing is asked of the machine', async () => {
    const id = 'reach-taken'
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    const lists = count(w, 'list')
    holder.attached!.sendJson({ t: 'error', code: 'replaced', text: 'a newer connection attached to this terminal' })
    holder.attached!.close()
    await until('the tab stands as taken', () => t.standing.at(-1) === 'taken')
    // 2.1.3-beta.42 (PR 3): the terminal STAYS (a press attaches it to the same holder in place), the sentence of its own is gone, and the machine is asked nothing.
    expect(t.seen.exit).toBeNull()
    expect(t.seen.shown).not.toContain('no longer attached')
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
    await tick(clock, 10 * MIN, 1 * MIN)
    expect(count(w, 'list')).toBe(lists)
  })

  it('no pty:heldLink is ever said for a far tab through a whole drop, a wait past the quick tries, and the attach again', async () => {
    const id = 'reach-heldlink'
    const said: string[] = []
    setHeldLinkNotice((sid, link) => { said.push(`${sid}:${link}`) })
    const w = world([id])
    const clock = new FakeClock()
    const reach = testReach({ runner: w.ssh, machine: MACHINE, installId: INSTALL, clock, log: (m) => logs.push(m) })
    const t = tab(w, id, reach)
    const holder = w.holders.get(id)!
    await until('attached', () => holder.attached !== null)
    w.state.up = false
    holder.attached!.close()
    await tick(clock, 0)
    await tick(clock, 200 * S)
    w.state.up = true
    for (let i = 0; i < 40 && holder.attached === null; i++) await tick(clock, 5 * S)
    await until('attached again', () => holder.attached !== null)
    expect(said).toEqual([])
    t.pty.kill()
  })

  it('keeps the real schedule: the first tries 1, 2, 4, 8, 16, 32 and 32 s after the first attach failed', () => {
    expect(REACH_SCHEDULE.quickMs).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 32000])
  })
})
