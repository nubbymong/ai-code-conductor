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
//    ahead, every hour to 99 days ahead and every day to 999 days ago, fits
//    RESETS_PX whole, as does its heading; its words are the same in every
//    locale (the exact day and time is its tooltip, which has no track);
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

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const NOW = new Date(2026, 11, 3, 14, 18, 0).getTime()

/** Every Resets value the column can show in `locale`, counted from NOW:
 *  for every minute of the week ahead (half a minute in, so each whole
 *  minute is counted once) and every hour from then to 99 days ahead, when
 *  a window resets and when a used-up one is back; then, when one reset,
 *  for every minute of the hour before, every hour of the day before and
 *  every day to 999 days before. */
function resetValues(locale: string): string[] {
  return inLocale(locale, () => {
    const out: string[] = []
    const ahead = (ms: number) => {
      out.push(resetText(bucket(NOW + ms), NOW, false))
      out.push(resetText(bucket(NOW + ms, 100), NOW, true))
    }
    for (let m = 0; m < 7 * 24 * 60; m++) ahead(m * MIN + 30_000)
    for (let h = 7 * 24; h < 100 * 24; h++) ahead(h * HOUR + 30_000)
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

  it('every value it can show fits RESETS_PX whole, and its words are the same in every locale', () => {
    const values = resetValues('en-US')
    // No date, time or number format of the reader's: the same words in another clock.
    expect(resetValues('en-GB')).toEqual(values)
    // Each kind of value is there, so the measure cannot pass on an empty list.
    for (const kind of [/^in \d+m$/, /^in \d+h \d+m$/, /^in \d+h$/, /^in \d+d \d+h$/, /^in \d+d$/, /^back in \d+m$/, /^back in \d+h \d+m$/, /^back in \d+d \d+h$/, /^reset just now$/, /^reset \d+m ago$/, /^reset \d+h ago$/, /^reset \d+d ago$/]) {
      expect(values.some((v) => kind.test(v)), String(kind)).toBe(true)
    }
    // And nothing else (no empty value, no "0m").
    for (const v of values) expect(v).toMatch(/^((back )?in [1-9]\d*[dhm]( \d+[hm])?|reset (just now|[1-9]\d*[dhm] ago))$/)
    let widest = { text: '', px: 0 }
    for (const v of values) {
      expect(font.missing(v), v).toEqual([])
      // The column's 12 px, tabular figures (UsageCell's reset span).
      const px = font.width(v, 12, true)
      if (px > widest.px) widest = { text: v, px }
    }
    expect(widest.px, `"${widest.text}" is ${widest.px.toFixed(1)} px`).toBeLessThanOrEqual(RESETS_PX - 2)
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
