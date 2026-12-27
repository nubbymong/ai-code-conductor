// Mounts a piece of "after an update" in jsdom with a fake electronAPI: any channel not given answers undefined.
import React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement | null = null

/** A channel nothing was given for: an `on...` answers its unsubscribe, anything else answers undefined. */
function fake(given: Record<string, unknown>, name = ''): unknown {
  const call = /^on[A-Z]/.test(name) ? vi.fn(() => () => {}) : vi.fn(async () => undefined)
  return new Proxy(call, {
    get: (t, k: string) => {
      if (k === 'then') return undefined
      if (k in given) return given[k]
      if (k in t) return (t as never)[k]
      const nested = fake({}, k)
      given[k] = nested
      return nested
    },
  })
}

export function install(api: Record<string, unknown> = {}, platform = 'win32'): void {
  const w = window as unknown as { electronAPI: unknown; electronPlatform: string }
  w.electronAPI = fake(api)
  w.electronPlatform = platform
}

export async function mount(el: React.ReactElement): Promise<void> {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root!.render(el) })
  await settle()
}

export async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}

export function unmount(): void {
  if (root) act(() => root!.unmount())
  root = null
  host?.remove()
  host = null
  document.body.innerHTML = ''
}

export const $ = (testId: string): HTMLElement | null => document.querySelector(`[data-testid="${testId}"]`)
export const all = (testId: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)]
export const text = (): string => (document.body.textContent ?? '').replace(/\s+/g, ' ')

export async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to press')
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}

export async function type(el: Element | null, value: string): Promise<void> {
  if (!el) throw new Error('no field')
  const input = el as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  await act(async () => { set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) })
  await settle()
}
