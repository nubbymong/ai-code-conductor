/**
 * log-worker-transport.ts — Typed message contract between the main process
 * and the logging utilityProcess worker.
 *
 * Mirrors the discriminated-union + transport-interface pattern from
 * src/main/services/service-transport.ts.
 *
 * No native deps, no Electron imports — safe to import from either side.
 * No default export (project convention).
 */

// ---------------------------------------------------------------------------
// Transcripts message unions (Logs v2)
//
// The transcript-indexing stack is the ONLY logging contract (the old
// byte-capture stack was removed in the deletion sweep). The transcripts worker
// tails Claude transcript JSONL files ITSELF — main only sends lifecycle
// (run-start/run-end/run-account), bindings (transcript-bind) and queries; no
// terminal bytes ever transit.
// ---------------------------------------------------------------------------

/** WAIT42 PR 4: how long main holds its count off for a job that said it is busy. The opening of the index has 2 minutes,
 *  every other one-call job (compaction, Reclaim, a checkpoint, a delete, the prompt index, the final read) 10 minutes,
 *  the time Reclaim space has always been given (logs2-handlers.ts). Main clamps whatever a worker says to the longest. */
export const WORKER_OPEN_LIMIT_MS = 2 * 60_000
export const WORKER_JOB_LIMIT_MS = 10 * 60_000

/** WAIT42 PR 4, test only: the query kind (and job name) of the e2e check that a job's `busy` reaches main while the job's
 *  own synchronous call still holds the worker (tests/e2e/logs-page.spec.ts). Main asks it only under its e2e gate
 *  (index.ts, e2eHooksOn: never in a packaged app); the worker takes it only when the environment it was started with
 *  carries the same gate (holdForTestAllowed), and answers any other asker as it answers an unknown kind. */
export const HOLD_FOR_TEST_JOB = 'hold-for-test'
/** The longest hold the check may ask for. */
export const HOLD_FOR_TEST_MAX_MS = 60_000

/** The worker's side of the e2e gate: CCC_E2E_WATCHDOG exactly '1' and an e2e data folder, as main's e2eHooksOn reads
 *  them (a worker cannot tell whether the app is packaged: main's own gate says that, and main is the only asker). */
export function holdForTestAllowed(env: Record<string, string | undefined>): boolean {
  return env.CCC_E2E_WATCHDOG === '1' && !!env.CCC_E2E_DATA_DIR
}

/** Main -> transcripts worker */
export type ToTranscriptsWorker =
  | { type: 'open'; dbPath: string }
  | {
      type: 'run-start'
      meta: {
        sessionId: string
        configId?: string
        configLabel: string
        projectCwd?: string
        accountEmail?: string
        profileId?: string
        provider: string
        startedAt: number
        /** LOGS40: Index subagents is off for this run (Settings, Logs group). Said only when off;
         *  the run keeps it, so it holds across a worker restart. Absent = on, as before. */
        subagents?: boolean
        /** 2.1.3-beta.44: the machine the conversation is held on (its copy is read here); absent = this computer. */
        machine?: string
      }
    }
  | { type: 'run-end'; sessionId: string; ts: number; status: string }
  | { type: 'run-account'; sessionId: string; accountEmail: string }
  | { type: 'run-rename'; sessionId: string; configLabel: string; /** LOGS40: the name the user gave, kept as the live conversation's name. */ customName?: string }
  | {
      type: 'transcript-bind'
      sessionId: string
      path: string
      confidence: 'exact' | 'heuristic'
      sourceVersion?: string
      /** P3.12: the transcript's format; absent = Claude's JSONL. A Codex
       *  rollout is tailed with the Codex normalizer. */
      sourceFormat?: 'claude-jsonl' | 'codex-rollout'
      /** P3.12 round 1: a Codex rollout's file identity (dev:ino) as its
       *  watcher claimed it; the tail reads only that file. */
      sourceIdentity?: string
    }
  /** P3.12 (Y1): when Codex conversations were written while not indexed:
   *  each listed conversation's windows ([start, end), end null while open),
   *  whole; `before`, every record stamped earlier; `replace`, the whole
   *  set (the worker's start). Every read skips the records stamped inside. */
  | { type: 'not-indexed-windows'; conversations: Record<string, Array<[number, number | null]>>; before: number | null; replace?: boolean }
  /** P3.12: the session is no longer on this transcript (a Codex claim let
   *  go): its tail is drained and retired; what it gave stays. */
  | { type: 'transcript-unbind'; sessionId: string; path: string }
  | {
      // #480: durable session->conversation mapping, keyed by the app's sessionId,
      // written on every EXACT bind, independent of the runs/transcripts index.
      // The start takes it over session-state.json only when
      // that file is behind it for the tab (newer than its last write, its
      // resumeTargetsAt or, from an older version, its savedAt; or the
      // conversation it saved the tab as bound to before the transcript was
      // written; session-restore-newest.ts). Save and close reads it for a tab
      // with no live exact bind (resume-handlers.ts).
      type: 'session-conversation-upsert'
      sessionId: string
      path: string
      uuid: string
      updatedAt: number
    }
  | { type: 'query'; id: number; kind: string; args: Record<string, unknown> }
  /** LG1: whether a Logs view is on screen (the Logs page, or a session's Logs
   *  pane). On: the worker reads live transcripts once at once, then every
   *  second; off: once a minute, except that a transcript with a backlog (more than
   *  one pass's bytes unread) is read every second until it has caught up. State,
   *  not an event: main keeps it and sends it again at every start, and it is never
   *  buffered with the lifecycle messages. */
  | { type: 'follow'; on: boolean }
  /** LOGS40 PR 4: Keep for, the age saved in Settings (1 year, 90 or 30 days) or null for Forever. State, not
   *  an event, as follow is: main keeps it and sends it again at every start (an age only), and it is never
   *  buffered. The worker deletes the conversations older than the age in steps, now and at each start, never
   *  on a timer; null (or a value that is none of the three) stops what is going and starts nothing. `chosen`: the
   *  user just chose it (a start says none), so it goes at once unless the clock has just jumped (logs-retention.ts). */
  | { type: 'retention'; days: number | null; chosen?: true }
  /** WAIT42 PR 4: is anyone there? Main asks when it has heard nothing from the process for a while (every 10 s while
   *  a Transcripts view follows, every 30 s otherwise). The worker answers `pong` at once, whatever it is doing between
   *  two steps, and before it has opened a file. */
  | { type: 'ping' }
  | { type: 'shutdown' }

/** Transcripts worker -> main */
export type FromTranscriptsWorker =
  | { type: 'ready' }
  /** The answer to `ping`. Any word of the process counts as life; this is the one that says only that. */
  | { type: 'pong' }
  /** One long call is about to start (a job of its own: the opening, a compaction, Reclaim, a checkpoint, a delete, the
   *  prompt index, the final read of a transcript). Posted BEFORE it: the worker is one thread and says nothing while the
   *  call runs. Main counts no miss until the `done` of this job or the limit (`limitMs`) it names, and names the process
   *  as not answering at the limit if no `done` came. */
  | { type: 'busy'; job: string; limitMs: number }
  /** The job is over (also when it threw). */
  | { type: 'done'; job: string }
  | { type: 'health'; inFlight: number; tailing: number; messagesTotal: number; dbBytes: number }
  | { type: 'log'; entry: { level: 'info' | 'warn' | 'error'; message: string } }
  | { type: 'query-result'; id: number; rows: unknown[] }
  /** 2.1.3-beta.44: conversations of these machines were deleted; their copies are noted to be cut, and main cuts them. */
  | { type: 'cut-copies'; dids: string[] }
  /** `count` is the rows stored by one batch. A count of 0 says a tail started for
   *  the session (its transcript is bound) with nothing stored: no row arrived. */
  | {
      type: 'new-messages'
      sessionId: string
      configId: string | null
      count: number
      /** LOGS40: the conversation the rows went into (absent when none was placed). */
      conversationId?: number | null
      /** LOGS40: the conversation these rows joined into an older one (it is gone: a page that had it open follows). */
      mergedFrom?: number | null
      /** LOGS40: the one-time conversation build has ended, built or stopped on an error, or (LOGS40 PR 4) Keep for
       *  has deleted conversations: the list is read again (sessionId '', count 0). */
      built?: true
      /** WAIT42 PR 4: how far the list's build is, in runs taken in of runs the file had when it began (count 0,
       *  sessionId ''). Said at most four times a second, and only while a Transcripts view follows. */
      building?: { done: number; total: number }
    }
  | { type: 'error'; id?: number; message: string }

/** Main-side handle to the transcripts worker.
 *  NOTE: `onMessage` is SINGLE-HANDLER — the last registration wins. */
export interface TranscriptsWorkerTransport {
  post(msg: ToTranscriptsWorker): void
  onMessage(handler: (msg: FromTranscriptsWorker) => void): void
  kill(): void
}

/** Worker-side inverse: post() sends FromTranscriptsWorker to main;
 *  onMessage() receives ToTranscriptsWorker. */
export interface TranscriptsWorkerHostTransport {
  post(msg: FromTranscriptsWorker): void
  onMessage(handler: (msg: ToTranscriptsWorker) => void): void
}

/** In-memory fake mirroring FakeWorkerTransport for the transcripts contract. */
export class FakeTranscriptsWorkerTransport implements TranscriptsWorkerTransport {
  private workerHandler: ((m: ToTranscriptsWorker) => void) | null = null
  private mainHandler: ((m: FromTranscriptsWorker) => void) | null = null
  killed = false
  /** All messages posted from main to the worker (in order). */
  workerMessages: ToTranscriptsWorker[] = []

  post(msg: ToTranscriptsWorker): void {
    this.workerMessages.push(msg)
    this.workerHandler?.(msg)
  }

  onMessage(handler: (m: FromTranscriptsWorker) => void): void {
    this.mainHandler = handler
  }

  kill(): void {
    this.killed = true
  }

  // --- test helpers ---

  /** Register a handler that receives messages the main side posts to the worker. */
  onWorker(handler: (m: ToTranscriptsWorker) => void): void {
    this.workerHandler = handler
  }

  /** Simulate the worker sending a message back to the main side. */
  emitToMain(msg: FromTranscriptsWorker): void {
    this.mainHandler?.(msg)
  }

  /** View this fake from the WORKER side: post() -> main (emitToMain),
   *  onMessage() receives what main posted (onWorker). */
  asWorkerSide(): TranscriptsWorkerHostTransport {
    return {
      post: (m: FromTranscriptsWorker) => this.emitToMain(m),
      onMessage: (h: (m: ToTranscriptsWorker) => void) => this.onWorker(h),
    }
  }
}

