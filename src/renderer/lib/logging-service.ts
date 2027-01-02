/**
 * WAIT42 PR 4 (#823): what a part of the app that reads Transcripts knows of the service behind it.
 *
 * The Logs page, a session's Logs pane and the Settings Size line each read through the same worker. When it does not answer
 * (it hangs: it is up and says nothing) or is restarting after a press, each of them says so in the part's own words with the one
 * action, and reads again when it listens. They all read the Services row's state, the one the title bar's feed keeps from main's
 * push (SERVICE_HEALTH_UPDATE); nothing new is asked of main, and no part keeps a timer or a count of its own.
 *
 * Pure reading in readLogging; the two hooks and the press are the thin edge.
 */
import { useEffect, useRef } from 'react'
import { SERVICE_ID } from '../../shared/service-health'
import type { DiagnosticsSnapshot } from '../../shared/service-health'
import { useTitleStatusStore } from '../stores/titleStatusStore'

/** How Transcripts stands, as a part that reads through it needs to know: not read yet, listening, silent, restarting, or any other state (a part
 *  that reads it then has its own words for a failure: Could not load, Retry). */
export type LoggingNow = 'unread' | 'listening' | 'not-answering' | 'restarting' | 'other'

export function readLogging(snap: DiagnosticsSnapshot | null | undefined): LoggingNow {
  const row = snap?.services.find((s) => s.id === SERVICE_ID.logging)
  if (!row) return 'unread'
  switch (row.state) {
    case 'listening': return 'listening'
    case 'not-answering': return 'not-answering'
    case 'restarting': return 'restarting'
    default: return 'other'
  }
}

/** Transcripts as it stands now: a part re-renders only when this changes (the store's snapshot moves only when main sends a picture, after
 *  the one first read of the title bar). */
export function useLoggingNow(): LoggingNow {
  return useTitleStatusStore((s) => readLogging(s.snap))
}

/** The one action of a silent Transcripts: restart it (the Services row's own Restart). */
export function restartLogging(): void {
  try {
    void Promise.resolve(window.electronAPI?.serviceHealth?.restart?.(SERVICE_ID.logging)).catch(() => { /* the row says what it did */ })
  } catch { /* no bridge: the row says what it did */ }
}

/** Calls `back` when Transcripts listens again after it was silent or restarting (not at the first read, and not when it was never away). */
export function useOnLoggingBack(back: () => void): void {
  const now = useLoggingNow()
  const was = useRef<LoggingNow>(now)
  const latest = useRef(back)
  latest.current = back
  useEffect(() => {
    const before = was.current
    was.current = now
    if (now === 'listening' && (before === 'not-answering' || before === 'restarting')) latest.current()
  }, [now])
}
