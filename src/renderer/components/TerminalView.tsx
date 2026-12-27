import React, { useEffect, useRef, useState } from 'react'
import '@xterm/xterm/css/xterm.css'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { createLinkHoverControl, openTerminalLink, type LinkHoverControl } from './terminal/terminalLinks'
import { installTerminalLinks, terminalLooks } from './terminal/terminalLooks'
import { createEarlierReader, type EarlierReader, type ReaderTerminal } from './terminal/terminalReader'
import { openReaderPane, topRowOf, type ReaderPane } from './terminal/readerPane'
import { EARLIER_NOT_HELD } from '../../shared/earlier-output'
import { watchPersonScroll } from './terminal/personScroll'
import { WAIT_APPEAR_MS } from './ui/Waiting'
import { toggleAltPane } from '../stores/altPane'
import { sessionCapabilities, transcriptsNotRead } from '../lib/session-capabilities'
import { tabMachine, type WhereTab } from '../utils/tabWhere'
import { stripSpoofableText } from '../../shared/safe-text'
import { openHostTabLink, sayLinkNotOpened } from '../utils/hostSignIn'
import { installWebglWithRecovery, createAtlasResync, type WebglHandle } from './terminal/terminalWebgl'
import { onFontsReady, terminalFontReady, terminalFontSpecs, waitForTerminalFont, type CancelFontWait } from './terminal/terminalFont'
import { FONT_APPLY_SETTLE_MS, setTerminalFontOptions, terminalFontKey, terminalLiveFontOptions } from './terminal/liveTerminalFont'
import { atlasCoordinator } from './terminal/atlasCoordinator'
import { createHiddenOutputQueue, type HiddenOutputQueue } from './terminal/hiddenOutputQueue'
import { consoleRepaintApplies, createConsoleRepaintAligner, type ConsoleRepaintAligner } from './terminal/consoleRepaint'
import { keepLineSelection } from './terminal/lineSelectionKeep'
import { keepLinesAtWidth } from './terminal/lineStorage'
import {
  createStaleGlyphRepainter,
  shouldRepaintOnOutput,
  shouldSoftRepaintOnOutput,
  outputRepaintIntervalMs,
  ACTIVATION_MAX_STALE_MS,
  WHEEL_ACTIVE_MS,
  type StaleGlyphRepainter,
} from './terminal/staleGlyphRepaint'
import { useSessionStore } from '../stores/sessionStore'
import { useSessionBesidesFigures } from '../lib/sessionsOn'
import { useRestartSession, restartPartnerNow, restartSessionNow } from '../hooks/useRestartSession'
import { useSandboxNotice } from '../hooks/useSandboxNotice'
import { persistLastUsedAccount, persistSessionProviderAccount } from '../session-persistence'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useAccountGateStore, GATE_CANCELLED } from '../stores/accountGateStore'
import { GATE_NOT_NOW, NOT_NOW_LINE } from '../utils/accountGateAnswers'
import { forgetSessionBrowserProfile } from '../stores/sshCloseStore'
import { hasSpawned, markSpawned, markTakenOver, clearSpawned, killSessionPty, isCurrentSpawn, currentSpawnToken } from '../ptyTracker'
import { spentCommand } from '../utils/commandTerminal'
import { markKeptByHelper, noteHelperHold } from '../utils/keptByHelper'
import { noteStartCarried, useHostAccountsStore } from '../stores/hostAccountsStore'
import { remoteSpawnAccount } from '../utils/hostProviderAccounts'
import { listenForSpawnEnd, reportSpawnEnd } from '../utils/spawnEndNotice'
import { forgetLostExit, listenForLostTerminals, takeLostExit } from '../utils/heldTerminalLost'
import { listenForHelperUpdates } from '../utils/helperUpdate'
import { sayRouteNote } from '../lib/routeStateToast'
import { focusUnlessSplash } from '../lib/splash-hold'
import { sayConversationNotFound } from '../lib/conversationNotFoundToast'
import { readResumeNotFoundNote } from '../../shared/resume-not-found'
import { OPENING_TEXT_NOT_SENT_NOTE } from '../../shared/opening-text-note'
import { CLI_CHECK_WAITING_NOTE } from '../../shared/cli-check-note'
import { endWaitingForCli, sayWaitingForCli } from '../utils/waitingForCli'
import { NOT_HELD_LEAD } from '../../shared/not-held-note'
import { listenForHeldLinks } from '../utils/heldLink'
import { keptLinkEndsExit, listenForKeptLinks } from '../utils/keptLink'
import { listenForReach } from '../stores/reachStore'
import { listenForReachToasts } from '../utils/reachToast'
import { heldBackStyle, isStartAwaited, linkAtStart, noteOutputBeforeLanding, noteStartAnswered, noteStartIssued, useTabLinkStore } from '../stores/tabLinkStore'
import { carryNote, terminalNoteLine } from '../utils/launchNote'
import { signInBannerText, signInTabStartsClaude } from '../utils/signInBanner'
import { sessionProviderAccount } from '../utils/accountChip'
import { switchOrigin, forgetSwitchOrigin } from '../utils/switchOrigin'
import SshFlowOverlay from './SshFlowOverlay'
import { shouldUseResumePicker } from '../utils/resumePicker'
import { takeFreshConversation } from '../utils/freshConversation'
import { attachOnlyOption, takeAttachOnly } from '../utils/attachOnly'
import { shouldGateAccountChoice, resumedSessionOwnAccount } from '../utils/sessionLaunch'
import { machineStart, type MachineStart } from '../utils/machineStart'
import { resolveLaunchAccount, launchStep, accountsSnapshotWhenLoaded, describeLaunchFailure, providerOffForLaunch, machineAccountLaunchRefusal, machineTabMayAttach, launchStepRunsHere, type LaunchAccountFields, type LaunchAccountPlan, type LaunchFailureContext, type LaunchStep } from '../utils/launchAccount'
import { createSpawnExitHold, processExitLine, startMarkOf, isEarlierStartExit, type SpawnExitHold, type SpawnOutcome } from '../utils/spawnExitHold'
import { useProviderAccountsStore, providerView, accountDisplayName } from '../stores/providerAccountsStore'
import { useLaunchAckStore, consumeLaunchAcknowledgement } from '../stores/launchAckStore'
import { stripCursorSequences } from '../utils/terminalFormatting'
import { markTextPaste } from '../utils/logMarks'
import { isControlReportOnly, resolveContextMenuIntent, contextMenuClickRow, mouseDownKeepsSelection, blindPasteNeedsMenu, sanitizeClipboardForPaste, sanitizePasteIntoTerminal, isMouseTracking, isOrdinaryEditable, programPress, pressIsTheApps, hasHighlight, watchProgramCopy, PROGRAM_COPY_WAIT_MS, selectKey, pressGoesToProgram, type ProgramPress, type PressScreen } from '../utils/terminalInput'
import { tryGetRendererProvider } from '../providers/core'
import { readProgramCopy, programCopyAllowed, isProgramCopyKey } from '../../shared/program-clipboard'
import TerminalContextMenu from './TerminalContextMenu'
import { decideFollow } from '../utils/terminalScroll'
import { getTerminalTheme } from './terminal/terminalTheme'
import { installTerminalKeybindings } from './terminal/terminalKeybindings'
import { registerRepainter, requestResync } from './terminal/repaintRegistry'
import { registerScreenReader, readXtermScreen, keepTerminalTitle } from './terminal/screenRegistry'
import { readContextPercent, stripTerminalControls, terminalTextIsStatusSource } from './terminal/contextPercent'
import { planModeNote } from '../lib/codexComposer'
import { createGeometryResync, type GeometryResync } from './terminal/geometryResync'
import { createTmuxWheelScroll, registerTmuxWheelScroll, type TmuxWheelScroll } from './terminal/tmuxWheelScroll'
import { createWheelReports } from './terminal/wheelReports'
import { useSettingsStore, DEFAULT_TERMINAL_SETTINGS, gpuRenderingEnabled } from '../stores/settingsStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { tabRunStamp, sessionRunStamp } from './TabToast'
import { sayConversationResumed } from '../utils/conversationResumed'
import { LAUNCH_NOTE_MS, TOAST_WORDS, TOAST_MS, COPY_NOT_TAKEN_WHY } from '../lib/tab-toast-words'
import { sayStartedWithoutAppTools, startedWithoutAppTools } from '../utils/startedWithoutAppTools'
import { ScrollToBottomButton } from './terminal'
import { useStatuslineSubscription } from '../hooks/useStatuslineSubscription'
import { useEffortSubscription } from '../hooks/useEffortSubscription'
import { useWatchdogSubscription } from '../hooks/useWatchdogSubscription'
import { useAccountIdentitySubscription } from '../hooks/useAccountIdentitySubscription'
import { useActiveTabEffect } from '../hooks/useActiveTabEffect'
import { useCursorLayerVisibility } from '../hooks/useCursorLayerVisibility'
import { noteActivityGrace, noteUserInput } from '../stores/activeStore'
import type { ProviderId, CodexOptions, TerminalOptions } from '../../shared/types'
import { spawnRefusalOf, refusedTabText, DEFAULT_PROVIDER_ID } from '../../shared/providers'
import { copySelection, copySelectionOneLine, copySelectionAsShown, CLAUDE_CODE_WRAP, SECOND_CLI_WRAP, type TuiWrap } from '../lib/smartCopy'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId } from '../../shared/multi-spawn-rule'
import { SSH_THROUGH_HELPER, routeNoteFrom, routeNoteOfStartedTab } from '../../shared/remote-machines'
import { reportImagePaste, terminalTakesImagePaste } from '../utils/imagePaste'
import { useThroughHelper } from '../hooks/useThroughHelper'
import { matchesImagePasteShortcut, DEFAULT_SHORTCUTS } from '../utils/shortcuts'
import { TERMINAL_SCROLLBACK_LINES } from '../../shared/terminal-scrollback'
import { readReplayAtHolderSize, type ReplayAtHolderSize } from '../../shared/replay-at-holder-size'
import { reconcileRefusedMultiSpawn } from '../utils/refusedMultiSpawn'
import { isConfigLaunchBlocked, useLaunchGateSettings, restartLaunchRefusal } from '../hooks/useLaunchConfig'
import { useConfigStore } from '../stores/configStore'
import { generateId } from '../utils/id'
import { useTerminalSizeWaitStore, useStartNowStore } from './terminal/coveredPane'
import { terminalSize } from './terminal/terminalSize'
import { isFrontCovered } from '../stores/restoreCoverStore'
import { TabMachineView } from '../setup/TabMachineView'

// Re-export for consumers
export { killSessionPty } from '../ptyTracker'

/** P1.1: how many frames a pane's first fit waits for its
 *  WebGL renderer (fitAndSpawn). The effect that attaches it runs within a
 *  frame or two; the cap bounds a pane whose effect never runs, which then
 *  fits as before. */
const FIT_WAIT_FOR_RENDERER_FRAMES = 30
/** How long the earlier lines wait for a frame to be drawn before looking again (a window not drawn gets none). */
const EARLIER_FRAME_WAIT_MS = 250

/** Plan 2.1.3-beta.32 D53: how each provider's CLI breaks a
 *  long line itself (fact F15; lib/smartCopy.ts), the one table every copy
 *  path reads. A tab that runs no CLI (Terminal only), or a provider with no
 *  row, copies as xterm does. */
const COPY_WRAP: Readonly<Partial<Record<ProviderId, TuiWrap>>> = { claude: CLAUDE_CODE_WRAP, codex: SECOND_CLI_WRAP }
const copyWrapOf = (shellOnly: boolean | undefined, provider: ProviderId | undefined): TuiWrap | undefined =>
  shellOnly ? undefined : COPY_WRAP[provider ?? DEFAULT_PROVIDER_ID]

// Main-process clipboard read first (focus-independent, retried for Windows
// delayed-render), renderer API as a fallback if IPC is unavailable. Shared by
// the keybinding paste, the classic right-click paste, and the context menu — so
// sanitizeClipboardForPaste here is the single chokepoint that strips paste-mode
// breakout sequences and readline-submitting controls out of EVERY paste route
// before the text can reach term.paste() and the PTY.
async function readClipboardText(): Promise<string> {
  let raw = ''
  try {
    raw = (await window.electronAPI.clipboard.readText()) || ''
  } catch { /* fall through */ }
  if (!raw) {
    try {
      raw = await navigator.clipboard.readText()
    } catch {
      raw = ''
    }
  }
  return sanitizeClipboardForPaste(raw)
}

interface Props {
  sessionId: string
  configId?: string
  cwd?: string
  shellOnly?: boolean
  elevated?: boolean
  ssh?: {
    host: string
    port: number
    username: string
    remotePath: string
    postCommand?: string
    runtime?: import('../../shared/types').SshRuntime
  }
  isActive?: boolean
  legacyVersion?: {
    enabled: boolean
    version: string
  }
  /** Legacy (#443): configs may still carry agent-template ids from the retired
   *  Agent Library. Accepted and ignored — nothing resolves them any more. */
  agentIds?: string[]
  effortLevel?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode'
  /** Per-session permission mode -> claude `--permission-mode`. '' / 'default' = no flag. */
  permissionMode?: string
  /** Advanced: extra CLI args appended verbatim to the claude launch command. */
  extraArgs?: string
  disableAutoMemory?: boolean
  /** P6: when true, the spawned Claude PTY is registered into the
   *  codex_review opt-in set in conductor-mcp-server. Mirrors
   *  disableAutoMemory's lifecycle (claudeOptions sparse boolean). */
  enableCodexReview?: boolean
  /** T16: per-session CCC indexing opt-out. DEFAULT-TRUE (undefined = on).
   *  Forwarded to the main process shouldRegisterRun predicate. */
  loggingEnabled?: boolean
  /** Per-session model override (sonnet | opus | haiku | ''). Empty
   * string means "use whatever the CLI picks". Forwarded to claude as
   * `--model <name>` when set. */
  model?: string
  /** Provider discriminator. Defaults to 'claude' if unspecified. */
  provider?: ProviderId
  /** Codex sub-options (only meaningful when provider === 'codex'). */
  codexOptions?: CodexOptions
  /** Terminal-only launcher options (only meaningful when shellOnly). The secret
   *  VALUE is never carried here — main resolves it from the keychain at spawn. */
  terminalOptions?: TerminalOptions
}

/**
 * 2.1.3-beta.32, lane L19: a terminal (`ptyId`, a tab's or
 * its partner's) lost again within a minute, so nothing started it again
 * (utils/heldTerminalLost.ts): its tab's toast says Disconnected (tone error,
 * the unplugged mark), with Reconnect, until it is answered or a Restart of
 * the tab resolves it (its run, TabToast tabRunStamp). The toast of the tab's
 * own terminal is raised on the session's run alone (sessionRunStamp), as the
 * Disconnected of utils/keptLink.ts and utils/heldLink.ts is: a restart of its
 * partner terminal does not resolve it while its own terminal is still lost.
 * A partner terminal's own toast keeps the whole run, because Reconnect
 * restarts that partner, which must resolve it. Reconnect is the tab's
 * own Restart of that terminal, the start its first loss had: a partner's
 * alone, a session's leaving a partner that runs running. No More menu, as
 * the approved mockup draws it (review MINOR, fix round 1): the words of the
 * loss are the line the terminal writes. Lane L15, second review round:
 * the toast is a state and one word of action, and the
 * sentence of the loss (`sentence`, utils/heldTerminalLost.ts
 * LOST_AGAIN_NOTES) is its hover.
 */
function raiseDisconnected(ptyId: string, sentence: string): void {
  const partnerOf = parentOfPartnerPtyId(ptyId)
  const tabId = partnerOf ?? ptyId
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  const reconnect = () => {
    const live = useSessionStore.getState().getSession(tabId)
    if (!live) return
    if (partnerOf !== null) restartPartnerNow(live, undefined, { place: partnerPlaceOfPtyId(ptyId) ?? 'session' })
    else restartSessionNow(live, undefined, { keepPartner: true })
  }
  usePasteHintStore.getState().notify(tabId, {
    text: TOAST_WORDS.disconnected,
    title: sentence,
    tone: 'error',
    icon: 'off',
    ms: null,
    origin: 'lost',
    run: partnerOf === null ? sessionRunStamp(tab) : tabRunStamp(tab),
    action: { label: TOAST_WORDS.reconnect, run: reconnect },
  })
}

/** The giver of a terminal's start notes: that terminal (a partner's are its
 *  own, in its parent tab's toast). */
const startNoteOrigin = (ptyId: string): string => `start:${ptyId}`

/**
 * Lane L19 recheck MINOR 2 (a tab's notice is the toast out of
 * its status line, never a bar above the terminal that moves it): a start's
 * note (`sentence`, main's or the app's own words) for the terminal `ptyId`,
 * a tab's or its partner's, in its tab's toast. The toast reads it as a
 * state and a few words (lib/tab-toast-words.ts wordsOfNote), the sentence
 * on its title. Raised with the tab's run, so a Restart of the tab resolves
 * it; it waits behind another start note up (queue), and its time starts
 * once the tab is on show and the sessions column is on screen (untilSeen),
 * as the bar it replaces stayed until it was read. `behind`: it also waits
 * behind another giver's notice already up (the last run's hang, with its Copy
 * report), in place of taking its place (2.1.3-beta.44, the not-held line).
 */
function sayStartNote(ptyId: string, sentence: string, behind = false): void {
  const line = terminalNoteLine(sentence)
  if (!line) return
  const tabId = parentOfPartnerPtyId(ptyId) ?? ptyId
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  usePasteHintStore.getState().notify(tabId, {
    text: line,
    raw: true,
    tone: 'info',
    ms: LAUNCH_NOTE_MS,
    origin: startNoteOrigin(ptyId),
    run: tabRunStamp(tab),
    queue: true,
    untilSeen: true,
    ...(behind ? { behind: true } : {}),
  })
}

export default function TerminalView({ sessionId, configId, cwd, shellOnly, elevated, ssh, isActive = true, legacyVersion, effortLevel, permissionMode, extraArgs, disableAutoMemory, enableCodexReview, loggingEnabled, model, provider, codexOptions, terminalOptions }: Props) {
  const xtermContainerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const attentionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const attentionAckedRef = useRef(false)
  const [isScrolledUp, setIsScrolledUp] = useState(false)
  // #848: the earlier lines (terminal/terminalReader.ts), and whether they are on view and at their top.
  const earlierRef = useRef<EarlierReader | null>(null)
  const readerPaneRef = useRef<ReaderPane | null>(null)
  /** Said again after the earlier lines or the live terminal were laid out again. */
  const earlierSaidRef = useRef<(() => void) | null>(null)
  type EarlierRow = { top: number; left: number; width: number; height: number }
  const [earlierView, setEarlierView] = useState<{ shown: boolean; row: EarlierRow | null; top: (EarlierRow & { conversation: boolean }) | null }>({ shown: false, row: null, top: null })
  /** The terminal on view: the earlier lines while they are, else the tab's own. */
  const viewedTerm = (): Terminal | null => (earlierRef.current?.shown() as unknown as Terminal | null) ?? terminalRef.current
  // 2.1.3-beta.32 (lane L15): this terminal's link while it is not live (re-attaching, restarting, off).
  const link = useTabLinkStore((s) => s.links[sessionId])
  const reducedMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // 2.1.3-beta.33 (lane V1 review, MINOR 1): a Restart is pressed over a
  // running PTY, and pty:data has no spawn token, so a byte of the run it
  // ended that was already on its way would read as the new start's first
  // output and end Restarting at once. A Restarting tab therefore counts
  // output only once its start has come back; output before that is set
  // aside and, should nothing else follow, settles the link alone a short
  // while after (EARLY_OUTPUT_GRACE_MS) so the screen is never held back for
  // good. Which start is awaited is kept by tab (stores/tabLinkStore), not in
  // this view: a view that mounts onto a start another view issued (a
  // partner-terminal restart re-keys this one) reads the same answer.
  useEffect(() => {
    // Its first output after it starts again is the attach: the screen fades back.
    if (link !== 'attaching' && link !== 'restarting') return
    const onData = window.electronAPI?.pty?.onData
    if (typeof onData !== 'function') return
    let off: (() => void) | undefined = onData(sessionId, () => {
      if (link === 'restarting' && isStartAwaited(sessionId)) { noteOutputBeforeLanding(sessionId); return }
      off?.()
      off = undefined
      useTabLinkStore.getState().set(sessionId, null)
    })
    return () => { off?.() }
  }, [link, sessionId])
  const isScrolledUpRef = useRef(false)
  /** Main refused this view's launch because its provider is off: an SSH
   *  tab then shows the reason in its terminal, not a "Connecting..." card
   *  for a connection that was never made. A Restart remounts the view. */
  const [launchRefused, setLaunchRefused] = useState(false)
  /** The renderer's own launch rule says this tab's provider is off: an SSH
   *  tab for it never shows the "Connecting..." card at all (main refuses
   *  its launch, and the terminal says why), not even until main answers. */
  const launchGateSettings = useLaunchGateSettings()
  const providerOffHere = !shellOnly && isConfigLaunchBlocked({ provider: provider ?? 'claude', shellOnly }, launchGateSettings)
  /** The live repainter, so effects outside the init effect can ask for a
   *  repaint — see the tab-activation repaint below. */
  const repainterRef = useRef<StaleGlyphRepainter | null>(null)
  /** This terminal's atlas-resync callback, so the activation effect can ask the
   *  coordinator whether it is behind. Null until the terminal is built. */
  const atlasResyncRef = useRef<(() => void) | null>(null)
  // The LIVE WebGL handle for this terminal, or null when it is drawing on the
  // DOM renderer. A ref rather than a local in the mount effect because the
  // addon is now attached and detached as the pane comes and goes, which is a
  // different lifetime from the terminal's.
  const webglHandleRef = useRef<WebglHandle | null>(null)
  // Mirror of the isActive prop for `document`-level listeners installed by the
  // init effect (which keys on session identity, not activation) — reading the
  // captured prop there would go stale on tab switches. See the paste handler.
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive
  // ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.4): whether main says this SSH
  // tab runs through the session helper, read fresh by the image paste's
  // take rule (a tab not through the helper keeps Alt+V as xterm's).
  const throughHelper = useThroughHelper(sessionId, !!ssh && !shellOnly && parentOfPartnerPtyId(sessionId) === null)
  const throughHelperRef = useRef(throughHelper)
  throughHelperRef.current = throughHelper
  // The mounted terminal's output queue (hiddenOutputQueue),
  // for the flush when it is shown below. The init effect's own closures use
  // that run's queue directly.
  const hiddenOutputRef = useRef<HiddenOutputQueue | null>(null)
  // #21: the http/https link under the cursor, owned by a LinkHoverControl
  // (terminalLinks.ts) rather than xterm's own decorations: xterm clears and
  // re-asks the hovered link on every viewport re-render, which strobed the
  // hand cursor at render cadence in a busy Claude session (2026-09-02 fix).
  // The control debounces the leave, and the context menu reads current().
  const linkHoverRef = useRef<LinkHoverControl | null>(null)
  // #85: wheel -> tmux copy-mode scrollback for SSH sessions. Created once per
  // TerminalView (not per terminal) so the enable effect below has something to
  // talk to before the xterm instance exists, and armed only once main confirms
  // the session really was tmux-wrapped. Inert in every other session.
  const tmuxWheelRef = useRef<TmuxWheelScroll>(
    createTmuxWheelScroll((data) => {
      noteUserInput(sessionId)
      window.electronAPI.pty.write(sessionId, data)
    }),
  )
  // Explicit right-click menu (Copy/Paste). Opened by the contextmenu handler
  // whenever a blind copy-or-paste decision would be unsafe; null = closed.
  // `from`: the terminal it opened on (the menu follows it, ui/ItemMenu.tsx).
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; from: Element; hasSelection: boolean; linkUri?: string } | null>(null)
  // Close the menu the instant this tab is deactivated. Every TerminalView stays
  // mounted (App renders inactive ones display:none), and the menu arms a
  // document-level capture Escape listener — a menu left open in a hidden session
  // would swallow the ACTIVE session's Escape (a missed Claude interrupt) and
  // reappear as a ghost on tab-back. A keyboard tab-switch never fires the
  // backdrop's mousedown-close, so it must be closed here.
  useEffect(() => {
    if (!isActive) setCtxMenu(null)
  }, [isActive])

  // A terminal shown again hands what it queued while hidden
  // to xterm before the atlas catch-up, WebGL and focus below; xterm parses it
  // on its next task, as with every write. The same when its session becomes
  // the active one under another pane: that terminal is never batched (see
  // the queue in the init effect), so what it queued before goes in now.
  const isActiveSession = useSessionStore((s) => s.activeSessionId === sessionId)
  useEffect(() => {
    if (isActive || isActiveSession) hiddenOutputRef.current?.flush()
  }, [isActive, isActiveSession])

  // Rebuild the glyph atlas when this terminal becomes the active tab.
  //
  // This is the best repaint moment in the app and it comes from the observation
  // that a mouse wheel clears the corruption: switching to a session is exactly
  // when someone is about to READ that viewport, and the pane is appearing
  // anyway, so the rebuild is invisible here in a way it never is mid-stream.
  // Inactive sessions render display:none, so a session left streaming in the
  // background is the most likely one to have gone stale unseen.
  //
  // Deliberately NOT a synthetic wheel event: a real scroll moves the viewport
  // and would yank the view of anyone who had scrolled up to read something.
  // This fires the repaint the wheel would have caused, and nothing else.
  //
  // No `terminalReady` dependency: before the repainter exists there is nothing
  // to rebuild and the atlas is new anyway, so the mount pass is a deliberate
  // no-op. Every later activation is what this is for.
  useEffect(() => {
    if (!isActive) return
    // Catch up with any atlas rebuild this terminal missed, BEFORE deciding to
    // start another one. The frame-scheduled pass only reaches terminals that
    // were registered and alive in that frame; this is the backstop for the
    // ones it could not, and it is a no-op when already current (#311).
    //
    // Ordered first deliberately: strongIfStale may clear the shared atlas
    // itself, and resyncing against the atlas we are about to replace would be
    // one wasted repaint and a frame of the wrong pixels.
    if (atlasResyncRef.current) atlasCoordinator.resyncIfBehind(atlasResyncRef.current)
    repainterRef.current?.strongIfStale(ACTIVATION_MAX_STALE_MS)
  }, [isActive])
  const updateSession = useSessionStore((s) => s.updateSession)
  // Without the figures: a status tick does not draw this tab's view (the bar under it reads its own record).
  const session = useSessionBesidesFigures((list) => list.find((sess) => sess.id === sessionId))
  // item 5 (resume cascade): the overlay's "no host" Retry re-spawns the whole
  // session (a dead PTY can't be recovered by re-writing the claude command).
  // #86: the partner shell of an SSH session connects to the host too, and has
  // no session record of its own: its Retry restarts the partner (and only the
  // partner) of the session it belongs to, as the command bar's Restart does in
  // the partner view. Only an SSH partner has that overlay, so only it looks;
  // and it subscribes to whether its session is there, not to the session's
  // record, which is replaced on every statusline tick (the restart merges
  // the live record itself), so a partner pane never re-renders per tick.
  const partnerOf = ssh ? parentOfPartnerPtyId(sessionId) : null
  const hasPartnerParent = useSessionStore((s) => partnerOf !== null && s.sessions.some((sess) => sess.id === partnerOf))
  const partnerParent = hasPartnerParent ? useSessionStore.getState().sessions.find((sess) => sess.id === partnerOf) : undefined
  const { restart: sshRestart } = useRestartSession(session ?? partnerParent, !session && !!partnerParent)

  // Extracted hooks
  useStatuslineSubscription(sessionId)
  // 2.1.3-beta.35 (CXSB): a sandbox setup is a toast with an action, never a tab that looks stuck.
  useSandboxNotice(sessionId)
  useEffortSubscription(sessionId)
  useWatchdogSubscription(sessionId)
  useAccountIdentitySubscription(sessionId)
  useActiveTabEffect(sessionId, isActive, terminalRef, attentionTimerRef, attentionAckedRef)
  useCursorLayerVisibility(xtermContainerRef, isActive, shellOnly)

  // SSH-specific: when the SshFlowOverlay's Launch Claude button is the
  // last thing the user clicked, focus stays on it. The overlay unmounts
  // on `claude-running` → focus falls back to <body> → the trust-this-
  // folder prompt's Enter goes to nothing. Subscribe to the flow state
  // here and pull focus into xterm the moment Claude is up. Skipped
  // when a modal is open so the modal's focus trap wins.
  // SSH tmux enhancement (items 8/9/10): persistence status + remote account,
  // pushed by main. Merged into the session store so the sidebar icon + header
  // pills reflect them for the session's whole life (this TerminalView stays
  // mounted per session, hidden when inactive). Renderer-only fields, never
  // persisted -- re-established by main's push on each spawn.
  useEffect(() => {
    if (!ssh) return
    return window.electronAPI.ssh.onSessionInfo(sessionId, (msg) => {
      const patch: { sshTmuxPersistent?: boolean; sshRemoteAccount?: string } = {}
      if (typeof msg.tmuxPersistent === 'boolean') patch.sshTmuxPersistent = msg.tmuxPersistent
      if (typeof msg.remoteAccount === 'string' && msg.remoteAccount) patch.sshRemoteAccount = msg.remoteAccount
      if (Object.keys(patch).length > 0) updateSession(sessionId, patch)
    })
  }, [sessionId, ssh, updateSession])

  // #85: the wheel translation is armed ONLY for an SSH session main has
  // confirmed is tmux-wrapped. A bare (untmuxed) SSH session keeps claude's
  // inline renderer in the NORMAL screen, so xterm has real scrollback and its
  // own wheel handling is already correct there -- arming this would replace
  // working local scrolling with remote round-trips for no gain. Cleared again
  // if persistence is turned off mid-life, which also drops any stale
  // "we are in copy-mode" belief.
  useEffect(() => {
    // Disarmed again once the PTY is gone. The view stays mounted after an exit
    // (ptyExited only flips a flag) and sshTmuxPersistent is structural, so
    // without this the wheel would keep consuming events and writing keys at a
    // dead session id -- and reading back what a session printed before it died
    // is exactly when scrollback matters. Disarmed, xterm's own scrolling of
    // the buffer it still holds takes over.
    tmuxWheelRef.current.setEnabled(
      Boolean(ssh) && session?.sshTmuxPersistent === true && session?.ptyExited !== true,
    )
  }, [ssh, session?.sshTmuxPersistent, session?.ptyExited])

  // Published under this session's id so code that types into the session
  // WITHOUT going through xterm (a command button, a slash command from the
  // status strip, an image paste) can leave tmux copy-mode first -- otherwise
  // the line it typed is eaten by the scrollback viewer. See writeSessionInput.
  useEffect(() => registerTmuxWheelScroll(sessionId, tmuxWheelRef.current), [sessionId])

  useEffect(() => {
    if (!ssh) return
    // How the session helper holds the session its
    // start started (any other flow state, the usual path's, says neither).
    const noteHold = (msg: { state: string; nothing?: true; unreached?: true; clear?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }) => {
      // A clear says only that a tab that waited attached: how the helper holds its session is not in it (2.1.3-beta.42).
      if (msg.clear === true) return
      const through = msg.state === SSH_THROUGH_HELPER && msg.nothing !== true
      // The usual SSH way copies no conversation (2.1.3-beta.44); the helper with nothing started yet says nothing of it.
      noteHelperHold(sessionId, through ? { anchored: msg.anchored === true, notKept: msg.noReattach === true, conversations: msg.conversations, copyFull: msg.copyFull === true } : msg.state === SSH_THROUGH_HELPER ? {} : { conversations: false })
    }
    let pushed = false
    let cancelled = false
    const off = window.electronAPI.ssh.onFlowState(sessionId, (msg) => {
      pushed = true
      noteHold(msg)
      // 2.1.3-beta.42 (lane REACH41, PR 1): every start main refuses pushes this
      // flow state with `nothing: true` (index.ts: startsNothing, notStarted,
      // helperOnlyNotStarted and the others), a KEPT tab's among them, which
      // has no route note. It is a refusal for the tab's own header dot; a
      // partner terminal's is not its tab's. Read from the push only: the
      // catch-up answer (below) may be an earlier start's. #877: a start that
      // waits for its machine's helper update (`waits`) has started nothing and
      // been refused nothing; the update's end says how it ended
      // (utils/helperUpdate.ts).
      if (msg.nothing === true && msg.waits !== true && parentOfPartnerPtyId(sessionId) === null) useTabLinkStore.getState().noteNothing(sessionId, msg.unreached === true ? 'unreached' : 'refused')
      // 2.1.3-beta.42 (REACH41 PR 4): a kept tab's start launched on its conversation (main's one push of it, never its catch-up answer): the tab's own toast says so.
      if (msg.resumed === true && parentOfPartnerPtyId(sessionId) === null) sayConversationResumed(sessionId)
      // 2.1.3-beta.42 (PR 3): a tab that waited for its machine attached after all, or its refusal is a later one: the earlier reading goes.
      if (msg.clear === true && parentOfPartnerPtyId(sessionId) === null) useTabLinkStore.getState().clearNothing(sessionId)
      // 2.1.3-beta.19: a session the session helper keeps until it is ended: the tab is marked.
      if (msg.kept) { markKeptByHelper(sessionId, msg.kept.did); return }
      if (msg.state !== 'claude-running') return
      // #242 tier 5: latch "this session has reached claude-running at
      // least once" so a LATER respawn (Restart after a dropped
      // connection) can pass SSHOptions.reconnect -- read back in doSpawn
      // below. Set unconditionally on every claude-running emit (already
      // idempotent: setting true to true is a no-op re-render at worst),
      // not just the first, since no earlier code path clears it.
      updateSession(sessionId, { sshReachedClaudeRunning: true })
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      // requestAnimationFrame so React has time to unmount the overlay
      // and yield the focus stack before we grab it.
      requestAnimationFrame(() => {
        try { focusUnlessSplash(terminalRef.current) } catch { /* ignore */ }
      })
    })
    // main's catch-up answer carries the hold
    // too (remoteHelperFlowState), for a view that missed its start's push (a
    // renderer reload); a push that lands first wins, as in the overlay.
    const bridge = window.electronAPI.ssh
    if (typeof bridge.getState === 'function') {
      bridge.getState(sessionId)
        .then((cur) => { if (!cancelled && !pushed && cur?.state) noteHold(cur) })
        .catch(() => { /* not known: its next push says it */ })
    }
    return () => {
      cancelled = true
      off()
    }
  }, [sessionId, ssh, updateSession])

  // Restore terminal focus when the WINDOW regains focus (#145).
  //
  // Terminal focus was previously re-grabbed only on session activation, overlay
  // unmount, and mouseup inside the terminal — never on window focus. An external
  // tool that steals focus and then synthesizes *typed characters* (rather than a
  // paste command) needs the xterm helper textarea focused, or the keystrokes land
  // on <body> and vanish. The paste handler above is focus-independent by design;
  // this covers the typing case.
  //
  // Only the active session, and never over a modal's focus trap.
  useEffect(() => {
    if (!isActive) return
    const onWindowFocus = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      // Don't yank focus out of a real input the user is working in.
      if (isOrdinaryEditable(document.activeElement as HTMLElement | null)) return
      requestAnimationFrame(() => {
        try { focusUnlessSplash(terminalRef.current) } catch { /* ignore */ }
      })
    }
    window.addEventListener('focus', onWindowFocus)
    // Explicit focus hand-off (owner bug report 2026-08-27): a command chip
    // that just wrote into this session's pty asks the terminal to take the
    // keyboard, so the user's follow-up Enter reaches the composer instead of
    // re-pressing the still-focused button. Unlike onWindowFocus this skips
    // the editable guard — the dispatch IS the explicit intent — but never
    // fires over a modal's focus trap, and only for THIS session's terminal.
    // It follows the user's own press (every sender is a click or a menu
    // choice), like a click on the terminal, so the start screen does not
    // hold it: the command is already written into the session, and a
    // keyboard left on the pressed chip would send it again at the next Enter.
    const onFocusRequest = (ev: Event) => {
      const want = (ev as CustomEvent<{ sessionId?: string }>).detail?.sessionId
      if (want !== sessionId) return
      requestAnimationFrame(() => {
        // Modal check at FOCUS time, not dispatch time (review 2026-08-27):
        // a dialog that closes as the command runs (GuiExeDialog) has
        // unmounted by this frame so the handoff proceeds, and one that
        // MOUNTS on the run (CapturedRunModal) is present and keeps focus.
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
        try { terminalRef.current?.focus() } catch { /* ignore */ }
      })
    }
    window.addEventListener('ccc:focus-terminal', onFocusRequest)
    return () => {
      window.removeEventListener('focus', onWindowFocus)
      window.removeEventListener('ccc:focus-terminal', onFocusRequest)
    }
  }, [isActive, sessionId])

  // Repaint the terminal whenever the resolved theme changes.
  // Watching data-theme on <html> via MutationObserver covers BOTH:
  //   - explicit user flips through ThemeToggle (settings.theme changes)
  //   - OS prefers-color-scheme changes while in 'system' mode (the
  //     useThemeController hook mutates data-theme directly in that case
  //     without touching settings.theme)
  // term.options.theme = X only colours new writes, so we also call
  // term.refresh(0, rows-1) to repaint existing scrollback. requestAnimationFrame
  // gives the browser a tick to recompute CSS variables before we read them.
  // Re-run on `terminalReady` flips — the init effect below sets this
  // to true after `terminalRef.current = term`, so the MutationObserver
  // attaches on first paint instead of returning early when the ref
  // was still null. Without this gate, theme flips never repainted.
  const [terminalReady, setTerminalReady] = useState(false)

  /**
   * WebGL is attached only while this pane is ON SCREEN, and detached the moment
   * it is not.
   *
   * Two separate limits make a hidden terminal's GPU context actively harmful,
   * and neither is visible while you look at one terminal:
   *
   *  1. Chromium allows roughly SIXTEEN WebGL contexts per renderer and evicts
   *     the oldest beyond that. Every session in this app keeps its TerminalView
   *     mounted -- that is what makes switching tabs instant and what keeps
   *     scrollback alive -- so a seventeenth session did not just fail to get a
   *     context, it took one away from a terminal that was using it. Eviction
   *     arrives as a context loss, i.e. as the storm the recovery code exists to
   *     survive.
   *  2. `@xterm/addon-webgl` keeps ONE glyph atlas per PROCESS. Every additional
   *     live context is one more terminal that someone else's atlas rebuild can
   *     blank. With a single live context there is no "someone else".
   *
   * A terminal that is not on screen renders nothing, so it is paying both of
   * those for no benefit whatsoever.
   *
   * The detach costs a re-raster when you come back to the tab -- but that tab
   * has to repaint on becoming visible anyway, so the work overlaps with a
   * repaint that was already going to happen.
   *
   * The atlas coordinator registration lives here too, not in the mount effect:
   * a terminal with no context has nothing to resync, and leaving it registered
   * would have it doing model-clearing work on behalf of an atlas it is not
   * drawing from.
   */
  useEffect(() => {
    const term = terminalRef.current
    if (!terminalReady || !term) return
    if (!isActive) return
    if (!gpuRenderingEnabled(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS)) return

    const handle = installWebglWithRecovery(term, {
      WebglAddonCtor: WebglAddon,
      raf: requestAnimationFrame,
      // The mount effect owns terminal teardown; this effect's own cleanup runs
      // first on unmount, so by the time anything here could fire the handle is
      // already detached.
      isDisposed: () => terminalRef.current !== term,
    })
    webglHandleRef.current = handle
    const resync = atlasResyncRef.current
    const unregister = resync ? atlasCoordinator.register(resync, sessionId) : null

    return () => {
      unregister?.()
      webglHandleRef.current = null
      handle.dispose()
    }
  }, [isActive, terminalReady])


  useEffect(() => {
    if (!terminalReady) return
    const term = terminalRef.current
    if (!term) return

    const apply = () => {
      const raf = requestAnimationFrame(() => {
        const live = terminalRef.current
        if (!live) return
        const palette = getTerminalTheme(useSettingsStore.getState().settings.terminal?.background)
        live.options.theme = shellOnly
          ? palette
          : { ...palette, cursor: palette.background, cursorAccent: palette.background }
        // Keep the light-mode contrast floor in lockstep with the theme flip
        // (see constructor): on in light, off in dark.
        live.options.minimumContrastRatio = document.documentElement.getAttribute('data-theme') === 'light' ? 4.5 : 1
        // The earlier lines on view change with it.
        const over = earlierRef.current?.shown() as unknown as Terminal | null | undefined
        if (over) {
          over.options.theme = live.options.theme
          over.options.minimumContrastRatio = live.options.minimumContrastRatio
        }
        try {
          live.refresh(0, live.rows - 1)
        } catch {
          /* terminal may have been disposed mid-flip */
        }
        // Theme flip can recreate the cursor canvas; re-stamp the
        // inline hide for Claude sessions. Cheap & idempotent.
        if (!shellOnly && live.element) {
          live.element.querySelectorAll('.xterm-cursor-layer').forEach((el) => {
            const node = el as HTMLElement
            node.style.setProperty('display', 'none', 'important')
            node.style.setProperty('visibility', 'hidden', 'important')
            node.style.setProperty('opacity', '0', 'important')
          })
        }
      })
      return raf
    }

    let pendingRaf = apply()
    const observer = new MutationObserver(() => {
      if (pendingRaf !== undefined) cancelAnimationFrame(pendingRaf)
      pendingRaf = apply()
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })

    return () => {
      observer.disconnect()
      if (pendingRaf !== undefined) cancelAnimationFrame(pendingRaf)
    }
  }, [shellOnly, terminalReady])

  // 2.1.3-beta.37 lane TFONT: a committed terminal font change (family, size,
  // weight, line height) reaches this terminal while it is open. The font
  // options as one string (terminal/liveTerminalFont.ts), so this view renders
  // again only when one of them changes, never for another setting. The live
  // terminal's handler (applyFontRef) is set by the mount effect once it is
  // built; until then there is nothing to change, and the terminal is built
  // from the settings as they are then.
  const fontKey = useSettingsStore((s) => terminalFontKey(s.settings.terminal))
  const applyFontRef = useRef<(() => void) | null>(null)
  useEffect(() => { applyFontRef.current?.() }, [fontKey])

  // Core terminal initialization + PTY wiring
  useEffect(() => {
    const container = xtermContainerRef.current
    if (!container) return
    // The one listener for held terminals that could not
    // be attached again (each starts again on its own, utils/heldTerminalLost.ts),
    // set up by the first view, before any held terminal exists.
    listenForLostTerminals()
    // 2.1.3-beta.32 (lane L15): and the one for main's word on
    // a tab's session helper update (utils/helperUpdate.ts).
    listenForHelperUpdates()
    // 2.1.3-beta.34 (Restart session v2): and the one for each held tab's
    // link on this computer, which draws its Reconnect (utils/heldLink.ts).
    listenForHeldLinks()
    // 2.1.3-beta.40 (issue 805): and the one for a tab on another machine whose
    // re-attach gave up, which is Disconnected with Reconnect (utils/keptLink.ts).
    listenForKeptLinks()
    // 2.1.3-beta.42 (lane REACH41, PR 3): and the one for the machines tabs wait for and the tabs that wait (stores/reachStore.ts).
    listenForReach()
    listenForReachToasts()

    let term: Terminal | null = null
    let fitAddon: FitAddon | null = null
    /** #848: takes this terminal out of the rule of terminal sizes. */
    let unregisterSize: (() => void) | null = null
    let unsubData: (() => void) | null = null
    let unsubExit: (() => void) | null = null
    let unsubSpawnEnd: (() => void) | null = null
    let unsubPlanNote: (() => void) | null = null
    let unsubUsualPathNote: (() => void) | null = null
    let disposeKeybindings: (() => void) | null = null
    let geometryResync: GeometryResync | null = null
    let handleContextMenu: ((e: MouseEvent) => void) | null = null
    let handleMenuMouseDown: ((e: MouseEvent) => void) | null = null
    let handlePaste: ((e: ClipboardEvent) => void) | null = null
    let disposed = false
    // WP2 commit 6: which pty:exit events this view may act on while it is
    // starting the session's PTY (the Restart race: an exit of the run it
    // replaces must not mark the live session exited). The rule and why it
    // holds: utils/spawnExitHold.ts. Replaced as the view starts listening.
    let exitHold: SpawnExitHold = createSpawnExitHold(false)
    let parseTimer: ReturnType<typeof setTimeout> | null = null
    let pendingParseData = ''
    let refreshTimer: ReturnType<typeof setTimeout> | null = null
    let handleWheel: ((e: WheelEvent) => void) | null = null
    // #273 stale-glyph repaint: force a full WebGL repaint (clearTextureAtlas +
    // term.refresh) on the triggers that correlate with the ghosting — scroll and
    // streaming output — throttled so a firehose costs at most a few repaints/sec.
    let repainter: StaleGlyphRepainter | null = null
    /** Undo the #379 fix-E registration; see registerRepainter below. */
    let unregisterRepainter: (() => void) | null = null
    /** P3.8 round 1: undo the screen reader registration (screenRegistry). */
    let unregisterScreen: (() => void) | null = null
    // #854: what the tab's assistant says its own right press does (none for a
    // plain terminal, or one that declares nothing).
    const rightPress = !shellOnly && provider ? tryGetRendererProvider(provider)?.rightPress : undefined
    /** The clipboard writes (OSC 52) of the program that main has written. */
    let clipboardWrites = 0
    // #854 (ADR-069): a program's copy reaches this computer's clipboard by one
    // rule for every terminal (shared/program-clipboard.ts).
    /** The keys the tab's assistant says it copies on, besides Ctrl+C. */
    const copyKeys = !shellOnly && provider ? tryGetRendererProvider(provider)?.copyKeys : undefined
    /** When the user's own mouse release, right press or copy key in this tab,
     *  given to the program, last was. Set by input events alone (the DOM's and
     *  xterm's onKey), which no output of a program can make. */
    let gestureAt: number | null = null
    const noteGesture = (): void => { gestureAt = performance.now() }
    /** A release still waited for is not coming (the window lost the focus, or
     *  another press began): a later one is not this tab's. */
    const forgetRelease = (): void => { window.removeEventListener('mouseup', noteGesture, true) }
    let handleGestureDown: ((e: MouseEvent) => void) | null = null
    /** A write was dropped: a tab on another machine says so, once, since the
     *  copy is lost with it. A program on this computer has the clipboard
     *  itself, so there it is dropped without a word. */
    const sayCopyNotTaken = (): void => {
      if (!ssh) return
      const tabId = parentOfPartnerPtyId(sessionId) ?? sessionId
      const store = useSessionStore.getState()
      const tab = store.sessions.find((s) => s.id === tabId)
      if (!tab || tab.programCopyHinted) return
      store.updateSession(tabId, { programCopyHinted: true })
      const drag = `try ${selectKey(window.electronPlatform)}+drag`
      usePasteHintStore.getState().notify(tabId, { text: TOAST_WORDS.copyNotTaken, hint: [drag], title: COPY_NOT_TAKEN_WHY, tone: 'info', ms: TOAST_MS.paste, untilSeen: true, origin: 'program-copy' })
    }
    /** The data of one OSC 52: a write the rule takes goes to main, which checks
     *  it again; it counts in clipboardWrites once main answers that it wrote.
     *  What is copied is never logged. */
    const takeProgramCopy = (data: string): void => {
      const copy = readProgramCopy(data)
      if (copy.kind === 'none') return
      const sinceGestureMs = gestureAt === null ? null : performance.now() - gestureAt
      if (copy.kind !== 'text' || !programCopyAllowed({ tabInFront: isActiveRef.current && !disposed, windowFocused: document.hasFocus(), sinceGestureMs })) {
        sayCopyNotTaken()
        return
      }
      window.electronAPI.clipboard.writeProgramCopy(copy.text).then((written) => {
        if (written) clipboardWrites += 1
        else sayCopyNotTaken()
      }, sayCopyNotTaken)
    }
    /** What the last right press found, for the context menu after it: Windows
     *  sends that at the button's release, by when a key held at the press may
     *  be up, so whose click it was is settled once. */
    let rightPressed: { press: ProgramPress; shiftKey: boolean; screen: PressScreen } | null = null
    /** Advanced by every press, so a later one drops an earlier wait. */
    let presses = 0
    /** This run's output queue (hiddenOutputQueue), made
     *  with the terminal in initTerminal. */
    let hiddenOutput: HiddenOutputQueue | null = null
    /** On Windows, the console's paint after a size this
     *  view sends, when it matches the terminal's lines, is written where they
     *  are (terminal/consoleRepaint.ts). Null where it does not apply. Every
     *  write to the terminal goes through it, so output stays in order. */
    let consoleRepaint: ConsoleRepaintAligner | null = null
    /** #313: the pending font wait (before the terminal is built, then before
     *  its first fit). Cancelled on teardown: its cap timer goes with the view. */
    let cancelFontWait: CancelFontWait | null = null
    /** Lane TFONT: a committed font change waiting to be applied (the settle
     *  timer, then the wait for a face not loaded yet). Each is cancelled by
     *  the next commit and on teardown. */
    let fontSettleTimer: ReturnType<typeof setTimeout> | null = null
    let cancelLiveFontWait: CancelFontWait | null = null
    let lastWheelAt = Number.NEGATIVE_INFINITY
    // #848: the tab's earlier lines, asked for and drawn when the user scrolls near the top (terminal/terminalReader.ts).
    let earlier: EarlierReader | null = null
    let unsubEarlier: (() => void) | null = null
    let buttonHeld = false
    let releaseWaiters: Array<() => void> = []
    const onButtonDown = (): void => { buttonHeld = true }
    const onButtonUp = (): void => {
      buttonHeld = false
      for (const done of releaseWaiters.splice(0)) done()
    }
    /** The earlier lines on view, over the tab's terminal, or null. */
    const overTerm = (): Terminal | null => (earlier?.shown() as unknown as Terminal | null) ?? null

    // PTY-integrity instrumentation (scoped to this session's mount; resets on
    // sessionId change because the effect re-runs). The generation names this
    // mount on every report: a re-key that does not respawn the PTY (a Restart
    // from the partner view re-keys this view while main's PTY runs on) starts
    // these counts again from 0, and main restarts its count for the session
    // when the generation changes.
    const integrityGeneration = generateId()
    let bytesReceived = 0
    // 2.1.3-beta.15, plan section C8 (planned for beta.14): a restored terminal
    // whose tab is at another size than its holder is told that size and the
    // length of its next chunk, its replay (replayAt). That chunk is written
    // with the terminal at the holder's size, and the terminal takes the rule's
    // size once xterm has parsed it (terminalSize.drawAt: no other size goes to
    // main until then).
    let replayAt: ReplayAtHolderSize | null = null
    let unsubReplayAt: (() => void) | null = null
    let reportTimer: ReturnType<typeof setTimeout> | null = null
    // Post-resume settle nudge (resume terminal corruption). A `claude --resume`
    // replays the whole prior transcript in one giant burst; on ConPTY that can
    // leave Claude's TUI and xterm disagreeing about geometry/viewport by a row,
    // so every later delta-redraw lands offset — stray `─`/text fragments overlay
    // the input line and PERSIST while typing. After a burst settles (600ms of
    // PTY silence), nudge the PTY rows-1 → rows: Claude re-lays-out its whole TUI
    // at the reconfirmed geometry, then term.refresh repaints xterm. Armed only
    // for resume-flavoured spawns, as a small self-extinguishing shot counter:
    // 2 for a direct --resume (first settle = post-replay), 3 for the resume
    // picker. Two traps this design must dodge: (a) each nudge's own repaint
    // output would re-arm the settle timer and CHAIN-FIRE the remaining shots —
    // hence a post-nudge suppression window; (b) the picker path settles many
    // times (UI paint, arrow-key echo) before the replay — hence picker shots
    // only spend on a replay-SIZED burst.
    let resumeNudgesLeft = 0
    let resumeNudgeGated = false          // picker path: only replay-sized bursts consume a shot
    let resumeNudgeBurstBytes = 0         // bytes accumulated since the last settle evaluation
    let resumeNudgeSuppressUntil = 0      // epoch ms; ignore re-arms right after our own nudge
    let resumeNudgeShrunk = false         // rows-1 shrink in flight, restore pending
    let resumeNudgeTimer: ReturnType<typeof setTimeout> | null = null
    let resumeNudgeRestoreTimer: ReturnType<typeof setTimeout> | null = null
    const reportIntegrity = () => {
      if (reportTimer) return
      reportTimer = setTimeout(() => {
        reportTimer = null
        const size = terminalSize.sent(sessionId)
        window.electronAPI.ptyIntegrity?.report({
          sessionId,
          bytesReceived,
          cols: size?.cols ?? 0,
          rows: size?.rows,
          generation: integrityGeneration,
        })
      }, 1000)
    }

    // A line the app writes itself (an exit, a spawn end, a launch failure).
    // xterm throws once about 50 MB is waiting to be parsed; the bookkeeping
    // after the line (the session marked ended or never started) must still
    // run, so the line is lost instead.
    const writeAppLine = (line: string) => {
      try {
        hiddenOutput?.noteWrite()
        if (consoleRepaint) consoleRepaint.write(`${line}\r\n`)
        else term?.writeln(line)
        earlier?.ownLine(line)
      } catch (err) { console.warn('[TerminalView] xterm refused a line', err) }
    }

    // The session's PTY is gone (or never started). `line` is what the
    // terminal says about it; null says nothing (a failed spawn has already
    // written why).
    //
    // The session object outlives the process, and until the exit handler
    // below existed nothing in the renderer recorded that. A caller that finds
    // the session and writes to it -- Ask Conductor did exactly this -- has its
    // bytes dropped by main: a tab with no process holds no write (a run holds
    // its own, only while its launch line is pending). So the write is not delayed,
    // it is lost. clearSpawned too, so a remount is allowed to respawn this id,
    // except for a terminal that starts again on its own (`keepTracker`):
    // its Restart's own kill clears it, so a view mounted
    // before that adopts instead of starting a second time.
    const markExited = (line: string | null, keepTracker = false) => {
      // Queued output, and a replay that waits, come before the line that ends it.
      hiddenOutput?.drain()
      if (line) writeAppLine(`\r\n\x1b[90m${line}\x1b[0m`)
      useSessionStore.getState().updateSession(sessionId, { ptyExited: true })
      if (!keepTracker) clearSpawned(sessionId)
    }
    /** This start ended with nothing started (main refused it, or it ended
     *  before a process started): the tab is not a running session.
     *  2.1.3-beta.42 (lane REACH41, PR 1): and its header's dot is never green
     *  (stores/tabLinkStore.ts `nothing`): a ring, the refusal main made. */
    const markNeverStarted = () => {
      useSessionStore.getState().updateSession(sessionId, { neverStarted: true })
      useTabLinkStore.getState().noteNothing(sessionId, 'refused')
    }
    /** This view's own start ended: stop holding exits, and end the session
     *  when the hold says so. `line` defaults to the held exit's code. */
    const CANCELLED_TEXT = '[The launch was cancelled before the session started]'
    /** This view is torn down, and its spawn ended with nothing started while
     *  it is still the session's current spawn (a remount without a Restart:
     *  the view showing the session adopted this spawn). Tell that view, which
     *  says it and ends the session (utils/spawnEndNotice.ts); with no view
     *  listening yet, record the end so the next view starts afresh.
     *  2.1.3-beta.33 (lane V1 recheck round 2, MINOR 1): the tab's link ends with it,
     *  as settleOwnStart ends it for a view's own start that started nothing:
     *  no process came of this start, so no output will ever end Restarting,
     *  and the strip's Restart is inert while it reads so. */
    const endSpawnElsewhere = (token: number, line: string) => {
      if (!isCurrentSpawn(sessionId, token)) return
      endStartElsewhere(line)
    }
    /** The end of a start this view is not the one to settle, whatever ended
     *  it (a refusal main made, or a Not now the account gate was answered
     *  with after this view was torn down): the tab's link ends, it reads Not
     *  started, and the view that listens now says `line`. */
    const endStartElsewhere = (line: string) => {
      useTabLinkStore.getState().set(sessionId, null)
      markNeverStarted()
      if (reportSpawnEnd(sessionId, line)) return
      // Kept for the view that listens next (a hidden pane starts when it is
      // shown). Meanwhile the session reads as ended; the tracker is left as
      // it is, so that view adopts the ended start instead of spawning again.
      useSessionStore.getState().updateSession(sessionId, { ptyExited: true })
    }
    /** A start this view adopted ended with nothing started (reported by the
     *  torn-down view that made it): this view must not spawn in its place. */
    let adoptedStartEnded = false
    /** This view's own start (or the one it adopted) came to nothing: the tab has ended, in that start's words. */
    let startCameToNothing = false
    /** Its spawn call failed: the end of the run it replaced still ends the tab. */
    let startFailed = false
    /** A spawn that started a PTY: the session is live, whatever a stale
     *  flag from an earlier run or a kept report said. */
    const markLive = () => {
      const s = useSessionStore.getState().sessions.find((x) => x.id === sessionId)
      if (s?.ptyExited || s?.neverStarted) {
        useSessionStore.getState().updateSession(sessionId, { ptyExited: undefined, neverStarted: undefined })
      }
    }
    const settleOwnStart = (outcome: SpawnOutcome, line?: string | null) => {
      // Every start of this view's that ended with nothing started (main
      // refused it or started nothing, or its launch confirmation was
      // declined): the tab is not a running session. 2.1.3-beta.33 (lane V1):
      // nor does it attach to one, so a screen held back for this start (a
      // Restart pressed reads Restarting) comes back and shows why
      // (stores/tabLinkStore.ts).
      if (outcome === 'nothing-started') { startCameToNothing = true; markNeverStarted(); useTabLinkStore.getState().set(sessionId, null) }
      // A process started, so a loss decided for the run
      // before it (whose exit reached no view) is over.
      if (outcome === 'started') forgetLostExit(sessionId)
      const r = exitHold.settle(outcome)
      // 2.1.3-beta.40 (issue 805): an exit held until now is quiet too when the tab is
      // Disconnected (utils/keptLink.ts), as the exit handler's own is.
      if (r.end) markExited(line !== undefined ? line : keptLinkEndsExit(sessionId) ? null : processExitLine(r.code))
    }

    const initTerminal = () => {
      if (disposed) return

      const rect = container.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) {
        // 2.1.3-beta.19 fix round: waiting for a size; with another pane in
        // front, App lays this pane out behind it (terminal/coveredPane.ts).
        useTerminalSizeWaitStore.getState().set(sessionId, true)
        requestAnimationFrame(initTerminal)
        return
      }

      const ts = useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS
      if (!shellOnly) {
        container.classList.add('claude-session')
      }

      // One function gives the options of the tab's terminal and of its earlier lines' (terminal/terminalLooks.ts).
      term = new Terminal(terminalLooks({ ts, shellOnly: !!shellOnly, scrollback: TERMINAL_SCROLLBACK_LINES }))
      // #854 (ADR-069): every terminal takes a program's write to the clipboard
      // (OSC 52) by the one rule; a right press the program acts on counts a
      // written one as the sign of a copy. Handled here: a query is answered
      // with nothing.
      term.parser?.registerOscHandler?.(52, (data) => {
        takeProgramCopy(data)
        return true
      })
      // #854 (ADR-069): a copy key is the user's gesture where the terminal
      // gives it to the program: xterm's onKey, which hears no chord the app
      // claims for itself and none it sends nothing for.
      term.onKey?.(({ domEvent }) => { if (isProgramCopyKey(domEvent, copyKeys)) noteGesture() })
      // #848: after a change of width the lines are held at that width, every
      // kind of tab's alike (terminal/lineStorage.ts).
      keepLinesAtWidth(term)
      // A local Codex session runs on the console host the
      // app ships (main's bundled-conpty.ts), not the one built into Windows.
      consoleRepaint = consoleRepaintApplies({ platform: window.electronPlatform, shipsOwnConsole: provider === 'codex' && !shellOnly })
        ? createConsoleRepaintAligner(term, { now: () => performance.now() })
        : null

      fitAddon = new FitAddon()
      term.loadAddon(fitAddon)
      // Hand cursor + hovered-URI state live OUTSIDE xterm (hover-flicker fix,
      // 2026-09-02): xterm's leave/re-hover churn on every viewport re-render
      // routes through this control, whose debounced leave keeps both stable.
      const linkHover = createLinkHoverControl(() => term?.element ?? null)
      linkHoverRef.current = linkHover
      // Plan 2.1.3-beta.32 (D50): ONE door for every link this terminal shows,
      // found or marked: http and https only (terminalLinks.ts openTerminalLink), then
      // the tab's own way (utils/hostSignIn.ts openHostTabLink: the sign-in
      // address of a Claude account's sign-in tab on another machine opens in
      // that account's own window; every other link of a sign-in tab, one on
      // this computer included, in the default browser's private window, both
      // https only; every other tab's link through main's terminal-link channel,
      // which checks the address again). A link that did not open is said in the
      // tab's toast (sayLinkNotOpened), never in silence. The earlier lines'
      // terminal opens its links by the same door (terminal/terminalLooks.ts).
      const openLink = (uri: string) => { openTerminalLink(uri, (href) => openHostTabLink(sessionId, href), () => sayLinkNotOpened(sessionId)) }
      const links = (t: Terminal): void => installTerminalLinks(t, { open: openLink, refused: () => sayLinkNotOpened(sessionId), hover: linkHover })
      links(term)

      // #85: claim the wheel BEFORE xterm's own listener decides what to do
      // with it. In an SSH/tmux session xterm is on the alternate screen with
      // no scrollback, and its documented fallback for that case is to emit a
      // cursor Up/Down to the PTY -- i.e. every notch typed an arrow key at
      // claude. Returning false from this handler stops xterm processing the
      // event at all; the controller has already written the tmux scroll key.
      // Returns true (xterm's normal path, untouched) in every other session,
      // but one (#874): over a program that tracks the mouse, a tab whose
      // assistant states how far its screen moves is sent the reports the
      // terminal's own scroll is worth (terminal/wheelReports.ts).
      const wheelReports = createWheelReports(
        term,
        !shellOnly && provider ? tryGetRendererProvider(provider)?.wheelScroll : undefined,
        () => useSessionStore.getState().sessions.find((s) => s.id === sessionId)?.launchedCliVersion,
      )
      term.attachCustomWheelEventHandler((event) => {
        // isMouseTracking: when the remote app has asked for mouse reports (CC's
        // clickable questions, a remote TUI) the wheel is ITS input, so the
        // controller declines and xterm forwards the report as usual.
        const tracking = isMouseTracking(term as unknown as { modes?: { mouseTrackingMode?: string } })
        if (!tmuxWheelRef.current.handleWheel(event, tracking)) return wheelReports(event)
        event.preventDefault()
        return false
      })

      term.open(container)
      // A selection keeps its text when only the
      // columns change (terminal/lineSelectionKeep.ts). Its listeners and
      // markers are the terminal's, disposed with it.
      keepLineSelection(term)

      // Load WebGL renderer (Codex recommendation #2). This swaps
      // xterm's default DOM glyph rendering for GPU-textured
      // glyphs — different cursor draw path, different glyph
      // fallback, and uniform across platforms. Fails gracefully if
      // WebGL is unavailable in the Electron renderer.
      //
      // On context loss (GPU crash / OOM / driver preempt > 3 s) the
      // addon disposes itself (xterm falls back to the DOM renderer automatically)
      // then we try ONE recreate in the next frame (GPU-blip recovery).
      // If recreate fails, we force term.refresh so the DOM renderer
      // repaints the viewport the dead WebGL canvas left garbled.
      // GPU rendering is on by default; only an explicit false turns it off (see
      // settingsStore.gpuRenderingEnabled). `@xterm/addon-webgl` keeps ONE glyph
      // atlas per PROCESS, so a clearTextureAtlas() from ANY terminal empties the
      // texture every OTHER terminal drawing from it. Only ONE terminal holds a
      // context at a time now (see the attach effect above), so "every other" is
      // currently nobody -- which is the point of doing it that way. The setting
      // is read when a pane ATTACHES rather than once at mount, so switching it
      // off takes effect on the next tab switch instead of needing a new session.
      // Repaint this terminal's viewport from the (shared) glyph atlas.
      const domRefresh = () => { try { term?.refresh(0, term.rows - 1) } catch { /* disposed */ } }
      // Drop THIS terminal's render model without touching the shared texture.
      //
      // A same-value theme reassignment is the only public API that does it: the
      // options setter fires xterm's `_handleColorChange`, which calls
      // `_clearModel(true)` on this terminal's renderer alone. Nothing about the
      // theme actually changes — the spread is what makes the setter fire.
      //
      // It has to be this and not `clearTextureAtlas()`, which would re-empty the
      // SHARED texture and hand the corruption to the next terminal; N terminals
      // clearing in response to each other never settles.
      const clearOwnModel = () => {
        try { if (term) term.options.theme = { ...term.options.theme } } catch { /* disposed */ }
      }
      // The coordinator's view of this terminal: drop the stale model, then
      // repaint — and only while WebGL is actually live here. The SAME reference
      // must go to both register() and notifyCleared() below; the coordinator
      // identifies the terminal that cleared by callback identity.
      const atlasResync = createAtlasResync(() => webglHandleRef.current, clearOwnModel, domRefresh)
      atlasResyncRef.current = atlasResync
      // WebGL is NOT attached here. Attaching lives in its own effect below,
      // keyed on whether this pane is on screen: a hidden terminal holding a
      // GPU context buys nothing and costs two things that both bite (the
      // ~16-context-per-renderer ceiling, and one more terminal exposed to the
      // process-wide glyph atlas). See the attach effect for the whole
      // argument.
      // #273 / #311: reproduces the window-resize repaint (clearTextureAtlas +
      // refresh) against whichever addon is currently live. The glyph atlas is
      // shared across every terminal, so a clear here empties it for all of them.
      // The coordinator (#311) refreshes the others, which is necessary but does
      // NOT make the clear safe — a victim keeps its old render model, so the
      // refresh repaints it blank. Only relevant when the opt-in GPU renderer is
      // on; inert on the DOM path (clearAtlas() returns false — nothing to clear).
      repainter = createStaleGlyphRepainter({
        // Rebuild the shared atlas; when it actually happened (WebGL live), tell
        // the coordinator so every OTHER terminal repaints — otherwise they
        // render against the atlas this clear just emptied (#311). Returns
        // whether the atlas was cleared; false on the DOM fallback / unrecovered
        // context loss, so the repainter skips its own refresh too.
        clearAtlas: () => {
          const cleared = webglHandleRef.current?.clearTextureAtlas() ?? false
          if (cleared) atlasCoordinator.notifyCleared(atlasResync)
          return cleared
        },
        atlasActive: () => webglHandleRef.current?.isActive() ?? false,
        refresh: domRefresh,
        now: Date.now,
        setTimer: (cb, ms) => setTimeout(cb, ms),
        clearTimer: (h) => clearTimeout(h),
      })
      repainterRef.current = repainter

      // #379 fix E: publish this terminal's repainter so the command bar can ask
      // for a full repaint after a GUI-subsystem tool has written over the pane.
      // That text never passes through the pty stream, so xterm cannot know its
      // model is stale — only an unconditional repaint puts the two back in
      // agreement.
      //
      // #503 adds resync: the shrink→restore geometry nudge (same shape as the
      // post-resume one below) followed by the strong repaint, hand-pulled via
      // Ctrl+Alt+R / the context menu for splice damage a repaint alone cannot
      // fix — a console-direct writer (ssh's host-key prompt) can leave the
      // TUI's live region desynced from the real rows, and only the TUI
      // re-laying-out at reconfirmed geometry repairs that.
      geometryResync = createGeometryResync({
        getGeometry: () => ({ cols: term?.cols ?? 0, rows: term?.rows ?? 0 }),
        resizePty: (c, r, nudge) => {
          consoleRepaint?.noteResize(); earlier?.noteResize()
          try { terminalSize.send(sessionId, c, r, nudge) } catch { /* main gone */ }
        },
        refresh: () => { try { term?.refresh(0, (term?.rows ?? 1) - 1) } catch { /* disposed */ } },
        settleStrong: () => repainter?.settleStrong(),
        isBusy: () => resumeNudgeShrunk,
      })
      unregisterRepainter = registerRepainter(sessionId, {
        settleStrong: (quietMs, intervalMs) => repainter?.settleStrong(quietMs, intervalMs),
        resync: () => { geometryResync?.fire() },
      })
      // P3.8 round 1: the live screen, read by Codex's footer reading
      // (lib/codexComposer.ts) and by the other readers of the window.
      // A hidden terminal's output may be queued, or
      // written as a batch xterm has not parsed yet (it parses on a later
      // task). A read writes the queue, and answers no screen while a batch is
      // unparsed: the screen would be up to a second old (the gates that read
      // fail closed on no screen and read again).
      // 2.1.3-beta.13 B2: the window title beside it,
      // kept for the run that set it (Codex's spinner there is its busy sign
      // while a reply streams), read the same way.
      const readTitle = keepTerminalTitle(sessionId, term)
      unregisterScreen = registerScreenReader(sessionId, () => {
        if (hiddenOutput?.prepareScreenRead().behind) return null
        return term ? readXtermScreen(term) : null
      }, () => (hiddenOutput?.prepareScreenRead().behind ? null : readTitle()))

      // #119: cursor options passed to the Terminal constructor do NOT reliably
      // initialize the WebGL renderer's cursor layer — the caret stays absent
      // even while focused/typing (xterm.js #1194 "initial cursorBlink has no
      // effect", #891 "cursor not visible initially"; the WebGL cursor is a
      // separate 2D canvas that this gap leaves empty). Re-assigning the options
      // at runtime after the addon loads forces the layer to build and draw.
      // Shell sessions only — Claude/TUI sessions intentionally hide the caret.
      if (shellOnly) {
        term.options.cursorBlink = ts.cursorBlink ?? true
        term.options.cursorStyle = ts.cursorStyle || 'bar'
        term.options.cursorWidth = 2
        term.options.cursorInactiveStyle = 'outline'
      }

      // Belt-and-braces hide for xterm's caret in Claude sessions.
      // The .claude-session class + global CSS rule should already
      // hide it, but xterm sets inline styles on the cursor canvas
      // each time it (re)creates the layer — on open, theme flip,
      // resize — and inline styles can race the CSS class. So we
      // also walk the DOM and stamp display:none directly with
      // !important. Idempotent and cheap.
      const hideClaudeCursorLayer = () => {
        if (shellOnly) return
        container.querySelectorAll('.xterm-cursor-layer').forEach((el) => {
          const node = el as HTMLElement
          node.style.setProperty('display', 'none', 'important')
          node.style.setProperty('visibility', 'hidden', 'important')
          node.style.setProperty('opacity', '0', 'important')
        })
        container.querySelectorAll('.xterm-screen [class*="cursor"]').forEach((el) => {
          const node = el as HTMLElement
          node.style.setProperty('background', 'transparent', 'important')
          node.style.setProperty('color', 'inherit', 'important')
          node.style.setProperty('border', '0', 'important')
          node.style.setProperty('outline', '0', 'important')
        })
      }
      hideClaudeCursorLayer()

      terminalRef.current = term
      fitAddonRef.current = fitAddon
      // #848: the tab keeps 1,000 lines; scrolling near the top draws the earlier ones over it, from main's copy of what
      // the tab was sent. Every kind of tab alike.
      const live = term
      const earlierToastId = parentOfPartnerPtyId(sessionId) ?? sessionId
      const sayEarlier = (text: string, ms: number): void => usePasteHintStore.getState().notify(earlierToastId, { text, tone: 'info', ms, origin: 'earlier', behind: true })
      /** Whether this tab has a conversation the earlier-lines row can offer. */
      const hasConversation = (): boolean => {
        if (shellOnly || useSettingsStore.getState().settings.loggingEnabled === false) return false
        const tab = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
        return !!tab && !sessionCapabilities(tab).isAsk
      }
      /** The view's own state of the earlier lines, from the reader and where things are laid now. */
      const sayView = (): void => {
        const pane = readerPaneRef.current
        const next = {
          shown: reader.shown() !== null,
          row: pane && reader.atRow() ? pane.topLine() : null,
          top: reader.atLiveTop() && live.element ? { ...topRowOf(live.element, live.rows), conversation: hasConversation() } : null,
        }
        setEarlierView((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
      }
      const reader: EarlierReader = createEarlierReader({
        live: live as unknown as ReaderTerminal,
        liveParsed: () => new Promise<void>((done) => {
          if (consoleRepaint) consoleRepaint.write('', done)
          else live.write('', done)
        }),
        make: (scrollback) => new Terminal({
          ...terminalLooks({ ts: useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS, shellOnly: !!shellOnly, scrollback }),
          cols: live.cols,
          rows: live.rows,
        }) as unknown as ReaderTerminal,
        open: (t, whole) => {
          const pane = openReaderPane({ reader: t as unknown as Terminal, live, container, whole, links, opened: () => hideClaudeCursorLayer() })
          return {
            show: () => {
              pane.show()
              readerPaneRef.current = pane
              pane.webgl(isActiveRef.current && gpuRenderingEnabled(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS))
            },
            remove: () => {
              pane.remove()
              if (readerPaneRef.current === pane) readerPaneRef.current = null
            },
          }
        },
        request: (all) => window.electronAPI.pty.earlier?.(sessionId, all),
        filter: (data) => (shellOnly ? data : stripCursorSequences(data)),
        aligns: consoleRepaint !== null,
        row: hasConversation,
        now: () => Date.now(),
        yield: () => new Promise<void>((done) => setTimeout(done, 0)),
        // The next frame, once it is drawn: what follows is a task of its own, not part of the frame. A window that is
        // not drawn gets none, so the wait is let go of after a short while.
        frame: () => new Promise<void>((done) => {
          const late = setTimeout(done, EARLIER_FRAME_WAIT_MS)
          requestAnimationFrame(() => { clearTimeout(late); setTimeout(done, 0) })
        }),
        onScreen: () => isActiveRef.current && !disposed,
        released: () => (buttonHeld ? new Promise<void>((done) => releaseWaiters.push(done)) : Promise.resolve()),
        appearMs: WAIT_APPEAR_MS,
        loading: (on) => {
          if (on) sayEarlier(TOAST_WORDS.loading, 60_000)
          else usePasteHintStore.getState().resolve(earlierToastId, 'earlier')
        },
        failed: () => sayEarlier(TOAST_WORDS.earlierNotRead, TOAST_MS.paste),
        changed: () => sayView(),
      })
      earlier = reader
      earlierRef.current = reader
      earlierSaidRef.current = sayView
      const unhear = window.electronAPI.pty.onEarlier?.(sessionId, (message) => reader.message(message))
      // The earlier lines are asked for by the person alone, on their own terminal or over it (terminal/personScroll.ts).
      const unwatch = watchPersonScroll(container, live, overTerm, () => reader.scrolled())
      unsubEarlier = () => { unwatch(); unhear?.() }
      container.addEventListener('mousedown', onButtonDown, true)
      window.addEventListener('mouseup', onButtonUp, true)
      window.addEventListener('blur', onButtonUp)
      // A program that takes the whole screen gets the wheel itself: no earlier lines over it.
      live.buffer.onBufferChange?.(() => { if (live.buffer.active.type === 'alternate') reader.close() })
      // #848: from here the one rule of terminal sizes gives this terminal its size and tells main of it
      // (terminal/terminalSize.ts); nothing in this view fits it or sizes its PTY by itself.
      unregisterSize = terminalSize.add({
        id: sessionId,
        term,
        fitAddon,
        pane: container,
        shown: () => isActiveRef.current,
        renderer: () => (webglHandleRef.current?.isActive() ? 'webgl' : 'dom'),
        settle: (then, replay) => { if (hiddenOutput) hiddenOutput.settle(then, replay); else then() },
        before: () => {
          earlier?.noteResize()
          // ConPTY repaints the pane on resize: redraw output, not activity.
          // Grace the pill so it doesn't flash (RC8); the main process arms
          // the moon's grace in its own resize handler. (The resume-nudge and
          // geometryResync sends deliberately skip this: they fire in
          // already-streaming flows where the pill is lit anyway.)
          noteActivityGrace(sessionId)
          // The console's paint at the new size follows.
          consoleRepaint?.noteResize()
        },
        after: () => {
          reportIntegrity()
          // The earlier lines take the tab's size too.
          readerPaneRef.current?.place()
          earlier?.sized(live.cols, live.rows)
          earlierSaidRef.current?.()
          // xterm recreates / resizes the cursor canvas after a resize;
          // re-stamp the inline hide so the caret stays gone.
          hideClaudeCursorLayer()
        },
      })
      // Tell the theme-observer effect the terminal is live now so it
      // can attach the MutationObserver — refs alone don't trigger
      // effects, this state flip does.
      setTerminalReady(true)
      // Initial focus — when the terminal mounts as the active session
      // (typical case: user just clicked a config to launch a session,
      // or a fresh app with one session restored), nothing else routes
      // keyboard focus into xterm. Without this, the very first prompt
      // (Claude's "trust this folder?" in SSH, shell PS1) silently
      // eats keystrokes that hit the body element instead of the
      // terminal. Skipped while a modal is up so the config and other
      // dialogs keep their focus trap.
      // Whether the tab is active NOW, not when this effect began: a tab
      // restored behind another waits here for a size until it is first
      // opened, and by then the prop this effect captured still says
      // inactive, while useActiveTabEffect found no terminal to focus, so
      // the keys stayed on the tab or sidebar button (2.1.3-beta.33's VM
      // review, finding 5).
      if (isActiveRef.current && !document.querySelector('[role="dialog"][aria-modal="true"]')) {
        requestAnimationFrame(() => {
          // Not under the splash (splash-hold.ts): the front tab takes it at the word (useActiveTabEffect).
          try { focusUnlessSplash(term) } catch { /* ignore */ }
        })
      }

      // Wait for custom fonts to load BEFORE computing cols/rows.
      // xterm.js measures character width using the currently-loaded font.
      // If we fit() before JetBrains Mono loads, cols is computed against
      // a fallback font with different metrics -- result: Claude Code's TUI
      // thinks it has N cols but xterm displays fewer, causing line wrap
      // artifacts and text fragments on the right edge.
      // P1.1: and for the pane's renderer. An active pane
      // with GPU rendering on gets its WebGL renderer from the effect above,
      // which runs after setTerminalReady; until its handle is there the fit
      // measures the DOM renderer's wider cell (93 columns where WebGL fits
      // 103), and the PTY would start at that size. The fit is put off a frame
      // at a time, at most FIT_WAIT_FOR_RENDERER_FRAMES. A WebGL that failed
      // to load still leaves a handle: that pane draws on the DOM renderer and
      // fits at once.
      // And for the pane's size. initTerminal waited for
      // one, but the tab can be hidden since (on screen for a frame, then
      // display: none in App.tsx). A hidden pane has nothing to fit, so the
      // terminal keeps xterm.js's default 80x24 and the PTY would start at it.
      // A pane with no size waits a frame at a time, as initTerminal does, and
      // fits and spawns once it is shown; this wait spends none of the
      // renderer's frames. A pane on screen goes on at once.
      const paneHasSize = (): boolean => {
        const rect = container.getBoundingClientRect()
        return rect.width !== 0 && rect.height !== 0
      }
      let fitFramesLeft = FIT_WAIT_FOR_RENDERER_FRAMES
      const fitAndSpawn = () => {
        if (disposed || !fitAddon || !term) return
        if (!paneHasSize()) {
          useTerminalSizeWaitStore.getState().set(sessionId, true)
          requestAnimationFrame(fitAndSpawn)
          return
        }
        if (fitFramesLeft > 0 && isActiveRef.current && webglHandleRef.current === null
          && gpuRenderingEnabled(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS)) {
          fitFramesLeft--
          requestAnimationFrame(fitAndSpawn)
          return
        }
        // #848: fitted by the rule. A tab starting behind another pane takes
        // the width it will be shown at, and its own pane's rows.
        terminalSize.firstFit(sessionId, { adopted: hasSpawned(sessionId) })
        // Fitted at its pane's size: it waits no more, and has nothing left to be started for (terminal/coveredPane.ts).
        useTerminalSizeWaitStore.getState().set(sessionId, false)
        useStartNowStore.getState().done(sessionId)
        if (!hasSpawned(sessionId) && !adoptedStartEnded) {
          // Shown and starting now (or asking which account
          // first): a session an update kept for this tab waits from here
          // within main's time limit. Only when the tab is on screen with no
          // cover over it (2.1.3-beta.42, #825): the restore run starts the
          // saved tabs behind its cover, and a start there says nothing. The
          // tab in front says it when the cover goes (useTellFrontShown), a
          // kept one nobody started at the user's first look, here.
          if (isActiveRef.current && !isFrontCovered()) {
            try { window.electronAPI.pty.tabShown?.(sessionId) } catch { /* main keeps no limit for it then */ }
          }
          const gate = useAccountGateStore.getState()
          // Re-entry guard: a gate modal is already up for this session, so a
          // re-run of this effect must not open a second one or double-spawn.
          // This view starts nothing, so it stops holding exits.
          if (gate.isPending(sessionId)) {
            settleOwnStart('no-spawn-here')
            return
          }
          // 2.1.3-beta.42 (#820): this resumed session's dialog was answered
          // Not now. A view that mounts for it now (re-keyed by a partner
          // restart, or mounted after the dialog was answered with no view
          // up) starts nothing and asks nothing: only an explicit Restart
          // takes the mark off, and then it asks again. It reads Not started
          // the way every start that started nothing does.
          if (gate.isNotNow(sessionId)) {
            settleOwnStart('nothing-started', NOT_NOW_LINE)
            return
          }
          // A tab whose last launch started nothing (neverStarted), remounted
          // by a Restart (which keeps the flag: useRestartSession) or by
          // anything else (a partner-terminal restart re-keys this view):
          // starting it launches its config, so it passes the Multi Spawn rule
          // like any launch (restartLaunchRefusal), here, when it actually
          // starts. Refused: nothing spawns, and it stays Not started, saying
          // why. Allowed: the flag is cleared here, before the spawn, so it
          // counts as running from now; settleOwnStart sets it again if this
          // start ends with nothing started, and markLive clears it when a PTY
          // starts.
          const record = useSessionStore.getState().sessions.find((s) => s.id === sessionId)
          if (record?.neverStarted) {
            const refusal = restartLaunchRefusal(record, useConfigStore.getState().configs)
            if (refusal !== undefined) {
              settleOwnStart('nothing-started', `Not started: ${refusal}`)
              return
            }
            useSessionStore.getState().updateSession(sessionId, { neverStarted: undefined })
          }
          /** The terminal this view starts its PTY at the size of. */
          const fitted = term
          // Prefer the custom work name so a restored/pre-named session's log
          // carries the name from its first run (#119 rename → logs durability).
          const configLabel = session?.customName?.trim() || session?.label || 'default'
          const useResumePicker = shouldUseResumePicker(sessionId)
          // L5.2: a Restart that starts a new conversation (a
          // Switch Account's "Start a new conversation") marked this launch.
          // Spent here, as the picker's mark is, it resumes none: not a
          // restored tab's exact target, not the one main would carry on with
          // (the spawn option `freshConversation`; main's resumeUnlessFresh).
          // 'when-started' (a config's New conversation each time): the start
          // carries the saved conversation as any start does, and main leaves
          // it out only of a start that really happens.
          const freshMark = takeFreshConversation(sessionId)
          const freshStart = !shellOnly && freshMark
          const freshConversation = freshStart === true
          // 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach (a Re-attach, a press on a left-running card, the start after
          // a helper update): spent here, as the fresh conversation's is; sent below only where the door takes it (utils/attachOnly.ts).
          const attachOnlyMark = takeAttachOnly(sessionId)
          // P3.6: the account a launch ran on, by the footer's label rule,
          // for the line a Switch account's respawn may say.
          const launchAccountName = (accountId: string | undefined): string => {
            const snap = useProviderAccountsStore.getState().snapshot
            const account = sessionProviderAccount({ provider, providerAccountId: accountId }, snap)
            return account ? accountDisplayName(snap, account) : 'the new account'
          }
          // WP2 (plan A10, design 5.5): a Codex session names the account it
          // runs under, and a launch on an unverified sign-in (this computer's
          // own ~/.codex) carries THIS launch's acknowledgement -- the New
          // session dialog's ticked box for the launch it started, else a
          // confirm asked now. Declined: nothing spawns. Never stored.
          const launchCodex = async (resolvedProfileId: string | undefined) => {
            const snapshot = await accountsSnapshotWhenLoaded()
            if (disposed) return
            // WP2: Codex is off: no question about a sign-in for a launch main
            // refuses anyway. It goes straight to main, whose refusal the tab
            // then shows (a restored session asking first, then saying "not
            // confirmed", hid the real reason).
            // The session's own account still rides along (never an
            // acknowledgement): should main already have Codex on, the bound
            // session runs on its account, not the default.
            if (providerOffForLaunch('codex', snapshot)) {
              forgetSwitchOrigin(sessionId)
              startSpawn(resolvedProfileId, session?.providerAccountId ? { providerAccountId: session.providerAccountId } : {}, {})
              return
            }
            const plan = resolveLaunchAccount(snapshot, 'codex', session?.providerAccountId)
            // Used up by this launch whatever it turns out to need, so a
            // dialog's tick never lingers for a later one.
            const granted = consumeLaunchAcknowledgement(sessionId, plan.accountId ?? '')
            await runLaunchStep(resolvedProfileId, plan, launchStep(snapshot, plan, granted))
          }
          const runLaunchStep = async (resolvedProfileId: string | undefined, plan: LaunchAccountPlan, step: LaunchStep): Promise<void> => {
            const failure: LaunchFailureContext = plan.account ? { external: plan.account.external } : {}
            if (step.kind === 'spawn') { forgetSwitchOrigin(sessionId); startSpawn(resolvedProfileId, step.fields, failure); return }
            const acks = useLaunchAckStore.getState()
            // Already being asked (a torn-down view withdraws its question,
            // so this is a double run of the effect): this run starts nothing.
            if (acks.isPending(sessionId)) { settleOwnStart('no-spawn-here'); return }
            // A question asked without the account list goes stale when the
            // list arrives while it is up: re-resolve the launch then. Its
            // account may need no confirmation (start without asking), or it
            // may be one to ask about in its own words (ask that instead).
            let fresh: { plan: LaunchAccountPlan; step: LaunchStep } | null = null
            const unsubAccounts = step.question.unknown
              ? useProviderAccountsStore.subscribe((s) => {
                  if (fresh || !s.snapshot || !useLaunchAckStore.getState().isPending(sessionId)) return
                  const next = resolveLaunchAccount(s.snapshot, 'codex', session?.providerAccountId)
                  fresh = { plan: next, step: launchStep(s.snapshot, next, false) }
                  useLaunchAckStore.getState().withdraw(sessionId)
                })
              : () => {}
            // Asked yes or no, naming the account asked about (the confirm
            // draws its colour). Its Use another account answers No and
            // opens the Switch account list for the tab.
            let yes: boolean
            try {
              yes = await acks.request({ sessionId, sessionLabel: configLabel, ...step.question, accountId: plan.accountId })
            } finally {
              unsubAccounts()
            }
            if (disposed) return
            const replaced = fresh as { plan: LaunchAccountPlan; step: LaunchStep } | null
            if (replaced) { await runLaunchStep(resolvedProfileId, replaced.plan, replaced.step); return }
            const origin = switchOrigin(sessionId)
            forgetSwitchOrigin(sessionId)
            if (!yes && origin && origin.to === plan.accountId) {
              // P3.6 (VM finding V3; the owner's call pending, a Claude switch
              // never asks): the Switch account whose launch this is, not
              // confirmed, takes the tab back to the account it came from,
              // when that account can still launch (active, not blocked, of
              // this provider), else to the provider's default account; a
              // Restart starts it there.
              const snap = useProviderAccountsStore.getState().snapshot
              const usable = origin.from === undefined || !!snap?.accounts.some((a) => a.id === origin.from && a.providerId === provider && a.lifecycle === 'active' && a.operationalState !== 'blocked')
              const back = usable ? origin.from : undefined
              void persistSessionProviderAccount(sessionId, back)
              const shown = sessionProviderAccount({ provider, providerAccountId: back }, snap)
              const shownName = shown ? accountDisplayName(snap, shown) : null
              const line = usable
                ? `Not started: the launch was not confirmed, so the session is back on ${shownName ?? 'the account it was on'}. Restart the session to start it there.`
                : `Not started: the launch was not confirmed. The account the session was on can no longer be used, so it is on ${shownName ? `the default account, ${shownName},` : 'the default account'} now. Restart the session to start it there.`
              settleOwnStart('nothing-started', terminalNoteLine(line))
              return
            }
            if (!yes) {
              settleOwnStart('nothing-started', 'Not started: the launch was not confirmed. Restart the session to be asked again.')
              return
            }
            startSpawn(resolvedProfileId, step.fields, failure)
          }
          // Plan phase 4 fix round 2: a tab on another machine on a registry
          // account this computer starts no session on now (made inactive,
          // archived or blocked) starts nothing, saying so as a launch here
          // does; main refuses the same. Judged once the snapshot has arrived.
          // Not for a tab the helper may keep until it is ended (SSH
          // Persistent: machineTabMayAttach): its start may be an attach to
          // the session kept for it, which starts no CLI, so main decides.
          const launchOnMachineAccount = async (resolvedProfileId: string | undefined, account: LaunchAccountFields) => {
            const snapshot = await accountsSnapshotWhenLoaded()
            if (disposed) return
            const refusal = provider ? machineAccountLaunchRefusal(snapshot, provider, account.providerAccountId) : null
            if (refusal) { settleOwnStart('nothing-started', refusal); return }
            startSpawn(resolvedProfileId, account, {})
          }
          const doSpawn = (resolvedProfileId: string | undefined) => {
            if (provider === 'codex' && launchStepRunsHere({ shellOnly, isSsh: !!ssh })) { void launchCodex(resolvedProfileId); return }
            // 2.1.3-beta.25 plan phase 4: a tab on another machine of a provider
            // whose accounts sign in there as registry accounts (Codex) names
            // its account as such; main binds it to that account's own sign-in
            // there (a sign-in tab's too). With none, the machine's own sign-in.
            // Nothing of this computer's sign-in is resolved or confirmed for it.
            const onMachine = remoteSpawnAccount(session, provider, !!ssh)
            // A sign-in tab starts no session on the account: it is not judged.
            // Nor is a tab that may attach to a session kept for it (see above).
            if (onMachine.providerAccountId && !session?.remoteAccountSignIn && !machineTabMayAttach(session?.sshConfig)) { void launchOnMachineAccount(resolvedProfileId, onMachine); return }
            startSpawn(resolvedProfileId, onMachine, {})
          }
          // markSpawned only fires at the real spawn, so an unanswered/aborted
          // account gate leaves the session unspawned and re-gates on remount.
          const startSpawn = (resolvedProfileId: string | undefined, account: LaunchAccountFields, failure: LaunchFailureContext) => {
            const spawnToken = markSpawned(sessionId)
            // What main names the exit that ends this start by (utils/spawnExitHold.ts).
            const startMark = startMarkOf(spawnToken)
            // T8b (bug #5): app-relaunch ONLY. A restored session carries the
            // persisted exact-conversation target; pass it as `resume` so the
            // first spawn resumes THAT conversation (cwd-overridden in main).
            // In-session restart/switch leave `resume` undefined -- main
            // self-captures the live conversation. Consume the persisted target
            // after this spawn so a later in-session restart doesn't re-send a
            // stale relaunch uuid that would shadow main's self-capture.
            const resume =
              !shellOnly && !freshConversation && session?.resumeUuid && session?.resumeCwd
                ? { uuid: session.resumeUuid, cwd: session.resumeCwd }
                : undefined
            // L5.2: a launch that starts a new conversation
            // lets go of a restored tab's target for good: the user chose not
            // to carry that conversation on, so a refusal puts nothing back.
            if (freshConversation && (session?.resumeUuid || session?.resumeCwd)) updateSession(sessionId, { resumeUuid: undefined, resumeCwd: undefined })
            // Ask Conductor's opening question. Read off the session record for
            // the same reason `resume` is: it is one-shot launch state, not
            // configuration. Consumed immediately below so a later in-session
            // Restart (which re-runs this spawn) never re-submits it. Only ever
            // set on a local, non-shell session (the SSH path does not set
            // CCC_ASK_PROMPT). WP2 PR 4, P4.3: a Codex Ask session takes it too --
            // main carries it on argv after `--` on the direct route, or types it
            // through its submit primitive at Codex's first ready prompt.
            const askPrompt = !shellOnly ? session?.askPrompt : undefined
            // The Logs page's Start from this: the same one-shot text, opening a new conversation
            // (not a question): main keeps it for a session that is not Ask only under this flag.
            const startFrom = !!askPrompt && session?.startFrom === true
            if (askPrompt) updateSession(sessionId, { askPrompt: undefined, startFrom: undefined })
            // A transient tab's command (commandTerminal: an install the user
            // confirmed) runs once. Consumed the same way, so a Restart, which
            // re-runs this spawn from the store record, opens a plain shell.
            // A saved terminal-only config keeps its command: that one is
            // configuration, run on every launch by design.
            if (session?.transient && terminalOptions?.command !== undefined) {
              updateSession(sessionId, { terminalOptions: spentCommand(terminalOptions) })
            }
            if (resume) {
              updateSession(sessionId, { resumeUuid: undefined, resumeCwd: undefined })
              resumeNudgesLeft = 2
            } else if (useResumePicker && !shellOnly) {
              resumeNudgesLeft = 3
              resumeNudgeGated = true
            }
            // #242 tier 5: `reconnect` is computed here, not carried on the
            // `ssh` prop itself -- it reflects THIS session's own history
            // (sshReachedClaudeRunning, latched by the flow-state
            // subscription above), not anything the caller configured.
            // Merging it into a copy of `ssh` keeps that prop's shape a
            // pure reflection of the session's SAVED config.
            // 2.1.3-beta.20 section 5: a Switch Account on a helper tab
            // carries its conversation into this start, once (consumed
            // here, as askPrompt), so the CLI continues it on the new account.
            const carry = !!ssh && session?.carryConversation === true
            if (carry) updateSession(sessionId, { carryConversation: undefined })
            // Round 1 (MINOR-3): what this start carried is noted, so a start
            // main refuses for its account carries it again on the notice's
            // ways on (stores/hostAccountsStore).
            if (ssh) noteStartCarried(sessionId, carry, freshConversation)
            const sshWithReconnect = ssh ? { ...ssh, reconnect: !!session?.sshReachedClaudeRunning || carry } : ssh
            // #852: what a harness whose resumed conversation can keep rights of
            // its own asks of this start (Codex: Standard on Default, where the
            // app gave the tab full access), and what the record keeps of it,
            // written before the start is issued.
            const rightsOf = shellOnly ? undefined : tryGetRendererProvider(provider ?? DEFAULT_PROVIDER_ID)?.conversationRights
            const record = useSessionStore.getState().sessions.find((s) => s.id === sessionId) ?? session
            const rights = record ? rightsOf?.({ ...record, codexOptions }, useResumePicker) : undefined
            if (rights) updateSession(sessionId, rights.keep)
            // 2.1.3-beta.20 section 5: a sign-in tab (utils/hostSignIn.ts):
            // main runs the CLI's own sign-in for its account on that machine.
            const remoteAccountSignIn = ssh && session?.remoteAccountSignIn === true ? true as const : undefined
            // A sign-in tab on this computer (useAddAccount,
            // useReauthAccount): main starts Claude Code in it, so the user
            // only signs in, when it asks or with /login (utils/signInBanner.ts).
            const localAccountSignIn = !ssh && shellOnly === true && signInTabStartsClaude(session) ? true as const : undefined
            // 2.1.3-beta.6: a Terminal only tab or a partner terminal (no
            // session record of its own), which the session helper may carry.
            // The app's own sign-in and install or update tabs are not.
            const plainTerminal = shellOnly === true && !ssh && !session?.needsLogin && !session?.transient
            // 2.1.3-beta.32 (lane L15 review, MAJOR; the approved "Notices and
            // dialogs" mockup v1, its re-attaching): a start that attaches to
            // a kept session (a tab the session helper keeps, restored after
            // an app update or a quit, or one reconnecting) holds its last
            // screen back, saying nothing, until its first output; a Restart
            // the app runs itself stays Restarting (stores/tabLinkStore.ts).
            const reattaches = !!ssh && !shellOnly && (session?.remoteVia === 'helper' || sshWithReconnect?.reconnect === true)
            useTabLinkStore.getState().set(sessionId, linkAtStart(useTabLinkStore.getState().links[sessionId], reattaches))
            exitHold.begin()
            noteStartIssued(sessionId, spawnToken)
            // #848: the size the terminal has now (the window may have moved
            // while an account was asked about, and the tab been left: the rule
            // gives it its width first); the rule keeps what was sent.
            terminalSize.beforeStart(sessionId)
            const { cols, rows } = fitted
            terminalSize.spawned(sessionId, cols, rows)
            window.electronAPI.pty
              .spawn(sessionId, { cwd, cols, rows, ssh: sshWithReconnect, remoteVia: ssh && session?.remoteVia === 'helper' ? 'helper' : undefined, shellOnly, plainTerminal, ...(remoteAccountSignIn ? { remoteAccountSignIn } : {}), ...(localAccountSignIn ? { localAccountSignIn } : {}), elevated, terminalOptions, configId, configLabel, useResumePicker, ...(freshStart ? { freshConversation: freshStart } : {}), ...attachOnlyOption(attachOnlyMark, { keptOnMachine: !!ssh && session?.remoteVia === 'helper', shellOnly: !!shellOnly, signIn: !!remoteAccountSignIn || !!localAccountSignIn }), legacyVersion, effortLevel, permissionMode, extraArgs, disableAutoMemory, enableCodexReview, loggingEnabled, model, provider, codexOptions, profileId: resolvedProfileId, resume, askPrompt, ...(startFrom ? { startFrom: true } : {}), isAsk: session?.kind === 'ask', ...account, ...rights?.request, startMark })
              .then((result) => {
                endWaitingForCli(sessionId)
                const nothingStarted = !!result && typeof result === 'object' && result.started === false
                // WP2: main refused the launch because its provider is off
                // (provider-launch-gate.ts) -- a restored session, a Restart
                // or a new launch alike, since all of them spawn here. It is
                // said in this tab in main's own words, and the session is
                // kept: its exact-conversation restore target, consumed above,
                // goes back on the record, so a Restart once the provider is
                // on resumes the same conversation.
                const refusal = nothingStarted ? spawnRefusalOf(result) : null
                // P3.13 (round 1, M7): main refused a copy of a config that is not Multi
                // Spawn. If the screen says it is (a save that did not land), the toggle
                // is made the saved one, so the tab's words are true beside it.
                if (refusal?.code === 'already-running') void reconcileRefusedMultiSpawn(configId)
                if (refusal && resume && (!disposed || isCurrentSpawn(sessionId, spawnToken))) {
                  updateSession(sessionId, { resumeUuid: resume.uuid, resumeCwd: resume.cwd })
                }
                const endText = refusal ? refusedTabText(refusal) : CANCELLED_TEXT
                if (refusal && !disposed) setLaunchRefused(true)
                // A torn-down view settles nothing for a session a Restart
                // gave to its replacement (the store record, the spawn tracker
                // and the live PTY are the new view's). Only while this spawn
                // is still the session's current one -- the view was remounted
                // without a Restart and its replacement adopted this very
                // spawn -- does it report a start that ended with nothing.
                if (disposed) {
                  // The view that took the session over (a Restart's, or a
                  // partner-terminal restart's) reads whether this start has
                  // come back from the tab's record, not from this view.
                  if (!nothingStarted && isCurrentSpawn(sessionId, spawnToken)) { markLive(); noteStartAnswered(sessionId, spawnToken, true) }
                  if (nothingStarted) { noteStartAnswered(sessionId, spawnToken, false); endSpawnElsewhere(spawnToken, `\r\n\x1b[90m${endText}\x1b[0m`) }
                  return
                }
                // Lane L15: a start that started nothing attaches to nothing;
                // its screen is not held back for an output that never comes.
                if (nothingStarted) useTabLinkStore.getState().set(sessionId, null)
                // Lane V1 review (MINOR 1): from here this start's output counts.
                else noteStartAnswered(sessionId, spawnToken, true)
                // P3.6 (row 22): a respawn on another account (a Switch
                // account) whose conversation did not come along whole says
                // so once: main's reason, and what the launch did
                // (utils/launchNote). Outside the terminal, never in it (VM
                // finding V1): on Windows a new PTY's first frame (ConPTY's)
                // clears the screen, which erased a line written there.
                // Lane L19 recheck MINOR 2: in the tab's
                // toast, no longer a bar above the terminal that moved it
                // (sayStartNote). A terminal the app started again after the
                // session helper lost it says nothing here (lane L15, second
                // review round; the owner's rule, and the
                // approved mockup: until it has re-attached nothing is said,
                // and its Restart reads Restarting): only one lost again
                // within a minute speaks, as Disconnected (raiseDisconnected).
                const carried = !nothingStarted && result && typeof result === 'object' && 'carry' in result ? result.carry : undefined
                const startNote = carried ? terminalNoteLine(carryNote(carried, launchAccountName(account.providerAccountId))) : ''
                // S34: a start that left the
                // session's saved extra CLI arguments out says so once, in the
                // same place, in main's words (the lead and the rule's own
                // reason): on every machine, a drive path left out on a Mac
                // or Linux machine included, which the tab's mark cannot see
                // when the config does not name the machine's kind. The
                // owner's rule: a fallback says why on screen, not only in the
                // log. Beside another note of this start, each is its own
                // toast (a state and 1-3 words, #565), the second waiting its
                // turn behind the first.
                const leftOut = !nothingStarted && result && typeof result === 'object' && 'extraArgsLeftOut' in result && typeof result.extraArgsLeftOut === 'string'
                  ? terminalNoteLine(result.extraArgsLeftOut) : ''
                // 2.1.3-beta.44: a start the session helper did not take
                // says so here too: written into the terminal it would be
                // erased by the new terminal's first screen.
                const notHeld = !nothingStarted && result && typeof result === 'object' && 'notHeld' in result && typeof result.notHeld === 'string'
                  ? terminalNoteLine(result.notHeld) : ''
                if (startNote) sayStartNote(sessionId, startNote)
                if (leftOut) sayStartNote(sessionId, leftOut)
                if (notHeld) sayStartNote(sessionId, notHeld, true)
                // 2.1.3-beta.35: a start main
                // could not give its token files (the batch of owner-only
                // files failed) went without the app's hooks and tools: the
                // tab says so, a state and Restart.
                if (!nothingStarted && startedWithoutAppTools(result)) sayStartedWithoutAppTools(sessionId)
                // Settled with a PTY: an exit held meanwhile was the replaced
                // run's, and is dropped. Main starting nothing (a preparation
                // closed or swept meanwhile) ends the start here instead.
                if (!nothingStarted) markLive()
                // P3.8 round 3 (PB1): the preset this run launched with, as
                // main reports it, for the strip's mode pill.
                const launchedPreset = !nothingStarted && result && typeof result === 'object' && 'launched' in result
                  ? result.launched?.codexPreset : undefined
                // A launch that started nothing (refused, cancelled) has none.
                // #847: and the version of the CLI this run started, for the
                // strip's Model, Effort and mode. Main's answer says it for a
                // launch here, and leaves it out where none was read; a
                // machine's tab is told by its connection instead.
                const keptAtStart = !nothingStarted && result && typeof result === 'object' && 'keptAtStart' in result && result.keptAtStart === true
                const ranVersion = !nothingStarted && result && typeof result === 'object' && 'launched' in result ? result.launched?.cliVersion : undefined
                // #852: a session that was kept launched nothing, so the tab keeps
                // the preset, and the version, it had for that run.
                if (provider === 'codex' && !shellOnly && !keptAtStart) updateSession(sessionId, { launchedCodexPreset: nothingStarted ? undefined : launchedPreset, ...(nothingStarted || !ssh ? { launchedCliVersion: ranVersion } : {}) })
                // #877: a kept session launched nothing, so no resume replay is to be settled: it is not nudged to draw again.
                if (keptAtStart) {
                  resumeNudgesLeft = 0
                  if (resumeNudgeTimer) { clearTimeout(resumeNudgeTimer); resumeNudgeTimer = null }
                }
                // #877: a session that runs on (kept here over an update, or kept on its machine) has its card as it was to come.
                if (!nothingStarted && (keptAtStart || reattaches)) markTakenOver(sessionId)
                settleOwnStart(nothingStarted ? 'nothing-started' : 'started', nothingStarted ? endText : undefined)
              }, (err: unknown) => {
                endWaitingForCli(sessionId)
                // BUG-2: spawn was fire-and-forget, so a main-process throw (e.g.
                // "Codex CLI not found on PATH") became a silent unhandled
                // rejection + blank terminal. Surface the real cause in-terminal,
                // a refused Codex launch in plain words (utils/launchAccount).
                const codex = providerView(useProviderAccountsStore.getState().snapshot, 'codex')
                const line = `\r\n\x1b[31m${describeLaunchFailure(err, { ...failure, version: codex?.version, compatibility: codex?.compatibility })}\x1b[0m`
                // Same rule as above for a torn-down view.
                if (disposed) { noteStartAnswered(sessionId, spawnToken, false); endSpawnElsewhere(spawnToken, line); return }
                console.error('[TerminalView] pty.spawn failed', err)
                hiddenOutput?.drain()
                // Lane L15, second review round (MINOR): this start's link was
                // set before the spawn (attaching, or restarting after the
                // app's own Restart), and only an output or a start that
                // started nothing clears it; none comes of a spawn that threw,
                // so the failure line would sit in a held-back screen.
                useTabLinkStore.getState().set(sessionId, null)
                writeAppLine(line)
                markNeverStarted()
                // No PTY came of this spawn: an exit held meanwhile ends the
                // session as it did before the hold (a refused launch that
                // replaced a live run ends that run). The failure is written.
                startFailed = true
                settleOwnStart('no-spawn-here', null)
              })
          }
          // Pre-spawn account gate: on a session's first spawn this run, ask which
          // account to launch under (multi-account on + >=1 profile), unless a
          // restart/switch already predetermined it. FAIL-OPEN: any error spawns
          // with the session's saved account so a session never gets stuck.
          const profilesCount = useAccountProfilesStore.getState().profiles.length
          // Only provider sessions that actually authenticate are eligible. Skip
          // shell-only panes -- the partner terminal (its sessionId has no store
          // record), user "shell only" sessions, and the add-account login shell
          // (which already carries an explicit profileId) -- and skip when there
          // is no real session record.
          // BUG-1: account isolation is Claude-only (Codex auth lives in
          // ~/.codex, not profile-scoped), so the picker must never fire for a
          // Codex launch even when >=2 Claude account profiles exist.
          const ask = (eligible: boolean, only?: readonly string[]) => {
            // Consume the predetermined flag only for eligible sessions so a
            // restart/switch re-spawn skips the gate and uses its chosen account.
            const predetermined = eligible && gate.consumePredetermined(sessionId)
            // WP2: not while Claude Code is off either: no account question for
            // a launch main refuses anyway; its refusal says why in the tab.
            const needGate = eligible && !predetermined && !providerOffForLaunch('claude', useProviderAccountsStore.getState().snapshot)
            if (!needGate) {
              doSpawn(session?.profileId)
            } else {
              // O9: the picker names the session by its work name when it has
              // one (the same rule as configLabel above), so the sessions of one
              // config can be told apart when several resume together.
              gate
                .requestChoice(sessionId, session?.customName?.trim() || session?.label || '', session?.profileId, only)
                .then((chosen) => {
                  // Not now (#820), a resumed session's third answer: nothing
                  // starts. No spawn, so nothing of the session is spent: the
                  // restore target (resumeUuid, resumeCwd) stays on its record
                  // for the next start, which asks again, and so does the
                  // account it was saved with. The tab reads Not started through
                  // the one function that says it (settleOwnStart). A view torn
                  // down while the dialog was open ends the start for the view
                  // that took the tab over (endStartElsewhere), and the mark the
                  // store set with the answer stops a later mount asking again.
                  if (chosen === GATE_NOT_NOW) {
                    if (!disposed) settleOwnStart('nothing-started', NOT_NOW_LINE)
                    else endStartElsewhere(`\r\n\x1b[90m${NOT_NOW_LINE}\x1b[0m`)
                    return
                  }
                  if (chosen === GATE_CANCELLED) {
                    // Cancelled is a NEW tab's Cancel and nothing else: the
                    // store answers a cancel of a RESTORED session as Not now
                    // (above; #446, a session the user chose to restore is never
                    // thrown away, nor started on an answer nobody gave), so
                    // this branch is only ever a brand-new tab, discarded (its
                    // browser profile goes with it — a no-op for a pane that
                    // never opened, #371).
                    forgetSessionBrowserProfile(sessionId)
                    useSessionStore.getState().removeSession(sessionId)
                    return
                  }
                  // Persist the chosen account eagerly so a crash can't lose it
                  // (the gate pre-selects session.profileId on the next launch).
                  // O9: a RESUMED session confirmed on its own account (its pin,
                  // or the primary it ran on with no pin) is not a new choice:
                  // pin the session only and leave the global "Most recent"
                  // account alone, or after a multi-session resume it would
                  // just name the last session answered.
                  const confirmedOwn = gate.wasRestored(sessionId) && !!chosen
                    && chosen === resumedSessionOwnAccount(session?.profileId, useAccountProfilesStore.getState().profiles).id
                  void persistLastUsedAccount(sessionId, chosen, { recordMostRecent: !confirmedOwn })
                  if (!disposed) {
                    doSpawn(chosen)
                  } else {
                    // View unmounted while the gate was open: the choice is saved,
                    // so the remount spawns it without re-prompting.
                    gate.markPredetermined(sessionId)
                  }
                })
                .catch(() => doSpawn(session?.profileId))
            }
          }
          // 2.1.3-beta.44: a new tab on a machine asks between the accounts signed in or ticked there. Not a restored one, or one
          // that has started there before (it attaches to what it runs), nor a sign-in tab.
          const isSsh = !!session?.sshConfig
          const onMachine = isSsh && !shellOnly && !session.remoteAccountSignIn && session.remoteVia === undefined && !gate.wasRestored(sessionId)
          if (!onMachine) ask(shouldGateAccountChoice({ shellOnly, hasSession: !!session, profileCount: profilesCount, provider, isSsh }))
          else void machineStart(session).catch((): MachineStart => ({ accounts: [] })).then(({ accounts, by }) => {
            if (disposed) return
            // One account may start there and nothing was chosen: the tab starts on it. It stays on the tab as a chosen one does,
            // but it is no choice of the person's, so it is not the Most recent account.
            if (by && !session.profileId && !providerOffForLaunch('claude', useProviderAccountsStore.getState().snapshot) && !gate.consumePredetermined(sessionId)) {
              void persistLastUsedAccount(sessionId, by, { recordMostRecent: false })
              doSpawn(by)
              return
            }
            ask(shouldGateAccountChoice({ shellOnly, hasSession: true, profileCount: profilesCount, provider, isSsh: true, machineAccounts: accounts.length }), accounts)
          })
        } else if (exitHold.state === 'pending') {
          // Something else started this session's PTY between the mount and
          // now: this view spawns nothing, so it stops holding exits. One it
          // holds from before that start is the replaced run's.
          const replaced = exitHold.heldMark !== undefined && isEarlierStartExit(exitHold.heldMark, currentSpawnToken(sessionId))
          settleOwnStart(replaced ? 'started' : 'no-spawn-here')
        }
      }

      // Wait for custom fonts, then fit + spawn. document.fonts.ready resolves
      // immediately if all fonts are already loaded, so no delay for subsequent sessions.
      // #313: capped like the font wait before initTerminal, so a font load
      // that never ends cannot leave the session without its fit and PTY. The
      // cleanup cancels it, so a torn-down view leaves no cap timer behind.
      cancelFontWait = onFontsReady(document.fonts, () => {
        // One more frame to let the browser apply the font to the terminal element
        requestAnimationFrame(fitAndSpawn)
      })

      // Forward xterm keyboard input to PTY. User typing also resets the
      // attention-acked flag — we treat keystrokes as "user is kicking off
      // new work", so when Claude next hits a prompt we should re-surface
      // it if they've tabbed away by then.
      term.onData((data) => {
        // #406: focus in/out + cursor/mouse reports arrive via onData too. Only a real
        // keystroke/paste should un-ack the attention pulse, else leaving a session
        // re-arms the pulse without the user typing anything.
        // Shell-only sessions have no Claude hooks, so the attention flasher still
        // comes from PTY output; un-ack on real keystrokes. Provider sessions use
        // the hook-driven attention source (attention-source.ts) instead.
        if (shellOnly && !isControlReportOnly(data)) attentionAckedRef.current = false
        // Focus-report chunks (RC8): the TUI answers \x1b[I / \x1b[O with a
        // small redraw. Grace the working pill so a session click/switch does
        // not flash it — the exact-match twin of the main process's sleep-moon
        // grace in writePty. Everything else is the user's own (keys, a paste,
        // a mouse report): its echo does not start the pill either (#860).
        if (data === '\x1b[I' || data === '\x1b[O') noteActivityGrace(sessionId)
        else noteUserInput(sessionId)
        // #85: a tmux copy-mode (the scrollback view the wheel opens) EATS
        // keystrokes -- scroll up, type, and the text drives the scrollback
        // viewer instead of reaching claude. Any real input therefore leaves
        // copy-mode first. Control reports (focus in/out, cursor position) are
        // not input and must not: they arrive while the user is still reading
        // scrollback and would yank the view back to the bottom.
        if (!isControlReportOnly(data)) {
          // A key or a paste goes to the program and brings the live view back.
          earlier?.close()
          const leaveCopyMode = tmuxWheelRef.current.exitPrefixForInput()
          if (leaveCopyMode) window.electronAPI.pty.write(sessionId, leaveCopyMode)
        }
        window.electronAPI.pty.write(sessionId, data)
      })

      container.addEventListener('mouseup', () => {
        setTimeout(() => term?.focus(), 0)
      })

      // Debounced parsing of context/cost/attention from PTY output: a
      // terminal tab's only (beta.33 lane S1; the data handler below says why).
      let contextBuffer = ''
      const CONTEXT_BUFFER_MAX = 2000

      function scheduleParse() {
        if (parseTimer) return
        parseTimer = setTimeout(() => {
          parseTimer = null
          const data = pendingParseData
          pendingParseData = ''
          if (!data) return

          const stripped = stripTerminalControls(data)

          contextBuffer += stripped
          if (contextBuffer.length > CONTEXT_BUFFER_MAX) {
            contextBuffer = contextBuffer.slice(-CONTEXT_BUFFER_MAX)
          }

          // A context-shaped figure in the text only triggers the
          // cost and limit parse below. It sets NO context share: the status
          // line is the only writer of the context meter
          // (terminal/contextPercent.ts), and a terminal tab shows none. This
          // parse runs for a terminal tab only (the gate in the data handler
          // below). terminalTextIsStatusSource stays the one reader of whose
          // text may set cost, 5h and 7d, so a gate that is widened later
          // cannot let an agent session's conversation set them.
          const contextReading = readContextPercent(contextBuffer)
          if (contextReading) {
            if (terminalTextIsStatusSource({ shellOnly })) {
              const updates: Record<string, any> = {}

              const costMatch = contextBuffer.match(/\$(\d+(?:\.\d+)?)/)
              if (costMatch) updates.costUsd = parseFloat(costMatch[1])
              const rl5hMatch = contextBuffer.match(/5h[:\s]*(\d+)%/)
              if (rl5hMatch) updates.rateLimitCurrent = parseInt(rl5hMatch[1])
              const rl7dMatch = contextBuffer.match(/7d[:\s]*(\d+)%/)
              if (rl7dMatch) updates.rateLimitWeekly = parseInt(rl7dMatch[1])

              if (Object.keys(updates).length > 0) {
                updateSession(sessionId, updates)
              }
            }
            contextBuffer = ''
          }

          // Attention detection. Ack is reset by user keystrokes (above)
          // — NOT by output. Previously any burst with >2 visible chars
          // reset ack, which meant Claude Code's spinner animation
          // (`✢ Mulling…` frames) kept wiping the ack while the user was
          // on a different tab, so the pulsing came back every time they
          // left even though nothing had actually changed. Tying the
          // reset to user input instead matches the user's mental model:
          // "I've seen this prompt; don't tell me again until I've
          // started a new task."
          if (attentionTimerRef.current) clearTimeout(attentionTimerRef.current)
          const promptPattern = /[❯$#>]\s*$|\(y\/n\)\s*$|\?\s*$|Do you want|Yes\/No|Accept\?|approve/i
          if (promptPattern.test(stripped.trim()) && !attentionAckedRef.current) {
            attentionTimerRef.current = setTimeout(() => {
              attentionTimerRef.current = null
              // needsAttention: only for inactive tabs (controls tab notification dot)
              const state = useSessionStore.getState()
              if (state.activeSessionId !== sessionId) {
                updateSession(sessionId, { needsAttention: true })
              }
            }, 2000)
          }
        }, 250)
      }

      // --- Scroll state management ---
      // The scrolled-up state shows the Live (scroll to bottom) button and
      // paces #273's repaints; where output goes is decided from the live
      // view before each write (decideFollow, #73), not from it. It is set
      // once a scroll has settled: onScroll also fires during term.write and
      // a resize, and a move that passes through must not show the button.
      const updateScrollState = (scrolledUp: boolean) => {
        isScrolledUpRef.current = scrolledUp
        setIsScrolledUp(scrolledUp)
      }

      // After a scroll settles, check viewport position
      const checkScrollSoon = () => {
        if (refreshTimer) clearTimeout(refreshTimer)
        refreshTimer = setTimeout(() => {
          refreshTimer = null
          if (!term) return
          try {
            const buf = term.buffer.active
            const atBottom = buf.viewportY >= buf.baseY
            if (atBottom) {
              updateScrollState(false)
            } else {
              updateScrollState(true)
              // Fix scroll corruption by refreshing viewport
              term.refresh(0, term.rows - 1)
            }
          } catch { /* terminal may be disposed */ }
        }, 80)
      }

      handleWheel = () => {
        if (!term) return
        // #273: record the scroll and bust any stale glyphs now. Normal buffer
        // only — the alternate screen (TUI apps) owns its own repaints.
        // xterm 6 stops each wheel event it moves the view
        // with, so this hears a wheel only where the view cannot move (at the
        // top of the scrollback or at the bottom).
        lastWheelAt = Date.now()
        if (term.buffer.active.type !== 'alternate') repainter?.schedule()
        checkScrollSoon()
      }
      container.addEventListener('wheel', handleWheel)

      // Every scroll (wheel, scroll bar, keyboard) moves
      // the view through onScroll. A view left above the bottom is checked
      // once it has settled; at the bottom (output following) nothing is
      // armed. Back at the bottom, the button goes at once.
      term.onScroll(() => {
        if (disposed || !term) return
        try {
          const buf = term.buffer.active
          const atBottom = buf.viewportY >= buf.baseY
          if (isScrolledUpRef.current) {
            if (atBottom) updateScrollState(false)
          } else if (!atBottom) {
            checkScrollSoon()
          }
        } catch { /* terminal may be disposed */ }
      })

      // Receive PTY output. Pass through with minimal mutation —
      // Claude Code's TUI in alternate-screen mode (CLAUDE_CODE_NO_FLICKER=1)
      // handles its own cursor visibility / repaint; xterm renders
      // faithfully on top of ConPTY. The narrow stripCursorSequences
      // call still fights cursor blink and DECSCUSR styles that would
      // override our settings, but no longer touches reverse video,
      // backgrounds, or spinner glyphs.
      //
      // writeOutput is the write path for one piece of
      // output: the follow decision, the write and the repaint scheduling. The
      // visible terminal calls it for every chunk; a hidden one once per batch
      // (hiddenOutputQueue), passing `parsed` for xterm's write callback.
      // Byte counts, the resume nudge's timing and the output parse below
      // still see every chunk as it arrives. `asIs`: a held terminal's
      // replay, never the console's answer to a size (consoleRepaint).
      const writeOutput = (filtered: string, parsed?: () => void, asIs = false): void => {
        // Sticky-bottom follow (issue #73): sample the LIVE viewport position
        // BEFORE this chunk lays out and decide from THAT — not from the
        // scrolled-up latch, which is set only once a scroll has settled (and
        // before #73 only by the wheel, which scrollbar-thumb drags and
        // keyboard scrolling never touched, so live output kept yanking the
        // viewport back down).
        // Each write runs atomically, so viewportY is the user's current
        // position. Keeps the scrolled-up latch (the scroll-to-bottom button)
        // in sync with where the user actually is, every write.
        const preWriteBuf = term?.buffer.active
        const follow = decideFollow({
          viewportY: preWriteBuf?.viewportY ?? 0,
          baseY: preWriteBuf?.baseY ?? 0,
        })

        if (consoleRepaint) consoleRepaint.write(filtered, parsed, asIs)
        else if (term) term.write(filtered, parsed)
        else parsed?.()

        if (follow.scrollToBottom) term?.scrollToBottom()
        if (follow.scrolledUp !== isScrolledUpRef.current) updateScrollState(follow.scrolledUp)

        // #273: streaming output is when stale WebGL glyphs accumulate — at the
        // bottom with no scroll too (follow-up: a slicer's stderr ghosted and
        // stayed ghosted). Every normal-buffer chunk repaints, paced 4/sec while
        // scrolled up / wheel-active and 1/sec for steady at-bottom streaming,
        // and one settle repaint clears the last chunk's ghost once the stream
        // goes quiet. The repainter skips the refresh when WebGL isn't active.
        //
        // beta.14: only the scrolled-up / wheel-active case rebuilds the glyph
        // ATLAS. At-bottom streaming gets a refresh-only repaint, because Claude
        // Code renders in the normal buffer, so a rebuild-per-chunk ran for the
        // entire life of every session — continuous flashing and frames drawn
        // against a half-rebuilt atlas (the beta.13 regression).
        if (term && repainter) {
          const repaintState = {
            alternateBuffer: term.buffer.active.type === 'alternate',
            scrolledUp: isScrolledUpRef.current,
            msSinceWheel: Date.now() - lastWheelAt,
            wheelActiveMs: WHEEL_ACTIVE_MS,
          }
          const strong = shouldRepaintOnOutput(repaintState)
          if (strong || shouldSoftRepaintOnOutput(repaintState)) {
            const paceMs = outputRepaintIntervalMs(repaintState)
            repainter.schedule(paceMs, strong)
            // Settle at the SAME pace: a between-chunks settle on a steady
            // at-bottom stream must not repaint faster than the stream (it would
            // defeat the 1/sec bound); when output truly stops it still clears
            // the final ghost within one interval.
            repainter.settle(undefined, paceMs, strong)
            // ...and one STRONG rebuild once output actually stops. The atlas
            // goes stale on its own (#273: new glyph variety in the stream is
            // enough), and only a rebuild fixes it — which is why a window
            // resize clears it by hand. Doing it in the GAP means the user never
            // has to: nothing is moving, so it is not competing with a stream of
            // new frames, and the text they are about to read is corrected.
            repainter.settleStrong()
            // ...and a backstop, because settleStrong is DEBOUNCED: a stream
            // that never leaves an 800ms gap pushes it out indefinitely, so the
            // atlas stays stale for the whole length of a long build log or
            // Claude Code response and the mouse wheel is the only way out.
            // This only fires once the atlas has been stale that long anyway.
            repainter.strongIfStale()
          }
        }
      }
      // The active session's own terminal is never batched, even under
      // another pane (the partner, logs, browser or canvas): the status strip
      // and command bar act on that session and read its screen. A partner
      // terminal's id is never the active session's, so it is batched when
      // covered.
      hiddenOutput = createHiddenOutputQueue({
        write: writeOutput,
        // #848: xterm's word that it has parsed what it was given, without
        // the follow and repaint work of output.
        mark: (parsed) => {
          if (consoleRepaint) consoleRepaint.write('', parsed)
          else if (term) term.write('', parsed)
          else parsed()
        },
        isVisible: () => isActiveRef.current || useSessionStore.getState().activeSessionId === sessionId,
      })
      hiddenOutputRef.current = hiddenOutput

      // The replay, written with the terminal at its holder's size, the size
      // its console's output was made for; then the rule's size, which main is
      // told even when it is the size last sent: main sends the holder nothing
      // until it hears it. Anything queued goes first, and output after it is
      // written after it.
      const writeAtHolderSize = (filtered: string, at: ReplayAtHolderSize): void => {
        terminalSize.drawAt(sessionId, at, (parsed) => {
          hiddenOutput?.noteWrite()
          writeOutput(filtered, parsed, true)
        })
      }
      unsubReplayAt = window.electronAPI.pty.onReplayAtHolderSize?.(sessionId, (notice) => { replayAt = readReplayAtHolderSize(notice) }) ?? null

      unsubData = window.electronAPI.pty.onData(sessionId, (data) => {
        const filtered = shellOnly ? data : stripCursorSequences(data)
        bytesReceived += data.length

        // The notice names this chunk only: the next one, of its length.
        const at = replayAt
        replayAt = null
        if (at && at.length === data.length) {
          // #877: a screen written at its holder's size is a session taken over: nothing was launched, so no resume replay is to be settled.
          resumeNudgesLeft = 0
          writeAtHolderSize(filtered, at)
        } else hiddenOutput?.push(filtered)
        earlier?.output(data, at && at.length === data.length ? at : null)

        // Post-resume settle nudge: every chunk re-arms the timer; it fires only
        // once a burst has gone quiet for 600ms, and only while shots remain.
        // Suppressed right after our own nudge so its repaint can't chain-fire
        // the next shot. See the declaration comment for the full picture.
        if (resumeNudgesLeft > 0 && Date.now() >= resumeNudgeSuppressUntil) {
          resumeNudgeBurstBytes += data.length
          if (resumeNudgeTimer) clearTimeout(resumeNudgeTimer)
          resumeNudgeTimer = setTimeout(() => {
            resumeNudgeTimer = null
            if (disposed || !term || resumeNudgesLeft <= 0) return
            const burst = resumeNudgeBurstBytes
            resumeNudgeBurstBytes = 0
            // Picker sessions settle repeatedly before the replay (UI paint,
            // arrow-key echo) — only a replay-sized burst is worth a shot. 32KB
            // is far above a one-screen repaint and far below any real replay;
            // a tiny transcript may slip under it, but tiny replays are also the
            // least corruption-prone.
            if (resumeNudgeGated && burst < 32_768) return
            // The replay a hidden terminal has queued goes
            // in before the nudge makes the CLI redraw at the new geometry.
            hiddenOutput?.flush()
            resumeNudgesLeft -= 1
            resumeNudgeSuppressUntil = Date.now() + 1500
            const c = term.cols, r = term.rows
            if (c > 0 && r > 2) {
              resumeNudgeShrunk = true
              consoleRepaint?.noteResize(); earlier?.noteResize()
              terminalSize.send(sessionId, c, r - 1, true)
              resumeNudgeRestoreTimer = setTimeout(() => {
                resumeNudgeRestoreTimer = null
                resumeNudgeShrunk = false
                if (disposed || !term) return
                // Re-read geometry AT FIRE TIME: a real user resize can land inside
                // the 60ms shrink window, and restoring the stale capture would
                // stomp it — PTY and xterm would disagree until the next resize.
                const c2 = term.cols, r2 = term.rows
                consoleRepaint?.noteResize(); earlier?.noteResize()
                terminalSize.send(sessionId, c2, r2)
                try { term.refresh(0, r2 - 1) } catch { /* disposed mid-nudge */ }
                reportIntegrity()
              }, 60)
            }
          }, 600)
        }

        reportIntegrity()
        // beta.33 lane S1: only a terminal tab's output is read as text
        // (scheduleParse). Each thing that parse sets is a terminal tab's
        // alone: its cost, 5h and 7d figures (terminalTextIsStatusSource) and
        // its attention dot's prompt timer. For an agent session it set
        // nothing and armed no timer (an agent's status line and hooks carry
        // those), so its output is not buffered and parsed any more.
        // `shellOnly` is this mount's, as everywhere in this effect.
        if (shellOnly) {
          pendingParseData += data
          scheduleParse()
        }
      })

      // Whether THIS view will start the session's PTY, decided as it starts
      // listening: a view that remounts onto a PTY that is already running
      // acts on every exit, bar one of a start that a later one has taken over;
      // one that is about to spawn holds exits until its own start settles
      // (utils/spawnExitHold.ts).
      exitHold = createSpawnExitHold(!hasSpawned(sessionId))
      // A start this view adopted (remounted without a Restart) that the torn-
      // down view saw end with nothing started: say it here, and end the session.
      unsubSpawnEnd = listenForSpawnEnd(sessionId, (line) => {
        adoptedStartEnded = true
        startCameToNothing = true
        hiddenOutput?.drain()
        if (line) writeAppLine(line)
        markExited(null)
      })
      // A Plan mode launch of a harness with no launch flag for it: main types
      // its command at the first ready prompt, here and on another machine, and
      // says here when it could not; the note above the terminal says so, and
      // that the session started read-only. Listened to from the view's start,
      // so a note never comes before it; main sends it only for such a launch.
      if (!shellOnly && typeof window.electronAPI.pty.onPlanModeNote === 'function') {
        unsubPlanNote = window.electronAPI.pty.onPlanModeNote(sessionId, (why) => {
          if (!disposed) sayStartNote(sessionId, planModeNote(why))
        })
      }
      // 2.1.3-beta.30: an SSH tab whose start started nothing says why in
      // its toast, outside its buffer (a tmux screen or a CLI's first frame
      // would hide a line written into it). Main sends it with the start's
      // answer, so this listens from the view's start. Each is its reason
      // key's state and action (lib/routeStateToast.ts), the sentence on the
      // toast's title (2.1.3-beta.38, the remote cutover, ADR-046; the older
      // usual-path start it also named was deleted in 2.1.3-beta.40).
      // 2.1.3-beta.44: every terminal listens, a terminal-only one too, for a
      // start the session helper did not take whose answer had already gone.
      if (typeof window.electronAPI.pty.onUsualPathNote === 'function') {
        unsubUsualPathNote = window.electronAPI.pty.onUsualPathNote(sessionId, (note) => {
          if (disposed) return
          if (note.startsWith(NOT_HELD_LEAD)) { sayStartNote(sessionId, note, true); return }
          // A terminal-only tab on this computer is told nothing else here.
          if (shellOnly && !ssh) return
          // A tab is told two things on this channel in exact words (main: start-notes.ts): the conversation it was asked to resume is nowhere (two words: whether the resume list can start; a tab on this computer from providers/claude/local-launch.ts, a tab on a machine since 2.1.3-beta.42 from remote-helper/index.ts), or it started without its opening text (a tab on this computer). Any other text on a tab on this computer is no note.
          const word = readResumeNotFoundNote(note)
          if (word) { sayConversationNotFound(sessionId, word); return }
          // 2.1.3-beta.45: the start waits for the check of its assistant's program.
          if (note === CLI_CHECK_WAITING_NOTE) { sayWaitingForCli(sessionId); return }
          if (!ssh) {
            if (note === OPENING_TEXT_NOT_SENT_NOTE) sayStartNote(sessionId, TOAST_WORDS.textRefused)
            return
          }
          // 2.1.3-beta.42 (lane REACH41, PR 1): a route note for a reason that
          // started nothing (not one of a tab that started, under tmux) is a
          // refusal, for the tab's own header dot; a partner terminal's is not
          // its tab's.
          const routed = routeNoteFrom(note)
          if (routed && !routeNoteOfStartedTab(routed.reason) && parentOfPartnerPtyId(sessionId) === null) useTabLinkStore.getState().noteNothing(sessionId, 'refused')
          if (!sayRouteNote(sessionId, note)) sayStartNote(sessionId, note)
        })
      }
      unsubExit = window.electronAPI.pty.onExit(sessionId, (exitCode, startMark) => {
        // Once this view is done starting, not this tab's end: any exit after a start that came to nothing, and one of a
        // start a later one has taken over, however late it is told (public issue 908). A spawn that failed keeps the old
        // way: the end of the run it replaced ends the tab.
        const holding = exitHold.state === 'pending' || exitHold.state === 'in-flight'
        const current = startMark === undefined ? undefined : currentSpawnToken(sessionId)
        if (!holding && (startCameToNothing || (!startFailed && isEarlierStartExit(startMark, current)))) return
        // What was decided when this terminal was lost
        // (utils/heldTerminalLost.ts), read at its exit whether this view
        // holds or drops the exit, so it never reaches a later one.
        const lost = takeLostExit(sessionId)
        if (!exitHold.exit(exitCode, startMark, current)) return
        // Starting again on its own: no line (its new view shows a note), and
        // the spawn tracker stays for that Restart's own kill.
        // Lane L15 review (MAJOR; the mockup's Restarting): the app starts it
        // again itself, so its screen is held back further until the new
        // start's first output (stores/tabLinkStore.ts linkAtStart keeps it).
        if (lost?.restarting) { useTabLinkStore.getState().set(sessionId, 'restarting'); markExited(null, true); return }
        // Lane V1 review (MINOR 2): the Restart button takes no press while its
        // tab restarts, so a start whose process ended before it said anything
        // must not leave the tab Restarting: nothing more will come to end it.
        if (useTabLinkStore.getState().links[sessionId] === 'restarting') useTabLinkStore.getState().set(sessionId, null)
        // Lost again within a minute, so nothing starts.
        // 2.1.3-beta.32, lane L19: the tab's toast says
        // Disconnected, with Reconnect (the tab's own Restart of this
        // terminal, as the start after its first loss was), until a Restart
        // of the tab resolves it; its Copy line is the words the terminal's
        // last line says.
        if (lost && !disposed) {
          // The start notes of the run that ended are over.
          usePasteHintStore.getState().resolve(parentOfPartnerPtyId(sessionId) ?? sessionId, startNoteOrigin(sessionId))
          raiseDisconnected(sessionId, lost.note)
        }
        // 2.1.3-beta.40 (issue 805): the exit of a tab on another machine that is
        // Disconnected (its re-attach gave up, utils/keptLink.ts) adds no line, whatever
        // its code: main's own line before it says what happened and names Reconnect.
        markExited(lost ? lost.line : keptLinkEndsExit(sessionId) ? null : processExitLine(exitCode))
      })

      // 2.1.3-beta.37 lane TFONT: a committed terminal font change reaches
      // this open terminal, a local, SSH or helper tab's alike (main routes
      // the size). The options that changed are set on the live terminal, then
      // the rule fits the one on screen ONCE, and tells main ONE size when the
      // fit changed it (terminalSize.refit). The terminal is kept, so its scrollback and its
      // cursor are: xterm measures and redraws at the new cell on the option
      // set itself, and its WebGL renderer takes the new font's glyph atlas
      // from its cache then; nothing clears the shared atlas
      // (terminal/liveTerminalFont.ts says why).
      // - Commits closer together than FONT_APPLY_SETTLE_MS (a quick drag
      //   that commits each step) are applied once, at the last value;
      //   commits further apart each get their own fit.
      // - A face not loaded yet is waited for first, capped, as a new
      //   terminal waits for its face (the capped font wait), so the cell measure and the
      //   glyph atlas see the real font.
      // - A pane with no size (a hidden tab) takes the options and sends no
      //   size: the rule gives it the new width after the one on screen, and
      //   its rows when it is shown. A terminal before its first fit only takes
      //   the options: that fit measures the new cell, and the PTY starts at
      //   its size.
      const applyFontNow = (): void => {
        cancelLiveFontWait = null
        if (disposed || !term) return
        const next = terminalLiveFontOptions(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS)
        if (!setTerminalFontOptions(term.options as unknown as Record<string, unknown>, next)) return
        // The earlier lines on view take the same font.
        const over = overTerm()
        if (over) setTerminalFontOptions(over.options as unknown as Record<string, unknown>, next)
        // xterm resized its canvases for the new cell: the caret stays hidden.
        hideClaudeCursorLayer()
        terminalSize.refit(sessionId)
        readerPaneRef.current?.place()
        earlierSaidRef.current?.()
      }
      applyFontRef.current = () => {
        if (disposed) return
        if (fontSettleTimer) clearTimeout(fontSettleTimer)
        cancelLiveFontWait?.()
        cancelLiveFontWait = null
        fontSettleTimer = setTimeout(() => {
          fontSettleTimer = null
          if (disposed) return
          const specs = terminalFontSpecs(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS)
          if (terminalFontReady(document.fonts, specs)) applyFontNow()
          else cancelLiveFontWait = waitForTerminalFont(document.fonts, specs, applyFontNow)
        }, FONT_APPLY_SETTLE_MS)
      }

      // Clipboard keybindings (copy + paste). The wiring lives in
      // terminalKeybindings.ts so the event-phase registration is unit-testable —
      // the #145 bug was a bubble-phase listener that xterm beat to the keystroke,
      // and no predicate test could see it (#154).
      //
      // `isActive` is passed as a THUNK, not a value: this effect keys on session
      // identity, so a captured boolean would go stale on tab switches, and the
      // listener is on `document`, shared by every mounted TerminalView.
      disposeKeybindings = installTerminalKeybindings({
        term: {
          // D53: smart copy, from the terminal on view, as on every copy path.
          getSelection: () => {
            const t = overTerm() ?? term
            return t ? copySelection(t, copyWrapOf(shellOnly, provider)) : ''
          },
          paste: (text) => { term?.paste(text); markTextPaste(text) },
          clearSelection: () => (overTerm() ?? term)?.clearSelection(),
        },
        isActive: () => isActiveRef.current,
        // Main-process clipboard read: focus-independent and retried for Windows
        // delayed-render, with the renderer API as a fallback if IPC is unavailable.
        readText: readClipboardText,
        writeText: (text) => navigator.clipboard.writeText(text),
        // Never fail silently — a silent no-op is what let #145 go unnoticed.
        onNothingToPaste: () => {
          usePasteHintStore.getState().show(sessionId, 'Nothing to paste — clipboard has no text')
        },
        // ADR-032: Alt+V, and Ctrl+V with no text, in a session whose CLI
        // takes the image paste, go to main as one press (utils/imagePaste.ts).
        imagePaste: {
          isImageChord: (e) => matchesImagePasteShortcut(e, { ...DEFAULT_SHORTCUTS, ...(useSettingsStore.getState().settings.keyboardShortcuts || {}) }.pasteImage),
          takes: () => terminalTakesImagePaste(useSessionStore.getState().sessions.find((s) => s.id === sessionId), { partnerPane: parentOfPartnerPtyId(sessionId) !== null, throughHelper: throughHelperRef.current }),
          terminalFocused: () => {
            const pane = xtermContainerRef.current
            const focused = document.activeElement
            return !!pane && !!focused && pane.contains(focused)
          },
          press: (chord, focused) => { earlier?.close(); return reportImagePaste(sessionId, chord, focused) },
        },
      })


      // Right-click: copy the selection, paste, or open the explicit menu.
      //
      // The decision lives in decideContextMenuAction. The load-bearing input
      // is term.modes.mouseTrackingMode: while a program tracks the mouse,
      // xterm disables its selection service, so "no selection" is guaranteed
      // and MUST NOT be read as "paste, a copy already happened" — that
      // reading fed the clipboard into the PTY (and, at a shell prompt,
      // executed it). Blind paste survives only in its classic-mode home (no
      // tracking, nothing selected, single-line or bracketed-paste target,
      // and a click on the input area: the cursor's row or the box drawn
      // around it); everything else opens
      // TerminalContextMenu, where Copy and Paste are explicit clicks. Paste
      // routes through xterm's paste() so bracketed-paste mode
      // (\x1b[200~...\x1b[201~) is respected. Shift held (Shift+right-click;
      // on macOS Shift+Ctrl+click too) opens the menu with a selection KEPT,
      // so Copy, Copy one line and Copy as shown act on it;
      // without Shift a selection copies, as before.
      // #854: what the program does on this press itself (programPress), read at
      // the right button's own mousedown. The menu key and Ctrl+click press it
      // no right button, so on those it does nothing.
      const programPressNow = (e: MouseEvent): ProgramPress => (e.button !== 2 ? 'nothing' : programPress(rightPress, {
        version: useSessionStore.getState().sessions.find((s) => s.id === sessionId)?.launchedCliVersion,
        platform: window.electronPlatform,
        anotherMachine: !!ssh,
        modified: e.ctrlKey || e.altKey || e.metaKey,
      }))
      const pressScreen = (): PressScreen => ({ writes: clipboardWrites, rows: term ? readXtermScreen(term) : [] })

      handleContextMenu = async (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        if (!term) return
        const at = ++presses
        // #848: over the earlier lines a press is the app's: it copies a selection, else opens the menu, never a paste.
        const over = overTerm()
        const viewed = over ?? term
        // #854: the right press this menu came from, if one did.
        const pressed = e.button === 2 ? rightPressed : null
        rightPressed = null
        const classicMode = useSettingsStore.getState().settings.classicTerminalCopyPaste !== false
        const { action, bracketedPaste } = over
          ? { action: over.hasSelection() && !e.shiftKey ? 'copy' as const : 'menu' as const, bracketedPaste: false }
          : resolveContextMenuIntent(term, classicMode, contextMenuClickRow(e, term), pressed ? pressed.shiftKey : e.shiftKey, pressed?.press ?? 'nothing', !!pressed && hasHighlight(pressed.screen.rows))
        // #854: the program's own press is the whole of this click.
        if (action === 'leave') return
        // #854: the menu only where the press did not copy. A later press, or a
        // tab left or gone meanwhile, opens nothing.
        if (action === 'menu-unless-copied' && pressed) {
          const wait = ssh ? PROGRAM_COPY_WAIT_MS.anotherMachine : PROGRAM_COPY_WAIT_MS.here
          const copied = await watchProgramCopy(pressed.screen, pressScreen, wait)
          if (copied || disposed || at !== presses || !isActiveRef.current) return
        }
        // #21: right-clicking an http/https link with nothing selected opens the
        // menu so "Copy link address" is available (instead of a blind paste).
        // A live selection still copies the selection (action==='copy') and wins;
        // with Shift held the menu opens with both.
        const linkUri = linkHoverRef.current?.current() ?? null
        if (linkUri && action !== 'copy') {
          setCtxMenu({ x: e.clientX, y: e.clientY, from: container, hasSelection: !!viewed.getSelection(), linkUri })
          return
        }
        if (action === 'copy') {
          const sel = copySelection(viewed, copyWrapOf(shellOnly, provider))
          if (sel) {
            try {
              await navigator.clipboard.writeText(sel)
              viewed.clearSelection()
            } catch {
              // clipboard write denied (insecure context / not focused)
            }
          }
          return
        }
        if (action === 'paste') {
          const text = await readClipboardText()
          if (!text) {
            // Never fail silently — a silent no-op is what let #145 go unnoticed.
            usePasteHintStore.getState().show(sessionId, 'Nothing to paste — clipboard has no text')
            return
          }
          // Re-sample tracking AFTER the (retried, possibly slow) clipboard read:
          // a program that started tracking the mouse during the await must open
          // the menu, not receive a decision taken while it was still a prompt.
          // Same tested seam as the first read (isMouseTracking) — never inline it.
          const trackingNow = isMouseTracking(term)
          if (trackingNow || blindPasteNeedsMenu(text, bracketedPaste)) {
            // Ambiguous now, or multi-line into a non-bracketed prompt (which
            // submits line-by-line) — require the explicit menu click.
            setCtxMenu({ x: e.clientX, y: e.clientY, from: container, hasSelection: !!term.getSelection() })
            return
          }
          term.paste(text)
          markTextPaste(text)
          return
        }
        // action === 'menu'
        setCtxMenu({ x: e.clientX, y: e.clientY, from: container, hasSelection: !!viewed.getSelection() })
      }
      container.addEventListener('contextmenu', handleContextMenu, true)

      // macOS Ctrl+click on a selection: its mousedown (the LEFT button's) would
      // reach xterm's selection first and drop the selection (Shift: move its
      // end) before the contextmenu above could copy it or keep it for the menu
      // (mouseDownKeepsSelection). Kept from xterm, as xterm keeps a right
      // button's; what xterm's own mousedown does besides (no native selection,
      // focus) is done here.
      // #854: a right press the app takes for itself (Shift, its own
      // selection) is kept from a program that acts on it too; a plain one the
      // program may copy on is noted, for the menu after it. Only a press the
      // program acts on is noted (it declares one and tracks the mouse now):
      // in every other tab the context menu reads its own event.
      handleMenuMouseDown = (e: MouseEvent) => {
        if (!term) return
        presses += 1
        const over = overTerm()
        if (over) {
          // #848: the program's own press is no part of a click on the earlier lines.
          rightPressed = null
          if (!mouseDownKeepsSelection(e, over)) return
          e.preventDefault()
          e.stopPropagation()
          term.focus()
          return
        }
        const press = isMouseTracking(term) ? programPressNow(e) : 'nothing'
        rightPressed = press === 'nothing' ? null : { press, shiftKey: e.shiftKey, screen: pressScreen() }
        if (!pressIsTheApps(e, term, press) && !mouseDownKeepsSelection(e, term)) return
        e.preventDefault()
        e.stopPropagation()
        term.focus()
      }
      container.addEventListener('mousedown', handleMenuMouseDown, true)

      // #854: the user's own gestures in this tab, for a program's copy
      // (programCopyAllowed): a right press and the release of a press begun
      // here (wherever it lands: a drag may end outside), for a press the
      // program is given (pressGoesToProgram: a plain right press counts, also
      // where it opens the app's menu). A copy key is read from xterm's onKey,
      // above.
      handleGestureDown = (e: MouseEvent) => {
        if (!term || overTerm() || !term.element?.contains(e.target as Node) || !pressGoesToProgram(e, term, window.electronPlatform)) return
        if (e.button === 2) noteGesture()
        window.addEventListener('mouseup', noteGesture, { capture: true, once: true })
      }
      container.addEventListener('mousedown', handleGestureDown, true)
      window.addEventListener('blur', forgetRelease)
      // In capture from the window, so before the terminal's own: any new press,
      // here or elsewhere, ends the wait for an earlier release.
      window.addEventListener('mousedown', forgetRelease, true)

      // SANITIZE EVERY NATIVE PASTE ROUTE — sanitizeClipboardForPaste is only a
      // true chokepoint if nothing can paste around it. readClipboardText() covers
      // the paths CCC owns (Ctrl+V, right-click), but xterm registers its OWN
      // 'paste' listener on the helper textarea that reads the RAW clipboard and
      // calls paste() with no strip, and that listener is still reachable two ways:
      // the Edit menu's {role:'paste'} -> webContents.paste(), and Ctrl+V while a
      // modal is open (installTerminalKeybindings bails before preventDefault when
      // hasModalOpen, so the native paste fires). Either re-opens the bracketed-
      // paste \x1b[201~ breakout the sanitiser exists to close. Intercept in the
      // CAPTURE phase on the container — an ancestor of the textarea, so this runs
      // BEFORE xterm's listener; stopPropagation keeps xterm from also pasting and
      // preventDefault stops the browser's own insertion, so the ONLY paste that
      // reaches this terminal is the sanitised one.
      handlePaste = (e: ClipboardEvent) => {
        if (!term) return
        sanitizePasteIntoTerminal(e, term)
      }
      container.addEventListener('paste', handlePaste, true)
    }

    // #313: build the terminal only once its font has loaded (capped, never
    // rejects), so xterm's cell measure and the WebGL glyph atlas never see a
    // stand-in face (terminal/terminalFont.ts). A face that is already loaded
    // (every terminal after the first) starts on the first frame as before.
    // Only this first call can wait; initTerminal and everything after it run
    // in the same order as before. A view torn down while it waits cancels the
    // wait (cleanup below), so its callback never runs after teardown.
    const fontSpecs = terminalFontSpecs(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS)
    if (terminalFontReady(document.fonts, fontSpecs)) {
      requestAnimationFrame(initTerminal)
    } else {
      cancelFontWait = waitForTerminalFont(document.fonts, fontSpecs, () => requestAnimationFrame(initTerminal))
    }

    return () => {
      disposed = true
      cancelFontWait?.()
      // Lane TFONT: a commit not yet applied goes with the view.
      applyFontRef.current = null
      if (fontSettleTimer) clearTimeout(fontSettleTimer)
      cancelLiveFontWait?.()
      useTerminalSizeWaitStore.getState().set(sessionId, false)
      // A launch confirm this view asked (an unverified sign-in) goes with it:
      // nothing spawns from a torn-down view, and a remount asks afresh.
      useLaunchAckStore.getState().withdraw(sessionId)
      if (attentionTimerRef.current) clearTimeout(attentionTimerRef.current)
      if (parseTimer) clearTimeout(parseTimer)
      if (refreshTimer) clearTimeout(refreshTimer)
      if (reportTimer) clearTimeout(reportTimer)
      if (resumeNudgeTimer) clearTimeout(resumeNudgeTimer)
      if (resumeNudgeRestoreTimer) clearTimeout(resumeNudgeRestoreTimer)
      if (resumeNudgeShrunk && term) {
        // Unmount raced the 60ms shrink→restore gap: the session's PTY outlives
        // this view one row short — restore it best-effort with the terminal's
        // geometry so a remount doesn't inherit a desynced terminal.
        try { terminalSize.send(sessionId, term.cols, term.rows) } catch { /* main gone */ }
      }
      disposeKeybindings?.()
      linkHoverRef.current?.dispose()
      linkHoverRef.current = null
      if (handleContextMenu) container.removeEventListener('contextmenu', handleContextMenu, true)
      if (handleMenuMouseDown) container.removeEventListener('mousedown', handleMenuMouseDown, true)
      if (handleGestureDown) container.removeEventListener('mousedown', handleGestureDown, true)
      window.removeEventListener('blur', forgetRelease)
      window.removeEventListener('mousedown', forgetRelease, true)
      forgetRelease()
      if (handlePaste) container.removeEventListener('paste', handlePaste, true)
      if (handleWheel) container.removeEventListener('wheel', handleWheel)
      // #848: the earlier lines go with the view.
      earlier?.dispose()
      if (earlierRef.current === earlier) earlierRef.current = earlierSaidRef.current = null
      unsubEarlier?.()
      container.removeEventListener('mousedown', onButtonDown, true)
      window.removeEventListener('mouseup', onButtonUp, true)
      window.removeEventListener('blur', onButtonUp)
      releaseWaiters = []
      // #85: the next terminal for this session starts at the live bottom, so
      // a copy-mode belief left over from this one must not survive the swap.
      tmuxWheelRef.current.reset()
      unregisterRepainter?.()
      unregisterScreen?.()
      geometryResync?.dispose()
      repainter?.dispose()
      if (repainterRef.current === repainter) repainterRef.current = null
      unregisterSize?.()
      unsubData?.()
      unsubReplayAt?.()
      // Its queued output goes with the terminal.
      hiddenOutput?.dispose()
      if (hiddenOutputRef.current === hiddenOutput) hiddenOutputRef.current = null
      unsubExit?.()
      unsubSpawnEnd?.()
      unsubPlanNote?.()
      unsubUsualPathNote?.()
      // DON'T kill PTY here - it survives HMR remounts.
      term?.dispose()
      terminalRef.current = null
      fitAddonRef.current = null
      setTerminalReady(false)
    }
  }, [sessionId])

  // #848: the earlier lines keep their WebGL renderer only while the tab is on screen.
  useEffect(() => {
    readerPaneRef.current?.webgl(isActive && gpuRenderingEnabled(useSettingsStore.getState().settings.terminal || DEFAULT_TERMINAL_SETTINGS))
  }, [isActive, earlierView.shown])

  // #848: a tab shown again had no size while hidden: the earlier lines are laid over its terminal where it is now (and
  // again after the frame that lays the tab out), and the reader is told, so what waited for the tab goes on.
  useEffect(() => {
    if (!isActive) return
    const lay = (): void => { readerPaneRef.current?.place(); earlierSaidRef.current?.() }
    lay()
    // No frame is asked for before the terminal is built: there is nothing to lay, and no reader to tell.
    const laid = earlierRef.current ? requestAnimationFrame(lay) : null
    earlierRef.current?.shownAgain()
    return () => { if (laid !== null) cancelAnimationFrame(laid) }
  }, [isActive])

  const machines = useHostAccountsStore((s) => s.machines)
  /** Why the row at the top of the earlier lines is dim, or undefined. */
  const earlierCaps = session ? sessionCapabilities(session) : undefined
  const earlierDim = session && earlierCaps && !earlierCaps.canIndexLogs
    ? transcriptsNotRead(stripSpoofableText(tabMachine(session as unknown as WhereTab, machines ?? []), 120), earlierCaps.remoteHost)
    : undefined

  const needsAttention = session?.needsAttention ?? false
  const needsLogin = session?.needsLogin ?? false

  // Context-menu actions. Close first so the menu is gone before any async
  // clipboard work; refocus the terminal so the user can keep typing.
  const closeCtxMenu = () => {
    setCtxMenu(null)
    terminalRef.current?.focus()
  }
  // Copy (smart, D53), "Copy one line" and "Copy as shown" differ only in how
  // they read the selection.
  const ctxMenuCopyWith = async (read: (term: Terminal) => string) => {
    const t = viewedTerm()
    const sel = t ? read(t) : ''
    setCtxMenu(null)
    if (sel) {
      try {
        await navigator.clipboard.writeText(sel)
      } catch {
        // clipboard write denied (insecure context / not focused)
      }
    }
    // Re-read the ref AFTER the await: the session can be disposed mid-await,
    // which nulls terminalRef — pasting/clearing into a captured-but-disposed
    // Terminal would throw.
    viewedTerm()?.clearSelection()
    terminalRef.current?.focus()
  }
  const ctxMenuCopy = () => ctxMenuCopyWith((t) => copySelection(t, copyWrapOf(shellOnly, provider)))
  const ctxMenuCopyOneLine = () => ctxMenuCopyWith(copySelectionOneLine)
  // xterm's own text, for what smart copy cannot tell apart; only where smart
  // copy joins rows (a Terminal only tab already copies as shown).
  const ctxMenuCopyAsShown = copyWrapOf(shellOnly, provider) ? () => ctxMenuCopyWith(copySelectionAsShown) : undefined
  const ctxMenuPaste = async () => {
    setCtxMenu(null)
    const text = await readClipboardText()
    const term = terminalRef.current // re-read post-await; may be null if disposed
    if (!text) {
      usePasteHintStore.getState().show(sessionId, 'Nothing to paste — clipboard has no text')
    } else {
      term?.paste(text)
      markTextPaste(text)
    }
    term?.focus()
  }
  // #21: copy the http/https link under the cursor to the clipboard. No scheme
  // gate — copying a URL string is inert (opening it is https-gated in main).
  const ctxMenuCopyLink = async (uri: string) => {
    setCtxMenu(null)
    try {
      await navigator.clipboard.writeText(uri)
    } catch {
      // clipboard write denied (insecure context / not focused)
    }
    terminalRef.current?.focus()
  }

  return (
    // data-terminal-session: lets the Ctrl+Alt+R capture handler resolve WHICH
    // terminal the chord was pressed in by DOM ancestry (#503) — the partner
    // pane and alt panes register under their own keys, and the active session
    // id alone would nudge a hidden pty. data-terminal-active marks the one
    // pane that is actually on screen (isActive is true for at most one
    // TerminalView — main and partner exclude each other), the handler's
    // fallback when focus sits outside any terminal.
    <div
      className="flex-1 flex flex-col titlebar-no-drag overflow-hidden relative"
      style={{ minHeight: 0 }}
      data-terminal-session={sessionId}
      data-terminal-active={isActive ? '' : undefined}
    >
      {needsLogin && (
        <div className="bg-blue/10 border-b border-blue/30 text-lavender text-xs px-3 py-1.5 shrink-0" data-testid="sign-in-banner">
          {signInBannerText(session?.signInAgain === true, session?.signInProblem)}
        </div>
      )}
      {/* Lane L19 recheck MINOR 2: a start's notes (the
          P3.6 switch note's place, VM findings V1 and V4) are the tab's
          toast out of its status line (sayStartNote), never a bar here that
          moved the terminal. */}
      <div
        ref={xtermContainerRef}
        className="flex-1 overflow-hidden"
        data-link={link ?? 'live'}
        style={{
          // 2.1.3-beta.32 (lane L15; the approved "Notices and dialogs"
          // mockup v1): the screen held back while the tab re-attaches or
          // restarts, faded back in on attach; no pulse (stores/tabLinkStore.ts).
          ...heldBackStyle(link, reducedMotion),
          minHeight: 0,
          padding: '8px 10px 8px 18px',
          // content-box: FitAddon reads getComputedStyle(container).height,
          // which under border-box (Tailwind global default) includes the
          // 8px top + 8px bottom padding → FitAddon over-counts by ~1 row,
          // causing the last terminal row to render over the status bar.
          // With content-box, getComputedStyle returns only the content
          // height (padding excluded), so FitAddon measures the exact
          // usable area. Flex sizing is unaffected: flex-1 stretches the
          // *total* element size regardless of box-sizing.
          boxSizing: 'content-box',
          background: 'linear-gradient(90deg, var(--surface-stage-gutter) 0, var(--surface-stage-gutter) 12px, var(--surface-stage) 12px)',
          boxShadow: 'inset 16px 0 20px -16px rgba(0,0,0,.5)',
        }}
      />
      {ssh && !launchRefused && !providerOffHere && (
        <SshFlowOverlay
          sessionId={sessionId}
          hasPostCommand={!!ssh.postCommand || ssh.runtime?.type === 'container'}
          shellOnly={!!shellOnly}
          enabled
          onRetry={sshRestart}
        />
      )}
      {isActive && ssh && <TabMachineView sessionId={sessionId} />}
      {earlierView.row && (
        // #848: the row at the top of the earlier lines. A session whose transcripts this app does not read yet shows it
        // dim, with the reason the Transcripts button gives.
        <button
          type="button"
          data-testid="earlier-row"
          className="absolute z-10 flex items-center justify-center text-xs text-overlay1 hover:text-text bg-surface0 border-b border-surface1 whitespace-nowrap overflow-hidden"
          style={{ ...earlierView.row, opacity: earlierDim ? 0.5 : 1 }}
          title={earlierDim ?? 'Open transcripts'}
          onClick={() => toggleAltPane(sessionId, 'logs')}
        >
          Earlier in this conversation
        </button>
      )}
      {earlierView.top && (
        // #848: the live terminal's own top, when nothing older than it is held and earlier output is gone: the same
        // row, or the line about it where there is no conversation to offer. At the right, over little of the text.
        <div className="absolute z-10 flex justify-end pointer-events-none" style={{ top: earlierView.top.top, left: earlierView.top.left, width: earlierView.top.width, height: earlierView.top.height }}>
          {earlierView.top.conversation ? (
            <button
              type="button"
              data-testid="earlier-row"
              className="pointer-events-auto px-2 flex items-center text-xs text-overlay1 hover:text-text bg-surface0 border-b border-surface1 whitespace-nowrap"
              style={{ opacity: earlierDim ? 0.5 : 1 }}
              title={earlierDim ?? 'Open transcripts'}
              onClick={() => toggleAltPane(sessionId, 'logs')}
            >
              Earlier in this conversation
            </button>
          ) : (
            <span data-testid="earlier-note" className="px-2 flex items-center text-xs text-overlay1 bg-surface0 border-b border-surface1 whitespace-nowrap overflow-hidden">
              {EARLIER_NOT_HELD}
            </span>
          )}
        </div>
      )}
      {(isScrolledUp || earlierView.shown) && (
        <ScrollToBottomButton
          onClick={() => {
            earlierRef.current?.close()
            terminalRef.current?.scrollToBottom()
            isScrolledUpRef.current = false
            setIsScrolledUp(false)
          }}
        />
      )}
      {ctxMenu && (
        <TerminalContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          from={ctxMenu.from}
          hasSelection={ctxMenu.hasSelection}
          linkUri={ctxMenu.linkUri}
          onCopyLink={ctxMenuCopyLink}
          onCopy={ctxMenuCopy}
          onCopyOneLine={ctxMenuCopyOneLine}
          onCopyAsShown={ctxMenuCopyAsShown}
          onPaste={ctxMenuPaste}
          onRepaint={() => {
            requestResync(sessionId)
            closeCtxMenu()
          }}
          onClose={closeCtxMenu}
        />
      )}
    </div>
  )
}
