// 2.1.3-beta.31, lane L14 (nubbymong/aicc_planning#534): the swatches are
// named by the hue they draw, not by their frozen stored key. The names and
// their order are the approved v3 mockup's (Sky, Orange, Green, Purple, Gold,
// Blue, Rose, Teal, Violet, Lime); the stored keys do not change.
import { describe, it, expect } from 'vitest'
import {
  IDENTITY_COLOR_KEYS,
  IDENTITY_PALETTE,
  type IdentityColorKey,
} from '../../../src/shared/identity-colors'
import {
  IDENTITY_HUE_NAMES,
  identityHueName,
  swatchWords,
} from '../../../src/shared/identity-hue-names'

/** The mockup's swatch row, in its order, with the dark hex it drew. */
const MOCKUP: ReadonlyArray<[string, string]> = [
  ['Sky', '#3ba8d4'], ['Orange', '#e8794a'], ['Green', '#46b56e'], ['Purple', '#c071e0'], ['Gold', '#d9a83f'],
  ['Blue', '#5d8bf0'], ['Rose', '#ef5f7e'], ['Teal', '#34b39a'], ['Violet', '#9a8cf0'], ['Lime', '#9bbf4e'],
]

describe('identity hue names', () => {
  it('names every stored key, and nothing else', () => {
    expect(Object.keys(IDENTITY_HUE_NAMES).sort()).toEqual([...IDENTITY_COLOR_KEYS].sort())
  })

  it('gives ten different names', () => {
    expect(new Set(IDENTITY_COLOR_KEYS.map((k) => IDENTITY_HUE_NAMES[k])).size).toBe(10)
  })

  it('draws the mockup row: each name on the hex the mockup gave it, in the pickers\' order', () => {
    expect(IDENTITY_COLOR_KEYS.map((k) => [IDENTITY_HUE_NAMES[k], IDENTITY_PALETTE[k].dark])).toEqual(MOCKUP)
  })

  it('reads the keys whose words were wrong as what they draw', () => {
    expect(identityHueName('indigo')).toBe('Green')
    expect(identityHueName('plum')).toBe('Gold')
    expect(identityHueName('pink')).toBe('Orange')
    expect(identityHueName('periwinkle')).toBe('Lime')
  })

  it('leaves the stored keys as they were', () => {
    expect([...IDENTITY_COLOR_KEYS]).toEqual([
      'slate-blue', 'pink', 'indigo', 'violet', 'plum',
      'lavender', 'rose', 'orchid', 'mauve', 'periwinkle',
    ])
  })

  it('never reads a key it does not know aloud', () => {
    expect(identityHueName('tangerine' as IdentityColorKey)).toBe('Colour')
  })

  it('does not read a name the map inherits as a hue', () => {
    // The map is an ordinary object: its prototype's names are not keys.
    for (const k of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) {
      expect(identityHueName(k), k).toBe('Colour')
    }
    expect(swatchWords('constructor' as IdentityColorKey).label).toBe('Set colour to Colour')
  })
})

describe('swatchWords', () => {
  it('names the swatch by its hue, and says which is current', () => {
    expect(swatchWords('indigo')).toEqual({ label: 'Set colour to Green', title: 'Green' })
    expect(swatchWords('periwinkle', { current: true })).toEqual({ label: 'Set colour to Lime (current)', title: 'Lime' })
  })

  it('says who already wears it, as the add mode draws it', () => {
    expect(swatchWords('plum', { usedBy: ['Claude Code 7', 'Docs'] }).title).toBe(`Gold ${String.fromCharCode(0xb7)} used by Claude Code 7, Docs`)
    expect(swatchWords('plum', { usedBy: ['', '  '] }).title).toBe('Gold')
  })
})
