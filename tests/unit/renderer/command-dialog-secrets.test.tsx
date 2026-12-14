// @vitest-environment jsdom
/**
 * The button dialog's secrets (2.1.3-beta.38, named secrets on this
 * computer). A Command button holds its unnamed secret ({secret}, under its
 * own id) and up to 8 named ones ({secret:NAME}, each under its own id).
 *
 * What a save writes: the record carries the named secrets' ids and names,
 * never a value; a save that drops them (a kind change, Secret turned off)
 * writes secrets: undefined, since the store merges a save into the record.
 * "Saving drops secret" covers every secret of the button.
 *
 * Ids, names and values here are made up.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: [], addSection: vi.fn(), clearReview: vi.fn() }),
}))
/** The app's generator, as plain hex ids in turn. */
const ids = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => `ad${(ids.n += 1).toString(16).padStart(2, '0')}` }))

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')

const near = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)

/** A Command button on this computer with named secrets only. */
const NAMED = { id: 'aa11', label: 'Fetch', prompt: 'fetch --api {secret:API} --db {secret:DB}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ids.n = 0
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  useCommandBarStore.setState({ state: coerceCommandBarUi({ lastButtonKind: 'shell' }) })
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)
function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), configId: 'cfg', capabilities: near, ...props } as never)) })
  return { onConfirm }
}
const click = (id: string) => act(() => { byTest(id)!.click() })
const submit = () => act(() => { byTest<HTMLButtonElement>('command-submit')!.click() })

describe('an edit keeps the named secrets; a kind change drops them all', () => {
  it('saved as it is, the record carries each id and name, and no value', () => {
    const { onConfirm } = render({ initial: NAMED })
    submit()
    const [record, own] = onConfirm.mock.calls[0]
    expect(record.secrets).toEqual([{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }])
    expect(record.hasSecretArg).toBeUndefined()
    expect(own).toBeUndefined()
  })

  it('turned into a Prompt: Saving drops secret, and the save writes secrets: undefined', () => {
    const { onConfirm } = render({ initial: NAMED })
    expect(byTest('command-secret-dropped')).toBeNull()
    click('command-kind-prompt')
    expect(byTest('command-secret-dropped')!.textContent).toBe('Saving drops secret')
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
    expect(record.hasSecretArg).toBeUndefined()
  })

  it('turned into a Page: the same', () => {
    const { onConfirm } = render({ initial: NAMED })
    click('command-kind-page')
    expect(byTest('command-secret-dropped')).not.toBeNull()
    act(() => {
      const el = byTest<HTMLInputElement>('command-page-url')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, 'https://example.com')
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
  })

  it('a button that holds no named secret saves secrets: undefined too, so nothing is left behind by the merge', () => {
    const { onConfirm } = render({ initial: { ...NAMED, prompt: 'npm test', secrets: undefined } })
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
  })
})
