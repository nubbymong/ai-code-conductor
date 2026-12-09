// @vitest-environment jsdom
/**
 * 2.1.3-beta.33, lane V1 (the Fable review of the released beta.32, finding
 * 2; the approved "Notices and dialogs" mockup v1, its Restart state): the
 * status line's Restart is one button that restarts the tab's CLI and reads
 * Restarting while it does (components/RestartWord.tsx; the tab's link is
 * `restarting`, stores/tabLinkStore.ts), back to Restart on the new start's
 * first output. A press that was refused changes nothing. The word fades in
 * when it changes (never on its first draw), and with reduced motion it
 * changes at once. The same for a terminal-only tab's Restart and for the
 * Restart menu of a tab on another machine (RemoteRestartControl).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [] }
const settingsState: any = { settings: {} }
const restartState = vi.hoisted(() => ({ result: true, calls: 0 }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel({ profiles: [] }) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({
  useRestartSession: () => ({ restart: () => { restartState.calls++; return restartState.result } }),
}))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {} }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { RemoteRestartControl } = await import('../../../src/renderer/components/RemoteRestartControl')
const { RestartWord, restartWord } = await import('../../../src/renderer/components/RestartWord')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')

let container: HTMLDivElement
let root: Root
let reduced = false
const originalMatchMedia = window.matchMedia
beforeEach(() => {
  reduced = false
  ;(window as any).matchMedia = (q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  ;(window as any).electronAPI = { pty: { write: vi.fn(), kill: vi.fn() } }
  sessionState.sessions = [{ id: 's1', provider: 'claude', sessionType: 'local', contextPercent: 10, createdAt: 1 }]
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} }
  restartState.result = true
  restartState.calls = 0
  useTabLinkStore.setState({ links: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  ;(window as any).matchMedia = originalMatchMedia
  useTabLinkStore.setState({ links: {} })
})

const strip = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const button = () => container.querySelector('[data-testid="strip-restart"]') as HTMLButtonElement
const word = () => container.querySelector('[data-testid="restart-word"]') as HTMLElement
const fadedIn = () => word().querySelector('.restart-word-in') !== null
const link = (state: 'attaching' | 'restarting' | 'off' | null) => act(() => { useTabLinkStore.getState().set('s1', state) })

describe('the status line\'s Restart reads Restarting while its tab restarts', () => {
  it('a press that restarts: Restarting, its tab\'s link restarting; the new start\'s first output: Restart again', () => {
    strip()
    expect(button().textContent).toBe('Restart')
    expect(button().getAttribute('title')).toBe('Restart session')
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(button().textContent).toBe('Restarting')
    expect(word().hasAttribute('data-restarting')).toBe(true)
    // TerminalView clears the link on the first output of the new start.
    link(null)
    expect(button().textContent).toBe('Restart')
    expect(word().hasAttribute('data-restarting')).toBe(false)
  })

  it('a press that was refused (restart() false): nothing is held back, the word stays', () => {
    restartState.result = false
    strip()
    act(() => { button().click() })
    expect(restartState.calls).toBe(1)
    expect(useTabLinkStore.getState().links.s1).toBeUndefined()
    expect(button().textContent).toBe('Restart')
  })

  it('the app\'s own restart (a lost terminal started again) reads Restarting too; re-attaching and off do not', () => {
    strip()
    link('restarting')
    expect(button().textContent).toBe('Restarting')
    link('attaching')
    expect(button().textContent).toBe('Restart')
    link('off')
    expect(button().textContent).toBe('Restart')
  })

  it('the word fades in when it changes, never on its first draw; the strip keeps one button', () => {
    strip()
    expect(fadedIn()).toBe(false)
    link('restarting')
    expect(fadedIn()).toBe(true)
    link(null)
    expect(fadedIn()).toBe(true)
    expect(container.querySelectorAll('[data-testid="strip-restart"]')).toHaveLength(1)
    // Drawn first while it restarts (a tab change to a tab restarting): in
    // place at once, with no fade.
    act(() => { root.unmount() })
    root = createRoot(container)
    useTabLinkStore.getState().set('s1', 'restarting')
    strip()
    expect(button().textContent).toBe('Restarting')
    expect(fadedIn()).toBe(false)
  })

  it('reduced motion: the word changes at once, with no fade', () => {
    reduced = true
    strip()
    link('restarting')
    expect(button().textContent).toBe('Restarting')
    expect(fadedIn()).toBe(false)
  })

  it('a terminal-only tab\'s Restart does the same', () => {
    sessionState.sessions = [{ id: 's1', shellOnly: true, createdAt: 1 }]
    strip()
    expect(button().textContent).toBe('Restart')
    act(() => { button().click() })
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(button().textContent).toBe('Restarting')
  })

  it('restartWord: the two words', () => {
    expect(restartWord(false)).toBe('Restart')
    expect(restartWord(true)).toBe('Restarting')
  })
})

describe('the Restart menu of a tab on another machine (RemoteRestartControl)', () => {
  const session = { id: 's1', label: 'pi work', provider: 'claude', sessionType: 'ssh', remoteVia: 'helper', createdAt: 1, sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~' } } as any
  const draw = () => act(() => { root.render(<RemoteRestartControl session={session} machine="Pi" onNote={() => {}} pillClass="pill" />) })
  const trigger = () => container.querySelector('[data-testid="remote-restart"]') as HTMLButtonElement
  const item = (key: string) => document.body.querySelector(`[data-testid="remote-restart-${key}"]`) as HTMLButtonElement | null

  it('its trigger reads Restarting while the tab restarts; its Restart item makes it so, a refused one does not', () => {
    draw()
    expect(trigger().textContent).toBe('Restart')
    act(() => { trigger().click() })
    act(() => { item('tab')!.click() })
    expect(useTabLinkStore.getState().links.s1).toBe('restarting')
    expect(trigger().textContent).toBe('Restarting')
    link(null)
    expect(trigger().textContent).toBe('Restart')
    restartState.result = false
    act(() => { trigger().click() })
    act(() => { item('tab')!.click() })
    expect(useTabLinkStore.getState().links.s1).toBeUndefined()
    expect(trigger().textContent).toBe('Restart')
  })
})

describe('RestartWord on its own', () => {
  it('reads its own tab\'s link, never another\'s', () => {
    act(() => { root.render(<RestartWord sessionId="s2" />) })
    link('restarting')
    expect(container.textContent).toBe('Restart')
    act(() => { useTabLinkStore.getState().set('s2', 'restarting') })
    expect(container.textContent).toBe('Restarting')
  })
})
