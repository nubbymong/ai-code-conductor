// The Accounts page's input. One calm screen:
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
import type { AuthBrowser, CliAuthMethod, CodexWebSessionView, WebSessionView, WebSignInMode } from '../../../shared/account-web-session'
import type { AccountsSnapshot, IdentityConflictView, KnownAuthState, ProviderAccountUsageView, ProviderId, SignInMethod } from '../../../shared/providers'
import type { AccountUsage, UsageSignInProblem } from '../../../shared/usage-types'
import type { AccountContext, AccountRunningSession, AccountView as SavedView } from '../../../shared/account-views'
import type { IdentityColorKey } from '../../../shared/identity-colors'
import type { AccountMachinesData } from './machineRows'

/** An account on the page: a profile or a registry account. */
export interface AccountKey {
  providerId: ProviderId
  /** The profile id, or the registry account id. */
  id: string
  /** Where it lives (LedgerItem.source). */
  source: 'profile' | 'registry'
}

/** The key AccountsPageData.refreshing holds an account by. */
export function refreshKeyOf(key: Pick<AccountKey, 'source' | 'id'>): string {
  return `${key.source}:${key.id}`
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
  /** Each account's claude.ai web session, as main answered it: null, or a
   *  view whose status is none, is no session. */
  web: Readonly<Record<string, WebSessionView | null>>
  /** Accounts whose web session could not be read. */
  webUnread?: readonly string[]
  /** Each account's saved sign-in flow; absent until read. */
  cliAuthMethod: Readonly<Record<string, CliAuthMethod>>
  /** Each account's saved SSO browser; absent until read. */
  authBrowser?: Readonly<Record<string, AuthBrowser>>
  /** Each account's saved web sign-in mode from before the choice was one
   *  for every account (#439): an 'internal-pane' one is honoured until
   *  Settings sets the global choice. Absent until read. */
  webSignInMode?: Readonly<Record<string, WebSignInMode>>
  /** Where Settings, Accounts opens a claude.ai sign-in for every account;
   *  null or absent while it has not been set (each account's own choice from
   *  before #439, webSignInMode, is honoured until then). */
  signInOpenTarget?: 'window' | 'pane' | null
  /** The claude.ai sign-in running now, with what it is doing (main runs
   *  one at a time): its words and Cancel show on that account's line, and
   *  every other line's claude.ai Sign in waits for it. */
  webSignIn?: WebSignInRun | null
  /** The colours chosen by email for a profile the registry does not hold
   *  yet (settings.accountColourOverrides, the legacy path). */
  colourOverrides?: Readonly<Record<string, IdentityColorKey>>
}

/** A claude.ai web sign-in in flight: whose, and the phase main reports
 *  ('launching', 'awaiting-user', 'harvesting'), with main's live notice
 *  (a browser check in progress, say). */
export interface WebSignInRun {
  profileId: string
  phase: string
  notice?: string
}

/** The accounts the provider registry manages itself (Codex's). */
export interface RegistryData {
  /** Their provider is on and answered. */
  on: boolean
  usage: Readonly<Record<string, ProviderAccountUsageView>>
  web: Readonly<Record<string, CodexWebSessionView>>
  /** The account whose chatgpt.com sign-in is running now, if any. */
  webSigningIn?: string | null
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
  /** 2.1.3-beta.31 (#534): the sessions running on each account, merged from
   *  every place the app knows of (useAccountSessions, shared/account-views.ts
   *  sessionsOnAccounts), keyed `<provider>:<id>`. Its count is the line's
   *  pill, and more than none is In use for the band, the tile, Availability
   *  and "Hide in use". Absent: this window's tabs alone (`running`). */
  sessions?: ReadonlyMap<string, readonly AccountRunningSession[]>
  /** The machines' names by id (each machine's own name, machineLabel), for
   *  the bar's Running list. */
  machineNames?: Readonly<Record<string, string>>
  /** 2.1.3-beta.32 (#540, D37, D54): the machines added, each provider's last
   *  read of them and the sign-in tabs open now, for the bar's Machines row.
   *  Absent: no machine is added, or Remote sessions are not in this build. */
  machines?: AccountMachinesData
  /** The saved views (settings.accountViews) and the context shown
   *  (settings.accountContext). Absent: none saved, Availability. */
  views?: readonly SavedView[]
  context?: AccountContext
  /** The accounts a Refresh is reading now, keyed `<source>:<id>`
   *  (refreshKeyOf). Absent: none. */
  refreshing?: ReadonlySet<string>
  /** @deprecated 2.1.3-beta.31 (#534): the Provider and Sort controls are
   *  gone and nothing reads these. One caller outside the Accounts page still
   *  passes them (MachineRows.tsx useRowAccounts: `sort: undefined, provider:
   *  undefined`); they go once it stops. */
  sort?: unknown
  provider?: unknown
}

/** A tab that holds an account, as a refusal names it (with Go to). */
export interface HoldingTab {
  id: string
  title: string
}

/** What a change answers: done (with a quiet note to show, when it has
 *  one), or refused, in main's words or with the tabs that hold the account
 *  (each with Go to) and how many more hold it that this window cannot name.
 *  `messageToo`: main's words say more than the tabs do, so they are said
 *  as well (a removal that cleared the account's claude.ai sign-in first).
 *  `checked`: Check sign-in's answer, so the line can drop its note once the
 *  account's record moves on from it. `title`: the note's whole sentence,
 *  as its hover, where the note is a state's few words (review F3). */
export type ActionResult =
  | { ok: true; note?: string; title?: string; checked?: KnownAuthState }
  | { ok: false; message: string; sessions?: readonly HoldingTab[]; more?: number; messageToo?: boolean }

/** What the page asks for. The live page calls the app's bridge and stores
 *  (useAccountsPageActions); a test or the mockup's harness answers itself.
 *  Each is the user's own choice. */
/** What the bar's add mode chose before the sign-in. */
export interface AddChoice {
  name: string
  /** `name` is the default the bar filled in (the provider's name and the
   *  next number), left as it was: main gives the account its own default
   *  and marks it as one, and no rename is written for it. */
  nameIsDefault?: boolean
  colourKey: IdentityColorKey
  throwaway: boolean
  /** With `throwaway`: its day, YYYY-MM-DD, when one was entered. */
  until?: string
  /** For a provider whose accounts the app signs in: the way chosen. */
  method?: SignInMethod
}

export interface AccountsPageActions {
  /** The context the page shows: saved at once (settings.accountContext). */
  setContext(context: AccountContext): void
  /** A view saved: added, or put in place of the one with its id. Null, or
   *  the reason it was not. */
  saveView(view: SavedView): Promise<string | null>
  /** A saved view deleted (the context goes back to Availability when it
   *  was shown). Null, or the reason it was not. */
  deleteView(id: string): Promise<string | null>
  /** An account marked a throwaway with its day (`until`, YYYY-MM-DD, or
   *  none entered), or the mark cleared. Null, or main's reason. */
  setThrowaway(key: AccountKey, throwaway: boolean, until?: string): Promise<string | null>
  /** The bar's add mode: a new account of `providerId` with its name, colour
   *  and throwaway mark, then its sign-in. Null, or why it was not added:
   *  the reason the system gave, which the panel draws as data after its
   *  own "Not added". `onAdded` runs once, where there is a card for the new
   *  account: for a Claude Code profile as it is made; for a provider whose
   *  accounts the app signs in, as its sign-in starts, and then `onStarted`
   *  gets that sign-in's run, for the bar to show. */
  addWith(providerId: ProviderId, choice: AddChoice, onAdded?: () => void, onStarted?: (runId: string) => void): Promise<string | null>
  /** A profile: a new profile and its sign-in tab (useAddAccount). A provider
   *  whose accounts the app signs in: the bar's Add account, with it chosen. */
  addAccount(providerId: ProviderId): void
  /** A profile: a sign-in tab for the account (useReauthAccount), naming the
   *  problem when there is one. A registry account: the page's right bar. */
  signInAgain(key: AccountKey, problem?: UsageSignInProblem | null): void
  /** Refresh: the account's usage read now, offered where cards.ts canRefresh
   *  says. OK, or why nothing new was read, in a few words. */
  refreshUsage(key: AccountKey): Promise<ActionResult>
  setActive(key: AccountKey, active: boolean): Promise<ActionResult>
  /** The bar's name and colour: through the account's identity when it has
   *  one (a registry account, or a profile the registry mirrors), else the
   *  profile's own name and its email-keyed colour. Null, or the reason. */
  rename(key: AccountKey, name: string): Promise<string | null>
  recolour(key: AccountKey, colourKey: IdentityColorKey): Promise<string | null>
  makeReviewer(key: AccountKey): Promise<ActionResult>
  /** A registry account: one group of the user's own settings, on or off for it. */
  setSettingsChoice(key: AccountKey, choice: string, on: boolean): Promise<ActionResult>
  /** A registry account: the account new tabs start on. */
  makeDefault(key: AccountKey): Promise<ActionResult>
  /** A registry account: ask the provider whether it is still signed in. */
  checkSignIn(key: AccountKey): Promise<ActionResult>
  /** A registry account: sign it out of its provider. `acknowledgeExternal`:
   *  the user said yes to signing out the provider's own sign-in on this
   *  computer, which other apps share. */
  signOut(key: AccountKey, acknowledgeExternal?: boolean): Promise<ActionResult>
  /** A profile: remove it from the app (its own sign-in is not touched). A
   *  registry account: archive it (`acknowledgeExternal` as for signOut). */
  remove(key: AccountKey, acknowledgeExternal?: boolean): Promise<ActionResult>
  /** A registry account its provider blocked after a sign-in it could not
   *  match: the user says it is still the same account. */
  reconcileSignIn(key: AccountKey): Promise<ActionResult>
  /** A profile: which sign-in flow the CLI runs for the account. */
  setAuthMethod(profileId: string, method: CliAuthMethod): Promise<ActionResult>
  /** A profile signing in with SSO: which browser the sign-in opens. */
  setAuthBrowser(profileId: string, browser: AuthBrowser): Promise<ActionResult>
  /** The browsers this computer can run an SSO sign-in in, asked only when
   *  an SSO account's flow picker opens. */
  detectBrowsers(profileId: string): Promise<readonly AuthBrowser[]>
  /** The claude.ai (or chatgpt.com) web session the account opens artifacts with. */
  webSignIn(key: AccountKey): Promise<ActionResult>
  /** Stop the web sign-in running for the account. */
  webCancel(key: AccountKey): void
  webSignOut(key: AccountKey): Promise<ActionResult>
  openArtifacts(key: AccountKey): Promise<ActionResult>
  openTokenomics(): void
  /** Settings, Accounts (archived accounts and unfinished setups). */
  openAccountsSettings(): void
  /** Show a tab a refusal named. */
  goToSession(sessionId: string): void
  /** An account's name or colour changed both here and in its provider:
   *  keep this app's, or the provider's. */
  resolveConflict(conflict: IdentityConflictView, keep: 'registry' | 'legacy'): Promise<ActionResult>
  /** The account list failed to load: read it again. */
  reload(): void
  /** 2.1.3-beta.32 (#540, D37): open the account's sign-in tab on a machine
   *  (utils/hostSignIn.ts openHostSignInTab, today's sign-in tab). Null, or
   *  why no tab could open: its short line (D57), and the whole reason as
   *  the line's hover. */
  signInOnMachine(key: AccountKey, did: string): MachineRefusal | null
  /** D54: adopt the account's folder an earlier install left on a machine.
   *  The page only asks the store (askAdopt); the app root's host
   *  (HostSignInNotice) asks the question and runs it. */
  adoptOnMachine(key: AccountKey, did: string): void
  /** Open a machine on the Machines page (null: This computer). Absent
   *  where the app gives the page no way to (AccountsRoute's
   *  onOpenMachine): the Machines row's names are then plain text, never a
   *  button that does nothing. */
  openMachine?(did: string | null): void
}

/** Why a sign-in tab could not open on a machine (D57): one short line from
 *  the words file, and the whole reason as its hover. */
export interface MachineRefusal {
  text: string
  title: string
}
