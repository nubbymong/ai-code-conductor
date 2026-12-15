// @vitest-environment jsdom
/**
 * planning #567 (2.1.3-beta.32), follow-up F3n finding 7: three harness pills
 * had grown (the session card's, the Accounts page's, the Machines page's),
 * one with a faint inset ring and a background of its own. The owner's
 * Services R1 rule is one pill on every page: flat and dark, the harness's
 * LOGO coloured, no gradient. There is now ONE component
 * (sidebar/Badges.tsx HarnessPill) and one stylesheet rule (.hpill); each page
 * passes what is its own (its size as `mark`, its class, its parts) as props.
 */
import { describe, it, expect } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { HarnessPill, CardHarnessPill } from '../../../src/renderer/components/sidebar/Badges'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
const rule = (sel: string): string => {
  const at = CSS.indexOf(`\n${sel} {`)
  if (at < 0) throw new Error(`no rule "${sel}"`)
  return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
}
const read = (relative: string): string => fs.readFileSync(path.resolve(__dirname, '../../../', relative), 'utf8')

describe('the one harness pill', () => {
  it('draws the logo in the harness\'s own attribute, named for a screen reader or a picture only', () => {
    const named = renderToStaticMarkup(<HarnessPill harness="claude" label="Claude Code" mark />)
    expect(named).toContain('class="hpill hpill--mark"')
    expect(named).toContain('data-harness="claude"')
    expect(named).toContain('role="img"')
    expect(named).toContain('aria-label="Claude Code"')
    expect(named).toContain('title="Claude Code"')
    expect(named).toContain('class="hpill-logo"')
    expect(named).toContain('<svg')
    const picture = renderToStaticMarkup(<HarnessPill harness="claude" label="Claude Code" decorative mark />)
    expect(picture).toContain('aria-hidden="true"')
    expect(picture).not.toContain('aria-label')
    expect(picture).not.toContain('role=')
    // No name given: nothing to read out either.
    expect(renderToStaticMarkup(<HarnessPill harness="shell" />)).toContain('aria-hidden="true"')
  })

  it('takes its class, its logo\'s class, its parts and any data attribute from the page', () => {
    const html = renderToStaticMarkup(
      <HarnessPill harness="shell" label="Terminal" className="hp" logoClassName="hp-logo" logoTestId="type-badge-shell" data-fit="full" data-testid="harness-pill">
        <span className="hp-model">Model</span>
      </HarnessPill>,
    )
    expect(html).toContain('class="hpill hp"')
    expect(html).toContain('class="hp-logo"')
    expect(html).toContain('data-testid="type-badge-shell"')
    expect(html).toContain('data-fit="full"')
    expect(html).toContain('data-testid="harness-pill"')
    expect(html).toContain('<span class="hp-model">Model</span>')
  })

  it('is flat and dark, with no gradient and no ring, and no page draws a fill or a ring of its own', () => {
    const base = rule('.hpill')
    expect(base).toContain('background: var(--pill-dark);')
    expect(base).not.toMatch(/gradient|box-shadow/)
    expect(rule('.hpill--mark')).toContain('width: 18px')
    expect(rule('.hpill-logo')).toContain('color: var(--h);')
    // The ring only for more contrast.
    expect(CSS).toMatch(/@media \(prefers-contrast: more\) \{\n  \.hpill \{ box-shadow: inset 0 0 0 1px var\(--border-strong\); \}\n\}/)
    // The card's own pill adds room, padding and type, not a fill or a ring.
    expect(rule('.hp')).not.toMatch(/background|gradient|box-shadow/)
    expect(CSS).not.toMatch(/\[data-theme="light"\] \.hp \{/)
    // The pages' own copies are gone: one fill, one ring, one place.
    for (const file of ['src/renderer/components/accounts/AccountCard.tsx', 'src/renderer/components/machines/parts.tsx']) {
      const text = read(file)
      expect(text, file).not.toContain('HARNESS_PILL_BACKGROUND')
      expect(text, file).not.toMatch(/inset 0 0 0 1px color-mix/)
      expect(text, file).toContain('<HarnessPill')
    }
  })

  it('the session card\'s pill is built on it: the logo first, then the model and the effort', () => {
    const html = renderToStaticMarkup(<CardHarnessPill harness="claude" model="Opus 5.5" effort="high" />)
    expect(html).toContain('class="hpill hp"')
    expect(html).toContain('data-testid="harness-pill"')
    expect(html.indexOf('hp-logo')).toBeLessThan(html.indexOf('hp-model'))
    expect(html.indexOf('hp-model')).toBeLessThan(html.indexOf('hp-effort'))
  })

  // CXF38 fix round 1: each level the card colours "each its own" has its own
  // rule and its own token in both themes; a level with no rule fell back to
  // the low level's grey ("persistent", the newest level, did).
  it('every level the card colours has its own colour in both themes, persistent included', () => {
    const theme = (sel: string): string => {
      const at = CSS.indexOf(`\n${sel} {\n`)
      if (at < 0) throw new Error(`no block "${sel}"`)
      return CSS.slice(at, CSS.indexOf('\n}', at))
    }
    const dark = theme(':root')
    const light = theme('[data-theme="light"]')
    for (const level of ['none', 'minimal', 'medium', 'high', 'xhigh', 'max', 'ultracode', 'ultra', 'persistent']) {
      const html = renderToStaticMarkup(<CardHarnessPill harness="claude" model="Opus 5.5" effort={level} />)
      expect(html, level).toContain(`data-level="${level}"`)
      expect(rule(`.hp-effort[data-level="${level}"]`).trim(), level).toBe(`--e: var(--effort-${level});`)
      expect(dark, `${level}: dark`).toMatch(new RegExp(`\\n  --effort-${level}: #[0-9a-f]{6};`))
      expect(light, `${level}: light`).toMatch(new RegExp(`\\n  --effort-${level}: #[0-9a-f]{6};`))
    }
  })
})
