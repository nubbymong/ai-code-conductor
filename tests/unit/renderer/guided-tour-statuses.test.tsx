// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2): the guided tour names the Statuses button, anchored on it, after Help (the plan's place for it: the rail's steps first, then the title bar, then the hand-off).
 * A tour step the tour could not anchor is skipped (the other steps rely on that), so the button has to carry the anchor
 * the step looks for; and the step's words say what a person needs: the statuses are folded into one button, news slides
 * out, and a pin keeps a group on the bar.
 *
 * Mutants this must catch: the step missing; the button without its anchor; the step placed before Help.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: GuidedTour } = await import('../../../src/renderer/components/GuidedTour')
const { StatusesButton } = await import('../../../src/renderer/components/statuses/StatusesButton')

describe('the guided tour: the Statuses button', () => {
  let container: HTMLDivElement
  let root: Root
  const anchors: HTMLElement[] = []

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    while (anchors.length) anchors.pop()!.remove()
  })

  const anchor = (name: string): HTMLElement => {
    const el = document.createElement('div')
    el.setAttribute('data-tour', name)
    document.body.appendChild(el)
    anchors.push(el)
    return el
  }
  const next = () => [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Next'))!
  const title = () => container.querySelector('[role="dialog"] h2, [role="dialog"] [data-tour-title]')?.textContent ?? container.textContent ?? ''

  it('the button is the anchor the step looks for', () => {
    act(() => {
      root.render(React.createElement(StatusesButton, { dot: { tone: 'ok', word: null }, open: false, flyoutId: 'f', onToggle: () => {}, buttonRef: { current: null } }))
    })
    expect(container.querySelector('[data-testid="status-button"]')!.getAttribute('data-tour')).toBe('statuses')
  })

  it('the tour stops at the button after Settings and Help, and says what it holds', () => {
    anchor('nav-settings')
    anchor('statuses')
    anchor('help-button')
    act(() => { root.render(React.createElement(GuidedTour, { onCreateConfig: () => {}, onClose: () => {} })) })
    // Welcome, Settings, Help, Statuses, Ready.
    expect(container.textContent).toContain('1 of 5')
    act(() => { next().click() })
    expect(container.textContent).toContain('Change anything, anytime')
    act(() => { next().click() })
    expect(container.textContent).toContain('Help lives here')
    act(() => { next().click() })
    const text = container.textContent ?? ''
    expect(text).toContain('4 of 5')
    expect(text).toMatch(/slides out/i)
    expect(text).toMatch(/pin/i)
    expect(title()).toBeTruthy()
  })

  it('the step is skipped, as the others are, when the button is not on the screen', () => {
    anchor('nav-settings')
    anchor('help-button')
    act(() => { root.render(React.createElement(GuidedTour, { onCreateConfig: () => {}, onClose: () => {} })) })
    expect(container.textContent).toContain('1 of 4')
  })
})
