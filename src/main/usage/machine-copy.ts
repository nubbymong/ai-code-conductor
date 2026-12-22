// The saved copy of the limits a machine keeps, as one reading this computer can draw and file (2.1.3-beta.42, PARI42 PR 8,
// scope 5.2 and 5.4). The copy is turned into windows and credits by parseUsage, the one parser of a usage answer; its age is the
// machine's own `now` minus the time its CLI read it, so a wrong clock there does no harm, and its time here is this computer's
// receipt of the answer less that age.
//
// Pure: no clock, no store.
import type { CreditsInfo, UsageBucket } from '../../shared/usage-types'
import type { RateLimitExtra } from '../../shared/types'
import type { HelperLimitsReport } from '../../shared/helper-limits'
import { withWindowTime } from '../../shared/usage-labels'
import { parseUsage } from './usage-buckets'
import { EXTRA_USAGE_OFF, extraOfCredits } from './remote-tab-usage'

/** A limit resets within a week: one said to reset further ahead than this, by this computer's clock, is not taken (its window is
 *  drawn with no reset). */
export const RESET_AHEAD_MAX_MS = 9 * 24 * 60 * 60_000

export interface MachineCopyReading {
  buckets: UsageBucket[]
  credits?: CreditsInfo
  /** What the copy says of extra usage: the block to draw, the block switched off, or null when the file has none (nothing
   *  said). */
  extra: RateLimitExtra | null
  /** When the CLI read it, by this computer's clock. */
  at: number
}

/** The copy of `report`, received at `receivedAt`; null for a report with no copy or no window that reads. */
export function machineCopyReading(report: HelperLimitsReport, receivedAt: number): MachineCopyReading | null {
  const copy = report.copy
  if (!copy) return null
  const at = receivedAt - Math.max(0, report.now - copy.at)
  const reset = (v: string | null): string => {
    const t = v === null ? NaN : Date.parse(v)
    return v !== null && Number.isFinite(t) && t <= receivedAt + RESET_AHEAD_MAX_MS ? v : ''
  }
  const parsed = parseUsage({
    limits: copy.limits.map((l) => ({
      group: l.group, kind: l.kind ?? '', percent: l.percent, resets_at: reset(l.resetsAt), severity: l.severity ?? '',
      ...(l.model !== null ? { scope: { model: { display_name: l.model } } } : {}),
    })),
    ...(copy.extra ? { extra_usage: copy.extra } : {}),
  })
  if (parsed.buckets.length === 0) return null
  return {
    buckets: parsed.buckets.map((b) => withWindowTime(b, at)),
    ...(parsed.credits ? { credits: parsed.credits } : {}),
    extra: copy.extra ? extraOfCredits(parsed.credits) ?? EXTRA_USAGE_OFF : null,
    at,
  }
}
