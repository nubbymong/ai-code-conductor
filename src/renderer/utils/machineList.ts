// When a machine last answered, and the address its card shows (2.1.3-beta.23,
// aicc_planning#464; kept by 2.1.3-beta.32 lane L6, which retired the list's
// filters, sort and accounts line for the approved mockup v3's contexts and
// accounts count, machines/model.ts). Pure: no store, no bridge, no clock but
// the one handed in. 2.1.3-beta.33 lane V2 (review finding 20): every time
// of day on the Machines page is on the 24-hour clock, as the Services
// overlay writes it (services/servicesModel.ts clockText and dateText),
// never the locale's AM or PM.
import { clockText, dateText } from '../components/services/servicesModel'

/** The tone of a row's state: fine (`ok`), needs a look (`warn`), kept for
 *  you (`info`), or none of those (`none`). */
export type RowTone = 'ok' | 'warn' | 'info' | 'none'

const DAY = 24 * 60 * 60_000
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }

/**
 * When a machine last answered, after "Seen" or "Last seen": "just now"
 * within two minutes, the time today on the 24-hour clock ("14:31"),
 * "yesterday", "3 days ago" within a week, then the date ("14 Nov", with
 * its year in another year).
 */
export function seenText(at: number, now: number): string {
  const d = new Date(at)
  if (!Number.isFinite(d.getTime()) || at <= 0) return 'at an unknown time'
  if (Math.abs(now - at) < 2 * 60_000) return 'just now'
  const days = Math.round((midnight(now) - midnight(at)) / DAY)
  if (days <= 0) return clockText(at)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString([], sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })
}

/** A time on the Machines page (the self-test's, a reading's): "14:06"
 *  today, "7 Dec 09:14" another day; the Services overlay's 24-hour style. */
export function timeText(ms: number, now: number): string {
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return ''
  return d.toDateString() === new Date(now).toDateString() ? clockText(ms) : dateText(ms)
}

/** The address a card shows: `user@host`, with `:port` only when it is not 22. */
export function shortAddress(target: string): string {
  return target.endsWith(':22') ? target.slice(0, -3) : target
}
