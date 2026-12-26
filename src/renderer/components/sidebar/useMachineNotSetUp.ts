// Whether a tab's machine is not set up (2.1.3-beta.45): its saved config names a machine that is not on the Machines
// page. Nothing is claimed before the machines were read. The card, the tab and a closed group heading ask this one rule.
import { useCallback } from 'react'
import { useConfigStore } from '../../stores/configStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import type { Session } from '../../stores/sessionStore'
import { targetOf } from '../../setup/finish-rows'
import { sessionMachine } from '../../utils/hostAccounts'

export type NotSetUpRule = (session: Pick<Session, 'configId' | 'remoteDid' | 'sshConfig'>) => boolean

/** The rule over what is read now; it changes when the configs or the machines do. */
export function useNotSetUpRule(): NotSetUpRule {
  const configs = useConfigStore((s) => s.configs)
  const machines = useHostAccountsStore((s) => s.machines)
  const read = useHostAccountsStore((s) => s.loaded && s.available)
  return useCallback((session) => read && !!targetOf(configs.find((c) => c.id === session.configId)) && !sessionMachine(session, machines), [configs, machines, read])
}
