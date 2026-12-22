/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): the account a tab on a machine runs on after a sign-in inside its session.
 *
 * A tab's account is read on its machine at each start (host-reads.ts), and the one its session was LAUNCHED on is kept
 * (tab-launch-account.ts), so that a later attach files its figures under the account the session runs on. A /login typed in the
 * session changes the account it runs on, and until now nothing said so until the tab started again: the label, the figures' account
 * and the kept launch all named the account before the sign-in.
 *
 * watchingSignIn wraps a tab's signals. When one of the tab's own hook events is the sign-in notice its provider package names
 * (ProviderRemoteLaunch.signInDone: Claude Code's authentication-complete notification), it:
 *  1. holds the tab's figures to agreement with its account's held reading from that moment (setFilesOnAgreement), so that a figure
 *     of the new account is not filed under the old one while the machine is read;
 *  2. reads the accounts of the tab's machine ONCE (the read a sign-in tab's end makes, host-accounts.ts readMachineAccounts: no new
 *     script, no new capability of the helper), at most once a minute for a machine whatever tab the notice is of;
 *  3. takes the account that read found for the tab (its own folder's when that holds a sign-in; else the machine's own sign-in, which is
 *     where a tab with no account, and a tab whose account reads machine-own there, runs: see accountOf) and hands it
 *     to the tab (RemoteSignalDeps.moved: its label, its figures' account, and the launch's record, session-signals/helper-status.ts
 *     moveHelperAccount), which also makes a later attach file under it and not under the account before.
 * A read that fails, or names nobody, changes neither the tab nor its record, and the tab stays on agreement. A read that finds
 * the account the tab is on puts the filing back as it was. Only the tab's own notice moves it: another tab on the machine, and the
 * folder's sign-in done elsewhere, never do.
 *
 * A tab in a container (PARI42 PR 8): its account is the container's, which the read of the machine's accounts does not see, so
 * after its notice the app asks the container's holder `limits.read` once (machine-limits.ts limitsAskNow), at most once a minute
 * for a tab, and takes the address the answer's account names. A container tab whose provider keeps no copy of the limits, or whose
 * holder does not offer the read, is not watched or names nobody.
 *
 * The notice is untrusted input from the machine: it can only ask for that one bounded read, and what the read finds is passed
 * through the same gates every account label is (host-accounts.ts identityOf, then sanitiseRemoteAccountEmail).
 */
import type { HostMachineAccounts } from '../../shared/host-accounts'
import type { ProviderRemoteLaunch, RemoteAccountUsage, RemoteAccounts } from '../providers/types'
import type { RemoteMachineRecord } from './machines'
import type { RemoteSignalDeps } from './signals'
import { filesOnAgreement, setFilesOnAgreement } from './tab-launch-account'

/** At most one read of a machine this often, whatever tab the notice is of. */
export const SIGN_IN_READ_EVERY_MS = 60_000

/** When each machine's accounts were last read for a notice (its did; at most the number of machines added). */
const lastReadAt = new Map<string, number>()

/** For tests: every machine's last read forgotten. */
export function _resetSignInReadsForTest(): void {
  lastReadAt.clear()
}

/** What the wrapper needs to know of the tab it watches. */
export interface SignInTab {
  /** The machine it runs on. */
  machine: RemoteMachineRecord
  /** Its provider's accounts as they sign in on a host; none for a tab in a container, which reads its own door (`readAccount`). */
  accounts?: RemoteAccounts
  /** The account folder it runs in (its profile id), or none on the machine's own sign-in. */
  profileId: string | undefined
  /** A tab in a container: the address its container's sign-in names now, read through its holder; null when nothing names one. */
  readAccount?(): Promise<string | null>
  /** The provider package's usage source for the account the tab moves to (RemoteSignals.account hands it with each start's read). */
  usage(): RemoteAccountUsage | undefined
}

export interface SignInDeps {
  /** The one read of a machine's accounts (host-accounts.ts readMachineAccounts). */
  read(machine: RemoteMachineRecord, accounts: RemoteAccounts): Promise<HostMachineAccounts>
  now?(): number
  log(message: string): void
}

/** The account a read of the machine found for the tab: its own folder's when it is signed in there (as the account this computer
 *  holds for the folder, or as another); else, for a tab the machine's own sign-in carries, that sign-in. A tab runs on the machine's
 *  own sign-in when its account reads machine-own there, and that is the usual way a config's account runs on a machine: its own folder
 *  holds no sign-in, a /login in the session changes the machine's own, and the account then reads not signed in (or still
 *  machine-own, for a sign-in as the same address). So an account whose folder holds none is judged by the machine's own sign-in,
 *  unless its provider's accounts never take it (RemoteAccounts.folderMatch 'folder': the same person's other workspace has the same
 *  address). None for a read that did not answer, an account the read does not list, a sign-in that holds no credentials, and one that
 *  names nobody. */
function accountOf(found: HostMachineAccounts, tab: { accounts: RemoteAccounts; profileId: string | undefined }): string | null {
  if (!found.ok) return null
  const own = (): string | null => (found.own?.credentials === true ? found.own.identity : null)
  if (tab.profileId === undefined) return own()
  const a = found.accounts.find((x) => x.profileId === tab.profileId)
  if (!a) return null
  if (a.state === 'signed-in-here' || a.state === 'someone-else') return a.facts?.identity ?? null
  return tab.accounts.folderMatch === 'folder' ? null : own()
}

/** One notice of one tab: hold its figures to agreement, read its machine once, and hand the tab the account found. */
async function onNotice(appPtyId: string, signals: RemoteSignalDeps, tab: SignInTab, deps: SignInDeps, over: () => boolean): Promise<void> {
  const before = filesOnAgreement(appPtyId)
  setFilesOnAgreement(appPtyId, true)
  const did = tab.machine.did
  const at = deps.now?.() ?? Date.now()
  // A container tab's read is its own container's, so its minute is the tab's.
  const minute = tab.readAccount ? `tab:${appPtyId}` : did
  const last = lastReadAt.get(minute)
  if (last !== undefined && at - last < SIGN_IN_READ_EVERY_MS) {
    deps.log(`[remote-helper] ${appPtyId}: a sign-in in the session, and its machine was read less than a minute ago: not read again, the tab files on agreement`)
    return
  }
  lastReadAt.set(minute, at)
  let account: string | null
  try {
    if (tab.readAccount) account = await tab.readAccount()
    else {
      const accounts = tab.accounts
      if (!accounts) return
      account = accountOf(await deps.read(tab.machine, accounts), { accounts, profileId: tab.profileId })
    }
  } catch (err) {
    deps.log(`[remote-helper] ${appPtyId}: the accounts on its machine did not read after a sign-in in the session (${(err as Error).message})`)
    return
  }
  if (over()) return
  if (!account) {
    deps.log(`[remote-helper] ${appPtyId}: after a sign-in in the session, the machine's read names no account for the tab: it stays as it was, on agreement`)
    return
  }
  const how = signals.moved?.(appPtyId, { account }, tab.usage(), did)
  if (how === 'same') setFilesOnAgreement(appPtyId, before)
}

/** What the start hands the watch of the tab it starts: the tab, or none for one that makes no read here. `apart`: the tab runs in a
 *  container (its account is the container's, which a read of the machine's accounts does not see): it is watched when it has its
 *  own door (`readAccount`, PARI42 PR 8's `limits.read`). `accounts`: its provider's accounts as they sign in on a host, none for a
 *  provider that has none there. `usage` is asked at each move and gives the provider package's source for the launch the start made, as that start's
 *  own account read was (RemoteSignals.account). */
export function signInTabOf(o: { apart: boolean; machine: RemoteMachineRecord; accounts: RemoteAccounts | undefined; profileId: string | undefined; usage(): RemoteAccountUsage | undefined; readAccount?(): Promise<string | null> }): SignInTab | undefined {
  if (o.apart) return o.readAccount ? { machine: o.machine, profileId: undefined, usage: o.usage, readAccount: o.readAccount } : undefined
  if (!o.accounts) return undefined
  return { machine: o.machine, accounts: o.accounts, profileId: o.profileId, usage: o.usage }
}

/**
 * The tab's signals, watched for its provider's sign-in notice. `tab` is none for a tab that makes no read here (a tab in a
 * container, or a provider with no accounts on hosts): the signals come back as they are, and so for a provider that names no
 * notice. The watch is of one run of the tab: once that run's signals hear `ended` (its session ended) or `letGo` (the tab closed,
 * restarted or quit and let go of a session that runs on), a notice that comes or a read that answers after it changes nothing,
 * since the tab's next run (the same tab id) has its own watch and its own account.
 */
export function watchingSignIn(signals: RemoteSignalDeps, via: Pick<ProviderRemoteLaunch, 'signInDone'>, tab: SignInTab | undefined, deps: SignInDeps): RemoteSignalDeps {
  const done = via.signInDone
  if (!tab || typeof done !== 'function') return signals
  let over = false
  const isOver = (): boolean => over
  return {
    ...signals,
    ...(signals.letGo ? { letGo: (appPtyId: string) => { over = true; signals.letGo?.(appPtyId) } } : {}),
    ended: (appPtyId, runsOn) => { over = true; signals.ended(appPtyId, runsOn) },
    event: (appPtyId, e) => {
      signals.event(appPtyId, e)
      let notice = false
      try { notice = done.call(via, e) === true } catch { notice = false }
      if (!notice || over) return
      void onNotice(appPtyId, signals, tab, deps, isOver).catch((err) => {
        deps.log(`[remote-helper] ${appPtyId}: a sign-in in the session did not reach the tab (${(err as Error).message})`)
      })
    },
  }
}
