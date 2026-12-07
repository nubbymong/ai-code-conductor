import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useSessionStore } from './sessionStore'
import {
  parseClosedTabDecisionNotices,
  parseDecisionNotices,
  type CanvasDecisionNotice,
  type ClosedTabDecisionNotice,
} from '../../shared/canvas-decision-notice'

/**
 * 2.1.3-beta.31 (planning #536, RC2; plan section 3.4, lane L7): each
 * session's canvas decisions that have not reached its agent, read from main's
 * decision record (canvas:decisionNotices) and read again on main's push after
 * a change of that session's decisions. The record is main's and survives a
 * restart of the app, so nothing here is kept beyond the latest read.
 *
 * Read lazily per session (the tab's mark and the canvas notice ask when they
 * mount), and the listener is set up once, early (App.tsx), and never torn
 * down; the readers also ask for it, so nothing depends on that order.
 *
 * Fix round 1 (review MAJOR 3): closed tabs' ENDED decisions too, per front
 * page that asked (canvas:closedDecisionNotices, keyed by the asking
 * session), read again after a change of a session that has no tab here.
 *
 * Recheck MINOR 2: main lists a closed tab's decision only once its run is
 * gone (isSessionLive), and a close pushes before that: pty:kill runs the
 * close's cleanups and the push synchronously, and the run's own exit (over
 * the helper connection, for a held tab) marks it gone after. So the front
 * page reads on every mount, not only its first, and a push for a session
 * with no tab here reads once more CLOSED_REREAD_MS later.
 *
 * Lane L12a: a held tab's exit can mark it gone more than 2 s after the push,
 * and a front page already open then would list the decision only at its next
 * mount. So the front pages read again at each of CLOSED_REREAD_AT_MS after
 * the push, until a front page lists a decision of that session, or the
 * session's own read lists no ENDED decision of it (nothing of it is left for
 * a front page), or the last of them.
 */

interface DecisionNoticeState {
  bySessionId: Record<string, CanvasDecisionNotice[]>
  /** Sessions read at least once. */
  loaded: Record<string, true>
  refresh: (sessionId: string) => Promise<void>
  /** Closed tabs' notices, by the session whose front page asked. */
  closedByAsker: Record<string, ClosedTabDecisionNotice[]>
  closedLoaded: Record<string, true>
  refreshClosed: (askingSessionId: string) => Promise<void>
}

/** The latest read per session wins: an older answer arriving late is dropped. */
const epochs = new Map<string, number>()
const closedEpochs = new Map<string, number>()

/** Lane L12a: the sessions with no tab here that a push named and the front
 *  pages still read again for, each in one of two states. 'waiting': the push
 *  named it and nothing says yet that no decision of it is left. 'none-left':
 *  the session's own read since that push answered with no ENDED decision of
 *  it. A read that failed says nothing, so it leaves the session 'waiting'. */
type ClosedWait = 'waiting' | 'none-left'
const closedWaiting = new Map<string, ClosedWait>()

export const useCanvasDecisionNoticeStore = create<DecisionNoticeState>((set) => ({
  bySessionId: {},
  loaded: {},
  closedByAsker: {},
  closedLoaded: {},
  refreshClosed: async (askingSessionId) => {
    const read = window.electronAPI?.canvas?.closedDecisionNotices
    if (typeof read !== 'function') return
    const epoch = (closedEpochs.get(askingSessionId) ?? 0) + 1
    closedEpochs.set(askingSessionId, epoch)
    let list: ClosedTabDecisionNotice[]
    try {
      list = parseClosedTabDecisionNotices(await read({ sessionId: askingSessionId }))
    } catch {
      list = []
    }
    if (closedEpochs.get(askingSessionId) !== epoch) return
    set((s) => {
      const closedByAsker = { ...s.closedByAsker }
      if (list.length > 0) closedByAsker[askingSessionId] = list
      else delete closedByAsker[askingSessionId]
      return { closedByAsker, closedLoaded: s.closedLoaded[askingSessionId] ? s.closedLoaded : { ...s.closedLoaded, [askingSessionId]: true } }
    })
  },
  refresh: async (sessionId) => {
    const read = window.electronAPI?.canvas?.decisionNotices
    if (typeof read !== 'function') return
    const epoch = (epochs.get(sessionId) ?? 0) + 1
    epochs.set(sessionId, epoch)
    let list: CanvasDecisionNotice[]
    let answered = true
    try {
      list = parseDecisionNotices(await read({ sessionId }))
    } catch {
      // An unread record shows nothing rather than inventing a notice.
      list = []
      answered = false
    }
    if (epochs.get(sessionId) !== epoch) return
    if (answered && closedWaiting.has(sessionId)) closedWaiting.set(sessionId, list.some((n) => n.ended) ? 'waiting' : 'none-left')
    set((s) => {
      const bySessionId = { ...s.bySessionId }
      if (list.length > 0) bySessionId[sessionId] = list
      else delete bySessionId[sessionId]
      return { bySessionId, loaded: s.loaded[sessionId] ? s.loaded : { ...s.loaded, [sessionId]: true } }
    })
  },
}))

let listening = false

/** When, after a push for a session with no tab here, the closed-tab lists
 *  read again (each from the push): the push of a close comes before the
 *  run's exit marks the session gone in main, so the read at the push can
 *  still see it running, and a held tab's exit (over the helper connection)
 *  can take longer than the first wait (lane L12a). */
export const CLOSED_REREAD_AT_MS: readonly number[] = [2_000, 5_000, 15_000]
/** The first of them. */
export const CLOSED_REREAD_MS = CLOSED_REREAD_AT_MS[0]
let closedReread: ReturnType<typeof setTimeout> | null = null

/** Every front page that has read the closed tabs' list, read again. */
function rereadClosedLists(): void {
  const store = useCanvasDecisionNoticeStore.getState()
  for (const asker of Object.keys(store.closedLoaded)) void store.refreshClosed(asker)
}

/** A waited-for session is waited for no more: a front page lists a
 *  decision of it (main reads it gone), or its own read since the push
 *  listed no ENDED decision of it (its last one dismissed, say). */
function closedSettled(sessionId: string): boolean {
  if (closedWaiting.get(sessionId) === 'none-left') return true
  const lists = Object.values(useCanvasDecisionNoticeStore.getState().closedByAsker)
  return lists.some((list) => list.some((n) => n.sessionId === sessionId))
}

/** The read at CLOSED_REREAD_AT_MS[step] after the push, unless every
 *  waited-for session is settled by then; after the last, none is waited for. */
function scheduleClosedReread(step: number): void {
  if (step >= CLOSED_REREAD_AT_MS.length) { closedWaiting.clear(); return }
  const at = CLOSED_REREAD_AT_MS[step]
  closedReread = setTimeout(() => {
    closedReread = null
    for (const id of [...closedWaiting.keys()]) if (closedSettled(id)) closedWaiting.delete(id)
    if (closedWaiting.size === 0) return
    rereadClosedLists()
    scheduleClosedReread(step + 1)
  }, at - (step > 0 ? CLOSED_REREAD_AT_MS[step - 1] : 0))
}

/** Read a session again on main's push. Once for the renderer's life; idempotent. */
export function setupCanvasDecisionNoticeListener(): void {
  if (listening) return
  const subscribe = window.electronAPI?.canvas?.onDecisionNoticesChanged
  if (typeof subscribe !== 'function') return
  listening = true
  subscribe((e) => {
    const sessionId = (e as { sessionId?: unknown } | null)?.sessionId
    if (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 128) {
      // A session with no tab here (one just closed, or a closed tab's
      // decision dismissed): waited for from this push, so its own read
      // below says whether anything of it is left for a front page.
      const noTab = !useSessionStore.getState().sessions.some((x) => x.id === sessionId)
      if (noTab) closedWaiting.set(sessionId, 'waiting')
      void useCanvasDecisionNoticeStore.getState().refresh(sessionId)
      // The front pages that list closed tabs read now, and again at each of
      // CLOSED_REREAD_AT_MS while the run's exit may not yet have marked it
      // gone (the latest such push sets when).
      if (noTab) {
        rereadClosedLists()
        if (closedReread !== null) clearTimeout(closedReread)
        scheduleClosedReread(0)
      }
    }
  })
}

const NONE: CanvasDecisionNotice[] = []
const NONE_CLOSED: ClosedTabDecisionNotice[] = []

/** A session's notices, read on first use. */
export function useCanvasDecisionNotices(sessionId: string): CanvasDecisionNotice[] {
  const list = useCanvasDecisionNoticeStore((s) => s.bySessionId[sessionId] ?? NONE)
  const loaded = useCanvasDecisionNoticeStore((s) => !!s.loaded[sessionId])
  useEffect(() => {
    setupCanvasDecisionNoticeListener()
    if (!loaded) void useCanvasDecisionNoticeStore.getState().refresh(sessionId)
  }, [sessionId, loaded])
  return list
}

/** Closed tabs' notices for this session's front page, read on every mount
 *  (a tab closed since the last read may have been running then), without
 *  the sessions that have a tab here (one restored and not yet started reads
 *  as not running in main for a moment). */
export function useClosedTabDecisionNotices(askingSessionId: string): ClosedTabDecisionNotice[] {
  const list = useCanvasDecisionNoticeStore((s) => s.closedByAsker[askingSessionId] ?? NONE_CLOSED)
  const open = useSessionStore((s) => s.sessions.map((x) => x.id).join(','))
  useEffect(() => {
    setupCanvasDecisionNoticeListener()
    void useCanvasDecisionNoticeStore.getState().refreshClosed(askingSessionId)
  }, [askingSessionId])
  return useMemo(() => {
    if (list.length === 0) return list
    const tabs = new Set(open ? open.split(',') : [])
    const shown = list.filter((n) => !tabs.has(n.sessionId))
    return shown.length === list.length ? list : shown
  }, [list, open])
}

/** Forget the listener and the reads. Tests only. */
export function _resetCanvasDecisionNoticesForTest(): void {
  listening = false
  if (closedReread !== null) clearTimeout(closedReread)
  closedReread = null
  closedWaiting.clear()
  epochs.clear()
  closedEpochs.clear()
  useCanvasDecisionNoticeStore.setState({ bySessionId: {}, loaded: {}, closedByAsker: {}, closedLoaded: {} })
}
