// 2.1.3-beta.34 (freeze tracking): first, so every module loaded after it has
// its program starts, sync file calls and JSON work timed (main-thread-timing.ts).
import './main-thread-timing-install'
import { app, BrowserWindow, ipcMain, dialog, session, shell, powerMonitor, screen } from 'electron'
import { join } from 'path'
import { homedir } from 'os'
import { mkdirSync, readFileSync, realpathSync } from 'fs'
import { registerPtyHandlers } from './ipc/pty-handlers'
import { createSplashWindow, closeSplashWindow, revealAppWindow, splashWord, appPageQuery, withSplashFlag, noteAppPageLoaded } from './splash-window'
import { APP_WINDOW_MIN_WIDTH, APP_WINDOW_MIN_HEIGHT } from './splash-plan'
import { showWhenReady } from './first-show'
import { drawAfterShow } from './first-draw'
import { registerAccountWebHandlers } from './ipc/account-web-handlers'
import { sweepAbandonedProfiles } from './account-web/sign-in'
import { setSignInWindowsQuitting } from './account-web/in-app-sign-in'
import { warnAboutOrphanedSharedPartitions } from './account-web/orphan-partitions'
import { killAllPty, gracefulExitAllPty, isSessionWritable, routeHookTranscriptPath, noteCodexHookEvent, isCodexPtySession, codexRolloutForSessionContext, applyLoggingSwitches, resizePty, savedConfigLoggingOff } from './pty-manager'
import { appMachineConversations, createMachineConversations, setAppMachineConversations } from './logging/machine-conversations'
import { gatewayTokenProvider } from './sessions/launch-bindings'
import { keptProviderOf } from './sessions/kept-launches'
import { carryTranscriptReported } from './sessions/carry-doors'
import { submitRetry, submitMarker, providerOfSession, heldScreenFor } from './session-input'
import { isRemoteHelperTab, remoteTabConversationFiles, resumeMachineReach, sendRemoteFlowState, suspendMachineReach } from './remote-helper'
import { atomicWriteFileSync } from './atomic-write'
import { readsHookReply, startDecisionInbox, type DecisionInboxRecordItem, type RouteReading } from './canvas/decision-inbox'
import { registerResumeHandlers } from './ipc/resume-handlers'
import { registerCliHandlers } from './ipc/cli-handlers'
import { registerClipboardHandlers } from './ipc/clipboard-handlers'
import { registerPasteHandlers, sessionWhere } from './ipc/paste-handlers'
import { registerAppHomeHandlers } from './ipc/app-home-handlers'
import { registerAppReadyHandlers } from './ipc/app-ready-handlers'
import { registerOfferStandingHandlers } from './ipc/offer-standing-handlers'
import { startBrowserStoreRewrite } from './browser-store/wiring'
import { registerAgentToolsHandlers } from './ipc/agent-tools-handlers'
import { sayStep, setStepWindow } from './app-steps'
import { buildAndSetAppMenu } from './app-menu'
import { registerLogs2Handlers, registerLogsWipeHandlers } from './ipc/logs2-handlers'
import { initIndexingGaps, flushIndexingGaps } from './logging/indexing-gaps'
import { registerCanvasHandlers } from './ipc/canvas-handlers'
import {
  registerCccUxSchemePrivileges,
  registerCccUxProtocolHandler,
  installCanvasFrameNavigationGuard,
  installCanvasPermissionGuard,
} from './canvas/ccc-ux-protocol'

import { startStatuslineWatcher, healGlobalStatusline } from './session-signals/status-file'
import { setTranscriptPathSink, setStatuslineUsageSink, setStatuslineModelSink } from './session-signals/status'
import { recordLiveUsageForSession, setClaudeAccountDataAllowed, setClaudeSignInProblem, setClaudeSignInProblems, setLiveUsageTranscriptProfile, setLiveUsageSessionReports, setProviderUsageSource, startAccountUsageChecker, stopAccountUsageChecker } from './usage/account-usage'
import { markRunUsed } from './usage/account-usage'
import { setRunEndedListener } from './usage/run-ended'
import { pruneRemovedAccountsUsage, setUsageCheckerTurnHook, setUsageRepairBuild } from './usage/account-usage'
import { throwawayExpiryTurn, type ThrowawayExpiryDeps, type ThrowawayRegistryAccount } from './throwaway-expiry'
import { localDay } from '../shared/account-types'
import { readClaudeSignInProblem, readClaudeSignInProblems } from './account-auth-info'
import { sessionLaunchedWithoutAppStatusLine } from './hooks/per-session-settings'
import { getProvider, providerMembers, tryGetProvider } from './providers'
import { composeProviders, flushPendingProviderCliKills } from './providers/compose'
import { initAccountRegistry, reconcileLegacyAccountStores, getConsumerLeases } from './provider-account-registry'
import { initProviderAccounts, getAccountsService, runStartupProviderMigrations, followResourcesDirectory, discoverProvidersAtStart, providerOnNow, profileProviderId, markRegistryThrowawayExpired, makeRegistryInactiveForItsDay } from './provider-accounts'
import { webSignInFinished } from './account-signed-in'
import { onWebSignedIn } from './account-web/signed-in'
import { probeClaudeCliVersion, peekClaudeCliVersion, setClaudeCliProbeAllowed, claudeCliProbeAllowed } from './claude-cli-version'
import { startClaudeAtBoot } from './claude-start-lookup'
import { startClaudeProfileRead } from './login-env'
import { profileReadWantedAfterStartLookup } from './profile-read-at-start'
import { armSpawnFoldersAhead } from './spawn-folders-ahead'
import { findClaudeOnWindowsAsync, claudeOnWindowsPathAsync } from './claude-cli-probe'
import { refreshWindowsPath } from './windows-path-refresh'
import { providerProbeRefusal } from './provider-launch-gate'
import { providerUseWithoutLease } from './provider-in-use'
import { registerDebugHandlers, registerAccountLogFolderHandlers } from './ipc/debug-handlers'
import { registerUpdateHandlers } from './ipc/update-handlers'
import { adoptRenamedRepoIfLive } from './github-update'
import { installClientCertificatePolicy } from './client-certificate'
import { keepSpellCheckLocal } from './spell-check'
import { focusExistingWindow } from './second-instance'
import { askRelaunch, endSessionsForClose, relaunchOnce, relaunchOptions, relaunchWanted, SESSION_CAP_MS, windowHiddenForClose, windowMade } from './close-sessions'
import { registerSetupHandlers, getResourcesDirectory, getDataDirectory } from './ipc/setup-handlers'
// Direct from data-paths, not the handlers barrel: this runs at module scope
// before app-ready, so it must not pull the IPC registration side of that module
// in ahead of time.
import { devSessionDataDir, onResourcesDirectoryChanged, dataFoldersUnreadable, savedFoldersNotUsed } from './data-paths'
import { folderOwnerStep, settingsFileStop } from './folder-owner-start'
import { fullLocalAppData } from './dev-data-root'
import { ensureHelpWorkspace } from './help-workspace'
import { registerScreenshotHandlers } from './ipc/screenshot-handlers'
import { startPicturesSweep } from './pictures-sweep'
import { registerDiagnosticsHandlers } from './ipc/diagnostics-handlers'
import { registerWebviewHandlers } from './ipc/webview-handlers'
import { registerTerminalLinkHandlers } from './ipc/terminal-link-handlers'
import { closeAllWebviews } from './webview-manager'
import { closeAllAccountPanes, closeAccountPanesForProfile } from './account-web/account-pane'
import { onPartitionRevoked } from './account-web/partition-revocation'
import { removeWebSession } from './account-web/session-store'
// WP2 PR 4, P4.6 (row 58): a Codex account's chatgpt.com web session.
import { wireCodexWebArchive, wireCodexWebSession } from './account-web/codex-web-wiring'
import { privateWindowCommandNow } from './account-web/private-window'
import { setPrivateWindowSource } from './account-web/private-window-source'
import { wireClaudeWebSession } from './account-web/claude-web-wiring'
import { registerInsightsHandlers } from './ipc/insights-handlers'
import { killInsightsPty } from './insights-runner'
import { registerNotesHandlers } from './ipc/notes-handlers'
import { registerVisionHandlers } from './ipc/vision-handlers'
import { registerConfigHandlers } from './ipc/config-handlers'
import { registerAccountProfilesHandlers } from './ipc/account-profiles-handlers'
import { registerAccountsHandlers } from './ipc/accounts-handlers'
import { createSetupTokens, setAppSetupTokens, appSetupTokens } from './setup-token'
import { setupTokenDeps } from './setup-token-app'
import { migrateProfilesToHomeLayout, cleanupSessionHomes, syncPrimaryCredentialsWithGlobal, removeStoredSignInCopies, repairSharedProjectJunctions, startOwnerOnlyCredentialFolders, hardenDirsAheadOfExit, getPrimaryProfileId, getProfilesRoot, getProfileConfigDir, isValidProfileId } from './account-profiles'
import { listProfiles, updateProfilesStrict } from './account-profiles'
import { initSessionAccounts, SESSION_ACCOUNTS_FILE } from './session-accounts'
import { initConfigAccounts, seedConfigAccountsOnLoad, forgetConfigsNotIn, CONFIG_ACCOUNTS_FILE } from './config-accounts'
import { initTabLaunchAccounts, TAB_LAUNCH_ACCOUNTS_FILE } from './remote-helper/tab-launch-account'
import { lookWhenFront, noteCardsOnLoad } from './remote-helper/cards-note'
import { secureOwnerOnlyFolders, secureScriptFoldersRule } from './owner-only-folders'
import { secureScriptFolders, scriptFoldersDeployed } from './script-folders'
import { startCodexHookFolders, codexHookFoldersSettingsChanged } from './codex-hook-folders'
import { startCodexUserSkills, codexUserSkillsSettingsChanged } from './canvas/codex-user-skills'
import { runFirstRunCapture } from './first-run-accounts'
import { backupRealClaudeOnce, removeSnapshotSignIns } from './claude-backup'
import { registerCloudAgentHandlers } from './ipc/cloud-agent-handlers'
import { registerLegacyVersionHandlers } from './ipc/legacy-version-handlers'
import { registerMemoryHandlers } from './ipc/memory-handlers'
import { initTokenomics, shutdownTokenomics, getTokenomicsSupervisor, noteTokenomicsSessionAccount, applyTokenomicsSettings, isTokenomicsAsleep, tokenomicsEnabledIn } from './tokenomics/tokenomics-service'
import { createTranscriptAttribution, profileOfTranscript, type TkProfileFolders } from './tokenomics/tk-attribution'
import { getClaudeProfileId, sessionsOnProfile, sessionAccountProfile } from './claude-account-identity'
import { registerTokenomics2Handlers } from './ipc/tokenomics2-handlers'
import { registerGitHubHandlers } from './ipc/github-handlers'
import { registerHooksHandlers } from './ipc/hooks-handlers'
import { registerServiceHealthHandlers } from './ipc/service-health-handlers'
import { registerMachinesHandlers, getMachinesSource } from './ipc/machines-handlers'
import { logMachines, recordedMachineDids, registerRemoteMachinesHandlers } from './ipc/remote-machines-handlers'
import { initSessionHelper, setClaudeVersionSource, noteSessionHelperTabs, noteSessionHelperWindow, shutdownSessionHelper, holdQuitForSessionHelper, sessionHelperServiceState, sessionHelperKeptIds, sessionHelperKeptHookFolders, loadOrHelperRecords } from './session-helper/app-wiring'
import { endLeftoverConsoleHostsAtStart } from './console-host-leftovers'
import { createServiceRegistry, createServiceStateLog, createServicesPublisher } from './services/service-registry'
import { PtyIntegrityMonitor, setPtyIntegrityMonitor, getPtyIntegrityMonitor } from './services/pty-integrity-monitor'
import { registerProviderAccountsHandlers } from './ipc/provider-accounts-handlers'
import { registerFirstSetupHandlers } from './ipc/first-setup-handlers'
import { registerProgramUpdateHandlers } from './ipc/program-update-handlers'
import { registerCodexReviewHandlers } from './ipc/codex-review-handlers'
import { registerExeHandlers, stopAllCapturedRuns } from './ipc/exe-handlers'
import { registerAskHandlers, stopAskAnswers } from './ipc/ask-handlers'
import { registerRegistryHandlers } from './ipc/registry-handlers'
import { sentinelModelDataChanged } from './sentinel/index'
import { refreshModelRegistry, getRegistry as modelRegistry } from './model-registry-service'
import { whereServedModelOf } from '../shared/model-registry'
import { startSentinel } from './ipc/sentinel-handlers'
import { registerChannelHandlers } from './ipc/channel-handlers'
import { registerWatchdogHandlers } from './ipc/watchdog-handlers'
import { initWatchdogManager, getWatchdogManager } from './watchdog/watchdog-manager'
import { startRulesEngine } from './channel-rules'
import { startLedgerCleanup } from './channel-ledger'
import { startLeftoverSweep } from './leftover-sweep'
import { startEffortTracker } from './effort-tracker'
import { startCanvasMarkerQueue } from './canvas/canvas-marker-delivery'
import { startAttentionSource } from './attention-source'
import { startJankDetector } from './jank-detector'
import { shutdownFileThreads, fileThreadsHeldAtQuit } from './file-thread'
import { flushConfigSavesAtQuit } from './config-saves'
import { startFreezeWatchdog, stopFreezeWatchdog, quitGuard, takeStackCapture, watchdogState, isPrereleaseVersion, appendLine, readPcLoad, lastHang, noteWindowSpan, HEARTBEAT_FILE, hangStateForTest, stickDriveForTest, e2eHooksOn } from './freeze-watchdog'
import { watchWindowResponsiveness, windowStateDuring, readRendererLongTasks, setWindowSpanListener } from './window-watch'
import { holdMainThreadForTest, reportUserWaitFlag } from './main-thread-timing'
import { instanceRecordPath } from './session-helper/install'
import { startFreezeRecord, stopFreezeRecord, freezesToday, noteSystemSleep, noteDisplayChange, noteDisplayAfterInput } from './freeze-record'
import { startFreezeWeek, freezeWeekNow, noteFreezeForWeek, noteHourlyProcs } from './freeze-week'
import { minuteCounts, startLogMinute, workerNamesByPid } from './log-minute'
import { noteDisplayEvent, noteWindowState, watchDisplays, watchHookMarks, watchLock, watchSignIns, windowStateOf } from './log-marks'
import { workAtWork } from './background-context'
import { runningIds, accountOf, accountWrittenAt } from './sessions/session-directory'
import { readPoolWatch } from './poolwatch-read'
import { HooksGateway } from './hooks/hooks-gateway'
import { setGateway, getGateway, onGateway } from './hooks'
import { startSessionSignals, onHookEvent, transcriptPath } from './session-signals'
import { hooksHeard } from './session-signals/hooks'
import { ServiceSupervisor } from './services/service-supervisor'
import { forkHooksChild } from './services/fork-hooks-child'
import { start as startLoopStallMonitor, stop as stopLoopStallMonitor } from './services/loop-stall-monitor'
import { initLogging, shutdownLogging, getTranscriptBinder, getLogSupervisor, applyLogRetention } from './logging/logging-service'
import { backfillCompanionDirsAsync, nodeFsCompanionDeps } from './logging/companion-dir'
import { cleanupStaleHookEntries, cleanupStaleMcpConfigs } from './hooks/boot-cleanup'
import { isSentinelEnabled } from '../shared/sentinel-enabled'
import { resolveHooksPort } from './hooks/hooks-types'
import { fetchModelPricing } from './tokenomics/tk-pricing'
import { killAllAgents, stopBackgroundAgentRuns } from './cloud-agent-manager'
import { startServiceStatusPoller, stopServiceStatusPoller, registerServiceStatusHandlers, refreshServiceStatus } from './service-status'
import { initUpdateWatcher, stopUpdateWatcher, getProjectRootPath, isPackagedApp } from './update-watcher'
import { startUpdateServer, stopUpdateServer } from './update-server'
import { peekSessionState, hasSavedSessionState, durableSavesSettled, SessionState } from './session-state'
import { createAppSessionDurability } from './app-session-durability'
import { getConfigDir, snapshotConfig, proveConfigDirOffThread, readConfig, readConfigChecked } from './config-manager'
import { followResourcesDirectoryChanges, recoverFirstRunConfig } from './config-dir-follow'
import { stopGlobalVision, killSpawnedBrowser, cleanupLegacyVisionMarkers, endRecordedVisionBrowser, refuseVisionStartsAtQuit } from './vision-manager'
import { startVisionAtBoot, applyVisionSwitch, noteVisionResume, onVisionBrowserChange, visionBrowserState } from './vision-switch'
import { holdVisionOffForDevRun } from './conductor-tools-switch'
import { exitOnSigterm, onHardExit } from './hard-exit'
import { stopGitHubSync, sendToAppWindow } from './github/sync-lifecycle'
import { startConductorMcpServer, stopConductorMcpServer, isMcpServerRunning, getMcpPort, resetConductorMcpPort, setToolSessionWhere } from './conductor-mcp-server'
import { createMcpKeeper } from './services/mcp-relaunch'
import { loadWindowState, clampToVisibleDisplay, saveWindowStateFor } from './window-state'
import { createWindowHome, canPlaceWindows, type WindowHome, type HomeScreen, type HomeWindow } from './window-home'
import { windowHearing } from './window-hears'
import { registerWindowSettledHandler } from './ipc/window-settled-handlers'
import { registerCredentialHandlers } from './ipc/credentials-handlers'
import { resolveConductorMcpPort } from '../shared/mcp-ports'
import { IPC } from '../shared/ipc-channels'
import { safeExternalHttpsHref } from '../shared/safe-url'
import { CSP_POLICY } from '../shared/csp-policy'
import { PROVIDER_IDS } from '../shared/providers/ids'

import { migrateRegistryKeys } from './registry'
import { installGlobalErrorHandlers, logInfo, logWarn, logError, closeDebugLogger, getLogDir, writeLogNow } from './debug-logger'
import { logAt } from './log-at'
import { createCloseCoordinator, onAllWindowsClosed } from './window-close-coordinator'
import { trackIpcCalls, watchIpcMessages } from './ipc-call-tracking'
import { logNamesChanged, setLogNames } from './log-facts'
import { accountAliasesOf } from './remote-helper/host-accounts'
import { canonicaliseEmail } from '../shared/account-chip-color'
import { APP_NAME } from '../shared/app-name'
import { startFolderLine } from './first-setup-folder'
import { finishWaitingFolderMove, folderMoveWaiting } from './first-setup-move'
import { stopAssistantRun, runSignInTerminal, stopSignInTerminals } from './assistant-run'

// Install global error handlers that log to file
installGlobalErrorHandlers()

// Each IPC call the main process begins is noted by its
// channel's name, before any handler or window exists, so the [jank] line of
// a stall over 5 s names the last one (jank-detector.ts).
trackIpcCalls(ipcMain)
app.on('web-contents-created', (_event, contents) => watchIpcMessages(contents))

// #397: the cross-exit session-state durability core. `session:save` routes every
// renderer writer (autosave, account flush, GitHub flush, Save-&-Close) through
// saveEnriched — enriching each Claude session's exact resume target from the live
// transcript binder — so EVERY persisted file is resumable, not only the graceful
// close (Group 1), and the old autosave-clobber race dissolves. flushOnExit persists
// the cached state on any non-graceful exit (Group 2); `session:clear` goes through
// the core's clear, which removes the saved file and drops the cache whatever the
// removal did, so the flush never resurrects a discarded set (F1; fixer 11). The
// binder is read lazily per call — it may init after this module loads.
// Composed from main's live sources in app-session-durability.ts (tested there).
const sessionDurability = createAppSessionDurability()
// 2.1.3-beta.37 (crash recovery, phase 2): what the session:load step answers
// also seeds the config accounts record: each config that has no entry takes
// the account its saved tab names, before the user can answer Don't open
// (config-accounts.ts). The same state is answered; nothing more is read.
// 2.1.3-beta.38 (crash recovery phase 3): when the saved file is missing or
// does not read after a run that did not quit, the session helper's records
// answer the tabs instead (session-helper/app-wiring.ts loadOrHelperRecords);
// a saved file that reads is answered as it is.
sessionDurability.loadNewest = seedConfigAccountsOnLoad(loadOrHelperRecords(sessionDurability.loadNewest))
// 2.1.3-beta.42 (lane REACH41, PR 5): and what it answers is where main first reads the left-running cards (remote-helper/cards-note.ts).
sessionDurability.loadNewest = noteCardsOnLoad(sessionDurability.loadNewest)

// Multi-instance (dev alongside prod): a dev build must NOT share prod's data
// dir (CONFIG/sessions/transcripts/profiles). Point it at a dedicated dev root
// BEFORE anything reads the data dir or forks a worker (workers inherit this
// env). The ccc launcher may set it too — respect an existing value. No-op for
// a packaged (prod) build, so production behaviour is completely unchanged.
if (!app.isPackaged && !process.env.CCC_DEV_DATA_DIR) {
  const base =
    process.platform === 'darwin'
      ? join(homedir(), 'Library', 'Application Support', 'Claude Conductor')
      : process.platform === 'linux'
        ? join(homedir(), '.claude-conductor', 'data')
        : join(fullLocalAppData(process.env) ?? join(homedir(), 'AppData', 'Local'), 'Claude Command Center')
  process.env.CCC_DEV_DATA_DIR = join(base, 'dev')
}

// ...and point Electron's SESSION data at the dev root too (#261). `persist:`
// partitions live under `sessionData`, which defaults to `userData`, so without
// this a dev instance wrote the per-account claude.ai web sessions (#216) into the
// very same %APPDATA%\claude-conductor\Partitions a PROD install uses — dev and
// prod shared them, signing out in one revoked the other, and `ccc --clean` left a
// live sessionKey on disk because the partition was never under the dev data dir.
//
// MUST be before app-ready and before any session exists, which is why it sits at
// module scope next to the block above. Dev/E2E only: `devSessionDataDir` returns
// null for a packaged build, so production keeps Electron's default and nobody
// gets logged out by a path move.
const devSessionDir = devSessionDataDir(process.env, app.isPackaged)
if (devSessionDir) {
  try {
    mkdirSync(devSessionDir, { recursive: true })
    app.setPath('sessionData', devSessionDir)
    // Logged via logInfo, NOT console.log: debug-logger does not patch console or
    // hook stdout, so a console line reaches the terminal and the `ccc` tee but
    // never the debug log an operator actually reads — and it is absent entirely
    // under a bare `npm run dev`. The failure mode here is invisible otherwise:
    // partitions just appear in the shared location and nothing says they did.
    logInfo(`[setup] Dev session data redirected to: ${devSessionDir}`)
    // Both web-session partition prefixes (P4.6): account-web/orphan-partitions.ts.
    warnAboutOrphanedSharedPartitions(() => app.getPath('userData'), devSessionDir)
  } catch (err) {
    // Not fatal: worst case partitions land in the default location, which is
    // exactly the pre-#261 behaviour. Say so rather than failing to boot.
    logError(`[setup] could not redirect dev sessionData to ${devSessionDir}: ${(err as Error)?.message ?? err}`)
  }
}

// Migrate registry keys from old "Claude Conductor" → new "Claude Command Center"
migrateRegistryKeys()

// Agent Canvas serving scheme (ccc-ux://). Privilege registration is only
// honoured BEFORE app ready, so it lives here at module scope; the actual
// protocol handler is installed inside whenReady, before any window exists.
registerCccUxSchemePrivileges()

let mainWindow: BrowserWindow | null = null
// rc.14 review F2/F3: ONE decision for "may the app go away", shared by the
// window's close event and the app's before-quit (window-close-coordinator.ts).
// The teardown body is assigned where the app wiring lives (see before-quit);
// the coordinator exists before any window so its IPC listeners can be
// registered once per process (registerMainWindowIpc).
let quitTeardown: () => void = () => {}
const closeCoordinator = createCloseCoordinator({
  hasWindow: () => !!mainWindow && !mainWindow.isDestroyed(),
  askRenderer: () => {
    // 2.1.3-beta.34 (freeze tracking): while the window asks, CONFIG is
    // hardened off the main thread, so the quit's last writes start no
    // icacls on it (account-profiles hardenDirsAheadOfExit). Not waited for.
    try { void hardenDirsAheadOfExit([getConfigDir()], 10_000) } catch { /* the writes harden it themselves */ }
    mainWindow?.webContents.send('window:closeRequested')
  },
  closeWindow: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close() },
  quit: () => { app.quit() },
  teardown: () => { quitTeardown() },
})
// The one place the app asks Electron to start it again once it has exited (a launch during the user's close, or after the quit teardown ran): Electron cannot
// take app.relaunch() back, and two would start the app twice, so it is made once however many ask. An AppImage names its own file (relaunchOptions).
function makeRelaunch(why: string): void {
  try {
    if (relaunchOnce(() => app.relaunch(relaunchOptions(process.env, process.argv)))) logInfo(`[main] ${why}: relaunch asked`)
  } catch (err) {
    logError(`[main] the relaunch ${why} asked for failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}
let _hooksSupervisor: ServiceSupervisor | null = null
function setHooksSupervisor(s: ServiceSupervisor): void { _hooksSupervisor = s }
function getHooksSupervisor(): ServiceSupervisor | null { return _hooksSupervisor }

// The running build with its full prerelease suffix, baked at build time
// (as github-update.ts reads it); app.getVersion() where it is not.
declare const __APP_VERSION__: string
function runningBuild(): string {
  try { if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__) return __APP_VERSION__ } catch { /* not defined here */ }
  return app.getVersion()
}

// rc.14 review F3: everything in here registers a
// PROCESS-GLOBAL ipcMain listener. On macOS the app outlives its last window
// and the dock click calls createWindow() again; a second ipcMain.handle() for
// a channel THROWS (Electron rejects duplicate handlers), which left the
// reopened window hidden and unloaded -- or crashed the app through the
// rethrowing uncaught-exception handler. So this runs ONCE per process, not
// once per window. Every handler reaches the window through the module-level
// `mainWindow` (never a closure over one createWindow() call), and the
// close-dialog state lives in `closeCoordinator` for the same reason.
let windowIpcRegistered = false
function registerMainWindowIpc(): void {
  if (windowIpcRegistered) return
  windowIpcRegistered = true
  // Renderer calls this after saving sessions and graceful exit
  ipcMain.on('window:allowClose', () => closeCoordinator.onAllowClose())

  // Renderer calls this when user cancels the close dialog
  ipcMain.on('window:cancelClose', () => closeCoordinator.onCancelClose())

  // Window control IPC
  ipcMain.on('window:minimize', () => mainWindow?.minimize())
  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow?.maximize()
    }
  })
  // Window close is handled via IPC to support graceful shutdown
  // The renderer calls 'window:requestClose' which triggers graceful exit,
  // then calls 'window:forceClose' to actually close
  ipcMain.on('window:close', () => mainWindow?.close())
  ipcMain.on('window:forceClose', () => {
    // #397 Group 2: destroy() bypasses the 'close' event and the graceful save;
    // persist the last-known session state before the window is torn down.
    sessionDurability.flushOnExit('window:forceClose')
    if (mainWindow) {
      mainWindow.destroy()  // Force close without triggering close event
    }
  })
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false)
  // #848: the window asks whether its size has settled (window-home.ts).
  registerWindowSettledHandler(() => mainWindow, () => windowHome)

  ipcMain.handle('dialog:openFolder', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: 'Select Working Directory'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  registerClipboardHandlers(() => mainWindow)
  // ADR-032: the clipboard image paste's one channel (paste:imageKey).
  registerPasteHandlers(() => mainWindow)
  // 2.1.3-beta.38 (the remote tool list, ADR-046): the Conductor tool server
  // reads a session as remote by the same reading the paste uses.
  setToolSessionWhere(sessionWhere)
  registerAppHomeHandlers(() => mainWindow)
  // 2.1.3-beta.38: the Agent tools page's one reading (the sessions using each tool).
  registerAgentToolsHandlers(() => mainWindow)
  // 2.1.3-beta.42 (WAIT42 PR 5): the one window that hears the steps of a close or an update (app-steps.ts), read per call.
  setStepWindow(() => mainWindow)
  // 2.1.3-beta.42 (WAIT42 PR 6, #825): the one word the app's window says to the splash (app:ready, one boolean), from the window's main frame only.
  registerAppReadyHandlers(() => mainWindow, splashWord)
  // 2.1.3-beta.43 (lane WEBS43): the same word starts the one save of the browser's stores of an earlier version (browser-store/wiring.ts says when).
  registerAppReadyHandlers(() => mainWindow, startBrowserStoreRewrite())

  // Encrypted credential storage using safeStorage. save/delete are keyed to the
  // app's own id shape (credentials-handlers.ts): a renderer can address the
  // SSH/sudo/argsecret/cmdsecret namespaces of a real config or command and
  // nothing else, so it cannot overwrite or delete an arbitrary key (private
  // advisory, 2026-08-22).
  registerCredentialHandlers(() => mainWindow) // read per call: follows a re-created window, refused while there is none

  // No 'credentials:load' handler: a credential's value is injected into the
  // shell environment at spawn (pty-handlers) and never handed to the renderer.

  // Session state persistence IPC handlers
  ipcMain.handle('session:save', async (_event, state: SessionState) => {
    // The session helper reads which tabs are open from the same set (the
    // renderer saves it at once after a restore, and on every change).
    try { noteSessionHelperTabs(state) } catch { /* the save goes on */ }
    // 2.1.3-beta.34 (freeze tracking): the disk flush off the main thread;
    // answered once the state is on the disk (session-state.ts).
    return sessionDurability.saveEnrichedDurable(state)
  })

  // Before any restored tab spawns, a Claude tab whose
  // conversation record the saved file is behind resumes that record's
  // conversation (session-restore-newest.ts has the rules).
  //
  // 2.1.3-beta.34 (freeze tracking): session:save flushes off the main thread,
  // so the load first waits (at most 5 s) for the saves asked for before it.
  // It then never offers the set from before one. And its own writes (the
  // recovery from .bak, the migration of a legacy-shaped file; each counts as
  // a write that landed, session-state.ts fileChanged) never run while a save
  // is in flight: that save would be answered 'superseded' while the older,
  // loaded state is what the disk holds.
  ipcMain.handle('session:load', async () => {
    await durableSavesSettled(5_000)
    return sessionDurability.loadNewest()
  })

  // #397 F1: a clear is the user intentionally discarding the saved set (Don't-open /
  // Close-without-saving). The core removes the file and its .bak and drops its cache
  // so the exit-time flush cannot resurrect the set on the next launch: whatever the
  // removal did (fixer 11; before, a clear that failed kept the cache), and with
  // nothing written in front of a copy of the set left on disk (fixer 10, ADR-009 C2).
  ipcMain.handle('session:clear', async () => sessionDurability.clear())

  ipcMain.handle('session:hasSaved', async () => {
    return hasSavedSessionState()
  })

  // 2.1.3-beta.43 (WAIT42 PR 8, #825): the Resume sessions window asks whether the saved sessions their machines keep are still there.
  registerOfferStandingHandlers(() => mainWindow)

  // Graceful shutdown - exit all Claude sessions cleanly
  // The window is hidden first, so the up-to-5 s wait for CLIs that do not end is not spent at a window the user closed (close-sessions.ts, issue 801).
  ipcMain.handle('session:gracefulExit', async () => endSessionsForClose({
    closeRequest: () => closeCoordinator.closeRequest(),
    hideWindow: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide() },
    showWindow: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show() },
    gracefulExitAll: (progress) => gracefulExitAllPty(SESSION_CAP_MS, progress),
    // 2.1.3-beta.42 (WAIT42 PR 5): the cover says how many sessions are closed and how many are kept, as they end.
    say: sayStep,
  }))

  registerCliHandlers()
}

/** The window in front, behind or out of sight, for the minute line and its marks (log-marks.ts). */
function trackWindowState(win: BrowserWindow): void {
  const note = (): void => { try { noteWindowState(windowStateOf(win)) } catch { /* a state is a label only */ } }
  for (const ev of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur'] as const) win.on(ev as 'show', note)
  note()
}

/** The window's own screen (#848, window-home.ts): one for each window made. */
let windowHome: WindowHome | null = null

function createWindow(): void {
  const state = clampToVisibleDisplay(loadWindowState())

  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: APP_WINDOW_MIN_WIDTH,
    minHeight: APP_WINDOW_MIN_HEIGHT,
    // Windows: fully frameless with custom controls in the TitleBar.
    // macOS: keep the native traffic lights (hiddenInset) — frame:false there
    // removes them entirely and the custom right-docked controls read as a
    // broken window to Mac users. The renderer hides its custom controls and
    // left-pads the drag region on darwin (TitleBar.tsx).
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const }
      : { frame: false }),
    backgroundColor: '#1E1E2E',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // rc.14 review F3: a (re)created window starts with a fresh close decision --
  // the previous window's Save left `allowClose` set in the shared coordinator.
  closeCoordinator.onWindowCreated()
  windowMade()

  // 2.1.3-beta.34 (freeze tracking): the window's own freezes (Electron's
  // unresponsive / responsive), for the freeze record (window-watch.ts).
  watchWindowResponsiveness(mainWindow)
  trackWindowState(mainWindow)
  // #848: the window remembers its own screen, comes back to it once after the screens were off or unplugged, and says
  // when its size has settled.
  windowHome = createWindowHome({
    window: mainWindow as unknown as HomeWindow,
    screen: screen as unknown as HomeScreen,
    power: powerMonitor,
    clock: { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    places: canPlaceWindows(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform')),
    willResizeIsUsers: process.platform !== 'darwin',
    record: { changeStarted: () => noteDisplayChange('started'), changeSettled: () => noteDisplayChange('settled'), displayAfterInput: noteDisplayAfterInput },
    log: logInfo,
    onDisplayEvent: noteDisplayEvent,
  })
  // 2.1.3-beta.42 (REACH41 PR 5): the window coming to the front is main's own event, and it looks at the left-running cards when the
  // rule says so (cards-note.ts); the window sends nothing for it.
  lookWhenFront(mainWindow)

  // Prevent navigation away from the app
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })

  // ...and the SUBFRAME half, which `will-navigate` does not cover: an Agent
  // Canvas frame may never leave the canvas+version it was mounted for. See
  // installCanvasFrameNavigationGuard for the two primitives that closes.
  installCanvasFrameNavigationGuard(mainWindow.webContents)

  mainWindow.webContents.setWindowOpenHandler(() => {
    return { action: 'deny' }
  })

  // At Electron's ready-to-show, or a set time after the page's load where that word has not come (first-show.ts).
  showWhenReady(mainWindow, {
    mayShow: () => !windowHiddenForClose(),
    log: logInfo,
    // On Windows such a window is asked whether it has drawn anything at all (first-draw.ts).
    shownWithoutWord: () => {
      void drawAfterShow(mainWindow!, {
        platform: process.platform,
        graphicsProcess: () => app.getAppMetrics().find((m) => m.type === 'GPU')?.pid,
        end: (pid) => { process.kill(pid) },
        log: logInfo,
        warn: logWarn,
      })
    },
    show: () => {
      if (process.env.E2E_HEADLESS === '1') {
        mainWindow!.setPosition(-10000, -10000)
        mainWindow!.showInactive()
        closeSplashWindow()
      } else {
        // 2.1.3-beta.42 (WAIT42 PR 6, #825): the window is shown now, UNDER the splash, which stays on its own time (5.2 s from its first frame, or
        // until the window says app:ready) and then hands over. The app's own work runs under it; nothing is held here.
        revealAppWindow(mainWindow!, { maximize: state.isMaximized })
      }
      // The ledger's clean-up deletes files: it waits until the window is shown.
      startLedgerCleanup()
      // What the app left behind: old unfinished writes in account homes and old set-aside copies (leftover-sweep.ts).
      startLeftoverSweep()
    },
  })

  // The end of every page load: with no splash up the window is told again that it is gone (a reload keeps its address).
  mainWindow.webContents.on('did-finish-load', () => noteAppPageLoaded())

  mainWindow.on('close', (e) => {
    if (mainWindow) saveWindowStateFor(mainWindow, windowHome?.awayHome())
    // Ask-before-close lives in the coordinator, shared with before-quit so
    // Cmd+Q on macOS gets the same dialog BEFORE any teardown (rc.14 review F2).
    closeCoordinator.onWindowClose(() => e.preventDefault())
  })

  // #397 Group 2: a renderer crash / OOM kills the window before it can run its
  // graceful save. Persist the last-known session state so the sessions survive.
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    sessionDurability.flushOnExit(`render-process-gone (${details?.reason ?? 'unknown'})`)
    // A renderer that is gone can never answer window:closeRequested: a close
    // or quit already held on it would otherwise hold forever, and a later one
    // would hang the same way (adversarial pass on #598). A clean exit is the
    // renderer going away on purpose (a reload, a navigation), not a death:
    // the next renderer in this window can still be asked.
    if (details?.reason !== 'clean-exit') closeCoordinator.onRendererGone()
  })

  // Process-global IPC (window controls, dialogs, clipboard, session state, CLI
  // probes): registered once, see registerMainWindowIpc.
  registerMainWindowIpc()

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true)
  })
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false)
  })

  // DEV instance labeling: stamp the OS window/taskbar title so a dev window is
  // unmistakable next to a running prod window. Guard page-title-updated so the
  // renderer's <title> can't overwrite it. No-op in prod.
  if (!app.isPackaged) {
    const devTitle = `${APP_NAME} — DEV`
    mainWindow.on('page-title-updated', (e) => { e.preventDefault(); mainWindow?.setTitle(devTitle) })
    mainWindow.setTitle(devTitle)
  }

  // Load renderer
  // splash=1 goes into the address only while a splash window exists (splash-window.ts); the window draws nothing that waits for the user until it is gone.
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(withSplashFlag(process.env.ELECTRON_RENDERER_URL))
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), { query: appPageQuery() })
  }
}

// Single instance lock (skip in dev so prod + dev can run side by side)
const isDev = !app.isPackaged
const gotTheLock = isDev ? true : app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  if (!isDev) {
    app.on('second-instance', () => {
      // The window may be gone already (closed, the app still finishing):
      // focusExistingWindow then does nothing rather than throw. While the
      // window is hidden for the user's close it asks for a relaunch instead
      // (the wait for the sessions is up to 5 s). Only a close that ends the app
      // counts: macOS keeps the app up after the red button, and a relaunch
      // asked there would fire at the user's next quit. The ask is a flag: a
      // relaunch cannot be taken back once Electron has it, so the quit makes it
      // (quitTeardown) and a window given back drops the ask (close-sessions.ts).
      // A launch that arrives once the quit teardown has run (it is queued while the teardown runs, so it lands after the flag was read) makes the
      // relaunch at once: the quit cannot be taken back any more, so the flag's reason is gone (second-instance.ts).
      focusExistingWindow(mainWindow, {
        closing: () => windowHiddenForClose() && (process.platform !== 'darwin' || closeCoordinator.state().quitRequested),
        relaunch: () => askRelaunch(),
        tornDown: () => closeCoordinator.state().tornDown,
        relaunchNow: () => makeRelaunch('a launch after the quit teardown'),
      })
    })
  }

  // No request the app makes, from a page or from the main process, presents a
  // client certificate; see client-certificate.ts.
  installClientCertificatePolicy(app)
  // #872: the spelling check fetches no dictionary, in any session (spell-check.ts).
  app.on('session-created', (made) => keepSpellCheckLocal(made))

  // macOS and Linux: a settings file of another account stops the start before anything is read by it.
  // 2.1.3-beta.45: a data folder the setup chose is moved to now, before anything opens a file. With none waiting,
  // it does nothing: Windows does not ask for it then, macOS and Linux do and get no move. A move this start cannot go on from answers the short error it stops with.
  let movingFolder = folderMoveWaiting()
  const folderMoved = settingsFileStop(() => { movingFolder = true })
    .then((stop) => stop ?? (movingFolder ? finishWaitingFolderMove() : null))
    .catch((err) => { logError('[first-setup] the waiting folder move failed:', err); return null })
    // A data or resources folder of another account is asked about before anything is read from it.
    .then((stop) => folderOwnerStep(stop, () => { movingFolder = true }))
    // A start that stops makes no window either.
    .then((stop) => { movingFolder = stop !== null; return stop })
  void folderMoved.then((folderStop) => app.whenReady().then(() => {
    // 2.1.3-beta.36: the data and resources folders, before anything reads or
    // writes them. When the Windows registry did not answer for either, on a
    // second and longer try too (registry.ts readRegistry), the start stops
    // here with a short error: read as "not set", the data folder would show
    // first-run setup over the user's data, and the resources folder would
    // put CONFIG in another folder. No window has been made yet.
    const foldersUnreadable = dataFoldersUnreadable() ?? folderStop
    if (foldersUnreadable) {
      logError(`[main] ${foldersUnreadable}`)
      dialog.showErrorBox(`${APP_NAME} cannot start`, foldersUnreadable)
      app.exit(1)
      return
    }
    keepSpellCheckLocal(session.defaultSession) // #872: before any window, whenever Electron tells of this session

    // The CONFIG folder follows the resources folder, and
    // this comes FIRST, before anything reads or writes CONFIG. Once: a first
    // session an earlier build wrote to the default folder after the user
    // chose another is copied into the chosen one (only what it lacks). Then,
    // when first-run setup chooses the folder during this run, what start-up
    // wrote to the default CONFIG is carried over. (The cloud agent list was
    // read again from the new folder here, and its stuck runs swept, until
    // cloud agents was retired in 2.1.3: the list is now left as it is, for a
    // later version to take over.)
    recoverFirstRunConfig()
    followResourcesDirectoryChanges()

    // Refresh the help workspace at boot (#586), not only on Ask launch: the
    // installed helper skill's body POINTS at help/app-knowledge.md, so the
    // docs must match the running app version before any session invokes the
    // skill -- which can happen without Ask Conductor ever being opened.
    // Best-effort: a failure here leaves the Ask-launch refresh as the
    // fallback, exactly as before.
    try {
      const rd = getResourcesDirectory()
      if (rd) ensureHelpWorkspace(rd, { appVersion: app.getVersion() })
    } catch { /* fail-closed handled at Ask launch */ }

    // #397 Group 2: exit paths that skip app 'before-quit'. An OS shutdown/logoff
    // (powerMonitor; macOS/Linux) and SIGTERM (task-manager terminate / OS teardown)
    // can end the app without the window-close flow running. Persist sessions first.
    powerMonitor.on('shutdown', () => {
      sessionDurability.flushOnExit('powerMonitor shutdown')
      // P3.12 (K3): write only; this shutdown can be vetoed and the app run on,
      // so it does not latch the windows open (quit and SIGTERM do).
      try { flushIndexingGaps({ final: false }) } catch { /* best-effort */ }
    })
    powerMonitor.on('suspend', () => sessionDurability.flushOnExit('powerMonitor suspend'))
    // Only SIGTERM. SIGINT is intentionally LEFT to Node's default so a console
    // Ctrl+C on a dev run still terminates in one press — a SIGINT handler here
    // re-entered the vetoable graceful-close dialog and left the app alive
    // (adversarial-review round-2). Flush, then exit HARD: app.quit() would be
    // vetoed by that same dialog, so a signal must not route through it. The
    // hard-exit teardown (hard-exit.ts) runs before the exit, as on an update.
    // The normal quit ends the file threads and writes the usage saves that wait for one (quitTeardown);
    // an update install and SIGTERM skip it, so they run the same two steps last (FRZ40 review round).
    // An installer the setup left running and any sign-in still under way end here too: the terminals first, then the
    // sign-ins run inside the app, then at once the kills that are still choosing what to end.
    onHardExit(() => {
      try { stopAssistantRun(true) } catch { /* none running */ }
      try { stopSignInTerminals(true) } catch { /* none running */ }
      try { getAccountsService()?.stopSignIns() } catch { /* no accounts service */ }
      try { flushPendingProviderCliKills() } catch { /* nothing pending */ }
    })
    onHardExit(() => {
      try { shutdownFileThreads() } catch { /* never started */ }
      try { flushConfigSavesAtQuit() } catch { /* best-effort */ }
    })
    process.on('SIGTERM', () => {
      exitOnSigterm({
        flushSessions: () => sessionDurability.flushOnExit('SIGTERM'),
        flushIndexingGaps: () => flushIndexingGaps(),
        exit: (code) => app.exit(code),
      })
    })

    // Expose dev/prod build mode to the renderer for DEV labeling (title + badge
    // + accent). Registered early so the renderer can read it on first paint.
    ipcMain.handle(IPC.APP_IS_DEV, () => !app.isPackaged)

    buildAndSetAppMenu()

    // Register built-in providers first — must happen before any code looks a
    // provider up, including the script deploys below.
    // Registration fails closed on a malformed provider declaration, which is
    // a build-time defect the conformance suite catches; if one ever reaches a
    // user, say so. Without this the app dies with no window and no message.
    try {
      composeProviders()
    } catch (err) {
      console.error('[main] composeProviders failed:', err)
      dialog.showErrorBox(`${APP_NAME} cannot start`, `Provider registration failed:\n\n${String(err)}`)
      app.exit(1)
      return
    }

    // WP2: the provider account registry. Best-effort and after providers are
    // composed: a registry problem leaves it in recovery mode and never blocks
    // start-up; Claude keeps launching from profiles.json either way (A12).
    try {
      const rd = getResourcesDirectory()
      if (rd) initAccountRegistry(rd)
    } catch (err) {
      logError('[main] account registry start failed:', err)
    }
    // The accounts service (WP2 commit 3) exists either way: without a
    // registry it reports the account list as unavailable. The one-time
    // adoption of a provider's own default sign-in runs after the legacy
    // reconcile, outside the registry lock.
    // P4.6 (row 58): an archive clears what the account holds outside its
    // sign-in FIRST, and a clear that fails refuses the archive. Registered
    // before the service exists, so no archive can run without it.
    wireCodexWebArchive()
    // The accounts start-up work, when the service started: what the look
    // for each provider's CLI comes after (startClaudeAtBoot, below).
    let accountsWork: Promise<unknown> | null = null
    try {
      // A switch-off is refused while any of the provider runs: its sessions,
      // and (WP2) for Claude Code its cloud agents, Insights runs, Sentinel
      // runs and accepted SSH "Launch Claude"s too (provider-in-use.ts).
      initProviderAccounts({
        unleasedSessions: (id) => providerUseWithoutLease(id),
        // P3.2: a Claude profile a live session runs on is not made inactive
        // or archived through the accounts service either (the sessions-only
        // check the profile handlers' Make inactive makes).
        legacyRecordInUse: (id, legacyId) => id === 'claude' && sessionsOnProfile(legacyId).length > 0,
        // An assistant's own first sign-in runs in a terminal main owns (assistant-run.ts).
        signInTerminal: (providerId, command, opts) => runSignInTerminal(command, providerId, opts),
      })
      getAccountsService()?.subscribe(logNamesChanged)
      // #849: a sign-in and a sign-out are marks of the app log's minute line.
      const signIns = getAccountsService()
      if (signIns) watchSignIns(signIns)
      // A resources directory chosen after start (first-run setup) moves the
      // registry with it before anything reads or reconciles it.
      onResourcesDirectoryChanged((dir) => { void followResourcesDirectory(dir) })
      accountsWork = reconcileLegacyAccountStores()
        .then(() => runStartupProviderMigrations())
        .catch((err) => logError('[main] account start-up work failed:', err))
    } catch (err) {
      logError('[main] accounts service start failed:', err)
    }
    // #849: the names the app log says for machines and accounts.
    setLogNames({
      machines: logMachines,
      accounts: () => {
        const settings = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
        const aliases = settings.outcome === 'ok' ? accountAliasesOf(settings.value) : undefined
        const snapshot = getAccountsService()?.snapshot()
        return [
          ...listProfiles().map((p) => ({ id: p.id, name: p.name, address: p.accountEmail, alias: p.accountEmail ? aliases?.[canonicaliseEmail(p.accountEmail)] : undefined })),
          ...(snapshot?.accounts ?? []).map((a) => ({ id: a.id, name: snapshot?.identities.find((i) => i.id === a.identityId)?.friendlyName })),
        ]
      },
    })
    // 2.1.3-beta.31 (#534): the record of the sessions the app started and
    // the account each runs on (session-accounts.ts), before any window can
    // save its tabs. Nothing is read until something asks.
    initSessionAccounts({
      file: () => join(getConfigDir(), SESSION_ACCOUNTS_FILE),
      primaryProfileId: () => getPrimaryProfileId(),
      profileProviderId: () => profileProviderId(),
      log: (m) => logInfo(m),
    })
    // 2.1.3-beta.37 (crash recovery, phase 2): each saved config's record of
    // the account it last ran on (config-accounts.ts), beside it and on the
    // same terms. The file read and write are its defaults (session-accounts'
    // own) until the drive worker is handed in here as `read` and `write`.
    initConfigAccounts({
      file: () => join(getConfigDir(), CONFIG_ACCOUNTS_FILE),
      profileProviderId: () => profileProviderId(),
      log: (m) => logInfo(m),
    })
    // The account each tab through the session helper was launched on
    // (tab-launch-account.ts), so an attach to its kept session files its
    // usage under that account. Nothing is read until something asks.
    initTabLaunchAccounts({
      file: () => join(getConfigDir(), TAB_LAUNCH_ACCOUNTS_FILE),
      log: (m) => logInfo(m),
    })
    // The setup tokens an account's program makes for the user's other machines.
    setAppSetupTokens(createSetupTokens(setupTokenDeps()))

    // Probe the Claude CLI version once, in the background. The managed-launch
    // preflight needs it to say which side of the verified floor the user is
    // on, and no launch waits for it (but for the ones the start holds on
    // Windows, below): until it answers, the preflight reports
    // the version as unverified rather than assuming it is fine. The probe
    // itself skips while Claude Code is switched off (WP2), by main's launch
    // rule, wired in here because that rule's graph imports the probe's
    // importers (claude-cli-version.ts, setClaudeCliProbeAllowed).
    setClaudeCliProbeAllowed(() => providerProbeRefusal('claude') === null)
    // The start (claude-start-lookup.ts startClaudeAtBoot, which says what is
    // done with what it is handed here). On Windows, with Claude Code
    // switched on, the start is pending from this call on and PATH is walked
    // for Claude Code off this turn. Found: the probe runs at once and
    // nothing more waits. Not found: this process's PATH is brought up to
    // date from the registry, Claude Code is looked for once, then the probe
    // runs; a launch asked for meanwhile (a tab restored at start) waits,
    // bounded. While Claude Code is switched off, and off Windows, the probe
    // is handed over at once and nothing is walked, refreshed or held.
    // Then, whatever the accounts work did, it looks for each switched-on
    // provider's CLI once, in the background (WP2 6g: the retired Codex
    // store's boot refresh kept Codex's status current; this does, for every
    // provider), after the walk, the refresh and the first lookup, bounded.
    startClaudeAtBoot({
      claudeOn: claudeCliProbeAllowed,
      env: process.env,
      walkPath: claudeOnWindowsPathAsync,
      refreshPath: refreshWindowsPath,
      findClaude: findClaudeOnWindowsAsync,
      versionProbe: () => probeClaudeCliVersion(),
      accountsWork,
      discover: discoverProvidersAtStart,
    })
    // On Windows, what the user's PowerShell profile changes in
    // the environment, read once in the background for a direct Claude Code
    // start (login-env.ts); with no profile file nothing runs. Elsewhere nothing.
    // Only where a start would use it (beta.36, lane SNAPD1,
    // profile-read-at-start.ts): an npm claude.cmd, or the switch "Start in
    // PowerShell" on, leaves the read for the first start that asks.
    startClaudeProfileRead(() => app.getPath('documents'), claudeCliProbeAllowed, profileReadWantedAfterStartLookup)
    // From here a local Claude Code start on Windows makes its folders
    // owner-only before its spawn, off the main thread (spawn-folders-ahead.ts),
    // rather than in the spawn, on it. Armed before the
    // window and the pty handlers (below), so no start is asked for earlier.
    armSpawnFoldersAhead()
    // Usage track MP3, D5: the Account usage page reads nothing of Claude Code
    // (no credential or request) while it is switched off, by the
    // same rule. Set here, before the usage handlers are registered below.
    setClaudeAccountDataAllowed(() => providerProbeRefusal('claude') === null)
    // The page asks a duplicate (an active,
    // signed-in twin on the same account) or wrong-account profile to sign in
    // again, from the cross-check the page's banners read. The usage path
    // renews no sign-in (#509): Claude Code does, when a session opens.
    setClaudeSignInProblem((profileId) => readClaudeSignInProblem(profileId))
    // The same check for the page's pass over every account: every profile's
    // files read once for the pass, not once per account (#509).
    setClaudeSignInProblems(() => readClaudeSignInProblems())

    // Take a daily safety snapshot of the CONFIG directory BEFORE anything
    // writes to it (deploy/config below, window/handlers later, IPC saves
    // throughout the session). One snapshot per UTC day, last 7 retained
    // under CONFIG/_backups/YYYY-MM-DD/. Non-fatal if it fails.
    try { snapshotConfig() } catch (err) { console.warn('[main] snapshotConfig failed:', err) }
    // Then CONFIG itself is proved owner-only beside the start, not waited for
    // (2.1.3-beta.40; the wait for icacls is off the main thread, its start is
    // not), so the first config write once the window is up finds it proven.
    // No start step waits or moves for it.
    proveConfigDirOffThread()

    // U2: heal installs that carry a legacy GLOBAL statusLine stanza + planted
    // ~/.claude/claude-multi-statusline.js from a prior CCC version. The statusline
    // is now delivered per-session (writeLocalSessionSettings), so plain `claude`
    // outside CCC gets its native line back. Best-effort, never blocks boot.
    try { healGlobalStatusline() } catch (err) { console.warn('[main] healGlobalStatusline failed:', err) }

    // Make the resources folder's scripts folders this user's alone (the
    // owner-only rule, asynchronously: script-folders.ts), then deploy into
    // them each registered provider's scripts, provider by provider in the
    // registry's order, its statusline script then its resume picker (today
    // Claude Code's statusline script and resume picker, then Codex's resume
    // picker and hook forwarder); a launch takes a script from them only once
    // all of that ran, and only from a folder the rule passed. Each step has
    // its own catch, so one that fails cannot skip the steps after it (a
    // failing Claude picker deploy never leaves the Codex scripts missing or
    // stale).
    Promise.resolve()
      .then(() => secureScriptFolders(getResourcesDirectory(), secureScriptFoldersRule))
      .catch((err) => console.warn('[main] Failed to check the scripts folders:', err))
      .then(async () => {
        for (const { id, member, call } of providerMembers(['deployStatuslineScript', 'deployResumePickerScript'])) {
          try { await call(getResourcesDirectory()) } catch (err) { console.warn(`[main] Failed to deploy the scripts of ${id} (${member}):`, err) }
        }
      })
      .then(() => scriptFoldersDeployed())
      // P3.10 round 4 (P1): the folders the Codex hooks use, made this user's
      // alone by the owner-only rule (one asynchronous call), only while Codex
      // is on: after first paint, again when it is switched on, and before a
      // local Codex launch (codex-hook-folders.ts).
      .then(() => {
        startCodexHookFolders({
          providerOn: () => providerOnNow('codex'),
          prepare: () => getProvider('codex').prepareHookFolders?.(getResourcesDirectory(), secureOwnerOnlyFolders, sessionHelperKeptHookFolders) ?? Promise.resolve(false),
          subscribe: (listener) => getAccountsService()?.subscribe(listener) ?? (() => {}),
          log: (level, message) => (level === 'warn' ? logWarn(message) : logInfo(message)),
        })
        // WP2 PR 4 (section 10 question 5, answered C): the canvas skills the
        // app copied into this computer's own Codex folder are removed when
        // Codex or the built-in tools are turned off, and kept current while
        // both are on (canvas/codex-user-skills.ts): once after first paint,
        // then at every settings save and every change the accounts service
        // announces. Settings that cannot be read do nothing.
        startCodexUserSkills({
          settings: () => {
            const r = readConfigChecked<Record<string, unknown>>('settings', { quarantineUnparseable: false, kept: true })
            return r.outcome === 'ok' && r.value && typeof r.value === 'object' ? r.value : null
          },
          codexOn: () => providerOnNow('codex'),
          subscribe: (listener) => getAccountsService()?.subscribe(listener) ?? (() => {}),
        })
      })
      // Resume-picker bug fix: backfill companion dirs so DIRECT-WORK
      // conversations (no subagent/workflow → no companion dir from the CLI) are
      // visible in the picker AND resumable via `claude --resume`. Idempotent,
      // additive, NEVER deletes. One sweep of the canonical projects store covers
      // every account (per-account .claude/projects are junctions to it). Runs
      // after the .catch so a deploy failure never skips it; off the synchronous
      // boot path (microtask) so it never delays window creation. Each session's
      // own resume path also ensures its companion dir, so this is a bulk
      // visibility pass, not a per-resume requirement.
      .then(() => {
        // #120: DEFER + CHUNK the companion-dir backfill. It was synchronous and
        // stat-stormed the whole projects store, freezing the event loop ~20-28s
        // at boot (blocking first paint). It is a non-critical bulk visibility
        // pass for the resume picker (each session ensures its own companion dir),
        // so run it well after first paint, via the async/yielding variant so it
        // never blocks the main thread.
        setTimeout(() => {
          const projectsRoot = join(homedir(), '.claude', 'projects')
          backfillCompanionDirsAsync(projectsRoot, nodeFsCompanionDeps)
            .then((res) => {
              if (res.created > 0) {
                console.log(`[main] companion-dir backfill: created ${res.created} companion dir(s) (scanned ${res.scanned} transcripts across ${res.projectFolders} project folders)`)
              }
            })
            .catch((err) => console.warn('[main] companion-dir backfill failed:', err))
        }, 5000)
      })

    // Content Security Policy. This header path only reaches the renderer in
    // dev (loadURL → http://localhost); the packaged renderer loads via
    // file://, which a header cannot reach — that build is covered by the
    // matching <meta> CSP in src/renderer/index.html. Both use CSP_POLICY so
    // dev and prod enforce the identical policy.
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      // ccc-ux:// (Agent Canvas) responses carry their OWN per-mode CSP set by
      // the protocol handler — replacing it with the renderer policy here would
      // both weaken the canvas policy (localhost connect-src) and break its
      // content (script-src 'wasm-unsafe-eval' only). Pass them through.
      if (details.url.startsWith('ccc-ux://')) {
        callback({ responseHeaders: details.responseHeaders })
        return
      }
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [CSP_POLICY]
        }
      })
    })

    // Agent Canvas content serving — must be registered before any renderer
    // exists so a restored session's canvas iframe can load immediately.
    registerCccUxProtocolHandler()
    // ...and canvas content gets no powerful features. Same session, so this is
    // origin-scoped rather than blanket (the app's own clipboard writes go
    // through the same handler) — see installCanvasPermissionGuard.
    installCanvasPermissionGuard(session.defaultSession)

    createSplashWindow()
    try {
      createWindow()
    } catch (err) {
      // A failed main-window creation must not leave the splash pinned
      // on-screen forever (the backstop would eventually catch it, but
      // close now so a fatal boot doesn't hang behind an orphan splash).
      logInfo(`[main] createWindow failed: ${err}`)
      closeSplashWindow()
      throw err
    }
    // A saved folder this start could not use: said once, with the folder used instead, when the window is shown.
    const folderLine = startFolderLine(savedFoldersNotUsed())
    if (folderLine) {
      // After the show, not in the middle of it: a window that is maximised first says 'show' there.
      mainWindow?.once('show', () => setImmediate(() => {
        if (mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, { type: 'none', title: APP_NAME, message: folderLine }).catch(() => {})
      }))
    }

    const getWindow = () => mainWindow
    registerPtyHandlers(getWindow)
    registerAccountWebHandlers(getWindow)
    // #439: when a partition is wiped (sign-out / delete / cancelled sign-in),
    // sign-in.ts emits a revocation through the decoupling seam; wire the owners
    // here so it never has to import their heavy graphs. Both run synchronously.
    onPartitionRevoked(removeWebSession)
    onPartitionRevoked(closeAccountPanesForProfile)
    // #910: a web sign-in to an inactive account makes it active again.
    onWebSignedIn(webSignInFinished)
    // Before a wipe of an account's claude.ai partition, its views and its
    // artifacts window close; at start, a session that has no record is wiped
    // (account-web/claude-web-wiring.ts).
    wireClaudeWebSession()
    // P4.6 (row 58): the same for a Codex account's chatgpt.com session: its
    // own channels (the app window only, the registry checked; a pane only for
    // a Codex session whose current launch is on the account, for as long as
    // that launch lasts). Before its partition is wiped (sign-out, archive, an
    // incomplete sign-in) its panes close, so nothing writes the session back;
    // after the wipe its record goes (account-web/codex-web-wiring.ts).
    wireCodexWebSession({ getWindow, isCodexPtySession, leases: getConsumerLeases })
    // The sign-in guard: the browser sign-in of a Codex account on this
    // computer may open in the default browser's private window, where the
    // CLI is proven to take it (providers/codex/cli-env.ts). The lookup is
    // main's (account-web/private-window.ts); a failed lookup is no window.
    setPrivateWindowSource(async () => {
      const cmd = await privateWindowCommandNow()
      return cmd.ok ? { program: cmd.program, flag: cmd.flag } : null
    })
    // #216: a crash or forced quit can leave a sign-in browser profile behind, and
    // each one holds a live claude.ai session. Sweep them at boot.
    try { sweepAbandonedProfiles(getDataDirectory()) } catch { /* best effort */ }
    registerResumeHandlers()
    // Ahead of initLogging + the register*() run below on purpose: nothing
    // between here and there may throw and skip the first-run wipe prompt.
    registerLogsWipeHandlers(getWindow)
    registerDebugHandlers(getWindow)
    // WP2 PR 4, P4.4 (row 56): each account's own log folders, keyed by
    // account id and folder kind; the folders come from the accounts service.
    registerAccountLogFolderHandlers(getWindow, async () => (await getAccountsService()?.accountFolders()) ?? null)
    registerUpdateHandlers()
    // Pre-emptive repo-rename handling: if the app has been renamed on GitHub
    // (claude-command-center -> ai-code-conductor) adopt + persist the new repo
    // for updates; else stay on the current one. Non-blocking, fail-safe.
    // A GitHubRepo the registry could not give rejects it (registry.ts
    // RegistryUnreadableError); nothing is written, and the line says why.
    void adoptRenamedRepoIfLive().catch((err) => logWarn(`[github-update] renamed-repo check skipped: ${(err as Error)?.message ?? err}`))
    // Its first question waits until the window has heard a key (window-hears.ts, issue 816): on Windows, now and then, a window hears none.
    registerSetupHandlers(windowHearing(() => mainWindow))
    // getConfigDir, asked at each use: a read that ends after a Resources
    // folder is chosen at first-run setup keeps its copy in the chosen
    // folder's CONFIG.
    registerRegistryHandlers(getResourcesDirectory(), getConfigDir)
    // Model definitions are data (2.1.3-beta.1): the model file is read once,
    // in the background (5 s at most), so a new model needs no release.
    // Nothing waits for it: start-up and the window use the last good copy,
    // else the bundled file, and a good read is pushed as a registry reload.
    void refreshModelRegistry().then((changed) => { if (changed) sentinelModelDataChanged() })
    // Sentinel (spec 2026-06-11): optional service; OFF = no init, dot hidden, zero impact.
    // Its state channel is registered either way and answers null while off.
    startSentinel(isSentinelEnabled(readConfig<{ sentinelEnabled?: boolean }>('settings')?.sentinelEnabled), getResourcesDirectory())
    registerConfigHandlers({
      // #266 MAJOR-2: unticking the watchdog must tear down RUNNING watchers.
      // Each in its own try: a failure in one never skips the other.
      onSettingsSaved: () => {
        logNamesChanged() // the account names the user gave live in the settings (#849)
        try { getWatchdogManager()?.applySettings() } catch (err) { logError('[main] watchdog settings apply failed:', err) }
        // WP2 6d: a provider's saved on/off may have changed (the Providers
        // switch, onboarding, Settings): the accounts snapshot says so now, and
        // a provider the save turned on is looked for.
        try { getAccountsService()?.settingsChanged() } catch (err) { logError('[main] accounts settings change failed:', err) }
        // P3.4: a provider switched on has its status page read at once; one
        // switched off leaves the title bar and is not read again.
        void refreshServiceStatus().catch((err) => logError('[main] service status refresh failed:', err))
        // P3.10 round 4 (P1): Codex switched on has its hook folders prepared.
        try { codexHookFoldersSettingsChanged() } catch (err) { logError('[main] codex hook folders failed:', err) }
        // Question 5, answered C: Codex or the built-in tools turned off takes
        // the app's skills out of this computer's own Codex folder.
        try { codexUserSkillsSettingsChanged() } catch (err) { logError('[main] codex user skills failed:', err) }
        // P3.12 round 1 (V1): the logging switch turned off stops indexing the
        // sessions already running, both assistants.
        try { applyLoggingSwitches() } catch (err) { logError('[main] logging switches failed:', err) }
        // 2.1.3-beta.44: the same for the conversations of other machines, and a machine newly left out goes.
        void appMachineConversations()?.settingsSaved().catch((err) => logError('[main] machine conversations settings failed:', err))
        // LOGS40 PR 4: the age Keep for saved reaches the log worker, which deletes what is older in steps.
        try { applyLogRetention() } catch (err) { logError('[main] log retention failed:', err) }
        // 2.1.3-beta.4: the Tokenomics switch stops or starts its worker at
        // once, and the accounts left out apply to the next query.
        try { applyTokenomicsSettings() } catch (err) { logError('[main] tokenomics settings apply failed:', err) }
        // 2.1.3-beta.39: the Vision switch (or the master) turned off stops
        // Vision's browser, turned on starts it; a save that changes neither
        // does nothing (vision-switch.ts).
        try { void applyVisionSwitch(getWindow) } catch (err) { logError('[main] vision switch apply failed:', err) }
      },
      // P3.12 round 1 (V1): a config's own logging switch turned off stops
      // indexing its running session.
      onConfigsSaved: (configs) => {
        try { applyLoggingSwitches() } catch (err) { logError('[main] logging switches failed:', err) }
        // 2.1.3-beta.37 (crash recovery, phase 2): a config no longer in the
        // saved list lets its last account go (an empty list removes nothing).
        try { forgetConfigsNotIn(configs) } catch (err) { logError('[main] config accounts record not updated:', err) }
        void appMachineConversations()?.settingsSaved().catch((err) => logError('[main] machine conversations settings failed:', err))
      },
    })
    // 2.1.3-beta.30 (plan step L10.5): the one Windows installer
    // carries an x64 app and an arm64 app, so the app says which build it is
    // and the architecture it runs as. The release install job reads this
    // line from app.log on the Windows on Arm runner, and a field log shows it.
    try { logInfo(`[boot] ${APP_NAME} ${app.getVersion()} running as ${process.platform}-${process.arch}`) } catch { /* start-up goes on */ }
    registerAccountProfilesHandlers(getWindow)
    // 2.1.3-beta.31 (#534): the Accounts dashboard's channels.
    registerAccountsHandlers(getWindow)
    // SAFETY: snapshot the real Claude config before the multi-account feature
    // does anything, so the user's Claude Code settings as they were can be got
    // back. The snapshot keeps the settings, without the sign-in.
    try { backupRealClaudeOnce() } catch (e) { logInfo(`[backup] snapshot skipped: ${e}`) }
    // One-time migration to the USERPROFILE fake-home isolation layout (older
    // profiles isolated only CLAUDE_CONFIG_DIR, which never isolated the account
    // identity). Idempotent + best-effort; never touches the real home.
    try { migrateProfilesToHomeLayout() } catch (e) { logInfo(`[profiles] home-layout migration skipped: ${e}`) }
    // Self-heal the per-profile shared junctions (projects/memory/agents/skills/
    // commands/plugins): recover an orphaned REAL projects dir into the shared
    // store (#131), AND rebuild any BROKEN junction -- most importantly a
    // self-referential one (target === link), an ELOOP that wedges memory/projects
    // recall and resume. Idempotent + best-effort; only touches per-profile shared
    // links + the shared store.
    try { repairSharedProjectJunctions() } catch (e) { logInfo(`[profiles] shared-junction repair skipped: ${e}`) }
    // Windows: every account's sign-in folders are made readable by this user
    // alone and checked (asynchronously, once per folder this run) BEFORE the
    // profile steps below write a sign-in; each write reads its folder's
    // verdict, and a launch before then waits for its own profile's check.
    // After the layout migration and the junction repair above, which write
    // no sign-in, so the check never makes a config folder an old layout lacks.
    void startOwnerOnlyCredentialFolders(() => {
      // Capture the current global login into a protected "primary" profile so no
      // session runs on the bare global ~/.claude (idempotent; best-effort).
      try { runFirstRunCapture() } catch (e) { logInfo(`[profiles] first-run capture skipped: ${e}`) }
      // Bug 2: migrate OFF the per-session-home model. Sessions of one account now
      // share its profile home (one rotating-OAuth store); salvage the freshest live
      // token out of any retired account-homes/<sessionId>/ into the profile home
      // (so no re-auth after upgrade), then KEEP + re-point those homes at
      // the shared store (UPGRADE GUARD -- a resumed pre-upgrade session may still
      // name an account-homes path, so we never delete it). Idempotent; bounded set.
      try { cleanupSessionHomes() } catch (e) { logInfo(`[profiles] session-home cleanup skipped: ${e}`) }
      // Auth-outside-CCC fix: heal a stale real global ~/.claude/.credentials.json on
      // launch (a prior session rotated the primary account's OAuth token, leaving
      // external `claude -p` on a dead refresh token). Freshest-wins + email-guarded.
      try { const r = syncPrimaryCredentialsWithGlobal(); if (r !== 'none') logInfo(`[profiles] primary<->global credential sync at launch: ${r}`) } catch (e) { logInfo(`[profiles] credential sync skipped: ${e}`) }
      // Each account keeps one copy of its sign-in: the ones earlier versions kept (inside each
      // account's folder and in the one-time snapshot) go.
      void removeStoredSignInCopies({ alsoRemove: removeSnapshotSignIns }).catch((e) => logInfo(`[profiles] stored sign-in cleanup skipped: ${e}`))
    }).catch((e) => logInfo(`[profiles] start profile steps failed: ${e}`))
    registerScreenshotHandlers(getWindow)
    startPicturesSweep() // #554: the pictures folder's sweep, at start, 10 minutes after, and every hour (D21, D22)
    registerDiagnosticsHandlers(getWindow)
    registerWebviewHandlers(getWindow)
    registerTerminalLinkHandlers(getWindow)
    registerInsightsHandlers(getWindow)
    registerNotesHandlers()
    // `ccc --no-vision` holds Vision off for a dev run, before any door to the browser (never in a packaged app).
    holdVisionOffForDevRun(process.env, app.isPackaged)
    registerVisionHandlers(getWindow)
    registerProviderAccountsHandlers(getWindow, getAccountsService)
    // The one short setup: a chosen data folder is moved to at the next start, so the app ends and starts again.
    registerFirstSetupHandlers({ getWindow, getService: getAccountsService, restart: () => { askRelaunch(); app.quit() } })
    // 2.1.3-beta.34 (Restart session v2): the harnesses' update readings and a restart's install step.
    registerProgramUpdateHandlers(getWindow, getAccountsService)
    registerCodexReviewHandlers()
    // 2.1.3-beta.45 (GUIDE45): Ask Conductor's answer where it was asked, to the
    // app's own window only. A run still going ends with the app.
    registerAskHandlers(getWindow)
    onHardExit(() => { stopAskAnswers(); flushPendingProviderCliKills() })
    registerExeHandlers()
    registerChannelHandlers()
    startRulesEngine()
    // Cloud agents is retired in 2.1.3 (replaced in a later version): its channels answer
    // with the retirement words and start nothing. The two read channels answer
    // the saved agents (Earlier agents) to the app window only.
    registerCloudAgentHandlers(getWindow)
    registerLegacyVersionHandlers(getWindow)
    // WP2 PR 4, P4.4 (row 55): each account's own memories beside Claude's
    // store, and every memory channel answering only the app window.
    registerMemoryHandlers({ getWindow, accountFolders: async () => (await getAccountsService()?.accountFolders()) ?? null })
    // GitHub sidebar — reads/writes github-config.json + encrypted auth profiles
    // under the CONFIG dir alongside other app config. Session-level integration
    // state piggybacks on the existing session-state persistence helpers.
    registerGitHubHandlers({
      // The getter, not its value: CONFIG moves when first-run setup chooses
      // the resources folder after this has run.
      resourcesDir: getConfigDir,
      getWindow,
      // PR 4: the sidebar's reads are pure reads (peekSessionState): they never
      // set or reset the read-failure latch, so only session:load decides
      // whether saves and clears are allowed. A read that fails gives the
      // sidebar nothing, and a save whose read fails writes nothing.
      // 2.1.3-beta.34 (freeze tracking): session:save flushes off the main
      // thread, so a read first waits (at most 5 s) for the saves asked for
      // before it; a patch is never made to a file one of them is still
      // replacing.
      loadSessions: async () => {
        await durableSavesSettled(5_000)
        try {
          return peekSessionState()?.sessions ?? []
        } catch {
          return []
        }
      },
      // P3.12 (row 65): a Codex session's Session Context reads its own rollout.
      codexRolloutFor: codexRolloutForSessionContext,
      // A session that runs on another machine is read nowhere here: the helper's own
      // record of the tab, with the saved session's type, says which (runs-elsewhere.ts).
      isRemoteTab: isRemoteHelperTab,
      saveSessions: async (sessions) => {
        let existing: SessionState | null
        try {
          existing = peekSessionState()
        } catch (err) {
          logWarn(`[session-state] the GitHub sidebar's change was not saved: the saved sessions could not be read (${(err as Error)?.message ?? err})`)
          return
        }
        // Through the durability core, never saveSessionState directly: a
        // direct write leaves the exit-flush cache stale, so the flush on
        // quit would overwrite this very patch with the pre-patch state —
        // reverting the GitHub binding (or a cleanup that removed one) on
        // the next launch (independent review of #413, R3).
        sessionDurability.saveEnriched({
          sessions,
          activeSessionId: existing?.activeSessionId ?? null,
          savedAt: Date.now(),
        })
      },
    })

    // HTTP Hooks Gateway: loopback HTTP server that Claude Code calls when a hook
    // fires (PreToolUse, PostToolUse, etc.). Bound to 127.0.0.1 with per-session
    // UUID secrets. Renderer consumes events via the HOOKS_EVENT IPC channel.
    const hooksSettings = readConfig<{ hooksEnabled?: boolean; hooksPort?: number }>('settings')
    const hooksEnabled = hooksSettings?.hooksEnabled !== false
    const hooksPort = hooksSettings?.hooksPort ?? resolveHooksPort(isPackagedApp())
    // The one guarded send (github/sync-lifecycle.ts sendToAppWindow, CLIC40):
    // nothing is sent, and nothing throws, when the window is gone.
    const emitToWindow = (channel: string, payload: unknown) => {
      sendToAppWindow(getWindow, channel, payload)
    }
    // The one service registry (services/service-registry.ts): every Services
    // row and where its restart goes. Each source is asked on every read, so a
    // service created further down (or never, when it is off) is seen as it is.
    // Every push and the GET handler read the same registry, so each carries
    // every row (else one source would wipe the others in the UI).
    // The Conductor MCP server's start at launch (below) and its row's
    // Relaunch while it is down (2.1.3-beta.34; services/mcp-relaunch.ts):
    // that server only, on this build's port, in this process. Its row is
    // read from the keeper, with the reason the last start failed.
    const mcpKeeper = createMcpKeeper({
      port: () => resolveConductorMcpPort(isPackagedApp()),
      start: (port) => startConductorMcpServer(port, getWindow),
      running: () => isMcpServerRunning(),
      listeningPort: () => getMcpPort(),
      resetPort: () => resetConductorMcpPort(),
      changed: () => pushDiagnostics(),
      logInfo: (line) => logInfo(line),
      logError: (line, err) => (err === undefined ? logError(line) : logError(line, err)),
    })
    const serviceRegistry = createServiceRegistry({
      hooks: () => getHooksSupervisor(),
      logging: () => getLogSupervisor(),
      tokenomics: () => getTokenomicsSupervisor(),
      // 2.1.3-beta.39: on, with no worker, it is asleep (Services reads Asleep).
      tokenomicsAsleep: () => isTokenomicsAsleep(),
      watchdog: () => getWatchdogManager(),
      // The MCP server row also says where Vision's browser is (2.1.3-beta.42, #787): Idle while nothing has needed it.
      mcp: () => ({ ...mcpKeeper.state(), browser: visionBrowserState() }),
      mcpRelaunch: () => mcpKeeper.relaunch(),
      // The session helper (2.1.3-beta.6): its state and how many terminals it holds.
      helper: () => sessionHelperServiceState(),
      // Today's freezes (2.1.3-beta.34): every build from 2.1.3-beta.40 (freeze-record.ts).
      freezes: () => freezesToday(),
      // The last run's hang (2.1.3-beta.37): every build (freeze-watchdog.ts).
      hang: () => lastHang(),
      // The week's causes (2.1.3-beta.40; freeze-week.ts): read on every build, raised on betas.
      week: () => freezeWeekNow(),
      // 2.1.3-beta.44: the terminals whose width the app could not put right (the monitor made below).
      outOfStep: () => getPtyIntegrityMonitor()?.outOfStep() ?? [],
    })
    // The one publisher (2.1.3-beta.43): every part that changes something a row is read from calls pushDiagnostics
    // (the supervisors through emitWithMerge below). It sends the picture only when something seen outside the Services
    // page flips; the open page reads the rest itself. app.log says each service's change of state, once
    // (2.1.3-beta.40): id and the two state words only.
    const servicesPublisher = createServicesPublisher({
      picture: () => serviceRegistry.snapshot(),
      send: (snap) => emitToWindow(IPC.SERVICE_HEALTH_UPDATE, snap),
      states: createServiceStateLog((line) => logInfo(line)),
    })
    const pushDiagnostics = () => servicesPublisher.changed()
    // The browser starts at a vision call and ends when it is not used (vision-switch.ts): each change is pushed to Services.
    onVisionBrowserChange(() => { try { pushDiagnostics() } catch { /* the next push carries it */ } })
    const ptyMonitor = new PtyIntegrityMonitor({ say: logAt, resend: resizePty, changed: () => pushDiagnostics() })
    setPtyIntegrityMonitor(ptyMonitor)
    // Before any tab can spawn (this callback runs through without a wait):
    // terminals a crash left held are kept for their tabs.
    // The version of Claude Code its tabs' hook entries follow (read at once from what the app has, never waited for).
    setClaudeVersionSource(peekClaudeCliVersion)
    try { initSessionHelper(pushDiagnostics) } catch (err) { logError('[main] session helper start failed:', err) }
    // Redirect ONLY SERVICE_HEALTH_UPDATE through the merge; every other channel
    // (HOOKS_STATUS, HOOKS_EVENT, ...) the supervisor/gateway emit passes through.
    const emitWithMerge = (channel: string, payload: unknown) =>
      channel === IPC.SERVICE_HEALTH_UPDATE ? pushDiagnostics() : emitToWindow(channel, payload)
    // Usage track MP10: the same live transcript paths attribute each local
    // Claude session's usage to an account, for Tokenomics: the profile whose
    // config folder holds the transcript (the path decides) names it through
    // its registry link, when that is the profile the reporting session runs
    // under now (captured at its latest spawn). Independent of the binder,
    // so it works with logging off; the profiles root and the usage index are
    // resolved lazily too.
    // Where the profiles keep their transcripts: shared with the live usage
    // recorder, which files a session's figure under a profile only when its
    // transcript lies in that profile's folder (P3.2).
    const profileFolders: TkProfileFolders = {
      profilesRoot: () => { try { return getProfilesRoot() } catch { return null } },
      isProfileId: (name) => isValidProfileId(name),
      // The layout comes from where profile homes are built: <home>/.claude/projects.
      projectsDirOf: (profileId) => join(getProfileConfigDir(profileId), '.claude', 'projects'),
      realRoot: (root) => { try { return realpathSync.native(root) } catch { return null } },
    }
    setLiveUsageTranscriptProfile((path) => profileOfTranscript(profileFolders, path))
    const attributeTranscript = createTranscriptAttribution({
      launchProfile: (sessionId) => getClaudeProfileId(sessionId),
      ...profileFolders,
      accountOf: (profileId) => getAccountsService()?.accountIdForLegacy('claude', profileId, { ignoreCase: process.platform === 'win32' }) ?? null,
      // To the usage index, or kept for it while Tokenomics is switched off
      // (2.1.3-beta.4), so the catch-up records the session to its account.
      // With the transcript path the session reported (2.1.3-beta.39): the
      // index reads what was written to it under the old account first.
      record: (sessionId, accountKey, transcriptPath) => noteTokenomicsSessionAccount(sessionId, accountKey, transcriptPath),
    })
    // Logs v2 (Task 8): route transcript paths the child gateway lifts from hook
    // POSTs into the binder. Resolved lazily — the binder is created later by
    // initLogging() (until then this is a no-op).
    const routeTranscriptPath = (sessionId: string, path: string) => {
      // P3.10: a Codex session's hook names the rollout it is on -- the exact
      // claim of its conversation -- and never reaches a Claude sink
      // (pty-manager routeHookTranscriptPath, tested there; round 1, B5).
      routeHookTranscriptPath(sessionId, path, {
        attribute: attributeTranscript,
        bind: (sid, p) => {
          getTranscriptBinder()?.notifyTranscriptPath(sid, p)
          // A switched session's new id carries its workflow journals over.
          carryTranscriptReported(sid, p)
        },
      })
    }
    // ADR-030 row 13 (2.1.3-beta.8, A2): the session signals module is the one
    // subscriber to the Hooks gateway (whichever is set below, and any set after
    // it); every consumer (the rules engine started above, the rest below) takes
    // events from it, in the order they start. A transcript path the gateway
    // reports reaches the route through it. A4: the hook events a session's
    // holder passes on reach the window's feed through the same emit.
    startSessionSignals({ onTranscriptPath: routeTranscriptPath, emit: emitWithMerge })
    if (hooksEnabled) {
      // Supervised out-of-process gateway: a utilityProcess child runs the HooksGateway,
      // crash-isolated from the main thread, with restart/backoff + fail-open-to-in-process.
      const hooksSupervisor = new ServiceSupervisor({ forkChild: forkHooksChild, defaultPort: hooksPort, emit: emitWithMerge, onTranscriptPath: (sessionId, path) => transcriptPath(sessionId, path, 'gateway') })
      const hooksProxy = hooksSupervisor.start()   // forks the child + posts start (S1 replay-before-listen inside)
      setGateway(hooksProxy)                        // B1: consumers + handlers all use the proxy
      setHooksSupervisor(hooksSupervisor)           // module-scope ref for before-quit (S5)
    } else {
      // Hooks disabled: today's exact behavior — an in-process gateway exists (so
      // registerSession still mints secrets) but never binds; no child is forked.
      setGateway(new HooksGateway({ defaultPort: hooksPort, emit: emitWithMerge }))
    }
    // Session logging (Logs v2): start the transcripts worker supervisor (gated
    // on loggingEnabled, default true; no-op + no fork when disabled). The worker
    // closes dangling runs + resumes transcript tails itself on open. The native
    // dep (better-sqlite3) lives ONLY in the forked worker — this call stays
    // main-clean.
    // TODO(logs2 Phase 5): wipe the orphaned old byte-capture DB
    // (<dataDir>/logs.db) when the old stack is deleted — it is no longer
    // written or read by the live app.
    // P3.12 (W4, X1): the Codex conversations written while not indexed,
    // kept whether or not logging is on this run.
    try { initIndexingGaps(join(getDataDirectory(), 'logging-gaps.json')) } catch (err) { logError('[logs] indexing gaps failed:', err) }
    try {
      // A tab moved to another conversation is saved at once.
      const onConversationMoved = (sessionId: string) => { sessionDurability.persistOnMove(sessionId) }
      initLogging({ emit: emitWithMerge, dbPath: join(getDataDirectory(), 'transcripts.db'), onConversationMoved })
    } catch (err) {
      logError(`[logs] initLogging failed; session logging disabled this run: ${(err as Error)?.message ?? err}`)
    }
    // 2.1.3-beta.44: the conversations of tabs on other machines, copied here as they run (logging/machine-conversations.ts).
    const conversations = createMachineConversations({
      dataDir: getDataDirectory,
      files: remoteTabConversationFiles,
      settings: () => readConfig('settings') ?? {},
      configOff: (configId, provider) => savedConfigLoggingOff(readConfig('configs'), configId, provider as 'claude' | 'codex') === true,
      configIds: () => (readConfig<Array<{ id: string }>>('configs') ?? []).map((c) => c.id),
      machines: recordedMachineDids,
      usageOn: () => tokenomicsEnabledIn(readConfig('settings')),
      transcripts: getLogSupervisor,
      account: (sessionId) => ({ at: accountWrittenAt(sessionId), id: accountOf(sessionId)?.id ?? null }),
      changed: (sessionId) => { const w = getWindow(); if (w) sendRemoteFlowState(w, sessionId) },
      log: logInfo,
      now: Date.now,
    })
    setAppMachineConversations(conversations)
    getLogSupervisor()?.onCutCopies((dids) => conversations.cut(dids))
    // Logs v2 read surface (the transcript-chat viewer). Registered AFTER
    // initLogging so the new-messages push can subscribe to the live supervisor;
    // the request/response handlers resolve the supervisor lazily per call and
    // reject cleanly when logging is disabled.
    registerLogs2Handlers(getWindow, isCodexPtySession)
    // Agent Canvas: renderer read surface + change push over the canvas
    // store. Serving itself is the ccc-ux:// protocol registered above.
    registerCanvasHandlers(getWindow)
    // Tokenomics rebuild: the better-sqlite3 indexing worker supervisor
    // (forked; native dep lives ONLY in the worker — this stays main-clean) and
    // the new read-surface handlers. The worker ingests from raw
    // transcripts on its own timer/fs-watch — the statusline tick no longer
    // feeds tokenomics (that path drove the ~30s UI freeze).
    // 2.1.3-beta.4: an optional service. With Tokenomics switched off in
    // Settings this starts nothing (no worker, nothing beside it); the
    // handlers below are registered either way and answer "off".
    // 2.1.3-beta.39: this starts nothing either way. The service is asleep
    // until the Tokenomics page, a read or a session's account wakes it, and
    // sleeps again 60 s after the last.
    try { initTokenomics({ emit: emitWithMerge }) } catch (err) { logError(`[tokenomics] init failed: ${(err as Error)?.message ?? err}`) }
    registerTokenomics2Handlers(getWindow)
    startEffortTracker()
    // 2.1.3-beta.31 (plan section 3.4): the app's record of
    // each tab's canvas decisions and its one door (canvas/decision-inbox.ts),
    // kept beside the canvas records so it outlives a restart. The route of a
    // tab with no holder routed for it: nowhere for a usual-path SSH tab (its
    // hooks have no gateway on purpose) or a tab through the helper whose
    // holder keeps no decision; the gateway when it listens, holds the tab's
    // token and can carry a decision in its reply; nowhere otherwise, with why.
    const inboxFile = join(getResourcesDirectory(), 'canvas', 'decision-inbox.json')
    let inboxKept: DecisionInboxRecordItem[] = []
    try {
      const parsed = JSON.parse(readFileSync(inboxFile, 'utf8')) as { items?: unknown }
      if (Array.isArray(parsed?.items)) inboxKept = parsed.items as DecisionInboxRecordItem[]
    } catch { /* none kept yet */ }
    let inboxToSave: DecisionInboxRecordItem[] | null = null
    const writeInbox = (): void => {
      const now = inboxToSave
      inboxToSave = null
      if (now === null) return
      try {
        mkdirSync(join(getResourcesDirectory(), 'canvas'), { recursive: true })
        atomicWriteFileSync(inboxFile, JSON.stringify({ v: 1, items: now }))
      } catch (err) { logWarn(`[decision-inbox] the record could not be saved: ${(err as Error)?.message ?? err}`) }
    }
    // A change in the last 250 ms before a quit is written at the quit.
    app.once('will-quit', writeInbox)
    const decisionRoute = (id: string): RouteReading => {
      if (isRemoteHelperTab(id)) return { route: 'none', why: 'holder-no-inbox' }
      const gw = getGateway()
      if (!gw || !gw.status().listening) return { route: 'none', why: 'gateway-off' }
      if (!(gw instanceof HooksGateway) || !gw.answersWithReplies()) return { route: 'none', why: 'gateway-no-reply' }
      return gw.hasSecret(id) ? { route: 'gateway' } : { route: 'none', why: 'gateway-off' }
    }
    const decisions = startDecisionInbox({
      // A session with no run now is read as one whose CLI reads a hook's
      // reply: nothing is put or carried for it until it runs again.
      takesHookReply: (id) => { const p = providerOfSession(id); return p === null || readsHookReply(tryGetProvider(p)) },
      route: decisionRoute,
      save: (items) => {
        const first = inboxToSave === null
        inboxToSave = items
        if (!first) return
        const t = setTimeout(writeInbox, 250)
        ;(t as { unref?: () => void }).unref?.()
      },
      log: (m) => logInfo(m),
    }, inboxKept)
    // The gateway's reply to the main agent's Stop or prompt carries a tab's
    // decisions, for an in-process gateway that listens. Fix round 1 (review
    // MAJOR): no production setup sets one today. With hooks on, the gateway
    // set here is the proxy to its own process (it carries no reply source
    // across), and the in-process gateway of its fail-open is the proxy's
    // own, never set here; with hooks off, the in-process gateway never
    // listens. So decisionRoute reads every such tab's route as none
    // (`gateway-no-reply` or `gateway-off`): its decisions are typed at the
    // idle prompt, never dropped. Carrying the reply across the gateway's
    // process is open work outside this lane's files.
    onGateway((gw) => {
      if (!(gw instanceof HooksGateway)) return
      gw.setReplySource({
        reply: (sid, event, agentId) => decisions.replyFor(sid, event, agentId),
        written: (sid, keys, delivered) => decisions.replyWritten(sid, keys, delivered),
      })
      return () => gw.setReplySource(null)
    })
    // #580: the canvas marker queue watches the same hook stream for the agent's
    // turn boundary, so a verdict filed mid-turn is held rather than swallowed.
    // Both ends are injected here so the canvas IPC module needs no static
    // import of pty-manager or the gateway (see canvas-marker-delivery.ts).
    // #880: each canvas note says in its tab that it waits, by its line and canvas.
    const sayNote = (sessionId: string, line: string, canvasId: string | undefined, over: boolean): void => {
      const w = getWindow()
      if (w && !w.isDestroyed()) w.webContents.send(IPC.CANVAS_AGENT_MARKER_WAITING, { sessionId, line, canvasId, over })
    }
    startCanvasMarkerQueue({
      // A Claude session's marker is held and typed only at Claude Code's
      // ready, empty prompt, read from the session's own screen
      // (session-input submitMarker). WP2 PR 4, P4.1: a Codex session's
      // goes through the submit primitive, which answers later whether it was
      // delivered.
      // #880: a marker the door holds for a running turn says so in its tab, until it is typed or dropped.
      write: (sessionId, line, canvasId) => {
        const tell = (over?: boolean): void => sayNote(sessionId, line, canvasId, over === true)
        const answer = submitMarker(sessionId, line, canvasId, tell)
        if (answer) void answer.then(() => tell(true), () => tell(true))
        return answer
      },
      onWaiting: (sessionId, line, canvasId) => sayNote(sessionId, line, canvasId, false),
      onOver: (sessionId, line, canvasId) => sayNote(sessionId, line, canvasId, true),
      // P4.1: a Codex marker the primitive did not deliver, a Claude marker
      // dropped untyped (its run ended, or refused; never one held past its
      // bound, 2.1.3-beta.37), or a marker the queue held when its session
      // ended or restarted, is shown on the canvas, on the review it belongs
      // to. A busy or question-on-screen answer to the first is not shown
      // while its session lives, in a session that sends hook events: it is
      // written again at the next Stop. In one that sends none it is shown.
      onUndelivered: (u) => {
        const w = getWindow()
        if (w && !w.isDestroyed()) w.webContents.send(IPC.CANVAS_AGENT_MARKER_UNDELIVERED, u)
      },
      // With the agent that fired it and the tool it is
      // about, so a background agent's tool calls after the main agent's
      // Stop do not hold a decision.
      subscribe: (cb) => {
        onHookEvent((e) => { if (e.sessionId) cb(e.sessionId, e.event, { agentId: e.agentId, toolName: e.toolName }) })
      },
      // 2.1.3-beta.37: a hook event of a run the app no longer holds does not
      // make the tab's next run count as one whose turn events are heard.
      live: (sessionId) => isSessionWritable(sessionId),
    })
    // P3.10 (row 47), #861: every assistant's hook events drive Needs you by one
    // rule; what one of them needs besides, its package declares. B1d: a session
    // holding a gateway token with no PTY here yet (one kept for a restored tab
    // not shown) is its assistant's too, and so is one the session helper keeps
    // for its tab whose hook events come through its holder, with no token.
    startAttentionSource({
      assistantOf: (id) => { const p = providerOfSession(id) ?? gatewayTokenProvider(id) ?? keptProviderOf(id); return p ? tryGetProvider(p) ?? undefined : undefined },
      // #861: what a running session's screen says of a question (a permission given sends no event), by its CLI's own reading.
      readScreen: async (id) => { const p = providerOfSession(id); return (p ? await tryGetProvider(p)?.runScreen?.readQuestion?.(id, heldScreenFor(id)) : null) ?? null },
      // and the runs of a CLI that can ask before it has a hook to tell of it.
      screenRuns: (sink) => { for (const id of PROVIDER_IDS) tryGetProvider(id)?.runScreen?.onRun?.(sink) },
    })
    // P3.10 round 1 (B4): a conversation a Codex session's own Codex started
    // (its SessionStart hook) proves another session's inferred claim of it
    // wrong; the gateway hands the transcript path over before the event.
    onHookEvent((e) => { try { noteCodexHookEvent(e) } catch { /* a claim never breaks the feed */ } })
    startJankDetector()
    // 2.1.3-beta.43 (#849): one reading a minute of the app's own processes, on every build (log-minute.ts). Once
    // an hour its figures go to the week's reading (a process over 5 % of a core for six hours raises).
    try {
      startLogMinute({
        metrics: () => app.getAppMetrics(),
        ownPrivateKb: async () => (await process.getProcessMemoryInfo()).private,
        heapBytes: () => process.memoryUsage().heapUsed,
        workers: () => workerNamesByPid(serviceRegistry.snapshot().services),
        counts: () => minuteCounts(runningIds(), hooksHeard, workAtWork),
        hour: noteHourlyProcs,
        startedAt: Date.now() - Math.round(process.uptime() * 1000),
      })
      // What happened between two readings, each counted where it is known (log-marks.ts).
      watchHookMarks(onHookEvent)
      watchDisplays(() => screen.getAllDisplays())
      watchLock(powerMonitor)
    } catch (err) { logWarn('[minute] the reading did not start:', err) }
    // 2.1.3-beta.34 (freeze tracking), 2.1.3-beta.37 (crash recovery phase 1):
    // every build, never in a test (CCC_E2E_WATCHDOG=1 runs it in an e2e
    // run): a worker writes the hang record while main is held, probes the
    // drives of the folders below, keeps the heartbeat beside app-run.json
    // and hands back the last run's (the next start's notice); on a beta it
    // also captures the main thread's stack once the loop has been held 2 s.
    //
    // The build that is running, read once: the watchdog writes it as `app` of what it records, the freeze
    // record as `app` of each record, and the week (2.1.3-beta.42) raises only for the records that name it,
    // so the three are given this one value.
    const runningVersion = app.getVersion()
    try {
      const heartbeatPath = (() => {
        try { return instanceRecordPath(HEARTBEAT_FILE, { isPackaged: app.isPackaged, userData: () => app.getPath('userData') }) } catch { return null }
      })()
      const e2eHooks = e2eHooksOn(process.env, app.isPackaged)
      // The error box's wrap (main-thread-timing-install.ts) took, or one line says it did not.
      reportUserWaitFlag((m) => logInfo(m))
      // The quit guard's one line, written at once (by then app.log's stream is closed, and the
      // process ends right after it).
      const quitLog = (m: string): void => { writeLogNow('INFO', m) }
      startFreezeWatchdog({
        version: runningVersion,
        logDir: getLogDir(),
        heartbeatPath,
        // Under the e2e gate alone, CCC_E2E_WATCH_ALSO names one more folder
        // (the spec's idle reading with a second drive).
        watched: [(() => { try { return getResourcesDirectory() } catch { return null } })(), homedir(), e2eHooks ? process.env.CCC_E2E_WATCH_ALSO ?? null : null],
        onPrevious: () => { try { pushDiagnostics() } catch { /* the next push carries it */ } },
        log: (m) => logInfo(m),
        testHooks: e2eHooks,
        // The quit guard: a quit while an io worker is held in a call on a
        // drive that does not answer would never end (measured in the built
        // app), so at 'quit' the app ends its own process, after one line.
        onQuit: (fn) => { app.once('quit', fn) },
        quitLog,
      })
      // The same guard for the file threads (FRZ40), whatever the watchdog does: a thread still
      // holding a job at the teardown may be held in a file call on a drive the watchdog does not
      // probe (a rollout can be on another), and the process would wait for it at its end. At
      // 'quit' the app ends its own process then, after one line, as it does for a drive the
      // watchdog sees. Nothing is held on an ordinary quit, and this ends nothing then.
      // The threads are ended HERE too, before the guard reads its count: an update install and
      // SIGTERM leave through app.exit, which skips the quit teardown above (hard-exit.ts), so
      // nothing else has ended them, and the count would be 0 with a thread stuck. Ending them
      // twice is harmless: the second call finds nothing waiting and keeps the larger figure.
      app.once('quit', () => {
        try { shutdownFileThreads() } catch { /* never started */ }
        quitGuard({ stuck: () => 0, late: () => fileThreadsHeldAtQuit(), log: quitLog })
      })
      // Test-only, under the e2e gate alone (CCC_E2E_WATCHDOG=1, an e2e data
      // folder, an app that is not packaged): the hang record's spec and the Logs
      // spec reach these through Playwright's app.evaluate. No IPC channel, nothing the
      // preload or a page can reach; without the gate they do not exist.
      if (e2eHooks) {
        const g = globalThis as Record<string, unknown>
        g.__cccHoldMainForTest = (ms: number, file: string) => holdMainThreadForTest(ms, file)
        g.__cccHangStateForTest = () => hangStateForTest()
        g.__cccStickDriveForTest = (file: string) => stickDriveForTest(file)
        // WAIT42 PR 4: the Transcripts process holds itself in one long call behind its job helper; the Logs spec reads
        // whether the job's busy reached main while the call still ran (log-supervisor.ts holdWorkerForTest).
        g.__cccTranscriptsHoldForTest = (ms: number) => {
          const sup = getLogSupervisor()
          return sup ? sup.holdWorkerForTest(ms) : Promise.reject(new Error('no transcripts supervisor'))
        }
      }
    } catch (err) { logWarn('[freeze] the watchdog did not start:', err) }
    // The window's spans (window-watch.ts): to the watchdog's heartbeat (a
    // post to its worker, nothing when it did not start), and from
    // 2.1.3-beta.38 (RECP3 PR 3) to the session helper's running mark, which
    // the tray reads to say the app is not responding. One listener, set
    // whether or not the watchdog started: no second watcher of the window.
    setWindowSpanListener((sinceMs) => { noteWindowSpan(sinceMs); noteSessionHelperWindow(sinceMs) })
    // One JSON line per freeze in freezes.jsonl beside app.log; today's say
    // Slow in the title bar and go with Services' Copy, on every build.
    try {
      // The week's causes (2.1.3-beta.40): the freeze files read once, off the main
      // thread, on every build (the Services line says the week's total); a beta also raises a cause.
      void startFreezeWeek({
        logDir: () => getLogDir(),
        version: runningVersion,
        raise: isPrereleaseVersion(runningVersion),
        changed: () => { try { pushDiagnostics() } catch { /* the next push carries it */ } },
      })
      void startFreezeRecord({
        version: runningVersion,
        logDir: () => getLogDir(),
        takeStack: takeStackCapture,
        watchdogState,
        windowState: windowStateDuring,
        readLongTasks: (fromMs, toMs) => readRendererLongTasks(mainWindow?.webContents, fromMs, toMs),
        readPoolWatch: (fromMs, toMs) => readPoolWatch(fromMs, toMs),
        // 2.1.3-beta.40: the watchdog's worker's word on the stall (its late looks, the PC's load).
        readPcLoad: (fromMs, toMs) => readPcLoad(fromMs, toMs),
        onRecord: (_entry, record) => {
          // The week takes it too, before the push that carries it.
          try { noteFreezeForWeek(record) } catch { /* the next start reads it from the file */ }
          try { pushDiagnostics() } catch { /* the next push carries it */ }
        },
        log: (m) => logInfo(m),
        appendLine: (file, line) => appendLine(file, line),
      })
      // A sleep of the PC is no freeze: on Windows the clocks run on through
      // it, so a wake would look like one as long as the sleep.
      powerMonitor.on('suspend', () => { try { noteSystemSleep() } catch { /* never stops the suspend */ } })
      powerMonitor.on('resume', () => { try { noteSystemSleep() } catch { /* never stops the resume */ } try { servicesPublisher.resend() } catch { /* never stops the resume */ } })
    } catch (err) { logWarn('[freeze] the freeze record did not start:', err) }
    // 2.1.3-beta.42 (lane REACH41, PR 2): the one owner of trying a machine again follows the PC's sleep: a suspend aborts the
    // tries in flight (its timer stays), a resume starts the quick tries afresh. Its own guard, after the freeze record's: a
    // freeze record that does not start leaves these armed, and these never stop the PC's own suspend or resume.
    try {
      powerMonitor.on('suspend', () => { try { suspendMachineReach() } catch { /* never stops the suspend */ } })
      powerMonitor.on('resume', () => { try { resumeMachineReach() } catch { /* never stops the resume */ } })
    } catch (err) { logWarn('[remote-helper] the owner of the tries does not follow the PC\'s sleep:', err) }
    // 2.1.3-beta.42 (#787): the time the PC slept is not idle time for Vision's browser: its 15 minutes start again at the
    // wake. Its own guard, so it never stops the PC's resume nor the guards above.
    try {
      powerMonitor.on('resume', () => { try { noteVisionResume() } catch { /* never stops the resume */ } })
    } catch (err) { logWarn('[vision] the browser\'s idle clock does not follow the PC\'s sleep:', err) }
    // Main-process event-loop jank monitor: feeds the "Jank m/c" main half on the
    // Conductor services pill (the service registry stamps stallsLastMin() onto
    // every service). Stopped in before-quit.
    startLoopStallMonitor()
    registerHooksHandlers(getGateway()!)   // B1: handlers get whatever gateway backs the singleton
    // Session Watchdog (#235): wired after the gateway singleton exists so its
    // StopFailure subscription binds immediately. send() submits a Claude Code
    // session's retry as the text, then '\r' as its own write (PR 763 fix
    // round 9: one write of 64 characters or more stayed unsent), and a Codex session's by
    // the Codex composer rule (session-input submitRetry). (The channel-bus
    // paste envelope does NOT submit: formatTier1 ends at the bracketed-paste
    // close with no trailing Enter, so it only drafts. A bracketed paste with a
    // fused Enter is also swallowed by the Ink/React TUI.) The retry text is
    // already sanitized in config.ts to a single control-char-free line, so the
    // lone appended '\r' is the only submit and cannot be broken out of.
    initWatchdogManager({
      getWindow,
      isSessionAlive: isSessionWritable,
      // 2.1.3-beta.10 A2, 2.1.3-beta.18 section 4: each session's retry is the
      // retry member of its own provider's run screen (session-input
      // submitRetry): a Claude Code session's is the line, then the Enter as
      // its own write (since PR 763 fix round 9; before it, in a tab through
      // the session helper only), each after the tmux leave key on an SSH
      // Persistent session, and answers
      // nothing; a Codex session's goes through the Codex composer rule, which
      // answers, and is typed only while its incident is still on (stillWanted).
      send: (sessionId, text, stillWanted) => submitRetry(sessionId, text, stillWanted),
      // Refresh the services view live when a watchdog state changes; routed
      // through the same merge so the push carries every source (#235).
      onHealthChange: () => pushDiagnostics(),
    })
    registerWatchdogHandlers()
    // D1b: diagnostics IPC, answered by the service registry. In the
    // hooks-disabled branch no supervisor was set, so the hooks row reads stopped.
    registerServiceHealthHandlers(serviceRegistry)
    // Machines page (2.1.3-beta.6, section C). The default source says the session
    // helper is starting and holds nothing; the helper work plugs the real one in with
    // setMachinesSource (./ipc/machines-handlers). Read per call, so a swap shows at once.
    registerMachinesHandlers(getMachinesSource, getWindow)
    // 2.1.3-beta.17 (plan section A2): Linux machines for remote sessions
    // through the session helper, and their routing for the PTY manager.
    registerRemoteMachinesHandlers(getWindow)
    // What is kept of other machines is brought in line with the switches as they are now, once the machines' record can be read.
    void appMachineConversations()?.appStarted().catch((err) => logError('[main] machine conversations settings failed:', err))
    // 2.1.3-beta.14 (S16 step 4): both sweeps leave the
    // files of the agent sessions the session helper keeps for this run.
    if (hooksEnabled) {
      cleanupStaleHookEntries(sessionHelperKeptIds())   // supervisor.start() already fired proxy.start()
    }
    // U4: sweep leaked per-session mcp-<sid>.json and ccc-status-<sid>.url sidecars
    // (removed on normal dispose; a crash leaves them), and a settings-<sid>.json a
    // local launch of this install left. Independent of hooks.
    cleanupStaleMcpConfigs(sessionHelperKeptIds())
    // The pick folders a killed run's resume lists left in
    // the temp folder, a day old or more (never a running session's), swept by
    // each registered provider that keeps them (today Codex), each by itself.
    for (const { call } of providerMembers(['sweepLeftoverPickFolders'])) {
      try { call() } catch { /* best effort; the next provider's sweep still runs */ }
    }
    // #330: end the console hosts the run before left when it was ended from
    // outside, and record this run for the next start (Windows, background).
    endLeftoverConsoleHostsAtStart()

    // Shell — open URLs in system browser
    ipcMain.handle('shell:openExternal', async (_event, url: unknown) => {
      // P1.2: parse + require https rather than a startsWith prefix check, and
      // hand the OS only the normalized href (never raw renderer input).
      const href = safeExternalHttpsHref(url)
      if (href) await shell.openExternal(href)
    })

    // Fetch model pricing in background (non-blocking)
    fetchModelPricing().catch(() => {})

    // Clean up legacy CLAUDE.md vision markers
    cleanupLegacyVisionMarkers()
    // End the vision browser an earlier run recorded and could not end (#329)
    void endRecordedVisionBrowser()

    // Start the Conductor MCP server unconditionally so the status ingest, the
    // Agent Canvas and the review tools are available whether or not browser
    // vision is enabled.
    // P7.2: resolve port from build mode (dev binds 19433, prod 19333) so dev
    // + prod can coexist on the same machine without EADDRINUSE. The
    // GlobalVisionConfig.mcpPort field is now deprecated and ignored -- per-session
    // settings rewrite the mcpServers URL to this instance's actual port
    // (see per-session-settings.ts).
    // Through its keeper (above): a failed start is kept for its Services
    // row, with the reason, and the row is pushed once the start settles (a
    // push that fails there is caught and logged).
    void mcpKeeper.start()

    // P7.3: Browser-vision sub-tool: the boot only READS the Vision switch (2.1.3-beta.39: the master
    // on and Vision not saved off; vision-switch.ts, which also follows later saves). Since
    // 2.1.3-beta.42 (#787) it starts NO browser: the browser starts at the first vision call and
    // ends 15 minutes after the last one (later while a session holding a page works), so the boot costs
    // nothing and a Mac shows no second Chrome.
    //
    // Still after the renderer has loaded (+ a short settle) with a fallback timer, so the read
    // never competes with the first paint and the Services row says Idle or Off as soon as it can.
    {
      let visionStarted = false
      const startVisionOnce = () => {
        if (visionStarted) return
        visionStarted = true
        void startVisionAtBoot(getWindow)
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.once('did-finish-load', () => setTimeout(startVisionOnce, 1500))
      }
      setTimeout(startVisionOnce, 8000)
    }

    // Start update system
    // Dev mode: run the local update server + source watcher for live-reload workflow
    // Production mode: no local polling — updates are checked exclusively against
    //   GitHub releases via the check-for-updates button (see github-update.ts).
    if (!isPackagedApp()) {
      const projectRoot = getProjectRootPath()
      logInfo('[main] Dev mode: starting update server and local watcher')
      if (projectRoot) {
        startUpdateServer(projectRoot)
      }
      initUpdateWatcher(getWindow)
    } else {
      logInfo('[main] Production mode: updates via GitHub releases only')
    }

    // Start watching for statusline updates. Logs v2 (Task 8): register the
    // binder sink first so the continuous, exact transcript path carried by each
    // status JSON feeds discovery (lazy getter — no-op when logging is disabled).
    setTranscriptPathSink(routeTranscriptPath)
    // Plan P2: harvest each live session's delivered usage so the account-usage
    // page can reuse an OPEN account's figure rather than making a redundant call.
    // The email a status line reports goes too, so
    // an SSH tab's figure (no local profile) is filed under the profile with
    // that email.
    setStatuslineUsageSink((sid, buckets, hasCredits, transcriptPath, accountEmail) => recordLiveUsageForSession(sid, buckets, hasCredits, transcriptPath, Date.now(), accountEmail))
    // 2.1.3-beta.44: a session that runs a model marked "only where served" shows its account is served it.
    setStatuslineModelSink((sid, model) => {
      const served = whereServedModelOf(modelRegistry(), model)
      const profile = served ? sessionAccountProfile(sid) : undefined
      if (served && profile) getAccountsService()?.noteModelRan(profile, served)
    })
    // A session launched without the app's status line
    // reports no figure, so the page fetches its account as before.
    setLiveUsageSessionReports((sid) => !sessionLaunchedWithoutAppStatusLine(sid))
    // #509: the one reader of idle accounts' usage, Claude Code's from
    // Anthropic and Codex's through Codex itself: one account at a time, ten
    // minutes apart, three hours per account (or 10 minutes after its last
    // reading once a run of the app's own used it), waiting out rate limits
    // and failures. Never started by a page. Stopped in before-quit.
    setProviderUsageSource({
      candidates: () => getAccountsService()?.backgroundUsageCandidates() ?? [],
      lastReadingAt: (id) => getAccountsService()?.backgroundUsageLastAt(id) ?? null,
      read: async (id, freshMs) => (await getAccountsService()?.backgroundUsageRead(id, freshMs)) ?? 'skipped',
      // What a Refresh of a registry account judges and answers: the view the
      // page is shown, nothing read (its read is `read` above, the check's
      // own, which counts the reading into the usage history).
      view: async (id) => {
        const r = await getAccountsService()?.readAccountUsage({ accountId: id })
        return r && r.ok ? r.usage : null
      },
    })
    // Owner, 12 Dec 2026: a throwaway account becomes inactive after its day:
    // at start (an account already past it, once), then at a checker turn
    // once this computer's day has changed. First, then the usage repair.
    const throwawayDeps: ThrowawayExpiryDeps = {
      today: () => localDay(Date.now()),
      editProfiles: (edit) => updateProfilesStrict(edit),
      registryAccounts: () => {
        const snap = getAccountsService()?.snapshot()
        return snap && snap.registry.mode === 'ready' ? (snap.accounts as readonly ThrowawayRegistryAccount[]) : null
      },
      setRegistryInactive: (id) => makeRegistryInactiveForItsDay(id),
      markRegistry: (id, day, byHand) => markRegistryThrowawayExpired(id, day, byHand),
      log: (m) => logInfo(m),
    }
    setUsageCheckerTurnHook(() => { void throwawayExpiryTurn(throwawayDeps) })
    void throwawayExpiryTurn(throwawayDeps)
    // Owner, 12 Dec 2026: what earlier builds filed is repaired once per
    // build. At start, the readings and histories of removed accounts go;
    // each account's first whole reading repairs its weekly history.
    setUsageRepairBuild(runningBuild())
    pruneRemovedAccountsUsage()
    startAccountUsageChecker()
    // A run of the app's own that used an account with no session open makes it due for a read (#904).
    setRunEndedListener(markRunUsed)
    startStatuslineWatcher(getWindow)

    // Start polling each provider's public status page, only while it is on;
    // a switch made in the accounts service (not a settings save) reaches it
    // through the service's change subscription.
    startServiceStatusPoller(getWindow, {
      providerOn: providerOnNow,
      subscribe: (listener) => getAccountsService()?.subscribe(listener) ?? (() => {}),
    })
    // Let a freshly-mounted renderer pull the cached status immediately, rather
    // than waiting up to a full poll interval for the next push (the title-bar
    // status pills were blank until the next poll because the immediate poll
    // fired before the renderer subscribed, behind the startup splash). The
    // app's own window, top frame only (P3.4, trusted-sender.ts).
    registerServiceStatusHandlers(getWindow)
  }).catch((err) => {
    // A throw anywhere in the boot sequence above abandons every subsequent
    // subsystem registration (handlers, logging, hooks gateway, statusline,
    // service pollers) -- the window may still appear but be half-wired. Don't
    // ghost the user: log loudly and surface a dialog so a partial boot is
    // diagnosable rather than reported as random missing features.
    logError('[boot] startup failed -- the app may be partially initialised:', err)
    try {
      dialog.showErrorBox(
        `${APP_NAME} failed to start cleanly`,
        `Startup hit an error and some features may not work. Please restart the app.\n\n${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
      )
    } catch { /* dialog unavailable (very early failure) */ }
  }))

  // rc.14 review F2: on macOS, Cmd+Q emits before-quit
  // BEFORE any window close, so this body used to run -- every PTY, MCP,
  // logging, the watchdog -- and only then did the close dialog appear; Cancel
  // restored nothing. The coordinator now holds the first before-quit while a
  // window is up, asks the renderer, and re-issues the quit once the close is
  // allowed; this body runs on THAT pass, exactly once.
  quitTeardown = () => {
    // First: the quit now goes ahead, and Electron closes every window next, so
    // a sign-in window must not hold its close (a held close cancels the quit).
    setSignInWindowsQuitting(true)
    logInfo('App quitting...')
    // #397 Group 2: persist sessions BEFORE the logging teardown below tears the
    // transcript binder down — flushing after that would lose the resume targets.
    sessionDurability.flushOnExit('before-quit')
    // P3.12 (X3, Z2): the conversations written while not indexed, written now;
    // a window still open stays open (Codex's last records land after the
    // quit), and the next start closes it.
    try { flushIndexingGaps() } catch { /* best-effort */ }
    // A second launch during the user's close asked for the app to start again (close-sessions.ts): only here, with the quit under way, is it called,
    // because Electron cannot take a relaunch back. An AppImage names its own file (the path inside its mount is gone once the app exits), with no file call.
    if (relaunchWanted()) {
      makeRelaunch('a launch during the close')
    }
    // S5: mark the supervisor shutting-down BEFORE killAllPty() so a hooks-child
    // exit during teardown does NOT trigger a restart (race-free shutdown).
    try { _hooksSupervisor?.shutdown() } catch { /* never started / hooks disabled */ }
    // Flush + tear down session logging BEFORE killAllPty so a final batch is
    // written and the worker shuts down cleanly. No-op when never init / disabled.
    try { shutdownLogging() } catch { /* never init / disabled */ }
    // Tear down the tokenomics indexing worker. No-op when never init.
    try { shutdownTokenomics() } catch { /* never init */ }
    // The GitHub sync's timers (the sync, the notifications poll, the AI usage
    // meter), so none fires into a window that is being destroyed (the update
    // install and SIGTERM exits stop them in hardExitTeardown).
    try { stopGitHubSync() } catch { /* never started */ }
try { getWatchdogManager()?.disposeAll() } catch { /* never init */ }
    try { stopFreezeWatchdog() } catch { /* never started */ }
    // The file threads end without waiting for a job (FRZ40): one held in a file call on a
    // drive that does not answer cannot be ended, and the freeze watchdog's quit guard ends
    // the process then, as it does for its own drive threads.
    try { shutdownFileThreads() } catch { /* never started */ }
    try { stopFreezeRecord() } catch { /* never started */ }
    // Kill any GUI-subsystem tool still being captured (#379). Its stdio is
    // piped to us, so leaving it running orphans a process nobody can see.
    try { stopAllCapturedRuns() } catch { /* never started */ }
    // An installer the setup left running, and any sign-in still under way, is ended at once,
    // its whole tree with it. The terminals first, so the force is not late.
    try { stopAssistantRun(true) } catch { /* none running */ }
    try { stopSignInTerminals(true) } catch { /* none running */ }
    try { getAccountsService()?.stopSignIns() } catch { /* no accounts service */ }
    // Usage track MP8: a fresh usage read under way is stopped first, so the
    // flush below kills its helper too, and none starts again.
    try { getAccountsService()?.stopUsageReads() } catch { /* no accounts service */ }
    // WP2 PR 4, P4.5: a Codex cloud agent still running is stopped here too,
    // so the flush below ends its whole tree (as killAllAgents a Claude agent).
    try { stopBackgroundAgentRuns() } catch { /* none running */ }
    // A question being answered in place is stopped too, so the flush below ends its run's whole tree.
    try { stopAskAnswers() } catch { /* none running */ }
    // A headless CLI run stopped but still reading its process table would
    // otherwise leave its chain below cmd.exe running once the app is gone.
    try { flushPendingProviderCliKills() } catch { /* nothing pending */ }
    stopServiceStatusPoller()
    try { stopAccountUsageChecker() } catch { /* never started */ }
    // A usage save still waiting for the file thread (a thread held, or one the quit has just
    // ended) is written here, on this thread, as it was before saves moved off it (FRZ40). After
    // the usage checker's stop above, which may have made the last one.
    try { flushConfigSavesAtQuit() } catch { /* best-effort */ }
    stopLoopStallMonitor()
    stopUpdateWatcher()
    stopUpdateServer()
    // No browser start begins from here on: the boot's timers can still fire, and a
    // start after the end below would start a browser nothing ends.
    refuseVisionStartsAtQuit()
    stopGlobalVision()
    // stopGlobalVision is async + fire-and-forget here, so its trailing browser
    // teardown may not run before the process exits. killSpawnedBrowser is sync
    // + idempotent — call it directly so the headless Chrome tree dies on quit.
    killSpawnedBrowser()
    stopConductorMcpServer()
    killAllAgents()
    // A setup token's terminal is main's own, outside pty-manager, while its
    // approval is waited for: killAllPty does not reach it, so it ends here,
    // before killAllPty so a throw there cannot skip it.
    appSetupTokens()?.stop()
    // So is an Insights report's /insights terminal (#317), for the same
    // reason; it cannot throw.
    killInsightsPty()
    killAllPty()
    // Every terminal through the session helper ends with a normal quit: the
    // end messages go here, and will-quit waits (briefly) for their answers.
    try { shutdownSessionHelper() } catch { /* never started */ }
    closeAllWebviews()
    closeAllAccountPanes()
    // Pull from the singleton barrel — `hooksGateway` declared inside the
     // app.whenReady() callback above is out of scope here, which threw an
     // uncaught ReferenceError on every quit and crashed the app before it
     // could emit any cleanup logs (visible in dev logs as the trigger that
     // killed an actively-spawning PTY mid-launch and removed its
     // settings-<sid>.json before claude could read it).
    try { getGateway()?.stop().catch(() => { /* ignore shutdown error */ }) } catch { /* gateway never started */ }
    closeDebugLogger()
  }
  app.on('before-quit', (e) => closeCoordinator.onBeforeQuit(() => e.preventDefault()))
  // Held for the session helper's holders to answer (at most 1.5 s) and for
  // the terminals the quit killed itself to end (at most 1 s); else not held.
  app.on('will-quit', (e) => holdQuitForSessionHelper(e))

  app.on('window-all-closed', () => {
    // On macOS, apps conventionally stay running when all windows are closed
    // (the user quits via Cmd+Q or the app menu) -- but not their PTYs: rc.15
    // review R6, see onAllWindowsClosed. A setup token's terminal is one of
    // them, ended first so a throw in killAllPty cannot skip it.
    onAllWindowsClosed({
      platform: process.platform,
      quit: () => app.quit(),
      endStragglerPtys: () => { appSetupTokens()?.stop(); killAllPty() },
    })
  })

  // On macOS, re-create the window when the dock icon is clicked and no windows exist
  app.on('activate', () => {
    if (!movingFolder && BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
}

export { mainWindow }
