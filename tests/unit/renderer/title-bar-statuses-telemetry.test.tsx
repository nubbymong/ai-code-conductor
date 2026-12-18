// @vitest-environment jsdom
/**
 * 2.1.3-beta.40 (lane STAT40, PR 3): the title bar draws nothing for a status line that changes nothing it shows.
 *
 * The drawing measurement of the sidebar's meters found the title bar costing about nine points of one core at ten
 * busy tabs. Why: the fold read `sessions` whole (useMachineParts, twice, and useHelperCards), and a status line
 * (the telemetry a working session ticks one to three times a second: its context, cost, tokens, limits, its
 * status) replaces that array, so each tick re-ran the machine parts and the helper cards and rendered the feed,
 * the machine part and everything under the bar's own state that listens to the cards, though the fold reads only a
 * few fields of a session (its id, name, machine, whether its terminal ended, which list it is in).
 *
 * The fold now reads the sessions through the fields it shows (lib/sessionsOn.ts), as the shell reads them through
 * its structural ones (sessionStore structuralSessionsEqual). Counted here by the React Profiler over the whole title
 * bar tree, as the idle test counts the pushes of the bar's other sources:
 *  - a burst of twenty status lines across ten tabs, one of them the tab the machine part names, that change nothing
 *    the fold shows: ZERO commits, with the fly-out shut and with it open (its rows and pins are under the same tree);
 *  - a status line that changes a shown state (the name of the tab the machine part names): ONE commit, and the part
 *    says it.
 *
 * Mutants this must catch (each red): the machine parts or the helper cards reading `sessions` whole again; the
 * fields compared by identity (a status line carries an equal sshConfig, freshly deserialised, and replaces it);
 * a field the fold shows left out of the list (the name; each field is pinned in sessions-on.test.ts).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, Profiler, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createInitialHealth, type DiagnosticsSnapshot, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import { emptyHarnessRecord, SENTINEL_LEGACY_PROVIDER, type SentinelStateSnapshot } from '../../../src/shared/sentinel-types'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/ThemeToggle', () => ({ default: () => createElement('div') }))

const { default: TitleBar } = await import('../../../src/renderer/components/TitleBar')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useLinkRetryStore, _resetLinkRetryForTest } = await import('../../../src/renderer/lib/linkRetry')

const NOW = 1_765_200_000_000
const BUILD_BOX = { did: 'did-build', name: 'dev@build-box:22', target: 'dev@build-box:22', label: 'build-box', kind: 'ubuntu', reachable: true, checked: true } as unknown as RemoteMachineView

const listening = (): DiagnosticsSnapshot => ({
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [],
})
const HELPERS: HelperHealthSnapshot = { capturedAt: NOW, since: NOW - 86_400_000, machines: [], events: [] }
const STATUS = { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
const well = (id: string) => ({ id, label: id, status: 'operational' })
const providerStatus = {
  fetchedAt: new Date(NOW).toISOString(), claudeCode: well('code'), claudeAi: well('ai'), api: well('api'),
  claudeReadAt: new Date(NOW).toISOString(), worst: 'operational',
}
const sentinelSnap = (): SentinelStateSnapshot => ({
  lastSeenCcVersion: '2.1.300', analyzing: false, lastAnalysisAt: NOW, lastAnalysisError: null, findings: [],
  harnesses: { [SENTINEL_LEGACY_PROVIDER]: { ...emptyHarnessRecord(), installed: '2.1.300', tested: '2.1.300', versionState: 'in range', checkedAt: NOW } },
})

function makeApi() {
  return {
    window: { isMaximized: vi.fn().mockResolvedValue(false), onMaximizedChanged: vi.fn().mockReturnValue(() => {}), minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() },
    serviceStatus: { get: vi.fn().mockResolvedValue(providerStatus), onUpdate: vi.fn().mockReturnValue(() => {}) },
    serviceHealth: { get: vi.fn().mockResolvedValue(listening()), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: vi.fn().mockResolvedValue(HELPERS) },
    machines: { status: vi.fn().mockResolvedValue(STATUS), runSelfTest: vi.fn(), remote: { state: vi.fn().mockResolvedValue({ machines: [] }), check: vi.fn() } },
    sentinel: { getState: vi.fn().mockResolvedValue(sentinelSnap()), onUpdate: vi.fn().mockReturnValue(() => {}) },
    pty: { onLinkRetry: vi.fn().mockReturnValue(() => {}) },
  }
}

/** A tab, as the store holds it: the remote ones are on build-box (the machine part names the first), the others local. */
function tab(id: string, label: string, remote: boolean): any {
  return {
    id, label, workingDirectory: 'C:\\work', model: 'x', color: '#fff', status: 'working', createdAt: 1,
    sessionType: remote ? 'ssh' : 'local',
    ...(remote ? { sshConfig: { host: 'build-box', port: 22, username: 'dev' }, remoteDid: 'did-build' } : {}),
  }
}
/** Ten busy tabs: two on build-box (the first has lost its link: the machine part is on the bar) and eight on this computer. */
const TABS = [tab('t0', 'demo-session', true), tab('t1', 'second-session', true), ...Array.from({ length: 8 }, (_, i) => tab(`t${i + 2}`, `local-${i}`, false))]

let container: HTMLDivElement
let root: Root
let commits = 0
const q = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(0) })
}

async function mount(): Promise<void> {
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, ...({ statusPins: { '*': false } } as object) }, isLoaded: true })
  useSessionStore.setState({ sessions: TABS.map((t) => ({ ...t })), activeSessionId: 't2' })
  useHostAccountsStore.setState({ machines: [BUILD_BOX] } as never)
  useLinkRetryStore.setState({ incidents: { t0: { word: 'gaveup', terminal: 1, since: NOW, shown: true } } })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(createElement(Profiler, { id: 'bar', onRender: () => { commits++ } }, createElement(TitleBar, { sidebarOpen: true, onToggleSidebar: () => {} })))
  })
  await act(async () => { await useSentinelStore.getState().hydrate() })
  await flush()
}

/** One status line of a working tab: what the bridge ticks (its context, cost, tokens, limits, status), as a fresh object, the
 *  way IPC delivers it. */
const tick = (id: string, i: number) => act(() => {
  useSessionStore.getState().updateSession(id, {
    contextPercent: 10 + i, costUsd: i / 10, inputTokens: 1000 * (i + 1), linesAdded: i,
    rateLimitCurrent: i % 100, rateLimitWeekly: (i * 3) % 100,
    status: i % 2 === 0 ? 'working' : 'idle',
    usageBuckets: [{ key: 'weekly', pct: i }] as never,
  })
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(NOW)
  ;(globalThis as any).window.electronAPI = makeApi()
  _resetLinkRetryForTest()
  useSentinelStore.setState({ snap: null, panelOpen: false, focus: null })
  commits = 0
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.clearAllMocks()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useLinkRetryStore.setState({ incidents: {}, pressed: {} })
})

describe('a status line that changes nothing the title bar shows', () => {
  it('renders nothing: twenty lines across ten tabs, the part\'s own tab among them, with the fly-out shut', async () => {
    await mount()
    expect(q('status-out-machine'), 'the lost session\'s part is on the bar').not.toBeNull()
    commits = 0
    for (let i = 0; i < 20; i++) tick(TABS[i % TABS.length].id, i)
    await flush()
    expect(commits).toBe(0)
    expect(q('status-out-session-name')?.textContent).toBe('demo-session')
  })

  it('renders nothing with the fly-out open (its rows and pins are under the same tree)', async () => {
    await mount()
    await act(async () => { q('status-button')!.click() })
    await flush()
    expect(q('status-flyout')).not.toBeNull()
    commits = 0
    for (let i = 0; i < 20; i++) tick(TABS[i % TABS.length].id, i)
    await flush()
    expect(commits).toBe(0)
  })

  it('renders nothing when a line carries an equal sshConfig of its own (a fresh object of the same value)', async () => {
    await mount()
    commits = 0
    for (let i = 0; i < 10; i++) {
      act(() => { useSessionStore.getState().updateSession('t0', { contextPercent: 40 + i, sshConfig: { host: 'build-box', port: 22, username: 'dev' } as never }) })
    }
    await flush()
    expect(commits).toBe(0)
  })
})

describe('a status line that changes a shown state', () => {
  // The fields the fold shows are listed, and each one's change is pinned in sessions-on.test.ts.
  it('the name of the tab the part names: one commit, and the part says it', async () => {
    await mount()
    commits = 0
    act(() => { useSessionStore.getState().updateSession('t0', { customName: 'renamed-session', contextPercent: 77 }) })
    await flush()
    expect(commits).toBe(1)
    expect(q('status-out-session-name')?.textContent).toBe('renamed-session')
  })
})
