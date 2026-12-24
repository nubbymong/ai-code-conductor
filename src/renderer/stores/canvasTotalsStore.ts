import { create } from 'zustand'
import type { CanvasSessionTotals, CanvasTotalsAnswer, CanvasTotalsEntry, ResumableRow } from '../../shared/canvas'
import { useSessionStore } from './sessionStore'

/**
 * "3 canvases, 2 with reviews waiting" — the number that spans canvases.
 *
 * A session owns many canvases and the pane shows one. The pane's own count
 * ("2 reviews open") is honest about THAT canvas and says nothing about the
 * others; the 2026-08-20 dimensions pass shipped it as the small honest number
 * and deferred the total ("worth doing, not worth doing first"). This is the
 * total: every canvas this session owns, what is still owed on each, summed.
 *
 * Source: `canvas:totals`: the canvases each session owns with what is owed on
 * each, and the ownerless ones it may resume. One read answers every tab: the
 * refreshes asked for in the same turn go out as one call naming the open tabs.
 *
 * Refreshed lazily the first time a session's Canvas button mounts, and on
 * every `canvas:changed` / `canvas:reviewChanged` push for that session —
 * which is every moment the answer can change. Debounced: a review submit
 * fires both pushes within a millisecond.
 *
 * `unknown` is the count of owned canvases whose review store could not be
 * read. main leaves `openReviewCount` UNDEFINED rather than 0 for those, and
 * the UI must not present "could not tell" as "nothing owed".
 */
export interface CanvasTotals {
  loaded: boolean
  /** Canvases this session owns (including the one on screen). */
  canvases: number
  /** Open reviews summed across them. */
  openReviews: number
  /** Owned canvases with at least one open review. */
  withOpenReviews: number
  /** Owned canvases whose counts could not be read. */
  unknown: number
  /** Open reviews on the canvas the session is currently showing (0 when unreadable). */
  onActive: number
  /**
   * THE queue number (#364, recut in #470): CANVASES waiting on the user —
   * a canvas counts once whether it owes a first review, verdict rounds, or
   * both ("a count above 1 is legitimate across different canvases, never for
   * the same item"). One row per owing canvas too. One derivation feeds
   * the Canvas button, the queue list, the tab mark and the pane lead, so the
   * numbers can never disagree.
   */
  queue: number
  /** The sweep's view of the on-screen canvas's share of `queue` — subtracted
   *  by consumers that read that canvas from the fresher live mirrors. */
  queueOnActive: number
  /** The owed canvases, one row each, newest first. */
  queueRows: CanvasQueueRow[]
  /**
   * OWNERLESS in-flight canvases on this project that any session here may
   * pick up (M4). Distinct from `queue` in kind, not just in number: the queue
   * is work this session OWNS and owes an answer on, this is work nobody
   * currently holds. Never mixed into `queue` — the button says "Review
   * needed" for one and shows a quiet dot for the other.
   */
  resumables: number
  /** Those canvases, one row each, as main ordered them. The count is derived
   *  from this list so the dot and the popover can never disagree. */
  resumableRows: ResumableRow[]
}

/** One owing canvas in the queue list. */
export interface CanvasQueueRow {
  canvasId: string
  title?: string
  /** C1: only open versions awaiting review queue — the verdict kind is gone. */
  kind: 'review'
  /** When it became owed. */
  at: string
  onActive: boolean
}

interface State {
  bySessionId: Record<string, CanvasTotals>
}

interface Actions {
  refresh: (sessionId: string) => Promise<void>
  /** Debounced refresh for the push listeners. */
  scheduleRefresh: (sessionId: string) => void
  reset: () => void
}

const defaultTotals = (): CanvasTotals => ({
  loaded: false, canvases: 0, openReviews: 0, withOpenReviews: 0, unknown: 0, onActive: 0,
  queue: 0, queueOnActive: 0, queueRows: [], resumables: 0, resumableRows: [],
})

/** Fold a library listing into the session's totals. Exported for tests. */
export function totalsFromEntries(entries: CanvasTotalsEntry[]): CanvasTotals {
  const t: CanvasTotals = { ...defaultTotals(), loaded: true }
  for (const e of entries) {
    if (!e.ownedByThisSession && !e.isActiveForThisSession) continue
    // A signed-off canvas (#476) is terminal history: it owes nothing and is
    // not part of the working count or the queue. By invariant it carries no
    // awaitingReview/verdictRounds, but skip it outright so a stale count can
    // never surface a completed canvas in the pill.
    if (e.completed) continue
    t.canvases++
    // ONE canvas is at most ONE owed item (#470, owner: "a count above 1 is
    // legitimate across different canvases, never for the same item") — one
    // row per owing canvas too, so the pill and the list under it agree. A
    // canvas owing BOTH kinds shows as the ready render (the newest ask); the
    // verdict detail rides `rounds` when that is the kind. The review-needed
    // half comes from the canvas RECORD, so it counts even when the review
    // store is unreadable — a hand-over must never disappear behind a broken
    // reviews.json.
    // C1: the queue counts ONLY open versions awaiting the user's review.
    // "Rounds awaiting verdicts" ceased to exist as user debt (a submit
    // carries the verdict; legacy piles settle on load), so the verdict arm
    // is gone rather than zeroed.
    if (e.awaitingReview) {
      t.queue++
      if (e.isActiveForThisSession) t.queueOnActive++
      t.queueRows.push({
        canvasId: e.canvasId,
        ...(e.title ? { title: e.title } : {}),
        kind: 'review' as const,
        at: e.awaitingReviewAt ?? e.lastRenderedAt,
        onActive: !!e.isActiveForThisSession,
      })
    }
    if (e.openReviewCount === undefined) { t.unknown++; continue }
    t.openReviews += e.openReviewCount
    if (e.openReviewCount > 0) t.withOpenReviews++
    if (e.isActiveForThisSession) t.onActive = e.openReviewCount
  }
  t.queueRows.sort((a, b) => {
    const at = Date.parse(a.at)
    const bt = Date.parse(b.at)
    if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return bt - at
    return a.canvasId < b.canvasId ? -1 : a.canvasId > b.canvasId ? 1 : 0
  })
  return t
}

/** One session's share of the answer, folded. A list that is not one reads as empty. */
function totalsOfSession(answer: CanvasSessionTotals): CanvasTotals {
  const rows = Array.isArray(answer.resumables) ? answer.resumables : []
  return {
    ...totalsFromEntries(Array.isArray(answer.entries) ? answer.entries : []),
    resumables: rows.length,
    resumableRows: rows,
  }
}

/** Sessions asked about since the last call went out, and that call. */
let wanted = new Set<string>()
let flight: Promise<void> | null = null

/** One timer for the pushes, and the sessions they named. */
const pending = new Set<string>()
let timer: ReturnType<typeof setTimeout> | null = null

const openTabIds = (): string[] => useSessionStore.getState().sessions.map((s) => s.id)

/** What the pushes named goes into the call about to be made. A push can name a closed tab's session
 *  (one of its canvases was deleted): it has no button, so every open tab is asked about instead. */
function takePushes(): void {
  if (timer) clearTimeout(timer)
  timer = null
  const open = openTabIds()
  const closed = [...pending].some((id) => !open.includes(id))
  for (const id of closed ? open : pending) wanted.add(id)
  pending.clear()
}

export const useCanvasTotalsStore = create<State & Actions>((set) => {
  const read = async (): Promise<void> => {
    // At a start every tab mark's ask is still on the timer: it goes with this call.
    takePushes()
    const asked = [...wanted].slice(0, 256)
    wanted = new Set()
    flight = null
    let answer: CanvasTotalsAnswer | null = null
    try {
      // The open tabs are what main takes to be on screen: a canvas of one of them is not offered to resume.
      answer = await window.electronAPI.canvas.totals({ sessionIds: asked, openTileSessionIds: openTabIds().slice(0, 256) })
    } catch {
      answer = null
    }
    const told = answer?.bySessionId ?? {}
    set((s) => {
      const bySessionId = { ...s.bySessionId }
      for (const id of asked) {
        if (told[id]) bySessionId[id] = totalsOfSession(told[id])
        // Could not be read: keep what was known, never zero it. Marked loaded, so its button stops asking.
        else bySessionId[id] ??= { ...defaultTotals(), loaded: true }
      }
      return { bySessionId }
    })
  }

  // The refreshes asked for in one turn go out as one call.
  const soon = (): Promise<void> => (flight ??= Promise.resolve().then(read))

  const refresh = (sessionId: string): Promise<void> => {
    wanted.add(sessionId)
    return soon()
  }

  return {
    bySessionId: {},
    refresh,

    scheduleRefresh: (sessionId) => {
      pending.add(sessionId)
      timer ??= setTimeout(() => {
        takePushes()
        void soon()
      }, 150)
    },

    reset: () => {
      if (timer) clearTimeout(timer)
      timer = null
      pending.clear()
      wanted = new Set()
      flight = null
      set({ bySessionId: {} })
    },
  }
})
