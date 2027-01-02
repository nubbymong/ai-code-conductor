// @vitest-environment jsdom
/**
 * One card for each machine on a bad day (2.1.3-beta.43, #850): what the drawing does not show and must still be there,
 * in both views, on made-up machines:
 *  - a machine that does not answer: its word, its reason and its one action in the card, its mark dim; its figures
 *    stay with the time they were read and its curves stop where the reports did; with nothing ever read, dashes and the
 *    sessions by name, never "reachable";
 *  - a helper that gives no usage (before 0.4.0) or no report: the sessions by name with dashes, and the words for it;
 *    nothing is asked twice;
 *  - a service that needs the user: its reason and its action, in Simple under this computer's card;
 *  - tabs a helper keeps running with no window attached: "Kept: ..." once;
 *  - before the first answer: every line at its place with no figure, and no dash, no 0 and no error;
 *  - how everything stands: it never says all running over a card or a row that needs the user or is on its way.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createHash } from 'crypto'
import {
  createInitialHealth, HELPER_HEALTH_READ_EVERY_MS, HELPER_HEALTH_RECONNECT_MS, type AppUsage, type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot,
  type MachineUsage, type ServiceHealth,
} from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { remoteIdsKnown } from '../../helpers/remote-ids-known'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useLatestHelperCards } from '../../../src/renderer/components/services/latestHelperCards'
import { helperCards, SERVICES_MACHINES_EVERY_READS } from '../../../src/renderer/components/services/servicesModel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const BOX = 'dev-build-0001'
const sidOfTab = (tab: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${tab}`).digest('hex').slice(0, 30)
const HELD = 'pt' + '1'.repeat(30)

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null, stoppedReporting: false,
    ...over,
  }
}
const HISTORY = { cpu: [10, 20, 30], mem: [60 * MB, 62 * MB, 63 * MB] }
const here = () => machine({ id: 'this-computer', holders: 1, answered: 1, held: 1, cpu: 40, mem: 63 * MB, up: 600, started: NOW - 600_000, version: [0, 4, 0], readAt: NOW - 1_000, history: HISTORY })
const box = (over: Partial<HelperHealthMachine> = {}) => machine({ id: BOX, holders: 1, answered: 1, held: 1, cpu: 0, mem: 7 * MB, up: 600, started: NOW - 600_000, version: [0, 4, 0], readAt: NOW - 1_000, history: HISTORY, ...over })
const snapshot = (b: HelperHealthMachine = box(), capturedAt = NOW): HelperHealthSnapshot => ({ capturedAt, since: NOW - 86_400_000, machines: [here(), b] })

const STATUS = (): MachineStatus => ({
  id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.0' },
  sessions: [{ id: HELD, kind: 'plain', label: 'held one', startedAt: NOW - 1000, attached: true, tabOpen: true, tabId: 'tab-alpha' }],
  system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' },
}) as MachineStatus

const view = (over: Partial<RemoteMachineView> = {}): RemoteMachineView => ({
  did: BOX, hostName: 'Build box', kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, label: 'saved', name: 'saved', target: 'dev@build-box:22',
  checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.4.0', inUse: 1, lastSeen: NOW - 3_600_000,
  ...over,
}) as RemoteMachineView

const SERVICE = (id: string, label: string, over: Partial<ServiceHealth> = {}): ServiceHealth =>
  ({ ...createInitialHealth(id, label, 'utility-process'), state: 'listening', pid: 4242, startedAt: NOW - 600_000, ...over }) as ServiceHealth
const diag = (hooks: Partial<ServiceHealth> = {}): DiagnosticsSnapshot => ({
  capturedAt: NOW,
  services: [
    SERVICE('hooks', 'Hooks gateway', { port: 19334, ...hooks }), SERVICE('logging', 'Transcripts'), SERVICE('tokenomics', 'Tokenomics'),
    SERVICE('watchdog', 'Watchdog', { host: 'in-process' }), SERVICE('mcp', 'MCP server', { host: 'in-process', port: 19333 }),
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' } as ServiceHealth,
  ],
})

const APP: AppUsage = { at: NOW, main: { cpu: 100, mem: 100 * MB }, window: { cpu: 100, mem: 100 * MB }, gpu: { cpu: 100, mem: 100 * MB }, started: NOW - 600_000 }
const USAGE: Record<string, MachineUsage> = {
  'this-computer': { machine: 'this-computer', at: NOW, helper: { cpu: 40, mem: 63 * MB }, sessions: [{ session: HELD, cpu: 20, mem: 268 * MB }] },
  [BOX]: { machine: BOX, at: NOW + 1_000, helper: { cpu: 10, mem: 13 * MB }, sessions: [{ session: sidOfTab('tab-build'), cpu: 30, mem: 212 * MB }] },
}

interface Mock {
  helpers: ReturnType<typeof vi.fn>
  appUsage: ReturnType<typeof vi.fn>
  machineUsage: ReturnType<typeof vi.fn>
  restart: ReturnType<typeof vi.fn>
}
function mockApi(o: { snap?: HelperHealthSnapshot; views?: RemoteMachineView[]; diag?: DiagnosticsSnapshot; status?: MachineStatus; usage?: (key: string) => Promise<MachineUsage> } = {}): Mock {
  const api: Mock = {
    helpers: vi.fn().mockResolvedValue(o.snap ?? snapshot()),
    appUsage: vi.fn().mockResolvedValue(APP),
    machineUsage: vi.fn(o.usage ?? (async (key: string) => USAGE[key])),
    restart: vi.fn().mockResolvedValue({ ok: true }),
  }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(o.diag ?? diag()), restart: api.restart, onUpdate: vi.fn(() => () => {}),
      helpers: api.helpers, appUsage: api.appUsage, machineUsage: api.machineUsage,
    },
    machines: { status: vi.fn().mockResolvedValue(o.status ?? STATUS()), runSelfTest: vi.fn().mockResolvedValue({ ok: true }), remote: { state: vi.fn().mockResolvedValue({ machines: o.views ?? [view()] }), check: vi.fn().mockResolvedValue({ ok: true }) } },
    debug: { openFolder: vi.fn().mockResolvedValue('') },
  }
  return api
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null
async function settle(): Promise<void> {
  await act(async () => { await remoteIdsKnown() })
  // Without the timers: a test with fake ones moves them itself.
  for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve() })
}
type View = 'simple' | 'advanced'
const VIEWS: readonly View[] = ['simple', 'advanced']
async function render(v: View): Promise<HTMLElement> {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, servicesView: v }, updateSettings: vi.fn() as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {}, onOpenMachine: () => {} })) })
  await settle()
  return container
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const q = (c: ParentNode, sel: string) => c.querySelector(sel) as HTMLElement | null
const all = (c: ParentNode, sel: string) => Array.from(c.querySelectorAll(sel)) as HTMLElement[]
const card = (c: ParentNode, did = BOX) => q(c, `.svc-card[data-helper="${did}"]`)!
const byId = (c: ParentNode, id: string) => q(c, `[data-testid="${id}"]`)
/** A card's figures block (shut and out of sight in Simple, there all the same). */
const block = (c: ParentNode, part: string, slug = 'build-box') => byId(c, `svc-helper-${slug}-usage-${part}`)!
const lines = (el: ParentNode) => all(el, '.svc-use-r').map((r) => [text(q(r, '.svc-use-l, .svc-use-n')), text(q(r, '[data-cell="cpu"]')), text(q(r, '[data-cell="mem"]'))])
const stats = (c: ParentNode, did = BOX) => all(card(c, did), '[data-stats] > :not(.svc-sep)').map((el) => text(el))
const standing = (c: ParentNode) => text(byId(c, 'services-standing'))
const tick = async (ms = HELPER_HEALTH_READ_EVERY_MS) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }); await settle() }

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false })
  vi.setSystemTime(NOW)
  // What a test read of a machine is kept beside the cards: each case starts with nothing read.
  useLatestHelperCards.setState({ cards: null, last: new Map() })
  useSessionStore.setState({
    sessions: [
      { id: 'tab-alpha', label: 'App Dev', color: '#c071e0', sessionType: 'local' },
      { id: 'tab-build', label: 'Build tab', color: '#34b39a', sessionType: 'ssh', remoteDid: BOX, sshConfig: { host: 'build-box', port: 22, username: 'dev' } },
    ] as any,
  })
})

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  useSessionStore.setState({ sessions: [] })
})

describe.each(VIEWS)('a machine that does not answer (%s)', (v) => {
  it('it read once, then its link goes: unreachable with its reason and Reconnect; its figures keep their time and its curves stop where the reports did', async () => {
    const api = mockApi()
    const c = await render(v)
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '0.1%', '13 MB']])
    const read = text(block(c, 'time'))
    const curve = q(card(c), '[data-testid="services-spark-cpu"] .sp-line')!.getAttribute('d')
    expect(stats(c)).toEqual(['1 session', '0.4% CPU', '225 MB', 'reachable'])
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect([text(q(card(c), '.svc-st')), card(c).getAttribute('data-tone')]).toEqual(['reconnecting', 'busy'])
    expect(standing(c)).toBe('reconnecting')
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW + HELPER_HEALTH_RECONNECT_MS + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    const x = card(c)
    expect([text(q(x, '.svc-st')), x.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(standing(c)).toBe('unreachable')
    expect(q(x, '[data-testid="machine-mark"]')!.getAttribute('data-dim')).toBe('true')
    expect(text(q(x, '[data-reason]'))).toMatch(/^Last seen /)
    expect(text(q(x, '[data-testid="services-card-action-build-box"]'))).toBe('Reconnect')
    // The line under the system line is the reason's now, and says no figure of then.
    expect(x.hasAttribute('data-why')).toBe(true)
    expect(stats(c)).toEqual(['1 session'])
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '0.1%', '13 MB']])
    expect(text(block(c, 'time'))).toBe(read)
    expect(q(x, '[data-testid="services-spark-cpu"] .sp-line')!.getAttribute('d')).toBe(curve)
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === BOX)).toHaveLength(1)
  })

  it('lost while the page was open, then shut and opened again: its figures, their time and its curve are there', async () => {
    const api = mockApi()
    const c = await render(v)
    const read = text(block(c, 'time'))
    const curve = q(card(c), '[data-testid="services-spark-cpu"] .sp-line')!.getAttribute('d')
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW + HELPER_HEALTH_RECONNECT_MS + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    // Shut: the title bar unmounts the panel once it has faded.
    await act(async () => { root!.unmount() })
    container!.remove()
    const again = await render(v)
    expect(card(again).getAttribute('data-tone')).not.toBe('ok')
    expect(lines(block(again, 'helper'))).toEqual([['Helper', '0.1%', '13 MB']])
    expect(lines(block(again, 'sessions'))).toEqual([['Sessions', '0.3%', '212 MB'], ['Build tab', '0.3%', '212 MB']])
    expect(text(block(again, 'time'))).toBe(read)
    expect(block(again, 'time').closest('.svc-use')!.hasAttribute('data-reading')).toBe(false)
    expect(q(card(again), '[data-testid="services-spark-cpu"] .sp-line')!.getAttribute('d')).toBe(curve)
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === BOX)).toHaveLength(1)
  })

  it('a read fails just before its link goes: the last figures that were read stand, under their time, then and when opened again', async () => {
    const api = mockApi()
    const c = await render(v)
    const drawn = (at: HTMLElement) => [lines(block(at, 'helper')), lines(block(at, 'sessions')), text(block(at, 'time'))]
    const good = drawn(c)
    expect(good[0]).toEqual([['Helper', '0.1%', '13 MB']])
    api.machineUsage.mockImplementation(async (key: string) => (key === BOX ? { machine: BOX, at: NOW + 60_000, helper: { cpu: null, mem: null }, sessions: [{ session: sidOfTab('tab-build'), cpu: null, mem: null }] } : USAGE[key]))
    await act(async () => { q(card(c), '.svc-top .svc-dots')!.click() })
    await settle()
    await act(async () => { (document.querySelector('[role="menuitem"]') as HTMLElement).click() })
    await settle()
    // While the link is up, what was read last is what is drawn: the failed read, as dashes.
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '-', '-']])
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect(drawn(c)).toEqual(good)
    await shutPage()
    expect(drawn(await render(v))).toEqual(good)
  })

  it('lost for good: its tab, ended and still open, is named with its colour beside the kept figures and with none; a tab that never started is not', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    const never = { id: 'tab-never', label: 'Never', color: '#34b39a', sessionType: 'ssh', remoteDid: BOX, sshConfig: { host: 'build-box', port: 22, username: 'dev' }, ptyExited: true, neverStarted: true }
    useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions.map((s) => (s.id === 'tab-build' ? { ...s, ptyExited: true } : s)), never] as any })
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, lostAt: NOW - 1_000, history: { cpu: [], mem: [] } }), NOW + 60_000))
    ;(window as any).electronAPI.machines.remote.state.mockResolvedValue({ machines: [view({ inUse: 0 })] })
    const named = (at: HTMLElement) => all(block(at, 'sessions'), '[data-session]').map((r) => [text(q(r, '.svc-use-n')), r.style.getPropertyValue('--own') !== ''])
    let c = await render(v)
    expect(text(q(card(c), '.svc-st'))).toBe('unreachable')
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '0.3%', '212 MB'], ['Build tab', '0.3%', '212 MB']])
    expect(named(c)).toEqual([['Build tab', true]])
    await shutPage()
    useLatestHelperCards.setState({ cards: null, last: new Map() })
    c = await render(v)
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '-', '-'], ['Build tab', '-', '-']])
    expect(named(c)).toEqual([['Build tab', true]])
  })

  it('opened while it is away, then its link comes back: what was kept stands, not dimmed, while the first read since is under way', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW + HELPER_HEALTH_READ_EVERY_MS))
    const c = await render(v)
    const drawn = () => [lines(block(c, 'helper')), lines(block(c, 'sessions')), text(block(c, 'time'))]
    const kept = drawn()
    expect(kept[0]).toEqual([['Helper', '0.1%', '13 MB']])
    api.machineUsage.mockImplementation((key: string) => (key === BOX ? new Promise<MachineUsage>(() => {}) : Promise.resolve(USAGE[key])))
    api.helpers.mockResolvedValue(snapshot())
    await tick()
    expect(card(c).getAttribute('data-tone')).toBe('ok')
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === BOX)).toHaveLength(2)
    expect(drawn()).toEqual(kept)
    expect(block(c, 'time').closest('.svc-use')!.hasAttribute('data-reading')).toBe(false)
  })

  it('opened again with its link up, nothing kept stands in: no figure until the read answers', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    api.machineUsage.mockImplementation(() => new Promise<MachineUsage>(() => {}))
    const c = await render(v)
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '', '']])
    expect(text(block(c, 'time'))).toBe('')
  })

  it('a kept report says its age by the clock, whenever the reports the page holds were read', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    vi.setSystemTime(NOW + 7_200_000)
    api.helpers.mockResolvedValue(snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), NOW))
    const c = await render(v)
    expect(text(block(c, 'helper'))).toContain('Report2h')
  })

  it('what was kept of a machine goes when the machine is removed', async () => {
    mockApi()
    await render(v)
    expect(useLatestHelperCards.getState().last?.has(BOX)).toBe(true)
    ;(window as any).electronAPI.machines.remote.state.mockResolvedValue({ machines: [] })
    for (let i = 0; i < SERVICES_MACHINES_EVERY_READS; i++) await tick()
    expect(useLatestHelperCards.getState().last?.has(BOX)).toBe(false)
  })

  it('nothing was ever read of it: a dash in each figure of its helper and its sessions, the session by name, and not reachable', async () => {
    const api = mockApi({ snap: snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: null, history: { cpu: [], mem: [] } })), views: [view({ reachable: false, lastCheck: { at: NOW - 60_000, ok: false, detail: 'no route to host' }, lastCheckData: 'no route to host' })] })
    const c = await render(v)
    const x = card(c)
    expect([text(q(x, '.svc-st')), x.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(text(q(x, '[data-reason]'))).toContain('no route to host')
    expect(stats(c)).toEqual(['1 session'])
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '-', '-']])
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '-', '-'], ['Build tab', '-', '-']])
    expect(text(block(c, 'time'))).toBe('-')
    expect(api.machineUsage.mock.calls.map((k) => k[0])).toEqual(['this-computer'])
    expect(x.textContent).not.toMatch(/\breachable\b(?<!un)/)
  })
})

/** The page shut: the title bar unmounts the panel once it has faded. */
async function shutPage(): Promise<void> {
  await act(async () => { root!.unmount() })
  container!.remove()
}

/** The user closes every tab the usual way, two hours on: nothing is held, nothing is linked, the app's own figures are new. */
const LATER = NOW + 7_200_000
function closeEveryTab(api: Mock): void {
  vi.setSystemTime(LATER)
  useSessionStore.setState({ sessions: [] })
  api.helpers.mockResolvedValue({ capturedAt: LATER, since: NOW - 86_400_000, machines: [machine({ id: 'this-computer', linkedAt: NOW }), machine({ id: BOX, linkedAt: NOW })] })
  api.appUsage.mockResolvedValue({ ...APP, at: LATER })
  const w = window as any
  w.electronAPI.machines.status.mockResolvedValue({ ...STATUS(), sessions: [] })
  w.electronAPI.machines.remote.state.mockResolvedValue({ machines: [view({ inUse: 0, lastSeen: LATER })] })
}

/** A card with nothing there: a dash in each figure, no session line, no curve. */
function expectNothingThere(c: HTMLElement, did: string, slug: string): void {
  expect(lines(block(c, 'helper', slug))).toEqual([['Helper', '-', '-']])
  expect(lines(block(c, 'sessions', slug))).toEqual([['Sessions', '-', '-']])
  expect(q(card(c, did), '[data-testid="services-spark-cpu"]')).toBeNull()
}

describe.each(VIEWS)('a machine that is here again with nothing there (%s)', (v) => {
  it('an added machine: read once, the page shut, its tabs closed, opened again: dashes, no curve and no old time; nothing comes back when it is lost later', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    closeEveryTab(api)
    let c = await render(v)
    expect([text(q(card(c), '.svc-st')), stats(c)]).toEqual(['healthy', ['0 sessions', 'reachable']])
    expectNothingThere(c, BOX, 'build-box')
    expect(text(block(c, 'time'))).toBe('-')
    await shutPage()
    ;(window as any).electronAPI.machines.remote.state.mockResolvedValue({ machines: [view({ inUse: 0, reachable: false, lastCheck: { at: LATER, ok: false } })] })
    c = await render(v)
    expect(text(q(card(c), '.svc-st'))).toBe('unreachable')
    expectNothingThere(c, BOX, 'build-box')
  })

  it('this computer: read once, the page shut, its tabs closed, opened again: dashes, no curve, and the app\'s own read time; nothing comes back when its helper fails later', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    closeEveryTab(api)
    let c = await render(v)
    expectNothingThere(c, 'this-computer', 'this-computer')
    expect(stats(c, 'this-computer')).toEqual(['0 sessions', '3.0% CPU', '300 MB'])
    const at = new Date(LATER)
    expect(text(block(c, 'time', 'this-computer'))).toBe([at.getHours(), at.getMinutes(), at.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':'))
    await shutPage()
    ;(window as any).electronAPI.serviceHealth.get.mockResolvedValue({ capturedAt: LATER, services: [SERVICE('logging', 'Transcripts'), { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'crashed' } as ServiceHealth] })
    c = await render(v)
    expect(text(q(card(c, 'this-computer'), '.svc-st'))).toBe('failed')
    expectNothingThere(c, 'this-computer', 'this-computer')
  })
})

describe.each(VIEWS)('what is kept is drawn for a machine that is away, and no other (%s)', (v) => {
  it('one with a link draws nothing kept: no report from before, and no tab that has ended', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    api.helpers.mockResolvedValue(snapshot(box({ answered: 0, older: 1, held: 0, cpu: null, mem: null })))
    api.machineUsage.mockImplementation((key: string) => Promise.resolve(key === BOX ? { machine: BOX, at: NOW, helper: { cpu: null, mem: null }, sessions: [] } : USAGE[key]))
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.map((s) => (s.id === 'tab-build' ? { ...s, ptyExited: true } : s)) as any })
    const c = await render(v)
    expect(text(block(c, 'helper'))).not.toContain('Report')
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '-', '-']])
  })

  it('one with no link and nothing there draws nothing kept, also before the first answers', async () => {
    mockApi()
    await render(v)
    await shutPage()
    ;(window as any).electronAPI.machines.remote.state.mockReturnValue(new Promise(() => {}))
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== 'tab-build') })
    useLatestHelperCards.setState({ cards: helperCards({ helpers: snapshot(box({ holders: 0, answered: 0, held: 0, linkedAt: NOW })), status: STATUS(), machines: [view({ inUse: 0 })] }) })
    const c = await render(v)
    expect(card(c).getAttribute('data-tone')).not.toBe('needs')
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '', '']])
  })
})

/** Check now, from a card's menu. */
async function checkNow(c: HTMLElement, did = BOX): Promise<void> {
  await act(async () => { q(card(c, did), '.svc-top .svc-dots')!.click() })
  await settle()
  await act(async () => { (document.querySelector('[role="menuitem"]') as HTMLElement).click() })
  await settle()
}
const unlinkedBox = (at: number) => snapshot(box({ holders: 0, answered: 0, held: 0, cpu: null, mem: null, linkedAt: NOW, history: { cpu: [], mem: [] } }), at)
/** From here a machine's read is asked and never answers. */
const stallReadOf = (api: Mock, did: string) => api.machineUsage.mockImplementation((key: string) => (key === did ? new Promise<MachineUsage>(() => {}) : Promise.resolve(USAGE[key])))

describe.each(VIEWS)('a link that comes back while the page is open (%s)', (v) => {
  it('a good read, a failed one, the link lost and back: what stood stays while the new read is under way, and the line counts no report from the old one', async () => {
    const api = mockApi()
    const c = await render(v)
    const drawn = () => [lines(block(c, 'helper')), lines(block(c, 'sessions')), text(block(c, 'time'))]
    const good = drawn()
    api.machineUsage.mockImplementation(async (key: string) => (key === BOX ? { machine: BOX, at: NOW + 60_000, helper: { cpu: null, mem: null }, sessions: [{ session: sidOfTab('tab-build'), cpu: null, mem: null }] } : USAGE[key]))
    await checkNow(c)
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '-', '-']])
    api.helpers.mockResolvedValue(unlinkedBox(NOW + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect(drawn()).toEqual(good)
    stallReadOf(api, BOX)
    api.helpers.mockResolvedValue(snapshot(box(), NOW + 2 * HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect(card(c).getAttribute('data-tone')).toBe('ok')
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === BOX)).toHaveLength(3)
    expect(drawn()).toEqual(good)
    expect(stats(c).join(' | ')).not.toContain('no report')
  })

  it('its only tab closed and a new one opened: nothing of the closed tab comes back while the new read is under way', async () => {
    const api = mockApi()
    const c = await render(v)
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '0.3%', '212 MB'], ['Build tab', '0.3%', '212 MB']])
    const others = useSessionStore.getState().sessions.filter((s) => s.id !== 'tab-build')
    useSessionStore.setState({ sessions: others })
    api.helpers.mockResolvedValue(unlinkedBox(NOW + HELPER_HEALTH_READ_EVERY_MS))
    ;(window as any).electronAPI.machines.remote.state.mockResolvedValue({ machines: [view({ inUse: 0 })] })
    // The machines' list is read each third time: the closed tab is counted out of the machine then.
    for (let i = 0; i < SERVICES_MACHINES_EVERY_READS; i++) await tick()
    expectNothingThere(c, BOX, 'build-box')
    stallReadOf(api, BOX)
    useSessionStore.setState({ sessions: [...others, { id: 'tab-next', label: 'Next tab', color: '#34b39a', sessionType: 'ssh', remoteDid: BOX, sshConfig: { host: 'build-box', port: 22, username: 'dev' } }] as any })
    api.helpers.mockResolvedValue(snapshot(box(), NOW + 2 * HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect(card(c).getAttribute('data-tone')).toBe('ok')
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '', '']])
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '', ''], ['Next tab', '', '']])
    expect(text(block(c, 'time'))).toBe('')
    expect(stats(c).join(' | ')).not.toMatch(/CPU|MB/)
  })

  it('this computer\'s link comes with its figures not yet read: blank until they are, and its line never the app alone', async () => {
    const api = mockApi({ snap: { capturedAt: NOW, since: NOW - 86_400_000, machines: [machine({ id: 'this-computer' }), box()] }, status: { ...STATUS(), sessions: [] } as MachineStatus })
    const c = await render(v)
    expect(stats(c, 'this-computer').join(' | ')).toContain('CPU')
    stallReadOf(api, 'this-computer')
    api.helpers.mockResolvedValue(snapshot(box(), NOW + HELPER_HEALTH_READ_EVERY_MS))
    await tick()
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === 'this-computer')).toHaveLength(1)
    expect(lines(block(c, 'helper', 'this-computer'))).toEqual([['Helper', '', '']])
    expect(lines(block(c, 'app', 'this-computer'))[0]).toEqual(['App', '3.0%', '300 MB'])
    expect(stats(c, 'this-computer').join(' | ')).not.toMatch(/CPU|MB/)
  })
})

/** This computer's helper holds no link now. */
const awayHere = () => ({ capturedAt: NOW + HELPER_HEALTH_READ_EVERY_MS, since: NOW - 86_400_000, machines: [machine({ id: 'this-computer' }), box()] })

describe.each(VIEWS)('this computer, opened while its helper is away (%s)', (v) => {
  it('keeps what was kept of it while the status is late to answer', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    api.helpers.mockResolvedValue(awayHere())
    let answer: (s: MachineStatus) => void = () => {}
    ;(window as any).electronAPI.machines.status.mockReturnValue(new Promise<MachineStatus>((done) => { answer = done }))
    const c = await render(v)
    await act(async () => { answer(STATUS()) })
    await settle()
    expect(lines(block(c, 'helper', 'this-computer'))).toEqual([['Helper', '0.4%', '63 MB']])
  })

  it('is still reading until the app\'s own figures come, whatever is kept of its helper', async () => {
    const api = mockApi()
    await render(v)
    await shutPage()
    api.helpers.mockResolvedValue(awayHere())
    api.appUsage.mockImplementation(() => new Promise<AppUsage>(() => {}))
    const c = await render(v)
    expect(lines(block(c, 'helper', 'this-computer'))).toEqual([['Helper', '0.4%', '63 MB']])
    expect(block(c, 'time', 'this-computer').closest('.svc-use')!.hasAttribute('data-reading')).toBe(true)
    expect(lines(block(c, 'app', 'this-computer'))[0]).toEqual(['App', '', ''])
  })
})

describe.each(VIEWS)('this computer\'s helper stops while the page is open (%s)', (v) => {
  it('its card checked again keeps the helper\'s and sessions\' last figures, under their time', async () => {
    const api = mockApi()
    const c = await render(v)
    const drawn = () => [lines(block(c, 'helper', 'this-computer')), lines(block(c, 'sessions', 'this-computer')), text(block(c, 'time', 'this-computer'))]
    const before = drawn()
    expect(before[0]).toEqual([['Helper', '0.4%', '63 MB']])
    api.helpers.mockResolvedValue({ capturedAt: NOW + HELPER_HEALTH_READ_EVERY_MS, since: NOW - 86_400_000, machines: [machine({ id: 'this-computer' }), box()] })
    await tick()
    const own = card(c, 'this-computer')
    await act(async () => { q(own, '.svc-top .svc-dots')!.click() })
    await settle()
    await act(async () => { (document.querySelector('[role="menuitem"]') as HTMLElement).click() })
    await settle()
    // This computer's card was read again (the app's figures), with no helper to ask.
    expect(api.appUsage).toHaveBeenCalledTimes(2)
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === 'this-computer')).toHaveLength(1)
    expect(drawn()).toEqual(before)
  })
})

describe.each(VIEWS)('this computer\'s link goes and comes back while the page is open (%s)', (v) => {
  const here4 = 'this-computer'
  const drawnHere = (c: HTMLElement) => [lines(block(c, 'helper', here4)), lines(block(c, 'sessions', here4)), text(block(c, 'time', here4))]
  const linkBack = (api: Mock) => api.helpers.mockResolvedValue(snapshot(box(), NOW + 2 * HELPER_HEALTH_READ_EVERY_MS))
  /** The only session here closes and the helper's link goes with it. */
  function closeOnlySession(api: Mock): void {
    useSessionStore.setState({ sessions: useSessionStore.getState().sessions.filter((s) => s.id !== 'tab-alpha') })
    ;(window as any).electronAPI.machines.status.mockResolvedValue({ ...STATUS(), sessions: [] })
    api.helpers.mockResolvedValue(awayHere())
  }

  it('a good read, a failed one, the link lost and back: what stood stays while the new read is under way', async () => {
    const api = mockApi()
    const c = await render(v)
    const good = drawnHere(c)
    expect(good[0]).toEqual([['Helper', '0.4%', '63 MB']])
    api.machineUsage.mockImplementation(async (key: string) => (key === here4 ? { machine: here4, at: NOW + 60_000, helper: { cpu: null, mem: null }, sessions: [{ session: HELD, cpu: null, mem: null }] } : USAGE[key]))
    await checkNow(c, here4)
    expect(lines(block(c, 'helper', here4))).toEqual([['Helper', '-', '-']])
    api.helpers.mockResolvedValue(awayHere())
    await tick()
    expect(drawnHere(c)).toEqual(good)
    stallReadOf(api, here4)
    linkBack(api)
    await tick()
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === here4)).toHaveLength(3)
    expect(drawnHere(c)).toEqual(good)
  })

  it('its only session closed, then a new one: nothing of the closed one comes back while the new read is under way', async () => {
    const api = mockApi()
    const c = await render(v)
    expect(lines(block(c, 'helper', here4))).toEqual([['Helper', '0.4%', '63 MB']])
    closeOnlySession(api)
    await tick()
    expectNothingThere(c, here4, here4)
    stallReadOf(api, here4)
    linkBack(api)
    await tick()
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === here4)).toHaveLength(2)
    expect(lines(block(c, 'helper', here4))).toEqual([['Helper', '', '']])
    expect(lines(block(c, 'sessions', here4))).toEqual([['Sessions', '', '']])
  })

  it('its link lost while its read is under way: the late answer does not come back with the link', async () => {
    let answer: (u: MachineUsage) => void = () => {}
    const api = mockApi({ usage: (key) => (key === here4 ? new Promise<MachineUsage>((done) => { answer = done }) : Promise.resolve(USAGE[key])) })
    const c = await render(v)
    closeOnlySession(api)
    await tick()
    await act(async () => { answer(USAGE[here4]) })
    await settle()
    expectNothingThere(c, here4, here4)
    stallReadOf(api, here4)
    linkBack(api)
    await tick()
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === here4)).toHaveLength(2)
    expect(lines(block(c, 'helper', here4))).toEqual([['Helper', '', '']])
    expect(lines(block(c, 'sessions', here4))).toEqual([['Sessions', '', '']])
  })
})

describe.each(VIEWS)('a helper that gives no figures (%s)', (v) => {
  it('before 0.4.0 it answers no usage: the sessions by name with dashes, the line says how many gave none, and nothing is asked twice', async () => {
    const api = mockApi({
      snap: snapshot(box({ answered: 0, older: 1, held: 0, cpu: null, mem: null, up: null, started: null, version: [0, 2, 0], readAt: null, history: { cpu: [], mem: [] } })),
      usage: async (key) => (key === BOX ? { machine: BOX, at: NOW, helper: { cpu: null, mem: null }, sessions: [] } : USAGE[key]),
    })
    const c = await render(v)
    await tick()
    await tick()
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '-', '-'], ['Build tab', '-', '-']])
    expect(stats(c)).toEqual(['1 session', '1 no report', 'reachable'])
    expect(q(block(c, 'helper'), '[data-no-report]')).not.toBeNull()
    expect(api.machineUsage.mock.calls.filter((k) => k[0] === BOX)).toHaveLength(1)
  })

  it('only some of its holders answer: the others are counted beside the figures', async () => {
    mockApi({
      snap: snapshot(box({ holders: 3, answered: 1, older: 2, held: 1 })),
      usage: async (key) => (key === BOX ? { ...USAGE[BOX] } : USAGE[key]),
    })
    const c = await render(v)
    expect(stats(c)).toEqual(['3 sessions', '0.4% CPU', '225 MB', '2 no report', 'reachable'])
  })
})

describe.each(VIEWS)('"no report" counts only the sessions the line counts (%s)', (v) => {
  it('a second tab with no link yet is not one of them: it keeps its line of dashes in the block', async () => {
    useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions, { id: 'tab-two', label: 'Second tab', color: '#34b39a', sessionType: 'ssh', remoteDid: BOX, sshConfig: { host: 'build-box', port: 22, username: 'dev' } }] as any })
    mockApi({ views: [view({ inUse: 2 })] })
    const c = await render(v)
    expect(stats(c)).toEqual(['1 session', '0.4% CPU', '225 MB', 'reachable'])
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '0.3%', '212 MB'], ['Build tab', '0.3%', '212 MB'], ['Second tab', '-', '-']])
  })

  it('on this computer too: a session its status names that the line does not count is not said', async () => {
    const held = STATUS()
    mockApi({ status: { ...held, sessions: [...held.sessions, { id: 'pt' + '2'.repeat(30), kind: 'plain', label: 'not yet counted', startedAt: NOW, attached: true, tabOpen: true }] } as MachineStatus })
    const c = await render(v)
    expect(stats(c, 'this-computer').filter((x) => x.endsWith('no report'))).toEqual([])
  })
})

describe.each(VIEWS)('a tab of an assistant this version does not have, on a machine\'s card (%s)', (v) => {
  it('is in no list of what runs there, started or not: it runs nothing', async () => {
    useSessionStore.setState({ sessions: [...useSessionStore.getState().sessions, { id: 'tab-theirs', label: 'Theirs', color: '#34b39a', sessionType: 'ssh', remoteDid: BOX, sshConfig: { host: 'build-box', port: 22, username: 'dev' }, provider: 'futureai' }] as any })
    mockApi()
    const c = await render(v)
    expect(lines(block(c, 'sessions')).map((line) => line[0])).toEqual(['Sessions', 'Build tab'])
  })
})

describe.each(VIEWS)('a service that needs the user (%s)', (v) => {
  it('its reason and its one action in its row, and the head says the word; no card says it', async () => {
    const api = mockApi({ diag: diag({ state: 'crashed', lastError: { message: 'exited with code 1', ts: NOW - 1000 }, pid: undefined, startedAt: undefined }) })
    const c = await render(v)
    await tick()
    const row = q(c, '[data-service-id="hooks"]')!
    expect(row.getAttribute('data-tone')).toBe('needs')
    expect(text(q(row, '[data-reason]'))).toContain('exited with code 1')
    const action = all(row, '.svc-why .svc-act')
    expect(action.map((b) => text(b))).toEqual(['Restart'])
    expect(standing(c)).toBe('down')
    expect(card(c, 'this-computer').getAttribute('data-tone')).toBe('ok')
    // In Simple it is shown under this computer's card, and no service that is well beside it.
    const rows = all(c, '[data-service-id]')
    expect(rows.map((r) => r.getAttribute('data-service-id'))).toEqual(v === 'simple' ? ['hooks'] : ['hooks', 'logging', 'tokenomics', 'watchdog', 'mcp'])
    expect(card(c, 'this-computer').contains(row)).toBe(true)
    // Shown, not only in the page: the card's fold that holds the row is open, in Simple too.
    expect(q(card(c, 'this-computer'), ':scope > .svc-fold')!.getAttribute('data-open')).toBe('true')
    await act(async () => { action[0].click() })
    await settle()
    expect(api.restart).toHaveBeenCalledWith('hooks')
  })

  it('a service not answering says today\'s words in the head and in its row', async () => {
    mockApi({ diag: diag({ state: 'not-answering' }) })
    const c = await render(v)
    expect(standing(c)).toBe('not answering')
    expect(text(q(q(c, '[data-service-id="hooks"]')!, '.svc-st'))).toBe('not answering')
  })
})

describe.each(VIEWS)('tabs a helper keeps running with no window (%s)', (v) => {
  const kept = (): MachineStatus => ({
    ...STATUS(),
    sessions: ['App Dev', 'Docs', 'Release notes', 'Demo'].map((label, i) => ({ id: 'ag' + String(i).repeat(30), kind: 'claude', label, startedAt: NOW - 5000, attached: false, tabOpen: true })),
  }) as MachineStatus

  it('"Kept" stands once, with their number and, in Advanced, the list under it in the Sessions block', async () => {
    mockApi({ status: kept() })
    const c = await render(v)
    const own = card(c, 'this-computer')
    const said = all(own, '[data-keeps]')
    expect(said.map((el) => text(el))).toEqual(['Kept: 4'])
    expect(!!said[0].closest('[data-testid="svc-helper-this-computer-usage-sessions"]')).toBe(v === 'advanced')
    expect(all(own, '[data-keeps-list] li').map((li) => text(li))).toEqual(v === 'advanced' ? ['App Dev', 'Docs', 'Release notes', 'Demo'] : [])
  })
})

describe.each(VIEWS)('before the first answer (%s)', (v) => {
  it('until the first answers, the cards the title bar read stand in: every machine is there from the start', async () => {
    const api = mockApi()
    api.helpers.mockReturnValue(new Promise(() => {}))
    ;(window as any).electronAPI.machines.remote.state.mockReturnValue(new Promise(() => {}))
    useLatestHelperCards.setState({ cards: helperCards({ helpers: snapshot(), status: STATUS(), machines: [view()] }) })
    const c = await render(v)
    expect(all(c, '.svc-card').map((x) => x.getAttribute('data-helper'))).toEqual(['this-computer', BOX])
  })

  it('every line stands at its place with no figure, dash, 0 or error; the card\'s line says its sessions alone', async () => {
    mockApi({ usage: () => new Promise<MachineUsage>(() => {}) })
    const c = await render(v)
    // 'reachable' is the last Check's word, not a figure: it stands from the start, so nothing moves when they come.
    expect(stats(c)).toEqual(['1 session', 'reachable'])
    expect(stats(c, 'this-computer')).toEqual(['1 session'])
    expect(lines(block(c, 'helper'))).toEqual([['Helper', '', '']])
    expect(lines(block(c, 'sessions'))).toEqual([['Sessions', '', ''], ['Build tab', '', '']])
    expect(text(block(c, 'time'))).toBe('')
    expect(c.querySelector('[role="progressbar"], .animate-spin')).toBeNull()
  })

  it('the first read of the services is still on its way: no word yet on how everything stands', async () => {
    mockApi()
    ;(globalThis as any).window.electronAPI.serviceHealth.get = vi.fn(() => new Promise(() => {}))
    const c = await render(v)
    expect(byId(c, 'services-standing')).toBeNull()
    expect(byId(c, 'services-counts')).toBeNull()
  })
})

describe.each(VIEWS)('how everything stands (%s)', (v) => {
  it('all well with one service asleep and one switched off: all running, with the counts', async () => {
    mockApi({
      diag: {
        capturedAt: NOW,
        services: [
          SERVICE('hooks', 'Hooks gateway', { state: 'stopped', pid: undefined, startedAt: undefined }),
          SERVICE('tokenomics', 'Tokenomics', { state: 'stopped', onDemand: true, pid: undefined, startedAt: undefined }),
          SERVICE('logging', 'Transcripts'),
        ],
      },
    })
    const c = await render(v)
    expect(standing(c)).toBe('all running')
    expect(text(byId(c, 'services-counts'))).toBe('3 services, 2 machines, 2 sessions')
  })

  it('a machine that cannot be reached beside a service that is down: the service comes first', async () => {
    mockApi({ diag: diag({ state: 'crashed' }), views: [view({ reachable: false, lastCheck: { at: NOW, ok: false } })], snap: snapshot(box({ holders: 0, answered: 0, held: 0, linkedAt: null })) })
    const c = await render(v)
    expect(standing(c)).toBe('down')
  })

  it('a service down for one second is said by the page at once', async () => {
    mockApi({ diag: diag({ state: 'crashed', stateSince: NOW - 1_000 } as Partial<ServiceHealth>) })
    const c = await render(v)
    expect(standing(c)).toBe('down')
  })

  it('this computer\'s helper failed: the head says so', async () => {
    mockApi({ status: { ...STATUS(), helper: { state: 'failed', detail: 'helper exited' } } as MachineStatus, snap: { capturedAt: NOW, since: NOW, machines: [machine({ id: 'this-computer' }), box()] }, diag: { capturedAt: NOW, services: [SERVICE('logging', 'Transcripts'), { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'crashed' } as ServiceHealth] } })
    const c = await render(v)
    expect(standing(c)).toBe('failed')
    expect(text(q(card(c, 'this-computer'), '.svc-st'))).toBe('failed')
  })
})
