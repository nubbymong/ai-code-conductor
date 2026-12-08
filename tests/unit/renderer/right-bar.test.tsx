// @vitest-environment jsdom
/**
 * 2.1.3-beta.31, lane L14 (nubbymong/aicc_planning#534): the shared right
 * bar's shell and its close, in the three modes the Accounts page opens it in
 * (details, add account, a view's editor), as the approved v3 mockup draws
 * them.
 *
 * Pinned:
 *  - 352 px and fixed: no drag handle, no width it can be pulled to;
 *  - the GitHub panel's shell: the raised surface, its hairline, the
 *    identity colour down the left edge for an account and none for a view,
 *    the entrance the GitHub panel plays;
 *  - each mode's head: the colour chip (details, add) or the view's mark, the
 *    title, the head's own controls before the close;
 *  - close: the button (named per mode), and Escape from inside the bar
 *    unless a control inside already answered it;
 *  - a section's heading with its count beside it and its reading at the end.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { RightBar, RightBarSection, RIGHT_BAR_WIDTH, type RightBarProps } from '../../../src/renderer/components/RightBar'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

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

const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
function draw(props: Partial<RightBarProps> & Pick<RightBarProps, 'mode'>, children?: ReactNode) {
  const onClose = props.onClose ?? vi.fn()
  act(() => {
    root.render(createElement(RightBar, { title: 'Work', onClose, ...props }, children))
  })
  return { bar: q('right-bar')!, onClose: onClose as ReturnType<typeof vi.fn> }
}
function key(target: Element, k: string, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  act(() => { target.dispatchEvent(e) })
  return e
}

describe('the right bar\'s shell', () => {
  it('is 352 px and fixed: nothing to drag, nothing to pull it to', () => {
    const { bar } = draw({ mode: 'details', accent: '#3ba8d4' })
    expect(RIGHT_BAR_WIDTH).toBe(352)
    expect([bar.style.width, bar.style.minWidth, bar.style.maxWidth]).toEqual(['352px', '352px', '352px'])
    expect(bar.className).toMatch(/\bshrink-0\b/)
    expect(container.querySelector('.cursor-col-resize')).toBeNull()
    expect(container.querySelector('[class*="resize"]')).toBeNull()
  })

  it('is the GitHub panel\'s shell: raised surface, its hairline, its entrance', () => {
    const { bar } = draw({ mode: 'details', accent: '#3ba8d4' })
    expect(bar.tagName).toBe('ASIDE')
    expect(bar.style.background).toBe('var(--surface-raised)')
    expect(bar.style.borderColor).toBe('var(--border-subtle)')
    expect(bar.className).toMatch(/\bborder-l\b/)
    expect(bar.className).toMatch(/\bgh-panel-in\b/)
    expect(bar.style.boxShadow.startsWith('var(--shadow-raised), var(--highlight-inset)')).toBe(true)
  })

  it('wears the account\'s colour down its left edge, and none for a view', () => {
    expect(draw({ mode: 'details', accent: '#46b56e' }).bar.style.boxShadow)
      .toContain('inset 2px 0 0 color-mix(in srgb, #46b56e 45%, transparent)')
    expect(draw({ mode: 'add', accent: '#ef5f7e' }).bar.style.boxShadow)
      .toContain('inset 2px 0 0 color-mix(in srgb, #ef5f7e 45%, transparent)')
    expect(draw({ mode: 'view', title: 'Plenty left', accent: '#46b56e' }).bar.style.boxShadow)
      .toContain('inset 2px 0 0 color-mix(in srgb, transparent 45%, transparent)')
  })

  it('scrolls its body under a head that stays', () => {
    draw({ mode: 'details', accent: '#3ba8d4' }, createElement('p', { 'data-testid': 'inside' }, 'Usage'))
    const body = q('right-bar-body')!
    expect(body.className).toMatch(/\boverflow-y-auto\b/)
    expect(body.contains(q('inside'))).toBe(true)
    expect(container.querySelector('header')!.className).toMatch(/\bshrink-0\b/)
  })
})

describe('each mode\'s head', () => {
  it('details: the account\'s chip, its name, the head\'s own controls, then Close details', () => {
    const more = createElement('button', { type: 'button', 'aria-label': 'More actions', 'data-testid': 'more' }, '...')
    const { bar } = draw({ mode: 'details', title: 'Client A', accent: '#46b56e', actions: more })
    expect(bar.getAttribute('aria-label')).toBe('Details')
    expect(q('right-bar-chip')!.style.background).toBe('rgb(70, 181, 110)')
    expect(q('right-bar-title')!.textContent).toBe('Client A')
    const buttons = [...container.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label'))
    expect(buttons).toEqual(['More actions', 'Close details'])
    expect(q('right-bar-view-mark')).toBeNull()
  })

  it('add account: the colour picked so far, and Close', () => {
    const { bar } = draw({ mode: 'add', title: 'Add account', accent: '#ef5f7e' })
    expect(bar.getAttribute('aria-label')).toBe('Add account')
    expect(q('right-bar-chip')).not.toBeNull()
    expect(q('right-bar-close')!.getAttribute('aria-label')).toBe('Close')
  })

  it('a view: the view\'s mark, never a colour chip, and Close', () => {
    const { bar } = draw({ mode: 'view', title: 'Plenty left', accent: '#46b56e' })
    expect(bar.getAttribute('aria-label')).toBe('View')
    expect(q('right-bar-view-mark')).not.toBeNull()
    expect(q('right-bar-chip')).toBeNull()
    expect(q('right-bar-title')!.textContent).toBe('Plenty left')
    expect(q('right-bar-close')!.getAttribute('aria-label')).toBe('Close')
  })

  it('a long name ends in an ellipsis and keeps itself in the tooltip', () => {
    const long = 'A very long account name that does not fit in the head of the bar'
    draw({ mode: 'details', title: long, accent: '#3ba8d4' })
    expect(q('right-bar-title')!.className).toMatch(/\btruncate\b/)
    expect(q('right-bar-title')!.getAttribute('title')).toBe(long)
  })

  it('a page may name the bar and its close in its own words', () => {
    const { bar } = draw({ mode: 'details', label: 'Machine details', closeLabel: 'Close machine details' })
    expect(bar.getAttribute('aria-label')).toBe('Machine details')
    expect(q('right-bar-close')!.getAttribute('aria-label')).toBe('Close machine details')
  })

  // 2.1.3-beta.32, lane L6 (the approved mockup "Accounts and Machines" v3):
  // the Machines page's two modes.
  it('a machine: its state\'s dot before its name, in place of a chip, its state\'s word after it, quiet; the head\'s controls, then Close', () => {
    const dot = createElement('span', { 'data-testid': 'dot', role: 'img', 'aria-label': 'Reachable' })
    const more = createElement('button', { type: 'button', 'aria-label': 'Actions', 'data-testid': 'more' }, '...')
    const { bar } = draw({ mode: 'machine', title: 'build-box', lead: dot, stateWord: 'Reachable', actions: more, accent: '#46b56e' })
    expect(bar.getAttribute('aria-label')).toBe('Machine')
    expect(q('right-bar-lead')!.contains(q('dot'))).toBe(true)
    expect(q('right-bar-chip')).toBeNull()
    const head = [...container.querySelectorAll('header [data-testid]')].map((e) => e.getAttribute('data-testid'))
    expect(head.indexOf('right-bar-lead')).toBeLessThan(head.indexOf('right-bar-title'))
    expect(head.indexOf('right-bar-title')).toBeLessThan(head.indexOf('right-bar-state'))
    expect(q('right-bar-state')!.textContent).toBe('Reachable')
    // R2 of the approved mockup v3: lavender over muted (.rb-state).
    expect(q('right-bar-state')!.style.color).toBe('color-mix(in srgb, var(--color-lavender) 70%, var(--text-muted))')
    const buttons = [...container.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label'))
    expect(buttons).toEqual(['Actions', 'Close'])
  })

  it('add a machine: its title, no lead and no state word, and Close', () => {
    const { bar } = draw({ mode: 'add-machine', title: 'Add a machine' })
    expect(bar.getAttribute('aria-label')).toBe('Add a machine')
    expect(q('right-bar-lead')).toBeNull()
    expect(q('right-bar-state')).toBeNull()
    expect(q('right-bar-close')!.getAttribute('aria-label')).toBe('Close')
  })
})

describe('closing the bar', () => {
  it('the close button closes it, once', () => {
    const { onClose } = draw({ mode: 'details', accent: '#3ba8d4' })
    act(() => { q('right-bar-close')!.click() })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Escape from a field inside the bar closes it', () => {
    const { onClose } = draw({ mode: 'add', title: 'Add account' }, createElement('input', { 'data-testid': 'name' }))
    const e = key(q('name')!, 'Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(e.defaultPrevented).toBe(true)
  })

  it('an Escape a control inside already answered is left alone', () => {
    const menu = createElement('div', {
      'data-testid': 'menu',
      tabIndex: -1,
      onKeyDown: (e: ReactKeyboardEvent) => { if (e.key === 'Escape') e.preventDefault() },
    })
    const { onClose } = draw({ mode: 'details', accent: '#3ba8d4' }, menu)
    key(q('menu')!, 'Escape')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('other keys, and an Escape that ends a composition, do not close it', () => {
    const { onClose } = draw({ mode: 'view', title: 'Plenty left' }, createElement('input', { 'data-testid': 'name' }))
    key(q('name')!, 'Enter')
    key(q('name')!, 'x')
    key(q('name')!, 'Escape', { isComposing: true })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('an Escape outside the bar is not the bar\'s', () => {
    const { onClose } = draw({ mode: 'details', accent: '#3ba8d4' })
    key(document.body, 'Escape')
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('a section of the bar', () => {
  it('a heading, its count beside it, its reading at the far end', () => {
    act(() => {
      root.render(createElement(RightBar, { mode: 'details', title: 'Work', accent: '#3ba8d4', onClose: () => {} },
        createElement(RightBarSection, { heading: 'Usage', aside: 'Last reading 12 min ago', testId: 's1' }, 'chart'),
        createElement(RightBarSection, { heading: 'Running', count: 3, testId: 's2' }, 'rows'),
        createElement(RightBarSection, { testId: 's3' }, 'Throwaway account'),
      ))
    })
    const [usage, running, plain] = ['s1', 's2', 's3'].map((id) => q(id)!)
    expect(usage.querySelector('h3')!.textContent).toBe('UsageLast reading 12 min ago')
    expect((usage.querySelector('h3')!.lastElementChild as HTMLElement).className).toMatch(/\bml-auto\b/)
    expect(running.querySelector('h3')!.textContent).toBe('Running3')
    expect((running.querySelector('h3')!.lastElementChild as HTMLElement).className).not.toMatch(/\bml-auto\b/)
    expect(plain.querySelector('h3')).toBeNull()
    // A hairline between sections, none above the first.
    for (const s of [usage, running, plain]) expect(s.className).toMatch(/\bborder-t\b.*\bfirst:border-t-0\b/)
  })
})
