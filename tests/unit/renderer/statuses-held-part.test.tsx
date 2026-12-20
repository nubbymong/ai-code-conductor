// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): a part that slid out for news and was pressed
 * stays out while the overlay it opened is open, and goes back when that overlay has closed. Services open in Advanced, with its
 * raised cause's row drawn, marks it seen (#827: opening it in Simple does not), and opening Sentinel marks its findings seen, so the news that brought the part out is gone the
 * moment the overlay opens; the part must not shut from under its own overlay (it is the button that closes it, and the
 * one the overlay stands under). The first CI run of the built app showed it: a second press on the Sentinel part found it
 * shut, and waited for it.
 *
 * Mutants this must catch: the part shut by the news clearing while its overlay is open; the part kept out after the
 * overlay has closed; a press on one part holding the other out.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import type { MachineStatus } from '../../../src/shared/machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(() => Promise.resolve()) }))
vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))
vi.mock('../../../src/renderer/components/sentinel/SentinelPanel', () => ({ default: () => createElement('div', { 'data-testid': 'sentinel-panel' }) }))
// The panel as it is open in Advanced with This week drawn: it tells the title bar's store the rows it draws, which is what marks a raised
// cause seen (the real panel does it in components/ConductorServicesPanel.tsx).
vi.mock('../../../src/renderer/components/ConductorServicesPanel', async () => {
  const { createElement: h, useEffect } = await import('react')
  const { setWeekDrawn } = await import('../../../src/renderer/stores/titleStatusStore')
  return {
    default: ({ open = true }: { open?: boolean }) => {
      useEffect(() => { setWeekDrawn(open ? ['existsSync of settings.json from silenceWindowMs'] : []); return () => setWeekDrawn([]) }, [open])
      return h('div', { 'data-testid': 'services-panel' })
    },
  }
})

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')

const H = SENTINEL_LEGACY_PROVIDER
const NOW = 1_765_200_000_000
const CAUSE = 'existsSync of settings.json from silenceWindowMs'
const WEEK = [{ cause: CAUSE, times: 13, ms: 178_000 }]
const CALM: DiagnosticsSnapshot = { capturedAt: NOW, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }], log: [] }
/** A cause that keeps coming back and that Services has not been opened on: its part says Slow. */
const RAISED = { ...CALM, week: WEEK, raise: [CAUSE] } as DiagnosticsSnapshot
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [], events: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const snapOf = (findings: unknown[] = []): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: NOW, lastAnalysisError: null, findings: findings as never,
  harnesses: { [H]: { ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: NOW } },
})
const breaking = (id: string) => ({ id, kind: 'compat', severity: 'high', title: 't', evidence: 'e', status: 'open', createdAt: 1 })

describe('a part that slid out for news and was pressed', () => {
  let container: HTMLDivElement
  let root: Root
  const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
  const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
  /** Past the overlays' closing fade (200 ms), which keeps them mounted. */
  const fade = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 260)) }); await settle() }
  const isOut = (id: string) => !q(id)!.hasAttribute('data-gone')

  /** The title bar mounted with Services reading `diag`. */
  const mount = async (diag: DiagnosticsSnapshot) => {
    ;(globalThis as any).window.electronAPI = {
      window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
      serviceStatus: { get: vi.fn().mockResolvedValue(null), onUpdate: vi.fn().mockReturnValue(() => {}) },
      serviceHealth: { get: vi.fn().mockResolvedValue(diag), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(HELPERS) },
      machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
      pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
      config: { save: vi.fn().mockResolvedValue(true) },
    }
    useAppMetaStore.setState({ meta: { lastSeenVersion: '2.1.3-beta.39' }, isLoaded: true })
    // Folded, Sentinel on.
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, sentinelEnabled: true, ...({ statusPins: { '*': false } } as object) }, isLoaded: true })
    useSentinelStore.setState({ snap: snapOf(), panelOpen: false, focus: null })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => { root.render(createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })) })
    await settle()
  }
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
    useAppMetaStore.setState({ meta: {}, isLoaded: false })
    vi.clearAllMocks()
  })

  it('Sentinel: stays out while its overlay is open, though opening it marked the finding seen, and goes back after', async () => {
    await mount(CALM)
    await act(async () => { useSentinelStore.getState().applyUpdate(snapOf([breaking('f1')])) })
    await settle()
    expect(isOut('sentinel-cap')).toBe(true)
    await act(async () => { q('sentinel-cap')!.click() })
    await settle()
    expect(q('sentinel-panel')).not.toBeNull()
    expect(useAppMetaStore.getState().meta.sentinelSeen).toEqual(['f1'])
    // The news is gone, and the part it brought out is still there to press.
    expect(isOut('sentinel-cap')).toBe(true)
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(false)
    await act(async () => { q('sentinel-cap')!.click() })
    await fade()
    expect(q('sentinel-panel')).toBeNull()
    expect(isOut('sentinel-cap')).toBe(false)
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(true)
  })

  it('a part that was shut when its overlay opened is not pulled out by it, after a time it was out', async () => {
    await mount(CALM)
    await act(async () => { useSentinelStore.getState().applyUpdate(snapOf([breaking('f1')])) })
    await settle()
    await act(async () => { q('sentinel-cap')!.click() })
    await settle()
    await act(async () => { q('sentinel-cap')!.click() })
    await fade()
    expect(isOut('sentinel-cap')).toBe(false)
    // Opened again from an assistant's mark, with no news: the overlay stands under the button, and the part stays shut.
    await act(async () => { useSentinelStore.getState().openAt(H) })
    await settle()
    expect(q('sentinel-panel')).not.toBeNull()
    expect(isOut('sentinel-cap')).toBe(false)
    expect(q('status-group-aicc')!.hasAttribute('data-gone')).toBe(true)
  })

  it('Services: stays out while its overlay is open, though opening it marked the cause seen, and goes back after', async () => {
    await mount(RAISED)
    const part = () => q('status-bar-services')!
    expect(part().hasAttribute('data-gone')).toBe(false)
    expect(part().querySelector('.cap-word[data-on]')?.textContent).toBe('Slow')
    await act(async () => { part().click() })
    await settle()
    expect(q('services-panel')).not.toBeNull()
    expect(useSettingsStore.getState().settings.servicesWeekSeen).toEqual([CAUSE])
    expect(part().hasAttribute('data-gone')).toBe(false)
    await act(async () => { part().click() })
    await fade()
    expect(q('services-panel')).toBeNull()
    expect(part().hasAttribute('data-gone')).toBe(true)
  })

  it('a press on one part does not hold the other out', async () => {
    await mount(RAISED)
    await act(async () => { useSentinelStore.getState().applyUpdate(snapOf([breaking('f1')])) })
    await settle()
    await act(async () => { q('status-bar-services')!.click() })
    await settle()
    // Services opened (and marked its cause seen); Sentinel's news was not opened on, so its part is out as news, and only that.
    expect(q('services-panel')).not.toBeNull()
    await act(async () => { q('status-bar-services')!.click() })
    await fade()
    expect(q('status-bar-services')!.hasAttribute('data-gone')).toBe(true)
    expect(isOut('sentinel-cap')).toBe(true)
    // And pressing Sentinel does not hold Services out: its cause is seen, so it stays shut.
    await act(async () => { q('sentinel-cap')!.click() })
    await settle()
    expect(q('sentinel-panel')).not.toBeNull()
    expect(q('status-bar-services')!.hasAttribute('data-gone')).toBe(true)
  })
})
