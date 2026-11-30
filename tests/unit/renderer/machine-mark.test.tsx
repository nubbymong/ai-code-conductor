// @vitest-environment jsdom
//
// The mark a Machines page card leads with (2.1.3-beta.23, aicc_planning#464;
// the approved mockup "machines-464"): one per system in a tile tinted with
// its hue, named for screen readers and on hover; greyed, and named so, for a
// machine that did not answer; a question mark in a dashed tile while the
// system is not known, and for any kind this build does not know. No mark
// carries an id, so many cards can show the same one. macOS is a neutral
// glyph, not Apple's logo (the owner's decision, 30 Nov 2026: Apple's
// trademark guidelines do not allow its logo without permission).
//
// PURE: the real component, rendered alone.
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { MACHINE_KINDS, type MachineKind } from '../../../src/shared/machine-kinds'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { MachineMark, MARK_LABELS } = await import('../../../src/renderer/components/MachineMark')

let container: HTMLDivElement
let root: Root
function render(node: React.ReactNode): HTMLElement {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root.render(<>{node}</>) })
  return container.querySelector('[data-testid="machine-mark"]') as HTMLElement
}
afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
})

describe('the mark for each kind of machine', () => {
  it('each kind draws its own mark, named for it', () => {
    const drawn = new Map<string, string>()
    for (const kind of MACHINE_KINDS) {
      const tile = render(<MachineMark kind={kind} />)
      expect(tile.dataset.kind).toBe(kind)
      expect(tile.getAttribute('role')).toBe('img')
      expect(tile.getAttribute('aria-label')).toBe(MARK_LABELS[kind])
      expect(tile.title).toBe(MARK_LABELS[kind])
      const svg = tile.querySelector('svg')!
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.innerHTML.length, kind).toBeGreaterThan(20)
      drawn.set(kind, svg.innerHTML)
      act(() => root.unmount())
      container.remove()
    }
    // No two kinds share a drawing.
    expect(new Set(drawn.values()).size).toBe(MACHINE_KINDS.length)
  })

  // An apple, however it is drawn, is a filled and curved silhouette: each
  // check below fails if one comes back, and the exact drawing is pinned too.
  it('macOS is a neutral glyph, never an apple: a laptop outline, nothing filled, no curve, named macOS', () => {
    const tile = render(<MachineMark kind="macos" />)
    expect(tile.getAttribute('aria-label')).toBe('macOS')
    expect(tile.title).toBe('macOS')
    const svg = tile.querySelector('svg')!
    expect(svg.innerHTML).toBe(
      '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
      + '<rect x="7" y="7.5" width="18" height="12.5" rx="1.6"></rect><path d="M3.8 24.2H28.2"></path></g>',
    )
    const shapes = [...svg.querySelectorAll('*')]
    for (const el of shapes) expect(['g', 'rect', 'path'], el.tagName).toContain(el.tagName)
    // Outlines only: nothing is filled.
    for (const el of shapes) if (el.hasAttribute('fill')) expect(el.getAttribute('fill'), el.tagName).toBe('none')
    // Straight lines only: no curve (C, S, Q, T or A) in any path.
    for (const p of svg.querySelectorAll('path')) expect(p.getAttribute('d')).toMatch(/^[MLHVZmlhvz\d\s.,-]+$/)
  })

  it('names each system as the card does', () => {
    expect(MARK_LABELS).toEqual({
      windows: 'Windows', macos: 'macOS', ubuntu: 'Ubuntu', rocky: 'Rocky Linux', debian: 'Debian', fedora: 'Fedora', pi: 'Raspberry Pi', linux: 'Linux', unknown: 'System not known yet',
    })
  })

  it('a machine that did not answer: greyed, and its name says so', () => {
    const tile = render(<MachineMark kind="ubuntu" dim />)
    expect(tile.getAttribute('aria-label')).toBe('Ubuntu, not reachable')
    expect(tile.dataset.dim).toBe('true')
    expect(tile.style.filter).toBe('grayscale(1)')
    expect(tile.style.opacity).toBe('0.7')
  })

  it('one not dimmed is in its own colour', () => {
    const tile = render(<MachineMark kind="ubuntu" />)
    expect(tile.dataset.dim).toBeUndefined()
    expect(tile.style.filter).toBe('')
    expect(tile.style.background).toContain('#e95420')
  })

  it('not known yet: a question mark in a dashed tile, never greyed; a kind this build does not know reads the same', () => {
    const tile = render(<MachineMark kind="unknown" dim />)
    expect(tile.style.border).toContain('dashed')
    expect(tile.getAttribute('aria-label')).toBe('System not known yet')
    expect(tile.dataset.dim).toBeUndefined()
    act(() => root.unmount())
    container.remove()
    const odd = render(<MachineMark kind={'beos' as MachineKind} />)
    expect(odd.dataset.kind).toBe('unknown')
    expect(odd.getAttribute('aria-label')).toBe('System not known yet')
  })

  it('carries no id, so any number of cards can show the same mark', () => {
    render(<>{MACHINE_KINDS.map((k) => <MachineMark key={k} kind={k} />)}{MACHINE_KINDS.map((k) => <MachineMark key={`d${k}`} kind={k} dim />)}</>)
    expect(container.querySelectorAll('[id]')).toHaveLength(0)
    expect(container.innerHTML).not.toMatch(/url\(#/)
  })
})
