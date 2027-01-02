// src/renderer/utils/sessionLaunch.ts
//
// Small pure helpers for the session-launch path in TerminalView, extracted so
// the launch decisions are unit-testable (TerminalView itself is xterm-bound).
import type { ProviderId, RemoteAccountNotShown } from '../../shared/types'
import { DEFAULT_PROVIDER_ID, isProviderId } from '../../shared/providers'
import { assistantShortName } from '../provider-names'
import { tryGetRendererProvider } from '../providers/core'

/** How the partner terminal's strip names the assistant of the session it
 *  sits beside: beside a Codex session it reads "not Codex", with the way
 *  "Back to Codex". A session with no provider is Claude, and a Claude
 *  session reads as it always has. */
export function sessionAgentName(provider?: ProviderId): string {
  return assistantShortName(isProviderId(provider) ? provider : DEFAULT_PROVIDER_ID)
}

/**
 * Whether a session launch should pop the multi-account picker
 * (AccountLaunchGate) before spawning.
 *
 * This picker is the account profiles' picker (Claude Code's): each profile
 * gets a private `~/.claude` home via `withProfileHome`, so it is asked only of
 * an assistant whose package says its accounts are account profiles. A Codex
 * session runs on the Codex account its config names (or the Codex default),
 * each in its own Codex home, resolved at launch by utils/launchAccount.ts,
 * and an SSH session runs under the REMOTE host's own login, so neither must
 * ever show it.
 * 2.1.3-beta.44: a tab on a machine asks too, between the accounts signed in
 * or ticked there (utils/machineStart.ts), when there are two or more.
 * The old gate checked only `shellOnly` + a session record + `profileCount >= 2`
 * and so fired for Codex (BUG-1) and SSH (BUG-13) sessions whenever a second
 * Claude account profile existed. Provider- + SSH-gating fixes that.
 */
export function shouldGateAccountChoice(opts: {
  shellOnly?: boolean
  hasSession: boolean
  profileCount: number
  provider?: ProviderId
  isSsh?: boolean
  /** For a tab on a machine: how many accounts it may start on there. */
  machineAccounts?: number
}): boolean {
  if (opts.isSsh) return !opts.shellOnly && opts.hasSession && (opts.machineAccounts ?? 0) >= 2
  const profiled = !!tryGetRendererProvider(opts.provider ?? DEFAULT_PROVIDER_ID)?.accountProfiles
  return !opts.shellOnly && opts.hasSession && opts.profileCount >= 2 && profiled
}

/**
 * Whether the mid-session "Switch Account" control applies to a session (the
 * Sidebar context menu + the SessionStatusStrip pill). Same rule as the launch
 * gate minus the launch-only conditions: a LOCAL session with a real choice of
 * its own provider's accounts. Where those are account profiles (Claude Code) a
 * real choice is an account to go to: one it is not on (its own `profileId`,
 * else the primary), so a single added account with no primary one is offered
 * to a session that names none. Ask Conductor is offered it from two accounts
 * up. Profiles are this computer's, so an SSH session (the remote host's login)
 * never switches one (BUG-13). P3.6 (row 22): a session of any other provider
 * (Codex) switches among that provider's accounts in the app's list, archived
 * ones left out (`providerAccountCount`), also local only in this release;
 * the profiles never count for it.
 *
 * 2.1.3-beta.20 section 5: a Claude tab through the session helper
 * (`viaHelper`, isHelperTab) switches too: each account signs in on that
 * machine in a folder of its own, and the tab's launch there runs on the
 * account it names (remote-helper/host-accounts.ts). Today's plain SSH path
 * still never switches (its CLI runs on the host's one login), nor does a
 * shell-only pane.
 */
export function canSwitchAccountForSession(opts: {
  provider?: ProviderId
  isSsh?: boolean
  /** The SSH tab runs through the session helper (isHelperTab). */
  viaHelper?: boolean
  profileCount: number
  /** The app's account profiles and the one the session names, and whether it
   *  is Ask Conductor: how one account alone is judged on this computer. */
  profiles?: ReadonlyArray<{ id: string; isPrimary?: boolean }>
  profileId?: string
  isAsk?: boolean
  /** How many accounts a Switch account would list for a session of a
   *  provider whose accounts are not profiles (utils/switchAccountItems). */
  providerAccountCount?: number
  /** Shell-only panes (incl. the add-account /login shell, which is pinned to
   *  a brand-new profile) must never offer Switch Account: respawning the
   *  login shell under another profile redirects the /login into that
   *  account's private home (same class as BUG-1/BUG-13). */
  shellOnly?: boolean
}): boolean {
  const own = tryGetRendererProvider(opts.provider ?? DEFAULT_PROVIDER_ID)
  if (opts.shellOnly) return false
  if (opts.isSsh && opts.viaHelper !== true) return false
  // 2.1.3-beta.25 plan phase 4: a Codex session through the
  // session helper switches too, to a Codex account signed in on its machine
  // in a folder of its own (utils/helperSwitch.ts), as a local one switches.
  if (!own?.accountProfiles) return (opts.providerAccountCount ?? 0) >= 2
  // A helper tab is on a Linux machine through this computer's Windows-only
  // helper, so the shared-sign-in rule below does not apply to it.
  if (opts.isSsh) return opts.profileCount >= 2
  // Where all its accounts share one sign-in of the system, there is no other
  // one to switch to. Claude Code on macOS keeps its live OAuth token in the
  // login Keychain, which per-profile HOME redirection cannot isolate:
  // switching would relabel the session while every API call kept using the
  // shared token (Mac readiness review 2026-07-02, confirmed blocker).
  if (typeof window !== 'undefined' && own.sharedSystemSignIn?.platforms.includes(window.electronPlatform)) return false
  if (opts.profileCount >= 2) return true
  if (opts.isAsk) return false
  const on = opts.profileId ?? opts.profiles?.find((p) => p.isPrimary)?.id
  return !!opts.profiles?.some((p) => p.id !== on)
}

/**
 * 2.1.3-beta.20 section 5: a tab through the session helper, whose account is
 * one of this computer's (signed in on its machine in a folder of its own):
 * an SSH tab the helper keeps (its saved mark, `remoteVia`), or one main says
 * runs through the helper now (`throughHelper`, useThroughHelper). Never a
 * shell-only pane or a sign-in tab (`remoteAccountSignIn`): neither runs a
 * session on an account. The saved mark counts only while the Connection is
 * SSH Persistent, as main counts it (remote-helper/index.ts: `marked` is
 * persistent and remoteVia): a kept tab whose config was set to SSH since
 * goes the usual way unless main says otherwise.
 */
export function isHelperTab(
  session: { sessionType?: string; shellOnly?: boolean; remoteVia?: 'helper'; remoteAccountSignIn?: boolean; sshConfig?: { detachable?: boolean } } | null | undefined,
  throughHelper: boolean,
): boolean {
  if (!session || session.sessionType !== 'ssh' || session.shellOnly || session.remoteAccountSignIn) return false
  return (session.remoteVia === 'helper' && session.sshConfig?.detachable !== false) || throughHelper
}

/**
 * The local account profile whose email matches an SSH session's signed-in
 * REMOTE account, or undefined.
 *
 * An SSH session runs `claude` on another host but delivers that host's
 * signed-in account to the app via its /status POST (`accountEmail`; the
 * setup-sentinel `sshRemoteAccount` snapshot is the fallback). When that email
 * matches a LOCAL account profile on THIS machine, the account's local-machine
 * affordances — the claude.ai web session, the Claude Code sign-in, Open
 * artifacts — apply to the remote session too: they act on the account IDENTITY,
 * which is the same identity locally (harmonise-remote), so remote-ness alone
 * does not preclude them. This resolves that mapping.
 *
 * Returns undefined for a local or shell-only session, one of an assistant
 * whose accounts are not profiles, or an SSH
 * session whose remote account has no matching local profile. Account SWITCHING
 * stays disabled on today's SSH path regardless (see canSwitchAccountForSession):
 * there, switching respawns under a different LOCAL profile, which cannot
 * change the remote's. A tab through the session helper switches (2.1.3-beta.20
 * section 5): each account signs in on its machine in a folder of its own.
 */
export function sshMappedProfileId(
  session: {
    shellOnly?: boolean
    sessionType?: string
    provider?: ProviderId
    accountEmail?: string
    sshRemoteAccount?: string
    profileId?: string
    remoteAccountNotShown?: RemoteAccountNotShown
  },
  profiles: ReadonlyArray<{ id: string; accountEmail?: string }>,
): string | undefined {
  if (session.shellOnly || session.sessionType !== 'ssh' || !tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)?.accountProfiles) return undefined
  // The live remote account (from /status; fallback the setup-sentinel
  // snapshot) is the authority: once an email is known, ONLY an email match
  // maps — a known remote identity that matches no local profile stays
  // unmapped (account-only pills), never silently replaced by some other
  // local account's affordances.
  //
  // Only while NO remote identity has arrived yet (the instant between a
  // fresh connect and the first status tick — first-connect priming makes
  // this short) does the session's own launch `profileId` stand in, so the
  // pills resolve immediately instead of blank. In the normal same-identity
  // case that is the SAME account; when /status lands the email mapping
  // takes over (and corrects it if not).
  const email = session.accountEmail || session.sshRemoteAccount
  if (email) return profiles.find((p) => p.accountEmail === email)?.id
  // Once the tab has been told why no account is named, nothing stands in: the launch profile may be the very account it is not.
  if (session.remoteAccountNotShown) return undefined
  return session.profileId && profiles.some((p) => p.id === session.profileId) ? session.profileId : undefined
}

/**
 * How a RESUMED session (an app-relaunch restore) chooses its account (#446).
 *   - 'auto-last' (default): continue silently under the account the session
 *     ran under — restored sessions are marked predetermined, no gate.
 *   - 'ask': the account picker opens per restored session (with the account
 *     that session last ran on already chosen), by NOT marking it
 *     predetermined.
 * Absent or unrecognised => 'auto-last', so no existing install changes on
 * upgrade. Resolver-based default (the settings enum convention here), not a
 * DEFAULT_SETTINGS entry.
 */
export function resolveResumeAccountMode(value: unknown): 'ask' | 'auto-last' {
  return value === 'ask' ? 'ask' : 'auto-last'
}

/**
 * Whether an app-relaunch restore should mark its sessions predetermined —
 * i.e. continue silently under the saved account (#446). True in 'auto-last'
 * (the default), false in 'ask' (let the gate open per restored session).
 * Extracted so the App restore branch is pinned by a unit test rather than
 * living only in App.tsx (which is not unit-testable).
 *
 * The restore after an app update the user chose Save
 * sessions for (`afterUpdate`) carries every tab on on the account it was on,
 * whatever the setting says: the sessions were kept running for the update,
 * and a tab the session helper kept is taken over only on that account. A
 * tab that cannot carry on as it is (its account gone, its provider off)
 * says why in the tab, as a restore in 'auto-last' does.
 */
export function shouldPredetermineRestoredAccount(resumeAccountMode: unknown, restore: { afterUpdate?: boolean } = {}): boolean {
  if (restore.afterUpdate === true) return true
  return resolveResumeAccountMode(resumeAccountMode) === 'auto-last'
}

/**
 * The account a RESUMED session last ran on (O9), as the account picker names
 * it and as the launch decides whether a choice is new:
 *   - its saved pin, while that account is still set up here;
 *   - no pin: the primary, because main runs a pinless Claude session on the
 *     primary profile (a no-primary install ran on the bare home, so there is
 *     no account to name and `id` is undefined);
 *   - a pin to a since-removed account: no account, and `gone` is true. The
 *     primary is NOT put in its place: the session never ran on it.
 */
export function resumedSessionOwnAccount(
  pinnedId: string | undefined,
  profiles: ReadonlyArray<{ id: string; isPrimary?: boolean }>,
): { id: string | undefined; gone: boolean } {
  if (pinnedId) {
    return profiles.some((p) => p.id === pinnedId)
      ? { id: pinnedId, gone: false }
      : { id: undefined, gone: true }
  }
  return { id: profiles.find((p) => p.isPrimary)?.id, gone: false }
}

/**
 * Render a PTY-spawn failure into a readable, single-line terminal message.
 *
 * The renderer used to fire `pty.spawn` without catching, so a main-process
 * throw (e.g. "Codex CLI not found on PATH") became a silent unhandled
 * rejection and a blank terminal (BUG-2). We now surface it in the terminal;
 * this strips the IPC `invoke` wrapper noise so the user sees the real cause.
 */
export function formatSpawnError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'unknown error')
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']*':\s*/i, '')
    .replace(/^(Uncaught )?Error:\s*/i, '')
    .trim()
  return cleaned || 'unknown error'
}
