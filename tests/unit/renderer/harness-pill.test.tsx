// @vitest-environment jsdom
/**
 * 2.1.3-beta.32: follow-up F3n finding 7: three harness pills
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
import { HarnessPill, CardHarnessPill, harnessName } from '../../../src/renderer/components/sidebar/Badges'
import { AccountHarnessPill } from '../../../src/renderer/components/accounts/AccountCard'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import '../../helpers/window-providers'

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

// 2.1.3-beta.40: an Accounts card's harness pill names its assistant. The same
// one pill as the mark, with the word after the logo; the fill, the ring and
// the colours stay .hpill's and [data-harness]'s, so both themes come from the
// tokens.
describe('the named pill, on every Accounts card', () => {
  it('is the one pill with the assistant\'s name after its logo, a picture to a screen reader (the card\'s own name says it)', () => {
    expect(PROVIDER_IDS.length).toBeGreaterThan(1)
    for (const id of PROVIDER_IDS) {
      const word = harnessName(id)
      expect(word, id).not.toBe(id)
      const html = renderToStaticMarkup(<AccountHarnessPill providerId={id} />)
      expect(html, id).toContain('class="hpill hpill--named"')
      expect(html, id).not.toContain('hpill--mark')
      expect(html, id).toContain(`data-harness="${id}"`)
      expect(html, id).toContain('aria-hidden="true"')
      expect(html, id).not.toMatch(/role=|aria-label|title=/)
      expect(html, id).toContain('data-testid="accounts-harness"')
      expect(html, id).toContain(`data-provider="${id}"`)
      expect(html, id).toContain('<svg')
      expect(html, id).toContain(`<span class="hpill-name" data-testid="accounts-harness-name">${word}</span>`)
      expect(html.indexOf('class="hpill-logo"'), id).toBeLessThan(html.indexOf('class="hpill-name"'))
    }
  })

  it('adds room and type to .hpill and nothing else: no fill, ring or height, a 12px logo, 11px words, no light-theme rule', () => {
    const named = rule('.hpill--named')
    expect(named).toContain('gap: 5px;')
    expect(named).toContain('padding: 0 8px 0 6px;')
    expect(named).not.toMatch(/background|gradient|box-shadow|height|width/)
    const logo = rule('.hpill--named .hpill-logo svg')
    expect(logo).toContain('width: 12px;')
    expect(logo).toContain('height: 12px;')
    const word = rule('.hpill-name')
    expect(word).toContain('font-size: 11px;')
    expect(word).toContain('line-height: 18px;')
    expect(word).toContain('font-weight: 600;')
    expect(word).toContain('white-space: nowrap;')
    expect(word).toContain('color: var(--text-secondary);')
    expect(word).not.toMatch(/background|gradient|box-shadow/)
    expect(CSS).not.toMatch(/\[data-theme="light"\][^{]*\.hpill--named/)
    expect(CSS).not.toMatch(/\[data-theme="light"\][^{]*\.hpill-name/)
    // The mark stays the logo alone, at its own size, for the Add panel and the chips.
    expect(rule('.hpill--mark')).toContain('width: 18px')
  })
})
