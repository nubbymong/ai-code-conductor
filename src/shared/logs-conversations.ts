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
 * One group of the list. key: for recent, 'live', a day (YYYY-MM-DD, local time) of
 * the last seven days, or 'earlier' for everything older; for dates, a day (the last
 * seven days and the rest of this month) or a month (YYYY-MM) for the older ones;
 * else the project folder's key, the machine id ('' is this computer), the account
 * ('' is none). name: the project folder, the machine id or the account;
 * null where the key says it all. count: conversations in it (those with a reply
 * only); live: how many of them are being written. isHome: the project group is the
 * home folder (only the worker knows which folder that is). The groups of one
 * grouping never share a conversation, so their counts add up to the list's total.
 */
export interface ConversationGroup {
  key: string
  name: string | null
  count: number
  live: number
  lastTs: number
  isHome?: boolean
}

/**
 * The groups, and whether the one-time build of the conversations is still running
 * (then there are none). failed: the build stopped on an error and is not running;
 * asking again with retry (see logs2 conversationGroups) starts it again.
 */
export interface ConversationGroups {
  building: boolean
  failed?: boolean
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
  /** The project is the home folder (the list names it 'Home folder'), as a project group's isHome says. */
  projectIsHome?: boolean
}

/** A place in a conversation the outline marks. */
export interface OutlinePlace {
  runId: number
  idx: number
  ts: number
}

/** The outline of a conversation: where each of the reader's prompts stands, and where a run took it up again. */
export interface ConversationOutline {
  prompts: OutlinePlace[]
  resumes: OutlinePlace[]
}

/** One mark of the outline strip, in reading order (the two lists of the answer, merged by time). */
export interface OutlineItem extends OutlinePlace {
  kind: 'prompt' | 'resume'
}

/** The most files an open conversation lists (its count of files is the whole count). */
export const CONVERSATION_FILES_MAX = 500

/**
 * What the head of an open conversation says (LOGS40), counted over the spans that are
 * shown, never over the copies a run that read the file again stored. activeMs: the time
 * each shown stretch ran, added up (the time from the first row to the last would count
 * the days nobody was there). accounts: the accounts that wrote it, in order of first use.
 * fileKeys: the harness files it is made of (the cost is read through them).
 */
export interface ConversationDetailFacts {
  conversationId: number
  provider: string
  projectCwd: string | null
  machineId: string | null
  sessionId: string | null
  live: boolean
  firstTs: number
  lastTs: number
  nPrompt: number
  nReply: number
  nTool: number
  nFile: number
  activeMs: number
  runs: number
  accounts: string[]
  fileKeys: string[]
  /** The project is the home folder (the head names it 'Home folder'). */
  projectIsHome?: boolean
}

/** A tool and how often it ran, or a file and how often an edit tool touched it. */
export interface ConversationToolCount { name: string; count: number }
export interface ConversationFileCount { path: string; count: number }

/** An open conversation's facts, and its Tools and Files lists. */
export interface ConversationDetail {
  facts: ConversationDetailFacts
  tools: ConversationToolCount[]
  files: ConversationFileCount[]
}

/** What names a conversation the page has not read a group row of: its id, its title, whether it is live. */
export interface ConversationRef {
  conversationId: number
  title: string
  live: boolean
}

/** The two characters that mark the matched words of a snippet. Control characters, so
 *  the brackets, quotes and tags a transcript holds are never read as marks. */
export const SNIPPET_MARK_OPEN = '\u0001'
export const SNIPPET_MARK_CLOSE = '\u0002'

/**
 * A search hit, placed in the conversation it is read in. A row that was only read
 * again (a copy) is never a hit. title and live are the conversation's, so the page
 * can head it at once.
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
  /** The line, with the matched words between SNIPPET_MARK_OPEN and SNIPPET_MARK_CLOSE. */
  snippet: string
  title: string
  live: boolean
  projectIsHome?: boolean
}

/**
 * The answer to deleting a conversation: it went (deleted), or it was refused because
 * it is being written (live), or there was none.
 */
export type DeleteConversationResult =
  | { deleted: true; deletedRuns: number; deletedMessages: number }
  | { deleted: false; live: true }
  | { deleted: false }

/**
 * The push when a tailed transcript appends rows (count), when a session's file is
 * bound with nothing stored yet (count 0), and once when the one-time build ends,
 * with a list or with the failure to make it (built). conversationId: the conversation
 * the rows went into, when they were placed. mergedFrom: the conversation that was
 * joined into it by these rows (it no longer exists: a page that had it open follows).
 */
export interface LogsNewMessages {
  sessionId: string
  configId: string | null
  count: number
  conversationId?: number | null
  mergedFrom?: number | null
  built?: true
}
