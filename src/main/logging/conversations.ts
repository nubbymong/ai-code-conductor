/**
 * conversations.ts: the pure parts of the conversation model of the logs index
 * (lane LOGS40). A conversation is a harness file and every run that wrote it,
 * with any file that carries on from it. The database keeps it as spans over
 * the stored rows (transcripts-db.ts); the rules that decide where a row goes
 * live here, with no database and no harness name, so the one-time build and the
 * live upkeep use the same ones.
 *
 * THE COPY RULE. Within one conversation a row whose time is at or before the
 * conversation's last time is a copy when it comes from a run other than the one
 * that wrote the last shown row: a new tab that resumes a conversation replays it,
 * and the replay is the copy. A run that has just begun, or that is beside another
 * run writing the same file, is in that case; a run that carries on after its own
 * rows is not, whatever the times of its rows (one assistant message gives several
 * rows at one time). So a continuation in the same session makes none, and the
 * shown spans of a conversation never overlap in time. A divider (a row of role
 * system, kind clear) says when a file changed, not when something was said: it
 * takes no time of its own and is never a copy by itself.
 *
 * THE JOIN RULE. A new file joins an existing conversation of the same harness
 * and project folder when, among its first rows, at least JOIN_MIN_MATCHES equal
 * rows (same role, time and words) are found there, at least one of them text.
 *
 * Pure; no default export (project convention).
 */

/** How many of a new file's first rows the join rule looks at. */
export const JOIN_SCAN_ROWS = 50
/** How many equal rows make a join. */
export const JOIN_MIN_MATCHES = 3
/** The words a prompt needs to name a conversation. */
export const TITLE_MIN_WORDS = 6
/** The most characters of a first prompt or a harness title that are kept. */
export const TITLE_MAX_CHARS = 200
/** The most characters of a harness summary that are kept. */
export const SUMMARY_MAX_CHARS = 2000

/** A row as the placement rules read it. */
export interface PlacedRow {
  idx: number
  ts: number
  role: string
  kind: string
}

/** How many of the leading rows are copies: those at or before `lastTs` (the
 *  conversation's last time before this stretch; -1 when it has none). The
 *  count stops at the first row after it. */
export function leadingCopies(rows: ReadonlyArray<{ ts: number }>, lastTs: number): number {
  if (lastTs < 0) return 0
  let n = 0
  while (n < rows.length && rows[n].ts <= lastTs) n++
  return n
}

/** A divider or a label (a row of role system, kind clear): it is not something said, so it
 *  takes no time of its own. */
export function isClearRow(row: { role: string; kind: string }): boolean {
  return row.role === 'system' && row.kind === 'clear'
}

/** The last part of a folder path on either kind of separator; '' for none. */
export function folderLabel(cwd: string | null | undefined): string {
  if (!cwd) return ''
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : ''
}

/** A row that ends a part of a run: the divider where its file changed (role
 *  'system', kind 'clear', no content). One that carries a label (a stretch not
 *  indexed) lies inside one file and is not one. */
export function isRotationDivider(row: { role: string; kind: string; content?: string | null }): boolean {
  return row.role === 'system' && row.kind === 'clear' && (row.content ?? '') === ''
}

/** A run's rows in the parts its files wrote, in order: a part ends with the
 *  divider that closed it (the divider is its last row). `keepTrailing` keeps
 *  an empty last part (a run still writing, whose newest file has no row yet). */
export function splitParts<T>(rows: readonly T[], isDivider: (row: T) => boolean, keepTrailing = false): T[][] {
  const parts: T[][] = []
  let cur: T[] = []
  for (const r of rows) {
    cur.push(r)
    if (isDivider(r)) {
      parts.push(cur)
      cur = []
    }
  }
  if (cur.length > 0 || (keepTrailing && parts.length > 0)) parts.push(cur)
  return parts
}

/** Which of a run's files wrote each part: the part's own number, in the order
 *  the run bound them; a part past the last one (a return to an earlier file,
 *  which the run holds only once) goes to the first, and is said to be so. */
export function pairParts(partCount: number, fileCount: number): Array<{ file: number; defaulted: boolean }> {
  const out: Array<{ file: number; defaulted: boolean }> = []
  for (let i = 0; i < partCount; i++) out.push(i < fileCount ? { file: i, defaulted: false } : { file: 0, defaulted: true })
  return out
}

/** The words of a prompt, for the title rule. */
export function wordCount(text: string): number {
  const t = text.trim()
  return t === '' ? 0 : t.split(/\s+/).length
}

/** Whether a prompt says something: TITLE_MIN_WORDS words or more. */
export function isNamingPrompt(text: string): boolean {
  return wordCount(text) >= TITLE_MIN_WORDS
}

/** A text kept for a label: collapsed white space, cut at `max` without
 *  splitting a surrogate pair. */
export function labelText(text: string, max = TITLE_MAX_CHARS): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  let cut = max
  const last = t.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut--
  return t.slice(0, cut)
}

/** The title a conversation has when nothing names it. */
export const UNTITLED = 'Conversation'

/** What a conversation is called: the name given, else the harness's own
 *  title, else the first prompt that says something (six words or more), else
 *  the first prompt of any length, else the last run's config label, else the
 *  project's folder. Never empty. */
export function chooseTitle(f: {
  name?: string | null
  harnessTitle?: string | null
  firstPrompt?: string | null
  anyPrompt?: string | null
  configLabel?: string | null
  projectCwd?: string | null
}): string {
  for (const v of [f.name, f.harnessTitle, f.firstPrompt, f.anyPrompt, f.configLabel, folderLabel(f.projectCwd)]) {
    const t = typeof v === 'string' ? v.trim() : ''
    if (t) return t
  }
  return UNTITLED
}

/** Whether the rows a new file shares with a conversation make a join: enough
 *  of them, one at least a prompt or a reply. */
export function decideJoin(matches: ReadonlyArray<{ isText: boolean }>): boolean {
  return matches.length >= JOIN_MIN_MATCHES && matches.some((m) => m.isText)
}

/** The key two equal rows share before their words are compared. */
export function rowKey(role: string, ts: number): string {
  return `${role}|${ts}`
}
