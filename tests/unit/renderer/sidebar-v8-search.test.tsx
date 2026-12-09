// @vitest-environment jsdom
// 2.1.3-beta.33 lane SB: the sidebar's search, as the approved "Sidebar and
// title bar" mockup v8 draws it (canvas 5b62f2d2c19a90a247b94b0e, .t-search
// and .t-sug). It is there ONLY while the list holds more than the panel can
// show: a live measure of the list (scrollHeight against clientHeight), never
// a count of its rows. It names up to six matches under the field, best
// first; Up and Down walk them, Enter or a click goes to one, Escape clears.
// In Saved, going brings the entry into view, lit, with the focus on it; in
// Running it opens the session. It dims what does not match: nothing moves.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings, updateSettings: () => {}, isLoaded: true }
  const useSettingsStore: any = (sel: any) => sel(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: async () => true, saveConfigDebounced: () => {} }))
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => {
  const STATE = { meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }
  const useAppMetaStore: any = (sel: any) => sel(STATE)
  useAppMetaStore.getState = () => STATE
  return { useAppMetaStore }
})
vi.mock('../../../src/renderer/components/SessionDialog', () => ({ default: () => React.createElement('div', { 'data-testid': 'session-dialog' }) }))
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill: () => {} } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: SidebarSearch } = await import('../../../src/renderer/components/sidebar/SidebarSearch')
const { matchRank, suggestionsFor, listOverflows, SUGGEST_MAX } = await import('../../../src/renderer/components/sidebar/listSearch')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any
const sess = (id: string, configId?: string, extra: Record<string, unknown> = {}) =>
  ({ id, configId, label: `session ${id}`, workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', ...extra }) as any

/** A list's measure, as the browser would give it: how tall its rows are
 *  against how tall its box is. jsdom lays nothing out, so each list is
 *  given one. */
const sizes = new WeakMap<Element, { scroll: number; client: number }>()
const realScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
const realClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
function measureAs(el: Element, scroll: number, client: number) { sizes.set(el, { scroll, client }) }

describe('the pure rules (listSearch.ts)', () => {
  it('rank: starts with 0, a word starts with 1, anywhere 2, missing -1', () => {
    expect(matchRank('api tools', 'api')).toBe(0)
    expect(matchRank('my api', 'api')).toBe(1)
    expect(matchRank('rapid', 'api')).toBe(2)
    expect(matchRank('web', 'api')).toBe(-1)
    expect(matchRank('web', '  ')).toBe(-1)
    expect(matchRank('API Tools', ' api ')).toBe(0)
  })

  it('suggestions: best first, list order within a rank, at most six; none while nothing is typed', () => {
    const items = ['rapid', 'my api', 'api one', 'web', 'api two', 'x-api', 'apis', 'zapi', 'api 3', 'api 4']
      .map((name, i) => ({ id: String(i), name, machine: 'Local' }))
    const got = suggestionsFor(items, 'api')
    expect(SUGGEST_MAX).toBe(6)
    expect(got.map((s) => s.name)).toEqual(['api one', 'api two', 'apis', 'api 3', 'api 4', 'my api'])
    expect(got[5].at).toBe(3)
    expect(suggestionsFor(items, '')).toEqual([])
  })

  it('a list overflows when its rows are taller than its box, by more than a pixel', () => {
    expect(listOverflows({ scrollHeight: 400, clientHeight: 300 })).toBe(true)
    expect(listOverflows({ scrollHeight: 301, clientHeight: 300 })).toBe(false)
    expect(listOverflows({ scrollHeight: 302, clientHeight: 300 })).toBe(true)
    expect(listOverflows(null)).toBe(false)
  })
})

describe('the field and its suggestions (SidebarSearch)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const items = [{ id: 'a', name: 'alpha one', machine: 'Local' }, { id: 'b', name: 'beta', machine: 'pi' }, { id: 'c', name: 'alpha three', machine: 'Local' }]

  function Harness({ on, onGo }: { on: boolean; onGo: (it: any) => void }) {
    const [q, setQ] = React.useState('')
    return React.createElement(SidebarSearch, { on, query: q, onQuery: setQ, items, onGo })
  }
  const input = () => container.querySelector('[data-testid="sidebar-search-input"]') as HTMLInputElement
  const type = (v: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), v)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const key = (k: string) => { const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); act(() => { input().dispatchEvent(ev) }); return ev }
  const options = () => [...container.querySelectorAll('[data-testid="sidebar-search-option"]')] as HTMLElement[]

  it('off, it is out of reach: inert, hidden from a reader, and not in the tab order', () => {
    act(() => root.render(React.createElement(Harness, { on: false, onGo: () => {} })))
    const label = container.querySelector('[data-testid="sidebar-search"]') as HTMLElement
    expect(label.hasAttribute('inert')).toBe(true)
    expect(label.getAttribute('aria-hidden')).toBe('true')
    expect(input().tabIndex).toBe(-1)
  })

  it('on, typing names the matches, the typed part in bold, with the machine; Down then Enter goes and clears', () => {
    const onGo = vi.fn()
    act(() => root.render(React.createElement(Harness, { on: true, onGo })))
    expect(input().tabIndex).toBe(0)
    act(() => { input().focus() })
    type('alp')
    expect(input().getAttribute('aria-expanded')).toBe('true')
    expect(options().map((o) => o.querySelector('.t-sug-n')!.textContent)).toEqual(['alpha one', 'alpha three'])
    expect(options()[0].querySelector('b')!.textContent).toBe('alp')
    expect(options()[0].querySelector('.t-sug-m')!.textContent).toBe('Local')
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    key('ArrowDown')
    expect(options()[1].getAttribute('aria-selected')).toBe('true')
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[1].id)
    key('ArrowDown')
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    key('ArrowUp')
    const ev = key('Enter')
    expect(ev.defaultPrevented).toBe(true)
    expect(onGo).toHaveBeenCalledTimes(1)
    expect(onGo.mock.calls[0][0].id).toBe('c')
    expect(input().value).toBe('')
  })

  it('a click on a name goes to it', () => {
    const onGo = vi.fn()
    act(() => root.render(React.createElement(Harness, { on: true, onGo })))
    act(() => { input().focus() })
    type('beta')
    act(() => { options()[0].click() })
    expect(onGo.mock.calls[0][0].id).toBe('b')
  })

  it('Escape clears what is typed, and is kept from reaching anything else', () => {
    // The sidebar's own Escape (leave Select) listens above the field.
    const outer = vi.fn()
    act(() => root.render(React.createElement('div', { onKeyDown: outer }, React.createElement(Harness, { on: true, onGo: () => {} }))))
    act(() => { input().focus() })
    type('alp')
    const ev = key('Escape')
    expect(ev.defaultPrevented).toBe(true)
    expect(outer).not.toHaveBeenCalled()
    expect(input().value).toBe('')
    expect(options()).toEqual([])
    // Nothing typed: Escape is left for what is nearer the page (Select).
    expect(key('Escape').defaultPrevented).toBe(false)
    expect(outer).toHaveBeenCalledTimes(1)
  })
})

describe('in the sidebar: present only while the list overflows (mockup v8)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return sizes.get(this)?.scroll ?? 0 } })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return sizes.get(this)?.client ?? 0 } })
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home', collapsed: true }],
      sections: [],
      configs: [cfg('c1', { groupId: 'home', label: 'alpha one' }), cfg('c2', { label: 'beta' }), cfg('c3', { label: 'alpha three' })],
    } as any)
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    if (realScroll) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', realScroll)
    if (realClient) Object.defineProperty(HTMLElement.prototype, 'clientHeight', realClient)
    vi.useRealTimers()
  })
  const side = () => container.querySelector('[data-testid="sidebar"]') as HTMLElement
  const input = () => container.querySelector('[data-testid="sidebar-search-input"]') as HTMLInputElement
  const type = (v: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), v)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const saved = () => act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  const settle = () => act(() => { vi.advanceTimersByTime(100) })

  it('a list that fits has no search; the same list grown past its box has one, measured again on a resize', () => {
    render(); saved()
    const list = container.querySelector('[data-testid="saved-list"]') as HTMLElement
    measureAs(list, 200, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    expect(side().hasAttribute('data-search')).toBe(false)
    expect(container.querySelector('[data-testid="sidebar-search"]')!.hasAttribute('inert')).toBe(true)
    // Three rows either way: it is the measure that counts, not how many.
    measureAs(list, 600, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    expect(side().hasAttribute('data-search')).toBe(true)
    expect(container.querySelector('[data-testid="sidebar-search"]')!.hasAttribute('inert')).toBe(false)
    measureAs(list, 400, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    expect(side().hasAttribute('data-search')).toBe(false)
  })

  it('stays while something is typed even once the list fits; a non-match dims, nothing is taken out', () => {
    useConfigStore.setState({ groups: [{ id: 'home', name: 'Home', collapsed: false }] } as any)
    render(); saved()
    const list = container.querySelector('[data-testid="saved-list"]') as HTMLElement
    measureAs(list, 600, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    type('alpha')
    measureAs(list, 300, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    expect(side().hasAttribute('data-search')).toBe(true)
    const rows = [...container.querySelectorAll('[data-testid="saved-tab"] [data-config-id]')] as HTMLElement[]
    expect(rows.map((r) => r.getAttribute('data-config-id'))).toEqual(['c1', 'c2', 'c3'])
    expect(rows.map((r) => r.hasAttribute('data-dim'))).toEqual([false, true, false])
  })

  it('Saved: Enter goes to the entry: its folded group opens, it is lit for a moment and has the focus', () => {
    render(); saved()
    const list = container.querySelector('[data-testid="saved-list"]') as HTMLElement
    measureAs(list, 600, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    act(() => { input().focus() })
    type('alpha o')
    act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(useConfigStore.getState().groups.find((g) => g.id === 'home')!.collapsed).toBe(false)
    act(() => { vi.advanceTimersByTime(10) })
    const row = container.querySelector('[data-config-id="c1"]') as HTMLElement
    expect(row.hasAttribute('data-found')).toBe(true)
    expect(input().value).toBe('')
    act(() => { vi.advanceTimersByTime(2700) })
    expect(row.hasAttribute('data-found')).toBe(false)
  })

  it('Running: Enter opens the session it names', () => {
    useSessionStore.setState({ sessions: [sess('s1', undefined, { label: 'web api' }), sess('s2', undefined, { label: 'docs' })], activeSessionId: 's2' })
    render()
    const list = container.querySelector('[data-testid="running-list"]') as HTMLElement
    measureAs(list, 600, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    expect(side().hasAttribute('data-search')).toBe(true)
    act(() => { input().focus() })
    type('web')
    act(() => { input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(useSessionStore.getState().activeSessionId).toBe('s1')
  })

  it('the search is the view\'s own: a change of view clears it', () => {
    render(); saved()
    const list = container.querySelector('[data-testid="saved-list"]') as HTMLElement
    measureAs(list, 600, 400)
    act(() => { window.dispatchEvent(new Event('resize')) }); settle()
    type('alpha')
    act(() => { (container.querySelector('[data-testid="panel-tab-running"]') as HTMLButtonElement).click() })
    expect(input().value).toBe('')
  })
})

// The beta.33 surface sweep for the sidebar (AGENTS.md): a tip for the
// search and one for the compact view, the Feature Guide's line, and no tip
// left that sends the reader to a part v8 took away (the pencil on a config
// row, the Quick Start header's Select, the bar along the bottom).
describe('the words that say it (tips, the Feature Guide, the tour)', () => {
  it('a tip for the search and one for the compact view', async () => {
    const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')
    const body = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)?.variants.primary.body ?? ''
    expect(body('tip.sidebar-search')).toContain('When the sidebar\'s list holds more than the panel shows, **Search** appears')
    expect(body('tip.sidebar-compact')).toContain('tick **Compact view**, or switch on **Compact sidebar** in **Settings > General**')
  })

  it('the Feature Guide says where Search and Compact view are, and how a row behaves', async () => {
    const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
    const sessions = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sessions')!.body
    expect(sessions).toContain('Search is there only while the list holds more than the panel shows')
    expect(sessions).toContain('Compact view, ticked in the sidebar\'s right-click menu or switched on as Compact sidebar in Settings, General')
    expect(sessions).toContain('A click on it starts it, or opens its session while one runs')
  })

  it('no tip, card or guide line sends the reader to a part v8 took away', async () => {
    const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')
    const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
    const { trainingSteps } = await import('../../../src/renderer/training-steps')
    const all = [
      ...TIPS_LIBRARY.map((t) => JSON.stringify(t.variants)),
      ...APP_KNOWLEDGE_SECTIONS.map((s) => s.body),
      ...trainingSteps.map((s) => JSON.stringify(s)),
    ].join('\n')
    for (const gone of ['the pencil on a saved', 'Hover a config', 'Quick Start header', 'a bar along the bottom counts', 'swaps the play button', 'Ask Conductor pill', 'one-click **Start**']) {
      expect(all, gone).not.toContain(gone)
    }
  })
})
