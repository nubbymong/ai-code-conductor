// @vitest-environment jsdom
/**
 * The joined groups' sizes and motion (2.1.3-beta.33, lane V3, the review
 * round of the window chrome; the approved "Sidebar and title bar" mockup v8,
 * canvas 5b62f2d2c19a90a247b94b0e, its .jg, .jg-part, .jg-word and
 * .jg-part[data-gone] rules). Owner rule: gentle transitions, nothing jumps.
 *  - A group is at most 560 px and a part 280 px, so a long machine or
 *    account name ends in an ellipsis instead of pushing the groups after it
 *    out of the header (which clips) at the narrowest window.
 *  - A part's word is always there: it eases open when the part has a word,
 *    and shut again with its last word when it has none (ui/Cap.tsx CapWord).
 *  - A part that is there only while it has something to say (the title
 *    bar's API) eases shut and open in its place (data-gone).
 *  - An action (Sign in, Configure) eases in as it appears, one run.
 *  - A grey "not known yet" dot breathes a few times while it is read, then
 *    rests (a progress signal, lib/windowMotion.ts); none under reduced
 *    motion, where --m is 0ms and every ease above is at once.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { CapWord, CapPart, CapAction } = await import('../../../src/renderer/components/ui/Cap')
const { PROGRESS_SIGNALS, ASKING_SIGNALS } = await import('../../../src/renderer/lib/windowMotion')

const CSS = readFileSync(resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** `css` with every at-rule block (@media, @keyframes, @property) taken out. */
function topLevel(css: string): string {
  let out = ''
  for (let i = 0; i < css.length; i++) {
    if (css[i] !== '@') { out += css[i]; continue }
    let j = css.indexOf('{', i)
    const semi = css.indexOf(';', i)
    if (j < 0 || (semi >= 0 && semi < j)) { i = semi < 0 ? css.length : semi; continue }
    let depth = 1
    for (j++; j < css.length && depth > 0; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0
    i = j - 1
  }
  return out
}

/** The declarations of every rule of `css` whose selector list is exactly
 *  `sel`: by default the stylesheet's top-level rules, outside any @media. */
function rule(sel: string, css = topLevel(CSS)): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().replace(/\s+/g, ' ') !== sel) continue
    for (const d of m[2].split(';')) {
      const at = d.indexOf(':')
      if (at > 0) out.set(d.slice(0, at).trim(), d.slice(at + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return out
}
/** The same, inside the reduced-motion media query. */
function reduced(sel: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of CSS.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?\})\s*\}/g)) {
    for (const [k, v] of rule(sel, m[1])) out.set(k, v)
  }
  return out
}

describe('the caps on a group and a part (mockup v8: .jg max-width 560px, .jg-part 280px)', () => {
  it('a group is at most 560 px and a part 280 px; the name gives way, with an ellipsis', () => {
    expect(rule('.cap').get('max-width')).toBe('560px')
    expect(rule('.cap').get('overflow')).toBe('hidden')
    expect(rule('.cap-part').get('max-width')).toBe('280px')
    const name = rule('.cap-name')
    expect(name.get('min-width')).toBe('0')
    expect(name.get('overflow')).toBe('hidden')
    expect(name.get('text-overflow')).toBe('ellipsis')
  })

  // 2.1.3-beta.33's VM review of the candidate, finding 4: on the 10px line
  // box the .cap's line-height: 1 gives it, the name's clip cut the tail of
  // a p in "example.dev", and would hide an underscore.
  it('the name\'s line box is taller than its 10px text, inside the 18px pill, so a descender is not cut', () => {
    const name = rule('.cap-name')
    expect(rule('.cap').get('font-size')).toBe('10px')
    expect(rule('.cap').get('height')).toBe('18px')
    const lh = parseFloat(name.get('line-height') ?? '0')
    expect(lh).toBeGreaterThanOrEqual(13)
    expect(lh).toBeLessThanOrEqual(18)
    expect(name.get('text-overflow')).toBe('ellipsis')
  })

  // The review of that fix: a state's word (partial, degraded, Restarting) sits
  // in the same pill, clipped by the same overflow, on the same 10px line box.
  it('the state word\'s line box is taller than its 10px text too, so its descenders are not cut either', () => {
    const word = rule('.cap-word')
    expect(word.get('overflow')).toBe('hidden')
    const lh = parseFloat(word.get('line-height') ?? '0')
    expect(lh).toBeGreaterThanOrEqual(13)
    expect(lh).toBeLessThanOrEqual(18)
    expect(lh).toBe(parseFloat(rule('.cap-name').get('line-height') ?? '0'))
  })

  it('a long name is drawn in the part\'s name, the box that gives way', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const long = 'a-machine-with-a-very-long-name-that-would-push-everything-after-it-off-the-header'
    act(() => { root.render(<CapPart name={long} s="ok" testId="p" />) })
    const part = container.querySelector('[data-testid="p"]') as HTMLElement
    expect(part.className).toBe('cap-part')
    expect(part.querySelector('.cap-name')?.textContent).toBe(long)
    act(() => { root.unmount() })
    container.remove()
  })
})

describe('a state\'s word eases in and out (CapWord, mockup v8 .jg-word)', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  const word = () => container.querySelector('.cap-word') as HTMLElement

  it('is always there: shut with no word, open with one, and shut again keeping its last word', () => {
    act(() => { root.render(<CapWord word={null} />) })
    expect(word()).not.toBeNull()
    expect(word().hasAttribute('data-on')).toBe(false)
    expect(word().getAttribute('aria-hidden')).toBe('true')
    expect(word().textContent).toBe('')
    act(() => { root.render(<CapWord word="expired" />) })
    expect(word().hasAttribute('data-on')).toBe(true)
    expect(word().hasAttribute('aria-hidden')).toBe(false)
    expect(word().textContent).toBe('expired')
    // Fine again: it shuts with the word it had, so its width eases to none.
    act(() => { root.render(<CapWord word={undefined} />) })
    expect(word().hasAttribute('data-on')).toBe(false)
    expect(word().getAttribute('aria-hidden')).toBe('true')
    expect(word().textContent).toBe('expired')
    act(() => { root.render(<CapWord word="signed out" />) })
    expect(word().textContent).toBe('signed out')
  })

  it('a part keeps its word in place across a change of state, so the part eases', () => {
    act(() => { root.render(<CapPart name="claude.ai" s="warn" tone="warn" word="expired" testId="p" />) })
    const first = word()
    act(() => { root.render(<CapPart name="claude.ai" s="ok" testId="p" />) })
    // The same element: React kept it, so its CSS transition runs.
    expect(word()).toBe(first)
    expect(first.hasAttribute('data-on')).toBe(false)
  })

  it('shut, it takes back the gap before it; open, it eases its width, margin and opacity on --m', () => {
    const shut = rule('.cap-word')
    expect(shut.get('max-width')).toBe('0')
    expect(shut.get('margin-left')).toBe('-5px')
    expect(shut.get('opacity')).toBe('0')
    expect(shut.get('overflow')).toBe('hidden')
    for (const prop of ['max-width', 'margin', 'opacity']) expect(shut.get('transition')).toContain(`${prop} var(--m) var(--m-ease)`)
    const open = rule('.cap-word[data-on]')
    expect(open.get('max-width')).toBe('72px')
    expect(open.get('margin-left')).toBe('0')
    expect(open.get('opacity')).toBe('1')
  })
})

describe('a part there only while it has something to say eases in its place (v8 .jg-part[data-gone])', () => {
  it('gone: no width, no padding, no opacity, no press; a part eases each of those on --m', () => {
    const gone = rule('.cap-part[data-gone]')
    expect(gone.get('max-width')).toBe('0')
    expect(gone.get('padding')).toBe('0')
    expect(gone.get('opacity')).toBe('0')
    expect(gone.get('pointer-events')).toBe('none')
    const t = rule('.cap-part').get('transition') ?? ''
    for (const prop of ['max-width', 'padding', 'margin', 'opacity']) expect(t).toContain(`${prop} var(--m) var(--m-ease)`)
  })
})

describe('an action eases in as it appears', () => {
  it('one run on --m (at once under reduced motion), from nothing to its own size', () => {
    const anim = rule('.cap-act').get('animation') ?? ''
    expect(anim).toBe('cap-act-in var(--m) var(--m-ease)')
    expect(CSS).toMatch(/@keyframes cap-act-in \{ from \{ max-width: 0; padding: 0; margin-left: -5px; opacity: 0; \}/)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => { root.render(<CapAction label="Sign in" onPress={() => {}} testId="a" />) })
    expect(container.querySelector('[data-testid="a"]')?.className).toBe('cap-act')
    act(() => { root.unmount() })
    container.remove()
  })
})

describe('the grey "not known yet" dot breathes while it is read (v8 jg-wait)', () => {
  const sel = '.cap-part[data-s="wait"] .cap-dot'
  it('a few runs, then still: a progress signal; none under reduced motion', () => {
    expect(rule(sel).get('animation')).toBe('cap-wait 1.6s ease-in-out 4')
    expect(PROGRESS_SIGNALS[sel]).toBe(4)
    expect(reduced(sel).get('animation')).toBe('none')
    // It ends where it rests (its own opacity, 1).
    expect(CSS).toMatch(/@keyframes cap-wait \{ 0%, 100% \{ opacity: 1; \}/)
  })

  it('is not an asking signal: the window coming back does not start it again', () => {
    expect(Object.keys(ASKING_SIGNALS)).not.toContain(sel)
    expect(CSS).not.toContain(`html[data-window-motion='unfocused'] ${sel}`)
  })
})
