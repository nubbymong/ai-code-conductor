/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the one owner of trying a machine again (src/main/remote-helper/reach.ts), on a
 * fake clock. Nothing here waits for real time: the clock, the one timer, the look and every attempt are the test's.
 *
 * What it must catch: a try for each tab instead of one for the machine; a schedule that drifts; a try that outlives
 * its reason (a tab closed, a machine removed); a late answer that settles a wait it was not for; a session called
 * ended by a look that began before the wait or before the session ran; a wake counted twice or never; a clock set
 * back that stretches a wait; a refused sign-in tried again; a reading that stays lost tried at a steady rate for ever.
 */
import { describe, it, expect } from 'vitest'
import { createReach, addressSignature, ReachLeft, REACH_SCHEDULE, type Reach, type ReachDeps } from '../../../src/main/remote-helper/reach'
import { FakeClock, fakeLook, fakeWaiter, helperDidNotRun, holder, listedWith, notReached, settle, type FakeMachine, type FakeWaiter, type LookCounter } from './reach-fixtures'

const S = 1000
const MIN = 60 * S
const HOUR = 60 * MIN

interface Rig {
  clock: FakeClock
  reach: Reach
  counter: LookCounter
  logs: string[]
  givenUp: string[]
  reached: string[]
  machines: Record<string, FakeMachine>
  addresses: { value: string; next?: () => string }
  front: { id: string | null }
}

function rig(machines: Record<string, FakeMachine>, o: Partial<ReachDeps> = {}): Rig {
  const clock = new FakeClock()
  const { look, counter } = fakeLook(clock, machines)
  const logs: string[] = []
  const givenUp: string[] = []
  const reached: string[] = []
  const addresses = { value: 'a' } as Rig['addresses']
  const front = { id: null as string | null }
  const reach = createReach({
    clock,
    look,
    addresses: () => (addresses.next ? addresses.next() : addresses.value),
    front: () => front.id,
    label: (did) => `host-${did}`,
    givenUp: (did) => { givenUp.push(did) },
    reached: (did) => { reached.push(did) },
    log: (m) => { logs.push(m) },
    ...o,
  })
  return { clock, reach, counter, logs, givenUp, reached, machines, addresses, front }
}

const silent = (lookMs = 0): FakeMachine => ({ answer: () => notReached('silent'), lookMs })
const machineLost = { kind: 'machine', how: 'silent' } as const

/** What a tab's wait settled with, once it has. */
function track<T>(p: Promise<T>): { state: 'pending' | 'resolved' | 'rejected'; value?: T; error?: unknown } {
  const t: { state: 'pending' | 'resolved' | 'rejected'; value?: T; error?: unknown } = { state: 'pending' }
  p.then((v) => { t.state = 'resolved'; t.value = v }, (e: unknown) => { t.state = 'rejected'; t.error = e })
  return t
}

/** The quick part's looks, in ms after the first failed try, with each wait counted from the end of the try before it. */
const QUICK = (() => { let t = 0; return [1, 2, 4, 8, 16, 32, 32].map((s) => (t += s * S)) })()

describe('the schedule', () => {
  it('is 1, 2, 4, 8, 16, 32 and 32 s, then 15 tries a minute apart, then one every 5 minutes, counted from the end of each try', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t0 = r.clock.t
    track(r.reach.wait(w))
    await settle()
    expect(w.attempts).toEqual([t0])
    await r.clock.advance(3 * HOUR)
    const at = r.counter.starts.map((t) => t - t0)
    expect(at.slice(0, 7)).toEqual(QUICK)
    // The minute part: 15 tries, 60 s apart (the 7th quick look ended at 95 s).
    const minute = Array.from({ length: 15 }, (_, i) => QUICK[6] + (i + 1) * MIN)
    expect(at.slice(7, 22)).toEqual(minute)
    // Then 5 minutes apart for as long as something waits.
    expect(at[22]).toBe(minute[14] + 5 * MIN)
    expect(at[23]).toBe(minute[14] + 10 * MIN)
    expect(at.length).toBe(7 + 15 + Math.floor((3 * HOUR - minute[14]) / (5 * MIN)))
  })

  it('counts each wait from the END of the try, so a look that takes 8 s moves the next one by 8 s', async () => {
    const r = rig({ m: silent(8 * S) })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t0 = r.clock.t
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(64 * S)
    // Looks start at 1 s, then 1 + 8 + 2 = 11 s, then 11 + 8 + 4 = 23 s, then 23 + 8 + 8 = 39 s, then 39 + 8 + 16 = 63 s.
    expect(r.counter.starts.map((t) => t - t0)).toEqual([1 * S, 11 * S, 23 * S, 39 * S, 63 * S])
  })

  it('says the quick tries are over once, to a kept tab, and tells the Services card once', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(94 * S)
    expect(w.slowedCount).toBe(0)
    expect(r.givenUp).toEqual([])
    await r.clock.advance(2 * S)
    expect(w.slowedCount).toBe(1)
    expect(r.givenUp).toEqual(['m'])
    await r.clock.advance(HOUR)
    expect(w.slowedCount).toBe(1)
    expect(r.givenUp).toEqual(['m'])
  })
})

describe('one try for the machine, however many tabs wait', () => {
  it('ten tabs on one dead machine make one try at a time: the first tab\'s own attach is the first, the nine wait for its result', async () => {
    const r = rig({ m: silent() })
    const tabs: FakeWaiter[] = Array.from({ length: 10 }, (_, i) => fakeWaiter(r.clock, { id: `tab-${i}`, did: 'm', script: i === 0 ? [machineLost] : [] }))
    for (const t of tabs) track(r.reach.wait(t))
    await settle()
    expect(tabs[0].attempts.length).toBe(1)
    for (const t of tabs.slice(1)) expect(t.attempts.length).toBe(0)
    await r.clock.advance(95 * S)
    expect(r.counter.starts.length).toBe(7)
    expect(r.counter.maxInFlight).toBe(1)
    for (const t of tabs.slice(1)) expect(t.attempts.length).toBe(0)
  })

  it('a second asker joins the look in flight, and an answer less than 10 s old is given again, never to a press', async () => {
    const r = rig({ m: { answer: () => listedWith([]), lookMs: 3 * S } })
    const a = r.reach.ask('m')
    const b = r.reach.ask('m')
    await r.clock.advance(3 * S)
    const [x, y] = await Promise.all([a, b])
    expect(r.counter.starts.length).toBe(1)
    expect(x).toBe(y)
    // 5 s later: the same answer, no new look.
    await r.clock.advance(5 * S)
    const c = r.reach.ask('m')
    await settle()
    expect(r.counter.starts.length).toBe(1)
    expect(await c).toBe(x)
    // Past 10 s from the end of the look: a new look.
    await r.clock.advance(6 * S)
    const d = r.reach.ask('m')
    await r.clock.advance(3 * S)
    await d
    expect(r.counter.starts.length).toBe(2)
  })

  it('an asker\'s look settles the tabs that wait, as a timed one does', async () => {
    const m = silent()
    const r = rig({ m })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    // The machine is back; the page asks before the owner's own next try.
    m.answer = () => listedWith([holder('rmS1')])
    await r.reach.ask('m')
    await settle()
    expect(t.state).toBe('resolved')
    expect(r.counter.starts.length).toBe(1)
  })

  it('a machine that is up is looked at only when somebody asks: no timer exists while nothing is out', async () => {
    const r = rig({ m: { answer: () => listedWith([]), lookMs: 0 } })
    expect(r.clock.armed).toBe(0)
    await r.reach.ask('m')
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(1)
    expect(r.clock.armed).toBe(0)
    // A tab whose own attach works is no outage at all.
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm' })
    const t = track(r.reach.wait(w))
    await settle()
    expect(t.state).toBe('resolved')
    expect(r.clock.armed).toBe(0)
    expect(r.reach.stateOf('m')?.mode).toBe('up')
  })
})

describe('an asker\'s look beside a round', () => {
  /** Counts the attaches open at once, over every tab of a test. */
  function counting() {
    const c = { running: 0, most: 0 }
    return { c, observe: (_w: FakeWaiter, phase: 'start' | 'end') => { c.running += phase === 'start' ? 1 : -1; c.most = Math.max(c.most, c.running) } }
  }

  it('a list asked for during the first tab\'s own attach answers its asker and starts no second attach of that tab', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('rmA')]), lookMs: 1 * S }
    const r = rig({ m })
    const { c, observe } = counting()
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 5 * S, observe })
    const ta = track(r.reach.wait(a))
    await settle()
    const asked = r.reach.ask('m')
    await r.clock.advance(30 * S)
    expect(await asked).not.toBeNull()
    expect(ta.state).toBe('resolved')
    expect(a.attempts.length).toBe(1)
    expect(a.discarded.length).toBe(0)
    expect(c.most).toBe(1)
  })

  it('a list asked for 12 s into a round of ten tabs (2 s an attach) starts no second round: one attach at a time, each tab attached once', async () => {
    const m = silent()
    const r = rig({ m })
    const { c, observe } = counting()
    const ids = Array.from({ length: 10 }, (_, i) => `t${i}`)
    const ws = ids.map((id, i) => fakeWaiter(r.clock, { id, did: 'm', sid: `rm${id}`, attemptMs: 2 * S, script: i === 0 ? [machineLost] : [], observe }))
    const ts = ws.map((w) => track(r.reach.wait(w)))
    await r.clock.advance(2 * S)
    m.answer = () => listedWith(ids.map((id) => holder(`rm${id}`)))
    await r.clock.advance(13 * S)
    const asked = r.reach.ask('m')
    await r.clock.advance(60 * S)
    expect(await asked).not.toBeNull()
    expect(ts.map((t) => t.state)).toEqual(Array(10).fill('resolved'))
    expect(ws.map((w) => w.attempts.length)).toEqual([2, ...Array(9).fill(1)])
    expect(ws.map((w) => w.discarded.length)).toEqual(Array(10).fill(0))
    expect(c.most).toBe(1)
  })
})

describe('what the app did to a machine makes the answer kept for askers old (stale)', () => {
  it('an answer let go of is not given again: the next ask is a new look', async () => {
    const r = rig({ m: { answer: () => listedWith([]), lookMs: 0 } })
    await r.reach.ask('m')
    r.reach.stale('m')
    await r.reach.ask('m')
    expect(r.counter.starts.length).toBe(2)
    // An answer not let go of is given again, as it was.
    await r.reach.ask('m')
    expect(r.counter.starts.length).toBe(2)
  })

  it('a look in flight when the machine changed answers the askers that joined it, and not the one that comes after: that one looks itself', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('rmA')]), lookMs: 5 * S }
    const r = rig({ m })
    const first = r.reach.ask('m')
    await r.clock.advance(1 * S)
    m.answer = () => listedWith([])
    r.reach.stale('m')
    const second = r.reach.ask('m')
    await r.clock.advance(10 * S)
    const a = await first
    const b = await second
    expect(a?.listing.ok && a.listing.sessions.length).toBe(1)
    expect(b?.listing.ok && b.listing.sessions.length).toBe(0)
    expect(r.counter.starts.length).toBe(2)
    // The older look's answer is not the one kept.
    await r.reach.ask('m')
    expect(r.counter.starts.length).toBe(2)
  })

  it('a machine nobody asked about is nothing to let go of', () => {
    const r = rig({ m: silent() })
    expect(() => r.reach.stale('m')).not.toThrow()
    expect(r.reach.snapshot().entries).toBe(0)
  })
})

describe('attaching, in order, one at a time', () => {
  it('the machine is back and lists them: the tab in front first, then as they dropped, and never two attaches at once', async () => {
    const m = silent()
    const r = rig({ m })
    let running = 0
    let most = 0
    const order: string[] = []
    const observe = (w: FakeWaiter, phase: 'start' | 'end'): void => {
      running += phase === 'start' ? 1 : -1
      most = Math.max(most, running)
      if (phase === 'start') order.push(w.id)
    }
    const tabs = ['a', 'b', 'c', 'd'].map((id, i) => fakeWaiter(r.clock, { id, did: 'm', sid: `rm${id}`, attemptMs: 100, script: i === 0 ? [machineLost] : [], observe }))
    const ts = tabs.map((t) => track(r.reach.wait(t)))
    await r.clock.advance(100)
    expect(order).toEqual(['a'])
    r.front.id = 'c'
    m.answer = () => listedWith(['a', 'b', 'c', 'd'].map((id) => holder(`rm${id}`)))
    await r.clock.advance(5 * S)
    expect(ts.map((t) => t.state)).toEqual(['resolved', 'resolved', 'resolved', 'resolved'])
    // The first attach failed (its own try); the round: the front tab, then the others as they dropped.
    expect(order.slice(1)).toEqual(['c', 'a', 'b', 'd'])
    expect(most).toBe(1)
    expect(r.reached).toEqual(['m'])
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    expect(r.clock.armed).toBe(0)
  })

  it('a kept session listed attaches; one not listed by a look that began after its wait is over (its session ended)', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    const ta = track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(2 * S)
    expect(ta.state).toBe('resolved')
    expect(tb.state).toBe('rejected')
    expect((tb.error as Error).message).toContain('its session is gone')
    // B was never attached again: nothing was tried for a session the machine does not hold.
    expect(b.attempts).toEqual([])
  })

  it('a listed holder with nothing launched in it, or one with an away clock, is not a kept session: it is not attached to', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    const ta = track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    m.answer = () => listedWith([holder('rmA', { child: 'waiting' }), holder('rmB', { untilEnded: false })])
    await r.clock.advance(2 * S)
    expect(ta.state).toBe('rejected')
    expect(tb.state).toBe('rejected')
    expect(a.attempts.length).toBe(1)
    expect(b.attempts.length).toBe(0)
  })

  it('a link that drops again during the round counts as a failed try and ends the round', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost, machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    m.answer = () => listedWith([holder('rmA'), holder('rmB')])
    await r.clock.advance(1 * S)
    // A's attach in the round failed: B was not attached to, and the next try is by the schedule, 2 s after.
    expect(a.attempts.length).toBe(2)
    expect(b.attempts.length).toBe(0)
    expect(tb.state).toBe('pending')
    await r.clock.advance(2 * S)
    expect(tb.state).toBe('resolved')
  })
})

describe('a press, and a link that comes and goes', () => {
  it('a press goes at once and starts the quick part afresh', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(300 * S)
    const before = r.counter.starts.length
    const at = r.clock.t
    r.reach.press('m')
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(before + 1)
    expect(r.counter.starts.at(-1)).toBe(at)
    await r.clock.advance(100 * S)
    expect(r.counter.starts.slice(before).map((t) => t - at)).toEqual([0, ...QUICK])
  })

  it('a link that comes and goes every 20 s stays at the minute step: the next try is a minute away, not a second', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const ta = track(r.reach.wait(a))
    await settle()
    // Out for 200 s: past the quick part, at the minute step (tries at 95, 155 and 215 s).
    await r.clock.advance(200 * S)
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(16 * S)
    expect(ta.state).toBe('resolved')
    // 20 s after it was attached the link drops again, and its own attach does not get through.
    await r.clock.advance(20 * S)
    m.answer = () => notReached('silent')
    const b = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const tb = track(r.reach.wait(b))
    await settle()
    const at = r.clock.t
    const looks = r.counter.starts.length
    await r.clock.advance(59 * S)
    expect(r.counter.starts.length).toBe(looks)
    await r.clock.advance(2 * S)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.counter.starts.at(-1)! - at).toBe(MIN)
    expect(tb.state).toBe('pending')
    // It is past its quick part, and the tab is told so, as a tab that drops into an outage that is on is.
    expect(b.slowedCount).toBe(1)
  })

  it('a blip mended by the tab\'s own attach long after an old outage starts the quick part afresh, not at the old outage\'s step', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    track(r.reach.wait(a))
    await settle()
    // A long outage, mended: the entry remembers the step it had reached.
    await r.clock.advance(3 * HOUR)
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(6 * MIN)
    // A day later a blip: the tab's own attach gets through at once.
    await r.clock.advance(24 * HOUR)
    const b = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA' })
    const tb = track(r.reach.wait(b))
    await settle()
    expect(tb.state).toBe('resolved')
    // Thirty seconds later it drops for real, and its own attach does not get through.
    await r.clock.advance(30 * S)
    m.answer = () => notReached('silent')
    const c = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    track(r.reach.wait(c))
    await settle()
    const at = r.clock.t
    expect(r.reach.stateOf('m')?.nextAt).toBe(at + 1 * S)
    expect(c.slowedCount).toBe(0)
  })

  it('a link that held for a minute starts the quick part afresh at its next drop', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    track(r.reach.wait(a))
    await settle()
    await r.clock.advance(200 * S)
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(16 * S)
    // Attached at 215 s; it holds for 61 s.
    await r.clock.advance(61 * S)
    m.answer = () => notReached('silent')
    const b = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    track(r.reach.wait(b))
    await settle()
    const at = r.clock.t
    const looks = r.counter.starts.length
    await r.clock.advance(1 * S)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.counter.starts.at(-1)! - at).toBe(1 * S)
  })

  it('a tab over its own budget for the minute waits for the schedule at the minute step, and says it waits', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA' })
    const t = track(r.reach.wait(a, { overBudget: true }))
    await settle()
    expect(a.attempts.length).toBe(0)
    expect(a.slowedCount).toBe(1)
    const at = r.clock.t
    await r.clock.advance(59 * S)
    expect(r.counter.starts.length).toBe(0)
    await r.clock.advance(1 * S)
    expect(r.counter.starts.map((x) => x - at)).toEqual([MIN])
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(MIN)
    expect(t.state).toBe('resolved')
  })
})

describe('a change of this computer\'s addresses', () => {
  it('addressSignature: a new temporary IPv6 address in the same 64 bits, an internal one and a link-local one are no change', () => {
    const base = { eth0: [{ address: '192.168.1.5', family: 'IPv4', internal: false }, { address: '2001:db8:1:2:aaaa:bbbb:cccc:dddd', family: 'IPv6', internal: false }] }
    const rotated = { eth0: [{ address: '192.168.1.5', family: 'IPv4', internal: false }, { address: '2001:db8:1:2:1111:2222:3333:4444', family: 'IPv6', internal: false }, { address: 'fe80::1%eth0', family: 'IPv6', internal: false }], lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }
    expect(addressSignature(rotated)).toBe(addressSignature(base))
    expect(addressSignature({ eth0: [{ address: '192.168.1.6', family: 'IPv4', internal: false }] })).not.toBe(addressSignature(base))
    expect(addressSignature({ eth0: [{ address: '2001:db8:1:3::5', family: 'IPv6', internal: false }] })).not.toBe(addressSignature({ eth0: [{ address: '2001:db8:1:2::5', family: 'IPv6', internal: false }] }))
    // Compressed and full forms of one prefix are one address.
    expect(addressSignature({ a: [{ address: '2001:db8::7', family: 'IPv6', internal: false }] })).toBe(addressSignature({ a: [{ address: '2001:0db8:0:0:0:0:0:9', family: 'IPv6', internal: false }] }))
  })

  it('is one try, and neither the step nor the time of the next scheduled try moves', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    // Into the 5-minute part, where the timer fires each minute with nothing due.
    await r.clock.advance(30 * MIN)
    const state = r.reach.stateOf('m')!
    const looks = r.counter.starts.length
    r.addresses.value = 'b'
    // The next firing sees it: one try, once.
    await r.clock.advance(MIN)
    expect(r.counter.starts.length).toBe(looks + 1)
    const after = r.reach.stateOf('m')!
    expect(after.step).toBe(state.step)
    expect(after.nextAt).toBe(state.nextAt)
    await r.clock.advance(3 * MIN)
    // The addresses did not change again: no more extra tries; the scheduled one comes when it was due.
    expect(r.counter.starts.length).toBeLessThanOrEqual(looks + 2)
    expect(r.counter.starts.at(-1)).toBeLessThanOrEqual(state.nextAt!)
  })

  it('a link or a Check that succeeded within 10 s of the last try ended is made once, when the 10 s are over, never dropped', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(30 * MIN)
    const ended = r.counter.starts.at(-1)!
    // Make the last try 'just ended': a scheduled try is due soon; ask for an extra one right after it.
    await r.clock.advance(ended + 5 * MIN - r.clock.t + 3 * S)
    expect(r.clock.t - r.counter.starts.at(-1)!).toBe(3 * S)
    const looks = r.counter.starts.length
    r.reach.linked('m')
    r.reach.linked('m')
    await r.clock.advance(6 * S)
    expect(r.counter.starts.length).toBe(looks)
    await r.clock.advance(1 * S)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.counter.starts.at(-1)! - ended - 5 * MIN).toBe(10 * S - 0)
    // Once: no second try for the second call.
    await r.clock.advance(20 * S)
    expect(r.counter.starts.length).toBe(looks + 1)
  })

  it('addresses that change every 3 s for an hour cost at most 70 tries', async () => {
    const r = rig({ m: silent(8 * S) })
    let n = 0
    r.addresses.next = () => `a${n++}`
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    for (let i = 0; i < 1200; i++) await r.clock.advance(3 * S)
    // The first attach, and every look.
    expect(r.counter.starts.length + 1).toBeLessThanOrEqual(70)
    expect(r.counter.starts.length + 1).toBeGreaterThan(40)
    expect(r.counter.maxInFlight).toBe(1)
  })
})

describe('a wake', () => {
  it('suspend with no resume and the clock 8 hours on: the late firing is one quick round', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(HOUR)
    r.reach.suspend()
    expect(r.clock.armed).toBe(1)
    r.clock.jump(8 * HOUR)
    const at = r.clock.t
    const looks = r.counter.starts.length
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(looks + 1)
    await r.clock.advance(100 * S)
    expect(r.counter.starts.slice(looks).map((t) => t - at)).toEqual([0, ...QUICK])
  })

  it('a resume and the late firing together are one wake, in either order', async () => {
    for (const resumeFirst of [true, false]) {
      const r = rig({ m: silent() })
      const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
      track(r.reach.wait(w))
      await settle()
      await r.clock.advance(HOUR)
      r.reach.suspend()
      r.clock.jump(8 * HOUR)
      const at = r.clock.t
      const looks = r.counter.starts.length
      if (resumeFirst) { r.reach.resume(); await r.clock.advance(0) } else { await r.clock.advance(0); r.reach.resume(); await r.clock.advance(0) }
      await r.clock.advance(100 * S)
      expect(r.counter.starts.slice(looks).map((t) => t - at), resumeFirst ? 'resume first' : 'firing first').toEqual([0, ...QUICK])
    }
  })

  it('suspend aborts the try in flight and leaves the timer, so nothing can stop for good in silence', async () => {
    const r = rig({ m: silent(8 * S) })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S + 2 * S)
    expect(r.counter.inFlight).toBe(1)
    r.reach.suspend()
    await settle()
    expect(r.counter.aborted).toBe(1)
    expect(r.counter.inFlight).toBe(0)
    expect(r.clock.armed).toBe(1)
    // The aborted try's answer settles nobody and counts for nothing: the wake starts the quick part afresh.
    r.reach.resume()
    await r.clock.advance(0)
    expect(r.counter.inFlight).toBe(1)
  })

  it('suspend starts nothing as the PC goes to sleep: the aborted try is not made again at once, the timer stays a minute off, and the resume looks at once', async () => {
    const r = rig({ m: silent(8 * S) })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S + 2 * S)
    expect(r.counter.inFlight).toBe(1)
    const looks = r.counter.starts.length
    r.reach.suspend()
    await settle()
    await r.clock.advance(0)
    // No new ssh as the PC goes to sleep, and the timer is still there: a late firing is the wake if the resume never comes.
    expect(r.counter.starts.length).toBe(looks)
    expect(r.clock.armed).toBe(1)
    expect(r.clock.nextOwnerAt()! - r.clock.t).toBeGreaterThanOrEqual(30 * S)
    // The PC woke: the quick tries afresh, one at once.
    r.clock.jump(8 * HOUR)
    r.reach.resume()
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.counter.inFlight).toBe(1)
  })

  it('a clock set back an hour does not stretch a wait: the next try is at most its step\'s own length away', async () => {
    const r = rig({ m: silent() })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(30 * MIN)
    const looks = r.counter.starts.length
    r.clock.setBack(HOUR)
    const at = r.clock.t
    await r.clock.advance(MIN)
    // The timer fired within the minute; the try that was an hour and more away is at most 5 minutes away.
    await r.clock.advance(5 * MIN)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.counter.starts.at(-1)! - at).toBeLessThanOrEqual(6 * MIN)
  })
})

describe('"not listed" settles a wait only from a look that began after it', () => {
  it('a look at 0 s, the launch at 3 s, the link lost at 6 s, the session runs: attached, never ended', async () => {
    const sessions: ReturnType<typeof holder>[] = []
    const m: FakeMachine = { answer: () => listedWith([...sessions]), lookMs: 10 * S }
    const r = rig({ m })
    // The page asks at 0 s; the look reads the machine as it is then: no session.
    const asked = r.reach.ask('m')
    await r.clock.advance(3 * S)
    // The tab's session is launched at 3 s.
    sessions.push(holder('rmS1'))
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t })
    await r.clock.advance(3 * S)
    // The link is lost at 6 s, and its own attach does not get through.
    const t = track(r.reach.wait(w))
    await r.clock.advance(4 * S)
    await asked
    // The look that began at 0 s did not list it, and says nothing of this wait.
    expect(t.state).toBe('pending')
    await r.clock.advance(30 * S)
    expect(t.state).toBe('resolved')
    expect(w.attached.length).toBe(1)
    // A new look was made at once; no more than that.
    expect(r.counter.starts.length).toBe(2)
  })

  it('"listed" from a look that began before the wait is used', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('rmS1')]), lookMs: 10 * S }
    const r = rig({ m })
    const asked = r.reach.ask('m')
    await r.clock.advance(2 * S)
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t - 60 * S })
    const t = track(r.reach.wait(w))
    await r.clock.advance(10 * S)
    await asked
    await settle()
    expect(t.state).toBe('resolved')
    expect(r.counter.starts.length).toBe(1)
  })

  it('"not listed" from a look that began before the wait is not used either, however long before it the session was launched: a look made after it decides', async () => {
    const sessions: ReturnType<typeof holder>[] = []
    const m: FakeMachine = { answer: () => listedWith([...sessions]), lookMs: 10 * S }
    const r = rig({ m })
    // The page asks at 0 s and the look reads no session; the tab's session runs from a minute before, and its link is lost at 2 s.
    const asked = r.reach.ask('m')
    await r.clock.advance(2 * S)
    sessions.push(holder('rmS1'))
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t - 60 * S })
    const t = track(r.reach.wait(w))
    await r.clock.advance(9 * S)
    await asked
    // The look ended at 10 s and began before the wait: it says nothing of it, and a second one is under way.
    expect(t.state).toBe('pending')
    await r.clock.advance(30 * S)
    expect(t.state).toBe('resolved')
    expect(r.counter.starts.length).toBe(2)
  })

  it('"not listed" from a look that began after the wait and after the launch ends the wait: its session is gone', async () => {
    const m = silent()
    const r = rig({ m })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t - 10 * S })
    const t = track(r.reach.wait(w))
    await settle()
    m.answer = () => listedWith([holder('other')])
    await r.clock.advance(2 * S)
    expect(t.state).toBe('rejected')
    expect((t.error as Error).message).toContain('its session is gone')
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    expect(r.clock.armed).toBe(0)
  })

  it('a clock set back an hour does not make a look "older" than the wait: the machine answers, the session is not listed, and the wait ends in one look', async () => {
    const m = silent()
    const r = rig({ m })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t - HOUR })
    const t = track(r.reach.wait(w))
    await settle()
    await r.clock.advance(5 * MIN)
    r.clock.setBack(HOUR)
    m.lookMs = 1 * S
    m.answer = () => listedWith([])
    const before = r.counter.starts.length
    await r.clock.advance(10 * MIN)
    expect(t.state).toBe('rejected')
    expect(r.counter.starts.length - before).toBeLessThanOrEqual(3)
    expect(r.clock.armed).toBe(0)
  })

  it('an answer asked for again 50 minutes later is a new look when the clock was set back an hour between', async () => {
    const r = rig({ m: { answer: () => listedWith([]), lookMs: 0 } })
    await r.reach.ask('m')
    r.clock.setBack(HOUR)
    await r.clock.advance(50 * MIN)
    await r.reach.ask('m')
    expect(r.counter.starts.length).toBe(2)
  })

  it('a look that is needed again and again (the launch is after every look) waits 10 s between, after the first repeat', async () => {
    const m: FakeMachine = { answer: () => listedWith([]), lookMs: 1 * S }
    const r = rig({ m })
    // A launch time that is after every look this wait will ever see: no clock reading can settle it as not listed.
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', sid: 'rmS1', script: [machineLost], launchedAt: r.clock.t + HOUR })
    track(r.reach.wait(w))
    await settle()
    await r.clock.advance(10 * MIN)
    expect(r.counter.starts.length).toBeLessThanOrEqual(70)
  })
})

describe('what stops the tries', () => {
  it('a final answer stops at once and no try follows by itself, however long it waits', async () => {
    const m: FakeMachine = { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 }
    const r = rig({ m })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S)
    expect(t.state).toBe('rejected')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in' })
    const looks = r.counter.starts.length
    await r.clock.advance(12 * HOUR)
    expect(r.counter.starts.length).toBe(looks)
    expect(r.clock.armed).toBe(0)
    // A tab that drops there meanwhile is not tried for either: Needs Check stands.
    const w2 = fakeWaiter(r.clock, { id: 'tab-2', did: 'm' })
    const t2 = track(r.reach.wait(w2))
    await settle()
    expect(t2.state).toBe('rejected')
    expect(w2.attempts.length).toBe(0)
    // A Check that succeeded lets go of it.
    r.reach.checked('m')
    expect(r.reach.stateOf('m')?.mode).toBe('up')
  })

  it('a wait that stays is parked at a final answer, not ended: no try follows by itself; a press goes on and attaches it, and a list that answered or a link that came up lets go of the machine and attaches it', async () => {
    let signIn = true
    const r = rig({ m: { answer: () => (signIn ? notReached('sign-in', 'it refused the sign-in') : listedWith([holder(w.sid)])), lookMs: 0 } })
    const w: FakeWaiter = fakeWaiter(r.clock, { id: 'stay-1', did: 'm', stays: true, script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S)
    // The machine needs a Check; the wait is still open, and nothing tries again by itself.
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in', waiting: 1 })
    expect(t.state).toBe('pending')
    const looks = r.counter.starts.length
    await r.clock.advance(12 * HOUR)
    expect(r.counter.starts.length).toBe(looks)
    expect(r.clock.armed).toBe(0)
    // A press goes on: still refused, it parks again with no tries by itself.
    r.reach.press('m')
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    expect(t.state).toBe('pending')
    // The sign-in is mended; a press tries, and the tab attaches.
    signIn = false
    r.reach.press('m')
    await settle()
    await r.clock.advance(1 * S)
    await settle()
    expect(t.state).toBe('resolved')
    expect(w.attached.length).toBe(1)
  })

  it('a wait that stays is let go of by a link that came up, or a Check that passed, and tried then', async () => {
    const r = rig({ m: { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 } })
    const w = fakeWaiter(r.clock, { id: 'stay-1', did: 'm', stays: true, script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    // Another tab's link came up: the sign-in works, and the parked tab is owed a try.
    const before = r.counter.starts.length
    r.reach.linked('m')
    await settle()
    await r.clock.advance(10 * S)
    expect(r.counter.starts.length).toBeGreaterThan(before)
    expect(t.state).toBe('pending')
  })

  it('a wait that stays, begun while the machine needs a Check, is parked at once: not ended, no attempt of its own, until a press', async () => {
    const r = rig({ m: { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 } })
    const first = fakeWaiter(r.clock, { id: 'first', did: 'm', stays: true, script: [machineLost] })
    track(r.reach.wait(first))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    const late = fakeWaiter(r.clock, { id: 'late', did: 'm', stays: true })
    const tl = track(r.reach.wait(late))
    await settle()
    expect(tl.state).toBe('pending')
    expect(late.attempts.length).toBe(0)
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', waiting: 2 })
  })

  it('a tab that is not kept, or does not stay, ends at a final answer as before, beside one that stays', async () => {
    const r = rig({ m: { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 } })
    const stays = fakeWaiter(r.clock, { id: 'stays', did: 'm', stays: true, script: [machineLost] })
    const plain = fakeWaiter(r.clock, { id: 'plain', did: 'm', kept: false })
    const ts = track(r.reach.wait(stays))
    const tp = track(r.reach.wait(plain))
    await settle()
    await r.clock.advance(1 * S)
    expect(tp.state).toBe('rejected')
    expect(ts.state).toBe('pending')
    // Begun after it: the same.
    const plain2 = fakeWaiter(r.clock, { id: 'plain2', did: 'm', kept: false })
    const tp2 = track(r.reach.wait(plain2))
    await settle()
    expect(tp2.state).toBe('rejected')
  })

  it('a final answer to a tab\'s own attach (a refused sign-in, a host key) stops the machine for every tab', async () => {
    const r = rig({ m: silent() })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [{ kind: 'final', how: 'host-key' }] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm' })
    const ta = track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    expect(ta.state).toBe('rejected')
    expect(tb.state).toBe('rejected')
    expect(b.attempts.length).toBe(0)
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(0)
  })

  it('a helper that did not run is tried by the schedule and is final at the third in a row', async () => {
    const r = rig({ m: { answer: () => helperDidNotRun(), lookMs: 0 } })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.counter.starts.length).toBe(1)
    expect(t.state).toBe('pending')
    await r.clock.advance(2 * S)
    expect(r.counter.starts.length).toBe(2)
    expect(t.state).toBe('pending')
    await r.clock.advance(4 * S)
    expect(r.counter.starts.length).toBe(3)
    expect(t.state).toBe('rejected')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'helper' })
    await r.clock.advance(12 * HOUR)
    expect(r.counter.starts.length).toBe(3)
  })

  it('a helper that fails a tab\'s own attach is one of the three in a row, with the looks that find it not running', async () => {
    const r = rig({ m: { answer: () => helperDidNotRun(), lookMs: 0 } })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [{ kind: 'helper' }] })
    const t = track(r.reach.wait(w))
    await settle()
    // Its own attach is the first, the look at 1 s the second: not final yet.
    await r.clock.advance(1 * S)
    expect(t.state).toBe('pending')
    // The look at 3 s is the third: final, with two looks and not three.
    await r.clock.advance(2 * S)
    expect(t.state).toBe('rejected')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'helper' })
    expect(r.counter.starts.length).toBe(2)
    await r.clock.advance(12 * HOUR)
    expect(r.counter.starts.length).toBe(2)
  })

  it('a machine let go of by a link that came up starts the count of its helper afresh: one that does not run once more is the first, not a fourth', async () => {
    const r = rig({ m: { answer: () => helperDidNotRun(), lookMs: 0 } })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [machineLost] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(7 * S)
    expect(ta.state).toBe('rejected')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'helper' })
    r.reach.linked('m')
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    // Another tab drops: its own attach finds the helper not running once. The machine is out, and that tab waits.
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', script: [{ kind: 'helper' }] })
    const tb = track(r.reach.wait(b))
    await settle()
    expect(tb.state).toBe('pending')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'out', how: 'helper' })
  })

  it('an answer of the helper between two that did not run resets the count', async () => {
    let n = 0
    const r = rig({ m: { answer: () => (++n === 3 ? notReached('silent') : helperDidNotRun()), lookMs: 0 } })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    // Looks 1 and 2 say the helper did not run, look 3 is silent: not three in a row.
    await r.clock.advance(1 * S + 2 * S + 4 * S)
    expect(t.state).toBe('pending')
  })

  it('a reading that stays lost doubles its 5 minutes each time up to 15, so no kind of try goes on at a steady rate', async () => {
    const lost: FakeMachine = { answer: () => notReached('lost'), lookMs: 0 }
    const refused: FakeMachine = { answer: () => notReached('refused'), lookMs: 0 }
    const a = rig({ m: lost })
    const wa = fakeWaiter(a.clock, { id: 'tab-1', did: 'm', script: [{ kind: 'machine', how: 'lost' }] })
    track(a.reach.wait(wa))
    await settle()
    const t0 = a.clock.t
    await a.clock.advance(4 * HOUR)
    const slow = a.counter.starts.map((t) => t - t0).slice(22)
    const gaps = slow.map((t, i) => t - (i === 0 ? QUICK[6] + 15 * MIN : slow[i - 1]))
    expect(gaps.slice(0, 5)).toEqual([5 * MIN, 10 * MIN, 15 * MIN, 15 * MIN, 15 * MIN])
    // A reading that is not lost keeps its steady 5 minutes.
    const b = rig({ m: refused })
    const wb = fakeWaiter(b.clock, { id: 'tab-1', did: 'm', script: [{ kind: 'machine', how: 'refused' }] })
    track(b.reach.wait(wb))
    await settle()
    await b.clock.advance(4 * HOUR)
    expect(b.counter.starts.length).toBeGreaterThan(a.counter.starts.length * 1.5)
  })
})

describe('an attach that fails on the tab\'s own account says nothing of the machine', () => {
  const own = { kind: 'attach' } as const

  it('three attaches in a row that fail while the machine answers end that tab alone: the others attach, the machine is not out and not stopped', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('rmA'), holder('rmB')]), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost, own, own, own] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    const ta = track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    await r.clock.advance(HOUR)
    // The first try (the machine lost), then three of its own: the third ends it.
    expect(a.attempts.length).toBe(4)
    expect(ta.state).toBe('rejected')
    expect(tb.state).toBe('resolved')
    expect(b.attempts.length).toBe(1)
    expect(r.reach.stateOf('m')?.mode).not.toBe('needs-check')
    expect(r.reach.stateOf('m')?.mode).not.toBe('out')
    // Nothing waits any more: nothing is tried.
    expect(r.clock.armed).toBe(0)
  })

  it('the three in a row are counted while the machine answers: an outage between two of them starts the count again', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost, own, own, own, own] })
    const ta = track(r.reach.wait(a))
    await settle()
    for (let i = 0; i < 3; i++) {
      // The machine is out for two hours; then it answers until the tab's attach has failed, and is out again.
      await r.clock.advance(2 * HOUR)
      const before = a.attempts.length
      m.answer = () => listedWith([holder('rmA')])
      for (let n = 0; n < 4000 && a.attempts.length === before && ta.state === 'pending'; n++) await r.clock.advance(1 * S)
      m.answer = () => notReached('silent')
    }
    // Three failures of its own, but never three in a row while the machine answered: it waits.
    expect(a.attempts.length).toBe(4)
    expect(ta.state).toBe('pending')
  })

  it('a tab that is not kept and cannot attach beside a kept tab whose session runs: the kept one attaches, the other ends at its own 95 s, and the machine is never stopped', async () => {
    const m = silent()
    const r = rig({ m })
    const c = fakeWaiter(r.clock, { id: 'c', did: 'm', kept: false, script: [machineLost, own, own, own, own, own, own, own, own, own] })
    const k = fakeWaiter(r.clock, { id: 'k', did: 'm', sid: 'rmK' })
    const tc = track(r.reach.wait(c))
    const tk = track(r.reach.wait(k))
    await settle()
    m.answer = () => listedWith([holder('rmK')])
    await r.clock.advance(2 * S)
    expect(tk.state).toBe('resolved')
    expect(k.attempts.length).toBe(1)
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    // Its own quick times (1, 2, 4, 8, 16, 32 and 32 s) are its own: not spent at 92 s, spent at 95 s.
    await r.clock.advance(90 * S)
    expect(tc.state).toBe('pending')
    await r.clock.advance(5 * S)
    expect(tc.state).toBe('rejected')
    expect(c.attempts.length).toBe(8)
    expect(r.reach.stateOf('m')?.mode).not.toBe('needs-check')
    expect(r.clock.armed).toBe(0)
  })

  it('the first tab\'s own attach fails on its own account: the tabs that waited for its result are owed a look at once', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('rmA'), holder('rmB')]), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [own, own, own] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    await r.clock.advance(1 * S)
    expect(tb.state).toBe('resolved')
    expect(r.reach.stateOf('m')?.mode).toBe('up')
  })
})

describe('leaving', () => {
  it('settles the wait in the same turn, with nothing started by it', async () => {
    const r = rig({ m: silent(8 * S) })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    r.reach.leave('a')
    await settle(2)
    expect(t.state).toBe('rejected')
    expect(t.error).toBeInstanceOf(ReachLeft)
    // Nothing was tried for it afterwards.
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(0)
    expect(a.attempts.length).toBe(1)
  })

  it('the last one leaving aborts the try in flight and clears the timer; the late answer settles nobody', async () => {
    const m = silent(8 * S)
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    const ta = track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await settle()
    await r.clock.advance(1 * S + 2 * S)
    expect(r.counter.inFlight).toBe(1)
    r.reach.leave('a')
    await settle()
    expect(ta.state).toBe('rejected')
    // B still waits: the try goes on.
    expect(r.counter.aborted).toBe(0)
    r.reach.leave('b')
    await settle()
    expect(tb.state).toBe('rejected')
    expect(r.counter.aborted).toBe(1)
    expect(r.clock.armed).toBe(0)
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
    // The machine's late answer (it comes back at once) settles nobody and starts nothing.
    m.answer = () => listedWith([holder('rmA'), holder('rmB')])
    await r.clock.advance(HOUR)
    expect(a.attempts.length).toBe(1)
    expect(b.attempts.length).toBe(0)
    expect(r.counter.starts.length).toBe(1)
  })

  it('a wait left during its own attach discards the connection that attach made', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost], attemptMs: 500 })
    const ta = track(r.reach.wait(a))
    await r.clock.advance(500)
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(1 * S)
    // The round's attach is under way; the tab is closed meanwhile.
    expect(a.attempts.length).toBe(2)
    r.reach.leave('a')
    await r.clock.advance(1 * S)
    expect(ta.state).toBe('rejected')
    expect(a.discarded.length).toBe(1)
  })

  it('a removed machine ends every wait on it at once and its late answer settles nobody', async () => {
    const m = silent(8 * S)
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(1 * S + 2 * S)
    r.reach.forget('m')
    await settle(2)
    expect(ta.state).toBe('rejected')
    expect(ta.error).toBeInstanceOf(ReachLeft)
    m.answer = () => listedWith([holder('rmA')])
    await r.clock.advance(HOUR)
    expect(a.attempts.length).toBe(1)
    expect(r.clock.armed).toBe(0)
    expect(r.reach.snapshot().entries).toBe(0)
  })

  it('a machine this app does not know any more (the look answers null) ends the waits on it', async () => {
    const r = rig({})
    const a = fakeWaiter(r.clock, { id: 'a', did: 'gone', script: [machineLost] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(2 * S)
    expect(ta.state).toBe('rejected')
    expect(r.reach.snapshot().entries).toBe(0)
  })

  it('a tab that waits again takes the place of its earlier wait', async () => {
    const r = rig({ m: silent() })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [machineLost] })
    const t1 = track(r.reach.wait(a))
    await settle()
    const a2 = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA' })
    const t2 = track(r.reach.wait(a2))
    await settle()
    expect(t1.state).toBe('rejected')
    expect(t1.error).toBeInstanceOf(ReachLeft)
    expect(t2.state).toBe('pending')
    expect(r.reach.snapshot().waiters).toBe(1)
  })

  it('a look owed to a tab that leaves leaves with it: the machine that is out an hour later is looked at by its own schedule, not at once', async () => {
    const m: FakeMachine = { answer: () => listedWith([]), lookMs: 0 }
    const r = rig({ m })
    // A tab that is not kept fails on its own account: its next try is owed a look. It leaves before that look is made.
    const n = fakeWaiter(r.clock, { id: 'n', did: 'm', kept: false, script: [{ kind: 'attach' }] })
    track(r.reach.wait(n))
    await settle()
    r.reach.leave('n')
    await settle()
    expect(r.counter.starts.length).toBe(0)
    // An hour later the machine does not answer and another tab drops there: its looks come at 1, 3 and 7 s, none at 0.
    await r.clock.advance(HOUR)
    m.answer = () => notReached('silent')
    const k = fakeWaiter(r.clock, { id: 'k', did: 'm', script: [machineLost] })
    const t0 = r.clock.t
    track(r.reach.wait(k))
    await settle()
    await r.clock.advance(8 * S)
    expect(r.counter.starts.map((t) => t - t0)).toEqual([1 * S, 3 * S, 7 * S])
  })
})

describe('the tab whose own attach is the machine\'s first try leaves while it is open', () => {
  // The tabs that dropped meanwhile wait for that attach's result. It is never given, so they are owed a look.
  for (const back of [false, true]) {
    it(`the tab that waited for its result is still attached (the first attach then ${back ? 'succeeds' : 'fails'})`, async () => {
      const m = silent()
      const r = rig({ m })
      const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 8 * S, script: back ? [] : [machineLost] })
      const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
      track(r.reach.wait(a))
      const tb = track(r.reach.wait(b))
      await r.clock.advance(3 * S)
      r.reach.leave('a')
      m.answer = () => listedWith([holder('rmA'), holder('rmB')])
      await r.clock.advance(10 * MIN)
      expect(tb.state).toBe('resolved')
      expect(b.attempts.length).toBe(1)
      expect(r.clock.armed).toBe(0)
      expect(r.reach.snapshot()).toMatchObject({ waiters: 0, flights: 0 })
    })
  }

  it('the machine is still out when it leaves: the tab that waited goes on by the schedule, not for ever', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 8 * S, script: [machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB' })
    track(r.reach.wait(a))
    const tb = track(r.reach.wait(b))
    await r.clock.advance(3 * S)
    r.reach.leave('a')
    await r.clock.advance(30 * S)
    expect(r.counter.starts.length).toBeGreaterThan(0)
    m.answer = () => listedWith([holder('rmB')])
    await r.clock.advance(10 * MIN)
    expect(tb.state).toBe('resolved')
  })
})

describe('tabs that are not kept', () => {
  const quickLength = REACH_SCHEDULE.quickMs.length

  it('keep today\'s quick times from their own drop and end with their own last error when those are spent, the look shared by all of them', async () => {
    const r = rig({ m: silent() })
    const tabs = ['a', 'b', 'c'].map((id) => fakeWaiter(r.clock, { id, did: 'm', kept: false, script: [machineLost] }))
    const t0 = r.clock.t
    const ts = tabs.map((t) => track(r.reach.wait(t)))
    await settle()
    await r.clock.advance(94 * S)
    expect(ts.map((t) => t.state)).toEqual(['pending', 'pending', 'pending'])
    await r.clock.advance(2 * S)
    expect(ts.map((t) => t.state)).toEqual(['rejected', 'rejected', 'rejected'])
    // One look for the three, not three: the first one's own attach, then 7 looks.
    expect(r.counter.starts.map((t) => t - t0)).toEqual(QUICK)
    expect(quickLength).toBe(7)
    // Nothing waits any more: no timer, and the machine's entry is quiet. A tab that is not kept never reaches the minute step.
    expect(r.clock.armed).toBe(0)
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(7)
    // Its give-up reached the Services card under the machine's own id.
    expect(r.givenUp).toContain('m')
  })

  it('its own quick times are counted from the end of the try that was counted: a millisecond that turns between the end of a try and its count makes no look not count', async () => {
    // The first miss is logged between the end of the try and the count of it: the clock reads a millisecond later there, as it does when
    // a real millisecond turns, or the process pauses, between the two. Looks that begin by the machine's step, a millisecond before
    // the tab's own time, were then not counted for it, and the machine was looked at twice as many times.
    const clock = new FakeClock()
    const { look, counter } = fakeLook(clock, { m: silent() })
    const reach = createReach({ clock, look, addresses: () => 'a', label: (did) => `host-${did}`, givenUp: () => {}, log: (m) => { if (m.includes('not reached')) clock.t += 1 } })
    const a = fakeWaiter(clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(reach.wait(a))
    await settle()
    await clock.advance(100 * S)
    expect(t.state).toBe('rejected')
    // The first try is its own attach, then one look for each of the other 6 quick times.
    expect(counter.starts.length).toBe(7)
    expect(quickLength).toBe(7)
  })

  it('a machine that answers with no such session in its list does not end it: it attaches', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    m.answer = () => listedWith([])
    await r.clock.advance(1 * S)
    expect(t.state).toBe('resolved')
    expect(a.attempts.length).toBe(2)
  })

  it('a machine that answers with its helper not running does not end it either: it attaches', async () => {
    const m: FakeMachine = { answer: () => helperDidNotRun(), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(1 * S)
    expect(t.state).toBe('resolved')
  })

  it('a machine that answers with its helper not running on the last of its quick tries lets it attach first: the try is not spent before its own attach', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    // Six looks have not reached the machine (its first attach and these are seven tries); the next one is its last.
    await r.clock.advance(70 * S)
    expect(t.state).toBe('pending')
    m.answer = () => helperDidNotRun()
    await r.clock.advance(40 * S)
    expect(t.state).toBe('resolved')
    expect(a.attempts.length).toBe(2)
  })

  it('a holder that is gone ends it as today', async () => {
    const m = silent()
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost, { kind: 'gone' }] })
    const t = track(r.reach.wait(a))
    await settle()
    m.answer = () => listedWith([])
    await r.clock.advance(1 * S)
    expect(t.state).toBe('rejected')
  })

  it('one that cannot attach on its own account is tried early by rounds made for other tabs, and those are not its tries: it still lasts its 95 s', async () => {
    const sids = Array.from({ length: 10 }, (_, i) => `rmK${i}`)
    const r = rig({ m: { answer: () => listedWith(sids.map((sid) => holder(sid))), lookMs: 0 } })
    const n = fakeWaiter(r.clock, { id: 'n', did: 'm', kept: false, script: Array(60).fill({ kind: 'attach' }) })
    const t0 = r.clock.t
    const tn = track(r.reach.wait(n))
    await settle()
    // A kept tab drops every 700 ms for 7 s: each one's first attach is followed by a round, and the round tries n again.
    for (const sid of sids) {
      track(r.reach.wait(fakeWaiter(r.clock, { id: sid, did: 'm', sid })))
      await r.clock.advance(700)
    }
    expect(n.attempts.length).toBeGreaterThan(8)
    await r.clock.advance(t0 + 94 * S - r.clock.t)
    expect(tn.state).toBe('pending')
    await r.clock.advance(3 * S)
    expect(tn.state).toBe('rejected')
  })

  it('a press starts its own quick times afresh: it lasts 95 s from the press, not from its drop', async () => {
    const r = rig({ m: silent() })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    // Its attach and the looks at 1, 3, 7, 15 and 31 s are six of its eight.
    await r.clock.advance(40 * S)
    expect(t.state).toBe('pending')
    r.reach.press('m')
    await r.clock.advance(60 * S)
    expect(t.state).toBe('pending')
    await r.clock.advance(40 * S)
    expect(t.state).toBe('rejected')
  })

  it('a wake starts its own quick times afresh too: it lasts 95 s from the wake, not from its drop', async () => {
    const r = rig({ m: silent() })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', kept: false, script: [machineLost] })
    const t = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(40 * S)
    expect(t.state).toBe('pending')
    r.reach.suspend()
    r.clock.jump(8 * HOUR)
    r.reach.resume()
    await r.clock.advance(60 * S)
    expect(t.state).toBe('pending')
    await r.clock.advance(40 * S)
    expect(t.state).toBe('rejected')
  })

  it('one that drops 10 minutes into an outage still gets its own quick tries', async () => {
    const r = rig({ m: silent() })
    const kept = fakeWaiter(r.clock, { id: 'kept', did: 'm', script: [machineLost] })
    const tk = track(r.reach.wait(kept))
    await settle()
    await r.clock.advance(10 * MIN)
    const joined = r.clock.t
    const looks = r.counter.starts.length
    const w = fakeWaiter(r.clock, { id: 'late', did: 'm', kept: false })
    const t = track(r.reach.wait(w))
    await r.clock.advance(0)
    // Its own look at once, then its own quick times; a look of the machine's own schedule in between is not one of its tries.
    await r.clock.advance(94 * S)
    expect(t.state).toBe('pending')
    await r.clock.advance(2 * S)
    expect(t.state).toBe('rejected')
    expect(r.counter.starts.slice(looks).map((x) => x - joined)).toEqual(expect.arrayContaining([0, ...QUICK]))
    expect(tk.state).toBe('pending')
    expect(r.givenUp.filter((d) => d === 'm').length).toBeGreaterThanOrEqual(1)
  })
})

describe('a night: 12 hours, two dead machines, ten tabs', () => {
  it('costs about 160 tries a machine, never more than two at once, six log lines and two entries', async () => {
    const r = rig({ m1: silent(8 * S), m2: silent(8 * S) })
    const tabs: FakeWaiter[] = []
    for (let i = 0; i < 10; i++) tabs.push(fakeWaiter(r.clock, { id: `tab-${i}`, did: i % 2 === 0 ? 'm1' : 'm2', script: i < 2 ? [machineLost] : [] }))
    expect(r.clock.armed).toBe(0)
    for (const t of tabs) track(r.reach.wait(t))
    await settle()
    // The heap before and after the night, where the run exposes gc (node --expose-gc: the cost is written in the fragment, measured once).
    const gc = (globalThis as { gc?: () => void }).gc
    gc?.()
    const heap0 = process.memoryUsage().heapUsed
    let timersAtMost = 0
    for (let i = 0; i < 12 * 60; i++) {
      await r.clock.advance(MIN)
      timersAtMost = Math.max(timersAtMost, r.clock.armed)
    }
    const per = (did: string): number => r.counter.byDid[did].length + 1
    const counts = { m1: per('m1'), m2: per('m2'), ssh: r.counter.starts.length + 2, maxAtOnce: r.counter.maxInFlight, logs: r.logs.length, entries: r.reach.snapshot().entries, waiters: r.reach.snapshot().waiters, timers: timersAtMost }
    gc?.()
    const heapGrowthKb = gc ? Math.round((process.memoryUsage().heapUsed - heap0) / 1024) : null
    if (process.env.REACH_NIGHT) process.stdout.write(`REACH-NIGHT ${JSON.stringify({ ...counts, heapGrowthKb, log: r.logs })}\n`)
    // The plan's estimate is about 160 each (320 in all) and six lines; a tab that is not kept would add none after its 95 s.
    expect(counts.m1).toBeGreaterThanOrEqual(150)
    expect(counts.m1).toBeLessThanOrEqual(165)
    expect(counts.m2).toBeGreaterThanOrEqual(150)
    expect(counts.m2).toBeLessThanOrEqual(165)
    expect(counts.ssh).toBeLessThanOrEqual(330)
    expect(counts.maxAtOnce).toBeLessThanOrEqual(2)
    expect(counts.logs).toBeLessThanOrEqual(6)
    expect(counts.entries).toBe(2)
    expect(counts.waiters).toBe(10)
    expect(timersAtMost).toBe(1)
    // The nine tabs that waited for their machine's result made no attach of their own.
    expect(tabs.slice(2).every((t) => t.attempts.length === 0)).toBe(true)
    // Everything leaves: nothing is kept in memory and no timer exists.
    for (const t of tabs) r.reach.leave(t.id)
    await settle()
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0, flights: 0 })
    expect(r.clock.armed).toBe(0)
  })

  it('with tabs that are not kept on the same machines, they add nothing past their own 95 s', async () => {
    const r = rig({ m1: silent(8 * S), m2: silent(8 * S) })
    const tabs: FakeWaiter[] = []
    for (let i = 0; i < 10; i++) tabs.push(fakeWaiter(r.clock, { id: `tab-${i}`, did: i % 2 === 0 ? 'm1' : 'm2', kept: i < 6, script: i < 2 ? [machineLost] : [] }))
    for (const t of tabs) track(r.reach.wait(t))
    await settle()
    for (let i = 0; i < 12 * 60; i++) await r.clock.advance(MIN)
    expect(r.counter.byDid.m1.length + 1).toBeLessThanOrEqual(165)
    expect(r.counter.byDid.m2.length + 1).toBeLessThanOrEqual(165)
    expect(r.counter.maxInFlight).toBeLessThanOrEqual(2)
    expect(r.reach.snapshot().waiters).toBe(6)
  })
})

describe('what stateOf says of a machine with tabs that wait', () => {
  it('a look under way is busy; between tries it is not, and its next time is the schedule\'s', async () => {
    const r = rig({ m: silent(4 * S) })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    const t0 = r.clock.t
    track(r.reach.wait(a))
    await settle()
    // The first attach failed and ended: the first look is due 1 s on, and nothing is under way.
    expect(r.reach.stateOf('m')).toMatchObject({ waiting: 1, busy: false, dueAt: t0 + 1 * S })
    await r.clock.advance(1 * S + 1)
    expect(r.reach.stateOf('m')).toMatchObject({ waiting: 1, busy: true })
    await r.clock.advance(4 * S)
    expect(r.reach.stateOf('m')).toMatchObject({ waiting: 1, busy: false, dueAt: t0 + 1 * S + 4 * S + 2 * S })
    r.reach.leave('a')
    expect(r.reach.stateOf('m')).toMatchObject({ waiting: 0, dueAt: null })
  })
})

// ── one attach at a time for a machine, whatever asked for it ───────────────────────────────────────────────────────────────

/** Counts the attaches open at once on the one machine, and for each tab (the fake waiter calls it as an attach starts and ends). */
function opens() {
  const c = { open: 0, most: 0, perTab: {} as Record<string, number>, perTabMost: {} as Record<string, number> }
  const observe = (w: { id: string }, phase: 'start' | 'end'): void => {
    c.open += phase === 'start' ? 1 : -1
    c.most = Math.max(c.most, c.open)
    c.perTab[w.id] = (c.perTab[w.id] ?? 0) + (phase === 'start' ? 1 : -1)
    c.perTabMost[w.id] = Math.max(c.perTabMost[w.id] ?? 0, c.perTab[w.id])
  }
  return { c, observe: observe as never }
}
const ownFailure = { kind: 'attach' } as const

describe('one attach at a time for a machine, whatever asked for it', () => {
  it('a round made while the machine is up (a tab that fails on its own account) has an attach open; a kept tab drops: it waits its turn and is attached once', async () => {
    const r = rig({ m: { answer: () => listedWith([holder('rmK')]), lookMs: 0 } })
    const o = opens()
    const stuck = fakeWaiter(r.clock, { id: 'c', did: 'm', kept: false, attemptMs: 10 * S, script: Array(12).fill(ownFailure), observe: o.observe })
    track(r.reach.wait(stuck))
    await settle()
    // Its first attach failed (10 s); the owed look answered; its second attach is open, in a round for the machine.
    await r.clock.advance(10 * S + 1 * S + 2 * S)
    expect(stuck.attempts.length).toBe(2)
    expect(o.c.open).toBe(1)
    const kept = fakeWaiter(r.clock, { id: 'k', did: 'm', sid: 'rmK', attemptMs: 12 * S, observe: o.observe })
    const tk = track(r.reach.wait(kept))
    await settle()
    await r.clock.advance(60 * S)
    expect(o.c.most).toBe(1)
    expect(kept.attempts.length).toBe(1)
    expect(kept.discarded).toEqual([])
    expect(tk.state).toBe('resolved')
  })

  it('the same with two kept tabs: the first fails on its own account once, the second drops while its attach is open', async () => {
    const r = rig({ m: { answer: () => listedWith([holder('rmA'), holder('rmB')]), lookMs: 0 } })
    const o = opens()
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 10 * S, script: [ownFailure], observe: o.observe })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(13 * S)
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB', attemptMs: 12 * S, observe: o.observe })
    const tb = track(r.reach.wait(b))
    await settle()
    await r.clock.advance(60 * S)
    expect(o.c.most).toBe(1)
    expect(a.attempts.length).toBe(2)
    expect(b.attempts.length).toBe(1)
    expect(b.discarded).toEqual([])
    expect([ta.state, tb.state]).toEqual(['resolved', 'resolved'])
  })

  it('a tab that leaves during its attach, and another that waits then: the other is attached when that attach has ended, never beside it', async () => {
    const r = rig({ m: { answer: () => listedWith([holder('rmA'), holder('rmB')]), lookMs: 0 } })
    const o = opens()
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 5 * S, observe: o.observe })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(1 * S)
    r.reach.leave('a')
    await settle()
    expect(ta.state).toBe('rejected')
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB', attemptMs: 1 * S, observe: o.observe })
    const tb = track(r.reach.wait(b))
    await r.clock.advance(1 * S)
    // a's attach is still open (5 s): b waits for it.
    expect(o.c.open).toBe(1)
    expect(b.attempts.length).toBe(0)
    await r.clock.advance(10 * S)
    expect(o.c.most).toBe(1)
    expect(a.discarded.length).toBe(1)
    expect(tb.state).toBe('resolved')
    expect(b.attempts.length).toBe(1)
  })

  it('a restart while the tab waits (it leaves and waits again, as a new wait of the same tab): its old attach ends first, the new wait is attached once', async () => {
    const r = rig({ m: { answer: () => listedWith([holder('rmA')]), lookMs: 0 } })
    const o = opens()
    const old = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 5 * S, observe: o.observe })
    const t1 = track(r.reach.wait(old))
    await settle()
    await r.clock.advance(1 * S)
    r.reach.leave('a')
    const fresh = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', attemptMs: 1 * S, observe: o.observe })
    const t2 = track(r.reach.wait(fresh))
    await r.clock.advance(20 * S)
    expect(o.c.perTabMost.a).toBe(1)
    expect(o.c.most).toBe(1)
    expect(t1.state).toBe('rejected')
    expect(old.discarded.length).toBe(1)
    expect(t2.state).toBe('resolved')
    expect(fresh.attempts.length).toBe(1)
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, flights: 0, timers: 0 })
  })

  it('a tab that drops in the turns just after a round ended is never left with nothing coming for it', async () => {
    for (let gap = 0; gap < 14; gap++) {
      const r = rig({ m: { answer: () => listedWith([holder('rmA'), holder('rmK')]), lookMs: 0 } })
      const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA' })
      const k = fakeWaiter(r.clock, { id: 'k', did: 'm', sid: 'rmK' })
      let tk: ReturnType<typeof track<string>> | undefined
      void r.reach.wait(a).then(async () => { for (let i = 0; i < gap; i++) await Promise.resolve(); tk = track(r.reach.wait(k)) })
      await settle()
      await r.clock.advance(2 * HOUR)
      expect(tk?.state, `after ${gap} turns`).toBe('resolved')
      expect(k.attempts.length, `after ${gap} turns`).toBe(1)
      expect(r.clock.armed).toBe(0)
    }
  })

  it('a look cut by a suspend leaves a tab that waits with a look owed: the resume attaches it', async () => {
    const r = rig({ m: { answer: () => listedWith([holder('rmA')]), lookMs: 8 * S } })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [ownFailure] })
    const ta = track(r.reach.wait(a))
    await settle()
    // Its first attach failed on its own account: a look is owed at 1 s, and it is open (8 s) when the PC goes to sleep.
    await r.clock.advance(3 * S)
    expect(r.counter.inFlight).toBe(1)
    r.reach.suspend()
    await settle()
    expect(r.reach.stateOf('m')).toMatchObject({ waiting: 1 })
    expect(r.reach.stateOf('m')?.busy || r.reach.stateOf('m')?.dueAt != null).toBe(true)
    r.clock.jump(1 * HOUR)
    r.reach.resume()
    await r.clock.advance(1 * MIN)
    expect(ta.state).toBe('resolved')
    expect(a.attempts.length).toBe(2)
  })
})

describe('an asker is never left to look for itself', () => {
  it('the last tab that waited leaves while the asker shares its look: the asker is answered by that look, not told "not known"', async () => {
    const r = rig({ m: silent(8 * S) })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [machineLost] })
    track(r.reach.wait(a))
    await settle()
    // The look made for the tab is open (1 s to 9 s); an asker joins it, and the tab leaves.
    await r.clock.advance(3 * S)
    const asked = r.reach.ask('m')
    await settle()
    r.reach.leave('a')
    await r.clock.advance(20 * S)
    const answer = await asked
    expect(answer).not.toBeNull()
    expect(answer?.listing).toMatchObject({ ok: false, how: 'silent' })
    expect(r.counter.starts.length).toBe(1)
    expect(r.counter.aborted).toBe(0)
  })

  it('a look cut as the PC goes to sleep answers the askers that joined it "not reached": null is only a machine that is not known', async () => {
    const r = rig({ m: silent(8 * S) })
    const asked = r.reach.ask('m')
    await r.clock.advance(2 * S)
    r.reach.suspend()
    const answer = await asked
    expect(answer).not.toBeNull()
    expect(answer?.listing).toMatchObject({ ok: false, how: 'lost' })
    expect(r.counter.aborted).toBe(1)
    // A machine this app does not know is the one answer that is null.
    expect(await r.reach.ask('nobody')).toBeNull()
  })
})

describe('a link that came up is proof the machine answers', () => {
  it('releases a machine that needed a Check: a refused sign-in, a link that comes up (a tab a restore brought back), then a drop an hour later waits', async () => {
    const r = rig({ m: silent() })
    const first = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', script: [{ kind: 'final', how: 'sign-in' }] })
    const t1 = track(r.reach.wait(first))
    await settle()
    expect(t1.state).toBe('rejected')
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    // No press and no Check: the tab's own start linked to the machine.
    r.reach.linked('m')
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    await r.clock.advance(1 * HOUR)
    const later = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: 'rmB', script: [machineLost] })
    const t2 = track(r.reach.wait(later))
    await settle()
    // Its own attach is made and it waits; it is not ended at once with no attach.
    expect(later.attempts.length).toBe(1)
    expect(t2.state).toBe('pending')
    expect(r.logs.some((l) => /a link came up; its tries are let go of/.test(l))).toBe(true)
  })
})

describe('the cap on the machines the owner keeps an entry for', () => {
  it('a machine a tab waits on is never let go of to make room: 300 other machines asked after leave its wait standing', async () => {
    const machines: Record<string, FakeMachine> = { m0: silent() }
    for (let i = 1; i <= 300; i++) machines[`m${i}`] = { answer: () => listedWith([]), lookMs: 10 * MIN }
    const r = rig(machines)
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm0', stays: true, script: [machineLost] })
    const t = track(r.reach.wait(w))
    await settle()
    for (let i = 1; i <= 300; i++) void r.reach.ask(`m${i}`)
    await settle()
    expect(t.state).toBe('pending')
    expect(r.reach.stateOf('m0')).toMatchObject({ waiting: 1 })
  })
})

describe('a tab parked alone by its own failures goes on by itself when a link to its machine comes up, or a Check passes, with no press', () => {
  const own = { kind: 'attach' } as const

  /** A kept tab that stays, whose own attach fails three times in a row while its machine answers and lists it: parked alone, never ended. */
  async function parkedAlone(): Promise<{ r: Rig; a: FakeWaiter; ta: ReturnType<typeof track> }> {
    const r = rig({ m: { answer: () => listedWith([holder('rmA')]), lookMs: 0 } })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: 'rmA', stays: true, script: [machineLost, own, own, own] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(HOUR)
    expect(r.reach.parked()).toEqual(['a'])
    expect(a.attempts.length).toBe(4)
    expect(ta.state).toBe('pending')
    // Nothing is tried for it by itself, however long it waits.
    await r.clock.advance(HOUR)
    expect(a.attempts.length).toBe(4)
    expect(r.reach.stateOf('m')?.mode).not.toBe('needs-check')
    return { r, a, ta }
  }

  it('a link that came up (a new start of another tab to the same machine): it is tried and attached', async () => {
    const { r, a, ta } = await parkedAlone()
    r.reach.linked('m')
    await settle()
    await r.clock.advance(10 * S)
    expect(a.attempts.length).toBe(5)
    expect(ta.state).toBe('resolved')
    expect(r.reach.parked()).toEqual([])
  })

  it('a Check that passed: it is tried and attached', async () => {
    const { r, a, ta } = await parkedAlone()
    r.reach.checked('m')
    await settle()
    await r.clock.advance(10 * S)
    expect(a.attempts.length).toBe(5)
    expect(ta.state).toBe('resolved')
    expect(r.reach.parked()).toEqual([])
  })

  it('a list that answered does not: it stays parked and untried', async () => {
    const { r, a, ta } = await parkedAlone()
    await r.reach.ask('m')
    await r.clock.advance(HOUR)
    expect(a.attempts.length).toBe(4)
    expect(ta.state).toBe('pending')
    expect(r.reach.parked()).toEqual(['a'])
  })
})
