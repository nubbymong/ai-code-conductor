/**
 * The open row's light, in the Services frame the Sentinel overlay shares
 * (2.1.3-beta.36, lane SVS; the UX review of the shots, 12 Dec; the approved
 * Services and Sentinel v4, canvas 2db7e0ab91292cecba6c3577: "one open, lit":
 * a 2.5 px bar at the row's left edge, a glow, the raised surface and a lit
 * outline, the small text one step up).
 *
 * The frame set `--lamp` to a colour, and styles.css registers `--lamp` as a
 * <number> (the sidebar cards' light), so the colour was dropped and the whole
 * `background` of the lit layer was invalid: an open row painted nothing but
 * the hover fill. The frame now names its own colour `--svc-lamp`. A shot
 * (tests/e2e/sentinel-v4.spec.ts, services-sentinel-v4.spec.ts) asserts the
 * layer paints in the built app; these pin the cause where jsdom can see it.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'
import { SENTINEL_CSS } from '../../../src/renderer/components/sentinel/sentinelCss'

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')
const styles = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
/** The custom properties styles.css registers as a number or a length: a colour set on one is dropped. */
const registeredNonColour = [...styles.matchAll(/@property\s+(--[\w-]+)\s*\{\s*syntax:\s*'<(number|length)>'/g)].map((m) => m[1])

describe('the open row is lit', () => {
  it('styles.css registers --lamp as a number: the premise of the fix', () => {
    expect(registeredNonColour).toContain('--lamp')
  })

  it('the frame and the Sentinel overlay set and read no property styles.css registers as a number or a length', () => {
    for (const [name, css] of [['servicesCss', SERVICES_CSS], ['sentinelCss', SENTINEL_CSS]] as const) {
      const bare = stripComments(css)
      for (const prop of registeredNonColour) {
        expect(bare, `${name} uses ${prop}`).not.toMatch(new RegExp(`(?<![\\w-])${prop}(?![\\w-])`))
      }
    }
  })

  it('the lit layer is painted from the frame\'s own lamp colour: the bar, the glow and the outline', () => {
    const bare = stripComments(SERVICES_CSS)
    expect(bare).toMatch(/--svc-lamp:\s*var\(--text-secondary\)/)
    const layer = bare.match(/:is\(\.svc-row, \.svc-card\)::before \{[\s\S]*?\n\}/)
    expect(layer).not.toBeNull()
    const lamp = layer![0].match(/var\(--svc-lamp\)/g) ?? []
    // The 2.5 px bar (twice in its gradient), the glow (twice), the lit outline (twice).
    expect(lamp.length).toBeGreaterThanOrEqual(6)
    expect(layer![0]).toContain('var(--svc-lamp) 2.5px')
    expect(layer![0]).toContain('var(--surface-raised)')
  })

  it('on a lit item the small text is one step up, as the design\'s rule for .meta', () => {
    expect(stripComments(SERVICES_CSS)).toMatch(/\[aria-current="true"\] \.svc-meta \{ --text-muted: var\(--text-secondary\); \}/)
  })
})
