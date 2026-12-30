// The helpers' reports for the Services overlay (2.1.3-beta.32, plan v3.3 lane
// L17 step L17.2): src/main/helper-health.ts, on stand-in
// links (the connection's own side is session-helper-connection-health.test.ts).
//  - readHealthReport takes the contract's report and nothing else: exactly
//    its fields, each within its bound, the whole at most 4096 bytes; a
//    report out of any bound is dropped whole;
//  - at most one ask in flight per holder;
//  - each holder asked at most once a minute while the overlay is closed,
//    once every 10 s while it is open;
//  - an ask with no answer in 3 s is no report, and its late answer is not taken;
//  - a holder before 0.3.0 is never asked and reads as no report, as a
//    silent one does, never as an error;
//  - a machine's figures are its holders' added up; the window gets typed
//    figures only, no text from any machine;
//  - review round 2: a holder whose link drops and comes back keeps its last
//    report (its age tells how old); a machine a tab gave up its link to
//    carries when, until a link opens again.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import {
  HELPER_HEALTH_GONE_KEEP_MS, HELPER_HEALTH_GONE_MAX, HELPER_HEALTH_MACHINES_MAX, HelperHealthCollector, addHistories, readHealthReport, versionOf, type HolderLink,
} from '../../../src/main/helper-health'
import {
  HELPER_STATUS_CPU_MAX, HELPER_STATUS_FIELDS, HELPER_STATUS_HISTORY_MAX, HELPER_STATUS_NUMBER_MAX, HELPER_STATUS_REPORT_MAX_BYTES,
} from '../../../src/shared/helper-status'
import {
  HELPER_HEALTH_ASK_TIMEOUT_MS, HELPER_HEALTH_CLOSED_EVERY_MS, HELPER_HEALTH_OPEN_EVERY_MS, HELPER_HEALTH_THIS_COMPUTER, HELPER_HEALTH_WATCH_MS,
  type HelperHealthSnapshot,
} from '../../../src/shared/service-health'
import { lineFacts } from '../../../src/main/log-facts'

type Json = Record<string, unknown>

/** The contract's pinned line (src/shared/helper-status.ts), as an object. */
const PINNED: Json = { t: 'health.report', re: 2, version: '0.3.0', up: 185, started: 1765190000000, held: 1, cpu: 7, mem: 4329472, errors: 1, history: { cpu: [12, null, 7], mem: [4321280, null, 4325376] } }
const sizeOf = (m: unknown) => Buffer.byteLength(JSON.stringify(m))

function report(over: Json = {}): Json {
  return { ...PINNED, ...over }
}

describe('readHealthReport: the contract and nothing else', () => {
  it('reads the pinned report, as a copy', () => {
    const r = readHealthReport(PINNED, sizeOf(PINNED))
    expect(r).toEqual(PINNED)
    expect(r).not.toBe(PINNED)
    expect(r!.history.cpu).not.toBe((PINNED.history as Json).cpu)
  })

  it('reads the largest report the contract allows', () => {
    const full = report({ version: 'v'.repeat(64), up: HELPER_STATUS_NUMBER_MAX, started: HELPER_STATUS_NUMBER_MAX, cpu: HELPER_STATUS_CPU_MAX, mem: HELPER_STATUS_NUMBER_MAX, errors: HELPER_STATUS_NUMBER_MAX, history: { cpu: Array(30).fill(HELPER_STATUS_CPU_MAX), mem: Array(30).fill(HELPER_STATUS_NUMBER_MAX) } })
    expect(sizeOf(full)).toBeLessThanOrEqual(HELPER_STATUS_REPORT_MAX_BYTES)
    expect(readHealthReport(full, sizeOf(full))).not.toBeNull()
    expect(readHealthReport(report({ cpu: null, mem: null, history: { cpu: [], mem: [] } }), 200)).not.toBeNull()
  })

  // Each mutant breaks one bound of the contract; each is dropped whole.
  const out: Array<[string, Json]> = [
    ['a field more', report({ extra: 1 })],
    ['a field less', Object.fromEntries(Object.entries(PINNED).filter(([k]) => k !== 'errors'))],
    ['another type', report({ t: 'health.read' })],
    ['re not a whole number', report({ re: 2.5 })],
    ['re negative', report({ re: -2 })],
    ['a version of 65 characters', report({ version: 'v'.repeat(65) })],
    ['an empty version', report({ version: '' })],
    ['a version with a line end', report({ version: '0.3.0\n' })],
    ['a version with a direction override', report({ version: '0.3.0‮' })],
    ['a version that is a number', report({ version: 3 })],
    ['up negative', report({ up: -1 })],
    ['up past 2^53 - 1', report({ up: HELPER_STATUS_NUMBER_MAX + 1 })],
    ['up as text', report({ up: '185' })],
    ['started a fraction', report({ started: 1.5 })],
    ['held 2', report({ held: 2 })],
    ['held true', report({ held: true })],
    ['cpu past 100 cores', report({ cpu: HELPER_STATUS_CPU_MAX + 1 })],
    ['cpu negative', report({ cpu: -7 })],
    ['cpu a fraction', report({ cpu: 7.5 })],
    ['mem past 2^53 - 1', report({ mem: 2 ** 60 })],
    ['errors missing as null', report({ errors: null })],
    ['history with a key more', report({ history: { cpu: [], mem: [], disk: [] } })],
    ['history not an object', report({ history: [] })],
    ['history arrays of two lengths', report({ history: { cpu: [1], mem: [] } })],
    ['history past 30 samples', report({ history: { cpu: Array(HELPER_STATUS_HISTORY_MAX + 1).fill(1), mem: Array(HELPER_STATUS_HISTORY_MAX + 1).fill(1) } })],
    ['a cpu sample past its bound', report({ history: { cpu: [HELPER_STATUS_CPU_MAX + 1], mem: [1] } })],
    ['a mem sample as text', report({ history: { cpu: [1], mem: ['1'] } })],
  ]
  for (const [what, m] of out) {
    it(`drops a report with ${what}`, () => {
      expect(readHealthReport(m, sizeOf(m))).toBeNull()
    })
  }

  it('drops a report larger than 4096 bytes as it came, and one with no size', () => {
    expect(readHealthReport(PINNED, HELPER_STATUS_REPORT_MAX_BYTES + 1)).toBeNull()
    expect(readHealthReport(PINNED, 0)).toBeNull()
  })

  it('reads exactly the contract\'s field list', () => {
    expect([...HELPER_STATUS_FIELDS].sort()).toEqual(Object.keys(PINNED).sort())
    expect(readHealthReport(null, 10)).toBeNull()
    expect(readHealthReport([PINNED], 10)).toBeNull()
  })
})

describe('versionOf', () => {
  it('three whole numbers, or null', () => {
    expect(versionOf('0.3.0')).toEqual([0, 3, 0])
    expect(versionOf('12.40.7')).toEqual([12, 40, 7])
    expect(versionOf('0.3.0-dev')).toBeNull()
    expect(versionOf('0.3')).toBeNull()
    expect(versionOf('v0.3.0')).toBeNull()
  })
})

describe('addHistories: added up on the newest place', () => {
  it('each place the sum of the samples there, null where none has one', () => {
    expect(addHistories([[1, 2, 3], [10, 20]])).toEqual([1, 12, 23])
    expect(addHistories([[null, 2], [null]])).toEqual([null, 2])
    expect(addHistories([])).toEqual([])
    expect(addHistories([[1], []])).toEqual([1])
  })
})

/** A stand-in link: `answer` is what each ask resolves with (or a promise
 *  the test settles itself). */
interface FakeLink extends HolderLink {
  asks: number
  closed: boolean
  answer: () => Promise<{ reply: unknown; size: number }>
}
function link(machine: string | null, session: string, started: number, over: Partial<FakeLink> = {}): FakeLink {
  const l: FakeLink = {
    machine,
    holder: { session, started },
    health: true,
    closed: false,
    get isClosed() { return this.closed },
    asks: 0,
    answer: () => Promise.resolve({ reply: report({ started }), size: sizeOf(report({ started })) }),
    readHealth() { this.asks++; return this.answer() },
    ...over,
  }
  return l
}
const ok = (m: Json) => () => Promise.resolve({ reply: m, size: sizeOf(m) })

let now = 1_000_000
beforeEach(() => {
  vi.useFakeTimers()
  now = 1_000_000
})
afterEach(() => { vi.useRealTimers() })

function collector(links: FakeLink[], log: string[] = []) {
  return new HelperHealthCollector({ links: () => links.filter((l) => !l.closed), now: () => now, log: (line) => log.push(line) })
}
function machine(s: HelperHealthSnapshot, id: string) {
  return s.machines.find((m) => m.id === id)!
}
/** Moves the clock and the timers together. */
async function pass(ms: number): Promise<void> {
  now += ms
  await vi.advanceTimersByTimeAsync(ms)
}

describe('at most one ask in flight per holder', () => {
  it('a holder still answering is not asked again, however long it takes, until its ask settles', async () => {
    let settle!: (v: { reply: unknown; size: number }) => void
    const l = link(null, 'h1', 1, { answer: () => new Promise((r) => { settle = r }) })
    const c = collector([l])
    const first = c.read(true)
    await pass(HELPER_HEALTH_ASK_TIMEOUT_MS)
    await first
    expect(l.asks).toBe(1)
    // Past the open cadence: the first ask is still on its way.
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    await c.read(true)
    expect(l.asks).toBe(1)
    settle({ reply: report(), size: sizeOf(report()) })
    await pass(0)
    l.answer = ok(report())
    await c.read(true)
    expect(l.asks).toBe(2)
  })

  it('two passes at once ask once', async () => {
    const l = link(null, 'h1', 1)
    const c = collector([l])
    await Promise.all([c.read(true), c.read(true), c.sweep()])
    expect(l.asks).toBe(1)
  })
})

describe('the two cadences', () => {
  it('closed: once a minute at most', async () => {
    const l = link(null, 'h1', 1)
    const c = collector([l])
    await c.sweep()
    expect(l.asks).toBe(1)
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS - 1)
    await c.sweep()
    await c.read(false)
    expect(l.asks).toBe(1)
    await pass(1)
    await c.sweep()
    expect(l.asks).toBe(2)
  })

  it('open: once every 10 s at most, and open for 15 s after the overlay\'s last read', async () => {
    const l = link(null, 'h1', 1)
    const c = collector([l])
    await c.read(true)
    expect(l.asks).toBe(1)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS - 1)
    await c.read(true)
    expect(l.asks).toBe(1)
    await pass(1)
    await c.read(true)
    expect(l.asks).toBe(2)
    expect(c.watching()).toBe(true)
    // Closed: no read for 15 s, so the minute holds again.
    await pass(HELPER_HEALTH_WATCH_MS)
    expect(c.watching()).toBe(false)
    await c.sweep()
    expect(l.asks).toBe(2)
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS - HELPER_HEALTH_WATCH_MS)
    await c.sweep()
    expect(l.asks).toBe(3)
  })

  it('in the background: a pass a minute while the overlay is closed, until stopped; its reads ask every 10 s', async () => {
    const l = link(null, 'h1', 1)
    const c = collector([l])
    c.start()
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS - 1)
    expect(l.asks).toBe(0)
    await pass(1)
    expect(l.asks).toBe(1)
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    expect(l.asks).toBe(2)
    // The overlay opens just as the timer asked: not again.
    await c.read(true)
    expect(l.asks).toBe(2)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    expect(l.asks).toBe(3)
    c.stop()
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS * 3)
    expect(l.asks).toBe(3)
  })
})

describe('the timeout', () => {
  it('no answer in 3 s is no report, the read answers then, and a late answer is not taken', async () => {
    let settle!: (v: { reply: unknown; size: number }) => void
    const log: string[] = []
    const l = link(null, 'h1', 1, { answer: () => new Promise((r) => { settle = r }) })
    const c = collector([l], log)
    let done: HelperHealthSnapshot | null = null
    void c.read(true).then((s) => { done = s })
    await pass(HELPER_HEALTH_ASK_TIMEOUT_MS - 1)
    expect(done).toBeNull()
    await pass(1)
    expect(done).not.toBeNull()
    expect(machine(done!, HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ holders: 1, answered: 0, held: 0, cpu: null, mem: null, readAt: null })
    settle({ reply: report(), size: sizeOf(report()) })
    await pass(0)
    expect(machine(c.snapshot(), HELPER_HEALTH_THIS_COMPUTER).answered).toBe(0)
    expect(log.some((s) => /no answer in time/.test(s))).toBe(true)
  })
})

describe('no report, never an error', () => {
  it('a helper before 0.3.0 is never asked', async () => {
    const l = link('dev-a', 'h1', 1, { health: false })
    const c = collector([l])
    const s = await c.read(true)
    expect(l.asks).toBe(0)
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 1, answered: 0, older: 1, held: 0, cpu: null })
  })

  it('a silent one (its ask fails) reads as no report, and the read still answers', async () => {
    const l = link('dev-a', 'h1', 1, { answer: () => Promise.reject(Object.assign(new Error('the connection closed'), { code: 'io' })) })
    const c = collector([l])
    const s = await c.read(true)
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 1, answered: 0, older: 0 })
  })

  it('a report out of its bounds is dropped whole: no report from it, and the next one that reads is taken', async () => {
    const log: string[] = []
    const l = link(null, 'h1', 1, { answer: ok(report({ cpu: HELPER_STATUS_CPU_MAX + 1 })) })
    const c = collector([l], log)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 0, cpu: null })
    expect(log.some((s) => /out of its bounds, dropped/.test(s))).toBe(true)
    l.answer = ok(report({ cpu: 30 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 1, cpu: 30 })
    // And a good report followed by one out of bounds: the figures go.
    l.answer = ok(report({ held: 7 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 0, cpu: null })
  })

  it('this computer is always there, with no holders when none runs', async () => {
    const s = await collector([]).read(true)
    expect(s.machines).toEqual([expect.objectContaining({ id: HELPER_HEALTH_THIS_COMPUTER, holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null, history: { cpu: [], mem: [] }, linkedAt: null, lostAt: null })])
  })
})

describe('a machine is its holders added up', () => {
  it('sums, the longest uptime and its start, the newest version, the history on the newest place', async () => {
    const links = [
      link(null, 'l1', 100, { answer: ok(report({ started: 100, up: 50, held: 1, cpu: 10, mem: 1000, history: { cpu: [1, 2, 3], mem: [10, 20, 30] } })) }),
      link(null, 'l2', 200, { answer: ok(report({ started: 200, up: 900, held: 1, cpu: null, mem: 3000, history: { cpu: [null, 5], mem: [null, 40] } })) }),
      link('dev-b', 'r1', 300, { answer: ok(report({ started: 300, up: 7, held: 0, version: '0.3.1', history: { cpu: [], mem: [] } })) }),
      link('dev-a', 'r2', 400, { health: false }),
    ]
    const s = await collector(links).read(true)
    expect(s.machines.map((m) => m.id)).toEqual([HELPER_HEALTH_THIS_COMPUTER, 'dev-a', 'dev-b'])
    expect(machine(s, HELPER_HEALTH_THIS_COMPUTER)).toEqual({
      id: HELPER_HEALTH_THIS_COMPUTER, holders: 2, answered: 2, older: 0, held: 2, cpu: 10, mem: 4000, up: 900, started: 200, errors: 2,
      version: [0, 3, 0], readAt: now, history: { cpu: [1, 2, 8], mem: [10, 20, 70] }, linkedAt: now, lostAt: null, stoppedReporting: false,
    })
    expect(machine(s, 'dev-b')).toMatchObject({ holders: 1, answered: 1, held: 0, version: [0, 3, 1], up: 7, started: 300 })
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 1, answered: 0, older: 1 })
  })

  it('errors since the last report: the whole count at the first, then the change, a lower count read whole', async () => {
    const l = link(null, 'h1', 1, { answer: ok(report({ errors: 4 })) })
    const c = collector([l])
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(4)
    l.answer = ok(report({ errors: 6 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(2)
    l.answer = ok(report({ errors: 6 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(0)
    // A missed report keeps the count it is taken from.
    l.answer = () => Promise.reject(new Error('gone'))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    l.answer = ok(report({ errors: 9 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(3)
    l.answer = ok(report({ errors: 1 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(1)
  })

  it('a holder whose connection closed goes, and one holder on two connections is asked once, on the one that acked health', async () => {
    const old = link(null, 'h1', 1, { health: false })
    const fresh = link(null, 'h1', 1)
    const other = link(null, 'h2', 2)
    const links = [old, fresh, other]
    const c = collector(links)
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ holders: 2, answered: 2, older: 0 })
    expect([old.asks, fresh.asks, other.asks]).toEqual([0, 1, 1])
    other.closed = true
    expect(machine(c.snapshot(), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ holders: 1, answered: 1, held: 1 })
  })
})

describe('the processors a machine\'s CPU figures are shares of (helper 0.7.1)', () => {
  it('this computer: main\'s own count; another machine: the most its holders\' hellos name; none named: no count', async () => {
    const links = [
      link(null, 's1', 100, { cpus: 4 }),
      link('dev-a', 'r1', 200, { cpus: 2 }),
      link('dev-a', 'r2', 300, { cpus: 8 }),
      link('dev-a', 'r3', 400, { cpus: null }),
      link('dev-b', 'r4', 500),
    ]
    const c = new HelperHealthCollector({ links: () => links, processors: () => 16, now: () => now })
    const s = await c.read(true)
    expect(s.machines.map((m) => [m.id, m.cpus])).toEqual([[HELPER_HEALTH_THIS_COMPUTER, 16], ['dev-a', 8], ['dev-b', undefined]])
    expect(Object.keys(machine(s, 'dev-b'))).not.toContain('cpus')
  })

  it('another machine\'s count stays when the last session that named it ends and an earlier helper\'s goes on', async () => {
    const newer = link('dev-a', 'r1', 200, { cpus: 8 })
    const older = link('dev-a', 'r2', 300)
    const links = [newer, older]
    const c = collector(links)
    expect(machine(await c.read(true), 'dev-a').cpus).toBe(8)
    newer.closed = true
    expect(machine(c.snapshot(), 'dev-a')).toMatchObject({ holders: 1, cpus: 8 })
    // A holder that names its count is believed over what was kept.
    links.push(link('dev-a', 'r3', 400, { cpus: 4 }))
    expect(machine(c.snapshot(), 'dev-a').cpus).toBe(4)
  })
})

describe('the window gets typed figures only', () => {
  it('no string in the snapshot but the machine ids: no version text, no name', async () => {
    const links = [
      link(null, 'h1', 1, { answer: ok(report({ version: 'evil-text-from-a-machine' })) }),
      link('dev-a', 'h2', 2),
    ]
    const s = await collector(links).read(true)
    const strings: string[] = []
    const walk = (v: unknown): void => {
      if (typeof v === 'string') strings.push(v)
      else if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(s)
    expect(new Set(strings)).toEqual(new Set([HELPER_HEALTH_THIS_COMPUTER, 'dev-a']))
    expect(machine(s, HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 1, version: null })
    expect(Object.keys(machine(s, 'dev-a')).sort()).toEqual(['answered', 'cpu', 'errors', 'held', 'history', 'holders', 'id', 'linkedAt', 'lostAt', 'mem', 'older', 'readAt', 'started', 'stoppedReporting', 'up', 'version'])
    expect(Object.keys(s).sort()).toEqual(['capturedAt', 'machines', 'since'])
  })
})

describe('a machine that stopped reporting', () => {
  it('is said so from the read that finds its reports gone until they are back; never a machine of older helpers', async () => {
    const l = link('dev-a', 'h1', 1, { answer: ok(report({ held: 1 })) })
    const older = link('dev-b', 'h2', 2, { health: false })
    const c = collector([l, older])
    const stopped = (s: HelperHealthSnapshot) => s.machines.map((m) => [m.id, m.stoppedReporting])
    expect(stopped(await c.read(true))).toEqual([[HELPER_HEALTH_THIS_COMPUTER, false], ['dev-a', false], ['dev-b', false]])
    l.answer = () => Promise.reject(new Error('gone'))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(stopped(await c.read(true))).toEqual([[HELPER_HEALTH_THIS_COMPUTER, false], ['dev-a', true], ['dev-b', false]])
    l.answer = ok(report({ held: 1 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(stopped(await c.read(true))).toEqual([[HELPER_HEALTH_THIS_COMPUTER, false], ['dev-a', false], ['dev-b', false]])
  })
})

describe('the lines the app log gets (#849)', () => {
  const lines: string[] = []
  function told(links: FakeLink[], over: Partial<ConstructorParameters<typeof HelperHealthCollector>[0]> = {}) {
    lines.length = 0
    return new HelperHealthCollector({
      links: () => links.filter((l) => !l.closed), now: () => now,
      log: (line) => lines.push(`warn ${line}`), note: (line) => lines.push(`info ${line}`), ...over,
    })
  }
  const figures = '1 held, 0.4% CPU, 63 MB, up 23h 56m, errors 0, helper 0.5.0'
  const full = { held: 1, cpu: 40, mem: 63 * 1048576, up: 23 * 3600 + 56 * 60 + 9, errors: 0, version: '0.5.0' }

  it('a first report, no report and a report back are one line each, the reports with their figures', async () => {
    const l = link('dev-a', 'h1', 1, { answer: ok(report(full)) })
    const c = told([l])
    await c.read(true)
    expect(lines).toEqual([`info [helper-health] dev-a: first report, ${figures}`])
    lines.length = 0
    l.answer = () => Promise.reject(new Error('gone'))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    expect(lines).toEqual(['warn [helper-health] dev-a: no report (gone)'])
    lines.length = 0
    l.answer = ok(report(full))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    expect(lines).toEqual([`info [helper-health] dev-a: reporting again, ${figures}`])
  })

  it('two machines, asked every 10 s for three minutes: one line a minute each, with the figures of all its helpers', async () => {
    const links = [
      link('dev-a', 'h1', 1, { answer: ok(report(full)) }),
      link('dev-a', 'h2', 2, { answer: ok(report({ ...full, held: 1, cpu: 25, mem: null, up: 60, errors: 2 })) }),
      link(null, 'h3', 3, { answer: ok(report({ ...full, held: 0, cpu: null, up: 125, version: 'dev' })) }),
    ]
    const c = told(links)
    for (let i = 0; i <= 18; i++) {
      await c.read(true)
      await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    }
    const both = [
      '[helper-health] this-computer: 0 held, - CPU, 63 MB, up 0h 2m, errors 0',
      '[helper-health] dev-a: 2 held, 0.7% CPU, 63 MB, up 23h 56m, errors 2, helper 0.5.0',
    ]
    expect(lines).toEqual([
      ...both.map((x) => `info ${x.replace(': ', ': first report, ')}`),
      ...[1, 2, 3].flatMap(() => both.map((x) => `info ${x}`)),
    ])
    // The line of this computer's helper names it as the other lines do.
    expect(lineFacts(both[0], { tag: 'helper-health', clean: (t) => t }).fields).toContain('machine=this-computer')
  })

  it('a machine back after 12 minutes without a link: one line with what was missed, out of the helper\'s own samples', async () => {
    const history = { cpu: Array.from({ length: 30 }, (_v, i) => (i === 28 ? null : i * 10)), mem: Array.from({ length: 30 }, (_v, i) => (60 + i) * 1048576) }
    const first = link('dev-a', 'h1', 1, { answer: ok(report({ ...full, history })) })
    const links = [first]
    const c = told(links)
    await c.read(false)
    lines.length = 0
    first.closed = true
    for (let i = 0; i < 11; i++) { await pass(HELPER_HEALTH_CLOSED_EVERY_MS); await c.read(false) }
    expect(lines).toEqual([])
    links.push(link('dev-a', 'h1', 1, { answer: ok(report({ ...full, history })) }))
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    await c.read(false)
    expect(lines).toEqual([
      'info [helper-health] dev-a: 12 min without a link: CPU 1.8 1.9 2.0 2.1 2.2 2.3 2.4 2.5 2.6 2.7 - 2.9, memory 78 79 80 81 82 83 84 85 86 87 88 89 MB',
      `info [helper-health] dev-a: ${figures}`,
    ])
  })

  it('a helper that was not there before the gap had none of it: no line of what was missed', async () => {
    const history = { cpu: Array(30).fill(10), mem: Array(30).fill(1048576) }
    const first = link('dev-a', 'h1', 1, { answer: ok(report({ ...full, history })) })
    // Another machine's helper is there all along: it says nothing of whether this machine's was.
    const links = [first, link('dev-b', 'h2', 2, { answer: ok(report({ ...full, history })) })]
    const c = told(links)
    await c.read(false)
    // Its last tab is closed, and a tab opened hours later starts a helper of its own.
    first.closed = true
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    await c.read(false)
    await pass(3 * 3_600_000)
    links.push(link('dev-a', 'h9', 9, { answer: ok(report({ ...full, history })) }))
    lines.length = 0
    await c.read(false)
    expect(lines.filter((l) => l.includes('dev-a:'))).toEqual([`info [helper-health] dev-a: ${figures}`])
  })

  it('a long gap gives at most the 30 samples the helper keeps', async () => {
    const history = { cpu: Array(30).fill(10), mem: Array(30).fill(1048576) }
    const first = link('dev-a', 'h1', 1, { answer: ok(report({ ...full, history })) })
    const links = [first]
    const c = told(links)
    await c.read(false)
    first.closed = true
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    await c.read(false)
    await pass(3 * 3_600_000)
    links.push(link('dev-a', 'h1', 1, { answer: ok(report({ ...full, history })) }))
    lines.length = 0
    await c.read(false)
    expect(lines[0]).toBe(`info [helper-health] dev-a: 181 min without a link: CPU ${Array(30).fill('0.1').join(' ')}, memory ${Array(30).fill(1).join(' ')} MB`)
  })

  it('what it keeps to write a line by goes when the machine is no longer listed', async () => {
    const lost = new Map<string, number>()
    const first = link('dev-first', 'h1', 1, { answer: ok(report(full)) })
    const links = [first]
    const c = told(links, { givenUp: () => lost })
    const kept = c as unknown as { lines: Map<string, unknown>; toldLost: Map<string, unknown> }
    lost.set('dev-gone', Date.now())
    await c.read(false)
    expect([...kept.lines.keys()]).toContain('dev-first')
    expect([...kept.toldLost.keys()]).toEqual(['dev-gone'])
    // Its link goes, and as many other machines as the list holds are linked after it.
    first.closed = true
    lost.clear()
    for (let i = 0; i < HELPER_HEALTH_MACHINES_MAX; i++) links.push(link(`dev-${i}`, `s${i}`, i + 2, { answer: ok(report(full)) }))
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    await c.read(false)
    expect(kept.lines.has('dev-first')).toBe(false)
    expect(kept.toldLost.size).toBe(0)
  })

  it('an older helper is said once for each link; a link given up once for each time', async () => {
    const older = link('dev-b', 'h2', 2, { health: false })
    const links = [older]
    const lost = new Map<string, number>()
    const c = told(links, { givenUp: () => lost })
    await c.read(true)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    expect(lines).toEqual(['info [helper-health] dev-b: no report (this helper does not give one)'])
    older.closed = true
    links.push(link('dev-b', 'h2', 2, { health: false }))
    lines.length = 0
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    expect(lines).toEqual(['info [helper-health] dev-b: no report (this helper does not give one)'])
    links.length = 0
    lines.length = 0
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    lost.set('dev-b', now)
    await c.read(true)
    await c.read(true)
    expect(lines).toEqual(['info [helper-health] dev-b: link given up'])
  })
})

describe('a holder whose connection drops and comes back is the same holder (review round 1)', () => {
  it('its errors go on from the report read before the drop: the whole count is not shown again', async () => {
    const first = link('dev-a', 'h1', 7, { answer: ok(report({ errors: 4 })) })
    const links = [first]
    const c = collector(links)
    expect(machine(await c.read(true), 'dev-a').errors).toBe(4)
    // The tab's connection drops: the holder has no link now.
    first.closed = true
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 0, answered: 0, errors: 0 })
    // It comes back to the same holder (same session, same start), no new errors.
    const again = link('dev-a', 'h1', 7, { answer: ok(report({ errors: 4 })) })
    links.push(again)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, answered: 1, errors: 0 })
    // And a new error after it counts as one.
    again.answer = ok(report({ errors: 5 }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), 'dev-a').errors).toBe(1)
  })

  it('its machine keeps its last report while it waits to be asked again: answered stays, the age says how old, no report is not shown and no line is written (review round 2)', async () => {
    const first = link('dev-a', 'h1', 7, { answer: ok(report({ errors: 4, held: 1, cpu: 12 })) })
    const links = [first]
    const log: string[] = []
    const c = collector(links, log)
    const t0 = now
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, answered: 1, cpu: 12, readAt: t0 })
    // The connection drops and a new one opens within the cadence: the holder is the same.
    first.closed = true
    await pass(2_000)
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 0, answered: 0 })
    const again = link('dev-a', 'h1', 7, { answer: ok(report({ errors: 4, held: 1, cpu: 99 })) })
    links.push(again)
    await pass(2_000)
    const s = await c.read(true)
    expect(again.asks).toBe(0)
    // Its report as read before the drop, read at its own time; no error is counted again.
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 1, answered: 1, held: 1, cpu: 12, readAt: t0, errors: 0 })
    expect(machine(s, 'dev-a').stoppedReporting).toBe(false)
    expect(log.filter((l) => l.includes('no report'))).toEqual([])
    // Due again: asked on the new connection, and its figures are the new ones.
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, answered: 1, cpu: 99, readAt: now })
    expect(again.asks).toBe(1)
  })

  it('it is not asked again sooner than its cadence on its new connection', async () => {
    const first = link(null, 'h1', 7)
    const links = [first]
    const c = collector(links)
    await c.read(true)
    expect(first.asks).toBe(1)
    first.closed = true
    await c.read(true)
    const again = link(null, 'h1', 7)
    links.push(again)
    await pass(1000)
    await c.read(true)
    expect(again.asks).toBe(0)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS - 1000)
    await c.read(true)
    expect(again.asks).toBe(1)
  })

  it('what it keeps of a gone holder is bounded: gone after 30 minutes, and at most 256 holders', async () => {
    const first = link(null, 'h1', 7, { answer: ok(report({ errors: 4 })) })
    const links = [first]
    const c = collector(links)
    await c.read(true)
    first.closed = true
    await c.read(true)
    await pass(HELPER_HEALTH_GONE_KEEP_MS + 1)
    await c.read(true)
    // Past the keep: a holder that comes back reads its whole count, as a new one does.
    links.push(link(null, 'h1', 7, { answer: ok(report({ errors: 4 })) }))
    expect(machine(await c.read(true), HELPER_HEALTH_THIS_COMPUTER).errors).toBe(4)
    // The count of gone holders kept never passes the bound.
    const many = Array.from({ length: HELPER_HEALTH_GONE_MAX + 20 }, (_, i) => link(null, `g${i}`, i, { answer: ok(report({ errors: 2 })) }))
    links.push(...many)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    await c.read(true)
    for (const l of many) l.closed = true
    await c.read(true)
    expect((c as unknown as { gone: Map<string, unknown> }).gone.size).toBeLessThanOrEqual(HELPER_HEALTH_GONE_MAX)
    // The oldest went first: the last one gone is still kept, and comes back counting from 2.
    const last = many[many.length - 1]
    links.push(link(null, last.holder.session, last.holder.started, { answer: ok(report({ errors: 2 })) }))
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    const s = await c.read(true)
    expect(machine(s, HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 2, errors: 0 })
  })
})

describe('a machine whose links have all gone (review round 1)', () => {
  it('stays listed with no holders, and the time the app last had a link to it', async () => {
    const l = link('dev-a', 'h1', 1)
    const c = collector([l])
    const t0 = now
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, linkedAt: t0 })
    // Seen open by a later pass (any read or snapshot), then the link drops.
    await pass(5_000)
    c.snapshot()
    l.closed = true
    await pass(30_000)
    const s = await c.read(true)
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 0, answered: 0, held: 0, cpu: null, linkedAt: t0 + 5_000 })
    expect(s.since).toBe(t0)
    // A machine with no holder is not one that stopped reporting: its tabs closed, or their links dropped.
    expect(machine(s, 'dev-a').stoppedReporting).toBe(false)
  })
})

describe('a machine a tab gave up its link to (review round 2)', () => {
  const T = 1_000_000

  it('carries when, until a link to it opens again; a machine no pass saw linked is listed by it alone', async () => {
    const l = link('dev-a', 'h1', 1)
    const links = [l]
    const gave = new Map<string, number>()
    const c = new HelperHealthCollector({ links: () => links.filter((x) => !x.closed), now: () => now, givenUp: () => gave })
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, linkedAt: T, lostAt: null })
    // Its link drops, and a tab gives up on it a minute and a half later.
    l.closed = true
    await pass(95_000)
    gave.set('dev-a', now)
    gave.set('dev-never-seen', now)
    const s = await c.read(true)
    expect(machine(s, 'dev-a')).toMatchObject({ holders: 0, linkedAt: T, lostAt: T + 95_000 })
    expect(machine(s, 'dev-never-seen')).toMatchObject({ holders: 0, linkedAt: null, lostAt: T + 95_000 })
    expect(machine(s, HELPER_HEALTH_THIS_COMPUTER).lostAt).toBeNull()
    // A link opens again: not lost any more, and a later give-up counts again.
    await pass(1_000)
    links.push(link('dev-a', 'h2', 2))
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 1, linkedAt: now, lostAt: null })
    links[1].closed = true
    await pass(95_000)
    gave.set('dev-a', now)
    expect(machine(await c.read(true), 'dev-a')).toMatchObject({ holders: 0, lostAt: now })
  })

  it('is read from the one place tabs write it, bounded: the oldest machine goes past the most kept', async () => {
    // A fresh copy of the module: what a tab notes is kept for the run, so no other test sees it.
    vi.resetModules()
    const fresh = await import('../../../src/main/helper-health')
    const plain = new fresh.HelperHealthCollector({ links: () => [], now: () => now })
    expect(plain.snapshot().machines.map((m) => m.id)).toEqual([HELPER_HEALTH_THIS_COMPUTER])
    fresh.noteLinkGivenUp('bounded-0', 1)
    for (let i = 1; i <= HELPER_HEALTH_MACHINES_MAX + 3; i++) fresh.noteLinkGivenUp(`bounded-${i}`, i + 1)
    expect(fresh.linksGivenUp().size).toBeLessThanOrEqual(HELPER_HEALTH_MACHINES_MAX)
    expect(fresh.linksGivenUp().has('bounded-0')).toBe(false)
    expect(fresh.linksGivenUp().get(`bounded-${HELPER_HEALTH_MACHINES_MAX + 3}`)).toBe(HELPER_HEALTH_MACHINES_MAX + 4)
    expect(machine(plain.snapshot(), `bounded-${HELPER_HEALTH_MACHINES_MAX + 3}`)).toMatchObject({ holders: 0, linkedAt: null, lostAt: HELPER_HEALTH_MACHINES_MAX + 4 })
    // The one a tab notes again is the newest.
    fresh.noteLinkGivenUp('bounded-4', 9_999_999)
    expect(machine(plain.snapshot(), 'bounded-4').lostAt).toBe(9_999_999)
  })
})

describe('the overlay\'s first read answers what is held at once (review round 1)', () => {
  it('read(true, false) answers the held report without waiting, and the ask it started is taken by the next read', async () => {
    let settle!: (v: { reply: unknown; size: number }) => void
    const l = link(null, 'h1', 1, { answer: ok(report({ held: 1, cpu: 11 })) })
    const c = collector([l])
    await c.sweep()
    expect(machine(c.snapshot(), HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 1, cpu: 11 })
    l.answer = () => new Promise((r) => { settle = r })
    await pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    let held: HelperHealthSnapshot | null = null
    void c.read(true, false).then((s) => { held = s })
    await pass(0)
    // Answered at once, the ask still on its way: the report held from the last pass.
    expect(held).not.toBeNull()
    expect(machine(held!, HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 1, cpu: 11 })
    expect(l.asks).toBe(2)
    let fresh: HelperHealthSnapshot | null = null
    void c.read(true).then((s) => { fresh = s })
    await pass(0)
    expect(fresh).toBeNull()
    expect(l.asks).toBe(2)
    settle({ reply: report({ cpu: 22 }), size: sizeOf(report({ cpu: 22 })) })
    await pass(0)
    expect(machine(fresh!, HELPER_HEALTH_THIS_COMPUTER)).toMatchObject({ answered: 1, cpu: 22 })
  })
})

describe('a background pass that fails is said once', () => {
  it('one line for the passes that keep failing, and one again after a pass has succeeded', async () => {
    const log: string[] = []
    let broken = true
    let asked = 0
    const c = new HelperHealthCollector({ links: () => { asked++; if (broken) throw new Error('the links cannot be listed'); return [] }, now: () => now, log: (line) => log.push(line) })
    const next = () => pass(HELPER_HEALTH_CLOSED_EVERY_MS)
    c.start()
    await next()
    await next()
    expect(asked).toBe(2)
    expect(log).toEqual(['[helper-health] a pass failed: the links cannot be listed'])
    broken = false
    await next()
    broken = true
    await next()
    await next()
    c.stop()
    expect(log).toHaveLength(2)
  })
})

describe('a holder that gives no report is said once', () => {
  const lines = (log: string[]) => log.filter((l) => l.includes('no report'))
  it('once when it begins, not at every ask, and again after it has given one', async () => {
    const log: string[] = []
    const refuse = () => Promise.reject(new Error('the connection closed'))
    const l = link(null, 'h1', 1, { answer: refuse })
    const c = collector([l], log)
    for (let n = 0; n < 3; n++) { await c.read(true); await pass(HELPER_HEALTH_OPEN_EVERY_MS) }
    expect(l.asks).toBeGreaterThan(1)
    expect(lines(log)).toHaveLength(1)
    l.answer = ok(report({ cpu: 30 }))
    await c.read(true)
    await pass(HELPER_HEALTH_OPEN_EVERY_MS)
    l.answer = refuse
    await c.read(true)
    expect(lines(log)).toHaveLength(2)
  })
})
