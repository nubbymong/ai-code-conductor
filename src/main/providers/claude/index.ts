// Claude provider package: public entry point (WP1, design 7.1). Everything
// outside this directory imports from here; the dependency-boundary test
// holds the deep imports at zero.
import type { SessionProvider, SpawnOptions, SpawnPartContract, TelemetrySource, HistorySession, ExitKey, ProviderLocalLaunch } from '../types'
import type { LegacyVersion, StatuslineData } from '../../../shared/types'
import type { ProviderCapabilities } from '../../../shared/providers'
import type { ProviderInstallFolder, ProviderPackage } from '../core'
import type { HarnessCell, HarnessClaim } from '../../../shared/providers/harness'
import { HARNESS_SEAM_GAP } from '../../../shared/providers/harness'
import { HELPER_HOOK_KINDS } from '../../session-helper/protocol'
import { isProfileHome } from '../../account-profiles'
import { withProfileHome } from './account-home'
import { resolveClaudeBinary, buildClaudeLocalSpawn, CLAUDE_SPAWN_PART, claudeTerminalTabEnv, elevatedKeptVariables, claudeSignInTabPath } from './spawn'
import { CLAUDE_LIFECYCLE } from './lifecycle'
import { CLAUDE_LOCAL_LAUNCH } from './local-launch'
import { detectClaudeUi } from './ui-detection'
import { deployClaudeStatuslineScript, deployClaudeResumePickerScript, healGlobalStatusline, launchStatuslineSetting, statusPostUrl } from './statusline'
import { watchClaudeStatuslineFile, listClaudeResumableSessions, notifyClaudeTelemetry } from './telemetry'
import {
  claudeAuthorityEnvVariables, CLAUDE_MIN_MANAGED_CLI_VERSION,
  sanitizeClaudeManagedSettings, claudeAuthoritySettingsKeys, claudeManagedLaunchPreflight, claudeTransportSettingsEnv, CLAUDE_SETTINGS,
} from './managed-launch'
import { createClaudeLegacyAccountsPort } from './legacy-store'
import type { ClaudeLegacyAccountsIo } from './legacy-store'
import { createClaudeReviewLaunch } from './review-launch'
import type { ClaudeReviewPorts } from './review-launch'
import { claudeRemoteReview } from './remote-review'
import { createClaudeAuthOperations } from './auth-operations'
import type { ClaudeAuthPorts } from './auth-operations'
import { claudeFirstSignIn } from './first-sign-in'
import type { ClaudeFirstSignInPorts } from './first-sign-in'
import { CLAUDE_ENABLEMENT } from './enablement'
import { claudeRemoteLaunch } from './remote-launch'
import { CLAUDE_START_NEEDS, claudeSignInTabLine, claudeStartAtBoot, claudeStartWaits, claudeStartsWithoutShell } from './start'
import { CLAUDE_HELD_TOOL_POST } from './tool-post'
import { CLAUDE_RUN_SCREEN } from './run-screen'
import { CLAUDE_EVENTS, claudeEventMeaning } from './events'
import { claudeRemoveSessionHooks, claudeUseHelperHooks } from './hooks'
import { claudeUseHelperTools } from './held-tools'
import { classifyUserText } from '../../logging/transcript-normalizer'
import { CLAUDE_CLIPBOARD_PASTE } from './clipboard-paste'
import { CLAUDE_HOME_LEFTOVERS } from './home-leftovers'
import { CLAUDE_PRICING } from './pricing'
import { createClaudeUsageOperations } from './usage'
import type { ClaudeUsagePorts } from './usage'

// The managed-launch surface is re-exported so the composition root and the
// conformance suite reach it through this entry point, never by deep import.
export {
  claudeAuthorityVariables, claudeAuthorityEnvVariables,
  CLAUDE_CREDENTIAL_HELPER_SETTINGS_KEYS, CLAUDE_AUTH_PIN_SETTINGS_KEYS,
  CLAUDE_REMOVED_SETTINGS_KEYS, CLAUDE_MIN_MANAGED_CLI_VERSION,
  isClaudeAuthorityEnvVariable, sanitizeClaudeManagedSettings, claudeAuthoritySettingsKeys,
  claudeAuthorityFamilyRules,
  claudeManagedCliCompatibility, claudeManagedLaunchPreflight, claudeTransportSettingsEnv,
} from './managed-launch'
export type { AuthorityKind, AuthorityEntry } from './managed-launch'

// A reviewer's launch in an account's home (account-home.ts), which the composition root hands back through the ports.
export { profileRealmLaunch } from './account-home'
export type { ProfileRealmLaunch } from './account-home'

// profiles.json as the neutral account registry sees it (WP2, design 6.2).
export { claudeLegacySnapshot, claudeProfilePathRef } from './legacy-accounts'
export type { ClaudeLegacyAccountsIo } from './legacy-store'

// Anthropic's usage read, and the figures the package's usage operations answer from (HDEF39 PR 2).
export { claudeUsageRead } from './usage-read'
export type { ClaudeUsagePorts } from './usage'

// The reviewer for Codex sessions (WP2 commit 5b): its launch, discovery and
// adapter, and the ports the composition root hands it.
// Claude Code's install commands, from Anthropic's setup page (ADR-024).
export { claudeInstallRecipes, CLAUDE_INSTALL_SOURCE_URL } from './install-recipes'
export { createClaudeReviewLaunch } from './review-launch'
export type { ClaudeReviewPorts } from './review-launch'
export { createClaudeReviewOperations, parseClaudeResult, claudeReviewArgs, CLAUDE_REVIEW_ARGS, CLAUDE_REVIEW_MODEL_RE, CLAUDE_REVIEW_EFFORT_RE, CLAUDE_REVIEW_MAX_REPORTED_MODELS, CLAUDE_REVIEW_MAX_STDOUT, CLAUDE_REVIEW_HOLD_GRACE_MS } from './review'
export type { ClaudeCliPorts, ClaudeCliCommand, ClaudeCliRunOptions, ClaudeCliRunResult, ClaudeReviewDeps, ClaudeResultOutcome } from './review'
export { discoverClaude, verifyClaudeExecutable, claudeCompatibilityAllowsUse, parseClaudeVersion } from './discovery'
export type { ClaudeDiscovery, ClaudeDiscoveryDeps, ClaudeExecutableIdentity, ClaudeExecutableCheck, ClaudeFileStat, ClaudeVersionRun } from './discovery'
// WP2 PR 4: sign-in status and sign-out, and the ports the root hands them.
export { createClaudeAuthOperations, CLAUDE_COMPUTER_SIGN_IN_ACK } from './auth-operations'
export type { ClaudeAuthPorts, ClaudeAuthCli, ClaudeProfileAuthStatus, ClaudeProfileLogout } from './auth-operations'
export type { ClaudeFirstSignInPorts } from './first-sign-in'

/** What the composition root injects: the main-process stores the package
 *  reads and writes without importing them (a shared main module imported
 *  here would reach the Codex package: rule R2). Absent where only the
 *  session surface is needed. */
export interface ClaudePackageDeps {
  legacyAccountsIo?: ClaudeLegacyAccountsIo
  /** The reviewer's ports (WP2 commit 5b). Absent: the package offers no
   *  setup, launch or review, and `claude_review` is never offered. */
  review?: ClaudeReviewPorts
  /** The sign-in status and sign-out ports (WP2 PR 4): the app's own
   *  `claude auth status` probe and the sign-out beside it. Absent: the
   *  package offers no auth operations. */
  auth?: ClaudeAuthPorts
  /** The first sign-in on this computer (2.1.3-beta.45, first-sign-in.ts): the CLI's own status and sign-in for this
   *  computer's login, and the capture of it. Absent, or with no CLI ports: the package offers no first sign-in. */
  firstSignIn?: ClaudeFirstSignInPorts
  /** The usage figures (HDEF39 PR 2): the registry's realm lookup and the
   *  neutral usage module's open-session and last-seen figures. Absent: the
   *  package offers no usage operations, and `account.usage` stays unknown. */
  usage?: ClaudeUsagePorts
}

/** 2.1.3-beta.15 B3: the keys a quit types into a Claude
 *  Code the app started, as they were before they moved here from the session
 *  input module: Escape (cancel any pending input) at once, Ctrl-C (interrupt
 *  anything) at 100 ms, then /exit and Enter at 300 ms.
 */
const CLAUDE_EXIT_KEYS: readonly ExitKey[] = [
  { data: '\x1b', atMs: 0 },
  { data: '\x03', atMs: 100 },
  { data: '/exit\r', atMs: 300 },
]

export class ClaudeProvider implements SessionProvider {
  readonly id = 'claude' as const
  readonly displayName = 'Claude Code'
  readonly exitKeys = CLAUDE_EXIT_KEYS
  /** 2.1.3-beta.18 section 2: a session on another machine through the session helper there. */
  readonly remoteLaunch = claudeRemoteLaunch
  /** 2.1.3-beta.19 section 2: what the app makes around a local session and drops when it ends (lifecycle.ts). */
  readonly lifecycle = CLAUDE_LIFECYCLE
  /** 2.1.3-beta.18 section 4: how the session input
   *  module's doors type into a Claude Code session (run-screen.ts). */
  readonly runScreen = CLAUDE_RUN_SCREEN
  /** #882: a task or an agent reporting back comes through the prompt hook too, and is not its user's prompt. */
  readonly attentionHooks = Object.freeze({
    promptIsItsOwn: (text: string): boolean => !['message', 'command'].includes(classifyUserText(text)),
  })
  /** ADR-032 (row 14): Claude Code's own clipboard image paste, per OS, its
   *  key read from the account's keybindings (clipboard-paste.ts). */
  readonly clipboardPaste = CLAUDE_CLIPBOARD_PASTE
  /** An account signs in on this computer in a
   *  tab the app starts Claude Code in, so the user only signs in, when it
   *  asks or with /login (SessionProvider.localSignInTab). */
  readonly localSignInTab = true as const
  readonly signInTabLine = claudeSignInTabLine
  readonly startAtBoot = claudeStartAtBoot
  readonly startWaits = claudeStartWaits
  readonly startsWithoutShell = claudeStartsWithoutShell
  readonly primaryAccountByDefault = CLAUDE_START_NEEDS.primaryAccountByDefault
  readonly writesTokenFiles = CLAUDE_START_NEEDS.writesTokenFiles
  readonly takesAskMod = CLAUDE_START_NEEDS.takesAskMod
  /** The app's transcript binder binds Claude Code's
   *  transcripts and keeps each session's conversation record, which a
   *  restored tab resumes when the saved tab state is behind it
   *  (SessionProvider.recordedByTranscriptBinder). */
  readonly recordedByTranscriptBinder = true as const

  resolveBinary(legacyVersion?: LegacyVersion): { cmd: string; args: string[] } | null {
    return resolveClaudeBinary(legacyVersion)
  }

  /** Claude Code's own part of a launch (spawn.ts ClaudeSpawnPart). Read when
   *  a launch is folded or its request is checked, so it is on the prototype,
   *  not built with each instance. */
  get spawnPart(): SpawnPartContract { return CLAUDE_SPAWN_PART }

  /** The variables a terminal tab carries for Claude Code, read from the app's
   *  settings and the tab's auto-memory switch (spawn.ts claudeTerminalTabEnv). */
  terminalTabEnv(settings: Readonly<Record<string, unknown>> | null, tab?: { readonly disableAutoMemory?: boolean }): Record<string, string> {
    return claudeTerminalTabEnv(settings, tab)
  }

  /** The protective variables an elevated tab keeps through sudo (spawn.ts elevatedKeptVariables). */
  terminalTabKeeps(env: Readonly<Record<string, string | undefined>>): string[] {
    return elevatedKeptVariables(env)
  }

  /** The PATH a sign-in tab's shell is given where the login shell cannot run its line (spawn.ts claudeSignInTabPath). */
  signInTabPath(source: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null {
    return claudeSignInTabPath(source, platform)
  }

  // Filled in subsequent tasks (P0.5, P0.6, P0.8)
  buildSpawnCommand(opts: SpawnOptions): { cmd: string; args: string[]; env: Record<string, string> } {
    if (opts.ssh) throw new Error('a remote tab starts through the session helper, not here')
    return buildClaudeLocalSpawn(opts, process.env)
  }
  detectUiRunning(data: string, commandSent = true): boolean {
    return detectClaudeUi(data, commandSent)  // post-spawn convenience: assume claudeSent
  }
  ingestSessionTelemetry(
    sessionId: string,
    _opts: { cwd: string; spawnTimestamp: number },
    onUpdate: (data: StatuslineData) => void,
  ): TelemetrySource {
    // Claude telemetry arrives via the statusline file watcher (opts unused).
    return watchClaudeStatuslineFile(sessionId, onUpdate)
  }
  async listHistorySessions(): Promise<HistorySession[]> {
    return listClaudeResumableSessions()
  }
  resumeCommand(sessionId: string): { cmd: string; args: string[] } {
    const { cmd } = resolveClaudeBinary()
    return { cmd, args: ['--resume', sessionId] }
  }
  async configureMcpServer(_cfg: { name: string; url: string }): Promise<void> {
    // Conductor MCP now flows per-session via --mcp-config (writeLocalSessionMcpConfig);
    // there is no global ~/.claude.json injection. This method exists for future
    // provider parity (e.g. Codex MCP) but has no active callers yet.
  }
  async deployStatuslineScript(resourcesDir: string): Promise<void> {
    return deployClaudeStatuslineScript(resourcesDir)
  }
  async deployResumePickerScript(resourcesDir: string): Promise<void> {
    return deployClaudeResumePickerScript(resourcesDir)
  }

  // WP2 PR 4: what the PTY manager, the per-session settings writer and the
  // statusline dispatcher used to deep-import, offered through the
  // registered provider. Each delegates unchanged.
  healGlobalStatusline(): void {
    healGlobalStatusline()
  }
  deliverStatusline(data: StatuslineData): void {
    notifyClaudeTelemetry(data)
  }
  statuslineSetting(resourcesDir: string, sessionId?: string, statusUrlFile?: string): { type: 'command'; command: string } | null | undefined {
    return launchStatuslineSetting(resourcesDir, sessionId, statusUrlFile)
  }
  statusPostUrl(sessionId: string, mcpPort: number, includeConductorMcp: boolean): string {
    return statusPostUrl(sessionId, mcpPort, includeConductorMcp)
  }
  /** 2.1.3-beta.18 (ADR-030 S12): the hook events its per-session
   *  settings file injects (session-helper/protocol.ts HELPER_HOOK_KINDS, the
   *  same set as session-hooks-writer.ts MVP_EVENTS), which a held session's
   *  holder takes with no `hookKinds` in its launch; its connections report
   *  these kinds only. */
  readonly heldHookKinds: readonly string[] = HELPER_HOOK_KINDS
  readonly eventMeaning = claudeEventMeaning
  readonly useHelperHooks = claudeUseHelperHooks
  /** The version the app reads at its start is this CLI's (claude-cli-version.ts). */
  readonly versionReadByApp = true
  readonly removeSessionHooks = claudeRemoveSessionHooks
  readonly useHelperTools = claudeUseHelperTools
  /** 2.1.3-beta.43 (ADR-061): its two tool events may go to the holder by http (tool-post.ts). */
  readonly heldToolPost = CLAUDE_HELD_TOOL_POST
  /** Its local launch: the start of a tab on this computer, in the shell the PTY manager prepared (local-launch.ts). */
  readonly localLaunch: ProviderLocalLaunch = CLAUDE_LOCAL_LAUNCH
}

/** What Claude Code supports through this app, stated honestly (design 7.3),
 *  for a package created with no ports (the session surface only). A key is
 *  `supported` only once this package exposes the operation behind it
 *  (registration enforces that); claudeCapabilitiesFor declares the keys the
 *  composition root's ports back. Account isolation is the existing
 *  profile-home mechanism (owner decision D1); it is not available on macOS,
 *  where the login keychain is located through $HOME (D2, WP1 only). No
 *  tested CLI version range is declared yet: the range is established by the
 *  D7 conformance evidence (dev host: Claude Code 2.1.278). */
export const claudeCapabilities: ProviderCapabilities = {
  'cli.discovery': { state: 'unknown', note: 'claude --version through setup.discover, which exists once the composition root hands the package its CLI ports; this package has none' },
  'install.recipes': { state: 'unknown', note: 'the install commands from Anthropic\'s setup page, through setup.installRecipes, which exists once the composition root hands the package its CLI ports; this package has none' },
  'auth.browser': { state: 'unknown', note: 'the CLI\'s own browser sign-in: this computer\'s first one through setup.firstSignIn (claude auth login in a terminal of the app\'s own, where the composition root hands the package its ports), an account\'s in a Conductor terminal (the Accounts panel). auth.login is not offered, so this key stays unknown' },
  'auth.device': { state: 'unsupported', note: 'Claude Code has no device-code sign-in' },
  'auth.apiKey': { state: 'unsupported', note: 'managed accounts use the CLI sign-in; an API key is never collected' },
  'auth.status': { state: 'unknown', note: 'the profile\'s claude auth status, which exists once the composition root hands the package its sign-in ports; this package has none' },
  'auth.logout': { state: 'unknown', note: 'the profile\'s claude auth logout, which exists once the composition root hands the package its sign-in ports; this package has none' },
  'auth.retireReplaced': { state: 'unsupported', note: 'a Claude profile signs in again in its own home; nothing is replaced' },
  'realm.isolated': { state: 'unknown', platformOverrides: { darwin: 'unsupported' }, note: 'profile homes; not on macOS in WP1 (D2); not wired through this package yet' },
  'account.labelFields': { state: 'unknown', note: 'email read from the profile identity file; not wired through this package yet' },
  'account.usage': { state: 'unknown', note: 'the usage operations (usage.live, usage.lastSeen) exist once the composition root hands the package the usage figures; this package has none' },
  'session.launch': { state: 'supported' },
  'session.history': { state: 'supported', note: 'resume picker and history listing' },
  'session.cloud': { state: 'unknown', note: 'cloud agents run through cloud-agent-manager, not through the provider package; wired in a later slice' },
  'session.ssh': { state: 'supported' },
}

/** The declaration of the package the composition root registers, with the
 *  CLI ports (setup.discover) and the sign-in ports (auth.status,
 *  auth.logout). WP2 PR 4 (owner answers 2026-10-04): each note says what
 *  runs. Status and sign-out run the executable discovery proved, with no
 *  shell. On macOS every profile runs on the Mac's one Claude Code sign-in
 *  (withProfileHome leaves HOME, and so the login keychain, at the real home;
 *  D2), so a check there reads that sign-in and a sign-out there signs it out
 *  for every Claude Code on the Mac: like the primary profile's sign-out
 *  elsewhere, it runs only with the user's acknowledgement
 *  (CLAUDE_COMPUTER_SIGN_IN_ACK). */
export const claudeWiredCapabilities: ProviderCapabilities = {
  ...claudeCapabilities,
  'cli.discovery': { state: 'supported', note: 'claude --version on the executable the app resolves, through its runner with no Conductor variable, absolute PATH entries only and no shell (setup.discover); run at start while Claude Code is on, by Check again in Settings, Accounts, and again before a reviewer launch when the proven file changed' },
  'install.recipes': { state: 'supported', note: 'the commands from Anthropic\'s setup page, copied verbatim (npm named npm.cmd on Windows), never scraped: the native installer first, then npm; each runs only in a visible terminal after the user confirms its line (for the installer, a confirmation that names claude.ai, the host its script comes from), never on its own and never elevated (setup.installRecipes)' },
  'auth.status': { state: 'supported', note: 'claude auth status in the account\'s own profile home, run from the executable discovery proved with no shell, by the probe the Accounts panel uses (the profile held as a credential consumer, the project gate, the hardened profile-home environment; one check per profile at a time, so a check that finds the panel\'s own probe of the profile running shares its answer); signed out only on the CLI\'s own answer; on macOS it reads the Mac\'s one Claude Code sign-in, which every profile runs on there (D2)' },
  'auth.logout': { state: 'supported', note: 'claude auth logout in the account\'s own profile home, run from the executable discovery proved with no shell (its process tree stopped at the time limit), with the status probe\'s hold, gate and environment, refused while a session or a check uses the profile, confirmed by the profile\'s state read afresh; the CLI also revokes the token. Signing out this computer\'s own sign-in (the primary profile; every profile on macOS, D2) needs the user\'s acknowledgement' },
}

/** `account.usage` once the usage figures are handed over (HDEF39 PR 2): an
 *  open session's latest figure and the newest reading the app holds, from
 *  memory only. A fresh read of an idle account is the app's background
 *  check (src/main/usage), not an operation of this package. */
const CLAUDE_USAGE_CAPABILITY = { state: 'supported', note: 'an open session\'s latest figure and the newest reading the app holds, from memory only (usage.live, usage.lastSeen); a fresh read of an idle account is the app\'s background check, not an operation of this package' } as const

/** The declaration of the package the composition root registers: every port
 *  handed over (the CLI ports, the sign-in ports and the usage figures). */
export const claudeFullyWiredCapabilities: ProviderCapabilities = {
  ...claudeWiredCapabilities,
  'account.usage': CLAUDE_USAGE_CAPABILITY,
}

/** The declaration for the ports a package was created with: each key is
 *  claimed only when the operation behind it can run. Status and sign-out
 *  run the executable discovery proved, so they need the CLI ports too. */
function claudeCapabilitiesFor(wired: { setup: boolean; auth: boolean; usage: boolean }): ProviderCapabilities {
  const base = wired.setup && wired.auth
    ? claudeWiredCapabilities
    : !wired.setup
      ? claudeCapabilities
      : { ...claudeCapabilities, 'cli.discovery': claudeWiredCapabilities['cli.discovery'], 'install.recipes': claudeWiredCapabilities['install.recipes'] }
  if (!wired.usage) return base
  return base === claudeWiredCapabilities ? claudeFullyWiredCapabilities : { ...base, 'account.usage': CLAUDE_USAGE_CAPABILITY }
}

/** Ambient variables that could override a bound Claude realm (D3).
 *
 *  Slice 1 carried four names and left an open question beside them: do the
 *  authority/cloud switches (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`,
 *  ...) belong here, given they redirect where a credential GOES rather than
 *  which realm is read? The owner's ruling of 2026-09-21 answers it -- yes:
 *  a session pointed at an attacker's endpoint is not isolated merely because
 *  it read the right stored login. The full derived, classified list now lives
 *  in ./managed-launch, one entry per variable with its authority kind and
 *  whether it is documented, observed in the pinned binary, or both. */
export function claudeAmbientAuthVariables(): readonly string[] {
  return claudeAuthorityEnvVariables()
}

/** Variables the realm patch may set: the profile-home selector, HOME as its
 *  POSIX sibling (D1), and the Anthropic PROFILE STORE that outranks the home
 *  selector in the bundled SDK's own resolution order. Nothing else.
 *
 *  ANTHROPIC_CONFIG_DIR is here because the SDK checks it FIRST and returns
 *  immediately; %APPDATA%\Anthropic and then
 *  %USERPROFILE%\AppData\Roaming\Anthropic come after it. Until this entry
 *  nothing set any of the three, so APPDATA decided which stored identity was
 *  read and the home redirect never got a vote (adversarial round 4).
 *
 *  APPDATA and XDG_CONFIG_HOME are deliberately NOT owned. They would isolate
 *  the store too, and they are also where `gh` keeps its OAuth tokens, npm its
 *  cache and global prefix, and git its XDG-style config -- the developer
 *  configuration D3 says a managed session inherits. Owning the first key costs
 *  none of that. See profileRealmConfigRoot.
 *
 *  Three things withProfileHome also sets are deliberately NOT here, for one
 *  reason: a realm patch can only REPLACE a variable wholesale, and none of
 *  them is a realm selector.
 *  - PATH: withProfileHome APPENDS <home>/.local/bin to the inherited PATH, so
 *    a system binary still wins. Owning it would hand the package the child's
 *    whole executable search order -- the PATH hijack this contract forbids.
 *  - GIT_CONFIG_GLOBAL and npm_config_userconfig: withProfileHome points these
 *    at the REAL home ("keep git/npm reading the real shared config",
 *    src/main/account-profiles.ts), i.e. deliberately OUTSIDE the realm. They
 *    take an arbitrary absolute path, and a git config file executes commands
 *    (core.pager, core.sshCommand, alias.*, filter.*), so owning them would be
 *    the PATH hijack one indirection later.
 *  All three stay in the launch path, where withProfileHome already composes
 *  them. Registration refuses them (NEVER_OWNED_LAUNCH_VARIABLES). */
export const claudeOwnedLaunchVariables: readonly string[] = [
  'USERPROFILE', 'HOME', 'ANTHROPIC_CONFIG_DIR', 'CLAUDE_SECURESTORAGE_CONFIG_DIR',
]

/** S2.7.3, the harness contract: what Claude Code owes the app, against the one
 *  checklist (src/shared/providers/harness.ts, 20 items), item by item at each
 *  place: this package's own members (and its window's, `descriptor.<path>`), or
 *  a known gap by name. Where the app's own code does it and this package has
 *  no member yet, its cell is the one seam gap, `doneInAppCode`
 *  (the conformance test pins the list, and it only shrinks). Held to it by
 *  tests/wp1/provider-conformance.test.ts. */
/** The tab on this computer, and the tab this computer's session helper holds: what comes before it (the account it
 *  runs under, what it waits for, the project settings check, its variables) and the start itself are this package's
 *  (prepare.ts, local-launch.ts). */
const CLAUDE_TAB: HarnessCell = { members: ['session.localLaunch.prepare', 'session.localLaunch.start'] }
/** The same, and for a held tab the hooks it is told of and how a later run takes it over and serves it. */
const CLAUDE_HELD_TAB: HarnessCell = { members: ['session.localLaunch.prepare', 'session.localLaunch.start', 'session.heldHookKinds', 'session.lifecycle.takeOver', 'session.lifecycle.serveUnseen'] }
// An account's home on this computer and a start in it (account-home.ts), which the app asks for by the home.
const CLAUDE_PROFILE_HOME: HarnessCell = { members: ['accountHome.keeps', 'accountHome.startEnv'] }
// What an account's usage is without a request: the figure an open session delivered, and the newest reading (usage.ts).
const CLAUDE_USAGE: HarnessCell = { members: ['usage.live', 'usage.lastSeen'] }
// The carry of a switched conversation's workflow journals: the lifecycle's doors (journal-carries.ts) and the prompt it hears.
const CLAUDE_JOURNAL_CARRY: HarnessCell = { members: ['session.lifecycle.switchCarry', 'session.lifecycle.hookEvent'] }
// The range its managed flows support and the floors check of the installed version (version-check.ts): Sentinel
// reads both through the registry (sentinel/supported-range.ts). Its version READ and its analysis run are still
// the app's (claude-headless.ts, which moves with the Claude Code headless run).
const CLAUDE_SENTINEL: HarnessCell = { members: ['setup.supportedVersions', 'setup.versionCheck'] }
const CLAUDE_QUIT: HarnessCell = { members: ['session.exitKeys', 'session.detectUiRunning'] }
const CLAUDE_STATUS_LINE: HarnessCell = { members: ['session.deliverStatusline', 'session.statuslineSetting', 'session.statusPostUrl'] }
const CLAUDE_RESUME: HarnessCell = { members: ['session.lifecycle.keepResumeTarget', 'session.lifecycle.resumeTarget', 'session.resumeCommand', 'session.listHistorySessions'] }
/** The seam gap: the app's own code does it, and this package has no member that does. Options: the config
 *  editor's rows and the launch's fields are the app's. */
const CLAUDE_IN_APP_CODE: HarnessCell = { gap: HARNESS_SEAM_GAP }
/** The models and effort levels, and how a pick applies: the window part's model control, the same at every place
 *  (a run on another machine answers the harness's own picker). */
const CLAUDE_MODEL_EFFORT: HarnessCell = { members: ['descriptor.modelControl'] }
/** An image reaches the program by its own clipboard paste (ADR-032): the rule the paste module reads for a tab on
 *  this computer, held or not. A tab on a machine does not take that rule: the paste module hands it to the app's
 *  remote route (paste/helper-route.ts) before it reads the provider's rule, and the route's key and the way the CLI
 *  reads a picture (`pictures`) come from the remote launch; the key is then pressed through the run screen's own
 *  clipboard member (which reads the placeholder). Lane MACP41 (2.1.3-beta.42): one request serves every machine
 *  the app adds, a Mac's too, so the gap this cell held for a macOS machine (`pictureOnMacMachine`) is closed. */
const CLAUDE_IMAGE_PASTE: HarnessCell = { members: ['session.clipboardPaste'] }
const CLAUDE_IMAGE_PASTE_ON_MACHINE: HarnessCell = { members: ['session.remoteLaunch.launch', 'session.runScreen.clipboard'] }
/** Sign in: the account's sign-in status and sign-out in its own profile home, the window's methods, and the tab
 *  Claude Code is started in so the user only signs in. */
const CLAUDE_SIGN_IN: HarnessCell = { members: ['auth', 'descriptor.authMethods', 'session.localSignInTab'] }
/** The user's own settings in an added account: one part serves every place, and on a machine it is the same object on
 *  the remote launch's accounts. */
const CLAUDE_SETTINGS_HERE: HarnessCell = { members: ['settings.compose'] }
// The groups that have no members yet (../parts).
export { CLAUDE_FIGURES } from './figures'
export { CLAUDE_WATCH } from './watch'
export { CLAUDE_CONVERSATIONS } from './conversations'
export { CLAUDE_TOOLS } from './tools'
export const CLAUDE_HARNESS: HarnessClaim = {
  level: 'full',
  items: {
    name: { members: ['displayName', 'session.displayName'] },
    icon: { members: ['descriptor.icon'] },
    // The line, and what is waited for before it, asked of this package (local-launch.ts, start.ts).
    launchLine: { members: ['session.localLaunch.start', 'session.buildSpawnCommand', 'session.startWaits'] },
    options: CLAUDE_IN_APP_CODE,
    tab: { local: CLAUDE_TAB, helperHere: CLAUDE_HELD_TAB, helperThere: { members: ['session.remoteLaunch.launch', 'session.remoteLaunch.hostReads'] } },
    restartClose: { local: CLAUDE_QUIT, helperHere: CLAUDE_QUIT, helperThere: { members: ['session.remoteLaunch.launch', 'session.remoteLaunch.updateArgv'] } },
    status: CLAUDE_EVENTS.claim.status,
    events: CLAUDE_EVENTS.claim.events,
    statusLine: { local: CLAUDE_STATUS_LINE, helperHere: CLAUDE_STATUS_LINE, helperThere: { members: ['session.remoteLaunch.statusLine'] } },
    modelEffort: { local: CLAUDE_MODEL_EFFORT, helperHere: CLAUDE_MODEL_EFFORT, helperThere: CLAUDE_MODEL_EFFORT },
    imagePaste: { local: CLAUDE_IMAGE_PASTE, helperHere: CLAUDE_IMAGE_PASTE, helperThere: CLAUDE_IMAGE_PASTE_ON_MACHINE },
    agentTools: CLAUDE_EVENTS.claim.agentTools,
    accountIsolation: { local: CLAUDE_PROFILE_HOME, helperHere: CLAUDE_PROFILE_HOME, helperThere: { members: ['session.remoteLaunch.accounts'] } },
    settings: { local: CLAUDE_SETTINGS_HERE, helperHere: CLAUDE_SETTINGS_HERE, helperThere: { members: ['settings.compose', 'session.remoteLaunch.accounts'] } },
    // Claude Code steps through its modes with Shift+Tab and shows the mode in its own screen; no command names one (#847).
    mode: { local: { gap: 'modeFromTheApp' }, helperHere: { gap: 'modeFromTheApp' }, helperThere: { gap: 'modeFromTheApp' } },
    signIn: { local: CLAUDE_SIGN_IN, helperHere: CLAUDE_SIGN_IN, helperThere: { members: ['session.remoteLaunch.accounts'] } },
    weeklyUsage: { local: CLAUDE_USAGE, helperHere: CLAUDE_USAGE, helperThere: { members: ['session.remoteLaunch.accountUsage', 'session.remoteLaunch.accountField'] } },
    tokenomics: { members: ['pricing', 'session.ingestSessionTelemetry'] },
    switchCarry: { local: CLAUDE_JOURNAL_CARRY, helperHere: CLAUDE_JOURNAL_CARRY, helperThere: { members: ['session.remoteLaunch.companionHome'] } },
    resume: { local: CLAUDE_RESUME, helperHere: CLAUDE_RESUME, helperThere: { members: ['session.remoteLaunch.conversationOf', 'session.remoteLaunch.conversationOfStatus', 'session.remoteLaunch.emptyConversationOf', 'session.remoteLaunch.resumeArgs', 'session.remoteLaunch.resumesInItsFolder'] } },
    sentinel: { local: CLAUDE_SENTINEL, helperHere: CLAUDE_SENTINEL, helperThere: { members: ['setup.versionCheck'] } },
  },
}

/** Where Claude Code's own installer puts `claude` on macOS and Linux (install-recipes.ts): a link in the home's
 *  .local/bin, which not every login shell's PATH holds. */
export const CLAUDE_INSTALL_FOLDER: ProviderInstallFolder = Object.freeze({
  program: 'claude',
  folders: Object.freeze({ darwin: Object.freeze(['.local', 'bin']), linux: Object.freeze(['.local', 'bin']) }),
})

/** Created by the composition root; importing this entry point has no side
 *  effects -- and in particular it does not read the authority manifest.
 *
 *  The factory is where the manifest is first read: `claudeAmbientAuthVariables()`
 *  throws for an unusable manifest, and the factory runs inside
 *  `composeProviders()`, which `index.ts` calls inside its startup error
 *  boundary. A malformed manifest therefore reaches the user as the "cannot
 *  start" dialog rather than as a main process that died while loading. */
export function createClaudePackage(deps: ClaudePackageDeps = {}): ProviderPackage {
  const ambientAuthVariables = claudeAmbientAuthVariables()
  const session = new ClaudeProvider()
  const reviewLaunch = deps.review ? createClaudeReviewLaunch(deps.review) : null
  return {
    id: session.id,
    displayName: session.displayName,
    session,
    capabilities: claudeCapabilitiesFor({ setup: !!deps.review, auth: !!deps.auth, usage: !!deps.usage }),
    harness: CLAUDE_HARNESS,
    // Its model prices, for Tokenomics (pricing.ts): the registry's table and the live list's Claude part.
    pricing: CLAUDE_PRICING,
    // What an account's usage is without a request: an open session's figure and the newest reading (usage.ts).
    ...(deps.usage ? { usage: createClaudeUsageOperations(deps.usage) } : {}),
    ambientAuthVariables,
    ownedLaunchVariables: claudeOwnedLaunchVariables,
    // On unless the user turned it off (A4): Claude-only users change nothing.
    enablement: CLAUDE_ENABLEMENT,
    managedLaunch: {
      minimumCliVersion: CLAUDE_MIN_MANAGED_CLI_VERSION,
      authoritySettingsKeys: claudeAuthoritySettingsKeys,
      preflight: claudeManagedLaunchPreflight,
      transportSettingsEnv: claudeTransportSettingsEnv,
    },
    settings: CLAUDE_SETTINGS,
    // What an unfinished write of its own leaves in a home (home-leftovers.ts).
    homeLeftovers: CLAUDE_HOME_LEFTOVERS,
    installFolder: CLAUDE_INSTALL_FOLDER,
    // Its accounts' homes are its own: the profile homes of account-profiles.ts, a start in one composed by account-home.ts.
    accountsManagedBy: 'package',
    accountHome: { keeps: (home) => isProfileHome(home), startEnv: withProfileHome },
    ...(deps.legacyAccountsIo ? { legacyAccounts: createClaudeLegacyAccountsPort(deps.legacyAccountsIo) } : {}),
    // A reviewer for Codex sessions: discovery, a review-only launch in the
    // reviewer account's profile home, and the adapter (commit 5b). Claude
    // sessions keep their own launch path (A12).
    // 2.1.3-beta.25 plan phase 4: and a review on the
    // machine a remote Codex session runs on, through the session helper
    // there (remote-review.ts).
    ...(reviewLaunch ? {
      setup: deps.firstSignIn ? { ...reviewLaunch.setup, firstSignIn: claudeFirstSignIn(deps.firstSignIn, ambientAuthVariables) } : reviewLaunch.setup,
      launch: reviewLaunch.launch,
      review: { ...reviewLaunch.review, remote: claudeRemoteReview },
    } : {}),
    // Sign-in status and sign-out in the account's own profile home, by the
    // app's existing probe and the sign-out beside it (WP2 PR 4), run from
    // the executable this package's discovery proved (none without it).
    ...(deps.auth ? { auth: createClaudeAuthOperations(deps.auth, reviewLaunch ? { executable: reviewLaunch.executable } : null) } : {}),
  }
}
