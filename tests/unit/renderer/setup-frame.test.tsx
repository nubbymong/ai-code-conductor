// @vitest-environment jsdom
/** 2.1.3-beta.45, the frame of the short setup: heading, one line, the dots, Back and Next; Tab stays in, Escape does nothing. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import React, { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).window.electronPlatform = 'win32'
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronAPI = { window: { isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => {}, minimize() {}, maximize() {}, close() {} } }

const { SetupPage } = await import('../../../src/renderer/setup/SetupPage')
type Props = React.ComponentProps<typeof SetupPage>

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const onNext = vi.fn()
const onHeldPress = vi.fn()
const onBack = vi.fn()
beforeEach(() => { onNext.mockClear(); onHeldPress.mockClear(); onBack.mockClear() })

async function show(extra: Partial<Props> = {}) {
  await act(async () => {
    root.render(
      <SetupPage id="sessions" heading="Your sessions" line="A line." step={2} steps={7} onBack={onBack} onNext={onNext} {...extra}>
        <button type="button">Own control</button>
        <input aria-label="A field" />
        <div data-testid="plain">words</div>
      </SetupPage>,
    )
  })
}
const q = <T extends Element>(s: string) => container.querySelector<T>(s) as T
const key = async (el: Element, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  await act(async () => { el.dispatchEvent(e) })
  return e
}

describe('the setup page', () => {
  it('has the heading, one line, its place in the dots, Back and Next', async () => {
    await show()
    expect(q('h1').textContent).toBe('Your sessions')
    expect(q('[data-testid="setup-line"]').textContent).toBe('A line.')
    const dots = q('[data-testid="setup-steps"]')
    expect(dots.getAttribute('aria-label')).toBe('Page 2 of 7')
    expect(dots.querySelectorAll('i')).toHaveLength(7)
    expect(dots.querySelectorAll('i.on')).toHaveLength(1)
    expect(Array.from(dots.querySelectorAll('i'))[1].className).toBe('on')
    await act(async () => { q<HTMLButtonElement>('[data-testid="setup-back"]').click() })
    expect(onBack).toHaveBeenCalledTimes(1)
    await act(async () => { q<HTMLButtonElement>('[data-testid="setup-next"]').click() })
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('has the window\'s own buttons', async () => {
    await show()
    expect(q('[data-testid="window-controls"]')).not.toBeNull()
    expect(q('[aria-label="Close window"]')).not.toBeNull()
  })

  it('on a Mac keeps its mark and name clear of the system\'s own window buttons, as drawn', async () => {
    const top = () => q<HTMLElement>('.setup-top')
    await show()
    expect(top().classList.contains('setup-top-mac')).toBe(false)
    ;(window as unknown as { electronPlatform: string }).electronPlatform = 'darwin'
    try {
      act(() => root.unmount())
      root = createRoot(container)
      await show()
      expect(top().classList.contains('setup-top-mac')).toBe(true)
    } finally {
      ;(window as unknown as { electronPlatform: string }).electronPlatform = 'win32'
    }
    const css = readFileSync(path.resolve(__dirname, '../../../src/renderer/setup/setup.css'), 'utf8')
    expect(css).toContain('.setup-root .setup-top-mac { padding-left: 92px; }')
  })

  // The frame is fixed and hides its overflow, so a page taller than the window must scroll inside it,
  // or the footer's buttons would be pushed out of reach. jsdom lays nothing out: the rule itself is pinned.
  it('a page taller than the window scrolls between the top bar and the footer', () => {
    const css = readFileSync(path.resolve(__dirname, '../../../src/renderer/setup/setup.css'), 'utf8')
    const rule = css.match(/\.setup-root \.setup-scroll \{([^}]*)\}/)![1]
    expect(rule).toContain('min-height: 0')
    expect(rule).toContain('overflow-y: auto')
    expect(rule).not.toContain('justify-content: center')
  })

  it('has no Back on the first page', async () => {
    await show({ onBack: undefined })
    expect(container.querySelector('[data-testid="setup-back"]')).toBeNull()
  })

  it('a held Next says so and only asks why', async () => {
    await show({ held: true, onHeldPress })
    const next = q<HTMLButtonElement>('[data-testid="setup-next"]')
    expect(next.getAttribute('aria-disabled')).toBe('true')
    expect(next.disabled).toBe(false)
    await act(async () => { next.click() })
    expect(onHeldPress).toHaveBeenCalledTimes(1)
    expect(onNext).not.toHaveBeenCalled()
  })

  it('Enter presses the main button, unless the press is on a control of its own', async () => {
    await show()
    await key(q('[data-testid="plain"]'), 'Enter')
    expect(onNext).toHaveBeenCalledTimes(1)
    for (const el of [q('button'), q('input')]) await key(el, 'Enter')
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('Escape does nothing and reaches nothing behind it', async () => {
    await show()
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    const e = await key(q('input'), 'Escape')
    window.removeEventListener('keydown', behind)
    expect(e.defaultPrevented).toBe(true)
    expect(behind).not.toHaveBeenCalled()
    expect(q('h1').textContent).toBe('Your sessions')
    expect(onNext).not.toHaveBeenCalled()
  })

  it('opens with focus on its heading, or on what the page names', async () => {
    await show()
    expect(document.activeElement).toBe(q('h1'))
    function Named() {
      const ref = useRef<HTMLInputElement>(null)
      return (
        <SetupPage id="name" heading="Name this computer" step={6} steps={7} onNext={onNext} focusRef={ref} selectOnFocus>
          <input ref={ref} defaultValue="STUDIO" />
        </SetupPage>
      )
    }
    await act(async () => { root.render(<Named />) })
    const field = q<HTMLInputElement>('input')
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 6])
  })

  it('keeps Tab inside it', async () => {
    await show()
    const stops = Array.from(container.querySelectorAll<HTMLElement>('button, input'))
    stops[stops.length - 1].focus()
    const e = await key(stops[stops.length - 1], 'Tab')
    expect(e.defaultPrevented).toBe(true)
    expect(container.contains(document.activeElement)).toBe(true)
  })
})
