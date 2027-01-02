// Who asks a machine for its saved limits, and when (2.1.3-beta.42, PARI42 PR 8):
// remote-helper/machine-limits.ts, keyed by the machine (or the container on it)
// and the sign-in folder. Once when a tab's connection is up, once when a tab
// reports new windows, and at most once a minute for each key however many tabs;
// one answer serves every tab with that key. A connection to a holder without the
// capability, or a provider that keeps no copy, is no asker at all.
//
// PURE: the asks and the clock are stand-ins.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  LIMITS_ASK_EVERY_MS, limitsTabOf, limitsTabUp, _resetMachineLimitsForTest, type LimitsTab,
} from '../../../src/main/remote-helper/machine-limits'
import type { HelperLimitsReport } from '../../../src/shared/helper-limits'

let now = 1_000_000
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)) }

const REPORT = (percent: number): HelperLimitsReport => ({
  now: 1766368800000,
  copy: { at: 1766368200000, accountUuid: 'u1', limits: [{ group: 'session', kind: 'session', percent, resetsAt: null, severity: null, model: null }], extra: null },
  account: { uuid: 'u1', email: 'a@example.com' },
})

function tab(key: string, answer: () => Promise<HelperLimitsReport | null> = async () => REPORT(1)) {
  const asks = { n: 0 }
  const took: Array<{ report: HelperLimitsReport; at: number }> = []
  const t: LimitsTab = { key, ask: () => { asks.n++; return answer() }, take: (report, at) => { took.push({ report, at }) } }
  return { t, asks, took }
}

beforeEach(() => {
  now = 1_000_000
  _resetMachineLimitsForTest({ now: () => now })
})

describe('once a minute for a key, one answer for every tab', () => {
  it('a tab up asks once and takes the answer, with the time it came', async () => {
    const a = tab('d1|.claude.json')
    limitsTabUp(a.t)
    await settle()
    expect(a.asks.n).toBe(1)
    expect(a.took).toEqual([{ report: REPORT(1), at: now }])
  })

  it('a second tab of the key within the minute asks nothing and takes the same answer', async () => {
    const a = tab('d1|.claude.json')
    const b = tab('d1|.claude.json', async () => REPORT(2))
    limitsTabUp(a.t)
    await settle()
    now += 10_000
    limitsTabUp(b.t)
    await settle()
    expect(a.asks.n + b.asks.n).toBe(1)
    expect(b.took).toEqual([{ report: REPORT(1), at: 1_000_000 }])
  })

  it('two tabs up together share one ask in flight', async () => {
    const a = tab('d1|.claude.json')
    const b = tab('d1|.claude.json')
    limitsTabUp(a.t)
    limitsTabUp(b.t)
    await settle()
    expect(a.asks.n + b.asks.n).toBe(1)
    expect(a.took).toHaveLength(1)
    expect(b.took).toHaveLength(1)
  })

  it('new windows within the minute ask nothing; after it they ask again, and every tab of the key takes it', async () => {
    let n = 0
    const a = tab('d1|.claude.json', async () => REPORT(++n))
    const b = tab('d1|.claude.json', async () => REPORT(++n))
    limitsTabUp(a.t)
    const second = limitsTabUp(b.t)
    await settle()
    now += LIMITS_ASK_EVERY_MS - 1
    second.due()
    await settle()
    expect(n).toBe(1)
    now += 1
    second.due()
    await settle()
    expect(n).toBe(2)
    expect(a.took.at(-1)!.report).toEqual(REPORT(2))
    expect(b.took.at(-1)!.report).toEqual(REPORT(2))
  })

  it('another folder or another machine is another key', async () => {
    const a = tab('d1|.claude.json')
    const b = tab('d1|.aicc/accounts/acct-1/.claude.json')
    const c = tab('d2|.claude.json')
    limitsTabUp(a.t)
    limitsTabUp(b.t)
    limitsTabUp(c.t)
    await settle()
    expect([a.asks.n, b.asks.n, c.asks.n]).toEqual([1, 1, 1])
  })

  it('a failed ask, or an answer that does not read, keeps nothing; the next due after the minute asks again', async () => {
    let n = 0
    const a = tab('d1|.claude.json', async () => { n++; if (n === 1) throw new Error('the link dropped'); if (n === 2) return null; return REPORT(3) })
    const asker = limitsTabUp(a.t)
    await settle()
    expect(a.took).toEqual([])
    now += LIMITS_ASK_EVERY_MS
    asker.due()
    await settle()
    expect(a.took).toEqual([])
    now += LIMITS_ASK_EVERY_MS
    asker.due()
    await settle()
    expect(a.took).toHaveLength(1)
  })

  it('a tab gone takes nothing more, and its due asks nothing', async () => {
    let release: (r: HelperLimitsReport) => void = () => {}
    const a = tab('d1|.claude.json', () => new Promise<HelperLimitsReport>((r) => { release = r }))
    const asker = limitsTabUp(a.t)
    asker.gone()
    release(REPORT(1))
    await settle()
    expect(a.took).toEqual([])
    now += LIMITS_ASK_EVERY_MS
    asker.due()
    await settle()
    expect(a.asks.n).toBe(1)
  })

  it('a tab up again (a new connection) is asked for on its own connection', async () => {
    const first = tab('d1|.claude.json')
    const second = tab('d1|.claude.json', async () => REPORT(9))
    const before = limitsTabUp(first.t)
    await settle()
    now += LIMITS_ASK_EVERY_MS
    before.gone()
    limitsTabUp(second.t)
    await settle()
    expect([first.asks.n, second.asks.n]).toEqual([1, 1])
    expect(first.took).toHaveLength(1)
  })
})

describe('a sign-in asks now, whatever the minute (the sign-in\'s own rule bounds it)', () => {
  it('asks on the tab\'s own connection, answers with the report and gives it to the key\'s tabs', async () => {
    let n = 0
    const a = tab('c1|.claude.json', async () => REPORT(++n))
    const asker = limitsTabUp(a.t)
    await settle()
    await expect(asker.now()).resolves.toEqual(REPORT(2))
    expect(a.took.at(-1)!.report).toEqual(REPORT(2))
  })
  it('an answer of an ask that began before the one already held is dropped, however late it comes', async () => {
    const answers: Array<(r: HelperLimitsReport) => void> = []
    const a = tab('c1|.claude.json', () => new Promise<HelperLimitsReport>((r) => { answers.push(r) }))
    const asker = limitsTabUp(a.t) // the first ask (a connection up), before the sign-in
    const signedIn = asker.now() // the second, after it
    answers[1](REPORT(2))
    await settle()
    answers[0](REPORT(1)) // the earlier account's answer, last
    await settle()
    expect(a.took.map((t) => t.report.copy!.limits[0].percent)).toEqual([2])
    await expect(signedIn).resolves.toEqual(REPORT(2))
    // The key keeps the newer answer: a tab up now takes it.
    const b = tab('c1|.claude.json')
    limitsTabUp(b.t)
    await settle()
    expect(b.took.map((t) => t.report.copy!.limits[0].percent)).toEqual([2])
  })

  it('of two asks at once, the older one\'s caller is answered with the newer answer', async () => {
    const answers: Array<(r: HelperLimitsReport) => void> = []
    const a = tab('c2|.claude.json', () => new Promise<HelperLimitsReport>((r) => { answers.push(r) }))
    const asker = limitsTabUp(a.t)
    const older = asker.now()
    const newer = asker.now()
    answers[2](REPORT(3))
    await settle()
    answers[1](REPORT(2))
    await expect(older).resolves.toEqual(REPORT(3))
    await expect(newer).resolves.toEqual(REPORT(3))
  })

  it('a tab gone answers null and asks nothing', async () => {
    const a = tab('c1|.claude.json')
    const asker = limitsTabUp(a.t)
    await settle()
    asker.gone()
    await expect(asker.now()).resolves.toBeNull()
    expect(a.asks.n).toBe(1)
  })
})

describe('the tab\'s asker: none for a holder without the word, or a provider that keeps no copy', () => {
  const conn = (limits: boolean) => ({ limits, readLimits: vi.fn(async () => ({ reply: { t: 'limits.report', re: 2, now: 1, copy: null, account: null }, size: 60 })) })
  it('a connection that did not ack limits is no asker', () => {
    const c = conn(false)
    expect(limitsTabOf({ conn: c, did: 'd1', file: '.claude.json', take: () => {} })).toBeNull()
    expect(c.readLimits).not.toHaveBeenCalled()
  })
  it('a provider that names no file is no asker', () => {
    expect(limitsTabOf({ conn: conn(true), did: 'd1', file: null, take: () => {} })).toBeNull()
  })
  it('the asker is keyed by the machine and the file, sends the file and reads the report strictly', async () => {
    const c = conn(true)
    const t = limitsTabOf({ conn: c, did: 'd1', file: '.claude.json', take: () => {} })!
    expect(t.key).toBe('d1|.claude.json')
    await expect(t.ask()).resolves.toEqual({ now: 1, copy: null, account: null })
    expect(c.readLimits).toHaveBeenCalledWith('.claude.json')
    c.readLimits.mockResolvedValueOnce({ reply: { t: 'limits.report', re: 4, now: 1, copy: null, account: null, more: 1 } as never, size: 70 })
    await expect(t.ask()).resolves.toBeNull()
  })
})
