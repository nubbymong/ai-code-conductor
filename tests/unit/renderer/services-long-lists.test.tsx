// @vitest-environment jsdom
/**
 * The Services page with a lot on it (2.1.3-beta.43, #850), made-up: twelve machines, forty sessions on one of them and
 * names of two hundred characters:
 *  - every session is a line, once, with its own figures, in the sidebar's order whatever order main answers in: a tab,
 *    then its partner terminal; what no open tab names, last;
 *  - a long name is one line that says itself in full at a hover;
 *  - each card has ids of its own, and one read;
 *  - focus stays on the element it was on when another card goes.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { createHash } from 'crypto'
import {
  createInitialHealth, HELPER_HEALTH_READ_EVERY_MS, type DiagnosticsSnapshot, type HelperHealthMachine, type HelperHealthSnapshot, type MachineUsage, type ServiceHealth,
} from '../../../src/shared/service-health'
import type { MachineStatus } from '../../../src/shared/machines'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import { machineName, SERVICES_MACHINES_EVERY_READS } from '../../../src/renderer/components/services/servicesModel'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { remoteIdsKnown } from '../../helpers/remote-ids-known'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'
import { clearSpawned, markSpawned } from '../../../src/renderer/ptyTracker'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const MB = 1024 * 1024
const NOW = 1_765_200_000_000
const MACHINES = 12
const SESSIONS = 40
const did = (i: number) => `dev-box-${String(i).padStart(4, '0')}`
const BIG = did(1)
const LONG = 'A very long session name '.repeat(8).trim()
const LONG_BOX = 'A very long machine name '.repeat(8).trim()
const sidOfTab = (tab: string) => 'rm' + createHash('sha256').update(`aicc-remote-session\0${tab}`).digest('hex').slice(0, 30)
const tabId = (i: number) => `tab-${String(i).padStart(2, '0')}`
const tabName = (i: number) => (i === 3 ? LONG : `Tab ${String(i).padStart(2, '0')}`)

function machine(over: Partial<HelperHealthMachine> & { id: string }): HelperHealthMachine {
  return {
    holders: 0, answered: 0, older: 0, held: 0, cpu: null, mem: null, up: null, started: null, errors: 0, version: null, readAt: null,
    history: { cpu: [], mem: [] }, linkedAt: over.holders ? NOW : null, lostAt: null, stoppedReporting: false,
    ...over,
  }
}
const snapshot = (): HelperHealthSnapshot => ({
  capturedAt: NOW,
  since: NOW - 86_400_000,
  machines: [
    machine({ id: 'this-computer' }),
    ...Array.from({ length: MACHINES - 1 }, (_, i) => {
      const n = i === 0 ? SESSIONS : 1
      return machine({ id: did(i + 1), holders: n, answered: n, held: n, cpu: 0, mem: 7 * MB, up: 600, started: NOW - 600_000, version: [0, 4, 0], readAt: NOW })
    }),
  ],
})
const view = (i: number): RemoteMachineView => ({
  did: did(i), hostName: i === 2 ? LONG_BOX : `Box ${i}`, kind: 'linux', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, label: 'saved', name: 'saved', target: `dev@box${i}:22`,
  checked: true, lastCheck: { at: NOW - 300_000, ok: true }, helperVersion: '0.4.0', inUse: i === 1 ? SESSIONS : 1,
}) as RemoteMachineView
const views = (without?: string) => Array.from({ length: MACHINES - 1 }, (_, i) => view(i + 1)).filter((v) => v.did !== without)

const SERVICE = (id: string, label: string): ServiceHealth => ({ ...createInitialHealth(id, label, 'utility-process'), state: 'listening', pid: 1, startedAt: NOW - 600_000 }) as ServiceHealth
const DIAG: DiagnosticsSnapshot = {
  capturedAt: NOW,
  services: [SERVICE('hooks', 'Hooks gateway'), SERVICE('logging', 'Transcripts'), SERVICE('tokenomics', 'Tokenomics'), SERVICE('watchdog', 'Watchdog'), SERVICE('mcp', 'MCP server')],
}

/** The big machine's answer, its sessions in no order of the sidebar's: the last tab first, one nobody names among them, a partner before its tab. */
function bigAnswer(): MachineUsage {
  const sessions = Array.from({ length: SESSIONS - 2 }, (_, i) => ({ session: sidOfTab(tabId(SESSIONS - 3 - i)), cpu: 10, mem: (SESSIONS - 3 - i + 1) * MB }))
  sessions.splice(5, 0, { session: 'rm' + 'f'.repeat(30), cpu: 1, mem: MB })
  sessions.unshift({ session: sidOfTab(`${tabId(0)}-partner`), cpu: 1, mem: 100 * MB })
  return { machine: BIG, at: NOW, helper: { cpu: 0, mem: 7 * MB }, sessions }
}

let api: { machineUsage: ReturnType<typeof vi.fn>; state: ReturnType<typeof vi.fn> }
function mockApi(): void {
  api = {
    machineUsage: vi.fn(async (key: string) => (key === BIG ? bigAnswer() : { machine: key, at: NOW, helper: { cpu: 0, mem: 7 * MB }, sessions: [] })),
    state: vi.fn().mockResolvedValue({ machines: views() }),
  }
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(DIAG), restart: vi.fn(), onUpdate: vi.fn(() => () => {}), helpers: vi.fn().mockResolvedValue(snapshot()),
      appUsage: vi.fn().mockResolvedValue({ at: NOW, main: { cpu: 0, mem: MB }, window: { cpu: 0, mem: MB }, gpu: { cpu: 0, mem: MB }, started: NOW - 1000 }),
      machineUsage: api.machineUsage,
    },
    machines: { status: vi.fn().mockResolvedValue({ id: 'this-computer', name: 'This computer', helper: { state: 'ready', version: '0.4.0' }, sessions: [] } as unknown as MachineStatus), remote: { state: api.state, check: vi.fn() } },
    debug: { openFolder: vi.fn() },
  }
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root | null = null
let container: HTMLElement | null = null
async function settle(): Promise<void> {
  await act(async () => { await remoteIdsKnown() })
  for (let i = 0; i < 20; i++) await act(async () => { await Promise.resolve() })
}
async function render(): Promise<HTMLElement> {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, servicesView: 'advanced' }, updateSettings: vi.fn() as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root!.render(React.createElement(ConductorServicesPanel, { open: true, onClose: () => {}, onOpenMachine: () => {} })) })
  await settle()
  return container
}

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const all = (c: ParentNode, sel: string) => Array.from(c.querySelectorAll(sel)) as HTMLElement[]
const card = (c: ParentNode, key: string) => c.querySelector(`.svc-card[data-helper="${key}"]`) as HTMLElement
const sessionsOf = (el: ParentNode) => all(el, '[data-testid$="-usage-sessions"] [data-session]')

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false })
  vi.setSystemTime(NOW)
  useSessionStore.setState({
    sessions: [
      ...Array.from({ length: SESSIONS - 2 }, (_, i) => ({ id: tabId(i), label: tabName(i), color: '#34b39a', sessionType: 'ssh', remoteDid: BIG, sshConfig: { host: 'box1', port: 22, username: 'dev' } })),
      ...Array.from({ length: MACHINES - 2 }, (_, i) => ({ id: `other-${i}`, label: `Other ${i}`, color: '#3a6ff0', sessionType: 'ssh', remoteDid: did(i + 2), sshConfig: { host: `box${i + 2}`, port: 22, username: 'dev' } })),
    ] as any,
  })
  markSpawned(`${tabId(0)}-partner`)
  mockApi()
})

afterEach(async () => {
  if (root) await act(async () => { root!.unmount() })
  container?.remove()
  root = null
  container = null
  clearSpawned(`${tabId(0)}-partner`)
  vi.useRealTimers()
  useSessionStore.setState({ sessions: [] })
})

describe('twelve machines and forty sessions on one', () => {
  it('a card for each, one read each, every id on the page once', async () => {
    const c = await render()
    expect(all(c, '.svc-card')).toHaveLength(MACHINES)
    expect(api.machineUsage.mock.calls.map((x) => x[0]).sort()).toEqual(views().map((v) => v.did).sort())
    const ids = all(c, '[data-testid]').map((el) => el.getAttribute('data-testid')!).filter((id) => !id.startsWith('services-spark') && id !== 'services-helper-machine' && id !== 'machine-mark')
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
    expect(text(c.querySelector('[data-testid="services-counts"]'))).toBe(`5 services, ${MACHINES} machines, ${SESSIONS + MACHINES - 2} sessions`)
  })

  it('is drawn whole within 50 ms of the test\'s own clock, and draws nothing more after it', async () => {
    const c = await render()
    // No timer has run: every card and every line is there as soon as the reads answered.
    expect(Date.now()).toBe(NOW)
    expect(all(c, '.svc-card')).toHaveLength(MACHINES)
    expect(sessionsOf(card(c, BIG))).toHaveLength(SESSIONS)
    // The cards: the panel's own open state (its entry, on the next frame) is not theirs.
    const cards = () => c.querySelector('.svc-cards')!.innerHTML
    const drawn = cards()
    await act(async () => { await vi.advanceTimersByTimeAsync(50) })
    await settle()
    expect(cards()).toBe(drawn)
  })

  it('forty sessions are forty lines, each once with its own figures, in the sidebar\'s order, a partner after its tab and what no tab names last', async () => {
    const c = await render()
    const lines = sessionsOf(card(c, BIG))
    expect(lines).toHaveLength(SESSIONS)
    const names = lines.map((l) => text(l.querySelector('.svc-use-n')))
    const want = Array.from({ length: SESSIONS - 2 }, (_, i) => tabName(i))
    want.splice(1, 0, `${tabName(0)} terminal`)
    want.push('Session')
    expect(names).toEqual(want)
    // Each line has the memory main answered for that session and no other.
    const mem = lines.map((l) => text(l.querySelector('[data-cell="mem"]')))
    const wantMem = Array.from({ length: SESSIONS - 2 }, (_, i) => `${i + 1} MB`)
    wantMem.splice(1, 0, '100 MB')
    wantMem.push('1 MB')
    expect(mem).toEqual(wantMem)
    // The neighbours hold their own.
    expect(sessionsOf(card(c, did(2)))).toHaveLength(1)
    expect(card(c, BIG).closest('[data-long]')).not.toBeNull()
  })

  // jsdom lays nothing out: the rules are read from the sheet. Floats keep the order of the cards in the page.
  it('with a long list on a card the next cards take the space under a shorter one, by the sheet alone', () => {
    const long = '.svc-panel:not(.sen-panel)[data-view="advanced"]:not([data-solo]) .svc-cards[data-long]'
    expect(SERVICES_CSS).toContain(`${long} { display: flow-root; margin: 0 -6px -6px 0; }`)
    expect(SERVICES_CSS).toContain(`${long} > .svc-card { float: left; width: calc((100% - 18px) / 3); margin: 0 6px 6px 0; }`)
    expect(SERVICES_CSS).toContain(`${long} > .svc-card[data-local] { width: calc((100% - 18px) / 3 * 2 + 6px); }`)
    // The second card stands on the right: a left float could not come under this computer's card past a longer left one.
    expect(SERVICES_CSS).toContain(`${long} > .svc-card:nth-child(2) { float: right; }`)
  })

  it('a long name is one line that says itself at a hover, on a session and on a machine', async () => {
    const c = await render()
    const long = sessionsOf(card(c, BIG)).map((l) => l.querySelector('.svc-use-n') as HTMLElement).filter((el) => text(el) === LONG)
    expect(long.map((el) => el.getAttribute('title'))).toEqual([LONG])
    const name = card(c, did(2)).querySelector('.svc-name') as HTMLElement
    // A machine's name is the one the app shows everywhere (machineName cuts it): the card, its hover and its label agree.
    const shown = machineName(view(2))
    expect(shown.length).toBeLessThan(LONG_BOX.length)
    expect([text(name), name.getAttribute('title'), card(c, did(2)).getAttribute('aria-label')]).toEqual([shown, shown, shown])
  })

  it('focus stays on the element it was on when another card goes', async () => {
    const c = await render()
    const dots = card(c, did(7)).querySelector('.svc-dots') as HTMLButtonElement
    act(() => { dots.focus() })
    expect(document.activeElement).toBe(dots)
    api.state.mockResolvedValue({ machines: views(did(3)) })
    await act(async () => { await vi.advanceTimersByTimeAsync(HELPER_HEALTH_READ_EVERY_MS * SERVICES_MACHINES_EVERY_READS) })
    await settle()
    expect(card(c, did(3))).toBeNull()
    expect(all(c, '.svc-card')).toHaveLength(MACHINES - 1)
    expect(document.activeElement).toBe(dots)
    expect(card(c, did(7)).contains(dots)).toBe(true)
  })
})
