// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (lane WEBS43): the browser pane asks for this computer's key
 * store before it shows a page. Where it gives no key, the words for that stand
 * where the page would be, and no view is made: a refusal holds for the run and
 * has no button, a question still standing has Try again, and a page saved with
 * another key store has Start again, which empties that one store.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))
vi.mock('../../../src/renderer/components/ExcalidrawModal', () => ({ default: () => null }))
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: [{ id: 's1', configId: 'cfg1', sessionType: 'local' }] })
  const useSessionStore = (sel?: any) => (sel ? sel(state()) : state())
  useSessionStore.getState = state
  return { useSessionStore }
})
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
const rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
  x: 0, y: 0, left: 10, top: 20, width: 640, height: 480, right: 650, bottom: 500, toJSON: () => ({}),
} as DOMRect)

const api = (window as any).electronAPI.webview
const acct = (window as any).electronAPI.accountWeb
const askKeyStore = vi.fn(async (_page: unknown): Promise<string> => 'waiting')
api.askKeyStore = askKeyStore
const forget = vi.fn(async () => true)
api.forget = forget
const codexOut = vi.fn(async (_accountId: string) => ({ ok: true }))
const codexOpen = vi.fn(async () => ({ ok: true }))
;(window as any).electronAPI.codexWeb = { signOut: codexOut, paneOpen: codexOpen, status: vi.fn(async () => ({ ok: false })) }
const CODEX = `acct-${'a'.repeat(32)}`

const { default: WebviewPane } = await import('../../../src/renderer/components/WebviewPane')
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useBrowserStore } = await import('../../../src/renderer/stores/browserStore')

const BOTH = "This computer's key store did not answer, so the page stays closed. Your sign-in is kept."
const RESTART = 'Restart the app to try again.'
const OTHER = 'This page was saved with another key store of this computer, so it stays closed. Start again empties it, and you sign in again.'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useWebviewStore.setState({ bySessionId: {} })
  useBrowserStore.setState({ favourites: [], homeByConfig: {}, isLoaded: true })
  api.open.mockClear()
  acct.paneOpen.mockClear()
  acct.signOut.mockClear()
  forget.mockClear()
  codexOut.mockClear()
  codexOpen.mockClear()
  askKeyStore.mockReset().mockResolvedValue('waiting')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})
afterAll(() => { rectSpy.mockRestore(); delete api.askKeyStore })

const render = (isActive = true) => { act(() => { root.render(React.createElement(WebviewPane, { sessionId: 's1', isActive } as never)) }) }
const byTest = <T extends Element = HTMLElement>(id: string) => container.querySelector(`[data-testid="${id}"]`) as T | null
const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)) }) }
const navigate = () => act(() => { useWebviewStore.getState().navigate('s1', 'https://example.test/') })
const startAgain = async () => { act(() => { byTest<HTMLButtonElement>('browser-store-start-again')!.click() }); await flush() }
const retry = async () => { act(() => { byTest<HTMLButtonElement>('browser-store-retry')!.click() }); await flush() }

describe('the browser pane where the key store does not answer', () => {
  it('says so where the page would be, and makes no view; Try again asks once more', async () => {
    navigate()
    render()
    await flush()
    const closed = byTest('browser-store-closed')!
    expect(byTest('browser-viewport')!.contains(closed)).toBe(true)
    expect(closed.textContent).toBe(`${BOTH}Try again`)
    expect(closed.innerHTML).not.toContain('status-danger')
    expect(api.open).not.toHaveBeenCalled()
    expect(askKeyStore).toHaveBeenCalledTimes(1)

    await retry()
    expect(askKeyStore).toHaveBeenCalledTimes(2)
    expect(byTest('browser-store-closed')).not.toBeNull()

    askKeyStore.mockResolvedValue('open')
    await retry()
    expect(byTest('browser-store-closed')).toBeNull()
    expect(api.open).toHaveBeenCalledTimes(1)
  })

  it('a refusal says to restart the app, and offers no button', async () => {
    askKeyStore.mockResolvedValue('refused')
    navigate()
    render()
    await flush()
    expect(byTest('browser-store-closed')!.textContent).toBe(`${BOTH} ${RESTART}`)
    expect(byTest('browser-store-retry')).toBeNull()
    expect(api.open).not.toHaveBeenCalled()
    expect(askKeyStore).toHaveBeenCalledTimes(1)
  })

  it("an account page with nothing kept on it offers Start again, which empties that one store and opens the page", async () => {
    askKeyStore.mockResolvedValue('nothing-kept')
    act(() => { useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111') })
    render()
    await flush()
    expect(byTest('browser-store-closed')!.textContent).toBe("This computer's key store did not answer, so the page stays closed. No sign-in is kept on it, so Start again opens it.Start again")
    expect(acct.signOut).not.toHaveBeenCalled()
    askKeyStore.mockResolvedValue('open')
    await startAgain()
    expect(acct.signOut.mock.calls).toEqual([['profile-aaa111']])
    expect(byTest('browser-store-closed')).toBeNull()
    expect(acct.paneOpen).toHaveBeenCalledTimes(1)
  })

  it('says the same for an account page, and keeps the pane on the account', async () => {
    act(() => { useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111') })
    render()
    await flush()
    expect(byTest('account-pane-viewport')!.contains(byTest('browser-store-closed'))).toBe(true)
    expect(acct.paneOpen).not.toHaveBeenCalled()
    expect(byTest('account-pane-checking-wait')).toBeNull()
    expect(useWebviewStore.getState().bySessionId['s1'].accountPane).not.toBeNull()

    askKeyStore.mockResolvedValue('open')
    await retry()
    expect(acct.paneOpen).toHaveBeenCalledTimes(1)
  })

  it('asks about the page it shows', async () => {
    navigate()
    render()
    await flush()
    expect(askKeyStore).toHaveBeenLastCalledWith({ sessionId: 's1' })
    act(() => { useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111') })
    await flush()
    expect(askKeyStore).toHaveBeenLastCalledWith({ profileId: 'profile-aaa111' })
    act(() => { useWebviewStore.getState().openCodexAccountPane('s1', CODEX) })
    await flush()
    expect(askKeyStore).toHaveBeenLastCalledWith({ accountId: CODEX })
  })

  it.each([
    ["a tab's browser", () => { navigate() }, () => { expect(forget.mock.calls).toEqual([['s1']]) }, () => api.open],
    ["a claude.ai page", () => { useWebviewStore.getState().openAccountPane('s1', 'profile-aaa111') }, () => { expect(acct.signOut.mock.calls).toEqual([['profile-aaa111']]) }, () => acct.paneOpen],
    ["a chatgpt.com page", () => { useWebviewStore.getState().openCodexAccountPane('s1', CODEX) }, () => { expect(codexOut.mock.calls).toEqual([[CODEX]]) }, () => codexOpen],
  ] as const)('%s saved with another key store says so; Start again empties that one store and opens the page', async (_name, show, emptied, opens) => {
    askKeyStore.mockResolvedValue('other-kind')
    act(() => { show() })
    render()
    await flush()
    expect(byTest('browser-store-closed')!.textContent).toBe(`${OTHER}Start again`)
    expect(byTest('browser-store-retry')).toBeNull()
    // Nothing is removed without the press.
    const removals = () => forget.mock.calls.length + acct.signOut.mock.calls.length + codexOut.mock.calls.length
    expect(removals()).toBe(0)
    expect(opens()).not.toHaveBeenCalled()

    askKeyStore.mockResolvedValue('open')
    await startAgain()
    emptied()
    expect(removals()).toBe(1)
    expect(byTest('browser-store-closed')).toBeNull()
    expect(opens()).toHaveBeenCalledTimes(1)
  })

  it('asks nothing before a page is needed', async () => {
    act(() => { useWebviewStore.getState().setOpen('s1', true) })
    render()
    await flush()
    expect(askKeyStore).not.toHaveBeenCalled()
    // A page asked for by a session that is not the one on screen waits too.
    render(false)
    navigate()
    await flush()
    expect(askKeyStore).not.toHaveBeenCalled()
    expect(api.open).not.toHaveBeenCalled()
  })
})
