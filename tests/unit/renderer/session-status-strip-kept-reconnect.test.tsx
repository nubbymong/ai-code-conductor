// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (issue 805; the approved "Restart session" mockup v2): on a
 * tab on another machine that its machine's session helper keeps, once its
 * re-attach gave up (utils/keptLink.ts) its link is off, and the status line
 * holds every control back and refuses its press (SessionStatusStrip
 * holdWhileLinked), except Reconnect: raised and live, it is the one control
 * that takes a press, and it restarts the tab (the re-attach), keeping its
 * partner terminal. Restart, held back, opens no warning: it would end the
 * CLI on the machine, which is not the way back. Before any word, Reconnect
 * is the muted ghost as it was; once the link is back it is again.
 * The harness is session-status-strip-held-reconnect.test.tsx's.
 *
 * Mutants this must catch: Reconnect left a ghost after the word; the hold
 * refusing the live Reconnect too; Restart taking a press while the link is
 * off; the live Reconnect that restarts without keeping the partner; a
 * Reconnect that stays live once the link is back or is on its way
 * (attaching); a ghost Reconnect that stops restarting before any word.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [], getSession: (id: string) => sessionState.sessions.find((s: any) => s.id === id) }
const settingsState: any = { settings: { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }
const restartSessionNow = vi.hoisted(() => vi.fn((..._a: unknown[]) => true))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }), restartSessionNow }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {}, waitingTo: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { keptLinkWord, _resetKeptLinksForTest } = await import('../../../src/renderer/utils/keptLink')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

let container: HTMLDivElement
let root: Root

/** The app's bridge as the strip reads it: the PTY calls named here, and
 *  every other one quiet (a call answers a function that is also a promise
 *  of null, so a read gets nothing and a listener's disposer runs). */
function quietBridge(known: Record<string, unknown>): unknown {
  const answer = () => Object.assign(() => {}, { then: (f: (v: null) => unknown) => Promise.resolve(null).then(f) })
  const quiet = new Proxy({}, { get: () => answer })
  return new Proxy(known, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : quiet) })
}

const farTab = (over: Record<string, unknown> = {}) => ({
  id: 's1', provider: 'claude', sessionType: 'ssh', remoteVia: 'helper', status: 'idle', createdAt: 1,
  sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }, ...over,
})

beforeEach(() => {
  restartSessionNow.mockClear()
  // 2.1.3-beta.42 (REACH41 PR 3): the press goes to main's door; `restart` is the answer that runs the tab's own Restart.
  ;(globalThis as any).window.electronAPI = quietBridge({ pty: { write: vi.fn(), reconnectHeld: vi.fn(async () => 'restart') } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  _resetKeptLinksForTest()
  useTabLinkStore.setState({ links: {} })
  usePasteHintStore.setState({ notices: {}, held: {}, hints: {}, queued: {} })
  useHostAccountsStore.setState({ machines: [], loaded: true })
  sessionState.sessions = [farTab()]
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  document.body.querySelectorAll('[data-testid="restart-warning"]').forEach((n) => n.remove())
})

const draw = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })
const reconnect = () => container.querySelector('[data-testid="strip-reconnect"]') as HTMLButtonElement
const restart = () => container.querySelector('[data-testid="strip-restart"]') as HTMLButtonElement
const press = async (b: HTMLElement) => { await act(async () => { b.click() }); for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() }) }
const word = (w: 'retrying' | 'back' | 'gaveup', terminal = 1) => act(() => { keptLinkWord({ sessionId: 's1', terminal, word: w }) })

describe('the status line of a kept far tab whose re-attach gave up', () => {
  it('Reconnect is raised and live, the one control that takes a press: it asks main\'s door once, and its restart answer runs the tab\'s own Restart keeping its partner terminal', async () => {
    draw()
    word('gaveup')
    expect(container.querySelector('[data-strip]')!.getAttribute('data-link')).toBe('off')
    expect(reconnect().textContent).toBe('Reconnect')
    expect(reconnect().getAttribute('data-held-reconnect')).toBe('live')
    expect(reconnect().getAttribute('aria-disabled')).toBeNull()
    expect(reconnect().style.cursor).toBe('pointer')
    expect(reconnect().style.color).toBe('var(--text-primary)')
    await press(reconnect())
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow.mock.calls[0][0]).toMatchObject({ id: 's1' })
    expect(restartSessionNow.mock.calls[0][2]).toEqual({ keepPartner: true })
  })

  it('Restart is held back and opens no warning', async () => {
    draw()
    word('gaveup')
    expect(restart().getAttribute('aria-disabled')).toBe('true')
    await press(restart())
    expect(document.body.querySelector('[data-testid="restart-warning"]')).toBeNull()
    expect(restartSessionNow).not.toHaveBeenCalled()
  })

  it('the controls\' own rules draw it: Reconnect sits in the Restart cluster of the held controls', () => {
    draw()
    word('gaveup')
    expect(reconnect().parentElement!.hasAttribute('data-strip-restart')).toBe(true)
    expect(reconnect().parentElement!.parentElement!.hasAttribute('data-strip-ctrl')).toBe(true)
  })

  it('with its link back, Reconnect is the ghost again and asks nothing live', () => {
    draw()
    word('gaveup')
    word('back', 2)
    expect(container.querySelector('[data-strip]')!.hasAttribute('data-link')).toBe(false)
    expect(reconnect().getAttribute('data-held-reconnect')).toBeNull()
  })

  it('once a Reconnect is on its way (the link attaching) it is no longer live', () => {
    draw()
    word('gaveup')
    act(() => { useTabLinkStore.getState().set('s1', 'attaching') })
    expect(reconnect().getAttribute('data-held-reconnect')).toBeNull()
    expect(reconnect().getAttribute('aria-disabled')).toBe('true')
  })
})

describe('before any word', () => {
  it('Reconnect is the muted ghost it was, and its press asks main\'s door, whose restart answer runs the tab\'s own Restart keeping its partner', async () => {
    draw()
    expect(reconnect().getAttribute('data-held-reconnect')).toBeNull()
    expect(reconnect().getAttribute('aria-disabled')).toBeNull()
    expect(reconnect().style.color).toBe('var(--text-muted)')
    expect(reconnect().style.cursor).toBe('')
    await press(reconnect())
    expect(restartSessionNow).toHaveBeenCalledTimes(1)
    expect(restartSessionNow.mock.calls[0][2]).toEqual({ keepPartner: true })
  })
})
