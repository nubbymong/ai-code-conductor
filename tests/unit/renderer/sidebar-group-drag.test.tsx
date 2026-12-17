// @vitest-environment jsdom
/**
 * 2.1.3-beta.37 lane DR37: drag a whole group, by its header, to a new place
 * among the groups of its list, carrying its cards; and the tab bar follows.
 *
 * The owner, 2026-12-10: "the draggable reordering of left bar (which should
 * also then reorder top bar) hasnt been done yet", then "Yes dragging wihtin a
 * group is fine. BUt when i have one thing in one group i cant drag the
 * group."; 2026-12-13 on beta.36: "i noticed sidebbnar reordering still not
 * there". The rule since 2026-12-09: "top to bottom equals left to right".
 *
 * The real Sidebar and the real TabBar are drawn from the real config and
 * session stores, so each case reads the order the store ends with, the order
 * the sidebar draws and the order the tab bar draws. Only the config file
 * write is caught (saveConfigNow), so the saved group order can be read and
 * fed back as the next start would read it.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const saveConfigNow = vi.fn(async () => true)
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: (...a: unknown[]) => (saveConfigNow as any)(...a), saveConfigDebounced: () => {} }))
vi.mock('../../../src/renderer/ptyTracker', () => ({ killSessionPty: vi.fn(), clearSpawned: vi.fn(), hasSpawned: vi.fn(() => false), markSpawned: vi.fn() }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/onboarding/gate', () => ({ deriveOnboarding: () => ({ due: false, steps: [] }) }))
vi.mock('../../../src/renderer/utils/imageTransfer', () => ({ sendFetchRequestFor: vi.fn() }))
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
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { ConfigGroup } from '../../../src/renderer/stores/configStore'

const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any
const sess = (id: string, configId?: string): Session =>
  ({ id, configId, label: id, workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local' }) as any

/** Three groups in no section: Alpha (two cards), Solo (ONE card), Beta (two
 *  cards), then one loose card. The sessions are interleaved in the array as
 *  launches in any order leave them. */
const GROUPS: ConfigGroup[] = [{ id: 'G1', name: 'Alpha' }, { id: 'G2', name: 'Solo' }, { id: 'G3', name: 'Beta' }]
const CONFIGS = [cfg('c1a', { groupId: 'G1' }), cfg('c1b', { groupId: 'G1' }), cfg('c2', { groupId: 'G2' }), cfg('c3a', { groupId: 'G3' }), cfg('c3b', { groupId: 'G3' }), cfg('cl')]
const SESSIONS = () => [sess('a1', 'c1a'), sess('b1', 'c3a'), sess('solo', 'c2'), sess('l1', 'cl'), sess('a2', 'c1b'), sess('b2', 'c3b')]

/** A drag event as React reads one: a MouseEvent with a dataTransfer. */
function dragEvent(type: string, clientY: number): MouseEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
  Object.defineProperty(ev, 'dataTransfer', { value: { effectAllowed: '', dropEffect: '', setData() {}, getData() { return '' }, types: [] } })
  return ev
}
/** Every block and row is 40 px tall at the top of the page: y 10 is its top half, 30 its bottom half. */
const TOP = 10
const BOTTOM = 30
function stubRect(el: Element): void {
  Object.defineProperty(el, 'getBoundingClientRect', { configurable: true, value: () => ({ top: 0, height: 40, bottom: 40, left: 0, right: 200, width: 200, x: 0, y: 0 }) })
}
/** Fires a drag event on `el`. Every group block on the page is given the
 *  same 40 px box first, so an event that bubbles from a card or a header to
 *  its block reads the block's halves. */
function fire(root: ParentNode, el: Element, type: string, clientY = TOP): MouseEvent {
  stubRect(el)
  for (const b of Array.from(root.querySelectorAll('[data-group-id]'))) stubRect(b)
  const ev = dragEvent(type, clientY)
  act(() => { el.dispatchEvent(ev) })
  return ev
}
/** A dragleave of `el` as the pointer goes to `to` (null: off the page). */
function leave(el: Element, to: Element | null): void {
  const ev = new MouseEvent('dragleave', { bubbles: true, cancelable: true, relatedTarget: to })
  Object.defineProperty(ev, 'dataTransfer', { value: { effectAllowed: '', dropEffect: '', setData() {}, getData() { return '' }, types: [] } })
  act(() => { el.dispatchEvent(ev) })
}
/** A key as the browser sends it, from the element that has the focus. */
function key(el: Element, k: string, mods: { altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean } = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })
  act(() => { el.dispatchEvent(ev) })
  return ev
}
/**
 * A browser takes the focus away from an element that is moved in the page;
 * jsdom keeps it. React puts the focus back on an element it moved, so the
 * keyboard cases emulate the browser and would see a moved header lose it.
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

let sideBox: HTMLDivElement
let tabBox: HTMLDivElement
let sideRoot: Root
let tabRoot: Root
let openPages: string[] = []
beforeEach(() => {
  sideBox = document.createElement('div')
  tabBox = document.createElement('div')
  document.body.append(sideBox, tabBox)
  sideRoot = createRoot(sideBox)
  tabRoot = createRoot(tabBox)
  saveConfigNow.mockClear()
  openPages = []
  useConfigStore.setState({ groups: GROUPS.map((g) => ({ ...g })), sections: [], configs: CONFIGS.map((c) => ({ ...c })) })
  useSessionStore.setState({ sessions: SESSIONS(), activeSessionId: 'a1' })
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
    tabRoot.render(<TabBar activeView="sessions" openPageTabs={openPages as any} pinnedPages={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />)
  })
}
const showSaved = () => act(() => { (sideBox.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
const showRunning = () => act(() => { (sideBox.querySelector('[data-testid="panel-tab-running"]') as HTMLButtonElement).click() })

/** Top to bottom: the session cards of the Running list. */
const sidebarOrder = () => Array.from(sideBox.querySelectorAll('[data-testid="running-tab"] [data-session-id]')).map((e) => e.getAttribute('data-session-id'))
/** Top to bottom: the rows of the Saved list. */
const savedOrder = () => Array.from(sideBox.querySelectorAll('[data-testid="saved-tab"] [data-config-id]')).map((e) => e.getAttribute('data-config-id'))
/** Left to right: every tab of the strip, sessions then pages (the pages' own block, at its right edge). */
const stripKeys = () => Array.from(tabBox.querySelectorAll('[data-tab-key], [data-testid="page-tab"]')).map((e) => e.getAttribute('data-tab-key') ?? `page:${e.getAttribute('data-page')}`)
/** Left to right: the session tabs. */
const stripOrder = () => stripKeys().filter((k) => !k?.startsWith('page:'))
/** Top to bottom: the group blocks drawn. */
const blockOrder = () => Array.from(sideBox.querySelectorAll('[data-group-id]')).map((e) => e.getAttribute('data-group-id'))
const storedGroups = () => useConfigStore.getState().groups.map((g) => g.id)
const storedSessions = () => useSessionStore.getState().sessions.map((s) => s.id)
const savedGroupOrders = () => saveConfigNow.mock.calls.filter((c: any[]) => c[0] === 'configGroups').map((c: any[]) => (c[1] as ConfigGroup[]).map((g) => g.id))
const savesOf = (name: string) => saveConfigNow.mock.calls.filter((c: any[]) => c[0] === name).length

const block = (id: string) => sideBox.querySelector(`[data-group-id="${id}"]`) as HTMLElement
const head = (id: string) => block(id).querySelector('.grp-head') as HTMLElement
const fold = (id: string) => head(id).querySelector('button.grp-tw') as HTMLButtonElement
const card = (id: string) => sideBox.querySelector(`[data-testid="running-tab"] [data-session-id="${id}"]`) as HTMLElement
const row = (id: string) => sideBox.querySelector(`[data-testid="saved-tab"] [data-config-id="${id}"]`) as HTMLElement
const dropLine = (id: string) => block(id)?.querySelector('[data-testid="group-drop-line"]')?.getAttribute('data-place') ?? null

/** Drags group `from` by its header and drops it on group `to`'s block, or
 *  on any element given. Answers the dragover (was the drop offered). */
function dragGroup(from: string, to: string | Element, y = TOP): MouseEvent {
  const target = typeof to === 'string' ? block(to) : to
  fire(sideBox, head(from), 'dragstart')
  const over = fire(sideBox, target, 'dragover', y)
  fire(sideBox, target, 'drop', y)
  fire(sideBox, head(from), 'dragend')
  return over
}

describe('the Running tab: a group drags by its header among its groups, carrying its cards', () => {
  it('draws every group header as draggable, a group of one card included; a section header is not', () => {
    useConfigStore.setState({ sections: [{ id: 'S', name: 'Sec' }], groups: [...GROUPS, { id: 'G4', name: 'In sec', sectionId: 'S' }], configs: [...CONFIGS, cfg('c4', { groupId: 'G4' })] })
    useSessionStore.setState({ sessions: [...SESSIONS(), sess('s4', 'c4')] })
    draw()
    expect(blockOrder()).toEqual(['G4', 'G1', 'G2', 'G3'])
    for (const id of ['G1', 'G2', 'G3', 'G4']) expect(head(id).getAttribute('draggable'), id).toBe('true')
    for (const h of Array.from(sideBox.querySelectorAll('[data-testid="running-tab"] .grp-head:not([draggable="true"])'))) {
      expect(h.closest('[data-group-id]'), 'a header that is not draggable is not a group\'s').toBeNull()
    }
  })

  it('a header that drags shows the grab pointer, and grabbing while held; its fold and actions keep their own', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    expect(css).toMatch(/^\.grp-head\[draggable="true"\] \{ cursor: grab; \}$/m)
    expect(css).toMatch(/^\.grp-head\[draggable="true"\]:active \{ cursor: grabbing; \}$/m)
    // Only a header that drags shows it: Ungrouped, a section, Quick Start and
    // a header being renamed carry no draggable attribute (GroupHead).
    expect(css).not.toMatch(/^\.grp-head \{[^}]*cursor/m)
    expect(css).toMatch(/^\.grp-tw \{[^}]*cursor: pointer;/m)
    expect(css).toMatch(/^\.grp-act \{[^}]*cursor: pointer;/m)
  })

  it('the one-card group moves above another group: its card goes with it, and the tabs follow', () => {
    draw()
    expect(sidebarOrder()).toEqual(['a1', 'a2', 'solo', 'b1', 'b2', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    const over = dragGroup('G2', 'G1', TOP)
    expect(over.defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G2', 'G1', 'G3'])
    expect(sidebarOrder()).toEqual(['solo', 'a1', 'a2', 'b1', 'b2', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    // A group's move is a move of the group: no session or config moves in
    // its array, and only the group order is saved, once.
    expect(storedSessions()).toEqual(['a1', 'b1', 'solo', 'l1', 'a2', 'b2'])
    expect(savedGroupOrders()).toEqual([['G2', 'G1', 'G3']])
    expect(savesOf('configs')).toBe(0)
  })

  it('a group of many cards moves below another, carrying every card', () => {
    draw()
    expect(dragGroup('G1', 'G3', BOTTOM).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G2', 'G3', 'G1'])
    expect(sidebarOrder()).toEqual(['solo', 'b1', 'b2', 'a1', 'a2', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
  })

  it('a drop over a card of the target group lands by the group\'s halves, not the card\'s', () => {
    draw()
    expect(dragGroup('G2', card('b2'), BOTTOM).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G1', 'G3', 'G2'])
    expect(sidebarOrder()).toEqual(['a1', 'a2', 'b1', 'b2', 'solo', 'l1'])
  })

  it('a drop on itself, or where it already is, is not offered and saves nothing', () => {
    draw()
    expect(dragGroup('G2', 'G2', TOP).defaultPrevented).toBe(false)
    // Solo is directly below Alpha: "below Alpha" is where it already is.
    expect(dragGroup('G2', 'G1', BOTTOM).defaultPrevented).toBe(false)
    expect(dragGroup('G2', 'G3', TOP).defaultPrevented).toBe(false)
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3'])
    expect(savedGroupOrders()).toEqual([])
  })

  it('a drop outside its list does nothing: on a loose card, on the Ungrouped header, on a group of another section', () => {
    useConfigStore.setState({
      sections: [{ id: 'S', name: 'Sec' }],
      groups: [...GROUPS, { id: 'G4', name: 'In sec', sectionId: 'S' }, { id: 'G5', name: 'Also in sec', sectionId: 'S' }],
      configs: [...CONFIGS, cfg('c4', { groupId: 'G4' }), cfg('c5', { groupId: 'G5' })],
    })
    useSessionStore.setState({ sessions: [...SESSIONS(), sess('s4', 'c4'), sess('s5', 'c5')] })
    draw()
    expect(blockOrder()).toEqual(['G4', 'G5', 'G1', 'G2', 'G3'])
    expect(dragGroup('G2', card('l1'), TOP).defaultPrevented).toBe(false)
    const ungrouped = sideBox.querySelector('[data-testid="running-tab"] [data-testid="ungrouped-sessions-name"]')!.closest('.grp-head')!
    expect(dragGroup('G2', ungrouped, TOP).defaultPrevented).toBe(false)
    // A group in no section and a group of a section are not one list.
    expect(dragGroup('G2', 'G4', TOP).defaultPrevented).toBe(false)
    expect(dragGroup('G4', 'G1', TOP).defaultPrevented).toBe(false)
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3', 'G4', 'G5'])
    expect(savedGroupOrders()).toEqual([])
    // Inside its section it moves, and every group outside it keeps its index.
    expect(dragGroup('G5', 'G4', TOP).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3', 'G5', 'G4'])
    expect(sidebarOrder()).toEqual(['s5', 's4', 'a1', 'a2', 'solo', 'b1', 'b2', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
  })

  it('a card drag is still a card drag: it moves inside its group and never moves a group', () => {
    draw()
    fire(sideBox, card('a2'), 'dragstart')
    const over = fire(sideBox, card('a1'), 'dragover', TOP)
    expect(over.defaultPrevented).toBe(true)
    expect(dropLine('G1'), 'a card drag draws no group line').toBeNull()
    fire(sideBox, card('a1'), 'drop', TOP)
    fire(sideBox, card('a2'), 'dragend')
    expect(sidebarOrder()).toEqual(['a2', 'a1', 'solo', 'b1', 'b2', 'l1'])
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3'])
    expect(savedGroupOrders()).toEqual([])
    // A card dragged over another group's header is offered nothing.
    fire(sideBox, card('b1'), 'dragstart')
    expect(fire(sideBox, head('G1'), 'dragover', TOP).defaultPrevented).toBe(false)
    fire(sideBox, card('b1'), 'dragend')
  })

  it('draws the drop line on the side of the group the drop would land on, only where it would move something, and clears it', () => {
    draw()
    fire(sideBox, head('G3'), 'dragstart')
    fire(sideBox, block('G1'), 'dragover', TOP)
    expect(dropLine('G1')).toBe('before')
    fire(sideBox, block('G1'), 'dragover', BOTTOM)
    expect(dropLine('G1')).toBe('after')
    // Below Solo is where Beta already is: no line anywhere.
    fire(sideBox, block('G2'), 'dragover', BOTTOM)
    expect(sideBox.querySelectorAll('[data-testid="group-drop-line"]')).toHaveLength(0)
    fire(sideBox, block('G2'), 'dragover', TOP)
    expect(dropLine('G2')).toBe('before')
    fire(sideBox, head('G3'), 'dragend')
    expect(sideBox.querySelectorAll('[data-testid="group-drop-line"]')).toHaveLength(0)
  })

  it('the drop line stays while the pointer moves inside the block, and goes when it leaves the block', () => {
    draw()
    fire(sideBox, head('G3'), 'dragstart')
    fire(sideBox, block('G1'), 'dragover', TOP)
    expect(dropLine('G1')).toBe('before')
    // Into one of its own cards, or its own header: still over the block.
    leave(block('G1'), card('a2'))
    expect(dropLine('G1')).toBe('before')
    leave(block('G1'), head('G1'))
    expect(dropLine('G1')).toBe('before')
    // Out of the block, onto the next group's: the line goes.
    leave(block('G1'), block('G2'))
    expect(sideBox.querySelectorAll('[data-testid="group-drop-line"]')).toHaveLength(0)
    // And off the page (no element to go to).
    fire(sideBox, block('G1'), 'dragover', BOTTOM)
    expect(dropLine('G1')).toBe('after')
    leave(block('G1'), null)
    expect(sideBox.querySelectorAll('[data-testid="group-drop-line"]')).toHaveLength(0)
    fire(sideBox, head('G3'), 'dragend')
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3'])
  })

  it('the settle mark goes after its time, and a move within that time starts it again for the group moved last', () => {
    draw()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      dragGroup('G2', 'G1', TOP)
      expect(block('G2').hasAttribute('data-settle')).toBe(true)
      act(() => { vi.advanceTimersByTime(399) })
      expect(block('G2').hasAttribute('data-settle')).toBe(true)
      act(() => { vi.advanceTimersByTime(1) })
      expect(block('G2').hasAttribute('data-settle')).toBe(false)
      dragGroup('G3', 'G2', TOP)
      act(() => { vi.advanceTimersByTime(300) })
      dragGroup('G1', 'G3', TOP)
      expect(storedGroups()).toEqual(['G1', 'G3', 'G2'])
      expect(block('G3').hasAttribute('data-settle')).toBe(false)
      expect(block('G1').hasAttribute('data-settle')).toBe(true)
      // The first move's time would have run out here: the last move keeps its own.
      act(() => { vi.advanceTimersByTime(300) })
      expect(block('G1').hasAttribute('data-settle')).toBe(true)
      act(() => { vi.advanceTimersByTime(100) })
      expect(block('G1').hasAttribute('data-settle')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the group it moved settles into its new place', () => {
    draw()
    expect(block('G2').hasAttribute('data-settle')).toBe(false)
    dragGroup('G2', 'G1', TOP)
    expect(block('G2').hasAttribute('data-settle')).toBe(true)
    expect(block('G1').hasAttribute('data-settle')).toBe(false)
  })
})

describe('the Saved tab: a group drags the same way, and it is the same one order', () => {
  it('the one-card group moves above another; its rows go with it; Running and the tabs follow', () => {
    draw()
    showSaved()
    expect(savedOrder()).toEqual(['c1a', 'c1b', 'c2', 'c3a', 'c3b', 'cl'])
    for (const id of ['G1', 'G2', 'G3']) expect(head(id).getAttribute('draggable'), id).toBe('true')
    expect(dragGroup('G2', 'G1', TOP).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G2', 'G1', 'G3'])
    expect(savedOrder()).toEqual(['c2', 'c1a', 'c1b', 'c3a', 'c3b', 'cl'])
    expect(useConfigStore.getState().configs.map((c) => c.id)).toEqual(['c1a', 'c1b', 'c2', 'c3a', 'c3b', 'cl'])
    expect(stripOrder()).toEqual(['solo', 'a1', 'a2', 'b1', 'b2', 'l1'])
    showRunning()
    expect(sidebarOrder()).toEqual(stripOrder())
  })

  it('a row drag still moves inside its group only', () => {
    draw()
    showSaved()
    fire(sideBox, row('c1b'), 'dragstart')
    expect(fire(sideBox, row('c1a'), 'dragover', TOP).defaultPrevented).toBe(true)
    fire(sideBox, row('c1a'), 'drop', TOP)
    fire(sideBox, row('c1b'), 'dragend')
    expect(savedOrder()).toEqual(['c1b', 'c1a', 'c2', 'c3a', 'c3b', 'cl'])
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3'])
  })
})

describe('a group one tab does not draw keeps its place when the other tab moves a group past it', () => {
  // Solo (G2) has a saved config and no session: Saved draws it between
  // Alpha and Beta, Running draws Alpha and Beta only. A move in Running is a
  // move of the one group dragged; Solo, never touched, stays below Alpha.
  const runSoloNot = () => useSessionStore.setState({ sessions: SESSIONS().filter((s) => s.id !== 'solo') })

  it('Beta dragged above Alpha in Running: Saved reads Beta, Alpha, Solo', () => {
    runSoloNot()
    draw()
    expect(blockOrder()).toEqual(['G1', 'G3'])
    expect(dragGroup('G3', 'G1', TOP).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
    expect(savedGroupOrders()).toEqual([['G3', 'G1', 'G2']])
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a1', 'a2', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    showSaved()
    expect(blockOrder()).toEqual(['G3', 'G1', 'G2'])
    expect(savedOrder()).toEqual(['c3a', 'c3b', 'c1a', 'c1b', 'c2', 'cl'])
  })

  it('Alpha dragged below Beta in Running: Saved reads Solo, Beta, Alpha', () => {
    runSoloNot()
    draw()
    expect(dragGroup('G1', 'G3', BOTTOM).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G2', 'G3', 'G1'])
    showSaved()
    expect(blockOrder()).toEqual(['G2', 'G3', 'G1'])
  })

  it('Alt+Up on Beta in Running moves Beta alone, as the drag does', () => {
    runSoloNot()
    draw()
    act(() => { fold('G3').focus() })
    key(fold('G3'), 'ArrowUp', { altKey: true })
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
  })

  it('once Solo has a session, Running and the tab bar draw it where Saved does', () => {
    runSoloNot()
    draw()
    dragGroup('G3', 'G1', TOP)
    act(() => { useSessionStore.getState().addSession(sess('solo', 'c2')) })
    expect(blockOrder()).toEqual(['G3', 'G1', 'G2'])
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a1', 'a2', 'solo', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
  })
})

describe('Alt+Up and Alt+Down on a focused group header', () => {
  let restoreFocusRule: () => void
  beforeEach(() => { restoreFocusRule = loseFocusOnMove() })
  afterEach(() => { restoreFocusRule() })

  it('moves the group one place inside its list, keeps the focus, and stops at the top', () => {
    draw()
    act(() => { fold('G3').focus() })
    expect(key(fold('G3'), 'ArrowUp', { altKey: true }).defaultPrevented).toBe(true)
    expect(storedGroups()).toEqual(['G1', 'G3', 'G2'])
    expect(sidebarOrder()).toEqual(['a1', 'a2', 'b1', 'b2', 'solo', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    expect(document.activeElement).toBe(fold('G3'))
    key(fold('G3'), 'ArrowUp', { altKey: true })
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
    expect(document.activeElement).toBe(fold('G3'))
    saveConfigNow.mockClear()
    key(fold('G3'), 'ArrowUp', { altKey: true })
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
    expect(savedGroupOrders()).toEqual([])
    key(fold('G3'), 'ArrowDown', { altKey: true })
    expect(storedGroups()).toEqual(['G1', 'G3', 'G2'])
  })

  it('moves the group, never the card the ring is on', () => {
    draw()
    const list = sideBox.querySelector('[data-testid="running-list"]') as HTMLElement
    key(list, 'ArrowDown')
    key(list, 'ArrowDown')
    act(() => { fold('G2').focus() })
    key(fold('G2'), 'ArrowUp', { altKey: true })
    expect(storedGroups()).toEqual(['G2', 'G1', 'G3'])
    expect(storedSessions()).toEqual(['a1', 'b1', 'solo', 'l1', 'a2', 'b2'])
  })

  it('a plain arrow or another modifier on the header moves no group', () => {
    draw()
    act(() => { fold('G3').focus() })
    key(fold('G3'), 'ArrowUp')
    key(fold('G3'), 'ArrowUp', { altKey: true, shiftKey: true })
    key(fold('G3'), 'ArrowUp', { altKey: true, ctrlKey: true })
    expect(storedGroups()).toEqual(['G1', 'G2', 'G3'])
  })

  it('works in Saved too', () => {
    draw()
    showSaved()
    act(() => { fold('G1').focus() })
    key(fold('G1'), 'ArrowDown', { altKey: true })
    expect(storedGroups()).toEqual(['G2', 'G1', 'G3'])
    expect(savedOrder()).toEqual(['c2', 'c1a', 'c1b', 'c3a', 'c3b', 'cl'])
    expect(document.activeElement).toBe(fold('G1'))
  })
})

describe('the tab bar keeps the sidebar\'s order: after a drop, a new session, a closed one and a restart', () => {
  it('follows through a drop, an add and a close, and the page tabs stay after the session tabs', () => {
    openPages = ['insights', 'memory']
    draw()
    expect(stripKeys()).toEqual([...sidebarOrder(), 'page:insights', 'page:memory'])
    dragGroup('G3', 'G1', TOP)
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a1', 'a2', 'solo', 'l1'])
    expect(stripKeys()).toEqual([...sidebarOrder(), 'page:insights', 'page:memory'])
    // A new session of the one-card group lands at the bottom of that group.
    act(() => { useSessionStore.getState().addSession(sess('solo2', 'c2')) })
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a1', 'a2', 'solo', 'solo2', 'l1'])
    expect(stripKeys()).toEqual([...sidebarOrder(), 'page:insights', 'page:memory'])
    act(() => { useSessionStore.getState().removeSession('a1') })
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a2', 'solo', 'solo2', 'l1'])
    expect(stripKeys()).toEqual([...sidebarOrder(), 'page:insights', 'page:memory'])
  })

  it('a restart reads the saved group order back, and both views draw it', () => {
    draw()
    dragGroup('G2', 'G1', TOP)
    dragGroup('G3', 'G2', TOP)
    const before = sidebarOrder()
    expect(before).toEqual(['b1', 'b2', 'solo', 'a1', 'a2', 'l1'])
    const saved = saveConfigNow.mock.calls.filter((c: any[]) => c[0] === 'configGroups').at(-1)![1] as ConfigGroup[]
    // What the file holds: the same records, in the new order, no new field.
    expect(saved).toEqual([GROUPS[2], GROUPS[1], GROUPS[0]])
    // The next start: a fresh window hydrated from what was saved.
    act(() => { sideRoot.unmount(); tabRoot.unmount() })
    sideRoot = createRoot(sideBox)
    tabRoot = createRoot(tabBox)
    useConfigStore.setState({ groups: [], configs: [], sections: [] })
    useConfigStore.getState().hydrate(CONFIGS.map((c) => ({ ...c })), JSON.parse(JSON.stringify(saved)), [])
    draw()
    expect(sidebarOrder()).toEqual(before)
    expect(stripOrder()).toEqual(before)
  })

  it('a group order an earlier version saved is read as it is, and a move keeps every record whole', () => {
    // As an earlier version wrote config-groups.json: its own order, a
    // collapsed flag, and a field this version does not know.
    const earlier = [
      { id: 'G3', name: 'Beta', collapsed: false, keptFromEarlier: 'x' },
      { id: 'G1', name: 'Alpha' },
      { id: 'G2', name: 'Solo', collapsed: true },
    ] as ConfigGroup[]
    useConfigStore.getState().hydrate(CONFIGS.map((c) => ({ ...c })), earlier.map((g) => ({ ...g })), [])
    draw()
    expect(blockOrder()).toEqual(['G3', 'G1', 'G2'])
    expect(sidebarOrder()).toEqual(['b1', 'b2', 'a1', 'a2', 'solo', 'l1'])
    expect(stripOrder()).toEqual(sidebarOrder())
    dragGroup('G1', 'G3', TOP)
    expect(savedGroupOrders()).toEqual([['G1', 'G3', 'G2']])
    const saved = saveConfigNow.mock.calls.filter((c: any[]) => c[0] === 'configGroups').at(-1)![1] as ConfigGroup[]
    expect(saved).toEqual([earlier[1], earlier[0], earlier[2]])
  })
})

describe('configStore.reorderGroups', () => {
  it('moves the dragged group alone, so a group outside the list keeps its place beside every other; saves once; answers whether it moved', () => {
    const moved = useConfigStore.getState().reorderGroups(new Set(['G1', 'G3']), 'G3', 'G1', 'before')
    expect(moved).toBe(true)
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
    expect(savedGroupOrders()).toEqual([['G3', 'G1', 'G2']])
    expect(useConfigStore.getState().reorderGroups(new Set(['G1', 'G3']), 'G1', 'G3', 'before')).toBe(true)
    expect(storedGroups()).toEqual(['G1', 'G3', 'G2'])
    expect(useConfigStore.getState().reorderGroups(new Set(['G1', 'G3']), 'G1', 'G3', 'after')).toBe(true)
    expect(storedGroups()).toEqual(['G3', 'G1', 'G2'])
  })

  it('changes and saves nothing for an unknown list, an id outside it, or a move to where it already is', () => {
    const before = useConfigStore.getState().groups
    expect(useConfigStore.getState().reorderGroups(undefined, 'G3', 'G1', 'before')).toBe(false)
    expect(useConfigStore.getState().reorderGroups(new Set(['G1', 'G2']), 'G3', 'G1', 'before')).toBe(false)
    expect(useConfigStore.getState().reorderGroups(new Set(['G1', 'G2']), 'G1', 'G2', 'before')).toBe(false)
    expect(useConfigStore.getState().groups).toBe(before)
    expect(savedGroupOrders()).toEqual([])
  })

  it('acts on the live array: a rename since the drag started is kept', () => {
    useConfigStore.getState().renameGroup('G1', 'Renamed')
    saveConfigNow.mockClear()
    useConfigStore.getState().reorderGroups(new Set(['G1', 'G2', 'G3']), 'G1', 'G3', 'after')
    expect(useConfigStore.getState().groups.map((g) => g.name)).toEqual(['Solo', 'Beta', 'Renamed'])
  })
})

describe('the user-facing surfaces say it (2.1.3-beta.37)', () => {
  it('a line in the 2.1.3-beta.37 changelog entry, the Feature Guide\'s shortcuts, and a tip for each system\'s key', async () => {
    const { changelog } = await import('../../../src/renderer/changelog')
    const { APP_KNOWLEDGE_SECTIONS } = await import('../../../src/shared/app-knowledge')
    const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')
    const entry = changelog.find((e) => e.version === '2.1.3-beta.37')!
    expect(entry.changes.filter((c) => c.description.startsWith('In the sidebar, drag a group by its header'))).toHaveLength(1)
    const guide = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'shortcuts')!.body
    expect(guide).toContain('Drag a group by its header to move it, with everything in it, above or below another group (a group of one included), or press Alt+Up or Alt+Down with the focus on its header')
    expect(guide).toContain('The tab bar always shows the sessions in the sidebar\'s order, top to bottom as left to right')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.sidebar-group-drag')!
    expect(tip.variants.primary.body).toContain('**drag a group by its header**')
    expect(tip.variants.primary.body).toContain('**Alt+Up** or **Alt+Down**')
    expect(tip.variants.primary.bodyMac).toContain('**Option+Up** or **Option+Down**')
    expect(tip.variants.primary.shortText.length).toBeLessThan(60)
  })

  it('the user guide says it where it covers moving sidebar rows: the header drag, a group of one, its own list, the keys, and the tab bar', () => {
    const md = fs.readFileSync(path.resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    const rows = md.indexOf('In the sidebar, **drag** a session card or a saved config')
    const group = md.indexOf('- Drag a group by its header, a group of one too, to move it, with everything in it, above or below another group of its own list (the groups of one section, or the groups in no section). With the focus on its header, **Alt+Up** or **Alt+Down** (**Option** on a Mac) moves it one place. The tab bar follows the sidebar\'s order.')
    expect(rows, 'the guide\'s bullet on moving sidebar rows').toBeGreaterThan(-1)
    expect(group, 'the guide\'s bullet on moving a whole group').toBeGreaterThan(rows)
    expect(md.slice(rows, group)).not.toContain('## ')
    // The fixed keys table names the group header's keys too.
    expect(md).toContain('| Move the focused session card or saved config, or the group whose header has the focus, up or down its list | `Alt+Up` / `Alt+Down` (`Option+Up` / `Option+Down` on a Mac) |')
  })
})
