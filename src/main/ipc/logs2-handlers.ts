/**
 * logs2-handlers.ts — Logs v2 read-surface IPC (the transcript-chat viewer).
 *
 * Every channel is Zod-validated HERE (invalid args reject BEFORE the supervisor
 * is touched) then routed through getLogSupervisor().query(kind, args) — the
 * single forked transcripts worker. This file NEVER imports transcripts-db /
 * transcripts-worker (better-sqlite3 lives only in the fork); it only reaches the
 * worker through the supervisor's promise-based query() (15 s timeout, can't hang).
 *
 * The kinds map onto the worker's handleQuery() switch (transcripts-worker.ts):
 *   conversation-groups, conversations, outline, conversation-for-session,
 *   read-messages, search, delete-conversation, clear-all, ingest-stats. Scope is
 *   flattened into args ({conversationId}) because the worker's scopeFromArgs()
 *   reads args.conversationId directly. The actions on a conversation (Resume,
 *   Export, Rename, Open project folder) are in logs2-actions.ts.
 *
 * LOGS2_NEW_MESSAGES is a PUSH: at registration we subscribe to the supervisor's
 * new-messages fan-out and forward each event to the renderer's webContents
 * (mirrors the emitToWindow pattern in index.ts) so the open chat view live-tails.
 *
 * No default export (project convention).
 */
import { ipcMain, BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { CONVERSATION_BY, CONVERSATIONS_PAGE_MAX } from '../../shared/logs-conversations'
import { closedLogIndex, getLogSupervisor, getTranscriptBinder } from '../logging/logging-service'
import { closedIndexBytes, deleteClosedIndex } from '../logging/closed-index'
import { appMachineConversations } from '../logging/machine-conversations'
import { rememberSessionName, forgetSessionName, writeNameSidecar, nodeNameSidecarDeps, writeRealmNameSidecar, nodeRealmNameFs } from '../logging/session-name-sidecar'
import { getCodexLogBinder } from '../logging/codex-log-binder'
import { detectOldLogArtifacts, executeWipe } from '../logging/logs-wipe'
import { logInfo, logError } from '../debug-logger'
import { appWindowSender } from './trusted-sender'
import { registerLogs2Actions } from './logs2-actions'
import { isProviderId } from '../../shared/providers/ids'
import { tryGetProvider } from '../providers/core'
import { onRendererLeave } from './renderer-leave'

// ---------------------------------------------------------------------------
// Bounds + Zod schemas
// ---------------------------------------------------------------------------

const READ_LIMIT_MAX = 1000
const SEARCH_LIMIT_MAX = CONVERSATIONS_PAGE_MAX

/** A conversation, by its id. Messages are read by conversation only (LOGS40): the Logs page
 *  and a tab's pane both name the conversation; a scope by session or by config is refused. */
const scopeSchema = z.object({ conversationId: z.number().int().positive() }).strict()

const bySchema = z.enum(CONVERSATION_BY)
const conversationGroupsSchema = z.object({ by: bySchema, retry: z.boolean().optional() }).strict()
const conversationsSchema = z
  .object({
    by: bySchema,
    key: z.string().max(500),
    before: z.object({ lastTs: z.number().int(), conversationId: z.number().int().positive() }).strict().optional(),
    limit: z.number().int().min(1).max(CONVERSATIONS_PAGE_MAX),
  })
  .strict()
const conversationIdSchema = z.object({ conversationId: z.number().int().positive() }).strict()

/** anchor: the literal 'tail' or an explicit {runId, idx} message address. */
const anchorSchema = z.union([
  z.literal('tail'),
  z.object({ runId: z.number().int(), idx: z.number().int() }).strict(),
])

const readMessagesSchema = z
  .object({
    scope: scopeSchema,
    anchor: anchorSchema.optional(),
    dir: z.enum(['older', 'newer']).optional(),
    limit: z.number().int().positive().max(READ_LIMIT_MAX).optional(),
  })
  .strict()


const searchSchema = z
  .object({
    query: z.string().min(1).max(500),
    limit: z.number().int().positive().max(SEARCH_LIMIT_MAX).optional(),
  })
  .strict()


const renameSessionSchema = z
  .object({ sessionId: z.string().min(1).max(200), configLabel: z.string().max(200), customName: z.string().max(200).optional() })
  .strict()

const ingestStatusSchema = z.object({ sessionId: z.string().min(1).max(200) }).strict()


const followSchema = z.object({ on: z.boolean() }).strict()

/** LOGS40 PR 4: Size and Reclaim space take no argument at all: main reads and compacts its own file. */
const noArgs = z.tuple([])
/** LOGSDEL40: what Size answers with no log service: the bytes of the index files, no count (nothing is open to count), and `closed`. */
const CLOSED_STORAGE = { conversations: 0, ready: false, closed: true as const, older: { 365: 0, 90: 0, 30: 0 } }
/** Reclaim space compacts the whole file in the worker: given its own time, not the usual 15 s. */
const RECLAIM_TIMEOUT_MS = 10 * 60_000

// ---------------------------------------------------------------------------
// Supervisor query helper
// ---------------------------------------------------------------------------

/** Route through the supervisor only. Rejects fast when it is absent so the
 *  renderer never hangs. */
async function q(kind: string, args: Record<string, unknown>): Promise<unknown[]> {
  const sup = getLogSupervisor()
  if (!sup) throw new Error('transcripts service not running')
  return sup.query(kind, args)
}

/** LOGSDEL40: a list of file names for app.log (names only, from main's own error: never a path, never the system's message). */
const namesOf = (v: unknown): string => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').join(', ') : '') || '(none)'

/** Why a closed-index call stopped, for app.log: main's own reason and the system's code, never a path or the system's message. */
const stoppedBecause = (e: { reason?: unknown; code?: unknown } | null): string => `${typeof e?.reason === 'string' ? e.reason : 'failed'}${typeof e?.code === 'string' ? ` ${e.code}` : ''}`

/** Delete all with no log service: the index files of main's own path. Stops at a file in use; the answer to the renderer carries no path. */
async function clearClosedIndex(dbPath: string): Promise<void> {
  try {
    const { removed } = await deleteClosedIndex(dbPath)
    logInfo(`[logs2] Delete all with no log service removed: ${namesOf(removed)}`)
  } catch (err) {
    const e = err as { reason?: unknown; code?: unknown; removed?: unknown; left?: unknown } | null
    logError(`[logs2] Delete all with no log service stopped (${stoppedBecause(e)}): removed ${namesOf(e?.removed)}; left ${namesOf(e?.left)}`)
    throw new Error('The index could not be deleted.')
  }
}

/** Size with no log service: the bytes of the index files of main's own path. A refusal rejects, says no path, and is written to the log as a refused Delete all is. */
async function closedStorage(dbPath: string): Promise<{ bytes: number } & typeof CLOSED_STORAGE> {
  try {
    return { bytes: await closedIndexBytes(dbPath), ...CLOSED_STORAGE }
  } catch (err) {
    logError(`[logs2] Size with no log service stopped (${stoppedBecause(err as { reason?: unknown; code?: unknown } | null)})`)
    throw new Error('The size of the index could not be read.')
  }
}

/**
 * P3.12 round 1: every logs2 channel answers only the app's own window, its
 * main frame, by the same check as the account handlers (trusted-sender.ts).
 * A request from anywhere else is refused (the promise rejects) before any
 * argument is read.
 */
function handleFromApp(
  getWindow: () => BrowserWindow | null,
): (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => void {
  const trusted = appWindowSender(getWindow)
  return (channel, fn) => {
    ipcMain.handle(channel, async (e, ...args) => {
      if (!trusted(e)) throw new Error('That request was not accepted.')
      return fn(e, ...args)
    })
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/** `isCodexSession`: whether the pty manager runs `sessionId` as a Codex
 *  session now (P3.12 round 1, Q1: only such a session's rename takes the
 *  Codex binder's path). */
export function registerLogs2Handlers(getWindow: () => BrowserWindow | null, isCodexSession: (sessionId: string) => boolean): void {
  const handle = handleFromApp(getWindow)
  handle(IPC.LOGS2_CONVERSATION_GROUPS, async (_e, args: unknown) => {
    const { by, retry } = conversationGroupsSchema.parse(args)
    const rows = await q('conversation-groups', { by, ...(retry ? { retry: true } : {}) })
    return rows[0] ?? { building: true, groups: [] }
  })

  handle(IPC.LOGS2_CONVERSATIONS, async (_e, args: unknown) => {
    return q('conversations', { ...conversationsSchema.parse(args) })
  })

  handle(IPC.LOGS2_OUTLINE, async (_e, args: unknown) => {
    const { conversationId } = conversationIdSchema.parse(args)
    const rows = await q('outline', { conversationId })
    return rows[0] ?? { prompts: [], resumes: [] }
  })

  // The head of an open conversation: its facts, and its Tools and Files lists. Read only.
  handle(IPC.LOGS2_CONVERSATION, async (_e, args: unknown) => {
    const { conversationId } = conversationIdSchema.parse(args)
    const rows = await q('conversation-detail', { conversationId })
    return rows[0] ?? null
  })

  handle(IPC.LOGS2_CONVERSATION_FOR_SESSION, async (_e, args: unknown) => {
    const { sessionId } = ingestStatusSchema.parse(args)
    const rows = await q('conversation-for-session', { sessionId })
    return rows[0] ?? null
  })

  handle(IPC.LOGS2_READ_MESSAGES, async (_e, args: unknown) => {
    const { scope, anchor, dir, limit } = readMessagesSchema.parse(args)
    return q('read-messages', {
      ...scope,
      anchor: anchor ?? 'tail',
      dir: dir ?? 'older',
      limit: limit ?? 200,
    })
  })

  handle(IPC.LOGS2_SEARCH, async (_e, args: unknown) => {
    const { query, limit } = searchSchema.parse(args)
    return q('search', { query, limit: limit ?? 50 })
  })

  handle(IPC.LOGS2_DELETE_CONVERSATION, async (_e, args: unknown) => {
    const { conversationId } = conversationIdSchema.parse(args)
    const rows = await q('delete-conversation', { conversationId })
    return rows[0] ?? { deleted: false }
  })

  // No argument (LOGSDEL40): with no log service main deletes the files of ITS OWN path, so a path, an age or anything else is refused
  // before a file is touched. With a service it is the worker's own clear, as before.
  handle(IPC.LOGS2_CLEAR_ALL, async (_e, ...args: unknown[]) => {
    noArgs.parse(args)
    const closed = closedLogIndex()
    if (closed !== null) {
      const drop = (): Promise<void> => clearClosedIndex(closed)
      // 2.1.3-beta.44: the copies of other machines' conversations hold words of it too, and no worker is there to note them.
      await (appMachineConversations()?.deleteAll(drop) ?? drop())
      return { deletedRuns: 0, deletedMessages: 0 }
    }
    await appMachineConversations()?.deletedAll()
    const rows = await q('clear-all', {})
    return rows[0] ?? { deletedRuns: 0, deletedMessages: 0 }
  })

  // LOGS40 PR 4 (Settings, Logs group): the index's size and the counts Keep for names, and Reclaim space. No argument.
  handle(IPC.LOGS2_STORAGE, async (_e, ...args: unknown[]) => {
    noArgs.parse(args)
    const closed = closedLogIndex()
    if (closed !== null) return closedStorage(closed)
    const rows = await q('storage', {})
    return rows[0] ?? { bytes: 0, conversations: 0, ready: false, older: { 365: 0, 90: 0, 30: 0 } }
  })

  handle(IPC.LOGS2_RECLAIM, async (_e, ...args: unknown[]) => {
    noArgs.parse(args)
    const sup = getLogSupervisor()
    if (!sup) throw new Error('transcripts service not running')
    const rows = await sup.query('reclaim', {}, RECLAIM_TIMEOUT_MS)
    return rows[0] ?? { before: 0, after: 0 }
  })

  // The actions on a conversation: what Resume needs, Export, Rename, Open project folder (each by the id alone).
  registerLogs2Actions(handle, q, getWindow, (provider) => isProviderId(provider) && tryGetProvider(provider)?.localLaunch?.carriesStartFrom === true,
    (provider, file) => (isProviderId(provider) ? tryGetProvider(provider)?.localLaunch?.conversationMayHaveFullAccess?.(file) : undefined))

  // Session rename: update the display label on the session's latest run so the
  // logs/history tab reflects the custom work name durably. Fire-and-forget post
  // (buffered in the supervisor); no-op when logging is disabled.
  handle(IPC.LOGS2_RENAME_SESSION, async (_e, args: unknown) => {
    const { sessionId, configLabel, customName } = renameSessionSchema.parse(args)
    getLogSupervisor()?.renameRun(sessionId, configLabel, customName)
    // #536: carry the user's OWN work name (customName, NOT the generic config
    // label) onto the transcript so it survives outside CCC and identifies the
    // conversation on resume. An empty customName is a real "cleared" signal and
    // removes the sidecar. Older preload builds omit customName → fall back to
    // configLabel. Remember it (the exact-bind callback writes it once the path is
    // known), and write now only against an EXACT bind — never a heuristic guess
    // (which in a shared folder could be a sibling card's transcript). Best-effort.
    const nameForSidecar = customName ?? configLabel
    // P3.12 (row 32): a Codex session's name file goes next to the rollout its
    // watcher claimed exactly (never an inferred or shared claim), inside its
    // realm and never through a link; else it is remembered for that claim.
    // Round 1 (Q1): only while the session runs as Codex (a tab respawned as
    // Claude takes Claude's path below).
    const codex = isCodexSession(sessionId) ? getCodexLogBinder() : null
    if (codex?.knows(sessionId)) {
      const exact = codex.exactRollout(sessionId)
      if (exact) {
        writeRealmNameSidecar(exact.path, exact.sessionsDir, nameForSidecar, nodeRealmNameFs)
        forgetSessionName(sessionId)
      } else {
        rememberSessionName(sessionId, nameForSidecar)
      }
      return { ok: true }
    }
    // The bind is kept with Logging off too (it says which conversation a tab is
    // on). A name file is a Logging write, so it is asked only while there is a
    // log service; else the name is remembered.
    const exactPath = getLogSupervisor() ? getTranscriptBinder()?.getExactResumeTarget(sessionId, 'name') : null
    if (exactPath) {
      // Already bound: write directly and DO NOT keep a pending entry — a lingering
      // one would bleed this name onto the next conversation this session binds
      // after a /clear rotates the uuid (adv review #536).
      writeNameSidecar(exactPath, nameForSidecar, nodeNameSidecarDeps)
      forgetSessionName(sessionId)
    } else {
      // Not bound yet: remember so onExactBind writes it once the path is known
      // (a blank name clears the pending entry).
      rememberSessionName(sessionId, nameForSidecar)
    }
    return { ok: true }
  })

  handle(IPC.LOGS2_INGEST_STATUS, async (_e, args: unknown) => {
    const { sessionId } = ingestStatusSchema.parse(args)
    const rows = await q('ingest-stats', { sessionId })
    return rows[0] ?? null
  })


  // 2.1.3-beta.39 (LG1): a Logs view is on screen, or none is. The renderer counts
  // its views and says so on the edges (lib/logs-follow.ts), so this is one hold
  // for the window: asked again it is the same hold, and the renderer leaving
  // (closed, crashed, reloaded) sends off for itself, so a page that cannot say
  // it left never keeps the log worker reading every second. Only the app
  // window's main frame is heard (handleFromApp), and only a boolean.
  let detachLeave: (() => void) | null = null
  const followOff = (): void => {
    const detach = detachLeave
    detachLeave = null
    detach?.()
    getLogSupervisor()?.setFollow(false)
  }
  handle(IPC.LOGS2_FOLLOW, async (e, args: unknown) => {
    const { on } = followSchema.parse(args)
    if (!on) { followOff(); return }
    const sup = getLogSupervisor()
    if (!sup || detachLeave) return
    sup.setFollow(true)
    detachLeave = onRendererLeave(e.sender, followOff)
  })

  // PUSH: forward the worker's new-messages fan-out to the renderer so the open
  // chat view can live-tail. Guarded against a destroyed window (mirrors
  // index.ts's emitToWindow). No-op when logging is disabled (no supervisor).
  const sup = getLogSupervisor()
  sup?.onNewMessages((e) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) {
      try { win.webContents.send(IPC.LOGS2_NEW_MESSAGES, e) } catch { /* window gone */ }
    }
  })
}

/**
 * Logs v2 first-run wipe. Deliberately NOT inside registerLogs2Handlers: that
 * runs after initLogging, and the wipe prompt must be registered before any
 * boot step ahead of it can throw and skip it.
 */
export function registerLogsWipeHandlers(getWindow: () => BrowserWindow | null): void {
  const handle = handleFromApp(getWindow)
  // The renderer drives a blocking confirm modal: it DETECTs at startup, and
  // only on the user's confirm does CONFIRM actually delete. Detection-driven +
  // idempotent (no marker file — once deleted nothing is detected). executeWipe
  // NEVER touches ~/.claude / the safety backup / the logging settings.
  handle(IPC.LOGS2_WIPE_DETECT, async () => {
    try {
      return detectOldLogArtifacts()
    } catch (err) {
      logError(`[logs2] wipe detect failed: ${(err as Error)?.message ?? err}`)
      return { present: false, totalBytes: 0, paths: [], settingsKeys: [] }
    }
  })
  handle(IPC.LOGS2_WIPE_CONFIRM, async () => {
    const res = executeWipe()
    logInfo(`[logs2] wiped ${res.deletedPaths.length} old log artifact(s), freed ${res.freedBytes} bytes, cleared keys: ${res.clearedKeys.join(', ') || '(none)'}`)
    return res
  })
}
