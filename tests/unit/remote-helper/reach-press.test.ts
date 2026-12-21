/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what the owner of the tries (src/main/remote-helper/reach.ts) learned for the press and the
 * start that waits. On a fake clock: nothing here waits for real time.
 *
 * What it must catch: a list that answered and did not let go of a machine that needed a Check; a look owed to a wait that
 * is over and made for the next tab; a tab whose attach is refused every time that never stops; the words of a machine's
 * state in the log.
 */
import { describe, it, expect } from 'vitest'
import { createReach, type Reach, type ReachDeps } from '../../../src/main/remote-helper/reach'
import { FakeClock, fakeLook, fakeWaiter, helperDidNotRun, holder, listedWith, notReached, settle, type FakeMachine, type LookCounter } from './reach-fixtures'

const S = 1000

interface Rig {
  clock: FakeClock
  reach: Reach
  counter: LookCounter
  logs: string[]
  machines: Record<string, FakeMachine>
}

function rig(machines: Record<string, FakeMachine>, o: Partial<ReachDeps> = {}): Rig {
  const clock = new FakeClock()
  const { look, counter } = fakeLook(clock, machines)
  const logs: string[] = []
  const reach = createReach({
    clock,
    look,
    addresses: () => 'a',
    label: (did) => `host-${did}`,
    givenUp: () => {},
    reached: () => {},
    log: (m) => { logs.push(m) },
    ...o,
  })
  return { clock, reach, counter, logs, machines }
}

function track<T>(p: Promise<T>): { state: 'pending' | 'resolved' | 'rejected'; value?: T; error?: unknown } {
  const t: { state: 'pending' | 'resolved' | 'rejected'; value?: T; error?: unknown } = { state: 'pending' }
  p.then((v) => { t.state = 'resolved'; t.value = v }, (e: unknown) => { t.state = 'rejected'; t.error = e })
  return t
}

const machineLost = { kind: 'machine', how: 'silent' } as const

describe('a list that answered lets go of a machine that needed a Check, as a link that came up does', () => {
  it('after a refused sign-in the Machines page\'s list answers, and the next kept tab to drop is tried, not ended at once', async () => {
    let state: 'refuses' | 'answers' = 'refuses'
    const m: FakeMachine = { answer: () => (state === 'refuses' ? notReached('sign-in', 'it refused the sign-in') : listedWith([])), lookMs: 0 }
    const r = rig({ m })
    const first = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    const t1 = track(r.reach.wait(first))
    await settle()
    await r.clock.advance(1 * S)
    expect(t1.state).toBe('rejected')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in' })
    // The machine answers now, and the Machines page's list is the look that finds it.
    state = 'answers'
    await r.clock.advance(11 * S)
    const answered = await r.reach.ask('m')
    expect(answered?.listing.ok).toBe(true)
    expect(r.reach.stateOf('m')?.mode).toBe('up')
    // The next kept tab to drop is tried by its own attempt, and attached.
    const second = fakeWaiter(r.clock, { id: 'tab-2', did: 'm' })
    const t2 = track(r.reach.wait(second))
    await settle()
    expect(second.attempts.length).toBe(1)
    expect(t2.state).toBe('resolved')
  })

  it('a list that failed, or one that was cut, releases nothing', async () => {
    const m: FakeMachine = { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 }
    const r = rig({ m })
    const first = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [machineLost] })
    track(r.reach.wait(first))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    // A list that failed (the sign-in is still refused).
    const failed = await r.reach.ask('m')
    expect(failed?.listing.ok).toBe(false)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    // A list that was cut as the PC went to sleep.
    m.lookMs = 5 * S
    m.answer = () => listedWith([])
    const cut = r.reach.ask('m')
    await settle()
    r.reach.suspend()
    const answer = await cut
    expect(answer?.listing.ok).toBe(false)
    expect(r.reach.stateOf('m')?.mode).toBe('needs-check')
    const second = fakeWaiter(r.clock, { id: 'tab-2', did: 'm' })
    const t2 = track(r.reach.wait(second))
    await settle()
    expect(t2.state).toBe('rejected')
    expect(second.attempts.length).toBe(0)
  })
})

describe('a look owed to a wait that is over is owed to nobody', () => {
  it('a tab whose wait ended in a look made for an asker leaves nothing owed for the next tab: looks at 1, 3 and 7 s, not 0, 1, 3, 7', async () => {
    // The machine lists tab A's session; A's attach fails on its own account, so a look is owed at A's own time (1 s). Before it,
    // A's session ends there, and a look made for an asker finds it not listed: A's wait ends, with the 1 s still owed.
    let mode: 'lists' | 'ended' | 'silent' = 'lists'
    const sid = 'a'.repeat(32)
    const m: FakeMachine = { answer: () => (mode === 'lists' ? listedWith([holder(sid)]) : mode === 'ended' ? listedWith([]) : notReached('silent')), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid, script: [{ kind: 'attach' }, { kind: 'attach' }, { kind: 'attach' }] })
    const ta = track(r.reach.wait(a))
    await settle()
    expect(ta.state).toBe('pending')
    await r.clock.advance(500)
    mode = 'ended'
    r.reach.stale('m')
    await r.reach.ask('m')
    await settle()
    expect(ta.state).toBe('rejected')
    // Nothing waits, and nothing is owed.
    expect(r.reach.stateOf('m')?.dueAt ?? null).toBeNull()
    // The machine goes silent and tab B drops: its own attach is the first try, then looks at 1, 3 and 7 s after it.
    mode = 'silent'
    const from = r.clock.t
    const before = r.counter.starts.length
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', script: [machineLost] })
    track(r.reach.wait(b))
    await settle()
    await r.clock.advance(8 * S)
    expect(r.counter.starts.slice(before).map((t) => (t - from) / S)).toEqual([1, 3, 7])
  })
})

describe('a tab the helper refuses every time stops at the third refusal in a row, however the machine\'s list answers', () => {
  it('the list answers and lists the session each time, the attach is refused each time: three attaches, two looks, then Needs Check, and nothing more by night', async () => {
    const sid = 'a'.repeat(32)
    const m: FakeMachine = { answer: () => listedWith([holder(sid)]), lookMs: 0 }
    const r = rig({ m })
    const refused = { kind: 'helper' } as const
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid, script: [refused, refused, refused, refused, refused] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(20 * S)
    expect(ta.state).toBe('rejected')
    expect(a.attempts.length).toBe(3)
    expect(r.counter.starts.length).toBe(2)
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'helper' })
    const looks = r.counter.starts.length
    await r.clock.advance(12 * 60 * 60 * S)
    expect(r.counter.starts.length).toBe(looks)
    expect(a.attempts.length).toBe(3)
    expect(r.clock.armed).toBe(0)
  })

  it('a press, or a wake, starts the count afresh: two refusals, a press, two more refusals, and the tab still waits', async () => {
    for (const act of [(r: Rig) => r.reach.press('m'), (r: Rig) => r.reach.resume()]) {
      const sid = 'a'.repeat(32)
      const m: FakeMachine = { answer: () => listedWith([holder(sid)]), lookMs: 0 }
      const r = rig({ m })
      const refused = { kind: 'helper' } as const
      const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid, script: [refused, refused, refused, refused, refused, refused] })
      const ta = track(r.reach.wait(a))
      await settle()
      // Two refusals so far: the attach of its own at 0 s and the one after the look at 1 s.
      await r.clock.advance(1 * S)
      expect(a.attempts.length).toBe(2)
      expect(ta.state).toBe('pending')
      act(r)
      await settle()
      await r.clock.advance(2 * S)
      expect(a.attempts.length).toBeGreaterThanOrEqual(3)
      expect(ta.state).toBe('pending')
    }
  })
})

describe('what the owner says in its log, and what it keeps when a machine goes while an attach is open', () => {
  it('says once that a machine was not reached, with how far it got and how many wait, and again only when how far changes', async () => {
    let how: 'silent' | 'name' = 'silent'
    const m: FakeMachine = { answer: () => notReached(how), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [machineLost] })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm' })
    track(r.reach.wait(a))
    track(r.reach.wait(b))
    await settle()
    await r.clock.advance(2 * S)
    const lines = r.logs.filter((l) => l.includes('not reached'))
    expect(lines).toEqual(['[remote-helper] host-m: not reached (No answer); 2 waiting'])
    how = 'name'
    await r.clock.advance(10 * S)
    const after = r.logs.filter((l) => l.includes('not reached'))
    expect(after).toEqual(['[remote-helper] host-m: not reached (No answer); 2 waiting', '[remote-helper] host-m: not reached (Name not found); 2 waiting'])
  })

  it('a reading with no word says it with no brackets', async () => {
    const m: FakeMachine = { answer: () => notReached('lost'), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', script: [{ kind: 'machine', how: 'lost' }] })
    track(r.reach.wait(a))
    await settle()
    await r.clock.advance(2 * S)
    expect(r.logs.filter((l) => l.includes('not reached'))).toEqual(['[remote-helper] host-m: not reached; 1 waiting'])
  })

  it('a look made beside a round of attaches that lists tells the machine\'s record it answered, and starts no attach of its own', async () => {
    const sidA = 'a'.repeat(32)
    const sidB = 'b'.repeat(32)
    const m: FakeMachine = { answer: () => listedWith([holder(sidA), holder(sidB)]), lookMs: 0 }
    const reached: string[] = []
    const r = rig({ m }, { reached: (did) => { reached.push(did) } })
    // Tab A's own attach is open (the first try of the machine), and tab B waits for its result.
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid: sidA, attemptMs: 5 * S })
    const b = fakeWaiter(r.clock, { id: 'b', did: 'm', sid: sidB })
    track(r.reach.wait(a))
    track(r.reach.wait(b))
    await settle()
    expect(r.reach.stateOf('m')?.busy).toBe(true)
    await r.clock.advance(1 * S)
    r.reach.stale('m')
    const before = reached.length
    const look = await r.reach.ask('m')
    expect(look?.listing.ok).toBe(true)
    expect(reached.length).toBe(before + 1)
    expect(b.attempts.length).toBe(0)
  })

  it('a machine removed while an attach is open keeps its entry until that attach ends, so a tab that drops meanwhile attaches after it, never beside it', async () => {
    const sidC = 'c'.repeat(32)
    const m: FakeMachine = { answer: () => listedWith([holder(sidC)]), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', attemptMs: 5 * S })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(1 * S)
    r.reach.forget('m')
    await settle()
    expect(ta.state).toBe('rejected')
    expect(r.reach.snapshot().entries).toBe(1)
    const c = fakeWaiter(r.clock, { id: 'c', did: 'm', sid: sidC })
    const tc = track(r.reach.wait(c))
    await settle()
    expect(c.attempts.length).toBe(0)
    await r.clock.advance(10 * S)
    expect(tc.state).toBe('resolved')
    expect(c.attempts.length).toBe(1)
    // The attach that was open when the machine was removed settled nobody: its connection is let go of.
    expect(a.discarded.length).toBe(1)
  })
})

describe('a press and a wake start a tab\'s own count of attaches that failed on its own account afresh', () => {
  const tab = (sid: string) => ({ kind: 'attach' } as const)
  it.each([['a press', (r: Rig) => r.reach.press('m')], ['a wake', (r: Rig) => r.reach.resume()]] as const)('%s: two such failures, the machine out, then two more: the tab still waits', async (_name, act) => {
    const sid = 'a'.repeat(32)
    let helperRuns = 0
    // The machine's list lists the session, except for one look in which the helper there did not run (the machine is out, the tab's count stands).
    let n = 0
    const m: FakeMachine = { answer: () => (++n === 3 && helperRuns === 0 ? (helperRuns++, helperDidNotRun()) : listedWith([holder(sid)])), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', sid, script: [tab(sid), tab(sid), tab(sid), tab(sid), tab(sid), tab(sid)] })
    const ta = track(r.reach.wait(a))
    await settle()
    await r.clock.advance(3200)
    expect(ta.state).toBe('pending')
    expect(r.reach.stateOf('m')?.mode).toBe('out')
    act(r)
    await settle()
    await r.clock.advance(1 * S)
    // The count started afresh: the failures after it are the first and the second again, not the third and the fourth.
    expect(ta.state).toBe('pending')
  })
})

// REACH41 PR 6, merge check: a machine that needed a Check is held with the word of the final answer that stopped it (how). A press
// that lets go of it with no tab waiting (a new tab on a machine that answers: the app presses, then waits) must let go of that word
// too: how is the owner's sign that the machine is out (the Machines page reads Checking with how as Not reachable), and a machine
// that answers has none.
describe('a press out of Needs Check with nothing waiting lets go of how the machine was stopped', () => {
  it('a kept tab that stays is refused its sign-in and closed; then a press and a new tab on a machine that answers: no how while it attaches, and none after', async () => {
    let state: 'refuses' | 'answers' = 'refuses'
    const m: FakeMachine = { answer: () => (state === 'refuses' ? notReached('sign-in', 'it refused the sign-in') : listedWith([])), lookMs: 0 }
    const r = rig({ m })
    const first = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', stays: true, script: [machineLost] })
    track(r.reach.wait(first))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in' })
    // The user closes that tab: nothing waits, and the machine is still at Needs Check, still with its reason.
    r.reach.leave('tab-1')
    await settle()
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in', waiting: 0 })
    // It answers now. The user opens a new tab there: the app presses, then waits.
    state = 'answers'
    r.reach.press('m')
    const second = fakeWaiter(r.clock, { id: 'tab-2', did: 'm', attemptMs: 2 * S })
    const t2 = track(r.reach.wait(second))
    await settle()
    // The attach is open on a machine that answers: it is not held as stopped.
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'up', busy: true, how: null })
    expect(r.reach.machines().find((x) => x.did === 'm')).toMatchObject({ mode: 'up', busy: true, how: null })
    await r.clock.advance(3 * S)
    expect(t2.state).toBe('resolved')
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'up', how: null })
  })

  it('a press out of Needs Check with a tab still waiting starts a new outage as before: the machine is out, its tries run again', async () => {
    const m: FakeMachine = { answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 }
    const r = rig({ m })
    const a = fakeWaiter(r.clock, { id: 'a', did: 'm', stays: true, script: [machineLost] })
    track(r.reach.wait(a))
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'needs-check', how: 'sign-in', waiting: 1 })
    r.reach.press('m')
    await settle()
    expect(r.reach.stateOf('m')).toMatchObject({ mode: 'out', waiting: 1 })
  })
})
