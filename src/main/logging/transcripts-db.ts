/**
 * transcripts-db.ts — Pure SQLite layer for the transcript-indexing system (Logs v2).
 *
 * PORTABILITY RULES (same as log-db.ts):
 *  - Import ONLY better-sqlite3 and Node built-ins.
 *  - No electron, no debug-logger, no other main-process modules.
 *  - Side-effect-free at import time (no top-level DB open).
 *  - No default export (project convention).
 *
 * This module runs ONLY inside the forked log worker — better-sqlite3 is allowed
 * here and must never be importable from the main bundle.
 *
 * Data model (schema v1):
 *  - runs: one row PER SPAWN. CCC reuses sessionId across restarts, so insertRun
 *    ALWAYS creates a new row; closeRun/setRunAccount target the latest OPEN run.
 *  - transcripts: source files bound to a run, ordered by `ord` (bind order),
 *    upserted by (runId, path).
 *  - messages: parsed transcript messages addressed by the pair (runId, idx) —
 *    there is no global ordinal.
 *  - messages_fts: FTS5 index over messages.content, maintained by triggers
 *    (the FK cascade on runs-delete fires the delete trigger, so FTS rows are
 *    cleaned up automatically).
 *
 * Stitching semantics:
 *  - Stitched order over a conversation = its shown spans ordered by (startTs, runId),
 *    messages by idx within each (a copy is never read).
 *  - Whenever a returned page spans a run boundary, a synthesized
 *    { idx: -1, kind: 'relaunch' } row is inserted between the two runs. It is
 *    never stored in the DB and never counts against the page limit.
 */
import Database from 'better-sqlite3'
import { createHash } from 'crypto'
import { normaliseFolder } from './folder-key'
import { isToolRow } from '../../shared/logs-plain'
import { keepCutoff, KEEP_DAYS, nextIndexClock, readIndexClock, type IndexClock, type LogsStorage } from '../../shared/logs-retention'
import { CONVERSATIONS_PAGE_MAX, CONVERSATION_FILES_MAX, SNIPPET_MARK_CLOSE, SNIPPET_MARK_OPEN } from '../../shared/logs-conversations'
import type {
  ConversationBy, ConversationDetail, ConversationGroup, ConversationOutline, ConversationPlace, ConversationRef, ConversationRow, DeleteConversationResult, ExportListEntry, OutlineItem, PlacedHit,
} from '../../shared/logs-conversations'
import {
  JOIN_SCAN_ROWS, SUMMARY_MAX_CHARS, chooseTitle, decideJoin, isClearRow, isNamingPrompt, isRotationDivider, labelText, leadingCopies, pairParts, rowKey, splitParts,
} from './conversations'
import type { Statement } from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface StitchedMessage {
  runId: number
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName: string | null
  toolMeta: string | null
  /** The run's provider ('claude' | 'codex'), so a view names the assistant
   *  of each turn (P3.12). A synthesized divider carries its run's. */
  provider: string
}

/** The transcript format a binding is tailed with (P3.12). Stored in the
 *  existing transcripts.sourceFormat column (default 'claude-jsonl'). */
export type TranscriptSourceFormat = 'claude-jsonl' | 'codex-rollout'

/** Shape returned by listResumableTranscripts(). */
export interface ResumableTranscript {
  transcriptId: number
  runId: number
  path: string
  ingestCursor: number
  parserVersion: number
  /** The format it is tailed with (a worker restart resumes with it). */
  sourceFormat: string
  /** P3.12 round 1: a Codex rollout's file identity (dev:ino) as claimed;
   *  the tail reads only that file. Null for a Claude transcript. */
  sourceIdentity: string | null
  /** P3.12: the SHA-256 (hex) of the bytes a Codex tail read from the file's
   *  start up to `ingestCursor`; null when it cannot vouch for them. */
  readDigest: string | null
}

// LOGS40: the shapes the page and the worker share live in shared/logs-conversations.ts.
export { CONVERSATIONS_PAGE_MAX }
export type { ConversationBy, ConversationDetail, ConversationGroup, ConversationOutline, ConversationPlace, ConversationRef, ConversationRow, DeleteConversationResult, ExportListEntry, OutlineItem }

/** Shape returned by searchMessages(): a hit placed in the conversation it is read in. */
export type TranscriptSearchHit = PlacedHit

/** One message passed to appendMessages(). */
export interface NewMessage {
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName?: string
  toolMeta?: string
}

/** What a page is read from: a conversation (by its id; a session or a config is not a scope). */
export type TranscriptScope = { conversationId: number }

/**
 * LOGS40: what a transcript says of the conversation itself, beside its rows:
 * the title its harness gave it (`titleIsCustom`: the user's own, which an
 * automatic one never replaces) and the summary it wrote. A normalizer collects
 * them (takeFacts); appendBatch stores them with the rows.
 */
export interface ConversationFacts {
  harnessTitle?: string
  titleIsCustom?: boolean
  harnessSummary?: string
}

/**
 * LOGS40: what the tail loop passes with a batch so the conversation model is
 * kept in the same transaction as the rows and the cursor: the key of the file
 * the rows came from, and the facts its normalizer collected.
 */
export interface LiveUpkeep {
  fileKey: string
  facts?: ConversationFacts
}

/** LOGS40: what the one-time build needs from the harnesses, which own both
 *  (the build itself names none). */
export interface BuildDeps {
  /** The kind a stored user row has, from its text alone ('message' when it is
   *  the user's own words). */
  classify: (provider: string, text: string) => string
  /** The key of a harness file from its path: the same file read through
   *  another account's folder has the same key. */
  fileKey: (path: string) => string
}

/** LOGS40: how long one build step may run. */
export interface BuildPace {
  /** The step stops taking runs once this many milliseconds have gone since it began. The run it is
   *  in is finished (a run is one unit), and one run is always built, so a step always moves on. */
  budgetMs: number
  /** The clock, in milliseconds; performance.now when none is given. A test passes its own. */
  now?: () => number
}

/** LOGS40: what one build step answers. */
export interface BuildStepResult {
  /** 'pending' while runs remain, 'index' when they are done and the prompt
   *  index is yet to be built, 'done' once it has been. */
  state: 'pending' | 'index' | 'done'
  /** The runs this step built. */
  runs: number
  /** The runs this step stepped past because building them threw (each is left as it was, with no
   *  span; at most FAILED_RUNS_REPORTED are named). */
  failedRuns?: Array<{ runId: number; message: string }>
  /** WAIT42 PR 4: how far the build is: the runs taken in so far, out of the runs the file had when it began (counted once,
   *  at its first step, and kept with its cursor; never less than what is done). Absent from the answer of a file that
   *  was built before. */
  progress?: { done: number; total: number }
  /** Only with the step that marks 'done': the totals of the whole build. */
  totals?: {
    conversations: number
    runs: number
    /** The parts that had no file of their own and were paired with the first. */
    defaulted: number
    /** The runs stepped past because building them threw. */
    failed: number
  }
}

/** LOG1: what one clean-up step answers. */
export interface CleanupStepResult {
  /** 'pending' while rows remain to look at, 'vacuum' when the rows are done
   *  and the file is yet to be compacted, 'done' once it has been (or never
   *  needed it). */
  state: 'pending' | 'vacuum' | 'done'
  /** The rows this step deleted. */
  removed: number
}

/** LOG1: what reclaimSpace answers. */
export interface ReclaimResult {
  /** 'done' compacted now; 'no-room' the free-space check said no (nothing
   *  changed). */
  state: 'done' | 'no-room'
  /** The logical size of the file (pages x page size) before and after. */
  bytesBefore: number
  bytesAfter: number
  /** What the check was asked for (0 when it was not asked). */
  needBytes: number
}

export interface TranscriptsDb {
  /**
   * Insert a NEW run row and return its runId. ALWAYS a new row — CCC reuses
   * sessionId across restarts, so runs are per-spawn.
   */
  insertRun(meta: {
    sessionId: string
    configId?: string
    configLabel: string
    projectCwd?: string
    accountEmail?: string
    profileId?: string
    provider: string
    startedAt: number
    /** LOGS40: false = Index subagents was off when the run started (stored on the run: it
     *  keeps the choice). Absent or true = on, as every run before the choice was. */
    subagents?: boolean
    /** 2.1.3-beta.44: the machine the conversation is held on; absent = this computer. */
    machine?: string
  }): number

  /** Close the LATEST OPEN run (status='running') for sessionId; no-op if none. */
  closeRun(sessionId: string, endedAt: number, status: string): void

  /** runId of the LATEST OPEN run (status='running') for sessionId, or null when
   *  none. Lets run-start find a prior un-closed run (live-restart race OR a
   *  boot-resurrected orphan whose in-memory sessionToRun entry is empty) so it
   *  can retire it before opening the new one. */
  getOpenRunId(sessionId: string): number | null

  /** Close EVERY open run (status='running') with the given endedAt + status,
   *  returning their runIds. Called by the worker on a clean shutdown so live
   *  runs are finalized (not left 'running' to be resurrected next boot). */
  closeAllOpenRuns(endedAt: number, status: string): number[]

  /** Set accountEmail on the latest open run for sessionId; no-op if none. */
  setRunAccount(sessionId: string, accountEmail: string): void

  /** Update configLabel (display name) on the latest open run for sessionId;
   *  no-op if none. Drives the logs/history tab's session name after a rename. */
  renameRun(sessionId: string, configLabel: string): void

  /**
   * Close EVERY dangling run (status='running') as crashed in one statement:
   * endedAt = max(message ts for that run) falling back to startedAt. Called by
   * the worker on open — a dangling run means the previous app session died.
   * Returns the number of runs closed.
   */
  closeDanglingRuns(): number

  /**
   * Re-open a run to status='running' (clearing endedAt). Called by the worker's
   * resume loop after closeDanglingRuns(): a run with a resumable ('tailing')
   * transcript is genuinely still live (worker-only restart while Claude keeps
   * appending), so it must not stay 'crashed'.
   */
  reopenRun(runId: number): void

  /** sessionId + configId for a run (new-messages attribution on tail resume);
   *  null when the run does not exist. LOGS40: `subagents: false` is said only when the run
   *  started with Index subagents off (a tail goes on without the rows of a subagent). */
  getRunScope(runId: number): { sessionId: string; configId: string | null; subagents?: false } | null

  /** max(ts) over a run's messages, or null when it has none (normalizer startTs seed). */
  lastMessageTs(runId: number): number | null

  /**
   * Upsert a transcript binding by (runId, path). A new path for a run gets
   * ord = max(ord)+1 (0 for the first). A re-bind keeps id + ord + cursor and
   * refreshes confidence / sourceVersion / parserVersion. `cursor` is the
   * current ingestCursor (0 for a new binding) so the caller can seed its tail.
   */
  bindTranscript(
    runId: number,
    path: string,
    opts: { confidence: 'exact' | 'heuristic'; sourceVersion?: string; parserVersion: number; sourceFormat?: TranscriptSourceFormat; sourceIdentity?: string },
  ): { transcriptId: number; ord: number; isNew: boolean; cursor: number; sourceFormat: string; status: string; identityChanged: boolean; readDigest: string | null }

  /** P3.12: the binding of `path` to `runId`, or null. A re-bind keeps the
   *  format the binding was made with. */
  findTranscript(runId: number, path: string): { transcriptId: number } | null

  /** P3.12 round 1: the bindings of format `sourceFormat` of the same
   *  session's earlier runs whose file has the name `name` (the same
   *  transcript, or a Codex rollout's copy in another account's folder), with
   *  how far each was read. P3.16 (M1): either format (a Claude transcript as
   *  a Codex rollout). */
  priorBindings(runId: number, name: string, sessionId: string, sourceFormat: TranscriptSourceFormat): Array<{ transcriptId: number; path: string; ingestCursor: number; sourceIdentity: string | null; runStartedAt: number; readDigest: string | null }>

  setTranscriptStatus(transcriptId: number, status: 'pending' | 'tailing' | 'complete' | 'failed'): void

  /** `readDigest` (P3.12; P3.16 M1, either format): the digest of the bytes
   *  up to `cursor` (null: none); absent leaves it as it is. */
  advanceCursor(transcriptId: number, cursor: number, readDigest?: string | null): void

  /** All transcripts with status='tailing' (worker restart resume points). */
  listResumableTranscripts(): ResumableTranscript[]

  /**
   * Append messages to a run in a single transaction. A duplicate (runId, idx)
   * throws (UNIQUE violation) and rolls back the whole batch.
   *
   * Throws FOREIGN KEY constraint failed if the run does not exist (e.g. it was
   * left empty when its conversation was deleted).
   */
  appendMessages(runId: number, msgs: NewMessage[]): void

  /**
   * Append messages AND advance the transcript's ingest cursor in ONE
   * transaction. This is the tail loop's only write path: because rows and
   * cursor move together, a crash between batches can never duplicate or skip
   * messages on resume (the cursor always reflects exactly what was stored).
   * msgs may be empty (cursor-only advance past lines that produced no rows).
   */
  appendBatch(
    runId: number, transcriptId: number, msgs: NewMessage[], newCursor: number, readDigest?: string | null, upkeep?: LiveUpkeep,
  ): { conversationId: number | null; mergedFrom: number | null }

  /**
   * LOGS40: close the span the run is writing, at `toIdx` (default: the run's
   * last row). A span with no row in it is removed, and with it a conversation
   * left with no span. Called when a run ends, is retired, or leaves its file
   * (the divider is the old part's last row). No-op when no span is open.
   */
  closeRunSpans(runId: number, toIdx?: number): void

  /** LOGS40: close the open span of every run that is not running (at open, after
   *  the tails left by a worker restart have been taken up again). */
  closeEndedSpans(): void

  /** LOGS40: the user named the session: its live conversation takes the name
   *  (the title rule's first choice). Answers whether there was one to take it. */
  nameLiveConversation(sessionId: string, name: string): boolean

  /** max(idx)+1 for the run, or 0 when it has no messages. */
  nextIdx(runId: number): number

  /**
   * Read a page of stored messages in stitched order.
   *  - anchor 'tail' + dir 'older': the LAST `limit` messages, ascending.
   *  - anchor pair + dir 'older': the `limit` messages strictly BEFORE the
   *    anchor pair (nearest first), returned ascending.
   *  - anchor pair + dir 'newer': the `limit` messages strictly AFTER the
   *    anchor pair, ascending.
   * Synthesized relaunch rows are inserted at run boundaries inside the page
   * and never count against `limit`.
   */
  readMessagesPage(
    scope: TranscriptScope,
    page: { anchor: 'tail' | 'head' | { runId: number; idx: number }; dir: 'older' | 'newer'; limit: number },
  ): StitchedMessage[]

  /**
   * LOGS40: the list's groups, newest first. Recent: the live ones as one group
   * first, a group a day for the last seven days, then one group 'earlier' for the
   * rest. Dates: a group a day for the last seven days and the rest of this month,
   * a group a month (YYYY-MM) for the older ones. The groups of one grouping share
   * no conversation. `now` is the clock the days are read by (default: now).
   * WAIT42 PR 4: while the one-time build is not done (meta('conversations') is not
   * 'done'), the groups the build has made so far, each with its count now. The
   * build goes oldest first, a run at a time, so a group holds the conversations of
   * the runs taken in up to now; its count may still rise at the next step (a later
   * run joins one of its conversations or adds one), and the newest groups come last.
   */
  conversationGroups(by: ConversationBy, now?: number): ConversationGroup[]

  /**
   * LOGS40: one page of a group, newest first, by (last time, id): `before` is
   * the last row of the page before. A conversation with no reply is in no list.
   * While the build runs, the group's conversations so far (the rule above).
   */
  conversations(args: { by: ConversationBy; key: string; before?: { lastTs: number; conversationId: number }; limit: number; now?: number }): ConversationRow[]

  /** LOGS40: where a conversation's prompts stand, and where a run took it up again, each in reading order. */
  outline(conversationId: number): ConversationOutline

  /** LOGS40: the conversation of the session's latest run, with its title and whether it is live (null when it has none). */
  conversationForSession(sessionId: string): ConversationRef | null

  /**
   * LOGS40: what the head of an open conversation says, and its Tools and Files lists,
   * counted over its shown spans (never the copies a replay stored). Null when there is
   * no such conversation. While the build runs, a conversation the list shows opens with
   * what is built of it so far (a later run may still add to it).
   */
  conversationDetail(conversationId: number): ConversationDetail | null

  /**
   * LOGS40: where a conversation lives and what the actions on it read: its title, its
   * folder and machine, the config its last run ran on, its summary and its harness files
   * newest first (a file of this conversation only, each once; `fileKey` is the harness's
   * own key of a path, the one the build used). Null when there is no such conversation.
   * Main reads it; none of it (a path least) is sent on to a page.
   */
  conversationPlace(conversationId: number, fileKey: (path: string) => string): ConversationPlace | null

  /**
   * LOGS40: the reader's own name for a conversation (the first choice of the title rule).
   * An empty name clears it. Answers the title now, or null when there is no such conversation.
   */
  renameConversation(conversationId: number, name: string): { title: string } | null

  /** LOGS40: the conversations a reader sees (the ones a list shows), oldest first: what Export all walks.
   *  LOGS40 PR 4: with `olderThan` (a time, ms), only those older than it that are not live: the set
   *  `pruneOlderThan` takes, which Export first writes before Keep for deletes them. */
  exportList(olderThan?: number): ExportListEntry[]

  /**
   * LOGS40 PR 4 (Settings, Logs group): the index file's size (pages x page size, the size Reclaim space
   * reports), the conversations a list shows, and how many are older than 1 year, 90 and 30 days at `now`
   * (none live, none with no reply: the set the delete takes). While the conversation build is not done no count
   * is known: zeros, and `ready` false (the size is still the file's).
   */
  storage(now: number): LogsStorage

  /**
   * LOGS40 PR 4: Keep for. One step of the delete of the conversations older than `cutoff` (a time, ms): at
   * most `maxConversations`, the oldest first, each through deleteConversation (its rows, the runs that
   * leaves empty, its search entries), so a conversation that is live is never taken. Index rows only: a
   * harness's own transcript file is not touched. `more` says another call may find some left. Never called
   * by a timer: the worker steps it after the age is set, and checkpoints the file when it ends.
   * `gone` is told each one's file keys before its rows go.
   */
  pruneOlderThan(cutoff: number, maxConversations: number, gone?: (fileKeys: string[]) => void): { deleted: number; deletedMessages: number; more: boolean }

  /** 2.1.3-beta.44: the keys of a conversation's files, or of every conversation's: what a delete names, so the copies of
   *  another machine are cut to their numbers with it (logging/machine-copies.ts). */
  conversationKeys(conversationId?: number): string[]

  /** 2.1.3-beta.44: a machine left out: its runs are ended and every conversation and run of it is deleted; nothing else is. */
  deleteMachine(machineId: string): number

  /**
   * Keep for: the clock at `now`, kept in the index's own meta row ('clock') as the last time it was open, with the wait
   * of one that jumped (logs-retention.ts nextIndexClock, whose `ranMs` this takes). Read, moved on and stored in one call.
   */
  indexClock(now: number, ranMs?: number): IndexClock

  /**
   * LOGS40: delete a conversation: every row of its spans (the copies too), the
   * runs that leaves empty, and the conversation. Refused (deleted false, live
   * true) while it is being written; deleted false alone when there is none.
   */
  deleteConversation(conversationId: number): DeleteConversationResult

  /**
   * LOGS40: one step of the one-time build of the conversation model, from
   * what older builds stored. Works while meta('conversations') is not 'done':
   * one transaction a call, over at most `maxRuns` runs, oldest first (by
   * (startedAt, runId), after the saved cursor), and, when `pace` is given,
   * over as many of them as fit in its time (at least one); a run that has
   * spans is skipped. A run whose build throws is rolled back to how it was and stepped
   * past (named in failedRuns). When no run is left it builds the prompt index
   * (state 'index', the next call), then marks 'done' and answers the totals.
   * Any state after 'done': nothing is done. A step that throws as a whole
   * (not for one run) changes nothing and may be tried again.
   */
  buildStep(maxRuns: number, deps: BuildDeps, pace?: BuildPace): BuildStepResult

  /** Whether the one-time build has finished ('done'). */
  conversationsBuilt(): boolean

  /**
   * FTS search over message content, placed (see TranscriptSearchHit). Tokens are
   * double-quoted (FTS5 phrase rules) so operator words / syntax chars match
   * literally. A failure is thrown, never answered as no hits.
   */
  searchMessages(query: string, limit?: number): TranscriptSearchHit[]

  /**
   * Delete all runs EXCEPT status='running' (their messages/transcripts kept), the
   * conversations that leaves without a span, and count the others again.
   */
  clearAll(): { deletedRuns: number; deletedMessages: number }

  /**
   * Ingest snapshot for the latest open run for sessionId (falls back to the
   * latest run when none is open); null when the session has no runs.
   */
  ingestStats(
    sessionId: string,
  ): { transcripts: { path: string; status: string; ord: number }[]; messageCount: number } | null

  /**
   * Hand free pages back to the file (a file that gives space back, see the
   * schema's first line, from its first compaction on), then force a WAL
   * checkpoint (TRUNCATE mode) so the WAL file is flushed back into the main
   * database file. Call after large deletes so that the reported file size
   * reflects the freed space (mirrors log-db.ts checkpoint()).
   */
  checkpoint(): void

  /**
   * LOG1: one step of the one-time clean-up of rows an earlier build stored for
   * records the app does not read. Works only while the state is 'pending'
   * (any other state: nothing is done and that state is returned). One
   * transaction a call, over the ids [max(0, cursor - maxIds), cursor), newest
   * first: (a) deletes the rows of kind 'unknown' with empty content and no tool
   * fields (a fixed predicate; a row that carries anything is kept), (b)
   * saves the cursor at the range's low end (at 0 the state becomes 'vacuum'). A step that throws changes nothing, and
   * one repeated changes nothing more.
   */
  cleanupStep(maxIds: number): CleanupStepResult

  /**
   * LOG1: give the freed pages back; when the clean-up state is 'vacuum' also mark it 'done'. A file
   * already set to give space back (auto_vacuum 2) runs incremental_vacuum and asks for no room. Any other
   * asks hasRoom(needBytes) first (needBytes = twice the kept data + 64 MiB, which a VACUUM needs next
   * to the file, in the folder and in the temp folder), and with no room returns 'no-room' having changed
   * nothing; with room it sets the mode, VACUUMs and flushes the log (checkpoint TRUNCATE).
   * LOGS40 PR 4: may be asked in any state (Settings, Reclaim space, after a delete); only a call at
   * 'vacuum' marks the clean-up done, because only the clean-up's own step may.
   */
  reclaimSpace(hasRoom: (needBytes: number) => boolean): ReclaimResult

  /**
   * One row per sessionId: lastActive = MAX(COALESCE(endedAt, startedAt)) across
   * all runs for the session; projectCwd comes from the session's LATEST run
   * (an explicit subquery, no bare column beside MAX). Ordered by lastActive
   * DESC. Used by the Memory page to show recent sessions for a project.
   */
  sessionActivity(): Array<{ sessionId: string; lastActive: number; projectCwd: string | null; provider: string }>

  /**
   * #480: upsert the durable session -> conversation record. Called on every
   * EXACT bind. Last write wins (a /clear rotation updates the row to the new
   * uuid). `updatedAt` is supplied by the caller (main-process clock).
   * Committed with synchronous=FULL (the rest of the
   * database stays NORMAL), so the row survives an OS crash or power loss
   * right after the bind; it is a rare write, so the disk flush costs little.
   */
  upsertSessionConversation(row: { sessionId: string; uuid: string; path: string; updatedAt: number }): void

  /**
   * #480: read the durable conversation for a sessionId, or null. Read
   * through the `session-conversation` query by Save and close, for a tab with
   * no live exact bind (resume-handlers.ts), and by every start's
   * session:load, before any restored tab spawns: a Claude tab resumes this
   * row's conversation when the row is newer than session-state.json's
   * last write (its resumeTargetsAt, or its savedAt when an older version
   * wrote it), or names the conversation that file saved the tab as bound to
   * before its transcript was written
   * (session-restore-newest.ts). Otherwise a restored tab resumes the
   * conversation session-state.json names.
   */
  getSessionConversation(sessionId: string): { uuid: string; path: string; updatedAt: number } | null

  close(): void
}

// ---------------------------------------------------------------------------
// Schema DDL (v1)
// ---------------------------------------------------------------------------

/** LOG1: what a VACUUM needs besides twice the kept data, in the database folder
 *  and in the temp folder (a copy of the file, and its log). */
const VACUUM_MARGIN_BYTES = 64 * 1024 * 1024

const META_TABLE_DDL = 'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);'

const DDL = `
-- LOG1: first, before the file is initialised: a new file gives free pages back
-- (INCREMENTAL). On an existing file this only names the mode the next VACUUM
-- applies (PRAGMA auto_vacuum still reads 0 there until then).
PRAGMA auto_vacuum = INCREMENTAL;
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS runs (
  runId        INTEGER PRIMARY KEY,
  sessionId    TEXT NOT NULL,
  configId     TEXT,
  configLabel  TEXT NOT NULL,
  projectCwd   TEXT,
  accountEmail TEXT,
  profileId    TEXT,
  provider     TEXT NOT NULL,
  startedAt    INTEGER NOT NULL,
  endedAt      INTEGER,
  status       TEXT NOT NULL DEFAULT 'running'
);

CREATE INDEX IF NOT EXISTS idx_runs_config_started ON runs(configId, startedAt);
CREATE INDEX IF NOT EXISTS idx_runs_session_started ON runs(sessionId, startedAt);

CREATE TABLE IF NOT EXISTS transcripts (
  id            INTEGER PRIMARY KEY,
  runId         INTEGER NOT NULL REFERENCES runs(runId) ON DELETE CASCADE,
  path          TEXT NOT NULL,
  ord           INTEGER NOT NULL,
  sourceFormat  TEXT NOT NULL DEFAULT 'claude-jsonl',
  sourceVersion TEXT,
  parserVersion INTEGER NOT NULL,
  ingestCursor  INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending',
  confidence    TEXT NOT NULL DEFAULT 'exact',
  UNIQUE(runId, path)
);

CREATE TABLE IF NOT EXISTS messages (
  id       INTEGER PRIMARY KEY,
  runId    INTEGER NOT NULL REFERENCES runs(runId) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  ts       INTEGER NOT NULL,
  role     TEXT NOT NULL,
  kind     TEXT NOT NULL,
  content  TEXT NOT NULL,
  toolName TEXT,
  toolMeta TEXT,
  -- LOG1: raw is never written (NULL from beta.39); the column stays so an older
  -- build opens a file this one made, and so old and new files share one schema.
  raw      TEXT,
  UNIQUE(runId, idx)
);

CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts
  USING fts5(content, content='messages', content_rowid='id');

CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.id, old.content);
END;

-- LOGS40: FTS follows the text only. A change of kind (the one-time build
-- reclassifies user rows) writes no FTS row. A file an earlier build made has
-- this trigger on any column; the open replaces it (openTranscriptsDb).
CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF content ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.id, old.content);
  INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
END;

${META_TABLE_DDL}
INSERT OR IGNORE INTO meta(key, value) VALUES ('schemaVersion', '1');

-- #480: durable session -> conversation map. One row per AICC sessionId,
-- upserted on every EXACT (authenticated) transcript bind, independent of the
-- runs/transcripts index (which cross-attributes conversations among cards
-- that share one repo folder). Keyed by sessionId so each card resolves to the
-- conversation the hook confirmed for IT, never a sibling's newest file.
-- Restore reads session-state.json; at the start (session:load) a Claude tab
-- takes its row instead only when the row is newer than that file's last
-- write (its resumeTargetsAt, or savedAt when an older version wrote it)
-- (or names the conversation that file saved the tab as bound to before its
-- transcript was written), names another conversation and its transcript is
-- there.
-- Save and close reads it for a tab with no live exact bind.
CREATE TABLE IF NOT EXISTS session_conversation (
  sessionId  TEXT PRIMARY KEY,
  uuid       TEXT NOT NULL,
  path       TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'exact',
  updatedAt  INTEGER NOT NULL
);

-- LOGS40: a conversation is a harness file and every run that wrote it, with
-- any file that carries on from it. The rows stay where they are (messages by
-- (runId, idx)); spans say which of them are the conversation's. lastTs and
-- firstTs are -1 while it has no shown row. machineId is NULL for this computer.
-- titleIsCustom: harnessTitle holds the harness's custom title (the user's own),
-- which an automatic one does not replace. joinChecked: the join rule has looked
-- at this file's first rows (it looks on each flush until it has fifty).
CREATE TABLE IF NOT EXISTS conversations (
  convId         INTEGER PRIMARY KEY,
  provider       TEXT NOT NULL,
  projectCwd     TEXT,
  projectKey     TEXT NOT NULL DEFAULT '',
  machineId      TEXT,
  name           TEXT,
  harnessTitle   TEXT,
  titleIsCustom  INTEGER NOT NULL DEFAULT 0,
  harnessSummary TEXT,
  firstPrompt    TEXT,
  anyPrompt      TEXT,
  firstTs        INTEGER NOT NULL DEFAULT -1,
  lastTs         INTEGER NOT NULL DEFAULT -1,
  nPrompt        INTEGER NOT NULL DEFAULT 0,
  nReply         INTEGER NOT NULL DEFAULT 0,
  nTool          INTEGER NOT NULL DEFAULT 0,
  lastRunId      INTEGER,
  joinChecked    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_conversations_last ON conversations(lastTs);
CREATE INDEX IF NOT EXISTS idx_conversations_project ON conversations(projectKey, lastTs);

CREATE TABLE IF NOT EXISTS conversation_files (
  fileKey TEXT PRIMARY KEY,
  convId  INTEGER NOT NULL REFERENCES conversations(convId) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conversation_files_conv ON conversation_files(convId);

-- WAIT42 PR 4: what a delete made while the one-time build still has runs to take in leaves for the build. A conversation is
-- deleted at once (its rows, spans and the conversation), but a later run on its file, or a file that carries it on, has no
-- span yet and would come back as a conversation of its own when the build reaches it. build_deleted_files names the files
-- of such a conversation; build_deleted_rows keeps the fingerprints of its rows (role and time, the hash of the text) for
-- the join rule's test. Both are read by the build only, and emptied when it is done. A delete after the build keeps nothing.
-- mark is the highest messages.id there was when the delete was made, once the delete's own rows were gone: the build takes
-- only the rows of such a file or carrier whose id is at or below it (the rows this PC had stored by then), and leaves the
-- rows stored later. An id is the place a row took in the order this PC stored the rows, so it follows no clock, and the
-- transcript's own timestamps (a remote machine's clock may be ahead or behind) are not read. A row of a file that has no
-- mark is taken (the delete wins). messages.id has no AUTOINCREMENT, so when rows are deleted later and they were the highest
-- ones (the build's own take of such a file, a second delete, Delete all, the clean-up), the next rows stored are given those ids
-- again: every mark is therefore lowered to the highest id left after each such delete, so a row stored after a delete is always
-- above the mark and a row that existed at the delete and is still there is always at or below it.
CREATE TABLE IF NOT EXISTS build_deleted_files (
  fileKey TEXT PRIMARY KEY,
  mark    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS build_deleted_rows (
  provider   TEXT NOT NULL,
  projectKey TEXT NOT NULL,
  rkey       TEXT NOT NULL,
  hash       TEXT NOT NULL,
  isText     INTEGER NOT NULL,
  mark       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_build_deleted_rows ON build_deleted_rows(provider, projectKey, rkey);

-- A span: rows fromIdx..toIdx of a run (toIdx NULL while the run is still
-- writing it), shown or a copy (shown 0). Every stored row of a run that has a
-- file lies in exactly one span. Shown spans never overlap in time, so a
-- conversation reads in (startTs, runId, idx) order.
CREATE TABLE IF NOT EXISTS conversation_spans (
  runId   INTEGER NOT NULL REFERENCES runs(runId) ON DELETE CASCADE,
  fromIdx INTEGER NOT NULL,
  toIdx   INTEGER,
  convId  INTEGER NOT NULL REFERENCES conversations(convId) ON DELETE CASCADE,
  shown   INTEGER NOT NULL,
  startTs INTEGER NOT NULL,
  PRIMARY KEY (runId, fromIdx)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_spans_conversation ON conversation_spans(convId, startTs, runId, fromIdx);
`

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** The index the outline reads its prompts through; a few thousand entries, made when the one-time build ends. */
const PROMPT_INDEX_SQL = `CREATE INDEX IF NOT EXISTS idx_messages_prompt ON messages(runId, idx, ts) WHERE role = 'user' AND kind = 'message'`

/** A stored row that is a tool call: the call itself, or a step of a subagent that names a tool (the same rule as isToolRow in
 *  shared/logs-plain.ts, which Chat's folds count by; a subagent's words are not a tool). */
const TOOL_ROW_SQL = `(m.kind = 'tool_call' OR (m.kind = 'sidechain' AND COALESCE(m.toolName, '') <> ''))`

/** The most runs a build step names when building them threw. */
const FAILED_RUNS_REPORTED = 5

interface PageRow {
  runId: number
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName: string | null
  toolMeta: string | null
  runStartedAt: number
  provider: string
}

interface StitchOptions {
  /**
   * If set, a relaunch divider is prepended BEFORE the first row, using the
   * provided ts value. Used when a page boundary coincides with a run boundary
   * (the first returned row belongs to a different run than the anchor).
   */
  leadingDivider?: { runId: number; ts: number; provider: string }
  /**
   * If set, a relaunch divider is appended AFTER the last row, using the
   * provided runId and ts. Used when the last returned row belongs to a
   * different run than the anchor (i.e. the anchor's run starts after the page).
   */
  trailingDivider?: { runId: number; ts: number; provider: string }
}

/** Insert synthesized relaunch rows at run boundaries inside an ASC page. */
function stitchRows(rows: PageRow[], opts: StitchOptions = {}): StitchedMessage[] {
  const out: StitchedMessage[] = []

  if (opts.leadingDivider && rows.length > 0) {
    out.push({
      runId: opts.leadingDivider.runId,
      idx: -1,
      ts: opts.leadingDivider.ts,
      role: 'system',
      kind: 'relaunch',
      content: '',
      toolName: null,
      toolMeta: null,
      provider: opts.leadingDivider.provider,
    })
  }

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (i > 0 && rows[i - 1].runId !== row.runId) {
      out.push({
        runId: row.runId,
        idx: -1,
        ts: row.runStartedAt,
        role: 'system',
        kind: 'relaunch',
        content: '',
        toolName: null,
        toolMeta: null,
        provider: row.provider,
      })
    }
    out.push({
      runId: row.runId,
      idx: row.idx,
      ts: row.ts,
      role: row.role,
      kind: row.kind,
      content: row.content,
      toolName: row.toolName,
      toolMeta: row.toolMeta,
      provider: row.provider,
    })
  }

  if (opts.trailingDivider && rows.length > 0) {
    out.push({
      runId: opts.trailingDivider.runId,
      idx: -1,
      ts: opts.trailingDivider.ts,
      role: 'system',
      kind: 'relaunch',
      content: '',
      toolName: null,
      toolMeta: null,
      provider: opts.trailingDivider.provider,
    })
  }

  return out
}

/**
 * Sanitize an FTS5 query: tokenize on whitespace and double-quote each token
 * (embedded `"` → `""`) so operator words (AND/OR/NOT) and syntax characters
 * always match literally. Mirrors log-db.ts's search() sanitizer.
 */
function sanitizeFtsQuery(query: string): string {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => `"${tok.replace(/"/g, '""')}"`)
    .join(' ')
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Open (or create) a transcripts database at the given path.
 * Pass ':memory:' for an in-memory database (tests, ephemeral use).
 */
export function openTranscriptsDb(dbPath: string): TranscriptsDb {
  const sqlite = new Database(dbPath)

  // Apply PRAGMAs and create schema. exec() runs multiple semicolon-separated
  // statements so we can do this in one shot. (A new file's auto_vacuum mode is
  // named by the schema's first line, before any table exists.)
  sqlite.exec(DDL)

  // LOG1: a file with no clean-up marker was made by an earlier build (or is
  // new): mark the one-time clean-up pending, the cursor just above its newest
  // row. LOGS40: read after the schema, from the marker itself (the rail table
  // it used to key on is gone), so the same files are marked and a file marked
  // done stays done. A crash before the mark leaves the schema as it is, and the
  // next open marks it.
  const markCleanupPending = sqlite.transaction(() => {
    const top = (sqlite.prepare('SELECT MAX(id) AS top FROM messages').get() as { top: number | null }).top
    const put = sqlite.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)')
    put.run('cleanup', 'pending')
    put.run('cleanupCursor', String((top ?? 0) + 1))
  })
  if ((sqlite.prepare("SELECT value FROM meta WHERE key = 'cleanup'").get() as { value: string } | undefined) === undefined) markCleanupPending()
  // LOGS40: what beta.39 kept for the timeline rail is gone with the rail.
  sqlite.exec('DROP TRIGGER IF EXISTS messages_rail; DROP TABLE IF EXISTS rail_buckets;')
  // LOGS40: a file an earlier build made fires FTS on a change of any column;
  // it follows the text only (a change of kind writes no FTS row).
  const auSql = (sqlite.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'messages_au'").get() as { sql: string } | undefined)?.sql
  if (auSql !== undefined && !/UPDATE OF content/i.test(auSql)) {
    sqlite.exec(`DROP TRIGGER messages_au;
      CREATE TRIGGER messages_au AFTER UPDATE OF content ON messages BEGIN
        INSERT INTO messages_fts(messages_fts, rowid, content) VALUES('delete', old.id, old.content);
        INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
      END;`)
  }
  // P3.12 round 1: a Codex rollout's file identity, on a database made before it.
  const transcriptCols = new Set((sqlite.prepare('PRAGMA table_info(transcripts)').all() as Array<{ name: string }>).map((c) => c.name))
  if (!transcriptCols.has('sourceIdentity')) sqlite.exec('ALTER TABLE transcripts ADD COLUMN sourceIdentity TEXT')
  // P3.12: the digest of what a Codex tail read, stored with its cursor.
  if (!transcriptCols.has('readDigest')) sqlite.exec('ALTER TABLE transcripts ADD COLUMN readDigest TEXT')
  // LOGS40: a conversations table made before the first prompt of any length was kept.
  const conversationCols = new Set((sqlite.prepare('PRAGMA table_info(conversations)').all() as Array<{ name: string }>).map((c) => c.name))
  if (!conversationCols.has('anyPrompt')) sqlite.exec('ALTER TABLE conversations ADD COLUMN anyPrompt TEXT')
  // LOGS40: a runs table made before Index subagents: NULL = on (every run before the choice), 0 = off.
  const runCols = new Set((sqlite.prepare('PRAGMA table_info(runs)').all() as Array<{ name: string }>).map((c) => c.name))
  if (!runCols.has('subagents')) sqlite.exec('ALTER TABLE runs ADD COLUMN subagents INTEGER')
  // 2.1.3-beta.44: the machine a run's conversation is held on; NULL = this computer (every run before).
  if (!runCols.has('machineId')) sqlite.exec('ALTER TABLE runs ADD COLUMN machineId TEXT')
  // WAIT42 PR 4: what a delete made while the list builds keeps for the build had no mark in the first build that kept it. A
  // record with none is taken whole (the delete wins): its mark is the largest number, which every message id is at or below.
  for (const table of ['build_deleted_files', 'build_deleted_rows']) {
    const cols = new Set((sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name))
    if (!cols.has('mark')) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN mark INTEGER NOT NULL DEFAULT ${Number.MAX_SAFE_INTEGER}`)
  }

  // ---------------------------------------------------------------------------
  // Prepared statements (prepared once; reused across calls for performance)
  // ---------------------------------------------------------------------------

  // ---- runs ----
  const stmtInsertRun: Statement = sqlite.prepare(`
    INSERT INTO runs (sessionId, configId, configLabel, projectCwd, accountEmail, profileId, provider, startedAt, subagents, machineId)
    VALUES (@sessionId, @configId, @configLabel, @projectCwd, @accountEmail, @profileId, @provider, @startedAt, @subagents, @machineId)
  `)

  // "Latest open run" = max(startedAt) tie-broken by runId among status='running'.
  const latestOpenRunSubquery = `(
    SELECT runId FROM runs
    WHERE sessionId = @sessionId AND status = 'running'
    ORDER BY startedAt DESC, runId DESC LIMIT 1
  )`

  const stmtCloseRun: Statement = sqlite.prepare(`
    UPDATE runs SET endedAt = @endedAt, status = @status
    WHERE runId = ${latestOpenRunSubquery}
  `)

  const stmtSetRunAccount: Statement = sqlite.prepare(`
    UPDATE runs SET accountEmail = @accountEmail
    WHERE runId = ${latestOpenRunSubquery}
  `)

  const stmtRenameRun: Statement = sqlite.prepare(`
    UPDATE runs SET configLabel = @configLabel
    WHERE runId = ${latestOpenRunSubquery}
  `)

  const stmtGetRunStartedAt: Statement = sqlite.prepare(`SELECT startedAt, provider FROM runs WHERE runId = ?`)

  // Single-statement dangling-run closure: endedAt = last message ts, falling
  // back to startedAt for runs that never produced a message.
  const stmtCloseDangling: Statement = sqlite.prepare(`
    UPDATE runs SET status = 'crashed',
      endedAt = COALESCE((SELECT MAX(ts) FROM messages WHERE messages.runId = runs.runId), startedAt)
    WHERE status = 'running'
  `)

  // Re-open a dangling run that turned out to have a live (resumable) transcript.
  const stmtReopenRun: Statement = sqlite.prepare(
    `UPDATE runs SET status = 'running', endedAt = NULL WHERE runId = ?`,
  )

  // Latest open run id for a session (run-start uses this to retire a prior
  // un-closed run; identical ordering to latestOpenRunSubquery).
  const stmtGetOpenRunId: Statement = sqlite.prepare(`
    SELECT runId FROM runs WHERE sessionId = ? AND status = 'running'
    ORDER BY startedAt DESC, runId DESC LIMIT 1
  `)
  // All currently open run ids (clean-shutdown finalization).
  const stmtListOpenRunIds: Statement = sqlite.prepare(`SELECT runId FROM runs WHERE status = 'running'`)
  const stmtCloseRunById: Statement = sqlite.prepare(
    `UPDATE runs SET endedAt = @endedAt, status = @status WHERE runId = @runId`,
  )

  const stmtGetRunScope: Statement = sqlite.prepare(`SELECT sessionId, configId, subagents FROM runs WHERE runId = ?`)

  const stmtLastMessageTs: Statement = sqlite.prepare(`SELECT MAX(ts) AS t FROM messages WHERE runId = ?`)

  // ---- transcripts ----
  const stmtGetTranscriptByRunPath: Statement = sqlite.prepare(
    `SELECT id, ord, sourceFormat, status, sourceIdentity, readDigest FROM transcripts WHERE runId = ? AND path = ?`,
  )
  const stmtRebindTranscript: Statement = sqlite.prepare(`
    UPDATE transcripts
    SET confidence = @confidence, sourceVersion = @sourceVersion, parserVersion = @parserVersion
    WHERE id = @id
  `)
  // P3.12 round 1: a Codex binding learns its file identity; another file at
  // the same path is read from its start.
  const stmtSetIdentity: Statement = sqlite.prepare(`UPDATE transcripts SET sourceIdentity = @identity WHERE id = @id`)
  const stmtResetIdentity: Statement = sqlite.prepare(`UPDATE transcripts SET sourceIdentity = @identity, ingestCursor = 0, readDigest = NULL WHERE id = @id`)
  // P3.12 round 2 (W8): the same session's earlier runs only, the latest first.
  // P3.16 (M1): of the binding's own format (Claude's or Codex's).
  const stmtPriorBindings: Statement = sqlite.prepare(`
    SELECT t.id AS transcriptId, t.path AS path, t.ingestCursor AS ingestCursor, t.sourceIdentity AS sourceIdentity, r.startedAt AS runStartedAt, t.readDigest AS readDigest
    FROM transcripts t JOIN runs r ON r.runId = t.runId
    WHERE t.sourceFormat = @format AND t.runId < @runId AND r.sessionId = @sessionId
      AND length(t.path) > @n AND substr(t.path, -@n) = @name
    ORDER BY t.runId DESC, t.ingestCursor DESC
  `)
  const stmtNextOrd: Statement = sqlite.prepare(
    `SELECT COALESCE(MAX(ord) + 1, 0) AS nextOrd FROM transcripts WHERE runId = ?`,
  )
  const stmtInsertTranscript: Statement = sqlite.prepare(`
    INSERT INTO transcripts (runId, path, ord, sourceFormat, sourceVersion, parserVersion, confidence, sourceIdentity)
    VALUES (@runId, @path, @ord, @sourceFormat, @sourceVersion, @parserVersion, @confidence, @sourceIdentity)
  `)
  const stmtSetTranscriptStatus: Statement = sqlite.prepare(
    `UPDATE transcripts SET status = @status WHERE id = @id`,
  )
  const stmtAdvanceCursor: Statement = sqlite.prepare(
    `UPDATE transcripts SET ingestCursor = @cursor WHERE id = @id`,
  )
  const stmtAdvanceCursorDigest: Statement = sqlite.prepare(
    `UPDATE transcripts SET ingestCursor = @cursor, readDigest = @digest WHERE id = @id`,
  )
  const stmtListResumable: Statement = sqlite.prepare(`
    SELECT id AS transcriptId, runId, path, ingestCursor, parserVersion, sourceFormat, sourceIdentity, readDigest
    FROM transcripts WHERE status = 'tailing' ORDER BY id
  `)

  const stmtGetCursor: Statement = sqlite.prepare(`SELECT ingestCursor FROM transcripts WHERE id = ?`)

  const runBindTranscript = sqlite.transaction(
    (
      runId: number,
      path: string,
      opts: { confidence: 'exact' | 'heuristic'; sourceVersion?: string; parserVersion: number; sourceFormat?: TranscriptSourceFormat; sourceIdentity?: string },
    ): { transcriptId: number; ord: number; isNew: boolean; cursor: number; sourceFormat: string; status: string; identityChanged: boolean; readDigest: string | null } => {
      const existing = stmtGetTranscriptByRunPath.get(runId, path) as { id: number; ord: number; sourceFormat: string; status: string; sourceIdentity: string | null; readDigest: string | null } | undefined
      if (existing) {
        stmtRebindTranscript.run({
          id: existing.id,
          confidence: opts.confidence,
          sourceVersion: opts.sourceVersion ?? null,
          parserVersion: opts.parserVersion,
        })
        let identityChanged = false
        if (opts.sourceIdentity && existing.sourceIdentity && existing.sourceIdentity !== opts.sourceIdentity) {
          stmtResetIdentity.run({ id: existing.id, identity: opts.sourceIdentity })
          identityChanged = true
        } else if (opts.sourceIdentity && !existing.sourceIdentity) {
          stmtSetIdentity.run({ id: existing.id, identity: opts.sourceIdentity })
        }
        const { ingestCursor } = stmtGetCursor.get(existing.id) as { ingestCursor: number }
        return { transcriptId: existing.id, ord: existing.ord, isNew: false, cursor: ingestCursor, sourceFormat: existing.sourceFormat, status: existing.status, identityChanged, readDigest: identityChanged ? null : existing.readDigest ?? null }
      }
      const { nextOrd } = stmtNextOrd.get(runId) as { nextOrd: number }
      const sourceFormat: TranscriptSourceFormat = opts.sourceFormat ?? 'claude-jsonl'
      const info = stmtInsertTranscript.run({
        runId,
        path,
        ord: nextOrd,
        sourceFormat,
        sourceVersion: opts.sourceVersion ?? null,
        parserVersion: opts.parserVersion,
        confidence: opts.confidence,
        sourceIdentity: opts.sourceIdentity ?? null,
      })
      return { transcriptId: Number(info.lastInsertRowid), ord: nextOrd, isNew: true, cursor: 0, sourceFormat, status: 'pending', identityChanged: false, readDigest: null }
    },
  )

  // ---- messages ----
  const stmtInsertMessage: Statement = sqlite.prepare(`
    INSERT INTO messages (runId, idx, ts, role, kind, content, toolName, toolMeta)
    VALUES (@runId, @idx, @ts, @role, @kind, @content, @toolName, @toolMeta)
  `)

  const insertMessageRow = (runId: number, m: NewMessage): void => {
    stmtInsertMessage.run({
      runId,
      idx: m.idx,
      ts: m.ts,
      role: m.role,
      kind: m.kind,
      content: m.content,
      toolName: m.toolName ?? null,
      toolMeta: m.toolMeta ?? null,
    })
  }

  const runAppendMessages = sqlite.transaction((runId: number, msgs: NewMessage[]) => {
    for (const m of msgs) insertMessageRow(runId, m)
  })

  // The tail loop's combined write: rows + cursor in ONE transaction so a crash
  // window between "messages stored" and "cursor advanced" cannot exist.
  const runAppendBatchWithCursor = sqlite.transaction(
    (runId: number, transcriptId: number, msgs: NewMessage[], newCursor: number, readDigest?: string | null, upkeep?: LiveUpkeep): { conversationId: number | null; mergedFrom: number | null } => {
      for (const m of msgs) insertMessageRow(runId, m)
      if (readDigest === undefined) stmtAdvanceCursor.run({ id: transcriptId, cursor: newCursor })
      else stmtAdvanceCursorDigest.run({ id: transcriptId, cursor: newCursor, digest: readDigest })
      // LOGS40: the conversation model follows, in the same transaction: a crash
      // leaves the rows, the cursor and the model all as they were, or all moved.
      return upkeep ? runLiveUpkeep(runId, msgs, upkeep) : { conversationId: null, mergedFrom: null }
    },
  )

  const stmtNextIdx: Statement = sqlite.prepare(
    `SELECT COALESCE(MAX(idx) + 1, 0) AS nextIdx FROM messages WHERE runId = ?`,
  )

  // ---- paging (stitched order = runs by (startedAt, runId), messages by idx) ----
  const pageSelect = `
    SELECT m.runId AS runId, m.idx AS idx, m.ts AS ts, m.role AS role, m.kind AS kind,
           m.content AS content, m.toolName AS toolName, m.toolMeta AS toolMeta,
           r.startedAt AS runStartedAt, r.provider AS provider
    FROM messages m JOIN runs r ON r.runId = m.runId
  `
  // LOG1: a stored row of kind 'unknown' (one an older build wrote: empty
  // content, the record's line in raw) is never part of a page, so a page holds
  // the real rows it was asked for even where the one-time clean-up has not
  // reached yet.
  const realRow = `m.kind <> 'unknown'`
  interface PageParams { scope: number; aKey: number; aRunId: number; aIdx: number; limit: number }
  /** How a conversation reads a page: from its tail, before an anchor (nearest first, the caller reverses) and after one (ascending). */
  interface PageStmts {
    tail: (p: { scope: number; limit: number }) => PageRow[]
    head: (p: { scope: number; limit: number }) => PageRow[]
    older: (p: PageParams) => PageRow[]
    newer: (p: PageParams) => PageRow[]
  }

  // A conversation reads through its shown spans, in (startTs, runId, idx) order;
  // where a row stands is the start of the span it is in. A page walks the spans
  // from the end it starts at and reads each one's rows by (runId, idx) with a LIMIT,
  // so what it costs follows the page and not the length of the conversation (one
  // statement over all the spans had to sort every row of them).
  const stmtShownSpansAsc: Statement = sqlite.prepare(
    'SELECT runId, fromIdx, toIdx, startTs FROM conversation_spans WHERE convId = ? AND shown = 1 ORDER BY startTs, runId, fromIdx',
  )
  const spanRowsSql = (dir: 'ASC' | 'DESC'): string =>
    `${pageSelect} WHERE m.runId = @runId AND m.idx >= @lo AND m.idx <= @hi AND ${realRow} ORDER BY m.idx ${dir} LIMIT @limit`
  const stmtSpanRowsAsc: Statement = sqlite.prepare(spanRowsSql('ASC'))
  const stmtSpanRowsDesc: Statement = sqlite.prepare(spanRowsSql('DESC'))
  interface ShownSpan { runId: number; fromIdx: number; toIdx: number | null; startTs: number }
  /** -1: the span starts before the anchor's span; 0: the same (startTs, runId); 1: after. */
  const spanVsAnchor = (s: ShownSpan, p: PageParams): number =>
    s.startTs !== p.aKey ? (s.startTs < p.aKey ? -1 : 1) : s.runId !== p.aRunId ? (s.runId < p.aRunId ? -1 : 1) : 0
  const walkSpans = (convId: number, p: { limit: number }, fromEnd: boolean, range: (s: ShownSpan) => { lo: number; hi: number } | null): PageRow[] => {
    const spans = stmtShownSpansAsc.all(convId) as ShownSpan[]
    const out: PageRow[] = []
    for (let n = 0; n < spans.length && out.length < p.limit; n++) {
      const s = spans[fromEnd ? spans.length - 1 - n : n]
      const r = range(s)
      if (r === null || r.hi < r.lo) continue
      const rows = (fromEnd ? stmtSpanRowsDesc : stmtSpanRowsAsc).all({ runId: s.runId, lo: r.lo, hi: r.hi, limit: p.limit - out.length }) as PageRow[]
      // A divider between two runs stands where the stretch that is shown starts (that is when the conversation was taken
      // up again), not where the run started: a run that read the file again before it went on started long before.
      for (const row of rows) {
        if (s.startTs >= 0) row.runStartedAt = s.startTs
        out.push(row)
      }
    }
    return out
  }
  const spanTop = (s: ShownSpan): number => s.toIdx ?? Number.MAX_SAFE_INTEGER
  const conversationPage: PageStmts = {
    tail: (p) => walkSpans(p.scope, p, true, (s) => ({ lo: s.fromIdx, hi: spanTop(s) })),
    head: (p) => walkSpans(p.scope, p, false, (s) => ({ lo: s.fromIdx, hi: spanTop(s) })),
    older: (p) => walkSpans(p.scope, p, true, (s) => {
      const v = spanVsAnchor(s, p)
      return v > 0 ? null : { lo: s.fromIdx, hi: v === 0 ? Math.min(spanTop(s), p.aIdx - 1) : spanTop(s) }
    }),
    newer: (p) => walkSpans(p.scope, p, false, (s) => {
      const v = spanVsAnchor(s, p)
      return v < 0 ? null : { lo: v === 0 ? Math.max(s.fromIdx, p.aIdx + 1) : s.fromIdx, hi: spanTop(s) }
    }),
  }
  const stmtAnchorSpan: Statement = sqlite.prepare(`
    SELECT startTs FROM conversation_spans
    WHERE convId = @convId AND runId = @runId AND shown = 1 AND fromIdx <= @idx
    ORDER BY fromIdx DESC LIMIT 1
  `)
  // A divider (idx -1) stands at the start of the run's first shown span.
  const stmtFirstSpanOfRun: Statement = sqlite.prepare(
    'SELECT startTs FROM conversation_spans WHERE convId = ? AND runId = ? AND shown = 1 ORDER BY fromIdx LIMIT 1',
  )
  // A row inside a replayed stretch (a copy) of a run that has no shown span before it stands where the run's
  // next shown span starts: the row before the first one that is shown, asked "newer", reads that row.
  const stmtNextShownSpan: Statement = sqlite.prepare(
    'SELECT startTs FROM conversation_spans WHERE convId = @convId AND runId = @runId AND shown = 1 AND fromIdx > @idx ORDER BY fromIdx LIMIT 1',
  )

  /** One page, from the tail or from an anchor pair; `keyOf` is where the anchor stands in the scope's order. */
  const readPage = (
    stmts: PageStmts,
    scope: number,
    keyOf: (runId: number, idx: number) => number | null,
    page: { anchor: 'tail' | 'head' | { runId: number; idx: number }; dir: 'older' | 'newer'; limit: number },
  ): StitchedMessage[] => {
    let rows: PageRow[]
    if (page.anchor === 'head') {
      // Nothing exists before the head: the first rows are read as the first "newer" page.
      if (page.dir === 'older') return []
      return stitchRows(stmts.head({ scope, limit: page.limit }))
    }
    if (page.anchor === 'tail') {
      // Nothing exists after the tail.
      if (page.dir === 'newer') return []
      rows = stmts.tail({ scope, limit: page.limit })
      rows.reverse()
      return stitchRows(rows)
    }

    const anchorRun = stmtGetRunStartedAt.get(page.anchor.runId) as { startedAt: number; provider: string } | undefined
    if (!anchorRun) return []
    const aKey = keyOf(page.anchor.runId, page.anchor.idx)
    if (aKey === null) return []
    const params: PageParams = { scope, aKey, aRunId: page.anchor.runId, aIdx: page.anchor.idx, limit: page.limit }

    const stitchOpts: StitchOptions = {}

    if (page.dir === 'older') {
      rows = stmts.older(params)
      rows.reverse()
      // Page-seam: if the last row belongs to a DIFFERENT run than the anchor
      // and the anchor is not itself a divider (idx === -1), synthesize a
      // trailing divider so consumers concatenating pages see the boundary.
      if (rows.length > 0 && rows[rows.length - 1].runId !== page.anchor.runId && page.anchor.idx !== -1) {
        // dated by the stretch the anchor is in (aKey is where it stands in the scope's order), as the divider of a tail read is
        stitchOpts.trailingDivider = { runId: page.anchor.runId, ts: aKey >= 0 ? aKey : anchorRun.startedAt, provider: anchorRun.provider }
      }
    } else {
      rows = stmts.newer(params)
      // Page-seam: if the first row belongs to a DIFFERENT run than the anchor,
      // synthesize a leading divider before the first row.
      if (rows.length > 0 && rows[0].runId !== page.anchor.runId) {
        stitchOpts.leadingDivider = { runId: rows[0].runId, ts: rows[0].runStartedAt, provider: rows[0].provider }
      }
    }

    return stitchRows(rows, stitchOpts)
  }
  // ---- session activity (Memory page: recent sessions per project) ----
  // Grouped per sessionId; lastActive = MAX(COALESCE(endedAt, startedAt));
  // projectCwd comes from the session's LATEST run (explicit subquery — no bare
  // column beside MAX).
  const stmtSessionActivity: Statement = sqlite.prepare(`
    WITH grouped AS (
      SELECT sessionId, MAX(COALESCE(endedAt, startedAt)) AS lastActive
      FROM runs GROUP BY sessionId
    )
    SELECT g.sessionId AS sessionId, g.lastActive AS lastActive, lr.projectCwd AS projectCwd, lr.provider AS provider
    FROM grouped g
    JOIN runs lr ON lr.runId = (
      SELECT runId FROM runs WHERE sessionId = g.sessionId ORDER BY startedAt DESC, runId DESC LIMIT 1
    )
    ORDER BY g.lastActive DESC
  `)

  // ---- ingest stats ----
  const stmtLatestOpenRun: Statement = sqlite.prepare(`
    SELECT runId FROM runs WHERE sessionId = ? AND status = 'running'
    ORDER BY startedAt DESC, runId DESC LIMIT 1
  `)
  const stmtLatestRun: Statement = sqlite.prepare(`
    SELECT runId FROM runs WHERE sessionId = ?
    ORDER BY startedAt DESC, runId DESC LIMIT 1
  `)
  const stmtTranscriptsForRun: Statement = sqlite.prepare(
    `SELECT path, status, ord FROM transcripts WHERE runId = ? ORDER BY ord`,
  )
  const stmtCountMessagesForRun: Statement = sqlite.prepare(
    `SELECT COUNT(*) AS c FROM messages WHERE runId = ?`,
  )
  // #480: durable session -> conversation map.
  const stmtUpsertSessionConversation: Statement = sqlite.prepare(`
    INSERT INTO session_conversation(sessionId, uuid, path, confidence, updatedAt)
    VALUES (@sessionId, @uuid, @path, 'exact', @updatedAt)
    ON CONFLICT(sessionId) DO UPDATE SET
      uuid = excluded.uuid, path = excluded.path,
      confidence = excluded.confidence, updatedAt = excluded.updatedAt
  `)
  // #480 (adversarial round 1): a conversation uuid must map to at most ONE
  // durable session, or two cards could both `--resume <uuid>` after an app
  // restart (the in-memory ownership guard is empty at boot). A new owner for a
  // uuid evicts every other session's durable row for it — last-writer-wins on
  // uuid — so a legitimate handoff transfers ownership instead of accumulating.
  const stmtEvictOtherOwnersOfUuid: Statement = sqlite.prepare(
    `DELETE FROM session_conversation WHERE uuid = @uuid AND sessionId <> @sessionId`,
  )
  const runUpsertSessionConversation = sqlite.transaction(
    (row: { sessionId: string; uuid: string; path: string; updatedAt: number }) => {
      stmtEvictOtherOwnersOfUuid.run(row)
      stmtUpsertSessionConversation.run(row)
    },
  )
  const stmtGetSessionConversation: Statement = sqlite.prepare(
    `SELECT uuid, path, updatedAt FROM session_conversation WHERE sessionId = ?`,
  )

  // ---- LOG1: the one-time clean-up ----
  const stmtMetaGet: Statement = sqlite.prepare('SELECT value FROM meta WHERE key = ?')
  const stmtMetaSet: Statement = sqlite.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)')
  const metaValue = (key: string): string | undefined => (stmtMetaGet.get(key) as { value: string } | undefined)?.value
  // The fixed predicate: kind unknown, nothing in content, no tool fields.
  const stmtCleanupDelete: Statement = sqlite.prepare(`
    DELETE FROM messages
    WHERE id >= @lo AND id < @hi
      AND kind = 'unknown' AND content = '' AND toolName IS NULL AND toolMeta IS NULL
  `)
  const runCleanupStep = sqlite.transaction((maxIds: number): CleanupStepResult => {
    const hi = Number(metaValue('cleanupCursor') ?? 0)
    const lo = Math.max(0, hi - Math.max(1, Math.floor(maxIds)))
    const removed = Number(stmtCleanupDelete.run({ lo, hi }).changes)
    // WAIT42 PR 4: rows that went may have been the highest ids, which the next rows stored are given again (clampKeptMarks, below)
    if (removed > 0) clampKeptMarks()
    stmtMetaSet.run('cleanupCursor', String(lo))
    if (lo > 0) return { state: 'pending', removed }
    stmtMetaSet.run('cleanup', 'vacuum')
    return { state: 'vacuum', removed }
  })
  /** The logical size, free pages and page size: pages x page size is the file. */
  const fileShape = (): { bytes: number; keptBytes: number } => {
    const pageSize = Number(sqlite.pragma('page_size', { simple: true }))
    const pages = Number(sqlite.pragma('page_count', { simple: true }))
    const free = Number(sqlite.pragma('freelist_count', { simple: true }))
    return { bytes: pages * pageSize, keptBytes: (pages - free) * pageSize }
  }

  // ---------------------------------------------------------------------------
  // LOGS40: the conversation model (rules in conversations.ts)
  // ---------------------------------------------------------------------------

  interface ConvRow {
    convId: number
    provider: string
    projectKey: string
    name: string | null
    harnessTitle: string | null
    titleIsCustom: number
    harnessSummary: string | null
    firstPrompt: string | null
    anyPrompt: string | null
    firstTs: number
    lastTs: number
    nPrompt: number
    nReply: number
    nTool: number
    lastRunId: number | null
    joinChecked: number
  }
  interface SpanRow { runId: number; fromIdx: number; toIdx: number | null; convId: number; shown: number; startTs: number }
  /** The span a run is writing now. */
  interface SpanState { runId: number; fromIdx: number; shown: number; startTs: number }
  /** A stored row as the placement reads it; `content` only for a user row. */
  interface PlaceRow { id?: number; idx: number; ts: number; role: string; kind: string; content?: string | null; toolName?: string | null }

  const stmtConvGet: Statement = sqlite.prepare('SELECT * FROM conversations WHERE convId = ?')
  const stmtConvInsert: Statement = sqlite.prepare(
    'INSERT INTO conversations (provider, projectCwd, projectKey, lastRunId, machineId) VALUES (@provider, @projectCwd, @projectKey, @lastRunId, @machineId)',
  )
  const stmtConvByFile: Statement = sqlite.prepare('SELECT convId FROM conversation_files WHERE fileKey = ?')
  const stmtFileInsert: Statement = sqlite.prepare('INSERT OR IGNORE INTO conversation_files (fileKey, convId) VALUES (?, ?)')
  const stmtFilesMove: Statement = sqlite.prepare('UPDATE OR IGNORE conversation_files SET convId = @into WHERE convId = @from')
  const stmtSpanInsert: Statement = sqlite.prepare(
    'INSERT INTO conversation_spans (runId, fromIdx, toIdx, convId, shown, startTs) VALUES (@runId, @fromIdx, @toIdx, @convId, @shown, @startTs)',
  )
  const stmtSpanClose: Statement = sqlite.prepare('UPDATE conversation_spans SET toIdx = @toIdx WHERE runId = @runId AND fromIdx = @fromIdx')
  const stmtSpanShow: Statement = sqlite.prepare('UPDATE conversation_spans SET shown = 1, startTs = @startTs WHERE runId = @runId AND fromIdx = @fromIdx')
  const stmtSpanHide: Statement = sqlite.prepare('UPDATE conversation_spans SET shown = 0 WHERE runId = @runId AND fromIdx = @fromIdx')
  const stmtSpanStart: Statement = sqlite.prepare('UPDATE conversation_spans SET startTs = @startTs WHERE runId = @runId AND fromIdx = @fromIdx')
  const stmtSpansOf: Statement = sqlite.prepare(
    'SELECT runId, fromIdx, toIdx, convId, shown, startTs FROM conversation_spans WHERE convId = ? ORDER BY startTs, runId, fromIdx',
  )
  const stmtSpansMove: Statement = sqlite.prepare('UPDATE conversation_spans SET convId = @into WHERE convId = @from')
  const stmtConvDelete: Statement = sqlite.prepare('DELETE FROM conversations WHERE convId = ?')
  const stmtConvStats: Statement = sqlite.prepare(`
    UPDATE conversations SET firstTs = @firstTs, lastTs = @lastTs, nPrompt = @nPrompt, nReply = @nReply, nTool = @nTool,
      firstPrompt = @firstPrompt, anyPrompt = @anyPrompt, lastRunId = @lastRunId WHERE convId = @convId
  `)
  const stmtConvFacts: Statement = sqlite.prepare(`
    UPDATE conversations SET name = @name, harnessTitle = @harnessTitle, titleIsCustom = @titleIsCustom, harnessSummary = @harnessSummary
    WHERE convId = @convId
  `)
  const stmtMaxIdx: Statement = sqlite.prepare('SELECT MAX(idx) AS m FROM messages WHERE runId = ?')
  const stmtSpanRowTimes: Statement = sqlite.prepare('SELECT idx, ts FROM messages WHERE runId = ? AND idx >= ? AND idx <= ? AND kind <> \'unknown\' AND NOT (role = \'system\' AND kind = \'clear\') ORDER BY idx')

  const configSafeKey = (cwd: string | undefined | null): string => {
    if (!cwd) return ''
    try {
      return normaliseFolder(cwd)
    } catch {
      return ''
    }
  }

  /**
   * Put the stored rows `rows` (ascending idx, all of one stretch of one file)
   * into conversation `convId`, where `span` is the span the stretch starts in:
   * shown 0 while the conversation already has rows (the stretch may begin with
   * a replay), shown 1 for the first. The copy rule (conversations.ts) is read row
   * by row: a row at or before the conversation's last time is a copy when the
   * stretch has not yet written a shown row (a replay, or a run beside another on
   * the same file) and is shown otherwise; a change from one to the other closes
   * the span and opens the next, so the shown spans stay in time order and no row
   * is in two. A divider takes no time and stays in the span it is in. The counts
   * and times follow the shown rows. Returns the span the last row is in. Runs
   * inside the caller's transaction.
   */
  const placeRows = (convId: number, span: SpanState, rows: PlaceRow[]): SpanState => {
    if (rows.length === 0) return span
    const conv = stmtConvGet.get(convId) as ConvRow
    let { firstTs, lastTs, nPrompt, nReply, nTool, firstPrompt, anyPrompt } = conv
    // the run that wrote the last shown row: a stretch of any other run is read strictly
    let owner = conv.lastRunId
    let cur = span
    /** The stretch goes on from row `r` in a span of its own: shown or a copy. */
    const turn = (r: PlaceRow, shown: number): void => {
      const startTs = shown === 1 ? r.ts : lastTs
      if (r.idx <= cur.fromIdx) {
        // the span has no row before this one: it is turned over, not split
        if (shown === 1) stmtSpanShow.run({ runId: cur.runId, fromIdx: cur.fromIdx, startTs })
        else stmtSpanHide.run({ runId: cur.runId, fromIdx: cur.fromIdx })
        cur = { runId: cur.runId, fromIdx: cur.fromIdx, shown, startTs }
        return
      }
      stmtSpanClose.run({ runId: cur.runId, fromIdx: cur.fromIdx, toIdx: r.idx - 1 })
      stmtSpanInsert.run({ runId: cur.runId, fromIdx: r.idx, toIdx: null, convId, shown, startTs })
      cur = { runId: cur.runId, fromIdx: r.idx, shown, startTs }
    }
    for (const r of rows) {
      if (isClearRow(r)) continue
      const strict = cur.shown === 0 || (owner !== null && owner !== cur.runId && lastTs >= 0)
      if (strict && r.ts <= lastTs) {
        if (cur.shown === 1) turn(r, 0)
        continue
      }
      if (strict) turn(r, 1)
      else if (cur.startTs < 0) {
        stmtSpanStart.run({ runId: cur.runId, fromIdx: cur.fromIdx, startTs: r.ts })
        cur = { ...cur, startTs: r.ts }
      }
      owner = cur.runId
      if (firstTs < 0 || r.ts < firstTs) firstTs = r.ts
      if (r.ts > lastTs) lastTs = r.ts
      if (r.role === 'user' && r.kind === 'message') {
        nPrompt++
        if (typeof r.content === 'string') {
          if (anyPrompt === null && r.content.trim() !== '') anyPrompt = labelText(r.content)
          if (firstPrompt === null && isNamingPrompt(r.content)) firstPrompt = labelText(r.content)
        }
      } else if (r.role === 'assistant' && r.kind === 'message') nReply++
      else if (isToolRow({ kind: r.kind, toolName: r.toolName ?? null })) nTool++
    }
    stmtConvStats.run({ convId, firstTs, lastTs, nPrompt, nReply, nTool, firstPrompt, anyPrompt, lastRunId: owner })
    return cur
  }

  const stmtRecount: Statement = sqlite.prepare(`
    SELECT COALESCE(SUM(m.role = 'user' AND m.kind = 'message'), 0) AS nPrompt,
           COALESCE(SUM(m.role = 'assistant' AND m.kind = 'message'), 0) AS nReply,
           COALESCE(SUM(${TOOL_ROW_SQL}), 0) AS nTool,
           MIN(CASE WHEN m.role = 'system' AND m.kind = 'clear' THEN NULL ELSE m.ts END) AS firstTs,
           MAX(CASE WHEN m.role = 'system' AND m.kind = 'clear' THEN NULL ELSE m.ts END) AS lastTs
    FROM conversation_spans s
    JOIN messages m ON m.runId = s.runId AND m.idx >= s.fromIdx AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
    WHERE s.convId = ? AND s.shown = 1 AND m.kind <> 'unknown'
  `)
  const stmtRecountPrompts: Statement = sqlite.prepare(`
    SELECT m.content AS content
    FROM conversation_spans s
    JOIN messages m ON m.runId = s.runId AND m.idx >= s.fromIdx AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
    WHERE s.convId = ? AND s.shown = 1 AND m.role = 'user' AND m.kind = 'message'
    ORDER BY s.startTs, s.runId, m.idx
  `)
  const stmtLastShownRun: Statement = sqlite.prepare(
    'SELECT runId FROM conversation_spans WHERE convId = ? AND shown = 1 ORDER BY startTs DESC, runId DESC, fromIdx DESC LIMIT 1',
  )
  /** The counts, times, first prompt and last run of a conversation, from its shown spans. */
  const recountConversation = (convId: number): void => {
    const s = stmtRecount.get(convId) as { nPrompt: number; nReply: number; nTool: number; firstTs: number | null; lastTs: number | null }
    let firstPrompt: string | null = null
    let anyPrompt: string | null = null
    for (const p of stmtRecountPrompts.iterate(convId) as IterableIterator<{ content: string }>) {
      if (anyPrompt === null && p.content.trim() !== '') anyPrompt = labelText(p.content)
      if (isNamingPrompt(p.content)) { firstPrompt = labelText(p.content); break }
    }
    const last = stmtLastShownRun.get(convId) as { runId: number } | undefined
    const conv = stmtConvGet.get(convId) as ConvRow | undefined
    stmtConvStats.run({
      convId, firstTs: s.firstTs ?? -1, lastTs: s.lastTs ?? -1, nPrompt: s.nPrompt, nReply: s.nReply, nTool: s.nTool,
      firstPrompt, anyPrompt, lastRunId: last?.runId ?? conv?.lastRunId ?? null,
    })
  }

  // ---- the join rule: a new file's first rows found in another conversation ----
  const stmtJoinRows: Statement = sqlite.prepare(`
    SELECT m.ts AS ts, m.role AS role, m.kind AS kind, m.content AS content
    FROM conversation_spans s
    JOIN messages m ON m.runId = s.runId AND m.idx >= s.fromIdx AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
    WHERE s.convId = ? AND m.role <> 'system' AND m.kind <> 'unknown'
    ORDER BY s.startTs, s.runId, m.idx LIMIT ${JOIN_SCAN_ROWS}
  `)
  const stmtJoinCandidates: Statement = sqlite.prepare(`
    SELECT convId FROM conversations
    WHERE provider = @provider AND projectKey = @projectKey AND convId < @convId
      AND firstTs >= 0 AND lastTs >= @minTs AND firstTs <= @maxTs
    ORDER BY lastTs DESC, convId LIMIT 20
  `)
  const stmtShownSpans: Statement = sqlite.prepare(
    'SELECT runId, fromIdx, toIdx FROM conversation_spans WHERE convId = ? AND shown = 1 ORDER BY startTs, runId, fromIdx',
  )
  const stmtRowAtOrAfter: Statement = sqlite.prepare('SELECT idx, ts FROM messages WHERE runId = ? AND idx >= ? AND idx <= ? ORDER BY idx LIMIT 1')
  const stmtWindowRows: Statement = sqlite.prepare(`
    SELECT ts, role, kind, content FROM messages
    WHERE runId = @runId AND idx >= @lo AND idx <= @hi AND ts >= @minTs AND ts <= @maxTs AND kind <> 'unknown'
  `)
  /** The first idx in [from, to] whose time is at least `target`, or to + 1: a
   *  search over a run's rows, which a run writes in time order (rows that are
   *  not are met by the window kept around the answer). */
  const lowerBoundIdx = (runId: number, from: number, to: number, target: number): number => {
    let lo = from
    let hi = to + 1
    while (lo < hi) {
      const mid = lo + ((hi - lo) >> 1)
      const row = stmtRowAtOrAfter.get(runId, mid, to) as { idx: number; ts: number } | undefined
      if (!row) { hi = mid; continue }
      // `mid`, not row.idx: no row lies between them, and where the clean-up left a gap row.idx can be
      // `hi` itself, so the search would stay where it is for good.
      if (row.ts >= target) hi = mid
      else lo = row.idx + 1
    }
    return lo
  }
  /** How many rows either side of the search's answer are read, for a run that was not in time order. */
  const JOIN_WINDOW_MARGIN = 256
  const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

  /** The older conversation `convId` has to join, or null; and how many of its
   *  first rows the rule had to look at. A file with no project folder joins nothing. */
  const findJoin = (convId: number): { into: number | null; scanned: number } => {
    const conv = stmtConvGet.get(convId) as ConvRow | undefined
    if (!conv) return { into: null, scanned: 0 }
    const mine = stmtJoinRows.all(convId) as Array<{ ts: number; role: string; kind: string; content: string }>
    if (!conv.projectKey || mine.length < 3) return { into: null, scanned: mine.length }
    const want = new Map<string, Array<{ hash: string; isText: boolean; used: boolean }>>()
    let minTs = Infinity
    let maxTs = -Infinity
    for (const r of mine) {
      if (r.ts < minTs) minTs = r.ts
      if (r.ts > maxTs) maxTs = r.ts
      const k = rowKey(r.role, r.ts)
      const list = want.get(k) ?? []
      list.push({ hash: sha256(r.content ?? ''), isText: r.kind === 'message', used: false })
      want.set(k, list)
    }
    const candidates = stmtJoinCandidates.all({ provider: conv.provider, projectKey: conv.projectKey, convId, minTs, maxTs }) as Array<{ convId: number }>
    let best: { convId: number; matches: number } | null = null
    for (const cand of candidates) {
      const used = new Set<object>()
      const matches: Array<{ isText: boolean }> = []
      for (const sp of stmtShownSpans.all(cand.convId) as Array<{ runId: number; fromIdx: number; toIdx: number | null }>) {
        const to = sp.toIdx ?? (stmtMaxIdx.get(sp.runId) as { m: number | null }).m ?? -1
        if (to < sp.fromIdx) continue
        const lo = Math.max(sp.fromIdx, lowerBoundIdx(sp.runId, sp.fromIdx, to, minTs) - JOIN_WINDOW_MARGIN)
        const hi = Math.min(to, lowerBoundIdx(sp.runId, sp.fromIdx, to, maxTs + 1) + JOIN_WINDOW_MARGIN)
        if (hi < lo) continue
        for (const r of stmtWindowRows.iterate({ runId: sp.runId, lo, hi, minTs, maxTs }) as IterableIterator<{ ts: number; role: string; kind: string; content: string }>) {
          const list = want.get(rowKey(r.role, r.ts))
          if (!list) continue
          const h = sha256(r.content ?? '')
          const entry = list.find((e) => !used.has(e) && e.hash === h)
          if (!entry) continue
          used.add(entry)
          matches.push({ isText: entry.isText && r.kind === 'message' })
        }
      }
      if (decideJoin(matches) && (best === null || matches.length > best.matches)) best = { convId: cand.convId, matches: matches.length }
    }
    return { into: best?.convId ?? null, scanned: mine.length }
  }

  /** Move conversation `fromId` (a newer file) into `intoId`: its files and
   *  spans go over, its rows that the older one already has become copies, and
   *  the counts are made again. */
  const mergeConversation = (fromId: number, intoId: number): void => {
    const moved = stmtSpansOf.all(fromId) as SpanRow[]
    const from = stmtConvGet.get(fromId) as ConvRow
    const into = stmtConvGet.get(intoId) as ConvRow
    stmtFilesMove.run({ from: fromId, into: intoId })
    stmtSpansMove.run({ from: fromId, into: intoId })
    // The facts the older one lacks come over; a custom title outranks an automatic one.
    const takeTitle = from.harnessTitle !== null && (into.harnessTitle === null || (from.titleIsCustom === 1 && into.titleIsCustom === 0))
    stmtConvFacts.run({
      convId: intoId,
      name: into.name ?? from.name,
      harnessTitle: takeTitle ? from.harnessTitle : into.harnessTitle,
      titleIsCustom: takeTitle ? from.titleIsCustom : into.titleIsCustom,
      harnessSummary: into.harnessSummary ?? from.harnessSummary,
    })
    stmtConvDelete.run(fromId)
    let base = into.lastTs
    for (const sp of moved) {
      if (sp.shown === 0) continue
      const hi = sp.toIdx ?? (stmtMaxIdx.get(sp.runId) as { m: number | null }).m ?? -1
      if (hi < sp.fromIdx) continue
      const rs = stmtSpanRowTimes.all(sp.runId, sp.fromIdx, hi) as Array<{ idx: number; ts: number }>
      if (rs.length === 0) continue
      const k = leadingCopies(rs, base)
      if (k >= rs.length) {
        stmtSpanHide.run({ runId: sp.runId, fromIdx: sp.fromIdx })
        continue
      }
      if (k > 0) {
        stmtSpanClose.run({ runId: sp.runId, fromIdx: sp.fromIdx, toIdx: rs[k - 1].idx })
        stmtSpanHide.run({ runId: sp.runId, fromIdx: sp.fromIdx })
        stmtSpanInsert.run({ runId: sp.runId, fromIdx: rs[k].idx, toIdx: sp.toIdx, convId: intoId, shown: 1, startTs: rs[k].ts })
      }
      for (let i = k; i < rs.length; i++) if (rs[i].ts > base) base = rs[i].ts
    }
    recountConversation(intoId)
  }

  const stmtJoinDone: Statement = sqlite.prepare('UPDATE conversations SET joinChecked = 1 WHERE convId = ?')
  /** Look for the conversation a file continues, once its first rows are in: on
   *  each call until it has JOIN_SCAN_ROWS rows or has joined. Returns the
   *  conversation the rows now belong to. */
  const maybeJoin = (convId: number): number => {
    const conv = stmtConvGet.get(convId) as ConvRow | undefined
    if (!conv || conv.joinChecked === 1) return convId
    const { into, scanned } = findJoin(convId)
    if (into !== null) {
      mergeConversation(convId, into)
      return into
    }
    if (scanned >= JOIN_SCAN_ROWS) stmtJoinDone.run(convId)
    return convId
  }

  // ---- the facts a transcript gave about the conversation itself ----
  const stmtTitleSet: Statement = sqlite.prepare('UPDATE conversations SET harnessTitle = @title, titleIsCustom = @custom WHERE convId = @convId')
  const stmtSummarySet: Statement = sqlite.prepare('UPDATE conversations SET harnessSummary = @summary WHERE convId = @convId')
  const applyFacts = (convId: number, facts: ConversationFacts): void => {
    const conv = stmtConvGet.get(convId) as ConvRow | undefined
    if (!conv) return
    if (typeof facts.harnessTitle === 'string' && facts.harnessTitle !== '') {
      // a custom title is the user's own: an automatic one never replaces it
      if (facts.titleIsCustom === true) stmtTitleSet.run({ convId, title: facts.harnessTitle, custom: 1 })
      else if (conv.titleIsCustom === 0) stmtTitleSet.run({ convId, title: facts.harnessTitle, custom: 0 })
    }
    if (typeof facts.harnessSummary === 'string' && facts.harnessSummary !== '') stmtSummarySet.run({ convId, summary: facts.harnessSummary })
  }

  const stmtRunInfo: Statement = sqlite.prepare('SELECT provider, projectCwd, machineId FROM runs WHERE runId = ?')
  /** The conversation of a file, made when it has none. */
  const convForFile = (runId: number, fileKey: string): { convId: number; created: boolean } => {
    const known = stmtConvByFile.get(fileKey) as { convId: number } | undefined
    if (known) return { convId: known.convId, created: false }
    const run = stmtRunInfo.get(runId) as { provider: string; projectCwd: string | null; machineId: string | null }
    // The machine is part of the project's key, so a folder of one machine is never a folder of another or of this computer.
    const folderKey = configSafeKey(run.projectCwd)
    const projectKey = folderKey && run.machineId ? `${run.machineId}-${folderKey}` : folderKey
    const convId = Number(stmtConvInsert.run({ provider: run.provider, projectCwd: run.projectCwd, projectKey, lastRunId: runId, machineId: run.machineId }).lastInsertRowid)
    stmtFileInsert.run(fileKey, convId)
    return { convId, created: true }
  }

  // ---- the model kept as the rows come in ----
  const stmtOpenSpan: Statement = sqlite.prepare(
    'SELECT runId, fromIdx, shown, startTs, convId FROM conversation_spans WHERE runId = ? AND toIdx IS NULL ORDER BY fromIdx DESC LIMIT 1',
  )
  const stmtRunKey: Statement = sqlite.prepare('SELECT startedAt, runId FROM runs WHERE runId = ?')
  /** Whether the one-time build has been over this run (it is done, or its
   *  cursor is at or past the run). A run it has not reached is built with all
   *  its rows, those stored now among them. */
  const buildPassed = (runId: number): boolean => {
    const state = metaValue('conversations')
    if (state === 'done' || state === 'index') return true
    const cursor = metaValue('conversationsCursor')
    if (!cursor) return false
    const [cs, cr] = cursor.split(':').map(Number)
    const run = stmtRunKey.get(runId) as { startedAt: number; runId: number } | undefined
    return run !== undefined && (run.startedAt < cs || (run.startedAt === cs && run.runId <= cr))
  }
  const hasFacts = (f: ConversationFacts | undefined): f is ConversationFacts => f !== undefined && (f.harnessTitle !== undefined || f.harnessSummary !== undefined)

  /** The conversation model for one batch the tail loop has just stored: the rows
   *  placed (copy rule, counts, join rule), the facts applied. */
  const runLiveUpkeep = (runId: number, msgs: NewMessage[], upkeep: LiveUpkeep): { conversationId: number | null; mergedFrom: number | null } => {
    let span = stmtOpenSpan.get(runId) as (SpanState & { convId: number }) | undefined
    let placedIn: number | null = null
    let mergedFrom: number | null = null
    if (msgs.length > 0 && (span !== undefined || buildPassed(runId))) {
      if (!span) {
        const { convId } = convForFile(runId, upkeep.fileKey)
        const conv = stmtConvGet.get(convId) as ConvRow
        const shown = conv.lastTs >= 0 ? 0 : 1
        const startTs = shown === 1 ? msgs[0].ts : conv.lastTs
        stmtSpanInsert.run({ runId, fromIdx: msgs[0].idx, toIdx: null, convId, shown, startTs })
        span = { runId, fromIdx: msgs[0].idx, shown, startTs, convId }
      }
      placeRows(span.convId, span, msgs)
      placedIn = maybeJoin(span.convId)
      // the file's conversation was joined into an older one: the page that had it open follows
      if (placedIn !== span.convId) mergedFrom = span.convId
    }
    if (hasFacts(upkeep.facts)) applyFacts(convForFile(runId, upkeep.fileKey).convId, upkeep.facts)
    return { conversationId: placedIn, mergedFrom }
  }

  const stmtMaxIdxOfRun: Statement = sqlite.prepare('SELECT MAX(idx) AS m FROM messages WHERE runId = ?')
  const stmtSpanDelete: Statement = sqlite.prepare('DELETE FROM conversation_spans WHERE runId = ? AND fromIdx = ?')
  const stmtSpanCountOf: Statement = sqlite.prepare('SELECT COUNT(*) AS c FROM conversation_spans WHERE convId = ?')
  const closeRunSpansNow = (runId: number, toIdx?: number): void => {
    const span = stmtOpenSpan.get(runId) as (SpanState & { convId: number }) | undefined
    if (!span) return
    const last = toIdx ?? (stmtMaxIdxOfRun.get(runId) as { m: number | null }).m ?? -1
    if (last >= span.fromIdx) {
      stmtSpanClose.run({ runId, fromIdx: span.fromIdx, toIdx: last })
      return
    }
    stmtSpanDelete.run(runId, span.fromIdx)
    if ((stmtSpanCountOf.get(span.convId) as { c: number }).c === 0) stmtConvDelete.run(span.convId)
  }
  const stmtEndedOpenSpans: Statement = sqlite.prepare(
    "SELECT DISTINCT s.runId AS runId FROM conversation_spans s JOIN runs r ON r.runId = s.runId WHERE s.toIdx IS NULL AND r.status <> 'running'",
  )
  const runCloseEndedSpans = sqlite.transaction(() => {
    for (const r of stmtEndedOpenSpans.all() as Array<{ runId: number }>) closeRunSpansNow(r.runId)
  })
  const stmtLiveConvOfSession: Statement = sqlite.prepare(
    "SELECT s.convId AS convId FROM conversation_spans s JOIN runs r ON r.runId = s.runId WHERE r.sessionId = ? AND r.status = 'running' AND s.toIdx IS NULL ORDER BY r.runId DESC LIMIT 1",
  )
  const stmtNameSet: Statement = sqlite.prepare('UPDATE conversations SET name = ? WHERE convId = ?')

  // ---- reading the conversations ----
  // The conversations a list shows are those with a reply, each with its day (local
  // time), the account of its last run, and whether it is being written (a span
  // still open on a run that is running).
  const listBase = `
    WITH live AS (
      SELECT DISTINCT s.convId AS convId FROM conversation_spans s JOIN runs r ON r.runId = s.runId
      WHERE s.toIdx IS NULL AND r.status = 'running'
    ),
    c AS (
      SELECT x.convId AS convId, x.projectKey AS projectKey, x.machineId AS machineId, x.lastTs AS lastTs,
             (x.convId IN (SELECT convId FROM live)) AS isLive,
             COALESCE((SELECT accountEmail FROM runs WHERE runId = x.lastRunId), '') AS account,
             date(x.lastTs / 1000, 'unixepoch', 'localtime') AS day
      FROM conversations x WHERE x.nReply > 0 AND x.lastTs >= 0
    )`
  const groupTail = 'COUNT(*) AS count, SUM(isLive) AS live, MAX(lastTs) AS lastTs FROM c'
  // The days the groups are cut by, in local time (the same clock the day column is read by):
  // cut = the first of the last seven days; floor = the first day Dates names a day, the
  // earlier of cut and the first of this month.
  const dayKeyOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const dayWindowParams = (by: ConversationBy, now: number): Record<string, string> => {
    if (by !== 'recent' && by !== 'dates') return {}
    const t = new Date(now)
    const cut = dayKeyOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 6))
    if (by === 'recent') return { cut }
    const first = dayKeyOf(new Date(t.getFullYear(), t.getMonth(), 1))
    return { floor: cut < first ? cut : first }
  }
  // Recent: live, the last seven days (a day each), the rest as one group. Dates: the last
  // seven days and the rest of this month (a day each), older ones a month each. The groups of
  // one grouping share no conversation, so their counts add up to the page's total.
  const groupSql: Record<ConversationBy, string> = {
    recent: `SELECT CASE WHEN isLive = 1 THEN 'live' WHEN day >= @cut THEN day ELSE 'earlier' END AS gkey, NULL AS name, ${groupTail}
             GROUP BY gkey ORDER BY (gkey = 'live') DESC, (gkey = 'earlier') ASC, gkey DESC`,
    dates: `SELECT CASE WHEN day >= @floor THEN day ELSE substr(day, 1, 7) END AS gkey, NULL AS name, ${groupTail}
            GROUP BY gkey ORDER BY gkey DESC`,
    projects: `SELECT projectKey AS gkey,
                      (SELECT y.projectCwd FROM conversations y WHERE y.projectKey = c.projectKey AND y.nReply > 0 AND y.lastTs >= 0
                       ORDER BY y.lastTs DESC, y.convId DESC LIMIT 1) AS name, ${groupTail}
               GROUP BY projectKey ORDER BY MAX(lastTs) DESC, projectKey`,
    machines: `SELECT COALESCE(machineId, '') AS gkey, NULLIF(COALESCE(machineId, ''), '') AS name, ${groupTail}
               GROUP BY gkey ORDER BY (gkey = '') DESC, MAX(lastTs) DESC, gkey`,
    accounts: `SELECT account AS gkey, NULLIF(account, '') AS name, ${groupTail} GROUP BY account ORDER BY MAX(lastTs) DESC, account`,
  }
  const listWhere: Record<ConversationBy, string> = {
    recent: `(CASE WHEN c.isLive = 1 THEN 'live' WHEN c.day >= @cut THEN c.day ELSE 'earlier' END) = @key`,
    dates: `((length(@key) = 10 AND c.day = @key) OR (length(@key) = 7 AND substr(c.day, 1, 7) = @key AND c.day < @floor))`,
    projects: 'c.projectKey = @key',
    machines: `COALESCE(c.machineId, '') = @key`,
    accounts: 'c.account = @key',
  }
  const stmtGroups: Record<ConversationBy, Statement> = {
    recent: sqlite.prepare(`${listBase} ${groupSql.recent}`),
    dates: sqlite.prepare(`${listBase} ${groupSql.dates}`),
    projects: sqlite.prepare(`${listBase} ${groupSql.projects}`),
    machines: sqlite.prepare(`${listBase} ${groupSql.machines}`),
    accounts: sqlite.prepare(`${listBase} ${groupSql.accounts}`),
  }
  const listSql = (by: ConversationBy): string => `${listBase}
    SELECT x.convId AS conversationId, x.name AS name, x.harnessTitle AS harnessTitle, x.firstPrompt AS firstPrompt, x.anyPrompt AS anyPrompt,
           r.configLabel AS configLabel, x.provider AS provider, x.projectCwd AS projectCwd, x.machineId AS machineId,
           r.accountEmail AS accountEmail, r.sessionId AS sessionId, x.nPrompt AS nPrompt, x.nReply AS nReply, x.nTool AS nTool,
           x.firstTs AS firstTs, x.lastTs AS lastTs, c.isLive AS isLive
    FROM c JOIN conversations x ON x.convId = c.convId LEFT JOIN runs r ON r.runId = x.lastRunId
    WHERE ${listWhere[by]} AND (@hasBefore = 0 OR (x.lastTs, x.convId) < (@bLastTs, @bId))
    ORDER BY x.lastTs DESC, x.convId DESC LIMIT @limit`
  const stmtList: Record<ConversationBy, Statement> = {
    recent: sqlite.prepare(listSql('recent')),
    dates: sqlite.prepare(listSql('dates')),
    projects: sqlite.prepare(listSql('projects')),
    machines: sqlite.prepare(listSql('machines')),
    accounts: sqlite.prepare(listSql('accounts')),
  }
  // The prompt index (idx_messages_prompt) serves the outline's join.
  const stmtOutline: Statement = sqlite.prepare(`
    SELECT s.runId AS runId, s.fromIdx AS fromIdx, s.startTs AS startTs, m.idx AS idx, m.ts AS ts
    FROM conversation_spans s
    LEFT JOIN messages m ON m.runId = s.runId AND m.idx >= s.fromIdx AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
                        AND m.role = 'user' AND m.kind = 'message'
    WHERE s.convId = ? AND s.shown = 1
    ORDER BY s.startTs, s.runId, s.fromIdx, m.idx
  `)
  const stmtConvOfSession: Statement = sqlite.prepare(`
    SELECT s.convId AS convId FROM conversation_spans s JOIN runs r ON r.runId = s.runId
    WHERE r.sessionId = ? ORDER BY r.startedAt DESC, r.runId DESC, s.fromIdx DESC LIMIT 1
  `)
  // What names a conversation, and whether it is live: one read by id.
  const liveSql = `EXISTS (SELECT 1 FROM conversation_spans ls JOIN runs lr ON lr.runId = ls.runId
                    WHERE ls.convId = c.convId AND ls.toIdx IS NULL AND lr.status = 'running')`
  const stmtConvRef: Statement = sqlite.prepare(`
    SELECT c.convId AS conversationId, c.name AS name, c.harnessTitle AS harnessTitle, c.firstPrompt AS firstPrompt, c.anyPrompt AS anyPrompt,
           c.projectCwd AS projectCwd, r.configLabel AS configLabel, ${liveSql} AS isLive
    FROM conversations c LEFT JOIN runs r ON r.runId = c.lastRunId WHERE c.convId = ?
  `)
  // ---- the actions on a conversation: where it lives, its name, the list Export all walks ----
  const stmtPlaceHead: Statement = sqlite.prepare(`
    SELECT c.convId AS conversationId, c.provider AS provider, c.projectCwd AS projectCwd, c.machineId AS machineId, c.name AS name,
           c.harnessTitle AS harnessTitle, c.harnessSummary AS summary, c.firstPrompt AS firstPrompt, c.anyPrompt AS anyPrompt,
           c.firstTs AS firstTs, c.lastTs AS lastTs, r.configId AS configId, r.configLabel AS configLabel, ${liveSql} AS isLive
    FROM conversations c LEFT JOIN runs r ON r.runId = c.lastRunId WHERE c.convId = ?
  `)
  // the files of the runs that wrote the conversation, the newest run (and in it the newest file) first
  const stmtPlaceFiles: Statement = sqlite.prepare(`
    SELECT t.path AS path FROM transcripts t JOIN runs r ON r.runId = t.runId
    WHERE t.runId IN (SELECT runId FROM conversation_spans WHERE convId = ?)
    ORDER BY r.startedAt DESC, r.runId DESC, t.ord DESC
  `)
  const stmtPlaceKeys: Statement = sqlite.prepare('SELECT fileKey FROM conversation_files WHERE convId = ?')
  const stmtExportList: Statement = sqlite.prepare(`
    SELECT c.convId AS conversationId, c.name AS name, c.harnessTitle AS harnessTitle, c.firstPrompt AS firstPrompt, c.anyPrompt AS anyPrompt,
           c.projectCwd AS projectCwd, r.configLabel AS configLabel, c.firstTs AS firstTs
    FROM conversations c LEFT JOIN runs r ON r.runId = c.lastRunId
    WHERE c.nReply > 0 AND c.lastTs >= 0 ORDER BY c.firstTs, c.convId
  `)
  // LOGS40 PR 4: the conversations older than a time. ONE rule for the count (storage), Export first (exportList) and the
  // delete (pruneOlderThan): listed by the page (a reply, a time), last written before the cutoff, and not live. A last time
  // of 0 or less is one that is not known (a transcript whose lines carry none): never old.
  const isOlder = (lastTs: string, cutoff: string): string => `${lastTs} > 0 AND ${lastTs} < ${cutoff}`
  const olderWhere = `c.nReply > 0 AND ${isOlder('c.lastTs', '@cutoff')} AND NOT ${liveSql}`
  const stmtExportOlder: Statement = sqlite.prepare(`
    SELECT c.convId AS conversationId, c.name AS name, c.harnessTitle AS harnessTitle, c.firstPrompt AS firstPrompt, c.anyPrompt AS anyPrompt,
           c.projectCwd AS projectCwd, r.configLabel AS configLabel, c.firstTs AS firstTs
    FROM conversations c LEFT JOIN runs r ON r.runId = c.lastRunId
    WHERE ${olderWhere} ORDER BY c.firstTs, c.convId
  `)
  const stmtOlderIds: Statement = sqlite.prepare(`
    SELECT c.convId AS convId FROM conversations c WHERE ${olderWhere} ORDER BY c.lastTs, c.convId LIMIT @limit
  `)
  // one read of the live flag a row; the three ages nest, so each count is a sum over the same rows
  const stmtStorageCounts: Statement = sqlite.prepare(`
    SELECT COUNT(*) AS n,
           COALESCE(SUM(${isOlder('x.lastTs', '@c365')} AND x.isLive = 0), 0) AS d365,
           COALESCE(SUM(${isOlder('x.lastTs', '@c90')} AND x.isLive = 0), 0) AS d90,
           COALESCE(SUM(${isOlder('x.lastTs', '@c30')} AND x.isLive = 0), 0) AS d30
    FROM (SELECT c.lastTs AS lastTs, ${liveSql} AS isLive FROM conversations c WHERE c.nReply > 0 AND c.lastTs >= 0) x
  `)
  // ---- an open conversation: its facts and lists, over the shown spans only ----
  const toolRows = `FROM conversation_spans s
    JOIN messages m ON m.runId = s.runId AND m.idx >= s.fromIdx AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
    WHERE s.convId = ? AND s.shown = 1 AND ${TOOL_ROW_SQL}`
  const stmtDetailHead: Statement = sqlite.prepare(`
    SELECT c.convId AS conversationId, c.provider AS provider, c.projectCwd AS projectCwd, c.machineId AS machineId,
           r.sessionId AS sessionId, c.firstTs AS firstTs, c.lastTs AS lastTs, c.nPrompt AS nPrompt, c.nReply AS nReply, c.nTool AS nTool,
           ${liveSql} AS isLive
    FROM conversations c LEFT JOIN runs r ON r.runId = c.lastRunId WHERE c.convId = ?`)
  // ONE pass over the shown calls gives both lists: each tool and how often it ran, and each file an edit tool touched
  // (a row for each tool with no path, and for each path of an edit tool). The path is the one key of the tool's input
  // the app kept (file_path, in a JSON object; each kept value is cut to a length, and a cut one is listed as it was
  // kept). A tool whose input is not JSON, or has no file_path, names no file.
  const stmtDetailCalls: Statement = sqlite.prepare(
    `SELECT m.toolName AS name,
            CASE WHEN m.toolName IN ('Edit', 'Write', 'MultiEdit') AND json_valid(m.toolMeta) THEN json_extract(m.toolMeta, '$.file_path') END AS path,
            COUNT(*) AS n
     ${toolRows} GROUP BY name, path`,
  )
  const stmtDetailSpans: Statement = sqlite.prepare(`
    SELECT s.runId AS runId, s.fromIdx AS fromIdx, s.toIdx AS toIdx, s.startTs AS startTs, r.accountEmail AS accountEmail
    FROM conversation_spans s JOIN runs r ON r.runId = s.runId
    WHERE s.convId = ? AND s.shown = 1 ORDER BY s.startTs, s.runId, s.fromIdx`)
  const stmtDetailKeys: Statement = sqlite.prepare('SELECT fileKey FROM conversation_files WHERE convId = ? ORDER BY fileKey')
  // The last row a span draws: by its place in the run's order, not a scan of the span.
  const stmtSpanLastTs: Statement = sqlite.prepare(`
    SELECT ts FROM messages WHERE runId = @runId AND idx >= @from AND idx <= @to AND kind <> 'unknown' AND NOT (role = 'system' AND kind = 'clear')
    ORDER BY idx DESC LIMIT 1`)

  // A hit is placed through the span its row is in; a copy (shown 0) is left out.
  const stmtSearchMessages: Statement = sqlite.prepare(`
    SELECT m.runId AS runId, m.idx AS idx, s.convId AS conversationId, m.ts AS ts, m.role AS role,
           r.provider AS provider, c.projectCwd AS projectCwd, c.machineId AS machineId,
           snippet(messages_fts, 0, '${SNIPPET_MARK_OPEN}', '${SNIPPET_MARK_CLOSE}', '...', 16) AS snippet,
           c.name AS name, c.harnessTitle AS harnessTitle, c.firstPrompt AS firstPrompt, c.anyPrompt AS anyPrompt,
           lr.configLabel AS configLabel, ${liveSql} AS isLive
    FROM messages_fts
    JOIN messages m ON m.id = messages_fts.rowid
    JOIN runs r ON r.runId = m.runId
    JOIN conversation_spans s ON s.runId = m.runId
         AND s.fromIdx = (SELECT MAX(p.fromIdx) FROM conversation_spans p WHERE p.runId = m.runId AND p.fromIdx <= m.idx)
    JOIN conversations c ON c.convId = s.convId
    LEFT JOIN runs lr ON lr.runId = c.lastRunId
    WHERE messages_fts MATCH @query AND s.shown = 1 AND (s.toIdx IS NULL OR m.idx <= s.toIdx)
      AND m.kind <> 'context'
    ORDER BY rank
    LIMIT @limit
  `)

  // ---- deletes ----
  const stmtConvExists: Statement = sqlite.prepare('SELECT 1 AS x FROM conversations WHERE convId = ?')
  const stmtConvIsLive: Statement = sqlite.prepare(`
    SELECT 1 AS x FROM conversation_spans s JOIN runs r ON r.runId = s.runId
    WHERE s.convId = ? AND s.toIdx IS NULL AND r.status = 'running' LIMIT 1
  `)
  const stmtConvSpans: Statement = sqlite.prepare('SELECT runId, fromIdx, toIdx FROM conversation_spans WHERE convId = ?')
  const stmtDeleteSpanRows: Statement = sqlite.prepare(
    'DELETE FROM messages WHERE runId = @runId AND idx >= @fromIdx AND (@toIdx IS NULL OR idx <= @toIdx)',
  )
  /** The rows of a stretch of a run that this PC had stored by a delete made while the build ran (id at or below its mark). */
  const stmtDeleteSpanRowsStoredBy: Statement = sqlite.prepare(
    'DELETE FROM messages WHERE runId = @runId AND idx >= @fromIdx AND idx <= @toIdx AND id <= @upTo',
  )
  const stmtDeleteEmptyRun: Statement = sqlite.prepare(
    `DELETE FROM runs WHERE runId = ? AND status <> 'running' AND NOT EXISTS (SELECT 1 FROM messages WHERE messages.runId = runs.runId)`,
  )
  // WAIT42 PR 4: the list opens while the one-time build runs, so a conversation can be deleted before the build has taken in
  // every run that belongs to it. Its rows go at once, as ever; what is kept is what the build needs to take the rest of it:
  // the files of the conversation, and a fingerprint of each shown row (role and time, the hash of the text, whether it is
  // a prompt or a reply), which is what the join rule compares. Nothing is kept once the build is done.
  // A record made by a delete is marked (mark, in the DDL) with the highest message id once the delete's own rows are gone,
  // which the delete reads after it has deleted, so it is made with NOT_MARKED_YET and set at the end of the same transaction.
  const NOT_MARKED_YET = -1
  const stmtDeletedFileAdd: Statement = sqlite.prepare('INSERT OR REPLACE INTO build_deleted_files (fileKey, mark) VALUES (?, ?)')
  const stmtDeletedFileMark: Statement = sqlite.prepare('SELECT mark FROM build_deleted_files WHERE fileKey = ?')
  const stmtDeletedRowAdd: Statement = sqlite.prepare(
    'INSERT INTO build_deleted_rows (provider, projectKey, rkey, hash, isText, mark) VALUES (@provider, @projectKey, @rkey, @hash, @isText, @mark)',
  )
  const stmtDeletedRowsOf: Statement = sqlite.prepare('SELECT hash, isText, mark FROM build_deleted_rows WHERE provider = ? AND projectKey = ? AND rkey = ?')
  /** Whether any delete made while the build ran has left fingerprints: nothing else can be carried on, so nothing else is looked for. */
  const stmtDeletedAny: Statement = sqlite.prepare('SELECT 1 AS x FROM build_deleted_rows LIMIT 1')
  const stmtDeletedFilesTop: Statement = sqlite.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM build_deleted_files')
  const stmtDeletedRowsTop: Statement = sqlite.prepare('SELECT COALESCE(MAX(rowid), 0) AS m FROM build_deleted_rows')
  const stmtDeletedFilesSetMark: Statement = sqlite.prepare('UPDATE build_deleted_files SET mark = @mark WHERE rowid > @top')
  const stmtDeletedRowsSetMark: Statement = sqlite.prepare('UPDATE build_deleted_rows SET mark = @mark WHERE rowid > @top')
  /** The highest id any stored row has. Ids follow the order this PC stored the rows in, so a row stored after this reads is above it. */
  const stmtHighestMessageId: Statement = sqlite.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM messages')
  // messages.id has no AUTOINCREMENT: when rows are deleted and they were the highest ones, the next row stored is given an id
  // one above the highest left, which can be one the deleted rows held. A mark read once, at the delete, would then read a row
  // stored later as older than the delete. So after every delete of rows made while the build keeps records (the build's own take,
  // a delete, Delete all, the clean-up) every mark is lowered to the highest id left: each row that existed at the delete and is
  // still there is at or below it, each row stored later is above it. This is MIN(mark, highest id left), written to touch only
  // the marks that change; a record with no mark (the largest number, see the migration at open) stays taken whole.
  const prepareClamp = (table: string): Statement => sqlite.prepare(
    `UPDATE ${table} SET mark = (SELECT COALESCE(MAX(id), 0) FROM messages)
     WHERE mark < ${Number.MAX_SAFE_INTEGER} AND mark > (SELECT COALESCE(MAX(id), 0) FROM messages)`,
  )
  const stmtDeletedFilesClamp: Statement = prepareClamp('build_deleted_files')
  const stmtDeletedRowsClamp: Statement = prepareClamp('build_deleted_rows')
  const clampKeptMarks = (): void => {
    stmtDeletedFilesClamp.run()
    stmtDeletedRowsClamp.run()
  }
  /** How many rows of a span are read at once when what a delete keeps is made: a long conversation is not held in memory whole. */
  const KEPT_PAGE_ROWS = 2000
  const stmtShownPage: Statement = sqlite.prepare(`
    SELECT idx, ts, role, kind, content FROM messages
    WHERE runId = @runId AND idx >= @from AND idx <= @to AND id <= @upTo AND role <> 'system' AND kind <> 'unknown' ORDER BY idx LIMIT ${KEPT_PAGE_ROWS}
  `)
  /** The first rows of one stretch of a run as the join rule reads them, with their text (the build reads a run's rows without it). */
  const stmtPartHead: Statement = sqlite.prepare(`
    SELECT id, ts, role, kind, content FROM messages
    WHERE runId = @runId AND idx >= @from AND idx <= @to AND role <> 'system' AND kind <> 'unknown' ORDER BY idx LIMIT ${JOIN_SCAN_ROWS}
  `)
  /** A fingerprint of each shown row of one stretch of a run whose id is at or below `upTo` (role and time, the hash of the
   *  text, prompt or reply), kept for the join rule's test of a file the build places later. A file with no project folder
   *  joins nothing, so nothing it holds can be carried on. */
  const keepFingerprints = (provider: string, projectKey: string, runId: number, fromIdx: number, toIdx: number, upTo: number, mark: number): void => {
    if (!projectKey) return
    let from = fromIdx
    for (;;) {
      const page = stmtShownPage.all({ runId, from, to: toIdx, upTo }) as Array<{ idx: number; ts: number; role: string; kind: string; content: string | null }>
      for (const r of page) {
        stmtDeletedRowAdd.run({ provider, projectKey, rkey: rowKey(r.role, r.ts), hash: sha256(r.content ?? ''), isText: r.kind === 'message' ? 1 : 0, mark })
      }
      if (page.length < KEPT_PAGE_ROWS) break
      from = page[page.length - 1].idx + 1
    }
  }
  const recordDeletedForBuild = (convId: number): void => {
    for (const f of stmtPlaceKeys.all(convId) as Array<{ fileKey: string }>) stmtDeletedFileAdd.run(f.fileKey, NOT_MARKED_YET)
    const conv = stmtConvGet.get(convId) as ConvRow
    for (const sp of stmtShownSpans.all(convId) as Array<{ runId: number; fromIdx: number; toIdx: number | null }>) {
      keepFingerprints(conv.provider, conv.projectKey, sp.runId, sp.fromIdx, sp.toIdx ?? Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, NOT_MARKED_YET)
    }
  }
  /** Whether the first rows of a file the build has just reached are a replay of rows that a delete made while it ran took:
   *  the join rule's own test (enough equal rows, one at least a prompt or a reply), made against what the delete kept. A row
   *  counts only if this PC had stored it by that delete (its id is at or below the mark of the row it equals). Returns the
   *  highest mark among the rows that matched, which is how far the carrier is taken, or undefined when it carries nothing on. */
  const carriedMark = (provider: string, projectKey: string, head: Array<{ id: number; ts: number; role: string; kind: string; content: string | null }>): number | undefined => {
    const taken = new Set<string>()
    const matches: Array<{ isText: boolean }> = []
    let mark = NOT_MARKED_YET
    for (const r of head) {
      const key = rowKey(r.role, r.ts)
      const hash = sha256(r.content ?? '')
      const kept = stmtDeletedRowsOf.all(provider, projectKey, key) as Array<{ hash: string; isText: number; mark: number }>
      const at = kept.findIndex((e, i) => e.hash === hash && r.id <= e.mark && !taken.has(`${key}#${i}`))
      if (at < 0) continue
      taken.add(`${key}#${at}`)
      matches.push({ isText: r.kind === 'message' && kept[at].isText === 1 })
      mark = Math.max(mark, kept[at].mark)
    }
    return decideJoin(matches) ? mark : undefined
  }

  // Every row of the conversation's spans goes, copies too (they are only a replay of what
  // another conversation holds, and mean nothing without it); a run that is left with no row goes.
  // While the one-time build has runs to take in, what it needs to take the rest of the conversation too is kept.
  const runDeleteConversation = sqlite.transaction((convId: number): DeleteConversationResult => {
    if (!stmtConvExists.get(convId)) return { deleted: false }
    if (stmtConvIsLive.get(convId)) return { deleted: false, live: true }
    const building = metaValue('conversations') !== 'done'
    const filesTop = building ? (stmtDeletedFilesTop.get() as { m: number }).m : 0
    const rowsTop = building ? (stmtDeletedRowsTop.get() as { m: number }).m : 0
    if (building) recordDeletedForBuild(convId)
    const spans = stmtConvSpans.all(convId) as Array<{ runId: number; fromIdx: number; toIdx: number | null }>
    let deletedMessages = 0
    for (const sp of spans) deletedMessages += stmtDeleteSpanRows.run({ runId: sp.runId, fromIdx: sp.fromIdx, toIdx: sp.toIdx }).changes
    stmtConvDelete.run(convId)
    let deletedRuns = 0
    for (const runId of new Set(spans.map((sp) => sp.runId))) deletedRuns += stmtDeleteEmptyRun.run(runId).changes
    if (building) {
      // The mark is read after the rows are gone: a row stored later is given an id above every row that is left, and when the
      // conversation held the highest ids, those are the ones a row stored later is given again.
      const mark = (stmtHighestMessageId.get() as { m: number }).m
      stmtDeletedFilesSetMark.run({ mark, top: filesTop })
      stmtDeletedRowsSetMark.run({ mark, top: rowsTop })
      // The records an earlier delete kept are lowered too: these rows may have been the highest ones, whose ids come round again.
      clampKeptMarks()
    }
    return { deleted: true as const, deletedRuns, deletedMessages }
  })

  const stmtCountNonRunningMessages: Statement = sqlite.prepare(
    `SELECT COUNT(*) AS c FROM messages m JOIN runs r ON r.runId = m.runId WHERE r.status != 'running'`,
  )
  const stmtDeleteNonRunningRuns: Statement = sqlite.prepare(`DELETE FROM runs WHERE status != 'running'`)
  const stmtConvsOfEndedRuns: Statement = sqlite.prepare(
    `SELECT DISTINCT convId FROM conversation_spans WHERE runId IN (SELECT runId FROM runs WHERE status <> 'running')`,
  )
  const runClearAll = sqlite.transaction((): { deletedRuns: number; deletedMessages: number } => {
    const touched = stmtConvsOfEndedRuns.all() as Array<{ convId: number }>
    const row = stmtCountNonRunningMessages.get() as { c: number }
    const info = stmtDeleteNonRunningRuns.run()
    for (const { convId } of touched) {
      if ((stmtSpanCountOf.get(convId) as { c: number }).c === 0) stmtConvDelete.run(convId)
      else recountConversation(convId)
    }
    // While the build runs, what a delete kept for it is lowered to the ids left: the highest ones go round again.
    clampKeptMarks()
    return { deletedRuns: info.changes, deletedMessages: row.c }
  })

  // ---- the one-time build ----
  const stmtRunsAfter: Statement = sqlite.prepare(`
    SELECT runId, provider, projectCwd, status, startedAt FROM runs
    WHERE startedAt > @s OR (startedAt = @s AND runId > @r)
    ORDER BY startedAt, runId LIMIT @limit
  `)
  const stmtRunHasSpans: Statement = sqlite.prepare('SELECT 1 AS x FROM conversation_spans WHERE runId = ? LIMIT 1')
  const stmtRunFiles: Statement = sqlite.prepare('SELECT path FROM transcripts WHERE runId = ? ORDER BY ord')
  const stmtRunRows: Statement = sqlite.prepare(`
    SELECT id, idx, ts, role, kind, toolName,
           CASE WHEN (role = 'user' AND kind = 'message') OR kind = 'clear' THEN content ELSE NULL END AS content
    FROM messages WHERE runId = ? AND kind <> 'unknown' ORDER BY idx
  `)
  const stmtSetKind: Statement = sqlite.prepare('UPDATE messages SET kind = @kind WHERE runId = @runId AND idx = @idx')

  /** Build one run: its parts, each paired with the file that wrote it. */
  const buildRun = (run: { runId: number; provider: string; projectCwd: string | null; status: string }, deps: BuildDeps, totals: { defaulted: number }): void => {
    if (stmtRunHasSpans.get(run.runId)) return
    const files = (stmtRunFiles.all(run.runId) as Array<{ path: string }>).map((f) => f.path)
    if (files.length === 0) return
    const rows = stmtRunRows.all(run.runId) as PlaceRow[]
    const live = run.status === 'running'
    if (rows.length === 0 && !live) return
    let parts = splitParts(rows, isRotationDivider, live)
    if (parts.length === 0) parts = [[]]
    const pairs = pairParts(parts.length, files.length)
    let nextFrom = 0
    let tookRows = false
    /** What a delete made while the build ran takes of one part: its rows that this PC had stored by then (id at or below the
     *  mark). The rows stored after it are returned, to be built as a conversation of their own. */
    const takeStoredBy = (part: PlaceRow[], mark: number): PlaceRow[] => {
      const taken = stmtDeleteSpanRowsStoredBy.run({ runId: run.runId, fromIdx: part[0].idx, toIdx: part[part.length - 1].idx, upTo: mark }).changes
      if (taken > 0) {
        tookRows = true
        // the rows taken may have been the highest ones, whose ids the next rows stored are given again
        clampKeptMarks()
      }
      return part.filter((r) => r.id !== undefined && r.id > mark)
    }
    for (let i = 0; i < parts.length; i++) {
      let part = parts[i]
      if (pairs[i].defaulted) totals.defaulted++
      const key = deps.fileKey(files[pairs[i].file])
      // A conversation the user deleted while the build ran: what the build reaches of its files goes as that delete would have
      // taken it, as far as the rows existed when it was made (the part's rows up to its mark; the run when it has none left).
      // The rows stored after the delete stay. A session that is running when the build reaches it is never taken.
      const mark = live ? undefined : (stmtDeletedFileMark.get(key) as { mark: number } | undefined)?.mark
      if (mark !== undefined) {
        if (part.length === 0) continue
        const end = part[part.length - 1].idx + 1
        // what is taken is fingerprinted first, so a fork that replays this run too is found by the join rule's test
        keepFingerprints(run.provider, configSafeKey(run.projectCwd), run.runId, part[0].idx, end - 1, mark, mark)
        part = takeStoredBy(part, mark)
        if (part.length === 0) {
          nextFrom = end
          continue
        }
      }
      for (const r of part) {
        if (r.role === 'user' && r.kind === 'message' && typeof r.content === 'string') {
          const k = deps.classify(run.provider, r.content)
          if (k !== 'message') {
            stmtSetKind.run({ kind: k, runId: run.runId, idx: r.idx })
            r.kind = k
          }
        }
      }
      const { convId, created } = convForFile(run.runId, key)
      const conv = stmtConvGet.get(convId) as ConvRow
      // a file with no shown row yet is new: the join rule looks at its first rows
      const fresh = conv.lastTs < 0
      // A new file that carries a deleted conversation on is a replay of it: taken as far as it existed when that delete was
      // made, its file kept in turn at the same mark (a copy of a copy). What it stored after the delete stays.
      if (fresh && !live && part.length > 0 && conv.projectKey && stmtDeletedAny.get() !== undefined) {
        const head = stmtPartHead.all({ runId: run.runId, from: part[0].idx, to: part[part.length - 1].idx }) as Array<{ id: number; ts: number; role: string; kind: string; content: string | null }>
        const carried = carriedMark(conv.provider, conv.projectKey, head)
        if (carried !== undefined) {
          const end = part[part.length - 1].idx + 1
          stmtDeletedFileAdd.run(key, carried)
          keepFingerprints(conv.provider, conv.projectKey, run.runId, part[0].idx, end - 1, carried, carried)
          part = takeStoredBy(part, carried)
          if (part.length === 0) {
            if (created) stmtConvDelete.run(convId) // the conversation made for the file has nothing to hold; its file goes with it
            nextFrom = end
            continue
          }
        }
      }
      const fromIdx = part.length > 0 ? part[0].idx : nextFrom
      const shown = fresh ? 1 : 0
      stmtSpanInsert.run({ runId: run.runId, fromIdx, toIdx: null, convId, shown, startTs: shown === 1 ? (part[0]?.ts ?? -1) : conv.lastTs })
      const state = placeRows(convId, { runId: run.runId, fromIdx, shown, startTs: shown === 1 ? (part[0]?.ts ?? -1) : conv.lastTs }, part)
      // A part that ended with a divider, or the last of a run that has ended, is closed at its last row.
      if (part.length > 0 && !(live && i === parts.length - 1)) {
        stmtSpanClose.run({ runId: run.runId, fromIdx: state.fromIdx, toIdx: part[part.length - 1].idx })
      } else if (part.length === 0 && !live) {
        stmtSpanClose.run({ runId: run.runId, fromIdx: state.fromIdx, toIdx: fromIdx - 1 })
      }
      if (part.length > 0) nextFrom = part[part.length - 1].idx + 1
      if (fresh) maybeJoin(convId)
    }
    if (tookRows) stmtDeleteEmptyRun.run(run.runId)
  }

  const stmtCountConversations: Statement = sqlite.prepare('SELECT COUNT(*) AS c FROM conversations')
  const stmtCountRuns: Statement = sqlite.prepare('SELECT COUNT(*) AS c FROM runs')
  /** WAIT42 PR 4: the runs the build has to take in, counted at its first step and kept (a step runs every 40 ms: not a count of the table each time). */
  const buildTotalRuns = (): number => {
    const kept = Number(metaValue('conversationsOf'))
    if (Number.isFinite(kept) && kept > 0) return kept
    const counted = (stmtCountRuns.get() as { c: number }).c
    stmtMetaSet.run('conversationsOf', String(counted))
    return counted
  }
  // One run is one savepoint: a run whose build throws is put back as it was and stepped past.
  const buildRunAtomic = sqlite.transaction(buildRun)
  const runBuildStep = sqlite.transaction((maxRuns: number, deps: BuildDeps, pace?: BuildPace): BuildStepResult => {
    const clock = pace?.now ?? ((): number => performance.now())
    const began = pace ? clock() : 0
    const state = metaValue('conversations')
    if (state === 'done') return { state: 'done', runs: 0 }
    const stored = (() => {
      try { return JSON.parse(metaValue('conversationsTotals') ?? '{}') as { runs?: number; defaulted?: number; failed?: number } } catch { return {} }
    })()
    const totals = { runs: Number(stored.runs) || 0, defaulted: Number(stored.defaulted) || 0, failed: Number(stored.failed) || 0 }
    if (state === 'index') {
      // A partial index on the prompts, read by the outline: a few thousand entries.
      sqlite.exec(PROMPT_INDEX_SQL)
      sqlite.exec('DELETE FROM build_deleted_files; DELETE FROM build_deleted_rows')
      stmtMetaSet.run('conversations', 'done')
      const conversations = (stmtCountConversations.get() as { c: number }).c
      return { state: 'done', runs: 0, progress: { done: totals.runs, total: Math.max(buildTotalRuns(), totals.runs) }, totals: { conversations, runs: totals.runs, defaulted: totals.defaulted, failed: totals.failed } }
    }
    const [cs, cr] = (metaValue('conversationsCursor') ?? '-1:-1').split(':').map(Number)
    const limit = Math.max(1, Math.floor(maxRuns))
    const runs = stmtRunsAfter.all({ s: cs, r: cr, limit }) as Array<{ runId: number; provider: string; projectCwd: string | null; status: string; startedAt: number }>
    let last: { runId: number; startedAt: number } | undefined
    let built = 0
    const failedRuns: Array<{ runId: number; message: string }> = []
    for (const run of runs) {
      const scratch = { defaulted: 0 }
      try {
        buildRunAtomic(run, deps, scratch)
        totals.defaulted += scratch.defaulted
      } catch (err) {
        totals.failed++
        if (failedRuns.length < FAILED_RUNS_REPORTED) failedRuns.push({ runId: run.runId, message: err instanceof Error ? err.message : String(err) })
      }
      last = run
      built++
      if (pace && clock() - began >= pace.budgetMs) break
    }
    if (last) {
      // read from the run as listed: a run the build deleted (the rest of a conversation deleted while it ran) is no longer a row
      stmtMetaSet.run('conversationsCursor', `${last.startedAt}:${last.runId}`)
      totals.runs += built
      stmtMetaSet.run('conversationsTotals', JSON.stringify(totals))
    }
    const named = failedRuns.length > 0 ? { failedRuns } : {}
    const progress = { done: totals.runs, total: Math.max(buildTotalRuns(), totals.runs) }
    // No run is left only when every run read was built and the read came up short of its limit.
    if (built === runs.length && runs.length < limit) {
      stmtMetaSet.run('conversations', 'index')
      return { state: 'index', runs: built, progress, ...named }
    }
    return { state: 'pending', runs: built, progress, ...named }
  })

  // ---------------------------------------------------------------------------
  // TranscriptsDb implementation
  // ---------------------------------------------------------------------------

  return {
    insertRun(meta) {
      const info = stmtInsertRun.run({
        sessionId: meta.sessionId,
        configId: meta.configId ?? null,
        configLabel: meta.configLabel,
        projectCwd: meta.projectCwd ?? null,
        accountEmail: meta.accountEmail ?? null,
        profileId: meta.profileId ?? null,
        provider: meta.provider,
        startedAt: meta.startedAt,
        subagents: meta.subagents === false ? 0 : null,
        machineId: meta.machine ?? null,
      })
      return Number(info.lastInsertRowid)
    },

    closeRun(sessionId, endedAt, status) {
      stmtCloseRun.run({ sessionId, endedAt, status })
    },

    getOpenRunId(sessionId) {
      const row = stmtGetOpenRunId.get(sessionId) as { runId: number } | undefined
      return row ? row.runId : null
    },

    closeAllOpenRuns(endedAt, status) {
      const rows = stmtListOpenRunIds.all() as { runId: number }[]
      for (const r of rows) stmtCloseRunById.run({ runId: r.runId, endedAt, status })
      return rows.map((r) => r.runId)
    },

    setRunAccount(sessionId, accountEmail) {
      stmtSetRunAccount.run({ sessionId, accountEmail })
    },

    renameRun(sessionId, configLabel) {
      stmtRenameRun.run({ sessionId, configLabel })
    },

    closeDanglingRuns() {
      return stmtCloseDangling.run().changes
    },

    reopenRun(runId) {
      stmtReopenRun.run(runId)
    },

    getRunScope(runId) {
      const row = stmtGetRunScope.get(runId) as { sessionId: string; configId: string | null; subagents: number | null } | undefined
      if (!row) return null
      return { sessionId: row.sessionId, configId: row.configId, ...(row.subagents === 0 ? { subagents: false as const } : {}) }
    },

    lastMessageTs(runId) {
      const row = stmtLastMessageTs.get(runId) as { t: number | null }
      return row.t
    },

    bindTranscript(runId, path, opts) {
      return runBindTranscript(runId, path, opts)
    },

    findTranscript(runId, path) {
      const row = stmtGetTranscriptByRunPath.get(runId, path) as { id: number } | undefined
      return row ? { transcriptId: row.id } : null
    },

    priorBindings(runId, name, sessionId, sourceFormat) {
      if (!name || !sessionId || (sourceFormat !== 'claude-jsonl' && sourceFormat !== 'codex-rollout')) return []
      const rows = stmtPriorBindings.all({ runId, sessionId, format: sourceFormat, n: name.length, name }) as Array<{ transcriptId: number; path: string; ingestCursor: number; sourceIdentity: string | null; runStartedAt: number; readDigest: string | null }>
      // The whole file name only: the character before it is a separator.
      return rows.filter((r) => /[\\/]/.test(r.path.charAt(r.path.length - name.length - 1)))
    },

    setTranscriptStatus(transcriptId, status) {
      stmtSetTranscriptStatus.run({ id: transcriptId, status })
    },

    advanceCursor(transcriptId, cursor, readDigest) {
      if (readDigest === undefined) stmtAdvanceCursor.run({ id: transcriptId, cursor })
      else stmtAdvanceCursorDigest.run({ id: transcriptId, cursor, digest: readDigest })
    },

    listResumableTranscripts() {
      return stmtListResumable.all() as ResumableTranscript[]
    },

    appendMessages(runId, msgs) {
      if (msgs.length === 0) return
      runAppendMessages(runId, msgs)
    },

    appendBatch(runId, transcriptId, msgs, newCursor, readDigest, upkeep) {
      return runAppendBatchWithCursor(runId, transcriptId, msgs, newCursor, readDigest, upkeep)
    },

    closeRunSpans(runId, toIdx) {
      sqlite.transaction(() => closeRunSpansNow(runId, toIdx))()
    },

    closeEndedSpans() {
      runCloseEndedSpans()
    },

    nameLiveConversation(sessionId, name) {
      const row = stmtLiveConvOfSession.get(sessionId) as { convId: number } | undefined
      const text = labelText(name)
      if (!row) return false
      if (text) stmtNameSet.run(text, row.convId)
      return true
    },

    nextIdx(runId) {
      const row = stmtNextIdx.get(runId) as { nextIdx: number }
      return row.nextIdx
    },

    readMessagesPage(scope, page) {
      if (page.limit <= 0) return []
      const convId = scope.conversationId
      return readPage(conversationPage, convId, (runId, idx) => {
        const at = (idx < 0
          ? stmtFirstSpanOfRun.get(convId, runId)
          : (stmtAnchorSpan.get({ convId, runId, idx }) ?? stmtNextShownSpan.get({ convId, runId, idx }))) as { startTs: number } | undefined
        return at ? at.startTs : null
      }, page)
    },

    searchMessages(query, limit = 50) {
      const safeQuery = sanitizeFtsQuery(query)
      if (!safeQuery) return []
      const rows = stmtSearchMessages.all({ query: safeQuery, limit: Math.max(1, Math.min(Math.floor(limit), CONVERSATIONS_PAGE_MAX)) }) as Array<{
        runId: number; idx: number; conversationId: number; ts: number; role: string; provider: string; projectCwd: string | null
        machineId: string | null; snippet: string; name: string | null; harnessTitle: string | null; firstPrompt: string | null
        anyPrompt: string | null; configLabel: string | null; isLive: number
      }>
      return rows.map((r) => ({
        runId: r.runId, idx: r.idx, conversationId: r.conversationId, ts: r.ts, role: r.role, provider: r.provider,
        projectCwd: r.projectCwd, machineId: r.machineId, snippet: r.snippet,
        title: chooseTitle(r), live: r.isLive === 1,
      }))
    },

    // WAIT42 PR 4: read while the build runs too. Each build step is one transaction and runs in this same thread, so a
    // read sees the runs taken in up to the last step, never half a run; the counts are those of now and may rise.
    conversationGroups(by, now = Date.now()) {
      const rows = stmtGroups[by].all(dayWindowParams(by, now)) as Array<{ gkey: string; name: string | null; count: number; live: number | null; lastTs: number }>
      return rows.map((r) => ({ key: r.gkey, name: r.name, count: r.count, live: r.live ?? 0, lastTs: r.lastTs }))
    },

    conversations({ by, key, before, limit, now = Date.now() }) {
      const n = Math.min(Math.floor(limit), CONVERSATIONS_PAGE_MAX)
      if (!(n > 0)) return []
      const rows = stmtList[by].all({
        key, limit: n, hasBefore: before ? 1 : 0, bLastTs: before?.lastTs ?? 0, bId: before?.conversationId ?? 0,
        ...dayWindowParams(by, now),
      }) as Array<{
        conversationId: number; name: string | null; harnessTitle: string | null; firstPrompt: string | null; anyPrompt: string | null; configLabel: string | null
        provider: string; projectCwd: string | null; machineId: string | null; accountEmail: string | null; sessionId: string | null
        nPrompt: number; nReply: number; nTool: number; firstTs: number; lastTs: number; isLive: number
      }>
      return rows.map((r) => ({
        conversationId: r.conversationId,
        title: chooseTitle(r),
        provider: r.provider,
        projectCwd: r.projectCwd,
        machineId: r.machineId,
        accountEmail: r.accountEmail,
        sessionId: r.sessionId,
        nPrompt: r.nPrompt,
        nReply: r.nReply,
        nTool: r.nTool,
        firstTs: r.firstTs,
        lastTs: r.lastTs,
        live: r.isLive === 1,
      }))
    },

    outline(conversationId) {
      const prompts: ConversationOutline['prompts'] = []
      const resumes: ConversationOutline['resumes'] = []
      let span = ''
      let first = true
      for (const r of stmtOutline.iterate(conversationId) as IterableIterator<{ runId: number; fromIdx: number; startTs: number; idx: number | null; ts: number | null }>) {
        const at = `${r.runId}:${r.fromIdx}`
        if (at !== span) {
          span = at
          // where a run took the conversation up again: a longer tick than a prompt's
          if (!first && r.startTs >= 0) resumes.push({ runId: r.runId, idx: r.fromIdx, ts: r.startTs })
          first = false
        }
        if (r.idx !== null && r.ts !== null) prompts.push({ runId: r.runId, idx: r.idx, ts: r.ts })
      }
      return { prompts, resumes }
    },

    conversationForSession(sessionId) {
      const row = stmtConvOfSession.get(sessionId) as { convId: number } | undefined
      if (!row) return null
      const c = stmtConvRef.get(row.convId) as
        | { conversationId: number; name: string | null; harnessTitle: string | null; firstPrompt: string | null; anyPrompt: string | null; projectCwd: string | null; configLabel: string | null; isLive: number }
        | undefined
      return c ? { conversationId: c.conversationId, title: chooseTitle(c), live: c.isLive === 1 } : null
    },

    conversationPlace(conversationId, fileKey) {
      const h = stmtPlaceHead.get(conversationId) as
        | { conversationId: number; provider: string; projectCwd: string | null; machineId: string | null; name: string | null; harnessTitle: string | null
            summary: string | null; firstPrompt: string | null; anyPrompt: string | null; firstTs: number; lastTs: number
            configId: string | null; configLabel: string | null; isLive: number }
        | undefined
      if (!h) return null
      const own = new Set((stmtPlaceKeys.all(conversationId) as Array<{ fileKey: string }>).map((k) => k.fileKey))
      const files: Array<{ key: string; path: string }> = []
      for (const f of stmtPlaceFiles.all(conversationId) as Array<{ path: string }>) {
        const key = fileKey(f.path)
        if (own.has(key) && !files.some((x) => x.key === key)) files.push({ key, path: f.path })
      }
      return {
        conversationId: h.conversationId, title: chooseTitle(h), provider: h.provider, projectCwd: h.projectCwd, machineId: h.machineId,
        live: h.isLive === 1, firstTs: h.firstTs, lastTs: h.lastTs, summary: h.summary, firstPrompt: h.firstPrompt, configId: h.configId, files,
      }
    },

    renameConversation(conversationId, name) {
      const text = labelText(name)
      if (stmtNameSet.run(text === '' ? null : text, conversationId).changes === 0) return null
      const h = stmtPlaceHead.get(conversationId) as Parameters<typeof chooseTitle>[0]
      return { title: chooseTitle(h) }
    },

    exportList(olderThan) {
      const rows = (olderThan === undefined ? stmtExportList.all() : stmtExportOlder.all({ cutoff: olderThan })) as Array<Parameters<typeof chooseTitle>[0] & { conversationId: number; firstTs: number }>
      return rows.map((r) => ({ conversationId: r.conversationId, title: chooseTitle(r), firstTs: r.firstTs }))
    },

    storage(now) {
      const empty: LogsStorage = { bytes: fileShape().bytes, conversations: 0, ready: false, older: { 365: 0, 90: 0, 30: 0 } }
      if (metaValue('conversations') !== 'done') return empty
      const cut = (d: (typeof KEEP_DAYS)[number]): number => keepCutoff(d, now)
      const row = stmtStorageCounts.get({ c365: cut(365), c90: cut(90), c30: cut(30) }) as { n: number; d365: number; d90: number; d30: number }
      return { bytes: empty.bytes, conversations: row.n, ready: true, older: { 365: row.d365, 90: row.d90, 30: row.d30 } }
    },

    indexClock(now, ranMs) {
      const next = nextIndexClock(readIndexClock(metaValue('clock')), now, ranMs)
      stmtMetaSet.run('clock', JSON.stringify(next))
      return next
    },

    pruneOlderThan(cutoff, maxConversations, gone) {
      let deleted = 0
      let deletedMessages = 0
      if (metaValue('conversations') !== 'done') return { deleted, deletedMessages, more: false }
      const limit = Math.max(1, Math.floor(maxConversations))
      const ids = stmtOlderIds.all({ cutoff, limit }) as Array<{ convId: number }>
      for (const { convId } of ids) {
        // Told before the rows go: what is noted then stands whatever stops the delete half way.
        gone?.(this.conversationKeys(convId))
        const res = runDeleteConversation(convId)
        // a conversation that turned live between the read and the delete is refused by deleteConversation itself
        if (res.deleted) { deleted++; deletedMessages += res.deletedMessages }
      }
      // no progress (every candidate refused) ends the chain, so a conversation that cannot go never spins it
      return { deleted, deletedMessages, more: deleted > 0 && ids.length === limit }
    },

    conversationDetail(conversationId) {
      // While the build runs a conversation the list shows opens too (WAIT42 PR 4): what is built of it so far.
      const head = stmtDetailHead.get(conversationId) as
        | { conversationId: number; provider: string; projectCwd: string | null; machineId: string | null; sessionId: string | null
            firstTs: number; lastTs: number; nPrompt: number; nReply: number; nTool: number; isLive: number }
        | undefined
      if (!head) return null
      const spans = stmtDetailSpans.all(conversationId) as Array<{ runId: number; fromIdx: number; toIdx: number | null; startTs: number; accountEmail: string | null }>
      const runs = new Set<number>()
      const accounts: string[] = []
      let activeMs = 0
      for (const s of spans) {
        runs.add(s.runId)
        if (s.accountEmail && !accounts.includes(s.accountEmail)) accounts.push(s.accountEmail)
        const last = stmtSpanLastTs.get({ runId: s.runId, from: s.fromIdx, to: s.toIdx ?? Number.MAX_SAFE_INTEGER }) as { ts: number } | undefined
        if (last && s.startTs >= 0 && last.ts > s.startTs) activeMs += last.ts - s.startTs
      }
      const byTool = new Map<string | null, number>()
      const byPath = new Map<string, number>()
      for (const c of stmtDetailCalls.all(conversationId) as Array<{ name: string | null; path: unknown; n: number }>) {
        byTool.set(c.name, (byTool.get(c.name) ?? 0) + c.n)
        if (c.path !== null && c.path !== undefined) byPath.set(String(c.path), (byPath.get(String(c.path)) ?? 0) + c.n)
      }
      // most used first, a tie by name as the database orders text (by its bytes; a call with no name first)
      const byBytes = (a: string, b: string): number => (a === b ? 0 : Buffer.compare(Buffer.from(a), Buffer.from(b)))
      const tools = [...byTool].sort((a, b) => b[1] - a[1] || byBytes(a[0] ?? '', b[0] ?? '')).map(([name, count]) => ({ name: name ?? 'tool', count }))
      const files = [...byPath].sort((a, b) => b[1] - a[1] || byBytes(a[0], b[0])).slice(0, CONVERSATION_FILES_MAX).map(([path, count]) => ({ path, count }))
      const nFile = byPath.size
      // the chip's count is the list's own total, so the two (and Chat's folds) never disagree; a count an older build stored is not read
      const nTool = tools.reduce((n, t) => n + t.count, 0)
      const fileKeys = (stmtDetailKeys.all(conversationId) as Array<{ fileKey: string }>).map((k) => k.fileKey)
      return {
        facts: {
          conversationId: head.conversationId, provider: head.provider, projectCwd: head.projectCwd, machineId: head.machineId, sessionId: head.sessionId,
          live: head.isLive === 1, firstTs: head.firstTs, lastTs: head.lastTs, nPrompt: head.nPrompt, nReply: head.nReply, nTool,
          nFile, activeMs, runs: runs.size, accounts, fileKeys,
        },
        tools,
        files,
      }
    },

    deleteConversation(conversationId) {
      return runDeleteConversation(conversationId)
    },

    conversationKeys(conversationId) {
      const rows = conversationId === undefined
        ? sqlite.prepare('SELECT fileKey FROM conversation_files').all()
        : sqlite.prepare('SELECT fileKey FROM conversation_files WHERE convId = ?').all(conversationId)
      return (rows as Array<{ fileKey: string }>).map((r) => r.fileKey)
    },

    deleteMachine(machineId) {
      if (!machineId) return 0
      return sqlite.transaction(() => {
        sqlite.prepare("UPDATE runs SET status = 'stopped', endedAt = COALESCE(endedAt, startedAt) WHERE machineId = ? AND status = 'running'").run(machineId)
        const convs = sqlite.prepare('SELECT convId FROM conversations WHERE machineId = ?').all(machineId) as Array<{ convId: number }>
        let deleted = 0
        for (const { convId } of convs) if (runDeleteConversation(convId).deleted) deleted++
        sqlite.prepare('DELETE FROM runs WHERE machineId = ?').run(machineId)
        return deleted
      })()
    },

    clearAll() {
      return runClearAll()
    },

    ingestStats(sessionId) {
      const open = stmtLatestOpenRun.get(sessionId) as { runId: number } | undefined
      const run = open ?? (stmtLatestRun.get(sessionId) as { runId: number } | undefined)
      if (!run) return null
      const transcripts = stmtTranscriptsForRun.all(run.runId) as {
        path: string
        status: string
        ord: number
      }[]
      const { c } = stmtCountMessagesForRun.get(run.runId) as { c: number }
      return { transcripts, messageCount: c }
    },

    checkpoint() {
      // exec runs it to the end (pragma() would stop after one page).
      sqlite.exec('PRAGMA incremental_vacuum')
      sqlite.pragma('wal_checkpoint(TRUNCATE)')
    },

    cleanupStep(maxIds) {
      const state = metaValue('cleanup')
      if (state !== 'pending') return { state: state === 'vacuum' ? 'vacuum' : 'done', removed: 0 }
      return runCleanupStep(maxIds)
    },

    reclaimSpace(hasRoom) {
      const atVacuum = metaValue('cleanup') === 'vacuum'
      const before = fileShape()
      let needBytes = 0
      if (Number(sqlite.pragma('auto_vacuum', { simple: true })) === 2) {
        // Already set to give space back: no copy of the file, no room to ask for.
        sqlite.exec('PRAGMA incremental_vacuum')
      } else {
        needBytes = 2 * before.keptBytes + VACUUM_MARGIN_BYTES
        if (!hasRoom(needBytes)) return { state: 'no-room', bytesBefore: before.bytes, bytesAfter: before.bytes, needBytes }
        sqlite.exec('PRAGMA auto_vacuum = INCREMENTAL')
        sqlite.exec('VACUUM')
      }
      // Marked before the log is flushed, so the flush leaves nothing behind it.
      if (atVacuum) stmtMetaSet.run('cleanup', 'done')
      sqlite.pragma('wal_checkpoint(TRUNCATE)')
      return { state: 'done', bytesBefore: before.bytes, bytesAfter: fileShape().bytes, needBytes }
    },

    buildStep(maxRuns, deps, pace) {
      return runBuildStep(maxRuns, deps, pace)
    },

    conversationsBuilt() {
      return metaValue('conversations') === 'done'
    },

    sessionActivity() {
      return stmtSessionActivity.all() as Array<{ sessionId: string; lastActive: number; projectCwd: string | null; provider: string }>
    },


    upsertSessionConversation(row) {
      // A synced commit. With WAL and synchronous=NORMAL a
      // commit is safe from an app crash but not from an OS crash or power
      // loss; FULL syncs the WAL at this commit. Set before the transaction
      // begins, and put back after it ends.
      sqlite.pragma('synchronous = FULL')
      try {
        runUpsertSessionConversation(row)
      } finally {
        sqlite.pragma('synchronous = NORMAL')
      }
    },

    getSessionConversation(sessionId: string) {
      const row = stmtGetSessionConversation.get(sessionId) as
        | { uuid: string; path: string; updatedAt: number }
        | undefined
      return row ?? null
    },

    close() {
      sqlite.close()
    },
  }
}
