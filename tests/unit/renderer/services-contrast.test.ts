/**
 * The Services page's small coloured text, in both themes (2.1.3-beta.43, #850): the figures (sky), the dates (lavender)
 * and the week's length (amber), and the grey small text beside them, each on the surface it is drawn on (a card, a
 * block or a tray in a card, the panel itself), is 4.5:1 or more. The colours are read from styles.css and the mixtures
 * from the sheet itself, so a change to either moves this test.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'

const STYLES = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
const SHEET = SERVICES_CSS.replace(/\/\*[\s\S]*?\*\//g, '')

type Theme = 0 | 1
type Rgb = [number, number, number]

/** A theme token's colour: its first definition is the dark theme's, its second the light one's. */
function token(name: string, theme: Theme): Rgb {
  const all = [...STYLES.matchAll(new RegExp(`(?<![\\w-])--${name}\\s*:\\s*#([0-9a-fA-F]{6})`, 'g'))].map((m) => m[1])
  if (all.length !== 2) throw new Error(`--${name} is defined ${all.length} times in styles.css, not once for each theme`)
  return (all[theme].match(/../g) as string[]).map((x) => parseInt(x, 16)) as Rgb
}

/** A colour as the sheet writes it: a token, one of the panel's own variables, or a mixture of two in sRGB. */
function colour(value: string, theme: Theme): Rgb {
  const v = value.trim()
  const mix = /^color-mix\(in srgb,\s*(var\(--[\w-]+\))\s+([\d.]+)%,\s*(var\(--[\w-]+\))\)$/.exec(v)
  if (mix) {
    const a = colour(mix[1], theme)
    const b = colour(mix[3], theme)
    const p = Number(mix[2]) / 100
    return a.map((x, i) => x * p + b[i] * (1 - p)) as Rgb
  }
  const name = /^var\(--([\w-]+)\)$/.exec(v)?.[1]
  if (!name) throw new Error(`not a colour this test reads: ${v}`)
  const own = new RegExp(`\\n  [^\\n]*(?<![\\w-])--${name}:\\s*([^;]+);`).exec(SHEET)?.[1]
  return own ? colour(own, theme) : token(name, theme)
}

/** The `color` (or `background-color`, `background`) of the one rule with this selector. */
function declared(selector: string, property: 'color' | 'background' | 'background-color'): string {
  const at = SHEET.indexOf(`\n${selector} {`)
  if (at < 0) throw new Error(`no rule ${selector}`)
  const body = SHEET.slice(at, SHEET.indexOf('}', at))
  const value = new RegExp(`(?<![\\w-])${property}:\\s*(color-mix\\([^;]*\\)|var\\(--[\\w-]+\\))\\s*;`).exec(body)?.[1]
  if (!value) throw new Error(`${selector} sets no ${property}`)
  return value
}

const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The surfaces: a card; a block of figures and a tray inside a card (the services', the week's); the panel. */
const card = (t: Theme) => colour(declared('.svc-panel .svc-card', 'background-color'), t)
const block = (t: Theme) => colour(declared('.svc-panel .svc-use-g', 'background'), t)
const tray = (t: Theme) => colour(declared('.svc-panel .svc-card .svc-tray', 'background-color'), t)
const panel = (t: Theme) => token('surface-panel', t)

describe.each([['dark', 0], ['light', 1]] as const)('the small coloured text, %s theme', (_name, t) => {
  const reads = (what: string, fg: Rgb, bg: Rgb) => expect(contrast(fg, bg), `${what}: ${contrast(fg, bg).toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)

  it('the sky figures: a card\'s line, and the counts beside the pill (on the panel, and in Simple on its tray)', () => {
    reads('a card\'s line', colour(declared('.svc-panel .svc-stats b', 'color'), t), card(t))
    reads('the counts on the panel', colour(declared('.svc-panel .svc-now-f b', 'color'), t), panel(t))
    reads('the counts on the tray', colour(declared('.svc-panel .svc-now-f b', 'color'), t), card(t))
  })

  it('the lavender dates: when a figure was read, and when a thing started', () => {
    reads('read at', colour(declared('.svc-panel .svc-use-at', 'color'), t), card(t))
    reads('started', colour(declared('.svc-panel .svc-since', 'color'), t), block(t))
  })

  it('the amber length of the week, and an error count, in their trays', () => {
    const amber = colour(declared('.svc-panel .svc-v[data-hot]', 'color'), t)
    reads('the week\'s length', amber, tray(t))
    reads('an error count', amber, block(t))
  })

  it('the grey small text on the same surfaces', () => {
    const muted = colour(declared('.svc-panel .svc-meta', 'color'), t)
    reads('a card\'s system line', muted, card(t))
    reads('a part\'s name in a block', colour(declared('.svc-panel .svc-use-r[data-part] .svc-use-n', 'color'), t), block(t))
    reads('a key in a tray', colour(declared('.svc-panel .svc-k', 'color'), t), tray(t))
  })
})
