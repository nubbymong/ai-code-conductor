// src/renderer/utils/machineStart.ts
//
// 2.1.3-beta.44: the accounts a new tab on a machine asks between, as a start here asks between this computer's: those signed
// in there, as the machine's last read found, and those ticked there whose setup token a start would take. With exactly one,
// no question is asked, and a tab that names no account starts on it where that account is what would sign it in.
import type { Session } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { hostAccountsOf, useHostAccountsStore } from '../stores/hostAccountsStore'
import { setupTokenBridge } from '../components/accounts/accountsApi'
import { isAccountActive, type AccountProfile } from '../../shared/account-types'
import type { HostMachineAccounts } from '../../shared/host-accounts'
import type { RemoteMachineView } from '../../shared/remote-machines'
import { setupTokenReaches, type SetupTokensState } from '../../shared/setup-token'
import { hostElsewhere, hostLaunchable, sessionMachine } from './hostAccounts'
import { signsInByRegistry } from './hostProviderAccounts'

type SshOfTab = Parameters<typeof setupTokenReaches>[0]

/** Whether a start of a tab on machine `did` would sign `profileId` in with its setup token, as the app last read both. */
export function tokenSignsInThere(tokens: Pick<SetupTokensState, 'accounts'> | null | undefined, profileId: string, did: string, ssh: SshOfTab, read: HostMachineAccounts | undefined): boolean {
  const t = tokens?.accounts[profileId]
  if (!t || t.stands !== 'ok' || !t.machines.includes(did) || !setupTokenReaches(ssh)) return false
  // A folder there signed in as somebody else, or kept by the app on another computer, is never used.
  return read?.accounts.find((a) => a.profileId === profileId)?.state !== 'someone-else' && !hostElsewhere(read, profileId)
}

export interface MachineStart {
  /** The accounts the tab may start on; with two or more the start asks between them. */
  accounts: string[]
  /** With exactly one: the account a tab naming none starts on; absent: the machine's own sign-in. */
  by?: string
}

/** The rule, over what was read. */
export function machineStartRule(i: {
  profiles: ReadonlyArray<Pick<AccountProfile, 'id' | 'active'>>
  machine: Pick<RemoteMachineView, 'did' | 'kind'>
  read: HostMachineAccounts | undefined
  tokens: Pick<SetupTokensState, 'accounts'> | null
  ssh: SshOfTab
}): MachineStart {
  const stateOf = (id: string) => i.read?.accounts.find((a) => a.profileId === id)?.state
  const takes = (id: string): boolean => tokenSignsInThere(i.tokens, id, i.machine.did, i.ssh, i.read)
  const accounts = i.profiles.filter((p) => isAccountActive(p as AccountProfile) && (hostLaunchable(stateOf(p.id)) || takes(p.id))).map((p) => p.id)
  if (accounts.length !== 1) return { accounts }
  const [id] = accounts
  // The machine's own sign-in holds no credentials. A Mac keeps one in its keychain, so a file there that names one counts.
  const own = i.read?.own
  const noneOfItsOwn = i.read?.ok === true && !own?.credentials && !(i.machine.kind === 'macos' && own?.identity)
  return takes(id) || (stateOf(id) === 'signed-in-here' && noneOfItsOwn) ? { accounts, by: id } : { accounts }
}

/** The setup tokens as last read, for the places that decide without waiting (the switch's route). */
let lastTokens: SetupTokensState | null = null
export async function readSetupTokens(): Promise<SetupTokensState | null> {
  try { lastTokens = (await setupTokenBridge()?.state()) ?? null } catch { lastTokens = null }
  return lastTokens
}
export function lastSetupTokens(): SetupTokensState | null { return lastTokens }

/** The accounts `session`, a tab on a machine, may start on. None for a tab on no machine the app keeps, or of a program whose
 *  accounts sign in by registry (it asks none here either). */
export async function machineStart(session: Pick<Session, 'sshConfig' | 'remoteDid' | 'provider'>): Promise<MachineStart> {
  if (!session.sshConfig || signsInByRegistry(session.provider)) return { accounts: [] }
  const host = useHostAccountsStore.getState()
  const machine = sessionMachine(session, host.machines)
  if (!machine) return { accounts: [] }
  const tokens = await readSetupTokens()
  return machineStartRule({
    profiles: useAccountProfilesStore.getState().profiles,
    machine,
    read: hostAccountsOf(useHostAccountsStore.getState(), session.provider, machine.did),
    tokens,
    ssh: session.sshConfig,
  })
}
