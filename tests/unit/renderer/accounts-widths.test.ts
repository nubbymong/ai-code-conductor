// The Accounts page's width budget (2.1.3-beta.32, nubbymong/aicc_planning
// #534, the approved "Accounts page" mockup v1: cards, two to a row; first
// planning #518's Resets column), measured in the font the page draws in.
//
// jsdom lays nothing out, and the e2e spec (tests/e2e/accounts-page.spec.ts)
// measures the real cards but not every figure a card can show. This
// measures them from the app's own Inter (src/renderer/assets/fonts), by its
// advance widths with its tabular figures (tests/helpers/font-advance.ts),
// against the layout constants:
//  - a card's figures row, read back from CARD_TRACKS, at the narrowest list
//    of each band: in the tight band (CARD_TWO_COLUMNS_MIN_PX up to
//    CARD_TIGHT_MAX_PX, no spark) the widest figure, the widest reset and
//    the sign-in fit the card side by side (this is why the row splits at
//    550, not the mockup's 500); from CARD_TIGHT_MAX_PX the reset fits its
//    fixed track, and the figure, or the words in place of one, the room
//    its track gets, with its " used" from CARD_FIGURE_WORD_MIN_PX;
//  - the card's height is its two rows, their gap, its padding and border;
//  - the right bar's row labels in their track (FORM_LABEL_TRACK), whole (a
//    label is cut rather than wrapped, so a long one would lose its end);
//  - the right bar's window rows (WINDOW_COLS, the mockup's `.win`): the
//    one-rail mark and every "N% used" in the middle track (WINDOW_USED_COLS),
//    and every hours-to-reset a weekly window can show (one big number to
//    168, and "h") in the hours track, whole with 2 px to spare.
// Review F2 (lane L7 fix round): a card's figure starts with the usage mark
// (METER_MIN_PX at its tightest) in place of beta.31's dot, and a sign-in
// that has ended is a "sign in" button in place of the word and its dot. A window's label is the track that gives way: Codex's long
//    per-model names are cut there, never the figure.
// A longer phrase, a narrower track or another font makes this fail.
//
// PURE: the page's real formatters and constants, and the font file.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { fontWidths } from '../../helpers/font-advance'
import { usedText } from '../../../src/renderer/components/accounts/UsageCell'
import {
  CARD_FIGURE_WORD_MIN_PX, CARD_GAP_PX, CARD_HEIGHT_PX, CARD_HEIGHT_TIGHT_PX, CARD_TIGHT_MAX_PX, CARD_TRACKS, CARD_TWO_COLUMNS_MIN_PX,
  FORM_LABEL_TRACK, METER_MIN_PX, WINDOW_COLS, WINDOW_USED_COLS,
} from '../../../src/renderer/components/accounts/layout'
import { CARD_RESETS, CARD_SIGN_IN, CARD_SIGN_IN_NOW, DROPS_TO_FREE, HOURS_UNIT, MACHINES, USED_UNIT, resetAgo } from '../../../src/renderer/components/accounts/words'
import { DOT_SIZE } from '../../../src/renderer/components/usage-dots'

const INTER = path.resolve(__dirname, '../../../src/renderer/assets/fonts/Inter[wght].woff2')
const font = fontWidths(INTER)

/** WINDOW_COLS read back: the label's floor, the mark and figure, the
 *  hours; WINDOW_USED_COLS: the mark's own track inside the middle one. */
const tracks = (() => {
  const m = /^grid-cols-\[minmax\(0,1fr\)_(\d+)px_(\d+)px\]$/.exec(WINDOW_COLS)
  if (!m) throw new Error(`WINDOW_COLS has a shape this test does not read: ${WINDOW_COLS}`)
  const u = /^grid-cols-\[(\d+)px_minmax\(0,1fr\)\]$/.exec(WINDOW_USED_COLS)
  if (!u) throw new Error(`WINDOW_USED_COLS has a shape this test does not read: ${WINDOW_USED_COLS}`)
  const [used, hours] = m.slice(1).map(Number)
  return { used, hours, meter: Number(u[1]) }
})()

/** CARD_TRACKS read back: the figure's floor and ceiling and the reset's
 *  fixed track from CARD_TIGHT_MAX_PX up; the tight band's three tracks. */
const card = (() => {
  const m = /^grid-cols-\[minmax\((\d+)px,(\d+)px\)_(\d+)px_minmax\(0,1fr\)_max-content\] @min-\[(\d+)px\]\/accts:@max-\[(\d+)px\]\/accts:grid-cols-\[minmax\(0,max-content\)_max-content_minmax\(0,1fr\)\]$/.exec(CARD_TRACKS)
  if (!m) throw new Error(`CARD_TRACKS has a shape this test does not read: ${CARD_TRACKS}`)
  const [figureMin, figureMax, reset, tightFrom, tightTo] = m.slice(1).map(Number)
  return { figureMin, figureMax, reset, tightFrom, tightTo }
})()

const FIGURES = Array.from({ length: 101 }, (_, n) => n).flatMap((n) => [usedText(n, false), usedText(n, true)])
/** gap-2 between a dot and its words; the card's 10 px between tracks; gap-1.5
 *  between "Resets" and its number, and between "Sign-in" and its dot; the
 *  3 px before a unit. */
const DOT_GAP = 8
const TRACK_GAP = 10
const LABEL_GAP = 6
const UNIT_GAP = 3

/** A card's figure: the usage mark at its narrowest, the big number, "%",
 *  and " used" when shown. */
function figureWidth(word: boolean): number {
  let widest = 0
  for (let n = 0; n <= 100; n++) for (const approx of [false, true]) widest = Math.max(widest, font.width(`${approx ? '~' : ''}${n}`, 18, true, 600))
  return METER_MIN_PX + DOT_GAP + widest + UNIT_GAP + font.width(word ? '% used' : '%', 11, false, 400)
}
/** The words a card shows in place of a figure, after its hollow dot. */
const INSTEAD = ['No reading', 'Signed out', 'Off', 'No limits', 'Waiting', 'Unavailable', 'No session', 'Per token']
function insteadWidth(): number {
  return Math.max(...INSTEAD.map((v) => DOT_SIZE + DOT_GAP + font.width(v, 12, false, 400)), font.width('Inactive', 12, false, 400))
}
/** A card's reset: "Resets", the hours (one big number, up to three
 *  figures: a weekly window's 168, a longer window's more) and "h"; or, once
 *  passed, "Reset 23h ago". */
function resetWidth(): number {
  let widest = 0
  for (let h = 1; h <= 999; h++) widest = Math.max(widest, font.width(String(h), 18, true, 600))
  const hours = font.width(CARD_RESETS, 11, false, 400) + LABEL_GAP + widest + UNIT_GAP + font.width(HOURS_UNIT, 11, false, 400)
  const past = Math.max(...['59m ago', '23h ago', '99d ago', 'just now'].map((a) => font.width(resetAgo(a), 11, false, 400)))
  return Math.max(hours, past)
}
/** "Sign-in" and its dot, or the "sign in" button (10 px bold, 8 px each side). */
const SIGN_IN_WIDTH = Math.max(font.width(CARD_SIGN_IN, 11, false, 400) + LABEL_GAP + DOT_SIZE, font.width(CARD_SIGN_IN_NOW, 10, false, 700) + 16)

/** A card's content width on a list `list` px wide: two to a row, a 1 px
 *  border and its padding each side (14 px in the tight band, else 16). */
function contentWidth(list: number): number {
  if (list < CARD_TWO_COLUMNS_MIN_PX) return list - 2 - 2 * 16
  const pad = list < CARD_TIGHT_MAX_PX ? 14 : 16
  return (list - CARD_GAP_PX) / 2 - 2 - 2 * pad
}

describe('a card\'s figures row', () => {
  it('its tracks are the bands the layout names', () => {
    expect(card.tightFrom).toBe(CARD_TWO_COLUMNS_MIN_PX)
    expect(card.tightTo).toBe(CARD_TIGHT_MAX_PX)
    for (const t of [CARD_RESETS, CARD_SIGN_IN, HOURS_UNIT, '% used', '~', ...INSTEAD]) expect(font.missing(t), t).toEqual([])
    for (const v of FIGURES) expect(font.missing(v), v).toEqual([])
  })

  it('in the tight band, the widest figure with the widest reset, or the widest words in place of a figure, and the sign-in fit the narrowest two-column card', () => {
    // A card with no figure keeps its empty reset cell, so both gaps.
    const need = Math.max(figureWidth(false) + resetWidth(), insteadWidth()) + SIGN_IN_WIDTH + 2 * TRACK_GAP + 2
    expect(need, `need ${need.toFixed(1)} px of ${contentWidth(CARD_TWO_COLUMNS_MIN_PX).toFixed(1)}`).toBeLessThanOrEqual(contentWidth(CARD_TWO_COLUMNS_MIN_PX))
  })

  it('from the tight band up, the reset fits its fixed track', () => {
    expect(resetWidth() + 2, `reset ${resetWidth().toFixed(1)} px`).toBeLessThanOrEqual(card.reset)
  })

  it('the figure fits the room its track gets: without " used" at the band\'s floor, with it from CARD_FIGURE_WORD_MIN_PX', () => {
    // The figure's track takes what the reset, the sign-in and the three gaps
    // leave (the spark's track is a fraction and gives way first), up to its
    // ceiling and never under its floor.
    const room = (list: number) => Math.max(card.figureMin, Math.min(card.figureMax, contentWidth(list) - card.reset - SIGN_IN_WIDTH - 3 * TRACK_GAP))
    expect(figureWidth(false) + 2, `figure ${figureWidth(false).toFixed(1)} px in ${room(CARD_TIGHT_MAX_PX).toFixed(1)}`).toBeLessThanOrEqual(room(CARD_TIGHT_MAX_PX))
    expect(insteadWidth() + 2, `instead ${insteadWidth().toFixed(1)} px in ${room(CARD_TIGHT_MAX_PX).toFixed(1)}`).toBeLessThanOrEqual(room(CARD_TIGHT_MAX_PX))
    // One card to a row: the card is the list, so the room only grows.
    expect(room(CARD_TWO_COLUMNS_MIN_PX - 1)).toBe(card.figureMax)
    expect(figureWidth(true) + 2, `figure ${figureWidth(true).toFixed(1)} px in ${room(CARD_FIGURE_WORD_MIN_PX).toFixed(1)}`).toBeLessThanOrEqual(room(CARD_FIGURE_WORD_MIN_PX))
  })

  it('every card is its two rows, their gap, its padding and its border tall', () => {
    expect(CARD_HEIGHT_PX).toBe(20 + 10 + 28 + 2 * 14 + 2)
    expect(CARD_HEIGHT_TIGHT_PX).toBe(20 + 10 + 28 + 2 * 12 + 2)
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
  it('the mark and every "N% used" fit the middle track: its own 30 px for the mark, 8 px, the number (15 px) and "% used" (11 px)', () => {
    let widest = 0
    for (let n = 0; n <= 100; n++) for (const approx of [false, true]) widest = Math.max(widest, font.width(`${approx ? '~' : ''}${n}`, 15, true, 500))
    const need = tracks.meter + DOT_GAP + widest + 2 + font.width(USED_UNIT, 11, false, 400)
    for (const t of [USED_UNIT, '~']) expect(font.missing(t), t).toEqual([])
    expect(need + 2, `need ${need.toFixed(1)} px of ${tracks.used}`).toBeLessThanOrEqual(tracks.used)
  })

  it('every hours-to-reset of a weekly window fits the hours track: one big number and "h"', () => {
    let widest = 0
    for (let h = 1; h <= 168; h++) widest = Math.max(widest, font.width(String(h), 15, true, 500) + font.width('h', 11, false, 400))
    expect(widest + 2, `widest ${widest.toFixed(1)} px`).toBeLessThanOrEqual(tracks.hours)
  })
})
