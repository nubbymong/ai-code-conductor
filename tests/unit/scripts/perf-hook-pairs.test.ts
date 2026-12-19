/**
 * [host] The performance harness's hooks off/on pairs (OPT40 PR 8, scripts/perf/lib/hook-pairs.cjs and
 * scripts/perf/machine-cpu.ps1): what a hook event costs, read as the whole machine's busy time with the events
 * sent less the same with them held.
 *
 * Pure functions on window records written by hand; machine-cpu.ps1 is read as text (it is never started here).
 * A pair with no reading is null ("not measured"), never 0.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import { join, resolve } from 'path'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
type Sum = { files: number; routes: Record<string, { sent: number; waits: Record<string, number> }>; dropped: number; byKind: Record<string, number> }
type Window = { machineCpu?: Record<string, unknown>; hookRecord?: { start: Sum; end: Sum; spanMs: number } }
type Pair = { coresOff: number; coresOn: number; secPerHour: number; eventsPerSec: number | null; msPerEvent: number | null }
const H = createRequire(join(PERF, 'run-matrix.cjs'))('./lib/hook-pairs.cjs') as {
  sumRecords: (records: unknown[]) => Sum
  sentOf: (sum: Sum | null) => number
  waitsOf: (windows: Array<Window | null>) => Record<string, { n: number; p50: number; p95: number }>
  busyCores: (m: unknown) => number | null
  eventsPerSec: (h: Window['hookRecord'] | null) => number | null
  pairFigures: (off: Window | null, on: Window | null) => Pair | null
  hooksFigures: (run: { n: number; hooks?: number }, windowOf: (tag: string) => Window | null) => { n: number; rate: number | null; windowSec: number | null; cpus: number | null; defender: boolean | null; pairs: Array<Pair | null>; waits: Record<string, { n: number; p50: number; p95: number }> }
  OFF_EVENTS_MAX_PER_SEC: number
}

const sum = (sent: number, route = 'program'): Sum => ({ files: 1, routes: { [route]: { sent, waits: { 20: sent } } }, dropped: 0, byKind: {} })
const cpu = (busySec: number, over: Record<string, unknown> = {}) => ({ cpus: 8, seconds: 100, idleSec: 800 - busySec, kernelSec: 300, userSec: 600, busySec, defenderRealtime: true, ...over })
/** A window: the machine busy `cores` cores over 100 s, and `events` hook events sent in 100 s. */
const win = (cores: number, events: number, over: Record<string, unknown> = {}): Window => ({
  machineCpu: cpu(cores * 100, over),
  hookRecord: { start: sum(1000), end: sum(1000 + events), spanMs: 100_000 },
})

describe('the hook records of the stand-in CLIs, summed', () => {
  it('adds the events and the waits of each route over all the files, the drops and the kinds', () => {
    const a = { routes: { program: { sent: 3, waits: { 12: 2, 40: 1 } }, http: { sent: 1, waits: { 5: 1 } } }, dropped: 2, byKind: { PreToolUse: 4 } }
    const b = { routes: { program: { sent: 2, waits: { 12: 2 } } }, dropped: 1, byKind: { PreToolUse: 1, Stop: 1 } }
    const s = H.sumRecords([a, b, null, 'x', { routes: 5 }])
    expect(s.files).toBe(3)
    expect(s.routes.program).toEqual({ sent: 5, waits: { 12: 4, 40: 1 } })
    expect(s.routes.http).toEqual({ sent: 1, waits: { 5: 1 } })
    expect([s.dropped, s.byKind]).toEqual([3, { PreToolUse: 5, Stop: 1 }])
    expect(H.sentOf(s)).toBe(6)
    expect(H.sentOf(null)).toBe(0)
    expect(H.sumRecords([])).toEqual({ files: 0, routes: {}, dropped: 0, byKind: {} })
    expect(H.sumRecords(undefined as unknown as unknown[])).toEqual({ files: 0, routes: {}, dropped: 0, byKind: {} })
  })
})

describe('the wait of a hook event at the CLI (plan 7.5), from the records of the stand-in CLIs', () => {
  const rec = (start: Record<string, Record<string, number>>, end: Record<string, Record<string, number>>, spanMs = 100_000): Window => {
    const sumOf = (m: Record<string, Record<string, number>>): Sum => ({ files: 1, routes: Object.fromEntries(Object.entries(m).map(([route, waits]) => [route, { sent: Object.values(waits).reduce((x, y) => x + y, 0), waits }])), dropped: 0, byKind: {} })
    return { hookRecord: { start: sumOf(start), end: sumOf(end), spanMs } }
  }

  it('is the middle and the 95th percentile of the waits of the events sent between the two sums of a window, by route', () => {
    // 100 events by the shell route between the sums: 60 of 30 ms, 30 of 40 ms, 10 of 90 ms (the start already held 50 of 30 ms).
    const w = rec({ shell: { 30: 50 } }, { shell: { 30: 110, 40: 30, 90: 10 } })
    expect(H.waitsOf([w])).toEqual({ shell: { n: 100, p50: 30, p95: 90 } })
  })

  it('adds the windows given (the hooks on windows), keeps each route apart, and leaves out a route that sent none', () => {
    const a = rec({ program: { 10: 5 }, shell: { 30: 3 } }, { program: { 10: 15, 20: 10 }, shell: { 30: 3 } })
    const b = rec({ program: {} }, { program: { 10: 10 } })
    expect(H.waitsOf([a, b])).toEqual({ program: { n: 30, p50: 10, p95: 20 } })
  })

  it('lists the routes in name order, whatever order the records held them in, so a report reads the same each time', () => {
    const w = rec({ shell: { 5: 0 }, http: { 5: 0 }, program: { 5: 0 } }, { shell: { 5: 1 }, program: { 5: 1 }, http: { 5: 1 } })
    expect(Object.keys(H.waitsOf([w]))).toEqual(['http', 'program', 'shell'])
  })

  it('is empty for no window, a window with no record, a record that went back, and a record that is no record', () => {
    expect(H.waitsOf([])).toEqual({})
    expect(H.waitsOf([null, {}, { machineCpu: cpu(1) }])).toEqual({})
    expect(H.waitsOf([rec({ program: { 10: 9 } }, { program: { 10: 3 } })])).toEqual({})
    expect(H.waitsOf(undefined as unknown as Window[])).toEqual({})
    expect(H.waitsOf([{ hookRecord: { start: null, end: sum(5), spanMs: 1 } } as unknown as Window])).toEqual({})
  })

  it('is taken by hooksFigures from the two hooks on windows only', () => {
    const on = rec({ program: { 12: 0 } }, { program: { 12: 8, 30: 2 } })
    const on2 = rec({ program: { 12: 8, 30: 2 } }, { program: { 12: 18, 30: 2 } })
    const all: Record<string, Window> = { 'n10-hooks-on': on, 'n10-hooks-on-2': on2, 'n10-hooks-off': rec({ shell: { 99: 1 } }, { shell: { 99: 9 } }) }
    const f = H.hooksFigures({ n: 10, hooks: 0.54 }, (tag) => all[tag] ?? null)
    expect(f.waits).toEqual({ program: { n: 20, p50: 12, p95: 30 } })
    expect(H.hooksFigures({ n: 10, hooks: 0.54 }, () => null).waits).toEqual({})
  })
})

describe('the machine reading and the events a second', () => {
  it('is the busy seconds over the window seconds, in cores; null for a failed or odd reading', () => {
    expect(H.busyCores(cpu(250))).toBe(2.5)
    expect(H.busyCores({ error: 'machine-cpu.ps1 exited 1' })).toBeNull()
    expect(H.busyCores(null)).toBeNull()
    expect(H.busyCores({ busySec: 5, seconds: 0 })).toBeNull()
    expect(H.busyCores({ busySec: -1, seconds: 10 })).toBeNull()
    expect(H.busyCores({ busySec: 'x', seconds: 10 })).toBeNull()
    // Zero busy is a reading (an idle machine), not a failure.
    expect(H.busyCores({ busySec: 0, seconds: 10 })).toBe(0)
  })

  it('is the events the two sums differ by over the seconds between them; null for no sums, no span or a count that went back', () => {
    expect(H.eventsPerSec({ start: sum(100), end: sum(154), spanMs: 100_000 })).toBe(0.54)
    expect(H.eventsPerSec({ start: sum(100), end: sum(100), spanMs: 100_000 })).toBe(0)
    expect(H.eventsPerSec({ start: sum(100), end: sum(50), spanMs: 100_000 })).toBeNull()
    expect(H.eventsPerSec({ start: sum(1), end: sum(2), spanMs: 0 })).toBeNull()
    expect(H.eventsPerSec(null)).toBeNull()
  })
})

describe('a pair of windows, hooks off and hooks on', () => {
  it('reads the processor seconds an hour as the difference of the busy cores times 3600, and the milliseconds an event over the events sent', () => {
    // 2.0 cores busy with the events held, 2.3 with them sent at 5.4 a second: 0.3 cores is 1080 s an hour and 55.6 ms an event.
    const p = H.pairFigures(win(2.0, 0), win(2.3, 540))!
    expect(p.coresOff).toBeCloseTo(2.0, 9)
    expect(p.coresOn).toBeCloseTo(2.3, 9)
    expect(p.secPerHour).toBeCloseTo(1080, 6)
    expect(p.eventsPerSec).toBeCloseTo(5.4, 9)
    expect(p.msPerEvent).toBeCloseTo(300 / 5.4, 6)
  })

  it('may be negative (noise reads as it is, not as zero)', () => {
    const p = H.pairFigures(win(2.1, 0), win(2.0, 54))!
    expect(p.secPerHour).toBeLessThan(0)
    expect(p.msPerEvent).toBeLessThan(0)
  })

  it('is null when either window has no reading, and never zero', () => {
    expect(H.pairFigures({ machineCpu: { error: 'x' } }, win(2, 54))).toBeNull()
    expect(H.pairFigures(win(2, 0), { machineCpu: { error: 'x' } })).toBeNull()
    expect(H.pairFigures(win(2, 0), {})).toBeNull()
    expect(H.pairFigures(null, null)).toBeNull()
  })

  it('is null when the off window was not off: events came to it', () => {
    expect(OFF_OK()).not.toBeNull()
    expect(H.pairFigures(win(2.0, 100), win(2.3, 540))).toBeNull()
    expect(H.OFF_EVENTS_MAX_PER_SEC).toBeLessThan(0.1)
  })
  const OFF_OK = () => H.pairFigures(win(2.0, 2), win(2.3, 540))

  it('has the processor seconds but no milliseconds an event when the on window sent none or its record is missing', () => {
    const none = H.pairFigures(win(2.0, 0), win(2.3, 0))!
    expect(none.secPerHour).toBeCloseTo(1080, 6)
    expect(none.msPerEvent).toBeNull()
    const noRecord = H.pairFigures(win(2.0, 0), { machineCpu: cpu(230) })!
    expect(noRecord.eventsPerSec).toBeNull()
    expect(noRecord.msPerEvent).toBeNull()
  })
})

describe('a hooks run: two pairs, the order turned round in the second', () => {
  const run = { n: 10, hooks: 0.54 }
  const windows = (m: Record<string, Window | null>) => (tag: string) => m[tag] ?? null
  it('takes the pairs from n10-hooks-off with n10-hooks-on, and n10-hooks-off-2 with n10-hooks-on-2, the rate, the window, the CPUs and Defender', () => {
    const f = H.hooksFigures(run, windows({
      'n10-hooks-off': win(2.0, 0), 'n10-hooks-on': win(2.3, 54), 'n10-hooks-on-2': win(2.5, 54), 'n10-hooks-off-2': win(2.1, 0),
    }))
    expect(f.n).toBe(10)
    expect(f.rate).toBe(0.54)
    expect(f.windowSec).toBe(100)
    expect(f.cpus).toBe(8)
    expect(f.defender).toBe(true)
    expect(f.pairs[0]!.secPerHour).toBeCloseTo(0.3 * 3600, 6)
    expect(f.pairs[1]!.secPerHour).toBeCloseTo(0.4 * 3600, 6)
  })

  it('leaves out the pair of a failed window and keeps the other; both failed leaves both null (not measured)', () => {
    const base = { 'n10-hooks-off': win(2.0, 0), 'n10-hooks-on': win(2.3, 54), 'n10-hooks-on-2': win(2.5, 54), 'n10-hooks-off-2': { machineCpu: { error: 'machine-cpu.ps1 exited 1' } } as Window }
    const one = H.hooksFigures(run, windows(base))
    expect(one.pairs[0]).not.toBeNull()
    expect(one.pairs[1]).toBeNull()
    const none = H.hooksFigures(run, windows({}))
    expect(none.pairs).toEqual([null, null])
    expect([none.windowSec, none.cpus, none.defender]).toEqual([null, null, null])
  })

  it('says Defender was off when a window read it off, and null when no window could', () => {
    const w = (d: unknown) => win(2, 0, { defenderRealtime: d })
    expect(H.hooksFigures(run, windows({ 'n10-hooks-off': w(false), 'n10-hooks-on': win(2.3, 54) })).defender).toBe(false)
    expect(H.hooksFigures(run, windows({ 'n10-hooks-off': w(null), 'n10-hooks-on': w(null) })).defender).toBeNull()
  })
})

describe('machine-cpu.ps1', () => {
  const text = readFileSync(join(PERF, 'machine-cpu.ps1'), 'utf8')
  it('reads the whole machine\'s idle, kernel and user times at the two ends and writes busy = kernel + user - idle, with the CPUs and Defender', () => {
    expect(text).toMatch(/GetSystemTimes/)
    expect(text).toMatch(/busySec = \[math\]::Round\(\$kernel \+ \$user - \$idle, 3\)/)
    for (const field of ['cpus', 'seconds', 'idleSec', 'kernelSec', 'userSec', 'busySec', 'defenderRealtime']) expect(text).toContain(`${field} =`)
    // Defender's live state (RealTimeProtectionEnabled of Get-MpComputerStatus), not only the preference: a preference that says on is not a check that ran.
    expect(text).toMatch(/Get-MpComputerStatus/)
    expect(text).toMatch(/\.RealTimeProtectionEnabled/)
    expect(text).toMatch(/Get-MpPreference/)
    expect(text.indexOf('Get-MpComputerStatus')).toBeLessThan(text.indexOf('Get-MpPreference'))
    expect(text).toMatch(/\[Parameter\(Mandatory = \$true\)\]\[int\]\$Seconds/)
  })

  it('starts nothing, stops nothing and changes no setting: it reads and writes its own output file', () => {
    for (const verb of ['Start-Process', 'Stop-Process', 'Remove-Item', 'Set-MpPreference', 'Set-ItemProperty', 'Invoke-Expression', 'iex ', 'Add-MpPreference', 'taskkill']) expect(text, verb).not.toContain(verb)
    expect(text).toMatch(/WriteAllText\(\$Out/)
  })
})
