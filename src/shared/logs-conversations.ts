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
  /** WAIT42 PR 4: while it builds, how many runs are taken in (done) out of how many the file had when the build began
   *  (total, counted once). Absent once it is built, and from a worker that has not taken a step yet. */
  done?: number
  total?: number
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
 * Where a conversation lives and what the actions on it read (main's, and the log worker's: a path
 * of a file is in it, so it is never sent on to a page). files: the harness files the conversation
 * is made of, the newest first, each with the key the harness gives it (its id).
 */
export interface ConversationPlace {
  conversationId: number
  title: string
  provider: string
  projectCwd: string | null
  machineId: string | null
  live: boolean
  firstTs: number
  lastTs: number
  /** The summary the harness wrote, if it kept one. */
  summary: string | null
  firstPrompt: string | null
  /** The config the conversation's last run ran on (null when that run had none). */
  configId: string | null
  files: Array<{ key: string; path: string }>
}

/** One conversation Export all writes. */
export interface ExportListEntry { conversationId: number; title: string; firstTs: number }

/**
 * What a page needs to resume a conversation, from main (never a path of a file). uuid: the id of
 * the newest file (null when there is none, or it is not an id a harness resumes by); cwd: the
 * folder it lives in; configId: the config its last run ran on; fileThere: the file is still on
 * this computer. startText: only when it is gone, what a new tab opens with instead.
 */
export interface ResumeTarget {
  uuid: string | null
  cwd: string | null
  configId: string | null
  provider: string
  machineId: string | null
  fileThere: boolean
  /** Only when the file is gone and the conversation is on this computer: whether the harness's launch keeps the opening text of a Start from this (it does not on every harness yet). */
  canStartFrom?: boolean
  startText?: string
  /** Only on the press, for a file that is there, on a harness that reads it: the conversation may have had full access last (#852). */
  fullAccess?: boolean
}

/** The format of an export: Markdown or JSON through a save dialog, or the text on the clipboard (the lines Plain shows). */
export type ExportFormat = 'markdown' | 'json' | 'text'

/** What an export asks: one conversation by its id, or all of them (Markdown, into a folder). names: the harnesses' names for the lines of a reply (a provider id to its name). */
export type ExportRequest =
  | { conversationId: number; format: ExportFormat; names?: Record<string, string> }
  | { all: true; format: 'markdown'; names?: Record<string, string>; /** LOGS40 PR 4: only the conversations older than this (Export first, before Keep for deletes them). */ olderThanDays?: 365 | 90 | 30 }

/**
 * What an export did: files written (one, or one for each conversation of an Export all, with the number
 * that could not be written when there were some), text copied, the dialog cancelled, no such conversation,
 * or an Export all already running (one at a time).
 */
export type ExportResult = { written: number; failed?: number } | { copied: true } | { cancelled: true } | { missing: true } | { busy: true }

/** Open project folder: opened, the folder is gone (or is not one this computer can open), or the conversation is on another machine. */
export type OpenFolderResult = { opened: true } | { missing: true } | { otherMachine: true }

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
  /** WAIT42 PR 4: how far the one-time build is (count 0, sessionId ''): at most four a second, and only while a Transcripts
   *  view is on screen. */
  building?: { done: number; total: number }
}
