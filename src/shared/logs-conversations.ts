/**
 * logs-conversations.ts: what the Logs page and the log worker say to each other
 * about conversations (LOGS40). Types and two bounds, nothing else: the worker's
 * database, the IPC handlers, the preload bridge and the renderer all read this one
 * file, so the shapes cannot drift apart.
 *
 * A conversation is the unit the page lists: one harness file and every run that
 * wrote it (see architecture/decisions, ADR-060). It is kept as spans over runs; a
 * span is a stretch of a run's rows, shown or a copy of what an earlier run
 * already showed.
 */

/** How the list is grouped (the chips of the page: Recent, Projects, Machines, Accounts, Dates). */
export const CONVERSATION_BY = ['recent', 'projects', 'machines', 'accounts', 'dates'] as const
export type ConversationBy = (typeof CONVERSATION_BY)[number]

/** The most conversations a page of the list holds, and the most hits a search answers. */
export const CONVERSATIONS_PAGE_MAX = 200

/**
 * One group of the list. key: 'live' or a day (YYYY-MM-DD, local time) for recent
 * and dates, the project folder's key, the machine id ('' is this computer), the
 * account ('' is none). name: the project folder, the machine id or the account;
 * null where the key says it all. count: conversations in it (those with a reply
 * only); live: how many of them are being written. isHome: the project group is the
 * home folder (only the worker knows which folder that is).
 */
export interface ConversationGroup {
  key: string
  name: string | null
  count: number
  live: number
  lastTs: number
  isHome?: boolean
}

/** The groups, and whether the one-time build of the conversations is still running (then there are none). */
export interface ConversationGroups {
  building: boolean
  groups: ConversationGroup[]
}

/** The row a page of the list ends on: where the next page starts. */
export interface ConversationPageBefore {
  lastTs: number
  conversationId: number
}

/** One row of the list. */
export interface ConversationRow {
  conversationId: number
  title: string
  provider: string
  projectCwd: string | null
  machineId: string | null
  accountEmail: string | null
  sessionId: string | null
  nPrompt: number
  nReply: number
  nTool: number
  firstTs: number
  lastTs: number
  live: boolean
}

/** A place in a conversation the outline marks: a prompt, or where a run took it up again. */
export interface OutlineItem {
  kind: 'prompt' | 'resume'
  runId: number
  idx: number
  ts: number
}

/**
 * A search hit, placed in the conversation it is read in. A row that was only read
 * again (a copy) is never a hit.
 */
export interface PlacedHit {
  runId: number
  idx: number
  conversationId: number
  ts: number
  role: string
  provider: string
  projectCwd: string | null
  machineId: string | null
  snippet: string
}

/** The answer to deleting a conversation: refused (deleted false) while it is live. */
export interface DeleteConversationResult {
  deleted: boolean
  deletedRuns: number
  deletedMessages: number
}

/**
 * The push when a tailed transcript appends rows (count), when a session's file is
 * bound with nothing stored yet (count 0), and once when the one-time build ends
 * (built). conversationId: the conversation the rows went into, when they were placed.
 */
export interface LogsNewMessages {
  sessionId: string
  configId: string | null
  count: number
  conversationId?: number | null
  built?: true
}
