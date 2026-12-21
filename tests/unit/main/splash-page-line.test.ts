// The splash page draws the app's waiting part in plain CSS (2.1.3-beta.42, WAIT42 PR 6, #825). Its numbers are the app's own (styles.css .wt, the approved
// Waiting status v1): this holds the two equal, so a change to the app's line is a red here until the splash's copy follows it.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WAIT_LATE_SPLASH_MS } from '../../../src/renderer/components/ui/Waiting'

const root = join(__dirname, '../../..')
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf-8').replace(/\r\n/g, '\n')
const APP_CSS = read('src', 'renderer', 'styles.css')
const PAGE = read('resources', 'splash', 'index.html')
const PAGE_CSS = PAGE.slice(PAGE.indexOf('<style>'), PAGE.indexOf('</style>'))

/** The body of the first rule whose selector is exactly `selector`, with its spaces taken out (the app writes `a: b;`, the page `a:b`). */
function body(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = new RegExp('(?:^|\\n|\\})\\s*' + esc + '\\s*\\{([^}]*)\\}').exec(css)
  expect(m, `${selector} not found`).not.toBeNull()
  return m![1].replace(/\s+/g, '').replace(/;$/, '')
}
/** An @keyframes block of a sheet, spaces taken out. */
function keyframes(css: string, name: string): string {
  const at = css.indexOf('@keyframes ' + name + ' {') >= 0 ? css.indexOf('@keyframes ' + name + ' {') : css.indexOf('@keyframes ' + name + '{')
  expect(at, `@keyframes ${name} not found`).toBeGreaterThanOrEqual(0)
  let depth = 0
  for (let i = css.indexOf('{', at); i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(at, i + 1).replace(/\s+/g, '').replace(/;\}/g, '}')
  }
  throw new Error('unbalanced')
}
/** One declaration of a rule, or null. */
const decl = (css: string, selector: string, prop: string): string | null => {
  const m = new RegExp('(?:^|;)' + prop.replace(/[-]/g, '\\-') + ':([^;]*)').exec(body(css, selector))
  return m ? m[1] : null
}

describe('the splash page\'s line is the app\'s line', () => {
  it.each([
    ['.wt-line', 'height'],
    ['.wt-line', 'border-radius'],
    ['.wt--block .wt-line', 'width'],
    ['.wt-mark', 'width'],
    ['.wt-mark', 'height'],
    ['.wt-mark', 'margin-bottom'],
    ['.wt-light', 'width'],
    ['.wt-text', 'gap'],
    ['.wt-text', 'font-size'],
    ['.wt--block .wt-text', 'margin-top'],
    ['.wt--block .wt-text', 'font-size'],
    ['.wt--block .wt-text', 'line-height'],
    ['.wt-w', 'font-weight'],
    ['.wt-n', 'font-size'],
    ['.wt-sec', 'height'],
    ['.wt-d', 'height'],
    ['.wt-u', 'margin-left'],
  ])('%s %s', (selector, prop) => {
    const app = decl(APP_CSS, selector, prop)
    expect(app, `the app has no ${prop} on ${selector}`).not.toBeNull()
    expect(decl(PAGE_CSS, selector, prop), `${selector} ${prop}`).toBe(app)
  })

  it('the numbers the owner approved, by themselves: a 2 px line, 230 px wide, a light that runs in 1.6 s, a 40 px mark 22 px above it', () => {
    expect(decl(PAGE_CSS, '.wt-line', 'height')).toBe('2px')
    expect(decl(PAGE_CSS, '.wt--block .wt-line', 'width')).toBe('230px')
    expect(body(PAGE_CSS, '.wt-light')).toContain('animation:wt-run1.6slinearinfinite')
    expect(decl(PAGE_CSS, '.wt-mark', 'width')).toBe('40px')
    expect(decl(PAGE_CSS, '.wt-mark', 'height')).toBe('40px')
    expect(decl(PAGE_CSS, '.wt-mark', 'margin-bottom')).toBe('22px')
  })

  it('the light is the app\'s: the same strip, the same stops, the same loop, and still under reduced motion', () => {
    expect(body(PAGE_CSS, '.wt-light')).toBe(body(APP_CSS, '.wt-light'))
    expect(keyframes(PAGE_CSS, 'wt-run')).toBe(keyframes(APP_CSS, 'wt-run'))
    expect(PAGE_CSS.replace(/\s+/g, '')).toContain('@media(prefers-reduced-motion:reduce){.wt-light{animation:none;transform:translateX(-50%)}}')
  })

  it('the seconds are a column of digits stepped once a second, two places, as the app draws them', () => {
    expect(keyframes(PAGE_CSS, 'wt-step')).toBe(keyframes(APP_CSS, 'wt-step'))
    expect(body(PAGE_CSS, '.wt-d i')).toContain('animation:wt-step10ssteps(10)infinite')
    expect(body(PAGE_CSS, '.wt-d10 i')).toContain('animation-duration:100s')
    const secs = PAGE.match(/<span class="wt-n wt-sec"[\s\S]*?<span class="wt-u">s<\/span><\/span>/)?.[0] ?? ''
    expect(secs.match(/<b>\d<\/b>/g)).toHaveLength(20)
  })

  it('the word turns to "Still starting" and the seconds at the app\'s splash time, and not before', () => {
    expect(WAIT_LATE_SPLASH_MS).toBe(8000)
    expect(PAGE_CSS).toContain('--wt-late:8s')
    expect(body(PAGE_CSS, '.wt-w0')).toContain('animation:wt-out220mslinearvar(--wt-late)both')
    expect(body(PAGE_CSS, '.wt-w1')).toContain('animation:wt-in220mslinearvar(--wt-late)both')
    expect(PAGE).toContain('<span class="wt-w0">Starting</span><span class="wt-w1">Still starting')
  })

  it('the block stands where the cover\'s will: the middle row of 100 px, and the mark\'s place is left empty for the mark to land on', () => {
    expect(PAGE_CSS.replace(/\s+/g, '')).toContain('grid-template-rows:minmax(0,1fr)100pxminmax(0,1fr)')
    expect(body(PAGE_CSS, '.sp-wt')).toContain('grid-row:2')
    expect(body(PAGE_CSS, '.sp-wt .wt-mark')).toBe('visibility:hidden')
    expect(PAGE).toMatch(/<span class="wt-mark" id="sp-markplace" aria-hidden="true"><\/span>/)
  })
})
