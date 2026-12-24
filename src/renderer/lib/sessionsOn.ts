import type { Session } from '../stores/sessionStore'
import { sameStatusValue } from '../stores/sessionStore'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 3): reading the session list through the fields a reader shows.
 *
 * A status line (the telemetry a working session ticks one to three times a second) replaces the session store's array. A
 * reader that takes the whole list is told on every line, and the title bar's fold was one: its machine parts (twice) and
 * its helper cards re-ran, and the bar rendered, for lines that changed nothing it shows. The shell avoids the same cost with
 * its structural fields (sessionStore.ts structuralSessionsEqual); the title bar reads fewer, so it names its own.
 *
 * `sessionsEqualOn(fields)` is the equality to hand `useStoreWithEqualityFn`: two lists are alike when they hold the same
 * sessions in the same order and none of the named fields differs on any of them, by value (a status line delivers its
 * objects freshly, so an sshConfig of the same value is the same). A reader then keeps the list it has until one of its
 * fields changes, and a line that changes none renders nothing.
 */
export function sessionsEqualOn(fields: readonly string[]): (a: readonly Session[], b: readonly Session[]) => boolean {
  return (a, b) => {
    if (a === b) return true
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      const sa = a[i] as unknown as Record<string, unknown>
      const sb = b[i] as unknown as Record<string, unknown>
      if (sa === sb) continue
      for (const f of fields) if (!sameStatusValue(sa[f], sb[f])) return false
    }
    return true
  }
}

/** What the title bar's machine parts read of a session (lib/linkRetry.ts machinePartsOf, sessionOrder.ts sidebarSessionOrder):
 *  who it is, its name, the machine it runs on, whether its terminal has ended, and the list it is in. A reader of the parts
 *  must name every field those two read: a field missing here is a change the bar does not draw. */
export const MACHINE_PART_SESSION_FIELDS = ['id', 'label', 'customName', 'remoteDid', 'sshConfig', 'ptyExited', 'neverStarted', 'configId', 'kind'] as const

/** What the helper cards read of a session (servicesModel.ts): endedTabsByMachine, the tabs of a machine whose process has
 *  ended; and machineAway by isTabOn, whether the app still has a tab there. */
export const ENDED_TAB_SESSION_FIELDS = ['id', 'sessionType', 'remoteDid', 'sshConfig', 'ptyExited', 'neverStarted'] as const
