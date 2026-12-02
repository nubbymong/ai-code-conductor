// nubbymong/aicc_planning#509: an account in use takes Claude Code's own
// 5-hour and weekly figures from its status line. The status line holds them
// (statusline.ts: Claude Code's rate limits from its input, else the status
// line script's read) as rateLimitCurrent / rateLimitWeekly; the fan-out used
// to hand the account page only the windows the script read (usageBuckets),
// so a session whose script read nothing gave its account no reading at all.
// statuslineUsageOf is what the fan-out now hands the usage sink.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: class {} }))
vi.mock('../../../src/main/account-color', () => ({ decorateStatuslineWithColour: (d: unknown) => d }))
vi.mock('../../../src/main/background-context', () => ({ isBackgroundContext: () => false }))
vi.mock('../../../src/main/sentinel/index', () => ({ sentinelObserve: () => {} }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {} }))

const { statuslineUsageOf, deliverStatus, setStatuslineUsageSink } = await import('../../../src/main/session-signals/status')
import type { StatuslineData } from '../../../src/shared/types'
import type { UsageBucket } from '../../../src/shared/usage-types'

const read = (key: string, label: string, group: string, percent: number, severity = 'normal'): UsageBucket =>
  ({ key, label, group, percent, resetsAt: '2026-12-02T10:00:00.000Z', severity: severity as UsageBucket['severity'] })
const RESET_5H = '2026-12-02T15:00:00.000Z'
const RESET_WK = '2026-12-07T09:00:00.000Z'
const show = (bs: UsageBucket[]) => bs.map((b) => `${b.key}=${b.percent}@${b.resetsAt}`)

describe('statuslineUsageOf (#509)', () => {
  it('with no window read by the script, Claude Code\'s own 5-hour and weekly figures are the reading', () => {
    const d = { sessionId: 's1', rateLimitCurrent: 33, rateLimitCurrentResets: RESET_5H, rateLimitWeekly: 44, rateLimitWeeklyResets: RESET_WK } as StatuslineData
    expect(show(statuslineUsageOf(d))).toEqual([`session:=33@${RESET_5H}`, `weekly_all:=44@${RESET_WK}`])
  })

  it('with windows read, its own figures take the place of the read 5-hour and weekly ones; the others stay, in order', () => {
    const d = {
      sessionId: 's1',
      usageBuckets: [read('session:', '5h', 'session', 10, 'warning'), read('weekly_all:', 'Weekly', 'weekly', 20), read('weekly:Fable', 'Fable', 'weekly', 30)],
      rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H, rateLimitWeekly: 62, rateLimitWeeklyResets: RESET_WK,
    } as StatuslineData
    const out = statuslineUsageOf(d)
    expect(show(out)).toEqual([`session:=61@${RESET_5H}`, `weekly_all:=62@${RESET_WK}`, 'weekly:Fable=30@2026-12-02T10:00:00.000Z'])
    // A read window keeps its severity.
    expect(out[0].severity).toBe('warning')
  })

  it('a figure with no reset time keeps the read window\'s', () => {
    const d = { sessionId: 's1', usageBuckets: [read('session:', '5h', 'session', 10)], rateLimitCurrent: 15 } as StatuslineData
    expect(show(statuslineUsageOf(d))).toEqual(['session:=15@2026-12-02T10:00:00.000Z'])
  })

  it('neither: nothing', () => {
    expect(statuslineUsageOf({ sessionId: 's1' } as StatuslineData)).toEqual([])
    expect(statuslineUsageOf({ sessionId: 's1', rateLimitCurrent: 'x' } as unknown as StatuslineData)).toEqual([])
  })
})

describe('the fan-out hands the usage sink the status line\'s own figures (#509)', () => {
  const got: Array<[string, unknown]> = []
  beforeEach(() => {
    got.length = 0
    setStatuslineUsageSink((sid, buckets) => { got.push([sid, buckets]) })
  })

  it('a status line with only Claude Code\'s own rate limits reaches the account', () => {
    deliverStatus({ sessionId: 's1', rateLimitCurrent: 33, rateLimitWeekly: 44 } as StatuslineData, null)
    expect(got).toHaveLength(1)
    expect(show(got[0][1] as UsageBucket[]).map((s) => s.split('@')[0])).toEqual(['session:=33', 'weekly_all:=44'])
  })

  it('a status line with neither hands nothing', () => {
    deliverStatus({ sessionId: 's1', model: 'm' } as StatuslineData, null)
    expect(got).toHaveLength(0)
  })
})
