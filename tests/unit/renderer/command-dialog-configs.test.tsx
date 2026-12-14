// @vitest-environment jsdom
/**
 * Selected configs in the button dialog (2.1.3-beta.38): Shows in gains its
 * third half. Chosen, a tick list of the saved configs opens under the row
 * (each its label, the user's text), the tab's own config ticked; it scrolls
 * past six. Nothing ticked: Save off, Pick a config. Fewer than two saved
 * configs: the half is off. Saved: two or more ticked are the list
 * (configIds, in the saved configs' order, configId the first); one ticked
 * is This config only for that config; every save writes configIds,
 * undefined included, because the store merges a save into the record.
 * A list button has Where it runs as an All configs button has, and cannot
 * Send to all.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ sections: [] as unknown[], addSection: vi.fn(), clearReview: vi.fn() }))
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: store.sections, addSection: store.addSection, clearReview: store.clearReview }),
}))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')

const near = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)
/** The saved configs, in their order; the tab's own is cfg, the second. */
const CONFIGS = [{ id: 'cfgA', label: 'Alpha site' }, { id: 'cfg', label: 'App Dev' }, { id: 'cfgC', label: 'Gamma' }]

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  store.sections = []
  useCommandBarStore.setState({ state: coerceCommandBarUi({ lastButtonKind: 'shell' }) })
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), configId: 'cfg', capabilities: near, configs: CONFIGS, ...props } as never)) })
  return { onConfirm }
}
/** A fresh dialog: the root unmounted and made again, so no state carries over. */
const remount = () => { act(() => { root.unmount() }); root = createRoot(container) }
const click = (id: string) => act(() => { byTest(id)!.click() })
const fill = (label: string, text: string) => act(() => { type(byTest<HTMLInputElement>('command-label')!, label); type(byTest<HTMLTextAreaElement>('command-text')!, text) })
const submit = () => act(() => { byTest<HTMLButtonElement>('command-submit')!.click() })
/** The tick list's rows: [id, label, ticked]. */
const ticks = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="command-config"]'))
  .map((r) => [r.getAttribute('data-config-id'), r.textContent, r.querySelector<HTMLInputElement>('input')!.checked])
const tick = (id: string) => act(() => { q<HTMLInputElement>(`[data-testid="command-config"][data-config-id="${id}"] input`)!.click() })
const saveOff = () => byTest<HTMLButtonElement>('command-submit')!.disabled

describe('Shows in has three halves', () => {
  it('All configs, This config only, Selected configs: their test ids and ux ids, the words from the one module', async () => {
    const { SHOWS_IN_WORDS } = await import('../../../src/renderer/lib/shows-in-words')
    expect(SHOWS_IN_WORDS.selected).toBe('Selected configs')
    render({})
    click('command-more')
    const halves = Array.from(byTest('command-scope')!.querySelectorAll('[role="radio"]'))
    expect(halves.map((h) => [h.textContent, h.getAttribute('data-testid'), h.getAttribute('data-ux-id')])).toEqual([
      ['All configs', 'command-scope-global', 'cb-more-shows-in-global'],
      ['This config only', 'command-scope-config', 'cb-more-shows-in-session'],
      ['Selected configs', 'command-scope-selected', 'cb-more-shows-in-selected'],
    ])
  })

  it('three do not fit beside the name in the 440 px dialog: the switch takes the line under it', () => {
    render({})
    const row = byTest('command-field-scope')!
    expect(row.classList.contains('cb-mrow--under')).toBe(true)
    expect(byTest('command-scope')!.parentElement!.classList.contains('cb-mrow-u')).toBe(true)
    const css = readFileSync(resolve(__dirname, '../../..', 'src/renderer/styles.css'), 'utf8')
    const rule = (sel: string) => css.match(new RegExp(`^${sel.replace(/[.>*\[\]="]/g, (c) => `\\${c}`)} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
    expect(rule('.cb-mrow--under')).toMatch(/flex-wrap: wrap/)
    expect(rule('.cb-mrow-u')).toMatch(/flex: 1 0 100%/)
    expect(rule('.cb-sw2')).toMatch(/grid-template-columns: repeat\(3, 1fr\)/)
    expect(rule('.cb-sw2[data-v="selected"]::before')).toMatch(/translateX\(200%\)/)
  })

  it('with fewer than two saved configs the half is off, and says why on a rest of the pointer', () => {
    for (const configs of [[], [CONFIGS[1]], undefined]) {
      remount()
      render({ configs })
      const half = byTest<HTMLButtonElement>('command-scope-selected')!
      expect(half.disabled, JSON.stringify(configs)).toBe(true)
      expect(half.getAttribute('title')).toBe('Needs two configs')
    }
    remount()
    render({})
    expect(byTest<HTMLButtonElement>('command-scope-selected')!.disabled).toBe(false)
    expect(byTest('command-scope-selected')!.hasAttribute('title')).toBe(false)
  })
})

describe('chosen, the tick list opens under the row', () => {
  it('each saved config by its label, in their order, the tab\'s own ticked; the switch follows', () => {
    render({})
    click('command-more')
    expect(byTest('command-configs')).toBeNull()
    click('command-scope-selected')
    expect(byTest('command-scope')!.getAttribute('data-v')).toBe('selected')
    expect(byTest('command-scope-selected')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('false')
    expect(ticks()).toEqual([['cfgA', 'Alpha site', false], ['cfg', 'App Dev', true], ['cfgC', 'Gamma', false]])
    expect(byTest('command-configs')!.getAttribute('data-ux-id')).toBe('cb-more-shows-in-configs')
    // It sits right under the Shows in row.
    expect(byTest('command-field-scope')!.nextElementSibling).toBe(byTest('command-configs'))
    click('command-scope-config')
    expect(byTest('command-configs')).toBeNull()
  })

  it('it scrolls past six', () => {
    const css = readFileSync(resolve(__dirname, '../../..', 'src/renderer/styles.css'), 'utf8')
    const list = css.match(/^\.cb-cfgs \{([^}]*)\}/m)?.[1] ?? ''
    const row = css.match(/^\.cb-cfg \{([^}]*)\}/m)?.[1] ?? ''
    const rowH = Number(row.match(/min-height: (\d+)px/)?.[1])
    const maxH = Number(list.match(/max-height: (\d+)px/)?.[1])
    expect(list).toMatch(/overflow-y: auto/)
    expect(maxH).toBeGreaterThanOrEqual(6 * rowH)
    expect(maxH).toBeLessThan(7 * rowH)
  })

  it('nothing ticked: Save off, and the state Pick a config', () => {
    render({})
    fill('E2E', 'npm run e2e')
    click('command-more')
    click('command-scope-selected')
    expect(byTest('command-configs-none')).toBeNull()
    tick('cfg')
    expect(byTest('command-configs-none')!.textContent).toBe('Pick a config')
    expect(saveOff()).toBe(true)
    tick('cfgC')
    expect(byTest('command-configs-none')).toBeNull()
    expect(saveOff()).toBe(false)
  })
})

describe('what a save writes', () => {
  it('two or more ticked: the list in the saved configs\' order, configId its first', () => {
    const { onConfirm } = render({})
    fill('E2E', 'npm run e2e')
    click('command-more')
    click('command-scope-selected')
    tick('cfgC'); tick('cfgA')
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ scope: 'config', configId: 'cfgA', configIds: ['cfgA', 'cfg', 'cfgC'] })
  })

  it('one ticked is This config only for that config, its list written as undefined', () => {
    const { onConfirm } = render({})
    fill('E2E', 'npm run e2e')
    click('command-more')
    click('command-scope-selected')
    tick('cfgC'); tick('cfg')
    submit()
    const saved = onConfirm.mock.calls[0][0]
    expect(saved).toMatchObject({ scope: 'config', configId: 'cfgC' })
    expect('configIds' in saved).toBe(true)
    expect(saved.configIds).toBeUndefined()
  })

  it('All configs and This config only write configIds too, as undefined: a list button saved as either loses its list', () => {
    for (const [half, scope, configId] of [['command-scope-global', 'global', undefined], ['command-scope-config', 'config', 'cfg']] as const) {
      remount()
      const { onConfirm } = render({ initial: { id: 'l1', label: 'E2E', prompt: 'npm run e2e', scope: 'config', configId: 'cfgA', configIds: ['cfgA', 'cfg'], target: 'partner', kind: 'shell' } })
      click('command-more')
      click(half)
      submit()
      const saved = onConfirm.mock.calls[0][0]
      expect(saved.scope, half).toBe(scope)
      expect(saved.configId, half).toBe(configId)
      expect('configIds' in saved, half).toBe(true)
      expect(saved.configIds, half).toBeUndefined()
    }
  })

  it('an edit of a list button opens on Selected configs with its configs ticked; a deleted config\'s id is not kept', () => {
    const { onConfirm } = render({ initial: { id: 'l1', label: 'E2E', prompt: 'npm run e2e', scope: 'config', configId: 'cfgGone', configIds: ['cfgGone', 'cfgC', 'cfg'], target: 'partner', kind: 'shell' } })
    click('command-more')
    expect(byTest('command-scope-selected')!.getAttribute('aria-checked')).toBe('true')
    expect(ticks()).toEqual([['cfgA', 'Alpha site', false], ['cfg', 'App Dev', true], ['cfgC', 'Gamma', true]])
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgC'] })
  })

  it('an edit of a button an older build left a stale list on opens on This config only, for its configId', () => {
    // Dragged by a build that does not know the list into cfg's band: configId
    // cfg, the list it was given still naming cfgA and cfgC (the show rule
    // reads configId alone, so the dialog says what the bar shows).
    const { onConfirm } = render({ initial: { id: 'l1', label: 'E2E', prompt: 'npm run e2e', scope: 'config', configId: 'cfg', configIds: ['cfgA', 'cfgC'], target: 'partner', kind: 'shell' } })
    click('command-more')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-scope-selected')!.getAttribute('aria-checked')).toBe('false')
    expect(byTest('command-configs')).toBeNull()
    submit()
    const saved = onConfirm.mock.calls[0][0]
    expect(saved).toMatchObject({ scope: 'config', configId: 'cfg' })
    expect(saved.configIds).toBeUndefined()
  })

  it('on a tab with no saved config the half is still there, with nothing ticked', () => {
    const { onConfirm } = render({ configId: undefined, capabilities: sessionCapabilities({ provider: 'claude', sessionType: 'local' } as never) })
    fill('E2E', 'npm run e2e')
    click('command-more')
    expect(byTest<HTMLButtonElement>('command-scope-config')!.disabled).toBe(true)
    click('command-scope-selected')
    expect(ticks().every(([, , on]) => on === false)).toBe(true)
    tick('cfgA'); tick('cfgC')
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ scope: 'config', configId: 'cfgA', configIds: ['cfgA', 'cfgC'] })
  })
})

describe('a list button, as an All configs button for where it runs, but no Send to all', () => {
  it('Where it runs is drawn as for All configs (its configs can be on different machines)', () => {
    render({})
    fill('E2E', 'npm run e2e')
    // This config only, on a tab on this computer: its one place is This computer, not drawn.
    expect(byTest('command-field-runs')).toBeNull()
    click('command-more')
    click('command-scope-selected')
    expect(byTest('command-field-runs')).not.toBeNull()
    const shown = Array.from(container.querySelectorAll('[data-testid="command-runs-in"] [role="radio"]:not([data-folded])')).map((r) => r.getAttribute('data-choice'))
    expect(shown).toEqual(['session', 'here'])
  })

  it('cannot Send to all: All configs only', () => {
    render({})
    click('command-kind-prompt')
    fill('Review', 'Review the diff')
    click('command-more')
    click('command-scope-global')
    expect(byTest<HTMLInputElement>('command-broadcast-toggle')!.disabled).toBe(false)
    click('command-scope-selected')
    expect(byTest<HTMLInputElement>('command-broadcast-toggle')!.disabled).toBe(true)
    expect(byTest('command-broadcast-hint')!.textContent).toBe('All configs only')
  })
})
