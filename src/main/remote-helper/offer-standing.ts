/**
 * 2.1.3-beta.43 (WAIT42 PR 8, #825): whether each saved session its machine keeps is still held there, for the Resume sessions window. The window
 * asks with no argument (ipc/offer-standing-handlers.ts): the ids and the machines are read from main's own saved file, by the one rule of a tab its
 * machine keeps (shared keptOnMachine). One look a machine, through the machine's one owner of the looks (index.ts listingOfMachine, reach.ts ask),
 * which joins a look already in flight, and the answer is kept: asking again costs no ssh. Only a machine that reads Unreachable is looked at again,
 * after OFFER_RETRY_MS; a refused sign-in, a changed host key and a refused connection are final until the app starts again, so no server sees one
 * try after another (reach.ts holds the same). Three words a session, and whether every machine has answered; nothing else, and nothing at all (null) when no saved session
 * is kept on a machine. Nothing here ends, starts or attaches anything.
 */
import { keptOnMachine } from '../../shared/ssh-persistent'
import { isFinalReach, startedNothingAs } from '../../shared/machine-reach'
import type { OfferStanding, OfferStandingReply } from '../../shared/offer-standing'
import { holdsIn, type KeptListing } from './kept'

export interface OfferStandingSources {
  /** Main's saved file as it is now (session-state.ts peekSessionState); it may throw when it does not read. */
  saved: () => { sessions: readonly unknown[] } | null
  /** One machine's list by its owner of the looks; null: no such machine here. */
  listing: (did: string) => Promise<KeptListing | null>
  /** The helper's session id of a tab. */
  sidOf: (id: string) => string
  now: () => number
}

export const OFFER_RETRY_MS = 60_000
/** The most saved sessions answered for (the registry of left-running sessions is bounded the same). */
export const OFFER_SESSIONS_MAX = 200

/** A machine asked: `listing` undefined while its look is under way. */
interface Asked { at: number; listing: KeptListing | null | undefined }

/** The saved sessions their machines keep, by id and device id. */
function keptSessions(sources: OfferStandingSources): Array<{ id: string; did: string }> {
  let state: { sessions: readonly unknown[] } | null
  try { state = sources.saved() } catch { return [] }
  if (!state || !Array.isArray(state.sessions)) return []
  const out: Array<{ id: string; did: string }> = []
  const seen = new Set<string>()
  for (const s of state.sessions as ReadonlyArray<Parameters<typeof keptOnMachine>[0] & { id?: unknown } | null>) {
    if (out.length >= OFFER_SESSIONS_MAX) break
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || seen.has(s.id) || !keptOnMachine(s)) continue
    seen.add(s.id)
    out.push({ id: s.id, did: s.remoteDid as string })
  }
  return out
}

/** What one machine's look says of one session; undefined: nothing (no machine here, or a machine that answered without its list). */
function answerOf(listing: KeptListing | null, sid: string): OfferStanding | undefined {
  if (listing === null) return undefined
  const holds = holdsIn(listing, sid)
  if (holds.state === 'held') return 'held'
  if (holds.state === 'not-held') return 'ended'
  return holds.how !== undefined && startedNothingAs(holds.how) === 'unreached' ? 'no-answer' : undefined
}

/** The reader the window's question calls: what is answered so far; null when nothing is offered. */
export function createOfferStanding(sources: OfferStandingSources): () => OfferStandingReply | null {
  const machines = new Map<string, Asked>()
  const ask = (did: string): Asked => {
    const asked: Asked = { at: sources.now(), listing: undefined }
    machines.set(did, asked)
    void Promise.resolve()
      .then(() => sources.listing(did))
      .then((l) => l, () => null)
      .then((l) => { asked.listing = l; asked.at = sources.now() })
    return asked
  }
  // Only a look that reads Unreachable (answerOf's own rule) is made again: an answer that refused is final.
  const stale = (m: Asked): boolean => m.listing !== undefined && m.listing !== null && !m.listing.ok
    && m.listing.how !== undefined && !isFinalReach(m.listing.how) && startedNothingAs(m.listing.how) === 'unreached'
    && sources.now() - m.at >= OFFER_RETRY_MS
  return () => {
    const offered = keptSessions(sources)
    if (offered.length === 0) return null
    const answers: Record<string, OfferStanding> = {}
    let done = true
    for (const { id, did } of offered) {
      let m = machines.get(did)
      if (!m || stale(m)) m = ask(did)
      if (m.listing === undefined) { done = false; continue }
      const word = answerOf(m.listing, sources.sidOf(id))
      if (word) answers[id] = word
    }
    return { answers, done }
  }
}
