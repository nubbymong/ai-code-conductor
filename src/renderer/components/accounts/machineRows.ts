// The Accounts bar's Machines row (2.1.3-beta.32,
// plan D37 and D54; the approved "Accounts page" mockup v1): one count
// that opens a list of the machines the account is signed in on or used on,
// each named by the machine's own name (with Open, where the app can show a
// machine), and beside it the menu that signs the account in on another
// machine.
//
// D54's table (shared/account-state-words.ts) decides each machine's place:
// signed in there (its own folder, or the machine's own sign-in) is a row,
// and the count; a session on it with the account not signed in there is a
// row, never the count; a sign-in tab open now is a "Signing in" row; a
// folder the app on another computer uses is a row with D54's word and its
// reason as the hover, never an action; any other state offers the table's
// action for the Accounts place: Sign in for not signed in and for another
// account, Adopt for an earlier install, nothing for a machine not read.
//
// Pure: the store's machines and reads in, the rows and the offers out.
import { accountMachineState, accountStateIn, ACCOUNT_STATE_WORDS, type AccountMachineState } from '../../../shared/account-state-words'
import type { AccountRunningSession } from '../../../shared/account-views'
import type { HostMachineAccounts } from '../../../shared/host-accounts'
import type { ProviderId } from '../../../shared/providers'
import type { RemoteMachineView } from '../../../shared/remote-machines'
import type { SetupTokenStanding } from '../../../shared/setup-token'
import { hostEarlierInstall, hostElsewhere, machineLabel } from '../../utils/hostAccounts'
import { adoptOn, IN_THE_MACS_KEYCHAIN, sessionsWord, signInOn, SIGNING_IN, THIS_COMPUTER, USES_THE_TOKEN } from './words'

/** What the page knows of the machines it has added (hostAccountsStore). */
export interface AccountMachinesData {
  /** Every machine added, in the Machines page's order. */
  machines: readonly RemoteMachineView[]
  /** Each provider's last read of each machine: provider, then machine id. */
  reads: Readonly<Record<string, Readonly<Record<string, HostMachineAccounts>>>>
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
  /** The account is signed in there: the rows the count counts. */
  signedIn: boolean
  /** D54's reason line, the end's hover (a folder used elsewhere). */
  reason?: string
  kind: 'here' | 'signed-in' | 'in-use' | 'signing-in' | 'elsewhere' | 'other'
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
  /** The machines it is signed in on (the count): the rows marked signed in. */
  count: number
  offers: MachineOffer[]
}

/** The account's state on one machine, by D54's table. */
export function stateOn(read: HostMachineAccounts | undefined, accountId: string): AccountMachineState {
  const a = read?.accounts.find((x) => x.profileId === accountId)
  return accountMachineState(a?.state, { elsewhere: hostElsewhere(read, accountId), earlierInstall: hostEarlierInstall(read, accountId) })
}

/**
 * The account's machines. `here`: whether it is signed in on This computer
 * (as itself: never a sign-in that has run out, nor one on another account
 * or shared with another profile; ledger.ts signedInHere), and its
 * sign-in's words there ("Until 22 Dec"); `sessions`: the sessions running
 * on it (AccountRunningSession.machineId is the machine's id).
 */
export function accountMachines(input: {
  providerId: ProviderId
  accountId: string
  sessions: readonly AccountRunningSession[]
  here: { signedIn: boolean; words: string }
  data: AccountMachinesData | undefined
  /** 2.1.3-beta.44: the account's setup token. Given (a token there is), every machine is a row; its ticked machines say they
   *  use it only where a start would take it now. */
  token?: { machines: readonly string[]; stands: SetupTokenStanding }
}): AccountMachines {
  const { providerId, accountId, sessions, here, data, token } = input
  const rows: MachineRow[] = []
  const offers: MachineOffer[] = []
  const hereSessions = sessions.filter((s) => !s.machineId && !s.overSsh).length
  if (here.signedIn || hereSessions > 0) {
    rows.push({ did: null, name: THIS_COMPUTER, end: hereSessions > 0 ? sessionsWord(hereSessions) : here.words, signedIn: here.signedIn, kind: 'here' })
  }
  const later: MachineRow[] = []
  // 2.1.3-beta.44: a Mac whose sign-in is in its keychain: said as it is, never counted.
  const inKeychain = (did: string): boolean => data?.reads[providerId]?.[did]?.accounts.find((a) => a.profileId === accountId)?.keychain === true
  for (const m of data?.machines ?? []) {
    const name = machineLabel(m)
    const state = stateOn(data?.reads[providerId]?.[m.did], accountId)
    const used = sessions.filter((s) => s.machineId === m.did).length
    const signedIn = state === 'signed-in-here' || state === 'machine-own'
    if (signedIn || used > 0) {
      rows.push({ did: m.did, name, end: used > 0 ? sessionsWord(used) : ACCOUNT_STATE_WORDS[state].word ?? ACCOUNT_STATE_WORDS['signed-in-here'].label, signedIn, kind: signedIn ? 'signed-in' : 'in-use' })
      continue
    }
    if (data?.signingIn.some((t) => t.did === m.did && t.providerId === providerId && t.accountId === accountId)) {
      later.push({ did: m.did, name, end: SIGNING_IN, signedIn: false, kind: 'signing-in' })
      continue
    }
    if (state === 'used-elsewhere') {
      const w = ACCOUNT_STATE_WORDS[state]
      later.push({ did: m.did, name, end: w.word ?? w.label, signedIn: false, kind: 'elsewhere', ...(w.reason ? { reason: w.reason } : {}) })
      continue
    }
    if (inKeychain(m.did)) later.push({ did: m.did, name, end: IN_THE_MACS_KEYCHAIN, signedIn: false, kind: 'other' })
    const { word, action } = accountStateIn(state, 'accounts')
    if (action === 'sign-in' || action === 'adopt') {
      offers.push({ did: m.did, name, state, action, label: action === 'adopt' ? adoptOn(name) : signInOn(name), word })
    }
  }
  let all = [...rows, ...later]
  if (token) {
    const ticked = new Set(token.stands === 'ok' ? token.machines : [])
    const found = new Map(all.map((r) => [r.did, r]))
    all = [...all.filter((r) => r.did === null), ...(data?.machines ?? []).map((m): MachineRow => {
      const row = found.get(m.did) ?? { did: m.did, name: machineLabel(m), end: inKeychain(m.did) ? IN_THE_MACS_KEYCHAIN : ACCOUNT_STATE_WORDS[stateOn(data?.reads[providerId]?.[m.did], accountId)].label, signedIn: false, kind: 'other' }
      return ticked.has(m.did) ? { ...row, end: USES_THE_TOKEN, signedIn: true } : row
    })]
  }
  return { rows: all, count: all.filter((r) => r.signedIn).length, offers }
}
