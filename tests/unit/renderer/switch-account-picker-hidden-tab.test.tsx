// @vitest-environment jsdom
/**
 * The status strip's pickers take no key while a page tab is in front.
 *
 * The Switch account picker (and the Model and effort picker) is a
 * ToolbarPopup in the session strip, which sits in the session area. App keeps
 * the session area mounted while a page tab shows, and the strip keeps its
 * open picker across that. The popup listened on window for Escape and for
 * the digits 1 to 9 with no check that it could be seen: open the picker,
 * press Ctrl+Tab to a page, type 1 into a page's field, and the hidden picker
 * switched the session to account 1 (a respawn and resume) with nothing on
 * screen to say why. It now hears nothing while its tab is hidden, and a digit
 * pressed with Ctrl, Alt or Cmd (Ctrl+3 jumps to a tab) picks nothing.
 *
 * This is the real strip, its account pill clicked open the way a user opens
 * it; only the switch itself is a stand-in, so a pick is recorded, not run.
 *
 * 2.1.3-beta.44 (the approved drawing "Switch account" v4): the strip's
 * account pill opens the one Switch account list (switch-account/SwitchMenu.tsx,
 * drawn at the app's root), which closes when its tab leaves the screen
 * (switch-menu.test.tsx) and takes no digit: nothing is left behind a page tab
 * to hear a key.
 *
 * 2.1.3-beta.38 (lane MENU38): the Model and effort picker is the one menu
 * part (ui/ItemMenu.tsx), and the popup is gone. The part closes when its tab
 * leaves the screen, so nothing is left behind a page tab to hear a key. The
 * Model and Effort controls (lane PICKM38, strip/ModelEffortControls.tsx)
 * draw it with no digit keys: a digit picks nothing, in the menu or out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const switchAccount = vi.hoisted(() => ({ fn: null as null | ((sessionId: string, next: string | undefined) => void) }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({
    profiles: [
      { id: 'p-work', name: 'Work', accountEmail: 'work@example.com', createdAt: 0 },
      { id: 'p-home', name: 'Home', accountEmail: 'home@example.com', createdAt: 0 },
    ],
  }),
}))
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({ useCodexReviewUsage: () => null }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useSwitchAccount')>()),
  useSwitchAccount: () => (id: string, next: string | undefined) => switchAccount.fn?.(id, next),
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { ItemMenu } = await import('../../../src/renderer/components/ui/ItemMenu')
const { modelMenu } = await import('../../../src/renderer/components/strip/ModelEffortControls')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { endHush, useSwitchMenuStore } = await import('../../../src/renderer/components/switch-account/switchMenuStore')
const { useSwitchChoiceStore } = await import('../../../src/renderer/hooks/useSwitchAccount')

let container: HTMLDivElement
let root: Root
let switched: ReturnType<typeof vi.fn>
let platform: unknown

beforeEach(() => {
  endHush()
  composeRendererProviders()
  // Switch account for Claude Code is offered on Windows (sessionLaunch.ts).
  platform = (window as any).electronPlatform
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = { pty: { write: vi.fn() } }
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', profileId: 'p-work', createdAt: 1000, contextPercent: 10 }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  switched = vi.fn()
  switchAccount.fn = switched
  useSwitchMenuStore.getState().close()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  ;(window as any).electronPlatform = platform
  delete (window as any).electronAPI
  switchAccount.fn = null
  useSwitchMenuStore.getState().close()
})

/** App's layout: the session area (the strip) and a page tab, both mounted, one shown. */
function Shell({ view, onPageKey }: { view: 'sessions' | 'page'; onPageKey: (e: KeyboardEvent) => void }) {
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    const el = ref.current!
    el.addEventListener('keydown', onPageKey)
    return () => el.removeEventListener('keydown', onPageKey)
  }, [onPageKey])
  return (
    <>
      <TabOnScreen shown={view === 'sessions'}>
        <div style={{ display: view === 'sessions' ? 'flex' : 'none' }}><SessionStatusStrip sessionId="s1" /></div>
      </TabOnScreen>
      <div style={{ display: view === 'page' ? 'flex' : 'none' }}>
        <TabOnScreen shown={view === 'page'}><input ref={ref} data-testid="page-field" /></TabOnScreen>
      </div>
    </>
  )
}

const render = (view: 'sessions' | 'page', onPageKey: (e: KeyboardEvent) => void) => act(() => { root.render(<Shell view={view} onPageKey={onPageKey} />) })
const pill = () => container.querySelector('[data-testid="strip-account-pill"]') as HTMLButtonElement | null
const pickerOpen = () => (container.textContent ?? '').includes('Switch account')
function press(el: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => { el.dispatchEvent(e) })
  return e
}

describe("the strip's account pill opens the Switch account list", () => {
  it('a click asks for the list for its own tab; the strip draws no list of its own', () => {
    render('sessions', vi.fn())
    expect(pill(), 'the strip offers Switch account').not.toBeNull()
    expect(pill()!.getAttribute('aria-haspopup')).toBe('dialog')
    act(() => { pill()!.click() })
    expect(useSwitchMenuStore.getState().open).toMatchObject({ sessionId: 's1', from: 'strip' })
    expect(pickerOpen()).toBe(false)
    expect(container.querySelector('[role="menu"], [role="listbox"]')).toBeNull()
  })

  it('the account a switch goes to hovers with what it waits for; Switch waiting where nothing is said', () => {
    const said = () => container.querySelector('[data-testid="strip-switch-waiting"]')?.getAttribute('title')
    try {
      act(() => { useSwitchChoiceStore.setState({ waiting: { s1: 'p-home' }, waitingFor: { s1: 5 } }) })
      render('sessions', vi.fn())
      expect(said()).toBe('Waiting: 5 background tasks')
      for (const [hold, words] of [[1, '1 background task'], ['turn', 'the current reply'], ['question', 'an open question'], ['link', 'no connection'], ['switch', 'another session\'s switch']] as const) {
        act(() => { useSwitchChoiceStore.setState({ waitingFor: { s1: hold } }) })
        expect(said()).toBe(`Waiting: ${words}`)
      }
      // A sign-in's question, with no wait: its account stands there too.
      act(() => { useSwitchChoiceStore.setState({ waiting: {}, waitingFor: {}, request: { sessionId: 's1', toId: 'p-home', afterSignIn: true, proceed: () => {} } }) })
      expect(said()).toBe('Switch waiting')
    } finally {
      useSwitchChoiceStore.setState({ waiting: {}, waitingFor: {}, request: null })
    }
  })

  // Lane V1 review (NIT): the pill's wrapper was `relative` to anchor the
  // popup it opened; with the popup gone it only keeps the pill from shrinking.
  it('its wrapper only keeps the pill from shrinking: no positioning left over from the popup', () => {
    render('sessions', vi.fn())
    const wrap = pill()!.parentElement!
    expect(wrap.classList.contains('shrink-0')).toBe(true)
    expect(wrap.classList.contains('relative')).toBe(false)
  })

  it('no popup is left open behind a page tab: a 1 typed into a page field, and digits on the session, switch nothing', () => {
    const pageKey = vi.fn()
    render('sessions', pageKey)
    act(() => { pill()!.click() })
    render('page', pageKey)
    const field = container.querySelector('[data-testid="page-field"]')!
    const one = press(field, '1')
    expect(pageKey).toHaveBeenCalledTimes(1)
    expect(one.defaultPrevented).toBe(false)
    render('sessions', pageKey)
    press(document.body, '2')
    expect(switched).not.toHaveBeenCalled()
  })
})

describe("the strip's Model control opens the Model menu, which a page tab in front closes", () => {
  const modelPill = () => container.querySelector('[title="Model"]') as HTMLButtonElement | null
  const modelMenuOpen = () => document.querySelector('[data-testid="model-menu"]') !== null
  it('a click opens it from the pill; Ctrl+Tab to a page closes it, and a 1 typed into a page field picks nothing', () => {
    const pageKey = vi.fn()
    render('sessions', pageKey)
    expect(modelPill()!.getAttribute('aria-haspopup')).toBe('menu')
    expect(modelPill()!.getAttribute('aria-expanded')).toBe('false')
    act(() => { modelPill()!.click() })
    expect(modelMenuOpen()).toBe(true)
    expect(modelPill()!.getAttribute('aria-expanded')).toBe('true')
    render('page', pageKey)
    expect(modelMenuOpen()).toBe(false)
    const one = press(container.querySelector('[data-testid="page-field"]')!, '1')
    expect(pageKey).toHaveBeenCalledTimes(1)
    expect(one.defaultPrevented).toBe(false)
    expect((window as any).electronAPI.pty.write).not.toHaveBeenCalled()
  })
})

describe('the Model menu on its own, its props unchanged across the tab switch (a parent that does not draw again)', () => {
  const rows = [{ id: 'kite-2', label: 'Kite 2', older: false }, { id: 'kite-3', label: 'Kite 3', older: false }]
  const now = { model: null, name: null, level: null, byDefault: false, picker: false }
  it('hidden, it closes and hears nothing: it follows its tab by itself, not by its parent drawing again', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    const at = (shown: boolean) => act(() => { root.render(<TabOnScreen shown={shown}><ItemMenu label="Model" items={modelMenu(rows, now, onPick)} at={document.body} onClose={onClose} /></TabOnScreen>) })
    at(true)
    expect(onClose).not.toHaveBeenCalled()
    at(false)
    expect(onClose).toHaveBeenCalledTimes(1)
    press(document.body, '1')
    press(document.body, 'Escape')
    expect(onPick).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('on screen: Ctrl+2 (a jump to tab 2), Alt+2, Cmd+2 and a plain 2 pick nothing (no digit keys); ArrowDown to the second row and a press on it (what Enter does on a button) picks it and closes it', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    act(() => { root.render(<TabOnScreen shown><ItemMenu label="Model" items={modelMenu(rows, now, onPick)} at={document.body} onClose={onClose} /></TabOnScreen>) })
    const focused = document.activeElement!
    expect(focused.closest('[role="menu"]')).not.toBeNull()
    press(focused, '2', { ctrlKey: true })
    press(focused, '2', { altKey: true })
    press(focused, '2', { metaKey: true })
    expect(onPick).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    press(focused, '2')
    expect(onPick).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    press(focused, 'ArrowDown')
    act(() => { (document.activeElement as HTMLButtonElement).click() })
    expect(onPick).toHaveBeenCalledWith('kite-3')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('on screen: Escape closes it, and picks nothing', () => {
    const onPick = vi.fn()
    const onClose = vi.fn()
    act(() => { root.render(<TabOnScreen shown><ItemMenu label="Model" items={modelMenu(rows, now, onPick)} at={document.body} onClose={onClose} /></TabOnScreen>) })
    press(document.activeElement!, 'Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onPick).not.toHaveBeenCalled()
  })
})
