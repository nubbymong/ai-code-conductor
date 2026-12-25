// src/renderer/utils/machineStart.ts
//
// 2.1.3-beta.44: the accounts a new tab on a machine asks between, as a start here asks between this computer's: those signed
// in there, as the machine's last read found, and those ticked there for a setup token.
import type { Session } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { hostAccountsOf, useHostAccountsStore } from '../stores/hostAccountsStore'
import { setupTokenBridge } from '../components/accounts/accountsApi'
import { isAccountActive } from '../../shared/account-types'
import { hostLaunchable, sessionMachine } from './hostAccounts'
import { signsInByRegistry } from './hostProviderAccounts'

/** The accounts `session`, a tab on a machine, may start on. None for a tab on no machine the app keeps, or of a program whose
 *  accounts sign in by registry (it asks none here either). */
export async function machineStartAccounts(session: Pick<Session, 'sshConfig' | 'remoteDid' | 'provider'>): Promise<string[]> {
  if (!session.sshConfig || signsInByRegistry(session.provider)) return []
  const host = useHostAccountsStore.getState()
  const machine = sessionMachine(session, host.machines)
  if (!machine) return []
  const there = hostAccountsOf(host, session.provider, machine.did)?.accounts ?? []
  let ticked: string[] = []
  try {
    const tokens = (await setupTokenBridge()?.state())?.accounts ?? {}
    ticked = Object.entries(tokens).filter(([, t]) => t.machines.includes(machine.did) && t.until > Date.now()).map(([id]) => id)
  } catch { ticked = [] }
  return useAccountProfilesStore.getState().profiles.filter((p) => {
    if (!isAccountActive(p)) return false
    const state = there.find((a) => a.profileId === p.id)?.state
    // A folder there signed in as somebody else is never used, ticked or not.
    return hostLaunchable(state) || (ticked.includes(p.id) && state !== 'someone-else')
  }).map((p) => p.id)
}
