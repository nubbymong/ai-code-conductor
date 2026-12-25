/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): what main tells the app's window of the machines tabs wait for (reach-push.ts, shared/reach-view.ts).
 *
 * - The view is sent on change only, never twice the same; a window that reloaded reads the one now.
 * - A try that is open reads Checking, and main holds that word for at least a second, on the owner's own clock (no other timer):
 *   a try over in a few milliseconds is still seen, and the word ends by itself when the second is over.
 * - Reconnecting is a machine in its quick tries; Unreachable once they are over; Needs Check never gives way to Checking.
 * - A machine with nothing wrong is in no list; the four tab lists carry ids only, sorted.
 * - The strict reader (what the preload does with it): anything but the shape is null.
 *
 * Mutants this must catch: a view sent again when nothing changed; a Checking that lasts under a second or never ends; a second timer
 * of main's own; Needs Check read as Checking; an up machine listed; a reader that lets an unknown state, a non-number `since` or a
 * non-string id through; a view and its hold's timer worked from two readings of the clock; a hold kept for as long as the clock was
 * set back.
 */

import { describe, it, expect } from 'vitest'
import { createReachPush, REACH_CHECKING_HOLD_MS } from '../../../src/main/remote-helper/reach-push'
import type { ReachMachineView } from '../../../src/main/remote-helper/reach'
import { EMPTY_REACH_VIEW, readReachView, sameReachView, type ReachView } from '../../../src/shared/reach-view'
import { FakeClock } from './reach-fixtures'

const machine = (over: Partial<ReachMachineView> = {}): ReachMachineView => ({
  did: 'm1', mode: 'out', how: 'silent', quick: true, nextAt: 5_000, waiting: 1, busy: false, ...over,
})

function rig(initial: ReachMachineView[] = []) {
  const clock = new FakeClock()
  const state = {
    machines: initial,
    tabs: { waiting: [] as string[], taken: [] as string[], ended: [] as string[], notMade: [] as string[] },
  }
  const sent: ReachView[] = []
  const push = createReachPush({ clock, machines: () => state.machines, tabs: () => state.tabs, send: (v) => { sent.push(v) } })
  return { clock, state, sent, push }
}

describe('what is sent', () => {
  it('a machine in its quick tries reads Reconnecting, and the same view is never sent twice', () => {
    const r = rig([machine()])
    r.state.tabs.waiting = ['b', 'a']
    r.push.changed()
    r.push.changed()
    r.push.changed()
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0]).toMatchObject({ machines: [{ did: 'm1', state: 'reconnecting', how: 'silent', nextAt: 5_000 }], waiting: ['a', 'b'], taken: [], ended: [], notMade: [] })
  })

  it('a change of who stands where is sent once, and nothing else is', () => {
    const r = rig([machine()])
    r.push.changed()
    r.state.tabs.ended = ['t1']
    r.push.changed()
    r.push.changed()
    expect(r.sent).toHaveLength(2)
    expect(r.sent[1].ended).toEqual(['t1'])
    expect(r.sent[1].machines[0].since).toBe(r.sent[0].machines[0].since)
  })

  it('the quick tries over read Unreachable; the minute step is still Unreachable', () => {
    const r = rig([machine({ quick: false, nextAt: 60_000 })])
    r.push.changed()
    expect(r.sent[0].machines[0].state).toBe('unreachable')
  })

  it('a machine that is up and has no wait on it is in no list; the lists carry ids only', () => {
    const r = rig([machine({ mode: 'up', waiting: 0, how: null, nextAt: null })])
    r.state.tabs.notMade = ['z']
    r.push.changed()
    expect(r.sent[0].machines).toEqual([])
    expect(r.sent[0].notMade).toEqual(['z'])
    expect(JSON.stringify(r.sent[0])).not.toMatch(/ssh|host|@/)
  })

  it('Needs Check is told as it is, with no Checking over it', () => {
    const r = rig([machine({ mode: 'needs-check', quick: false, nextAt: null, how: 'refused' })])
    r.push.changed()
    expect(r.sent[0].machines[0]).toMatchObject({ state: 'needs-check', how: 'refused' })
    expect(r.sent[0].machines[0].nextAt).toBeUndefined()
  })

  it('a window that reloaded reads the view now', () => {
    const r = rig([machine()])
    expect(r.push.current().machines[0].state).toBe('reconnecting')
    r.push.changed()
    expect(r.push.current()).toEqual(r.sent[0])
  })
})

describe('Checking is seen', () => {
  it('a try open reads Checking, and stays Checking for a second after it is over, then reads what the machine is', async () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    expect(r.sent.at(-1)!.machines[0].state).toBe('checking')
    // The try ends in 20 ms (the owner's own notice of it): still Checking.
    await r.clock.advance(20)
    r.state.machines = [machine({ busy: false, nextAt: 7_000 })]
    r.push.changed()
    expect(r.push.current().machines[0].state).toBe('checking')
    await r.clock.advance(REACH_CHECKING_HOLD_MS - 100)
    expect(r.push.current().machines[0].state).toBe('checking')
    // The hold ends by itself, on the owner's clock, and the window is told with no one asking.
    const before = r.sent.length
    await r.clock.advance(200)
    expect(r.sent.length).toBe(before + 1)
    expect(r.sent.at(-1)!.machines[0].state).toBe('reconnecting')
    // Nothing is left armed.
    expect(r.clock.armed).toBe(0)
  })

  it('a try that is open for longer than a second stays Checking all along', async () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    await r.clock.advance(5_000)
    r.push.changed()
    expect(r.push.current().machines[0].state).toBe('checking')
  })

  it('a machine that went up in that second is still told Checking for the rest of it, then is in no list', async () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    r.state.machines = []
    r.push.changed()
    expect(r.push.current().machines.map((m) => m.state)).toEqual(['checking'])
    await r.clock.advance(REACH_CHECKING_HOLD_MS + 50)
    expect(r.sent.at(-1)!.machines).toEqual([])
  })

  it('the hold uses the owner\'s clock alone: stop clears it, and nothing is sent after', async () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    r.state.machines = [machine({ busy: false })]
    r.push.changed()
    expect(r.clock.armed).toBe(1)
    r.push.stop()
    expect(r.clock.armed).toBe(0)
    const n = r.sent.length
    r.push.changed()
    await r.clock.advance(5_000)
    expect(r.sent.length).toBe(n)
  })

  it('a hold whose timer fires a millisecond early still ends, when the clock moves on while the view is worked out', async () => {
    // The app's timer and its clock can disagree by a millisecond: here each of the owner's timers fires 1 ms early, and the
    // clock moves 1 ms between the first and the second reading of that firing.
    class EarlyTimerClock extends FakeClock {
      private moves = false
      override now(): number {
        const at = this.t
        if (this.moves) { this.moves = false; this.t += 1 }
        return at
      }
      override setTimer(fn: () => void, ms: number): unknown {
        return super.setTimer(() => { this.moves = true; fn() }, ms - 1)
      }
    }
    const clock = new EarlyTimerClock()
    let machines = [machine({ busy: true })]
    const sent: ReachView[] = []
    const push = createReachPush({ clock, machines: () => machines, tabs: () => ({ waiting: [], taken: [], ended: [], notMade: [] }), send: (v) => { sent.push(v) } })
    push.changed()
    // The try is over; nothing but the hold's own timer works the view out again.
    machines = [machine({ busy: false })]
    push.changed()
    expect(sent.at(-1)!.machines[0].state).toBe('checking')
    await clock.advance(REACH_CHECKING_HOLD_MS + 50)
    expect(sent.at(-1)!.machines[0].state).toBe('reconnecting')
    expect(clock.armed).toBe(0)
  })

  it('a clock set back does not stretch a held Checking, and the old hold does not come back when the clock reaches it', async () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    r.state.machines = [machine({ busy: false, quick: false })]
    // The clock is set back by a minute (the user, a time service) while the hold is on.
    r.clock.t -= 60_000
    r.push.changed()
    expect(r.sent.at(-1)!.machines[0].state).toBe('unreachable')
    expect(r.clock.armed).toBe(0)
    await r.clock.advance(60_000 + REACH_CHECKING_HOLD_MS / 2)
    expect(r.push.current().machines[0].state).toBe('unreachable')
    r.push.changed()
    expect(r.sent.at(-1)!.machines[0].state).toBe('unreachable')
  })

  it('nor the held Checking of a machine that is no longer in the list', () => {
    const r = rig([machine({ busy: true })])
    r.push.changed()
    r.state.machines = []
    r.clock.t -= 60_000
    r.push.changed()
    expect(r.sent.at(-1)!.machines).toEqual([])
    expect(r.clock.armed).toBe(0)
  })
})

describe('the reader (the preload\'s one check of what main sent)', () => {
  const good: ReachView = { machines: [{ did: 'm1', state: 'unreachable', how: 'silent', since: 12, nextAt: 40 }], waiting: ['a'], taken: [], ended: ['b'], notMade: [] }

  it('reads the shape as it is', () => {
    expect(readReachView(good)).toEqual(good)
    expect(readReachView(EMPTY_REACH_VIEW)).toEqual(EMPTY_REACH_VIEW)
    expect(sameReachView(good, JSON.parse(JSON.stringify(good)))).toBe(true)
  })

  it('anything else is nothing', () => {
    for (const bad of [
      null, undefined, 'x', 1, [], {},
      { ...good, machines: 'm' },
      { ...good, machines: [{ ...good.machines[0], state: 'Unreachable' }] },
      { ...good, machines: [{ ...good.machines[0], state: 'gaveup' }] },
      { ...good, machines: [{ ...good.machines[0], since: '12' }] },
      { ...good, machines: [{ ...good.machines[0], since: Infinity }] },
      { ...good, machines: [{ ...good.machines[0], did: '' }] },
      { ...good, machines: [{ ...good.machines[0], how: 'nope' }] },
      { ...good, machines: [{ ...good.machines[0], nextAt: 'soon' }] },
      { ...good, machines: [null] },
      { ...good, waiting: 'a' },
      { ...good, waiting: [1] },
      { ...good, taken: [''] },
      { ...good, ended: [{}] },
      { ...good, notMade: undefined },
      { ...good, waiting: Array.from({ length: 4001 }, (_, i) => `t${i}`) },
    ]) expect(readReachView(bad), JSON.stringify(bad)?.slice(0, 80)).toBeNull()
  })

  it('the tabs that need a Check alone are read as strictly as the other lists, and may be absent', () => {
    expect(readReachView({ ...good, check: ['a'] })).toEqual({ ...good, check: ['a'] })
    expect(readReachView(good)).not.toHaveProperty('check')
    for (const check of ['a', [1], [''], [{}], Array.from({ length: 4001 }, (_, i) => `t${i}`)]) expect(readReachView({ ...good, check })).toBeNull()
  })

  it('an unknown extra field is left out, not passed on', () => {
    const out = readReachView({ ...good, extra: 'x', machines: [{ ...good.machines[0], host: 'pi.lan' }] })!
    expect(JSON.stringify(out)).not.toContain('pi.lan')
    expect(out).not.toHaveProperty('extra')
  })
})
