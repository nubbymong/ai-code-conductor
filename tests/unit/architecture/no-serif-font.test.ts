/**
 * No serif family anywhere in the app (#887, 2.1.3-beta.43): not in a stylesheet, not in a style a component sets, not
 * as the last word of a fallback list, and not through Tailwind's serif utility. The app's headings take its own Inter.
 *
 * It reads the source of the app's window, its splash and its main process. The changelog keeps its history. A saved
 * Serif choice from an older build is read as Inter (stores/migrateTypography.ts), so the word may stand alone as a
 * saved value; what may not stand is a family a browser would draw with.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = join(__dirname, '..', '..', '..')
const HISTORY = new Set(['src/renderer/changelog.ts'])

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.(css|html|[cm]?[jt]sx?)$/.test(e.name) ? [join(dir, e.name)] : []))

/** A serif face by its name, or Tailwind's and CSS's own words for one. Times alone is an everyday word, so it counts
 *  only where a line sets a font. */
const FACE = /\b(Georgia|Times New Roman|Cambria|Palatino|Garamond|Book Antiqua|Baskerville|Didot|Bodoni|Merriweather|Playfair|(Noto|DM|Source|Liberation|DejaVu|PT|IBM Plex) Serif)\b|\bui-serif\b|\bfont-serif\b|--(font-)?serif\b|\b[Ff]ont[A-Za-z-]*\s*[:=][^\n]*(?<quote>['"])Times\k<quote>/
/** The generic family: in a stylesheet any `serif` that is not `sans-serif`; in code, one that ends a list or a font value. */
const GENERIC_CSS = /(?<![-\w])serif(?![-\w])/
const GENERIC_CODE = /(,\s*|font(-family|Family)?\s*[:=]\s*['"`]?\s*)serif(?![-\w])/

/** The source without comments, so prose about a font is not taken for one. */
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|\s)\/\/.*$/gm, '$1')

function serifLines(file: string, text: string): string[] {
  const generic = file.endsWith('.css') ? GENERIC_CSS : GENERIC_CODE
  return withoutComments(text).split('\n').filter((line) => FACE.test(line) || generic.test(line)).map((line) => `${file}: ${line.trim().slice(0, 120)}`)
}

describe('no serif family anywhere', () => {
  const files = [...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'resources', 'splash'))]
    .map((p) => relative(ROOT, p).split(sep).join('/'))
    .filter((p) => !HISTORY.has(p))

  it('reads the stylesheets and components it is about', () => {
    for (const known of ['src/renderer/styles.css', 'src/renderer/onboarding/onboarding.css', 'src/renderer/utils/typography.ts', 'resources/splash/index.html']) expect(files).toContain(known)
  })

  it('finds what it is for, and leaves sans-serif and a saved value alone', () => {
    const css = (line: string) => serifLines('x.css', line).length
    const code = (line: string) => serifLines('x.ts', line).length
    for (const line of ["--serif: Georgia, serif;", 'font-family: Inter, serif;', 'font-family: var(--serif);', 'font: 12px ui-serif;']) expect(css(line), line).toBe(1)
    for (const line of ["const a = \"'Georgia', serif\"", "style={{ fontFamily: 'serif' }}", "ctx.font = '12px Inter, serif'", '<p className="font-serif">']) expect(code(line), line).toBe(1)
    expect(css('font-family: Inter, system-ui, sans-serif;')).toBe(0)
    expect(code("if (family === 'serif') return 'inter' // a saved Serif choice, once Georgia")).toBe(0)
    expect(code("const sans = \"system-ui, 'Segoe UI', sans-serif\"")).toBe(0)
    // Times is a face only where a font is set: a column of counts may be titled Times.
    for (const line of ["style={{ fontFamily: 'Times' }}", "ctx.font = \"12px 'Times'\""]) expect(code(line), line).toBe(1)
    expect(code("<FigureCell f={{ k: 'Times', title: 'Times' }} />")).toBe(0)
    expect(code("const stat = { fontWeight: 600, label: 'Timestamps' }")).toBe(0)
  })

  it('no stylesheet or component names one', () => {
    expect(files.flatMap((file) => serifLines(file, readFileSync(join(ROOT, file), 'utf8')))).toEqual([])
  })
})
