// The words and times of the Logs list (LOGS40): what a day, a group, an age and a
// count are called, and where a match's marked words are. Pure functions, no
// state: the list and the outline read them, and so does their test.
import { SNIPPET_MARK_CLOSE, SNIPPET_MARK_OPEN } from '../../../shared/logs-conversations'
import type { ConversationBy, ConversationGroup } from '../../../shared/logs-conversations'

/** Rows a group shows before its More fold. */
export const FIRST_ROWS = 5
/** Rows one press of More adds (the channel's page is 200 at most). */
export const MORE_ROWS = 50
/** A group with something newer than this many days is open; an older one is a name and a count. */
export const RECENT_DAYS = 7
/** The wait, after a push, before the list is read again: one read for a burst of them. */
export const LIST_REFRESH_MS = 2000
/** How often the page's clock moves while it is on screen: the age of a live row, Today and Yesterday. */
export const CLOCK_TICK_MS = 60_000
/** Matches the search brings back at most; one more is asked for, so "100+" is true. */
export const SEARCH_LIMIT = 100

const DAY_MS = 86_400_000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** A day's key (YYYY-MM-DD, local time) for a time. */
export function dayKeyOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** Today, Yesterday, then "Mon 14 Dec" (with the year when it is not this one). Anything that is not a day is given back. */
export function dayName(key: string, now: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!m) return key
  if (key === dayKeyOf(now)) return 'Today'
  const today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (key === dayKeyOf(yesterday.getTime())) return 'Yesterday'
  const y = Number(m[1])
  const d = new Date(y, Number(m[2]) - 1, Number(m[3]))
  const name = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
  return y === today.getFullYear() ? name : `${name} ${y}`
}

/** A month's name for its key (YYYY-MM): "November", with the year when it is not this one. Anything that is not a month is given back. */
export function monthName(key: string, now: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(key)
  if (!m) return key
  const name = MONTH_NAMES[Number(m[2]) - 1]
  if (!name) return key
  return Number(m[1]) === new Date(now).getFullYear() ? name : `${name} ${m[1]}`
}

/** 09:05, the time of day on the wall. */
export function timeOf(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** 4 Dec. */
export function shortDate(ts: number): string {
  const d = new Date(ts)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** now, 3 min, 5 h, 2 d. */
export function ageOf(ts: number, now: number): string {
  const s = Math.max(0, now - ts) / 1000
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86_400) return `${Math.floor(s / 3600)} h`
  return `${Math.floor(s / 86_400)} d`
}

/** Something in the last seven days. */
export function isFresh(lastTs: number, now: number): boolean {
  return now - lastTs <= RECENT_DAYS * DAY_MS
}

/** The last part of a folder on either kind of path; null for no folder or only a root. */
export function projectName(cwd: string | null): string | null {
  if (!cwd) return null
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : null
}

/** What a conversation's project is called: its folder's name, Home folder for the home folder (as its group is), nothing for none. */
export function projectWords(cwd: string | null, isHome?: boolean): string | null {
  return isHome ? 'Home folder' : projectName(cwd)
}

/** What a group is called in the list. */
export function groupLabel(by: ConversationBy, g: ConversationGroup, now: number, accountName?: (email: string) => string | null, machineName?: (id: string) => string): string {
  switch (by) {
    case 'recent':
      return g.key === 'live' ? 'Live' : g.key === 'earlier' ? 'Earlier' : dayName(g.key, now)
    case 'dates':
      return g.key.length === 7 ? monthName(g.key, now) : dayName(g.key, now)
    case 'projects':
      if (g.isHome) return 'Home folder'
      return projectName(g.name) ?? 'No project'
    case 'machines':
      return g.key === '' ? 'This computer' : machineName?.(g.key) ?? g.name ?? g.key
    case 'accounts':
      if (g.key === '') return 'No account'
      return accountName?.(g.key) ?? g.name ?? g.key
  }
}

/**
 * A match's line cut at the words the search marked. The marks are two control characters the
 * worker puts round them, never a character a line has of its own, so brackets in the text stay
 * text. A control character left without its pair is dropped.
 */
export function splitMarks(snippet: string): Array<{ text: string; mark: boolean }> {
  const out: Array<{ text: string; mark: boolean }> = []
  const re = new RegExp(`${SNIPPET_MARK_OPEN}([^${SNIPPET_MARK_OPEN}${SNIPPET_MARK_CLOSE}]*)${SNIPPET_MARK_CLOSE}`, 'g')
  const plain = (s: string): string => s.split(SNIPPET_MARK_OPEN).join('').split(SNIPPET_MARK_CLOSE).join('')
  let at = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(snippet))) {
    if (m.index > at) out.push({ text: plain(snippet.slice(at, m.index)), mark: false })
    if (m[1] !== '') out.push({ text: m[1], mark: true })
    at = m.index + m[0].length
  }
  if (at < snippet.length) out.push({ text: plain(snippet.slice(at)), mark: false })
  return out
}

/** 1 conversation, 2,493 conversations. */
export function countOf(n: number, one: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one}s`}`
}

/** 1,204, a count with its thousands. */
export function numOf(n: number): string {
  return n.toLocaleString('en-US')
}

/** Thu 17 Dec 09:25: a time with its day (and its year when that is not this one). */
export function stampOf(ts: number, now: number): string {
  const d = new Date(ts)
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year} ${timeOf(ts)}`
}

/** When a conversation ran: "Thu 17 Dec 09:25 – 11:40", with the day again when it ended on another, and "now" while it is live. */
export function whenOf(firstTs: number, lastTs: number, live: boolean, now: number): string {
  const to = live ? 'now' : dayKeyOf(firstTs) === dayKeyOf(lastTs) ? timeOf(lastTs) : stampOf(lastTs, now)
  return `${stampOf(firstTs, now)} \u2013 ${to}`
}

/** The time a conversation was worked on, as a number and its short word: 42 min, 2.5 h (as the facts row draws them). */
export function hoursOf(ms: number): { n: string; word: string } {
  if (ms < 60_000) return { n: '<1', word: 'min' }
  if (ms < 3_600_000) return { n: String(Math.round(ms / 60_000)), word: 'min' }
  const h = ms / 3_600_000
  return { n: h < 10 ? String(Math.round(h * 10) / 10) : String(Math.round(h)), word: 'h' }
}

/**
 * A path cut to `max` characters at its START: its name and the folders nearest it stay, whole folders only
 * (a name that alone is too long loses its own start, so its end, the extension, is read). The cut is marked
 * by an ellipsis; the caller keeps the whole path for the title.
 */
export function pathTail(path: string, max: number): string {
  if (path.length <= max) return path
  const cuts: number[] = []
  for (let i = 0; i < path.length; i++) if (path[i] === '/' || path[i] === '\\') cuts.push(i)
  // the longest tail that starts after a separator and fits with the ellipsis and that separator before it
  for (const at of cuts) {
    if (path.length - at - 1 + 2 <= max && at < path.length - 1) return `\u2026${path[at]}${path.slice(at + 1)}`
  }
  return `\u2026${path.slice(path.length - (max - 1))}`
}

/** What a conversation cost: $0.42, $12.3, $123, $1.2k (the Tokenomics page's own steps). */
export function costOf(usd: number): string {
  if (usd >= 1000) return `$${(usd / 1000).toFixed(1)}k`
  if (usd >= 100) return `$${usd.toFixed(0)}`
  if (usd >= 10) return `$${usd.toFixed(1)}`
  return `$${usd.toFixed(2)}`
}

/** A file's path with the conversation's project folder taken off its front when it lies under it; any other path is given as it is. */
export function inProject(path: string, cwd: string | null): string {
  if (!cwd) return path
  const slash = (s: string): string => s.split('\\').join('/')
  const root = slash(cwd).replace(/\/+$/, '')
  const file = slash(path)
  if (!root) return path
  const windows = /^[a-z]:/i.test(root)
  const head = file.slice(0, root.length + 1)
  const under = windows ? head.toLowerCase() === `${root}/`.toLowerCase() : head === `${root}/`
  return under && file.length > root.length + 1 ? file.slice(root.length + 1) : path
}
