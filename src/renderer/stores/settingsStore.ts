import { create } from 'zustand'
import { saveConfigNow } from '../utils/config-saver'
import { DEFAULT_SHORTCUTS } from '../utils/shortcuts'
import { migrateTypography } from './migrateTypography'
import { parseFooterHiddenEntry } from '../../shared/usage-labels'
import { isProviderId } from '../../shared/providers/ids'
import type { AccountContext, AccountView } from '../../shared/account-views'
import type { AskConductorProvider } from '../../shared/ask-conductor-provider'
import { effectiveUpdateChannel } from '../../shared/build-identity'
import { pinsOfChoice, type PinsChoice } from '../lib/titleStatus'

// Baked at build time by electron-vite's `define`; absent under vitest unless a
// test sets it, hence the typeof guard.
declare const __APP_VERSION__: string
function runningAppVersion(): string {
  return typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''
}

export type StatusLineFont = 'sans' | 'mono'

export interface StatusLineSettings {
  showModel: boolean
  showEffort: boolean
  showAccount: boolean
  showTokens: boolean
  showContextBar: boolean
  showCost: boolean
  showLinesChanged: boolean
  showDuration: boolean
  showRateLimits: boolean
  showResetTime: boolean
  showCopilot: boolean
  font: StatusLineFont
  fontSize: number
}

export const DEFAULT_STATUS_LINE: StatusLineSettings = {
  showModel: true,
  showEffort: true,
  showAccount: true,
  showTokens: true,
  showContextBar: true,
  showCost: true,
  showLinesChanged: true,
  showDuration: true,
  showRateLimits: true,
  showResetTime: true,
  showCopilot: true,
  font: 'sans',
  fontSize: 12
}

// ── Session Watchdog (#235): auto-retry on rate-limit/overload/safeguard ──
export interface WatchdogSettings {
  /** Default OFF: watchdog auto-types into the session PTY, so it must be an
   *  explicit opt-in (mirrors sentinelEnabled's shape). Applies to newly
   *  spawned local Claude sessions only — see main/watchdog/watchdog-manager.ts. */
  enabled?: boolean
  /** Text auto-typed (+ Enter) to resume after a usage-limit reset clears. */
  retryMessage?: string
  /** Max usage-limit retry attempts before the watchdog gives up on this incident. */
  maxRetries?: number
  /** Silence window in MS: a watched session with no PTY output for this long is
   *  reported "silent" (provider stopped streaming) in the services view. STATUS
   *  ONLY — never triggers a retry. 0 disables silence detection. Absent = the
   *  manager default (see main/watchdog/watchdog-manager.ts). */
  silenceWindowMs?: number
  /** #605: the three auto-retry checks, switchable independently. These decide
   *  what a NEWLY LAUNCHED session starts with; a running session is switched
   *  from its own right-click menu and is not affected by a change here. */
  rateLimitEnabled?: boolean
  overload?: { enabled?: boolean }
  safeguard?: { enabled?: boolean }
}

export const DEFAULT_WATCHDOG_SETTINGS: WatchdogSettings = {
  enabled: false,
  retryMessage: 'continue',
  maxRetries: 5,
  silenceWindowMs: 120_000,
  rateLimitEnabled: true,
  overload: { enabled: true },
  safeguard: { enabled: true },
}

// ── UI typography (Font & Size settings page, spec 2026-07-04) ──
// Global scale drives the <html> root font-size (rem-based Tailwind utilities
// scale in lockstep; the canvas terminal is immune). Each region factor is a
// CSS zoom on that group's outer wrapper, compounding on global so it stays
// relative (e.g. Status bars set below 1.0 stay smaller than the rest as the
// whole UI scales up). Terminal font is NOT governed here (see TerminalSettings).
export type UiFontFamily = 'system' | 'inter' | 'serif' | 'mono'
export type TypographyRegionKey = 'status' | 'sidebar' | 'header' | 'panels'

export interface RegionTypography {
  /** 0.7..1.2 relative to global; undefined = follow global (1.0). */
  scale?: number
  /** undefined = follow the global family. */
  fontFamily?: UiFontFamily
}

export interface TypographySettings {
  globalScale: number             // 0.8..1.3, default 1.0
  globalFontFamily: UiFontFamily  // default 'inter'
  regions: Record<TypographyRegionKey, RegionTypography>
}

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  globalScale: 1,
  globalFontFamily: 'inter',
  regions: { status: {}, sidebar: {}, header: {}, panels: {} },
}

/** Conductor MCP built-in tool toggles (onboarding / the Agent tools page). Each
 *  key filters a tool group on the conductor MCP server's tool list.
 *  2.1.3-beta.39: Agent Canvas has no switch (always on under the master);
 *  migrateCanvasAlwaysOn drops one saved before. 2.1.3-beta.40: Host
 *  screenshots (hostTransfer) is gone with its tool; a value saved for it is
 *  left in the file and read by nothing. */
export interface ConductorToolsSettings {
  vision: boolean
  /** Claude sessions may ask Codex for a review (codex_review). */
  codexReview: boolean
  /** Codex sessions may ask Claude for a review (claude_review). */
  claudeReview: boolean
}

export const DEFAULT_CONDUCTOR_TOOLS: ConductorToolsSettings = {
  vision: true,
  codexReview: true,
  claudeReview: true,
}

export type UpdateChannel = 'stable' | 'beta'

// 'system' follows the OS prefers-color-scheme; explicit 'dark' / 'light'
// overrides regardless of OS. Default is 'dark' so existing users see no
// visual change unless they opt in.
export type ThemeMode = 'dark' | 'light' | 'system'

export type CursorStyle = 'bar' | 'block' | 'underline'

export interface TerminalSettings {
  fontFamily: string
  fontSize: number
  fontWeight: number
  lineHeight: number
  cursorStyle: CursorStyle
  cursorBlink: boolean
  background?: string   // optional user terminal-background override; undefined => --surface-stage token
  /**
   * GPU (WebGL) rendering for terminals. **Default ON** (owner decision
   * 2026-08-22, #374) — absent means on; only an explicit `false` opts out.
   * Read it through `gpuRenderingEnabled`, never by comparing directly.
   *
   * The fault it once had: `@xterm/addon-webgl` keeps ONE glyph atlas per
   * process, so one terminal's `clearTextureAtlas()` blanked the glyphs of every
   * other open session — backgrounds intact, text gone — until that terminal was
   * resized/scrolled/activated. The repair that works is in (#311): a victim
   * drops its OWN render model first (a same-value theme reassignment, which is
   * what a resize does) and only then repaints, coordinated process-wide by
   * `atlasCoordinator` with a generation counter and an activation backstop; and
   * only the visible terminal holds a WebGL context. The earlier #312 attempt
   * (refresh the others, nothing more) did NOT hold and is gone.
   *
   * Now default-on, with an always-on atlas event ring and a user-triggered
   * glyph-capture (Ctrl+Alt+G, #374) so any residual corruption in the field can
   * be captured the moment it happens. Applies to terminals opened after a
   * change to the setting.
   */
  gpuRendering?: boolean
}

/**
 * Whether a terminal should render through WebGL.
 *
 * **Default ON** (owner decision 2026-08-22, #374): on unless the user has
 * explicitly turned it off, so absent / a corrupt non-boolean both mean ON.
 * `false` — and only `false` — is the opt-out. Every reader goes through this
 * predicate rather than comparing the field itself: two call sites each spelling
 * their own check is how "unset" comes to mean one thing in the terminal and the
 * opposite in the settings checkbox.
 *
 * It is safe to default on because the shared-atlas corruption is repaired the
 * way a resize repairs it — the victim drops its OWN render model first, then
 * repaints (see `atlasCoordinator` / `createAtlasResync`) — not by the #312
 * refresh-the-others attempt that an adversarial pass disproved. The always-on
 * atlas event ring + the Ctrl+Alt+G glyph-capture exist to catch any residual in
 * the field.
 */
export function gpuRenderingEnabled(ts: Pick<TerminalSettings, 'gpuRendering'> | undefined): boolean {
  return ts?.gpuRendering !== false
}

export const DEFAULT_TERMINAL_SETTINGS: TerminalSettings = {
  fontFamily: 'JetBrains Mono',
  fontSize: 13,
  fontWeight: 450,
  lineHeight: 1.2,
  cursorStyle: 'bar',
  cursorBlink: true,
  gpuRendering: true,
}

export interface AppSettings {
  defaultWorkingDirectory: string
  terminalFontSize: number
  terminal: TerminalSettings
  keyboardShortcuts: Record<string, string>
  inputBarMaxHeight: number
  /** @deprecated The fly-out it pinned open retired with the two-mode
   *  Sessions panel (design pass 2026-08-24). Retained (with its default) so
   *  older saved settings hydrate unchanged; no longer read anywhere. */
  configPanelPinned: boolean
  statusLine: StatusLineSettings
  statusLineEnabled?: boolean
  /** v2.0.0-beta.2: UI Font & Size page. Global scale + family and per-region
   *  overrides. Migrated from legacy statusLine.font/fontSize (see migrateTypography). */
  typography: TypographySettings
  /** Master for the conductor MCP built-in tools (default on). Gates the MCP
   *  attach at spawn (local / SSH / Codex); the per-tool flags filter which
   *  tool groups the server registers. Absent = on (pre-upgrade configs). */
  conductorToolsEnabled?: boolean
  conductorTools?: ConductorToolsSettings
  /** Codex on/off (onboarding's assistants page, the one-time "Do you use
   *  Codex?" page after an update, the Providers card in Settings, Accounts,
   *  or adding a Codex account). Counts only together with `codexAnswered`
   *  (main ignores it otherwise, and hydrate drops it: migrateCodexAnswer).
   *  Absent = not answered yet: Codex is not set up, and main refuses its
   *  launches; false disables Codex surfaces incl. the codex_review built-in
   *  tool. */
  codexEnabled?: boolean
  /** The user has answered whether they use Codex, in this model (owner
   *  decision 2026-09-26): written with `codexEnabled` by every way of
   *  answering. Absent on every install that updated from a build before
   *  it: those users are asked again, once (onboarding/codex-reconfirm-gate.ts),
   *  and nothing carries over from the earlier setting. */
  codexAnswered?: boolean
  /** Claude Code on/off, saved (main reads it as the Claude package's
   *  enablement key). Absent = on: Claude-only users change nothing. */
  claudeEnabled?: boolean
  localMachineName: string
  /** Usage buckets the user has HIDDEN from the status line, by label (e.g.
   *  "Fable"). Denylist model so the set stays dynamic: a new bucket shows by
   *  default (not listed), a removed one's entry goes inert, and a hidden one
   *  is remembered if it returns. Absent/empty = show every discovered bucket. */
  hiddenUsageBuckets?: string[]
  /** Like hiddenUsageBuckets but scoped to the multi-account BOTTOM footer
   *  (MultiAccountStatusline), so the footer's bars are curated INDEPENDENTLY of
   *  the per-session strip -- e.g. keep only Fable there to narrow the cluster.
   *  Same denylist model, per provider since usage track MP6: each entry is
   *  `<provider>:<label>` (`claude:Fable`, `codex:Weekly`); an older bare
   *  label was Claude Code's and is migrated at load (migrateFooterHiddenBuckets).
   *  Absent/empty = show every discovered bucket. */
  footerHiddenUsageBuckets?: string[]
  /** How the multi-account footer draws each account. 'meters' (absent/default)
   *  is the labelled progress bars; 'dots' is minimal mode -- the account's NAME
   *  plus one traffic-light dot for usage and one per model bucket, with the
   *  figures in the tooltip. Absent means meters, so no existing footer changes
   *  shape on upgrade. Minimal mode reads the SAME footerHiddenUsageBuckets
   *  denylist, so hiding Fable there drops its dot here. */
  footerAccountDisplay?: 'meters' | 'dots'
  /** Which Claude account a RESUMED session (an app-relaunch restore) runs
   *  under (#446). 'auto-last' continues silently under the account it ran
   *  under; 'ask' opens the account picker per restored session. Absent =>
   *  'auto-last' (via resolveResumeAccountMode), so no existing install
   *  changes on upgrade. Inert for anyone with fewer than two account
   *  profiles — there is nothing to pick. */
  resumeAccountMode?: 'ask' | 'auto-last'
  updateChannel: UpdateChannel
  /** True once the user has explicitly picked an update channel (the
   *  onboarding Review page, or Settings -> General). A real choice, kept
   *  either way. Without it the channel follows the build: a saved 'beta'
   *  stays beta, otherwise the running build's own channel
   *  (effectiveUpdateChannel, applied in hydrate and by main's updater).
   */
  updateChannelChosen?: boolean
  showTips: boolean
  /** Ask Conductor's entry point in the sidebar dock. Hidden from the dock's own
   *  right-click menu, restored in Settings -> General. Absent (pre-upgrade
   *  config) means shown, so an existing install never loses the entry point on
   *  upgrade. Turning it off removes the way IN; it deliberately does not close
   *  an Ask session that is already open, because a display toggle must not
   *  destroy a running session. */
  showAskConductor: boolean
  /** Which assistant Ask Conductor runs on while Claude Code and Codex are
   *  both on (owner decision 2026-09-27, OD27 M4, option B; row 53, WP2 PR 4
   *  P4.3): the Settings, General row "Ask Conductor runs on", shown only
   *  while both are on (Sentinel does not follow it: each assistant is checked
   *  on its own account). Claude Code by default; turning a provider off never
   *  rewrites it. Read it only through `askConductorProviderChoice`
   *  (shared/ask-conductor-provider.ts), which reads anything but 'codex' as
   *  Claude Code. */
  askConductorProvider?: AskConductorProvider
  /** #362: how the sidebar's Saved Configs panel lays configs out. 'list' is
   *  the sections-and-groups list that shipped first; 'cards' and 'find' are
   *  the two views from the design pass (both search with auto-complete, both
   *  hide running configs). Absent = 'list', so no existing install changes
   *  shape on upgrade.
   *  @deprecated Superseded by the two-mode Sessions panel (Saved ⇄ Running
   *  tabs, canvas design pass 2026-08-24). Retained so older saved settings
   *  still hydrate; no longer surfaced or read. */
  savedConfigsView?: 'list' | 'cards' | 'find'
  /** Sessions panel (the left panel's two-mode redesign): which tab opens when
   *  the app starts. Absent = 'running' (owner decision, plan Q1) — sessions
   *  are what you work in; Saved is one click away. Read via
   *  resolveDefaultPanelTab, never by comparing the field. */
  sessionsPanelDefaultTab?: 'saved' | 'running'
  /** Sessions panel: the Quick Start section on the Running tab is collapsed.
   *  Absent = expanded. Persisted so the choice survives restarts. */
  quickStartCollapsed?: boolean
  /** Sessions panel: the Left running section (it was Remote Resumable; the key keeps its name) docked at the bottom of the
   *  Running tab is collapsed. Absent = expanded. Persisted like Quick Start's,
   *  and read via resolveRemoteResumableCollapsed — never by comparing the
   *  field, so an older settings file with no value opens expanded. */
  remoteResumableCollapsed?: boolean
  /** #461: the expanded sidebar's width in px, set by the drag handle on its
   *  right edge. Absent = the built-in default. Read via resolveSidebarWidth,
   *  which clamps — never trust the raw number. */
  sidebarWidth?: number
  /** 2.1.3-beta.33 lane SB: the sidebar's compact view (the approved "Sidebar
   *  and title bar" mockup v8): its own half-height card layout and smaller
   *  text, for every part of the sidebar. One setting, turned on from the
   *  sidebar's right-click menu ("Compact view") or from Settings ("Compact
   *  sidebar"). Absent = the normal view. */
  sidebarCompact?: boolean
  /** Where "Open artifacts" (the command-bar Artifacts tool AND the session
   *  menu's action) goes: the dedicated hardened window (today's behaviour) or
   *  the session's in-app browser pane on the account's own partition (#475's
   *  surface). GLOBAL, one knob for every entry point. Absent = 'window' — the
   *  default is deliberately unchanged. Read via resolveArtifactsOpenTarget. */
  artifactsOpenTarget?: 'window' | 'pane'
  /** Where the claude.ai sign-in flow runs — GLOBAL successor to the
   *  per-account mode #439 shipped. Absent = fall back to the account's stored
   *  per-account choice (so nobody's beta-era selection is lost), else the
   *  default window. Read via resolveSignInOpenTarget, never directly. */
  signInOpenTarget?: 'window' | 'pane'
  /** #367: the Agent Canvas x-ray hover mode. 'on' is the outline + label chip
   *  drawn over the content (what shipped); 'stealth' still resolves the
   *  hovered element but draws nothing, reading it out in the canvas side panel
   *  instead; 'off' does no hover work at all, so the content behaves like a
   *  normal browser tab. PER USER, not per canvas (owner, book item 52) — which
   *  is why it lives here rather than in the canvas store, where the canvas's
   *  own interaction mode lives. Absent = 'on', so no existing install changes
   *  behaviour on upgrade. Every reader goes through resolveCanvasXrayMode
   *  (src/renderer/canvas/xray-mode.ts) rather than comparing the field. */
  canvasXrayMode?: 'off' | 'stealth' | 'on'
  // Cloud Agents first-run "How it works" banner: true once the user dismisses
  // it. (Key name keeps the pre-#443 'agentHub' spelling -- it is persisted.)
  // Optional/absent = not yet dismissed (banner shows).
  agentHubExplainerDismissed?: boolean
  hooksEnabled: boolean
  hooksPort: number
  theme: ThemeMode
  tokenomicsAccountFilter?: string  // 'all' | '__mixed__' | '__unknown__' | <email>
  /** 2.1.3-beta.20: the Account usage page's
   *  sort, '5h' | 'weekly' | 'name' | 'reset' (Resets soonest), kept per user
   *  like the other page choices here. Absent = 5h left. Read through resolveUsageSort
   *  (utils/accountUsageGrid.ts), never directly.
   *  @deprecated 2.1.3-beta.31 (#534): replaced by `accountViews` and
   *  `accountContext`; migrateAccountViews drops it at hydrate. Kept in the
   *  type only until the page that reads it moves to the new keys. */
  accountUsageSort?: string
  /** The Account usage page's provider filter: 'all' or a provider id.
   *  Absent = All. Read through resolveUsageProviderFilter, which reads a
   *  provider that is off now as All and leaves this value as it is.
   *  @deprecated 2.1.3-beta.31 (#534): replaced by `accountContext`'s pressed
   *  overview tile; migrateAccountViews carries a chosen provider over and
   *  drops this at hydrate. */
  accountUsageProvider?: string
  /** 2.1.3-beta.31 (#534): the Accounts page's saved views, each a name and
   *  rules that must all hold (shared/account-views.ts). Read through
   *  accountViewsOf. Absent = none saved. */
  accountViews?: AccountView[]
  /** 2.1.3-beta.31 (#534): the context the Accounts page shows (Availability,
   *  All or a saved view), its "Hide in use" switch and the pressed overview
   *  tile. Read through accountContextOf. Absent = Availability. */
  accountContext?: AccountContext
  /** 2.1.3-beta.32 (#552): the view the Services overlay opens in, the one the
   *  user chose last (its Simple / Advanced switch). Read through
   *  servicesViewOf: absent (a file from before this field, beta.31 or stable)
   *  and any other value read Simple. */
  servicesView?: 'simple' | 'advanced'
  /** 2.1.3-beta.40 (FRZ40 PR 4): the repeated causes the Services part of the title bar has said
   *  Slow for and whose row of This week has been drawn (2.1.3-beta.42, #827: Services open in
   *  Advanced; opening it in Simple sees none), kept so a restart does not say them again. A cause is
   *  dropped when it leaves the week's raise, so a return says Slow again (lib/week-raise.ts
   *  seenOf and nextSeen). Absent = none seen. */
  servicesWeekSeen?: string[]
  /** 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): which title bar groups sit on the bar (are
   *  pinned), per group, with `'*'` for every group that has no pin of its own. A group that is not pinned shows a part on
   *  the bar only while it is news. Read through isPinned (lib/titleStatus.ts): the group's own key, else `'*'`, else
   *  hidden. migrateStatusPins writes it once at the first start of a build that has it: `{'*': true}` for someone who
   *  already had the bar (the bar they know), `{'*': false}` for a new install. */
  statusPins?: Record<string, boolean>
  fontMigratedV2?: boolean  // one-time guard: existing installs moved off the old Cascadia Code/14 default
  gpuDefaultOnMigrated?: boolean  // one-time guard (#374): existing installs that had GPU rendering off (incl. the value auto-persisted while it was opt-in) moved to the new default-on
  /** 2.1.3-beta.38 (crash recovery phase 7, moved into beta.38): one-time
   *  guard. A saved agentSessionsThroughHelper false from before the local
   *  default (the old baked default, or an opt-out under the preview) is
   *  moved to on once (migrateAgentHelperDefaultOn); an off chosen after it
   *  stays. Main reads the same pair (session-helper/app-wiring.ts
   *  AGENT_DEFAULT_ON_GUARD). */
  agentHelperDefaultOnMigrated?: boolean
  identityColorMigratedV2?: boolean      // one-time guard: saved-config colours migrated to identity keys
  colourMigrationNoticePending?: boolean // a colour migration changed records and the notice should show
  colourMigrationNoticeDismissed?: boolean
  // P2.4: a config section was corrupt and reset/dropped on hydrate; the notice
  // lists what was dropped so the user isn't silently missing data.
  configHydrationNoticePending?: boolean
  configHydrationNoticeDismissed?: boolean
  configHydrationDropped?: string[]
  /** User-defined per-account email -> identity colour key overrides. Keyed by
   *  canonicalised (lowercase+trim) email. Absent = use the deterministic colour.
   *  v1.5.9: no longer surfaced anywhere in the UI (AccountColoursSection removed).
   *  Retained so older saved settings still hydrate without errors. */
  accountColourOverrides?: Record<string, import('../../shared/identity-colors').IdentityColorKey>
  /** v1.5.19: friendly names for accounts WITHOUT a profile (the default/single
   *  account), keyed by canonical email. Profiles carry their own `name`. */
  accountAliases?: Record<string, string>
  /** The profile id of the account the user most recently chose for a session
   *  (global, across sessions). Surfaced as the "Most recent" line in the
   *  account-launch gate, for NEW sessions only, so one can adopt it in one
   *  click. A resumed session's picker shows that session's own account
   *  instead (O9), and confirming it does not change this value. */
  lastUsedAccountId?: string
  /** v1.5.12: when true, CCC writes `disableWorkflows: true` into every
   *  per-session Claude settings file so Claude Code's dynamic-workflow
   *  feature is disabled at session boot. Affects newly spawned sessions
   *  only -- in-flight sessions keep whatever setting they started with.
   *  Off by default; CC's own /config toggle still wins per-session. */
  disableClaudeWorkflows?: boolean
  /** v1.5.31: record each session's terminal output locally for search and
   *  review. Logs never leave the machine. Default on; set false to disable
   *  capture. The main process capture gate reads this key from the shared
   *  settings config (readConfig('settings').loggingEnabled). */
  loggingEnabled?: boolean
  /** LOGS40 PR 4: the assistants whose conversations are NOT indexed (provider ids), set by the Index rows of the
   *  Settings Logs group. Absent or empty = every assistant is indexed. Main reads this key from the saved settings
   *  (readConfig('settings').loggingOffProviders); an id it does not know is kept and does nothing. */
  loggingOffProviders?: string[]
  /** LOGS40 PR 4: index a conversation's subagents (the sidechain messages). Absent = on; false applies to
   *  sessions started after the change (a run already going keeps what it started with, even if a new tab resumes
   *  its conversation). */
  loggingSubagents?: boolean
  /** LOGS40 PR 4: Keep for. The conversations older than this many days (365, 90 or 30) are deleted from the index,
   *  in steps, when the app starts and when this is changed; null or absent = Forever. Only the app's own index rows
   *  go; the assistant's own transcript files stay. Never applied to a conversation that is live. */
  loggingKeepDays?: number | null
  /** LOGS40: how the Logs page and a tab's conversation pane draw a conversation's
   *  messages: Chat (raised prompts, folds between messages) or Plain (one line a
   *  row, as text). Chosen with the page's view switch and kept; Chat when unset. */
  logsView?: 'chat' | 'plain'
  /** v1.5.31: one-time first-run consent notice has been shown. Falsy = show
   *  the notice on the next boot so the user can opt out before any data is
   *  written. Set true (with or without disabling logging) to suppress the
   *  prompt permanently. */
  loggingConsentSeen?: boolean
  /** P3.12 round 1 (B5): the version of the notice seen (LOGGING_CONSENT_VERSION
   *  in utils/logging-consent.ts); absent = the earlier notice (1). */
  loggingConsentVersion?: number
  /** True once the legacy file logs have been imported into SQLite (Phase 2b). */
  legacyLogsMigrated?: boolean
  /** True once the one-time "legacy logs detected" surfacing has been shown. */
  legacyLogsSurfacingSeen?: boolean
  /** v1.5.32: when true (or absent = default), CLAUDE_CODE_DISABLE_MOUSE=1 is set
   *  in the Claude spawn env so xterm owns the mouse and classic terminal selection
   *  + right-click copy/paste work. Right-click copies selected text or pastes when
   *  nothing is selected. Trade-off: CC's click-to-expand / click-to-position /
   *  scroll-inside-Claude are disabled; xterm scrollback + native selection take over.
   *  Set false to restore CC's mouse mode (copy-on-select active; right-click pastes).
   *  Changes apply to newly-launched sessions only. */
  classicTerminalCopyPaste?: boolean
  /** v2.0: Claude Code >= 2.1.195 renders its question options as CLICKABLE
   *  targets in the terminal. OFF by default in CCC (absent/false): the spawn
   *  env gets CLAUDE_CODE_DISABLE_MOUSE_CLICKS=1 so answers stay keyboard-only
   *  (wheel scroll unaffected) -- the clickable layer misfires inside xterm.
   *  Set true to restore CC's clickable prompts. New sessions only. */
  clickableQuestions?: boolean
  /** 2.1.3-beta.6 (preview): a Terminal only tab and a partner terminal start
   *  inside the session helper, so they survive an app crash. OFF by default
   *  (absent/false). Claude Code and Codex sessions have their own switch
   *  (agentSessionsThroughHelper), and SSH sessions are not affected.
   *  Applies to terminals opened after the change. */
  plainTerminalsThroughHelper?: boolean
  /** 2.1.3-beta.7: a local Claude Code or Codex session starts inside the
   *  session helper, launched as before. 2.1.3-beta.38: ON by default (absent
   *  reads on, here and in main); only a saved false the one-time move has
   *  passed (agentHelperDefaultOnMigrated) is off. On Windows a held session
   *  waits 30 minutes for the app after a crash or an update, and its tab
   *  takes it back. Applies to sessions started after the change. */
  agentSessionsThroughHelper?: boolean
  /** 2.1.3-beta.32 (Windows): a local Claude Code tab starts
   *  inside Windows PowerShell, which types its launch line and stays under
   *  it, as before beta.32. OFF by default (absent/false): a native
   *  claude.exe starts directly, with no PowerShell under the tab. Main reads
   *  it at each local Claude Code spawn (pty-manager.ts claudeStartWay). */
  startClaudeInPowerShell?: boolean
  // 2.1.3-beta.38 (the remote cutover, ADR-046): remoteSessionsThroughHelper,
  // the remote sessions switch, is gone; a value an earlier build saved is
  // never read (shared/remote-machines.ts REMOTE_SESSIONS_SETTING).
  /** 2.1.3-beta.10 (#333): what a command bar prompt button does, in every
   *  session, on this computer and over SSH: 'send' types the prompt and sends
   *  it (the default, and anything not saved as exactly 'type'); 'type' types
   *  it only. Main reads it from the saved settings at each press. Shell line
   *  buttons always run. Settings, Custom Commands. */
  commandPromptButtons?: 'send' | 'type'
  /** v2.0.0-beta.3: disable Claude Code's background tasks/agents so a stray
   *  Ctrl+B (or /bg) can't detach and strand a session. Default-on (absent/true
   *  = disabled); set false to allow background agents. New sessions only. */
  disableBackgroundTasks?: boolean
  /** Tokenomics as an optional service (2.1.3-beta.4). DEFAULT-TRUE: absent
   *  or true = on, so existing users see no change; only an explicit false
   *  switches it off. Off, its worker is not started and nothing is read;
   *  what was recorded before is kept, and switching it on again reads what
   *  was written since. Main reads this key from the shared settings config
   *  and applies it at once when the settings are saved. */
  tokenomicsEnabled?: boolean
  /** Accounts whose usage the Tokenomics figures leave out (2.1.3-beta.4):
   *  account keys, `<provider>:<account id>`. It only filters what the page
   *  shows; their transcripts are still read and recorded, so it saves no
   *  disk work, and an account put back is complete. */
  tokenomicsExcludedAccounts?: string[]
  /** Sentinel service (spec 2026-06-11): when not enabled, the service is not
   *  initialised at all — no startup check, no dot, zero overhead.
   *  OPT-IN (default-off): absent or false = disabled; only an explicit `true`
   *  enables it, because it spends Claude tokens on a Claude Code version change. */
  sentinelEnabled?: boolean
  /** v2: when true, the GitHub AI-credits (Copilot) usage meter polls the
   *  billed-usage endpoint every 60 min and surfaces the result. Default off —
   *  it requires extra token scope ('user' for classic PATs / 'Plan: read' for
   *  fine-grained PATs) and makes its own GitHub requests. */
  githubAiUsageEnabled?: boolean
  /** v2: the user's plan included AI-credit allowance (a CREDIT count, e.g.
   *  20,000 for Copilot Max — NOT dollars). GitHub does not expose this for
   *  personal accounts via API, so the user enters it from their plan page.
   *  null/absent = unknown (the meter shows usage without a cap bar). */
  copilotIncludedCredits?: number | null
  /** v2: the current plan-cycle start ('YYYY-MM-DD'), e.g. a mid-month Max
   *  upgrade date. When set, the included-credits meter counts AI-credit usage
   *  only from this date (matching GitHub's card, which resets per cycle) rather
   *  than the whole calendar month. null/absent = whole-month. */
  copilotCreditsCycleStart?: string | null
  /** v2: optional Copilot plan label for display ("Max" / "Pro" / "Plus"). Not
   *  exposed by any API, so it's a user-entered label shown next to the meter. */
  copilotPlanName?: string | null
  /** 2.1.3-beta.36 (lane SVS): the account profile Sentinel checks Claude
   *  Code on, set in Settings, Sentinel (Account). null/absent = Auto: the
   *  usable account with the most weekly room (shared/sentinel-account-pick.ts),
   *  tried once more on the next one after an account failure. A set account
   *  is never swapped; a row that could not run on it offers another. (Before
   *  beta.36 unset meant the primary; the 2.1.3-beta.36 notes say so.) The
   *  "Auto-open findings panel" setting is gone: a stored value is ignored. */
  sentinelAccountProfileId?: string | null
  /** The Codex account Sentinel checks Codex on (P3.9; 2.1.3-beta.36: each
   *  assistant on its own account). null/absent = Auto, as above. */
  sentinelCodexAccountId?: string | null
  /** Session Watchdog (#235). Opt-in, default off — see WatchdogSettings. */
  watchdog?: WatchdogSettings
}

interface SettingsState {
  settings: AppSettings
  isLoaded: boolean
  /** `options.upgrader`: whether this install is one that has run a build before (appMeta.lastSeenVersion is text), told by
   *  the config hydration (2.1.3-beta.40, the title bar's pins). Not told: nothing is migrated that needs to know. */
  hydrate: (settings: AppSettings, options?: { upgrader?: boolean }) => void
  updateSettings: (updates: Partial<AppSettings>) => Promise<unknown>
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultWorkingDirectory: '',
  terminalFontSize: 13,
  terminal: { ...DEFAULT_TERMINAL_SETTINGS },
  keyboardShortcuts: { ...DEFAULT_SHORTCUTS },
  inputBarMaxHeight: 400,
  configPanelPinned: false,
  statusLine: { ...DEFAULT_STATUS_LINE },
  statusLineEnabled: true,
  typography: {
    globalScale: 1,
    globalFontFamily: 'inter',
    regions: { status: {}, sidebar: {}, header: {}, panels: {} },
  },
  conductorToolsEnabled: true,
  conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS },
  localMachineName: '',
  updateChannel: 'stable' as const,
  showTips: true,
  showAskConductor: true,
  askConductorProvider: 'claude',
  hooksEnabled: true,
  hooksPort: 19334,
  theme: 'dark',
  loggingEnabled: true,
  logsView: 'chat',
  tokenomicsEnabled: true,
  classicTerminalCopyPaste: true,
  clickableQuestions: false,
  plainTerminalsThroughHelper: false,
  agentSessionsThroughHelper: true,
  startClaudeInPowerShell: false,
  commandPromptButtons: 'send',
  sentinelEnabled: false,
  githubAiUsageEnabled: false,
  watchdog: { ...DEFAULT_WATCHDOG_SETTINGS },
}

// V2 changed the bundled terminal default from Cascadia Code @14 to JetBrains
// Mono @13. Move installs still sitting on the OLD default to the new one
// exactly ONCE, guarded by fontMigratedV2. A user who picked a different font is
// left alone; a user who re-picks Cascadia Code after the migration is respected
// (the guard has already fired). `changed` is true whenever the guard is newly
// set, so the caller persists it and the migration never runs again.
export function migrateV2Font(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  if (settings.fontMigratedV2) return { settings, changed: false }
  const terminal = { ...settings.terminal }
  if (terminal.fontFamily === 'Cascadia Code') terminal.fontFamily = 'JetBrains Mono'
  if (terminal.fontSize === 14) terminal.fontSize = 13
  return {
    settings: {
      ...settings,
      terminal,
      terminalFontSize: settings.terminalFontSize === 14 ? 13 : settings.terminalFontSize,
      fontMigratedV2: true,
    },
    changed: true,
  }
}

// #374: GPU rendering flipped from opt-in to default-on. Existing installs carry
// `terminal.gpuRendering: false` on disk — either a genuine experimental-era
// opt-out OR the value migrateV2Font auto-persisted while it was opt-in — and the
// hydrate merge lets that on-disk false override the new `true` default, so the
// flip would miss every upgraded user. Turn it on exactly ONCE, guarded by
// gpuDefaultOnMigrated: an on-disk false becomes true so the default applies.
// A user who unticks it AFTER this has fired is respected (the guard has already
// set). Caveat accepted (owner, 2026-08-22): a genuine opt-out is
// indistinguishable from the baked default, so both are moved to on once; the
// owner's call is that GPU rendering is on for everyone now.
export function migrateGpuDefaultOn(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  if (settings.gpuDefaultOnMigrated) return { settings, changed: false }
  const terminal = { ...settings.terminal }
  if (terminal.gpuRendering === false) terminal.gpuRendering = true
  return { settings: { ...settings, terminal, gpuDefaultOnMigrated: true }, changed: true }
}

// 2.1.3-beta.38 (crash recovery phase 7, moved into beta.38 by the owner's
// 13 Dec decision: everyone moves to the helper): agent sessions through the
// session helper flipped from opt-in to default-on. A saved false cannot be
// told from the old baked default the hydrate merge persisted, so, as GPU
// rendering did (#374), it is moved to on exactly ONCE, guarded by
// agentHelperDefaultOnMigrated; an off chosen after that stays. Main reads the
// same rule before this save lands (app-wiring.ts agentSessionsThroughHelperIn),
// so the first start after the update is already on.
export function migrateAgentHelperDefaultOn(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  if (settings.agentHelperDefaultOnMigrated === true) return { settings, changed: false }
  return { settings: { ...settings, agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true }, changed: true }
}

// 2.1.3-beta.39 (Agent tools): Agent Canvas is always on while the master is
// on, so its saved switch is deleted, whatever its value, once. An absent key
// is its own guard, so no flag is added and a second start changes nothing.
// Main never reads the key (the canvas tools follow the master alone), so the
// first start after the update is already on before this save lands (the
// pattern migrateAgentHelperDefaultOn records).
export function migrateCanvasAlwaysOn(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  const tools = settings.conductorTools as Record<string, unknown> | undefined
  if (!tools || !Object.hasOwn(tools, 'canvas')) return { settings, changed: false }
  const { canvas: _dropped, ...rest } = tools
  return { settings: { ...settings, conductorTools: rest as unknown as ConductorToolsSettings }, changed: true }
}

// 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): the pins an install starts with, decided once.
// Someone who updates already had the bar (every group on it), so their pins are {'*': true}, the bar they know; a new
// install gets {'*': false}, the fold. A saved pin is kept, whatever kind of install this is, and a saved value that is not
// a map of pins reads as absent. The key itself is its own guard (no flag): the second start finds it and changes nothing.
export function migrateStatusPins(settings: AppSettings, install: { upgrader: boolean }): { settings: AppSettings; changed: boolean } {
  const saved: unknown = settings.statusPins
  if (typeof saved === 'object' && saved !== null && !Array.isArray(saved)) return { settings, changed: false }
  return { settings: { ...settings, statusPins: { '*': install.upgrader } }, changed: true }
}

// Owner decision 2026-09-26: every user who updates chooses again whether they
// use Codex; nothing carries over from the earlier Codex setting. A saved
// `codexEnabled` without `codexAnswered` was written by a build before that
// model, so it is dropped here, once: from then on every reader in this
// process sees the same "not answered yet" a fresh install has, until the
// user answers (which writes both keys). Main ignores such a value on its own
// (the Codex package's answeredKey), so its launch rule never depends on this
// save having landed. Idempotent: with nothing to drop it changes nothing.
export function migrateCodexAnswer(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  if (settings.codexAnswered === true || !Object.hasOwn(settings, 'codexEnabled')) return { settings, changed: false }
  const { codexEnabled: _dropped, ...rest } = settings
  return { settings: rest as AppSettings, changed: true }
}

// Usage track MP6: the footer shows each provider's meters in their own group,
// so its hidden labels are kept per provider (`<provider>:<label>`). An entry
// written before that (a bare label) was Claude Code's, the only provider the
// footer showed, so it becomes `claude:<label>`, once. Idempotent: entries
// already scoped to a provider are kept as they are, duplicates dropped, and a
// list with nothing to change is left untouched.
export function migrateFooterHiddenBuckets(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  const list = settings.footerHiddenUsageBuckets
  if (!Array.isArray(list) || list.length === 0) return { settings, changed: false }
  const out: string[] = []
  for (const entry of list) {
    const e = parseFooterHiddenEntry(entry)
    if (!e) continue
    const scoped = `${e.providerId}:${e.label}`
    if (!out.includes(scoped)) out.push(scoped)
  }
  const changed = out.length !== list.length || out.some((e, i) => e !== list[i])
  return changed ? { settings: { ...settings, footerHiddenUsageBuckets: out }, changed } : { settings, changed: false }
}

/**
 * 2.1.3-beta.31 (plan section 3.1): the Accounts
 * page's saved views and context (`accountViews`, `accountContext`) replace
 * its sort and provider filter (`accountUsageSort`, `accountUsageProvider`).
 * The two old keys are dropped. The old sort has nothing like it in the new
 * design; the old provider filter is the new context's pressed overview tile
 * (`providerId`), so a provider that was chosen carries over as
 * `{ kind: 'availability', providerId }`, unless a context was already saved
 * ('all', or a value that names no provider, was no filter).
 *
 * `accountViews` and `accountContext` are never rewritten here: they are read
 * through accountViewsOf and accountContextOf where they are used, so a rule
 * a newer build saved is not lost for good by this build opening the file.
 * Idempotent: settings with no old key are left untouched, and nothing is
 * added that was not saved.
 */
export function migrateAccountViews(settings: AppSettings): { settings: AppSettings; changed: boolean } {
  if (!Object.hasOwn(settings, 'accountUsageSort') && !Object.hasOwn(settings, 'accountUsageProvider')) return { settings, changed: false }
  const { accountUsageSort: _sort, accountUsageProvider: provider, ...rest } = settings
  const carried: Partial<AppSettings> =
    !Object.hasOwn(settings, 'accountContext') && isProviderId(provider) ? { accountContext: { kind: 'availability', providerId: provider } } : {}
  return { settings: { ...rest, ...carried }, changed: true }
}

/** An account's id in an account key, as main's rule has it. */
const TK_ACCOUNT_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
/** Most accounts the Tokenomics figures leave out, as main's rule has it. */
const TK_EXCLUDED_ACCOUNTS_MAX = 64
/** The accounts the Tokenomics figures leave out, read from a saved value
 *  as main reads it (src/main/tokenomics/tk-types.ts, tkExcludedAccounts,
 *  and a test holds the two to the same answer): each a well-formed account
 *  key, `<provider>:<account id>`, never "not recorded", each once, within
 *  the bound. Anything else in the list, and a value that is not a list, is
 *  dropped, so a hand-edited or damaged value cannot break the Tokenomics
 *  page or Settings (2.1.3-beta.4). */
export function tokenomicsExcludedAccountsOf(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const key of list) {
    if (typeof key !== 'string' || out.includes(key)) continue
    const at = key.indexOf(':')
    if (at <= 0 || !isProviderId(key.slice(0, at)) || !TK_ACCOUNT_ID_RE.test(key.slice(at + 1))) continue
    out.push(key)
    if (out.length >= TK_EXCLUDED_ACCOUNTS_MAX) break
  }
  return out
}

export const useSettingsStore = create<SettingsState>((set) => ({
  settings: { ...DEFAULT_SETTINGS },
  isLoaded: false,

  hydrate: (settings, options) => {
    // The Verbose switch is gone: what a settings file saved for it is left out here, so the next save writes none.
    const { debugMode: _gone, ...saved } = settings as AppSettings & { debugMode?: unknown }
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...saved,
      // The channel main's updater uses (the saved choice, or
      // else this build's own channel), so the title bar chip, the footer pill,
      // Settings and the Review page show it from the first screen. It never
      // sets updateChannelChosen: only the user's own pick does.
      updateChannel: effectiveUpdateChannel(settings, runningAppVersion()),
      // Deep-merge nested objects so users with older saved configs still pick up
      // newly added fields (e.g. statusLine.font/fontSize) instead of getting undefined.
      statusLine: { ...DEFAULT_STATUS_LINE, ...(settings.statusLine || {}) },
      terminal: { ...DEFAULT_TERMINAL_SETTINGS, ...(settings.terminal || {}) },
      conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, ...(settings.conductorTools || {}) },
      watchdog: { ...DEFAULT_WATCHDOG_SETTINGS, ...(settings.watchdog || {}) },
      // keyboardShortcuts joined the deep-merge with #503: a persisted map
      // predating a release lacks that release's new actions, and every
      // consumer that substituted the whole object had its new chords dead
      // (the Sidebar #124 renameSession patch was this same bug).
      keyboardShortcuts: { ...DEFAULT_SHORTCUTS, ...(settings.keyboardShortcuts || {}) },
      typography: migrateTypography(settings),
      // 2.1.3-beta.4: read as main reads it, so the page and Settings only
      // ever see a list of account keys. Left absent when it was not saved.
      ...(Object.hasOwn(settings, 'tokenomicsExcludedAccounts')
        ? { tokenomicsExcludedAccounts: tokenomicsExcludedAccountsOf(settings.tokenomicsExcludedAccounts) }
        : {}),
    }
    const font = migrateV2Font(merged)
    const gpu = migrateGpuDefaultOn(font.settings)
    const codex = migrateCodexAnswer(gpu.settings)
    const footer = migrateFooterHiddenBuckets(codex.settings)
    const views = migrateAccountViews(footer.settings)
    const agents = migrateAgentHelperDefaultOn(views.settings)
    const canvas = migrateCanvasAlwaysOn(agents.settings)
    // Told which kind of install this is (the config hydration does), or it is left as it is: a caller from before the fold, or
    // a test, does not decide a user's pins.
    const pins = options?.upgrader === undefined ? { settings: canvas.settings, changed: false } : migrateStatusPins(canvas.settings, { upgrader: options.upgrader })
    const migrated = pins.settings
    if (font.changed || gpu.changed || codex.changed || footer.changed || views.changed || agents.changed || canvas.changed || pins.changed) {
      // Persist the one-time migrations (including their guard flags) so they run once.
      saveConfigNow('settings', migrated).catch(() => {})
    }
    set({ settings: migrated, isLoaded: true })
  },

  updateSettings: (updates) => {
    let savePromise: Promise<unknown> = Promise.resolve()
    set((state) => {
      const settings = { ...state.settings, ...updates }
      savePromise = saveConfigNow('settings', settings)
      return { settings }
    })
    return savePromise
  }
}))

/** The title bar statuses choice (2.1.3-beta.40, PR 3): the setup page and the Settings row both write it through this one
 *  call, the default alone, so the pin of every group is replaced and none is left over (lib/titleStatus.ts pinsOfChoice). */
export function writePinsChoice(choice: PinsChoice): Promise<unknown> {
  return useSettingsStore.getState().updateSettings({ statusPins: pinsOfChoice(choice) })
}

/** One built-in tool's switch, written over the defaults from the store's
 *  settings as they are now, never as a page last drew them (2.1.3-beta.38):
 *  the Agent tools page writes each of the four keys through this one call
 *  (onboarding's step writes the same shape itself; Agent Canvas has none,
 *  2.1.3-beta.39). */
export function writeConductorToolSwitch(key: keyof ConductorToolsSettings, on: boolean): Promise<unknown> {
  const s = useSettingsStore.getState()
  return s.updateSettings({ conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, ...(s.settings.conductorTools || {}), [key]: on } })
}
