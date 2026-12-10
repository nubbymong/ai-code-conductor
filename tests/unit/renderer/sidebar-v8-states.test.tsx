// @vitest-environment jsdom
// 2.1.3-beta.33 lane SB, the independent review's round on the v8 sidebar
// (canvas 5b62f2d2c19a90a247b94b0e). Each block names the finding it closes:
// an entry that cannot start cannot be ticked (1); Start another starts one
// (2); the row's menu follows v8 state by state (3); a start that failed and
// a session on its way are said on the row (7); the headers' menus, and
// "Ungrouped" plain (6); the fade and the dim keep to v8 (12, 13); the
// density swap waits for the saved setting (14).
// The third round's leftovers (the recheck of round 2): an off idle row has a
// plain cursor while Select is on, the starting line fills once and is no
// loop, the tip says card, and an Escape that closes a menu does not also
// leave Select.
// The VM review of the installed 2.1.3-beta.33 candidate: Running nests a
// section's headings as Saved does (its finding 6), and Saved and Running
// change by a fade (its finding 8). The owner's report on the released
// 2.1.3-beta.33: every card in Running and every row in Saved keeps the
// list's one left edge, and a card's states never move its box.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined, sessionsPanelDefaultTab: 'saved' }
const SETTINGS_STATE: any = { settings, updateSettings: () => {}, isLoaded: true }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(SETTINGS_STATE)
  useSettingsStore.getState = () => SETTINGS_STATE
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
const orderCalls = vi.fn()
vi.mock('../../../src/renderer/lib/sessionOrder', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/renderer/lib/sessionOrder')>()
  return { ...real, sidebarSessionOrder: (...a: Parameters<typeof real.sidebarSessionOrder>) => { orderCalls(); return real.sidebarSessionOrder(...a) } }
})
const killSessionPty = vi.fn()
vi.mock('../../../src/renderer/ptyTracker', () => ({ killSessionPty: (id: string) => killSessionPty(id) }))
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill: () => {} } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: ConfigRow } = await import('../../../src/renderer/components/sidebar/ConfigRow')
const { failedStartConfigIds, startingConfigIds } = await import('../../../src/renderer/components/sidebar/savedConfigsView')
const { useDensitySwap, useSidebarCompact, DENSITY_SWAP_MS } = await import('../../../src/renderer/components/sidebar/CompactView')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { ALLOWED_LOOPS } = await import('../../../src/renderer/lib/windowMotion')
const { TIPS_LIBRARY } = await import('../../../src/renderer/tips-library')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any
const sess = (id: string, configId: string, extra: Record<string, unknown> = {}) =>
  ({ id, configId, label: configId, workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local', ...extra }) as any
const noop = () => {}

function mount() {
  const container = document.createElement('div'); document.body.appendChild(container)
  const root = createRoot(container)
  return { container, root, done: () => { act(() => root.unmount()); container.remove() } }
}

describe('the pure rules for a failed and a starting row (savedConfigsView.ts)', () => {
  it('failed: a tab that started nothing, for a config with nothing running; the Ask session and a running copy do not count', () => {
    const sessions = [
      { id: 's1', configId: 'a', neverStarted: true },
      { id: 's2', configId: 'b', neverStarted: true },
      { id: 's3', configId: 'b' },
      { id: 's4', configId: 'c', neverStarted: true, kind: 'ask' },
      { id: 's5', neverStarted: true },
    ] as any[]
    expect([...failedStartConfigIds(sessions)]).toEqual(['a'])
    expect([...failedStartConfigIds([{ id: 's3', configId: 'b' }] as any)]).toEqual([])
  })

  it('starting: a session held back for its first output (attaching, restarting); not one that is live, off, or never started', () => {
    const sessions = [
      { id: 's1', configId: 'a' }, { id: 's2', configId: 'b' }, { id: 's3', configId: 'c' },
      { id: 's4', configId: 'd', neverStarted: true }, { id: 's5', configId: 'e', kind: 'ask' },
    ] as any[]
    const links = { s1: 'attaching', s2: 'restarting', s3: 'off', s4: 'attaching', s5: 'attaching' }
    expect([...startingConfigIds(sessions, links)].sort()).toEqual(['a', 'b'])
    expect([...startingConfigIds(sessions, {})]).toEqual([])
  })
})

describe('an entry that cannot start cannot be ticked (review finding 1; v8 act())', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => { m = mount(); useSessionStore.setState({ sessions: [], activeSessionId: null }) })
  afterEach(() => { m.done(); delete settings.claudeEnabled })

  it('its row has no tick box while Select is on, says why, and a press on it ticks nothing', () => {
    settings.claudeEnabled = false
    const onToggleSelected = vi.fn()
    act(() => m.root.render(React.createElement(ConfigRow as any, { config: cfg('a'), onLaunch: noop, onContextMenu: noop, selectMode: true, onToggleSelected })))
    const row = m.container.querySelector('[data-testid="config-row"]') as HTMLElement
    expect(m.container.querySelector('[data-testid="config-row-select-checkbox"]')).toBeNull()
    expect(m.container.querySelector('[data-testid="config-row-select-lock"]')).toBeNull()
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.getAttribute('aria-label')).toMatch(/Claude Code/)
    act(() => { row.click() })
    act(() => { row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(onToggleSelected).not.toHaveBeenCalled()
    // Not ticking either: a press on it starts nothing.
    const onLaunch = vi.fn()
    act(() => m.root.render(React.createElement(ConfigRow as any, { config: cfg('a'), onLaunch, onContextMenu: noop })))
    const idle = m.container.querySelector('[data-testid="config-row"]') as HTMLElement
    act(() => { idle.click() })
    act(() => { idle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(onLaunch).not.toHaveBeenCalled()
  })

  it('Select says how many will start: an entry that went off while ticked is not counted, and is not launched', () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a', { shellOnly: true }), cfg('b')] } as any)
    const render = () => act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    render()
    act(() => { (m.container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
    act(() => { (m.container.querySelector('[data-testid="config-select-toggle"]') as HTMLButtonElement).click() })
    for (const id of ['a', 'b']) act(() => { (m.container.querySelector(`[data-config-id="${id}"] [data-testid="config-row-select-checkbox"]`) as HTMLButtonElement).click() })
    const toggle = () => m.container.querySelector('[data-testid="config-select-toggle"]') as HTMLElement
    expect(toggle().getAttribute('data-n')).toBe('2')
    // Claude Code goes off while b sits ticked (a is a terminal-only entry: it runs no Claude).
    settings.claudeEnabled = false
    render()
    expect(toggle().getAttribute('data-n')).toBe('1')
    expect(toggle().getAttribute('aria-label')).toBe('Start 1')
    expect(m.container.querySelector('[data-config-id="b"] [data-testid="config-row-select-checkbox"]')).toBeNull()
    act(() => { toggle().click() })
    expect(useSessionStore.getState().sessions.map((s) => s.configId)).toEqual(['a'])
  })
})

describe('the row menu follows v8 state by state (review findings 2 and 3)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => { m = mount(); useSessionStore.setState({ sessions: [], activeSessionId: null }) })
  afterEach(() => { m.done(); delete settings.claudeEnabled })
  const render = () => act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const tab = (name: 'saved' | 'running') => act(() => { (m.container.querySelector(`[data-testid="panel-tab-${name}"]`) as HTMLButtonElement).click() })
  const moreOf = (selector: string) => act(() => { (m.container.querySelector(selector) as HTMLElement).click() })
  const items = () => [...document.querySelectorAll('[data-testid^="ctx-"]')].map((b) => b.getAttribute('data-testid'))

  it('Start is drawn and does nothing for an entry whose provider is off (aria-disabled, with its reason); no dead start control', () => {
    settings.claudeEnabled = false
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('b')] } as any)
    render(); tab('saved')
    moreOf('[data-config-id="b"] [data-testid="config-row-more"]')
    const start = document.querySelector('[data-testid="ctx-start"]') as HTMLElement
    expect(start.getAttribute('aria-disabled')).toBe('true')
    expect(start.getAttribute('title')).toMatch(/Claude Code/)
    act(() => { start.click() })
    expect(useSessionStore.getState().sessions).toEqual([])
    expect(document.querySelector('[data-testid="ctx-start"]')).not.toBeNull()
  })

  it('Select is a Quick Start row\'s, while it does not run; Duplicate and Delete are not drawn there', () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a', { pinned: true }), cfg('b', { pinned: true })] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'b')], activeSessionId: 's1' })
    render(); tab('running')
    moreOf('[data-config-id="a"] [data-testid="quick-start-more"]')
    expect(items()).toEqual(['ctx-start', 'ctx-select', 'ctx-pin', 'ctx-edit'])
    expect(document.querySelector('[data-testid="ctx-duplicate"]')).toBeNull()
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(items()).toEqual([])
    moreOf('[data-config-id="b"] [data-testid="quick-start-more"]')
    expect(items()).toEqual(['ctx-open', 'ctx-start-another', 'ctx-pin', 'ctx-edit'])
  })

  it('Start another on a Multi Spawn entry starts ONE more, whatever count its row starts', async () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a', { allowMultiSpawn: true, multiSpawnCount: 3 })] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'a')], activeSessionId: 's1' })
    render(); tab('saved')
    moreOf('[data-config-id="a"] [data-testid="config-row-more"]')
    // launchCopies (the row's N) awaits between copies: let every turn pass.
    await act(async () => { (document.querySelector('[data-testid="ctx-start-another"]') as HTMLElement).click() })
    for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
    expect(useSessionStore.getState().sessions.filter((s) => s.configId === 'a').length).toBe(2)
  })
})

describe('a start that failed, and a session on its way, are said on the row (review finding 7)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => { m = mount(); useSessionStore.setState({ sessions: [], activeSessionId: null }); useTabLinkStore.setState({ links: {} }) })
  afterEach(() => { m.done(); delete settings.claudeEnabled })
  const row = () => m.container.querySelector('[data-config-id="a"]') as HTMLElement
  // A start follows the session to Running (Sidebar.launchFromConfig): look at Saved again.
  const saved = () => act(() => { (m.container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  const render = () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a')] } as any)
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    saved()
  }

  it('failed: the row says Not started, with a mark; a click starts it again; a copy that runs takes the word away', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'a', { neverStarted: true })], activeSessionId: 's1' })
    render()
    expect(row().getAttribute('data-state')).toBe('failed')
    const chip = row().querySelector('[data-testid="config-row-start-failed"]') as HTMLElement
    expect(chip.textContent).toBe('Not started')
    expect(row().getAttribute('title')).toBe('Not started')
    expect(row().getAttribute('aria-label')).toBe('Start cfg a')
    act(() => { row().click() })
    expect(useSessionStore.getState().sessions.filter((s) => !s.neverStarted).map((s) => s.configId)).toEqual(['a'])
    saved()
    expect(row().getAttribute('data-state')).toBe('running')
    expect(row().querySelector('[data-testid="config-row-start-failed"]')).toBeNull()
  })

  it('failed is not drawn for an entry that is off: its reason is the one said', () => {
    settings.claudeEnabled = false
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a')] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'a', { neverStarted: true })], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    saved()
    expect(row().querySelector('[data-testid="config-row-start-failed"]')).toBeNull()
    expect(row().querySelector('[data-testid="config-row-provider-off"]')).not.toBeNull()
  })

  it('starting: a running row whose session is attaching is lit with a line; a click still opens the session, and the line goes with the link', () => {
    useSessionStore.setState({ sessions: [sess('s1', 'a'), sess('s2', 'x')], activeSessionId: 's2' })
    useTabLinkStore.setState({ links: { s1: 'attaching' } })
    render()
    expect(row().hasAttribute('data-starting')).toBe(true)
    expect(row().getAttribute('aria-busy')).toBe('true')
    expect(row().querySelector('.q2-line > i')).not.toBeNull()
    act(() => { row().click() })
    expect(useSessionStore.getState().activeSessionId).toBe('s1')
    saved()
    act(() => { useTabLinkStore.setState({ links: {} }) })
    expect(row().hasAttribute('data-starting')).toBe(false)
    expect(row().hasAttribute('aria-busy')).toBe(false)
  })

  it('the stylesheet draws both: the chip with its mark, the line only while starting, none under reduced motion', () => {
    expect(CSS).toContain('.q2-why[data-why="failed"]::before { content: \'!\';')
    expect(CSS).toContain('.q2-row[data-starting] .q2-line { opacity: 1; }')
    expect(CSS).toContain('.q2-row:is([data-picked], [data-found], [data-starting])::before { opacity: 1; }')
    expect(CSS).toContain('@media (prefers-reduced-motion: reduce) { .q2-line { display: none; } }')
    expect(CSS).toContain('.q2-row[data-off][data-ticking] .q2-logo { opacity: 1; }')
  })

  it('an off idle row has a plain cursor, ticking or not: it has no tick box and a press does nothing (v8)', () => {
    expect(CSS).toContain('.q2-row[data-off]:not([data-state="running"]) { cursor: default; }')
  })

  it('the starting line fills once (v8) and holds: one run, so it is no loop in the census and no rule of the unfocused window', () => {
    const i = CSS.indexOf('.q2-row[data-starting] .q2-line > i {')
    const decl = CSS.slice(i, CSS.indexOf('}', i))
    expect(decl).toContain('animation: q2-fill 1.4s')
    expect(decl).toContain('forwards')
    expect(decl).not.toContain('infinite')
    expect(CSS).toContain('@keyframes q2-fill { to { transform: scaleX(1); } }')
    expect(CSS).not.toContain('q2-run')
    expect(Object.keys(ALLOWED_LOOPS).filter((k) => k.includes('q2-'))).toEqual([])
    const unfocused = CSS.slice(CSS.indexOf("html[data-window-motion='unfocused'] .rr-host-check"), CSS.indexOf('animation: none;', CSS.indexOf("html[data-window-motion='unfocused'] .rr-host-check")))
    expect(unfocused).not.toContain('q2-')
  })
})

describe('the tip about Ask Conductor says card, as the foot of the sidebar draws it (review finding 16, closed)', () => {
  it('no tip calls the Ask Conductor card a row', () => {
    const said = TIPS_LIBRARY.filter((t) => /Ask Conductor\*{0,2} row\b/i.test(JSON.stringify(t))).map((t) => t.id)
    expect(said).toEqual([])
    const tip = TIPS_LIBRARY.find((t) => JSON.stringify(t).includes('Ask Conductor runs on'))!
    expect(JSON.stringify(tip)).toContain('**Ask Conductor** card at the foot of the sidebar')
  })
})

// The remote e2e helpers (tests/e2e/remote-app-machine.spec.ts launchConfig
// and editConfigDialog) are not run by the unit suite or by ci.yml's default
// inputs. This is their contract with the row, kept in step by hand: what they
// read, press and click is what a row draws (review finding 8).
describe('the remote e2e helpers\' contract with the row (review finding 8)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => { m = mount(); useSessionStore.setState({ sessions: [], activeSessionId: null }); useTabLinkStore.setState({ links: {} }) })
  afterEach(() => { m.done() })
  const spec = fs.readFileSync(path.resolve(__dirname, '../../e2e/remote-app-machine.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const helper = (name: string) => { const at = spec.indexOf(`async function ${name}(`); return spec.slice(at, spec.indexOf('\n}\n', at)) }
  const rowOf = (label: string) => [...m.container.querySelectorAll('[data-testid="config-row"]')].find((r) => r.textContent!.includes(label)) as HTMLElement
  const draw = () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a', { label: 'alpha one' })] } as any)
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (m.container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  }

  it('launchConfig: the row names itself "Start <label>" (also after a failed start), and Enter on it starts it', () => {
    const launch = helper('launchConfig')
    expect(launch).toContain("row.getAttribute('aria-label')")
    expect(launch).toContain("`Start ${label}`")
    expect(launch).toContain("row.press('Enter')")
    useSessionStore.setState({ sessions: [sess('s0', 'a', { neverStarted: true, label: 'alpha one' })], activeSessionId: 's0' })
    draw()
    expect(rowOf('alpha one').getAttribute('aria-label')).toBe('Start alpha one')
    act(() => { rowOf('alpha one').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(useSessionStore.getState().sessions.filter((s) => !s.neverStarted).map((s) => s.configId)).toEqual(['a'])
  })

  it('editConfigDialog: a right-click on the row opens a menu with ctx-edit, which opens the dialog', () => {
    const edit = helper('editConfigDialog')
    expect(edit).toContain("row.click({ button: 'right' })")
    expect(edit).toContain("getByTestId('ctx-edit')")
    draw()
    act(() => { rowOf('alpha one').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })) })
    act(() => { (document.querySelector('[data-testid="ctx-edit"]') as HTMLElement).click() })
    expect(document.querySelector('[data-testid="session-dialog"]')).not.toBeNull()
  })
})

describe('the headers\' menus, and Ungrouped plain (review finding 6)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => {
    m = mount(); killSessionPty.mockClear()
    settings.sessionsPanelDefaultTab = 'running'
    useTabLinkStore.setState({ links: {} })
    useConfigStore.setState({
      groups: [{ id: 'g1', name: 'Backend' }], sections: [],
      configs: [cfg('c1', { groupId: 'g1' }), cfg('c2'), cfg('c3', { groupId: 'g1' })],
    } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2'), sess('s3', 'c3')], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  })
  afterEach(() => { m.done(); settings.sessionsPanelDefaultTab = 'saved' })
  const rightClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 30 })) })
  const menuItems = () => [...document.querySelectorAll('[data-testid="head-menu"] [role^="menuitem"]')].map((b) => b.textContent)
  const groupHead = () => m.container.querySelector('[data-testid="group-header-name"]')!.closest('.grp-head') as HTMLElement

  it('a Running group: Rename, Close, Compact view; Rename opens its name for typing', () => {
    rightClick(groupHead())
    expect(menuItems()).toEqual(['Rename', 'Close', 'Compact view'])
    expect(document.querySelector('[data-testid="sidebar-menu"]')).toBeNull()
    act(() => { (document.querySelector('[data-testid="head-menu-rename"]') as HTMLElement).click() })
    const field = m.container.querySelector('.grp-head input.grp-edit') as HTMLInputElement
    expect(field).not.toBeNull()
    expect(field.value).toBe('Backend')
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Platform')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(useConfigStore.getState().groups[0].name).toBe('Platform')
  })

  it('a Running group\'s Close closes the sessions of that group only', () => {
    rightClick(groupHead())
    act(() => { (document.querySelector('[data-testid="head-menu-close"]') as HTMLElement).click() })
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual(['s2'])
    expect(killSessionPty.mock.calls.map((c) => c[0]).sort()).toEqual(['s1', 's3'])
  })

  it('"Ungrouped" has no menu of its own: the sidebar\'s (Compact view alone) answers, and its header has no Close', () => {
    const ungrouped = m.container.querySelector('[data-testid="ungrouped-sessions-header"]') as HTMLElement
    expect(ungrouped.querySelector('.grp-act')).toBeNull()
    rightClick(ungrouped)
    expect(document.querySelector('[data-testid="head-menu"]')).toBeNull()
    expect(document.querySelector('[data-testid="sidebar-menu"]')).not.toBeNull()
  })
})

describe('the search list is built only while it is wanted (review finding 11)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => {
    m = mount(); orderCalls.mockClear(); settings.sessionsPanelDefaultTab = 'running'
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('c1'), cfg('c2')] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2')], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  })
  afterEach(() => { m.done(); settings.sessionsPanelDefaultTab = 'saved' })

  it('nothing typed: a session ticking over (a re-draw) does not order the sessions for the search', () => {
    orderCalls.mockClear()
    for (let i = 0; i < 3; i++) act(() => { useSessionStore.setState({ activeSessionId: i % 2 ? 's1' : 's2' }) })
    act(() => { useSessionStore.setState({ sessions: [sess('s1', 'c1', { status: 'working' }), sess('s2', 'c2')] }) })
    expect(orderCalls).not.toHaveBeenCalled()
  })
})

describe('the fade and the dim keep to v8 (review findings 12 and 13)', () => {
  it('the density swap fades the control row, the lists and the foot, and nothing else (not the icon rail or the resize handle)', () => {
    expect(CSS).toContain('.side :is(.side-top, .views, .dock) { transition: opacity var(--m) var(--m-ease); }')
    expect(CSS).toContain('.side[data-swapping] :is(.side-top, .views, .dock) { opacity: 0; }')
    expect(CSS).not.toContain('.side > * { transition')
    expect(CSS).not.toContain('.side[data-swapping] > *')
  })

  it('a dimmed card eases back: opacity is in the card\'s own list, and the dim rule sets no transition of its own', () => {
    const card = CSS.slice(CSS.indexOf('\n.session-card {'), CSS.indexOf('\n}', CSS.indexOf('\n.session-card {')))
    expect(card).toContain('opacity var(--m) var(--m-ease);')
    const dim = CSS.slice(CSS.indexOf('.side :is(.q2-row, .session-card, [data-testid="config-row"])[data-dim]'))
    expect(dim.slice(0, dim.indexOf('}'))).not.toContain('transition')
  })

  it('the suggestions are not pushed by the control row\'s gap between its parts', () => {
    const sug = CSS.slice(CSS.indexOf('\n.t-sug {'), CSS.indexOf('}', CSS.indexOf('\n.t-sug {')))
    expect(sug).toContain('margin: 0;')
    expect(CSS).toContain('.t-bar > * + * { margin-left: 6px; }')
  })
})

describe('the density swap waits for the saved setting (review finding 14)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => { m = mount(); vi.useFakeTimers(); delete settings.sidebarCompact; SETTINGS_STATE.isLoaded = true })
  afterEach(() => { vi.useRealTimers(); m.done(); delete settings.sidebarCompact; SETTINGS_STATE.isLoaded = true })
  function Probe() {
    const [compact] = useSidebarCompact()
    const { density, swapping } = useDensitySwap(compact)
    return React.createElement('i', { 'data-density': density, 'data-swapping': swapping ? 'yes' : 'no' })
  }
  const probe = () => m.container.querySelector('i') as HTMLElement
  const draw = () => act(() => m.root.render(React.createElement(Probe)))

  it('a saved Compact view arrives with the settings: at once, with no fade out and back', () => {
    SETTINGS_STATE.isLoaded = false
    draw()
    expect(probe().dataset.density).toBe('normal')
    settings.sidebarCompact = true
    SETTINGS_STATE.isLoaded = true
    draw()
    expect(probe().dataset.density).toBe('compact')
    expect(probe().dataset.swapping).toBe('no')
  })

  it('after that, a change fades (the control): the panel goes, then comes back at its new scale', () => {
    draw()
    settings.sidebarCompact = true
    draw()
    expect(probe().dataset.swapping).toBe('yes')
    expect(probe().dataset.density).toBe('normal')
    act(() => { vi.advanceTimersByTime(DENSITY_SWAP_MS + 5) })
    expect(probe().dataset.swapping).toBe('no')
    expect(probe().dataset.density).toBe('compact')
  })
})

describe('Escape closes a menu and does not also leave Select (the recheck, finding 5)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => {
    m = mount(); settings.sessionsPanelDefaultTab = 'running'
    useTabLinkStore.setState({ links: {} })
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('c1', { pinned: true }), cfg('c2')] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'c2')], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  })
  afterEach(() => { m.done(); settings.sessionsPanelDefaultTab = 'saved'; document.body.querySelectorAll('[role="menu"]').forEach((n) => n.remove()) })
  const toggle = () => m.container.querySelector('[data-testid="config-select-toggle"]') as HTMLButtonElement
  const selectOn = () => toggle().getAttribute('aria-pressed') === 'true'
  const rightClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 30 })) })
  const escape = (el: HTMLElement) => act(() => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })) })

  it('control: Select is on, no menu is open: one Escape leaves Select', () => {
    act(() => { toggle().click() })
    expect(selectOn()).toBe(true)
    escape(toggle())
    expect(selectOn()).toBe(false)
  })

  it('the Quick Start heading\'s menu is open, the focus on the heading\'s fold button: the first Escape closes the menu, the second leaves Select', () => {
    act(() => { toggle().click() })
    const fold = m.container.querySelector('[data-testid="quick-start-header"]') as HTMLElement
    rightClick(fold)
    expect(document.querySelector('[data-testid="head-menu"]')).not.toBeNull()
    escape(fold)
    expect(document.querySelector('[data-testid="head-menu"]')).toBeNull()
    expect(selectOn()).toBe(true)
    escape(fold)
    expect(selectOn()).toBe(false)
  })

  it('the Ask card\'s menu likewise: its state is the foot card\'s own, and it takes the first Escape', () => {
    act(() => { toggle().click() })
    const ask = m.container.querySelector('[data-ux-id="sidebar-ask-pill"]') as HTMLElement
    expect(ask).not.toBeNull()
    rightClick(ask)
    expect(document.querySelector('[data-ux-id="dock-row-menu"]')).not.toBeNull()
    escape(ask)
    expect(document.querySelector('[data-ux-id="dock-row-menu"]')).toBeNull()
    expect(selectOn()).toBe(true)
    escape(ask)
    expect(selectOn()).toBe(false)
  })
})

// 2.1.3-beta.33's VM review of the candidate, finding 6: in Running, a
// section, its group and its "Ungrouped" heading sat at one indent in one
// style, so the list read as four equals and a mid-list Ungrouped looked
// like a top-level bucket. Saved nests a section's groups and loose rows one
// step (ml-2); Running now nests a section's headings the same way, and the
// true Ungrouped tail stays at the top level. Its cards keep the list's edge
// (the owner's report on 2.1.3-beta.33, the next block).
describe('Running nests a section\'s headings one step, as Saved does (VM review, finding 6)', () => {
  let m: ReturnType<typeof mount>
  beforeEach(() => {
    m = mount()
    useConfigStore.setState({
      sections: [{ id: 'sec', name: 'Platform' }],
      groups: [{ id: 'g1', name: 'Core', sectionId: 'sec' }],
      configs: [cfg('c1', { groupId: 'g1' }), cfg('c2', { sectionId: 'sec' }), cfg('c3')],
    } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'c1'), sess('s2', 'c2'), sess('s3', 'c3')], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  })
  afterEach(() => { m.done() })
  const tab = (name: 'saved' | 'running') => act(() => { (m.container.querySelector(`[data-testid="panel-tab-${name}"]`) as HTMLButtonElement).click() })
  /** How many nesting steps (ml-2) lie between a heading and its list. */
  const steps = (testId: string, at = 0): number => {
    const list = m.container.querySelector('.slist') as HTMLElement
    const head = (m.container.querySelectorAll(`[data-testid="${testId}"]`)[at] as HTMLElement).closest('.grp-head') as HTMLElement
    let n = 0
    for (let e = head.parentElement; e && e !== list; e = e.parentElement) if (e.classList.contains('ml-2')) n++
    return n
  }

  it('the section heading at the top level; its group and its Ungrouped one step in; the last Ungrouped at the top level', () => {
    tab('running')
    expect(m.container.querySelectorAll('[data-testid="ungrouped-sessions-header"]')).toHaveLength(2)
    expect(steps('section-header-name')).toBe(0)
    expect(steps('group-header-name')).toBe(1)
    expect(steps('ungrouped-sessions-header', 0)).toBe(1)
    expect(steps('ungrouped-sessions-header', 1)).toBe(0)
    // A loose card of the section is under it too, in its body; the body
    // itself is not stepped in, so the card keeps the list's edge.
    const loose = m.container.querySelector('[data-session-id="s2"]') as HTMLElement
    expect(loose.closest('[data-testid="running-section-body"]')).not.toBeNull()
    expect(m.container.querySelector('[data-testid="running-section-body"]')!.classList.contains('ml-2')).toBe(false)
  })

  it('Saved draws the same nesting', () => {
    tab('saved')
    expect(steps('section-header-name')).toBe(0)
    expect(steps('group-header-name')).toBe(1)
    // Its section's rows are under it, in its body; the body itself is not
    // stepped in, so a row keeps the list's edge (the owner's report, below).
    const body = m.container.querySelector('[data-testid="saved-section-body"]') as HTMLElement
    expect(body.querySelector('[data-config-id="c2"]')).not.toBeNull()
    expect(body.classList.contains('ml-2')).toBe(false)
  })
})

/** A Tailwind class that moves a box sideways: a margin or a padding on the
 *  left, the right, both, or all sides (ml-2, mx-1, -ms-2, p-1, px-2, ps-3...);
 *  mb-1, pt-2, space-y-0.5 move nothing sideways. */
const SIDEWAYS = /^-?[mp][lrxse]?-/
/** Every class or inline style between a row or card and its list (the
 *  element with this test id) that moves it sideways. The list's own padding
 *  is every row's, so it is not counted. */
const insetsOf = (el: HTMLElement, listTestId: string): string[] => {
  const list = el.closest(`[data-testid="${listTestId}"]`) as HTMLElement
  const got: string[] = []
  for (let e = el.parentElement; e && e !== list; e = e.parentElement) {
    for (const c of e.classList) if (SIDEWAYS.test(c)) got.push(c)
    for (const p of ['margin', 'marginLeft', 'marginRight', 'marginInlineStart', 'paddingLeft', 'paddingInlineStart', 'transform', 'left'] as const) if (e.style[p]) got.push(`style.${p}`)
  }
  return got
}

// The owner's report on the released 2.1.3-beta.33, with a shot: "the
// alignment of the left panels is now off". In Running, the cards of a
// section sat one step (ml-2, 8px) right of every other card: finding 6 above
// nested the section's whole body, its cards with its headings, while a
// group outside a section, and the Ungrouped tail, keep theirs on the list's
// edge. A section and a group wear the same heading, so the cards' left
// edges stepped in and out down the list; the shot's lit card, in a group,
// sat 8px left of the unlit one above it, in a section. Now only the
// section's headings nest; every card keeps the list's one left edge, and a
// card's states change its colour, its line and its surface, never its box.
describe('every card in Running keeps the list\'s one left edge (owner report on 2.1.3-beta.33)', () => {
  let m: ReturnType<typeof mount>
  /** A section of loose cards only (the shot's first heading), a section
   *  with a group and an Ungrouped heading, two groups outside any section
   *  (the lit card in the first, a remote card in the second), and the
   *  Ungrouped tail. */
  const seedOwnerLayout = () => {
    useConfigStore.setState({
      sections: [{ id: 'sec-a', name: 'Conductor Dev' }, { id: 'sec-b', name: 'Platform' }],
      groups: [{ id: 'g-core', name: 'Core', sectionId: 'sec-b' }, { id: 'g-web', name: 'Website' }, { id: 'g-dsl', name: 'Rune DSL' }],
      configs: [
        cfg('c1', { sectionId: 'sec-a' }), cfg('c2', { groupId: 'g-core' }), cfg('c3', { sectionId: 'sec-b' }),
        cfg('c4', { groupId: 'g-web' }), cfg('c5', { groupId: 'g-dsl', sessionType: 'ssh' }), cfg('c6'),
      ],
    } as any)
    useSessionStore.setState({
      sessions: [
        sess('s1', 'c1'), sess('s2', 'c2'), sess('s3', 'c3'), sess('s4', 'c4'),
        sess('s5', 'c5', { sessionType: 'ssh', sshConfig: { host: 'remote-host.example', username: 'dev', port: 22 } }), sess('s6', 'c6'),
      ],
      activeSessionId: 's4',
    })
  }
  const render = () => act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  beforeEach(() => { m = mount(); settings.sessionsPanelDefaultTab = 'running'; useTabLinkStore.setState({ links: {} }); seedOwnerLayout() })
  afterEach(() => { m.done(); settings.sessionsPanelDefaultTab = 'saved'; delete settings.sidebarCompact })

  const insets = (card: HTMLElement): string[] => insetsOf(card, 'running-list')
  const cards = () => [...m.container.querySelectorAll('[data-testid="running-list"] .session-card')] as HTMLElement[]
  const insetOf = () => Object.fromEntries(cards().map((c) => [c.getAttribute('data-session-id'), insets(c)]))

  it('the owner\'s layout: a section of cards, a section with a group and an Ungrouped heading, two groups (one lit, one remote) and the tail; no card is stepped in, the lit one included', () => {
    render()
    expect(cards().map((c) => c.getAttribute('data-session-id'))).toEqual(['s1', 's2', 's3', 's4', 's5', 's6'])
    expect(m.container.querySelector('[data-session-id="s4"]')!.getAttribute('aria-current')).toBe('true')
    expect(m.container.querySelector('[data-session-id="s5"] [data-testid="card-state-pill"]')!.getAttribute('data-conn')).toBe('ssh')
    expect(insetOf()).toEqual({ s1: [], s2: [], s3: [], s4: [], s5: [], s6: [] })
    // The section's headings still nest one step (finding 6): its group's and
    // its Ungrouped's, not the section's own, nor a group's outside it.
    const nested = (head: Element) => { let n = 0; for (let e = head.parentElement; e && e.getAttribute('data-testid') !== 'running-list'; e = e.parentElement) if (e.classList.contains('ml-2')) n++; return n }
    const heads = [...m.container.querySelectorAll('[data-testid="running-list"] .grp-head')].map((h) => [h.querySelector('.grp-name')!.textContent, nested(h)])
    expect(heads).toEqual([['Conductor Dev', 0], ['Platform', 0], ['Core', 1], ['Ungrouped', 1], ['Website', 0], ['Rune DSL', 0], ['Ungrouped', 0]])
  })

  it('the lit card wears the same classes as an unlit one: its state is in its attributes, which the stylesheet colours and never moves', () => {
    render()
    const classOf = (id: string) => m.container.querySelector(`[data-session-id="${id}"]`)!.className
    for (const id of ['s1', 's2', 's3', 's5', 's6']) expect(classOf(id), id).toBe(classOf('s4'))
  })

  it('the keys\' ring on a card adds card-focus and nothing that moves it, wherever the card is', () => {
    render()
    const list = m.container.querySelector('[data-testid="running-list"]') as HTMLElement
    for (let i = 0; i < 6; i++) {
      act(() => { list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
      const ringed = m.container.querySelector('.session-card.card-focus') as HTMLElement
      expect(ringed, `step ${i}`).not.toBeNull()
      expect(insets(ringed), ringed.getAttribute('data-session-id')!).toEqual([])
      expect(ringed.className.replace(' card-focus', '')).toBe(m.container.querySelector('[data-session-id="s4"]')!.className.replace(' card-focus', ''))
    }
  })

  it('the compact view draws the same list: no card is stepped in', () => {
    settings.sidebarCompact = true
    render()
    expect(m.container.querySelector('[data-testid="sidebar"]')!.getAttribute('data-density')).toBe('compact')
    expect(insetOf()).toEqual({ s1: [], s2: [], s3: [], s4: [], s5: [], s6: [] })
  })
})

// The same report, Saved's half (the owner's rule: a bug that was already
// there is fixed). Saved had a step of its own: a section's loose row sat at
// 16px (ml-2), a group outside any section's rows at 20px (ml-3), a row of a
// group inside a section at 28px, a loose row at 8px (the list's own padding),
// so the rows' left edges stepped in and out down the list as Running's cards
// did. Now only the headings nest (a section's groups, one step); every row,
// under any heading, keeps the list's one left edge.
describe('every row in Saved keeps the list\'s one left edge (owner report on 2.1.3-beta.33)', () => {
  let m: ReturnType<typeof mount>
  /** A section of one loose row, a section with a group (one row) and a loose
   *  row, two groups outside any section, and the loose rows under their
   *  Ungrouped heading. */
  const seedLayout = () => {
    useConfigStore.setState({
      sections: [{ id: 'sec-a', name: 'Conductor Dev' }, { id: 'sec-b', name: 'Platform' }],
      groups: [{ id: 'g-core', name: 'Core', sectionId: 'sec-b' }, { id: 'g-web', name: 'Website' }, { id: 'g-dsl', name: 'Rune DSL' }],
      configs: [
        cfg('c1', { sectionId: 'sec-a' }), cfg('c2', { groupId: 'g-core' }), cfg('c3', { sectionId: 'sec-b' }),
        cfg('c4', { groupId: 'g-web' }), cfg('c5', { groupId: 'g-dsl', sessionType: 'ssh', sshConfig: { host: 'remote-host.example', username: 'dev', port: 22 } }), cfg('c6'),
      ],
    } as any)
    useSessionStore.setState({ sessions: [], activeSessionId: null })
  }
  const render = () => act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  beforeEach(() => { m = mount(); settings.sessionsPanelDefaultTab = 'saved'; seedLayout() })
  afterEach(() => { m.done(); delete settings.sidebarCompact })

  const rows = () => [...m.container.querySelectorAll('[data-testid="saved-list"] [data-testid="config-row"]')] as HTMLElement[]
  const insetOf = () => Object.fromEntries(rows().map((r) => [r.getAttribute('data-config-id'), insetsOf(r, 'saved-list')]))
  const NONE = { c1: [], c2: [], c3: [], c4: [], c5: [], c6: [] }

  it('a loose row of a section, a row of its group, a group outside any section and the Ungrouped tail: no row is stepped in, in any of the four places', () => {
    render()
    expect(rows().map((r) => r.getAttribute('data-config-id'))).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'])
    expect(insetOf()).toEqual(NONE)
    // The headings still nest as before: a section's group one step, the
    // section, a group outside it and the Ungrouped heading at the top.
    const nested = (head: Element) => { let n = 0; for (let e = head.parentElement; e && e.getAttribute('data-testid') !== 'saved-list'; e = e.parentElement) if (e.classList.contains('ml-2')) n++; return n }
    const heads = [...m.container.querySelectorAll('[data-testid="saved-list"] .grp-head')].map((h) => [h.querySelector('.grp-name')!.textContent, nested(h)])
    expect(heads).toEqual([['Conductor Dev', 0], ['Platform', 0], ['Core', 1], ['Website', 0], ['Rune DSL', 0], ['Ungrouped', 0]])
  })

  it('every row wears the same classes, wherever it is: a row\'s place is in no class of its own', () => {
    render()
    const classOf = (id: string) => m.container.querySelector(`[data-testid="saved-list"] [data-config-id="${id}"]`)!.className
    for (const id of ['c2', 'c3', 'c4', 'c5', 'c6']) expect(classOf(id), id).toBe(classOf('c1'))
  })

  it('the compact view draws the same list: no row is stepped in', () => {
    settings.sidebarCompact = true
    render()
    expect(m.container.querySelector('[data-testid="sidebar"]')!.getAttribute('data-density')).toBe('compact')
    expect(insetOf()).toEqual(NONE)
  })

  it('the check finds a step (its own mutant): the section\'s body, or a group\'s rows, stepped in again', () => {
    render()
    const bodies = [...m.container.querySelectorAll('[data-testid="saved-section-body"]')]
    expect(bodies).toHaveLength(2)
    for (const b of bodies) b.classList.add('ml-2')
    expect(insetOf()).toMatchObject({ c1: ['ml-2'], c2: ['ml-2'], c3: ['ml-2'], c4: [], c6: [] })
    for (const b of bodies) b.classList.remove('ml-2')
    rows().find((r) => r.getAttribute('data-config-id') === 'c4')!.parentElement!.classList.add('ml-3')
    expect(insetOf()).toMatchObject({ c4: ['ml-3'], c5: [] })
  })
})

// The same report, the stylesheet's half: every rule for a card (or a Saved
// row) in one of its states (lit, under the pointer, picked, the keys' ring,
// needs you, an alert, asleep, re-attaching, dimmed by the search, found)
// sets colour, its line and its surface, and nothing that moves or sizes the
// card or its content's start: no margin, padding, border width, width,
// position or transform; and no state rule sets any of those on the card's
// rows or its top line (the content's start) either.
describe('a card\'s states never move its box (owner report on 2.1.3-beta.33)', () => {
  /** The selectors of a sheet, each with its declared property names; the
   *  comments out, an at-rule's own line skipped, commas inside :is() and
   *  :not() kept with their selector. */
  const rules = (css: string): { selector: string; props: string[] }[] => {
    const out: { selector: string; props: string[] }[] = []
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const r of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const head = r[1].trim()
      if (head.startsWith('@') || /^(from|to|\d+%)/.test(head)) continue
      const props = r[2].split(';').map((d) => d.split(':')[0].trim().toLowerCase()).filter(Boolean)
      let depth = 0, start = 0
      for (let i = 0; i <= head.length; i++) {
        const ch = head[i]
        if (ch === '(') depth++
        else if (ch === ')') depth--
        else if ((ch === ',' && depth === 0) || i === head.length) { out.push({ selector: head.slice(start, i).trim(), props }); start = i + 1 }
      }
    }
    return out
  }
  /** The selector's last compound: the element it styles. */
  const subject = (selector: string): string => {
    let depth = 0, cut = 0
    for (let i = 0; i < selector.length; i++) {
      const ch = selector[i]
      if (ch === '(' || ch === '[') depth++
      else if (ch === ')' || ch === ']') depth--
      else if (depth === 0 && /[\s>+~]/.test(ch)) cut = i + 1
    }
    return selector.slice(cut)
  }
  const STATE = /\[aria-current|:hover|:focus|:active|\[data-(picked|attention|alert|asleep|state|link|dim|renaming|found|starting)|\.card-focus/
  const MOVES = /^(margin|padding|border$|border-(left|right|top|bottom)$|border(-(left|right|top|bottom|inline|block))?-width|border-(inline|block)(-start|-end)?$|width|min-width|max-width|height|min-height|max-height|inset|left|right|top|bottom|position|transform|translate|scale|rotate|zoom|display|float|box-sizing)/
  /** Each rule that styles a card, or a Saved row, in a state and sets
   *  something that moves it. */
  const moving = (css: string) => rules(css)
    .filter(({ selector }) => { const s = subject(selector); return (/\.(session-card|q2-row)\b/.test(s) && STATE.test(s)) || /^\.card-focus/.test(s) })
    .flatMap(({ selector, props }) => props.filter((p) => MOVES.test(p)).map((p) => `${selector} { ${p} }`))
  /** Each rule that styles the content of a card (its rows or its top line,
   *  where the content starts) or of a Saved row (its dot, where the content
   *  starts) with a state anywhere in its selector, and sets something that
   *  moves it: `.session-card[aria-current="true"] .cd-rows
   *  { padding-left: 4px }` moves the content start though the card stays, and
   *  so does `.q2-row:hover .sv-dot { margin-left: 2px }` for a Saved row. */
  const movingInside = (css: string) => rules(css)
    .filter(({ selector }) => /^\.(cd-rows|cd-top|sv-dot)\b/.test(subject(selector)) && STATE.test(selector))
    .flatMap(({ selector, props }) => props.filter((p) => MOVES.test(p)).map((p) => `${selector} { ${p} }`))

  it('the check finds a state rule that moves the card (its own mutant): a margin on the lit card, a padding under the pointer, a transform on the ring', () => {
    expect(moving('.session-card[aria-current="true"] { margin-left: -8px; background: red; }')).toEqual(['.session-card[aria-current="true"] { margin-left }'])
    expect(moving('.side .session-card:hover:not([aria-current="true"]) { padding: 7px 4px; }')).toEqual(['.side .session-card:hover:not([aria-current="true"]) { padding }'])
    expect(moving('.card-focus { transform: translateX(2px); outline-color: red; }')).toEqual(['.card-focus { transform }'])
    expect(moving('@media (x) {\n  .session-card[data-picked="true"] { border-width: 2px; }\n}')).toEqual(['.session-card[data-picked="true"] { border-width }'])
    // A rule for something inside the card, or one for every card, is not a
    // state's rule; colours are not moves.
    expect(moving('.session-card[aria-current="true"] .cd-name { font-weight: 700; } .side .session-card { padding: 4px; } .session-card[aria-current="true"] { border-color: red; box-shadow: none; }')).toEqual([])
    // A Saved row in a state is a card too: the pointer's, the keys', the found one's.
    expect(moving('.q2-row:is(:hover, :focus-visible) { margin-left: 4px; background: red; }')).toEqual(['.q2-row:is(:hover, :focus-visible) { margin-left }'])
    expect(moving('.q2-row[data-found] { width: 90%; }')).toEqual(['.q2-row[data-found] { width }'])
    expect(moving('.q2-row { margin-bottom: 4px; } .q2-row:hover { background-color: red; --name: blue; outline-offset: 2px; }')).toEqual([])
  })

  it('the check finds a state rule that moves the content inside the card (its own mutant): the rows or the top line, or a Saved row\'s dot, under a state', () => {
    expect(movingInside('.session-card[aria-current="true"] .cd-rows { padding-left: 4px; }')).toEqual(['.session-card[aria-current="true"] .cd-rows { padding-left }'])
    expect(movingInside('.side .session-card:hover .cd-top { margin-left: 2px; color: red; }')).toEqual(['.side .session-card:hover .cd-top { margin-left }'])
    expect(movingInside('.session-card[data-attention] .cd-rows { left: 3px; }')).toEqual(['.session-card[data-attention] .cd-rows { left }'])
    expect(movingInside('.cd-top:hover { transform: translateX(1px); }')).toEqual(['.cd-top:hover { transform }'])
    // A Saved row's dot is where its content starts: under the pointer, the
    // keys' ring, the picked row or the found one.
    expect(movingInside('.q2-row:hover .sv-dot { margin-left: 2px; background: red; }')).toEqual(['.q2-row:hover .sv-dot { margin-left }'])
    expect(movingInside('.q2-row:is(:hover, :focus-visible) .sv-dot { transform: translateX(1px); }')).toEqual(['.q2-row:is(:hover, :focus-visible) .sv-dot { transform }'])
    expect(movingInside('.q2-row[data-picked] .sv-dot { width: 9px; }')).toEqual(['.q2-row[data-picked] .sv-dot { width }'])
    expect(movingInside('.q2-row[data-found] .sv-dot { position: absolute; left: 1px; }')).toEqual(['.q2-row[data-found] .sv-dot { position }', '.q2-row[data-found] .sv-dot { left }'])
    expect(movingInside('.sv-dot:hover { padding-left: 1px; }')).toEqual(['.sv-dot:hover { padding-left }'])
    // The layout of the rows in the compact view or for a shell is no state;
    // a state's rule for the name inside is not a move of the content's start;
    // nor is the dot's own size, in the compact view, or a colour under a state.
    expect(movingInside('.side[data-density="compact"] .cd-rows { column-gap: 7px; } .session-card[data-kind="shell"] .cd-rows { grid-template-areas: "top top"; } .session-card[aria-current="true"] .cd-name { margin-left: 2px; }')).toEqual([])
    expect(movingInside('.side[data-density="compact"] .sv-dot { width: 6px; height: 6px; } .q2-row:hover .sv-dot { background: red; box-shadow: none; } .q2-row:hover .q2-name { margin-left: 2px; }')).toEqual([])
  })

  it('styles.css: no rule for a card\'s state sets a margin, a padding, a border width, a size, a position or a transform', () => {
    const states = rules(CSS).filter(({ selector }) => /\.(session-card|q2-row)\b/.test(subject(selector)) && STATE.test(subject(selector)))
    // The check reads the rules it means to: the lit card's, the pointer's, the picked one's.
    expect(states.some(({ selector }) => selector === '.session-card[aria-current="true"]')).toBe(true)
    expect(states.some(({ selector }) => selector.startsWith('.session-card:hover'))).toBe(true)
    expect(states.some(({ selector }) => selector === '.session-card[data-picked="true"]')).toBe(true)
    expect(moving(CSS)).toEqual([])
    // Nor on a Saved row: the pointer's and the keys' rule, the picked and the found ones.
    expect(states.some(({ selector }) => selector.startsWith('.q2-row:is(:hover'))).toBe(true)
    expect(states.some(({ selector }) => /^\.q2-row:is\(\[data-picked\]/.test(selector))).toBe(true)
  })

  it('styles.css: no state rule sets a margin, a padding, a position or a transform on the card\'s rows or its top line, or on a Saved row\'s dot', () => {
    // It reads the rules it means to: the card's rows and top line, and the Saved row's dot, are styled.
    expect(rules(CSS).some(({ selector }) => /^\.cd-rows\b/.test(subject(selector)))).toBe(true)
    expect(rules(CSS).some(({ selector }) => /^\.cd-top\b/.test(subject(selector)))).toBe(true)
    expect(rules(CSS).some(({ selector }) => /^\.sv-dot\b/.test(subject(selector)))).toBe(true)
    expect(movingInside(CSS)).toEqual([])
  })
})

// 2.1.3-beta.33's VM review of the candidate, finding 8, and the review of
// its fix: Saved and Running changed in one frame at full opacity (each panel
// is mounted only while it is chosen), where the compact view and the Accounts
// bar fade, and mockup v8 says "One fades out, then the other fades in". The
// view on show now fades out (data-swapping) while the switch already names
// the new one, then the other is mounted faded and comes up on the compact
// view's own fade; at once under reduced motion.
describe('Saved and Running change by a fade out, then a fade in (VM review, finding 8)', () => {
  let m: ReturnType<typeof mount>
  const realMatchMedia = window.matchMedia
  let reduced = false
  beforeEach(() => {
    m = mount()
    reduced = false
    ;(window as any).matchMedia = (q: string) => ({ matches: q.includes('reduce') ? reduced : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('c1')] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'c1')], activeSessionId: 's1' })
    act(() => m.root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  })
  afterEach(() => { vi.useRealTimers(); m.done(); (window as any).matchMedia = realMatchMedia })
  const tab = (name: 'saved' | 'running') => act(() => { (m.container.querySelector(`[data-testid="panel-tab-${name}"]`) as HTMLButtonElement).click() })
  const panel = (name: 'saved' | 'running') => m.container.querySelector(`[data-testid="${name}-tab"]`) as HTMLElement | null
  const selected = (name: 'saved' | 'running') => (m.container.querySelector(`[data-testid="panel-tab-${name}"]`) as HTMLElement).getAttribute('aria-selected')
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

  it('the view on show fades out first, with the switch already on the new one; then the other comes up from faded', () => {
    // This file's stored default is Saved: the first press changes to Running.
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
    tab('running')
    // Out: Saved is still drawn, faded; Running is not drawn yet; the switch has moved.
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(true)
    expect(panel('running')).toBeNull()
    expect(selected('running')).toBe('true')
    expect(selected('saved')).toBe('false')
    advance(DENSITY_SWAP_MS - 10)
    expect(panel('saved')).not.toBeNull()
    expect(panel('running')).toBeNull()
    advance(15)
    // In: Running is drawn faded, then comes up.
    expect(panel('saved')).toBeNull()
    expect(panel('running')!.hasAttribute('data-swapping')).toBe(true)
    advance(40)
    expect(panel('running')!.hasAttribute('data-swapping')).toBe(false)
    // And back the other way.
    tab('saved')
    expect(panel('running')!.hasAttribute('data-swapping')).toBe(true)
    expect(panel('saved')).toBeNull()
    advance(DENSITY_SWAP_MS + 5)
    expect(panel('running')).toBeNull()
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(true)
    advance(40)
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
    expect(CSS).toContain('.side :is(.side-top, .views, .dock) { transition: opacity var(--m) var(--m-ease); }')
    expect(CSS).toContain('.side .views[data-swapping] { opacity: 0; }')
  })

  it('the view on show comes back when it is pressed again mid-fade; the one that shows, or is asked for, is not faded', () => {
    tab('saved')
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
    tab('running')
    tab('running')
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(true)
    tab('saved')
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
    expect(selected('saved')).toBe('true')
    advance(DENSITY_SWAP_MS + 60)
    expect(panel('saved')).not.toBeNull()
    expect(panel('running')).toBeNull()
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
  })

  it('under reduced motion the change is at once, and so is a browser with no media query', () => {
    reduced = true
    tab('running')
    expect(panel('saved')).toBeNull()
    expect(panel('running')!.hasAttribute('data-swapping')).toBe(false)
    reduced = false
    ;(window as any).matchMedia = undefined
    tab('saved')
    expect(panel('running')).toBeNull()
    expect(panel('saved')!.hasAttribute('data-swapping')).toBe(false)
  })

  // The first CI run of the fade out (paste-e2e on macOS): the test pressed
  // Saved, opened New and clicked Config at once, and the menu was closed
  // under the click when the view finally changed, 170 ms after the press.
  it('the New menu opened just after a view was pressed stays open through the swap', () => {
    tab('running')
    act(() => { (m.container.querySelector('[data-testid="new-button"]') as HTMLButtonElement).click() })
    expect(m.container.querySelector('[data-testid="new-menu"]')).not.toBeNull()
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    expect(m.container.querySelector('[data-testid="new-menu"]')).not.toBeNull()
  })

  it('New, Section from Running puts the cursor in the section name once Saved has come up', () => {
    tab('running')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    act(() => { (m.container.querySelector('[data-testid="new-button"]') as HTMLButtonElement).click() })
    act(() => { (m.container.querySelector('[data-testid="new-menu-section"]') as HTMLButtonElement).click() })
    advance(DENSITY_SWAP_MS + 40)
    const input = m.container.querySelector('input[placeholder="Section name"]') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)
  })

  // The recheck of that round: the cursor goes to the section name when New,
  // Section ASKS for it, not whenever the input is drawn. It stays open, with
  // its text, while Running shows, and is drawn again with Saved.
  const sectionInput = () => m.container.querySelector('input[placeholder="Section name"]') as HTMLInputElement | null
  const typeInto = (input: HTMLInputElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  // As a person does: the menu item has the focus when it is pressed, and the
  // menu is gone, with it, after.
  const pressSection = () => {
    const newButton = m.container.querySelector('[data-testid="new-button"]') as HTMLButtonElement
    act(() => { newButton.focus(); newButton.click() })
    const item = m.container.querySelector('[data-testid="new-menu-section"]') as HTMLButtonElement
    act(() => { item.focus(); item.click() })
  }
  const arrow = (from: 'saved' | 'running', key: 'ArrowLeft' | 'ArrowRight') => act(() => {
    ;(m.container.querySelector(`[data-testid="panel-tab-${from}"]`) as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
  const tabButton = (name: 'saved' | 'running') => m.container.querySelector(`[data-testid="panel-tab-${name}"]`) as HTMLElement

  it('New, Section pressed again, with a name typed, puts the cursor back in the section name that is open', () => {
    pressSection()
    const input = sectionInput()!
    expect(document.activeElement).toBe(input)
    typeInto(input, 'Work')
    pressSection()
    // The same input, its text kept, and the cursor in it (the menu that held
    // the focus is gone).
    expect(sectionInput()).toBe(input)
    expect(input.value).toBe('Work')
    expect(document.activeElement).toBe(input)
  })

  it('back to Saved by ArrowLeft leaves the cursor on the tab, with a section name still open', () => {
    pressSection()
    typeInto(sectionInput()!, 'Work')
    arrow('saved', 'ArrowRight')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    expect(sectionInput()).toBeNull()
    arrow('running', 'ArrowLeft')
    expect(document.activeElement).toBe(tabButton('saved'))
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('saved')).not.toBeNull()
    // Drawn again, with its text, and the cursor still on the tab.
    expect(sectionInput()!.value).toBe('Work')
    expect(document.activeElement).toBe(tabButton('saved'))
  })

  it('a request for the cursor that Saved never came up for is dropped: Saved, reached later by arrow, keeps the cursor on its tab', () => {
    tab('running')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    pressSection()
    // Saved is on its way (its fade out has begun); Running is pressed back.
    tab('running')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    expect(panel('saved')).toBeNull()
    arrow('running', 'ArrowLeft')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('saved')).not.toBeNull()
    // The empty input the dropped request had opened went with it: it was
    // never focused, so its blur would never have closed it.
    expect(sectionInput()).toBeNull()
    expect(document.activeElement).toBe(tabButton('saved'))
  })

  it('a request that Saved never came up for does not close a section name that has text', () => {
    pressSection()
    typeInto(sectionInput()!, 'Work')
    tab('running')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('running')).not.toBeNull()
    pressSection()
    tab('running')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('saved')).toBeNull()
    arrow('running', 'ArrowLeft')
    advance(DENSITY_SWAP_MS + 40)
    expect(panel('saved')).not.toBeNull()
    expect(sectionInput()!.value).toBe('Work')
    expect(document.activeElement).toBe(tabButton('saved'))
  })
})
