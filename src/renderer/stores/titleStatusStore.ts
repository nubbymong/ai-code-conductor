import { create } from 'zustand'
import type { DiagnosticsSnapshot } from '../../shared/service-health'
import { worstService, type Reading } from '../lib/services-reading'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): what the title
 * bar's parts read, taken ONCE by the title bar's feed (components/statuses/useTitleStatusFeed.ts) and
 * read from here by every part. Before the fold the Services part held its own subscriptions, so a part
 * that is folded away would have taken them with it; here they stay with the bar.
 *
 *  - `snap` / `clock`: the last diagnostics snapshot, and when it came in (Date.now() time).
 *  - `wrongLong`: a service has been down, degraded or on fallback for WRONG_HOLD_MS (the title bar's
 *    news rule, T2); never set by Starting or Restarting.
 *  - `services`: the Services part's reading, worked out by the feed and written only when it changes,
 *    so a push that is not news renders nothing but the feed.
 *  - `machines`: the machine parts that are news now (a link lost while a session is open on the machine), as the fold
 *    reads them: only what it needs, so a change of a session's own state renders nothing here.
 *  - `sentinel`: the same for the Sentinel part.
 *  - `weekDrawn` (2.1.3-beta.42, #827): the causes of the week the Services panel's week line stands for right now: that
 *    week's while the panel is shown and the line stands inside its scrolling box (2.1.3-beta.43), none otherwise (below
 *    or above the box, shut, still fading out, gone, or in Simple, where the line is not drawn). A raised cause is SEEN
 *    when it is among them; opening Services in Simple sees nothing.
 */

/** The Services part, as it reads now: its reading, and whether it says Slow. */
export interface ServicesNow {
  reading: Reading
  slow: boolean
}

/** The Sentinel part, as it reads now: its dot's state and hover, and the keys of the findings and checks that are
 *  news (none seen yet), which make the part slide out. */
export interface SentinelNow {
  state: 'ok' | 'wait' | 'down' | 'void' | 'warn' | 'off'
  tip: string
  news: readonly string[]
  /** The `void` state (an assistant not checked) is red only where a check COULD NOT RUN; one not made yet is grey. */
  failed: boolean
}

/** A machine whose link is news, as the fold reads it (lib/linkRetry.ts MachinePart). */
export interface MachineNews {
  key: string
  name: string
  word: string
  state: 'needs-check' | 'unreachable' | 'checking' | 'reconnecting' | 'not-reporting'
}

export const SERVICES_UNREAD: ServicesNow = { reading: worstService([]), slow: false }
export const SENTINEL_UNREAD: SentinelNow = { state: 'off', tip: 'Sentinel', news: [], failed: false }

interface TitleStatusState {
  snap: DiagnosticsSnapshot | null
  clock: number
  wrongLong: boolean
  services: ServicesNow
  machines: readonly MachineNews[]
  sentinel: SentinelNow
  weekDrawn: readonly string[]
}

export const useTitleStatusStore = create<TitleStatusState>(() => ({
  snap: null,
  clock: Date.now(),
  wrongLong: false,
  services: SERVICES_UNREAD,
  machines: [],
  sentinel: SENTINEL_UNREAD,
  weekDrawn: [],
}))

/** The Services panel tells which causes its week line stands for (none: it draws none). Written only when they change, so a
 *  push that draws the same rows renders nothing. */
export function setWeekDrawn(causes: readonly string[]): void {
  const was = useTitleStatusStore.getState().weekDrawn
  if (was.length === causes.length && was.every((c, i) => c === causes[i])) return
  useTitleStatusStore.setState({ weekDrawn: [...causes] })
}

/** The store as it is before a bar has read anything: the feed leaves it so when the bar goes (a bar that
 *  comes back never starts from the last one's reading), and tests start from it. */
export function resetTitleStatus(): void {
  useTitleStatusStore.setState({
    snap: null, clock: Date.now(), wrongLong: false, services: SERVICES_UNREAD, machines: [], sentinel: SENTINEL_UNREAD, weekDrawn: [],
  })
}
