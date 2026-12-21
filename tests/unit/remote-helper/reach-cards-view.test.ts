/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 2): what main tells the window of the left-running cards (shared/reach-view.ts, reach-push.ts).
 *
 * The view the window reads (channel remote:reach, and the one read for a window that reloaded) gains one optional part: `cards`, the
 * ids of the cards whose session the machine lists (`ready`) and of those it answered it does not (`ended`). Ids only: no address, no
 * name. A view with no card in it has no `cards` key at all, so a reader built before this one reads the same view it always did.
 *
 * Mutants this must catch: a cards part sent again when nothing changed; ids unsorted; an empty cards part sent; a reader that lets a
 * non-string id, a missing list or an over-long id through; a change of one card that reads as no change.
 */
import { describe, it, expect } from 'vitest'
import { createReachPush } from '../../../src/main/remote-helper/reach-push'
import type { ReachMachineView } from '../../../src/main/remote-helper/reach'
import { EMPTY_REACH_VIEW, readReachView, sameReachView, type ReachView } from '../../../src/shared/reach-view'
import { FakeClock } from './reach-fixtures'

function rig() {
  const clock = new FakeClock()
  const state = {
    machines: [] as ReachMachineView[],
    tabs: { waiting: [] as string[], taken: [] as string[], ended: [] as string[], notMade: [] as string[] },
    cards: { ready: [] as string[], ended: [] as string[] },
  }
  const sent: ReachView[] = []
  const push = createReachPush({ clock, machines: () => state.machines, tabs: () => state.tabs, cards: () => state.cards, send: (v) => { sent.push(v) } })
  return { clock, state, sent, push }
}

describe('the cards in what is sent', () => {
  it('ready and ended card ids go with the view, sorted, and the same cards are never sent twice', () => {
    const r = rig()
    r.state.cards = { ready: ['c2', 'c1'], ended: ['c9'] }
    r.push.changed()
    r.push.changed()
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0].cards).toEqual({ ready: ['c1', 'c2'], ended: ['c9'] })
    expect(r.push.current().cards).toEqual({ ready: ['c1', 'c2'], ended: ['c9'] })
  })

  it('one card more, or one card moved from Ready to Ended, is a change and is sent once', () => {
    const r = rig()
    r.state.cards = { ready: ['c1'], ended: [] }
    r.push.changed()
    r.state.cards = { ready: ['c1', 'c2'], ended: [] }
    r.push.changed()
    r.state.cards = { ready: ['c1'], ended: ['c2'] }
    r.push.changed()
    r.push.changed()
    expect(r.sent.map((v) => v.cards)).toEqual([{ ready: ['c1'], ended: [] }, { ready: ['c1', 'c2'], ended: [] }, { ready: ['c1'], ended: ['c2'] }])
  })

  it('no card, or no cards reader at all: the view has no cards key (a reader from before reads it as it did)', () => {
    const r = rig()
    r.push.changed()
    expect(r.sent[0]).toEqual(EMPTY_REACH_VIEW)
    expect('cards' in r.sent[0]).toBe(false)
    const clock = new FakeClock()
    const sent: ReachView[] = []
    const bare = createReachPush({ clock, machines: () => [], tabs: () => ({ waiting: [], taken: [], ended: [], notMade: [] }), send: (v) => { sent.push(v) } })
    bare.changed()
    expect('cards' in sent[0]).toBe(false)
  })

  it('a cards reader that throws costs the view its cards part and nothing else', () => {
    const clock = new FakeClock()
    const sent: ReachView[] = []
    const push = createReachPush({ clock, machines: () => [], tabs: () => ({ waiting: ['t'], taken: [], ended: [], notMade: [] }), cards: () => { throw new Error('boom') }, send: (v) => { sent.push(v) } })
    push.changed()
    expect(sent[0]).toEqual({ ...EMPTY_REACH_VIEW, waiting: ['t'] })
  })
})

describe('the strict reader of the cards part', () => {
  const base = { machines: [], waiting: [], taken: [], ended: [], notMade: [] }

  it('reads what main sends, and a view with no cards part reads as before', () => {
    expect(readReachView({ ...base, cards: { ready: ['a'], ended: ['b'] } })).toEqual({ ...base, cards: { ready: ['a'], ended: ['b'] } })
    expect(readReachView(base)).toEqual(base)
    expect(readReachView({ ...base, check: ['t'], cards: { ready: [], ended: ['b'] } })).toEqual({ ...base, check: ['t'], cards: { ready: [], ended: ['b'] } })
  })

  it('anything but the shape is null', () => {
    for (const cards of [null, 'x', 3, [], {}, { ready: [] }, { ended: [] }, { ready: 'a', ended: [] }, { ready: [1], ended: [] }, { ready: [''], ended: [] }, { ready: ['x'.repeat(201)], ended: [] }, { ready: [], ended: [null] }]) {
      expect(readReachView({ ...base, cards }), JSON.stringify(cards)).toBeNull()
    }
    expect(readReachView({ ...base, cards: { ready: Array.from({ length: 4001 }, (_, i) => `c${i}`), ended: [] } })).toBeNull()
  })

  it('a change in the cards alone makes two views differ', () => {
    const a: ReachView = { ...EMPTY_REACH_VIEW, cards: { ready: ['c1'], ended: [] } }
    expect(sameReachView(a, { ...EMPTY_REACH_VIEW, cards: { ready: ['c1'], ended: [] } })).toBe(true)
    expect(sameReachView(a, { ...EMPTY_REACH_VIEW, cards: { ready: [], ended: ['c1'] } })).toBe(false)
    expect(sameReachView(a, EMPTY_REACH_VIEW)).toBe(false)
  })
})
