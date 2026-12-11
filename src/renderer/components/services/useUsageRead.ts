import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 2.1.3-beta.36 (lane SVB, the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): the Services overlay's usage reads, one place
 * each (the app's, and each machine's card).
 *
 * Opening a place is one read: it opens at once with no figure
 * (`data` null), and its figures and their time arrive together with the
 * answer. Nothing polls: no interval, no timeout, no frame callback. Closing
 * hides it and drops what it read; opening again is a new read with a new
 * time. A read still under way when its place is closed (by the user, or by
 * the panel when its machine is lost) is dropped: its answer, when it comes,
 * is not drawn. A read that fails draws its groups with a dash in each figure.
 */
export interface UsageRead {
  /** The answer, or null while the read is under way. */
  data: unknown
}

export interface UsageReads {
  /** The open places, each with what it read so far. */
  reads: ReadonlyMap<string, UsageRead>
  /** Open `key` with one read, or close it while open. */
  toggle: (key: string, read: () => Promise<unknown>, failed: () => unknown) => void
  /** Close `key`, dropping a read under way. */
  close: (key: string) => void
  /** Close every place. */
  closeAll: () => void
}

export function useUsageReads(): UsageReads {
  const [reads, setReads] = useState<ReadonlyMap<string, UsageRead>>(() => new Map())
  const openRef = useRef(reads)
  openRef.current = reads
  // Each open of a place is its own read: an answer is drawn only while its
  // read is still the place's newest and the place is still open.
  const turns = useRef(new Map<string, number>())
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const close = useCallback((key: string) => {
    turns.current.set(key, (turns.current.get(key) ?? 0) + 1)
    setReads((m) => {
      if (!m.has(key)) return m
      const n = new Map(m)
      n.delete(key)
      return n
    })
  }, [])

  const closeAll = useCallback(() => {
    for (const key of openRef.current.keys()) turns.current.set(key, (turns.current.get(key) ?? 0) + 1)
    setReads((m) => (m.size === 0 ? m : new Map()))
  }, [])

  const toggle = useCallback((key: string, read: () => Promise<unknown>, failed: () => unknown) => {
    if (openRef.current.has(key)) { close(key); return }
    const turn = (turns.current.get(key) ?? 0) + 1
    turns.current.set(key, turn)
    setReads((m) => new Map(m).set(key, { data: null }))
    const land = (data: unknown) => {
      if (!alive.current || turns.current.get(key) !== turn) return
      setReads((m) => (m.has(key) ? new Map(m).set(key, { data }) : m))
    }
    let asked: Promise<unknown>
    try {
      asked = Promise.resolve(read())
    } catch (err) {
      asked = Promise.reject(err)
    }
    asked.then((data) => land(data ?? failed()), () => land(failed()))
  }, [close])

  return { reads, toggle, close, closeAll }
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
