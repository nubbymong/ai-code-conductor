// @vitest-environment jsdom
/**
 * Allow Multi Spawn (phase 4) — the SURFACES.
 *
 * The rule itself is pinned in multi-spawn-rule.test.ts. What is pinned here is
 * that every launch surface actually SHOWS it: a refused launch must never be a
 * dead button. Each surface either offers the ×N control (Multi Spawn on), or
 * a blocked control that raises the popover and offers the way out.
 *
 * Both surfaces import the REAL rule (only `useLaunchConfig` itself is stubbed,
 * to keep the session store out), so flipping the rule fails these too.
 */
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const SETTINGS: any = { settings: { codexEnabled: true, quickStartCollapsed: false }, updateSettings: vi.fn() }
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

const { default: ConfigRow } = await import('../../../src/renderer/components/sidebar/ConfigRow')
const { default: QuickStartPanel } = await import('../../../src/renderer/components/sidebar/QuickStartPanel')
const { configsToEnableMultiSpawn } = await import('../../../src/renderer/utils/multiSpawn')
const { alreadyRunningLaunchCopy, cannotSelectCopy, flattenPopoverCopy } =
  await import('../../../src/renderer/hooks/useLaunchConfig')

const cfg = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  label: 'Pi-Miner',
  workingDirectory: '/x',
  color: '',
  sessionType: 'local',
  provider: 'claude',
  pinned: true,
  ...over,
}) as any

describe('ConfigRow — the launch affordance under the rule', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const renderRow = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(ConfigRow, {
      config: cfg(), onLaunch: () => {}, onEdit: () => {}, onDelete: () => {}, onContextMenu: () => {}, ...props,
    } as any)))

  const q = (sel: string) => container.querySelector(sel) as HTMLElement | null

  // 2.1.3-beta.33 lane SB (mockup v8): the row is the button. A row that
  // runs opens its session on a click and carries no start control at all,
  // live or refused (review finding 10: no dead start control, no refusal
  // tooltip on a running one-at-a-time row); starting another is the menu's
  // Start another, which raises the popover (multi-spawn-sidebar.test.tsx).
  it('idle + one-at-a-time: the row starts it, no ×N, no blocked control', () => {
    const onLaunch = vi.fn()
    renderRow({ runningCount: 0, onLaunch })
    expect(q('[data-testid="config-row-launch-blocked"]')).toBeNull()
    expect(q('[data-testid="config-row-multi-spawn"]')).toBeNull()
    const row = q('[data-testid="config-row"]')!
    expect(row.title).toBe('Start Pi-Miner')
    act(() => { row.click() })
    expect(onLaunch).toHaveBeenCalledTimes(1)
  })

  it('running + one-at-a-time: no start control and no refusal on the row; a click opens its session', () => {
    const onLaunch = vi.fn(); const onOpenSession = vi.fn(); const onBlockedLaunch = vi.fn()
    renderRow({ runningCount: 1, onLaunch, onOpenSession, onBlockedLaunch })
    expect(q('[data-testid="config-row-launch-blocked"]')).toBeNull()
    expect(Array.from(container.querySelectorAll('button')).map((b) => b.title)).toEqual(['More'])
    const refusal = flattenPopoverCopy(alreadyRunningLaunchCopy('Pi-Miner'))
    expect(Array.from(container.querySelectorAll('[title]')).map((e) => e.getAttribute('title'))).not.toContain(refusal)
    const row = q('[data-testid="config-row"]')!
    expect(row.title).toBe('Open Pi-Miner')
    act(() => { row.click() })
    act(() => { row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    expect(onOpenSession).toHaveBeenCalledTimes(1)
    expect(onLaunch).not.toHaveBeenCalled()
    expect(onBlockedLaunch).not.toHaveBeenCalled()
  })

  it('running + Multi Spawn: the ×N chip steps aside while it runs; a click opens its session', () => {
    const onOpenSession = vi.fn(); const onLaunchMany = vi.fn()
    renderRow({ config: cfg({ allowMultiSpawn: true }), runningCount: 2, onOpenSession, onLaunchMany })
    expect(q('[data-testid="config-row-multi-spawn"]')).toBeNull()
    act(() => { q('[data-testid="config-row"]')!.click() })
    expect(onOpenSession).toHaveBeenCalledTimes(1)
    expect(onLaunchMany).not.toHaveBeenCalled()
  })

  it('the ×N chip shows the stored count and steps + persists it; the row starts THAT many', () => {
    const onLaunchMany = vi.fn(); const onSpawnCountChange = vi.fn(); const onLaunch = vi.fn()
    renderRow({ config: cfg({ allowMultiSpawn: true, multiSpawnCount: 4 }), onLaunchMany, onSpawnCountChange, onLaunch })
    expect(q('[data-testid="config-row-multi-spawn-count"]')!.textContent!.trim()).toBe('4')
    act(() => { q('[data-testid="config-row-multi-spawn"]')!.click() })
    expect(onSpawnCountChange).toHaveBeenCalledWith(5)
    expect(onLaunchMany).not.toHaveBeenCalled()
    act(() => { q('[data-testid="config-row"]')!.click() })
    expect(onLaunchMany).toHaveBeenCalledWith(4)
    expect(onLaunch).not.toHaveBeenCalled()
  })

  it('a Multi Spawn config with no stored count shows the default 2', () => {
    renderRow({ config: cfg({ allowMultiSpawn: true }) })
    expect(q('[data-testid="config-row-multi-spawn-count"]')!.textContent!.trim()).toBe('2')
  })
})

describe('ConfigRow — select mode', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const renderRow = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(ConfigRow, {
      config: cfg(), onLaunch: () => {}, onEdit: () => {}, onDelete: () => {}, onContextMenu: () => {}, selectMode: true, ...props,
    } as any)))

  const q = (sel: string) => container.querySelector(sel) as HTMLElement | null

  it('off by default — no tick box until select mode is on', () => {
    act(() => root.render(React.createElement(ConfigRow, {
      config: cfg(), onLaunch: () => {}, onEdit: () => {}, onDelete: () => {}, onContextMenu: () => {},
    } as any)))
    expect(q('[data-testid="config-row-select-checkbox"]')).toBeNull()
    expect(q('[data-testid="config-row-select-lock"]')).toBeNull()
  })

  it('a NOT-running one-at-a-time config IS selectable — the rule keys on running state', () => {
    const onToggleSelected = vi.fn()
    renderRow({ runningCount: 0, onToggleSelected })
    const box = q('[data-testid="config-row-select-checkbox"]')!
    expect(box).toBeTruthy()
    expect(q('[data-testid="config-row-select-lock"]')).toBeNull()
    act(() => { box.click() })
    expect(onToggleSelected).toHaveBeenCalledTimes(1)
  })

  it('a RUNNING one-at-a-time config gets a LOCK in the tick box\'s place, and the name dims', () => {
    renderRow({ runningCount: 1 })
    expect(q('[data-testid="config-row-select-checkbox"]')).toBeNull()
    const lock = q('[data-testid="config-row-select-lock"]')!
    expect(lock.title).toBe(flattenPopoverCopy(cannotSelectCopy('Pi-Miner')))
    // The row steps back (styles.css .q2-row[data-locked]).
    expect(q('[data-testid="config-row"]')!.hasAttribute('data-locked')).toBe(true)
  })

  it('a RUNNING Multi Spawn config keeps its tick box', () => {
    renderRow({ config: cfg({ allowMultiSpawn: true }), runningCount: 3 })
    expect(q('[data-testid="config-row-select-checkbox"]')).toBeTruthy()
    expect(q('[data-testid="config-row-select-lock"]')).toBeNull()
  })

  it('the lock raises the needs-Multi-Spawn popover on hover and on click', () => {
    const onBlockedSelect = vi.fn()
    renderRow({ runningCount: 1, onBlockedSelect })
    const lock = q('[data-testid="config-row-select-lock"]')!
    act(() => { lock.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    act(() => { lock.click() })
    expect(onBlockedSelect).toHaveBeenCalledTimes(2)
  })

  it('the tick box reflects selection and the row is lit; a click on the row ticks it', () => {
    const onToggleSelected = vi.fn()
    renderRow({ runningCount: 0, selected: true, onToggleSelected })
    const box = q('[data-testid="config-row-select-checkbox"]')!
    expect(box.getAttribute('aria-checked')).toBe('true')
    const row = q('[data-testid="config-row"]')!
    expect(row.hasAttribute('data-picked')).toBe(true)
    act(() => { row.click() })
    expect(onToggleSelected).toHaveBeenCalledTimes(1)
  })

  it('the ×N control steps aside in select mode — the row is for ticking, not launching', () => {
    renderRow({ config: cfg({ allowMultiSpawn: true }), runningCount: 1 })
    expect(q('[data-testid="config-row-multi-spawn"]')).toBeNull()
  })
})

describe('QuickStartPanel — the same rule, the same way out', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); SETTINGS.settings.quickStartCollapsed = false })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  const render = (props: Record<string, unknown>) =>
    act(() => root.render(React.createElement(QuickStartPanel, {
      onLaunch: () => {}, onContextMenu: () => {}, running: new Map(), configs: [cfg()], ...props,
    } as any)))

  const q = (sel: string) => container.querySelector(sel) as HTMLElement | null

  // 2.1.3-beta.33 lane SB (mockup v8): the same row as Saved's.
  it('idle: the row starts it', () => {
    const onLaunch = vi.fn()
    render({ onLaunch })
    act(() => { q('[data-testid="quick-start-item"]')!.click() })
    expect(onLaunch).toHaveBeenCalledTimes(1)
  })

  it('running + one-at-a-time: no start control and no refusal on the row (finding 10); a click opens its session', () => {
    const onLaunch = vi.fn(); const onBlockedLaunch = vi.fn(); const onOpenSession = vi.fn()
    render({ running: new Map([['c1', 1]]), onLaunch, onBlockedLaunch, onOpenSession })
    expect(q('[data-testid="quick-start-start"]')).toBeNull()
    expect(q('[data-testid="quick-start-start-blocked"]')).toBeNull()
    const refusal = flattenPopoverCopy(alreadyRunningLaunchCopy('Pi-Miner'))
    expect(Array.from(container.querySelectorAll('[title]')).map((e) => e.getAttribute('title'))).not.toContain(refusal)
    const row = q('[data-testid="quick-start-item"]')!
    expect(row.title).toBe('Open Pi-Miner')
    act(() => { row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    act(() => { row.click() })
    expect(onOpenSession).toHaveBeenCalledTimes(1)
    expect(onBlockedLaunch).not.toHaveBeenCalled()
    expect(onLaunch).not.toHaveBeenCalled()
  })

  it('a Multi Spawn pin starts its stored count; the ×N chip steps aside while it runs', () => {
    const onLaunchMany = vi.fn()
    render({ configs: [cfg({ allowMultiSpawn: true, multiSpawnCount: 3 })], onLaunchMany })
    expect(q('[data-testid="quick-start-multi-spawn-count"]')!.textContent!.trim()).toBe('3')
    act(() => { q('[data-testid="quick-start-item"]')!.click() })
    expect(onLaunchMany).toHaveBeenCalledTimes(1)
    expect(onLaunchMany.mock.calls[0][1]).toBe(3)
    render({ configs: [cfg({ allowMultiSpawn: true, multiSpawnCount: 3 })], running: new Map([['c1', 1]]), onLaunchMany })
    expect(q('[data-testid="quick-start-multi-spawn"]')).toBeNull()
  })

  // 2.1.3-beta.33 lane SB (mockup v8): the one Select is the control row's;
  // the panel follows the mode it is given.
  it('select mode swaps starts for tick boxes / locks', () => {
    expect(q('[data-testid="quick-start-select-toggle"]')).toBeNull()
    render({ selectMode: true, selectedIds: new Set(['c1']) })
    expect(q('[data-testid="quick-start-select-toggle"]')).toBeNull()
    expect(q('[data-testid="quick-start-select-checkbox"]')!.getAttribute('aria-checked')).toBe('true')

    render({ selectMode: true, running: new Map([['c1', 1]]) })
    expect(q('[data-testid="quick-start-select-checkbox"]')).toBeNull()
    expect(q('[data-testid="quick-start-select-lock"]')).toBeTruthy()
  })
})

// The page that listed the configs with several copies is gone (SET45). The
// switch-on it sat behind stays, with no page and no question: the row is where
// a person sees it, with the ×N control a Multi Spawn config has.
describe('the silent switch-on for a config that already runs several copies', () => {
  let container: HTMLDivElement; let root: Root
  beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  it('a copy brought back and a session left running on the machine turn it on, and its row then offers ×N', () => {
    const remoteCfg = cfg({ sessionType: 'ssh', sshConfig: { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/w' } })
    const left = { sessionId: 'det-1', configId: 'c1', host: 'pi.local', username: 'dev', remotePath: '~/w', mux: 'tmux', label: 'c1', detachedAt: 1 }
    const ids = configsToEnableMultiSpawn([remoteCfg], [{ id: 's1', configId: 'c1' }], [left] as never)
    expect(ids).toEqual(['c1'])

    act(() => root.render(React.createElement(ConfigRow, {
      config: { ...remoteCfg, allowMultiSpawn: true }, runningCount: 0, onLaunch: () => {}, onLaunchMany: () => {},
      onEdit: () => {}, onDelete: () => {}, onContextMenu: () => {},
    } as any)))
    expect(container.querySelector('[data-testid="config-row-multi-spawn"]')).not.toBeNull()
  })
})
