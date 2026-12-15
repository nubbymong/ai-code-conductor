/**
 * 2.1.3-beta.39, lane SNAP39 (Snap e2e on Windows stops failing by chance).
 *
 * clickOrRead (tests/e2e/helpers/launch-stall.ts, which imports no
 * Playwright): one bounded click for a relaunched app. A click Playwright
 * cannot finish (Input.dispatchMouseEvent never acknowledged: CI runs
 * 49179581682, 49182963557 and 49615652130, tests/e2e/crash-keepers.spec.ts)
 * is read once, named on one line, and made through the DOM, and the click's
 * EFFECT is asserted so a click that does nothing still fails. Pinned here
 * with a fake locator and stand-in page globals.
 *
 * The quit readings (tests/e2e/helpers/quit-reading.ts): what a hang record
 * control keeps and what it judges. Pinned against stand-in values, and the
 * two specs' use of both read as text.
 *
 * Writes no file and starts no process: every call is a stand-in and the
 * clock is vitest's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  CLICK_LIMIT_MS, FRAME_WINDOW_MS, READING_LIMIT_MS,
  clickOrRead, clickWords, countFrames, domClick, readClickPage,
  type ClickReadings, type ClickTarget,
} from '../e2e/helpers/launch-stall'
import {
  QUIT_EVENT_BOUND_MS, QUIT_EXIT_CEILING_MS, appLogFromQuit, armQuitStamp, cpuBusyPct, cpuTimesOf, parseQuitStamp, quitProblems, quitReading,
} from '../e2e/helpers/quit-reading'

/** Fake setTimeout and Date only: promises still settle on their own. */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'))
}
const never = <T>(): Promise<T> => new Promise<T>(() => {})

/** What Playwright throws when a click runs out its timeout: the call log's last line says how far the click got. */
function timeoutError(lastLine = 'performing click action'): Error {
  return Object.assign(new Error([
    'locator.click: Timeout 10000ms exceeded.',
    'Call log:',
    "  - waiting for getByTestId('resume-sessions-dont-open')",
    '  -   locator resolved to <button type="button">Don\'t open</button>',
    '  - attempting click action',
    '  -   waiting for element to be visible, enabled and stable',
    '  -   element is visible, enabled and stable',
    '  -   scrolling into view if needed',
    '  -   done scrolling',
    `  -   ${lastLine}`,
    '',
  ].join('\n')), { name: 'TimeoutError' })
}

type FakeEl = {
  isConnected: boolean; disabled: boolean
  getBoundingClientRect: () => { left: number; top: number; width: number; height: number }
  getAttribute: (name: string) => string | null
  scrollIntoView: ReturnType<typeof vi.fn>
  click: ReturnType<typeof vi.fn>
  contains: (n: unknown) => boolean
}
function fakeEl(over: Partial<FakeEl> = {}): FakeEl {
  const el: FakeEl = {
    isConnected: true, disabled: false,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 100, height: 30 }),
    getAttribute: () => null,
    scrollIntoView: vi.fn(), click: vi.fn(),
    contains: (n) => n === el,
    ...over,
  }
  return el
}

const PAGE = { visibility: 'visible', hasFocus: true, dialogs: ['Resume previous sessions Keeper A Keeper B'] }
const FRAMES = { frames: 62, ms: 1000 }

/** A locator that times out its click; its evaluate runs the function it is given on `el`; its page answers the two readings. */
function fakeTarget(over: Partial<ClickTarget> = {}, el: FakeEl = fakeEl()): { target: ClickTarget; clicks: unknown[]; evaluates: Array<{ arg: unknown; options: unknown }>; pageReads: unknown[]; el: FakeEl } {
  const clicks: unknown[] = []
  const evaluates: Array<{ arg: unknown; options: unknown }> = []
  const pageReads: unknown[] = []
  const target: ClickTarget = {
    click: async (options) => { clicks.push(options); throw timeoutError() },
    evaluate: async (fn, arg, options) => { evaluates.push({ arg, options }); return fn(el as unknown as HTMLElement) },
    page: () => ({
      evaluate: async (fn, arg) => {
        pageReads.push(fn)
        if (fn === readClickPage) return PAGE
        if (fn === countFrames) return { ...FRAMES, ms: arg }
        return undefined
      },
    }),
    ...over,
  }
  return { target, clicks, evaluates, pageReads, el }
}

/** Stand-in page globals for what domClick and readClickPage read in the page. */
function stubPage(top: (x: number, y: number) => unknown, style: { display?: string; visibility?: string } = {}): void {
  vi.stubGlobal('window', { getComputedStyle: () => ({ display: style.display ?? 'block', visibility: style.visibility ?? 'visible' }) })
  vi.stubGlobal('document', {
    elementFromPoint: top,
    visibilityState: 'visible',
    hasFocus: () => true,
    querySelectorAll: () => [],
  })
}

describe('clickOrRead: a click that answers changes nothing', () => {
  afterEach(() => { vi.useRealTimers() })

  it('clicks with the 10 s limit, then asserts the effect; no reading, no DOM click, no log line, no timer left', async () => {
    fakeClock()
    const effect = vi.fn(async () => 'seen')
    const log = vi.fn()
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options) } })
    const out = await clickOrRead(f.target, 'resume-sessions-dont-open', effect, { log })
    expect(out).toEqual({ via: 'click', ms: 0 })
    expect(f.clicks).toEqual([{ timeout: CLICK_LIMIT_MS }])
    expect(CLICK_LIMIT_MS).toBe(10_000)
    expect(effect).toHaveBeenCalledTimes(1)
    expect(f.pageReads).toEqual([])
    expect(f.evaluates).toEqual([])
    expect(log).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a click that answers whose effect does not follow fails with the effect\'s own error (no DOM click is made to cover it)', async () => {
    const f = fakeTarget({ click: async () => undefined })
    await expect(clickOrRead(f.target, 'x', async () => { throw new Error('expected the dialog to be gone') }, { log: vi.fn() })).rejects.toThrow('expected the dialog to be gone')
    expect(f.evaluates).toEqual([])
  })

  it('a click that fails for another reason than its timeout (a strict-mode violation, a closed page) is thrown as it is: no reading, no DOM click', async () => {
    const failure = new Error("locator.click: Error: strict mode violation: getByTestId('x') resolved to 2 elements")
    const f = fakeTarget({ click: async () => { throw failure } })
    const log = vi.fn()
    await expect(clickOrRead(f.target, 'x', async () => undefined, { log })).rejects.toBe(failure)
    expect(f.pageReads).toEqual([])
    expect(f.evaluates).toEqual([])
    expect(log).not.toHaveBeenCalled()
  })
})

describe('clickOrRead: a click that does not finish', () => {
  beforeEach(() => { fakeClock(); stubPage((): unknown => undefined) })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('reads the renderer\'s round trip, hasFocus, the dialog text and the frames, logs ONE line naming the escape-stall sightings, clicks through the DOM and asserts the effect', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const effect = vi.fn(async () => 'dialog gone')
    const log = vi.fn()
    const f = fakeTarget({}, el)
    const out = await clickOrRead(f.target, 'resume-sessions-dont-open', effect, { log })
    expect(out.via).toBe('dom click')
    if (out.via !== 'dom click') throw new Error('unreachable')
    expect(out.readings).toMatchObject({
      label: 'resume-sessions-dont-open', limitMs: CLICK_LIMIT_MS, stoppedAt: 'performing click action',
      renderer: { outcome: 'answered', ms: 0, value: PAGE }, frames: { outcome: 'answered', ms: 0, value: { frames: 62, ms: FRAME_WINDOW_MS } },
    })
    expect(f.pageReads).toEqual([readClickPage, countFrames])
    expect(log).toHaveBeenCalledTimes(1)
    const line = String(log.mock.calls[0][0])
    expect(line).not.toContain('\n')
    expect(line).toBe(clickWords(out.readings))
    for (const text of ['resume-sessions-dont-open', '10000 ms', 'performing click action', 'renderer answered in 0 ms', 'hasFocus true', 'Resume previous sessions Keeper A Keeper B', 'frames: 62 in 1000 ms', 'CONTEXT.d/2026-12-13-b38-escape-stall.md', '49179581682', '49182963557', '49615652130']) expect(line, text).toContain(text)
    // The DOM click ran on the element, bounded, then the effect was asserted.
    expect(el.click).toHaveBeenCalledTimes(1)
    expect(f.evaluates).toEqual([{ arg: undefined, options: { timeout: READING_LIMIT_MS } }])
    expect(effect).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the effect is asserted AFTER the DOM click: a click that does nothing still fails, and the error says which click, and that the DOM click ran', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const f = fakeTarget({}, el)
    const err = await clickOrRead(f.target, 'resume-sessions-dont-open', async () => { throw new Error('expected 0 dialogs, found 1') }, { log: vi.fn() }).then(() => null, (e: unknown) => e as Error)
    expect(err).toBeInstanceOf(Error)
    expect(err!.message).toContain('resume-sessions-dont-open')
    expect(err!.message).toContain('the DOM click ran')
    expect(err!.message).toContain('expected 0 dialogs, found 1')
    expect(el.click).toHaveBeenCalledTimes(1)
  })

  it('a click that never answers (no timeout from Playwright either) is read as a stall at the click\'s limit plus the readings\' limit', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const effect = vi.fn(async () => undefined)
    const log = vi.fn()
    const f = fakeTarget({ click: () => never() }, el)
    const run = clickOrRead(f.target, 'x', effect, { log })
    await vi.advanceTimersByTimeAsync(CLICK_LIMIT_MS + READING_LIMIT_MS - 1)
    expect(log).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    const out = await run
    expect(out.via).toBe('dom click')
    expect(String(log.mock.calls[0][0])).toContain('stopped at: no answer')
    expect(effect).toHaveBeenCalledTimes(1)
  })

  it('a timeout while the click still waited on the element (never reached "performing click action") is read the same way and the line says where it stopped', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const log = vi.fn()
    const f = fakeTarget({ click: async () => { throw timeoutError('waiting for element to be visible, enabled and stable') } }, el)
    await clickOrRead(f.target, 'x', async () => undefined, { log })
    expect(String(log.mock.calls[0][0])).toContain('stopped at: waiting for element to be visible, enabled and stable')
  })

  it('no reading can hang it: a page that does not answer comes back as no answer at the readings\' limit, and the DOM click still runs', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const log = vi.fn()
    const f = fakeTarget({ page: () => ({ evaluate: () => never() }) }, el)
    const run = clickOrRead(f.target, 'x', async () => undefined, { log })
    await vi.advanceTimersByTimeAsync(READING_LIMIT_MS)
    const out = await run
    expect(out.via).toBe('dom click')
    const line = String(log.mock.calls[0][0])
    expect(line).toContain(`renderer no answer in ${READING_LIMIT_MS} ms`)
    expect(line).toContain(`frames no answer in ${READING_LIMIT_MS} ms`)
    expect(el.click).toHaveBeenCalledTimes(1)
  })

  it('a DOM click that cannot run (the element is covered) fails with both reasons, and the line was logged first', async () => {
    const el = fakeEl()
    stubPage((): unknown => ({ tagName: 'DIV' }))
    const log = vi.fn()
    const f = fakeTarget({}, el)
    const err = await clickOrRead(f.target, 'x', async () => undefined, { log }).then(() => null, (e: unknown) => e as Error)
    expect(err!.message).toContain('the click did not answer in 10000 ms')
    expect(err!.message).toContain('the DOM click did not run')
    expect(err!.message).toContain('covered')
    expect(log).toHaveBeenCalledTimes(1)
    expect(el.click).not.toHaveBeenCalled()
  })

  it('puts the line, and the errors it throws, through the scrub it is given (a dialog can name a folder; the log is public)', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const log = vi.fn()
    const f = fakeTarget({
      page: () => ({ evaluate: async (fn) => (fn === readClickPage ? { visibility: 'visible', hasFocus: true, dialogs: ['Open C:\\Users\\someone\\work'] } : FRAMES) }),
    }, el)
    await clickOrRead(f.target, 'x', async () => undefined, { log, scrub: (t) => t.replace('someone', '<user>') })
    expect(String(log.mock.calls[0][0])).toContain('C:\\Users\\<user>\\work')
    expect(String(log.mock.calls[0][0])).not.toContain('someone')
    const failing = await clickOrRead(fakeTarget({}, el).target, 'x', async () => { throw new Error('C:\\Users\\someone\\gone') }, { log: vi.fn(), scrub: (t) => t.replace('someone', '<user>') }).then(() => null, (e: unknown) => e as Error)
    expect(failing!.message).toContain('<user>')
    expect(failing!.message).not.toContain('someone')
  })
})

describe('clickWords: the readings on one line', () => {
  const readings: ClickReadings = {
    label: 'resume-sessions-dont-open', limitMs: 10_000, at: '2026-12-15T10:00:00.000Z', stoppedAt: 'performing click action',
    renderer: { outcome: 'answered', ms: 14, value: { visibility: 'visible', hasFocus: true, dialogs: ['Resume previous sessions Keeper A'] } },
    frames: { outcome: 'answered', ms: 1003, value: { frames: 62, ms: 1000 } },
  }

  it('is exactly: label, the limit and where the click stopped, the renderer\'s round trip with its page state and dialog text, the frames, the sightings, the way out', () => {
    expect(clickWords(readings)).toBe(
      '[click-stall] resume-sessions-dont-open: the click did not answer in 10000 ms (stopped at: performing click action); '
      + 'renderer answered in 14 ms (page visible, hasFocus true, dialog "Resume previous sessions Keeper A"); frames: 62 in 1000 ms; '
      + 'the same input class as the escape-stall sightings (CONTEXT.d/2026-12-13-b38-escape-stall.md: CI runs 49179581682 and 49182963557, then 49266003946, 49286116892, 49468174757 and 49615652130); '
      + 'clicking through the DOM',
    )
  })

  it('says no dialog open when the page shows none, hasFocus false as read, and a reading that threw or did not answer by its outcome', () => {
    expect(clickWords({ ...readings, renderer: { outcome: 'answered', ms: 9, value: { visibility: 'hidden', hasFocus: false, dialogs: [] } } }))
      .toContain('renderer answered in 9 ms (page hidden, hasFocus false, no dialog open)')
    expect(clickWords({ ...readings, renderer: { outcome: 'threw', ms: 3, error: 'Target closed' }, frames: { outcome: 'no answer', ms: 5000 } }))
      .toContain('renderer threw in 3 ms (Target closed); frames no answer in 5000 ms')
  })

  it('names at most two dialogs, each cut, and says nothing for an answer of another shape', () => {
    const long = 'x'.repeat(300)
    const words = clickWords({ ...readings, renderer: { outcome: 'answered', ms: 1, value: { visibility: 'visible', hasFocus: true, dialogs: [long, 'second', 'third'] } } })
    expect(words).toContain(`dialog "${'x'.repeat(120)}" | dialog "second"`)
    expect(words).not.toContain('third')
    expect(clickWords({ ...readings, renderer: { outcome: 'answered', ms: 1, value: 7 } })).toContain('renderer answered in 1 ms;')
  })
})

describe('domClick and readClickPage: run in the page (here against stand-in globals)', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('domClick scrolls the element in and clicks it when it is visible, enabled and the one at its centre (or holds it)', () => {
    const el = fakeEl()
    const child = { id: 'child' }
    el.contains = (n) => n === el || n === child
    stubPage(() => child)
    expect(domClick(el as unknown as HTMLElement)).toBe('clicked')
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1)
    expect(el.click).toHaveBeenCalledTimes(1)
  })

  it('domClick asks the page where the element\'s centre is: a covered element is not clicked, and the error names what covers it', () => {
    const el = fakeEl()
    const seen: Array<[number, number]> = []
    stubPage((x, y) => { seen.push([x, y]); return { tagName: 'DIV' } })
    expect(() => domClick(el as unknown as HTMLElement)).toThrow('covered by div at its centre')
    expect(seen).toEqual([[60, 35]])
    expect(el.click).not.toHaveBeenCalled()
    stubPage(() => null)
    expect(() => domClick(el as unknown as HTMLElement)).toThrow('covered by nothing at its centre')
  })

  it('domClick refuses what Playwright\'s click would wait on: a disabled element, one with no size, one that is hidden or detached', () => {
    stubPage(() => null)
    const refused = (el: FakeEl, why: string) => { expect(() => domClick(el as unknown as HTMLElement), why).toThrow(why); expect(el.click).not.toHaveBeenCalled() }
    refused(fakeEl({ disabled: true }), 'not enabled')
    refused(fakeEl({ getAttribute: (n) => (n === 'aria-disabled' ? 'true' : null) }), 'not enabled')
    refused(fakeEl({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 30 }) }), 'not visible')
    refused(fakeEl({ isConnected: false }), 'not visible')
    stubPage(() => null, { visibility: 'hidden' })
    refused(fakeEl(), 'not visible')
    stubPage(() => null, { display: 'none' })
    refused(fakeEl(), 'not visible')
  })

  it('readClickPage answers visibility, document.hasFocus() and the text of each VISIBLE dialog (whitespace joined, cut), nothing else of the page', () => {
    const shown = (text: string, over: { width?: number } = {}) => ({ innerText: text, getBoundingClientRect: () => ({ left: 0, top: 0, width: over.width ?? 300, height: 200 }) })
    const dialogs = [shown('Resume   previous\nsessions'), shown('hidden one', { width: 0 }), shown('y'.repeat(400))]
    vi.stubGlobal('window', { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) })
    vi.stubGlobal('document', { visibilityState: 'visible', hasFocus: () => false, querySelectorAll: (sel: string) => (/dialog/.test(sel) ? dialogs : []) })
    expect(readClickPage()).toEqual({ visibility: 'visible', hasFocus: false, dialogs: ['Resume previous sessions', 'y'.repeat(160)] })
  })
})

describe('quit-reading: what a hang record quit keeps, and what it judges', () => {
  const cpu = (user: number, sys: number, idle: number) => [{ times: { user, nice: 0, sys, idle, irq: 0 } }, { times: { user, nice: 0, sys, idle, irq: 0 } }]

  it('cpuBusyPct: the share of the machine that was not idle between two readings of os.cpus(), over every core, one decimal; null when no time passed', () => {
    const before = cpuTimesOf(cpu(100, 50, 850))
    const after = cpuTimesOf(cpu(130, 70, 1000))
    // Each core: 50 busy of 200 more ticks (25 %).
    expect(cpuBusyPct(before, after)).toBe(25)
    expect(cpuBusyPct(cpuTimesOf(cpu(0, 0, 0)), cpuTimesOf(cpu(1, 0, 2)))).toBe(33.3)
    expect(cpuBusyPct(before, before)).toBeNull()
    expect(cpuBusyPct(after, before)).toBeNull()
  })

  it('quitReading: the request, the app\'s quit event and the end of the process, each from the one before', () => {
    const r = quitReading({ t0: 1_000, exitAt: 1_450, stamp: { at: 1_210, from: 'file' }, cpu0: cpuTimesOf(cpu(0, 0, 100)), cpu1: cpuTimesOf(cpu(30, 10, 160)), armed: 'file+stdout' })
    expect(r).toEqual({ quitMs: 450, msToQuitEvent: 210, msQuitToExit: 240, cpuBusyPct: 40, stampFrom: 'file', armed: 'file+stdout' })
    expect(quitReading({ t0: 1_000, exitAt: null, stamp: null, cpu0: cpuTimesOf(cpu(0, 0, 100)), cpu1: cpuTimesOf(cpu(0, 0, 100)), armed: 'stdout' }))
      .toEqual({ quitMs: null, msToQuitEvent: null, msQuitToExit: null, cpuBusyPct: null, stampFrom: null, armed: 'stdout' })
  })

  it('judges the part the app controls at 5 s and the whole quit at a 15 s runner-slowness ceiling (run 49590286151: quits of 471, 6617 and 6081 ms, a slow runner; the quit event was never the slow part)', () => {
    expect(QUIT_EVENT_BOUND_MS).toBe(5_000)
    expect(QUIT_EXIT_CEILING_MS).toBe(15_000)
    const ok = { quitMs: 6_617, msToQuitEvent: 240, msQuitToExit: 6_377, cpuBusyPct: 91, stampFrom: 'file' as const, armed: 'file+stdout' }
    expect(quitProblems(ok)).toEqual([])
    expect(quitProblems({ ...ok, quitMs: 14_999 })).toEqual([])
    expect(quitProblems({ ...ok, quitMs: 15_000, msQuitToExit: 14_760 })).toEqual([expect.stringContaining('15000 ms')])
    expect(quitProblems({ ...ok, msToQuitEvent: 4_999 })).toEqual([])
    const late = quitProblems({ ...ok, msToQuitEvent: 5_000 })
    expect(late).toHaveLength(1)
    expect(late[0]).toContain('quit event came 5000 ms after the request')
    expect(late[0]).toContain('5000 ms')
  })

  it('never passes a quit it could not judge: a process that did not end, and a quit event whose time was not read, are each a problem that says so', () => {
    const base = { quitMs: null, msToQuitEvent: null, msQuitToExit: null, cpuBusyPct: null, stampFrom: null, armed: 'not armed: boom' }
    const problems = quitProblems(base)
    expect(problems).toHaveLength(2)
    expect(problems[0]).toContain('did not end by itself')
    expect(problems[1]).toContain("quit event's time was not read (not armed: boom)")
    expect(quitProblems({ ...base, quitMs: 300 })).toEqual([expect.stringContaining('not read')])
  })

  it('parseQuitStamp: the time the hook wrote in the file, else the last quit-event line of the app\'s output; none for neither', () => {
    expect(parseQuitStamp('1797351363300', '')).toEqual({ at: 1_797_351_363_300, from: 'file' })
    expect(parseQuitStamp(null, 'noise\n[ccc-e2e] quit-event 1797351363301\n')).toEqual({ at: 1_797_351_363_301, from: 'stdout' })
    expect(parseQuitStamp('', 'x [ccc-e2e] quit-event 5 [ccc-e2e] quit-event 1797351363302')).toEqual({ at: 1_797_351_363_302, from: 'stdout' })
    expect(parseQuitStamp('garbage', 'nothing')).toBeNull()
    expect(parseQuitStamp(null, '')).toBeNull()
  })

  it('appLogFromQuit: the log from its last "App quitting..." line on, with its timestamps, scrubbed, at most 40 lines; the end of the log when that line is not there', () => {
    const lines = ['[2026-12-15T10:00:00.000Z] [INFO] start', '[2026-12-15T10:00:01.000Z] [INFO] App quitting...', '[2026-12-15T10:00:01.100Z] [INFO] closing C:\\Users\\someone\\x', '', '[2026-12-15T10:00:01.200Z] [INFO] done']
    const scrub = (s: string) => s.replace('someone', '<user>')
    expect(appLogFromQuit(lines.join('\r\n'), scrub)).toEqual({
      fromQuit: true,
      lines: ['[2026-12-15T10:00:01.000Z] [INFO] App quitting...', '[2026-12-15T10:00:01.100Z] [INFO] closing C:\\Users\\<user>\\x', '[2026-12-15T10:00:01.200Z] [INFO] done'],
    })
    const twice = ['a', 'App quitting... first', 'b', 'App quitting... second', 'c']
    expect(appLogFromQuit(twice.join('\n'), (s) => s).lines).toEqual(['App quitting... second', 'c'])
    const many = ['App quitting...', ...Array.from({ length: 80 }, (_, i) => `line ${i}`)]
    expect(appLogFromQuit(many.join('\n'), (s) => s).lines).toHaveLength(40)
    const none = Array.from({ length: 30 }, (_, i) => `line ${i}`)
    expect(appLogFromQuit(none.join('\n'), (s) => s)).toEqual({ fromQuit: false, lines: none.slice(-15) })
    expect(appLogFromQuit('', (s) => s)).toEqual({ fromQuit: false, lines: [] })
  })

  it('armQuitStamp (run in main, before every other listener): stamps the time at the quit event to a file and to the output, and says which it could do', () => {
    const listeners: Array<{ event: string; fn: () => void }> = []
    const electron = { app: { prependOnceListener: (event: 'quit', fn: () => void) => { listeners.push({ event, fn }) } } }
    const written: Array<[string, string]> = []
    const out: string[] = []
    const host = { getBuiltinModule: () => ({ writeFileSync: (f: string, t: string) => { written.push([f, t]) } }), stdout: { write: (t: string) => { out.push(t) } } }
    fakeClock()
    try {
      expect(armQuitStamp(electron, 'quit-event.txt', host)).toBe('file+stdout')
      // prependOnceListener, never once/on: the app's own quit listener (the quit guard) can end the process at the quit event, and runs after this one.
      expect(listeners.map((l) => l.event)).toEqual(['quit'])
      expect(written).toEqual([])
      listeners[0].fn()
      expect(written).toEqual([['quit-event.txt', String(Date.parse('2026-12-15T10:00:00.000Z'))]])
      expect(out).toEqual([`[ccc-e2e] quit-event ${Date.parse('2026-12-15T10:00:00.000Z')}\n`])
    } finally {
      vi.useRealTimers()
    }
  })

  it('armQuitStamp: no module for the file says stdout alone; an output or a file that throws never stops the quit or the other stamp', () => {
    const listeners: Array<() => void> = []
    const electron = { app: { prependOnceListener: (_e: 'quit', fn: () => void) => { listeners.push(fn) } } }
    const out: string[] = []
    expect(armQuitStamp(electron, 'f', { stdout: { write: (t: string) => { out.push(t) } } })).toBe('stdout')
    listeners[0]()
    expect(out).toHaveLength(1)
    // The older route: process.mainModule.require('fs').
    const written: string[] = []
    expect(armQuitStamp(electron, 'f', { mainModule: { require: () => ({ writeFileSync: (_f: string, t: string) => { written.push(t) } }) }, stdout: { write: () => { throw new Error('closed') } } })).toBe('file+stdout')
    expect(() => listeners[1]()).not.toThrow()
    expect(written).toHaveLength(1)
    expect(armQuitStamp(electron, 'f', { getBuiltinModule: () => ({ writeFileSync: () => { throw new Error('disk') } }), stdout: { write: (t: string) => { out.push(t) } } })).toBe('file+stdout')
    expect(() => listeners[2]()).not.toThrow()
    expect(out).toHaveLength(2)
  })
})

describe('the two specs use them (read as text: they run only in the dispatched Snap e2e job)', () => {
  const read = (rel: string): string => readFileSync(resolve(__dirname, rel), 'utf8').replace(/\r\n/g, '\n')
  const hang = read('../e2e/hang-record.spec.ts')
  const crash = read('../e2e/crash-keepers.spec.ts')
  /** A spec's code without its comments, so what a comment says is not taken for a call. */
  const code = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('hang-record: every quit is read (readQuit) and judged by quitProblems, the 5 s bound on the quit event and a 15 s ceiling on the whole quit; no bare 5 s on the whole quit is left', () => {
    const c = code(hang)
    expect(c).not.toContain('timedQuit')
    expect(c.match(/readQuit\(/g)).toHaveLength(4)
    expect(c).toContain('quitProblems(stuckQuit)')
    expect(c).toContain('controls.flatMap((c, i) => quitProblems(c)')
    expect(c).not.toMatch(/toBeLessThan\(5_000\)/)
    expect(hang).toContain("from './helpers/quit-reading'")
  })

  it('hang-record: each control keeps its line and its app.log from the quit before the folder is deleted, and the stuck case keeps its own', () => {
    const c = code(hang)
    expect(c).toContain('keepQuit(`quit-control-${i + 1}`, reading, tail, cycle)')
    expect(c).toContain("keepQuit('quit-one-stuck', stuckQuit, stuckTail, stuckCycle")
    // The log's tail is read (and its scrub made) while the data folder is still there: before closeIsolatedApp.
    expect(c.indexOf('tail = quitLogTail(plain.dataDir, log)')).toBeGreaterThan(0)
    expect(c.indexOf('tail = quitLogTail(plain.dataDir, log)')).toBeLessThan(c.indexOf('await closeIsolatedApp(plain)\n        if (reading)'))
    expect(c).toContain("test.info().attach(key, { body: JSON.stringify({ ...line, appLog: tail }, null, 2), contentType: 'application/json' })")
    expect(c).toContain("armQuitStamp, stampFile")
    expect(c).toContain('cycleCpuBusyPct: cpuBusyPct(cycle.cpu, cpuTimesOf(os.cpus()))')
  })

  it('hang-record: the hold starts from a timer turn of main (holdMain), in both tests that hold; nothing calls the hook inside the evaluate itself', () => {
    const c = code(hang)
    expect(c.match(/__cccHoldMainForTest\(/g)).toHaveLength(1)
    const hold = c.slice(c.indexOf('const holdMain ='), c.indexOf('async function click('))
    expect(hold).toContain('setTimeout(() => {')
    expect(hold).toContain('__cccHoldMainForTest(a.ms, a.file)')
    expect(c.match(/holdMain\(app, /g)).toHaveLength(2)
  })

  it('hang-record: the stuck case waits at most 5 s for the log folder\'s drive to be idle and requires the guard\'s line when it was; when it was not, the missing line is kept with that reading', () => {
    const c = code(hang)
    expect(c).toContain('Date.now() - waitedFrom < 5_000')
    expect(c).toContain('logDriveIdleBeforeQuit: logDriveIdle')
    expect(c).toContain("if (logDriveIdle) expect(said, ")
    expect(c).toContain('toHaveLength(1)')
    expect(c).toContain('toBeLessThanOrEqual(1)')
  })

  it('hang-record and crash-keepers: no click is made with a bare locator.click; each goes through clickOrRead with an effect', () => {
    for (const [name, src] of [['hang-record', hang], ['crash-keepers', crash]] as const) {
      const c = code(src)
      expect(c, name).not.toMatch(/\.click\(/)
      expect(c, name).toMatch(/clickOrRead\(locator, label, effect, \{ scrub:/)
      expect(src, name).toContain("import { clickOrRead } from './helpers/launch-stall'")
    }
    const dont = code(crash).split('\n').filter((l) => l.includes("'resume-sessions-dont-open'"))
    expect(dont).toHaveLength(1)
    expect(dont[0]).toContain("await click(current.next.page.getByTestId('resume-sessions-dont-open'), 'resume-sessions-dont-open', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))")
    // Every click of the relaunched app: the relaunch's own Resume, the Running tab, each tab.
    expect(code(crash).match(/\bawait click\(/g)).toHaveLength(5)
    expect(code(hang).match(/\bawait click\(/g)).toHaveLength(3)
  })

  it('hang-record: its comment says what the quit numbers are and where each bound is judged', () => {
    for (const text of ['180 control quits', 'median 205 ms', '11 above 1 s, 3 above 5 s', '49590286151', '471, 6617 and 6081 ms', '58 runs', 'under 5000 ms', 'under 15000 ms', '49585253244', '49544405308']) {
      expect(hang.slice(0, hang.indexOf("import fs from 'node:fs'")).replace(/\s*\n \* ?/g, ' '), text).toContain(text)
    }
  })
})
