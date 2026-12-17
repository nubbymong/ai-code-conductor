// @vitest-environment jsdom
/**
 * ConductorHealthPill unit tests (Conductor D1b, Task 9).
 *
 * Verifies the aggregate-colour mapping + label rules from spec §2:
 *   - green + no state word when the hooks service is `listening`
 *   - amber + "Fallback" when host is `in-process-fallback`
 *   - amber + "Degraded" for a degraded row on its own host
 *   - amber + "Starting" / "Restarting" for a row that is coming up
 *   - red + "Down" when crashed
 *   - grey + no state word only when every row is stopped; a row that is
 *     switched off beside a running one is not an alarm and decides nothing
 *   - the label always renders "<diamond> Services"
 *   - clicking the pill invokes onOpen
 *
 * jsdom logs a benign "Not implemented: HTMLCanvasElement.getContext" — unrelated.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type {
  DiagnosticsSnapshot,
  HelperHealthMachine,
  HelperHealthSnapshot,
  ServiceState,
  ServiceHost,
} from '../../../src/shared/service-health'
import { createInitialHealth, HELPER_HEALTH_CLOSED_EVERY_MS, HELPER_HEALTH_READ_EVERY_MS } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useLatestHelperCards } from '../../../src/renderer/components/services/latestHelperCards'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function mkSnap(state: ServiceState, host: ServiceHost = 'utility-process'): DiagnosticsSnapshot {
  const h = { ...createInitialHealth('hooks', 'Hooks gateway', host), state, host, port: 19431 }
  return { capturedAt: 1, services: [h], log: [] }
}

/** A snapshot of several rows, each given as [id, state] on a utility process. */
function mkRows(...rows: Array<[id: string, state: ServiceState]>): DiagnosticsSnapshot {
  return {
    capturedAt: 1,
    services: rows.map(([id, state]) => ({ ...createInitialHealth(id, `${id} service`, 'utility-process'), state })),
    log: [],
  }
}

function mockApi(snap: DiagnosticsSnapshot): void {
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(snap),
      restart: vi.fn(),
      onUpdate: vi.fn().mockReturnValue(() => {}),
    },
  }
}

const { default: ConductorHealthPill } = await import(
  '../../../src/renderer/components/ConductorHealthPill'
)

async function renderPill(props: { open: boolean; onOpen: () => void }): Promise<{
  container: HTMLElement
  render: (p: { open: boolean; onOpen: () => void }) => void
  unmount: () => void
}> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(ConductorHealthPill, props))
  })
  // Let the seeding get().then() resolve and re-render, and the helper reads after it.
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  return {
    container,
    render: (p: { open: boolean; onOpen: () => void }) => { root.render(React.createElement(ConductorHealthPill, p)) },
    unmount: () => {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

/** A pill whose wrong service has been wrong for 10 s (2.1.3-beta.40, the title bar's news rule: down, degraded or
 *  on fallback is said only after that; Starting and Restarting are said at once). Fake timers; each describe puts
 *  the real ones back. */
async function renderPillHeld(props: { open: boolean; onOpen: () => void }): ReturnType<typeof renderPill> {
  vi.useFakeTimers()
  const r = await renderPill(props)
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
  return r
}

describe('ConductorHealthPill', () => {
  let unmount: () => void

  afterEach(() => {
    unmount?.()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('always renders the "Services" label', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(r.container.textContent).toContain('Services')
  })

  it('does not render a leading diamond glyph (BUG-5: pill parity with Code/Claude.ai/Sentinel)', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(r.container.textContent).not.toContain(String.fromCodePoint(0x25c6))
  })

  it('renders green and no state word when listening', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-green')
    expect(r.container.textContent).not.toMatch(/Degraded|Down|Fallback/)
  })

  it('shows amber + "Fallback" when in in-process fallback', async () => {
    mockApi(mkSnap('degraded', 'in-process-fallback'))
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Fallback')
    // Its hover says the same state as its word (the review round, NIT 9:
    // it read "Services: degraded" beside the word Fallback).
    expect(r.container.querySelector('button')?.getAttribute('title')).toBe('Services: fallback')
  })

  it('shows amber + "Degraded" for a degraded row on its own host', async () => {
    mockApi(mkSnap('degraded'))
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Degraded')
    expect(r.container.textContent).not.toMatch(/Fallback|Starting|Down/)
  })

  it('a row that is starting reads "Starting", not "Degraded"', async () => {
    mockApi(mkSnap('starting'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Starting')
    expect(r.container.textContent).not.toMatch(/Degraded|Fallback|Down/)
  })

  it('a row that is restarting reads "Restarting", not "Degraded"', async () => {
    mockApi(mkSnap('restarting'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Restarting')
    expect(r.container.textContent).not.toMatch(/Degraded|Fallback|Down/)
  })

  it('shows red + "Down" when crashed', async () => {
    mockApi(mkSnap('crashed'))
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-red')
    expect(r.container.textContent).toContain('Down')
  })

  // --- a row that is switched off is not an alarm ---

  it('stays green, with no state word, when a row is switched off beside running ones', async () => {
    mockApi(mkRows(['hooks', 'listening'], ['logging', 'stopped'], ['tokenomics', 'stopped'], ['mcp', 'listening']))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-green')
    expect(r.container.textContent).toBe('Services')
    // The tooltip is the state in words (lane V3, finding 21), not "off".
    expect(r.container.querySelector('button')?.getAttribute('title')).toBe('Services: all running')
  })

  it('a switched-off row listed first does not hide one that is starting, degraded or down', async () => {
    mockApi(mkRows(['hooks', 'stopped'], ['tokenomics', 'starting']))
    let r = await renderPillHeld({ open: false, onOpen: () => {} })
    expect((r.container.querySelector('span.rounded-full') as HTMLElement).className).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Starting')
    r.unmount()
    mockApi(mkRows(['hooks', 'stopped'], ['logging', 'degraded'], ['tokenomics', 'starting']))
    r = await renderPillHeld({ open: false, onOpen: () => {} })
    expect(r.container.textContent).toContain('Degraded')
    r.unmount()
    mockApi(mkRows(['hooks', 'stopped'], ['logging', 'degraded'], ['mcp', 'crashed']))
    r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect((r.container.querySelector('span.rounded-full') as HTMLElement).className).toContain('bg-red')
    expect(r.container.textContent).toContain('Down')
  })

  it('is grey and says the services are off only when every row is stopped', async () => {
    mockApi(mkRows(['hooks', 'stopped'], ['logging', 'stopped']))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-overlay0')
    expect(r.container.textContent).toBe('Services')
    expect(r.container.querySelector('button')?.getAttribute('title')).toBe('Services: off')
  })

  it('shows neutral grey and no state word when stopped (hooks off)', async () => {
    mockApi(mkSnap('stopped'))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-overlay0')
    expect(r.container.textContent).not.toMatch(/Degraded|Down|Fallback/)
  })

  it('calls onOpen when clicked', async () => {
    const onOpen = vi.fn()
    mockApi(mkSnap('listening'))
    const r = await renderPill({ open: false, onOpen })
    unmount = r.unmount
    const btn = r.container.querySelector('button') as HTMLButtonElement
    await act(async () => { btn.click() })
    expect(onOpen).toHaveBeenCalledOnce()
  })

  // --- worst-of-all-services: hooks listening + logging crashed -> red ---
  it('picks the worst state when multiple services are present (hooks ok + logging crashed -> red)', async () => {
    const hooks = { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' as const, host: 'utility-process' as const }
    const logging = { ...createInitialHealth('logging', 'Session logging', 'utility-process'), state: 'crashed' as const, host: 'utility-process' as const }
    const snap: DiagnosticsSnapshot = { capturedAt: 1, services: [hooks, logging], log: [] }
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: {
        get: vi.fn().mockResolvedValue(snap),
        restart: vi.fn(),
        onUpdate: vi.fn().mockReturnValue(() => {}),
      },
    }
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-red')
    expect(r.container.textContent).toContain('Down')
  })

  // --- worst-of-all-services: both listening -> green ---
  it('stays green when all services are listening (hooks + logging both ok)', async () => {
    const hooks = { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' as const, host: 'utility-process' as const }
    const logging = { ...createInitialHealth('logging', 'Session logging', 'utility-process'), state: 'listening' as const, host: 'utility-process' as const }
    const snap: DiagnosticsSnapshot = { capturedAt: 1, services: [hooks, logging], log: [] }
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: {
        get: vi.fn().mockResolvedValue(snap),
        restart: vi.fn(),
        onUpdate: vi.fn().mockReturnValue(() => {}),
      },
    }
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    expect(dot.className).toContain('bg-green')
    expect(r.container.textContent).not.toMatch(/Degraded|Down|Fallback/)
  })
})

// --- a helper that needs the user (2.1.3-beta.32, round F5n) ---
//
// 2.1.3-beta.40 (lane STAT40; the approved "Title bar statuses" v1): Services no
// longer beats for a helper card that needs the user. The cap still reads the
// helper cards from servicesModel (the overlay's own rule for each state),
// through the same reads the overlay takes, and keeps them as the latest
// (services/latestHelperCards.ts), but the machine part leads the group while a
// session of the user's is open on that machine (renderer/lib/linkRetry.ts
// machinePartsOf; tests/unit/renderer/status-session-rule.test.tsx and
// titlebar-machine-part.test.tsx); the card says it in the overlay either way.
// Each case here that asserted the beat now asserts that Services stays as its
// own rows say, and that the card still says the state.
const latestWord = (key: string): string | undefined => useLatestHelperCards.getState().cards?.find((c) => c.key === key)?.state.word

const NOW = 1_765_200_000_000
const HELPER_ROW = (state: ServiceState): [string, ServiceState] => ['helper', state]

function reading(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null,
    ...over,
  }
}

/** This computer with one session, and each given machine with one link. */
function helpersSnap(...linked: string[]): HelperHealthSnapshot {
  return {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [reading({ id: 'this-computer', holders: 1, answered: 1, held: 1 }), ...linked.map((id) => reading({ id, holders: 1, answered: 1, held: 1 }))],
    events: [],
  }
}

function added(over: Partial<RemoteMachineView> & { did: string }): RemoteMachineView {
  return {
    kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, label: 'saved config', name: 'saved config', target: 'dev@host:22',
    checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.3.0', inUse: 0,
    ...over,
  } as RemoteMachineView
}

function helperStatus(): MachineStatus {
  return { id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.3.0' }, sessions: [], system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' } } as MachineStatus
}

interface HelperApi { state: ReturnType<typeof vi.fn>; status: ReturnType<typeof vi.fn>; helpers: ReturnType<typeof vi.fn> }

function mockHelperApi(snap: DiagnosticsSnapshot | Promise<DiagnosticsSnapshot>, machines: RemoteMachineView[], linked: string[] = machines.map((m) => m.did), unlinked: HelperHealthMachine[] = []): HelperApi {
  const held = helpersSnap(...linked)
  const api: HelperApi = {
    state: vi.fn().mockResolvedValue({ machines }),
    status: vi.fn().mockResolvedValue(helperStatus()),
    helpers: vi.fn().mockResolvedValue({ ...held, machines: [...held.machines, ...unlinked] }),
  }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: { get: vi.fn().mockReturnValue(Promise.resolve(snap)), restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: api.helpers },
    machines: { status: api.status, remote: { state: api.state } },
  }
  return api
}

const dotOf = (c: HTMLElement) => (c.querySelector('span.rounded-full') as HTMLElement).className
const partOf = (c: HTMLElement) => c.querySelector('.cap-part') as HTMLElement
const titleOf = (c: HTMLElement) => c.querySelector('button')?.getAttribute('title')

describe('ConductorHealthPill: a helper card that needs the user is not Services\' to say', () => {
  let unmount: () => void
  afterEach(() => {
    unmount?.()
    vi.useRealTimers()
    vi.clearAllMocks()
    useSessionStore.setState({ sessions: [] })
  })

  it('stays green, untinted and with no word, while every helper is well', async () => {
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' })])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(partOf(r.container).hasAttribute('data-tone')).toBe(false)
    expect(r.container.textContent).toBe('Services')
    expect(titleOf(r.container)).toBe('Services: all running')
  })

  // The review round of lane V3 (MAJOR 1): Services v3 (services/index.html
  // .svc-chip[data-needs] .tb-dot) and the approved mockup v8 (its Helper
  // state takes the tone away and sets data-needs) draw a helper that needs
  // the user as the amber DOT alone, beating: no tint and no word. The build
  // tinted the whole part, the state in the owner's beta.32 screenshot.
  // Moved (STAT40): was "goes amber with one helper card in its needs state: the dot alone, beating".
  it('stays green with no beat, tint or word with one helper card in its needs state: the card still says it', async () => {
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [
      added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' }),
      added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false }),
    ], ['dev-lab-pi-0001'])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(partOf(r.container).hasAttribute('data-tone')).toBe(false)
    expect(partOf(r.container).hasAttribute('data-needs')).toBe(false)
    expect(r.container.querySelector('.cap-word[data-on]')).toBeNull()
    expect(r.container.textContent).toBe('Services')
    expect(titleOf(r.container)).toBe('Services: all running')
    expect(latestWord('dev-gone-0003')).toBe('unreachable')
  })

  // 2.1.3-beta.40 (FRZ40 PR 4): a raised cause (the title bar says Slow) is a notice about past freezes;
  // a helper that waits for the user is not hidden behind it.
  // Moved (STAT40): was "a raised cause does not hide a helper that needs the user".
  it('a raised cause says Slow with a helper card that needs the user beside it: the card is not Services\' to say', async () => {
    const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.getState().hydrate({ ...DEFAULT_SETTINGS, fontMigratedV2: true, gpuDefaultOnMigrated: true } as never)
    const raised = { ...mkRows(['hooks', 'listening'], HELPER_ROW('listening')), week: [{ cause: 'a cause', times: 3, ms: 70_000 }], raise: ['a cause'], weekRead: true as const }
    mockHelperApi(raised, [
      added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' }),
      added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false }),
    ], ['dev-lab-pi-0001'])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(partOf(r.container).hasAttribute('data-needs')).toBe(false)
    expect(partOf(r.container).getAttribute('data-tone')).toBe('warn')
    expect(r.container.querySelector('.cap-word[data-on]')?.textContent).toBe('Slow')
    expect(titleOf(r.container)).toBe('Services: slow')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
  })

  it('a service that is amber on its own is tinted and says its word: that is not the needs-you state', async () => {
    mockHelperApi(mkRows(['hooks', 'starting'], HELPER_ROW('listening')), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], [])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(partOf(r.container).getAttribute('data-tone')).toBe('warn')
    expect(partOf(r.container).hasAttribute('data-needs')).toBe(false)
    expect(r.container.querySelector('.cap-word[data-on]')?.textContent).toBe('Starting')
  })

  // Moved (STAT40): was "a machine that was never checked needs the user too, on its own".
  it('a machine that was never checked does not turn Services amber: its card says needs check', async () => {
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [
      added({ did: 'dev-new-0005', hostName: 'new-box', checked: false }),
    ], [])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(titleOf(r.container)).toBe('Services: all running')
    expect(latestWord('dev-new-0005')).toBe('needs check')
  })

  // Moved (STAT40): was "a machine whose tab gave up its link needs the user ... until that tab is closed".
  it('a machine whose tab gave up its link reads unreachable on its card, as the overlay reads it, until that tab is closed; Services stays green', async () => {
    const tab = { id: 't1', sessionType: 'ssh', ptyExited: true, sshConfig: { host: 'box-a', port: 22, username: 'dev', remotePath: '~' } }
    const box = added({ did: 'dev-a', hostName: 'box-a', target: 'dev@box-a:22', lastSeen: NOW - 400_000 })
    const gaveUp = reading({ id: 'dev-a', holders: 0, linkedAt: NOW - 300_000, lostAt: NOW - 100_000 })
    useSessionStore.setState({ sessions: [tab] as never })
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [box], [], [gaveUp])
    let r = await renderPill({ open: false, onOpen: () => {} })
    expect(dotOf(r.container)).toContain('bg-green')
    expect(titleOf(r.container)).toBe('Services: all running')
    expect(latestWord('dev-a')).toBe('unreachable')
    r.unmount()
    // Its tab is closed: nothing wants a link there.
    useSessionStore.setState({ sessions: [] })
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [box], [], [gaveUp])
    r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(latestWord('dev-a')).toBe('healthy')
  })

  it('the helper on this computer reads from its live row as the overlay reads it: a row that is off beside a stale failed status is not amber', async () => {
    const api = mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('stopped')), [])
    api.status.mockResolvedValue({ ...helperStatus(), helper: { state: 'failed', detailCode: 'helper-not-set-up', detailData: 'exit code 1' } })
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(titleOf(r.container)).toBe('Services: all running')
  })

  it('a helper on its way (reconnecting) does not turn it amber', async () => {
    mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-wait-0004', hostName: 'wait-box', inUse: 1 })], [])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
    expect(r.container.textContent).toBe('Services')
  })

  it('red still wins: a service that is down decides it, with its word and its tip', async () => {
    mockHelperApi(mkRows(['hooks', 'crashed'], HELPER_ROW('listening')), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], [])
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-red')
    expect(r.container.textContent).toContain('Down')
    expect(titleOf(r.container)).toBe('Services: down')
  })

  it('a service that is amber on its own keeps its word and its tip', async () => {
    mockHelperApi(mkRows(['hooks', 'degraded'], HELPER_ROW('listening')), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], [])
    const r = await renderPillHeld({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-yellow')
    expect(r.container.textContent).toContain('Degraded')
    expect(titleOf(r.container)).toBe('Services: degraded')
  })

  // Moved (STAT40): was "every service switched off (grey) beside a helper that needs the user: amber".
  it('every service switched off (grey) beside a helper that needs the user: still grey and off', async () => {
    mockHelperApi(mkRows(['hooks', 'stopped'], HELPER_ROW('stopped')), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], [])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-overlay0')
    expect(titleOf(r.container)).toBe('Services: off')
  })

  it('says nothing of a helper before the services are read (a start-up read cannot colour it alone)', async () => {
    mockHelperApi(new Promise<DiagnosticsSnapshot>(() => { /* never answers */ }), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], [])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-overlay0')
    expect(titleOf(r.container)).toBe('Services: unknown')
  })

  // Moved (STAT40): was "... a machine that goes away turns it amber at that read"; the read now moves its card.
  it('shut, it reads the helpers each minute and the list of machines each third read: a machine that goes away reads unreachable on its card at that read', async () => {
    vi.useFakeTimers()
    const api = mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' })])
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    const counts = () => [api.helpers.mock.calls.length, api.status.mock.calls.length, api.state.mock.calls.length]
    expect(dotOf(r.container)).toContain('bg-green')
    expect(counts()).toEqual([1, 1, 1])
    api.state.mockResolvedValue({ machines: [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi', reachable: false })] })
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_CLOSED_EVERY_MS) })
    expect(counts()).toEqual([2, 2, 1])
    expect(api.helpers).toHaveBeenLastCalledWith(false, false)
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_CLOSED_EVERY_MS * 2 - 1) })
    expect(counts()).toEqual([3, 3, 1])
    expect(latestWord('dev-lab-pi-0001')).toBe('healthy')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(counts()).toEqual([4, 4, 2])
    expect(latestWord('dev-lab-pi-0001')).toBe('unreachable')
    expect(dotOf(r.container)).toContain('bg-green')
    expect(titleOf(r.container)).toBe('Services: all running')
  })

  // Moved (STAT40): was "... so the dot is fresh the moment the user has looked"; the card is.
  it('shutting the overlay reads it all at once, so the cards are fresh the moment the user has looked', async () => {
    vi.useFakeTimers()
    const api = mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' })])
    const r = await renderPill({ open: true, onOpen: () => {} })
    unmount = r.unmount
    api.state.mockResolvedValue({ machines: [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi', reachable: false })] })
    const again = (open: boolean) => act(async () => { r.render({ open, onOpen: () => {} }) })
    await again(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(api.state).toHaveBeenCalledTimes(2)
    expect(latestWord('dev-lab-pi-0001')).toBe('unreachable')
  })

  it('open, it reads at the overlay\'s own pace: each 10 s, the machines\' list each third read', async () => {
    vi.useFakeTimers()
    const api = mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' })])
    const r = await renderPill({ open: true, onOpen: () => {} })
    unmount = r.unmount
    expect([api.helpers.mock.calls.length, api.status.mock.calls.length, api.state.mock.calls.length]).toEqual([1, 1, 1])
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
    expect([api.helpers.mock.calls.length, api.status.mock.calls.length, api.state.mock.calls.length]).toEqual([2, 2, 1])
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS * 2) })
    expect([api.helpers.mock.calls.length, api.status.mock.calls.length, api.state.mock.calls.length]).toEqual([4, 4, 2])
  })

  it('a build with no bridge for them reads none and stays as the services say', async () => {
    mockApi(mkRows(['hooks', 'listening']))
    const r = await renderPill({ open: false, onOpen: () => {} })
    unmount = r.unmount
    expect(dotOf(r.container)).toContain('bg-green')
  })
})

// 2.1.3-beta.33 (lane V3; the Fable review of beta.32, finding 21): the
// pill's hover was a service's internal row ("hooks service: utility-process
// listening ..."). It is the state in words now, one of a closed set, and
// never names a process, a host or a machine.
describe('ConductorHealthPill: its hover is the state in words (finding 21)', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.useRealTimers(); vi.clearAllMocks(); useSessionStore.setState({ sessions: [] }) })

  const WORDS = /^Services: (all running|off|unknown|starting|restarting|degraded|fallback|down)$/i
  const cases: Array<[string, () => void, string]> = [
    ['running', () => mockApi(mkRows(['hooks', 'listening'], ['mcp', 'listening'])), 'Services: all running'],
    ['degraded', () => mockApi(mkRows(['hooks', 'listening'], ['logging', 'degraded'])), 'Services: degraded'],
    ['down', () => mockApi(mkRows(['hooks', 'crashed'])), 'Services: down'],
    ['all off', () => mockApi(mkRows(['hooks', 'stopped'], ['logging', 'stopped'])), 'Services: off'],
    // Moved (STAT40): was 'a helper that needs you: "Services: needs you"'; it is not Services' to say.
    ['a helper that needs you', () => mockHelperApi(mkRows(['hooks', 'listening'], HELPER_ROW('listening')), [added({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false })], []), 'Services: all running'],
  ]
  for (const [name, arrange, want] of cases) {
    it(`${name}: "${want}"`, async () => {
      arrange()
      const r = await renderPillHeld({ open: false, onOpen: () => {} })
      unmount = r.unmount
      const tip = titleOf(r.container) ?? ''
      expect(tip).toBe(want)
      expect(tip).toMatch(WORDS)
      expect(tip).not.toMatch(/service:|utility-process|far-box|hooks/i)
    })
  }
})
