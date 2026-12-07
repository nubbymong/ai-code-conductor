// An account line's spark (2.1.3-beta.31, nubbymong/aicc_planning#534, point
// 5): seven spikes, one per day, oldest to today. A spike's height is the
// share of the weekly allowance used that day (the kept history's daily
// rise, main's AccountUsageHistory.days), on one fixed scale for every
// account: SPARK_FULL_RISE (30%) in a day fills the height, so sparks
// compare down the page and a weekly reset breaks nothing. A day with no
// use is a stub; a day with no reading draws nothing. The spikes wear the
// line's own RAG colour (the dot's), today the brightest. The weekly curve
// with its reset marked is the right bar's (AccountDetails).
import React from 'react'
import type { AccountUsageHistory } from '../../../shared/account-types'
import { RAG_TOKEN, type RagState } from '../usage-dots'
import { SPARK_DAYS, SPARK_FULL_RISE, SPARK_HEIGHT_PX, SPARK_MAX_PX } from './layout'

/** One day of the spark: its rise, or null when no reading was kept for it. */
export interface SparkDay {
  day: string
  rise: number | null
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** The day `back` days before `today` (YYYY-MM-DD), by the calendar, so a
 *  clock change never moves a day. */
export function dayBefore(today: string, back: number): string {
  const [y, m, d] = today.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d - back))
  return `${String(t.getUTCFullYear()).padStart(4, '0')}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** The spark's seven days, oldest to today, each with its kept rise. */
export function sparkDays(history: Pick<AccountUsageHistory, 'days'> | undefined, today: string): SparkDay[] {
  const rises = new Map((history?.days ?? []).map((d) => [d.day, d.rise]))
  const out: SparkDay[] = []
  for (let back = SPARK_DAYS - 1; back >= 0; back--) {
    const day = dayBefore(today, back)
    const rise = rises.get(day)
    out.push({ day, rise: typeof rise === 'number' && Number.isFinite(rise) ? Math.max(0, rise) : null })
  }
  return out
}

/** A spike's height as a share of the spark's (0 to 1): a heavier day than
 *  SPARK_FULL_RISE is drawn at full height. */
export function sparkShare(rise: number): number {
  return Math.min(1, Math.max(0, rise) / SPARK_FULL_RISE)
}

const STUB_PX = 2

export function Spark({ history, today, rag, testId = 'accounts-spark' }: {
  history: Pick<AccountUsageHistory, 'days'> | undefined
  today: string
  rag: RagState
  testId?: string
}) {
  const days = sparkDays(history, today)
  const colour = RAG_TOKEN[rag]
  const said = days.map((d) => (d.rise === null ? `${d.day}: no reading` : `${d.day}: ${Math.round(d.rise)}% of the week`)).join(', ')
  return (
    <span
      className="flex items-end justify-between gap-[3px] w-full"
      style={{ height: SPARK_HEIGHT_PX, maxWidth: SPARK_MAX_PX }}
      role="img"
      aria-label={`Use over the last ${SPARK_DAYS} days`}
      title={said}
      data-testid={testId}
    >
      {days.map((d, i) => {
        const isToday = i === days.length - 1
        const kind = d.rise === null ? 'none' : d.rise === 0 ? 'stub' : 'spike'
        const h = kind === 'none' ? 0 : kind === 'stub' ? STUB_PX : Math.max(STUB_PX, Math.round(sparkShare(d.rise ?? 0) * SPARK_HEIGHT_PX))
        return (
          <span
            key={d.day}
            className="flex-1 rounded-[1px]"
            style={{
              height: h,
              maxWidth: 6,
              background: kind === 'none' ? 'transparent' : kind === 'stub' ? 'var(--border-strong)' : colour,
              opacity: kind === 'spike' && !isToday ? 0.55 : 1,
            }}
            data-testid={`${testId}-day`}
            data-day={d.day}
            data-kind={kind}
            data-height={h}
          />
        )
      })}
    </span>
  )
}
