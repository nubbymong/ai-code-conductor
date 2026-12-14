// @vitest-environment jsdom
/**
 * The tick of a ticked menu switch (2.1.3-beta.37, lane CBC, review round 1):
 * the command bar menu's Compact view and the sidebar's Compact view had each
 * drawn the same check mark by hand, and two copies of one drawing drift. It
 * is one component now, MenuTick, and both items use it.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { MenuTick } = await import('../../../src/renderer/components/ui/MenuTick')

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  if (root) act(() => { root!.unmount() })
  container?.remove()
  container = null
  root = null
})

const draw = (el: React.ReactElement): SVGElement => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => { root!.render(el) })
  return container.querySelector('svg') as unknown as SVGElement
}

describe('MenuTick', () => {
  it('on, it is seen in the accent; off, it is drawn and invisible, so the row does not change width', () => {
    const on = draw(React.createElement(MenuTick, { on: true }))
    expect(on.getAttribute('data-testid')).toBe('menu-tick')
    expect(on.style.opacity).toBe('1')
    expect(on.style.color).toBe('var(--accent)')
    expect(on.getAttribute('aria-hidden')).toBe('true')
    act(() => { root!.render(React.createElement(MenuTick, { on: false })) })
    const off = container!.querySelector('svg') as unknown as SVGElement
    expect(off.style.opacity).toBe('0')
    expect(off.getAttribute('aria-hidden')).toBe('true')
  })

  it('in a colour of its own where it is given one (an account\'s, in Switch account), else the accent', () => {
    const tick = draw(React.createElement(MenuTick, { on: true, colour: 'rgb(1, 2, 3)' }))
    expect(tick.style.color).toBe('rgb(1, 2, 3)')
  })

  it('takes the row\'s own spacing as a class', () => {
    const tick = draw(React.createElement(MenuTick, { on: true, className: 'ml-3 shrink-0' }))
    expect(tick.getAttribute('class')).toBe('ml-3 shrink-0')
  })
})

describe('one drawing of the tick', () => {
  const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, '../../../', rel), 'utf8')
  const CHECK = 'points="20 6 9 17 4 12"'

  // 2.1.3-beta.38 lane MENU38: the sidebar's Compact view is the one menu
  // part's switch, so the part draws its tick.
  it('the command bar menu and the one menu part (the sidebar\'s Compact view) both use MenuTick, and neither draws the check by hand', () => {
    for (const rel of ['src/renderer/components/command-bar/menus.tsx', 'src/renderer/components/ui/ItemMenu.tsx']) {
      const src = read(rel)
      expect(src, `${rel} imports it`).toMatch(/import \{ MenuTick \} from '.*MenuTick'/)
      expect(src, `${rel} uses it`).toContain('<MenuTick')
      expect(src, `${rel} draws no check of its own`).not.toContain(CHECK)
    }
    expect(read('src/renderer/components/ui/MenuTick.tsx')).toContain(CHECK)
  })
})
