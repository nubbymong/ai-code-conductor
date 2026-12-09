// @vitest-environment jsdom
/**
 * The tab strip mirrors the sidebar AS THE SIDEBAR DRAWS IT (2.1.3-beta.33,
 * lane V3, the review round's NIT 10). tab-order.test.tsx checks
 * lib/sessionOrder.ts against a hand-written order; this one renders the
 * real Sidebar's Running list and the real TabBar from the same stores and
 * compares what each draws, so a later change to the sidebar's partition
 * that the strip does not follow fails here. The owner, 2026-12-09: "they
 * should mirror each other i.e. top to bottom equals left to right".
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/ptyTracker', () => ({ killSessionPty: vi.fn(), clearSpawned: vi.fn(), hasSpawned: vi.fn(() => false), markSpawned: vi.fn() }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({ sendFetchRequestFor: vi.fn() }))
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => ({ useAppMetaStore: (sel: any) => sel({ meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }) }))
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function s(id: string, configId?: string): Session {
  return { id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'running', createdAt: 1, sessionType: 'local', ...(configId ? { configId } : {}) } as Session
}
const cfg = (id: string, over: { groupId?: string; sectionId?: string } = {}) => ({ id, label: id, workingDirectory: '/x', model: 'opus', color: '#89b4fa', sessionType: 'local', ...over }) as never

let sideBox: HTMLDivElement
let tabBox: HTMLDivElement
let sideRoot: Root
let tabRoot: Root
beforeEach(() => {
  sideBox = document.createElement('div')
  tabBox = document.createElement('div')
  document.body.append(sideBox, tabBox)
  sideRoot = createRoot(sideBox)
  tabRoot = createRoot(tabBox)
})
afterEach(() => {
  act(() => { sideRoot.unmount(); tabRoot.unmount() })
  sideBox.remove()
  tabBox.remove()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useConfigStore.setState({ sections: [], groups: [], configs: [] } as never)
})

function draw(): void {
  act(() => {
    sideRoot.render(<Sidebar {...({ currentView: 'sessions', onViewChange: () => {} } as any)} />)
    tabRoot.render(<TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />)
  })
}
/** Top to bottom: the session rows of the sidebar's Running list. */
const sidebarOrder = () => Array.from(sideBox.querySelectorAll('[data-session-id]')).map((e) => e.getAttribute('data-session-id'))
/** Left to right: the session tabs. */
const stripOrder = () => Array.from(tabBox.querySelectorAll('[data-testid="session-tab"]')).map((e) => e.getAttribute('aria-label'))

describe('the strip draws what the sidebar draws, top to bottom as left to right', () => {
  it('sections (their groups, then their loose), groups in no section, the loose; a gone group and a gone section too', () => {
    useConfigStore.setState({
      sections: [{ id: 'B', name: 'B' }, { id: 'A', name: 'A' }],
      groups: [{ id: 'G2', name: 'G2' }, { id: 'G1', name: 'G1', sectionId: 'A' }, { id: 'G3', name: 'G3', sectionId: 'gone-section' }],
      configs: [
        cfg('c-g1', { groupId: 'G1' }), cfg('c-a', { sectionId: 'A' }), cfg('c-b', { sectionId: 'B' }), cfg('c-g2', { groupId: 'G2' }),
        cfg('c-g3', { groupId: 'G3' }), cfg('c-gone-group', { groupId: 'gone-group' }), cfg('c-gone-sec', { sectionId: 'gone-section' }), cfg('c-loose'),
      ],
    } as never)
    useSessionStore.setState({
      sessions: [s('loose1', 'c-loose'), s('g2a', 'c-g2'), s('a1', 'c-a'), s('g1a', 'c-g1'), s('none'), s('b1', 'c-b'), s('g3a', 'c-g3'), s('gg', 'c-gone-group'), s('gs', 'c-gone-sec'), s('g1b', 'c-g1'), s('missing', 'c-missing')],
      activeSessionId: 'g1a',
    })
    draw()
    const side = sidebarOrder()
    expect(side).toHaveLength(11)
    expect(stripOrder()).toEqual(side)
  })

  it('follows a move live in both: a drag within a list, and a config that changes group', () => {
    useConfigStore.setState({
      sections: [], groups: [{ id: 'G1', name: 'G1' }],
      configs: [cfg('c-g1', { groupId: 'G1' }), cfg('c-loose')],
    } as never)
    useSessionStore.setState({ sessions: [s('loose1', 'c-loose'), s('g1a', 'c-g1'), s('g1b', 'c-g1')], activeSessionId: 'g1a' })
    draw()
    expect(stripOrder()).toEqual(sidebarOrder())
    act(() => { useSessionStore.getState().reorderSessions(new Set(['g1a', 'g1b']), 'g1b', 'g1a', 'before') })
    expect(sidebarOrder()).toEqual(['g1b', 'g1a', 'loose1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    act(() => { useConfigStore.setState({ configs: [cfg('c-g1', { groupId: 'G1' }), cfg('c-loose', { groupId: 'G1' })] } as never) })
    expect(stripOrder()).toEqual(sidebarOrder())
  })
})
