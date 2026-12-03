// The Accounts page's input (nubbymong/aicc_planning#499, with the setup
// token of #500 and the Lend of #443). One calm screen: one line per account
// in the beta.26 bands, and under an open line what manages it. No machine is
// named anywhere: any machine can use any account, and signing in on a
// machine happens there, when a tab first opens on it.
//
// Everything the page shows comes in as props, in the shapes the app already
// shares between main and the renderer (AccountProfile, ProfileAuthInfo,
// AccountUsage, AccountsSnapshot, ProviderAccountUsageView, the web session
// views). Only the facts no code holds yet are new, and they are marked
// "Proposed": they belong to #500 and #443 and are agreed there before any
// of them crosses IPC. No token, key, path or credential is in any of them.
import type { AccountProfile } from '../../../shared/account-types'
import type { ProfileAuthInfo } from '../../../shared/account-auth'
import type { AccountWebSession, CliAuthMethod, CodexWebSessionView } from '../../../shared/account-web-session'
import type { AccountsSnapshot, ProviderAccountUsageView, ProviderId } from '../../../shared/providers'
import type { AccountUsage, UsageSignInProblem } from '../../../shared/usage-types'
import type { UsageProviderFilter, UsageSortKey } from '../../utils/accountUsageGrid'
import type { IdentityColorKey } from '../../../shared/identity-colors'

/** Proposed (#500): a setup token's public facts. Never the token itself: the
 *  app keeps that encrypted and shows it once, when it is generated. */
export interface SetupTokenFacts {
  profileId: string
  /** When it was generated and stored, ms since the epoch. */
  storedAt: number
  /** One year after generation, ms since the epoch. */
  expiresAt: number
  /** The stored copy is there but cannot be decrypted now (the keyring is
   *  locked, say). */
  unreadable?: boolean
}

/** Proposed (#443, #500 "per account, the choice"): how a Claude Code
 *  account's sessions on other machines sign in. `on-machine`: Claude Code
 *  signs in on the machine the first time a tab opens there (the default,
 *  and what an absent choice means). `lend`: each session there gets the
 *  account's setup token from this computer; nothing is saved there. */
export type RemoteSignIn = 'on-machine' | 'lend'

/** An account on the page: a Claude Code profile or a registry account. */
export interface AccountKey {
  providerId: ProviderId
  /** The Claude Code profile id, or the registry account id. */
  id: string
}

/** Everything the page shows. */
export interface AccountsPageData {
  /** The clock the lines read against, ms since the epoch: the page reads
   *  Date.now() at each render, as the Account usage page does. */
  now: number
  /** This computer's platform (the app's window.electronPlatform). */
  platform: 'win32' | 'darwin' | 'linux'
  claude: {
    /** Claude Code is on (the page reads nothing of it while it is off). */
    on: boolean
    /** The account list; null until it has loaded the first time. */
    profiles: AccountProfile[] | null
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
    cliAuthMethod: Readonly<Record<string, CliAuthMethod>>
  }
  codex: {
    on: boolean
    usage: Readonly<Record<string, ProviderAccountUsageView>>
    web: Readonly<Record<string, CodexWebSessionView>>
  }
  /** The provider registry: both providers' accounts, identities, groups. */
  accounts: AccountsSnapshot
  /** The tabs running on each account now, by title, keyed `<provider>:<id>`. */
  running: Readonly<Record<string, readonly string[]>>
  /** A first reading is still on its way (the page's first drawing). */
  reading?: boolean
  /** Proposed (#500). */
  setupTokens: readonly SetupTokenFacts[]
  /** This computer has a keyring to encrypt a setup token with. */
  keyring: boolean
  /** Proposed (#443): by Claude Code profile id; absent is `on-machine`. */
  remoteSignIn: Readonly<Record<string, RemoteSignIn>>
  /** The saved sort and provider filter (settings.accountUsageSort and
   *  settings.accountUsageProvider), read as the Account usage page reads them. */
  sort: unknown
  provider: unknown
}

/** What a refused change says: main's words, or the sessions that hold the
 *  account (ErrorLine and the row's BlockerLine). */
export type ActionResult = { ok: true } | { ok: false; message: string; sessions?: readonly string[] }

/** What the page asks for. The live page calls the app's bridge and stores;
 *  the mockup's harness changes its seed. Each is the user's own choice. */
export interface AccountsPageActions {
  setSort(sort: UsageSortKey): void
  setProvider(filter: UsageProviderFilter): void
  /** Claude Code: a new profile and its sign-in tab (useAddAccount). Codex:
   *  AddProviderAccountDialog. */
  addAccount(providerId: ProviderId): void
  /** Claude Code: a sign-in tab for the account (useReauthAccount), naming
   *  the problem when there is one. Codex: SignInAgainDialog. */
  signInAgain(key: AccountKey, problem?: UsageSignInProblem | null): void
  setActive(key: AccountKey, active: boolean): Promise<ActionResult>
  /** The identity editor's legacy path, for a Claude Code profile the
   *  registry does not hold yet (the registry path edits through its own
   *  bridge). */
  rename(key: AccountKey, name: string): Promise<string | null>
  recolour(key: AccountKey, colourKey: IdentityColorKey): Promise<string | null>
  makeReviewer(key: AccountKey): void
  /** Codex: the account new tabs start on. */
  makeDefault(key: AccountKey): void
  /** Codex: ask the provider whether the account is still signed in. */
  checkSignIn(key: AccountKey): void
  /** Codex. */
  signOut(key: AccountKey): void
  /** Claude Code: remove the profile from the app (its own sign-in is not
   *  touched). Codex: archive it. */
  remove(key: AccountKey): Promise<ActionResult>
  /** Claude Code: which sign-in flow the CLI runs for the account. */
  setAuthMethod(profileId: string, method: CliAuthMethod): void
  /** The claude.ai (or chatgpt.com) web session the account opens artifacts with. */
  webSignIn(key: AccountKey): void
  webSignOut(key: AccountKey): void
  openArtifacts(key: AccountKey): void
  /** Proposed (#500): runs `claude setup-token` out of sight and stores its
   *  token encrypted. Resolves with the token, to be shown once, and its
   *  public facts. Aborted (Cancel while the browser waits): nothing is stored. */
  generateSetupToken(profileId: string, signal?: AbortSignal): Promise<{ token: string; facts: SetupTokenFacts }>
  /** Proposed (#500): removes the app's encrypted copy only. */
  deleteSetupToken(profileId: string): void
  /** Proposed (#443). */
  setRemoteSignIn(profileId: string, choice: RemoteSignIn): void
  openTokenomics(): void
  /** Settings, Accounts (archived accounts and unfinished setups). */
  openAccountsSettings(): void
  /** The account list failed to load: read it again. */
  reload(): void
}
