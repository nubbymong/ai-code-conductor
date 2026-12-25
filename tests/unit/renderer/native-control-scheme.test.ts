/**
 * The app's two themes reach the browser's own tick boxes and option marks: an empty one is drawn dark in the dark theme
 * and light in the light theme. Only those two controls take a colour scheme, never the page as a whole, which would
 * restyle every scrollbar, list and field with it.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

const CSS = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Each rule that declares a colour scheme: what it selects, and the scheme. */
const schemes = [...CSS.matchAll(/([^{};]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
  [...body.matchAll(/(?<![\w-])color-scheme\s*:\s*([^;}]+)/g)].map(([, value]) => [selector.split(',').map((s) => s.trim()).join(', '), value.trim()]))

describe('the colour scheme of native tick boxes and option marks', () => {
  it('is dark, and light under the light theme, for those two controls and nothing else', () => {
    expect(schemes).toEqual([
      ['input[type="checkbox"], input[type="radio"]', 'dark'],
      ['[data-theme="light"] input[type="checkbox"], [data-theme="light"] input[type="radio"]', 'light'],
    ])
  })
})
