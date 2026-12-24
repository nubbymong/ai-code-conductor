// A machine's usage read (2.1.3-beta.36, lane SVB; src/main/helper-usage.ts),
// with stand-in links and fake timers:
//  - every open link of that machine that acked `usage` is read exactly
//    twice, USAGE_READ_GAP_MS apart, all at once, within one deadline;
//  - shares come from the change in CPU time over the holder's own clock,
//    memory from the newer reading, and the helper's figure is the holders'
//    own added up; a holder that gave nothing is a row of nulls, counted;
//  - a helper before 0.4.0 is never asked; an unknown key sends nothing;
//  - reads of one machine asked together share one; no timer is left after;
//  - it does not ride the helpers' reports: the collector asks nothing more.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { createMachineUsageReader, readUsageReport, shareOf, type UsageLink } from '../../../src/main/helper-usage'
import { HelperHealthCollector } from '../../../src/main/helper-health'
import { HELPER_HEALTH_THIS_COMPUTER, USAGE_READ_DEADLINE_MS, USAGE_READ_GAP_MS } from '../../../src/shared/service-health'

interface Fake extends UsageLink {
  reads: number
  healthReads: number
  /** The reports it answers, in turn. */
  answers: Array<{ at: number; own: [number | null, number | null]; session: [number | null, number | null, number | null] }>
  /** Never answers. */
  silent?: boolean
  readHealth: () => Promise<{ reply: unknown; size: number }>
  health: boolean
}

function report(re: number, a: Fake['answers'][number]) {
  const reply = { t: 'usage.report', re, at: a.at, own: { cpu_us: a.own[0], rss: a.own[1] }, session: { cpu_us: a.session[0], rss: a.session[1], procs: a.session[2] } }
  return { reply, size: JSON.stringify(reply).length }
}

function link(session: string, machine: string | null, answers: Fake['answers'], o: { usage?: boolean; silent?: boolean; started?: number } = {}): Fake {
  const f: Fake = {
    machine,
    holder: { session, started: o.started ?? 1_765_190_000_000 },
    usage: o.usage ?? true,
    health: true,
    isClosed: false,
    reads: 0,
    healthReads: 0,
    answers,
    silent: o.silent,
    readUsage: async () => {
      const n = f.reads++
      if (f.silent) return new Promise(() => { /* never */ })
      return report(2 + n * 2, f.answers[Math.min(n, f.answers.length - 1)])
    },
    readHealth: async () => { f.healthReads++; return new Promise(() => { /* never */ }) },
  }
  return f
}

const A1 = { at: 1000, own: [1_000_000, 4_000_000] as [number, number], session: [10_000_000, 500_000_000, 2] as [number, number, number] }
// 400 ms later by the holder's clock: own +4 ms CPU (1 % of a core), session +200 ms CPU (50 %).
const A2 = { at: 1400, own: [1_004_000, 4_100_000] as [number, number], session: [10_200_000, 520_000_000, 3] as [number, number, number] }

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

async function settle<T>(p: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(USAGE_READ_DEADLINE_MS + 100)
  return p
}

describe('a machine\'s usage read', () => {
  it('reads each usage link of the machine exactly twice, 400 ms apart, and works out the shares', async () => {
    const a = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const b = link('rm' + 'b'.repeat(30), 'dev-1', [A1, A2])
    const other = link('rm' + 'c'.repeat(30), 'dev-2', [A1, A2])
    const local = link('pt' + 'd'.repeat(30), null, [A1, A2])
    const r = createMachineUsageReader({ links: () => [a, b, other, local], now: () => 5_000 })
    const p = r.read('dev-1')
    await vi.advanceTimersByTimeAsync(0)
    // Both asked at once, before the gap.
    expect([a.reads, b.reads]).toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(USAGE_READ_GAP_MS - 1)
    expect([a.reads, b.reads]).toEqual([1, 1])
    await vi.advanceTimersByTimeAsync(1)
    expect([a.reads, b.reads]).toEqual([2, 2])
    // Answered with the second reads, long before the deadline: the clock is
    // not moved on, so a deadline left running would still be counted below.
    const got = await p
    expect([a.reads, b.reads, other.reads, local.reads]).toEqual([2, 2, 0, 0])
    expect(got).toEqual({
      machine: 'dev-1',
      at: 5_000,
      helper: { cpu: 200, mem: 8_200_000 },
      sessions: [
        { session: a.holder.session, cpu: 5000, mem: 520_000_000 },
        { session: b.holder.session, cpu: 5000, mem: 520_000_000 },
      ],
    })
    // Nothing is left running.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('this computer is HELPER_HEALTH_THIS_COMPUTER: its links have no machine', async () => {
    const local = link('pt' + 'd'.repeat(30), null, [A1, A2])
    const remote = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const r = createMachineUsageReader({ links: () => [remote, local], now: () => 1 })
    const got = await settle(r.read(HELPER_HEALTH_THIS_COMPUTER))
    expect(got.sessions.map((s) => s.session)).toEqual([local.holder.session])
    expect([local.reads, remote.reads]).toEqual([2, 0])
  })

  it('a helper before 0.4.0 is never asked: its session is a row of nulls; totals add what answered', async () => {
    const old = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2], { usage: false })
    const fresh = link('rm' + 'b'.repeat(30), 'dev-1', [A1, A2])
    const r = createMachineUsageReader({ links: () => [old, fresh], now: () => 1 })
    const got = await settle(r.read('dev-1'))
    expect(old.reads).toBe(0)
    expect(got.sessions.filter((x) => x.cpu === null && x.mem === null)).toHaveLength(1)
    expect(got.sessions).toEqual([{ session: old.holder.session, cpu: null, mem: null }, { session: fresh.holder.session, cpu: 5000, mem: 520_000_000 }])
    expect(got.helper).toEqual({ cpu: 100, mem: 4_100_000 })
  })

  it('one deadline for the whole read: a holder that does not answer in time has no figures, alone, and the totals add what answered', async () => {
    const slow = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2], { silent: true })
    const quick = link('rm' + 'b'.repeat(30), 'dev-1', [A1, A2])
    const r = createMachineUsageReader({ links: () => [slow, quick], now: () => 1 })
    let done = false
    const p = r.read('dev-1').then((v) => { done = true; return v })
    await vi.advanceTimersByTimeAsync(USAGE_READ_DEADLINE_MS - 1)
    expect(done).toBe(false)
    // The quick holder was asked twice, a gap apart on its own, whatever the silent one did.
    expect([slow.reads, quick.reads]).toEqual([1, 2])
    await vi.advanceTimersByTimeAsync(1)
    const got = await p
    expect(got.sessions.filter((x) => x.cpu === null && x.mem === null)).toHaveLength(1)
    expect(got.sessions).toEqual([
      { session: slow.holder.session, cpu: null, mem: null },
      { session: quick.holder.session, cpu: 5000, mem: 520_000_000 },
    ])
    expect(got.helper).toEqual({ cpu: 100, mem: 4_100_000 })
    // Neither the deadline nor a gap is left running.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a holder that is slow to its first answer is read on its own gap, and one whose second read fails has no figures, alone', async () => {
    const lateFirst = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const base = lateFirst.readUsage
    let n = 0
    lateFirst.readUsage = async () => {
      if (n++ === 0) await new Promise<void>((resolve) => setTimeout(resolve, 1000))
      return base()
    }
    const quick = link('rm' + 'b'.repeat(30), 'dev-1', [A1, A2])
    const failsSecond = link('rm' + 'c'.repeat(30), 'dev-1', [A1, A2])
    let c = 0
    failsSecond.readUsage = async () => {
      if (c++ === 1) throw new Error('closed')
      return report(2, A1)
    }
    const r = createMachineUsageReader({ links: () => [lateFirst, quick, failsSecond], now: () => 1 })
    const got = await settle(r.read('dev-1'))
    expect(got.sessions.filter((x) => x.cpu === null && x.mem === null)).toHaveLength(1)
    expect(got.sessions.map((s) => s.cpu !== null)).toEqual([true, true, false])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an unknown key answers empty and asks nothing', async () => {
    const a = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const r = createMachineUsageReader({ links: () => [a], now: () => 7 })
    const got = await settle(r.read('nope'))
    expect(got).toEqual({ machine: 'nope', at: 7, helper: { cpu: null, mem: null }, sessions: [] })
    expect(a.reads).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reads of one machine asked together share one read', async () => {
    const a = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const r = createMachineUsageReader({ links: () => [a], now: () => 1 })
    const p1 = r.read('dev-1')
    const p2 = r.read('dev-1')
    expect(p2).toBe(p1)
    await settle(p1)
    expect(a.reads).toBe(2)
    // A read asked after it is a new one.
    await settle(r.read('dev-1'))
    expect(a.reads).toBe(4)
  })

  it('a closed link is not read, and two links to one holder are read once', async () => {
    const a = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const twin = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const shut = { ...link('rm' + 'e'.repeat(30), 'dev-1', [A1, A2]), isClosed: true }
    const r = createMachineUsageReader({ links: () => [a, twin, shut], now: () => 1 })
    const got = await settle(r.read('dev-1'))
    expect([a.reads, twin.reads]).toEqual([2, 0])
    expect(got.sessions).toHaveLength(1)
  })

  it('does not ride the helpers\' reports: the collector asks nothing more for a usage read', async () => {
    const a = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2])
    const collector = new HelperHealthCollector({ links: () => [a], givenUp: () => new Map(), now: () => Date.now() })
    const r = createMachineUsageReader({ links: () => [a], now: () => 1 })
    const before = a.healthReads
    await settle(r.read('dev-1'))
    expect(a.healthReads).toBe(before)
    void collector
  })
})

describe('the shares and the strict reading', () => {
  it('a share is the change in CPU time over the holder\'s clock, in hundredths of a percent; a fall or no time is none', () => {
    expect(shareOf(0, 1_000_000, 1000)).toBe(10_000)
    expect(shareOf(0, 4_000, 400)).toBe(100)
    expect(shareOf(5, 4, 400)).toBeNull()
    expect(shareOf(0, 4, 0)).toBeNull()
    expect(shareOf(null, 4, 400)).toBeNull()
  })

  it('a report out of its contract is dropped whole', () => {
    const good = report(2, A1)
    expect(readUsageReport(good.reply, good.size)).toEqual(good.reply)
    const bad = (patch: Record<string, unknown>) => ({ ...good.reply, ...patch })
    expect(readUsageReport(bad({ extra: 1 }), good.size)).toBeNull()
    expect(readUsageReport(bad({ at: -1 }), good.size)).toBeNull()
    expect(readUsageReport(bad({ own: { cpu_us: 1 } }), good.size)).toBeNull()
    expect(readUsageReport(bad({ session: { cpu_us: 1, rss: 1, procs: 257 } }), good.size)).toBeNull()
    expect(readUsageReport(bad({ session: { cpu_us: 0.5, rss: 1, procs: 1 } }), good.size)).toBeNull()
    expect(readUsageReport(bad({ t: 'health.report' }), good.size)).toBeNull()
    expect(readUsageReport(good.reply, 513)).toBeNull()
    expect(readUsageReport(good.reply, 0)).toBeNull()
    // Null figures read: a figure the system did not give.
    const none = { t: 'usage.report', re: 4, at: 1, own: { cpu_us: null, rss: null }, session: { cpu_us: null, rss: null, procs: null } }
    expect(readUsageReport(none, 100)).toEqual(none)
  })
})

describe('a machine that does not answer in time is said once', () => {
  it('once when it begins, and again after a read in time', async () => {
    const lines: string[] = []
    const holder = link('rm' + 'a'.repeat(30), 'dev-1', [A1, A2], { silent: true })
    const r = createMachineUsageReader({ links: () => [holder], now: () => 1, log: (l) => lines.push(l) })
    for (let n = 0; n < 2; n++) await settle(r.read('dev-1'))
    expect(lines).toHaveLength(1)
    holder.silent = false
    await settle(r.read('dev-1'))
    holder.silent = true
    await settle(r.read('dev-1'))
    expect(lines).toHaveLength(2)
  })
})

// 2.1.3-beta.43 (#850): the Services page reads every card as it opens, so a user who opens and shuts it
// asks often. What that costs is bounded here, on the made-up machine a crowded card stands for.
describe('forty sessions on one machine, the page opened ten times in five seconds', () => {
  const forty = (o: { silent?: number } = {}) => Array.from({ length: 40 }, (_, i) => link(`rm${String(i).padStart(30, '0')}`, 'dev-1', [A1, A2], { silent: i === o.silent }))
  const asked = (links: Fake[]) => links.reduce((n, l) => n + l.reads, 0)

  it('there are never two readings of the machine at once, and a reading asks at most eighty times', async () => {
    const links = forty()
    const r = createMachineUsageReader({ links: () => links, now: () => 1 })
    const answers: Array<Promise<unknown>> = []
    let most = 0
    // An opening every 500 ms, while the last reading may still run (each takes the 400 ms gap).
    for (let i = 0; i < 10; i++) {
      const before = asked(links)
      answers.push(r.read('dev-1'))
      // A second ask in the same moment joins it.
      answers.push(r.read('dev-1'))
      await vi.advanceTimersByTimeAsync(500)
      most = Math.max(most, asked(links) - before)
    }
    await Promise.all(answers)
    expect(most).toBe(80)
    expect(asked(links)).toBe(10 * 80)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an opening during a reading sends nothing, and one link that never answers costs the one deadline and leaves its dash', async () => {
    const links = forty({ silent: 7 })
    const r = createMachineUsageReader({ links: () => links, now: () => 1 })
    const first = r.read('dev-1')
    const answers = [first]
    let done = false
    void first.then(() => { done = true })
    for (let i = 0; i < 9; i++) {
      await vi.advanceTimersByTimeAsync(300)
      answers.push(r.read('dev-1'))
    }
    // 2.7 s on: still the one reading, the answering links asked twice and the silent one once.
    expect([done, asked(links)]).toEqual([false, 39 * 2 + 1])
    await vi.advanceTimersByTimeAsync(USAGE_READ_DEADLINE_MS - 2_700)
    const got = await first
    expect(await Promise.all(answers)).toEqual(Array.from({ length: 10 }, () => got))
    expect([got.sessions.filter((x) => x.cpu === null).length, got.sessions[7]]).toEqual([1, { session: links[7].holder.session, cpu: null, mem: null }])
    expect(got.sessions.filter((s) => s.cpu !== null)).toHaveLength(39)
    expect([asked(links), vi.getTimerCount()]).toEqual([79, 0])
  })
})
