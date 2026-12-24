import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 2.1.3-beta.43 (#850, the approved Services v2): the reads of the figures,
 * one for each machine's card (this computer's also reads the app's own).
 *
 * A card is read as the page opens; a card whose machine gets its link while
 * the page is open is read then; Check now reads a card again (`reread`).
 * Nothing polls: no interval, no timeout, no frame callback. The figures shown
 * stay while a new read is under way. What was read over a link goes from the
 * page with it (`unlinked`; the page keeps its own copy for a machine that is
 * away), so a link that comes back never brings an older read with it. A read
 * under way when the page closes, or when its card goes or loses its link, is
 * dropped: its answer, when it comes, is not drawn (this computer's card goes
 * on reading the app's own figures). What was drawn stays until the panel is
 * unmounted, so nothing blanks as it fades out. The reads of one machine asked
 * together share one in main (helper-usage.ts).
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
 *  page's own, not yet guesses. `drawn` is told each answer that is drawn.
 *  `unlinked`: what stays of a read once its card has no link (null: nothing). */
export function useCardReads<A extends CardAsk, T>(open: boolean, ready: boolean, cards: readonly A[], read: (card: A) => Promise<T>, drawn?: (card: A, data: T) => void, unlinked?: (data: T) => T | null): {
  reads: ReadonlyMap<string, CardReadState<T>>
  reread: (key: string) => void
} {
  const [reads, setReads] = useState<ReadonlyMap<string, CardReadState<T>>>(() => new Map())
  // Each ask of a card is its own: an answer is drawn only while it is still the card's newest.
  const turns = useRef(new Map<string, number>())
  // Each card seen, with whether it was linked then.
  const linked = useRef(new Map<string, boolean>())
  const latest = useRef({ cards, read, open, drawn, unlinked })
  latest.current = { cards, read, open, drawn, unlinked }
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
      // Its link went while this computer's card was being read: what was read over the link does not stay.
      const cut = linked.current.get(card.key) === false && latest.current.unlinked ? latest.current.unlinked(data) : data
      setReads((m) => new Map(m).set(card.key, { data: cut, pending: false }))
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
      else if (was && !card.linked) {
        // Its link went: a read of a machine alone is dropped, and what was read over the link goes from the page.
        if (!card.app) drop(card.key)
        setReads((m) => {
          const had = m.get(card.key)
          if (!had) return m
          const data = had.data !== null && latest.current.unlinked ? latest.current.unlinked(had.data) : had.data
          return new Map(m).set(card.key, { data, pending: card.app && had.pending })
        })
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
