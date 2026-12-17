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

/** What a group is called in the list. */
export function groupLabel(by: ConversationBy, g: ConversationGroup, now: number, accountName?: (email: string) => string | null): string {
  switch (by) {
    case 'recent':
      return g.key === 'live' ? 'Live' : g.key === 'earlier' ? 'Earlier' : dayName(g.key, now)
    case 'dates':
      return g.key.length === 7 ? monthName(g.key, now) : dayName(g.key, now)
    case 'projects':
      if (g.isHome) return 'Home folder'
      return projectName(g.name) ?? 'No project'
    case 'machines':
      return g.key === '' ? 'This computer' : g.name ?? g.key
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
