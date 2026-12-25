import { describe, it, expect, vi, afterEach } from 'vitest'
import { PtyIntegrityMonitor, ENDED_SESSIONS_MAX } from '../../../src/main/services/pty-integrity-monitor'
import type { PtyIntegrityReport } from '../../../src/shared/service-health'

/** A monitor, and the lines it writes, each with its level. */
function makeMonitor(over = {}) {
  const written: string[] = []
  const m = new PtyIntegrityMonitor({ say: (level, line) => written.push(`${level} ${line}`), ...over })
  return { m, written }
}

describe('PtyIntegrityMonitor', () => {
  it('counts the bytes of each terminal on its own', () => {
    const { m } = makeMonitor()
    m.recordPtyData('s1', 100)
    m.recordPtyData('s1', 50)
    m.recordPtyData('s2', 10)
    expect([m.countsForTest('s1')?.bytesFromPty, m.countsForTest('s2')?.bytesFromPty]).toEqual([150, 10])
  })

  it('removes a session on endSession', () => {
    const { m } = makeMonitor()
    m.recordPtyData('s1', 5)
    m.endSession('s1')
    expect(m.countsForTest('s1')).toBeUndefined()
  })
})

// P3.16a (N8): each report names the renderer mount its counts are from
// (TerminalView makes a new generation each time its terminal effect starts,
// and counts the bytes it receives from 0). A Restart pressed from the partner
// view kills only the partner PTY and re-keys the MAIN view: the main view's
// count starts again from 0 while main's PTY runs on, with no respawn.
describe('PtyIntegrityMonitor: a new renderer mount restarts the count (N8)', () => {
  const S = 'clmain000000000000000001'
  const rep = (m: PtyIntegrityMonitor, generation: unknown, bytesReceived: unknown): void =>
    m.recordRendererReport({
      sessionId: S, bytesReceived, cols: 120, generation,
    } as unknown as PtyIntegrityReport)
  const row = (m: PtyIntegrityMonitor) => m.countsForTest(S)!
  const gapLines = (written: string[]) => written.filter((l) => /\d bytes unaccounted \(/.test(l))

  it('B-M5-1: a re-key without a respawn (a partner view Restart) shows no gap and is not flagged, quietly', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    expect(row(m).byteGap).toBe(0)
    // The main view remounts (its count from 0); main's PTY runs on.
    m.recordPtyData(S, 500); rep(m, 'mountB', 500)
    expect(row(m).byteGap).toBe(0)
    expect(row(m).bytesFromPty).toBe(500)
    expect(written).toEqual([])
    // The new mount's later reports are compared from there.
    m.recordPtyData(S, 300); rep(m, 'mountB', 800)
    expect(row(m).byteGap).toBe(0)
  })

  it('a real gap within one mount still shows and is flagged, after a new mount too', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 500); rep(m, 'mountB', 500)
    m.recordPtyData(S, 10_000); rep(m, 'mountB', 2_500); rep(m, 'mountB', 2_500)
    expect(row(m).byteGap).toBe(8_000)
    expect(gapLines(written)).toHaveLength(1)
  })

  it('a late report of the previous mount, after the new mount\'s first report, is ignored (round 2, Q5): no gap, and the new mount goes on from there', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 500); rep(m, 'mountB', 500)
    // A late report of mount A: a mount that was replaced counts no more.
    rep(m, 'mountA', 10_200)
    expect(row(m).bytesReceived).toBe(500)
    expect(row(m).byteGap).toBe(0)
    m.recordPtyData(S, 200); rep(m, 'mountB', 700)
    expect(row(m).byteGap).toBe(0)
    expect(written).toEqual([])
    // A real gap of the live mount after that still shows.
    m.recordPtyData(S, 9_000); rep(m, 'mountB', 900); rep(m, 'mountB', 900)
    expect(row(m).byteGap).toBe(8_800)
    expect(gapLines(written)).toHaveLength(1)
  })

  it('round 2 (Q5): reports of a replaced mount that keep coming do not re-base the count, so the live mount\'s real gap still shows', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 500); rep(m, 'mountB', 500)
    // Mount B misses 8,600 bytes while mount A's reports keep arriving between B's.
    m.recordPtyData(S, 9_000)
    rep(m, 'mountA', 19_000)
    rep(m, 'mountB', 900)
    rep(m, 'mountA', 19_000)
    rep(m, 'mountB', 900)
    expect(row(m).bytesFromPty).toBe(9_500)
    expect(row(m).byteGap).toBe(8_600)
    expect(gapLines(written)).toHaveLength(1)
    // A reset (a respawn) keeps them replaced: mount A's late report still counts no more.
    m.resetSession(S)
    rep(m, 'mountA', 19_000)
    expect(row(m)).toMatchObject({ bytesReceived: 0, bytesFromPty: 0 })
  })

  it('round 2 (Q5): the replaced mounts a record keeps are bounded; the newest are kept', () => {
    const { m } = makeMonitor()
    for (let i = 0; i < 40; i++) { m.recordPtyData(S, 10); rep(m, `mount${i}`, 10) }
    // The one just replaced is still known as replaced.
    rep(m, 'mount38', 99_999)
    expect(row(m).bytesReceived).toBe(10)
    // The oldest is forgotten: its report is a mount again (compared from itself, no gap).
    rep(m, 'mount0', 5)
    expect(row(m).bytesReceived).toBe(5)
    expect(row(m).byteGap).toBe(0)
  })

  it('a quiet reset (a respawn) zeroes the counts and the mount with no line; the session\'s end drops the record', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 1_000); rep(m, 'mountA', 1_000)
    expect(gapLines(written)).toHaveLength(1)
    m.resetSession(S)
    expect(written).toHaveLength(1)
    expect(row(m)).toMatchObject({ bytesFromPty: 0, bytesReceived: 0, byteGap: 0 })
    // The next process and the next mount start from 0 together: the mount's
    // first report is compared as it is (the reset left no mount to restart
    // from), so a gap in it shows and is flagged again.
    m.recordPtyData(S, 10_000); rep(m, 'mountB', 2_000); rep(m, 'mountB', 2_000)
    expect(row(m).byteGap).toBe(8_000)
    expect(gapLines(written)).toHaveLength(2)
    m.endSession(S)
    expect(m.countsForTest(S)).toBeUndefined()
    expect(written).toHaveLength(2)
  })

  it('a reset of a session with no record makes none', () => {
    const { m, written } = makeMonitor()
    m.resetSession(S)
    expect(m.countsForTest(S)).toBeUndefined()
    expect(written).toEqual([])
  })

  it('reports without a generation count as they did: no restart of the count', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, undefined, 10_000)
    m.recordPtyData(S, 500); rep(m, undefined, 500)
    expect(row(m).byteGap).toBe(10_000)
    expect(gapLines(written)).toHaveLength(1)
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['a number', 7],
    ['an object', { id: 'mountB' }],
    ['an array', ['mountB']],
    ['an empty string', ''],
    ['a string past the bound', 'b'.repeat(65)],
    ['a huge string', 'b'.repeat(1_000_000)],
    ['a string with other characters', 'mount B/..'],
  ])('a generation that is %s is ignored: the report counts against the mount main has', (_label, bad) => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 10_000); rep(m, bad, 12_000); rep(m, bad, 12_000)
    expect(row(m).byteGap).toBe(8_000)
    expect(gapLines(written)).toHaveLength(1)
    // It did not become the mount either: mount A's next report is no new mount.
    rep(m, 'mountA', 12_000)
    expect(row(m).byteGap).toBe(8_000)
  })

  it('a generation at the bound is a new mount', () => {
    const { m } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 500); rep(m, 'b'.repeat(64), 500)
    expect(row(m).byteGap).toBe(0)
  })

  it.each([
    ['a string', '500'],
    ['negative', -1],
    ['fractional', 0.5],
    ['not finite', Infinity],
    ['NaN', NaN],
    ['past the safe range', 2 ** 53],
  ])('a new mount whose count is %s does not set main\'s count from it, and is not taken as the mount', (_label, bad) => {
    const { m } = makeMonitor()
    m.recordPtyData(S, 10_000); rep(m, 'mountA', 10_000)
    m.recordPtyData(S, 500); rep(m, 'mountB', bad)
    expect(row(m).bytesFromPty).toBe(10_500)
    // Its next valid report is the new mount.
    rep(m, 'mountB', 500)
    expect(row(m).bytesFromPty).toBe(500)
    expect(row(m).byteGap).toBe(0)
  })
})

// P3.16 final-head VM finding D3: the renderer reports about 1 s after a
// terminal's last bytes, and a resize of its view is recorded with or without
// a PTY, so both reach main after the session's end for a tab left open. They
// made a new record (main's count 0, the renderer's N: "gap -N"), and the
// close then logged a second end. An ended session's late reports and resizes
// are ignored until its next process's first output.
describe('PtyIntegrityMonitor: an ended session is not listed again by a late report or resize (P3.16 final-head VM finding D3)', () => {
  const S = 'clended00000000000000001'
  const rep = (m: PtyIntegrityMonitor, generation: string, bytesReceived: number, sessionId = S): void =>
    m.recordRendererReport({
      sessionId, bytesReceived, cols: 100, generation,
    } as unknown as PtyIntegrityReport)
  const row = (m: PtyIntegrityMonitor, id = S) => m.countsForTest(id)

  it('a late report and a resize after the end make no record and no line', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData(S, 6_553); rep(m, 'mountA', 6_553)
    m.endSession(S)
    rep(m, 'mountA', 6_553)
    m.recordResizeApplied(S, 100, 30)
    expect(row(m)).toBeUndefined()
    m.endSession(S)
    expect(row(m)).toBeUndefined()
    expect(written).toEqual([])
  })

  it('the next process\'s first output lists the session again, counted from 0; its reports and resizes count again', () => {
    const { m } = makeMonitor()
    m.recordPtyData(S, 6_553); rep(m, 'mountA', 6_553)
    m.endSession(S)
    rep(m, 'mountA', 6_553)
    m.recordPtyData(S, 40); rep(m, 'mountB', 40)
    expect(row(m)).toMatchObject({ bytesFromPty: 40, bytesReceived: 40, byteGap: 0 })
    m.recordResizeApplied(S, 100, 30)
    expect(row(m)).toMatchObject({ appliedCols: 100 })
    // Its own end is the session's end again.
    m.endSession(S)
    expect(row(m)).toBeUndefined()
  })

  it('another session is not affected by one that ended', () => {
    const { m } = makeMonitor()
    m.endSession(S)
    rep(m, 'mountX', 10, 'clother00000000000000001')
    expect(row(m, 'clother00000000000000001')).toMatchObject({ bytesReceived: 10 })
  })

  it('the ended sessions it keeps are bounded (ENDED_SESSIONS_MAX, the oldest dropped first); a dropped one\'s late report makes a row again', () => {
    const { m } = makeMonitor()
    expect(ENDED_SESSIONS_MAX).toBe(256)
    for (let i = 0; i <= ENDED_SESSIONS_MAX; i++) m.endSession(`ended-${i}`)
    rep(m, 'mountA', 5, 'ended-0')
    expect(row(m, 'ended-0')).toMatchObject({ bytesReceived: 5 })
    rep(m, 'mountA', 5, 'ended-1')
    expect(row(m, 'ended-1')).toBeUndefined()
    rep(m, 'mountA', 5, `ended-${ENDED_SESSIONS_MAX}`)
    expect(row(m, `ended-${ENDED_SESSIONS_MAX}`)).toBeUndefined()
  })

  it('a session that ends again is kept as the newest ended one', () => {
    const { m } = makeMonitor()
    for (let i = 0; i < ENDED_SESSIONS_MAX; i++) m.endSession(`ended-${i}`)
    m.endSession('ended-0')
    m.endSession('ended-new')
    rep(m, 'mountA', 5, 'ended-0')
    expect(row(m, 'ended-0')).toBeUndefined()
    rep(m, 'mountA', 5, 'ended-1')
    expect(row(m, 'ended-1')).toMatchObject({ bytesReceived: 5 })
  })
})

describe('the two findings as lines of the app log (#849)', () => {
  const report = (m: PtyIntegrityMonitor, cols: number, bytesReceived = 0): void =>
    m.recordRendererReport({ sessionId: 's1', bytesReceived, cols })

  it('a terminal that runs, changes size in order and ends writes nothing', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData('s1', 100)
    m.recordResizeApplied('s1', 120, 30)
    report(m, 120, 100)
    // Main applies the new size before the window's next report, which carries it.
    m.recordResizeApplied('s1', 100, 30)
    report(m, 100, 100)
    m.resetSession('s1')
    m.endSession('s1')
    expect(written).toEqual([])
  })

  it('a width that does not match: one line when a report shows it, one when it is over', () => {
    const { m, written } = makeMonitor()
    m.recordResizeApplied('s1', 120, 30)
    report(m, 100)
    report(m, 100)
    report(m, 100)
    expect(written).toEqual(['warn [pty] s1: the width does not match: cols main=120 renderer=100'])
    written.length = 0
    report(m, 120)
    report(m, 120)
    expect(written).toEqual(['info [pty] s1: the width matches again: cols 120'])
  })

  it('a finding a later size change ends is said over at the next report', () => {
    const { m, written } = makeMonitor()
    m.recordResizeApplied('s1', 120, 30)
    report(m, 100)
    written.length = 0
    m.recordResizeApplied('s1', 100, 30)
    expect(written).toEqual([])
    report(m, 100)
    expect(written).toEqual(['info [pty] s1: the width matches again: cols 100'])
  })

  // #848: main records the new size before the window's next report, which is up to a second later, and the one rule of
  // terminal sizes changes the width of every tab when the window does. Only a report says what width the window is at.
  it('a true change of width is no finding; a report with another width is', () => {
    const { m, written } = makeMonitor()
    m.recordResizeApplied('s1', 120, 30)
    report(m, 120)
    m.recordResizeApplied('s1', 200, 30)
    expect(written).toEqual([])
    report(m, 200)
    expect(written).toEqual([])
    report(m, 120)
    expect(written).toEqual(['warn [pty] s1: the width does not match: cols main=200 renderer=120'])
  })

  it('a window that has not said a size yet is no finding', () => {
    const { m, written } = makeMonitor()
    m.recordResizeApplied('s1', 120, 30)
    report(m, 0)
    expect(written).toEqual([])
  })

  // Main counts what it has sent when the window's report arrives; the window counted what it had when it made it.
  it('a burst on its way between the two counts is no loss: nothing is said', () => {
    const { m, written } = makeMonitor()
    m.recordPtyData('s1', 100)
    report(m, 120, 100)
    m.recordPtyData('s1', 50_000)
    report(m, 120, 100)
    report(m, 120, 50_100)
    expect(written).toEqual([])
  })

  it('a terminal that never stops printing, its window always a little behind, is no loss', () => {
    const { m, written } = makeMonitor()
    for (let i = 1; i <= 20; i++) {
      m.recordPtyData('s1', 8_000)
      report(m, 120, (i - 1) * 8_000)
    }
    expect(written).toEqual([])
  })

  it('a loss under a terminal that never stops printing is still said', () => {
    const { m, written } = makeMonitor()
    for (let i = 1; i <= 4; i++) {
      m.recordPtyData('s1', 8_000)
      report(m, 120, i * 8_000 - 6_000)
    }
    expect(written).toHaveLength(0)
    m.recordPtyData('s1', 8_000)
    report(m, 120, 5 * 8_000 - 20_000)
    expect(written).toEqual(['warn [pty] s1: 20000 bytes unaccounted (sent 40000, received 20000)'])
  })

  it('bytes missing on the way to the window: one line when found, one when over', () => {
    const { m, written } = makeMonitor({ byteGapThreshold: 4096 })
    m.recordPtyData('s1', 10000)
    report(m, 120, 5000)
    expect(written).toEqual([])
    report(m, 120, 5000)
    expect(written).toEqual(['warn [pty] s1: 5000 bytes unaccounted (sent 10000, received 5000)'])
    written.length = 0
    // Less than the threshold is not yet all of it.
    report(m, 120, 9000)
    expect(written).toEqual([])
    report(m, 120, 10000)
    report(m, 120, 10000)
    expect(written).toEqual(['info [pty] s1: no bytes unaccounted any more (sent 10000, received 10000)'])
  })
})

describe('nothing of a terminal is sent to the window (#849)', () => {
  it('a terminal that prints, changes size and ends pushes nothing, and sets no timer to push later', () => {
    vi.useFakeTimers()
    const emit = vi.fn()
    const m = new PtyIntegrityMonitor({ emit, now: () => 0 } as never)
    for (let i = 0; i < 50; i++) m.recordPtyData('s1', 100)
    m.recordResizeApplied('s1', 120, 30)
    m.recordRendererReport({ sessionId: 's1', bytesReceived: 5_000, cols: 120 })
    expect(vi.getTimerCount()).toBe(0)
    m.endSession('s1')
    expect(vi.getTimerCount()).toBe(0)
    expect(emit).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

// LEFT44 (b): a terminal whose width is out of step is put right by the app, and only when that does not do it does
// its tab say so. Time is the test's own.
describe('a width out of step puts itself right, and says so only when it cannot', () => {
  const S = 'aaaaaaaaaaaaaaaaaaaaaaaa'
  /** A monitor over a terminal whose program takes a size (`takes`), or refuses every one. */
  function world(opts: { takes?: boolean } = {}) {
    vi.useFakeTimers({ now: 10_000 })
    const written: string[] = []
    const sent: Array<[string, number, number]> = []
    const changes: string[][] = []
    const m: PtyIntegrityMonitor = new PtyIntegrityMonitor({
      say: (level, line) => written.push(`${level} ${line}`),
      resend: (id, cols, rows) => { sent.push([id, cols, rows]); if (opts.takes !== false) m.recordResizeApplied(id, cols, rows) },
      changed: () => changes.push(m.outOfStep()),
    })
    const report = (cols: number, rows = 30, id = S) => m.recordRendererReport({ sessionId: id, bytesReceived: 0, cols, rows })
    return { m, written, sent, changes, report }
  }
  afterEach(() => { vi.useRealTimers() })

  it('a session in step costs no extra send and no timer', () => {
    const w = world()
    w.m.recordResizeApplied(S, 120, 30)
    w.report(120)
    w.m.recordResizeApplied(S, 100, 30)
    w.report(100)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    expect(w.changes).toEqual([])
  })

  it('apart in one report and together in the next: nothing is sent and no timer is left', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.report(120)
    vi.advanceTimersByTime(2_000)
    w.m.recordResizeApplied(S, 120, 30)
    w.report(120)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toEqual([])
    expect(w.changes).toEqual([])
  })

  it('still apart five seconds after the first report that showed it: the size the window has goes once, and the log says so', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.report(120, 33)
    w.written.length = 0
    vi.advanceTimersByTime(4_999)
    w.report(120, 33)
    expect(w.sent).toEqual([])
    vi.advanceTimersByTime(1)
    w.report(120, 33)
    expect(w.sent).toEqual([[S, 120, 33]])
    expect(w.written[0]).toBe(`info [pty] ${S}: the width is sent again: cols 120`)
    // The program took it: the next report agrees, and nothing more happens.
    w.report(120, 33)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toHaveLength(1)
    expect(w.changes).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a session that says nothing more is put right too: the wait is the monitor\'s own', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.report(120, 33)
    vi.advanceTimersByTime(5_000)
    expect(w.sent).toEqual([[S, 120, 33]])
    vi.advanceTimersByTime(60_000)
    expect(w.written.at(-1)).toBe(`info [pty] ${S}: the width matches again: cols 120`)
    expect(w.sent).toHaveLength(1)
    expect(w.changes).toEqual([])
  })

  it('still apart five seconds after it was sent again: the tab says it, once, and no size is sent again; together: it is gone', () => {
    const w = world({ takes: false })
    w.m.recordResizeApplied(S, 80, 24)
    w.report(120)
    vi.advanceTimersByTime(5_000)
    expect(w.sent).toHaveLength(1)
    expect(w.m.outOfStep()).toEqual([])
    vi.advanceTimersByTime(4_999)
    expect(w.changes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(w.changes).toEqual([[S]])
    w.report(120)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toHaveLength(1)
    expect(w.changes).toEqual([[S]])
    w.m.recordResizeApplied(S, 120, 30)
    w.report(120)
    expect(w.changes).toEqual([[S], []])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a report that is older than a size just applied is judged by the next one, never sent again', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.report(100)
    vi.advanceTimersByTime(4_000)
    // The window's new size reaches main; its next report has not come.
    w.m.recordResizeApplied(S, 140, 30)
    vi.advanceTimersByTime(3_000)
    expect(w.sent).toEqual([])
    w.report(140)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toEqual([])
    expect(w.changes).toEqual([])
  })

  it('a Restart and a session\'s end take what the tab said with them, and leave no timer', () => {
    for (const end of ['resetSession', 'endSession'] as const) {
      const w = world({ takes: false })
      w.m.recordResizeApplied(S, 80, 24)
      w.report(120)
      vi.advanceTimersByTime(10_000)
      expect(w.m.outOfStep()).toEqual([S])
      w.m[end](S)
      expect(w.changes).toEqual([[S], []])
      expect(vi.getTimerCount()).toBe(0)
      vi.useRealTimers()
    }
  })

  it('a session that ends while it waits is sent nothing', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.report(120)
    w.m.endSession(S)
    vi.advanceTimersByTime(60_000)
    expect(w.sent).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a size goes into the session that is apart and no other', () => {
    const w = world()
    const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbb'
    w.m.recordResizeApplied(S, 80, 24)
    w.m.recordResizeApplied(OTHER, 100, 30)
    w.report(120)
    w.report(100, 30, OTHER)
    vi.advanceTimersByTime(60_000)
    expect(w.sent.map((x) => x[0])).toEqual([S])
  })

  it('a report with no rows sends the rows main last applied, and a size that is no size is sent by nobody', () => {
    const w = world()
    w.m.recordResizeApplied(S, 80, 24)
    w.m.recordRendererReport({ sessionId: S, bytesReceived: 0, cols: 120 })
    vi.advanceTimersByTime(5_000)
    expect(w.sent).toEqual([[S, 120, 24]])
    vi.useRealTimers()
    const x = world()
    x.m.recordResizeApplied(S, 80, 24)
    x.m.recordRendererReport({ sessionId: S, bytesReceived: 0, cols: 1.5, rows: -1 } as never)
    vi.advanceTimersByTime(60_000)
    expect(x.sent).toEqual([])
  })
})
