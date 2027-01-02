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
import { readFileSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import {
  CLICK_ACTIONABLE_MS, CLICK_LIMIT_MS, FRAME_WINDOW_MS, READING_LIMIT_MS,
  PLAYWRIGHT_WORDING, bounded, clickKept, clickOrRead, clickWords, countFrames, domClick, fillOrRead, playwrightWordingMissing, readClickPage, readWaitingPage, stripColour,
  type ClickKeep, type ClickReadings, type ClickTarget,
} from '../e2e/helpers/launch-stall'
import { CAPTURED, ELECTRON_VERSION, PLAYWRIGHT_VERSION, WORKER_ENV } from './fixtures/playwright-click-errors'
import {
  QUIT_EVENT_BOUND_MS, QUIT_EXIT_CEILING_MS, QUIT_STAMP_LINE, QUIT_STUCK_BOUND_MS, appLogFromQuit, armQuitStamp, cpuBusyPct, cpuTimesOf, parseQuitStamp, quitProblems, quitReading,
} from '../e2e/helpers/quit-reading'

/** Fake setTimeout and Date only: promises still settle on their own. */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00.000Z'))
}
const never = <T>(): Promise<T> => new Promise<T>(() => {})

const ESC = String.fromCharCode(27)

/** What clickKept throws when the press had to go through the DOM. */
const TOOK_NO_INPUT = /the window took no input/

/**
 * An error as Playwright threw it in a test worker (captured: tests/unit/fixtures/playwright-click-errors.ts): the message with the colour
 * codes the worker puts in it, the name, and `log`, as captured. The call log's last line says how far a click got. NOT hand-written text: the first
 * round's invented errors were plain, and a helper that matched them failed on the real ones (every call-log line is coloured in a worker).
 */
function realError(shape: keyof typeof CAPTURED): Error {
  const c = CAPTURED[shape]
  return Object.assign(new Error(c.message), { name: c.name }, c.log ? { log: [...c.log] } : {})
}

/** The same click error as it reads with colour off: the captured head line and Playwright's own uncoloured call log (`err.log`) under 'Call log:'. */
function plainError(shape: keyof typeof CAPTURED): Error {
  const c = CAPTURED[shape]
  return Object.assign(new Error([c.message.split('\n')[0], 'Call log:', ...(c.log ?? []), ''].join('\n')), { name: c.name })
}

/** What a click that runs out its timeout costs: its limit. The fake clock moves, as it does in a real run (a retry loop on a clock that stands still never ends). */
function tookTheLimit(ms: number): void {
  if (vi.isFakeTimers()) vi.advanceTimersByTime(ms)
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

const PAGE = { visibility: 'visible', hasFocus: true, dialogs: ['Resume sessions Keeper A Keeper B'] }
const FRAMES = { frames: 62, ms: 1000 }
const WAITING = { visibility: 'visible', hasFocus: true, dialogs: [], ready: 'complete', loadedMs: 15_204.6, screen: 'the loading screen' }

/** A locator that times out its click; its evaluate runs the function it is given on `el`; its page answers the two readings. */
function fakeTarget(over: Partial<ClickTarget> = {}, el: FakeEl = fakeEl()): { target: ClickTarget; clicks: unknown[]; evaluates: Array<{ arg: unknown; options: unknown }>; pageReads: unknown[]; el: FakeEl } {
  const clicks: unknown[] = []
  const evaluates: Array<{ arg: unknown; options: unknown }> = []
  const pageReads: unknown[] = []
  const target: ClickTarget = {
    click: async (options) => { clicks.push(options); tookTheLimit(options.timeout); throw realError('stallAtInput') },
    evaluate: async (fn, arg, options) => { evaluates.push({ arg, options }); return fn(el as unknown as HTMLElement) },
    count: async () => 0,
    page: () => ({
      evaluate: async (fn, arg) => {
        pageReads.push(fn)
        if (fn === readClickPage) return PAGE
        if (fn === readWaitingPage) return WAITING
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

  it('an effect that fails with a TIMEOUT of its own is never read as a click stall: thrown as it is, no reading, no line, no DOM click', async () => {
    // The shape Playwright's expect(...) gives a wait that ran out (name TimeoutError, "Timeout 15000ms exceeded"): the same shape a click's own timeout has.
    const effectTimeout = Object.assign(new Error('expect(locator).toHaveCount(0)\n\nTimeout 15000ms exceeded.'), { name: 'TimeoutError' })
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options) } })
    const log = vi.fn()
    await expect(clickOrRead(f.target, 'x', async () => { throw effectTimeout }, { log })).rejects.toBe(effectTimeout)
    expect(f.clicks).toHaveLength(1)
    expect(f.pageReads).toEqual([])
    expect(f.evaluates).toEqual([])
    expect(log).not.toHaveBeenCalled()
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
    for (const text of ['resume-sessions-dont-open', '10000 ms', 'performing click action', 'renderer answered in 0 ms', 'hasFocus true', 'Resume sessions Keeper A Keeper B', 'frames: 62 in 1000 ms', 'CONTEXT.d/2026-12-13-b38-escape-stall.md', '49179581682', '49182963557', '49615652130']) expect(line, text).toContain(text)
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

  it('a click stopped at "performing click action" is the input stall: the line says where it stopped, and the click is not tried again', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const log = vi.fn()
    const f = fakeTarget({}, el)
    await clickOrRead(f.target, 'x', async () => undefined, { log })
    expect(String(log.mock.calls[0][0])).toContain('stopped at: performing click action')
    expect(f.clicks).toHaveLength(1)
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

describe('the captured errors: what Playwright throws in a test worker (colour on)', () => {
  const clickShapes = ['stallAtInput', 'coveredByOverlay', 'hiddenNeverVisible', 'disabled', 'noSuchElement', 'deliveredThenNavigation'] as const

  it('are captured, not written: from a worker that had FORCE_COLOR=1, every message coloured, and no version number of the installed Playwright is compared here', () => {
    expect(WORKER_ENV.FORCE_COLOR).toBe('1')
    expect(ELECTRON_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    expect(PLAYWRIGHT_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    for (const [shape, c] of Object.entries(CAPTURED)) expect(c.message, shape).toContain(ESC)
  })

  it('the stall\'s last call-log line is, as Playwright wrote it, wrapped in a colour pair of its own (the shape the first round never saw): it does NOT equal the plain line', () => {
    const last = CAPTURED.stallAtInput.message.split('\n').filter(Boolean).at(-1)
    expect(last).toBe(`${ESC}[2m    - performing click action${ESC}[22m`)
    expect(last).not.toBe('performing click action')
  })

  it.each(clickShapes)('%s: with the codes out, the message is its head, "Call log:" and Playwright\'s own uncoloured call log (err.log), line for line', (shape) => {
    const c = CAPTURED[shape]
    const lines = stripColour(c.message).split('\n').filter(Boolean)
    expect(lines).toEqual([c.message.split('\n')[0], 'Call log:', ...(c.log ?? [])])
    expect(stripColour(c.message)).not.toContain(ESC)
  })

  it('stripColour takes out colour codes and nothing else: plain text, brackets and digits stay as they are', () => {
    expect(stripColour('plain [2m text 22m')).toBe('plain [2m text 22m')
    expect(stripColour(`${ESC}[2m  - a [1] b${ESC}[22m`)).toBe('  - a [1] b')
    expect(stripColour(`${ESC}[31mred${ESC}[39m ${ESC}[1;32mbold green${ESC}[0m`)).toBe('red bold green')
    expect(stripColour('')).toBe('')
  })
})

describe('clickOrRead on errors captured from Playwright in a worker', () => {
  beforeEach(() => { fakeClock(); stubPage((): unknown => undefined) })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it.each([['coloured, as a worker throws it', realError], ['plain, with colour off', plainError]] as const)('the input stall (%s): one reading, ONE line, a DOM click, its effect asserted, and not tried again', async (_how, make) => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const effect = vi.fn(async () => undefined)
    const log = vi.fn()
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tookTheLimit(options.timeout); throw make('stallAtInput') } }, el)
    const out = await clickOrRead(f.target, 'resume-sessions-dont-open', effect, { log })
    expect(out.via).toBe('dom click')
    if (out.via !== 'dom click') throw new Error('unreachable')
    expect(out.readings.stoppedAt).toBe('performing click action')
    expect(f.clicks).toHaveLength(1)
    expect(log).toHaveBeenCalledTimes(1)
    expect(String(log.mock.calls[0][0])).toContain('stopped at: performing click action)')
    expect(el.click).toHaveBeenCalledTimes(1)
    expect(effect).toHaveBeenCalledTimes(1)
    // What is kept and said holds no colour code.
    expect(String(log.mock.calls[0][0])).not.toContain(ESC)
    expect(JSON.stringify(out.readings)).not.toContain(ESC)
  })

  it('a click delivered and then waiting on a navigation: thrown at once as it came (coloured), one click try, no reading, no line, no DOM click', async () => {
    const delivered = realError('deliveredThenNavigation')
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tookTheLimit(options.timeout); throw delivered } })
    const log = vi.fn()
    await expect(clickOrRead(f.target, 'x', async () => undefined, { log })).rejects.toBe(delivered)
    expect(f.clicks).toHaveLength(1)
    expect(f.pageReads).toEqual([])
    expect(f.evaluates).toEqual([])
    expect(log).not.toHaveBeenCalled()
  })

  it('a strict-mode violation is not a timeout: thrown as Playwright threw it, with no reading and no DOM click', async () => {
    const failure = realError('strictModeViolation')
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); throw failure } })
    const log = vi.fn()
    await expect(clickOrRead(f.target, 'x', async () => undefined, { log })).rejects.toBe(failure)
    expect(f.clicks).toHaveLength(1)
    expect(f.pageReads).toEqual([])
    expect(log).not.toHaveBeenCalled()
  })

  it('an effect that fails with the real expect() timeout (name Error, "Timeout:  1500ms", no call log) after a click that answered: thrown as it came, nothing read, no DOM click', async () => {
    const effectFailure = realError('expectCountTimeout')
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options) } })
    const log = vi.fn()
    await expect(clickOrRead(f.target, 'x', async () => { throw effectFailure }, { log })).rejects.toBe(effectFailure)
    expect(f.clicks).toHaveLength(1)
    expect(f.pageReads).toEqual([])
    expect(f.evaluates).toEqual([])
    expect(log).not.toHaveBeenCalled()
  })

  it('the same real expect() failure after a DOM click: the error says which click and that the DOM click ran, and holds no colour code', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const f = fakeTarget({}, el)
    const err = await clickOrRead(f.target, 'resume-sessions-dont-open', async () => { throw realError('expectCountTimeout') }, { log: vi.fn() }).then(() => null, (e: unknown) => e as Error)
    expect(err).toBeInstanceOf(Error)
    expect(err!.message).toContain('the DOM click ran, and its effect did not follow')
    expect(err!.message).toContain('toHaveCount(expected) failed')
    expect(err!.message).toContain('Received: 0')
    expect(err!.message).not.toContain(ESC)
  })

  it('a reading that threw a coloured Playwright error keeps its text plain: no colour code (and no half of one) in the kept error', async () => {
    const r = await bounded(() => { throw realError('stallAtInput') }, 1000)
    expect(r.outcome).toBe('threw')
    if (r.outcome !== 'threw') throw new Error('unreachable')
    expect(r.error).not.toContain(ESC)
    expect(r.error).not.toMatch(/\[\d+(;\d+)*m/)
    expect(r.error).toContain('locator.click: Timeout 1500ms exceeded. Call log: - waiting for getByTestId')
    expect(r.error).toHaveLength(300)
  })

  it('clickKept: when the page\'s own reading threw a coloured error, the readings, the attachment and the line are plain', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const recorded: Array<[string, unknown]> = []
    const attached: string[] = []
    const log = vi.fn()
    const f = fakeTarget({ page: () => ({ evaluate: async () => { throw realError('coveredByOverlay') } }) }, el)
    await expect(clickKept(f.target, 'resume', async () => undefined, {
      dataDir: 'F:\\scratch\\ccc-data-1', repoRoot: 'F:\\scratch\\repo', record: (k, v) => { recorded.push([k, v]) }, attach: async (_n, b) => { attached.push(b) }, log,
    })).rejects.toThrow(TOOK_NO_INPUT)
    expect(recorded).toHaveLength(1)
    for (const text of [JSON.stringify(recorded[0][1]), attached[0], String(log.mock.calls[0][0])]) {
      expect(text).not.toContain(ESC)
      expect(text).toContain('locator.click: Timeout 2000ms exceeded. Call log: - waiting for getByTestId(')
    }
  })
})

describe('clickOrRead: a click that still waits to be allowed to click is not an input stall (errors captured from Playwright in a worker)', () => {
  beforeEach(() => { fakeClock(); stubPage((): unknown => undefined) })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('is tried again, as Playwright re-checks the element from the start, with ONE line of what the window shows and no DOM click, and clicks when the element is ready', async () => {
    const effect = vi.fn(async () => undefined)
    const log = vi.fn()
    let tries = 0
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tries++; vi.advanceTimersByTime(CLICK_LIMIT_MS); if (tries < 3) throw realError(tries === 1 ? 'hiddenNeverVisible' : 'disabled') } })
    const out = await clickOrRead(f.target, 'resume', effect, { log })
    expect(out.via).toBe('click')
    expect(f.clicks).toEqual([{ timeout: CLICK_LIMIT_MS }, { timeout: CLICK_LIMIT_MS }, { timeout: CLICK_LIMIT_MS }])
    expect(effect).toHaveBeenCalledTimes(1)
    expect(f.pageReads).toEqual([readWaitingPage])
    expect(f.evaluates).toEqual([])
    expect(log.mock.calls).toEqual([[expect.stringMatching(/^\[click-wait\] resume: still waiting for its element after 10000 ms \(stopped at: /)]])
  })

  it('is tried again when an overlay covers the element (the call log ends at "waiting 500ms" after "retrying click action"), and not read as an input stall', async () => {
    const log = vi.fn()
    let tries = 0
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tries++; vi.advanceTimersByTime(CLICK_LIMIT_MS); if (tries < 2) throw realError('coveredByOverlay') } })
    expect((await clickOrRead(f.target, 'x', async () => undefined, { log })).via).toBe('click')
    expect(f.clicks).toHaveLength(2)
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0][0]).toContain('[click-wait] x: ')
    expect(f.evaluates).toEqual([])
  })

  it.each(['coveredByOverlay', 'hiddenNeverVisible', 'disabled', 'noSuchElement'] as const)('%s: gives up at CLICK_ACTIONABLE_MS with the click\'s own timeout error as Playwright threw it (the element was never clickable: that is the test\'s failure, as before), and makes no DOM click', async (shape) => {
    expect(CLICK_ACTIONABLE_MS).toBe(60_000)
    const errors: Error[] = []
    const log = vi.fn()
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); vi.advanceTimersByTime(CLICK_LIMIT_MS); const e = realError(shape); errors.push(e); throw e } })
    const thrown = await clickOrRead(f.target, 'x', async () => undefined, { log }).then(() => null, (e: unknown) => e)
    expect(thrown).toBe(errors[errors.length - 1])
    expect(f.clicks).toHaveLength(CLICK_ACTIONABLE_MS / CLICK_LIMIT_MS)
    expect(errors).toHaveLength(CLICK_ACTIONABLE_MS / CLICK_LIMIT_MS)
    expect(f.evaluates).toEqual([])
    expect(f.pageReads).toEqual([readWaitingPage])
    expect(log).toHaveBeenCalledTimes(1)
  })

  // The case it is for (CI runs 53037026527 and 53245124741): a button that was there a moment before is not found again, and the test's own 30 s
  // end before CLICK_ACTIONABLE_MS. Mutant: the line said only when the click gives up.
  it('says after the first try what the window shows, how long ago its page was loaded and how many elements the locator finds', async () => {
    const log = vi.fn()
    let atLine = 0
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tookTheLimit(options.timeout); if (f.clicks.length < 3) throw realError('noSuchElement') } })
    await clickOrRead(f.target, 'config editor: the Saved tab', async () => undefined, { log: (line) => { atLine = f.clicks.length; log(line) } })
    expect(atLine).toBe(1)
    expect(log.mock.calls).toEqual([["[click-wait] config editor: the Saved tab: still waiting for its element after 10000 ms (stopped at: waiting for getByTestId('missing')); the locator finds 0; renderer answered in 0 ms (page visible, hasFocus true, no dialog open, complete, loaded 15205 ms ago, shows the loading screen); tried again"]])
  })

  it('a window that answers neither read says so, and the click is tried again after the readings\' own limit', async () => {
    const log = vi.fn()
    let tries = 0
    const f = fakeTarget({
      click: async (options) => { f.clicks.push(options); tries++; tookTheLimit(options.timeout); if (tries < 2) throw realError('noSuchElement') },
      count: () => never<number>(), page: () => ({ evaluate: () => never<unknown>() }),
    })
    const run = clickOrRead(f.target, 'x', async () => undefined, { log })
    await vi.advanceTimersByTimeAsync(5_000)
    expect((await run).via).toBe('click')
    expect(log.mock.calls[0][0]).toContain('; the locator no answer in 5000 ms; renderer no answer in 5000 ms; tried again')
  })

  it('a click that was delivered and then waited on a navigation is thrown at once and never clicked again (a second click would repeat what the first did)', async () => {
    const delivered = realError('deliveredThenNavigation')
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tookTheLimit(options.timeout); throw delivered } })
    await expect(clickOrRead(f.target, 'x', async () => undefined, { log: vi.fn() })).rejects.toBe(delivered)
    expect(f.clicks).toHaveLength(1)
    expect(f.evaluates).toEqual([])
  })

  it('a stall after some waiting is still read as the input stall: the first try waited, the second stopped at "performing click action"', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const log = vi.fn()
    let tries = 0
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); tries++; vi.advanceTimersByTime(CLICK_LIMIT_MS); throw realError(tries < 2 ? 'hiddenNeverVisible' : 'stallAtInput') } }, el)
    const out = await clickOrRead(f.target, 'x', async () => undefined, { log })
    expect(out.via).toBe('dom click')
    expect(f.clicks).toHaveLength(2)
    expect(log.mock.calls.map(([line]) => String(line).slice(0, 12))).toEqual(['[click-wait]', '[click-stall'])
    expect(el.click).toHaveBeenCalledTimes(1)
  })
})

describe('clickKept: what a stalled click leaves, scrubbed, in the readings and on the report', () => {
  const DATA = 'F:\\scratch\\ccc-data-1'
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
  function keepOf(over: Partial<ClickKeep> = {}): { keep: ClickKeep; recorded: Array<[string, unknown]>; attached: Array<[string, string]>; log: ReturnType<typeof vi.fn> } {
    const recorded: Array<[string, unknown]> = []
    const attached: Array<[string, string]> = []
    const log = vi.fn()
    return { recorded, attached, log, keep: { dataDir: DATA, repoRoot: 'F:\\scratch\\repo', record: (k, v) => { recorded.push([k, v]) }, attach: async (n, b) => { attached.push([n, b]) }, log, ...over } }
  }

  it('a click that answers records nothing and attaches nothing', async () => {
    const k = keepOf()
    const f = fakeTarget({ click: async () => undefined })
    await clickKept(f.target, 'resume', async () => undefined, k.keep)
    expect(k.recorded).toEqual([])
    expect(k.attached).toEqual([])
    expect(k.log).not.toHaveBeenCalled()
  })

  it('a click made through the DOM records click-stall-<label> plus the spec\'s suffix, attaches click-stall-<label> as JSON, and the data folder is in neither the readings, the attachment nor the line', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const k = keepOf({ keySuffix: '-win32' })
    const f = fakeTarget({
      page: () => ({ evaluate: async (fn) => (fn === readClickPage ? { visibility: 'visible', hasFocus: true, dialogs: [`Open ${DATA}\\work`] } : FRAMES) }),
    }, el)
    await expect(clickKept(f.target, 'resume-sessions-dont-open', async () => undefined, k.keep)).rejects.toThrow(TOOK_NO_INPUT)
    expect(k.recorded.map(([key]) => key)).toEqual(['click-stall-resume-sessions-dont-open-win32'])
    expect(k.attached.map(([name]) => name)).toEqual(['click-stall-resume-sessions-dont-open'])
    const body = k.attached[0][1]
    expect(JSON.parse(body)).toEqual(k.recorded[0][1])
    expect(JSON.parse(body)).toMatchObject({ label: 'resume-sessions-dont-open', stoppedAt: 'performing click action' })
    for (const text of [body, JSON.stringify(k.recorded[0][1]), String(k.log.mock.calls[0][0])]) {
      expect(text).not.toContain('ccc-data-1')
      expect(text).toContain('<data>')
    }
    expect(k.log).toHaveBeenCalledTimes(1)
  })

  it('without a suffix the readings key is click-stall-<label>', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const k = keepOf()
    await expect(clickKept(fakeTarget({}, el).target, 'x', async () => undefined, k.keep)).rejects.toThrow(TOOK_NO_INPUT)
    expect(k.recorded.map(([key]) => key)).toEqual(['click-stall-x'])
  })

  // Issue #816 (lane ELEC40): the window that takes no click passed these specs for a week, because the press made through the DOM did its work.
  it('a click made through the DOM fails the test, though its effect followed: the error names the press, where it stopped and the issue, and comes after the readings are kept', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const order: string[] = []
    const k = keepOf({ record: () => { order.push('record') }, attach: async () => { order.push('attach') } })
    const effect = vi.fn(async () => { order.push('effect') })
    const thrown = await clickKept(fakeTarget({}, el).target, 'E4-resume', effect, k.keep).then(() => null, (e: unknown) => { order.push('thrown'); return e as Error })
    expect(el.click).toHaveBeenCalledTimes(1)
    expect(effect).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['effect', 'record', 'attach', 'thrown'])
    expect(thrown).toBeInstanceOf(Error)
    expect(thrown!.message).toMatch(TOOK_NO_INPUT)
    expect(thrown!.message).toContain('E4-resume')
    expect(thrown!.message).toContain(`did not answer in ${CLICK_LIMIT_MS} ms (stopped at: performing click action)`)
    expect(thrown!.message).toContain('click-stall-E4-resume')
    expect(thrown!.message).toContain('#816')
  })

  it('a report that cannot take the readings does not hide the failure: the error is still the window\'s', async () => {
    const el = fakeEl()
    stubPage((): unknown => el)
    const k = keepOf({ attach: async () => { throw new Error('the report is closed') } })
    await expect(clickKept(fakeTarget({}, el).target, 'resume', async () => undefined, k.keep)).rejects.toThrow(TOOK_NO_INPUT)
    expect(k.recorded.map(([key]) => key)).toEqual(['click-stall-resume'])
  })

  it('a click that waited to be allowed to click and then answered does not fail: only the press through the DOM does', async () => {
    const k = keepOf()
    let tries = 0
    const f = fakeTarget({ click: async (options) => { f.clicks.push(options); vi.advanceTimersByTime(CLICK_LIMIT_MS); if (++tries < 2) throw realError('hiddenNeverVisible') } })
    await expect(clickKept(f.target, 'resume', async () => undefined, k.keep)).resolves.toBeUndefined()
    expect(k.recorded).toEqual([])
  })
})

describe('clickWords: the readings on one line', () => {
  const readings: ClickReadings = {
    label: 'resume-sessions-dont-open', limitMs: 10_000, at: '2026-12-15T10:00:00.000Z', stoppedAt: 'performing click action',
    renderer: { outcome: 'answered', ms: 14, value: { visibility: 'visible', hasFocus: true, dialogs: ['Resume sessions Keeper A'] } },
    frames: { outcome: 'answered', ms: 1003, value: { frames: 62, ms: 1000 } },
  }

  it('is exactly: label, the limit and where the click stopped, the renderer\'s round trip with its page state and dialog text, the frames, the sightings, the way out', () => {
    expect(clickWords(readings)).toBe(
      '[click-stall] resume-sessions-dont-open: the click did not answer in 10000 ms (stopped at: performing click action); '
      + 'renderer answered in 14 ms (page visible, hasFocus true, dialog "Resume sessions Keeper A"); frames: 62 in 1000 ms; '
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
    const dialogs = [shown('Resume   \nsessions'), shown('hidden one', { width: 0 }), shown('y'.repeat(400))]
    vi.stubGlobal('window', { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) })
    vi.stubGlobal('document', { visibilityState: 'visible', hasFocus: () => false, querySelectorAll: (sel: string) => (/dialog/.test(sel) ? dialogs : []) })
    expect(readClickPage()).toEqual({ visibility: 'visible', hasFocus: false, dialogs: ['Resume sessions', 'y'.repeat(160)] })
  })
})

describe('readWaitingPage and the line of an input that still waits', () => {
  beforeEach(() => { fakeClock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('readWaitingPage answers what readClickPage does, the document\'s state, the age of this load and which of the app\'s screens stands', () => {
    stubPage(() => undefined)
    vi.stubGlobal('performance', { now: () => 812.4 })
    const screens = (ids: string[]): string => {
      ;(document as unknown as { readyState: string }).readyState = 'complete'
      ;(document as unknown as { querySelector: (s: string) => unknown }).querySelector = (s) => (ids.some((id) => s === `[data-testid="${id}"]`) ? {} : null)
      const said = readWaitingPage()
      expect(said).toMatchObject({ visibility: 'visible', hasFocus: true, dialogs: [], ready: 'complete', loadedMs: 812.4 })
      return said.screen
    }
    expect(screens(['app-behind'])).toBe('the app')
    expect(screens(['app-loading'])).toBe('the loading screen')
    expect(screens([])).toBe('none of its screens')
  })

  it('the app\'s two screens carry the test ids it looks for', () => {
    const read = (file: string): string => readFileSync(join(__dirname, '../../src/renderer', file), 'utf8')
    expect(read('App.tsx')).toContain('data-testid="app-behind"')
    expect(read('components/AppLoadingScreen.tsx')).toContain('data-testid="app-loading"')
  })

  it('a fill that waits for its field says the same once, and never its value', async () => {
    const log = vi.fn()
    let tries = 0
    const out = await fillOrRead({
      fill: async (_value, options) => { tries++; tookTheLimit(options.timeout); if (tries < 3) throw realError('noSuchElement') },
      evaluate: async () => undefined, count: async () => 1,
      page: () => ({ evaluate: async () => ({ ...WAITING, screen: 'the app' }) }),
    }, 'a made-up value', 'config editor: Name', async () => undefined, { log })
    expect(out).toBe('fill')
    expect(log).toHaveBeenCalledTimes(1)
    expect(log.mock.calls[0][0]).toContain('[fill-wait] config editor: Name: still waiting for its element after 10000 ms')
    expect(log.mock.calls[0][0]).toContain('; the locator finds 1; renderer answered in 0 ms (page visible, hasFocus true, no dialog open, complete, loaded 15205 ms ago, shows the app); tried again')
    expect(log.mock.calls[0][0]).not.toContain('made-up')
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

  it('a quit with a drive that does not answer ends at the quit event itself (the quit guard kills the process there): its whole quit is held to the app\'s own 5 s too, not to the controls\' 15 s ceiling', () => {
    expect(QUIT_STUCK_BOUND_MS).toBe(5_000)
    const ok = { quitMs: 233, msToQuitEvent: 173, msQuitToExit: 60, cpuBusyPct: 100, stampFrom: 'file' as const, armed: 'file+stdout' }
    expect(quitProblems(ok, { endsItself: true })).toEqual([])
    expect(quitProblems({ ...ok, quitMs: 4_999, msQuitToExit: 4_826 }, { endsItself: true })).toEqual([])
    const slow = quitProblems({ ...ok, quitMs: 5_000, msQuitToExit: 4_827 }, { endsItself: true })
    expect(slow).toHaveLength(1)
    expect(slow[0]).toContain('5000 ms')
    expect(slow[0]).toContain('ends its own process')
    // One problem, not two, however far over; a control's quit of the same length is within its ceiling.
    expect(quitProblems({ ...ok, quitMs: 20_000, msQuitToExit: 19_827 }, { endsItself: true })).toHaveLength(1)
    expect(quitProblems({ ...ok, quitMs: 5_000, msQuitToExit: 4_827 })).toEqual([])
    // The event bound still applies, and a process that did not end is still a problem.
    expect(quitProblems({ ...ok, msToQuitEvent: 5_000 }, { endsItself: true })).toEqual([expect.stringContaining('quit event came 5000 ms')])
    expect(quitProblems({ ...ok, quitMs: null, msQuitToExit: null }, { endsItself: true })).toEqual([expect.stringContaining('did not end by itself')])
  })

  it('the stamp line is one text in both directions: what the hook writes starts with QUIT_STAMP_LINE and parseQuitStamp reads exactly that', () => {
    expect(parseQuitStamp(null, `${QUIT_STAMP_LINE}1797351363301\n`)).toEqual({ at: 1_797_351_363_301, from: 'stdout' })
    expect(parseQuitStamp(null, '[ccc-e2e] quit-event-other 1797351363301\n')).toBeNull()
    const out: string[] = []
    const electron = { app: { prependOnceListener: (_e: 'quit', fn: () => void) => { out.push('armed'); fn() } } }
    armQuitStamp(electron, 'f', { stdout: { write: (t: string) => { out.push(t) } } })
    expect(out[1].startsWith(QUIT_STAMP_LINE)).toBe(true)
    expect(parseQuitStamp(null, out[1])).toMatchObject({ from: 'stdout' })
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
    // The stuck case also holds its whole quit to the app's 5 s (the guard ends the process itself); the controls get the 15 s ceiling.
    expect(c).toContain('quitProblems(stuckQuit, { endsItself: true })')
    expect(c.match(/quitProblems\(/g)).toHaveLength(2)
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
    // The wait is readQuit's `ready` step: after the hook is armed, just before the request is timed and sent, so the read is the last thing before the quit.
    // One fresh read of the worker is ALWAYS taken there, before the idle test (a loop that tested the earlier reading first would keep that older one when it was idle),
    // and ONLY a read that answered and listed the log drive is judged: when it did not, the older reading stays for the message and logDriveReadFresh is false, so the drive is never called idle on it.
    const ready = c.slice(c.indexOf('readQuit(third.app, third.dataDir, 60_000, async () => {'), c.indexOf('logDriveWaitedMs = Date.now() - waitedFrom'))
    expect(ready).toMatch(/for \(;;\) \{\n\s*const s = await hangState\(third\.app\)\n\s*const fresh = s\?\.drives\.find\(\(d\) => d\.drive === logDrive\) \?\? null\n\s*logDriveReadFresh = fresh !== null\n\s*if \(fresh\) logDriveState = fresh\n\s*if \(\(fresh\?\.ok && !fresh\.busy\) \|\| Date\.now\(\) - waitedFrom >= 5_000\) break\n\s*await sleep\(50\)/)
    expect(ready).not.toContain('while (')
    expect(c).toContain('logDriveWaitedMs, logDriveReadFresh }')
    expect(c).toContain('readQuit(third.app, third.dataDir, 60_000, async () => {')
    expect(c.indexOf('await ready?.()')).toBeGreaterThan(c.indexOf('armed = await app.evaluate(armQuitStamp, stampFile)'))
    expect(c.indexOf('await ready?.()')).toBeLessThan(c.indexOf('const cpu0 = cpuTimesOf(os.cpus())'))
    expect(c).toContain('logDriveIdleBeforeQuit: logDriveIdle')
    expect(c).toContain('const logDriveIdle = logDriveReadFresh && !!logDriveState && logDriveState.ok && !logDriveState.busy')
    // The comment says what the code does when the worker's read does not answer or does not list the drive (it said the earlier reading was never kept), and the wait's real length.
    expect(hang).not.toContain('is never the one kept')
    expect(hang).toContain('logDriveReadFresh is false')
    expect(hang).toContain('about 10 s')
    expect(c).toMatch(/if \(logDriveIdle\) expect\(said, [^\n]*\)\.toHaveLength\(1\)\n\s*else expect\(said\.length, [^\n]*\)\.toBeLessThanOrEqual\(1\)/)
  })

  it('every error text the helper matches or keeps goes through stripColour (a worker colours Playwright\'s errors), and so do the two specs\' own readings of one', () => {
    const stall = code(read('../e2e/helpers/launch-stall.ts'))
    // The message of an error is read in exactly three places in the helper (oneLine, isClickTimeout, callLogOf), each through the one strip.
    expect(stall.match(/\.message \?\? /g)).toHaveLength(3)
    expect(stall.match(/stripColour\(String\(/g)).toHaveLength(3)
    expect(stall).toMatch(/const oneLine = [^\n]*\n\s*const text = stripColour\(String\(\(err as Error\)\?\.message \?\? err\)\)\.replace\(/)
    expect(stall).toMatch(/\/Timeout \\d\+ms exceeded\/\.test\(stripColour\(String\(e\?\.message \?\? ''\)\)\)/)
    expect(stall).toMatch(/const lines = stripColour\(String\(\(err as \{ message\?: unknown \} \| null \| undefined\)\?\.message \?\? err\)\)\.split/)
    // The strip is built from the character code: the source holds no control character.
    expect(readFileSync(resolve(__dirname, '../e2e/helpers/launch-stall.ts'), 'utf8')).not.toContain(ESC)
    expect(code(hang)).toContain("armed = `not armed: ${stripColour(String((err as Error)?.message ?? err)).replace(")
    expect(code(crash)).toContain('the page did not answer: ${stripColour(String(e))}')
    expect(hang).toContain("import { clickKept, stripColour } from './helpers/launch-stall'")
    expect(crash).toContain("import { clickKept, stripColour } from './helpers/launch-stall'")
  })

  it('hang-record: the stuck case finds the guard\'s line by the same wording as the controls (quitGuardLines), whatever the count of drives it names: "a drive does", "2 drives do", "a drive is slow"', () => {
    const c = code(hang)
    expect(c).toContain('const said = quitGuardLines(stuckLog)')
    // The guard's wording changes with how many drives are stuck or late (freeze-watchdog.ts quitGuard); no one wording is looked for by itself.
    expect(c).not.toContain("l.includes('[freeze] a drive does not answer at the quit')")
    expect(c.match(/quitGuardLines\(/g)).toHaveLength(3)
    const re = /\[freeze\] .* at the quit: the app ends its own process/
    expect(c).toContain('/' + re.source + '/.test(l)')
    for (const line of ['[freeze] a drive does not answer at the quit: the app ends its own process', '[freeze] 2 drives do not answer at the quit: the app ends its own process', '[freeze] a drive is slow to answer at the quit: the app ends its own process', '[freeze] 3 drives are slow to answer at the quit: the app ends its own process']) expect(line, line).toMatch(re)
  })

  it('the app machine check: row E4 presses Resume through clickKept, its effect the card gone, so a window that takes no input fails the row with its readings kept (issue #816)', () => {
    const machine = read('../e2e/remote-app-machine.spec.ts')
    const e4 = code(machine.slice(machine.indexOf("test('E4: "), machine.indexOf("test('E19: ")))
    expect(e4.length).toBeGreaterThan(0)
    expect(machine).toContain("import { bounded, clickKept } from './helpers/launch-stall'")
    expect(e4).toContain("await clickKept(prompt.getByRole('button', { name: 'Resume', exact: true }), 'E4-resume', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }), {")
    expect(e4).toContain('dataDir, repoRoot: WATCH_REPO_ROOT, record: note,')
    expect(e4).not.toMatch(/'Resume'[^\n]*\.click\(\)/)
    expect(e4).not.toContain('clickOrRead(')
  })

  it('the app machine check: the saved password case sends the first press of its second start through clickKept, under a label of its own (issue #816)', () => {
    const machine = read('../e2e/remote-app-machine.spec.ts')
    const from = machine.indexOf("test('a saved password (")
    const to = machine.indexOf('const did = await addMachine(page, PASSWORD.id', from)
    expect(from).toBeGreaterThan(0)
    expect(to).toBeGreaterThan(from)
    const leg = code(machine.slice(from, to))
    expect(leg).toContain("await clickKept(page.locator('aside [data-tour=\"nav-insights\"]'), 'saved-password-first-press', () => expect(page.locator('[data-testid=\"page-tab\"][data-page=\"insights\"][aria-current=\"page\"]')).toBeVisible({ timeout: 10_000 }), {")
    expect(leg).toContain('dataDir, repoRoot: WATCH_REPO_ROOT, record: note,')
    expect(leg).not.toContain("openPage(page, 'insights')")
  })

  it('hang-record and crash-keepers: no click is made with a bare locator.click; each goes through clickOrRead with an effect', () => {
    for (const [name, src] of [['hang-record', hang], ['crash-keepers', crash]] as const) {
      const c = code(src)
      expect(c, name).not.toMatch(/\.click\(/)
      expect(c, name).not.toContain('clickOrRead(')
      expect(c, name).toMatch(/clickKept\(locator, label, effect, \{/)
      expect(c.match(/clickKept\(/g), name).toHaveLength(1)
      expect(src, name).toContain("import { clickKept, stripColour } from './helpers/launch-stall'")
      // One shared helper: neither spec carries its own copy of the scrub, record and attach.
      expect(c, name).not.toContain('scrubValue(')
    }
    const dont = code(crash).split('\n').filter((l) => l.includes("'resume-sessions-dont-open'"))
    expect(dont).toHaveLength(1)
    expect(dont[0]).toContain("await click(current.next.page.getByTestId('resume-sessions-dont-open'), 'resume-sessions-dont-open', () => expect(prompt).toHaveCount(0, { timeout: 15_000 }))")
    // Every click of the relaunched app: the relaunch's own Resume, the Running tab, each tab.
    expect(code(crash).match(/\bawait click\(/g)).toHaveLength(5)
    expect(code(hang).match(/\bawait click\(/g)).toHaveLength(3)
  })

  it('the config editor helper: New config is opened through clickOrRead, each click with its effect, so a window that takes no input does not decide the spec', () => {
    const helper = read('../e2e/helpers/config-editor.ts')
    const open = code(helper.slice(helper.indexOf('export async function openNewConfigEditor('), helper.indexOf('export async function pickEditorHarness(')))
    expect(open.length).toBeGreaterThan(0)
    expect(helper).toContain("import { clickOrRead, fillOrRead } from './launch-stall'")
    // Cancel of an editor left open, the Saved tab, New, Config.
    expect(open).not.toMatch(/\.click\(/)
    expect(open.match(/await clickOrRead\(/g)).toHaveLength(4)
    // 2.1.3-beta.44: no field is typed outside fillOrRead.
    expect(code(helper)).not.toMatch(/\.fill\(/)
  })

  it('hang-record: its comment says what the quit numbers are and where each bound is judged', () => {
    for (const text of ['180 control quits', 'median 205 ms', '11 above 1 s, 3 above 5 s', '49590286151', '471, 6617 and 6081 ms', '58 runs', 'under 5000 ms', 'under 15000 ms', '49585253244', '49544405308']) {
      expect(hang.slice(0, hang.indexOf("import fs from 'node:fs'")).replace(/\s*\n \* ?/g, ' '), text).toContain(text)
    }
  })
})

describe('the wording clickOrRead reads, checked against Playwright\'s source and never against a version number', () => {
  // The three lines of Playwright's own source the helper depends on, as that source writes them (the names minified, the text as it is).
  const SENT = 'progress3.log(`  performing ${action.name} action`);'
  const DONE = 'progress3.log(`  ${options.trial ? "trial " : ""}${action.name} action done`);\n          progress3.log("  waiting for scheduled navigations to finish");'
  const CALL_LOG = 'return `\nCall log:\n${colors3.dim(log2.join("\\n"))}\n`;'
  const SOURCE = ['await action.perform(progress3, point);', SENT, 'if (hit) return hit;', DONE, CALL_LOG].join('\n')

  it('a source that says all three lines names none', () => {
    expect(PLAYWRIGHT_WORDING).toHaveLength(3)
    expect(playwrightWordingMissing(SOURCE)).toEqual([])
  })

  it.each([
    ['the line logged when the input is sent', SENT, 0],
    ['the navigation wait after the action', DONE, 1],
    ['the call log of an error', CALL_LOG, 2],
  ] as const)('without %s, exactly that line is named, and the other two are not', (_name, part, index) => {
    const missing = playwrightWordingMissing(SOURCE.replace(part, ''))
    expect(missing).toEqual([PLAYWRIGHT_WORDING[index].what])
  })

  it('an empty text, or a source of other wording, names all three', () => {
    expect(playwrightWordingMissing('')).toEqual(PLAYWRIGHT_WORDING.map((w) => w.what))
    expect(playwrightWordingMissing('log("clicking"); log("click done")')).toHaveLength(3)
  })

  it('a line that is there but written in another order is named: the navigation wait must follow the action done', () => {
    const swapped = SOURCE.replace(DONE, 'progress3.log("  waiting for scheduled navigations to finish");\nprogress3.log(`  ${action.name} action done`);')
    expect(playwrightWordingMissing(swapped)).toEqual([PLAYWRIGHT_WORDING[1].what])
  })

  it('the Playwright this checkout has says every line: a bump that rewords one fails HERE, naming it, and clickOrRead and the fixture are looked at again', () => {
    const lib = resolve(__dirname, '../../node_modules/playwright-core/lib')
    const files = readdirSync(lib).filter((f) => f.endsWith('.js'))
    expect(files.length, 'no .js file in playwright-core/lib: find where Playwright logs "performing click action" and point this at it').toBeGreaterThan(0)
    const missing = playwrightWordingMissing(files.map((f) => readFileSync(join(lib, f), 'utf8')).join('\n'))
    expect(missing, 'Playwright changed a line clickOrRead reads: capture the errors again (tests/unit/fixtures/playwright-click-errors.ts says how) and update PLAYWRIGHT_WORDING in tests/e2e/helpers/launch-stall.ts').toEqual([])
  })
})
