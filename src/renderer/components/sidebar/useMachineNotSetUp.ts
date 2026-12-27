// Whether a tab's machine is not set up (2.1.3-beta.45): its saved config names a machine that is not on the Machines
// page. Nothing is claimed before the machines were read. The card, the tab, a closed group heading, the tab's own pane
// and its notices ask this one rule.
import { useCallback } from 'react'
import { useConfigStore, type TerminalConfig } from '../../stores/configStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useTabLinkStore } from '../../stores/tabLinkStore'
import type { Session } from '../../stores/sessionStore'
import { targetOf } from '../../setup/finish-rows'
import { sessionMachine } from '../../utils/hostAccounts'

type Tab = Pick<Session, 'configId' | 'remoteDid' | 'sshConfig'>
export type NotSetUpRule = (session: Tab) => boolean

const notSetUp = (session: Tab, configs: readonly TerminalConfig[], machines: Parameters<typeof sessionMachine>[1], read: boolean): boolean =>
  read && !!targetOf(configs.find((c) => c.id === session.configId)) && !sessionMachine(session, machines)

/** The rule over what is read now; it changes when the configs or the machines do. */
export function useNotSetUpRule(): NotSetUpRule {
  const configs = useConfigStore((s) => s.configs)
  const machines = useHostAccountsStore((s) => s.machines)
  const read = useHostAccountsStore((s) => s.loaded && s.available)
  return useCallback((session) => notSetUp(session, configs, machines, read), [configs, machines, read])
}

/** Whether the tab's own pane says what is missing, with the button that goes on (setup/TabMachineView.tsx): its last
 *  start came to nothing and its machine is not set up. No notice says it a second time. */
export function tabShowsSetUp(tab: Tab & Pick<Session, 'id'>): boolean {
  if (useTabLinkStore.getState().nothing[tab.id] === undefined) return false
  const hosts = useHostAccountsStore.getState()
  return notSetUp(tab, useConfigStore.getState().configs, hosts.machines, hosts.loaded && hosts.available)
}
