// @vitest-environment jsdom
/**
 * TK1 (2.1.3-beta.39): a service that wakes when something asks, as the user
 * meets it in Services and in the title-bar pill.
 *
 * Tokenomics sleeps while its page is closed, so its row is "asleep", not
 * "stopped": the state is one word, its Restart is off and says "Wakes on
 * open" (the two new words). A row that runs says what any row says. The
 * pill does not make an alarm of a sleeping row, or of one that is coming
 * up for a read; one that crashed or degraded still decides it.
 *
 * Host-safe: jsdom, the real panel and pill with the preload API faked.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, ServiceHealth, ServiceState } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { restartOf, serviceState } from '../../../src/renderer/components/services/servicesModel'
import { worstService } from '../../../src/renderer/lib/services-reading'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const onDemandRow = (id: string, state: ServiceState, over: Partial<ServiceHealth> = {}): ServiceHealth =>
  ({ ...createInitialHealth(id, id === 'tokenomics' ? 'Tokenomics' : `${id} service`, 'utility-process'), state, onDemand: true, ...over })
const plainRow = (id: string, state: ServiceState): ServiceHealth =>
  ({ ...createInitialHealth(id, id === 'hooks' ? 'Hooks gateway' : `${id} service`, 'utility-process'), state })
const snapOf = (...services: ServiceHealth[]): DiagnosticsSnapshot => ({ capturedAt: 1, services, log: [] })

const restartMock = vi.fn().mockResolvedValue({ ok: true })
function mockApi(snap: DiagnosticsSnapshot): void {
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: { get: vi.fn().mockResolvedValue(snap), restart: restartMock, onUpdate: vi.fn().mockReturnValue(() => {}) },
  }
}

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')
const { default: ConductorHealthPill } = await import('./fixtures/pill-with-feed')

async function mount(el: React.ReactElement): Promise<{ container: HTMLElement; unmount: () => void }> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  await act(async () => { root.render(el) })
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() })
  return { container, unmount: () => { act(() => { root.unmount() }); container.remove() } }
}
const click = async (el: Element): Promise<void> => {
  await act(async () => { (el as HTMLElement).click() })
  await act(async () => { await Promise.resolve() })
}
const rowOf = (c: HTMLElement, id: string): HTMLElement => c.querySelector(`[data-service-id="${id}"]`) as HTMLElement
const stateWord = (c: HTMLElement, id: string): string | undefined => rowOf(c, id).querySelector('.svc-st')?.textContent ?? undefined
async function menuOf(item: HTMLElement): Promise<HTMLButtonElement[]> {
  await click(item.querySelector('.svc-dots') as HTMLElement)
  return Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]')) as HTMLButtonElement[]
}

describe('the model of a row that wakes on demand', () => {
  it('stopped and on demand is asleep, off in tone, and its Restart waits for the page', () => {
    const s = onDemandRow('tokenomics', 'stopped')
    expect(serviceState(s)).toEqual({ tone: 'off', word: 'asleep' })
    expect(restartOf(s)).toEqual({ enabled: false, why: 'Wakes on open' })
  })

  it('on demand and running is running, with its Restart; every other state keeps its word', () => {
    expect(serviceState(onDemandRow('tokenomics', 'listening'))).toEqual({ tone: 'ok', word: 'running' })
    expect(restartOf(onDemandRow('tokenomics', 'listening'))).toEqual({ enabled: true, why: null })
    expect(serviceState(onDemandRow('tokenomics', 'starting'))).toEqual({ tone: 'busy', word: 'starting' })
    expect(serviceState(onDemandRow('tokenomics', 'degraded'))).toEqual({ tone: 'needs', word: 'degraded' })
    expect(serviceState(onDemandRow('tokenomics', 'crashed'))).toEqual({ tone: 'needs', word: 'down' })
  })

  it('a stopped row that is not on demand reads as it did', () => {
    expect(serviceState(plainRow('hooks', 'stopped'))).toEqual({ tone: 'off', word: 'off' })
    expect(restartOf(plainRow('hooks', 'stopped'))).toEqual({ enabled: false, why: 'Off in Settings' })
    expect(serviceState(plainRow('logging', 'stopped'))).toEqual({ tone: 'off', word: 'stopped' })
    expect(restartOf(plainRow('logging', 'stopped'))).toEqual({ enabled: false, why: 'Stopped' })
  })
})

describe('Services: the Tokenomics row asleep', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.clearAllMocks() })

  it('says Asleep in its pill, and its menu says Wakes on open beside a Restart that does nothing', async () => {
    mockApi(snapOf(plainRow('hooks', 'listening'), onDemandRow('tokenomics', 'stopped')))
    const r = await mount(React.createElement(ConductorServicesPanel, { onClose: () => {} }))
    unmount = r.unmount
    expect(stateWord(r.container, 'tokenomics')).toBe('asleep')
    expect(rowOf(r.container, 'tokenomics').getAttribute('data-tone')).toBe('off')
    // The one row reads its state in one word and no sentence.
    expect(rowOf(r.container, 'tokenomics').textContent).not.toMatch(/\./)
    const items = await menuOf(rowOf(r.container, 'tokenomics'))
    const restart = items.find((b) => b.textContent === 'Restart') as HTMLButtonElement
    expect(restart.getAttribute('aria-disabled')).toBe('true')
    expect(restart.nextElementSibling?.textContent).toBe('Wakes on open')
    await click(restart)
    expect(restartMock).not.toHaveBeenCalled()
  })

  it('woken, it is running like any row, and Restart is offered', async () => {
    mockApi(snapOf(onDemandRow('tokenomics', 'listening')))
    const r = await mount(React.createElement(ConductorServicesPanel, { onClose: () => {} }))
    unmount = r.unmount
    expect(stateWord(r.container, 'tokenomics')).toBe('running')
    const items = await menuOf(rowOf(r.container, 'tokenomics'))
    const restart = items.find((b) => b.textContent === 'Restart') as HTMLButtonElement
    expect(restart.getAttribute('aria-disabled')).toBeNull()
  })
})

describe('the title-bar pill and a row that wakes on demand', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.useRealTimers(); vi.clearAllMocks() })
  // `held`: the wrong service has been wrong for 10 s (2.1.3-beta.40: down or degraded is said only after
  // that; a row that is starting is said at once).
  const readPill = async (held: boolean, rows: ServiceHealth[]): Promise<{ tone: string; text: string; tip: string | null }> => {
    if (held) vi.useFakeTimers()
    mockApi(snapOf(...rows))
    const r = await mount(React.createElement(ConductorHealthPill, { open: false, onOpen: () => {} }))
    unmount = r.unmount
    if (held) await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    const dot = r.container.querySelector('span.rounded-full') as HTMLElement
    const tone = ['bg-green', 'bg-yellow', 'bg-red', 'bg-overlay0'].find((c) => dot.className.includes(c)) ?? ''
    return { tone, text: r.container.textContent ?? '', tip: r.container.querySelector('button')?.getAttribute('title') ?? null }
  }
  const pill = (...rows: ServiceHealth[]) => readPill(false, rows)
  const pillHeld = (...rows: ServiceHealth[]) => readPill(true, rows)

  it('a sleeping row beside running ones is green and says nothing', async () => {
    expect(await pill(plainRow('hooks', 'listening'), onDemandRow('tokenomics', 'stopped'))).toEqual({ tone: 'bg-green', text: 'Services', tip: 'Services: all running' })
  })

  it('a row coming up for a read is not "Starting": it is as it was', async () => {
    expect(await pill(plainRow('hooks', 'listening'), onDemandRow('tokenomics', 'starting'))).toEqual({ tone: 'bg-green', text: 'Services', tip: 'Services: all running' })
  })

  it('a row that is coming up beside a switched-off one does not make the pill amber', async () => {
    const got = await pill(plainRow('hooks', 'stopped'), onDemandRow('tokenomics', 'starting'))
    expect(got.tone).toBe('bg-overlay0')
    expect(got.text).toBe('Services')
  })

  it('only sleeping rows is grey and off', async () => {
    expect(await pill(onDemandRow('tokenomics', 'stopped'))).toEqual({ tone: 'bg-overlay0', text: 'Services', tip: 'Services: off' })
  })

  it('a row that crashed or degraded still decides it', async () => {
    expect((await pillHeld(plainRow('hooks', 'listening'), onDemandRow('tokenomics', 'crashed'))).text).toContain('Down')
    unmount()
    vi.useRealTimers()
    const degraded = await pillHeld(plainRow('hooks', 'listening'), onDemandRow('tokenomics', 'degraded'))
    expect(degraded.tone).toBe('bg-yellow')
    expect(degraded.text).toContain('Degraded')
  })

  it('a row that is not on demand and is starting still says Starting', async () => {
    const got = await pill(plainRow('hooks', 'stopped'), plainRow('tokenomics', 'starting'))
    expect(got.tone).toBe('bg-yellow')
    expect(got.text).toContain('Starting')
  })
})

// A pre-existing slip, found on the way: Tokenomics switched off in Settings
// read "stopped" with a Restart that said "Stopped", as if it had failed. Like
// the hooks gateway, switched off is "off", and its Restart says where.
describe('Tokenomics switched off reads off, not stopped', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.clearAllMocks() })

  it('the model: stopped, not on demand, is off in Settings; another stopped row is still stopped', () => {
    expect(serviceState(plainRow('tokenomics', 'stopped'))).toEqual({ tone: 'off', word: 'off' })
    expect(restartOf(plainRow('tokenomics', 'stopped'))).toEqual({ enabled: false, why: 'Off in Settings' })
    expect(serviceState(plainRow('logging', 'stopped'))).toEqual({ tone: 'off', word: 'stopped' })
    expect(restartOf(plainRow('logging', 'stopped'))).toEqual({ enabled: false, why: 'Stopped' })
  })

  it('the row says off, and its menu says Off in Settings', async () => {
    mockApi(snapOf(plainRow('hooks', 'listening'), plainRow('tokenomics', 'stopped')))
    const r = await mount(React.createElement(ConductorServicesPanel, { onClose: () => {} }))
    unmount = r.unmount
    expect(stateWord(r.container, 'tokenomics')).toBe('off')
    const items = await menuOf(rowOf(r.container, 'tokenomics'))
    const restart = items.find((b) => b.textContent === 'Restart') as HTMLButtonElement
    expect(restart.getAttribute('aria-disabled')).toBe('true')
    expect(restart.nextElementSibling?.textContent).toBe('Off in Settings')
  })

  it('a worker that is stopped for a reason of its own (crashed) is not "off"', () => {
    expect(serviceState(plainRow('tokenomics', 'crashed'))).toEqual({ tone: 'needs', word: 'down' })
  })
})

// 2.1.3-beta.45: the Watchdog watches a session only where its watching is on, so with no session
// to watch its row comes as stopped. The row says idle, never stopped, under a head that says all
// running.
describe('the Watchdog with no session to watch', () => {
  let unmount: () => void
  afterEach(() => { unmount?.(); vi.clearAllMocks() })

  it('the model: idle, grey, and its Restart says there is no session to watch', () => {
    expect(serviceState(plainRow('watchdog', 'stopped'))).toEqual({ tone: 'off', word: 'idle' })
    expect(restartOf(plainRow('watchdog', 'stopped'))).toEqual({ enabled: false, why: 'No session to watch' })
  })

  it('with a session to watch it is running, with its Restart; one that is down is down', () => {
    expect(serviceState(plainRow('watchdog', 'listening'))).toEqual({ tone: 'ok', word: 'running' })
    expect(restartOf(plainRow('watchdog', 'listening'))).toEqual({ enabled: true, why: null })
    expect(serviceState(plainRow('watchdog', 'crashed'))).toEqual({ tone: 'needs', word: 'down' })
  })

  it('the services as a whole read as before: all running beside it', () => {
    const rows = [plainRow('hooks', 'listening'), plainRow('watchdog', 'stopped')]
    expect(worstService(rows)).toEqual({ tone: 'green', word: null, tip: 'Services: all running' })
  })

  it('the row says idle, and its menu says why it has no Restart', async () => {
    mockApi(snapOf(plainRow('hooks', 'listening'), plainRow('watchdog', 'stopped')))
    const r = await mount(React.createElement(ConductorServicesPanel, { onClose: () => {} }))
    unmount = r.unmount
    expect(stateWord(r.container, 'watchdog')).toBe('idle')
    const items = await menuOf(rowOf(r.container, 'watchdog'))
    const restart = items.find((b) => b.textContent === 'Restart') as HTMLButtonElement
    expect(restart.getAttribute('aria-disabled')).toBe('true')
    expect(restart.nextElementSibling?.textContent).toBe('No session to watch')
  })
})
