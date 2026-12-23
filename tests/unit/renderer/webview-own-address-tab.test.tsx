// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D11, place 2 of 3, the window's side): the browser pane does not take an address of this computer's own
 * for a tab on ANOTHER machine, and says so in the one short word the terminal's link toast uses ("On the other machine").
 *
 * The pane is this computer's browser. An address typed into its bar, clicked on a favourite or the home, or sent by a page button for a
 * tab on another machine means THAT machine's dev server; opening it here shows the wrong thing. Main's two doors refuse it too
 * (tests/unit/main/webview-own-address-door.test.ts: the window's word is never the only check); this is the window saying so first, in
 * words, instead of a pane that opens and closes. The window reads where a tab runs from its own store, with the one function the
 * GitHub hooks use (hooks/useRunsOnAMachine.ts), and the rule from src/shared/terminal-link.ts: no second table of hosts.
 *
 * What this holds:
 *  - the address bar, for a tab on a machine, names the words in its error line for every own address and opens nothing; the same address
 *    for a tab on this computer opens it; any other address opens on both;
 *  - the store's one `navigate` (page buttons, favourites, home, the agent's page) keeps an own address of a tab on a machine out of the
 *    pane's requested page, and says the words once in the tab's toast; a tab on this computer takes it;
 *  - `tabRunsOnAMachine` reads the store as the hook does, and a tab the store does not hold is not on a machine.
 *
 * Red before the change: the bar and the store took any address.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
vi.mock('../../../src/renderer/components/ExcalidrawModal', () => ({ default: () => null }))
let SESSIONS: Array<Record<string, unknown>> = []
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: SESSIONS })
  const useSessionStore = (sel?: any) => (sel ? sel(state()) : state())
  useSessionStore.getState = state
  return { useSessionStore }
})

;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
  x: 0, y: 0, left: 10, top: 20, width: 640, height: 480, right: 650, bottom: 500, toJSON: () => ({}),
} as DOMRect)

const api = (window as any).electronAPI.webview
api.onNavigated = vi.fn(() => () => {})

const { default: WebviewPane } = await import('../../../src/renderer/components/WebviewPane')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useBrowserStore } = await import('../../../src/renderer/stores/browserStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { tabRunsOnAMachine } = await import('../../../src/renderer/hooks/useRunsOnAMachine')
const { TOAST_WORDS } = await import('../../../src/renderer/lib/tab-toast-words')

const FAR = 'tab-on-a-machine'
const HERE = 'tab-on-this-computer'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  SESSIONS = [{ id: FAR, sessionType: 'ssh' }, { id: HERE, sessionType: 'local' }]
  useWebviewStore.setState({ bySessionId: {} })
  useBrowserStore.setState({ favourites: [], homeByConfig: {}, isLoaded: true })
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
  for (const k of Object.keys(api)) if (typeof api[k]?.mockClear === 'function' && k !== 'onNavigated') api[k].mockClear()
  api.open.mockResolvedValue(true)
  api.navigate.mockResolvedValue(true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})
afterAll(() => rectSpy.mockRestore())

const render = (sessionId: string) => { act(() => { root.render(React.createElement(WebviewPane, { sessionId, isActive: true } as never)) }) }
const byTest = <T extends Element = HTMLElement>(id: string) => container.querySelector(`[data-testid="${id}"]`) as T | null
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)) }) }
function type(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
const openPane = (sid: string) => act(() => { useWebviewStore.getState().setOpen(sid, true) })
/** The start page (nothing loaded): its field and its Open button; its error is the one alert. */
async function goFromStart(sid: string, text: string) {
  openPane(sid)
  render(sid)
  await flush()
  act(() => { type(byTest<HTMLInputElement>('browser-start-address')!, text) })
  act(() => { byTest<HTMLButtonElement>('browser-start-go')!.click() })
  await flush()
}
/** The bar over a loaded page: a page was loaded first, then the bar is used. */
async function goFromBar(sid: string, text: string) {
  act(() => { useWebviewStore.getState().navigate(sid, 'https://example.com/') })
  render(sid)
  await flush()
  for (const k of ['open', 'navigate']) api[k].mockClear()
  const bar = byTest<HTMLInputElement>('browser-address')!
  expect(bar, 'the address bar').not.toBeNull()
  act(() => { bar.focus(); type(bar, text) })
  act(() => { enter(bar) })
  await flush()
}
const alertText = () => container.querySelector('[role="alert"]')?.textContent

const OWN_TYPED = ['localhost:3000', 'http://localhost:3000/', '127.0.0.1:8080', 'http://127.1/', 'http://[::1]:3000/', 'http://0.0.0.0:3000', 'http://app.localhost:5173']
const fresh = () => { act(() => { root.unmount() }); root = createRoot(container); useWebviewStore.setState({ bySessionId: {} }); for (const k of ['open', 'navigate']) api[k].mockClear() }

describe('D11: the address bar of a tab on another machine', () => {
  it('the start page names the words for each address of this computer\'s own, and opens nothing', async () => {
    for (const text of OWN_TYPED) {
      fresh()
      await goFromStart(FAR, text)
      expect(alertText(), text).toBe(TOAST_WORDS.linkOtherMachine)
      expect(useWebviewStore.getState().bySessionId[FAR]?.currentUrl ?? null, text).toBeNull()
      expect(api.open, text).not.toHaveBeenCalled()
      expect(api.navigate, text).not.toHaveBeenCalled()
    }
  })

  it('the bar over a loaded page names the words too, and the page stays where it was', async () => {
    for (const text of OWN_TYPED) {
      fresh()
      await goFromBar(FAR, text)
      expect(byTest('browser-address-error')?.textContent, text).toBe(TOAST_WORDS.linkOtherMachine)
      expect(useWebviewStore.getState().bySessionId[FAR]?.currentUrl, text).toBe('https://example.com/')
      expect(api.navigate, text).not.toHaveBeenCalled()
    }
  })

  it('takes any other address as it did', async () => {
    fresh()
    await goFromStart(FAR, 'https://example.com/')
    expect(alertText()).toBeUndefined()
    expect(useWebviewStore.getState().bySessionId[FAR]?.currentUrl).toBe('https://example.com/')
    expect(api.open).toHaveBeenCalledTimes(1)
  })
})

describe('D11: the address bar of a tab on this computer', () => {
  it('opens its own localhost, from the start page and from the bar', async () => {
    fresh()
    await goFromStart(HERE, 'localhost:3000')
    expect(alertText()).toBeUndefined()
    expect(useWebviewStore.getState().bySessionId[HERE]?.currentUrl).toBe('http://localhost:3000/')
    expect(api.open).toHaveBeenCalledTimes(1)
    fresh()
    await goFromBar(HERE, 'localhost:4000')
    expect(byTest('browser-address-error')).toBeNull()
    expect(useWebviewStore.getState().bySessionId[HERE]?.currentUrl).toBe('http://localhost:4000/')
  })
})

describe('D11: the store\'s one navigate', () => {
  it('keeps an own address of a tab on another machine out of the requested page, and says the words once in the tab\'s toast', () => {
    for (const url of ['http://localhost:3000/', 'http://127.0.0.1:5173/x', 'http://[::1]:3000/', 'https://localhost:8443/']) {
      usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} } as never)
      useWebviewStore.setState({ bySessionId: {} })
      act(() => { useWebviewStore.getState().navigate(FAR, url) })
      expect(useWebviewStore.getState().bySessionId[FAR]?.currentUrl, url).toBeUndefined()
      expect(useWebviewStore.getState().bySessionId[FAR]?.isOpen, url).not.toBe(true)
      expect(usePasteHintStore.getState().hints[FAR], url).toBe(TOAST_WORDS.linkOtherMachine)
    }
  })

  it('takes any other address for that tab, and an own address for a tab on this computer', () => {
    act(() => { useWebviewStore.getState().navigate(FAR, 'https://example.com/') })
    expect(useWebviewStore.getState().bySessionId[FAR]?.currentUrl).toBe('https://example.com/')
    expect(usePasteHintStore.getState().hints[FAR]).toBeUndefined()
    act(() => { useWebviewStore.getState().navigate(HERE, 'http://localhost:3000/') })
    expect(useWebviewStore.getState().bySessionId[HERE]?.currentUrl).toBe('http://localhost:3000/')
    expect(usePasteHintStore.getState().hints[HERE]).toBeUndefined()
  })

  it('a tab the store does not hold is not on a machine, and main decides for it', () => {
    act(() => { useWebviewStore.getState().navigate('a-tab-not-in-the-store', 'http://localhost:3000/') })
    expect(useWebviewStore.getState().bySessionId['a-tab-not-in-the-store']?.currentUrl).toBe('http://localhost:3000/')
  })
})

describe('D11: where a tab runs, read once for the window', () => {
  it('tabRunsOnAMachine is the store\'s type of the tab, as the hook reads it', () => {
    expect(tabRunsOnAMachine(FAR)).toBe(true)
    expect(tabRunsOnAMachine(HERE)).toBe(false)
    expect(tabRunsOnAMachine('nothing-here')).toBe(false)
    SESSIONS = [{ id: 'x', sessionType: undefined }, { id: 'y' }]
    expect(tabRunsOnAMachine('x')).toBe(false)
    expect(tabRunsOnAMachine('y')).toBe(false)
  })
})
