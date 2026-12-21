import { useEffect, useRef } from 'react'
import { useRestoreCoverStore } from '../stores/restoreCoverStore'

/**
 * The tab in front starts under the Restoring cover and says nothing of being shown (TerminalView): nobody can see it yet, and the five minutes main
 * allows a session kept for it must not start before they can. This says the word once, when the cover goes, for the tab that is in front then
 * (pty:tabShown; main ignores it for a tab with nothing kept). A tab that becomes the front later says it itself, at its first look. No channel and
 * no argument of its own: the existing tabShown.
 */
export function useTellFrontShown(activeSessionId: string | null): void {
  const up = useRestoreCoverStore((s) => s.up)
  const was = useRef(false)
  const active = useRef(activeSessionId)
  active.current = activeSessionId
  useEffect(() => {
    const goneNow = was.current && !up
    was.current = up
    if (!goneNow || active.current === null) return
    try { window.electronAPI?.pty?.tabShown?.(active.current) } catch { /* main keeps no limit for it then */ }
  }, [up])
}
