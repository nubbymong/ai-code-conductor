/**
 * 2.1.3-beta.42 (lane REACH41, PR 5): where main hears of the left-running cards, by ONE function.
 *
 * `noteSavedCards(state)` reads the cards out of the state the app saved or loaded (reach-cards.ts readCards) and hands the list to
 * the cards of the machines' owner. It is called where the app's save already feeds the session helper and the record of sessions
 * (session-helper/app-wiring.ts noteSessionHelperTabs, which reads the same list), and at the first load of the saved state
 * (index.ts wraps the app's load of the saved state with `noteCardsOnLoad`, so the session:load handler stays as it was). The owner of the tries is made later (setRemoteHelperDeps, at start-up), so the list read first
 * is kept and handed over when the cards bind.
 *
 * A small module on purpose: the two callers are in files that must not import the machines' whole module, and nothing here reaches
 * a machine. The window coming to the front is main's own event (`lookWhenFront`, handed the main window where it is made): the
 * window sends nothing for it, and there is no channel for it.
 */

import { readCards, type CardPress, type CardRef, type CardsView, type ReachCards } from './reach-cards'

/** What the cards must answer to main's callers. */
export type CardsNoteTarget = Pick<ReachCards, 'set' | 'refresh' | 'press' | 'view' | 'has'>

const EMPTY: CardsView = { ready: [], ended: [] }

let target: CardsNoteTarget | null = null
let last: CardRef[] | null = null

/** A load of the saved state that tells what it read to the cards, and answers exactly what the load answered (never throws of its own). */
export function noteCardsOnLoad<S>(load: () => Promise<S>): () => Promise<S> {
  return async () => {
    const state = await load()
    noteSavedCards(state)
    return state
  }
}

/** The cards of the owner are made (or taken away: null). A list read before is handed over now. */
export function bindCards(cards: CardsNoteTarget | null): void {
  target = cards
  if (cards && last) {
    try { cards.set(last) } catch { /* a list that cannot be taken is not a start-up that stops */ }
  }
}

/** The state the app saved or loaded: its cards are read and handed over. Never throws (a save is never stopped by it). */
export function noteSavedCards(state: unknown): void {
  try {
    last = readCards(state)
    target?.set(last)
  } catch {
    /* the save goes on */
  }
}

/** The window came to the front: the cards are looked at if the rule says so (nothing where none waits). */
export function refreshCards(): void {
  try { target?.refresh() } catch { /* a look is never owed by a window */ }
}

/** A press on a card by the id main read; any other id is `gone`. */
export function pressCard(id: unknown): CardPress {
  if (typeof id !== 'string' || id.length === 0 || id.length > 200 || !target) return 'gone'
  try { return target.press(id) } catch { return 'gone' }
}

/** The cards that are Ready or Ended, for the window (REMOTE_REACH). */
export function cardsView(): CardsView {
  try { return target ? target.view() : EMPTY } catch { return EMPTY }
}

/** Main's own window event: the window coming to the front looks at the cards (replaces the window's verify on focus). */
export function lookWhenFront(win: { on(event: 'focus', listener: () => void): unknown }): void {
  win.on('focus', () => refreshCards())
}

/** Test seam: forget what was bound and read. */
export function _resetCardsNoteForTest(): void {
  target = null
  last = null
}
