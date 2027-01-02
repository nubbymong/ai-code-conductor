/**
 * 2.1.3-beta.42 (lane REACH41, PR 5): the left-running cards join the owner of the tries (reach.ts).
 *
 * A card is a session the app left running on a machine's helper (the saved state's detachedRemotes, mux 'helper'). Until now the
 * window pinged each card's host on its own timer and verified each card itself; now a card is one more wait of the machine's one
 * owner, and the owner's look settles it as it settles a tab: Ready where the machine lists the session, Ended where the machine
 * answered and does not. A card is `lookOnly` there: it has nothing to attach (the owner makes no try for it but the look, never
 * says it is slow, never counts for the Services card), and it STAYS at a final answer (the machine reads Needs Check, and a press
 * goes on). Ended stays Ended: a later list that names the session does not bring the card back; only the card's removal ends it.
 *
 * What main takes from where: the cards are read from the state main itself saved or loaded (readCards), by a card's session id
 * and the device id of its machine, and the machine is looked up in main's own records (`machineAdded`). A card of a machine this
 * app has not added has no wait and no state (it opens as it does now, and the tab says what the machine needs). The window sends
 * nothing to make a wait: a press names a card by the session id main read, and an id main did not read is `gone`.
 *
 * The one timer is the owner's. Nothing in this file sets a timer, makes a try, connects or starts anything: it registers waits,
 * hears how they ended, and keeps the answer.
 */

import { REMOTE_DID_RE } from '../../shared/remote-machines'
import { holderAttachable, ReachLeft, type Reach, type ReachSeen, type ReachWaiter } from './reach'

/** The most cards main reads of a saved state (the window's own registry is bounded the same). */
export const CARDS_MAX = 200
/** The window coming to the front looks again at a machine its cards wait on only when its last answer is this old. */
export const CARDS_REFRESH_MS = 5 * 60 * 1000

/** The shape of a session id a card may carry (the one the window's own registry accepts). */
const CARD_ID_RE = /^[A-Za-z0-9_-]{1,200}$/

/** A card as main reads it: its session id (what the window knows it by) and the device id of its machine. Nothing else crosses. */
export interface CardRef {
  id: string
  did: string
}

/** What the window is told of the cards (ids only, sorted): the ones whose session the machine lists, and the ones it answered it does not. */
export interface CardsView {
  ready: string[]
  ended: string[]
}

/** The answer to a press on a card. `started`: main tried its machine now. `ended`: its session is over (nothing to attach; the window starts again). `gone`: no such card, or its machine is not one this app has. */
export type CardPress = 'started' | 'ended' | 'gone'

/**
 * The cards a saved state holds: the helper cards (mux 'helper', with a device id), each by its session id and its machine, at
 * most CARDS_MAX of them. A card that is malformed, is not a helper card, has no usable device id or session id, is the same
 * session as another, or is a tab that is open in the same state, is left out. Anything that is not a state reads as no card.
 */
export function readCards(state: unknown): CardRef[] {
  if (!state || typeof state !== 'object') return []
  const s = state as { sessions?: unknown; detachedRemotes?: unknown }
  if (!Array.isArray(s.detachedRemotes)) return []
  const open = new Set<string>()
  if (Array.isArray(s.sessions)) {
    for (const t of s.sessions) {
      const id = t && typeof t === 'object' ? (t as { id?: unknown }).id : undefined
      if (typeof id === 'string') open.add(id)
    }
  }
  const seen = new Set<string>()
  const out: CardRef[] = []
  for (const c of s.detachedRemotes) {
    if (out.length >= CARDS_MAX) break
    if (!c || typeof c !== 'object' || Array.isArray(c)) continue
    const r = c as Record<string, unknown>
    if (r.mux !== 'helper') continue
    if (typeof r.did !== 'string' || !REMOTE_DID_RE.test(r.did)) continue
    if (typeof r.sessionId !== 'string' || !CARD_ID_RE.test(r.sessionId)) continue
    if (open.has(r.sessionId) || seen.has(r.sessionId)) continue
    seen.add(r.sessionId)
    out.push({ id: r.sessionId, did: r.did })
  }
  return out
}

/** What a card's wait ends with when the machine answered and does not list its session. */
class CardEnded extends Error {
  constructor() {
    super('the card\'s session is gone')
    this.name = 'CardEnded'
  }
}

export interface ReachCardsDeps {
  /** The owner of the tries: a card is one of its waits, by an id no tab has (`card:` and the session id). */
  reach: Pick<Reach, 'wait' | 'leave' | 'now'>
  /** Main's own record: this app has added the machine with this device id. */
  machineAdded(did: string): boolean
  /** The helper's session id of a card (what list mode names): the app's own rule for a session id. */
  sidOf(id: string): string
  /** A press on a card whose machine is out or needs a Check: the owner tries it now (reach.press). */
  pressMachine(did: string): void
  /** The cards' view moved: the window is told (it compares). */
  changed(): void
  log(message: string): void
}

export interface ReachCards {
  /** The cards main read of the state (readCards): the ones that are not there any more stop waiting, the new ones wait. The same list again changes nothing. */
  set(refs: ReadonlyArray<CardRef>): void
  /** Main handed this id out (it read a card by it). */
  has(id: string): boolean
  /** Ready and Ended cards of machines this app has, ids sorted. */
  view(): CardsView
  /** A press on a card by the id main read: see CardPress. */
  press(id: string): CardPress
  /** The window came to the front: the machines whose Ready cards were last answered 5 minutes ago or more are looked at again, once each; nothing where no card waits. */
  refresh(): void
  /**
   * A look listed this machine's sessions (the owner's `reached`, whoever asked for it): its cards' answers are as new as that, and a
   * Ready card that is not waiting and whose session the list no longer holds (or holds with nothing launched, or with an away clock)
   * is Ended at once, as a card that waits would be. A look of one machine is made at a time, so this list is newer than the one
   * that made the card Ready, and a card's session was there before the card was: no look can be too early to say it is gone.
   */
  looked(did: string, seen?: ReachSeen): void
}

interface Rec {
  ref: CardRef
  /** 'unknown': no answer yet (or the machine was removed). 'ready' and 'ended' are what the machine's list said. */
  state: 'unknown' | 'ready' | 'ended'
  /** A wait is registered with the owner. */
  waiting: boolean
  /** The wait's own number: the end of an older wait of the same card settles nothing. */
  token: number
}

export function createReachCards(deps: ReachCardsDeps): ReachCards {
  const records = new Map<string, Rec>()
  const answeredAt = new Map<string, number>()
  let seq = 0
  let lastKey = JSON.stringify({ ready: [], ended: [] })
  const log = (m: string): void => { try { deps.log(m) } catch { /* the log is not the cards' */ } }
  const waiterId = (id: string): string => `card:${id}`

  function view(): CardsView {
    const ready: string[] = []
    const ended: string[] = []
    for (const rec of records.values()) {
      if (!deps.machineAdded(rec.ref.did)) continue
      if (rec.state === 'ready') ready.push(rec.ref.id)
      else if (rec.state === 'ended') ended.push(rec.ref.id)
    }
    return { ready: ready.sort(), ended: ended.sort() }
  }

  /** Tell the window only when what it reads moved. */
  function tell(): void {
    const key = JSON.stringify(view())
    if (key === lastKey) return
    lastKey = key
    try { deps.changed() } catch { /* the window's own */ }
  }

  function settled(rec: Rec, token: number, how: 'ready' | 'ended' | 'left' | 'removed'): void {
    if (rec.token !== token || records.get(rec.ref.id) !== rec) return
    rec.waiting = false
    if (how === 'ready') { if (rec.state !== 'ended') rec.state = 'ready' } // Ended stays Ended
    else if (how === 'ended') rec.state = 'ended'
    else if (how === 'removed' && rec.state !== 'ended') rec.state = 'unknown'
    tell()
  }

  /** The card waits on its machine's owner, whatever it was (a new look makes a Ready card Ended only if the machine no longer lists it). */
  function register(rec: Rec, pressed = false): void {
    if (!deps.machineAdded(rec.ref.did)) { rec.waiting = false; return }
    const token = ++seq
    rec.token = token
    rec.waiting = true
    const w: ReachWaiter<void> = {
      id: waiterId(rec.ref.id),
      did: rec.ref.did,
      kept: true,
      sid: deps.sidOf(rec.ref.id),
      stays: true,
      lookOnly: true,
      launchedAt: () => 0,
      // Never called: a look-only wait is settled by the list. A card has no connection to make.
      attempt: () => Promise.reject(new Error('a card has nothing to attach')),
      classify: () => ({ kind: 'attach' }),
      gone: () => new CardEnded(),
      final: (how, cause) => (cause instanceof Error ? cause : new Error(`the card's machine needs a Check (${how})`)),
    }
    deps.reach.wait(w, pressed ? { pressed: true } : {}).then(
      () => settled(rec, token, 'ready'),
      (err: unknown) => {
        if (err instanceof CardEnded) settled(rec, token, 'ended')
        else if (err instanceof ReachLeft) settled(rec, token, err.removed ? 'removed' : 'left')
        else { settled(rec, token, 'left'); log(`[remote-helper] a card's wait ended unexpectedly (${err instanceof Error ? err.message : 'unknown'})`) }
      },
    )
  }

  function drop(rec: Rec): void {
    records.delete(rec.ref.id)
    if (rec.waiting) { rec.waiting = false; deps.reach.leave(waiterId(rec.ref.id)) }
  }

  return {
    set(refs) {
      const next = new Map<string, CardRef>()
      for (const r of refs.slice(0, CARDS_MAX)) if (!next.has(r.id)) next.set(r.id, r)
      for (const rec of [...records.values()]) {
        const keep = next.get(rec.ref.id)
        if (!keep || keep.did !== rec.ref.did) drop(rec)
      }
      for (const ref of next.values()) {
        const have = records.get(ref.id)
        if (have) {
          // A machine added since the last save: its cards wait now. One that is waiting, Ready or Ended is as it was.
          if (!have.waiting && have.state === 'unknown') register(have)
          continue
        }
        const rec: Rec = { ref: { id: ref.id, did: ref.did }, state: 'unknown', waiting: false, token: 0 }
        records.set(ref.id, rec)
        register(rec)
      }
      tell()
    },

    has: (id) => typeof id === 'string' && records.has(id),

    view,

    press(id) {
      const rec = typeof id === 'string' ? records.get(id) : undefined
      if (!rec || !deps.machineAdded(rec.ref.did)) return 'gone'
      if (rec.state === 'ended') return 'ended'
      // The card waits again first, whether it waited or not: that makes it one of its machine's waits (so a machine at Needs Check has one
      // to go on for), and a press is the user's own, so its look is made now, never deferred by the 10 s that follow a look (a card that
      // already waited on a look the rule deferred would otherwise wait out the rest of it). Then the machine is pressed, as for a card
      // that waits: the quick tries afresh, now, whatever else (a tab) keeps the machine out. A machine that is up is looked at because
      // the card waits again. The wait it replaces ends as left, which settles nothing (its token is old).
      register(rec, true)
      deps.pressMachine(rec.ref.did)
      return 'started'
    },

    refresh() {
      const t = deps.reach.now()
      for (const rec of records.values()) {
        if (rec.state === 'ended' || rec.waiting) continue
        if (!deps.machineAdded(rec.ref.did)) continue
        const at = answeredAt.get(rec.ref.did)
        if (at !== undefined && t - at < CARDS_REFRESH_MS) continue
        register(rec)
      }
    },

    looked(did, seen) {
      answeredAt.set(did, deps.reach.now())
      if (!seen) return
      let moved = false
      for (const rec of records.values()) {
        // A card that waits is settled by the round of this very look; Ended stays Ended; a card of another machine is not this list's.
        if (rec.ref.did !== did || rec.state !== 'ready' || rec.waiting) continue
        const sid = deps.sidOf(rec.ref.id)
        const held = seen.listing.sessions.find((s) => s.session === sid)
        if (held !== undefined && holderAttachable(held)) continue
        rec.state = 'ended'
        moved = true
      }
      if (moved) tell()
    },
  }
}
