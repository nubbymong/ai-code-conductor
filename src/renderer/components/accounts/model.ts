// The Accounts page's input (nubbymong/aicc_planning#499). One calm screen:
// one line per account in the Account usage page's bands, and under an open
// line what manages it. No machine is named anywhere: any machine can use any
// account, and signing in on a machine happens there, when a tab first opens
// on it.
//
// Everything the page shows comes in as props, in the shapes the app already
// shares between main and the renderer (AccountProfile, ProfileAuthInfo,
// AccountUsage, AccountsSnapshot, ProviderAccountUsageView, the web session
// views). No token, key, path or credential is in any of them.
//
// The accounts come from two sources, named as LedgerItem.source names them:
// `profiles`, the app's own account profiles (Claude Code's, each with its
// own sign-in on this computer and its claude.ai web session), and
// `registry`, the accounts the provider registry manages itself (Codex's).
// The setup token (#500) and Lend (#443) add their facts here later.
import type { AccountProfile } from '../../../shared/account-types'
import type { ProfileAuthInfo } from '../../../shared/account-auth'
import type { AccountWebSession, AuthBrowser, CliAuthMethod, CodexWebSessionView } from '../../../shared/account-web-session'
import type { AccountsSnapshot, ProviderAccountUsageView, ProviderId } from '../../../shared/providers'
import type { AccountUsage, UsageSignInProblem } from '../../../shared/usage-types'
import type { UsageProviderFilter, UsageSortKey } from '../../utils/accountUsageGrid'
import type { IdentityColorKey } from '../../../shared/identity-colors'

/** An account on the page: a profile or a registry account. */
export interface AccountKey {
  providerId: ProviderId
  /** The profile id, or the registry account id. */
  id: string
  /** Where it lives (LedgerItem.source). */
  source: 'profile' | 'registry'
}

/** The app's own account profiles (Claude Code's). */
export interface ProfilesData {
  /** Their provider is on (the page reads nothing of them while it is off). */
  on: boolean
  /** The account list; null until it has loaded the first time. */
  list: AccountProfile[] | null
  /** The account list failed to load: the reason, said as it is. */
  loadError?: string | null
  auth: Readonly<Record<string, ProfileAuthInfo>>
  /** Each account's last reading (accountUsage.lastKnown, then the stream). */
  usage: Readonly<Record<string, AccountUsage>>
  /** When each account last had a reading with figures. */
  lastOkAt: Readonly<Record<string, number>>
  /** Each account's claude.ai web session; null for none. */
  web: Readonly<Record<string, AccountWebSession | null>>
  /** Accounts whose web session could not be read. */
  webUnread?: readonly string[]
  /** Each account's saved sign-in flow; absent until read. */
  cliAuthMethod: Readonly<Record<string, CliAuthMethod>>
  /** Each account's saved SSO browser; absent until read. */
  authBrowser?: Readonly<Record<string, AuthBrowser>>
  /** The colours chosen by email for a profile the registry does not hold
   *  yet (settings.accountColourOverrides, the legacy path). */
  colourOverrides?: Readonly<Record<string, IdentityColorKey>>
}

/** The accounts the provider registry manages itself (Codex's). */
export interface RegistryData {
  /** Their provider is on and answered. */
  on: boolean
  usage: Readonly<Record<string, ProviderAccountUsageView>>
  web: Readonly<Record<string, CodexWebSessionView>>
}

/** Everything the page shows. */
export interface AccountsPageData {
  /** The clock the lines read against, ms since the epoch: the page reads
   *  Date.now() at each render, as the Account usage page did. */
  now: number
  /** This computer's platform (the app's window.electronPlatform). */
  platform: 'win32' | 'darwin' | 'linux'
  profiles: ProfilesData
  registry: RegistryData
  /** The provider registry: both providers' accounts, identities, groups;
   *  null before its first snapshot. */
  accounts: AccountsSnapshot | null
  /** The tabs running on each account now, by title, keyed `<provider>:<id>`. */
  running: Readonly<Record<string, readonly string[]>>
  /** A reading is on its way: a line with none yet shows the meters'
   *  placeholder rather than "couldn't load". */
  reading?: boolean
  /** The lines may take their places: every reading has arrived, or none has
   *  for SETTLE_CAP_MS (the Account usage page's rule). Absent: worked out
   *  from `reading` and the profiles' list. */
  settled?: boolean
  /** The saved sort and provider filter (settings.accountUsageSort and
   *  settings.accountUsageProvider), read as the Account usage page read them. */
  sort: unknown
  provider: unknown
}

/** What a change answers: done (with a quiet note to show, when it has
 *  one), or refused, in main's words or with the tabs that hold the account. */
export type ActionResult = { ok: true; note?: string } | { ok: false; message: string; sessions?: readonly string[] }

/** What the page asks for. The live page calls the app's bridge and stores
 *  (useAccountsPageActions); a test or the mockup's harness answers itself.
 *  Each is the user's own choice. */
export interface AccountsPageActions {
  setSort(sort: UsageSortKey): void
  setProvider(filter: UsageProviderFilter): void
  /** A profile: a new profile and its sign-in tab (useAddAccount). A registry
   *  provider: AddProviderAccountDialog. */
  addAccount(providerId: ProviderId): void
  /** A profile: a sign-in tab for the account (useReauthAccount), naming the
   *  problem when there is one. A registry account: SignInAgainDialog. */
  signInAgain(key: AccountKey, problem?: UsageSignInProblem | null): void
  setActive(key: AccountKey, active: boolean): Promise<ActionResult>
  /** The identity editor's legacy path, for a profile the registry does not
   *  hold yet (the registry path edits through its own bridge). */
  rename(key: AccountKey, name: string): Promise<string | null>
  recolour(key: AccountKey, colourKey: IdentityColorKey): Promise<string | null>
  makeReviewer(key: AccountKey): Promise<ActionResult>
  /** A registry account: the account new tabs start on. */
  makeDefault(key: AccountKey): Promise<ActionResult>
  /** A registry account: ask the provider whether it is still signed in. */
  checkSignIn(key: AccountKey): Promise<ActionResult>
  /** A registry account: sign it out of its provider. */
  signOut(key: AccountKey): Promise<ActionResult>
  /** A profile: remove it from the app (its own sign-in is not touched). A
   *  registry account: archive it. */
  remove(key: AccountKey): Promise<ActionResult>
  /** A profile: which sign-in flow the CLI runs for the account. */
  setAuthMethod(profileId: string, method: CliAuthMethod): Promise<ActionResult>
  /** The claude.ai (or chatgpt.com) web session the account opens artifacts with. */
  webSignIn(key: AccountKey): Promise<ActionResult>
  webSignOut(key: AccountKey): Promise<ActionResult>
  openArtifacts(key: AccountKey): Promise<ActionResult>
  openTokenomics(): void
  /** Settings, Accounts (archived accounts and unfinished setups). */
  openAccountsSettings(): void
  /** The account list failed to load: read it again. */
  reload(): void
}
