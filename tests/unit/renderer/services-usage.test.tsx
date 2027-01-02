// @vitest-environment jsdom
/**
 * What the app and each machine use, in the Services overlay (2.1.3-beta.36, lane SVB; one card for each machine since
 * 2.1.3-beta.43, #850, the approved Services v2):
 *
 *  - opening the page makes one read for each card, in both views; this computer's also reads the app's own; nothing
 *    polls, and switching the view reads nothing again;
 *  - the blocks stand at once with every line and no figure; a card's figures and their time arrive together;
 *  - closing and opening is a new read; a read still under way when the page closes is dropped; Check now reads that
 *    card again, its figures standing until the new answer;
 *  - a machine lost while its read is under way: the read is dropped; one that has read keeps its figures and its
 *    curves under the time they were read; its link back gets a read of its own;
 *  - a figure that was not read is a dash; a session no holder answered for (no link) is a line of dashes, and the
 *    totals add what answered;
 *  - the sessions are named as the sidebar names them, with its colour: this computer's through its held sessions, a
 *    machine's by the helper's id of each remote tab (the same SHA-256 main makes);
 *  - the usage code holds no timer of any kind; the no-sentence check holds.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  createInitialHealth, type AppUsage, type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot, type MachineUsage, type ServiceHealth,
} from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { remoteHeldId } from '../../../src/renderer/components/services/useUsageRead'
import { addUsage, appUsageGroups, machineUsageGroups, terminalName, uniqueSlugs, usageCells, usageTimeText } from '../../../src/renderer/components/services/servicesModel'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { remoteIdsKnown } from '../../helpers/remote-ids-known'
import { clearSpawned, markSpawned } from '../../../src/renderer/ptyTracker'
import { useLatestHelperCards } from '../../../src/renderer/components/services/latestHelperCards'
import { sentencesIn } from './no-sentence-harness'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const LOCAL_SID = 'pt' + '1'.repeat(30)
const OTHER_SID = 'pt' + '2'.repeat(30)

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null,
    ...over,
  }
}

function helpersSnap(remoteOk = true): HelperHealthSnapshot {
  return {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [
      machine({ id: 'this-computer', holders: 2, answered: 2, held: 2, cpu: 30, mem: 76 * MB, up: 1000, started: NOW - 1_000_000, version: [0, 4, 0], readAt: NOW - 1000 }),
      ...(remoteOk ? [machine({ id: 'dev-lab-0001', holders: 1, answered: 1, held: 1, cpu: 0, mem: 13 * MB, up: 500, started: NOW - 500_000, version: [0, 4, 0], readAt: NOW - 1000 })] : []),
    ],
  }
}

function status(): MachineStatus {
  return {
    id: 'this-computer',
    name: 'This computer',
    helper: { state: 'ready', version: '0.4.0' },
    sessions: [
      { id: LOCAL_SID, kind: 'plain', label: 'held one', startedAt: NOW - 1000, attached: true, tabOpen: true, tabId: 'tab-alpha' },
      { id: OTHER_SID, kind: 'plain', label: 'held two', startedAt: NOW - 1000, attached: false, tabOpen: true, tabId: 'tab-beta' },
    ],
    system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' },
  } as MachineStatus
}

const MACHINES = (): RemoteMachineView[] => [{
  did: 'dev-lab-0001', kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, label: 'lab config', name: 'lab config', hostName: 'lab-box',
  target: 'dev@lab-box:22', checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.4.0', inUse: 1,
} as RemoteMachineView]

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening', port: 43909, pid: 4242, startedAt: NOW - 5_000_000 },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' } as ServiceHealth,
  ],
  log: [],
}

const APP: AppUsage = { at: NOW + 6_021_000, main: { cpu: 60, mem: 360 * MB }, window: { cpu: 120, mem: 340 * MB }, gpu: { cpu: null, mem: 108 * MB }, started: NOW - 60_000 }

interface Deferred<T> { promise: Promise<T>; resolve: (v: T) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

interface Api {
  appUsage: ReturnType<typeof vi.fn>
  machineUsage: ReturnType<typeof vi.fn>
  helpers: ReturnType<typeof vi.fn>
  /** The reads asked, in turn, each still to be answered. */
  appReads: Deferred<AppUsage>[]
  machineReads: Array<{ key: string; d: Deferred<MachineUsage> }>
}

function mockApi(opts: { helpers?: () => HelperHealthSnapshot; machines?: () => RemoteMachineView[]; diag?: DiagnosticsSnapshot; status?: () => MachineStatus } = {}): Api {
  const api: Api = {
    appReads: [],
    machineReads: [],
    appUsage: vi.fn(() => { const d = deferred<AppUsage>(); api.appReads.push(d); return d.promise }),
    machineUsage: vi.fn((key: string) => { const d = deferred<MachineUsage>(); api.machineReads.push({ key, d }); return d.promise }),
    helpers: vi.fn(async () => (opts.helpers ?? helpersSnap)()),
  }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(opts.diag ?? DIAG),
      restart: vi.fn().mockResolvedValue({ ok: true }),
      onUpdate: vi.fn(() => () => {}),
      helpers: api.helpers,
      appUsage: api.appUsage,
      machineUsage: api.machineUsage,
    },
    machines: { status: vi.fn().mockResolvedValue((opts.status ?? status)()), runSelfTest: vi.fn().mockResolvedValue({ ok: true }), remote: { state: vi.fn().mockResolvedValue({ machines: (opts.machines ?? MACHINES)() }), check: vi.fn().mockResolvedValue({ ok: true }) } },
  }
  return api
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null

async function settle(): Promise<void> {
  await act(async () => { await remoteIdsKnown() })
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
}
async function render(): Promise<HTMLElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {} })) })
  await settle()
  return container
}
async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
const q = (c: HTMLElement, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const cells = (el: Element | null | undefined) => [text(el?.querySelector('[data-cell="cpu"]')), text(el?.querySelector('[data-cell="mem"]'))]
async function advanced(c: HTMLElement): Promise<void> { await click(q(c, 'services-view-advanced')) }
async function rerender(open: boolean): Promise<void> {
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {} })) })
  await settle()
}
const LAB = 'dev-lab-0001'
const reads = (api: Api, key: string) => api.machineReads.filter((r) => r.key === key)
const heldId = (id: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
const usageOf = (machineKey: string, over: Partial<MachineUsage> = {}): MachineUsage => ({ machine: machineKey, at: NOW, helper: { cpu: 30, mem: 76 * MB }, sessions: [], ...over })
/** Answers the newest read of a machine (and, for this computer, the app's read it goes with). */
async function land(api: Api, key: string, over: Partial<MachineUsage> = {}): Promise<void> {
  await act(async () => {
    if (key === 'this-computer') api.appReads[api.appReads.length - 1].resolve(APP)
    const all = reads(api, key)
    all[all.length - 1].d.resolve(usageOf(key, over))
  })
  await settle()
}
const sessionLines = (c: HTMLElement, slug: string, kind: 's' | 'm' = 's') => Array.from(c.querySelectorAll(`[data-testid^="svc-helper-${slug}-usage-sessions-${kind}"]`)) as HTMLElement[]
const names = (list: HTMLElement[]) => list.map((l) => text(l.querySelector('.svc-use-n')))

beforeEach(() => {
  // What a test read of a machine is kept beside the cards: each case starts with nothing read.
  useLatestHelperCards.setState({ cards: null, last: new Map() })
  useSessionStore.setState({
    sessions: [
      { id: 'tab-alpha', label: 'App Dev', color: '#c071e0', sessionType: 'local' },
      { id: 'tab-beta', label: 'Docs Site', customName: 'Docs', color: '#9bbf4e', sessionType: 'local' },
      { id: 'tab-remote', label: 'Lab Tab', color: '#34b39a', sessionType: 'ssh', remoteDid: 'dev-lab-0001', sshConfig: { host: 'lab-box', port: 22, username: 'dev' } },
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
  clearSpawned('tab-remote-partner')
})

describe('one read for each card, as the page opens', () => {
  it('both views read: the app once and each linked machine once; switching the view reads nothing again, and nothing polls', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    const api = mockApi()
    const c = await render()
    expect(c.querySelector('[role="dialog"]')?.getAttribute('data-view')).toBe('simple')
    expect([api.appUsage.mock.calls.length, api.machineUsage.mock.calls.map((x) => x[0])]).toEqual([1, ['this-computer', LAB]])
    await land(api, 'this-computer')
    await advanced(c)
    await click(q(c, 'services-view-simple'))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await settle()
    expect([api.appUsage.mock.calls.length, api.machineUsage.mock.calls.length]).toEqual([1, 2])
  })

  it('the blocks are there in Simple, shut and out of sight, and open in Advanced, with no arrow to open them', async () => {
    mockApi()
    const c = await render()
    const blocks = Array.from(c.querySelectorAll('.svc-use'))
    expect(blocks).toHaveLength(2)
    const seen = (el: Element) => window.getComputedStyle(el).visibility !== 'hidden'
    expect(blocks.map(seen)).toEqual([false, false])
    await advanced(c)
    expect(Array.from(c.querySelectorAll('.svc-use'))).toEqual(blocks)
    expect(blocks.map(seen)).toEqual([true, true])
    expect(c.querySelector('[aria-label$="usage"], [title="Usage"]')).toBeNull()
  })

  it('a card stands at once with every line and no figure; its figures and their time arrive together', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const block = q(c, 'svc-helper-this-computer-usage')!
    expect(block.hasAttribute('data-reading')).toBe(true)
    expect(text(q(c, 'svc-helper-this-computer-usage-time'))).toBe('')
    expect(text(q(c, 'svc-helper-this-computer-usage-app-total'))).toBe('App')
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-main'))).toEqual(['', ''])
    expect(cells(q(c, 'svc-helper-this-computer-usage-helper-total'))).toEqual(['', ''])
    expect(text(c.querySelector('[data-helper="this-computer"] [data-stats]'))).toBe('2 sessions')
    // The app's answer alone draws nothing: the card's figures come together.
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-main'))).toEqual(['', ''])
    await act(async () => { reads(api, 'this-computer')[0].d.resolve(usageOf('this-computer')) })
    await settle()
    expect(block.hasAttribute('data-reading')).toBe(false)
    // The older of the two reads says how old they are.
    expect(text(q(c, 'svc-helper-this-computer-usage-time'))).toBe(usageTimeText(NOW))
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-total'))).toEqual(['1.8%', '808 MB'])
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-main'))).toEqual(['0.6%', '360 MB'])
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-window'))).toEqual(['1.2%', '340 MB'])
    // A figure that was not read is a dash.
    expect(cells(q(c, 'svc-helper-this-computer-usage-app-gpu'))).toEqual(['-', '108 MB'])
    expect(cells(q(c, 'svc-helper-this-computer-usage-helper-total'))).toEqual(['0.3%', '76 MB'])
  })

  it('a read that fails draws a dash in each figure, never a 0 or an error', async () => {
    const api = mockApi()
    api.machineUsage.mockImplementation((key: string) => (key === LAB ? Promise.reject(new Error('no link')) : new Promise(() => {})))
    const c = await render()
    await advanced(c)
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['-', '-'])
    // The line says the words alone: its one session gave no figure.
    expect(text(c.querySelector('[data-helper="dev-lab-0001"] [data-stats]'))).toBe('1 session, 1 no report, reachable')
    expect(text(c.querySelector('[role="dialog"]'))).not.toContain('no link')
  })

  it('a read that fails says how many sessions gave no report, on this computer as on another machine', async () => {
    const both = (): MachineStatus => ({ ...status(), sessions: status().sessions.map((s) => ({ ...s, attached: true })) })
    const api = mockApi({ status: both })
    api.appUsage.mockResolvedValue(APP)
    api.machineUsage.mockImplementation(() => Promise.reject(new Error('no link')))
    const c = await render()
    const line = (key: string) => text(c.querySelector('[data-helper="' + key + '"] [data-stats]'))
    expect(line('this-computer')).toBe('2 sessions, 1.8% CPU, 808 MB, 2 no report')
    expect(line(LAB)).toBe('1 session, 1 no report, reachable')
  })

  it('a tab the helper keeps with no window is said as Kept, and is not counted as one that gave no report', async () => {
    const one = (): HelperHealthSnapshot => ({ ...helpersSnap(), machines: helpersSnap().machines.map((m) => (m.id === 'this-computer' ? { ...m, holders: 1, answered: 1, held: 1 } : m)) })
    const api = mockApi({ helpers: one })
    const c = await render()
    await land(api, 'this-computer', { sessions: [{ session: LOCAL_SID, cpu: 20, mem: 268 * MB }] })
    const card = c.querySelector('[data-helper="this-computer"]') as HTMLElement
    expect(text(card.querySelector('[data-stats]'))).toBe('1 session, 2.3% CPU, 1.1 GB')
    expect(text(card.querySelector('[data-keeps]'))).toBe('Kept: held two')
  })

  it('closing and opening is a new read; the first read\'s late answer is not drawn', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await rerender(false)
    await rerender(true)
    expect([api.appUsage.mock.calls.length, reads(api, LAB).length]).toEqual([2, 2])
    await act(async () => { reads(api, LAB)[0].d.resolve(usageOf(LAB, { helper: { cpu: 990, mem: 990 * MB } })) })
    await settle()
    expect(q(c, 'svc-helper-lab-box-usage')!.hasAttribute('data-reading')).toBe(true)
    await land(api, LAB)
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['0.3%', '76 MB'])
  })

  it('closing keeps what was drawn until the panel is unmounted: nothing blanks as it fades', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await land(api, 'this-computer', { sessions: [{ session: LOCAL_SID, cpu: 20, mem: 268 * MB }, { session: OTHER_SID, cpu: 10, mem: 12 * MB }] })
    await land(api, LAB)
    const drawn = () => [
      text(c.querySelector('[data-helper="this-computer"] [data-stats]')),
      ...cells(q(c, 'svc-helper-this-computer-usage-app-total')),
      text(q(c, 'svc-helper-this-computer-usage-time')),
      ...cells(q(c, 'svc-helper-lab-box-usage-helper-total')),
      q(c, 'svc-helper-this-computer-usage')!.hasAttribute('data-reading'),
    ]
    const before = drawn()
    expect(before).toContain('1.8%')
    await rerender(false)
    expect(drawn()).toEqual(before)
  })

  it('a Check that ends while the page is shut reads nothing', async () => {
    const api = mockApi()
    let done!: (v: { ok: boolean }) => void
    ;(globalThis as any).window.electronAPI.machines.remote.check = vi.fn(() => new Promise<{ ok: boolean }>((r) => { done = r }))
    const c = await render()
    await advanced(c)
    await land(api, LAB)
    await click(c.querySelector('[data-helper="dev-lab-0001"] .svc-dots'))
    await click(document.querySelector('[role="menuitem"]'))
    await rerender(false)
    const asked = api.machineReads.length
    await act(async () => { done({ ok: true }) })
    await settle()
    expect(api.machineReads.length).toBe(asked)
  })

  it('Check now reads that card again, and only that card; its figures stand until the new answer', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await land(api, LAB)
    await click(c.querySelector('[data-helper="dev-lab-0001"] .svc-dots'))
    await click(document.querySelector('[role="menuitem"]'))
    expect([reads(api, LAB).length, reads(api, 'this-computer').length, api.appUsage.mock.calls.length]).toEqual([2, 1, 1])
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['0.3%', '76 MB'])
    expect(q(c, 'svc-helper-lab-box-usage')!.hasAttribute('data-reading')).toBe(false)
    await land(api, LAB, { helper: { cpu: 500, mem: 80 * MB } })
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['5.0%', '80 MB'])
  })

  it('a machine card: the helper then the sessions, named as the sidebar names them; a session with no link is a line of dashes', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    expect(api.machineUsage).toHaveBeenCalledWith('this-computer')
    expect(text(q(c, 'svc-helper-this-computer-usage-helper-total'))).toBe('Helper')
    expect(text(q(c, 'svc-helper-this-computer-usage-sessions-total'))).toBe('Sessions')
    // Under way, the block stands at its height: each session the app knows is a line, named, with no figure.
    const lines = () => sessionLines(c, 'this-computer')
    expect(names(lines())).toEqual(['App Dev', 'Docs'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    expect(lines()[0].style.getPropertyValue('--own')).not.toBe('')
    const reading = lines()[0]
    await land(api, 'this-computer', { sessions: [{ session: LOCAL_SID, cpu: 640, mem: 1.2 * 1024 * MB }] })
    // The answer fills the line in place; the second session, with no answer, is a line of dashes.
    expect(q(c, 'svc-helper-this-computer-usage-sessions-s0')).toBe(reading)
    expect(cells(q(c, 'svc-helper-this-computer-usage-helper-total'))).toEqual(['0.3%', '76 MB'])
    expect(cells(q(c, 'svc-helper-this-computer-usage-sessions-total'))).toEqual(['6.4%', '1.2 GB'])
    const s0 = q(c, 'svc-helper-this-computer-usage-sessions-s0')!
    expect(text(s0)).toContain('App Dev')
    expect(s0.style.getPropertyValue('--own')).not.toBe('')
    const m0 = q(c, 'svc-helper-this-computer-usage-sessions-m0')!
    expect(text(m0.querySelector('.svc-use-n'))).toBe('Docs')
    expect(cells(m0)).toEqual(['-', '-'])
  })

  it('another machine\'s sessions are named by the helper\'s id of each remote tab, its partner as its terminal', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await land(api, LAB, { sessions: [{ session: heldId('tab-remote'), cpu: 5, mem: 20 * MB }, { session: heldId('tab-remote-partner'), cpu: 1, mem: 4 * MB }, { session: heldId('tab-gone'), cpu: 1, mem: 1 * MB }] })
    // The tab, its partner terminal after it, then what no open tab names, by that word.
    expect(names(sessionLines(c, 'lab-box'))).toEqual(['Lab Tab', 'Lab Tab terminal', 'Session'])
    // The partner is never counted missing: only the tab itself would be.
    expect(sessionLines(c, 'lab-box', 'm')).toHaveLength(0)
  })

  it('another machine\'s read under way lists its tab and its partner terminal, named, with no figure; the answer fills them in place', async () => {
    // The partner terminal has been opened and runs: the app's record of spawned terminals holds it.
    markSpawned('tab-remote-partner')
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const lines = () => sessionLines(c, 'lab-box')
    expect(names(lines())).toEqual(['Lab Tab', 'Lab Tab terminal'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    const reading = lines()
    await land(api, LAB, { sessions: [{ session: heldId('tab-remote'), cpu: 5, mem: 20 * MB }, { session: heldId('tab-remote-partner'), cpu: 1, mem: 4 * MB }] })
    expect(lines()).toEqual(reading)
    expect(lines().map((l) => cells(l))).toEqual([['0.1%', '20 MB'], ['0.0%', '4 MB']])
  })

  it('a remote tab whose partner terminal was never opened lists only its tab while the read is under way, and after the answer', async () => {
    // A partner terminal starts when the user first opens it (App mounts it lazily), so most remote tabs have none:
    // the block must not open with a line for a terminal that does not run, and then lose it when the answer lands.
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const lines = () => sessionLines(c, 'lab-box')
    expect(names(lines())).toEqual(['Lab Tab'])
    const reading = lines()
    await land(api, LAB, { sessions: [{ session: heldId('tab-remote'), cpu: 5, mem: 20 * MB }] })
    expect(lines()).toEqual(reading)
    expect(lines().map((l) => cells(l))).toEqual([['0.1%', '20 MB']])
  })

  it('a partner terminal that was opened and has since ended is not listed while the read is under way', async () => {
    markSpawned('tab-remote-partner')
    clearSpawned('tab-remote-partner')
    mockApi()
    const c = await render()
    await advanced(c)
    expect(names(sessionLines(c, 'lab-box'))).toEqual(['Lab Tab'])
  })

  it('a machine with no session the app knows of lists none while the read is under way', async () => {
    mockApi({ machines: () => [{ ...MACHINES()[0], did: LAB, hostName: 'empty-box', label: 'empty-box', name: 'empty-box', target: 'dev@empty-box:22', inUse: 0 }] })
    useSessionStore.setState({ sessions: [] })
    const c = await render()
    await advanced(c)
    expect(sessionLines(c, 'empty-box')).toHaveLength(0)
    expect(text(q(c, 'svc-helper-empty-box-usage-sessions-total'))).toBe('Sessions')
  })
})

describe('a machine whose link comes and goes', () => {
  /** The next reports, a little past ten seconds on. */
  const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(10_600) }); await settle() }

  it('lost while its read is under way: the read is dropped, its figures say dashes, and its late answer is not drawn', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    let ok = true
    const api = mockApi({ helpers: () => helpersSnap(ok) })
    const c = await render()
    await advanced(c)
    ok = false
    await tick()
    expect(c.querySelector('[data-helper="dev-lab-0001"]')?.getAttribute('data-tone')).not.toBe('ok')
    expect(q(c, 'svc-helper-lab-box-usage')!.hasAttribute('data-reading')).toBe(false)
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['-', '-'])
    expect(text(q(c, 'svc-helper-lab-box-usage-time'))).toBe('-')
    expect(names(sessionLines(c, 'lab-box', 'm'))).toEqual(['Lab Tab'])
    await act(async () => { reads(api, LAB)[0].d.resolve(usageOf(LAB)) })
    await settle()
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['-', '-'])
    expect(reads(api, LAB)).toHaveLength(1)
  })

  it('lost after it read: it keeps its figures and curves under the time they were read, and says none on its line; its link back gets a read of its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    let ok = true
    const api = mockApi({ helpers: () => helpersSnap(ok) })
    const c = await render()
    await advanced(c)
    await land(api, LAB, { helper: { cpu: 10, mem: 13 * MB } })
    ok = false
    await tick()
    const card = () => c.querySelector('[data-helper="dev-lab-0001"]') as HTMLElement
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['0.1%', '13 MB'])
    expect(text(q(c, 'svc-helper-lab-box-usage-time'))).toBe(usageTimeText(NOW))
    expect(card().querySelector('[data-testid="services-spark-cpu"]')).not.toBeNull()
    expect(text(card().querySelector('[data-stats]'))).not.toMatch(/CPU|MB/)
    expect(reads(api, LAB)).toHaveLength(1)
    ok = true
    await tick()
    expect(reads(api, LAB)).toHaveLength(2)
  })
})

describe('each machine\'s count of processors, through the panel', () => {
  it('a usage row and its hover, a service\'s row, and a machine with no link are shares of their own machine\'s processors', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    let ok = true
    const counted = (): HelperHealthSnapshot => {
      const s = helpersSnap(ok)
      return { ...s, machines: s.machines.map((m) => ({ ...m, cpus: m.id === 'this-computer' ? 16 : 8 })) }
    }
    const api = mockApi({ helpers: counted, diag: { ...DIAG, services: [{ ...DIAG.services[0], measured: { cpuPercent: 48, sampledAt: NOW - 1000 } }, DIAG.services[1]] } })
    const c = await render()
    await advanced(c)
    await land(api, 'this-computer', { helper: { cpu: 3_200, mem: 76 * MB } })
    await land(api, LAB, { helper: { cpu: 400, mem: 13 * MB } })
    const cpu = (row: string) => {
      const cell = q(c, row)!.querySelector('[data-cell="cpu"]')!
      return [text(cell), cell.getAttribute('title')]
    }
    expect(cpu('svc-helper-this-computer-usage-app-total')).toEqual(['0.11%', '0.02 of 16 processors'])
    expect(cpu('svc-helper-this-computer-usage-helper-total')).toEqual(['2.0%', '0.32 of 16 processors'])
    expect(cpu('svc-helper-lab-box-usage-helper-total')).toEqual(['0.50%', '0.04 of 8 processors'])
    const measured = c.querySelector('[data-service-id="hooks"] [title^="Measured CPU"]')!
    expect([text(measured.querySelector('.svc-v')), measured.getAttribute('title')]).toEqual(['3.0%', 'Measured CPU, 0.48 of 16 processors'])
    ok = false
    await act(async () => { await vi.advanceTimersByTimeAsync(10_600) })
    await settle()
    expect(cpu('svc-helper-lab-box-usage-helper-total'), 'kept from the last read, on the count it was read on').toEqual(['0.50%', '0.04 of 8 processors'])
  })
})

describe('the model and the code', () => {
  it('a figure not read is a dash, and nothing before the answer; totals add what was read', () => {
    expect(usageCells(undefined)).toEqual({ cpu: '', mem: '' })
    expect(usageCells({ cpu: null, mem: null })).toEqual({ cpu: '-', mem: '-' })
    expect(usageCells({ cpu: 30, mem: 76 * MB })).toEqual({ cpu: '0.3%', cpuTitle: 'of one processor', mem: '76 MB' })
    expect(addUsage([{ cpu: null, mem: 1 }, { cpu: 5, mem: null }, null])).toEqual({ cpu: 5, mem: 1 })
    expect(addUsage([{ cpu: null, mem: null }])).toEqual({ cpu: null, mem: null })
    expect(appUsageGroups(null)[0].rows.map((r) => [r.name, r.cpu, r.mem])).toEqual([['App', '', ''], ['main', '', ''], ['window', '', ''], ['GPU', '', '']])
    expect(machineUsageGroups(null, () => null).map((g) => g.rows.length)).toEqual([1, 1])
  })

  it('a read under way lists the sessions the app knows as lines with no figure, in their order; the answer replaces them', () => {
    const known = [{ name: 'App Dev', color: '#c071e0' }, { name: 'App Dev terminal', color: '#c071e0' }]
    const under = machineUsageGroups(null, () => null, [], known)
    expect(under.map((g) => g.rows.length)).toEqual([1, 3])
    expect(under[1].rows.slice(1).map((r) => [r.key, r.kind, r.name, r.tip, r.color, r.cpu, r.mem])).toEqual([
      ['s0', 'session', 'App Dev', 'App Dev', '#c071e0', '', ''],
      ['s1', 'session', 'App Dev terminal', 'App Dev terminal', '#c071e0', '', ''],
    ])
    // Answered: main's lines only (and the dashes of a session nobody answered for), never the known list.
    const answered = machineUsageGroups({ machine: 'm', at: 1, helper: { cpu: 1, mem: 1 }, sessions: [{ session: 'a', cpu: 1, mem: 1 }] }, () => ({ name: 'App Dev' }), [{ name: 'Docs' }], known)
    expect(answered[1].rows.slice(1).map((r) => [r.key, r.name, r.cpu !== ''])).toEqual([['s0', 'App Dev', true], ['m0', 'Docs', true]])
  })

  it('a terminal has one name: its tab\'s, a partner terminal\'s with "terminal" after it; none for a tab that is not open', () => {
    const tabs = [{ id: 'tab-1', label: 'Tab one' }, { id: 'tab-2', label: 'Tab two', customName: ' Renamed ' }, { id: 'tab-3', label: '' }]
    expect(terminalName('tab-1', tabs)?.name).toBe('Tab one')
    expect(terminalName('tab-1-partner', tabs)?.name).toBe('Tab one terminal')
    expect(terminalName('tab-2', tabs)?.name).toBe('Renamed')
    expect(terminalName('tab-2-partner', tabs)?.name).toBe('Renamed terminal')
    expect(terminalName('tab-1-partner', tabs)?.tab).toBe(tabs[0])
    expect(terminalName('tab-9', tabs)).toBeNull()
    expect(terminalName('tab-9-partner', tabs)).toBeNull()
    // Command buttons v1: this computer's partner of a tab on another machine says where it runs.
    expect(terminalName('tab-1-partner-here', tabs)?.name).toBe('Tab one terminal · This computer')
    expect(terminalName('tab-1-partner-here', tabs)?.tab).toBe(tabs[0])
    expect(terminalName('tab-9-partner-here', tabs)).toBeNull()
    expect(terminalName('tab-3', tabs)).toBeNull()
  })

  it('the renderer\'s helper id of a remote tab is main\'s, byte for byte', async () => {
    for (const id of ['tab-remote', 'a', 'x'.repeat(128)]) {
      const want = 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
      expect(await remoteHeldId(id)).toBe(want)
    }
    const main = readFileSync(resolve(__dirname, '../../../src/main/remote-helper/session.ts'), 'utf8')
    expect(main).toContain("return `rm${createHash('sha256').update(`aicc-remote-session\\0${appPtyId}`, 'utf8').digest('hex').slice(0, 30)}`")
  })

  it('ids are unique: machines whose names read the same get -2, -3, each with its own block', async () => {
    expect(uniqueSlugs(['a', 'b', 'a', 'a', 'a-2'])).toEqual(['a', 'b', 'a-2', 'a-3', 'a-2-2'])
    const twin = (did: string, hostName: string): RemoteMachineView => ({ ...MACHINES()[0], did, hostName, label: hostName, name: hostName })
    mockApi({ machines: () => [twin('dev-twin-0001', 'Build Box'), twin('dev-twin-0002', 'build-box')] })
    const c = await render()
    await advanced(c)
    for (const id of ['svc-helper-build-box-usage', 'svc-helper-build-box-2-usage']) expect(c.querySelectorAll(`[data-testid="${id}"]`)).toHaveLength(1)
  })

  it('a tab that is gone leaves the helper-id cache: the ids are kept for the remote tabs open now', async () => {
    mockApi()
    const c = await render()
    await advanced(c)
    const had = remoteHeldId('tab-remote')
    expect(remoteHeldId('tab-remote')).toBe(had)
    await act(async () => { useSessionStore.setState({ sessions: [{ id: 'tab-alpha', label: 'App Dev', color: '#c071e0', sessionType: 'local' }] as any }) })
    await settle()
    expect(remoteHeldId('tab-remote')).not.toBe(had)
    void c
  })

  it('the Feature Guide names each dash a Usage can show, with its workaround', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'services')!.body.replace(/\s+/g, ' ')
    // A session on a helper before 0.4.0; one this window holds no link to; the console host and setsid gaps.
    expect(k).toContain("a session on a session helper earlier than 0.4.0 shows a line of dashes in a machine's Sessions block")
    expect(k).toContain('Workaround: restart that tab')
    expect(k).toContain('A session still running with no tab open in this window may show such a line too.')
    expect(k).toContain('Workaround: open its tab, then close and open Services.')
    expect(k).toContain('leaves out the console host Windows starts beside each terminal (conhost.exe)')
    expect(k).not.toMatch(/\u2014/)
  })

  it('the usage code holds no timer of any kind', () => {
    for (const file of ['src/renderer/components/services/useUsageRead.ts', 'src/renderer/components/services/MachineCard.tsx']) {
      const src = readFileSync(resolve(__dirname, '../../..', file), 'utf8')
      expect(src, file).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|requestIdleCallback/)
    }
  })

  it('the reads set no timer: answered, they leave as many timers as there were', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const before = vi.getTimerCount()
    await land(api, 'this-computer')
    await land(api, LAB)
    expect(vi.getTimerCount()).toBe(before)
  })

  it('no sentence in the open reads', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await land(api, 'this-computer', { sessions: [{ session: LOCAL_SID, cpu: 640, mem: 1.2 * 1024 * MB }] })
    expect(sentencesIn(c.querySelector('[role="dialog"]')!, ['App Dev', 'Docs', 'This computer', 'lab-box', 'AICC'])).toEqual([])
  })
})

describe('this computer\'s keepers (2.1.3-beta.38)', () => {
  // Sessions outlive the app (RECP3 PR 2): every keeper the helper on this
  // computer holds is a line of this computer's helper row, in the approved
  // Services v4 format: one a restored tab took back, named by its tab, and
  // one no tab shows (it outlived the app and its tab is not open), named by
  // its own label. Nothing else is added to the screen.
  const AGENT = 'ag' + 'a'.repeat(30)
  const KEPT = 'ag' + 'b'.repeat(30)
  const keepers = (): MachineStatus => ({
    ...status(),
    sessions: [
      { id: AGENT, kind: 'claude', label: 'App Dev', startedAt: NOW - 5000, attached: true, tabOpen: true, tabId: 'tab-alpha' },
      { id: KEPT, kind: 'claude', label: 'Release notes', startedAt: NOW - 4000, attached: false, tabOpen: false },
    ],
  } as MachineStatus)

  it('every keeper is a line on this computer\'s helper row, named by its tab or its own label, and nothing else is added', async () => {
    const api = mockApi({ status: keepers })
    const c = await render()
    await advanced(c)
    const lines = () => sessionLines(c, 'this-computer')
    // Under way: each keeper is a line, named, with no figure; a tab's first, what no open tab names last.
    expect(names(lines())).toEqual(['App Dev', 'Release notes'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    await land(api, 'this-computer', { sessions: [{ session: AGENT, cpu: 640, mem: 512 * MB }, { session: KEPT, cpu: 10, mem: 256 * MB }] })
    expect(lines().map((l) => [text(l.querySelector('.svc-use-n')), ...cells(l)])).toEqual([['App Dev', '6.4%', '512 MB'], ['Release notes', '0.1%', '256 MB']])
    expect(c.querySelectorAll('[data-testid^="svc-helper-this-computer-usage-sessions-m"]')).toHaveLength(0)
    expect(sentencesIn(c.querySelector('[role="dialog"]')!, ['App Dev', 'Release notes', 'Docs', 'This computer', 'lab-box', 'AICC'])).toEqual([])
  })

  it('a keeper whose holder did not answer the read is a line of dashes, still named', async () => {
    const api = mockApi({ status: keepers })
    const c = await render()
    await advanced(c)
    await land(api, 'this-computer', { sessions: [{ session: AGENT, cpu: 640, mem: 512 * MB }] })
    const missed = q(c, 'svc-helper-this-computer-usage-sessions-m0')!
    expect(text(missed.querySelector('.svc-use-n'))).toBe('Release notes')
    expect(cells(missed)).toEqual(['-', '-'])
  })
})
