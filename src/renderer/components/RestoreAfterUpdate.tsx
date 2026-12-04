import { useEffect, useRef } from 'react'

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
 */
export default function RestoreAfterUpdate({ onRestore }: { onRestore: () => void }): null {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    onRestore()
  }, [onRestore])
  return null
}
