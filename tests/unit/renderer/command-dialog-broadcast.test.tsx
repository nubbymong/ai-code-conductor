// @vitest-environment jsdom
/**
 * #399 (2.1.3-beta.16, plan section B4): the button dialog's "Send to every
 * open session" option. The owner: "Per-button option", and "Broadcasty
 * should onlly be for simple prompts": it is offered on a Global prompt with
 * no arguments. Command buttons v1 (ADR-040, PR 2): it is More's Send to all
 * row, on a prompt only; a prompt that cannot take it says why in a word or
 * two ("All configs only", the full reason on a rest of the pointer), and a shell
 * line or a page has no such row.
 * A save always writes the field (the store merges, so turning it off must
 * clear it), and a button that takes it forgets its remembered Ctrl+click
 * arguments, so it never carries any.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: [], addSection: vi.fn() }),
}))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')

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

const byTest = <T extends Element = HTMLElement>(id: string) => container.querySelector(`[data-testid="${id}"]`) as T | null
const toggle = () => byTest<HTMLInputElement>('command-broadcast-toggle')!
const hint = () => byTest('command-broadcast-hint')!.textContent
const hintTitle = () => byTest('command-broadcast-hint')!.getAttribute('title')

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), ...props } as never)) })
  return { onConfirm }
}

const newPrompt = (props: Record<string, unknown> = {}) => {
  const r = render(props)
  act(() => { byTest('command-kind-prompt')!.click() })
  act(() => { type(byTest<HTMLInputElement>('command-label')!, 'Review'); type(byTest<HTMLTextAreaElement>('command-text')!, 'review the open diff') })
  return r
}
const save = () => act(() => { byTest('command-submit')!.click() })

const PROMPT = { id: 'b1', label: 'Review', prompt: 'review the open diff', scope: 'global', kind: 'prompt', target: 'claude' }

describe('"Send to every open session" in the button dialog (#399)', () => {
  it('a new Global prompt with no arguments can take it, and saving writes it', () => {
    const { onConfirm } = newPrompt()
    expect(toggle().disabled).toBe(false)
    expect(toggle().checked).toBe(false)
    expect(toggle().getAttribute('role')).toBe('switch')
    // 2.1.3-beta.42 (#819): the row is Broadcast; with the switch off nothing else is drawn in it.
    expect(byTest('command-field-broadcast')!.textContent).toBe('Broadcast')
    expect(toggle().getAttribute('aria-label')).toBe('Broadcast')
    expect(byTest('command-broadcast-side')).toBeNull()
    expect(byTest('command-broadcast-hint')).toBeNull()
    act(() => { toggle().click() })
    expect(toggle().checked).toBe(true)
    save()
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0].broadcast).toBe(true)
  })

  it('off by default: a save writes the field cleared, not left out', () => {
    const { onConfirm } = newPrompt()
    save()
    const data = onConfirm.mock.calls[0][0]
    expect('broadcast' in data).toBe(true)
    expect(data.broadcast).toBeUndefined()
  })

  it('a This config only button cannot, and says why; making it All configs offers it', () => {
    newPrompt({ configId: 'cfg' })
    expect(toggle().disabled).toBe(true)
    expect(hint()).toBe('All configs only')
    expect(hintTitle()).toBe('Only a button that shows in All configs can go to every open session.')
    act(() => { byTest('command-scope-global')!.click() })
    expect(toggle().disabled).toBe(false)
  })

  it('a prompt with an argument cannot (simple prompts only), and an edit that adds one clears the option on save', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true } })
    expect(toggle().checked).toBe(true)
    act(() => { byTest('command-arg-add')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '--verbose') })
    act(() => { byTest('command-arg-confirm')!.click() })
    expect(toggle().disabled).toBe(true)
    expect(toggle().checked).toBe(false)
    expect(hint()).toBe('Has arguments')
    expect(hintTitle()).toBe('Only a prompt with no arguments can go to every open session.')
    save()
    expect(onConfirm.mock.calls[0][0].defaultArgs).toEqual(['--verbose'])
    expect(onConfirm.mock.calls[0][0].broadcast).toBeUndefined()
  })

  it('a button that takes it forgets its remembered Ctrl+click arguments', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true, lastCustomArgs: ['--fast'] } })
    expect(toggle().checked).toBe(true)
    save()
    expect(onConfirm.mock.calls[0][0].broadcast).toBe(true)
    expect(onConfirm.mock.calls[0][0].lastCustomArgs).toBeUndefined()
  })

  it('turning it off on an edit clears it', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true } })
    act(() => { toggle().click() })
    save()
    expect(onConfirm.mock.calls[0][0].broadcast).toBeUndefined()
  })

  it('a shell line cannot take it (one press would run a command in every terminal): its row is off, Prompt only, and saving one clears it', () => {
    const { onConfirm } = render({ initial: { id: 's1', label: 'Tests', prompt: 'npm test', scope: 'global', kind: 'shell', target: 'partner', broadcast: true } })
    expect(toggle().disabled).toBe(true)
    expect(toggle().checked).toBe(false)
    expect(hint()).toBe('Prompt only')
    save()
    expect(onConfirm.mock.calls[0][0].broadcast).toBeUndefined()
  })

  it('a page button cannot take it either, and saving one clears it', () => {
    const { onConfirm } = render({ initial: { id: 'g1', label: 'Docs', prompt: '', scope: 'global', kind: 'page', pageUrl: 'https://docs.example.com/', broadcast: true } })
    expect(toggle().disabled).toBe(true)
    expect(hint()).toBe('Prompt only')
    save()
    expect(onConfirm.mock.calls[0][0].broadcast).toBeUndefined()
  })
})

describe('the dialog\'s preview draws the pill the bar will show (#399)', () => {
  const previewPill = () => byTest('command-preview')!.querySelector('[data-testid="command-broadcast-pill"]')

  it('only while the option is on', () => {
    newPrompt()
    expect(previewPill()).toBeNull()
    act(() => { toggle().click() })
    expect(previewPill()).not.toBeNull()
    expect(previewPill()!.getAttribute('aria-label')).toBe('Sends to every open session, or the ones you pick')
    act(() => { toggle().click() })
    expect(previewPill()).toBeNull()
  })

  it('not on a button that cannot take it, whatever its record says', () => {
    render({ initial: { ...PROMPT, broadcast: true, scope: 'config', configId: 'cfg' }, configId: 'cfg' })
    expect(previewPill()).toBeNull()
  })
})

// 2.1.3-beta.42 (lane ASKS41, #819): a button that broadcasts saves which side
// it goes to. The radio switch stands beside the row's own switch while it is
// on; it is a setting, so it carries no counts.
describe('the side a broadcast button saves (#819)', () => {
  const side = () => byTest('command-broadcast-side')!
  const seg = (s: string) => byTest<HTMLButtonElement>(`command-broadcast-side-${s}`)!
  const lit = () => ['all', 'local', 'remote'].filter((s) => seg(s).getAttribute('aria-checked') === 'true')
  const pick = (s: string) => act(() => { seg(s).click() })
  const saved = (onConfirm: ReturnType<typeof vi.fn>) => onConfirm.mock.calls.at(-1)![0]

  it('stands beside the row while Broadcast is on, as a radio group of All, Local, Remote with no counts, All lit', () => {
    newPrompt()
    expect(byTest('command-broadcast-side')).toBeNull()
    act(() => { toggle().click() })
    expect(side().getAttribute('role')).toBe('radiogroup')
    expect(Array.from(side().querySelectorAll('[role="radio"]')).map((b) => b.textContent)).toEqual(['All', 'Local', 'Remote'])
    expect(side().textContent).not.toMatch(/\d/)
    expect(lit()).toEqual(['all'])
    // Beside the row's name, in its row.
    expect(byTest('command-field-broadcast')!.contains(side())).toBe(true)
    // Gone again when the option is turned off.
    act(() => { toggle().click() })
    expect(byTest('command-broadcast-side')).toBeNull()
  })

  it('a new button saved on Remote or Local writes that side; on All it writes the field cleared, not left out', () => {
    for (const [pickSide, expected] of [['remote', 'remote'], ['local', 'local'], ['all', undefined]] as const) {
      act(() => { root.unmount() }); container.remove()
      container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
      const { onConfirm } = newPrompt()
      act(() => { toggle().click() })
      pick(pickSide)
      save()
      const data = saved(onConfirm)
      expect(data.broadcast).toBe(true)
      expect('broadcastTo' in data).toBe(true)
      expect(data.broadcastTo).toBe(expected)
    }
  })

  it('an edit opens on the side the button saved, and a save with no change keeps it', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true, broadcastTo: 'remote' } })
    expect(lit()).toEqual(['remote'])
    save()
    expect(saved(onConfirm)).toMatchObject({ broadcast: true, broadcastTo: 'remote' })
  })

  it('an edit changes the side, and back to All clears it', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true, broadcastTo: 'remote' } })
    pick('local')
    save()
    expect(saved(onConfirm).broadcastTo).toBe('local')
    pick('all')
    save()
    expect(saved(onConfirm).broadcastTo).toBeUndefined()
  })

  it('a record that names a side it should not (any other value, or the option off) opens on All and saves none', () => {
    for (const initial of [{ ...PROMPT, broadcast: true, broadcastTo: 'both' }, { ...PROMPT, broadcast: true, broadcastTo: 7 }]) {
      act(() => { root.unmount() }); container.remove()
      container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
      const { onConfirm } = render({ initial })
      expect(lit()).toEqual(['all'])
      save()
      expect(saved(onConfirm).broadcastTo).toBeUndefined()
    }
    act(() => { root.unmount() }); container.remove()
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    const { onConfirm } = render({ initial: { ...PROMPT, broadcastTo: 'remote' } })
    expect(byTest('command-broadcast-side')).toBeNull()
    save()
    expect(saved(onConfirm).broadcastTo).toBeUndefined()
  })

  it('turning Broadcast off clears the side, and back on starts from the side picked before', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true, broadcastTo: 'remote' } })
    act(() => { toggle().click() })
    save()
    expect(saved(onConfirm).broadcast).toBeUndefined()
    expect(saved(onConfirm).broadcastTo).toBeUndefined()
    act(() => { toggle().click() })
    expect(lit()).toEqual(['remote'])
  })

  it('a button that stops being a simple prompt saves no side: an argument added, This config only, a page', () => {
    const { onConfirm } = render({ initial: { ...PROMPT, broadcast: true, broadcastTo: 'local' } })
    act(() => { byTest('command-arg-add')!.click() })
    act(() => { type(byTest<HTMLInputElement>('command-arg-input')!, '--verbose') })
    act(() => { byTest('command-arg-confirm')!.click() })
    expect(byTest('command-broadcast-side')).toBeNull()
    save()
    expect(saved(onConfirm).broadcast).toBeUndefined()
    expect(saved(onConfirm).broadcastTo).toBeUndefined()
    act(() => { root.unmount() }); container.remove()
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    const page = render({ initial: { id: 'g1', label: 'Docs', prompt: '', scope: 'global', kind: 'page', pageUrl: 'https://docs.example.com/', broadcast: true, broadcastTo: 'remote' } })
    save()
    expect(saved(page.onConfirm).broadcast).toBeUndefined()
    expect('broadcastTo' in saved(page.onConfirm)).toBe(true)
    expect(saved(page.onConfirm).broadcastTo).toBeUndefined()
  })

  it('the preview pill and its hover say the side; a button with none says all', () => {
    const pill = () => byTest('command-preview')!.querySelector('[data-testid="command-broadcast-pill"]')!
    newPrompt()
    act(() => { toggle().click() })
    expect(pill().textContent).toBe('all')
    pick('remote')
    expect(pill().textContent).toBe('remote')
    expect(pill().getAttribute('aria-label')).toBe('Sends to every open session on another machine, or the ones you pick')
    pick('local')
    expect(pill().textContent).toBe('local')
    expect(pill().getAttribute('aria-label')).toBe('Sends to every open session on this computer, or the ones you pick')
  })

  it('the arrow keys move between the segments', () => {
    render({ initial: { ...PROMPT, broadcast: true } })
    act(() => { side().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })) })
    expect(lit()).toEqual(['local'])
    act(() => { side().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })) })
    expect(lit()).toEqual(['all'])
  })

  it('the switch says no sentence and the segments take the focus ring', () => {
    render({ initial: { ...PROMPT, broadcast: true } })
    expect(side().className).toContain('cb-kind--row')
    expect(seg('all').tabIndex).toBe(0)
    expect(seg('local').tabIndex).toBe(-1)
    expect(side().textContent).toBe('AllLocalRemote')
  })
})
