// @vitest-environment jsdom
// planning #542: drag to reorder inside a group, in the sidebar.
//
// The owner (2026-12-07): "I want to beable to drag to reorder items within a
// group." Rows are dragged inside their own list only (a group, a section's
// loose list, the loose list); a drop on another list does nothing and is not
// even offered. The real session and config stores are used, so each case
// reads the order the store ends with and the order the sidebar then draws.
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
const saveConfigNow = vi.fn(async () => true)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: (...a: unknown[]) => (saveConfigNow as any)(...a), saveConfigDebounced: () => {} }))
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
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any
const sess = (id: string, configId?: string) =>
  ({ id, configId, label: `session ${id}`, workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local' }) as any

/** A drag event as React reads one: a MouseEvent with a dataTransfer. */
function dragEvent(type: string, clientY = 0): MouseEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
  Object.defineProperty(ev, 'dataTransfer', { value: { effectAllowed: '', dropEffect: '', setData() {}, getData() { return '' }, types: [] } })
  return ev
}
/** Every row is 40 px tall at the top of the page: y 10 is its top half, 30 its bottom half. */
const TOP = 10
const BOTTOM = 30
function fire(el: Element, type: string, clientY = TOP): MouseEvent {
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 200, width: 200, x: 0, y: 0 }) })
  const ev = dragEvent(type, clientY)
  act(() => { el.dispatchEvent(ev) })
  return ev
}

describe('Sidebar drag to reorder: the Running tab (planning #542)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    // Two groups, interleaved in the array as launches in any order leave them.
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
      sections: [],
      configs: [cfg('c1', { groupId: 'home' }), cfg('c2', { groupId: 'home' }), cfg('c3', { groupId: 'home' }), cfg('cw', { groupId: 'work' }), cfg('cl')],
    })
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('w1', 'cw'), sess('s2', 'c2'), sess('l1', 'cl'), sess('s3', 'c3')], activeSessionId: null })
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const row = (id: string) => container.querySelector(`[data-testid="running-tab"] [data-session-id="${id}"]`)!
  const drawn = () => Array.from(container.querySelectorAll('[data-testid="running-tab"] [data-session-id]')).map((el) => el.getAttribute('data-session-id'))
  const stored = () => useSessionStore.getState().sessions.map((s) => s.id)
  const dragAndDrop = (from: string, to: string, y = TOP) => {
    fire(row(from), 'dragstart')
    const over = fire(row(to), 'dragover', y)
    fire(row(to), 'drop', y)
    fire(row(from), 'dragend')
    return over
  }

  it('draws every card as draggable', () => {
    render()
    for (const id of ['s1', 's2', 's3', 'w1', 'l1']) expect(row(id).getAttribute('draggable'), id).toBe('true')
  })

  it('a drag inside a group reorders that group, and only its slots in the array', () => {
    render()
    expect(drawn()).toEqual(['s1', 's2', 's3', 'w1', 'l1'])
    const over = dragAndDrop('s3', 's1', TOP)
    expect(over.defaultPrevented).toBe(true)
    // s3 now leads Home; w1 and l1 keep their array indices (1 and 3).
    expect(stored()).toEqual(['s3', 'w1', 's1', 'l1', 's2'])
    expect(drawn()).toEqual(['s3', 's1', 's2', 'w1', 'l1'])
  })

  it('drops below the target when the pointer is over its bottom half', () => {
    render()
    dragAndDrop('s1', 's2', BOTTOM)
    expect(drawn()).toEqual(['s2', 's1', 's3', 'w1', 'l1'])
  })

  it('a drag across groups does nothing, and the drop is not offered', () => {
    render()
    const before = stored()
    const over = dragAndDrop('s1', 'w1', TOP)
    expect(over.defaultPrevented).toBe(false)
    expect(stored()).toEqual(before)
    // Nor from a group onto the loose list, or back.
    expect(dragAndDrop('s2', 'l1', TOP).defaultPrevented).toBe(false)
    expect(dragAndDrop('l1', 's2', BOTTOM).defaultPrevented).toBe(false)
    expect(stored()).toEqual(before)
  })

  it('a drop where the card already is, or on itself, is not offered', () => {
    render()
    // s1 is directly above s2: "above s2" is where it already is.
    expect(dragAndDrop('s1', 's2', TOP).defaultPrevented).toBe(false)
    expect(dragAndDrop('s1', 's1', TOP).defaultPrevented).toBe(false)
    expect(stored()).toEqual(['s1', 'w1', 's2', 'l1', 's3'])
  })

  it('a dragover with no drag of a card (a file from outside) is not accepted', () => {
    render()
    expect(fire(row('s2'), 'dragover', TOP).defaultPrevented).toBe(false)
  })

  it('a new session lands at the bottom of its group, after a reorder', () => {
    render()
    dragAndDrop('s3', 's1', TOP)
    act(() => { useSessionStore.getState().addSession(sess('s4', 'c1')) })
    expect(drawn()).toEqual(['s3', 's1', 's2', 's4', 'w1', 'l1'])
  })

  it('a stale group id: a session whose config names a removed group is drawn loose, and moves only among the loose', () => {
    useConfigStore.setState({ configs: [...useConfigStore.getState().configs, cfg('cx', { groupId: 'gone' })] })
    useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions, sess('x1', 'cx')] })
    render()
    expect(drawn()).toEqual(['s1', 's2', 's3', 'w1', 'l1', 'x1'])
    expect(dragAndDrop('x1', 's1', TOP).defaultPrevented).toBe(false)
    expect(stored()).toEqual(['s1', 'w1', 's2', 'l1', 's3', 'x1'])
    expect(dragAndDrop('x1', 'l1', TOP).defaultPrevented).toBe(true)
    expect(stored()).toEqual(['s1', 'w1', 's2', 'x1', 's3', 'l1'])
  })

  it('the group is the config\'s group: a session follows its config\'s group, not its own launch order', () => {
    // A section's loose list is its own scope too.
    useConfigStore.setState({
      sections: [{ id: 'sec', name: 'Sec' }],
      configs: [...useConfigStore.getState().configs, cfg('cs1', { sectionId: 'sec' }), cfg('cs2', { sectionId: 'sec' })],
    })
    useSessionStore.setState({ sessions: [sess('t1', 'cs1'), ...useSessionStore.getState().sessions, sess('t2', 'cs2')] })
    render()
    expect(drawn()).toEqual(['t1', 't2', 's1', 's2', 's3', 'w1', 'l1'])
    expect(dragAndDrop('t2', 't1', TOP).defaultPrevented).toBe(true)
    expect(drawn()).toEqual(['t2', 't1', 's1', 's2', 's3', 'w1', 'l1'])
    // The section's loose list and the unsectioned loose list are not one list.
    expect(dragAndDrop('t1', 'l1', TOP).defaultPrevented).toBe(false)
  })
})

describe('Sidebar drag to reorder: the Saved tab (planning #542)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
      sections: [],
      configs: [
        cfg('c1', { groupId: 'home', label: 'alpha one' }), cfg('cw', { groupId: 'work' }), cfg('c2', { groupId: 'home', label: 'beta' }),
        cfg('l1'), cfg('c3', { groupId: 'home', label: 'alpha three' }), cfg('l2'),
      ],
    })
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = () => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  }
  const row = (id: string) => container.querySelector(`[data-testid="saved-tab"] [data-config-id="${id}"]`)!
  const drawn = () => Array.from(container.querySelectorAll('[data-testid="saved-tab"] [data-config-id]')).map((el) => el.getAttribute('data-config-id'))
  const stored = () => useConfigStore.getState().configs.map((c) => c.id)
  const dragAndDrop = (from: string, to: string, y = TOP) => {
    fire(row(from), 'dragstart')
    const over = fire(row(to), 'dragover', y)
    fire(row(to), 'drop', y)
    fire(row(from), 'dragend')
    return over
  }
  const savedOrders = () => saveConfigNow.mock.calls.filter((c: any[]) => c[0] === 'configs').map((c: any[]) => (c[1] as Array<{ id: string }>).map((x) => x.id))

  it('every row in a group is draggable now, not only the loose ones', () => {
    render()
    for (const id of ['c1', 'c2', 'c3', 'cw', 'l1', 'l2']) expect(row(id).getAttribute('draggable'), id).toBe('true')
  })

  it('a drag inside a group reorders it through reorderConfigs, and saves; every other config keeps its index', () => {
    render()
    expect(drawn()).toEqual(['c1', 'c2', 'c3', 'cw', 'l1', 'l2'])
    expect(dragAndDrop('c3', 'c1', TOP).defaultPrevented).toBe(true)
    expect(stored()).toEqual(['c3', 'cw', 'c1', 'l1', 'c2', 'l2'])
    expect(drawn()).toEqual(['c3', 'c1', 'c2', 'cw', 'l1', 'l2'])
    expect(savedOrders()).toEqual([['c3', 'cw', 'c1', 'l1', 'c2', 'l2']])
  })

  it('a drag across groups does nothing, saves nothing, and the drop is not offered', () => {
    render()
    expect(dragAndDrop('c1', 'cw', TOP).defaultPrevented).toBe(false)
    expect(dragAndDrop('c2', 'l1', BOTTOM).defaultPrevented).toBe(false)
    expect(dragAndDrop('l1', 'c3', TOP).defaultPrevented).toBe(false)
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'l1', 'c3', 'l2'])
    expect(savedOrders()).toEqual([])
  })

  it('the loose list still reorders, and the grouped configs keep their indices', () => {
    render()
    expect(dragAndDrop('l2', 'l1', TOP).defaultPrevented).toBe(true)
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'l2', 'c3', 'l1'])
  })

  it('a section\'s loose list is a list of its own', () => {
    useConfigStore.setState({
      sections: [{ id: 'sec', name: 'Sec' }],
      configs: [...useConfigStore.getState().configs, cfg('s1', { sectionId: 'sec' }), cfg('s2', { sectionId: 'sec' })],
    })
    render()
    expect(drawn()).toEqual(['s1', 's2', 'c1', 'c2', 'c3', 'cw', 'l1', 'l2'])
    expect(dragAndDrop('s2', 's1', TOP).defaultPrevented).toBe(true)
    expect(drawn()).toEqual(['s2', 's1', 'c1', 'c2', 'c3', 'cw', 'l1', 'l2'])
    expect(dragAndDrop('s1', 'l1', TOP).defaultPrevented).toBe(false)
  })

  it('a stale group id: a config whose group was removed is drawn loose and moves with the loose configs', () => {
    useConfigStore.setState({ configs: [...useConfigStore.getState().configs, cfg('x', { groupId: 'gone' })] })
    render()
    expect(drawn()).toEqual(['c1', 'c2', 'c3', 'cw', 'l1', 'l2', 'x'])
    expect(dragAndDrop('x', 'c1', TOP).defaultPrevented).toBe(false)
    expect(dragAndDrop('x', 'l1', TOP).defaultPrevented).toBe(true)
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'x', 'c3', 'l1', 'l2'])
  })

  it('while the search box filters, the rows it hides keep their indices', () => {
    render()
    const input = container.querySelector('[data-testid="saved-tab"] input[placeholder="Search configs..."]') as HTMLInputElement
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'alpha')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(drawn()).toEqual(['c1', 'c3'])
    expect(dragAndDrop('c3', 'c1', TOP).defaultPrevented).toBe(true)
    // c2 (hidden, in the same group) stays at index 2.
    expect(stored()).toEqual(['c3', 'cw', 'c2', 'l1', 'c1', 'l2'])
  })
})
