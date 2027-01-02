// @vitest-environment jsdom
// drag to reorder inside a group, in the sidebar.
//
// The owner (2026-12-07): "I want to beable to drag to reorder items within a
// group." Rows are dragged inside their own list only (a group, or the loose
// list); a drop on another list does nothing and is not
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
vi.mock('../../../src/renderer/components/ConfigEditor', () => ({ default: () => React.createElement('div', { 'data-testid': 'config-editor' }) }))
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill: () => {} } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSshCloseStore } = await import('../../../src/renderer/stores/sshCloseStore')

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

describe('Sidebar drag to reorder: the Running tab', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    // Two groups, interleaved in the array as launches in any order leave them.
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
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
    // A group added above the others is a list of its own too.
    useConfigStore.setState({
      groups: [{ id: 'third', name: 'Third' }, ...useConfigStore.getState().groups],
      configs: [...useConfigStore.getState().configs, cfg('cs1', { groupId: 'third' }), cfg('cs2', { groupId: 'third' })],
    })
    useSessionStore.setState({ sessions: [sess('t1', 'cs1'), ...useSessionStore.getState().sessions, sess('t2', 'cs2')] })
    render()
    expect(drawn()).toEqual(['t1', 't2', 's1', 's2', 's3', 'w1', 'l1'])
    expect(dragAndDrop('t2', 't1', TOP).defaultPrevented).toBe(true)
    expect(drawn()).toEqual(['t2', 't1', 's1', 's2', 's3', 'w1', 'l1'])
    // That group's list and the loose list are not one list.
    expect(dragAndDrop('t1', 'l1', TOP).defaultPrevented).toBe(false)
  })
})

describe('Sidebar drag to reorder: the Saved tab', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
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

  it('a third group, above the others, is a list of its own', () => {
    useConfigStore.setState({
      groups: [{ id: 'third', name: 'Third' }, ...useConfigStore.getState().groups],
      configs: [...useConfigStore.getState().configs, cfg('s1', { groupId: 'third' }), cfg('s2', { groupId: 'third' })],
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

  // 2.1.3-beta.33 lane SB (mockup v8): the search dims what does not match
  // and takes nothing out, so every row keeps its place, and its drag.
  it('while the search box has a query, every row stays drawn in its place, the rest dimmed, and a drag still moves it', () => {
    render()
    const input = container.querySelector('[data-testid="sidebar-search-input"]') as HTMLInputElement
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'alpha')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(drawn()).toEqual(['c1', 'c2', 'c3', 'cw', 'l1', 'l2'])
    const dimmed = Array.from(container.querySelectorAll('[data-testid="saved-tab"] [data-config-id][data-dim]')).map((el) => el.getAttribute('data-config-id'))
    expect(dimmed).toEqual(['c2', 'cw', 'l1', 'l2'])
    expect(dragAndDrop('c3', 'c1', TOP).defaultPrevented).toBe(true)
    expect(stored()).toEqual(['c3', 'cw', 'c1', 'l1', 'c2', 'l2'])
  })
})

/** A key as the browser sends it, from the element that has the focus. */
function key(el: Element, k: string, mods: { altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean } = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })
  act(() => { el.dispatchEvent(ev) })
  return ev
}

/**
 * A browser takes the focus away from an element that is moved in the page
 * (a move is a removal and an insertion, and the removal resets the focus);
 * jsdom keeps it. React moves a keyed row's element when the order changes, and
 * puts the focus back on an element it moved. The keyboard cases emulate the
 * browser here, so they would see a moved row or card lose its focus.
 */
function loseFocusOnMove(): () => void {
  const proto = Node.prototype as any
  const insertBefore = proto.insertBefore
  const appendChild = proto.appendChild
  const blurIfMoving = (node: Node) => {
    const active = document.activeElement as HTMLElement | null
    if (active && node.isConnected && (node === active || node.contains(active))) active.blur()
  }
  proto.insertBefore = function (node: Node, child: Node | null) { blurIfMoving(node); return insertBefore.call(this, node, child) }
  proto.appendChild = function (node: Node) { blurIfMoving(node); return appendChild.call(this, node) }
  return () => { proto.insertBefore = insertBefore; proto.appendChild = appendChild }
}

describe('Sidebar Alt+Up and Alt+Down: the Running tab', () => {
  let container: HTMLDivElement; let root: Root; let restoreFocusRule: () => void
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    restoreFocusRule = loseFocusOnMove()
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
      configs: [cfg('c1', { groupId: 'home' }), cfg('c2', { groupId: 'home' }), cfg('c3', { groupId: 'home' }), cfg('cw', { groupId: 'work' }), cfg('cl')],
    })
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('w1', 'cw'), sess('s2', 'c2'), sess('l1', 'cl'), sess('s3', 'c3')], activeSessionId: null })
  })
  afterEach(() => { restoreFocusRule(); act(() => root.unmount()); container.remove() })

  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const list = () => container.querySelector('[data-testid="running-tab"] [tabindex="0"]') as HTMLElement
  const ring = () => container.querySelector('[data-testid="running-tab"] .card-focus')?.getAttribute('data-session-id') ?? null
  const drawn = () => Array.from(container.querySelectorAll('[data-testid="running-tab"] [data-session-id]')).map((el) => el.getAttribute('data-session-id'))
  const stored = () => useSessionStore.getState().sessions.map((s) => s.id)

  it('the arrow keys walk the cards in the order on screen, not the store\'s array', () => {
    render()
    expect(drawn()).toEqual(['s1', 's2', 's3', 'w1', 'l1'])
    key(list(), 'ArrowDown')
    expect(ring()).toBe('s1')
    key(list(), 'ArrowDown')
    // The array's second session is w1; the second card on screen is s2.
    expect(ring()).toBe('s2')
    key(list(), 'ArrowDown'); key(list(), 'ArrowDown')
    expect(ring()).toBe('w1')
  })

  it('the arrow keys skip a collapsed group', () => {
    render()
    const collapse = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="running-tab"] button[aria-label="Collapse group"]'))[0]
    act(() => collapse.click())
    expect(drawn()).toEqual(['w1', 'l1'])
    key(list(), 'ArrowDown')
    expect(ring()).toBe('w1')
  })

  it('Alt+Down and Alt+Up move the card with the ring inside its group, and the ring follows it', () => {
    render()
    key(list(), 'ArrowDown'); key(list(), 'ArrowDown')
    expect(ring()).toBe('s2')
    key(list(), 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['s1', 'w1', 's3', 'l1', 's2'])
    expect(drawn()).toEqual(['s1', 's3', 's2', 'w1', 'l1'])
    expect(ring()).toBe('s2')
    key(list(), 'ArrowUp', { altKey: true }); key(list(), 'ArrowUp', { altKey: true })
    expect(drawn()).toEqual(['s2', 's1', 's3', 'w1', 'l1'])
    expect(stored()).toEqual(['s2', 'w1', 's1', 'l1', 's3'])
    expect(ring()).toBe('s2')
  })

  it('nothing moves at either end of a group: the card never jumps into the next list', () => {
    render()
    key(list(), 'ArrowDown')
    key(list(), 'ArrowUp', { altKey: true })
    key(list(), 'ArrowDown'); key(list(), 'ArrowDown')
    expect(ring()).toBe('s3')
    key(list(), 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['s1', 'w1', 's2', 'l1', 's3'])
    expect(ring()).toBe('s3')
  })

  it('Alt+Up on a card that has the focus moves that card, which keeps the focus and takes the ring', () => {
    render()
    const card = () => container.querySelector('[data-testid="running-tab"] [data-session-id="s3"]') as HTMLElement
    act(() => card().focus())
    key(card(), 'ArrowUp', { altKey: true })
    expect(drawn()).toEqual(['s1', 's3', 's2', 'w1', 'l1'])
    expect(document.activeElement).toBe(card())
    expect(ring()).toBe('s3')
    key(document.activeElement!, 'ArrowUp', { altKey: true })
    expect(drawn()).toEqual(['s3', 's1', 's2', 'w1', 'l1'])
    expect(document.activeElement).toBe(card())
  })

  it('Shift or Ctrl with Alt is not a move', () => {
    render()
    key(list(), 'ArrowDown')
    key(list(), 'ArrowDown', { altKey: true, shiftKey: true })
    key(list(), 'ArrowDown', { altKey: true, ctrlKey: true })
    expect(stored()).toEqual(['s1', 'w1', 's2', 'l1', 's3'])
  })

  // The ring is a card, not a place in a list: the list it walks changes
  // under it (a launch, a collapse, a mouse drag), and Enter, Delete and
  // Alt+Up/Down act on the card the ring is drawn on.
  const row = (id: string) => container.querySelector(`[data-testid="running-tab"] [data-session-id="${id}"]`)!
  // From the top: Escape clears the ring, then the arrow keys walk down to the card (bounded).
  const ringTo = (id: string) => {
    key(list(), 'Escape')
    for (let n = 0; n < 12 && ring() !== id; n++) key(list(), 'ArrowDown')
    expect(ring(), `ring walked to ${id}`).toBe(id)
  }

  it('the ring stays on its card when a session launches into a group drawn above it', () => {
    render()
    ringTo('w1')
    // c1 is launched again: the new session joins Home, which is drawn above Work.
    act(() => { useSessionStore.getState().addSession(sess('s4', 'c1')) })
    expect(drawn()).toEqual(['s1', 's2', 's3', 's4', 'w1', 'l1'])
    expect(ring()).toBe('w1')
    key(list(), 'Enter')
    expect(useSessionStore.getState().activeSessionId).toBe('w1')
    // ArrowDown goes on from the ringed card, not from the number it had.
    key(list(), 'ArrowDown')
    expect(ring()).toBe('l1')
  })

  it('the ring stays on its card across a mouse drag inside the ringed card\'s own group', () => {
    render()
    ringTo('s2')
    fire(row('s3'), 'dragstart'); fire(row('s1'), 'dragover', TOP); fire(row('s1'), 'drop', TOP); fire(row('s3'), 'dragend')
    expect(drawn()).toEqual(['s3', 's1', 's2', 'w1', 'l1'])
    expect(ring()).toBe('s2')
    // Alt+Up acts on the card the ring is on (s2), not on the card at the number it had (s1).
    key(list(), 'ArrowUp', { altKey: true })
    expect(drawn()).toEqual(['s3', 's2', 's1', 'w1', 'l1'])
    expect(ring()).toBe('s2')
  })

  it('the ring stays on its card when a list above it is collapsed, and is not drawn on a card the collapse hides', () => {
    render()
    ringTo('w1')
    const toggle = () => container.querySelectorAll<HTMLButtonElement>('[data-testid="running-tab"] button[aria-label="Collapse group"], [data-testid="running-tab"] button[aria-label="Expand group"]')[0]
    act(() => toggle().click())
    expect(drawn()).toEqual(['w1', 'l1'])
    expect(ring()).toBe('w1')
    act(() => toggle().click())
    expect(ring()).toBe('w1')

    // A ring inside the list that is collapsed has no card to be drawn on: Enter
    // does nothing, the arrow keys start again from the top, and expanding the
    // list brings the ring back to the same card.
    ringTo('s2')
    act(() => toggle().click())
    expect(ring()).toBeNull()
    useSessionStore.setState({ activeSessionId: null })
    key(list(), 'Enter')
    expect(useSessionStore.getState().activeSessionId).toBeNull()
    key(list(), 'ArrowDown')
    expect(ring()).toBe('w1')
    ringTo('l1')
    act(() => toggle().click())
    expect(ring()).toBe('l1')
  })

  it('Delete closes the card with the ring and hands the ring to the card after it on screen, or before it at the end', () => {
    render()
    ringTo('s2')
    key(list(), 'Delete')
    expect(stored()).toEqual(['s1', 'w1', 'l1', 's3'])
    expect(drawn()).toEqual(['s1', 's3', 'w1', 'l1'])
    expect(ring()).toBe('s3')
    ringTo('l1')
    key(list(), 'Delete')
    expect(drawn()).toEqual(['s1', 's3', 'w1'])
    expect(ring()).toBe('w1')
  })

  it('Delete on a card that waits for the close dialog (a persistent SSH card) leaves the ring on it', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), { ...sess('s2', 'c2'), sessionType: 'ssh', sshTmuxPersistent: true }, sess('s3', 'c3')] })
    render()
    ringTo('s2')
    key(list(), 'Delete')
    expect(useSshCloseStore.getState().pending?.sessionId).toBe('s2')
    expect(stored()).toEqual(['s1', 's2', 's3'])
    expect(ring()).toBe('s2')
    act(() => useSshCloseStore.getState().clear())
  })

  it('Delete on the only card leaves no ring', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'c1')] })
    render()
    ringTo('s1')
    key(list(), 'Delete')
    expect(drawn()).toEqual([])
    expect(ring()).toBeNull()
  })

  it('Escape clears a multi-selection even when every list is collapsed', () => {
    render()
    const ctrlClick = (id: string) => act(() => { row(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })) })
    const selectedText = () => container.querySelector('[data-testid="running-tab"]')!.textContent ?? ''
    ctrlClick('s1'); ctrlClick('s2')
    expect(selectedText()).toContain('2 selected')
    const collapseAll = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="running-tab"] button[aria-label^="Collapse"]'))
    act(() => { for (const b of collapseAll) b.click() })
    expect(drawn()).toEqual([])
    key(list(), 'Escape')
    expect(selectedText()).not.toContain('selected')
  })

  it('the cards say their keys', () => {
    render()
    expect(container.querySelector('[data-session-id="s1"]')!.getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown')
  })
})

describe('Sidebar Alt+Up and Alt+Down: the Saved tab', () => {
  let container: HTMLDivElement; let root: Root; let restoreFocusRule: () => void
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    restoreFocusRule = loseFocusOnMove()
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
      configs: [cfg('c1', { groupId: 'home' }), cfg('cw', { groupId: 'work' }), cfg('c2', { groupId: 'home' }), cfg('l1'), cfg('c3', { groupId: 'home' }), cfg('l2')],
    })
  })
  afterEach(() => { restoreFocusRule(); act(() => root.unmount()); container.remove() })

  const render = () => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  }
  const row = (id: string) => container.querySelector(`[data-testid="saved-tab"] [data-config-id="${id}"]`) as HTMLElement
  const stored = () => useConfigStore.getState().configs.map((c) => c.id)

  it('a config row takes the focus, and says its keys', () => {
    render()
    expect(row('c1').getAttribute('tabindex')).toBe('0')
    expect(row('c1').getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp Alt+ArrowDown')
  })

  it('Alt+Up and Alt+Down move the focused row inside its group, and it keeps the focus', () => {
    render()
    act(() => row('c1').focus())
    key(row('c1'), 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['c2', 'cw', 'c1', 'l1', 'c3', 'l2'])
    expect(document.activeElement).toBe(row('c1'))
    key(document.activeElement!, 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['c2', 'cw', 'c3', 'l1', 'c1', 'l2'])
    expect(document.activeElement).toBe(row('c1'))
    key(document.activeElement!, 'ArrowUp', { altKey: true })
    expect(stored()).toEqual(['c2', 'cw', 'c1', 'l1', 'c3', 'l2'])
  })

  it('nothing moves at either end of a group, nor in the loose list past its end', () => {
    render()
    act(() => row('c3').focus())
    key(row('c3'), 'ArrowDown', { altKey: true })
    act(() => row('c1').focus())
    key(row('c1'), 'ArrowUp', { altKey: true })
    act(() => row('l2').focus())
    key(row('l2'), 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'l1', 'c3', 'l2'])
  })

  it('the loose list moves by the same rule', () => {
    render()
    act(() => row('l2').focus())
    key(row('l2'), 'ArrowUp', { altKey: true })
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'l2', 'c3', 'l1'])
  })

  it('a key on one of the row\'s own buttons is the button\'s, not a move', () => {
    render()
    // 2.1.3-beta.33 lane SB (mockup v8): the row's own button is More.
    const more = row('c1').querySelector('[data-testid="config-row-more"]') as HTMLElement
    key(more, 'ArrowDown', { altKey: true })
    expect(stored()).toEqual(['c1', 'cw', 'c2', 'l1', 'c3', 'l2'])
  })
})

/** A dragleave from `el`, the pointer going to `to` (null: out of the page). */
function leave(el: Element, to: Element | null): void {
  const ev = new MouseEvent('dragleave', { bubbles: true, cancelable: true, relatedTarget: to })
  Object.defineProperty(ev, 'dataTransfer', { value: { effectAllowed: '', dropEffect: '', setData() {}, getData() { return '' }, types: [] } })
  act(() => { el.dispatchEvent(ev) })
}

describe('Sidebar drop line (L9.5)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }, { id: 'work', name: 'Work' }],
      configs: [cfg('c1', { groupId: 'home' }), cfg('c2', { groupId: 'home' }), cfg('c3', { groupId: 'home' }), cfg('cw', { groupId: 'work' }), cfg('cl')],
    })
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('w1', 'cw'), sess('s2', 'c2'), sess('l1', 'cl'), sess('s3', 'c3')], activeSessionId: null })
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = (tab: 'running' | 'saved') => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    if (tab === 'saved') act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  }
  const card = (id: string) => container.querySelector(`[data-testid="running-tab"] [data-session-id="${id}"]`)!
  const crow = (id: string) => container.querySelector(`[data-testid="saved-tab"] [data-config-id="${id}"]`)!
  /** Every drop line drawn, as "row id:place". */
  const lines = (attr: 'data-session-id' | 'data-config-id') =>
    Array.from(container.querySelectorAll('[data-testid="drop-line"]')).map((l) => `${l.closest(`[${attr}]`)!.getAttribute(attr)}:${l.getAttribute('data-place')}`)

  it('Running: a line on the side of the card the drop would land on, and on one card only', () => {
    render('running')
    expect(lines('data-session-id')).toEqual([])
    fire(card('s1'), 'dragstart')
    fire(card('s2'), 'dragover', BOTTOM)
    expect(lines('data-session-id')).toEqual(['s2:after'])
    fire(card('s3'), 'dragover', TOP)
    expect(lines('data-session-id')).toEqual(['s3:before'])
    const line = container.querySelector('[data-testid="drop-line"]') as HTMLElement
    expect(line.getAttribute('aria-hidden')).toBe('true')
    expect(line.style.top).toBe('0px')
  })

  it('Running: no line where a drop would move nothing, nor on a card of another list', () => {
    render('running')
    fire(card('s1'), 'dragstart')
    fire(card('s2'), 'dragover', BOTTOM)
    expect(lines('data-session-id')).toEqual(['s2:after'])
    // s1 is already just above s2: the top half of s2 is where it is.
    fire(card('s2'), 'dragover', TOP)
    expect(lines('data-session-id')).toEqual([])
    fire(card('s1'), 'dragover', BOTTOM)
    expect(lines('data-session-id')).toEqual([])
    fire(card('w1'), 'dragover', TOP)
    fire(card('l1'), 'dragover', BOTTOM)
    expect(lines('data-session-id')).toEqual([])
  })

  it('Running: the line goes when the pointer leaves the card, stays while it moves over the card\'s own parts, and goes on drop and dragend', () => {
    render('running')
    fire(card('s1'), 'dragstart')
    fire(card('s3'), 'dragover', BOTTOM)
    leave(card('s3'), card('s3').firstElementChild)
    expect(lines('data-session-id')).toEqual(['s3:after'])
    // A late leave of a card the line is no longer on does not clear it.
    fire(card('s2'), 'dragover', BOTTOM)
    leave(card('s3'), card('s2'))
    expect(lines('data-session-id')).toEqual(['s2:after'])
    leave(card('s2'), null)
    expect(lines('data-session-id')).toEqual([])
    fire(card('s3'), 'dragover', BOTTOM)
    fire(card('s3'), 'drop', BOTTOM)
    expect(lines('data-session-id')).toEqual([])
    // Home is now s2, s3, s1.
    fire(card('s3'), 'dragstart')
    fire(card('s2'), 'dragover', TOP)
    expect(lines('data-session-id')).toEqual(['s2:before'])
    fire(card('s3'), 'dragend')
    expect(lines('data-session-id')).toEqual([])
  })

  it('Saved: the same line on config rows, and none outside the dragged row\'s list', () => {
    render('saved')
    fire(crow('c3'), 'dragstart')
    fire(crow('c1'), 'dragover', TOP)
    expect(lines('data-config-id')).toEqual(['c1:before'])
    fire(crow('c1'), 'dragover', BOTTOM)
    expect(lines('data-config-id')).toEqual(['c1:after'])
    // The pointer reaches a row where the drop would move nothing (c3 is
    // already just below c2): no line, the one on c1 included.
    fire(crow('c2'), 'dragover', BOTTOM)
    expect(lines('data-config-id')).toEqual([])
    fire(crow('c1'), 'dragover', BOTTOM)
    fire(crow('cw'), 'dragover', TOP)
    fire(crow('cl'), 'dragover', TOP)
    expect(lines('data-config-id')).toEqual([])
    fire(crow('c1'), 'dragover', TOP)
    leave(crow('c1'), null)
    expect(lines('data-config-id')).toEqual([])
    fire(crow('c1'), 'dragover', TOP)
    fire(crow('c1'), 'drop', TOP)
    expect(lines('data-config-id')).toEqual([])
    expect(useConfigStore.getState().configs.map((c) => c.id)).toEqual(['c3', 'c1', 'c2', 'cw', 'cl'])
  })

  it('Saved: the old top-border mark is gone; the line is the only drop mark', () => {
    render('saved')
    fire(crow('c3'), 'dragstart')
    fire(crow('c1'), 'dragover', TOP)
    expect(container.querySelector('[data-testid="saved-tab"] .border-t-2')).toBeNull()
  })
})

// 2.1.3-beta.44, lane SIDE44: the lists draw no scrollbar, so a card a key has ringed or moved must not stay out of sight
// with nothing to say so. Every move of the ring, a closed card's neighbour and a card moved with Alt and an arrow are
// brought into view: the nearest edge, at once.
describe('the card a key rings or moves is brought into sight', () => {
  let container: HTMLDivElement; let root: Root
  let brought: Array<[string | null, unknown]> = []
  const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')

  beforeEach(() => {
    vi.useFakeTimers()
    brought = []
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: HTMLElement, opts: unknown) { brought.push([this.getAttribute('data-session-id') ?? this.getAttribute('data-config-id'), opts]) },
    })
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }],
      configs: [cfg('c1', { groupId: 'home' }), cfg('c2', { groupId: 'home' }), cfg('c3', { groupId: 'home' })],
    })
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2'), sess('s3', 'c3')], activeSessionId: null })
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    if (real) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', real)
    else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    vi.useRealTimers()
  })

  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const list = () => container.querySelector('[data-testid="running-list"]') as HTMLElement
  const press = (el: Element, k: string, mods: { altKey?: boolean } = {}) => { key(el, k, mods); act(() => { vi.advanceTimersByTime(1) }) }
  /** What was brought into view since the last read, and how. */
  const since = () => brought.splice(0)
  const nearest = { block: 'nearest', inline: 'nearest' }

  it('every move of the ring brings the ringed card in, at the ends too', () => {
    render()
    press(list(), 'ArrowDown')
    expect(since()).toEqual([['s1', nearest]])
    press(list(), 'ArrowDown')
    expect(since()).toEqual([['s2', nearest]])
    press(list(), 'ArrowUp')
    expect(since()).toEqual([['s1', nearest]])
    // Already on the first: the ring stays, and the card still comes in (the list may have been scrolled away from it).
    press(list(), 'ArrowUp')
    expect(since()).toEqual([['s1', nearest]])
  })

  it('Alt and an arrow bring the card it moved', () => {
    render()
    press(list(), 'ArrowDown')
    since()
    press(list(), 'ArrowDown', { altKey: true })
    expect(since()).toEqual([['s1', nearest]])
    press(container.querySelector('[data-session-id="s3"]')!, 'ArrowUp', { altKey: true })
    expect(since()).toEqual([['s3', nearest]])
  })

  it('a card closed with Delete hands its place to the card next to it, which comes in', () => {
    render()
    press(list(), 'ArrowDown'); press(list(), 'ArrowDown')
    since()
    press(list(), 'Delete')
    expect(since()).toEqual([['s3', nearest]])
  })

  it('a saved row moved with Alt and an arrow comes in', () => {
    render()
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
    const row = () => container.querySelector('[data-testid="saved-tab"] [data-config-id="c1"]') as HTMLElement
    act(() => row().focus())
    since()
    press(row(), 'ArrowDown', { altKey: true })
    expect(since()).toEqual([['c1', nearest]])
  })
})

// 2.1.3-beta.44, lane SIDE44: a chevron lies over the edge a person drags to, and takes no drop. While a card, a config or
// a group of a list is dragged its chevrons take no pointer events, so the whole edge scrolls the list and takes the drop.
describe('while something of a list is dragged its chevrons take no pointer events', () => {
  let container: HTMLDivElement; let root: Root

  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    useConfigStore.setState({
      groups: [{ id: 'home', name: 'Home' }],
      configs: [cfg('c1', { groupId: 'home' }), cfg('c2', { groupId: 'home' }), cfg('l1')],
    })
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  /** Draws the sidebar on `tab` and gives its list more than its box holds, so its bottom chevron stands. */
  const overflowing = (tab: 'saved' | 'running'): HTMLElement => {
    const testid = `${tab}-list`
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (container.querySelector(`[data-testid="panel-tab-${tab}"]`) as HTMLButtonElement).click() })
    const list = container.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!
    Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 1400 })
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 400 })
    act(() => { list.dispatchEvent(new Event('scroll')) })
    return list
  }
  const events = () => (container.querySelector('[data-testid="list-edge-down"]') as HTMLButtonElement).style.pointerEvents

  it('a card in Running: none while it is dragged, its own again once the drag is over', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2')], activeSessionId: null })
    overflowing('running')
    const card = container.querySelector('[data-testid="running-tab"] [data-session-id="s1"]')!
    expect(events()).toBe('')
    fire(card, 'dragstart')
    expect(events()).toBe('none')
    fire(card, 'dragend')
    expect(events()).toBe('')
  })

  it('a config and a group in Saved, the same; a drop ends it, and so does the first pointer move after', () => {
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    const list = overflowing('saved')
    const row = container.querySelector('[data-testid="saved-tab"] [data-config-id="c1"]')!
    const head = container.querySelector('[data-testid="saved-tab"] .grp-head')!
    for (const source of [row, head]) {
      fire(source, 'dragstart')
      expect(events()).toBe('none')
      fire(source, 'dragend')
      expect(events()).toBe('')
    }
    // A drop can draw the dragged row anew, and then its dragend reaches no list.
    fire(row, 'dragstart')
    fire(row, 'drop')
    expect(events()).toBe('')
    // No pointer moves while a drag is under way, so the first one says it is over.
    fire(row, 'dragstart')
    act(() => { list.dispatchEvent(new MouseEvent('pointermove', { bubbles: true })) })
    expect(events()).toBe('')
  })
})

// 2.1.3-beta.44, lane SIDE44: with sections gone, New, Group is the way to make a group, and a name typed with nothing then
// on the screen reads as a failure. Saved draws a group that holds no config too, and it takes a config dropped on it.
describe('a group with no config in Saved', () => {
  let container: HTMLDivElement; let root: Root
  let brought: Array<string | null> = []
  const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')

  beforeEach(() => {
    brought = []
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: HTMLElement) { brought.push(this.getAttribute('data-group-id')) },
    })
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({
      groups: [{ id: 'a', name: 'Alpha' }, { id: 'e', name: 'Empty' }, { id: 'b', name: 'Beta' }],
      configs: [cfg('c1', { groupId: 'a' }), cfg('c2', { groupId: 'b' }), cfg('l1')],
    })
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    if (real) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', real)
    else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
  })

  const render = (tab: 'saved' | 'running' = 'saved') => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (container.querySelector(`[data-testid="panel-tab-${tab}"]`) as HTMLButtonElement).click() })
  }
  const block = (id: string) => container.querySelector(`[data-testid="saved-tab"] [data-group-id="${id}"]`)!
  const inBlock = (id: string, testid: string) => block(id).querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`)!
  const names = (tab: 'saved' | 'running') => Array.from(container.querySelectorAll(`[data-testid="${tab}-tab"] [data-testid="group-header-name"]`)).map((el) => el.textContent)
  const press = async (el: Element | null) => { await act(async () => { (el as HTMLElement).click() }) }
  const settled = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) }
  const typeName = async (field: HTMLInputElement, value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const menuItem = (testid: string) => document.querySelector<HTMLElement>(`[role="menu"] [data-testid="${testid}"]`)
  const newest = () => useConfigStore.getState().groups[useConfigStore.getState().groups.length - 1]

  it('is drawn at its place with its heading, its count 0 and Start all off; the others have neither', () => {
    render()
    expect(names('saved')).toEqual(['Alpha', 'Empty', 'Beta'])
    expect(block('e').querySelector('.q2-count')!.textContent).toBe('0')
    expect(inBlock('e', 'group-header-start-all').disabled).toBe(true)
    expect(inBlock('e', 'group-header-delete').disabled).toBe(false)
    expect(block('a').querySelector('.q2-count')).toBeNull()
    expect(inBlock('a', 'group-header-start-all').disabled).toBe(false)
  })

  it('is not drawn in Running', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2')], activeSessionId: null })
    render('running')
    expect(names('running')).toEqual(['Alpha', 'Beta'])
  })

  it('takes a config dropped on it; a group with configs takes none from another list', () => {
    render()
    const row = (id: string) => container.querySelector(`[data-testid="saved-tab"] [data-config-id="${id}"]`)!
    const head = (id: string) => block(id).querySelector('.grp-head')!
    fire(row('c1'), 'dragstart')
    expect(fire(head('b'), 'dragover').defaultPrevented).toBe(false)
    const over = fire(head('e'), 'dragover')
    expect(over.defaultPrevented).toBe(true)
    expect(block('e').querySelector('[data-testid="group-drop-line"]')).not.toBeNull()
    fire(head('e'), 'drop')
    expect(useConfigStore.getState().configs.find((c) => c.id === 'c1')!.groupId).toBe('e')
    expect(block('e').querySelector('[data-config-id="c1"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="group-drop-line"]')).toBeNull()
    // The row was drawn anew, so its drag end never came: the next drag is a new one all the same.
    fire(row('c2'), 'dragstart')
    expect(fire(head('a'), 'dragover').defaultPrevented).toBe(true)
    fire(head('a'), 'drop')
    expect(useConfigStore.getState().configs.find((c) => c.id === 'c2')!.groupId).toBe('a')
  })

  it('a config held over it draws the sidebar no more, however often the drag says it is there', () => {
    let draws = 0
    act(() => root.render(React.createElement(React.Profiler, { id: 'side', onRender: () => { draws += 1 } },
      React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any))))
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
    const head = () => block('e').querySelector('.grp-head')!
    fire(container.querySelector('[data-testid="saved-tab"] [data-config-id="c1"]')!, 'dragstart')
    fire(head(), 'dragover')
    expect(block('e').querySelector('[data-testid="group-drop-line"]')).not.toBeNull()
    draws = 0
    for (let i = 0; i < 10; i += 1) fire(head(), 'dragover')
    // React may draw once more before it finds that nothing changed.
    expect(draws).toBeLessThanOrEqual(1)
  })

  it('its heading has a menu: Start all off, Rename and Delete; Delete leaves the configs', async () => {
    render()
    // On the name, which fills most of the heading: the right-click is the menu's there too, never a rename of its own.
    const openMenu = async () => {
      await act(async () => { inBlock('e', 'group-header-name').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })) })
      await settled()
    }
    await openMenu()
    expect(block('e').querySelector('.grp-edit')).toBeNull()
    expect(menuItem('head-menu-start-all')!.getAttribute('aria-disabled')).toBe('true')
    await press(menuItem('head-menu-rename'))
    await settled()
    const field = block('e').querySelector<HTMLInputElement>('.grp-edit')!
    expect(document.activeElement).toBe(field)
    await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    await openMenu()
    await press(menuItem('head-menu-delete'))
    await settled()
    expect(useConfigStore.getState().groups.map((g) => g.id)).toEqual(['a', 'b'])
    expect(useConfigStore.getState().configs.map((c) => c.id)).toEqual(['c1', 'c2', 'l1'])
  })

  it('a group just made is drawn and scrolled into sight, from New and from Move to group', async () => {
    render()
    await press(container.querySelector('[data-testid="new-button"]'))
    await press(menuItem('new-menu-group'))
    await settled()
    await typeName(container.querySelector<HTMLInputElement>('[data-testid="new-group-name"]')!, 'Ops')
    await press(container.querySelector('[data-testid="new-group-ok"]'))
    await settled()
    expect(names('saved')).toEqual(['Alpha', 'Empty', 'Beta', 'Ops'])
    expect(brought).toEqual([newest().id])
    brought = []
    await act(async () => { container.querySelector('[data-config-id="l1"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })) })
    await settled()
    await press(Array.from(document.querySelectorAll('[role="menu"] [role^="menuitem"]')).find((el) => /new group/i.test(el.textContent ?? ''))!)
    const field = document.querySelector<HTMLInputElement>('[role="menu"] input')!
    await typeName(field, 'Data')
    await press(field.parentElement!.querySelector('button'))
    await settled()
    expect(newest().name).toBe('Data')
    expect(brought).toContain(newest().id)
  })
})
