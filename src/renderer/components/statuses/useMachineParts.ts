import { useMemo } from 'react'
import { useSessionStore } from '../../stores/sessionStore'
import { useConfigStore } from '../../stores/configStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useHeldLinkStore } from '../../utils/heldLink'
import { sidebarSessionOrder } from '../../lib/sessionOrder'
import { machinePartsOf, useLinkRetryStore, type MachinePart } from '../../lib/linkRetry'
import { useLatestHelperCards } from '../services/latestHelperCards'

/**
 * 2.1.3-beta.40 (lane STAT40): the machine parts of the title bar, those machines whose link is news while a session of the
 * user's is open on them (lib/linkRetry.ts machinePartsOf: what is news, and for which machines). One place reads them: the
 * part draws them (MachineOutPart) and the bar's feed hands their summary to the fold (a part that is news is out on the bar).
 */
export function useMachineParts(): MachinePart[] {
  const incidents = useLinkRetryStore((s) => s.incidents)
  const pressed = useLinkRetryStore((s) => s.pressed)
  const sessions = useSessionStore((s) => s.sessions)
  const configs = useConfigStore((s) => s.configs)
  const groups = useConfigStore((s) => s.groups)
  const sections = useConfigStore((s) => s.sections)
  const machines = useHostAccountsStore((s) => s.machines)
  const heldLinks = useHeldLinkStore((s) => s.tabs)
  const cards = useLatestHelperCards((s) => s.cards)
  return useMemo(
    () => machinePartsOf({
      incidents,
      pressed,
      // The tabs in the order of the tab bar, so the first of a machine's is the first on the bar.
      sessions: sidebarSessionOrder(sessions, { configs, groups, sections }),
      machines,
      heldLinks,
      cards,
      platform: window.electronPlatform,
    }),
    [incidents, pressed, sessions, configs, groups, sections, machines, heldLinks, cards],
  )
}
