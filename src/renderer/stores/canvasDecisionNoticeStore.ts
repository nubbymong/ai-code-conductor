import { useEffect } from 'react'
import { create } from 'zustand'
import { parseDecisionNotices, type CanvasDecisionNotice } from '../../shared/canvas-decision-notice'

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
 */

interface DecisionNoticeState {
  bySessionId: Record<string, CanvasDecisionNotice[]>
  /** Sessions read at least once. */
  loaded: Record<string, true>
  refresh: (sessionId: string) => Promise<void>
}

/** The latest read per session wins: an older answer arriving late is dropped. */
const epochs = new Map<string, number>()

export const useCanvasDecisionNoticeStore = create<DecisionNoticeState>((set) => ({
  bySessionId: {},
  loaded: {},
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
    }
  })
}

const NONE: CanvasDecisionNotice[] = []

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

/** Forget the listener and the reads. Tests only. */
export function _resetCanvasDecisionNoticesForTest(): void {
  listening = false
  epochs.clear()
  useCanvasDecisionNoticeStore.setState({ bySessionId: {}, loaded: {} })
}
