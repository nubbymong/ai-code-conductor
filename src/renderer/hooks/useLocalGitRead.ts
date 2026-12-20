import { useEffect, useState } from 'react'
import type { LocalGitState } from '../../shared/github-types'
import { useRunsOnAMachine } from './useRunsOnAMachine'

/**
 * The panel's one read of a session's local git (PARI42 pull request 1, #828 and #829).
 *
 * The header and the Local Git section both draw from it, so a session's git is asked of
 * main at ONE place: whatever is later read on the machine where the session runs goes
 * behind the same call. Main answers notRead, and reads nothing, for a session that runs
 * on another machine (its own records decide, never the window's word); the panel then
 * says Not read and asks no more.
 *
 * A tab whose own type says it runs on a machine is not asked about at all, and says Not
 * read from its first draw: main's records do not hold a tab that was just opened until
 * its session file is written (about a second later) and its terminal has started, and in
 * that gap main would read a folder of the same name on this computer. Main's guard stays
 * as it is; this only holds the question back (hooks/useRunsOnAMachine.ts).
 */
export interface LocalGitRead {
  /** The last state main gave, or null while none has come (or when it was not read). */
  state: LocalGitState | null
  /** Main did not read this session: it runs on another machine. */
  notRead: boolean
}

const LOADING: LocalGitRead = { state: null, notRead: false }
const NOT_READ: LocalGitRead = { state: null, notRead: true }
/** How often a session that is read here is asked again. */
const POLL_MS = 15_000

export function useLocalGitRead(sessionId: string, cwd: string | undefined): LocalGitRead {
  const [read, setRead] = useState<LocalGitRead>(LOADING)
  const onAMachine = useRunsOnAMachine(sessionId)

  useEffect(() => {
    if (onAMachine) return
    // Reset to the loading state on a change of session or folder so the panel doesn't
    // briefly draw the previous repo's branch/status while the first new poll is in flight.
    setRead(LOADING)
    if (!cwd) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    /** Asks main once; true when the session should be asked again. */
    const poll = async (): Promise<boolean> => {
      try {
        const r = await window.electronAPI.github.getLocalGit(cwd, sessionId)
        if (!alive) return false
        if (r.notRead) {
          setRead(NOT_READ)
          return false
        }
        if (r.ok) setRead({ state: r.state, notRead: false })
      } catch {
        // Keep the previous state; a transient IPC failure shouldn't flip the panel
        // to empty, and swallowing here prevents an unhandled rejection every poll.
      }
      return true
    }
    // The next ask is armed only when the last one said to go on, so a session that is
    // not read arms none, and two asks never overlap.
    const tick = async (): Promise<void> => {
      const again = await poll()
      if (alive && again) timer = setTimeout(() => void tick(), POLL_MS)
    }
    void tick()
    return () => {
      alive = false
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [cwd, sessionId, onAMachine])

  return onAMachine ? NOT_READ : read
}
