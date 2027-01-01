// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 2: the fold; the approved "Title bar statuses" v1): the fold adds
 * NO new polling, timers or renders to the title bar. The figures below were measured on the bar
 * BEFORE the fold (the commit that adds this file, red-first), by the counted mock this file mounts
 * it on, and the fold must not move them:
 *   (a) timers pending after the mount and after 30 simulated minutes: at most the baseline;
 *   (b) reads of the helpers, the machines' status, the machines' list, the provider status and
 *       Sentinel's state over 30 minutes: exactly the baseline (the ONE helper-cards interval is
 *       moved into the title bar's feed, not doubled);
 *   (c) title bar commits for 20 diagnostics pushes, 5 provider status pushes and 5 Sentinel pushes
 *       none of which is news: at most the baseline;
 * in both states of the pins (nothing pinned: the bar folded; all pinned: the bar as it is today),
 * and the fly-out is not mounted while it is closed. The fly-out's rows are drawn from the model
 * only while it is open, so a bar at rest has nothing of it to render, to measure or to wait on.
 *
 * Mutants this must catch: the fly-out mounted at rest; a subscription taken again on every render;
 * the helper-cards interval kept both in the feed and in a part; a timer left pending after an
 * incident has cleared.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, Profiler, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import type { MachineStatus } from '../../../src/shared/machines'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')

/** Measured on the title bar as it was BEFORE the fold (the commit that adds this file, on 35976961a + the
 *  four merge-check fixes). The fold may only match or beat them. */
const BASELINE = {
  timersAfterMount: 2,
  timersAfter30Minutes: 1,
  reads: { helpers: 31, machineStatus: 31, machinesList: 11, providerStatus: 1, sentinelState: 1 },
  commits: { diagnostics: 40, provider: 5, sentinel: 5 },
}

const NOW = 1_765_200_000_000
const MINUTE = 60_000
const listening = (): DiagnosticsSnapshot => ({
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
})
const failing = (): DiagnosticsSnapshot => ({
  ...listening(),
  services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'crashed' }, ...listening().services.slice(1)],
})
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const well = (id: string) => ({ id, label: id, status: 'operational' })
const providerStatus = (at: number) => ({
  fetchedAt: new Date(at).toISOString(), claudeCode: well('code'), claudeAi: well('ai'), api: well('api'),
  claudeReadAt: new Date(at).toISOString(), worst: 'operational',
})
const sentinelSnap = (at: number): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: at, lastAnalysisError: null, findings: [],
  harnesses: { [SENTINEL_LEGACY_PROVIDER]: { ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: at } },
})

let container: HTMLDivElement
let root: Root
let commits = 0
let api: ReturnType<typeof makeApi>
const handlers: { diagnostics?: (s: DiagnosticsSnapshot) => void; provider?: (s: unknown) => void } = {}

function makeApi() {
  return {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: {
      get: vi.fn().mockResolvedValue(providerStatus(NOW)),
      onUpdate: vi.fn((cb: (s: unknown) => void) => { handlers.provider = cb; return () => {} }),
    },
    serviceHealth: {
      get: vi.fn().mockResolvedValue(listening()),
      restart: vi.fn(),
      onUpdate: vi.fn((cb: (s: DiagnosticsSnapshot) => void) => { handlers.diagnostics = cb; return () => {} }),
      helpers: vi.fn().mockResolvedValue(HELPERS),
    },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
    sentinel: { getState: vi.fn().mockResolvedValue(sentinelSnap(NOW)), onUpdate: vi.fn().mockReturnValue(() => {}) },
    pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
  }
}

const bar = () => container.querySelector('[data-testid="status-bar"], .titlebar-drag') as HTMLElement
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(0) })
}

async function mount(pins: Record<string, boolean>): Promise<void> {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...({ statusPins: pins } as object) }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(createElement(Profiler, { id: 'bar', onRender: () => { commits++ } }, createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })))
  })
  await act(async () => { await useSentinelStore.getState().hydrate() })
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(NOW)
  api = makeApi()
  ;(globalThis as any).window.electronAPI = api
  _resetLinkRetryForTest()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
  commits = 0
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.clearAllMocks()
})

/** The three figures of one state of the pins. */
async function measure(pins: Record<string, boolean>) {
  await mount(pins)
  const timersAfterMount = vi.getTimerCount()
  await act(async () => { await vi.advanceTimersByTimeAsync(30 * MINUTE) })
  const timersAfter30Minutes = vi.getTimerCount()
  const reads = {
    helpers: api.serviceHealth.helpers.mock.calls.length,
    machineStatus: api.machines.status.mock.calls.length,
    machinesList: api.machines.remote.state.mock.calls.length,
    providerStatus: api.serviceStatus.get.mock.calls.length,
    sentinelState: api.sentinel.getState.mock.calls.length,
  }
  const pushes = async (n: number, push: (i: number) => void) => {
    await flush()
    commits = 0
    for (let i = 0; i < n; i++) await act(async () => { push(i) })
    return commits
  }
  const diagnostics = await pushes(20, (i) => handlers.diagnostics!({ ...listening(), capturedAt: NOW + 30 * MINUTE + i }))
  const provider = await pushes(5, (i) => handlers.provider!(providerStatus(NOW + 30 * MINUTE + i)))
  const sentinel = await pushes(5, (i) => useSentinelStore.getState().applyUpdate(sentinelSnap(NOW + 30 * MINUTE + i)))
  return { timersAfterMount, timersAfter30Minutes, reads, commits: { diagnostics, provider, sentinel } }
}

describe.each([
  ['nothing pinned (the bar folded)', { '*': false }],
  ['all pinned (the bar as it is today)', { '*': true }],
] as const)('the title bar at rest, %s', (_name, pins) => {
  it('adds no timers, no reads and no commits to the bar before the fold', async () => {
    const got = await measure({ ...pins })
    // Printed so the figures of the bar before and after the fold can be read from a run.
    process.stdout.write(`IDLE-FIGURES ${_name} ${JSON.stringify(got)}\n`)
    expect(got.timersAfterMount).toBeLessThanOrEqual(BASELINE.timersAfterMount)
    expect(got.timersAfter30Minutes).toBeLessThanOrEqual(BASELINE.timersAfter30Minutes)
    expect(got.reads).toEqual(BASELINE.reads)
    expect(got.commits.diagnostics).toBeLessThanOrEqual(BASELINE.commits.diagnostics)
    expect(got.commits.provider).toBeLessThanOrEqual(BASELINE.commits.provider)
    expect(got.commits.sentinel).toBeLessThanOrEqual(BASELINE.commits.sentinel)
  })

  it('does not mount the fly-out while it is closed', async () => {
    await mount({ ...pins })
    expect(q('status-flyout')).toBeNull()
    expect(container.querySelector('[data-testid^="status-row-"]')).toBeNull()
  })

  it('leaves no timer pending once an incident has cleared', async () => {
    await mount({ ...pins })
    const rest = vi.getTimerCount()
    // A service down for 12 s (past the 10 s that makes it news), then back.
    await act(async () => { handlers.diagnostics!(failing()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000) })
    await act(async () => { handlers.diagnostics!(listening()) })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(vi.getTimerCount()).toBeLessThanOrEqual(rest)
  })
})

describe('the Statuses button', () => {
  it('is on the bar when nothing is pinned, folded, with its dot (red before the fold: there is no button)', async () => {
    await mount({ '*': false })
    const button = q('status-button')
    expect(button).not.toBeNull()
    expect(button?.getAttribute('aria-label')).toBe('Statuses')
    expect(bar()).not.toBeNull()
  })

  it('control (green before the fold): with everything pinned the groups are on the bar as they are today', async () => {
    await mount({ '*': true })
    for (const id of ['status-group-aicc', 'status-group-claude']) expect(q(id)).not.toBeNull()
  })
})
