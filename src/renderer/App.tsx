import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react'
import TitleBar from './components/TitleBar'
import Sidebar from './components/Sidebar'
import TabBar from './components/TabBar'
import SessionHeader from './components/SessionHeader'
import TerminalView, { killSessionPty } from './components/TerminalView'
import PartnerTerminalPane from './components/PartnerTerminalPane'
import { usePartnerView } from './hooks/usePartnerView'
import { partnerPlaceFor } from './utils/partnerShell'
import { logPageOpened } from './utils/logMarks'
import { partnerPtyIdOf } from '../shared/multi-spawn-rule'
import CommandBar from './components/CommandBar'
import SessionStatusStrip from './components/SessionStatusStrip'
import { LateAgentCanvasPane as AgentCanvasPane, LateWebviewPane as WebviewPane } from './components/latePanes'
import LogsPane from './components/LogsPane'
import { PaneFade } from './components/PaneFade'
import { unavailableTabPane } from './components/UnavailableAssistantPane'
import { unavailableAssistantOf } from '../shared/providers/ids'
import { terminalPaneStyle, useTerminalSizeWaitStore, useStartNowStore, tabStartsNow, TAB_STARTS_NOW_STYLE } from './components/terminal/coveredPane'
import { terminalSize } from './components/terminal/terminalSize'
import { useWebviewStore } from './stores/webviewStore'
import { usePaneOcclusionStore, useOccludesNativePanes, TabOnScreen } from './stores/paneOcclusionStore'
import { useExcalidrawStore } from './stores/excalidrawStore'
import { setupCanvasListener } from './stores/canvasStore'
import { setupCodexMarkerNoticeListener } from './stores/codexMarkerNoticeStore'
import { setupCanvasDecisionNoticeListener } from './stores/canvasDecisionNoticeStore'
import { setupCanvasReviewListener } from './stores/canvasReviewStore'
import { setupCanvasSnapshotHost } from './canvas/canvas-snapshot-host'
import { setupClaudeMarkerHost } from './lib/claudePrompt'
import './lib/windowMotion' // #555: marks the page hidden or unfocused, so styles.css stills its loops
import { useLogsStore } from './stores/useLogsStore'
import BottomBar from './components/BottomBar'
import { openSettingsHandler, type SettingsSection, type SettingsTab, type SettingsTabRequest } from './components/SettingsPage'
import { PageHost, PageBody, type PageActions } from './components/PageHost'
import SetupDialog from './components/SetupDialog'
import { AppLoadingScreen } from './components/AppLoadingScreen'
import { shouldShowWhatsNew, seenVersionOf } from './onboarding/whats-new-gate'
import AccountLaunchGate from './components/AccountLaunchGate'
import HostSignInNotice from './components/HostSignInNotice'
import RemoteSignInDialog from './components/RemoteSignInDialog'
import { useUpgradeMoveStore } from './stores/upgradeMoveStore'
import { AskAppStatePublisher } from './components/AskAppStatePublisher'
import LaunchAckConfirm from './components/LaunchAckConfirm'
import { grantLaunchAcknowledgement } from './stores/launchAckStore'
import NewAccountPrompt from './components/NewAccountPrompt'
import { useAddAccount } from './hooks/useAddAccount'
import TrainingWalkthrough from './components/TrainingWalkthrough'
import ConfigEditor from './components/ConfigEditor'
import GuidedTour from './components/GuidedTour'
import { OPEN_GUIDE_EVENT, guideCardOf, type GuideCardRequest } from './utils/openGuide'
import { useMachineFocus } from './components/machines/useMachineFocus'
import TipCard from './components/TipCard'
import { useTipsStore, trackUsage, VIEW_FEATURE_IDS } from './stores/tipsStore'
import ErrorBoundary from './components/ErrorBoundary'
import KeepRunningDialog from './components/KeepRunningDialog'
import SshCloseDialog from './components/SshCloseDialog'
import SshEndNoticeDialog from './components/SshEndNoticeDialog'
import { SwitchAccountTabHost } from './components/SwitchAccountChoice'
import { PaneCornerStack } from './components/PaneCornerStack'
import { useDetachedRemotesStore } from './stores/detachedRemotesStore'
import { DialogOverlay, WINDOW_CLOSE_Z } from './components/ui/Dialog'
import { ClosingCover } from './components/ClosingCover'
import { useSessionStore, structuralSessionsEqual } from './stores/sessionStore'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import { useConfigStore } from './stores/configStore'
import { configsToEnableMultiSpawn, type RestoreCopyTally } from './utils/multiSpawn'
import { sessionViewKey, tabViewKey } from './utils/tabViewKeys'
import { MultiSpawnStartupPage } from './components/MultiSpawnStartupPage'
import { decideMultiSpawnIntro, markMultiSpawnIntroSeen } from './onboarding/multi-spawn-intro-gate'
import { useCommandBarStore } from './stores/commandBarStore'
import { useCommandStore } from './stores/commandStore'
import { useAppMetaStore } from './stores/appMetaStore'
import { useConfigWriteLockStore } from './stores/configWriteLockStore'
import { useSettingsStore } from './stores/settingsStore'
import { OnboardingRun } from './onboarding/OnboardingHarness'
import { CodexReconfirmPage } from './onboarding/CodexReconfirmPage'
import { decideCodexReconfirm, codexAnswered, codexReconfirmDue } from './onboarding/codex-reconfirm-gate'
import { CodexReplacePage } from './onboarding/CodexReplacePage'
import { decideCodexReplace } from './onboarding/codex-replace-gate'
import { noteCodexChosenOnUpgrade } from './onboarding/provider-choice'
import { HelloCodexHost, helloCodexShowing, useHeldCodexSessionStart, useHelloCodexDue } from './onboarding/HelloCodex'
import { useHelloCodexStore } from './onboarding/hello-codex'
import { deriveOnboarding, shouldReonboardForVersion } from './onboarding/gate'
import { finishSetup, harnessRun, cliSetupAtStart } from './onboarding/setup-handoff'
import { bootWhatsNewSurface, lastRunVersionOf } from './onboarding/upgrade-flow'
import { useAccountProfilesStore } from './stores/accountProfilesStore'
import { useProviderAccountsStore } from './stores/providerAccountsStore'
import { useConfigAccountsStore } from './stores/configAccountsStore'
import { useRegistryStore } from './stores/registryStore'
import { useSentinelStore } from './stores/sentinelStore'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useThemeController } from './hooks/useThemeController'
import { useTypographyController } from './hooks/useTypography'
import { useLaunchConfig } from './hooks/useLaunchConfig'
import { sessionAgentName } from './utils/sessionLaunch'
import StageEmptyState from './components/StageEmptyState'
import { flushPendingConfigSaves } from './utils/config-saver'
import { gatherLocalStorageData, clearMigratedLocalStorage, hydrateStores, applyConfigColourMigration, retireAskConfig, readFailureLockReason } from './utils/configHydration'
import { isGitHubOnboardingDue as isGitHubOnboardingDuePredicate } from './utils/githubOnboarding'
import { setupInsightsListener } from './stores/insightsStore'
import { setupConductorMcpListener, useConductorMcpStore } from './stores/conductorMcpStore'
import { setupGitHubListener, useGitHubStore } from './stores/githubStore'
import { setupChannelListeners } from './stores/channelStore'
import { setupSleepListeners } from './stores/sleepStore'
import { setupActiveListeners } from './stores/activeStore'
import { setupSessionsAtWorkPush } from './lib/sessionsAtWork'
import LoggingConsentPrompt from './components/LoggingConsentPrompt'
import LogsWipeModal from './components/LogsWipeModal'
import { bootChain, appReadyWord, pageDueNotDrawn, SAVED_SESSIONS_HOLD_MAX_MS, type BootGate } from './utils/bootGates'
import { useSplashUp, shownGate, launchDialogsHeld } from './lib/splash-hold'
import { AppReady } from './components/AppReady'
import ResumeSessionsPrompt from './components/ResumeSessionsPrompt'
import { RestoringCover } from './components/RestoringCover'
import { restoreRunner, useRestoreView, hearFirstOutput, stopHearing } from './lib/restore-run-app'
import { coverHoldMs, type RestoreView } from './lib/restore-run'
import { setFrontCovered } from './stores/restoreCoverStore'
import { useNotesRunArm } from './hooks/useNotesRunArm'
import UpdateHandoverNotice from './components/UpdateHandoverNotice'
import GitHubPanel from './components/github/GitHubPanel'
import OnboardingModal from './components/github/onboarding/OnboardingModal'
import AutoDetectBanner from './components/github/AutoDetectBanner'
import { handleAutoDetectAccept } from './utils/githubAutoDetectAccept'
import type { SessionState } from './types/electron'
import { buildSessionState, buildSessionStateWithResumeTargets, persistSessionState, hydrateDetachedFromSavedState, loadSavedStateAtStartup, closeWithNoSessions, discardAndClose, restoreForRun, refreshRestoreOffer, setUnansweredRestore, markSavedForUpdate, restorePlanAtStart, splitRestoreOffer, dropUpdateMarkOnDisk, persistAfterDontOpen, closeDeclinedTabs } from './session-persistence'
import { reportCrashRestore, reportUpdateHandover } from './lib/update-handover'
import { useSessionAutosave, cancelSessionAutosave } from './hooks/useSessionAutosave'
import { useTellFrontShown, useFrontCovered } from './hooks/useTellFrontShown'
import { listenGoToSession } from './lib/goToSession'
import { loggingConsentDue } from './utils/logging-consent'
import { saveConfigSecrets, tellSecretsNotSaved } from './utils/configSecrets'

import type { ViewType } from './types/views'
import { usePageTabs } from './hooks/usePageTabs'

declare const __APP_VERSION__: string

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // The pages (Tokenomics, Logs, Feature Guide, …) share ONE tab at the right
  // end of the strip, and a pin keeps a page as a tab of its own (page-tabs.ts,
  // through the one hook). A page that holds unfinished work (a part-filled
  // form, a running sign-in) is pinned, not closed, when another page opens: the
  // pane tells the hook (PageHost's onKept) and hands it a way to ask what the
  // page holds now (onKeptReader). `view` is what is on screen:
  // 'sessions' means a session tab is active, any other value means that
  // page's tab is. In memory only, never saved.
  const { view, pages, openPageTabs, panes, show, close: closePageTab, pin: pinPageTab, keep: keepPage, keepReader: keepPageReader } = usePageTabs()
  // The native panes (browser, claude.ai account) are painted by main above all
  // HTML, so they have to be TOLD when a page tab is on top of the session
  // area; this is the one publication of the active tab they read. A LAYOUT
  // effect, so the store update is flushed before the browser paints the new
  // tab -- a passive effect would let one frame show the pane over the page.
  useLayoutEffect(() => { usePaneOcclusionStore.getState().setActiveView(view) }, [view])
  // One function for the life of the window: the page pane hands it to pages
  // that must not be given a new callback on every render (PageBody). A page
  // opens in its own tab if it is pinned, else in the page tab, which then
  // shows it.
  const setView = useCallback((v: ViewType) => {
    show(v)
    logPageOpened(v)
    // Track view usage for the tips system. The map lives in the tips store
    // beside the prune that has to know which ids are still live -- a copy here
    // would drift, and a drifted id gets its usage row deleted on next launch.
    const featureId = VIEW_FEATURE_IDS[v]
    if (featureId) trackUsage(featureId)
  }, [show])
  // A machine the Accounts page's Machines row asked the Machines page to
  // show (null: This computer). Forgotten when that tab leaves (closed, or
  // replaced in the page tab), so a tab opened later opens on its default.
  const machineFocus = useMachineFocus(() => setView('machines'))
  const machinesOpen = openPageTabs.includes('machines')
  useEffect(() => { if (!machinesOpen) machineFocus.clear() }, [machinesOpen, machineFocus.clear])
  // Activate a session tab: switch the pane back to sessions and select it.
  const activateSessionTab = (id: string) => {
    useSessionStore.getState().setActiveSession(id)
    show('sessions')
  }
  const [setupComplete, setSetupComplete] = useState<boolean | null>(null)
  const [configLoaded, setConfigLoaded] = useState(false)
  // Logs v2 first-run wipe gate: null = not yet detected, >0 = old artifacts
  // present (show the blocking modal), 0 = nothing to wipe (or already wiped).
  const [logsWipeBytes, setLogsWipeBytes] = useState<number | null>(null)
  const [needsCliSetup, setNeedsCliSetup] = useState(false)
  // 2.1.3-beta.42 (WAIT42 PR 6, #825): the splash is up while the address says so and main has not said splash-gone. Under it the window draws
  // its ground and its buttons, the app, or the Restoring cover, and nothing that waits for the user (lib/splash-hold.ts).
  const splashUp = useSplashUp()
  const [isClosing, setIsClosing] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  // Whether the window itself saves the sessions first (Keep running, an update with sessions open): the cover then opens on Saving sessions.
  const [closeSaves, setCloseSaves] = useState(false)
  const [closeDialog, setCloseDialog] = useState<'close' | 'update' | null>(null)
  /** Run the harness purely to deliver release notes: the user has already
   *  completed the flow, but has not seen the notes for the build now running.
   *  Armed once in postConfigInit, cleared when the harness completes. Whether
   *  it stays ahead of the restored sessions is read once, when it is armed. */
  const { whatsNewOnly, notesRunAhead, setWhatsNewOnly } = useNotesRunArm()
  /** The version the user had seen the notes for, from the meta loaded at
   *  boot, BEFORE this launch stamps lastRunVersion (O2): What's New diffs
   *  from it. Read after that stamp, the #369 clamp has nothing to clamp
   *  against. Captured once in postConfigInit; undefined on a fresh install,
   *  and until then (the harness then reads the live, still unstamped, meta). */
  const [bootSeenVersion, setBootSeenVersion] = useState<string | undefined>(undefined)
  /** WP2: a setup screen in this run (the first-run or the version-change
   *  one) ended with "Use Codex only". Upgraders (including a new computer
   *  pointed at an existing resources folder, on the first-run screen) never
   *  see the fresh-install assistants and Codex setup pages, so the harness
   *  hands them the Codex setup page once, now: alone when nothing else is
   *  due, or inside the run that is; a fresh install meets it in the full
   *  flow anyway. In memory only, so a later start never shows it again.
   *  Cleared when the harness completes. */
  const [codexSetupHandOff, setCodexSetupHandOff] = useState(false)
  /** The Allow Multi Spawn startup page is due this launch. Decided ONCE in
   *  postConfigInit from meta read before anything stamps — by the time the
   *  release-notes harness has closed, a first install is indistinguishable
   *  from an upgrade. Cleared by either of the page's buttons. */
  const [multiSpawnIntroDue, setMultiSpawnIntroDue] = useState(false)
  /** "Do you use Codex?", asked once of everyone who updates (owner decision
   *  2026-09-26; onboarding/codex-reconfirm-gate.ts). Armed ONCE in
   *  postConfigInit from meta read before anything stamps (a fresh install
   *  answers in its setup instead); due while unanswered (codexReconfirmDue).
   *  `shown`: the page is on screen, so only its own answer closes it. */
  const [codexReconfirmArmed, setCodexReconfirmArmed] = useState(false)
  const [codexReconfirmShown, setCodexReconfirmShown] = useState(false)
  /** O5: "Replace this sign-in with a Codex account", shown once to someone
   *  who chose the Codex sign-in already on this computer in 2.1.1-beta.2
   *  (onboarding/codex-replace-gate.ts). Armed ONCE per start, from the
   *  first accounts snapshot it receives (the snapshot arrives after the
   *  config, so not in postConfigInit); cleared when the page is left. */
  const [codexReplaceArmed, setCodexReplaceArmed] = useState(false)
  const codexReplaceDecided = useRef(false)
  const providerAccountsLoaded = useProviderAccountsStore((s) => s.loaded)
  useEffect(() => {
    if (!configLoaded || !providerAccountsLoaded || codexReplaceDecided.current) return
    codexReplaceDecided.current = true
    if (decideCodexReplace({
      snapshot: useProviderAccountsStore.getState().snapshot,
      seenVersion: useAppMetaStore.getState().meta.codexReplaceSeenVersion,
    })) setCodexReplaceArmed(true)
  }, [configLoaded, providerAccountsLoaded])
  /** Config ids the grandfathering migration turned on THIS START — the rows
   *  the startup page marks "auto · N copies found". Accumulated because the
   *  page mounts after the migration has already written `true`, at which point
   *  a stored `true` no longer says who set it. */
  const [multiSpawnAutoEnabled, setMultiSpawnAutoEnabled] = useState<string[]>([])
  const [showTraining, setShowTraining] = useState(false)
  const [showTrainingAll, setShowTrainingAll] = useState(false)
  const [showGitHubOnboarding, setShowGitHubOnboarding] = useState(false)
  const [newAccountDetected, setNewAccountDetected] = useState<{ sessionId: string; profileId: string; email: string } | null>(null)
  const addAccount = useAddAccount()
  // Deep-link the Settings page to a specific tab the next time it opens.
  // Set by the onboarding "Set up now" button and the auto-detect banner
  // Accept/Edit actions; consumed once by SettingsPage's initialTab prop.
  // An ask is a REQUEST, not a value (SettingsTabRequest): every one is counted,
  // so the same tab asked for again opens it again, and the clear below, which
  // a hidden Settings page does not see, cannot make the next ask look like the
  // last one.
  const [pendingSettingsTab, setPendingSettingsTab] = useState<SettingsTabRequest | null>(null)
  const settingsAsks = useRef(0)
  const askSettingsTab = useCallback((tab: SettingsTab, section?: SettingsSection) => {
    setPendingSettingsTab({ tab, ...(section ? { section } : {}), n: ++settingsAsks.current })
  }, [])

  // Clear the pending tab once SettingsPage has consumed it (i.e. we've
  // navigated away from the settings view). A return visit then defaults to
  // General as expected, rather than sticking on whatever tab the deep link
  // originally requested.
  useEffect(() => {
    if (view !== 'settings' && pendingSettingsTab) {
      setPendingSettingsTab(null)
    }
  }, [view, pendingSettingsTab])

  // Kept for a link that opens Logs on one session's conversation; nothing sets it
  // today. Consumed once by GlobalLogsView's initialSessionId prop.
  const [pendingLogsSessionId, setPendingLogsSessionId] = useState<string | null>(null)

  // Clear the pending sessionId when navigating away from Logs (mirror of the
  // pendingSettingsTab pattern above).
  useEffect(() => {
    if (view !== 'logs' && pendingLogsSessionId) {
      setPendingLogsSessionId(null)
    }
  }, [view, pendingLogsSessionId])

  // Listen for app:openSettings (the session dialog's Settings, Accounts
  // links, the command bar's menus, the status strip). Switches the active
  // view to Settings and deep-links to the requested tab (openSettingsHandler:
  // a retired tab id, the Codex settings tab's, opens the tab that replaced
  // it, and a malformed CustomEvent detail opens none, since SettingsPage
  // would otherwise have no matching tab content).
  useEffect(() => {
    const onOpenSettings = openSettingsHandler({ openTab: askSettingsTab, showSettings: () => setView('settings') })
    window.addEventListener('app:openSettings', onOpenSettings)
    return () => window.removeEventListener('app:openSettings', onOpenSettings)
  }, [])

  // The Accounts page's "In-app browser pane" sign-in (#439): bring the
  // sessions view forward and open the target session's pane on its account
  // surface. The dispatcher (the page's web sign-in) has already validated that the
  // session exists and belongs to this flow; a stale id is simply a no-op.
  useEffect(() => {
    const onOpenAccountPane = (e: Event) => {
      const detail = (e as CustomEvent).detail as { sessionId?: string; profileId?: string } | undefined
      if (!detail?.sessionId || !detail?.profileId) return
      const store = useSessionStore.getState()
      if (!store.sessions.some((s) => s.id === detail.sessionId)) return
      store.setActiveSession(detail.sessionId)
      setView('sessions')
      useWebviewStore.getState().openAccountPane(detail.sessionId, detail.profileId)
    }
    window.addEventListener('app:openAccountPane', onOpenAccountPane)
    return () => window.removeEventListener('app:openAccountPane', onOpenAccountPane)
  }, [])

  // app:openAccounts: a link that means an
  // account (sign it in again, add or remove one) opens the Accounts page,
  // as a page tab like the rail's button.
  useEffect(() => {
    const onOpenAccounts = () => setView('accounts')
    window.addEventListener('app:openAccounts', onOpenAccounts)
    return () => window.removeEventListener('app:openAccounts', onOpenAccounts)
  }, [])

  // app:openGuide (2.1.3-beta.34, lane ND; utils/openGuide.ts): opens the
  // Feature Guide's page tab on one of its cards (the Machines page's How it
  // works opens its Machines card). The guide shows the card's section and
  // brings the card into view.
  const [guideCard, setGuideCard] = useState<GuideCardRequest | null>(null)
  useEffect(() => {
    const onOpenGuide = (e: Event) => {
      const card = guideCardOf(e)
      if (card) setGuideCard({ id: card })
      setView('help')
    }
    window.addEventListener(OPEN_GUIDE_EVENT, onOpenGuide)
    return () => window.removeEventListener(OPEN_GUIDE_EVENT, onOpenGuide)
  }, [])

  // The partner terminals' view, per open session (Command buttons v1,
  // ADR-040; hooks/usePartnerView.ts): which pane is in view and which
  // partners are open. A closed tab forgets both of its partners.
  const sessionIdsKey = useSessionStore((s) => s.sessions.map((x) => x.id).join('\n'))
  const openSessionIds = useMemo(() => (sessionIdsKey === '' ? [] : sessionIdsKey.split('\n')), [sessionIdsKey])
  const partnerView = usePartnerView(openSessionIds)
  const showPartnerOf = partnerView.show

  // Settings, Accounts "Go to <session>" (P3.2, design 5.3): a refused
  // inactivate, archive or removal names the sessions holding the account;
  // each one's button brings its tab forward. A stale id is a no-op.
  // The Machines page's Re-attach of a partner terminal shows that partner
  // (this computer's, of a far tab, when it names that place).
  useEffect(() => listenGoToSession((id, opts) => {
    setView('sessions')
    if (!opts.partner) return
    const tab = useSessionStore.getState().sessions.find((s) => s.id === id)
    showPartnerOf(id, partnerPlaceFor(tab, opts.place ?? 'session'))
  }), [showPartnerOf])

  const [showGuidedConfig, setShowGuidedConfig] = useState(false)
  /** The provider card the first-config dialog opens on. Set only by Hello
   *  Codex's "Start a Codex session" (WP2 commit 6f); cleared when the
   *  dialog closes, so every other way in opens it as before. */
  const [guidedConfigProvider, setGuidedConfigProvider] = useState<'codex' | undefined>(undefined)
  const startCodexSession = () => {
    setGuidedConfigProvider('codex')
    setShowGuidedConfig(true)
  }
  // Live-app guided tour that follows the onboarding finish step (or the
  // Feature Guide button). Anchored coach-marks over the real UI, ending by
  // opening the first-config dialog.
  const [tourActive, setTourActive] = useState(false)
  // The Feature Guide is a page tab (ViewType 'help'), opened from the sidebar ?
  // button — it opens in the main tab strip like any other page, no longer a
  // portal modal that covered whatever page was open.
  const [showTipCard, setShowTipCard] = useState(false)
  // Saved sessions awaiting the user's Resume / Don't-open choice (startup gate —
  // previously every boot force-resumed the whole saved set). Boot-only: the
  // startup load (postConfigInit, once) is the only thing that sets it, the
  // prompt's Refresh only replaces it while it is still unanswered, and
  // Resume / Don't open clear it, so once answered the gate never comes back
  // this run. It is the whole saved set: a session whose provider cannot
  // launch is restored too and reopens as Not started (the prompt tags it).
  const [pendingRestore, setPendingRestore] = useState<SessionState | null>(null)
  // The saved set came from an app update the user chose
  // Save sessions for, and this is a newer version (restoreOfferAtStart). Set
  // with pendingRestore at the startup load: at the restoring turn it is
  // restored with nothing asked, each tab on its own account.
  const [restoreAtOnce, setRestoreAtOnce] = useState(false)
  // 2.1.3-beta.38 (crash recovery phase 3): after a run that did not quit,
  // the saved tabs whose session main kept live (restorePlanAtStart). Set
  // with pendingRestore at the startup load: at the restoring turn they are
  // restored with nothing asked (resumeLive), each on its
  // own account, and the prompt then offers the rest alone.
  const [liveAtOnce, setLiveAtOnce] = useState<ReadonlySet<string> | null>(null)
  // The live tabs restored before the prompt's answer, for its tally.
  const liveBackRef = useRef<SessionState['sessions']>([])
  // 2.1.3-beta.42 (#825): every session back behind one cover. From the moment a restore is decided (Resume, or the turn of one that asks nothing) until
  // the cover has gone: the restoring turn stands, the app under it is inert, the launch dialogs wait, and app:ready says a restore is under way.
  const [restoreRunOn, setRestoreRunOn] = useState(false)
  // 2.1.3-beta.42 (#825): true once the start-up load of the saved sessions is over (read, failed, or given up on). The release notes wait for it.
  const [savedSessionsRead, setSavedSessionsRead] = useState(false)
  const restoreView = useRestoreView()
  const restoreStartedRef = useRef(false)
  // Fix round 1: the saved order of the offer a live restore split, so the
  // rest's restore keeps it; and the tabs the load found stopped (a session
  // ended before this start), which the restore notice names after Resume.
  const savedOrderRef = useRef<ReadonlyArray<string> | null>(null)
  const crashStoppedRef = useRef<ReadonlySet<string> | null>(null)
  // P3.5 (a C item): while the prompt is unanswered, every write of the
  // session file keeps the set it offers (session-persistence), so a tab
  // launched meanwhile never overwrites it on disk.
  useEffect(() => { setUnansweredRestore(pendingRestore) }, [pendingRestore])
  // What this start brought back, tallied once when the restore is decided
  // (Resume, Don't open, or nothing saved to ask about): the Allow Multi Spawn
  // grandfathering and its startup page count copies from it alone.
  const [restoreTally, setRestoreTally] = useState<RestoreCopyTally | null>(null)
  const configs = useConfigStore((s) => s.configs)
  const launchConfig = useLaunchConfig()
  // Keep session-state.json in sync with the live session set so a non-graceful
  // termination (crash / external-installer force-close) never re-offers phantom
  // sessions the user already closed. Resume still reads pendingRestore in-memory.
  useSessionAutosave()
  // onCreateConfigFromStage: App owns the first-config dialog via showGuidedConfig.
  // Sidebar receives onShowFirstRun={() => setShowGuidedConfig(true)}, so we use the
  // same setter here to open the real create dialog from the stage empty state.
  const onCreateConfigFromStage = () => setShowGuidedConfig(true)
  // P3.12 round 1 (B5): the conversation-indexing notice is due (never seen,
  // or once more for a Codex user who saw only the earlier notice).
  const loggingConsentDueNow = useSettingsStore((s) => loggingConsentDue(s.settings))
  // Whether "do you use Codex?" has been answered, live: an answer given
  // before the one-time page's turn (a setup screen's "Use Codex only") means
  // it never shows.
  const codexAnsweredNow = useSettingsStore((s) => codexAnswered(s.settings))
  // Reactive onboarding-gate input. MUST be a top-level hook (above the
  // Loading/SetupDialog early returns) — the reactive subscription is what lets
  // the finish step's completion stamp dismiss the harness, but a hook placed
  // after a conditional return breaks the Rules of Hooks and blanks the app.
  const onboardingMeta = useAppMetaStore((s) => s.meta)
  // WP2 commit 6f: the Codex introduction's takeover, once HelloCodexHost has
  // latched it open, takes the last turn in the boot chain (pickBootGate).
  const helloCodexTakeoverOpen = useHelloCodexStore((s) => s.open === 'takeover')
  // What the introduction has open (the takeover or a replay), and whether
  // the onboarding pages have stepped aside for a terminal they opened: the
  // two things that decide whether the app behind the window-covering
  // surfaces is inert (appCovered, below).
  const helloCodexOpen = useHelloCodexStore((s) => s.open)
  // Whether the introduction is due, as its host reads it (pageDueNotDrawn, below).
  const helloCodexIsDue = useHelloCodexDue()
  const [onboardingAside, setOnboardingAside] = useState(false)
  // The "Closing..." overlay (rendered below) is on the top layer with the
  // close dialogs; the native panes, which main paints above all HTML, hide
  // while it shows. Its DialogOverlay is `absolute`, which holds no flag.
  useOccludesNativePanes(isClosing)
  // Its "Start a Codex session", held while the resume prompt is unanswered
  // (New saved config outranks that prompt, and a launch would autosave over
  // the restore set it is asking about).
  const requestCodexSession = useHeldCodexSessionStart(pendingRestore !== null, startCodexSession)
  const activeSessionId = useSessionStore((s) => s.activeSessionId)
  // The tab in front says it is shown when the Restoring cover goes (#825), so main's limit for a session kept for it starts then.
  useTellFrontShown(activeSessionId)
  // Subscribe to sessions through a STRUCTURAL equality so the root shell does
  // NOT re-render on the statusline bridge's ~1-3×/s telemetry ticks (which only
  // touch contextPercent / cost / tokens / rate-limit / status). Telemetry is
  // read by self-subscribing leaves (SessionStatusStrip, the sidebar card), so
  // the shell only needs to re-render on structural changes (add/remove/reorder,
  // configId, cwd, github state, …). This is the one cut that stops the whole
  // tree re-rendering per tick — see structuralSessionsEqual.
  const sessions = useStoreWithEqualityFn(
    useSessionStore,
    (s) => s.sessions,
    structuralSessionsEqual,
  )
  const webviewBySession = useWebviewStore((s) => s.bySessionId)
  const excalidrawBySession = useExcalidrawStore((s) => s.bySessionId)
  const logsBySession = useLogsStore((s) => s.bySessionId)
  // 2.1.3-beta.19 fix round: terminal views waiting for a size to start in
  // (a Restart with another pane in front): terminal/coveredPane.ts.
  const sizeWaits = useTerminalSizeWaitStore((s) => s.waiting)
  // The tabs asked to start now, without showing them (terminal/coveredPane.ts):
  // the restore run's (2.1.3-beta.42, #825) and those the app restarts itself
  // (#877). The restore notice's Start the rest, the store's first user, is gone.
  const startNow = useStartNowStore((s) => s.ids)
  const anyStartsNow = sessions.some((s) => tabStartsNow(s.id, s.id === activeSessionId, startNow, sizeWaits))
  const activeSession = sessions.find((s) => s.id === activeSessionId)
  const hasRestoredRef = useRef(false)
  // ADR-009 (Lens C, R7; round 3 Codex finding 4): the saved-state recovery is
  // "unsettled" -- a zero-session close must LEAVE the saved file -- whenever the
  // live set is transiently empty for a reason that is not the user's decision.
  // Two windows: (a) initial startup, from mount until loadSavedStateAtStartup
  // positively resolves (INCLUDING its failure path) -- a close before the load +
  // registry hydration completes would otherwise clear both attached and
  // detached recovery with an empty store; (b) from a Resume click until the
  // restore actually lands (the click clears pendingRestore synchronously, but
  // restoreSessions runs async and can throw). Initialised TRUE for (a); cleared
  // once startup resolves without error; re-armed by onResume for (b).
  const restoreUnsettledRef = useRef(true)

  // Push focus changes to main so the sync orchestrator can shift the
  // active session to the fast interval and the background ones to the
  // slow interval. ipcRenderer.send, not invoke — fire-and-forget.
  useEffect(() => {
    window.electronAPI.github.notifyFocusChanged(activeSessionId ?? null)
  }, [activeSessionId])

  // Sweep orphan Excalidraw entries when the live session list changes
  // (session removed, app restart with fewer restored sessions, etc).
  // Without this, drawings persist forever under session IDs that no
  // longer exist — the JSON grows unbounded and any future global
  // drawings library would surface zombie sessions.
  useEffect(() => {
    if (sessions.length === 0) return
    useExcalidrawStore.getState().reconcile(sessions.map((s) => s.id))
    useLogsStore.getState().reconcile(sessions.map((s) => s.id))
  }, [sessions])

  // Global keyboard shortcuts
  useKeyboardShortcuts(activeSessionId, setSidebarOpen, setView, view, openPageTabs, closePageTab)
  // Stamp data-theme on <html> from the persisted setting + listen for
  // OS prefers-color-scheme changes when in 'system' mode.
  useThemeController()
  // Apply the global UI font scale (<html> root font-size) + family var.
  useTypographyController()

  // Emergency escape hatch for the WebContentsView pane — Esc closes
  // the *active* session's webview. Native Electron views render above
  // all HTML, so a stuck/oversized view can bury the toolbar Close
  // button and leave the user with no in-pane way out. This handler
  // runs at document level so it fires regardless of where focus is in
  // the renderer (the inner page only consumes Esc when *it* has focus).
  // Only while the session area is the tab on screen: behind a page tab the
  // pane is already hidden (nothing can be buried), and an Escape pressed in a
  // page's field must not close the session's browser pane unseen.
  const activeSessionHasWebview = view === 'sessions' && !!activeSessionId && !!webviewBySession[activeSessionId]?.isOpen
  const closeActiveWebview = useCallback(() => {
    if (!activeSessionId) return
    useWebviewStore.getState().setOpen(activeSessionId, false)
  }, [activeSessionId])
  useEffect(() => {
    if (!activeSessionHasWebview) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Defer to any open modal — pressing Esc inside the Excalidraw
      // freeze-annotate overlay should dismiss the modal first, not
      // close the underlying webview pane out from under it. Without
      // this check the global handler (capture phase) fired first and
      // collapsed both at once. Switched to bubble phase so the
      // detection runs after focus settles.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      e.preventDefault()
      closeActiveWebview()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [activeSessionHasWebview, closeActiveWebview])

  // Forward Esc presses that happen INSIDE a WebContentsView (where
  // keyboard focus belongs to the embedded page, not this renderer
  // document). The main process's `before-input-event` hook on each
  // view emits sessionId here; we close that specific session's pane.
  useEffect(() => {
    return window.electronAPI.webview.onEscapePressed((sessionId) => {
      // Skip when an in-renderer modal is showing — the modal's own
      // focus-trap will own the Esc instead.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      useWebviewStore.getState().setOpen(sessionId, false)
    })
  }, [])

  // The agent pushed a page to the USER's in-app browser (the
  // open_in_app_browser MCP tool). Subscribed at the app root and never
  // unmounted — like the Esc hook — so the notification pill is raised for ANY
  // session, whether or not that session's tab/pane is currently mounted. The
  // store records it as pending + unread; it deliberately does NOT navigate, so
  // a page the user is actively viewing is never yanked out from under them.
  useEffect(() => {
    return window.electronAPI.webview.onAgentPush(({ sessionId, url }) => {
      useWebviewStore.getState().pushAgentUrl(sessionId, url)
    })
  }, [])

  // Subscribe to main-process notification that a /login produced a previously
  // unseen account. The prompt lets the user name + save it as a profile.
  useEffect(() => {
    const off = window.electronAPI.accountProfiles.onAccountNewDetected?.((d) => setNewAccountDetected(d))
    return () => off?.()
  }, [])

  // The partner terminals' view, per session (Command buttons v1, ADR-040:
  // hooks/usePartnerView.ts). A partner mounts LAZILY, once first opened, and
  // stays mounted so switching back and forth costs nothing: mounting every
  // session's up front spawned a PTY per session whether or not it was ever
  // opened (adversarial review, #188).
  const togglePartner = (sessionId: string) => partnerView.toggle(sessionId)

  // Load config and hydrate stores after setup is complete
  useEffect(() => {
    window.electronAPI.setup.isComplete().then(async (complete) => {
      setSetupComplete(complete)
      if (complete) {
        await loadAndHydrateConfig()
      }
    })
  }, [])

  async function loadAndHydrateConfig() {
    try {
      console.log('[App] Loading config from CONFIG/...')
      const result = await window.electronAPI.config.loadAll()

      // A read that failed WITHOUT rejecting: the CONFIG dir was unreachable
      // (`readFailed`), or one or more files exist but could not be read or
      // parsed (`failedKeys`). Either used to look like "absent" and let the
      // migrations and the stores write defaults over files that were fine.
      // Same latch as the catch below, BEFORE anything runs that writes; the
      // notice offers "start fresh anyway". (ADR-009 pass, beta.16.)
      const readFailure = readFailureLockReason(result)
      if (readFailure) {
        console.error('[App] Config read failed without rejecting:', readFailure)
        useConfigWriteLockStore.getState().lock(readFailure)
      }

      // Both one-time config migrations run BEFORE the stores hydrate, so a
      // retired record never renders even once.
      const prepare = async (data: Record<string, unknown>) =>
        retireAskConfig(await applyConfigColourMigration(data))

      if (result.needsMigration) {
        console.log('[App] CONFIG/ is empty, migrating from localStorage...')
        const lsData = gatherLocalStorageData()
        if (Object.keys(lsData).length > 0) {
          const migrated = await window.electronAPI.config.migrateFromLocalStorage(lsData)
          // One-way: once the snapshot is in CONFIG/ it must not be re-applied
          // by a later launch that thinks CONFIG/ is empty.
          if (migrated) clearMigratedLocalStorage()
          console.log('[App] Migration complete, reloading...')
          const reloaded = await window.electronAPI.config.loadAll()
          hydrateStores(await prepare(reloaded.data))
        } else {
          hydrateStores(await prepare(result.data))
        }
      } else {
        hydrateStores(await prepare(result.data))
      }

      // 2.1.3-beta.38 (the upgrade migration): the update flow's machines page,
      // read with the config load, before the launch decision fixes the pages.
      if (!readFailure) await useUpgradeMoveStore.getState().load()

      setConfigLoaded(true)
    } catch (err) {
      console.error('[App] Failed to load config:', err)
      // Hydrating from `{}` is how the window comes up at all, and it is also
      // how the user's config used to be destroyed: the stores end up holding
      // empty defaults, and the first ordinary action persists that over files
      // that were never the problem. The READ failed; the data is still there.
      // Latch writes off BEFORE hydrating -- hydrateStores itself writes -- and
      // let the notice offer "start fresh anyway" to anyone who would rather
      // have a working app than the config they cannot load.
      useConfigWriteLockStore.getState().lock(
        'the app could not read your configuration this launch',
      )
      hydrateStores({})
      setConfigLoaded(true)
    }
  }

  // Logs v2 first-run wipe detection. Runs once after config loads: detect the
  // OLD log artifacts and, if present, surface the blocking LogsWipeModal (which
  // performs the deletion on confirm). Detection-driven + idempotent — once wiped
  // nothing is detected, so this is a no-op on every subsequent launch.
  useEffect(() => {
    if (!configLoaded || logsWipeBytes !== null) return
    let cancelled = false
    void (async () => {
      try {
        const inv = await window.electronAPI.logsWipe.detect()
        if (!cancelled) setLogsWipeBytes(inv.present ? inv.totalBytes : 0)
      } catch {
        if (!cancelled) setLogsWipeBytes(0)   // fail-open: never block boot on a detect error
      }
    })()
    return () => { cancelled = true }
  }, [configLoaded, logsWipeBytes])

  // ── Allow Multi Spawn grandfathering (phase 4) ───────────────────────────
  // Configs created before Allow Multi Spawn existed had no such limit, and
  // some of them are legitimately running several copies right now. Turning the
  // one-at-a-time rule on for them would suddenly refuse a launch they have
  // always been allowed — so any config that DEMONSTRABLY ran more than one
  // copy when the app last closed (the sessions this start restores + detached
  // remotes that would reattach to it: restoreTally) gets the setting turned
  // on, once, and persisted with the config.
  //
  // Counted from the restore-time tally, never from the live session set: a
  // launch later in the run is under the one-at-a-time rule already, and a
  // restored copy that is Not started (its provider cannot launch yet) beside
  // a fresh launch is not two copies the config ever ran. ENABLE-ONLY and
  // idempotent, so it needs no one-shot flag: it runs when the tally is taken
  // (and again when the configs move), and finds nothing to do the moment
  // every multi-copy config is marked. `updateConfig` writes through to disk,
  // so the re-render this triggers sees the flag already set and stops.
  //
  // It only ever touches a config whose setting is UNDEFINED (phase 4.1). A
  // config the user explicitly turned OFF stores `false`, and running this on
  // every start would otherwise revert that decision each launch for as long as
  // two copies happened to be live.
  useEffect(() => {
    if (!configLoaded || !restoreTally) return
    const ids = configsToEnableMultiSpawn(configs, restoreTally.sessions, restoreTally.detached)
    if (ids.length === 0) return
    const { updateConfig } = useConfigStore.getState()
    for (const id of ids) updateConfig(id, { allowMultiSpawn: true })
    // Remembered for the startup page (phase 5), which shows these rows a
    // "auto · N copies found" chip. Appended only when something new appears —
    // the write above flips the same configs to `true`, so the next pass
    // returns nothing and this settles immediately.
    setMultiSpawnAutoEnabled((prev) =>
      ids.every((id) => prev.includes(id)) ? prev : [...new Set([...prev, ...ids])],
    )
  }, [configLoaded, configs, restoreTally])

  // Post-config-load initialization
  useEffect(() => {
    if (!configLoaded || hasRestoredRef.current) return
    hasRestoredRef.current = true

    async function postConfigInit() {
      // 2.1.3-beta.42 (#825): the release notes come after the sessions, and whether there are any to bring back is known only once the saved ones
      // are read, below. Until then a run that only brings the notes is held (bootGates: savedSessionsUnread). The load ends the hold, read or
      // failed; this timer, set before the first await, ends it when a step here never answers.
      const notesHold = setTimeout(() => setSavedSessionsRead(true), SAVED_SESSIONS_HOLD_MAX_MS)
      const appMeta = useAppMetaStore.getState().meta
      // What's New diffs from this (O2): taken from the same pre-stamp
      // snapshot as every boot decision below, before lastRunVersion is
      // stamped further down. Set in this same synchronous block, so it is
      // in place by the render that mounts the harness.
      setBootSeenVersion(seenVersionOf(appMeta))

      // Re-fire the first-run tour when the VERSION warrants it: an
      // ONBOARDING_VERSION bump, or a crossed release line (2.0.x → 2.1.x) on
      // any channel — see shouldReonboardForVersion; a beta bump alone no
      // longer does (2026-08-21). Clearing completedSteps +
      // onboardingCompletedVersion flips deriveOnboarding back to due (the
      // harness re-runs); its finish step re-stamps onboardingAppVersion so it
      // will not re-fire until the next one that qualifies. A first install
      // runs through deriveOnboarding already.
      const reonboard = shouldReonboardForVersion(appMeta, __APP_VERSION__, useSettingsStore.getState().settings.updateChannel)
      if (reonboard) {
        useAppMetaStore.getState().update({ completedSteps: {}, onboardingCompletedVersion: undefined })
      }

      // Release notes. ONE surface — the full-screen harness — for both the
      // cohort that is walking the flow anyway and the far commoner one that
      // has already finished it and only needs the notes. The second case used
      // to fall to a wall-of-text modal, and did so on every build whose
      // changelog head sat ahead of its own version (see whats-new-gate.ts).
      //
      // Read BEFORE the harness can stamp anything.
      const alreadyRunning = reonboard || deriveOnboarding(useAppMetaStore.getState().meta, {}).due
      const surface = bootWhatsNewSurface({
        tourWillRun: alreadyRunning,
        whatsNewDue: shouldShowWhatsNew(),
      })
      // Only arm the notes-only mode when the harness is not already coming up
      // for its own reasons; there, whatsNewV2 is simply its first page.
      if (surface === 'tour' && !alreadyRunning) setWhatsNewOnly(true)

      // Allow Multi Spawn's post-install page (phase 5). Decided from the SAME
      // pre-stamp `appMeta` snapshot the release-notes decision above used, and
      // for the same reason: the harness stamps `lastSeenVersion` when it
      // closes, so a first install read after that is indistinguishable from an
      // upgrade. Its own marker (`multiSpawnIntroVersion`) is separate — the two
      // surfaces are dismissed independently, one after the other.
      //
      // The gate only ARMS it; `pickBootGate` holds it behind the release notes
      // and the resume prompt (bootGates: it is last in the chain).
      const introDecision = decideMultiSpawnIntro({
        lastSeenVersion: appMeta.lastSeenVersion,
        lastRunVersion: lastRunVersionOf(appMeta),
        multiSpawnIntroVersion: appMeta.multiSpawnIntroVersion,
        currentVersion: __APP_VERSION__,
        configCount: useConfigStore.getState().configs.length,
        channel: useSettingsStore.getState().settings.updateChannel,
      })
      if (introDecision.markSeen) markMultiSpawnIntroSeen()
      if (introDecision.show) setMultiSpawnIntroDue(true)

      // "Do you use Codex?" (owner decision 2026-09-26). From the same pre-stamp
      // `appMeta` snapshot, for the same reason: a fresh install is told apart
      // from an upgrade only before the harness stamps. Nothing is stamped here:
      // the marker is the answer itself (settings.codexAnswered), written only
      // when the user answers, so an app closed before that asks again.
      const reconfirm = decideCodexReconfirm({
        answered: codexAnswered(useSettingsStore.getState().settings),
        lastSeenVersion: appMeta.lastSeenVersion,
        lastRunVersion: lastRunVersionOf(appMeta),
        currentVersion: __APP_VERSION__,
        channel: useSettingsStore.getState().settings.updateChannel,
      })
      if (reconfirm.show) setCodexReconfirmArmed(true)

      // Record that THIS build ran — AFTER the decision above has read the
      // previous value, which is the whole point of it. It is the witness
      // against a lastSeenVersion that no build of that version ever wrote
      // (#369): a stamp newer than the last build that ran does not count as
      // seen. Unconditional, unlike setupVersion below, which waits on config
      // or the CLI and is only the fallback witness for metas older than this.
      if (appMeta.lastRunVersion !== __APP_VERSION__) {
        useAppMetaStore.getState().update({ lastRunVersion: __APP_VERSION__ })
      }

      if (appMeta.setupVersion !== __APP_VERSION__) {
        const hasExistingConfig = useConfigStore.getState().configs.length > 0 ||
          useCommandStore.getState().commands.length > 0
        // Claude Code turned off (a Codex-only install, WP2): there is no
        // Claude CLI whose folder trust this step would set up, so it would
        // only show the "not installed" screen again on every new version.
        // Nor in the run that has just come through first-run setup: its CLI
        // step was offered there, and this start-up runs inside that setup's
        // config load, before its stamp (setup-handoff.ts).
        const cliStep = await cliSetupAtStart({
          hasExistingConfig,
          settings: useSettingsStore.getState().settings,
          isCliReady: () => window.electronAPI.setup.isCliReady(),
        })
        if (cliStep === 'stamp') useAppMetaStore.getState().update({ setupVersion: __APP_VERSION__ })
        else setNeedsCliSetup(true)
      }

      // Resume opt-out: LOAD the saved state but do not auto-restore — the
      // ResumeSessionsPrompt lets the user decline ("Don't open") instead of
      // being forced to resume every boot.
      try {
        // rc.15 review R7: the left-running registry is
        // hydrated for BOTH startup shapes, before the restore prompt is decided
        // (rc.14 review F9 did it only for the no-cards shape).
        const savedState = await loadSavedStateAtStartup({
          load: () => window.electronAPI.session.load() as Promise<SessionState | null>,
          reconcile: () => useCommandBarStore.getState().reconcile(useSessionStore.getState().sessions.map((s) => s.id)),
        })
        if (savedState) {
          // Saved for an update by an older version, it is
          // restored at the restoring turn with nothing asked. The offer never
          // carries the mark, and it is written back at once, so a quit or a
          // crash before that turn leaves a set the next start asks about.
          // Main hears now which tabs come back (restorePlanAtStart), so a
          // session the update kept for one waits for it with no time limit
          // however long the pages ahead of the restore stay open.
          // 2.1.3-beta.38: after a crash, the tabs whose session main kept
          // live (`live`) come back at that turn with nothing asked, and the
          // prompt offers the rest. A normal start says so only at Resume.
          const { offer, atOnce, live, stopped } = await restorePlanAtStart(savedState, __APP_VERSION__)
          setRestoreAtOnce(atOnce)
          setLiveAtOnce(live)
          crashStoppedRef.current = stopped
          setPendingRestore(offer)
          void dropUpdateMarkOnDisk(savedState, offer)
        }
        // Nothing to ask about: nothing is restored, and what this start
        // brought back is the left-running registry just hydrated.
        else setRestoreTally({ sessions: [], detached: useDetachedRemotesStore.getState().entries })
        // R7 (Codex finding 4): startup load + registry hydration completed. From
        // here a zero-session close is a real decision (the prompt, if any, is up
        // and covered by pendingRestore); the transient-empty window is over.
        restoreUnsettledRef.current = false
      } catch (err) {
        console.error('[App] Failed to load saved sessions:', err)
        // Leave restoreUnsettledRef TRUE: the load failed, so the on-disk recovery
        // state is unknown and a zero-session close must not clear it.
      }
      clearTimeout(notesHold)
      setSavedSessionsRead(true)

      // Cloud agents is retired in 2.1.3 (replaced in 2.2): main sends no
      // agent's status or output, so nothing listens for one here.
      setupInsightsListener()
      setupConductorMcpListener()
      setupGitHubListener()
      setupChannelListeners()
      setupSleepListeners()
      setupActiveListeners()
      setupSessionsAtWorkPush()
      setupCanvasListener()
      // WP2 PR 4, P4.1 (review A-1): canvas markers a session did not get (Codex
      // or Claude Code), kept while the canvas page is closed.
      setupCodexMarkerNoticeListener()
      setupCanvasDecisionNoticeListener()
      setupCanvasReviewListener()
      setupCanvasSnapshotHost()
      // A canvas marker into a Claude Code session is typed
      // only at its ready, empty prompt, read from that session's terminal here.
      setupClaudeMarkerHost()
      useGitHubStore.getState().loadConfig()
      useConductorMcpStore.getState().loadConfig()
      useConductorMcpStore.getState().fetchStatus()
      useAccountProfilesStore.getState().hydrate()
      // WP2: the provider Accounts snapshot. Its change subscription is
      // armed here once and lives for the renderer's lifetime.
      useProviderAccountsStore.getState().hydrate().catch((err) => console.warn('[provider-accounts] hydrate failed:', err))
      // 2.1.3-beta.37: each config's last account (main's record), kept current.
      useConfigAccountsStore.getState().hydrate().catch((err) => console.warn('[config-accounts] hydrate failed:', err))
      useRegistryStore.getState().hydrate().catch((err) => console.warn('[registry] hydrate failed:', err))
      useSentinelStore.getState().hydrate().catch((err) => console.warn('[sentinel] hydrate failed:', err))

      // NOTE (v2): the legacy first-run auto-popups — the 800ms machine-name
      // prompt, and the 500ms What's-New / training-tour arm — are intentionally
      // GONE. The onboarding harness is their single replacement: it collects the
      // machine name (Transparency step), and its finish step stamps
      // lastSeenVersion + lastTrainingVersion so neither the What's-New modal nor
      // the tour auto-fire this release. The tour remains reachable on demand via
      // the Feature Guide button, and What's-New via a future changelog bump for
      // ALREADY-onboarded users. Machine-name / training-due state is no longer
      // armed here.

      // Pick a tip for this session (one per app launch). Gated on the setting:
      // hiding tips switches the FEATURE off, so with it off nothing is picked
      // and nothing is stamped shown -- otherwise the library would quietly
      // burn down behind a hidden row and the count be wrong on re-enable.
      setTimeout(() => {
        if (!useSettingsStore.getState().settings.showTips) return
        useTipsStore.getState().pickNextTip()
      }, 2000)
    }

    postConfigInit()
  }, [configLoaded])

  // Show GitHub sidebar onboarding once per version bump after config
  // hydrates. `seenOnboardingVersion === 'permanent'` opts out forever —
  // MUST be checked before the version compare so dismissed users don't
  // see the modal on every app update.
  const githubConfig = useGitHubStore((s) => s.config)
  // Session-scoped dismissal guard. Needed because dismissGitHubOnboarding's
  // updateConfig IPC can fail (swallowed in its catch). Without this ref,
  // a later unrelated githubConfig mutation would re-fire the effect,
  // find seenOnboardingVersion still unpersisted, and re-open the modal —
  // trapping the user in a loop. The ref survives re-renders but resets
  // on reload, which is the intended behavior: persist failure shouldn't
  // silently suppress the modal across restarts.
  const onboardingDismissedThisSessionRef = useRef(false)

  // Decides whether github onboarding is due right now. Reads persistent
  // config state plus the session dismissal ref and component `needsCliSetup`
  // — NOT a pure persistent-state read, but stable across React render
  // timing in a way that `showWhatsNew` / `showTraining` are not (those flip
  // after a 500ms postConfigInit timer).
  const isGitHubOnboardingDue = (): boolean =>
    isGitHubOnboardingDuePredicate({
      githubConfig,
      dismissedThisSession: onboardingDismissedThisSessionRef.current,
      appVersion: __APP_VERSION__,
      needsCliSetup,
    })

  // Single source of truth for when the GitHub onboarding modal opens. The
  // previous design also had handleWhatsNewClose / handleTrainingClose
  // scheduling setShowGitHubOnboarding(true) via setTimeout — but this effect
  // already re-runs when showWhatsNew/showTraining flip to false, which meant
  // the effect opened onboarding immediately and the handler's delay was
  // bypassed (a double setState with the first one winning). Keep the 120ms
  // gap here in the effect so it applies uniformly regardless of which
  // earlier modal just closed, and clean up the timer if the conditions
  // change before it fires.
  useEffect(() => {
    if (!isGitHubOnboardingDue()) return
    if (logsWipeBytes !== 0) return
    // v2: never arm the legacy GitHub modal while the onboarding harness is (or
    // could still be) the active flow — its own GitHub step replaces it, and the
    // finish step stamps seenOnboardingVersion. Without this guard the modal
    // could arm in the background mid-flow and then surface the instant
    // onboarding completes.
    if (deriveOnboarding(useAppMetaStore.getState().meta, {}).due) return
    if (whatsNewOnly || showTraining || showTrainingAll) return
    // Not on the tour: nothing opens it by itself, so waiting on an unseen
    // card would never arm this page and hold the boot chain (PR 4 VM final).
    if (shouldShowWhatsNew()) return
    // 2.1.3-beta.42 (#825): the sessions and the indexing notice come first. Not while a restore is offered or under way (its cover), and not while the
    // notice is due: this page's config is read after the saved sessions, and armed then it would take the screen from the prompt, the run or the notice.
    if (pendingRestore !== null || restoreRunOn || loggingConsentDueNow) return
    const t = setTimeout(() => setShowGitHubOnboarding(true), 120)
    return () => clearTimeout(t)
  }, [githubConfig, logsWipeBytes, whatsNewOnly, showTraining, showTrainingAll, needsCliSetup, pendingRestore, restoreRunOn, loggingConsentDueNow])

  // useCallback: passed to OnboardingModal as `onClose`, which forwards it
  // to useFocusTrap. Without stable identity, the focus-trap effect re-runs
  // every App render — which resets previouslyFocused to the currently-
  // focused node (a button inside the modal) and yanks focus back to the
  // first focusable on every parent re-render. Stable identity fixes both.
  const dismissGitHubOnboarding = useCallback(async () => {
    // Flip the ref BEFORE the setState so any render-pass that reads
    // the effect deps sees the guard already in place, not just the
    // showGitHubOnboarding flip.
    onboardingDismissedThisSessionRef.current = true
    setShowGitHubOnboarding(false)
    try {
      await useGitHubStore
        .getState()
        .updateConfig({ seenOnboardingVersion: __APP_VERSION__ })
    } catch {
      // Persist failure falls back to the in-session ref guard above.
      // A restart will show the modal again, which is fine — the user
      // never actually opted out of future reminders from the server side.
    }
  }, [])

  const handleSaveAndClose = async () => {
    const isUpdate = closeDialog === 'update'
    setCloseDialog(null)
    setCloseSaves(true)
    setIsClosing(true)
    if (isUpdate) setIsUpdating(true)
    try {
      // Drain debounced config saves (DnD reorders, collapse toggles) made in
      // the last ~300ms so they aren't lost with the renderer.
      await flushPendingConfigSaves()
      // T8b (bug #5): enrich each session with its exact-conversation resume
      // target so this relaunch resumes the SAME conversation. Fail-safe: falls
      // back to the plain (sync) state if enrichment throws.
      let stateToSave: SessionState
      try {
        stateToSave = await buildSessionStateWithResumeTargets()
      } catch {
        stateToSave = buildSessionState()
      }
      if (isUpdate) {
        // Saved for this update, by this version, so the
        // newer version's start reopens the set with nothing asked. A pending
        // autosave would write the set again without the mark.
        cancelSessionAutosave()
        // Only with no resume offer pending: while the prompt is unanswered
        // the set written keeps the tabs it offers (buildSessionState, P3.5),
        // which nobody answered and the update dialog did not count. Unmarked,
        // the newer version asks about the set as before.
        if (pendingRestore === null) stateToSave = markSavedForUpdate(stateToSave, __APP_VERSION__)
      }
      await window.electronAPI.session.save(stateToSave)
      console.log('[App] Session state saved')
      if (isUpdate) {
        await window.electronAPI.update.installAndRestart()
      } else {
        await window.electronAPI.session.gracefulExit()
        console.log('[App] Sessions gracefully exited')
        window.electronAPI.window.allowClose()
      }
    } catch (err) {
      console.error('[App] Error during graceful shutdown:', err)
      if (!isUpdate) window.electronAPI.window.allowClose()
      // The update failed and the app stays, so the saved
      // set is written again without the update's mark: a later start of this
      // or another version asks as before.
      else void persistSessionState()
      setIsClosing(false)
      // The update failed and the app stays: a later plain close must read
      // Closing..., not Updating...
      setIsUpdating(false)
    }
  }

  const handleCloseWithoutSaving = async () => {
    const isUpdate = closeDialog === 'update'
    setCloseDialog(null)
    setCloseSaves(false)
    setIsClosing(true)
    if (isUpdate) setIsUpdating(true)
    // rc.15 review R6: the sessions are ENDED (gracefulExit) before the window is
    // allowed to close -- on macOS the window going does not quit the app, and
    // main-owned PTYs would otherwise keep running behind an empty Dock icon.
    const ok = await discardAndClose({
      isUpdate,
      flush: flushPendingConfigSaves,
      cancelAutosave: cancelSessionAutosave,
      gracefulExit: () => window.electronAPI.session.gracefulExit(),
      // Section B3: main is told the sessions were discarded, so it also ends
      // the held terminals kept after a crash that no tab shows.
      installAndRestart: () => window.electronAPI.update.installAndRestart({ discarded: true }),
      allowClose: () => window.electronAPI.window.allowClose(),
    })
    if (!ok) {
      setIsClosing(false)
      setIsUpdating(false)
    }
  }

  // True while an update is under way: its dialog is showing or an install is
  // running. Settings > Check for Updates reads it, so Install now can be
  // pressed again once a cancelled or failed update is over.
  const updateBusy = closeDialog === 'update' || (isClosing && isUpdating)

  // Single entry point for "install the update now", shared by the bottom-bar
  // Update pill and the Settings > Check for Updates button (#142). Never call
  // update.installAndRestart() directly from a component: with sessions open the
  // restart must go through the 'update' close dialog so session state is saved
  // (and pending config writes flushed) first.
  const handleUpdateRequested = useCallback(() => {
    const state = useSessionStore.getState()
    if (state.sessions.length === 0) {
      setCloseSaves(false)
      setIsClosing(true)
      setIsUpdating(true)
      window.electronAPI.update.installAndRestart().catch(() => { setIsClosing(false); setIsUpdating(false) })
    } else {
      setCloseDialog('update')
    }
  }, [])

  // Main process sends 'closeRequested' when window close is attempted
  useEffect(() => {
    const handleCloseRequested = () => {
      if (isClosing) return
      const state = useSessionStore.getState()
      if (state.sessions.length === 0) {
        // No dialog on the zero-session path (#397 round-2, rc.14 review F9), and
        // rc.15 review R7: while the restore prompt is still unanswered the saved
        // file is left exactly as it is -- cards and remotes intact for the next
        // boot -- instead of being cleared under an empty live registry.
        void closeWithNoSessions({
          // ADR-009 (Lens C, R7): a restore chosen but not yet landed (or that
          // threw) also means "do not clear the saved file" -- the empty live
          // set is transient, not the user's decision.
          restorePromptPending: pendingRestore !== null || restoreUnsettledRef.current,
          cancelAutosave: cancelSessionAutosave,
          flush: flushPendingConfigSaves,
          allowClose: () => window.electronAPI.window.allowClose(),
        })
        return
      }
      setCloseDialog('close')
    }

    const unsub = window.electronAPI.window.onCloseRequested(handleCloseRequested)
    return () => unsub()
  }, [isClosing, pendingRestore])

  // What every page is handed (PageBody): one object, every member stable,
  // so a page that is not on screen is not rendered again when App is.
  const pageActions = useMemo<PageActions>(() => ({
    onNavigateToSessions: () => setView('sessions'),
    onClosePage: closePageTab,
    onOpenTokenomics: () => setView('tokenomics'),
    onOpenMachine: machineFocus.open,
    onJumpToSession: (sessionId) => { useSessionStore.getState().setActiveSession(sessionId); setView('sessions') },
    onLogsSessionConsumed: () => setPendingLogsSessionId(null),
    onUpdateRequested: handleUpdateRequested,
    onGuideCardShown: () => setGuideCard(null),
    onStartTour: () => { setShowTrainingAll(true); setShowTraining(true) },
  }), [setView, closePageTab, machineFocus.open, handleUpdateRequested])

  // Sessions are ALWAYS rendered (kept alive) but hidden when another view is
  // active. The same condition tells TabOnScreen whether the session area is
  // on screen (where renderSessions is called), so a menu or dialog left open
  // there holds no flag while a page tab shows.
  const sessionsShown = view === 'sessions'
  const renderSessions = () => {
    if (!activeSessionId || sessions.length === 0 || !activeSession) {
      return (
        <div className="flex-1 flex flex-col" style={{ display: sessionsShown ? 'flex' : 'none' }}>
          <StageEmptyState
            configs={configs}
            onLaunch={(c) => { launchConfig(c); setView('sessions') }}
            onShowAllConfigs={() => setView('sessions')}
            onCreateConfig={onCreateConfigFromStage}
          />
        </div>
      )
    }

    // An assistant this version does not have: its tab shows that, and none of a session's surfaces.
    const activeMissing = unavailableAssistantOf(activeSession) !== undefined

    return (
      <div className="flex-1 flex flex-col" style={{ display: sessionsShown ? 'flex' : 'none', minHeight: 0 }}>
        <SessionHeader session={activeSession} />
        {(() => {
          const gi = activeSession.githubIntegration
          const shouldShow =
            // The Ask help session carries no GitHub surface at all (#465) —
            // its cwd is the staged help workspace, not a project.
            activeSession.kind !== 'ask' &&
            !activeMissing &&
            !gi?.enabled &&
            !gi?.repoUrl &&
            !gi?.dismissedAutoDetect &&
            !!activeSession.workingDirectory
          if (!shouldShow) return null
          return (
            <AutoDetectBanner
              sessionId={activeSession.id}
              cwd={activeSession.workingDirectory!}
              onAccept={async (slug) => {
                // Logic lives in utils/githubAutoDetectAccept so it is unit-
                // testable (App.tsx is enormous). It fixes two bugs the
                // inline version had:
                //   #436 -- now writes the patch to the parent CONFIG too,
                //   so the GH repo selection persists across app restarts.
                //   #437 -- if the user already has at least one auth
                //   profile, the click auto-enables the integration, picks
                //   a profile by slug owner, and stays on the session
                //   view. The legacy "send to Settings" path only fires
                //   for unauthed users.
                await handleAutoDetectAccept(
                  slug,
                  {
                    id: activeSession.id,
                    configId: activeSession.configId,
                    githubIntegration: gi,
                  },
                  {
                    electronAPI: window.electronAPI,
                    updateSession: (id, patch) =>
                      useSessionStore.getState().updateSession(id, patch),
                    updateConfig: (id, patch) =>
                      useConfigStore.getState().updateConfig(id, patch),
                    profiles: useGitHubStore.getState().profiles,
                    navigateToGitHubSettings: () => {
                      askSettingsTab('github')
                      setView('settings')
                    },
                    // #441: flush the session store to disk first so the
                    // main-side updateSessionConfig handler can find the row
                    // in sessions[] -- freshly-spawned sessions aren't on
                    // disk until graceful close otherwise.
                    flushSessionState: async () => {
                      try {
                        const state = buildSessionState()
                        return await window.electronAPI.session.save(state)
                      } catch {
                        return false
                      }
                    },
                  },
                )
              }}
              onEdit={() => {
                askSettingsTab('github')
                setView('settings')
              }}
              onDismiss={async () => {
                try {
                  await window.electronAPI.github.updateSessionConfig(activeSession.id, {
                    dismissedAutoDetect: true,
                  })
                  useSessionStore.getState().updateSession(activeSession.id, {
                    githubIntegration: {
                      ...(gi ?? { enabled: false, autoDetected: false }),
                      dismissedAutoDetect: true,
                    },
                  })
                } catch {
                  // IPC failure leaves the banner visible for the user to
                  // retry; better than silently swallowing the dismissal.
                }
              }}
            />
          )
        })()}
        {/* The one width every tab's terminal columns come from (#848): this row, less the panel each tab has
            (terminal/terminalSize.ts). */}
        <div ref={terminalSize.watchRow} className="relative flex-1 flex flex-row" style={{ minHeight: 0 }}>
          <div className="flex-1 flex flex-col" style={{ minWidth: 0, minHeight: 0, ...(anyStartsNow ? { position: 'relative' as const } : {}) }}>
            {sessions.map((session) => {
              const unavailable = unavailableTabPane(session, tabViewKey(session), session.id === activeSessionId)
              if (unavailable) return unavailable
              // Partner terminal is permanent for every config type (2 Aug):
              // no per-config opt-in. A local session's opens on this computer
              // in its working directory; an SSH session's is a plain
              // shell on the session's own host, its own plain connection, in
              // the config's remote folder; a session on another machine has a
              // second, on this computer (Command buttons v1, ADR-040). Each is
              // mounted LAZILY, once first opened, so no PTY is spawned for
              // every session up front (adversarial review, #188); once opened
              // it stays mounted (PartnerTerminalPane, utils/partnerShell).
              const partners = partnerView.viewOf(session.id)
              const partnerInView = partners.view === 'agent' ? null : partners.view
              const isShowingPartner = partnerInView !== null
              const hasPartner = partners.open.length > 0
              const partnerPtyId = partnerPtyIdOf(session.id, partnerInView ?? 'session')
              // The assistant the partner header's way back names: the tab's
              // own; a Terminal only tab's main pane is its terminal (the
              // command bar's Partner tool reads the same).
              const agentName = session.shellOnly ? 'Terminal' : sessionAgentName(session.provider)
              const isShowingWebview = !!webviewBySession[session.id]?.isOpen
              const isShowingExcalidraw = !!excalidrawBySession[session.id]?.isOpen
              const isShowingLogs = !!logsBySession[session.id]?.isOpen
              // Priority: logs > webview > excalidraw > partner > claude. Logs
              // sits TOP so an open log view isn't suppressed by Draw/Web/Partner.
              const altPaneShowing = isShowingLogs || isShowingWebview || isShowingExcalidraw
              // One condition shows the tab AND says it is on screen, so a
              // drawer or modal left open in a background session (the Freeze
              // modal) holds no flag over the active session's pane (TabOnScreen).
              const tabShown = session.id === activeSessionId
              // 2.1.3-beta.34 (lane UH): a tab asked to start now (a restored one,
              // a restarted one), laid out behind the shown one until its view has
              // fitted and started (terminal/coveredPane.ts).
              const startsNow = tabStartsNow(session.id, tabShown, startNow, sizeWaits)
              // A terminal the pane in front covers, whose view waits for a size
              // to start in (a Restart pressed there): laid out behind that pane,
              // invisible, so it starts at once (terminal/coveredPane.ts). One that
              // was asked to start now is laid out behind a partner terminal too,
              // whether its tab is shown or not.
              const mainStartsBehind = sizeWaits[session.id] === true && (startNow[session.id] === true || (altPaneShowing && !isShowingPartner))
              const partnerStartsBehind = altPaneShowing && isShowingPartner && sizeWaits[partnerPtyId] === true
              return (
                <div
                  key={tabViewKey(session)}
                  className="flex-1 flex flex-col"
                  style={{
                    display: tabShown ? 'flex' : 'none',
                    minHeight: 0,
                    ...(mainStartsBehind || partnerStartsBehind ? { position: 'relative' as const } : {}),
                    ...(startsNow ? TAB_STARTS_NOW_STYLE : {}),
                  }}
                >
                  <TabOnScreen shown={tabShown}>
                    {/* W23: the way back from the canvas fades in, the same
                        150ms the pane fades in with. PaneFade is the div this
                        used to be — a wrapper, never a re-key: re-keying here
                        would remount xterm and take the scrollback with it. */}
                    <PaneFade
                      covered={isShowingExcalidraw}
                      className="relative flex-1 flex flex-col"
                      style={terminalPaneStyle({ shown: !isShowingPartner && !altPaneShowing, startsBehind: mainStartsBehind })}
                    >
                      <TerminalView
                        key={sessionViewKey(session)}
                        sessionId={session.id}
                        configId={session.configId}
                        cwd={session.sessionType === 'local' ? session.workingDirectory : undefined}
                        shellOnly={session.shellOnly}
                        elevated={session.terminalOptions?.elevated}
                        terminalOptions={session.terminalOptions}
                        ssh={session.sshConfig}
                        isActive={session.id === activeSessionId && view === 'sessions' && !isShowingPartner && !altPaneShowing}
                        legacyVersion={session.legacyVersion}
                        agentIds={session.agentIds}
                        effortLevel={session.effortLevel}
                        permissionMode={session.permissionMode}
                        extraArgs={session.extraArgs}
                        disableAutoMemory={session.disableAutoMemory}
                        enableCodexReview={session.enableCodexReview}
                        loggingEnabled={session.loggingEnabled}
                        model={session.model}
                        provider={session.provider}
                        codexOptions={session.codexOptions}
                      />
                      {/* The pane's top-right corner is ONE column of cards
                          (PaneCornerStack): the Switch Account question's notes on
                          Claude Code's account prompt first, then the restore notice
                          after an update below them. Two cards that each parked at
                          that corner by themselves painted one over the other, and
                          the later one hid the earlier one's actions. */}
                      <PaneCornerStack>
                        <SwitchAccountTabHost sessionId={session.id} shown={tabShown} />
                        {/* 2.1.3-beta.34 (lane UH, frames b and c): the
                            restore notice after an update, over the shown tab's
                            terminal at its top right. Inside this pane, not the row,
                            so it never covers the GitHub rail, and this pane is not
                            displayed while the Logs pane, the partner terminal, the
                            browser or the canvas is in front, whose Close or way back
                            button sits in that corner. One at a time (the shown tab's);
                            it reads the store, so it carries through a Go to. */}
                        {tabShown && <UpdateHandoverNotice />}
                      </PaneCornerStack>
                    </PaneFade>
                    {hasPartner && (
                      <PaneFade
                        covered={isShowingExcalidraw}
                        className="flex-1 flex flex-col"
                        style={terminalPaneStyle({ shown: isShowingPartner && !altPaneShowing, startsBehind: partnerStartsBehind })}
                        data-ux-id="cb-partner"
                      >
                        {/* The partner header (which terminal, and WHERE it
                            runs: the session's machine or This computer, the
                            switch between them, its folder, the way back) and
                            each open partner's shell: PartnerTerminalPane. */}
                        <PartnerTerminalPane
                          session={session}
                          inView={partnerInView}
                          open={partners.open}
                          agentName={agentName}
                          isActive={session.id === activeSessionId && view === 'sessions' && isShowingPartner && !altPaneShowing}
                          onShow={(place) => partnerView.show(session.id, place)}
                          onBack={() => partnerView.back(session.id)}
                        />
                      </PaneFade>
                    )}
                    {/* Alt-pane priority: Logs > Webview > Agent Canvas. Each
                        alternative pane replaces the underlying terminal panes.
                        Toggle buttons are independent so multiple flags can be
                        true; render only the highest-priority one. (The canvas
                        with no rendered content is the classic Excalidraw
                        scratchpad — spec D2.) */}
                    {isShowingLogs ? (
                      <LogsPane sessionId={session.id} />
                    ) : isShowingWebview ? (
                      <WebviewPane sessionId={session.id} isActive={session.id === activeSessionId} />
                    ) : isShowingExcalidraw ? (
                      <AgentCanvasPane
                        sessionId={session.id}
                        // Load-bearing, not cosmetic: the notes panel reports "the
                        // user has seen this round addressed" only from the pane
                        // that is actually on screen, and that report is what lets
                        // the agent close a round at all.
                        isActive={session.id === activeSessionId && view === 'sessions'}
                      />
                    ) : null}
                  </TabOnScreen>
                </div>
              )
            })}
          </div>
          {/* BUG-7: the GitHub FAB (absolute top-2 right-2) is a later sibling
              than the session content, so it painted over the draw pane's Close
              button. The FAB is irrelevant while drawing — suppress the whole
              panel when the active session is in draw mode. The browser pane
              has the same Close button in the same corner (the desktop proof
              for item 26 found the FAB intercepting its clicks), so it is
              suppressed there too. */}
          {/* #465: never for the Ask help session — this gate removes the FAB,
              the rail AND the Ctrl+/ toggle (the listener lives inside the
              panel), which is the whole GitHub surface. */}
          {activeSession
            && activeSession.kind !== 'ask'
            && !activeMissing
            && !excalidrawBySession[activeSession.id]?.isOpen
            && !webviewBySession[activeSession.id]?.isOpen && (
            <GitHubPanel sessionId={activeSession.id} />
          )}
        </div>
        {/* Per-session telemetry strip + command rows live BELOW the
            terminal/GitHub-panel row so they span the full content-column
            width and the GitHub panel ends above them. Rendered once for the
            ACTIVE session only -- switching tabs re-resolves these against
            `activeSession`. Shell-only sessions render a minimal variant of the
            strip — just a Restart control, no telemetry (the strip handles that
            internally). */}
        {activeSession && !activeMissing && (
          <SessionStatusStrip sessionId={activeSession.id} />
        )}
        {activeSession && !activeMissing && (
          <CommandBar
            key={activeSession.id + '-commandbar'}
            sessionId={activeSession.id}
            configId={activeSession.configId}
            sessionType={activeSession.sessionType === 'ssh' ? 'ssh' : 'local'}
            // #465: the Ask help session has no partner shell — it is a help
            // surface, not a workspace. Every other session keeps it.
            partnerEnabled={activeSession.kind !== 'ask'}
            isPartnerActive={partnerView.viewOf(activeSession.id).view !== 'agent'}
            onTogglePartner={() => togglePartner(activeSession.id)}
            partnerSessionId={partnerPtyIdOf(activeSession.id)}
            partnerInView={(() => { const v = partnerView.viewOf(activeSession.id).view; return v === 'agent' ? null : v })()}
            openPartners={partnerView.viewOf(activeSession.id).open}
            onShowPartner={(place) => partnerView.show(activeSession.id, partnerPlaceFor(activeSession, place))}
            parentSessionId={activeSession.id}
            mainPaneIsShell={!!activeSession.shellOnly}
            configCount={configs.length}
          />
        )}
      </div>
    )
  }

  // Show loading while checking setup status or loading config. Also hold
  // until logsWipe detection resolves: pickBootGate returns null while
  // logsWipeBytes === null, so rendering the shell here would flash an
  // ungated, interactive app for a few frames before a due gate (onboarding,
  // wipe) pops over it. No title bar here, so the screen draws the window's
  // own buttons and a drag bar (AppLoadingScreen).
  if (setupComplete === null || (setupComplete && (!configLoaded || logsWipeBytes === null))) {
    return <AppLoadingScreen />
  }

  // Show setup dialog on first run
  if (!setupComplete) {
    if (splashUp) return <><AppLoadingScreen /><AppReady word={false} /></>
    // "Use Codex only" is saved once the stores hold the loaded config, and
    // hands this run to the Codex setup page (setup-handoff.ts): a fresh
    // install meets it in the full flow anyway; a new computer pointed at an
    // existing resources folder is an upgrader, who never sees the
    // assistants page.
    return <SetupDialog onComplete={(outcome) => finishSetup(outcome, {
      loadConfig: loadAndHydrateConfig,
      handOffCodexSetup: () => setCodexSetupHandOff(true),
      stampSetupVersion: () => useAppMetaStore.getState().update({ setupVersion: __APP_VERSION__ }),
      close: () => { setSetupComplete(true); setNeedsCliSetup(false) },
    })} />
  }

  // Show setup dialog on version change — CLI not trusted
  if (needsCliSetup) {
    if (splashUp) return <><AppLoadingScreen /><AppReady word={false} /></>
    return <SetupDialog initialStep={2} onComplete={(outcome) => finishSetup(outcome, {
      handOffCodexSetup: () => setCodexSetupHandOff(true),
      stampSetupVersion: () => useAppMetaStore.getState().update({ setupVersion: __APP_VERSION__ }),
      close: () => setNeedsCliSetup(false),
    })} />
  }

  const handleTrainingClose = () => {
    setShowTraining(false)
    setShowTrainingAll(false)
    // Onboarding is handled by the useEffect above; no need to schedule it
    // here.
  }

  // The restore of the saved set: the resume prompt's Resume, and
  // (`afterUpdate`) the restore after an app update the
  // user chose Save sessions for, which asks nothing and carries each tab on
  // on its own account.
  const resumeSaved = (saved: SessionState, afterUpdate: boolean, report: 'update' | 'crash' | 'none' = 'none') => {
    // Every saved session, as before: one whose provider cannot
    // launch reopens as Not started and keeps its conversation, so a
    // Restart once the provider is on carries on.
    // What this start brings back, from the saved set itself (every
    // session in it reopens, Not started or not), before the restore
    // lands and before anything else can launch; with the live tabs
    // restored before it (2.1.3-beta.38, resumeLive).
    setRestoreTally({ sessions: [...liveBackRef.current, ...saved.sessions], detached: saved.detachedRemotes ?? [] })
    // ADR-009 (Lens C, R7): mark the restore in flight BEFORE clearing
    // the prompt, so a close before it lands keeps the saved file.
    restoreUnsettledRef.current = true
    beginRestoreRun()
    setPendingRestore(null)
    // P3.5: answered -- the file no longer keeps the offer (at once,
    // before the restore's own write).
    setUnansweredRestore(null)
    // 2.1.3-beta.34 (lane UH): its promise says whether it landed, which
    // the run (runRestored) waits for before it starts the tabs.
    // 2.1.3-beta.38 (fix round 1): in the saved order after a live restore;
    // and once it lands after a crash whose load found a session ended, the
    // restore notice says so (reportCrashRestore).
    hearFirstOutput(saved.sessions.map((s) => s.id))
    const { tabsIn, landed } = restoreForRun(saved, restoreUnsettledRef, { afterUpdate, ...(savedOrderRef.current ? { order: savedOrderRef.current } : {}) })
    runRestored(tabsIn, saved.sessions.map((s) => s.id), crashStoppedRef.current ? 'crash' : report)
    return landed
  }

  /** The restore is decided: the restoring turn stands from now (its cover is the run's), and the tabs the restore puts in the store are not yet there. */
  const beginRestoreRun = () => {
    setFrontCovered(true)
    setRestoreRunOn(true)
  }

  /** Once the restored tabs are in the store (not once their set is written: restoreForRun), bring them back behind the cover: the run
   *  (lib/restore-run.ts) starts them, the front tab first, three at a time. What ended is told to the notice after it (reportUpdateHandover), never
   *  before: the tabs have started by then. */
  const runRestored = (tabsIn: Promise<boolean>, ids: ReadonlyArray<string>, report: 'update' | 'crash' | 'none') => {
    void tabsIn.then(async (ok) => {
      const saved = new Set(ids)
      const store = useSessionStore.getState()
      // A tab that cannot open has nothing to bring back, so the cover draws none for it.
      const tabs = ok ? store.sessions.filter((s) => saved.has(s.id) && unavailableAssistantOf(s) === undefined).map((s) => s.id) : []
      if (tabs.length === 0) { stopHearing(ids); setRestoreRunOn(false); return }
      stopHearing(ids.filter((id) => !tabs.includes(id)))
      await restoreRunner.run({ ids: tabs, front: store.activeSessionId })
      if (report === 'update') await reportUpdateHandover(useSessionStore.getState().sessions)
      else if (report === 'crash') await reportCrashRestore()
    }).catch(() => { stopHearing(ids); setRestoreRunOn(false) })
  }

  // The cover stands a while after the run ends (0.5 s whole, 2 s with one kept; under the splash at least 0.8 s or until it is gone), then goes: the app is
  // there, and the tab in front says it is shown (useTellFrontShown). A run that was never drawn leaves no cover to hold. That is RestoreCoverHold, at the
  // end of this file: App returns early (loading, setup) and a hook of its own below those returns changes the order of its hooks between the loading
  // render and the next, which React refuses; a child has its own.

  // 2.1.3-beta.38 (crash recovery phase 3): at the restoring turn after a run
  // that did not quit, the live tabs are restored with nothing asked, each
  // on its own account (the restore after an update's, `afterUpdate`), and
  // the prompt then offers the rest alone. The rest stays offered on disk
  // meanwhile (the offer is the whole set until this restore's own save).
  // None left: the restore is the whole answer (resumeSaved). Fix round 1:
  // the offer's saved order is kept (savedOrderRef), so the rest's restore
  // puts each tab back where it was.
  const resumeLive = (offer: SessionState, live: ReadonlySet<string>) => {
    const parts = splitRestoreOffer(offer, live)
    setLiveAtOnce(null)
    savedOrderRef.current = offer.sessions.map((s) => s.id)
    if (!parts.rest) return resumeSaved(parts.live, true, 'crash')
    liveBackRef.current = parts.live.sessions
    restoreUnsettledRef.current = true
    beginRestoreRun()
    setPendingRestore(parts.rest)
    hearFirstOutput(parts.live.sessions.map((s) => s.id))
    const { tabsIn, landed } = restoreForRun(parts.live, restoreUnsettledRef, { afterUpdate: true, order: savedOrderRef.current })
    runRestored(tabsIn, parts.live.sessions.map((s) => s.id), 'crash')
    return landed
  }

  // A restore that asks nothing (after an update the user chose Save sessions for, and the live tabs after a crash) is due from the startup load: it takes
  // the restoring turn, and starts when that turn stands (below, after the chain is read).
  const unaskedRestore = pendingRestore !== null && (restoreAtOnce || liveAtOnce !== null)

  // First-launch gates each have an independent trigger (wipe detection IPC,
  // version compare, settings flags, staggered boot timers); without a shared
  // priority they mount simultaneously and stack, with DOM order deciding who
  // paints on top. Exactly one gate renders at a time — see pickBootGate.
  // Forced first-run harness gate. onboardingMeta is subscribed at the top of
  // the component (reactive) so the finish step's completion stamp
  // (settleOnboardingFinish) flips due->false and unmounts the harness on the
  // next render. Settings view kept minimal — the provider-choice when()s
  // only narrow the applicable set, never the due decision.
  // harnessRun: due for the full flow; or for the release notes (the harness
  // is also the notes surface), even though no step is outstanding; or for
  // this run's "Use Codex only", which hands the user to the Codex setup
  // page. 2.1.3-beta.42 (#825): the Codex page and the release notes are two
  // runs (the page first, ahead of the sessions; the notes after them), and a
  // notes run that carries an upgrade's machines page stays ahead whole.
  const harness = harnessRun({ fullFlowDue: deriveOnboarding(onboardingMeta, {}).due, whatsNewOnly, codexSetupHandOff, machinesPageDue: notesRunAhead })
  const onboardingDue = harness.due
  const bootGateState = {
    configLoaded,
    onboardingDue,
    onboardingBehind: harness.kind === 'notes' && !harness.ahead,
    savedSessionsUnread: !savedSessionsRead,
    restoring: unaskedRestore || restoreRunOn,
    logsWipeBytes,
    showTraining,
    showTrainingAll,
    tourActive,
    showGuidedConfig,
    showGitHubOnboarding,
    loggingConsentSeen: !loggingConsentDueNow,
    codexReconfirmDue: codexReconfirmDue({ armed: codexReconfirmArmed, shown: codexReconfirmShown, answered: codexAnsweredNow }),
    resumePending: pendingRestore !== null && !unaskedRestore,
    multiSpawnIntroDue,
    codexReplaceDue: codexReplaceArmed,
    helloCodexOpen: helloCodexTakeoverOpen,
    whatsNewDue: shouldShowWhatsNew(),
    githubOnboardingDue: isGitHubOnboardingDue(),
  }
  // bootChain: the gate that renders now, and for the Codex introduction
  // whether every gate above it has had its turn and whether it is its turn.
  const boot = bootChain(bootGateState)
  // The turn that stands, and the one that is DRAWN: none while the splash is up, so no page, prompt or Resume window is shown (or takes the focus) behind
  // it; each comes at splash-gone. What runs on its own (a restore with nothing asked) keeps the turn that stands.
  const turnGate = boot.gate
  const bootGate = shownGate(turnGate, splashUp)
  // The Codex introduction before its host opens it: a page due, not yet drawn (pageDueNotDrawn).
  const introAtTheGates = { due: helloCodexIsDue, gatesClear: boot.helloCodexGatesClear, open: helloCodexOpen !== null }
  // The restoring turn stands: start the restore that asks nothing, once (it is behind every page that decides how a session starts). RestoreStarter,
  // at the end of this file, is where its effect lives (not a hook of App's: see RestoreCoverHold).
  // The onboarding pages (unless they stepped aside for a terminal they
  // opened), the Multi Spawn page and the introduction's takeover or replay
  // cover the whole window. Behind them the app is inert: no Tab stop, click
  // or screen reader reaches the title bar, sidebar or sessions they hide
  // (VM audit, 2026-09-25: Tab walked out of the pages into hidden
  // controls), and the hidden title bar declares no drag regions over the
  // page's own bar and window buttons (styles.css). The
  // dialogs that open above them (the close dialogs) are outside it.
  const appCovered = (bootGate === 'onboarding' && !onboardingAside) || bootGate === 'restoring' || bootGate === 'codexReconfirm' || bootGate === 'multiSpawnIntro' || bootGate === 'codexReplace' || helloCodexShowing(helloCodexOpen, boot.helloCodexTurn && !splashUp)

  return (
    <ErrorBoundary>
      <div className="flex flex-col h-screen bg-base text-text">
        {/* What the splash is told (app:ready): a screen that needs the user is due, or nothing is restoring, or the run is under way (true while it is, false
            from its end: the cover stands a little longer). A restore decided and not yet landed counts as under way. */}
        <AppReady word={appReadyWord({ setupComplete, needsCliSetup, boot: bootGateState, restoring: restoreRunOn && (restoreView === null || restoreView.running) })} />
        {bootGate === 'restoring' && restoreView !== null && <RestoringCover view={restoreView} />}
        <RestoreCoverHold restoreRunOn={restoreRunOn} restoreView={restoreView} splashUp={splashUp} setRestoreRunOn={setRestoreRunOn} />
        <RestoreStarter turnGate={turnGate} pendingRestore={pendingRestore} restoreAtOnce={restoreAtOnce} liveAtOnce={liveAtOnce} restoreStartedRef={restoreStartedRef} resumeSaved={resumeSaved} resumeLive={resumeLive} />
        {/* What stands over the front tab: the run's cover, then whatever holds the launch dialogs, or a page due and not yet drawn. The tab says
            it is shown when none of these does. */}
        <FrontCover restoreRunOn={restoreRunOn} dialogsHeld={launchDialogsHeld(turnGate, splashUp)} pageDue={pageDueNotDrawn(turnGate, bootGateState, introAtTheGates)} />
        {bootGate === 'logsWipe' && logsWipeBytes !== null && (
          <LogsWipeModal totalBytes={logsWipeBytes} onComplete={() => setLogsWipeBytes(0)} />
        )}
        {bootGate === 'onboarding' && (
          <OnboardingRun
            run={harness}
            whatsNewOnly={whatsNewOnly}
            bootSeenVersion={bootSeenVersion}
            codexSetupOnly={harness.codexSetupOnly}
            onAsideChange={setOnboardingAside}
            onComplete={(startTour, extra) => {
              // The settle already stamped this run (the harness unmounts on
              // this render). Clear the notes-only arm explicitly: unlike the
              // full flow, nothing it writes is read back by deriveOnboarding,
              // so the gate would otherwise stay open on this state alone.
              // The Codex setup hand-off is cleared the same way: shown once.
              // 2.1.3-beta.42 (#825): a run clears only its own flag. The Codex page
              // and the notes are two runs, the page ahead of the sessions and the
              // notes after them: the page's end leaves the notes armed.
              if (harness.kind !== 'notes') setCodexSetupHandOff(false)
              if (harness.kind !== 'handoff') setWhatsNewOnly(false)
              // Launch the live-app tour if chosen.
              if (startTour) setTourActive(true)
              // Hello Codex's "Start a Codex session": New saved config with
              // Codex chosen, after the tour when one was chosen too (the
              // tour outranks the dialog in pickBootGate), and after the
              // resume prompt when saved sessions are waiting (held).
              if (extra?.startCodexSession) requestCodexSession()
            }}
          />
        )}
        {bootGate === 'guidedTour' && (
          <GuidedTour
            onClose={() => setTourActive(false)}
            onCreateConfig={() => {
              setTourActive(false)
              setShowGuidedConfig(true)
            }}
          />
        )}
        {showTipCard && bootGate === null && !splashUp && <TipCard onClose={() => setShowTipCard(false)} onNavigate={(v) => setView(v)} sidebarCollapsed={!sidebarOpen} />}
        {bootGate === 'githubOnboarding' && (
          <OnboardingModal
            onClose={dismissGitHubOnboarding}
            onSetup={() => {
              // Dismiss-and-navigate: persist seenOnboardingVersion and
              // open the GitHub settings tab so users immediately land where
              // they can sign in. The pendingSettingsTab handoff is required
              // because SettingsPage's activeTab is local state that
              // otherwise defaults to 'general' on mount.
              void dismissGitHubOnboarding()
              askSettingsTab('github')
              setView('settings')
            }}
          />
        )}

        {/* Suppressed under the guided tour and the first-config dialog too:
            the tour's centered steps paint a click-capturing full-viewport dim
            (z-60) over these (z-40/z-50), stranding a real decision prompt
            underneath. State is kept, so they surface once the overlay closes. */}
        {/* darwin: multi-account is Windows-only (Keychain token can't be
            isolated per profile), so never offer to capture a second account. */}
        {newAccountDetected && window.electronPlatform !== 'darwin' && bootGate === null && !splashUp && (
          <NewAccountPrompt
            email={newAccountDetected.email}
            onDismiss={() => setNewAccountDetected(null)}
            onAdd={async (name) => {
              const np = await window.electronAPI.accountProfiles.captureDetected(newAccountDetected.sessionId, name || undefined)
              await useAccountProfilesStore.getState().hydrate()
              if (np) useSessionStore.getState().updateSession(newAccountDetected.sessionId, { profileId: np.id })
              setNewAccountDetected(null)
            }}
          />
        )}

        {/* "Do you use Codex?" (bootGates: ahead of the sessions and the
            release notes, as a page that decides how a session starts). Yes
            hands the user to the Codex
            setup page: the harness, alone, for that page (codexSetupOnly),
            which outranks this gate once the answer is saved. */}
        {bootGate === 'codexReconfirm' && (
          <CodexReconfirmPage
            onShown={() => setCodexReconfirmShown(true)}
            onAnswered={(usesCodex) => {
              if (usesCodex) {
                noteCodexChosenOnUpgrade()
                setCodexSetupHandOff(true)
              }
              setCodexReconfirmArmed(false)
            }}
          />
        )}

        {bootGate === 'loggingConsent' && (
          <LoggingConsentPrompt />
        )}

        {/* A proper gate (bootGates: 'resume') rather than a surface that merely
            stepped around onboarding. It used to be gated on `bootGate !==
            'onboarding'` alone, so a launch that showed release notes painted
            this prompt over them. 2.1.3-beta.42 (#825): it comes before the
            release notes, and what asks nothing (after an update the user chose
            Save sessions for, the live tabs after a crash) is the restoring turn
            instead: every session back behind one cover (RestoringCover), each
            tab on its own account. */}
        {turnGate === 'resume' && pendingRestore && (
          bootGate === 'resume' && <ResumeSessionsPrompt
            sessions={pendingRestore.sessions}
            onResume={() => resumeSaved(pendingRestore, false)}
            onDontOpen={() => {
              const saved = pendingRestore
              setPendingRestore(null)
              setUnansweredRestore(null)
              useCommandBarStore.getState().reconcile(useSessionStore.getState().sessions.map((s) => s.id))
              // Discard the saved cards so the next boot doesn't re-prompt; the
              // conversations themselves stay resumable from inside Claude.
              // #397 round-2: cancel a pending autosave first so it can't rewrite
              // the discarded set into the file after the clear.
              cancelSessionAutosave()
              // rc.14 review F9: declining the CARDS must not forget the remotes
              // still running on their hosts -- hydrate the registry from the
              // declined state and persist it on its own.
              hydrateDetachedFromSavedState(saved)
              // 2.1.3-beta.38 (fix round 1): a session main kept for a declined
              // tab (its answer at the load did not come) ends now, as a closed
              // tab's does, rather than waiting for a tab that never comes.
              // 2.1.3-beta.42: and each declined remote tab its machine keeps
              // gets its left-running entry here, after the saved registry is
              // in and before the count and the save, so the section offers it
              // and the file keeps it.
              closeDeclinedTabs(saved)
              // Nothing more reopens: what this start brought back is the
              // live tabs restored before it (2.1.3-beta.38) and the
              // left-running remotes just kept.
              setRestoreTally({ sessions: liveBackRef.current, detached: useDetachedRemotesStore.getState().entries })
              // 2.1.3-beta.38: a tab open now is saved, not cleared with the rest.
              void persistAfterDontOpen()
            }}
            onRefresh={async () => {
              // The list is a boot-time snapshot; re-read the saved set so a
              // session restarted since launch shows up (#130). Keep the current
              // list on a transient empty read rather than dismissing the prompt.
              // Boot-only: a read that lands after the prompt was answered
              // (prev is null by then) never brings it back. P3.5: a tab
              // launched while the prompt was open is never offered again.
              try {
                const saved = await window.electronAPI.session.load() as SessionState | null
                const open = new Set(useSessionStore.getState().sessions.map((s) => s.id))
                setPendingRestore((prev) => refreshRestoreOffer(prev, saved, open))
              } catch (err) {
                console.error('[App] Resume refresh failed:', err)
              }
            }}
          />
        )}

        {/* Last in the boot chain (bootGates): the second page of one upgrade
            story — release notes, then this — and its per-row copy counts read
            the sessions the resume prompt has just brought back. */}
        {bootGate === 'multiSpawnIntro' && (
          <MultiSpawnStartupPage
            autoEnabledIds={multiSpawnAutoEnabled}
            tally={restoreTally}
            onDone={() => setMultiSpawnIntroDue(false)}
          />
        )}

        {/* O5: "Replace this sign-in with a Codex account" (bootGates:
            after the Multi Spawn page, before the Codex introduction). Shown
            once; the launches of sessions on that sign-in wait behind it. */}
        {bootGate === 'codexReplace' && (
          <CodexReplacePage onDone={() => setCodexReplaceArmed(false)} />
        )}

        {/* WP2 commit 6f: the Codex introduction outside onboarding. The
            host opens the one-time takeover on the first accounts snapshot
            that makes it due, once the boot gates are through and no dialog
            is open; it renders on its own turn (bootGate 'helloCodex'). A
            replay from the Feature Guide or the Accounts page shows here
            too, and writes the seen stamp only if the page was still due.
            Rendered BEFORE the close dialogs below, at z-50; they are on the
            top layer (WINDOW_CLOSE_Z), so they paint above it. */}
        <HelloCodexHost
          gatesClear={boot.helloCodexGatesClear && !splashUp}
          takeoverTurn={boot.helloCodexTurn && !splashUp}
          onStartSession={requestCodexSession}
        />

        <SshCloseDialog />
        {closeDialog && (
          // 2.1.3-beta.32 (lane L15):
          // the approved mockup's Update and restart, and Close the app.
          // Keep running saves the sessions (Save sessions before), Close
          // all closes them (Close sessions before).
          <KeepRunningDialog
            mode={closeDialog}
            // The tabs as the store holds them now. The
            // shell's own list skips changes that are not structural, such as
            // an SSH tab's run state; the dialog reads them once, when it opens.
            tabs={useSessionStore.getState().sessions}
            onKeepRunning={handleSaveAndClose}
            onCloseAll={handleCloseWithoutSaving}
            onCancel={() => { setCloseDialog(null); window.electronAPI.window.cancelClose() }}
          />
        )}
        {/* What End could not do by itself (Claude left running in a rootful
            container that needs a sudo password): the one surface for it. On
            the same top layer (WINDOW_CLOSE_Z) and AFTER both close dialogs,
            so it paints above them and has the keys (it can open while
            either is showing). */}
        <SshEndNoticeDialog />

        {/* On the top layer with the close dialogs (WINDOW_CLOSE_Z), above
            the onboarding pages and the introduction too. */}
        {isClosing && (
          <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} dim={0.97} testId="closing-overlay">
            {/* The window while it closes or updates: the waiting part's cover, there at once, on 97% of the scrim (the page behind must not read
                through its words). It says the steps main sends (app:step) and the window's own first one, Saving sessions. */}
            <ClosingCover updating={isUpdating} saves={closeSaves} />
          </DialogOverlay>
        )}
        {/* The app behind the window-covering surfaces (appCovered): inert
            while one of them shows. display: contents, so the layout is
            exactly what it was; the dialogs above them are siblings, not
            inside it. */}
        <div className="contents" inert={appCovered} data-testid="app-behind">
          <TitleBar sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} onOpenMachine={machineFocus.open} />
          <div className="flex flex-1 overflow-hidden">
            <Sidebar currentView={view} onViewChange={setView} collapsed={!sidebarOpen} tourActive={showTraining || showTrainingAll} onShowFirstRun={() => setShowGuidedConfig(true)} onShowTip={() => setShowTipCard((v) => !v)} />
            <main className="flex-1 flex flex-col overflow-hidden titlebar-no-drag">
              {/* One tab strip for the whole main window: the session tabs, then the
                  page tabs at its right end (the pinned pages, and the one page tab
                  that shows the rest). Always visible so a page is a peer of a
                  session, never a full-pane takeover. */}
              <TabBar
                activeView={view}
                openPageTabs={openPageTabs}
                pinnedPages={pages.pinned}
                onActivateSession={activateSessionTab}
                onActivatePage={(v) => setView(v)}
                onClosePage={closePageTab}
                onPinPage={pinPageTab}
              />
              <div className="flex-1 flex flex-col overflow-hidden min-h-0 relative">
                {/* The live app is always what's behind — the first-config flow is
                    the REAL config editor rendered as an overlay (below), so the
                    user sees the workbench while creating their first session.
                    (The old full-column GuidedConfigView is retired.) */}
                <TabOnScreen shown={sessionsShown}>{renderSessions()}</TabOnScreen>
                {/* Every open page tab is kept (PageHost): switching to a session
                    and back preserves its state; the page the page tab held is
                    closed when another replaces it, unless it holds unfinished
                    work (then it is pinned). A page that is not on
                    screen runs nothing. The one condition that shows a page also
                    tells TabOnScreen it is on screen: a drawer or popover left
                    open on a page the user switched away from holds no flag over
                    a session's pane. */}
                {panes.map((v) => {
                  const pageShown = view === v
                  return (
                    <PageHost key={`page-pane:${v}`} shown={pageShown} onKept={(on) => keepPage(v, on)} onKeptReader={(read) => keepPageReader(v, read)}>
                      <PageBody
                        page={v}
                        shown={pageShown}
                        actions={pageActions}
                        logsSession={v === 'logs' ? pendingLogsSessionId : null}
                        settingsTab={v === 'settings' ? pendingSettingsTab : null}
                        updateBusy={v === 'settings' && updateBusy}
                        machineFocus={v === 'machines' ? machineFocus.focus : undefined}
                        guideCard={v === 'help' ? guideCard : null}
                      />
                    </PageHost>
                  )
                })}
              </div>
            </main>
          </div>
          {/* Runtime footer spans the FULL app width (under the sidebar too) so
              CLI/version sits at the absolute bottom-left of the app -- a global
              status bar, distinct from the per-session statusline strip which
              lives above the command rows inside the terminal column. */}
          <div className="titlebar-no-drag shrink-0">
            <BottomBar currentView={view} onViewChange={setView} onUpdateRequested={handleUpdateRequested} />
          </div>
        </div>
        {bootGate === 'training' && (
          <TrainingWalkthrough
            onClose={handleTrainingClose}
            showAll={showTrainingAll}
            mode={showTrainingAll ? 'help' : 'first-run'}
          />
        )}
        {/* First-config creation (from the onboarding tour, the sidebar
            FirstRunCard, or the empty-state button). The REAL config editor over
            the live app — same create + launch path as the sidebar's New Session,
            so there is no behaviour drift and no dead controls (retires the old
            GuidedConfigView). */}
        {bootGate === 'guidedConfig' && (
          <ConfigEditor
            initialProvider={guidedConfigProvider}
            onCancel={() => { setShowGuidedConfig(false); setGuidedConfigProvider(undefined) }}
            onConfirm={async (data, password, sudoPassword, argSecret, launchAck) => {
              const { generateId } = await import('./utils/id')
              const config = { ...data, id: generateId() }
              useConfigStore.getState().addConfig(config)
              const notSaved = await saveConfigSecrets(config.id, { password, sudoPassword, argSecret })
              useAppMetaStore.getState().update({ hasCreatedFirstConfig: true })
              trackUsage('sessions.create-config')
              setShowGuidedConfig(false)
              setGuidedConfigProvider(undefined)
              const sessionId = launchConfig(useConfigStore.getState().configs.find((c) => c.id === config.id) ?? config)
              if (notSaved.length) tellSecretsNotSaved(sessionId)
              // The editor's ticked "confirm sign-in" covers exactly this
              // launch, never a later one.
              if (sessionId && launchAck) grantLaunchAcknowledgement(sessionId, launchAck.accountId)
              setView('sessions')
            }}
          />
        )}
        {/* Pre-spawn account launch gate: asks which account a session runs
            under on its first spawn (multi-account only). App-root so it
            overlays every view -- but NOT on top of a boot gate. It owns no
            turn in the sequence, so it is suppressed while a gate is up; it
            holds spawns awaiting a promise, and those simply keep waiting (no
            timeout on that path),
            so the queue surfaces intact once the chain clears. Without this a
            restore painted its per-session account pickers over the Multi Spawn
            startup page, which by design comes AFTER resume. The resume offer
            itself does not suppress it: a session launched while the offer is
            up shows its dialog (launchDialogsHeld, P3.5 VM finding V1). */}
        <AccountLaunchGate suppressed={launchDialogsHeld(turnGate, splashUp)} />
        {/* 2.1.3-beta.20 section 5 (frame 2): a helper tab whose account is
            not signed in on its machine asks how it signs in there. Same
            placement and suppression as the account gate beside it. */}
        <HostSignInNotice suppressed={launchDialogsHeld(turnGate, splashUp)} />
        {/* 2.1.3-beta.26: a key passphrase or a password the session helper's ssh asks for. 2.1.3-beta.42 (#825): not drawn while the
            sessions are restored, nor while the splash still covers the window (it can be up after the run has ended): a password field
            under either could not be seen and would take the keyboard. Not held at the launch turns: the Machines page asks here. */}
        <RemoteSignInDialog suppressed={splashUp || turnGate === 'restoring'} />
        {/* 2.1.3-beta.34: the app's state for Ask Conductor's read-only app_state tool, while it runs on Claude Code. */}
        <AskAppStatePublisher />
        {/* WP2: the per-launch confirm for an unverified sign-in (a
            provider's own home shared with other apps on this computer).
            Same placement and the same suppression rule as the account gate
            above. */}
        <LaunchAckConfirm suppressed={launchDialogsHeld(turnGate, splashUp)} />
        {/* 2.1.3-beta.36 (lane SVS): Sentinel's overlay opens from the title
            bar (TitleBar.tsx, beside Services) on a press, never by itself,
            so no boot gate can be painted over by it. */}
      </div>
    </ErrorBoundary>
  )
}
/** The one writer of the front-cover flag (hooks/useTellFrontShown.ts), a child of App for the reason RestoreCoverHold is. */
function FrontCover({ restoreRunOn, dialogsHeld, pageDue }: { restoreRunOn: boolean; dialogsHeld: boolean; pageDue: boolean }) {
  useFrontCovered(restoreRunOn, dialogsHeld, pageDue)
  return null
}

/**
 * The cover's hold (2.1.3-beta.42, #825): after the run ends the cover stands 0.5 s whole, 2 s with a session kept (under the splash, at least 0.8 s or until
 * it is gone), counted from the run's end, then goes. A child of App and not a hook in it: App returns early below its hooks, and a hook placed after those
 * returns is called on the render that gets past them and not on the loading render before it, so React stops the window with "Rendered more hooks than
 * during the previous render" (the first Restoring build did exactly that; every start of the built app stayed on its loading screen).
 */
function RestoreCoverHold({ restoreRunOn, restoreView, splashUp, setRestoreRunOn }: {
  restoreRunOn: boolean
  restoreView: RestoreView | null
  splashUp: boolean
  setRestoreRunOn: (on: boolean) => void
}): null {
  const restoreEndedAtRef = useRef<number | null>(null)
  useEffect(() => {
    if (!restoreRunOn || restoreView === null || restoreView.running) { restoreEndedAtRef.current = null; return }
    restoreEndedAtRef.current ??= Date.now()
    // The hold counts from the run's end; the splash going sooner shortens it to the time already held (splashUp is a dependency).
    const hold = restoreView.drawn ? Math.max(0, coverHoldMs({ kept: restoreView.kept, splashUp }) - (Date.now() - restoreEndedAtRef.current)) : 0
    const timer = setTimeout(() => { restoreEndedAtRef.current = null; restoreRunner.release(); setRestoreRunOn(false) }, hold)
    return () => clearTimeout(timer)
  }, [restoreRunOn, restoreView?.running, restoreView?.kept, restoreView?.drawn, splashUp])
  return null
}

/** The restore that asks nothing, started once when the restoring turn stands (a child for the reason RestoreCoverHold is). */
function RestoreStarter({ turnGate, pendingRestore, restoreAtOnce, liveAtOnce, restoreStartedRef, resumeSaved, resumeLive }: {
  turnGate: BootGate | null
  pendingRestore: SessionState | null
  restoreAtOnce: boolean
  liveAtOnce: ReadonlySet<string> | null
  restoreStartedRef: { current: boolean }
  resumeSaved: (saved: SessionState, afterUpdate: boolean, report?: 'update' | 'crash' | 'none') => unknown
  resumeLive: (offer: SessionState, live: ReadonlySet<string>) => unknown
}): null {
  useEffect(() => {
    if (turnGate !== 'restoring' || restoreStartedRef.current || !pendingRestore) return
    if (restoreAtOnce) {
      restoreStartedRef.current = true
      void resumeSaved(pendingRestore, true, 'update')
    } else if (liveAtOnce) {
      restoreStartedRef.current = true
      void resumeLive(pendingRestore, liveAtOnce)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnGate, pendingRestore, restoreAtOnce, liveAtOnce])
  return null
}
