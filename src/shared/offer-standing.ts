/**
 * What main says of each saved session its machine keeps, for the Resume sessions window (2.1.3-beta.43, WAIT42 PR 8, #825). The window asks with no
 * argument; main answers from its own saved file (main/remote-helper/offer-standing.ts). Three words a session, and whether every machine has
 * answered. Nothing else crosses: no machine name, no address, no list of what a machine runs.
 */

/** `held`: the machine still has the session. `ended`: it answered and does not. `no-answer`: it was not reached. */
export type OfferStanding = 'held' | 'ended' | 'no-answer'

export interface OfferStandingReply {
  /** The sessions answered so far, by id. A session not named has nothing said of it (yet, or at all). */
  answers: Record<string, OfferStanding>
  /** Every machine has answered: nothing more will be said. */
  done: boolean
}

const WORDS: ReadonlySet<string> = new Set<OfferStanding>(['held', 'ended', 'no-answer'])

/** A reply as the window takes it: anything else is no reply, and an answer that is not one of the three words is dropped. */
export function offerStandingFrom(value: unknown): OfferStandingReply | null {
  if (!value || typeof value !== 'object') return null
  const r = value as { answers?: unknown; done?: unknown }
  if (typeof r.done !== 'boolean' || !r.answers || typeof r.answers !== 'object') return null
  const answers: Record<string, OfferStanding> = {}
  for (const [id, word] of Object.entries(r.answers as Record<string, unknown>)) {
    if (typeof word === 'string' && WORDS.has(word)) answers[id] = word as OfferStanding
  }
  return { answers, done: r.done }
}
