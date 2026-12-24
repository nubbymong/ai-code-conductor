import { create } from 'zustand'
import type { ProviderId, CodexOptions, TerminalOptions, SshRuntime } from '../../shared/types'
import type { IdentityColorKey } from '../../shared/identity-colors'
import type { UsageSignInProblem } from '../../shared/usage-types'
import type { AutoCompactBounds } from '../../shared/types'
import type { CodexFooterReading } from '../../shared/codex-screen'
import type { ModelControl } from '../../shared/providers/model-control'
import type { ModeControl } from '../../shared/providers/mode-control'
import type { ModelRegistry } from '../../shared/model-registry'
import { sshAuthGiveUpMemory } from './sshAuthGiveUp'
import { forgetSwitchOrigin } from '../utils/switchOrigin'
import { reorderWithinScope, type DropPlace } from '../utils/reorderWithinScope'
import { useConfigStore } from './configStore'
import { sidebarSessionOrder } from '../lib/sessionOrder'

export type SessionStatus = 'idle' | 'working' | 'complete' | 'error' | 'disconnected'

/** 2.1.3-beta.38 (lane PICKM38; ADR-053): a harness's model and effort
 *  control written over this record, a pick saved as a change of it: the type
 *  each harness's package gives its member, and the one the status strip reads
 *  it as (the provider core holds it with its record left open). */
export type SessionModelControl = ModelControl<ModelRegistry, Session, Partial<Session>>

/** 2.1.3-beta.42 (#847): a harness's mode control written over this record, as SessionModelControl is. */
export type SessionModeControl = ModeControl<Session, Partial<Session>>
export type SessionType = 'local' | 'ssh'
export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode'

export interface SSHConfig {
  host: string
  port: number
  username: string
  remotePath: string
  hasPassword?: boolean
  postCommand?: string
  hasSudoPassword?: boolean
  dockerContainer?: string  // Docker container name (enables docker cp for screenshots)
  containerRef?: string     // 2.1.3-beta.39: a container under the config's machine (SshConfig.containerRef)
  runtime?: SshRuntime      // item e: structured container runtime
  detachable?: boolean      // item 1: "Detachable" persistent tmux session (default ON; only false disables)
  remoteOs?: 'auto' | 'unix' | 'windows'  // item 3: remote OS (windows = prototype Windows setup path)
}

export interface Session {
  id: string
  configId?: string
  /** What this session IS, when that is not "a launched saved config".
   *  'ask' = the Ask Conductor help session: a real interactive Claude session
   *  in the staged help workspace, deliberately WITHOUT a saved config (it is
   *  not something the user filed, so it must not appear in Saved Configs).
   *  `configId === undefined` is NOT a marker for it -- the add-account login
   *  shell, the re-auth shell and a resumed project folder are all config-less
   *  too. Set once at creation; never changes. */
  kind?: 'ask'
  /** One-shot opening question for an Ask session. Rides `pty.spawn` into the
   *  spawn ENVIRONMENT as CCC_ASK_PROMPT (never into the command text), is
   *  cleared the moment the spawn is issued, and is NEVER persisted -- see the
   *  allowlist in session-persistence.ts. */
  askPrompt?: string
  /** The Logs page's "Start from this" (LOGS40): `askPrompt` is the opening text of a NEW conversation on the
   *  config, not a question to Ask Conductor. One-shot with it (TerminalView sends it as `startFrom` at the
   *  spawn, which is what lets main keep the text for a session that is not Ask), cleared with it, never
   *  persisted (the allowlist in session-persistence.ts). */
  startFrom?: true
  /** A tab the app opened for one job (commandTerminal: an install command
   *  the user confirmed). Never saved or restored with the session set, and
   *  its terminal-only command runs ONCE: consumed at the first spawn, so a
   *  Restart opens a plain shell instead of running it again unasked. Set once
   *  at creation; never changes. */
  transient?: boolean
  label: string
  /** User-assigned "work name" for this session, editable while it's open and
   *  persisted by id across restarts (until the session is closed in CCC).
   *  Display-only; renders in place of `label` when set. Empty/undefined =>
   *  fall back to the config-derived `label`. */
  customName?: string
  workingDirectory: string
  model: string
  color: string
  /** V2 identity colour: stable palette key. Authoritative over `color` at render time. */
  identityColorKey?: IdentityColorKey
  /** Pre-migration raw `color`, retained only when this record was migrated. */
  legacyColor?: string
  status: SessionStatus
  createdAt: number
  sessionType: SessionType
  shellOnly?: boolean  // Don't run Claude, just open a shell
  terminalOptions?: TerminalOptions  // Terminal-only command / args / secret / elevated
  partnerTerminalPath?: string  // Optional partner shell terminal path
  partnerElevated?: boolean     // Run partner terminal as admin (requires gsudo)
  sshConfig?: SSHConfig
  contextPercent?: number
  /** 2.1.3-beta.43 (#877): restored from a set saved for an app update in which this tab's card showed a status (SavedSession.hadStatus). */
  hadStatus?: boolean
  needsAttention?: boolean
  /** #861: what the mark is up for is a question nobody has answered yet, not a
   *  finished turn waiting for its next prompt: looking at the tab leaves it. */
  openQuestion?: boolean
  /** Session Watchdog (#235) live state, pushed from main via IPC.WATCHDOG_STATE.
   *  Absent = watchdog off / not running for this session (no indicator shown). */
  watchdog?: {
    status: string
    waitUntil: number | null
    gaveUp: boolean
    /** #605: which auto-retry checks are live for this session right now.
     *  Absent on states pushed by older main builds; treat as all-on. */
    checks?: { rateLimit: boolean; overload: boolean; safeguard: boolean }
    /** P3.10: checks this session's CLI has no patterns for (off, not switchable). */
    unavailable?: Array<'rateLimit' | 'overload' | 'safeguard'>
  }
  costUsd?: number
  modelName?: string
  // Codex: reasoning effort label (e.g. "xhigh"). Always undefined for Claude sessions.
  reasoningEffort?: string
  /** #881: while the level read is a mode in its place (Codex's Persistent),
   *  the conversation's level outside it, from its record (the statusline's).
   *  Goes with the run, which reads it again. */
  reasoningEffortBefore?: string
  /** #881: the conversation the levels before Persistent are of
   *  (`reasoningEffortBefore` and the footer's `before`). Goes with the run. */
  levelConversation?: string
  /** CXF38 (2.1.3-beta.38): the last reading of Codex's own footer on this
   *  run (its model, its level, its Plan mode), written by the status strip
   *  while the tab is shown and only when it changed; it holds while no
   *  footer shows and goes with the run (a Restart's newRunFields). Runtime
   *  only: never saved (session-persistence.ts is an allowlist). */
  codexFooter?: CodexFooterReading
  linesAdded?: number
  linesRemoved?: number
  contextWindowSize?: number
  inputTokens?: number
  /** Claude Code's auto-compact level for this run, in tokens, where it is
   *  below the window: the context share is of it, and the
   *  strip shows "tokens / level (window)". Set with the share, the tokens
   *  and the window as one reading (statusContextReading). */
  autoCompactLevel?: number
  /** Where the status line's updates so far put that level
   *  (components/terminal/autoCompactLevel.ts). Cleared by a Restart; never
   *  persisted. */
  autoCompactBounds?: AutoCompactBounds
  outputTokens?: number
  totalDurationMs?: number
  rateLimitCurrent?: number
  rateLimitCurrentResets?: string
  rateLimitWeekly?: number
  rateLimitWeeklyResets?: string
  rateLimitExtra?: {
    enabled: boolean
    utilization: number
    usedUsd: number
    limitUsd: number
  }
  /** When the extra usage above was read (epoch ms, this computer's clock):
   *  the strip says how old it is by the rule a window is told by
   *  (usage-labels.ts windowShown). Set with it; a Restart clears it. */
  rateLimitExtraAt?: number
  /** Dynamic usage buckets from the statusline bridge (limits[] discovery). */
  usageBuckets?: import('../../shared/usage-types').UsageBucket[]
  /** When the session's own 5-hour and weekly figures (rateLimitCurrent,
   *  rateLimitWeekly) were read (epoch ms, this computer's clock): the time of
   *  the status that carried them, or the time that status says its reading
   *  was made (rateLimitsAt), so the strip and the footer say how old a limit
   *  is (usage-labels.ts windowShown; PARI42 PR 2). The windows in
   *  `usageBuckets` carry their own times, set as they are stored. Runtime
   *  only; a Restart clears it. */
  usageReadAt?: number
  /** The session's own figures were read at a time that is not known (the
   *  status a machine kept, StatuslineData.windowsTimeUnknown): drawn muted
   *  with no age. Runtime only; a Restart clears it. */
  usageTimeUnknown?: boolean
  /** Nothing will report this session's allowance (D3; Codex: no rollout was
   *  claimed): the footer says so instead of a placeholder. */
  usageUnavailable?: 'no-reading'
  /** CXF38 part 2 (2.1.3-beta.38): the account's report arrived on this run
   *  (StatuslineData.allowanceReported): a window it left out is not coming,
   *  so the strip stops waiting for it. Runtime only (session-persistence.ts
   *  is an allowlist); a Restart's newRunFields clears it. */
  allowanceReported?: boolean
  /** CXF38 part 2: the account's credits count from that report, as the
   *  renderer's validator kept it (usage-parts.tsx allowanceCreditsOf); the
   *  strip draws it after the meters. Runtime only, cleared as above. */
  allowanceCredits?: import('../../shared/usage-types').AllowanceCredits
  /** 2.1.3-beta.19 section 3: a tab through the session
   *  helper whose account is not named, and why (the header's account pill).
   *  Main's own, set from the tab's start; never persisted. */
  remoteAccountNotShown?: import('../../shared/types').RemoteAccountNotShown
  /** Such a tab's per-model weekly bars and extra usage are not shown, and
   *  why (the strip says "not available"). Main's own; never persisted. */
  remoteUsageNotShown?: import('../../shared/types').RemoteUsageNotShown
  /** 2.1.3-beta.42 (PARI42 PR 8): such a tab's binding on its machine, its account's own folder or the machine's own sign-in
   *  (utils/accountChip.ts cliSignInOf reads it). Main's own; never persisted. */
  accountBinding?: 'own' | 'folder'
  /** 2.1.3-beta.42 (PARI42 PR 8, D15): how the CLI on the tab's machine is signed in, as main read it. */
  signInMethod?: 'apiKey' | 'account'
  /** 2.1.3-beta.35 (CXSB): the sandbox screen the session's program shows
   *  (main's own reading of its run; StatuslineData.sandboxState): its setup
   *  under way, its failure or its menu. The run's; never persisted. */
  sandboxState?: import('../../shared/types').SessionSandboxState
  /** Active-account email from the statusline bridge. Drives the coloured email chip.
   *  v1.5.9: no longer read by the renderer (the chip was removed). Field is kept so
   *  older saved state still hydrates without errors. */
  accountEmail?: string
  /** Identity-palette KEY computed in main via colourForEmail(); resolved to a theme hex at render.
   *  v1.5.9: also inert in the renderer for the same reason as `accountEmail`. */
  accountColour?: IdentityColorKey
  legacyVersion?: {                      // Pinned Claude CLI version
    enabled: boolean
    version: string
  }
  agentIds?: string[]                    // Agent template IDs for this session
  /** Per-session permission mode -> claude `--permission-mode`. '' / 'default' /
   *  undefined = no flag. Sourced from the config's claudeOptions at launch. */
  permissionMode?: string
  /** Advanced: extra CLI args appended verbatim to the claude launch command. */
  extraArgs?: string
  effortLevel?: EffortLevel
  /** True once a LIVE effort tick (statusline effort.level or the hooks effort
   *  gateway) has arrived for THIS session. The sidebar card gates its effort
   *  on this so a spawn-time / persisted / default-guess effortLevel never shows
   *  before real data confirms it. Never persisted -- a restored session starts
   *  with this unset and shows no pill until the first live tick. */
  effortLive?: boolean
  /** LIVE Fast Mode flag from the statusline payload (fast_mode). Set ONLY by the
   *  statusline subscription, never at spawn and never persisted, so the card's ⚡
   *  bolt shows iff a real tick reports fast_mode:true. Distinct from the removed
   *  config-time ClaudeOptions.fastMode toggle. */
  fastMode?: boolean
  disableAutoMemory?: boolean
  /** P6: Claude opts in to the codex_review MCP tool for this session.
   *  Mirrors disableAutoMemory in shape (sparse boolean) and lifecycle. */
  enableCodexReview?: boolean
  /** T16: per-session CCC indexing opt-out. DEFAULT-TRUE (undefined = on).
   *  Mirrors the ClaudeOptions.loggingEnabled field at spawn time. */
  loggingEnabled?: boolean
  machineName?: string
  // Provider discriminator + Codex sub-options (Claude options live in the
  // top-level legacy fields above for now; Codex spawns need this struct).
  provider?: ProviderId
  /** v1.5.19: account profile this session runs under (CLAUDE_CONFIG_DIR). */
  profileId?: string
  /** T8b (bug #5): exact conversation to resume on app-relaunch (uuid + the
   *  cwd it ran in). Round-trips through SavedSession; passed as the `resume`
   *  spawn option for a restored session. In-session restart/switch self-capture
   *  in main and do NOT use these. */
  resumeUuid?: string
  resumeCwd?: string
  /** True once this session's PTY has EXITED and nothing has respawned it.
   *  Set by TerminalView's exit subscription; cleared by forceRemount.
   *
   *  It exists because a session object outlives its process: main deletes the
   *  PTY and sends `pty:exit`, the renderer writes "[Process exited]" into the
   *  terminal, and the session stays in the list looking exactly like a live
   *  one. Anything that decides "there is already a session, write to it"
   *  therefore has to consult liveness -- see findAskSession, where writing to
   *  a dead PTY lost the user's question: main holds no write for a tab with
   *  no process.
   *
   *  Ephemeral, like effortLive/fastMode: NOT in session-persistence's field
   *  allowlist, so a restored session starts unset (it has no PTY yet either
   *  way, and the restore path spawns one). */
  ptyExited?: boolean
  /** Its last launch started nothing: main refused it (the provider off or
   *  not set up, no account to run on) or it ended before a process started.
   *  Such a tab is not a running session: it never counts as its config
   *  running (runningConfigCounts), so it blocks neither a launch nor a
   *  delete. Also set by the restore for a session whose provider cannot
   *  launch then (session-persistence), before its tab is first viewed.
   *  A Restart keeps it (useRestartSession). TerminalView clears it at its
   *  pre-spawn check once the launch passes the Multi Spawn rule, before the
   *  PTY starts; it is set again if that start ends with nothing started
   *  (settleOwnStart), and cleared when a PTY starts (markLive). Ephemeral,
   *  like ptyExited: not persisted. */
  neverStarted?: boolean
  /** A saved entry naming an assistant this version does not have, as it was read (2.1.3-beta.43): written back so, with only what this
   *  version can change over it (buildSessionState). */
  savedAsRead?: import('../types/electron').SavedSession
  /** 2.1.3-beta.24: how many times the partner
   *  terminal's own view was mounted again on its own, without the tab's
   *  (part of its key, PartnerTerminalPane): a partner terminal whose held
   *  terminal was lost starts again so, and the session's view, with its
   *  scrollback, stays as it is (utils/heldTerminalLost.ts). Ephemeral, like
   *  ptyExited: not persisted. */
  partnerGeneration?: number
  /** Command buttons v1 (ADR-040): the same count for this computer's partner
   *  terminal of a session on another machine (`<id>-partner-here`), which
   *  starts again on its own as the session's machine's does. Ephemeral: not
   *  persisted. */
  herePartnerGeneration?: number
  /** 2.1.3-beta.24: how many times the
   *  session terminal's own view was mounted again on its own, without the
   *  tab's (part of its key, utils/tabViewKeys.ts sessionViewKey): a session
   *  terminal whose held terminal was lost starts again so while its partner
   *  terminal runs on, and the tab (createdAt), the partner's view with its
   *  output, and the tab in front stay as they are (hooks/useRestartSession.ts
   *  remountSession `ownViewOnly`). Ephemeral, like ptyExited: not persisted. */
  sessionGeneration?: number
  /** True only for an in-progress add-account or re-auth login shell; drives
   *  the /login guidance banner, and asks main to start Claude Code in the
   *  tab (signInTabStartsClaude). Cleared once the account
   *  is detected. */
  needsLogin?: boolean
  /** Set beside needsLogin by a re-auth of an EXISTING account
   *  (useReauthAccount), so the banner speaks of signing that account in
   *  again rather than setting up a new one (signInBanner.ts). Ephemeral,
   *  like needsLogin: not persisted. */
  signInAgain?: boolean
  /** With signInAgain: the reason the Account usage card gave (a duplicate or
   *  wrong-account profile), so the banner names the account to choose.
   *  Ephemeral, like needsLogin. */
  signInProblem?: UsageSignInProblem
  /** #242 tier 5: true once this SSH session's flow state has reached
   *  `claude-running` at least once. Set by TerminalView's flow-state
   *  subscription, read at the NEXT spawn to compute SSHOptions.reconnect
   *  (drives `--continue` when no tmux persistence tier is in play).
   *  Mirrors effortLive/fastMode's lifecycle: never persisted (see
   *  session-persistence.ts's explicit field allowlist) -- a session
   *  restored after a full app relaunch starts with this unset, so its
   *  first post-relaunch spawn is correctly NOT treated as a reconnect.
   *  Survives an in-app Restart (forceRemount merges the live store record
   *  without clearing it), which is the actual respawn path this exists
   *  for. */
  sshReachedClaudeRunning?: boolean
  /** SSH tmux enhancement (item 8/9): true once main confirms this SSH
   *  session is running inside a tmux persistence wrapper (survives a dropped
   *  connection). Drives the persistence indicator + the distinct
   *  persistent-SSH icon. Renderer-only, never persisted -- re-established by
   *  main's ssh:sessionInfo push on each spawn. undefined = not yet known;
   *  false = SSH but non-persistent (bare launch). */
  sshTmuxPersistent?: boolean
  /** 2.1.3-beta.19 section 1.2: 'helper' once main says this SSH Persistent
   *  tab's session is kept by the session helper on its machine until it is
   *  ended (its flow state's `kept`), with that machine's device id. Saved
   *  (session-persistence.ts), so a restore or a crash keeps it: such a tab
   *  never starts on the usual SSH path, its close asks Leave running or End,
   *  and the restore's tmux probe leaves it out. */
  remoteVia?: 'helper'
  remoteDid?: string
  /** How the session helper holds this SSH
   *  tab's session, as main's flow state at its latest start said
   *  (utils/keptByHelper.ts noteHelperHold): `remoteAnchored`, from a
   *  connection kept open for it, on a machine whose logind ends a login's
   *  processes, so it ends with that connection; `remoteNotKept`, an SSH
   *  Persistent tab its machine does not keep (no re-attach). Run state,
   *  never saved; cleared by a start that says neither. */
  remoteAnchored?: true
  remoteNotKept?: true
  /** 2.1.3-beta.20 section 5: a sign-in tab (utils/hostSignIn.ts): the CLI's
   *  own sign-in for `profileId` on the machine its SSH config reaches,
   *  through the session helper (the spawn's remoteAccountSignIn). Always
   *  transient and shell-only, so it is never saved, switched or resumed. */
  remoteAccountSignIn?: true
  /** 2.1.3-beta.20 section 5: a Switch Account on a helper tab carries the
   *  conversation into the next start (its spawn's SSH `reconnect`, so the
   *  CLI continues it on the new account; projects is shared there). One
   *  start only: TerminalView consumes it at the spawn, as askPrompt. Never
   *  saved. */
  carryConversation?: true
  /** SSH tmux enhancement (item 10): the Claude account the REMOTE session is
   *  signed in as (oauthAccount.emailAddress from the remote ~/.claude.json),
   *  read off the nonce'd setup sentinel. DESCRIPTOR ONLY -- never a
   *  credential; already charset/length-capped host-side before it reaches
   *  here. Renderer-only, not persisted. */
  sshRemoteAccount?: string
  codexOptions?: CodexOptions
  /** P3.8 round 3 (PB1): the permissions preset this Codex run launched
   *  with, as main reported it at the spawn; per run, saved for a session an
   *  app update keeps (#852). The strip compares the choice for the next
   *  start with it. */
  launchedCodexPreset?: CodexOptions['permissionsPreset']
  /** #852: yes where the app gave this tab full access, or its conversation
   *  may have had it (saved), where the harness keeps it
   *  (RendererProviderDescriptor.conversationRights). Never set back while the
   *  tab lives: it is about the conversation, not the run. */
  fullAccessGiven?: boolean
  /** 2.1.3-beta.38 (lane PICKM38; ADR-053), beta.42 (#847): the version of
   *  the CLI this run started, where the app knows it: on this computer the
   *  one main's launch resolved (the start's answer), on a machine the one its
   *  last Check read (StatuslineData.cliVersion). Saved with the tab, so a
   *  session kept there keeps its own; cleared with the run. Absent (a
   *  version not read) the strip's Model, Effort and mode take the harness's
   *  own picker. */
  launchedCliVersion?: string
  /** 2.1.3-beta.42 (#847): what the run's own record says it may do (StatuslineData.rights); runtime only, cleared with the
   *  run. Absent: it has written nothing yet. */
  rights?: import('../../shared/types').RunRightsReport
  /** 2.1.3-beta.42 (#847): the latest pick of the strip's mode menu in this run, written by the harness's mode control
   *  alone (shared/providers/mode-control.ts ModePick). Runtime only. */
  modePick?: import('../../shared/providers/mode-control').ModePick
  /** #854 (ADR-069): this tab has said once that a program's copy was not
   *  taken. Not persisted. */
  programCopyHinted?: boolean
  /** WP2: the provider account this Codex session runs under, copied from
   *  its config (an opaque registry id). Absent = the provider default. The
   *  per-launch acknowledgement an unverified sign-in needs is never kept
   *  here: each launch asks (see stores/launchAckStore.ts). */
  providerAccountId?: string
  // Optional per-session GitHub integration state. Hydrated from SavedSession
  // on restore so the panel can gate on the per-session `enabled` flag instead
  // of the global `enabledByDefault`. Shape lives in shared/github-types.ts.
  githubIntegration?: import('../../shared/github-types').SessionGitHubIntegration
}

interface SessionState {
  sessions: Session[]
  activeSessionId: string | null
  isRestoring: boolean  // True while restoring sessions from saved state
  /** Id of the session whose name is currently being edited inline (tab).
   *  Ephemeral UI state — never persisted. null when no rename is in flight. */
  renamingSessionId: string | null

  addSession: (session: Session) => void
  removeSession: (id: string) => void
  setActiveSession: (id: string) => void
  updateSession: (id: string, updates: Partial<Session>) => void
  getSession: (id: string) => Session | undefined
  hasWorkingSessions: () => boolean  // Check if any session is actively working
  setRestoring: (restoring: boolean) => void
  restoreSessions: (sessions: Session[], activeId: string | null, order?: ReadonlyArray<string>) => void
  /** Enter/leave inline-rename mode for a session (id) or clear it (null). */
  beginRename: (id: string | null) => void
  /** Commit a new custom name. Blank/whitespace clears it (reverts to `label`).
   *  Always exits rename mode. */
  renameSession: (id: string, name: string) => void
  /** The one path a session's name changes by (renameSession's, without
   *  leaving rename mode): its custom name, and the logs/history DB's name.
   *  2.1.3-beta.34 (lane NS): a /rename in Claude Code comes this way too
   *  (lib/sessionNamePickup.ts), so it never ends an inline rename the user
   *  has open on another tab. */
  nameSession: (id: string, name: string) => void
  /** Move `dragId` just before or after `targetId` inside one
   *  sidebar list (`scopeIds`: a group's sessions, a section's loose ones, or
   *  the unsectioned loose ones). Only the slots that list's sessions hold are
   *  permuted (utils/reorderWithinScope), on the live array at the moment of
   *  the call, so every other session (the Ask session, other groups) keeps its
   *  index, and a telemetry tick since the drag started is never undone. The
   *  tab strip reads the same array, so it follows; the session set is saved in
   *  this order (useSessionAutosave keys on the ids in order). Returns whether
   *  anything moved. */
  reorderSessions: (scopeIds: ReadonlySet<string> | undefined, dragId: string, targetId: string, place: DropPlace) => boolean
}

/** An object made by a literal or Object.create(null): no class, no Date. */
function isPlainObject(o: object): boolean {
  const proto = Object.getPrototypeOf(o)
  return proto === Object.prototype || proto === null
}

/**
 * Equality for updateSession's no-op guard. A statusline
 * tick carries `usageBuckets` and `rateLimitExtra` as objects deserialised
 * afresh from IPC, so `!==` called every tick a change and replaced the
 * sessions array, re-rendering every usage bar in the window from every
 * session's ticks. Plain arrays and objects are compared by value; anything
 * else (functions, class instances, Dates) only by identity, as before. Past
 * depth 6 a value counts as changed, so a deep payload is never skipped and a
 * cyclic one cannot recurse forever.
 */
export function sameStatusValue(a: unknown, b: unknown, depth = 0): boolean {
  if (a === b) return true
  if (depth > 6 || a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameStatusValue(a[i], b[i], depth + 1)) return false
    return true
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false
  const ak = Object.keys(a)
  const bk = Object.keys(b)
  if (ak.length !== bk.length) return false
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false
    if (!sameStatusValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth + 1)) return false
  }
  return true
}

/**
 * The tab that takes over when the open one closes: its neighbour in the tab
 * strip, which follows the sidebar's order (lib/sessionOrder.ts; 2.1.3-beta.33
 * lane V3): the tab to its right, else the one to its left. Before the strip
 * followed the sidebar, the store's last session was the rightmost tab, so
 * "the last session" read as a neighbour; in the sidebar's order it can be a
 * tab anywhere in the strip.
 */
function neighbourInTabOrder(sessions: readonly Session[], id: string): string | null {
  const cfg = useConfigStore.getState?.()
  const order = sidebarSessionOrder(sessions, { configs: cfg?.configs ?? [], groups: cfg?.groups ?? [], sections: cfg?.sections ?? [] })
  const at = order.findIndex((s) => s.id === id)
  if (at < 0) return sessions.filter((s) => s.id !== id).at(-1)?.id ?? null
  return (order[at + 1] ?? order[at - 1])?.id ?? null
}

export const useSessionStore = create<SessionState>((set, get) => ({
  sessions: [],
  activeSessionId: null,
  isRestoring: false,
  renamingSessionId: null,

  addSession: (session) =>
    set((state) => ({
      sessions: [...state.sessions, session],
      activeSessionId: session.id
    })),

  removeSession: (id) =>
    set((state) => {
      // A removed session's shimmer give-up memory must not outlive it (the id
      // would leak, and a reused id would inherit a stale "stay blank").
      sshAuthGiveUpMemory.clear(id)
      // Nor a Switch account's origin (P3.6): a closed tab, or a restart, is
      // never taken back by a later declined launch (utils/switchOrigin).
      forgetSwitchOrigin(id)
      const sessions = state.sessions.filter((s) => s.id !== id)
      const activeSessionId =
        state.activeSessionId === id
          ? neighbourInTabOrder(state.sessions, id)
          : state.activeSessionId
      return { sessions, activeSessionId }
    }),

  setActiveSession: (id) => set({ activeSessionId: id }),

  updateSession: (id, updates) =>
    set((state) => {
      // Skip no-op updates: the statusline bridge ticks ~1-3×/s per working
      // session and frequently re-sends value-identical telemetry. Without this
      // guard every such tick replaced the sessions array (new identity) and
      // re-rendered every subscriber — including the root shell. Bail out when
      // the patch changes nothing on the target session so the array identity
      // (and the matched session object) is preserved.
      const idx = state.sessions.findIndex((s) => s.id === id)
      if (idx === -1) return state
      const current = state.sessions[idx]
      let changed = false
      for (const k in updates) {
        // By value for plain objects and arrays: see sameStatusValue.
        if (!sameStatusValue((current as unknown as Record<string, unknown>)[k], (updates as unknown as Record<string, unknown>)[k])) {
          changed = true
          break
        }
      }
      if (!changed) return state
      // A tick carries values that changed beside ones that did not: a value equal to the record's keeps the record's own
      // object (a rights or a codexFooter delivered again), so a reader that holds one is not told that it changed.
      const next = { ...current, ...updates } as unknown as Record<string, unknown>
      for (const k in updates) {
        const was = (current as unknown as Record<string, unknown>)[k]
        if (sameStatusValue(was, next[k])) next[k] = was
      }
      const sessions = state.sessions.slice()
      sessions[idx] = next as unknown as Session
      return { sessions }
    }),

  getSession: (id) => get().sessions.find((s) => s.id === id),

  hasWorkingSessions: () => get().sessions.some((s) => s.status === 'working'),

  setRestoring: (restoring) => set({ isRestoring: restoring }),

  // P3.5 (the C item "Resume replaces the tab list"): tabs can be open when the
  // restore lands (the live tabs brought back after a crash, under the Resume
  // sessions window). They stay, after the restored ones, and a restored tab
  // whose id is already open is not added again: the live one stays as it is.
  // The restored active tab is focused, else the one focused already.
  // 2.1.3-beta.38 (fix round 1): `order`, the saved order of a restore in two
  // steps (the live tabs after a crash, then the rest): the tabs it names go
  // first in that order, then every other tab as it stood.
  restoreSessions: (sessions, activeId, order) =>
    set((state) => {
      const open = new Set(state.sessions.map((s) => s.id))
      let merged = [...sessions.filter((s) => !open.has(s.id)), ...state.sessions]
      if (order) {
        const at = new Map(order.map((id, i) => [id, i] as const))
        const named = merged.filter((s) => at.has(s.id)).sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))
        merged = [...named, ...merged.filter((s) => !at.has(s.id))]
      }
      const has = (id: string | null | undefined): id is string => !!id && merged.some((s) => s.id === id)
      return {
        sessions: merged,
        activeSessionId: has(activeId) ? activeId : has(state.activeSessionId) ? state.activeSessionId : merged[0]?.id ?? null,
        isRestoring: false,
      }
    }),

  beginRename: (id) => set({ renamingSessionId: id }),

  renameSession: (id, name) => {
    get().nameSession(id, name)
    set({ renamingSessionId: null })
  },

  nameSession: (id, name) => {
    const trimmed = name.trim()
    // Blank => clear the override (undefined) so the tab reverts to `label`.
    get().updateSession(id, { customName: trimmed || undefined })
    // Persist the display name into the logs/history DB so the session's log
    // keeps this name durably (survives close + restart). Best-effort: no-op
    // when logging is disabled or the preload bridge is absent (e.g. tests).
    const s = get().sessions.find((x) => x.id === id)
    const effective = trimmed || s?.label || ''
    try {
      // configLabel = the effective display name for the logs DB (falls back to
      // the config label). customName = the user's OWN work name only (empty when
      // cleared) — #536 writes it to the transcript sidecar, so a blank rename
      // clears the sidecar and a generic config label never becomes a "work name".
      window.electronAPI?.logs2?.renameSession?.({ sessionId: id, configLabel: effective, customName: trimmed })
    } catch { /* logging off / preload absent */ }
  },

  reorderSessions: (scopeIds, dragId, targetId, place) => {
    const next = reorderWithinScope(get().sessions, scopeIds, dragId, targetId, place)
    if (!next) return false
    set({ sessions: next })
    return true
  },
}))

/**
 * What a new run of a tab starts without: the last run's own live state,
 * cleared. ONE list, read by both new starts, so they cannot drift apart:
 * a Restart (hooks/useRestartSession.ts newRunFields, remountSession) and an
 * Ask Conductor revive (lib/askConductor.ts revive), which is a new start
 * too, on the same assistant or the other one (a Claude tab's usage limits
 * must not stay painted on the Codex run that revives it). Before the
 * beta.38 merge of Codex parity part 2 each kept its own copy, and the
 * revive's had fallen behind. A field a new run must not inherit goes here.
 */
export const NEW_RUN_CLEARED = {
  contextPercent: undefined,
  costUsd: undefined,
  needsAttention: false,
  openQuestion: false,
  modelName: undefined,
  // CXF38 (2.1.3-beta.38): the last run's reported level and its footer
  // reading were that run's; the Model pill and the card read them.
  reasoningEffort: undefined,
  reasoningEffortBefore: undefined,
  levelConversation: undefined,
  codexFooter: undefined,
  // P3.8 round 4 (L1): the preset the last Codex run launched with was
  // that run's; the new run's spawn reports its own.
  launchedCodexPreset: undefined,
  // 2.1.3-beta.38 (lane PICKM38): and the version it started; the new
  // run's start stamps its own.
  launchedCliVersion: undefined,
  rights: undefined,
  modePick: undefined,
  // Graceful-fail: the previous run's live indicators must not linger on the
  // restarted card. Clearing effortLive re-hides the effort pill (and fastMode
  // the bolt) until the new run's first statusline tick confirms them.
  effortLive: undefined,
  fastMode: undefined,
  // The whole point of a remount is that a new PTY is about to exist.
  // Leaving the previous run's exit flag set would make every liveness
  // check (findAskSession's, the dock's dot) read the fresh session as
  // dead.
  ptyExited: undefined,
  // A tab whose last launch started nothing (neverStarted) stays Not
  // started through the remount, and so is not counted as running (the
  // sidebar, the Multi Spawn rule) until its new view starts it:
  // TerminalView clears it at its pre-spawn check, once the launch passes
  // the Multi Spawn rule and before the PTY starts (and it is set again if
  // main then starts nothing). A Restart pressed while the partner view
  // is shown remounts a main view that is hidden. It starts at once behind
  // the partner terminal (#877), except one whose start would ask the user
  // something, which starts only when it is shown: clearing it here would
  // count such a tab as running that nothing had started. (A restart's record
  // carries it from the live one.)
  // #85: the wheel->tmux-scrollback translation is armed off this flag,
  // and a restart re-runs SSH connect, auth and remote setup before
  // anything decides whether tmux is in play this time. Left set, the
  // wheel would be writing tmux keys into a login shell or a password
  // prompt. Main re-pushes it when the new launch is actually wrapped.
  sshTmuxPersistent: undefined,
  // A restart re-runs the spawn effect. Ask Conductor's opening question
  // is one-shot: without this, restarting an Ask session would re-submit
  // whatever the user first typed. TerminalView also consumes it at spawn;
  // this is the second fence, because forceRemount merges the CAPTURED
  // session on top of nothing when the store read races.
  askPrompt: undefined,
  startFrom: undefined,
  linesAdded: undefined,
  linesRemoved: undefined,
  inputTokens: undefined,
  // The auto-compact level is the run's own, worked out
  // again from the new run's status line (an account switch comes through
  // here, and the new run may compact at another level).
  autoCompactLevel: undefined,
  autoCompactBounds: undefined,
  outputTokens: undefined,
  totalDurationMs: undefined,
  rateLimitCurrent: undefined,
  rateLimitCurrentResets: undefined,
  rateLimitWeekly: undefined,
  rateLimitWeeklyResets: undefined,
  rateLimitExtra: undefined,
  rateLimitExtraAt: undefined,
  // Per-model usage buckets (statusline limits[], incl. the weekly Fable
  // bucket) are live indicators too -- omitting them left the previous
  // account's hit limit painted on the card after a mid-session switch
  // (which routes through this same remount) until a later tick overwrote
  // it. Clear them like the rateLimit* siblings.
  usageBuckets: undefined,
  usageReadAt: undefined,
  usageTimeUnknown: undefined,
  usageUnavailable: undefined,
  // CXF38 part 2 (2.1.3-beta.38): the last run's report and its credits.
  allowanceReported: undefined,
  allowanceCredits: undefined,
  // 2.1.3-beta.19 section 3: a helper tab's not-shown reasons are its
  // run's; the next start reads its account again.
  remoteAccountNotShown: undefined,
  remoteUsageNotShown: undefined,
  // PARI42 PR 8: and its binding.
  accountBinding: undefined,
  signInMethod: undefined,
  // 2.1.3-beta.35 (CXSB): the sandbox screen was the previous run's.
  sandboxState: undefined,
  // #266 MAJOR-4: the watchdog badge (waiting/gave-up) belongs to the
  // PREVIOUS run's watcher, which the restart tears down; main pushes a
  // fresh 'monitoring' state when the new run arms one.
  watchdog: undefined,
} satisfies Partial<Session>

/**
 * The session fields the app shell's RENDER path actually reads (App.tsx's
 * `sessions.map` over the terminal wrappers + the `activeSession` passed to the
 * header / breadcrumb / command bar / GitHub panel). Deliberately EXCLUDES the
 * high-frequency telemetry fields the statusline bridge ticks (contextPercent,
 * costUsd, tokens, rate limits, effortLive, fastMode, status, needsAttention,
 * …) — those are consumed by self-subscribing leaf components (SessionStatusStrip,
 * the sidebar card), never by the shell render itself.
 *
 * Used by `structuralSessionsEqual` so the root subscription can ignore
 * telemetry-only ticks and stop the full-tree re-render cascade.
 */
export const STRUCTURAL_SESSION_FIELDS = [
  // `kind` is structural: the shell renders an Ask session differently (tab
  // monogram, docked pill, banded header). `askPrompt` is deliberately NOT here
  // -- it is cleared one tick after spawn, and listing it would force a whole
  // -shell re-render for a field nothing structural reads.
  'id', 'createdAt', 'configId', 'kind', 'label', 'customName', 'workingDirectory', 'sessionType',
  'shellOnly', 'terminalOptions', 'sshConfig', 'partnerTerminalPath', 'partnerElevated',
  'legacyVersion', 'agentIds', 'effortLevel', 'permissionMode', 'extraArgs', 'disableAutoMemory',
  'enableCodexReview', 'loggingEnabled', 'model', 'provider', 'codexOptions',
  'identityColorKey', 'color', 'githubIntegration',
  // profileId IS structural: the header's account pill resolves through it, and
  // it changes exactly at the low-frequency moments a re-render is wanted (the
  // launch-gate choice patching an account-less session, a mid-session account
  // switch). Its omission meant the shell handed SessionHeader a STALE record
  // after a gate choice, so the pill fell back to painting the PRIMARY profile
  // — the wrong account — until some other structural field changed (found on
  // the WINDOWS_1 staging VM, 2026-08-30, where the primary is a fake profile).
  'profileId',
  // accountEmail / sshRemoteAccount / accountColour are the SSH analogue of the
  // same bug (found live on the VM 2026-09-01): an SSH session carries NO mapped
  // profileId cold, so the header's account/claude.ai/Claude Code pills resolve
  // ONLY through session.accountEmail || session.sshRemoteAccount. Those land on
  // a single late tick (the first /status the remote reports, or the setup
  // sentinel) — omitting them here made the shell's structural-equality gate
  // return "no change", so App never re-rendered, SessionHeader kept a STALE
  // record, and the top pill shimmered then gave up BLANK while the bottom bar
  // and sidebar (which self-subscribe) showed the account. Listing them re-renders
  // the shell on exactly that one resolve tick (the VALUE is unchanged on every
  // telemetry tick, so no per-tick cascade returns).
  'accountEmail', 'sshRemoteAccount', 'accountColour',
  // 2.1.3-beta.19 section 3: a helper tab's header says why it names no
  // account, from one late tick, exactly as the account fields above.
  'remoteAccountNotShown',
  // PARI42 PR 8: the header's sign-in part reads the tab's binding beside its account.
  'accountBinding',
  'signInMethod',
  // sshTmuxPersistent is the same masking class: the header's SshConnectionPill
  // reads it to caption SSH-Persistent vs plain SSH, and it lands on the same
  // late ssh:sessionInfo push as the account fields. Omitting it let a
  // tmux-refusal downgrade (persistent → plain) arrive with no other structural
  // change, so the header kept promising "SSH-Persistent" while the
  // self-subscribing sidebar showed the truth.
  'sshTmuxPersistent',
  // 2.1.3-beta.19: the persistence chip names the helper for a kept tab, and the
  // mark lands on one late tick (the start's flow state), as the fields above.
  'remoteVia',
  // The header pill's title for a tab held by a
  // connection kept open for it, or not kept, lands on the same late tick.
  'remoteAnchored', 'remoteNotKept',
  // 2.1.3-beta.24: the partner terminal's own key
  // (PartnerTerminalPane): a partner whose held terminal was lost is mounted
  // again by it alone, and only a re-render of the shell does that.
  'partnerGeneration',
  // Command buttons v1: this computer's partner's own key, as the above.
  'herePartnerGeneration',
  // The same for the session terminal's own key (App.tsx, sessionViewKey): a
  // session terminal that starts again on its own while its partner runs on
  // is mounted again by it alone.
  'sessionGeneration',
] as const

/**
 * Equality function over the sessions array that compares only the structural
 * fields the shell renders. Returns true (i.e. "no change → skip re-render")
 * when only telemetry changed. Object/array-valued fields (sshConfig,
 * githubIntegration, agentIds, …) are compared by reference, which is correct
 * because updateSession spreads a fresh session object only when a field's
 * VALUE changed — a telemetry-only patch leaves these references intact.
 */
export function structuralSessionsEqual(a: Session[], b: Session[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const sa = a[i] as unknown as Record<string, unknown>
    const sb = b[i] as unknown as Record<string, unknown>
    if (sa === sb) continue
    for (const f of STRUCTURAL_SESSION_FIELDS) {
      if (sa[f] !== sb[f]) return false
    }
  }
  return true
}
