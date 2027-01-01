// @vitest-environment jsdom
/**
 * HDEF39 PR 2 (the harness definition's icon item): the mark of a harness is
 * its window descriptor's data (`descriptor.icon`: a viewBox, a stroke width
 * and a list of SVG paths), and every mark the window draws for a harness (the
 * harness pill, the account's mark, the glyph components, the card's own
 * glyph) is drawn from it. An id with no descriptor, or a descriptor with no
 * icon, draws the neutral mark. The sidebar's own glyph table holds no
 * harness's drawing any more.
 *
 * A made-up third harness is registered through the registry's own door under
 * an id the registry already knows (the id is a closed list until it opens): a
 * descriptor with its own icon, which every mark then draws.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import * as badges from '../../../src/renderer/components/sidebar/Badges'
import { HarnessGlyph, HarnessPill, ProviderMark, CardGlyph } from '../../../src/renderer/components/sidebar/Badges'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../src/shared/providers'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { registerRendererProvider, listRendererProviders, tryGetRendererProvider, _resetRendererProviderRegistryForTest } from '../../../src/renderer/providers/core'
import type { RendererProviderDescriptor } from '../../../src/renderer/providers/core'

/** The neutral mark's own drawing (the `h-other` glyph): drawn for an id with no descriptor or no icon. */
const NEUTRAL_PATH = 'M12 2.5 20.2 7.25v9.5L12 21.5l-8.2-4.75v-9.5z'
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!

const html = (el: React.ReactElement): string => renderToStaticMarkup(el)
const pathsOf = (markup: string): string[] => [...markup.matchAll(/<path[^>]* d="([^"]+)"/g)].map((m) => m[1])
/** The glyph components Badges exports for one harness each (`<Name>Glyph`), by the id their name spells. */
const wrappers = Object.entries(badges)
  .filter(([name, value]) => /^[A-Z][a-z]+Glyph$/.test(name) && !['CardGlyph', 'HarnessGlyph'].includes(name) && typeof value === 'function')
  .map(([name, value]) => [name.replace(/Glyph$/, '').toLowerCase(), value as React.ComponentType<{ size?: number }>] as const)

function thirdDescriptor(id: string): RendererProviderDescriptor {
  return {
    id: id as RendererProviderDescriptor['id'], displayName: 'Kite', shortName: 'Kite', maturity: 'beta', accentToken: 'teal', enablement: { settingsKey: 'kiteEnabled', absent: 'undecided' },
    icon: { viewBox: '0 0 10 10', strokeWidth: 1.5, paths: ['M1 1L9 9', 'M9 1L1 9'] },
    copy: { enabledSubtitle: '', cliMissing: '', cliMissingHint: '', notSignedIn: '', signedInHint: '' },
    setupSteps: [{ id: 'detect', kind: 'detect', title: 'Find it' }], authMethods: [], actions: () => [],
  }
}

beforeEach(() => { _resetRendererProviderRegistryForTest(); composeRendererProviders() })
afterEach(() => { _resetRendererProviderRegistryForTest() })

describe('every harness mark draws its descriptor\'s icon', () => {
  it('each shipped descriptor carries its icon as data: a viewBox, a stroke width and at least one path', () => {
    const shipped = listRendererProviders()
    expect(shipped.map((d) => d.id)).toEqual([...PROVIDER_IDS])
    for (const d of shipped) {
      expect(d.icon, `${d.id} has no icon`).toBeDefined()
      expect(d.icon!.viewBox).toMatch(/^\d+ \d+ \d+ \d+$/)
      expect(d.icon!.strokeWidth).toBeGreaterThan(0)
      expect(d.icon!.paths.length).toBeGreaterThan(0)
    }
  })

  it.each(PROVIDER_IDS)('the pill, the glyph and the account mark of %s draw the descriptor\'s paths and viewBox', (id) => {
    const icon = tryGetRendererProvider(id)!.icon!
    const pill = html(<HarnessPill harness={id} label={id} mark />)
    expect(pathsOf(pill)).toEqual([...icon.paths])
    expect(pill).toContain(`viewBox="${icon.viewBox}"`)
    expect(pill).toContain(`stroke-width="${icon.strokeWidth}"`)
    expect(pathsOf(html(<HarnessGlyph harness={id} size={12} />))).toEqual([...icon.paths])
    expect(pathsOf(html(<ProviderMark providerId={id} size={16} />))).toEqual([...icon.paths])
    expect(pathsOf(html(<ProviderMark providerId={id} size={16} mono />))).toEqual([...icon.paths])
    const wrapper = wrappers.find(([wrapperId]) => wrapperId === id)
    expect(wrapper, `no glyph component for ${id}`).toBeDefined()
    expect(pathsOf(html(React.createElement(wrapper![1], { size: 10 })))).toEqual([...icon.paths])
  })

  it('a glyph given a size is that size, and one given none is sized by its page (the card\'s own mark)', () => {
    const sized = html(<HarnessGlyph harness={DEFAULT_PROVIDER_ID} size={13} />)
    expect(sized).toContain('width="13"')
    expect(sized).toContain('height="13"')
    const bare = html(<HarnessGlyph harness={DEFAULT_PROVIDER_ID} className="cap-glyph" />)
    expect(bare).not.toMatch(/\swidth=/)
    expect(bare).toContain('class="cap-glyph"')
    expect(bare).toContain('aria-hidden="true"')
  })

  it('a made-up third descriptor\'s icon is drawn by the pill, the glyph and the account mark', () => {
    _resetRendererProviderRegistryForTest()
    registerRendererProvider(thirdDescriptor(SECOND))
    const third = tryGetRendererProvider(SECOND)!.icon!
    const own = wrappers.find(([id]) => id === SECOND)![1]
    for (const markup of [html(<HarnessPill harness={SECOND} label="Kite" mark />), html(<HarnessGlyph harness={SECOND} />), html(<ProviderMark providerId={SECOND} />), html(React.createElement(own, { size: 10 }))]) {
      expect(pathsOf(markup)).toEqual(['M1 1L9 9', 'M9 1L1 9'])
      expect(markup).toContain(`viewBox="${third.viewBox}"`)
      expect(markup).toContain('stroke-width="1.5"')
      expect(markup).not.toContain(NEUTRAL_PATH)
    }
  })

  it('an id with no descriptor draws the neutral mark, and so does a descriptor with no icon', () => {
    _resetRendererProviderRegistryForTest()
    for (const markup of [html(<HarnessPill harness="nothing" label="x" mark />), html(<HarnessGlyph harness="nothing" />), html(<HarnessGlyph harness={DEFAULT_PROVIDER_ID} />)]) {
      expect(pathsOf(markup)).toEqual([NEUTRAL_PATH])
      expect(markup).toContain('<circle')
    }
    const iconless = { ...thirdDescriptor(DEFAULT_PROVIDER_ID) }
    delete (iconless as { icon?: unknown }).icon
    registerRendererProvider(iconless)
    expect(pathsOf(html(<HarnessGlyph harness={DEFAULT_PROVIDER_ID} />))).toEqual([NEUTRAL_PATH])
    expect(pathsOf(html(<HarnessPill harness={DEFAULT_PROVIDER_ID} mark />))).toEqual([NEUTRAL_PATH])
  })

  it('a terminal tab keeps its own mark, which is no harness', () => {
    const shell = html(<HarnessGlyph harness="shell" />)
    expect(shell).toContain('<polyline')
    expect(shell).not.toContain(NEUTRAL_PATH)
  })

  it('the sidebar\'s glyph table holds no harness\'s drawing: its glyph names are not the harnesses\', and the shipped paths are in no component of it', () => {
    const icons = listRendererProviders().flatMap((d) => d.icon!.paths)
    const text = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/sidebar/Badges.tsx'), 'utf8')
    for (const p of icons) expect(text.includes(p), `Badges.tsx still draws ${p.slice(0, 24)}...`).toBe(false)
    for (const id of PROVIDER_IDS) expect(text, id).not.toContain(`'h-${id}'`)
    // The glyph names the page still draws by name keep drawing.
    expect(html(<CardGlyph name="h-other" />)).toContain(NEUTRAL_PATH)
  })
})
