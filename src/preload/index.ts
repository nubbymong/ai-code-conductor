import { contextBridge, ipcRenderer } from 'electron'
import { IPC, ptyDataChannel, ptyEarlierChannel, ptyExitChannel, ptyPlanModeNoteChannel, ptyReplayAtHolderSizeChannel, ptyUsualPathNoteChannel } from '../shared/ipc-channels'
import { REMOTE_ROUTE_NOTE_MAX } from '../shared/remote-machines'
import { USAGE_MACHINE_KEY_MAX } from '../shared/service-health'
import { readHelperUpdateNotice } from '../shared/helper-update'
import { readHeldLinkWord, readHeldReconnectAnswer, type HeldLinkWord, type HeldReconnectAnswer } from '../shared/held-link'
import { readReachView, type ReachView } from '../shared/reach-view'
import { readLinkRetryWord, type LinkRetryWord } from '../shared/link-retry'
import { randomId } from '../shared/id'
import { isIpcStreamEnd, IPC_STREAM_END_WAIT_MS } from '../shared/ipc-stream'
import type { HookEventSignal, HooksGatewayStatus } from '../shared/hook-types'
import { PLAN_MODE_WHYS, type PlanModeWhy } from '../shared/types'
import type { StatuslineData, SubmitTextResult, PromptButtonResult, CliBarCommand, AskConductorNotice, CanvasMarkerUndelivered, ClaudeMarkerAsk, ClaudeMarkerAnswer, CanvasSessionGuidance, AccountLogFolders, AccountLogFolderKind, AccountLogFolderOpenResult } from '../shared/types'
import type { KeyStoreKind } from '../shared/setup-token'
import type { WebviewNavState } from '../shared/browser-url'
import type { WindowMarkKind } from '../shared/log-marks'
import type { PasteKeyPress, PasteKeyResult, SnapPasteAnswer } from '../shared/clipboard-paste'
import type { UpdateKeepTabs } from '../shared/update-keep'
import { appStepFrom, type AppStep } from '../shared/app-steps'
import type { HandoverOutcome, HandoverTab } from '../shared/update-handover'
import type { AccountPaneStateView, CodexWebSessionView, CodexWebSignInState } from '../shared/account-web-session'
import type { KeptPage, KeyStoreState } from '../shared/browser-store'
import type { ModelRegistry } from '../shared/model-registry'
import type { SentinelProvider, SentinelStateSnapshot } from '../shared/sentinel-types'
import type { AgentToolsInUse } from '../shared/agent-tools'
import type { LogsReclaim, LogsStorage } from '../shared/logs-retention'
import type { ConversationBy, ConversationDetail, ConversationGroups, ConversationOutline, ConversationPageBefore, ConversationRef, ConversationRow, DeleteConversationResult, ExportRequest, ExportResult, LogsNewMessages, OpenFolderResult, PlacedHit, ResumeTarget } from '../shared/logs-conversations'
import type {
  CanvasAnnotationDraft,
  CanvasChangedEvent,
  CanvasRenderSource,
  CanvasReviewChangedEvent,
  CanvasReviewState,
  CanvasSketchExport,
  CanvasSnapshotReply,
  CanvasDismissRefusal,
  CanvasDismissResult,
  CanvasLibraryFilter,
  CanvasLibraryResult,
  CanvasLibraryTab,
  CanvasResumeResult,
  CanvasTotalsAnswer,
  CanvasSnapshotRequestEvent,
  CanvasState,
  ComposerDraftInput,
  EvidenceCaptureResult,
  EvidenceStateStamp,
  ForceClosures,
  Rect,
  TrailEntry,
} from '../shared/canvas'
import type {
  AccountsSnapshot, AccountsResult, ProviderInstallationView, InstallRecipeView, PathHintView, SignInOutputEvent, BeginSetupRequest, SignInRequest, SignInAgainRequest, SignInAgainResult,
  CompleteSetupRequest, LogoutRequest, SetLifecycleRequest, UpdateIdentityRequest, SecretDeposit, KnownAuthState, ProviderId,
  ResolveConflictRequest, SetReviewerDefaultRequest, SetSettingsChoiceRequest, ProviderAccountUsageView, ProviderUsageStreamResult,
} from '../shared/providers'

function onChannel<T>(channel: string, cb: (data: T) => void): () => void {
  const handler = (_: unknown, data: T) => cb(data)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

/** 2.1.3-beta.42 (#853): the calls of pty:submitPrompt and pty:submitCommand
 *  that asked to be told their text waits, by the number each sent with it,
 *  until the call ends. One listener, added at the first such call: a
 *  broadcast makes one call per session. A caller is given the way to take
 *  its text back, or null while it is being typed (#904). */
const submitWaits = new Map<number, (canTakeBack: boolean) => void>()
let submitWaitSeq = 0
let hearsSubmitWaits = false
function invokeSubmit<T>(channel: string, args: object, onWaiting?: (drop: (() => void) | null) => void): Promise<T> {
  if (!onWaiting) return ipcRenderer.invoke(channel, args)
  if (!hearsSubmitWaits) {
    hearsSubmitWaits = true
    ipcRenderer.on(IPC.PTY_SUBMIT_WAITING, (_e, id: number, canTakeBack?: boolean) => submitWaits.get(id)?.(canTakeBack !== false))
  }
  const waitId = ++submitWaitSeq
  submitWaits.set(waitId, (canTakeBack) => onWaiting(canTakeBack ? () => ipcRenderer.send(IPC.PTY_SUBMIT_DROP, waitId) : null))
  return ipcRenderer.invoke(channel, { ...args, waitId }).finally(() => { submitWaits.delete(waitId) })
}

/**
 * A stream on a private per-call channel (usage track MP8 round 2). Main
 * sends the items with `webContents.send` and its result as the `invoke`
 * reply, and Electron does not order the two routes against each other, so
 * stopping at the reply dropped items still on their way (the VM lost 3 of 20
 * Codex usage streams, 8 of 10 offline). Subscribed before the invoke; after
 * a reply that says the stream ran (`streamed`), it keeps listening until
 * main's end marker arrives on the same channel (after every item: one
 * channel is delivered in order), or, failing that, IPC_STREAM_END_WAIT_MS.
 * A reply that says it did not run, or a rejection, stops at once. The
 * promise settles with the reply only once the listener is gone.
 */
function streamOnChannel<T, R>(channel: string, invoke: () => Promise<R>, onItem: (item: T) => void, streamed: (reply: R) => boolean): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    let ended = false
    let replied: { ok: true; value: R } | { ok: false; error: unknown } | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let done = false
    const finish = (): void => {
      if (done || !replied) return
      done = true
      ipcRenderer.removeListener(channel, handler)
      if (timer) clearTimeout(timer)
      if (replied.ok) resolve(replied.value)
      else reject(replied.error)
    }
    const handler = (_e: unknown, message: unknown): void => {
      if (done) return
      if (isIpcStreamEnd(message)) { ended = true; finish(); return }
      if (ended) return
      try { onItem(message as T) } catch { /* a consumer never stops the stream */ }
    }
    ipcRenderer.on(channel, handler)
    const onReply = (r: { ok: true; value: R } | { ok: false; error: unknown }): void => {
      replied = r
      if (ended || !r.ok || !streamed(r.value)) { finish(); return }
      timer = setTimeout(finish, IPC_STREAM_END_WAIT_MS)
    }
    invoke().then((value) => onReply({ ok: true, value }), (error) => onReply({ ok: false, error }))
  })
}

/** Mirrors src/main/watchdog/session-watchdog.ts's WatchdogPublicState — kept
 *  as a structural copy (not imported) so preload never pulls in main-only
 *  code, matching this file's existing convention for other main-side types. */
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
  /** True when this is a dev build (npm run dev / ccc), false for a packaged
   *  prod install. Drives DEV window labeling (title + badge + accent). */
  appIsDev: () => Promise<boolean>
  /** Command buttons v1 (ADR-040): this computer's home folder, or null. */
  appHomeDir: () => Promise<string | null>
  /** The step a close or an update is on (2.1.3-beta.42, WAIT42 PR 5): main tells it one way, before the step's work starts, and the
   *  cover says it. `on` hands a subscriber the last step that parsed at once, then each new one; `forget` drops the kept one (a close
   *  that ended with the app staying must not open the next cover on its last word). A step that does not parse is dropped here. */
  steps: {
    on: (cb: (step: AppStep) => void) => () => void
    forget: () => void
  }
  /** The window says it is ready (2.1.3-beta.42, WAIT42 PR 6): one boolean, one way, whether a restore of the sessions is under way. The splash
   *  and the save of the browser's stores read it; a value that is not a boolean is not sent. */
  appReady: (restoring: boolean) => void
  /** The splash (WAIT42 PR 6): `gone` is true once main has said the splash's window is destroyed (a latch, never false again in this page);
   *  `onGone` calls back once at that word, at once when it has been said already, and hands back a way to stop listening. */
  splash: {
    gone: () => boolean
    onGone: (cb: () => void) => () => void
  }
  /** The Agent tools page (2.1.3-beta.38): for each of its rows, the ids of
   *  the sessions using it now; null when main does not answer. */
  agentTools: {
    inUse: () => Promise<AgentToolsInUse | null>
  }
  config: {
    /** `readFailed` = the CONFIG dir could not be reached (nothing read);
     *  `failedKeys` = files that exist but could not be read or parsed. Either
     *  means "latch writes off", never "fresh install". */
    loadAll: () => Promise<{ data: Record<string, unknown>; needsMigration: boolean; readFailed?: boolean; failedKeys?: string[] }>
    load: (key: string) => Promise<{ value: unknown; failed: boolean }>
    save: (key: string, data: unknown) => Promise<boolean>
    migrateFromLocalStorage: (data: Record<string, unknown>) => Promise<boolean>
  }
  accountProfiles: {
    list: () => Promise<import('../shared/account-types').AccountProfile[]>
    create: (name?: string) => Promise<import('../shared/account-types').AccountProfile>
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
    /** Credential generation (stat stamp + signed-in), never token contents. */
    /** `identityBehind`: the identity file is older than the credentials
     *  (mid-/login, or after a token renewal; the sign-in guard). */
    credentialStamp: (id: string) => Promise<{ ok: boolean; stamp: string | null; signedIn: boolean; identityBehind?: boolean }>
    /** Per-profile credential state: forced-login countdown + identity cross-check.
     *  `quiet`: the duplicate warning is not logged again (a re-read). */
    authInfo: (opts?: { quiet?: boolean }) => Promise<import('../shared/account-auth').ProfileAuthInfo[]>
    globalEmail: () => Promise<string | null>
    captureDetected: (sessionId: string, name?: string) => Promise<import('../shared/account-types').AccountProfile | null>
    onAccountNewDetected: (cb: (data: { sessionId: string; profileId: string; email: string }) => void) => () => void
    /** Managed-launch preflight reports, newest first. Names the variables and
     *  settings keys the isolation hardening removed, and never a credential
     *  value -- see the channel comment for how that is kept true. */
    managedLaunchReports: (profileId: string) => Promise<Array<import('../shared/providers').ManagedLaunchReport>>
  }
  accountUsage: {
    fetchAll: () => Promise<import('../shared/usage-types').AccountUsage[]>
    fetchAllStream: (onResult: (usage: import('../shared/usage-types').AccountUsage) => void) => Promise<void>
    fetchOne: (id: string) => Promise<import('../shared/usage-types').AccountUsage | null>
    /** The bucket labels of the saved and live figures (Settings). Cached
     *  data only: no network, no credential read. */
    knownLabels: () => Promise<string[]>
    /** Each profile's newest figure, marked stale (the Account usage page's
     *  cards at their first drawing). Cached data only: no network, no
     *  credential read. */
    lastKnown: () => Promise<import('../shared/usage-types').AccountUsage[]>
  }
  /** 2.1.3-beta.31 (#534): the Accounts dashboard's data. No credential
   *  crosses any of these. */
  accounts: {
    /** Each account's kept usage history (per day, how far its weekly window
     *  rose; the weekly window's readings over 8 days). Cached data only. */
    usageHistory: () => Promise<import('../shared/account-types').AccountUsageHistory[]>
    /** Mark an account of either store a throwaway, with its day, or clear the mark. */
    setThrowaway: (req: import('../shared/account-types').SetThrowawayRequest) => Promise<import('../shared/account-types').SetThrowawayResult>
    /** The app's own record of the sessions it started and the account each
     *  runs on, kept after a tab closes. Ids and titles only. */
    sessions: () => Promise<import('../shared/account-types').SessionAccountEntry[]>
    /** 2.1.3-beta.37: each saved config's record of the account it last ran
     *  on. Ids only. */
    configAccounts: () => Promise<import('../shared/account-types').ConfigAccountEntry[]>
    /** Let a config's record go (the config dialog's edit of its account). */
    forgetConfigAccount: (req: import('../shared/account-types').ForgetConfigAccountRequest) => Promise<boolean>
    /** The record after each change. */
    onConfigAccountsChanged: (cb: (list: import('../shared/account-types').ConfigAccountEntry[]) => void) => () => void
    /** Refresh: one account's usage read now, only while its reading is more
     *  than 6 hours old or says No reading since reset. Ids and figures only. */
    refreshUsage: (req: import('../shared/usage-types').UsageRefreshRequest) => Promise<import('../shared/usage-types').UsageRefreshResult>
    /** 2.1.3-beta.44: the setup token for other machines. No answer carries a token. */
    setupToken: import('../shared/setup-token').SetupTokenBridge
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
    kind: () => Promise<KeyStoreKind>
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
        /** #242 tier 5: respawning a session that previously reached
         *  claude-running -- drives `--continue` when no tmux persistence
         *  is available. See SSHOptions.reconnect in ssh-options.ts. */
        reconnect?: boolean
        /** SSH tmux enhancement (item 1): "Detachable" toggle (default ON;
         *  only false disables tmux persistence). */
        detachable?: boolean
        /** SSH tmux enhancement (item 3): remote OS ('windows' uses the Windows
         *  setup path; auto/unix use POSIX). */
        remoteOs?: 'auto' | 'unix' | 'windows'
      }
      configId?: string
      configLabel?: string
      loggingEnabled?: boolean
      useResumePicker?: boolean
      /** Start a new conversation, resuming none. It can only remove a resume,
       *  never add one (main's fresh-conversation.ts). 'when-started' (a config's
       *  New conversation each time): the same, once the start is real. */
      freshConversation?: boolean | 'when-started'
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
      /** The Logs page's Start from this: `askPrompt` is the opening text of a new conversation, not a question. */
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
        permissionsPreset: import('../shared/types').CodexPermissionsPreset
        /** P3.11 (row 62): extra CLI arguments; main checks them. */
        extraArgs?: string
      }
      /** WP2: the Codex account the session runs under (an opaque registry
       *  id). Absent = the provider default. */
      providerAccountId?: string
      /** WP2: THIS launch's acknowledgement of an unverified sign-in. */
      acknowledgeRealmOnly?: boolean
      /** 2.1.3-beta.37: `providerAccountId` is the provider default, named
       *  only for that acknowledgement, so it is not the config's last
       *  account (ADR-041 decision 8). Main honours it only while that
       *  account is the provider default in its own registry. */
      accountFromDefault?: boolean
    }) => Promise<{ started: false } | ({ started: false } & import('../shared/providers').SpawnRefused) | { started: true; carry?: import('../shared/providers').ConversationCarryNotice; launched?: { codexPreset?: import('../shared/types').CodexPermissionsPreset; cliVersion?: string }; extraArgsLeftOut?: string; withoutAppTools?: boolean; keptAtStart?: boolean; notHeld?: string } | void>
    write: (sessionId: string, data: string) => void
    /** #333: a command bar prompt button's text for the agent in the main
     *  pane; main types it by one rule and reads the Send or Type it only
     *  setting itself (never pass the Enter). */
    submitPrompt: (args: { sessionId: string; text: string }) => Promise<PromptButtonResult>
    /** 2.1.3-beta.25 plan phase 3: Compact or the model pill on a Codex
     *  session on another machine; main types it by the run screen's rule
     *  (pty:submitCommand). */
    submitCommand: (args: { sessionId: string; command: CliBarCommand }) => Promise<SubmitTextResult>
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
     *  back, named at the startup load, before any is restored: a session the
     *  update kept for one waits for it with no time limit from then. */
    tabsComingBack: (sessionIds: string[]) => void
    tabShown: (sessionId: string) => void
    onData: (sessionId: string, callback: (data: string) => void) => () => void
    onExit: (sessionId: string, callback: (exitCode: number, startMark?: string) => void) => () => void
    /** The tab's next output chunk is its restored replay,
     *  made at its holder's size (shared/replay-at-holder-size.ts; the tab
     *  reads the notice with readReplayAtHolderSize). */
    onReplayAtHolderSize: (sessionId: string, callback: (notice: unknown) => void) => () => void
    /** 2.1.3-beta.25 plan phase 3, fix round 1: why main could not type this
     *  Codex session's Plan mode /plan; only one of PlanModeWhy's words
     *  reaches the callback. */
    onPlanModeNote: (sessionId: string, callback: (why: PlanModeWhy) => void) => () => void
    /** 2.1.3-beta.30: why this SSH tab's start started
     *  nothing (from 2.1.3-beta.38, the remote cutover; until 2.1.3-beta.39 it
     *  also said why a start took the usual SSH path), as one line led by the reason's key
     *  (shared/remote-machines.ts routeNoteOf); only a string of 1 to
     *  REMOTE_ROUTE_NOTE_MAX characters reaches the callback. */
    onUsualPathNote: (sessionId: string, callback: (note: string) => void) => () => void
    /** A held terminal (a tab's, or its partner's, by its
     *  id) could not be attached again; its exit follows, and the tab starts
     *  it again on its own (utils/heldTerminalLost.ts). One channel for every
     *  terminal; only an id of text reaches the callback. */
    onHeldTerminalLost: (callback: (sessionId: string) => void) => () => void
    /** 2.1.3-beta.34 (Restart session v2): a tab's own terminal on this
     *  computer that the session helper holds says its link to its holder
     *  (utils/heldLink.ts). One channel for every tab; only a word
     *  readHeldLinkWord reads reaches the callback. */
    onHeldLink: (callback: (word: HeldLinkWord) => void) => () => void
    /** 2.1.3-beta.40 (Title bar statuses): a tab's own terminal, here or on
     *  another machine, starts to attach again, is attached again, or gave up
     *  (lib/linkRetry.ts). One channel for every tab; only a word
     *  readLinkRetryWord reads reaches the callback. */
    onLinkRetry: (callback: (word: LinkRetryWord) => void) => () => void
    /** 2.1.3-beta.42: the machines tabs wait for and the tabs that wait, were taken, ended or never launched, on change (shared/reach-view.ts). */
    onRemoteReach: (callback: (view: ReachView) => void) => () => void
    /** The same view once, for a window that reloaded; the empty view when main sends nothing it can read. */
    readRemoteReach: () => Promise<ReachView>
    /** 2.1.3-beta.34 (Restart session v2): the status line's Reconnect on
     *  such a tab whose link is off. Only the tab's id goes; its terminal
     *  attaches again to the session its holder kept, and nothing is ended
     *  or started. */
    reconnectHeld: (sessionId: string) => Promise<HeldReconnectAnswer>
  }
  ptyIntegrity: {
    report: (report: import('../shared/service-health').PtyIntegrityReport) => void
  }
  /** 2.1.3-beta.34 (Restart session v2): what main has read of the harnesses' updates, and a restart's
   *  install step where the tab runs (the tab, its harness and, for an SSH tab, its
   *  machine; never a program, a path or a version). */
  programUpdate: {
    reading: () => Promise<import('../shared/program-update').ProgramUpdateReading | null>
    run: (req: import('../shared/program-update').ProgramUpdateRequest) => Promise<import('../shared/program-update').ProgramUpdateResult>
    onChanged: (cb: (r: import('../shared/program-update').ProgramUpdateReading) => void) => () => void
  }
  ssh: {
    /** Manually trigger the post-connect command stage. */
    runPostCommand: (sessionId: string) => Promise<void>
    /** Manually trigger the Claude launch stage. Answers a refusal while
     *  Claude Code is off. */
    launchClaude: (sessionId: string) => Promise<void | import('../shared/providers').ProviderLaunchRefused>
    /** User opts out of any further auto-writes; PTY is theirs to drive. */
    skip: (sessionId: string) => Promise<void>
    /** One-shot query of the current flow state, used to recover from
     * a missed initial push (renderer subscribes after main has already
     * emitted). */
    getState: (sessionId: string) => Promise<{ state: string; info?: string; kept?: { did: string }; nothing?: true; unreached?: true; clear?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }>
    /** Subscribe to flow-state changes for a session. A tab through the
     *  session helper: `anchored`, its session is
     *  held by a connection kept open for it and ends with it; `noReattach`,
     *  an SSH Persistent tab its machine does not keep. */
    onFlowState: (sessionId: string, callback: (msg: { state: string; info?: string; kept?: { did: string }; nothing?: true; waits?: true; unreached?: true; clear?: true; resumed?: true; running?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }) => void) => () => void
    /** SSH tmux enhancement (items 8/9/10): subscribe to per-session
     *  persistence + remote-account descriptors pushed by main. */
    onSessionInfo: (sessionId: string, callback: (msg: { tmuxPersistent?: boolean; remoteAccount?: string }) => void) => () => void
    /** item 4: END the remote session (tmux kill-session + sidecar cleanup via
     *  a separate ssh exec) then kill the local PTY.
     *
     *  A bare id ends a LIVE session, whose target main captured at spawn. The
     *  object form (Phase 3.5) ends a DETACHED one from the resume registry:
     *  main has no captured target for it, so it rebuilds the connection from
     *  the SAVED config named by `configId` (host/user/port + that config's own
     *  keychain secrets). Passing ids is the whole of the caller's power — the
     *  host is never named here, and neither is the tmux session. Resolves
     *  with what End did once its exec finishes (SshEndRemoteResult). */
    endRemote: (target: string | { sessionId: string; configId?: string; restart?: true }) => Promise<import('../shared/types').SshEndRemoteResult>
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
    get: () => Promise<ModelRegistry>
    onUpdate: (callback: (reg: ModelRegistry) => void) => () => void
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
    mark: (kind: WindowMarkKind, detail: number | string) => void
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
    detect: () => Promise<{ present: boolean; totalBytes: number; paths: string[]; settingsKeys: string[] }>
    confirm: () => Promise<{ deletedPaths: string[]; clearedKeys: string[]; freedBytes: number }>
  }
  logs2: {
    conversationGroups: (args: { by: ConversationBy; retry?: boolean }) => Promise<ConversationGroups>
    conversations: (args: { by: ConversationBy; key: string; before?: ConversationPageBefore; limit: number }) => Promise<ConversationRow[]>
    resumeTarget: (args: { conversationId: number; text?: boolean }) => Promise<ResumeTarget | null>
    exportConversation: (args: ExportRequest) => Promise<ExportResult>
    renameConversation: (args: { conversationId: number; name: string }) => Promise<{ title: string } | null>
    openProjectFolder: (args: { conversationId: number }) => Promise<OpenFolderResult>
    outline: (args: { conversationId: number }) => Promise<ConversationOutline>
    conversation: (args: { conversationId: number }) => Promise<ConversationDetail | null>
    conversationForSession: (args: { sessionId: string }) => Promise<ConversationRef | null>
    readMessages: (args: {
      scope: { conversationId: number }
      anchor?: 'tail' | { runId: number; idx: number }
      dir?: 'older' | 'newer'
      limit?: number
    }) => Promise<unknown[]>
    search: (args: { query: string; limit?: number }) => Promise<PlacedHit[]>
    deleteConversation: (args: { conversationId: number }) => Promise<DeleteConversationResult>
    renameSession: (args: { sessionId: string; configLabel: string; customName?: string }) => Promise<{ ok: boolean }>
    clearAll: () => Promise<{ deletedRuns: number; deletedMessages: number }>
    ingestStatus: (args: { sessionId: string }) => Promise<{
      transcripts: { path: string; status: string; ord: number }[]
      messageCount: number
    } | null>
    setFollow: (on: boolean) => Promise<void>
    storage: () => Promise<LogsStorage>
    reclaim: () => Promise<LogsReclaim>
    onNewMessages: (cb: (e: LogsNewMessages) => void) => () => void
  }
  /** Per-account claude.ai web session (#216). */
  accountWeb: {
    status: (profileId: string) => Promise<
      | {
          ok: true
          web: any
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
    webStatus: (profileId: string) => Promise<{ ok: true; web: any; authMethod?: 'claudeai' | 'sso' | 'console'; authBrowser?: 'chrome' | 'edge'; webSignInMode?: 'auto' | 'internal-pane' } | { ok: false; error: string }>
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
    paneOpen: (args: { sessionId: string; profileId: string; bounds: { x: number; y: number; width: number; height: number } }) => Promise<{ ok: boolean; error?: string }>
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
   *  registry account id. The pane's other controls are accountWeb's. */
  codexWeb: {
    status: (accountId: string) => Promise<{ ok: true; web: CodexWebSessionView } | { ok: false; error: string }>
    signIn: (accountId: string) => Promise<{ ok: true; state: CodexWebSignInState } | { ok: false; error: string }>
    signInState: () => Promise<{ ok: true; state: CodexWebSignInState } | { ok: false; error: string }>
    cancel: (accountId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    signOut: (accountId: string) => Promise<{ ok: true } | { ok: false; error: string }>
    paneOpen: (args: { sessionId: string; accountId: string; bounds: { x: number; y: number; width: number; height: number } }) => Promise<{ ok: boolean; error?: string }>
  }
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
    /** What the Canvas button of each tab asked about shows, in one answer: the canvases it
     *  owns with what is owed on each, and the ownerless ones it may resume. The open tabs
     *  are the ones on screen. */
    totals: (args: { sessionIds: string[]; openTileSessionIds?: string[] }) => Promise<CanvasTotalsAnswer>
    /** The user deletes a canvas and its files. The only destructive canvas
     *  call, and OWNER-GUARDED since M4: `sessionId` says who is asking, and a
     *  canvas a live other session owns — or somebody else's signed-off one —
     *  is refused with a reason. */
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
    /** The decision is REQUIRED: the user's word is version-level, and a submit
     *  that carried none is what produced rounds nobody could close. */
    reviewSubmit: (args: { sessionId: string; reviewId: string; sketches: CanvasSketchExport[]; decision: 'approve' | 'reject' }) => Promise<CanvasReviewState>
    /** The zero-note verdict on a version (plain Approve / Reject / Dismiss).
     *  An approve or reject also settles that artefact's earlier rounds; an
     *  approve auto-completes when nothing else is owed. */
    versionVerdict: (args: { sessionId: string; versionId?: string; state: 'approved' | 'rejected' | 'dismissed'; note?: string }) => Promise<CanvasState | { error: string }>
    /** #580: the chat line that tells the agent a verdict/review was filed. Queued while the agent's turn is open. */
    agentMarker: (args: { sessionId: string; canvasId: string; line: string; ref?: { reviewId: string } | { versionId: string; verdict: 'approved' } }) => Promise<{ delivery: 'sent' | 'queued' | 'unwired' | 'refused'; reason?: string }>
    /** WP2 PR 4 (P4.1): a queued marker the submit primitive could not deliver,
     *  or a Claude Code marker main dropped untyped, for the review it belongs
     *  to. */
    onAgentMarkerUndelivered: (cb: (e: CanvasMarkerUndelivered) => void) => () => void
    /** #880: the session's canvas note waits for its running turn; `over`, it no longer does. */
    onAgentMarkerWaiting: (cb: (word: { sessionId: string; line: string; canvasId?: string; over: boolean }) => void) => () => void
    /** 2.1.3-beta.31 (RC2): the session's canvas decisions that
     *  have not reached its agent; Send again; Dismiss after Copy; and the
     *  push after a change of that session's decisions. */
    decisionNotices: (args: { sessionId: string }) => Promise<unknown>
    decisionSendAgain: (args: { sessionId: string; key: string }) => Promise<{ sent: boolean }>
    decisionDismiss: (args: { sessionId: string; key: string }) => Promise<{ dismissed: boolean }>
    onDecisionNoticesChanged: (cb: (e: { sessionId: string }) => void) => () => void
    /** Fix round 1: closed tabs' ENDED decisions on this
     *  project's canvases, for the canvas front page (Copy, Dismiss). */
    closedDecisionNotices: (args: { sessionId: string }) => Promise<unknown>
    /** Main asks to read (probe) or type a canvas marker at a Claude Code
     *  session's prompt; typed only at its ready, empty prompt. */
    onClaudeMarkerAsk: (cb: (e: ClaudeMarkerAsk) => void) => () => void
    /** The reply to one onClaudeMarkerAsk request. */
    answerClaudeMarker: (answer: ClaudeMarkerAnswer) => void
    /** WP2 PR 4 (P4.1): whether this session's launch carried the canvas and
     *  vision skills' guidance with the tools, for the canvas page's one line. */
    sessionGuidance: (args: { sessionId: string }) => Promise<CanvasSessionGuidance | null>
    /** C1: reopen a version for review; later ready versions become withdrawn.
     *  Wakes no ROUND — settled stays settled. */
    versionReopen: (args: { sessionId: string; versionId: string }) => Promise<CanvasState | { error: string }>
    /** The user puts a closed note back in play. With `reviewReopen`, one of the
     *  only two writes that may revive a settled round. */
    annotationReopen: (args: { sessionId: string; annotationId: string }) => Promise<CanvasReviewState>
    /** The user puts a whole settled ROUND back in play. Names the canvas it was
     *  composed against — review ids are ordinals within the active canvas. */
    reviewReopen: (args: { sessionId: string; canvasId: string; reviewId: string }) => Promise<CanvasReviewState>
    /** The user has these addressed notes on screen. The only input to the agent
     *  close-out barrier that no MCP tool can produce — renderer-only by design. */
    reviewMarkSeen: (args: { sessionId: string; canvasId: string; annotationIds: string[] }) => Promise<{ state: CanvasReviewState; seen: string[] }>
    /** Persist the half-written note (W14) — text, decision, target, pasted
     *  images and the sketch scene. Owner-scoped; no MCP path reaches it. */
    composerDraftSet: (args: { sessionId: string; canvasId: string; draft: ComposerDraftInput }) => Promise<CanvasReviewState>
    /** Drop it: the round was submitted, or the user emptied the composer. */
    composerDraftClear: (args: { sessionId: string; canvasId: string }) => Promise<CanvasReviewState>
    /** Sign the subject off (#476). Refused (`ok:false` + reason) while
     *  anything is owed either way; the pane then falls back to its front page. */
    complete: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    /** Force-close what is owed, then sign off (W3) — so Mark complete is never
     *  dead. USER-only: `canvas_complete` (the agent's mouth) keeps every refusal. */
    completeForce: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    /** What that force would close, so the armed confirm can name it. `null`
     *  when the review store could not be read, or for a session that does not
     *  own the canvas — never zeroes. */
    describeForceClosures: (args: { sessionId: string; canvasId: string }) => Promise<ForceClosures | null>
    /** The one-click undo: clear a canvas's completed stamp. */
    completeReopen: (args: { sessionId: string; canvasId: string }) => Promise<{ ok: boolean; reason?: string; state?: CanvasState }>
    onReviewChanged: (cb: (e: CanvasReviewChangedEvent) => void) => () => void
    /** TESTING MODE (M3) — a note is a locked evidence record.
     *  Screenshot the framed page and hold it, with the state stamp and the
     *  trail slice taken at the same instant, until a note locks it. The rect is
     *  clamped in main against the window's content box; the refusal is one word
     *  from a closed set. */
    evidenceCapture: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      rect: Rect
      stamp: EvidenceStateStamp
      trail: TrailEntry[]
    }) => Promise<EvidenceCaptureResult>
    /** The user cancelled the note: the pending capture is thrown away. */
    evidenceDiscard: (args: { sessionId: string; canvasId: string; evidenceId: string }) => Promise<{ ok: boolean }>
    /** Read back one image this canvas RECORDS — a note's evidence shot, a
     *  pasted image, a sketch export, a composer image. The path must be one on
     *  the record; anything else answers null. Owner session, or one in the same
     *  project (the Library opens memorialised packs). */
    evidenceRead: (args: { sessionId: string; canvasId: string; path: string }) => Promise<{ dataUrl: string } | null>
    /** Name the test pack (the inline rename in the Testing header). `null`
     *  clears it back to the generated default. Owner-only; a refused rename
     *  answers with the state main kept, so the header snaps back to the truth. */
    setPackName: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      name: string | null
    }) => Promise<CanvasState | null>
    /** A full-document navigation inside the canvas frame, for the action trail.
     *  The session is resolved in main from the canvas record — never from the
     *  page. */
    onFrameNavigated: (cb: (e: { sessionId: string; canvasId: string; route: string }) => void) => () => void
  }
  update: {
    /** 2.1.3-beta.36: available, none or failed with a reason (shared/update-check). */
    check: () => Promise<import('../shared/update-check').UpdateCheckResult>
    getVersion: () => Promise<string>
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
    onServerConnected: (callback: (connected: boolean) => void) => () => void
  }
  /** 2.1.3-beta.45: what the one short setup asks of main (ipc/first-setup-handlers.ts). */
  firstSetup: {
    runInstaller: (request: import('../shared/first-setup').AssistantRunRequest) => Promise<import('../shared/first-setup').AssistantRunStart>
    stopRun: () => Promise<void>
    onRunLine: (callback: (data: { providerId: ProviderId; line: string }) => void) => () => void
    onRunEnded: (callback: (data: { providerId: ProviderId; outcome: import('../shared/first-setup').AssistantRunOutcome }) => void) => () => void
    signIn: (providerId: ProviderId) => Promise<import('../shared/providers').AccountsResult<{ signIn: import('../shared/first-setup').FirstSignInAnswer }>>
    cancelSignIn: (providerId: ProviderId) => Promise<import('../shared/providers').AccountsResult>
    onSignInLine: (callback: (data: { providerId: ProviderId; line: string }) => void) => () => void
    folder: () => Promise<import('../shared/first-setup').FirstSetupFolder>
    /** null when the dialog was closed with nothing chosen. */
    chooseFolder: () => Promise<string | null>
    /** `restart` true: the app ends and starts again, and moves to the folder. */
    useFolder: (dir: string) => Promise<import('../shared/first-setup').FolderChoiceAnswer>
    computerName: () => Promise<string>
    folderThere: (dir: string) => Promise<boolean>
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
    summary: () => Promise<import('../shared/pictures').PicturesSummaryAnswer>
    /** Removes the app's own pictures in that folder, on the user's press only. */
    clear: () => Promise<import('../shared/pictures').PicturesClearResult>
  }
  webview: {
    /** HEAD probe (CORS-bypass) — used by the activation poller. */
    check: (url: string) => Promise<{ reachable: boolean; status?: number }>
    /** Create a per-session WebContentsView and attach it at the given bounds. */
    open: (sessionId: string, url: string, bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>
    /** Detach + destroy the session's view. */
    close: (sessionId: string) => Promise<boolean>
    /** Session closed for good: destroy the view AND wipe its browser profile. */
    forget: (sessionId: string) => Promise<boolean>
    /** Re-position on resize/scroll. */
    setBounds: (sessionId: string, bounds: { x: number; y: number; width: number; height: number }) => Promise<void>
    /** Attach/detach without destroying — used to hide on session switch. */
    setVisible: (sessionId: string, visible: boolean) => Promise<void>
    /** Force-reload bypassing cache. */
    reload: (sessionId: string) => Promise<void>
    /** Capture as PNG dataURL — used by the freeze flow. */
    capture: (sessionId: string) => Promise<string | null>
    navBack: (sessionId: string) => Promise<void>
    navForward: (sessionId: string) => Promise<void>
    goHome: (sessionId: string) => Promise<void>
    /** Load an http/https URL in the session's EXISTING view (the address bar, favourites, home).
     *  Resolves false when there is no view yet -- the pane then opens one instead. */
    navigate: (sessionId: string, url: string) => Promise<boolean>
    /** Hand an http/https URL to the OS default browser. Main re-validates and passes only the normalised href. */
    openExternal: (url: string) => Promise<boolean>
    /** Emergency: destroy every WebContentsView. Used by the global Esc / "Close webview" pill. */
    closeAll: () => Promise<boolean>
    /** Ask this computer's key store before a page is shown; answers how the door stands for it (KeyStoreState). */
    askKeyStore: (page: KeptPage) => Promise<KeyStoreState>
    /**
     * Subscribe to "user pressed Esc inside a WebContentsView". Without
     * this, key events go to the embedded webContents and never reach
     * the App-level Esc handler — so a stuck/oversized view couldn't
     * be dismissed by keyboard. Returns an unsubscribe fn.
     */
    onEscapePressed: (handler: (sessionId: string) => void) => () => void
    /** Subscribe to navigation state from the session's view: the page it is
     *  actually on, its title, whether back/forward are possible, loading. */
    onNavigated: (handler: (state: WebviewNavState) => void) => () => void
    /** Subscribe to an AGENT PUSH: the agent asked to show the user a page in
     *  this in-app browser (the open_in_app_browser MCP tool). Carries
     *  { sessionId, url }; the store records it as pending and raises the
     *  Browser-tool pill. It NEVER navigates on its own. Returns an unsubscribe fn. */
    onAgentPush: (handler: (payload: { sessionId: string; url: string }) => void) => () => void
  }
  session: {
    save: (state: unknown) => Promise<boolean>
    load: () => Promise<unknown | null>
    clear: () => Promise<boolean>
    hasSaved: () => Promise<boolean>
    offerStanding: () => Promise<unknown>
    gracefulExit: () => Promise<boolean>
  }
  notes: {
    list: () => Promise<Array<{ id: string; label: string; color: string; configId?: string; createdAt: number }>>
    load: (id: string) => Promise<string | null>
    save: (id: string, label: string, content: string, color: string, configId?: string) => Promise<boolean>
    delete: (id: string) => Promise<boolean>
    reorder: (ids: string[]) => Promise<boolean>
  }
  shell: {
    openExternal: (url: string) => Promise<void>
    /** A link clicked in a terminal (MACU42 pull request 1): the address and the
     *  terminal's id, nothing else. Main decides (http and https only; an address
     *  of this computer printed on another machine opens nothing). */
    openTerminalLink: (url: string, sessionId: string) => Promise<import('../shared/terminal-link').TerminalLinkAnswer>
  }
  /** WP2: the provider-neutral Accounts surface. Opaque ids in, views out;
   *  an API key goes only through sendSecret, one way, bound to a handle. */
  providerAccounts: {
    snapshot: () => Promise<AccountsSnapshot | null>
    onChanged: (cb: (snapshot: AccountsSnapshot) => void) => () => void
    discover: (providerId: ProviderId) => Promise<AccountsResult<{ installation: ProviderInstallationView; pathHint?: PathHintView }>>
    installRecipes: (providerId: ProviderId) => Promise<InstallRecipeView[] | AccountsResult>
    /** Add it to PATH for me: main appends the provider's own install folder, which it computes. */
    addToPath: (providerId: ProviderId) => Promise<AccountsResult<{ added: 'added' | 'already'; installation: ProviderInstallationView; pathHint?: PathHintView }>>
    setEnabled: (providerId: ProviderId, enabled: boolean) => Promise<AccountsResult>
    beginSetup: (req: BeginSetupRequest) => Promise<AccountsResult<{ accountId: string }>>
    issueSecretHandle: (accountId: string) => Promise<AccountsResult<{ handle: string }>>
    sendSecret: (deposit: SecretDeposit) => void
    signIn: (req: SignInRequest) => Promise<AccountsResult<{ state: KnownAuthState }>>
    /** Sign an existing managed account in again, in its own realm. */
    signInAgain: (req: SignInAgainRequest) => Promise<AccountsResult<SignInAgainResult>>
    onSignInOutput: (cb: (event: SignInOutputEvent) => void) => () => void
    cancelSignIn: (accountId: string) => Promise<AccountsResult>
    completeSetup: (req: CompleteSetupRequest) => Promise<AccountsResult<{ accountId: string }>>
    abandonSetup: (accountId: string) => Promise<AccountsResult>
    refreshStatus: (accountId: string) => Promise<AccountsResult<{ state: KnownAuthState }>>
    logout: (req: LogoutRequest) => Promise<AccountsResult<{ state: KnownAuthState }>>
    setLifecycle: (req: SetLifecycleRequest) => Promise<AccountsResult>
    setDefault: (accountId: string) => Promise<AccountsResult>
    updateIdentity: (req: UpdateIdentityRequest) => Promise<AccountsResult>
    createGroup: (name: string) => Promise<AccountsResult<{ groupId: string }>>
    renameGroup: (groupId: string, name: string) => Promise<AccountsResult>
    deleteGroup: (groupId: string) => Promise<AccountsResult>
    linkIdentity: (accountId: string, identityId: string) => Promise<AccountsResult>
    unlinkIdentity: (accountId: string) => Promise<AccountsResult<{ identityId: string }>>
    /** Retired in 2.1.1-beta.3 (owner decision 2026-10-11): this computer's own
     *  sign-in of a provider is never taken in. Kept for its shape; main always
     *  answers 'unsupported', and no surface calls it. */
    adoptExternal: (providerId: ProviderId) => Promise<AccountsResult<{ accountId: string }>>
    /** Retired in 2.1.1-beta.3 (owner decision 2026-10-11): this computer's own
     *  sign-in of a provider is never taken in. Kept for its shape; main always
     *  answers 'unsupported', and no surface calls it. */
    probeExternal: (providerId: ProviderId) => Promise<AccountsResult<{ state: KnownAuthState }>>
    /** "This is still my account": clears a blocked account after a fresh check. */
    reconcileSignIn: (accountId: string) => Promise<AccountsResult<{ state: KnownAuthState }>>
    resolveConflict: (req: ResolveConflictRequest) => Promise<AccountsResult>
    setReviewerDefault: (req: SetReviewerDefaultRequest) => Promise<AccountsResult>
    setSettingsChoice: (req: SetSettingsChoiceRequest) => Promise<AccountsResult>
    /** Usage track MP3: each listed account's allowance view as it is ready,
     *  on a private per-call channel; nothing for a provider that is off.
     *  The stream starts no read: what it shows is what
     *  main holds, and an idle account is read by main's background check,
     *  or on the user's Refresh (accounts.refreshUsage, on one account whose
     *  reading is more than 6 hours old or says No reading since reset). */
    usageStream: (providerId: ProviderId, onResult: (view: ProviderAccountUsageView) => void) => Promise<ProviderUsageStreamResult>
    usageStreamStop: (providerId: ProviderId) => Promise<AccountsResult>
    usageOne: (accountId: string) => Promise<AccountsResult<{ usage: ProviderAccountUsageView }>>
  }
  github: GitHubBridge
  hooks: HooksBridge
  codexReview: {
    getUsage: (sessionId: string) => Promise<import('../shared/types').CodexReviewUsageRecord | null>
    onUsageUpdated: (callback: (payload: { sessionId: string; record: import('../shared/types').CodexReviewUsageRecord }) => void) => () => void
  }
  /** GUI-subsystem executables (#379). See shared/gui-exe.ts. */
  exe: {
    probe: (req: { command: string; cwd?: string }) => Promise<import('../shared/gui-exe').ExeProbeResult>
    runCaptured: (req: { command: string; cwd?: string }) => Promise<import('../shared/gui-exe').CapturedRunStart>
    /** Stop capturing; the program keeps running. */
    releaseRun: (runId: string) => Promise<boolean>
    /** Force-stop the program. */
    cancelRun: (runId: string) => Promise<boolean>
    onRunData: (callback: (chunk: import('../shared/gui-exe').CapturedRunChunk) => void) => () => void
    onRunExit: (callback: (exit: import('../shared/gui-exe').CapturedRunExit) => void) => () => void
  }
  channels: {
    send: (req: unknown) => Promise<unknown>
    retract: (p: unknown) => Promise<unknown>
    forceTier: (p: unknown) => Promise<unknown>
    ruleCRUD: (p: unknown) => Promise<unknown>
    standingApprovalCRUD: (p: unknown) => Promise<unknown>
    capabilityDiagnostics: () => Promise<unknown>
    introDismissed: () => Promise<unknown>
    killSwitch: (p: unknown) => Promise<unknown>
    onLedgerEvent: (cb: (r: unknown) => void) => () => void
    rendererReady: () => Promise<unknown>
    onAttention: (cb: (p: { sessionId: string; needsAttention: boolean; question?: boolean }) => void) => () => void
  }
  setup: {
    isComplete: () => Promise<boolean>
    getDefaultDataDir: () => Promise<string>
    selectDataDir: () => Promise<string | null>
    /** true once saved, and only then. Not saved: false, or null when the
     *  reason is that the settings file did not read
     *  (shared/setup-folder-save.ts). Neither reads as true. */
    setDataDir: (dir: string) => Promise<import('../shared/setup-folder-save').FolderSaveAnswer>
    getDataDir: () => Promise<string>
    getResourcesDir: () => Promise<string>
    selectResourcesDir: () => Promise<string | null>
    /** As setDataDir. */
    setResourcesDir: (dir: string) => Promise<import('../shared/setup-folder-save').FolderSaveAnswer>
    isCliReady: () => Promise<boolean>
    probeCli: () => Promise<{ installed: boolean; path?: string; probe: string; pathHint?: PathHintView }>
    /** null: closed, or asked for again, before it started (nothing started). */
    spawnCliSetup: (cols: number, rows: number) => Promise<string | import('../shared/providers').ProviderLaunchRefused | null>
    killCliSetup: () => Promise<boolean>
  }
  insights: {
    /** `provider` (WP2 PR 4, P4.7): the assistant the run reports on; absent means Claude Code.
     *  A Codex run names its Codex account in `profileId`, and `acknowledgeRealmOnly` is that
     *  run's own confirmation for exactly that account (mockup D12). A request main does not
     *  take is answered `{ rejected }` (not the app window, or not a request it reads). */
    run: (opts?: { profileId?: string; provider?: ProviderId; acknowledgeRealmOnly?: true }) => Promise<string | import('../shared/providers').ProviderLaunchRefused | import('../shared/types').CloudAgentRequestRejected>
    runAll: (opts?: { profileIds?: string[] }) => Promise<string | import('../shared/providers').ProviderLaunchRefused | import('../shared/types').CloudAgentRequestRejected>
    getCatalogue: () => Promise<import('../shared/types').InsightsCatalogue>
    getReport: (runId: string) => Promise<string | null>
    getKpis: (runId: string) => Promise<import('../shared/types').KpiData | null>
    getLatest: () => Promise<import('../shared/types').InsightsRun | null>
    isRunning: () => Promise<boolean>
    onStatusChanged: (callback: (run: unknown) => void) => () => void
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
     *  provider's own fields (CloudAgentDispatchParams). */
    dispatch: (agent: import('../shared/types').CloudAgentDispatchParams) => Promise<import('../shared/types').CloudAgent | import('../shared/providers').ProviderLaunchRefused | import('../shared/types').CloudAgentRequestRejected>
    cancel: (id: string) => Promise<boolean>
    /** #371: `ok:false` means the agent is STILL on disk — do not drop the row. */
    remove: (id: string) => Promise<{ ok: true; removed: boolean } | { ok: false; error: string }>
    /** `opts` (P4.5): this one retry may use the agent's unverified sign-in. */
    retry: (id: string, opts?: import('../shared/types').CloudAgentRetryOptions) => Promise<import('../shared/types').CloudAgent | null | import('../shared/providers').ProviderLaunchRefused | import('../shared/types').CloudAgentRequestRejected>
    /** Earlier agents: the agents saved before cloud agents was retired, as rows, newest first. */
    list: () => Promise<import('../shared/types').EarlierAgentRow[]>
    /** One saved agent's output, exactly as it was saved; '' when there is none. */
    getOutput: (id: string) => Promise<string>
    /** #371: `ok:false` means nothing was cleared — do not filter the list. */
    clearCompleted: () => Promise<{ ok: true; removed: number } | { ok: false; error: string }>
    onStatusChanged: (callback: (agent: import('../shared/types').CloudAgent) => void) => () => void
    onOutputChunk: (callback: (data: { id: string; chunk: string }) => void) => () => void
  }
  serviceStatus: {
    get: () => Promise<unknown>
    onUpdate: (callback: (data: unknown) => void) => () => void
  }
  serviceHealth: {
    get: () => Promise<import('../shared/service-health').DiagnosticsSnapshot>
    restart: (serviceId: string) => Promise<{ ok: boolean; reason?: string }>
    onUpdate: (callback: (snap: import('../shared/service-health').DiagnosticsSnapshot) => void) => () => void
    /** 2.1.3-beta.32: the helpers' reports; `true` while the
     *  Services overlay is open. `wait` false: the figures held now, at once. */
    helpers: (watching?: boolean, wait?: boolean) => Promise<import('../shared/service-health').HelperHealthSnapshot>
    /** 2.1.3-beta.36 (lane SVB): the app's own usage, one read. */
    appUsage: () => Promise<import('../shared/service-health').AppUsage>
    /** 2.1.3-beta.36 (lane SVB): one machine's usage (its key), one read. */
    machineUsage: (machine: string) => Promise<import('../shared/service-health').MachineUsage>
  }
  /** The Machines page: This computer's session helper and the terminals it holds. */
  machines: {
    status: () => Promise<import('../shared/machines').MachineStatus>
    runSelfTest: () => Promise<import('../shared/machines').SelfTestResult>
    endSession: (id: string) => Promise<import('../shared/machines').MachineActionResult>
    reattach: (id: string) => Promise<import('../shared/machines').MachineActionResult>
    /** 2.1.3-beta.32 (plan D55): This computer's tools reading, by a call of its own. Only a
     *  boolean crosses: `refresh` reads again; otherwise main answers from memory while its reading is under
     *  60 seconds old. */
    tools: (refresh?: boolean) => Promise<import('../shared/machines').ThisComputerToolsAnswer>
    /** 2.1.3-beta.17: Linux machines for remote sessions through the session helper. */
    remote: {
      state: () => Promise<import('../shared/remote-machines').RemoteMachinesState>
      prepare: (configId: string) => Promise<import('../shared/remote-machines').RemoteConsent>
      add: (token: string) => Promise<import('../shared/remote-machines').RemoteActionResult>
      check: (did: string) => Promise<import('../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.34 (lane MB): the Memory page's reading of the machine, through its session helper. */
      memory: (did: string) => Promise<import('../shared/memory-map').RemoteMemoryAnswer>
      /** 2.1.3-beta.20 section 3.1.8: Remove signs out the accounts signed in there first; `forget` (a machine that does not answer) only forgets it. */
      remove: (did: string, opts?: import('../shared/remote-machines').RemoteRemoveOptions) => Promise<import('../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.19 section 1.2: the sessions the helper keeps, End of one on a card, End of a tab's own. */
      sessions: () => Promise<import('../shared/remote-machines').RemoteSessionsState>
      endSession: (did: string, sid: string) => Promise<import('../shared/remote-machines').RemoteActionResult>
      endTab: (sessionId: string, did?: string) => Promise<import('../shared/remote-machines').RemoteActionResult>
      /** The tab's next Restart ends its CLI on its machine and launches it again on its conversation (refused, with why, for a tab that runs none there). */
      restartProgram: (sessionId: string, mark?: false) => Promise<import('../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.20 section 3 (Sign in on this machine): each machine's accounts as its last read found them (no exec). */
      accounts: () => Promise<import('../shared/host-accounts').HostAccountsState>
      /** Sign out of one account on one machine (Q5: the machine's own sign-in only with confirmMachineOwn). */
      accountSignOut: (req: import('../shared/host-accounts').HostSignOutRequest) => Promise<import('../shared/host-accounts').HostSignOutResult>
      /** A machine's accounts after each read (Check, start-up, a sign-in tab's end, a launch, a sign-out). */
      onAccountsChanged: (cb: (m: import('../shared/host-accounts').HostMachineAccounts) => void) => () => void
      /** A helper tab's account notice: it started nothing for its account, or a sign-in tab ended. */
      onAccountNotice: (cb: (n: import('../shared/host-accounts').HostAccountNotice) => void) => () => void
      /** 2.1.3-beta.32 (lane L15): a tab's session helper update (Updating helper; done, so the tab starts again; failed). */
      onHelperUpdate: (cb: (n: import('../shared/helper-update').HelperUpdateNotice) => void) => () => void
      /** Round 2 (R1): Adopt, the user's own choice: folders that read as another install's, for this computer's accounts, made this computer's again. */
      accountsAdopt: (req: import('../shared/host-accounts').HostAdoptRequest) => Promise<import('../shared/host-accounts').HostAdoptResult>
      /** 2.1.3-beta.26: a key passphrase or a password the session helper's ssh asks the user for. */
      onSignInAsk: (cb: (a: import('../shared/remote-sign-in').RemoteSignInAsk) => void) => () => void
      /** The user's answer to one question (null: Cancel); answered once. */
      signInAnswer: (a: import('../shared/remote-sign-in').RemoteSignInAnswer) => Promise<boolean>
      /** 2.1.3-beta.32 (plan D38, D40): Add by the machine itself, step one. A read-only look:
       *  its system, its own name, or the machine already added; then Add takes the question's token. */
      connect: (req: import('../shared/remote-machines').RemoteConnectRequest) => Promise<import('../shared/remote-machines').RemoteConnectAnswer>
      /** 2.1.3-beta.32 (step L5.5): Browse for the Add panel's key file: the path picked, or null. The
       *  app never opens or reads the file. */
      pickKeyFile: () => Promise<string | null>
      /** 2.1.3-beta.32 (plan D39): rename in place; '' returns to the host's own name. */
      rename: (did: string, name: string) => Promise<import('../shared/remote-machines').RemoteActionResult>
      /** 2.1.3-beta.39 (containers under machines): save one container's entry on its machine. */
      saveContainer: (req: import('../shared/container-save').ContainerSave) => Promise<import('../shared/remote-machines').RemoteActionResult>
    }
  }
  /** 2.1.3-beta.38 (the upgrade migration): the update flow's machines page; machines are added by machines.remote.prepare/add. */
  upgradeMove: {
    plan: () => Promise<import('../shared/upgrade/move-types').UpgradeMovePlan>
    answer: (req: import('../shared/upgrade/move-types').UpgradeMoveRequest) => Promise<import('../shared/upgrade/move-types').UpgradeMoveResult>
  }
  cli: {
    /** true: found; false: asked and not there; null: could not tell (the
     *  PowerShell profile gave no answer and a retry is still to come, or the
     *  login shell gave none), which is not a not-found: keep what is shown and
     *  ask again. */
    check: () => Promise<boolean | null>
    path: () => Promise<string | null>
    version: () => Promise<string | null | import('../shared/providers').ProviderLaunchRefused>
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
    cancel: (args: { sessionId: string; question: string }) => Promise<boolean>
    /** Main's one-line notices for the dock: characters removed, or a question not delivered. */
    onNotice: (cb: (notice: AskConductorNotice) => void) => () => void
    /** 2.1.3-beta.34: the window's newest app state for Ask Conductor's
     *  read-only app_state tool (shared/ask-app-state.ts); true when main kept it. */
    publishState: (state: import('../shared/ask-app-state').AskAppState) => Promise<boolean>
  }
  /** 2.1.3-beta.45 (GUIDE45): a question about the app, answered where it was
   *  asked: one at a time, nothing kept (main ask-conductor/answer.ts). */
  ask: {
    answer: (question: string) => Promise<import('../shared/ask-answer').AskAnswer>
    /** Ends the question being answered, with everything it started. */
    cancel: () => Promise<boolean>
  }
  tokenomics: {
    summary: (filter?: import('../shared/types').TkSummaryFilter) => Promise<import('../shared/types').TkSummary | null>
    sessions: (query?: import('../shared/types').TkSessionsQuery) => Promise<import('../shared/types').TkSessionsPage>
    sessionDetail: (sessionId: string) => Promise<import('../shared/types').TkSessionDetail | null>
    indexStatus: () => Promise<import('../shared/types').TkIndexStatus>
    /** Usage track MP9: the providers and accounts the stored usage has, less
     *  the accounts Settings leaves out; `includeExcluded` lists those too. */
    accounts: (opts?: { includeExcluded?: boolean }) => Promise<import('../shared/types').TkAccountPresent[]>
    /** 2.1.3-beta.4: read every transcript again from its first byte. */
    rescan: () => Promise<import('../shared/types').TkRescanResult>
    /** 2.1.3-beta.39: the page is on screen (true) or is not (false). */
    setOnScreen: (onScreen: boolean) => Promise<void>
    onIndexStatus: (cb: (s: import('../shared/types').TkIndexStatus) => void) => () => void
    onIndexProgress: (cb: (p: import('../shared/types').TkIndexProgress) => void) => () => void
    onIndexComplete: (cb: (c: import('../shared/types').TkIndexCompleteEvent) => void) => () => void
  }
  memory: {
    scan: () => Promise<import('../shared/types').MemoryScanResult>
    read: (filePath: string) => Promise<string>
    delete: (filePath: string) => Promise<void>
    /** 2.1.3-beta.34 (lane MB): the Memory page's reading of this computer; Open and Reveal of a path it listed. */
    map: () => Promise<import('../shared/memory-map').LocalMemoryAnswer>
    open: (filePath: string) => Promise<boolean>
    reveal: (filePath: string) => Promise<boolean>
  }
}

interface HooksBridge {
  toggle: (enabled: boolean) => Promise<HooksGatewayStatus>
  heard: (sessionId: string) => Promise<boolean>
  getStatus: () => Promise<HooksGatewayStatus>
  onEvent: (cb: (e: HookEventSignal) => void) => () => void
  onStatus: (cb: (s: HooksGatewayStatus) => void) => () => void
}

// GitHub sidebar bridge — see Phase A-H plan. 'GitHubBridge' is declared
// inline here so preload doesn't need to pull types from src/shared at
// compile time; the renderer-facing d.ts in src/renderer/types/electron.d.ts
// redeclares this shape with precise return types sourced from
// shared/github-types.ts.
interface GitHubBridge {
  // `{ config, readFailed }`: the config (null when there is none) and whether
  // github-config.json is there but did not read.
  getConfig: () => Promise<unknown>
  // The settings only; main takes no account and no schema version from it.
  updateConfig: (patch: unknown) => Promise<unknown>
  addPat: (input: {
    kind: 'pat-classic' | 'pat-fine-grained'
    label: string
    rawToken: string
    allowedRepos?: string[]
  }) => Promise<{ ok: boolean; id?: string; error?: string }>
  adoptGhCli: (username: string) => Promise<{ ok: boolean; id?: string; error?: string }>
  // The three edits below answer { ok: false, error } when github-config.json
  // could not be read: nothing was changed, and `error` says so.
  removeProfile: (id: string) => Promise<{ ok: boolean; error?: string }>
  renameProfile: (id: string, label: string) => Promise<{ ok: boolean; error?: string }>
  updateProfile: (id: string, patch: unknown) => Promise<{ ok: boolean; error?: string }>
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
  oauthPoll: (flowId: string) => Promise<{ ok: boolean; profileId?: string; error?: string }>
  oauthCancel: (flowId: string) => Promise<{ ok: boolean }>
  reauthProfile: (profileId: string) => Promise<import('../shared/github-types').ReauthResult>
  ghcliDetect: () => Promise<{ ok: boolean; users: string[] }>
  repoDetect: (cwd: string, sessionId: string) => Promise<{ ok: boolean; slug: string | null; notRead?: boolean }>
  updateSessionConfig: (
    sessionId: string,
    patch: unknown,
  ) => Promise<{ ok: boolean; error?: string }>
  getLocalGit: (cwd: string, sessionId: string) => Promise<{ ok: boolean; state: unknown; notRead?: boolean }>
  syncNow: (sessionId: string) => Promise<{ ok: boolean }>
  syncFocusedNow: () => Promise<{ ok: boolean }>
  syncPause: () => Promise<{ ok: boolean }>
  syncResume: () => Promise<{ ok: boolean }>
  notifyFocusChanged: (sessionId: string | null) => void
  getData: (slug: string) => Promise<{ ok: boolean; data: unknown }>
  getSessionContext: (sessionId: string) => Promise<{ ok: boolean; data: unknown }>
  onDataUpdate: (cb: (p: { slug: string; data: unknown }) => void) => () => void
  onSyncStateUpdate: (
    cb: (p: {
      slug: string
      state: 'syncing' | 'synced' | 'rate-limited' | 'error' | 'idle'
      at: number
      nextResetAt?: number
    }) => void,
  ) => () => void
  onNotificationsUpdate: (
    cb: (p: { profileId: string; items: unknown[] }) => void,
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
  getAiUsage: (force?: boolean) => Promise<unknown>
  onAiUsageUpdate: (cb: (payload: unknown) => void) => () => void
}

// The steps of a close or an update (2.1.3-beta.42, WAIT42 PR 5): listened to from the preload's own start, so a step main sent before the
// cover was drawn is not lost. Only the last one that parsed is kept; a step that does not parse is dropped here, as main never sends one.
// Nothing goes back: this side never sends on the channel.
let lastAppStep: AppStep | null = null
const appStepListeners = new Set<(step: AppStep) => void>()
// The splash (2.1.3-beta.42, WAIT42 PR 6): its end comes on the same channel as the step splash-gone, and is kept apart from the steps of a
// close or an update, so a cover opened later is never given it as its last word. It latches: once gone, it is gone for good in this page.
let splashIsGone = false
const splashGoneListeners = new Set<() => void>()
ipcRenderer.on(IPC.APP_STEP, (_event: unknown, raw: unknown) => {
  const step = appStepFrom(raw)
  if (step === null) return
  if (step.step === 'splash-gone') {
    if (splashIsGone) return
    splashIsGone = true
    for (const cb of [...splashGoneListeners]) {
      try { cb() } catch { /* as below */ }
    }
    splashGoneListeners.clear()
    return
  }
  lastAppStep = step
  for (const cb of [...appStepListeners]) {
    try { cb(step) } catch { /* a page's own bug never keeps another subscriber from the step */ }
  }
})

const electronAPI: ElectronAPI = {
  appIsDev: () => ipcRenderer.invoke(IPC.APP_IS_DEV),
  appHomeDir: () => ipcRenderer.invoke(IPC.APP_HOME_DIR),
  appReady: (restoring) => {
    // One boolean, one way: the splash reads it to end itself. Anything that is not a boolean is not sent.
    if (typeof restoring === 'boolean') ipcRenderer.send(IPC.APP_READY, restoring)
  },
  splash: {
    gone: () => splashIsGone,
    onGone: (cb) => {
      if (splashIsGone) {
        try { cb() } catch { /* a page's own bug stays its own */ }
        return () => undefined
      }
      splashGoneListeners.add(cb)
      return () => { splashGoneListeners.delete(cb) }
    },
  },
  steps: {
    on: (cb) => {
      appStepListeners.add(cb)
      if (lastAppStep !== null) {
        try { cb(lastAppStep) } catch { /* as above */ }
      }
      return () => { appStepListeners.delete(cb) }
    },
    forget: () => { lastAppStep = null },
  },
  agentTools: {
    inUse: () => ipcRenderer.invoke(IPC.AGENT_TOOLS_IN_USE),
  },
  config: {
    loadAll: () => ipcRenderer.invoke(IPC.CONFIG_LOAD_ALL),
    load: (key) => ipcRenderer.invoke(IPC.CONFIG_LOAD, key),
    save: (key, data) => ipcRenderer.invoke(IPC.CONFIG_SAVE, key, data),
    migrateFromLocalStorage: (data) => ipcRenderer.invoke(IPC.CONFIG_MIGRATE, data),
  },
  accountProfiles: {
    list: () => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_LIST),
    create: (name?: string) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_CREATE, { name }),
    rename: (id, name) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_RENAME, { id, name }),
    setActive: (id, active) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_SET_ACTIVE, { id, active }),
    delete: (id) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_DELETE, { id }),
    refreshIdentity: (id) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_REFRESH_IDENTITY, { id }),
    credentialStamp: (id) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_CREDENTIAL_STAMP, { id }),
    authInfo: (opts?: { quiet?: boolean }) => (opts?.quiet === true ? ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_AUTH_INFO, { quiet: true }) : ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_AUTH_INFO)),
    globalEmail: () => ipcRenderer.invoke(IPC.ACCOUNT_GLOBAL_EMAIL_GET),
    captureDetected: (sessionId: string, name?: string) => ipcRenderer.invoke(IPC.ACCOUNT_PROFILES_CAPTURE_DETECTED, { sessionId, name }),
    onAccountNewDetected: (cb: (data: { sessionId: string; profileId: string; email: string }) => void) =>
      onChannel(IPC.ACCOUNT_NEW_DETECTED, cb),
    managedLaunchReports: (profileId: string) => ipcRenderer.invoke(IPC.ACCOUNT_MANAGED_LAUNCH_REPORTS, profileId),
  },
  accountUsage: {
    fetchAll: () => ipcRenderer.invoke(IPC.ACCOUNT_USAGE_FETCH_ALL),
    // Streaming variant (plan P3): each account's usage arrives via `onResult` as
    // it resolves. A private per-call channel is subscribed before the invoke and
    // torn down when the stream completes, so overlapping calls never cross-talk.
    // MP8 round 2: the same end-of-stream rule as the Codex stream.
    fetchAllStream: async (onResult: (usage: import('../shared/usage-types').AccountUsage) => void): Promise<void> => {
      const channel = `accountUsage:result:${randomId()}`
      await streamOnChannel<import('../shared/usage-types').AccountUsage, unknown>(
        channel,
        () => ipcRenderer.invoke(IPC.ACCOUNT_USAGE_FETCH_ALL_STREAM, { channel }),
        onResult,
        (reply) => !!reply && typeof reply === 'object' && (reply as { ok?: unknown }).ok === true,
      )
    },
    fetchOne: (id: string) => ipcRenderer.invoke(IPC.ACCOUNT_USAGE_FETCH_ONE, { id }),
    knownLabels: () => ipcRenderer.invoke(IPC.ACCOUNT_USAGE_KNOWN_LABELS),
    lastKnown: () => ipcRenderer.invoke(IPC.ACCOUNT_USAGE_LAST_KNOWN),
  },
  accounts: {
    usageHistory: () => ipcRenderer.invoke(IPC.ACCOUNTS_USAGE_HISTORY),
    setThrowaway: (req) => ipcRenderer.invoke(IPC.ACCOUNTS_SET_THROWAWAY, req),
    sessions: (quiet?: boolean) => ipcRenderer.invoke(IPC.ACCOUNTS_SESSIONS, quiet),
    configAccounts: () => ipcRenderer.invoke(IPC.ACCOUNTS_CONFIG_ACCOUNTS),
    forgetConfigAccount: (req) => ipcRenderer.invoke(IPC.ACCOUNTS_CONFIG_ACCOUNT_FORGET, req),
    onConfigAccountsChanged: (cb) => onChannel(IPC.ACCOUNTS_CONFIG_ACCOUNTS_CHANGED, cb),
    refreshUsage: (req) => ipcRenderer.invoke(IPC.ACCOUNTS_USAGE_REFRESH, req),
    setupToken: {
      state: () => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_STATE),
      make: (accountId) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_MAKE, { accountId }),
      cancel: (accountId) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_CANCEL, { accountId }),
      remove: (accountId) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_DELETE, { accountId }),
      tick: (accountId, machineId, on) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_TICK, { accountId, machineId, on }),
      copy: (accountId) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_COPY, { accountId }),
      copyClose: (accountId) => ipcRenderer.invoke(IPC.ACCOUNTS_SETUP_TOKEN_COPY_CLOSE, { accountId }),
    },
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.send(IPC.WINDOW_MAXIMIZE),
    close: () => ipcRenderer.send(IPC.WINDOW_CLOSE),
    forceClose: () => ipcRenderer.send(IPC.WINDOW_FORCE_CLOSE),
    allowClose: () => ipcRenderer.send(IPC.WINDOW_ALLOW_CLOSE),
    cancelClose: () => ipcRenderer.send(IPC.WINDOW_CANCEL_CLOSE),
    isMaximized: () => ipcRenderer.invoke(IPC.WINDOW_IS_MAXIMIZED),
    settled: () => ipcRenderer.invoke(IPC.WINDOW_SETTLED),
    onMaximizedChanged: (callback) => onChannel(IPC.WINDOW_MAXIMIZED_CHANGED, callback),
    onCloseRequested: (callback) => {
      const handler = () => callback()
      ipcRenderer.on(IPC.WINDOW_CLOSE_REQUESTED, handler)
      return () => ipcRenderer.removeListener(IPC.WINDOW_CLOSE_REQUESTED, handler)
    }
  },
  dialog: {
    openFolder: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_FOLDER)
  },
  clipboard: {
    readText: () => ipcRenderer.invoke(IPC.CLIPBOARD_READ_TEXT),
    writeProgramCopy: (text: string) => ipcRenderer.invoke(IPC.CLIPBOARD_WRITE_PROGRAM_COPY, text)
  },
  paste: {
    imageKey: (press: PasteKeyPress) => ipcRenderer.invoke(IPC.PASTE_IMAGE_KEY, press),
  },
  // Deliberately no `load`: the renderer never needs a credential's VALUE --
  // main injects it into the shell's environment at spawn (ADR-018 security
  // notes). The plaintext read bridge had zero callers and was removed.
  credentials: {
    save: (configId, password) => ipcRenderer.invoke(IPC.CREDENTIALS_SAVE, configId, password),
    delete: (configId) => ipcRenderer.invoke(IPC.CREDENTIALS_DELETE, configId)
  },
  keyStore: {
    kind: () => ipcRenderer.invoke(IPC.KEY_STORE_KIND)
  },
  pty: {
    spawn: (sessionId, options) =>
      ipcRenderer.invoke(IPC.PTY_SPAWN, sessionId, options),
    write: (sessionId, data) =>
      ipcRenderer.send(IPC.PTY_WRITE, sessionId, data),
    submitPrompt: (args: { sessionId: string; text: string }, onWaiting?: (drop: (() => void) | null) => void) => invokeSubmit<PromptButtonResult>(IPC.PTY_SUBMIT_PROMPT, args, onWaiting),
    submitCommand: (args: { sessionId: string; command: CliBarCommand }, onWaiting?: () => void) => invokeSubmit<SubmitTextResult>(IPC.PTY_SUBMIT_COMMAND, args, onWaiting),
    resize: (sessionId, cols, rows, nudge) =>
      (nudge ? ipcRenderer.send(IPC.PTY_RESIZE, sessionId, cols, rows, true) : ipcRenderer.send(IPC.PTY_RESIZE, sessionId, cols, rows)),
    earlier: (sessionId, all) => ipcRenderer.send(IPC.PTY_EARLIER, sessionId, ...(all === true ? [true] : [])),
    onEarlier: (sessionId, callback) => onChannel(ptyEarlierChannel(sessionId), callback),
    kill: (sessionId, reason) => (reason === 'restart' || reason === 'stop' ? ipcRenderer.send(IPC.PTY_KILL, sessionId, reason) : ipcRenderer.send(IPC.PTY_KILL, sessionId)),
    tabsRestored: (tabs) => ipcRenderer.send(IPC.PTY_TABS_RESTORED, tabs),
    tabsComingBack: (sessionIds) => ipcRenderer.send(IPC.PTY_TABS_COMING_BACK, sessionIds),
    tabShown: (sessionId) => ipcRenderer.send(IPC.PTY_TAB_SHOWN, sessionId),
    onData: (sessionId, callback) => onChannel(ptyDataChannel(sessionId), callback),
    // Its second word names the start the exit ends, where that start named itself.
    onExit: (sessionId, callback) => {
      const channel = ptyExitChannel(sessionId)
      const handler = (_: unknown, exitCode: number, startMark?: string) => callback(exitCode, startMark)
      ipcRenderer.on(channel, handler)
      return () => ipcRenderer.removeListener(channel, handler)
    },
    onReplayAtHolderSize: (sessionId, callback) => onChannel(ptyReplayAtHolderSizeChannel(sessionId), callback),
    onPlanModeNote: (sessionId, callback) => onChannel(ptyPlanModeNoteChannel(sessionId), (why: unknown) => {
      if (typeof why === 'string' && (PLAN_MODE_WHYS as readonly string[]).includes(why)) callback(why as PlanModeWhy)
    }),
    onUsualPathNote: (sessionId, callback) => onChannel(ptyUsualPathNoteChannel(sessionId), (note: unknown) => {
      if (typeof note === 'string' && note.length > 0 && note.length <= REMOTE_ROUTE_NOTE_MAX) callback(note)
    }),
    onHeldTerminalLost: (callback) => onChannel(IPC.PTY_HELD_TERMINAL_LOST, (sessionId: unknown) => {
      if (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 200) callback(sessionId)
    }),
    onHeldLink: (callback) => onChannel(IPC.PTY_HELD_LINK, (raw: unknown) => {
      const word = readHeldLinkWord(raw)
      if (word) callback(word)
    }),
    onLinkRetry: (callback) => onChannel(IPC.PTY_LINK_RETRY, (raw: unknown) => {
      const word = readLinkRetryWord(raw)
      if (word) callback(word)
    }),
    onRemoteReach: (callback) => onChannel(IPC.REMOTE_REACH, (raw: unknown) => {
      const view = readReachView(raw)
      if (view) callback(view)
    }),
    readRemoteReach: async () => readReachView(await ipcRenderer.invoke(IPC.REMOTE_REACH_READ)) ?? { machines: [], waiting: [], taken: [], ended: [], notMade: [] },
    reconnectHeld: async (sessionId) => readHeldReconnectAnswer(await ipcRenderer.invoke(IPC.PTY_RECONNECT_HELD, sessionId)),
  },
  ptyIntegrity: {
    report: (report: import('../shared/service-health').PtyIntegrityReport) =>
      ipcRenderer.send(IPC.PTY_INTEGRITY_REPORT, report),
  },
  // 2.1.3-beta.34 (Restart session v2): the harnesses' update readings, and a restart's install step where the tab runs.
  programUpdate: {
    reading: (): Promise<import('../shared/program-update').ProgramUpdateReading | null> => ipcRenderer.invoke(IPC.PROGRAM_UPDATE_READING),
    run: (req: import('../shared/program-update').ProgramUpdateRequest): Promise<import('../shared/program-update').ProgramUpdateResult> => ipcRenderer.invoke(IPC.PROGRAM_UPDATE_RUN, req),
    onChanged: (cb: (r: import('../shared/program-update').ProgramUpdateReading) => void) => onChannel(IPC.PROGRAM_UPDATE_CHANGED, cb),
  },
  ssh: {
    runPostCommand: (sessionId: string) =>
      ipcRenderer.invoke(IPC.SSH_FLOW_RUN_POSTCOMMAND, sessionId),
    launchClaude: (sessionId: string) =>
      ipcRenderer.invoke(IPC.SSH_FLOW_LAUNCH_CLAUDE, sessionId),
    skip: (sessionId: string) =>
      ipcRenderer.invoke(IPC.SSH_FLOW_SKIP, sessionId),
    getState: (sessionId: string) =>
      ipcRenderer.invoke(IPC.SSH_FLOW_GET_STATE, sessionId),
    onFlowState: (sessionId: string, callback: (msg: { state: string; info?: string; kept?: { did: string }; nothing?: true; waits?: true; unreached?: true; clear?: true; resumed?: true; running?: true; anchored?: true; noReattach?: true; conversations?: boolean; copyFull?: true }) => void) =>
      onChannel(`${IPC.SSH_FLOW_STATE}:${sessionId}`, callback),
    onSessionInfo: (sessionId: string, callback: (msg: { tmuxPersistent?: boolean; remoteAccount?: string }) => void) =>
      onChannel(`${IPC.SSH_SESSION_INFO}:${sessionId}`, callback),
    endRemote: (target: string | { sessionId: string; configId?: string; restart?: true }) => ipcRenderer.invoke(IPC.SSH_END_REMOTE, target),
  },
  statusline: {
    onUpdate: (callback) => onChannel(IPC.STATUSLINE_UPDATE, callback),
  },
  effort: {
    onUpdate: (callback) => onChannel(IPC.HOOKS_EFFORT_UPDATE, callback),
  },
  watchdog: {
    getStates: () => ipcRenderer.invoke(IPC.WATCHDOG_GET_STATES),
    setChecks: (sessionId, checks) => ipcRenderer.invoke(IPC.WATCHDOG_SET_CHECKS, sessionId, checks),
    onUpdate: (callback) => onChannel<WatchdogPublicState>(IPC.WATCHDOG_STATE, callback),
  },
  registry: {
    get: () => ipcRenderer.invoke(IPC.REGISTRY_GET),
    onUpdate: (callback) => onChannel<ModelRegistry>(IPC.REGISTRY_UPDATE, callback),
  },
  sentinel: {
    getState: () => ipcRenderer.invoke(IPC.SENTINEL_GET_STATE),
    apply: (findingId: string) => ipcRenderer.invoke(IPC.SENTINEL_APPLY, findingId),
    revert: (findingId: string) => ipcRenderer.invoke(IPC.SENTINEL_REVERT, findingId),
    setStatus: (findingId: string, status: 'dismissed' | 'muted' | 'open') => ipcRenderer.invoke(IPC.SENTINEL_SET_STATUS, findingId, status),
    // 2.1.3-beta.36: one assistant by its id (a short string), else none.
    rerun: (harness?: SentinelProvider) => (typeof harness === 'string' && harness.length <= 32 ? ipcRenderer.invoke(IPC.SENTINEL_RERUN, harness) : ipcRenderer.invoke(IPC.SENTINEL_RERUN)),
    onUpdate: (callback) => onChannel<SentinelStateSnapshot>(IPC.SENTINEL_STATE_UPDATE, callback),
  },
  accountIdentity: {
    get: (sessionId) => ipcRenderer.invoke(IPC.ACCOUNT_IDENTITY_GET, { sessionId }),
    onUpdate: (callback) => onChannel<{ sessionId: string; email: string; colourKey: string }>(IPC.ACCOUNT_IDENTITY_UPDATE, callback),
  },
  log: {
    mark: (kind: WindowMarkKind, detail: number | string) => ipcRenderer.send(IPC.LOG_MARK, kind, detail),
  },
  debug: {
    openFolder: () => ipcRenderer.invoke(IPC.DEBUG_OPEN_FOLDER),
    accountLogFolders: () => ipcRenderer.invoke(IPC.DEBUG_ACCOUNT_LOG_FOLDERS),
    openAccountLogFolder: (args: { accountId: string; folder: AccountLogFolderKind }) => ipcRenderer.invoke(IPC.DEBUG_OPEN_ACCOUNT_LOG_FOLDER, args)
  },
  logsdb: {
    getResumeTarget: (sessionId: string) => ipcRenderer.invoke(IPC.LOGS_GET_RESUME_TARGET, sessionId),
  },
  // Logs v2 — first-run warned wipe of the OLD log artifacts.
  logsWipe: {
    detect: () => ipcRenderer.invoke(IPC.LOGS2_WIPE_DETECT),
    confirm: () => ipcRenderer.invoke(IPC.LOGS2_WIPE_CONFIRM),
  },
  // Logs v2 — the transcript-chat read surface (the conversation list, paged messages,
  // search, deletes, ingest status) + a live new-messages push.
  logs2: {
    conversationGroups: (args: { by: ConversationBy; retry?: boolean }) => ipcRenderer.invoke(IPC.LOGS2_CONVERSATION_GROUPS, args),
    conversations: (args: { by: ConversationBy; key: string; before?: ConversationPageBefore; limit: number }) =>
      ipcRenderer.invoke(IPC.LOGS2_CONVERSATIONS, args),
    resumeTarget: (args: { conversationId: number; text?: boolean }) => ipcRenderer.invoke(IPC.LOGS2_RESUME_TARGET, args),
    exportConversation: (args: ExportRequest) => ipcRenderer.invoke(IPC.LOGS2_EXPORT, args),
    renameConversation: (args: { conversationId: number; name: string }) => ipcRenderer.invoke(IPC.LOGS2_RENAME_CONVERSATION, args),
    openProjectFolder: (args: { conversationId: number }) => ipcRenderer.invoke(IPC.LOGS2_OPEN_PROJECT_FOLDER, args),
    outline: (args: { conversationId: number }) => ipcRenderer.invoke(IPC.LOGS2_OUTLINE, args),
    conversation: (args: { conversationId: number }) => ipcRenderer.invoke(IPC.LOGS2_CONVERSATION, args),
    conversationForSession: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.LOGS2_CONVERSATION_FOR_SESSION, args),
    readMessages: (args: {
      scope: { conversationId: number }
      anchor?: 'tail' | { runId: number; idx: number }
      dir?: 'older' | 'newer'
      limit?: number
    }) => ipcRenderer.invoke(IPC.LOGS2_READ_MESSAGES, args),
    search: (args: { query: string; limit?: number }) => ipcRenderer.invoke(IPC.LOGS2_SEARCH, args),
    deleteConversation: (args: { conversationId: number }) => ipcRenderer.invoke(IPC.LOGS2_DELETE_CONVERSATION, args),
    renameSession: (args: { sessionId: string; configLabel: string; customName?: string }) =>
      ipcRenderer.invoke(IPC.LOGS2_RENAME_SESSION, args),
    clearAll: () => ipcRenderer.invoke(IPC.LOGS2_CLEAR_ALL),
    ingestStatus: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.LOGS2_INGEST_STATUS, args),
    setFollow: (on: boolean) => ipcRenderer.invoke(IPC.LOGS2_FOLLOW, { on }),
    storage: () => ipcRenderer.invoke(IPC.LOGS2_STORAGE),
    reclaim: () => ipcRenderer.invoke(IPC.LOGS2_RECLAIM),
    onNewMessages: (cb: (e: LogsNewMessages) => void) => onChannel(IPC.LOGS2_NEW_MESSAGES, cb),
  },
  accountWeb: {
    status: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_STATUS, profileId),
    webStatus: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_WEB_STATUS, profileId),
    signIn: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SIGN_IN, profileId),
    signInState: () => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SIGN_IN_STATE),
    cancel: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_CANCEL, profileId),
    signOut: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SIGN_OUT, profileId),
    openArtifacts: (profileId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_OPEN_ARTIFACTS, profileId),
    // Only the two fields cross, whatever the caller adds.
    openSignInLink: (profileId, url) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK, { profileId, url }),
    openRegistrySignInLink: (accountId, url) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK, { accountId, url }),
    openLocalSignInLink: (profileId, url) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK, { profileId, url, local: true }),
    setAuthMethod: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SET_AUTH_METHOD, args),
    setAuthBrowser: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SET_AUTH_BROWSER, args),
    setSignInMode: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_SET_SIGN_IN_MODE, args),
    paneOpen: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_OPEN, args),
    paneClose: (sessionId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_CLOSE, sessionId),
    paneBounds: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_BOUNDS, args),
    paneVisible: (args) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_VISIBLE, args),
    paneReload: (sessionId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_RELOAD, sessionId),
    paneCapture: (sessionId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_CAPTURE, sessionId),
    paneGetState: (sessionId) => ipcRenderer.invoke(IPC.ACCOUNT_WEB_PANE_GET_STATE, sessionId),
    onPaneState: (cb: (state: AccountPaneStateView) => void) =>
      onChannel(IPC.ACCOUNT_WEB_PANE_STATE, cb),
    onPaneClosed: (cb: (e: { sessionId: string; reason?: string }) => void) =>
      onChannel(IPC.ACCOUNT_WEB_PANE_CLOSED, cb),
  },
  codexWeb: {
    status: (accountId) => ipcRenderer.invoke(IPC.CODEX_WEB_STATUS, accountId),
    signIn: (accountId) => ipcRenderer.invoke(IPC.CODEX_WEB_SIGN_IN, accountId),
    signInState: () => ipcRenderer.invoke(IPC.CODEX_WEB_SIGN_IN_STATE),
    cancel: (accountId) => ipcRenderer.invoke(IPC.CODEX_WEB_CANCEL, accountId),
    signOut: (accountId) => ipcRenderer.invoke(IPC.CODEX_WEB_SIGN_OUT, accountId),
    paneOpen: (args) => ipcRenderer.invoke(IPC.CODEX_WEB_PANE_OPEN, args),
  },
  // Agent Canvas — per-session review surface state + change push. Content
  // itself loads straight into the canvas iframe over ccc-ux://, not IPC.
  canvas: {
    getState: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.CANVAS_GET_STATE, args),
    render: (args: { sessionId: string; source: CanvasRenderSource }) => ipcRenderer.invoke(IPC.CANVAS_RENDER, args),
    setActiveVersion: (args: { sessionId: string; versionId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_SET_ACTIVE_VERSION, args),
    onChanged: (cb: (e: CanvasChangedEvent) => void) => onChannel(IPC.CANVAS_CHANGED, cb),
    onSnapshotRequest: (cb: (e: CanvasSnapshotRequestEvent) => void) => onChannel(IPC.CANVAS_SNAPSHOT_REQUEST, cb),
    sendSnapshotResult: (reply: CanvasSnapshotReply) => ipcRenderer.send(IPC.CANVAS_SNAPSHOT_RESULT, reply),
    libraryList: (args: {
      sessionId: string
      openTileSessionIds?: string[]
      query?: string
      tab?: CanvasLibraryTab
      filter?: CanvasLibraryFilter
      sort?: 'recent'
    }) => ipcRenderer.invoke(IPC.CANVAS_LIBRARY_LIST, args),
    resume: (args: { sessionId: string; canvasId: string; expectedOwnerSessionId: string; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_RESUME, args),
    dismiss: (args: { sessionId: string; canvasId: string; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_DISMISS, args),
    getReadonly: (args: { sessionId: string; canvasId: string }) => ipcRenderer.invoke(IPC.CANVAS_GET_READONLY, args),
    reclaim: (args: { sessionId: string; canvasId: string; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_RECLAIM, args),
    totals: (args: { sessionIds: string[]; openTileSessionIds?: string[] }) => ipcRenderer.invoke(IPC.CANVAS_TOTALS, args),
    deleteCanvas: (args: { sessionId: string; canvasId: string; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_DELETE, args),
    archiveArtifact: (args: { sessionId: string; canvasId: string; versionId: string; archived: boolean; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_ARCHIVE_ARTIFACT, args),
    deleteArtifact: (args: { sessionId: string; canvasId: string; versionId: string; openTileSessionIds?: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_DELETE_ARTIFACT, args),
    reviewGetState: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.CANVAS_REVIEW_GET_STATE, args),
    annotationUpsert: (args: { sessionId: string; draft: CanvasAnnotationDraft }) =>
      ipcRenderer.invoke(IPC.CANVAS_ANNOTATION_UPSERT, args),
    annotationDelete: (args: { sessionId: string; annotationId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_ANNOTATION_DELETE, args),
    reviewSubmit: (args: { sessionId: string; reviewId: string; sketches: CanvasSketchExport[]; decision: 'approve' | 'reject' }) =>
      ipcRenderer.invoke(IPC.CANVAS_REVIEW_SUBMIT, args),
    versionVerdict: (args: { sessionId: string; versionId?: string; state: 'approved' | 'rejected' | 'dismissed'; note?: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_VERSION_VERDICT, args),
    agentMarker: (args: { sessionId: string; canvasId: string; line: string; ref?: { reviewId: string } | { versionId: string; verdict: 'approved' } }) => ipcRenderer.invoke(IPC.CANVAS_AGENT_MARKER, args),
    onAgentMarkerUndelivered: (cb: (e: CanvasMarkerUndelivered) => void) => onChannel(IPC.CANVAS_AGENT_MARKER_UNDELIVERED, cb),
    onAgentMarkerWaiting: (cb: (word: { sessionId: string; line: string; canvasId?: string; over: boolean }) => void) => onChannel(IPC.CANVAS_AGENT_MARKER_WAITING, cb),
    decisionNotices: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.CANVAS_DECISION_NOTICES, args),
    decisionSendAgain: (args: { sessionId: string; key: string }) => ipcRenderer.invoke(IPC.CANVAS_DECISION_SEND_AGAIN, args),
    decisionDismiss: (args: { sessionId: string; key: string }) => ipcRenderer.invoke(IPC.CANVAS_DECISION_DISMISS, args),
    onDecisionNoticesChanged: (cb: (e: { sessionId: string }) => void) => onChannel(IPC.CANVAS_DECISION_NOTICES_CHANGED, cb),
    closedDecisionNotices: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.CANVAS_CLOSED_DECISION_NOTICES, args),
    onClaudeMarkerAsk: (cb: (e: ClaudeMarkerAsk) => void) => onChannel(IPC.CANVAS_CLAUDE_MARKER_ASK, cb),
    answerClaudeMarker: (answer: ClaudeMarkerAnswer) => ipcRenderer.send(IPC.CANVAS_CLAUDE_MARKER_ANSWER, answer),
    sessionGuidance: (args: { sessionId: string }) => ipcRenderer.invoke(IPC.CANVAS_SESSION_GUIDANCE, args),
    versionReopen: (args: { sessionId: string; versionId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_VERSION_REOPEN, args),
    annotationReopen: (args: { sessionId: string; annotationId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_ANNOTATION_REOPEN, args),
    reviewReopen: (args: { sessionId: string; canvasId: string; reviewId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_REVIEW_REOPEN, args),
    reviewMarkSeen: (args: { sessionId: string; canvasId: string; annotationIds: string[] }) =>
      ipcRenderer.invoke(IPC.CANVAS_REVIEW_MARK_SEEN, args),
    composerDraftSet: (args: { sessionId: string; canvasId: string; draft: ComposerDraftInput }) =>
      ipcRenderer.invoke(IPC.CANVAS_COMPOSER_DRAFT_SET, args),
    composerDraftClear: (args: { sessionId: string; canvasId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_COMPOSER_DRAFT_CLEAR, args),
    complete: (args: { sessionId: string; canvasId: string }) => ipcRenderer.invoke(IPC.CANVAS_COMPLETE, args),
    completeForce: (args: { sessionId: string; canvasId: string }) => ipcRenderer.invoke(IPC.CANVAS_COMPLETE_FORCE, args),
    describeForceClosures: (args: { sessionId: string; canvasId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_DESCRIBE_FORCE_CLOSURES, args),
    completeReopen: (args: { sessionId: string; canvasId: string }) => ipcRenderer.invoke(IPC.CANVAS_COMPLETE_REOPEN, args),
    // TESTING MODE (M3) — the evidence channels.
    evidenceCapture: (args: {
      sessionId: string
      canvasId: string
      versionId: string
      rect: Rect
      stamp: EvidenceStateStamp
      trail: TrailEntry[]
    }) => ipcRenderer.invoke(IPC.CANVAS_EVIDENCE_CAPTURE, args),
    evidenceDiscard: (args: { sessionId: string; canvasId: string; evidenceId: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_EVIDENCE_DISCARD, args),
    evidenceRead: (args: { sessionId: string; canvasId: string; path: string }) =>
      ipcRenderer.invoke(IPC.CANVAS_EVIDENCE_READ, args),
    setPackName: (args: { sessionId: string; canvasId: string; versionId: string; name: string | null }) =>
      ipcRenderer.invoke(IPC.CANVAS_SET_PACK_NAME, args),
    onFrameNavigated: (cb: (e: { sessionId: string; canvasId: string; route: string }) => void) =>
      onChannel(IPC.CANVAS_FRAME_NAVIGATED, cb),
    onReviewChanged: (cb: (e: CanvasReviewChangedEvent) => void) => onChannel(IPC.CANVAS_REVIEW_CHANGED, cb),
  },
  update: {
    check: () => ipcRenderer.invoke(IPC.UPDATE_CHECK),
    getVersion: () => ipcRenderer.invoke(IPC.UPDATE_GET_VERSION),
    installAndRestart: (choice) => ipcRenderer.invoke(IPC.UPDATE_INSTALL_RESTART, { discarded: choice?.discarded === true }),
    // Only the two id lists go; main reads them through updateKeepTabsFrom.
    sessionsKept: (tabs) => ipcRenderer.invoke(IPC.UPDATE_SESSIONS_KEPT, { agents: tabs?.agents, terminals: tabs?.terminals }),
    // The list goes as it is; main reads it through handoverTabsFrom.
    restoreOutcomes: (tabs) => ipcRenderer.invoke(IPC.UPDATE_RESTORE_OUTCOMES, Array.isArray(tabs) ? tabs : []),
    hasSourcePath: () => ipcRenderer.invoke(IPC.UPDATE_HAS_SOURCE_PATH),
    getSourcePath: () => ipcRenderer.invoke(IPC.UPDATE_GET_SOURCE_PATH),
    setSourcePath: (path: string) => ipcRenderer.invoke(IPC.UPDATE_SET_SOURCE_PATH, path),
    selectSourcePath: () => ipcRenderer.invoke(IPC.UPDATE_SELECT_SOURCE_PATH),
    onAvailable: (callback) => {
      const handler = (_: unknown, available: boolean, version?: string) => callback(available, version)
      ipcRenderer.on(IPC.UPDATE_AVAILABLE, handler)
      return () => ipcRenderer.removeListener(IPC.UPDATE_AVAILABLE, handler)
    },
    onSourceConfigured: (callback: (configured: boolean) => void) =>
      onChannel(IPC.UPDATE_SOURCE_CONFIGURED, callback),
    onServerConnected: (callback: (connected: boolean) => void) =>
      onChannel(IPC.UPDATE_SERVER_CONNECTED, callback)
  },
  setup: {
    isComplete: () => ipcRenderer.invoke(IPC.SETUP_IS_COMPLETE),
    getDefaultDataDir: () => ipcRenderer.invoke(IPC.SETUP_GET_DEFAULT_DATA_DIR),
    selectDataDir: () => ipcRenderer.invoke(IPC.SETUP_SELECT_DATA_DIR),
    setDataDir: (dir: string) => ipcRenderer.invoke(IPC.SETUP_SET_DATA_DIR, dir),
    getDataDir: () => ipcRenderer.invoke(IPC.SETUP_GET_DATA_DIR),
    getResourcesDir: () => ipcRenderer.invoke(IPC.SETUP_GET_RESOURCES_DIR),
    selectResourcesDir: () => ipcRenderer.invoke(IPC.SETUP_SELECT_RESOURCES_DIR),
    setResourcesDir: (dir: string) => ipcRenderer.invoke(IPC.SETUP_SET_RESOURCES_DIR, dir),
    isCliReady: () => ipcRenderer.invoke(IPC.SETUP_IS_CLI_READY),
    probeCli: () => ipcRenderer.invoke(IPC.SETUP_PROBE_CLI),
    spawnCliSetup: (cols: number, rows: number) => ipcRenderer.invoke(IPC.SETUP_SPAWN_CLI_SETUP, cols, rows),
    killCliSetup: () => ipcRenderer.invoke(IPC.SETUP_KILL_CLI_SETUP),
  },
  firstSetup: {
    runInstaller: (request) => ipcRenderer.invoke(IPC.FIRST_SETUP_RUN, request),
    stopRun: () => ipcRenderer.invoke(IPC.FIRST_SETUP_STOP_RUN),
    onRunLine: (callback) => onChannel(IPC.FIRST_SETUP_RUN_LINE, callback),
    onRunEnded: (callback) => onChannel(IPC.FIRST_SETUP_RUN_ENDED, callback),
    signIn: (providerId) => ipcRenderer.invoke(IPC.FIRST_SETUP_SIGN_IN, { providerId }),
    cancelSignIn: (providerId) => ipcRenderer.invoke(IPC.FIRST_SETUP_CANCEL_SIGN_IN, { providerId }),
    onSignInLine: (callback) => onChannel(IPC.FIRST_SETUP_SIGN_IN_LINE, callback),
    folder: () => ipcRenderer.invoke(IPC.FIRST_SETUP_FOLDER),
    chooseFolder: () => ipcRenderer.invoke(IPC.FIRST_SETUP_PICK_FOLDER),
    useFolder: (dir) => ipcRenderer.invoke(IPC.FIRST_SETUP_USE_FOLDER, { dir }),
    computerName: () => ipcRenderer.invoke(IPC.FIRST_SETUP_COMPUTER_NAME),
    folderThere: (dir) => ipcRenderer.invoke(IPC.FIRST_SETUP_FOLDER_THERE, { dir }),
  },
  diagnostics: {
    captureGlyph: (payload: unknown) => ipcRenderer.invoke(IPC.DIAGNOSTICS_CAPTURE_GLYPH, payload),
  },
  screenshot: {
    captureRectangle: (sessionId: string) => ipcRenderer.invoke(IPC.SCREENSHOT_CAPTURE_RECTANGLE, sessionId),
    captureWindow: (sourceId: string, sessionId: string) => ipcRenderer.invoke(IPC.SCREENSHOT_CAPTURE_WINDOW, sourceId, sessionId),
    listWindows: () => ipcRenderer.invoke(IPC.SCREENSHOT_LIST_WINDOWS),
  },
  pictures: {
    summary: (): Promise<import('../shared/pictures').PicturesSummaryAnswer> => ipcRenderer.invoke(IPC.PICTURES_SUMMARY),
    clear: (): Promise<import('../shared/pictures').PicturesClearResult> => ipcRenderer.invoke(IPC.PICTURES_CLEAR),
  },
  webview: {
    check: (url: string) => ipcRenderer.invoke(IPC.WEBVIEW_CHECK, url),
    open: (sessionId: string, url: string, bounds: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke(IPC.WEBVIEW_OPEN, sessionId, url, bounds),
    close: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_CLOSE, sessionId),
    /** Session closed for good: destroy the view AND wipe its browser profile. */
    forget: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_FORGET, sessionId),
    setBounds: (sessionId: string, bounds: { x: number; y: number; width: number; height: number }) => ipcRenderer.invoke(IPC.WEBVIEW_SET_BOUNDS, sessionId, bounds),
    setVisible: (sessionId: string, visible: boolean) => ipcRenderer.invoke(IPC.WEBVIEW_SET_VISIBLE, sessionId, visible),
    reload: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_RELOAD, sessionId),
    capture: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_CAPTURE, sessionId),
    navBack: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_NAV_BACK, sessionId),
    navForward: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_NAV_FORWARD, sessionId),
    goHome: (sessionId: string) => ipcRenderer.invoke(IPC.WEBVIEW_GO_HOME, sessionId),
    navigate: (sessionId: string, url: string) => ipcRenderer.invoke(IPC.WEBVIEW_NAVIGATE, sessionId, url),
    openExternal: (url: string) => ipcRenderer.invoke(IPC.WEBVIEW_OPEN_EXTERNAL, url),
    closeAll: () => ipcRenderer.invoke(IPC.WEBVIEW_CLOSE_ALL),
    askKeyStore: (page) => ipcRenderer.invoke(IPC.BROWSER_STORE_ASK, page),
    onEscapePressed: (handler: (sessionId: string) => void) =>
      onChannel(IPC.WEBVIEW_ESCAPE_PRESSED, handler),
    onNavigated: (handler: (state: WebviewNavState) => void) =>
      onChannel(IPC.WEBVIEW_NAVIGATED, handler),
    onAgentPush: (handler: (payload: { sessionId: string; url: string }) => void) =>
      onChannel(IPC.WEBVIEW_AGENT_PUSH, handler),
  },
  session: {
    save: (state: unknown) => ipcRenderer.invoke(IPC.SESSION_SAVE, state),
    load: () => ipcRenderer.invoke(IPC.SESSION_LOAD),
    clear: () => ipcRenderer.invoke(IPC.SESSION_CLEAR),
    hasSaved: () => ipcRenderer.invoke(IPC.SESSION_HAS_SAVED),
    offerStanding: () => ipcRenderer.invoke(IPC.SESSION_OFFER_STANDING),
    gracefulExit: () => ipcRenderer.invoke(IPC.SESSION_GRACEFUL_EXIT)
  },
  insights: {
    run: (opts?: { profileId?: string; provider?: ProviderId; acknowledgeRealmOnly?: true }) => ipcRenderer.invoke(IPC.INSIGHTS_RUN, opts),
    runAll: (opts?: { profileIds?: string[] }) => ipcRenderer.invoke(IPC.INSIGHTS_RUN_ALL, opts),
    getCatalogue: () => ipcRenderer.invoke(IPC.INSIGHTS_GET_CATALOGUE),
    getReport: (runId: string) => ipcRenderer.invoke(IPC.INSIGHTS_GET_REPORT, runId),
    getKpis: (runId: string) => ipcRenderer.invoke(IPC.INSIGHTS_GET_KPIS, runId),
    getLatest: () => ipcRenderer.invoke(IPC.INSIGHTS_GET_LATEST),
    isRunning: () => ipcRenderer.invoke(IPC.INSIGHTS_IS_RUNNING),
    onStatusChanged: (callback: (run: unknown) => void) => onChannel(IPC.INSIGHTS_STATUS_CHANGED, callback)
  },
  notes: {
    list: () => ipcRenderer.invoke(IPC.NOTES_LIST),
    load: (id: string) => ipcRenderer.invoke(IPC.NOTES_LOAD, id),
    save: (id: string, label: string, content: string, color: string, configId?: string) =>
      ipcRenderer.invoke(IPC.NOTES_SAVE, id, label, content, color, configId),
    delete: (id: string) => ipcRenderer.invoke(IPC.NOTES_DELETE, id),
    reorder: (ids: string[]) => ipcRenderer.invoke(IPC.NOTES_REORDER, ids),
  },
  legacyVersion: {
    fetchVersions: () => ipcRenderer.invoke(IPC.LEGACY_FETCH_VERSIONS),
    isInstalled: (version: string) => ipcRenderer.invoke(IPC.LEGACY_IS_INSTALLED, version),
    install: (version: string) => ipcRenderer.invoke(IPC.LEGACY_INSTALL, version),
    remove: (version: string) => ipcRenderer.invoke(IPC.LEGACY_REMOVE, version),
    listInstalled: () => ipcRenderer.invoke(IPC.LEGACY_LIST_INSTALLED),
    onInstallProgress: (cb: (data: { version: string; message: string }) => void) =>
      onChannel(IPC.LEGACY_INSTALL_PROGRESS, cb),
  },
  vision: {
    start: () => ipcRenderer.invoke(IPC.VISION_START),
    stop: () => ipcRenderer.invoke(IPC.VISION_STOP),
    status: () => ipcRenderer.invoke(IPC.VISION_STATUS),
    launch: (browser: string, debugPort: number, url?: string, headless?: boolean) =>
      ipcRenderer.invoke(IPC.VISION_LAUNCH, browser, debugPort, url, headless ?? true),
    saveConfig: (config: any, generation?: number) =>
      ipcRenderer.invoke(IPC.VISION_SAVE_CONFIG, config, generation),
    getConfig: () => ipcRenderer.invoke(IPC.VISION_GET_CONFIG),
    onStatusChanged: (callback: (data: { connected: boolean; browser: string; mcpPort: number }) => void) =>
      onChannel(IPC.VISION_STATUS_CHANGED, callback),
    sessionsAtWork: (ids: string[]) => ipcRenderer.send(IPC.VISION_SESSIONS_AT_WORK, ids),
  },
  cloudAgent: {
    dispatch: (params: import('../shared/types').CloudAgentDispatchParams) =>
      ipcRenderer.invoke(IPC.CLOUD_AGENT_DISPATCH, params),
    cancel: (id: string) => ipcRenderer.invoke(IPC.CLOUD_AGENT_CANCEL, id),
    remove: (id: string) => ipcRenderer.invoke(IPC.CLOUD_AGENT_REMOVE, id),
    retry: (id: string, opts?: import('../shared/types').CloudAgentRetryOptions) =>
      opts === undefined ? ipcRenderer.invoke(IPC.CLOUD_AGENT_RETRY, id) : ipcRenderer.invoke(IPC.CLOUD_AGENT_RETRY, id, opts),
    list: () => ipcRenderer.invoke(IPC.CLOUD_AGENT_LIST),
    getOutput: (id: string) => ipcRenderer.invoke(IPC.CLOUD_AGENT_GET_OUTPUT, id),
    clearCompleted: () => ipcRenderer.invoke(IPC.CLOUD_AGENT_CLEAR_COMPLETED),
    onStatusChanged: (callback: (agent: any) => void) => onChannel(IPC.CLOUD_AGENT_STATUS_CHANGED, callback),
    onOutputChunk: (callback: (data: { id: string; chunk: string }) => void) =>
      onChannel(IPC.CLOUD_AGENT_OUTPUT_CHUNK, callback),
  },
  serviceStatus: {
    get: () => ipcRenderer.invoke(IPC.SERVICE_STATUS_GET),
    onUpdate: (callback: (data: any) => void) => onChannel(IPC.SERVICE_STATUS, callback),
  },
  serviceHealth: {
    get: (): Promise<import('../shared/service-health').DiagnosticsSnapshot> =>
      ipcRenderer.invoke(IPC.SERVICE_HEALTH_GET),
    restart: (serviceId: string): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(IPC.SERVICE_RESTART, serviceId),
    onUpdate: (callback: (snap: import('../shared/service-health').DiagnosticsSnapshot) => void) =>
      onChannel(IPC.SERVICE_HEALTH_UPDATE, callback),
    // 2.1.3-beta.32 (lane L17 step L17.2): the helpers' reports;
    // only `watching === true` crosses as true, and only `wait === false` as false.
    helpers: (watching?: boolean, wait?: boolean): Promise<import('../shared/service-health').HelperHealthSnapshot> =>
      ipcRenderer.invoke(IPC.HELPER_HEALTH_GET, watching === true, wait !== false),
    // 2.1.3-beta.36 (lane SVB): usage, one read each time it is opened. Only
    // a string crosses as the machine's key, cut to its longest.
    appUsage: (): Promise<import('../shared/service-health').AppUsage> =>
      ipcRenderer.invoke(IPC.APP_USAGE_GET),
    machineUsage: (machine: string): Promise<import('../shared/service-health').MachineUsage> =>
      ipcRenderer.invoke(IPC.MACHINE_USAGE_GET, typeof machine === 'string' ? machine.slice(0, USAGE_MACHINE_KEY_MAX) : ''),
  },
  machines: {
    status: (quiet?: boolean): Promise<import('../shared/machines').MachineStatus> =>
      ipcRenderer.invoke(IPC.MACHINES_STATUS, quiet),
    runSelfTest: (): Promise<import('../shared/machines').SelfTestResult> =>
      ipcRenderer.invoke(IPC.MACHINES_SELF_TEST),
    endSession: (id: string): Promise<import('../shared/machines').MachineActionResult> =>
      ipcRenderer.invoke(IPC.MACHINES_END_SESSION, id),
    reattach: (id: string): Promise<import('../shared/machines').MachineActionResult> =>
      ipcRenderer.invoke(IPC.MACHINES_REATTACH, id),
    tools: (refresh?: boolean): Promise<import('../shared/machines').ThisComputerToolsAnswer> =>
      ipcRenderer.invoke(IPC.MACHINES_TOOLS, refresh === true),
    remote: {
      state: (): Promise<import('../shared/remote-machines').RemoteMachinesState> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_STATE),
      prepare: (configId: string): Promise<import('../shared/remote-machines').RemoteConsent> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_PREPARE, configId),
      add: (token: string): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_ADD, token),
      check: (did: string): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_CHECK, did),
      memory: (did: string): Promise<import('../shared/memory-map').RemoteMemoryAnswer> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_MEMORY, did),
      remove: (did: string, opts?: import('../shared/remote-machines').RemoteRemoveOptions): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        opts === undefined ? ipcRenderer.invoke(IPC.MACHINES_REMOTE_REMOVE, did) : ipcRenderer.invoke(IPC.MACHINES_REMOTE_REMOVE, did, opts),
      sessions: (): Promise<import('../shared/remote-machines').RemoteSessionsState> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_SESSIONS),
      endSession: (did: string, sid: string): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_END_SESSION, did, sid),
      endTab: (sessionId: string, did?: string): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_END_TAB, sessionId, did),
      // `false`: the Restart did not go, so the mark the action took is taken back (the only second argument that reaches main).
      restartProgram: (sessionId: string, mark?: false): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        mark === false ? ipcRenderer.invoke(IPC.MACHINES_REMOTE_RESTART_PROGRAM, sessionId, false) : ipcRenderer.invoke(IPC.MACHINES_REMOTE_RESTART_PROGRAM, sessionId),
      accounts: (): Promise<import('../shared/host-accounts').HostAccountsState> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_ACCOUNTS),
      accountSignOut: (req: import('../shared/host-accounts').HostSignOutRequest): Promise<import('../shared/host-accounts').HostSignOutResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_ACCOUNT_SIGN_OUT, req),
      onAccountsChanged: (cb: (m: import('../shared/host-accounts').HostMachineAccounts) => void) => onChannel(IPC.MACHINES_REMOTE_ACCOUNTS_CHANGED, cb),
      onAccountNotice: (cb: (n: import('../shared/host-accounts').HostAccountNotice) => void) => onChannel(IPC.REMOTE_ACCOUNT_NOTICE, cb),
      onHelperUpdate: (cb: (n: import('../shared/helper-update').HelperUpdateNotice) => void) => onChannel(IPC.REMOTE_HELPER_UPDATE, (n: unknown) => {
        const read = readHelperUpdateNotice(n)
        if (read) cb(read)
      }),
      accountsAdopt: (req: import('../shared/host-accounts').HostAdoptRequest): Promise<import('../shared/host-accounts').HostAdoptResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_ACCOUNTS_ADOPT, req),
      onSignInAsk: (cb: (a: import('../shared/remote-sign-in').RemoteSignInAsk) => void) => onChannel(IPC.REMOTE_SIGN_IN_ASK, cb),
      signInAnswer: (a: import('../shared/remote-sign-in').RemoteSignInAnswer): Promise<boolean> =>
        ipcRenderer.invoke(IPC.REMOTE_SIGN_IN_ANSWER, a),
      // Only the request's own fields cross, whatever the caller adds (plan A8, A9). Step L5.5: the Add
      // panel's key file path, the password typed there and the config it was filled from, each only as a
      // string; main checks each by its own rule.
      connect: (req: import('../shared/remote-machines').RemoteConnectRequest): Promise<import('../shared/remote-machines').RemoteConnectAnswer> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_CONNECT, {
          host: req?.host, user: req?.user, port: req?.port, signIn: req?.signIn,
          ...(typeof req?.keyFile === 'string' ? { keyFile: req.keyFile } : {}),
          ...(typeof req?.password === 'string' ? { password: req.password } : {}),
          ...(typeof req?.fromConfig === 'string' ? { fromConfig: req.fromConfig } : {}),
        }),
      // Step L5.5: Browse for a key file: the path picked, or null.
      pickKeyFile: (): Promise<string | null> => ipcRenderer.invoke(IPC.MACHINES_REMOTE_PICK_KEY_FILE),
      rename: (did: string, name: string): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_RENAME, did, name),
      // 2.1.3-beta.39 (containers under machines): one container's entry; only the request's own six
      // fields cross, whatever the caller adds. Main checks each by its own rule.
      saveContainer: (req: import('../shared/container-save').ContainerSave): Promise<import('../shared/remote-machines').RemoteActionResult> =>
        ipcRenderer.invoke(IPC.MACHINES_REMOTE_SAVE_CONTAINER, { did: req?.did, name: req?.name, engine: req?.engine, mode: req?.mode, sudo: req?.sudo, shell: req?.shell }),
    },
  },
  upgradeMove: {
    plan: () => ipcRenderer.invoke(IPC.UPGRADE_MOVE_PLAN),
    answer: (req: import('../shared/upgrade/move-types').UpgradeMoveRequest) => ipcRenderer.invoke(IPC.UPGRADE_MOVE_ANSWER, req),
  },
  cli: {
    check: () => ipcRenderer.invoke(IPC.CLI_CHECK),
    path: () => ipcRenderer.invoke(IPC.CLI_PATH),
    version: () => ipcRenderer.invoke(IPC.CLI_VERSION)
  },
  help: {
    workspace: () => ipcRenderer.invoke(IPC.HELP_WORKSPACE)
  },
  askConductor: {
    handOff: (args: { sessionId: string; question: string }) => ipcRenderer.invoke(IPC.ASK_CONDUCTOR_HAND_OFF, args),
    cancel: (args: { sessionId: string; question: string }) => ipcRenderer.invoke(IPC.ASK_CONDUCTOR_CANCEL, args),
    onNotice: (cb: (notice: AskConductorNotice) => void) => onChannel(IPC.ASK_CONDUCTOR_NOTICE, cb),
    publishState: (state: import('../shared/ask-app-state').AskAppState) => ipcRenderer.invoke(IPC.ASK_CONDUCTOR_STATE, state),
  },
  ask: {
    answer: (question: string) => ipcRenderer.invoke(IPC.ASK_ANSWER, { question }),
    cancel: () => ipcRenderer.invoke(IPC.ASK_CANCEL),
  },
  tokenomics: {
    summary: (filter?: import('../shared/types').TkSummaryFilter) => ipcRenderer.invoke(IPC.TOKENOMICS2_SUMMARY, filter ?? {}),
    sessions: (query?: import('../shared/types').TkSessionsQuery) => ipcRenderer.invoke(IPC.TOKENOMICS2_SESSIONS, query ?? {}),
    sessionDetail: (sessionId: string) => ipcRenderer.invoke(IPC.TOKENOMICS2_SESSION_DETAIL, { sessionId }),
    indexStatus: () => ipcRenderer.invoke(IPC.TOKENOMICS2_INDEX_STATUS),
    accounts: (opts?: { includeExcluded?: boolean }) => ipcRenderer.invoke(IPC.TOKENOMICS2_ACCOUNTS, opts?.includeExcluded === true ? { includeExcluded: true } : {}),
    rescan: () => ipcRenderer.invoke(IPC.TOKENOMICS2_RESCAN),
    setOnScreen: (onScreen: boolean) => ipcRenderer.invoke(IPC.TOKENOMICS2_ON_SCREEN, { onScreen }),
    onIndexStatus: (cb: (s: import('../shared/types').TkIndexStatus) => void) =>
      onChannel(IPC.TOKENOMICS2_INDEX_STATUS, cb),
    onIndexProgress: (cb: (p: import('../shared/types').TkIndexProgress) => void) =>
      onChannel(IPC.TOKENOMICS2_INDEX_PROGRESS, cb),
    onIndexComplete: (cb: (c: import('../shared/types').TkIndexCompleteEvent) => void) =>
      onChannel(IPC.TOKENOMICS2_INDEX_COMPLETE, cb),
  },
  memory: {
    scan: () => ipcRenderer.invoke(IPC.MEMORY_SCAN),
    read: (filePath: string) => ipcRenderer.invoke(IPC.MEMORY_READ, filePath),
    delete: (filePath: string) => ipcRenderer.invoke(IPC.MEMORY_DELETE, filePath),
    map: () => ipcRenderer.invoke(IPC.MEMORY_MAP),
    open: (filePath: string) => ipcRenderer.invoke(IPC.MEMORY_OPEN, filePath),
    reveal: (filePath: string) => ipcRenderer.invoke(IPC.MEMORY_REVEAL, filePath),
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
    openTerminalLink: (url: string, sessionId: string) => ipcRenderer.invoke(IPC.SHELL_OPEN_TERMINAL_LINK, url, sessionId),
  },
  providerAccounts: {
    snapshot: () => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SNAPSHOT),
    onChanged: (cb) => onChannel<AccountsSnapshot>(IPC.PROVIDER_ACCOUNTS_CHANGED, cb),
    discover: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_DISCOVER, { providerId }),
    installRecipes: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_INSTALL_RECIPES, { providerId }),
    addToPath: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_ADD_TO_PATH, { providerId }),
    setEnabled: (providerId, enabled) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SET_ENABLED, { providerId, enabled }),
    beginSetup: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_BEGIN_SETUP, { providerId: req.providerId, method: req.method }),
    issueSecretHandle: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_ISSUE_SECRET_HANDLE, { accountId }),
    // One way and fire-and-forget: the key is never in a request or a reply,
    // and nothing here keeps or logs it.
    sendSecret: (deposit) => ipcRenderer.send(IPC.PROVIDER_ACCOUNTS_SECRET, { handle: deposit.handle, secret: deposit.secret }),
    signIn: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SIGN_IN, req.secretHandle !== undefined
      ? { accountId: req.accountId, method: req.method, secretHandle: req.secretHandle }
      : { accountId: req.accountId, method: req.method }),
    signInAgain: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SIGN_IN_AGAIN, {
      accountId: req.accountId, method: req.method,
      ...(req.secretHandle !== undefined ? { secretHandle: req.secretHandle } : {}),
      sameAccount: req.sameAccount,
      ...(req.acknowledgeExternal !== undefined ? { acknowledgeExternal: req.acknowledgeExternal } : {}),
    }),
    onSignInOutput: (cb) => onChannel<SignInOutputEvent>(IPC.PROVIDER_ACCOUNTS_SIGN_IN_OUTPUT, cb),
    cancelSignIn: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_CANCEL_SIGN_IN, { accountId }),
    completeSetup: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_COMPLETE_SETUP, req),
    abandonSetup: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_ABANDON_SETUP, { accountId }),
    refreshStatus: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_REFRESH_STATUS, { accountId }),
    logout: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_LOGOUT, req),
    setLifecycle: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SET_LIFECYCLE, req),
    setDefault: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SET_DEFAULT, { accountId }),
    updateIdentity: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_UPDATE_IDENTITY, req),
    createGroup: (name) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_CREATE_GROUP, { name }),
    renameGroup: (groupId, name) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_RENAME_GROUP, { groupId, name }),
    deleteGroup: (groupId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_DELETE_GROUP, { groupId }),
    linkIdentity: (accountId, identityId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_LINK_IDENTITY, { accountId, identityId }),
    unlinkIdentity: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_UNLINK_IDENTITY, { accountId }),
    adoptExternal: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_ADOPT_EXTERNAL, { providerId }),
    probeExternal: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_PROBE_EXTERNAL, { providerId }),
    reconcileSignIn: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_RECONCILE_SIGN_IN, { accountId }),
    resolveConflict: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_RESOLVE_CONFLICT, {
      identityId: req.identityId, field: req.field, providerId: req.providerId, legacyId: req.legacyId, keep: req.keep,
    }),
    setReviewerDefault: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SET_REVIEWER_DEFAULT, { providerId: req.providerId, accountId: req.accountId }),
    setSettingsChoice: (req) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_SET_SETTINGS_CHOICE, { accountId: req.accountId, choice: req.choice, on: req.on }),
    // A private per-call reply channel (main checks its exact shape,
    // PROVIDER_USAGE_RESULT_RE), subscribed before the invoke and removed when
    // the stream ends, so overlapping streams never cross.
    // MP8 round 2: every view main sent arrives before the stream is done
    // (streamOnChannel). Nothing here asks main to read afresh (#509).
    usageStream: (providerId, onResult) => {
      const channel = `providerAccounts:usageResult:${randomId()}`
      return streamOnChannel<ProviderAccountUsageView, ProviderUsageStreamResult>(
        channel,
        () => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_USAGE_STREAM, { providerId, channel }),
        onResult,
        (reply) => !!reply && typeof reply === 'object' && (reply as { ok?: unknown }).ok === true,
      )
    },
    usageStreamStop: (providerId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_USAGE_STREAM_STOP, { providerId }),
    usageOne: (accountId) => ipcRenderer.invoke(IPC.PROVIDER_ACCOUNTS_USAGE_ONE, { accountId }),
  },
  github: {
    // Asked with `readState`, so the answer says whether the file read: the
    // settings pages must not take "did not read" for "no file yet".
    getConfig: () => ipcRenderer.invoke(IPC.GITHUB_CONFIG_GET, { readState: true }),
    updateConfig: (patch) => ipcRenderer.invoke(IPC.GITHUB_CONFIG_UPDATE, patch),
    addPat: (input) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_ADD_PAT, input),
    adoptGhCli: (username) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_ADOPT_GHCLI, username),
    removeProfile: (id) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_REMOVE, id),
    renameProfile: (id, label) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_RENAME, id, label),
    updateProfile: (id, patch) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_UPDATE, id, patch),
    testProfile: (id) => ipcRenderer.invoke(IPC.GITHUB_PROFILE_TEST, id),
    oauthStart: (mode, opts) => ipcRenderer.invoke(IPC.GITHUB_OAUTH_START, mode, opts),
    oauthPoll: (flowId) => ipcRenderer.invoke(IPC.GITHUB_OAUTH_POLL, flowId),
    oauthCancel: (flowId) => ipcRenderer.invoke(IPC.GITHUB_OAUTH_CANCEL, flowId),
    reauthProfile: (profileId) => ipcRenderer.invoke(IPC.GITHUB_REAUTH_PROFILE, profileId),
    ghcliDetect: () => ipcRenderer.invoke(IPC.GITHUB_GHCLI_DETECT),
    repoDetect: (cwd, sessionId) => ipcRenderer.invoke(IPC.GITHUB_REPO_DETECT, cwd, sessionId),
    updateSessionConfig: (sessionId, patch) =>
      ipcRenderer.invoke(IPC.GITHUB_SESSION_CONFIG_UPDATE, sessionId, patch),
    getLocalGit: (cwd, sessionId) => ipcRenderer.invoke(IPC.GITHUB_LOCALGIT_GET, cwd, sessionId),
    syncNow: (sessionId) => ipcRenderer.invoke(IPC.GITHUB_SYNC_NOW, sessionId),
    syncFocusedNow: () => ipcRenderer.invoke(IPC.GITHUB_SYNC_FOCUSED_NOW),
    notifyFocusChanged: (sessionId: string | null) =>
      ipcRenderer.send(IPC.GITHUB_FOCUS_CHANGED, sessionId),
    syncPause: () => ipcRenderer.invoke(IPC.GITHUB_SYNC_PAUSE),
    syncResume: () => ipcRenderer.invoke(IPC.GITHUB_SYNC_RESUME),
    getData: (slug) => ipcRenderer.invoke(IPC.GITHUB_DATA_GET, slug),
    getSessionContext: (sessionId) =>
      ipcRenderer.invoke(IPC.GITHUB_SESSION_CONTEXT_GET, sessionId),
    onDataUpdate: (cb) => onChannel(IPC.GITHUB_DATA_UPDATE, cb),
    onSyncStateUpdate: (cb) => onChannel(IPC.GITHUB_SYNC_STATE_UPDATE, cb),
    onNotificationsUpdate: (cb) => onChannel(IPC.GITHUB_NOTIFICATIONS_UPDATE, cb),
    rerunActionsRun: (slug, runId) =>
      ipcRenderer.invoke(IPC.GITHUB_ACTIONS_RERUN, slug, runId),
    mergePR: (slug, prNumber, method) =>
      ipcRenderer.invoke(IPC.GITHUB_PR_MERGE, slug, prNumber, method),
    readyPR: (slug, prNumber) => ipcRenderer.invoke(IPC.GITHUB_PR_READY, slug, prNumber),
    replyToReview: (slug, threadId, body) =>
      ipcRenderer.invoke(IPC.GITHUB_REVIEW_REPLY, slug, threadId, body),
    markNotifRead: (profileId, notifId) =>
      ipcRenderer.invoke(IPC.GITHUB_NOTIF_MARK_READ, profileId, notifId),
    getAiUsage: (force) => ipcRenderer.invoke(IPC.GITHUB_AI_USAGE_GET, force),
    onAiUsageUpdate: (cb) => onChannel(IPC.GITHUB_AI_USAGE_UPDATE, cb),
  },
  hooks: {
    toggle: (enabled) => ipcRenderer.invoke(IPC.HOOKS_TOGGLE, { enabled }),
    heard: (sessionId) => ipcRenderer.invoke(IPC.HOOKS_HEARD, { sessionId }),
    getStatus: () => ipcRenderer.invoke(IPC.HOOKS_GET_STATUS),
    onEvent: (cb) => onChannel<HookEventSignal>(IPC.HOOKS_EVENT, cb),
    onStatus: (cb) => onChannel<HooksGatewayStatus>(IPC.HOOKS_STATUS, cb),
  },
  codexReview: {
    getUsage: (sessionId: string) =>
      ipcRenderer.invoke(IPC.CODEX_REVIEW_USAGE_GET, sessionId),
    onUsageUpdated: (callback) =>
      onChannel<{ sessionId: string; record: import('../shared/types').CodexReviewUsageRecord }>(IPC.CODEX_REVIEW_USAGE_UPDATED, callback),
  },
  exe: {
    probe: (req) => ipcRenderer.invoke(IPC.EXE_PROBE, req),
    runCaptured: (req) => ipcRenderer.invoke(IPC.EXE_RUN_START, req),
    releaseRun: (runId: string) => ipcRenderer.invoke(IPC.EXE_RUN_RELEASE, { runId }),
    cancelRun: (runId: string) => ipcRenderer.invoke(IPC.EXE_RUN_CANCEL, { runId }),
    onRunData: (callback) =>
      onChannel<import('../shared/gui-exe').CapturedRunChunk>(IPC.EXE_RUN_DATA, callback),
    onRunExit: (callback) =>
      onChannel<import('../shared/gui-exe').CapturedRunExit>(IPC.EXE_RUN_EXIT, callback),
  },
  channels: {
    send: (req: unknown) => ipcRenderer.invoke(IPC.CHANNELS_SEND, req),
    retract: (p: unknown) => ipcRenderer.invoke(IPC.CHANNELS_RETRACT, p),
    forceTier: (p: unknown) => ipcRenderer.invoke(IPC.CHANNELS_FORCE_TIER, p),
    ruleCRUD: (p: unknown) => ipcRenderer.invoke(IPC.CHANNELS_RULE_CRUD, p),
    standingApprovalCRUD: (p: unknown) => ipcRenderer.invoke(IPC.CHANNELS_STANDING_APPROVAL_CRUD, p),
    capabilityDiagnostics: () => ipcRenderer.invoke(IPC.CHANNELS_CAPABILITY_DIAGNOSTICS),
    introDismissed: () => ipcRenderer.invoke(IPC.CHANNELS_INTRO_DISMISSED),
    killSwitch: (p: unknown) => ipcRenderer.invoke(IPC.CHANNELS_KILL_SWITCH, p),
    onLedgerEvent: (cb: (r: unknown) => void) => onChannel(IPC.CHANNELS_LEDGER_EVENT, cb),
    rendererReady: () => ipcRenderer.invoke(IPC.CHANNELS_RENDERER_READY),
    onAttention: (cb: (p: { sessionId: string; needsAttention: boolean; question?: boolean }) => void) =>
      onChannel(IPC.CHANNELS_ATTENTION, cb),
  },
}

// Expose platform for renderer-side platform checks
contextBridge.exposeInMainWorld('electronPlatform', process.platform)
contextBridge.exposeInMainWorld('electronAPI', electronAPI)
