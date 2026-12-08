// @vitest-environment jsdom
/**
 * planning #553 (2.1.3-beta.32, lane L19), review MAJOR of fix round 1: a
 * native pane (the Browser's page, an account's sign-in pane: a
 * WebContentsView) paints above every HTML element, so it painted over the
 * tab's toast, which rises out of the status line over the foot of the page.
 * While the tab's toast is up, a pane whose foot lies on the band the lip
 * rises into gives that band back: its bounds end at the band's top
 * (components/TabToast.tsx tabToastBand, WebviewPane measure); when the
 * toast goes, the pane has its full height again. A pane not on the band,
 * and another tab's toast, change nothing.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: vi.fn(),
  saveConfigDebounced: vi.fn(),
}))
vi.mock('../../../src/renderer/components/ExcalidrawModal', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: [{ id: 's1', configId: 'cfg1', sessionType: 'local' }, { id: 's2', configId: 'cfg1', sessionType: 'local' }] })
  const useSessionStore = (sel?: any) => (sel ? sel(state()) : state())
  useSessionStore.getState = state
  return { useSessionStore }
})

// The real observer delivers one notification on observe(), as the pane's
// bounds effect relies on.
;(globalThis as any).ResizeObserver = class {
  private cb: (entries: unknown[]) => void
  constructor(cb: (entries: unknown[]) => void) { this.cb = cb }
  observe() { this.cb([]) }
  unobserve() {}
  disconnect() {}
}

/** The pane: 640 x 480 at (10, 20), its foot at 500. The tab's toast anchor
 *  sits at `anchorTop`, across the same width. */
let anchorTop = 500
const rect = (left: number, top: number, width: number, height: number) =>
  ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect
const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
  if ((this as HTMLElement).dataset?.testid === 'tab-toast-anchor') return rect(10, anchorTop, 640, 0)
  return rect(10, 20, 640, 480)
})

const api = (window as any).electronAPI.webview
api.onNavigated = vi.fn(() => () => {})
const acct = (window as any).electronAPI.accountWeb

const { default: WebviewPane } = await import('../../../src/renderer/components/WebviewPane')
const { TabToast, TOAST_LIP_PX, TOAST_MOTION_MS } = await import('../../../src/renderer/components/TabToast')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useBrowserStore } = await import('../../../src/renderer/stores/browserStore')
const { usePaneOcclusionStore } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  anchorTop = 500
  useWebviewStore.setState({ bySessionId: {} })
  useBrowserStore.setState({ favourites: [], homeByConfig: {}, isLoaded: true })
  usePaneOcclusionStore.setState({ activeView: 'sessions', overlays: 0 })
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {} })
  for (const k of Object.keys(api)) if (typeof api[k]?.mockClear === 'function' && k !== 'onNavigated') api[k].mockClear()
  for (const k of Object.keys(acct)) if (typeof acct[k]?.mockClear === 'function') acct[k].mockClear()
  api.open.mockResolvedValue(true)
  api.navigate.mockResolvedValue(true)
  acct.paneOpen.mockResolvedValue({ ok: true })
  acct.paneGetState.mockResolvedValue({ ok: true, state: null })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})
afterAll(() => rectSpy.mockRestore())

/** The pane of tab s1, and the status line's toast of the tab on show. */
const render = (toastOf = 's1') => {
  act(() => {
    root.render(React.createElement(React.Fragment, null,
      React.createElement(WebviewPane, { sessionId: 's1', isActive: true } as never),
      React.createElement(TabToast, { key: toastOf, sessionId: toastOf })))
  })
}
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)) }) }
const openPage = () => act(() => {
  useWebviewStore.getState().setOpen('s1', true)
  useWebviewStore.getState().navigate('s1', 'https://example.com/')
})
const lastHeight = () => api.setBounds.mock.calls.at(-1)?.[1]?.height
const notify = (id = 's1') => act(() => { usePasteHintStore.getState().notify(id, { text: 'Nothing to paste', tone: 'info', ms: null }) })
/** Past the lip's fall (TOAST_MOTION_MS), with some to spare. */
const fallen = async () => { await act(async () => { await new Promise((r) => setTimeout(r, TOAST_MOTION_MS + 60)) }) }

describe('a native pane gives the toast its band (review MAJOR, fix round 1)', () => {
  it('the Browser page: its foot ends at the band\'s top while the toast is up, and comes back when it goes', async () => {
    openPage()
    render()
    await flush()
    expect(api.open.mock.calls[0][2]).toMatchObject({ height: 480 })
    notify()
    await flush()
    expect(lastHeight()).toBe(480 - TOAST_LIP_PX)
    act(() => { usePasteHintStore.getState().dismiss('s1') })
    await fallen()
    expect(lastHeight()).toBe(480)
    // The view was opened once: the toast never closes and opens it again.
    expect(api.open).toHaveBeenCalledTimes(1)
    expect(api.close).not.toHaveBeenCalled()
  })

  it('an account pane: the same', async () => {
    act(() => {
      useWebviewStore.getState().setOpen('s1', true)
      useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111')
    })
    render()
    await flush()
    notify()
    await flush()
    expect(acct.paneBounds.mock.calls.at(-1)?.[0]).toMatchObject({ sessionId: 's1', bounds: { height: 480 - TOAST_LIP_PX } })
    act(() => { usePasteHintStore.getState().dismiss('s1') })
    await fallen()
    expect(acct.paneBounds.mock.calls.at(-1)?.[0]).toMatchObject({ bounds: { height: 480 } })
  })

  // Lane L19 recheck NIT 3: the lip falls for TOAST_MOTION_MS after its
  // notice goes, so the pane keeps the band until then; with motion off the
  // lip goes in place, and so does the band.
  it('after the notice goes, the pane keeps the band while the lip falls (220 ms), then has its full height', async () => {
    openPage()
    render()
    await flush()
    notify()
    await flush()
    expect(lastHeight()).toBe(480 - TOAST_LIP_PX)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      act(() => { usePasteHintStore.getState().dismiss('s1') })
      await act(async () => { await vi.advanceTimersByTimeAsync(TOAST_MOTION_MS - 10) })
      expect(lastHeight()).toBe(480 - TOAST_LIP_PX)
      expect(api.setBounds.mock.calls.slice(-3).every((c: unknown[]) => (c[1] as { height: number }).height === 480 - TOAST_LIP_PX)).toBe(true)
      await act(async () => { await vi.advanceTimersByTimeAsync(20) })
      expect(lastHeight()).toBe(480)
    } finally {
      vi.useRealTimers()
    }
  })

  it('with motion off the band comes back as the notice goes', async () => {
    const before = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia
    try {
      openPage()
      render()
      await flush()
      notify()
      await flush()
      expect(lastHeight()).toBe(480 - TOAST_LIP_PX)
      act(() => { usePasteHintStore.getState().dismiss('s1') })
      await flush()
      expect(lastHeight()).toBe(480)
    } finally {
      window.matchMedia = before
    }
  })

  it('a pane whose foot is not on the band keeps its height', async () => {
    anchorTop = 700
    openPage()
    render()
    await flush()
    notify()
    await flush()
    expect(lastHeight()).toBe(480)
  })

  it('another tab\'s notice, with that tab\'s toast on show, changes nothing', async () => {
    openPage()
    render('s2')
    await flush()
    notify('s2')
    await flush()
    expect(api.open.mock.calls[0][2]).toMatchObject({ height: 480 })
    expect(api.setBounds.mock.calls.every((c: unknown[]) => (c[1] as { height: number }).height === 480)).toBe(true)
  })

  it('the band is the lip\'s own height (styles.css)', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const lip = /\n\.tab-toast \{[^}]*?height: (\d+)px/.exec(css)
    expect(Number(lip?.[1])).toBe(TOAST_LIP_PX)
  })
})
