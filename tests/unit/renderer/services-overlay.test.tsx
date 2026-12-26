// @vitest-environment jsdom
/**
 * The Services overlay against the approved Services v3 (2.1.3-beta.32, plan
 * v3.3 lane L17 step L17.2; canvas 3a630ec365a28249cda4d8c6,
 * R3). The App section's rows are in conductor-services-panel.test.tsx.
 *
 *  - Simple, the default: This computer and each added machine, by its own
 *    name, one card each: its state as one word, its system line, its
 *    sessions, CPU and memory from its helper's report; "No report" for a
 *    helper that gives none (one before 0.3.0, or a silent one), never an
 *    error; a machine that needs you shows D57's line and its one action;
 *  - Advanced: every item open (the half hour of CPU and memory, Up, Errors,
 *    Report, the started line), and under the two sections the week's one line,
 *    and no block of the terminals, the Watchdog or events (#849);
 *  - the history chart: the newest sample at the right edge, a missing one
 *    breaking the line;
 *  - the overlay reads the helpers' reports when it opens and every 10 s
 *    while it is open, and no more once it closes;
 *  - the no-sentence check on the whole overlay, both views;
 *  - the model's own rules (servicesModel.ts);
 *  - review round 2: a machine whose tab gave up its link stays unreachable
 *    until a link opens, a Check answers or the tab is closed; a tab that has
 *    not linked yet reads reconnecting from when the overlay first read it,
 *    and the last-seen line is never the app's start; no Start for a helper
 *    that is not installed; the menu leads with the action while it is on
 *    its way.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import {
  createInitialHealth, HELPER_HEALTH_OPEN_EVERY_MS, HELPER_HEALTH_READ_EVERY_MS, HELPER_HEALTH_RECONNECT_MS,
  type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot, type ServiceHealth,
} from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { lastCheckLine, machineReasonText } from '../../../src/shared/machine-reason-words'
import { sentencesIn } from './no-sentence-harness'
import {
  SERVICES_MACHINES_EVERY_READS, SPARK_W, clockText, cpuText, dateText, endedTabsByMachine, machineName, memText, spanText, sparkPaths, waitStarts,
} from '../../../src/renderer/components/services/servicesModel'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const ramp = (n: number, f: (i: number) => number | null) => Array.from({ length: n }, (_, i) => f(i))

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null, stoppedReporting: false,
    ...over,
  }
}

/** This computer with four sessions; a machine with two; another whose helper is older. */
function helpersSnap(): HelperHealthSnapshot {
  return {
    capturedAt: NOW,
    since: NOW - 86_400_000,
    machines: [
      machine({ id: 'this-computer', holders: 4, answered: 4, held: 4, cpu: 30, mem: 76 * MB, up: 141_000, started: NOW - 141_000_000, errors: 0, version: [0, 3, 0], readAt: NOW - 12_000, history: { cpu: ramp(30, (i) => 10 + i), mem: ramp(30, (i) => (70 + (i % 5)) * MB) } }),
      machine({ id: 'dev-lab-pi-0001', holders: 2, answered: 2, held: 2, cpu: 0, mem: 13 * MB, up: 27_900, started: NOW - 27_900_000, errors: 2, version: [0, 3, 0], readAt: NOW - 4_000, history: { cpu: [5, null, 3, 4], mem: [12 * MB, null, 13 * MB, 13 * MB] } }),
      machine({ id: 'dev-build-0002', holders: 1, answered: 0, older: 1 }),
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

/** The Session helper row main pushes for each state of This computer's
 *  helper (service-registry.ts sessionHelperRow): the same source as the status. */
function helperRow(state: MachineStatus['helper']['state'] = 'ready', lastError?: string): ServiceHealth {
  const row = { ...createInitialHealth('helper', 'Session helper', 'helper'), state: state === 'ready' ? 'listening' : state === 'starting' ? 'starting' : 'crashed' } as ServiceHealth
  if (row.state === 'crashed' && lastError) row.lastError = { message: lastError, ts: NOW - 1000 }
  return row
}

const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [
    { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening', port: 43909, pid: 4242, startedAt: NOW - 5_000_000 },
    helperRow('ready'),
  ],
  watchdog: { activeSessions: 1, waitingSessions: 0, silentSessions: 1, throttle: { stallsLastMin: 0, tickMs: 5000 }, sessions: [{ sessionId: 'sess-abcdef12', status: 'watching', gaveUp: false, waitUntil: null, silent: true, idleMs: 480_000 }] },
}

interface Api {
  helpers: ReturnType<typeof vi.fn>
  status: ReturnType<typeof vi.fn>
  remoteState: ReturnType<typeof vi.fn>
  check: ReturnType<typeof vi.fn>
  selfTest: ReturnType<typeof vi.fn>
  /** Pushes a diagnostics snapshot, as main does at each change. */
  push: (d: DiagnosticsSnapshot) => Promise<void>
}

function mockApi(opts: { helpers?: HelperHealthSnapshot; status?: MachineStatus; machines?: RemoteMachineView[]; diag?: DiagnosticsSnapshot } = {}): Api {
  let onUpdate: ((d: DiagnosticsSnapshot) => void) | null = null
  const api: Api = {
    helpers: vi.fn().mockResolvedValue(opts.helpers ?? helpersSnap()),
    status: vi.fn().mockResolvedValue(opts.status ?? status()),
    remoteState: vi.fn().mockResolvedValue({ machines: opts.machines ?? MACHINES() }),
    check: vi.fn().mockResolvedValue({ ok: true }),
    selfTest: vi.fn().mockResolvedValue({ ok: true, at: NOW }),
    push: async (d) => { await act(async () => { onUpdate?.(d) }); await settle() },
  }
  const snap = opts.helpers ?? helpersSnap()
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(opts.diag ?? DIAG),
      restart: vi.fn().mockResolvedValue({ ok: true }),
      onUpdate: vi.fn((cb: (d: DiagnosticsSnapshot) => void) => { onUpdate = cb; return () => { onUpdate = null } }),
      helpers: api.helpers,
      // The reads of the figures (2.1.3-beta.43): the app takes nothing, and a machine's helper what its report
      // says. As main's reader answers, there is a line for each holder: one that gave no report has no figure and is
      // counted as giving none; the others' sessions take nothing.
      appUsage: vi.fn().mockResolvedValue({ at: NOW, main: { cpu: 0, mem: 0 }, window: { cpu: 0, mem: 0 }, gpu: { cpu: 0, mem: 0 }, started: NOW - 3_600_000 }),
      machineUsage: vi.fn(async (key: string) => {
        const m = snap.machines.find((x) => x.id === key)
        const sessions = Array.from({ length: m?.holders ?? 0 }, (_, i) => ({ session: `pt${String(i).padStart(30, '0')}`, ...(i < m!.answered ? { cpu: 0, mem: 0 } : { cpu: null, mem: null }) }))
        return { machine: key, at: NOW, helper: { cpu: m && m.answered > 0 ? m.cpu : null, mem: m && m.answered > 0 ? m.mem : null }, sessions }
      }),
    },
    machines: { status: api.status, runSelfTest: api.selfTest, remote: { state: api.remoteState, check: api.check } },
  }
  return api
}

/** DIAG with This computer's Session helper row in `state`. */
function diagWith(state: MachineStatus['helper']['state'], lastError?: string): DiagnosticsSnapshot {
  return { ...DIAG, services: DIAG.services.map((s) => (s.id === 'helper' ? helperRow(state, lastError) : s)) }
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
type PanelProps = { onClose?: () => void; onOpenMachine?: (did: string | null) => void }
async function render(open = true, props: PanelProps = {}): Promise<HTMLElement> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {}, ...props })) })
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
/** A card's figures, each its own part as drawn (the unseen separators between them left out, and the
 *  "Helper" word that leads the line in Advanced: it is there in Simple too, out of sight, and the
 *  panel's styles keep it so; services-usage.test.tsx holds that). */
const parts = (el: Element | null | undefined) => Array.from(el?.children ?? []).filter((e) => !e.classList.contains('svc-sep') && !e.classList.contains('svc-who')).map((e) => text(e))
/** The line's text as Simple shows it: without the out-of-sight "Helper" word. */
const shown = (el: Element | null | undefined) => { const copy = el!.cloneNode(true) as Element; copy.querySelectorAll('.svc-who').forEach((w) => w.remove()); return copy.textContent }

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
  vi.clearAllMocks()
  useSessionStore.setState({ sessions: [] })
})

describe('Simple, the default: This computer and each added machine, one card each', () => {
  it('This computer first, then each machine by its own name (the user\'s name where they gave one)', async () => {
    mockApi()
    const c = await render()
    expect(panelOf(c).getAttribute('data-view')).toBe('simple')
    const cards = Array.from(c.querySelectorAll('.svc-card')).map((el) => [el.getAttribute('data-helper'), text(el.querySelector('.svc-name'))])
    expect(cards).toEqual([['this-computer', 'This computer'], ['dev-lab-pi-0001', 'lab-pi'], ['dev-build-0002', 'build-box']])
    expect(text(c.querySelector('[data-testid="services-counts"]'))).toContain('3 machines')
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

  it('a helper before 0.3.0 (or one that does not answer) is 1 no report, never an error; its version is the machine\'s own', async () => {
    mockApi()
    const c = await render()
    const old = card(c, 'dev-build-0002')
    expect(text(old.querySelector('.svc-st'))).toBe('healthy')
    expect(old.getAttribute('data-tone')).toBe('ok')
    expect(parts(old.querySelector('[data-stats]'))).toEqual(['1 session', '1 no report', 'reachable'])
    expect(text(old.querySelector('[data-system]'))).toBe('Rocky Linux 10 · x86-64 · helper 0.2.0')
    expect(old.textContent).not.toMatch(/error|fail/i)
  })

  it('a machine with no tab open has no helper running: its sessions, and nothing more; this computer says the app\'s own', async () => {
    mockApi({ helpers: { capturedAt: NOW, since: NOW - 60_000, machines: [machine({ id: 'this-computer' })] } })
    const c = await render()
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))).toEqual(['0 sessions', '0.0% CPU', '0 MB'])
    expect(parts(card(c, 'dev-lab-pi-0001').querySelector('[data-stats]'))).toEqual(['0 sessions', 'reachable'])
  })

  it('every state v3 draws for This computer: healthy, starting, failed (D57\'s line and Start)', async () => {
    const words: Array<[string, string, string]> = []
    for (const s of ['ready', 'starting', 'failed'] as const) {
      mockApi({ status: status(s), diag: diagWith(s, 'the row\'s own error') })
      const c = await render()
      const local = card(c, 'this-computer')
      words.push([text(local.querySelector('.svc-st')), local.getAttribute('data-tone') ?? '', text(local.querySelector('[data-reason]'))])
      if (s === 'failed') {
        // v3's verb: Start (the self-test, which brings a failed helper back).
        expect(text(local.querySelector('.svc-foot .svc-act'))).toBe('Start')
        await click(local.querySelector('.svc-foot .svc-act'))
        expect((window as any).electronAPI.machines.runSelfTest).toHaveBeenCalledOnce()
        expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Started')
      } else {
        expect(local.querySelector('.svc-foot .svc-act')).toBeNull()
      }
      await act(async () => { root!.unmount() })
      container!.remove()
      root = null
    }
    expect(words.map(([w, t]) => [w, t])).toEqual([['healthy', 'ok'], ['starting', 'busy'], ['failed', 'needs']])
    // D57's line for its code, then the data main gave; no reason on a state that does not need you.
    expect(words[2][2]).toBe(`${machineReasonText('helper-not-set-up')}, exit code 1`)
  })

  it('every state v3 draws for an added machine: healthy, unreachable (last seen, its reason as data, Reconnect), needs check', async () => {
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
    // v3's verb: Reconnect (the machine's Check, which reaches it again).
    expect(text(gone.querySelector('.svc-foot .svc-act'))).toBe('Reconnect')
    await click(gone.querySelector('.svc-foot .svc-act'))
    expect(api.check).toHaveBeenCalledWith('dev-gone-0003')
    expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Reconnected')
    // The machines are read again after a Check.
    expect(api.remoteState).toHaveBeenCalledTimes(2)
  })

  it('a helper\'s menu: Check now, Copy report (no Open machine without a way to open it); Copy report holds its figures and no text of the machine\'s but its name', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    ;(navigator as any).clipboard = { writeText }
    const api = mockApi()
    const c = await render()
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Check now', 'Copy report'])
    await click(items[1])
    const copied = JSON.parse(writeText.mock.calls[0][0] as string)
    expect(copied).toMatchObject({ name: 'lab-pi', state: 'healthy', sessions: 2, unreported: 0, report: { cpu: '0.0%', mem: '13 MB', errors: 2 } })
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    await click(document.querySelector('[role="menuitem"]'))
    expect(api.check).toHaveBeenCalledWith('dev-lab-pi-0001')
    expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Reachable')
  })
})

describe('Advanced: every item open, and the week\'s line', () => {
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
    const helperBlock = local.querySelector('[data-testid="svc-helper-this-computer-usage-helper"]') as HTMLElement
    const kv = Array.from(helperBlock.querySelectorAll('.svc-kv-i')).map((i) => [text(i.querySelector('.svc-k')), text(i.querySelector('.svc-v'))])
    expect(kv).toEqual([['Up', '1d 15h'], ['Errors', '0'], ['Report', '12s']])
    expect(text(local.querySelector('[data-started]'))).toBe(`Started ${dateText(NOW - 141_000_000)}`)
    const pi = card(c, 'dev-lab-pi-0001')
    expect(pi.querySelector('[data-testid$="-usage-helper"] .svc-kv [data-hot]')?.textContent).toBe('2')
    expect(text(card(c, 'dev-build-0002').querySelector('[data-no-report]:not([data-part])'))).toBe('No report')
    await click(c.querySelector('[data-testid="services-view-simple"]'))
    expect(panelOf(c).getAttribute('data-view')).toBe('simple')
  })

  it('the week\'s line stands at the foot of this computer\'s card, none in Simple, and no block of the terminals, the Watchdog or events', async () => {
    mockApi({ diag: { ...DIAG, weekTotal: { times: 3, ms: 9_000 }, freezes: [{ at: NOW - 60_000, ms: 8_800, kind: 'main', report: 'r1' }] } })
    const c = await render()
    expect(c.querySelector('[data-testid="services-week"]')).toBeNull()
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    const scroll = c.querySelector('[data-testid="svc-main-scroll"]') as HTMLElement
    const line = c.querySelector('[data-testid="services-week"]') as HTMLElement
    expect(Array.from(scroll.children).map((el) => el.className)).toEqual(['svc-cards'])
    expect(card(c, 'this-computer').lastElementChild).toBe(line)
    expect(c.querySelector('[data-testid="services-advanced"]')).toBeNull()
    expect(c.querySelector('[data-testid="services-freezes"]')).toBeNull()
    expect(text(line)).toBe('This weekTimes3Length9.0sCopy')
    expect(text(panelOf(c))).not.toMatch(/sess-abc|Watchdog|PTY|Event log|Freezes today/)
    // A press on a card opens nothing and lights nothing: it is no button.
    await click(card(c, 'dev-lab-pi-0001'))
    expect([card(c, 'dev-lab-pi-0001').getAttribute('aria-current'), card(c, 'dev-lab-pi-0001').getAttribute('role'), card(c, 'dev-lab-pi-0001').getAttribute('tabindex')]).toEqual([null, 'group', null])
    await click(c.querySelector('[data-testid="services-view-simple"]'))
    expect(c.querySelector('[data-testid="services-week"]')).toBeNull()
  })

  // The Session helper row is This computer's card. Its Up is the one the
  // holders report (a real start time), and no Restarts: nobody counts one.
  it('the Session helper row is This computer\'s card: its figures are Up, Errors and Report, never Restarts', async () => {
    mockApi()
    const c = await render()
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    const helperBlock = card(c, 'this-computer').querySelector('[data-testid="svc-helper-this-computer-usage-helper"]') as HTMLElement
    expect(Array.from(helperBlock.querySelectorAll('.svc-kv .svc-k')).map((k) => k.textContent)).toEqual(['Up', 'Errors', 'Report'])
    expect(text(helperBlock)).not.toMatch(/Restarts/)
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

  it('when it opens (the held figures at once, then a fresh read) and a little past every 10 s while it is open; no more once it closes', async () => {
    const api = mockApi()
    await render(true)
    expect(api.helpers.mock.calls).toEqual([[true, false], [true, true]])
    expect(api.status).toHaveBeenCalledOnce()
    expect(api.remoteState).toHaveBeenCalledOnce()
    // A little past 10 s, so main finds each holder due (its bound is one ask every 10 s).
    expect(HELPER_HEALTH_READ_EVERY_MS).toBeGreaterThan(HELPER_HEALTH_OPEN_EVERY_MS)
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS - 1) })
    expect(api.helpers).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(api.helpers).toHaveBeenCalledTimes(3)
    expect(api.helpers.mock.calls[2]).toEqual([true, true])
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
    expect(api.helpers).toHaveBeenCalledTimes(4)
    await rerender(false)
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS * 6) })
    expect(api.helpers).toHaveBeenCalledTimes(4)
  })

  it('the states stay live while it is open: This computer\'s status with every read, the machines\' list every third (review round 1)', async () => {
    const api = mockApi()
    await render(true)
    expect([api.status.mock.calls.length, api.remoteState.mock.calls.length]).toEqual([1, 1])
    for (let i = 1; i <= SERVICES_MACHINES_EVERY_READS * 2; i++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
      expect(api.status).toHaveBeenCalledTimes(1 + i)
      expect(api.remoteState).toHaveBeenCalledTimes(1 + Math.floor(i / SERVICES_MACHINES_EVERY_READS))
    }
  })

  it('a read answered after a later one is not drawn over it', async () => {
    const api = mockApi()
    let late!: (s: HelperHealthSnapshot) => void
    const fresh = helpersSnap()
    const stale = { ...helpersSnap(), machines: [machine({ id: 'this-computer', holders: 9, answered: 9, held: 9 })] }
    api.helpers.mockReset()
    api.helpers.mockImplementationOnce(() => new Promise((r) => { late = r })).mockResolvedValue(fresh)
    const c = await render(true)
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))[0]).toBe('4 sessions')
    await act(async () => { late(stale) })
    await settle()
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))[0]).toBe('4 sessions')
  })
})

describe('review round 1: a machine\'s holders that answer in part', () => {
  /** This computer and a machine, each with five holders: one on 0.3.0 that answered, four older. */
  function mixed(): HelperHealthSnapshot {
    return {
      ...helpersSnap(),
      machines: [
        machine({ id: 'this-computer', holders: 5, answered: 1, older: 4, held: 1, cpu: 10, mem: 4 * MB, up: 60, started: NOW - 60_000, version: [0, 3, 0], readAt: NOW - 2_000 }),
        machine({ id: 'dev-lab-pi-0001', holders: 5, answered: 1, older: 3, held: 1, cpu: 10, mem: 4 * MB, up: 60, started: NOW - 60_000, version: [0, 3, 0], readAt: NOW - 2_000 }),
      ],
    }
  }

  it('every holder is a session, and the figures carry how many gave no report', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    ;(navigator as any).clipboard = { writeText }
    mockApi({ helpers: mixed() })
    const c = await render()
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))).toEqual(['5 sessions', '0.1% CPU', '4 MB', '4 no report'])
    expect(parts(card(c, 'dev-lab-pi-0001').querySelector('[data-stats]'))).toEqual(['5 sessions', '0.1% CPU', '4 MB', '4 no report', 'reachable'])
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    await click(Array.from(document.querySelectorAll('[role="menuitem"]')).find((b) => b.textContent === 'Copy report')!)
    expect(JSON.parse(writeText.mock.calls[0][0] as string)).toMatchObject({ name: 'lab-pi', sessions: 5, unreported: 4 })
  })

  it('all of them answered: no mark; none answered: that many give no report, with each holder a session', async () => {
    mockApi({ helpers: { ...helpersSnap(), machines: [machine({ id: 'this-computer', holders: 3, answered: 0, older: 3 })] } })
    const c = await render()
    expect(parts(card(c, 'this-computer').querySelector('[data-stats]'))).toEqual(['3 sessions', '0.0% CPU', '0 MB', '3 no report'])
    expect(parts(card(c, 'dev-lab-pi-0001').querySelector('[data-stats]'))).toEqual(['0 sessions', 'reachable'])
  })
})

describe('review round 1: the card\'s line reads with its separators', () => {
  it('its text and a screen reader read each figure apart; the separators are not seen', async () => {
    mockApi()
    const c = await render()
    expect(shown(card(c, 'this-computer').querySelector('[data-stats]'))).toBe('4 sessions, 0.3% CPU, 76 MB')
    expect(shown(card(c, 'dev-lab-pi-0001').querySelector('[data-stats]'))).toBe('2 sessions, 0.0% CPU, 13 MB, reachable')
    expect(shown(card(c, 'dev-build-0002').querySelector('[data-stats]'))).toBe('1 session, 1 no report, reachable')
    // Unseen: out of the flow and clipped, so the line looks as v3 draws it.
    const css = (await import('../../../src/renderer/components/services/servicesCss')).SERVICES_CSS
    expect(css).toMatch(/\.svc-panel \.svc-sep \{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset\(50%\);/)
  })
})

describe('review round 1: the states follow the live reads', () => {
  it('This computer follows the Session helper row main pushes, over a status read earlier', async () => {
    const api = mockApi({ status: status('ready'), diag: diagWith('ready') })
    const c = await render()
    expect(text(card(c, 'this-computer').querySelector('.svc-st'))).toBe('healthy')
    await api.push(diagWith('failed', 'helper exited, code 1'))
    const local = card(c, 'this-computer')
    expect([text(local.querySelector('.svc-st')), local.getAttribute('data-tone')]).toEqual(['failed', 'needs'])
    // The status still says ready: the reason is the row's own, as data.
    expect(text(local.querySelector('[data-reason]'))).toBe('helper exited, code 1')
    expect(text(local.querySelector('.svc-foot .svc-act'))).toBe('Start')
    // And back: a row that runs again is healthy, though the status read failed.
    await api.push(diagWith('ready'))
    expect(text(card(c, 'this-computer').querySelector('.svc-st'))).toBe('healthy')
  })

  it('a row that is down where the status says not installed keeps that word', async () => {
    mockApi({ status: status('not-installed'), diag: diagWith('not-installed') })
    const c = await render()
    expect(text(card(c, 'this-computer').querySelector('.svc-st'))).toBe('not installed')
  })

  it('a machine whose tabs have no link to its helper: reconnecting from when it was first read so, then unreachable with when it was last linked and Reconnect; never reachable', async () => {
    vi.useFakeTimers()
    const recent = NOW - 30_000
    const long = NOW - HELPER_HEALTH_RECONNECT_MS - 60_000
    const snap: HelperHealthSnapshot = {
      ...helpersSnap(),
      machines: [
        machine({ id: 'this-computer' }),
        machine({ id: 'dev-a', holders: 0, linkedAt: recent }),
        machine({ id: 'dev-b', holders: 0, linkedAt: long }),
      ],
    }
    const api = mockApi({
      helpers: snap,
      machines: [
        view({ did: 'dev-a', hostName: 'box-a', inUse: 2, lastSeen: NOW - 3_600_000 }),
        view({ did: 'dev-b', hostName: 'box-b', inUse: 1, lastSeen: NOW - 3_600_000 }),
        view({ did: 'dev-c', hostName: 'box-c', inUse: 0 }),
      ],
    })
    const c = await render()
    // Read now for the first time: both are on their way, whatever their last link was.
    for (const did of ['dev-a', 'dev-b']) {
      const x = card(c, did)
      expect([text(x.querySelector('.svc-st')), x.getAttribute('data-tone')]).toEqual(['reconnecting', 'busy'])
    }
    expect(parts(card(c, 'dev-a').querySelector('[data-stats]'))).toEqual(['2 sessions'])
    // Past the wait, with no link: unreachable, since when each was last linked, never reachable.
    api.helpers.mockResolvedValue({ ...snap, capturedAt: NOW + HELPER_HEALTH_RECONNECT_MS })
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
    const a = card(c, 'dev-a')
    expect([text(a.querySelector('.svc-st')), a.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(text(a.querySelector('[data-reason]'))).toBe(lastCheckLine(clockText(recent)))
    const b = card(c, 'dev-b')
    expect([text(b.querySelector('.svc-st')), b.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(text(b.querySelector('[data-reason]'))).toBe(lastCheckLine(clockText(long)))
    expect(b.querySelector('[data-stats]')!.textContent).not.toMatch(/reachable/)
    expect(text(b.querySelector('.svc-foot .svc-act'))).toBe('Reconnect')
    await click(b.querySelector('.svc-foot .svc-act'))
    expect(api.check).toHaveBeenCalledWith('dev-b')
    // No tab open there: no link is wanted, and it is healthy as its Check said.
    const idle = card(c, 'dev-c')
    expect([text(idle.querySelector('.svc-st')), parts(idle.querySelector('[data-stats]'))]).toEqual(['healthy', ['0 sessions', 'reachable']])
  })
})

describe('review round 2: a tab that has not linked yet', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('a tab started on a machine with no link in hours reads reconnecting from when the overlay first read it, never unreachable at once; its last-seen line is its last answer, never the app\'s start', async () => {
    const since = NOW - 3 * 3_600_000
    const lastSeen = NOW - 86_400_000
    const idle = { ...helpersSnap(), since, machines: [machine({ id: 'this-computer' })] }
    const api = mockApi({ helpers: idle, machines: [view({ did: 'dev-a', hostName: 'box-a', inUse: 0, lastSeen })] })
    const c = await render()
    expect(text(card(c, 'dev-a').querySelector('.svc-st'))).toBe('healthy')
    // The user starts a tab there: the machines' list shows it at the third read, with no link to its helper yet.
    const later = NOW + SERVICES_MACHINES_EVERY_READS * HELPER_HEALTH_READ_EVERY_MS
    api.helpers.mockResolvedValue({ ...idle, capturedAt: later })
    api.remoteState.mockResolvedValue({ machines: [view({ did: 'dev-a', hostName: 'box-a', inUse: 1, lastSeen })] })
    await act(async () => { await vi.advanceTimersByTimeAsync(SERVICES_MACHINES_EVERY_READS * HELPER_HEALTH_READ_EVERY_MS) })
    const a = card(c, 'dev-a')
    expect([text(a.querySelector('.svc-st')), a.getAttribute('data-tone')]).toEqual(['reconnecting', 'busy'])
    // Two minutes on, still no link: unreachable, last seen when it last answered.
    api.helpers.mockResolvedValue({ ...idle, capturedAt: later + HELPER_HEALTH_RECONNECT_MS })
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
    const b = card(c, 'dev-a')
    expect([text(b.querySelector('.svc-st')), b.getAttribute('data-tone')]).toEqual(['unreachable', 'needs'])
    expect(text(b.querySelector('[data-reason]'))).toBe(lastCheckLine(clockText(lastSeen)))
    expect(clockText(since)).not.toBe(clockText(lastSeen))
    // A link opens: it is healthy again, and its wait is forgotten.
    api.helpers.mockResolvedValue({ ...idle, capturedAt: later + HELPER_HEALTH_RECONNECT_MS + 10_000, machines: [machine({ id: 'this-computer' }), machine({ id: 'dev-a', holders: 1, answered: 1, held: 1, readAt: later })] })
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) })
    expect(text(card(c, 'dev-a').querySelector('.svc-st'))).toBe('healthy')
  })
})

describe('review round 2: a machine whose tab gave up its link', () => {
  /** A tab on box-a as the session store keeps it, its process ended. */
  const endedTab = (id: string, over: Record<string, unknown> = {}) => ({ id, sessionType: 'ssh', ptyExited: true, sshConfig: { host: 'box-a', port: 22, username: 'dev', remotePath: '~' }, ...over }) as any
  const box = (over: Partial<RemoteMachineView> = {}) => view({ did: 'dev-a', hostName: 'box-a', target: 'dev@box-a:22', lastSeen: NOW - 400_000, ...over })
  const GAVE_UP = NOW - 100_000
  const LINKED = NOW - 300_000
  const down = (over: Partial<HelperHealthMachine> = {}) => machine({ id: 'dev-a', holders: 0, linkedAt: LINKED, lostAt: GAVE_UP, ...over })

  /** The card of dev-a for one state of the reads and of the store, drawn and taken away. */
  async function drawn(m: HelperHealthMachine, v: RemoteMachineView, sessions: unknown[]): Promise<{ word: string; tone: string | null; stats: string[]; reason: string; action: string }> {
    useSessionStore.setState({ sessions: sessions as any })
    mockApi({ helpers: { ...helpersSnap(), machines: [machine({ id: 'this-computer' }), m] }, machines: [v] })
    const c = await render()
    const x = card(c, 'dev-a')
    const got = { word: text(x.querySelector('.svc-st')), tone: x.getAttribute('data-tone'), stats: parts(x.querySelector('[data-stats]')), reason: text(x.querySelector('[data-reason]')), action: text(x.querySelector('.svc-foot .svc-act')) }
    await act(async () => { root!.unmount() })
    container!.remove()
    root = null
    return got
  }

  it('its tab ended, no link since: unreachable with when it was last linked and Reconnect, never healthy or reachable', async () => {
    const got = await drawn(down(), box({ inUse: 0 }), [endedTab('t1')])
    expect([got.word, got.tone]).toEqual(['unreachable', 'needs'])
    expect(got.reason).toBe(lastCheckLine(clockText(LINKED)))
    expect(got.stats).toEqual(['0 sessions'])
    expect(got.action).toBe('Reconnect')
  })

  it('and it stays so until a link opens, a Check answers after the loss, or its tab is closed', async () => {
    // Its tab is closed: nothing wants a link there.
    expect((await drawn(down(), box(), [])).word).toBe('healthy')
    // Another machine's tab, or a tab that never started, is not its tab.
    expect((await drawn(down(), box(), [endedTab('t1', { sshConfig: { host: 'elsewhere', port: 22, username: 'dev', remotePath: '~' } }), endedTab('t2', { neverStarted: true })])).word).toBe('healthy')
    // A tab that ended with its link not given up on (its CLI finished): the machine is as its Check said.
    expect(await drawn(down({ lostAt: null }), box(), [endedTab('t1')])).toMatchObject({ word: 'healthy', stats: ['0 sessions', 'reachable'] })
    // A Check answered after the loss.
    expect((await drawn(down(), box({ lastSeen: GAVE_UP + 1_000 }), [endedTab('t1')])).word).toBe('healthy')
    // A link is open to one of its holders.
    expect((await drawn(down({ holders: 1, answered: 1, held: 1 }), box(), [endedTab('t1')])).word).toBe('healthy')
    // Its tab started again (the Reconnect on its notice): on its way, not lost.
    expect((await drawn(down(), box({ inUse: 1 }), [endedTab('t1')])).word).toBe('reconnecting')
  })

  it('a machine no pass saw linked is still known to have lost its link, by its given-up time alone', async () => {
    const got = await drawn(machine({ id: 'dev-a', holders: 0, linkedAt: null, lostAt: GAVE_UP }), box(), [endedTab('t1')])
    expect([got.word, got.reason]).toEqual(['unreachable', lastCheckLine(clockText(NOW - 400_000))])
  })
})

describe('review round 2: the actions as v3 draws them', () => {
  it('a helper that is not installed has no Start: its self-test cannot mend it', async () => {
    mockApi({ status: status('not-installed'), diag: diagWith('not-installed') })
    const c = await render(true, { onOpenMachine: () => {} })
    const local = card(c, 'this-computer')
    expect(text(local.querySelector('.svc-st'))).toBe('not installed')
    expect(local.querySelector('.svc-foot .svc-act')).toBeNull()
    await click(local.querySelector('.svc-dots'))
    expect((Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLElement[]).map((b) => b.textContent)).toEqual(['Check now', 'Open machine', 'Copy report'])
  })

  it('while it is on its way the menu leads with the state\'s action: Start as This computer starts, Reconnect as a machine reconnects', async () => {
    const api = mockApi({
      status: status('starting'),
      diag: diagWith('starting'),
      helpers: { ...helpersSnap(), machines: [machine({ id: 'this-computer' }), machine({ id: 'dev-a', holders: 0, linkedAt: NOW - 30_000 })] },
      machines: [view({ did: 'dev-a', hostName: 'box-a', inUse: 1 })],
    })
    const c = await render()
    expect(text(card(c, 'this-computer').querySelector('.svc-st'))).toBe('starting')
    expect(text(card(c, 'dev-a').querySelector('.svc-st'))).toBe('reconnecting')
    // On its way there is no button on the card: the state is the word.
    expect(c.querySelector('.svc-card .svc-foot .svc-act')).toBeNull()
    await click(card(c, 'this-computer').querySelector('.svc-dots'))
    let items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Start', 'Copy report'])
    await click(items[0])
    expect(api.selfTest).toHaveBeenCalledOnce()
    expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Started')
    await click(card(c, 'dev-a').querySelector('.svc-dots'))
    items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Reconnect', 'Copy report'])
    await click(items[0])
    expect(api.check).toHaveBeenCalledWith('dev-a')
    expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('Reconnected')
  })
})

describe('review round 1: a helper\'s menu as v3 draws it', () => {
  it('Check now, Open machine, Copy report; Open machine shows that machine (This computer: null) and closes the overlay', async () => {
    mockApi()
    const onOpenMachine = vi.fn()
    const onClose = vi.fn()
    const c = await render(true, { onOpenMachine, onClose })
    await click(card(c, 'dev-lab-pi-0001').querySelector('.svc-dots'))
    let items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Check now', 'Open machine', 'Copy report'])
    await click(items[1])
    expect(onOpenMachine).toHaveBeenCalledWith('dev-lab-pi-0001')
    expect(onClose).toHaveBeenCalledOnce()
    await click(card(c, 'this-computer').querySelector('.svc-dots'))
    items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    await click(items.find((b) => b.textContent === 'Open machine')!)
    expect(onOpenMachine).toHaveBeenLastCalledWith(null)
  })

  it('while it needs you, the first item is its state\'s action: Start for This computer, Reconnect for a machine', async () => {
    const api = mockApi({
      status: status('failed'),
      diag: diagWith('failed'),
      machines: [view({ did: 'dev-gone-0003', hostName: 'far-box', reachable: false, lastSeen: NOW - 60_000 })],
    })
    const c = await render(true, { onOpenMachine: () => {} })
    await click(card(c, 'this-computer').querySelector('.svc-dots'))
    let items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Start', 'Open machine', 'Copy report'])
    await click(items[0])
    expect(api.selfTest).toHaveBeenCalledOnce()
    await click(card(c, 'dev-gone-0003').querySelector('.svc-dots'))
    items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Reconnect', 'Open machine', 'Copy report'])
    await click(items[0])
    expect(api.check).toHaveBeenCalledWith('dev-gone-0003')
  })
})

/** What the overlay draws as data: the machines' names and systems, a service's name, a session's. */
const DATA = ['This computer', 'lab-pi', 'build-box', 'far-box', 'Windows 11', 'Raspberry Pi OS 13', 'Rocky Linux 10', 'Linux', 'Hooks gateway', 'sess-abc']

// Services v2 (#850): the app's log folder has a button of its own in the head,
// the folder door Settings uses, and the dots menu keeps Copy report alone.
describe('the head: Open logs folder', () => {
  function withFolderDoor(openFolder: ReturnType<typeof vi.fn>): void {
    mockApi()
    ;(window as any).electronAPI.debug = { openFolder }
  }

  it('a button in the head, in both views: one press asks the folder door once, and nothing is said when it opened', async () => {
    const openFolder = vi.fn().mockResolvedValue('/made/up/logs')
    withFolderDoor(openFolder)
    const c = await render()
    const button = () => c.querySelector('.svc-head [data-testid="services-open-logs"]') as HTMLButtonElement | null
    expect(button()?.textContent).toBe('Open logs folder')
    expect(button()?.getAttribute('type')).toBe('button')
    await click(button())
    expect(openFolder).toHaveBeenCalledTimes(1)
    expect(text(c.querySelector('[data-testid="services-note"]'))).toBe('')
    await click(c.querySelector('[data-testid="services-view-advanced"]'))
    expect(button()?.textContent).toBe('Open logs folder')
  })

  it('a folder that could not be opened is said in the note, with no tick', async () => {
    const openFolder = vi.fn().mockRejectedValue(new Error('not accepted'))
    withFolderDoor(openFolder)
    const c = await render()
    await click(c.querySelector('[data-testid="services-open-logs"]'))
    expect(openFolder).toHaveBeenCalledTimes(1)
    const note = c.querySelector('[data-testid="services-note"]') as HTMLElement
    expect(text(note)).toBe('Not opened')
    expect(note.hasAttribute('data-tick')).toBe(false)
  })

  it('the dots menu has Copy report alone', async () => {
    withFolderDoor(vi.fn())
    const c = await render()
    await click(c.querySelector('[data-testid="services-panel-menu"]'))
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Copy report'])
  })
})

describe('no sentence on the overlay', () => {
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
    expect(sentencesIn(document.querySelector('[role="menu"]')!, data)).toEqual([])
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

  it('waitStarts: a machine\'s wait is from the first read with tabs open and no link, kept while it stays so, forgotten once a link opens or no tab is open', () => {
    const snap = (at: number, holders: Record<string, number>): HelperHealthSnapshot => ({ ...helpersSnap(), capturedAt: at, machines: Object.entries(holders).map(([id, h]) => machine({ id, holders: h })) })
    const tabs = (a: number, b: number) => [view({ did: 'dev-a', inUse: a }), view({ did: 'dev-b', inUse: b })]
    const first = waitStarts(new Map(), snap(100, { 'dev-a': 0, 'dev-b': 1 }), tabs(1, 1))
    expect([...first]).toEqual([['dev-a', 100]])
    // Still so a read later: its time is kept, not the read's.
    const second = waitStarts(first, snap(200, { 'dev-a': 0, 'dev-b': 0 }), tabs(2, 1))
    expect([...second].sort()).toEqual([['dev-a', 100], ['dev-b', 200]])
    // A link opens for one, the other's tabs are closed: both forgotten; and so again later it is a new wait.
    expect(waitStarts(second, snap(300, { 'dev-a': 1, 'dev-b': 0 }), tabs(1, 0)).size).toBe(0)
    expect([...waitStarts(new Map(), snap(400, { 'dev-a': 0 }), tabs(1, 0))]).toEqual([['dev-a', 400]])
    // Nothing read yet: what was kept is kept.
    expect([...waitStarts(second, null, tabs(1, 1))].sort()).toEqual([['dev-a', 100], ['dev-b', 200]])
  })

  it('endedTabsByMachine: ssh tabs whose process ended, by the machine they are on (its kept session\'s, else its target); never a tab that never started or runs', () => {
    const on = (host: string, over: Record<string, unknown> = {}) => ({ sessionType: 'ssh', ptyExited: true, sshConfig: { host, port: 22, username: 'dev' }, ...over })
    const machines = [view({ did: 'dev-a', target: 'dev@box-a:22' }), view({ did: 'dev-b', target: 'dev@box-b:22' })]
    const got = endedTabsByMachine([
      on('box-a'), on('box-a'), on('box-b', { remoteDid: 'dev-a' }), on('box-b', { ptyExited: false }), on('box-a', { neverStarted: true }),
      on('box-a', { sessionType: 'local' }), on('nowhere'), { sessionType: 'ssh', ptyExited: true },
    ] as any, machines)
    expect([...got].sort()).toEqual([['dev-a', 3]])
  })
})

// 2.1.3-beta.44: a status read starts the session helper's program (main's `list`) unless it is asked for quietly, so the open
// page asks as before when it opens and after a Check, and quietly every time after.
describe('the open page\'s repeated reads of This computer start no session helper program', () => {
  beforeEach(() => { vi.useFakeTimers() })
  const kept = (id: string, label: string) => ({ id, kind: 'plain', label, startedAt: NOW - 1000, attached: false, tabOpen: true })
  const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS) }) }

  it('the first read and the one after Check now ask; each ten second read is quiet', async () => {
    const api = mockApi()
    const c = await render()
    expect(api.status.mock.calls).toEqual([[false]])
    for (let i = 0; i < 2 * SERVICES_MACHINES_EVERY_READS; i++) await tick()
    expect(api.status.mock.calls.slice(1)).toEqual(Array(2 * SERVICES_MACHINES_EVERY_READS).fill([true]))
    await click(card(c, 'this-computer').querySelector('.svc-dots'))
    await click(document.querySelector('[role="menuitem"]'))
    expect(api.selfTest).toHaveBeenCalledOnce()
    expect(api.status.mock.calls.at(-1)).toEqual([false])
  })

  it('a holder that ended leaves the card within one repeated read', async () => {
    let held = [kept('h1', 'API'), kept('h2', 'Web')]
    const api = mockApi()
    api.status.mockImplementation(async () => ({ ...status(), sessions: held }))
    const c = await render()
    const line = () => text(c.querySelector('[data-testid="services-card-kept-this-computer"]'))
    expect(line()).toBe('Kept: API, Web')
    held = [kept('h1', 'API')]
    await tick()
    expect(api.status.mock.calls.at(-1)).toEqual([true])
    expect(line()).toBe('Kept: API')
  })
})
