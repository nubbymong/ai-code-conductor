/**
 * A layout fault the VM visual run found on the screens shown after an upgrade
 * (2026-09-25), pinned as declarations because jsdom performs no layout (the
 * same technique as onboarding-overflow.test.ts): a horizontal scrollbar under
 * the pages on a narrow window. The page column was sized to a share of the
 * WINDOW (min(Npx, 95vw)), which plus the 24px side padding of its scroll
 * container (and its scrollbar) is wider than the window. It is sized to the
 * space left instead (a percentage of the container), and capped at it for the
 * pages that set their own width inline.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { escapeRegExp } from '../../helpers/escape-regexp'

const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/onboarding/onboarding.css'), 'utf-8')

/** The declarations of the single `.ob-root <selector> { ... }` rule. */
function rule(selector: string): string {
  const m = css.match(new RegExp(`\\.ob-root ${escapeRegExp(selector)} \\{([^}]*)\\}`))
  expect(m, `${selector} rule exists`).toBeTruthy()
  return m![1]
}

/** One declaration's value, e.g. decl(rule('.mark'), 'width'). */
function decl(body: string, prop: string): string | undefined {
  return body.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${prop}:`))?.slice(prop.length + 1).trim()
}

describe('the page columns fit the space inside their scroll container', () => {
  // Each column and the scroll container that holds it, with its side padding.
  const COLUMNS: Array<[string, string]> = [['.p2-inner', '.p2']]

  it('no column is sized to a share of the window', () => {
    for (const [col] of COLUMNS) {
      expect(decl(rule(col), 'width'), `${col} width`).not.toMatch(/vw/)
    }
    // Nothing else in the onboarding styles sizes a width to the window.
    const vwWidths = css.split('\n').filter((l) => /(^|[\s;{])(max-|min-)?width:\s*[^;]*\d+vw/.test(l))
    expect(vwWidths).toEqual([])
  })

  it('every column is capped at its container, so an inline width cannot overflow it either', () => {
    for (const [col, container] of COLUMNS) {
      expect(decl(rule(col), 'max-width'), `${col} max-width`).toBe('100%')
      // The container really does pad its sides: the cap is what keeps the
      // column inside them.
      expect(decl(rule(container), 'padding'), `${container} padding`).toMatch(/px/)
    }
  })
})
