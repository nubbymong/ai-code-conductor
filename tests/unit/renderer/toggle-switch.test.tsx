// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import ToggleSwitch from '../../../src/renderer/components/github/config/ToggleSwitch'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function render(ui: React.ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return { container, unmount: () => { act(() => root.unmount()); container.remove() } }
}

describe('ToggleSwitch', () => {
  it('renders a switch role with checked state', () => {
    const r = render(<ToggleSwitch state="on" onToggle={() => {}} label="CI" />)
    const sw = r.container.querySelector('[role="switch"]')!
    expect(sw.getAttribute('aria-checked')).toBe('true')
    expect(sw.getAttribute('aria-label')).toBe('CI')
    r.unmount()
  })
  // 2.1.3-beta.39 (Agent tools page v2): a switch beside a visible name is
  // named by that element (aria-labelledby), not by a copy of its text.
  it('labelledBy names the switch by an element on the page, and then carries no aria-label', () => {
    const r = render(<div><span id="the-name">Vision</span><ToggleSwitch state="on" onToggle={() => {}} label="Vision" labelledBy="the-name" /></div>)
    const sw = r.container.querySelector('[role="switch"]')!
    expect(sw.getAttribute('aria-labelledby')).toBe('the-name')
    expect(sw.hasAttribute('aria-label')).toBe(false)
    r.unmount()
    const plain = render(<ToggleSwitch state="on" onToggle={() => {}} label="CI" />)
    const sw2 = plain.container.querySelector('[role="switch"]')!
    expect(sw2.getAttribute('aria-label')).toBe('CI')
    expect(sw2.hasAttribute('aria-labelledby')).toBe(false)
    plain.unmount()
  })

  it('mixed state exposes aria-checked="mixed"', () => {
    const r = render(<ToggleSwitch state="mixed" onToggle={() => {}} label="x" />)
    expect(r.container.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('mixed')
    r.unmount()
  })
  it('click fires onToggle once', () => {
    const onToggle = vi.fn()
    const r = render(<ToggleSwitch state="off" onToggle={onToggle} label="x" />)
    act(() => {
      r.container.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onToggle).toHaveBeenCalledTimes(1)
    r.unmount()
  })
  it('disabled blocks onToggle and sets the native disabled attribute', () => {
    const onToggle = vi.fn()
    const r = render(<ToggleSwitch state="off" onToggle={onToggle} label="x" disabled />)
    const btn = r.container.querySelector('button')!
    // jsdom's dispatchEvent bypasses native disabled-button click suppression,
    // so the dispatch below exercises the handler guard; the attribute
    // assertion covers the native path real browsers and keyboards rely on.
    expect(btn.hasAttribute('disabled')).toBe(true)
    act(() => {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onToggle).not.toHaveBeenCalled()
    r.unmount()
  })
  it('draws the strong keyboard focus ring on every track state: a 2px full-strength ring set off from the track', () => {
    // The 1px 50% ring it had was invisible against the blue "on" track (VM
    // capture at 38cbc9d7); the ring itself is pinned in token-contrast.test.ts.
    for (const state of ['on', 'off', 'mixed'] as const) {
      const r = render(<ToggleSwitch state={state} onToggle={() => {}} label="x" />)
      const cls = r.container.querySelector('button')!.className
      expect(cls, state).toContain('focus-ring-strong')
      expect(cls, state).not.toMatch(/focus-visible:ring|focus:outline-none/)
      r.unmount()
    }
  })
  // 2.1.3-beta.39 (Agent tools): an off track is 1.25:1 against the tray it
  // sits on, so it read only by its knob. The off state draws a 1px ring, a
  // box-shadow (so the outline focus ring is untouched and nothing moves; the
  // track stays 34 by 19), in one token; on and mixed draw none. The token's
  // contrast is pinned in token-contrast.test.ts, beside the focus ring's.
  it('the off track draws the 1px ring; on and mixed draw none', () => {
    const has = (state: 'on' | 'off' | 'mixed') => {
      const r = render(<ToggleSwitch state={state} onToggle={() => {}} label="x" />)
      const cls = r.container.querySelector('button')!.className.split(/\s+/)
      r.unmount()
      return cls.includes('switch-off-ring')
    }
    expect(has('off')).toBe(true)
    expect(has('on')).toBe(false)
    expect(has('mixed')).toBe(false)
  })

  it('the ring is an inset 1px box-shadow in its own token, and the track keeps its size', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const rule = css.match(/\.switch-off-ring\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(rule.replace(/\s+/g, ' ').trim()).toBe('box-shadow: inset 0 0 0 1px var(--switch-off-ring);')
    const r = render(<ToggleSwitch state="off" onToggle={() => {}} label="x" />)
    const cls = r.container.querySelector('button')!.className
    expect(cls).toContain('w-[34px]')
    expect(cls).toContain('h-[19px]')
    // The focus ring is an outline, so the two never share a property.
    expect(cls).toContain('focus-ring-strong')
    r.unmount()
  })
})
