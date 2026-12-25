/**
 * transcripts-worker.ts — Logs v2 utilityProcess worker (transcript-indexing).
 *
 * Replaces the byte-capture log-worker for the LIVE app: instead of receiving
 * terminal bytes, this worker TAILS Claude Code transcript JSONL files itself.
 * Main sends only run lifecycle (run-start / run-end / run-account), transcript
 * bindings (transcript-bind) and queries.
 *
 * TWO PARTS (mirrors log-worker.ts):
 *  1. Pure, exported `createTranscriptsWorker(host, fsImpl?)` factory — testable
 *     with a FakeTranscriptsWorkerTransport.asWorkerSide() host and tmp dirs.
 *     Returns a handle with `tickNow()` / `healthNow()` / `stop()` so tests can
 *     drive the tail loop deterministically (no fake timers needed).
 *  2. Guarded bootstrap — wires `process.parentPort` to the factory. Importing
 *     this module in a test (parentPort undefined) is a no-op.
 *
 * IMPORT RULES:
 *  - No `electron` import — a utilityProcess child uses `process.parentPort`.
 *  - Must NEVER be statically imported by main-process code (better-sqlite3
 *    lives only here). The supervisor forks it by FILE PATH.
 *
 * TAIL LOOP CONTRACT:
 *  - One persistent normalizer per tailed transcript (idx/ts continuity).
 *  - Byte-exact cursor: only complete lines (up to the last '\n') are consumed;
 *    a partial trailing line stays unconsumed until completed. All offsets are
 *    BYTE offsets (multi-byte UTF-8 safe — lines are decoded only after being
 *    sliced on the '\n' byte).
 *  - Atomicity: each batch commits rows + cursor in ONE transaction via
 *    db.appendBatch — a crash between batches can never duplicate or skip
 *    messages on resume.
 *  - Bounded batches (<=512 msgs or ~1 MiB of consumed bytes per transaction);
 *    a `new-messages` post follows every non-empty batch (count = the rows it
 *    stored), and one with count 0 says a tail started: nothing stored, the
 *    session's transcript is bound (the bind says it at once; the tails a restarted
 *    worker takes up again say it after ready).
 *  - Poison-message guard: the host handler NEVER throws; failures are posted
 *    as `error` (with the query id when one exists).
 *
 * WHAT RUNS (LG1): no interval for the life of the process. A tail timer exists
 * only while a tail does: 1 s while main says a Logs view is on screen (`follow`)
 * or while a tail is behind its file (it started, or a pass stopped at its bound,
 * with more than one pass's bytes unread, until it has caught up); once a minute
 * otherwise. Health is posted when something changed, never on a clock. With no
 * live session the worker has no timer and posts nothing.
 */
import * as nodeFs from 'fs'
import { createHash, type Hash } from 'crypto'
import { basename as pathBasename, dirname as pathDirname, join as pathJoin, sep as pathSep } from 'path'
import { copiesRoot } from './machine-copies'
import { listCopies, noteCuts, standingCuts, takeForgotten } from './machine-copies-worker'
import { tkStoredSessionId } from '../tokenomics/tk-types'
import { homedir, tmpdir } from 'os'
import { claudeFolderKey, claudeProjectsRootKey } from './claude-folder-key'
import { normaliseFolder } from './folder-key'
import { CODEX_FOLDER_KEY_PREFIX, codexFolderKey, codexSessionMetaCwd } from './codex-folder-key'
import { readBoundedFirstLine } from './bounded-first-line'
import { hasDiskRoom } from '../disk-room'
import { openTranscriptsDb } from './transcripts-db'
import type { TranscriptsDb, NewMessage, TranscriptScope, ConversationBy } from './transcripts-db'
import { makeNormalizer, classifyUserText, PARSER_VERSION } from './transcript-normalizer'
import { makeCodexRolloutNormalizer, classifyCodexUserText, CODEX_PARSER_VERSION } from './codex-rollout-normalizer'
import { mangleCwdToProjectDir } from '../../shared/project-key'
import { codexConversationKey } from '../../shared/codex-conversation-key'
import { isKeepDays, keepCutoff, keepMayDelete, type IndexClock, type KeepDays } from '../../shared/logs-retention'
import type { Normalizer } from './transcript-normalizer'
import type {
  ToTranscriptsWorker,
  FromTranscriptsWorker,
  TranscriptsWorkerHostTransport,
} from './log-worker-transport'
import { WORKER_OPEN_LIMIT_MS, WORKER_JOB_LIMIT_MS, HOLD_FOR_TEST_JOB, HOLD_FOR_TEST_MAX_MS, holdForTestAllowed } from './log-worker-transport'
import { createJobRunner } from './worker-job'
import { quietPost } from '../utility-post'

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** LG1: how often live transcripts are read while a Logs view is on screen
 *  (follow on) or while a tail is behind its file (a backlog, until it has caught
 *  up), and otherwise (follow off, no backlog). A timer exists only while a tail
 *  does: with no live session the worker has none. */
const TAIL_INTERVAL_MS = 1000
const TAIL_IDLE_INTERVAL_MS = 60_000
/** LG1: health has no interval. A beat is posted when the tail count changes,
 *  after a pass that stored lines (at most one per this gap), and once more a gap
 *  after the last such beat, so the throughput falls to 0 when the worker goes
 *  quiet. A quiet worker posts nothing. */
const HEALTH_GAP_MS = 10_000
/** Per-transaction bounds: flush a batch at 512 messages or ~1 MiB consumed. */
const MAX_BATCH_MSGS = 512
const MAX_BATCH_BYTES = 1024 * 1024
/** Per-transcript per-tick consumption cap so one giant catch-up (first index of
 *  a large transcript) cannot wedge the worker's event loop for the duration —
 *  the remainder is picked up on subsequent ticks. */
const MAX_TICK_BYTES = 16 * 1024 * 1024
const READ_BUF_SIZE = 256 * 1024
/** LOG1: the most record-type names this worker logs, once each, as a tail
 *  meets a record it does not read (a transcript is untrusted text: a flood of
 *  novel names cannot flood the log). */
const UNKNOWN_TYPES_LOGGED_MAX = 64
/** LOG1: the one-time clean-up of rows an earlier build stored for records the
 *  app does not read. The first step waits 10 s after the conversation build has
 *  ended (the page's list and its first page come first), each step is one transaction over at most
 *  CLEANUP_CHUNK_IDS ids, and the next is armed CLEANUP_PAUSE_MS after the last,
 *  so a query posted meanwhile is answered between two steps. */
const CLEANUP_START_MS = 10_000
const CLEANUP_PAUSE_MS = 10
const CLEANUP_CHUNK_IDS = 2048
/** LOGS40: the one-time build of the conversation model, from what older
 *  builds stored. The page waits on it, so it starts at once after ready (never
 *  at open: the ready post goes first) and the clean-up, which is disk only,
 *  waits for it to end. Each step is one transaction over as many runs (oldest
 *  first) as fit in BUILD_STEP_MS (at least one, at most BUILD_MAX_RUNS), sized
 *  by time and not by a count because a run is 10 rows or 50,000. The next is
 *  armed BUILD_PAUSE_MS after the last; a pause of 0 is a setImmediate, not a
 *  timer, because on Windows a timer of 0 ms is 15.6 ms (200 chained
 *  setTimeout(0) took 3 s on the development PC): a query posted meanwhile is
 *  answered in the event loop's next poll, between two steps, and the build
 *  does not idle between them. */
const BUILD_START_MS = 0
const BUILD_PAUSE_MS = 0
const BUILD_STEP_MS = 40
const BUILD_MAX_RUNS = 64
/** WAIT42 PR 4: how often the build says how far it is (at most four times a second), and only while a Transcripts view follows. */
const BUILDING_EVERY_MS = 250
/** LOGS40 PR 4: Keep for. Each step deletes at most this many conversations (each its own transaction), and the next
 *  is a setImmediate after it, so a query posted meanwhile is answered between two steps. Never armed by a timer
 *  that repeats: a chain starts when main sends the age (at the worker's start and when the setting changes). */
const PRUNE_CHUNK = 4
/** How often a worker at work keeps the index's clock (noteClockHourly). */
const CLOCK_NOTE_EVERY_MS = 3_600_000
const MIB = 1024 * 1024

// ---------------------------------------------------------------------------
// Injectable fs surface (tests can substitute; defaults to node:fs)
// ---------------------------------------------------------------------------

export interface TranscriptsWorkerFs {
  statSync(path: string): { size: number }
  openSync(path: string, flags: string): number
  readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number): number
  closeSync(fd: number): void
  /** P3.12 round 1: an open file's identity, for a Codex tail. */
  fstatSync?(fd: number, opts: { bigint: true }): { dev: bigint; ino: bigint }
  /** LOG1: free space of a folder's drive, for the one-time compaction. Absent
   *  (or throwing) it answers: no room. */
  statfsSync?(path: string): { bavail: number | bigint; bsize: number | bigint }
}

/** P3.12 round 1 (V2): the most of a carried copy compared with the rollout
 *  it came from, to continue where that was read. */
const CONTINUE_COMPARE_MAX_BYTES = 64 * 1024 * 1024

/** P3.12 round 2 (W4): the divider where a conversation's indexing resumes
 *  after a stretch it was not indexed; that stretch is never indexed. The words are
 *  drawn in an open conversation, so they name the switch as Settings does (Indexing,
 *  #824). Rows stored before 2.1.3-beta.42 keep the old words: the page draws a row's
 *  own text and nothing compares it. */
export const NOT_INDEXED_DIVIDER = 'Not indexed while Indexing was off'



/**
 * LOGS40: the kind a stored user row has, from its text alone, by the harness
 * that wrote it (each harness's rules live with its normalizer). A harness this
 * does not know reads every row as the user's own words.
 */
export function classifyUserRow(provider: string, text: string): string {
  return (USER_ROW_RULES[provider] ?? ((): string => 'message'))(text)
}
/** Each harness's rule for a user row's kind, found by the run's provider (no name is compared). */
const USER_ROW_RULES: Readonly<Record<string, (text: string) => string>> = {
  claude: classifyUserText,
  codex: classifyCodexUserText,
}

// ---------------------------------------------------------------------------
// Worker factory
// ---------------------------------------------------------------------------

interface TailState {
  transcriptId: number
  runId: number
  sessionId: string
  configId: string | null
  path: string
  /** LOGS40: the key of the file (its name's conversation id), the one the
   *  conversation model is kept under. */
  fileKey: string
  /** Byte offset of the consumed prefix (always just past a '\n'). */
  cursor: number
  normalizer: Normalizer
  /** P3.12 round 1 (A1): a Codex rollout's file identity (dev:ino) as its
   *  watcher claimed it; only that file is read at the path. */
  identity?: string
  /** P3.12 (X4): a Codex tail's running SHA-256 of every byte it consumed
   *  from the file's start (absent when it did not read from there). */
  digest?: Hash
  /** P3.12 (Y3): the stored digest of what was read up to `cursor`, checked
   *  (and the running digest built) only when the tail next reads. */
  digestStored?: string
  /** P3.16 (M1): whether this tail stores the digest of what it read with its
   *  cursor (a Codex tail with its claimed identity, and a Claude tail). */
  vouches?: boolean
  /** P3.16 final-head VM finding D1: whether the file has been there. Claude
   *  Code names a new conversation's transcript before it writes the file (at
   *  the first message); until the file is seen the tail waits for it (until
   *  its run ends), and only a file that was there and is gone fails it. A
   *  Codex tail's file was seen by the watcher that claimed it. */
  seen: boolean
  /** Fixer 8b: whether the log said once that this unseen file could not be
   *  read for another reason than not being written yet. */
  waitNoted?: boolean
  /** LG1: more than one pass's bytes of the file are unread: the tail started
   *  that way (startTail: a big file bound for the first time, a resumed tail well
   *  past its cursor), or the last pass stopped at its MAX_TICK_BYTES bound with
   *  more unread and moved the cursor. The next pass is due at the fast period, not
   *  the idle one: a backlog is read at a pass a second until it has caught up. A
   *  trailing partial line is not a backlog, and neither is a line the bound cannot
   *  move past. */
  behind?: boolean
}

export interface TranscriptsWorker {
  /** LOGS40 PR 4: run one step of Keep for's delete now (the chain calls this; tests call it directly).
   *  Puts a pending turn out first, so there is one chain of steps, never two. */
  pruneStepNow(): void
  /** Run one tail tick now (the timer calls this; tests call it directly). */
  tickNow(): void
  /** Post one health beat now (the clean-up and tests). */
  healthNow(): void
  /** LOG1: run one step of the one-time clean-up now (the timer calls this;
   *  tests call it directly). Puts a pending timer out first, so there is one
   *  chain of steps, never two. */
  cleanupStepNow(): void
  /** LOGS40: run one step of the one-time conversation build now (the timer
   *  calls this; tests call it directly). Puts a pending timer out first. */
  buildStepNow(): void
  /** Stop timers + close the DB (the shutdown path; also used by tests). */
  stop(): void
}

export function createTranscriptsWorker(
  host: TranscriptsWorkerHostTransport,
  fsImpl?: TranscriptsWorkerFs,
): TranscriptsWorker {
  const fsi: TranscriptsWorkerFs = fsImpl ?? nodeFs
  let db: TranscriptsDb | undefined
  let dbPath: string | undefined
  /** Messages ingested since THIS worker instance started (resets on restart;
   *  NOT the cumulative DB total). Surfaced as the health beat's messagesTotal. */
  let messagesTotal = 0
  /** sessionId -> LATEST runId (run-start overwrites; run-end deletes). */
  const sessionToRun = new Map<string, number>()
  /** transcriptId -> live tail state. */
  const tails = new Map<number, TailState>()
  /** transcriptIds that have already emitted the "shrank below cursor" warn (once each). */
  const shrinkWarned = new Set<number>()
  /** LOG1: the record-type names already logged as not read (once each a worker life). */
  const unknownTypesLogged = new Set<string>()
  /** P3.12 (Y1): when each Codex conversation (its rollout id) was written
   *  while not indexed, from main: windows [start, end), end null while
   *  open; and `before`, every record stamped earlier. */
  const notIndexedWindows = new Map<string, Array<[number, number | null]>>()
  let notIndexedBefore: number | null = null
  /** PR-level ADR-009 round 1 (C1): the Codex launch folders main has windows
   *  for (codex-folder-key.ts), for a rollout whose folder cannot be read. */
  const codexFolderKeys = new Set<string>()
  /** Whether a record written at `ts` under any of `keys` (its conversation,
   *  and for a Claude transcript its projects folder, P3.16 round 1 N1; for a
   *  Codex rollout the folder it records, PR-level ADR-009 round 1 C1) is
   *  left out. A record with no time (none of its own, none before it in the
   *  read) is left out whenever any of them has such a rule. A record at a
   *  window's start is inside it; one at its end is not. */
  function notIndexedAt(keys: Iterable<string>, ts: number | null): boolean {
    const lists: Array<Array<[number, number | null]>> = []
    for (const k of keys) { const l = notIndexedWindows.get(k); if (l && l.length > 0) lists.push(l) }
    if (lists.length === 0 && notIndexedBefore === null) return false
    if (ts === null) return true
    if (notIndexedBefore !== null && ts < notIndexedBefore) return true
    return lists.some((list) => list.some(([start, end]) => ts >= start && (end === null || ts < end)))
  }
  /** PR-level ADR-009 round 1 (C1): the key of the folder a rollout's first
   *  line (its session_meta) records (round 2, K2: whichever realm the
   *  rollout lies in); null when that line cannot be read, or records no
   *  folder. Round 2 (K5): read with the rollout lookup's own reader and
   *  bound, through this worker's file port. */
  function codexFolderOf(path: string): string | null {
    const head = readBoundedFirstLine(path, fsi)
    if (!head || head.kind !== 'line') return null
    const cwd = codexSessionMetaCwd(head.line)
    return cwd ? codexFolderKey(cwd) : null
  }
  /** P3.12 (X4): the running digest of the first `cursor` bytes of `path`,
   *  when they are what a tail read (their SHA-256 is `stored`, the digest
   *  kept with that cursor); else none. A carried copy continues only where
   *  its own first bytes have that digest, whatever the earlier file holds now. */
  function digestIfRead(path: string, cursor: number, stored: string | null | undefined): Hash | undefined {
    if (!stored || cursor <= 0 || cursor > CONTINUE_COMPARE_MAX_BYTES) return undefined
    const hash = prefixHash(path, cursor)
    return hash && hash.copy().digest('hex') === stored ? hash : undefined
  }
  /** LG1: the tail timer exists only while a tail does, and its period is the
   *  follow state's: 1 s while a Logs view is on screen or a tail is behind its file,
   *  else once a minute.
   *  `tailTimerMs` is the period it runs at (0: none). */
  let tailTimer: ReturnType<typeof setInterval> | null = null
  let tailTimerMs = 0
  /** LG1: whether a Logs view is on screen (main says so, and again at each start). */
  let following = false
  /** LG1: health. `healthOwed`: lines were stored or the tail count changed since
   *  the last beat; `healthTimer`: the one-shot that posts it (or the quiet beat
   *  after it); `healthTails`: the tail count the last beat reported. */
  let healthTimer: ReturnType<typeof setTimeout> | null = null
  let healthOwed = false
  let healthLastAt = -Infinity
  let healthTails = 0
  let ticking = false
  /** LOG1: the one-time clean-up's pending timer, whether it has ended for this
   *  worker life (finished, no room, or a step threw), and the rows it removed. */
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null
  let cleanupEnded = false
  let cleanupRemoved = 0
  /** LOGS40: the same for the conversation build; buildFailed: it stopped on an error
   *  (the list says so, and a Retry from the page arms it again). */
  let buildTimer: ReturnType<typeof setTimeout> | ReturnType<typeof setImmediate> | null = null
  let buildTimerIsImmediate = false
  let buildEnded = false
  let buildFailed = false
  /** WAIT42 PR 4: how far the build is (the last step's count), when the last word of it went out, and whether the
   *  next step is the prompt index (the one call of the build that is not a few runs: it is told as a job). */
  let buildProgress: { done: number; total: number } | null = null
  let buildingPostedAt = -Infinity
  let promptIndexNext = false
  /** LOGS40: the name a tab was given before its conversation had a row, by session. */
  const pendingNames = new Map<string, string>()
  /** LOGS40 PR 4: Keep for. The age main last said (null = Forever), whether a chain of delete steps is going, the
   *  cutoff and age it started with (fixed for the chain), and what it has deleted so far. */
  let retentionDays: KeepDays | null = null
  /** Whether that age is one the user just chose, not the word of a start. */
  let retentionChosen = false
  /** When the index's clock was last kept (noteClock), by a clock that never jumps. */
  let clockNotedAt = 0
  let prunePending = false
  let pruneCutoff = 0
  let pruneDays = 0
  let pruneRemoved = 0
  let pruneTimer: ReturnType<typeof setImmediate> | null = null

  const post = (m: FromTranscriptsWorker): void => host.post(m)
  /** WAIT42 PR 4: one long call, told before it starts (busy, with its limit) and after it ends (done, also on a throw).
   *  The worker is one thread and says nothing while the call runs, so main hears of the call first; that the busy leaves
   *  the process while the call still runs is proved through the pipe that ships (worker-job.ts names the check). */
  const job = createJobRunner(post)
  /** Test only: the times of the last hold the e2e check asked for (HOLD_FOR_TEST_JOB), by this process's clock. */
  let heldForTest: { startedAt: number; endedAt: number } | null = null
  const log = (level: 'info' | 'warn' | 'error', message: string): void =>
    post({ type: 'log', entry: { level, message } })

  // -------------------------------------------------------------------------
  // Tail mechanics
  // -------------------------------------------------------------------------

  /** Commit a batch (rows + cursor, one transaction) and post new-messages. */
  function flushBatch(tail: TailState, msgs: NewMessage[], newCursor: number): void {
    // P3.12, P3.16 (M1): a tail stores the digest of what it read with its
    // cursor (none when it cannot vouch for it), a Claude tail as a Codex one.
    const readDigest = !tail.vouches ? undefined : tail.digest ? tail.digest.copy().digest('hex') : null
    // LOGS40: the conversation model is kept in the same transaction.
    const placed = db!.appendBatch(tail.runId, tail.transcriptId, msgs, newCursor, readDigest, { fileKey: tail.fileKey, facts: tail.normalizer.takeFacts() })
    tail.cursor = newCursor
    if (msgs.length > 0) {
      messagesTotal += msgs.length
      healthOwed = true
      post({
        type: 'new-messages',
        sessionId: tail.sessionId,
        configId: tail.configId,
        count: msgs.length,
        ...(placed.conversationId !== null ? { conversationId: placed.conversationId } : {}),
        ...(placed.mergedFrom !== null ? { mergedFrom: placed.mergedFrom } : {}),
      })
      // a name given to the tab before its conversation had a row is the conversation's now
      const named = pendingNames.get(tail.sessionId)
      if (named !== undefined && placed.conversationId !== null) {
        pendingNames.delete(tail.sessionId)
        db!.nameLiveConversation(tail.sessionId, named)
      }
    }
  }

  /**
   * Drain appended bytes for one tailed transcript. Synchronous (bounded by
   * MAX_TICK_BYTES). Returns:
   *  - 'ok'      — drained (or nothing new); keep tailing.
   *  - 'absent'  - the file has not been written yet (never seen); keep
   *    tailing and wait for it (P3.16 final-head VM finding D1).
   *  - 'missing' - the file was there and is gone; caller marks failed + drops the tail.
   *  - 'shrank'  — the file shrank below the cursor (unexpected: Claude transcripts
   *    are APPEND-ONLY, and rotation is a NEW file handled by re-bind). This drain
   *    already marked the transcript 'failed' + dropped it; caller just stops.
   *  - 'replaced' - P3.12 round 1 (A1): a Codex tail's path now holds another
   *    file than the one its watcher claimed; nothing is read, and this drain
   *    already marked the transcript 'failed' and dropped it.
   */
  function drainTail(tail: TailState): 'ok' | 'absent' | 'missing' | 'shrank' | 'replaced' {
    let size: number
    try {
      size = fsi.statSync(tail.path).size
    } catch (err) {
      if (tail.seen) return 'missing' // gone
      // Not written yet. Fixer 8b: any other reason it cannot be read (no
      // right to it, a scanner briefly holding a new file) waits too, said once.
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT' && !tail.waitNoted) {
        tail.waitNoted = true
        log('info', `[tail] transcript file not readable yet (${code ?? 'unknown'}); waiting for it: ${tail.path}`)
      }
      return 'absent'
    }
    tail.seen = true
    // Append-only assumption: the file only ever grows; a strict shrink means an
    // unexpected in-place truncation. Rather than silently stalling forever (the
    // cursor would never catch up), warn ONCE and fail the tail.
    if (size < tail.cursor) {
      if (!shrinkWarned.has(tail.transcriptId)) {
        shrinkWarned.add(tail.transcriptId)
        log('warn', `[tail] transcript shrank below cursor — unexpected for append-only transcripts; halting tail: ${tail.path}`)
      }
      try {
        db!.setTranscriptStatus(tail.transcriptId, 'failed')
      } catch {
        /* db gone mid-shutdown */
      }
      tails.delete(tail.transcriptId)
      return 'shrank'
    }
    if (size === tail.cursor) {
      tail.behind = false
      return 'ok' // normal no-op: nothing new appended
    }
    // P3.12 (Y3): the running digest of what was read, built when the tail
    // next reads (never at the worker's start).
    if (tail.digestStored !== undefined) {
      tail.digest = digestIfRead(tail.path, tail.cursor, tail.digestStored)
      tail.digestStored = undefined
    }

    const startCursor = tail.cursor
    const end = Math.min(size, startCursor + MAX_TICK_BYTES)
    const fd = fsi.openSync(tail.path, 'r')
    try {
      if (tail.identity !== undefined && !sameFile(fd, tail.identity)) {
        log('warn', `[tail] another file is at a Codex rollout's path; not read, tail retired: ${tail.path}`)
        try {
          db!.setTranscriptStatus(tail.transcriptId, 'failed')
        } catch {
          /* db gone mid-shutdown */
        }
        tails.delete(tail.transcriptId)
        return 'replaced'
      }
      let pos = tail.cursor
      /** Bytes read but not yet line-terminated (partial line carry). */
      let carry: Buffer = Buffer.alloc(0)
      let batch: NewMessage[] = []
      /** Consumed bytes in the CURRENT batch (transaction size bound). */
      let batchBytes = 0
      /** File offset just past the last consumed '\n' (what the batch commits). */
      let consumedCursor = tail.cursor
      const buf = Buffer.alloc(READ_BUF_SIZE)

      while (pos < end) {
        const n = fsi.readSync(fd, buf, 0, Math.min(READ_BUF_SIZE, end - pos), pos)
        if (n <= 0) break
        pos += n
        // Buffer.concat copies, so `chunk` owns its memory; `buf` is reused next read.
        const chunk = carry.length > 0 ? Buffer.concat([carry, buf.subarray(0, n)]) : Buffer.from(buf.subarray(0, n))
        let lineStart = 0
        for (;;) {
          const nl = chunk.indexOf(0x0a, lineStart)
          if (nl === -1) break
          let lineBuf = chunk.subarray(lineStart, nl)
          // CRLF: strip the trailing '\r' from the decoded line but count its byte.
          if (lineBuf.length > 0 && lineBuf[lineBuf.length - 1] === 0x0d) {
            lineBuf = lineBuf.subarray(0, lineBuf.length - 1)
          }
          const consumed = nl - lineStart + 1 // line bytes incl. '\r', plus the '\n'
          // P3.12 (X4): the digest of what a Codex tail consumed, line by line.
          tail.digest?.update(chunk.subarray(lineStart, nl + 1))
          batch.push(...tail.normalizer.push(lineBuf.toString('utf8')))
          batchBytes += consumed
          consumedCursor += consumed
          lineStart = nl + 1
          if (batch.length >= MAX_BATCH_MSGS || batchBytes >= MAX_BATCH_BYTES) {
            flushBatch(tail, batch, consumedCursor)
            batch = []
            batchBytes = 0
          }
        }
        carry = Buffer.from(chunk.subarray(lineStart))
      }

      // Final flush: commit any remaining rows AND/OR a cursor-only advance for
      // consumed lines that produced no messages (meta/blank lines).
      if (batch.length > 0 || consumedCursor > tail.cursor) {
        flushBatch(tail, batch, consumedCursor)
      }
      // The partial trailing line (carry) is intentionally NOT consumed: the
      // cursor stays at the last '\n', so the completed line is read next tick.
      // LOG1: a record type the normalizer does not read makes no row; its
      // name (already bounded by recordTypeName) is said once, the first time a
      // tail meets it, so a type that later carries conversation text is seen.
      for (const name of tail.normalizer.stats.unknownTypes) {
        if (unknownTypesLogged.has(name) || unknownTypesLogged.size >= UNKNOWN_TYPES_LOGGED_MAX) continue
        unknownTypesLogged.add(name)
        log('info', `[normalize] skipped a record type it does not read: ${name}`)
      }
      tail.behind = end < size && tail.cursor > startCursor
      return 'ok'
    } catch (err) {
      // A drain that failed part-way: its digest no longer matches the cursor.
      tail.digest = undefined
      throw err
    } finally {
      try {
        fsi.closeSync(fd)
      } catch {
        /* best-effort */
      }
    }
  }

  /**
   * LG1: the final drain, to the file's end. A tick reads at most MAX_TICK_BYTES
   * of a transcript and leaves the rest for the next, but a run that has ended
   * has no next tick; so this asks again while a read moved the cursor, and a
   * read that moves nothing (the end of the file, or a trailing partial line,
   * which stays unconsumed) ends it. Each step is bounded as a tick's is.
   *
   * One limit is kept, as a tick has it: a single line longer than MAX_TICK_BYTES
   * is never read. A read that holds no whole line moves nothing, so the drain stops
   * there and what follows that line stays unread. Reading on to its newline would
   * hold the whole line in memory and copy it again at every chunk, for a record
   * Claude Code does not write (its lines are far shorter), so the bound stands.
   */
  function drainTailToEnd(tail: TailState): ReturnType<typeof drainTail> {
    for (;;) {
      const before = tail.cursor
      const res = drainTail(tail)
      if (res !== 'ok' || tail.cursor === before) return res
    }
  }

  /** Whether the open file `fd` is the one with `identity` (dev:ino). A file
   *  system that cannot say is not the same file. */
  function sameFile(fd: number, identity: string): boolean {
    try {
      const st = (fsi.fstatSync ?? ((f: number) => nodeFs.fstatSync(f, { bigint: true })))(fd, { bigint: true })
      return `${st.dev}:${st.ino}` === identity
    } catch {
      return false
    }
  }

  /** P3.12 (X4): the running SHA-256 of the first `n` bytes of `path`, or
   *  null on any doubt. */
  function prefixHash(path: string, n: number): Hash | null {
    let fd: number | null = null
    try {
      if (fsi.statSync(path).size < n) return null
      fd = fsi.openSync(path, 'r')
      const hash = createHash('sha256')
      const buf = Buffer.alloc(READ_BUF_SIZE)
      for (let pos = 0; pos < n; ) {
        const want = Math.min(READ_BUF_SIZE, n - pos)
        const got = fsi.readSync(fd, buf, 0, want, pos)
        if (got !== want) return null
        hash.update(buf.subarray(0, want))
        pos += want
      }
      return hash
    } catch {
      return null
    } finally {
      if (fd !== null) { try { fsi.closeSync(fd) } catch { /* best-effort */ } }
    }
  }

  /**
   * P3.12: where a new run's binding of a Codex rollout starts (and the read
   * digest its tail goes on with), from the same session's earlier runs of
   * this file name (the latest first): the same file at the same path (the
   * same identity: a Restart, a relaunch) continues from what was read, and
   * another file at that path is read from its start; the copy Switch
   * Account made in another account's folder continues where its own first
   * bytes have the digest of what the earlier binding read. Anything else
   * starts at 0. Nothing is indexed twice. (What was written while the
   * conversation was not indexed is left out by record time on every read,
   * wherever it starts: notIndexedAt.)
   *
   * P3.16 (M1): a Claude transcript the same way (Claude's resume continues
   * from what was indexed, as Codex's does), its earlier bindings of the same
   * format. A Claude binding carries no file identity: at the same path the
   * digest of what was read vouches for the file (a file whose first bytes
   * are not what was read is read from its start); where it cannot (an
   * earlier binding that kept none, or more than the compare limit read),
   * the transcript continues from its cursor, as a Claude tail does across a
   * worker restart.
   */
  function continuationStart(runId: number, sessionId: string, path: string, format: 'claude-jsonl' | 'codex-rollout', identity?: string): { cursor: number; digest?: Hash; size?: number } {
    let size: number
    try {
      size = fsi.statSync(path).size
    } catch {
      return { cursor: 0 }
    }
    // LG1: the file's size goes back with the answer, so the tail that starts on it
    // knows how much is unread without a second stat.
    return { ...continuationFrom(size, runId, sessionId, path, format, identity), size }
  }

  function continuationFrom(size: number, runId: number, sessionId: string, path: string, format: 'claude-jsonl' | 'codex-rollout', identity?: string): { cursor: number; digest?: Hash } {
    for (const prior of db!.priorBindings(runId, pathBasename(path), sessionId, format)) {
      const at = prior.ingestCursor
      if (prior.path === path) {
        if (format === 'codex-rollout') {
          if (prior.sourceIdentity === identity && at > 0 && at <= size) return { cursor: at, digest: digestIfRead(path, at, prior.readDigest) }
          return { cursor: 0 }
        }
        if (at <= 0 || at > size) return { cursor: 0 }
        if (!prior.readDigest || at > CONTINUE_COMPARE_MAX_BYTES) return { cursor: at }
        const read = digestIfRead(path, at, prior.readDigest)
        return read ? { cursor: at, digest: read } : { cursor: 0 }
      }
      if (at > 0 && at <= size && at <= CONTINUE_COMPARE_MAX_BYTES) {
        const read = digestIfRead(path, at, prior.readDigest)
        if (read) return { cursor: at, digest: read }
      }
    }
    return { cursor: 0 }
  }

  /** One pass over every tailed transcript. Re-entrancy-guarded. */
  function tickNow(): void {
    if (ticking || !db) return
    ticking = true
    try {
      for (const tail of [...tails.values()]) {
        try {
          const res = drainTail(tail)
          if (res === 'missing') {
            // Missing file: mark failed, KEEP its messages, stop tailing it.
            log('warn', `[tail] transcript file missing, marking failed: ${tail.path}`)
            try {
              db.setTranscriptStatus(tail.transcriptId, 'failed')
            } catch {
              /* db gone mid-shutdown */
            }
            tails.delete(tail.transcriptId)
          }
          // 'shrank' and 'replaced' already marked failed + dropped the tail inside drainTail.
          // 'absent' (D1): the file is not written yet; the tail stays and waits.
        } catch (err) {
          // A DB/read error on this transcript must never kill the loop. Mark it
          // failed (a deterministic error would otherwise re-fire every tick).
          log('error', `[tail] ingest failed for ${tail.path}: ${err instanceof Error ? err.message : String(err)}`)
          try {
            db.setTranscriptStatus(tail.transcriptId, 'failed')
          } catch {
            /* best-effort */
          }
          tails.delete(tail.transcriptId)
        }
      }
    } finally {
      ticking = false
    }
    settle()
  }

  /** Final-drain + mark + stop every tail belonging to runId. */
  function stopTailsForRun(runId: number, status: 'complete' | 'failed', exceptTranscriptId?: number): void {
    for (const tail of [...tails.values()]) {
      if (tail.runId !== runId || tail.transcriptId === exceptTranscriptId) continue
      try {
        job('final-read', WORKER_JOB_LIMIT_MS, () => drainTailToEnd(tail)) // pick up everything written before the run ended
      } catch {
        /* best-effort final drain */
      }
      try {
        db!.setTranscriptStatus(tail.transcriptId, status)
      } catch {
        /* best-effort */
      }
      tails.delete(tail.transcriptId)
    }
  }

  function startTail(meta: {
    transcriptId: number
    runId: number
    sessionId: string
    configId: string | null
    path: string
    cursor: number
    /** P3.12: the binding's stored format picks its normalizer. */
    sourceFormat: string
    /** P3.12 round 1 (A1): a Codex rollout's claimed file identity. */
    identity?: string | null
    /** P3.12 (X4): the read digest a Codex tail goes on with. */
    digest?: Hash
    /** P3.12 (Y3): or the stored one, checked when the tail next reads. */
    digestStored?: string | null
    /** LG1: the file's size, when the caller has it (a new bind's continuationStart
     *  stat); else it is read here. */
    size?: number
  }): { sessionId: string; configId: string | null } {
    const { sourceFormat, identity, digest, digestStored, size: knownSize, ...state } = meta
    // LG1: a tail that starts with more than one pass's bytes unread (a big file bound
    // for the first time, one a restarted worker takes up again well past its cursor,
    // one bound again after it grew) is read at the fast period from the start, as a
    // tail that falls behind is, not a minute after. A file that cannot be read yet is
    // not a backlog.
    let size = knownSize
    if (size === undefined) {
      try { size = fsi.statSync(meta.path).size } catch { size = 0 }
    }
    // Seed idx/ts continuity from what the run already stored.
    const seed = {
      startIdx: db!.nextIdx(meta.runId),
      startTs: db!.lastMessageTs(meta.runId) ?? 0,
    }
    // LOGS40: a run started with Index subagents off goes on without the rows of a subagent, however
    // many times the worker restarts (the run keeps the choice it started with).
    const subagents = db!.getRunScope(meta.runId)?.subagents !== false
    const codex = sourceFormat === 'codex-rollout'
    // P3.12 round 6 (Z4): the conversation's key, worked out once for this
    // tail. P3.16 (M1): a Claude transcript's too (its file name is the
    // conversation's id, as a rollout's ends with it).
    const conversation = codexConversationKey(meta.path)
    // P3.16 round 1 (N1): a Claude transcript is also left out where its
    // projects folder was marked (a session not indexed that named none).
    // Round 2 (Q2, Q3): and where the projects folders' root above that folder
    // was marked (a session past its cap that named another project's file).
    const folder = pathDirname(meta.path)
    // PR-level ADR-009 round 1 (C1): a Codex rollout is also left out where
    // the folder its session_meta records was marked (a session not indexed
    // launched there, from the moment it became not indexed until it ended;
    // round 2, K2: in any realm, so a Sign in again's copy is left out too),
    // as a Claude transcript is where its projects folder was;
    // worked out once, from the rollout's first line. One whose first line
    // records no folder is left out wherever any Codex folder window covers
    // the record's time. Round 2 (K5): the key list is built once per tail;
    // the folders main has windows for are read as they are at each record
    // (a window kept after the tail started counts too), not copied.
    const codexFolder = codex ? codexFolderOf(meta.path) : null
    const keys = codex ? (codexFolder ? [conversation, codexFolder] : [conversation]) : [conversation, claudeFolderKey(folder), claudeProjectsRootKey(pathDirname(folder))]
    const skip = codex && !codexFolder
      ? (ts: number | null): boolean => notIndexedAt(keys, ts) || notIndexedAt(codexFolderKeys, ts)
      : (ts: number | null): boolean => notIndexedAt(keys, ts)
    // P3.16 (M1): a Claude tail vouches for what it read, as a Codex tail
    // with its claimed identity does.
    const vouches = codex ? !!identity : true
    tails.set(meta.transcriptId, {
      ...state,
      fileKey: conversation,
      // P3.12 (Y1), P3.16 (M1): a tail leaves out the records written while
      // its conversation was not indexed, by record time, whatever its offset.
      normalizer: codex
        ? makeCodexRolloutNormalizer({ ...seed, skip, skippedLabel: NOT_INDEXED_DIVIDER })
        : makeNormalizer({ ...seed, skip, skippedLabel: NOT_INDEXED_DIVIDER, ...(subagents ? {} : { subagents: false }) }),
      ...(codex && identity ? { identity } : {}),
      vouches,
      // D1: a tail that read some of its file, or a Codex rollout its watcher
      // claimed, has seen it; any other waits for its file to be written.
      seen: codex || meta.cursor > 0,
      behind: size - meta.cursor > MAX_TICK_BYTES,
      // P3.12 (X4): a tail from the file's start reads it all; one that goes
      // on from a cursor vouches for its bytes only with the digest of what
      // was read before it.
      ...(vouches && (digest || meta.cursor === 0) ? { digest: digest ?? createHash('sha256') } : {}),
      ...(vouches && !digest && meta.cursor > 0 && digestStored ? { digestStored } : {}),
    })
    return { sessionId: meta.sessionId, configId: meta.configId }
  }

  /** LG1: say that a session's transcript is bound, with no line stored (count 0): a
   *  pane waiting for its conversation flips to it now, whether this is a new bind, a
   *  resumed conversation that binds at its saved cursor (nothing is stored until it
   *  writes again), or a tail the restarted worker took up again. The caller says it,
   *  not startTail: open() says it after ready, since the supervisor answers no query
   *  before then and a pane that flips at this reads at once. */
  function announceTail(started: { sessionId: string; configId: string | null }): void {
    post({ type: 'new-messages', sessionId: started.sessionId, configId: started.configId, count: 0 })
  }

  // -------------------------------------------------------------------------
  // Health
  // -------------------------------------------------------------------------

  /** Post one beat now. When it carries something new (lines stored, a tail
   *  started or ended since the last), one more is owed a gap later: it says
   *  the worker is quiet (the same total, so the throughput falls to 0), or
   *  carries what came in meanwhile. */
  function healthNow(): void {
    if (healthTimer) {
      clearTimeout(healthTimer)
      healthTimer = null
    }
    noteClockHourly()
    const moved = healthOwed
    healthOwed = false
    healthLastAt = Date.now()
    healthTails = tails.size
    let dbBytes = 0
    if (dbPath && dbPath !== ':memory:') {
      try {
        dbBytes = fsi.statSync(dbPath).size
      } catch {
        /* not flushed yet */
      }
    }
    post({ type: 'health', inFlight: 0, tailing: tails.size, messagesTotal, dbBytes })
    if (moved) armHealth(HEALTH_GAP_MS)
  }

  function armHealth(ms: number): void {
    healthTimer = setTimeout(() => {
      healthTimer = null
      healthNow()
    }, ms)
    ;(healthTimer as { unref?: () => void }).unref?.()
  }

  // -------------------------------------------------------------------------
  // LG1: what the worker keeps running, settled after every change
  // -------------------------------------------------------------------------

  /** The tail timer: none without a tail, else the fast period while a Logs view is
   *  on screen or a tail is behind (a pass stopped at its bound with more unread, so
   *  a big backlog is not read at 16 MiB a minute), else the idle one. */
  function syncTailTimer(): void {
    let fast = following
    if (!fast) for (const t of tails.values()) if (t.behind) { fast = true; break }
    const want = db && tails.size > 0 ? (fast ? TAIL_INTERVAL_MS : TAIL_IDLE_INTERVAL_MS) : 0
    if (want === tailTimerMs) return
    if (tailTimer) {
      clearInterval(tailTimer)
      tailTimer = null
    }
    tailTimerMs = want
    if (want > 0) {
      tailTimer = setInterval(tickNow, want)
      ;(tailTimer as { unref?: () => void }).unref?.()
    }
  }

  /** Called after every message, tick and open: the tail timer follows the
   *  tails, and a beat goes out when one is owed and the gap since the last has
   *  passed (else when it has). */
  function settle(): void {
    syncTailTimer()
    if (!db) return
    if (tails.size !== healthTails) healthOwed = true
    if (!healthOwed || healthTimer) return
    // Never longer than the gap: a clock set back must not push the next beat out by
    // the amount it was set back (the old interval did not read the clock).
    const wait = Math.min(HEALTH_GAP_MS, healthLastAt + HEALTH_GAP_MS - Date.now())
    if (wait <= 0) healthNow()
    else armHealth(wait)
  }

  // -------------------------------------------------------------------------
  // LOG1: the one-time clean-up
  // -------------------------------------------------------------------------

  function armCleanup(ms: number): void {
    if (cleanupTimer) clearTimeout(cleanupTimer)
    cleanupTimer = setTimeout(cleanupStepNow, ms)
    ;(cleanupTimer as { unref?: () => void }).unref?.()
  }

  /** Room for a compaction: the database's folder AND the temp folder (SQLite
   *  writes the rebuilt file in one and its log in the other) each hold needBytes. */
  function hasRoom(needBytes: number): boolean {
    const free = fsi.statfsSync
    return !!dbPath && hasDiskRoom(free && ((dir) => free.call(fsi, dir)), [pathDirname(dbPath), tmpdir()], needBytes)
  }

  function cleanupStepNow(): void {
    if (cleanupTimer) {
      clearTimeout(cleanupTimer)
      cleanupTimer = null
    }
    if (!db || cleanupEnded) return
    try {
      const step = db.cleanupStep(CLEANUP_CHUNK_IDS)
      cleanupRemoved += step.removed
      if (step.state === 'pending') {
        armCleanup(CLEANUP_PAUSE_MS)
        return
      }
      cleanupEnded = true
      if (step.state !== 'vacuum') return // already done: nothing to say
      const r = job('compaction', WORKER_JOB_LIMIT_MS, () => db!.reclaimSpace(hasRoom))
      if (r.state === 'done') {
        // A new file has nothing to remove and no copy to make (needBytes 0): there
        // is nothing to report, so no line. The health beat still follows.
        if (cleanupRemoved > 0 || r.needBytes > 0) {
          log(
            'info',
            `[cleanup] removed ${cleanupRemoved} records the app does not read; transcripts.db ${(r.bytesBefore / MIB).toFixed(1)} MiB -> ${(r.bytesAfter / MIB).toFixed(1)} MiB`,
          )
        }
        healthNow() // the beat that reports the smaller file, at once
      } else if (r.state === 'no-room') {
        log(
          'info',
          `[cleanup] not enough free space to compact transcripts.db (needs ${(r.needBytes / MIB).toFixed(1)} MiB in its folder and in the temp folder); it stays as it is`,
        )
      }
    } catch (err) {
      cleanupEnded = true
      log('warn', `[cleanup] stopped: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // -------------------------------------------------------------------------
  // LOGS40: the one-time conversation build
  // -------------------------------------------------------------------------

  function clearBuildTimer(): void {
    if (!buildTimer) return
    if (buildTimerIsImmediate) clearImmediate(buildTimer as ReturnType<typeof setImmediate>)
    else clearTimeout(buildTimer as ReturnType<typeof setTimeout>)
    buildTimer = null
  }

  function armBuild(ms: number): void {
    clearBuildTimer()
    buildTimerIsImmediate = ms <= 0
    if (buildTimerIsImmediate) {
      // Not unref'd: an unref'd immediate does not keep an idle worker thread's loop turning (a chain of
      // 38 steps did one in 4 s). It runs on the next turn, and stop() clears it, so it holds nothing open.
      buildTimer = setImmediate(buildStepNow)
      return
    }
    buildTimer = setTimeout(buildStepNow, ms)
    ;(buildTimer as { unref?: () => void }).unref?.() // a wait between steps may not hold the worker open
  }

  /** The build is over for this worker life (built, or stopped on an error): the clean-up may start. */
  function endBuild(): void {
    buildEnded = true
    // (a clean-up chain that is already going, started by hand, is not put back to the start)
    if (!cleanupEnded && !cleanupTimer) armCleanup(CLEANUP_START_MS)
    // LOGS40 PR 4: an age that came before the build ended waits for it, then starts
    if (retentionDays !== null && !prunePending) startPrune()
  }

  /** WAIT42 PR 4: how far the build is, to the page that follows: at most four times a second, never to a view that is not on screen. */
  function postBuilding(): void {
    if (!following || buildProgress === null) return
    const now = Date.now()
    const since = now - buildingPostedAt
    if (since >= 0 && since < BUILDING_EVERY_MS) return
    buildingPostedAt = now
    post({ type: 'new-messages', sessionId: '', configId: null, count: 0, conversationId: null, building: { ...buildProgress } })
  }

  /** The page that is open lists again: nothing else tells it the list was empty (or could not be made) while it was built. */
  function postBuildEnded(): void {
    post({ type: 'new-messages', sessionId: '', configId: null, count: 0, conversationId: null, built: true })
  }

  function buildStepNow(): void {
    clearBuildTimer()
    if (!db || buildEnded) return
    try {
      const runStep = (): ReturnType<TranscriptsDb['buildStep']> =>
        db!.buildStep(BUILD_MAX_RUNS, { classify: classifyUserRow, fileKey: codexConversationKey }, { budgetMs: BUILD_STEP_MS })
      // The step after the one that said 'index' builds the prompt index: one call, not a few runs.
      const step = promptIndexNext ? job('prompt-index', WORKER_JOB_LIMIT_MS, runStep) : runStep()
      promptIndexNext = step.state === 'index'
      for (const f of step.failedRuns ?? []) log('warn', `[conversations] run ${f.runId} left out: ${f.message}`)
      if (step.progress) buildProgress = { done: step.progress.done, total: step.progress.total }
      if (step.state !== 'done') {
        postBuilding()
        armBuild(BUILD_PAUSE_MS)
        return
      }
      endBuild()
      if (step.totals === undefined) return // it was done already: nothing to say
      const t = step.totals
      log('info', `[conversations] built ${t.conversations} conversations from ${t.runs} runs; ${t.defaulted} parts paired by default${t.failed > 0 ? `; ${t.failed} runs left out` : ''}`)
      postBuildEnded()
    } catch (err) {
      buildFailed = true
      endBuild()
      log('warn', `[conversations] stopped: ${err instanceof Error ? err.message : String(err)}`)
      postBuildEnded()
    }
  }

  // -------------------------------------------------------------------------
  // LOGS40 PR 4: Keep for
  // -------------------------------------------------------------------------

  function clearPruneTimer(): void {
    if (pruneTimer) clearImmediate(pruneTimer)
    pruneTimer = null
  }

  function armPrune(): void {
    clearPruneTimer()
    pruneTimer = setImmediate(pruneStepNow)
    ;(pruneTimer as { unref?: () => void }).unref?.()
  }

  /** The index's clock, kept as the last time it was open: this worker has had it open since the one before. */
  function noteClock(d: TranscriptsDb): IndexClock {
    const at = performance.now()
    const clock = d.indexClock(Date.now(), clockNotedAt === 0 ? 0 : at - clockNotedAt)
    clockNotedAt = at
    return clock
  }

  /** The same at most once an hour, where the worker is at work anyway (no timer of its own): a kill with no shutdown leaves a recent time. */
  function noteClockHourly(): void {
    if (!db || performance.now() - clockNotedAt < CLOCK_NOTE_EVERY_MS) return
    try { noteClock(db) } catch { /* the next one */ }
  }

  /** Start a chain from now: the cutoff is fixed for the chain. Waits for the conversation build (endBuild starts it then).
   *  Nothing starts by a clock that has just jumped (keepMayDelete): one log line, and a start a day later does it. */
  function startPrune(): void {
    clearPruneTimer()
    prunePending = false
    if (retentionDays === null || !db || !buildEnded) return
    try {
      const clock = noteClock(db)
      if (!keepMayDelete(clock, retentionChosen)) {
        log('info', `[retention] nothing removed: ${clock.jumped ? 'the clock does not follow from the last time the index was open' : 'the index had kept no time yet'}; a start at least a day after ${new Date(clock.heldAt ?? clock.seen).toISOString()} removes what is older than ${retentionDays} days`)
        return
      }
    } catch (err) {
      log('warn', `[retention] stopped: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    pruneDays = retentionDays
    pruneCutoff = keepCutoff(retentionDays, Date.now())
    pruneRemoved = 0
    prunePending = true
    armPrune()
  }

  function pruneStepNow(): void {
    clearPruneTimer()
    if (!db || !prunePending) return
    try {
      const dids = new Set<string>()
      const step = db.pruneOlderThan(pruneCutoff, PRUNE_CHUNK, (keys) => { for (const did of noteDeleted(new Set(keys))) dids.add(did) })
      askCuts([...dids])
      pruneRemoved += step.deleted
      if (step.more) {
        armPrune()
        return
      }
      prunePending = false
      if (pruneRemoved === 0) return // nothing was older: nothing changed, nothing to say
      job('checkpoint', WORKER_JOB_LIMIT_MS, () => db!.checkpoint()) // gives the freed pages back and flushes the log, so the size is the file's now
      log('info', `[retention] removed ${pruneRemoved} conversation${pruneRemoved === 1 ? '' : 's'} older than ${pruneDays} days`)
      healthNow() // the beat that reports the smaller file, at once
      postBuildEnded() // the lists that are open read again
    } catch (err) {
      prunePending = false
      log('warn', `[retention] stopped: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** A Retry from the page: a build that stopped on an error is armed again, from where it stopped. */
  function retryBuild(): void {
    if (!db || !buildFailed || db.conversationsBuilt()) return
    buildFailed = false
    buildEnded = false
    armBuild(0)
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  /** 2.1.3-beta.44: the copies of other machines' conversations (machine-copies.ts) lie beside the database; a conversation
   *  deleted takes the words of its copy with it, and a machine left out takes its rows. Each copy to be cut is noted before
   *  the rows go; main has it cut in that machine's own turn, where nothing is appended beside it. */
  let copies = ''
  function noteDeleted(keys: ReadonlySet<string>, note = true): string[] {
    return keys.size ? noteCuts(copies, (file) => keys.has(codexConversationKey(file)), note) : []
  }
  function askCuts(dids: string[]): void {
    if (dids.length) post({ type: 'cut-copies', dids })
  }
  /** A copy's file is named by a digest, and Tokenomics stores a machine's session by the conversation's own id and the
   *  machine's: each file key of a conversation of a machine, as Tokenomics is to be asked for it. */
  function usageKey(machineId: string | null): (fileKey: string) => string {
    if (machineId === null) return (key) => key
    const own = new Map(listCopies(copies).filter((c) => c.did === machineId).map((c) => [codexConversationKey(c.path), c.meta.conversation]))
    return (key) => { const id = own.get(key); return id ? tkStoredSessionId(id, machineId) : key }
  }
  /** The machines main left a note of are let go of and their rows deleted, each in its own job: it can be long. */
  function forgetNoted(): number {
    let deleted = 0
    takeForgotten(copies, 'transcripts', (did) => {
      for (const [id, tail] of [...tails]) if (tail.path.startsWith(pathJoin(copies, did) + pathSep)) tails.delete(id)
      deleted += job('delete', WORKER_JOB_LIMIT_MS, () => db!.deleteMachine(did))
    })
    return deleted
  }

  function open(path: string): void {
    db = openTranscriptsDb(path)
    copies = copiesRoot(pathDirname(path))
    dbPath = path
    // The start is compared with the last time the index was open here, whatever Keep for says: a choice made later needs it.
    clockNotedAt = 0
    try { noteClock(db) } catch (err) { log('warn', `[retention] the clock was not kept: ${err instanceof Error ? err.message : String(err)}`) }

    // 1. Close dangling runs (previous app session died with runs open).
    const closed = db.closeDanglingRuns()
    if (closed > 0) log('info', `[open] closed ${closed} dangling run(s) as crashed`)

    // 2. Resume tails left 'tailing' by the previous worker instance.
    //    Step 1 just marked every dangling run 'crashed'. A run with a resumable
    //    transcript is actually still live (worker-only restart while Claude keeps
    //    appending), so REOPEN it to 'running' before tailing — otherwise we would
    //    keep appending into a 'crashed' run with a frozen endedAt. A dangling run
    //    with NO resumable transcript correctly stays 'crashed'.
    //    NOTE: sessionToRun is intentionally NOT repopulated here. Resumed tails are
    //    keyed by transcriptId in `tails`, so the tick loop drains them fine. But a
    //    run-account / run-end / transcript-bind that arrives for a resumed-but-not-
    //    yet-respawned session looks up sessionToRun and would miss — the supervisor's
    //    ordered while-down buffer must replay run-start FIRST so the map is seeded
    //    before any such message is processed.
    const resumed: Array<{ sessionId: string; configId: string | null }> = []
    for (const r of db.listResumableTranscripts()) {
      // P3.12 round 2 (W6): a Codex rollout without its claimed identity is
      // not read again.
      if (r.sourceFormat === 'codex-rollout' && !r.sourceIdentity) {
        db.setTranscriptStatus(r.transcriptId, 'complete')
        continue
      }

      const scope = db.getRunScope(r.runId)
      if (!scope) continue
      db.reopenRun(r.runId)
      resumed.push(startTail({
        transcriptId: r.transcriptId,
        runId: r.runId,
        sessionId: scope.sessionId,
        configId: scope.configId,
        path: r.path,
        cursor: r.ingestCursor,
        sourceFormat: r.sourceFormat,
        identity: r.sourceIdentity,
        // P3.12 (Y3): a resumed tail goes on vouching for what it read, its
        // stored digest checked when it next reads (P3.16 M1: Claude's too).
        digestStored: r.readDigest,
      }))
    }

    // 2b. LOGS40: a span is open only while its run writes it: the runs that
    //     ended (a crash, and a resumed run's reopen is already done) close theirs.
    db.closeEndedSpans()

    // 3. LG1: no interval is set here. The tail timer is armed by settle() for as
    //    long as a tail exists (the resumed ones above), and health goes out once
    //    now, so the Services row has the file's size and the tail count, and
    //    then only when something changes.
    healthOwed = false
    healthLastAt = -Infinity
    healthTails = 0
    healthNow()
    // LOGS40: the conversation build goes first and starts at once after ready, never at open;
    // LOG1's clean-up (disk only) is armed when the build has ended, 10 s later.
    cleanupEnded = false
    cleanupRemoved = 0
    buildEnded = false
    buildFailed = false
    buildProgress = null
    buildingPostedAt = -Infinity
    promptIndexNext = false
    pendingNames.clear()
    armBuild(BUILD_START_MS)

    post({ type: 'ready' })
    // LG1: the resumed tails say so after ready, not before it: main forwards the post at
    // once, a pane that flips at it reads its first page, and the supervisor answers
    // no query until it has handled ready.
    for (const started of resumed) announceTail(started)
  }

  /**
   * R-003: clean-shutdown finalization. Called ONLY from the 'shutdown' message
   * handler (a genuine app quit), NOT from stop() — a worker-only restart kills
   * the process WITHOUT a shutdown handshake, so those open runs must stay
   * 'running' to be reopened by the next open(). Here we close every still-open
   * run as 'exited' and final-drain + retire its tails, so PTY exits whose
   * run-end the async before-quit ordering never delivered don't leave
   * transcripts 'tailing' (which closeDanglingRuns→reopenRun would resurrect and
   * double-tail on every subsequent boot).
   */
  function finalizeOpenRunsForShutdown(): void {
    if (!db) return
    try {
      for (const runId of db.closeAllOpenRuns(Date.now(), 'exited')) {
        stopTailsForRun(runId, 'complete')
        db.closeRunSpans(runId)
      }
    } catch {
      /* best-effort — never block shutdown */
    }
  }

  function stop(): void {
    if (tailTimer) {
      clearInterval(tailTimer)
      tailTimer = null
    }
    clearPruneTimer()
    prunePending = false
    tailTimerMs = 0
    if (healthTimer) {
      clearTimeout(healthTimer)
      healthTimer = null
    }
    healthOwed = false
    if (cleanupTimer) {
      clearTimeout(cleanupTimer)
      cleanupTimer = null
    }
    clearBuildTimer()
    if (db) try { noteClock(db) } catch { /* the last one kept stands */ }
    try {
      db?.close()
    } catch {
      /* already closed */
    }
    db = undefined
    dbPath = undefined
    tails.clear()
    sessionToRun.clear()
    shrinkWarned.clear()
    unknownTypesLogged.clear()
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  function scopeFromArgs(args: Record<string, unknown>): TranscriptScope {
    if (typeof args.conversationId === 'number') return { conversationId: args.conversationId }
    throw new Error('query args must include conversationId')
  }

  const BY_KINDS: readonly ConversationBy[] = ['recent', 'projects', 'machines', 'accounts', 'dates']
  function byFromArgs(args: Record<string, unknown>): ConversationBy {
    const by = BY_KINDS.find((k) => k === args.by)
    if (!by) throw new Error('query args must name how the list is grouped')
    return by
  }

  /** The folder key of the home folder, which the list names 'Home folder'. */
  function homeFolderKey(): string {
    try {
      return normaliseFolder(homedir())
    } catch {
      return ''
    }
  }

  /** The rows whose project is the home folder, marked as the project groups are (the list names it 'Home folder'). */
  function withHome<T extends { projectCwd: string | null }>(items: T[]): Array<T & { projectIsHome?: true }> {
    const home = homeFolderKey()
    if (home === '') return items
    return items.map((it) => {
      if (!it.projectCwd) return it
      try {
        return normaliseFolder(it.projectCwd) === home ? { ...it, projectIsHome: true as const } : it
      } catch {
        return it
      }
    })
  }

  function handleQuery(id: number, kind: string, args: Record<string, unknown>): void {
    let rows: unknown[]
    switch (kind) {
      case 'conversation-groups': {
        // The answer says whether the one-time build is still running. While it runs, the groups are those it has read so far,
        // each with its count now, which may still rise (transcripts-db.ts conversationGroups): the page lists them under
        // Building list and reads them again at its refresh, here in the worker, between two build steps.
        const by = byFromArgs(args)
        if (args.retry === true) retryBuild()
        const home = by === 'projects' ? homeFolderKey() : ''
        const groups = db!.conversationGroups(by).map((g) => (home !== '' && g.key === home ? { ...g, isHome: true } : g))
        const built = db!.conversationsBuilt()
        // WAIT42 PR 4: while it builds, the answer says how far, so the first paint of the list has the count
        rows = [{ building: !built, ...(buildFailed && !built ? { failed: true } : {}), ...(!built && buildProgress ? { done: buildProgress.done, total: buildProgress.total } : {}), groups }]
        break
      }
      case 'conversations': {
        const before = args.before as Record<string, unknown> | null | undefined
        rows = withHome(db!.conversations({
          by: byFromArgs(args),
          key: typeof args.key === 'string' ? args.key : '',
          before: before && typeof before.lastTs === 'number' && typeof before.conversationId === 'number'
            ? { lastTs: before.lastTs, conversationId: before.conversationId }
            : undefined,
          limit: typeof args.limit === 'number' ? args.limit : 50,
        }))
        break
      }
      case 'outline':
        rows = [db!.outline(typeof args.conversationId === 'number' ? args.conversationId : -1)]
        break
      case 'conversation-detail': {
        const detail = db!.conversationDetail(typeof args.conversationId === 'number' ? args.conversationId : -1)
        if (detail === null) { rows = []; break }
        const fileKeys = [...new Set(detail.facts.fileKeys.map(usageKey(detail.facts.machineId)))]
        rows = [{ ...detail, facts: { ...withHome([detail.facts])[0], fileKeys } }]
        break
      }
      // The actions on a conversation: where it lives (main reads the files and the folder from it, and none
      // of it goes on to a page), its name, and the list Export all walks.
      case 'conversation-place': {
        const place = db!.conversationPlace(typeof args.conversationId === 'number' ? args.conversationId : -1, codexConversationKey)
        const asStored = place && usageKey(place.machineId)
        rows = place === null ? [] : [{ ...place, files: place.files.map((f) => ({ ...f, key: asStored!(f.key) })) }]
        break
      }
      case 'rename-conversation': {
        const res = db!.renameConversation(typeof args.conversationId === 'number' ? args.conversationId : -1, typeof args.name === 'string' ? args.name : '')
        rows = res === null ? [] : [res]
        break
      }
      case 'export-list': {
        // LOGS40 PR 4: Export first names one of the three ages: the list is the one Keep for would delete.
        if (args.olderThanDays === undefined) {
          rows = db!.exportList()
          break
        }
        if (!isKeepDays(args.olderThanDays)) throw new Error('olderThanDays is none of the ages Keep for offers')
        rows = db!.exportList(keepCutoff(args.olderThanDays, Date.now()))
        break
      }
      // LOGS40 PR 4 (Settings, Logs group): Size, and Reclaim space. The answer is the sizes, or the room it needs.
      case 'storage':
        rows = [db!.storage(Date.now())]
        break
      case 'reclaim': {
        const r = job('reclaim', WORKER_JOB_LIMIT_MS, () => db!.reclaimSpace(hasRoom))
        if (r.state === 'no-room') {
          rows = [{ noRoom: true, need: r.needBytes }]
        } else {
          log('info', `[reclaim] transcripts.db ${(r.bytesBefore / MIB).toFixed(1)} MiB -> ${(r.bytesAfter / MIB).toFixed(1)} MiB`)
          healthNow() // the beat that reports the smaller file, at once
          rows = [{ before: r.bytesBefore, after: r.bytesAfter }]
        }
        break
      }
      case 'conversation-for-session': {
        const ref = db!.conversationForSession(typeof args.sessionId === 'string' ? args.sessionId : '')
        rows = ref === null ? [] : [ref]
        break
      }
      case 'delete-conversation': {
        const res = job('delete', WORKER_JOB_LIMIT_MS, () => {
          const id = typeof args.conversationId === 'number' ? args.conversationId : -1
          const keys = new Set(db!.conversationKeys(id))
          const dids = noteDeleted(keys)
          const deleted = db!.deleteConversation(id)
          if (deleted.deleted) { askCuts(dids); db!.checkpoint() } // honest dbBytes after a delete
          else noteDeleted(keys, false)
          return deleted
        })
        if (res.deleted) healthOwed = true // settle() posts the smaller size: no interval beats any more
        rows = [res]
        break
      }
      case 'read-messages': {
        const scope = scopeFromArgs(args)
        const a = args.anchor
        const anchor =
          a !== null && typeof a === 'object' &&
          typeof (a as Record<string, unknown>).runId === 'number' &&
          typeof (a as Record<string, unknown>).idx === 'number'
            ? { runId: (a as { runId: number }).runId, idx: (a as { idx: number }).idx }
            // 'head': the first rows of the conversation (an export's first step); main asks it, a page never does
            : a === 'head' ? ('head' as const) : ('tail' as const)
        const dir = args.dir === 'newer' ? ('newer' as const) : ('older' as const)
        const limit = typeof args.limit === 'number' ? args.limit : 200
        rows = db!.readMessagesPage(scope, { anchor, dir, limit })
        break
      }
      case 'search': {
        const query = typeof args.query === 'string' ? args.query : ''
        const limit = typeof args.limit === 'number' ? args.limit : undefined
        rows = withHome(db!.searchMessages(query, limit))
        break
      }
      case 'ingest-stats': {
        const sessionId = typeof args.sessionId === 'string' ? args.sessionId : ''
        const res = db!.ingestStats(sessionId)
        rows = res ? [res] : []
        break
      }
      case 'delete-machine': {
        // The note main left is taken now, so it is not done again at the next open.
        const deleted = forgetNoted()
        job('checkpoint', WORKER_JOB_LIMIT_MS, () => db!.checkpoint())
        healthOwed = true
        rows = [{ deleted }]
        break
      }
      case 'clear-all': {
        const res = job('delete-all', WORKER_JOB_LIMIT_MS, () => {
          const dids = noteCuts(copies, () => true) // every copy: also one with no note, or that the index never read
          const cleared = db!.clearAll()
          noteDeleted(new Set(db!.conversationKeys()), false) // a conversation that stays keeps its words
          askCuts(dids)
          db!.checkpoint()
          return cleared
        })
        healthOwed = true // settle() posts the smaller size: no interval beats any more
        rows = [res]
        break
      }
      case 'recent-sessions': {
        const projectDir = typeof args.projectDir === 'string' ? args.projectDir : ''
        const limit = typeof args.limit === 'number' ? args.limit : 5
        // The Memory page's rail for a Claude memory project (P3.12): Claude
        // runs only, though a Codex session may share the folder.
        rows = db!.sessionActivity()
          .filter((r) => r.provider === 'claude' && r.projectCwd !== null && mangleCwdToProjectDir(r.projectCwd) === projectDir)
          .slice(0, limit)
          .map((r) => ({ sessionId: r.sessionId, lastActive: r.lastActive }))
        break
      }
      case 'session-conversation': {
        // #480: durable session -> conversation lookup for restart resume.
        const sessionId = typeof args.sessionId === 'string' ? args.sessionId : ''
        const res = sessionId ? db!.getSessionConversation(sessionId) : null
        rows = res ? [res] : []
        break
      }
      case HOLD_FOR_TEST_JOB: {
        // Test only (log-worker-transport.ts): under the e2e gate of the environment this process was started with, and
        // asked by main only under its own. Anyone else is answered as for an unknown kind.
        if (!holdForTestAllowed(process.env)) {
          post({ type: 'error', id, message: `unknown query kind: ${kind}` })
          return
        }
        if (args.read === true) {
          rows = heldForTest ? [heldForTest] : []
          break
        }
        const ms = Math.min(Math.max(0, Number(args.ms) || 0), HOLD_FOR_TEST_MAX_MS)
        heldForTest = null
        // Answered at once, and the hold starts on the next turn, as a timer's job does (the compaction, the checkpoint,
        // the prompt index): no question of main's is open meanwhile, so only the job's own busy keeps it from being named.
        // Inside it, one synchronous call through the same job helper as every long call: busy, the call, done.
        setImmediate(() => {
          try {
            job(HOLD_FOR_TEST_JOB, WORKER_JOB_LIMIT_MS, () => {
              const startedAt = Date.now()
              while (Date.now() - startedAt < ms) { /* holds this thread, as a long call of the index does */ }
              heldForTest = { startedAt, endedAt: Date.now() }
            })
          } catch { /* nothing in it throws */ }
        })
        rows = [{ scheduled: true }]
        break
      }
      default:
        // Poison guard: an unknown kind answers with a correlated error, never a crash.
        post({ type: 'error', id, message: `unknown query kind: ${kind}` })
        return
    }
    post({ type: 'query-result', id, rows })
  }

  // -------------------------------------------------------------------------
  // Message dispatch
  // -------------------------------------------------------------------------

  function handle(msg: ToTranscriptsWorker): void {
    switch (msg.type) {
      case 'open':
        try {
          job('open', WORKER_OPEN_LIMIT_MS, () => open(msg.dbPath))
          // A machine left out while no worker ran is gone before the next message is read.
          forgetNoted()
          askCuts(standingCuts(copies))
        } catch (err) {
          post({ type: 'error', message: `failed to open DB: ${err instanceof Error ? err.message : String(err)}` })
        }
        return

      case 'shutdown':
        // R-003: a genuine app quit (distinct from a worker-only kill, which
        // never sends 'shutdown') — finalize live runs BEFORE closing the DB so
        // they aren't left 'tailing' and resurrected next boot.
        finalizeOpenRunsForShutdown()
        stop()
        // Let the process exit naturally. The supervisor posts 'shutdown' and
        // kills WITHOUT awaiting, so this message can be dropped on a fast
        // quit — benign: boot-time closeDanglingRuns + the run-start retire
        // heal any runs left open (status shows 'crashed' instead of 'exited'
        // until then).
        return
    }

    // WAIT42 PR 4: is anyone there? Answered between two messages, whatever else is going on, and before any index is
    // open: the answer says only that this thread takes its messages.
    if (msg.type === 'ping') {
      post({ type: 'pong' })
      return
    }

    // LG1: a Logs view is on screen, or none is. Main sends it whenever that
    // changes and again at every start, so it needs no open database: it is only
    // kept. Turned on, one pass reads what the tails left since the last one (the
    // catch-up), then the tail timer runs every second; turned off, once a
    // minute (syncTailTimer: a tail that is behind its file keeps the second). The
    // same word again is nothing.
    if (msg.type === 'follow') {
      const on = msg.on === true
      if (on === following) return
      following = on
      if (on) tickNow()
      return
    }

    // LOGS40 PR 4: Keep for. The supervisor sends the saved age at every worker start and when it changes (never for an unchanged age). The same word
    // again starts the chain again from now; Forever, or a value that is none of the three ages, stops it.
    if (msg.type === 'retention') {
      retentionDays = isKeepDays(msg.days) ? msg.days : null
      retentionChosen = msg.chosen === true
      if (retentionDays === null) {
        clearPruneTimer()
        prunePending = false
      } else {
        startPrune()
      }
      return
    }

    // Everything else requires an open DB.
    if (!db) {
      post({
        type: 'error',
        id: msg.type === 'query' ? msg.id : undefined,
        message: `worker received ${msg.type} before open`,
      })
      return
    }
    noteClockHourly()

    switch (msg.type) {
      case 'run-start': {
        // Authoritative run-start: a prior run for this sessionId that never got
        // a run-end (the in-session Restart / Switch-account race where the
        // respawn IPC beat the old PTY's async exit — R-002 — OR a boot-
        // resurrected orphan whose sessionToRun entry was intentionally not
        // repopulated — R-003) must be retired BEFORE the new run opens, or the
        // old transcript stays 'tailing' and the same file is ingested twice.
        // Look the prior run up in the in-memory map first (live restart), then
        // fall back to the DB (resurrected orphan). closeRun targets the latest
        // open run for the session, which is exactly this prior run (the new run
        // is not inserted yet).
        const priorRunId = sessionToRun.get(msg.meta.sessionId) ?? db.getOpenRunId(msg.meta.sessionId)
        if (priorRunId !== undefined && priorRunId !== null) {
          stopTailsForRun(priorRunId, 'complete')
          db.closeRun(msg.meta.sessionId, msg.meta.startedAt, 'exited')
          db.closeRunSpans(priorRunId)
          sessionToRun.delete(msg.meta.sessionId)
        }
        const runId = db.insertRun(msg.meta)
        sessionToRun.set(msg.meta.sessionId, runId)
        return
      }

      case 'run-end': {
        const runId = sessionToRun.get(msg.sessionId)
        const endingRunId = runId ?? db.getOpenRunId(msg.sessionId)
        // Final-drain + complete this run's tails BEFORE closing the run so
        // endedAt-adjacent lines are ingested and the transcripts retire cleanly.
        if (runId !== undefined) {
          stopTailsForRun(runId, 'complete')
          sessionToRun.delete(msg.sessionId)
        }
        db.closeRun(msg.sessionId, msg.ts, msg.status)
        if (endingRunId !== null) db.closeRunSpans(endingRunId)
        pendingNames.delete(msg.sessionId)
        return
      }

      case 'run-account':
        db.setRunAccount(msg.sessionId, msg.accountEmail)
        return

      case 'run-rename':
        db.renameRun(msg.sessionId, msg.configLabel)
        // LOGS40: the name the user gave is the live conversation's name; a tab renamed before
        // its conversation has a row has it named by its first batch.
        if (typeof msg.customName === 'string' && msg.customName.trim() !== '') {
          if (!db.nameLiveConversation(msg.sessionId, msg.customName)) pendingNames.set(msg.sessionId, msg.customName)
        }
        return

      case 'transcript-bind': {
        const runId = sessionToRun.get(msg.sessionId)
        if (runId === undefined) {
          log('warn', `[bind] dropped transcript-bind for unknown session ${msg.sessionId}`)
          return
        }
        // P3.12: a Codex rollout is tailed with the Codex normalizer; any
        // other value is Claude's format, as before.
        const codex = msg.sourceFormat === 'codex-rollout'
        const identity = codex && typeof msg.sourceIdentity === 'string' && msg.sourceIdentity ? msg.sourceIdentity : undefined
        // P3.12 round 2 (W6): a Codex rollout is read only as the file its
        // watcher claimed; without that file's identity nothing is bound.
        if (codex && !identity) {
          log('warn', `[bind] a Codex rollout without its claimed identity is not indexed: ${msg.path}`)
          return
        }
        const bound = db.bindTranscript(runId, msg.path, {
          confidence: msg.confidence,
          sourceVersion: msg.sourceVersion,
          parserVersion: codex ? CODEX_PARSER_VERSION : PARSER_VERSION,
          sourceFormat: codex ? 'codex-rollout' : 'claude-jsonl',
          ...(identity ? { sourceIdentity: identity } : {}),
        })
        let cursor = bound.cursor
        // P3.12 round 1 (V2): where a new binding of a Codex rollout starts;
        // P3.16 (M1): a Claude transcript's too.
        let digest: Hash | undefined
        let digestStored: string | null = null
        let size: number | undefined
        // A rotation within a run: a new transcript (e.g. /clear), or (round 1,
        // Q2) going back to one the run held before (A, B, A), or another file
        // now at a Codex rollout's path. Retire the other tails FIRST (final
        // drain) so the divider and the tail's normalizer allocate idx strictly
        // after everything already ingested; two live normalizers on one run
        // would otherwise collide on idx.
        const backToEarlier = !bound.isNew && (bound.status === 'complete' || bound.status === 'failed' || bound.identityChanged)
        if (bound.isNew) {
          const start = continuationStart(runId, msg.sessionId, msg.path, codex ? 'codex-rollout' : 'claude-jsonl', identity)
          if (start.cursor > 0) {
            db.advanceCursor(bound.transcriptId, start.cursor, start.digest ? start.digest.copy().digest('hex') : null)
            cursor = start.cursor
          }
          digest = start.digest
          size = start.size
        } else {
          // A re-bind that (re)starts the tail goes on from its cursor,
          // vouching for what it read (checked when it next reads).
          digestStored = bound.readDigest
        }
        const rotation = (bound.isNew && bound.ord > 0) || backToEarlier
        if (rotation) {
          stopTailsForRun(runId, 'complete', bound.transcriptId)
          if (backToEarlier) tails.delete(bound.transcriptId)
        }
        if (rotation) {
          const dividerIdx = db.nextIdx(runId)
          db.appendMessages(runId, [
            { idx: dividerIdx, ts: Date.now(), role: 'system', kind: 'clear', content: '' },
          ])
          // LOGS40: the divider is the old file's last row; the new file's span opens after it.
          db.closeRunSpans(runId, dividerIdx)
        }
        db.setTranscriptStatus(bound.transcriptId, 'tailing')
        if (!tails.has(bound.transcriptId)) {
          const scope = db.getRunScope(runId)
          announceTail(startTail({
            transcriptId: bound.transcriptId,
            runId,
            sessionId: msg.sessionId,
            configId: scope?.configId ?? null,
            path: msg.path,
            cursor,
            sourceFormat: bound.sourceFormat,
            identity: identity ?? null,
            ...(digest ? { digest } : {}),
            digestStored,
            ...(size !== undefined ? { size } : {}),
          }))
        }
        return
      }

      case 'not-indexed-windows': {
        // P3.12 (Y1): from main; each listed conversation's windows, whole.
        if (msg.replace === true) { notIndexedWindows.clear(); codexFolderKeys.clear() }
        const conversations = msg.conversations && typeof msg.conversations === 'object' ? msg.conversations : {}
        for (const [key, list] of Object.entries(conversations)) {
          if (!Array.isArray(list)) continue
          const kept = list.filter((w): w is [number, number | null] => Array.isArray(w) && typeof w[0] === 'number' && Number.isFinite(w[0]) && (w[1] === null || (typeof w[1] === 'number' && Number.isFinite(w[1]))))
          notIndexedWindows.set(key, kept.map((w) => [w[0], w[1]]))
          if (key.startsWith(CODEX_FOLDER_KEY_PREFIX)) codexFolderKeys.add(key)
        }
        if (typeof msg.before === 'number' && Number.isFinite(msg.before)) notIndexedBefore = notIndexedBefore === null ? msg.before : Math.max(notIndexedBefore, msg.before)
        return
      }

      case 'transcript-unbind': {
        // P3.12: the session let this transcript go (a Codex claim released).
        // Final-drain it, mark it complete and stop tailing it; its rows stay.
        // A later bind of the same path to the same run resumes at its cursor.
        const runId = sessionToRun.get(msg.sessionId)
        if (runId === undefined) return
        const found = db.findTranscript(runId, msg.path)
        if (!found) return
        const tail = tails.get(found.transcriptId)
        if (tail) {
          try {
            job('final-read', WORKER_JOB_LIMIT_MS, () => drainTailToEnd(tail))
          } catch {
            /* best-effort final drain */
          }
          tails.delete(found.transcriptId)
        }
        db.setTranscriptStatus(found.transcriptId, 'complete')
        // LOGS40: with no tail left on the run its span ends at its last row.
        if (![...tails.values()].some((t) => t.runId === runId)) db.closeRunSpans(runId)
        return
      }

      case 'session-conversation-upsert':
        // #480: durable, run-independent session -> conversation record. Does NOT
        // require an open run (unlike transcript-bind), so it survives even when
        // the run row is missing — it is keyed by sessionId, not runId.
        db.upsertSessionConversation({
          sessionId: msg.sessionId,
          uuid: msg.uuid,
          path: msg.path,
          updatedAt: msg.updatedAt,
        })
        return

      case 'query':
        handleQuery(msg.id, msg.kind, msg.args)
        return

      default: {
        const _exhaustive: never = msg
        void _exhaustive
        return
      }
    }
  }

  // Defense-in-depth: NOTHING escaping handle() may crash the worker process —
  // a deterministic poison message would drive the supervisor's restart loop
  // straight to permanent degrade. Correlate query errors by id.
  host.onMessage((msg) => {
    const queryId = msg?.type === 'query' ? msg.id : undefined
    try {
      handle(msg)
    } catch (err) {
      try {
        post({
          type: 'error',
          id: queryId,
          message: `worker message handling failed: ${err instanceof Error ? err.message : String(err)}`,
        })
      } catch {
        /* transport gone */
      }
    }
    try {
      settle()
    } catch {
      /* never let the bookkeeping kill the worker */
    }
  })

  return { tickNow, healthNow, cleanupStepNow, buildStepNow, pruneStepNow, stop }
}

// ---------------------------------------------------------------------------
// Guarded utilityProcess bootstrap.
//
// `process.parentPort` is only defined inside a utilityProcess child (Electron).
// In tests it is undefined and this block is skipped — safe to import freely.
// ---------------------------------------------------------------------------

const parentPort = (process as unknown as {
  parentPort?: {
    on(event: 'message', handler: (e: { data: unknown }) => void): void
    postMessage(msg: FromTranscriptsWorker): void
  }
}).parentPort

if (parentPort) {
  const host: TranscriptsWorkerHostTransport = {
    post: quietPost<FromTranscriptsWorker>(parentPort),
    onMessage: (h) => parentPort.on('message', (e) => h(e.data as ToTranscriptsWorker)),
  }
  createTranscriptsWorker(host)
}
