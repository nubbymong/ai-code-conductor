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

  it('takes the row\'s own spacing as a class', () => {
    const tick = draw(React.createElement(MenuTick, { on: true, className: 'ml-3 shrink-0' }))
    expect(tick.getAttribute('class')).toBe('ml-3 shrink-0')
  })

  // 2.1.3-beta.38 (lanes PICKA38 and MENU38): the Start session dialog's
  // Account menu and a session row's Switch account layer tick their account
  // in the account's own colour, as Switch account v3's RowTick does; every
  // other menu leaves the colour out and keeps the accent.
  it('takes a colour of its own, the mixed colour v3 gives an account; with none it is the accent', () => {
    // As the page reads a colour back (jsdom writes the hex as rgb, and the mix's other share).
    const asRead = (c: string) => { const el = document.createElement('span'); el.style.color = c; return el.style.color }
    const mixed = 'color-mix(in srgb, #cba6f7 78%, white)'
    expect(asRead(mixed)).toContain('color-mix(')
    const own = draw(React.createElement(MenuTick, { on: true, colour: mixed } as never))
    expect(own.style.color).toBe(asRead(mixed))
    act(() => { root!.render(React.createElement(MenuTick, { on: true, colour: 'rgb(1, 2, 3)' } as never)) })
    expect((container!.querySelector('svg') as unknown as SVGElement).style.color).toBe('rgb(1, 2, 3)')
    act(() => { root!.render(React.createElement(MenuTick, { on: true })) })
    expect((container!.querySelector('svg') as unknown as SVGElement).style.color).toBe('var(--accent)')
  })
})

describe('one drawing of the tick', () => {
  const read = (rel: string): string => fs.readFileSync(path.resolve(__dirname, '../../../', rel), 'utf8')
  const CHECK = 'points="20 6 9 17 4 12"'

  // 2.1.3-beta.38 lane MENU38: the sidebar's Compact view and the command
  // bar's are the one menu part's switch, so the part draws their tick.
  it('the one menu part (the sidebar\'s Compact view and the command bar\'s) uses MenuTick, and no menu draws the check by hand', () => {
    const part = read('src/renderer/components/ui/ItemMenu.tsx')
    expect(part, 'the part imports it').toMatch(/import \{ MenuTick \} from '.*MenuTick'/)
    expect(part, 'the part uses it').toContain('<MenuTick')
    for (const rel of ['src/renderer/components/command-bar/menus.tsx', 'src/renderer/components/ui/ItemMenu.tsx']) {
      expect(read(rel), `${rel} draws no check of its own`).not.toContain(CHECK)
    }
    expect(read('src/renderer/components/ui/MenuTick.tsx')).toContain(CHECK)
  })
})
