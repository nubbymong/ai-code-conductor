/**
 * 2.1.3-beta.42 (lane REACH41, PR 5): how a left-running card stands, worked out from what main says (shared/reach-view.ts) and nothing
 * else: no ping, no liveness probe, no timer, no read of its own. Pure and store-free, so every place that shows or counts a card
 * (the card itself, the amber counters on the config rows, the account lists) reads one rule.
 *
 * Only a card of a session its machine's helper keeps (mux 'helper' with the machine's device id) has a state: main settles those
 * with the machine's one owner of the tries. A card of a session kept under tmux (a 2.1.2 file, an early beta, one with no mux) is
 * never asked after and has no state word: `null` here, and it opens exactly as it always did.
 *
 *   ended        the machine answered and does not hold the session (shared view `cards.ended`). It STAYS: no later word of the
 *                machine or of a list changes it; only Remove ends the card.
 *   needs-check  the app has stopped trying (a refused sign-in, a changed host key): a press or a Check starts again.
 *   unreachable  the last try did not reach the machine, and the app keeps trying.
 *   checking     a try is open now, or the machine's quick tries are running (a card has no link, so Reconnecting reads Checking).
 *   resumable    nothing is wrong with the machine: the session was there at the last look, or no look has answered yet.
 */
import type { DetachedRemote } from '../../shared/types'
import type { ReachView } from '../../shared/reach-view'

export type CardState = 'resumable' | 'checking' | 'unreachable' | 'needs-check' | 'ended'

/**
 * The one word that is the card's own: its session was there at the last look (until the approved Left running group names it, PR 7).
 * The other four are not said here: Checking, Unreachable and Needs Check are the title bar's machine words (lib/linkRetry.ts
 * MACHINE_STATE_WORDS) and Ended is the tab's (lib/tab-toast-words.ts TOAST_WORDS), so one word means one thing in every place that
 * says it, and a rename of one changes it in ONE table.
 */
export const RESUMABLE_WORD = 'Resumable'

/** A card of a session the helper of a machine keeps, with that machine's device id. */
export function isHelperCard(e: Pick<DetachedRemote, 'mux' | 'did'>): boolean {
  return e.mux === 'helper' && typeof e.did === 'string' && e.did.length > 0
}

/** Main's word that this card's session is over on its machine (a card of any kind: only a helper card is ever listed). */
export function cardEnded(view: Pick<ReachView, 'cards'>, sessionId: string): boolean {
  return view.cards?.ended.includes(sessionId) === true
}

/** The card's state, or null for a card that has none (a session kept under tmux). */
export function cardStateOf(entry: Pick<DetachedRemote, 'sessionId' | 'mux' | 'did'>, view: Pick<ReachView, 'machines' | 'cards'>): CardState | null {
  if (!isHelperCard(entry)) return null
  if (cardEnded(view, entry.sessionId)) return 'ended'
  const m = view.machines.find((x) => x.did === entry.did)
  if (!m) return 'resumable'
  if (m.state === 'needs-check') return 'needs-check'
  if (m.state === 'unreachable') return 'unreachable'
  return 'checking'
}

/**
 * The left-running cards the title bar's Statuses reads (lib/linkRetry.ts machinePartsOf): each card of a session its machine's helper
 * keeps (a card of a session kept under tmux is never asked after) that is not open as a tab, with its machine's device id and the name
 * the card shows. Its state is main's (cardStateOf); this only says which cards there are.
 */
export function leftRunningOf<T extends Pick<DetachedRemote, 'sessionId' | 'mux' | 'did' | 'label'>>(entries: ReadonlyArray<T>, liveSessionIds: ReadonlySet<string>): Array<{ id: string; did: string; name: string }> {
  const out: Array<{ id: string; did: string; name: string }> = []
  for (const e of entries) {
    if (!isHelperCard(e) || liveSessionIds.has(e.sessionId)) continue
    out.push({ id: e.sessionId, did: e.did as string, name: e.label || e.sessionId })
  }
  return out
}

/** The cards whose session the machine LISTED at its last look and that stand Resumable now: what the amber counters count. */
export function readyCards<T extends Pick<DetachedRemote, 'sessionId' | 'mux' | 'did'>>(entries: ReadonlyArray<T>, view: Pick<ReachView, 'machines' | 'cards'>): T[] {
  const ready = view.cards?.ready
  if (!ready || ready.length === 0) return []
  return entries.filter((e) => ready.includes(e.sessionId) && cardStateOf(e, view) === 'resumable')
}
