/**
 * The session directory (plan S2.2): one record per
 * tab id, for the session's identity and liveness. A partner terminal is its
 * own record (`<id>-partner`), as before.
 *
 * Before it, five stores each held one part of the same facts and were
 * written on different paths: pty-manager.ts's ptySessions (the process that
 * is the session's), refreshWaitSpawns (a spawn accepted with no process yet)
 * and restartKills (a Restart's kill whose next process has not started), the
 * session registry's live set, and the launch bindings' launchProviders. Now
 * each is a field of the tab's record, written in the same places as before
 * and read through the functions here. No release, no order and no owner
 * changed with the move (plan S2.2): the five facts keep their writers and
 * their lifetimes, and a record holds nothing the five stores did not.
 *
 * A run carries its input (plan S2.4): the launch line's hold, the writes held
 * behind it and the last submitted write, before that pty-manager.ts's
 * launchPendingSessions, pendingWrites and recentWrites, keyed by the tab. A
 * run that stops being its session's process lets them go (nothing writes to
 * it any more, and the kill's cleanup emptied the stores they came from), so
 * a newer run of the tab starts with its own and an old one keeps nothing.
 *
 * Who writes it: only pty-manager.ts (the run, the pending start, the Restart
 * mark), the session registry (the live mark, for pty-manager.ts's two
 * writers) and the launch bindings (the launch's provider), and for the tab's
 * account (S2.7.4, below) the writers of each moment that names it. Everyone
 * else reads. The directory names no provider (it holds a ProviderId as a value),
 * and it imports nothing at run time.
 *
 * What waits on a process's end (plan S2.5.2) is here too: one end record
 * per process (ProcessEnd), made by the first thing that waits on it, which
 * can come before the process is adopted (a launch's folder and its early-exit
 * check) or without it ever being adopted (a launch that failed after its
 * process started). A run carries its process's end record; the run's folder,
 * the window closer waiting on a killed run, and the end a carry waits for
 * (before them three stores of pty-manager.ts: the agent runs' folders, the
 * window closers on exit and the ending runs) are its fields, written by
 * sessions/process-gone.ts, which walks them when the process ends. A tab's
 * record keeps the runs that are no longer its process and have not reported
 * their exit (`ending`), and is kept while one is there.
 *
 * A run carries its provider's part (plan S2.7): what the provider's package
 * keeps for that one run, opaque here, made by the spawn under way before its
 * process is adopted (the record's spawn part, as its identity is) and placed
 * on the run at the adoption. A tab keeps its providers' bounded tab facts (its
 * slot, one per provider id): kept across its runs, its kill, exit and close,
 * the oldest let go past each fact's own bound, and a record holding only them
 * is kept and is never live.
 *
 * A tab's record keeps two logging facts too (S2.7's second part): the run
 * the logging switches stop (the indexed run) and the mark of a run the
 * switches and rules leave out (the not-indexed mark), before that
 * pty-manager.ts's indexedRuns and notIndexedSessions, keyed by the tab. Each
 * is the tab's, not one run's: the indexed run is kept from its run's kill to
 * the session's end, and the mark is written between a kill and the next
 * start, when the tab has no run. A record holding either is kept.
 *
 * A tab's record keeps which account it runs on (S2.7.4): one field, written
 * by the launch that names it (the account identity module's capture, the
 * launch bindings' lease bind, pty-manager.ts for a plain shell) and by a
 * start through the helper or a status line on another machine
 * (setRunAccount: session-signals/helper-status.ts, the account identity module), read
 * by every store that held a copy. A fact of the tab: kept across a run's end
 * (a kill, an exit, a Restart, a Switch's gap, the session's end), which it
 * keeps the record for, and let go of by the tab's close (markTabClosed),
 * after which nothing writes it until a spawn opens the tab again. Whether a
 * run is on it now is the record's own facts, or the reader's.
 *
 * A tab's record keeps its transport part (S2.8): how the tab reaches its
 * session through the session helper on another machine (its open terminal,
 * its latest start's route mark, how the helper holds it), before that three
 * stores of the remote helper module (remote-helper/index.ts openTabs,
 * startedThroughHelper and heldAs), keyed by the tab. One part per tab, opaque
 * here: that module alone writes and reads it, and lets go of each of its
 * facts at that fact's own points (its terminal's exit or kill, the tab's next
 * start, the renderer's kill door), as before. A record holding it is kept;
 * a tab closed while a run of it still ends is given no new one until a spawn
 * opens the tab again.
 *
 * A run carries its launch facts (S2.8, LaunchFacts below): what its launch
 * said of itself, one read-only record per run for every kind of tab, from
 * the launch's own options (read before its spawn) and the places that decide
 * its route and its machine, placed on the run at its adoption. A start that
 * failed leaves none, and nothing in them is saved.
 *
 * What a tab holds of a feature's (S2.9) is not here: each feature says so
 * where it takes it (release-table.ts hold), kept by the tab's id beside the
 * records, and it never makes, keeps or changes a record. The directory only
 * answers whether an id is an open tab (isOpenTab), for a hold that is made
 * for open tabs alone (the browser view's).
 *
 * A tab's record keeps the session's keys (S2.6 H1; S2.10): its key table, and
 * a mark that they are open, from a spawn's first lines (openSession) to the
 * session's end (closeSessionKeys). While they are, a take claims its key for
 * the spawn's identity before it acquires (takeKey). The mark keeps no record.
 */
import type { IPty } from 'node-pty'
import type { BrowserWindow } from 'electron'
import type { ProviderId } from '../../shared/types'
import type { RunKey } from './release-table'

/** Where a run is: `live` while it is its session's process; `ending` once
 *  it was killed (a write or resize error kills it too since S2.6, H4: before,
 *  it was `detached`, dropped and left running), or replaced by a newer run of
 *  its tab with no kill (adoptRun; no spawn does that today, each opens with
 *  killPty); `ended` once its session ended with it, or once its process's
 *  exit was walked (process-gone.ts, runGone; a run dropped after that is
 *  `ended` at once). An ending run is in its record's `ending` until its exit
 *  is walked. A label for logs and for the steps that release by it; nothing
 *  decides on it yet. */
export type RunPhase = 'live' | 'ending' | 'ended'

/** A run's input (plan S2.4), written by pty-manager.ts's writePty and its
 *  launch timer only, `userKeys` by run-input.ts alone. */
export interface RunInput {
  /** The process is still the bare shell, its launch line queued ~300 ms
   *  behind it: a write is held, not typed into that shell. */
  launchPending: boolean
  /** The writes held meanwhile, replayed in order when the line is written,
   *  dropped when it never is. */
  readonly pending: string[]
  /** The last submitted write and when it went (the 300 ms repeat check,
   *  run-input.ts). */
  lastSubmit: { readonly data: string; readonly at: number } | null
  /** How many writes of the window were keys of the user's own (2.1.3-beta.42, #853; run-input.ts). */
  userKeys: number
}

/** The session's logging run, as its end tells it (the logging service's
 *  supervisor; any object with this call). */
export interface RunLog {
  runEnd(sessionId: string, at: number, status: string): void
}

/** An account lease a process's end lets go of (the second provider's). */
export interface EndLease { release(): void }

/**
 * What waits on one process's end (plan S2.5.2): one record per process, made
 * by the first thing that waits on it, before or without an adoption. ONE exit
 * listener per process walks it (process-gone.ts), and ONE grace timer when a
 * killed process has something with a grace waiting. Written by process-gone.ts
 * (and its folder through setRunFolder, here); read by pty-manager.ts's folder
 * wait and the teardown ledger's reader.
 */
export interface ProcessEnd {
  readonly proc: IPty
  /** Its tab, once a launch or an adoption named it. */
  sessionId: string | null
  /** Its run, once adopted. */
  run: Run | null
  /** Its exit was reported and walked. */
  gone: boolean
  /** Its one exit listener is on the process. */
  listening: boolean
  /** When its run was killed (Date.now()), for the line a quit's wait ends with; null when no kill was noted. */
  killedAt: number | null
  /** The session's own exit point, once armed (pty-manager.ts, right after
   *  the adoption since S2.6 H3): only then does an exit reach the session's
   *  end, and the window closer at an exit. */
  sessionExit: ((exitCode: number) => void) | null
  /** The session's exit point was reached for its run before its exit was
   *  walked (S2.6: a launch that failed after its adoption, H3; a grace that
   *  found its process gone, H2): its exit then walks the process-gone rows
   *  only. */
  sessionEnded: boolean
  /** S2.6 H2: the next ask, after the grace, whether the process is gone. */
  recheck: ReturnType<typeof setTimeout> | null
  /** The folder an agent run was started in, until its exit is reported (the
   *  help folder's rebuild waits for that exit). Written by setRunFolder. */
  readonly folder: string | null
  /** Settles when its exit is reported (or at once when no listener could be
   *  added): what the folder wait waits for. */
  readonly exited: Promise<void>
  readonly exitedNow: () => void
  /** The bundled console host's early-exit check, run once at the exit. */
  early: (() => void) | null
  /** A killed run's not-indexed window closer (a kill with no lease), run at
   *  the exit or at the grace. */
  closer: (() => void) | null
  /** Account leases let go of at the exit or at the grace. */
  readonly leases: EndLease[]
  /** The run-ended settle a carry waits on: true at the exit, false at the
   *  grace, with the not-indexed window it closes. */
  carry: ((reported: boolean) => void) | null
  /** A quit's waits for this process. */
  readonly quitWaits: Array<() => void>
  /** The one grace timer, while one runs. */
  grace: ReturnType<typeof setTimeout> | null
}

/** A run's provider part (plan S2.7): its provider's id, and what that
 *  provider's package keeps for the run. Opaque here and to pty-manager.ts:
 *  only the provider's own folder knows its type. */
export interface RunPart {
  readonly id: ProviderId
  readonly part: unknown
}

/** S2.7, second part: the run the logging switches stop, with the config and
 *  the provider its launch was indexed under. */
export interface IndexedRun {
  readonly configId?: string
  readonly provider: ProviderId
}

/** S2.7, second part: the tab runs left out of the logs, since `since`, as
 *  the provider it runs (its conversation is that provider's). */
export interface NotIndexedMark {
  readonly since: number
  readonly provider: ProviderId
}

/** One process that was its tab's (today's PtySession). */
export interface Run {
  readonly session: SessionRecord
  /** Its identity in its tab, 1, 2, 3... (S2.6 H1): the spawn's, given before
   *  it acquired anything (spawnSeq), so its keys are claimed for it. */
  readonly seq: number
  readonly ptyProcess: IPty
  /** What waits on its process's end (made at the adoption when nothing made
   *  it before). */
  readonly end: ProcessEnd
  /** Its logging run: null until bound after the adoption, and when the
   *  session is not logged. The session's end ends it. */
  logSup: RunLog | null
  /** Its process's end, made at the adoption: true once its exit was
   *  reported and walked (process-gone.ts, runGone), false once its grace
   *  passed first (every killed run has a grace since S2.6 H2). A run never
   *  killed whose exit is never reported never settles. */
  readonly ended: Promise<boolean>
  /** The window of the spawn that started it: its output and its exit go there. */
  readonly window: BrowserWindow
  /** What that window named its start, sent back with the pty:exit that ends it (public issue 908). Who sends which:
   *   - a run that ends by itself, or a replaced one that ends before the next start is asked for: its own start's;
   *   - a replaced run that ends while a start waits or once one runs: no exit (a waiting start is handed its end);
   *   - a start that came to nothing: its own, on the end it was handed, else on a -1 of its own; refused after a wait
   *     while the replaced process has still to end, it sends none and names that end (nameEndingRuns);
   *   - refused or failed in the answer to pty:spawn with no end handed to it: no exit; the replaced run's end keeps
   *     its own mark, and the window ends the tab by the answer;
   *   - a start the window did not name: the exit carries the code alone. */
  readonly startMark?: string
  /** The agent CLI it runs, or null for a plain shell (WP2: a provider
   *  switch-off must see running sessions). */
  readonly agent: ProviderId | null
  /** The app itself started a CLI in this terminal: a local session of an
   *  assistant, or an SSH session whose launch line the app typed, until the
   *  SSH flow sees that CLI end at the shell. Only these get the exit keys
   *  when the app quits (gracefulExitPty); every other terminal is just
   *  closed. The SSH flow writes it after adoption, only while the run is
   *  current. */
  appStartedCli: boolean
  /** A sign-in tab on this computer: the provider whose
   *  CLI the app types into it. The tab is shell-only, so `agent` is null.
   *  Read by countUnleasedAgentSessions alone, so the tab counts as that
   *  provider in use for as long as its process is open, as the CLI setup
   *  terminal does (setup-handlers countCliSetupInUse). Everything that reads
   *  `agent` or `appStartedCli` (the Watchdog, the canvas marker, Ask, channel
   *  messages, the exit keys at quit) still treats the tab as a terminal. */
  readonly signInProvider?: ProviderId
  readonly phase: RunPhase
  /** Its input: with the hold when a launch line is queued behind it, and
   *  nothing held and no submitted write when it is adopted. */
  readonly input: RunInput
  /** Its provider's part (S2.7), made by its spawn before the adoption; null
   *  for a run whose launch made none (a terminal tab, an SSH session, the
   *  default provider's launch until S2.7's second part). */
  readonly provider: RunPart | null
  /** S2.7.4: a plain shell's hold on the profile it was started under (its
   *  release), for the run's life: set by holdProfile, let go of by the
   *  cleanup row that takes it (takeProfileHold). */
  readonly profileHold: (() => void) | null
  /** S2.8: what its launch said of itself (LaunchFacts), placed at the adoption; null for a run adopted with no
   *  launch under way (a test's adoption). */
  readonly launch: LaunchFacts | null
}

/** S2.8: how a run reaches its program: on this computer, started by node-pty
 *  (`local`) or held by the session helper here (`local-helper`: the helper
 *  took the tab's terminal as its own at the spawn, a kept session's take-over
 *  too; a hold that fails after the spawn leaves the fact as said); on
 *  another machine, through the session helper there (`remote-helper`: the
 *  remote helper module's start door answered, so a start that started
 *  nothing, or one that waits for that machine's helper update, is
 *  `remote-helper` too). 2.1.3-beta.40 (lane LEG39, PR 6): the old SSH path's
 *  fourth value, `ssh`, is deleted with the path. */
export type LaunchRoute = 'local' | 'local-helper' | 'remote-helper'

/**
 * S2.8: what a run's launch said of itself. One per run, for every kind of
 * tab, frozen: set from the launch's own options before its spawn
 * (beginLaunch), with its route and a remote tab's machine said by the place
 * that decides each (sayLaunch: spawnPlainPty and spawnAgentPty, the session
 * helper's manager as it takes a terminal, the take-over, the remote helper's
 * start, the old SSH path), and placed on the run at its adoption. A start
 * that failed leaves none. Nothing of it is saved or read from the
 * terminal's class. Its provider is the run's `agent`; the account is not
 * here: the tab's is accountOf(tabId).
 *
 * Where each field comes from, exactly (a reader that authorises on a fact
 * reads this):
 *  - machine, route, configuredFolder, designatedWorktree and configId come
 *    from the launch's own options and the places that decide them, and from
 *    nothing an agent or a remote machine writes (a transcript, a status line,
 *    a hook event, a terminal title).
 *  - labelFolder, resumeUuid and configLabel are labels only: nothing may
 *    authorise on them. The first two are the launch's resume option, a
 *    conversation target, and that target can first have been read off a
 *    transcript (a restored tab's saved target; the one a managed launch's
 *    Restart carries through its wait): they are not a folder the app serves.
 *  - configuredFolder is where the config's cwd resolves on THIS computer, and
 *    names a folder served from here only when machine is 'local' (a remote
 *    tab's is the same resolution of its config, a folder of no root:
 *    localServedFolders gives none for it).
 */
export interface LaunchFacts {
  /** 'local' for a run on this computer; else the id of the registered
   *  machine its start resolved, or null when it resolved none (a NOT-YET
   *  shape whose config names no registered machine, a run with no remote
   *  machines). Never 'local' for a tab on another machine: no say of 'local'
   *  is taken (sayLaunch). */
  readonly machine: string | null
  readonly route: LaunchRoute
  /** The config's folder, resolved (path-utils resolveCwd(options.cwd));
   *  never a resumed conversation's folder. Meaningful as a folder of this
   *  computer only when `machine` is 'local'. */
  readonly configuredFolder: string
  /** The worktree the app designates for an agent run on this computer, from
   *  the configured folder and the tab's id (canvas-worktree.ts); null for a
   *  terminal, a sign-in tab, a run on another machine, a home (or above)
   *  folder and a folder that is not a primary git checkout. */
  readonly designatedWorktree: string | null
  /** A label only: the resume's folder, else the config's folder as given.
   *  The resume's can be a folder first read off a transcript (above). */
  readonly labelFolder: string | undefined
  /** The resume option's conversation id, a label (above). */
  readonly resumeUuid: string | undefined
  /** The config's id, only one that passes CANVAS_CONFIG_ID_RE. */
  readonly configId: string | undefined
  readonly configLabel: string | undefined
}
/** No key of LaunchFacts names an account or a profile: npm run typecheck fails here on one (the tab's account is accountOf's). */
type LaunchKeyNamingAnAccount = Extract<Lowercase<keyof LaunchFacts>, `${string}account${string}` | `${string}profile${string}`>
const LAUNCH_FACTS_NAME_NO_ACCOUNT: [LaunchKeyNamingAnAccount] extends [never] ? true : never = true
/** The machine of a launch on this computer: its own options say it (beginLaunch), no place that decides says it (sayLaunch). */
const LOCAL_MACHINE = 'local'
/** What the launch's own options give, read before its spawn (beginLaunch); `machine` 'local' for a launch on this computer. */
export type LaunchOwnFacts = Omit<LaunchFacts, 'machine' | 'route' | 'designatedWorktree'> & { readonly machine?: typeof LOCAL_MACHINE }
/** What the place that decides each says during the spawn (sayLaunch). */
export type LaunchSaid = Partial<Pick<LaunchFacts, 'machine' | 'route' | 'designatedWorktree'>>

/** A session's end parked on a pending start: the run whose exit it is, and
 *  that exit's code. */
export interface ParkedEnd {
  readonly run: Run
  readonly exitCode: number
  /** S2.6 H1: the other runs of the tab whose exits arrived while the start was still pending (the first one is the
   *  parked end; a later one only had its code dropped before S2.6). They go with it, whichever of the two ways it
   *  goes: the keys they still hold are let go of when the start lands, or before the session's end when it does not,
   *  never while the start is pending (that start has not claimed anything to replace them yet, so an older run's
   *  release of a key by the tab's id would reach what the start reserved). */
  later?: Run[]
}

/** A spawn accepted with no process yet: a profile refresh wait, the project
 *  gate, or a launch pty:spawn is still preparing (refreshWaitSpawns' entry
 *  before S2.2). A close or a sweep cancels it; a newer spawn of the id supersedes
 *  it and inherits its parked session end. It holds no writes: a write to a
 *  tab with no process is dropped (pty-manager.ts writePty, plan 1.5 H6). */
export interface PendingStart {
  /** The identity its run will have (spawnSeq; S2.6 H1): it exists before
   *  the first acquisition. */
  readonly seq: number
  readonly cancel: () => void
  /** The session end of the process this spawn replaced, whose exit arrived
   *  while the start was pending and was handed to it (the first one is
   *  kept). Run by the cancel and by a start that fails with no process;
   *  carried over, not run, by a spawn that supersedes this one; dropped when
   *  the start lands. Data, not a closure (plan S2.5.2): the run and its
   *  exit code, for pty-manager.ts's finishSession. */
  parkedEnd?: ParkedEnd
  /** The window the spawn was for. ADR-009 round 2 (Lens C2): when killPty
   *  cancels a start that has no parked session end (a fresh spawn that never
   *  had a process, the common case), it sends a synthetic pty:exit through
   *  this window, so the card never strands on a starting spinner (a
   *  killAllPty that does not quit the app: the update-install path re-throws
   *  on a failed installer launch). Not on the supersede path, which clears
   *  the start before killPty runs, or with the window destroyed. */
  readonly window: BrowserWindow
  /** What the window named this start: the exit that says it came to nothing names it (Run.startMark). */
  readonly startMark?: string
  /** The agent the start will run (null: a plain shell), so turning a
   *  provider off sees a start that has not landed yet. */
  readonly agent?: ProviderId | null
}

/** The end a carry waits for: the killed run, and its wait's end (made at
 *  the kill: process-gone.ts awaitRunEnded). */
export interface AwaitedEnd {
  readonly run: Run
  readonly ended: Promise<boolean>
}

/** S2.7.4: which account a tab runs on: its provider, and the account's id
 *  there (an app profile's id, or the provider's own id for the account),
 *  null for the provider's default account. Never an e-mail. */
export interface TabAccount {
  readonly provider: ProviderId
  readonly id: string | null
}

/** One tab's record. */
export interface SessionRecord {
  readonly id: string
  /** The session has not ended: set where a run is adopted and cleared by
   *  the session's end, through the session registry's markPtySessionAlive and
   *  markPtySessionGone (isPtySessionLive). A stored fact, not "a run exists":
   *  it stays true from a kill to the exit, across a Restart, after a write
   *  error and with a parked session end. */
  readonly live: boolean
  /** A spawn accepted with no process yet. */
  readonly starting: PendingStart | null
  /** The process that is the session's now. */
  readonly run: Run | null
  /** 0: no Restart is pending. Otherwise a Restart killed the session's
   *  process and its next one has not started yet, and the number is the
   *  order the mark was made in (the bound drops the oldest). */
  readonly restartMark: number
  /** The provider the tab's local launch (or take-over) started, until the
   *  first part of its teardown (the launch bindings' unbindLaunchProvider). */
  readonly launchProvider: ProviderId | null
  /** The runs that are no longer the session's process and have not
   *  reported their exit: killed (a write or resize error's end too) or
   *  replaced (`ending`), put here by dropRun and adoptRun.
   *  Each goes when its process's exit is walked (process-gone.ts, runGone),
   *  not at its grace: a process still there is still ending (S2.6 H2: the
   *  grace asks whether it is gone, and if so reaches its exit point and the
   *  run goes from here then). The record is kept while one is here. */
  readonly ending: ReadonlySet<Run>
  /** The killed run whose end a Switch account's carry waits for, the newest
   *  such kill's (a kill that held an account lease), with that wait's own
   *  end: true at its exit, false at its grace, made at the kill (before it,
   *  the session's entry in pty-manager.ts's ending runs). Until it settles. */
  readonly awaitedEnd: AwaitedEnd | null
  /** The session's keys are open: from a spawn's first lines (openSession)
   *  to the session's end (closeSessionKeys). While they are, a take claims
   *  its key in the record's key table (takeKey, S2.6 H1), and the line a
   *  process that never ends writes names what the tab holds under the
   *  session's end rows (process-gone.ts). A mark: it never keeps the record. */
  readonly keysOpen: boolean
}

/** A record's fields, writable here, and the order its run and its pending
 *  start were first held in: the runs and the pending starts are listed in
 *  that order, as the two maps they replace iterated (a map keeps a key's
 *  place when it is set again, and puts it last when it was deleted first). */
type Slots = { -readonly [K in Exclude<keyof SessionRecord, 'ending'>]: SessionRecord[K] } & {
  readonly ending: Set<Run>; runOrder: number; startOrder: number
  /** S2.6 H1: the identities given (`seq`), the one the spawn under way holds (null once adopted), and the key table:
   *  which identity holds each key, with the release its claim gave. */
  seqs: number; spawnSeq: number | null; readonly keys: Map<RunKey, { readonly seq: number; readonly release: () => void }>
  /** S2.7: the provider part the spawn under way makes, placed on its run at the adoption, dropped with its claims. */
  spawnPart: RunPart | null
  /** S2.7: the tab's slot: each provider's bounded tab facts, by the fact's name. */
  tab: Map<ProviderId, Map<string, unknown>> | null
  /** When the tab's account was last written (setAccount), by the directory's clock; 0: never on this record. */
  accountAt: number
  /** S2.7, second part: the indexed run, and the order it was first held in (set again it keeps its place, as the
   *  map it replaces kept a key's; let go of and held again it is the newest); the not-indexed mark. */
  indexed: IndexedRun | null; indexedOrder: number
  notIndexed: NotIndexedMark | null
  /** S2.7.4: which account the tab runs on (accountOf): the tab's, from its write to the tab's close, and it keeps the
   *  record (settle). `closed`: the tab's close let go of it while something else still holds the record (a run still
   *  ending, a tab fact); no account is written then, until a spawn opens the tab again (openSession). */
  account: TabAccount | null; closed: boolean
  /** S2.8: the tab's transport part (transportPartOf), opaque here; it keeps the record (settle). */
  transport: object | null
  /** #848: the copy of what the window was sent for this tab (session-copy.ts), opaque here; it keeps the record
   *  (settle), so it outlives the program's exit and goes at the tab's close (release table row earlierOutput). */
  earlier: object | null
  /** The sign-in the program of the tab's last start on a machine ran on (ranSignInOf): it keeps the record (settle) and goes at the tab's close. */
  signIn: MachineSignIn | null
}
type RunSlots = { -readonly [K in keyof Run]: Run[K] }

const records = new Map<string, Slots>()
let clock = 0
/** S2.8: the launch of the spawn under way, its facts as far as they are said (beginLaunch, sayLaunch), until its
 *  adoption takes them (adoptRun), its failure drops them (dropSpawnClaims) or the next spawn begins its own. One at a
 *  time: a spawn runs from its first line to its adoption without a turn of the event loop. */
let underWay: { readonly id: string; readonly own: LaunchOwnFacts; readonly said: { -readonly [K in keyof LaunchSaid]: LaunchSaid[K] } } | null = null

function slots(id: string): Slots {
  let r = records.get(id)
  if (!r) {
    r = { id, live: false, starting: null, run: null, restartMark: 0, launchProvider: null, ending: new Set(), awaitedEnd: null, keysOpen: false, runOrder: 0, startOrder: 0, seqs: 0, spawnSeq: null, keys: new Map(), spawnPart: null, tab: null, indexed: null, indexedOrder: 0, notIndexed: null, account: null, accountAt: 0, closed: false, transport: null, earlier: null, signIn: null }
    records.set(id, r)
  }
  return r
}

/** A record that holds nothing goes, so the directory keeps no more than the
 *  stores it replaces did (what a tab holds of a feature's never keeps it:
 *  release-table.ts hold), and a run of it that is still ending (plan 2.1). A run of it keeps pointing at
 *  it, and is never current again (isCurrent). */
function settle(r: Slots): void {
  if (r.live || r.starting || r.run || r.restartMark !== 0 || r.launchProvider || r.ending.size > 0 || r.awaitedEnd) return
  if (r.spawnPart || r.transport || r.earlier || (r.tab?.size ?? 0) > 0) return
  if (r.indexed || r.notIndexed || r.account || r.signIn) return
  if (records.get(r.id) === r) records.delete(r.id)
}

// ---------------------------------------------------------------------------
// Reading.
// ---------------------------------------------------------------------------

export function session(id: string): SessionRecord | undefined { return records.get(id) }

/** The process that is the session's now. */
export function currentRun(id: string): Run | null { return records.get(id)?.run ?? null }

/** Whether this run is still its session's process: not replaced by a newer
 *  run, killed, or dropped after a write error. The one check that refuses a
 *  run's late output and writes. session-output.ts's emitRunOutput writes this
 *  rule out (it may only import this module's types): change the two together
 *  (tests/unit/sessions/run-output.test.ts pins that they agree). */
export function isCurrent(run: Run | null | undefined): run is Run { return !!run && run.session.run === run }

/** Every session's current run, in the order each was first held. */
export function currentRuns(): Run[] {
  return [...records.values()].filter((r) => r.run).sort((a, b) => a.runOrder - b.runOrder).map((r) => r.run as Run)
}

/** The ids with a current run (getActivePtySessionIds), in the same order. */
export function runningIds(): string[] { return currentRuns().map((run) => run.session.id) }

/** The session has not ended (isPtySessionLive). */
export function isLive(id: string): boolean { return records.get(id)?.live === true }

/** Main holds the session, running or on its way: a run, or a pending start. */
export function isLiveOrStarting(id: string): boolean {
  const r = records.get(id)
  return !!r && (r.run !== null || r.starting !== null)
}

// S2.7, second part: the read-only view of the current runs by id (runsById, in the shape of pty-manager.ts's old
// ptySessions) is gone: its four comparisons outside pty-manager.ts (the two providers' take-overs, the second
// provider's local launch and the launch bindings' pane) each ask isCurrentProcess.

// ---------------------------------------------------------------------------
// Writing: pty-manager.ts (the run, the pending start, the Restart mark).
// ---------------------------------------------------------------------------

/** A run that is not its session's process any more lets go of its input
 *  (plan S2.4): nothing writes to it, and a run whose exit is never reported
 *  stays reachable through its listeners, so it must not keep the last line
 *  the user submitted, nor the writes held behind a launch line that will not
 *  be written, nor the count of the user's keys. The launch timer that finds
 *  it so has nothing left to drop. */
function letGoOfInput(run: RunSlots): void {
  run.input.launchPending = false
  run.input.pending.length = 0
  run.input.lastSubmit = null
  run.input.userKeys = 0
}

/** Each run's `ended` settler, until it settled. */
const endedSettlers = new WeakMap<Run, (reported: boolean) => void>()

/** A run that is no longer its session's process is `phase` and goes into its
 *  record's `ending` until its exit is walked; one whose exit was walked
 *  already (no session's end armed for it: plan 1.5 H3) is `ended`. */
function leave(r: Slots, run: RunSlots): void {
  letGoOfInput(run)
  if (run.end.gone) { run.phase = 'ended'; return }
  run.phase = 'ending'
  r.ending.add(run)
}

/** A spawned process becomes its session's (pty-manager.ts, at its one
 *  registration), with the launch line's hold when one is queued behind it.
 *  A run it replaces in place is `ending`, as a killed one, and lets go of
 *  its input. */
export function adoptRun(id: string, fields: Pick<Run, 'ptyProcess' | 'window' | 'agent' | 'appStartedCli' | 'signInProvider' | 'startMark'>, launchPending = false): Run {
  const r = slots(id)
  const end = processEnd(fields.ptyProcess)
  let settleEnded!: (reported: boolean) => void
  const ended = new Promise<boolean>((resolve) => { settleEnded = resolve })
  // S2.7: the provider part its spawn made is the run's from here. S2.8: and its launch facts.
  const run: RunSlots = { ...fields, session: r, seq: r.spawnSeq ?? ++r.seqs, end, logSup: null, ended, phase: 'live', input: { launchPending, pending: [], lastSubmit: null, userKeys: 0 }, provider: r.spawnPart, profileHold: null, launch: takeLaunch(id) }
  r.spawnSeq = null
  r.spawnPart = null
  endedSettlers.set(run, settleEnded)
  end.sessionId = id
  end.run = run
  if (r.run) leave(r, r.run as RunSlots)
  else r.runOrder = ++clock
  r.run = run
  return run
}

/** A start that came to nothing left the session's end to the process it replaced: that end, still to come, is said of
 *  this start, the only one its window knows (public issue 908; Run.startMark). */
export function nameEndingRuns(id: string, startMark: string | undefined): void {
  for (const run of records.get(id)?.ending ?? []) (run as RunSlots).startMark = startMark
}

/** The session's current run, if any, is its process no more (before S2.2,
 *  `ptySessions.delete(id)`): `ending` at a kill (into `ending` until its exit
 *  is walked), `ended` at the session's end (its exit is the one being
 *  walked). It lets go of its input. */
export function dropRun(id: string, phase: Exclude<RunPhase, 'live'>): void {
  const r = records.get(id)
  if (!r?.run) return
  const run = r.run as RunSlots
  if (phase === 'ended') { run.phase = phase; letGoOfInput(run) }
  else leave(r, run)
  r.run = null
  settle(r)
}

export function pendingStart(id: string): PendingStart | undefined { return records.get(id)?.starting ?? undefined }

export function setPendingStart(id: string, start: PendingStart): void {
  const r = slots(id)
  if (!r.starting) r.startOrder = ++clock
  r.starting = start
}

/** The pending start goes (it landed, was cancelled or superseded); with
 *  `only`, only when that start is still the pending one. */
export function clearPendingStart(id: string, only?: PendingStart): void {
  const r = records.get(id)
  if (!r?.starting || (only !== undefined && r.starting !== only)) return
  r.starting = null
  settle(r)
}

/** Every pending start, with its tab id, in the order each was first held. */
export function pendingStarts(): Array<[string, PendingStart]> {
  return [...records.values()].filter((r) => r.starting).sort((a, b) => a.startOrder - b.startOrder).map((r) => [r.id, r.starting as PendingStart])
}

/** A Restart killed the session's process; its next one has not started.
 *  Marked again, a mark is the newest; past `max` marks the oldest go (an id
 *  past the bound ends as a close would). */
export function markRestart(id: string, max: number): void {
  slots(id).restartMark = ++clock
  const marked = [...records.values()].filter((r) => r.restartMark > 0)
  if (marked.length <= max) return
  marked.sort((a, b) => a.restartMark - b.restartMark)
  for (const r of marked.slice(0, marked.length - max)) { r.restartMark = 0; settle(r) }
}

/** The Restart mark goes: true when there was one (before S2.2,
 *  `restartKills.delete(id)`). */
export function takeRestart(id: string): boolean {
  const r = records.get(id)
  if (!r || r.restartMark === 0) return false
  r.restartMark = 0
  settle(r)
  return true
}

export function restartPending(id: string): boolean { return (records.get(id)?.restartMark ?? 0) > 0 }

// ---------------------------------------------------------------------------
// Writing: the session registry and the launch bindings.
// ---------------------------------------------------------------------------

/** The live mark. Called by the session registry's markPtySessionAlive and
 *  markPtySessionGone and from nowhere else; those two are called by
 *  pty-manager.ts alone (where a run is adopted, and at the session's end). */
export function setSessionLive(id: string, live: boolean): void {
  if (live) { slots(id).live = true; return }
  const r = records.get(id)
  if (!r) return
  r.live = false
  settle(r)
}

/** The launch bindings: the provider a local launch (or take-over) started,
 *  or null once its teardown's first part let it go. */
export function setLaunchProvider(id: string, provider: ProviderId | null): void {
  if (provider) { slots(id).launchProvider = provider; return }
  const r = records.get(id)
  if (!r) return
  r.launchProvider = null
  settle(r)
}

export function launchProviderOf(id: string): ProviderId | null { return records.get(id)?.launchProvider ?? null }

// ---------------------------------------------------------------------------
// What waits on a process's end (plan S2.5.2): process-gone.ts writes it.
// ---------------------------------------------------------------------------

/** Each process's end record, by the process: a process nothing refers to any
 *  more takes its record with it. */
const ends = new WeakMap<object, ProcessEnd>()
/** The end records that hold a run's folder, in the order each was first
 *  held (the order the folder wait finds them in). */
const folders = new Set<ProcessEnd>()

/** The process's end record, made when nothing made it before. */
export function processEnd(proc: IPty): ProcessEnd {
  let end = ends.get(proc)
  if (!end) {
    let exitedNow!: () => void
    const exited = new Promise<void>((resolve) => { exitedNow = resolve })
    end = { proc, sessionId: null, run: null, gone: false, listening: false, killedAt: null, sessionExit: null, sessionEnded: false, recheck: null, folder: null, exited, exitedNow, early: null, closer: null, leases: [], carry: null, quitWaits: [], grace: null }
    ends.set(proc, end)
  }
  return end
}
/** The process's end record, if anything waits on it. */
export function processEndOf(proc: IPty): ProcessEnd | undefined { return ends.get(proc) }
/** An agent run's folder is held (a folder) or let go of (null). */
export function setRunFolder(end: ProcessEnd, folder: string | null): void {
  ;(end as { folder: string | null }).folder = folder
  if (folder === null) folders.delete(end)
  else folders.add(end)
}
/** The end records that hold a run's folder, in the order each was first held. */
export function runFolders(): ProcessEnd[] { return [...folders] }

/** A killed run's end is what a carry waits for now (the newest kill's). */
export function awaitRunEnd(run: Run, ended: Promise<boolean>): void {
  ;(run.session as Slots).awaitedEnd = { run, ended }
}
/** That end settled: the record waits for it no more. */
export function runEndSettled(run: Run): void {
  const r = run.session as Slots
  if (r.awaitedEnd?.run !== run) return
  r.awaitedEnd = null
  settle(r)
}
/** The end a carry waits for, if any. */
export function awaitedEndOf(id: string): AwaitedEnd | null { return records.get(id)?.awaitedEnd ?? null }
/** The runs of the tab that are no longer its process and have not reported their exit. */
export function endingRuns(id: string): Run[] { return [...(records.get(id)?.ending ?? [])] }
/** The same, for every tab: what a quit's wait for the killed processes' exits reads (process-gone.ts, killedEndsWait). */
export function allEndingRuns(): Run[] { return [...records.values()].flatMap((r) => [...r.ending]) }
/** Its process's exit was walked: the run's `ended` is true, a run that is
 *  not its session's any more is `ended` and leaves `ending`, and the record
 *  goes when nothing else holds it. */
export function runGone(run: Run): void {
  settleRunEnded(run, true)
  const r = run.session as Slots
  if (r.run === run) return
  ;(run as RunSlots).phase = 'ended'
  if (r.ending.delete(run)) settle(r)
}
/** The run's `ended` settles (once): true at its walked exit, false at its
 *  grace (process-gone.ts). */
export function settleRunEnded(run: Run, reported: boolean): void {
  const settleEnded = endedSettlers.get(run)
  if (!settleEnded) return
  endedSettlers.delete(run)
  settleEnded(reported)
}

/** A spawn opens the session (pty-manager.ts, from its first lines, before
 *  it acquires anything, and again after the adoption): its keys are open,
 *  so a take claims its key in this record's key table (S2.6 H1), and the tab
 *  is open again. Keys already open stay open. */
export function openSession(id: string): void {
  const r = slots(id)
  r.closed = false
  r.keysOpen = true
}
/** The session's end closes its keys; the next spawn opens them again. Its
 *  keys go from the table (their rows ran), bar a spawn's under way (S2.6 H1). */
export function closeSessionKeys(id: string): void {
  const r = records.get(id)
  if (!r?.keysOpen) return
  r.keysOpen = false
  for (const [key, held] of r.keys) if (held.seq !== r.spawnSeq) r.keys.delete(key)
  settle(r)
}

/** S2.6 H1: the identity of the spawn under way, given once, before it acquires anything (its pending start's too). */
export function spawnSeq(id: string): number {
  const r = slots(id)
  return (r.spawnSeq ??= ++r.seqs)
}
/** S2.6 H1: claim `key` in the record's key table for the spawn under way (or the run, once adopted), then acquire, in
 *  one call, so an older run's end can never fall between the claim and the acquisition; `release` lets go of it when
 *  that run's process is gone and the key is still its own. The acquisition's value. With the session's keys not open,
 *  acquired unclaimed: its release is the session's end's, as before. */
export function takeKey<T>(id: string, key: RunKey, acquire: () => T, release: () => void): T {
  const r = records.get(id)
  if (r?.keysOpen) r.keys.set(key, { seq: r.spawnSeq ?? r.run?.seq ?? (r.spawnSeq = ++r.seqs), release })
  return acquire()
}
/** S2.6 H1: the spawn under way failed before its adoption: its claims leave the key table (what it acquired is the
 *  failure's to undo, by id, as before the table) and its identity goes, so the end of an older run never reads them as
 *  a newer holder's, and the next spawn takes an identity of its own. Nothing once adopted (the run's identity is no
 *  spawn's any more), nor while a pending start holds the identity (a spawn that deferred itself). S2.7: its provider
 *  part goes under the same rule (its failure let go of what the part held), last, so nothing of a record settle let
 *  go of is written after. */
export function dropSpawnClaims(id: string): void {
  if (underWay?.id === id) underWay = null // S2.8: a start that failed leaves no launch facts
  const r = records.get(id)
  if (!r || (r.spawnSeq !== null && r.starting?.seq === r.spawnSeq)) return
  if (r.spawnSeq !== null) {
    for (const [key, held] of r.keys) if (held.seq === r.spawnSeq) r.keys.delete(key)
    r.spawnSeq = null
  }
  if (r.spawnPart) { r.spawnPart = null; settle(r) }
}
/** S2.6 H1: a newer run of the tab (or the spawn under way) holds `key`: the session's end of `run` leaves it. */
export function keyHeldByNewer(run: Run, key: RunKey): boolean {
  const held = (run.session as Slots).keys.get(key)
  return held !== undefined && held.seq > run.seq
}
/** S2.6 H1: the keys the tab's runs still hold in its key table (a test's reader of the table). */
export function heldKeys(id: string): RunKey[] { return [...(records.get(id)?.keys.keys() ?? [])] }
/** S2.6 H2: the keys `run` itself still holds (its identity's), for the line a process that never ends writes: a newer
 *  run of the tab holds its own, and they are not held by this process's end. */
export function keysHeldBy(run: Run): RunKey[] {
  const own: RunKey[] = []
  for (const [key, held] of (run.session as Slots).keys) if (held.seq === run.seq) own.push(key)
  return own
}
/** S2.6 H1: the keys `run` still holds, taken out of the table, with the release each claim gave (process-gone.ts lets
 *  go of them when the run's process is gone and its session goes on). */
export function takeRunKeys(run: Run): Array<[RunKey, () => void]> {
  const keys = (run.session as Slots).keys
  const own: Array<[RunKey, () => void]> = []
  for (const [key, held] of keys) if (held.seq === run.seq) { keys.delete(key); own.push([key, held.release]) }
  return own
}
/** S2.9: whether the directory knows `id` as an open tab: it has a record, and no close let go of the tab since a
 *  spawn opened it (the closed rule). The browser view's hold reads it (release-table.ts row browserView), so a view
 *  under an id that is no open tab (a pane of its own, a tab closed) is never held. */
export function isOpenTab(id: string): boolean {
  const r = records.get(id)
  return r !== undefined && !r.closed
}

/** The tab's close lets go of the tab's account (S2.7.4: a fact of the tab,
 *  written no more until a spawn opens the tab again) and marks the tab
 *  closed (the closed rule: isOpenTab, setAccount, transportPartOf). */
export function markTabClosed(id: string): void {
  const r = records.get(id)
  if (!r) return
  r.account = null
  r.signIn = null
  r.closed = true
  settle(r)
}

/** A sign-in on a machine: that machine, and the account folder there a program ran under ('': the machine's own sign-in). */
export interface MachineSignIn { readonly did: string; readonly folder: string }
/** A start of tab `id` on a machine ran its program on `signIn`: what the next start on another one there carries from. Written
 *  on the record of an open tab only, kept across a Restart, let go of by the tab's close. */
export function noteSignInRan(id: string, signIn: MachineSignIn): void {
  const r = records.get(id)
  if (r && !r.closed) r.signIn = signIn
}
/** The sign-in the tab's last start on a machine ran on, or null. */
export function ranSignInOf(id: string): MachineSignIn | null {
  return records.get(id)?.signIn ?? null
}

// ---------------------------------------------------------------------------
// S2.7: the run's provider part and the tab's slot. Each provider's package
// reads and writes its own through the doors pty-manager.ts and the launch
// bindings hand it (providers/types.ts LifecycleCore); nothing here reads a
// part, or a tab fact's value.
// ---------------------------------------------------------------------------

/** The run whose end pty-manager.ts's walk of the release table is (endRun's,
 *  finishSession's) while it runs: its cleanup rows let go of what the run's
 *  part holds by the tab's id after the kill or the session's end dropped it. */
let walked: Run | null = null
export function walkingEnd<T>(run: Run | null, walk: () => T): T {
  const before = walked
  walked = run
  try { return walk() } finally { walked = before }
}

/** The part a read or a release by the tab's id reaches: the part of the run
 *  whose end is being walked, else the current run's, else the spawn under
 *  way's. Null when none of them carries one. */
export function partOf(id: string): RunPart | null {
  if (walked?.session.id === id) return walked.provider
  const r = records.get(id)
  return r?.run?.provider ?? r?.spawnPart ?? null
}

/** The spawn under way's part of `provider`, made by `make` when it has none
 *  (before its process exists, so a failure before the adoption lets go of it
 *  by the tab's id); undefined when the spawn's part is another provider's. */
export function spawnPartOf(id: string, provider: ProviderId, make: () => unknown): unknown {
  const r = slots(id)
  if (!r.spawnPart) r.spawnPart = { id: provider, part: make() }
  return r.spawnPart.id === provider ? r.spawnPart.part : undefined
}

/** Every current run's part of `provider`, then every spawn under way's, with
 *  its tab's id, each in the order its tab's record was made (no sort: a
 *  run's end walks them). */
export function partsOf(provider: ProviderId): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = []
  for (const r of records.values()) if (r.run?.provider?.id === provider) out.push([r.id, r.run.provider.part])
  for (const r of records.values()) if (r.spawnPart?.id === provider) out.push([r.id, r.spawnPart.part])
  return out
}

/** The parts the tab's runs still carry, its current run's first, then each
 *  ending one's (the teardown ledger's reader: a part a kill left held reads
 *  held until its exit is walked). */
export function tabPartsOf(id: string, provider: ProviderId): unknown[] {
  const r = records.get(id)
  if (!r) return []
  return [r.run, ...r.ending].flatMap((run) => (run?.provider?.id === provider ? [run.provider.part] : []))
}

/** Whether `proc` is `id`'s current run: false before its adoption, once it
 *  is ending or ended, and for another tab's process. */
export function isCurrentProcess(id: string, proc: IPty): boolean {
  const run = ends.get(proc)?.run ?? null
  return isCurrent(run) && run.session.id === id
}

/** Each (provider, fact)'s tabs, oldest first: set again, a tab is the newest
 *  (a map keeps the order its keys were last set in when each is deleted
 *  first). Each fact's order is its own. */
const tabOrders = new Map<string, Map<string, Slots>>()
const orderKey = (provider: ProviderId, fact: string): string => `${provider} ${fact}`

/** A tab fact of `provider`: kept on the tab's record (which it keeps), the
 *  newest of its fact; past `max` tabs holding that fact, the oldest let go. */
export function setTabFact(id: string, provider: ProviderId, fact: string, value: unknown, max: number): void {
  const r = slots(id)
  const slot = (r.tab ??= new Map()).get(provider) ?? new Map<string, unknown>()
  r.tab.set(provider, slot)
  slot.set(fact, value)
  const key = orderKey(provider, fact)
  const order = tabOrders.get(key) ?? new Map<string, Slots>()
  tabOrders.set(key, order)
  order.delete(id)
  order.set(id, r)
  while (order.size > max) {
    const oldest = order.keys().next().value
    if (oldest === undefined) break
    dropTabFact(oldest, provider, fact)
  }
}

/** The tab's fact of `provider`, undefined when it holds none. */
export function tabFact(id: string, provider: ProviderId, fact: string): unknown {
  return records.get(id)?.tab?.get(provider)?.get(fact)
}

/** The tab's fact of `provider` goes, with its place in its fact's order; the value it let go of, undefined when the
 *  tab held none. `settleAfter`: the record goes too when nothing else holds it (the one difference between the two
 *  doors below). */
function letGoTabFact(id: string, provider: ProviderId, fact: string, settleAfter: boolean): unknown {
  tabOrders.get(orderKey(provider, fact))?.delete(id)
  const r = records.get(id)
  const slot = r?.tab?.get(provider)
  if (!r || !slot || !slot.has(fact)) return undefined
  const value = slot.get(fact)
  slot.delete(fact)
  if (slot.size === 0) r.tab!.delete(provider)
  if (r.tab!.size === 0) r.tab = null
  if (settleAfter) settle(r)
  return value
}

/** The tab's fact of `provider` goes; the record goes when nothing else holds it. */
export function dropTabFact(id: string, provider: ProviderId, fact: string): void {
  letGoTabFact(id, provider, fact, true)
}

/** S2.7, second part: the tab's fact of `provider`, read and let go of by the
 *  spawn under way (a launch that consumes what its respawn kept for it).
 *  Unlike dropTabFact, the record is not settled here: between its first
 *  lines and its adoption the spawn holds the record by its open keys and
 *  its key table, which settle does not count, as before the fact was the
 *  tab's. Once adopted, the run holds the record; a launch that fails before
 *  its part exists is settled by the failed launch's kill rows (the spawn's
 *  claims settle only when a spawn part exists). Undefined when none. */
export function takeTabFact(id: string, provider: ProviderId, fact: string): unknown {
  return letGoTabFact(id, provider, fact, false)
}

/** Every tab holding `provider`'s `fact`, with its value, oldest first. */
export function tabFacts(provider: ProviderId, fact: string): Array<[string, unknown]> {
  return [...(tabOrders.get(orderKey(provider, fact)) ?? new Map<string, Slots>()).entries()].map(([id, r]) => [id, r.tab?.get(provider)?.get(fact)])
}

// ---------------------------------------------------------------------------
// S2.7, second part: the two logging facts of the tab (pty-manager.ts and the
// launch bindings write them, a provider's package reads and lets go of the
// mark through the doors it is handed).
// ---------------------------------------------------------------------------

/** The tab's run is indexed under `fact` (kept on its record), or no more (null). */
export function setIndexed(id: string, fact: IndexedRun | null): void {
  if (fact === null) {
    const r = records.get(id)
    if (!r?.indexed) return
    r.indexed = null
    settle(r)
    return
  }
  const r = slots(id)
  if (!r.indexed) r.indexedOrder = ++clock
  r.indexed = fact
}

/** The tab's indexed run, or null. */
export function indexedOf(id: string): IndexedRun | null { return records.get(id)?.indexed ?? null }

/** Every tab with an indexed run, with it, in the order each was first held. */
export function indexedSessions(): Array<[string, IndexedRun]> {
  const held = [...records.values()].filter((r) => r.indexed !== null).sort((a, b) => a.indexedOrder - b.indexedOrder)
  return held.map((r) => [r.id, r.indexed as IndexedRun])
}

/** The tab runs left out of the logs (kept on its record), or no more (null). */
export function setNotIndexed(id: string, mark: NotIndexedMark | null): void {
  if (mark === null) {
    const r = records.get(id)
    if (!r?.notIndexed) return
    r.notIndexed = null
    settle(r)
    return
  }
  slots(id).notIndexed = mark
}

/** The tab's not-indexed mark, or null. */
export function notIndexedOf(id: string): NotIndexedMark | null { return records.get(id)?.notIndexed ?? null }

// ---------------------------------------------------------------------------
// S2.7.4: which account the tab runs on. Its writers: a local launch (an
// account capture, a provider's lease becoming the tab's, a plain shell's
// profile), a start through the helper (the account it resolved or
// the one kept for its launch) and a status line on another machine
// (setRunAccount). Its readers ask it with a fact of their own (a capture
// held, a watch, a lease).
// ---------------------------------------------------------------------------

/** The tab runs on `account` (null: none known). Written on the tab's record
 *  only: a tab with no record (a served session with no run, a report for a
 *  tab main does not hold) makes none, and a closed tab's record takes none
 *  until a spawn opens the tab again, so nothing keeps a closed tab's record.
 *  None known keeps nothing. */
export function setAccount(id: string, account: TabAccount | null): void {
  const r = records.get(id)
  if (!r || r.closed) return
  r.account = account
  r.accountAt = ++clock
  if (account === null) settle(r)
}

/** A start through the helper, or a status line on another machine: the tab
 *  runs on `accountId` (undefined: no account known) under its current run's
 *  provider. A tab with no run, or a terminal's (it names no provider), has
 *  nothing written. */
export function setRunAccount(id: string, accountId: string | undefined): void {
  const provider = records.get(id)?.run?.agent
  if (provider) setAccount(id, accountId ? { provider, id: accountId } : null)
}

/** When the tab's account was last written, as a number that only ever grows: a later one than before says it has
 *  been written since, even where it was written as the same account or as none (the app log, log-facts.ts). */
export function accountWrittenAt(id: string): number {
  return records.get(id)?.accountAt ?? 0
}

/** The account the tab runs on, or null: kept from the session's end to the
 *  tab's close, so a walk of a run's end reads it on the record. */
export function accountOf(id: string): TabAccount | null {
  return records.get(id)?.account ?? null
}

// ---------------------------------------------------------------------------
// S2.8: a run's launch facts (LaunchFacts).
// ---------------------------------------------------------------------------

/** The spawn under way for tab `id` begins its launch facts with its options' own, read before its spawn (pty-manager.ts
 *  spawnPtyResolved). A spawn that begins again (a deferred one's re-entry, the next spawn) begins its own. */
export function beginLaunch(id: string, own: LaunchOwnFacts): void {
  underWay = { id, own, said: {} }
}
/** The place that decides a fact of tab `id`'s launch says it: the first say of each fact is kept, and a say for a tab
 *  with no spawn under way (after its adoption, or none) is refused. A machine said is a registered machine's id (or
 *  null: none resolved): a say of 'local' is refused here, so that no caller can make a launch on another machine
 *  read as this computer's (a launch on this computer is 'local' by its own options, beginLaunch). */
export function sayLaunch(id: string, said: LaunchSaid): void {
  if (underWay?.id !== id) return
  const into = underWay.said
  if (said.machine !== undefined && said.machine !== LOCAL_MACHINE && into.machine === undefined) into.machine = said.machine
  if (said.route !== undefined && into.route === undefined) into.route = said.route
  if (said.designatedWorktree !== undefined && into.designatedWorktree === undefined) into.designatedWorktree = said.designatedWorktree
}
/** The adoption takes the spawn under way's launch facts for tab `id`, whole and frozen; null when none is under way.
 *  A route none said is this computer's own for a launch here and the session helper's for one on another machine. */
function takeLaunch(id: string): LaunchFacts | null {
  const u = underWay
  if (u?.id !== id) return null
  underWay = null
  const machine = u.own.machine ?? u.said.machine ?? null
  return Object.freeze<LaunchFacts>({
    machine,
    route: u.said.route ?? (machine === LOCAL_MACHINE ? 'local' : 'remote-helper'),
    configuredFolder: u.own.configuredFolder,
    designatedWorktree: machine === LOCAL_MACHINE ? u.said.designatedWorktree ?? null : null,
    labelFolder: u.own.labelFolder,
    resumeUuid: u.own.resumeUuid,
    configId: u.own.configId,
    configLabel: u.own.configLabel,
  })
}

/** S2.8: the folders this computer may serve to `run` (the Agent Canvas's roots): its configured folder and its
 *  designated worktree, for an agent run on this computer; none for a terminal or a sign-in tab (no `agent`), a run on
 *  another machine, or a run with no launch facts. The canvas store's own floors (home or above, the resources folder, a
 *  volume root) stay its reader's: a folder named here can still be refused there. No caller yet. */
export function localServedFolders(run: Pick<Run, 'launch' | 'agent'>): string[] {
  const launch = run.launch
  if (!launch || launch.machine !== LOCAL_MACHINE || run.agent === null) return []
  return launch.designatedWorktree === null ? [launch.configuredFolder] : [launch.configuredFolder, launch.designatedWorktree]
}

// ---------------------------------------------------------------------------
// S2.8: the tab's transport part: how the tab reaches its session through the
// session helper on another machine. Written and read by the remote helper
// module only (remote-helper/index.ts), which lets go of each of its facts at
// that fact's own points; nothing here reads it.
// ---------------------------------------------------------------------------

/** The tab's transport part, or null. With `make`, a tab that has none is
 *  given the one `make` returns (its record made with it), unless the tab
 *  was closed while something still holds its record (S2.7.4's rule: nothing
 *  of a closed tab is written until a spawn opens it again, openSession). */
export function transportPartOf<T extends object>(id: string, make?: () => T): T | null {
  const held = records.get(id)?.transport as T | null | undefined
  if (held || !make) return held ?? null
  const r = slots(id)
  if (r.closed) return null
  const part = make()
  r.transport = part
  return part
}

/** The tab's transport part goes (its module let go of every fact it held),
 *  and with it the record, when nothing else holds it. */
export function dropTransportPart(id: string): void {
  const r = records.get(id)
  if (!r?.transport) return
  r.transport = null
  settle(r)
}

/** Every tab's transport part, with its tab's id, in the order its tab's
 *  record was made (no reader depends on the order). */
export function transportParts(): Array<[string, object]> {
  const out: Array<[string, object]> = []
  for (const r of records.values()) if (r.transport) out.push([r.id, r.transport])
  return out
}

/** #848: the tab's copy of what the window was sent (session-copy.ts), or null. */
export function earlierOf(id: string): object | null { return records.get(id)?.earlier ?? null }
/** #848: a spawn's copy, begun empty (it replaces the tab's earlier one). */
export function setEarlier(id: string, copy: object): void { slots(id).earlier = copy }
/** #848: the tab's copy goes (its close), and with it the record, when nothing else holds it. */
export function dropEarlier(id: string): void {
  const r = records.get(id)
  if (!r?.earlier) return
  r.earlier = null
  settle(r)
}
/** #848: every tab's copy, for the bound on all of them together. */
export function earlierAll(): object[] {
  const out: object[] = []
  for (const r of records.values()) if (r.earlier) out.push(r.earlier)
  return out
}

/** S2.7.4: `run`, a plain shell on a profile, holds that profile for its life
 *  (`release` lets go of it): the profile is in use while it runs, though no
 *  capture names it. */
export function holdProfile(run: Run, release: () => void): void {
  (run as RunSlots).profileHold = release
}

/** S2.7.4: the profile hold of the run whose end is being walked, else of the
 *  current run, taken out of it for the caller to let go of; null when it has
 *  none. A newer run's hold is never an older run's end's. */
export function takeProfileHold(id: string): (() => void) | null {
  const run = (walked?.session.id === id ? walked : records.get(id)?.run ?? null) as RunSlots | null
  const hold = run?.profileHold ?? null
  if (run) run.profileHold = null
  return hold
}
