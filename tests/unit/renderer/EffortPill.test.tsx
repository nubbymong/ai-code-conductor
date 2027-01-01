// @vitest-environment jsdom
// The card's effort. It was its own chip (ui/EffortPill); the sidebar refresh
// (lane L16) made it the last part of the harness pill, and the
// chip, left with no caller, was removed (review finding 5). This file keeps
// its path (the WP1 baseline inventory lists it) and holds the part that took
// the chip's place to the same promises: the level is said in words and
// coloured by its own token, and an unknown level shows nothing.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardHarnessPill } from '../../../src/renderer/components/sidebar/Badges'
import '../../helpers/window-providers'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

describe('the card\'s effort, the harness pill\'s last part', () => {
  const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode']

  it('renders the level word and the matching effort token for every level', () => {
    for (const level of LEVELS) {
      const html = renderToStaticMarkup(<CardHarnessPill harness="claude" model="Opus 5.5" effort={level} />)
      // The word and the pill's label carry the meaning.
      expect(html, level).toContain(`data-level="${level}"`)
      expect(html, level).toContain(`${level}</span></span></span>`)
      expect(html, level).toContain(`aria-label="Claude, Opus 5.5, effort ${level}"`)
      // The colour is the level's own ramp token (low is the part's base).
      const token = `--e: var(--effort-${level});`
      expect(level === 'low' ? CSS.slice(CSS.indexOf('\n.hp-effort {'), CSS.indexOf('}', CSS.indexOf('\n.hp-effort {'))) : CSS, level).toContain(token)
    }
  })

  it('renders no effort for an unknown level', () => {
    const html = renderToStaticMarkup(<CardHarnessPill harness="claude" model="Opus 5.5" effort="bogus" />)
    expect(html).not.toContain('data-testid="effort-pill"')
    expect(html).toContain('aria-label="Claude, Opus 5.5"')
  })
})
