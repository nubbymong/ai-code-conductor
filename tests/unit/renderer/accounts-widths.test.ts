// The Accounts dashboard's width budget (2.1.3-beta.31,
// nubbymong/aicc_planning#534; first planning #518's Resets column),
// measured in the font the page draws in.
//
// jsdom lays nothing out, and the e2e spec (tests/e2e/accounts-page.spec.ts)
// seeds accounts that have no reading, so neither of them sees a figure or a
// reset. This measures them from the app's own Inter (src/renderer/assets/
// fonts), by its advance widths with its tabular figures
// (tests/helpers/font-advance.ts), against the layout constants:
//  - the line's figure track (FIGURE_PX): the dot, its gap and the widest
//    figure the line can show ("~100% used"), or the widest word in place of
//    one ("No reading"), whole with 2 px to spare;
//  - the column headings over the line's fixed tracks (Sessions over the
//    pill, Last 7 days over the spark at its narrowest, Usage over the
//    figure, Sign-in over the dot), each on one line, whole;
//  - the right bar's row labels in their track (FORM_LABEL_TRACK), whole (a
//    label is cut rather than wrapped, so a long one would lose its end);
//  - the right bar's window rows (WINDOW_COLS): every "N% used" in the
//    figure track, and every hours-to-reset a weekly window can show (one
//    big number to 168, and "h") in the hours track, whole with 2 px to
//    spare. A window's label is the track that gives way: Codex's long
//    per-model names are cut there, never the figure.
// A longer phrase, a narrower track or another font makes this fail.
//
// PURE: the page's real formatters and constants, and the font file.
import { describe, it, expect } from 'vitest'
import path from 'node:path'
import { fontWidths } from '../../helpers/font-advance'
import { usedText } from '../../../src/renderer/components/accounts/UsageCell'
import { ACCOUNT_GUTTER_PX, FIGURE_PX, FORM_LABEL_TRACK, LINE_TRACKS, LIST_FLOOR_PAGE_PX, NAME_MIN_PX, PILL_PX, SIGN_IN_PX, SPARK_MAX_PX, SPARK_MIN_PX, WINDOW_COLS } from '../../../src/renderer/components/accounts/layout'
import { DOT_SIZE } from '../../../src/renderer/components/usage-dots'
import { RIGHT_BAR_WIDTH } from '../../../src/renderer/components/RightBar'

const INTER = path.resolve(__dirname, '../../../src/renderer/assets/fonts/Inter[wght].woff2')
const font = fontWidths(INTER)

/** WINDOW_COLS read back: the label's floor, the dot, the figure, the hours. */
const tracks = (() => {
  const m = /^grid-cols-\[minmax\(0,1fr\)_(\d+)px_(\d+)px_(\d+)px\]$/.exec(WINDOW_COLS)
  if (!m) throw new Error(`WINDOW_COLS has a shape this test does not read: ${WINDOW_COLS}`)
  const [dot, figure, hours] = m.slice(1).map(Number)
  return { dot, figure, hours }
})()

const FIGURES = Array.from({ length: 101 }, (_, n) => n).flatMap((n) => [usedText(n, false), usedText(n, true)])
/** gap-2 between the line's dot and its words. */
const LINE_GAP = 8

describe('the line\'s figure track', () => {
  it('the dot, its gap and every figure fit whole, with 2 px to spare', () => {
    for (const v of FIGURES) expect(font.missing(v), v).toEqual([])
    const widest = Math.max(...FIGURES.map((v) => font.width(v, 12, true, 400)))
    expect(DOT_SIZE + LINE_GAP + widest + 2, `widest figure ${widest.toFixed(1)} px`).toBeLessThanOrEqual(FIGURE_PX)
  })

  it('the words in place of a figure fit too', () => {
    for (const v of ['No reading', 'Signed out', 'Off', 'No limits', 'Waiting', 'Unavailable', 'No session', 'Per token']) expect(DOT_SIZE + LINE_GAP + font.width(v, 12, false, 400) + 2, v).toBeLessThanOrEqual(FIGURE_PX)
    expect(font.width('Inactive', 12, false, 400) + 2).toBeLessThanOrEqual(FIGURE_PX)
  })
})

describe('the column headings', () => {
  it('the line\'s tracks are the constants the page and the e2e spec read', () => {
    expect(LINE_TRACKS).toBe(`grid-cols-[minmax(${NAME_MIN_PX}px,1fr)_${PILL_PX}px_minmax(${SPARK_MIN_PX}px,${SPARK_MAX_PX}px)_${FIGURE_PX}px_${SIGN_IN_PX}px]`)
  })

  it('with the right bar open, every track keeps its floor on the narrowest page, with room for a scrollbar', () => {
    // The page body's padding (px-6) each side, the four 12 px gaps, the
    // list's 6 px scrollbar.
    const floors = NAME_MIN_PX + PILL_PX + SPARK_MIN_PX + FIGURE_PX + SIGN_IN_PX + 4 * 12
    expect(floors + 2 * 24 + 6 + RIGHT_BAR_WIDTH).toBeLessThanOrEqual(LIST_FLOOR_PAGE_PX)
    // The gutter and a few characters of the name.
    expect(NAME_MIN_PX - ACCOUNT_GUTTER_PX).toBeGreaterThanOrEqual(font.width('Personal', 13, false, 400))
  })

  it('each fits its track on one line, whole', () => {
    for (const [heading, track] of [['Sessions', PILL_PX], ['Last 7 days', SPARK_MIN_PX], ['Usage', FIGURE_PX], ['Sign-in', SIGN_IN_PX]] as const) {
      expect(font.missing(heading), heading).toEqual([])
      expect(font.width(heading, 11, false, 400), `${heading} in ${track} px`).toBeLessThanOrEqual(track)
    }
  })
})

describe('the right bar\'s row labels', () => {
  it('each fits the label track whole', () => {
    const m = /^grid-cols-\[(\d+)px_minmax\(0,1fr\)\]$/.exec(FORM_LABEL_TRACK)
    if (!m) throw new Error(`FORM_LABEL_TRACK has a shape this test does not read: ${FORM_LABEL_TRACK}`)
    const track = Number(m[1])
    for (const label of ['Name', 'Email', 'Plan', 'Roles', 'Active', 'Links', 'Linked with', 'Reviews', 'Organisation', 'Other machines', 'Credits', 'Usage read', 'Sign-in', 'Claude Code', 'claude.ai', 'chatgpt.com', 'Provider', 'Colour']) {
      expect(font.missing(label), label).toEqual([])
      expect(font.width(label, 11, false, 400), `${label} in ${track} px`).toBeLessThanOrEqual(track)
    }
  })
})

describe('the right bar\'s window rows', () => {
  it('every "N% used" fits the figure track, and the dot its own', () => {
    const widest = Math.max(...FIGURES.map((v) => font.width(v, 12, true, 400)))
    expect(widest + 2).toBeLessThanOrEqual(tracks.figure)
    expect(DOT_SIZE).toBeLessThanOrEqual(tracks.dot)
  })

  it('every hours-to-reset of a weekly window fits the hours track: one big number and "h"', () => {
    let widest = 0
    for (let h = 1; h <= 168; h++) widest = Math.max(widest, font.width(String(h), 15, true, 500) + font.width('h', 11, false, 400))
    expect(widest + 2, `widest ${widest.toFixed(1)} px`).toBeLessThanOrEqual(tracks.hours)
  })
})
