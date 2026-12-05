// The Accounts page's width budget (planning #518, the Resets column),
// measured in the font the page draws in.
//
// jsdom lays nothing out, and the e2e spec (tests/e2e/accounts-page.spec.ts)
// seeds accounts that have no reading (it cannot sign one in), so neither of
// them sees a reset time or the background check's wait. This measures both
// from the app's own Inter (src/renderer/assets/fonts), by its advance widths
// after its tabular-figure substitutions (tests/helpers/font-advance.ts),
// against the layout constants:
//  - the meters' four tracks at their floors add up to the Usage column's
//    floor, USAGE_FLOOR_PX;
//  - every value the Resets column can show (the time from now to a reset,
//    a used-up window's time until it is back, how long ago a window reset:
//    planning #518, the owner, 4 Dec 2026), for every minute of the week
//    ahead, every hour to 99 days ahead and every day to 999 days ago, at
//    the regular weight and at the medium one a reset takes under the
//    Resets soonest sort, fits RESETS_PX whole with 2 px to spare, and
//    RESETS_PX is no wider than that (the rest is the bar's); its heading
//    fits too; its words call no locale formatting, so they are the same
//    in every locale (the test checks en-US against en-GB; the exact day
//    and time is its tooltip, which has no track);
//  - the header's wait, in the tracks before Resets at the Usage floor: under
//    ten minutes it fits on one line beside "Usage"; an hour or more does
//    not, so the header row must be able to grow with it, and it wraps to
//    two lines there, never three. Between the two (ten minutes to an
//    hour) it is within a pixel of one line and kerning decides, so only
//    "no more than two lines" is held there;
//  - the caption that names a per-model window at 90% or more over a closed
//    line's bar ("Opus 92% used", in the bar's own track, so it never takes a
//    reset's place): at the Usage floor every name Claude readings carry fits
//    whole beside every figure it can show (90% to 100%, and an estimate's
//    "~"), and what is cut there is Codex's long name, never its figure,
//    whole in the tooltip.
// A longer phrase, a narrower track or another font in the app makes this
// fail. Kerning is not applied: the budgets below keep 2 px of room or more.
//
// PURE: the page's real formatters and constants, and the font file.
import { describe, it, expect, vi, afterEach } from 'vitest'
import path from 'node:path'
import { fontWidths } from '../../helpers/font-advance'
import { resetText, usedText } from '../../../src/renderer/components/accounts/UsageCell'
import { RATE_LIMITED_PAGE_LEAD } from '../../../src/renderer/components/accounts/usage-parts'
import { METER_COLS, RESETS_HEADING, RESETS_PX, USAGE_FLOOR_PX } from '../../../src/renderer/components/accounts/layout'
import { countdownText } from '../../../src/renderer/utils/accountUsageGrid'
import type { UsageBucket } from '../../../src/shared/usage-types'

const INTER = path.resolve(__dirname, '../../../src/renderer/assets/fonts/Inter[wght].woff2')
const font = fontWidths(INTER)

/** The meters' tracks, read from METER_COLS: label, the bar's floor, the
 *  figure, Resets; and the gap between them (gap-x-2.5, the meters' and the
 *  header's). */
const tracks = (() => {
  const m = /^grid-cols-\[(\d+)px_minmax\((\d+)px,1fr\)_(\d+)px_minmax\(0,(\d+)px\)\]$/.exec(METER_COLS)
  if (!m) throw new Error(`METER_COLS has a shape this test does not read: ${METER_COLS}`)
  const [label, bar, figure, resets] = m.slice(1).map(Number)
  return { label, bar, figure, resets, gap: 10 }
})()

afterEach(() => { vi.restoreAllMocks() })

/** Runs `fn` with the page's date and time words in `locale`: the formatters
 *  ask for the reader's own locale (`[]`), which a test cannot set, so the
 *  two Date methods they call are given it. */
function inLocale<T>(locale: string, fn: () => T): T {
  const time = Date.prototype.toLocaleTimeString
  const date = Date.prototype.toLocaleDateString
  vi.spyOn(Date.prototype, 'toLocaleTimeString').mockImplementation(function (this: Date, _l?: unknown, o?: Intl.DateTimeFormatOptions) { return time.call(this, locale, o) })
  vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(function (this: Date, _l?: unknown, o?: Intl.DateTimeFormatOptions) { return date.call(this, locale, o) })
  try { return fn() } finally { vi.restoreAllMocks() }
}

const bucket = (resetsAt: number, percent = 40): UsageBucket => ({
  key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, severity: 'normal', resetsAt: new Date(resetsAt).toISOString(),
})

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NOW = new Date(2026, 11, 3, 14, 18, 0).getTime()

/** Every Resets value the column can show in `locale`, counted from NOW:
 *  for every minute of the week ahead (half a minute short of it, which the
 *  round-up makes that minute, so each is counted once) and every hour from
 *  then to 99 days ahead, when a window resets and when a used-up one is
 *  back; then, when one reset,
 *  for every minute of the hour before, every hour of the day before and
 *  every day to 999 days before. */
function resetValues(locale: string): string[] {
  return inLocale(locale, () => {
    const out: string[] = []
    const ahead = (ms: number) => {
      out.push(resetText(bucket(NOW + ms), NOW, false))
      out.push(resetText(bucket(NOW + ms, 100), NOW, true))
    }
    for (let m = 1; m <= 7 * 24 * 60; m++) ahead(m * MIN - 30_000)
    for (let h = 7 * 24 + 1; h < 100 * 24; h++) ahead(h * HOUR - 30_000)
    const ago = (ms: number) => out.push(resetText(bucket(NOW - ms), NOW, false))
    for (let m = 0; m < 60; m++) ago(m * MIN + 30_000)
    for (let h = 1; h < 24; h++) ago(h * HOUR + 30_000)
    for (let d = 1; d < 1000; d++) ago(d * DAY + 30_000)
    return out
  })
}

describe('the Resets column, measured in the page\'s font (planning #518)', () => {
  it('the meters\' four tracks at their floors are the Usage column\'s floor', () => {
    expect(tracks.label + tracks.bar + tracks.figure + tracks.resets + 3 * tracks.gap).toBe(USAGE_FLOOR_PX)
    expect(tracks.resets).toBe(RESETS_PX)
  })

  it('every value it can show fits RESETS_PX whole; its words call no locale formatting (en-US and en-GB give the same list)', () => {
    const values = resetValues('en-US')
    // The words call no date, time or number format of the reader's, so they
    // cannot differ; this checks it against another locale and clock.
    expect(resetValues('en-GB')).toEqual(values)
    // The sweep reaches both ends of what the column can show: a minute, a
    // week, and 99 days 23 hours (the longest wait it measures).
    for (const v of ['in 1m', 'in 7d', 'in 99d 23h', 'back in 1m', 'back in 7d', 'back in 99d 23h']) expect(values, v).toContain(v)
    expect(values).not.toContain('in 100d')
    // Each kind of value is there, so the measure cannot pass on an empty list.
    for (const kind of [/^in \d+m$/, /^in \d+h \d+m$/, /^in \d+h$/, /^in \d+d \d+h$/, /^in \d+d$/, /^back in \d+m$/, /^back in \d+h \d+m$/, /^back in \d+d \d+h$/, /^reset just now$/, /^reset \d+m ago$/, /^reset \d+h ago$/, /^reset \d+d ago$/]) {
      expect(values.some((v) => kind.test(v)), String(kind)).toBe(true)
    }
    // And nothing else (no empty value, no "0m").
    for (const v of values) expect(v).toMatch(/^((back )?in [1-9]\d*[dhm]( \d+[hm])?|reset (just now|[1-9]\d*[dhm] ago))$/)
    let widest = { text: '', px: 0, weight: 0 }
    for (const v of values) {
      expect(font.missing(v), v).toEqual([])
      // The column's 12 px, tabular figures (UsageCell's reset span), regular
      // and, for the reset that set a line's place under Resets soonest, medium.
      for (const weight of [400, 500]) {
        const px = font.width(v, 12, true, weight)
        if (px > widest.px) widest = { text: v, px, weight }
      }
    }
    const said = `"${widest.text}" is ${widest.px.toFixed(2)} px at ${widest.weight}`
    // Measured 4 Dec 2026: a used-up window back in two-digit hours and
    // minutes ("back in 23h 59m"; the figures are tabular, so every such
    // value is as wide), 95.92 px regular, 96.74 medium.
    expect(widest.text, said).toMatch(/^back in \d\dh \d\dm$/)
    expect(widest.weight, said).toBe(500)
    expect(widest.px, said).toBe(font.width('back in 23h 59m', 12, true, 500))
    expect(widest.px, said).toBeLessThanOrEqual(RESETS_PX - 2)
    // And the track is no wider than that: what it does not need is the bar's.
    expect(RESETS_PX, said).toBe(Math.ceil(widest.px + 2))
  })

  it('the medium weight is measured from the font\'s own weight axis: wider than regular, tabular figures still one width', () => {
    const v = 'back in 23h 59m'
    expect(font.width(v, 12, true, 400)).toBe(font.width(v, 12, true))
    expect(font.width(v, 12, true, 500)).toBeGreaterThan(font.width(v, 12, true, 400))
    expect(font.width(v, 12, true, 900)).toBeGreaterThan(font.width(v, 12, true, 500))
    for (const weight of [400, 500, 900]) {
      const digits = new Set('0123456789'.split('').map((d) => font.width(d, 12, true, weight).toFixed(6)))
      expect(digits.size, String(weight)).toBe(1)
    }
  })

  it('its heading fits its track', () => {
    expect(font.width(RESETS_HEADING, 11)).toBeLessThanOrEqual(RESETS_PX)
  })
})

describe('the header\'s wait, measured in the page\'s font (planning #518)', () => {
  /** The words, as the page draws them, for a wait of `ms`. */
  const wait = (ms: number) => `${RATE_LIMITED_PAGE_LEAD} ${countdownText(ms, 0)}`
  /** "Usage", 11 px, and the title's 12 px gap (gap-3) before the wait. */
  const usageWord = font.width('Usage', 11) + 12
  /** The room before Resets at the Usage floor: label, bar and figure. */
  const titleRoom = tracks.label + tracks.bar + tracks.figure + 2 * tracks.gap
  /** How many lines `text` wraps to in `room` px, a word at a time, as the
   *  browser breaks it at its spaces. */
  function lines(text: string, room: number): number {
    const space = font.width(' ', 11, true)
    let n = 1
    let used = 0
    for (const word of text.split(' ')) {
      const w = font.width(word, 11, true)
      if (used > 0 && used + space + w > room) { n++; used = w } else used += (used > 0 ? space : 0) + w
    }
    return n
  }

  /** An hour, four hours, and a 30-day wait carried over a restart. */
  const long = [3600 * 1000, (4 * 3600 - 1) * 1000, (30 * 24 * 3600 - 1) * 1000]

  it('at the Usage floor a wait under ten minutes fits beside "Usage"; one of an hour or more does not, so the header row grows with it', () => {
    // Label, bar and figure at their floors: 44 + 161 + 68 and two gaps.
    expect(titleRoom).toBe(293)
    for (const ms of [1_000, 5 * 60_000, (10 * 60 - 1) * 1000]) {
      expect(font.missing(wait(ms))).toEqual([])
      expect(usageWord + font.width(wait(ms), 11, true), wait(ms)).toBeLessThanOrEqual(titleRoom - 2)
      expect(lines(wait(ms), titleRoom - usageWord), wait(ms)).toBe(1)
    }
    for (const ms of long) {
      expect(font.missing(wait(ms))).toEqual([])
      expect(usageWord + font.width(wait(ms), 11, true), wait(ms)).toBeGreaterThan(titleRoom + 2)
    }
  })

  it('wraps to two lines there, never three; a wait of ten minutes to an hour is never more than two lines either', () => {
    for (const ms of long) expect(lines(wait(ms), titleRoom - usageWord), wait(ms)).toBe(2)
    for (const ms of [10 * 60_000, (3600 - 1) * 1000]) expect(lines(wait(ms), titleRoom - usageWord), wait(ms)).toBeLessThanOrEqual(2)
  })
})

describe("the per-model caption over a bar, measured in the page's font (planning #518)", () => {
  /** The caption sits in the bar's track, which is tracks.bar wide at the
   *  Usage floor; its name (11 px, tabular figures, as the line draws it)
   *  gives way, its figure (" 92% used", never cut) does not. */
  const room = tracks.bar
  const name = (label: string) => font.width(label, 11, true)
  const figure = (used: number, approx: boolean) => font.width(` ${usedText(used, approx)}`, 11, true)
  /** What Claude readings name a per-model window (usage-types: "Fable",
   *  "Sonnet"; Opus on the plans that have it), and Codex's longest, a limit
   *  name and its window ("<name> Weekly"). */
  const claude = ['Fable', 'Opus', 'Sonnet']
  const codex = 'GPT-5.3-Codex-Spark Weekly'
  // The words carry no date, time or number format of the reader's: the same
  // widths in both English clocks (a locale that formatted the figure would
  // move them).
  for (const locale of ['en-US', 'en-GB']) {
    it(`at the Usage floor every name Claude carries fits whole beside every figure it can show, in ${locale}`, () => {
      inLocale(locale, () => {
        for (const label of [...claude, codex]) expect(font.missing(label), label).toEqual([])
        expect(font.missing(usedText(100, true))).toEqual([])
        // The bar's floor, with the room the Resets column gave up (planning #518).
        expect(room).toBe(161)
        // 90% to 100%, read or an estimate ("~100% used", the widest), with
        // 2 px over for kerning. Measured 4 Dec 2026: "Sonnet ~100% used"
        // is 107.36 px.
        for (const label of claude) {
          for (let used = 90; used <= 100; used++) {
            for (const approx of [false, true]) {
              expect(name(label) + figure(used, approx), `${label} ${usedText(used, approx)}`).toBeLessThanOrEqual(room - 2)
            }
          }
        }
      })
    })

    it(`what is cut there is Codex's long name, never its figure, in ${locale}`, () => {
      inLocale(locale, () => {
        // The phrase is whole in the tooltip when it is cut (UsageCell's
        // data-cut, accounts-usage-cell.test.tsx); this holds what the
        // floor leaves the name. Measured 4 Dec 2026: 222.82 px with "92%
        // used", against 161.
        const over = (label: string, used: number, approx: boolean) => name(label) + figure(used, approx) - room
        expect(over(codex, 92, false)).toBeGreaterThan(0)
        // Beside the widest figure the name still has 20 px or more.
        expect(room - figure(100, true)).toBeGreaterThanOrEqual(20)
      })
    })
  }
})
