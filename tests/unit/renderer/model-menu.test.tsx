// @vitest-environment jsdom
//
// The Model pill's menu (15) on the one menu part (2.1.3-beta.38, lane
// MENU38): modelMenu.tsx builds its entries from the status strip's sections,
// and the part draws them. The words are the popup's: each group's name, its
// models (a second line where a model has one), Effort, its levels; the
// chosen one ticked; a level the running model does not support refused, Not
// on this model. A plain 1 to 9 picks as the popup always has. Every pick is
// a press: nothing is written to the session until one is made.
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { ItemMenu } from '../../../src/renderer/components/ui/ItemMenu'
import { modelMenu, modelMenuDigits, NOT_ON_THIS_MODEL, type ModelMenuSection } from '../../../src/renderer/components/modelMenu'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement | null = null
afterEach(() => {
  if (root) act(() => root!.unmount())
  host?.remove()
  root = null
  host = null
})

function open(sections: readonly ModelMenuSection[], pick = vi.fn(), onClose = vi.fn()) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => { root!.render(<ItemMenu label="Model" items={modelMenu(sections, pick)} at={document.body} onClose={onClose} testId="model-menu" />) })
  return { pick, onClose }
}
const rows = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-testid="model-menu"] button[role^="menuitem"]'))
const row = (label: string) => rows().find((b) => b.querySelector('.svc-mi-l')?.textContent === label)!
const key = (k: string) => act(() => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
})

/** The strip's sections for Opus 4.5 running: Low and Max not on it, High chosen. */
const SECTIONS: ModelMenuSection[] = [
  { title: 'Latest', items: [{ label: 'Opus', value: 'opus', hint: 'Latest Opus' }, { label: 'Haiku', value: 'haiku' }] },
  { title: 'Opus', items: [{ label: 'Opus 4.8', value: 'claude-opus-4-8' }, { label: 'Opus 4.5', value: 'claude-opus-4-5', active: true }] },
  { title: 'Haiku', items: [{ label: 'Haiku 4.5', value: 'claude-haiku-4-5' }] },
  {
    title: 'Effort',
    items: [
      { label: 'Low', value: 'low', disabled: true },
      { label: 'Medium', value: 'medium' },
      { label: 'High', value: 'high', active: true },
      { label: 'Max', value: 'max', disabled: true },
    ],
  },
]

describe('the Model menu (15)', () => {
  it('is the one menu part: the group names, the models, Effort, the levels; the chosen one of each ticked', () => {
    open(SECTIONS)
    const menu = document.querySelector('[data-testid="model-menu"]')!
    expect(menu.hasAttribute('data-item-menu')).toBe(true)
    expect(Array.from(menu.querySelectorAll('.svc-ml')).map((l) => l.textContent)).toEqual(['Latest', 'Opus', 'Haiku', 'Effort'])
    expect(rows().map((b) => b.querySelector('.svc-mi-l')?.textContent)).toEqual(['Opus', 'Haiku', 'Opus 4.8', 'Opus 4.5', 'Haiku 4.5', 'Low', 'Medium', 'High', 'Max'])
    expect(rows().filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.querySelector('.svc-mi-l')?.textContent)).toEqual(['Opus 4.5', 'High'])
    expect(row('Opus').querySelector('.svc-mi-sub')?.textContent).toBe('Latest Opus')
  })

  it('refuses a level the running model does not support, Not on this model, and a press on it picks nothing', () => {
    const { pick, onClose } = open(SECTIONS)
    for (const label of ['Low', 'Max']) expect(row(label).getAttribute('aria-disabled')).toBe('true')
    expect(Array.from(document.querySelectorAll('.svc-mi-why')).map((w) => w.textContent)).toEqual([NOT_ON_THIS_MODEL, NOT_ON_THIS_MODEL])
    act(() => { row('Low').click() })
    expect(pick).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a press on a model picks it by its section, and closes the menu; nothing is picked on open', () => {
    const { pick, onClose } = open(SECTIONS)
    expect(pick).not.toHaveBeenCalled()
    act(() => { row('Opus 4.8').click() })
    expect(pick).toHaveBeenCalledWith(1, 'claude-opus-4-8')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a plain digit picks as the menu always has: in the first section with that many rows it can pick', () => {
    const { pick } = open(SECTIONS)
    key('2')
    expect(pick).toHaveBeenCalledWith(0, 'haiku')
  })

  it('a digit no row carries picks nothing, and a digit with Ctrl, Alt or Cmd picks nothing', () => {
    const { pick, onClose } = open(SECTIONS)
    key('7')
    for (const mod of ['ctrlKey', 'altKey', 'metaKey']) {
      act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true, cancelable: true, [mod]: true })) })
    }
    expect(pick).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  // The popup numbered each section from 1, while a digit picked in the
  // first section with that many rows: Opus 4.8 showed 1, and 1 picked the
  // Latest Opus. The number beside a row is now the digit that picks it.
  it('the number shown beside a row is the digit that picks it, and a row no digit picks shows none', () => {
    const every: ModelMenuSection[] = [SECTIONS[0], SECTIONS[1], SECTIONS[2], { title: 'Effort', items: SECTIONS[3].items.map((r) => ({ ...r, disabled: false })) }]
    for (const sections of [SECTIONS, every]) {
      const where = sections.flatMap((s, si) => s.items.map((r) => [si, r.value] as const))
      open(sections)
      const shown = rows().map((b, i) => ({ at: where[i], n: b.querySelector('.svc-mi-keys')?.textContent ?? null }))
      act(() => root!.unmount()); root = null
      // Each digit 1 to 9, pressed on a fresh menu: what it picks shows it.
      for (let d = 1; d <= 9; d++) {
        const { pick } = open(sections)
        key(String(d))
        act(() => root!.unmount()); root = null
        const picked = pick.mock.calls[0] as [number, string] | undefined
        const beside = shown.filter((s) => s.n === String(d)).map((s) => s.at)
        expect(beside, `the rows that show ${d}`).toEqual(picked ? [picked] : [])
      }
    }
  })

  it('its digits are today\'s rule: per digit, the first section with that many rows it can pick', () => {
    expect(modelMenuDigits(SECTIONS)).toEqual([[1, 2], [undefined, undefined], [undefined], [undefined, undefined, undefined, undefined]])
    const all: ModelMenuSection[] = [SECTIONS[0], SECTIONS[1], SECTIONS[2], { title: 'Effort', items: SECTIONS[3].items.map((r) => ({ ...r, disabled: false })) }]
    expect(modelMenuDigits(all)).toEqual([[1, 2], [undefined, undefined], [undefined], [undefined, undefined, 3, 4]])
  })
})
