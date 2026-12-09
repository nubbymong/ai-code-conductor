// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { IdentityChip } = await import('../../../src/renderer/components/ui/IdentityChip')

describe('IdentityChip', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('applies the colour and is not a CSS var', () => {
    act(() => root.render(React.createElement(IdentityChip, { color: '#9a8cf0' })))
    const el = container.querySelector('span') as HTMLElement
    expect(el.style.backgroundColor).toBe('rgb(154, 140, 240)')
    expect(el.getAttribute('style') || '').not.toContain('var(')
  })
})
