// @vitest-environment jsdom
/**
 * aicc_planning#469: the update channel follows the build until the user
 * picks one. A beta build used the stable channel until the first-run Review
 * page saved beta, so the title bar's Beta chip and the footer's Beta pill
 * were missing on every first-run page before it, and for good on a beta
 * installed over a finished stable install (that install never shows the
 * Review page). Main's updater now applies effectiveUpdateChannel to the
 * settings file, and the settings store applies the same rule when settings
 * load, so every surface shows what main uses from the first screen.
 *
 * The REAL settings store is used and loaded through hydrate, as
 * configHydration loads it at start. The running version is the build-time
 * define, set here as the build sets it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__BUILD_TIME__ = '2026-11-30T00:00:00.000Z'

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => React.createElement('div') }))
vi.mock('../../../src/renderer/components/ConductorHealthPill', () => ({ default: () => React.createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelDot', () => ({ default: () => React.createElement('div'), useSentinelInUse: () => [] }))

const configSave = vi.fn(() => Promise.resolve(true))
const updateCheck = vi.fn(() => Promise.resolve(false))

const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { default: BottomBar } = await import('../../../src/renderer/components/BottomBar')
const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  configSave.mockClear()
  updateCheck.mockClear()
  ;(globalThis as any).window.electronAPI = {
    cli: { check: () => Promise.resolve(true) },
    config: { save: configSave },
    update: {
      check: updateCheck,
      getVersion: () => Promise.resolve(null),
      onAvailable: () => () => {},
      installAndRestart: vi.fn(),
    },
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: { get: vi.fn().mockResolvedValue(null), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  try { act(() => { root.unmount() }) } catch { /* already unmounted */ }
  container.remove()
  delete (globalThis as any).__APP_VERSION__
})

/** Start the app as `version` with `saved` in the settings file, and paint the title bar and the footer. */
async function startWith(version: string, saved: Record<string, unknown>): Promise<void> {
  ;(globalThis as any).__APP_VERSION__ = version
  useSettingsStore.getState().hydrate(saved as never)
  await act(async () => {
    root.render(React.createElement('div', null,
      React.createElement('div', { 'data-testid': 'title' }, React.createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })),
      React.createElement('div', { 'data-testid': 'footer' }, React.createElement(BottomBar, { currentView: 'sessions', onViewChange: vi.fn() })),
    ))
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
}

/** The title bar's prerelease chip ("Beta", or "RC" on an rc build), or null. */
function titleChip(): string | null {
  const title = container.querySelector('[data-testid="title"]')!
  const chip = [...title.querySelectorAll('span')].find((s) => s.textContent === 'Beta' || s.textContent === 'RC')
  return chip?.textContent ?? null
}
/** The footer's Beta pill. */
function footerPill(): HTMLButtonElement | undefined {
  const footer = container.querySelector('[data-testid="footer"]')!
  return [...footer.querySelectorAll('button')].find((b) => b.getAttribute('title') === 'Beta channel -- change in Settings')
}

describe('the update channel follows the build until the user picks one (aicc_planning#469)', () => {
  it('a beta build with nothing saved shows the Beta chip and pill from the first screen', async () => {
    await startWith('2.1.3-beta.22', {})
    expect(useSettingsStore.getState().settings.updateChannel).toBe('beta')
    expect(titleChip()).toBe('Beta')
    expect(footerPill()).toBeTruthy()
  })

  it('a beta installed over a finished stable install (stable saved, never chosen) shows beta', async () => {
    await startWith('2.1.3-beta.22', { updateChannel: 'stable' })
    expect(useSettingsStore.getState().settings.updateChannel).toBe('beta')
    expect(titleChip()).toBe('Beta')
    expect(footerPill()).toBeTruthy()
  })

  it('an rc build with nothing saved shows the RC chip and the Beta pill', async () => {
    await startWith('2.1.3-rc.1', {})
    expect(titleChip()).toBe('RC')
    expect(footerPill()).toBeTruthy()
  })

  it('never marks the channel as chosen: only the user picks', async () => {
    await startWith('2.1.3-beta.22', {})
    expect(useSettingsStore.getState().settings.updateChannelChosen).toBeUndefined()
  })

  it('a stable choice on a beta build is kept: no chip, no pill', async () => {
    await startWith('2.1.3-beta.22', { updateChannel: 'stable', updateChannelChosen: true })
    expect(useSettingsStore.getState().settings.updateChannel).toBe('stable')
    expect(useSettingsStore.getState().settings.updateChannelChosen).toBe(true)
    expect(titleChip()).toBeNull()
    expect(footerPill()).toBeUndefined()
  })

  it('a stable build with nothing saved stays on stable', async () => {
    await startWith('2.1.3', {})
    expect(useSettingsStore.getState().settings.updateChannel).toBe('stable')
    expect(titleChip()).toBeNull()
    expect(footerPill()).toBeUndefined()
  })

  it('a stable build keeps a saved beta, with or without the flag', async () => {
    await startWith('2.1.3', { updateChannel: 'beta' })
    expect(useSettingsStore.getState().settings.updateChannel).toBe('beta')
    expect(footerPill()).toBeTruthy()
    act(() => { root.unmount() })
    root = createRoot(container)
    await startWith('2.1.3', { updateChannel: 'beta', updateChannelChosen: true })
    expect(useSettingsStore.getState().settings.updateChannel).toBe('beta')
    expect(titleChip()).toBe('Beta')
  })
})
