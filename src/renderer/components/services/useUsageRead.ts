import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 2.1.3-beta.43 (#850, the approved Services v2): the reads of the figures,
 * one for each machine's card (this computer's also reads the app's own).
 *
 * A card is read as the page opens; a card whose machine gets its link while
 * the page is open is read then; Check now reads a card again (`reread`).
 * Nothing polls: no interval, no timeout, no frame callback. The figures shown
 * stay while a new read is under way, and a machine whose link goes keeps what
 * it read last. A read under way when the page closes, or when its card goes or
 * loses its link, is dropped: its answer, when it comes, is not drawn. What was
 * drawn stays until the panel is unmounted, so nothing blanks as it fades out.
 * The reads of one machine asked together share one in main (helper-usage.ts).
 */
export interface CardAsk {
  key: string
  /** This computer's card reads the app's own figures too. */
  app: boolean
  /** A helper there is linked: its machine can be read. */
  linked: boolean
}

export interface CardReadState<T> {
  /** What was read last; null before the first answer. */
  data: T | null
  /** A read is under way. */
  pending: boolean
}

/** `read` answers every ask (it never rejects). `ready`: the cards are the
 *  page's own, not yet guesses. `drawn` is told each answer that is drawn. */
export function useCardReads<A extends CardAsk, T>(open: boolean, ready: boolean, cards: readonly A[], read: (card: A) => Promise<T>, drawn?: (card: A, data: T) => void): {
  reads: ReadonlyMap<string, CardReadState<T>>
  reread: (key: string) => void
} {
  const [reads, setReads] = useState<ReadonlyMap<string, CardReadState<T>>>(() => new Map())
  // Each ask of a card is its own: an answer is drawn only while it is still the card's newest.
  const turns = useRef(new Map<string, number>())
  // Each card seen, with whether it was linked then.
  const linked = useRef(new Map<string, boolean>())
  const latest = useRef({ cards, read, open, drawn })
  latest.current = { cards, read, open, drawn }
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const drop = useCallback((key: string) => { turns.current.set(key, (turns.current.get(key) ?? 0) + 1) }, [])
  const ask = useCallback((card: A) => {
    drop(card.key)
    const turn = turns.current.get(card.key)
    setReads((m) => new Map(m).set(card.key, { data: m.get(card.key)?.data ?? null, pending: true }))
    void latest.current.read(card).then((data) => {
      if (!alive.current || turns.current.get(card.key) !== turn) return
      latest.current.drawn?.(card, data)
      setReads((m) => new Map(m).set(card.key, { data, pending: false }))
    })
  }, [drop])

  useEffect(() => {
    if (!open) {
      // Only the reads under way are dropped and the links forgotten (the next opening reads again). What is drawn stays:
      // the title bar keeps the panel mounted while it fades out, and the unmount is what ends it.
      for (const key of linked.current.keys()) drop(key)
      linked.current.clear()
      return
    }
    if (!ready) return
    const seen = new Set<string>()
    for (const card of cards) {
      seen.add(card.key)
      const was = linked.current.get(card.key)
      linked.current.set(card.key, card.linked)
      if (was === undefined ? card.app || card.linked : card.linked && !was) ask(card)
      else if (was && !card.linked && !card.app) {
        // Its link went: a read under way is dropped, what it read before stays.
        drop(card.key)
        setReads((m) => (m.get(card.key)?.pending ? new Map(m).set(card.key, { data: m.get(card.key)!.data, pending: false }) : m))
      }
    }
    for (const key of [...linked.current.keys()]) {
      if (seen.has(key)) continue
      linked.current.delete(key)
      drop(key)
      setReads((m) => { if (!m.has(key)) return m; const n = new Map(m); n.delete(key); return n })
    }
  }, [open, ready, cards, ask, drop])

  // Nothing is read while the page is shut: a Check that ends during the fade asks no more.
  const reread = useCallback((key: string) => {
    const card = latest.current.cards.find((x) => x.key === key)
    if (latest.current.open && card && (card.app || card.linked)) ask(card)
  }, [ask])

  return { reads, reread }
}

const heldIds = new Map<string, Promise<string | null>>()

/**
 * The helper's session id for a remote tab of this app (as main makes it,
 * remote-helper/session.ts remoteSessionId: `rm` and the first 30 hex
 * characters of a SHA-256), so a machine's read can name its sessions by the
 * sidebar's names. Null where this window has no SHA-256.
 */
export function remoteHeldId(appPtyId: string): Promise<string | null> {
  const had = heldIds.get(appPtyId)
  if (had) return had
  const made = (async () => {
    const subtle = globalThis.crypto?.subtle
    if (!subtle) return null
    const bytes = new TextEncoder().encode(`aicc-remote-session\0${appPtyId}`)
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
    let hex = ''
    for (const b of digest) hex += b.toString(16).padStart(2, '0')
    return `rm${hex.slice(0, 30)}`
  })().catch(() => null)
  heldIds.set(appPtyId, made)
  return made
}

/** The helper's ids of these remote tabs, by tab id, as they are worked out. */
export function useRemoteHeldIds(ids: readonly string[]): ReadonlyMap<string, string> {
  const [map, setMap] = useState<ReadonlyMap<string, string>>(() => new Map())
  const key = ids.join('\n')
  useEffect(() => {
    let live = true
    const list = key === '' ? [] : key.split('\n')
    // A tab that is gone leaves the cache: it holds the tabs open now.
    const open = new Set(list)
    for (const id of [...heldIds.keys()]) if (!open.has(id)) heldIds.delete(id)
    void Promise.all(list.map(async (id) => [id, await remoteHeldId(id)] as const)).then((pairs) => {
      if (!live) return
      const next = new Map<string, string>()
      for (const [id, sid] of pairs) if (sid) next.set(id, sid)
      setMap(next)
    })
    return () => { live = false }
  }, [key])
  return map
}
