// @vitest-environment jsdom
/**
 * The tab bar mirrors the sidebar's order (2.1.3-beta.33, lane V3; the
 * owner's direction of 2026-12-09): the sidebar's Running list top to bottom
 * is the tab strip left to right, live as sessions move or regroup. Each
 * section in its order (its groups, then its loose sessions), then the groups
 * in no section, then the loose sessions; within a list, the store's order
 * (which a drag or Move up / Move down changes). The Ask session, docked at
 * the sidebar's foot, comes after the sessions; pages stay after every
 * session tab. Ctrl+1 to 9 and Ctrl+Tab walk the same order.
 * (lib/sessionOrder.ts; TabBar.tsx; hooks/useKeyboardShortcuts.ts)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { ViewType } from '../../../src/renderer/types/views'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({ sendFetchRequestFor: vi.fn() }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { sidebarSessionOrder } = await import('../../../src/renderer/lib/sessionOrder')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useKeyboardShortcuts } = await import('../../../src/renderer/hooks/useKeyboardShortcuts')
const { DEFAULT_SHORTCUTS } = await import('../../../src/renderer/utils/shortcuts')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function s(id: string, configId?: string, over: Partial<Session> = {}): Session {
  return { id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...(configId ? { configId } : {}), ...over } as Session
}
const cfg = (id: string, over: { groupId?: string; sectionId?: string } = {}) => ({ id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', ...over }) as never

// The sidebar's lists: section A holds group G1 and its own loose configs;
// group G2 is in no section; c-loose is in neither.
const CONFIG = {
  sections: [{ id: 'A', name: 'A' }],
  groups: [{ id: 'G2', name: 'G2' }, { id: 'G1', name: 'G1', sectionId: 'A' }],
  configs: [cfg('c-g1', { groupId: 'G1' }), cfg('c-a', { sectionId: 'A' }), cfg('c-g2', { groupId: 'G2' }), cfg('c-loose')],
}
const ids = (list: Array<{ id: string }>) => list.map((x) => x.id)

describe('sidebarSessionOrder: the sidebar\'s order', () => {
  it('sections (their groups, then their loose), then the groups in no section, then the loose; Ask last', () => {
    const store = [s('loose1', 'c-loose'), s('ask', undefined, { kind: 'ask' }), s('g2a', 'c-g2'), s('a1', 'c-a'), s('g1a', 'c-g1'), s('none'), s('g1b', 'c-g1')]
    expect(ids(sidebarSessionOrder(store, CONFIG))).toEqual(['g1a', 'g1b', 'a1', 'g2a', 'loose1', 'none', 'ask'])
  })

  it('groups follow the groups\' order, sections the sections\' order', () => {
    const two = { ...CONFIG, sections: [{ id: 'B', name: 'B' }, { id: 'A', name: 'A' }], configs: [...CONFIG.configs, cfg('c-b', { sectionId: 'B' })] }
    expect(ids(sidebarSessionOrder([s('a1', 'c-a'), s('b1', 'c-b')], two))).toEqual(['b1', 'a1'])
    const grouped = { ...CONFIG, groups: [{ id: 'G2', name: 'G2' }, { id: 'G3', name: 'G3' }], configs: [cfg('c-g2', { groupId: 'G2' }), cfg('c-g3', { groupId: 'G3' })] }
    expect(ids(sidebarSessionOrder([s('g3', 'c-g3'), s('g2', 'c-g2')], grouped))).toEqual(['g2', 'g3'])
  })

  it('a group or a section that is gone leaves its sessions loose, where the sidebar draws them; nothing is lost or doubled', () => {
    const gone = { sections: [], groups: [], configs: [cfg('c-g1', { groupId: 'G1' }), cfg('c-a', { sectionId: 'A' })] }
    const store = [s('x', 'c-g1'), s('y', 'c-a'), s('z')]
    expect(ids(sidebarSessionOrder(store, gone))).toEqual(['x', 'y', 'z'])
    // A group whose section is gone is a group in no section.
    const orphanGroup = { sections: [], groups: [{ id: 'G1', name: 'G1', sectionId: 'A' }], configs: [cfg('c-g1', { groupId: 'G1' }), cfg('c-loose')] }
    expect(ids(sidebarSessionOrder([s('l', 'c-loose'), s('g', 'c-g1')], orphanGroup))).toEqual(['g', 'l'])
    for (let n = 0; n < 30; n++) {
      const pool = ['c-g1', 'c-a', 'c-g2', 'c-loose', undefined, 'c-missing']
      const store2 = Array.from({ length: 8 }, (_, i) => s(`s${n}-${i}`, pool[(n * 7 + i * 3) % pool.length]))
      expect(ids(sidebarSessionOrder(store2, CONFIG)).sort()).toEqual(ids(store2).sort())
    }
  })
})

describe('the tab bar in the sidebar\'s order', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    useConfigStore.setState(CONFIG as never)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useConfigStore.setState({ sections: [], groups: [], configs: [] } as never)
  })
  // `pages` as App hands them (tabs() of page-tabs.ts: the pinned pages, then the page tab), `pinned` the first of them.
  const render = (pages: ViewType[] = [], pinned: ViewType[] = []) => act(() => { root.render(<TabBar activeView="sessions" openPageTabs={pages as never} pinnedPages={pinned as never} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} onPinPage={() => {}} onUnpinPage={() => {}} />) })
  const tabs = () => Array.from(container.querySelectorAll('[data-testid="session-tab"], [data-testid="page-tab"]')).map((b) => (b.getAttribute('data-testid') === 'page-tab' ? `page:${b.getAttribute('data-page')}` : b.getAttribute('aria-label')))

  it('draws the tabs left to right as the sidebar lists them top to bottom, grouped, then ungrouped; then the pinned pages, then the page tab', () => {
    useSessionStore.setState({ sessions: [s('loose1', 'c-loose'), s('g2a', 'c-g2'), s('a1', 'c-a'), s('g1a', 'c-g1')], activeSessionId: 'g1a', renamingSessionId: null })
    render(['insights', 'tokenomics'], ['insights'])
    expect(tabs()).toEqual(['g1a', 'a1', 'g2a', 'loose1', 'page:insights', 'page:tokenomics'])
  })

  it('follows a move at once: a drag within a group, and a session whose config changes group', () => {
    // The store holds the loose session first; the sidebar, and so the strip, draw the group first.
    useSessionStore.setState({ sessions: [s('loose1', 'c-loose'), s('g1a', 'c-g1'), s('g1b', 'c-g1')], activeSessionId: 'g1a', renamingSessionId: null })
    render()
    expect(tabs()).toEqual(['g1a', 'g1b', 'loose1'])
    // A drag inside the group (the sidebar's reorder): the tabs follow.
    act(() => { useSessionStore.getState().reorderSessions(new Set(['g1a', 'g1b']), 'g1b', 'g1a', 'before') })
    expect(tabs()).toEqual(['g1b', 'g1a', 'loose1'])
    // Its config joins group G1: the loose tab moves into the group, where its card is.
    act(() => { useConfigStore.setState({ configs: CONFIG.configs.map((c: any) => (c.id === 'c-loose' ? { ...c, groupId: 'G1' } : c)) } as never) })
    expect(tabs()).toEqual(['loose1', 'g1b', 'g1a'])
  })

  it('a new session lands in its sidebar place, not at the end', () => {
    useSessionStore.setState({ sessions: [s('g1a', 'c-g1'), s('loose1', 'c-loose')], activeSessionId: 'g1a', renamingSessionId: null })
    render(['tokenomics'])
    act(() => { useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions, s('g1new', 'c-g1')] }) })
    expect(tabs()).toEqual(['g1a', 'g1new', 'loose1', 'page:tokenomics'])
  })
})

// The review round (NIT 11): closing the open tab opened the store's last
// session, which was the rightmost tab before the strip followed the sidebar
// and can be any tab now. It opens its neighbour in the strip: the tab to its
// right, else the one to its left (stores/sessionStore.ts removeSession).
describe('closing the open tab opens its neighbour in the strip', () => {
  beforeEach(() => { useConfigStore.setState(CONFIG as never) })
  afterEach(() => { useConfigStore.setState({ sections: [], groups: [], configs: [] } as never) })

  it('the tab to its right, else the one to its left; a tab that is not open changes nothing', () => {
    // The store's order differs from the strip's: g1a, g1b, g2a, loose1.
    useSessionStore.setState({ sessions: [s('loose1', 'c-loose'), s('g1a', 'c-g1'), s('g1b', 'c-g1'), s('g2a', 'c-g2')], activeSessionId: 'g1a', renamingSessionId: null })
    act(() => { useSessionStore.getState().removeSession('g1a') })
    expect(useSessionStore.getState().activeSessionId).toBe('g1b')
    act(() => { useSessionStore.getState().removeSession('g2a') })
    expect(useSessionStore.getState().activeSessionId).toBe('g1b')
    act(() => { useSessionStore.getState().setActiveSession('loose1') })
    act(() => { useSessionStore.getState().removeSession('loose1') })
    expect(useSessionStore.getState().activeSessionId).toBe('g1b')
    act(() => { useSessionStore.getState().removeSession('g1b') })
    expect(useSessionStore.getState().activeSessionId).toBeNull()
  })
})

describe('Ctrl+1 to 9 and Ctrl+Tab walk the strip\'s order', () => {
  let container: HTMLDivElement
  let root: Root
  let currentView: ViewType = 'sessions'
  function Host() {
    const [view, setView] = useState<ViewType>('sessions')
    currentView = view
    const activeSessionId = useSessionStore((st) => st.activeSessionId)
    useKeyboardShortcuts(activeSessionId, () => {}, setView, view, ['insights', 'tokenomics'], () => {})
    return null
  }
  beforeEach(() => {
    useConfigStore.setState(CONFIG as never)
    useSessionStore.setState({ sessions: [s('loose1', 'c-loose'), s('g1a', 'c-g1')], activeSessionId: 'loose1', renamingSessionId: null })
    useSettingsStore.setState({ settings: { keyboardShortcuts: DEFAULT_SHORTCUTS } as never })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => { root.render(<Host />) })
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useConfigStore.setState({ sections: [], groups: [], configs: [] } as never)
  })
  const press = (key: string, shift = false) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: shift, bubbles: true })) })
  const active = () => (currentView === 'sessions' ? useSessionStore.getState().activeSessionId : `page:${currentView}`)

  it('Ctrl+1 is the first tab drawn (the grouped one), Ctrl+2 the next, Ctrl+3 the pinned page, Ctrl+4 the page tab', () => {
    press('1')
    expect(active()).toBe('g1a')
    press('2')
    expect(active()).toBe('loose1')
    press('3')
    expect(active()).toBe('page:insights')
    press('4')
    expect(active()).toBe('page:tokenomics')
  })

  it('Ctrl+Tab steps in that order and wraps', () => {
    press('1')
    press('Tab')
    expect(active()).toBe('loose1')
    press('Tab')
    expect(active()).toBe('page:insights')
    press('Tab')
    expect(active()).toBe('page:tokenomics')
    press('Tab')
    expect(active()).toBe('g1a')
  })
})
