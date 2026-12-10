// @vitest-environment jsdom
/**
 * The status strip's pickers take no key while a page tab is in front
 * (aicc_planning#501, follow-up 2).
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
 * 2.1.3-beta.33 (lane V1, L8's open point 2; the approved Switch Account
 * menu and dialog mockup v3): the strip's account pill opens the one Switch
 * Account dialog (switch-account/SwitchAccountDialog.tsx, drawn at the app's
 * root), as the session menu's "Other accounts..." does, and no list of its
 * own: no popup is left behind a page tab to hear its keys. The popup itself
 * still serves the Model and effort picker, and keeps its rule.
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
const { default: ToolbarPopup } = await import('../../../src/renderer/components/ToolbarPopup')
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useSwitchDialogStore } = await import('../../../src/renderer/components/switch-account/SwitchAccountDialog')

let container: HTMLDivElement
let root: Root
let switched: ReturnType<typeof vi.fn>
let platform: unknown

beforeEach(() => {
  // Switch account for Claude Code is offered on Windows (sessionLaunch.ts).
  platform = (window as any).electronPlatform
  ;(window as any).electronPlatform = 'win32'
  ;(window as any).electronAPI = { pty: { write: vi.fn() } }
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', profileId: 'p-work', createdAt: 1000, contextPercent: 10 }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  switched = vi.fn()
  switchAccount.fn = switched
  useSwitchDialogStore.setState({ sessionId: null })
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
  useSwitchDialogStore.setState({ sessionId: null })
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
const pill = () => container.querySelector('[title="Switch account (respawns + resumes this session)"]') as HTMLButtonElement | null
const pickerOpen = () => (container.textContent ?? '').includes('Switch account')
function press(el: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => { el.dispatchEvent(e) })
  return e
}

describe("the strip's account pill opens the Switch Account dialog", () => {
  it('a click asks for the dialog for its own tab; the strip draws no list of its own', () => {
    render('sessions', vi.fn())
    expect(pill(), 'the strip offers Switch account').not.toBeNull()
    expect(pill()!.getAttribute('aria-haspopup')).toBe('dialog')
    act(() => { pill()!.click() })
    expect(useSwitchDialogStore.getState().sessionId).toBe('s1')
    expect(pickerOpen()).toBe(false)
    expect(container.querySelector('[role="menu"], [role="listbox"]')).toBeNull()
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

describe('the popup on its own, its props unchanged across the tab switch (a parent that does not draw again)', () => {
  const sections = [{ title: 'Switch account', items: [{ label: 'Work', value: 'p-work' }, { label: 'Home', value: 'p-home' }] }]
  it('hidden, it hears nothing; shown again, it picks: it follows its tab by itself, not by its parent drawing again', () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    const at = (shown: boolean) => act(() => { root.render(<TabOnScreen shown={shown}><ToolbarPopup sections={sections} onSelect={onSelect} onClose={onClose} /></TabOnScreen>) })
    at(true)
    at(false)
    press(document.body, '1')
    press(document.body, 'Escape')
    expect(onSelect).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    at(true)
    press(document.body, '1')
    expect(onSelect).toHaveBeenCalledWith(0, 'p-work')
  })

  it('on screen: Ctrl+2 (a jump to tab 2), Alt+2 and Cmd+2 pick nothing; a plain 2 picks the second item (section 0); Escape closes it', () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    act(() => { root.render(<TabOnScreen shown><ToolbarPopup sections={sections} onSelect={onSelect} onClose={onClose} /></TabOnScreen>) })
    press(document.body, '2', { ctrlKey: true })
    press(document.body, '2', { altKey: true })
    press(document.body, '2', { metaKey: true })
    expect(onSelect).not.toHaveBeenCalled()
    press(document.body, '2')
    expect(onSelect).toHaveBeenCalledWith(0, 'p-home')
    press(document.body, 'Escape')
    expect(onClose).toHaveBeenCalled()
  })
})
