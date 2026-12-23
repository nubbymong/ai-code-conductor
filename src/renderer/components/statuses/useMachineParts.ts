import { useMemo } from 'react'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import { useSessionStore } from '../../stores/sessionStore'
import { useConfigStore } from '../../stores/configStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useHeldLinkStore } from '../../utils/heldLink'
import { sidebarSessionOrder } from '../../lib/sessionOrder'
import { machinePartsOf, useLinkRetryStore, type MachinePart } from '../../lib/linkRetry'
import { MACHINE_PART_SESSION_FIELDS, sessionsEqualOn } from '../../lib/sessionsOn'
import { useLatestHelperCards } from '../services/latestHelperCards'
import { useReachStore } from '../../stores/reachStore'
import { useDetachedRemotesStore } from '../../stores/detachedRemotesStore'
import { leftRunningOf } from '../../utils/cardState'

// The sessions are read through the fields the parts show (lib/sessionsOn.ts), not whole: a status line replaces the list on
// every tick, and a line that changes none of them must not run the parts again, here or in either of the two readers.
const SAME_PART_SESSIONS = sessionsEqualOn(MACHINE_PART_SESSION_FIELDS)

/**
 * 2.1.3-beta.40 (lane STAT40): the machine parts of the title bar, those machines whose link is news while a session of the
 * user's is open on them (lib/linkRetry.ts machinePartsOf: what is news, and for which machines). One place reads them: the
 * part draws them (MachineOutPart) and the bar's feed hands their summary to the fold (a part that is news is out on the bar).
 * It reads the sessions through the fields the parts show (SAME_PART_SESSIONS, above), not whole.
 *
 * 2.1.3-beta.42 (REACH41 PR 7): a machine that only left-running cards wait on is news the same way (lib/linkRetry.ts machinePartsOf), so
 * the cards the sidebar lists (the saved ones that are not open as tabs) are read here too, with the machines the view lists as out.
 */
export function useMachineParts(): MachinePart[] {
  const incidents = useLinkRetryStore((s) => s.incidents)
  const pressed = useLinkRetryStore((s) => s.pressed)
  const waited = useLinkRetryStore((s) => s.waited)
  const sessions = useStoreWithEqualityFn(useSessionStore, (s) => s.sessions, SAME_PART_SESSIONS)
  const configs = useConfigStore((s) => s.configs)
  const groups = useConfigStore((s) => s.groups)
  const sections = useConfigStore((s) => s.sections)
  const machines = useHostAccountsStore((s) => s.machines)
  const heldLinks = useHeldLinkStore((s) => s.tabs)
  const cards = useLatestHelperCards((s) => s.cards)
  const reach = useReachStore((s) => s.view)
  const outMachines = useLinkRetryStore((s) => s.outMachines)
  const entries = useDetachedRemotesStore((s) => s.entries)
  const leftRunning = useMemo(() => leftRunningOf(entries, new Set(sessions.map((x) => x.id))), [entries, sessions])
  return useMemo(
    () => machinePartsOf({
      incidents,
      pressed,
      waited,
      // The tabs in the order of the tab bar, so the first of a machine's is the first on the bar.
      sessions: sidebarSessionOrder(sessions, { configs, groups, sections }),
      machines,
      heldLinks,
      cards,
      reach,
      outMachines,
      leftRunning,
      platform: window.electronPlatform,
    }),
    [incidents, pressed, waited, sessions, configs, groups, sections, machines, heldLinks, cards, reach, outMachines, leftRunning],
  )
}
