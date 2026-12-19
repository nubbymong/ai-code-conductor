/**
 * QWARN40 (the owner's decision of 18 Dec 2026): which sessions the close
 * dialog (Close the app, Update and restart) lists as rows, as plain data.
 *
 * A row is an agent tab the close would end (not one its machine keeps; at an
 * update, a tab the update keeps is a row too, because Close all ends it)
 * whose sign (lib/sessionSign.ts) has said working, or
 * background tasks, at any read since the dialog opened. Once a row it stays a
 * row until the dialog closes, so nothing jumps while the user reads it: its
 * chip says what it is now (working, idle with its tasks, idle, ended).
 */
import { stateChipWords } from './restartControl'
import type { SessionSign } from './sessionSign'

/** The sidebar card's own word for a session whose process ended (CARD_STATE_SAY.ended). */
export const ENDED_WORD = 'ended'

export type Signs = Readonly<Record<string, SessionSign>>

/** What the dialog has read: each tab's latest sign, and the tabs that were ever a row. */
export interface RowWatch {
  signs: Signs
  seen: ReadonlySet<string>
}

export const NO_WATCH: RowWatch = { signs: {}, seen: new Set() }

/** A sign that says the session works or holds background tasks. */
export function needsYou(sign: SessionSign | undefined): boolean {
  return sign?.kind === 'live' && (sign.working || sign.background > 0)
}

/** A sign that says the session works now. */
export function isWorking(sign: SessionSign | undefined): boolean {
  return sign?.kind === 'live' && sign.working
}

function sameSign(a: SessionSign | undefined, b: SessionSign | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  return a.kind !== 'live' || (b.kind === 'live' && a.working === b.working && a.background === b.background)
}

/** The watch after one read: the new signs, and every tab `eligible` says a close would end that the read says needs
 *  you, added to those seen. The same object when nothing changed (no render). */
export function stepWatch(prev: RowWatch, next: Signs, eligible: (id: string) => boolean): RowWatch {
  let seen: Set<string> | null = null
  for (const [id, sign] of Object.entries(next)) {
    if (!prev.seen.has(id) && eligible(id) && needsYou(sign)) (seen ??= new Set(prev.seen)).add(id)
  }
  const ids = new Set([...Object.keys(prev.signs), ...Object.keys(next)])
  let same = true
  for (const id of ids) if (!sameSign(prev.signs[id], next[id])) { same = false; break }
  if (same && !seen) return prev
  return { signs: next, seen: seen ?? prev.seen }
}

/** The state chip of a row: the Restart warning's words, and `ended` as the sidebar card says it. */
export function rowChip(sign: SessionSign | undefined): { text: string; working: boolean } {
  if (sign?.kind === 'ended') return { text: ENDED_WORD, working: false }
  const live = sign?.kind === 'live' ? sign : null
  const working = live?.working === true
  return { text: stateChipWords(working, live?.background ?? 0), working }
}

/** Tell session may be pressed: the session runs (an ended one has nobody to tell). */
export function canTell(sign: SessionSign | undefined): boolean {
  return sign?.kind !== 'ended'
}
