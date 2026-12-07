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
import { FIGURE_PX, WINDOW_COLS } from '../../../src/renderer/components/accounts/layout'
import { DOT_SIZE } from '../../../src/renderer/components/usage-dots'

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
