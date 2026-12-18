// src/renderer/hooks/useWindowedTurns.ts
//
// GB-safe windowed pager for a conversation (or one session). The real store has held a
// 1.25 GB transcript — we must NEVER mount the whole thing. This hook keeps at
// most `MAX_PAGES` pages (each `PAGE_SIZE` messages) in memory at once, and pages BOTH
// ways: scrolling past the top loads the next older page and drops the newest page when
// there would be a fourth; scrolling past the bottom loads the next newer page and drops
// the oldest. Memory stays flat however long the conversation.
//
// Ownership split (kept testable):
//   - this HOOK owns data: which pages are mounted, whether the start and the end of the
//     conversation are among them, the follow flag, loading.
//   - the COMPONENT owns DOM/scroll: it calls `loadOlder()` / `loadNewer()` when the
//     Older / Newer row comes into view, `setFollow(atBottom)` from scroll position, and
//     reads `prependToken` / `trimToken` to keep its place when rows come or go above.
//
// A page the view asks for BY ITSELF (what is drawn does not fill the view, so no scroll can bring the row in)
// is a FILL: `{ fill: true }`. A fill only fills. With every page held, another would let the other end go, and
// the other end may be where the reader is (the end of a live conversation, or the line a jump landed them on):
// the hook reads nothing then, however the view asks. A page the READER asks for (a press, or a scroll that moved
// them toward an edge: a scroll the view or the browser made is not theirs, see ChatTranscriptView) is never
// refused: it may let the far end go, as it always has.
//
// The held window is an ordered list of pages. `messages` is the pages flattened in the
// order the database gave them, with (runId, idx) dedup so a boundary message is never
// double-rendered. Live follow is only ever at the END of the conversation (atEnd) and
// only while the reader follows: a refresh reads the tail and JOINS it to what is held,
// so there is no gap and no row twice, and rows beyond three pages go from the top.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOnChange, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import type { LogsNewMessages } from '../../shared/logs-conversations'

/** One stitched transcript message (shape mirrors `logs2:readMessages`). */
export interface Logs2Message {
  runId: number
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName: string | null
  toolMeta: string | null
  /** The run's provider (P3.12): names the assistant of the turn. */
  provider?: string
}

/** Read-scope: a conversation, for the Logs page and for a tab's Logs pane alike (the pane asks the worker which conversation its session is in, then reads that). */
export type Logs2Scope = { conversationId: number }

/** Messages per page; ≤3 pages mounted at any time. */
export const PAGE_SIZE = 200
/** Visible page + one above + one below. */
export const MAX_PAGES = 3
/** A jump lands the line in the middle: this many rows before it and this many after it. */
export const JUMP_BEFORE = 100
export const JUMP_AFTER = 100

export interface WindowedTurns {
  /** Mounted pages flattened in global order, deduped by (runId, idx). */
  messages: Logs2Message[]
  /** Number of pages currently mounted (≤ MAX_PAGES). */
  pageCount: number
  /** True when pinned to the end (live pushes append). Only ever true while atEnd. */
  follow: boolean
  /** Initial / jump load in flight. */
  loading: boolean
  /** Older-page load in flight (the Older row). */
  loadingOlder: boolean
  /** Newer-page load in flight (the Newer row). */
  loadingNewer: boolean
  /** The first message of the conversation is mounted: no Older row. */
  atStart: boolean
  /** The last message of the conversation is mounted: no Newer row. */
  atEnd: boolean
  /** Last read error of the first page, or null. */
  error: Error | null
  /** A later page that could not be read, said in its own place (the Older or the Newer row, or at the top for a jump over rows held); the next try clears it. */
  pageError: 'older' | 'newer' | 'jump' | null
  /** Set the follow flag (component reports at-bottom from scroll position); refused away from the end. */
  setFollow: (v: boolean) => void
  /** Read again what failed: the jump that could not be read, else the first page. */
  retry: () => void
  /**
   * Load the next OLDER page (anchor = oldest mounted cursor, dir 'older'). A fill (`fill: true`: the view
   * asked by itself) reads nothing once three pages are held; a press or a scroll (no fill) always reads.
   */
  loadOlder: (opts?: { fill?: boolean }) => Promise<void>
  /**
   * Load the next NEWER page (anchor = newest mounted cursor, dir 'newer'); a fill reads nothing once three
   * pages are held (see loadOlder). A reader who was at the bottom when it was asked for says so with
   * stillAtBottom, and it counts in two cases only: the window ended where the conversation did and only missed
   * rows (a push heard while scrolled up, a pane that was away), or the page comes back empty. The page that
   * lands then is the live end, the reader is still at it, and they follow it again. A window that never held
   * the end (a jump, pages let go) is read forward into: the reader stays where they are, and following comes
   * back when they scroll to the bottom of the end.
   */
  loadNewer: (opts?: { stillAtBottom?: () => boolean; fill?: boolean }) => Promise<void>
  /** Reload a window around a target turn (100 before, 100 after); turns follow OFF. */
  jumpTo: (target: { runId: number; idx: number }) => Promise<void>
  /**
   * Increments every time an OLDER page is prepended. The component watches
   * this in a layout effect to preserve scroll position (add the new content's
   * height to scrollTop so the viewport doesn't jump).
   */
  prependToken: number
  /**
   * Increments every time loading a NEWER page let the OLDEST page go: the
   * content above the reader's place shrank, so the component puts its place back.
   */
  trimToken: number
  /**
   * The most-recent jump target (a search-hit or outline click), or null
   * before the first jump. The `nonce` increments on EVERY jump so the view
   * re-fires its scroll-into-view + highlight even when two jumps land on the
   * same (runId, idx).
   */
  jumpTarget: { runId: number; idx: number; nonce: number } | null
}

type ReadAnchor = 'tail' | { runId: number; idx: number }

/** The window: its pages in order, and whether the first and the last message of the conversation are in them. */
interface Held {
  pages: Logs2Message[][]
  atStart: boolean
  atEnd: boolean
  /**
   * The window ended where the conversation did and has only not heard since (atEnd is false for that reason): its
   * newest row was the last one there was. Cleared when the window is cut at its end, comes to the end again, or is
   * replaced. A window that never held the end (a jump) is not behind.
   */
  behind?: boolean
}
const NONE: Held = { pages: [], atStart: false, atEnd: false }

/** The first row of a page that is a message of the conversation: not a divider the database made at a seam (idx -1). */
function firstReal(page: readonly Logs2Message[]): Logs2Message | undefined {
  return page.find((m) => m.idx >= 0)
}
function lastReal(page: readonly Logs2Message[]): Logs2Message | undefined {
  for (let i = page.length - 1; i >= 0; i--) if (page[i].idx >= 0) return page[i]
  return undefined
}

function scopeKey(scope: Logs2Scope): string {
  return `v:${scope.conversationId}`
}

/** Does a live push belong to this scope? The push names the conversation its rows went into. */
function pushMatchesScope(scope: Logs2Scope, e: LogsNewMessages): boolean {
  return e.conversationId === scope.conversationId
}

function msgKey(m: Logs2Message): string {
  return `${m.runId}:${m.idx}`
}

/** The held rows cut into pages from the END (the newest page is full), at most MAX_PAGES; what goes is the oldest, so the start is then not held. */
function rechunk(rows: Logs2Message[], atStart: boolean): Held {
  const pages: Logs2Message[][] = []
  for (let end = rows.length; end > 0; end -= PAGE_SIZE) pages.unshift(rows.slice(Math.max(0, end - PAGE_SIZE), end))
  let dropped = false
  while (pages.length > MAX_PAGES) { pages.shift(); dropped = true }
  return { pages, atStart: dropped ? false : atStart, atEnd: true }
}

/**
 * The tail read again, joined to what is held: the rows held before the tail's first row, then the tail.
 * Nothing is lost and nothing twice; when the tail starts beyond what is held (a burst of new rows, or a
 * jump window), the tail alone is the window.
 */
function joinTail(held: Held, tail: Logs2Message[]): Held {
  if (tail.length === 0) return held.pages.length === 0 ? { pages: [], atStart: true, atEnd: true } : { ...held, atEnd: true, behind: false }
  const flat = held.pages.flat()
  const first = msgKey(tail[0])
  const at = flat.findIndex((m) => msgKey(m) === first)
  if (at < 0) return { pages: [tail], atStart: tail.length < PAGE_SIZE, atEnd: true }
  return rechunk(flat.slice(0, at).concat(tail), held.atStart)
}

/**
 * Windowed transcript pager. Pass a stable-ish scope; the hook re-initializes
 * (reloads at tail) whenever the scope identity changes.
 *
 * `opening`: a line the window OPENS on instead of the tail (a match the reader picked in a conversation that was not
 * open). Its first read is then the jump's own two reads, so no tail page is read to be thrown away by the jump that
 * follows. It is for the scope the hook was first given: a later scope opens at its tail, as ever.
 */
export function useWindowedTurns(scope: Logs2Scope, opening: { runId: number; idx: number } | null = null): WindowedTurns {
  const [held, setHeldState] = useState<Held>(NONE)
  const [follow, setFollowState] = useState(true)
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [loadingNewer, setLoadingNewer] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const [pageError, setPageError] = useState<'older' | 'newer' | 'jump' | null>(null)
  const [prependToken, setPrependToken] = useState(0)
  const [trimToken, setTrimToken] = useState(0)
  // Retry after a failed first read: the first-read effect asks again.
  const [attempt, setAttempt] = useState(0)
  // The target a search-hit / outline jump last landed on, surfaced to the view so
  // it can scroll the row into view + flash it (null until the first jump).
  const [jumpTarget, setJumpTarget] = useState<{ runId: number; idx: number; nonce: number } | null>(null)

  // Refs that the async callbacks read so they don't capture stale closures and
  // so concurrent loads can be guarded without re-subscribing effects.
  // The window as it stands NOW. Every change goes through setHeld below, which writes it here at once (a render does not:
  // a read that lands meets the window the last change left, not the one last drawn), so a page that lands can say whether
  // it was taken, and the next read is anchored on the rows that are there.
  const heldRef = useRef(held)
  const followRef = useRef(follow)
  followRef.current = follow
  const loadingOlderRef = useRef(false)
  const loadingNewerRef = useRef(false)
  // A generation token: bumped on every (re)initialization so a late-resolving
  // read from a previous scope/jump cannot clobber the current window.
  const genRef = useRef(0)
  // Monotonic id stamped on each jumpTarget so a repeat jump to the SAME target
  // still changes identity and re-triggers the view's scroll + highlight.
  const jumpNonceRef = useRef(0)
  // The jump that could not be read: Retry repeats it, rather than opening the tail.
  const failedJump = useRef<{ runId: number; idx: number } | null>(null)

  const setHeld = useCallback((next: Held | ((h: Held) => Held)) => {
    heldRef.current = typeof next === 'function' ? next(heldRef.current) : next
    setHeldState(next) // (the same changes, in the same order: React reaches the same window)
  }, [])

  const sk = scopeKey(scope)
  // Hold the latest scope in a ref so `read` stays identity-stable per scope key
  // (re-created only when `sk` changes) without depending on the scope object's
  // referential identity, which a caller may recreate every render.
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  // The line the first window of the first scope opens on (see `opening` above), with the scope it is for.
  const openingRef = useRef<{ sk: string; line: { runId: number; idx: number } } | null>(opening ? { sk, line: opening } : null)

  const read = useCallback(
    (anchor: ReadAnchor, dir?: 'older' | 'newer', limit: number = PAGE_SIZE): Promise<Logs2Message[]> => {
      return window.electronAPI.logs2.readMessages({
        scope: scopeRef.current,
        anchor,
        ...(dir ? { dir } : {}),
        limit,
      })
    },
    // re-create when the scope identity (key) changes; scope read via ref.
    [sk],
  )

  // The end of the conversation, read again: new turns extend what is held (a push) and a
  // page shown again catches up (below). Only a reader who follows, at the end.
  const refreshTail = useCallback(() => {
    const myGen = genRef.current
    // Re-read 'tail' (not only what is newer) so /clear & relaunch dividers from the worker land correctly.
    read('tail')
      .then((tail) => {
        if (genRef.current !== myGen) return
        // (Following is the end of the conversation, or no window yet: a first read that failed has nothing held.)
        if (!followRef.current) return
        // A read that succeeded is what the view reports, with rows or none: an
        // earlier read's failure (the first one, while the log worker started) is over.
        setError(null)
        setPageError((e) => (e === 'jump' ? null : e))
        setHeld((prev) => joinTail(prev, tail))
      })
      .catch(() => {
        /* transient; the next push retries */
      })
  }, [read])

  // A surface that was away heard nothing: a reader who is not following, and holds the end, no
  // longer knows it is the end. Say so; the Newer row then reads what was missed when it is reached,
  // and an empty answer makes it the end again.
  const markBehind = useCallback(() => {
    setHeld((h) => (h.atEnd && h.pages.length > 0 ? { ...h, atEnd: false, behind: true } : h))
  }, [])

  // ---- Initial load (tail) + re-init on scope change -----------------------
  // The scope key whose first read has landed. A page that is hidden has this
  // effect set up again when it is shown (PageHost): that is not a new scope, so
  // the window the reader had is kept (older pages loaded, a jump's window,
  // where they are) and a reader still following has the tail read again.
  const loadedKey = useRef<string | null>(null)
  // Did the surface this hook draws in leave the screen since it last followed? A
  // session's Logs pane stays mounted in its tab while another tab shows (a page is
  // let go by its host instead); it hears nothing while off screen, so it is behind
  // when it returns.
  const missed = useRef(false)
  useEffect(() => {
    if (loadedKey.current === sk) {
      missed.current = false
      if (followRef.current) refreshTail()
      else markBehind()
      return
    }
    loadedKey.current = null
    const myGen = ++genRef.current
    // Reads of the scope before are let go: their rows will not be taken, so their flags go too.
    loadingOlderRef.current = false
    loadingNewerRef.current = false
    failedJump.current = null
    setLoadingOlder(false)
    setLoadingNewer(false)
    setLoading(true)
    setError(null)
    setPageError(null)
    setFollowState(true)
    followRef.current = true
    setHeld(NONE)
    // Clear any stale jump target so a new scope can't inherit the prior one's
    // (runId, idx) — they are per-transcript, not globally unique. This keeps the
    // jump machinery's reset consistent with the pages/follow/loading resets.
    setJumpTarget(null)
    let cancelled = false
    // A window that opens on a line reads that line's window and nothing else (a failure of it is the jump's: Retry repeats it).
    const line = openingRef.current
    if (line !== null && line.sk === sk) {
      void jumpTo(line.line)
      return () => {
        cancelled = true
      }
    }
    read('tail')
      .then((tail) => {
        if (cancelled || genRef.current !== myGen) return
        loadedKey.current = sk
        setHeld({ pages: tail.length > 0 ? [tail] : [], atStart: tail.length < PAGE_SIZE, atEnd: true })
      })
      .catch((e) => {
        if (cancelled || genRef.current !== myGen) return
        setError(e instanceof Error ? e : new Error(String(e)))
        setHeld(NONE)
      })
      .finally(() => {
        if (cancelled || genRef.current !== myGen) return
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // `read` is identity-stable per scope key (`sk`), so this re-runs exactly
    // when the scope changes — the intended re-init trigger — or when a failed
    // first read is asked for again (`attempt`; loadedKey is still null then).
  }, [read, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Live follow: subscribe to LOGS2_NEW_MESSAGES ------------------------
  // Only while on screen (LG1): a Logs pane in a tab that is not shown hears
  // nothing and reads nothing, and the log worker follows live only for a view that
  // is on screen. Back on screen, a reader who follows reads the tail page once
  // (the init effect above did already when a page host set this up again).
  // A push for a reader who is not following reads nothing; it only says there is more
  // below (the Newer row), which the reader loads by reaching it.
  const onScreen = useSurfaceOnScreen()
  // What a surface that was away owes when it is back: a follower reads the tail, a reader who is not following is told
  // the end they held may not be the end. It is a reset of what the window knows, so it runs once per change of onScreen
  // (useOnChange), never because a page that was hidden is shown: that is what the first effect above does for a page.
  useOnChange(() => {
    if (!onScreen) { missed.current = true; return }
    if (!missed.current) return
    missed.current = false
    if (followRef.current) refreshTail()
    else markBehind()
  }, [onScreen])
  useEffect(() => {
    if (!onScreen) return
    const unsub = window.electronAPI.logs2.onNewMessages((e) => {
      if (!pushMatchesScope(scopeRef.current, e)) return
      if (!followRef.current) {
        markBehind()
        return // scrolled up — don't yank the user down
      }
      refreshTail()
    })
    return unsub
    // Re-subscribe when the scope key changes (via the stable `read`) and when the
    // surface comes on or goes off screen.
  }, [read, refreshTail, markBehind, onScreen])

  // ---- The Older row: load the next OLDER page -----------------------------
  const loadOlder = useCallback(async (opts?: { fill?: boolean }) => {
    const fill = opts?.fill === true
    if (loadingOlderRef.current) return
    const cur = heldRef.current
    if (cur.atStart || cur.pages.length === 0) return
    // A fill only fills: with every page held, another would let the newest go, and that may be where the reader is.
    if (fill && cur.pages.length >= MAX_PAGES) return
    // A divider (idx -1) is where the database puts a run's first shown span: reading on from it can skip rows.
    const oldest = firstReal(cur.pages[0])
    if (!oldest) return
    loadingOlderRef.current = true
    setLoadingOlder(true)
    const myGen = genRef.current
    try {
      const older = await read({ runId: oldest.runId, idx: oldest.idx }, 'older')
      if (genRef.current !== myGen) return
      // A page read: its own failure is over, and so is a jump's (it said where the reader asked to go, not which page).
      setPageError((e) => (e === 'older' || e === 'jump' ? null : e))
      // The window the page lands on, not the one it was asked for (it may have been formed again meanwhile).
      const before = heldRef.current
      setHeld((prev) => {
        // The window was formed again while this was on its way (a live refresh let its oldest page go): the page would not meet it.
        const now = prev.pages[0] && firstReal(prev.pages[0])
        if (!now || msgKey(now) !== msgKey(oldest)) return prev
        // A fill that was asked for two pages and lands when the window has three (the other end's fill landed first) is let go.
        if (fill && prev.pages.length >= MAX_PAGES) return prev
        if (older.length === 0) return prev.atStart ? prev : { ...prev, atStart: true }
        const pages = [older, ...prev.pages]
        let atEnd = prev.atEnd
        let behind = prev.behind
        // Prepending → if we exceed the cap, drop the NEWEST page so the window stays ≤ MAX_PAGES (and it no longer ends where the conversation did).
        while (pages.length > MAX_PAGES) { pages.pop(); atEnd = false; behind = false }
        return { pages, atStart: older.length < PAGE_SIZE, atEnd, behind }
      })
      // Was the page taken? A page the window did not take (formed again meanwhile, or a fill met three pages) left it as it
      // was, and then moved nothing: no place to keep, and no end let go.
      const taken = heldRef.current !== before
      // Signal the component to preserve scroll position on this prepend.
      if (taken && older.length > 0) {
        setPrependToken((t) => t + 1)
        // A fourth page lets the newest go: the end is no longer held, and a reader who followed it does not.
        if (before.atEnd && before.pages.length >= MAX_PAGES) { setFollowState(false); followRef.current = false }
      }
    } catch {
      // The window is as it was; the Older row says it could not read, and Retry asks again.
      if (genRef.current === myGen) setPageError('older')
    } finally {
      // Only the read that is still the window's clears its flags: a jump or a new scope has cleared them already.
      if (genRef.current === myGen) {
        setLoadingOlder(false)
        loadingOlderRef.current = false
      }
    }
  }, [read])

  // ---- The Newer row: load the next NEWER page -----------------------------
  const loadNewer = useCallback(async (opts?: { stillAtBottom?: () => boolean; fill?: boolean }) => {
    const fill = opts?.fill === true
    if (loadingNewerRef.current) return
    const cur = heldRef.current
    if (cur.atEnd || cur.pages.length === 0) return
    // A fill only fills: with every page held, another would let the oldest go, and that may be where the reader is.
    if (fill && cur.pages.length >= MAX_PAGES) return
    // A divider (idx -1) can end a page read toward the start; the database places it at the run's FIRST shown span: read on from the last real row.
    const last = lastReal(cur.pages[cur.pages.length - 1])
    if (!last) return
    loadingNewerRef.current = true
    setLoadingNewer(true)
    const myGen = genRef.current
    // Did the window only miss rows (it ended where the conversation did)? Read now: the page below may replace the window.
    const wasBehind = cur.behind === true
    try {
      const newer = await read({ runId: last.runId, idx: last.idx }, 'newer')
      if (genRef.current !== myGen) return
      // A page read: its own failure is over, and so is a jump's (it said where the reader asked to go, not which page).
      setPageError((e) => (e === 'newer' || e === 'jump' ? null : e))
      const before = heldRef.current
      setHeld((prev) => {
        const p = prev.pages[prev.pages.length - 1]
        const l = p && lastReal(p)
        if (!l || msgKey(l) !== msgKey(last)) return prev // formed again meanwhile
        // A fill that was asked for two pages and lands when the window has three (the other end's fill landed first) is let go.
        if (fill && prev.pages.length >= MAX_PAGES) return prev
        if (newer.length === 0) return prev.atEnd ? prev : { ...prev, atEnd: true, behind: false }
        const pages = [...prev.pages, newer]
        let atStart = prev.atStart
        // Appending → if we exceed the cap, drop the OLDEST page, so the start is no longer held.
        while (pages.length > MAX_PAGES) { pages.shift(); atStart = false }
        return { pages, atStart, atEnd: newer.length < PAGE_SIZE }
      })
      // Was the page taken? A page the window did not take (it was formed again meanwhile, or a fill met three pages) left it
      // as it was, and then moved nothing: no place to keep, and no follow.
      const taken = heldRef.current !== before
      // The oldest page goes when the window the page LANDS on holds three (it may have grown or shrunk since it was asked for).
      if (taken && before.pages.length >= MAX_PAGES && newer.length > 0) setTrimToken((t) => t + 1)
      // The reader who asked from the bottom is still there, and what they reach is the live end: a window that only missed
      // rows has them now, or the end turned out to be where they are. They follow again. Reading forward into the last page
      // of a window that never held the end is reading: nothing moves, and the scroll to the bottom turns the follow on.
      if (taken && (newer.length === 0 || (wasBehind && newer.length < PAGE_SIZE)) && opts?.stillAtBottom?.()) {
        setFollowState(true)
        followRef.current = true
      }
    } catch {
      if (genRef.current === myGen) setPageError('newer')
    } finally {
      if (genRef.current === myGen) {
        setLoadingNewer(false)
        loadingNewerRef.current = false
      }
    }
  }, [read])

  // ---- Jump: reload a window around the target ------------------------------
  const jumpTo = useCallback(
    async (target: { runId: number; idx: number }) => {
      const myGen = ++genRef.current // invalidate any in-flight reads
      // ...and the flags of those reads: they will not clear them (they are no longer the window's).
      loadingOlderRef.current = false
      loadingNewerRef.current = false
      setLoadingOlder(false)
      setLoadingNewer(false)
      setFollowState(false)
      followRef.current = false
      // Surface the target so the view can scroll to + flash the exact row once
      // the window settles. Stamp a fresh nonce every time.
      setJumpTarget({ runId: target.runId, idx: target.idx, nonce: ++jumpNonceRef.current })
      setLoading(true)
      setError(null)
      setPageError(null)
      try {
        // The backend has NO centered read: 'older'/'newer' are STRICTLY exclusive
        // of the anchor tuple (transcripts-db.ts readMessagesPage). Rows before the
        // line: an older read anchored at it. The line and the rows after it: a newer
        // read anchored at idx-1 (the first row strictly after (runId, idx-1) within the
        // same run is exactly (runId, idx), the target; idx-1 = -1 when idx === 0 is
        // fine: the first row after idx:-1 is idx:0).
        const [forward, older] = await Promise.all([
          read({ runId: target.runId, idx: target.idx - 1 }, 'newer', JUMP_AFTER + 1),
          read({ runId: target.runId, idx: target.idx }, 'older', JUMP_BEFORE),
        ])
        if (genRef.current !== myGen) return
        setHeld({
          pages: [...(older.length > 0 ? [older] : []), forward],
          atStart: older.length < JUMP_BEFORE,
          atEnd: forward.length < JUMP_AFTER + 1,
        })
        // The window is the reader's now, as the first read's was.
        loadedKey.current = scopeKey(scopeRef.current)
        failedJump.current = null
      } catch (e) {
        if (genRef.current !== myGen) return
        failedJump.current = { runId: target.runId, idx: target.idx }
        // Over rows already held the failure is said in place and the window stays; with none held it is a failed read.
        if (heldRef.current.pages.length > 0) setPageError('jump')
        else setError(e instanceof Error ? e : new Error(String(e)))
      } finally {
        if (genRef.current === myGen) setLoading(false)
      }
    },
    [read],
  )

  // Following is the end of the conversation: a reader away from it is not pulled there.
  const setFollow = useCallback((v: boolean) => {
    const next = v && heldRef.current.atEnd
    setFollowState(next)
    followRef.current = next
  }, [])

  const retry = useCallback(() => {
    const again = failedJump.current
    if (again) void jumpTo(again)
    else setAttempt((n) => n + 1)
  }, [jumpTo])

  // ---- Flatten mounted pages in global order, deduped ----------------------
  const messages = useMemo(() => {
    // Pages arrive PRE-ORDERED from the DB and are held in reading order, contiguous and
    // non-overlapping, so concatenating them yields correct GLOBAL order — we must NOT
    // re-sort by (runId, idx), which would disagree with the DB's key for backdated or
    // imported runs. Dedup by (runId, idx) keeping the first occurrence guards a page seam
    // (a synthesized divider can end one page and start the next).
    const out: Logs2Message[] = []
    const seen = new Set<string>()
    for (const page of held.pages) {
      for (const m of page) {
        const k = msgKey(m)
        if (seen.has(k)) continue
        seen.add(k)
        out.push(m)
      }
    }
    return out
  }, [held.pages])

  return {
    messages,
    pageCount: held.pages.length,
    follow,
    loading,
    loadingOlder,
    loadingNewer,
    atStart: held.atStart,
    atEnd: held.atEnd,
    error,
    pageError,
    setFollow,
    retry,
    loadOlder,
    loadNewer,
    jumpTo,
    prependToken,
    trimToken,
    jumpTarget,
  }
}
