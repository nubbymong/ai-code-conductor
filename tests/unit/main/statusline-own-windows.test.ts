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
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined, providerMembers: () => [] }))
vi.mock('../../../src/main/debug-logger', () => ({ logWarn: () => {}, logInfo: () => {} }))

const { statuslineUsageOf, deliverStatus, setStatuslineUsageSink } = await import('../../../src/main/session-signals/status')
const { heldRows: heldRowsOf } = await import('../../../src/main/sessions/release-table')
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

  // The session's own two windows stand first, the 5-hour before the weekly, then the read's others in their order:
  // a live window the read has no window for is not put ahead of the one it has.
  it('a read with no weekly window that the live two contradict: the 5-hour is drawn before the weekly, and the limit by model is gone', () => {
    const read = [bucket('session:', '5h', 'session', 10, RESET_5H_SAME), bucket('weekly_scoped:Fable', 'Fable', 'weekly', 30, RESET_WK)]
    deliverStatus({ sessionId: 's-order', usageBuckets: read, rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=61', 'weekly_all:=5'])
  })

  it('a live weekly figure the read has no window for, beside a read that stands: the 5-hour, the weekly, then the read\'s others', () => {
    const read = [bucket('session:', '5h', 'session', 10, RESET_5H_SAME), bucket('weekly_scoped:Fable', 'Fable', 'weekly', 30, RESET_WK)]
    deliverStatus({ sessionId: 's-order-2', usageBuckets: read, rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn()).toEqual(['session:=61', 'weekly_all:=5', 'weekly_scoped:Fable=30'])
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

  it('a live figure whose window the read does not have is drawn too, once the read shares another with them', () => {
    // The read has the 5-hour window and Fable; the live figures are the 5-hour and the weekly.
    const read = [bucket('session:', '5h', 'session', 10, RESET_5H_SAME), bucket('weekly_scoped:Fable', 'Fable', 'weekly', 30, RESET_WK)]
    deliverStatus({ sessionId: 's1', usageBuckets: read, rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 44, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn().sort()).toEqual(['session:=61', 'weekly_all:=44', 'weekly_scoped:Fable=30'])
    // The read contradicted: the live two alone.
    deliverStatus({ sessionId: 's1', usageBuckets: read, rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(drawn().sort()).toEqual(['session:=61', 'weekly_all:=5'])
  })

  it('a live figure equal to the read\'s window (and a read with no time of its own) leaves the list as it came, the same objects', () => {
    const read = READ()
    deliverStatus({ sessionId: 's1', usageBuckets: read, rateLimitCurrent: 10, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 20, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
    expect(sent[sent.length - 1].usageBuckets).toBe(read)
  })

  it('what is filed is not changed: the sink is handed the live figures in the read\'s place, as before', () => {
    const got: UsageBucket[][] = []
    setStatuslineUsageSink((_sid, buckets) => { got.push(buckets as UsageBucket[]) })
    deliverStatus({ sessionId: 's1', usageBuckets: READ(), rateLimitCurrent: 61, rateLimitCurrentResets: RESET_5H_SAME } as StatuslineData, () => win as never)
    expect(show(got[0])).toEqual([`session:=61@${RESET_5H_SAME}`, `weekly_all:=20@${RESET_WK}`, `weekly_scoped:Fable=30@${RESET_WK}`])
  })


  // A status whose script read nothing (its usage read paused, failed or timed out) carries
  // the session's own two figures and no windows. What the strip then drew was the earlier
  // read at its old figures, as current: the live figures hidden, and the limit by model
  // posing as read now. The last read is kept for the session with the time its status came.
  describe('a status with its own figures and no read of the script\'s', () => {
    const HOUR = 3_600_000
    const FIVE_H = '2026-12-02T15:00:00.000Z'
    const drawnWindows = () => (sent[sent.length - 1].usageBuckets as UsageBucket[])
    const t1 = Date.parse('2026-12-02T10:00:00.000Z')

    it('is drawn with its live figures over the last read, and the limit by model with the age of that read', () => {
      deliverStatus({ sessionId: 's-kept-1', usageBuckets: READ() } as StatuslineData, () => win as never)
      vi.setSystemTime(t1 + 3 * HOUR)
      deliverStatus({ sessionId: 's-kept-1', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H, rateLimitWeekly: 44, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
      const out = drawnWindows()
      expect(out.map((b) => `${b.key}=${b.percent}`)).toEqual(['session:=61', 'weekly_all:=44', 'weekly_scoped:Fable=30'])
      // The live figures are as current as the status; the limit by model keeps the time of the read it came from.
      expect(out[0].readingAt).toBeUndefined()
      expect(out[1].readingAt).toBeUndefined()
      expect(out[2].readingAt).toBe(t1)
    })

    it('a read the live figures contradict stays gone, and a status with none of its own figures is left as it came', () => {
      deliverStatus({ sessionId: 's-kept-2', usageBuckets: READ() } as StatuslineData, () => win as never)
      vi.setSystemTime(t1 + 3 * HOUR)
      deliverStatus({ sessionId: 's-kept-2', rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
      expect(drawnWindows().map((b) => `${b.key}=${b.percent}`)).toEqual(['session:=61', 'weekly_all:=5'])
      deliverStatus({ sessionId: 's-kept-2', model: 'm' } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].usageBuckets).toBeUndefined()
    })

    it('a read that came empty clears what was kept: the live figures stand alone', () => {
      deliverStatus({ sessionId: 's-kept-3', usageBuckets: READ() } as StatuslineData, () => win as never)
      deliverStatus({ sessionId: 's-kept-3', usageBuckets: [] } as StatuslineData, () => win as never)
      deliverStatus({ sessionId: 's-kept-3', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].usageBuckets).toBeUndefined()
    })

    it('a session that never had a read has nothing kept; what is kept is for the session that read it', () => {
      deliverStatus({ sessionId: 's-kept-none', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].usageBuckets).toBeUndefined()
      deliverStatus({ sessionId: 's-kept-a', usageBuckets: READ() } as StatuslineData, () => win as never)
      deliverStatus({ sessionId: 's-kept-other', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].usageBuckets).toBeUndefined()
      deliverStatus({ sessionId: 's-kept-a', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(drawnWindows().map((b) => b.key)).toEqual(['session:', 'weekly_all:', 'weekly_scoped:Fable'])
      // Many sessions each keep theirs: none is pushed out by the others (a read goes with its run, not by a count).
      for (let i = 0; i < 400; i++) deliverStatus({ sessionId: `s-many-${i}`, usageBuckets: READ() } as StatuslineData, () => win as never)
      deliverStatus({ sessionId: 's-many-0', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(drawnWindows()).toHaveLength(3)
      deliverStatus({ sessionId: 's-kept-a', rateLimitCurrent: 62, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(drawnWindows()).toHaveLength(3)
    })

    it('the extra usage of the last read is kept with it: drawn with the time of that read, and switched off when the live figures contradict the read', () => {
      const EXTRA = { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }
      deliverStatus({ sessionId: 's-kept-5', usageBuckets: READ(), rateLimitExtra: EXTRA } as StatuslineData, () => win as never)
      // The first status carries its own extra usage, as read now: no time of its own is added.
      expect(sent[sent.length - 1].rateLimitExtraAt).toBeUndefined()
      vi.setSystemTime(t1 + 3 * HOUR)
      deliverStatus({ sessionId: 's-kept-5', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H, rateLimitWeekly: 44, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1]).toMatchObject({ rateLimitExtra: EXTRA, rateLimitExtraAt: t1 })
      // Live figures of another account: nothing of its read is drawn, its extra usage included.
      deliverStatus({ sessionId: 's-kept-5', rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].rateLimitExtra).toEqual({ enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 })
      expect(sent[sent.length - 1].rateLimitExtraAt).toBeUndefined()
      // And a fresh read that the live figures contradict.
      deliverStatus({ sessionId: 's-kept-6', usageBuckets: READ(), rateLimitExtra: EXTRA, rateLimitCurrent: 61, rateLimitCurrentResets: '2026-12-02T18:00:00.000Z', rateLimitWeekly: 5, rateLimitWeeklyResets: RESET_WK } as StatuslineData, () => win as never)
      expect(sent[sent.length - 1].rateLimitExtra).toEqual({ enabled: false, utilization: 0, usedUsd: 0, limitUsd: 0 })
    })

    it('what is filed is not changed: the sink is handed the live figures alone, as before', () => {
      const got: UsageBucket[][] = []
      setStatuslineUsageSink((_sid, buckets) => { got.push(buckets as UsageBucket[]) })
      deliverStatus({ sessionId: 's-kept-4', usageBuckets: READ() } as StatuslineData, () => win as never)
      deliverStatus({ sessionId: 's-kept-4', rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
      expect(show(got[1])).toEqual([`session:=61@${FIVE_H}`])
    })

    // PARI42 PR 2 (the recheck's MINOR): the kept read is the run's. A Restart or a Switch account ends the run and
    // starts another under the same tab id, which must not draw the earlier account's limits by model and extra usage.
    // It is let go of through the release table (release-table.ts: the run's end walks the cleanup rows, and a
    // feature that keeps a store per tab says hold(tabId, row, release) where it keeps it), not by a bound of its own.
    describe('the kept read goes with the run it was read for', () => {
      const EXTRA = { enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 }
      const OLD = (): UsageBucket[] => [...READ().slice(0, 2), bucket('weekly_scoped:Fable', 'Fable', 'weekly', 97, RESET_WK)]
      /** The end of a run as the table walks it: the cleanup rows, held ones by the tab's id. */
      const endRun = async (id: string) => {
        const { RELEASE_ROWS, walkCleanup } = await import('../../../src/main/sessions/release-table')
        const fixed = RELEASE_ROWS.filter((r) => r.block === 'cleanup' && !('held' in r && r.held)).map((r) => [r.row, () => {}])
        walkCleanup(Object.fromEntries(fixed) as never, id)
      }
      const cases: Array<[string, Record<string, unknown>]> = [
        ['both accounts reset at the same minute', { rateLimitCurrent: 1, rateLimitCurrentResets: RESET_5H_SAME, rateLimitWeekly: 2, rateLimitWeeklyResets: RESET_WK }],
        ['the new account reports its 5-hour window alone, and the old one is over', { rateLimitCurrent: 1, rateLimitCurrentResets: '2026-12-02T22:00:00.000Z' }],
        ['the new account\'s figures carry no reset time', { rateLimitCurrent: 1, rateLimitWeekly: 2 }],
      ]
      for (const [name, live] of cases) {
        it(`a run that ended: a status of another account with its own figures alone draws nothing of the earlier read (${name})`, async () => {
          const id = `s-run-${cases.findIndex((c) => c[0] === name)}`
          deliverStatus({ sessionId: id, usageBuckets: OLD(), rateLimitExtra: EXTRA } as StatuslineData, () => win as never)
          const heldBefore = heldRowsOf(id)
          vi.setSystemTime(t1 + 5 * HOUR)
          await endRun(id)
          deliverStatus({ sessionId: id, accountEmail: 'b@example.com', ...live } as StatuslineData, () => win as never)
          const out = sent[sent.length - 1]
          expect(out.usageBuckets, 'no limit by model of the earlier account').toBeUndefined()
          expect(out.rateLimitExtra, 'no extra usage of the earlier account').toBeUndefined()
          expect(heldBefore, 'the kept read is held under the run\'s cleanup, by the tab\'s id').toContain('keptRead')
        })
      }

      it('a run that goes on keeps its read, and the run after the end that reads again keeps the new one', async () => {
        const id = 's-run-on'
        deliverStatus({ sessionId: id, usageBuckets: OLD() } as StatuslineData, () => win as never)
        deliverStatus({ sessionId: id, rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
        expect(drawnWindows().map((b) => b.key)).toContain('weekly_scoped:Fable')
        await endRun(id)
        deliverStatus({ sessionId: id, usageBuckets: [bucket('session:', '5h', 'session', 4, FIVE_H), bucket('weekly_scoped:Sonnet', 'Sonnet', 'weekly', 7, RESET_WK)] } as StatuslineData, () => win as never)
        deliverStatus({ sessionId: id, rateLimitCurrent: 61, rateLimitCurrentResets: FIVE_H } as StatuslineData, () => win as never)
        expect(drawnWindows().map((b) => b.key)).toEqual(['session:', 'weekly_scoped:Sonnet'])
      })
    })
  })
})
