// P3.15 round 1 (F8): codexTextTyped (src/shared/codex-screen.ts), the
// reading that confirms a text Codex wraps onto further composer rows. Main's
// submit primitive confirms a typed text by it (composer-submit.ts), so these
// are its cases. It was written for the line naming a saved image's path,
// typed into a Codex session (sendImagePathToCodex), which went with the path
// route in 2.1.3-beta.22 (ADR-032, aicc_planning#459); this file was
// tests/unit/renderer/codex-image-paste.test.ts until then, and moved here,
// beside the reading, when only these cases were left. LINE is the text that
// line typed, kept as a long text to wrap.
import { describe, it, expect } from 'vitest'
import { codexTextTyped, type ScreenLine } from '../../../src/shared/codex-screen'
import * as S from '../renderer/codex-composer-screens'

const GLYPH = String.fromCharCode(0x203a)
const PATH = 'C:\\Users\\alex\\Conductor\\screenshots\\clipboard-1727791234567.jpg'
const LINE = `I just pasted an image - please view it. ${PATH}`

/** READY with `row` in the composer's place (the footer still under it). */
const composerShows = (...rows: string[]): ScreenLine[] => {
  const i = S.READY.findIndex((l) => l.text.startsWith(GLYPH))
  return [...S.READY.slice(0, i), ...rows.map(S.plain), ...S.READY.slice(i + 1)]
}

// Round 1 (F8): the wrapped reading itself.
describe('codexTextTyped (round 1, F8)', () => {
  const wrapped = composerShows(`${GLYPH} ${LINE.slice(0, 40)}`, `  ${LINE.slice(40, 80)}`, `  ${LINE.slice(80)}`)
  it('holds on the wrapped rows, and on one row', () => {
    expect(codexTextTyped(wrapped, LINE)).toBe(true)
    expect(codexTextTyped(composerShows(`${GLYPH} ${LINE}`), LINE)).toBe(true)
  })
  it('never while a turn runs, a prompt is up, the footer is not the last row, or for nothing', () => {
    const busy = [...wrapped.slice(0, 10), S.plain(String.fromCharCode(0x25e6) + ' Working (2s ' + String.fromCharCode(0x2022) + ' esc to interrupt)'), ...wrapped.slice(10)]
    expect(codexTextTyped(busy, LINE)).toBe(false)
    expect(codexTextTyped([S.plain('  Press enter to continue'), ...wrapped], LINE)).toBe(false)
    const footerFirst = wrapped.filter((l) => l.text.trim() !== '')
    const noFooterLast = [...footerFirst.slice(0, -1), footerFirst[footerFirst.length - 1], S.plain('  more under the footer')]
    expect(codexTextTyped(noFooterLast, LINE)).toBe(false)
    expect(codexTextTyped(S.READY, '')).toBe(false)
    expect(codexTextTyped(null, LINE)).toBe(false)
  })
  it('a slash command still goes by its own rule (its popup is not a wrapped row)', () => {
    expect(codexTextTyped(S.TYPED_COMPACT, '/compact')).toBe(false)
  })
})
