import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useCommandStore, CustomCommand, CommandSection } from '../stores/commandStore'
import { bandMembers, type CommandBand } from '../lib/command-bands'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useSessionBesidesFigures } from '../lib/sessionsOn'
import { useConfigStore } from '../stores/configStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { sshMappedProfileId } from '../utils/sessionLaunch'
import { useCommandBarStore, type CoreToolId, type HiddenCoreTools } from '../stores/commandBarStore'
import { useExcalidrawStore } from '../stores/excalidrawStore'
import { useLogsStore } from '../stores/useLogsStore'
import { useSettingsStore } from '../stores/settingsStore'
import { openArtifactsPerSetting, resolveArtifactsOpenTarget } from '../lib/claude-web-targets'
import { useCanvasQueue } from '../lib/canvasQueue'
import CommandDialog from './CommandDialog'
import ScreenshotButton from './ScreenshotButton'
import AgentCanvasButton from './AgentCanvasButton'
import LogsButton from './LogsButton'
import WebviewButton from './WebviewButton'
import { useWebviewStore, pollUrlForContent, probeWebviewUrls } from '../stores/webviewStore'
import { generateId } from '../utils/id'
import { buildCommandLine, commandSecretResolver, commandSecretKeys } from '../../shared/command-secret'
import { secretsGoWords, secretsRideWords, sectionSecretsRideWords, writeButtonSecrets } from '../lib/command-secret-save'
import { isAllowedBrowserUrl } from '../../shared/browser-url'
import { refuseOwnAddressOfAnotherMachine } from '../utils/ownAddress'
import { useRunsOnAMachine } from '../hooks/useRunsOnAMachine'
import { isThisMachinesOwnAddress } from '../../shared/terminal-link'
import { SSH_THROUGH_HELPER } from '../../shared/remote-machines'
import { trackUsage } from '../stores/tipsStore'
import { useResolvedTheme } from '../hooks/useThemeController'
import { sessionCapabilities } from '../lib/session-capabilities'
import { planBar, inapplicability, effectiveKind, type BandPlan } from './command-bar/layout'
import GuiExeDialog from './GuiExeDialog'
import CapturedRunModal from './CapturedRunModal'
import { scheduleBleedRepaints } from './terminal/repaintRegistry'
import { getCachedProbe, setCachedProbe } from '../lib/gui-exe-probe-cache'
import type { ExeProbeResult } from '../../shared/gui-exe'
import { CommandChip, TargetMark, SectionLabel, ReservedLabel, AnnounceButton, CHIP_CLASS, CHIP_STYLE } from './command-bar/chips'
import { AnnounceBox } from './command-bar/AnnounceBox'
import BandOverflow from './command-bar/BandOverflow'
import ArgsPopover from './command-bar/ArgsPopover'
import SectionNameInput from './command-bar/SectionNameInput'
import { ItemMenu, type MenuAt } from './ui/ItemMenu'
import { commandMenu, coreToolMenu, sectionMenu, barMenu, bandMenu, addMenu, ConfirmCard, partnerMenu, PlaceMark } from './command-bar/menus'
import { partnerPtyIdOf, type PartnerPlace } from '../../shared/multi-spawn-rule'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { tabMachine, type WhereTab } from '../utils/tabWhere'
import type { HostMachineRef } from '../utils/hostAccounts'
import { cardConnOf } from './sidebar/cardState'
import { stripSpoofableText } from '../../shared/safe-text'
import { useBandFolding, type FoldBand } from './command-bar/useBandFolding'
import NotesTool, { type NotesToolHandle } from './command-bar/NotesTool'
import { CommandIcon } from './command-icons'
import { DEFAULT_COMMAND_COLOR } from '../lib/command-swatches'
import { writeSessionInput, dropTmuxCopyModeBelief } from './terminal/tmuxWheelScroll'
import { usePasteHintStore, type TabNoticeInput } from '../stores/pasteHintStore'
import type { PromptButtonResult, SubmitNotDeliveredReason, SubmitNotSentWhy } from '../../shared/types'
import { claudeNotReadyWhyOf, type ClaudeNotReadyWhy } from '../../shared/claude-screen'
import { BROADCAST_SIDES, broadcastTargets, broadcastTargetsOn, broadcastPrompt, broadcastNote, loneMissName, broadcastBlocker, oneOffBroadcastBlocker, isBroadcastButton, liveBroadcastPick, savedBroadcastSide, tallyBroadcast, announcementText, leftOutOf, missedCount, resendIdsOf, submitNotSentWhyOf, waitingName, newBroadcast, type Broadcast, type BroadcastSide, type BroadcastTally } from '../lib/commandBroadcast'
import { IN_THE_WAY_WORDS, PARTNER_NOT_TYPED, TOAST_MS, TOAST_WORDS, partnerNotTyped, sentWithout, waitingFor } from '../lib/tab-toast-words'
import { partnerFor, placeApplies, tabIsFar, PLACE_WORDS } from '../lib/command-place'
import { SHOWS_IN_WORDS } from '../lib/shows-in-words'
import { configListOf, showsInConfig } from '../../shared/command-shows-in'
import { homeFolder } from '../utils/homeFolder'
import { hasSpawned } from '../ptyTracker'
import { isStartAwaited } from '../stores/tabLinkStore'
import { tabRunStamp } from './TabToast'
import BroadcastChooser, { type BroadcastAnswer } from './command-bar/BroadcastChooser'

// User-picked section colours are Mocha pastels tuned for dark surfaces;
// rendered as bare text on the light theme they wash out. Darken them toward
// the theme's text colour in light mode, keep verbatim in dark.
function legibleSectionColor(color: string | null | undefined, theme: 'dark' | 'light'): string | undefined {
  if (!color) return undefined
  return theme === 'light' ? `color-mix(in srgb, ${color} 55%, var(--text-primary))` : color
}

/** Ask the app to open Settings on a tab -- the same `app:openSettings` event the
 *  Codex form links use; App validates the tab and switches view (ADR-018 D11). */
export function openSettingsTab(tab: string): void {
  window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab } }))
}

/** #333: why a prompt button's prompt was not sent, as a state and a few
 *  words (the owner's rule: no explanatory
 *  sentence), each naming only what was read. `prompt-on-screen` alone is a
 *  question or a picker on the screen; `refused-text` is main refusing the
 *  text itself (empty, over the channel's cap, or holding a control character
 *  the app does not type); `session-gone` is any session's. */
const PROMPT_NOT_SENT: Record<SubmitNotDeliveredReason, string> = {
  'busy-timeout': 'Not sent: session busy',
  'prompt-on-screen': IN_THE_WAY_WORDS.question,
  'too-tall': 'Not sent: text too tall',
  'not-drawn': 'Not sent: check the prompt',
  'refused-text': TOAST_WORDS.textRefused,
  'session-gone': 'Not sent: session not running',
}

/** 2.1.3-beta.32, lane L18: a Claude Code session's refusal
 *  by what its screen was read as (the why word main's answer carries beside
 *  `prompt-on-screen`; src/main/providers/claude/run-screen.ts promptNotUp):
 *  a question or a picker; the prompt box not found, or nothing read; vim
 *  mode; the history view. Until then every one of them said a question was
 *  on the screen, also where none was (a session name in the prompt box's
 *  top border past 80 characters read as no prompt box). */
const CLAUDE_PROMPT_NOT_UP: Record<ClaudeNotReadyWhy, string> = {
  'blocking-words': IN_THE_WAY_WORDS.question,
  'blocking-row': IN_THE_WAY_WORDS.question,
  'no-rows': 'Not sent: prompt not found',
  'no-prompt-box': 'Not sent: prompt not found',
  'footer-too-tall': 'Not sent: prompt not found',
  'not-footer-row': 'Not sent: prompt not found',
  'vim-mode': 'Not sent: vim mode',
  'scrolled-back': 'Not sent: scrolled back',
  busy: 'Not sent: session busy',
  'text-at-prompt': IN_THE_WAY_WORDS.textAtPrompt,
}

/** The answer of a session that is gone, or of a failed bridge. */
const GONE: PromptButtonResult = { outcome: 'not-sent', reason: 'session-gone' }

/** 2.1.3-beta.42 (#853): a session that takes a text into a running turn
 *  says what was in the way of one not sent, by its why word, in place of
 *  "session busy". `name`: its assistant. */
const SUBMIT_NOT_SENT: Record<SubmitNotSentWhy, (name: string) => string> = {
  working: (name) => `Not sent: ${name} is working`,
  'text-at-prompt': () => IN_THE_WAY_WORDS.textAtPrompt,
  starting: IN_THE_WAY_WORDS.starting,
  list: () => IN_THE_WAY_WORDS.list,
  'no-prompt': () => 'Not sent: no prompt on screen',
}

/** The bar's note for a prompt button's answer, or null when there is nothing
 *  to say. Plan D24: a prompt sent without characters the
 *  session's prompt could not take says how many, as a state (lane L18's
 *  hand-over: "Sent without 1 character"). A typed answer says
 *  nothing: since 2.1.3-beta.31 only "Type it only" gives one (lane L11
 *  removed the note for a text left unsent in the prompt, which no prompt
 *  door gives any more: the answer type still allows its reason). */
function promptButtonNote(result: PromptButtonResult, name: string): string | null {
  if (!result || typeof result !== 'object') return null
  if (result.outcome === 'not-sent') {
    if (result.typed === true) return TOAST_WORDS.mayBeSent
    const inTheWay = result.reason === 'busy-timeout' ? submitNotSentWhyOf(result) : null
    if (inTheWay) return SUBMIT_NOT_SENT[inTheWay](name)
    const why = result.reason === 'prompt-on-screen' ? claudeNotReadyWhyOf((result as { why?: unknown }).why) : null
    return why ? CLAUDE_PROMPT_NOT_UP[why] : PROMPT_NOT_SENT[result.reason] ?? PROMPT_NOT_SENT['session-gone']
  }
  const leftOut = leftOutOf(result)
  if (leftOut > 0) return sentWithout(leftOut)
  return null
}

/** 2.1.3-beta.32, lane L19: a refusal Send again cannot
 *  change: the session is not running, main refused the text itself, or the
 *  text is too tall for the prompt; or one it could make worse: `not-drawn`,
 *  a prompt main could not read back after typing (review MINOR, fix round
 *  1: Codex answers it having taken nothing back, so the text may still be
 *  in the composer and a second send would type it twice). Every other one
 *  (busy, a question, the prompt not found) can be answered on the screen
 *  and sent again. A send to many keeps the same rule (RESENDABLE_CAUSES). */
const NOT_SENT_AGAIN: ReadonlySet<SubmitNotDeliveredReason> = new Set<SubmitNotDeliveredReason>(['session-gone', 'refused-text', 'too-tall', 'not-drawn'])

/** #86: the SSH partner connections that have reported their shell, as the
 *  partner's PTY id -> its connection's key (the session's createdAt and the
 *  machine's partner's own restart count, partnerConnectionKey: a Restart or
 *  Retry of that partner moves one of them, and that is a new connection).
 *  Kept outside the component because App
 *  remounts the bar on every tab switch, and main's state cannot say whether
 *  a 'claude-running' partner reached its shell first. One small entry per
 *  partner id, overwritten by its next connection. */
const partnersAtShell = new Map<string, string>()

/** #853: the broadcast each tab's user pressed, or sent again, last. Outside
 *  the component, which is made again when the tab changes. */
const latestBroadcast = new Map<string, Broadcast>()

/** The key of the session's machine's partner connection: the session's
 *  createdAt (a Restart of the session) and that partner's own restart count
 *  (a Restart or Retry of the partner alone moves partnerGeneration, not
 *  createdAt, Command buttons v1). This computer's partner of a session on
 *  another machine (herePartnerGeneration) is another terminal and not in it. */
function partnerConnectionKey(session: Pick<Session, 'createdAt' | 'partnerGeneration'> | undefined): string {
  return `${session?.createdAt ?? ''}/${session?.partnerGeneration ?? 0}`
}

/** 2.1.3-beta.26: the bar's own word for a
 *  partner whose start through the session helper started nothing (main's
 *  flow state SSH_THROUGH_HELPER with `nothing`): not at its shell. */
const PARTNER_NOTHING_STARTED = 'through-helper-nothing'

/** Command buttons v1 (ADR-040, PR 2): the time a pane switch is given
 *  before a line is typed into the partner it brought into view, so the
 *  keyboard follows (ccc:focus-terminal reaches a terminal that is shown). */
const PANE_SWITCH_MS = 100
/** The longest a press waits for a partner on this computer to start before
 *  it gives up and says so. Not a poll: one timer per press, ended by the
 *  partner's first output. */
const SHELL_UP_CAP_MS = 10_000

const TOOL_LABEL: Record<CoreToolId, string> = { snap: 'Snap', canvas: 'Canvas', logs: 'Transcripts', browser: 'Browser', artifacts: 'Artifacts', partner: 'Partner', notes: 'Notes' }
const NO_HIDDEN: HiddenCoreTools = { everywhere: [], bySession: {} }

interface Props {
  sessionId: string
  configId?: string
  sessionType?: 'local' | 'ssh'
  partnerEnabled?: boolean
  /** A partner terminal is in view (either one). */
  isPartnerActive?: boolean
  /** The tool's own press: a partner in view goes back to the agent, else the
   *  session's partner opens and comes into view. */
  onTogglePartner?: () => void
  /** The session's partner terminal's PTY id (`<id>-partner`): where a
   *  partner button types, and whose connection the bar follows. */
  partnerSessionId?: string
  /** Command buttons v1 (ADR-040): which partner is in view, the partners open
   *  in this run, and how to open one and bring it into view. A session on
   *  another machine has two (its machine's, 'session'; this computer's,
   *  'here'), and its Partner tool opens a menu of the two when given these.
   *  Absent: the one partner, by isPartnerActive and onTogglePartner. */
  partnerInView?: PartnerPlace | null
  openPartners?: readonly PartnerPlace[]
  onShowPartner?: (place: PartnerPlace) => void
  /**
   * The owning *session*'s id (not the PTY id). Used to key webview
   * store state so the Claude and Partner CommandBars within the same
   * session share one set of pulse/open state. Defaults to `sessionId`.
   */
  parentSessionId?: string
  /** True when the session's MAIN pane is a plain shell (terminal-only config).
   *  Kept as a fallback when the session record is not in the store; the bar's
   *  truth is `sessionCapabilities` (ADR-018 D2). */
  mainPaneIsShell?: boolean
  /** How many saved configs exist, so "Keep it only here" can say how many it leaves (D7). */
  configCount?: number
}

/** An open menu: what it is (MenuSeed), the point it opened at and what it
 *  opened on (`el`: a right-click's element, or the trigger a key or a press
 *  opened it from), and where the one menu part opens it (`at`: from a
 *  right-click, at the pointer on its element; else under the trigger). */
type MenuState = MenuSeed & { x: number; y: number; el?: HTMLElement | null; at: MenuAt }

/** What opens a menu: everything but its position. (A plain Omit over the union would collapse it.) */
type MenuSeed =
  | { kind: 'command'; id: string }
  | { kind: 'core'; tool: CoreToolId }
  | { kind: 'section'; id: string }
  | { kind: 'bar' }
  | { kind: 'band'; band: CommandBand }
  | { kind: 'add' }

type ConfirmState =
  /** `sectionId`: the drop was onto a section of the other band -- membership is
   *  written only once the scope change is confirmed (D7: nothing changes on Cancel). */
  | { kind: 'scope'; commandId: string; band: CommandBand; beforeId: string | null; sectionId?: string }
  | { kind: 'delete'; commandId: string }
  | { kind: 'hide'; tool: CoreToolId }
  | { kind: 'section-band'; sectionId: string; band: CommandBand }
  /** #413: every broadcast press asks, All or the sessions picked.
   *  `listed`: the sessions a broadcast reached when it asked, in tab order.
   *  `side`: the side the chooser's switch opens on (#819): the button's
   *  saved side, All for a one-off or a button with none.
   *  `press`: this press's number, the chooser's key, so each press starts
   *  from the default (design point 2: a button keeps no pick). */
  | { kind: 'broadcast'; commandId: string; listed: string[]; press: number; side: BroadcastSide }
  /** Announce's chooser, "Send announcement to". The text
   *  is the app's one draft (commandBarStore), read again at the answer. */
  | { kind: 'announce'; listed: string[]; press: number; side: BroadcastSide }

export default function CommandBar({ sessionId, configId, sessionType = 'local', partnerEnabled, isPartnerActive, onTogglePartner, partnerSessionId, partnerInView, openPartners, onShowPartner, parentSessionId, mainPaneIsShell = false, configCount }: Props) {
  const webviewKey = parentSessionId ?? sessionId
  const resolvedTheme = useResolvedTheme()
  const store = useCommandStore()
  const { commands, sections, addCommand, updateCommand, removeCommand, updateSection, removeSection, reorderSections } = store
  const [showDialog, setShowDialog] = useState<null | { scope?: CommandBand; sectionId?: string }>(null)
  const [editingCommand, setEditingCommand] = useState<CustomCommand | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  // The canvas review queue, for the Canvas tool's right-click menu — the same
  // number the button pill shows, so menu and button cannot disagree.
  //
  // The "Dismiss everything waiting on me" sweep that used to live here is gone
  // (W6). It cleared rounds from a menu, with none of the notes on screen and no
  // statement of what it was closing — the bulk gesture that made "settled" mean
  // whatever the last sweep happened to touch. What waits on the user is now a
  // VERSION decision in the pane, and the only bulk exit is Mark complete, which
  // names each closure before the user commits.
  const canvasQueue = useCanvasQueue(sessionId)
  const [overflowOpen, setOverflowOpen] = useState<{ band: CommandBand; anchor: DOMRect } | null>(null)
  const [argsPopover, setArgsPopover] = useState<{ cmd: CustomCommand; rect: DOMRect } | null>(null)
  const [sectionInput, setSectionInput] = useState<{ x: number; y: number; editSection?: CommandSection; band: CommandBand } | null>(null)
  // #379: a shell button whose program turned out to be a Windows GUI-subsystem
  // exe, waiting on the user's choice; and the log panel for a captured run.
  const [guiPrompt, setGuiPrompt] = useState<{ cmd: CustomCommand; fullCommand: string; exePath: string } | null>(null)
  const [capturedRun, setCapturedRun] = useState<{ runId: string | null; label: string; command: string; exePath: string | null; startError?: string } | null>(null)
  // Press ordering (#379 review MAJOR-6): once one press has to wait on a probe,
  // every later press queues behind it so the pty sees them in press order.
  const sendQueue = useRef<Promise<void>>(Promise.resolve())
  const pendingSends = useRef(0)
  // drag state
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [dragOverSlot, setDragOverSlot] = useState<CommandBand | null>(null)
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null)
  const [dragSectionId, setDragSectionId] = useState<string | null>(null)
  const rowRef = useRef<HTMLDivElement>(null)
  const notesRef = useRef<NotesToolHandle>(null)

  // Bar-wide UI state (shared by the Claude and Partner bars; persisted).
  const barState = useCommandBarStore((s) => s.state)
  const toggleSectionCollapse = useCommandBarStore((s) => s.toggleSection)
  const setCompact = useCommandBarStore((s) => s.setCompact)
  const hideCoreTool = useCommandBarStore((s) => s.hideCoreTool)
  const showCoreTool = useCommandBarStore((s) => s.showCoreTool)
  const setBarCollapsed = useCommandBarStore((s) => s.setBarCollapsed)
  // Announce's one draft for the app, and its box's anchor
  // while it is open (null: closed). A store mocked without them reads as an
  // empty draft.
  const announceDraft = useCommandBarStore((s) => s.announceDraft) ?? ''
  const setAnnounceDraft = useCommandBarStore((s) => s.setAnnounceDraft)
  // 2.1.3-beta.42 (#819): the side Announce's switch is on. A store mocked
  // without it reads as All; anything but a side we know reads as All too.
  const announceSideStored = useCommandBarStore((s) => s.announceSide)
  const announceSide: BroadcastSide = BROADCAST_SIDES.includes(announceSideStored as BroadcastSide) ? announceSideStored : 'all'
  const setAnnounceSide = useCommandBarStore((s) => s.setAnnounceSide)
  const [announceAt, setAnnounceAt] = useState<DOMRect | null>(null)
  // "Type it only" (Settings > Custom Commands > Prompt buttons): main reads
  // it at each send, so Announce types without sending too, and says so.
  const typeOnly = useSettingsStore((s) => s.settings.commandPromptButtons) === 'type'
  const collapsedSectionIds: string[] = Array.isArray(barState?.collapsedSectionIds) ? barState.collapsedSectionIds : []
  const barCollapsed = !!barState?.barCollapsed
  // 2.1.3-beta.37 (lane CBC): Compact, each button its symbol in a square
  // the size of Announce. Off is the bar as it was.
  const compact = barState?.compact === true
  const hidden = barState?.hiddenCoreTools ?? NO_HIDDEN
  const hiddenHere = useMemo(() => new Set<CoreToolId>([...(hidden.everywhere ?? []), ...((hidden.bySession ?? {})[webviewKey] ?? [])]), [hidden, webviewKey])

  // The session this bar belongs to. The PTY id may differ from the session id
  // (the partner pane is its own PTY), so resolve the session by its id first.
  const session = useSessionBesidesFigures((list) => list.find((sess) => sess.id === webviewKey) ?? list.find((sess) => sess.id === sessionId))
  const machines = useHostAccountsStore((s) => s.machines)
  /** A session on another machine's machine, by its own name (tabWhere.ts
   *  tabMachine): the Partner menu's row, a chip's hover, the dialog's row. */
  const machineName = session && session.sessionType === 'ssh' && session.sshConfig
    ? stripSpoofableText(tabMachine(session as unknown as WhereTab, (machines ?? []) as readonly HostMachineRef[]), 120)
    : ''
  const caps = useMemo(
    () => sessionCapabilities(session ?? ({ provider: 'claude', sessionType, shellOnly: mainPaneIsShell, configId } as never), machineName || undefined),
    [session, sessionType, mainPaneIsShell, configId, machineName],
  )

  // Command buttons v1 (ADR-040): the partner in view. Without the two-partner
  // props it is the one partner, by isPartnerActive.
  const partnerShown: PartnerPlace | null = partnerInView !== undefined ? partnerInView : isPartnerActive ? 'session' : null
  const partnerOn = partnerShown !== null
  /** The PTY id of the partner in view: the pane the keyboard goes back to. */
  const partnerInViewId = partnerShown === 'here' ? partnerPtyIdOf(webviewKey, 'here') : partnerSessionId
  /** Bring the session's partner into view (a partner button's press). */
  const showSessionPartner = () => {
    if (onShowPartner) onShowPartner('session')
    else if (!isPartnerActive) onTogglePartner?.()
  }
  /** The Partner tool while its menu is open (the menu opens from it). */
  const [partnerMenuAt, setPartnerMenuAt] = useState<HTMLElement | null>(null)

  // #501: the Artifacts core tool opens this account's artifacts on claude.ai via
  // the existing accountWeb.openArtifacts IPC (the Sidebar's per-session action).
  // Applies to a non-shell Claude session that resolves to a local account
  // profile: its own (else the primary) for a local session, or — same as the
  // Sidebar's account affordances (harmonise-remote) — the email-mapped local
  // profile for an SSH session whose account matches a local one. Artifacts
  // open on THIS machine for that account identity, so remote-ness is no bar.
  const primaryProfileId = useAccountProfilesStore((s) => s.profiles.find((p) => p.isPrimary)?.id)
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const artifactsProfileId = session && !session.shellOnly && session.sessionType === 'local'
    ? (session.profileId ?? primaryProfileId)
    : sshMappedProfileId(session ?? {}, profiles)
  const artifactsApplicable =
    !!session && !session.shellOnly && (session.provider ?? 'claude') === 'claude' && !!artifactsProfileId
  const openArtifacts = useCallback(() => {
    if (!artifactsProfileId) return
    // Owner call 2026-08-26: routed through the global open-target setting
    // (default unchanged: the dedicated window). This session hosts the pane
    // when the setting says pane.
    openArtifactsPerSetting(artifactsProfileId, sessionId)
  }, [artifactsProfileId, sessionId])
  const artifactsTarget = useSettingsStore((s) => resolveArtifactsOpenTarget(s.settings))
  const setArtifactsTarget = useCallback((t: 'window' | 'pane') => {
    useSettingsStore.getState().updateSettings({ artifactsOpenTarget: t })
  }, [])

  // The buttons this tab shows, by the one show rule (shared/command-shows-in):
  // All configs, This config only, or Selected configs that list this config.
  const visibleCommands = useMemo(
    () => commands.filter((c) => showsInConfig(c, configId)),
    [commands, configId],
  )
  const plans = useMemo(() => planBar(commands, sections, caps, configId), [commands, sections, caps, configId])
  const reviewCount = visibleCommands.filter((c) => c.needsReview?.length).length

  /** Build the full command string (prompt + default args) */
  const buildFullCommand = (cmd: CustomCommand, args?: string[]): string => {
    // ONE rule, shared with the dialog's preview (shared/command-secret). A
    // secret argument is typed as a reference to the env var main set when the
    // shell started -- never as the value, which would land in shell history.
    // Each named secret is typed by its own reference (2.1.3-beta.38).
    const isWin = (window as unknown as { electronPlatform?: string }).electronPlatform === 'win32'
    return buildCommandLine(cmd.prompt, args || cmd.defaultArgs, commandSecretResolver(cmd, isWin))
  }

  const startActivation = useWebviewStore((s) => s.startActivation)
  const markAvailable = useWebviewStore((s) => s.markAvailable)
  const markFailed = useWebviewStore((s) => s.markFailed)

  const startWebviewPolling = (url: string) => {
    // D11 (PARI42 PR 7): the poll is a request from this computer, and the pane this computer's: an address of this computer's own is not the
    // server a command on another machine started, so nothing is polled or opened, and the press says so once.
    if (refuseOwnAddressOfAnotherMachine(webviewKey, url)) return
    const token = startActivation(webviewKey, url)
    pollUrlForContent(url).then((reachable) => {
      if (reachable) markAvailable(webviewKey, url, token)
      else markFailed(webviewKey, token)
    })
  }

  // D11 (PARI42 PR 7): the same address is left out of the probe for a tab on another machine, in silence (nothing was pressed to say it to).
  const tabOnAMachine = useRunsOnAMachine(webviewKey)
  const webviewUrls = visibleCommands.filter((c) => c.webView?.enabled && c.webView.url).map((c) => c.webView!.url).filter((u) => !(tabOnAMachine && isThisMachinesOwnAddress(u)))
  const webviewUrlsKey = webviewUrls.join('|')
  useEffect(() => {
    if (webviewUrls.length === 0) return
    void probeWebviewUrls(webviewKey, webviewUrls)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webviewKey, webviewUrlsKey])

  // #86: an SSH session's partner is its own connection to the host, and a
  // partner button pressed with the partner closed is what opens it. A line
  // typed while it connects goes into an ssh process that may be asking for a
  // password, so typeIntoPty types nothing until main reports the partner's
  // flow as 'shell-only'. That state is not proof of a shell prompt: main's
  // idle fallback also reports it over a sign-in prompt it does not recognise
  // (a verification code, a key passphrase) after 1.5 s, and over a password
  // prompt once its auth hold ends (about 13.5 s). A press then types into
  // that prompt. Accepted: the note below asks the user to sign in first and
  // to press again only at the shell prompt. Read from main's flow state for
  // the partner's PTY: pushed, and caught up once on mount.
  //
  // Main does not stay on 'shell-only': its claude UI latch is not gated on a
  // shell-only PTY, so anything the partner prints with a rounded box rule
  // (an assistant CLI run there, a lazygit or btop border, a pnpm update box)
  // moves it to 'claude-running' for good. So the gate is "this connection
  // has reported its shell" (partnersAtShell), not the state now. From
  // 'shell-only' main moves a partner to nothing unsafe: its exit handler
  // keeps 'shell-only', and the launch and post-command paths refuse partner
  // ids. Any push other than the shell or that latch drops it (fail closed).
  // A partner that reports 'claude-running' before its shell (a banner, MOTD
  // or rc output with a rounded box) is never typed into: the note says to
  // type the command in the partner view. The connection is the session
  // record's createdAt and the machine's partner's own restart count
  // (partnerGeneration, partnerConnectionKey): a Restart of the session moves
  // the first, a Restart or Retry of the partner alone moves the second, and
  // either gives the partner a new connection that main does not announce as
  // 'connecting'. This computer's partner has a count of its own
  // (herePartnerGeneration) and is no part of this key. A ref for the state:
  // it is read only at a press, for the note.
  //
  // 2.1.3-beta.26: a partner through the session helper on
  // its machine reports SSH_THROUGH_HELPER instead, at its start, and never
  // a sign-in prompt: the helper signs in by key with no prompt in the
  // terminal, and its terminal is the login shell itself, which takes a line
  // typed before its prompt shows once its rc files are read. So that state
  // is its shell, as 'shell-only' is. Review fix round: not when main says
  // the start started nothing there (`nothing`: its view holds only a note
  // that says why, a Codex config's partner on password sign-in, say); that
  // one is no shell, and a press says so (PARTNER_NOTHING_STARTED).
  const partnerRemote = caps.partnerRunsOn === 'remote'
  const partnerFlowState = useRef<string>('connecting')
  const partnerConnection = partnerConnectionKey(session)
  useEffect(() => {
    partnerFlowState.current = 'connecting'
    const ssh = window.electronAPI?.ssh
    if (!partnerRemote || !partnerSessionId || typeof ssh?.onFlowState !== 'function') return
    if (partnersAtShell.get(partnerSessionId) !== partnerConnection) partnersAtShell.delete(partnerSessionId)
    const note = (flow: string, nothing: boolean) => {
      const state = flow === SSH_THROUGH_HELPER && nothing ? PARTNER_NOTHING_STARTED : flow
      partnerFlowState.current = state
      if (state === 'shell-only' || state === SSH_THROUGH_HELPER) partnersAtShell.set(partnerSessionId, partnerConnection)
      else if (state !== 'claude-running') partnersAtShell.delete(partnerSessionId)
    }
    let cancelled = false
    let pushed = false
    const off = ssh.onFlowState(partnerSessionId, (msg) => { pushed = true; note(msg.state, msg.nothing === true) })
    if (typeof ssh.getState === 'function') {
      ssh.getState(partnerSessionId)
        .then((cur) => { if (!cancelled && !pushed && cur?.state) note(cur.state, cur.nothing === true) })
        .catch(() => { /* not known: stays not at its shell */ })
    }
    return () => { cancelled = true; off() }
  }, [partnerRemote, partnerSessionId, partnerConnection])

  /**
   * #333: a prompt's answer in the toast of the tab it went to (`tab`), for a
   * single press and a broadcast alike (2.1.3-beta.32 lane L19). A refusal
   * keeps lane L18's words and waits (tone needs): it stays until the prompt is
   * sent, it is dismissed or the tab restarts, and offers Send again where an
   * answer on the screen can change it. A send without characters the session
   * could not take says so; a send or a typed answer resolves a refusal still
   * up. `again`: the press of Send again, whose send says so ("Prompt sent").
   */
  const promptToast = (tab: string, text: string, sendAgain: () => void) => {
    const target = tab === sessionId ? session ?? undefined : useSessionStore.getState().sessions.find((s) => s.id === tab)
    // The tab's run at the press (TabToast tabRunStamp): a Restart of the
    // tab resolves the refusal, whose session is then a new one.
    const run = tabRunStamp(target)
    const name = waitingName(target ? [target] : [], [tab])
    // #853: the text waits for the turn to end; the tab says so until it went.
    let waited = false
    const waiting = () => {
      waited = true
      usePasteHintStore.getState().notify(tab, { text: waitingFor(name), tone: 'info', ms: null, origin: 'prompt', run, copy: text })
    }
    const say = (result: PromptButtonResult, again: boolean) => {
      // A repeat of a text still in hand: its first press answers for both.
      if (result && typeof result === 'object' && result.outcome === 'dropped') return
      const store = usePasteHintStore.getState()
      const note = promptButtonNote(result, name)
      if (note && result && typeof result === 'object' && result.outcome === 'not-sent') {
        const offer = result.typed === true || NOT_SENT_AGAIN.has(result.reason) ? {} : { action: { label: TOAST_WORDS.sendAgain, run: sendAgain } }
        store.notify(tab, { text: note, tone: 'needs', ms: null, origin: 'prompt', run, copy: text, ...offer })
        return
      }
      if (note) store.notify(tab, { text: note, tone: 'ok', ms: TOAST_MS.sent, origin: 'prompt' })
      else if (again || waited) store.notify(tab, { text: TOAST_WORDS.promptSent, tone: 'ok', ms: TOAST_MS.sent, origin: 'prompt' })
      else store.resolve(tab, 'prompt')
    }
    return { waiting, say }
  }

  /** A prompt button's prompt for the agent in `ptyId`, typed by main's prompt path. */
  const submitPromptButton = (ptyId: string, text: string, again = false) => {
    const own = promptToast(sessionId, text, () => {
      dropTmuxCopyModeBelief(ptyId)
      submitPromptButton(ptyId, text, true)
      window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: ptyId } }))
    })
    void window.electronAPI.pty.submitPrompt({ sessionId: ptyId, text }, own.waiting)
      .then((r) => own.say(r, again), () => own.say(GONE, again))
  }

  /** #880: main's prompt path for one broadcast: each session but the pressed
   *  tab says its own answer in its own tab, as a single press does, with Send
   *  again for that session alone. The pressed tab says the count. */
  const submitForMany = (text: string, keepCopy: boolean, cast: Broadcast, again: boolean) =>
    (args: { sessionId: string; text: string }, onWaiting?: () => void): Promise<PromptButtonResult> => {
      const id = args.sessionId
      if (id === sessionId) return window.electronAPI.pty.submitPrompt(args, onWaiting)
      const own = promptToast(id, text, () => {
        sendBroadcastAgain([id], text, keepCopy, cast, true)
        window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: id } }))
      })
      return window.electronAPI.pty.submitPrompt(args, () => { own.waiting(); onWaiting?.() }).then(
        (r) => { own.say(r, again); return r },
        (err) => { own.say(GONE, again); throw err },
      )
    }

  /**
   * #399: a send to many sessions' answer in this tab's toast
   * (lib/commandBroadcast broadcastNote). Every session took it: "Sent to 8
   * sessions". A session got nothing: how many did not get it and why
   * ("Not delivered to 2 sessions", "1 busy, 1 ended"), waiting, with the
   * text on its More menu's Copy line. Send again is offered only when it
   * can help one of them, and reaches only those (`resendIdsOf`: never an
   * ended session, a text refused or too tall, or a prompt the app could not
   * read back, where the text may still sit); with none, the note is an
   * error that says so and goes by its time. `keepCopy`: an announcement,
   * whose draft is gone, waits until its text is copied and it is dismissed,
   * so nothing is lost without the user's word. #853: `cast` is the broadcast
   * the count is of: its toast is its own, it speaks only when its record says
   * something not yet told, and once a newer press is in the tab it says only
   * a miss, behind that one's toast.
   */
  const sayBroadcast = (tally: BroadcastTally, text: string, keepCopy: boolean, cast?: Broadcast) => {
    const open = useSessionStore.getState().sessions
    const note = broadcastNote(tally, tally.waits.length ? waitingName(open, tally.waits) : undefined, loneMissName(open, tally))
    const store = usePasteHintStore.getState()
    const origin = cast?.origin ?? 'broadcast'
    const older = !!cast && latestBroadcast.get(sessionId) !== cast
    // #853: a note that said some wait is resolved by the count that follows.
    if (!note || (older && missedCount(tally) === 0)) { store.resolve(sessionId, origin); return }
    const hint = note.hint ? [note.hint] : undefined
    const resend = resendIdsOf(tally)
    if (cast) {
      const telling = JSON.stringify([note, resend])
      if (cast.told === telling) return
      cast.told = telling
    }
    if (older) store.resolve(sessionId, origin)
    // A miss is seen: a note with a time starts it only once the tab shows it.
    const seen = missedCount(tally) > 0 ? { untilSeen: true } : {}
    const notify = (notice: Omit<TabNoticeInput, 'text' | 'hint' | 'origin'>) => store.notify(sessionId, { text: note.text, hint, origin, behind: older, ...seen, ...notice })
    if (resend.length > 0) {
      notify({
        tone: note.tone, ms: null, copy: text, dismissAfterCopy: keepCopy,
        action: { label: TOAST_WORDS.sendAgain, run: () => sendBroadcastAgain(resend, text, keepCopy, cast!) },
      })
      return
    }
    if (note.tone === 'error' && keepCopy) {
      notify({ tone: 'error', ms: null, copy: text, dismissAfterCopy: true })
      return
    }
    if (tally.waits.length > 0) {
      // Stays until the count that follows takes its place.
      notify({ tone: note.tone, ms: null, copy: text, dismissAfterCopy: keepCopy })
      return
    }
    notify({ tone: note.tone, ms: note.tone === 'ok' ? TOAST_MS.sent : TOAST_MS.paste })
  }

  /** Send again: the text to the sessions it can help, their answers written
   *  into the broadcast's record. One that has ended since gets nothing and is
   *  counted as ended. */
  const sendBroadcastAgain = (ids: readonly string[], text: string, keepCopy: boolean, cast: Broadcast, fromOwnTab = false) => {
    // Pressed in a missed session's tab: the pressed tab's notes keep their order.
    if (!fromOwnTab) latestBroadcast.set(sessionId, cast)
    cast.told = '' // the answer to a press is news, whatever it says: the toast it was pressed on may be gone by then
    const live = new Set(liveBroadcastPick(useSessionStore.getState().sessions, ids))
    const submit = submitForMany(text, keepCopy, cast, true)
    const say = (tally: BroadcastTally) => sayBroadcast(tally, text, keepCopy, cast)
    void broadcastPrompt(
      text,
      ids,
      (args, onWaiting) => (live.has(args.sessionId) ? submit(args, onWaiting) : Promise.resolve(GONE)),
      (id) => { if (live.has(id)) dropTmuxCopyModeBelief(id) },
      say,
      cast.answers,
    ).then(say)
  }

  /**
   * Type a command into the appropriate PTY. The original behaviour, unchanged,
   * except for an SSH partner that is not at its shell yet (above) and a
   * prompt button for the agent, which main types (#333, below).
   *
   * `expectBleed` is set when we know the line starts a Windows GUI-subsystem
   * program (#379): it will `AttachConsole` to this pty's console and write its
   * log straight into the screen buffer, over whatever TUI is drawing there.
   * Those bytes never reach xterm, so xterm's model and the screen silently
   * disagree — fix E arms a repaint sweep to put them back in step. It cannot
   * un-draw the log; only the TUI's next frame does that.
   */
  const typeIntoPty = (cmd: CustomCommand, fullCommand: string, expectBleed = false) => {
    const target = cmd.target || 'claude'
    const webViewUrl = cmd.webView?.enabled ? cmd.webView.url : null
    // #333: a prompt button for the agent in the main pane is typed by main,
    // by one rule for every session (the text, then its Enter as its own
    // write; Codex's submit rule on Codex; the text only when the setting
    // says so). Shell line and partner buttons, and a preload with no bridge
    // (an older one, or a test harness), keep the one write of line and Enter.
    const promptForAgent = target === 'claude' && !!caps.agent && effectiveKind(cmd, caps) === 'prompt'
    const writeTo = (ptyId: string) => {
      if (promptForAgent && ptyId === sessionId && typeof window.electronAPI?.pty?.submitPrompt === 'function') {
        // Main sends the tmux leave key itself, so the wheel's belief that
        // the scrollback view is open goes now.
        dropTmuxCopyModeBelief(ptyId)
        submitPromptButton(ptyId, fullCommand)
      } else {
        writeSessionInput(ptyId, fullCommand + '\r')
      }
      if (expectBleed) scheduleBleedRepaints(ptyId)
      if (webViewUrl) startWebviewPolling(webViewUrl)
      else if (webviewUrls.length > 0) void probeWebviewUrls(webviewKey, webviewUrls)
      // Hand the keyboard to the terminal that just received the command
      // (owner bug report 2026-08-27): the click leaves focus on the chip, so
      // the user's follow-up Enter re-activates the BUTTON and injects the
      // command a second time. TerminalView owns the xterm instance; it
      // listens for this and focuses the helper textarea.
      window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: ptyId } }))
    }
    // Command buttons v1 (ADR-040, PR 2): a partner button types into the
    // partner its place names (lib/command-place.ts partnerFor). A place this
    // build does not know is never run (the row greys it; a press that gets
    // here anyway types nothing).
    const partner = target === 'partner' ? partnerFor(placeApplies(cmd) ? cmd : {}, caps) : null
    if (target === 'partner' && partner === null) return
    if (partner === 'here') {
      // This computer's partner of a session on another machine: the local
      // path, never the gate below (that one follows the machine's partner's
      // connection). Open it and bring it into view, then type once its shell
      // is up.
      const hereId = partnerPtyIdOf(webviewKey, 'here')
      const switching = partnerShown !== 'here'
      if (switching) onShowPartner?.('here')
      writeWhenUp(hereId, () => writeTo(hereId), switching, PLACE_WORDS.thisComputer)
      return
    }
    if (target === 'partner' && partnerRemote && partnerSessionId && partnersAtShell.get(partnerSessionId) !== partnerConnection) {
      // Show it (the press often starts its connection), type nothing, and say
      // so. No queueing: the user signs in if asked and presses again at the
      // shell prompt. The note follows the state now. A connection that
      // failed never reaches 'shell-only': only a Restart opens it again.
      // 'skipped' is not expected for a partner (the overlay offers Skip only
      // in states a plain-shell partner never enters); if it happens, main
      // moves it to 'shell-only' at its next prompt, and a Restart also works.
      if (partnerShown !== 'session') showSessionPartner()
      // A state and a few words, in the tab's toast. Command buttons v1: the
      // tab has two partners, so the toast names the one it was for, the
      // machine by its given name.
      const state = partnerFlowState.current
      const words = state === 'failed' ? PARTNER_NOT_TYPED.failed
        : state === 'skipped' ? PARTNER_NOT_TYPED.skipped
          : state === 'claude-running' ? PARTNER_NOT_TYPED.notAtPrompt
            : state === PARTNER_NOTHING_STARTED ? PARTNER_NOT_TYPED.nothingStarted
              : PARTNER_NOT_TYPED.connecting
      usePasteHintStore.getState().notify(sessionId, { ...partnerNotTyped(words, machineName), tone: 'info', ms: TOAST_MS.paste, origin: 'partner' })
      return
    }
    if (target === 'partner' && partnerShown !== 'session' && (onShowPartner || onTogglePartner) && partnerSessionId) {
      showSessionPartner()
      // The machine's partner passed the gate above: its shell is up. A
      // partner on this computer may be opening for the first time: its line
      // waits for its shell (writeWhenUp), so no keystroke is lost.
      if (partnerRemote) setTimeout(() => writeTo(partnerSessionId), PANE_SWITCH_MS)
      else writeWhenUp(partnerSessionId, () => writeTo(partnerSessionId), true)
      return
    }
    if (target === 'partner' && partnerSessionId && !partnerRemote) {
      // A partner on this computer already in view may still be starting
      // (pressed just after Partner opened it): its line waits for its shell
      // too, so no keystroke goes to a PTY that is not there yet. One that
      // runs takes it at once.
      writeWhenUp(partnerSessionId, () => writeTo(partnerSessionId), false)
      return
    }
    if (target === 'claude' && isPartnerActive && onTogglePartner) {
      onTogglePartner()
      setTimeout(() => writeTo(sessionId), 100)
      return
    }
    const targetId = target === 'partner' && partnerSessionId ? partnerSessionId : sessionId
    writeTo(targetId)
  }

  /**
   * Command buttons v1 (ADR-040, PR 2): type into a partner on this computer
   * once its shell is up. One that runs (its start answered) takes the line
   * at once, after the pane switch when one was made; one opening for the
   * first time takes it at its first output, so no keystroke goes to a PTY
   * that is not there yet. One listener and one timer per press, gone at the
   * first output or the cap; a partner that has not started by the cap gets
   * nothing, and the toast says so (`where`: the partner's place, This
   * computer, on a tab with two). A preload without the output channel (an
   * older one, a test harness) keeps the old fixed delay.
   */
  const writeWhenUp = (ptyId: string, write: () => void, switching: boolean, where?: string) => {
    const up = () => hasSpawned(ptyId) && !isStartAwaited(ptyId)
    const onData = window.electronAPI?.pty?.onData
    if (up() || typeof onData !== 'function') {
      if (switching) setTimeout(write, PANE_SWITCH_MS)
      else write()
      return
    }
    let done = false
    let stop: (() => void) | undefined
    let cap: ReturnType<typeof setTimeout> | undefined
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      stop?.()
      if (cap !== undefined) clearTimeout(cap)
      if (ok) { write(); return }
      usePasteHintStore.getState().notify(sessionId, { ...partnerNotTyped(PARTNER_NOT_TYPED.notUp, where), tone: 'info', ms: TOAST_MS.paste, origin: 'partner' })
    }
    cap = setTimeout(() => finish(up()), SHELL_UP_CAP_MS)
    stop = onData(ptyId, () => finish(true))
    if (done) stop()
  }

  /** This computer's home folder once main has answered it (homeFolder.ts,
   *  asked once for the app's run): the folder a line for this computer's
   *  partner of a session on another machine is probed and captured in.
   *  undefined: not asked by this bar yet. */
  const home = useRef<string | null | undefined>(undefined)

  /** Whether a line goes to this computer's partner of a session on another
   *  machine: it runs here, in this computer's home folder. */
  const runsInHerePartner = (cmd: CustomCommand): boolean =>
    cmd.target === 'partner' && placeApplies(cmd) && tabIsFar(caps) && partnerFor(cmd, caps) === 'here'

  /** The folder a line for a shell on this computer is probed and captured
   *  in (#379): the session's folder, or, for this computer's partner of a
   *  session on another machine, this computer's home folder (that partner
   *  starts there; the session's folder is on the machine, and is never
   *  used). undefined for that one while the home folder is not known yet;
   *  null when main gave none. */
  const localCwdFor = (cmd: CustomCommand): string | null | undefined =>
    runsInHerePartner(cmd) ? home.current : session?.workingDirectory

  /** Run a command line from the console-less main process and show its log. */
  const runCaptured = (cmd: CustomCommand, fullCommand: string) => {
    void window.electronAPI.exe
      .runCaptured({ command: fullCommand, cwd: localCwdFor(cmd) ?? undefined })
      .then((res) => {
        if (!res.runId) {
          // Refused (the file changed between the probe and the spawn, or the
          // cap is full). The user explicitly asked NOT to have their pane
          // painted over, so falling back silently is the one thing we must not
          // do: type it, and open the panel to say what happened.
          typeIntoPty(cmd, fullCommand, true)
          setCapturedRun({ runId: null, label: cmd.label, command: fullCommand, exePath: res.exePath, startError: res.error })
          return
        }
        setCapturedRun({ runId: res.runId, label: cmd.label, command: fullCommand, exePath: res.exePath })
      })
      .catch((err: unknown) => {
        typeIntoPty(cmd, fullCommand, true)
        setCapturedRun({
          runId: null,
          label: cmd.label,
          command: fullCommand,
          exePath: null,
          startError: err instanceof Error ? err.message : 'The app could not start that program.',
        })
      })
  }

  /** Act on a probe result. Pure routing — no I/O of its own. */
  const actOnProbe = (cmd: CustomCommand, fullCommand: string, res: ExeProbeResult) => {
    // `gui` always carries a resolved path; anything else keeps the old route.
    if (res.status !== 'gui' || !res.exePath) { typeIntoPty(cmd, fullCommand); return }
    if (cmd.guiExePolicy === 'capture') { runCaptured(cmd, fullCommand); return }
    setGuiPrompt({ cmd, fullCommand, exePath: res.exePath })
  }

  /**
   * What `sendCommand` will do, when that can be decided without any I/O.
   * Returns null when a probe is genuinely needed.
   *
   * This exists for ORDERING (#379, review MAJOR-6). Making every shell press
   * asynchronous meant two rapid presses could reach the pty out of order, and
   * the write used to be strictly ordered. Deciding synchronously wherever
   * possible keeps the overwhelmingly common case on the old, ordered path; the
   * queue below covers the rest.
   */
  const syncDecision = (cmd: CustomCommand, fullCommand: string): (() => void) | null => {
    if (effectiveKind(cmd, caps) !== 'shell') return () => typeIntoPty(cmd, fullCommand)
    // #86: a line for a shell on another machine (an SSH tab's partner, or its
    // own terminal) runs THERE. The probe and a captured run look at, and
    // start, programs on this computer, so neither applies: it is typed, as
    // always. Command buttons v1: a line for this computer's partner runs
    // here, and is probed in its home folder.
    const place = cmd.target === 'partner' && placeApplies(cmd) ? (partnerFor(cmd, caps) ?? undefined) : undefined
    if (caps.runsOn(cmd.target || 'claude', place) === 'remote') return () => typeIntoPty(cmd, fullCommand)
    if (cmd.guiExePolicy === 'terminal') return () => typeIntoPty(cmd, fullCommand, true)
    // No probe available (an older preload, or a test harness that does not stub
    // it): type it, exactly as the button always did. The warning is an
    // improvement on the old behaviour, never a precondition for it.
    if (typeof window.electronAPI?.exe?.probe !== 'function') return () => typeIntoPty(cmd, fullCommand)
    if (runsInHerePartner(cmd)) {
      // The home folder not known yet: the probe waits for it (sendCommand).
      if (home.current === undefined) return null
      // Main gave none: never the session's folder on the machine; typed, as
      // a line with no probe is.
      if (home.current === null) return () => typeIntoPty(cmd, fullCommand)
    }
    const cwd = localCwdFor(cmd) ?? undefined
    const cached = getCachedProbe(fullCommand, cwd)
    if (cached) return () => actOnProbe(cmd, fullCommand, cached)
    return null
  }

  /**
   * Send a command, checking first whether its program is one that will paint
   * over the terminal instead of printing into it (#379).
   *
   * Only a SHELL line is probed. A prompt button's text goes to Claude's TUI as
   * text — no program is started by it, so there is nothing to sniff, and a
   * probe there would be both wrong and a wasted IPC round trip on every press.
   * Everything the probe cannot answer (not Windows, unresolved program, a
   * console-subsystem exe, a script) falls through to exactly the old path.
   *
   * Presses are kept in order: once anything is queued, everything queues behind
   * it, so a slow first probe cannot let a later press overtake it.
   */
  const sendCommand = (cmd: CustomCommand, fullCommand: string) => {
    const decided = syncDecision(cmd, fullCommand)
    if (decided && pendingSends.current === 0) { decided(); return }

    pendingSends.current += 1
    sendQueue.current = sendQueue.current
      .then(async () => {
        if (runsInHerePartner(cmd) && home.current === undefined) home.current = await homeFolder()
        const again = syncDecision(cmd, fullCommand)
        if (again) { again(); return }
        const cwd = localCwdFor(cmd) ?? undefined
        try {
          const res = await window.electronAPI.exe.probe({ command: fullCommand, cwd })
          setCachedProbe(fullCommand, cwd, res)
          actOnProbe(cmd, fullCommand, res)
        } catch {
          // A probe that fails tells us nothing, and must never cost the user
          // their command. Old path.
          typeIntoPty(cmd, fullCommand)
        }
      })
      .finally(() => { pendingSends.current -= 1 })
  }

  /**
   * #399: whether a press of this button can go to every open session from
   * this bar: a simple Global prompt (broadcastBlocker: no arguments, no
   * secret), pressed on an agent session, with main's prompt path in the
   * preload (an older preload or a test harness without it presses as a
   * single button).
   */
  const canBroadcast = (cmd: CustomCommand): boolean =>
    !!caps.agent && !caps.isAsk && broadcastBlocker(cmd) === null && typeof window.electronAPI?.pty?.submitPrompt === 'function'

  /**
   * Whether this button's prompt can go to all sessions
   * ONCE, from its right-click menu's "Broadcast…": canBroadcast
   * with broadcastBlocker's Global line left out (oneOffBroadcastBlocker), so
   * a Session prompt can too. The menu's enabled state (layout.ts
   * sendToAllOffer) must stay in step with this rule; the menu also hides the
   * item on a broadcast button, a shell line and a page.
   */
  const canBroadcastOnce = (cmd: CustomCommand): boolean =>
    !!caps.agent && !caps.isAsk && oneOffBroadcastBlocker(cmd) === null && typeof window.electronAPI?.pty?.submitPrompt === 'function'

  /** One press that sends to many sessions, with its own record and toast. */
  const sendToMany = (text: string, targets: readonly string[], keepCopy: boolean) => {
    const cast = newBroadcast()
    latestBroadcast.set(sessionId, cast)
    const say = (tally: BroadcastTally) => sayBroadcast(tally, text, keepCopy, cast)
    void broadcastPrompt(text, targets, submitForMany(text, keepCopy, cast, false), dropTmuxCopyModeBelief, say, cast.answers)
      .then(say)
  }

  /**
   * #399: send this button's prompt to each of `targets` (the sessions the
   * chooser's answer reaches at the press, #413), each through its own prompt
   * path in main (lib/commandBroadcast: the sends, the count), and show one
   * note on this tab with the count. This tab gets what a single press gives
   * it besides: its page watch starts, and the pane it shows afterwards takes
   * the keyboard: its agent pane when it is one of the targets, else the
   * partner shell it was showing.
   */
  const broadcastCommand = (cmd: CustomCommand, targets: readonly string[]) => {
    const text = buildFullCommand(cmd)
    trackUsage('commands.broadcast')
    const showAgentPane = !!isPartnerActive && !!onTogglePartner && targets.includes(sessionId)
    if (showAgentPane) onTogglePartner?.()
    sendToMany(text, targets, false)
    const webViewUrl = cmd.webView?.enabled ? cmd.webView.url : null
    if (webViewUrl) startWebviewPolling(webViewUrl)
    else if (webviewUrls.length > 0) void probeWebviewUrls(webviewKey, webviewUrls)
    // The keyboard goes to the pane this tab shows after the press: its agent
    // pane, or its partner shell when that stayed up (this tab was not picked).
    const keyboardTo = isPartnerActive && !showAgentPane && partnerInViewId ? partnerInViewId : sessionId
    const handOff = () => window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: keyboardTo } }))
    // A pane switched in by this press takes the request only once it is shown
    // (TerminalView listens while it is active), so wait for the switch, as a
    // single press does (typeIntoPty); sent now, the request would be dropped.
    if (showAgentPane) setTimeout(handOff, 100)
    else handOff()
  }

  /** #413: the button a broadcast press asked about, until All, Send or
   *  Cancel answers the chooser. Read and cleared by the first answer, so a
   *  second Enter or a second click cannot send it twice. A held Enter's
   *  repeats never answer it at all: the chooser swallows them. The sessions
   *  are read from the session store at the press, so the bar does not redraw
   *  on every session change to keep a list nobody is looking at. With no
   *  session to send to, the tab says so and nothing asks. `once`: asked
   *  from the right-click menu's "Broadcast…" (#450), so the
   *  answer is read again by that route's own rule. */
  const askedBroadcast = useRef<{ id: string; once: boolean } | null>(null)
  const broadcastPresses = useRef(0)
  const askBroadcast = (cmd: CustomCommand, once = false) => {
    const listed = broadcastTargets(useSessionStore.getState().sessions)
    if (listed.length === 0) {
      sayBroadcast(tallyBroadcast([]), '', false)
      return
    }
    askedBroadcast.current = { id: cmd.id, once }
    broadcastPresses.current += 1
    // #819: it opens on the button's saved side (a one-off, and a button that
    // does not broadcast, on All). The chooser changes the side for this press
    // only: nothing here writes the button.
    setConfirm({ kind: 'broadcast', commandId: cmd.id, listed, press: broadcastPresses.current, side: once ? 'all' : savedBroadcastSide(cmd) })
  }
  const answerBroadcast = (answer: BroadcastAnswer | null) => {
    const asked = askedBroadcast.current
    askedBroadcast.current = null
    setConfirm(null)
    if (!answer || !asked) return
    // Read again: the button may have been edited while the chooser was up,
    // and a picked session may have ended or changed side (it gets nothing:
    // the side is read again with the ids). A one-off from the menu is read by
    // the one-off rule, so a Session prompt still goes.
    const cmd = commands.find((c) => c.id === asked.id)
    if (cmd && (asked.once ? canBroadcastOnce(cmd) : canBroadcast(cmd))) broadcastCommand(cmd, liveBroadcastPick(useSessionStore.getState().sessions, answer.ids, answer.side))
  }

  /**
   * 2.1.3-beta.31, changes 3 and 4: Announce's Send. The
   * gate is "is there an open agent session" (broadcastTargets), not "is this
   * tab an agent", so a terminal-only tab can announce too. With none, the tab
   * says so, nothing asks and the draft stays.
   *
   * 2.1.3-beta.42 (#819): the box says where it goes (its switch: All, Local
   * or Remote), so Send sends at once to the sessions of that side, read at
   * the press (broadcastTargetsOn); the chooser no longer follows it. A side
   * with none open sends nothing and never widens to All: the tab says so and
   * the draft stays. Choose sessions (askAnnounce) opens the chooser's list
   * for that side, titled "Send announcement to".
   */
  const announcePresses = useRef(0)
  const sendAnnounce = (text: string) => {
    setAnnounceAt(null)
    const targets = broadcastTargetsOn(useSessionStore.getState().sessions, announceSide)
    if (targets.length === 0) {
      sayBroadcast(tallyBroadcast([]), '', true)
      return
    }
    deliverAnnouncement(text, targets)
  }
  const askAnnounce = () => {
    const listed = broadcastTargets(useSessionStore.getState().sessions)
    setAnnounceAt(null)
    if (listed.length === 0) {
      sayBroadcast(tallyBroadcast([]), '', true)
      return
    }
    announcePresses.current += 1
    setConfirm({ kind: 'announce', listed, press: announcePresses.current, side: announceSide })
  }
  /** The chooser's answer. Cancel (or Escape) goes back to the compose box,
   *  the text kept. A pick sends the draft to each session it still reaches,
   *  through the broadcast path (each session's own prompt path in main: the
   *  agent's submit rule and "Type it only" hold), clears the draft, and shows
   *  one note with the count on this tab. */
  const announceAnchor = useRef<DOMRect | null>(null)
  const answerAnnounce = (answer: BroadcastAnswer | null) => {
    setConfirm(null)
    if (!answer) {
      if (announceAnchor.current) setAnnounceAt(announceAnchor.current)
      return
    }
    const text = announcementText(announceDraft)
    if (text === null) return
    const targets = liveBroadcastPick(useSessionStore.getState().sessions, answer.ids, answer.side)
    if (targets.length === 0) {
      // Every session picked ended while the chooser was up: nothing went, so
      // the draft stays.
      sayBroadcast(tallyBroadcast([]), '', true)
      return
    }
    deliverAnnouncement(text, targets)
  }
  /** One announcement to these sessions (already read at the press), by the
   *  one path Send and the chooser share: the draft goes, the usage is counted,
   *  each session takes it through its own prompt path, the tab says how many,
   *  and the keyboard goes back to the pane this tab shows. */
  const deliverAnnouncement = (text: string, targets: string[]) => {
    setAnnounceDraft?.('')
    // The broadcast feature's own id: an announcement is a send to many
    // sessions (a dedicated id needs its tips-store entry first).
    trackUsage('commands.broadcast')
    sendToMany(text, targets, true)
    // The keyboard goes back to the pane this tab shows.
    const keyboardTo = isPartnerActive && partnerInViewId ? partnerInViewId : sessionId
    window.dispatchEvent(new CustomEvent('ccc:focus-terminal', { detail: { sessionId: keyboardTo } }))
  }

  /** `shift`: a Shift+click (#399). On a simple Global prompt it is a
   *  broadcast press (the chooser asks, #413); on any other button it is a
   *  plain press. */
  const runCommand = (cmd: CustomCommand, withArgsAt?: DOMRect, shift = false) => {
    if (cmd.kind === 'page') {
      if (!isAllowedBrowserUrl(cmd.pageUrl)) { console.warn('[CommandBar] page command has no usable URL:', cmd.label); return }
      // D11 (PARI42 PR 7): an address of this computer's own is not a page of a tab on another machine; the tab says so and no pane opens.
      if (refuseOwnAddressOfAnotherMachine(webviewKey, cmd.pageUrl)) return
      trackUsage('webview.opened')
      useWebviewStore.getState().navigate(webviewKey, cmd.pageUrl) // opens the browser pane; the store evicts canvas/logs itself
      return
    }
    if (withArgsAt && (cmd.defaultArgs?.length || cmd.lastCustomArgs?.length)) {
      trackUsage('commands.ctrl-click-args')
      setArgsPopover({ cmd, rect: withArgsAt })
      return
    }
    // #413: every broadcast press asks, All or the sessions picked (the
    // owner: "they should be given the option of all or select session"): a
    // plain press (or a Shift+click) of a button set to Broadcast, and a
    // Shift+click on any other simple Global prompt. A slip sends nothing.
    if (canBroadcast(cmd) && (shift || isBroadcastButton(cmd))) { askBroadcast(cmd); return }
    sendCommand(cmd, buildFullCommand(cmd))
  }

  const handleClick = (cmd: CustomCommand, e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement)?.getBoundingClientRect?.()
    // Drop the chip's focus BEFORE running: whatever the command does (write
    // to a pty, open a page, pop the args form), a follow-up Enter must never
    // re-press this button (owner bug report 2026-08-27). The pty path then
    // moves focus into the terminal via ccc:focus-terminal; Alt+Enter's
    // keyboard-run path (roving tabindex) is untouched.
    ;(e.currentTarget as HTMLElement)?.blur?.()
    runCommand(cmd, e.ctrlKey && rect ? rect : undefined, e.shiftKey)
  }

  // A button's secrets after a save, by the one list of its keys
  // (lib/command-secret-save): each new value written, each key of a secret
  // the save dropped deleted, on Save and not before. A failed write says
  // Secret not saved on this tab's toast.
  const secretTell = { who: 'CommandBar', sessionId }
  const handleAdd = (data: Omit<CustomCommand, 'id'>, argSecret?: string, namedValues?: Readonly<Record<string, string>>) => {
    const id = generateId()
    addCommand({ ...data, id })
    writeButtonSecrets(undefined, { ...data, id }, { ...namedValues, ...(argSecret ? { [id]: argSecret } : {}) }, secretTell)
    trackUsage('commands.create-command')
    setShowDialog(null)
  }

  const handleEdit = (data: Omit<CustomCommand, 'id'>, argSecret?: string, namedValues?: Readonly<Record<string, string>>) => {
    if (!editingCommand) return
    const id = editingCommand.id
    updateCommand(id, { ...data, needsReview: undefined })
    writeButtonSecrets(editingCommand, { ...editingCommand, ...data, id }, { ...namedValues, ...(argSecret ? { [id]: argSecret } : {}) }, secretTell)
    setEditingCommand(null)
  }

  /** Every key the button holds goes with it: its own, held or not, and each
   *  named secret's (shared/command-secret commandSecretKeys). */
  const deleteCommand = (id: string) => {
    const cmd = commands.find((c) => c.id === id)
    for (const key of commandSecretKeys(cmd ?? { id }, { withOwn: true })) void window.electronAPI.credentials.delete(key)
    removeCommand(id)
  }

  // ---- menus ----------------------------------------------------------------
  const openMenu = (e: React.MouseEvent, m: MenuSeed) => {
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    setMenu({ ...m, x: e.clientX, y: e.clientY, el, at: { x: e.clientX, y: e.clientY, from: el } })
  }
  const openMenuAt = (el: HTMLElement, m: MenuSeed) => {
    const r = el.getBoundingClientRect()
    setMenu({ ...m, x: r.left, y: r.bottom + 2, el, at: el })
  }

  // ---- drag -----------------------------------------------------------------
  const bandOfCmd = (c: CustomCommand): CommandBand => (c.scope === 'global' ? 'global' : 'config')
  const dropCommand = (movedId: string, band: CommandBand, beforeId: string | null) => {
    const moved = commands.find((c) => c.id === movedId)
    if (!moved) return
    if (bandOfCmd(moved) !== band) { setConfirm({ kind: 'scope', commandId: movedId, band, beforeId }); return }
    store.moveCommand(movedId, beforeId, band, configId)
  }
  const endDrag = () => { setDragId(null); setDragOverId(null); setDragOverSlot(null); setDragOverSectionId(null); setDragSectionId(null) }

  const onChipDragStart = (e: React.DragEvent, cmd: CustomCommand) => {
    setDragId(cmd.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', cmd.id)
    e.dataTransfer.setData('application/x-command', cmd.id)
  }
  const onChipDragOver = (e: React.DragEvent, cmd: CustomCommand) => {
    if (!dragId || dragId === cmd.id) return
    e.preventDefault(); e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setDragOverId(cmd.id); setDragOverSlot(null); setDragOverSectionId(null)
  }
  const onChipDrop = (e: React.DragEvent, target: CustomCommand, band: CommandBand) => {
    e.preventDefault(); e.stopPropagation()
    if (dragId && dragId !== target.id) dropCommand(dragId, band, target.id)
    endDrag()
  }
  const onSlotDragOver = (e: React.DragEvent, band: CommandBand) => {
    if (!dragId) return
    e.preventDefault(); e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    setDragOverSlot(band); setDragOverId(null)
  }
  const onSlotDrop = (e: React.DragEvent, band: CommandBand) => {
    e.preventDefault(); e.stopPropagation()
    if (dragId) dropCommand(dragId, band, null)
    endDrag()
  }
  const onSectionDragOver = (e: React.DragEvent, section: CommandSection) => {
    if (dragId) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setDragOverSectionId(section.id); setDragOverId(null) }
    else if (dragSectionId && dragSectionId !== section.id) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setDragOverSectionId(section.id) }
  }
  const onSectionDrop = (e: React.DragEvent, section: CommandSection) => {
    e.preventDefault(); e.stopPropagation()
    const sectionBand: CommandBand = section.scope === 'global' ? 'global' : 'config'
    if (dragId) {
      // Membership: the ONLY drop that writes sectionId (D7). Across bands the
      // section's band wins: the scope change is confirmed FIRST and the
      // section is written with it -- Cancel leaves the chip exactly where it was.
      const moved = commands.find((c) => c.id === dragId)
      if (moved && bandOfCmd(moved) !== sectionBand) setConfirm({ kind: 'scope', commandId: dragId, band: sectionBand, beforeId: null, sectionId: section.id })
      else store.setCommandSection(dragId, section.id)
    } else if (dragSectionId && dragSectionId !== section.id) {
      const dragged = sections.find((s) => s.id === dragSectionId)
      const draggedBand: CommandBand = dragged?.scope === 'global' ? 'global' : 'config'
      if (dragged && draggedBand !== sectionBand) {
        // A section label dropped in the OTHER band is a scope change for the
        // section and every button in it -- confirmed, never silent.
        setConfirm({ kind: 'section-band', sectionId: dragged.id, band: sectionBand })
      } else {
        const next = [...sections]
        const from = next.findIndex((s) => s.id === dragSectionId)
        const to = next.findIndex((s) => s.id === section.id)
        if (from !== -1 && to !== -1) { const [m] = next.splice(from, 1); next.splice(to, 0, m); reorderSections(next) }
      }
    }
    endDrag()
  }

  // ---- keyboard (roving focus inside a band; Alt+arrows reorder) --------------
  // fix round 1: the arrow keys' stops in a band are its
  // chips, after Announce in the Global band, which is then its one tab stop.
  const BAND_FOCUS_STOPS = '[data-testid="command-announce"], [data-testid="command-chip"]'
  const announceKeyDown = (e: React.KeyboardEvent) => {
    const el = e.currentTarget as HTMLElement
    const stops = Array.from(el.closest('[data-band]')?.querySelectorAll<HTMLElement>(BAND_FOCUS_STOPS) ?? [])
    if (e.key === 'ArrowRight') { e.preventDefault(); stops[Math.min(stops.length - 1, stops.indexOf(el) + 1)]?.focus() }
    else if (e.key === 'End') { e.preventDefault(); stops[stops.length - 1]?.focus() }
    else if (e.key === 'ArrowLeft' || e.key === 'Home') e.preventDefault()
  }
  const chipKeyDown = (e: React.KeyboardEvent, cmd: CustomCommand, plan: BandPlan) => {
    const el = e.currentTarget as HTMLElement
    const bandEl = el.closest('[data-band]')
    const chips = Array.from(bandEl?.querySelectorAll<HTMLElement>(BAND_FOCUS_STOPS) ?? [])
    const i = chips.indexOf(el)
    const ordered = plan.chips
    const idx = ordered.findIndex((c) => c.id === cmd.id)
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.altKey && e.shiftKey) {
      // Across bands: the same scope change as a cross-band drop, same confirm (D7).
      e.preventDefault()
      const other: CommandBand = plan.band === 'global' ? 'config' : 'global'
      if (other === 'config' && !configId) return
      setConfirm({ kind: 'scope', commandId: cmd.id, band: other, beforeId: null })
      return
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.altKey) {
      e.preventDefault()
      const dir = e.key === 'ArrowLeft' ? -1 : 1
      const j = idx + dir
      if (j < 0 || j >= ordered.length) return
      const beforeId = dir === -1 ? ordered[j].id : (ordered[j + 1]?.id ?? null)
      store.moveCommand(cmd.id, beforeId, plan.band, configId)
      requestAnimationFrame(() => { const again = Array.from(bandEl?.querySelectorAll<HTMLElement>('[data-testid="command-chip"]') ?? []); again.find((b) => b.dataset.commandId === cmd.id)?.focus() })
      return
    }
    if (e.key === 'ArrowLeft') { e.preventDefault(); chips[Math.max(0, i - 1)]?.focus(); return }
    if (e.key === 'ArrowRight') { e.preventDefault(); chips[Math.min(chips.length - 1, i + 1)]?.focus(); return }
    if (e.key === 'Home') { e.preventDefault(); chips[0]?.focus(); return }
    if (e.key === 'End') { e.preventDefault(); chips[chips.length - 1]?.focus(); return }
    if (e.key === 'Enter' && e.altKey) { e.preventDefault(); runCommand(cmd, el.getBoundingClientRect()); return }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); openMenuAt(el, { kind: 'command', id: cmd.id }); return }
  }

  // ---- hiding core tools ------------------------------------------------------
  const closePaneIfOpen = (tool: CoreToolId) => {
    if (tool === 'canvas') { const st = useExcalidrawStore.getState(); if (st.bySessionId[sessionId]?.isOpen) st.togglePane(sessionId) }
    if (tool === 'browser') { const st = useWebviewStore.getState(); if (st.bySessionId[webviewKey]?.isOpen) st.setOpen(webviewKey, false) }
    if (tool === 'logs') { const st = useLogsStore.getState(); if (st.bySessionId[sessionId]?.isOpen) st.togglePane(sessionId) }
    if (tool === 'partner' && isPartnerActive && onTogglePartner) onTogglePartner()
  }
  const doHide = (tool: CoreToolId, where: 'session' | 'everywhere') => {
    closePaneIfOpen(tool)
    hideCoreTool?.(tool, where, webviewKey)
    setConfirm(null)
  }
  // Hiding the Partner tool, or Canvas or Browser while their pane is open,
  // asks first (the confirm card); the menu's two places say so (R2).
  const hideAsks = (tool: CoreToolId) =>
    tool === 'partner' ||
    (tool === 'canvas' && !!useExcalidrawStore.getState().bySessionId[sessionId]?.isOpen) ||
    (tool === 'browser' && !!useWebviewStore.getState().bySessionId[webviewKey]?.isOpen)
  const requestHide = (tool: CoreToolId, where: 'session' | 'everywhere') => {
    if (hideAsks(tool)) { setConfirm({ kind: 'hide', tool }); setMenu(null); return }
    doHide(tool, where)
    setMenu(null)
  }

  // ---- folding -----------------------------------------------------------------
  const foldBands: FoldBand[] = useMemo(() => plans.map((p) => ({
    key: p.band,
    ids: p.chips.filter((c) => !(c.sectionId && collapsedSectionIds.includes(c.sectionId))).map((c) => c.id),
    pinned: new Set(p.chips.filter((c) => c.pinned).map((c) => c.id)),
    // A band whose pill is already on the row (buttons that cannot run here)
    // needs no room reserved for it.
    hasPill: p.inapplicable.length > 0,
  })), [plans, collapsedSectionIds])
  const { folded } = useBandFolding(rowRef, foldBands, !!dragId, compact)

  const configName = useMemo(() => session?.label, [session])
  // The saved configs, in their order, for the dialog's Selected configs.
  const savedConfigs = useConfigStore((s) => s.configs)
  const configRefs = useMemo(() => savedConfigs.map((c) => ({ id: c.id, label: c.label })), [savedConfigs])

  // ---- render helpers -----------------------------------------------------------
  const renderBand = (plan: BandPlan) => {
    const band = plan.band
    const foldedIds = folded[band] ?? new Set<string>()
    const foldedChips = plan.chips.filter((c) => foldedIds.has(c.id))
    const moreCount = foldedChips.length + plan.inapplicable.length
    let chipIndex = 0
    const sectionName = (id?: string) => plan.sections.find((s) => s.id === id)?.name
    // The persistent GLOBAL/SESSION text labels are retired (harmonise-remote
    // removals): the divider separates the two bands and each button carries its
    // scope in its own tooltip/menu. The leading divider still shows for a band
    // that carries commands (or during a drag); an empty idle band shows nothing.
    const bandEmpty = plan.chips.length === 0 && plan.inapplicable.length === 0
    // Announce is the Global band's first child on
    // every bar that has bands (Ask Conductor's has none), so that band is
    // never empty to the eye and its divider always shows.
    const announce = band === 'global'
    const showBandDivider = announce || !bandEmpty || !!dragId
    return (
      <React.Fragment key={band}>
        {showBandDivider && <div className="w-px h-4 mx-0.5 shrink-0" style={{ background: 'var(--border-subtle)' }} />}
        <div
          role="toolbar"
          aria-label={`${plan.label} commands`}
          className="flex items-center gap-1 shrink-0 rounded"
          data-band={band}
          data-testid={`command-band-${band}`}
          onContextMenu={(e) => openMenu(e, { kind: 'band', band })}
          onDragOver={(e) => onSlotDragOver(e, band)}
          onDrop={(e) => onSlotDrop(e, band)}
        >
          {announce && (
            <AnnounceButton
              open={announceAt !== null}
              typeOnly={typeOnly}
              onPress={(rect) => {
                announceAnchor.current = rect
                // 2.1.3-beta.42 (#819): a box that opens with nothing written
                // starts on All; one that opens on a draft kept stays where it
                // was left.
                if (announceAt === null && announcementText(announceDraft) === null) setAnnounceSide?.('all')
                setAnnounceAt((at) => (at ? null : rect))
              }}
              onKeyDown={announceKeyDown}
              compact={compact}
            />
          )}
          {/* Scope labels are gone (owner: the two command types don't need
              differentiating — a blank separator is enough, no words). But an
              EMPTY band still needs a visible drop zone while dragging (it is
              what scopes a command global vs session), so show a WORDLESS dashed
              box then — the tooltip carries the meaning for anyone who hovers. */}
          {bandEmpty && dragId && (
            <span
              className="shrink-0 w-8 h-4 rounded border border-dashed select-none pointer-events-none"
              style={{ borderColor: 'var(--border-subtle)' }}
              data-testid={`command-band-droptarget-${band}`}
              aria-label={band === 'global' ? 'Drop to show in every config' : 'Drop for this config only'}
              title={band === 'global' ? 'Drop to show in every config' : `Drop for this config only${configName ? ` (${configName})` : ''}`}
            />
          )}
          {plan.clusters.map((cluster) => (
            <React.Fragment key={cluster.kind}>
              {cluster.chips.some((c) => !foldedIds.has(c.id) && !(c.sectionId && collapsedSectionIds.includes(c.sectionId))) && <TargetMark kind={cluster.kind} band={band} />}
              {cluster.groups.map((group) => {
                const section = group.section
                const collapsed = !!section && collapsedSectionIds.includes(section.id)
                const visibleChips = group.chips.filter((c) => !foldedIds.has(c.id))
                if (!collapsed && visibleChips.length === 0) return null
                return (
                  <React.Fragment key={section?.id ?? '__loose'}>
                    {section && (
                      <SectionLabel
                        section={{ ...section, color: legibleSectionColor(section.color, resolvedTheme) }}
                        onContextMenu={(e) => openMenu(e, { kind: 'section', id: section.id })}
                        onClick={collapsed ? () => toggleSectionCollapse?.(section.id) : undefined}
                        draggable
                        onDragStart={(e) => { setDragSectionId(section.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-section', section.id) }}
                        onDragOver={(e) => onSectionDragOver(e, section)}
                        onDrop={(e) => onSectionDrop(e, section)}
                        onDragEnd={endDrag}
                        isDropTarget={dragOverSectionId === section.id}
                      />
                    )}
                    {collapsed ? (
                      <button
                        type="button"
                        className={CHIP_CLASS}
                        style={CHIP_STYLE}
                        onClick={() => toggleSectionCollapse?.(section!.id)}
                        onContextMenu={(e) => openMenu(e, { kind: 'section', id: section!.id })}
                        title={`${section!.name} — ${group.chips.length} button${group.chips.length === 1 ? '' : 's'}, collapsed. Click to expand.`}
                        data-testid="command-section-collapsed"
                      >
                        <span className="inline-block w-2 h-2 rounded-sm" style={{ background: section!.color || 'var(--text-muted)' }} aria-hidden />
                        {section!.name}
                        <span className="text-[9px]" style={{ color: 'var(--text-muted)' }}>{group.chips.length}</span>
                      </button>
                    ) : visibleChips.map((cmd) => {
                      const i = chipIndex++
                      return (
                        <CommandChipWithBand
                          key={cmd.id}
                          cmd={cmd}
                          caps={caps}
                          band={band}
                          sectionName={sectionName(cmd.sectionId)}
                          tabIndex={i === 0 && !announce ? 0 : -1}
                          onClick={(e) => handleClick(cmd, e)}
                          onContextMenu={(e) => openMenu(e, { kind: 'command', id: cmd.id })}
                          onKeyDown={(e) => chipKeyDown(e, cmd, plan)}
                          draggable
                          isDragging={dragId === cmd.id}
                          isDropTarget={dragOverId === cmd.id}
                          onDragStart={(e) => onChipDragStart(e, cmd)}
                          onDragOver={(e) => onChipDragOver(e, cmd)}
                          onDrop={(e) => onChipDrop(e, cmd, band)}
                          onDragEnd={endDrag}
                          compact={compact}
                        />
                      )
                    })}
                  </React.Fragment>
                )
              })}
            </React.Fragment>
          ))}
          {dragId && (
            <span
              className="inline-block w-7 h-7 rounded-md border border-dashed shrink-0"
              style={{ borderColor: dragOverSlot === band ? 'var(--brand)' : 'var(--border-strong)', background: dragOverSlot === band ? 'color-mix(in srgb, var(--brand) 12%, transparent)' : 'transparent' }}
              onDragOver={(e) => onSlotDragOver(e, band)}
              onDrop={(e) => onSlotDrop(e, band)}
              title="Drop here to put it at the end"
              data-testid={`command-end-slot-${band}`}
            />
          )}
          {moreCount > 0 && (
            <button
              type="button"
              className={CHIP_CLASS}
              style={{ ...CHIP_STYLE, background: 'var(--surface-overlay)', color: 'var(--text-primary)', borderColor: 'var(--border-strong)' }}
              onClick={(e) => setOverflowOpen({ band, anchor: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
              title={`${moreCount} more ${plan.label.toLowerCase()} command${moreCount === 1 ? '' : 's'}${plan.inapplicable.length ? ` (${plan.inapplicable.length} cannot run here)` : ''}`}
              aria-haspopup="dialog"
              data-testid={`command-more-${band}`}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
              {moreCount} more
            </button>
          )}
        </div>
      </React.Fragment>
    )
  }

  const coreWrap = (tool: CoreToolId, node: React.ReactNode) => (
    <span key={tool} className="contents" onContextMenu={(e) => openMenu(e, { kind: 'core', tool })} data-testid={`core-tool-${tool}`}>
      {node}
    </span>
  )

  // ---- the Partner tool (Command buttons v1, ADR-040) ----------------------------
  /** The agent's name, the way back's word ("Terminal" on a tab with none). */
  const agentWord = caps.agentName || 'Terminal'
  /** A session on another machine with the two-partner props: its tool opens
   *  the menu of the two places while no partner is in view. */
  const partnerMenuOffered = partnerRemote && !partnerOn && !!onShowPartner
  /** The session's machine by its own name (tabWhere.ts tabMachine). */
  const partnerMachine = partnerRemote ? machineName : ''
  const onPartnerTool = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (partnerOn || !partnerMenuOffered) { onTogglePartner?.(); return }
    setPartnerMenuAt(e.currentTarget)
  }

  // ---- the bar --------------------------------------------------------------------
  if (barCollapsed) {
    // Hidden by "Hide command bar"; Settings → Custom Commands shows it again.
    return <div className="shrink-0" data-testid="command-bar-hidden" />
  }

  const menuCmd = menu?.kind === 'command' ? commands.find((c) => c.id === menu.id) : undefined
  const menuSection = menu?.kind === 'section' ? sections.find((s) => s.id === menu.id) : undefined
  const confirmCmd = confirm && (confirm.kind === 'scope' || confirm.kind === 'delete' || confirm.kind === 'broadcast') ? commands.find((c) => c.id === confirm.commandId) : undefined
  /** How many configs a Selected configs button lists (2.1.3-beta.38), for the
   *  Delete card: the delete removes the button, and its secret, from each. */
  const confirmListed = confirmCmd ? configListOf(confirmCmd)?.length : undefined
  const overflowPlan = overflowOpen ? plans.find((p) => p.band === overflowOpen.band) : undefined

  return (
    <div className="flex flex-col shrink-0" onContextMenu={(e) => openMenu(e, { kind: 'bar' })} data-testid="command-bar">
      {/* The tab's notices are its toast, out of the status
          line's top-left corner (components/TabToast.tsx), never a bar here
          that pushed the status line up. */}
      <div
        ref={rowRef}
        className="flex items-center gap-1.5 px-2.5 py-[9px] border-t overflow-hidden"
        style={{ background: 'var(--surface-chrome)', borderColor: 'var(--border-subtle)' }}
        data-testid="command-row"
        data-compact={compact ? '' : undefined}
      >
        {/* Add — far left, prominent (owner). Click adds a command; the caret
            offers the rest. Not on the Ask session (#465): its bar carries no
            command bands, so there is nothing an Add could add to. */}
        {!caps.isAsk && (
        <span className="inline-flex items-stretch rounded-md border shrink-0 overflow-hidden" style={{ borderColor: 'color-mix(in srgb, var(--brand) 55%, transparent)', background: 'color-mix(in srgb, var(--brand) 16%, transparent)' }} data-testid="command-add">
          <button
            type="button"
            onClick={() => setShowDialog({ scope: configId ? 'config' : 'global' })}
            className="flex items-center gap-1 px-2.5 h-7 text-xs font-semibold focus-ring"
            style={{ color: '#5cb0ff' }}
            title="Add a command button"
            aria-label="Add command"
            data-testid="command-add-button"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 5v14M5 12h14" /></svg>
            Add
          </button>
          <button
            type="button"
            onClick={(e) => openMenuAt(e.currentTarget as HTMLElement, { kind: 'add' })}
            className="px-1 text-xs focus-ring"
            style={{ color: '#5cb0ff', borderLeft: '1px solid color-mix(in srgb, var(--brand) 45%, transparent)' }}
            title="Add command · Add section · Add note · Manage commands"
            aria-label="More ways to add"
            aria-haspopup="menu"
            aria-expanded={menu?.kind === 'add'}
            data-testid="command-add-caret"
          >
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M2.5 4l2.5 2.5L7.5 4" /></svg>
          </button>
        </span>
        )}

        {/* Core — the fixed tools. Components, never data, never drop targets.
            The Ask session (#465) keeps only Snap and Canvas: it is a slim help
            surface, so the project-facing tools — Logs (its runs are not
            indexed), Browser, Artifacts (a claude.ai surface), Partner and the
            encrypted Notes — never render there. */}
        <div role="toolbar" aria-label="Session tools" className="flex items-center gap-1 shrink-0" data-testid="command-band-core" onDragOver={(e) => { if (dragId) { e.dataTransfer.dropEffect = 'none' } }}>
          {!hiddenHere.has('snap') && caps.canSendImageToAgent && coreWrap('snap', <ScreenshotButton sessionId={sessionId} />)}
          {!hiddenHere.has('canvas') && coreWrap('canvas', <AgentCanvasButton sessionId={sessionId} />)}
          {!caps.isAsk && !hiddenHere.has('logs') && coreWrap('logs', <LogsButton sessionId={sessionId} structuralReason={caps.logsEmptyReason} remoteHost={caps.remoteHost} machineName={caps.machineName} />)}
          {!caps.isAsk && !hiddenHere.has('browser') && coreWrap('browser', <WebviewButton sessionId={webviewKey} />)}
          {!caps.isAsk && !hiddenHere.has('artifacts') && artifactsApplicable && coreWrap('artifacts', (
            <button
              type="button"
              onClick={openArtifacts}
              className="relative flex items-center gap-1.5 px-2 h-7 text-xs rounded border transition-colors whitespace-nowrap shrink-0 focus-ring bg-surface0/60 border-surface1/80 hover:bg-surface1 text-overlay1 hover:text-text"
              title="Open this account's artifacts on claude.ai"
              aria-label="Open artifacts"
              data-testid="artifacts-open"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
              </svg>
              Artifacts
            </button>
          ))}
          {!caps.isAsk && partnerEnabled && onTogglePartner && !hiddenHere.has('partner') && coreWrap('partner', (
            // Command buttons v1 (ADR-040): on a session on another machine,
            // with no partner in view, it opens the menu of the two places;
            // on one here it opens the partner. While a partner is in view it
            // is green, reads the agent's name, and is the way back.
            <button
              type="button"
              onClick={onPartnerTool}
              className={`relative flex items-center gap-1.5 px-2 h-7 text-xs rounded border transition-colors whitespace-nowrap shrink-0 focus-ring ${
                partnerOn
                  ? 'bg-green/20 border-green/70 text-green hover:bg-green/30'
                  : 'bg-surface0/60 border-surface1/80 hover:bg-surface1 text-overlay1 hover:text-text'
              }`}
              title={partnerOn ? `Back to ${agentWord}` : 'Partner terminal'}
              aria-haspopup={partnerMenuOffered ? 'menu' : undefined}
              aria-expanded={partnerMenuOffered ? !!partnerMenuAt : undefined}
              data-on={partnerOn ? '' : undefined}
              data-testid="partner-toggle"
              data-ux-id="cb-tool-partner"
            >
              {partnerOn ? (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
              ) : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="7 8 3 12 7 16" /><polyline points="17 8 21 12 17 16" /><line x1="14" y1="4" x2="10" y2="20" /></svg>
              )}
              <ReservedLabel current={partnerOn ? agentWord : 'Partner'} />
            </button>
          ))}
          {/* The encrypted notes, moved here from the session header (D10): one lock, a quiet count. */}
          {!caps.isAsk && !hiddenHere.has('notes') && coreWrap('notes', <NotesTool ref={notesRef} configId={configId} configName={configName} />)}
        </div>

        {/* #465: no command bands on the Ask session — the user's Global and
            per-config buttons are workspace tooling, not help-session tooling. */}
        {!caps.isAsk && plans.map(renderBand)}
        <div className="flex-1 min-w-[4px]" />
      </div>

      {/* ---- dialogs, menus, popovers ---- */}
      {showDialog && (
        <CommandDialog
          onConfirm={handleAdd}
          onCancel={() => setShowDialog(null)}
          configId={configId}
          configName={configName}
          configs={configRefs}
          capabilities={caps}
          machineConn={session ? cardConnOf(session) : undefined}
          presetScope={showDialog.scope}
          presetSectionId={showDialog.sectionId}
        />
      )}
      {editingCommand && (
        <CommandDialog
          onConfirm={handleEdit}
          onCancel={() => setEditingCommand(null)}
          initial={editingCommand}
          configId={configId}
          configName={configName}
          configs={configRefs}
          capabilities={caps}
          machineConn={session ? cardConnOf(session) : undefined}
        />
      )}

      {menu?.kind === 'command' && menuCmd && (
        <ItemMenu
          label={menuCmd.label}
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="command-menu"
          items={commandMenu({
            cmd: menuCmd, caps,
            // The band's OWN sections, as the chip's tooltip reads them (D4: the
            // header is the tooltip) -- an orphan sectionId names nothing in either.
            sections: plans.find((p) => p.band === bandOfCmd(menuCmd))?.sections ?? [],
            sectionName: plans.find((p) => p.band === bandOfCmd(menuCmd))?.sections.find((s) => s.id === menuCmd.sectionId)?.name,
            hasConfig: !!configId,
            cannotRun: inapplicability(menuCmd, caps),
            // #450: a one-off to all sessions, through the broadcast chooser;
            // the button's own option is not changed. No prompt path, no item.
            canSend: typeof window.electronAPI?.pty?.submitPrompt === 'function',
          }, {
            onRun: () => { if (!inapplicability(menuCmd, caps)) runCommand(menuCmd) },
            onRunWithArgs: () => { runCommand(menuCmd, menu.el?.getBoundingClientRect() ?? new DOMRect(menu.x, menu.y, 1, 1)) },
            onSendToAll: () => { if (canBroadcastOnce(menuCmd)) askBroadcast(menuCmd, true) },
            onEdit: () => setEditingCommand(menuCmd),
            onDuplicate: () => {
              const { id: _id, order: _o, pinned: _p, needsReview: _r, hasSecretArg: _s, secrets: _n, lastCustomArgs: _l, ...rest } = menuCmd
              addCommand({ ...rest, id: generateId(), label: `${menuCmd.label} copy` })
            },
            onIcon: (key) => updateCommand(menuCmd.id, { icon: key }),
            onColor: (hex) => updateCommand(menuCmd.id, { color: hex }),
            onTogglePin: () => store.togglePinned(menuCmd.id),
            onShowIn: (band) => { if (band !== bandOfCmd(menuCmd)) setConfirm({ kind: 'scope', commandId: menuCmd.id, band, beforeId: null }) },
            onMoveToSection: (sectionId) => store.setCommandSection(menuCmd.id, sectionId),
            onMove: (dir) => {
              const plan = plans.find((p) => p.band === bandOfCmd(menuCmd))
              if (!plan) return
              const ordered = bandMembers(commands, plan.band, configId).filter((c) => !c.pinned || menuCmd.pinned)
              const idx = ordered.findIndex((c) => c.id === menuCmd.id)
              // Already there: nothing to write (the keyboard path returns early too).
              if ((dir === 'left' || dir === 'start') && idx <= 0) return
              if ((dir === 'right' || dir === 'end') && idx === ordered.length - 1) return
              let beforeId: string | null = null
              if (dir === 'left') beforeId = ordered[idx - 1]?.id ?? ordered[0]?.id ?? null
              else if (dir === 'right') beforeId = ordered[idx + 2]?.id ?? null
              else if (dir === 'start') beforeId = ordered[0]?.id ?? null
              else beforeId = null
              if (beforeId === menuCmd.id) return
              store.moveCommand(menuCmd.id, beforeId, plan.band, configId)
            },
            onDelete: () => setConfirm({ kind: 'delete', commandId: menuCmd.id }),
          })}
        />
      )}
      {partnerMenuAt && partnerMenuOffered && (
        <ItemMenu
          label="Partner"
          at={partnerMenuAt}
          onClose={() => setPartnerMenuAt(null)}
          testId="partner-menu"
          attrs={{ 'ux-id': 'cb-partner-menu' }}
          items={partnerMenu(
            {
              machine: partnerMachine,
              machineMark: <PlaceMark conn={session ? cardConnOf(session) : 'ssh'} />,
              hereMark: <PlaceMark conn="local" />,
              open: { session: !!openPartners?.includes('session'), here: !!openPartners?.includes('here') },
            },
            (place) => onShowPartner?.(place),
          )}
        />
      )}
      {menu?.kind === 'core' && (
        <ItemMenu
          label={`${TOOL_LABEL[menu.tool]} menu`}
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="core-tool-menu"
          items={coreToolMenu(
            {
              tool: menu.tool,
              title: TOOL_LABEL[menu.tool],
              // A far tab's two places, as its Partner menu names them
              // (Command buttons v1); else the one way in or back.
              partner: !onTogglePartner ? null : partnerMenuOffered ? { machine: partnerMachine } : { on: partnerOn, agent: agentWord },
              canvasQueue,
              artifactsTarget,
              hideAsks: hideAsks(menu.tool),
            },
            {
              onPartnerPlace: (place) => onShowPartner?.(place),
              onTogglePartner: () => onTogglePartner?.(),
              onSnapSettings: () => openSettingsTab('commands'),
              onAddNote: () => notesRef.current?.addNote(),
              onOpenNotes: () => notesRef.current?.openList(),
              onShowQueue: () => window.dispatchEvent(new CustomEvent('ccc:canvasShowQueue', { detail: { sessionId } })),
              onOpenArtifacts: () => openArtifacts(),
              onArtifactsTarget: (target) => setArtifactsTarget(target),
              onHide: (where) => requestHide(menu.tool, where),
            },
          )}
        />
      )}
      {menu?.kind === 'section' && menuSection && (
        <ItemMenu
          label={`${menuSection.name} section menu`}
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="section-menu"
          items={sectionMenu(
            {
              section: menuSection,
              count: commands.filter((c) => c.sectionId === menuSection.id).length,
              collapsed: collapsedSectionIds.includes(menuSection.id),
              hasConfig: !!configId,
            },
            {
              onRename: () => setSectionInput({ x: menu.x, y: menu.y, editSection: menuSection, band: menuSection.scope === 'global' ? 'global' : 'config' }),
              onColor: (hex) => updateSection(menuSection.id, { color: hex }),
              onCollapse: () => toggleSectionCollapse?.(menuSection.id),
              onMoveBand: (band) => setConfirm({ kind: 'section-band', sectionId: menuSection.id, band }),
              onAddCommand: () => setShowDialog({ scope: menuSection.scope === 'global' ? 'global' : 'config', sectionId: menuSection.id }),
              onDelete: () => removeSection(menuSection.id),
            },
          )}
        />
      )}
      {menu?.kind === 'bar' && (
        <ItemMenu
          label="Command bar menu"
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="bar-menu"
          items={barMenu(
            { hiddenTools: Array.from(hiddenHere).map((t) => ({ tool: t, label: TOOL_LABEL[t] })), compact },
            {
              onAddCommand: caps.isAsk ? undefined : () => setShowDialog({ scope: configId ? 'config' : 'global' }),
              onAddSection: caps.isAsk ? undefined : () => setSectionInput({ x: menu.x, y: menu.y, band: configId ? 'config' : 'global' }),
              onCompact: caps.isAsk ? undefined : (on) => setCompact?.(on),
              onShowTool: (tool) => showCoreTool?.(tool, hidden.everywhere?.includes(tool) ? 'everywhere' : 'session', webviewKey),
              onManage: () => openSettingsTab('commands'),
              onHideBar: () => setBarCollapsed?.(true),
            },
          )}
        />
      )}
      {menu?.kind === 'band' && (
        <ItemMenu
          label={`${menu.band === 'global' ? SHOWS_IN_WORDS.global : SHOWS_IN_WORDS.config} band menu`}
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="band-menu"
          items={bandMenu(
            { band: menu.band, configName },
            {
              onAddCommand: () => setShowDialog({ scope: menu.band }),
              onAddSection: () => setSectionInput({ x: menu.x, y: menu.y, band: menu.band }),
              onManage: () => openSettingsTab('commands'),
            },
          )}
        />
      )}
      {menu?.kind === 'add' && (
        <ItemMenu
          label="Add menu"
          at={menu.at}
          onClose={() => setMenu(null)}
          testId="add-menu"
          items={addMenu(
            { reviewCount, notesEnabled: !hiddenHere.has('notes') },
            {
              onAddNote: () => notesRef.current?.addNote(),
              onAddCommand: () => setShowDialog({ scope: configId ? 'config' : 'global' }),
              onAddSection: () => setSectionInput({ x: menu.x, y: menu.y, band: configId ? 'config' : 'global' }),
              onReview: () => { const first = visibleCommands.find((c) => c.needsReview?.length); if (first) setEditingCommand(first) },
              onManage: () => openSettingsTab('commands'),
            },
          )}
        />
      )}

      {sectionInput && (
        <SectionNameInput
          x={sectionInput.x}
          y={sectionInput.y}
          initialName={sectionInput.editSection?.name}
          initialColor={sectionInput.editSection?.color}
          onConfirm={(name, color) => {
            if (sectionInput.editSection) {
              updateSection(sectionInput.editSection.id, { name, color })
            } else {
              // A section belongs to the band it was created in (D9): Global
              // sections are possible for the first time.
              useCommandStore.getState().addSection({
                id: generateId(),
                name,
                color,
                scope: sectionInput.band === 'global' ? 'global' : 'config',
                configId: sectionInput.band === 'global' ? undefined : configId,
              })
              trackUsage('commands.command-sections')
            }
            setSectionInput(null)
          }}
          onCancel={() => setSectionInput(null)}
        />
      )}

      {announceAt && !caps.isAsk && (
        <AnnounceBox
          rect={announceAt}
          draft={announceDraft}
          typeOnly={typeOnly}
          side={announceSide}
          onSide={(side) => setAnnounceSide?.(side)}
          onDraft={(text) => setAnnounceDraft?.(text)}
          onSend={sendAnnounce}
          onChoose={askAnnounce}
          onClose={() => setAnnounceAt(null)}
        />
      )}
      {argsPopover && (
        <ArgsPopover
          cmd={argsPopover.cmd}
          rect={argsPopover.rect}
          onRun={(args) => {
            const cmd = argsPopover.cmd
            updateCommand(cmd.id, { lastCustomArgs: args })
            sendCommand(cmd, buildFullCommand(cmd, args))
            setArgsPopover(null)
          }}
          onSetDefault={(args) => { updateCommand(argsPopover.cmd.id, { defaultArgs: args }); setArgsPopover(null) }}
          onClose={() => setArgsPopover(null)}
        />
      )}

      {/* #379: the program this button starts prints over the terminal. */}
      {guiPrompt && (
        <GuiExeDialog
          label={guiPrompt.cmd.label}
          command={guiPrompt.fullCommand}
          exePath={guiPrompt.exePath}
          onChoose={(choice, remember) => {
            const { cmd, fullCommand } = guiPrompt
            setGuiPrompt(null)
            if (remember) updateCommand(cmd.id, { guiExePolicy: choice })
            if (choice === 'capture') runCaptured(cmd, fullCommand)
            else typeIntoPty(cmd, fullCommand, true)
          }}
          onCancel={() => setGuiPrompt(null)}
        />
      )}

      {capturedRun && (
        <CapturedRunModal
          runId={capturedRun.runId}
          label={capturedRun.label}
          command={capturedRun.command}
          exePath={capturedRun.exePath}
          startError={capturedRun.startError}
          onClose={() => setCapturedRun(null)}
        />
      )}

      {overflowOpen && overflowPlan && (
        <BandOverflow
          plan={overflowPlan}
          folded={overflowPlan.chips.filter((c) => (folded[overflowPlan.band] ?? new Set()).has(c.id))}
          caps={caps}
          anchor={overflowOpen.anchor}
          onRun={(cmd, e) => runCommand(cmd, e.ctrlKey ? overflowOpen.anchor : undefined, e.shiftKey)}
          onContextMenu={(cmd, e) => { setOverflowOpen(null); setMenu({ kind: 'command', id: cmd.id, x: e.clientX, y: e.clientY, at: { x: e.clientX, y: e.clientY, from: rowRef.current ?? document.body } }) }}
          onManage={() => openSettingsTab('commands')}
          onClose={() => setOverflowOpen(null)}
        />
      )}

      {confirm?.kind === 'scope' && confirmCmd && (
        <ConfirmCard
          testId="confirm-scope"
          title={confirm.band === 'global' ? `Show "${confirmCmd.label}" in every config?` : `Keep "${confirmCmd.label}" only in this config?`}
          body={confirm.band === 'global'
            ? <>It shows in <b>{SHOWS_IN_WORDS.global}</b>: it appears in every config, and editing or deleting it reaches all of them.{secretsRideWords(confirmCmd)}</>
            : <>It shows in <b>{SHOWS_IN_WORDS.config}</b>: it leaves your other {configCount && configCount > 1 ? `${configCount - 1} config${configCount - 1 === 1 ? '' : 's'}` : 'configs'} and shows only here{configName ? ` (${configName})` : ''}.{confirmCmd.broadcast ? ' It also stops sending to every open session.' : null}</>}
          actions={[{ label: confirm.band === 'global' ? `Show in ${SHOWS_IN_WORDS.global}` : 'Keep it here only', primary: true, testId: 'confirm-scope-ok', onClick: () => {
            store.moveCommand(confirm.commandId, confirm.beforeId, confirm.band, configId)
            // A drop onto a section of the other band files it there only now (D7).
            if (confirm.sectionId) store.setCommandSection(confirm.commandId, confirm.sectionId)
            setConfirm(null)
          } }]}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'broadcast' && confirmCmd && (
        <BroadcastChooser
          key={confirm.press}
          label={confirmCmd.label}
          listed={confirm.listed}
          pressedId={sessionId}
          side={confirm.side}
          onAnswer={answerBroadcast}
        />
      )}
      {confirm?.kind === 'announce' && (
        <BroadcastChooser
          key={`announce-${confirm.press}`}
          label="announcement"
          title="Send announcement to"
          listed={confirm.listed}
          pressedId={sessionId}
          side={confirm.side}
          startChoosing
          onAnswer={answerAnnounce}
        />
      )}
      {confirm?.kind === 'delete' && confirmCmd && (
        <ConfirmCard
          testId="confirm-delete"
          title={`Delete "${confirmCmd.label}"?`}
          body={confirmCmd.scope === 'global' ? <>It shows in <b>{SHOWS_IN_WORDS.global}</b>: it disappears from every config.{secretsGoWords(confirmCmd)}</> : <>It disappears from {confirmListed ? `its ${confirmListed} configs` : 'this config'}.{secretsGoWords(confirmCmd)}</>}
          actions={[{ label: 'Delete', danger: true, testId: 'confirm-delete-ok', onClick: () => { deleteCommand(confirm.commandId); setConfirm(null) } }]}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'hide' && (
        <ConfirmCard
          testId="confirm-hide"
          title={`Hide the ${TOOL_LABEL[confirm.tool]} tool?`}
          body={<>
            {confirm.tool === 'partner' && <p>Buttons that run in the partner shell still open it when you click them.</p>}
            {(confirm.tool === 'canvas' || confirm.tool === 'browser') && <p>Its pane closes first — the button is the way back to the terminal.</p>}
            <p className="mt-1"><b>In this session:</b> comes back when you close this tab.<br /><b>Everywhere:</b> comes back only from Settings → Custom Commands (or "Show hidden tools" in the bar's right-click).</p>
          </>}
          actions={[
            { label: 'Hide in this session', testId: 'confirm-hide-session', onClick: () => doHide(confirm.tool, 'session') },
            { label: 'Hide everywhere', primary: true, testId: 'confirm-hide-everywhere', onClick: () => doHide(confirm.tool, 'everywhere') },
          ]}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'section-band' && (() => {
        const sec = sections.find((s) => s.id === confirm.sectionId)
        if (!sec) return null
        const members = commands.filter((c) => c.sectionId === sec.id)
        return (
          <ConfirmCard
            testId="confirm-section-band"
            title={`Move "${sec.name}" and its ${members.length} button${members.length === 1 ? '' : 's'} to ${confirm.band === 'global' ? SHOWS_IN_WORDS.global : SHOWS_IN_WORDS.config}?`}
            body={confirm.band === 'global' ? <>They will show in every config.{sectionSecretsRideWords(members)}</> : <>They will show only in this config{configName ? ` (${configName})` : ''}.{members.some((m) => m.broadcast) ? ' Any that send to every open session stop doing so.' : null}</>}
            actions={[{ label: 'Move', primary: true, testId: 'confirm-section-band-ok', onClick: () => {
              updateSection(sec.id, { scope: confirm.band === 'global' ? 'global' : 'config', configId: confirm.band === 'global' ? undefined : configId })
              for (const m of members) store.moveCommand(m.id, null, confirm.band, configId)
              setConfirm(null)
            } }]}
            onCancel={() => setConfirm(null)}
          />
        )
      })()}
    </div>
  )
}

/** A CommandChip that also carries the band for the folding hook's measurement. */
function CommandChipWithBand(props: React.ComponentProps<typeof CommandChip> & { band: CommandBand }) {
  const { band, ...rest } = props
  return (
    <CommandChip
      {...rest}
      buttonRef={(el) => { if (el) el.setAttribute('data-fold-band', band) }}
    />
  )
}

// Re-export for places that want to draw a command the way the bar does.
export { CommandIcon, DEFAULT_COMMAND_COLOR }
