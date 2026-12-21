/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 1): the left-running cards join the owner of the tries (src/main/remote-helper/reach-cards.ts).
 *
 * A card of a session the machine's helper keeps (mux 'helper', with its device id) is a waiter of the one owner while its machine is
 * out or not looked at yet: the owner's look settles it, as it settles a tab, Ready where the machine lists the session and Ended where
 * it answers and does not. Main reads the cards from the saved state (each save, and the first load), never from an address the window
 * sends: a card names its machine by its device id, looked up in main's own records.
 *
 * What it must catch: a card read from a state that is not a helper card, a device id that is not a device id, a live tab, or the 201st;
 * a try for each card instead of one for the machine; a card that attaches (nothing is there to attach); a card that tells the Services
 * card that a tab gave up its link; Ended brought back to life by a later list; a card of a machine that is not added that makes a try;
 * a card taken off the list that goes on being tried for; a press for an id main did not hand out.
 */
import { describe, it, expect } from 'vitest'
import { createReach, type Reach, type ReachWaiter } from '../../../src/main/remote-helper/reach'
import { CARDS_MAX, createReachCards, readCards, type ReachCards } from '../../../src/main/remote-helper/reach-cards'
import { FakeClock, fakeLook, fakeWaiter, holder, listedWith, notReached, settle, type FakeMachine } from './reach-fixtures'

const S = 1000
const MIN = 60 * S
const HOUR = 60 * MIN
const A = 'a'.repeat(32)
const B = 'b'.repeat(32)

const card = (id: string, did: string | null = A, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  sessionId: id, host: 'h.lan', username: 'u', remotePath: '~', mux: 'helper', label: id, detachedAt: 1, ...(did ? { did } : {}), ...extra,
})

describe('what main reads of the saved state', () => {
  it('a helper card by its session id and its machine\'s device id, and nothing else of it', () => {
    const refs = readCards({ sessions: [], detachedRemotes: [card('c1', A, { host: '203.0.113.9', accountEmail: 'x@y.z' })] })
    expect(refs).toEqual([{ id: 'c1', did: A }])
  })

  it('skips a card that is not a helper one, has no usable device id or session id, is not an object, or is a tab that is open', () => {
    const refs = readCards({
      sessions: [{ id: 'open1' }, null, { id: 7 }],
      detachedRemotes: [
        card('tmux1', A, { mux: 'tmux' }),
        card('nodid', null),
        card('shortdid', 'abc'),
        card('upper', 'A'.repeat(32)),
        card('bad id!', A),
        card('', A),
        card('x'.repeat(201), A),
        card('open1', A),
        null, 'text', 42, [],
        card('ok', B),
      ],
    })
    expect(refs).toEqual([{ id: 'ok', did: B }])
  })

  it('reads at most 200 cards, malformed ones not counted, and one session once', () => {
    const many = Array.from({ length: 300 }, (_, i) => card(`c${i}`))
    expect(readCards({ detachedRemotes: [null, ...many] })).toHaveLength(CARDS_MAX)
    expect(CARDS_MAX).toBe(200)
    expect(readCards({ detachedRemotes: [card('twice'), card('twice', B)] })).toEqual([{ id: 'twice', did: A }])
  })

  it('anything that is not a saved state reads as no card', () => {
    for (const s of [null, undefined, 'x', 3, [], {}, { detachedRemotes: 'x' }, { detachedRemotes: {} }]) expect(readCards(s)).toEqual([])
  })
})

interface Rig {
  clock: FakeClock
  reach: Reach
  cards: ReachCards
  counter: ReturnType<typeof fakeLook>['counter']
  machines: Record<string, FakeMachine>
  added: Set<string>
  given: string[]
  changes: { n: number }
  waiters: ReachWaiter<unknown>[]
}

function rig(machines: Record<string, FakeMachine>): Rig {
  const clock = new FakeClock()
  const { look, counter } = fakeLook(clock, machines)
  const given: string[] = []
  const changes = { n: 0 }
  let cardsOf: ReachCards | null = null
  const reach = createReach({ clock, look, addresses: () => 'a', label: (d) => `host-${d.slice(0, 2)}`, givenUp: (d) => { given.push(d) }, reached: (d, seen) => { cardsOf?.looked(d, seen) }, log: () => {} })
  // The cards hand the owner their waiters: seen here, to say what they are.
  const waiters: ReachWaiter<unknown>[] = []
  const seen: Reach = { ...reach, wait: (w, o) => { waiters.push(w as ReachWaiter<unknown>); return reach.wait(w, o) } }
  const added = new Set(Object.keys(machines))
  const cards = createReachCards({
    reach: seen,
    machineAdded: (did) => added.has(did),
    sidOf: (id) => `sid-${id}`,
    pressMachine: (did) => reach.press(did),
    changed: () => { changes.n += 1 },
    log: () => {},
  })
  cardsOf = cards
  return { clock, reach, cards, counter, machines, added, given, changes, waiters }
}

const refsOf = (...ids: string[]): Array<{ id: string; did: string }> => ids.map((id) => ({ id, did: A }))
const silent = (): FakeMachine => ({ answer: () => notReached('silent'), lookMs: 0 })

describe('a card waits for its machine and is settled by what the machine lists', () => {
  it('a machine that answers and lists the session: Ready; one it does not list: Ended; nothing is attached either way', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: ['c1'], ended: ['c2'] })
    expect(r.counter.starts).toHaveLength(1)
    // Both settled: nothing waits, no timer is armed, and no look is made again by itself.
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(1)
  })

  it('its waiter only reads: kept, settled by the list, parked at a final answer, with nothing of its own to attach', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.cards.set(refsOf('c1'))
    const w = r.waiters[0]
    expect(w.id).toBe('card:c1')
    expect(w.did).toBe(A)
    expect(w.sid).toBe('sid-c1')
    expect(w.kept).toBe(true)
    expect(w.stays).toBe(true)
    expect((w as { lookOnly?: boolean }).lookOnly).toBe(true)
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1'])
  })

  it('a holder with nothing launched in it, or one with an away clock, is not a session to come back to: Ended', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1', { child: 'waiting' }), holder('sid-c2', { untilEnded: false })]), lookMs: 0 } })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1', 'c2'] })
  })

  it('ten cards of one machine that does not answer make the tries of one: never two at once, and never one more for each card', async () => {
    const one = rig({ [A]: silent() })
    one.cards.set(refsOf('c0'))
    await one.clock.advance(5 * 60 * S)
    const ten = rig({ [A]: silent() })
    ten.cards.set(refsOf(...Array.from({ length: 10 }, (_, i) => `c${i}`)))
    await ten.clock.advance(5 * 60 * S)
    expect(one.counter.starts.length).toBeGreaterThan(7)
    expect(ten.counter.starts).toEqual(one.counter.starts)
    expect(ten.counter.maxInFlight).toBe(1)
    expect(ten.cards.view()).toEqual({ ready: [], ended: [] })
  })

  it('then answers once it is back: each card that is listed is Ready, each that is not is Ended', async () => {
    const m = silent()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(20 * S)
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    m.answer = () => listedWith([holder('sid-c2')])
    await r.clock.advance(60 * S)
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('never tells the Services card that a tab gave up its link, however long the machine is out', async () => {
    const r = rig({ [A]: silent() })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(3 * HOUR)
    expect(r.given).toEqual([])
    expect(r.reach.stateOf(A)?.mode).toBe('out')
  })

  it('a final answer (a refused sign-in) parks the card with the machine: no try by itself, and a press goes on', async () => {
    const m: FakeMachine = { answer: () => notReached('sign-in', 'permission denied'), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(60 * S)
    expect(r.reach.stateOf(A)?.mode).toBe('needs-check')
    const looks = r.counter.starts.length
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(looks)
    // The card still waits (it is not Ended, not Ready); the press asks the owner to try now.
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    m.answer = () => listedWith([holder('sid-c1')])
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(5 * S)
    expect(r.cards.view().ready).toEqual(['c1'])
  })
})

describe('Ended stays Ended, and a card leaves when it is gone from the list', () => {
  it('a later list that holds the session does not bring an Ended card back, and set() again with the same card changes nothing', async () => {
    const m: FakeMachine = { answer: () => listedWith([]), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.cards.view().ended).toEqual(['c1'])
    m.answer = () => listedWith([holder('sid-c1')])
    r.cards.set(refsOf('c1'))
    // A later list is taken (an asker's, 11 s on, so it is a new look), and it holds the session.
    await r.clock.advance(11 * S)
    const later = await r.reach.ask(A)
    expect(later?.listing.ok === true && later.listing.sessions.length === 1).toBe(true)
    expect(r.counter.starts).toHaveLength(2)
    await r.clock.advance(HOUR)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1'] })
    expect(r.counter.starts).toHaveLength(2)
  })

  it('a card taken off the list (removed, or opened) is not tried for: with none left the try is aborted and the timer cleared', async () => {
    const r = rig({ [A]: { answer: () => notReached('silent'), lookMs: 8 * S } })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(1 * S)
    expect(r.reach.snapshot().flights).toBe(1)
    r.cards.set(refsOf('c2'))
    expect(r.reach.snapshot().waiters).toBe(1)
    r.cards.set([])
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, flights: 0, timers: 0 })
    const looks = r.counter.starts.length
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(looks)
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    expect(r.cards.has('c1')).toBe(false)
  })

  it('a card that was Ready or Ended and is taken off the list leaves the view', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: ['c1'], ended: ['c2'] })
    r.cards.set(refsOf('c2'))
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c2'] })
  })

  it('a machine this app has not added: its cards make no try and have no state; once it is added, the next save has them wait', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.added.delete(A)
    r.cards.set(refsOf('c1'))
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(0)
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    expect(r.cards.has('c1')).toBe(true)
    r.added.add(A)
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1'])
  })

  it('a machine removed while its cards wait: they wait on nothing, the try is stopped, and they have no state', async () => {
    const r = rig({ [A]: silent() })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(10 * S)
    r.added.delete(A)
    r.reach.forget(A)
    await settle()
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
    const looks = r.counter.starts.length
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(looks)
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    expect(r.cards.has('c1')).toBe(true)
  })

  it('tells the window of a change, and of none when nothing changed', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.cards.set(refsOf('c1'))
    const before = r.changes.n
    await r.clock.advance(0)
    expect(r.changes.n).toBeGreaterThan(before)
    const after = r.changes.n
    r.cards.set(refsOf('c1'))
    expect(r.changes.n).toBe(after)
  })
})

describe('the press on a card (a card id main handed out, from its own saved state)', () => {
  it('an id main did not hand out is gone, and so is a card of a machine this app has not added', async () => {
    const r = rig({ [A]: silent() })
    r.cards.set(refsOf('c1'))
    expect(r.cards.press('nope')).toBe('gone')
    expect(r.cards.press('')).toBe('gone')
    expect(r.cards.press('card:c1')).toBe('gone')
    r.added.delete(A)
    r.cards.set(refsOf('c3'))
    expect(r.cards.press('c3')).toBe('gone')
  })

  it('an Ended card answers ended and tries nothing', async () => {
    const r = rig({ [A]: { answer: () => listedWith([]), lookMs: 0 } })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    const looks = r.counter.starts.length
    expect(r.cards.press('c1')).toBe('ended')
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(looks)
  })

  it('a card that waits on a machine that is out: the owner tries it now, the quick tries afresh', async () => {
    const r = rig({ [A]: silent() })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(20 * 60 * S)
    const s = r.reach.stateOf(A)!
    expect(s.step).toBeGreaterThan(7)
    const looks = r.counter.starts.length
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.reach.stateOf(A)!.step).toBeLessThan(s.step)
  })

  it('a Ready card: the press looks again, and the card keeps Ready until the look says otherwise', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.cards.press('c1')).toBe('started')
    expect(r.cards.view().ready).toEqual(['c1'])
    m.answer = () => listedWith([])
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1'] })
  })

  it('a card that is not waiting itself (Ready) on a machine a tab made unreachable: the press tries the machine now, the quick tries afresh', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1'])
    // The machine goes silent and a tab waits for it: the machine is out at the slow step, and the card waits for nothing.
    m.answer = () => notReached('silent')
    const tab = fakeWaiter(r.clock, { id: 'tab', did: A, sid: 'sid-tab', script: [{ kind: 'machine', how: 'silent' }] })
    void r.reach.wait(tab).catch(() => undefined)
    await r.clock.advance(0) // the tab's own first try is made before time moves on
    await r.clock.advance(30 * MIN)
    const out = r.reach.stateOf(A)!
    expect(out.mode).toBe('out')
    expect(out.step).toBeGreaterThan(22)
    const looks = r.counter.starts.length
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.reach.stateOf(A)!.step).toBeLessThan(out.step)
  })

  it('the same on a machine at Needs Check because of a tab: the press leaves Needs Check and looks now; one look, never two at once', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1'])
    // A tab's own try is refused at sign-in: the machine needs a Check, and nothing is tried by itself.
    m.answer = () => notReached('sign-in', 'permission denied')
    const tab = fakeWaiter(r.clock, { id: 'tab', did: A, sid: 'sid-tab', script: [{ kind: 'final', how: 'sign-in' }] })
    void r.reach.wait(tab).catch(() => undefined)
    await r.clock.advance(0)
    await r.clock.advance(2 * MIN)
    expect(r.reach.stateOf(A)?.mode).toBe('needs-check')
    const looks = r.counter.starts.length
    await r.clock.advance(HOUR)
    expect(r.counter.starts.length).toBe(looks)
    m.answer = () => listedWith([holder('sid-c1')])
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(0)
    expect(r.counter.starts.length).toBe(looks + 1)
    expect(r.reach.stateOf(A)?.mode).not.toBe('needs-check')
    expect(r.counter.maxInFlight).toBe(1)
    expect(r.cards.view().ready).toEqual(['c1'])
  })
})

describe('a press on a card that already waits on a look the 10 seconds deferred (2.1.3-beta.42, PR 6: a press looks now)', () => {
  it('looks at once, not when the 10 seconds are over: the user\'s own press is never deferred', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c2')]), lookMs: 0 } })
    await r.reach.ask(A)
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    // c1 is not listed by the answer 2 s old, which an old answer never settles: it waits, and its look is owed 10 s after the last one.
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: [] })
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(3 * S)
    expect(r.counter.starts).toHaveLength(1)
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(0)
    expect(r.counter.starts, 'the press looks now').toHaveLength(2)
    // That look settles it (c1 is not listed: Ended), and the deferred look that was owed is not made again on top of it.
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(2)
  })

  it('two presses at once (before the owner\'s timer fires) make one look', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c2')]), lookMs: 500 } })
    const asked = r.reach.ask(A)
    await r.clock.advance(500)
    await asked
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    await r.clock.advance(3 * S)
    const before = r.counter.starts.length
    expect(r.cards.press('c1')).toBe('started')
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(100)
    expect(r.counter.starts.length).toBe(before + 1)
    expect(r.counter.maxInFlight).toBeLessThanOrEqual(1)
    await r.clock.advance(HOUR)
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
  })

  it('a second press while its look is IN FLIGHT (500 ms into it) never makes a second look beside it: the looks run one after the other', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c2')]), lookMs: 500 } })
    const asked = r.reach.ask(A)
    await r.clock.advance(500)
    await asked
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    await r.clock.advance(3 * S)
    const before = r.counter.starts.length
    expect(r.cards.press('c1')).toBe('started')
    // The press's timer fires and its look begins (it takes 500 ms): the card is pressed again in the middle of it.
    await r.clock.advance(100)
    expect(r.counter.starts.length, 'the first press looks now').toBe(before + 1)
    expect(r.counter.inFlight, 'the look is open').toBe(1)
    expect(r.cards.press('c1')).toBe('started')
    await r.clock.advance(100)
    expect(r.counter.maxInFlight, 'never two at once').toBeLessThanOrEqual(1)
    await r.clock.advance(HOUR)
    expect(r.counter.maxInFlight, 'never two at once, in the end either').toBeLessThanOrEqual(1)
    expect(r.counter.starts.length - before, 'at most one more look for the second press, after the first').toBeLessThanOrEqual(2)
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
  })
})

describe('a card joins the owner\'s one look (no second look inside the 10 seconds)', () => {
  it('cards that enter the saved state within 10 s of a look that listed them are Ready by that look: no second look', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1'), holder('sid-c2')]), lookMs: 0 } })
    await r.reach.ask(A) // the Machines page's list, say
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: ['c1', 'c2'], ended: [] })
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(1)
    expect(r.reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('an answer under 10 s old that does not list a card never makes it Ended: the owner looks again, 10 s after the last look ended (not began), once', async () => {
    // The look takes 3 s, so the 10 s run from its end (t = 3 s) and not from its start: the second look is at 13 s, not at 10 s.
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c2')]), lookMs: 3 * S } })
    const first = r.reach.ask(A)
    await r.clock.advance(3 * S)
    await first
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    // c2 is Ready by the answer; c1 is not listed there, which an old answer never settles: no state yet, no look yet.
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: [] })
    expect(r.counter.starts).toHaveLength(1)
    // 12 s after the first look began and 9 s after it ended: not yet.
    await r.clock.advance(7 * S)
    expect(r.counter.starts).toHaveLength(1)
    // 13 s after it began, 10 s after it ended: the look, which takes its 3 s to say c1 is gone.
    await r.clock.advance(1 * S)
    expect(r.counter.starts).toHaveLength(2)
    await r.clock.advance(3 * S)
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(2)
  })

  it('an answer under 10 s old that lists a card\'s holder with nothing launched in it, or with an away clock, does not make it Ready: it is owed the look, and the look says Ended', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1', { child: 'waiting' }), holder('sid-c2', { untilEnded: false })]), lookMs: 0 } })
    await r.reach.ask(A)
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(2 * S)
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    // The answer names both holders, but neither is a session to come back to: not Ready from it, and (an old answer never ends a card) not Ended yet.
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    expect(r.counter.starts).toHaveLength(1)
    // The look the cards are owed comes 10 s after the last one, and it is the look that ends them.
    await r.clock.advance(7 * S)
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(1 * S)
    expect(r.counter.starts).toHaveLength(2)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1', 'c2'] })
    await r.clock.advance(HOUR)
    expect(r.counter.starts).toHaveLength(2)
  })

  it('a save loop that takes a card away and puts it back, a hundred times in 10 s, makes at most two looks of the machine, never two at once', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 500 } })
    for (let i = 0; i < 100; i++) {
      r.cards.set(refsOf('c1'))
      await r.clock.advance(50)
      r.cards.set([])
      await r.clock.advance(50)
    }
    r.cards.set(refsOf('c1'))
    await r.clock.advance(12 * S)
    expect(r.counter.starts.length).toBeLessThanOrEqual(2)
    expect(r.counter.maxInFlight).toBe(1)
    expect(r.cards.view().ready).toEqual(['c1'])
  })

  it('two machines whose cards are taken away and put back in turn, fifty times in 10 s, make at most two looks each: the owner keeps what it knows of a machine looked at lately', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-a1')]), lookMs: 500 }, [B]: { answer: () => listedWith([holder('sid-b1')]), lookMs: 500 } })
    for (let i = 0; i < 50; i++) {
      r.cards.set([{ id: 'a1', did: A }])
      await r.clock.advance(100)
      r.cards.set([{ id: 'b1', did: B }])
      await r.clock.advance(100)
    }
    r.cards.set([{ id: 'a1', did: A }, { id: 'b1', did: B }])
    await r.clock.advance(12 * S)
    expect(r.counter.byDid[A].length).toBeLessThanOrEqual(2)
    expect(r.counter.byDid[B].length).toBeLessThanOrEqual(2)
    expect(r.counter.maxInFlight).toBeLessThanOrEqual(2)
    expect(r.cards.view().ready).toEqual(['a1', 'b1'])
  })

  it('cards that wait on a machine nobody has looked at yet look at once (nothing to join), and ten of them are one look', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c0')]), lookMs: 0 } })
    r.cards.set(refsOf(...Array.from({ length: 10 }, (_, i) => `c${i}`)))
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(1)
    expect(r.cards.view().ready).toEqual(['c0'])
    expect(r.cards.view().ended).toHaveLength(9)
  })
})

describe('what a list says of a Ready card, whoever asked for it', () => {
  const two = (): FakeMachine => ({ answer: () => listedWith([holder('sid-c1'), holder('sid-c2')]), lookMs: 0 })

  it('a list that no longer names a Ready card\'s session makes it Ended at once, though no card waits: the window is told, and the counters follow', async () => {
    const m = two()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: ['c1', 'c2'], ended: [] })
    await r.clock.advance(MIN)
    m.answer = () => listedWith([holder('sid-c2')]) // c1's session ended there
    const told = r.changes.n
    await r.reach.ask(A) // the Machines page's list: nothing waits for it
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
    expect(r.changes.n).toBeGreaterThan(told)
    expect(r.counter.starts).toHaveLength(2)
  })

  it('a holder with nothing launched, or one with an away clock, in a later list is no session to come back to: Ended too', async () => {
    const m = two()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    await r.clock.advance(MIN)
    m.answer = () => listedWith([holder('sid-c1', { child: 'waiting' }), holder('sid-c2', { untilEnded: false })])
    await r.reach.ask(A)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1', 'c2'] })
  })

  it('Ended stays Ended: a later list that names the session again does not bring the card back', async () => {
    const m = two()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    await r.clock.advance(MIN)
    m.answer = () => listedWith([holder('sid-c2')])
    await r.reach.ask(A)
    expect(r.cards.view().ended).toEqual(['c1'])
    await r.clock.advance(MIN)
    m.answer = () => listedWith([holder('sid-c1'), holder('sid-c2')])
    await r.reach.ask(A)
    expect(r.counter.starts).toHaveLength(3)
    expect(r.cards.view()).toEqual({ ready: ['c2'], ended: ['c1'] })
  })

  it('a list that names every Ready card, or that did not answer, changes nothing and tells the window nothing', async () => {
    const m = two()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    await r.clock.advance(MIN)
    const told = r.changes.n
    await r.reach.ask(A)
    await r.clock.advance(MIN)
    m.answer = () => notReached('silent')
    await r.reach.ask(A)
    expect(r.cards.view()).toEqual({ ready: ['c1', 'c2'], ended: [] })
    expect(r.changes.n).toBe(told)
  })

  it('only the cards of the machine the list is of: another machine\'s cards are not asked', async () => {
    const r = rig({ [A]: two(), [B]: { answer: () => listedWith([holder('sid-d1')]), lookMs: 0 } })
    r.cards.set([...refsOf('c1', 'c2'), { id: 'd1', did: B }])
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1', 'c2', 'd1'])
    await r.clock.advance(MIN)
    ;(r.machines[A] as FakeMachine).answer = () => listedWith([])
    await r.reach.ask(A)
    expect(r.cards.view()).toEqual({ ready: ['d1'], ended: ['c1', 'c2'] })
  })

  it('a card whose machine is then removed has no state at all, Ready or Ended', async () => {
    const m = two()
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1', 'c2'))
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1', 'c2'])
    r.added.delete(A)
    expect(r.cards.view()).toEqual({ ready: [], ended: [] })
    expect(r.cards.press('c1')).toBe('gone')
    expect(r.cards.has('c1')).toBe(true)
  })
})

describe('the window coming to the front', () => {
  it('a Ready card whose machine answered 5 minutes ago or more is looked at again; sooner, nothing', async () => {
    const m: FakeMachine = { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 }
    const r = rig({ [A]: m })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(1)
    r.cards.refresh()
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(5 * MIN - 1)
    r.cards.refresh()
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(1)
    await r.clock.advance(1)
    // The card is Ready meanwhile, and the look is the machine's own.
    r.cards.refresh()
    expect(r.cards.view().ready).toEqual(['c1'])
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(2)
    // Its session ended meanwhile: the look says so, and the card is Ended.
    m.answer = () => listedWith([])
    await r.clock.advance(5 * MIN)
    r.cards.refresh()
    await r.clock.advance(0)
    expect(r.cards.view()).toEqual({ ready: [], ended: ['c1'] })
  })

  it('one look for the machine, whatever number of its cards is Ready', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1'), holder('sid-c2'), holder('sid-c3')]), lookMs: 0 } })
    r.cards.set(refsOf('c1', 'c2', 'c3'))
    await r.clock.advance(0)
    expect(r.cards.view().ready).toEqual(['c1', 'c2', 'c3'])
    await r.clock.advance(6 * MIN)
    r.cards.refresh()
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(2)
  })

  it('no card, only Ended cards, or a machine that is out and tried already: nothing is looked at because of it', async () => {
    const none = rig({ [A]: { answer: () => listedWith([]), lookMs: 0 } })
    none.cards.refresh()
    await none.clock.advance(HOUR)
    expect(none.counter.starts).toHaveLength(0)
    none.cards.set(refsOf('c1'))
    await none.clock.advance(0)
    expect(none.cards.view().ended).toEqual(['c1'])
    await none.clock.advance(HOUR)
    none.cards.refresh()
    await none.clock.advance(0)
    expect(none.counter.starts).toHaveLength(1)
    const out = rig({ [A]: silent() })
    out.cards.set(refsOf('c1'))
    await out.clock.advance(20 * S)
    const looks = out.counter.starts.length
    out.cards.refresh()
    expect(out.reach.snapshot().waiters).toBe(1)
    await out.clock.advance(0)
    expect(out.counter.starts).toHaveLength(looks)
  })

  it('a machine this app has not added, or one removed, is not looked at', async () => {
    const r = rig({ [A]: { answer: () => listedWith([holder('sid-c1')]), lookMs: 0 } })
    r.cards.set(refsOf('c1'))
    await r.clock.advance(6 * MIN)
    r.added.delete(A)
    r.cards.refresh()
    await r.clock.advance(0)
    expect(r.counter.starts).toHaveLength(1)
  })
})

describe('the owner\'s look-only waiter (what a card is to it)', () => {
  it('is never attached for, never tells the tab it is slow, and never tells the Services card; a listed session settles it and an unlisted one ends it', async () => {
    const m: FakeMachine = { answer: () => notReached('silent'), lookMs: 0 }
    const clock = new FakeClock()
    const { look, counter } = fakeLook(clock, { [A]: m })
    const given: string[] = []
    const reach = createReach({ clock, look, addresses: () => 'a', label: () => 'host', givenUp: (d) => { given.push(d) }, log: () => {} })
    const a = { ...fakeWaiter(clock, { id: 'a', did: A, sid: 'rmA', launchedAt: 0 }), lookOnly: true as const }
    const b = { ...fakeWaiter(clock, { id: 'b', did: A, sid: 'rmB', launchedAt: 0 }), lookOnly: true as const }
    const state: { a?: string; b?: string } = {}
    reach.wait(a).then(() => { state.a = 'settled' }, () => { state.a = 'ended' })
    reach.wait(b).then(() => { state.b = 'settled' }, () => { state.b = 'ended' })
    await clock.advance(4 * MIN)
    expect(a.attempts).toEqual([])
    expect(a.slowedCount).toBe(0)
    expect(given).toEqual([])
    expect(state).toEqual({})
    m.answer = () => listedWith([holder('rmA')])
    await clock.advance(20 * MIN)
    expect(state).toEqual({ a: 'settled', b: 'ended' })
    expect(a.attempts).toEqual([])
    expect(b.attempts).toEqual([])
    expect(counter.maxInFlight).toBe(1)
    expect(reach.snapshot()).toMatchObject({ waiters: 0, timers: 0 })
  })

  it('a tab that waits beside it is attached as before, and the tab still tells the Services card', async () => {
    const m: FakeMachine = { answer: () => notReached('silent'), lookMs: 0 }
    const clock = new FakeClock()
    const { look } = fakeLook(clock, { [A]: m })
    const given: string[] = []
    const reach = createReach({ clock, look, addresses: () => 'a', label: () => 'host', givenUp: (d) => { given.push(d) }, log: () => {} })
    const card = { ...fakeWaiter(clock, { id: 'card:x', did: A, sid: 'rmX', launchedAt: 0 }), lookOnly: true as const }
    const tab = fakeWaiter(clock, { id: 'tab', did: A, sid: 'rmT', script: [{ kind: 'machine', how: 'silent' }] })
    void reach.wait(card).catch(() => undefined)
    void reach.wait(tab).catch(() => undefined)
    await clock.advance(3 * MIN)
    expect(given).toEqual([A])
    expect(tab.slowedCount).toBe(1)
    expect(card.slowedCount).toBe(0)
    m.answer = () => listedWith([holder('rmX'), holder('rmT')])
    await clock.advance(10 * MIN)
    expect(tab.attempts.length).toBe(2)
    expect(card.attempts).toEqual([])
  })
})
