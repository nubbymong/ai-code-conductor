// @vitest-environment jsdom
/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2): while a tab's
 * link is off (Disconnected), the status line holds every control back and
 * refuses its press (SessionStatusStrip holdWhileLinked), but Reconnect on a
 * tab this computer's session helper holds is the one control that takes a
 * press then: it reaches main (pty.reconnectHeld). With the link up, it asks
 * main nothing. On a Claude Code tab's strip and on a Terminal only tab's.
 * The harness is session-status-strip-remote-usage.test.tsx's.
 *
 * jsdom draws no style sheet, so the look and the pointer of the hold (the
 * strip's rule in styles.css, which dims the controls and takes their
 * pointer while a link state is set) are read from styles.css: the live
 * Reconnect is raised over it, and its neighbours stay held.
 *
 * Mutants this must catch: the strip's hold refusing the live Reconnect too;
 * the style sheet leaving the live Reconnect dimmed and without its pointer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel(sessionState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }), restartSessionNow: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {}, waitingTo: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { useHeldLinkStore, _resetHeldLinksForTest } = await import('../../../src/renderer/utils/heldLink')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')

let container: HTMLDivElement
let root: Root
let reconnectHeld: ReturnType<typeof vi.fn>

/** The app's bridge as the strip reads it: the PTY calls named here, and
 *  every other one quiet (a call answers a function that is also a promise
 *  of null, so a read gets nothing and a listener's disposer runs). */
function quietBridge(known: Record<string, unknown>): unknown {
  const answer = () => Object.assign(() => {}, { then: (f: (v: null) => unknown) => Promise.resolve(null).then(f) })
  const quiet = new Proxy({}, { get: () => answer })
  return new Proxy(known, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : quiet) })
}

beforeEach(() => {
  reconnectHeld = vi.fn(async () => 'started')
  ;(globalThis as any).window.electronAPI = quietBridge({ pty: { write: vi.fn(), reconnectHeld } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  _resetHeldLinksForTest()
  useTabLinkStore.setState({ links: {} })
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const draw = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const reconnect = () => container.querySelector('[data-testid="strip-reconnect"]') as HTMLButtonElement
const press = async (b: HTMLElement) => { await act(async () => { b.click() }); for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() }) }

function held(off: boolean) {
  useHeldLinkStore.setState({ tabs: { s1: { terminal: 1, off, pressed: false } } })
  useTabLinkStore.setState({ links: off ? { s1: 'off' } : {} })
}

describe('the status line while a held tab\'s link is off', () => {
  for (const kind of ['a Claude Code tab', 'a Terminal only tab'] as const) {
    it(`${kind}: Reconnect takes the press and reaches main; Restart is still refused`, async () => {
      sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', status: 'idle', ...(kind === 'a Terminal only tab' ? { shellOnly: true } : {}) }]
      held(true)
      draw()
      expect(container.querySelector('[data-strip]')!.getAttribute('data-link')).toBe('off')
      await press(reconnect())
      expect(reconnectHeld).toHaveBeenCalledWith('s1')
      await press(container.querySelector('[data-testid="strip-restart"]') as HTMLElement)
      expect(document.body.querySelector('[data-testid="restart-warning"]')).toBeNull()
    })

    it(`${kind}: with the link up, Reconnect asks main nothing`, async () => {
      sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', status: 'idle', ...(kind === 'a Terminal only tab' ? { shellOnly: true } : {}) }]
      held(false)
      draw()
      await press(reconnect())
      expect(reconnectHeld).not.toHaveBeenCalled()
    })
  }

  it('the style sheet raises the live Reconnect over the hold, and keeps its neighbours held', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    expect(css).toMatch(/\[data-strip\]\[data-link\] \[data-strip-ctrl\] > \* \{[^}]*pointer-events: ?none/)
    expect(css).toContain('[data-strip][data-link="off"] [data-strip-ctrl] > [data-strip-restart]:has(> [data-held-reconnect="live"]) { opacity: 1; pointer-events: auto; }')
    expect(css).toContain('[data-strip][data-link="off"] [data-strip-restart]:has(> [data-held-reconnect="live"]) > :not([data-held-reconnect="live"]) { opacity: .4; pointer-events: none; }')
    // The control the rules name is the one drawn.
    sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', status: 'idle' }]
    held(true)
    draw()
    expect(reconnect().getAttribute('data-held-reconnect')).toBe('live')
    expect(reconnect().parentElement!.hasAttribute('data-strip-restart')).toBe(true)
    expect(reconnect().parentElement!.parentElement!.hasAttribute('data-strip-ctrl')).toBe(true)
  })
})
