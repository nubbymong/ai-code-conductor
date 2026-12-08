// @vitest-environment jsdom
/**
 * The Services overlay against the approved Services v3 (2.1.3-beta.32, plan
 * v3.3 lane L17 step L17.2, planning #552; canvas 3a630ec365a28249cda4d8c6,
 * R3). The App section's rows are in conductor-services-panel.test.tsx.
 *
 *  - Simple, the default: This computer and each added machine, by its own
 *    name, one card each: its state as one word, its system line, its
 *    sessions, CPU and memory from its helper's report; "No report" for a
 *    helper that gives none (one before 0.3.0, or a silent one), never an
 *    error; a machine that needs you shows D57's line and its one action;
 *  - Advanced: every item open (the half hour of CPU and memory, Up, Errors,
 *    Report, the started line), and the second column: PTY integrity, the
 *    Watchdog's list, the event log with the helpers' events, for the open
 *    item alone while one is open;
 *  - the history chart: the newest sample at the right edge, a missing one
 *    breaking the line;
 *  - the overlay reads the helpers' reports when it opens and every 10 s
 *    while it is open, and no more once it closes;
 *  - the no-sentence check (planning #565) on the whole overlay, both views;
 *  - the model's own rules (servicesModel.ts).
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createInitialHealth, HELPER_HEALTH_OPEN_EVERY_MS, type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot } from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { lastCheckLine, machineReasonText } from '../../../src/shared/machine-reason-words'
import { sentencesIn } from './no-sentence-harness'
import {
  SPARK_W, clockText, cpuText, dateText, logLines, machineName, memText, spanText, sparkPaths,
} from '../../../src/renderer/components/services/servicesModel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const ramp = (n: number, f: (i: number) => number | null) => Array.from({ length: n }, (_, i) => f(i))

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] },
    ...over,
  }
}

/** This computer with four sessions; a machine with two; another whose helper is older. */
function helpersSnap(): HelperHealthSnapshot {
  return {
    capturedAt: NOW,
    machines: [
      machine({ id: 'this-computer', holders: 4, answered: 4, held: 4, cpu: 30, mem: 76 * MB, up: 141_000, started: NOW - 141_000_000, errors: 0, version: [0, 3, 0], readAt: NOW - 12_000, history: { cpu: ramp(30, (i) => 10 + i), mem: ramp(30, (i) => (70 + (i % 5)) * MB) } }),
      machine({ id: 'dev-lab-pi-0001', holders: 2, answered: 2, held: 2, cpu: 0, mem: 13 * MB, up: 27_900, started: NOW - 27_900_000, errors: 2, version: [0, 3, 0], readAt: NOW - 4_000, history: { cpu: [5, null, 3, 4], mem: [12 * MB, null, 13 * MB, 13 * MB] } }),
      machine({ id: 'dev-build-0002', holders: 1, answered: 0, older: 1 }),
    ],
    events: [
      { ts: NOW - 60_000, machine: 'this-computer', kind: 'first-report', held: 4 },
      { ts: NOW - 50_000, machine: 'dev-lab-pi-0001', kind: 'first-report', held: 2 },
    ],
  }
}

function status(state: MachineStatus['helper']['state'] = 'ready'): MachineStatus {
  return {
    id: 'this-computer',
    name: 'This computer',
    helper: { state, version: '0.3.0', ...(state === 'failed' ? { detailCode: 'helper-not-set-up' as const, detailData: 'exit code 1' } : {}) },
    sessions: [],
    system: { kind: 'windows', name: 'Windows 11', arch: 'x86-64' },
  } as MachineStatus
}

function view(over: Partial<RemoteMachineView> & { did: string }): RemoteMachineView {
  return {
    kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, label: 'saved config', name: 'saved config', target: 'dev@host:22',
    checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.3.0', inUse: 0,
    ...over,
  } as RemoteMachineView
}

const MACHINES = (): RemoteMachineView[] => [
  view({ did: 'dev-lab-pi-0001', kind: 'pi', os: 'Raspberry Pi OS 13', arch: 'arm64', hostName: 'lab-pi', label: 'pi config' }),
  view({ did: 'dev-build-0002', kind: 'rocky', os: 'Rocky Linux 10', arch: 'x86-64', hostName: 'not-shown', customName: true, label: 'build-box', helperVersion: '0.2.0' }),
]

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening', port: 43909, pid: 4242, startedAt: NOW - 5_000_000 },
    { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' },
  ],
  log: [{ ts: NOW - 30_000, serviceId: 'hooks', level: 'info', code: 'listening', message: 'hooks gateway listening on :43909' }],
  pty: {
    sessions: [{ sessionId: 'sess-abcdef12', bytesFromPty: 48_200_000, bytesReceived: 48_200_000, bytesWritten: 48_000_000, strippedBytes: 0, byteGap: 0, chunksFromPty: 9, appliedCols: 212, rendererCols: 211, resizeCount: 3, widthDesyncCount: 1 }],
    totals: { activeSessions: 1, bytesFromPty: 48_200_000, resizes: 3, desyncs: 1 },
    recentEvents: [],
  },
  watchdog: { activeSessions: 1, waitingSessions: 0, silentSessions: 1, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions: [{ sessionId: 'sess-abcdef12', status: 'watching', gaveUp: false, waitUntil: null, silent: true, idleMs: 480_000 }] },
}

interface Api {
  helpers: ReturnType<typeof vi.fn>
  status: ReturnType<typeof vi.fn>
  remoteState: ReturnType<typeof vi.fn>
  check: ReturnType<typeof vi.fn>
  selfTest: ReturnType<typeof vi.fn>
}

function mockApi(opts: { helpers?: HelperHealthSnapshot; status?: MachineStatus; machines?: RemoteMachineView[] } = {}): Api {
  const api: Api = {
    helpers: vi.fn().mockResolvedValue(opts.helpers ?? helpersSnap()),
    status: vi.fn().mockResolvedValue(opts.status ?? status()),
    remoteState: vi.fn().mockResolvedValue({ machines: opts.machines ?? MACHINES() }),
    check: vi.fn().mockResolvedValue({ ok: true }),
    selfTest: vi.fn().mockResolvedValue({ ok: true, at: NOW }),
  }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn().mockResolvedValue({ ok: true }), onUpdate: vi.fn().mockReturnValue(() => {}), helpers: api.helpers },
    machines: { status: api.status, runSelfTest: api.selfTest, remote: { state: api.remoteState, check: api.check } },
  }
  return api
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
async function render(open = true): Promise<HTMLElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {} })) })
  await settle()
  return container
}
async function rerender(open: boolean): Promise<void> {
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {} })) })
  await settle()
}
async function click(el: Element | null): Promise<void> {
  if (!el) throw new Error('nothing to click')
  await act(async () => { (el as HTMLElement).click() })
  await settle()
}
const panelOf = (c: HTMLElement) => c.querySelector('[role="dialog"]') as HTMLElement
const card = (c: HTMLElement, key: string) => c.querySelector(`[data-helper="${key}"]`) as HTMLElement
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** A card's figures, each its own part as drawn. */
const parts = (el: Element | null | undefined) => Array.from(el?.children ?? []).map((e) => text(e))

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('Simple, the default: This computer and each added machine, one card each', () => {
  it('This computer first, then each machine by its own name (the user\'s name where they gave one)', async () => {
    mockApi()
    const c = await render()
    expect(panelOf(c).getAttribute('data-view')).toBe('simple')
    const cards = Array.from(c.querySelectorAll('.svc-card')).map((el) => [el.getAttribute('data-helper'), text(el.querySelector('.svc-name'))])
    expect(cards).toEqual([['this-computer', 'This computer'], ['dev-lab-pi-0001', 'lab-pi'], ['dev-build-0002', 'build-box']])
    expect(text(c.querySelector('section[aria-label="Session helpers"] .svc-label'))).toBe('Session helpers3')
    // Simple: the folds are closed.
    for (const el of Array.from(c.querySelectorAll('.svc-card'))) expect(el.querySelector('[data-fold="more"]')?.getAttribute('data-open')).toBe('false')
  })

  it('each card: its state, its system line, its sessions, CPU and memory, as v3 draws them', async () => {
    mockApi()
    const c = await render()
    const local = card(c, 'this-computer')
    expect(text(local.querySelector('.svc-st'))).toBe('healthy')
    expect(text(local.querySelector('[data-system]'))).toBe('Windows 11 · x86-64 · helper 0.3.0')
    expect(parts(local.querySelector('[data-stats]'))).toEqual(['4 sessions', '0.3% CPU', '76 MB'])
    const pi = card(c, 'dev-lab-pi-0001')
    expect(text(pi.querySelector('.svc-st'))).toBe('healthy')
    expect(text(pi.querySelector('[data-system]'))).toBe('Raspberry Pi OS 13 · arm64 · helper 0.3.0')
    expect(parts(pi.querySelector('[data-stats]'))).toEqual(['2 sessions', '0.0% CPU', '13 MB', 'reachable'])
    // The machine's mark, set into the card.
    expect(pi.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-kind')).toBe('pi')
  })

  it('a helper before 0.3.0 (or one that does not answer) is No report, never an error; its version is the machine\'s own', async () => {
    mockApi()
    const c = await render()
    const old = card(c, 'dev-build-0002')
    expect(text(old.querySelector('.svc-st'))).toBe('healthy')
    expect(old.getAttribute('data-tone')).toBe('ok')
    expect(parts(old.querySelector('[data-stats]'))).toEqual(['1 session', 'No report', 'reachable'])
    expect(text(old.querySelector('[data-system]'))).toBe('Rocky Linux 10 · x86-64 · helper 0.2.0')
    expect(old.textContent).not.toMatch(/error|fail/i)
  })

  it('a machine with no tab open has no helper running: its sessions, and nothing more', async () => {
    mockApi({ helpers: { capturedAt: NOW, machines: [machine({ id: 'this-computer' })], events: [] } })
    const c = await render()
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))).toEqual(['0 sessions'])
    expect(parts(card(c, 'dev-lab-pi-0001').querySelector('[data-stats]'))).toEqual(['0 sessions', 'reachable'])
  })

  it('every state v3 draws for This computer: healthy, starting, failed (D57\'s line and Check), off', async () => {
    const words: Array<[string, string, string]> = []
    for (const s of ['ready', 'starting', 'failed', 'off'] as const) {
      mockApi({ status: status(s) })
      const c = await render()
      const local = card(c, 'this-computer')
      words.push([text(local.querySelector('.svc-st')), local.getAttribute('data-tone') ?? '', text(local.querySelector('[data-reason]'))])
      if (s === 'failed') {
        expect(text(local.querySelector('.svc-why .svc-act'))).toBe('Check')
        await click(local.querySelector('.svc-why .svc-act'))
        expect((window as any).electronAPI.machines.runSelfTest).toHaveBeenCalledOnce()
        expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Checked')
      }
      await act(async () => { root!.unmount() })
      container!.remove()
      root = null
    }
    expect(words.map(([w, t]) => [w, t])).toEqual([['healthy', 'ok'], ['starting', 'busy'], ['failed', 'needs'], ['off', 'off']])
    // D57's line for its code, then the data main gave.
    expect(words[2][2]).toBe(`${machineReasonText('helper-not-set-up')}, exit code 1`)
  })

  it('every state v3 draws for an added machine: healthy, unreachable (last seen, its reason as data, Check), needs check', async () => {
    const seen = NOW - 3_600_000
    const api = mockApi({
      machines: [
        view({ did: 'dev-lab-pi-0001', hostName: 'lab-pi' }),
        view({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false, lastSeen: seen, lastCheck: { at: NOW, ok: false, detail: 'ssh: connect to host timed out' }, lastCheckData: 'ssh: connect to host timed out' }),
        view({ did: 'dev-new-0004', hostName: 'new-box', checked: false }),
      ],
    })
    const c = await render()
    const gone = card(c, 'dev-gone-0003')
    expect([text(gone.querySelector('.svc-st')), gone.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(text(gone.querySelector('[data-reason]'))).toBe(`${lastCheckLine(clockText(seen))}, ssh: connect to host timed out`)
    expect(gone.querySelector('[data-testid="machine-mark"]')?.getAttribute('data-dim')).toBe('true')
    const fresh = card(c, 'dev-new-0004')
    expect([text(fresh.querySelector('.svc-st')), fresh.getAttribute('data-tone')]).toEqual(['needs check', 'needs'])
    await click(gone.querySelector('.svc-why .svc-act'))
    expect(api.check).toHaveBeenCalledWith('dev-gone-0003')
    // The machines are read again after a Check.
    expect(api.remoteState).toHaveBeenCalledTimes(2)
  })

  it('a helper\'s menu: Check now, Show log, Copy report; Copy report holds its figures and no text of the machine\'s but its name', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    ;(navigator as any).clipboard = { writeText }
    const api = mockApi()
    const c = await render()
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    const items = Array.from(c.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Check now', 'Show log', 'Copy report'])
    await click(items[2])
    const copied = JSON.parse(writeText.mock.calls[0][0] as string)
    expect(copied).toMatchObject({ name: 'lab-pi', state: 'healthy', sessions: 2, report: { cpu: '0.0%', mem: '13 MB', errors: 2 } })
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    await click(c.querySelector('[role="menuitem"]'))
    expect(api.check).toHaveBeenCalledWith('dev-lab-pi-0001')
  })
})

describe('Advanced: every item open, and the second column', () => {
  it('the switch moves to Advanced: each card shows its half hour, Up, Errors, Report and the started line', async () => {
    mockApi()
    const c = await render()
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    const panel = panelOf(c)
    expect(panel.getAttribute('data-view')).toBe('advanced')
    expect(c.querySelector('[data-testid="services-view-advanced"]')?.getAttribute('aria-selected')).toBe('true')
    for (const el of Array.from(c.querySelectorAll('.svc-card, .svc-row'))) {
      const more = el.querySelector('[data-fold="more"]')
      if (more) expect(more.getAttribute('data-open')).toBe('true')
    }
    const local = card(c, 'this-computer')
    expect(local.querySelector('[data-history]')?.getAttribute('title')).toBe('The last 30 minutes')
    const kv = Array.from(local.querySelectorAll('.svc-more .svc-kv-i')).map((i) => [text(i.querySelector('.svc-k')), text(i.querySelector('.svc-v'))])
    expect(kv).toEqual([['Up', '1d 15h'], ['Errors', '0'], ['Report', '12s']])
    expect(text(local.querySelector('[data-started]'))).toBe(`Started ${dateText(NOW - 141_000_000)}`)
    const pi = card(c, 'dev-lab-pi-0001')
    expect(pi.querySelector('.svc-more [data-hot]')?.textContent).toBe('2')
    expect(text(card(c, 'dev-build-0002').querySelector('.svc-more'))).toBe('No report')
    await click(c.querySelector('[data-testid="services-view-simple"]'))
    expect(panelOf(c).getAttribute('data-view')).toBe('simple')
  })

  it('the second column: PTY integrity, the Watchdog\'s list and the event log with the helpers\' events', async () => {
    mockApi()
    const c = await render()
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    const adv = c.querySelector('[data-testid="services-advanced"]') as HTMLElement
    expect(Array.from(adv.querySelectorAll('.svc-label-t')).map((e) => e.textContent)).toEqual(['PTY integrity', 'Session Watchdog', 'Event log'])
    const ptyRow = adv.querySelector('.svc-tbl--pty [data-session="sess-abcdef12"]') as HTMLElement
    expect(Array.from(ptyRow.children).map((e) => e.textContent)).toEqual(['sess-abc', '48.2M', '0', '212/211', '1'])
    const dogRow = adv.querySelector('.svc-tbl--dog [data-session="sess-abcdef12"]') as HTMLElement
    expect(Array.from(dogRow.children).map((e) => e.textContent)).toEqual(['sess-abc', 'silent', '8m'])
    const log = Array.from(adv.querySelectorAll('[data-testid="services-log"] .svc-ev')).map((e) => text(e.querySelector('.svc-ev-m')))
    expect(log).toEqual(['listening hooks gateway listening on :43909', 'helper-report lab-pi: first report, 2 sessions held', 'helper-report This computer: first report, 4 sessions held'])
    // A click on a card: its light on, and the log its lines alone.
    await click(card(c, 'dev-lab-pi-0001'))
    expect(card(c, 'dev-lab-pi-0001').getAttribute('aria-current')).toBe('true')
    expect(Array.from(adv.querySelectorAll('[data-testid="services-log"] .svc-ev')).map((e) => e.getAttribute('data-item'))).toEqual(['helper:dev-lab-pi-0001'])
    expect(text(adv.querySelector('[data-log-scope]'))).toBe('lab-pi')
    await click(c.querySelector('[data-testid="services-view-simple"]'))
  })

  it('the history chart: two paths in a 120 by 16 box, the newest sample at the right edge, a missing one breaking the line', async () => {
    mockApi()
    const c = await render()
    const cpu = card(c, 'this-computer').querySelector('[data-testid="services-spark-cpu"]') as SVGElement
    expect(cpu.getAttribute('viewBox')).toBe('0 0 120 16')
    const line = cpu.querySelector('.sp-line')!.getAttribute('d')!
    expect(line.match(/[ML]/g)).toHaveLength(30)
    expect(line.startsWith('M0 ')).toBe(true)
    expect(line).toMatch(/L120 2$/)
    expect(cpu.querySelector('.sp-area')!.getAttribute('d')).toMatch(/^M0 16L.*L120 16Z$/)
    const piMem = card(c, 'dev-lab-pi-0001').querySelector('[data-testid="services-spark-mem"] .sp-line')!.getAttribute('d')!
    expect(piMem.match(/M/g)).toHaveLength(2)
    // The series' colours: CPU sky, memory mauve (R2).
    expect(card(c, 'this-computer').querySelector('[data-series="cpu"]')).not.toBeNull()
    expect(card(c, 'this-computer').querySelector('[data-series="mem"] .svc-k')?.textContent).toBe('Memory')
  })
})

describe('the overlay reads the helpers\' reports', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('when it opens and every 10 s while it is open, as the overlay; no more once it closes', async () => {
    const api = mockApi()
    await render(true)
    expect(api.helpers.mock.calls).toEqual([[true]])
    expect(api.status).toHaveBeenCalledOnce()
    expect(api.remoteState).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_OPEN_EVERY_MS - 1) })
    expect(api.helpers).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(api.helpers).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_OPEN_EVERY_MS) })
    expect(api.helpers).toHaveBeenCalledTimes(3)
    await rerender(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_OPEN_EVERY_MS * 6) })
    expect(api.helpers).toHaveBeenCalledTimes(3)
    // The machines are read once an opening.
    expect(api.status).toHaveBeenCalledOnce()
  })
})

/** What the overlay draws as data: the machines' names and systems, a service's name, a session's. */
const DATA = ['This computer', 'lab-pi', 'build-box', 'far-box', 'Windows 11', 'Raspberry Pi OS 13', 'Rocky Linux 10', 'Linux', 'Hooks gateway', 'sess-abc']

describe('no sentence on the overlay (planning #565)', () => {
  it('Simple and Advanced: a state and one to three words of action, never a sentence', async () => {
    mockApi({
      machines: [
        ...MACHINES(),
        view({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false, lastSeen: NOW - 60_000, lastCheckData: 'ssh: connect to host port 22: Connection timed out after a very long wait.' }),
      ],
      status: status('failed'),
    })
    const c = await render()
    const data = DATA
    expect(sentencesIn(panelOf(c), data)).toEqual([])
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    expect(sentencesIn(panelOf(c), data)).toEqual([])
    // The menus too.
    await click(c.querySelector('[data-testid="services-panel-menu"]'))
    expect(sentencesIn(c.querySelector('[role="menu"]')!, data)).toEqual([])
    await click(c.querySelector('[data-testid="services-panel-menu"]'))
    await click(c.querySelector('[data-testid="services-view-simple"]'))
  })

  it('the check is live: a sentence drawn in the overlay is found', async () => {
    mockApi()
    const c = await render()
    const p = document.createElement('p')
    p.textContent = 'The helper on this machine could not be reached.'
    panelOf(c).appendChild(p)
    expect(sentencesIn(panelOf(c), DATA).map((r) => r.text)).toEqual(['The helper on this machine could not be reached.'])
    p.remove()
  })
})

describe('the model (servicesModel.ts)', () => {
  it('times, CPU and memory as v3 writes them', () => {
    expect([spanText(45), spanText(720), spanText(27_900), spanText(141_000), spanText(86_400), spanText(-3)]).toEqual(['45s', '12m', '7h 45m', '1d 15h', '1d', '0s'])
    expect([cpuText(30), cpuText(0), cpuText(12_345)]).toEqual(['0.3%', '0.0%', '123.5%'])
    expect([memText(76 * MB), memText(1536 * MB), memText(0)]).toEqual(['76 MB', '1.5 GB', '0 MB'])
  })

  it('a machine\'s name: one line, no control or format characters, at most 64 characters', () => {
    expect(machineName({ label: 'cfg', hostName: 'box‮\nname', customName: false })).toBe('box name')
    expect(machineName({ label: 'mine', hostName: 'theirs', customName: true })).toBe('mine')
    expect(machineName({ label: 'cfg', customName: false })).toBe('cfg')
    expect([...machineName({ label: 'x'.repeat(200), customName: true })]).toHaveLength(64)
  })

  it('the chart: no samples is no path; one sample a point at the right edge', () => {
    expect(sparkPaths([])).toEqual({ line: '', area: '' })
    expect(sparkPaths([null, null])).toEqual({ line: '', area: '' })
    expect(sparkPaths([5]).line).toBe(`M${SPARK_W} 2`)
    expect(sparkPaths([0, 0]).line).toBe('M115.9 15L120 15')
  })

  it('the log: newest first; a helper event names its machine by its card, one with no card is left out', () => {
    const lines = logLines(
      [{ ts: 5, serviceId: 'helper', level: 'warn', code: 'x', message: 'from the row' }],
      [{ ts: 7, machine: 'dev-a', kind: 'no-report', held: 0 }, { ts: 6, machine: 'dev-unknown', kind: 'first-report', held: 1 }, { ts: 4, machine: 'dev-a', kind: 'report-back', held: 1 }],
      new Map([['dev-a', 'box-a']]),
    )
    expect(lines.map((l) => [l.ts, l.item, l.level, l.message])).toEqual([
      [7, 'helper:dev-a', 'warn', 'box-a: no report'],
      [5, 'helper:this-computer', 'warn', 'from the row'],
      [4, 'helper:dev-a', 'info', 'box-a: report back, 1 session held'],
    ])
  })
})
