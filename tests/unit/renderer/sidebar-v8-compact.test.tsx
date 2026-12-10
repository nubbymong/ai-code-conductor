// @vitest-environment jsdom
// 2.1.3-beta.33 lane SB: the sidebar's compact view, as the approved "Sidebar
// and title bar" mockup v8 draws it (canvas 5b62f2d2c19a90a247b94b0e). One
// persisted setting, `sidebarCompact`, turned on and off from two places:
// the sidebar's right-click menu ("Compact view", ticked: the last item of a
// row's, a card's and a group's menu, and the only item of the empty space's
// and the icon rail's), and Settings ("Compact sidebar", a switch). The panel
// fades, changes scale, and fades back; at once under reduced motion.
import React, { useRef } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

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
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill: () => {} } }

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { default: ConfigContextMenu } = await import('../../../src/renderer/components/sidebar/ConfigContextMenu')
const { default: GroupContextMenu } = await import('../../../src/renderer/components/sidebar/GroupContextMenu')
const { default: DockRowMenu } = await import('../../../src/renderer/components/sidebar/DockRowMenu')
const { Toggle } = await import('../../../src/renderer/components/SettingsPage')
const { DENSITY_SWAP_MS } = await import('../../../src/renderer/components/sidebar/CompactView')
const { useHarnessFit } = await import('../../../src/renderer/components/sidebar/Badges')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')

const ROOT = path.resolve(__dirname, '../../..')
const CSS = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
const SETTINGS_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/components/SettingsPage.tsx'), 'utf8').replace(/\r\n/g, '\n')
const cfg = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, label: `cfg ${id}`, workingDirectory: 'C:\\w', color: '#fff', sessionType: 'local', provider: 'claude', ...extra }) as any

let reduced = false
const realMatchMedia = window.matchMedia
function setCompact(on: boolean | undefined) {
  useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, sidebarCompact: on } }))
}
/** What was last written to disk for the settings file. */
const lastSavedSettings = () => {
  const calls = saveConfigNow.mock.calls.filter((c: any[]) => c[0] === 'settings')
  return calls.length ? (calls[calls.length - 1] as any[])[1] : undefined
}

describe('the compact view (mockup v8)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    vi.useFakeTimers()
    reduced = false
    ;(window as any).matchMedia = (q: string) => ({ matches: q.includes('reduce') ? reduced : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    saveConfigNow.mockClear()
    // A running app has its settings: a change after that fades (before them, a saved one arrives at once).
    useSettingsStore.setState({ isLoaded: true } as any)
    setCompact(undefined)
    useSessionStore.setState({ sessions: [], activeSessionId: null })
    useConfigStore.setState({ groups: [{ id: 'g', name: 'Home' }], sections: [], configs: [cfg('a', { groupId: 'g' }), cfg('b')] } as any)
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    ;(window as any).matchMedia = realMatchMedia
    vi.useRealTimers()
  })
  const side = () => container.querySelector('[data-testid="sidebar"]') as HTMLElement
  const item = () => document.querySelector('[data-testid="menu-compact-view"]') as HTMLButtonElement
  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const rightClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 30 })) })

  it('the empty space has a menu of Compact view alone; a tick switches it on, persisted, and the menu closes', () => {
    render()
    expect(side().getAttribute('data-density')).toBe('normal')
    rightClick(container.querySelector('[data-testid="running-list"]')!)
    const menu = document.querySelector('[data-testid="sidebar-menu"]') as HTMLElement
    expect(menu).not.toBeNull()
    expect([...menu.querySelectorAll('[role^="menuitem"]')].map((b) => b.textContent)).toEqual(['Compact view'])
    expect(item().getAttribute('role')).toBe('menuitemcheckbox')
    expect(item().getAttribute('aria-checked')).toBe('false')
    act(() => item().click())
    expect(useSettingsStore.getState().settings.sidebarCompact).toBe(true)
    expect(lastSavedSettings()).toMatchObject({ sidebarCompact: true })
    expect(document.querySelector('[data-testid="sidebar-menu"]')).toBeNull()
  })

  it('the panel fades out, changes scale, and fades back', () => {
    render()
    act(() => setCompact(true))
    expect(side().hasAttribute('data-swapping')).toBe(true)
    expect(side().getAttribute('data-density')).toBe('normal')
    act(() => { vi.advanceTimersByTime(DENSITY_SWAP_MS) })
    expect(side().hasAttribute('data-swapping')).toBe(false)
    expect(side().getAttribute('data-density')).toBe('compact')
    expect(CSS).toContain('.side[data-swapping] :is(.side-top, .views, .dock) { opacity: 0; }')
  })

  it('under reduced motion the scale changes at once, with no fade', () => {
    reduced = true
    render()
    act(() => setCompact(true))
    expect(side().hasAttribute('data-swapping')).toBe(false)
    expect(side().getAttribute('data-density')).toBe('compact')
  })

  it('opens in the scale it was left in, with no fade', () => {
    setCompact(true)
    render()
    expect(side().getAttribute('data-density')).toBe('compact')
    expect(side().hasAttribute('data-swapping')).toBe(false)
  })

  it('the icon rail has the same menu', () => {
    useSettingsStore.setState((s: any) => ({ settings: { ...s.settings, sidebarCollapsed: true } }))
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {}, collapsed: true } as any)))
    rightClick(side())
    expect(document.querySelector('[data-testid="sidebar-menu"]')).not.toBeNull()
    act(() => item().click())
    expect(useSettingsStore.getState().settings.sidebarCompact).toBe(true)
  })

  it('a row keeps its own menu: right-click on a saved row opens the config menu, ending in Compact view, ticked while on', () => {
    setCompact(true)
    render()
    act(() => { (container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement).click() })
    // Saved comes in after Running has faded out (the VM review, finding 8).
    act(() => { vi.advanceTimersByTime(DENSITY_SWAP_MS + 40) })
    rightClick(container.querySelector('[data-config-id="b"]')!)
    expect(document.querySelector('[data-testid="sidebar-menu"]')).toBeNull()
    expect(document.querySelector('[data-testid="ctx-edit"]')).not.toBeNull()
    expect(item().getAttribute('aria-checked')).toBe('true')
    act(() => item().click())
    expect(useSettingsStore.getState().settings.sidebarCompact).toBe(false)
    expect(lastSavedSettings()).toMatchObject({ sidebarCompact: false })
  })
})

describe('Compact view is the last item of every sidebar menu', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); setCompact(undefined) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const last = () => { const items = [...container.querySelectorAll('button')]; return items[items.length - 1] }
  const noop = () => {}

  it('a config row\'s, a group\'s and a foot card\'s', () => {
    act(() => root.render(React.createElement(ConfigContextMenu as any, { x: 0, y: 0, groups: [], sections: [], onMoveToGroup: noop, onCreateGroup: noop, onMoveToSection: noop, onCreateSection: noop, onEdit: noop, onDelete: noop, onPin: noop, onDuplicate: noop, onClose: noop })))
    expect(last().textContent).toBe('Compact view')
    act(() => root.render(React.createElement(GroupContextMenu as any, { x: 0, y: 0, sections: [], onMoveToSection: noop, onCreateSection: noop, onClose: noop })))
    expect(last().textContent).toBe('Compact view')
    act(() => root.render(React.createElement(DockRowMenu as any, { x: 0, y: 0, label: 'Tips', onHide: noop, onClose: noop })))
    expect(last().textContent).toBe('Compact view')
  })

  it('the session card\'s menu ends with it (source: SessionContextMenu.tsx)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/renderer/components/sidebar/SessionContextMenu.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/Close session\n {6}<\/button>\n {6}<CompactViewItem onDone=\{onDismiss\} separated \/>\n {4}<\/div>\n {2}\)\n\}/)
  })
})

describe('Settings: "Compact sidebar", a switch on the same one setting', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('the switch says its state to a reader', () => {
    const flip = vi.fn()
    act(() => root.render(React.createElement(Toggle, { on: true, onClick: flip, label: 'Compact sidebar', asSwitch: true, testId: 'settings-compact-sidebar' })))
    const b = container.querySelector('[data-testid="settings-compact-sidebar"]') as HTMLButtonElement
    expect(b.getAttribute('role')).toBe('switch')
    expect(b.getAttribute('aria-checked')).toBe('true')
    expect(b.hasAttribute('aria-pressed')).toBe(false)
    expect(b.getAttribute('aria-label')).toBe('Compact sidebar')
    act(() => b.click())
    expect(flip).toHaveBeenCalledTimes(1)
  })

  it('the Settings field writes sidebarCompact, the same setting the menu flips', () => {
    const at = SETTINGS_SRC.indexOf('<Field label="Compact sidebar">')
    expect(at).toBeGreaterThan(-1)
    const field = SETTINGS_SRC.slice(at, SETTINGS_SRC.indexOf('</Field>', at))
    expect(field).toContain('on={settings.sidebarCompact === true}')
    expect(field).toContain('onClick={() => save({ sidebarCompact: settings.sidebarCompact !== true })}')
    expect(field).toContain('asSwitch')
  })
})

// Every part of the panel has its compact size, as v8's compact strip draws
// it: the control row, a group's header, the session card, a saved row and
// the foot cards, each tighter and its words a step smaller.
describe('every sidebar part has its compact layout (mockup v8)', () => {
  const rule = (sel: string) => {
    const at = CSS.indexOf(`\n${sel} {`)
    expect(at, `no "${sel}" rule`).toBeGreaterThan(-1)
    return CSS.slice(at, CSS.indexOf('}', at))
  }
  const C = '.side[data-density="compact"]'

  it('the control row and a group\'s header', () => {
    expect(rule(C)).toContain('--ctl-h: 24px')
    expect(rule(`${C} .side-top`)).toContain('padding: 6px 8px')
    expect(rule(`${C} .grp-head`)).toContain('min-height: 18px')
  })

  it('a saved row: 24px against 32px, its name at 12px against 13px', () => {
    expect(rule('.q2-row')).toContain('height: 32px')
    expect(rule(`${C} .q2-row`)).toContain('height: 24px')
    expect(rule(`${C} .q2-name`)).toContain('font-size: 12px')
  })

  it('the session card', () => {
    expect(rule(`${C} .session-card`)).toContain('padding: 4px 8px 4px 9px')
    expect(rule(`${C} .cd-name`)).toContain('font-size: 12px')
  })

  // 2.1.3-beta.33's VM review of the candidate, finding 9: at the default
  // 256px panel a compact card (218px) still showed the whole model name
  // ("Fable 5.1"); v8 swaps to the short name under 244px of card. The
  // model's tail goes as the harness pill's own m1 fit takes it.
  it('under 244px of card, the model\'s name shortens to its first word, as the pill\'s m1 fit does', () => {
    const at = CSS.indexOf('@container card (width < 244px) {')
    expect(at).toBeGreaterThan(-1)
    const block = CSS.slice(at, CSS.indexOf('\n}', at))
    expect(block).toContain(`${C} .hp-tail { grid-template-columns: 0fr; opacity: 0; }`)
    expect(CSS).toContain('.hp:is([data-fit="m1"], [data-fit="logo"], [data-bare]) .hp-tail { grid-template-columns: 0fr; opacity: 0; }')
  })

  it('the foot cards: Ask and the tip', () => {
    expect(rule('.fcard')).toContain('padding: 7px 10px')
    expect(rule(`${C} .fcard`)).toContain('padding: 3px 8px 3px 9px')
    expect(rule(`${C} .dock`)).toContain('padding: 6px 8px')
    expect(rule(`${C} .ask-t`)).toContain('font-size: 12px')
    expect(rule(`${C} .tip-t`)).toContain('font-size: 10.5px')
  })
})

// The review of the fix for finding 9: the compact rule hides the model's tail
// under 244px of card, but the pill was still measured with it, so a narrow
// compact card gave up the effort to make room for words that are not drawn
// ("Fable" alone, where "Fable MAX" fits). The stylesheet says the tail is
// gone (a custom property on the pill, set by the same container query) and
// the measure reads it.
describe('a narrow compact card measures its pill without the tail it hides', () => {
  let container: HTMLDivElement; let root: Root
  const realRO = (globalThis as any).ResizeObserver
  const sw = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
  const cw = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
  beforeEach(() => {
    ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return Number((this as HTMLElement).dataset.w ?? 0) } })
    Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get() { return Number((this as HTMLElement).dataset.cw ?? 0) } })
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    ;(globalThis as any).ResizeObserver = realRO
    if (sw) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', sw); else delete (HTMLElement.prototype as any).scrollWidth
    if (cw) Object.defineProperty(Element.prototype, 'clientWidth', cw); else delete (Element.prototype as any).clientWidth
  })
  /** A row of 100px; "Fable" (25) and its tail "5.1" (35), and an effort word (20). */
  function Pill({ tailGone }: { tailGone: boolean }) {
    const rowRef = useRef<HTMLSpanElement>(null)
    const pillRef = useRef<HTMLSpanElement>(null)
    const { fit } = useHarnessFit(rowRef, pillRef, { selector: '.acct', extra: 0 }, [tailGone])
    return (
      <span ref={rowRef} data-cw="100">
        <span ref={pillRef} className="hp" data-testid="pill" data-fit={fit} style={tailGone ? ({ ['--hp-tail-gone' as string]: '1' } as React.CSSProperties) : undefined}>
          <span className="hp-short" data-w="25" />
          <span className="hp-tail"><span data-w="35" /></span>
          <span className="hp-eg"><span className="hp-ew" data-w="20" /></span>
        </span>
      </span>
    )
  }
  const fitOf = () => (container.querySelector('[data-testid="pill"]') as HTMLElement).getAttribute('data-fit')

  it('with its tail drawn it gives up the effort; with its tail hidden it keeps it, as the room allows', () => {
    act(() => root.render(<Pill tailGone={false} />))
    expect(fitOf()).toBe('e0')
    act(() => root.render(<Pill tailGone={true} />))
    expect(fitOf()).toBe('full')
  })

  it('the stylesheet says the tail is gone in the same container query that hides it', () => {
    const C = '.side[data-density="compact"]'
    const at = CSS.indexOf('@container card (width < 244px) {')
    const block = CSS.slice(at, CSS.indexOf('\n}', at))
    expect(block).toContain(`${C} .hp { --hp-tail-gone: 1; }`)
    expect(block).toContain(`${C} .hp-tail { grid-template-columns: 0fr; opacity: 0; }`)
  })
})
