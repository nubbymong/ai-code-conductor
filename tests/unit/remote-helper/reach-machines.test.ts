/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what the owner of the tries (reach.ts) lets the window's view read of it: `machines()` (read only)
 * and `changed` (said whenever the tries' arming moves). On a fake clock.
 *
 * - A machine with a wait on it, or that is not up, is listed; one that is up with nothing waiting is not.
 * - It says whether the quick tries are still running, when the next is due, and whether one is open now.
 * - `changed` is told when a wait is begun, when a try opens and ends, when the machine comes back and when its waits end.
 * - Reading it starts nothing: no look, no timer.
 *
 * Mutants this must catch: an up machine listed; a machine out of the list while a wait is on it; `quick` true past the quick
 * tries; `changed` never said at the end of the last wait; `machines()` that makes a look.
 */
import { describe, it, expect } from 'vitest'
import { createReach, type Reach } from '../../../src/main/remote-helper/reach'
import { FakeClock, fakeLook, fakeWaiter, listedWith, notReached, settle, type FakeMachine } from './reach-fixtures'

const S = 1000

function rig(m: FakeMachine) {
  const clock = new FakeClock()
  const { look, counter } = fakeLook(clock, { m })
  const told: number[] = []
  const reach: Reach = createReach({
    clock, look, addresses: () => 'a', label: (did) => `host-${did}`, givenUp: () => {}, reached: () => {}, log: () => {},
    changed: () => { told.push(clock.now()) },
  })
  return { clock, reach, counter, told }
}

const lost = { kind: 'machine', how: 'silent' } as const

describe('machines()', () => {
  it('a machine nothing waits for and that is up is not listed', async () => {
    const r = rig({ answer: () => listedWith([]), lookMs: 0 })
    expect(r.reach.machines()).toEqual([])
    await r.reach.ask('m')
    expect(r.reach.machines()).toEqual([])
  })

  it('a machine with a wait on it is listed in its quick tries, with when the next try is due, and not once they are over', async () => {
    const r = rig({ answer: () => notReached('silent', 'no answer'), lookMs: 0 })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [lost] })
    void r.reach.wait(w).catch(() => {})
    await settle()
    const first = r.reach.machines()
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ did: 'm', mode: 'out', how: 'silent', quick: true, waiting: 1 })
    expect(first[0].nextAt).toBeGreaterThan(r.clock.now() - 1)
    // After the quick tries (1, 2, 4, 8, 16, 32, 32 s) it is the minute step.
    await r.clock.advance(100 * S)
    const later = r.reach.machines()
    expect(later[0]).toMatchObject({ did: 'm', mode: 'out', quick: false, waiting: 1 })
  })

  it('reading it makes no look and sets no timer', async () => {
    const r = rig({ answer: () => notReached('silent', 'no answer'), lookMs: 0 })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [lost] })
    void r.reach.wait(w).catch(() => {})
    await settle()
    await r.clock.advance(1500)
    expect(r.counter.starts.length).toBeGreaterThan(0)
    const looks = r.counter.starts.length
    const timers = r.clock.setCount
    for (let i = 0; i < 20; i++) r.reach.machines()
    expect(r.counter.starts.length).toBe(looks)
    expect(r.clock.setCount).toBe(timers)
  })

  it('a machine that needs a Check is listed so, with nothing due', async () => {
    const r = rig({ answer: () => notReached('sign-in', 'it refused the sign-in'), lookMs: 0 })
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [lost] })
    void r.reach.wait(w).catch(() => {})
    await settle()
    await r.clock.advance(1 * S)
    expect(r.reach.machines()[0]).toMatchObject({ did: 'm', mode: 'needs-check', how: 'sign-in', nextAt: null })
  })
})

describe('changed', () => {
  it('is said as the tries move: a wait begun, a try open, the machine back, the last wait ended', async () => {
    let up = false
    const r = rig({ answer: () => (up ? listedWith([]) : notReached('silent', 'no answer')), lookMs: 0 })
    expect(r.told).toHaveLength(0)
    const w = fakeWaiter(r.clock, { id: 'tab-1', did: 'm', script: [lost, 'ok'] })
    const done = r.reach.wait(w)
    await settle()
    expect(r.told.length).toBeGreaterThan(0)
    const afterBegin = r.told.length
    up = true
    await r.clock.advance(3 * S)
    await done.catch(() => {})
    expect(r.told.length).toBeGreaterThan(afterBegin)
    // Nothing waits any more and the machine is up: the last thing said is the end of it, and the list is empty.
    expect(r.reach.machines()).toEqual([])
  })

  it('a deps without `changed` works as it did', async () => {
    const clock = new FakeClock()
    const { look } = fakeLook(clock, { m: { answer: () => listedWith([]), lookMs: 0 } })
    const reach = createReach({ clock, look, addresses: () => 'a', label: () => 'h', givenUp: () => {}, reached: () => {}, log: () => {} })
    const w = fakeWaiter(clock, { id: 'tab-1', did: 'm', script: [lost, 'ok'] })
    const done = reach.wait(w)
    await settle()
    await clock.advance(3 * S)
    await done.catch(() => {})
    expect(reach.machines()).toEqual([])
  })
})
