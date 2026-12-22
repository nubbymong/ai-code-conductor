import { useEffect, useRef } from 'react'
import { setFrontCovered, useRestoreCoverStore } from '../stores/restoreCoverStore'

/**
 * Sets the one flag "the tab in front cannot be seen" from App's state (2.1.3-beta.42, #825): the restore run and its cover, or the launch dialogs
 * held after it (the splash, the release notes, another page: lib/splash-hold.ts launchDialogsHeld), or a page that is due and not yet drawn
 * (utils/bootGates.ts pageDueNotDrawn).
 */
export function useFrontCovered(restoreRunOn: boolean, dialogsHeld: boolean, pageDue: boolean): void {
  const covered = restoreRunOn || dialogsHeld || pageDue
  useEffect(() => { setFrontCovered(covered) }, [covered])
}

/**
 * The tab in front starts under the Restoring cover and says nothing of being shown (TerminalView): nobody can see it yet, and the five minutes main
 * allows a session kept for it must not start before they can. This says the word once, when nothing is over it any more (the cover gone, no
 * page holding the dialogs and none due), for the tab that is in front then (pty:tabShown; main ignores it for a tab with nothing kept). A tab that becomes the
 * front later says it itself, at its first look. No channel and no argument of its own: the existing tabShown.
 */
export function useTellFrontShown(activeSessionId: string | null): void {
  const covered = useRestoreCoverStore((s) => s.covered)
  const was = useRef(false)
  const active = useRef(activeSessionId)
  active.current = activeSessionId
  useEffect(() => {
    const goneNow = was.current && !covered
    was.current = covered
    if (!goneNow || active.current === null) return
    try { window.electronAPI?.pty?.tabShown?.(active.current) } catch { /* main keeps no limit for it then */ }
  }, [covered])
}
