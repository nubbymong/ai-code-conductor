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
import { FakeClock, fakeLook, fakeWaiter, holder, listedWith, notReached, settle, type FakeMachine, type LookCounter } from './reach-fixtures'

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
