// @vitest-environment jsdom
/**
 * NewAccountPrompt unit tests.
 *
 * Verifies:
 *   - The detected email is rendered.
 *   - Typing a name and clicking "Add account" calls onAdd with the typed name.
 *   - Clicking "Not now" calls onDismiss.
 *   - Pressing Enter in the name input also calls onAdd.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function renderComponent(ui: React.ReactElement): { container: HTMLElement; unmount: () => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return {
    container,
    unmount: () => {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

// Import component AFTER environment is set up
const { default: NewAccountPrompt } = await import('../../../src/renderer/components/NewAccountPrompt')

describe('NewAccountPrompt, a second new account while it is open (#979)', () => {
  it('a name typed for the first account is not there for the second', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root: Root = createRoot(container)
    const second = vi.fn().mockResolvedValue(undefined)
    const draw = (email: string, onAdd: (name: string) => Promise<void>) => act(() => { root.render(<NewAccountPrompt email={email} onAdd={onAdd} onDismiss={vi.fn()} />) })
    const field = () => container.querySelector('input') as HTMLInputElement
    draw('first@example.com', vi.fn())
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(field(), 'Work')
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(field().value).toBe('Work')
    draw('second@example.com', second)
    expect(container.textContent).toContain('second@example.com')
    expect(field().value).toBe('')
    await act(async () => { Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Add account')!.click() })
    expect(second).toHaveBeenCalledWith('')
    act(() => root.unmount())
    container.remove()
  })
})

describe('App clears only the account that was answered (#979)', () => {
  // A second account can be found while the first is being added or is closing:
  // its offer comes once, so the end of the first must not take it away.
  const APP = readFileSync(resolve(__dirname, '../../../src/renderer/App.tsx'), 'utf8')
  it('the prompt of the account that was answered goes, the one of an account found meanwhile stays', () => {
    const body = /const newAccountAnswered = (\(.*\) => .*)$/m.exec(APP.replace(/\r/g, ''))?.[1]
    expect(body, 'App.tsx names what ends an offer').toBeTruthy()
    let now: object | null = null
    const first = { email: 'first@example.com' }
    const second = { email: 'second@example.com' }
    const done = new Function('setNewAccountDetected', `return ${body!.replace(/: NonNullable<typeof newAccountDetected>/, '')}`)((next: (x: object | null) => object | null) => { now = next(now) }) as (x: object) => void
    now = first
    done(first)
    expect(now).toBeNull()
    now = second
    done(first)
    expect(now).toBe(second)
    // The prompt is keyed by the address: the same address found again meanwhile goes with it,
    // or a prompt that is already closing would stay, unseen, over the window.
    now = { ...first }
    done(first)
    expect(now).toBeNull()
  })
  it('nothing in App clears an offer any other way', () => {
    expect(APP).not.toContain('setNewAccountDetected(null)')
    expect(APP.match(/newAccountAnswered\(newAccountDetected\)/g)).toHaveLength(2)
  })
})

describe('NewAccountPrompt', () => {
  let unmount: () => void

  afterEach(() => {
    unmount?.()
    vi.clearAllMocks()
  })

  it('renders the detected email', () => {
    const { container, unmount: u } = renderComponent(
      React.createElement(NewAccountPrompt, {
        email: 'test@example.com',
        onAdd: vi.fn(),
        onDismiss: vi.fn(),
      })
    )
    unmount = u
    expect(container.textContent).toContain('test@example.com')
  })

  it('calls onAdd with the typed name when "Add account" is clicked', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined)
    const { container, unmount: u } = renderComponent(
      React.createElement(NewAccountPrompt, {
        email: 'work@corp.com',
        onAdd,
        onDismiss: vi.fn(),
      })
    )
    unmount = u

    const input = container.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()

    // Use nativeInputValueSetter so React's synthetic onChange sees the new value
    // (React tracks internal value state and ignores .value= without this)
    await act(async () => {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value'
      )?.set
      nativeInputValueSetter?.call(input, 'Work')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })

    // Find and click "Add account" button
    const addBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Add account')
    ) as HTMLButtonElement
    expect(addBtn).toBeTruthy()

    await act(async () => { addBtn.click() })

    expect(onAdd).toHaveBeenCalledOnce()
    expect(onAdd).toHaveBeenCalledWith('Work')
  })

  it('calls onDismiss when "Not now" is clicked', async () => {
    const onDismiss = vi.fn()
    const { container, unmount: u } = renderComponent(
      React.createElement(NewAccountPrompt, {
        email: 'x@y.com',
        onAdd: vi.fn(),
        onDismiss,
      })
    )
    unmount = u

    const dismissBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Not now')
    ) as HTMLButtonElement
    expect(dismissBtn).toBeTruthy()

    await act(async () => { dismissBtn.click() })

    // onDismiss fires after the close animation; schedule past the setTimeout
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250))
    })

    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('calls onAdd when Enter is pressed in the name input', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined)
    const { container, unmount: u } = renderComponent(
      React.createElement(NewAccountPrompt, {
        email: 'enter@test.com',
        onAdd,
        onDismiss: vi.fn(),
      })
    )
    unmount = u

    const input = container.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })

    expect(onAdd).toHaveBeenCalledOnce()
  })
})
