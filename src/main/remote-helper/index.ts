/**
 * Remote step 1's door from the PTY manager (2.1.3-beta.17, plan section A2).
 *
 * pty-manager.ts asks remoteHelperPty once per SSH spawn, at the top of its
 * SSH branch, after the branch refuses a provider SSH does not run. It answers a terminal through
 * the session helper on the tab's machine when routeSshTab says so and the
 * tab's provider has a remote launch (asked through the registry by the
 * tab's provider id, 2.1.3-beta.18 section 2); a tab the helper cannot take
 * starts nothing and says its state, and one log line says which and why.
 * 2.1.3-beta.40 (lane LEG39, PR 6): this is the only path an SSH tab has. The
 * old SSH path (ssh-shim, the tmux wrap, the tunnel) is deleted, so no tab is
 * answered with nothing: the remote sessions switch (gone from 2.1.3-beta.38,
 * the remote cutover) and the NOT-YET list (empty from 2.1.3-beta.39) are gone
 * too. machineSystems below reads
 * the records for every SSH tab's remote OS, and the first such read on an
 * install that has none makes the file (see there). Until main plugs in the deps
 * (setRemoteHelperDeps, from ipc/remote-machines-handlers.ts at start-up)
 * a tab starts nothing and says so.
 *
 * 2.1.3-beta.19 section 1.2: an SSH Persistent tab goes through the helper
 * too, kept there until it is ended (route.ts). Main remembers each SSH tab's
 * last path by app session id for the run, and is told which tabs a restore
 * brought back (noteRestoredRemoteTabs); a tab's saved mark comes with its
 * spawn (`remoteVia`). Such a tab's flow state names the machine that keeps
 * it (`kept`), so the renderer marks its saved record at once. A marked tab
 * the helper cannot take now starts nothing and says the step.
 *
 * 2.1.3-beta.20 section 3 (Sign in on this machine): a tab whose config
 * names an account (`profileId`) starts on that account's sign-in on the
 * machine, as ./session.ts reads it at the launch: its own folder there, the
 * machine's own sign-in when that is the account, or nothing, with the
 * renderer told why (REMOTE_ACCOUNT_NOTICE). A sign-in tab
 * (`remoteAccountSignIn`, with its account) runs the CLI's own sign-in in the
 * account's folder there; it only ever goes through the helper, as a plain SSH tab (the away clock), and its end reads the
 * machine again. The Machines page's accounts (each machine's last read, no
 * exec) and a sign-out on a machine are this file's too
 * (remoteAccountsState, signOutRemoteAccount), and so are Check's and the
 * start-up list's reads (readRemoteAccounts) and Remove's sign-outs
 * (signOutForRemove).
 *
 * 2.1.3-beta.25 phase 2: a tab whose provider's remote
 * launch is helper-only (Codex) starts nothing where the helper cannot take it, and
 * the tab says the step that mends it (route.ts HELPER_ONLY_STEP; decided Q1). Its provider may read
 * the conversation its CLI is on from the tab's own hook events
 * (conversationOf): the newest is kept for the tab across a Restart, and its
 * next launch carries on with it; each save of the app's tabs writes it to
 * the tab's record (remoteTabResumeTarget), so a tab the next run restores
 * carries on with it too (its spawn's `resume`), also when its first start
 * this run starts nothing. A Restart and pick a conversation
 * (`useResumePicker`) opens the CLI's own list there instead.
 * Claude Code's does too, and its reconnect resumes the
 * conversation by id only in the folder it ran in (resumesInItsFolder).
 *
 * 2.1.3-beta.25 plan phase 4: every provider whose remote
 * launch gives accounts (Claude Code, and Codex) has them signed in on
 * machines; each machine is read, signed out and removed per provider
 * (remoteAccountsProviders), and a tab's account is the spawn option its
 * provider names (RemoteAccounts.accountOption: Codex's registry account id).
 *
 * This file imports nothing of Electron: the window is given as the little it
 * needs.
 */
import type { IPty } from 'node-pty'
import { cleanLogText } from '../log-clean'
import { IPC, ptyUsualPathNoteChannel } from '../../shared/ipc-channels'
import { typeLaunchFirstCommand } from '../session-input/first-command'
import { REMOTE_ROUTE_REASONS, SSH_THROUGH_HELPER, isUnderTmuxReason, routeNoteOf, routeStateLine, type RemoteActionResult, type RemoteMachineSessions } from '../../shared/remote-machines'
import type { HelperUpdateNotice } from '../../shared/helper-update'
import { setupTokenReaches } from '../../shared/setup-token'
import type { HostAccountNotice, HostAccountsState, HostAdoptRequest, HostAdoptResult, HostMachineAccounts, HostSignOutRequest, HostSignOutResult } from '../../shared/host-accounts'
import type { CodexOptions, DetachedRemote, DetachedRemoteLiveness, SessionSandboxState, SshEndRemoteResult, SubmitTextResult } from '../../shared/types'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS, unknownAssistantOf, type ProviderId } from '../../shared/providers/ids'
import { tryGetProvider } from '../providers'
import type { SpawnPartWithOptions } from '../providers/core'
import { ownEntry, type HarnessOptions } from '../../shared/providers/options'
import { colorFgBgValue, resolveHostColorScheme } from '../providers/host-color-scheme'
import type { HeldScreenRows, PasteKey, ProviderRemoteLaunch, RemoteAccounts, RemoteHelperCommands, RemoteHostFile, RemoteLaunchOptions, SessionProvider } from '../providers/types'
import type { SSHOptions } from '../ssh-options'
import { HELPER_ONLY_STEP, MARKED_STEP, ROUTE_WHY, helperPostConnect, postConnectShell, routeSshTab, type ContainerRun, type ContainerStepRoute, type PersistentStanding, type Route, type RouteReason } from './route'
import { ContainerRefusal, openContainer, provisionalRecord, type ContainerDeps } from './container'
import { persistentTab } from '../../shared/ssh-persistent'
import { NoticePty, RemoteDriver, type ContainerStart, type DriverStanding, RemoteHelperPty, WindowsStartRefused, machineStepLaunchSpec, newSudoToken, postConnectFilesOf, remoteCwd, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec, remoteSessionEnding, remoteSessionId, stepPtyId, waitBeforeNextStart, type PlainTerminal, type RemoteLaunchPlan, type RemoteSessionOptions, type RemoteTabAccount, type SudoLaunch } from './session'
import { tmuxMarkScanner, tmuxSidOf } from './tmux-reattach'
import { endTmuxSession, safeSid } from '../upgrade/end-left-tmux'
import { sudoSecretFits, type LaunchSpec } from '../session-helper/protocol'
import type { PictureKey } from '../session-helper/picture-press'
import { codexFooterModels, type CodexFooterModels } from '../../shared/codex-screen'
import { codexModelNames } from '../../shared/model-registry'
import { getRegistry } from '../model-registry-service'
import { isPartnerPtyId } from '../../shared/multi-spawn-rule'
import { accountAliasesOf, accountFolder, accountLaunchFolder, accountNamer, adoptAccountFolders, hostAccountsState, machineAccounts, ownsFolder, readMachineAccounts, signOutListOnMachine, signOutOnMachine, accountSettingsReadOf, userSettingsReadOf, type HostProfile } from './host-accounts'
import { HOST_LAUNCHABLE_STATES, joinNames, namedAccounts, notHeldName, sentenceStart } from '../../shared/host-accounts'
import { notifyRemoteSignInDone } from '../account-web/remote-sign-in-done'
import { ACCOUNT_PROFILE_RE } from './scripts'
import { hostFlavour, type HostFlavour } from './host-flavour'
import { listKept, machineSessions, type KeptListing } from './kept'
import { createReach, systemAddresses, systemReachClock, type Reach, type ReachClock } from './reach'
import { getActiveSessionId } from '../active-session'
import { noteLinkGivenUp } from '../helper-health'
import { HelperUpdateWait, forgetHelperUpdateTab, retryNextStart, shellReadThisRun, sweepEarlierSoon, takeRetryPress, updateFailedLately, waitForHelperUpdate, type UpdateOwner } from './helper-update'
import type { HolderKind } from './scripts'
import { HOST_READS_MAX, hostReadProblem, sessionFilesInput } from './session-files'
import { launchAddressDigest, tabLaunchRecord } from './tab-launch-account'
import type { RemoteSignalDeps } from './signals'
import type { MachineConversations } from '../logging/machine-conversations'
import type { ConversationFiles } from '../session-helper/protocol'
import { tkAccountKey, type TkProvider } from '../tokenomics/tk-types'
import { signInTabOf, watchingSignIn } from './sign-in-notice'
import { logoutCleanUp, machineName, type RemoteMachineRecord, type RemoteMachines } from './machines'
import { macAsksFirst } from '../../shared/machine-setup'
import { updateOnMachine } from './program-update'
import { UPDATE_FAILURE_WORDS, type ProgramUpdateResult } from '../../shared/program-update'
import type { SshRunner, SshTarget } from './ssh-exec'
import type { HostPair } from './manifest'
import { registerRemoteReviewSession } from './review-sessions'
import { sshTargetText, type MachineSystem } from '../../shared/remote-os'
import { onFreshStart, resumeUnlessFresh, startsFresh, startsWhenStarted } from '../fresh-conversation'
import { sendStartNote } from '../start-notes'
import { conversationWord } from './conversation-word'
import { launchSessionName } from '../session-name-launch'
import { RemoteJournalCarries, carryOnMachine } from './journals'
import { emitSessionOutput, type SessionOutputRoute } from '../session-output'
import { isCurrent, processEndOf, transportPartOf, dropTransportPart, transportParts, sayLaunch } from '../sessions/session-directory'
import { noteConfigLaunch } from '../config-accounts'
import { createReachPush, type ReachPush } from './reach-push'
import { createReachCards, type ReachCards } from './reach-cards'
import { bindCards, cardsView, pressCard } from './cards-note'
import { EMPTY_REACH_VIEW, type ReachView, type TabStanding } from '../../shared/reach-view'
import type { HeldReconnectAnswer } from '../../shared/held-link'

export type { RemoteSignalDeps } from './signals'

/** S2.6 H4 (plan 2.6): a helper tab's output reaches its tab while its terminal is its session's current run, the one
 *  answer every output site gives (isCurrent); before, each route asked its own `over`, which a write error never set. */
const currentTerminal = (terminal: Parameters<typeof processEndOf>[0]): boolean => isCurrent(processEndOf(terminal)?.run)

export interface RemoteHelperDeps {
  platform: NodeJS.Platform
  /** The saved settings, read at each spawn; null when they do not read. */
  settings: () => Record<string, unknown> | null
  machines: RemoteMachines
  runner: SshRunner
  /** The SHA-256 the installer's manifest gives the helper of a host's row
   *  (the machine's own system and architecture); null: none for it. */
  bundledSha256: (host: HostPair) => string | null
  /** The system's dark preference (Electron's nativeTheme), for the theme 'system'. */
  systemPrefersDark: () => boolean
  log: (message: string) => void
  /** Where a tab's status line, hook events and tool streams go (2.1.3-beta.18
   *  section 3.2). Absent: a tab through the helper gets none of them. */
  signals?: RemoteSignalDeps
  /** The Session Watchdog for a tab through the helper (2.1.3-beta.19 fix
   *  round): armed once its CLI runs in its holder. Absent: such a tab's is
   *  never armed. What the tab is sent feeds it through the one output
   *  pipeline (session-output.ts), as every tab's output does. */
  watchdog?: RemoteWatchdogDeps
  /** The left-running registry as saved (session-state.ts
   *  readDetachedRemotesRegistry), read at an SSH Persistent tab's start for
   *  its config's tmux entries (2.1.3-beta.19). Absent: none. */
  registry?: () => readonly DetachedRemote[]
  /** 2.1.3-beta.25 plan phase 3: the session input
   *  module's door for a launch's command at its CLI's first ready prompt
   *  (session-input submitFirstCommand), given by
   *  ipc/remote-machines-handlers.ts. Absent: no such command is typed. */
  typeFirstCommand?: (sessionId: string, command: string, opts: { readyWaitMs: number; stillWanted: () => boolean; interrupted: () => void }) => Promise<SubmitTextResult>
  /** 2.1.3-beta.44: what a tab's session says is copied here (logging/machine-conversations.ts). Absent: nothing is. */
  conversations?: Pick<MachineConversations, 'watch' | 'attached' | 'full' | 'reads'>
  /** 2.1.3-beta.20 section 3.1.4: what this computer holds of an account
   *  for its sign-in, read when a sign-in tab starts: its email (so the CLI's
   *  sign-in asks for that account) and its sign-in method (fix round,
   *  MINOR-5: as this computer's own sign-in of it uses). Absent, or a field
   *  left out: none is named, and the method is the CLI's default. */
  profileSignIn?: (profileId: string) => { email?: string; method?: string }
  /** 2.1.3-beta.44: the account's setup token for machine `did` and the address this computer chose it for, or null where the
   *  machine is not ticked for it (setup-token.ts forStart). Absent: no start takes one. */
  setupTokenFor?: (profileId: string, did: string) => Promise<{ token: string; email: string } | null>
  /** The clock of the owner of the tries (reach.ts) and of the view it tells the window (reach-push.ts). Absent: the system's. A seam for tests, which move a fake one by hand. */
  reachClock?: ReachClock
  /**
   * 2.1.3-beta.42 (REACH41 PR 6): the ONE echo to a machine's host that the owner of the tries asks for after an outage's first silent
   * try and after a change of this computer's network (host-ping.ts `pingOnce`: it refuses what is not a host and runs a fixed argv,
   * never a shell). Given by the app's own wiring only (ipc/remote-machines-handlers.ts). Absent, as in every test: the owner has no
   * ping and starts no process.
   */
  reachPing?: (host: string, signal?: AbortSignal) => Promise<boolean | null>
  /**
   * PR 6: this computer's address towards a host and port (reach-address.ts `addressToward`: a name lookup at most, and a UDP socket
   * connected to it that sends nothing). Given by the app's own wiring only. Absent, as in every test: the owner reads no address,
   * nothing is remembered on a success, and no name is resolved.
   */
  reachAddress?: (host: string, port: number, signal?: AbortSignal) => Promise<string | null>
}

/** What a tab through the helper needs of the Session Watchdog
 *  (watchdog/remote-helper-tab.ts gives it). */
export interface RemoteWatchdogDeps {
  /** The tab's CLI runs in its holder (its first attach): arm its Watchdog. */
  arm(sessionId: string, tab: { provider: ProviderId; shellOnly: boolean; ask: boolean; cols: number; rows: number }): void
}

let deps: RemoteHelperDeps | null = null

/** 2.1.3-beta.26: the route's password sign-in input: why the
 *  runner's askpass cannot run the saved password of the tab's machine now
 *  (the app's reasons, and its configs': different passwords, one that does
 *  not read or is too long), or null when it can; nothing when the runner
 *  has none (such a tab starts nothing and says No password sign-in). */
function passwordSignInOf(d: RemoteHelperDeps, ssh: Pick<SSHOptions, 'host' | 'port' | 'username'>): { passwordSignIn?: string | null; savedPassword?: string; oldSsh?: true } {
  const signIn = d.runner.signIn
  if (!signIn) return {}
  // 2.1.3-beta.38 (the remote cutover): the app's own problem (asked with no
  // target) apart from this config's saved password's (asked with it).
  // 2.1.3-beta.39 (lane LEG39, PR 5): each starts nothing; the route is told
  // when the app's problem is the ssh's version, never reading it from the words.
  try {
    const app = signIn.problem()
    if (app !== null) return { passwordSignIn: app, ...(signIn.sshTooOld?.() === true ? { oldSsh: true as const } : {}) }
    const saved = signIn.problem({ host: ssh.host, port: ssh.port, user: ssh.username })
    return { passwordSignIn: null, ...(saved !== null ? { savedPassword: saved } : {}) }
  } catch (err) { return { passwordSignIn: (err as Error).message } }
}

/** The user is at machine `m` (they opened a tab there): its ssh may ask them
 *  for a key passphrase or a password for a while (askpass.ts asking). */
function askingOn(d: RemoteHelperDeps, m: Pick<SshTarget, 'host' | 'port' | 'user'> & { did?: string }): void {
  try { d.runner.signIn?.asking?.({ host: m.host, port: m.port, user: m.user }) } catch { /* it asks nothing */ }
  pressOn(m)
}

/** 2.1.3-beta.32 (lane L15 review, MAJOR): Retry after a helper update
 *  failed is the user's own press, as Check is (machines.ts check): a saved
 *  password the machine refused is tried again, and its ssh may ask them. */
function retryPressOn(d: RemoteHelperDeps, m: Pick<SshTarget, 'host' | 'port' | 'user'> & { did?: string }): void {
  try { d.runner.signIn?.retry({ host: m.host, port: m.port, user: m.user }) } catch { /* it asks nothing */ }
  pressOn(m)
}

/** 2.1.3-beta.42 (lane REACH41, PR 2): the user is at the machine, so this is a press on the owner of the tries there (reach.ts
 *  `press`): the quick tries afresh, now, and a machine that needed a Check tried again. Only these two doors call it, and both are
 *  the user's own (a tab a restore brought back asks nothing): an automatic try never presses. */
function pressOn(m: { did?: string }): void {
  try { if (typeof m.did === 'string') reach?.press(m.did) } catch { /* the owner's own */ }
}

/**
 * A Check (or the helper update a start runs) of the machine ended: the answer the owner kept for askers is let go of (the list
 * asked for right after is a new look), and one that passed lets go of what the owner kept (reach.ts `stale`, `checked`).
 */
export function noteMachineChecked(did: string, passed = true): void {
  try {
    reach?.stale(did)
    if (passed) reach?.checked(did)
  } catch { /* the owner's own */ }
}

/** The PC is going to sleep: the tries in flight are aborted and the owner's timer stays (reach.ts `suspend`). */
export function suspendMachineReach(): void {
  try { reach?.suspend() } catch { /* the owner's own */ }
}

/** The PC woke: the quick tries afresh, once (reach.ts `resume`). */
export function resumeMachineReach(): void {
  try { reach?.resume() } catch { /* the owner's own */ }
}

/** The machine was removed from the list: every wait on it ends now (reach.ts `forget`). */
export function forgetMachineReach(did: string): void {
  try { reach?.forget(did) } catch { /* the owner's own */ }
}

export function setRemoteHelperDeps(d: RemoteHelperDeps | null): void {
  deps = d
  endsAsked.clear()
  bindCards(null)
  cards = null
  reachPush?.stop()
  reachPush = null
  reach?.stop()
  reach = d ? remoteReach(d) : null
  if (reach) {
    const owner = reach
    reachPush = createReachPush({
      clock: d?.reachClock ?? systemReachClock(),
      machines: () => owner.machines(),
      tabs: () => tabsStanding(),
      cards: () => cardsView(),
      send: (view) => { try { reachSink?.(view) } catch { /* the window's own */ } },
    })
    // 2.1.3-beta.42 (REACH41 PR 5): the left-running cards are waits of the same owner. The list main read of the saved state
    // before this point (cards-note.ts) is handed over as they bind.
    cards = createReachCards({
      reach: owner,
      machineAdded: (did) => { try { return deps?.machines.get(did) !== undefined } catch { return false } },
      sidOf: remoteSessionId,
      pressMachine: retryPressFor,
      changed: () => { reachPush?.changed() },
      log: (m) => { try { d?.log(m) } catch { /* the log is not the cards' */ } },
    })
    bindCards(cards)
  }
}

/** The left-running cards (reach-cards.ts): waits of the owner of the tries, read from the saved state (cards-note.ts). */
let cards: ReachCards | null = null

/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): where the tabs that wait for their machine stand, for the window (shared/reach-view.ts):
 * tab ids only, set by each tab's own start (RemoteSessionOptions.onStanding), on the tab's transport part (TransportPart.standing)
 * and gone with the tab. A tab that is not kept is never here.
 */
let reachPush: ReachPush | null = null
let reachSink: ((view: ReachView) => void) | null = null

function setStanding(sessionId: string, s: DriverStanding | null): void {
  const before = transportOf(sessionId)?.standing ?? null
  if (before === s) return
  setTransport(sessionId, 'standing', s)
  try { reachPush?.changed() } catch { /* the window's own */ }
}

function tabsStanding(): Pick<ReachView, 'waiting' | 'taken' | 'ended' | 'notMade' | 'check'> {
  const out = { waiting: [] as string[], taken: [] as string[], ended: [] as string[], notMade: [] as string[], check: [] as string[] }
  // A tab that waits and that the owner parked alone (its own attach failed three times in a row while its machine answered).
  const parked = new Set(reach?.parked() ?? [])
  for (const [id, part] of transportParts()) {
    const s = (part as TransportPart).standing
    // A program's own exit, shown while linked, is the tab's alone to show (as on this computer): in no list of the window's.
    if (s === null || s === 'exited') continue
    ;(s === 'waiting' ? out.waiting : s === 'taken' ? out.taken : s === 'ended' ? out.ended : out.notMade).push(id)
    if (s === 'waiting' && parked.has(id)) out.check.push(id)
  }
  return out
}

/** The app's window listens for the view of the machines tabs wait for (ipc/pty-handlers.ts); none: nobody does. */
export function setRemoteReachSink(sink: ((view: ReachView) => void) | null): void {
  reachSink = sink
  if (sink) { try { reachPush?.changed() } catch { /* the window's own */ } }
}

/** The view now: what a window that reloaded reads. */
export function remoteReachView(): ReachView {
  return reachPush?.current() ?? EMPTY_REACH_VIEW
}

/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): the press on a tab of another machine (the status line's Reconnect, the toast's Check). It
 * only attaches or says what the tab's own control is; it never starts a program. Answers: `started` (a tab that waits for its
 * machine: the owner tries it now; a session another connection took: taken back in place, on the same terminal and holder; an
 * attached tab: its link made again to the same holder), `linked` (attached already), `ended` (its session is over there),
 * `restart` (a kept tab with no live terminal and no standing, so nothing the app can attach to: its start ended with nothing started,
 * or its machine was removed while it waited; the tab's own Restart, the user's own start, is the way on; a session another connection
 * took never answers it), `gone` (not a tab of another machine, or it is closing).
 *
 * 2.1.3-beta.42 (REACH41 PR 5): an id that is no tab may be a left-running card main read from its own saved state (cards-note.ts): it
 * answers `started` (its machine is tried now, or looked at again), `ended` (its session is over there: the window's own start, on the
 * card's conversation, is the way on) or `gone` (an id main did not read, or a card of a machine this app has not added). The press
 * never starts anything for a card either; the machine is named by main's own record of the card, never by the window.
 */
export function pressRemoteTab(sessionId: string): HeldReconnectAnswer {
  const part = transportOf(sessionId)
  if (!part) return pressCard(sessionId)
  const stand = part?.standing ?? null
  if (stand === 'ended' || stand === 'exited') return 'ended'
  if (stand === 'notMade') return 'restart'
  const open = part?.open
  if (stand === 'waiting') {
    // A tab whose helper update waits for its machine (helper-update.ts waitOnOwner) has no terminal of its own yet: its machine is the update's.
    const did = open?.hostDid ?? keptOn.get(sessionId) ?? (part?.started instanceof HelperUpdateWait ? part.started.waitDid : undefined)
    if (!did) return 'gone'
    retryPressFor(did)
    return 'started'
  }
  // Another connection took the session: the terminal stayed, its link off, and the press attaches the SAME holder again, in place.
  if (stand === 'taken') return open?.retake() ? 'started' : 'gone'
  // Attached: the connection is closed and made again to the same holder (nothing is held or launched).
  if (open) return open.linkUp ? (open.linkAgain() ? 'started' : 'linked') : 'gone'
  // A kept tab with no live terminal and no standing: its start ended with nothing started (a refusal of its own), or its machine was
  // removed while it waited. Its Restart is the way on. A tab that is not kept is not the press's (its Check and Restart are as they were).
  return part?.started && keptOn.has(sessionId) ? 'restart' : 'gone'
}

/** A press on a waiting tab is the user's own: its machine's quick tries afresh, now, and a refused saved password asked again (pressOn, retryPressOn). */
function retryPressFor(did: string): void {
  const d = deps
  let m: RemoteMachineRecord | undefined
  try { m = d?.machines.get(did) } catch { m = undefined }
  if (d && m) retryPressOn(d, { host: m.host, port: m.port, user: m.user, did })
  else pressOn({ did })
}

/**
 * 2.1.3-beta.42 (lane REACH41, PR 2): the ONE owner of trying a machine again for every tab of this app (reach.ts). A look
 * is the helper's list mode over the plugged-in runner; the machine's list is told (machineSessions), once for each look
 * that was not aborted. The tab in front settles first.
 */
let reach: Reach | null = null

/** The owner of the tries the app's tabs wait on (none before the deps are plugged in: a tab then makes its own). */
function remoteReach(d: RemoteHelperDeps): Reach {
  // PR 6: the machines whose address is being read for the record now (one read at a time for a machine).
  const reading = new Set<string>()
  const recordOf = (did: string): RemoteMachineRecord | undefined => { try { return d.machines.get(did) } catch { return undefined } }
  const ping = d.reachPing
  const toward = d.reachAddress
  return createReach({
    clock: d.reachClock ?? systemReachClock(),
    look: async (did, signal) => {
      const m = d.machines.get(did)
      if (!m) return null
      const listing = await listKept({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m, signal)
      return { listing, ...(signal.aborted ? {} : { view: machineSessions(did, listing) }) }
    },
    addresses: systemAddresses,
    front: () => getActiveSessionId(),
    label: (did) => { try { return d.machines.get(did)?.host ?? did } catch { return did } },
    givenUp: (did) => noteLinkGivenUp(did),
    // A look that listed: the machine's record that only did not reach it reads reachable again.
    reached: (did, seen) => {
      try { d.machines.noteLookAnswered(did) } catch { /* an older store, or the record's own */ }
      // The cards of the machine are as new as this answer (the window coming to the front looks again only when it is old), and a Ready
      // card that the list no longer holds is Ended by it, whoever asked for the list.
      try { cards?.looked(did, seen) } catch { /* the cards' own */ }
    },
    // What the window reads of the machines tabs wait for changed (reach-push.ts compares and sends on change only).
    changed: () => { reachPush?.changed() },
    // 2.1.3-beta.42 (PR 6): the one ping of an outage, to the record's host (host-ping.ts refuses anything that is not a host and runs
    // a fixed argv, never a shell), and this computer's address towards the machine with the one its record remembers (reach-address.ts:
    // a UDP socket connected to it, which sends nothing). The addresses go to the window only, through the view; never the log.
    // (Each is the app's own wiring's to give, never this file's to import: where the deps do not carry them the owner has no ping, no
    // address read and nothing to remember, and no test that plugs the remote helper in starts a process or resolves a name.)
    ...(ping ? {
      ping: async (did: string, signal: AbortSignal) => {
        const m = recordOf(did)
        return m ? ping(m.host, signal) : null
      },
    } : {}),
    ...(toward ? {
      address: async (did: string, signal: AbortSignal) => {
        const m = recordOf(did)
        if (!m) return null
        let now: string | null
        try { now = await toward(m.host, m.port, signal) } catch { return null }
        return now === null ? null : { now, was: m.seenFrom ?? null }
      },
      // A success of the machine (a look that listed, a Check that passed, a link): the record keeps this computer's address towards it,
      // when it differs. The log line of a write (machines.ts noteSeenFrom) names the machine and never an address.
      succeeded: (did: string) => {
        if (typeof d.machines.noteSeenFrom !== 'function' || reading.has(did)) return
        const m = recordOf(did)
        if (!m) return
        reading.add(did)
        void (async () => {
          try {
            const now = await toward(m.host, m.port)
            if (now !== null) d.machines.noteSeenFrom(did, now)
          } catch { /* the address is a hint: a read or a write that fails costs nothing */ } finally { reading.delete(did) }
        })()
      },
    } : {}),
    log: d.log,
  })
}

/** 2.1.3-beta.38 fix round (the remote cutover, ADR-046): why this run of the
 *  app has no remote machines at all (ipc/remote-machines-handlers.ts: a dev
 *  or end-to-end data root that is not a full path gives their records no
 *  file, so the deps are never plugged in), or null. The handlers register
 *  at start-up in the task that makes the window (src/main/index.ts), before
 *  the window can ask for any spawn, so a start in the app finds either the
 *  deps or this, and no SSH tab of such a run starts. */
let machinesUnavailable: string | null = null

export function setRemoteMachinesUnavailable(why: string | null): void {
  machinesUnavailable = why
}

/**
 * 2.1.3-beta.31 (plan step L10.2): each added machine's
 * `user@host:port` and whether it is a Windows machine (its record's
 * flavour, which Add's probe set), for the remote OS rule
 * (shared/remote-os.ts) that the spawn's door and End ask for every SSH tab
 * (ipc/pty-handlers.ts). The read goes through
 * RemoteMachines.list(), which writes a new records file (this install's id
 * and no machine) when there is none: on an install where nothing made it
 * yet (the Machines page's state is read only when something asks for it),
 * the first SSH spawn or End after the deps are plugged in makes it.
 * Nothing else is written. None before the deps are
 * plugged in, and none when the records do not read: each config then keeps
 * its own value, as before.
 */
export function machineSystems(): MachineSystem[] {
  const d = deps
  if (!d) return []
  try {
    return d.machines.list().map((m) => ({ target: sshTargetText({ username: m.user, host: m.host, port: m.port }), windows: m.flavour === 'windows' }))
  } catch {
    return []
  }
}

/**
 * 2.1.3-beta.30 (plan step L6.6; lane L6's second fix round, review MAJOR
 * F5(a)): every tab's start through the helper on machine `o.machine`, told
 * back a Windows hold's job reading that disagrees with the machine's
 * record (session.ts jobReadingChange). That start ends and says Press
 * Check, and the record is corrected here (machines.ts noteJobReading), so
 * the machine's next start and its card read the hold's own word. A record
 * that cannot be written is said in the log; the start ends either way.
 */
function helperPtyOf(d: RemoteHelperDeps, o: Omit<ConstructorParameters<typeof RemoteHelperPty>[0], 'onJobReading'>): RemoteHelperPty {
  const m = o.machine
  return new RemoteHelperPty({
    ...o,
    ...(reach ? { reach } : {}),
    onJobReading: (reading) => {
      try { d.machines.noteJobReading(m.did, reading) } catch (err) { d.log(`[remote-helper] ${m.host}: its record's job reading was not corrected (${(err as Error).message})`) }
    },
  })
}

/** S2.8: what this module keeps of each tab, one part of the tab's record
 *  (session-directory.ts transportPartOf): made by the first write of one of
 *  its facts, let go of when it holds none, each fact let go of at its own
 *  points, as the store it replaces was. `open`: the tab's terminal through
 *  the helper while it is open (before S2.8 the store openTabs). `started`:
 *  the terminal of the tab's latest start that went through the helper, until
 *  the tab is closed or started again, or that terminal is killed: a start
 *  that failed at once (its terminal over, no longer open) still has no SSH
 *  flow, and a tab that started nothing has its note here, or its wait for
 *  its machine's helper update (before S2.8 startedThroughHelper). `held`:
 *  how the helper holds the session its latest start through the helper
 *  started (HelperHold, below), until the tab's next such start or the
 *  renderer's kill door (before S2.8 heldAs). 2.1.3-beta.42 (lane REACH41, PR 3), two more facts of the tab, on its record and not
 *  in a store of this file's own: `standing`, where the tab stands for the window while it waits for its machine, took, or has
 *  nothing to attach to (shared/reach-view.ts; set by the tab's own start, so a tab that is not kept never has one), kept across a
 *  Restart (the new start sets it again) and gone at the tab's close. */
interface TransportPart { open: RemoteHelperPty | null; started: IPty | null; held: HelperHold | null; standing: DriverStanding | null }
function transportOf(sessionId: string): TransportPart | null {
  return transportPartOf<TransportPart>(sessionId)
}
const holdsNothing = (part: TransportPart): boolean =>
  part.open === null && part.started === null && part.held === null && part.standing === null
/** The tab's `fact` is `value` now; a write that leaves its part holding nothing lets go of the part. */
function setTransport<K extends keyof TransportPart>(sessionId: string, fact: K, value: TransportPart[K]): void {
  const part = value === null ? transportOf(sessionId) : transportPartOf(sessionId, (): TransportPart => ({ open: null, started: null, held: null, standing: null }))
  if (!part) return
  part[fact] = value
  if (holdsNothing(part)) dropTransportPart(sessionId)
}
/** The tab's `fact` goes only while it is still `terminal`: an earlier start's late exit or kill touches nothing of a newer start's. */
function letGoOf(sessionId: string, fact: 'open' | 'started', terminal: IPty): void {
  if (transportOf(sessionId)?.[fact] === terminal) setTransport(sessionId, fact, null)
}
/** The renderer's kill door (T1, forgetRemoteHelperTab): the tab's route mark
 *  and how the helper held it go; its open terminal is its own exit's or its
 *  kill's to let go of. */
function forgetStart(sessionId: string): void {
  const part = transportOf(sessionId)
  if (!part) return
  part.started = null
  part.held = null
  if (holdsNothing(part)) dropTransportPart(sessionId)
}
/** The open tabs' terminals through the helper. */
function openTerminals(): RemoteHelperPty[] {
  const out: RemoteHelperPty[] = []
  for (const [, part] of transportParts()) {
    const open = (part as TransportPart).open
    if (open) out.push(open)
  }
  return out
}
/** Plan 2.1.3-beta.32 (L9.3): each sign-in tab of a Claude account (the default
 *  provider's), by app session id, to the account it signs in, until the tab is
 *  closed; a Restart keeps it. A tab that has ended stays here (it is kept,
 *  with its reason). Its close, with no other sign-in tab of the account left,
 *  closes the account's sign-in window (account-web/sign-in-link.ts): nothing
 *  that window shows can finish once the CLI that would take its code is gone. */
const signInTabs = new Map<string, string>()
/** 2.1.3-beta.39 (lane LEG39, PR 1): a tab through the helper that is
 *  attached to its session under tmux (its start's step found the session and
 *  said so: tmux-reattach.ts): how that session is ended (End; a Restart of
 *  the tab), and the window's word that it is not under tmux once it has been. */
interface UnderTmux {
  end(): Promise<SshEndRemoteResult>
  left(): void
}
/** 2.1.3-beta.19: each SSH tab's last path this run, by app session id,
 *  until the tab is closed: `kept` through the helper until it is ended (an
 *  SSH Persistent tab's), `clock` through it with the away clock, and
 *  (2.1.3-beta.39) an UnderTmux once the tab attached to its session under
 *  tmux, back to `clock` when that session is ended. Read by `===` and
 *  `has`, so an UnderTmux is read as neither word. */
const lastPath = new Map<string, 'kept' | 'clock' | UnderTmux>()
/** The tabs the last restore brought back (their saved mark, if any, comes
 *  with their spawn): one with no mark reads as tmux. */
const restoredTabs = new Set<string>()
/** The machine that keeps each kept tab's session, by app session id, for
 *  the flow state's catch-up. */
const keptOn = new Map<string, string>()
/** The kept tabs whose terminal attached at least once this run, by app session id, until the tab is closed: only such a tab, one a restore brought back, or one opened by Re-attach launches again on its conversation when its kept session is gone; a tab whose first start failed starts fresh. */
const keptShown = new Set<string>()
/** 2.1.3-beta.25: the tabs with the away clock (whose
 *  Connection is SSH) whose terminal attached at least once this run, by app
 *  session id, until the tab is closed. A Restart ends such a tab's holder,
 *  so its next start launches again on its conversation (`--resume <id>`,
 *  the one its own events and statuses named; with none known a new one,
 *  said in the tab: never the newest); a tab whose first start failed
 *  starts fresh. */
const clockShown = new Set<string>()
/** 2.1.3-beta.25 phase 2: the conversation each tab's CLI is on, by app
 *  session id, as its provider read it from the tab's newest hook event that
 *  named one (ProviderRemoteLaunch.conversationOf), or, until one does, the
 *  one a restored tab was saved on (its spawn's `resume`, kept at its first
 *  start this run, whether or not that start starts anything), with the
 *  tab's folder on its machine; until the tab is closed. A Restart keeps it, so the
 *  tab's next launch carries on with it, and each save of the app's tabs
 *  writes it to the tab's record (remoteTabResumeTarget), so a tab the next
 *  run restores carries on with it too. 2.1.3-beta.42 (PARI42 PR 4, D4): the tab's
 *  status line names it too, once it shows tokens (ProviderRemoteLaunch.conversationOfStatus),
 *  for a tab whose hook events were never heard; `did` is the machine it was learned on
 *  (none for a restored tab's saved one: its config's own machine), and a start on another
 *  machine lets it go rather than put it on that machine's launch line. The same record holds, as `empty`,
 *  the conversation the tab's CLI has just begun and has no turn in yet (ProviderRemoteLaunch.emptyConversationOf:
 *  Claude Code's SessionStart at a start or a /clear), until a turn or a status with tokens names a conversation
 *  for the tab, the tab starts a new conversation on purpose, or it is closed (a Restart keeps it): a tab in it has
 *  nothing to lose at its next start, so no word is said (conversation-word.ts), and a status that names it with a
 *  stale figure is not taken for a conversation with a transcript. A record with an `empty` and no `id` is a tab
 *  that has no conversation to carry on yet. */
const conversations = new Map<string, TabConversation>()
interface TabConversation { id: string | null; cwd: string; did?: string; empty?: string }
/** L5.2; plan D32: the tabs that asked for a new conversation
 *  at main's spawn door (a Switch Account's "Start a new conversation",
 *  the spawn option `freshConversation`), by app session id, until a hook
 *  event of the tab names a conversation (the new one) or the tab is
 *  closed. The door lets go of the kept conversation at once, before any
 *  refusal (fresh-conversation.ts). But a start that is refused (its
 *  provider is off, another copy of its config runs, its account is not
 *  signed in there) leaves the tab with no conversation of its own, and a
 *  later plain Restart would carry on with the conversation the tab was on:
 *  the one the user chose not to carry on. So every start of the tab until it
 *  has one of its own begins a new conversation, as the asked one would have.
 *  It can only remove a resume, never add one. */
const freshAsked = new Set<string>()
/** beta.33 lane V5: each tab's start's account, and the
 *  carry of its workflow journals a Switch Account that carried its
 *  conversation armed (journals.ts), until the tab is closed. */
const journalCarries = new RemoteJournalCarries((msg) => deps?.log(msg))
onFreshStart((sessionId, options) => {
  conversations.delete(sessionId)
  // Only a start through here can take it, so only a tab on another machine keeps it.
  if ((options as { readonly ssh?: unknown }).ssh) freshAsked.add(sessionId)
})

/** A conversation id as the spawn's `resume` carries one (pty-handlers.ts
 *  checks the same shape); the provider's launch checks its own again. */
const SAVED_CONVERSATION_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** The conversation this app session's tab is on (see `conversations`);
 *  undefined when none is known. */
export function remoteTabConversation(sessionId: string): string | undefined {
  return conversations.get(sessionId)?.id ?? undefined
}

/** The same as a save's resume target (session-resume-enrich.ts
 *  getProviderResumeTarget): the conversation and the tab's folder on its
 *  machine. The next run hands it back with the restored tab's spawn
 *  (RemoteSpawnOptions.resume); only its id is used there. */
export function remoteTabResumeTarget(sessionId: string): { uuid: string; cwd: string } | undefined {
  const c = conversations.get(sessionId)
  return c?.id ? { uuid: c.id, cwd: c.cwd } : undefined
}

/** How many open tabs go through the helper on machine `did` (Remove waits for none). */
export function remoteTabsOn(did: string): number {
  let n = 0
  for (const p of openTerminals()) if (p.machineDid === did) n++
  return n
}

/** True while this app session's tab was last started through the helper,
 *  also once that start has failed, until the tab is closed or started again
 *  (the SSH flow overlay is not shown for it). */
export function isRemoteHelperTab(sessionId: string): boolean {
  return !!transportOf(sessionId)?.started
}

/** 2.1.3-beta.21 (ADR-032; plan block 5.1): what the paste route
 *  (src/main/paste/helper-route.ts) needs of an open tab through the helper:
 *  whether the clipboard stand-in serves its CLI, the key its launch gave
 *  for the CLI's image paste, and its picture to its session's folder on the
 *  machine by file.put (the name it took and its hash back, never a path).
 *  Lane MACP41 (stage 6): `standIn` is true when the tab's holder takes its
 *  pictures (it offers `picture`, or is kept from before with `clipboard` or
 *  `wayland`), `pngOnly` when the CLI reads the clipboard itself through a
 *  socket a holder kept from before made for it (Codex: a PNG only), and
 *  `notAvailable` says why the tab takes none, when it knows. */
export interface RemoteTabPaste {
  readonly standIn: boolean
  readonly key: PasteKey | undefined
  readonly pngOnly?: boolean
  readonly notAvailable?: string
  readonly oldHolder?: boolean
  /** Its machine is a Mac whose macOS asks before a picture is used. */
  readonly asksFirst?: boolean
  put(bytes: Buffer, kind: 'png' | 'jpg'): Promise<{ name: string; sha256: string; press?: PictureKey }>
  shown(): void
}

/** The paste of this app session's open tab through the helper, or null:
 *  no such tab open now. */
export function remoteTabPaste(sessionId: string): RemoteTabPaste | null {
  const pty = transportOf(sessionId)?.open
  if (!pty) return null
  const notAvailable = pty.pasteNotAvailable
  let m: RemoteMachineRecord | undefined
  try { m = deps?.machines.get(pty.machineDid) } catch { m = undefined }
  const asksFirst = m?.os === 'Darwin' && macAsksFirst(m.release?.version)
  return {
    standIn: pty.pasteStandIn, key: pty.imagePasteKey,
    ...(asksFirst ? { asksFirst: true as const } : {}),
    put: (bytes, kind) => pty.putPicture(bytes, kind),
    // 2.1.3-beta.44: a picture that has shown at the prompt of a Mac that asks is noted on the tab's machine; one shown on
    // an older macOS is not, so what its newer one asks is still said beforehand.
    shown: () => {
      if (!asksFirst) return
      try { deps?.machines.notePictureShown(pty.machineDid) } catch { /* an older store, or the record's own */ }
    },
    ...(pty.pasteByPngOnly ? { pngOnly: true } : {}),
    ...(notAvailable !== undefined ? { notAvailable } : {}),
    ...(pty.pasteOldHolder ? { oldHolder: true } : {}),
  }
}

/** 2.1.3-beta.44: the reads of the conversation files of this app session's open tab through the helper, or undefined. */
export function remoteTabConversationFiles(sessionId: string): ConversationFiles | undefined {
  return transportOf(sessionId)?.open?.conversationFiles
}

/** 2.1.3-beta.21 (ADR-032): the holder's screen read of this app session's
 *  open tab through the helper (RemoteHelperPty screenRead), for the Claude
 *  package's clipboard paste to read its placeholder there; undefined when
 *  no such tab is open, or its connection reads no screen now. */
export function remoteTabScreen(sessionId: string): (() => Promise<HeldScreenRows>) | undefined {
  return transportOf(sessionId)?.open?.screenRead
}

/** The tab was closed or restarted (the renderer's kill door): its start is
 *  forgotten. A close also forgets its path (2.1.3-beta.19); a Restart keeps
 *  it, so the tab starts again on the path it started on. */
export function forgetRemoteHelperTab(sessionId: string, restart = false): void {
  // 2.1.3-beta.39 (lane LEG39, PR 1): a Restart of a tab attached to its
  // session under tmux ends that session first; the tab's next start is a new
  // session of the helper's, which never attaches, and waits for the End.
  if (restart) endUnderTmuxAtRestart(sessionId)
  // 2.1.3-beta.42: a tab closed or restarted waits no more on the machine's owner of the tries.
  reach?.leave(sessionId)
  setStanding(sessionId, null)
  forgetStart(sessionId)
  if (restart) return
  closedSignInTab(sessionId)
  forgetHelperUpdateTab(sessionId)
  lastPath.delete(sessionId)
  restoredTabs.delete(sessionId)
  freshAsked.delete(sessionId)
  keptOn.delete(sessionId)
  keptShown.delete(sessionId)
  clockShown.delete(sessionId)
  conversations.delete(sessionId)
  statusModels.delete(sessionId)
  promptsSeen.delete(sessionId)
  programRestarts.delete(sessionId)
  journalCarries.forget(sessionId)
}

/** The Ends asked in this run, each a machine and a session there. */
const endsAsked = new Set<string>()

/** 2.1.3-beta.39 (lane LEG39, PR 1): ends tab `sessionId`'s tmux session on
 *  machine `m` through the migration's ender (upgrade/end-left-tmux.ts): one
 *  exec over the runner, signed in by the machine's own record. Says what it
 *  came to as the End's result; never throws. A saved password the machine
 *  refused is tried again at the first End of a session only (endsAsked). */
async function endTmuxOf(d: RemoteHelperDeps, m: RemoteMachineRecord, sessionId: string): Promise<SshEndRemoteResult> {
  const asked = `${m.did} ${sessionId}`
  const again = endsAsked.has(asked)
  endsAsked.add(asked)
  try {
    const r = await endTmuxSession({ runner: d.runner }, sessionId, { host: m.host, port: m.port, user: m.user }, again)
    if (r.kind === 'ended') {
      d.log(`[remote-helper] ${sessionId}: its tmux session on ${m.user}@${m.host}:${m.port} was ended`)
      return { outcome: 'completed' }
    }
    d.log(`[remote-helper] ${sessionId}: its tmux session on ${m.user}@${m.host}:${m.port} was not ended (${r.why})`)
  } catch (err) {
    d.log(`[remote-helper] ${sessionId}: its tmux session on ${m.user}@${m.host}:${m.port} was not ended (${(err as Error).message})`)
  }
  return { outcome: 'failed' }
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 1): End for a tab attached to its session under
 * tmux (the close dialog's End, the toast's End): the tmux session is ended on
 * its machine, and the tab's own session of the helper's ends with it (its
 * attach returns). Read the moment it is called, as every End is (the
 * ssh:endRemote handler, which nothing may precede): the renderer's kill
 * follows at once. Null for any other tab: a tab not attached (a new tab, a
 * kept one, one whose session was gone when it started, one not marked yet).
 */
export function endRemoteTmuxTab(sessionId: string): Promise<SshEndRemoteResult> | null {
  const path = lastPath.get(sessionId)
  return typeof path === 'object' ? path.end() : null
}

/**
 * 2.1.3-beta.40 (lane LEG39, PR 6, review round 1): End for a session an
 * earlier build left running under tmux with no tab open (Remove of a Remote
 * Resumable card): ended through the migration's ender on the machine `target`
 * names, over its own sign-in. No exec for a target that is not an added
 * machine, or is a Windows machine (no tmux there): 'no-target', said in the
 * log, and the window tells the user how to end it by hand. Never throws.
 */
export async function endLeftTmuxSession(target: { host: string; port: number; username: string }, sessionId: string): Promise<SshEndRemoteResult> {
  const d = deps
  if (!d) return { outcome: 'no-target' }
  let m: RemoteMachineRecord | undefined
  try { m = d.machines.findByTarget(target) } catch { m = undefined }
  if (!m || m.flavour === 'windows') {
    d.log(`[remote-helper] ${sessionId}: its tmux session was not ended: ${target.username}@${target.host}:${target.port} is ${m ? 'a Windows machine' : 'not an added machine'}`)
    return { outcome: 'no-target' }
  }
  return endTmuxOf(d, m, sessionId)
}

/** A Restart of tab `sessionId` (forgetRemoteHelperTab): where it is still attached to its session under tmux (no End has completed), that session is ended (the End in flight, or a new try where one failed), the window is told the tab is not under tmux, and the tab's next start waits for the End. */
function endUnderTmuxAtRestart(sessionId: string): void {
  const path = lastPath.get(sessionId)
  if (typeof path !== 'object') return
  lastPath.set(sessionId, 'clock')
  path.left()
  waitBeforeNextStart(remoteSessionId(sessionId), path.end().then(() => undefined))
}

/** A sign-in tab was closed (not restarted): its account's sign-in window goes
 *  too, unless another sign-in tab of that account is still there (it may be
 *  the one the window shows, or a kept one a Restart starts again). A tab
 *  that ended signed in closed the window at its end already; this is then a
 *  close of nothing. */
function closedSignInTab(sessionId: string): void {
  const profileId = signInTabs.get(sessionId)
  if (profileId === undefined) return
  signInTabs.delete(sessionId)
  for (const other of signInTabs.values()) if (other === profileId) return
  notifyRemoteSignInDone(profileId)
}

/** The tabs whose next start follows a Restart of their CLI
 *  on its machine (restartRemoteProgram), by app session id, until that
 *  start (or the tab's close). */
const programRestarts = new Set<string>()

/**
 * Restart Claude Code, or Codex, on its machine (ADR-030):
 * the tab's CLI on its machine is ended and started again, so an update
 * installed there since it started is applied, and the tab carries on its
 * conversation. The renderer asks this, then restarts the tab as a Restart
 * does (its kill, then its start): that kill ends the session there
 * whatever its kind (RemoteHelperPty.endAtRestart; an SSH Persistent tab's
 * Restart otherwise attaches to it again), and that start launches the CLI
 * again on the conversation the tab is on (`--resume <id>`, the id its own
 * events and statuses named; with none known a new conversation, said in the
 * tab, never the newest one in the folder), with the tab's account, folder and options, never
 * attaching to the session that ran (replaceKept). Refused, with why, for a
 * tab not open through the helper now, a plain terminal or a sign-in tab,
 * and one whose CLI has not shown yet. Nothing is ended here.
 *
 * 2.1.3-beta.42 (PARI42 PR 4, D5): a tab with no link now (its terminal ended, or its start started nothing) that this app has
 * started or restored takes the mark too: it has nothing open to end through, so the tab's next start ends a CLI still kept for it
 * on its machine first (replaceKept) and launches one, as a live tab's Restart does; it no longer attaches to that CLI. A tab this
 * app knows nothing of, and a sign-in tab, are refused as before. `mark` false takes the mark (and a live tab's end at its kill)
 * back: the Restart did not go after this said ok, so a Reconnect or a plain Restart finds the session kept as it was.
 */
export function restartRemoteProgram(sessionId: string, mark = true): RemoteActionResult {
  if (!mark) {
    programRestarts.delete(sessionId)
    transportOf(sessionId)?.open?.keepAtRestart()
    return { ok: true, message: 'Not restarting its CLI on its machine.' }
  }
  const open = transportOf(sessionId)?.open
  if (!open) {
    if (signInTabs.has(sessionId) || !(lastPath.has(sessionId) || restoredTabs.has(sessionId) || transportOf(sessionId) !== null)) {
      return { ok: false, message: 'This tab is not running through the session helper now, so nothing on its machine can be restarted from it. Use Restart.' }
    }
    // End asked, or a kill still waiting for a write owed to its session: the tab is going, and no mark is left on it.
    if (remoteSessionEnding(remoteSessionId(sessionId))) return { ok: false, message: 'This tab is being ended on its machine, so its CLI cannot be restarted from it now.' }
    programRestarts.add(sessionId)
    deps?.log(`[remote-helper] ${sessionId}: its CLI is restarted on its machine at the user's ask (no link now: a session still kept there for it is ended first, and the CLI launched again on its conversation)`)
    return { ok: true, message: 'Restarting its CLI on its machine.' }
  }
  const name = open.program
  if (name === null) return { ok: false, message: 'This tab runs no Claude Code or Codex on its machine. Use Restart.' }
  if (!open.endAtRestart()) return { ok: false, message: `${name} has not started on its machine in this tab yet, or the tab is closing. Use Restart.` }
  programRestarts.add(sessionId)
  deps?.log(`[remote-helper] ${sessionId}: ${name} is restarted on its machine at the user's ask (its session there is ended, and it is launched again on its conversation)`)
  return { ok: true, message: `Restarting ${name} on its machine.` }
}

/** 2.1.3-beta.34 (Restart session v2): whether the tab is open through the
 *  session helper on its machine now. */
export function runsThroughRemoteHelper(sessionId: string): boolean {
  return !!transportOf(sessionId)?.open
}

/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, D4): the install
 * step of a restart with an update waiting, on the machine the tab runs on,
 * through its session helper (program-update.ts updateOnMachine). The
 * machine and the CLI are the open tab's own when it runs through the
 * helper now; else the machine named by
 * `did`, which must be one added here, and the CLI `providerId`. Its
 * version, its folder and its path come from main's own records, never
 * from the renderer. Nothing is ended here: the restart follows an ok. Once
 * the step passed, the machine is checked again, so its record (the CLI's
 * path and version, which the next launch uses) is the new one.
 */
export async function updateRemoteProgram(sessionId: string, providerId: string, did: string | undefined, version: string | null): Promise<ProgramUpdateResult> {
  const d = deps
  if (!d) return { ok: false, reason: UPDATE_FAILURE_WORDS.noHelper, line: UPDATE_FAILURE_WORDS.noHelper }
  const open = transportOf(sessionId)?.open
  // A tab in a container runs a program the container has: the app installs nothing in it, and an install on its machine would change a program the tab does not run.
  if (open?.inContainer) return { ok: false, reason: UPDATE_FAILURE_WORDS.container, line: 'A program in a container is installed in the container, not by the app: install or update it there, then restart the session' }
  const machineDid = open ? open.machineDid : did
  const provider = (open ? open.programProvider : null) ?? providerId
  let m: RemoteMachineRecord | undefined
  try { m = machineDid ? d.machines.get(machineDid) : undefined } catch { m = undefined }
  if (!m) return { ok: false, reason: UPDATE_FAILURE_WORDS.noHelper, line: UPDATE_FAILURE_WORDS.noHelper }
  const result = await updateOnMachine({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m, provider, version)
  if (!result.ok) {
    d.log(`[remote-helper] ${sessionId}: the install step on ${result.machine ?? 'its machine'} failed (${result.reason}): ${cleanLogText(result.line, 200)}`)
    return result
  }
  try { await d.machines.check(m.did) } catch (err) { d.log(`[remote-helper] ${sessionId}: the Check after the install step did not run (${(err as Error).message})`) }
  return result
}

/** The tabs a restore brought back (pty:tabsRestored, 2.1.3-beta.19): an SSH
 *  Persistent one that starts with no mark is attached to its session under
 *  tmux through the helper (2.1.3-beta.39; restoredTabs is what tells such a
 *  tab from a new one). */
export function noteRestoredRemoteTabs(tabs: ReadonlyArray<{ id: string }>): void {
  for (const t of tabs) restoredTabs.add(t.id)
}

/** Where a restored SSH tab stands before it starts (restoredTabStanding). */
export type RestoredTabStanding = 'reattach' | 'notPersistent' | 'notKeptThere' | 'notKept' | RouteReason

/**
 * 2.1.3-beta.34 (lane UH): where an SSH tab
 * that an after-update restore brought back stands before it starts, for the
 * restore notice. `reattach`: its start goes back to the session its machine
 * kept for it, its session helper's (a tab with the mark: `marked`) or
 * tmux's (an SSH Persistent tab with no mark, to a machine that is not a
 * Windows one: the helper attaches to it (`tmux` on the route); the restore's
 * own probe says when that session is gone).
 * Otherwise why not: `notPersistent` (its config's Connection is SSH, which
 * nothing keeps), `notKeptThere` (its machine ends a session with its
 * connection: the route's no re-attach), `notKept` (the helper starts it
 * anew, or the route gave no reason this knows), or the reason the route
 * gives (route.ts ROUTE_WHY's key: a tab that starts nothing). The route is asked
 * as remoteHelperPty asks it at the tab's start, with nothing taken that
 * only a start takes (a Retry press), so
 * nothing is started, asked, taken or written here. A CLI tab's only: a
 * Terminal only tab is never kept (persistentTab). Never throws.
 */
export function restoredTabStanding(sessionId: string, tab: { ssh: SSHOptions; configId?: string; provider?: string; marked: boolean }): RestoredTabStanding {
  const d = deps
  const ssh = tab.ssh
  // An assistant this version does not have: nothing is kept for its tab here, and none of Claude Code's route is taken in its place.
  if (unknownAssistantOf(tab.provider) !== undefined) return 'notKept'
  if (!persistentTab(ssh, false)) return 'notPersistent'
  if (!d) return 'notKept'
  const providerId = PROVIDER_IDS.find((p) => p === tab.provider) ?? DEFAULT_PROVIDER_ID
  const helperOnly = tryGetProvider(providerId)?.remoteLaunch?.helperOnly === true
  const marked = tab.marked || lastPath.get(sessionId) === 'kept'
  let route: Route
  try {
    // 2.1.3-beta.38 (the remote cutover): no switch to read first.
    const machine = d.machines.findByTarget(ssh)
    const noTmux = machine?.flavour === 'windows'
    const cleansUp = machine !== undefined && logoutCleanUp(machine) === 'on'
    // No tmux session to attach this tab to: a Windows machine has none, nor has a tab whose id the name gate refuses.
    const noSession = noTmux || tmuxSidOf(sessionId) === null
    route = routeSshTab({
      platform: d.platform,
      ssh,
      shellOnly: false,
      machine,
      bundledSha256: d.bundledSha256,
      standing: {
        marked,
        restoredUnmarked: !noSession && !lastPath.has(sessionId) && restoredTabs.has(sessionId) && !marked,
        configUnderTmux: !noSession && !marked && sessionLeftUnderTmux(d, ssh, sessionId, cleansUp, false),
      },
      helperOnly,
      ...passwordSignInOf(d, ssh),
      ...(machine !== undefined && !marked && !helperOnly && updateFailedLately(machine.did) ? { otherHelperFailed: true as const } : {}),
    })
  } catch {
    return 'notKept'
  }
  if (route.via === 'helper') return marked || route.tmux ? 'reattach' : route.noReattach === true ? 'notKeptThere' : 'notKept'
  // 2.1.3-beta.38 (the remote cutover): the route's own key, never its words.
  return route.reason
}

/** How the helper holds each tab's session
 *  its latest start started, by app session id, as that start's route said:
 *  `anchored`, from an exec kept open for it (its session ends with that
 *  connection), and `noReattach`, an SSH Persistent tab its machine does not
 *  keep. Absent: neither. Set at each start, forgotten at a Restart or a
 *  close, so the renderer's header pill and persistence chip can say so: the
 *  `held` fact of the tab's transport part (TransportPart). */
type HelperHold = { anchored?: true; noReattach?: true }

/** The flow state of a tab through the helper (src/preload/index.ts types it). */
export type RemoteHelperFlow = { state: string; kept?: { did: string }; nothing?: true; waits?: true; unreached?: true; clear?: true; resumed?: true; running?: true; conversations?: boolean; copyFull?: true } & HelperHold

/** Keeps how the helper holds tab `sessionId`'s session now started (HelperHold). */
function noteHeldAs(sessionId: string, hold: { anchored?: boolean; noReattach?: boolean }): void {
  const as: HelperHold = { ...(hold.anchored === true ? { anchored: true as const } : {}), ...(hold.noReattach === true ? { noReattach: true as const } : {}) }
  setTransport(sessionId, 'held', as.anchored || as.noReattach ? as : null)
}

/** The flow state main answers for a tab through the helper (its catch-up),
 *  and the one each start pushes: with the machine that keeps it, for a
 *  kept tab, `nothing` for one whose start started nothing (a note,
 *  NOTHING_STARTED_FLOW), `waits` beside it for one that waits for its machine's
 *  helper update (nothing started, and nothing refused, #877), and how the helper
 *  holds a started one (its part's held). */
export function remoteHelperFlowState(sessionId: string): RemoteHelperFlow | null {
  const part = transportOf(sessionId)
  const started = part?.started
  if (!started) return null
  const did = keptOn.get(sessionId)
  // 2.1.3-beta.32 (lane L15): a tab waiting for its machine's helper update has started nothing yet either.
  if (started instanceof NoticePty || started instanceof HelperUpdateWait) return { state: SSH_THROUGH_HELPER, ...(did ? { kept: { did } } : {}), nothing: true, ...(started instanceof HelperUpdateWait ? { waits: true as const } : {}) }
  // 2.1.3-beta.44: whether the tab's conversation is copied here (the window offers Transcripts): yes while its holder gives the
  // files, no while its machine is left out or it is attached to one that gives none, and nothing is said while its machine has
  // not answered. And whether a bound was reached.
  const reads = deps?.conversations?.reads(sessionId)
  const copied = reads === false ? false : remoteTabConversationFiles(sessionId) ? true : reads && part?.open?.linkUp ? false : undefined
  return { state: SSH_THROUGH_HELPER, ...(did ? { kept: { did } } : {}), ...part?.held, ...(copied === undefined ? {} : { conversations: copied }), ...(deps?.conversations?.full(sessionId) ? { copyFull: true as const } : {}) }
}

/** 2.1.3-beta.44: push tab `sessionId`'s flow state again (what is kept of its conversation changed). */
export function sendRemoteFlowState(win: OutputWindow, sessionId: string): void {
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, remoteHelperFlowState(sessionId))
}

/** 2.1.3-beta.32 (lane L15): tab `sessionId` waits for the
 *  update of machine `m`'s helper (helper-update.ts), through the helper as
 *  far as the app's other parts can tell, with nothing started yet. */
function helperUpdateWaitOf(win: OutputWindow, d: RemoteHelperDeps, sessionId: string, m: RemoteMachineRecord, opts: { cols: number; rows: number; readShell?: boolean; attachOnly?: boolean; waitsOnOwner?: boolean }): IPty {
  // An update that put this build's helper there reads the machine's
  // accounts again, as a Check that passed does (remote-machines-handlers.ts).
  const onInstalled = (did: string): void => {
    void readRemoteAccounts([did]).catch((err: Error) => d.log(`[remote-helper] ${did.slice(0, 8)}: the accounts after a helper update were not read (${err.message})`))
  }
  // 2.1.3-beta.42 (lane REACH41, PR 4): a tab its machine keeps waits for its machine on the one owner of the tries when its update does not reach it
  // (helper-update.ts), standing waiting for the window as every such tab does; any other tab keeps the failure and its Retry.
  const owner: UpdateOwner | undefined = opts.waitsOnOwner === true && reach
    ? { reach, sid: remoteSessionId(sessionId), stand: (s) => setStanding(sessionId, s), dot: nothingReporter(win, sessionId) }
    : undefined
  const wait = waitForHelperUpdate(win, { machines: d.machines, bundledSha256: d.bundledSha256, log: d.log, onInstalled }, sessionId, m, {
    cols: opts.cols, rows: opts.rows,
    ...(opts.readShell ? { readShell: true } : {}),
    ...(opts.attachOnly ? { attachOnly: true } : {}),
    ...(owner ? { owner } : {}),
  })
  setTransport(sessionId, 'started', wait)
  const kill = wait.kill.bind(wait)
  wait.kill = () => {
    letGoOf(sessionId, 'started', wait)
    kill()
  }
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, remoteHelperFlowState(sessionId))
  return wait
}

/** 2.1.3-beta.26: the flow state of a tab
 *  through the helper that started nothing (a note that says why and the
 *  step): through the helper, as every such tab is, and `nothing`, so the
 *  command bar does not count a partner terminal of that kind as at its shell
 *  and type into its note. */
const NOTHING_STARTED_FLOW = { state: SSH_THROUGH_HELPER, nothing: true } as const

/**
 * 2.1.3-beta.42 (lane REACH41, PR 3: the dot): how one start reports that it has started nothing, in the flow state the window already
 * reads (`nothing`; `unreached` where the machine was not reached, which is red; `clear` when a tab that waited attached). One
 * reporter for each start (its last word is a variable of the closure, not a store): a refusal that follows a not-reached reading
 * clears it first, so the dot reads where the start stands now, not the worst it has been.
 */
function nothingReporter(win: OutputWindow, sessionId: string): (how: 'unreached' | 'refused' | null) => void {
  let last: 'unreached' | 'refused' | null = null
  return (how) => {
    if (how === last || win.isDestroyed()) return
    const did = keptOn.get(sessionId)
    const state = { state: SSH_THROUGH_HELPER, ...(did ? { kept: { did } } : {}) }
    const send = (msg: RemoteHelperFlow): void => { win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, msg) }
    if (last === 'unreached' && how === 'refused') send({ ...state, clear: true })
    last = how
    send(how === null ? { ...state, clear: true } : { ...state, nothing: true, ...(how === 'unreached' ? { unreached: true as const } : {}) })
  }
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 1): whether tab `sessionId`'s own session was
 * left running under tmux (PersistentStanding.configUnderTmux): a tmux entry
 * (or one from before the field had another value) of the left-running
 * registry named by its session id, for the destination the tab reaches; or a
 * Re-attach (`reconnect`), whose resume dropped its entry before this spawn may
 * read it, of a first start this run; or a tab attached to its session already
 * (its `lastPath` is an UnderTmux, until an End completes) that starts again. Until 2.1.3-beta.39 this was any
 * session of the tab's config under tmux (one config, one session); each tab has a session of its own now, and the
 * helper attaches to it by that id, so a new tab of the config is kept as any
 * new tab is.
 *
 * `cleansUp` (a machine whose logind reads `on`): no session the app started
 * under tmux there outlived the connection that started it, and the last
 * run's quit closed every one, so an entry names none. A tab attached to its
 * session this run is no entry: that session exists, wherever logind says.
 */
function sessionLeftUnderTmux(d: RemoteHelperDeps, ssh: SSHOptions, sessionId: string, cleansUp: boolean, reconnect: boolean): boolean {
  const path = lastPath.get(sessionId)
  // A tab attached to its session that starts again with no End between (its pty gone, a Re-attach asked of it) attaches again.
  if (typeof path === 'object') return true
  if (cleansUp) return false
  // A tab already started this run otherwise is no session left running: its own path says where it stands (a Restart after its End starts new).
  if (path !== undefined) return false
  if (reconnect) return true
  let entries: readonly DetachedRemote[] = []
  try { entries = d.registry?.() ?? [] } catch { entries = [] }
  const sid = safeSid(sessionId)
  return entries.some((e) => e.mux !== 'helper' && safeSid(e.sessionId) === sid && e.host === ssh.host && e.username === ssh.username && (e.port ?? 22) === ssh.port)
}

/** The spawn options this reads: pty-manager's own, structurally. */
export interface RemoteSpawnOptions {
  /** The tab's provider; absent: DEFAULT_PROVIDER_ID, as for every spawn. */
  provider?: ProviderId
  ssh?: SSHOptions
  shellOnly?: boolean
  /** An Ask Conductor tab: its Watchdog never arms (#266 MAJOR-5). */
  isAsk?: boolean
  /** 2.1.3-beta.34 (lane NS): the tab's name (TerminalView: its own, else its
   *  config's), which the launch hands the CLI (RemoteLaunchOptions.sessionName). */
  configLabel?: string
  model?: string
  effortLevel?: string
  permissionMode?: string
  extraArgs?: string
  disableAutoMemory?: boolean
  /** 2.1.3-beta.25 phase 2: a Codex session's own options (its config's model,
   *  effort, permissions preset and extra arguments, as pty:spawn checked them). */
  codexOptions?: CodexOptions
  /** The assistant's own entry of the slot, as pty:spawn's door answered it. */
  harnessOptions?: HarnessOptions
  /** 2.1.3-beta.25 phase 2: the conversation a restored tab was saved on
   *  (remoteTabResumeTarget, at the last run's save), on its first start this
   *  run; for a provider that resumes by it (conversationOf), kept for the
   *  tab at that start, whatever the start does, while no hook event of the
   *  tab named one this run. Its id, and its folder for the next save. */
  resume?: { uuid: string; cwd: string }
  /** The user asked to pick the conversation (Restart and pick a
   *  conversation). For a provider that resumes by its hook events
   *  (conversationOf), its CLI's own list there opens
   *  (RemoteLaunchOptions.pickConversation). */
  useResumePicker?: boolean
  /** The saved config the tab was started from (2.1.3-beta.19: its tmux state). */
  configId?: string
  /** The tab's saved mark (2.1.3-beta.19): its session is kept by the helper. */
  remoteVia?: 'helper'
  /** 2.1.3-beta.20 section 3.1.7: the config's account (a profile id of this
   *  computer). Through the helper, it decides which sign-in the tab runs on
   *  there; absent, the machine's own sign-in, as before. */
  profileId?: string
  /** 2.1.3-beta.25 plan phase 4: the account of a provider whose sessions run
   *  under a registry account (Codex), as its spawn names it; it decides the
   *  same for that provider's tab (RemoteAccounts.accountOption). */
  providerAccountId?: string
  /** 2.1.3-beta.20 section 3.1.4 (shared/host-accounts.ts
   *  HOST_SIGN_IN_SPAWN_FIELD): a sign-in tab for `profileId` on the tab's
   *  machine. */
  remoteAccountSignIn?: boolean
  /** 2.1.3-beta.42 (lane REACH41, PR 4): a start that can only attach (ipc/pty-handlers.ts spawnOptionsSchema.attachOnly: a strict
   *  true, with ssh and the kept mark). It is read as exactly `true` and nothing else, and taken only on the route of a tab its
   *  machine keeps (startThroughHelper): it reaches the driver as RemoteSessionOptions.attachOnly, which never holds or launches. */
  attachOnly?: true
}

/** 2.1.3-beta.20 section 3: the providers whose accounts sign in on hosts,
 *  in the registry's order (2.1.3-beta.25 plan phase 4: Claude Code and
 *  Codex), each with its remote accounts, which name their provider. */
export function remoteAccountsProviders(): Array<{ provider: ProviderId; via: RemoteAccounts }> {
  const out: Array<{ provider: ProviderId; via: RemoteAccounts }> = []
  for (const id of PROVIDER_IDS) {
    let via: RemoteAccounts | undefined
    try { via = tryGetProvider(id)?.remoteLaunch?.accounts?.() } catch { via = undefined }
    if (via) out.push({ provider: id, via })
  }
  return out
}

/** The provider whose account folder `profileId` is (its `owns`), or null. */
function accountsOwning(profileId: string): { provider: ProviderId; via: RemoteAccounts } | null {
  return remoteAccountsProviders().find((a) => ownsFolder(a.via, profileId)) ?? null
}

/** 2.1.3-beta.25 phase 4: a tab's account, as its provider's spawn option
 *  names it (RemoteAccounts.accountOption), when it is an id of an account
 *  folder's shape; undefined otherwise (the machine's own sign-in). */
export function tabAccountId(via: Pick<RemoteAccounts, 'accountOption'>, options: Pick<RemoteSpawnOptions, 'profileId' | 'providerAccountId'>): string | undefined {
  const id = via.accountOption === 'providerAccountId' ? options.providerAccountId : options.profileId
  return typeof id === 'string' && ACCOUNT_PROFILE_RE.test(id) ? id : undefined
}

/** What main says of a provider's CLI and where its sign-in is ended with the
 *  service (RemoteAccounts.cliName, endItThere; Claude Code's when absent). */
function cliOf(via: Pick<RemoteAccounts, 'cliName'>): string {
  return via.cliName ?? 'Claude Code'
}
function endItThereOf(via: Pick<RemoteAccounts, 'endItThere'>): string {
  return via.endItThere ?? END_IT_THERE
}

/** What a window must offer for the tab's output. */
export interface OutputWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, ...args: unknown[]): void }
}

/** The terminal's own variables for the launch: the app's light or dark
 *  scheme (COLORFGBG, host-color-scheme.ts),
 *  so the CLI draws for the tab's background. */
export function remoteTerminalEnv(settings: Readonly<Record<string, unknown>> | null, systemPrefersDark: () => boolean): Record<string, string> {
  const theme = typeof settings?.theme === 'string' ? settings.theme : undefined
  // The system is asked only when the theme follows it.
  return { COLORFGBG: colorFgBgValue(resolveHostColorScheme(theme, theme === 'system' ? systemPrefersDark() : true)) }
}

/** #862: where a start's launch gives its CLI a second name of the account's folder, the same launch on the folder's
 *  own name, for a start whose folder does not take it (RemoteTabAccount.plain); nothing otherwise. */
function ownNameLaunch(folder: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'>, planOn: (folder: Pick<RemoteLaunchOptions, 'configDir'>) => RemoteLaunchPlan): { plain?: { plan: RemoteLaunchPlan; spec: RemoteLaunchPlan['spec'] } } {
  if (folder.cliConfigDir === undefined) return {}
  const plan = planOn({ configDir: folder.configDir })
  return { plain: { plan, spec: plan.spec } }
}

/**
 * The tab's launch on machine `m`, from its provider's remote launch (`via`):
 * the tab's saved options and the settings this start read, whether the app
 * serves its tools to it (`tools`), the helper's commands for session `sid`,
 * and every host read not made yet (the session's driver reads them and asks
 * the launch again before the holder starts: ./session.ts). Throws, saying
 * why, when a host read or a session file the launch names cannot be given to
 * the host, or the launch names a variable the session helper's launch sets
 * itself; the tab then starts nothing and says its state (or, when it is marked as kept
 * by the helper, the step). `launchAs`: the
 * account's own folder on the host and a sign-in tab's sign-in (2.1.3-beta.20
 * section 3), the conversation the tab is on, or the user's ask to pick
 * one (2.1.3-beta.25 phase 2), and that the tab names an account.
 */
export function remoteLaunchOf(via: ProviderRemoteLaunch, m: RemoteMachineRecord, options: RemoteSpawnOptions, settings: Readonly<Record<string, unknown>> | null, systemPrefersDark: () => boolean, sid: string, cols: number, rows: number, tools = false, resumes = false, launchAs: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir' | 'signIn' | 'conversation' | 'pickConversation' | 'skillsOff' | 'accountChosen'> = {}, sudoToken?: string, tmuxName?: string): RemoteLaunchPlan {
  const remotePath = options.ssh?.remotePath
  const sessionName = launchSessionName({ configLabel: options.configLabel, isAsk: options.isAsk, extraArgs: options.extraArgs })
  const provider = options.provider ?? DEFAULT_PROVIDER_ID
  const takesEntry = !!(tryGetProvider(provider)?.spawnPart as SpawnPartWithOptions | undefined)?.parseEntry
  const launchOptions: RemoteLaunchOptions = {
    // 2.1.3-beta.20 section 3: the account's own folder on the host, and a sign-in tab's sign-in.
    ...(launchAs.configDir ? { configDir: launchAs.configDir } : {}),
    // #862: the name its CLI is given it by, where the caller made one there (accountLaunchFolder).
    ...(launchAs.cliConfigDir ? { cliConfigDir: launchAs.cliConfigDir } : {}),
    ...(launchAs.signIn ? { signIn: launchAs.signIn } : {}),
    // A tab that names an account: its launch is asked about the project's settings there, named as this machine.
    ...(launchAs.accountChosen ? { accountChosen: true, machineName: machineName(m) } : {}),
    // 2.1.3-beta.25 phase 2: the conversation the tab's hook events named, for its provider's resume.
    ...(launchAs.conversation ? { conversation: launchAs.conversation } : {}),
    // Review round 2: a Restart and pick a conversation, for its provider's own list there.
    ...(launchAs.pickConversation === true ? { pickConversation: true } : {}),
    // 2.1.3-beta.34 (lane NS): the tab's name, at every start; none for a sign-in tab.
    ...(sessionName !== null && !launchAs.signIn ? { sessionName } : {}),
    model: options.model,
    effortLevel: options.effortLevel,
    permissionMode: options.permissionMode,
    extraArgs: options.extraArgs,
    disableAutoMemory: options.disableAutoMemory,
    // The assistant's own options: its entry of the slot, for one whose package takes one, and then no block of
    // another's. 2.1.3-beta.25 phase 2: else a Codex session's own options.
    ...(takesEntry ? ownEntry(options, provider) : options.codexOptions ? { codexOptions: options.codexOptions } : {}),
    // `resumes`: a marked tab whose kept session is gone launches again on
    // its conversation (2.1.3-beta.19), as a reconnect does: one whose
    // terminal attached this run, one a restore brought back, or one opened
    // by Re-attach (remoteHelperPty); so does the Restart of a tab with the
    // away clock whose terminal attached this run (2.1.3-beta.25);
    // a tab whose first start failed starts fresh.
    reconnect: !!options.ssh?.reconnect || resumes,
    cwd: remoteCwd(remotePath, m.home),
    settings,
    tools,
    ...(launchAs.skillsOff?.length ? { skillsOff: launchAs.skillsOff } : {}),
  }
  const own = via.hostReads(launchOptions, m)
  // A start on an added account reads the user's own settings file too, for the program's settings part (ADR-068),
  // and the account's own where that file is the program's, unless its launch reads them already. Asked by the app for
  // every program whose accounts have the part, not by each.
  const onAccount = launchAs.configDir && !launchAs.signIn ? launchAs.configDir : null
  const reads = [...own]
  for (const also of onAccount ? [userSettingsReadOf(via.accounts?.()), accountSettingsReadOf(via.accounts?.(), m, onAccount)] : []) {
    if (also && !reads.some((r) => r.from === also.from && r.path === also.path)) reads.push(also)
  }
  if (reads.length > HOST_READS_MAX) throw new Error(`its provider asks for more than ${HOST_READS_MAX} files on the host`)
  for (const r of reads) {
    const why = hostReadProblem(r)
    if (why) throw new Error(`its provider asks for a host file that cannot be read (${why})`)
  }
  const helper = remoteHelperCommands(m, sid)
  const notRead: RemoteHostFile[] = reads.map((r) => ({ from: r.from, path: r.path, content: null }))
  const first = via.launch(launchOptions, m, helper, notRead)
  if (first.files.length > 0) sessionFilesInput(first.files)
  // 2.1.3-beta.25 phase 2: its CLI's name, for the tab's notes.
  const name = tryGetProvider(provider)?.displayName
  // 2.1.3-beta.26 (ADR-030 D8): its config's post-connect
  // command, run in its login shell before the CLI (none when only spaces).
  const postCommand = options.ssh?.postCommand
  const preLaunch = postCommand !== undefined && postCommand.trim() !== '' ? { command: postCommand, name: name ?? 'Claude Code' } : undefined
  // 2.1.3-beta.26: the sudo answer's variables beside the
  // command, when the tab's start made a token for its saved sudo password.
  const sudo = preLaunch && sudoToken ? sudoLaunchOf(helper, sudoToken) : undefined
  // 2.1.3-beta.21: the session's own folder, whose bin/ the clipboard stand-in's scripts go in (made by the holder since 2.1.3-beta.42).
  const spec = remoteLaunchSpec(m, first, remoteTerminalEnv(settings, systemPrefersDark), remotePath, cols, rows, helper.folder, preLaunch, sudo, tmuxName)
  // 2.1.3-beta.39 (lane LEG39, PR 3): the file a Windows machine's post-connect command runs from.
  const ownFiles = postConnectFilesOf(m, preLaunch?.command, false)
  // PARI42 PR 9 (scope 5.8): the run that renews the tab's saved limits, declared with the launch and built as the line of a tab with
  // no post-connect command and no tmux step, so neither the command, its variables nor the sudo ones are in it.
  const limitsReading = via.limitsReading?.(launchOptions, m, helper) ?? undefined
  const reading = limitsReading ? remoteLaunchSpec(m, limitsReading, remoteTerminalEnv(settings, systemPrefersDark), undefined, cols, rows) : undefined
  return {
    provider, ...(name ? { name } : {}), via, options: launchOptions, helper, reads, first,
    spec: reading ? { ...spec, reading: { argv: reading.argv, env: reading.env, ...(reading.line !== undefined ? { line: reading.line } : {}) } } : spec,
    ...(ownFiles.length > 0 ? { ownFiles } : {}), ...(limitsReading ? { limitsReading } : {}),
  }
}

/**
 * 2.1.3-beta.26 (ADR-030 parity row Containers and sudo): the
 * sudo answer a tab's start gives its launch: a new token for this start,
 * with the sudo password its config saves, when it has a post-connect
 * command (`command`, as its launch runs it) and the password can be passed
 * on (sudoSecretFits: 1 to 1024 bytes, no line end). Otherwise none, and
 * sudo in the command asks in the terminal, as before.
 */
export function sudoAnswerOf(ssh: Pick<SSHOptions, 'sudoPassword'> | undefined, command: string | undefined, token: () => string = newSudoToken): { token: string; secret: string } | undefined {
  const secret = ssh?.sudoPassword
  if (typeof secret !== 'string' || command === undefined || command.trim() === '' || !sudoSecretFits(secret)) return undefined
  return { token: token(), secret }
}

/**
 * 2.1.3-beta.39 (lane LEG39, PR 2, review fix): sudoAnswerOf, for a launch on `m`, only where the machine's post-connect command runs in
 * sh text (the sh family, and any login shell the machine's own sh runs it for): that is where the launch carries the answer's variables
 * (SUDO_STEP is sh text). On fish, csh and tcsh and on the Windows shells it carries none, so no token is made and no secret is kept
 * for that start: a sudo in the command asks in the terminal.
 */
export function sudoAnswerFor(m: Parameters<typeof postConnectShell>[0], ssh: Pick<SSHOptions, 'sudoPassword'> | undefined, command: string | undefined, token?: () => string): { token: string; secret: string } | undefined {
  const runsIn = postConnectShell(m)
  if (runsIn !== 'sh' && runsIn !== 'other') return undefined
  return sudoAnswerOf(ssh, command, token)
}

/** The launch's side of a sudo answer: its token, and the helper's path, the
 *  store and the session on the machine (remoteHelperCommands). */
export function sudoLaunchOf(helper: Pick<RemoteHelperCommands, 'helperPath' | 'store' | 'sid'>, token: string): SudoLaunch {
  return { token, helperPath: helper.helperPath, store: helper.store, sid: helper.sid }
}

/**
 * The SSH branch's one question: this tab through the session helper, which
 * is the only path an SSH tab has (2.1.3-beta.40: the old SSH path is
 * deleted). One log line says why. Nothing here throws into the spawn: records
 * that do not read start nothing, and the tab says its state (2.1.3-beta.38,
 * the remote cutover); so does a run whose deps are not plugged in, or whose
 * remote machines' handlers never registered (machinesUnavailable).
 */
export function remoteHelperPty(win: OutputWindow, sessionId: string, options: RemoteSpawnOptions, cols: number, rows: number): IPty {
  const pty = startThroughHelper(win, sessionId, options, cols, rows)
  // S2.8: this door answered (session-directory.ts LaunchFacts): the helper took the tab, or a note stands for a start that started nothing.
  sayLaunch(sessionId, { route: 'remote-helper' })
  return pty
}
/** remoteHelperPty's answer, its route said there. */
function startThroughHelper(win: OutputWindow, sessionId: string, options: RemoteSpawnOptions, cols: number, rows: number): IPty {
  // Each start asks the route again; what it keeps from the last one is the
  // tab's path (lastPath) and its mark, so a tab stays on the path it started on.
  setTransport(sessionId, 'started', null)
  // This start follows a Restart of the tab's CLI on its machine (taken once, whatever it starts).
  const replacing = programRestarts.delete(sessionId)
  // A start of a tab that asked for a new conversation and has
  // none of its own yet (freshAsked) is one that asks for it again: it
  // resumes none, whatever the start before it did.
  if (freshAsked.has(sessionId) && !startsFresh(options)) options = { ...options, freshConversation: true } as RemoteSpawnOptions
  const d = deps
  const ssh = options.ssh
  // 2.1.3-beta.20 section 3.1.4: a sign-in tab only ever goes through the helper.
  // 2.1.3-beta.42 (REACH41 PR 4): a start that can only attach starts nothing here: a sign-in tab runs a program, and the door refuses the pair too.
  if (ssh && options.remoteAccountSignIn === true) return options.attachOnly === true ? machinesUnavailableNotStarted(win, sessionId, ATTACH_ONLY_REFUSED, cols, rows) : signInPty(win, sessionId, options, ssh, cols, rows)
  // The launch is the tab's provider's, asked through the registry by its id.
  const providerId = options.provider ?? DEFAULT_PROVIDER_ID
  const provider = tryGetProvider(providerId)
  // 2.1.3-beta.25 phase 2 (decided Q1): a tab whose provider runs on another
  // machine through the helper only (Codex).
  const helperOnly = provider?.remoteLaunch?.helperOnly === true
  // L5.2; plan D32: a start that begins a new conversation (a
  // Switch Account's "Start a new conversation": the spawn option
  // `freshConversation`, true only) lets go of the conversation the tab was
  // on, so it is neither resumed below nor saved for the next run. It can
  // only remove a resume (fresh-conversation.ts), never add one.
  const fresh = startsFresh(options)
  if (fresh) conversations.delete(sessionId)
  // A config's New conversation each time ('when-started'): the conversation is
  // left out of this launch, and let go of only once a new session runs
  // (onRunning below), so an attach, or a start that never happens, keeps it.
  const whenStarted = startsWhenStarted(options)
  // Review round 2: a restored tab's saved conversation is the tab's from its
  // first start this run, before anything decides whether the tab can start:
  // a start that starts nothing (a machine not checked, and the rest) keeps it for the next save and the next Restart, as one that
  // starts does, while no hook event of the tab has named another.
  if (ssh && provider?.remoteLaunch?.conversationOf && !conversations.get(sessionId)?.id) {
    const saved = savedConversation(resumeUnlessFresh(options, options.resume))
    const savedCwd = options.resume?.cwd
    if (saved && typeof savedCwd === 'string' && savedCwd !== '') conversations.set(sessionId, { ...conversations.get(sessionId), id: saved, cwd: savedCwd })
  }
  // 2.1.3-beta.38 fix round (the remote cutover, ADR-046): a run with no
  // remote machines starts no SSH tab on either path. Nothing starts, and the
  // tab says its state (Launch not made), as a launch the helper could not
  // make does, a helper-only one too.
  if (ssh && !d && machinesUnavailable !== null) return machinesUnavailableNotStarted(win, sessionId, machinesUnavailable, cols, rows)
  // Its deps are plugged in early in the start, on every system from
  // 2.1.3-beta.30 (ipc/remote-machines-handlers.ts).
  if (!ssh) throw new Error('remoteHelperPty is asked for an SSH tab only')
  // Its deps are plugged in early in the start, on every system from 2.1.3-beta.30 (ipc/remote-machines-handlers.ts).
  if (!d) return helperOnly ? helperOnlyNotStarted(win, sessionId, HELPER_NOT_READY, 'Restart in a moment', cols, rows) : notStarted(win, sessionId, HELPER_NOT_READY, 'Restart in a moment', cols, rows)
  let settings: Record<string, unknown> | null
  try {
    settings = d.settings()
  } catch {
    settings = null
  }
  // 2.1.3-beta.26: a plain terminal is never kept (shared/ssh-persistent.ts persistentTab).
  const persistent = persistentTab(ssh, options.shellOnly === true)
  // A tab's mark (2.1.3-beta.19): its saved record's, or its last start's this run.
  const marked = persistent && (options.remoteVia === 'helper' || lastPath.get(sessionId) === 'kept')
  const startsNothing = (r: Extract<Route, { via: 'nothing' }>): IPty => {
    // A kept tab, a helper-only one and any other tab each say so in their
    // own words.
    d.log(marked
      ? `[remote-helper] ${sessionId}: nothing started, because its session is kept by the session helper and ${r.why}`
      : helperOnly
        ? `[remote-helper] ${sessionId}: nothing started, because its provider (${provider?.displayName ?? providerId}) runs on other machines through the session helper only and ${r.why}`
        : `[remote-helper] ${sessionId}: nothing started, because ${r.why}`)
    // 2.1.3-beta.38: a tab its machine's failed helper update holds (route
    // reason oldHelper) tries the update again at its next start (Retry).
    if (!marked && !helperOnly && r.reason === 'oldHelper') retryNextStart(sessionId)
    // 2.1.3-beta.38 (the remote cutover, ADR-046): the tab's terminal says its
    // state and its action (routeStateLine: "Needs helper: Install"), and its
    // toast says them with the action's button and the whole reason on its
    // title (sayRouteNote). Its fix round: a helper-only tab too, for a
    // reason the map's state is true of (mappedFor). A kept tab says its
    // step: what mends it is its kept session's (End it, MARKED_STEP), never
    // the map's action.
    const mapped = !marked && (!helperOnly || mappedFor(r.reason, r.step))
    const note = new NoticePty(mapped
      ? routeStateLine(r.reason)
      : marked
        ? `This tab's session is kept by the session helper on its machine, and it cannot be opened now: ${r.why}. Next: ${r.step}.`
        : `This tab runs on its machine through the session helper only, and it cannot start now: ${r.why}. Next: ${r.step}.`, cols, rows)
    if (mapped) sayRouteNote(win, sessionId, r.reason, r.why)
    setTransport(sessionId, 'started', note)
    // Its note reaches the tab as a helper tab's output does (counted the
    // same way), through the one output pipeline (noteOutput).
    noteOutput(win, sessionId, note)
    if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, NOTHING_STARTED_FLOW)
    return note
  }
  /** Where the helper cannot take the tab for `why` (its launch could not be
   *  made: reason `launch`): it starts nothing and says its state, or a kept
   *  or helper-only tab `step`. */
  const cannotTake = (why: string, step: string): IPty => startsNothing({ via: 'nothing', reason: 'launch', why, step })
  // 2.1.3-beta.38 (the remote cutover): the remote sessions switch, read
  // here first until then, is gone; a value an earlier build saved is never
  // read (settings are read above for the launch's scheme and aliases only).
  // 2.1.3-beta.32 (lane L15): read once for this start: it is Retry after
  // its update failed.
  const retryPress = takeRetryPress(sessionId)
  let route: Route
  try {
    const machine = d.machines.findByTarget(ssh)
    sayLaunch(sessionId, { machine: machine?.did ?? null }) // S2.8: the machine this launch resolved
    // On a machine whose logind reads `on`, only a session this run started is under tmux (configUnderTmux startedOnly).
    const cleansUp = machine !== undefined && logoutCleanUp(machine) === 'on'
    // 2.1.3-beta.30 (plan step L5.6): a Windows machine has no tmux, so no session of
    // its is under tmux there to keep a tab for.
    // 2.1.3-beta.39 (lane LEG39, PR 1): a tab whose id the name gate refuses
    // has no tmux session to attach to (the step needs a name): it is no tab
    // under tmux, whatever else says so, and starts as any new tab does.
    const noTmux = machine?.flavour === 'windows' || tmuxSidOf(sessionId) === null
    const standing: PersistentStanding | undefined = persistent
      ? {
          marked,
          // A restored tab with no mark, not started since (the route reads it with the machine's logind).
          restoredUnmarked: !noTmux && !lastPath.has(sessionId) && restoredTabs.has(sessionId) && options.remoteVia !== 'helper',
          configUnderTmux: !noTmux && !marked && sessionLeftUnderTmux(d, ssh, sessionId, cleansUp, ssh.reconnect === true),
        }
      : undefined
    route = routeSshTab({
      platform: d.platform,
      ssh,
      shellOnly: options.shellOnly === true,
      machine,
      bundledSha256: d.bundledSha256,
      ...(standing ? { standing } : {}),
      helperOnly,
      // 2.1.3-beta.26: a saved password signs in through the app's askpass.
      ...passwordSignInOf(d, ssh),
      // 2.1.3-beta.32 (lane L15 review, MINOR): a tab started within
      // UPDATE_FAILED_HOLD_MS of a failed update there makes no new attempt;
      // a kept or helper-only tab still tries (and shows Retry). 2.1.3-beta.38
      // (the remote cutover): it starts nothing and says Helper update
      // failed, with Retry (its next start, which tries again).
      ...(machine !== undefined && !marked && !helperOnly && !retryPress && updateFailedLately(machine.did) ? { otherHelperFailed: true as const } : {}),
      // 2.1.3-beta.39 (lane LEG39, PR 3): this run read its ssh shell already.
      ...(machine !== undefined && shellReadThisRun(machine.did) ? { shellRead: true as const } : {}),
    })
  } catch (err) {
    return cannotTake(`the session helper's records could not be read (${(err as Error).message})`, HELPER_ONLY_STEP.launch)
  }
  if (route.via === 'nothing') return startsNothing(route)
  // 2.1.3-beta.42 (lane REACH41, PR 4): the spawn flag `attachOnly` (a strict `true`, anything else is no flag) makes this start one
  // that only attaches to the session its machine keeps for the tab, and says so when there is none: it never holds, launches or ends
  // anything (session.ts RemoteDriver.attachOnly). It is taken only on the route of a tab its machine keeps, where a start can attach
  // (keptRouteHere); any other route starts nothing with it and says why (the tab's own note: Launch not made for a tab with no kept mark),
  // whatever the window sent: the window can only take a start's rights away.
  const attachOnly = options.attachOnly === true
  const keptHere = keptRouteHere(route, sessionId, marked)
  if (attachOnly && !keptHere) return cannotTake(ATTACH_ONLY_REFUSED, MARKED_STEP.restart)
  // 2.1.3-beta.32 (lane L15): another helper file there. The
  // tab waits while the app installs this build's, with no user step, then
  // starts again by its own Restart (helper-update.ts), which attaches a kept
  // session again; a failed update says so, with Retry (2.1.3-beta.38: for
  // every tab, as for a kept one before).
  // 2.1.3-beta.39 (lane LEG39, PR 3): so does a tab whose machine's record does not name its ssh shell
  // (Route.readShell): the update's Check reads it, then the tab starts again.
  if (route.otherHelper || route.readShell) {
    // Lane L15 review (MAJOR): the update's ssh may ask for a key passphrase
    // or a password as the tab's own start would (below): Retry is the
    // user's press (as Check), a tab the user opens (or re-attaches) opens
    // the asking window, and a restored one asks nothing.
    if (retryPress) retryPressOn(d, route.machine)
    else if (!restoredTabs.has(sessionId) || ssh.reconnect === true) askingOn(d, route.machine)
    // 2.1.3-beta.42 (REACH41 PR 4): a start that can only attach stays so through the update; a tab its machine keeps (its kept mark, until it is ended,
    // on the machine itself) waits on the owner of the tries where the update does not reach it, never for Retry.
    return helperUpdateWaitOf(win, d, sessionId, route.machine, { cols, rows, ...(route.readShell ? { readShell: true } : {}), ...(attachOnly ? { attachOnly: true } : {}), ...(keptHere ? { waitsOnOwner: true } : {}) })
  }
  const m = route.machine
  // 2.1.3-beta.39 (containers under machines): a tab in a container is launched from a provisional record of
  // its machine until its container is opened (session.ts ContainerStart), and from the container's own then.
  // Its folder is the container's; its post-connect command (2.1.3-beta.39, lane CPC39) runs first on the MACHINE, as
  // a step session of its own (route.step, containerStepOf), and is no part of the container's launch; its sudo password
  // is the engine's, with no answer made for the container, and none for the step; it has no account on the machine, no review there,
  // and no carried journals (named gaps, ADR-054).
  const run = route.container
  const mm = run ? provisionalRecord(m) : m
  // 2.1.3-beta.39 (containers under machines): a container config whose session an earlier build left under tmux is
  // attached to on its machine (route.ts, `tmux.containerConfig`): the launch is the tmux lane's step alone (it ends the
  // launch, after an attach and on the none mark, so no command and no CLI run), and what the container route gives its
  // tab goes nowhere there: no command of the config's (a docker line is the way into the container, never run on the
  // machine), no sudo answer (the saved sudo password is the engine's, never a machine session's), no account read on the
  // machine and no review there. The start after the none mark has no tmux standing and takes the container route.
  const containerTmux = route.tmux?.containerConfig === true
  const apart = run !== undefined || containerTmux
  // 2.1.3-beta.39 (lane CPC39): the config's own command is the step's, run on the machine before the container (route.step); the container's launch carries none.
  const sshHere: SSHOptions = run ? { ...ssh, remotePath: run.folder ?? '~', postCommand: undefined, sudoPassword: undefined } : containerTmux ? { ...ssh, postCommand: undefined, sudoPassword: undefined } : ssh
  // The config's folder may exist only inside the container (the 2.1.2 path made it with a `cd` after the container hop), so the
  // machine may have none of it, and a holder asked to spawn into a missing folder fails before the step runs: no attach, no none
  // mark, and the user's Restart then takes the container route beside the old CLI still under tmux. The step ends the launch before
  // any wrapper's `cd`, so a container config's tmux launch needs no folder: `~` is the machine's home. Only that launch: the
  // conversation bookkeeping below (`sameFolder`, `keepingConversation`) keeps reading the config's folder, as the container route
  // after the none mark does, and a tab that is not a container config keeps its own folder as the launch's cwd.
  const launchSsh: SSHOptions = containerTmux ? { ...sshHere, remotePath: '~' } : sshHere
  // 2.1.3-beta.26: a tab the user opens (or re-attaches) may
  // ask them for a key passphrase or a password; a tab a restore brought back
  // asks nothing (askpass.ts: it uses what is held, or says sign-in is needed).
  if (!restoredTabs.has(sessionId) || ssh.reconnect === true) askingOn(d, m)
  const kind: HolderKind = route.kind
  // 2.1.3-beta.39 (lane LEG39, PR 1): a tab under tmux attaches to its session
  // by the fixed step at the head of its launch (tmux-reattach.ts), given the
  // tmux session's name only through the gate; a name the gate refuses has no
  // tmux standing at all (noTmux below), so its tab routes as any new tab.
  const tmuxName = route.tmux ? tmuxSidOf(sessionId) ?? undefined : undefined
  // Its holder starts from an exec kept open for the tab.
  const anchored = route.anchored === true
  // Launched again on its conversation when its kept session is gone: only a
  // marked tab that showed its session this run, was restored, or is a Re-attach.
  // 2.1.3-beta.25: and a tab with the away clock that
  // showed its session this run (its Restart ended that holder).
  // And an SSH Persistent tab its machine cannot keep (no
  // re-attach), as a kept one: its session ends with the tab, a quit or a
  // lost connection, so its next start carries on its conversation once it
  // showed it this run, was restored, or is a Re-attach.
  // Never a start that begins a new conversation (`fresh`).
  const resumes = !fresh && !whenStarted && (marked || route.noReattach === true
    ? (marked ? keptShown : clockShown).has(sessionId) || restoredTabs.has(sessionId) || ssh.reconnect === true
    : !persistent && clockShown.has(sessionId))
  // 2.1.3-beta.26: a plain terminal is its machine's login shell, with nothing of its provider.
  if (options.shellOnly === true) return plainTerminalPty(win, d, sessionId, ssh, m, settings, cols, rows, cannotTake, anchored, route.container, route.step)
  if (!provider?.remoteLaunch) return cannotTake(`its provider (${provider?.displayName ?? providerId}) has no launch through the session helper`, marked ? MARKED_STEP.end : HELPER_ONLY_STEP.launch)
  const remote = provider.remoteLaunch
  let pty: RemoteHelperPty
  let restoredStart = false
  let firstCommand: string | undefined
  /** The account this start named (its provider's spawn option), if any. */
  let namedAccount: string | undefined
  /** Whether the launch carries an id or the CLI's own list to carry on with (the package's resume arguments are not empty). */
  let carriesOn = false
  /** Whether what the launch carries is the CLI's own list (a pick), not an id. */
  let opensList = false
  /** Whether the tab's conversation had just begun, with no turn in it, BEFORE this start (its provider said so: emptyConversationOf).
   *  Read before the launch: this start's own CLI sets the mark too, and its SessionStart can be heard before the first attach (a link
   *  that dropped between the launch and the attach has its missed events replayed ahead of the answer), where it would hide the word. */
  let emptyBefore = false
  /** The conversation the tab was on before this start. */
  let before: string | null | undefined
  try {
    // The app's tools go to the tab only while it serves them (asked once, at the start).
    let tools = false
    try { tools = d.signals?.toolsServed() === true } catch { tools = false }
    let skillsOff: readonly string[] = []
    try { skillsOff = d.signals?.skillsOff?.() ?? [] } catch { skillsOff = [] }
    // 2.1.3-beta.25 phase 2: for a provider that resumes by its hook events,
    // the conversation this tab's hook events named (kept across a Restart),
    // else the one a restored tab was saved on (kept at the top). Review
    // round 2: a Restart and pick a conversation opens its CLI's own list
    // there instead, never that one.
    const pick = !!remote.conversationOf && options.useResumePicker === true
    const held = conversations.get(sessionId)
    emptyBefore = held?.empty !== undefined
    before = held?.id
    const kept = remote.conversationOf && !pick && !whenStarted ? resumeUnlessFresh(options, held?.id ? { id: held.id, cwd: held.cwd, ...(held.did ? { did: held.did } : {}) } : undefined) : undefined
    // A provider that resumes by id only in
    // the folder the conversation ran in (Claude Code) is handed it only for
    // a launch in that folder; a reconnect elsewhere begins a new conversation
    // there (2.1.3-beta.42: never the newest one in the folder).
    const sameFolder = !kept || remote.resumesInItsFolder !== true || kept.cwd === remoteCwd(sshHere.remotePath, mm.home)
    if (!sameFolder) d.log(`[remote-helper] ${sessionId}: its conversation ran in another folder on its machine, so this start does not resume it by id`)
    // 2.1.3-beta.42 (PARI42 PR 4, D4): an id learned on another machine is never put on this one's launch line, and is let go.
    const sameMachine = !kept?.did || kept.did === mm.did
    if (!sameMachine) {
      d.log(`[remote-helper] ${sessionId}: its conversation was learned on another machine, so this start does not resume it by id`)
      // Its empty mark, if any, is the tab's own and stays.
      const { empty } = held ?? {}
      if (empty !== undefined && held) conversations.set(sessionId, { id: null, cwd: held.cwd, empty })
      else conversations.delete(sessionId)
    }
    const conversation = kept && sameFolder && sameMachine ? kept.id : undefined
    opensList = pick
    // 2.1.3-beta.26: one sudo token for this start, in both
    // launches a tab on an account may run.
    // None for a container config (its saved password is the engine's), on the container route and on the tmux route alike.
    const sudo = apart ? undefined : sudoAnswerFor(mm, ssh, ssh.postCommand)
    // A launch that attaches under tmux (tmuxName) starts no program, so it names no chosen account: nothing of the
    // project's settings is read for it, and nothing in them refuses it.
    const launchFor = (machine: RemoteMachineRecord, account: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'> = {}): RemoteLaunchPlan =>
      remoteLaunchOf(remote, machine, { ...options, ...(apart ? { ssh: launchSsh } : {}), provider: providerId }, settings, d.systemPrefersDark, remoteSessionId(sessionId), cols, rows, tools, resumes, { ...account, ...(namedAccount && tmuxName === undefined ? { accountChosen: true } : {}), ...(conversation ? { conversation } : {}), ...(pick ? { pickConversation: true } : {}), skillsOff }, sudo?.token, tmuxName)
    const launchOn = (account: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'> = {}): RemoteLaunchPlan => launchFor(mm, account)
    // 2.1.3-beta.20 section 3.1.7: the config's account decides. Its launch
    // on its own folder there, and the same on the machine's own sign-in;
    // the start's read of the machine picks one, or starts nothing.
    const accounts = apart ? undefined : remote.accounts?.()
    // 2.1.3-beta.25 phase 4: the account as its provider's spawn names it (Codex: its registry id).
    const profileId = accounts ? tabAccountId(accounts, options) : undefined
    namedAccount = profileId
    const folder = accounts && profileId ? accountLaunchFolder(accounts, m, profileId) : undefined
    const plan = folder ? launchOn(folder) : launchOn()
    // 2.1.3-beta.44: a ticked machine's start takes the account's setup token. Not where a command of the config's runs first
    // (it would be in that command's environment, and on some shells in a file of its own), nor a start that attaches under tmux.
    const setup = tmuxName === undefined && setupTokenReaches(options.ssh) ? remote.setupToken : undefined
    const setupTokenFor = d.setupTokenFor
    const tokenOf = {
      ...(setup && setupTokenFor && profileId
        ? { setupToken: async () => { const t = await setupTokenFor(profileId, m.did); return t ? { name: setup.envVar, value: t.token, clears: setup.clears(), email: t.email } : null } }
        : {}),
      ...(remote.setupToken ? { tokenSession: () => tokenSessionAddress(d, sessionId, m.did) } : {}),
    }
    // 2.1.3-beta.42 (PARI42 PR 4, D4): whether this start carries anything to carry on with (an id, or the CLI's own list), by the
    // package's own rule asked with the options the launch itself got (the plan's: its `reconnect` is the ssh option or `resumes`), so the
    // decision cannot drift from the arguments: a start meant to carry on that carries nothing begins a new conversation, never the
    // newest one in the folder, and the tab says so (onRunning below).
    carriesOn = (remote.resumeArgs?.({ conversation: plan.options.conversation, reconnect: plan.options.reconnect, pickConversation: plan.options.pickConversation }) ?? []).length > 0
    let account: RemoteTabAccount | undefined
    if (accounts && profileId && folder) {
      const own = launchOn()
      account = { profileId, via: accounts, signIn: false, ...tokenOf, own: { plan: own, spec: own.spec }, ...ownNameLaunch(folder, launchOn), notice: (n) => sendNotice(win, n), aliases: accountAliasesOf(settings) }
    }
    // 2.1.3-beta.44: what the session says is copied here, filed under the machine; nothing for a launch that names no files.
    const format = plan.first.conversationFiles?.format
    const copied = (signals: RemoteSignalDeps): RemoteSignalDeps => (format && d.conversations
      ? d.conversations.watch(signals, {
        appId: sessionId, did: m.did, provider: providerId, format, cwd: remoteCwd(sshHere.remotePath, mm.home), configLabel: options.configLabel ?? 'default',
        ...(options.configId ? { configId: options.configId } : {}), ...(profileId ? { profileId } : {}), accountKey: tkAccountKey(providerId as TkProvider, profileId),
      })
      : signals)
    // 2.1.3-beta.42 (lane REACH41, PR 3): a restored tab's first start, read before this start makes its mark (lastPath).
    restoredStart = restoredTabs.has(sessionId) && !lastPath.has(sessionId)
    pty = helperPtyOf(d, {
      appPtyId: sessionId,
      machine: mm,
      installId: d.machines.installId(),
      runner: d.runner,
      spec: plan.spec,
      plan,
      kind,
      ...(run ? { container: containerStartOf(d, win, sessionId, m, run, ssh.sudoPassword, (dm) => { const rebuilt = launchFor(dm); return { plan: rebuilt, spec: rebuilt.spec } }) } : {}),
      ...(run && route.step && run.postCommand !== undefined ? { step: containerStepOf(d, sessionId, m, run.postCommand, route.step, settings, cols, rows) } : {}),
      ...(anchored ? { anchored: true } : {}),
      // 2.1.3-beta.42 (PARI42 PR 5, D8): a sign-in inside the session (its provider's notice) reads this machine once, and the tab takes the
      // account found, with the usage source of the launch the start made (the driver's current plan: a tab bound to the machine's own
      // sign-in started on that, not on its account folder's plan). A tab in a container reads its container's own door instead (its
      // account is the container's: PARI42 PR 8's `limits.read`, for a provider that keeps a copy of the limits), and none for a
      // provider that names no notice or has no accounts on hosts.
      ...(d.signals ? { signals: copied(notingTyping(watchingSignIn(remote.conversationOf ? keepingConversation(d.signals, remote, remoteCwd(sshHere.remotePath, mm.home), mm.did) : d.signals, remote, signInTabOf({ apart, machine: m, accounts, profileId, usage: () => remote.accountUsage?.(pty.launchOptions ?? plan.options), ...(run && remote.limitsCopyFile ? { readAccount: async () => (await pty.askLimitsNow())?.account?.email ?? null } : {}) }), { read: (rec, via) => readMachineAccounts(accountsCtx(d), rec, via), log: d.log }))) } : {}),
      ...(account ? { account } : {}),
      // Switch account keeps the MCP servers of a tab on the machine itself (a container tab has no sign-in there).
      ...(remote.mcpServersFile && !apart ? { servers: remote.mcpServersFile } : {}),
      ...(sudo ? { sudo } : {}),
      // Never attached to the session its CLI's Restart ended.
      ...(replacing ? { replaceKept: true } : {}),
      // 2.1.3-beta.42 (lane REACH41, PR 4): the flag, on the route that keeps the session (above): the driver only attaches, from its first step.
      ...(attachOnly ? { attachOnly: true as const } : {}),
      // 2.1.3-beta.42 (lane REACH41, PR 3): a restored tab's first start (never a later Restart: its mark is made at the end of this
      // start, lastPath) asks the machine's one owner of the tries for a look shared with the others of its machine; the app
      // knows a session of this tab ran there when it showed it this run, it is a Re-attach, or a conversation of it is saved; where
      // the tab stands for the window (waiting, taken, ended, launch not made) is told as it changes. A press on a session another
      // connection took takes it back in place (the same terminal and holder) and makes no start; the driver's attachOnly is set by the
      // spawn flag (above) from its first step, and by waitToAttach when this start's first try did not reach its machine.
      ...(restoredStart ? { restored: true } : {}),
      ...(kind === 'until-ended' && (keptShown.has(sessionId) || ssh.reconnect === true || !!conversations.get(sessionId)?.id) ? { ranBefore: true } : {}),
      ...(kind === 'until-ended' ? { onStanding: (s: DriverStanding | null) => setStanding(sessionId, s), onNothing: nothingReporter(win, sessionId) } : {}),
      log: d.log,
    })
    firstCommand = plan.first.firstCommand
    // 2.1.3-beta.42 (PARI42 PR 5, D16): a tab on the machine's own sign-in has that machine's read to draw (cliSignInOf).
    if (accounts && !profileId && !apart) void readOwnSignInOnce(d, m, accounts)
    // A start on another account than the tab's start
    // before, resuming its conversation by id, carries that conversation's
    // workflow journals to the id the CLI goes on under there.
    const home = remote.companionHome
    journalCarries.launched(sessionId, home && !apart ? {
      account: profileId ?? '',
      resumes: resumes ? conversation : undefined,
      carry: (from, folder, to) => carryOnMachine({ runner: d.runner, installId: d.machines.installId() }, m, home, folder, from, to),
    } : null)
  } catch (err) {
    // Lane L6's second fix round (review item 6a): a launch this build does
    // not do on a Windows machine names its own step; Press Check only
    // where a Check mends it.
    const later = err instanceof WindowsStartRefused && err.later
    return cannotTake((err as Error).message, later ? (marked ? MARKED_STEP.end : WINDOWS_LAUNCH_LATER_STEP) : HELPER_ONLY_STEP.launch)
  }
  // 2.1.3-beta.25 plan phase 3: the doors that type into
  // the tab (session-input: the Watchdog's retry, prompt buttons and
  // broadcast, canvas notes) read its holder's screen there, by its
  // provider's composer rule with the stricter check for a screen a remote
  // machine drew; a provider that reads no screen of its own does nothing.
  promptsSeen.delete(sessionId)
  // A start's run has reported no model yet (tabModels).
  statusModels.delete(sessionId)
  openRemoteRunScreen(provider, sessionId, pty, options, hostFlavour(m), cols, rows, d.log, win)
  // 2.1.3-beta.26: whether its post-connect command runs first; never the command. A container tab's is the step's (route.step,
  // the test that builds it): a 2.1.2 docker exec line stays in ssh.postCommand as the way in, is never run, and is no step.
  const stepRuns = run !== undefined && route.step !== undefined && run.postCommand !== undefined
  const preStep = run ? (stepRuns ? ', its post-connect command first, on the machine, as a step of its own' : '') : options.ssh?.postCommand?.trim() ? ', its post-connect command first' : ''
  // What holds it on a machine whose logind ends a login's
  // processes; review (MAJOR): a helper-only tab on one whose logind gave
  // the Check no answer is not kept either, on the one-shot hold.
  const held = route.tmux && tmuxName !== undefined
    ? ', not kept (it attaches to its session under tmux where one runs, and where none does it starts again as a new tab, kept)'
    : route.noReattach
      ? anchored
        ? ', not kept (no re-attach: on its machine a session lasts only as long as the connection that started it)'
        : ', not kept (no re-attach: its machine\'s last check got no answer from logind)'
      : anchored ? ', held by a connection kept open for it' : ''
  d.log(`[remote-helper] ${sessionId}: through the session helper on ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)})${run ? `, in container ${run.entry.name}` : ''}, session ${pty.sid}${kind === 'until-ended' ? ', kept until it is ended' : ''}${held}${preStep}${pty.replacesKept ? ', its CLI launched again after its Restart on the machine' : ''}`)
  // 2.1.3-beta.21: a tab whose provider's remote launch
  // says it reviews on its machine (a Claude Code tab) may ask for a review
  // there, in its folder there; never for the
  // home folder there or a folder above it, as a local tab is never
  // registered for its home folder (lifecycle.ts). Its registration goes with
  // the session's (the tool host's unregister at the session's teardown);
  // whether the tool is offered is decided per connection, from the
  // machine's record.
  if (remote.reviewsOnMachine === true && !apart) {
    const reviewCwd = remoteCwd(ssh.remotePath, m.home)
    if (!registerRemoteReviewSession(sessionId, { did: m.did, cwd: reviewCwd }, m.home)) {
      d.log(`[remote-helper] ${sessionId}: a review on its machine is NOT registered: its folder on ${m.host} resolves to the home folder or above it. Set a real project folder to enable review.`)
    }
  }
  setTransport(sessionId, 'open', pty)
  // 2.1.3-beta.37 (crash recovery, phase 2): a start of a config through the
  // helper, on an account it names, is that config's last account on this
  // machine (config-accounts.ts, keyed by its device id). A kept tab's
  // re-attach, or a restored kept tab's first start (a marked tab with no
  // path yet this run), only fills an empty entry; a later start of a marked
  // tab (a Restart, or a Switch account's restart: forgetRemoteHelperTab
  // keeps the path across it) writes as any start does. A start on the
  // machine's own sign-in names none and notes nothing. Never stops the start.
  // No tab id is passed: a tab here never gets the Start picker, so a first
  // start on another account than its saved tab named is no choice (it is a
  // re-attach built with the config's own account) and stays a seed.
  if (namedAccount && options.configId) {
    try { noteConfigLaunch({ configId: options.configId, providerId, machineId: m.did, accountId: namedAccount, seedOnly: marked && !lastPath.has(sessionId) }) } catch { /* the start goes on */ }
  }
  setTransport(sessionId, 'started', pty)
  lastPath.set(sessionId, kind === 'until-ended' ? 'kept' : 'clock')
  // The window reads this start as not under tmux until its session says it is (the mark below).
  if (tmuxName !== undefined) sayUnderTmux(win, sessionId, false)
  if (kind === 'until-ended') keptOn.set(sessionId, m.did)
  else keptOn.delete(sessionId)
  // The tab's SSH flow overlay hides now, also over a card an earlier start
  // left on it (a Restart); its catch-up poll reads
  // the same from isRemoteHelperTab. A kept tab's names its machine, so the
  // renderer marks its saved record at this start (a crash keeps the mark).
  // And how the helper holds it (its part's held).
  noteHeldAs(sessionId, { anchored, noReattach: route.noReattach })
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, remoteHelperFlowState(sessionId))
  let over = false
  // Through the one output pipeline (session-output.ts), as every other
  // tab's output: counted, so the terminal watch's byte gap holds for this tab
  // too; fed to its Watchdog; and fed to its provider's run screen, opened
  // above as its holder's screen there, which parses no byte of it. Sent while
  // it is its session's current run (S2.6 H4: the one answer, isCurrent).
  const output: SessionOutputRoute = { current: () => currentTerminal(pty), screen: provider.runScreen }
  pty.onData((data) => { emitSessionOutput(win, sessionId, data, output) })
  // 2.1.3-beta.39 (lane LEG39, PR 1): the step's two marks in the output (each read across chunks) say how its start came
  // out. The attached mark: the tab is attached to its session under tmux (the first one; the step prints it once for each
  // tmux location that has the session): its state reads Under tmux with End, and the window is told its session runs there
  // (its close dialog's End and Leave, its wheel). The none mark, which is the step's last word before it ends the launch:
  // no location attached (no session there, or every attach failed), so the CLI never started. The tab is not under tmux
  // then (a mark before it is taken back: the window is told), and the window is told to start it again by its own Restart,
  // which is the start of any new tab: kept until it is ended, on its conversation, with no step (its path is `clock` now,
  // so no standing reads it as under tmux and nothing asks again). Not where End or a Restart asked for the end of the
  // attach: the attach ends then, as asked, and the tab's own end is the answer.
  const underTmux = route.tmux
  if (underTmux && tmuxName !== undefined) {
    const scan = tmuxMarkScanner()
    let attached = false
    let asked = false
    let finished = false
    let here: UnderTmux | null = null
    pty.onData((data) => {
      if (finished) return
      for (const mark of scan(data)) {
        if (over || transportOf(sessionId)?.open !== pty) return
        if (mark === 'attached') {
          if (attached) continue
          attached = true
          // One End at a time (the dialog's and the toast's, or a Restart's, give one answer); one that failed is tried again; one that completed leaves the tab as ended: the window is told, and a start of it attaches to nothing.
          let ending: Promise<SshEndRemoteResult> | null = null
          const mine: UnderTmux = {
            end: () => {
              asked = true
              return (ending ??= endTmuxOf(d, m, sessionId).then((r) => {
                if (r.outcome !== 'completed') { ending = null; return r }
                if (lastPath.get(sessionId) === mine) {
                  lastPath.set(sessionId, 'clock')
                  sayUnderTmux(win, sessionId, false)
                }
                return r
              }))
            },
            left: () => { asked = true; sayUnderTmux(win, sessionId, false) },
          }
          here = mine
          lastPath.set(sessionId, mine)
          d.log(`[remote-helper] ${sessionId}: attached to its session under tmux on ${m.user}@${m.host}:${m.port} (${underTmux.reason})`)
          sayUnderTmux(win, sessionId, true)
          sayRouteNote(win, sessionId, underTmux.reason, underTmux.why)
          continue
        }
        finished = true
        if (asked) return
        if (here !== null && lastPath.get(sessionId) === here) {
          lastPath.set(sessionId, 'clock')
          sayUnderTmux(win, sessionId, false)
        }
        d.log(`[remote-helper] ${sessionId}: ${attached ? 'its attach to its session under tmux' : 'no session of its under tmux'} on ${m.user}@${m.host}:${m.port} ${attached ? 'did not hold' : 'was there'}; it starts again as a new tab, kept as any is`)
        // 2.1.3-beta.42: not for a tab its machine keeps, nor once this start's link dropped: its tab ends as its launch did, and its own Restart is live.
        if (!pty.untilEnded && !pty.linkDropped) tellStartAgain(win, sessionId)
        return
      }
    })
  }
  // 2.1.3-beta.19 fix round: the Watchdog arms once the CLI runs in the
  // holder (the tab's first attach), as an SSH tab's: the pane is drawn by
  // the host, so its retry needs the CLI's own chrome on screen (2.1.3-beta.25
  // plan phase 3: a Codex session's too, with Codex's own detectors).
  pty.onRunning(() => {
    if (over) return
    d.conversations?.attached(sessionId)
    try {
      d.watchdog?.arm(sessionId, { provider: providerId, shellOnly: options.shellOnly === true, ask: options.isAsk === true, cols: pty.cols, rows: pty.rows })
    } catch (err) {
      d.log(`[remote-helper] ${sessionId}: the Watchdog could not be armed (${(err as Error).message})`)
    }
    // 2.1.3-beta.25 plan phase 3: a launch that names a command for the
    // CLI's first ready prompt (a Codex Plan mode launch's /plan) has it
    // typed there, once, by the run screen's rule; never on an attach to a
    // session kept for the tab, which launched nothing.
    if (firstCommand && options.shellOnly !== true && !pty.attachedToKept) typeFirstCommand(d, win, sessionId, pty, firstCommand)
    // 'when-started': a new session runs (no attach, to the helper's session or an earlier build's tmux one), so the conversation the
    // tab was on is let go of, unless the new one has named its own already. A mark of one just begun stays.
    const now = conversations.get(sessionId)
    if (whenStarted && !pty.attachedToKept && tmuxName === undefined && before && now?.id === before) {
      if (now.empty !== undefined) conversations.set(sessionId, { id: null, cwd: now.cwd, empty: now.empty })
      else conversations.delete(sessionId)
    }
    // 2.1.3-beta.42 (lane REACH41, PR 4): a kept tab's start that LAUNCHED its program on the tab's conversation (its session was over) says so:
    // one push of its own on the flow state, here at its first attach, never in the catch-up answer (remoteHelperFlowState), which a reloaded
    // window asks for and would hear it again. Not an attach to the session its machine kept (nothing was launched), not a tab that is new,
    // never a partner terminal's, and not the start after the status line's Restart of the program (`replacing`): the user asked for that one and
    // watched it start, and a local tab's Restart says nothing either.
    // 2.1.3-beta.42 (#825): at a restored tab's first attach the push says that its machine has answered (`running`: the CLI runs there), whatever
    // the tab has printed. The restore run reads it, so that a tab with nothing on its screen yet is not read as a machine that does not answer.
    // Not for a start that had to wait for its machine (the run has let it go, and its clear is the last word), never a partner terminal's, and
    // never in the catch-up answer. A resumed start says both in the one push.
    const answered = restoredStart && !pty.waited
    // PARI42 PR 4, D4: `resumed` only for a launch that carried an id: with none, nothing was resumed, and the word below says so instead.
    const resumed = resumes && carriesOn && !opensList && !replacing && pty.untilEnded && !pty.attachedToKept
    // 2.1.3-beta.44: a tab whose conversation is watched is told whether it is copied, one whose holder gives no files too.
    if ((answered || resumed || d.conversations?.reads(sessionId) !== undefined) && !isPartnerPtyId(sessionId) && !win.isDestroyed()) {
      win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, { ...(remoteHelperFlowState(sessionId) ?? { state: SSH_THROUGH_HELPER, ...(pty.untilEnded ? { kept: { did: m.did } } : {}) }), ...(answered ? { running: true as const } : {}), ...(resumed ? { resumed: true as const } : {}) } satisfies RemoteHelperFlow)
    }
    // 2.1.3-beta.42 (PARI42 PR 4, D4): a start meant to carry on that carries nothing begins a new conversation, never the newest one in
    // the folder, and says so as a local start does: one word on the tab's start-note channel, at this start's first attach (also the
    // start after the status line's Restart: a conversation that is nowhere is not found, whoever asked).
    const word = conversationWord({
      conversational: remote.conversationOf !== undefined,
      meantToCarryOn: resumes,
      carriesOn,
      empty: emptyBefore,
      // An attach to the tmux session an earlier build kept for the tab is no launch either: the conversation is in that session.
      attached: pty.attachedToKept || tmuxName !== undefined,
      partner: isPartnerPtyId(sessionId),
      // The word offers Pick one only where the package's own launch can open a list for a pick (its resume arguments for one are not empty).
      canPick: (remote.resumeArgs?.({ pickConversation: true, reconnect: true }) ?? []).length > 0,
    })
    if (word) sendStartNote(win, sessionId, word)
  })
  // The tab showed its session: a kept tab's, or (2.1.3-beta.25)
  // one with the away clock's, for its next start's resume.
  const noteShown = (): void => {
    if (!pty.everShown) return
    if (pty.untilEnded) keptShown.add(sessionId)
    else clockShown.add(sessionId)
  }
  pty.onExit(() => {
    // An exit of its own (a link given up on, or its CLI ended); a killed one
    // was counted at its kill, and a close's exit comes after the close forgot the tab.
    if (!over) noteShown()
    over = true
    letGoOf(sessionId, 'open', pty)
    // 2.1.3-beta.32 (lane L15): a session there ended, so an
    // earlier helper copy kept for it may go now (no user step).
    if (!run) sweepEarlierSoon(d, m.did)
  })
  // A Restart or a close: its late output never reaches the tab's next terminal.
  const kill = pty.kill.bind(pty)
  pty.kill = (signal?: string) => {
    over = true
    letGoOf(sessionId, 'open', pty)
    letGoOf(sessionId, 'started', pty)
    noteShown()
    kill(signal)
  }
  return pty
}

/**
 * The sentence each provider's launch throws for a machine whose last Check found none of its program
 * ("<name> was not found on its machine at its last Check (...)": providers/types.ts remoteCliNotFoundWhere,
 * each provider's remote-launch.ts). A container tab reads it as the container's to mend, not the machine's.
 * Matched here, not imported from a provider (a provider's files are not this folder's): a tripwire test
 * (tests/unit/remote-helper/pty-manager-route-*.test.ts) calls each provider's real launch and asserts this matches what it throws.
 */
export const CLI_NOT_FOUND_RE = /^(.{1,40}) was not found on its machine at its last Check/

/**
 * 2.1.3-beta.39 (containers under machines): what a tab in a container hands its driver: open the container
 * (container.ts: the machine's facts, the helper placed in it), make its launch again for the container's own
 * record, and say a refusal as the tab's state. `password` is the config's saved sudo password, for the engine's
 * sudo only: it goes to openContainer, which holds it in one closure and never copies it to a record.
 */
/**
 * 2.1.3-beta.39 (lane CPC39): the step a container config's own command runs as, on the MACHINE, before its container is entered
 * (route.ts Route.step): its launch (session.ts machineStepLaunchSpec) from the machine's own record, in its home folder, the
 * command in the one variable its fixed wrapper evals. It takes NO sudo answer of its own (the saved sudo password is the engine's
 * alone, the first line of the `container` exec's input), and the cmd.exe file form's file is written into the step's own session
 * folder (its id is stepPtyId's, never the tab's).
 */
function containerStepOf(d: RemoteHelperDeps, sessionId: string, m: RemoteMachineRecord, command: string, step: ContainerStepRoute, settings: Readonly<Record<string, unknown>> | null, cols: number, rows: number): NonNullable<RemoteSessionOptions['step']> {
  const folder = step.shell === 'cmd' ? remoteHelperCommands(m, remoteSessionId(stepPtyId(sessionId))).folder : undefined
  const made = machineStepLaunchSpec(m, command, step.shell, remoteTerminalEnv(settings, d.systemPrefersDark), cols, rows, folder)
  return { spec: made.spec, machine: m, ...(made.files.length > 0 ? { ownFiles: made.files } : {}), ...(step.anchored ? { anchored: true } : {}) }
}

function containerStartOf(d: RemoteHelperDeps, win: OutputWindow, sessionId: string, host: RemoteMachineRecord, run: ContainerRun, password: string | undefined, build: ContainerStart['rebuild']): ContainerStart {
  const cd: ContainerDeps = { ...d.machines.containerDeps(), log: d.log }
  return {
    open: () => openContainer(cd, host, run.entry, password),
    rebuild: (dm) => {
      try {
        return build(dm)
      } catch (err) {
        // The launch of the program the tab runs asks its record for the CLI, which the container may not have: the container's to install, never "its machine's last Check".
        const missing = CLI_NOT_FOUND_RE.exec((err as Error).message ?? '')
        if (missing) throw new ContainerRefusal('containerNotSupported', `its container has no ${missing[1]} on the PATH of its login shell; install it in the container, then start the tab again`)
        throw err
      }
    },
    refused: (reason, why) => sayRouteNote(win, sessionId, reason, why),
  }
}

/** 2.1.3-beta.26: what a plain terminal through the helper
 *  is, from its tab: a partner terminal by its PTY id, else a Terminal only
 *  tab, with its config's post-connect command (D20).
 *
 *  2.1.3-beta.39 (containers under machines, one way in): a Terminal only
 *  tab whose config runs in a container is that container's login shell,
 *  through a session helper placed in the container (container.ts), and
 *  its post-connect command (only a containerRef's config has one here: a
 *  Runtime config with one starts nothing) runs in that shell before
 *  its program; the entering step this said until then, and the line that said the tab was
 *  back on the machine, are gone. A partner terminal never enters one (its
 *  config's Runtime is not its). The text is the route's own (route.ts
 *  helperPostConnect), so the route reads the sudo it calls from what the
 *  tab runs. */
export function plainTerminalOf(sessionId: string, ssh: Pick<SSHOptions, 'postCommand'>): PlainTerminal {
  const partner = isPartnerPtyId(sessionId)
  const postCommand = helperPostConnect(ssh)
  return { partner, ...(postCommand !== undefined ? { postCommand } : {}) }
}

/** What a plain terminal through the helper starts
 *  with (plainTerminalLaunchOf). */
export interface PlainTerminalLaunch {
  /** What it is: a partner or a Terminal only tab, and its command (plainTerminalOf). */
  readonly plain: PlainTerminal
  /** The sudo answer for its command (sudoAnswerOf), or none. Never logged. */
  readonly sudo: { readonly token: string; readonly secret: string } | undefined
  /** Its launch (remotePlainLaunchSpec), with that answer's variables beside its command. */
  readonly spec: LaunchSpec
  /** 2.1.3-beta.39 (lane LEG39, PR 3): the session's own files its command runs from on a Windows machine
   *  (session.ts postConnectFilesOf); none elsewhere. They go to the tab's session (RemoteSessionOptions.ownFiles). */
  readonly files: ReturnType<typeof postConnectFilesOf>
}

/**
 * A plain terminal's launch through the
 * helper, made in one place: plainTerminalPty starts the tab with it, and
 * the remote helper e2e job's live sudo check (tests/live/remote-sudo.live.ts)
 * makes its tabs with it, so the dispatch runs the app's own composition:
 * what it is (plainTerminalOf: its command, then a Terminal only tab's
 * container entry), the sudo answer for that whole text (sudoAnswerFor:
 * sudoAnswerOf, so a container's own sudo is answered with no command of the
 * config's, but only where the machine runs a command as sh text, the sh
 * family and any login shell its own sh runs it for; on fish, csh, tcsh and
 * the Windows shells it makes none, and a sudo asks in the terminal), its
 * token's variables (sudoLaunchOf, on the tab's own session there), and its
 * launch (remotePlainLaunchSpec). Throws where its launch cannot be made:
 * container settings the app does not accept, and a Windows machine whose ssh
 * shell its record does not read (postConnectShell; a login shell of a POSIX
 * machine throws for none from 2.1.3-beta.39, lane LEG39 PR 2), which the
 * caller turns into its tab's reason.
 *
 * 2.1.3-beta.37: its folder there is its config's (remotePlainLaunchSpec),
 * except a Terminal only tab that enters a container (its Runtime, or a
 * legacy docker post-connect command, as the route reads one), which starts
 * in the home folder, where no folder line is typed
 * before the container's entry: such a config's folder is one inside the
 * container.
 */
export function plainTerminalLaunchOf(sessionId: string, ssh: Pick<SSHOptions, 'postCommand' | 'sudoPassword' | 'remotePath'>, m: RemoteMachineRecord, terminalEnv: Readonly<Record<string, string>>, cols: number, rows: number): PlainTerminalLaunch {
  const plain = plainTerminalOf(sessionId, ssh)
  const sudo = sudoAnswerFor(m, ssh, plain.postCommand)
  const sudoLaunch = sudo ? sudoLaunchOf(remoteHelperCommands(m, remoteSessionId(sessionId)), sudo.token) : undefined
  const folder = remoteHelperCommands(m, remoteSessionId(sessionId)).folder
  const spec = remotePlainLaunchSpec(m, plain, terminalEnv, ssh.remotePath, cols, rows, sudoLaunch, folder)
  return { plain, sudo, spec, files: postConnectFilesOf(m, plain.postCommand, true) }
}

/**
 * 2.1.3-beta.26 (ADR-030 parity rows Plain terminal and
 * Partner terminal, D20): a Terminal only tab or a partner terminal the route
 * sent through the helper on machine `m`: its login shell there
 * (remotePlainLaunchSpec), held with the away clock, so it ends when its tab
 * is closed or the app quits,
 * and a dropped connection comes back with what it missed. It has no
 * provider's launch: no session files, no status line, hook events or tools,
 * no Watchdog, run screen or review; image paste in it is the program's own
 * key (the renderer sends Alt+V there as a key). Its post-connect command is
 * never logged. Where its launch cannot be made, `cannotTake` decides, as for
 * any tab.
 *
 * 2.1.3-beta.26: its container entered after its command
 * (plainTerminalOf), and sudo in either answered with its config's saved sudo
 * password through the helper (sudoAnswerOf; RemoteDriver.answerSudo), all
 * made by plainTerminalLaunchOf.
 */
function plainTerminalPty(win: OutputWindow, d: RemoteHelperDeps, sessionId: string, ssh: SSHOptions, host: RemoteMachineRecord, settings: Readonly<Record<string, unknown>> | null, cols: number, rows: number, cannotTake: (why: string, step: string) => IPty, anchored = false, run?: ContainerRun, step?: ContainerStepRoute): IPty {
  let plain: PlainTerminal
  let pty: RemoteHelperPty
  let sudo: { token: string; secret: string } | undefined
  // 2.1.3-beta.39 (containers under machines): a Terminal only tab in a container is its login shell there,
  // through the session helper placed in the container; its own post-connect command and its folder are
  // the config's, its sudo password is the engine's (never the container's: no answer is made for it).
  const m = run ? provisionalRecord(host) : host
  // 2.1.3-beta.39 (lane CPC39): the config's own command is the step's (route.step), run on the machine before the container; the container's login shell runs none.
  const sshHere: Pick<SSHOptions, 'postCommand' | 'sudoPassword' | 'remotePath'> = run ? { remotePath: run.folder ?? '~' } : ssh
  try {
    const launch = plainTerminalLaunchOf(sessionId, sshHere, m, remoteTerminalEnv(settings, d.systemPrefersDark), cols, rows)
    plain = launch.plain
    sudo = launch.sudo
    const spec = launch.spec
    const ownFiles = launch.files
    // A plain terminal whose folder there cannot be opened opens in the home
    // folder (review fix round;
    // 2.1.3-beta.37: a Terminal only tab's too, now opened in its folder).
    // From an exec kept open for it, on a machine whose logind ends a login's processes.
    const container = run ? containerStartOf(d, win, sessionId, host, run, ssh.sudoPassword, (mm) => ({ spec: plainTerminalLaunchOf(sessionId, sshHere, mm, remoteTerminalEnv(settings, d.systemPrefersDark), cols, rows).spec })) : undefined
    pty = helperPtyOf(d, { appPtyId: sessionId, machine: m, installId: d.machines.installId(), runner: d.runner, spec, kind: 'away', ...(anchored ? { anchored: true } : {}), programName: 'its login shell', cwdFallback: m.home, ...(ownFiles.length > 0 ? { ownFiles } : {}), ...(sudo ? { sudo } : {}), ...(container ? { container } : {}), ...(container && step && run?.postCommand !== undefined ? { step: containerStepOf(d, sessionId, host, run.postCommand, step, settings, cols, rows) } : {}), log: d.log })
  } catch (err) {
    return cannotTake((err as Error).message, HELPER_ONLY_STEP.launch)
  }
  const where = run ? ` in container ${run.entry.name}` : ''
  const what = plain.partner ? 'a partner terminal' : run && step ? `a Terminal only tab${where} (its post-connect command first, on the machine, as a step of its own)` : plain.postCommand !== undefined ? `a Terminal only tab${where} (its post-connect command first${sudo ? ', sudo answered with its saved sudo password' : ''})` : `a Terminal only tab${where}`
  d.log(`[remote-helper] ${sessionId}: ${what} through the session helper on ${host.user}@${host.host}:${host.port} (${host.did.slice(0, 8)}), session ${pty.sid}${anchored ? ', held by a connection kept open for it' : ''}`)
  setTransport(sessionId, 'open', pty)
  setTransport(sessionId, 'started', pty)
  lastPath.set(sessionId, 'clock')
  keptOn.delete(sessionId)
  noteHeldAs(sessionId, { anchored })
  // Its SSH flow overlay hides now, also over a card an earlier start left on it.
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, remoteHelperFlowState(sessionId))
  // Through the one output pipeline (session-output.ts), as every other
  // tab's output: counted, for the terminal watch's byte gap, and fed to the
  // Watchdog as a local terminal tab's is (a no-op: a terminal's is never
  // armed). No run screen: it runs no provider's CLI. Sent while it is its
  // session's current run (S2.6 H4: the one answer, isCurrent).
  const output: SessionOutputRoute = { current: () => currentTerminal(pty) }
  pty.onData((data) => { emitSessionOutput(win, sessionId, data, output) })
  pty.onExit(() => {
    letGoOf(sessionId, 'open', pty)
  })
  // A Restart or a close: its late output never reaches the tab's next terminal.
  const kill = pty.kill.bind(pty)
  pty.kill = (signal?: string) => {
    letGoOf(sessionId, 'open', pty)
    letGoOf(sessionId, 'started', pty)
    kill(signal)
  }
  return pty
}

/** 2.1.3-beta.44: the address of the account this tab's session on machine `did` was started on with a setup token, from its
 *  launch's record; null for any other session, and where the account has been signed in as another one here since. */
function tokenSessionAddress(d: RemoteHelperDeps, sessionId: string, did: string): string | null {
  const record = tabLaunchRecord(sessionId)
  if (!record?.token || record.machineId !== did || !record.profileId) return null
  const email = d.profileSignIn?.(record.profileId).email
  return email && launchAddressDigest(email) === record.addressDigest ? email : null
}

/** 2.1.3-beta.25 phase 2: a tab's signals, with the conversation each of its
 *  hook events names (the provider's conversationOf, on the event as cut to
 *  its launch's keep-list) kept for the tab while it is open, with its
 *  folder on its machine (`cwd`) and the machine (`did`); a late event of a
 *  tab already closed keeps nothing. 2.1.3-beta.42 (PARI42 PR 4, D4): and the
 *  conversation its status lines name once they show tokens. */
function keepingConversation(signals: RemoteSignalDeps, via: ProviderRemoteLaunch, cwd: string, did: string): RemoteSignalDeps {
  /** The tab has a conversation of its own now: not empty, and no new one asked for (freshAsked). */
  const keep = (appPtyId: string, id: string): void => {
    conversations.set(appPtyId, { id, cwd, did })
    freshAsked.delete(appPtyId)
  }
  return {
    ...signals,
    // 2.1.3-beta.42 (PARI42 PR 4, D4): a status that shows tokens names its conversation too, for a tab whose hook events were never
    // heard; never one that an event said has no turn yet (a stale figure after a /clear), never for a tab no longer open.
    status: (appPtyId, line) => {
      let id: string | null = null
      try { id = via.conversationOfStatus?.(line) ?? null } catch { id = null }
      if (id && lastPath.has(appPtyId) && conversations.get(appPtyId)?.empty !== id) keep(appPtyId, id)
      // #881: a package whose status line names none: each status is of the conversation the tab's events named.
      const on = via.conversationOfStatus ? undefined : conversations.get(appPtyId)?.id
      signals.status(appPtyId, on ? { ...line, conversationId: on } : line)
    },
    event: (appPtyId, e) => {
      let id: string | null = null
      try { id = via.conversationOf?.(e.payload) ?? null } catch { id = null }
      if (!id && lastPath.has(appPtyId)) {
        // A conversation just begun, with no turn yet: nothing of it to lose, and no id to resume.
        let empty: string | null = null
        try { empty = via.emptyConversationOf?.(e.payload) ?? null } catch { empty = null }
        if (empty) {
          const was = conversations.get(appPtyId)
          conversations.set(appPtyId, { id: was?.id ?? null, cwd: was?.cwd ?? cwd, ...(was?.did ? { did: was.did } : {}), empty })
        }
      }
      if (id && lastPath.has(appPtyId)) {
        keep(appPtyId, id)
        // The id a switched start goes on under takes its
        // journals; a prompt on the carried id itself means the CLI stayed on
        // it. Never in the way of the tab's signal below.
        try {
          void journalCarries.reported(appPtyId, id, e.payload.transcript_path)
          if (e.kind === 'UserPromptSubmit') journalCarries.prompted(appPtyId, id)
        } catch { /* the event goes on */ }
      }
      signals.event(appPtyId, e)
    },
  }
}

/** 2.1.3-beta.25 plan phase 3: the model each open tab's status line last
 *  reported since its latest start, by app session id, until the tab is
 *  closed: one of the models its run screen's stricter check reads its footer
 *  by (openRemoteRunScreen), and what turns that check on (tabModels). */
const statusModels = new Map<string, string>()
/** 2.1.3-beta.25 plan phase 3: the tabs whose hook events showed a prompt
 *  sent since their latest start, by app session id: a command for the CLI's
 *  first ready prompt is then no longer typed (typeFirstCommand). */
const promptsSeen = new Set<string>()
/** A model as a status line names one, kept for the footer check. */
const STATUS_MODEL_RE = /^[A-Za-z0-9._:-]{1,64}$/

/** 2.1.3-beta.25 plan phase 3: a tab's signals, noting for the typing doors
 *  the model its status line names (statusModels) and a prompt its hook
 *  events say was sent (promptsSeen), while the tab is open. */
function notingTyping(signals: RemoteSignalDeps): RemoteSignalDeps {
  return {
    ...signals,
    status: (appPtyId, line) => {
      if (typeof line.model === 'string' && STATUS_MODEL_RE.test(line.model) && lastPath.has(appPtyId)) statusModels.set(appPtyId, line.model)
      signals.status(appPtyId, line)
    },
    event: (appPtyId, e) => {
      if (e.kind === 'UserPromptSubmit') promptsSeen.add(appPtyId)
      signals.event(appPtyId, e)
    },
  }
}

/**
 * The models a tab's footer must name, once the run's model is known: its
 * config's model and the one its status line last reported. Null (the footer
 * read as for every run: any model with one of Codex's levels) until the
 * status line has reported a model since the tab's latest start.
 *
 * The config's model is the one the session was asked
 * for, not always the one Codex runs. An account's first Codex session can
 * offer a newer model ("Meet <model>"), and after "Try new model" the footer
 * names that one; Codex reports a model only after the first turn (its
 * rollout's turn_context). Checking the footer against the config's model
 * alone read that ready composer as no prompt, and nothing could be typed
 * (prompt buttons, canvas notes, a Plan mode launch's /plan, a pasted image)
 * until the user sent a message by hand. Until Codex says which model the run
 * is on, the check is the one a config on Codex's default model already
 * gets: the whole composer, the footer's level and folder, nothing busy and
 * no question of Codex's on screen. Only the model's name is not yet narrowed.
 *
 * CXF38: once it is, the names are the tab's own and every name the
 * registry's Codex models go by (codexModelNames: each row's id and display
 * name, the installed Codex's list and the kept live lists included), so a
 * model picked in Codex's own picker since the last report is typed into. A
 * name on no list is still refused there until Codex reports it.
 */
function tabModels(sessionId: string, options: RemoteSpawnOptions): CodexFooterModels | null {
  const reported = statusModels.get(sessionId)
  if (reported === undefined) return null
  const own = [options.codexOptions?.model, reported].filter((m): m is string => typeof m === 'string' && STATUS_MODEL_RE.test(m))
  let listed: string[] = []
  try { listed = codexModelNames(getRegistry()) } catch { /* no registry: the tab's own */ }
  return codexFooterModels([...own, ...listed], { unlisted: false })
}

/** 2.1.3-beta.25 plan phase 3: the tab's run screen, from its provider's
 *  package (reached through the registry): its holder's screen there, read
 *  each time a door looks, never a pane (no byte of the tab's output is
 *  parsed for it), current while the tab's terminal is this one. A provider
 *  that reads no screen of its own does nothing; a throw is logged. */
function openRemoteRunScreen(provider: SessionProvider, sessionId: string, pty: RemoteHelperPty, options: RemoteSpawnOptions, system: HostFlavour, cols: number, rows: number, log: (m: string) => void, win?: OutputWindow): void {
  const screen = provider.runScreen
  if (!screen) return
  try {
    screen.open(sessionId, {
      cols,
      rows,
      write: (data) => pty.write(data),
      current: () => transportOf(sessionId)?.started === pty,
      // Required of every open; never used here: no pane is opened for a remote run.
      clamp: (data) => data,
      startedVersion: () => pty.startedVersion,
      remote: {
        read: () => {
          const read = pty.screenRead
          return read ? read() : Promise.reject(new Error('the tab reads no screen of its holder now'))
        },
        models: () => tabModels(sessionId, options),
        // #853: what may be typed into a turn there follows its system.
        system,
        // 2.1.3-beta.35 (CXSB): the run's sandbox state (a setup under way,
        // its failure or its menu) to the tab, on its status message, as a
        // run on this computer tells it; a state only while the tab's
        // terminal is this one, its end always.
        ...(win ? {
          sandbox: (state: SessionSandboxState | null) => {
            if (win.isDestroyed() || (state !== null && transportOf(sessionId)?.started !== pty)) return
            win.webContents.send(IPC.STATUSLINE_UPDATE, { sessionId, sandboxState: state })
          },
        } : {}),
      },
    })
  } catch (err) {
    log(`[remote-helper] ${sessionId}: its run screen could not be opened (${(err as Error).message})`)
  }
}

/** A launch's command for its CLI's first ready prompt on another machine (RemoteLaunch.firstCommand), through the
 *  session input module's door (RemoteHelperDeps.typeFirstCommand), by the one rule a launch here follows
 *  (session-input/first-command.ts). Here a prompt sent since the start is read from the tab's hook events too, and the
 *  tab's run is the terminal on the machine. */
function typeFirstCommand(d: RemoteHelperDeps, win: OutputWindow, sessionId: string, pty: RemoteHelperPty, command: string): void {
  const type = d.typeFirstCommand
  if (typeof type !== 'function') return
  typeLaunchFirstCommand({
    sessionId,
    command,
    type,
    current: () => transportOf(sessionId)?.started === pty,
    promptSent: () => promptsSeen.has(sessionId),
    window: win,
    log: (line) => d.log(`[remote-helper] ${sessionId}: ${line}`),
  })
}

/** The conversation id a restored tab's spawn carries (RemoteSpawnOptions.resume),
 *  when it is one of the shape a save writes; undefined otherwise. */
function savedConversation(resume: RemoteSpawnOptions['resume']): string | undefined {
  const id = resume?.uuid
  return typeof id === 'string' && SAVED_CONVERSATION_RE.test(id) ? id : undefined
}

/** Why a tab started before the helper's deps are in starts nothing: a
 *  helper-only tab (helperOnlyNotStarted) or a sign-in tab (signInPty). The
 *  same words on every system from 2.1.3-beta.30, where the
 *  deps are plugged in on each. */
const HELPER_NOT_READY = 'the session helper is not ready on this computer yet'

/**
 * 2.1.3-beta.42 (lane REACH41, PR 4): whether `route` is the route of a tab its machine keeps, on the machine itself: the tab's kept mark, a holder that
 * runs until it is ended, no container, no step, no tmux, no away clock, and not a partner terminal. The one rule behind the spawn flag's gate and the
 * helper update's wait on the owner of the tries, and RemoteDriver.waitsOnOwner's (session.ts) read off the route: a start the gate lets through is one
 * the driver can be built for, with the flag.
 */
function keptRouteHere(route: Extract<Route, { via: 'helper' }>, sessionId: string, marked: boolean): boolean {
  return marked && route.kind === 'until-ended' && route.container === undefined && route.step === undefined && route.tmux === undefined && route.noReattach !== true && !isPartnerPtyId(sessionId)
}

/** 2.1.3-beta.42 (lane REACH41, PR 4): why a start that can only attach (the spawn flag) was refused on a route that keeps no session of the tab to attach to. Its tab's state is Launch not made, and its own Restart starts it. */
const ATTACH_ONLY_REFUSED = 'this start only attaches to a session its machine keeps for the tab, and this tab keeps none'

/** A note that stands as a tab's terminal (NoticePty): what it says reaches
 *  the tab through the one output pipeline (session-output.ts), as a helper
 *  tab's output does: counted, for the terminal watch's byte gap (beta.33 lane
 *  S1: every note is now; the two below were not), fed to the Watchdog, with
 *  no run screen (it runs no CLI). It is counted and fed, unlike main's own
 *  lines (MAIN_LINE), because it is the tab's whole process, not a line
 *  beside one. The feed is a no-op: a Watchdog is armed only at a helper
 *  tab's first attach (pty.onRunning above), never for a note, and a new
 *  spawn first stops any an earlier process of the session left
 *  (pty-manager.ts cleanupSessionResources). The note says it once and ends;
 *  a kill before then says nothing. */
function noteOutput(win: OutputWindow, sessionId: string, note: NoticePty): void {
  note.onData((data) => { emitSessionOutput(win, sessionId, data) })
}

/** A tab that cannot start before the helper's deps are in starts nothing and
 *  says why in the tab, as one through the helper only does (helperOnlyNotStarted). */
function notStarted(win: OutputWindow, sessionId: string, why: string, step: string, cols: number, rows: number): IPty {
  const note = new NoticePty(`This tab cannot start: ${why}. Next: ${step}.`, cols, rows)
  setTransport(sessionId, 'started', note)
  noteOutput(win, sessionId, note)
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, NOTHING_STARTED_FLOW)
  return note
}

/** A helper-only tab (Codex) that cannot start before the helper's deps are
 *  in (2.1.3-beta.25 phase 2): a note that says why and the step. */
function helperOnlyNotStarted(win: OutputWindow, sessionId: string, why: string, step: string, cols: number, rows: number): IPty {
  const note = new NoticePty(`This tab runs on its machine through the session helper only, and it cannot start now: ${why}. Next: ${step}.`, cols, rows)
  setTransport(sessionId, 'started', note)
  noteOutput(win, sessionId, note)
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, NOTHING_STARTED_FLOW)
  return note
}

/**
 * 2.1.3-beta.38 fix round (the remote cutover, ADR-046): whether a helper-only
 * tab or a sign-in tab that starts nothing for `reason` says that reason's
 * state from the one map (REMOTE_ROUTE_STATES) in its terminal and its toast,
 * with the action's button, as every other tab does: a machine or refused
 * reason, with the step that is that reason's own (HELPER_ONLY_STEP, which the
 * map's action names; a sign-in tab's route names none). Otherwise it says its
 * step in a sentence: a launch refused for a reason no Check mends
 * (WINDOWS_LAUNCH_LATER_STEP).
 */
function mappedFor(reason: RouteReason, step?: string): boolean {
  // A tab under tmux (2.1.3-beta.39) starts through the helper, never nothing: no step names it.
  if (isUnderTmuxReason(reason)) return false
  const c = REMOTE_ROUTE_REASONS[reason].class
  return (c === 'machine' || c === 'refused') && (step === undefined || step === HELPER_ONLY_STEP[reason])
}

/** 2.1.3-beta.38 fix round (the remote cutover): an SSH tab of a run with no
 *  remote machines (machinesUnavailable) starts nothing, and
 *  says its state as a launch the helper could not make (Launch not made),
 *  with the whole reason on its toast's title. */
function machinesUnavailableNotStarted(win: OutputWindow, sessionId: string, why: string, cols: number, rows: number): IPty {
  const note = new NoticePty(routeStateLine('launch'), cols, rows)
  sayRouteNote(win, sessionId, 'launch', `${ROUTE_WHY.launch}: ${why}`)
  setTransport(sessionId, 'started', note)
  noteOutput(win, sessionId, note)
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, NOTHING_STARTED_FLOW)
  return note
}

// ── 2.1.3-beta.20 section 3: Sign in on this machine ──────────────────────

/**
 * 2.1.3-beta.30 (plan step L5.8): the note an SSH tab gets with the route's
 * reason, on the tab's own pty:usualPathNote channel. Owner, 5 Dec 2026: "THe
 * ux was prety bad doesnt tell you what was happening", and the rule from it:
 * what the app does for a tab says why on the tab or on the machine's card, not
 * only in the log. Sent before the tab's output, so it reaches the view
 * first. 2.1.3-beta.38 (the remote cutover, ADR-046): every time, and for a
 * tab that started nothing too, led by the reason's key
 * (shared/remote-machines.ts routeNoteOf), which the window reads the
 * tab's state and action by (REMOTE_ROUTE_STATES).
 */
function sayRouteNote(win: OutputWindow, sessionId: string, reason: RouteReason, why: string): void {
  if (win.isDestroyed()) return
  try { win.webContents.send(ptyUsualPathNoteChannel(sessionId), routeNoteOf(reason, why)) } catch { /* the window is going */ }
}

/** 2.1.3-beta.39 (lane LEG39, PR 1): tells the window whether tab `sessionId`'s session runs under tmux
 *  (its `ssh:sessionInfo` push, as pty-manager.ts's: the close dialog's End and Leave, the wheel). */
function sayUnderTmux(win: OutputWindow, sessionId: string, on: boolean): void {
  if (win.isDestroyed()) return
  try { win.webContents.send(`${IPC.SSH_SESSION_INFO}:${sessionId}`, { tmuxPersistent: on }) } catch { /* the window is going */ }
}

/** 2.1.3-beta.39 (lane LEG39, PR 1): tells the window to start tab `sessionId` again by its own Restart (its helper-update channel's `again`: the renderer's Restart, the path a manual Restart takes; renderer/utils/helperUpdate.ts). */
function tellStartAgain(win: OutputWindow, sessionId: string): void {
  if (win.isDestroyed()) return
  try { win.webContents.send(IPC.REMOTE_HELPER_UPDATE, { sessionId, state: 'again' } satisfies HelperUpdateNotice) } catch { /* the window is going */ }
}

/** A helper tab's account notice, to the renderer (REMOTE_ACCOUNT_NOTICE). */
function sendNotice(win: OutputWindow, n: HostAccountNotice): void {
  if (!win.isDestroyed()) win.webContents.send(IPC.REMOTE_ACCOUNT_NOTICE, n)
}

/** Reads in flight for `readOwnSignInOnce`, by the machine and provider (their own sign-in's read). */
const ownReadsOut = new Set<string>()

/**
 * 2.1.3-beta.42 (PARI42 PR 5, D16): a tab on a machine's own sign-in is judged by that machine's own read (renderer cliSignInOf: the
 * header's CLI part, the same for both assistants). A provider other than the default is read at start-up and after a Check only while
 * this computer holds an account of it (readRemoteAccounts: nothing of it to list), so for a user who held none then, or who adds
 * their first while the app runs, the tab's part would say Not read until a Check or the next app start. Its start reads the machine
 * for it ONCE, this run: one exec of the accounts script the other reads make (no new script, no capability of the helper, no timer),
 * only when the machine has never been read for that provider this run (a read that failed is a read: it is not asked again; Check is
 * the way) and none is in flight from a start of its own. A machine the start-up list or a Check already read is not read again (a
 * start-up read still in flight is not seen: a tab that starts then costs one more exec), and the default provider's accounts are always
 * read at start-up.
 * Never throws; the answer reaches the app as every read's does (the listener).
 */
async function readOwnSignInOnce(d: RemoteHelperDeps, m: RemoteMachineRecord, via: RemoteAccounts): Promise<void> {
  if (!via.provider) return
  const key = `${via.provider}:${m.did}`
  if (ownReadsOut.has(key) || machineAccounts(m.did, [], via.provider).readAt !== null) return
  ownReadsOut.add(key)
  try {
    await readMachineAccounts(accountsCtx(d), m, via)
  } catch { /* the read never throws; nothing here may fail a start */ } finally {
    ownReadsOut.delete(key)
  }
}

/** Where the account execs run. */
const accountsCtx = (d: RemoteHelperDeps) => ({ runner: d.runner, installId: d.machines.installId(), log: d.log })

/** Lane L6's second fix round (review item 6a): the step a marked or
 *  helper-only tab's note names for a launch this build does not do on a
 *  Windows machine (session.ts WindowsStartRefused `later`), which no
 *  Check mends. A marked one's is MARKED_STEP.end. */
export const WINDOWS_LAUNCH_LATER_STEP = 'set its config to a Linux or macOS machine, then Restart'

/** A sign-in tab that cannot start: a note that says why. 2.1.3-beta.38 fix
 *  round (the remote cutover, ADR-046): where its route names a `reason` the
 *  map's state is true of (mappedFor), the note is that state and its action
 *  (routeStateLine), and its toast says them with the action's button and
 *  the whole reason on its title, as any tab's that started nothing. */
function signInNotStarted(win: OutputWindow, sessionId: string, why: string, cols: number, rows: number, reason?: RouteReason): IPty {
  const d = deps
  d?.log(`[remote-helper] ${sessionId}: the sign-in tab started nothing, because ${why}`)
  const mapped = reason !== undefined && mappedFor(reason) ? reason : undefined
  const note = new NoticePty(mapped ? routeStateLine(mapped) : `Sign in on this machine did not start: ${why}.`, cols, rows)
  if (mapped) sayRouteNote(win, sessionId, mapped, why)
  setTransport(sessionId, 'started', note)
  noteOutput(win, sessionId, note)
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, NOTHING_STARTED_FLOW)
  return note
}

/**
 * Section 3.1.4: a sign-in tab. The CLI's own sign-in runs in the account's
 * folder on the tab's machine (made at its start: scripts.ts `account
 * make`), through the session helper as a plain SSH tab (the away clock, no
 * tmux, no mark; anchored where the route says so, as a plain
 * SSH tab is), with no status line, hooks or tools. When the helper cannot
 * take it, it starts nothing and says why. Its end (the sign-in done, given up, or the tab closed) reads the
 * machine again and tells the renderer the account's state there: signed in
 * as the account, signed in as another (marked, never used, Sign out
 * offered), or not signed in.
 */
function signInPty(win: OutputWindow, sessionId: string, options: RemoteSpawnOptions, ssh: SSHOptions, cols: number, rows: number): IPty {
  const d = deps
  // 2.1.3-beta.38 fix round (the remote cutover): a run with no remote
  // machines says the state a launch the helper could not make says.
  if (!d) return machinesUnavailable !== null ? signInNotStarted(win, sessionId, `${ROUTE_WHY.launch}: ${machinesUnavailable}`, cols, rows, 'launch') : signInNotStarted(win, sessionId, HELPER_NOT_READY, cols, rows)
  // 2.1.3-beta.25 phase 4: the account as its provider's spawn names it (Codex: its registry id).
  const named = tryGetProvider(options.provider ?? DEFAULT_PROVIDER_ID)?.remoteLaunch?.accounts?.()
  const profileId = named ? tabAccountId(named, options) : undefined
  if (typeof profileId !== 'string') return signInNotStarted(win, sessionId, 'no account of this computer was named for it', cols, rows)
  let settings: Record<string, unknown> | null
  try { settings = d.settings() } catch { settings = null }
  // 2.1.3-beta.38 (the remote cutover): no switch to read before it.
  let route: Route
  try {
    // As a plain SSH tab: the sign-in ends with its tab, and no tmux question applies.
    // It never runs the config's post-connect command (below), so none of
    // that command's reasons (its login shell, a shell it opens, a sudo it
    // does not call by name) holds it back. 2.1.3-beta.39 (containers under
    // machines): it signs in on the machine itself, as the account is the
    // machine's, so a config that runs in a container is read as the plain
    // block it is under it (no Runtime, no container name).
    const machine = d.machines.findByTarget(ssh)
    sayLaunch(sessionId, { machine: machine?.did ?? null }) // S2.8: the machine this launch resolved
    route = routeSshTab({ platform: d.platform, ssh: { ...ssh, detachable: false, postCommand: undefined, runtime: undefined, containerRef: undefined }, shellOnly: false, machine, bundledSha256: d.bundledSha256, ...passwordSignInOf(d, ssh) })
  } catch (err) {
    return signInNotStarted(win, sessionId, `the session helper's records could not be read (${(err as Error).message})`, cols, rows, 'launch')
  }
  if (route.via !== 'helper') return signInNotStarted(win, sessionId, route.why, cols, rows, route.reason)
  // 2.1.3-beta.32 (lane L15 review, MINOR): another helper file there. The
  // sign-in waits for this build's, as any tab the helper takes does, then
  // starts again by its own Restart; it never signs in through the earlier
  // file the record names. The user opened it, so its update may ask them.
  if (route.otherHelper) {
    if (takeRetryPress(sessionId)) retryPressOn(d, route.machine)
    else askingOn(d, route.machine)
    return helperUpdateWaitOf(win, d, sessionId, route.machine, { cols, rows })
  }
  const m = route.machine
  askingOn(d, m)
  const providerId = options.provider ?? DEFAULT_PROVIDER_ID
  const remote = tryGetProvider(providerId)?.remoteLaunch
  const via = remote?.accounts?.()
  if (!remote || !via) return signInNotStarted(win, sessionId, 'its provider\'s accounts do not sign in on other machines', cols, rows)
  let pty: RemoteHelperPty
  try {
    let held: { email?: string; method?: string } = {}
    try { held = d.profileSignIn?.(profileId) ?? {} } catch { held = {} }
    const signIn = { ...(held.email ? { email: held.email } : {}), ...(held.method ? { method: held.method } : {}) }
    // A sign-in starts its CLI's sign-in, never the config's post-connect command.
    const planOn = (folder: Pick<RemoteLaunchOptions, 'configDir' | 'cliConfigDir'>): RemoteLaunchPlan => remoteLaunchOf(remote, m, { ...options, provider: providerId, ssh: { ...ssh, reconnect: false, postCommand: undefined } }, settings, d.systemPrefersDark, remoteSessionId(sessionId), cols, rows, false, false, { ...folder, signIn })
    const folder = accountLaunchFolder(via, m, profileId)
    const plan = planOn(folder)
    // On a machine whose logind ends a
    // login's processes, its holder starts from an exec kept open for it, as
    // every other tab's there: the one-shot hold's holder is gone 10 s after
    // its exec ends (P3), before any sign-in could finish.
    pty = helperPtyOf(d, { appPtyId: sessionId, machine: m, installId: d.machines.installId(), runner: d.runner, spec: plan.spec, plan, kind: 'away', ...(route.anchored ? { anchored: true } : {}), account: { profileId, via, signIn: true, ...ownNameLaunch(folder, planOn) }, log: d.log })
  } catch (err) {
    return signInNotStarted(win, sessionId, (err as Error).message, cols, rows)
  }
  d.log(`[remote-helper] ${sessionId}: the sign-in of ${profileId} on ${m.user}@${m.host}:${m.port} (${m.did.slice(0, 8)}) through the session helper, session ${pty.sid}${route.anchored ? ', held by a connection kept open for it' : ''}`)
  setTransport(sessionId, 'open', pty)
  setTransport(sessionId, 'started', pty)
  // Only a default-provider (Claude) account has a sign-in window to close.
  if (via.provider) signInTabs.delete(sessionId)
  else signInTabs.set(sessionId, profileId)
  noteHeldAs(sessionId, { anchored: route.anchored })
  if (!win.isDestroyed()) win.webContents.send(`${IPC.SSH_FLOW_STATE}:${sessionId}`, remoteHelperFlowState(sessionId))
  // Through the one output pipeline (session-output.ts), as every other
  // tab's output: counted, and fed to the Watchdog as a local sign-in tab's
  // is (a no-op: a sign-in tab's is never armed). No run screen: a sign-in
  // runs no session. Sent while it is its session's current run (S2.6 H4).
  const output: SessionOutputRoute = { current: () => currentTerminal(pty) }
  pty.onData((data) => { emitSessionOutput(win, sessionId, data, output) })
  let readAfter = false
  pty.onExit((e) => {
    letGoOf(sessionId, 'open', pty)
    if (readAfter) return
    readAfter = true
    // Plan 2.1.3-beta.32 (D49): the code the helper there recorded for the
    // sign-in program (-1: the link to it was lost) goes on the notice, so
    // the renderer closes the tab only on 0 with the account read signed in.
    const code = e?.exitCode
    const exitCode = typeof code === 'number' && Number.isInteger(code) ? code : undefined
    // Its end reads the machine again (section 3.1.6), whatever ended it.
    void readMachineAccounts(accountsCtx(d), m, via).then((acc) => {
      const a = acc.accounts.find((x) => x.profileId === profileId)
      const state = a?.state ?? 'not-read'
      d.log(`[remote-helper] ${sessionId}: after the sign-in of ${profileId} on ${m.host}${exitCode === undefined ? '' : ` (exit ${exitCode})`}, it reads ${state}`)
      sendNotice(win, { kind: 'sign-in-ended', sessionId, did: m.did, profileId, state, ...(state === 'someone-else' && a?.facts?.identity ? { identity: a.facts.identity } : {}), ...(acc.provider ? { provider: acc.provider } : {}), ...(exitCode === undefined ? {} : { exitCode }) })
      // Signed in, the end D49 closes the tab on: the account's sign-in
      // window (a Claude account's: account-web/sign-in-link.ts) goes too.
      // Only the default provider's accounts have one, and theirs is the
      // read that names no provider (host-accounts.ts stateKey), as the
      // notice above reads it: the registry's own mark, not a name check.
      if (exitCode === 0 && !acc.provider && HOST_LAUNCHABLE_STATES.includes(state)) notifyRemoteSignInDone(profileId)
    })
  })
  const kill = pty.kill.bind(pty)
  pty.kill = (signal?: string) => {
    letGoOf(sessionId, 'open', pty)
    letGoOf(sessionId, 'started', pty)
    kill(signal)
  }
  return pty
}

/** Every added machine's accounts, as their last reads found them (no exec):
 *  the Machines page and the account cards (MACHINES_REMOTE_ACCOUNTS). */
export async function remoteAccountsState(): Promise<HostAccountsState> {
  const d = deps
  if (!d) return { machines: [] }
  const dids = d.machines.list().map((m) => m.did)
  // 2.1.3-beta.25 phase 4: one entry per machine for each provider's accounts.
  const machines: HostMachineAccounts[] = []
  for (const a of remoteAccountsProviders()) {
    let profiles: readonly HostProfile[] = []
    try { profiles = await a.via.profiles() } catch { profiles = [] }
    machines.push(...hostAccountsState(dids, profiles, a.via.provider).machines)
  }
  return { machines }
}

/** Section 3.1.6: a read of each machine named (all of them when absent),
 *  one exec per machine, at once: after a Check that passed, and at the
 *  start-up list. Each read goes to the listener as it lands. */
export async function readRemoteAccounts(dids?: readonly string[]): Promise<HostMachineAccounts[]> {
  const d = deps
  if (!d) return []
  const machines = d.machines.list().filter((m) => !dids || dids.includes(m.did))
  // 2.1.3-beta.25 phase 4: one exec per machine for each provider's accounts;
  // a provider other than the default (one whose accounts name it) is read
  // only while this computer holds an account of it (none: nothing of it to
  // show there).
  const reads: Array<Promise<HostMachineAccounts>> = []
  for (const a of remoteAccountsProviders()) {
    if (a.via.provider) {
      let held = 0
      try { held = (await a.via.profiles()).length } catch { held = 0 }
      if (held === 0) continue
    }
    for (const m of machines) reads.push(readMachineAccounts(accountsCtx(d), m, a.via))
  }
  return Promise.all(reads)
}

/** How a sign-out's exit status reads; `cli`, the CLI's name. */
function signOutExitText(code: number | null, cli = 'Claude Code'): string {
  if (code === 127) return `${cli} was not found there`
  // 2.1.3-beta.30 (lane L8 part 2, step L8.1): a Windows machine's sign-out
  // gives 126 for a CLI it found but could not start (scripts-windows.ts
  // `signout`: a .cmd whose path cmd.exe would read, or a start that fails).
  if (code === 126) return `${cli} could not be started there`
  if (code === 124) return 'it did not finish within 60 s'
  return code === null ? 'it gave no exit status' : `it exited ${code}`
}

/** Where to end a sign-in the app could not sign out with the service. */
const END_IT_THERE = 'in your Claude account settings on claude.ai'

/** Final review round 2 (F2-1): the account aliases the saved settings hold
 *  now, so main's answers name accounts as the renderer does; none when the
 *  settings do not read. */
function aliasesNow(d: RemoteHelperDeps): Record<string, string> | undefined {
  try { return accountAliasesOf(d.settings()) } catch { return undefined }
}

/**
 * Section 3.1.8: Sign out on a machine. Refused while a tab on that account
 * runs through the helper there, and (2.1.3-beta.20 fix round, MINOR-3)
 * while the helper keeps a session there that no open tab shows (a tab
 * closed with Leave running, or one inside its away clock): such a session's
 * CLI may run in that account's folder, and its account is not known here.
 * Then the machine is read (one exec), and the account's state decides
 * (MINOR-4): signed in as the machine's own sign-in, it is signed out only
 * with `confirmMachineOwn` (Q5: the renderer asks first, naming it as the
 * machine's own sign-in), its `~/.claude` stays, and a folder of it left
 * there goes too; signed in in its own folder (as itself or as another
 * account), or a folder of it left with no sign-in, the CLI's own sign-out
 * runs in that folder and the folder goes (only it). The machine is read
 * again after it, and the answer carries the account's state then.
 */
export async function signOutRemoteAccount(req: HostSignOutRequest): Promise<HostSignOutResult> {
  const d = deps
  if (!d || remoteAccountsProviders().length === 0) return { ok: false, message: 'Remote sessions through the session helper are not available here.' }
  const m = d.machines.get(req.did)
  if (!m) return { ok: false, message: 'That machine is not on this computer\'s list.' }
  if (!ACCOUNT_PROFILE_RE.test(req.profileId)) return { ok: false, message: 'That is not an account of this computer.' }
  // 2.1.3-beta.25 phase 4: the provider whose account folder that id is.
  const a = accountsOwning(req.profileId)
  if (!a) return { ok: false, message: 'That is not an account of this computer.' }
  const cli = cliOf(a.via)
  const endIt = endItThereOf(a.via)
  const name = machineName(m)
  // Open tabs on another account are known not to use this one's folder.
  const otherTabs = new Set<string>()
  for (const p of openTerminals()) {
    if (p.machineDid !== m.did) continue
    if (p.profileId === req.profileId) return { ok: false, message: `A tab on that account runs on ${name}. Close it, then sign out.` }
    otherTabs.add(p.sid)
  }
  const kept = await listKept({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m)
  if (!kept.ok) return { ok: false, message: `Nothing was signed out: the sessions on ${name} could not be listed (${kept.why}).` }
  const unknown = kept.sessions.filter((s) => !otherTabs.has(s.session))
  if (unknown.length > 0) {
    return { ok: false, message: `The session helper keeps ${unknown.length === 1 ? 'a session' : `${unknown.length} sessions`} on ${name} that no open tab shows (a tab closed with Leave running, or one closed in the last two minutes), and it may run on that account. Nothing was signed out: end ${unknown.length === 1 ? 'it' : 'them'} on the Machines page, or wait for a closed tab's session to end, then sign out.` }
  }
  let profiles: readonly HostProfile[] = []
  try { profiles = await a.via.profiles() } catch { profiles = [] }
  // Final review round 2 (F2-1): the Machines page shows this answer word for
  // word, so the account is named as its card names it, with a capital where
  // that starts a sentence. Round 3 (F3-1): a folder of an account this
  // computer does not hold (a read's `others`) is named so, never by its id.
  const who = accountNamer(profiles, aliasesNow(d))(req.profileId)
  const Who = sentenceStart(who)
  const ctx = accountsCtx(d)
  const before = await readMachineAccounts(ctx, m, a.via)
  if (!before.ok) return { ok: false, message: `Nothing was signed out: the accounts on ${name} could not be read (${before.why ?? 'no answer'}).`, state: 'not-read' }
  const acc = before.accounts.find((x) => x.profileId === req.profileId)
  const folder = acc?.folder === true || before.others.includes(req.profileId)
  const machineOwn = acc?.state === 'machine-own'
  if (!machineOwn && !folder) return { ok: true, message: `${Who} is not signed in on ${name}.`, state: acc?.state ?? 'not-signed-in' }
  if (machineOwn && req.confirmMachineOwn !== true) {
    return { ok: false, needsConfirm: 'machine-own', state: 'machine-own', message: `${Who} is signed in on ${name} by that machine's own sign-in (its ~/${a.via.links.home}), so signing it out signs out ${cli} there for everything that uses that sign-in.` }
  }
  const run = await signOutOnMachine(ctx, m, a.via, machineOwn ? 'own' : { profileId: req.profileId })
  // The machine's own sign-in out, a folder of the account left there goes too.
  const stray = machineOwn && folder && run.ok ? await signOutOnMachine(ctx, m, a.via, { profileId: req.profileId }) : null
  const after = await readMachineAccounts(ctx, m, a.via)
  const state = after.accounts.find((x) => x.profileId === req.profileId)?.state
  const withState = state ? { state } : {}
  d.log(`[remote-helper] sign-out of ${req.profileId}${machineOwn ? ' (the machine\'s own sign-in)' : ''} on ${m.host}: ${run.ok ? `logout ${run.logout ?? 'none'}, folder ${run.removed ? 'removed' : 'kept'}` : run.why}${stray ? `; its folder left there: ${stray.ok ? (stray.removed || stray.gone ? 'removed' : 'kept') : stray.why}` : ''}`)
  if (!run.ok) return { ok: false, message: `${Who} was not signed out on ${name}: ${run.why}.`, ...withState }
  if (run.gone) return { ok: true, message: `${Who} was not signed in on ${name} any more.`, signedOutWithService: false, ...withState }
  const told = run.logout === 0
  if (!machineOwn) {
    return told
      ? { ok: true, message: `Signed ${who} out on ${name}, and removed its folder there.`, signedOutWithService: true, ...withState }
      : { ok: run.removed, message: `Removed the sign-in of ${who} from ${name}. ${cli}'s sign-out there did not finish (${signOutExitText(run.logout, cli)}), so to end that sign-in everywhere, sign it out ${endIt}.`, signedOutWithService: false, ...withState }
  }
  const strayText = stray && !stray.ok ? ` A folder of ${who} left there was not removed: ${stray.why}.` : stray ? ` A folder of ${who} left there was removed too.` : ''
  return told
    ? { ok: !stray || stray.ok, message: `Signed out ${name}'s own sign-in (${who}).${strayText}`, signedOutWithService: true, ...withState }
    : { ok: false, message: `${name}'s own sign-in (${who}) was not signed out: ${cli}'s sign-out there did not finish (${signOutExitText(run.logout, cli)}). Run "${[a.via.signOut.program, ...a.via.signOut.args].join(' ')}" there, or end that sign-in ${endIt}.${strayText}`, signedOutWithService: false, ...withState }
}

/**
 * Section 3.1.8: Remove's sign-outs, while the machine answers (2.1.3-beta.20
 * fix round, MAJOR-1 and MAJOR-2). The account folders of this computer
 * there, named one by one (each of its accounts, and its folders of accounts
 * it no longer holds that the last read found), are signed out by the CLI's
 * own sign-out and removed, in one exec that needs no read first; only a
 * folder holding this install's marker is touched. A folder the app on
 * another computer made there is left, and the answer says so, as it names
 * any of this computer's folders left (an account removed here that no read
 * found). The machine's own sign-in is left as it is. The first folder that
 * cannot be removed stops Remove, and the answer says which. With the device
 * folder already gone there, nothing is signed out and Remove goes on as
 * before, naming what is still signed in there.
 */
export async function signOutForRemove(m: RemoteMachineRecord): Promise<{ ok: boolean; message: string }> {
  // 2.1.3-beta.25 phase 4: each provider's folders there, by its own CLI's
  // sign-out, in the registry's order; the first that cannot finish stops
  // Remove, saying what each before it signed out.
  const said: string[] = []
  for (const a of remoteAccountsProviders()) {
    const r = await signOutForRemoveOf(m, a.via)
    if (r.message) said.push(r.message)
    if (!r.ok) return { ok: false, message: said.join(' ') }
  }
  return { ok: true, message: said.join(' ') }
}

/** Remove's sign-outs of one provider's account folders on machine `m`. */
async function signOutForRemoveOf(m: RemoteMachineRecord, via: RemoteAccounts): Promise<{ ok: boolean; message: string }> {
  const d = deps
  const a = { via }
  if (!d) return { ok: true, message: '' }
  const cli = cliOf(via)
  const endIt = endItThereOf(via)
  const name = machineName(m)
  let profiles: readonly HostProfile[] = []
  try { profiles = await a.via.profiles() } catch { profiles = [] }
  // Final review round 2 (F2-1): named as the machine's card names them (the
  // page shows this answer as its notice); sentenceStart where a name starts a
  // sentence. Round 3 (F3-1): folders of accounts this computer does not hold
  // are counted as the card counts them ("an account no longer on this
  // computer"), and every list is joined as the card joins it (joinNames).
  const nameOf = accountNamer(profiles, aliasesNow(d))
  const held = new Set(profiles.map((p) => p.id))
  const isHeld = (id: string): boolean => held.has(id)
  const ids = [...profiles.map((p) => p.id), ...machineAccounts(m.did, profiles, via.provider).others]
  const run = await signOutListOnMachine(accountsCtx(d), m, a.via, ids)
  const done = namedAccounts(run.folders.filter((f) => f.removed && f.logout === 0).map((f) => f.profileId), nameOf, isHeld)
  const untold = namedAccounts(run.folders.filter((f) => f.removed && f.logout !== 0).map((f) => f.profileId), nameOf, isHeld)
  d.log(`[remote-helper] Remove's sign-outs on ${m.host}: ${run.folders.map((f) => `${f.profileId} logout ${f.logout ?? 'none'}${f.removed ? ', removed' : ''}`).join('; ') || 'none'}${run.ok ? `${run.deviceGone ? '; its device folder was gone' : ''}${run.left.length ? `; left ${run.left.join(', ')}` : ''}${run.elsewhere.length ? `; another computer's: ${run.elsewhere.join(', ')}` : ''}` : `; stopped: ${run.why}`}`)
  if (!run.ok) {
    const before = namedAccounts(run.folders.filter((f) => f.removed).map((f) => f.profileId), nameOf, isHeld)
    return { ok: false, message: `Nothing more was removed: the accounts signed in on ${name} could not all be signed out (${run.why ?? 'no answer'}).${before.count ? ` Signed out first: ${before.text}.` : ''}` }
  }
  if (run.deviceGone) return { ok: true, message: (await accountsLeftTextOf(m, via)).trim() }
  const parts: string[] = []
  if (done.count) parts.push(`Signed out ${done.text} there first.`)
  if (untold.count) {
    const one = untold.count === 1
    parts.push(`Removed the ${one ? 'sign-in' : 'sign-ins'} of ${untold.text} from it; ${cli}'s sign-out there did not finish for ${one ? 'it' : 'them'}, so end ${one ? 'that sign-in' : 'those sign-ins'} ${endIt}.`)
  }
  // Round 3 (F3-1): this install's folders the list did not name are for
  // accounts this computer does not hold, so they are named so (counted).
  if (run.left.length) {
    const one = run.left.length === 1
    parts.push(`${sentenceStart(notHeldName(run.left.length))} ${one ? 'stays' : 'stay'} signed in there: sign ${one ? 'it' : 'them'} out there, or end ${one ? 'that sign-in' : 'those sign-ins'} ${endIt}.`)
  }
  // Round 2 (R1): a folder with the marker of the builds before the install id
  // was in it, for an account this computer does not hold, is left and named
  // (round 3, F3-1: as every surface names such an account, never by its id).
  if (run.old.length) {
    const one = run.old.length === 1
    parts.push(`${one ? 'The folder' : 'The folders'} an earlier build of the app made there for ${notHeldName(run.old.length)} ${one ? 'stays' : 'stay'} signed in there as ${one ? 'it is' : 'they are'}: sign ${one ? 'it' : 'them'} out there, or end ${one ? 'that sign-in' : 'those sign-ins'} ${endIt}.`)
  }
  if (run.elsewhere.length) {
    const one = run.elsewhere.length === 1
    // Round 2 (R1): every one named by this computer's accounts: most likely its own from an earlier install whose id was lost.
    parts.push(run.elsewhere.every(isHeld)
      ? `${sentenceStart(joinNames(run.elsewhere.map(nameOf)))}: ${one ? 'its folder' : 'their folders'} there ${one ? 'carries' : 'carry'} another install's mark, and may be this computer's own from an earlier install of the app; ${one ? 'it was' : 'they were'} left as ${one ? 'it is' : 'they are'}. To sign ${one ? 'it' : 'them'} out from here, add the machine again and choose Adopt on the machine in ${one ? 'the' : 'each'} account's Machines row on the Accounts page; or sign ${one ? 'it' : 'them'} out on that machine.`
      : `${one ? 'One account folder' : `${run.elsewhere.length} account folders`} there ${one ? 'is' : 'are'} used by the app on another computer, and ${one ? 'was' : 'were'} left as ${one ? 'it is' : 'they are'}.`)
  }
  return { ok: true, message: parts.join(' ') }
}

/**
 * Round 2 (R1): Adopt in an account's Machines row on the Accounts page, the
 * user's own choice: folders the machine's last read names as another
 * install's, for accounts this computer holds (its own from an earlier install
 * whose id was lost, most likely), get this install's marker; nothing is signed in, out or removed.
 * Any other id is refused before anything runs (adoptAccountFolders).
 */
export async function adoptRemoteAccounts(req: HostAdoptRequest): Promise<HostAdoptResult> {
  const d = deps
  if (!d || remoteAccountsProviders().length === 0) return { ok: false, message: 'Remote sessions through the session helper are not available here.', adopted: [] }
  const m = d.machines.get(req.did)
  if (!m) return { ok: false, message: "That machine is not on this computer's list.", adopted: [] }
  // 2.1.3-beta.25 phase 4: the ids are one provider's (the first one's
  // owner); an id of another provider's is refused with the rest by its rule.
  const a = accountsOwning(req.profileIds[0] ?? '')
  if (!a || !req.profileIds.every((id) => ownsFolder(a.via, id))) return { ok: false, message: "Nothing was adopted: only a folder the machine's last read names as another install's, for one of this computer's accounts, can be adopted.", adopted: [] }
  const r = await adoptAccountFolders(accountsCtx(d), m, a.via, req.profileIds, aliasesNow(d))
  // Final review round 2 (F2-2): main's sentence reaches the log only when some id was not adopted.
  d.log(`[remote-helper] Adopt on ${m.host}: ${r.adopted.length ? r.adopted.join(', ') : 'none'}${r.ok ? '' : ` (${r.message})`}`)
  return r
}

/** Section 3.1.8: a machine that does not answer keeps what is signed in
 *  there. The accounts its last answered read found there, and where to end
 *  each; '' when it found none (or it was never read this run, which says so). */
export async function accountsLeftText(m: RemoteMachineRecord): Promise<string> {
  // 2.1.3-beta.25 phase 4: each provider's, in the registry's order.
  let out = ''
  for (const a of remoteAccountsProviders()) out += await accountsLeftTextOf(m, a.via)
  return out
}

/** accountsLeftText for one provider's accounts. */
async function accountsLeftTextOf(m: RemoteMachineRecord, via: RemoteAccounts): Promise<string> {
  const a = { via }
  const endIt = endItThereOf(via)
  let profiles: readonly HostProfile[] = []
  try { profiles = await a.via.profiles() } catch { profiles = [] }
  const acc = machineAccounts(m.did, profiles, via.provider)
  const name = machineName(m)
  // A provider other than the default that holds no account here, and was never read there, has nothing to say.
  if (acc.readAt === null && via.provider && profiles.length === 0) return ''
  if (acc.readAt === null) return ` The app has not read which ${via.provider ? `${cliOf(via)} ` : ''}accounts are signed in on ${name} since it started; any signed in there stay signed in until you sign them out there, or end those sign-ins ${endIt}.`
  // Final review round 2 (F2-1): named as the machine's card names them.
  // Round 3 (F3-1): its folders of accounts this computer does not hold
  // counted as the card counts them, never by their ids, and joined as the
  // card joins them (Remove's not-answering question, removeNotAnsweringText).
  const d = deps
  const nameOf = accountNamer(profiles, d ? aliasesNow(d) : undefined)
  const held = new Set(acc.accounts.map((x) => x.profileId))
  const left = namedAccounts([...acc.accounts.filter((x) => x.folder).map((x) => x.profileId), ...acc.others], nameOf, (id) => held.has(id))
  if (left.count === 0) return ''
  const one = left.count === 1
  return ` ${sentenceStart(left.text)} ${one ? 'stays' : 'stay'} signed in on ${name} until you sign ${one ? 'it' : 'them'} out there, or end ${one ? 'that sign-in' : 'those sign-ins'} ${endIt}.`
}

/** One machine's sessions, by list mode (2.1.3-beta.19 section 1.2). */
async function sessionsOn(d: RemoteHelperDeps, m: RemoteMachineRecord): Promise<RemoteMachineSessions> {
  // 2.1.3-beta.42 (lane REACH41, PR 2): the look in flight, or an answer less than 10 s old, or a new one: the machine's one owner's.
  const look = await reach?.ask(m.did)
  // An answer of the owner is the answer, a look cut as the PC slept too (not reached): the asker never makes an ssh of its own. Null: the
  // machine is not known any more; none: no owner yet.
  if (look) return (look.view as RemoteMachineSessions | undefined) ?? machineSessions(m.did, look.listing)
  if (look === null) return machineSessions(m.did, { ok: false, why: 'that machine was removed' })
  return machineSessions(m.did, await listKept({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m))
}

/** The sessions the helper keeps on each machine named (all of them when
 *  `dids` is absent): one list exec per machine, at once. */
export async function listRemoteSessions(dids?: readonly string[]): Promise<RemoteMachineSessions[]> {
  const d = deps
  if (!d) return []
  const machines = d.machines.list().filter((m) => !dids || dids.includes(m.did))
  return Promise.all(machines.map((m) => sessionsOn(d, m)))
}

/** End on the Machines card: one kept session, by its machine and the
 *  helper's session id, that no open tab holds. */
export async function endRemoteSession(did: string, sid: string): Promise<RemoteActionResult> {
  const d = deps
  if (!d) return { ok: false, message: 'Remote sessions through the session helper are not available here.' }
  const m = d.machines.get(did)
  // A machine removed since keeps no session this app can reach: Remove is
  // refused while its helper lists one (machines.ts remove). So there is
  // nothing to end, and a close's End closes the tab and records no
  // left-running entry for it (2.1.3-beta.19 final-head review).
  if (!m) return { ok: true, message: 'That machine is no longer on this computer\'s list, so nothing is kept there for this app to end.' }
  for (const p of openTerminals()) if (p.sid === sid) return { ok: false, message: 'A tab shows that session. Close it there and choose End.' }
  const listed = await listKept({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m)
  if (!listed.ok) return { ok: false, message: `Nothing was ended: ${listed.why}.` }
  const rec = listed.sessions.find((s) => s.session === sid)
  if (!rec) return { ok: true, message: 'That session had ended already.' }
  const driver = RemoteDriver.forEnd({ appPtyId: rec.label, machine: m, installId: d.machines.installId(), runner: d.runner, log: d.log, ...(d.signals ? { signals: d.signals } : {}) })
  const r = await driver.endKept(rec)
  // The list asked for after this End is a new look, not an answer from before it.
  try { reach?.stale(did) } catch { /* the owner's own */ }
  d.log(`[remote-helper] ${sid}: ${r.ok ? 'ended' : `not ended (${r.why})`} on ${m.host} from the Machines page`)
  // 2.1.3-beta.32 (lane L15): an earlier helper copy kept for it may go now.
  if (r.ok) sweepEarlierSoon(d, m.did)
  return r.ok ? { ok: true, message: `Ended the session on ${machineName(m)}.` } : { ok: false, message: `The session on ${machineName(m)} was not ended: ${r.why}.` }
}

/**
 * End of a tab's own kept session, by its app session id (the close
 * question's End, or Remove of a session left running): the open tab's, or,
 * with none open, the one on machine `did` (the left-running entry's).
 */
export async function endRemoteTab(sessionId: string, did?: string): Promise<RemoteActionResult> {
  const open = transportOf(sessionId)?.open
  if (open) {
    // 2.1.3-beta.42 (PARI42 PR 4, D5): the tab's session is marked ending from the ask, not only from its terminal's exit, so a Restart
    // asked of the tab meanwhile finds it going (restartRemoteProgram) and a start of the same id waits for the end, as it does for a close.
    const ending = open.end()
    waitBeforeNextStart(remoteSessionId(sessionId), ending.then(() => undefined, () => undefined))
    const r = await ending
    try { reach?.stale(open.machineDid) } catch { /* the owner's own */ }
    return r.ok ? { ok: true, message: 'Ended.' } : { ok: false, message: `The session was not ended: ${r.why}.` }
  }
  if (!did) return { ok: false, message: 'No machine keeps that session.' }
  return endRemoteSession(did, remoteSessionId(sessionId))
}

/**
 * 2.1.3-beta.43 (WAIT42 PR 8, #825): one machine's list for a reader with no start behind it (the Resume sessions window, offer-standing.ts),
 * through the machine's one owner of the looks, so a look already in flight is joined. Null: no machine of that id here, or no owner yet.
 */
export async function listingOfMachine(did: string): Promise<KeptListing | null> {
  const d = deps
  if (!d) return null
  let m: RemoteMachineRecord | undefined
  try { m = d.machines.get(did) } catch { m = undefined }
  if (!m) return null
  const look = await reach?.ask(m.did)
  return look?.listing ?? null
}

/**
 * A left-running entry's liveness by list mode (2.1.3-beta.19 section 1.2),
 * for the config `target` reaches: 'verified' with the app session ids whose
 * holder list mode names, or 'unverified' when the machine is not added or
 * list mode did not answer (fail-open: nothing is pruned).
 */
export async function remoteHelperLiveness(target: { host: string; port: number; username: string }, sessionIds: readonly string[]): Promise<DetachedRemoteLiveness> {
  const d = deps
  const unverified: DetachedRemoteLiveness = { outcome: 'unverified', liveSessionIds: [] }
  if (!d) return unverified
  let m: RemoteMachineRecord | undefined
  try { m = d.machines.findByTarget(target) } catch { m = undefined }
  if (!m) return unverified
  // 2.1.3-beta.42 (lane REACH41, PR 2): through the machine's one owner of the looks, as the Machines page's list is.
  const look = await reach?.ask(m.did)
  if (look === null) return unverified
  const listed = look?.listing ?? await listKept({ runner: d.runner, installId: d.machines.installId(), log: d.log }, m)
  if (!listed.ok) return unverified
  const held = new Set(listed.sessions.map((s) => s.session))
  return { outcome: 'verified', liveSessionIds: sessionIds.filter((id) => held.has(remoteSessionId(id))) }
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-tab stores holds `sessionId`, store by store, for the teardown ledger
 *  only (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function remoteTabStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return {
    openTabs: !!transportOf(sessionId)?.open, startedThroughHelper: !!transportOf(sessionId)?.started, heldAs: !!transportOf(sessionId)?.held,
    signInTabs: signInTabs.has(sessionId), freshAsked: freshAsked.has(sessionId), programRestarts: programRestarts.has(sessionId),
    statusModels: statusModels.has(sessionId), promptsSeen: promptsSeen.has(sessionId),
    lastPath: lastPath.has(sessionId), restoredTabs: restoredTabs.has(sessionId), keptOn: keptOn.has(sessionId),
    keptShown: keptShown.has(sessionId), clockShown: clockShown.has(sessionId), conversations: conversations.has(sessionId),
    standings: !!transportOf(sessionId)?.standing,
  }
}
