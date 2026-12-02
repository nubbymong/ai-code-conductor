// @vitest-environment jsdom
/**
 * A menu over a native pane: the pane steps aside behind a still image of
 * itself, not a blank (aicc_planning#501).
 *
 * The browser pane and the claude.ai account pane (artifacts) are native views
 * that main paints above all HTML, so a menu over one is cut off unless the
 * view is hidden. Hiding it plainly would blank the page beside the menu for
 * as long as the menu is open; instead, while ONLY menus cover the pane, it
 * photographs the view, shows the photo in its placeholder, and only then
 * hides the view. When the last menu closes the view comes back, and the photo
 * goes once main has re-attached it. Full dialogs and page tabs keep the plain
 * hide. A capture that fails, or takes longer than 150 ms, hides without the
 * photo rather than keep the menu behind the view. The photo is decoded before
 * the view hides, so the placeholder is never empty between the two, and a
 * long-lived card (the startup resume card) is not a menu: it holds no flag.
 */
import React from 'react'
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
  const state = () => ({ sessions: [{ id: 's1', configId: 'cfg1', sessionType: 'local' }] })
  const useSessionStore = (sel?: any) => (sel ? sel(state()) : state())
  useSessionStore.getState = state
  return { useSessionStore }
})

// A real observer delivers its first notification after layout, not inside
// observe(): asynchronously here too, so the order of what a re-show sends is
// the pane's own doing and not an accident of the stub.
;(globalThis as any).ResizeObserver = class {
  private cb: (entries: unknown[]) => void
  constructor(cb: (entries: unknown[]) => void) { this.cb = cb }
  observe() { setTimeout(() => this.cb([]), 0) }
  unobserve() {}
  disconnect() {}
}
const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
  x: 0, y: 0, left: 10, top: 20, width: 640, height: 480, right: 650, bottom: 500, toJSON: () => ({}),
} as DOMRect)

const api = (window as any).electronAPI.webview
api.onNavigated = vi.fn(() => () => {})
const acct = (window as any).electronAPI.accountWeb

const { default: WebviewPane } = await import('../../../src/renderer/components/WebviewPane')
const { default: ResumeSessionsPrompt } = await import('../../../src/renderer/components/ResumeSessionsPrompt')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useBrowserStore } = await import('../../../src/renderer/stores/browserStore')
const { usePaneOcclusionStore } = await import('../../../src/renderer/stores/paneOcclusionStore')

const STILL = 'data:image/png;base64,c3RpbGw='
const ACCOUNT_STILL = 'data:image/png;base64,YWNjb3VudA=='

/** Every IPC in the order it was sent: [name, ...args]. */
let sent: unknown[][] = []
/** Was the still image in the page at the moment each hide went out? */
let stillAtHide: boolean[] = []
/** jsdom has no image decode: this stands in for it. Each call lands here, with the image's source. */
let decodedSrcs: string[] = []
let decodeImpl: () => Promise<void> = async () => {}

let container: HTMLDivElement
let root: Root
const stillEl = () => container.querySelector('[data-testid="browser-pane-still"]') as HTMLImageElement | null

beforeEach(() => {
  useWebviewStore.setState({ bySessionId: {} })
  useBrowserStore.setState({ favourites: [], homeByConfig: {}, isLoaded: true })
  usePaneOcclusionStore.setState({ activeView: 'sessions', overlays: 0, menus: 0 })
  for (const k of Object.keys(api)) if (typeof api[k]?.mockClear === 'function' && k !== 'onNavigated') api[k].mockReset()
  for (const k of Object.keys(acct)) if (typeof acct[k]?.mockReset === 'function') acct[k].mockReset()
  sent = []
  stillAtHide = []
  decodedSrcs = []
  decodeImpl = async () => {}
  ;(HTMLImageElement.prototype as any).decode = function (this: HTMLImageElement) {
    decodedSrcs.push(this.src)
    return decodeImpl()
  }
  api.open.mockResolvedValue(true)
  api.navigate.mockResolvedValue(true)
  api.close.mockResolvedValue(true)
  api.capture.mockResolvedValue(STILL)
  api.setBounds.mockImplementation(async (...a: unknown[]) => { sent.push(['setBounds', ...a]) })
  api.setVisible.mockImplementation(async (id: string, visible: boolean) => {
    sent.push(['setVisible', id, visible])
    if (!visible) stillAtHide.push(!!stillEl())
  })
  acct.paneOpen.mockResolvedValue({ ok: true })
  acct.paneClose.mockResolvedValue({ ok: true })
  acct.paneGetState.mockResolvedValue({ ok: true, state: null })
  acct.onPaneState.mockReturnValue(() => {})
  acct.onPaneClosed.mockReturnValue(() => {})
  acct.paneCapture = vi.fn(async () => ({ ok: true, image: ACCOUNT_STILL }))
  acct.paneBounds.mockImplementation(async (a: unknown) => { sent.push(['paneBounds', a]); return { ok: true } })
  acct.paneVisible.mockImplementation(async (a: { visible: boolean }) => {
    sent.push(['paneVisible', a])
    if (!a.visible) stillAtHide.push(!!stillEl())
    return { ok: true }
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  delete (HTMLImageElement.prototype as any).decode
})
afterAll(() => rectSpy.mockRestore())

const render = () => {
  act(() => { root.render(React.createElement(WebviewPane, { sessionId: 's1', isActive: true } as never)) })
}
const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }
const openPage = () => act(() => {
  useWebviewStore.getState().setOpen('s1', true)
  useWebviewStore.getState().navigate('s1', 'https://example.com/')
})
const openArtifacts = () => act(() => {
  useWebviewStore.getState().setOpen('s1', true)
  useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111')
})
const openMenu = () => {
  let release: () => void = () => {}
  act(() => { release = usePaneOcclusionStore.getState().acquireMenu() })
  return () => act(() => { release() })
}
const visibles = () => sent.filter((c) => c[0] === 'setVisible').map((c) => c[2])
const lastVisible = () => visibles().at(-1)
const accountVisibles = () => sent.filter((c) => c[0] === 'paneVisible').map((c) => (c[1] as { visible: boolean }).visible)

describe('the ordinary browser view under a menu', () => {
  it('REGRESSION #501: a menu hides the view, and the still image is in its place BEFORE the hide goes out', async () => {
    openPage()
    render()
    await wait(30)
    expect(lastVisible()).toBe(true)

    const close = openMenu()
    await wait(30)
    expect(api.capture).toHaveBeenCalledWith('s1')
    expect(lastVisible()).toBe(false)
    expect(stillAtHide).toEqual([true])
    const img = stillEl()
    expect(img?.getAttribute('src')).toBe(STILL)
    // Inside the placeholder the view sits on, not floating somewhere else.
    expect(img?.closest('[data-testid="browser-viewport"]')).toBeTruthy()

    close()
    await wait(30)
    expect(lastVisible()).toBe(true)
  })

  it('when the last menu closes: bounds first, then the view back, and the image goes only after that', async () => {
    openPage()
    render()
    await wait(30)
    const close = openMenu()
    await wait(30)
    const before = sent.length
    close()
    await wait(30)
    const after = sent.slice(before)
    const bounds = after.findIndex((c) => c[0] === 'setBounds')
    const show = after.findIndex((c) => c[0] === 'setVisible' && c[2] === true)
    expect(show).toBeGreaterThanOrEqual(0)
    // Main shrinks a hidden view to 1x1: the bounds go before the show, so the
    // view comes back at full size over the image.
    expect(bounds).toBeGreaterThanOrEqual(0)
    expect(bounds).toBeLessThan(show)
    await wait(200)
    expect(stillEl()).toBeNull()
  })

  it('two menus: the view stays hidden until the LAST one closes', async () => {
    openPage()
    render()
    await wait(30)
    const closeA = openMenu()
    await wait(30)
    const closeB = openMenu()
    await wait(30)
    closeA()
    await wait(30)
    expect(lastVisible()).toBe(false)
    expect(stillEl()).toBeTruthy()
    closeB()
    await wait(30)
    expect(lastVisible()).toBe(true)
  })

  it('a slow capture (over 150 ms): the view hides without the image, and a late image is not shown', async () => {
    api.capture.mockImplementation(() => new Promise((r) => setTimeout(() => r(STILL), 450)))
    openPage()
    render()
    await wait(30)
    openMenu()
    await wait(60)
    // Still within the budget: the view keeps painting while the capture runs.
    expect(lastVisible()).toBe(true)
    await wait(150)
    expect(lastVisible()).toBe(false)
    expect(stillAtHide).toEqual([false])
    expect(stillEl()).toBeNull()
    await wait(350)
    expect(stillEl()).toBeNull()
  })

  it('a failed capture: the view hides without the image', async () => {
    api.capture.mockRejectedValue(new Error('capture failed'))
    openPage()
    render()
    await wait(30)
    openMenu()
    await wait(30)
    expect(lastVisible()).toBe(false)
    expect(stillEl()).toBeNull()
  })

  it('a menu closed before its capture lands: no hide is ever sent', async () => {
    api.capture.mockImplementation(() => new Promise((r) => setTimeout(() => r(STILL), 80)))
    openPage()
    render()
    await wait(30)
    const close = openMenu()
    await wait(20)
    close()
    await wait(200)
    expect(visibles()).not.toContain(false)
    expect(stillEl()).toBeNull()
  })

  it('the image is decoded BEFORE the view hides: the hide waits for the decode, so no empty frame shows between the two', async () => {
    decodeImpl = () => new Promise((r) => setTimeout(r, 80))
    openPage()
    render()
    await wait(30)
    openMenu()
    await wait(40)
    // The decode is still running (80 ms): the view keeps painting, and nothing is in the page yet.
    expect(decodedSrcs).toEqual([STILL])
    expect(lastVisible()).toBe(true)
    expect(stillEl()).toBeNull()
    await wait(100)
    expect(lastVisible()).toBe(false)
    expect(stillAtHide).toEqual([true])
    expect(stillEl()?.getAttribute('src')).toBe(STILL)
  })

  it('a decode that outlasts the 150 ms budget: the view hides without the image, and the late image is not shown', async () => {
    decodeImpl = () => new Promise((r) => setTimeout(r, 400))
    openPage()
    render()
    await wait(30)
    openMenu()
    await wait(200)
    expect(lastVisible()).toBe(false)
    expect(stillAtHide).toEqual([false])
    expect(stillEl()).toBeNull()
    await wait(350)
    expect(stillEl()).toBeNull()
  })

  it('an image that cannot be decoded: the view hides without it', async () => {
    decodeImpl = () => Promise.reject(new Error('the image is broken'))
    openPage()
    render()
    await wait(30)
    openMenu()
    await wait(30)
    expect(lastVisible()).toBe(false)
    expect(stillAtHide).toEqual([false])
    expect(stillEl()).toBeNull()
  })

  it('a menu that opens while a dialog already hid the view takes no photo of it (main left it a 1x1 speck)', async () => {
    openPage()
    render()
    await wait(30)
    let releaseDialog: () => void = () => {}
    act(() => { releaseDialog = usePaneOcclusionStore.getState().acquireOverlay() })
    await wait(30)
    expect(lastVisible()).toBe(false)
    openMenu()
    await wait(30)
    // The dialog goes, the menu stays: the cover drops from full to menu, over a view that is still hidden.
    act(() => { releaseDialog() })
    await wait(60)
    expect(api.capture).not.toHaveBeenCalled()
    expect(decodedSrcs).toEqual([])
    expect(lastVisible()).toBe(false)
    expect(stillEl()).toBeNull()
  })

  it('a menu reopened while the view is still coming back: the new menu keeps its image, the old release does not take it', async () => {
    // The show sent when the first menu closes is slow to be answered.
    api.setVisible.mockImplementation(async (id: string, visible: boolean) => {
      sent.push(['setVisible', id, visible])
      if (!visible) stillAtHide.push(!!stillEl())
      else await new Promise((r) => setTimeout(r, 70))
    })
    openPage()
    render()
    await wait(30)
    const closeA = openMenu()
    await wait(30)
    expect(stillEl()).toBeTruthy()
    closeA()
    await wait(15)
    // The show is out and unanswered. A second menu opens now.
    openMenu()
    await wait(300)
    expect(visibles().at(-1)).toBe(false)
    expect(stillEl()?.getAttribute('src')).toBe(STILL)
  })

  it('a dialog keeps the plain hide: no capture, no image, hidden at once', async () => {
    openPage()
    render()
    await wait(30)
    act(() => { usePaneOcclusionStore.getState().acquireOverlay() })
    await wait(30)
    expect(api.capture).not.toHaveBeenCalled()
    expect(lastVisible()).toBe(false)
    expect(stillEl()).toBeNull()
  })

  it('a page tab keeps the plain hide too', async () => {
    openPage()
    render()
    await wait(30)
    act(() => { usePaneOcclusionStore.getState().setActiveView('settings') })
    await wait(30)
    expect(api.capture).not.toHaveBeenCalled()
    expect(lastVisible()).toBe(false)
  })

  it('a dialog opened from a menu (Rename, Close Session): the image goes, the view stays hidden', async () => {
    openPage()
    render()
    await wait(30)
    const close = openMenu()
    await wait(30)
    expect(stillEl()).toBeTruthy()
    let releaseDialog: () => void = () => {}
    act(() => { releaseDialog = usePaneOcclusionStore.getState().acquireOverlay() })
    close()
    await wait(30)
    expect(stillEl()).toBeNull()
    expect(lastVisible()).toBe(false)
    act(() => { releaseDialog() })
    await wait(30)
    expect(lastVisible()).toBe(true)
  })
})

describe('the claude.ai account view (artifacts) under a menu: the owner report', () => {
  it('REGRESSION #501: the session menu over the artifacts pane hides the view behind its still image', async () => {
    openArtifacts()
    render()
    await wait(30)
    expect(acct.paneOpen).toHaveBeenCalledTimes(1)
    expect(accountVisibles().at(-1)).toBe(true)

    const close = openMenu()
    await wait(30)
    expect(acct.paneCapture).toHaveBeenCalledWith('s1')
    expect(api.capture).not.toHaveBeenCalled()
    expect(accountVisibles().at(-1)).toBe(false)
    expect(stillAtHide).toEqual([true])
    const img = stillEl()
    expect(img?.getAttribute('src')).toBe(ACCOUNT_STILL)
    expect(img?.closest('[data-testid="account-pane-viewport"]')).toBeTruthy()

    const before = sent.length
    close()
    await wait(30)
    const after = sent.slice(before)
    const bounds = after.findIndex((c) => c[0] === 'paneBounds')
    const show = after.findIndex((c) => c[0] === 'paneVisible' && (c[1] as { visible: boolean }).visible)
    expect(show).toBeGreaterThanOrEqual(0)
    expect(bounds).toBeGreaterThanOrEqual(0)
    expect(bounds).toBeLessThan(show)
    await wait(200)
    expect(stillEl()).toBeNull()
  })

  it('an older preload without the account capture: the view still hides, without the image', async () => {
    delete acct.paneCapture
    openArtifacts()
    render()
    await wait(30)
    openMenu()
    await wait(30)
    expect(accountVisibles().at(-1)).toBe(false)
    expect(stillEl()).toBeNull()
  })

  it('a menu that opens while a dialog already hid the account view takes no photo of it', async () => {
    openArtifacts()
    render()
    await wait(30)
    let releaseDialog: () => void = () => {}
    act(() => { releaseDialog = usePaneOcclusionStore.getState().acquireOverlay() })
    await wait(30)
    expect(accountVisibles().at(-1)).toBe(false)
    openMenu()
    await wait(30)
    act(() => { releaseDialog() })
    await wait(60)
    expect(acct.paneCapture).not.toHaveBeenCalled()
    expect(accountVisibles().at(-1)).toBe(false)
    expect(stillEl()).toBeNull()
  })

  it('main answers no image (the view is gone): the view hides without one', async () => {
    acct.paneCapture = vi.fn(async () => ({ ok: true, image: null }))
    openArtifacts()
    render()
    await wait(30)
    openMenu()
    await wait(30)
    expect(accountVisibles().at(-1)).toBe(false)
    expect(stillEl()).toBeNull()
  })
})

// The startup resume card is not a menu: the user may leave it up while they work. If it
// held the menu flag it would freeze a pane that is already open as a still image, and a
// pane opened meanwhile would park, a blank placeholder, until the card was answered.
describe('a long-lived card is not a menu: the pane stays live beside the startup resume card', () => {
  const renderWithCard = () => {
    act(() => {
      root.render(React.createElement(React.Fragment, null,
        React.createElement(WebviewPane, { sessionId: 's1', isActive: true } as never),
        React.createElement(ResumeSessionsPrompt, { sessions: [{ id: 'a', label: 'Web App' }], onResume: () => {}, onDontOpen: () => {} } as never)))
    })
  }

  it('a browser pane opened while the card is up opens and stays live: no hide, no photo', async () => {
    openPage()
    renderWithCard()
    await wait(30)
    expect(container.querySelector('#resume-sessions-heading')).toBeTruthy()
    expect(api.open).toHaveBeenCalledTimes(1)
    expect(lastVisible()).toBe(true)
    expect(visibles()).not.toContain(false)
    expect(api.capture).not.toHaveBeenCalled()
    expect(stillEl()).toBeNull()
    const occlusion = usePaneOcclusionStore.getState()
    expect([occlusion.menus, occlusion.overlays]).toEqual([0, 0])
  })

  it('the artifacts pane too: it opens beside the card and is never hidden for it', async () => {
    openArtifacts()
    renderWithCard()
    await wait(30)
    expect(container.querySelector('#resume-sessions-heading')).toBeTruthy()
    expect(acct.paneOpen).toHaveBeenCalledTimes(1)
    expect(accountVisibles().at(-1)).toBe(true)
    expect(accountVisibles()).not.toContain(false)
    expect(acct.paneCapture).not.toHaveBeenCalled()
    expect(stillEl()).toBeNull()
  })
})
