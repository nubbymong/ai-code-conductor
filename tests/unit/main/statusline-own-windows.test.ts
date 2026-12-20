// An account in use takes Claude Code's own
// 5-hour and weekly figures from its status line. The status line holds them
// (statusline.ts: Claude Code's rate limits from its input, else the status
// line script's read) as rateLimitCurrent / rateLimitWeekly; the fan-out used
// to hand the account page only the windows the script read (usageBuckets),
// so a session whose script read nothing gave its account no reading at all.
// statuslineUsageOf is what the fan-out now hands the usage sink.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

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

// PARI42 PR 2, D24: what a LOCAL tab's strip draws. The strip draws the
// windows the status line script read first and its own figures (Claude
// Code's own 5-hour and weekly ones, live) only without any, so a read taken
// hours before hid the live figure. windowsDrawn (usage/reset-agreement.ts)
// decides, for the windows whose keys are in both; the filing to the usage
// sink is not changed (statuslineUsageOf above).
describe('D24: a local status draws its own windows over an older read of the same windows', () => {
  const RESET_5H_SAME = '2026-12-02T15:00:00.000Z'
  const sent: Array<Record<string, unknown>> = []
  const win = { isDestroyed: () => false, webContents: { send: (_c: string, p: Record<string, unknown>) => { sent.push(p) } } }
  const bucket = (key: string, label: string, group: string, percent: number, resetsAt: string): UsageBucket => ({ key, label, group, percent, resetsAt, severity: 'normal' })
  const READ = (): UsageBucket[] => [
    bucket('session:', '5h', 'session', 10, RESET_5H_SAME),
    bucket('weekly_all:', 'Weekly', 'weekly', 20, RESET_WK),
    bucket('weekly_scoped:Fable', 'Fable', 'weekly', 30, RESET_WK),
  ]
  const drawn = () => (sent[sent.length - 1].usageBuckets as UsageBucket[]).map((b) => `${b.key}=${b.percent}`)
  beforeEach(() => {
    sent.length = 0
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.parse('2026-12-02T10:00:00.000Z'))
  })
  afterEach(() => { vi.useRealTimers() })

  it('an older read at 10% and the live figure at 61%: the live one is drawn, the read\'s other windows stay in their order', () => {
    deliverStatus({ sessionId: 's1', usageBuckets: READ(), rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 20, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=61', 'weekly_all:=20', 'weekly_scoped:Fable=30'])
  })

  it('a live figure standing at 40% gives way to the read of the same window at 70%', () => {
    const read = READ(); read[0] = bucket('session:', '5h', 'session', 70, RESET_5H_SAME)
    deliverStatus({ sessionId: 's1', usageBuckets: read, rateLimitCurrent: 40, rateLimitCurrentResets: RESET_5H_SAME } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=70', 'weekly_all:=20', 'weekly_scoped:Fable=30'])
  })

  it('a live figure with no reset time of its own is the read\'s window: the higher percent', () => {
    deliverStatus({ sessionId: 's1', usageBuckets: READ(), rateLimitCurrent: 61 } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=61', 'weekly_all:=20', 'weekly_scoped:Fable=30'])
  })

  it('a read the live windows contradict is another account\'s: the live two alone, the limit by model with it gone', () => {
    deliverStatus({ sessionId: 's1', usageBuckets: READ(), rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=61', 'weekly_all:=5'])
  })

  it('no live windows: the read is drawn as it came (the same list)', () => {
    const read = READ()
    deliverStatus({ sessionId: 's1', usageBuckets: read } as StatuslineData, () => win as never)
    expect(sent[sent.length - 1].usageBuckets).toBe(read)
  })

  it('windows with other keys are left alone, by key and not by provider (a provider\'s own limits, with a scheme of their own)', () => {
    const own = [bucket('limit/300:', '5h', 'session', 40, RESET_5H_SAME), bucket('limit/10080:', 'Weekly', 'weekly', 55, RESET_WK)]
    deliverStatus({ sessionId: 's1', usageBuckets: own, rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 70, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(sent[sent.length - 1].usageBuckets).toBe(own)
  })

  it('what is filed is not changed: the sink is handed the live figures in the read\'s place, as before', () => {
    const got: UsageBucket[][] = []
    setStatuslineUsageSink((_sid, buckets) => { got.push(buckets as UsageBucket[]) })
    deliverStatus({ sessionId: 's1', usageBuckets: READ(), rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME } as StatuslineData, () => win as never)
    expect(show(got[0])).toEqual([`session:=61@${RESET_5H_SAME}`, `weekly_all:=20@${RESET_WK}`, `weekly_scoped:Fable=30@${RESET_WK}`])
  })
})
