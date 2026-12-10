// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings: any = { configPanelPinned: false, theme: 'dark', keyboardShortcuts: undefined, sessionsPanelDefaultTab: undefined }
const SETTINGS_STATE: any = { settings, updateSettings: () => {}, isLoaded: false }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(SETTINGS_STATE)
  useSettingsStore.getState = () => SETTINGS_STATE
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const STATE = { sessions: [], activeSessionId: null, setActiveSession: () => {}, removeSession: () => {}, addSession: () => {}, updateSession: () => {} }
  const useSessionStore: any = (sel?: any) => (sel ? sel(STATE) : STATE)
  useSessionStore.getState = () => STATE
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/configStore', () => {
  const STATE: any = { configs: [], groups: [], sections: [] }
  ;['addConfig','updateConfig','removeConfig','addGroup','renameGroup','removeGroup','toggleGroupCollapsed','moveConfigToGroup','addSection','renameSection','removeSection','toggleSectionCollapsed','moveGroupToSection','moveConfigToSection','togglePinned','duplicateConfig','reorderConfigs'].forEach(k => STATE[k] = () => {})
  const useConfigStore: any = (sel?: any) => (sel ? sel(STATE) : STATE)
  useConfigStore.getState = () => STATE
  return { useConfigStore }
})
vi.mock('../../../src/renderer/stores/insightsStore', () => ({ useInsightsStore: (sel: any) => sel({ status: null, statusMessage: null }) }))
vi.mock('../../../src/renderer/stores/cloudAgentStore', () => ({ useCloudAgentStore: (sel: any) => sel({ agents: [] }) }))
vi.mock('../../../src/renderer/stores/conductorMcpStore', () => ({ useConductorMcpStore: (sel: any) => sel({ browserRunning: false, serverRunning: true }) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => {
  // getState included: Sidebar's document-level keydown handler (Ctrl+T
  // suppression during onboarding) reads it, and the menu-dismissal test
  // dispatches real keydowns at the document.
  const STATE = { meta: { hasCreatedFirstConfig: true, firstRunCardDismissed: true }, update: () => {} }
  const useAppMetaStore: any = (sel: any) => sel(STATE)
  useAppMetaStore.getState = () => STATE
  return { useAppMetaStore }
})
;(globalThis as any).window.electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') } }
// The New menu's Config action opens the real dialog — heavy and store-hungry;
// the menu's own behaviour is what's under test.
vi.mock('../../../src/renderer/components/SessionDialog', () => ({ default: () => React.createElement('div', { 'data-testid': 'session-dialog' }) }))

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')

describe('Sidebar panel tabs (two-mode left panel)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    SETTINGS_STATE.isLoaded = false
    SETTINGS_STATE.settings.sessionsPanelDefaultTab = undefined
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = () =>
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))

  const tabs = () => ({
    saved: container.querySelector('[data-testid="panel-tab-saved"]') as HTMLButtonElement | null,
    running: container.querySelector('[data-testid="panel-tab-running"]') as HTMLButtonElement | null,
  })

  it('exposes Saved and Running as accessible tabs, Running selected by default (plan Q1)', () => {
    render()
    const { saved, running } = tabs()
    expect(saved).toBeTruthy()
    expect(running).toBeTruthy()
    expect(saved!.getAttribute('role')).toBe('tab')
    expect(running!.getAttribute('role')).toBe('tab')
    expect(running!.getAttribute('aria-selected')).toBe('true')
    expect(saved!.getAttribute('aria-selected')).toBe('false')
    // Running tab body is on screen; the Saved launcher is not.
    expect(container.querySelector('[data-testid="running-tab"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="saved-tab"]')).toBeNull()
  })

  it('clicking Saved switches mode: the launcher (search + New) replaces the session list', () => {
    render()
    act(() => { tabs().saved!.click() })
    expect(tabs().saved!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('[data-testid="saved-tab"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="running-tab"]')).toBeNull()
    // One central + New button (#483): the two creations live in its menu.
    const newButton = container.querySelector('[data-testid="new-button"]')
    expect(newButton).toBeTruthy()
    expect(newButton!.textContent).toMatch(/new/i)
    expect(container.querySelector('[data-testid="new-menu"]')).toBeNull()
    // The old fly-out disclosure stays gone — the only expander is the New menu button.
    const disclosures = Array.from(container.querySelectorAll('button')).filter(b => b.getAttribute('aria-expanded') !== null)
    expect(disclosures).toEqual([newButton])
  })

  it('the New menu offers Config and Section, and each option does its job (#483)', async () => {
    render()
    act(() => { tabs().saved!.click() })
    const newButton = () => container.querySelector('[data-testid="new-button"]') as HTMLButtonElement

    act(() => { newButton().click() })
    expect(newButton().getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-testid="new-menu-config"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="new-menu-section"]')).toBeTruthy()

    // Section: menu closes, the inline section-name input appears and takes
    // focus (the focus hop rides a setTimeout(0) — flush it before asserting).
    act(() => { (container.querySelector('[data-testid="new-menu-section"]') as HTMLButtonElement).click() })
    expect(container.querySelector('[data-testid="new-menu"]')).toBeNull()
    const sectionInput = container.querySelector('input[placeholder="Section name"]')
    expect(sectionInput).toBeTruthy()
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(document.activeElement).toBe(sectionInput)

    // Config: menu closes, the New Config dialog opens.
    act(() => { newButton().click() })
    act(() => { (container.querySelector('[data-testid="new-menu-config"]') as HTMLButtonElement).click() })
    expect(container.querySelector('[data-testid="new-menu"]')).toBeNull()
    expect(container.querySelector('[data-testid="session-dialog"]')).toBeTruthy()
  })

  it('the New menu dismisses on outside mousedown, Escape, and tab switch (#483)', () => {
    render()
    act(() => { tabs().saved!.click() })
    const newButton = () => container.querySelector('[data-testid="new-button"]') as HTMLButtonElement
    const menu = () => container.querySelector('[data-testid="new-menu"]')

    // Outside mousedown (useClickOutside listens on mousedown, not click).
    act(() => { newButton().click() })
    expect(menu()).toBeTruthy()
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(menu()).toBeNull()

    // Escape.
    act(() => { newButton().click() })
    expect(menu()).toBeTruthy()
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(menu()).toBeNull()

    // Leaving the Saved body (keyboard-only path — no mousedown fires): the
    // state must not latch and resurface the menu unrequested on return.
    act(() => { newButton().click() })
    expect(menu()).toBeTruthy()
    act(() => { tabs().running!.click() })
    act(() => { tabs().saved!.click() })
    expect(menu()).toBeNull()
    expect(newButton().getAttribute('aria-expanded')).toBe('false')

    // Same latch via the other keyboard-only unmount: collapsing to the rail.
    act(() => { newButton().click() })
    expect(menu()).toBeTruthy()
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {}, collapsed: true } as any)))
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
    expect(menu()).toBeNull()
  })

  it('clicking Running returns to the session list', () => {
    render()
    act(() => { tabs().saved!.click() })
    act(() => { tabs().running!.click() })
    expect(tabs().running!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('[data-testid="running-tab"]')).toBeTruthy()
    expect(container.querySelector('[data-testid="saved-tab"]')).toBeNull()
  })

  it("adopts a stored 'saved' default once settings hydrate", () => {
    render()
    expect(tabs().running!.getAttribute('aria-selected')).toBe('true')
    SETTINGS_STATE.isLoaded = true
    SETTINGS_STATE.settings.sessionsPanelDefaultTab = 'saved'
    render() // hydration re-render — the adoption effect fires
    expect(tabs().saved!.getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('[data-testid="saved-tab"]')).toBeTruthy()
  })

  it('never stomps a tab the user clicked before hydration', () => {
    render()
    act(() => { tabs().saved!.click() }) // user chooses Saved pre-hydration
    SETTINGS_STATE.isLoaded = true
    SETTINGS_STATE.settings.sessionsPanelDefaultTab = 'running'
    render() // hydration arrives with a 'running' default
    expect(tabs().saved!.getAttribute('aria-selected')).toBe('true')
  })

  it('junk stored value resolves to Running — even after a valid default applied', () => {
    // Start from an ADOPTED 'saved' state so this proves the resolver path in
    // the effect, not just the useState seed (which is already 'running').
    SETTINGS_STATE.isLoaded = true
    SETTINGS_STATE.settings.sessionsPanelDefaultTab = 'saved'
    render()
    expect(tabs().saved!.getAttribute('aria-selected')).toBe('true')
    SETTINGS_STATE.settings.sessionsPanelDefaultTab = 'cards'
    render() // stored value changes to junk → effect re-fires → resolver default
    expect(tabs().running!.getAttribute('aria-selected')).toBe('true')
  })

  it('the tour anchor [data-tour="new-config"] resolves while the DEFAULT (Running) tab is active', () => {
    render()
    // GuidedTour.available() silently skips a step whose selector misses; the
    // anchor therefore lives on the always-mounted Saved tab button.
    const anchor = container.querySelector('[data-tour="new-config"]')
    expect(anchor).toBeTruthy()
    expect(anchor).toBe(tabs().saved)
  })

  // aicc_planning #315: at UI scale 1.3 and the 200px sidebar floor the two
  // tabs' content was wider than the row, so "Running" ran past the sidebar
  // edge and its count badge was hidden. jsdom has no layout, so this pins the
  // classes that make the row shrink instead (the VM measured the result, see
  // the PR): a tab may shrink below its content, the label truncates, the
  // count never shrinks, and the icon drops out below a REM-sized width of
  // the row (rem, so the threshold moves with the UI scale).
  it('the tabs shrink and truncate their label instead of overflowing; the count stays (#315)', () => {
    render()
    const row = container.querySelector('[role="tablist"][aria-label="Sessions panel"]') as HTMLElement
    expect(row.className.split(/\s+/)).toContain('@container/panel-tabs')
    for (const id of ['saved', 'running'] as const) {
      const tab = tabs()[id]!
      const cls = tab.className.split(/\s+/)
      expect(cls, `${id} tab`).toContain('min-w-0')
      const label = tab.querySelector(`[data-testid="panel-tab-${id}-label"]`) as HTMLElement
      expect(label, `${id} label span`).toBeTruthy()
      expect(label.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
      expect(label.textContent).toBe(id === 'saved' ? 'Saved' : 'Running')
      // A truncated label still shows its whole name on hover.
      expect(label.getAttribute('title'), `${id} label title`).toBe(label.textContent)
      const count = tab.querySelector(`[data-testid="panel-tab-${id}-count"]`) as HTMLElement
      expect(count, `${id} count badge`).toBeTruthy()
      expect(count.className.split(/\s+/)).toContain('shrink-0')
      const icon = tab.querySelector('svg') as SVGElement
      const iconCls = (icon.getAttribute('class') ?? '').split(/\s+/)
      expect(iconCls).toEqual(expect.arrayContaining(['t-ico', 'shrink-0']))
      expect(cls).toContain('t-seg')
    }
  })

  // planning #567: the icon drops out, and the tab's padding and gaps
  // tighten, below a rem width of the row, by the stylesheet's own rule (its
  // .t-seg and .t-ico are outside any cascade layer and won over the utility
  // classes that did it before: in the build, "Running" was cut beside its
  // icon at a 229px sidebar). The width is the v7 tab's, worked out from the
  // stylesheet: a view's padding, icon and gap, "Running" (2.99rem, measured
  // on the test VM), the gap to its count and a two-digit count, in the
  // track's content box (its border and padding sit outside the container, as
  // the Accounts page v1 draws the track).
  it('the icon gives way below the width the switch needs, by the stylesheet\'s own rule (#315, planning #567)', () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const path = require('node:path') as typeof import('node:path')
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
    const m = /\n@container panel-tabs \(width < (\d+(?:\.\d+)?)rem\) \{\n([\s\S]*?)\n\}/.exec(css)
    expect(m, 'a rem-width rule on the switch').not.toBeNull()
    const [, rem, body] = m!
    expect(body).toContain('.t-seg .t-ico { display: none; }')
    expect(body).toContain('.t-seg { gap: 4px; padding: 0 3px; }')
    expect(body).toContain('.t-l { gap: 4px; }')
    const decl = (sel: string, prop: string): number => {
      const at = css.indexOf(`\n${sel} {`)
      const block = css.slice(at, css.indexOf('}', at))
      const v = new RegExp(`[;{ ]${prop}: ([^;]+);`).exec(block)?.[1] ?? ''
      return Number(/(\d+(?:\.\d+)?)px\s*$/.exec(v)?.[1] ?? NaN)
    }
    const padding = 2 * decl('.t-seg', 'padding')
    const icon = decl('.t-seg .t-ico', 'width')
    const gap = decl('.t-seg', 'gap')
    const toCount = decl('.t-l', 'gap')
    // The count is plain text (the page draws it so): no pill, no padding.
    expect(Number.isNaN(decl('.t-n', 'padding'))).toBe(true)
    const twoDigits = 12
    const word = 2.99 * 16
    for (const v of [padding, icon, gap, toCount, twoDigits]) expect(Number.isFinite(v), String(v)).toBe(true)
    const need = 2 * (padding + icon + gap + word + toCount + twoDigits) + decl('.t-switch', 'gap')
    expect(Number(rem) * 16, `the row needs ${need.toFixed(1)}px for icon, word and count`).toBeGreaterThanOrEqual(need)
    // No utility class narrows the tab any more: it would lose to the sheet.
    render()
    for (const id of ['saved', 'running'] as const) {
      expect(tabs()[id]!.outerHTML).not.toMatch(/@max-\[[^\]]+\]\/panel-tabs:/)
    }
  })
})

describe('Sidebar width (#461)', () => {
  let container: HTMLDivElement; let root: Root
  const updateSettingsSpy = vi.fn()
  beforeEach(() => {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
    SETTINGS_STATE.isLoaded = true
    SETTINGS_STATE.updateSettings = updateSettingsSpy
    updateSettingsSpy.mockClear()
    delete SETTINGS_STATE.settings.sidebarWidth
  })
  afterEach(() => {
    act(() => root.unmount()); container.remove()
    delete SETTINGS_STATE.settings.sidebarWidth
    SETTINGS_STATE.isLoaded = false
    SETTINGS_STATE.updateSettings = () => {}
  })

  const render = () =>
    act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))
  const aside = () => container.querySelector('aside') as HTMLElement
  const handle = () => container.querySelector('[data-testid="sidebar-resize-handle"]') as HTMLElement

  const drag = (from: number, to: number) => {
    act(() => { handle().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: from })) })
    // TWO moves, so a write leaked into onMove shows up as two calls — the
    // one-write-per-drag assertion must be able to tell release from frame.
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: Math.round((from + to) / 2) })) })
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: to })) })
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})) })
  }

  it('defaults to the built-in width and carries the resize handle', () => {
    render()
    expect(aside().style.width).toBe('256px')
    expect(handle()).toBeTruthy()
  })

  it('adopts a stored width once settings are loaded', () => {
    SETTINGS_STATE.settings.sidebarWidth = 320
    render()
    expect(aside().style.width).toBe('320px')
  })

  it('clamps a hand-edited stored width — a bad value cannot wedge the panel', () => {
    SETTINGS_STATE.settings.sidebarWidth = 99999
    render()
    expect(aside().style.width).toBe('420px')
    act(() => root.unmount())
    root = createRoot(container)
    SETTINGS_STATE.settings.sidebarWidth = 3
    render()
    expect(aside().style.width).toBe('200px')
  })

  it('a drag resizes live, writes settings ONCE on release, and clamps', () => {
    render()
    drag(256, 316)
    expect(aside().style.width).toBe('316px')
    expect(updateSettingsSpy).toHaveBeenCalledTimes(1)
    expect(updateSettingsSpy).toHaveBeenCalledWith({ sidebarWidth: 316 })
    // A second drag past the max clamps and still writes once.
    updateSettingsSpy.mockClear()
    drag(316, 2000)
    expect(aside().style.width).toBe('420px')
    expect(updateSettingsSpy).toHaveBeenCalledTimes(1)
    expect(updateSettingsSpy).toHaveBeenCalledWith({ sidebarWidth: 420 })
  })

  it('a bare click on the handle writes nothing', () => {
    render()
    drag(256, 256)
    expect(updateSettingsSpy).not.toHaveBeenCalled()
    expect(aside().style.width).toBe('256px')
  })

  it('a later settings hydrate does not stomp a width the user dragged', () => {
    render()
    drag(256, 300)
    expect(aside().style.width).toBe('300px')
    SETTINGS_STATE.settings.sidebarWidth = 250
    render()
    expect(aside().style.width).toBe('300px')
  })

  it('double-click on the handle resets to the default and persists the reset', () => {
    SETTINGS_STATE.settings.sidebarWidth = 380
    render()
    expect(aside().style.width).toBe('380px')
    act(() => { handle().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    expect(aside().style.width).toBe('256px')
    // Loose-equality trap: toHaveBeenCalledWith({sidebarWidth: undefined})
    // also matches {}. Assert the key is genuinely present-and-undefined.
    const resetArg = updateSettingsSpy.mock.calls.at(-1)![0] as Record<string, unknown>
    expect(Object.hasOwn(resetArg, 'sidebarWidth')).toBe(true)
    expect(resetArg.sidebarWidth).toBeUndefined()
  })
})

// planning #567 (lane L16), as the approved sidebar mockup v7 draws the top:
// Saved and Running as one switch, the view showing raised and each with its
// count; Saved's own bar under it (the search, + New, Select), every control
// the same height and radius; no "Active Sessions" label above the list
// (Services v3 a3: "I dont thik we need the 'ACTIVE SESIONS' header ot the
// 'QUICK START' HEADER labels"); and every group and section header's name at
// 10px on 16px (Accounts+Machines v3 a3: "reduce the group header fgont size
// to be the sane as quick start").
describe('the sidebar top, as mockup v7 draws it (planning #567)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const fs = require('node:fs') as typeof import('node:fs')
  const path = require('node:path') as typeof import('node:path')
  const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
  const rule = (sel: string): string => {
    const at = CSS.indexOf(`\n${sel} {`)
    if (at < 0) throw new Error(`no rule "${sel}"`)
    return CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
  }
  const render = () => act(() => root.render(React.createElement(Sidebar, { currentView: 'sessions', onViewChange: () => {} } as any)))

  it('one switch of two segments, each its icon, name and count, drawn by the stylesheet alone', () => {
    render()
    const row = container.querySelector('[role="tablist"][aria-label="Sessions panel"]') as HTMLElement
    expect(row.classList.contains('t-switch')).toBe(true)
    // Its own class name: the onboarding shell has a .top of its own, and a
    // bare .top rule here would reach it (review NIT 10).
    expect(row.parentElement!.className).toBe('side-top')
    expect(rule('.side-top')).toContain('padding: 8px 8px 7px')
    expect(CSS).not.toMatch(/(^|[\s,}])\.top\s*[{,]/m)
    for (const id of ['saved', 'running']) {
      const seg = container.querySelector(`[data-testid="panel-tab-${id}"]`) as HTMLElement
      expect(seg.classList.contains('t-seg')).toBe(true)
      // No palette or per-state classes: aria-selected is what raises it.
      expect(seg.className).not.toMatch(/\bbg-|\bborder-surface|\btext-(text|overlay|blue)/)
      expect((container.querySelector(`[data-testid="panel-tab-${id}-count"]`) as HTMLElement).classList.contains('t-n')).toBe(true)
    }
    // One sunken track of 2px padding, the view showing raised in it, as the
    // Accounts page v1 (the latest approved surface that draws the sidebar)
    // draws its .t-switch and .t-seg.
    for (const d of ['padding: 2px', 'gap: 2px', 'height: var(--ctl-h)', 'border: 1px solid var(--ctl-line)', 'border-radius: var(--ctl-r)', 'background-color: var(--surface-sunken)']) expect(rule('.t-switch')).toContain(d)
    expect(rule('.t-seg')).toContain('border-radius: 5px')
    expect(rule('.t-seg')).not.toContain('height:')
    const raised = rule('.t-seg[aria-selected="true"]')
    expect(raised).toContain('background-color: var(--surface-raised)')
    expect(raised).toContain('box-shadow: inset 0 0 0 1px var(--ctl-line), var(--highlight-inset)')
    expect(raised).not.toContain('border-color')
    expect(rule('.t-seg[aria-selected="true"] .t-ico')).toContain('color: var(--accent)')
    expect(rule('.t-n')).not.toContain('background-color')
    expect(container.querySelector('.pdiv')).not.toBeNull()
  })

  // 2.1.3-beta.33 lane SB (mockup v8): the control row is the same in both
  // views, under the switch: the search, + New and Select.
  it('the control row in both views: the search, + New and Select, each a control of one height and radius', () => {
    render()
    for (const view of ['saved', 'running']) {
      act(() => { (container.querySelector(`[data-testid="panel-tab-${view}"]`) as HTMLElement).click() })
      const bar = container.querySelector('.side-top .t-bar') as HTMLElement
      const [search, , newBox, select] = [...bar.children] as HTMLElement[]
      expect(search.tagName, view).toBe('LABEL')
      expect(search.className, view).toBe('t-search')
      const input = search.querySelector('input') as HTMLInputElement
      expect(input.placeholder).toBe('Search')
      expect(input.getAttribute('aria-label')).toBe('Search')
      const newButton = newBox.querySelector('[data-testid="new-button"]') as HTMLElement
      expect(newButton.className.split(' ')).toEqual(expect.arrayContaining(['t-btn', 't-btn--new']))
      expect(newButton.textContent).toBe('New')
      expect(select.getAttribute('data-testid')).toBe('config-select-toggle')
      expect(select.className.split(' ')).toEqual(expect.arrayContaining(['t-btn', 't-btn--select']))
    }
    const shared = rule('.t-search, .t-btn')
    expect(shared).toContain('height: var(--ctl-h)')
    expect(shared).toContain('border-radius: var(--ctl-r)')
    // The track is the same height and radius.
    expect(rule('.t-switch')).toContain('height: var(--ctl-h)')
    expect(rule('.t-switch')).toContain('border-radius: var(--ctl-r)')
    expect(CSS).toMatch(/--ctl-h: 28px;/)
    expect(CSS).toMatch(/--ctl-r: 8px;/)
  })

  it('no label above the running list: it starts directly, and the selection bar shows only while several are selected', () => {
    render()
    const running = container.querySelector('[data-testid="running-tab"]') as HTMLElement
    expect(running.textContent).not.toContain('Active Sessions')
    expect(container.querySelector('[data-testid="session-selection-bar"]')).toBeNull()
  })
})

describe('group and section header names: 10px on 16px, as Quick Start\'s (planning #567)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })
  const noop = () => {}

  it('each of the four headers, running and saved', async () => {
    const { default: SessionGroupHeader } = await import('../../../src/renderer/components/sidebar/SessionGroupHeader')
    const { default: SessionSectionHeader } = await import('../../../src/renderer/components/sidebar/SessionSectionHeader')
    const { default: GroupHeader } = await import('../../../src/renderer/components/sidebar/GroupHeader')
    const { default: SectionHeader } = await import('../../../src/renderer/components/sidebar/SectionHeader')
    const section = { id: 'sec', name: 'Work', collapsed: false, order: 0 } as any
    const group = { id: 'g', name: 'Api', collapsed: false, order: 0 } as any
    const rename = { isRenaming: false, renameValue: '', renameRef: { current: null }, onRenameChange: noop, onRenameFinish: noop, onRenameCancel: noop, onToggleCollapse: noop, onStartRename: noop, onLaunchAll: noop, onDelete: noop }
    const cases: [string, React.ReactElement][] = [
      ['running group', React.createElement(SessionGroupHeader as any, { name: 'Api', onToggleCollapse: noop, onCloseAll: noop })],
      ['running section', React.createElement(SessionSectionHeader as any, { section, onToggleCollapse: noop, onCloseAll: noop })],
      ['saved group', React.createElement(GroupHeader as any, { group, ...rename, onContextMenu: noop })],
      ['saved section', React.createElement(SectionHeader as any, { section, ...rename })],
    ]
    for (const [what, el] of cases) {
      act(() => root.render(el))
      const name = container.querySelector('.grp-name') as HTMLElement
      expect(name, what).not.toBeNull()
      // 2.1.3-beta.33 lane SB (mockup v8 .grp-head): the one header's name
      // carries no utility of its own; the stylesheet's .grp-name draws it at
      // 10px on 16px (sidebar-v8-headers.test.tsx reads that rule).
      expect(name.getAttribute('class'), what).toBe('grp-name')
    }
  })
})
