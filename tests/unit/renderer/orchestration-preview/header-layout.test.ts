/**
 * The pane's header in a short pane (2.1.3-beta.39). Under 710 px of height the
 * pane folds its title bar and its chapter strip into ONE row (the container
 * query on the preview). The page puts its two actions, Earlier agents and Close,
 * in the title bar, and every other page draws Close at the far right of its
 * header: so in that row the actions must come AFTER the chapters, not between
 * the title and the first chapter, and the eight chapters must fit beside them.
 *
 * jsdom lays nothing out, so these read the stylesheet's own rule text for the
 * short layout (the one place the order and the sizes are written); the layout
 * itself is measured in a browser by the page check (tests/e2e/cloud-agents.spec.ts,
 * at 1280 by 720 with two saved agents: Close is the rightmost control of the
 * header and the chapter strip does not scroll).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const FOLDER = resolve(__dirname, '../../../../src/renderer/components/orchestration-preview')
const css = readFileSync(resolve(FOLDER, 'orchestration-preview.css'), 'utf8')
const tsx = readFileSync(resolve(FOLDER, 'OrchestrationPreview.tsx'), 'utf8')

/** The rules of the short layout's container query, by selector (the text between the braces). */
function shortLayout(): Map<string, string> {
  const open = css.indexOf('@container preview (height < 710px) and (width >= 790px) {')
  expect(open, 'the short layout\'s container query').toBeGreaterThan(-1)
  const body = css.slice(css.indexOf('{', open) + 1)
  const rules = new Map<string, string>()
  // The query ends at the first line that starts with a closing brace.
  const end = body.search(/\n\}/)
  for (const m of body.slice(0, end).matchAll(/([^{}\n]+?)\s*\{([^{}]*)\}/g)) rules.set(m[1].trim(), (rules.get(m[1].trim()) ?? '') + m[2])
  return rules
}
const rule = (selector: string): string => shortLayout().get(selector) ?? ''
const prop = (body: string, name: string): string | undefined => new RegExp('(?:^|;)\\s*' + name + ':([^;]+)').exec(body)?.[1].trim()

describe('the one-row header of a short pane', () => {
  it('takes the title bar\'s own box away, so its children sit in the header\'s row beside the chapter strip', () => {
    expect(prop(rule('.nc .nc-bar'), 'display')).toBe('contents')
  })

  it('draws the chapter strip before the actions: the title, the strip, then Earlier agents and Close at the end', () => {
    const strip = Number(prop(rule('.nc .nc-chapters'), 'order'))
    const actions = Number(prop(rule('.nc .nc-bar-end'), 'order'))
    expect(strip).toBeGreaterThan(0)
    expect(actions).toBeGreaterThan(strip)
  })

  it('carries the bar\'s padding, gap and rule on the header itself, which the title bar no longer has', () => {
    const header = rule('.nc .nc-header')
    expect(prop(header, 'display')).toBe('flex')
    expect(prop(header, 'gap')).toBeTruthy()
    expect(prop(header, 'padding-inline')).toBeTruthy()
    expect(prop(header, 'border-bottom')).toMatch(/var\(--rule\)/)
    expect(prop(rule('.nc .nc-chapters'), 'border-bottom')).toBe('0')
  })

  it('gives the title room for two lines in the app\'s Inter, not three (the title is 132 px wide on two)', () => {
    expect(parseFloat(prop(rule('.nc .nc-bar h1'), 'max-width')!)).toBeGreaterThanOrEqual(132)
  })

  it('shows the Guide chip as its icon alone, named by its label, so the strip keeps the room', () => {
    expect(prop(rule('.nc .nc-guide-label'), 'display')).toBe('none')
    expect(tsx).toMatch(/className="nc-guide"[\s\S]*?aria-label=\{ui\.guide\}/)
    expect(tsx).toMatch(/<span className="nc-guide-label">\{ui\.guide\}<\/span>/)
  })

  it('has no margin pushing the actions off the strip, and keeps its hairline (tightened) so Earlier agents is not a ninth chapter', () => {
    expect(prop(rule('.nc .nc-bar-end'), 'margin-left')).toBe('0')
    expect(prop(rule('.nc .nc-bar-end::before'), 'display')).not.toBe('none')
    expect(parseFloat(prop(rule('.nc .nc-bar-end::before'), 'margin-right')!)).toBeLessThanOrEqual(2)
  })
})

describe('the header\'s actions in the tall layout', () => {
  it('are set apart from the "Guided walkthrough" label by a hairline, so they do not read as a second label', () => {
    expect(css).toMatch(/\.nc \.nc-bar-end::before\s*\{[^}]*width:1px[^}]*background:var\(--rule\)/)
  })
})
