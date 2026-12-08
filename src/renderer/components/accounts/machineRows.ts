// The Accounts bar's Machines row (2.1.3-beta.32, nubbymong/aicc_planning
// #540, plan D37 and D54; the approved "Accounts page" mockup v1): one count
// that opens a list of the machines the account is signed in on or used on,
// each named by the machine's own name with Open, and beside it the menu
// that signs the account in on another machine.
//
// D54's table (shared/account-state-words.ts) decides each machine's place:
// signed in there (its own folder, or the machine's own sign-in) is a row;
// a sign-in tab open now is a "Signing in" row; any other state offers the
// table's action for the Accounts place: Sign in for not signed in and for
// another account, Adopt for an earlier install, nothing for a folder used
// by the app on another computer or a machine not read.
//
// Pure: the store's machines and reads in, the rows and the offers out.
import { accountMachineState, accountStateIn, ACCOUNT_STATE_WORDS, type AccountMachineState } from '../../../shared/account-state-words'
import type { AccountRunningSession } from '../../../shared/account-views'
import type { HostMachineAccounts } from '../../../shared/host-accounts'
import type { ProviderId } from '../../../shared/providers'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import { hostEarlierInstall, hostElsewhere, machineLabel } from '../../utils/hostAccounts'
import { adoptOn, sessionsWord, signInOn, SIGNING_IN, THIS_COMPUTER } from './words'

/** The event a machine row's Open sends, with `{ did }` (null: This
 *  computer), for the app to show that machine on the Machines page, as
 *  app:openAccounts shows the Accounts page. */
export const OPEN_MACHINES_EVENT = 'app:openMachines'

/** What the page knows of the machines it has added (hostAccountsStore). */
export interface AccountMachinesData {
  /** Every machine added, in the Machines page's order. */
  machines: readonly RemoteMachineView[]
  /** Each provider's last read of each machine: provider, then machine id. */
  reads: Readonly<Record<string, Readonly<Record<string, HostMachineAccounts>>>>
  /** Remote sessions are on: off, nothing is signed in from here. */
  switchOn: boolean
  /** The sign-in tabs open now (utils/hostSignIn.ts openHostSignInTab). */
  signingIn: readonly { did: string; providerId: ProviderId; accountId: string }[]
}

/** One row of the open list. */
export interface MachineRow {
  /** The machine's id; null for This computer. */
  did: string | null
  /** The machine's own name. */
  name: string
  /** Its end: the sessions on it, else its state's words. */
  end: string
  kind: 'here' | 'signed-in' | 'signing-in'
}

/** One item of the "Sign in on another machine" menu. */
export interface MachineOffer {
  did: string
  name: string
  state: AccountMachineState
  action: 'sign-in' | 'adopt'
  /** "Sign in on mac-studio", "Adopt on mac-studio". */
  label: string
  /** D54's word for the state there, when it has one ("Other account"). */
  word: string | null
}

export interface AccountMachines {
  rows: MachineRow[]
  /** The machines it is signed in on (the count): every row but Signing in. */
  count: number
  offers: MachineOffer[]
}

/** The account's state on one machine, by D54's table. */
export function stateOn(read: HostMachineAccounts | undefined, accountId: string): AccountMachineState {
  const a = read?.accounts.find((x) => x.profileId === accountId)
  return accountMachineState(a?.state, { elsewhere: hostElsewhere(read, accountId), earlierInstall: hostEarlierInstall(read, accountId) })
}

/**
 * The account's machines. `here`: whether it is signed in on This computer,
 * and its sign-in's words there ("Until 22 Dec"); `sessions`: the sessions
 * running on it (AccountRunningSession.machineId is the machine's id).
 */
export function accountMachines(input: {
  providerId: ProviderId
  accountId: string
  sessions: readonly AccountRunningSession[]
  here: { signedIn: boolean; words: string }
  data: AccountMachinesData | undefined
}): AccountMachines {
  const { providerId, accountId, sessions, here, data } = input
  const rows: MachineRow[] = []
  const offers: MachineOffer[] = []
  const hereSessions = sessions.filter((s) => !s.machineId && !s.overSsh).length
  if (here.signedIn || hereSessions > 0) {
    rows.push({ did: null, name: THIS_COMPUTER, end: hereSessions > 0 ? sessionsWord(hereSessions) : here.words, kind: 'here' })
  }
  const signing: MachineRow[] = []
  for (const m of data?.machines ?? []) {
    const name = machineLabel(m)
    const state = stateOn(data?.reads[providerId]?.[m.did], accountId)
    const used = sessions.filter((s) => s.machineId === m.did).length
    if (state === 'signed-in-here' || state === 'machine-own' || used > 0) {
      rows.push({ did: m.did, name, end: used > 0 ? sessionsWord(used) : ACCOUNT_STATE_WORDS[state].word ?? ACCOUNT_STATE_WORDS['signed-in-here'].label, kind: 'signed-in' })
      continue
    }
    if (data?.signingIn.some((t) => t.did === m.did && t.providerId === providerId && t.accountId === accountId)) {
      signing.push({ did: m.did, name, end: SIGNING_IN, kind: 'signing-in' })
      continue
    }
    const { word, action } = accountStateIn(state, 'accounts')
    if (action === 'sign-in' || action === 'adopt') {
      offers.push({ did: m.did, name, state, action, label: action === 'adopt' ? adoptOn(name) : signInOn(name), word })
    }
  }
  return { rows: [...rows, ...signing], count: rows.length, offers }
}
