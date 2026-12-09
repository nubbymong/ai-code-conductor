/**
 * The approved session card (planning #567; 2.1.3-beta.32 lane L16; mockup
 * v7): a card that is off steps back by colour, never by opacity, so every
 * word on it must still clear 4.5:1 and every mark 3:1, in both themes. The
 * mockup lists its measures (its .session-card comment); this file measures
 * the same pairs from the REAL tokens in styles.css, resolving their
 * color-mix() as the browser does, so a token edit that drops one below its
 * minimum fails here.
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { ATTENTION_PULSE_PEAK } from '../../../src/renderer/utils/injectAttentionStyles'
import { IDENTITY_PALETTE } from '../../../src/shared/identity-colors'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

type Rgb = [number, number, number]
type Theme = 'dark' | 'light'

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(selector: string): Map<string, string> {
  const at = CSS.indexOf(`\n${selector} {`)
  if (at < 0) throw new Error(`no "${selector}" rule in styles.css`)
  const open = CSS.indexOf('{', at)
  let depth = 0
  let end = open
  for (; end < CSS.length; end++) {
    if (CSS[end] === '{') depth++
    else if (CSS[end] === '}' && --depth === 0) break
  }
  const body = CSS.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, '')
  const out = new Map<string, string>()
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].trim())
  return out
}

const DARK = block(':root')
const LIGHT = block('[data-theme="light"]')
const MADE = block(':root, [data-theme]')
const THEME = block('@theme')

function decl(theme: Theme, name: string): string {
  const v = (theme === 'light' ? LIGHT.get(name) : undefined) ?? MADE.get(name) ?? DARK.get(name) ?? THEME.get(name)
  if (v === undefined) throw new Error(`${name} is not set for the ${theme} theme`)
  return v
}

const hex = (h: string): Rgb => {
  const s = h.replace('#', '')
  const full = s.length === 3 ? s.split('').map((x) => x + x).join('') : s.slice(0, 6)
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb
}
const toHex = (c: Rgb): string => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

/** An sRGB colour, with its alpha (transparent is alpha 0). */
type Paint = { rgb: Rgb; a: number }

/** Splits a function's arguments at its top-level commas. */
function args(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  out.push(cur.trim())
  return out
}

const lin = (c: number): number => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
const unlin = (c: number): number => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)
function toOklab([r, g, b]: Rgb): Rgb {
  const [lr, lg, lb] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function fromOklab([L, A, B]: Rgb): Rgb {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [unlin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), unlin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), unlin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)]
}

/** A colour value as the browser computes it: a hex, a var(), a
 *  color-mix(in srgb|oklab, ...) of either (premultiplied, as CSS Color 5
 *  says), or transparent. `vars` stands in for what the element sets. */
function paint(theme: Theme, v: string, vars: Record<string, string> = {}): Paint {
  v = v.trim()
  if (v === 'transparent') return { rgb: [0, 0, 0], a: 0 }
  if (v.startsWith('#')) return { rgb: hex(v), a: 1 }
  const ref = /^var\((--[\w-]+)\)$/.exec(v)
  if (ref) return paint(theme, vars[ref[1]] ?? decl(theme, ref[1]), vars)
  const mix = /^color-mix\(\s*in (srgb|oklab)\s*,([\s\S]*)\)$/.exec(v)
  if (!mix) throw new Error(`cannot read "${v}"`)
  const [one, two] = args(mix[2])
  const part = (p: string): { c: Paint; pct?: number } => {
    const m = /^(.*?)\s+((?:calc|var)\(.*\)|[\d.]+%)$/.exec(p)
    if (!m) return { c: paint(theme, p, vars) }
    return { c: paint(theme, m[1], vars), pct: percent(theme, m[2], vars) }
  }
  const a = part(one)
  const b = part(two)
  const pa = a.pct ?? (b.pct !== undefined ? 100 - b.pct : 50)
  const p = pa / 100
  const alpha = a.c.a * p + b.c.a * (1 - p)
  if (alpha === 0) return { rgb: [0, 0, 0], a: 0 }
  const space = mix[1]
  const ca = space === 'oklab' ? toOklab(a.c.rgb) : a.c.rgb
  const cb = space === 'oklab' ? toOklab(b.c.rgb) : b.c.rgb
  const out = [0, 1, 2].map((i) => (ca[i] * a.c.a * p + cb[i] * b.c.a * (1 - p)) / alpha) as Rgb
  return { rgb: space === 'oklab' ? fromOklab(out) : out, a: alpha }
}

/** A percentage, a var() holding one, or calc(<n>% - var(--quiet) * <k>). */
function percent(theme: Theme, v: string, vars: Record<string, string>): number {
  const ref = /^var\((--[\w-]+)\)$/.exec(v)
  if (ref) return percent(theme, vars[ref[1]] ?? decl(theme, ref[1]), vars)
  const plain = /^([\d.]+)%$/.exec(v)
  if (plain) return Number(plain[1])
  const calc = /^calc\(\s*([\d.]+)%\s*-\s*var\((--[\w-]+)\)\s*\*\s*(var\((--[\w-]+)\)|[\d.]+%)\s*\)$/.exec(v)
  if (!calc) throw new Error(`cannot read the percentage "${v}"`)
  const n = Number(vars[calc[2]] ?? decl(theme, calc[2]))
  const k = calc[4] ? percent(theme, `var(${calc[4]})`, vars) : Number(calc[3].replace('%', ''))
  return Number(calc[1]) - n * k
}

/** `top` laid over the opaque `under`. */
const over = (top: Paint, under: Rgb): Rgb => [0, 1, 2].map((i) => top.rgb[i] * top.a + under[i] * (1 - top.a)) as Rgb
const solid = (theme: Theme, v: string, under: Rgb, vars: Record<string, string> = {}): Rgb => over(paint(theme, v, vars), under)

const lum = ([r, g, b]: Rgb): number => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
const contrast = (x: Rgb, y: Rgb): number => { const [hi, lo] = [lum(x), lum(y)].sort((a, b) => b - a); return (hi + 0.05) / (lo + 0.05) }

/** A rule's declared value for one property, from the stylesheet. */
function ruleValue(selector: string, prop: string): string {
  const at = CSS.indexOf(`\n${selector} {`)
  if (at < 0) throw new Error(`no "${selector}" rule`)
  const body = CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
  const m = new RegExp(`(?:^|[;{\\s])${prop.replace(/[-]/g, '\\-')}\\s*:\\s*([^;]+);`).exec(body)
  if (!m) throw new Error(`${selector} sets no ${prop}`)
  return m[1].trim()
}

const BOTH: Theme[] = ['dark', 'light']
const TEXT = 4.5
const MARK = 3

describe('the session card clears its contrast minimums, on and off, in both themes (planning #567)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  const offSurface = (t: Theme): Rgb => solid(t, decl(t, '--off-surface'), panel(t))
  const raised = (t: Theme): Rgb => hex(decl(t, '--surface-raised'))
  const pill = (t: Theme, under: Rgb): Rgb => solid(t, decl(t, '--pill-dark'), under)

  it('reads the tokens it measures out of styles.css, each theme its own', () => {
    expect(decl('dark', '--need-fill')).toMatch(/^#/)
    expect(decl('light', '--need-fill')).not.toBe(decl('dark', '--need-fill'))
    expect(decl('dark', '--off-surface')).toMatch(/^color-mix\(in srgb, var\(--surface-raised\) 16%, var\(--surface-panel\)\)$/)
  })

  it('a card that is off: its name and its small print on its lower surface', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      const bg = offSurface(t)
      for (const ink of ['--off-name', '--off-muted', '--card-name']) {
        const r = contrast(solid(t, decl(t, ink), bg), bg)
        if (r < TEXT) rows.push(`${t}: ${ink} ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('a card that needs you: its name and small print over the amber at the strongest it pulses', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      const amber = `#${decl(t, '--amber-rgb').split(/\s+/).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
      for (const [what, surface] of [['off', offSurface(t)], ['under the pointer', solid(t, decl(t, '--card-surface-hover'), panel(t))]] as const) {
        const bg = over({ rgb: hex(amber), a: ATTENTION_PULSE_PEAK }, surface)
        for (const ink of ['--alert-name', '--text-secondary']) {
          const r = contrast(solid(t, decl(t, ink), bg), bg)
          if (r < TEXT) rows.push(`${t} ${what}: ${ink} ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('the selected card: its small print over its own light, in every session colour', () => {
    // The light is at most --a-on where the text column starts (9px in, the
    // card's padding is 10px): .session-card::before.
    const aOn = Number(/--a-on:\s*([\d.]+)/.exec(CSS)?.[1])
    expect(aOn).toBeGreaterThan(0)
    const rows: string[] = []
    for (const t of BOTH) {
      for (const [key, hexes] of Object.entries(IDENTITY_PALETTE)) {
        const bg = over({ rgb: hex(t === 'dark' ? hexes.dark : hexes.light), a: aOn }, raised(t))
        for (const ink of ['--lit-ink', '--text-primary']) {
          const r = contrast(solid(t, decl(t, ink), bg), bg)
          if (r < TEXT) rows.push(`${t} / ${key}: ${ink} ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('the state pill: each tone\'s ink on its own tint, off and selected; the needs-you mark\'s ink on its fill', () => {
    const tones = ['--idle-ink', '--status-success', '--state-sleep', '--status-danger', '--state-retry', '--status-warning']
    const rows: string[] = []
    for (const t of BOTH) {
      for (const [quiet, under] of [['1', offSurface(t)], ['0', raised(t)]] as const) {
        for (const tone of tones) {
          const vars = { '--tone': `var(${tone})`, '--quiet': quiet }
          const ink = solid(t, ruleValue('.st-pill', '--ink'), panel(t), vars)
          for (const part of ['.st-conn', '.st-mark']) {
            const bg = solid(t, ruleValue(part, 'background-color'), under, vars)
            const r = contrast(ink, bg)
            if (r < TEXT) rows.push(`${t} quiet ${quiet}: ${tone} in ${part} ${r.toFixed(2)}`)
          }
        }
      }
      const r = contrast(hex(decl(t, '--need-ink')), hex(decl(t, '--need-fill')))
      if (r < TEXT) rows.push(`${t}: needs-you ink on fill ${r.toFixed(2)}`)
    }
    expect(rows).toEqual([])
  })

  it('the harness pill: the model and every effort level read at 4.5:1, and each logo at 3:1, off and selected', () => {
    const levels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultracode', 'ultra']
    const harnesses = ['--color-peach', '--color-mauve', '--color-sky', '--h-other']
    const rows: string[] = []
    for (const t of BOTH) {
      for (const [quiet, card] of [['1', offSurface(t)], ['0', raised(t)]] as const) {
        const bg = pill(t, card)
        const model = solid(t, ruleValue('.hp', 'color'), bg, { '--quiet': quiet })
        if (contrast(model, bg) < TEXT) rows.push(`${t} quiet ${quiet}: the model ${contrast(model, bg).toFixed(2)}`)
        for (const level of levels) {
          const ink = solid(t, ruleValue('.hp-effort', 'color'), bg, { '--quiet': quiet, '--e': `var(--effort-${level})` })
          const r = contrast(ink, bg)
          if (r < TEXT) rows.push(`${t} quiet ${quiet}: effort ${level} ${r.toFixed(2)}`)
        }
        for (const h of harnesses) {
          const logo = solid(t, ruleValue('.hp-logo', 'color'), bg, { '--quiet': quiet, '--h': `var(${h})` })
          const r = contrast(logo, bg)
          if (r < MARK) rows.push(`${t} quiet ${quiet}: logo ${h} ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('the maths sees a failure: the effort ramp the card had before (pale heat) fails on the light pill', () => {
    // Guards the guard: the old light ramp's yellow on the dark pill.
    const bg = pill('light', offSurface('light'))
    expect(contrast(hex('#df8e1d'), bg)).toBeLessThan(TEXT)
    expect(toHex(solid('dark', 'color-mix(in srgb, #ffffff 50%, #000000)', [0, 0, 0]))).toBe('#808080')
  })
})

describe('the tab headers clear theirs too (planning #567, mockup v7\'s tab layer)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  const surface = (t: Theme, token: string): Rgb => solid(t, decl(t, token), panel(t))
  const tab = (sel: string, prop: string): number => Number(ruleValue(sel, prop))
  // A tab's light, as .tab::before paints it: the radial from its dot over
  // the linear wash, at --a, the strongest where its name starts.
  const lit = (t: Theme, id: string, a: number, under: Rgb): Rgb => over({ rgb: hex(id), a }, over({ rgb: hex(id), a: a * 0.5 }, under))
  const colours = (t: Theme): [string, string][] => [
    ...Object.entries(IDENTITY_PALETTE).map(([k, h]) => [k, t === 'dark' ? h.dark : h.light] as [string, string]),
    ['a page (the accent)', decl(t, '--accent')],
  ]

  it('reads the strength of the open tab\'s light from the stylesheet', () => {
    expect(tab('.tab', '--a-on')).toBeGreaterThan(0)
    expect(tab('.tab:hover:not([data-open="true"], [data-state="waiting"])', '--lamp')).toBeGreaterThan(0)
  })

  it('a tab that is off, asleep or ended: its name on its surface; under the pointer, over its first light', () => {
    const rows: string[] = []
    const aOn = tab('.tab', '--a-on')
    const hoverLamp = tab('.tab:hover:not([data-open="true"], [data-state="waiting"])', '--lamp')
    for (const t of BOTH) {
      for (const ink of ['--card-name', '--text-secondary']) {
        const bg = surface(t, '--tab-surface')
        const r = contrast(solid(t, decl(t, ink), bg), bg)
        if (r < TEXT) rows.push(`${t} off: ${ink} ${r.toFixed(2)}`)
      }
      for (const [key, id] of colours(t)) {
        const bg = lit(t, id, hoverLamp * aOn, surface(t, '--tab-surface-hover'))
        const r = contrast(solid(t, decl(t, '--text-primary'), bg), bg)
        if (r < TEXT) rows.push(`${t} / ${key} under the pointer: ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('the open tab: its name over its own light at its brightest, in every session colour and a page\'s accent', () => {
    const rows: string[] = []
    const aOn = tab('.tab', '--a-on')
    for (const t of BOTH) {
      for (const [key, id] of colours(t)) {
        const bg = lit(t, id, aOn, surface(t, '--hd-surface'))
        const r = contrast(solid(t, decl(t, '--text-primary'), bg), bg)
        if (r < TEXT) rows.push(`${t} / ${key}: ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('a tab that needs you: its name over lane L19\'s light (its 14% from the dot over its 7% wash), under the pointer too', () => {
    const glow = ruleValue('.tab-needs-you-glow', 'background')
    expect(glow).toContain('var(--tab-id) 14%')
    expect(glow).toContain('var(--tab-id) 7%')
    const rows: string[] = []
    for (const t of BOTH) {
      for (const [key, id] of colours(t)) {
        for (const under of ['--tab-surface', '--tab-surface-hover']) {
          const bg = over({ rgb: hex(id), a: 0.14 }, over({ rgb: hex(id), a: 0.07 }, surface(t, under)))
          const r = contrast(solid(t, decl(t, '--text-primary'), bg), bg)
          if (r < TEXT) rows.push(`${t} / ${key} on ${under}: ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('an alert\'s mark reads at 3:1 on every tab surface', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const under of ['--tab-surface', '--tab-surface-hover', '--hd-surface']) {
        const bg = surface(t, under)
        for (const ink of ['--status-danger', '--state-retry']) {
          const r = contrast(solid(t, decl(t, ink), bg), bg)
          if (r < MARK) rows.push(`${t}: ${ink} on ${under} ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('the count of the tabs out of sight reads at 4.5:1: grey, amber for needs you, red or lime for an alert (review finding 1)', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const under of ['--tab-surface', '--tab-surface-hover']) {
        const base = surface(t, under)
        const cases: [string, string, Rgb][] = [
          ['at rest', ruleValue('.tab-over-n', 'color'), solid(t, ruleValue('.tab-over-n', 'background-color'), base)],
          ['needs you', ruleValue('.tab-over[data-attention="true"] .tab-over-n', 'color'), solid(t, ruleValue('.tab-over[data-attention="true"] .tab-over-n', 'background-color'), base)],
          ['an alert', ruleValue('.tab-over:is([data-alert="error"], [data-alert="gaveup"], [data-alert="disconnected"]) .tab-over-n', 'color'), solid(t, ruleValue('.tab-over:is([data-alert="error"], [data-alert="gaveup"], [data-alert="disconnected"]) .tab-over-n', 'background-color'), base)],
          ['a retry', ruleValue('.tab-over[data-alert="retry"] .tab-over-n', 'color'), solid(t, ruleValue('.tab-over[data-alert="retry"] .tab-over-n', 'background-color'), base)],
        ]
        for (const [what, ink, bg] of cases) {
          const r = contrast(solid(t, ink, bg), bg)
          if (r < TEXT) rows.push(`${t} ${what} on ${under}: ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })
})

describe('the title-bar caps clear theirs (planning #567, mockup v7\'s title bar)', () => {
  // A cap has a base of its own, the panel, so whatever is under it is not
  // under its parts (the title bar is the panel itself since 2.1.3-beta.33).
  const base = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  const TONES: Record<string, string> = { info: '--status-info', warn: '--status-warning', partial: '--color-peach', down: '--status-danger' }

  it('names each tone in the stylesheet, and draws a part on a wash of the text colour', () => {
    for (const [tone, token] of Object.entries(TONES)) expect(ruleValue(`.cap-part[data-tone="${tone}"]`, '--tone')).toBe(`var(${token})`)
    expect(ruleValue('.cap-part', 'background-color')).toBe('color-mix(in srgb, var(--text-primary) 8%, transparent)')
    expect(ruleValue('.cap', 'background-color')).toBe('var(--surface-panel)')
    // A part that is not well keeps its tint under the pointer; a ring says so.
    // Since lane V3 (mockup v8) the part is the button: its own hover.
    expect(CSS).toMatch(/button\.cap-part:hover:not\(\[data-tone\]\) \{/)
  })

  it('a well part\'s word reads at 4.5:1, under the pointer and open too', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      const part = solid(t, ruleValue('.cap-part', 'background-color'), base(t))
      const hover = solid(t, 'color-mix(in srgb, var(--text-primary) 14%, transparent)', base(t))
      const open = hex(decl(t, '--surface-raised'))
      for (const [what, ink, bg] of [['at rest', '--text-secondary', part], ['under the pointer', '--text-primary', hover], ['open', '--text-primary', open]] as const) {
        const r = contrast(solid(t, decl(t, ink), bg), bg)
        if (r < TEXT) rows.push(`${t} ${what}: ${ink} ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('a part that is not well: its name, and its word in its tone, on its tint, and open', () => {
    expect(ruleValue('.cap-part[data-tone]', 'background-color')).toBe('color-mix(in srgb, var(--tone) 16%, transparent)')
    const rows: string[] = []
    for (const t of BOTH) {
      for (const [tone, token] of Object.entries(TONES)) {
        const tint = solid(t, 'color-mix(in srgb, var(--tone) 16%, transparent)', base(t), { '--tone': `var(${token})` })
        const word = ruleValue('.cap-word', 'color')
        for (const [what, bg] of [['on its tint', tint], ['open', hex(decl(t, '--surface-raised'))]] as const) {
          for (const [ink, value] of [['its name', 'var(--text-primary)'], ['its word', word]]) {
            const r = contrast(solid(t, value, bg, { '--tone': `var(${token})` }), bg)
            if (r < TEXT) rows.push(`${t} ${tone} ${what}: ${ink} ${r.toFixed(2)}`)
          }
        }
      }
    }
    expect(rows).toEqual([])
  })

  it('each provider\'s logo reads at 3:1 on its own tint', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const h of ['--color-peach', '--color-mauve']) {
        const bg = solid(t, `color-mix(in oklab, var(${h}) 20%, transparent)`, base(t))
        const r = contrast(solid(t, decl(t, h), bg), bg)
        if (r < MARK) rows.push(`${t} ${h}: ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })
})

describe('the sidebar\'s top controls clear theirs (planning #567, mockup v7\'s top)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  const on = (t: Theme, token: string): Rgb => solid(t, decl(t, token), panel(t))

  it('each word and count, at rest, raised, in the search and on a button', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      // The Accounts page v1's track: a view at rest sits on the sunken
      // surface, the one showing on the raised; a count is plain text.
      const track = on(t, '--surface-sunken')
      const lit = on(t, '--surface-raised')
      const raised = on(t, '--card-surface-hover')
      const cases: [string, string, Rgb][] = [
        ['a segment at rest', '--text-muted', track],
        ['its count', '--text-muted', track],
        ['the raised segment', '--text-primary', lit],
        ['its count', '--text-secondary', lit],
        ['the search\'s placeholder', '--text-muted', on(t, '--surface-sunken')],
        ['a button', '--text-secondary', on(t, '--card-surface')],
        ['a button under the pointer', '--text-primary', raised],
      ]
      for (const [what, ink, bg] of cases) {
        const r = contrast(solid(t, decl(t, ink), bg), bg)
        if (r < TEXT) rows.push(`${t} ${what}: ${ink} ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('the raised segment icon, in the accent, reads at 3:1 on the raised surface', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      const lit = on(t, '--surface-raised')
      const r = contrast(solid(t, decl(t, '--accent'), lit), lit)
      if (r < MARK) rows.push(`${t} accent icon: ${r.toFixed(2)}`)
    }
    expect(rows).toEqual([])
  })
})

// 2.1.3-beta.33 lane SB (mockup v8): a saved entry is a one-line session
// card of its own, in Saved and in Quick Start (sidebar/EntryRow.tsx), on the
// card's off surface over the panel, lit by --card-surface-hover under the
// pointer or the keys.
describe('a saved entry\'s row clears theirs (mockup v8, .q2-row)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  const rest = (t: Theme): Rgb => solid(t, ruleValue('.q2-row', 'background-color'), panel(t))
  const lit = (t: Theme): Rgb => solid(t, decl(t, '--card-surface-hover'), panel(t))

  it('a name at rest, running, off and under the pointer; a reason; the machine; a running count; the header\'s name and count; the x N', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      const cases: [string, string, Rgb][] = [
        ['a name', 'var(--text-primary)', rest(t)],
        ['a running name', ruleValue('.q2-row[data-state="running"]', '--name'), rest(t)],
        ['an off name', ruleValue('.q2-row[data-off]', '--name'), rest(t)],
        ['a name under the pointer', 'var(--text-primary)', lit(t)],
        ['a reason', ruleValue('.q2-why', 'color'), solid(t, ruleValue('.q2-why', 'background-color'), rest(t))],
        ['the machine', ruleValue('.q2-mach', 'color'), rest(t)],
        ['a running count', ruleValue('.q2-n', 'color'), solid(t, ruleValue('.q2-n', 'background-color'), rest(t))],
        ['a running count under the pointer', ruleValue('.q2-n', 'color'), solid(t, ruleValue('.q2-n', 'background-color'), lit(t))],
        ['the header\'s count', ruleValue('.q2-count', 'color'), panel(t)],
        ['the header\'s name', ruleValue('.grp-name', 'color'), panel(t)],
        ['the x N', ruleValue('.q2-mult', 'color'), rest(t)],
      ]
      for (const [what, ink, bg] of cases) {
        const r = contrast(solid(t, ink, bg), bg)
        if (r < TEXT) rows.push(`${t} ${what}: ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })

  it('each harness logo on its flat dark pill, the mark of what a click does, and More read at 3:1', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const h of ['--color-peach', '--color-mauve', '--color-sky']) {
        for (const under of [rest(t), lit(t)]) {
          const bg = solid(t, ruleValue('.q2-logo', 'background-color'), under)
          const r = contrast(solid(t, decl(t, h), bg), bg)
          if (r < MARK) rows.push(`${t} ${h}: ${r.toFixed(2)}`)
        }
      }
      // Under the pointer the logo gives way to the mark (.q2-act), and More
      // stands over the lit row.
      const act = solid(t, ruleValue('.q2-act', 'background'), lit(t))
      const ra = contrast(solid(t, ruleValue('.q2-act', 'color'), act), act)
      if (ra < MARK) rows.push(`${t} the mark: ${ra.toFixed(2)}`)
      const more = solid(t, ruleValue('.q2-more', 'background'), lit(t))
      const rm = contrast(solid(t, ruleValue('.q2-more', 'color'), more), more)
      if (rm < MARK) rows.push(`${t} More: ${rm.toFixed(2)}`)
    }
    expect(rows).toEqual([])
  })
})

describe('the shared harness pill clears 3:1 on every surface a page draws it on (planning #567)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  it('each logo, in its full colour, on the flat dark pill over a card, a raised surface and the panel', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const under of ['--card-surface', '--surface-raised', '--surface-panel']) {
        const bg = solid(t, decl(t, '--pill-dark'), solid(t, decl(t, under), panel(t)))
        for (const h of ['--color-peach', '--color-mauve', '--color-sky', '--h-other']) {
          const r = contrast(solid(t, decl(t, h), bg), bg)
          if (r < MARK) rows.push(`${t} ${h} on ${under}: ${r.toFixed(2)}`)
        }
      }
    }
    expect(rows).toEqual([])
  })
})

describe('a closed heading\'s flags clear 4.5:1 (planning #567, review finding 6)', () => {
  const panel = (t: Theme): Rgb => hex(decl(t, '--surface-panel'))
  it('the amber count that needs you, and an alert\'s count in red or lime, on their own fills over the panel', () => {
    const rows: string[] = []
    for (const t of BOTH) {
      for (const sel of ['.flag--need', '.flag--alert', '.flag--alert[data-alert="retry"]']) {
        const bg = solid(t, ruleValue(sel, 'background-color'), panel(t))
        const r = contrast(solid(t, ruleValue(sel, 'color'), bg), bg)
        if (r < TEXT) rows.push(`${t} ${sel}: ${r.toFixed(2)}`)
      }
    }
    expect(rows).toEqual([])
  })
})
