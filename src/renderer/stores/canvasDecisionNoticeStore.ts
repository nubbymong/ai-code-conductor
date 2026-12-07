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
    try {
      list = parseDecisionNotices(await read({ sessionId }))
    } catch {
      // An unread record shows nothing rather than inventing a notice.
      list = []
    }
    if (epochs.get(sessionId) !== epoch) return
    set((s) => {
      const bySessionId = { ...s.bySessionId }
      if (list.length > 0) bySessionId[sessionId] = list
      else delete bySessionId[sessionId]
      return { bySessionId, loaded: s.loaded[sessionId] ? s.loaded : { ...s.loaded, [sessionId]: true } }
    })
  },
}))

let listening = false

/** How long after a push for a session with no tab here the closed-tab lists
 *  read once more: the push of a close comes before the run's exit marks the
 *  session gone in main, so the read at the push can still see it running. */
export const CLOSED_REREAD_MS = 2_000
let closedReread: ReturnType<typeof setTimeout> | null = null

/** Every front page that has read the closed tabs' list, read again. */
function rereadClosedLists(): void {
  const store = useCanvasDecisionNoticeStore.getState()
  for (const asker of Object.keys(store.closedLoaded)) void store.refreshClosed(asker)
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
      void useCanvasDecisionNoticeStore.getState().refresh(sessionId)
      // A session with no tab here (one just closed, or a closed tab's
      // decision dismissed): the front pages that list closed tabs read now,
      // and once more after the run's exit has had time to mark it gone (the
      // latest such push sets when).
      if (!useSessionStore.getState().sessions.some((x) => x.id === sessionId)) {
        rereadClosedLists()
        if (closedReread !== null) clearTimeout(closedReread)
        closedReread = setTimeout(() => { closedReread = null; rereadClosedLists() }, CLOSED_REREAD_MS)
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
  epochs.clear()
  closedEpochs.clear()
  useCanvasDecisionNoticeStore.setState({ bySessionId: {}, loaded: {}, closedByAsker: {}, closedLoaded: {} })
}
