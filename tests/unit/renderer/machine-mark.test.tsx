// @vitest-environment jsdom
//
// A machine's mark on its Machines page card (planning #518, the approved
// mockup "machines-uniform" v4, section 3.1): its system's shape as a low
// relief in the card's own surface, in one 44 px box at the card's padding,
// at one optical size. The size rule is held here for each of the nine kinds:
// what a mark shows lies inside the 40 px limit, its 1 px relief inside the
// box, centred in the box, and weighs what a 36 px disc does unless the limit
// stopped it first. It is read from what the component draws, not only from
// its numbers. The mark is decoration (the system's name is in text), carries
// no colour of its own and no id, and a machine that did not answer is a
// fainter mark. macOS is a neutral glyph, not Apple's logo (the owner's
// decision, 30 Nov 2026).
//
// PURE: the real component, rendered alone, and its tones as styles.css
// sets them for each theme.
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { MACHINE_KINDS, type MachineKind } from '../../../src/shared/machine-kinds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const {
  MachineMark, MARK_LABELS, MARK_BOX, MARK_LIMIT, MARK_DISC, MARK_RISE, MARK_SHOWN, MARK_DRAWN_BOUNDS, markBounds, markFit,
} = await import('../../../src/renderer/components/MachineMark')

let container: HTMLDivElement
let root: Root
function render(node: React.ReactNode): SVGSVGElement {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(<>{node}</>) })
  return container.querySelector('[data-testid="machine-mark"]') as SVGSVGElement
}
function unmount(): void {
  act(() => root.unmount())
  container.remove()
}
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
})

interface Box { x: number; y: number; w: number; h: number }
const DISC_AREA = (Math.PI * MARK_DISC * MARK_DISC) / 4
const CENTRE = MARK_BOX / 2

/** What the drawn mark shows in its box, read from its faces (the plain
 *  drawing, before the relief's copies): a fitted shape from its transform
 *  and the shape's own bounds; a shape drawn on the pixel grid from its
 *  rects and lines and the stroke round them. */
function drawnBounds(kind: MachineKind, svg: SVGSVGElement): Box {
  const face = svg.querySelector('[data-face]') as SVGGElement
  expect(face, `${kind}: a face`).not.toBeNull()
  const fitted = face.querySelector(':scope > g[transform]')
  if (fitted) {
    const m = /^translate\((-?[\d.]+) (-?[\d.]+)\) scale\(([\d.]+)\)$/.exec(fitted.getAttribute('transform') ?? '')
    expect(m, `${kind}: its fit is a translate and a scale`).not.toBeNull()
    const [tx, ty, s] = [Number(m![1]), Number(m![2]), Number(m![3])]
    const shown = MARK_SHOWN[kind]
    return { x: tx + s * shown.x, y: ty + s * shown.y, w: s * shown.w, h: s * shown.h }
  }
  // On the grid: every rect and horizontal line, with half the stroke round it.
  const edges: Box[] = []
  const half = Number(face.querySelector('[stroke-width]')?.getAttribute('stroke-width') ?? 0) / 2
  for (const r of face.querySelectorAll('rect')) {
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a)))
    edges.push({ x: x - half, y: y - half, w: w + 2 * half, h: h + 2 * half })
  }
  for (const p of face.querySelectorAll('path')) {
    const m = /^M([\d.]+) ([\d.]+)H([\d.]+)$/.exec(p.getAttribute('d') ?? '')
    expect(m, `${kind}: a straight line on the grid`).not.toBeNull()
    const [x1, y, x2] = [Number(m![1]), Number(m![2]), Number(m![3])]
    edges.push({ x: x1 - half, y: y - half, w: x2 - x1 + 2 * half, h: 2 * half })
  }
  const x = Math.min(...edges.map((e) => e.x))
  const y = Math.min(...edges.map((e) => e.y))
  return { x, y, w: Math.max(...edges.map((e) => e.x + e.w)) - x, h: Math.max(...edges.map((e) => e.y + e.h)) - y }
}

describe('the size rule, for each of the nine kinds', () => {
  it.each(MACHINE_KINDS)('%s: shows no more than 40 px, its relief inside the 44 px box, centred in it', (kind) => {
    const b = markBounds(kind)
    expect(Math.max(b.w, b.h), 'the longer side').toBeLessThanOrEqual(MARK_LIMIT + 1e-9)
    // The relief adds MARK_RISE on each side, and stays in the box.
    expect(b.x - MARK_RISE).toBeGreaterThanOrEqual(0)
    expect(b.y - MARK_RISE).toBeGreaterThanOrEqual(0)
    expect(b.x + b.w + MARK_RISE).toBeLessThanOrEqual(MARK_BOX)
    expect(b.y + b.h + MARK_RISE).toBeLessThanOrEqual(MARK_BOX)
    // Centred by what it shows (the note measured every centre within 0.03 px).
    expect(Math.abs(b.x + b.w / 2 - CENTRE), 'across').toBeLessThanOrEqual(0.03)
    expect(Math.abs(b.y + b.h / 2 - CENTRE), 'down').toBeLessThanOrEqual(0.03)
  })

  it.each(MACHINE_KINDS)('%s: the drawing is the fit (read from what is drawn)', (kind) => {
    const svg = render(<MachineMark kind={kind} />)
    const drawn = drawnBounds(kind, svg)
    const want = markBounds(kind)
    // Rounded to four decimals in the transform.
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(drawn[k], `${kind} ${k}`).toBeCloseTo(want[k], 2)
  })

  it('weighs what a 36 px disc does, unless the 40 px limit stopped it first; straight-sided marks on whole, even px', () => {
    const by: Record<string, string> = {}
    for (const kind of MACHINE_KINDS) {
      const f = markFit(kind)
      const shown = MARK_SHOWN[kind]
      const long = Math.max(shown.w, shown.h) * f.s
      by[kind] = f.by
      if (kind === 'windows' || kind === 'macos' || kind === 'fedora') {
        expect(long % 2, `${kind}: its longer side in whole, even px`).toBeCloseTo(0, 6)
        expect((shown.hull * f.s * f.s) / DISC_AREA, `${kind}: close to the disc`).toBeGreaterThan(0.9)
      } else if (f.by === 'area') {
        expect((shown.hull * f.s * f.s) / DISC_AREA, `${kind}: the disc's area`).toBeCloseTo(1, 6)
      } else {
        expect(long, `${kind}: at the limit`).toBeCloseTo(MARK_LIMIT, 6)
      }
    }
    // The note's table (section 3.1): which half of the rule sized each.
    expect(by).toEqual({ windows: 'area', macos: 'limit', ubuntu: 'area', rocky: 'area', debian: 'limit', fedora: 'area', pi: 'area', linux: 'limit', unknown: 'limit' })
    // Windows and macOS are drawn on the grid at the size the rule gives them.
    for (const kind of ['windows', 'macos'] as const) {
      const f = markFit(kind)
      const d = MARK_DRAWN_BOUNDS[kind]!
      expect(Math.max(d.w, d.h)).toBeCloseTo(Math.max(MARK_SHOWN[kind].w, MARK_SHOWN[kind].h) * f.s, 6)
    }
  })
})

describe('the mark as a card draws it', () => {
  it('each kind draws its own relief, as decoration: hidden from assistive technology, no title, not focusable', () => {
    const drawn = new Map<string, string>()
    for (const kind of MACHINE_KINDS) {
      const svg = render(<MachineMark kind={kind} />)
      expect(svg.dataset.kind).toBe(kind)
      expect(svg.getAttribute('focusable')).toBe('false')
      expect(svg.getAttribute('viewBox')).toBe('0 0 44 44')
      const box = svg.parentElement!
      expect(box.getAttribute('aria-hidden')).toBe('true')
      expect(box.className).toContain('absolute')
      expect(box.className).toContain('left-4')
      expect(box.className).toContain('top-4')
      expect(box.className).toContain('w-11')
      expect(box.className).toContain('pointer-events-none')
      for (const el of [box, svg]) {
        expect(el.hasAttribute('role')).toBe(false)
        expect(el.hasAttribute('title')).toBe(false)
        expect(el.hasAttribute('aria-label')).toBe(false)
      }
      expect(svg.querySelector('title')).toBeNull()
      drawn.set(kind, svg.innerHTML)
      unmount()
    }
    expect(new Set(drawn.values()).size).toBe(MACHINE_KINDS.length)
  })

  it('one relief on every part: its shade 1 px down and right, its light 1 px up and left, then its face', () => {
    for (const kind of MACHINE_KINDS) {
      const svg = render(<MachineMark kind={kind} />)
      for (const face of svg.querySelectorAll('[data-face]')) {
        const light = face.previousElementSibling as SVGGElement
        const shade = light.previousElementSibling as SVGGElement
        expect(shade.getAttribute('transform'), kind).toBe('translate(1 1)')
        expect(shade.style.color, kind).toBe('var(--mark-shade)')
        expect(light.getAttribute('transform'), kind).toBe('translate(-1 -1)')
        expect(light.style.color, kind).toBe('var(--mark-light)')
        expect(['var(--mark-plate)', 'var(--mark-figure)'], kind).toContain((face as SVGGElement).style.color)
        // The three are the same drawing.
        expect(shade.innerHTML).toBe(face.innerHTML)
        expect(light.innerHTML).toBe(face.innerHTML)
      }
      unmount()
    }
  })

  it('no colour of its own: every fill and stroke is currentColor (or none), every tone a --mark-* token', () => {
    for (const kind of MACHINE_KINDS) {
      const svg = render(<MachineMark kind={kind} />)
      for (const el of svg.querySelectorAll('[fill], [stroke]')) {
        for (const a of ['fill', 'stroke']) {
          const v = el.getAttribute(a)
          if (v !== null) expect(['currentColor', 'none'], `${kind} ${a}`).toContain(v)
        }
      }
      expect(svg.outerHTML, kind).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i)
      unmount()
    }
  })

  // An apple, however it is drawn, is a filled and curved silhouette.
  it('macOS is a neutral glyph, never an apple: a laptop outline on the pixel grid, nothing filled, no curve', () => {
    const svg = render(<MachineMark kind="macos" />)
    const face = svg.querySelector('[data-face]')!
    expect(face.innerHTML).toBe(
      '<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">'
      + '<rect x="8.5" y="9.5" width="27" height="19" rx="2.5"></rect><path d="M3.5 34.5H40.5"></path></g>',
    )
    for (const p of svg.querySelectorAll('path')) expect(p.getAttribute('d')).toMatch(/^[MLHVZmlhvz\d\s.,-]+$/)
  })

  it('names each system as the card does', () => {
    expect(MARK_LABELS).toEqual({
      windows: 'Windows', macos: 'macOS', ubuntu: 'Ubuntu', rocky: 'Rocky Linux', debian: 'Debian', fedora: 'Fedora', pi: 'Raspberry Pi', linux: 'Linux', unknown: 'System not known yet',
    })
  })

  it('a machine that did not answer: the whole mark at 55%, by one rule; one that answered is not faint', () => {
    const svg = render(<MachineMark kind="ubuntu" dim />)
    expect(svg.dataset.dim).toBe('true')
    expect(svg.style.opacity).toBe('0.55')
    unmount()
    const lit = render(<MachineMark kind="ubuntu" />)
    expect(lit.dataset.dim).toBeUndefined()
    expect(lit.style.opacity).toBe('')
  })

  it('not known yet: the question mark, never dimmed; a kind this build does not know draws the same', () => {
    const svg = render(<MachineMark kind="unknown" dim />)
    expect(svg.dataset.dim).toBeUndefined()
    expect(svg.style.opacity).toBe('')
    const drawing = svg.innerHTML
    unmount()
    const odd = render(<MachineMark kind={'beos' as MachineKind} />)
    expect(odd.dataset.kind).toBe('unknown')
    expect(odd.innerHTML).toBe(drawing)
  })

  it('carries no id, filter, mask or gradient, so any number of cards can show the same mark', () => {
    render(<>{MACHINE_KINDS.map((k) => <MachineMark key={k} kind={k} />)}{MACHINE_KINDS.map((k) => <MachineMark key={`d${k}`} kind={k} dim />)}</>)
    expect(container.querySelectorAll('[id]')).toHaveLength(0)
    expect(container.querySelectorAll('filter, mask, linearGradient, radialGradient, clipPath, defs')).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(/url\(#/)
  })
})

// The five tones, measured on each theme's own panel (the design note's
// section 3.1, "Scope of these measures": the strengths were tuned on the
// dark panel, and the light one needs its own before it ships). Read from
// styles.css itself, so a strength edited there is what moves the test. A
// theme that sets no tone of its own takes the dark one's mix of its own
// panel, as the browser does (the tokens sit on <html>, with data-theme).
// Each tone is mixed as the browser mixes it (color-mix in srgb) and set
// against the panel by WCAG's contrast ratio.
describe('the five tones, on each theme\'s panel', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
  const block = (start: string): string => {
    const at = css.indexOf(start)
    if (at < 0) throw new Error(`styles.css has no ${start} block`)
    return css.slice(at, css.indexOf('\n}', at))
  }
  const BLOCKS = { dark: block(':root {'), light: block('[data-theme="light"] {') }
  const TONES = ['light', 'shade', 'figure', 'plate', 'ink'] as const
  type Tone = typeof TONES[number]
  const rgb = (hex: string) => (hex.replace('#', '').match(/../g) as string[]).map((x) => parseInt(x, 16))
  const lum = (c: number[]) => {
    const ch = (v: number) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])
  }
  const ratio = (a: number[], b: number[]) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  /** Each tone's colour on the theme's panel, its side of the panel, its
   *  contrast with it and the most its side allows (pure white or black). */
  function measure(theme: keyof typeof BLOCKS) {
    const panelHex = /--surface-panel:\s*(#[0-9a-fA-F]{6});/.exec(BLOCKS[theme])?.[1]
    if (!panelHex) throw new Error(`no --surface-panel in the ${theme} theme`)
    const panel = rgb(panelHex)
    const out = {} as Record<Tone, { up: boolean; ratio: number; max: number; percent: number }>
    for (const tone of TONES) {
      const re = new RegExp(String.raw`--mark-${tone}:\s*color-mix\(in srgb, var\(--surface-panel\), (#fff|#000) ([\d.]+)%\);`)
      const m = re.exec(BLOCKS[theme]) ?? re.exec(BLOCKS.dark)
      if (!m) throw new Error(`--mark-${tone} is not a mix of the panel in styles.css`)
      const to = m[1] === '#fff' ? [255, 255, 255] : [0, 0, 0]
      const p = Number(m[2]) / 100
      const c = panel.map((v, i) => v * (1 - p) + to[i] * p)
      out[tone] = { up: m[1] === '#fff', ratio: ratio(c, panel), max: ratio(to, panel), percent: Number(m[2]) }
    }
    return out
  }

  for (const theme of ['dark', 'light'] as const) {
    it(`${theme}: one strong edge at 1.75:1, the other three quarters of the way its side allows, faces at the note's ratios`, () => {
      const t = measure(theme)
      // Lit edge and raised faces above the panel; shade and hole below it.
      expect([t.light.up, t.figure.up, t.plate.up, t.shade.up, t.ink.up], theme).toEqual([true, true, true, false, false])
      // The strong edge is the one whose side has room: the dark theme's light
      // edge (1.74:1, the note's 1.75), the light theme's shade.
      const [strong, weak] = t.light.ratio > t.shade.ratio ? [t.light, t.shade] : [t.shade, t.light]
      expect(strong.ratio, theme).toBeGreaterThanOrEqual(1.7)
      expect(strong.ratio, theme).toBeLessThanOrEqual(1.8)
      // The other takes about three quarters of the little room its side has
      // (the dark shade: 1.12:1 of at most 1.17:1).
      const share = Math.log(weak.ratio) / Math.log(weak.max)
      expect(share, theme).toBeGreaterThanOrEqual(0.7)
      expect(share, theme).toBeLessThanOrEqual(0.78)
      // Faces as quiet as the note measured them: a logo at a glance, the text first.
      expect(t.figure.ratio, theme).toBeGreaterThanOrEqual(1.1)
      expect(t.figure.ratio, theme).toBeLessThanOrEqual(1.13)
      expect(t.plate.ratio, theme).toBeGreaterThanOrEqual(1.04)
      expect(t.plate.ratio, theme).toBeLessThanOrEqual(1.06)
      expect(t.ink.ratio, theme).toBeGreaterThanOrEqual(1.08)
      expect(t.ink.ratio, theme).toBeLessThanOrEqual(1.1)
      // Never pure white or black.
      for (const tone of TONES) expect(t[tone].percent, `${theme} ${tone}`).toBeLessThan(100)
    })
  }

  it('the light theme sets every tone of its own: the dark strengths there were a 7.2:1 shade and a 1.07:1 light edge', () => {
    for (const tone of TONES) expect(BLOCKS.light, tone).toMatch(new RegExp(`--mark-${tone}:`))
  })
})
