/**
 * The session helper's notice in Windows' dark mode (2.1.3-beta.39, lane
 * FRZ39). The owner's 17 Dec freeze put up the stall notice white and yellow
 * beside a dark app. The notice's dark set (`DARK` in helper/src/notice.rs) is
 * the app's own dark palette, and this test keeps it so, and keeps it legible:
 *
 * - each colour of `DARK` equals the dark token named beside it in
 *   src/renderer/styles.css (the first, default-dark block of the file), and
 *   the amber tile's disc is the app's warning colour at 20% over the surface;
 * - every text the notice draws is at least 4.5:1 (WCAG 2) on the ground it
 *   is drawn on, the pressed buttons and the tile's glyph included;
 * - the light set stays as the owner approved it (helper tray v1), whose
 *   greyed Open app (a disabled control, which WCAG leaves out) stays at 3.26.
 *
 * The same checks are in Rust (helper/tests/notice.rs), which the Helper job
 * runs; this file runs them in the unit suite too, since the Rust toolchain
 * is not on a developer's PC. The texts list below is the one the helper's
 * `Palette::texts` states; the test checks the helper's source says the same.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../..')
const read = (rel: string) => readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const RUST = read('helper/src/notice.rs')
const CSS = read('src/renderer/styles.css')

type Field = { value: number; note: string }

/** The fields of `pub const <name>: Palette = Palette { ... };` with the comment at the end of each line. */
function palette(name: 'LIGHT' | 'DARK'): Record<string, Field> {
  const at = RUST.indexOf(`pub const ${name}: Palette = Palette {`)
  expect(at, `${name} is in notice.rs`).toBeGreaterThan(0)
  const body = RUST.slice(at, RUST.indexOf('};', at))
  const fields: Record<string, Field> = {}
  for (const m of body.matchAll(/^\s+(\w+): 0x([0-9a-f]{6}),\s*(?:\/\/ (.*))?$/gm)) {
    fields[m[1]] = { value: parseInt(m[2], 16), note: m[3] ?? '' }
  }
  return fields
}

const channel = (c: number) => {
  const v = (c & 0xff) / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}
const luminance = (c: number) => 0.2126 * channel(c >> 16) + 0.7152 * channel(c >> 8) + 0.0722 * channel(c)
const contrast = (a: number, b: number) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
/** A pressed button's face: a tenth darker, each channel on its own (notice.rs `darker`). */
const darker = (c: number) => {
  const part = (shift: number) => Math.floor((((c >> shift) & 0xff) * 9) / 10)
  return part(0) | (part(8) << 8) | (part(16) << 16)
}
const mix = (over: number, under: number, share: number) => {
  const one = (shift: number) => Math.round(((over >> shift) & 0xff) * share + ((under >> shift) & 0xff) * (1 - share))
  return (one(16) << 16) | (one(8) << 8) | one(0)
}

/** The first definition of a token in styles.css: the default dark block comes before the light theme's. */
function token(name: string): number {
  const m = new RegExp(`${name}:\\s*#([0-9a-fA-F]{6});`).exec(CSS)
  expect(m, `${name} is in styles.css`).not.toBeNull()
  return parseInt(m![1], 16)
}

/** Every text the notice draws: its name, its colour field, its ground field, whether the ground is the pressed face. */
const TEXTS: [string, string, string, boolean][] = [
  ['the title', 'text', 'surface', false],
  ['the sentence', 'text2', 'surface', false],
  ['Close', 'button_text', 'button', false],
  ['Close pressed', 'button_text', 'button', true],
  ['Open app', 'primary_text', 'primary', false],
  ['Open app pressed', 'primary_text', 'primary', true],
  ['Open app greyed', 'muted', 'button', false],
  ["the tile's glyph", 'ink', 'tint', false],
]

const ratios = (set: Record<string, Field>) =>
  Object.fromEntries(TEXTS.map(([what, ink, ground, pressed]) => [what, contrast(set[ink].value, pressed ? darker(set[ground].value) : set[ground].value)]))

describe('the helper notice in Windows dark mode (FRZ39)', () => {
  const dark = palette('DARK')
  const light = palette('LIGHT')

  it('the dark set has every colour, and each is the app\'s own dark token named beside it', () => {
    expect(Object.keys(dark).sort()).toEqual(
      ['band', 'button', 'button_bottom', 'button_line', 'button_text', 'ink', 'line', 'muted', 'primary', 'primary_text', 'surface', 'text', 'text2', 'tint'].sort(),
    )
    const lightBlock = CSS.indexOf('--surface-chrome: #ccd4dd;')
    expect(lightBlock, 'the light theme block follows the default dark one').toBeGreaterThan(CSS.indexOf('--surface-chrome: #0a0e13;'))
    for (const [field, { value, note }] of Object.entries(dark)) {
      if (field === 'tint') continue
      const name = /^(--[a-z-]+)$/.exec(note)?.[1]
      expect(name, `${field} names its token (${note})`).toBeDefined()
      expect(value, `${field} is ${name}`).toBe(token(name!))
      expect(CSS.indexOf(`${name}: #`), `${name} is first defined in the default dark block`).toBeLessThan(lightBlock)
    }
    // The amber tile: the app's tint (the warning colour at a share of the surface), its glyph the warning colour.
    expect(dark.tint.note).toBe('--status-warning at 20% over --surface-raised')
    expect(dark.tint.value).toBe(mix(token('--status-warning'), token('--surface-raised'), 0.2))
    expect(dark.ink.note).toBe('--status-warning')
  })

  it('every text of the dark set is at least 4.5:1 on the ground it is drawn on, the amber tile included', () => {
    const r = ratios(dark)
    for (const [what, ratio] of Object.entries(r)) expect(ratio, `${what}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    // The ratios the fragment and the report state.
    const stated = Object.fromEntries(Object.entries(r).map(([what, ratio]) => [what, Number(ratio.toFixed(2))]))
    expect(stated).toEqual({
      'the title': 13.89,
      'the sentence': 7.29,
      Close: 12.56,
      'Close pressed': 13.41,
      'Open app': 6.68,
      'Open app pressed': 5.46,
      'Open app greyed': 4.6,
      "the tile's glyph": 5.81,
    })
  })

  it('the light set is the approved one, its texts clear 4.5:1 and its greyed Open app stays as approved', () => {
    expect(Object.values(light).map((f) => f.value)).toEqual([
      0xf3f4f7, 0xebecef, 0xd5d6d9, 0x1b1d23, 0x535760, 0x0b5cbf, 0xffffff, 0xfcfdfd, 0xe4e4e4, 0xcacaca, 0x1b1d23, 0x8a8d94, 0xfff2d9, 0x925500,
    ])
    for (const [what, ratio] of Object.entries(ratios(light))) {
      if (what === 'Open app greyed') expect(Number(ratio.toFixed(2))).toBe(3.26)
      else expect(ratio, `${what}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('the helper lists the same texts on the same grounds as this test', () => {
    const at = RUST.indexOf('pub fn texts(&self)')
    expect(at).toBeGreaterThan(0)
    const body = RUST.slice(at, RUST.indexOf('\n    }\n', at))
    expect([...body.matchAll(/\("/g)].length).toBe(TEXTS.length)
    for (const [what, ink, ground, pressed] of TEXTS) {
      expect(body, what).toContain(`("${what}", self.${ink}, ${pressed ? `darker(self.${ground})` : `self.${ground}`})`)
    }
  })

  it('the contrast measure is the WCAG one', () => {
    expect(contrast(0x000000, 0xffffff)).toBeCloseTo(21, 3)
    expect(contrast(0x1c2430, 0x1c2430)).toBeCloseTo(1, 5)
    expect(darker(0xfcfdfd)).toBe(0xe2e3e3)
    expect(darker(0x2f9bff)).toBe(0x2a8be5)
  })

  it('the title bar and the colours are read again at a settings change, and high contrast stays Windows\' own', () => {
    // Where the window reads them: at its making and at each WM_SETTINGCHANGE / colour message (rescale).
    expect(RUST).toContain('WM_SETTINGCHANGE | WM_SYSCOLORCHANGE | WM_THEMECHANGED | WM_DISPLAYCHANGE')
    expect(RUST).toMatch(/fn rescale[\s\S]*?title_bar\(window, dark\)/)
    expect(RUST).toMatch(/title_bar\(window, paint\.colours\.dark\)/)
    expect(RUST).toContain('"Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Themes\\\\Personalize"')
    expect(RUST).toContain('const APPS_USE_LIGHT_THEME: &str = "AppsUseLightTheme";')
    // High contrast wins over dark: Windows' own colours, no palette of ours.
    expect(RUST).toMatch(/if high_contrast \{\s*Scheme::HighContrast\s*\} else if apps_use_light_theme == Some\(0\)/)
    expect(RUST).toContain('Scheme::HighContrast => None,')
  })
})
