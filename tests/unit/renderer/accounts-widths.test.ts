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
//  - every value the Resets column can show (when a window resets, that it
//    reset, when a used-up window is back), in a 12- and a 24-hour English
//    clock, on every day it can name (today, tomorrow, a date in each month),
//    fits RESETS_PX whole, as does its heading;
//  - the header's wait does not fit on one line beside "Usage" in the tracks
//    before Resets at the Usage floor, so the header row must be able to
//    grow with it; and it wraps to two lines there, never three.
//  - the caption that names a per-model window at 90% or more over a closed
//    line's bar ("Opus 92% used", in the bar's own track, so it never takes a
//    reset's place): its figure is whole beside the name at the Usage floor,
//    the names Claude readings carry fit with every figure but a used-up
//    Sonnet's, and what is cut there is the name, whole in the tooltip.
// A longer phrase, a narrower track or another font in the app makes this
// fail. Kerning is not applied: the budgets below keep more than a pixel or
// two of room.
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

/** Every Resets value the column can show in `locale`: for each month, each
 *  hour (at :59, its widest minutes), when a window resets today, tomorrow
 *  and on a date; when a used-up one is back on each; and when one reset,
 *  earlier today and on an earlier date. */
function resetValues(locale: string): string[] {
  return inLocale(locale, () => {
    const out: string[] = []
    for (let month = 0; month < 12; month++) {
      for (let hour = 0; hour < 24; hour++) {
        const at = (day: number) => new Date(2026, month, day, hour, 59).getTime()
        const morning = new Date(2026, month, 20, 0, 1).getTime()
        const lateNight = new Date(2026, month, 20, 23, 59, 59).getTime()
        for (const resets of [at(20), at(21), at(27)]) {
          if (resets <= morning) continue
          out.push(resetText(bucket(resets), morning, false))
          out.push(resetText(bucket(resets, 100), morning, true))
        }
        // Past: earlier today (at 23:59:59 every hour of the day is past), and a day before.
        out.push(resetText(bucket(at(20)), lateNight + 1, false))
        out.push(resetText(bucket(at(13)), lateNight, false))
      }
    }
    return out
  })
}

describe('the Resets column, measured in the page\'s font (planning #518)', () => {
  it('the meters\' four tracks at their floors are the Usage column\'s floor', () => {
    expect(tracks.label + tracks.bar + tracks.figure + tracks.resets + 3 * tracks.gap).toBe(USAGE_FLOOR_PX)
    expect(tracks.resets).toBe(RESETS_PX)
  })

  for (const locale of ['en-US', 'en-GB']) {
    it(`every value it can show fits RESETS_PX whole, in ${locale}'s clock and dates`, () => {
      const values = resetValues(locale)
      // Each kind of value is there, so the measure cannot pass on an empty list.
      // A date is "27 Dec" or "Dec 27", as the locale orders it.
      const day = String.raw`(\d{1,2} [A-Z][a-z]+|[A-Z][a-z]+ \d{1,2})`
      for (const kind of [/^Today /, /^Tomorrow /, new RegExp(`^${day} \\d`), /^back today /, /^back tomorrow /, new RegExp(`^back ${day} \\d`), /^reset today /, new RegExp(`^reset ${day} \\d`)]) {
        expect(values.some((v) => kind.test(v)), String(kind)).toBe(true)
      }
      let widest = { text: '', px: 0 }
      for (const v of values) {
        expect(font.missing(v), v).toEqual([])
        // The column's 12 px, tabular figures (UsageCell's reset span).
        const px = font.width(v, 12, true)
        if (px > widest.px) widest = { text: v, px }
      }
      expect(widest.px, `"${widest.text}" is ${widest.px.toFixed(1)} px`).toBeLessThanOrEqual(RESETS_PX - 2)
    })
  }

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

  it('does not fit beside "Usage" at the Usage floor, so the header row grows with it', () => {
    expect(titleRoom).toBe(228)
    for (const ms of [5 * 60_000, (4 * 3600 - 1) * 1000]) {
      expect(font.missing(wait(ms))).toEqual([])
      expect(usageWord + font.width(wait(ms), 11, true)).toBeGreaterThan(titleRoom)
    }
  })

  it('wraps to two lines there, never three (four hours, and a 30-day wait carried over a restart)', () => {
    for (const ms of [(4 * 3600 - 1) * 1000, (30 * 24 * 3600 - 1) * 1000]) {
      expect(lines(wait(ms), titleRoom - usageWord), wait(ms)).toBe(2)
    }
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
    it(`at the Usage floor the figure is whole beside the name, and the names Claude carries fit, in ${locale}`, () => {
      inLocale(locale, () => {
        for (const label of [...claude, codex]) expect(font.missing(label), label).toEqual([])
        expect(font.missing(usedText(100, true))).toEqual([])
        // The widest figure, an estimate used up, leaves the name room for letters.
        expect(figure(100, true), 'the widest figure').toBeLessThanOrEqual(room - 20)
        // Every name fits whole beside a two-digit figure ("92% used"), with a pixel or two over for kerning.
        for (const label of claude) {
          for (const used of [90, 92, 99]) expect(name(label) + figure(used, false), `${label} ${used}%`).toBeLessThanOrEqual(room - 2)
        }
        // And beside "100% used" for Fable and Opus; an estimate's "~99% used" is as wide.
        for (const label of ['Fable', 'Opus']) {
          expect(name(label) + figure(100, false), `${label} 100%`).toBeLessThanOrEqual(room - 2)
          expect(name(label) + figure(99, true), `${label} ~99%`).toBeLessThanOrEqual(room - 2)
        }
      })
    })

    it(`what is cut there is the name, never the figure: a used-up Sonnet by a few px, Codex's long name by most of it, in ${locale}`, () => {
      inLocale(locale, () => {
        // The phrase is whole in the tooltip when it is cut (UsageCell's
        // data-cut, accounts-usage-cell.test.tsx); this holds what the
        // floor leaves the name.
        const over = (label: string, used: number, approx: boolean) => name(label) + figure(used, approx) - room
        expect(over('Sonnet', 100, false)).toBeGreaterThan(0)
        expect(over('Sonnet', 100, false)).toBeLessThan(8)
        expect(over(codex, 92, false)).toBeGreaterThan(100)
        // Beside the widest figure the name still has 20 px or more.
        expect(room - figure(100, true)).toBeGreaterThanOrEqual(20)
      })
    })
  }
})
