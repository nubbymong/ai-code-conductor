// Re-export shared types so existing imports continue to work
export type {
  VisionConfig,
  SshConfig,
  LegacyVersion,
  SavedSession,
  SessionState,
  StatuslineData,
  RateLimitExtra,
  CloudAgent,
  CloudAgentStatus,
  InsightsRun,
  InsightsRunMember,
  InsightsCatalogue,
  KpiMetric,
  InsightsData,
  KpiData,
  CrossAccountInsights,
  CrossAccountAccountSummary,
  CrossAccountComparisonRow,
  NoteMetadata,
  MemoryFile,
  MemoryProject,
  MemoryScanResult,
  SchemaWarning,
} from '../../shared/types'

// Import for use in the ElectronAPI interface
import type {
  SavedSession,
  SessionState,
  InsightsRun,
  InsightsCatalogue,
  InsightsData,
  KpiData,
  CloudAgent,
  ProviderId,
  SubmitTextResult,
  PromptButtonResult,
  AskConductorNotice,
  CanvasMarkerUndelivered,
  ClaudeMarkerAsk,
  ClaudeMarkerAnswer,
  CanvasSessionGuidance,
  AccountLogFolders,
  AccountLogFolderKind,
  AccountLogFolderOpenResult,
} from '../../shared/types'
import type { HookEventSignal, HooksGatewayStatus } from '../../shared/hook-types'
// The renderer is told the small signal (about 100 bytes), never the whole event: the whole event and its kinds are not renderer types.
export type { HookEventSignal, HooksGatewayStatus } from '../../shared/hook-types'
import type { AccountPaneStateView, CodexWebSessionView, CodexWebSignInState, WebSessionView } from '../../shared/account-web-session'
import type { ModelRegistry } from '../../shared/model-registry'
import type { PasteKeyPress, PasteKeyResult, SnapPasteAnswer } from '../../shared/clipboard-paste'
import type { UpdateKeepTabs } from '../../shared/update-keep'
import type { AppStep } from '../../shared/app-steps'
import type { HandoverOutcome, HandoverTab } from '../../shared/update-handover'
export type { ModelRegistry } from '../../shared/model-registry'
import type {
  AccountsSnapshot as ProviderAccountsSnapshot, AccountsResult as ProviderAccountsResult, ProviderInstallationView, InstallRecipeView, PathHintView,
  SignInOutputEvent, BeginSetupRequest, SignInRequest, SignInAgainRequest, SignInAgainResult, CompleteSetupRequest, LogoutRequest, SetLifecycleRequest, UpdateIdentityRequest,
  SecretDeposit, KnownAuthState, ProviderId as ProviderAccountsProviderId, ResolveConflictRequest, SetReviewerDefaultRequest, SetSettingsChoiceRequest,
  ProviderAccountUsageView, ProviderUsageStreamResult,
} from '../../shared/providers'
import type { SentinelProvider, SentinelStateSnapshot } from '../../shared/sentinel-types'
import type { AgentToolsInUse } from '../../shared/agent-tools'
import type { LogsReclaim, LogsStorage } from '../../shared/logs-retention'
import type { ConversationBy, ConversationDetail, ConversationGroups, ConversationOutline, ConversationPageBefore, ConversationRef, ConversationRow, DeleteConversationResult, ExportRequest, ExportResult, LogsNewMessages, OpenFolderResult, PlacedHit, ResumeTarget } from '../../shared/logs-conversations'
export type { ConversationBy, ConversationDetail, ConversationDetailFacts, ConversationFileCount, ConversationToolCount, ConversationGroup, ConversationGroups, ConversationOutline, ConversationPageBefore, ConversationRef, ConversationRow, DeleteConversationResult, ExportFormat, ExportRequest, ExportResult, LogsNewMessages, OpenFolderResult, OutlineItem, PlacedHit, ResumeTarget } from '../../shared/logs-conversations'
export type { SentinelStateSnapshot, SentinelFinding, FindingKind, FindingSeverity, FindingStatus } from '../../shared/sentinel-types'
import type {
  CanvasAnnotationDraft, CanvasChangedEvent, CanvasRenderSource, CanvasReviewChangedEvent,
  CanvasReviewState, CanvasSketchExport, CanvasSnapshotReply, CanvasSnapshotRequestEvent, CanvasState,
  ComposerDraftInput, EvidenceCaptureResult, EvidenceStateStamp, ForceClosures, Rect,
  CanvasDismissRefusal, CanvasDismissResult, CanvasLibraryFilter, CanvasLibraryResult, CanvasLibraryTab,
  CanvasResumeResult, CanvasTotalsAnswer,
  TrailEntry,
} from '../../shared/canvas'
export type {
  AnchorRef, Annotation, AnnotationScope, AnnotationState, ForceClosures,
  CanvasAnnotationDraft, CanvasChangedEvent, CanvasHandle, CanvasHitInfo, CanvasMode, CanvasRenderSource,
  CanvasReviewChangedEvent, CanvasReviewState, CanvasSketchExport, ComposerDraft, ComposerDraftInput,
  CanvasSnapshotReply, CanvasSnapshotRequestEvent, CanvasSnapshotResult,
  CanvasState, CanvasVersion, CanvasVersionSource, CanvasViewportInfo,
  FocusObject, Review, CanvasLibraryEntry,
  // Testing-mode evidence (M3): the renderer builds the stamp and the trail and
  // renders the recall view from them.
  AnnotationEvidence, EvidenceCaptureRefusal, EvidenceCaptureResult, EvidenceStateStamp,
  FieldFill, StampTarget, TrailEntry,
} from '../../shared/canvas'
import type {
  ChannelPayload,
  ChannelEnvelopeMeta,
  LedgerRecord,
  ChannelRule,
  StandingApproval,
  FeatureState,
  StandingApprovalTool,
  StandingApprovalTtl,
} from '../../shared/channel-types'
export type {
  ChannelPayload, ChannelEnvelopeMeta, LedgerRecord,
  ChannelRule, StandingApproval, FeatureState,
} from '../../shared/channel-types'

// Mirror of the main-process service-status payload (src/main/service-status.ts).
// Declared locally so the renderer/web tsconfig doesn't pull a main-process
// module (with its Node imports) into its type graph.
export interface ServiceComponentStatus {
  id: string
  label: string
  status: string
}
export interface ServiceStatusPayload {
  fetchedAt: string
  claudeCode: ServiceComponentStatus | null
  claudeAi: ServiceComponentStatus | null
  api: ServiceComponentStatus | null
  codexCli: ServiceComponentStatus | null
  codexApi: ServiceComponentStatus | null
  claudeReadAt: string | null
  codexReadAt: string | null
  worst: string
}

// Mirror of src/main/watchdog/session-watchdog.ts's WatchdogPublicState (#235).
// Declared locally for the same reason as ServiceComponentStatus above — the
// renderer/web tsconfig must not pull a main-process module into its type graph.
/** #605: the three switchable auto-retry checks. */
export interface WatchdogChecks {
  rateLimit: boolean
  overload: boolean
  safeguard: boolean
}

export interface WatchdogPublicState {
  sessionId: string
  status: 'monitoring' | 'waiting' | 'overload' | 'safeguard'
  /** #605: false on the state pushed when a watcher is torn down. */
  armed: boolean
  /** #605: which auto-retry checks are live for this session right now. */
  checks: WatchdogChecks
  /** P3.10: checks this session's CLI has no patterns for (Codex: the
   *  safeguard), off and not switchable; absent when there are none. */
  unavailable?: Array<keyof WatchdogChecks>
  attempts: number
  overloadAttempts: number
  safeguardAttempts: number
  waitUntil: number | null
  gaveUp: boolean
  lastAction: string | null
  updatedAt: number
}

export interface ElectronAPI {
  /** True for a dev build (npm run dev / ccc); drives DEV window labeling. */
  appIsDev: () => Promise<boolean>
  /** Command buttons v1 (ADR-040): this computer's home folder, for the
   *  header of this computer's partner terminal; null when main does not
   *  answer. Asked once, on demand (utils/homeFolder.ts). */
  appHomeDir: () => Promise<string | null>
  /** The step a close or an update is on (2.1.3-beta.42, WAIT42 PR 5): main tells it one way, before the step's work starts, and the
   *  cover says it. `on` hands a subscriber the last step that parsed at once, then each new one; `forget` drops the kept one. */
  steps: {
    on: (cb: (step: AppStep) => void) => () => void
    forget: () => void
  }
  /** The window says it is ready (2.1.3-beta.42, WAIT42 PR 6): one boolean, one way, whether a restore of the sessions is under way. */
  appReady: (restoring: boolean) => void
  /** The splash: `gone` is true once main has said its window is destroyed (a latch); `onGone` calls back once at that word, or at once. */
  splash: {
    gone: () => boolean
    onGone: (cb: () => void) => () => void
  }
  /** The Agent tools page (2.1.3-beta.38): for each of its rows, the ids of
   *  the sessions using it now (the page groups them by machine); null when
   *  main does not answer. */
  agentTools: {
    inUse: () => Promise<AgentToolsInUse | null>
  }
  config: {
    loadAll: () => Promise<{ data: Record<string, unknown>; needsMigration: boolean; readFailed?: boolean; failedKeys?: string[] }>
    /** A key the bulk load leaves out, read when its feature is first opened;
     *  `failed` means the file could not be read or parsed. */
    load: (key: string) => Promise<{ value: unknown; failed: boolean }>
    save: (key: string, data: unknown) => Promise<boolean>
    migrateFromLocalStorage: (data: Record<string, unknown>) => Promise<boolean>
  }
  accountProfiles: {
    list: () => Promise<import('../../shared/account-types').AccountProfile[]>
    /** `error`: why nothing was renamed, in words the row can show. */
    rename: (id: string, name: string) => Promise<{ ok: boolean; error?: string }>
    /** `code: 'in-use'`: a live session runs on the account; `sessions`
     *  names them, `unnamed` counts other holders (P3.2). A removal refused
     *  after its claude.ai sign-in was cleared says `in-use-cleared`. */
    setActive: (id: string, active: boolean) => Promise<{ ok: boolean; error?: string; code?: 'in-use'; sessions?: string[] }>
    delete: (id: string) => Promise<{ ok: boolean; error?: string; code?: 'in-use' | 'in-use-cleared'; sessions?: string[]; unnamed?: number }>
    /** `otherAccount`: the sign-in ended as another account than the
     *  account's label; the label is kept (the sign-in guard). */
    refreshIdentity: (id: string) => Promise<{ ok: boolean; email: string | null; configDir?: string; otherAccount?: true }>
    /** Credential generation: a stat stamp, a signed-in flag and when the
     *  sign-in lapses (`expiresAt`, ms; null when the file gives none), never
     *  token contents (rc.14 review F7). `identityBehind`: the identity file is
     *  older than the credentials (mid-/login, or after a token renewal; the
     *  sign-in guard). */
    credentialStamp?: (id: string) => Promise<{ ok: boolean; stamp: string | null; signedIn: boolean; expiresAt?: number | null; identityBehind?: boolean }>
    /** Per-profile credential state: forced-login countdown + identity cross-check.
     *  `quiet`: the duplicate warning is not logged again (a re-read). */
    authInfo: (opts?: { quiet?: boolean }) => Promise<import('../../shared/account-auth').ProfileAuthInfo[]>
    create: (name?: string) => Promise<import('../../shared/account-types').AccountProfile>
    globalEmail: () => Promise<string | null>
    captureDetected: (sessionId: string, name?: string) => Promise<import('../../shared/account-types').AccountProfile | null>
    onAccountNewDetected: (cb: (data: { sessionId: string; profileId: string; email: string }) => void) => () => void
    /** Managed-launch preflight reports, newest first: what the account
     *  isolation hardening did to recent launches, and anything it could not
     *  confirm. Names removed variables and settings keys, never a credential
     *  value.
     *  Optional, matching the rest of this surface -- the renderer guards the
     *  call so a test harness with a partial mock does not have to restate it. */
    managedLaunchReports?: (profileId: string) => Promise<Array<import('../../shared/providers').ManagedLaunchReport>>
  }
  accountUsage: {
    fetchAll: () => Promise<import('../../shared/usage-types').AccountUsage[]>
    fetchAllStream: (onResult: (usage: import('../../shared/usage-types').AccountUsage) => void) => Promise<void>
    fetchOne: (id: string) => Promise<import('../../shared/usage-types').AccountUsage | null>
    /** Usage track MP3: the labels Claude Code's accounts have reported, from
     *  cached figures only (no network, no credential read). */
    knownLabels: () => Promise<string[]>
    /** Each profile's newest figure, marked
     *  stale, for the Account usage page's first drawing. Cached figures only
     *  (no network, no credential read). Optional: an older preload has none. */
    lastKnown?: () => Promise<import('../../shared/usage-types').AccountUsage[]>
  }
  window: {
    minimize: () => void
    maximize: () => void
    close: () => void
    forceClose: () => void
    allowClose: () => void
    cancelClose: () => void
    isMaximized: () => Promise<boolean>
    /** Answers once the window's size has settled: at once after a short quiet, or when a change of screen is over.
     *  While the window's own screen is gone after a change it answers only at a user's input after a wait of some
     *  seconds, with the size as it is (window-home.ts). */
    settled: () => Promise<void>
    onMaximizedChanged: (callback: (maximized: boolean) => void) => () => void
    onCloseRequested: (callback: () => void) => () => void
  }
  dialog: {
    openFolder: () => Promise<string | null>
  }
  clipboard: {
    // No saveImage since 2.1.3-beta.22: it answered a saved picture's path,
    // for the path route only (ADR-032).
    /** Focus-independent clipboard text read, retried for Windows delayed-render (#145). */
    readText: () => Promise<string>
    /** #854 (ADR-069): write the text a program in a terminal sent for the clipboard, once the window's rule has taken it. False where main refused it. */
    writeProgramCopy: (text: string) => Promise<boolean>
  }
  /** ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.4): the image paste key (or
   *  the text paste chord with no text on the clipboard) was pressed in a
   *  session. No clipboard content and no path go to main. */
  paste: {
    imageKey: (press: PasteKeyPress) => Promise<PasteKeyResult>
  }
  credentials: {
    save: (configId: string, password: string) => Promise<boolean>
    delete: (configId: string) => Promise<boolean>
  }
  /** 2.1.3-beta.44: whether this computer has a key store of its own (main's key-store.ts). */
  keyStore: {
    kind: () => Promise<import('../../shared/setup-token').KeyStoreKind>
  }
  pty: {
    spawn: (sessionId: string, options?: {
      cwd?: string
      cols?: number
      rows?: number
      /** 2.1.3-beta.19: the tab's session is kept by the session helper (its saved mark). */
      remoteVia?: 'helper'
      /** 2.1.3-beta.20 section 3.1.4: a sign-in tab: the CLI's own sign-in for `profileId` on the SSH config's machine, through the session helper. */
      remoteAccountSignIn?: true
      /** A sign-in tab on this computer: main starts the installed Claude Code in it, so the user only signs in, when it asks or with /login. */
      localAccountSignIn?: true
      /** 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach to the session its machine keeps for this tab, never launching one (a strict `true`: the spawn door refuses any other value, and it needs ssh and the kept mark). */
      attachOnly?: true
      ssh?: {
        host: string
        port: number
        username: string
        remotePath: string
        postCommand?: string
        dockerContainer?: string
        containerRef?: string
        /** item e: structured container runtime (main rebuilds it from the
         *  saved config via spawn-credential-binding; the request's copy is
         *  informational only). */
        runtime?: import('../../shared/types').SshRuntime
        /** #242 tier 5: respawning a session that previously reached
         *  claude-running -- drives `--continue` when no tmux persistence
         *  is available. See SSHOptions.reconnect in ssh-options.ts. */
        reconnect?: boolean
        /** SSH tmux enhancement (item 1): "Detachable" toggle (default ON). */
        detachable?: boolean
        /** SSH tmux enhancement (item 3): remote OS ('windows' uses the Windows setup path). */
        remoteOs?: 'auto' | 'unix' | 'windows'
      }
      shellOnly?: boolean
      /** A Terminal only tab or a partner terminal: the session helper may carry it (2.1.3-beta.6). */
      plainTerminal?: boolean
      elevated?: boolean
      terminalOptions?: { command?: string; args?: string; hasSecretArg?: boolean; elevated?: boolean; noCommandSecrets?: boolean }
      configId?: string
      configLabel?: string
      loggingEnabled?: boolean
      useResumePicker?: boolean
      /** Start a new conversation, resuming none. It can only remove a resume,
       *  never add one (main's fresh-conversation.ts). 'when-started' (a config's
       *  New conversation each time): the same, once the start is real. */
      freshConversation?: boolean | 'when-started'
      legacyVersion?: {
        enabled: boolean
        version: string
      }
      agentsConfig?: Array<{
        name: string; description: string; prompt: string
        model?: string; tools?: string[]
      }>
      effortLevel?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultracode'
      permissionMode?: string
      extraArgs?: string
      disableAutoMemory?: boolean
      enableCodexReview?: boolean
      /** Ask Conductor's opening question. Travels in the spawn ENVIRONMENT as
       *  CCC_ASK_PROMPT; the launch line carries only the env reference, never
       *  the text. Claude + local + non-shell only. */
      askPrompt?: string
      /** The Logs page's Start from this: `askPrompt` is the opening text of a new conversation, not a question. Main keeps the text for a session that is not Ask only under this flag. */
      startFrom?: boolean
      /** What this start is named by: main sends it back with the pty:exit that ends it (renderer utils/spawnExitHold.ts). */
      startMark?: string
      /** Session kind: an Ask Conductor one-shot. Keeps a watchdog off it (#266). */
      isAsk?: boolean
      resume?: { uuid: string; cwd: string }
      model?: string
      profileId?: string
      provider?: 'claude' | 'codex'
      codexOptions?: {
        model?: string
        reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'
        permissionsPreset: import('../../shared/types').CodexPermissionsPreset
        /** P3.11 (row 62): extra CLI arguments; main checks them. */
        extraArgs?: string
      }
      /** The session's assistant's own options, under its id (the slot a config keeps them in); that assistant's package checks them. */
      harnessOptions?: import('../../shared/providers/options').HarnessOptions
      /** WP2: the Codex account the session runs under (an opaque registry
       *  id). Absent = the provider default. Codex only. */
      providerAccountId?: string
      /** WP2: THIS launch's acknowledgement of an unverified sign-in (the
       *  provider's shared home). Counts only with the providerAccountId it
       *  names; never persisted. Codex only. */
      acknowledgeRealmOnly?: boolean
      /** 2.1.3-beta.37: `providerAccountId` is the provider default, named
       *  only for that acknowledgement, so it is not the config's last
       *  account (ADR-041 decision 8). Main honours it only while that
       *  account is the provider default in its own registry. */
      accountFromDefault?: boolean
      /** Resolves `{ started: false }` when main started nothing for this
       *  request: its launch was cancelled or superseded while it was being
       *  prepared. Anything else means the spawn went ahead; P3.6: with
       *  `carry` when it went ahead on another account without the
       *  conversation carried whole (main's words, and whether it resumed).
       *  `launched`: the version of the CLI the launch resolved here, and
       *  what the assistant's package noted of the choice it launched with
       *  (P3.8 round 3: Codex, its permissions preset). S34: a Claude Code
       *  start that left the session's saved extra CLI arguments out says
       *  so (`extraArgsLeftOut`: the lead and the rule's own reason), for
       *  the tab to show once above its terminal. 2.1.3-beta.35:
       *  a local Claude Code start whose token files
       *  could not be made started without the app's hooks and tools
       *  (`withoutAppTools`), for the tab to say so with a Restart.
       *  2.1.3-beta.38 (lane PICKM38): a start made while the session helper
       *  kept a session for this tab may have taken it over, so the CLI it
       *  runs is not the one the launch resolved (`keptAtStart`): the window
       *  records no CLI version for that run. */
    }) => Promise<void | { started: false } | ({ started: false } & import('../../shared/providers').SpawnRefused) | { started: true; carry?: import('../../shared/providers').ConversationCarryNotice; launched?: { readonly cliVersion?: string } & Readonly<Record<string, unknown>>; extraArgsLeftOut?: string; withoutAppTools?: boolean; keptAtStart?: boolean; notHeld?: string }>
    write: (sessionId: string, data: string) => void
    /** 2.1.3-beta.10 (#333): a command bar prompt button's text for the agent
     *  in a session's main pane. Main types it by one rule for every session
     *  and reads the Send or Type it only setting itself; never pass the Enter.
     *  Shell line buttons keep `write`. */
    submitPrompt: (args: { sessionId: string; text: string }, onWaiting?: (drop: (() => void) | null) => void) => Promise<PromptButtonResult>
    /** 2.1.3-beta.25 plan phase 3: one of the CLI's own control lines from
     *  the status strip or the command bar. Main types it by the run
     *  screen's rule, reading the run's screen; the answer says whether it
     *  was sent, and why not. `onWaiting` (both calls, #853): told when the
     *  text waits for a turn to end; the answer comes when it has gone. A
     *  prompt is told of any wait of 3 s or more too (#904), with the way to
     *  take it back, or null while it is being typed. */
    submitCommand: (args: { sessionId: string; command: import('../../shared/types').CliBarCommand }, onWaiting?: () => void) => Promise<import('../../shared/types').SubmitTextResult>
    // No submitImage since 2.1.3-beta.22: pty:submitPrompt carries no image
    // path (ADR-032).
    /** `nudge`: this size is one the window sends to make the program draw again (not the tab's own). */
    resize: (sessionId: string, cols: number, rows: number, nudge?: boolean) => void
    /** Asks main for a tab's earlier lines (#848); they come on `onEarlier` (shared/earlier-output.ts). The newest
     *  part of them, or all with `all`. */
    earlier: (sessionId: string, all?: boolean) => void
    onEarlier: (sessionId: string, callback: (message: unknown) => void) => () => void
    /** P3.16a round 2 (Q5): `'restart'` when a Restart ends the process (its
     *  next one follows), so its exit is not the session's end. */
    kill: (sessionId: string, reason?: 'restart' | 'stop') => void
    /** The tabs Resume restored, and a tab shown and
     *  starting now: a session an update kept for a restored tab not on
     *  screen waits for that tab until it is shown (B1d: each restored tab
     *  with a local agent tab's configured folder, for the canvas roots its
     *  kept session is served with meanwhile; an SSH tab is named by its id
     *  alone). */
    tabsRestored: (tabs: Array<{ id: string; cwd?: string }>) => void
    /** The ids of the tabs an after-update restore brings
     *  back, named at the startup load, before any is restored. */
    tabsComingBack: (sessionIds: string[]) => void
    tabShown: (sessionId: string) => void
    onData: (sessionId: string, callback: (data: string) => void) => () => void
    onExit: (sessionId: string, callback: (exitCode: number, startMark?: string) => void) => () => void
    /** The tab's next output chunk is its restored replay,
     *  made at its holder's size (shared/replay-at-holder-size.ts; read the
     *  notice with readReplayAtHolderSize). */
    onReplayAtHolderSize: (sessionId: string, callback: (notice: unknown) => void) => () => void
    /** 2.1.3-beta.25 plan phase 3, fix round 1: why main could not type this
     *  Codex session's Plan mode /plan. */
    onPlanModeNote: (sessionId: string, callback: (why: import('../../shared/types').PlanModeWhy) => void) => () => void
    /** 2.1.3-beta.30: why this SSH tab's start started
     *  nothing, as one line (its reason key and sentence). */
    onUsualPathNote: (sessionId: string, callback: (note: string) => void) => () => void
    /** A held terminal (a tab's, or its partner's, by its
     *  id) could not be attached again; its exit follows, and the tab starts
     *  it again on its own (utils/heldTerminalLost.ts). One channel for every
     *  terminal. */
    onHeldTerminalLost: (callback: (sessionId: string) => void) => () => void
    /** 2.1.3-beta.34 (Restart session v2): a tab's own terminal on this
     *  computer that the session helper holds says its link to its holder
     *  (utils/heldLink.ts). One channel for every tab. */
    onHeldLink: (callback: (word: import('../../shared/held-link').HeldLinkWord) => void) => () => void
    /** 2.1.3-beta.40 (Title bar statuses): a tab's own terminal, here or on
     *  another machine, starts to attach again, is attached again, or gave up
     *  (lib/linkRetry.ts). One channel for every tab. */
    onLinkRetry: (callback: (word: import('../../shared/link-retry').LinkRetryWord) => void) => () => void
    /** 2.1.3-beta.42 (lane REACH41, PR 3): the machines tabs wait for, and the tabs that wait, were taken, ended or never launched, on
     *  change only (stores/reachStore.ts). */
    onRemoteReach: (callback: (view: import('../../shared/reach-view').ReachView) => void) => () => void
    /** The same view once, for a window that reloaded. */
    readRemoteReach: () => Promise<import('../../shared/reach-view').ReachView>
    /** 2.1.3-beta.34 (Restart session v2): the status line's Reconnect on
     *  such a tab whose link is off: its terminal attaches again to the
     *  session its holder kept; nothing is ended or started. */
    reconnectHeld: (sessionId: string) => Promise<import('../../shared/held-link').HeldReconnectAnswer>
  }
  ptyIntegrity: {
    report: (report: import('../../shared/service-health').PtyIntegrityReport) => void
  }
  /** 2.1.3-beta.34 (Restart session v2): what main has read of the harnesses' updates, and a restart's
   *  install step where the tab runs (shared/program-update.ts). */
  programUpdate: {
    reading: () => Promise<import('../../shared/program-update').ProgramUpdateReading | null>
    run: (req: import('../../shared/program-update').ProgramUpdateRequest) => Promise<import('../../shared/program-update').ProgramUpdateResult>
    onChanged: (cb: (r: import('../../shared/program-update').ProgramUpdateReading) => void) => () => void
  }
  ssh: {
    runPostCommand: (sessionId: string) => Promise<void>
    launchClaude: (sessionId: string) => Promise<void | import('../../shared/providers').ProviderLaunchRefused>
    skip: (sessionId: string) => Promise<void>
    getState: (sessionId: string) => Promise<{ state: string; info?: string; kept?: { did: string }; nothing?: true; unreached?: true; clear?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }>
    onFlowState: (sessionId: string, callback: (msg: { state: string; info?: string; kept?: { did: string }; nothing?: true; waits?: true; unreached?: true; clear?: true; resumed?: true; running?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }) => void) => () => void
    onSessionInfo: (sessionId: string, callback: (msg: { tmuxPersistent?: boolean; remoteAccount?: string }) => void) => () => void
    /** END a remote session. A bare id for a LIVE one (main holds its spawn
     *  target); `{ sessionId, configId }` for a DETACHED one, which main
     *  reconnects to from the SAVED config (Phase 3.5). Resolves with what End
     *  did once its exec finishes; read it with readSshEndRemoteResult. */
    endRemote: (target: string | { sessionId: string; configId?: string; restart?: true }) => Promise<import('../../shared/types').SshEndRemoteResult>
  }
  statusline: {
    onUpdate: (callback: (data: StatuslineData) => void) => () => void
  }
  effort: {
    onUpdate: (callback: (data: { sessionId: string; effortLevel: string }) => void) => () => void
  }
  /** Session Watchdog (#235): auto-retry on rate-limit/overload/safeguard. */
  watchdog: {
    getStates: () => Promise<WatchdogPublicState[]>
    onUpdate: (callback: (state: WatchdogPublicState) => void) => () => void
    /** #605: runtime-only per-session check toggle. Resolves false when the
     *  session has no armed watcher. */
    setChecks: (sessionId: string, checks: Partial<WatchdogChecks>) => Promise<boolean>
  }
  registry: {
    get(): Promise<ModelRegistry>
    onUpdate(cb: (reg: ModelRegistry) => void): () => void
  }
  sentinel: {
    getState(): Promise<SentinelStateSnapshot | null>
    apply(id: string): Promise<{ ok: boolean; error?: string }>
    revert(id: string): Promise<void>
    /** 2.1.3-beta.36: 'open' is Unmute (a muted finding only). */
    setStatus(id: string, status: 'dismissed' | 'muted' | 'open'): Promise<void>
    /** 2.1.3-beta.36: one assistant's check alone, or every one. */
    rerun(harness?: SentinelProvider): Promise<void>
    onUpdate(cb: (snap: SentinelStateSnapshot) => void): () => void
  }
  accountIdentity: {
    get: (sessionId: string) => Promise<{ email: string; colourKey: string } | null>
    onUpdate: (callback: (data: { sessionId: string; email: string; colourKey: string }) => void) => () => void
  }
  /** #849: what only the window knows for the app log's minute line; one way, nothing answered. */
  log: {
    mark: (kind: import('../../shared/log-marks').WindowMarkKind, detail: number | string) => void
  }
  debug: {
    openFolder: () => Promise<string>
    /** WP2 PR 4 (P4.4): each provider account's log folders, by kind; never paths. */
    accountLogFolders: () => Promise<AccountLogFolders[]>
    /** WP2 PR 4 (P4.4): open one of them. Main resolves the folder from the
     *  account id; the renderer never names a path. */
    openAccountLogFolder: (args: { accountId: string; folder: AccountLogFolderKind }) => Promise<AccountLogFolderOpenResult>
  }
  logsdb: {
    /** T8b (bug #5): exact-conversation resume target for a session, or null. */
    getResumeTarget: (sessionId: string) => Promise<{ uuid: string; cwd: string } | null>
  }
  logsWipe: {
    /** Detect the OLD log artifacts (logs.db*, legacy logs/ tree, migration markers). */
    detect: () => Promise<{
      present: boolean
      totalBytes: number
      paths: string[]
      settingsKeys: string[]
    }>
    /** Delete the detected artifacts + clear the 2 legacy-migration settings keys. */
    confirm: () => Promise<{
      deletedPaths: string[]
      clearedKeys: string[]
      freedBytes: number
    }>
  }
  /** Logs v2 — the transcript-chat read surface (routes through the transcripts worker). */
  logs2: {
    /** The groups of the list (Recent, Projects, Machines, Accounts, Dates); `building` while the one-time build of the conversations runs,
     *  `failed` when it stopped on an error (`retry` starts it again). */
    conversationGroups: (args: { by: ConversationBy; retry?: boolean }) => Promise<ConversationGroups>
    /** One page of a group, newest first; `before` is the last row of the page before. */
    conversations: (args: { by: ConversationBy; key: string; before?: ConversationPageBefore; limit: number }) => Promise<ConversationRow[]>
    /** What a new tab needs to resume the conversation (never a path of a file); null when there is no such conversation. */
    resumeTarget: (args: { conversationId: number; text?: boolean }) => Promise<ResumeTarget | null>
    /** Markdown or JSON through main's save dialog, Copy text on the clipboard, or every conversation as Markdown into a folder main asks for. */
    exportConversation: (args: ExportRequest) => Promise<ExportResult>
    /** The reader's own name for the conversation (empty clears it); the title it has now, or null when there is none. */
    renameConversation: (args: { conversationId: number; name: string }) => Promise<{ title: string } | null>
    /** Opens the folder the conversation lives in, when it is still one on this computer. */
    openProjectFolder: (args: { conversationId: number }) => Promise<OpenFolderResult>
    /** Where one conversation's prompts stand, and where a run took it up again, each in reading order. */
    outline: (args: { conversationId: number }) => Promise<ConversationOutline>
    /** The facts (counted over the rows that are shown), the Tools and the Files of one conversation; null when there is none. */
    conversation: (args: { conversationId: number }) => Promise<ConversationDetail | null>
    /** The conversation of a session's latest run, with its title and whether it is live; or null. */
    conversationForSession: (args: { sessionId: string }) => Promise<ConversationRef | null>
    readMessages: (args: {
      scope: { conversationId: number }
      anchor?: 'tail' | { runId: number; idx: number }
      dir?: 'older' | 'newer'
      limit?: number
    }) => Promise<Array<{
      runId: number
      idx: number
      ts: number
      role: string
      kind: string
      content: string
      toolName: string | null
      toolMeta: string | null
      provider?: string
    }>>
    /** Hits placed in their conversation; rejects when the search fails. */
    search: (args: { query: string; limit?: number }) => Promise<PlacedHit[]>
    /** Refused ({ deleted: false, live: true }) while the conversation is being written. */
    deleteConversation: (args: { conversationId: number }) => Promise<DeleteConversationResult>
    renameSession: (args: { sessionId: string; configLabel: string; customName?: string }) => Promise<{ ok: boolean }>
    clearAll: () => Promise<{ deletedRuns: number; deletedMessages: number }>
    ingestStatus: (args: { sessionId: string }) => Promise<{
      transcripts: { path: string; status: string; ord: number }[]
      messageCount: number
    } | null>
    /** LG1: a Logs view is on screen (true) or none is (false): while one is, the
     *  log worker reads live transcripts every second, else once a minute.
     *  lib/logs-follow.ts counts the views; nothing else calls this. */
    setFollow: (on: boolean) => Promise<void>
    /** LOGS40 PR 4 (Settings, Logs group): the index's size, the conversations the page lists, and how many are older than 1 year, 90 and 30
     *  days (none live): what Size and the Keep for dialog read. Takes no argument. */
    storage: () => Promise<LogsStorage>
    /** Reclaim space: the file's size before and after, or that the drive has no room (and the room it needs). Takes no argument. */
    reclaim: () => Promise<LogsReclaim>
    /** Live push from the worker when a tailed transcript appends messages (with the
     *  conversation they went into), when a session's transcript is bound with nothing
     *  stored yet (count 0), and once when the one-time build ends or Keep for has deleted conversations (built). */
    onNewMessages: (cb: (e: LogsNewMessages) => void) => () => void
  }
  /** Per-account claude.ai web session (#216). */
  accountWeb: {
    status: (profileId: string) => Promise<
      | {
          ok: true
          web: WebSessionView
          cli: any
          authCommand: string
          authMethod: 'claudeai' | 'sso' | 'console'
          authBrowser: 'chrome' | 'edge'
          webSignInMode: 'auto' | 'internal-pane'
          detectedBrowsers: Array<'chrome' | 'edge'>
        }
      | { ok: false; error: string }
    >
    /** Web-session status only — a local read, no CLI subprocess. With it the
     *  account's saved sign-in flow and SSO browser, read from the same store. */
    webStatus: (profileId: string) => Promise<{ ok: true; web: WebSessionView; authMethod?: 'claudeai' | 'sso' | 'console'; authBrowser?: 'chrome' | 'edge'; webSignInMode?: 'auto' | 'internal-pane' } | { ok: false; error: string }>
    signIn: (profileId: string) => Promise<{ ok: true; state: any } | { ok: false; error: string }>
    signInState: () => Promise<{ ok: true; state: any } | { ok: false; error: string }>
    cancel: (profileId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    signOut: (profileId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    openArtifacts: (profileId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    /** Plan 2.1.3-beta.32 (L9.3): a link a sign-in tab's terminal shows. The
     *  sign-in address opens in the account's own window; any other link in a
     *  private window of the default browser, else the normal browser with
     *  one short reason (the sign-in guard, owner 12 Dec 2026). */
    openSignInLink: (profileId: string, url: string) => Promise<{ ok: true; via: 'account' | 'private' } | { ok: true; via: 'system'; reason: string } | { ok: false; error: string }>
    /** The sign-in guard: the sign-in link of an account the provider
     *  registry holds (its sign-in tab on another machine, its device sign-in
     *  here), by its registry id: a private window, else the normal browser. */
    openRegistrySignInLink: (accountId: string, url: string) => Promise<{ ok: true; via: 'private' } | { ok: true; via: 'system'; reason: string } | { ok: false; error: string }>
    /** The sign-in guard: a link a sign-in tab on this computer shows, for the
     *  Claude account it signs in: a private window, else the normal browser
     *  (never the account's own window). */
    openLocalSignInLink: (profileId: string, url: string) => Promise<{ ok: true; via: 'private' } | { ok: true; via: 'system'; reason: string } | { ok: false; error: string }>
    setAuthMethod: (args: { profileId: string; method: 'claudeai' | 'sso' | 'console' }) => Promise<{ ok: true } | { ok: false; error: string }>
    setAuthBrowser: (args: { profileId: string; browser: 'chrome' | 'edge' }) => Promise<{ ok: true } | { ok: false; error: string }>
    setSignInMode: (args: { profileId: string; mode: 'auto' | 'internal-pane' }) => Promise<{ ok: true } | { ok: false; error: string }>
    /** The pane's account surface (#439/#475): claude.ai on the account's partition. */
    paneOpen: (args: { sessionId: string; profileId: string; bounds: { x: number; y: number; width: number; height: number }; forSignIn?: boolean }) => Promise<{ ok: boolean; error?: string }>
    paneClose: (sessionId: string) => Promise<{ ok: boolean }>
    paneBounds: (args: { sessionId: string; bounds: { x: number; y: number; width: number; height: number } }) => Promise<{ ok: boolean }>
    paneVisible: (args: { sessionId: string; visible: boolean }) => Promise<{ ok: boolean }>
    paneReload: (sessionId: string) => Promise<{ ok: boolean }>
    /** #501: a still image of the session's own account view (PNG data URL), shown in its
     *  place while a menu is over the pane. image is null when there is no view to take. */
    paneCapture: (sessionId: string) => Promise<{ ok: true; image: string | null } | { ok: false; error: string }>
    paneGetState: (sessionId: string) => Promise<{ ok: true; state: AccountPaneStateView | null } | { ok: false; error: string }>
    onPaneState: (cb: (state: AccountPaneStateView) => void) => () => void
    onPaneClosed: (cb: (e: { sessionId: string; reason?: string }) => void) => () => void
  }
  /** A Codex account's chatgpt.com web session (WP2 PR 4, P4.6), keyed by its
   *  registry account id. The pane's other controls (close, bounds, visible,
   *  reload, state) are accountWeb's, which are session-keyed. */
  codexWeb: {
    status: (accountId: string) => Promise<{ ok: true; web: CodexWebSessionView } | { ok: false; error: string }>
    signIn: (accountId: string) => Promise<{ ok: true; state: CodexWebSignInState } | { ok: false; error: string }>
    signInState: () => Promise<{ ok: true; state: CodexWebSignInState } | { ok: false; error: string }>
    cancel: (accountId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    signOut: (accountId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    paneOpen: (args: { sessionId: string; accountId: string; bounds: { x: number; y: number; width: number; height: number } }) => Promise<{ ok: boolean; error?: string }>
  }
  /** Agent Canvas — session review-surface state; content loads over ccc-ux://. */
  canvas: {
    getState: (args: { sessionId: string }) => Promise<CanvasState | null>
    render: (args: { sessionId: string; source: CanvasRenderSource }) => Promise<{ canvasId: string; versionId: string }>
    setActiveVersion: (args: { sessionId: string; versionId: string }) => Promise<CanvasState>
    onChanged: (cb: (e: CanvasChangedEvent) => void) => () => void
    /** main asks the renderer to capture the live content frame; the renderer
     *  answers exactly once per requestId via sendSnapshotResult. */
    onSnapshotRequest: (cb: (e: CanvasSnapshotRequestEvent) => void) => () => void
    sendSnapshotResult: (reply: CanvasSnapshotReply) => void
    /** THE PROJECT LIBRARY (M4), one row per ARTEFACT RUN. Search, tab, chip
     *  and the cap are applied in MAIN, so `truncated` is honest and another
     *  live session's in-flight work never crosses the boundary at all. */
    libraryList: (args: {
      sessionId: string
      openTileSessionIds?: string[]
      query?: string
      tab?: CanvasLibraryTab
      filter?: CanvasLibraryFilter
      sort?: 'recent'
    }) => Promise<CanvasLibraryResult>
    /** RESUME one, first-wins. `expectedOwnerSessionId` is the row's own
     *  `expectedOwnerSessionId`: main compares and sets in one synchronous
     *  step, so a second session racing you is told 'changed'. */
    resume: (args: {
      sessionId: string
      canvasId: string
      expectedOwnerSessionId: string
      openTileSessionIds?: string[]
    }) => Promise<CanvasResumeResult>
    /** DISCARD an in-flight canvas and its evidence. Owner, or a same-project
     *  caller when it is ownerless; never while another session is live-owner. */
    dismiss: (args: {
      sessionId: string
      canvasId: string
      openTileSessionIds?: string[]
    }) => Promise<CanvasDismissResult>
    /** READ a COMPLETED canvas owned by another session in this project, for
     *  the read-only view. Never transfers ownership and grants no write. */
    getReadonly: (args: { sessionId: string; canvasId: string }) => Promise<CanvasState | null>
    /** What the Canvas button of each tab asked about shows, in one answer (`canvas:totals`). */
    totals: (args: { sessionIds: string[]; openTileSessionIds?: string[] }) => Promise<CanvasTotalsAnswer>
    /** The user deletes a canvas and its files. OWNER-GUARDED since M4:
     *  `sessionId` says who is asking, and a canvas a live other session owns —
     *  or somebody else's signed-off one — is refused with a reason. */
    deleteCanvas: (args: {
      sessionId: string
      canvasId: string
      openTileSessionIds?: string[]
    }) => Promise<{ ok: boolean; reason?: CanvasDismissRefusal }>
    /** Archive/unarchive one artifact (item C): reversible, returns the state.
     *  Owner-guarded since M4, same rule as delete. */
    archiveArtifact: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      archived: boolean
      openTileSessionIds?: string[]
    }) => Promise<{ ok: boolean; state: CanvasState | null; reason?: CanvasDismissRefusal }>
    /** Permanently delete one artifact, its versions and their review notes.
     *  Owner-guarded since M4, same rule as delete. */
    deleteArtifact: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      openTileSessionIds?: string[]
    }) => Promise<
      | { ok: true; deletedVersions: number; notesDeleted: number }
      | { ok: false; reason: 'not-found' | 'only-artifact' | 'unsafe' | CanvasDismissRefusal }
    >
    /** OPEN HERE: point this session at a canvas IT ALREADY OWNS. Transfers
     *  nothing; a foreign canvas is refused (taking one is `resume`). */
    reclaim: (args: {
      sessionId: string
      canvasId: string
      openTileSessionIds?: string[]
    }) => Promise<{ ok: boolean; state: CanvasState | null }>
    // P3 — the review loop (drafts, submit, resolution)
    reviewGetState: (args: { sessionId: string }) => Promise<CanvasReviewState | null>
    annotationUpsert: (args: { sessionId: string; draft: CanvasAnnotationDraft }) => Promise<{ state: CanvasReviewState; annotationId: string }>
    annotationDelete: (args: { sessionId: string; annotationId: string }) => Promise<CanvasReviewState>
    /** The decision is REQUIRED — the user's word is version-level. */
    reviewSubmit: (args: { sessionId: string; reviewId: string; sketches: CanvasSketchExport[]; decision: 'approve' | 'reject' }) => Promise<CanvasReviewState>
    versionVerdict: (args: { sessionId: string; versionId?: string; state: 'approved' | 'rejected' | 'dismissed'; note?: string }) => Promise<CanvasState | { error: string }>
    agentMarker: (args: { sessionId: string; canvasId: string; line: string; ref?: { reviewId: string } | { versionId: string; verdict: 'approved' } }) => Promise<{ delivery: 'sent' | 'queued' | 'unwired' | 'refused'; reason?: string }>
    /** WP2 PR 4 (P4.1): a queued marker the submit primitive could not deliver,
     *  or a Claude Code marker main dropped untyped, for the review it belongs
     *  to. */
    onAgentMarkerUndelivered: (cb: (e: CanvasMarkerUndelivered) => void) => () => void
    onAgentMarkerWaiting: (cb: (word: { sessionId: string; line: string; canvasId?: string; over: boolean }) => void) => () => void
    /** 2.1.3-beta.31 (RC2): the session's canvas decisions that
     *  have not reached its agent (checked by parseDecisionNotices before use);
     *  Send again; Dismiss after Copy; and the push after a change. */
    decisionNotices: (args: { sessionId: string }) => Promise<unknown>
    decisionSendAgain: (args: { sessionId: string; key: string }) => Promise<{ sent: boolean }>
    decisionDismiss: (args: { sessionId: string; key: string }) => Promise<{ dismissed: boolean }>
    onDecisionNoticesChanged: (cb: (e: { sessionId: string }) => void) => () => void
    /** Fix round 1: closed tabs' ENDED decisions on this
     *  project's canvases (checked by parseClosedTabDecisionNotices). */
    closedDecisionNotices: (args: { sessionId: string }) => Promise<unknown>
    /** Main asks to read (probe) or type a canvas marker at a Claude Code
     *  session's prompt; typed only at its ready, empty prompt. */
    onClaudeMarkerAsk: (cb: (e: ClaudeMarkerAsk) => void) => () => void
    /** The reply to one onClaudeMarkerAsk request. */
    answerClaudeMarker: (answer: ClaudeMarkerAnswer) => void
    /** WP2 PR 4 (P4.1): whether this session's launch carried the canvas and
     *  vision skills' guidance with the tools, for the canvas page's one line. */
    sessionGuidance: (args: { sessionId: string }) => Promise<CanvasSessionGuidance | null>
    versionReopen: (args: { sessionId: string; versionId: string }) => Promise<CanvasState | { error: string }>
    /** The user puts a closed note back in play. With `reviewReopen`, one of the
     *  only two writes that may revive a settled round. */
    annotationReopen: (args: { sessionId: string; annotationId: string }) => Promise<CanvasReviewState>
    /** The user puts a whole settled ROUND back in play. */
    reviewReopen: (args: { sessionId: string; canvasId: string; reviewId: string }) => Promise<CanvasReviewState>
    /** The user has these addressed notes on screen — the release side of the
     *  agent close-out barrier. Renderer-only; no MCP tool reaches it. */
    reviewMarkSeen: (args: { sessionId: string; canvasId: string; annotationIds: string[] }) => Promise<{ state: CanvasReviewState; seen: string[] }>
    /** Persist the half-written note (W14): text, decision, target, pasted
     *  images, sketch scene. Owner-scoped; no MCP tool reaches it. */
    composerDraftSet: (args: { sessionId: string; canvasId: string; draft: ComposerDraftInput }) => Promise<CanvasReviewState>
    /** Drop it — the round was submitted, or the composer was emptied. */
    composerDraftClear: (args: { sessionId: string; canvasId: string }) => Promise<CanvasReviewState>
    /** Sign the subject off (#476). Refused (`ok:false` + reason) while
     *  anything is owed either way; the pane then shows its front page. */
    complete: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    /** Force-close what is owed, then sign off (W3). USER-only. */
    completeForce: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    /** What that force would close, so the armed confirm can name it. `null`
     *  for an unreadable store, or a session that does not own the canvas. */
    describeForceClosures: (args: { sessionId: string; canvasId: string }) => Promise<ForceClosures | null>
    /** The one-click undo: clear a canvas's completed stamp. */
    completeReopen: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    onReviewChanged: (cb: (e: CanvasReviewChangedEvent) => void) => () => void
    /** TESTING MODE (M3): screenshot the framed page and hold it, with the state
     *  stamp and the trail slice taken at the same instant, until a note locks
     *  it. The rect is clamped in main; refusals are one word from a closed set
     *  ('rate' | 'pack-full' | 'capture-failed' | 'not-owner' | 'not-uat'). */
    evidenceCapture: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      rect: Rect
      stamp: EvidenceStateStamp
      trail: TrailEntry[]
    }) => Promise<EvidenceCaptureResult>
    /** The user cancelled: the pending capture is thrown away. */
    evidenceDiscard: (args: { sessionId: string; canvasId: string; evidenceId: string }) => Promise<{ ok: boolean }>
    /** Read one image the canvas RECORDS (evidence shot, pasted image, sketch
     *  export, composer image). A path that is not on the record answers null. */
    evidenceRead: (args: { sessionId: string; canvasId: string; path: string }) => Promise<{ dataUrl: string } | null>
    /** Name the test pack; `null` clears it back to the generated default. A
     *  refused rename answers with the state main kept. */
    setPackName: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      name: string | null
    }) => Promise<CanvasState | null>
    /** A full-document navigation inside the canvas frame, for the action trail. */
    onFrameNavigated: (cb: (e: { sessionId: string; canvasId: string; route: string }) => void) => () => void
  }
  update: {
    /** 2.1.3-beta.36: available, none (GitHub answered, nothing newer) or
     *  failed with a reason (the check could not ask). Read it through
     *  updateCheckResultFrom (shared/update-check). */
    check: () => Promise<import('../../shared/update-check').UpdateCheckResult>
    /** The version the last check offered, prerelease part kept
     *  ('2.1.3-beta.11'); null before a check has found one. */
    getVersion: () => Promise<string | null>
    /** `discarded`: the user chose "Close sessions" on the update dialog. */
    installAndRestart: (choice?: { discarded?: boolean }) => Promise<boolean>
    /** Which of these open local tabs, by kind, an update now would keep
     *  running (the update dialog's marks): ids of the ones asked, no others. */
    sessionsKept: (tabs: UpdateKeepTabs) => Promise<UpdateKeepTabs>
    /** 2.1.3-beta.34 (lane UH): what came of each tab the
     *  restore after an update brought back. Ids, outcomes and reason keys only. */
    restoreOutcomes: (tabs: HandoverTab[]) => Promise<HandoverOutcome[]>
    hasSourcePath: () => Promise<boolean>
    getSourcePath: () => Promise<string>
    setSourcePath: (path: string) => Promise<boolean>
    selectSourcePath: () => Promise<{ path?: string; error?: string } | null>
    onAvailable: (callback: (available: boolean, version?: string) => void) => () => void
    onSourceConfigured: (callback: (configured: boolean) => void) => () => void
  }
  setup: {
    /** Answers once main has checked that the window hears keys; asked before the config is read. */
    windowHears: () => Promise<void>
    probeCli: () => Promise<{ installed: boolean; path?: string; probe: string; pathHint?: PathHintView }>
  }
  /** 2.1.3-beta.45: what the one short setup asks of main (ipc/first-setup-handlers.ts). */
  firstSetup: {
    runInstaller: (request: import('../../shared/first-setup').AssistantRunRequest) => Promise<import('../../shared/first-setup').AssistantRunStart>
    stopRun: () => Promise<void>
    onRunLine: (callback: (data: { providerId: ProviderId; line: string }) => void) => () => void
    onRunEnded: (callback: (data: { providerId: ProviderId; outcome: import('../../shared/first-setup').AssistantRunOutcome }) => void) => () => void
    signIn: (providerId: ProviderId) => Promise<import('../../shared/providers').AccountsResult<{ signIn: import('../../shared/first-setup').FirstSignInAnswer }>>
    cancelSignIn: (providerId: ProviderId) => Promise<import('../../shared/providers').AccountsResult>
    onSignInLine: (callback: (data: { providerId: ProviderId; line: string }) => void) => () => void
    folder: () => Promise<import('../../shared/first-setup').FirstSetupFolder>
    /** null when the dialog was closed with nothing chosen. */
    chooseFolder: () => Promise<string | null>
    /** `restart` true: the app ends and starts again, and moves to the folder. */
    useFolder: (dir: string) => Promise<import('../../shared/first-setup').FolderChoiceAnswer>
    computerName: () => Promise<string>
    folderThere: (dir: string) => Promise<boolean>
    /** The setup is done: main writes down the folders in use. */
    finished: () => Promise<boolean>
    screen: () => Promise<import('../../shared/first-setup').FirstSetupScreen>
    askScreen: () => Promise<import('../../shared/first-setup').FirstSetupScreen>
    openScreenSettings: () => Promise<void>
    reopen: () => Promise<void>
  }
  diagnostics: {
    captureGlyph: (payload: unknown) => Promise<{ ok: boolean; jsonPath?: string; imagePath?: string; error?: string }>
  }
  screenshot: {
    /** ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.5): the capture names the
     *  session it is for. Its answer: a one-shot token for the picture main
     *  keeps, bound to that session (SnapPasteAnswer, no path), which the
     *  renderer reports on paste:imageKey (chord 'snap'); a press that
     *  captured nothing and says why (no desktop to capture); or null. */
    captureRectangle: (sessionId: string) => Promise<SnapPasteAnswer | { notCaptured: 'no-desktop' } | null>
    captureWindow: (sourceId: string, sessionId: string) => Promise<SnapPasteAnswer | null>
    listWindows: () => Promise<Array<{ id: string; name: string; thumbnail: string }>>
  }
  /** 2.1.3-beta.32 (plan D17, D18): the pictures folder the app kept before this beta. */
  pictures: {
    /** Its count, size and oldest date. */
    summary: () => Promise<import('../../shared/pictures').PicturesSummaryAnswer>
    /** Removes the app's own pictures in that folder, on the user's press only. */
    clear: () => Promise<import('../../shared/pictures').PicturesClearResult>
  }
  webview: {
    check: (url: string) => Promise<{ reachable: boolean; status?: number }>
    open: (sessionId: string, url: string, bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>
    close: (sessionId: string) => Promise<boolean>
    /** Session closed for good: destroy the view AND wipe its browser profile. */
    forget: (sessionId: string) => Promise<boolean>
    setBounds: (sessionId: string, bounds: { x: number; y: number; width: number; height: number }) => Promise<void>
    setVisible: (sessionId: string, visible: boolean) => Promise<void>
    reload: (sessionId: string) => Promise<void>
    capture: (sessionId: string) => Promise<string | null>
    navBack: (sessionId: string) => Promise<void>
    navForward: (sessionId: string) => Promise<void>
    goHome: (sessionId: string) => Promise<void>
    /** Load an http/https URL in the session's EXISTING view; false when there is no view yet. */
    navigate: (sessionId: string, url: string) => Promise<boolean>
    /** Hand an http/https URL to the OS browser (main re-validates). */
    openExternal: (url: string) => Promise<boolean>
    closeAll: () => Promise<boolean>
    /** Ask this computer's key store before a page is shown; answers how the door stands for it (KeyStoreState). */
    askKeyStore: (page: import('../../shared/browser-store').KeptPage) => Promise<import('../../shared/browser-store').KeyStoreState>
    onEscapePressed: (handler: (sessionId: string) => void) => () => void
    /** Navigation state from the session's view: real URL, title, history flags, loading. */
    onNavigated: (handler: (state: { sessionId: string; url: string; title: string; canGoBack: boolean; canGoForward: boolean; loading: boolean }) => void) => () => void
    /** Agent push (open_in_app_browser MCP tool): { sessionId, url } — raises the Browser-tool pill; never navigates on its own. */
    onAgentPush: (handler: (payload: { sessionId: string; url: string }) => void) => () => void
  }
  session: {
    save: (state: SessionState) => Promise<boolean>
    load: () => Promise<SessionState | null>
    clear: () => Promise<boolean>
    hasSaved: () => Promise<boolean>
    /** 2.1.3-beta.43 (#825): whether each saved session its machine keeps is still held (shared/offer-standing.ts reads the answer). */
    offerStanding: () => Promise<unknown>
    gracefulExit: () => Promise<boolean>
  }
  insights: {
    /** `provider` (WP2 PR 4, P4.7): the assistant the run reports on; absent means Claude Code.
     *  A Codex run names its Codex account in `profileId`, and `acknowledgeRealmOnly` is that
     *  run's own confirmation for exactly that account (mockup D12). A request main does not
     *  take is answered `{ rejected }` (not the app window, or not a request it reads). */
    run: (opts?: { profileId?: string; provider?: ProviderId; acknowledgeRealmOnly?: true }) => Promise<string | import('../../shared/providers').ProviderLaunchRefused | import('../../shared/types').CloudAgentRequestRejected>
    /** Cross-account roll-up: runs every targeted account (both assistants', mockup C1 A), then synthesizes one report. */
    runAll: (opts?: { profileIds?: string[] }) => Promise<string | import('../../shared/providers').ProviderLaunchRefused | import('../../shared/types').CloudAgentRequestRejected>
    getCatalogue: () => Promise<InsightsCatalogue>
    getReport: (runId: string) => Promise<string | null>
    getKpis: (runId: string) => Promise<KpiData | null>
    getLatest: () => Promise<InsightsRun | null>
    isRunning: () => Promise<boolean>
    onStatusChanged: (callback: (run: InsightsRun) => void) => () => void
  }
  notes: {
    list: () => Promise<Array<{ id: string; label: string; color: string; configId?: string; createdAt: number }>>
    load: (id: string) => Promise<string | null>
    save: (id: string, label: string, content: string, color: string, configId?: string) => Promise<boolean>
    delete: (id: string) => Promise<boolean>
    reorder: (ids: string[]) => Promise<boolean>
  }
  vision: {
    start: () => Promise<{ ok: boolean; error?: string }>
    stop: () => Promise<{ ok: boolean }>
    status: () => Promise<{ running: boolean; connected: boolean; browser: string; mcpPort: number }>
    launch: (browser: string, debugPort: number, url?: string, headless?: boolean) => Promise<{ ok: boolean; pid?: number; command?: string; error?: string }>
    /**
     * #371. `generation` is the token handed out by `getConfig` alongside the
     * config the form was built from. Pass it back so main can refuse a save
     * built from defaults it showed while the settings file was unreadable
     * (`ok:false, stale:true`). `ok:false` means IT IS NOT ON DISK.
     */
    saveConfig: (config: { enabled?: boolean; browser: 'chrome' | 'edge'; debugPort: number; mcpPort?: number; url?: string; headless?: boolean }, generation?: number) => Promise<{ ok: boolean; stale?: boolean; error?: string }>
    /** `readFailed` distinguishes "no config yet" from "could not read it" — the
     *  caller must not present defaults as saved settings in the latter case. */
    getConfig: () => Promise<{ config: { enabled?: boolean; browser: 'chrome' | 'edge'; debugPort: number; mcpPort?: number; url?: string; headless?: boolean } | null; generation: number; readFailed: boolean }>
    onStatusChanged: (callback: (data: { connected: boolean; browser: string; mcpPort: number }) => void) => () => void
    /** 2.1.3-beta.42 (#787): the sessions the window draws working, sent when that list changes; a page one of them holds keeps Vision's browser. */
    sessionsAtWork: (ids: string[]) => void
  }
  legacyVersion: {
    fetchVersions: () => Promise<string[]>
    isInstalled: (version: string) => Promise<boolean>
    install: (version: string) => Promise<{ ok: boolean; error?: string }>
    remove: (version: string) => Promise<boolean>
    listInstalled: () => Promise<Array<{ version: string; sizeBytes: number }>>
    onInstallProgress: (cb: (data: { version: string; message: string }) => void) => () => void
  }
  cloudAgent: {
    /** `provider` (WP2 PR 4, P4.5): the assistant the agent runs on; absent
     *  means Claude Code. Main holds the request to a strict schema: only that
     *  provider's own fields. */
    dispatch: (agent: import('../../shared/types').CloudAgentDispatchParams) => Promise<CloudAgent | import('../../shared/providers').ProviderLaunchRefused | import('../../shared/types').CloudAgentRequestRejected>
    cancel: (id: string) => Promise<boolean>
    /** #371: `ok:false` means the agent is STILL on disk — do not drop the row. */
    remove: (id: string) => Promise<{ ok: true; removed: boolean } | { ok: false; error: string }>
    /** `opts` (P4.5): this one retry may use the agent's unverified sign-in. */
    retry: (id: string, opts?: import('../../shared/types').CloudAgentRetryOptions) => Promise<CloudAgent | null | import('../../shared/providers').ProviderLaunchRefused | import('../../shared/types').CloudAgentRequestRejected>
    /** Earlier agents: the agents saved before cloud agents was retired, as rows, newest first. */
    list: () => Promise<import('../../shared/types').EarlierAgentRow[]>
    /** One saved agent's output, exactly as it was saved; '' when there is none. */
    getOutput: (id: string) => Promise<string>
    /** #371: `ok:false` means nothing was cleared — do not filter the list. */
    clearCompleted: () => Promise<{ ok: true; removed: number } | { ok: false; error: string }>
    onStatusChanged: (callback: (agent: CloudAgent) => void) => () => void
    onOutputChunk: (callback: (data: { id: string; chunk: string }) => void) => () => void
  }
  serviceStatus: {
    get: () => Promise<ServiceStatusPayload | null>
    onUpdate: (callback: (data: ServiceStatusPayload) => void) => () => void
  }
  serviceHealth: {
    get: () => Promise<import('../../shared/service-health').DiagnosticsSnapshot>
    restart: (serviceId: string) => Promise<{ ok: boolean; reason?: string }>
    onUpdate: (callback: (snap: import('../../shared/service-health').DiagnosticsSnapshot) => void) => () => void
    /** 2.1.3-beta.32: the helpers' reports; `true` while the
     *  Services overlay is open. `wait` false: the figures held now, at once. */
    helpers: (watching?: boolean, wait?: boolean) => Promise<import('../../shared/service-health').HelperHealthSnapshot>
    /** 2.1.3-beta.36 (lane SVB): the app's own usage, one read. */
    appUsage: () => Promise<import('../../shared/service-health').AppUsage>
    /** 2.1.3-beta.36 (lane SVB): one machine's usage (its key), one read. */
    machineUsage: (machine: string) => Promise<import('../../shared/service-health').MachineUsage>
  }
  /** The Machines page: This computer's session helper and the terminals it holds. */
  machines: {
    status: (quiet?: boolean) => Promise<import('../../shared/machines').MachineStatus>
    runSelfTest: () => Promise<import('../../shared/machines').SelfTestResult>
    endSession: (id: string) => Promise<import('../../shared/machines').MachineActionResult>
    reattach: (id: string) => Promise<import('../../shared/machines').MachineActionResult>
    /** 2.1.3-beta.32 (plan D55): This computer's tools reading, by a call of its own. Only a
     *  boolean crosses: `refresh` reads again; otherwise main answers from memory while its reading is under
     *  60 seconds old. */
    tools: (refresh?: boolean) => Promise<import('../../shared/machines').ThisComputerToolsAnswer>
    /** 2.1.3-beta.17: Linux machines for remote sessions through the session helper. */
    remote: {
      state: () => Promise<import('../../shared/remote-machines').RemoteMachinesState>
      prepare: (configId: string) => Promise<import('../../shared/remote-machines').RemoteConsent>
      add: (token: string) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.45: Stop, while that Add runs: its ssh ends and nothing is recorded; false when none runs. */
      addStop: (token: string) => Promise<boolean>
      check: (did: string) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.34 (lane MB): the Memory page's reading of the machine, through its session helper. */
      memory: (did: string) => Promise<import('../../shared/memory-map').RemoteMemoryAnswer>
      /** 2.1.3-beta.20 section 3.1.8: Remove signs out the accounts signed in there first; `forget` (a machine that does not answer) only forgets it. */
      remove: (did: string, opts?: import('../../shared/remote-machines').RemoteRemoveOptions) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.19 section 1.2: the sessions the helper keeps, End of one on a card, End of a tab's own. */
      sessions: () => Promise<import('../../shared/remote-machines').RemoteSessionsState>
      endSession: (did: string, sid: string) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      endTab: (sessionId: string, did?: string) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** The tab's next Restart ends its CLI on its machine and launches it again on its conversation (refused, with why, for a tab that runs none there). */
      restartProgram: (sessionId: string, mark?: false) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.20 section 3 (Sign in on this machine): each machine's accounts as its last read found them (no exec). */
      accounts: () => Promise<import('../../shared/host-accounts').HostAccountsState>
      /** Sign out of one account on one machine (Q5: the machine's own sign-in only with confirmMachineOwn). */
      accountSignOut: (req: import('../../shared/host-accounts').HostSignOutRequest) => Promise<import('../../shared/host-accounts').HostSignOutResult>
      /** A machine's accounts after each read (Check, start-up, a sign-in tab's end, a launch, a sign-out). */
      onAccountsChanged: (cb: (m: import('../../shared/host-accounts').HostMachineAccounts) => void) => () => void
      /** A helper tab's account notice: it started nothing for its account, or a sign-in tab ended. */
      onAccountNotice: (cb: (n: import('../../shared/host-accounts').HostAccountNotice) => void) => () => void
      /** 2.1.3-beta.32 (lane L15): a tab's session helper update (Updating helper; done, so the tab starts again; failed). */
      onHelperUpdate: (cb: (n: import('../../shared/helper-update').HelperUpdateNotice) => void) => () => void
      /** Round 2 (R1): Adopt, the user's own choice: folders that read as another install's, for this computer's accounts, made this computer's again. */
      accountsAdopt: (req: import('../../shared/host-accounts').HostAdoptRequest) => Promise<import('../../shared/host-accounts').HostAdoptResult>
      /** 2.1.3-beta.26: a key passphrase or a password the session helper's ssh asks the user for. */
      onSignInAsk: (cb: (a: import('../../shared/remote-sign-in').RemoteSignInAsk) => void) => () => void
      /** The user's answer to one question (null: Cancel); answered once. */
      signInAnswer: (a: import('../../shared/remote-sign-in').RemoteSignInAnswer) => Promise<boolean>
      /** 2.1.3-beta.32 (plan D38, D40): Add by the machine itself, step one. A read-only look:
       *  its system, its own name, or the machine already added; then Add takes the question's token. */
      connect: (req: import('../../shared/remote-machines').RemoteConnectRequest) => Promise<import('../../shared/remote-machines').RemoteConnectAnswer>
      /** 2.1.3-beta.32 (step L5.5): Browse for the Add panel's key file: the path picked, or null. The
       *  app never opens or reads the file. */
      pickKeyFile: () => Promise<string | null>
      /** 2.1.3-beta.32 (plan D39): rename in place; '' returns to the host's own name. */
      rename: (did: string, name: string) => Promise<import('../../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.39 (containers under machines): save one container's entry on its machine. */
      saveContainer: (req: import('../../shared/container-save').ContainerSave) => Promise<import('../../shared/remote-machines').RemoteActionResult>
    }
  }
  /** 2.1.3-beta.38 (the upgrade migration): the update flow's machines page. */
  upgradeMove: {
    plan: () => Promise<import('../../shared/upgrade/move-types').UpgradeMovePlan>
    answer: (req: import('../../shared/upgrade/move-types').UpgradeMoveRequest) => Promise<import('../../shared/upgrade/move-types').UpgradeMoveResult>
  }
  cli: {
    /** true: found; false: asked and not there; null: could not tell (the
     *  PowerShell profile gave no answer and a retry is still to come, or the
     *  login shell gave none), which is not a not-found: keep what is shown and
     *  ask again. */
    check: () => Promise<boolean | null>
    path: () => Promise<string | null>
    version: () => Promise<string | null | import('../../shared/providers').ProviderLaunchRefused>
  }
  help: {
    workspace: () => Promise<string | null>
  }
  /** WP2 PR 4 (P4.3): Ask Conductor on a provider whose prompt takes a
   *  question only as text typed at its ready composer. */
  askConductor: {
    /** Give a live Ask tab its next question through main's submit primitive
     *  (never raw keystrokes and a carriage return). */
    handOff: (args: { sessionId: string; question: string }) => Promise<SubmitTextResult>
    /** Take back a question that waits for its prompt: nothing is typed for it later. */
    cancel: (args: { sessionId: string; question: string }) => Promise<boolean>
    /** Main's one-line notices for the dock: characters removed, or a question not delivered. */
    onNotice: (cb: (notice: AskConductorNotice) => void) => () => void
    /** 2.1.3-beta.34: the window's newest app state for Ask Conductor's
     *  read-only app_state tool (shared/ask-app-state.ts); true when main kept it. */
    publishState: (state: import('../../shared/ask-app-state').AskAppState) => Promise<boolean>
  }
  /** 2.1.3-beta.45 (GUIDE45): a question about the app, answered where it was
   *  asked: one at a time, nothing kept (main ask-conductor/answer.ts). */
  ask: {
    answer: (question: string) => Promise<import('../../shared/ask-answer').AskAnswer>
    /** Ends the question being answered, with everything it started. */
    cancel: () => Promise<boolean>
  }
  tokenomics: {
    summary: (filter?: import('../../shared/types').TkSummaryFilter) => Promise<import('../../shared/types').TkSummary | null>
    sessions: (query?: import('../../shared/types').TkSessionsQuery) => Promise<import('../../shared/types').TkSessionsPage>
    sessionDetail: (sessionId: string) => Promise<import('../../shared/types').TkSessionDetail | null>
    indexStatus: () => Promise<import('../../shared/types').TkIndexStatus>
    /** Usage track MP9: the providers and accounts the stored usage has, less
     *  the accounts Settings leaves out; `includeExcluded` lists those too. */
    accounts?: (opts?: { includeExcluded?: boolean }) => Promise<import('../../shared/types').TkAccountPresent[]>
    /** 2.1.3-beta.4: read every transcript again from its first byte. */
    rescan?: () => Promise<import('../../shared/types').TkRescanResult>
    /** 2.1.3-beta.39: the page is on screen (true) or is not (false). The
     *  usage worker watches only while it is, and sleeps after. */
    setOnScreen?: (onScreen: boolean) => Promise<void>
    onIndexStatus: (cb: (s: import('../../shared/types').TkIndexStatus) => void) => () => void
    onIndexProgress: (cb: (p: import('../../shared/types').TkIndexProgress) => void) => () => void
    onIndexComplete: (cb: (c: import('../../shared/types').TkIndexCompleteEvent) => void) => () => void
  }
  memory: {
    scan: () => Promise<import('../../shared/types').MemoryScanResult>
    read: (filePath: string) => Promise<string>
    delete: (filePath: string) => Promise<void>
    /** 2.1.3-beta.34 (lane MB): the Memory page's reading of this computer; Open and Reveal of a path it listed. */
    map: () => Promise<import('../../shared/memory-map').LocalMemoryAnswer>
    open: (filePath: string) => Promise<boolean>
    reveal: (filePath: string) => Promise<boolean>
  }
  shell: {
    openExternal: (url: string) => Promise<void>
    /** A link clicked in a terminal (MACU42 pull request 1): the address and the
     *  terminal's id, nothing else. Main decides (http and https only; an address
     *  of this computer printed on another machine opens nothing). */
    openTerminalLink: (url: string, sessionId: string) => Promise<import('../../shared/terminal-link').TerminalLinkAnswer>
  }
  github: {
    // The config (null when there is none) and whether github-config.json is
    // there but did not read. `readFailed` is what tells "no file yet" from
    // "could not read it": settings shown after a failed read are not the
    // saved ones, and no change is built from them.
    getConfig: () => Promise<import('../../shared/github-types').GitHubConfigReadState>
    // The settings only (GitHubSettingsPatch): a sub-map carries the keys that
    // changed, and main merges them into the file. Rejects with one fixed
    // sentence when github-config.json could not be read or saved.
    updateConfig: (
      patch: import('../../shared/github-types').GitHubSettingsPatch,
    ) => Promise<import('../../shared/github-types').GitHubConfig>
    addPat: (input: {
      kind: 'pat-classic' | 'pat-fine-grained'
      label: string
      rawToken: string
      allowedRepos?: string[]
    }) => Promise<{ ok: boolean; id?: string; error?: string }>
    adoptGhCli: (username: string) => Promise<{ ok: boolean; id?: string; error?: string }>
    // removeProfile, renameProfile and updateProfile answer { ok: false, error }
    // when github-config.json could not be read: nothing was changed.
    removeProfile: (id: string) => Promise<{ ok: boolean; error?: string }>
    renameProfile: (id: string, label: string) => Promise<{ ok: boolean; error?: string }>
    // Generic profile patch. The renderer may ONLY assert label + featureToggles
    // (RendererProfilePatch). Auth-system fields (scopes/capabilities/expiry/
    // verification timestamps) are derived from token verification in main and
    // are NOT renderer-patchable; the GITHUB_PROFILE_UPDATE handler narrows the
    // incoming patch to this shape before it reaches the store (review F1).
    updateProfile: (
      id: string,
      patch: import('../../shared/github-types').RendererProfilePatch,
    ) => Promise<{ ok: boolean; error?: string }>
    testProfile: (id: string) => Promise<{
      ok: boolean
      username?: string
      scopes?: string[]
      expiresAt?: number
      error?: string
    }>
    oauthStart: (
      mode: 'public' | 'private',
      opts?: { includeUserScope?: boolean },
    ) => Promise<{
      flowId: string
      userCode: string
      verificationUri: string
      expiresIn: number
      interval: number
    }>
    oauthPoll: (flowId: string) => Promise<{
      ok: boolean
      profileId?: string
      error?: string
    }>
    oauthCancel: (flowId: string) => Promise<{ ok: boolean }>
    reauthProfile: (profileId: string) => Promise<import('../../shared/github-types').ReauthResult>
    ghcliDetect: () => Promise<{ ok: boolean; users: string[] }>
    repoDetect: (cwd: string, sessionId: string) => Promise<{ ok: boolean; slug: string | null; notRead?: boolean }>
    updateSessionConfig: (
      sessionId: string,
      patch: Partial<import('../../shared/github-types').SessionGitHubIntegration>,
    ) => Promise<{ ok: boolean; error?: string }>
    getLocalGit: (
      cwd: string,
      sessionId: string,
    ) => Promise<{
      ok: boolean
      state: import('../../shared/github-types').LocalGitState | null
      /** Main did not read it: the session runs on another machine. */
      notRead?: boolean
    }>
    syncNow: (sessionId: string) => Promise<{ ok: boolean }>
    syncFocusedNow: () => Promise<{ ok: boolean }>
    syncPause: () => Promise<{ ok: boolean }>
    syncResume: () => Promise<{ ok: boolean }>
    notifyFocusChanged: (sessionId: string | null) => void
    getData: (
      slug: string,
    ) => Promise<{
      ok: boolean
      data: import('../../shared/github-types').RepoCache | null
    }>
    getSessionContext: (
      sessionId: string,
    ) => Promise<{
      ok: boolean
      data: import('../../shared/github-types').SessionContextResult | null
    }>
    onDataUpdate: (
      cb: (p: {
        slug: string
        data: import('../../shared/github-types').RepoCache
      }) => void,
    ) => () => void
    onSyncStateUpdate: (
      cb: (p: {
        slug: string
        state: 'syncing' | 'synced' | 'rate-limited' | 'error' | 'idle'
        at: number
        nextResetAt?: number
      }) => void,
    ) => () => void
    onNotificationsUpdate: (
      cb: (p: {
        profileId: string
        items: import('../../shared/github-types').NotificationSummary[]
      }) => void,
    ) => () => void
    rerunActionsRun: (slug: string, runId: number) => Promise<{ ok: boolean; error?: string }>
    mergePR: (
      slug: string,
      prNumber: number,
      method: 'merge' | 'squash' | 'rebase',
    ) => Promise<{ ok: boolean; error?: string }>
    readyPR: (slug: string, prNumber: number) => Promise<{ ok: boolean; error?: string }>
    replyToReview: (
      slug: string,
      threadId: string,
      body: string,
    ) => Promise<{ ok: boolean; error?: string }>
    markNotifRead: (profileId: string, notifId: string) => Promise<{ ok: boolean; error?: string }>
    getAiUsage: (force?: boolean) => Promise<import('../../shared/github-types').AiUsagePayload>
    onAiUsageUpdate: (
      cb: (payload: import('../../shared/github-types').AiUsagePayload) => void,
    ) => () => void
  }
  hooks: {
    toggle: (enabled: boolean) => Promise<HooksGatewayStatus>
    heard: (sessionId: string) => Promise<boolean>
    getStatus: () => Promise<HooksGatewayStatus>
    onEvent: (cb: (e: HookEventSignal) => void) => () => void
    onStatus: (cb: (s: HooksGatewayStatus) => void) => () => void
  }
  codexReview: {
    getUsage: (sessionId: string) => Promise<import('../../shared/types').CodexReviewUsageRecord | null>
    onUsageUpdated: (callback: (payload: { sessionId: string; record: import('../../shared/types').CodexReviewUsageRecord }) => void) => () => void
  }
  /** GUI-subsystem executables (#379). See shared/gui-exe.ts. */
  exe: {
    probe: (req: { command: string; cwd?: string }) => Promise<import('../../shared/gui-exe').ExeProbeResult>
    runCaptured: (req: { command: string; cwd?: string }) => Promise<import('../../shared/gui-exe').CapturedRunStart>
    /** Stop capturing; the program keeps running. */
    releaseRun: (runId: string) => Promise<boolean>
    /** Force-stop the program. */
    cancelRun: (runId: string) => Promise<boolean>
    onRunData: (callback: (chunk: import('../../shared/gui-exe').CapturedRunChunk) => void) => () => void
    onRunExit: (callback: (exit: import('../../shared/gui-exe').CapturedRunExit) => void) => () => void
  }
  channels: {
    send: (req: { targetSessionId: string; targetLabel?: string; payload: ChannelPayload; meta: ChannelEnvelopeMeta }) => Promise<{ ok: boolean; reason?: string; transport?: 'pty' | 'mcp'; ledgerId?: string }>
    retract: (p: { targetSessionId: string; targetLabel?: string }) => Promise<{ ok: boolean; reason?: string; transport?: 'pty' | 'mcp'; ledgerId?: string }>
    forceTier: (p: { sessionId: string; tier: 'auto' | 'tier-1' | 'tier-2' }) => Promise<{ ok: boolean }>
    ruleCRUD: (p: { op: 'list' } | { op: 'save'; rule: ChannelRule } | { op: 'delete'; id: string }) => Promise<ChannelRule[] | { ok: boolean; rules: ChannelRule[] }>
    standingApprovalCRUD: (p: { op: 'add'; tool: StandingApprovalTool; ttl: StandingApprovalTtl } | { op: 'remove'; id: string } | { op: 'list' }) => Promise<StandingApproval[]>
    capabilityDiagnostics: () => Promise<{ descriptor: unknown; handshakes: unknown[]; sessions: unknown[]; protocolRange: string }>
    introDismissed: () => Promise<FeatureState>
    killSwitch: (p: { disabled: boolean }) => Promise<FeatureState>
    onLedgerEvent: (cb: (r: LedgerRecord) => void) => () => void
    rendererReady: () => Promise<unknown>
    onAttention: (cb: (p: { sessionId: string; needsAttention: boolean; question?: boolean }) => void) => () => void
  }
  /** WP2: the provider-neutral Accounts surface (mirrors the preload's
   *  typing). Opaque ids in, views out; an API key goes only through
   *  sendSecret, one way, bound to a handle. */
  providerAccounts: {
    snapshot: () => Promise<ProviderAccountsSnapshot | null>
    onChanged: (cb: (snapshot: ProviderAccountsSnapshot) => void) => () => void
    discover: (providerId: ProviderAccountsProviderId) => Promise<ProviderAccountsResult<{ installation: ProviderInstallationView; pathHint?: PathHintView }>>
    installRecipes: (providerId: ProviderAccountsProviderId) => Promise<InstallRecipeView[] | ProviderAccountsResult>
    addToPath: (providerId: ProviderAccountsProviderId) => Promise<ProviderAccountsResult<{ added: 'added' | 'already'; installation: ProviderInstallationView; pathHint?: PathHintView }>>
    setEnabled: (providerId: ProviderAccountsProviderId, enabled: boolean) => Promise<ProviderAccountsResult>
    beginSetup: (req: BeginSetupRequest) => Promise<ProviderAccountsResult<{ accountId: string }>>
    issueSecretHandle: (accountId: string) => Promise<ProviderAccountsResult<{ handle: string }>>
    sendSecret: (deposit: SecretDeposit) => void
    signIn: (req: SignInRequest) => Promise<ProviderAccountsResult<{ state: KnownAuthState }>>
    /** Sign an existing managed account in again, in its own realm. */
    signInAgain: (req: SignInAgainRequest) => Promise<ProviderAccountsResult<SignInAgainResult>>
    onSignInOutput: (cb: (event: SignInOutputEvent) => void) => () => void
    cancelSignIn: (accountId: string) => Promise<ProviderAccountsResult>
    completeSetup: (req: CompleteSetupRequest) => Promise<ProviderAccountsResult<{ accountId: string }>>
    abandonSetup: (accountId: string) => Promise<ProviderAccountsResult>
    refreshStatus: (accountId: string) => Promise<ProviderAccountsResult<{ state: KnownAuthState }>>
    logout: (req: LogoutRequest) => Promise<ProviderAccountsResult<{ state: KnownAuthState }>>
    setLifecycle: (req: SetLifecycleRequest) => Promise<ProviderAccountsResult>
    setDefault: (accountId: string) => Promise<ProviderAccountsResult>
    updateIdentity: (req: UpdateIdentityRequest) => Promise<ProviderAccountsResult>
    createGroup: (name: string) => Promise<ProviderAccountsResult<{ groupId: string }>>
    renameGroup: (groupId: string, name: string) => Promise<ProviderAccountsResult>
    deleteGroup: (groupId: string) => Promise<ProviderAccountsResult>
    linkIdentity: (accountId: string, identityId: string) => Promise<ProviderAccountsResult>
    unlinkIdentity: (accountId: string) => Promise<ProviderAccountsResult<{ identityId: string }>>
    /** Retired in 2.1.1-beta.3 (owner decision 2026-10-11): this computer's own
     *  sign-in of a provider is never taken in. Kept for its shape; main always
     *  answers 'unsupported', and no surface calls it. */
    adoptExternal: (providerId: ProviderAccountsProviderId) => Promise<ProviderAccountsResult<{ accountId: string }>>
    /** Retired in 2.1.1-beta.3 (owner decision 2026-10-11): this computer's own
     *  sign-in of a provider is never taken in. Kept for its shape; main always
     *  answers 'unsupported', and no surface calls it. */
    probeExternal: (providerId: ProviderAccountsProviderId) => Promise<ProviderAccountsResult<{ state: KnownAuthState }>>
    /** "This is still my account": clears a blocked account after a fresh check. */
    reconcileSignIn: (accountId: string) => Promise<ProviderAccountsResult<{ state: KnownAuthState }>>
    resolveConflict: (req: ResolveConflictRequest) => Promise<ProviderAccountsResult>
    setReviewerDefault: (req: SetReviewerDefaultRequest) => Promise<ProviderAccountsResult>
    /** One group of the user's own settings, on or off for one account (ADR-068). */
    setSettingsChoice: (req: SetSettingsChoiceRequest) => Promise<ProviderAccountsResult>
    /** Usage track MP3: each listed account's allowance view as it is ready,
     *  on a private per-call channel; nothing for a provider that is off.
     *  The stream starts no read: what it shows is what
     *  main holds, and an idle account is read by main's background check,
     *  or on the user's Refresh (accounts.refreshUsage, on one account whose
     *  reading is more than 6 hours old or says No reading since reset). */
    usageStream: (providerId: ProviderAccountsProviderId, onResult: (view: ProviderAccountUsageView) => void) => Promise<ProviderUsageStreamResult>
    /** Usage track MP8: the page closed; its stream for the provider stops,
     *  a fresh read under way included. */
    usageStreamStop?: (providerId: ProviderAccountsProviderId) => Promise<ProviderAccountsResult>
    usageOne: (accountId: string) => Promise<ProviderAccountsResult<{ usage: ProviderAccountUsageView }>>
  }
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
    electronPlatform: NodeJS.Platform
  }
}

export {}
