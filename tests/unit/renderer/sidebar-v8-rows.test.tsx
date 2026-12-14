// @vitest-environment jsdom
// 2.1.3-beta.33 lane SB: a saved entry as a one-line session card, the same
// drawing in Saved and in Quick Start, as the approved "Sidebar and title bar"
// mockup v8 draws it (canvas 5b62f2d2c19a90a247b94b0e, .q2-row). From the
// left its colour, its harness, its name; at the right the machine's name
// where it is not this computer, then one pill (ui/Cap.tsx): how it connects
// and how many are running. The row is the button; its other actions are
// behind More and on right-click, where the menu starts with what a click
// does: Start, or Open and Start another, then Select. And the order in which
// the panel's parts give way as it narrows from 420px to 200px.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined, sessionsPanelDefaultTab: 'saved' }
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
const { default: ConfigRow } = await import('../../../src/renderer/components/sidebar/ConfigRow')
const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')
const { PERSISTENT_TITLE } = await import('../../../src/renderer/components/sidebar/Badges')
const { runningCountLabel } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any
const ssh = (id: string, extra: Record<string, unknown> = {}) =>
  cfg(id, { sessionType: 'ssh', sshConfig: { host: 'build-box', username: 'u', remotePath: '~', ...extra } })
const sess = (id: string, configId: string) =>
  ({ id, configId, label: configId, workingDirectory: 'C:\\w', model: 'x', color: '#fff', status: 'idle', createdAt: 1, sessionType: 'local' }) as any

/** The row's parts, left to right, by their class. */
const anatomy = (row: Element) => [...row.children].map((c) => c.className.split(' ')[0])
const endParts = (row: Element) => [...row.querySelector('.q2-end')!.children].map((c) => c.className.split(' ')[0])

describe('one drawing for one entry, in Saved and in Quick Start', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const noop = () => {}

  it('the same parts in the same order: colour, harness, name, then More, the machine and the one pill', () => {
    const c = ssh('a', { pinned: true })
    act(() => root.render(React.createElement(ConfigRow as any, { config: c, onLaunch: noop, onContextMenu: noop, runningCount: 2 })))
    const saved = container.querySelector('[data-testid="config-row"]')!
    const savedParts = [anatomy(saved), endParts(saved)]
    act(() => root.render(React.createElement(QuickStartPanel as any, { configs: [{ ...c, pinned: true }], running: new Map([['a', 2]]), onLaunch: noop, onContextMenu: noop })))
    const quick = container.querySelector('[data-testid="quick-start-item"]')!
    // The line under the row is for a session on its way (the starting row).
    expect(savedParts).toEqual([['sv-dot', 'q2-lead', 'q2-name', 'q2-end', 'q2-line'], ['q2-more', 'q2-mach', 'q2-pill']])
    expect([anatomy(quick), endParts(quick)]).toEqual(savedParts)
  })

  it('a remote row names its machine; a local one names none and has no pill until it runs', () => {
    act(() => root.render(React.createElement(ConfigRow as any, { config: ssh('a'), onLaunch: noop, onContextMenu: noop })))
    expect(container.querySelector('[data-testid="config-row-machine"]')!.textContent).toBe('build-box')
    act(() => root.render(React.createElement(ConfigRow as any, { config: cfg('b'), onLaunch: noop, onContextMenu: noop })))
    expect(container.querySelector('[data-testid="config-row-machine"]')).toBeNull()
    expect(container.querySelector('.q2-pill')).toBeNull()
    act(() => root.render(React.createElement(ConfigRow as any, { config: cfg('b'), onLaunch: noop, onContextMenu: noop, runningCount: 1 })))
    expect(container.querySelector('.q2-pill [data-testid="config-row-running-count"]')!.textContent).toBe('1')
  })

  it('the pill is one joined group (ui/Cap.tsx): how it connects, then how many run; its title names what keeps an SSH Persistent row', () => {
    act(() => root.render(React.createElement(ConfigRow as any, { config: ssh('a'), onLaunch: noop, onContextMenu: noop, runningCount: 3 })))
    const cap = container.querySelector('.q2-pill > .cap') as HTMLElement
    expect(cap.getAttribute('role')).toBe('group')
    expect(cap.getAttribute('data-testid')).toBe('ssh-persistent-badge')
    expect(Object.values(PERSISTENT_TITLE)).toContain(cap.title)
    expect(cap.getAttribute('aria-label')).toBe(`${cap.title}, ${runningCountLabel(3)}`)
    expect([...cap.children].map((c) => c.className.split(' ')[0])).toEqual(['cap-logo', 'q2-n'])
    expect((cap.firstElementChild as HTMLElement).getAttribute('data-conn')).toBe('pssh')
    act(() => root.render(React.createElement(ConfigRow as any, { config: ssh('b', { detachable: false }), onLaunch: noop, onContextMenu: noop })))
    expect(container.querySelector('.q2-pill > .cap')!.getAttribute('data-testid')).toBe('ssh-badge')
    expect(container.querySelector('.cap-logo')!.getAttribute('data-conn')).toBe('ssh')
  })

  it('a reason\'s last words are outside the part that gives way as the row narrows: Claude Code off keeps off', () => {
    settings.claudeEnabled = false
    try {
      act(() => root.render(React.createElement(ConfigRow as any, { config: cfg('a'), onLaunch: noop, onContextMenu: noop })))
      const why = container.querySelector('[data-testid="config-row-provider-off"]') as HTMLElement
      expect(why.textContent).toBe('Claude Code off')
      expect(why.querySelector('.q2-why-w')!.textContent).toBe('Claude Code ')
      expect([...why.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent)).toEqual(['off'])
    } finally { delete settings.claudeEnabled }
  })

  it('the row is the button for the keys too: Enter and Space start it; a key on More is More\'s', () => {
    const onLaunch = vi.fn(); const onContextMenu = vi.fn()
    act(() => root.render(React.createElement(ConfigRow as any, { config: cfg('a'), onLaunch, onContextMenu })))
    const row = container.querySelector('[data-testid="config-row"]') as HTMLElement
    expect(row.tabIndex).toBe(0)
    for (const key of ['Enter', ' ']) act(() => { row.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
    expect(onLaunch).toHaveBeenCalledTimes(2)
    const more = container.querySelector('[data-testid="config-row-more"]') as HTMLElement
    act(() => { more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(onLaunch).toHaveBeenCalledTimes(2)
  })
})

describe('the row\'s menu starts with what a click does (mockup v8)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    useSessionStore.setState({ sessions: [], activeSessionId: null })
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const render = () => {
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
  }
  const more = (id: string) => act(() => { (container.querySelector(`[data-config-id="${id}"] [data-testid="config-row-more"]`) as HTMLElement).click() })
  // The menu is drawn on the page itself (the one menu part); a refusal's why line is not an item.
  const items = () => [...document.querySelectorAll('[role^="menuitem"][data-testid^="ctx-"]')].map((b) => b.getAttribute('data-testid'))

  it('a ready Saved row: Start, then Pin, Edit, Duplicate, Delete; Select is Quick Start\'s and the control row\'s', () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a')] } as any)
    render()
    more('a')
    expect(items()).toEqual(['ctx-start', 'ctx-pin', 'ctx-edit', 'ctx-duplicate', 'ctx-delete'])
  })

  it('a running one-at-a-time row: Open and Start another; Start another raises the Multi Spawn prompt, it does not start', () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a')] } as any)
    useSessionStore.setState({ sessions: [sess('s1', 'a')], activeSessionId: 's1' })
    render()
    more('a')
    expect(items().slice(0, 3)).toEqual(['ctx-open', 'ctx-start-another', 'ctx-pin'])
    const before = useSessionStore.getState().sessions.length
    act(() => { (document.querySelector('[data-testid="ctx-start-another"]') as HTMLElement).click() })
    expect(container.querySelector('[data-testid="multi-spawn-popover"]')).not.toBeNull()
    expect(useSessionStore.getState().sessions.length).toBe(before)
  })

  it('on a Quick Start row, Select turns Select on and ticks the row', () => {
    useConfigStore.setState({ groups: [], sections: [], configs: [cfg('a', { pinned: true }), cfg('b', { pinned: true })] } as any)
    render()
    act(() => { (container.querySelector('[data-testid="panel-tab-running"]') as HTMLButtonElement).click() })
    act(() => { (container.querySelector('[data-config-id="b"] [data-testid="quick-start-more"]') as HTMLElement).click() })
    act(() => { (document.querySelector('[data-testid="ctx-select"]') as HTMLElement).click() })
    const sel = container.querySelector('[data-testid="config-select-toggle"]') as HTMLElement
    expect(sel.getAttribute('aria-pressed')).toBe('true')
    expect(sel.getAttribute('data-n')).toBe('1')
    expect(container.querySelector('[data-config-id="b"]')!.hasAttribute('data-picked')).toBe(true)
  })
})

describe('the order the panel gives way as it narrows, 420px to 200px (mockup v8)', () => {
  /** Each container query's threshold for a container name, in the order they apply as the width falls. */
  const thresholds = (name: string) => [...CSS.matchAll(new RegExp(`@container ${name} \\(width < (\\d+)px\\) \\{([^@]*?)\\n\\}`, 'g'))]
    .map((m) => ({ px: Number(m[1]), body: m[2] }))
    .sort((a, b) => b.px - a.px)

  it('a row: the name takes the ellipsis first; a reason keeps its last words (300px); SSH Persistent drops its word (236px); then plain SSH, a running row\'s connection and an off or failed row\'s pill go (180px); the machine\'s name is last', () => {
    const name = CSS.slice(CSS.indexOf('\n.q2-name {'), CSS.indexOf('}', CSS.indexOf('\n.q2-name {')))
    expect(name).toContain('flex: 0 10000000 auto')
    expect(name).toContain('text-overflow: ellipsis')
    const mach = CSS.slice(CSS.indexOf('\n.q2-mach {'), CSS.indexOf('}', CSS.indexOf('\n.q2-mach {')))
    expect(mach).toContain('flex: 0 1 auto')
    const steps = thresholds('q2row')
    expect(steps.map((s) => s.px)).toEqual([300, 236, 180])
    expect(steps[0].body).toContain('.q2-why .q2-why-w { display: none; }')
    expect(steps[1].body).toContain('.q2-pill .cap-logo[data-conn="pssh"] .conn-w { display: none; }')
    expect(steps[1].body).not.toContain('data-conn="ssh"')
    expect(steps[2].body).toContain('.q2-pill .cap-logo[data-conn="ssh"] { display: none; }')
    expect(steps[2].body).toContain('.q2-row[data-state="running"] .q2-pill .cap-logo { display: none; }')
    // v8: a row whose start failed has no pill at the narrowest, as an off one has none (its chip is left).
    expect(steps[2].body).toContain('.q2-row:is([data-conn="ssh"], [data-off], [data-state="failed"]):not([data-state="running"]) .q2-pill { display: none; }')
    for (const s of steps) expect(s.body, `${s.px}px`).not.toContain('q2-mach')
  })

  it('at the panel\'s narrowest (its views under 232px) a row closes up, so the machine\'s name keeps its room', () => {
    const views = thresholds('views')
    expect(views.map((s) => s.px)).toEqual([232])
    expect(views[0].body).toContain('.q2-row { padding: 0 8px; gap: 5px; }')
    expect(views[0].body).toContain('.q2-name { min-width: 38px; }')
    expect(CSS).toContain('\n.views { container: views / inline-size; }')
  })

  it('the control row: with the search there and under 300px, New and Select give way to their icons; with no search New keeps its word at every width (v8: the padding closes up under 196px, the word stays); the switch\'s icons go under 12rem', () => {
    const top = thresholds('topbar')
    expect(top.map((s) => s.px)).toEqual([300, 196])
    expect(top[0].body).toContain('.side[data-search] .t-bar :is(.t-new-w, .t-btn--select:not([data-n]) .t-sel-w) { max-width: 0;')
    expect(top[1].body).toContain('.t-bar .t-btn--new { padding: 0 6px; }')
    expect(top[1].body).not.toContain('.t-new-w')
    expect(top[1].body).not.toContain('max-width')
    expect(CSS).toContain('@container panel-tabs (width < 12rem) {')
  })

  it('the foot: a tip is never cut, three lines under 250px, four and no bulb under 200px', () => {
    const dock = thresholds('dock')
    expect(dock.map((s) => s.px)).toEqual([250, 200])
    expect(dock[0].body).toContain('-webkit-line-clamp: 3;')
    expect(dock[1].body).toContain('-webkit-line-clamp: 4;')
    expect(dock[1].body).toContain('.tip-ico { display: none; }')
  })

  it('the compact card: its bar\'s track shortens (244px), then goes and keeps its figure (188px)', () => {
    const at244 = CSS.indexOf('@container card (width < 244px) {')
    const at188 = CSS.indexOf('@container card (width < 188px) {')
    expect(at244).toBeGreaterThan(-1)
    expect(at188).toBeGreaterThan(at244)
    expect(CSS.slice(at244, CSS.indexOf('\n}', at244))).toContain('.side[data-density="compact"] .cd-track { width: 34px; }')
    expect(CSS.slice(at188, CSS.indexOf('\n}', at188))).toContain('.side[data-density="compact"] .cd-track { display: none; }')
  })

  it('the panel itself is dragged between 200px and 420px', async () => {
    const { SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX } = await import('../../../src/renderer/components/sidebar/sessionsPanelState')
    expect([SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX]).toEqual([200, 420])
  })
})

// Review finding 23: the session card's pill named the raw alias it was
// started with ("fable") until the first status line tick. It names the model
// as the status strip does, from the first draw.
describe('the session card names its model from the first draw (finding 23)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const props = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const draw = async (over: Record<string, unknown>) => {
    const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
    act(() => root.render(React.createElement(SessionRow as any, { session: { ...sess('s1', 'a'), provider: 'claude', ...over }, ...props })))
    const pill = container.querySelector('[data-testid="harness-pill"]') as HTMLElement
    return { pill, model: container.querySelector('[data-testid="harness-model"]')?.textContent ?? null }
  }

  it('an alias reads as the registry names it, not as typed', async () => {
    const { model, pill } = await draw({ model: 'fable', modelName: undefined })
    expect(model).toBe('Fable 5.2')
    expect(pill.getAttribute('aria-label') ?? pill.getAttribute('title') ?? '').not.toMatch(/\bfable\b/)
  })

  // CXF38 (2.1.3-beta.38): the other harness's model is named from the registry
  // too, by the rule the strip's Model pill reads (shared/model-registry.ts);
  // a name no registry row is is drawn as it came, and Claude's own model
  // field is not that harness's.
  it('the other harness\'s model is named from the registry by its own rule; a name the registry lacks is drawn as it came', async () => {
    const { PROVIDER_IDS } = await import('../../../src/shared/providers/ids')
    const other = PROVIDER_IDS.find((id) => id !== 'claude')!
    expect((await draw({ provider: other, model: 'opus', modelName: 'gpt-5.5-mini' })).model).toBe('gpt-5.5-mini')
    expect((await draw({ provider: other, model: 'opus', modelName: 'gpt-6.3-astra' })).model).toBe('GPT-6.3-Astra')
    expect((await draw({ provider: other, model: 'opus', modelName: undefined })).model).toBeNull()
  })

  it('the status line\'s own name passes through; "default" names no model and the pill is the logo alone', async () => {
    expect((await draw({ model: 'fable', modelName: 'Opus 4.8' })).model).toBe('Opus 4.8')
    const bare = await draw({ model: 'default', modelName: undefined })
    expect(bare.model).toBeNull()
    expect(bare.pill.hasAttribute('data-bare')).toBe(true)
  })
})
