import { useEffect, useRef } from 'react'
import { useSessionStore } from '../stores/sessionStore'
import { hasSpawned } from '../ptyTracker'
import { reportUpdateHandover } from '../lib/update-handover'

/**
 * aicc_planning#515: the resume prompt's turn in the boot chain (bootGates,
 * 'resume') when the saved set came from an app update the user chose Save
 * sessions for, read by a newer version (restoreOfferAtStart's `atOnce`).
 * Nothing is asked: it shows nothing and, once, restores (`onRestore`, the
 * same restore the prompt's Resume starts). It takes the prompt's turn rather
 * than restoring at load, so every page the chain shows before it (the
 * release notes, the indexing notice) still comes first, and nothing starts
 * behind one. Main heard at the startup load which tabs come back
 * (tellMainTabsComingBack), so a session the update kept for one waits for it
 * meanwhile with no time limit. Once only, also when React runs its effects
 * twice in development.
 *
 * 2.1.3-beta.34 (lane UH; planning #532 frames b and c): once the restore
 * has landed (`onRestore`'s promise gives true), main is asked what came of
 * each tab through the update, and the restore notice says it when there is
 * something to say (lib/update-handover.ts, UpdateHandoverNotice.tsx). The
 * tabs are read from the store then: the restore put them there. This
 * component has gone by then (the restore clears the prompt's turn), so it
 * sets no state of its own. `onRestored` is that report (tests give their own).
 */
export default function RestoreAfterUpdate({ onRestore, onRestored = reportRestoredTabs }: { onRestore: () => unknown; onRestored?: () => unknown }): null {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    void Promise.resolve(onRestore()).then((landed) => {
      if (landed === true) return onRestored()
    }).catch(() => { /* nothing said */ })
  }, [onRestore, onRestored])
  return null
}

function reportRestoredTabs(): Promise<void> {
  return reportUpdateHandover(useSessionStore.getState().sessions, hasSpawned)
}
