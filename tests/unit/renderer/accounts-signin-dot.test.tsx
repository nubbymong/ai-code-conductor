// @vitest-environment jsdom
// 2.1.3-beta.33's VM review of the candidate, finding 7: the Accounts card's
// sign-in dot said its state by colour alone (a green, amber or red fill), so
// a user who cannot tell those colours apart could not read it. The approved
// Accounts page v2 (its .dot rules) draws the state by shape as well: a green
// ring signed in, a half-filled ring soon to end, a filled red dot with a
// soft halo signed out, a dashed ring while it is not known. The dot is drawn
// by styles.css (.signin-dot by its data-tone), with no fill of its own.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { SignInDot } from '../../../src/renderer/components/accounts/AccountCard'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
/** The declarations of the one top-level rule whose selector is exactly `sel`. */
const rule = (sel: string): string => {
  const at = CSS.indexOf(`\n${sel} {`)
  expect(at, `no "${sel}" rule`).toBeGreaterThan(-1)
  return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at)).trim()
}
const TONES = ['plain', 'warning', 'danger', 'muted'] as const

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
afterEach(() => { act(() => root.unmount()); container.remove() })

describe('the sign-in dot says its state by shape, not colour alone (VM review, finding 7)', () => {
  it('is drawn by the stylesheet, by its tone, with no fill of its own; its words stay its name', () => {
    for (const tone of TONES) {
      act(() => root.render(<SignInDot cell={{ text: 'Until 22 Dec', tone }} />))
      const dot = container.querySelector('[data-testid="accounts-signin-dot"]') as HTMLElement
      expect(dot.classList.contains('signin-dot'), tone).toBe(true)
      expect(dot.dataset.tone).toBe(tone)
      expect(dot.style.background, tone).toBe('')
      expect(dot.style.boxShadow, tone).toBe('')
      expect(dot.getAttribute('aria-label')).toBe('Sign-in: Until 22 Dec')
    }
  })

  it('a ring signed in, half filled soon to end, filled with a halo signed out, dashed when not known (mockup v2 .dot)', () => {
    const base = rule('.signin-dot')
    const plain = rule('.signin-dot[data-tone="plain"]')
    const warning = rule('.signin-dot[data-tone="warning"]')
    const danger = rule('.signin-dot[data-tone="danger"]')
    // Not known (muted): the base rule, a dashed ring with nothing inside.
    expect(base).toContain('border: 1.5px dashed var(--text-muted)')
    expect(base).toContain('background: transparent')
    // Signed in: a solid green ring, still empty.
    expect(plain).toBe('border: 1.5px solid var(--color-green);')
    // Soon to end: a ring, its lower half filled.
    expect(warning).toContain('border: 1.5px solid')
    expect(warning).toMatch(/background-image: linear-gradient\(180deg, transparent 0 50%, \S+ 50% 100%\)/)
    // Signed out: filled, with a soft halo.
    expect(danger).toContain('background: var(--color-red)')
    expect(danger).toMatch(/box-shadow: 0 0 0 2\.5px /)
    // Four shapes, so no two tones draw alike.
    expect(new Set([base, plain, warning, danger]).size).toBe(4)
  })
})
