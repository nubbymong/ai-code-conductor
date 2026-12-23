/**
 * 2.1.3-beta.42 (lane REACH41, PR 5, step 1): where main hears of the cards (src/main/remote-helper/cards-note.ts).
 *
 * Main reads the cards from the saved state each time the app saves it (the call that already feeds the session helper and the
 * record of sessions), and from the first load of it, by ONE function (noteSavedCards), whether or not the owner of the tries has
 * been made yet: the list is kept and handed over when the owner binds. Nothing here takes an id, an address or a device id from the
 * window: the list is read out of the state main itself saved or loaded.
 *
 * Mutants this must catch: a save that is not read; a load that is not read; a list lost because the owner was not there yet; one
 * that throws into the save; a card list kept after a save that holds none; a press for an id that was not read.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { bindCards, cardsView, lookWhenFront, noteCardsOnLoad, noteSavedCards, pressCard, refreshCards, _resetCardsNoteForTest, type CardsNoteTarget } from '../../../src/main/remote-helper/cards-note'

const A = 'a'.repeat(32)
const card = (id: string, did = A): Record<string, unknown> => ({ sessionId: id, host: 'h', username: 'u', remotePath: '~', mux: 'helper', did, label: id, detachedAt: 1 })

function fakeTarget(): CardsNoteTarget & { sets: Array<Array<{ id: string; did: string }>>; refreshes: number; presses: string[] } {
  const t = {
    sets: [] as Array<Array<{ id: string; did: string }>>,
    refreshes: 0,
    presses: [] as string[],
    set(refs: ReadonlyArray<{ id: string; did: string }>) { t.sets.push([...refs]) },
    refresh() { t.refreshes += 1 },
    press(id: string) { t.presses.push(id); return 'started' as const },
    view() { return { ready: ['r'], ended: ['e'] } },
    has(id: string) { return id === 'c1' },
  }
  return t
}

beforeEach(() => { _resetCardsNoteForTest() })

describe('the saved state is read for its cards', () => {
  it('each save hands the owner the cards the state holds, and only a helper card with a device id', () => {
    const t = fakeTarget()
    bindCards(t)
    noteSavedCards({ sessions: [], detachedRemotes: [card('c1'), { ...card('t1'), mux: 'tmux' }, card('c2')] })
    expect(t.sets).toEqual([[{ id: 'c1', did: A }, { id: 'c2', did: A }]])
  })

  it('a save with no card left hands over none (the owner stops waiting for the ones before)', () => {
    const t = fakeTarget()
    bindCards(t)
    noteSavedCards({ sessions: [], detachedRemotes: [card('c1')] })
    noteSavedCards({ sessions: [], detachedRemotes: [] })
    noteSavedCards({ sessions: [] })
    expect(t.sets).toEqual([[{ id: 'c1', did: A }], [], []])
  })

  it('a state read before the owner was made is kept and handed over as the owner binds', () => {
    noteSavedCards({ sessions: [], detachedRemotes: [card('c1'), card('c2')] })
    noteSavedCards({ sessions: [], detachedRemotes: [card('c3')] })
    const t = fakeTarget()
    bindCards(t)
    expect(t.sets).toEqual([[{ id: 'c3', did: A }]])
  })

  it('a bind with nothing read hands over nothing; an unbind does not forget the list', () => {
    const t = fakeTarget()
    bindCards(t)
    expect(t.sets).toEqual([])
    noteSavedCards({ sessions: [], detachedRemotes: [card('c1')] })
    bindCards(null)
    const u = fakeTarget()
    bindCards(u)
    expect(u.sets).toEqual([[{ id: 'c1', did: A }]])
  })

  it('never throws into the save: a state that is not a state, an owner that throws', () => {
    for (const s of [null, undefined, 3, 'x', [], { detachedRemotes: 'x' }]) expect(() => noteSavedCards(s)).not.toThrow()
    bindCards({ ...fakeTarget(), set() { throw new Error('boom') } })
    expect(() => noteSavedCards({ sessions: [], detachedRemotes: [card('c1')] })).not.toThrow()
  })
})

describe('the load of the saved state', () => {
  it('answers exactly what the load answered, and tells what it read to the cards', async () => {
    const t = fakeTarget()
    bindCards(t)
    const state = { sessions: [], detachedRemotes: [card('c1')] }
    const load = vi.fn(async () => state)
    expect(await noteCardsOnLoad(load)()).toBe(state)
    expect(load).toHaveBeenCalledTimes(1)
    expect(t.sets).toEqual([[{ id: 'c1', did: A }]])
  })

  it('a load that answers nothing is answered nothing and hands the cards an empty list (the window has none either), and a load that fails fails the same way and hands them nothing', async () => {
    const t = fakeTarget()
    bindCards(t)
    expect(await noteCardsOnLoad(async () => null)()).toBeNull()
    const boom = new Error('read failed')
    await expect(noteCardsOnLoad(async () => { throw boom })()).rejects.toBe(boom)
    expect(t.sets).toEqual([[]])
  })
})

describe('the other ways in', () => {
  it('refresh, press and the view go to the owner; with none bound they are no look, gone and no card', () => {
    expect(cardsView()).toEqual({ ready: [], ended: [] })
    expect(pressCard('c1')).toBe('gone')
    expect(() => refreshCards()).not.toThrow()
    const t = fakeTarget()
    bindCards(t)
    refreshCards()
    expect(t.refreshes).toBe(1)
    expect(pressCard('c1')).toBe('started')
    expect(cardsView()).toEqual({ ready: ['r'], ended: ['e'] })
  })

  it('a press for anything but a string is gone, without reaching the owner', () => {
    const t = fakeTarget()
    bindCards(t)
    for (const id of [undefined, null, 3, {}, [], '', 'x'.repeat(201)]) expect(pressCard(id)).toBe('gone')
    expect(t.presses).toEqual([])
  })
})

describe('the window coming to the front (main\'s own event: nothing is sent by the window)', () => {
  it('a focus of the window is a refresh of the cards, and a throw in it stays there', () => {
    const t = fakeTarget()
    bindCards(t)
    const handlers: Array<() => void> = []
    const events: string[] = []
    lookWhenFront({ on: (ev, fn) => { events.push(ev); handlers.push(fn) } })
    expect(events).toEqual(['focus'])
    handlers[0]()
    handlers[0]()
    expect(t.refreshes).toBe(2)
    bindCards({ ...t, refresh() { throw new Error('boom') } })
    expect(() => handlers[0]()).not.toThrow()
  })
})
