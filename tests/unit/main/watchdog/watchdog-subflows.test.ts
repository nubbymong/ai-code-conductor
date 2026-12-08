// tests/unit/main/watchdog/watchdog-subflows.test.ts
//
// 2.1.3-beta.32 D52 (aicc_planning #562): the Watchdog's second flag beside
// hasMonitors, `hasSubflows`, read from the background task rows under a Claude
// Code session's prompt at every scan, silent or not. Driven through the
// manager with a fake clock:
//   - the beta.32 capture run's own frames (fact F14: rows redrawn every
//     second, tests/fixtures/b32-capture/linux-x64/f13-claude-120.json), fed at
//     their recorded times, at the 5 s scan and the 30 s scan;
//   - the owner's case, a row past the hour that changes once a minute
//     ("2h17m", #562; not recorded, so drawn into a captured screen), for ten
//     minutes at both scan intervals;
//   - rows that stop changing or go, a flip's one health push, the sleep
//     indicator skipping a flagged session, spinner chrome never setting it,
//     and what one read of the rows costs (one timing line).
// SessionWatchdog is mocked: only the manager's plumbing and the pane read run.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('../../../../src/main/watchdog/session-watchdog', () => {
  class SessionWatchdog {
    sessionId: string
    adapter: any
    feed = vi.fn()
    tick = vi.fn()
    handleHookEvent = vi.fn()
    setChecks = vi.fn()
    setRetryMessages = vi.fn()
    dispose = vi.fn()
    getState = vi.fn(() => ({
      sessionId: this.sessionId, status: 'monitoring', attempts: 0,
      overloadAttempts: 0, safeguardAttempts: 0, waitUntil: null,
      gaveUp: false, lastAction: null, updatedAt: 0,
    }))
    constructor(sessionId: string, adapter: any) { this.sessionId = sessionId; this.adapter = adapter }
  }
  return { SessionWatchdog }
})
let watchdogSettings: any = {}
vi.mock('../../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => ({ watchdog: watchdogSettings })),
}))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../../src/main/hooks/index', () => ({ getGateway: () => ({ subscribe: () => vi.fn() }) }))

const { WatchdogManager } = await import('../../../../src/main/watchdog/watchdog-manager')
const { SUBFLOW_WINDOW_MS, SUBFLOW_TAIL_LINES } = await import('../../../../src/main/watchdog/patterns')
const { useSleepStore } = await import('../../../../src/renderer/stores/sleepStore')
// The real clock, taken before any test fakes the timers (which fake hrtime too).
const realNs = process.hrtime.bigint.bind(process.hrtime)

interface Recording {
  cols: number
  rows: number
  chunks: Array<{ t: number; hex: string }>
  events: Array<{ t: number; ev: string; label?: string; screen?: string }>
}
const rec: Recording = JSON.parse(
  readFileSync(resolve(__dirname, '../../../fixtures/b32-capture/linux-x64/f13-claude-120.json'), 'utf8'),
)
const mark = (label: string) => {
  const e = rec.events.find((x) => x.label === label)
  if (!e) throw new Error(`no mark ${label} in the recording`)
  return e
}
/** The recording's chunks as the app's PTY hands them over: text, decoded as
 *  one stream (a character can straddle two chunks). */
const decoded = (() => {
  const dec = new TextDecoder('utf-8')
  return rec.chunks.map((c) => ({ t: c.t, text: dec.decode(Buffer.from(c.hex, 'hex'), { stream: true }) }))
})()
const firstChunkWith = (needle: string, after = -1) => {
  const c = decoded.find((x) => x.t > after && x.text.includes(needle))
  if (!c) throw new Error(`no chunk holds ${needle}`)
  return c.t
}

/** A whole captured screen, its last row replaced, drawn over the pane. */
function frame(label: string, lastRow: string | null): string {
  const rows = mark(label).screen!.split('\n')
  if (lastRow === null) rows.pop()
  else rows[rows.length - 1] = lastRow
  return '\x1b[H\x1b[2J' + rows.join('\r\n')
}
const ownerRow = (minutes: number) => `  ◯ x2-copying  ▬▬▬▬▬▭▭▭  1/2 · 2h${minutes}m · ↓ 657.1k tokens`

interface Scan { t: number; sub: boolean; silent: boolean; pushes: number }

/** A manager on the fake clock whose every scan is recorded with the flag,
 *  silence and the health pushes fired since the scan before. */
function harness(scanMs: 5_000 | 30_000, info: Record<string, unknown> = {}) {
  const scans: Scan[] = []
  let pushes = 0
  // The scan widens to its 30 s cap under main-loop stalls (computeTickMs).
  const stalls = scanMs === 30_000 ? 12 : 0
  const m: InstanceType<typeof WatchdogManager> = new WatchdogManager({
    getWindow: () => null,
    isSessionAlive: () => true,
    send: vi.fn(),
    getStalls: () => stalls,
    onHealthChange: () => { pushes++ },
    setTimer: (cb, ms) => setTimeout(() => {
      const before = pushes
      cb()
      const s = m.getMonitorSnapshot().sessions[0]
      if (s) scans.push({ t: Date.now(), sub: s.hasSubflows === true, silent: s.silent, pushes: pushes - before })
    }, ms),
    clearTimer: (h) => clearTimeout(h),
  })
  m.startWatchdog('s1', { provider: 'claude', cols: rec.cols, rows: rec.rows, ...info })
  let now = 0
  return {
    m,
    scans,
    /** Advance the fake clock to `t`, running every scan due on the way. */
    async to(t: number) { if (t > now) { await vi.advanceTimersByTimeAsync(t - now); now = t } },
    feed(text: string) { m.feedData('s1', text) },
  }
}

beforeEach(() => {
  watchdogSettings = { enabled: true }
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  vi.useFakeTimers()
  vi.setSystemTime(0)
})
afterEach(() => { vi.useRealTimers() })

describe('the captured F14 frames: rows redrawn every second keep the flag', () => {
  const agentRowAt = firstChunkWith('◯')
  const agentDoneAt = firstChunkWith('finished')
  const workflowRowAt = firstChunkWith('◯', agentDoneAt)
  const endAt = mark('end').t // before Ctrl+C: the frozen workflow row is still on screen
  // The workflow row showed 0s at its start and 2m10s at the end (F14), so its
  // last change was 130 s after it appeared at the earliest, and by the
  // "workflow-done" mark at the latest.
  const lastChangeLow = workflowRowAt + 130_000 - 1_000
  const lastChangeHigh = mark('workflow-done').t

  for (const scanMs of [5_000, 30_000] as const) {
    it(`replayed at their recorded times, scanned every ${scanMs / 1000} s`, async () => {
      const h = harness(scanMs)
      for (const c of decoded) {
        if (c.t > endAt) break
        await h.to(c.t)
        h.feed(c.text)
      }
      await h.to(endAt + SUBFLOW_WINDOW_MS + 3 * scanMs)

      const inGap = (t: number) => t >= agentDoneAt && t < workflowRowAt + scanMs
      for (const s of h.scans) {
        if (s.t < agentRowAt) expect(s.sub, `set before any row, at ${s.t}`).toBe(false)
        else if (s.t < agentDoneAt) expect(s.sub, `dropped while the agent ran, at ${s.t}`).toBe(true)
        else if (inGap(s.t)) continue // between the two: only a 5 s scan sees it (below)
        else if (s.t <= lastChangeLow + SUBFLOW_WINDOW_MS) expect(s.sub, `dropped while the workflow ran or within 120 s of its last change, at ${s.t}`).toBe(true)
        // The rows are read while the session is not silent: the output never stopped.
        if (s.t < endAt) expect(s.silent).toBe(false)
      }
      // Dropped at last, no later than one scan after 120 s past the last change
      // (seen up to one scan late).
      const drop = h.scans.find((s) => s.t > lastChangeLow + SUBFLOW_WINDOW_MS && !s.sub)
      expect(drop, 'the frozen row never dropped the flag').toBeDefined()
      expect(drop!.t).toBeLessThanOrEqual(lastChangeHigh + SUBFLOW_WINDOW_MS + 2 * scanMs)
      if (scanMs === 5_000) {
        // The agent's row gone: dropped at the first scan after it, set again at
        // the first scan after the workflow's row appears.
        expect(h.scans.find((s) => s.t > agentDoneAt)!.sub).toBe(false)
        expect(h.scans.find((s) => s.t > workflowRowAt)!.sub).toBe(true)
      }
    })
  }
})

describe('the owner\'s case: a row past the hour, changed once a minute', () => {
  for (const scanMs of [5_000, 30_000] as const) {
    it(`keeps the flag for ten minutes, scanned every ${scanMs / 1000} s, with one push`, async () => {
      const h = harness(scanMs)
      for (let minute = 0; minute <= 10; minute++) {
        await h.to(minute * 60_000 + 2_500)
        h.feed(frame('workflow-main-ended', ownerRow(17 + minute)))
      }
      await h.to(10 * 60_000 + 2_500 + scanMs)
      expect(h.scans.length).toBeGreaterThanOrEqual(scanMs === 5_000 ? 120 : 20)
      for (const s of h.scans) expect(s.sub, `dropped at ${s.t}`).toBe(true)
      // Set at the first scan: one push for that flip, none after.
      expect(h.scans.map((s) => s.pushes)).toEqual([1, ...h.scans.slice(1).map(() => 0)])
    })

    it(`rows that stop changing drop it 120 s after the last change, not sooner, not later than one scan after (${scanMs / 1000} s)`, async () => {
      const h = harness(scanMs)
      await h.to(2_500)
      h.feed(frame('workflow-main-ended', ownerRow(17)))
      const lastChange = 62_500
      await h.to(lastChange)
      h.feed(frame('workflow-main-ended', ownerRow(18)))
      await h.to(lastChange + SUBFLOW_WINDOW_MS + 3 * scanMs)
      const drop = h.scans.find((s) => !s.sub && s.t > 2_500)!
      expect(drop).toBeDefined()
      expect(drop.t).toBeGreaterThan(lastChange + SUBFLOW_WINDOW_MS)
      expect(drop.t).toBeLessThanOrEqual(lastChange + SUBFLOW_WINDOW_MS + 2 * scanMs)
      for (const s of h.scans) if (s.t < drop.t) expect(s.sub, `dropped early, at ${s.t}`).toBe(true)
      expect(drop.pushes).toBe(1)
    })
  }

  it('rows gone drop it at the next scan', async () => {
    const h = harness(5_000)
    await h.to(2_500)
    h.feed(frame('workflow-main-ended', ownerRow(17)))
    await h.to(12_500)
    h.feed(frame('workflow-main-ended', null))
    await h.to(20_000)
    expect(h.scans.map((s) => [s.t, s.sub])).toEqual([[5_000, true], [10_000, true], [15_000, false], [20_000, false]])
  })
})

describe('read at every scan, and pushed once per flip', () => {
  it('a session that is not silent gets the flag: its rows are read whatever its silence', async () => {
    // An agent's row redrawn every second (F14's "Ns"): output never stops,
    // so the session is never silent, and the flag is set all the same.
    const h = harness(5_000)
    for (let s = 0; s <= 30; s++) {
      await h.to(s * 1_000 + 500)
      h.feed(frame('main-turn-ended', `  ◯ general-purpose  capture agent            ${s}s · ↓ 10 tokens`))
    }
    await h.to(31_000)
    expect(h.scans.length).toBe(6)
    for (const s of h.scans) {
      expect(s.silent).toBe(false)
      expect(s.sub).toBe(true)
    }
  })

  it('every scan where the flag or silence flips fires exactly one push, both at once included', async () => {
    watchdogSettings = { enabled: true, silenceWindowMs: 1_000 }
    const h = harness(5_000)
    await h.to(100)
    h.feed(frame('workflow-main-ended', ownerRow(17))) // at the first scan: silent AND the flag both flip
    await h.to(200_000)
    const first = h.scans[0]
    expect(first).toMatchObject({ t: 5_000, sub: true, silent: true, pushes: 1 })
    let prev = { sub: false, silent: false }
    let flips = 0
    for (const s of h.scans) {
      const flipped = s.sub !== prev.sub || s.silent !== prev.silent
      expect(s.pushes, `scan at ${s.t}`).toBe(flipped ? 1 : 0)
      if (flipped) flips++
      prev = s
    }
    expect(flips).toBe(2) // set at 5 s; dropped once the row stood still for 120 s
  })
})

describe('sleep skips a flagged session', () => {
  it('with a silence window shorter than a minute, the once-a-minute session goes silent between changes and still never sleeps', async () => {
    watchdogSettings = { enabled: true, silenceWindowMs: 30_000 }
    const h = harness(5_000)
    let silentScans = 0
    for (let minute = 0; minute <= 10; minute++) {
      await h.to(minute * 60_000 + 2_500)
      h.feed(frame('workflow-main-ended', ownerRow(17 + minute)))
    }
    await h.to(10 * 60_000 + 5_000)
    // Apply every scan's snapshot to the sleep store, as each push does.
    for (const s of h.scans) {
      if (s.silent) silentScans++
      useSleepStore.getState().applyWatchdogSessions([{ sessionId: 's1', silent: s.silent, idleMs: 40_000, hasSubflows: s.sub }], s.t)
      expect(useSleepStore.getState().silentSince.s1, `a moon at ${s.t}`).toBeUndefined()
    }
    expect(silentScans).toBeGreaterThan(20) // the skip was what kept the moon away
    // The same snapshots without the flag would have shown the moon.
    const silent = h.scans.find((s) => s.silent)!
    useSleepStore.getState().applyWatchdogSessions([{ sessionId: 's1', silent: true, idleMs: 40_000 }], silent.t)
    expect(useSleepStore.getState().silentSince.s1).toBeDefined()
  })
})

describe('spinner chrome never sets it', () => {
  it('ticking spinner rows, above the box and below it, for a minute: no flag', async () => {
    const h = harness(5_000)
    for (let s = 0; s <= 60; s++) {
      await h.to(s * 1_000 + 500)
      const rows = mark('agent-done').screen!.split('\n')
      rows[33] = `✶ Nesting… (running Stop hook · ${s}s · ↓ 2 tokens)`
      rows[19] = `✻ Crunched for 2m ${s}s · done 1:46 PM`
      rows[21] = `* Nesting… (running UserPromptSubmit hook · ${s}s)`
      rows.push('', `  ✶ Germinating… (running UserPromptSubmit hook · ${s}s)`, `  * Baked for ${s}s`)
      h.feed('\x1b[H\x1b[2J' + rows.slice(-rec.rows).join('\r\n'))
    }
    await h.to(65_000)
    expect(h.scans.length).toBe(13)
    for (const s of h.scans) expect(s.sub, `set at ${s.t}`).toBe(false)
  })
})

// A status line of the user's own sits between the box and the mode footer. One
// that opens with a circle and holds a count that moves once a minute is shaped
// as a task row; read as one it held the flag for good (the review of lane L13).
describe('a status line shaped as a task row never sets it', () => {
  /** A captured screen with its status line ("  b32-status") replaced. */
  function statusFrame(label: string, minutes: number): string {
    const rows = mark(label).screen!.split('\n')
    const at = rows.findIndex((r) => r.includes('b32-status'))
    rows[at] = `  ● feat/login · last commit ${minutes}m ago`
    return '\x1b[H\x1b[2J' + rows.join('\r\n')
  }

  it('an idle session for an hour, the count moving once a minute: no flag, no push', async () => {
    const h = harness(5_000)
    for (let minute = 0; minute <= 60; minute++) {
      await h.to(minute * 60_000 + 2_500)
      h.feed(statusFrame('ready', minute))
    }
    await h.to(60 * 60_000 + 10_000)
    expect(h.scans.length).toBeGreaterThanOrEqual(720)
    for (const s of h.scans) {
      expect(s.sub, `set at ${s.t}`).toBe(false)
      expect(s.pushes, `a push at ${s.t}`).toBe(0)
    }
  })

  it('beside a task row that stands still, the flag drops 120 s after the row\'s last change, the count moving on', async () => {
    const h = harness(5_000)
    for (let minute = 0; minute <= 10; minute++) {
      await h.to(minute * 60_000 + 2_500)
      h.feed(statusFrame('workflow-main-ended', minute)) // the task row stays at 0s
    }
    await h.to(10 * 60_000 + 10_000)
    const drop = h.scans.find((s) => !s.sub)
    expect(drop, 'the flag was never dropped: the status line moved it').toBeDefined()
    expect(drop!.t).toBeGreaterThan(2_500 + SUBFLOW_WINDOW_MS)
    expect(drop!.t).toBeLessThanOrEqual(2_500 + SUBFLOW_WINDOW_MS + 2 * 5_000)
    for (const s of h.scans) if (s.t < drop!.t) expect(s.sub, `dropped early, at ${s.t}`).toBe(true)
    for (const s of h.scans) if (s.t >= drop!.t) expect(s.sub, `set again at ${s.t}`).toBe(false)
  })
})

describe('tabs on another machine, and the provider check', () => {
  // The Watchdog's patterns serve a Claude Code tab over SSH and one through
  // the session helper on another machine (watchableProvider; the rows are
  // drawn on the other machine and arrive as bytes, as any pane's do).
  const remote: Array<[string, Record<string, unknown>]> = [
    ['over SSH', { ssh: true }],
    ['through the session helper on another machine', { ssh: true, helper: true }],
  ]
  for (const [name, info] of remote) {
    it(`a Claude Code tab ${name} is flagged by its rows, and not once they go`, async () => {
      const h = harness(5_000, info)
      h.feed(frame('workflow-main-ended', ownerRow(17)))
      await h.to(10_000)
      expect(h.scans.map((s) => s.sub)).toEqual([true, true])
      h.feed(frame('workflow-main-ended', null))
      await h.to(20_000)
      expect(h.scans.map((s) => s.sub)).toEqual([true, true, false, false])
    })
  }
})

describe('what one scan reads of the pane', () => {
  it('the screen and the rows the reader looks at, not the whole 200-row window', async () => {
    const h = harness(5_000)
    h.feed(Array.from({ length: 300 }, (_, i) => `line ${i} of earlier output`).join('\r\n') + '\r\n')
    h.feed(frame('workflow-main-ended', ownerRow(17)))
    await h.to(5_000)
    expect(h.scans[0].sub).toBe(true)
    const buf = (h.m as unknown as { entries: Map<string, { term: { buffer: { active: { length: number; getLine: (y: number) => unknown } } } }> })
      .entries.get('s1')!.term.buffer.active
    expect(buf.length).toBeGreaterThan(200)
    const spy = vi.spyOn(buf, 'getLine')
    await h.to(10_000)
    expect(h.scans[1].sub).toBe(true)
    expect(spy.mock.calls.length).toBeGreaterThan(0) // the spy sees the scan's read
    expect(spy.mock.calls.length).toBeLessThanOrEqual(rec.rows + SUBFLOW_TAIL_LINES)
    spy.mockRestore()
  })

  it('the box and its rows high in the pane, blank rows under them: still read', async () => {
    // A fresh session's box floats under its banner; the rest of the screen is
    // blank. The read is cut of those blank rows, so it must reach past them.
    const h = harness(5_000)
    const box = mark('workflow-main-ended').screen!.split('\n').slice(-12)
    h.feed('\x1b[H\x1b[2J' + box.join('\r\n'))
    await h.to(5_000)
    expect(h.scans[0].sub).toBe(true)
  })
})

describe('what one read of the rows costs (F14, the fourth question)', () => {
  it('one timing line: a scan over one session with a full pane and its rows', async () => {
    const h = harness(5_000)
    // A full scrollback (more than the 200 rows a read could take) under the captured screen.
    h.feed(Array.from({ length: 300 }, (_, i) => `line ${i} of earlier output, long enough to look like a real row of text`).join('\r\n') + '\r\n')
    h.feed(frame('workflow-main-ended', ownerRow(17)))
    await h.to(5_000)
    expect(h.scans[0].sub).toBe(true)
    const runs = 200
    const t0 = realNs()
    for (let i = 0; i < runs; i++) vi.advanceTimersByTime(5_000)
    const perScanMs = Number(realNs() - t0) / 1e6 / runs
    expect(h.scans.length).toBe(runs + 1)
    process.stdout.write(`B32 F14 one read of the rows: ${perScanMs.toFixed(3)} ms per session per scan (${runs} scans of one session: the screen's rows and the last ${SUBFLOW_TAIL_LINES} rows read, and its task rows parsed)\n`)
    // A bound far above the read, so only a read gone pathological fails it.
    expect(perScanMs).toBeLessThan(50)
  })
})
