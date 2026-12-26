// 2.1.3-beta.37 (crash recovery phase 1, part 4): the next start's notice.
//
// The freeze watchdog's worker writes a heartbeat file every 5 s, and at once
// on a change of state (freeze-watchdog-worker.cjs): what it sees of the main
// thread's beat, the label of the call in flight when main is held, the
// window's own not-answering span, the drives and which of them did not
// answer during it, and a quit mark once the quit began. The next start reads
// the file the last run left (its io worker, before its first write) and
// hands it here. noticeOf turns it into one notice, only on evidence: the
// last heartbeat has a stall or a window span, and the span it saw (the
// heartbeat's time less the span's start) is NOTICE_MIN_MS or more
// (QUIT_NOTICE_MIN_MS when the app was quitting). A heartbeat with no stall
// gives nothing however old it is: a sleep, a power cut, a plain crash or a
// normal quit is not "not responding".
//
// The words: "Not responding 9 min from 01:54." and, only when a drive probe
// failed during it, " F: did not answer." (" F: and D: did not answer."). The
// length is what the worker saw: under 60 s in seconds, then minutes, from
// 100 minutes in hours. The time is local, 24-hour, with the day in front
// when it was not today. Pure: no Electron, no file. The file it reads is
// the app's own, but every field is checked and bounded, and only a time, a
// length, drive names, a call's name, a base name and operation labels can
// ride in the notice or its report.
import type { HangNotice } from '../shared/service-health'
import { APP_NAME } from '../shared/app-name'

/** The shortest span the next start speaks of. */
export const NOTICE_MIN_MS = 5_000
/** The shortest when the app was quitting: a slow quit is not a hang. */
export const QUIT_NOTICE_MIN_MS = 30_000
/** A span longer than this is no reading (a clock that jumped). */
const MAX_SPAN_MS = 30 * 24 * 3_600_000
const MAX_REPORT_CHARS = 3_000

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Text from the heartbeat: control characters out, at most `max` units. */
function str(v: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  return typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, '').slice(0, max) : ''
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null)

/** A length as the notice says it: "40 s", "9 min", "2 h". */
export function lengthWords(ms: number): string {
  const s = Math.round(Math.max(0, ms) / 1000)
  if (s < 60) return `${s} s`
  const m = Math.round(ms / 60_000)
  if (m < 100) return `${m} min`
  return `${Math.round(ms / 3_600_000)} h`
}

const two = (n: number) => (n < 10 ? `0${n}` : String(n))

/** A time as the notice says it: "01:54", or "11 Dec 23:50" when it was not
 *  on the day of `nowMs` (local time). */
export function timeWords(atMs: number, nowMs: number): string {
  const a = new Date(atMs)
  const n = new Date(nowMs)
  const hm = `${two(a.getHours())}:${two(a.getMinutes())}`
  const sameDay = a.getFullYear() === n.getFullYear() && a.getMonth() === n.getMonth() && a.getDate() === n.getDate()
  return sameDay ? hm : `${a.getDate()} ${MONTHS[a.getMonth()]} ${hm}`
}

/** Drive names joined as the notice says them: "F:", "F: and D:", "F:, D: and E:". */
export function drivesWords(drives: string[]): string {
  if (drives.length <= 1) return drives[0] ?? ''
  return `${drives.slice(0, -1).join(', ')} and ${drives[drives.length - 1]}`
}

export interface HangNoticeOf extends HangNotice {
  /** The v:2 'gap' line for freezes.jsonl, so the file holds what the notice said. */
  line: string
}

/** The notice the heartbeat `prev` the last run left gives at `nowMs`; null
 *  when it gives none. */
export function noticeOf(prev: unknown, nowMs: number): HangNoticeOf | null {
  const hb = obj(prev)
  if (!hb || hb.v !== 1) return null
  const at = num(hb.at)
  if (at === null) return null
  const stall = obj(hb.stall)
  const win = obj(hb.window)
  const stallFrom = stall ? num(stall.sinceMs) : null
  const winFrom = win ? num(win.sinceMs) : null
  const starts = [stallFrom, winFrom].filter((x): x is number => x !== null && x > 0 && x <= at)
  if (starts.length === 0) return null
  const fromMs = Math.min(...starts)
  const ms = at - fromMs
  const quit = hb.quit === true
  if (ms < (quit ? QUIT_NOTICE_MIN_MS : NOTICE_MIN_MS) || ms > MAX_SPAN_MS) return null
  const failed = Array.isArray(hb.failed) ? hb.failed.map((d) => str(d, 40)).filter((d) => !!d) : []
  const drives = [...new Set(failed)].slice(0, 8)
  const call = stall ? str(stall.call, 40) : ''
  const file = stall ? str(stall.file, 80) : ''
  const drive = stall ? str(stall.drive, 40) : ''
  const ops = stall && Array.isArray(stall.ops) ? stall.ops.map((o) => str(o, 96)).filter((o) => !!o).slice(0, 4) : []
  const app = str(hb.app, 40)
  const len = lengthWords(ms)
  const text = `Not responding ${len} from ${timeWords(fromMs, nowMs)}.${drives.length > 0 ? ` ${drivesWords(drives)} did not answer.` : ''}`
  const lines: string[] = []
  lines.push(`${APP_NAME} ${app}: not responding ${len} from ${new Date(fromMs).toISOString()}, until it was ended${quit ? ' (while it was quitting)' : ''}`)
  if (stallFrom !== null) lines.push(`In flight: ${call ? `${call}${file ? ` of ${file}` : ''}${drive ? ` (${drive})` : ''}` : 'no tracked file call'}`)
  if (ops.length > 0) lines.push(`Operations: ${ops.join(' < ')}`)
  if (winFrom !== null) lines.push(`The window did not answer from ${new Date(winFrom).toISOString()}`)
  lines.push(drives.length > 0 ? `Drives that did not answer: ${drives.join(', ')}` : 'Every drive answered')
  const report = lines.join('\n').slice(0, MAX_REPORT_CHARS)
  const line = JSON.stringify({ v: 2, kind: 'gap', at: new Date(fromMs).toISOString(), atMs: fromMs, ms, call, file, drive, ops, failed: drives, app })
  return { fromMs, ms, drives, text, report, line }
}
