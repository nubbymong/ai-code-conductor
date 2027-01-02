/**
 * Shared type definitions used across main, preload, and renderer.
 * This is the canonical source — other files should import from here.
 */

import type { IdentityColorKey } from './identity-colors'

// ── Vision ──

/** @deprecated Use GlobalVisionConfig instead — vision is now global, not per-session */
export interface VisionConfig {
  enabled: boolean
  browser: 'chrome' | 'edge'
  debugPort: number
  url?: string
  headless?: boolean  // default true — run browser without visible window
}

export interface GlobalVisionConfig {
  /** @deprecated P7.3: browser auto-starts at CCC boot unconditionally.
   *  Field is ignored on load and treated as true. Retained for back-compat
   *  with existing user configs; remove in v1.6. */
  enabled?: boolean
  browser: 'chrome' | 'edge'
  debugPort: number     // the browser's lane number (cdp-ports.ts), default 9222; it names the profile folder
  /** @deprecated P7.2: port is now resolved from build mode via
   *  resolveConductorMcpPort(isPackagedApp()). Field is ignored on load
   *  and not written on save. Retained on the type for back-compat with
   *  existing user configs that have it set. Remove in v1.6. */
  mcpPort?: number
  url?: string
  headless?: boolean    // default true
}

// ── SSH ──

/**
 * Structured runtime (config-modal redesign, harmonise-remote item e/i): where
 * claude actually RUNS after the connection is up. 'host' = directly on the
 * connected machine (default). 'container' = the app composes the exec command
 * itself (`[sudo] <engine> exec -it [-w dir] <name> bash` or `start -ai`) —
 * replacing the free-text post-command for the docker case, so the container
 * hop is data the app understands (badges, delivery reachability, End-path
 * in-container kill) rather than an opaque string. Free-text postCommand is
 * still honoured forever (prep under Advanced); when both are set the prep
 * runs first, then the runtime exec.
 */
export interface SshRuntime {
  type: 'host' | 'container'
  /** Container engine. Default 'docker'; RHEL-family hosts ship podman. */
  engine?: 'docker' | 'podman'
  /** Container name (required when type==='container'). */
  container?: string
  /** 'exec' = exec into a RUNNING container (default); 'start' = start a stopped one attached. */
  mode?: 'exec' | 'start'
  /** Prefix the engine command with sudo (the sudo password field belongs to this). */
  sudo?: boolean
  /** Optional working directory INSIDE the container (engine -w flag). */
  containerDir?: string
  /** The shell the exec lands in. Default bash; 'sh' is recorded only when a
   *  legacy free-text `... exec -it <name> sh` line was parsed, so a sh-only
   *  container keeps the shell it was configured with (rc.15 review R1). */
  shell?: 'bash' | 'sh'
}

export interface SshConfig {
  host: string
  port: number
  username: string
  remotePath: string
  hasPassword?: boolean
  postCommand?: string
  hasSudoPassword?: boolean
  dockerContainer?: string
  /** Structured runtime; when set with type 'container' the app composes the
   *  container command itself. Legacy `dockerContainer` (badge-only hint) is
   *  superseded by `runtime.container` but still read as a fallback. */
  runtime?: SshRuntime
  /**
   * 2.1.3-beta.39 (containers under machines): the name of a container under
   * the machine this config's address names. The machine keeps the container's
   * entry (engine, mode, sudo, shell); a config that has this holds no container
   * fields of its own. This build writes no config with it yet; the readers of
   * a saved SSH block read it (all but the three the container tab takes: the
   * detached destination identity, the End-remote exec target and the SSH flow
   * overlay's persistence gate), and a config that has it never runs on the host.
   */
  containerRef?: string
  /**
   * SSH tmux enhancement (item 3) — the remote OS. 'auto' (default) and 'unix'
   * both use the POSIX setup path unchanged (no regression). 'windows' uses a
   * PowerShell-delivered setup + a CONOUT$ statusline shim + a cmd.exe claude
   * launch, with NO tmux (Windows has none) so the session falls back to a bare
   * `claude` that resumes via --continue. PROTOTYPE, isolated behind this flag.
   */
  remoteOs?: 'auto' | 'unix' | 'windows'
  /**
   * SSH tmux enhancement (item 1) — "Detachable" (persistent remote session).
   * DEFAULT ON: undefined/true means the tmux-persistence ladder (#242) is
   * attempted so a dropped connection survives and reconnects reattach. Set
   * to false to opt OUT entirely — no tmux detection, no provisioning, no
   * silent install; the session is a bare `claude` that resumes via
   * `--continue` on reconnect. Owner explicitly dislikes tmux being installed
   * silently, so this makes persistence user-controlled. Only `false`
   * disables (mirrors loggingEnabled's default-true shape).
   */
  detachable?: boolean
}

// ── Legacy Version ──

export interface LegacyVersion {
  enabled: boolean
  version: string
}

// ── Provider types ──

export type ProviderId = 'claude' | 'codex'

export interface AccountIdentity {
  email: string
  name?: string
  accountUuid?: string
  provider: 'claude' | 'codex'
}

export interface ClaudeOptions {
  model?: string
  effortLevel?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode'
  /** Per-config permission mode -> claude `--permission-mode <mode>`. Undefined /
   *  'default' emits no flag (Claude's own default). Valid CLI modes: acceptEdits,
   *  auto, plan, dontAsk, bypassPermissions, manual. Lets one saved config run
   *  bypassPermissions while another runs dontAsk. */
  permissionMode?: string
  /** Advanced escape hatch: extra CLI args appended verbatim to the claude launch
   *  command. Charset-guarded at the IPC seam (no shell metacharacters); CCC-managed
   *  flags (--model/--effort/--permission-mode/--settings/--mcp-config/--agents/
   *  --resume) are rejected so the escape hatch can't clobber CCC's own wiring. */
  extraArgs?: string
  legacyVersion?: LegacyVersion
  disableAutoMemory?: boolean
  agentIds?: string[]
  /** RETIRED 2.1.0-beta.5 (was v1.5 P6): no per-config opt-in. Every local
   *  Claude session with a real project folder registers for codex_review, and
   *  main offers the tool per connection while the built-in tools and the Codex
   *  review switch are on, Codex is on and a Codex account can run the review.
   *  The field remains only so stored configs round-trip; nothing reads it. */
  enableCodexReview?: boolean
  /** T16: per-session CCC indexing opt-out. DEFAULT-TRUE (undefined / true = on).
   *  When false, CCC does not index this session's transcript for the Logs viewer.
   *  The conversation still lives in Claude's own files (~/.claude/projects). */
  loggingEnabled?: boolean
}

/** The ClaudeOptions fields that are retired: stored configs round-trip them and nothing reads them
 *  (the config editor's table of every config field names them as carried). */
export const CLAUDE_OPTIONS_RETIRED = ['enableCodexReview'] as const
export type ClaudeOptionRetired = typeof CLAUDE_OPTIONS_RETIRED[number]

/** Terminal-only ("no AI") launcher options. Local sessions: the command runs
 *  once when the terminal opens. Over SSH the equivalent is sshConfig.postCommand
 *  ("After connecting, run"), so these are not used there. */
export interface TerminalOptions {
  /** Command run once when the terminal opens. Empty = a plain shell. */
  command?: string
  /** Arguments appended to `command`. The literal token `{secret}` is replaced at
   *  launch with a reference to the secret argument (never the value itself —
   *  see hasSecretArg). Stored in plain text, so secrets belong in the keychain. */
  args?: string
  /** True when a secret argument is stored in the OS keychain under
   *  `<configId>_argsecret`. The value NEVER touches the config file. */
  hasSecretArg?: boolean
  /** Run the terminal elevated (gsudo on Windows, sudo elsewhere). */
  elevated?: boolean
  /** Leave the command-button secrets (their env vars) out of this shell's
   *  environment. Set only by the transient install/update tab
   *  (commandTerminal.ts), whose install script is a third party's: it keeps
   *  the secrets out of that script's way, not a boundary against a script
   *  running as the same user. It can only take secrets away, so main
   *  honours it as sent. */
  noCommandSecrets?: boolean
}

/** The permission choices a Codex session can be set to, in the order they
 *  are shown: the ONE list (2.1.3-beta.42, #852). The spawn's schema, the
 *  restored-session floor, the session dialog and the strip import it, and
 *  tests/unit/architecture/codex-preset-list.test.ts fails on a second one.
 *  'default' gives Codex no permission flag, so its own settings
 *  (config.toml) decide for a new conversation; a conversation that is there
 *  keeps how it asks and full access if it was given that, and from 0.160.0
 *  takes its sandbox from config.toml again. Every other name says at the
 *  launch what it is. */
export const CODEX_PERMISSION_PRESETS = ['default', 'read-only', 'standard', 'plan', 'approve-for-me', 'auto', 'unrestricted'] as const
export type CodexPermissionsPreset = typeof CODEX_PERMISSION_PRESETS[number]

export interface CodexOptions {
  /** A Codex model id: one the Codex picker offers (the installed Codex's own
   *  list once main has read it; else the registry's Codex
   *  models, resources/model-registry.json, family codex), or one saved before
   *  them. Absent or '' = Codex's own default. */
  model?: string
  /** Absent (or 'none') = the model's own default; the spawn allowlist is
   *  CODEX_EFFORTS (sanitize-restored-spawn-options.ts). */
  reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'
  permissionsPreset: CodexPermissionsPreset
  /** 2.1.3-beta.42 (#852): on a start's request only, never saved. A resumed
   *  conversation keeps full access if it was given that, so a tab the app gave
   *  full access asks on Default that a conversation this start resumes go on as
   *  Standard; a conversation the start begins follows Codex's own settings as
   *  any Default one does. */
  resumePermissions?: 'standard'
  /** P3.11 (row 62): the extraArgs field for Codex. Each word is one launch
   *  argument, after every flag the app sets. One rule (codexExtraArgsProblem,
   *  src/shared/extra-args.ts) in the dialog, which says why and holds Save
   *  back, and at launch, which drops a refused value: the shared charset, and
   *  no flag the app sets (model, -c settings, permissions, working folder,
   *  resume), none that changes the account, provider or endpoint, and no word
   *  Codex reads as one of its commands. */
  extraArgs?: string
  /** P3.12 (row 31): the per-config indexing opt-out, as
   *  ClaudeOptions.loggingEnabled. DEFAULT-TRUE (undefined / true = on); when
   *  false the app does not index this config's Codex conversations for the
   *  Logs viewer. Codex keeps them in its account's sessions folder either way. */
  loggingEnabled?: boolean
}

// ── Session Persistence ──

export interface SavedSession {
  id: string
  configId?: string
  /** Its config's New conversation each time, as launched; true or absent. */
  alwaysNewConversation?: boolean
  /** Mirrors Session.kind so a restored Ask Conductor session comes back AS one
   *  (docked pill, tab monogram, banded header) instead of a plain config-less
   *  session. The opening question is NOT part of this record -- see the
   *  allowlist in session-persistence.ts. */
  kind?: 'ask'
  label: string
  /** User-assigned "work name" (see Session.customName). Persisted by id so it
   *  survives restart and returns when the saved session is reopened; dropped
   *  when the session is closed in CCC. Display-only. */
  customName?: string
  workingDirectory: string
  color: string
  /** V2 identity colour: stable palette key. Authoritative over `color` at render time. */
  identityColorKey?: IdentityColorKey
  /** Pre-migration raw `color`, retained only when this record was migrated. */
  legacyColor?: string
  sessionType: 'local' | 'ssh'
  shellOnly?: boolean
  /** Terminal-only launcher options (command / args / secret / elevated). */
  terminalOptions?: TerminalOptions
  /** RETIRED 2.1.0-beta.5: the partner terminal is permanent for every config type
   *  (working directory locally, home over SSH). Fields remain for round-trip only. */
  partnerTerminalPath?: string
  partnerElevated?: boolean
  sshConfig?: SshConfig
  /** 2.1.3-beta.19 section 1.2: 'helper' when this SSH Persistent tab's
   *  session is kept by the session helper on its machine until it is ended,
   *  written at the start that went through the helper (so a crash keeps it).
   *  Absent otherwise, so every tab saved before beta.19 reads as tmux. A
   *  tab so marked never starts on the usual SSH path. */
  remoteVia?: 'helper'
  /** The device id of the machine that keeps it, with remoteVia. */
  remoteDid?: string
  /** 2.1.3-beta.44: the tab's conversation on its machine is copied here (stores/sessionStore.ts). */
  remoteConversations?: true
  machineName?: string
  githubIntegration?: import('./github-types').SessionGitHubIntegration
  // Provider discriminator + sub-options
  provider: ProviderId
  /** v1.5.19: links a session to an account profile (multi-account). */
  profileId?: string
  /**
   * T8b (bug #5): the exact conversation this session was on at quit, so an
   * app-relaunch resumes the SAME conversation rather than the newest in the
   * cwd's mangled folder (which can be stale, e.g. a git worktree). `resumeCwd`
   * is the directory the conversation actually ran in (read from the JSONL);
   * the launcher must cd there for the cwd-scoped `claude --resume` to resolve.
   * Best-effort enriched at save time; absent => fall back to existing behaviour.
   */
  resumeUuid?: string
  resumeCwd?: string
  /**
   * Set by main only: the conversation the tab's exact
   * bind named at this save while its transcript could not be read yet
   * (Claude Code writes it at the first message after a /clear, and in a new
   * tab), so the tab is saved with no resume target. Written by main's save
   * (session-resume-enrich.ts). At the next start the tab takes its
   * conversation record for this same conversation whatever the save time
   * says, once the transcript is there (session-restore-newest.ts). The
   * renderer never sets or reads it, but it does send it back: while the Resume
   * sessions window is unanswered, every save of the tab list hands back,
   * untouched, the saved set the window offers (session-persistence.ts
   * buildSessionState). So session:save must keep it, never strip it.
   */
  pendingResumeUuid?: string
  claudeOptions?: ClaudeOptions
  codexOptions?: CodexOptions
  /** The options of an assistant with no field of its own, by assistant id (shared/providers/options.ts). */
  harnessOptions?: import('./providers/options').HarnessOptions
  /** #852: the permissions preset the tab's run was started with, for a
   *  session that is kept across the restart. */
  launchedCodexPreset?: CodexPermissionsPreset
  /** #847: and the version of the CLI that run was started with, so a kept session is typed to as it was started. */
  launchedCliVersion?: string
  /** 2.1.3-beta.43 (#877): set in the set saved for an app update (markSavedForUpdate) for a tab whose card showed a status: the start after the
   *  update waits for it again before the tab counts as back. */
  hadStatus?: boolean
  /** #852: yes where the app gave this tab full access, or its conversation
   *  may have had it, where the harness's resumed conversations can keep it
   *  (the renderer provider's conversationRights). */
  fullAccessGiven?: boolean
  /** WP2: the provider account a Codex session runs under -- an opaque
   *  registry id, never a path or a credential. Absent = the provider
   *  default. A launch acknowledgement is never stored here or anywhere. */
  providerAccountId?: string
  // Legacy top-level fields -- kept for backward compat during migration; read from claudeOptions after P1.2
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  model?: string
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  legacyVersion?: LegacyVersion
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  agentIds?: string[]
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  effortLevel?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode'
  /** @deprecated read from claudeOptions; removed in P1.2+ */
  disableAutoMemory?: boolean
}

/**
 * SSH Persistent — "Resume a Running Session" (Phase 1).
 *
 * A remote tmux session the user chose to LEAVE RUNNING (detach, reattach
 * later) rather than end. Keyed by the CCC session id, so a later manual launch
 * of the same config can reuse that id and land back on the exact tmux target
 * (`ccc-<sessionId>`) the has-session→attach branch reattaches to.
 *
 * Persisted inside SessionState so it survives an app restart. DESCRIPTOR ONLY —
 * `accountEmail` is the remote-reported oauth account (already charset/length
 * capped host-side), never a credential.
 */
export interface DetachedRemote {
  /** #852: the tab record's yes or no of full access; the tab made from the card starts with it. */
  fullAccessGiven?: boolean
  /** The CCC session id the detached remote was running under. Reused verbatim
   *  on resume so the tmux target `ccc-<sessionId>` matches again. */
  sessionId: string
  /** The saved config this remote was launched from (`config.id`). Primary key
   *  for the manual-launch match; host/user/remotePath is the fallback. */
  configId?: string
  host: string
  username: string
  remotePath: string
  /** SSH port at detach time (#54). With host/user/path/runtime it is the
   *  recorded DESTINATION every lookup verifies against the saved config before
   *  offering a reattach: a config-id match whose destination has since been
   *  edited away is an orphan of that edit, never a retarget. Absent on entries
   *  written before this field existed; those are matched on host/user/path as
   *  before (see shared/detached-destination.ts). */
  port?: number
  /** The runtime the session ran under at detach time (#54), recorded
   *  normalised: `{ type: 'host' }` for a plain host session, else the container
   *  runtime (a legacy docker post-command is recorded as the container it
   *  names). Absent on pre-#54 entries. */
  runtime?: SshRuntime
  /** Multiplexer holding the session alive: 'tmux' for a session an earlier
   *  version kept under tmux (or an Under tmux tab left running; psmux is the
   *  Windows-only path and is NOT wired yet — the field is recorded for it); 'helper' for an SSH Persistent session the session
   *  helper keeps until it is ended (2.1.3-beta.19 section 1.2), with `did`. */
  mux: 'tmux' | 'psmux' | 'helper'
  /** With mux 'helper': the device id of the machine whose helper keeps it. */
  did?: string
  /** 2.1.3-beta.43: on a card of a tab whose assistant this version does not have, the id the tab named. Such a card is offered under its
   *  own config only, while that config names the same one; never by its destination alone (another config there may be another assistant's). */
  assistant?: string
  /** Remote Claude account (oauthAccount.emailAddress), when known. Descriptor. */
  accountEmail?: string
  /** Display label at detach time (customName || config label). */
  label: string
  /** Epoch ms the remote was left running, for the "left running Xm ago" copy. */
  detachedAt: number
  /**
   * 2.1.3-beta.42 (REACH41 PR 5), with mux 'helper' only: the conversation the session was on and its folder there, stamped by main at
   * the save (session-resume-enrich.ts, the same checks as a tab's: a conversation id and a folder). An Ended card (its session is
   * over on the machine) is pressed to carry on that conversation in a new session. Absent on entries written before, and on a card
   * main knows no conversation of (the card then starts afresh when pressed).
   */
  resumeUuid?: string
  resumeCwd?: string
}

export interface SessionState {
  sessions: SavedSession[]
  activeSessionId: string | null
  savedAt: number
  /** Set by main only: main's clock just before it last
   *  read the transcript binder for every tab's resume target in this file.
   *  Stamped at every write main makes (a save of the tab list, a save on a
   *  move, an exit flush), not only at a save of the tab list as savedAt is,
   *  so it says what the file's targets already reflect. A tab's conversation
   *  record counts as newer than the file only when it is later than this
   *  (and than savedAt, should that be later; session-restore-newest.ts). A
   *  refused or failed write leaves the time on disk as it was. Absent on
   *  files written before #466; those compare with savedAt. The renderer
   *  never sends it (buildSessionState makes a new object). */
  resumeTargetsAt?: number
  /** SSH Persistent (Phase 1): remotes left running for a later reattach. Absent
   *  on files written before this feature; round-trips untouched through the
   *  main-side save/load (only `sessions` is migrated). */
  detachedRemotes?: DetachedRemote[]
  /** P3.6: Codex conversations whose claim was not certain (two new sessions
   *  in one folder), written by main at every save and read back by main at
   *  load, so a Switch account never carries one after a relaunch either. */
  codexUncertainConversations?: string[]
  /** P3.7: each conversation's running time (main's
   *  conversation-running-time.ts), written by main at every save and read
   *  back by main at load, schema-checked, so a session's Duration carries on
   *  across a relaunch. `gaps`: spans whose completed turns are not in `ms`
   *  yet (the next run counts them); `gapMs` (P3.16): the part of those
   *  turns a run had counted. */
  conversationRunningTimes?: Array<{ id: string; ms: number; until: number; gaps?: Array<{ from: number; to: number }>; gapMs?: number }>
  /** Written only by Save sessions on the update dialog,
   *  with the version that saved it. A start of a NEWER version reopens such
   *  a set with no Resume sessions window and no account question
   *  (session-persistence.ts restoreOfferAtStart); the start that reads it
   *  writes the set back without it at once (dropUpdateMarkOnDisk), so a
   *  later start asks as before. Main round-trips it untouched, as it does
   *  detachedRemotes. */
  savedForUpdate?: { fromVersion: string }
}

/**
 * SSH Persistent — liveness result for a set of candidate detached remotes.
 *
 * What main's list of the session helper's kept sessions on a machine answers (remoteHelperLiveness, read by the update's handover; the
 * window's own `ssh:checkDetachedLive` door is gone, 2.1.3-beta.42, REACH41 PR 5). A candidate the helper does not keep (a session an earlier build left
 * under tmux) is never asked after: it comes back in `liveSessionIds` of a
 * verified answer unchecked, and a question with none the helper keeps is
 * 'unverified' (2.1.3-beta.40, lane LEG39, PR 6). `outcome`:
 *   - 'verified'   — the host answered; `liveSessionIds` are the candidates that
 *                    are alive (or, for a session left under tmux, not asked
 *                    after). Any queried id NOT in the list is confirmed DEAD.
 *   - 'unverified' — the host could not be reached / auth failed / no completion
 *                    sentinel came back. Distinct from "dead": the caller FAILS
 *                    OPEN (still offers, marked "couldn't verify"), because a
 *                    reattach self-heals if the remote really is gone.
 */
export interface DetachedRemoteLiveness {
  outcome: 'verified' | 'unverified'
  liveSessionIds: string[]
}

/**
 * What ending an SSH remote session did (`ssh:endRemote`):
 *   - 'completed'            the End exec ran to the end.
 *   - 'failed'               it could not connect, or timed out.
 *   - 'no-target'            main had no connection for the session.
 *   - 'container-needs-sudo' the host tmux session and the session's files on
 *                            the host were ended, but Claude may still be
 *                            running inside a rootful container: sudo could
 *                            not run the container engine without a password,
 *                            and End holds none (none was saved in the
 *                            config when the session started). The
 *                            in-container kill was still attempted with
 *                            `sudo -n` (which never prompts), so it may have
 *                            worked where sudo allows that exec without a
 *                            password; hence "may".
 */
export type SshEndRemoteOutcome = 'completed' | 'failed' | 'no-target' | 'container-needs-sudo'

/** The `ssh:endRemote` result. `container` is set only with
 *  'container-needs-sudo': where Claude may still be running (the engine and
 *  container name the End path validated, and the SSH host it dialled). The
 *  host is display-only, never part of a command; the renderer's reader
 *  (readSshEndRemoteResult) leaves it out when it cannot be shown as one plain
 *  token, and the notice then says "the SSH host". */
export interface SshEndRemoteResult {
  outcome: SshEndRemoteOutcome
  container?: { engine: 'docker' | 'podman'; name: string; host?: string }
}

// ── Statusline ──

export interface RateLimitExtra {
  enabled: boolean
  utilization: number
  usedUsd: number
  limitUsd: number
}

/** Why a tab through the session helper names no account (2.1.3-beta.19
 *  section 3): Claude Code on its machine names none in the field the app
 *  reads (`no-account`), or that read did not answer (`not-read`), or at an
 *  attach it names another account than the kept session was launched on
 *  (`other-account`, 2.1.3-beta.42). */
export type RemoteAccountNotShown = 'no-account' | 'not-read' | 'other-account'
export const REMOTE_ACCOUNT_NOT_SHOWN: readonly RemoteAccountNotShown[] = ['no-account', 'not-read', 'other-account']

/** Why such a tab shows no per-model weekly bars or extra usage: its machine
 *  uses its own sign-in, which this computer does not hold, or its provider
 *  gives no usage source (`own-sign-in`); or this computer holds the account
 *  and has no usage reading of it to show (`no-reading`: none that answered,
 *  or, from a source whose stale readings are not shown (Codex's), one marked
 *  stale). */
export type RemoteUsageNotShown = 'own-sign-in' | 'no-reading'

export interface StatuslineData {
  sessionId: string
  model?: string
  // Codex: reasoning effort label (e.g. "xhigh"), surfaced alongside model in the
  // ContextBar. Always undefined for Claude sessions.
  reasoningEffort?: string
  /** #881: while `reasoningEffort` is a mode that takes the level's place (Codex's Persistent), the level of the
   *  conversation's last turn outside it, from its record. */
  reasoningEffortBefore?: string
  // Claude: live reasoning effort from the statusline payload (effort.level),
  // reflects mid-session /effort changes. Maps to session.effortLevel.
  effortLevel?: string
  // Claude: live Fast Mode flag from the statusline payload (fast_mode), reflects
  // mid-session /fast toggles. Per-session and verified to flip true<->false.
  // Maps to session.fastMode; drives the sidebar card's ⚡ bolt.
  fastMode?: boolean
  contextUsedPercent?: number
  contextRemainingPercent?: number
  contextWindowSize?: number
  inputTokens?: number
  outputTokens?: number
  costUsd?: number
  totalDurationMs?: number
  linesAdded?: number
  linesRemoved?: number
  rateLimitCurrent?: number
  rateLimitCurrentResets?: string
  rateLimitWeekly?: number
  rateLimitWeeklyResets?: string
  rateLimitExtra?: RateLimitExtra
  /** Dynamic usage buckets discovered from the API's self-describing limits[]
   *  array (session + weekly incl. per-model like Fable). Present when the CLI
   *  returns limits[]; the strip renders one bar per bucket (minus the user's
   *  hidden set). Legacy rateLimit* fields stay for older CLIs + the footer. */
  usageBuckets?: import('./usage-types').UsageBucket[]
  /** Main's mark on a status whose own windows (rateLimitCurrent,
   *  rateLimitWeekly) were read at a time that is not known: a status of a
   *  tab through the session helper that the machine kept and sent again
   *  (the first after an attach, or after a link that came back), or a
   *  default limit that carries no time. The strip draws them muted with no
   *  age (usage-labels.ts withWindowTime) and, for a tab through the helper,
   *  nothing files them (session-signals/helper-status.ts). Main's own:
   *  dropped from every payload a host or a file sends (status-post.ts). */
  windowsTimeUnknown?: boolean
  /** #852: the resume list on this computer says this run's pick may have had full access; the tab keeps it. Main's own. */
  fullAccessGiven?: true
  /** When the extra usage in `rateLimitExtra` was read (epoch ms, this
   *  computer's clock), where it is not as current as the status that carries
   *  it: the time of the reading a tab through the session helper takes it
   *  from, or of the status a local tab's last read came with. Main's own:
   *  dropped from every payload a host or a file sends (status-post.ts). */
  rateLimitExtraAt?: number
  /** When the status's own windows (rateLimitCurrent, rateLimitWeekly) were
   *  reported, epoch ms: the time of the event that carried them (Codex: the
   *  rollout's token_count of the default limit they come from), so a figure
   *  from an idle session can be told apart from a fresh one. It is the
   *  last resort for a window with no time of its own (usage-labels.ts
   *  withWindowTime): every bucket a builder makes carries its own. */
  rateLimitsAt?: number
  /** Sent once when nothing will report this session's allowance: 'no-reading'
   *  (Codex: no rollout was claimed within 30 s). D3 of the usage UX. */
  usageUnavailable?: 'no-reading'
  /** CXF38 part 2 (2.1.3-beta.38): a report of the account's allowance
   *  arrived (Codex: a token_count of this account, or a status from another
   *  machine with a count and no window), so a window it left out is not
   *  coming: the strip ends its waiting meters (the credits alone, or not
   *  reported once). Set by main's Codex mappings (telemetry.ts
   *  withAllowance, remote-status.ts). A scalar, so the sentinel path keeps
   *  it from any payload: a host can set it on its own tab, where it only
   *  ends the waiting meters, as its own status line's figures could. The
   *  strip reads it only on a Codex session (SessionStatusStrip.tsx
   *  accountReported). */
  allowanceReported?: boolean
  /** CXF38 part 2: the account-wide report's credits count (ADR-023: a
   *  count, never money): the three validated fields, or null when the
   *  report gives none to show. Main's own: set only on a local Codex
   *  session's updates (telemetry.ts withAllowance), which reach the window
   *  directly; a nested object, so the sentinel path's shape filter
   *  (session-signals/status-post.ts sanitiseStatusPayload) drops it from every
   *  payload a host, a helper's frame or a file sends. The renderer copies
   *  it only through its validator (usage-parts.tsx allowanceCreditsOf). */
  allowanceCredits?: import('./usage-types').AllowanceCredits | null
  /** 2.1.3-beta.19 section 3: a tab through the session
   *  helper on another machine whose account is not named, and why (the
   *  header's account pill says so). Set by main for such a tab alone, from
   *  its start's account read (session-signals/helper-status.ts setHelperAccount); the
   *  sanitiser drops it from every other payload. */
  remoteAccountNotShown?: RemoteAccountNotShown
  /** 2.1.3-beta.19 section 3: such a tab's per-model weekly bars and extra
   *  usage are not shown, and why (the strip says "not available" with it).
   *  Set and dropped as `remoteAccountNotShown` is. */
  remoteUsageNotShown?: RemoteUsageNotShown
  /** 2.1.3-beta.42 (PARI42 PR 8): such a tab runs on its account's own folder on its machine, or on the machine's own sign-in
   *  (the start's binding, so the header judges its sign-in as main does). Set and dropped as `remoteAccountNotShown` is. */
  remoteAccountBinding?: 'own' | 'folder'
  /** 2.1.3-beta.44: main's word that the start runs on the account's setup token (an attach: its launch did). */
  remoteTokenSignIn?: boolean
  /** 2.1.3-beta.42 (PARI42 PR 8, D15): how the CLI on a tab's machine is signed in (main's own read): an API key has no limits. */
  remoteSignInMethod?: 'apiKey' | 'account'
  /** Active-account email surfaced by the bridge script. Renderer displays it left of the model name. */
  accountEmail?: string
  /** Pre-computed by main process via `colourForEmail()` as an identity-palette KEY;
   *  the renderer resolves it to a theme hex via resolveIdentityColor(). */
  accountColour?: IdentityColorKey
  /** Logs v2 (Task 8): Claude Code's live `transcript_path` for this session,
   *  surfaced by the bridge script. Consumed in main (the status fan-out, session-signals/status.ts
   *  -> transcript binder) as a continuous, exact discovery source; the renderer
   *  ignores it. */
  transcriptPath?: string
  /** Sentinel Trigger A: raw model id (data.model?.id) from the bridge script.
   *  `model` above is display-name-preferring; this field is id-first for
   *  accurate registry matching. The renderer reads it only to tell when a
   *  session's model changes, which starts its auto-compact level again
   *  (components/terminal/autoCompactLevel.ts). */
  modelId?: string
  /** 2.1.3-beta.34 (lane NS): Claude Code's own name for the session
   *  (`session_name`: the name set with `--name` or `/rename`, else its
   *  generated title; absent while it has neither). The app hands every
   *  launch the tab's name, so a change here is a `/rename` in the session,
   *  which the renderer gives the tab (renderer/lib/sessionNamePickup.ts). */
  sessionName?: string
  /** 2.1.3-beta.34 (lane NS, review findings 1 and 3): the conversation a
   *  status of a tab on another machine is from (Claude Code's `session_id`
   *  there: through the session helper, in its own UUID shape, and on the usual
   *  SSH path, from the status line shims), which carries no transcript path;
   *  and (#881) the conversation a Codex session's status is of, here or there.
   *  A key for one conversation only (sessionNamePickup.ts, and the level
   *  before Persistent); never a route. */
  conversationId?: string
  /** 2.1.3-beta.35 (CXSB, Part 3): the sandbox screen the session's program
   *  shows, set by main alone from its own reading of the run's screen (the
   *  sentinel path drops every object a payload names): its setup under way,
   *  its failure, or its menu, or its words that a command could not run in
   *  its sandbox (MXC, for the rest of the run), and since when (ms); null:
   *  none any more. */
  sandboxState?: SessionSandboxState | null
  /** 2.1.3-beta.42 (#847): what the session's own record says it may do. Main's own, from the provider's reading: a payload
   *  cannot set it (the status sanitiser drops every object it names). Absent: nothing new to say. */
  rights?: RunRightsReport
  /** 2.1.3-beta.42 (#847): the version of the program this run was started with, as main resolved it for the launch; null:
   *  not known. Main's own; never a payload's. */
  cliVersion?: string | null
}

/** What a run may do, in the app's words (2.1.3-beta.42, #847), as the session's own record says it. `sandbox`: what its
 *  commands may write (`none`: no sandbox holds them). `asks`: whether it asks before it acts. `reviewer`: who answers
 *  (`assistant`: the program's own reviewer). `wider`: the network, or writing outside the project folder and the temporary
 *  folders. `plan`: the program's own Plan mode. Anything not known is `other`. */
export interface RunRights {
  sandbox: 'read-only' | 'workspace' | 'none' | 'other'
  asks: 'on-request' | 'never' | 'other'
  reviewer: 'user' | 'assistant' | 'other'
  wider?: true
  plan?: true
}

/** The rights a session's record says now: `turn` those of the running turn (absent: none runs, or not known) and `conv` those
 *  of the conversation, which the next turn takes. `unknown`: part of the record was not read and the running turn has not
 *  been read since, so the mode is not known; `conv` may stand beside it and is not what runs. All absent: the run has
 *  written none yet. */
export interface RunRightsReport {
  turn?: RunRights
  conv?: RunRights
  unknown?: true
}

/** A session's sandbox screen (StatuslineData.sandboxState). */
export interface SessionSandboxState {
  kind: 'setup-running' | 'setup-failed' | 'setup-menu' | 'mxc-unavailable'
  since: number
}

/**
 * Where a session's auto-compact level lies, from its status line updates so
 * far: worked out in the renderer by
 * components/terminal/autoCompactLevel.ts and kept on the session's record
 * (sessionStore's `autoCompactBounds`). Here beside StatuslineData, the
 * updates it comes from, so the store need not import a component module.
 */
export interface AutoCompactBounds {
  /** The lowest level the updates allow, in tokens; 0 when only shares of 100 have come. */
  low: number
  /** The highest level the updates allow, in tokens. */
  high: number
  /** The window the updates were measured in: a new window starts again. */
  window: number
  /** The model the updates were for (its id, else its name): a new model starts again. */
  model?: string
}

// ── Agent Templates ──

// ── Cloud Agents ──

export type CloudAgentStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

export interface CloudAgent {
  id: string
  name: string
  description: string
  status: CloudAgentStatus
  createdAt: number
  updatedAt: number
  projectPath: string
  configId?: string
  /** Account profile this agent ran under (multi-account). Undefined = default/global account. */
  profileId?: string
  /** Resolved account email at dispatch time. Drives the card label + account filter. */
  accountEmail?: string
  /** The assistant this agent runs on (WP2 PR 4, P4.5, row 57). Absent on
   *  every agent saved before PR 4, all of which ran Claude Code, so the field
   *  is optional rather than defaulted and readers MUST treat undefined as
   *  'claude'. */
  provider?: ProviderId
  /** A Codex agent's account (P4.5): the opaque registry id (`acct-`) of the
   *  account its launch was prepared on, never a path or a credential. A
   *  Claude Code agent names its account by `profileId`. A launch
   *  acknowledgement is never stored. */
  providerAccountId?: string
  /** A Codex agent's model and effort, from the config it was started from,
   *  kept so a Retry runs as the first run did. */
  codexOptions?: CloudAgentCodexOptions
  output: string
  cost?: number
  duration?: number
  tokenUsage?: { inputTokens: number; outputTokens: number }
  error?: string
}

/** A Codex agent's model and reasoning effort (P4.5): its config's, as an
 *  interactive launch of that config passes them. */
export type CloudAgentCodexOptions = Pick<CodexOptions, 'model' | 'reasoningEffort'>

/** What the New agent dialog sends (`cloudAgent:dispatch`, P4.5), held in
 *  main to a strict schema (ipc/cloud-agent-handlers.ts): the provider, and
 *  only that provider's own fields. */
export interface CloudAgentDispatchParams {
  name: string
  description: string
  projectPath: string
  configId?: string
  /** Absent means Claude Code. */
  provider?: ProviderId
  /** Claude Code: the account profile. */
  profileId?: string
  /** Claude Code: a pinned CLI version. */
  legacyVersion?: { enabled: boolean; version: string }
  /** Per run, never kept: Claude Code skips its permission prompts; a Codex
   *  agent runs as Codex's Auto preset (section 10, question 7, default A). */
  skipPermissions?: boolean
  /** Codex: the account (an `acct-` id); absent, the provider default. */
  providerAccountId?: string
  /** Codex: this one launch may use the named account's unverified sign-in. */
  acknowledgeRealmOnly?: true
  /** Codex: the config's model and effort. */
  codexOptions?: CloudAgentCodexOptions
}

/** A Retry's options (P4.5): this one retry may use the agent's unverified
 *  sign-in, confirmed just before it. Never stored. */
export interface CloudAgentRetryOptions {
  acknowledgeRealmOnly?: true
}

/** A dispatch or retry main did not take (P4.5): not from the app's window,
 *  or not a request it reads. Answered, never thrown; the page shows it. */
export interface CloudAgentRequestRejected {
  rejected: string
}

/** How an agent saved before cloud agents was retired reads in the Earlier
 *  agents list: as it ended, or `stopped` for every other state it was saved in
 *  (running, pending), because a quit ended it and nothing resumes it. */
export type EarlierAgentStatus = 'completed' | 'failed' | 'cancelled' | 'stopped'

/** One saved agent in the Earlier agents list (cloudAgent:list): what a reader
 *  needs to find it and read it, and nothing about where or as whom it ran. The
 *  output comes on request (cloudAgent:getOutput), for one agent. */
export interface EarlierAgentRow {
  id: string
  name: string
  /** What the agent was asked to do: the saved description. */
  prompt: string
  status: EarlierAgentStatus
  /** When it was last saved (ms), else when it was made. */
  at: number
  /** An output was saved: it is read on request, not carried here. */
  hasOutput: boolean
  /** The error it saved, when it saved one. */
  error?: string
}

// ── Insights ──

export interface InsightsRun {
  id: string
  timestamp: number
  status: 'running' | 'extracting_kpis' | 'complete' | 'failed'
  statusMessage?: string
  error?: string
  /** Account this run was generated for (multi-account). Undefined = default. */
  accountEmail?: string
  profileId?: string
  /** The assistant whose sessions this run reports on (WP2 PR 4, P4.7, row
   *  68). Absent on every run written before PR 4, all of them Claude Code's,
   *  so readers MUST treat undefined as 'claude'. */
  provider?: ProviderId
  /** Run completed but KPI extraction failed: report is viewable, no kpis.json. */
  kpisUnavailable?: boolean
  /**
   * The failure in `error` was an authentication failure — this account's sign-in
   * has expired and the fix is to log in again. Classified in main so the UI does
   * not string-match CLI messages, and so Insights can offer the re-auth action
   * instead of only reporting that something went wrong.
   */
  authFailed?: boolean
  /**
   * The profile's `refreshTokenExpiresAt` at the moment this run failed to
   * authenticate. Retirement of the warning requires the CURRENT expiry to be
   * strictly later than this — evidence only a real login produces, since copying
   * a credentials file preserves the value. Without it the warning retired on the
   * file's mtime, which credential reconciliation bumps with no login at all.
   */
  authFailedRefreshExpiry?: number
  /**
   * What kind of run this is. Absent means 'account' — every run written before
   * cross-account existed is a single-account run, so the field is optional
   * rather than defaulted, and readers MUST treat undefined as 'account'.
   * An 'aggregate' run has no profileId and no report.html: its only artifact is
   * a kpis.json holding CrossAccountInsights.
   */
  kind?: 'account' | 'aggregate'
  /** Aggregate only: the per-account run ids that fed the roll-up. */
  memberRunIds?: string[]
  /** Aggregate only: one row per targeted account, so a partial roll-up is legible. */
  members?: InsightsRunMember[]
}

/** One account's outcome inside a cross-account (aggregate) run. */
export interface InsightsRunMember {
  profileId?: string
  accountEmail?: string
  /** Display label captured at fan-out time (profile name, else email). */
  label?: string
  /** The per-account run this member produced. Absent until it starts. */
  runId?: string
  status: 'running' | 'complete' | 'failed'
  error?: string
  /** Completed without a kpis.json, so it is excluded from the roll-up. */
  kpisUnavailable?: boolean
  /** This account's sign-in has expired; the fix is to authenticate again. */
  authFailed?: boolean
}

export interface InsightsCatalogue {
  runs: InsightsRun[]
}

export interface KpiMetric {
  value: number
  label: string
  format?: 'number' | 'percent' | 'duration'
  goodDirection?: 'up' | 'down' | 'neutral'
}

export interface InsightsData {
  period?: { start?: string; end?: string; days?: number }
  summary?: {
    improvements?: string[]
    regressions?: string[]
    suggestions?: string[]
  }
  kpis?: Record<string, Record<string, KpiMetric>>
  lists?: Record<string, Array<{ name: string; count: number }>>
  [key: string]: any
}

/** Alias for backward compatibility */
export type KpiData = InsightsData

// -- WP2 PR 4 shared scaffold (S0; completion plan 9.3 item 1) --
//
// The shapes the PR 4 channels carry, landed before any lane starts. The
// handlers that produce and check them come with the phase each one serves.

/** Why the submit primitive did not deliver a text into a session's prompt
 *  (completion plan P4.1; P4.3 reuses it). What the primitive does before
 *  it reports one (a take-back, or no further key) is P4.1's rule.
 *  - `busy-timeout`: no ready, empty prompt within the wait's bound (a turn
 *    still running);
 *  - `prompt-on-screen`: a trust prompt, a setup menu or an approval form
 *    was on screen, before the write or on the re-read after it (with
 *    `typed`, after the text was written: see below);
 *  - `too-tall`: the text is visible but taller than the prompt at this
 *    pane size, so it cannot be confirmed on screen;
 *  - `not-drawn`: the text was never drawn within its bound;
 *  - `refused-text`: the text holds a control character or a character the
 *    prompt cannot take (outside the Basic Multilingual Plane);
 *  - `session-gone`: the session ended or was replaced meanwhile. */
export type SubmitNotDeliveredReason = 'busy-timeout' | 'prompt-on-screen' | 'too-tall' | 'not-drawn' | 'refused-text' | 'session-gone'

/** The submit primitive's answer: typed and submitted, confirmed on screen,
 *  or not delivered and why. `typed` (2.1.3-beta.37) says the text WAS written
 *  into the prompt before the answer, and not taken back, so it may still be
 *  there: the Codex composer door sets it on a `prompt-on-screen` answer given
 *  after the write (a question came up as the text was typed, before it was
 *  confirmed, or before the take-back), and on the take-back's own answer
 *  (`not-drawn` or `too-tall`) when a question came up as the text was taken
 *  back and the composer had not been read empty: the question may have taken
 *  the key. Absent for a question that was up for the whole wait, when
 *  nothing was written. A caller that writes the same text again later must
 *  not do so on `typed`: the agent could get it twice. */
export type SubmitTextResult = { delivered: true } | { delivered: false; reason: SubmitNotDeliveredReason; typed?: true; why?: SubmitNotSentWhy }

/** 2.1.3-beta.42 (#853): what was in the way of a text that was not sent, for
 *  a caller with a rule for a running turn: the CLI was working, something
 *  was already typed at its prompt, it was still starting, a list of its own
 *  was open, or its prompt was not on screen (#880). A question on screen is
 *  said by the reason (`prompt-on-screen`). */
export type SubmitNotSentWhy = 'working' | 'text-at-prompt' | 'starting' | 'list' | 'no-prompt'

/** 2.1.3-beta.25 plan phase 3, widened in 2.1.3-beta.42 (#847, #853): a
 *  control line of the CLI's own that the window asks main to type
 *  (pty:submitCommand): Compact, /model with or without a pick,
 *  /permissions. Main asks the session's package which lines it has
 *  (controlLine) and types no other text. */
export type CliBarCommand = '/compact' | '/model' | `/model ${string}` | '/permissions' | `/permissions ${string}` | '/persistent'

/** 2.1.3-beta.25 plan phase 3, fix round 1: why main could not type a Codex
 *  Plan mode launch's /plan (pty:planModeNote), here or on another machine
 *  (the note's words: planModeNote): its prompt did not come in time; the user
 *  typed, or a turn ran, first; a question of Codex's was up; its prompt could
 *  not be read; it was still starting (its MCP servers) each time; or it could
 *  not be sent. */
export type PlanModeWhy = 'timeout' | 'interrupted' | 'blocked' | 'unreadable' | 'starting' | 'not-sent'
export const PLAN_MODE_WHYS: readonly PlanModeWhy[] = ['timeout', 'interrupted', 'blocked', 'unreadable', 'starting', 'not-sent']

/** What a command bar prompt button's press did (pty:submitPrompt, #333):
 *  - `sent`: typed and submitted (on Codex, confirmed on screen first);
 *  - `typed`: typed with no Enter. With no reason, because the setting says
 *    so (Settings, Custom Commands, "Type it only"); with `refused-text`, a
 *    text Codex's prompt cannot take, typed for the user to check and send;
 *  - `dropped`: the same text pressed again for the session within 300 ms,
 *    so nothing was typed for the second press;
 *  - `not-sent`: not submitted, and why: on Codex the submit primitive's own
 *    reasons; `session-gone` also when the session had no terminal at the
 *    press, or it ended or was replaced before the Enter; `refused-text`
 *    when main refused the message before typing anything (empty, over the
 *    channel's cap, or on Codex over 8,000 code points). */
export type PromptButtonResult =
  | { outcome: 'sent' }
  | { outcome: 'typed'; reason?: 'refused-text' }
  | { outcome: 'dropped' }
  /** `typed` (2.1.3-beta.42, #853): the text was written before the answer,
   *  so it may already be at the session: no second send is offered. */
  | { outcome: 'not-sent'; reason: SubmitNotDeliveredReason; typed?: true }

/** Ask Conductor's one-line notices from main, drawn in the dock (P4.3):
 *  `removed` counts the characters taken out of a question before it was
 *  typed, because the prompt would have dropped them (question 6, default
 *  A); `not-delivered` says the question was not sent and why, and the dock
 *  keeps the question; `waiting` says it waits for the assistant (with
 *  `cancel` where it can still be taken back), and `sent` that a question
 *  once told as waiting went. `question`: which question it is about, where
 *  main knows the session is Ask Conductor's. */
export type AskConductorNotice =
  | { sessionId: string; kind: 'removed'; count: number; question?: string }
  | { sessionId: string; kind: 'not-delivered'; reason: SubmitNotDeliveredReason; typed?: true; question?: string }
  | { sessionId: string; kind: 'waiting'; question: string; cancel?: true }
  | { sessionId: string; kind: 'sent'; question: string }

/** A queued Agent Canvas marker the submit primitive could not deliver
 *  (P4.1), or a Claude Code marker dropped untyped
 *  (src/main/canvas/claude-marker-typing.ts: `session-gone` its run ended or
 *  there was none, `refused-text` refused as not well formed; never one still
 *  held past its bound, 2.1.3-beta.37): the line as the canvas filed it, so
 *  the canvas can show it on the review it belongs to. The primitive's
 *  busy-timeout and prompt-on-screen answers are not raised while the session
 *  lives either, in a session whose main agent's hook events have been heard:
 *  the marker is written again at the next Stop and the decision record says
 *  it waits. In a session that has sent none they are raised: nothing writes
 *  it again (2.1.3-beta.37). A prompt-on-screen answer given after the line
 *  was written (`typed`) is raised as not-drawn in either: the line may still
 *  be in the prompt, so nothing writes it again. */
export interface CanvasMarkerUndelivered {
  sessionId: string
  canvasId: string
  line: string
  reason: SubmitNotDeliveredReason
}

/** What main asks the renderer about a Claude Code session's prompt, for a
 *  canvas marker (src/main/canvas/claude-marker-typing.ts): 'probe' reads it
 *  and types nothing; 'type' types the line and its Enter (the line alone
 *  when the request says `enterApart`) only if it reads ready and empty
 *  then. ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): 'read' types nothing
 *  and answers how many image placeholders ("[Image #N]") the prompt shows,
 *  for the clipboard paste's placeholder read (its line is not read). */
export type ClaudeMarkerMode = 'probe' | 'type' | 'read'

/** One such request (main -> renderer, canvas:claudeMarkerAsk). */
export interface ClaudeMarkerAsk {
  requestId: string
  sessionId: string
  /** The marker's own id, the same on every request for it: a marker the
   *  renderer has already typed reads as typed again and is not typed twice
   *  (its answer may have arrived after main stopped waiting). */
  markerId: string
  mode: ClaudeMarkerMode
  /** The marker line, without its Enter. */
  line: string
  /** 2.1.3-beta.19 section 6.1: true for a tab through the session helper on
   *  its machine (RunScreenTyping.wholeWrites). A 'type' then types the line
   *  alone, and main types its Enter as its own write once the line has gone
   *  (providers/claude/run-screen.ts). Absent for every other session: the
   *  line and its Enter in one write, as before. A value that is not a
   *  boolean makes the request not well formed. */
  enterApart?: boolean
}

/** The renderer's answer (canvas:claudeMarkerAnswer). `ok`: for a probe, the
 *  prompt reads ready and empty (or the marker was already typed); for a
 *  type, the line was typed (now or before). `reason`: why not, in words, or
 *  CLAUDE_MARKER_REFUSED (src/shared/canvas-marker-line.ts) for a request
 *  that is not well formed, which no later read can change. */
export interface ClaudeMarkerAnswer {
  requestId: string
  /** A 'read' only (#882): auto mode's "Run anyway?" box stands above the prompt. */
  aboveComposer?: boolean
  ok: boolean
  reason?: string
  /** A 'read' only: the image placeholders the prompt shows, when the
   *  prompt box was found. A count, never the prompt's text. */
  images?: number
  /** A 'read' only (#880): the app may type here, though `ok` is false: the
   *  prompt's rows do not all read as Claude Code's (readClaudeForTyping). */
  takes?: boolean
  /** A 'read' only (#880): the prompt holds unsent text. */
  draft?: boolean
  /** A 'probe' not ok (#880): a running turn is what holds the line. */
  turn?: boolean
}

/** Whether a session's launch had the Agent Canvas and vision skills in its
 *  account's own skills folder (P4.1, question 5, answered C), where they
 *  reach every session of that account however it is started. `full`: all
 *  of them. `tools-only`: the tools came without the skills named in
 *  `skills`, and why, for the canvas page's one line:
 *  - `own-skill`: a skill or file of that name there is not the app's (in
 *    the user's own Codex folder, the user's own skill), which the app never
 *    replaces;
 *  - `skills-not-staged`: the skills could not be put in place (the folder
 *    or a skill folder is a link, a write failed, the app has no record of
 *    the folder to write into, or the account's folder is not one the app
 *    writes into). */
export type CanvasSessionGuidance =
  | { guidance: 'full' }
  | { guidance: 'tools-only'; reason: 'own-skill' | 'skills-not-staged'; skills: string[] }

/** One of a provider account's own log folders (P4.4, row 56): `log`, the
 *  account's log folder, where the sign-in log always lands; `log-dir`, the
 *  folder its settings name for the session log, when they name one. Kinds,
 *  never paths: main resolves the folder from the account id. */
export type AccountLogFolderKind = 'log' | 'log-dir'

/** The log folders a provider account has, by kind. */
export interface AccountLogFolders {
  accountId: string
  folders: AccountLogFolderKind[]
}

/** Showing one (the account's log folder opened; a log_dir revealed in the
 *  folder that holds it, never opened): refused for an unknown account, a
 *  kind the account does not have, or a folder main will not show (not a
 *  local directory, or a link or junction), and not found when the folder is
 *  not there. */
export type AccountLogFolderOpenResult =
  | { ok: true }
  | { ok: false; code: 'unknown-account' | 'not-set' | 'refused' | 'not-found' }

// ── Cross-account insights (aggregate runs) ──
// A cross-account roll-up keeps NUMBERS and PROSE strictly separate: every value
// in `comparison` is computed from the member runs' own kpis.json, and only the
// narrative fields (summary, highlights, crossAccount) come from the synthesis
// model. That way a roll-up can never report a metric the accounts didn't
// actually produce, and it still renders when the model pass fails.

/** One metric lined up across accounts. Values are copied, never derived. */
export interface CrossAccountComparisonRow {
  /** Metric key as it appears in each account's kpis.kpis[category]. */
  metricKey: string
  /** KPI category the metric came from (Volume, Outcomes, Friction, …). */
  category: string
  label: string
  format?: 'number' | 'percent' | 'duration'
  goodDirection?: 'up' | 'down' | 'neutral'
  values: Array<{ key: string; profileId?: string; accountEmail?: string; value: number }>
  /**
   * Sum across accounts — only present for `format: 'number'` (counts add up),
   * and only when the row is confirmed comparable and the accounts' reporting
   * windows are of similar length. Percentages and durations need weights we
   * don't have, so they get no total rather than a misleading average.
   */
  total?: number
  /**
   * Present when the accounts gave this same metricKey DIFFERENT wording — i.e.
   * they may not be measuring the same thing. Holds every distinct label seen.
   * A row carrying this is displayed by its raw key, uncoloured and untotalled:
   * the values are shown, the equivalence is not asserted.
   *
   * This is not hypothetical. Real data: both accounts report
   * `Outcomes.successRate`, one as "Fully Achieved Rate" (0.4231), the other as
   * "Mostly or Fully Achieved Rate" (0.787) — whose own fully-achieved rate is
   * 0.128, the worse of the two. Merging on key alone rendered the inverse of
   * the truth, in colour, as measured fact.
   */
  labelVariants?: string[]
  /** Present when accounts disagree on `format`; the row then carries none. */
  formatVariants?: Array<'number' | 'percent' | 'duration'>
  /**
   * True when accounts disagreed on `goodDirection`. The row then carries none,
   * so nothing is coloured — otherwise which account looks "good" would depend
   * on member ORDER, which is non-determinism in rendered output.
   */
  directionConflict?: boolean
}

export interface CrossAccountAccountSummary {
  /** Stable per-roll-up key (A1, A2, …). Used to match narrative back to accounts. */
  key: string
  runId: string
  profileId?: string
  accountEmail?: string
  label: string
  period?: { start?: string; end?: string; days?: number }
  /**
   * Calendar days from period.start to period.end inclusive, computed here.
   * NOT period.days — the extraction model emits ACTIVE days there (measured:
   * a 23-day span reported as `days: 10`), so period.days cannot be used to
   * judge whether two accounts cover comparable windows.
   */
  spanDays?: number
  /** Top 3 per ranked list (tools, languages, goals). Often the only place an
   *  account-unique behaviour shows up at all, so it is carried, not dropped. */
  topLists?: Record<string, Array<{ name: string; count: number }>>
  /** Model-written bullets about this account. Absent in a deterministic roll-up. */
  highlights?: string[]
}

/** Metrics only ONE account reported. No comparison row exists for these (there
 *  is nothing to compare against), but "only A2 uses subagents at all" can be the
 *  most useful sentence in the report, so they are kept and shown. */
export interface CrossAccountUniqueMetric {
  key: string
  category: string
  metricKey: string
  label: string
  value: number
  format?: 'number' | 'percent' | 'duration'
}

export interface CrossAccountInsights extends InsightsData {
  /** 'ai' = the synthesis pass wrote the prose; 'deterministic' = it failed, numbers only. */
  synthesis: 'ai' | 'deterministic'
  accounts: CrossAccountAccountSummary[]
  comparison: CrossAccountComparisonRow[]
  /** Single-account metrics, kept out of `comparison` but not thrown away. */
  uniqueMetrics: CrossAccountUniqueMetric[]
  /**
   * False when the accounts' reporting windows differ materially in length, in
   * which case no row carries a `total`: summing a 23-day count with a 35-day
   * count produces a number that means nothing.
   */
  windowsComparable: boolean
  crossAccount?: {
    observations?: string[]
    recommendations?: string[]
  }
}

// ── Tokenomics ──

// -- Codex Review (P6) --

export interface CodexReviewRateLimitWindow {
  /** 0 to 1 (e.g. 0.59 == 59% used). */
  usedPercent: number
  /** Unix seconds when the 5h window resets. */
  resetsAt: number
  /** Plan tier from the most recent token_count event (e.g. "plus", "pro"). */
  planType: string
}

export interface CodexReviewUsageRecord {
  /** CCC session id (the Claude session that called the tool). */
  sessionId: string
  /** Number of successful codex_review calls so far in this session. */
  reviewCount: number
  /** Sum of input tokens across all reviews in this session. */
  totalInputTokens: number
  /** Sum of output tokens across all reviews in this session. */
  totalOutputTokens: number
  /** State of the reviewer account's 5-hour window after the most recent review.
   *  Null if no review has produced a token_count event yet. */
  lastRateLimitWindow: CodexReviewRateLimitWindow | null
  /** Unix ms of the last review's completion time. */
  lastReviewAt: number
}

/** Disk-persisted aggregate keyed by ISO date (YYYY-MM-DD).
 *  Lives at <resourcesDir>/tokenomics/codex-review-by-day.json. */
export interface CodexReviewDailyShard {
  /** ISO date string (YYYY-MM-DD, local time) -> aggregate for that day. */
  byDay: Record<string, {
    reviewCount: number
    totalInputTokens: number
    totalOutputTokens: number
  }>
  lastUpdated: number  // unix ms
}

// ── Tokenomics v2 (worker-backed) cross-process contract ──
/** An assistant's id, as usage is stored under it: one the app has, or one a
 *  build that had it stored. */
export type TkProvider = string

/** Tokens by kind, and their sum (2.1.3-beta.4). Every model is counted,
 *  priced or not: a token count needs no price. */
export interface TkTokenTotals { input: number; output: number; cacheRead: number; cacheWrite: number; total: number }

/** The headline figures; costs cover models with a price only (MP11).
 *  The token figures (2.1.3-beta.4) cover the same windows and filters as
 *  the costs beside them, and every model. */
export interface TkKpis {
  lifeToDateCostUsd: number
  last7dCostUsd: number
  prev7dCostUsd: number
  cacheEfficiencyPct: number
  cacheSavingsUsd: number
  lifeToDateTokens: TkTokenTotals
  last7dTokens: TkTokenTotals
}

/** One day of the daily series. The costs are of priced models only, and
 *  `byProvider` splits them (MP11); the tokens are of every model, and
 *  `tokensByProvider` splits their total the same way (2.1.3-beta.4). */
export interface TkDailyPoint {
  day: string
  costUsd: number
  byProvider: Record<string, number>
  tokens: TkTokenTotals
  tokensByProvider: Record<string, number>
}

export interface TkSummary {
  /** 2.1.3-beta.44: the figures hold usage of another machine. */
  machines?: boolean
  kpis: TkKpis
  /** Usage track MP11: the same figures for each provider. */
  kpisByProvider: Record<string, TkKpis>
  dailySeries: TkDailyPoint[]
  /** `costUsd` is null for a model with no price (MP11), never 0. */
  modelSplit: Array<{ model: string; costUsd: number | null; tokens: number }>
  /** MP11: the models in these figures that have no price, with their
   *  provider and tokens; their cost is in no figure. */
  unpriced: Array<{ model: string; provider: TkProvider; tokens: number }>
  cacheSplit: { inputUsd: number; outputUsd: number; cacheReadUsd: number; cacheCreateUsd: number }
  /** `costUsd` is null for a config whose usage has no price (MP11). */
  costByConfig: Array<{ configId: string | null; label: string; costUsd: number | null; sessions: number }>
  heatmap: Array<{ bucket: number; tokens: number }>
}

export interface TkSessionRow {
  sessionId: string
  /** 2.1.3-beta.44: what the session is asked for by, where that is not its id (one of another machine). */
  key?: string
  provider: TkProvider
  configId: string | null
  configLabel: string
  model: string
  /** Null when none of its models has a price (usage track MP11). */
  costUsd: number | null
  /** Tokens of its models that have no price (MP11); 0 when all are priced. */
  unpricedTokens: number
  inTok: number
  outTok: number
  cacheReadTok: number
  cacheCreateTok: number
  msgCount: number
  lastTs: number
  /** Whose session (usage track MP9): '' not recorded, `codex:external` this
   *  computer's own Codex sign-in, `<provider>:<accountId>` a managed account. */
  accountKey: string
}

export interface TkSessionsPage {
  rows: TkSessionRow[]
  nextCursor: { lastTs: number; sessionId: string } | null
}

export interface TkSessionDetail extends TkSessionRow {
  firstTs: number
  projectDir: string
  byModel: Array<{ model: string; costUsd: number | null; inTok: number; outTok: number; cacheReadTok: number; cacheCreateTok: number; msgCount: number }>
}

export interface TkIndexStatus {
  firstIndexComplete: boolean
  indexing: boolean
  filesDone: number
  filesTotal: number
  eventsTotal: number
  lastIndexAt: number | null
  /** Files the index could not open or read at all. They do not hold the index
   *  back — one unreadable file used to leave it unfinished forever — so this is
   *  how the user learns something is missing. */
  filesFailed?: number
  /** Non-null when the worker reported a fatal/uncorrelated error (e.g. a failed
   *  DB open). The renderer surfaces this instead of an endless 'indexing' state. */
  error?: string | null
  /** Usage track MP9: the one-off attribution of stored history to accounts,
   *  while it runs (re-reading the Codex history, then rebuilding the rollups).
   *  Totals are whole throughout; the split by provider and account is not. */
  accountReread?: TkAccountReread | null
  /** True when Tokenomics is switched off in Settings (2.1.3-beta.4): no
   *  worker runs, nothing is read, and what was recorded before is kept. */
  off?: boolean
}

/** The answer to the Tokenomics page's Rescan (2.1.3-beta.4): started, or
 *  why not (switched off in Settings, or its worker is not running). */
export type TkRescanResult = { ok: true } | { ok: false; reason: 'off' | 'not-running' }

export interface TkAccountReread {
  stage: 'reread' | 'rebuild'
  done: number
  total: number
  /** Stage 1 before its files are counted: the list is being made, or the
   *  account folders are not named yet. */
  counting?: boolean
}
/** An account present in the stored usage (usage track MP9). */
export interface TkAccountPresent { provider: TkProvider; accountKey: string }

/** `provider` and `accountKey` (usage track MP9): only that provider's, or that
 *  account's, usage; `accountKey: ''` is the usage not recorded to any account. */
export interface TkSummaryFilter { configId?: string | null; from?: number; to?: number; model?: string; provider?: TkProvider; accountKey?: string }
export interface TkSessionsQuery extends TkSummaryFilter { search?: string; cursor?: { lastTs: number; sessionId: string } | null; limit?: number }
export interface TkIndexProgress { filesDone: number; filesTotal: number; eventsIngested: number; phase: string; accountReread?: TkAccountReread | null }
/** `drained`: every file that sweep visited was read to its end and none
 *  failed. A sweep finishing is NOT that — a multi-GB rollout takes tens of
 *  sweeps — so gate any "indexing finished" UI on `drained`. */
export interface TkIndexCompleteEvent { firstIndex: boolean; drained: boolean; filesFailed: number; eventsTotal: number }

// ── Notes ──

export interface NoteMetadata {
  id: string
  label: string
  color: string
  configId?: string
  createdAt: number
}

// ── Memory Visualiser ──

export interface MemoryFile {
  id: string
  name: string
  filename: string
  project: string
  projectDir: string
  type: 'user' | 'feedback' | 'project' | 'reference' | 'snapshot' | 'uncategorized'
  description: string
  size: number
  modified: number
  hasFrontmatter: boolean
  path: string
}

export interface MemoryProject {
  name: string
  projectDir: string
  fileCount: number
  totalSize: number
  lastModified: number
  types: Record<string, number>
  memoryMdLines?: number
}

export interface SchemaWarning {
  level: 'info' | 'warn' | 'error'
  message: string
  project?: string
  file?: string
}

export interface MemoryScanResult {
  projects: MemoryProject[]
  memories: MemoryFile[]
  warnings: SchemaWarning[]
  totalSize: number
  scannedAt: number
}
