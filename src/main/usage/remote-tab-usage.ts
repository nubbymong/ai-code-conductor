// src/main/usage/remote-tab-usage.ts
/**
 * The per-model weekly bars and extra usage of a tab through the session
 * helper on another machine (2.1.3-beta.19 section 3), from
 * this computer, never the host. Such a tab runs on its machine's own sign-in;
 * the helper there reads no credential and calls no network, so the only
 * reading of that account's usage is this computer's own, and only for an
 * account this computer holds: an account profile whose email is the one the
 * tab's start read on the host, among those of the usage source the tab's
 * provider package hands (providers/types.ts RemoteAccountUsage). For Claude
 * Code, its figure is the Account usage page's (account-usage.ts
 * accountUsageNow, never a request): the newest reading of an open session
 * on the account (the tab itself is one: its own 5-hour and weekly windows,
 * helperFrameBuckets), else the last reading main holds. A window past its
 * reset keeps its reset time, so the strip draws it as no reading since
 * (the shared rule, usage-labels.ts usedNow: not known, never 0). It is asked
 * at most once per REMOTE_TAB_USAGE_MAX_AGE_MS for each account, and again
 * when the tab reports new windows (markDue), however many tabs and status
 * ticks ask, and never twice at once. For an account it does not hold,
 * nothing is read: the strip says "not available" with the reason.
 *
 * Pure but for what its deps do: the caller (session-signals/helper-status.ts) hands the
 * usage read, from the usage source of the tab's provider package
 * (providers/types.ts RemoteAccountUsage; one reader per source).
 */
import { canonicaliseEmail } from '../../shared/account-chip-color'
import type { RateLimitExtra, RemoteUsageNotShown } from '../../shared/types'
import type { AccountUsage, UsageBucket } from '../../shared/usage-types'
import { withWindowTime } from '../../shared/usage-labels'
import { FIVE_HOUR_WINDOW_KEY, WEEK_WINDOW_KEY } from './reset-agreement'

/** How long one usage read of an account serves every helper tab on it: the
 *  60 s the usual SSH status line keeps its own read for (statusline-gather.ts). */
export const REMOTE_TAB_USAGE_MAX_AGE_MS = 60_000

/** What a helper tab's strip shows of its account's usage: the bars and the
 *  extra usage block (switched off when the account has none), or why not. */
export type RemoteTabUsage =
  /** `extraAt`, `extraOffAt`: when the reading's credits say extra usage is on, or off: their own time. The newer statement of this
   *  and a machine's saved copy is drawn, with that time. */
  | { shown: true; buckets: UsageBucket[]; extra: RateLimitExtra; extraAt?: number; extraOffAt?: number }
  | { shown: false; why: RemoteUsageNotShown }

/** Extra usage the strip does not draw: the account has none switched on. */
export const EXTRA_USAGE_OFF: RateLimitExtra = Object.freeze({ enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 })

/** The account profile on this computer whose email is `email`, by the
 *  canonical form (case and spaces aside), or undefined when it holds none. */
export function heldProfileFor(email: string, profiles: ReadonlyArray<{ id: string; accountEmail?: string }>): string | undefined {
  const want = typeof email === 'string' ? canonicaliseEmail(email) : ''
  if (!want) return undefined
  return profiles.find((p) => typeof p.accountEmail === 'string' && p.accountEmail !== '' && canonicaliseEmail(p.accountEmail) === want)?.id
}

/** A bucket the strip can draw: its label and a percent from 0 to 100. */
function drawable(b: UsageBucket | null | undefined): b is UsageBucket {
  return !!b && typeof b.label === 'string' && b.label !== '' && typeof b.percent === 'number' && Number.isFinite(b.percent) && b.percent >= 0 && b.percent <= 100
}

/**
 * What the strip shows from one usage read of a held account: its buckets
 * (session, weekly and per-model weekly, as the Account usage page has them)
 * and its extra usage, as the usual SSH status line builds that block
 * (statusline-gather.ts applyUsage: used and the monthly limit, its share of
 * it). A window past its reset is handed as it was read, its reset time
 * kept: the strip reads it past its reset and shows no figure for it, the
 * meter it draws for no reading since (never 0%). A reading marked `stale` is shown so only
 * from a source whose stale reading is still the account's own
 * (`staleShown`, RemoteAccountUsage.staleReadingShown: Claude Code's, the
 * last one main holds of an idle account, or of one whose session has not
 * reported yet); from any other it is `no-reading`. A read that is not `ok`,
 * or that has no bucket to draw, is `no-reading` too: never an empty or zero
 * bar for a missing reading, and the host frame's own five-hour and weekly
 * bars show beside the note.
 */
export function usageViewOf(u: AccountUsage | null | undefined, staleShown = false): RemoteTabUsage {
  if (!u || u.status !== 'ok' || (u.stale === true && !staleShown)) return { shown: false, why: 'no-reading' }
  // Each window keeps its own time, else takes the figure's (PARI42 D2, D3):
  // the strip says how old each one is, and a figure read hours ago must not
  // pose as current. A figure whose own time is not a time gives its windows
  // the mark that theirs is not known (usage-labels.ts withWindowTime).
  const at = typeof u.fetchedAt === 'number' && Number.isFinite(u.fetchedAt) ? u.fetchedAt : undefined
  const buckets = (Array.isArray(u.buckets) ? u.buckets : []).filter(drawable).map((b) => withWindowTime(b, at))
  if (buckets.length === 0) return { shown: false, why: 'no-reading' }
  // The credits are drawn, or said to be off, at their own time (PARI42 PR 8): a running session's figure carries the credits of an
  // earlier fetch (creditsFetchedAt), else they were read with the figure. So a reading a minute old is never outbid by a copy
  // hours old, nor the reverse, and what is drawn says how old it is.
  const saidAt = u.creditsFetchedAt ?? at
  const creditsAt = typeof saidAt === 'number' && Number.isFinite(saidAt) ? saidAt : undefined
  const extra = extraOfCredits(u.credits)
  if (extra) return { shown: true, buckets, extra, ...(creditsAt !== undefined ? { extraAt: creditsAt } : {}) }
  const off = u.credits && u.credits.enabled !== true && creditsAt !== undefined ? { extraOffAt: creditsAt } : {}
  return { shown: true, buckets, extra: EXTRA_USAGE_OFF, ...off }
}

/** The extra usage block the strip draws from a reading's credits, or null when the account has none switched on (PARI42 PR 8:
 *  one rule for this computer's reading and a machine's saved copy, usage/machine-copy.ts). */
export function extraOfCredits(c: AccountUsage['credits']): RateLimitExtra | null {
  if (!c || c.enabled !== true || typeof c.used !== 'number' || !Number.isFinite(c.used)) return null
  const limit = typeof c.limit === 'number' && Number.isFinite(c.limit) && c.limit > 0 ? c.limit : 0
  return { enabled: true, utilization: limit > 0 ? Math.round((c.used / limit) * 100) : 0, usedUsd: c.used, limitUsd: limit }
}

/** The status line fields a helper tab's frame carries for its account's
 *  windows (providers/claude/remote-launch.ts claudeRemoteStatusLine). */
export interface HelperFrameWindows {
  rateLimitCurrent?: unknown
  rateLimitCurrentResets?: unknown
  rateLimitWeekly?: unknown
  rateLimitWeeklyResets?: unknown
}

/** A share used from a frame: a finite number, clamped to 0-100, whole. */
function frameShare(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(100, Math.max(0, v))) : null
}

/** A reset time from a frame: an ISO time as the shims write it, else none. */
function frameReset(v: unknown): string {
  return typeof v === 'string' && v.length <= 64 && Number.isFinite(Date.parse(v)) ? v : ''
}

/**
 * The 5-hour and weekly windows a helper tab's frame reports, as the buckets
 * the Account usage page reads (usage-buckets.ts parseUsage's keys and
 * labels): the reading of the tab's session, the 5-hour first. A window the
 * frame does not report is not drawn; a frame with neither gives none.
 */
export function helperFrameBuckets(frame: HelperFrameWindows | null | undefined): UsageBucket[] {
  if (!frame || typeof frame !== 'object') return []
  const out: UsageBucket[] = []
  const five = frameShare(frame.rateLimitCurrent)
  if (five !== null) out.push({ key: FIVE_HOUR_WINDOW_KEY, label: '5h', group: 'session', percent: five, resetsAt: frameReset(frame.rateLimitCurrentResets), severity: 'normal' })
  const week = frameShare(frame.rateLimitWeekly)
  if (week !== null) out.push({ key: WEEK_WINDOW_KEY, label: 'Weekly', group: 'weekly', percent: week, resetsAt: frameReset(frame.rateLimitWeeklyResets), severity: 'normal' })
  return out
}

export interface RemoteTabUsageDeps {
  /** One usage read of an account profile (account-usage.ts accountUsageNow). */
  usage(profileId: string): Promise<AccountUsage>
  /** The source's stale readings are shown (RemoteAccountUsage.staleReadingShown). */
  staleShown?: boolean
  now?: () => number
  maxAgeMs?: number
}

/** The newest usage view of each held account, read at most once per max age and never twice at once. */
export class RemoteTabUsageReader {
  private readonly last = new Map<string, { view: RemoteTabUsage; at: number }>()
  private readonly flying = new Map<string, Promise<RemoteTabUsage>>()
  /** Profiles marked due while a read of them was in flight: that read's
   *  answer may predate the change, so the next ask reads again. */
  private readonly dirty = new Set<string>()
  constructor(private readonly deps: RemoteTabUsageDeps) {}

  private now(): number { return this.deps.now?.() ?? Date.now() }

  /** The newest view read for the profile, or undefined before its first read lands. */
  newest(profileId: string): RemoteTabUsage | undefined {
    return this.last.get(profileId)?.view
  }

  /** Whether a read of the profile is due: none in flight, and none yet or the last older than the max age. */
  due(profileId: string): boolean {
    if (this.flying.has(profileId)) return false
    const last = this.last.get(profileId)
    return !last || this.now() - last.at >= (this.deps.maxAgeMs ?? REMOTE_TAB_USAGE_MAX_AGE_MS)
  }

  /** The reading of the profile changed (its tab reported new windows): the
   *  next ask reads it again, whatever the max age; the newest view stays
   *  shown until then. */
  markDue(profileId: string): void {
    if (this.flying.has(profileId)) { this.dirty.add(profileId); return }
    const last = this.last.get(profileId)
    if (last) last.at = -Infinity
  }

  /** The profile's view: the newest when no read is due, the one in flight
   *  when one runs, else one new read. A read that throws is `no-reading`. */
  read(profileId: string): Promise<RemoteTabUsage> {
    const flying = this.flying.get(profileId)
    if (flying) return flying
    const last = this.last.get(profileId)
    if (last && !this.due(profileId)) return Promise.resolve(last.view)
    const p = (async (): Promise<RemoteTabUsage> => {
      let view: RemoteTabUsage
      try {
        view = usageViewOf(await this.deps.usage(profileId), this.deps.staleShown === true)
      } catch {
        view = { shown: false, why: 'no-reading' }
      }
      // A change marked while this read ran: the next ask reads again.
      this.last.set(profileId, { view, at: this.dirty.delete(profileId) ? -Infinity : this.now() })
      return view
    })()
    this.flying.set(profileId, p)
    void p.finally(() => { if (this.flying.get(profileId) === p) this.flying.delete(profileId) })
    return p
  }
}
