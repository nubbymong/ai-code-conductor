import { useSettingsStore, type AppSettings } from '../stores/settingsStore'
import { useWebviewStore } from '../stores/webviewStore'
import { useSessionStore } from '../stores/sessionStore'
import { trackUsage } from '../stores/tipsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { sshMappedProfileId } from '../utils/sessionLaunch'
import { sessionProviderAccount } from '../utils/accountChip'
import { isOpaqueId } from '../../shared/providers/ids'
import { isClosedSentence } from '../../shared/browser-store'
import { lowerAsciiLetters } from '../../shared/profile-id'
import type { ProviderId } from '../../shared/types'
import type { AccountsSnapshot } from '../../shared/providers'

/**
 * The two "where does claude.ai open" knobs (owner call 2026-08-26): both
 * GLOBAL, both defaulting to today's behaviour (the dedicated window), both
 * surfaced in Settings — plus the Artifacts button's right-click chooser.
 *
 * Sign-in additionally honours the per-account mode #439 shipped in rc.3:
 * with no global choice recorded, an account that had picked the internal
 * pane keeps signing in there. The stored per-account field is never written
 * or migrated by this module — read-time fallback only, so nothing a beta
 * user chose can be lost by upgrading.
 */

export type ClaudeWebTarget = 'window' | 'pane'

export function resolveArtifactsOpenTarget(s: Pick<AppSettings, 'artifactsOpenTarget'>): ClaudeWebTarget {
  return s.artifactsOpenTarget === 'pane' ? 'pane' : 'window'
}

export function resolveSignInOpenTarget(
  s: Pick<AppSettings, 'signInOpenTarget'>,
  accountPrefersPane: boolean,
): ClaudeWebTarget {
  if (s.signInOpenTarget === 'pane' || s.signInOpenTarget === 'window') return s.signInOpenTarget
  return accountPrefersPane ? 'pane' : 'window'
}

/** The session that hosts the in-app account surface for its caller, when it
 *  can: a non-shell Claude session. LOCAL or SSH — the account pane is a webview that runs on
 *  THIS machine (the local browser), independent of where the session's
 *  terminal runs, and an SSH session's account is the local profile it maps to
 *  (harmonise-remote), so the pane shows that same account's claude.ai. Without
 *  SSH here, "open artifacts in the in-app browser" silently fell back to the
 *  window for remote sessions. Codex sessions are excluded (deliberate
 *  tightening alongside the SSH widening): the pane is a claude.ai account
 *  surface, which a Codex tile's own start page never offers.
 *
 *  The host is only ever the caller's own vetted session (adv LOW-1): the
 *  artifacts callers pass the session whose account IS the one being opened,
 *  so hosting never falls through to some other session (which could be running
 *  a different account) when that session is not eligible: it returns null and
 *  the caller takes the window path. A caller with no session of its own asks
 *  for the account's (paneHostForAccount). */
export function paneHostSession(sessionId: string | undefined, profileId?: string): string | null {
  const email = emailOf(profileId)
  return hostSessions().find((s) => s.id === sessionId && !reportsAnotherAccount(s, email))?.id ?? null
}

const emailOf = (profileId: string | undefined): string | undefined =>
  useAccountProfilesStore.getState().profiles.find((p) => p.id === profileId)?.accountEmail

/** Whether the session's machine or command line reports an email that is not
 *  the account's (#910): it runs as another account, whatever profile it was
 *  started on. False while no email has arrived, and for an account with none
 *  on record. */
export function reportsAnotherAccount(
  session: { accountEmail?: string; sshRemoteAccount?: string } | undefined,
  accountEmail: string | undefined,
): boolean {
  const reported = session?.accountEmail || session?.sshRemoteAccount
  return !!reported && !!accountEmail && lowerAsciiLetters(reported) !== lowerAsciiLetters(accountEmail)
}

const hostSessions = () => useSessionStore.getState().sessions.filter((s) => !s.shellOnly && (s.provider ?? 'claude') === 'claude'
  && (s.sessionType === 'local' || s.sessionType === 'ssh'))

/** The session a sign-in started on the Accounts page opens in (#910): one
 *  that runs on that account, the one in front first. Null when none does:
 *  another account's session never hosts it, and the caller takes the window. */
export function paneHostForAccount(profileId: string): string | null {
  const { profiles } = useAccountProfilesStore.getState()
  const primary = profiles.find((p) => p.isPrimary)?.id
  const email = emailOf(profileId)
  // Several of the app's accounts can have the one email: a session on another
  // machine then hosts only the account it was started on.
  const shared = !!email && profiles.filter((p) => !!p.accountEmail && lowerAsciiLetters(p.accountEmail) === lowerAsciiLetters(email)).length > 1
  const own = hostSessions().filter((s) => {
    if (reportsAnotherAccount(s, email)) return false
    const on = claudeWebActionProfileId(s, primary, profiles)
    return shared && s.sessionType === 'ssh' ? on !== undefined && s.profileId === profileId : on === profileId
  })
  const active = useSessionStore.getState().activeSessionId
  return (own.find((s) => s.id === active) ?? own[0])?.id ?? null
}

/**
 * The Claude account a session's claude.ai actions act on (Open artifacts,
 * Authenticate claude.ai): a local Claude session's own profile, else the
 * primary (#269); an SSH Claude session's email-mapped local profile
 * (harmonise-remote). None for a shell-only session.
 *
 * None for a Codex session either (WP2 PR 4, P4.6, row 58): the primary
 * fallback there made those actions act on ANOTHER account, the primary Claude
 * profile (#216; P3.6 V5). A Codex account's own web session is keyed by its
 * registry account id (webPartitionForCodexAccount), never by a Claude profile.
 */
export function claudeWebActionProfileId(
  session: {
    shellOnly?: boolean
    sessionType?: string
    provider?: ProviderId
    profileId?: string
    accountEmail?: string
    sshRemoteAccount?: string
  } | undefined,
  primaryProfileId: string | undefined,
  profiles: ReadonlyArray<{ id: string; accountEmail?: string }>,
): string | undefined {
  if (!session || session.shellOnly || (session.provider ?? 'claude') !== 'claude') return undefined
  if (session.sessionType === 'local') return session.profileId ?? primaryProfileId
  return sshMappedProfileId(session, profiles)
}

/**
 * The Codex account a session's chatgpt.com actions act on (WP2 PR 4, P4.6,
 * row 58): the registry account a local, non-shell Codex session runs under,
 * by the rule the footer reads (sessionProviderAccount: the account it names,
 * else the provider default). Never a Claude profile, never another provider's
 * account, never an archived one. None for a Claude session, a shell-only
 * session, or an SSH session (the pane's account view runs on this computer,
 * as Claude's start-page entry is local only).
 */
export function codexWebActionAccountId(
  session: {
    shellOnly?: boolean
    sessionType?: string
    provider?: ProviderId
    providerAccountId?: string
  } | undefined,
  snapshot: AccountsSnapshot | null,
): string | undefined {
  if (!session || session.shellOnly || session.provider !== 'codex' || session.sessionType !== 'local') return undefined
  const account = sessionProviderAccount({ provider: 'codex', providerAccountId: session.providerAccountId }, snapshot)
  if (!account || account.providerId !== 'codex' || account.lifecycle === 'archived') return undefined
  return isOpaqueId(account.id, 'account') ? account.id : undefined
}

/** Whose web page a sign-in, or Open artifacts, was for: the account's own. */
export type AccountPage = { profileId: string } | { accountId: string }

/**
 * A web sign-in or Open artifacts that found the page closed: the account's own
 * page opens over the session, brought to the front, where the words and what
 * can be done stand. One rule for every assistant's account. True when that was
 * the answer and a session took it.
 */
export function showClosedSignIn(r: { ok: boolean; error?: string } | undefined, sessionId: string | null, page: AccountPage): boolean {
  if (!r || r.ok || !isClosedSentence(r.error) || !sessionId) return false
  // A session that reports another account shows no surface of this one.
  if ('profileId' in page && reportsAnotherAccount(useSessionStore.getState().sessions.find((s) => s.id === sessionId), emailOf(page.profileId))) return false
  useSessionStore.getState().setActiveSession(sessionId)
  const panes = useWebviewStore.getState()
  if ('accountId' in page) panes.openCodexAccountPane(sessionId, page.accountId)
  else panes.openAccountPane(sessionId, page.profileId)
  return true
}

/**
 * Open an account's artifacts per the global setting. 'window' (default) is
 * exactly today's IPC path; 'pane' hosts #475's claude.ai account surface in a
 * session's browser pane. With no session able to host the pane, the window
 * path runs instead — the action never dead-ends.
 */
export function openArtifactsPerSetting(profileId: string, preferredSessionId?: string): void {
  trackUsage('artifacts.opened')
  if (resolveArtifactsOpenTarget(useSettingsStore.getState().settings) === 'pane') {
    // adv LOW-1: only host in the caller's own vetted
    // session — the one whose account is `profileId`. Never fall through to
    // another session that may run a different account.
    const host = paneHostSession(preferredSessionId, profileId)
    if (host) {
      useWebviewStore.getState().openAccountPane(host, profileId)
      return
    }
  }
  void window.electronAPI.accountWeb
    ?.openArtifacts?.(profileId)
    .then((r) => { if (r && !r.ok && !showClosedSignIn(r, paneHostSession(preferredSessionId, profileId), { profileId })) alert(`Could not open artifacts for this account: ${r.error}`) })
    .catch(() => alert('Could not open artifacts — the app could not reach the account window.'))
}
