// @vitest-environment jsdom
// 2.1.3-beta.33 lane SB: ONE small header for every group in the sidebar, in
// both views (the approved "Sidebar and title bar" mockup v8, canvas
// 5b62f2d2c19a90a247b94b0e, .grp-head). The owner's note of 2026-12-09: "the
// top section has s different font to the reduced ones they should all be
// slall - quick start should be as well". Every header draws the same parts,
// its name exactly as typed with no utility classes of its own (so nothing
// can force capitals or another size on one of them), and the stylesheet
// draws the one look: 10px on 16px, weight 500, no capitals, no wider
// letters. Each header's own actions are the ones v8 draws.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const updateSettings = vi.fn()
const SETTINGS: any = { settings: { quickStartCollapsed: false }, updateSettings }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(SETTINGS)
  useSettingsStore.getState = () => SETTINGS
  return { useSettingsStore }
})
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useLaunchConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useLaunchConfig')>()),
  useLaunchConfig: () => () => '',
}))

const { default: GroupHeader } = await import('../../../src/renderer/components/sidebar/GroupHeader')
const { default: SessionGroupHeader } = await import('../../../src/renderer/components/sidebar/SessionGroupHeader')
const { default: UngroupedConfigsHeader } = await import('../../../src/renderer/components/sidebar/UngroupedConfigsHeader')
const { default: UngroupedSessionsHeader } = await import('../../../src/renderer/components/sidebar/UngroupedSessionsHeader')
const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
/** The declarations of the stylesheet's own rule for exactly this selector. */
function ruleOf(selector: string): Record<string, string> {
  const at = CSS.indexOf(`\n${selector} {`)
  expect(at, selector).toBeGreaterThan(-1)
  const body = CSS.slice(CSS.indexOf('{', at) + 1, CSS.indexOf('}', at))
  return Object.fromEntries(body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':')
    return [d.slice(0, i).trim(), d.slice(i + 1).trim()]
  }))
}

const noop = () => {}
const group = { id: 'g', name: 'api Tools', collapsed: false } as any
const rename = { isRenaming: false, renameValue: '', renameRef: { current: null }, onRenameChange: noop, onRenameFinish: noop, onRenameCancel: noop, onToggleCollapse: noop, onStartRename: noop, onLaunchAll: noop, onDelete: noop }
const pin = (id: string, over: Record<string, unknown> = {}) => ({ id, label: id, workingDirectory: `/x/${id}`, color: '', sessionType: 'local', provider: 'claude', pinned: true, ...over })

describe('one group header in both views (mockup v8)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const cases = (): [string, React.ReactElement, string][] => [
    ['saved group', React.createElement(GroupHeader as any, { group, ...rename }), 'api Tools'],
    ['saved ungrouped', React.createElement(UngroupedConfigsHeader as any, { onToggleCollapse: noop }), 'Ungrouped'],
    ['running group', React.createElement(SessionGroupHeader as any, { name: 'api Tools', onToggleCollapse: noop, onCloseAll: noop }), 'api Tools'],
    ['running ungrouped', React.createElement(UngroupedSessionsHeader as any, { onToggleCollapse: noop, onCloseAll: noop }), 'Ungrouped'],
    ['quick start', React.createElement(QuickStartPanel as any, { configs: [pin('a')], running: new Map(), onLaunch: noop, onContextMenu: noop, onStartAll: noop }), 'Quick Start'],
  ]

  it('every header is one .grp-head with one .grp-name: the name as typed, and no class of its own', () => {
    for (const [what, el, name] of cases()) {
      act(() => root.render(el))
      const heads = container.querySelectorAll('.grp-head')
      expect(heads.length, what).toBe(1)
      const names = heads[0].querySelectorAll('.grp-name')
      expect(names.length, what).toBe(1)
      expect(names[0].textContent, what).toBe(name)
      // Only the stylesheet's look: no utility class can make one header
      // capitals, wider or another size than the rest.
      expect(names[0].getAttribute('class'), what).toBe('grp-name')
    }
  })

  it('the stylesheet draws the one look: 10px on 16px, weight 500, no capitals, no wider letters', () => {
    const r = ruleOf('.grp-name')
    expect(r['font-size']).toBe('10px')
    expect(r['line-height']).toBe('16px')
    expect(r['font-weight']).toBe('500')
    expect(r['text-transform']).toBe('none')
    expect(r['letter-spacing']).toBe('0')
    const h = ruleOf('.grp-head')
    expect(h['min-height']).toBe('24px')
    // Its actions come up under the pointer or the keys.
    expect(ruleOf('.grp-acts').opacity).toBe('0')
    expect(CSS).toContain('.grp-head:is(:hover, :focus-within) .grp-acts { opacity: 1; }')
  })

  it('each header has the actions v8 draws: Saved Start all and Delete, Running Close, both Ungrouped none', () => {
    const titles = () => [...container.querySelectorAll('.grp-act')].map((b) => b.getAttribute('title'))
    act(() => root.render(React.createElement(GroupHeader as any, { group, ...rename })))
    expect(titles()).toEqual(['Start all', 'Delete'])
    act(() => root.render(React.createElement(SessionGroupHeader as any, { name: 'x', onToggleCollapse: noop, onCloseAll: noop })))
    expect(titles()).toEqual(['Close'])
    act(() => root.render(React.createElement(UngroupedConfigsHeader as any, { onToggleCollapse: noop })))
    expect(titles()).toEqual([])
    expect(container.querySelector('.grp-head')!.hasAttribute('data-plain')).toBe(true)
    // Running's Ungrouped is the same plain header (v8 data-plain): no Close.
    act(() => root.render(React.createElement(UngroupedSessionsHeader as any, { onToggleCollapse: noop })))
    expect(titles()).toEqual([])
    expect(container.querySelector('.grp-head')!.hasAttribute('data-plain')).toBe(true)
    // Each has a name of its own for a query, not the groups'.
    expect(container.querySelector('[data-testid="group-header-name"]')).toBeNull()
    act(() => root.render(React.createElement(UngroupedConfigsHeader as any, { onToggleCollapse: noop })))
    expect(container.querySelector('[data-testid="group-header-name"]')).toBeNull()
  })

  it('an action does its job and says what it is to a reader', () => {
    const launch = vi.fn(); const del = vi.fn(); const close = vi.fn()
    act(() => root.render(React.createElement(GroupHeader as any, { group, ...rename, onLaunchAll: launch, onDelete: del })))
    act(() => (container.querySelector('[data-testid="group-header-start-all"]') as HTMLButtonElement).click())
    act(() => (container.querySelector('[data-testid="group-header-delete"]') as HTMLButtonElement).click())
    expect(launch).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledTimes(1)
    act(() => root.render(React.createElement(SessionGroupHeader as any, { name: 'x', onToggleCollapse: noop, onCloseAll: close })))
    const b = container.querySelector('[data-testid="group-header-close"]') as HTMLButtonElement
    expect(b.getAttribute('aria-label')).toBe('Close all sessions in group')
    act(() => b.click())
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('the fold turns: aria-expanded follows the list, and a press folds it', () => {
    const toggle = vi.fn()
    act(() => root.render(React.createElement(SessionGroupHeader as any, { name: 'x', collapsed: true, onToggleCollapse: toggle, onCloseAll: noop })))
    const tw = container.querySelector('.grp-tw') as HTMLButtonElement
    expect(tw.getAttribute('aria-expanded')).toBe('false')
    act(() => tw.click())
    expect(toggle).toHaveBeenCalledTimes(1)
  })
})

describe('Quick Start header (mockup v8 .q2-head)', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('Start all starts every pin that can start and is not running', () => {
    const startAll = vi.fn()
    act(() => root.render(React.createElement(QuickStartPanel as any, {
      configs: [pin('a'), pin('b'), pin('c')], running: new Map([['b', 1]]), onLaunch: noop, onContextMenu: noop, onStartAll: startAll,
    })))
    const go = container.querySelector('[data-testid="quick-start-start-all"]') as HTMLButtonElement
    expect(go.getAttribute('title')).toBe('Start all')
    act(() => go.click())
    expect(startAll).toHaveBeenCalledTimes(1)
    expect(startAll.mock.calls[0][0].map((c: any) => c.id)).toEqual(['a', 'c'])
  })

  it('while rows are ticked the header offers only to clear them; Start all steps away', () => {
    const clear = vi.fn(); const startAll = vi.fn()
    const props = { configs: [pin('a'), pin('b')], running: new Map(), onLaunch: noop, onContextMenu: noop, onStartAll: startAll, onClearPicks: clear, selectMode: true }
    act(() => root.render(React.createElement(QuickStartPanel as any, { ...props, selectedIds: new Set() })))
    expect(container.querySelector('[data-testid="quick-start-clear"]')).toBeNull()
    act(() => root.render(React.createElement(QuickStartPanel as any, { ...props, selectedIds: new Set(['a']) })))
    const go = container.querySelector('[data-testid="quick-start-start-all"]') as HTMLButtonElement
    expect(go.hasAttribute('data-gone')).toBe(true)
    act(() => go.click())
    expect(startAll).not.toHaveBeenCalled()
    act(() => (container.querySelector('[data-testid="quick-start-clear"]') as HTMLButtonElement).click())
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('Clear is not under the pointer\'s rule: it is the header\'s last part, after Start all, outside the hover-only actions (v8 .q2-clear order 3)', () => {
    const props = { configs: [pin('a'), pin('b')], running: new Map(), onLaunch: noop, onContextMenu: noop, onStartAll: noop, onClearPicks: noop, selectMode: true, selectedIds: new Set(['a']) }
    act(() => root.render(React.createElement(QuickStartPanel as any, props)))
    const head = container.querySelector('.q2-head') as HTMLElement
    const clear = container.querySelector('[data-testid="quick-start-clear"]') as HTMLElement
    expect(clear.parentElement).toBe(head)
    expect(clear.closest('.grp-acts')).toBeNull()
    expect(head.lastElementChild).toBe(clear)
    expect(head.querySelector('.grp-acts')!.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('right-click on the header: Start all (Compact view is the sidebar\'s own menu\'s); it is drawn on the page, and is refused while nothing can start', () => {
    const startAll = vi.fn()
    const props = { configs: [pin('a'), pin('b')], running: new Map([['b', 1]]), onLaunch: noop, onContextMenu: noop, onStartAll: startAll }
    act(() => root.render(React.createElement(QuickStartPanel as any, props)))
    const head = container.querySelector('.q2-head') as HTMLElement
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 })
    act(() => { head.dispatchEvent(ev) })
    expect(ev.defaultPrevented).toBe(true)
    const menu = document.querySelector('[data-testid="head-menu"]') as HTMLElement
    expect(menu.parentElement).toBe(document.body)
    expect([...menu.querySelectorAll('[role^="menuitem"]')].map((b) => b.textContent)).toEqual(['Start all'])
    act(() => { (document.querySelector('[data-testid="quick-start-menu-start-all"]') as HTMLElement).click() })
    expect(startAll.mock.calls[0][0].map((c: any) => c.id)).toEqual(['a'])
    expect(document.querySelector('[data-testid="head-menu"]')).toBeNull()
    // Everything running: drawn, and does nothing.
    act(() => root.render(React.createElement(QuickStartPanel as any, { ...props, running: new Map([['a', 1], ['b', 1]]) })))
    act(() => { container.querySelector('.q2-head')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    const item = document.querySelector('[data-testid="quick-start-menu-start-all"]') as HTMLElement
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.querySelector('[data-testid="quick-start-menu-start-all-why"]')?.textContent).toBe('Nothing to start')
    startAll.mockClear()
    act(() => { item.click() })
    expect(startAll).not.toHaveBeenCalled()
  })

  it('the search dims a Quick Start row that does not match, and none that does (it dims, never hides)', () => {
    act(() => root.render(React.createElement(QuickStartPanel as any, {
      configs: [pin('alpha'), pin('beta')], running: new Map(), onLaunch: noop, onContextMenu: noop, dim: (name: string) => name !== 'alpha',
    })))
    const rows = [...container.querySelectorAll('[data-testid="quick-start-item"]')]
    expect(rows.map((r) => r.hasAttribute('data-dim'))).toEqual([false, true])
  })

  it('carries no Select of its own: the one Select is the control row\'s', () => {
    act(() => root.render(React.createElement(QuickStartPanel as any, { configs: [pin('a')], running: new Map(), onLaunch: noop, onContextMenu: noop })))
    expect(container.querySelector('[data-testid="quick-start-select-toggle"]')).toBeNull()
  })
})

// The drawing points right. It points down while its list is open and right when it is folded, in all three places that
// fold a list: a group's heading (Ungrouped's too), Quick Start's and Left running's.
describe('the fold arrow beside a heading (styles.css)', () => {
  const turns = CSS.split('\n').filter((line) => /grp-tw[^{]* svg[^{]*\{[^}]*transform:/.test(line))
  const selectors = (line: string): string[] => line.slice(0, line.indexOf('{')).split(',').map((s) => s.trim())
  const turn = (line: string): string => /(?:^|[{;]) *transform: ([^;}]+)/.exec(line)![1].trim()

  it('points down while open and is not turned when folded, the three places in one rule', () => {
    expect(turns).toHaveLength(2)
    const [open, folded] = turns
    expect(selectors(open)).toEqual(['.grp-tw svg'])
    expect(turn(open)).toBe('rotate(90deg)')
    expect(selectors(folded)).toEqual([
      '.grp-tw[aria-expanded="false"] svg',
      '.q2-fold[aria-expanded="false"] .grp-tw svg',
      '.lr-fold[aria-expanded="false"] .grp-tw svg',
    ])
    expect(turn(folded)).toBe('none')
  })
})
