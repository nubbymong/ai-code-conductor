// The Accounts page's width budget (2.1.3-beta.33 lane V2, the approved
// "Accounts page" mockup v2, canvas ba7f756cc922d4c5915f4098: one card
// width, CARD_WIDTH_PX; first beta.32's mockup v1;
// first the Resets column), measured in the font the page
// draws in.
//
// jsdom lays nothing out, and the e2e spec (tests/e2e/accounts-page.spec.ts)
// measures the real cards but not every figure a card can show. This
// measures them from the app's own Inter (src/renderer/assets/fonts), by its
// advance widths with its tabular figures (tests/helpers/font-advance.ts),
// against the layout constants:
//  - a card's figures row, read back from CARD_TRACKS, in the card's one
//    width: the week's part (the pie, the widest figure and the 5h mark)
//    fits its floor, so Resets starts at one place on every card; the words
//    in place of a figure fit it too; the widest reset and the sign-in fit
//    beside it;
//  - a card's head row (2.1.3-beta.40: its harness pill names its assistant):
//    the named pill, the colour chip, the widest role, a "10 sessions" pill
//    and the head's gaps leave the name room, read from the stylesheet's own
//    rules for the pill: at least 88 px without a throwaway's mark, and,
//    with the widest mark ("7d left", "Free plan") and its gap too, the
//    floor the name keeps at the worst stack (a few letters, the whole name
//    on its hover);
//  - two columns of cards, the list's padding, its scrollbar and the open
//    bar are CARD_TWO_COLUMNS_PAGE_PX, the page width the grid splits at;
//  - the card's height is its two rows, their gap, its padding and border;
//  - the right bar's row labels in their track (FORM_LABEL_TRACK), whole (a
//    label is cut rather than wrapped, so a long one would lose its end);
//  - the right bar's window rows (WINDOW_COLS, the mockup's `.win`): its
//    label track is the form's, the pie and every "N%" fit the middle track
//    of the bar, and every hours-to-reset a weekly window can show (one big
//    number to 168, and "h") fits the hours track, whole with 2 px to spare.
// A window's label is the track that gives way: Codex's long per-model
// names are cut there, never the figure.
// A longer phrase, a narrower track or another font makes this fail.
//
// PURE: the page's real formatters and constants, and the font file.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fontWidths } from '../../helpers/font-advance'
import { usedText } from '../../../src/renderer/components/accounts/UsageCell'
import { throwawayMark } from '../../../src/renderer/components/accounts/dashboard'
import {
  BAR_WIDTH_PX, CARD_GAP_PX, CARD_GRID, CARD_HEIGHT_PX, CARD_TRACKS, CARD_TRACK_GAP_PX, CARD_TWO_COLUMNS_PAGE_PX, CARD_WEEK_MIN_PX, CARD_WIDTH_PX,
  FORM_LABEL_TRACK, LIST_PAD_PX, LIST_SCROLLBAR_PX, PIE_PX, THROWAWAY_SHOWN_DAYS, WINDOW_COLS,
} from '../../../src/renderer/components/accounts/layout'
import { CARD_RESETS, CARD_ROLE_WORDS, CARD_SIGN_IN, CARD_SIGN_IN_NOW, DROPS_TO_FREE, FIVE_HOUR_MARK, HOURS_UNIT, MACHINES, NO_READING_SINCE_RESET, REFRESH, USED_PERCENT, sessionsWord } from '../../../src/renderer/components/accounts/words'
import { DOT_SIZE } from '../../../src/renderer/components/usage-dots'
import { RIGHT_BAR_WIDTH } from '../../../src/renderer/components/RightBar'
import { harnessName } from '../../../src/renderer/components/sidebar/Badges'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const INTER = path.resolve(__dirname, '../../../src/renderer/assets/fonts/Inter[wght].woff2')
const font = fontWidths(INTER)

/** WINDOW_COLS read back: the label's track, the hours'. */
const tracks = (() => {
  const m = /^grid-cols-\[(\d+)px_minmax\(0,1fr\)_(\d+)px\]$/.exec(WINDOW_COLS)
  if (!m) throw new Error(`WINDOW_COLS has a shape this test does not read: ${WINDOW_COLS}`)
  const [label, hours] = m.slice(1).map(Number)
  return { label, hours }
})()

/** CARD_TRACKS read back: the week's floor, and the gap between tracks. */
const card = (() => {
  const m = /^grid-cols-\[minmax\((\d+)px,max-content\)_max-content_minmax\(0,1fr\)\] gap-x-3\.5$/.exec(CARD_TRACKS)
  if (!m) throw new Error(`CARD_TRACKS has a shape this test does not read: ${CARD_TRACKS}`)
  return { weekMin: Number(m[1]), gap: 14 }
})()

const FIGURES = Array.from({ length: 101 }, (_, n) => n).flatMap((n) => [usedText(n, false), usedText(n, true)])
/** gap-2 between the pie and its figure, and between the figure and the 5h
 *  mark; gap-1.5 between "Resets" and its number, and between "Sign-in"
 *  and its dot; the 3 px before a unit; 1 px before a card's "%". */
const PIE_GAP = 8
const LABEL_GAP = 6
const UNIT_GAP = 3
const PERCENT_GAP = 1

/** The 5h mark: "5h" in 10 px bold, 6 px each side. */
const FIVE_MARK_WIDTH = font.width(FIVE_HOUR_MARK, 10, true, 700) + 12
/** A card's week: the pie, the big number and "%"; with the 5h mark after
 *  it, which shows only while the week is under 100 (so "~99%" is the
 *  widest share beside it, the mockup's own measure). */
function weekWidth(mark: boolean): number {
  let widest = 0
  for (let n = 0; n <= (mark ? 99 : 100); n++) for (const approx of [false, true]) widest = Math.max(widest, font.width(`${approx ? '~' : ''}${n}`, 18, true, 600))
  return PIE_PX + PIE_GAP + widest + PERCENT_GAP + font.width(USED_PERCENT, 11, false, 400) + (mark ? PIE_GAP + FIVE_MARK_WIDTH : 0)
}
/** The words a card shows in place of a figure, after its grey pie. */
const INSTEAD = ['No reading', 'Signed out', 'Off', 'No limits', 'Waiting', 'Unavailable', 'No session', 'Per token', 'Inactive']
function insteadWidth(): number {
  return Math.max(...INSTEAD.map((v) => PIE_PX + PIE_GAP + font.width(v, 12, false, 400)))
}
/** The age a window past its reset shows where the hours sit (F2: the age
 *  of its last reading, "23h ago"). */
const AGE_WIDTH = Math.max(...['59m ago', '23h ago', '99d ago', 'just now'].map((a) => font.width(a, 11, false, 400)))
/** A card's reset: "Resets", the hours (one big number, up to three
 *  figures: a weekly window's 168, a longer window's more) and "h"; or, once
 *  passed, the age of the last reading. */
function resetWidth(): number {
  let widest = 0
  for (let h = 1; h <= 999; h++) widest = Math.max(widest, font.width(String(h), 18, true, 600))
  const hours = font.width(CARD_RESETS, 11, false, 400) + LABEL_GAP + widest + UNIT_GAP + font.width(HOURS_UNIT, 11, false, 400)
  return Math.max(hours, AGE_WIDTH)
}
/** "Sign-in" and its dot, or the "sign in" button (10 px bold, 8 px each side). */
const SIGN_IN_WIDTH = Math.max(font.width(CARD_SIGN_IN, 11, false, 400) + LABEL_GAP + DOT_SIZE, font.width(CARD_SIGN_IN_NOW, 10, false, 700) + 16)

/** A card's content: its one width, less a 1 px border and 16 px of padding
 *  each side. */
const CONTENT = CARD_WIDTH_PX - 2 - 2 * 16

describe('a card\'s figures row, in the card\'s one width', () => {
  it('its words are all in the font', () => {
    for (const t of [CARD_RESETS, CARD_SIGN_IN, HOURS_UNIT, USED_PERCENT, FIVE_HOUR_MARK, '~', ...INSTEAD]) expect(font.missing(t), t).toEqual([])
    for (const v of FIGURES) expect(font.missing(v), v).toEqual([])
  })

  it('the week\'s floor holds the widest week with the 5h mark, and the words in place of a figure, so Resets starts at one place on every card', () => {
    expect(card.weekMin).toBe(CARD_WEEK_MIN_PX)
    expect(card.gap).toBe(CARD_TRACK_GAP_PX)
    for (const mark of [false, true]) expect(weekWidth(mark) + 2, `week ${weekWidth(mark).toFixed(1)} px (mark ${mark}) in ${card.weekMin}`).toBeLessThanOrEqual(card.weekMin)
    expect(insteadWidth() + 2, `instead ${insteadWidth().toFixed(1)} px in ${card.weekMin}`).toBeLessThanOrEqual(card.weekMin)
  })

  it('the week, the widest reset and the sign-in fit the card side by side', () => {
    const need = card.weekMin + resetWidth() + SIGN_IN_WIDTH + 2 * card.gap + 2
    expect(need, `need ${need.toFixed(1)} px of ${CONTENT}`).toBeLessThanOrEqual(CONTENT)
  })

  it('No reading since reset: the grey pie and the words, the age, and the Refresh pill with its dot fit the card side by side', () => {
    for (const t of [NO_READING_SINCE_RESET, REFRESH]) expect(font.missing(t), t).toEqual([])
    const words = PIE_PX + PIE_GAP + font.width(NO_READING_SINCE_RESET, 12, false, 400)
    const refresh = font.width(REFRESH, 10, false, 700) + 16 + LABEL_GAP + DOT_SIZE
    const need = Math.max(card.weekMin, words) + AGE_WIDTH + Math.max(refresh, SIGN_IN_WIDTH) + 2 * card.gap + 2
    expect(need, `need ${need.toFixed(1)} px of ${CONTENT}`).toBeLessThanOrEqual(CONTENT)
  })

  it('every card is its two rows, their gap, its padding and its border tall', () => {
    expect(CARD_HEIGHT_PX).toBe(20 + 10 + 30 + 2 * 14 + 2)
  })
})

describe('a card\'s head row, with its harness pill naming its assistant', () => {
  const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
  const rule = (sel: string): string => {
    const at = CSS.indexOf(`\n${sel} {`)
    if (at < 0) throw new Error(`no rule "${sel}"`)
    return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
  }
  const px = (block: string, prop: string): number[] => {
    const m = new RegExp(`(?:^|[\\s;])${prop}:\\s*([^;]+);`).exec(block)
    if (!m) throw new Error(`no ${prop} in "${block.trim()}"`)
    return m[1].trim().split(/\s+/).map((v) => Number.parseFloat(v))
  }
  /** The pill's width, from its own rules: the padding, the logo, the gap and
   *  the word at its size, weight and letter spacing. */
  function pillWidth(word: string): number {
    const named = rule('.hpill--named')
    const [, right, , left] = px(named, 'padding')
    const [gap] = px(named, 'gap')
    const [logo] = px(rule('.hpill--named .hpill-logo svg'), 'width')
    const type = rule('.hpill-name')
    const [size] = px(type, 'font-size')
    const [weight] = px(type, 'font-weight')
    const spacing = /letter-spacing:\s*(-?[\d.]+)em/.exec(type)
    const tracking = spacing ? Number(spacing[1]) * size * word.length : 0
    return left + logo + gap + font.width(word, size, false, weight) + tracking + right
  }
  const CHIP = 8
  const GAP = 8
  /** Every word a throwaway's mark can say (the head row's own, from the
   *  function the card draws it with): "Free plan", "Last day", then each day left. */
  const markWords = Array.from({ length: THROWAWAY_SHOWN_DAYS + 2 }, (_, d) => {
    const until = new Date(Date.UTC(2026, 11, 16 + d)).toISOString().slice(0, 10)
    return throwawayMark({ throwaway: true, throwawayUntil: until }, '2026-12-17')!.text
  })
  /** The room the name keeps: the card's content, less the pill, the chip, the
   *  widest role, the widest sessions pill and the head's five gaps; with
   *  `mark`, the widest throwaway mark (11 px, tabular) and its gap too. */
  function nameRoom(mark = false): number {
    const widestPill = Math.max(...PROVIDER_IDS.map((id) => pillWidth(harnessName(id))))
    const role = Math.max(...CARD_ROLE_WORDS.map((w) => font.width(w, 12, false, 400)))
    const sessions = font.width(sessionsWord(10), 10, true, 600) + 16
    const widestMark = mark ? Math.max(...markWords.map((w) => font.width(w, 11, true, 400))) + GAP : 0
    return CONTENT - widestPill - CHIP - role - sessions - widestMark - 5 * GAP
  }

  it('its words are all in the font', () => {
    for (const id of PROVIDER_IDS) expect(font.missing(harnessName(id)), harnessName(id)).toEqual([])
    for (const w of CARD_ROLE_WORDS) expect(font.missing(w), w).toEqual([])
    expect(font.missing(sessionsWord(10))).toEqual([])
    for (const w of markWords) expect(font.missing(w), w).toEqual([])
  })

  it('the throwaway\'s mark words are the ones the card can draw: "Free plan", "Last day", then each day left to the shown limit', () => {
    expect(markWords).toHaveLength(THROWAWAY_SHOWN_DAYS + 2)
    expect(markWords.slice(0, 2)).toEqual(['Free plan', 'Last day'])
    expect(new Set(markWords).size).toBe(markWords.length)
    expect(markWords[THROWAWAY_SHOWN_DAYS + 1]).toBe(`${THROWAWAY_SHOWN_DAYS}d left`)
    // "Last day" takes no more than the room of the widest day count beside the name.
    expect(font.width('Last day', 11, true, 400)).toBeLessThanOrEqual(Math.max(...markWords.filter((w) => w !== 'Last day').map((w) => font.width(w, 11, true, 400))))
  })

  it('the named pill is wider than the mark, and, on a card with no throwaway mark, the name keeps at least 88 px beside the widest of everything else', () => {
    for (const id of PROVIDER_IDS) expect(pillWidth(harnessName(id)), id).toBeGreaterThan(18)
    const room = nameRoom()
    expect(room, `the name keeps ${room.toFixed(1)} px of ${CONTENT}`).toBeGreaterThanOrEqual(88)
  })

  it('a throwaway in its last week, with the widest role and sessions pill, is the worst stack: the name keeps at least 30 px (a few letters, and its hover); 88 px is not the claim there', () => {
    const room = nameRoom(true)
    expect(room, `the name keeps ${room.toFixed(1)} px of ${CONTENT} with the mark`).toBeGreaterThanOrEqual(30)
    // The old claim does not hold there, and this says so: it is a stack the
    // head row can draw, and the lane's floor is the one above.
    expect(room).toBeLessThan(88)
  })
})

describe('the columns: one card width, two columns only where the page holds them beside the open bar', () => {
  it('the split is two cards, their gap, the list\'s padding and scrollbar, and the bar', () => {
    expect(BAR_WIDTH_PX).toBe(RIGHT_BAR_WIDTH)
    expect(CARD_TWO_COLUMNS_PAGE_PX).toBe(2 * CARD_WIDTH_PX + CARD_GAP_PX + 2 * LIST_PAD_PX + LIST_SCROLLBAR_PX + BAR_WIDTH_PX)
    expect(CARD_TWO_COLUMNS_PAGE_PX).toBe(1136)
  })

  it('the grid names those numbers: one fixed column, two from the split, left aligned, never stretched', () => {
    const m = /^grid grid-cols-\[(\d+)px\] gap-\[(\d+)px\] justify-start @min-\[(\d+)px\]\/apage:grid-cols-\[repeat\(2,(\d+)px\)\]$/.exec(CARD_GRID)
    if (!m) throw new Error(`CARD_GRID has a shape this test does not read: ${CARD_GRID}`)
    const [one, gap, split, two] = m.slice(1).map(Number)
    expect({ one, gap, split, two }).toEqual({ one: CARD_WIDTH_PX, gap: CARD_GAP_PX, split: CARD_TWO_COLUMNS_PAGE_PX, two: CARD_WIDTH_PX })
  })
})

describe('the right bar\'s row labels', () => {
  it('each fits the label track whole', () => {
    const m = /^grid-cols-\[(\d+)px_minmax\(0,1fr\)\]$/.exec(FORM_LABEL_TRACK)
    if (!m) throw new Error(`FORM_LABEL_TRACK has a shape this test does not read: ${FORM_LABEL_TRACK}`)
    const track = Number(m[1])
    for (const label of ['Name', 'Email', 'Plan', 'Roles', 'Active', 'Links', 'Linked with', 'Reviews', 'Organisation', MACHINES, 'Credits', 'Rate limited', 'Sign-in', 'Claude Code', 'claude.ai', 'chatgpt.com', 'Provider', 'Colour', DROPS_TO_FREE]) {
      expect(font.missing(label), label).toEqual([])
      expect(font.width(label, 11, false, 400), `${label} in ${track} px`).toBeLessThanOrEqual(track)
    }
  })
})

describe('the right bar\'s window rows', () => {
  it('a window\'s label track is the form\'s, so the pie starts where the bar\'s other values start', () => {
    const m = /^grid-cols-\[(\d+)px_minmax\(0,1fr\)\]$/.exec(FORM_LABEL_TRACK)
    expect(Number(m![1])).toBe(tracks.label)
  })

  it('the pie and every "N%" fit the middle track: the bar, less its padding, the label, the hours and two gaps', () => {
    let widest = 0
    for (let n = 0; n <= 100; n++) for (const approx of [false, true]) widest = Math.max(widest, font.width(`${approx ? '~' : ''}${n}`, 15, true, 500))
    const need = PIE_PX + PIE_GAP + widest + PERCENT_GAP + font.width(USED_PERCENT, 11, false, 400)
    const middle = RIGHT_BAR_WIDTH - 1 - 2 * 16 - tracks.label - tracks.hours - 2 * 12
    expect(need + 2, `need ${need.toFixed(1)} px of ${middle}`).toBeLessThanOrEqual(middle)
  })

  it('every hours-to-reset of a weekly window fits the hours track: one big number and "h"', () => {
    let widest = 0
    for (let h = 1; h <= 168; h++) widest = Math.max(widest, font.width(String(h), 15, true, 500) + font.width('h', 11, false, 400))
    expect(widest + 2, `widest ${widest.toFixed(1)} px`).toBeLessThanOrEqual(tracks.hours)
  })
})
