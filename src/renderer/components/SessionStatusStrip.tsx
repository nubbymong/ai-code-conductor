import React, { useState, useMemo, useRef, useEffect } from 'react'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useSettingsStore, DEFAULT_STATUS_LINE } from '../stores/settingsStore'
import { usesCodex } from '../onboarding/provider-choice'
import { RateLimitBar, RateLimitBarPending, RateLimitBarNoReading, RateLimitNotReported } from './terminal/RateLimitBar'
import { tryGetRendererProvider } from '../providers/core'
import { bucketPastReset } from '../../shared/usage-labels'
import { useRenderAtNextReset } from '../hooks/useRenderAtNextReset'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'
import { formatTokens, formatDuration } from '../utils/terminalFormatting'
import { canSwitchAccountForSession } from '../utils/sessionLaunch'
import { useCodexReviewUsage } from '../hooks/useCodexReviewUsage'
import { useHelperTabHost } from '../hooks/useHelperTabHost'
import { useResolvedTheme } from '../hooks/useThemeController'
import { useRegionTypography } from '../hooks/useTypography'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { resolveAccountNameByEmail, middleTruncateEmail } from '../../shared/account-chip-color'
import { useSwitchDialogStore } from './switch-account/SwitchAccountDialog'
import { sessionProviderAccount } from '../utils/accountChip'
import { useProviderAccountChip, useEmailChipColourKey, useSwitchAccountItems } from '../hooks/useAccountChip'
import { resolveIdentityColor } from '../../shared/identity-colors'
import { ItemMenu } from './ui/ItemMenu'
import { modelMenu } from './modelMenu'
import { TabToast } from './TabToast'
import {
  modelGroupsFromRegistry,
  effortsForModel,
  shortModelName,
  isModelActive,
  isWritablePickerValue,
} from '../lib/claude-cli-options'
import { resolvePickedModelId, codexModelShown } from '../../shared/model-registry'
import { useRegistryStore } from '../stores/registryStore'
import AiUsageChip from './github/AiUsageChip'
import { RestartControl } from './RestartControl'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { typeIntoCodexComposer, codexOnAnotherMachine, typeCodexCommandOnMachine, codexFooterShown, codexModelSources, type CodexFooterReading, type CodexTyping } from '../lib/codexComposer'
import { codexModelOptions, codexEffortSupported } from '../codex-models'
import { sessionViewKey } from '../utils/tabViewKeys'
import { typeAtClaudePrompt } from '../lib/claudePrompt'
import type { ProviderId, RemoteUsageNotShown } from '../../shared/types'
import { remoteUsageNotShownText } from '../lib/remoteHelperAccountText'
import {
  STRIP_CLASS,
  STRIP_TELEMETRY_CLASS,
  STRIP_MIDDLE_ROW_CLASS,
  REMOTE_USAGE_NOTE_CLASS,
  STRIP_CONTEXT_CLASS,
  STRIP_CONTEXT_GIVE_CLASS,
  STRIP_CONTEXT_WINDOW_CLASS,
  STRIP_CONTEXT_TRACK_CLASS,
  STRIP_CONTEXT_PCT_CLASS,
  STRIP_FIGURES_GIVE_CLASS,
  STRIP_FIGURES_HOLD_CLASS,
  STRIP_FIGURE_CLASS,
  STRIP_LINES_CLASS,
  STRIP_METERS_CLASS,
  STRIP_TAIL_CLASS,
  STRIP_CONTROLS_CLASS,
  STRIP_CONTROL_PILL_CLASS,
  STRIP_PILL_NOTE_WRAP_CLASS,
  STRIP_PILL_NOTE_CLASS,
} from './session-strip-layout' // why each class is what it is: there (the 1280x768 layout check builds from them)

interface SessionStatusStripProps {
  /** The PTY/session id for THIS terminal. Telemetry is read for this
   *  session and control writes (/model, /compact, ...) target its PTY. */
  sessionId: string
}

/** Defense in depth for the extra-usage block: the main-process sanitiser
 *  already drops a malformed rateLimitExtra, but this render reads
 *  `.usedUsd.toFixed()` etc., so guard the numeric fields at the point of use
 *  too -- a partial object (a hostile SSH host's `{enabled:true}`) must never
 *  reach `.toFixed` and blank the window via the ErrorBoundary (ADR-009 R1). */
function validExtraUsage(e: Session['rateLimitExtra']): e is NonNullable<Session['rateLimitExtra']> {
  return !!e && e.enabled === true
    && typeof e.utilization === 'number' && typeof e.usedUsd === 'number' && typeof e.limitUsd === 'number'
}

// Shared pill styling for the control cluster (Mode / Model / Compact /
// Restart). Token-driven so it tracks both themes and reads as one system
// with the CommandBar command chips. (UAT R2 Task 4.)
const CONTROL_PILL = STRIP_CONTROL_PILL_CLASS

// Stable empty-array reference so the Zustand selector doesn't return a fresh
// [] each render (which would trip the re-render cascade guard).
const EMPTY_HIDDEN: string[] = []

/** How long the strip's note says why a command was not sent, Codex's (P3.8
 *  round 1, C1) or Claude Code's. This name and the note's test id
 *  (codex-command-note) predate the Claude notes; both now serve both CLIs.
 *  The Model pill's note (below) stays as long. */
export const CODEX_NOTE_MS = 6000

// -- A Codex session's Permissions and Model pills --
//
// 2.1.3-beta.31 (aicc_planning#538 change 8): moved here from the command
// row, beside Compact, where Claude Code's Model pill is; the command row is
// then the same row in every harness, and the model is shown once (the
// telemetry no longer shows a Codex session's). Each pill's note sits after
// it and is the first thing in the strip to give way (session-strip-layout's
// STRIP_PILL_NOTE_*), its words kept in the pill's title.

const PILL_STYLE: React.CSSProperties = { background: 'var(--surface-raised)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }
const RESTART_TO_APPLY = 'Restart session to apply'

/** A pill's note, after it: cut to an ellipsis as the strip tightens, its
 *  words in its title. */
function PillNote({ text, testId }: { text: string; testId?: string }) {
  return (
    <span className={STRIP_PILL_NOTE_WRAP_CLASS}>
      <span className={STRIP_PILL_NOTE_CLASS} style={{ color: 'var(--text-muted)' }} role="status" title={text} data-testid={testId}>{text}</span>
    </span>
  )
}

/** P3.8 (L2; round 2, PM1): 'plan' is Claude's Plan mode launch option
 *  (read-only, then Codex's own /plan in its first ready prompt). */
const CODEX_PRESETS = ['read-only', 'standard', 'plan', 'auto', 'unrestricted'] as const
type CodexPreset = typeof CODEX_PRESETS[number]

/**
 * P3.8 round 1 (L1, row 41; the default pending the owner's decision): on a
 * live session the model pill opens Codex's own model-and-effort picker. Codex
 * has no one-line command for a model or an effort (the VM probe: `/model
 * <slug>` is sent as a message and there is no /effort), so a bare `/model` is
 * typed, only at Codex's ready prompt (lib/codexComposer.ts); the choice is
 * made in Codex's picker, keeping the conversation, and the strip then shows
 * what Codex reports.
 *
 * CXF38 (2.1.3-beta.38): the name and the level are codexModelShown's (the
 * footer's, else the reported, else the config's), drawn with the Claude
 * pill's parts: the name, then the level muted after it; `level` is null when
 * the status line's showEffort is off, or when no model is named (the pill
 * reads "Default"), as on Claude's (hasModelLabel).
 */
function CodexModelPill({ sessionId, name, level, onMachine }: { sessionId: string; name: string; level: string | null; onMachine: boolean }) {
  const [note, setNote] = React.useState<string | null>(null)
  const pending = React.useRef<CodexTyping | null>(null)
  // 2.1.3-beta.25 plan phase 3: the tab the pill is for now, for main's answer
  // to a press on a session on another machine (null once it goes).
  const shown = React.useRef<string | null>(sessionId)
  shown.current = sessionId
  React.useEffect(() => () => { pending.current?.cancel(); pending.current = null; shown.current = null }, [sessionId])
  React.useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), CODEX_NOTE_MS)
    return () => clearTimeout(t)
  }, [note])
  const title = "Model and effort: opens Codex's own picker"
  return (
    <>
      <button
        type="button"
        onClick={() => {
          // 2.1.3-beta.25 plan phase 3 (aicc_planning#481): on another
          // machine main types it, reading the holder's screen there with the
          // stricter check (lib/codexComposer.ts typeCodexCommandOnMachine).
          if (onMachine) {
            const pressedOn = sessionId
            setNote(null)
            void typeCodexCommandOnMachine(sessionId, '/model').then((n) => { if (shown.current === pressedOn) setNote(n) })
            return
          }
          const typing = typeIntoCodexComposer(sessionId, '/model')
          if (typing.typed) { pending.current = typing; setNote(null) } else setNote(typing.reason ?? null)
        }}
        className={`${CONTROL_PILL} shrink-0`}
        style={PILL_STYLE}
        title={note ? `${title}. ${note}` : title}
        data-testid="codex-model-pill"
      >
        {name}
        {level && (
          <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
            {level}
          </span>
        )}
      </button>
      {note && <PillNote text={note} testId="codex-model-note" />}
    </>
  )
}

/** P3.8 (row 39): the registry's Codex models (the installed Codex's own list
 *  once main has read it, aicc_planning#362), as the session dialog offers
 *  them ('' = Default: Codex's own choice). For a session with no live run:
 *  the choice applies at its next start. */
function CodexModelDropdown({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const [dirty, setDirty] = React.useState(false)
  const registry = useRegistryStore((s) => s.registry)
  return (
    <>
      <select
        value={value}
        onChange={(e) => { setDirty(true); onChange(e.target.value) }}
        className={`${CONTROL_PILL} shrink-0`}
        style={PILL_STYLE}
        aria-label="Model"
        title={dirty ? `Model, at the next start. ${RESTART_TO_APPLY}` : 'Model, at the next start'}
        data-testid="codex-model-select"
      >
        {codexModelOptions(registry, value).map((m) => (<option key={m.value || 'default'} value={m.value}>{m.label}</option>))}
      </select>
      {dirty && <PillNote text={RESTART_TO_APPLY} />}
    </>
  )
}

/** How often the shown live Codex session's footer is read. */
const FOOTER_READ_MS = 1000

const sameFooter = (a: CodexFooterReading | null | undefined, b: CodexFooterReading | null | undefined): boolean =>
  !!a && !!b && a.model === b.model && a.level === b.level && a.planMode === b.planMode

/**
 * P3.8 rounds 2 and 3 (PM1, T19), CXF38 (2.1.3-beta.38): Codex's own footer
 * on the shown tab's live run, read once a second while `active` (the footer
 * row under its composer, by the typing gate's rule and the session's
 * models): its model, its level and its Plan mode, for the Model pill and the
 * Permissions pill alike. The last reading holds while no footer shows (a
 * popup or a prompt is up) and goes with the run; it is written to the tab's
 * record only when it changed (for the sidebar card; runtime only). null
 * until one is read on this run.
 */
function useCodexFooterReading(session: Session | null, active: boolean): CodexFooterReading | null {
  const sessionId = session?.id ?? null
  const run = active && session ? session.createdAt : null
  const [held, setHeld] = React.useState<{ sessionId: string; run: number; reading: CodexFooterReading } | null>(null)
  React.useEffect(() => {
    if (sessionId === null || run === null) return
    const read = () => {
      const now = codexFooterShown(sessionId)
      if (now === null) return
      setHeld((prev) => (prev && prev.sessionId === sessionId && prev.run === run && sameFooter(prev.reading, now) ? prev : { sessionId, run, reading: now }))
      const store = useSessionStore.getState()
      const record = store.sessions.find((x) => x.id === sessionId)
      if (record && record.createdAt === run && !sameFooter(record.codexFooter, now)) store.updateSession?.(sessionId, { codexFooter: now })
    }
    read()
    const t = setInterval(read, FOOTER_READ_MS)
    return () => clearInterval(t)
  }, [sessionId, run])
  if (sessionId === null || run === null) return null
  if (held && held.sessionId === sessionId && held.run === run) return held.reading
  return session?.codexFooter ?? null
}

function PermissionsPresetDropdown({ footer, live, launched, value, onChange }: { footer: CodexFooterReading | null; live: boolean; launched?: CodexPreset; value: CodexPreset; onChange: (next: CodexPreset) => void }) {
  const [dirty, setDirty] = React.useState(false)
  // P3.8 round 3 (PB1): a live run is compared with the preset it launched
  // with (main's record, per run), so the hint and the label survive a
  // remount: "Restart session to apply" while the choice differs from the
  // run. Without that record (a stopped session) a change made here is.
  const known = live && launched !== undefined
  const pendingRestart = known ? launched !== value : dirty
  // P3.8 rounds 2 and 3 (PM1): a Plan mode run starts read-only and is in
  // Codex's Plan mode only while its footer says so; the pill says which,
  // for a run launched in Plan mode and still set to it. Any other choice
  // reads as chosen.
  const truthful = known && launched === 'plan' && value === 'plan'
  const planShown = truthful && footer ? footer.planMode : null
  const label = (p: CodexPreset): string => (p === 'plan' && truthful && planShown !== true ? 'read-only (Plan mode off)' : p)
  const planTitle = truthful ? (planShown === true ? "In Codex's Plan mode (read-only)" : 'Read-only; Codex is not in Plan mode: type /plan to plan, /permissions to change what it may do') : 'Permissions'
  return (
    <>
      <select
        value={value}
        onChange={(e) => { setDirty(true); onChange(e.target.value as CodexPreset) }}
        className={`${CONTROL_PILL} shrink-0`}
        style={PILL_STYLE}
        aria-label="Permissions"
        title={pendingRestart ? `${planTitle}. ${RESTART_TO_APPLY}` : planTitle}
        data-testid="codex-permissions-pill"
      >
        {CODEX_PRESETS.map((p) => (<option key={p} value={p}>{label(p)}</option>))}
      </select>
      {pendingRestart && <PillNote text={RESTART_TO_APPLY} />}
    </>
  )
}

/** 2.1.3-beta.19 section 3 (aicc_planning#434): the strip's note for a tab
 *  through the session helper, in place of the per-model weekly bars and
 *  extra usage it cannot show (main's reason, session.remoteUsageNotShown),
 *  or nothing. Never an empty or zero bar. In the words of the tab's
 *  provider (2.1.3-beta.25 plan phase 5 fix round 1: a Codex session's has no
 *  extra usage to speak of). */
function RemoteUsageNote({ why, provider }: { why: RemoteUsageNotShown | undefined; provider: ProviderId | undefined }) {
  const text = why ? remoteUsageNotShownText(why, provider) : undefined
  if (!text) return null
  return (
    <span className={REMOTE_USAGE_NOTE_CLASS} style={{ color: 'var(--text-muted)' }} title={text.title} data-testid="remote-usage-not-shown">{text.label}</span>
  )
}

/** An account named by its email alone, as the header names a remote one:
 *  its profile name or alias, else the email cut in the middle. */
function nameByEmail(email: string, profiles: Parameters<typeof resolveAccountNameByEmail>[1], aliases: Record<string, string> | undefined): string {
  const r = resolveAccountNameByEmail(email, profiles, aliases)
  return r === email ? middleTruncateEmail(email) : r
}

// SessionStatusStrip (v2 shell, UAT R2): the per-session telemetry + controls
// band. Lives directly above the command rows, under the terminal -- the old
// ContextBar position. Replaces the MIDDLE + RIGHT zones that briefly lived in
// the app-level BottomBar; the bar is now a slim global runtime footer.
//
// Rendered per-terminal from TerminalView (Claude/Codex primary pane only),
// so the telemetry and the Mode/Model/Compact/Restart writes always key off
// THIS terminal's session -- not whatever the globally-active session is.
//
// 2.1.3-beta.32 (planning #553, lane L19): the tab's toast rises out of the
// strip's top-left corner. Its anchor is a line of no height drawn just
// above the strip (components/TabToast.tsx), so a notice takes no room and
// the strip and the terminal above it never move. It is drawn when the strip
// itself is not (a provider with nothing to show), above the command row.
export default function SessionStatusStrip({ sessionId }: SessionStatusStripProps) {
  return (
    <>
      <TabToast key={sessionId} sessionId={sessionId} />
      <SessionStatusStripBand sessionId={sessionId} />
    </>
  )
}

function SessionStatusStripBand({ sessionId }: SessionStatusStripProps) {
  const session = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId) || null)
  const updateSession = useSessionStore((s) => s.updateSession)
  const sl = useSettingsStore((s) => s.settings.statusLine) || DEFAULT_STATUS_LINE
  // Whole-band scale/family for the Status-bars region (Font & Size page). Applied
  // to the OUTER wrapper so telemetry AND the control pills move together.
  const statusType = useRegionTypography('status')
  // Usage buckets the user hid (denylist by label). Empty/absent = show all.
  const hiddenBuckets = useSettingsStore((s) => s.settings.hiddenUsageBuckets) ?? EMPTY_HIDDEN
  // Master status-line switch (onboarding p4 / Settings). Gates ONLY the
  // telemetry band; the Claude controls cluster (Mode/Model/Restart/account)
  // stays regardless. Absent (pre-upgrade config) means on.
  const statusLineEnabled = useSettingsStore((s) => s.settings.statusLineEnabled ?? true)
  // The review count of this session's Codex reviews. Every local Claude
  // session with a real project folder registers for codex_review; main
  // offers the tool per connection only while the built-in tools and the
  // Codex review switch are on, Codex is on and a Codex account can run the
  // review. The count shows only once a review has run, so this polls
  // whenever Codex is on and the session could have asked. On means the user
  // said yes: an unanswered Codex (no saved value) is not set up, and main
  // offers no Codex review for it.
  const codexReviewOn = useSettingsStore((s) => usesCodex(s.settings))
  const codexReviewEligible = codexReviewOn && session?.provider === 'claude' && !session?.shellOnly && session?.sessionType !== 'ssh'
  const codexReview = useCodexReviewUsage(codexReviewEligible ? sessionId : null)
  // 2.1.3-beta.33 (lane V3, from lane V1; the approved "Notices and dialogs"
  // mockup v1): while the tab is not live (re-attaching, restarting, or its
  // link off: stores/tabLinkStore.ts) the strip's account, telemetry and
  // controls are held back to .4 (styles.css, [data-strip][data-link]) and
  // take no press; Restart is raised while it restarts. Eased, and instant
  // under reduced motion (--m-light).
  const link = useTabLinkStore((s) => s.links[sessionId])
  const theme = useResolvedTheme()
  // Account identity resolved by LIVE email so a mid-session /login instantly
  // reflects the new account name/colour without a respawn. Selector form
  // (never destructure the whole store).
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const accountColourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  // Mid-session account switch (respawn + resume): gated on having at least 2
  // accounts of the session's provider (need a real choice). Selector form on
  // every read so the strip never re-renders on unrelated store churn.
  // P3.6 (row 22): one list for every provider (utils/switchAccountItems).
  // Only the list, the chip and its colour are read from the account list
  // (hooks/useAccountChip): a change elsewhere in it re-renders nothing here.
  // 2.1.3-beta.20 section 5 (frame 3): a tab through the session helper
  // switches too, its list marking each account's sign-in on its machine.
  const helperTab = useHelperTabHost(session)
  const switchItems = useSwitchAccountItems(session, { profiles, aliases: accountAliases }, helperTab.host)
  // P3.6 (row 20): a session that runs under a registry account (Codex) shows
  // that account's identity chip, by the footer's label rule.
  const providerChip = useProviderAccountChip(session)
  const emailColourKey = useEmailChipColourKey(session?.accountEmail, { profiles, overrides: accountColourOverrides }, session?.accountColour)
  const canSwitchAccount = canSwitchAccountForSession({ provider: session?.provider, isSsh: !!session?.sshConfig, viaHelper: helperTab.viaHelper, shellOnly: !!session?.shellOnly, profileCount: profiles.length, providerAccountCount: switchItems.length })
  const registry = useRegistryStore((s) => s.registry)
  // CXF38: the shown tab's Codex footer, read once a second while its run is
  // live (useCodexFooterReading).
  const isCodexSession = !!session && session.provider === 'codex'
  const codexFooter = useCodexFooterReading(session, isCodexSession && !session.ptyExited && !session.neverStarted)
  // Copilot AI-credit meter gate. The chip self-gates on githubAiUsageEnabled
  // (returns null when off), so we read the same flag here to avoid rendering
  // an orphaned separator with no chip after it.
  const aiMeterEnabled = useSettingsStore((s) => s.settings.githubAiUsageEnabled)

  const [openPicker, setOpenPicker] = useState<'model' | null>(null)
  // The Model pill: its menu (15) opens from it, on the one menu part.
  const [modelPill, setModelPill] = useState<HTMLButtonElement | null>(null)
  const [lastEffort, setLastEffort] = useState<string | null>(null)
  // An unset provider is Claude Code's, here and in the 5-hour window's title.
  const providerId = session?.provider ?? 'claude'
  const isClaude = providerId === 'claude'
  // Usage track MP6: a session of an account-attributed provider (Codex) is
  // billed by its registry account: the one it runs under, else the provider
  // default. An API-key account is billed per token and reports no allowance.
  // A session on another machine is billed by no account of this computer
  // (2.1.3-beta.25 phase 2): it runs on the account its record names, signed
  // in on that machine (or on the machine's own sign-in), and this computer
  // reads no allowance for it here, so it is never per-token here. Its chip
  // is providerAccountChip's (machineSessionAccount).
  const perToken = useProviderAccountsStore((s) => {
    if (isClaude || !session) return false
    return sessionProviderAccount({ provider: session.provider, providerAccountId: session.providerAccountId, sessionType: session.sessionType }, s.snapshot)?.authMethod === 'apiKey'
  })
  // D2: a window whose reset passes while the session is idle turns to "no
  // reading since" on time.
  const resets = useMemo(() => {
    const out = (session?.usageBuckets ?? []).map((b) => b.resetsAt).filter(Boolean)
    if (session?.rateLimitCurrentResets) out.push(session.rateLimitCurrentResets)
    if (session?.rateLimitWeeklyResets) out.push(session.rateLimitWeeklyResets)
    return out
  }, [session?.usageBuckets, session?.rateLimitCurrentResets, session?.rateLimitWeeklyResets])
  useRenderAtNextReset(resets)

  // Model rows are grouped now (alias rows, then the pinned versions under each
  // family, #385), so the popover has N model sections instead of one. The
  // Effort section is whatever follows them — onModel dispatches on that
  // boundary, never on a hardcoded index.
  const modelGroups = useMemo(() => modelGroupsFromRegistry(registry), [registry])

  // P3.8 round 1 (row 61; C1, C2, C3): Compact on a Codex session types
  // Codex's own /compact only into its ready, empty composer, and presses
  // Enter only in the same run once the composer holds exactly /compact
  // (lib/codexComposer.ts, from the VM probe's screens); otherwise it types
  // nothing and says why. App renders one strip, re-pointed at whichever tab
  // is shown: a press's pending Enter belongs to the session it was pressed
  // on, and is dropped when the strip is re-pointed or goes away.
  const pendingCodexCommand = useRef<CodexTyping | null>(null)
  const [commandNote, setCommandNote] = useState<string | null>(null)
  // 2.1.3-beta.25 plan phase 3: the tab the strip shows now, for main's answer
  // to a press on a Codex session on another machine (null once it goes).
  const shownSession = useRef<string | null>(sessionId)
  shownSession.current = sessionId
  useEffect(() => () => {
    pendingCodexCommand.current?.cancel()
    pendingCodexCommand.current = null
    shownSession.current = null
    setCommandNote(null)
  }, [sessionId])
  useEffect(() => {
    if (!commandNote) return
    const t = setTimeout(() => setCommandNote(null), CODEX_NOTE_MS)
    return () => clearTimeout(t)
  }, [commandNote])
  // On a Claude session, Compact, a model and an effort type their line into
  // Claude Code only at its ready, empty prompt (lib/claudePrompt.ts, reading
  // the live screen); otherwise nothing is typed and the strip says why, as
  // for Codex. True when the line was typed.
  const typeForClaude = (line: string): boolean => {
    const typing = typeAtClaudePrompt(sessionId, line)
    setCommandNote(typing.typed ? null : (typing.reason ?? null))
    return typing.typed
  }
  const onCompact = () => {
    if (isClaude) { typeForClaude('/compact\n'); return }
    // 2.1.3-beta.25 plan phase 3 (aicc_planning#481): on another machine
    // main types it, reading the holder's screen there with the stricter
    // check (lib/codexComposer.ts typeCodexCommandOnMachine); its answer is
    // said only while the strip still shows the tab it was pressed on.
    if (codexOnAnotherMachine(session)) {
      const pressedOn = sessionId
      setCommandNote(null)
      void typeCodexCommandOnMachine(sessionId, '/compact').then((note) => {
        if (shownSession.current === pressedOn) setCommandNote(note)
      })
      return
    }
    const typing = typeIntoCodexComposer(sessionId, '/compact')
    if (typing.typed) {
      pendingCodexCommand.current = typing
      setCommandNote(null)
    } else {
      setCommandNote(typing.reason ?? null)
    }
  }
  const onModel = (si: number, v: string) => {
    // These values are written straight into a live PTY as a slash-command
    // LINE, with no schema in front of them. Pinned rows are derived from the
    // registry and `registry-overlay.json` is hand-editable, so hold picker
    // values to the same charset the `--model` IPC boundary enforces rather
    // than trusting the row (ADR-009 MINOR on #404).
    if (!isWritablePickerValue(v)) {
      // eslint-disable-next-line no-console
      console.warn('[model-picker] refusing to write a picker value outside the accepted charset:', v)
      setOpenPicker(null)
      return
    }
    if (si < modelGroups.length) {
      typeForClaude(`/model ${v}\n`)
    } else if (typeForClaude(`/effort ${v}\n`)) {
      setLastEffort(v)
      // Persist the chosen effort on the session so it shows (and stays) in the
      // status strip next to the model name. Without this, /effort was written to
      // the PTY but session.effortLevel never updated, so the strip showed nothing
      // after a mid-session effort change. Only an effort actually typed is kept.
      updateSession(sessionId, { effortLevel: v as Session['effortLevel'] })
    }
    setOpenPicker(null)
  }
  // While the tab is not live no control of the strip takes a press, by
  // pointer or by key (lane V3, b3): a picker would write to a CLI that is
  // not there yet. Restart too, while the tab re-attaches or its link is off:
  // the tab's notice offers Retry, and the session menu keeps its Restart.
  const holdWhileLinked = (e: React.SyntheticEvent) => {
    if (!useTabLinkStore.getState().links[sessionId]) return
    // 2.1.3-beta.34 (Restart session v2): Disconnected's Reconnect, on a tab
    // this computer's session helper holds, is the one control that takes a
    // press while the link is off (HeldReconnect).
    if ((e.target as Element | null)?.closest?.('[data-held-reconnect="live"]')) return
    e.preventDefault()
    e.stopPropagation()
  }

  if (!session) return null

  // Terminal-only (shell) sessions get just a Restart control, in the same
  // bottom-right position and styling as a Claude session — no telemetry and no
  // Claude-only Model/Compact/account controls (those write slash-commands a raw
  // shell would not understand). Its restart is the tab's (kill
  // PTY + remount → generic respawn, skipping the resume picker). Placed before
  // the status-line guard so Restart shows regardless of the status-line toggle.
  if (session.shellOnly) {
    return (
      <div
        className={STRIP_CLASS}
        style={{ background: 'var(--surface-raised)', color: 'var(--text-on-chrome)', borderColor: 'var(--border-subtle)' }}
        data-strip=""
        data-link={link}
      >
        <div className="flex-1" aria-hidden />
        <div className="flex items-center shrink-0" data-strip-ctrl="" onClickCapture={holdWhileLinked}>
          {/* 2.1.3-beta.34 (Restart session v2): the one Restart, with its warning. */}
          <RestartControl session={session} viaHelper={false} pillClass={CONTROL_PILL} />
        </div>
      </div>
    )
  }

  // P3.8 (row 61): a Codex session's strip has the controls cluster too
  // (Compact and Restart; its Model pill is not built yet), so with the master
  // off it keeps them, as a Claude session's does. A provider with no controls
  // and nothing at the far left collapses the band.
  const hasControls = isClaude || isCodexSession
  if (!statusLineEnabled && !hasControls && !(canSwitchAccount || (sl.showAccount && providerChip))) return null
  // 2.1.3-beta.31 (aicc_planning#538 change 8): a Codex session's Permissions
  // and Model pills, in the controls (the only other provider with them).
  const codexOptions = hasControls && !isClaude ? session.codexOptions : undefined
  // CXF38: the Codex session's model and level for its Model pill, by the rule
  // the sidebar card reads too (shared/model-registry.ts codexModelShown).
  const codexShown = codexOptions
    ? codexModelShown(registry, { ...codexModelSources(session), footer: codexFooter }, { configuredLevel: true })
    : { name: null, level: null }

  // "The meters should appear, but nothing has arrived yet." Shimmering forever
  // on a session that has nothing to say is worse than the blank it replaces, so
  // this excludes the cases that will never report: a shell-only session runs
  // no provider, a disconnected one is finished, and (usage track MP6, any
  // provider that reports usage) one whose provider said nothing will report
  // it, or whose account is billed per token.
  //
  // Deliberately NOT re-checking statusLineEnabled here. The whole telemetry
  // band below is already inside `{statusLineEnabled ? ... }`, so a clause for
  // it would be unreachable -- verified by mutation: deleting it changes no test
  // result. The footer needs its own check because it has no such wrapper.
  // Its one use is the branch where neither window has arrived, so the weekly
  // field needs no clause here (2.1.3-beta.19 fix round 5's review).
  const awaitingStatusline =
    !session.shellOnly &&
    session.status !== 'disconnected' &&
    session.usageUnavailable !== 'no-reading' &&
    !perToken &&
    (session.usageBuckets == null || session.usageBuckets.length === 0) &&
    session.rateLimitCurrent == null

  // The share used: the tokens over Claude Code's auto-compact level where the
  // session has one below its window, else over the window (planning #525,
  // statusContextReading), so the bar, the percentage and the colour all
  // measure up to where Claude Code compacts.
  const pct = session.contextPercent ?? 0
  // The share as shown, a whole percent. The share itself is unrounded (the
  // tokens over the level or the window, planning #524), so the colour reads
  // the shown figure: 69.6 shows as 70% in the 70% colour, as the card does.
  const shownPct = Math.round(pct)
  // Context-meter thresholds: >85 danger, >=70 warning -- carried over from
  // the BottomBar middle zone verbatim.
  const ctxColor = shownPct > 85 ? 'var(--status-danger)' : shownPct >= 70 ? 'var(--status-warning)' : 'var(--text-muted)'

  // The token figure and the context meter beside it (planning #525). With an
  // auto-compact level the figure is "258k / 400k (1.0m)": the tokens over the
  // level, then the window in brackets. Where the meter's track is drawn, the
  // window is its own element in the meter's give box, so it drops, whole,
  // once the track is at its floor and the strip is still too narrow
  // (session-strip-layout.ts, STRIP_CONTEXT_GIVE_CLASS); the figure's title
  // then still names the window. With no level the figure is "258k / 1.0m"
  // and nothing drops from it.
  const showTokenFigure = !!(sl.showTokens && session.inputTokens != null && session.contextWindowSize)
  const showContextMeter = sl.showContextBar && session.contextPercent != null
  const tokensOverLevel = showTokenFigure && session.autoCompactLevel != null
    ? `${formatTokens(session.inputTokens!)} / ${formatTokens(session.autoCompactLevel)}`
    : null
  const windowInBrackets = tokensOverLevel != null ? ` (${formatTokens(session.contextWindowSize!)})` : null
  const windowGivesWay = windowInBrackets != null && showContextMeter

  // The row's last figures, in their own give box (planning #526): on a
  // narrow strip the duration drops first, then the lines changed (+ and -
  // together), then the cost, each whole (session-strip-layout.ts,
  // STRIP_FIGURES_GIVE_CLASS). The box's title names every figure it holds,
  // one to a line, so one that dropped is one hover away; the cost, the one
  // figure that stays on screen longest, carries its own title as its first
  // line and the other figures after it, so hovering it shows them too.
  const costText = sl.showCost && session.costUsd != null ? `API eq $${session.costUsd.toFixed(4)}` : null
  const linesAddedText = sl.showLinesChanged && session.linesAdded != null ? `+${session.linesAdded}` : null
  const linesRemovedText = sl.showLinesChanged && session.linesRemoved ? `-${session.linesRemoved}` : null
  const linesText = [linesAddedText, linesRemovedText].filter((t): t is string => t != null).join(' ')
  const durationText = sl.showDuration && session.totalDurationMs != null ? formatDuration(session.totalDurationMs) : null
  const linesLine = linesText ? `Lines changed ${linesText}` : null
  const durationLine = durationText != null ? `Duration ${durationText}` : null
  const figuresTitle = [costText, linesLine, durationLine].filter((t): t is string => t != null).join('\n')
  const costOwnTitle = isClaude ? 'API equivalent cost (not billed on Max plan)' : perToken ? 'Estimate at API list prices' : 'API-equivalent estimate'
  const costTitle = [costOwnTitle, linesLine, durationLine].filter((t): t is string => t != null).join('\n')

  // Model pill label: the real short model name, never a bare confusing
  // "default". Falls back to a muted "model" placeholder when unknown.
  //
  // `session.modelName` is the statusline display_name, which is undefined at
  // spawn and reset to undefined on every restart — so on its own the pill
  // showed the placeholder until the first tick even though session.model
  // already held the exact id the user picked. Fall back to it, as
  // SessionRow.tsx:56 does. The registry is passed so a PINNED selection shows
  // its curated name ("Opus 4.8 Fast", not a regex-flattened "Opus 4.8") — #385.
  const activeModelReading = session.modelName ?? session.model ?? ''
  const rawModelLabel = shortModelName(activeModelReading, registry)
  const hasModelLabel = !!activeModelReading && rawModelLabel !== 'default'
  const modelLabel = hasModelLabel ? rawModelLabel : 'model'
  // Effort gating needs a model the registry can place EXACTLY. The statusline
  // reading ("Opus 4.6") only ever pattern-matches, which buildEffortRows
  // deliberately distrusts, so gating would be inert here; the spawn-time id
  // resolves exactly, and the label lookup keeps it right after a mid-session
  // /model change (#385).
  const effortModelId = resolvePickedModelId(registry, session.modelName, session.model)

  // Account chip (always-on when the session has a resolved account). Name
  // and colour are resolved by live email: a mid-session /login that updates
  // session.accountEmail immediately shows the right name/colour. Override
  // wins over the spawn-time colour key.
  // A Codex session's is its registry account's (providerChip, above).
  // 2.1.3-beta.25 plan phase 5 fix round 1 (the phase 4 leftover): one on
  // another machine is named as Claude Code's remote tab is: its account's
  // chip when its record names one (the email Codex there is signed in as in
  // the title), else, on the machine's own sign-in, by that email, which its
  // start read on the machine (session.accountEmail).
  const machineEmail = !isClaude && !providerChip && session.sessionType === 'ssh' ? session.accountEmail : undefined
  const accountName = !isClaude
    ? (providerChip?.name ?? (machineEmail ? nameByEmail(machineEmail, profiles, accountAliases) : null))
    : session.accountEmail
      ? resolveAccountNameByEmail(session.accountEmail, profiles, accountAliases)
      : null
  // P3.6 (row 7): the identity's colour when the account list names it
  // (utils/accountChip), else the email override as before.
  const accountDot = resolveIdentityColor(
    providerChip ? providerChip.colourKey : emailColourKey,
    theme,
  )
  const accountTitle = providerChip ? providerChip.title : session.accountEmail

  return (
    <div
      className={STRIP_CLASS}
      style={{ background: 'var(--surface-raised)', color: 'var(--text-on-chrome)', borderColor: 'var(--border-subtle)', ...statusType }}
      data-strip=""
      data-link={link}
    >
      {/* Account — ALWAYS the far-left item of the strip (owner UX, live testing
          2026-08-31). Rendered as the FIRST child, before the statusLineEnabled
          split, so it sits at the absolute left whether or not the telemetry band
          is on. One element, never doubled: the interactive switch pill when the
          account is switchable (multi-account local — a control, so not gated on
          sl.showAccount), otherwise
          the read-only chip (single-account / SSH — honours sl.showAccount).
          Previously this was split between the telemetry cluster (chip) and the
          controls cluster (pill), so the account jumped left/right by session.
          2.1.3-beta.33 (lane V1, L8's open point 2; the approved Switch
          Account menu and dialog mockup v3): the pill opens the one Switch
          Account dialog, as the session menu's "Other accounts..." does
          (switch-account/SwitchAccountDialog.tsx), not a list of its own. */}
      {canSwitchAccount ? (
        <div className="shrink-0" data-strip-acct="" onClickCapture={holdWhileLinked}>
          <button
            onClick={() => useSwitchDialogStore.getState().open(sessionId)}
            aria-haspopup="dialog"
            data-testid="strip-account-pill"
            className={CONTROL_PILL}
            style={{
              background: 'var(--surface-raised)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-overlay)'; e.currentTarget.style.color = 'var(--text-primary)' }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--surface-raised)'; e.currentTarget.style.color = 'var(--text-secondary)' }}
            title="Switch account (respawns + resumes this session)"
          >
            <span className="flex items-center gap-1">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: accountDot }}
                aria-hidden
              />
              <span className="truncate max-w-[16rem]">{accountName ?? 'Account'}</span>
            </span>
          </button>
        </div>
      ) : sl.showAccount && accountName ? (
        <span
          className="flex items-center gap-1 shrink-0"
          style={{ color: 'var(--text-muted)' }}
          title={accountTitle}
          data-testid="account-chip"
          data-strip-acct=""
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: accountDot }}
            aria-hidden
          />
          <span className="truncate max-w-[14rem]">{accountName}</span>
        </span>
      ) : null}

      {/* Telemetry. The whole strip (this cluster + the controls) scales as one
          via the Status-bars region on the Font & Size page (zoom on the outer
          wrapper), so there is no per-element font size here anymore -- that split
          was exactly what made the pills stay a different size from the text.
          With the master switch off, a bare spacer keeps the controls cluster
          right-aligned. */}
      {statusLineEnabled ? (
      <>
      {/* PR 763 fix round 10: the text row, then the meters after it, not at
          its end where its cut falls (session-strip-layout.ts says what gives
          way, and in what order). */}
      <div className={STRIP_TELEMETRY_CLASS} data-strip-tele="">
      <div className={STRIP_MIDDLE_ROW_CLASS}>
        {/* Bug 6: for Claude the interactive Model pill (controls cluster, right)
            is the single home for the model + effort, so the read-only telemetry
            copy would double it. Since 2.1.3-beta.31 a Codex session's Model
            pill is there too (aicc_planning#538 change 8); a session of another
            provider, with no pill, keeps this. */}
        {sl.showModel && session.modelName && !isClaude && !codexOptions && (
          <span className="font-medium truncate shrink-0">
            {session.modelName}
            {/* v1.5.13: surface effort level next to the model name. Codex
                uses reasoningEffort (set by its statusline bridge); Claude
                uses effortLevel (config-time, set when the user pinned
                --effort in Edit Config). Show whichever is set; Codex
                wins on the rare case both are populated. */}
            {/* Effort renders as a suffix of the model name ("Sonnet xhigh"),
                so it is intentionally also gated by showModel above -- an
                orphaned effort with no model would look broken. */}
            {sl.showEffort && (session.reasoningEffort || session.effortLevel) && (
              <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                {session.reasoningEffort || session.effortLevel}
              </span>
            )}
          </span>
        )}
        {/* Account moved to the far-left of the strip (first child, above) — it
            is no longer part of the telemetry cluster. */}
        {/* The tokens over what the share is of: "258k / 400k (1.0m)", the
            auto-compact level with the window in brackets, where the session
            has a level below its window (planning #525); else "258k / 1.0m".
            Beside the meter's track, the window is drawn in the meter's give
            box (below), and may drop; the title keeps the whole figure. */}
        {showTokenFigure && (
          <span
            className="tabular-nums shrink-0"
            data-testid="strip-context-figure"
            title={windowGivesWay ? `${tokensOverLevel}${windowInBrackets}` : undefined}
          >
            {tokensOverLevel == null
              ? `${formatTokens(session.inputTokens!)} / ${formatTokens(session.contextWindowSize!)}`
              : windowGivesWay ? tokensOverLevel : `${tokensOverLevel}${windowInBrackets}`}
          </span>
        )}
        {showContextMeter && (
          <span className={STRIP_CONTEXT_CLASS} data-testid="strip-context">
            <span className={STRIP_CONTEXT_GIVE_CLASS} data-testid="strip-context-give">
              {windowGivesWay && (
                <span className={STRIP_CONTEXT_WINDOW_CLASS} data-testid="strip-context-window">{windowInBrackets}</span>
              )}
              <span className={STRIP_CONTEXT_TRACK_CLASS} data-testid="strip-context-track" style={{ background: 'var(--surface-sunken)' }}>
                <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: ctxColor }} />
              </span>
            </span>
            <span className={STRIP_CONTEXT_PCT_CLASS} data-testid="strip-context-pct">{shownPct}%</span>
          </span>
        )}
        {/* The cost, the lines changed and the duration, in their give box
            (planning #526): the empty first item holds the box's first line,
            so the cost can drop too; the box is a div, not a span, so a
            search for the span whose text starts "API eq" finds the cost. */}
        {figuresTitle && (
          <div className={STRIP_FIGURES_GIVE_CLASS} data-testid="strip-figures" title={figuresTitle}>
            <span className={STRIP_FIGURES_HOLD_CLASS} aria-hidden />
            {costText != null && (
              // Q1.5: Claude Code's wording is unchanged; a Codex ChatGPT sign-in's is
              // an API-equivalent estimate, an API-key account's an estimate at API
              // list prices.
              <span className={STRIP_FIGURE_CLASS} data-testid="strip-cost" title={costTitle}>{costText}</span>
            )}
            {linesText && (
              <span className={STRIP_LINES_CLASS} data-testid="strip-lines">
                {linesAddedText != null && (
                  <span className="tabular-nums shrink-0" style={{ color: 'color-mix(in srgb, var(--status-success) 70%, var(--text-secondary))' }}>{linesAddedText}</span>
                )}
                {linesRemovedText != null && (
                  <span className="tabular-nums shrink-0" style={{ color: 'color-mix(in srgb, var(--status-danger) 70%, var(--text-secondary))' }}>{linesRemovedText}</span>
                )}
              </span>
            )}
            {durationText != null && (
              <span className={STRIP_FIGURE_CLASS} data-testid="strip-duration" style={{ color: 'var(--text-muted)' }}>{durationText}</span>
            )}
          </div>
        )}
      </div>
        {sl.showRateLimits && (() => {
          // Dynamic buckets (5h, Weekly, Fable, future per-model) discovered
          // from the API's limits[]; the user's hidden set is filtered out.
          // Falls back to the legacy 5h/7d fields for older CLIs that don't
          // return limits[]. Hidden-set keyed by label (see hiddenUsageBuckets).
          const shown = (session.usageBuckets ?? []).filter((b) => !hiddenBuckets.includes(b.label))
          if (session.usageBuckets && session.usageBuckets.length > 0) {
            if (shown.length === 0 && !validExtraUsage(session.rateLimitExtra)) return null
            return (
              <span className={STRIP_METERS_CLASS}>
                {shown.map((b) => (
                  bucketPastReset(b, Date.now())
                    ? <RateLimitBarNoReading key={b.key} label={b.label} resetsAt={b.resetsAt} />
                    : <RateLimitBar key={b.key} label={b.label} pct={b.percent} resets={b.resetsAt || undefined} showReset={sl.showResetTime} />
                ))}
                {validExtraUsage(session.rateLimitExtra) && (
                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>extra: <span className={session.rateLimitExtra.utilization > 80 ? 'text-red' : ''}>${session.rateLimitExtra.usedUsd.toFixed(2)}</span>/${session.rateLimitExtra.limitUsd.toFixed(0)}</span>
                )}
              </span>
            )
          }
          // Each window from its own field (2.1.3-beta.19 fix round 5): Claude
          // Code can report the weekly window and no 5-hour one. Only while
          // neither has arrived do both wait; once one has, the status line
          // has spoken, and a window it left out is not reported, not coming.
          if (session.rateLimitCurrent == null && session.rateLimitWeekly == null) {
            // Nothing has been reported yet. Rendering null here is what made a
            // cold session look broken: the statusline is written by a detached
            // child process and can trail the terminal by several seconds, so
            // the meters were simply absent with no indication they were coming.
            // Only for a session that should actually produce them -- a dead or
            // shell-only session never will, and a permanent shimmer there would
            // be a worse lie than showing nothing.
            if (!awaitingStatusline) return null
            const pendingLabels = ['5h', 'Weekly'].filter((l) => !hiddenBuckets.includes(l))
            if (pendingLabels.length === 0) return null
            return (
              <span className={STRIP_METERS_CLASS} data-testid="statusline-pending">
                {pendingLabels.map((l) => (
                  <RateLimitBarPending key={l} label={l} />
                ))}
              </span>
            )
          }
          return (
            <span className={STRIP_METERS_CLASS}>
              {!hiddenBuckets.includes('5h') && (
                session.rateLimitCurrent == null
                  ? <RateLimitNotReported label="5h" title={`${tryGetRendererProvider(providerId)?.displayName ?? 'The status line'} reported no 5-hour window for this account`} />
                  : session.rateLimitCurrentResets && bucketPastReset({ resetsAt: session.rateLimitCurrentResets }, Date.now())
                    ? <RateLimitBarNoReading label="5h" resetsAt={session.rateLimitCurrentResets} />
                    : <RateLimitBar label="5h" pct={session.rateLimitCurrent} resets={session.rateLimitCurrentResets} showReset={sl.showResetTime} />
              )}
              {session.rateLimitWeekly != null && !hiddenBuckets.includes('Weekly') && (
                session.rateLimitWeeklyResets && bucketPastReset({ resetsAt: session.rateLimitWeeklyResets }, Date.now())
                  ? <RateLimitBarNoReading label="Weekly" resetsAt={session.rateLimitWeeklyResets} />
                  : <RateLimitBar label="Weekly" pct={session.rateLimitWeekly} resets={session.rateLimitWeeklyResets} showReset={sl.showResetTime} />
              )}
              {session.rateLimitExtra?.enabled && (
                <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>extra: <span className={session.rateLimitExtra.utilization > 80 ? 'text-red' : ''}>${session.rateLimitExtra.usedUsd.toFixed(2)}</span>/${session.rateLimitExtra.limitUsd.toFixed(0)}</span>
              )}
            </span>
          )
        })()}
        <span className={STRIP_TAIL_CLASS}>
          {codexReview && codexReview.reviewCount > 0 && (
            <span className="tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>review {codexReview.reviewCount}</span>
          )}
          {/* Copilot AI-credit meter -- the per-session home for the meter. Gated
              on BOTH the statusLine toggle AND the meter-enabled flag so the
              separator never dangles when the chip itself would render null. The
              chip clicks through to its popover, which deep-links to Settings per
              context: auth/scope prompts open the GitHub tab; the cap / plan /
              cycle config opens the Status Line tab (its new home, default). Lives
              last in the telemetry zone, in a tail that gives way first
              (STRIP_TAIL_CLASS), before the meters' reset texts and the text row. */}
          {sl.showCopilot && aiMeterEnabled && (
            <>
              <span
                data-copilot-separator
                className="w-px self-stretch my-1.5 mx-0.5 shrink-0"
                style={{ background: 'var(--border-subtle)' }}
                aria-hidden
              />
              <AiUsageChip
                onOpenSettings={(tab = 'statusline') =>
                  window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab } }))
                }
              />
            </>
          )}
        </span>
      </div>
      {/* 2.1.3-beta.19 text smoke (#36): a helper tab's note in place of the
          per-model weekly bars is a sibling AFTER the clipped row, never in it:
          inside, at 1280 px only its first letter showed. Shown where the
          rate-limit meters are on and no per-model bars are shown. */}
      {sl.showRateLimits && !(session.usageBuckets && session.usageBuckets.length > 0) && (
        <RemoteUsageNote why={session.remoteUsageNotShown} provider={session.provider} />
      )}
      </>
      ) : (
        <div className="flex-1" aria-hidden />
      )}

      {/* Controls: Mode + Model as a pair, Compact as a normal action, Restart
          visually separated behind a divider with a quiet danger-on-hover
          treatment. (UAT R2 Tasks 2 + 4.) A Codex session has them too (P3.8,
          row 61), Compact running Codex's own /compact, and since
          2.1.3-beta.31 its Permissions and Model pills, moved here from the
          command row (aicc_planning#538 change 8). */}
      {hasControls && (
        <div className={STRIP_CONTROLS_CLASS} data-testid="strip-controls" data-strip-ctrl="" onClickCapture={holdWhileLinked}>
          {/* Account switch moved to the far-left of the strip (first child,
              above) so the account sits in one consistent place for every
              session type. The Model / Compact / Restart controls remain here. */}
          {isClaude && (<div>
            <button
              ref={setModelPill}
              onClick={() => setOpenPicker(openPicker === 'model' ? null : 'model')}
              aria-haspopup="menu"
              aria-expanded={openPicker === 'model'}
              className={CONTROL_PILL}
              style={{
                background: 'var(--surface-raised)',
                border: '1px solid var(--border-subtle)',
                color: hasModelLabel ? 'var(--text-secondary)' : 'var(--text-muted)',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-overlay)'; e.currentTarget.style.color = 'var(--text-primary)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--surface-raised)'; e.currentTarget.style.color = hasModelLabel ? 'var(--text-secondary)' : 'var(--text-muted)' }}
              title="Model"
            >
              {modelLabel}
              {/* Bug 6: effort lives on the Model pill now (the telemetry model is
                  hidden for Claude to avoid doubling). Preserves the "Opus 4.8 xhigh"
                  display the user configured via showEffort. */}
              {sl.showEffort && hasModelLabel && (session.reasoningEffort || session.effortLevel) && (
                <span className="ml-1 font-normal" style={{ color: 'var(--text-muted)' }}>
                  {session.reasoningEffort || session.effortLevel}
                </span>
              )}
            </button>
            {openPicker === 'model' && modelPill && (
              <ItemMenu
                label="Model"
                at={modelPill}
                testId="model-menu"
                items={modelMenu([
                  ...modelGroups.map((g) => ({
                    title: g.title,
                    items: g.items.map((m) => ({ ...m, active: isModelActive(m.value, activeModelReading, registry) })),
                  })),
                  {
                    // Levels the running model does not support come back
                    // `disabled`: shown and refused rather than hidden.
                    title: 'Effort',
                    items: effortsForModel(registry, effortModelId).map((e) => ({ ...e, active: e.value === lastEffort })),
                  },
                ], onModel)}
                onClose={() => setOpenPicker(null)}
              />
            )}
          </div>)}
          {codexOptions && (
            <>
              {/* Keyed by the run (P3.8 round 1, J4): a pill's "Restart session to
                  apply" goes with the Restart it asked for, one that starts the
                  session's own view alone again included (sessionViewKey). */}
              <PermissionsPresetDropdown
                key={'preset-' + sessionViewKey(session)}
                footer={codexFooter}
                live={!session.ptyExited && !session.neverStarted}
                launched={session.launchedCodexPreset}
                value={codexOptions.permissionsPreset ?? 'standard'}
                onChange={(next) => updateSession(session.id, { codexOptions: { ...codexOptions, permissionsPreset: next } })}
              />
              {!session.ptyExited && !session.neverStarted ? (
                <CodexModelPill
                  key={`model-${session.id}`}
                  sessionId={session.id}
                  onMachine={codexOnAnotherMachine(session)}
                  name={codexShown.name ?? 'Default'}
                  level={sl.showEffort && codexShown.name ? codexShown.level : null}
                />
              ) : (
                <CodexModelDropdown
                  key={'model-' + sessionViewKey(session)}
                  value={codexOptions.model ?? ''}
                  onChange={(next) => {
                    // As the session dialog: an effort the new model cannot run
                    // drops to Default rather than ride the next start.
                    const keep = codexEffortSupported(useRegistryStore.getState().registry, next, codexOptions.reasoningEffort)
                    updateSession(session.id, { codexOptions: { ...codexOptions, model: next || undefined, ...(keep ? {} : { reasoningEffort: undefined }) } })
                  }}
                />
              )}
            </>
          )}
          {/* Why a command was not sent, Codex's or Claude Code's (not at its
              prompt, busy, or text already typed there): said here for a
              moment, never typed. Cut short when long, so the whole note is
              its hover title too. */}
          {commandNote && (
            <span role="status" className="text-xs truncate max-w-[22rem]" style={{ color: 'var(--text-muted)' }} data-testid="codex-command-note" title={commandNote}>
              {commandNote}
            </span>
          )}
          <button
            onClick={onCompact}
            className={CONTROL_PILL}
            style={{
              background: 'var(--surface-raised)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-overlay)'; e.currentTarget.style.color = 'var(--text-primary)' }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--surface-raised)'; e.currentTarget.style.color = 'var(--text-secondary)' }}
            title="Compact the conversation"
          >
            Compact
          </button>
          {/* Divider -- sets Restart apart as the disruptive action. */}
          <span className="w-px self-stretch my-1.5 mx-0.5" style={{ background: 'var(--border-subtle)' }} aria-hidden />
          {/* 2.1.3-beta.34 (the approved "Restart session" mockup v2, D1): the
              one Restart on every kind of tab, for every harness: it restarts
              the harness where it runs, applies an update that waits, and
              opens its warning first, every time (RestartControl). The
              Restart menu and the update offer of planning #498 are gone;
              a tab its machine keeps has Reconnect beside it. */}
          <RestartControl session={session} viaHelper={helperTab.viaHelper} pillClass={CONTROL_PILL} />
        </div>
      )}
    </div>
  )
}
