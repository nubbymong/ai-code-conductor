/**
 * IPC Channel Constants — single source of truth for all Electron IPC channel names.
 * Import from here in both main process handlers and preload scripts.
 */

export const IPC = {
  // App info
  APP_IS_DEV: 'app:isDev',
  // Command buttons v1 (ADR-040): this computer's home folder, for the header
  // of this computer's partner terminal. No argument; the app's window only.
  APP_HOME_DIR: 'app:homeDir',
  // The step a close or an update is on (2.1.3-beta.42, WAIT42 PR 5, #823): main to the app's own window, one way, BEFORE the
  // step's work starts. A closed union (shared/app-steps.ts); the window parses it, keeps the last one and sends nothing back.
  APP_STEP: 'app:step',
  /** Window to main, one way, one boolean (2.1.3-beta.42, WAIT42 PR 6): a restore is under way. Only the splash reads it. */
  APP_READY: 'app:ready',

  // A link clicked in a terminal (2.1.3-beta.42, MACU42 pull request 1): the
  // address and the terminal's id, nothing else. Main parses the address
  // itself (http and https only; shared/terminal-link.ts), opens nothing for an
  // address of this computer printed on another machine, and answers
  // { opened } or { opened: false, why }. The shared 'shell:openExternal'
  // stays https only for every other caller. The app's window only.
  SHELL_OPEN_TERMINAL_LINK: 'shell:openTerminalLink',

  // The Agent tools page (2.1.3-beta.38): for each of its rows (vision,
  // canvas, review), the ids of the sessions using it now. No argument; the
  // app's window only.
  AGENT_TOOLS_IN_USE: 'agentTools:inUse',

  // Config management
  CONFIG_LOAD_ALL: 'config:loadAll',
  CONFIG_LOAD: 'config:load',
  CONFIG_SAVE: 'config:save',
  CONFIG_MIGRATE: 'config:migrateFromLocalStorage',

  // Window management
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close',
  WINDOW_FORCE_CLOSE: 'window:forceClose',
  WINDOW_ALLOW_CLOSE: 'window:allowClose',
  WINDOW_CANCEL_CLOSE: 'window:cancelClose',
  WINDOW_IS_MAXIMIZED: 'window:isMaximized',
  WINDOW_MAXIMIZED_CHANGED: 'window:maximized-changed',
  WINDOW_CLOSE_REQUESTED: 'window:closeRequested',
  // Issue #848: the window asks whether its size has settled (the screens, the
  // system's moves; window-home.ts). No argument; an empty answer, when it has;
  // the app's window only.
  WINDOW_SETTLED: 'window:settled',

  // Dialog
  DIALOG_OPEN_FOLDER: 'dialog:openFolder',

  // Clipboard. (clipboard:saveImage, which answered a saved picture's path,
  // went with the path route in 2.1.3-beta.22: ADR-032.)
  // Main-process clipboard text read (#145). Focus-independent, unlike the
  // renderer's navigator.clipboard.readText(), and retried for Windows
  // delayed-render. Used by the terminal paste keybinding.
  CLIPBOARD_READ_TEXT: 'clipboard:readText',
  // 2.1.3-beta.42 (#854, ADR-069): renderer -> main, the text a program in a
  // terminal sent for the clipboard (OSC 52), taken by the window's rule
  // (shared/program-clipboard.ts). Main checks the text's shape again, writes
  // it for the app's own window alone, and logs none of it.
  CLIPBOARD_WRITE_PROGRAM_COPY: 'clipboard:writeProgramCopy',
  // ADR-032 (plan 2.1.3-beta.21 phase 2): renderer -> main, PasteKeyPress ->
  // PasteKeyResult. The image paste key (or the text paste chord with no text
  // on the clipboard) was pressed in a session, focused or not. No clipboard
  // content and no path: main reads the clipboard itself (src/main/paste).
  PASTE_IMAGE_KEY: 'paste:imageKey',

  // Credentials
  CREDENTIALS_SAVE: 'credentials:save',
  CREDENTIALS_DELETE: 'credentials:delete',
  KEY_STORE_KIND: 'keyStore:kind',

  // PTY
  PTY_SPAWN: 'pty:spawn',
  PTY_WRITE: 'pty:write',
  PTY_RESIZE: 'pty:resize',
  PTY_EARLIER: 'pty:earlier',   // renderer -> main: a tab id. main -> renderer, suffixed with :sessionId at runtime: EarlierMessage (shared/earlier-output.ts), the tab's earlier lines in parts, then the end (#848)
  PTY_KILL: 'pty:kill',
  PTY_DATA: 'pty:data',   // Suffixed with :sessionId at runtime
  PTY_EXIT: 'pty:exit',   // Suffixed with :sessionId at runtime
  PTY_REPLAY_AT_HOLDER_SIZE: 'pty:replayAtHolderSize',   // main -> renderer, suffixed with :sessionId at runtime: ReplayAtHolderSize, just before that replay on pty:data, and ReplayOver once it is over
  PTY_PLAN_MODE_NOTE: 'pty:planModeNote',   // main -> renderer, suffixed with :sessionId at runtime: PlanModeWhy, a Codex Plan mode launch whose /plan main could not type, here or on another machine
  PTY_USUAL_PATH_NOTE: 'pty:usualPathNote',   // main -> renderer, suffixed with :sessionId at runtime: one line of text (at most REMOTE_ROUTE_NOTE_MAX), `<reason key>: <sentence>` (shared/remote-machines.ts routeNoteOf), why this start of an SSH tab started nothing; the window reads the key for the tab's state and action (2.1.3-beta.30; the key from 2.1.3-beta.38, the remote cutover); a tab on this computer is sent one of two words (RESUME_NOT_FOUND_NOTE or RESUME_NOT_FOUND_NO_LIST_NOTE, shared/resume-not-found.ts: the resume list can or cannot start here) when the conversation it was asked to resume is nowhere, or OPENING_TEXT_NOT_SENT_NOTE (shared/opening-text-note.ts) when it started without its opening text (2.1.3-beta.40)
  PTY_HELD_TERMINAL_LOST: 'pty:heldTerminalLost',   // main -> renderer, one channel (not suffixed), payload the terminal's id (a tab's, or its partner's): its held terminal could not be attached again, just before its pty:exit; heard whether or not a view of it listens
  PTY_HELD_LINK: 'pty:heldLink',   // main -> renderer, one channel (not suffixed), payload { sessionId, link: 'up' | 'off' | 'none', terminal }: a tab's own terminal on this computer that the session helper holds says its link to its holder (2.1.3-beta.34, the approved "Restart session" mockup v2: Reconnect beside Restart)
  PTY_LINK_RETRY: 'pty:linkRetry',   // main -> renderer, one channel (not suffixed), payload { sessionId, terminal, word: 'retrying' | 'back' | 'gaveup' }: a tab's own terminal, on this computer or another machine, starts to attach again, is attached again, or gave up (2.1.3-beta.40, the approved "Title bar statuses" v1: the title bar names the machine and the session that were lost). Read by shared/link-retry.ts; nothing from the terminal goes with it
  PTY_RECONNECT_HELD: 'pty:reconnectHeld',   // renderer -> main (invoke), payload the tab's id: the status line's Reconnect on a tab on this computer the session helper holds, whose link is off; its terminal attaches again to the session its holder kept, never an end or a new start; answers 'started' | 'linked' | 'gone' (2.1.3-beta.34); 2.1.3-beta.42 (REACH41 PR 3, PR 5): the payload may also be a left-running card's id, which main resolves from the saved state it read itself, and the answers are also 'ended' and 'restart' (a card never answers 'restart'); an id main did not hand out answers 'gone'
  REMOTE_REACH: 'remote:reach',   // main -> renderer, one channel (not suffixed), on change only, to the app's window only: ReachView (shared/reach-view.ts), the machines tabs wait for (Reconnecting, Checking, Unreachable, Needs Check) and the tab ids that wait, were taken, ended or never launched (2.1.3-beta.42, lane REACH41 PR 3); only ids and words cross
  REMOTE_REACH_READ: 'remote:reachRead',   // renderer -> main (invoke), no payload: the same view once, for a window that reloaded; the app's window only
  PTY_INTEGRITY_REPORT: 'pty:integrityReport',   // renderer -> main per-session byte/resize report
  PTY_TABS_RESTORED: 'pty:tabsRestored',   // renderer -> main: { id, cwd? }[], the tabs Resume restored, a local agent tab with its folder (2.1.3-beta.19; its config id for an unmarked SSH Persistent tab went in 2.1.3-beta.40)
  PTY_TABS_COMING_BACK: 'pty:tabsComingBack',   // renderer -> main: string[], the ids of the tabs an after-update restore brings back, named at the startup load before any is restored
  PTY_TAB_SHOWN: 'pty:tabShown',   // renderer -> main: string, a tab shown and starting now

  // SSH connection-flow controller (manual mode user-gated stages).
  // Main->renderer notification is suffixed with :<sessionId> at runtime.
  SSH_FLOW_STATE: 'ssh:flowState',           // suffix :<sessionId>
  SSH_FLOW_GET_STATE: 'ssh:flow:getState',
  SSH_FLOW_RUN_POSTCOMMAND: 'ssh:flow:runPostCommand',
  SSH_FLOW_LAUNCH_CLAUDE: 'ssh:flow:launchClaude',
  SSH_FLOW_SKIP: 'ssh:flow:skip',
  // SSH tmux enhancement (items 8/9/10): push per-session persistence +
  // remote-account descriptors to the renderer. Suffix :<sessionId>.
  SSH_SESSION_INFO: 'ssh:sessionInfo',
  // item 4: renderer asks main to END the remote (tmux kill-session + sidecar
  // cleanup over a separate ssh exec) before/instead of a plain close.
  SSH_END_REMOTE: 'ssh:endRemote',
  // 2.1.3-beta.42 (REACH41 PR 5): the two doors that let the window ask main to dial a machine at its own word (ssh:checkDetachedLive,
  // a list read over ssh; ssh:pingHost, an ICMP echo and a knock on the SSH port) are gone. The cards read what main says of each machine
  // (REMOTE_REACH), and a press names a card main read from its own saved state (PTY_RECONNECT_HELD).

  // Statusline
  STATUSLINE_UPDATE: 'statusline:update',

  // Live reasoning effort pushed from the hooks gateway (main -> renderer).
  HOOKS_EFFORT_UPDATE: 'hooks:effortUpdate',

  // Model/effort registry (spec 2026-06-11): hydrate + hot-reload push (main -> renderer).
  REGISTRY_GET: 'registry:get',
  REGISTRY_UPDATE: 'registry:update',

  // Sentinel (spec 2026-06-11 §5/§6)
  SENTINEL_GET_STATE: 'sentinel:getState',
  SENTINEL_STATE_UPDATE: 'sentinel:stateUpdate',
  SENTINEL_APPLY: 'sentinel:apply',
  SENTINEL_REVERT: 'sentinel:revert',
  SENTINEL_SET_STATUS: 'sentinel:setStatus',
  SENTINEL_RERUN: 'sentinel:rerun',

  // Debug
  DEBUG_OPEN_FOLDER: 'debug:openFolder',
  LOG_MARK: 'log:mark',                                         // renderer -> main: (kind, number or page id), one way (#849)
  // WP2 PR 4 (P4.4, row 56): a provider account's own log folders, beside the
  // app's "Open logs folder". Keyed by account id: main resolves every folder
  // (the account's log folder, and the one its settings name when they name
  // one) and never takes a path from the renderer; replies name folder kinds,
  // never paths.
  DEBUG_ACCOUNT_LOG_FOLDERS: 'debug:accountLogFolders',       // renderer -> main: () -> AccountLogFolders[]
  DEBUG_OPEN_ACCOUNT_LOG_FOLDER: 'debug:openAccountLogFolder', // renderer -> main: { accountId, folder } -> AccountLogFolderOpenResult

  // T8b (bug #5): the exact-conversation resume target for a session — {uuid,cwd}
  // read off the latest bound transcript, or null. Used at session-save time to
  // persist resumeUuid/resumeCwd onto SavedSession for app-relaunch. Handled by
  // resume-handlers.ts (routes through the transcript binder; no DB).
  LOGS_GET_RESUME_TARGET: 'logging:getResumeTarget',

  // Logs v2 — detection-driven warned wipe of the OLD log artifacts (first run).
  // DETECT reports the inventory (bytes + paths); CONFIRM performs the deletion
  // after the renderer's blocking modal proceeds.
  LOGS2_WIPE_DETECT: 'logs2:wipe:detect',
  LOGS2_WIPE_CONFIRM: 'logs2:wipe:confirm',

  // Logs v2 — the transcript-chat read surface. All request/response channels
  // route through getLogSupervisor().query(kind, args) (the forked transcripts
  // worker). Args are Zod-validated in logs2-handlers.ts before the supervisor is
  // ever called. LOGS2_NEW_MESSAGES is a PUSH (main -> renderer) forwarding the
  // worker's new-messages fan-out so the open chat view can live-tail.
  // LOGS40: the page lists conversations. Groups (by: recent | projects | machines |
  // accounts | dates), a page of one group, the outline of one conversation, the facts and
  // lists of one (read only), the conversation a session is in, and the delete of one.
  LOGS2_CONVERSATION_GROUPS: 'logs2:conversationGroups',
  LOGS2_CONVERSATIONS: 'logs2:conversations',
  LOGS2_OUTLINE: 'logs2:outline',
  LOGS2_CONVERSATION: 'logs2:conversation',
  LOGS2_CONVERSATION_FOR_SESSION: 'logs2:conversationForSession',
  LOGS2_DELETE_CONVERSATION: 'logs2:deleteConversation',
  LOGS2_READ_MESSAGES: 'logs2:readMessages',
  LOGS2_SEARCH: 'logs2:search',
  LOGS2_RENAME_SESSION: 'logs2:renameSession',
  LOGS2_CLEAR_ALL: 'logs2:clearAll',
  LOGS2_INGEST_STATUS: 'logs2:ingestStatus',
  LOGS2_NEW_MESSAGES: 'logs2:newMessages',   // push: main -> renderer
  // 2.1.3-beta.39 (LG1): a Logs view is on screen (the Logs page, or a session's
  // Logs pane) or none is. main: { on: boolean } (strict), only from the app
  // window's main frame; true makes the log worker read live transcripts every
  // second, false once a minute. The renderer leaving sends false for itself.
  LOGS2_FOLLOW: 'logs2:follow',
  // LOGS40 actions on a conversation, each by its id alone: main finds the files, the folder and the config
  // in the index and never takes a path from the page. Resume's target, Export (a save dialog or a folder
  // dialog in main, or the clipboard), a name, and the folder opened in the shell.
  LOGS2_RESUME_TARGET: 'logs2:resumeTarget',
  LOGS2_EXPORT: 'logs2:export',
  LOGS2_RENAME_CONVERSATION: 'logs2:renameConversation',
  LOGS2_OPEN_PROJECT_FOLDER: 'logs2:openProjectFolder',
  // LOGS40 PR 4 (Settings, Logs group): the index's size and the counts Keep for names, and Reclaim space.
  // Neither takes an argument (strict): main reads and compacts its own file and never takes a path.
  LOGS2_STORAGE: 'logs2:storage',
  LOGS2_RECLAIM: 'logs2:reclaim',

  // Updates
  UPDATE_CHECK: 'update:check',
  UPDATE_GET_VERSION: 'update:getVersion',
  UPDATE_INSTALL_RESTART: 'update:installAndRestart',
  // The update dialog's counts (read-only, counts only).
  UPDATE_SESSIONS_KEPT: 'update:sessionsKept',
  // 2.1.3-beta.34 (lane UH): what came of each restored tab after an update (read-only; ids, outcomes and reason keys only).
  UPDATE_RESTORE_OUTCOMES: 'update:restoreOutcomes',
  UPDATE_HAS_SOURCE_PATH: 'update:hasSourcePath',
  UPDATE_GET_SOURCE_PATH: 'update:getSourcePath',
  UPDATE_SET_SOURCE_PATH: 'update:setSourcePath',
  UPDATE_SELECT_SOURCE_PATH: 'update:selectSourcePath',
  UPDATE_AVAILABLE: 'update:available',
  UPDATE_SOURCE_CONFIGURED: 'update:sourceConfigured',
  UPDATE_SERVER_CONNECTED: 'update:serverConnected',

  // Setup
  /** The page's first question: answered once main has checked that the window hears keys. */
  SETUP_WINDOW_HEARS: 'setup:windowHears',
  SETUP_GET_DEFAULT_DATA_DIR: 'setup:getDefaultDataDir',
  SETUP_SELECT_DATA_DIR: 'setup:selectDataDir',
  SETUP_SET_DATA_DIR: 'setup:setDataDir',
  SETUP_GET_DATA_DIR: 'setup:getDataDir',
  SETUP_GET_RESOURCES_DIR: 'setup:getResourcesDir',
  SETUP_SELECT_RESOURCES_DIR: 'setup:selectResourcesDir',
  SETUP_SET_RESOURCES_DIR: 'setup:setResourcesDir',
  SETUP_IS_CLI_READY: 'setup:isCliReady',
  SETUP_PROBE_CLI: 'setup:probeCli',
  SETUP_SPAWN_CLI_SETUP: 'setup:spawnCliSetup',
  SETUP_KILL_CLI_SETUP: 'setup:killCliSetup',

  // 2.1.3-beta.45: the one short setup (ipc/first-setup-handlers.ts). The LINE and ENDED channels are main's own sends
  // to the window that asked; the rest are asked by the app's own window.
  FIRST_SETUP_RUN: 'firstSetup:run',
  FIRST_SETUP_STOP_RUN: 'firstSetup:stopRun',
  FIRST_SETUP_RUN_LINE: 'firstSetup:runLine',
  FIRST_SETUP_RUN_ENDED: 'firstSetup:runEnded',
  FIRST_SETUP_SIGN_IN: 'firstSetup:signIn',
  FIRST_SETUP_CANCEL_SIGN_IN: 'firstSetup:cancelSignIn',
  FIRST_SETUP_SIGN_IN_LINE: 'firstSetup:signInLine',
  FIRST_SETUP_FOLDER: 'firstSetup:folder',
  FIRST_SETUP_PICK_FOLDER: 'firstSetup:chooseFolder',
  FIRST_SETUP_USE_FOLDER: 'firstSetup:useFolder',
  FIRST_SETUP_COMPUTER_NAME: 'firstSetup:computerName',
  FIRST_SETUP_FOLDER_THERE: 'firstSetup:folderThere',
  /** The setup is done: the folders in use are written down. */
  FIRST_SETUP_FINISHED: 'firstSetup:finished',
  // The Mac's permissions page: what Screen Recording says, the request, the pane of System Settings, and a restart.
  FIRST_SETUP_SCREEN: 'firstSetup:screen',
  FIRST_SETUP_ASK_SCREEN: 'firstSetup:askScreen',
  FIRST_SETUP_SCREEN_SETTINGS: 'firstSetup:screenSettings',
  FIRST_SETUP_REOPEN: 'firstSetup:reopen',

  // #374: write a glyph-corruption diagnostic (atlas event log + a window
  // screenshot) so a user who sees the fault can capture and share it.
  DIAGNOSTICS_CAPTURE_GLYPH: 'diagnostics:captureGlyph',

  // Screenshots
  SCREENSHOT_CAPTURE_RECTANGLE: 'screenshot:captureRectangle',
  SCREENSHOT_CAPTURE_WINDOW: 'screenshot:captureWindow',
  SCREENSHOT_LIST_WINDOWS: 'screenshot:listWindows',
  // Snap's own overlay (src/main/snap/overlay.ts), its page only: the page asks
  // for its display's picture once (invoke), then answers once (send). Spelled
  // out again in src/preload/snap-overlay.ts, a sandboxed preload that may not
  // load this file (tests/unit/main/snap-overlay.test.ts holds the two equal).
  SNAP_OVERLAY_READY: 'snapOverlay:ready',
  SNAP_OVERLAY_ANSWER: 'snapOverlay:answer',
  // 2.1.3-beta.32 (plan D17, D18, lane L0): the pictures folder the app kept before this
  // beta, for the one Settings line: its count, size and oldest date, and Clear. Shapes in
  // shared/pictures.ts; served in ipc/screenshot-handlers.ts (lane L2), which also removed the
  // renderer's start-up clean-up channel: the sweep runs in main (pictures-sweep.ts).
  PICTURES_SUMMARY: 'pictures:summary', // -> PicturesSummaryAnswer
  PICTURES_CLEAR: 'pictures:clear',     // -> PicturesClearResult

  // Session persistence
  SESSION_SAVE: 'session:save',
  SESSION_LOAD: 'session:load',
  SESSION_CLEAR: 'session:clear',
  SESSION_HAS_SAVED: 'session:hasSaved',
  SESSION_OFFER_STANDING: 'session:offerStanding', // renderer -> main: no argument; whether each saved session its machine keeps is held, ended or unanswered (ids and machines from main's saved file)
  SESSION_GRACEFUL_EXIT: 'session:gracefulExit',

  // Insights
  INSIGHTS_RUN: 'insights:run',
  INSIGHTS_RUN_ALL: 'insights:runAll',
  INSIGHTS_GET_CATALOGUE: 'insights:getCatalogue',
  INSIGHTS_GET_REPORT: 'insights:getReport',
  INSIGHTS_GET_KPIS: 'insights:getKpis',
  INSIGHTS_GET_LATEST: 'insights:getLatest',
  INSIGHTS_IS_RUNNING: 'insights:isRunning',
  INSIGHTS_STATUS_CHANGED: 'insights:statusChanged',

  // Notes
  NOTES_LIST: 'notes:list',
  NOTES_LOAD: 'notes:load',
  NOTES_SAVE: 'notes:save',
  NOTES_DELETE: 'notes:delete',
  NOTES_REORDER: 'notes:reorder',

  // Legacy versions
  LEGACY_FETCH_VERSIONS: 'legacyVersion:fetchVersions',
  LEGACY_IS_INSTALLED: 'legacyVersion:isInstalled',
  LEGACY_INSTALL: 'legacyVersion:install',
  LEGACY_REMOVE: 'legacyVersion:remove',
  LEGACY_LIST_INSTALLED: 'legacyVersion:listInstalled',
  LEGACY_INSTALL_PROGRESS: 'legacyVersion:installProgress',

  // Vision (global MCP server)
  VISION_START: 'vision:start',
  VISION_STOP: 'vision:stop',
  VISION_STATUS: 'vision:status',
  VISION_LAUNCH: 'vision:launch',
  VISION_SAVE_CONFIG: 'vision:saveConfig',
  VISION_GET_CONFIG: 'vision:getConfig',
  VISION_STATUS_CHANGED: 'vision:statusChanged',
  /** 2.1.3-beta.42 (#787): the window to main, one way: the sessions it draws working, when that list changes. */
  VISION_SESSIONS_AT_WORK: 'vision:sessionsAtWork',

  // Cloud agents
  CLOUD_AGENT_DISPATCH: 'cloudAgent:dispatch',
  CLOUD_AGENT_CANCEL: 'cloudAgent:cancel',
  CLOUD_AGENT_REMOVE: 'cloudAgent:remove',
  CLOUD_AGENT_RETRY: 'cloudAgent:retry',
  CLOUD_AGENT_LIST: 'cloudAgent:list',
  CLOUD_AGENT_GET_OUTPUT: 'cloudAgent:getOutput',
  CLOUD_AGENT_CLEAR_COMPLETED: 'cloudAgent:clearCompleted',
  CLOUD_AGENT_STATUS_CHANGED: 'cloudAgent:statusChanged',
  CLOUD_AGENT_OUTPUT_CHUNK: 'cloudAgent:outputChunk',

  // Service status
  SERVICE_STATUS: 'serviceStatus:update',
  SERVICE_STATUS_GET: 'serviceStatus:get',
  SERVICE_HEALTH_GET: 'serviceHealth:get',
  SERVICE_HEALTH_UPDATE: 'serviceHealth:update',
  SERVICE_RESTART: 'serviceHealth:restart',
  // 2.1.3-beta.32 (lane L17 step L17.2): the helpers' reports
  // for the Services overlay; true while it is open -> HelperHealthSnapshot.
  HELPER_HEALTH_GET: 'serviceHealth:helpers',
  // 2.1.3-beta.36 (lane SVB): usage, read once for each card as the overlay
  // opens, in both views. The app's own -> AppUsage; one machine's, by its
  // key (a length-capped string) -> MachineUsage.
  APP_USAGE_GET: 'serviceHealth:appUsage',
  MACHINE_USAGE_GET: 'serviceHealth:machineUsage',

  // Machines page (2.1.3-beta.6): This computer's session helper and the
  // terminals it holds. All four are renderer -> main invokes; the page reads
  // on open, when its tab comes back to the front, on Refresh and after each
  // action, so there is no push.
  MACHINES_STATUS: 'machines:status',              // -> MachineStatus (never rejects; a helper that cannot answer reads failed)
  MACHINES_SELF_TEST: 'machines:selfTest',         // -> SelfTestResult
  MACHINES_END_SESSION: 'machines:endSession',     // (id: string) -> { ok, message? }
  MACHINES_REATTACH: 'machines:reattach',          // (id: string) -> { ok, message? }
  // 2.1.3-beta.17 (plan section A2): Linux machines added for remote sessions
  // through the session helper. Invokes too; the page reads after each action.
  MACHINES_REMOTE_STATE: 'machines:remote:state',      // -> RemoteMachinesState
  MACHINES_REMOTE_PREPARE: 'machines:remote:prepare',  // (configId: string) -> RemoteConsent; nothing is sent
  MACHINES_REMOTE_ADD: 'machines:remote:add',          // (token: string) -> RemoteActionResult
  // 2.1.3-beta.38 (the upgrade migration): the update flow's machines page, asked once per computer.
  UPGRADE_MOVE_PLAN: 'upgrade:move:plan',              // -> UpgradeMovePlan; not due when it cannot be read
  UPGRADE_MOVE_ANSWER: 'upgrade:move:answer',          // (UpgradeMoveRequest) -> UpgradeMoveResult
  MACHINES_REMOTE_CHECK: 'machines:remote:check',      // (did: string) -> RemoteActionResult
  MACHINES_REMOTE_REMOVE: 'machines:remote:remove',    // (did: string) -> RemoteActionResult
  // 2.1.3-beta.34 (lane MB): the Memory page's reading of one machine, through its session helper's
  // memory mode (counts, sizes and project folders only; helper/src/memory.rs).
  MACHINES_REMOTE_MEMORY: 'machines:remote:memory',    // (did: string) -> RemoteMemoryAnswer
  // 2.1.3-beta.19 section 1.2: the sessions the helper keeps (one list exec per machine), End of one by its
  // machine and helper session id (the card), and End of a tab's own kept session by its app session id
  // (the close question, or a session left running).
  MACHINES_REMOTE_SESSIONS: 'machines:remote:sessions',      // -> RemoteSessionsState
  MACHINES_REMOTE_END_SESSION: 'machines:remote:endSession', // (did: string, sid: string) -> RemoteActionResult
  MACHINES_REMOTE_END_TAB: 'machines:remote:endTab',         // (sessionId: string, did?: string) -> RemoteActionResult
  // A tab's next Restart ends its CLI on its machine and launches it again on its conversation.
  MACHINES_REMOTE_RESTART_PROGRAM: 'machines:remote:restartProgram', // (sessionId: string) -> RemoteActionResult
  // 2.1.3-beta.34 (Restart session v2, shapes in shared/program-update.ts): what main has read of the
  // harnesses' updates (and its push when that changes), and a restart's install step where the tab runs.
  PROGRAM_UPDATE_READING: 'program-update:reading', // () -> ProgramUpdateReading
  PROGRAM_UPDATE_CHANGED: 'program-update:changed', // push: ProgramUpdateReading
  PROGRAM_UPDATE_RUN: 'program-update:run',         // (ProgramUpdateRequest) -> ProgramUpdateResult
  // 2.1.3-beta.20 section 3 (Sign in on this machine; shapes in shared/host-accounts.ts): each machine's
  // accounts as its last read found them (no exec), a sign-out on a machine, and two pushes: a machine's
  // accounts after each read, and a helper tab's account notice (it started nothing; a sign-in tab ended).
  // MACHINES_REMOTE_REMOVE takes (did, opts?: RemoteRemoveOptions) from this beta.
  MACHINES_REMOTE_ACCOUNTS: 'machines:remote:accounts',                 // -> HostAccountsState
  MACHINES_REMOTE_ACCOUNT_SIGN_OUT: 'machines:remote:accountSignOut',   // (req: HostSignOutRequest) -> HostSignOutResult
  MACHINES_REMOTE_ACCOUNTS_CHANGED: 'machines:remote:accountsChanged',  // main -> renderer: HostMachineAccounts
  REMOTE_ACCOUNT_NOTICE: 'remote:accountNotice',                        // main -> renderer: HostAccountNotice
  // 2.1.3-beta.32 (lane L15): a tab's session helper update, one channel (not suffixed).
  REMOTE_HELPER_UPDATE: 'remote:helperUpdate',                          // main -> renderer: HelperUpdateNotice (shared/helper-update.ts)
  // Round 2 (R1): Adopt, the user's own choice to make folders that read as another computer's this computer's again.
  MACHINES_REMOTE_ACCOUNTS_ADOPT: 'machines:remote:accountsAdopt',      // (req: HostAdoptRequest) -> HostAdoptResult
  // 2.1.3-beta.26: a key passphrase or a password the user types for the session helper's
  // ssh (shapes in shared/remote-sign-in.ts): main asks, and the renderer answers each question once.
  REMOTE_SIGN_IN_ASK: 'machines:remote:signInAsk', // main -> renderer: RemoteSignInAsk
  REMOTE_SIGN_IN_ANSWER: 'machines:remote:signInAnswer', // (a: RemoteSignInAnswer) -> boolean (it answered an open question)
  // 2.1.3-beta.32 (plan v3.2 lane L0): Add a machine by the machine itself (Connect, a
  // read-only look, then Add on the question's token as today), rename in place, and This computer's tools
  // reading by a call of its own (D55). Shapes in shared/remote-machines.ts and shared/machines.ts; the
  // handlers come with lane L5.
  MACHINES_REMOTE_CONNECT: 'machines:remote:connect', // (req: RemoteConnectRequest) -> RemoteConnectAnswer; nothing is written there
  MACHINES_REMOTE_RENAME: 'machines:remote:rename',   // (did: string, name: string) -> RemoteActionResult; '' returns to the host's own name
  MACHINES_TOOLS: 'machines:tools',                   // (refresh: boolean) -> ThisComputerToolsAnswer; from memory under 60 s unless refresh
  // 2.1.3-beta.32 step L5.5 (the approved mockup's Add panel): Browse for a key file. The
  // system's file picker; the answer is a path, never the file (the app never opens or reads it).
  MACHINES_REMOTE_PICK_KEY_FILE: 'machines:remote:pickKeyFile', // () -> string | null
  // 2.1.3-beta.39 (containers under machines): save one container's entry on its machine (the app
  // window only): exactly the machine's id, the container's name and its engine, mode, sudo and shell
  // (shared/container-save.ts). Writes the machine's record; nothing reaches the machine.
  MACHINES_REMOTE_SAVE_CONTAINER: 'machines:remote:saveContainer', // (req: ContainerSave) -> RemoteActionResult

  // CLI
  CLI_CHECK: 'cli:check',
  CLI_PATH: 'cli:path',
  CLI_VERSION: 'cli:version',

  // Ask Command Center help workspace
  HELP_WORKSPACE: 'help:workspace',
  // WP2 PR 4 (P4.3, row 53): Ask Conductor on a provider whose prompt takes a
  // question only as text typed at its ready composer. HAND_OFF gives a live
  // Ask tab its next question through main's submit primitive (P4.1), never
  // as raw keystrokes and a carriage return; NOTICE is main's one-line report
  // for the dock: the characters removed before typing (question 6, default
  // A), or a question not delivered and why.
  ASK_CONDUCTOR_HAND_OFF: 'askConductor:handOff', // renderer -> main: { sessionId, question } -> SubmitTextResult
  ASK_CONDUCTOR_NOTICE: 'askConductor:notice',    // push: main -> renderer: AskConductorNotice
  ASK_CONDUCTOR_CANCEL: 'askConductor:cancel',    // renderer -> main: { sessionId, question } -> boolean (a waiting question taken back)
  // 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the window's
  // newest app state for Ask Conductor (shared/ask-app-state.ts), kept by
  // main for the Conductor MCP server's read-only app_state tool; main keeps
  // only the allowlist's fields (readAskAppState).
  ASK_CONDUCTOR_STATE: 'askConductor:state',      // renderer -> main: AskAppState -> boolean (kept)
  // 2.1.3-beta.45 (GUIDE45): a question about the app, answered where it was
  // asked (ask-conductor/answer.ts), one at a time; the app's own window only.
  ASK_ANSWER: 'ask:answer',                       // renderer -> main: { question } -> AskAnswer
  ASK_CANCEL: 'ask:cancel',                       // renderer -> main: () -> boolean
  // 2.1.3-beta.10 (#333): a command bar prompt button's text for the agent in
  // a session's main pane. Main types it by one rule for every session
  // (session-input submitPrompt) and reads the Send or Type it only setting
  // itself; the renderer never sends the Enter.
  PTY_SUBMIT_PROMPT: 'pty:submitPrompt', // renderer -> main: { sessionId, text } -> PromptButtonResult
  // 2.1.3-beta.25 plan phase 3: Compact (the status
  // strip) or the model pill (the command bar) on a Codex session on another
  // machine through the session helper. Main types the command by the run
  // screen's rule, reading the holder's screen there (session-input
  // submitCliCommand); only the CLI's own control lines are taken.
  PTY_SUBMIT_COMMAND: 'pty:submitCommand', // renderer -> main: { sessionId, command } -> SubmitTextResult
  // 2.1.3-beta.42 (#853): a text of one of the two calls above waits for a
  // turn to end. `waitId` is the number the preload sent with that call.
  PTY_SUBMIT_WAITING: 'pty:submitWaiting', // main -> renderer: waitId
  // renderer -> main: waitId. The caller takes back a pty:submitPrompt text
  // that still waits (a dialog that closed); nothing not yet typed is typed.
  PTY_SUBMIT_DROP: 'pty:submitDrop',

  // Tokenomics v2 — SQLite-backed summary/sessions/detail + index push
  TOKENOMICS2_SUMMARY: 'tokenomics2:summary',
  TOKENOMICS2_SESSIONS: 'tokenomics2:sessions',
  TOKENOMICS2_SESSION_DETAIL: 'tokenomics2:sessionDetail',
  TOKENOMICS2_INDEX_STATUS: 'tokenomics2:indexStatus',
  TOKENOMICS2_INDEX_PROGRESS: 'tokenomics2:indexProgress',
  TOKENOMICS2_INDEX_COMPLETE: 'tokenomics2:indexComplete',
  // Usage track MP9: the providers and accounts the stored usage has (the
  // Account filter's choices). No arguments; keys and provider names only.
  TOKENOMICS2_ACCOUNTS: 'tokenomics2:accounts',
  // 2.1.3-beta.4: the page's Rescan. No arguments; every transcript is read
  // again from its first byte and what is stored stays. Replies TkRescanResult.
  TOKENOMICS2_RESCAN: 'tokenomics2:rescan',
  // 2.1.3-beta.39: the Tokenomics page is on screen, or is not. renderer ->
  // main: { onScreen: boolean } (strict), only from the app window's main
  // frame; replies nothing. True keeps the usage worker watching; false (or
  // the renderer going away) lets it go to sleep. Nothing else is taken.
  TOKENOMICS2_ON_SCREEN: 'tokenomics2:onScreen',

  // Provider accounts (WP2 commit 3): the one provider-neutral Accounts
  // surface. Requests name opaque ids only; replies are views, never paths,
  // tokens, keys or environment values. SECRET is one-way (send, no reply).
  PROVIDER_ACCOUNTS_SNAPSHOT: 'providerAccounts:snapshot',
  PROVIDER_ACCOUNTS_CHANGED: 'providerAccounts:changed', // main -> renderer: AccountsSnapshot
  PROVIDER_ACCOUNTS_DISCOVER: 'providerAccounts:discover',
  PROVIDER_ACCOUNTS_INSTALL_RECIPES: 'providerAccounts:installRecipes',
  // Add it to PATH for me (ADR-024): the provider id only; main computes the
  // one folder it appends.
  PROVIDER_ACCOUNTS_ADD_TO_PATH: 'providerAccounts:addToPath',
  PROVIDER_ACCOUNTS_SET_ENABLED: 'providerAccounts:setEnabled',
  PROVIDER_ACCOUNTS_BEGIN_SETUP: 'providerAccounts:beginSetup',
  PROVIDER_ACCOUNTS_ISSUE_SECRET_HANDLE: 'providerAccounts:issueSecretHandle',
  PROVIDER_ACCOUNTS_SECRET: 'providerAccounts:secret',
  PROVIDER_ACCOUNTS_SIGN_IN: 'providerAccounts:signIn',
  PROVIDER_ACCOUNTS_SIGN_IN_OUTPUT: 'providerAccounts:signInOutput', // main -> the renderer that started it: SignInOutputEvent
  PROVIDER_ACCOUNTS_CANCEL_SIGN_IN: 'providerAccounts:cancelSignIn',
  PROVIDER_ACCOUNTS_SIGN_IN_AGAIN: 'providerAccounts:signInAgain', // an existing managed account, in its own realm; output on SIGN_IN_OUTPUT
  PROVIDER_ACCOUNTS_COMPLETE_SETUP: 'providerAccounts:completeSetup',
  PROVIDER_ACCOUNTS_ABANDON_SETUP: 'providerAccounts:abandonSetup',
  PROVIDER_ACCOUNTS_REFRESH_STATUS: 'providerAccounts:refreshStatus',
  PROVIDER_ACCOUNTS_LOGOUT: 'providerAccounts:logout',
  PROVIDER_ACCOUNTS_SET_LIFECYCLE: 'providerAccounts:setLifecycle',
  PROVIDER_ACCOUNTS_SET_DEFAULT: 'providerAccounts:setDefault',
  PROVIDER_ACCOUNTS_UPDATE_IDENTITY: 'providerAccounts:updateIdentity',
  PROVIDER_ACCOUNTS_CREATE_GROUP: 'providerAccounts:createGroup',
  PROVIDER_ACCOUNTS_RENAME_GROUP: 'providerAccounts:renameGroup',
  PROVIDER_ACCOUNTS_DELETE_GROUP: 'providerAccounts:deleteGroup',
  PROVIDER_ACCOUNTS_LINK_IDENTITY: 'providerAccounts:linkIdentity',
  PROVIDER_ACCOUNTS_UNLINK_IDENTITY: 'providerAccounts:unlinkIdentity',
  PROVIDER_ACCOUNTS_ADOPT_EXTERNAL: 'providerAccounts:adoptExternal',
  PROVIDER_ACCOUNTS_PROBE_EXTERNAL: 'providerAccounts:probeExternal',
  PROVIDER_ACCOUNTS_RECONCILE_SIGN_IN: 'providerAccounts:reconcileSignIn',
  PROVIDER_ACCOUNTS_RESOLVE_CONFLICT: 'providerAccounts:resolveConflict',
  PROVIDER_ACCOUNTS_SET_REVIEWER_DEFAULT: 'providerAccounts:setReviewerDefault',
  PROVIDER_ACCOUNTS_SET_SETTINGS_CHOICE: 'providerAccounts:setSettingsChoice',
  // Usage track MP3: allowance views, provider-neutral. The stream sends each
  // account's view on the caller's private reply channel
  // (PROVIDER_USAGE_RESULT_PREFIX + 24 hex) as it is ready; nothing for a
  // provider that is off. A closed account may be read afresh (MP8,
  // ADR-022: one short-lived helper of the provider's own CLI); the page
  // closing stops the caller's stream and its read (USAGE_STREAM_STOP).
  PROVIDER_ACCOUNTS_USAGE_STREAM: 'providerAccounts:usageStream',
  PROVIDER_ACCOUNTS_USAGE_STREAM_STOP: 'providerAccounts:usageStreamStop',
  PROVIDER_ACCOUNTS_USAGE_ONE: 'providerAccounts:usageOne',

  // Memory
  // 2.1.3-beta.34 (lane MB, review round 1): memory:recentSessions and
  // memory:writeFrontmatter are gone with the dashboard that called them.
  MEMORY_SCAN: 'memory:scan',
  MEMORY_READ: 'memory:read',
  MEMORY_DELETE: 'memory:delete',
  // 2.1.3-beta.34 (lane MB): the Memory page v2's reading of this computer (a worker thread), and Open
  // and Reveal of a path that reading listed (memory-map.ts).
  MEMORY_MAP: 'memory:map',                       // -> LocalMemoryAnswer
  MEMORY_OPEN: 'memory:open',                     // (path: string) -> boolean
  MEMORY_REVEAL: 'memory:reveal',                 // (path: string) -> boolean

  // GitHub sidebar
  GITHUB_CONFIG_GET: 'github:config:get',
  GITHUB_CONFIG_UPDATE: 'github:config:update',
  GITHUB_PROFILE_ADD_PAT: 'github:profile:addPat',
  GITHUB_PROFILE_ADOPT_GHCLI: 'github:profile:adoptGhCli',
  GITHUB_PROFILE_REMOVE: 'github:profile:remove',
  GITHUB_PROFILE_RENAME: 'github:profile:rename',
  GITHUB_PROFILE_UPDATE: 'github:profile:update',
  GITHUB_PROFILE_TEST: 'github:profile:test',
  GITHUB_OAUTH_START: 'github:oauth:start',
  GITHUB_OAUTH_POLL: 'github:oauth:poll',
  GITHUB_OAUTH_CANCEL: 'github:oauth:cancel',
  GITHUB_REAUTH_PROFILE: 'github:reauth:profile',
  GITHUB_GHCLI_DETECT: 'github:ghcli:detect',
  GITHUB_REPO_DETECT: 'github:repo:detect',
  GITHUB_SESSION_CONFIG_UPDATE: 'github:session:updateConfig',
  GITHUB_SESSION_CONTEXT_GET: 'github:session:context:get',
  GITHUB_LOCALGIT_GET: 'github:localgit:get',
  GITHUB_SYNC_NOW: 'github:sync:now',
  GITHUB_SYNC_FOCUSED_NOW: 'github:sync:focused:now',
  GITHUB_FOCUS_CHANGED: 'github:focus:changed',
  GITHUB_SYNC_PAUSE: 'github:sync:pause',
  GITHUB_SYNC_RESUME: 'github:sync:resume',
  GITHUB_DATA_GET: 'github:data:get',
  GITHUB_DATA_UPDATE: 'github:data:update',
  GITHUB_SYNC_STATE_UPDATE: 'github:sync:stateUpdate',
  GITHUB_ACTIONS_RERUN: 'github:actions:rerun',
  GITHUB_PR_MERGE: 'github:pr:merge',
  GITHUB_PR_READY: 'github:pr:ready',
  GITHUB_REVIEW_REPLY: 'github:review:reply',
  GITHUB_NOTIF_MARK_READ: 'github:notif:markRead',
  GITHUB_NOTIFICATIONS_UPDATE: 'github:notifications:update',
  // AI-credits (Copilot) usage meter
  GITHUB_AI_USAGE_GET: 'github:aiUsage:get',
  GITHUB_AI_USAGE_UPDATE: 'github:aiUsage:update',

  // Webview pane (per-session WebContentsView)
  WEBVIEW_CHECK: 'webview:check',                 // HEAD probe (CORS-bypass)
  WEBVIEW_OPEN: 'webview:open',                   // create+attach view at bounds
  WEBVIEW_CLOSE: 'webview:close',                 // detach+destroy view
  WEBVIEW_FORGET: 'webview:forget',               // destroy view AND wipe its persist:webview-<id> profile (session closed for good)
  WEBVIEW_SET_BOUNDS: 'webview:setBounds',        // re-position on resize/scroll
  WEBVIEW_SET_VISIBLE: 'webview:setVisible',      // attach/detach without destroying
  WEBVIEW_RELOAD: 'webview:reload',               // force-reload bypassing cache
  WEBVIEW_CAPTURE: 'webview:capture',             // capturePage() PNG dataURL for freeze
  WEBVIEW_NAV_BACK: 'webview:navBack',
  WEBVIEW_NAV_FORWARD: 'webview:navForward',
  WEBVIEW_GO_HOME: 'webview:goHome',              // re-load original URL
  WEBVIEW_CLOSE_ALL: 'webview:closeAll',          // emergency: destroy every view (escape hatch)
  WEBVIEW_ESCAPE_PRESSED: 'webview:escapePressed', // main → renderer: user pressed Esc inside a WebContentsView
  WEBVIEW_NAVIGATE: 'webview:navigate',           // load a (validated http/https) URL in an EXISTING view -- the address bar
  WEBVIEW_OPEN_EXTERNAL: 'webview:openExternal',  // hand a (validated http/https) URL to the OS browser
  WEBVIEW_NAVIGATED: 'webview:navigated',         // main → renderer: { sessionId, url, title, canGoBack, canGoForward, loading }
  WEBVIEW_AGENT_PUSH: 'webview:agentPush',        // main → renderer: { sessionId, url } — the agent pushed a page to the USER's in-app browser (raises the Browser-tool pill; never navigates the active view)
  BROWSER_STORE_ASK: 'browserStore:ask',          // ask this computer's key store before a page of the built-in browser is shown; answers how the door stands (KeyStoreState)

  // Per-account claude.ai web session (#216): sign in via the system browser,
  // hold the cookies in a per-account partition, open artifacts as that account.
  ACCOUNT_WEB_STATUS: 'accountWeb:status',
  /** Web-session status ONLY. A local JSON read, so an active account answers
   *  at once. A record that reads expired first checks the account's live
   *  claude.ai session cookie (a bounded partition cookie read, up to 1.5 s:
   *  main/account-web/web-session-expiry.ts). Unlike ACCOUNT_WEB_STATUS, it
   *  never awaits the `claude auth status` subprocess. */
  ACCOUNT_WEB_WEB_STATUS: 'accountWeb:webStatus',
  ACCOUNT_WEB_SIGN_IN: 'accountWeb:signIn',
  ACCOUNT_WEB_SIGN_IN_STATE: 'accountWeb:signInState',
  ACCOUNT_WEB_CANCEL: 'accountWeb:cancel',
  ACCOUNT_WEB_SIGN_OUT: 'accountWeb:signOut',
  ACCOUNT_WEB_OPEN_ARTIFACTS: 'accountWeb:openArtifacts',
  /** A link a sign-in tab's terminal shows (plan 2.1.3-beta.32, L9.3): the
   *  CLI's sign-in address opens in the account's own window, on its own
   *  partition; any other link in the system browser. https only
   *  (main/account-web/sign-in-link.ts). */
  ACCOUNT_WEB_OPEN_SIGN_IN_LINK: 'accountWeb:openSignInLink',
  ACCOUNT_WEB_SET_AUTH_METHOD: 'accountWeb:setAuthMethod',
  ACCOUNT_WEB_SET_AUTH_BROWSER: 'accountWeb:setAuthBrowser',
  ACCOUNT_WEB_SET_SIGN_IN_MODE: 'accountWeb:setSignInMode',
  // The pane's ACCOUNT surface (#439/#475): a claude.ai-only view on the
  // account's partition, hosted in the browser pane rectangle. Nav state
  // rides WEBVIEW_NAVIGATED; auth/email state rides PANE_STATE.
  ACCOUNT_WEB_PANE_OPEN: 'accountWeb:paneOpen',
  ACCOUNT_WEB_PANE_CLOSE: 'accountWeb:paneClose',
  ACCOUNT_WEB_PANE_BOUNDS: 'accountWeb:paneBounds',
  ACCOUNT_WEB_PANE_VISIBLE: 'accountWeb:paneVisible',
  ACCOUNT_WEB_PANE_RELOAD: 'accountWeb:paneReload',
  ACCOUNT_WEB_PANE_GET_STATE: 'accountWeb:paneGetState',
  ACCOUNT_WEB_PANE_CAPTURE: 'accountWeb:paneCapture', // #501: still image (PNG data URL) of the session's account view, for a menu over it
  ACCOUNT_WEB_PANE_STATE: 'accountWeb:paneState', // main → renderer: AccountPaneState
  ACCOUNT_WEB_PANE_CLOSED: 'accountWeb:paneClosed', // main → renderer: main force-closed the surface (sign-out/delete/crash)
  // A Codex account's chatgpt.com web session (WP2 PR 4, P4.6, row 58), keyed
  // by its registry account id. Every channel answers the app's own window
  // only, takes the `account` id class only, and acts only for a known,
  // non-archived Codex account. The pane's other controls (close, bounds,
  // visible, reload, state, and the two pushes above) are session-keyed and
  // shared with the claude.ai surface.
  CODEX_WEB_STATUS: 'codexWeb:status',
  CODEX_WEB_SIGN_IN: 'codexWeb:signIn',
  CODEX_WEB_SIGN_IN_STATE: 'codexWeb:signInState',
  CODEX_WEB_CANCEL: 'codexWeb:cancel',
  CODEX_WEB_SIGN_OUT: 'codexWeb:signOut',
  CODEX_WEB_PANE_OPEN: 'codexWeb:paneOpen',

  // Hooks gateway
  HOOKS_TOGGLE: 'hooks:toggle',
  HOOKS_HEARD: 'hooks:heard',
  HOOKS_GET_STATUS: 'hooks:getStatus',
  HOOKS_EVENT: 'hooks:event',
  HOOKS_STATUS: 'hooks:status',

  // Codex review MCP (P6)
  CODEX_REVIEW_USAGE_GET: 'codex-review:usage:get',
  CODEX_REVIEW_USAGE_UPDATED: 'codex-review:usage:updated',

  // GUI-subsystem executables (#379). A command button types into a live pty,
  // whose shell HAS a console, so a Subsystem=2 tool attaches to it and paints
  // its log over the pane. PROBE reads the target's PE header to say so; RUN
  // re-parents the tool onto the console-less main process, where its output
  // can actually be captured. See shared/gui-exe.ts.
  EXE_PROBE: 'exe:probe',                                           // renderer -> main: { command, cwd? } -> ExeProbeResult
  EXE_RUN_START: 'exe:run:start',                                   // renderer -> main: { command, cwd? } -> CapturedRunStart
  EXE_RUN_RELEASE: 'exe:run:release',                               // renderer -> main: { runId } -> boolean; stop capturing, LEAVE it running
  EXE_RUN_CANCEL: 'exe:run:cancel',                                 // renderer -> main: { runId } -> boolean; KILLS the program
  EXE_RUN_DATA: 'exe:run:data',                                     // push: main -> renderer (the requesting WebContents only), CapturedRunChunk
  EXE_RUN_EXIT: 'exe:run:exit',                                     // push: main -> renderer, CapturedRunExit

  // Conductor Channels (v1.5.10)
  CHANNELS_SEND: 'channels:send',                                   // renderer -> main: dispatch a payload
  CHANNELS_RETRACT: 'channels:retract',                             // renderer -> main: send retraction follow-up
  CHANNELS_FORCE_TIER: 'channels:forceTier',                        // renderer -> main: per-session tier override
  CHANNELS_LEDGER_EVENT: 'channels:ledgerEvent',                    // main -> renderer: live ledger row
  CHANNELS_RULE_CRUD: 'channels:ruleCRUD',                          // renderer -> main: payload { op: 'list'|'save'|'delete', ... }
  CHANNELS_STANDING_APPROVAL_CRUD: 'channels:standingApprovalCRUD', // renderer -> main: payload { op: 'list'|'add'|'remove', ... }
  CHANNELS_RENDERER_READY: 'channels:rendererReady',   // renderer -> main: listeners mounted (a handshake; main gates no permission)
  CHANNELS_ATTENTION: 'channels:attention',            // main -> renderer: { sessionId, needsAttention, question? }
  CHANNELS_CAPABILITY_DIAGNOSTICS: 'channels:capabilityDiagnostics',// renderer -> main: capability + handshake history
  CHANNELS_INTRO_DISMISSED: 'channels:introDismissed',              // renderer -> main: persist first-run dismissal
  CHANNELS_KILL_SWITCH: 'channels:killSwitch',                      // renderer -> main: toggle disableConductorChannels

  // Account profiles (per-process CLAUDE_CONFIG_DIR multi-account)
  ACCOUNT_PROFILES_LIST: 'accountProfiles:list',
  ACCOUNT_PROFILES_CREATE: 'accountProfiles:create',
  ACCOUNT_PROFILES_RENAME: 'accountProfiles:rename',
  ACCOUNT_PROFILES_SET_ACTIVE: 'accountProfiles:setActive',
  ACCOUNT_PROFILES_DELETE: 'accountProfiles:delete',
  ACCOUNT_PROFILES_REFRESH_IDENTITY: 'accountProfiles:refreshIdentity',
  ACCOUNT_PROFILES_AUTH_INFO: 'accountProfiles:authInfo',
  ACCOUNT_PROFILES_CAPTURE_DETECTED: 'accountProfiles:captureDetected',
  /** Read-only credential GENERATION for a profile (file stamp + signed-in), no token contents:
   *  the re-auth poll completes on a credential change, not on the pre-existing email (rc.14 review F7). */
  ACCOUNT_PROFILES_CREDENTIAL_STAMP: 'accountProfiles:credentialStamp',
  ACCOUNT_GLOBAL_EMAIL_GET: 'accountProfiles:globalEmail',
  /** Managed-launch preflight reports, newest first: what the account-isolation
   *  hardening did to recent launches, and anything it could not confirm.
   *  Read-only. It names the variables and settings KEYS that were removed and
   *  never a credential value: the two paths that could carry file text into it
   *  (a JSON parse failure, a read failure) are reduced to a position and an
   *  errno in the main process before they leave it. */
  ACCOUNT_MANAGED_LAUNCH_REPORTS: 'accountProfiles:managedLaunchReports',

  // All-accounts usage overview (fetch each profile's usage without a session)
  ACCOUNT_USAGE_FETCH_ALL: 'accountUsage:fetchAll',
  // Streaming variant: emits each account's usage as it resolves (open accounts
  // instantly, closed ones as their staggered calls land) so the page can fill
  // per-account skeleton rows in load order instead of waiting for the whole set.
  ACCOUNT_USAGE_FETCH_ALL_STREAM: 'accountUsage:fetchAllStream',
  ACCOUNT_USAGE_FETCH_ONE: 'accountUsage:fetchOne',
  // Usage track MP3: the bucket labels of the saved and live figures, for the
  // Settings toggles. Cached data only: no network and no credential read.
  ACCOUNT_USAGE_KNOWN_LABELS: 'accountUsage:knownLabels',
  // Each active profile's newest figure, marked
  // stale, so the Account usage page draws every card at once with its last
  // reading. Takes no input. Cached data only: no network, no credential read.
  ACCOUNT_USAGE_LAST_KNOWN: 'accountUsage:lastKnown',

  // 2.1.3-beta.31, the Accounts dashboard (plan
  // section 3.1). The names and their shapes only (the beta's contract, lane
  // L0): each handler and its preload bridge come together with the lane that
  // answers it (L1), so no renderer call can reach one before main answers it.
  // The shapes are in shared/account-types.ts. No credential crosses any of them.
  /** renderer -> main: () -> AccountUsageHistory[]: each account's kept usage
   *  history (per day, how far its weekly window rose; the weekly window's
   *  readings over the last 8 days). Cached data only: no network, no
   *  credential read. (2.1.3-beta.34: the token-usage tracker's own
   *  history channel is gone with the tracker.) */
  ACCOUNTS_USAGE_HISTORY: 'accounts:usage-history',
  /** renderer -> main: (req: SetThrowawayRequest) -> SetThrowawayResult: mark
   *  an account of either store a throwaway, with the day it drops to the free
   *  plan, or clear the mark; written beside the rename and colour writes. */
  ACCOUNTS_SET_THROWAWAY: 'accounts:set-throwaway',
  /** renderer -> main: () -> SessionAccountEntry[]: the app's own record of the
   *  sessions it started and the account each runs on (session-accounts.json),
   *  kept after a tab closes. Ids and titles only. */
  ACCOUNTS_SESSIONS: 'accounts:sessions',
  // 2.1.3-beta.37 (crash recovery, phase 2): each saved config's record of
  // the account it last ran on (config-accounts.json). Ids only. No channel
  // sets an entry: main writes them at a launch it took.
  /** renderer -> main: () -> ConfigAccountEntry[]: the record. */
  ACCOUNTS_CONFIG_ACCOUNTS: 'accounts:config-accounts',
  /** renderer -> main: (req: ForgetConfigAccountRequest) -> boolean: a
   *  config's record is let go (the config dialog's edit of its account). */
  ACCOUNTS_CONFIG_ACCOUNT_FORGET: 'accounts:config-account-forget',
  /** main -> renderer: ConfigAccountEntry[]: the record after a change. */
  ACCOUNTS_CONFIG_ACCOUNTS_CHANGED: 'accounts:config-accounts-changed',
  /** renderer -> main: (req: UsageRefreshRequest) -> UsageRefreshResult
   *  (shared/usage-types.ts): one account's usage read now, on the user's
   *  Refresh, only while its held reading says No reading since reset
   *  (usage/account-usage.ts readUsageOnAsk). Ids and figures only;
   *  never a sign-in renewal. */
  ACCOUNTS_USAGE_REFRESH: 'accounts:usage-refresh',
  // 2.1.3-beta.44: the setup token (setup-token.ts). No request carries a token and no answer does: Copy puts it on the
  // clipboard in main, while the window that shows it once is open.
  /** renderer -> main: () -> SetupTokensState. */
  ACCOUNTS_SETUP_TOKEN_STATE: 'accounts:setup-token-state',
  /** renderer -> main: ({ accountId }) -> SetupTokenMade, with the shown start when it is made. */
  ACCOUNTS_SETUP_TOKEN_MAKE: 'accounts:setup-token-make',
  ACCOUNTS_SETUP_TOKEN_CANCEL: 'accounts:setup-token-cancel',
  ACCOUNTS_SETUP_TOKEN_DELETE: 'accounts:setup-token-delete',
  /** renderer -> main: ({ accountId, machineId, on }) -> boolean. */
  ACCOUNTS_SETUP_TOKEN_TICK: 'accounts:setup-token-tick',
  ACCOUNTS_SETUP_TOKEN_COPY: 'accounts:setup-token-copy',
  ACCOUNTS_SETUP_TOKEN_COPY_CLOSE: 'accounts:setup-token-copy-close',

  // Reliable per-session account identity (main -> renderer push at spawn; renderer pull on mount)
  ACCOUNT_IDENTITY_UPDATE: 'identity:accountUpdate',
  ACCOUNT_IDENTITY_GET: 'identity:accountGet',
  ACCOUNT_NEW_DETECTED: 'account:new-detected',

  // Agent Canvas (2.2) — per-session review surface served over ccc-ux://
  CANVAS_GET_STATE: 'canvas:getState',                 // renderer -> main: { sessionId } -> CanvasState | null
  CANVAS_RENDER: 'canvas:render',                      // renderer -> main: register a new content version
  CANVAS_SET_ACTIVE_VERSION: 'canvas:setActiveVersion',// renderer -> main: switch the surfaced version
  CANVAS_CHANGED: 'canvas:changed',                    // push: main -> renderer (a render/switch happened)
  CANVAS_SNAPSHOT_REQUEST: 'canvas:snapshotRequest',   // push: main -> renderer: capture the live frame (id-correlated)
  CANVAS_SNAPSHOT_RESULT: 'canvas:snapshotResult',     // renderer -> main: the reply to one snapshotRequest
  CANVAS_RECLAIM: 'canvas:reclaim',                    // renderer -> main: OPEN HERE — point this session at a canvas IT ALREADY OWNS. Transfers nothing; a foreign canvas is refused (M4: the transfer path is canvas:resume)
  CANVAS_TOTALS: 'canvas:totals',                      // renderer -> main: { sessionIds, openTileSessionIds? } -> CanvasTotalsAnswer (what the Canvas button of each tab asked about shows, in one answer; the listing's own ownership, privacy and resume rules; no path, no note text)
  CANVAS_DELETE: 'canvas:delete',                      // renderer -> main: the USER deletes a canvas and its files (refused when a LIVE other session owns it; a completed canvas is its owner's alone)
  CANVAS_ARCHIVE_ARTIFACT: 'canvas:archiveArtifact',   // renderer -> main: { sessionId, canvasId, versionId, archived } -> tuck an artifact into (or out of) the Archived history group (reversible; owner-scoped)
  CANVAS_DELETE_ARTIFACT: 'canvas:deleteArtifact',     // renderer -> main: { sessionId, canvasId, versionId } -> permanently delete an artifact, its versions and their review notes (owner-scoped)

  // Agent Canvas M4 — the ownership lease: the project Library, resume/dismiss
  // of ownerless in-flight work, and the read-only view of somebody else's
  // memorialised canvas. The PRIVACY RULE — an in-flight canvas whose owner is
  // LIVE and is not the caller is invisible — is enforced in MAIN, on the
  // library and the totals channels, never left to the renderer.
  CANVAS_LIBRARY_LIST: 'canvas:libraryList',           // renderer -> main: { sessionId, openTileSessionIds, query?, tab?, filter?, sort? } -> { rows: CanvasLibraryRow[]; truncated }
  CANVAS_RESUME: 'canvas:resume',                      // renderer -> main: { sessionId, canvasId, expectedOwnerSessionId, openTileSessionIds } -> compare-and-set adoption; first wins, everyone else gets 'changed'
  CANVAS_DISMISS: 'canvas:dismiss',                    // renderer -> main: { sessionId, canvasId, openTileSessionIds } -> DISCARD an ownerless (or own) in-flight canvas and its evidence
  CANVAS_GET_READONLY: 'canvas:getReadonly',           // renderer -> main: { sessionId, canvasId } -> CanvasState | null; COMPLETED canvases only for a non-owner, same project

  // Agent Canvas P3 — reviews & annotations (the review loop, spec §6)
  CANVAS_REVIEW_GET_STATE: 'canvas:reviewGetState',    // renderer -> main: { sessionId } -> CanvasReviewState | null
  CANVAS_ANNOTATION_UPSERT: 'canvas:annotationUpsert', // renderer -> main: create/update a draft note
  CANVAS_ANNOTATION_DELETE: 'canvas:annotationDelete', // renderer -> main: remove a draft note
  CANVAS_REVIEW_SUBMIT: 'canvas:reviewSubmit',         // renderer -> main: freeze the draft (+ sketch PNG exports); carries the decision (approve/reject) — required
  CANVAS_VERSION_VERDICT: 'canvas:versionVerdict',     // renderer -> main: zero-note verdict on a version { sessionId, versionId?, state, note? }; approve/reject also settles that artefact's earlier rounds, approve auto-completes
  CANVAS_AGENT_MARKER: 'canvas:agentMarker',           // renderer -> main (#580): { sessionId, canvasId, line } -> the one chat line that TELLS the agent a verdict/review was filed; owner-only against the named canvas, control-stripped, queued while the agent's turn is open and flushed at the boundary, never written blind into a streaming TUI
  CANVAS_AGENT_MARKER_WAITING: 'canvas:agentMarkerWaiting', // push: main -> renderer (#880): { sessionId, line, canvasId?, over } -> that canvas note of the session waits for its running turn; over, it was typed or dropped
  CANVAS_AGENT_MARKER_UNDELIVERED: 'canvas:agentMarkerUndelivered', // push: main -> renderer (WP2 PR 4, P4.1): CanvasMarkerUndelivered -> a queued marker the submit primitive could not deliver (no ready prompt within the queue's bound, a prompt on screen, a write never drawn), or a Claude Code marker dropped untyped (claude-marker-typing.ts: held past the same bound, its run ended); the canvas shows it on the review it belongs to
  CANVAS_CLAUDE_MARKER_ASK: 'canvas:claudeMarkerAsk',  // push: main -> renderer: ClaudeMarkerAsk -> read (probe) or type a canvas marker at a Claude Code session's prompt, typed only when the session's own screen reads the ready, empty prompt (src/renderer/lib/claudePrompt.ts); id-correlated
  // 2.1.3-beta.31 (RC2): the session's canvas decisions that have not reached its agent (canvas/decision-notices.ts), shown on its tab and the Agent Canvas with why, Send again and Copy.
  CANVAS_DECISION_NOTICES: 'canvas:decisionNotices',   // renderer -> main: { sessionId } -> CanvasDecisionNotice[]; the app window's main frame only
  CANVAS_DECISION_SEND_AGAIN: 'canvas:decisionSendAgain', // renderer -> main: { sessionId, key } -> { sent }: a listed decision handed to the typing again (a claim, typed once the prompt reads ready)
  CANVAS_DECISION_DISMISS: 'canvas:decisionDismiss',   // renderer -> main: { sessionId, key } -> { dismissed }: a listed decision leaves the record (offered only after Copy)
  CANVAS_DECISION_NOTICES_CHANGED: 'canvas:decisionNoticesChanged', // push: main -> renderer: { sessionId } after a change of that session's decisions
  CANVAS_CLOSED_DECISION_NOTICES: 'canvas:closedDecisionNotices', // renderer -> main: { sessionId } -> ClosedTabDecisionNotice[]: closed tabs' ENDED decisions on this project's canvases (the front page's Copy and Dismiss); the app window's main frame only
  CANVAS_CLAUDE_MARKER_ANSWER: 'canvas:claudeMarkerAnswer', // renderer -> main: ClaudeMarkerAnswer, the reply to one claudeMarkerAsk; the app window's main frame only
  CANVAS_SESSION_GUIDANCE: 'canvas:sessionGuidance',  // renderer -> main (WP2 PR 4, P4.1): { sessionId } -> CanvasSessionGuidance | null; whether that session's launch carried the canvas and vision skills' guidance with the tools, for the canvas page's one line. A pure read of the launch record
  CANVAS_VERSION_REOPEN: 'canvas:versionReopen',       // renderer -> main: C1 reopen a version for review (later ready versions -> withdrawn); wakes no round
  CANVAS_ANNOTATION_REOPEN: 'canvas:annotationReopen', // renderer -> main: the USER puts a closed note back in play
  CANVAS_REVIEW_REOPEN: 'canvas:reviewReopen',         // renderer -> main: { sessionId, canvasId, reviewId } -> the USER puts a whole settled ROUND back in play (the only other revival there is)
  CANVAS_REVIEW_MARK_SEEN: 'canvas:reviewMarkSeen',    // renderer -> main: the USER has these addressed notes on screen (releases the agent close-out barrier; no MCP path here, ever)
  CANVAS_COMPOSER_DRAFT_SET: 'canvas:composerDraftSet',     // renderer -> main: { sessionId, canvasId, draft } -> persist the half-written note (W14: text, decision, target, images, sketch scene)
  CANVAS_COMPOSER_DRAFT_CLEAR: 'canvas:composerDraftClear', // renderer -> main: { sessionId, canvasId } -> drop it (submitted, or the user cleared the composer)
  CANVAS_COMPLETE: 'canvas:complete',                  // renderer -> main: { sessionId, canvasId } -> the USER signs the subject off (#476; refused while anything is owed, or not owned by that session)
  CANVAS_COMPLETE_FORCE: 'canvas:completeForce',       // renderer -> main: { sessionId, canvasId } -> the USER force-closes what is owed and signs off (W3; USER-only — canvas_complete keeps every refusal)
  CANVAS_DESCRIBE_FORCE_CLOSURES: 'canvas:describeForceClosures', // renderer -> main: { sessionId, canvasId } -> what a force would close, so the armed confirm can name it
  CANVAS_COMPLETE_REOPEN: 'canvas:completeReopen',     // renderer -> main: { sessionId, canvasId } -> clear a canvas's completed stamp (one-click Reopen; owner-only)
  CANVAS_REVIEW_CHANGED: 'canvas:reviewChanged',       // push: main -> renderer (a review/annotation mutation happened)

  // Agent Canvas M3 — Testing mode evidence (a note is a locked evidence record)
  CANVAS_EVIDENCE_CAPTURE: 'canvas:evidenceCapture',   // renderer -> main: { sessionId, canvasId, versionId, rect, dpr, stamp, trail } -> screenshot the framed page (owner + uat only; rect clamped in main) -> { ok, evidenceId, previewDataUrl, width, height } | { ok:false, reason }
  CANVAS_EVIDENCE_DISCARD: 'canvas:evidenceDiscard',   // renderer -> main: { sessionId, canvasId, evidenceId } -> the user cancelled the note; delete the pending shot
  CANVAS_EVIDENCE_READ: 'canvas:evidenceRead',         // renderer -> main: { sessionId, canvasId, path } -> { dataUrl } | null; the path must be one RECORDED on that canvas (owner, or same project)
  CANVAS_SET_PACK_NAME: 'canvas:setPackName',          // renderer -> main: { sessionId, canvasId, versionId, name } -> rename the test pack inline (null clears; owner-only)
  CANVAS_FRAME_NAVIGATED: 'canvas:frameNavigated',     // push: main -> renderer { sessionId, canvasId, route } -> a full-document navigation inside the canvas frame, for the action trail

  // Session Watchdog (#235): auto-retry on rate-limit/overload/safeguard.
  // Default off. Push on every state change (main -> renderer); invoke to
  // hydrate a freshly-mounted renderer with whatever is currently running.
  WATCHDOG_STATE: 'watchdog:state',
  WATCHDOG_GET_STATES: 'watchdog:getStates',
  /** #605: switch individual auto-retry checks for ONE running session. */
  WATCHDOG_SET_CHECKS: 'watchdog:setChecks',
} as const

/** Helper to build per-session PTY data channels */
export function ptyDataChannel(sessionId: string): string {
  return `${IPC.PTY_DATA}:${sessionId}`
}

/** Helper to build per-session PTY exit channels */
export function ptyExitChannel(sessionId: string): string {
  return `${IPC.PTY_EXIT}:${sessionId}`
}

/** The per-session channel a restored tab hears on that its next output is
 *  its replay at the holder's size (shared/replay-at-holder-size.ts). */
export function ptyReplayAtHolderSizeChannel(sessionId: string): string {
  return `${IPC.PTY_REPLAY_AT_HOLDER_SIZE}:${sessionId}`
}

/** Where main sends a tab the earlier lines it asked for with `pty:earlier` (#848). */
export function ptyEarlierChannel(sessionId: string): string {
  return `${IPC.PTY_EARLIER}:${sessionId}`
}

/** 2.1.3-beta.25 plan phase 3, fix round 1: the per-session channel a Codex
 *  tab hears on why main could not type its Plan mode launch's /plan
 *  (PlanModeWhy). */
export function ptyPlanModeNoteChannel(sessionId: string): string {
  return `${IPC.PTY_PLAN_MODE_NOTE}:${sessionId}`
}

/** 2.1.3-beta.30: the per-session channel an SSH tab hears
 *  on why its start took the usual SSH path, and from 2.1.3-beta.38 (the
 *  remote cutover, ADR-046) why it started nothing, led by the reason's key
 *  (remote-helper/index.ts sayRouteNote; shared/remote-machines.ts
 *  routeNoteOf, routeNoteFrom). */
export function ptyUsualPathNoteChannel(sessionId: string): string {
  return `${IPC.PTY_USUAL_PATH_NOTE}:${sessionId}`
}
