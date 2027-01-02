/**
 * log-supervisor.ts — owns the logging utilityProcess worker (Logs v2: the
 * transcript-indexing worker, transcripts-worker.ts).
 *
 * The worker's lifecycle (fork, exit, backoff, restart budget and its recovery,
 * manual restart, shutdown) is the one Supervisor's
 * (src/main/services/supervisor.ts), shared with the hooks and usage-index
 * services. What is kept here is the logging service's own: its health row
 * (createInitialHealth, pushHealth via
 * emit(SERVICE_HEALTH_UPDATE)), the worker's messages, the query layer and the
 * while-down buffer.
 *
 * KEY DIFFERENCE from the hooks service: there is NO in-process DB fallback.
 * better-sqlite3 lives ONLY in the forked worker (out/main/transcripts-worker.js);
 * main must never load it. So after maxRestarts the logging service degrades
 * permanently (a visible log) rather than failing open. To keep the worker
 * module (and better-sqlite3) out of main's bundle this file imports the worker
 * ONLY by the transport types — never `./transcripts-worker` or `./transcripts-db`.
 *
 * Two robustness layers on top of the supervisor:
 *  - an id-keyed query() promise layer that rejects on error/worker-exit/timeout
 *    (a pending query never hangs);
 *  - a bounded, ORDERED while-down buffer for run-start/run-end/run-account/
 *    transcript-bind (drop-oldest + degrade on overflow; replayed in order on
 *    ready). Ordering of start -> bind -> end is preserved because all four
 *    share one queue.
 *
 * A third layer (WAIT42 PR 4): the ASK. The worker is one thread; one that hangs (a lock, a disk that stalls, a loop that
 * does not end) says nothing and is not dead, so nothing else would name it. The supervisor asks: `ping` every 10 s while a
 * Transcripts view follows, every 30 s otherwise, and only when it has heard nothing from the process that runs now in
 * that time (any word counts as life). No word in 5 s is one miss and a second ping goes at once; a second miss makes the
 * row `not-answering`. A process with nothing in its hands is therefore named 40 s after its last word (20 s with a page
 * open). What is NOT a silence: a job that said it is busy (until its `done` or its own limit, whatever words come
 * between), a question of our own that is still held to its limit, and a timer that fired more than 2 s late (main was held,
 * the PC slept). The way back is the process's first word: the buffer, then follow, then Keep for, each once. Restart is the
 * other way: it fails what waited, shows `restarting` from the press to ready, and ignores the old process's late words.
 *
 * Crash reconciliation is now WORKER-SIDE: the worker closes dangling runs and
 * resumes tails itself on every `open` — the supervisor no longer posts a
 * reconcile message.
 *
 * No default export (project convention).
 */
import { createInitialHealth, computeThroughput, SERVICE_ID, SERVICE_LABEL } from '../../shared/service-health'
import { IPC } from '../../shared/ipc-channels'
import { logError } from '../debug-logger'
import { logAt, type LogLevelWord } from '../log-at'
import { isKeepDays, type KeepDays } from '../../shared/logs-retention'
import { Supervisor } from '../services/supervisor'
import { WORKER_OPEN_LIMIT_MS, WORKER_JOB_LIMIT_MS, HOLD_FOR_TEST_JOB, HOLD_FOR_TEST_MAX_MS } from './log-worker-transport'
import type { ServiceHealth, DiagnosticsSnapshot, ThroughputSample } from '../../shared/service-health'
import type { ForkedTranscriptsWorker } from './fork-transcripts-worker'
import type { ToTranscriptsWorker, FromTranscriptsWorker } from './log-worker-transport'

export interface LogSupervisorOptions {
  /** P3.12 (Y1): every conversation's not-indexed windows, sent to each
   *  worker it starts. */
  notIndexedSnapshot?: () => { conversations: Record<string, Array<[number, number | null]>>; before: number | null }
  forkChild: () => ForkedTranscriptsWorker
  dbPath: string
  emit: (channel: string, payload: unknown) => void
  now?: () => number          // injectable clock for tests
  maxRestarts?: number        // permanent degrade after this many failed restarts (default 5)
  stableResetMs?: number      // a worker ready and running this long gives the restart budget back (default 5 min)
  bufferCapBytes?: number     // while-down buffer cap (default ~8 MB)
  queryTimeoutMs?: number     // safety timeout per query so it can never hang (default 15 s)
}

const DEFAULT_BUFFER_CAP_BYTES = 8 * 1024 * 1024
const DEFAULT_QUERY_TIMEOUT_MS = 15_000
/** A line of the worker's that names its own tag keeps it; one that names none is this service's. */
const OWN_TAG = /^\[[^\]\r\n]{1,40}\]/
// A rough byte estimate for the tiny lifecycle posts (run-start/run-end/
// run-account/transcript-bind) so they count toward the buffer cap without an
// expensive serialize. All buffered v2 messages are lifecycle-sized.
const LIFECYCLE_EST_BYTES = 256

/** WAIT42 PR 4: the ask. How often a quiet process is pinged (a Transcripts view on screen, or not), how long a ping has to
 *  be answered, how many unanswered pings name it, and how late a timer may fire before it is not trusted (main was held,
 *  the PC slept: the ask starts again from now, no miss counted). */
const ASK_FAST_MS = 10_000
const ASK_SLOW_MS = 30_000
const PING_REPLY_MS = 5_000
const MISSES_TO_NAME = 2
const LATE_TIMER_MS = 2_000

type RunStartMessage = Extract<ToTranscriptsWorker, { type: 'run-start' }>
/** The run metadata pty-manager hands runStart() (the `run-start` message's meta). */
export type RunStartMeta = RunStartMessage['meta']

type NewMessagesEvent = Extract<FromTranscriptsWorker, { type: 'new-messages' }>

type BufferedMessage =
  | RunStartMessage
  | Extract<ToTranscriptsWorker, { type: 'run-end' }>
  | Extract<ToTranscriptsWorker, { type: 'run-account' }>
  | Extract<ToTranscriptsWorker, { type: 'run-rename' }>
  | Extract<ToTranscriptsWorker, { type: 'transcript-bind' }>
  | Extract<ToTranscriptsWorker, { type: 'transcript-unbind' }>
  | Extract<ToTranscriptsWorker, { type: 'session-conversation-upsert' }>
  | Extract<ToTranscriptsWorker, { type: 'not-indexed-windows' }>

interface QueuedItem {
  msg: BufferedMessage
  bytes: number
}

interface PendingQuery {
  resolve: (rows: unknown[]) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout> | null
}

/** A question of our own that is still held to its limit: kept until answered, even after its asker gave up. */
interface AskedQuery {
  postedAt: number
  limitMs: number
}

export class LogSupervisor {
  private opts: LogSupervisorOptions
  private now: () => number
  private health: ServiceHealth = createInitialHealth(SERVICE_ID.logging, SERVICE_LABEL.logging, 'utility-process')
  // Last (eventsTotal, ts) sample throughput was computed against. eventsTotal
  // here maps onto the worker's messagesTotal ingest counter. Reset on respawn.
  private prevThroughput: ThroughputSample | null = null
  private worker: ForkedTranscriptsWorker | null = null
  private sup: Supervisor<ForkedTranscriptsWorker>

  // Ordered while-down buffer + its running byte total.
  private buffer: QueuedItem[] = []
  private bufferBytes = 0

  // id-keyed pending queries.
  private pending = new Map<number, PendingQuery>()
  private nextQueryId = 1

  // new-messages fan-out subscribers.
  private newMessagesSubs = new Set<(e: NewMessagesEvent) => void>()
  private cutSubs = new Set<(dids: string[]) => void>()

  // LG1: whether a Logs view is on screen. State, not a lifecycle message: it is
  // kept here, posted to the worker when it is listening, and posted again at
  // every ready (a restarted worker comes back following if a view is on screen).
  // Never in the while-down buffer: only the last word matters.
  private follow = false

  // LOGS40 PR 4: Keep for, the age saved in Settings (null = Forever). The same kind of state as follow: kept
  // here, posted to the worker when it is listening, and again at every ready when it names an age. Never in
  // the while-down buffer: only the last word matters, and a worker starts with none.
  private retention: KeepDays | null = null

  // WAIT42 PR 4: what was last said to the process that runs now. A worker starts with neither (not following, no age);
  // after a silence only what differs from these is said again, so an unchanged word is not repeated and a changed one is.
  private followSent = false
  private retentionSent: number | null = null

  // WAIT42 PR 4: the ask. `asking`: there is a process to ask (from its spawn to its exit, restart or shutdown).
  // `heardAt`: the clock's reading at its last word. `firstPingAt`/`lastPingAt`: the first unanswered ping and the latest;
  // `misses`: pings that went five seconds unanswered. `busy`: a job it said it is in (the opening has one from the spawn).
  // `asked`: the questions posted and not answered. `timerExpect`: when the ask's timer was meant to fire (a timer that
  // fires late is not a miss). `silentFrom`: the state it was in when it went silent, which is where it returns to.
  private asking = false
  private heardAt = 0
  private firstPingAt: number | null = null
  private lastPingAt: number | null = null
  private misses = 0
  private busy: { job: string; limitAt: number } | null = null
  private asked = new Map<number, AskedQuery>()
  private askTimer: ReturnType<typeof setTimeout> | null = null
  private timerExpect = 0
  private silentFrom: ServiceHealth['state'] | null = null
  /** The user pressed Restart: the row reads `restarting` from the press to ready, whatever the restart count is. */
  private restartingByUser = false
  /** Test only (holdWorkerForTest, reached through the e2e gate alone): what main saw while the process held itself. Times are
   *  Date.now(), the clock the process stamps its own hold with, on the same machine. */
  private holdProbe: { busyAt: number | null; doneAt: number | null; pings: number; silences: number; onDone: () => void } | null = null

  constructor(opts: LogSupervisorOptions) {
    this.opts = opts
    this.now = opts.now ?? (() => Date.now())
    this.sup = new Supervisor<ForkedTranscriptsWorker>({
      forkChild: () => this.opts.forkChild(),
      maxRestarts: opts.maxRestarts,
      stableResetMs: opts.stableResetMs,
      onSpawn: (w) => this.onWorkerSpawned(w),
      onExit: (forkError) => this.onWorkerExit(forkError),
      // Out of budget (maxRestarts exhausted). The supervisor has latched that
      // BEFORE this runs, so a late/self-kill exit cannot re-enter the restart
      // path. There is NO fallback engine: terminal until a manual restart.
      onExhausted: () => this.degradePermanently(),
      onRestartCount: (restarts) => { this.health = { ...this.health, restartCount: restarts } },
      onBudgetRestored: () => {
        this.said('info', 'transcripts worker stable; restart budget restored')
        this.pushHealth()
      },
    })
  }

  getDiagnosticsSnapshot(): DiagnosticsSnapshot {
    return { capturedAt: this.now(), services: [{ ...this.health, pid: this.workerPid() }] }
  }

  /** The worker's OS pid as it is now. A utility process has none until it has
   *  spawned (after the fork call returns), so it is asked at each snapshot,
   *  not once at fork. None while the worker is down or when the fork failed. */
  private workerPid(): number | null {
    const state = this.health.state
    if (!this.worker || (state !== 'starting' && state !== 'restarting' && state !== 'listening' && state !== 'not-answering')) return null
    try {
      const pid = this.worker.pid()
      return typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 ? pid : null
    } catch {
      return null
    }
  }

  /** An event the state line cannot say (a reason, a number, a time): one [logs] line. An event that only changes the
   *  state (a worker forked, ready, answering again, crashed) is said by "[services] logging: a -> b" alone. */
  private said(level: LogLevelWord, message: string): void {
    logAt(level, `[logs] ${message}`)
  }

  // Says the row changed, after every health mutation. The app's one publisher
  // builds the picture and decides whether the window hears it
  // (services/service-registry.ts), so nothing is built here. Guarded: the
  // window may be gone during teardown.
  private pushHealth(): void {
    try { this.opts.emit(IPC.SERVICE_HEALTH_UPDATE, null) } catch { /* window gone */ }
  }

  private isListening(): boolean {
    return this.health.state === 'listening'
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  start(): void {
    this.sup.start()
  }

  private onWorkerSpawned(w: ForkedTranscriptsWorker): void {
    this.worker = w
    w.transport.onMessage((m) => this.onWorkerMessage(m, w))
    // Fresh worker = fresh messagesTotal counter; forget the prior throughput
    // sample so the next health beat starts a clean interval (no negative rate).
    this.prevThroughput = null
    // The forked worker's OS pid is read when the row is built (see
    // workerPid), because a utility process has none yet at fork; the spawn
    // event pushes the row the moment it exists. A forked worker is a live
    // process but has not opened the DB: it has no uptime until it reports ready.
    try {
      w.onSpawn?.(() => { if (this.worker === w) this.pushHealth() })
    } catch { /* a handle that cannot report spawn is read on the next beat */ }
    this.health = {
      ...this.withoutSilence(),
      startedAt: null,
      state: this.restartingByUser || this.sup.getRestarts() > 0 ? 'restarting' : 'starting',
    }
    // A fresh process has been told nothing and has said nothing: the ask starts here, with the opening's own limit.
    this.followSent = false
    this.retentionSent = null
    this.startAsking(WORKER_OPEN_LIMIT_MS)
    // Tell the fresh worker to open (re-open) the DB. The worker closes dangling
    // runs + resumes tails itself, then posts `ready`; only then do we replay
    // the while-down buffer.
    w.transport.post({ type: 'open', dbPath: this.opts.dbPath })
    // P3.12 (Y1): the worker starts with every not-indexed window.
    const windows = this.opts.notIndexedSnapshot?.()
    if (windows) w.transport.post({ type: 'not-indexed-windows', ...windows, replace: true })
    this.pushHealth()
  }

  // -------------------------------------------------------------------------
  // Worker -> main messages
  // -------------------------------------------------------------------------

  private onWorkerMessage(m: FromTranscriptsWorker, from: ForkedTranscriptsWorker): void {
    // Once shutting down or permanently degraded the worker is dead/irrelevant;
    // ignore any messages still draining out of the pipe so a stale `ready`/`health`
    // can't flip the pill back to listening and clobber the degraded state.
    if (this.sup.isShuttingDown() || this.sup.isExhausted()) return
    // An earlier process's late word (a restart replaced it) is nobody's: it is not life, not an answer, not a log line.
    if (from !== this.worker) return
    this.heard()
    switch (m.type) {
      case 'pong':
        return
      case 'busy': {
        if (this.holdProbe && m.job === HOLD_FOR_TEST_JOB && this.holdProbe.busyAt === null) this.holdProbe.busyAt = Date.now()
        // A job the process is in: no ping, no miss until its done or its own limit. A limit that is no number is only a
        // word; one that is longer than the longest job is the longest.
        if (typeof m.limitMs === 'number' && Number.isFinite(m.limitMs) && this.asking) {
          const limit = Math.min(Math.max(1, m.limitMs), WORKER_JOB_LIMIT_MS)
          this.busy = { job: String(m.job), limitAt: this.now() + limit }
          this.armAsk()
        }
        return
      }
      case 'done': {
        if (this.holdProbe && m.job === HOLD_FOR_TEST_JOB && this.holdProbe.doneAt === null) {
          this.holdProbe.doneAt = Date.now()
          this.holdProbe.onDone()
        }
        if (this.busy && this.busy.job === m.job) {
          this.busy = null
          this.armAsk()
        }
        return
      }
      case 'ready': {
        // A replaced or exited worker's `ready` still draining out of its pipe
        // is not the current worker's: nothing is shown as listening, nothing
        // is replayed into a worker that has not opened the DB, and no stable
        // period starts.
        if (!this.sup.markUp(from)) return
        // The opening is over: its own limit ends, and the ask is the ordinary one from here.
        if (this.busy?.job === 'open') this.busy = null
        this.restartingByUser = false
        this.armAsk()
        this.health = {
          ...this.health,
          state: 'listening',
          host: 'utility-process',
          startedAt: this.now(),   // this worker's: each ready starts the uptime over
        }
        this.flushBuffer()
        // A worker starts not following: only an on view is said again. After the
        // replay, so its catch-up pass reads the tails the replay just bound.
        if (this.follow) this.postFollow(true)
        if (this.retention !== null) this.postRetention(this.retention)
        this.pushHealth()
        return
      }
      case 'health': {
        const ts = this.now()
        const sample: ThroughputSample = { eventsTotal: m.messagesTotal, ts }
        const throughputPerSec = computeThroughput(this.prevThroughput, sample)
        this.prevThroughput = sample
        this.health = {
          ...this.health,
          inFlight: m.inFlight,
          // v2 health shape: messagesTotal is the worker's ingest counter — it
          // maps onto the pill's eventsTotal slot (same "work done" semantic).
          eventsTotal: m.messagesTotal,
          throughputPerSec,
          dbBytes: m.dbBytes,
          lastHeartbeatAt: ts,
          lastFlushAt: ts,
        }
        this.pushHealth()
        return
      }
      case 'log': {
        const message = String(m.entry.message)
        logAt(m.entry.level, OWN_TAG.test(message) ? message : `[logs] ${message}`)
        this.pushHealth()
        return
      }
      case 'query-result': {
        this.asked.delete(m.id)
        this.armAsk()
        const p = this.pending.get(m.id)
        if (p) {
          if (p.timer) clearTimeout(p.timer)
          this.pending.delete(m.id)
          p.resolve(m.rows)
        }
        return
      }
      case 'cut-copies': {
        for (const cb of this.cutSubs) {
          try { cb(m.dids) } catch { /* never let a subscriber kill routing */ }
        }
        return
      }
      case 'new-messages': {
        for (const cb of this.newMessagesSubs) {
          try { cb(m) } catch { /* never let a subscriber kill routing */ }
        }
        return
      }
      case 'error': {
        if (m.id != null) {
          this.asked.delete(m.id)
          this.armAsk()
          const p = this.pending.get(m.id)
          if (p) {
            if (p.timer) clearTimeout(p.timer)
            this.pending.delete(m.id)
            p.reject(new Error(m.message))
          }
          return
        }
        // Un-correlated error: surface it on the pill (visible, never silent).
        this.health = { ...this.health, lastError: { message: m.message, ts: this.now() } }
        logError(`[logs] transcripts worker: ${m.message}`)
        this.pushHealth()
        return
      }
      default: {
        const _exhaustive: never = m
        void _exhaustive
        return
      }
    }
  }

  // -------------------------------------------------------------------------
  // Run lifecycle + binds — buffered while not listening, ordered
  // -------------------------------------------------------------------------

  /** Record a new run (one per spawn). pty-manager calls this at PTY spawn. */
  runStart(meta: RunStartMeta): void {
    this.enqueueOrSend({ type: 'run-start', meta })
  }

  /** Close the latest open run for the session (PTY exit). */
  runEnd(sessionId: string, ts: number, status: string): void {
    this.enqueueOrSend({ type: 'run-end', sessionId, ts, status })
  }

  /** Back-fill the account email on the latest open run (identity poll). */
  runAccount(sessionId: string, accountEmail: string): void {
    this.enqueueOrSend({ type: 'run-account', sessionId, accountEmail })
  }

  /** Update the display label on the latest open run (session rename), so the
   *  logs/history tab shows the custom work name durably. */
  renameRun(sessionId: string, configLabel: string, customName?: string): void {
    // LOGS40: the user's own name (not the generic label) also names the live conversation.
    this.enqueueOrSend({ type: 'run-rename', sessionId, configLabel, ...(customName ? { customName } : {}) })
  }

  /** Bind a discovered transcript file to the session's current run; the worker
   *  starts tailing it immediately. `sourceFormat` (P3.12): a Codex rollout is
   *  tailed with the Codex normalizer; absent = Claude's JSONL, as before. */
  bindTranscript(sessionId: string, path: string, confidence: 'exact' | 'heuristic', sourceVersion?: string, sourceFormat?: 'claude-jsonl' | 'codex-rollout', sourceIdentity?: string): void {
    this.enqueueOrSend(sourceFormat
      ? { type: 'transcript-bind', sessionId, path, confidence, sourceVersion, sourceFormat, ...(sourceIdentity ? { sourceIdentity } : {}) }
      : { type: 'transcript-bind', sessionId, path, confidence, sourceVersion })
  }

  /** P3.12 (Y1): when these Codex conversations were written while not
   *  indexed (their windows, whole) and `before`; buffered and ordered like
   *  every other lifecycle message. */
  notIndexedWindows(update: { conversations: Record<string, Array<[number, number | null]>>; before: number | null }): void {
    this.enqueueOrSend({ type: 'not-indexed-windows', conversations: update.conversations, before: update.before })
  }

  /** P3.12: the session is no longer on this transcript (a Codex claim let
   *  go): the worker drains and retires its tail; what it gave stays. Buffered
   *  and ordered like every other lifecycle message. */
  unbindTranscript(sessionId: string, path: string): void {
    this.enqueueOrSend({ type: 'transcript-unbind', sessionId, path })
  }

  /** #480: durably record the EXACT conversation a session is on (keyed by the app's
   *  sessionId). Fire-and-forget; buffered while the worker is down like every
   *  other lifecycle message. `updatedAt` is the bind's time, taken here even
   *  when the message waits in the buffer. Read back via the
   *  `session-conversation` query: at the start, where a Claude tab takes it
   *  over session-state.json when that file is behind it
   *  (session-restore-newest.ts has the rules), and by Save and close for a
   *  tab with no live exact bind (resume-handlers.ts). */
  persistSessionConversation(sessionId: string, path: string, uuid: string): void {
    this.enqueueOrSend({ type: 'session-conversation-upsert', sessionId, path, uuid, updatedAt: Date.now() })
  }

  /** LG1: a Logs view is on screen (the Logs page, or a session's Logs pane), or
   *  none is. On, the worker reads live transcripts at once and then every
   *  second; off, once a minute (a transcript with a backlog every second until it
   *  has caught up). Kept, and sent again at every ready. */
  setFollow(on: boolean): void {
    this.follow = on
    this.armAsk() // the pace moved: 10 s with a view on screen, 30 s without
    if (this.sup.isShuttingDown() || !this.isListening()) return
    this.postFollow(on)
  }

  private postFollow(on: boolean): void {
    this.followSent = on
    try { this.worker?.transport.post({ type: 'follow', on }) } catch { /* worker gone */ }
  }

  /** LOGS40 PR 4: Keep for: 1 year, 90 or 30 days, or null for Forever. A value that is none of those is
   *  ignored (it is neither kept nor sent). Kept, and sent again at every ready when it is an age. An age the
   *  worker already has is not sent again: main says it at every settings save, whatever the save was for, and each
   *  word starts the delete over from now (a restarted worker is told by its ready, not by this). */
  setRetention(days: number | null): void {
    if (days !== null && !isKeepDays(days)) return
    if (days === this.retention) return
    this.retention = days
    if (this.sup.isShuttingDown() || !this.isListening()) return
    this.postRetention(days, true)
  }

  /** `chosen`: the user just chose it; the word of a worker's start is not. */
  private postRetention(days: number | null, chosen = false): void {
    this.retentionSent = days
    try { this.worker?.transport.post({ type: 'retention', days, ...(chosen ? { chosen } : {}) }) } catch { /* worker gone */ }
  }

  /** 2.1.3-beta.44: the copies of machines the worker noted to be cut (machine-conversations.ts has them cut). */
  onCutCopies(cb: (dids: string[]) => void): void { this.cutSubs.add(cb) }

  /** Subscribe to the worker's new-messages fan-out. Returns an unsubscribe. */
  onNewMessages(cb: (e: { sessionId: string; configId: string | null; count: number }) => void): () => void {
    this.newMessagesSubs.add(cb)
    return () => { this.newMessagesSubs.delete(cb) }
  }

  /** Forward straight to the worker when listening; otherwise buffer (ordered),
   *  dropping the oldest + degrading if the cap would be exceeded. */
  private enqueueOrSend(msg: BufferedMessage): void {
    if (this.isListening() && this.worker) {
      this.worker.transport.post(msg)
      return
    }
    const cap = this.opts.bufferCapBytes ?? DEFAULT_BUFFER_CAP_BYTES
    this.buffer.push({ msg, bytes: LIFECYCLE_EST_BYTES })
    this.bufferBytes += LIFECYCLE_EST_BYTES
    // Drop the OLDEST buffered item(s) until back under the cap. A single item
    // larger than the cap still drops everything before it then sits alone
    // (we never silently discard the just-arrived message without recording it).
    let dropped = 0
    while (this.bufferBytes > cap && this.buffer.length > 1) {
      const old = this.buffer.shift()!
      this.bufferBytes -= old.bytes
      dropped += 1
    }
    if (dropped > 0) {
      this.health = {
        ...this.health,
        // A silent process stays silent: the row keeps saying so (and its process id), and the drops are counted and logged.
        state: this.health.state === 'not-answering' ? 'not-answering' : 'degraded',
        dropsTotal: this.health.dropsTotal + dropped,
      }
      this.said('warn',
        `while-down buffer exceeded ${cap}B: dropped ${dropped} oldest message(s)`)
      this.pushHealth()
    }
  }

  /** Replay the ordered buffer to the worker, then clear it. */
  private flushBuffer(): void {
    if (!this.worker || this.buffer.length === 0) {
      this.buffer = []
      this.bufferBytes = 0
      return
    }
    // Note: a worker death mid-flush loses the just-flushed messages — inherent to best-effort fork transport.
    for (const item of this.buffer) {
      this.worker.transport.post(item.msg)
    }
    this.buffer = []
    this.bufferBytes = 0
  }

  // -------------------------------------------------------------------------
  // WAIT42 PR 4: the ask — is the process there?
  // -------------------------------------------------------------------------

  /** The row without its silence: the key is gone the moment the process speaks again, or is replaced. */
  private withoutSilence(): ServiceHealth {
    const { silentSince: gone, ...rest } = this.health
    void gone
    return rest
  }

  /** How often a quiet process is pinged: 10 s with a Transcripts view on screen, 30 s without. */
  private askPeriod(): number {
    return this.follow ? ASK_FAST_MS : ASK_SLOW_MS
  }

  /** A fresh process has said nothing yet: its opening has its own limit (a ping waits for `ready`). */
  private startAsking(openLimitMs: number): void {
    const now = this.now()
    this.asking = true
    this.heardAt = now
    this.firstPingAt = null
    this.lastPingAt = null
    this.misses = 0
    this.asked.clear()
    this.silentFrom = null
    this.busy = { job: 'open', limitAt: now + openLimitMs }
    this.armAsk()
  }

  /** There is no process to ask (it exited, was replaced, or the app is closing): nothing is kept of the ask. */
  private stopAsking(): void {
    this.asking = false
    this.busy = null
    this.firstPingAt = null
    this.lastPingAt = null
    this.misses = 0
    this.asked.clear()
    this.silentFrom = null
    if (this.askTimer) {
      clearTimeout(this.askTimer)
      this.askTimer = null
    }
  }

  /** The process that runs now said something, anything: it is there. A silent row returns to what it was. */
  private heard(): void {
    if (!this.asking) return
    this.heardAt = this.now()
    this.firstPingAt = null
    this.lastPingAt = null
    this.misses = 0
    if (this.health.state === 'not-answering') this.recover()
    this.armAsk()
  }

  /** The first word after a silence. A process that was listening is told what was kept for it meanwhile: the
   *  while-down buffer, once and in order, then whether a view is on screen, then Keep for (as the user's choice), each
   *  only when it differs from what the process has. One that was still opening goes back to opening. */
  private recover(): void {
    const to = this.silentFrom ?? 'listening'
    this.silentFrom = null
    this.health = { ...this.withoutSilence(), state: to }
    if (to === 'listening') {
      this.flushBuffer()
      if (this.follow !== this.followSent) this.postFollow(this.follow)
      if (this.retention !== this.retentionSent) this.postRetention(this.retention, true)
    }
    this.pushHealth()
  }

  /** Name the process as not answering: the row says so and since when, what waited fails at once, and nothing more is
   *  posted to it but the ping (the lifecycle messages wait in the buffer, which keeps its cap). */
  private goSilent(): void {
    if (this.health.state === 'not-answering') return
    if (this.holdProbe) this.holdProbe.silences++
    const since = this.heardAt
    this.silentFrom = this.health.state
    this.busy = null
    this.asked.clear()
    this.misses = 0
    this.firstPingAt = null
    this.lastPingAt = this.now() // pings go on every period from here, so a slow process can come back
    this.health = { ...this.health, state: 'not-answering', silentSince: since }
    this.said('error', `transcripts worker has not answered since ${new Date(since).toISOString()}`)
    this.rejectAllPending('transcripts worker is not answering')
    this.pushHealth()
  }

  private sendPing(now: number): void {
    if (this.holdProbe) this.holdProbe.pings++
    if (this.firstPingAt === null) this.firstPingAt = now
    this.lastPingAt = now
    try { this.worker?.transport.post({ type: 'ping' }) } catch { /* gone: its exit says so */ }
  }

  /** When the oldest question still held runs out (null: none holds). A question holds when it was posted before any
   *  unanswered ping; its limit counts from the later of its post and the last word heard. */
  private holdUntil(): number | null {
    let hold: number | null = null
    for (const q of this.asked.values()) {
      if (this.firstPingAt !== null && q.postedAt >= this.firstPingAt) continue
      const at = Math.max(q.postedAt, this.heardAt) + q.limitMs
      if (hold === null || at < hold) hold = at
    }
    return hold
  }

  /** The next time the ask has anything to do. Only the busy job's limit while one is open; otherwise the first ping
   *  (a period after the last word, earlier if a held question runs out first) or, with a ping standing, the end of the
   *  hold, or five seconds after the ping. A silent process is pinged every period. */
  private nextAskDue(): number {
    if (this.health.state === 'not-answering') return (this.lastPingAt ?? this.heardAt) + this.askPeriod()
    if (this.busy) return this.busy.limitAt
    const hold = this.holdUntil()
    if (this.lastPingAt === null) {
      const at = this.heardAt + this.askPeriod()
      return hold === null ? at : Math.min(at, hold)
    }
    return hold ?? this.lastPingAt + PING_REPLY_MS
  }

  private armAsk(): void {
    if (this.askTimer) {
      clearTimeout(this.askTimer)
      this.askTimer = null
    }
    if (!this.asking || !this.worker || this.sup.isShuttingDown()) return
    const now = this.now()
    // A clock that went back: nothing is in the future of it.
    if (this.heardAt > now) this.heardAt = now
    if (this.lastPingAt !== null && this.lastPingAt > now) this.lastPingAt = now
    const delay = Math.max(0, this.nextAskDue() - now)
    this.timerExpect = now + delay
    this.askTimer = setTimeout(() => this.onAskTimer(), delay)
    // unref so the ask can't keep the process alive (no-op in tests)
    ;(this.askTimer as { unref?: () => void }).unref?.()
  }

  private onAskTimer(): void {
    this.askTimer = null
    if (!this.asking || !this.worker || this.sup.isShuttingDown()) return
    const now = this.now()
    const late = now - this.timerExpect
    if (late > LATE_TIMER_MS && this.health.state !== 'not-answering') {
      // Main was held or the PC slept: what the process could not say in that time is not a miss. The ask starts
      // again from now, and a job that is busy keeps the time it had left.
      this.heardAt = now
      this.firstPingAt = null
      this.lastPingAt = null
      this.misses = 0
      if (this.busy) this.busy = { ...this.busy, limitAt: this.busy.limitAt + late }
      this.armAsk()
      return
    }
    this.askStep(now)
    this.armAsk()
  }

  private askStep(now: number): void {
    if (this.health.state === 'not-answering') {
      if (now >= (this.lastPingAt ?? this.heardAt) + this.askPeriod()) this.sendPing(now)
      return
    }
    if (this.busy) {
      if (now >= this.busy.limitAt) this.goSilent()
      return
    }
    const hold = this.holdUntil()
    if (hold !== null && now >= hold) {
      this.goSilent()
      return
    }
    if (this.lastPingAt === null) {
      if (now >= this.heardAt + this.askPeriod()) this.sendPing(now)
      return
    }
    if (hold !== null) return // a question held to its limit: no miss is counted before it runs out
    if (now >= this.lastPingAt + PING_REPLY_MS) {
      this.misses++
      if (this.misses >= MISSES_TO_NAME) this.goSilent()
      else this.sendPing(now)
    }
  }

  // -------------------------------------------------------------------------
  // Queries — id-keyed promise layer that can never hang
  // -------------------------------------------------------------------------

  /** `timeoutMs`: a query that is slow by nature (Reclaim space compacts the file) is given its own time. */
  query(kind: string, args: Record<string, unknown>, timeoutMs?: number): Promise<unknown[]> {
    // A query while the worker is unavailable rejects quickly rather than
    // hanging — the caller can retry once the pill shows listening again.
    if (this.sup.isShuttingDown()) return Promise.reject(new Error('transcripts supervisor is shutting down'))
    // A silent process is asked nothing: the page says so and Restart is there, not a wait of 15 s.
    if (this.health.state === 'not-answering') return Promise.reject(new Error('transcripts worker is not answering'))
    if (!this.isListening() || !this.worker) {
      return Promise.reject(new Error(`transcripts worker not available (state=${this.health.state})`))
    }
    const id = this.nextQueryId++
    return new Promise<unknown[]>((resolve, reject) => {
      const limitMs = timeoutMs ?? this.opts.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`transcripts query timed out after ${limitMs}ms (kind=${kind})`))
        }
      }, limitMs)
      // unref so a pending query timer can't keep the process alive (no-op in tests).
      ;(timer as { unref?: () => void }).unref?.()
      this.pending.set(id, { resolve, reject, timer })
      // Held to its limit until answered, even when its asker gives up first (the process is still in it).
      this.asked.set(id, { postedAt: this.now(), limitMs })
      this.worker!.transport.post({ type: 'query', id, kind, args })
      this.armAsk()
    })
  }

  /** Reject + clear every pending query so none can hang (on exit/shutdown). */
  private rejectAllPending(reason: string): void {
    for (const [, p] of this.pending) {
      if (p.timer) clearTimeout(p.timer)
      p.reject(new Error(reason))
    }
    this.pending.clear()
  }

  // -------------------------------------------------------------------------
  // Worker exit -> restart with backoff -> permanent degrade
  // -------------------------------------------------------------------------

  private onWorkerExit(forkError?: Error): void {
    this.stopAsking()
    this.restartingByUser = false
    // The worker is gone either way: the row shows no process id and no uptime.
    if (forkError) {
      // The fork itself failed (a restart): shown as a crash with the reason.
      this.health = { ...this.withoutSilence(), pid: null, startedAt: null, state: 'crashed', lastError: { message: `fork failed: ${forkError.message}`, ts: this.now() } }
      this.said('error', `transcripts worker could not be forked: ${forkError.message}`)
    } else {
      this.health = { ...this.withoutSilence(), pid: null, startedAt: null, state: 'crashed', lastError: { message: 'worker exited', ts: this.now() } }
    }
    // Reject every in-flight query so no caller hangs on a dead worker.
    this.rejectAllPending('transcripts worker exited')
    this.pushHealth()
    // The supervisor restarts it after the backoff (the spawn re-sends
    // {type:'open'} so the worker reopens the DB), or degrades it for good.
  }

  /** Terminal state: no in-process DB fallback exists, so logging just degrades
   *  (a visible log; run lifecycle is lost while down). Host stays
   *  utility-process (not in-process-fallback) because there IS no fallback —
   *  the worker is dead. Keeping utility-process means the renderer pill shows
   *  the honest label "Degraded" rather than the misleading "Fallback". */
  private degradePermanently(): void {
    this.stopAsking()
    this.restartingByUser = false
    this.said('error',
      `transcripts worker failed to recover after ${this.sup.getRestarts()} restarts; indexing degraded (runs will not be recorded)`)
    this.health = { ...this.withoutSilence(), host: 'utility-process', state: 'degraded', restartCount: this.sup.getRestarts(), pid: null, startedAt: null }
    // Free the dead worker; there is nothing to fall back to.
    try { this.worker?.kill() } catch { /* best-effort */ }
    this.pushHealth()
  }

  // -------------------------------------------------------------------------
  // Manual restart — recovery from permanent degrade
  // -------------------------------------------------------------------------

  /** User-requested restart of the logging worker. Unlike the hooks service
   *  there is NO in-process fallback, so once `degradePermanently` fires a manual
   *  restart is the ONLY way back: the supervisor forgives the spent budget,
   *  resets the restart/backoff counters, frees any lingering (dead/degraded)
   *  worker, and respawns (which re-sends `open` so the worker reopens the DB +
   *  resumes tails). The old worker's late exit is ignored (it is no longer the
   *  current child). Declines during shutdown. */
  manualRestart(serviceId: string): { ok: boolean; reason?: string } {
    if (serviceId !== SERVICE_ID.logging) return { ok: false, reason: 'unknown-service' }
    if (this.sup.isShuttingDown()) return { ok: false, reason: 'shutting-down' }
    this.said('info', 'manual restart requested')
    // What waited on the old process fails at once, its ask ends, and the row reads restarting from this press to ready
    // (not the starting of a first start, and not a crash's restart count). The old process's late words and exit are
    // already nobody's: its words fail the `from` check, its exit the supervisor's.
    this.stopAsking()
    this.rejectAllPending('transcripts worker restarted')
    this.restartingByUser = true
    this.sup.restart()
    this.pushHealth()
    return { ok: true }
  }

  // -------------------------------------------------------------------------
  // Test only: the e2e check of a job's busy through the pipe that ships
  // -------------------------------------------------------------------------

  /** Test only, reached solely through the e2e gate (index.ts sets a global for it when e2eHooksOn; a packaged app never
   *  has it). Asks the process to hold itself for `ms` in one synchronous call behind its own job helper, started on its next
   *  turn as a timer's job is (so no question of main's is open meanwhile), and answers what main saw: when the job's busy
   *  and done arrived, how many pings went and how often the process was named silent during the hold, and, by the
   *  process's own clock, when the call began and ended. A busy that arrives while the call still runs, no ping and no
   *  silence in a hold longer than the ask's slowest naming (40 s) prove that a working job is never called silent. */
  async holdWorkerForTest(ms: number): Promise<{ askedAt: number; busyAt: number | null; doneAt: number | null; pings: number; silences: number; startedAt: number | null; endedAt: number | null; answeredAt: number; state: string }> {
    if (this.holdProbe) throw new Error('a hold is already under way')
    const hold = Math.min(Math.max(0, Math.floor(ms)), HOLD_FOR_TEST_MAX_MS)
    let onDone = (): void => {}
    const done = new Promise<void>((resolve) => { onDone = resolve })
    const probe = { busyAt: null as number | null, doneAt: null as number | null, pings: 0, silences: 0, onDone }
    this.holdProbe = probe
    const askedAt = Date.now()
    let limit: ReturnType<typeof setTimeout> | null = null
    try {
      await this.query(HOLD_FOR_TEST_JOB, { ms: hold })
      await Promise.race([done, new Promise<void>((resolve) => { limit = setTimeout(resolve, hold + 30_000) })])
      const rows = probe.doneAt === null ? [] : await this.query(HOLD_FOR_TEST_JOB, { read: true })
      const times = (rows[0] ?? {}) as { startedAt?: unknown; endedAt?: unknown }
      return {
        askedAt, busyAt: probe.busyAt, doneAt: probe.doneAt, pings: probe.pings, silences: probe.silences,
        startedAt: typeof times.startedAt === 'number' ? times.startedAt : null,
        endedAt: typeof times.endedAt === 'number' ? times.endedAt : null,
        answeredAt: Date.now(),
        state: this.health.state,
      }
    } finally {
      if (limit) clearTimeout(limit)
      this.holdProbe = null
    }
  }

  // -------------------------------------------------------------------------
  // Shutdown
  // -------------------------------------------------------------------------

  shutdown(): void {
    this.stopAsking()
    this.sup.shutdown()
    // best-effort graceful close, then kill.
    try { this.worker?.transport.post({ type: 'shutdown' }) } catch { /* worker gone */ }
    try { this.worker?.kill() } catch { /* already dead */ }
    this.rejectAllPending('transcripts supervisor is shutting down')
  }
}
