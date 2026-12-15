// @vitest-environment jsdom
//
// The Services overlay remembers its Simple / Advanced switch (2.1.3-beta.32,
// round F5n, planning #552 item 3). It was kept for the run only, so after a
// restart the overlay always opened Simple. The choice is now a setting
// (AppSettings.servicesView) read as the overlay's first view and written when
// the user flips the switch, through the one settings save every other
// setting takes (config.save; no channel of its own).
//
// Upgraders: a settings file from beta.31 or from stable has no such field
// and reads Simple; so does any value but 'advanced'.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, type DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { DEFAULT_SETTINGS, useSettingsStore, type AppSettings } from '../../../src/renderer/stores/settingsStore'
import { servicesViewOf } from '../../../src/renderer/components/services/servicesModel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

const SNAP: DiagnosticsSnapshot = {
  capturedAt: 1,
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }],
  log: [],
}

let root: Root | null = null
let container: HTMLElement | null = null
let save: ReturnType<typeof vi.fn>

/** The settings file as an older build wrote it: every default, the one-time migrations done. */
const stored = (extra: Record<string, unknown> = {}): AppSettings => ({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true, ...extra }) as AppSettings

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
async function mount(): Promise<HTMLElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} })) })
  await settle()
  return container
}
async function unmount(): Promise<void> {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
}
async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
const viewOf = (c: HTMLElement) => c.querySelector('[role="dialog"]')?.getAttribute('data-view')
const seg = (c: HTMLElement, which: 'simple' | 'advanced') => c.querySelector(`[data-testid="services-view-${which}"]`)
/** The settings the last save held. */
const lastSaved = () => save.mock.calls.filter((c) => c[0] === 'settings').at(-1)?.[1] as AppSettings

beforeEach(() => {
  save = vi.fn().mockResolvedValue(true)
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(SNAP), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) },
    config: { save },
  }
  useSettingsStore.getState().hydrate(stored())
  save.mockClear()
})

afterEach(async () => {
  await unmount()
  vi.clearAllMocks()
})

describe('what the overlay opens in', () => {
  it('a stored Advanced opens Advanced', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'advanced' }))
    const c = await mount()
    expect(viewOf(c)).toBe('advanced')
    expect(seg(c, 'advanced')?.getAttribute('aria-selected')).toBe('true')
  })

  it('a stored Simple opens Simple', async () => {
    useSettingsStore.getState().hydrate(stored({ servicesView: 'simple' }))
    expect(viewOf(await mount())).toBe('simple')
  })

  it('a settings file from before the field (beta.31, or stable) opens Simple', async () => {
    const old = stored()
    expect(Object.hasOwn(old, 'servicesView')).toBe(false)
    useSettingsStore.getState().hydrate(old)
    expect(Object.hasOwn(useSettingsStore.getState().settings, 'servicesView')).toBe(false)
    expect(viewOf(await mount())).toBe('simple')
  })

  it.each([['wide'], ['Advanced'], [''], [null], [0], [true], [{ view: 'advanced' }], [['advanced']]])('a stored %j is not a view: it opens Simple', async (junk) => {
    useSettingsStore.getState().hydrate(stored({ servicesView: junk }))
    expect(viewOf(await mount())).toBe('simple')
  })

  it('servicesViewOf: Advanced only for exactly "advanced"', () => {
    expect(servicesViewOf('advanced')).toBe('advanced')
    for (const v of ['simple', 'Advanced', ' advanced', '', null, undefined, 1, {}, []]) expect(servicesViewOf(v)).toBe('simple')
  })
})

describe('flipping the switch', () => {
  it('saves the choice through the settings save, and only the choice changes in the file', async () => {
    const c = await mount()
    expect(save).not.toHaveBeenCalled()
    await click(seg(c, 'advanced'))
    expect(viewOf(c)).toBe('advanced')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toBe('settings')
    expect(lastSaved().servicesView).toBe('advanced')
    expect({ ...lastSaved(), servicesView: undefined }).toEqual({ ...useSettingsStore.getState().settings, servicesView: undefined })
    expect(useSettingsStore.getState().settings.servicesView).toBe('advanced')
    await click(seg(c, 'simple'))
    expect(viewOf(c)).toBe('simple')
    expect(save).toHaveBeenCalledTimes(2)
    expect(lastSaved().servicesView).toBe('simple')
  })

  it('pressing the view it is already in saves nothing', async () => {
    const c = await mount()
    await click(seg(c, 'simple'))
    expect(save).not.toHaveBeenCalled()
  })

  it('Show log opens Advanced, and that is the view it keeps', async () => {
    const c = await mount()
    await click(c.querySelector('[data-testid="services-view-simple"]'))
    await click(c.querySelector('[data-service-id="hooks"] .svc-dots'))
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent === 'Show log') ?? null)
    expect(viewOf(c)).toBe('advanced')
    expect(lastSaved().servicesView).toBe('advanced')
  })

  it('a save that fails leaves the switch where the user put it', async () => {
    save.mockRejectedValue(new Error('disk'))
    const c = await mount()
    await click(seg(c, 'advanced'))
    expect(viewOf(c)).toBe('advanced')
  })
})

describe('after a restart', () => {
  it('what was saved is what opens: the file the flip wrote, read back at hydrate', async () => {
    let c = await mount()
    await click(seg(c, 'advanced'))
    const file = JSON.parse(JSON.stringify(lastSaved())) as AppSettings
    await unmount()
    // The next run: the settings the app starts with, then the file.
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
    useSettingsStore.getState().hydrate(file)
    c = await mount()
    expect(viewOf(c)).toBe('advanced')
    await click(seg(c, 'simple'))
    const back = JSON.parse(JSON.stringify(lastSaved())) as AppSettings
    await unmount()
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
    useSettingsStore.getState().hydrate(back)
    expect(viewOf(await mount())).toBe('simple')
  })
})
