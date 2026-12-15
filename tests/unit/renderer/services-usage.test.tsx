// @vitest-environment jsdom
/**
 * Usage in the Services overlay (2.1.3-beta.36, lane SVB), against the
 * approved Services and Sentinel v4 (canvas 2db7e0ab91292cecba6c3577):
 *
 *  - Advanced only: the App head's chevron and each machine card's; in Simple
 *    no chevron and no block, and a read open as Simple is chosen closes;
 *  - one press is one read: one invoke, and still one after a minute (nothing
 *    polls); close then open is a second read with a new time;
 *  - the block opens at once with its groups and no figure; the figures and
 *    the read's time arrive together (data-reading, then data-read);
 *  - a machine lost while its read is under way: the read is dropped and the
 *    block closes; one that has read keeps its figures; a closed card's
 *    chevron is off while its machine cannot be read;
 *  - a figure that was not read is a dash; a session no holder answered for
 *    (no link) is a line of dashes, and the totals add what answered;
 *  - the sessions are named as the sidebar names them, with its colour: This
 *    computer's through its held sessions, a machine's by the helper's id of
 *    each remote tab (the same SHA-256 main makes);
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
import { addUsage, appUsageGroups, machineUsageGroups, terminalName, uniqueSlugs, usageCells } from '../../../src/renderer/components/services/servicesModel'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { clearSpawned, markSpawned } from '../../../src/renderer/ptyTracker'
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
    events: [],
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

const APP: AppUsage = { at: NOW + 6_021_000, main: { cpu: 60, mem: 360 * MB }, window: { cpu: 120, mem: 340 * MB }, gpu: { cpu: null, mem: 108 * MB } }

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

beforeEach(() => {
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

describe('Advanced only', () => {
  // The chevrons, the "Helper" word and the usage blocks are always there and the view's switch eases them in and out
  // (the design: nothing snaps); in Simple they are out of sight, take no room, no focus and no press.
  const seen = (el: Element) => window.getComputedStyle(el).visibility !== 'hidden'

  it('Simple: the chevrons, the Helper word and the usage blocks are there but out of sight; Advanced: in sight', async () => {
    mockApi()
    const c = await render()
    expect(c.querySelector('[role="dialog"]')?.getAttribute('data-view')).toBe('simple')
    const chevrons = Array.from(c.querySelectorAll('.svc-exp'))
    expect(chevrons.map((el) => el.getAttribute('data-testid'))).toEqual(['svc-app-expand', 'svc-helper-this-computer-expand', 'svc-helper-lab-box-expand'])
    const who = Array.from(c.querySelectorAll('.svc-who'))
    expect(who).toHaveLength(2)
    const blocks = Array.from(c.querySelectorAll('.svc-use'))
    expect(blocks).toHaveLength(3)
    expect([...chevrons, ...who, ...blocks].map(seen)).toEqual(new Array(8).fill(false))
    // Closed: no block is open, none holds a read.
    expect(blocks.every((b) => !b.hasAttribute('data-reading') && !b.hasAttribute('data-read'))).toBe(true)
    expect(Array.from(c.querySelectorAll('[data-fold="usage"]')).every((f) => f.getAttribute('data-open') === 'false')).toBe(true)
    // The sections scroll under the head, in both views.
    expect(q(c, 'svc-main-scroll')).not.toBeNull()
    await advanced(c)
    expect(c.querySelector('[role="dialog"]')?.getAttribute('data-view')).toBe('advanced')
    expect([...chevrons, ...who].map(seen)).toEqual(new Array(5).fill(true))
    // The same elements: the view's switch mounts and unmounts nothing.
    expect(Array.from(c.querySelectorAll('.svc-exp'))).toEqual(chevrons)
    expect(Array.from(c.querySelectorAll('.svc-who'))).toEqual(who)
    await click(q(c, 'services-view-simple'))
    expect([...chevrons, ...who].map(seen)).toEqual(new Array(5).fill(false))
  })

  it('the styles ease the chevrons and the Helper word with the view: width, margin and opacity, then out of reach once they are away', () => {
    const rule = (selector: string) => new RegExp(selector.replace(/[.[\]()*+?^$|]/g, '\\$&') + ' \\{([^}]*)\\}').exec(SERVICES_CSS)?.[1] ?? ''
    for (const sel of ['.svc-panel .svc-card .svc-exp', '.svc-panel .svc-label > .svc-exp']) {
      const simple = rule(sel)
      expect(simple, sel).toMatch(/max-width: 0;[^}]*overflow: hidden; opacity: 0; visibility: hidden;/)
      expect(simple, sel).toMatch(/transition: [^;]*max-width var\(--svc-motion\)[^;]*margin var\(--svc-motion\)[^;]*opacity var\(--svc-motion\)[^;]*visibility 0s var\(--svc-motion\)/)
      const adv = rule(sel.replace('.svc-panel ', '.svc-panel[data-view="advanced"] '))
      expect(adv, sel).toMatch(/max-width: 20px;[^}]*opacity: 1; visibility: visible;[^}]*visibility 0s;/)
    }
    expect(rule('.svc-panel[data-view="advanced"] .svc-card .svc-exp[aria-disabled="true"]')).toMatch(/opacity: \.45;/)
    const who = rule('.svc-panel .svc-who')
    expect(who).toMatch(/max-width: 0; margin-right: -12px; overflow: hidden; opacity: 0; visibility: hidden;/)
    expect(who).toMatch(/transition: max-width var\(--svc-motion\)[^;]*margin-right var\(--svc-motion\)[^;]*opacity var\(--svc-motion\)[^;]*visibility 0s var\(--svc-motion\)/)
    expect(rule('.svc-panel[data-view="advanced"] .svc-who')).toMatch(/max-width: 44px; margin-right: 0; opacity: 1; visibility: visible;/)
  })

  it('Advanced: the App head\'s chevron and one on each card, each closed, labelled and pointing at its block; "Helper" leads each card\'s line', async () => {
    mockApi()
    const c = await render()
    await advanced(c)
    const app = q(c, 'svc-app-expand')!
    expect(app.getAttribute('aria-label')).toBe('App usage')
    expect(app.getAttribute('title')).toBe('Usage')
    expect(app.getAttribute('aria-expanded')).toBe('false')
    expect(app.getAttribute('aria-controls')).toBe('svc-use-app')
    expect(c.querySelector('#svc-use-app')).not.toBeNull()
    const local = q(c, 'svc-helper-this-computer-expand')!
    expect(local.getAttribute('aria-label')).toBe('This computer usage')
    expect(local.getAttribute('aria-controls')).toBe('svc-use-this-computer')
    expect(q(c, 'svc-helper-lab-box-expand')).not.toBeNull()
    expect(text(q(c, 'svc-helper-this-computer-stats-who'))).toBe('Helper')
  })

  it('a read open as Simple is chosen closes, and is a new read when opened again', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    await click(q(c, 'services-view-simple'))
    // Its block is shut (it eases away with the view) and holds no read.
    expect(q(c, 'svc-app-expand')!.getAttribute('aria-expanded')).toBe('false')
    expect(c.querySelector('[data-usage-host] [data-fold="usage"]')?.getAttribute('data-open')).toBe('false')
    expect(q(c, 'svc-app-usage')!.hasAttribute('data-read')).toBe(false)
    await advanced(c)
    expect(q(c, 'svc-app-expand')!.getAttribute('aria-expanded')).toBe('false')
    await click(q(c, 'svc-app-expand'))
    expect(api.appUsage).toHaveBeenCalledTimes(2)
  })
})

describe('one press, one read', () => {
  it('a block that is shut keeps what it showed while it eases away (nothing blanks as it goes); opened again it is a new read, blank until it answers', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    const read = text(q(c, 'svc-app-usage-time'))
    expect(read).toMatch(/^\d\d:\d\d:\d\d$/)
    await click(q(c, 'svc-app-expand'))
    const fold = c.querySelector('[data-usage-host] [data-fold="usage"]')!
    expect(fold.getAttribute('data-open')).toBe('false')
    expect(q(c, 'svc-app-usage')!.hasAttribute('data-read')).toBe(false)
    expect(cells(q(c, 'svc-app-usage-app-main'))).toEqual(['0.6%', '360 MB'])
    expect(text(q(c, 'svc-app-usage-time'))).toBe(read)
    // Switching to Simple closes an open read the same way: shut, its figures still there as it eases away.
    await click(q(c, 'svc-app-expand'))
    await act(async () => { api.appReads[1].resolve(APP) })
    await settle()
    await click(q(c, 'services-view-simple'))
    expect(fold.getAttribute('data-open')).toBe('false')
    expect(cells(q(c, 'svc-app-usage-app-main'))).toEqual(['0.6%', '360 MB'])
    // Opened again: a new read, nothing of the last one.
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    expect(cells(q(c, 'svc-app-usage-app-main'))).toEqual(['', ''])
    expect(text(q(c, 'svc-app-usage-time'))).toBe('')
    expect(q(c, 'svc-app-usage')!.hasAttribute('data-reading')).toBe(true)
  })

  it('the app: one invoke, the block opens at once with its group and no figure, then the figures and the time together', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    const block = q(c, 'svc-app-usage')!
    expect(block.hasAttribute('data-reading')).toBe(true)
    expect(block.hasAttribute('data-read')).toBe(false)
    expect(q(c, 'svc-app-expand')!.getAttribute('aria-expanded')).toBe('true')
    expect(text(q(c, 'svc-app-usage-time'))).toBe('')
    expect(text(q(c, 'svc-app-usage-app-total'))).toBe('AICC app')
    expect(cells(q(c, 'svc-app-usage-app-main'))).toEqual(['', ''])
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    expect(block.hasAttribute('data-reading')).toBe(false)
    expect(block.hasAttribute('data-read')).toBe(true)
    expect(text(q(c, 'svc-app-usage-time'))).toMatch(/^\d\d:\d\d:\d\d$/)
    expect(cells(q(c, 'svc-app-usage-app-total'))).toEqual(['1.8%', '808 MB'])
    expect(cells(q(c, 'svc-app-usage-app-main'))).toEqual(['0.6%', '360 MB'])
    expect(cells(q(c, 'svc-app-usage-app-window'))).toEqual(['1.2%', '340 MB'])
    // A figure that was not read is a dash.
    expect(cells(q(c, 'svc-app-usage-app-gpu'))).toEqual(['-', '108 MB'])
  })

  it('still one read after a minute open: nothing polls', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    await click(q(c, 'svc-helper-this-computer-expand'))
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
    await settle()
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    expect(api.machineUsage).toHaveBeenCalledTimes(1)
  })

  it('the App head\'s whole line opens it in Advanced; close then open is a second read', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(c.querySelector('[data-testid="svc-app-head"] .svc-label-t'))
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    await click(q(c, 'svc-app-expand'))
    expect(q(c, 'svc-app-expand')!.getAttribute('aria-expanded')).toBe('false')
    expect(api.appUsage).toHaveBeenCalledTimes(1)
    await click(q(c, 'svc-app-expand'))
    expect(api.appUsage).toHaveBeenCalledTimes(2)
    // The first read's answer, late, is not drawn over the second's wait.
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    expect(q(c, 'svc-app-usage')!.hasAttribute('data-reading')).toBe(true)
  })

  it('a machine card: its key is read, the helper then the sessions, named as the sidebar names them; a session with no link is a line of dashes', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-this-computer-expand'))
    expect(api.machineUsage).toHaveBeenCalledWith('this-computer')
    // The card itself did not toggle from the chevron's press.
    expect(c.querySelector('[data-helper="this-computer"]')?.getAttribute('aria-current')).toBeNull()
    expect(text(q(c, 'svc-helper-this-computer-usage-helper-total'))).toBe('Helper')
    expect(text(q(c, 'svc-helper-this-computer-usage-sessions-total'))).toBe('Sessions')
    // Under way, the block stands at its height: each session the app knows is a line, named, with no figure.
    const lines = () => Array.from(c.querySelectorAll('[data-testid^="svc-helper-this-computer-usage-sessions-s"]')) as HTMLElement[]
    expect(lines().map((l) => text(l.querySelector('.svc-use-n')))).toEqual(['App Dev', 'Docs'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    expect(lines()[0].style.getPropertyValue('--own')).not.toBe('')
    const reading = lines()[0]
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'this-computer', at: NOW, helper: { cpu: 30, mem: 76 * MB }, sessions: [{ session: LOCAL_SID, cpu: 640, mem: 1.2 * 1024 * MB }], unread: 0 })
    })
    await settle()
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
    await click(q(c, 'svc-helper-lab-box-expand'))
    expect(api.machineUsage).toHaveBeenCalledWith('dev-lab-0001')
    const held = (id: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 0, mem: 13 * MB }, sessions: [{ session: held('tab-remote'), cpu: 5, mem: 20 * MB }, { session: held('tab-remote-partner'), cpu: 1, mem: 4 * MB }, { session: held('tab-gone'), cpu: 1, mem: 1 * MB }], unread: 0 })
    })
    await settle()
    expect(text(q(c, 'svc-helper-lab-box-usage-sessions-s0').querySelector('.svc-use-n'))).toBe('Lab Tab')
    expect(text(q(c, 'svc-helper-lab-box-usage-sessions-s1').querySelector('.svc-use-n'))).toBe('Lab Tab terminal')
    // A holder no tab of the app names: a session, by that word.
    expect(text(q(c, 'svc-helper-lab-box-usage-sessions-s2').querySelector('.svc-use-n'))).toBe('Session')
    // The partner is never counted missing: only the tab itself would be.
    expect(c.querySelectorAll('[data-testid^="svc-helper-lab-box-usage-sessions-m"]')).toHaveLength(0)
  })

  it('another machine\'s read under way lists its tab and its partner terminal, named, with no figure; the answer fills them in place', async () => {
    // The partner terminal has been opened and runs: the app's record of spawned terminals holds it.
    markSpawned('tab-remote-partner')
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-lab-box-expand'))
    const lines = () => Array.from(c.querySelectorAll('[data-testid^="svc-helper-lab-box-usage-sessions-s"]')) as HTMLElement[]
    expect(lines().map((l) => text(l.querySelector('.svc-use-n')))).toEqual(['Lab Tab', 'Lab Tab terminal'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    const reading = lines()
    const held = (id: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 0, mem: 13 * MB }, sessions: [{ session: held('tab-remote'), cpu: 5, mem: 20 * MB }, { session: held('tab-remote-partner'), cpu: 1, mem: 4 * MB }], unread: 0 })
    })
    await settle()
    expect(lines()).toEqual(reading)
    expect(lines().map((l) => cells(l))).toEqual([['0.1%', '20 MB'], ['0.0%', '4 MB']])
  })

  it('a remote tab whose partner terminal was never opened lists only its tab while the read is under way, and after the answer', async () => {
    // A partner terminal starts when the user first opens it (App mounts it lazily), so most remote tabs have none:
    // the block must not open with a line for a terminal that does not run, and then lose it when the answer lands.
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-lab-box-expand'))
    const lines = () => Array.from(c.querySelectorAll('[data-testid^="svc-helper-lab-box-usage-sessions-s"]')) as HTMLElement[]
    expect(lines().map((l) => text(l.querySelector('.svc-use-n')))).toEqual(['Lab Tab'])
    const held = (id: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
    const reading = lines()
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 0, mem: 13 * MB }, sessions: [{ session: held('tab-remote'), cpu: 5, mem: 20 * MB }], unread: 0 })
    })
    await settle()
    expect(lines()).toEqual(reading)
    expect(lines().map((l) => cells(l))).toEqual([['0.1%', '20 MB']])
  })

  it('a partner terminal that was opened and has since ended is not listed while the read is under way', async () => {
    markSpawned('tab-remote-partner')
    clearSpawned('tab-remote-partner')
    mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-lab-box-expand'))
    const names = Array.from(c.querySelectorAll('[data-testid^="svc-helper-lab-box-usage-sessions-s"] .svc-use-n')).map((n) => text(n))
    expect(names).toEqual(['Lab Tab'])
  })

  it('a machine with no session the app knows of lists none while the read is under way', async () => {
    mockApi({ machines: () => [{ ...MACHINES()[0], did: 'dev-empty-0001', hostName: 'empty-box', label: 'empty-box', name: 'empty-box', target: 'dev@empty-box:22' }] })
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-empty-box-expand'))
    expect(c.querySelectorAll('[data-testid^="svc-helper-empty-box-usage-sessions-s"]')).toHaveLength(0)
    expect(text(q(c, 'svc-helper-empty-box-usage-sessions-total'))).toBe('Sessions')
  })
})

describe('an opened read comes into view', () => {
  it('once its block has opened (its transition\'s end), not before, and not when a block closes', async () => {
    mockApi()
    const c = await render()
    await advanced(c)
    const sc = q(c, 'svc-main-scroll')!
    const scrollTo = vi.fn()
    ;(sc as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo
    const card = c.querySelector('[data-helper="dev-lab-0001"]') as HTMLElement
    const fold = card.querySelector('[data-fold="usage"]') as HTMLElement
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    sc.getBoundingClientRect = () => rect(0, 300)
    card.getBoundingClientRect = () => rect(250, 400)
    // The fold opens with a transition.
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, p?: string | null) => (el === fold ? ({ transitionDuration: '0.22s' } as CSSStyleDeclaration) : real(el, p)))
    const ended = async (el: HTMLElement, propertyName: string) => {
      const e = new Event('transitionend', { bubbles: true })
      Object.defineProperty(e, 'propertyName', { value: propertyName })
      await act(async () => { el.dispatchEvent(e) })
    }
    await click(q(c, 'svc-helper-lab-box-expand'))
    expect(fold.getAttribute('data-open')).toBe('true')
    expect(scrollTo).not.toHaveBeenCalled()
    await ended(fold, 'opacity')
    expect(scrollTo).not.toHaveBeenCalled()
    // Another block's end (This computer's open card) is not this one's.
    const other = c.querySelector('[data-helper="this-computer"] [data-fold="more"]') as HTMLElement
    expect(other.getAttribute('data-open')).toBe('true')
    await ended(other, 'grid-template-rows')
    expect(scrollTo).not.toHaveBeenCalled()
    await ended(fold, 'grid-template-rows')
    // Its bottom 400 against the box's 300 less 12: 112 down.
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith({ top: 112, behavior: 'smooth' })
    await ended(fold, 'grid-template-rows')
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // Closed, then its fold's end: nothing moves.
    await click(q(c, 'svc-helper-lab-box-expand'))
    await ended(fold, 'grid-template-rows')
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // Opened and closed again before its block had opened: nothing moves either.
    await click(q(c, 'svc-helper-lab-box-expand'))
    await click(q(c, 'svc-helper-lab-box-expand'))
    await ended(fold, 'grid-template-rows')
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })
})

describe('an opened read whose answer changes its lines comes into view once more', () => {
  const held = (id: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${id}`, 'utf8').digest('hex').slice(0, 30)
  const answer = (sessions: string[]): MachineUsage => ({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 0, mem: 13 * MB }, sessions: sessions.map((session) => ({ session, cpu: 5, mem: 20 * MB })), unread: 0 })
  const ended = async (el: HTMLElement) => {
    const e = new Event('transitionend', { bubbles: true })
    Object.defineProperty(e, 'propertyName', { value: 'grid-template-rows' })
    await act(async () => { el.dispatchEvent(e) })
  }
  /** The lab machine's card in a box 0 to 300 tall; the card ends where `bottom` says.
   *  jsdom resolves the panel's own transition (0.22 s), so the first reveal waits for
   *  the fold's transitionend: fired here unless `settled` is false. */
  async function open(bottom: number, settled = true) {
    // The remote tab's partner terminal runs, so the block opens with two known lines (its tab, then the partner).
    markSpawned('tab-remote-partner')
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const sc = q(c, 'svc-main-scroll')!
    const scrollTo = vi.fn()
    ;(sc as unknown as { scrollTo: typeof scrollTo }).scrollTo = scrollTo
    const card = c.querySelector('[data-helper="dev-lab-0001"]') as HTMLElement
    const fold = card.querySelector('[data-fold="usage"]') as HTMLElement
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
    sc.getBoundingClientRect = () => rect(0, 300)
    card.getBoundingClientRect = () => rect(150, bottom)
    await click(q(c, 'svc-helper-lab-box-expand'))
    if (settled) await ended(fold)
    return { api, c, scrollTo, fold }
  }
  const land = async (api: Api, sessions: string[], read = 0) => {
    await act(async () => { api.machineReads[read].d.resolve(answer(sessions)) })
    await settle()
  }

  it('the answer has more lines than the block opened with, and its end is below the box: it is shown again', async () => {
    const { api, scrollTo } = await open(400)
    // The block opened with the two known lines and was shown: 400 less the box's 300 and 12.
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 112, behavior: 'smooth' })
    // Three answered lines and the tab that did not answer: four lines against two.
    await land(api, [held('tab-remote-partner'), 'rm' + 'a'.repeat(30), 'rm' + 'b'.repeat(30)])
    expect(scrollTo).toHaveBeenCalledTimes(2)
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 112, behavior: 'smooth' })
  })

  it('the answer has the lines the block opened with: nothing moves again', async () => {
    const { api, scrollTo } = await open(400)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    await land(api, [held('tab-remote'), held('tab-remote-partner')])
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  it('the lines change but the card ends inside the box: nothing moves', async () => {
    const { api, scrollTo } = await open(200)
    expect(scrollTo).not.toHaveBeenCalled()
    await land(api, [held('tab-remote-partner'), 'rm' + 'a'.repeat(30), 'rm' + 'b'.repeat(30)])
    expect(scrollTo).not.toHaveBeenCalled()
  })

  it('an answer before the block has opened leaves the move to its transition\'s end', async () => {
    const { api, scrollTo, fold } = await open(400, false)
    expect(scrollTo).not.toHaveBeenCalled()
    await land(api, [held('tab-remote-partner'), 'rm' + 'a'.repeat(30), 'rm' + 'b'.repeat(30)])
    expect(scrollTo).not.toHaveBeenCalled()
    await ended(fold)
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  it('a read closed before its answer moves nothing; opened again it is a new read, and its answer moves nothing it should not', async () => {
    const { api, c, scrollTo, fold } = await open(400)
    await click(q(c, 'svc-helper-lab-box-expand'))
    await land(api, [held('tab-remote-partner'), 'rm' + 'a'.repeat(30), 'rm' + 'b'.repeat(30)])
    expect(scrollTo).toHaveBeenCalledTimes(1)
    // Opened again: a new read, shown once its block has opened, and its answer (two lines, as it opened with) moves nothing.
    await click(q(c, 'svc-helper-lab-box-expand'))
    await ended(fold)
    expect(scrollTo).toHaveBeenCalledTimes(2)
    await land(api, [held('tab-remote'), held('tab-remote-partner')], 1)
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })
})

describe('a machine that cannot be read', () => {
  it('lost while its read is under way: the read is dropped and the block closes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    let ok = true
    const api = mockApi({ helpers: () => helpersSnap(ok) })
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-lab-box-expand'))
    expect(q(c, 'svc-helper-lab-box-expand')!.getAttribute('aria-expanded')).toBe('true')
    // The next reports read no link to it: it is on its way back.
    ok = false
    await act(async () => { await vi.advanceTimersByTimeAsync(10_600) })
    await settle()
    const btn = q(c, 'svc-helper-lab-box-expand')!
    expect(c.querySelector('[data-helper="dev-lab-0001"] .svc-st')?.closest('[data-tone]')?.getAttribute('data-tone')).not.toBe('ok')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    // Closed while it cannot be read: its chevron is off, and a press reads nothing.
    expect(btn.getAttribute('aria-disabled')).toBe('true')
    await click(btn)
    expect(api.machineUsage).toHaveBeenCalledTimes(1)
    // The dropped read's answer is not drawn.
    await act(async () => { api.machineReads[0].d.resolve({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 0, mem: 1 }, sessions: [], unread: 0 }) })
    await settle()
    expect(q(c, 'svc-helper-lab-box-expand')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('lost after it read: the open block keeps its figures and can still be closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    let ok = true
    const api = mockApi({ helpers: () => helpersSnap(ok) })
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-lab-box-expand'))
    await act(async () => { api.machineReads[0].d.resolve({ machine: 'dev-lab-0001', at: NOW, helper: { cpu: 10, mem: 13 * MB }, sessions: [], unread: 0 }) })
    await settle()
    ok = false
    await act(async () => { await vi.advanceTimersByTimeAsync(10_600) })
    await settle()
    const btn = q(c, 'svc-helper-lab-box-expand')!
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(btn.getAttribute('aria-disabled')).toBeNull()
    expect(cells(q(c, 'svc-helper-lab-box-usage-helper-total'))).toEqual(['0.1%', '13 MB'])
    await click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('the model and the code', () => {
  it('a figure not read is a dash, and nothing before the answer; totals add what was read', () => {
    expect(usageCells(undefined)).toEqual({ cpu: '', mem: '' })
    expect(usageCells({ cpu: null, mem: null })).toEqual({ cpu: '-', mem: '-' })
    expect(usageCells({ cpu: 30, mem: 76 * MB })).toEqual({ cpu: '0.3%', mem: '76 MB' })
    expect(addUsage([{ cpu: null, mem: 1 }, { cpu: 5, mem: null }, null])).toEqual({ cpu: 5, mem: 1 })
    expect(addUsage([{ cpu: null, mem: null }])).toEqual({ cpu: null, mem: null })
    expect(appUsageGroups(null)[0].rows.map((r) => [r.name, r.cpu, r.mem])).toEqual([['AICC app', '', ''], ['main', '', ''], ['window', '', ''], ['GPU', '', '']])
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
    const answered = machineUsageGroups({ machine: 'm', at: 1, helper: { cpu: 1, mem: 1 }, sessions: [{ session: 'a', cpu: 1, mem: 1 }], unread: 0 }, () => ({ name: 'App Dev' }), [{ name: 'Docs' }], known)
    expect(answered[1].rows.slice(1).map((r) => [r.key, r.name, r.cpu !== ''])).toEqual([['s0', 'App Dev', true], ['m0', 'Docs', true]])
  })

  it('the PTY integrity list and the Watchdog list name a partner terminal as Usage does, not by the first characters of its id', async () => {
    const pty = (sessionId: string) => ({ sessionId, bytesFromPty: 10, bytesReceived: 10, bytesWritten: 10, strippedBytes: 0, byteGap: 0, chunksFromPty: 1, appliedCols: 80, rendererCols: 80, resizeCount: 0, widthDesyncCount: 0 })
    const dog = (sessionId: string) => ({ sessionId, status: 'watching', gaveUp: false, silent: false, idleMs: 1000 })
    const ids = ['tab-remote', 'tab-remote-partner', 'tab-beta', 'tab-unknown-1234-partner']
    const diag = {
      ...DIAG,
      pty: { sessions: ids.map(pty), totals: { activeSessions: 4, bytesFromPty: 40, resizes: 0, desyncs: 0 }, recentEvents: [] },
      watchdog: { activeSessions: 4, waitingSessions: 0, silentSessions: 0, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions: ids.map(dog) },
    } as unknown as DiagnosticsSnapshot
    mockApi({ diag })
    const c = await render()
    await advanced(c)
    for (const table of ['PTY integrity by session', 'Watchdog by session']) {
      const names = Array.from(c.querySelectorAll(`[aria-label="${table}"] .svc-tr[data-session] .svc-td-n`)).map((el) => text(el))
      expect(names, table).toEqual(['Lab Tab', 'Lab Tab terminal', 'Docs', 'tab-unkn'])
    }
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

  it('ids are unique: machines whose names read the same get -2, -3, and each chevron points at its own block', async () => {
    expect(uniqueSlugs(['a', 'b', 'a', 'a', 'a-2'])).toEqual(['a', 'b', 'a-2', 'a-3', 'a-2-2'])
    const twin = (did: string, hostName: string): RemoteMachineView => ({ ...MACHINES()[0], did, hostName, label: hostName, name: hostName })
    mockApi({ machines: () => [twin('dev-twin-0001', 'Build Box'), twin('dev-twin-0002', 'build-box')] })
    const c = await render()
    await advanced(c)
    const ids = Array.from(c.querySelectorAll('[id^="svc-use-"]')).map((el) => el.id)
    expect(new Set(ids).size).toBe(ids.length)
    const chevrons = ['svc-helper-build-box-expand', 'svc-helper-build-box-2-expand'].map((id) => q(c, id))
    expect(chevrons.every((el) => el !== null)).toBe(true)
    const controls = chevrons.map((el) => el!.getAttribute('aria-controls'))
    expect(controls).toEqual(['svc-use-build-box', 'svc-use-build-box-2'])
    for (const id of controls) expect(c.querySelectorAll(`#${id}`)).toHaveLength(1)
    expect(q(c, 'svc-helper-build-box-2-usage')).not.toBeNull()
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
    const k = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.replace(/\s+/g, ' ')
    // A session on a helper before 0.4.0; one this window holds no link to; the console host and setsid gaps.
    expect(k).toContain("a session on a session helper from before this version (earlier than 0.4.0) shows a line of dashes in a machine's Usage")
    expect(k).toContain('Workaround: restart that tab')
    expect(k).toContain("a session that keeps running with no tab open in this window may show a line of dashes in its machine's Usage")
    expect(k).toContain('Workaround: open its tab, then read Usage again.')
    expect(k).toContain('leaves out the console host Windows starts beside each terminal (conhost.exe)')
    expect(k).not.toMatch(/\u2014/)
  })

  it('the usage code holds no timer of any kind', () => {
    for (const file of ['src/renderer/components/services/useUsageRead.ts', 'src/renderer/components/services/UsageBlock.tsx']) {
      const src = readFileSync(resolve(__dirname, '../../..', file), 'utf8')
      expect(src, file).not.toMatch(/setInterval|setTimeout|requestAnimationFrame|requestIdleCallback/)
    }
  })

  it('a press sets no timer: the open reads leave as many timers as there were', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false })
    const api = mockApi()
    const c = await render()
    await advanced(c)
    const before = vi.getTimerCount()
    await click(q(c, 'svc-app-expand'))
    await click(q(c, 'svc-helper-this-computer-expand'))
    await act(async () => { api.appReads[0].resolve(APP) })
    await settle()
    expect(vi.getTimerCount()).toBe(before)
  })

  it('no sentence in the open reads', async () => {
    const api = mockApi()
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-app-expand'))
    await click(q(c, 'svc-helper-this-computer-expand'))
    await act(async () => {
      api.appReads[0].resolve(APP)
      api.machineReads[0].d.resolve({ machine: 'this-computer', at: NOW, helper: { cpu: 30, mem: 76 * MB }, sessions: [{ session: LOCAL_SID, cpu: 640, mem: 1.2 * 1024 * MB }], unread: 0 })
    })
    await settle()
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
    await click(q(c, 'svc-helper-this-computer-expand'))
    const lines = () => Array.from(c.querySelectorAll('[data-testid^="svc-helper-this-computer-usage-sessions-s"]')) as HTMLElement[]
    // Under way: each keeper is a line, named, with no figure.
    expect(lines().map((l) => text(l.querySelector('.svc-use-n')))).toEqual(['App Dev', 'Release notes'])
    expect(lines().map((l) => cells(l))).toEqual([['', ''], ['', '']])
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'this-computer', at: NOW, helper: { cpu: 30, mem: 76 * MB }, sessions: [{ session: AGENT, cpu: 640, mem: 512 * MB }, { session: KEPT, cpu: 10, mem: 256 * MB }], unread: 0 })
    })
    await settle()
    expect(lines().map((l) => [text(l.querySelector('.svc-use-n')), ...cells(l)])).toEqual([['App Dev', '6.4%', '512 MB'], ['Release notes', '0.1%', '256 MB']])
    expect(c.querySelectorAll('[data-testid^="svc-helper-this-computer-usage-sessions-m"]')).toHaveLength(0)
    expect(sentencesIn(c.querySelector('[role="dialog"]')!, ['App Dev', 'Release notes', 'Docs', 'This computer', 'lab-box', 'AICC'])).toEqual([])
  })

  it('a keeper whose holder did not answer the read is a line of dashes, still named', async () => {
    const api = mockApi({ status: keepers })
    const c = await render()
    await advanced(c)
    await click(q(c, 'svc-helper-this-computer-expand'))
    await act(async () => {
      api.machineReads[0].d.resolve({ machine: 'this-computer', at: NOW, helper: { cpu: 30, mem: 76 * MB }, sessions: [{ session: AGENT, cpu: 640, mem: 512 * MB }], unread: 0 })
    })
    await settle()
    const missed = q(c, 'svc-helper-this-computer-usage-sessions-m0')!
    expect(text(missed.querySelector('.svc-use-n'))).toBe('Release notes')
    expect(cells(missed)).toEqual(['-', '-'])
  })
})
