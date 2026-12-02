// @vitest-environment jsdom
/**
 * A Freeze modal left open in a background session does not hide the active
 * session's pane (aicc_planning#501, review round 2).
 *
 * Every session stays mounted while another one shows (App.tsx hides it with
 * display: none). The Freeze modal (the browser pane's "Freeze + annotate")
 * holds the overlay flag for as long as it is mounted, so before
 * `<TabOnScreen>` a Freeze left open in session A, then Ctrl+Tab to session B,
 * blanked B's pane, and an open asked for there parked, with nothing in sight
 * to say why. Each session is now marked on screen by the same condition that
 * shows it, and a hold from a hidden session counts for nothing.
 *
 * Excalidraw itself cannot run in jsdom, so the modal is a stand-in that holds
 * the flag exactly as the real one does (checked against its source below).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({
  saveConfigNow: vi.fn(),
  saveConfigDebounced: vi.fn(),
}))
vi.mock('../../../src/renderer/components/ExcalidrawModal', async () => {
  const { createElement } = await import('react')
  const { useOccludesNativePanes } = await import('../../../src/renderer/stores/paneOcclusionStore')
  return {
    default: function FreezeModal() {
      useOccludesNativePanes()
      return createElement('div', { 'data-testid': 'freeze-modal' })
    },
  }
})
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({
    sessions: [
      { id: 's1', configId: 'cfg1', sessionType: 'local' },
      { id: 's2', configId: 'cfg2', sessionType: 'local' },
    ],
  })
  const useSessionStore = (sel?: any) => (sel ? sel(state()) : state())
  useSessionStore.getState = state
  return { useSessionStore }
})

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
const { useWebviewStore } = await import('../../../src/renderer/stores/webviewStore')
const { useBrowserStore } = await import('../../../src/renderer/stores/browserStore')
const { usePaneOcclusionStore, TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')

const FROZEN = 'data:image/png;base64,ZnJvemVu'

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  useWebviewStore.setState({ bySessionId: {} })
  useBrowserStore.setState({ favourites: [], homeByConfig: {}, isLoaded: true })
  usePaneOcclusionStore.setState({ activeView: 'sessions', overlays: 0, menus: 0 })
  for (const k of Object.keys(api)) if (typeof api[k]?.mockReset === 'function' && k !== 'onNavigated') api[k].mockReset()
  for (const k of Object.keys(acct)) if (typeof acct[k]?.mockReset === 'function') acct[k].mockReset()
  api.open.mockResolvedValue(true)
  api.navigate.mockResolvedValue(true)
  api.close.mockResolvedValue(true)
  api.capture.mockResolvedValue(FROZEN)
  api.setBounds.mockResolvedValue(undefined)
  api.setVisible.mockResolvedValue(undefined)
  acct.paneOpen.mockResolvedValue({ ok: true })
  acct.paneClose.mockResolvedValue({ ok: true })
  acct.paneGetState.mockResolvedValue({ ok: true, state: null })
  acct.onPaneState.mockReturnValue(() => {})
  acct.onPaneClosed.mockReturnValue(() => {})
  acct.paneCapture = vi.fn(async () => ({ ok: true, image: null }))
  acct.paneBounds.mockResolvedValue({ ok: true })
  acct.paneVisible.mockResolvedValue({ ok: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})
afterAll(() => rectSpy.mockRestore())

/** Two sessions laid out as App.tsx lays them out: both mounted, the inactive
 *  one hidden, each marked on screen by the condition that shows it. */
function Sessions({ active }: { active: 's1' | 's2' }) {
  return (
    <>
      {(['s1', 's2'] as const).map((id) => {
        const tabShown = id === active
        return (
          <div key={id} data-testid={`tab-${id}`} style={{ display: tabShown ? 'flex' : 'none' }}>
            <TabOnScreen shown={tabShown}>
              <WebviewPane sessionId={id} isActive={tabShown} />
            </TabOnScreen>
          </div>
        )
      })}
    </>
  )
}

const show = (active: 's1' | 's2') => act(() => { root.render(<Sessions active={active} />) })
const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)) }) }
const openPage = (id: string) => act(() => {
  useWebviewStore.getState().setOpen(id, true)
  useWebviewStore.getState().navigate(id, 'https://example.com/' + id)
})
const openArtifacts = (id: string) => act(() => {
  useWebviewStore.getState().setOpen(id, true)
  useWebviewStore.getState().openAccountPane(id, 'profile-aaa111')
})
const pageVisibles = (id: string) => api.setVisible.mock.calls.filter((c: unknown[]) => c[0] === id).map((c: unknown[]) => c[1])
const accountVisibles = (id: string) =>
  acct.paneVisible.mock.calls.filter((c: Array<{ sessionId: string }>) => c[0].sessionId === id).map((c: Array<{ visible: boolean }>) => c[0].visible)
const overlays = () => usePaneOcclusionStore.getState().overlays

/** Session s1 shows its page, and the user freezes it: the modal is up. */
async function freezeInS1() {
  openPage('s1')
  show('s1')
  await wait(30)
  expect(pageVisibles('s1').at(-1)).toBe(true)
  const freeze = container.querySelector('[data-testid="tab-s1"] button[title="Freeze + annotate with Excalidraw"]') as HTMLButtonElement
  expect(freeze).toBeTruthy()
  await act(async () => { freeze.click() })
  await wait(30)
  expect(container.querySelector('[data-testid="freeze-modal"]')).toBeTruthy()
  expect(overlays()).toBe(1)
}

describe('a Freeze modal left open in a background session', () => {
  it('the stand-in holds the flag the way the real modal does: for as long as it is mounted', () => {
    const real = readFileSync(resolve(process.cwd(), 'src/renderer/components/ExcalidrawModal.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(real).toMatch(/\n\s+useOccludesNativePanes\(\)\n/)
  })

  it("REGRESSION: Ctrl+Tab to a session with its browser pane open: that pane opens and shows; back again, the modal holds once more", async () => {
    openPage('s2')
    await freezeInS1()

    show('s2')
    await wait(30)
    // The modal is still mounted, in the hidden session, and holds nothing.
    expect(container.querySelector('[data-testid="tab-s1"] [data-testid="freeze-modal"]')).toBeTruthy()
    expect(overlays()).toBe(0)
    expect(api.open.mock.calls.some((c: unknown[]) => c[0] === 's2')).toBe(true)
    expect(pageVisibles('s2').at(-1)).toBe(true)

    show('s1')
    await wait(30)
    expect(overlays()).toBe(1)
    expect(pageVisibles('s1').at(-1)).toBe(false)
  })

  it("the owner's case: the artifacts pane in the session switched to opens and shows beside a Freeze left in another", async () => {
    openArtifacts('s2')
    await freezeInS1()

    show('s2')
    await wait(30)
    expect(overlays()).toBe(0)
    expect(acct.paneOpen.mock.calls.some((c: Array<{ sessionId: string }>) => c[0].sessionId === 's2')).toBe(true)
    expect(accountVisibles('s2').at(-1)).toBe(true)
  })
})
