// @vitest-environment jsdom
/**
 * aicc_planning#472: the first-run walkthrough covers the whole window, the
 * title bar and the footer included, so the Beta chip and pill aicc_planning
 * #469 put on screen from the first page were in the page but hidden behind
 * it. The walkthrough's own top bar (OnboardingShell), which stands in for the
 * title bar, showed only the logo and the app name, so a fresh beta install
 * showed no Beta mark a user could see until the walkthrough ended.
 *
 * The shell now carries the title bar's chip: the same component, under the
 * same rule. It shows while the update channel in effect is beta (the
 * settings store applies effectiveUpdateChannel when settings load) and reads
 * "RC" on an rc build.
 *
 * The REAL settings store is used and loaded through hydrate, as
 * configHydration loads it at start. The running version is the build-time
 * define, set here as the build sets it. Every case here shows the chip at
 * some point, so each one fails while the shell has no chip.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// The title bar's own neighbours, stubbed as update-channel-follows-build.test.tsx does.
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => React.createElement('div') }))
vi.mock('../../../src/renderer/components/ConductorHealthPill', () => ({ default: () => React.createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelDot', () => ({ default: () => React.createElement('div'), useSentinelInUse: () => [] }))

const configSave = vi.fn(() => Promise.resolve(true))

const h = React.createElement
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { OnboardingShell } = await import('../../../src/renderer/onboarding/OnboardingShell')
const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  configSave.mockClear()
  ;(globalThis as any).window.electronAPI = {
    config: { save: configSave },
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: { get: vi.fn().mockResolvedValue(null), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
  ;(globalThis as any).window.electronPlatform = 'win32'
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

/** Start the app as `version` with `saved` in the settings file, and paint a walkthrough page. */
async function startWalkthrough(version: string, saved: Record<string, unknown>): Promise<void> {
  ;(globalThis as any).__APP_VERSION__ = version
  useSettingsStore.getState().hydrate(saved as never)
  await act(async () => {
    root.render(h(OnboardingShell, { phase: 0 }, h('p', null, 'Welcome')))
  })
}

/** The Review page's two buttons save the pick this way (TransparencyStep pickChannel). */
async function pick(channel: 'beta' | 'stable'): Promise<void> {
  await act(async () => {
    await useSettingsStore.getState().updateSettings({ updateChannel: channel, updateChannelChosen: true })
  })
}

/** The walkthrough top bar's chip text ("Beta" or "RC"), or null when there is none. */
function shellChip(): string | null {
  const bar = container.querySelector('.ob-root .top')!
  const chip = [...bar.querySelectorAll('span')].find((s) => s.textContent === 'Beta' || s.textContent === 'RC')
  return chip?.textContent ?? null
}

describe('the walkthrough shows the Beta mark from its first page (aicc_planning#472)', () => {
  it('a beta build with nothing saved shows Beta in the walkthrough top bar, beside the app name', async () => {
    await startWalkthrough('2.1.3-beta.24', {})
    expect(shellChip()).toBe('Beta')
    const name = container.querySelector('.ob-root .top .bname')!
    expect(name.textContent).toBe('AI Code Conductor')
    expect(name.nextElementSibling?.textContent).toBe('Beta')
  })

  it('an rc build reads RC', async () => {
    await startWalkthrough('2.1.3-rc.1', {})
    expect(shellChip()).toBe('RC')
  })

  it('a chosen "Stable only" shows none; picking beta releases shows it again at once', async () => {
    await startWalkthrough('2.1.3-beta.24', { updateChannel: 'stable', updateChannelChosen: true })
    expect(shellChip()).toBeNull()
    await pick('beta')
    expect(shellChip()).toBe('Beta')
  })

  it('picking "Stable only" on the Review page takes the mark away at once', async () => {
    await startWalkthrough('2.1.3-beta.24', {})
    expect(shellChip()).toBe('Beta')
    await pick('stable')
    expect(shellChip()).toBeNull()
  })

  it('a stable build shows none, and still shows Beta when beta is saved', async () => {
    await startWalkthrough('2.1.3', {})
    expect(shellChip()).toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    await startWalkthrough('2.1.3', { updateChannel: 'beta' })
    expect(shellChip()).toBe('Beta')
  })

  it('is the title bar chip itself: same label, same look', async () => {
    ;(globalThis as any).__APP_VERSION__ = '2.1.3-rc.1'
    useSettingsStore.getState().hydrate({} as never)
    await act(async () => {
      root.render(h('div', null,
        h(OnboardingShell, { phase: 0 }, h('p', null, 'Welcome')),
        h('div', { 'data-testid': 'title' }, h(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} }))))
    })
    const inShell = container.querySelector('.ob-root .top [data-testid="prerelease-chip"]') as HTMLElement | null
    const inTitle = container.querySelector('[data-testid="title"] [data-testid="prerelease-chip"]') as HTMLElement | null
    expect(inShell?.textContent).toBe('RC')
    expect(inTitle?.textContent).toBe('RC')
    // The title bar adds only its left margin; the walkthrough bar spaces its items itself.
    expect(inTitle!.className).toBe(`${inShell!.className} ml-2`)
    expect(inShell!.getAttribute('style')).toBe(inTitle!.getAttribute('style'))
  })
})
