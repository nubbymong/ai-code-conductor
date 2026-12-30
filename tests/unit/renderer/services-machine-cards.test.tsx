// @vitest-environment jsdom
/**
 * One card for each machine (2.1.3-beta.43, #850, the approved Services v2), on a made-up snapshot of this computer and two
 * machines:
 *  - every part of the drawing is in its card, in the drawing's order, once and only once on the page;
 *  - nothing the page of beta.42 showed is lost without a word: each of its figures is where this test says it is now, or is
 *    named by the list of what leaves the page.
 * Both reads of the figures (the app's own, and each machine's) are made as the page opens: no arrow, no press.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createHash } from 'crypto'
import {
  createInitialHealth, type AppUsage, type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot, type MachineUsage, type ServiceHealth,
} from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { remoteIdsKnown } from '../../helpers/remote-ids-known'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const sidOfTab = (tab: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${tab}`).digest('hex').slice(0, 30)
const HELD = (n: number) => 'pt' + String(n).repeat(30)

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null, stoppedReporting: false,
    ...over,
  }
}

function helpersSnap(): HelperHealthSnapshot {
  const history = { cpu: [10, 20, 30], mem: [60 * MB, 62 * MB, 63 * MB] }
  return {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [
      machine({ id: 'this-computer', holders: 2, answered: 2, held: 2, cpu: 40, mem: 63 * MB, up: 86_160, started: NOW - 86_160_000, errors: 3, version: [0, 4, 0], readAt: NOW - 9_000, history }),
      machine({ id: 'dev-build-0001', holders: 1, answered: 1, held: 1, cpu: 0, mem: 7 * MB, up: 80_760, started: NOW - 80_760_000, version: [0, 4, 0], readAt: NOW - 4_000, history }),
      machine({ id: 'dev-shop-0002', holders: 1, answered: 1, held: 1, cpu: 0, mem: 24 * MB, up: 162_000, started: NOW - 162_000_000, version: [0, 4, 0], readAt: NOW - 5_000, history }),
    ],
  }
}

function status(): MachineStatus {
  return {
    id: 'this-computer',
    name: 'This computer',
    helper: { state: 'ready', version: '0.4.0' },
    sessions: [
      { id: HELD(1), kind: 'plain', label: 'held one', startedAt: NOW - 1000, attached: true, tabOpen: true, tabId: 'tab-alpha' },
      { id: HELD(2), kind: 'plain', label: 'held two', startedAt: NOW - 1000, attached: true, tabOpen: true, tabId: 'tab-beta' },
    ],
    system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' },
  } as MachineStatus
}

function view(over: Partial<RemoteMachineView> & { did: string }): RemoteMachineView {
  return {
    kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, label: 'saved', name: 'saved', target: 'dev@host:22',
    checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.4.0', inUse: 1,
    ...over,
  } as RemoteMachineView
}

const MACHINES = (): RemoteMachineView[] => [
  view({ did: 'dev-build-0001', hostName: 'Build box' }),
  view({ did: 'dev-shop-0002', kind: 'macos', os: 'macOS 15', arch: 'arm64', hostName: 'Shop site' }),
]

const SERVICE = (id: string, label: string, over: Partial<ServiceHealth> = {}): ServiceHealth =>
  ({ ...createInitialHealth(id, label, 'utility-process'), state: 'listening', pid: 4242, startedAt: NOW - 77_280_000, ...over }) as ServiceHealth

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    SERVICE('hooks', 'Hooks gateway', { port: 19334 }),
    SERVICE('logging', 'Transcripts'),
    SERVICE('tokenomics', 'Tokenomics', { state: 'stopped', onDemand: true, pid: undefined, startedAt: undefined }),
    SERVICE('watchdog', 'Watchdog', { host: 'in-process' }),
    SERVICE('mcp', 'MCP server', { host: 'in-process', port: 19333 }),
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' } as ServiceHealth,
  ],
  week: [{ cause: 'config-manager.save', times: 9, ms: 120_000 }],
  weekTotal: { times: 16, ms: 202_000 },
  freezes: [{ kind: 'main', at: NOW - 1000, ms: 1200, what: 'config-manager.save', short: 'save', report: 'report one' }],
}

const APP: AppUsage = { at: NOW + 1_000, main: { cpu: 130, mem: 377 * MB }, window: { cpu: 210, mem: 950 * MB }, gpu: { cpu: 60, mem: 647 * MB }, started: NOW - 77_280_000 }

const USAGE: Record<string, MachineUsage> = {
  'this-computer': { machine: 'this-computer', at: NOW + 2_000, helper: { cpu: 40, mem: 63 * MB }, sessions: [{ session: HELD(2), cpu: 20, mem: 268 * MB }, { session: HELD(1), cpu: 180, mem: 412 * MB }] },
  'dev-build-0001': { machine: 'dev-build-0001', at: NOW + 3_000, helper: { cpu: 0, mem: 7 * MB }, sessions: [{ session: sidOfTab('tab-build'), cpu: 30, mem: 212 * MB }] },
  'dev-shop-0002': { machine: 'dev-shop-0002', at: NOW + 4_000, helper: { cpu: 0, mem: 24 * MB }, sessions: [{ session: sidOfTab('tab-shop'), cpu: 10, mem: 338 * MB }] },
}

let api: { appUsage: ReturnType<typeof vi.fn>; machineUsage: ReturnType<typeof vi.fn> }

function mockApi(): void {
  api = { appUsage: vi.fn().mockResolvedValue(APP), machineUsage: vi.fn(async (key: string) => USAGE[key]) }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(DIAG),
      restart: vi.fn().mockResolvedValue({ ok: true }),
      onUpdate: vi.fn(() => () => {}),
      helpers: vi.fn().mockResolvedValue(helpersSnap()),
      appUsage: api.appUsage,
      machineUsage: api.machineUsage,
    },
    machines: { status: vi.fn().mockResolvedValue(status()), runSelfTest: vi.fn().mockResolvedValue({ ok: true }), remote: { state: vi.fn().mockResolvedValue({ machines: MACHINES() }), check: vi.fn().mockResolvedValue({ ok: true }) } },
    debug: { openFolder: vi.fn().mockResolvedValue('') },
  }
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null

async function settle(): Promise<void> {
  await act(async () => { await remoteIdsKnown() })
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)) })
}
async function render(view: 'simple' | 'advanced'): Promise<HTMLElement> {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, servicesView: view }, updateSettings: vi.fn() as never })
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
const byId = (c: ParentNode, id: string) => q(c, `[data-testid="${id}"]`)
/** The element is after `before` in document order (the order it is read in). */
const follows = (before: Element, after: Element) => !!(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING)
function inOrder(...els: Array<Element | null>): void {
  for (const el of els) expect(el).not.toBeNull()
  for (let i = 1; i < els.length; i++) expect(follows(els[i - 1]!, els[i]!), `part ${i + 1} is not after part ${i}`).toBe(true)
}

beforeEach(() => {
  useSessionStore.setState({
    sessions: [
      { id: 'tab-alpha', label: 'App Dev', color: '#c071e0', sessionType: 'local' },
      { id: 'tab-beta', label: 'Demo Project', color: '#9bbf4e', sessionType: 'local' },
      { id: 'tab-build', label: 'Build tab', color: '#34b39a', sessionType: 'ssh', remoteDid: 'dev-build-0001', sshConfig: { host: 'build-box', port: 22, username: 'dev' } },
      { id: 'tab-shop', label: 'Shop tab', color: '#3a6ff0', sessionType: 'ssh', remoteDid: 'dev-shop-0002', sshConfig: { host: 'shop-site', port: 22, username: 'dev' } },
    ] as any,
  })
  mockApi()
})

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.clearAllMocks()
  useSessionStore.setState({ sessions: [] })
})

describe('the head of the page (Advanced)', () => {
  it('the two views, how everything stands with its counts, Open logs folder, then the menu', async () => {
    const c = await render('advanced')
    const head = q(c, '.svc-head')!
    inOrder(byId(head, 'services-view-simple'), byId(head, 'services-view-advanced'), byId(head, 'services-standing'), byId(head, 'services-counts'), byId(head, 'services-open-logs'), byId(head, 'services-panel-menu'))
    expect(text(byId(head, 'services-standing'))).toBe('all running')
    expect(text(byId(head, 'services-counts'))).toBe('5 services, 3 machines, 4 sessions')
    expect(text(byId(head, 'services-open-logs'))).toBe('Open logs folder')
  })
})

describe('one card for each machine, this computer first', () => {
  it('with no added machine the panel says so (its two columns are all there is); with one it does not', async () => {
    ;(window as any).electronAPI.machines.remote.state.mockResolvedValue({ machines: [] })
    const solo = await render('advanced')
    expect(byId(solo, 'services-panel')!.hasAttribute('data-solo')).toBe(true)
    await act(async () => { root!.unmount() })
    container!.remove()
    mockApi()
    const two = await render('advanced')
    expect(byId(two, 'services-panel')!.hasAttribute('data-solo')).toBe(false)
  })

  it('both reads are made as the page opens: the app\'s once, and one for each machine', async () => {
    await render('advanced')
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    expect(api.machineUsage.mock.calls.map((x) => x[0]).sort()).toEqual(['dev-build-0001', 'dev-shop-0002', 'this-computer'])
  })

  it('this computer\'s card, then each machine by its name, and no section of services or of helpers', async () => {
    const c = await render('advanced')
    expect(all(c, '.svc-card').map((el) => [el.getAttribute('data-helper'), text(q(el, '.svc-name'))])).toEqual([
      ['this-computer', 'This computer'], ['dev-build-0001', 'Build box'], ['dev-shop-0002', 'Shop site'],
    ])
    expect(all(c, 'section')).toEqual([])
    expect(all(c, '[data-testid$="-expand"]')).toEqual([])
  })

  it('this computer\'s card holds the drawing\'s parts in order: name, pill, dots, system, what it spends, the figures, the services, the week', async () => {
    const c = await render('advanced')
    const card = byId(c, 'services-helper-local')!
    const top = q(card, '.svc-top')!
    inOrder(q(top, '.svc-name'), q(top, '.svc-st'), q(top, '.svc-dots'))
    inOrder(top, q(card, '[data-system]'), q(card, '[data-stats]'), byId(card, 'svc-helper-this-computer-usage-head'), byId(card, 'svc-helper-this-computer-usage-app'),
      byId(card, 'svc-helper-this-computer-usage-helper'), byId(card, 'svc-helper-this-computer-usage-sessions'), byId(card, 'services-rows'), byId(card, 'services-week'))
    expect(text(q(card, '.svc-st'))).toBe('healthy')
    expect(text(q(card, '[data-system]'))).toBe('Windows 11 · x86-64 · helper 0.4.0')
    expect(text(q(card, '[data-stats]'))).toBe('2 sessions, 6.4% CPU, 2.7 GB')
  })

  it('the figures: when they were read, then the app, the helper and the sessions, each with CPU and memory', async () => {
    const c = await render('advanced')
    const card = byId(c, 'services-helper-local')!
    const rows = (group: string) => all(byId(card, `svc-helper-this-computer-usage-${group}`)!, '.svc-use-r').map((r) => [text(q(r, '.svc-use-l, .svc-use-n')), text(q(r, '[data-cell="cpu"]')), text(q(r, '[data-cell="mem"]'))])
    expect(text(byId(card, 'svc-helper-this-computer-usage-head'))).toMatch(/^Read ?\d\d:\d\d:\d\d ?CPU ?Memory$/)
    expect(rows('app')).toEqual([['App', '4.0%', '1.9 GB'], ['main', '1.3%', '377 MB'], ['window', '2.1%', '950 MB'], ['GPU', '0.6%', '647 MB']])
    expect(rows('helper')).toEqual([['Helper', '0.4%', '63 MB']])
    // The sidebar's order (App Dev first), whatever order main read them in.
    expect(rows('sessions')).toEqual([['Sessions', '2.0%', '680 MB'], ['App Dev', '1.8%', '412 MB'], ['Demo Project', '0.2%', '268 MB']])
    const app = byId(card, 'svc-helper-this-computer-usage-app')!
    inOrder(q(app, '.svc-use-r'), q(app, '.svc-kv'), q(app, '[data-app-started]'))
    expect(text(q(app, '.svc-kv'))).toBe('Up21h 28m')
    expect(text(q(app, '[data-app-started]'))).toMatch(/^Started \d{1,2} [A-Z][a-z]{2} \d\d:\d\d$/)
    const helper = byId(card, 'svc-helper-this-computer-usage-helper')!
    inOrder(q(helper, '.svc-use-r'), byId(helper, 'services-spark-cpu'), byId(helper, 'services-spark-mem'), q(helper, '.svc-kv'), q(helper, '[data-started]'))
    expect(all(helper, '.svc-kv .svc-k').map(text)).toEqual(['Up', 'Errors', 'Report'])
    expect(all(helper, '.svc-kv .svc-v').map(text)).toEqual(['23h 56m', '3', '9s'])
  })

  it('the services stand on this computer\'s card: five rows, each with its port, pill, menu and figures; the week is at the foot', async () => {
    const c = await render('advanced')
    const card = byId(c, 'services-helper-local')!
    const rows = all(byId(card, 'services-rows')!, '.svc-row')
    expect(rows.map((r) => r.getAttribute('data-service-id'))).toEqual(['hooks', 'logging', 'tokenomics', 'watchdog', 'mcp'])
    for (const r of rows) {
      inOrder(q(r, '.svc-name'), q(r, '.svc-st'), q(r, '.svc-dots'), q(r, '[data-counters]'))
    }
    expect(rows.map((r) => text(q(r, '.svc-port')))).toEqual([':19334', '', '', '', ':19333'])
    expect(text(byId(card, 'services-week'))).toContain('This week')
    expect(text(byId(card, 'services-week'))).toContain('Times16')
    expect(text(byId(card, 'services-week'))).toContain('Length3m 22s')
    expect(byId(card, 'services-week-copy')).not.toBeNull()
    // Nothing on a card opens at a press: the row and the card are no buttons.
    expect([card, ...rows].map((el) => el.getAttribute('role'))).toEqual(['group', 'group', 'group', 'group', 'group', 'group'])
    expect([card, ...rows].map((el) => el.getAttribute('tabindex'))).toEqual(new Array(6).fill(null))
  })

  it('a machine\'s card holds its own parts in the same order, with no app and no services', async () => {
    const c = await render('advanced')
    const card = q(c, '[data-helper="dev-build-0001"]')!
    const top = q(card, '.svc-top')!
    inOrder(q(top, '.svc-name'), q(top, '.svc-st'), q(top, '.svc-dots'))
    inOrder(top, q(card, '[data-system]'), q(card, '[data-stats]'), byId(card, 'svc-helper-build-box-usage-head'), byId(card, 'svc-helper-build-box-usage-helper'), byId(card, 'svc-helper-build-box-usage-sessions'))
    expect(text(q(card, '[data-stats]'))).toBe('1 session, 0.3% CPU, 219 MB, reachable')
    expect(byId(card, 'svc-helper-build-box-usage-app')).toBeNull()
    expect(byId(card, 'services-rows')).toBeNull()
    expect(byId(card, 'services-week')).toBeNull()
    const rows = all(byId(card, 'svc-helper-build-box-usage-sessions')!, '.svc-use-r').map((r) => [text(q(r, '.svc-use-l, .svc-use-n')), text(q(r, '[data-cell="cpu"]')), text(q(r, '[data-cell="mem"]'))])
    expect(rows).toEqual([['Sessions', '0.3%', '212 MB'], ['Build tab', '0.3%', '212 MB']])
  })

  it('every part is on the page once: no test id twice, no service row twice, no session line twice', async () => {
    const c = await render('advanced')
    const ids = all(c, '[data-testid]').map((el) => el.getAttribute('data-testid')!).filter((id) => !id.startsWith('services-spark') && id !== 'services-helper-machine' && id !== 'machine-mark')
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
    expect(all(c, '[data-service-id]').map((el) => el.getAttribute('data-service-id'))).toEqual(['hooks', 'logging', 'tokenomics', 'watchdog', 'mcp'])
    for (const name of ['App Dev', 'Demo Project', 'Build tab', 'Shop tab']) {
      expect(all(c, '.svc-use-n').filter((el) => text(el) === name), name).toHaveLength(1)
    }
    for (const word of ['App', 'This week', 'Services']) {
      expect(all(c, '.svc-use-l, .svc-label-t').filter((el) => text(el) === word), word).toHaveLength(1)
    }
  })
})

/** Every test id the page of beta.42 drew (read from its three files at that release: the panel, its parts and its usage
 *  block), and where each thing stands now, or the row of the list of what leaves the page that names it. */
const LEFT = {
  arrows: 'The arrows that open what the app or a machine uses',
  pty: 'PTY integrity',
  eventLog: 'Event log, and Show log in the menus',
  freezes: 'Freezes today, one line each with Copy',
  weekRows: 'This week\'s rows by cause, with New and Raised',
  watchdog: 'Session Watchdog',
} as const
const WAS: ReadonlyArray<readonly [string, { now: string } | { left: string; gone: string }]> = [
  ['services-panel', { now: '[data-testid="services-panel"]' }],
  ['services-view-simple', { now: '[data-testid="services-view-simple"]' }],
  ['services-view-advanced', { now: '[data-testid="services-view-advanced"]' }],
  ['services-note', { now: '[data-testid="services-note"]' }],
  ['services-panel-menu', { now: '[data-testid="services-panel-menu"]' }],
  ['svc-main-scroll', { now: '[data-testid="svc-main-scroll"]' }],
  // The App section's head: the services are on this computer's card now, under their own label.
  ['svc-app-head', { now: '[data-testid="services-helper-local"] .svc-label-t' }],
  ['svc-app-expand', { left: LEFT.arrows, gone: '[data-testid="svc-app-expand"]' }],
  ['svc-app-usage', { now: '[data-testid="services-helper-local"] [data-testid="svc-helper-this-computer-usage-app"]' }],
  ['services-helper-local', { now: '[data-testid="services-helper-local"]' }],
  ['services-helper-machine', { now: '[data-testid="services-helper-machine"]' }],
  ['svc-helper-<slug>-expand', { left: LEFT.arrows, gone: '[data-testid="svc-helper-build-box-expand"]' }],
  // The word "Helper" before a card's figures: the card's line is the whole machine's now, and the helper has its block.
  ['svc-helper-<slug>-stats-who', { now: '[data-testid="svc-helper-build-box-usage-helper"] .svc-use-l' }],
  ['svc-helper-<slug>-usage', { now: '[data-testid="svc-helper-build-box-usage"]' }],
  ['svc-helper-<slug>-usage-head', { now: '[data-testid="svc-helper-build-box-usage-head"]' }],
  ['svc-helper-<slug>-usage-time', { now: '[data-testid="svc-helper-build-box-usage-time"]' }],
  ['svc-helper-<slug>-usage-rows', { now: '[data-testid="svc-helper-build-box-usage-rows"]' }],
  ['svc-helper-<slug>-usage-helper', { now: '[data-testid="svc-helper-build-box-usage-helper"]' }],
  ['svc-helper-<slug>-usage-sessions', { now: '[data-testid="svc-helper-build-box-usage-sessions"]' }],
  ['services-spark-cpu', { now: '[data-testid="svc-helper-build-box-usage-helper"] [data-testid="services-spark-cpu"]' }],
  ['services-spark-mem', { now: '[data-testid="svc-helper-build-box-usage-helper"] [data-testid="services-spark-mem"]' }],
  ['services-state-<id>', { now: '[data-testid="services-state-hooks"]' }],
  ['services-week', { now: '[data-testid="services-helper-local"] [data-testid="services-week"]' }],
  ['services-advanced', { left: LEFT.watchdog, gone: '[data-testid="services-advanced"]' }],
  ['services-advanced (PTY)', { left: LEFT.pty, gone: 'section[aria-label="PTY integrity"]' }],
  ['services-freezes', { left: LEFT.freezes, gone: '[data-testid="services-freezes"]' }],
  ['services-freezes-copy', { left: LEFT.freezes, gone: '[data-testid="services-freezes-copy"]' }],
  ['services-week (rows)', { left: LEFT.weekRows, gone: '[role="table"][aria-label="This week"]' }],
  ['services-log', { left: LEFT.eventLog, gone: '[data-testid="services-log"]' }],
]

describe('nothing the page showed is lost without a word', () => {
  it('each figure of beta.42\'s page is where the table says, or the table names the row under which it left', async () => {
    const c = await render('advanced')
    for (const [was, where] of WAS) {
      if ('now' in where) expect(q(c, where.now), `${was} is not at ${where.now}`).not.toBeNull()
      else {
        expect(Object.values(LEFT), was).toContain(where.left)
        expect(q(c, where.gone), `${was} is still on the page`).toBeNull()
      }
    }
  })
})

describe('Simple: one small card for each machine', () => {
  it('name, pill, menu, system and one line of figures; every block shut and out of sight, no week', async () => {
    const c = await render('simple')
    const cards = all(c, '.svc-card')
    expect(cards.map((el) => text(q(el, '.svc-name')))).toEqual(['This computer', 'Build box', 'Shop site'])
    expect(cards.map((el) => text(q(el, '[data-stats]')))).toEqual([
      '2 sessions, 6.4% CPU, 2.7 GB', '1 session, 0.3% CPU, 219 MB, reachable', '1 session, 0.1% CPU, 362 MB, reachable',
    ])
    // What Advanced shows stays in each card, shut and unseen, so the switch of view eases it in and out.
    expect(all(c, '.svc-card > [data-fold="more"]').map((f) => f.getAttribute('data-open'))).toEqual(['false', 'false', 'false'])
    expect([...all(c, '.svc-use'), ...all(c, '.svc-row')].map((el) => window.getComputedStyle(el).visibility)).toEqual(new Array(3 + 5).fill('hidden'))
    expect(byId(c, 'services-week')).toBeNull()
    expect(text(byId(c, 'services-standing'))).toBe('all running')
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    expect(api.machineUsage).toHaveBeenCalledTimes(3)
  })
})
