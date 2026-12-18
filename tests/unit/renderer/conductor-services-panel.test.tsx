// @vitest-environment jsdom
/**
 * ConductorServicesPanel: the App section (Conductor D1b, Task 10; rebuilt in
 * 2.1.3-beta.32 from the approved Services v3, plan v3.3 lane L17 step L17.2).
 * The helpers' cards, the two views against v3 and the
 * no-sentence check are in services-overlay.test.tsx.
 *
 * Verifies, on the rebuilt panel:
 *   - each service is one row: its name, its port, its state as one word;
 *   - Copy report (the panel's menu; Copy diagnostics before 2.1.3-beta.38) writes the DiagnosticsSnapshot JSON,
 *     and says Copied;
 *   - Restart (a row's menu, or the action beside a down row's reason) calls
 *     serviceHealth.restart with that row's own id; where a row has no
 *     restart here the menu item is disabled and says why in a few words
 *     (a hooks gateway in fallback and the MCP server restart with the app);
 *   - the MCP server is a row from the snapshot like any other; its counters
 *     (2.1.3-beta.38) are Port, Up and Restarts, and its menu has Start
 *     browser and Stop browser; the Session helper row is This computer's
 *     card, not a row;
 *   - a row's counters (its fold) are only what its row keeps, so none reads
 *     as a real zero, then its measured cost when it has one;
 *   - a click on a row opens it, Show log opens Advanced with its lines alone;
 *   - the panel scrolls inside the window; outside mousedown and Escape close it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot, ServiceState, ServiceHost } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function mkSnap(state: ServiceState, host: ServiceHost = 'utility-process'): DiagnosticsSnapshot {
  const h = { ...createInitialHealth('hooks', 'Hooks gateway', host), state }
  return { capturedAt: 1, services: [h], log: [] }
}

/** The row of one service, by the id the panel puts on it. */
function row(container: HTMLElement, id: string): HTMLElement {
  return container.querySelector(`[data-service-id="${id}"]`) as HTMLElement
}

const restartMock = vi.fn().mockResolvedValue({ ok: true })

function mockApi(snap: DiagnosticsSnapshot): void {
  ;(globalThis as any).window.electronAPI = {
    serviceHealth: {
      get: vi.fn().mockResolvedValue(snap),
      restart: restartMock,
      onUpdate: vi.fn().mockReturnValue(() => {}),
    },
  }
}

const { default: ConductorServicesPanel } = await import(
  '../../../src/renderer/components/ConductorServicesPanel'
)

async function renderPanel(props: { onClose: () => void }): Promise<{ container: HTMLElement; unmount: () => void }> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  await act(async () => {
    root.render(React.createElement(ConductorServicesPanel, props))
  })
  await act(async () => { await Promise.resolve() })
  return {
    container,
    unmount: () => {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

async function click(el: Element): Promise<void> {
  await act(async () => { (el as HTMLElement).click() })
  await act(async () => { await Promise.resolve() })
}

/** Opens an item's menu by its dots, and answers its items. */
async function menuOf(container: HTMLElement, item: HTMLElement): Promise<HTMLButtonElement[]> {
  await click(item.querySelector('.svc-dots') as HTMLElement)
  // The menu is drawn on the page (the one menu part), not in the panel.
  return Array.from(document.querySelectorAll('[role="menu"] [role="menuitem"]')) as HTMLButtonElement[]
}
const named = (items: HTMLButtonElement[], label: string) => items.find((b) => b.textContent === label) as HTMLButtonElement

/** The labels of a row's counters, in order (none: the row has no counters). */
function counterLabels(container: HTMLElement, id: string): string[] | null {
  const grid = row(container, id).querySelector('[data-counters]')
  return grid ? Array.from(grid.children).map((cell) => cell.firstElementChild?.textContent ?? '') : null
}
function counterValue(container: HTMLElement, id: string, label: string): string | undefined {
  const grid = row(container, id).querySelector('[data-counters]')
  const cell = Array.from(grid?.children ?? []).find((c) => c.firstElementChild?.textContent === label)
  return cell?.lastElementChild?.textContent ?? undefined
}
const stateWord = (container: HTMLElement, id: string) => row(container, id).querySelector('.svc-st')?.textContent

describe('ConductorServicesPanel: the App section', () => {
  let unmount: () => void

  afterEach(() => {
    unmount?.()
    vi.clearAllMocks()
  })

  it('a row is the service\'s name, its port and its state in one word', async () => {
    const snap = mkSnap('listening')
    snap.services[0].port = 19431
    snap.services[0].pid = 8421
    snap.log = [{ ts: 1, serviceId: 'hooks', level: 'info', code: 'bound', message: 'bound :19431 pid=8421' }]
    mockApi(snap)
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const hooks = row(r.container, 'hooks')
    expect(hooks.querySelector('.svc-name')?.textContent).toBe('Hooks gateway')
    expect(hooks.querySelector('.svc-port')?.textContent).toBe(':19431')
    expect(stateWord(r.container, 'hooks')).toBe('running')
    expect(counterValue(r.container, 'hooks', 'PID')).toBe('8421')
    expect(r.container.querySelector('[data-testid="services-log"]')?.textContent).toContain('bound :19431')
  })

  it('each state is one word', async () => {
    const st = (id: string, label: string, state: ServiceState) => ({ ...createInitialHealth(id, label, 'utility-process'), state })
    mockApi({
      capturedAt: 1,
      services: [st('hooks', 'Hooks gateway', 'stopped'), st('logging', 'Session logging', 'restarting'), st('tokenomics', 'Tokenomics', 'crashed'), st('watchdog', 'Watchdog', 'starting'), st('mcp', 'MCP server', 'degraded'), st('other', 'Other', 'stopped')],
      log: [],
    })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(['hooks', 'logging', 'tokenomics', 'watchdog', 'mcp', 'other'].map((id) => [stateWord(r.container, id), row(r.container, id).getAttribute('data-tone')])).toEqual([
      ['off', 'off'], ['restarting', 'busy'], ['down', 'needs'], ['starting', 'busy'], ['degraded', 'needs'], ['stopped', 'off'],
    ])
  })

  it('Copy report (the panel\'s menu) writes the DiagnosticsSnapshot JSON, and says Copied', async () => {
    const snap = mkSnap('listening')
    snap.services[0].eventsTotal = 42
    const writeText = vi.fn().mockResolvedValue(undefined)
    ;(navigator as any).clipboard = { writeText }
    mockApi(snap)
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    await click(r.container.querySelector('[data-testid="services-panel-menu"]') as HTMLElement)
    const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
    expect(items.map((b) => b.textContent)).toEqual(['Copy report', 'Open logs'])
    await click(named(items, 'Copy report'))
    expect(writeText).toHaveBeenCalledOnce()
    expect(JSON.parse(writeText.mock.calls[0][0] as string)).toEqual(snap)
    expect(r.container.querySelector('[data-testid="services-note"]')?.textContent).toBe('Copied')
    // The menu closed on its choice.
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('Restart in a row\'s menu calls serviceHealth.restart with that row\'s id', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const items = await menuOf(r.container, row(r.container, 'hooks'))
    expect(items.map((b) => b.textContent)).toEqual(['Restart', 'Show log', 'Copy report'])
    expect(named(items, 'Restart').getAttribute('aria-disabled')).toBeNull()
    await click(named(items, 'Restart'))
    expect(restartMock).toHaveBeenCalledWith('hooks')
    expect(r.container.querySelector('[data-testid="services-note"]')?.textContent).toBe('Restarting')
  })

  it('where a row has no restart here, its menu item is disabled and says why; a click does nothing', async () => {
    const st = (id: string, label: string, host: ServiceHost, state: ServiceState) => ({ ...createInitialHealth(id, label, host), state })
    mockApi({
      capturedAt: 1,
      services: [st('hooks', 'Hooks gateway', 'in-process-fallback', 'degraded'), st('mcp', 'MCP server', 'in-process', 'listening'), st('tokenomics', 'Tokenomics', 'utility-process', 'stopped')],
      log: [],
    })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    for (const [id, why] of [['hooks', 'Restarts with the app'], ['mcp', 'Restarts with the app'], ['tokenomics', 'Off in Settings']] as const) {
      const items = await menuOf(r.container, row(r.container, id))
      const restart = named(items, 'Restart')
      expect(restart.getAttribute('aria-disabled')).toBe('true')
      expect(restart.nextElementSibling?.textContent).toBe(why)
      await click(restart)
      // A disabled item leaves the menu open: its dots close it.
      expect(document.querySelector('[role="menu"]')).not.toBeNull()
      await click(row(r.container, id).querySelector('.svc-dots') as HTMLElement)
      expect(document.querySelector('[role="menu"]')).toBeNull()
    }
    expect(restartMock).not.toHaveBeenCalled()
    // A degraded gateway in fallback has its reason line, and no Restart beside it.
    expect(row(r.container, 'hooks').querySelector('[data-fold="why"] .svc-act')).toBeNull()
  })

  it('a stopped hooks gateway is off in Settings', async () => {
    mockApi(mkSnap('stopped'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const restart = named(await menuOf(r.container, row(r.container, 'hooks')), 'Restart')
    expect(restart.nextElementSibling?.textContent).toBe('Off in Settings')
  })

  it('a down row shows its reason as data with the one action, Restart by its own id', async () => {
    const dog = { ...createInitialHealth('watchdog', 'Watchdog', 'in-process'), state: 'crashed' as ServiceState, lastError: { message: 'stopped after an error.', ts: 1 } }
    mockApi({ capturedAt: 1, services: [dog], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const why = row(r.container, 'watchdog').querySelector('[data-fold="why"]') as HTMLElement
    expect(why.getAttribute('data-open')).toBe('true')
    expect((why.querySelector('[data-reason]') as HTMLElement).textContent).toBe('stopped after an error')
    await click(why.querySelector('.svc-act') as HTMLElement)
    expect(restartMock).toHaveBeenCalledWith('watchdog')
    // The action's click does not open the row.
    expect(row(r.container, 'watchdog').getAttribute('aria-current')).toBeNull()
  })

  it('a running row keeps its reason fold closed', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(row(r.container, 'hooks').querySelector('[data-fold="why"]')?.getAttribute('data-open')).toBe('false')
  })

  it('shows nothing about an MCP server the snapshot does not hold', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(r.container.textContent).not.toContain('MCP server')
    expect(r.container.textContent).not.toContain('19333')
  })

  it('the MCP server row is read from the snapshot: its port, its state, and Port, Up and Restarts, open in Advanced', async () => {
    const mcp = { ...createInitialHealth('mcp', 'MCP server', 'in-process'), state: 'listening' as ServiceState, port: 19433, startedAt: Date.now() - 125_000, restartCount: 1 }
    mockApi({ capturedAt: 1, services: [mcp], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(row(r.container, 'mcp').querySelector('.svc-port')?.textContent).toBe(':19433')
    expect(stateWord(r.container, 'mcp')).toBe('running')
    expect(counterLabels(r.container, 'mcp')).toEqual(['Port', 'Up', 'Restarts', 'Jank'])
    expect(['Port', 'Up', 'Restarts'].map((k) => counterValue(r.container, 'mcp', k))).toEqual(['19433', '2m', '1'])
    // Folded in Simple, open in Advanced.
    const more = () => row(r.container, 'mcp').querySelector('[data-fold="more"]')?.getAttribute('data-open')
    expect(more()).toBe('false')
    await click(r.container.querySelector('[data-testid="services-view-advanced"]') as HTMLElement)
    expect(more()).toBe('true')
    await click(r.container.querySelector('[data-testid="services-view-simple"]') as HTMLElement)
  })

  it('the MCP server down: Port and Up are dashes, never a zero; Restarts is the count main keeps', async () => {
    const mcp = { ...createInitialHealth('mcp', 'MCP server', 'in-process'), state: 'crashed' as ServiceState, lastError: { message: 'Port 19333 is in use', ts: 1 } }
    mockApi({ capturedAt: 1, services: [mcp], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(['Port', 'Up', 'Restarts'].map((k) => counterValue(r.container, 'mcp', k))).toEqual(['-', '-', '0'])
    expect(row(r.container, 'mcp').querySelector('[data-counters]')?.textContent).not.toMatch(/NaN|undefined|\b0s\b/)
  })

  it('the Session helper row is This computer\'s card, not a row of the App section', async () => {
    const helper = { ...createInitialHealth('helper', 'Session helper', 'helper'), state: 'listening' as ServiceState, heldSessions: 2 }
    mockApi({ capturedAt: 1, services: [helper, { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' as ServiceState }], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(row(r.container, 'helper')).toBeNull()
    const app = r.container.querySelector('section[aria-label="App"]') as HTMLElement
    expect(app.querySelector('.svc-label-n')?.textContent).toBe('1')
    const local = r.container.querySelector('[data-helper="this-computer"]') as HTMLElement
    expect(local.querySelector('.svc-st')?.textContent).toBe('healthy')
  })

  it('each row\'s counters are only what its row keeps, so none reads as a real zero', async () => {
    const up = (id: string, label: string, host: ServiceHost) => ({ ...createInitialHealth(id, label, host), state: 'listening' as ServiceState })
    mockApi({
      capturedAt: 1,
      services: [
        up('hooks', 'Hooks gateway', 'utility-process'),
        up('logging', 'Session logging', 'utility-process'),
        up('tokenomics', 'Tokenomics', 'utility-process'),
        up('watchdog', 'Watchdog', 'in-process'),
        { ...up('mcp', 'MCP server', 'in-process'), port: 19333 },
      ],
      log: [],
    })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    // No Trimmed on the hooks row: nothing keeps a hook event (2.1.3-beta.40), so nothing is trimmed and a zero would be a figure nobody counts.
    expect(counterLabels(r.container, 'hooks')).toEqual(['PID', 'Up', 'Flight', 'Restarts', 'Events', 'Rate', 'Jank'])
    expect(counterValue(r.container, 'hooks', 'Jank')).toBe('0/0')
    expect(counterLabels(r.container, 'logging')).toEqual(['PID', 'Up', 'Flight', 'Restarts', 'Events', 'Trimmed', 'Rate', 'Jank'])
    expect(counterValue(r.container, 'logging', 'Jank')).toBe('0')
    expect(counterLabels(r.container, 'tokenomics')).toEqual(['PID', 'Up', 'Flight', 'Restarts', 'Events', 'Jank'])
    expect(counterLabels(r.container, 'watchdog')).toEqual(['Up', 'Flight', 'Events', 'Jank'])
    // 2.1.3-beta.38: the keeper counts its relaunches and keeps its start.
    expect(counterLabels(r.container, 'mcp')).toEqual(['Port', 'Up', 'Restarts', 'Jank'])
    expect(counterValue(r.container, 'mcp', 'Up')).toBe('-')
  })

  it('the Tokenomics row shows what its row keeps, and the main loop\'s stalls alone', async () => {
    const tk = { ...createInitialHealth('tokenomics', 'Tokenomics', 'utility-process'), state: 'listening' as ServiceState, pid: 7001, inFlight: 2, eventsTotal: 4200, restartCount: 1, mainLoopStallsLastMin: 3 }
    mockApi({ capturedAt: 1, services: [tk], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(counterValue(r.container, 'tokenomics', 'PID')).toBe('7001')
    expect(counterValue(r.container, 'tokenomics', 'Flight')).toBe('2')
    expect(counterValue(r.container, 'tokenomics', 'Events')).toBe('4200')
    expect(counterValue(r.container, 'tokenomics', 'Restarts')).toBe('1')
    expect(counterValue(r.container, 'tokenomics', 'Jank')).toBe('3')
    expect(row(r.container, 'tokenomics').textContent).not.toMatch(/Trimmed|Rate|3\/0/)
  })

  it('a hooks row that fell back to the main process shows no PID and no child stalls', async () => {
    const hooks = { ...createInitialHealth('hooks', 'Hooks gateway', 'in-process-fallback'), state: 'degraded' as ServiceState, pid: 4242, mainLoopStallsLastMin: 2, childLoopStallsLastMin: 3 }
    mockApi({ capturedAt: 1, services: [hooks], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(counterLabels(r.container, 'hooks')).toEqual(['Up', 'Flight', 'Restarts', 'Events', 'Rate', 'Jank'])
    expect(counterValue(r.container, 'hooks', 'Jank')).toBe('2')
    expect(row(r.container, 'hooks').textContent).not.toMatch(/PID|4242|2\/3/)
  })

  it('a row with no child up shows a dash for its PID and Up, never a zero or NaN', async () => {
    const down = (id: string, label: string, state: ServiceState) => ({ ...createInitialHealth(id, label, 'utility-process'), state })
    mockApi({ capturedAt: 1, services: [down('hooks', 'Hooks gateway', 'crashed'), down('logging', 'Session logging', 'restarting'), down('tokenomics', 'Tokenomics', 'starting')], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    for (const id of ['hooks', 'logging', 'tokenomics']) {
      expect(counterValue(r.container, id, 'PID')).toBe('-')
      expect(counterValue(r.container, id, 'Up')).toBe('-')
      expect(row(r.container, id).textContent).not.toMatch(/NaN|\b0s\b|undefined/)
    }
  })

  it('a row the panel does not know shows every counter, as a supervised child does', async () => {
    const other = { ...createInitialHealth('something-new', 'Something new', 'utility-process'), state: 'listening' as ServiceState, mainLoopStallsLastMin: 1, childLoopStallsLastMin: 2 }
    mockApi({ capturedAt: 1, services: [other], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(counterLabels(r.container, 'something-new')).toEqual(['PID', 'Up', 'Flight', 'Restarts', 'Events', 'Trimmed', 'Rate', 'Jank'])
    expect(counterValue(r.container, 'something-new', 'Jank')).toBe('1/2')
  })

  it('a row\'s measured cost follows its counters when it has one, only the figures it was given', async () => {
    const tk = { ...createInitialHealth('tokenomics', 'Tokenomics', 'utility-process'), state: 'listening' as ServiceState, measured: { cpuPercent: 1.25, filesTouchedLastScan: 340, sampledAt: Date.now() - 12_000 } }
    const logging = { ...createInitialHealth('logging', 'Session logging', 'utility-process'), state: 'listening' as ServiceState, measured: { filesTouchedLastScan: 0, sampledAt: Date.now() } }
    mockApi({ capturedAt: 1, services: [tk, logging], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(counterLabels(r.container, 'tokenomics')).toEqual(['PID', 'Up', 'Flight', 'Restarts', 'Events', 'Jank', 'CPU', 'Files', 'Measured'])
    expect(counterValue(r.container, 'tokenomics', 'CPU')).toBe('1.3%')
    expect(counterValue(r.container, 'tokenomics', 'Files')).toBe('340')
    expect(counterValue(r.container, 'tokenomics', 'Measured')).toMatch(/^1[2-4]s$/)
    // Measured takes two of the four cells, so its figure is not cut (UX review of the shots, 12 Dec): it alone.
    const wide = (id: string) => [...row(r.container, id).querySelectorAll('.svc-kv-i[data-wide] .svc-k')].map((e) => e.textContent)
    expect(wide('tokenomics')).toEqual(['Measured'])
    expect(wide('logging')).toEqual(['Measured'])
    expect(SERVICES_CSS).toContain('.svc-kv-i[data-wide] { grid-column: span 2; }')
    expect(counterLabels(r.container, 'logging')?.slice(-2)).toEqual(['Files', 'Measured'])
    expect(counterLabels(r.container, 'logging')).not.toContain('CPU')
  })

  it('no measured figures on a row without one, or with none that can be shown', async () => {
    const hooks = { ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' as ServiceState }
    const tk = { ...createInitialHealth('tokenomics', 'Tokenomics', 'utility-process'), state: 'listening' as ServiceState, measured: { sampledAt: Date.now() } }
    const logging = { ...createInitialHealth('logging', 'Session logging', 'utility-process'), state: 'listening' as ServiceState, measured: { cpuPercent: 'lots', filesTouchedLastScan: null, sampledAt: 'now' } as never }
    mockApi({ capturedAt: 1, services: [hooks, tk, logging], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    for (const id of ['hooks', 'tokenomics', 'logging']) {
      const labels = counterLabels(r.container, id) ?? []
      expect(labels.filter((l) => ['CPU', 'Files', 'Measured'].includes(l))).toEqual([])
    }
    expect(row(r.container, 'logging').textContent).toContain('Session logging')
  })

  it('a click on a row opens it, its light on and its counters out; a second click closes it; Enter does the same', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const hooks = row(r.container, 'hooks')
    const more = () => hooks.querySelector('[data-fold="more"]')?.getAttribute('data-open')
    expect([hooks.getAttribute('aria-current'), hooks.getAttribute('aria-expanded'), more()]).toEqual([null, 'false', 'false'])
    await click(hooks)
    expect([hooks.getAttribute('aria-current'), hooks.getAttribute('aria-expanded'), more()]).toEqual(['true', 'true', 'true'])
    await click(hooks)
    expect(hooks.getAttribute('aria-current')).toBeNull()
    await act(async () => { hooks.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(hooks.getAttribute('aria-current')).toBe('true')
  })

  it('Show log opens Advanced with the row open and its lines alone', async () => {
    const snap: DiagnosticsSnapshot = {
      capturedAt: 1,
      services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }, { ...createInitialHealth('logging', 'Session logging', 'utility-process'), state: 'listening' }],
      log: [{ ts: 1, serviceId: 'hooks', level: 'info', code: 'listening', message: 'hooks up' }, { ts: 2, serviceId: 'logging', level: 'warn', code: 'worker', message: 'logging slow' }],
    }
    mockApi(snap)
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const log = () => Array.from(r.container.querySelectorAll('[data-testid="services-log"] .svc-ev')).map((e) => e.getAttribute('data-item'))
    expect(log()).toEqual(['svc:logging', 'svc:hooks'])
    await click(named(await menuOf(r.container, row(r.container, 'hooks')), 'Show log'))
    expect(r.container.querySelector('[role="dialog"]')?.getAttribute('data-view')).toBe('advanced')
    expect(row(r.container, 'hooks').getAttribute('aria-current')).toBe('true')
    expect(log()).toEqual(['svc:hooks'])
    expect(r.container.querySelector('[data-log-scope]')?.textContent).toBe('Hooks gateway')
    // Back to Simple for the tests after this one (the view is kept for the run).
    await click(r.container.querySelector('[data-testid="services-view-simple"]') as HTMLElement)
  })

  it('scrolls inside the window rather than running off it as rows are added', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const panel = r.container.querySelector('[role="dialog"]') as HTMLElement
    expect(panel.classList.contains('svc-panel')).toBe(true)
    const rule = /\.svc-panel \{([^}]*)\}/.exec(SERVICES_CSS)?.[1] ?? ''
    expect(rule).toMatch(/max-height: calc\(100vh - 49px\)/)
    expect(rule).toMatch(/overflow: hidden auto/)
  })

  it('outside mousedown and Escape close it; the pill and the panel\'s own menu do not', async () => {
    const onClose = vi.fn()
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose })
    unmount = r.unmount
    const pill = document.createElement('button')
    pill.setAttribute('data-conductor-pill', '')
    document.body.appendChild(pill)
    await act(async () => { pill.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    pill.remove()
    await menuOf(r.container, row(r.container, 'hooks'))
    await act(async () => { document.querySelector('[role="menuitem"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).not.toHaveBeenCalled()
    // Escape in the menu closes the menu alone; the next closes the panel.
    await act(async () => { document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { r.container.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onClose).toHaveBeenCalledOnce()
    await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

// 2.1.3-beta.34 lane ND (the approved Services v3 mockup, canvas 3a630ec3):
// the MCP server, down, shows its reason with Relaunch, which asks main to
// start that server again (serviceHealth.restart('mcp'), the keeper in
// main); its menu's Restart still says it restarts with the app. A hooks
// gateway that fell back shows how many times its process exited, and no
// action: it runs in the app until the app restarts.
describe('ConductorServicesPanel: the MCP server\'s Relaunch and the fallback\'s reason', () => {
  let unmount: () => void = () => {}
  afterEach(() => { unmount(); restartMock.mockClear(); restartMock.mockResolvedValue({ ok: true }) })
  const st = (id: string, label: string, host: ServiceHost, state: ServiceState, over: Record<string, unknown> = {}) => ({ ...createInitialHealth(id, label, host), state, ...over })

  it('down: the reason the start failed, then Relaunch, which asks main to start that server again and says Relaunching', async () => {
    mockApi({ capturedAt: 1, services: [st('mcp', 'MCP server', 'in-process', 'crashed', { lastError: { message: 'Port 43917 is in use', ts: 1 } })], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const why = row(r.container, 'mcp').querySelector('[data-fold="why"]') as HTMLElement
    expect(why.getAttribute('data-open')).toBe('true')
    expect(why.querySelector('[data-reason]')!.textContent).toBe('Port 43917 is in use')
    const acts = Array.from(why.querySelectorAll('.svc-act'))
    expect(acts.map((b) => b.textContent)).toEqual(['Relaunch'])
    await click(acts[0])
    expect(restartMock).toHaveBeenCalledTimes(1)
    expect(restartMock).toHaveBeenCalledWith('mcp')
    expect(r.container.querySelector('[data-testid="services-note"]')?.textContent).toBe('Relaunching')
    // Its menu's Restart is still the app's: disabled, with why.
    const restart = named(await menuOf(r.container, row(r.container, 'mcp')), 'Restart')
    expect(restart.getAttribute('aria-disabled')).toBe('true')
    expect(restart.nextElementSibling?.textContent).toBe('Restarts with the app')
  })

  it('a refused Relaunch (one already under way) says Not relaunched', async () => {
    restartMock.mockResolvedValue({ ok: false, reason: 'busy' })
    mockApi({ capturedAt: 1, services: [st('mcp', 'MCP server', 'in-process', 'crashed', { lastError: { message: 'Port 43917 is in use', ts: 1 } })], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    await click(row(r.container, 'mcp').querySelector('[data-fold="why"] .svc-act')!)
    expect(r.container.querySelector('[data-testid="services-note"]')?.textContent).toBe('Not relaunched')
  })

  it('running, starting or restarting: no Relaunch', async () => {
    mockApi({ capturedAt: 1, services: [st('mcp', 'MCP server', 'in-process', 'listening', { port: 43917 })], log: [] })
    let r = await renderPanel({ onClose: () => {} })
    expect(row(r.container, 'mcp').querySelector('[data-fold="why"]')!.getAttribute('data-open')).toBe('false')
    expect(row(r.container, 'mcp').querySelector('.svc-act')).toBeNull()
    r.unmount()
    mockApi({ capturedAt: 1, services: [st('mcp', 'MCP server', 'in-process', 'restarting')], log: [] })
    r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    expect(stateWord(r.container, 'mcp')).toBe('restarting')
    expect(row(r.container, 'mcp').querySelector('.svc-act')).toBeNull()
  })

  it('a hooks gateway that fell back: its exits as the reason, and no action beside it', async () => {
    mockApi({ capturedAt: 1, services: [st('hooks', 'Hooks gateway', 'in-process-fallback', 'degraded', { restartCount: 5, lastError: { message: 'child exited', ts: 1 } })], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const why = row(r.container, 'hooks').querySelector('[data-fold="why"]') as HTMLElement
    expect(why.getAttribute('data-open')).toBe('true')
    expect(why.querySelector('[data-reason]')!.textContent).toBe('Exited 6 times')
    expect(why.querySelector('.svc-act')).toBeNull()
  })
})

// 2.1.3-beta.38 (Agent tools and Services events): the Agent tools page has
// no Start or Stop for Vision's browser, so the MCP server row's menu does:
// Start browser and Stop browser, each the store's own action (the page that
// is now Agent tools called the same two), once a press; then the panel says
// what came of it in its usual words. The MCP server's lines show under its
// own item in the log.
describe('ConductorServicesPanel: the MCP server row\'s browser items and its log', () => {
  let unmount: () => void = () => {}
  afterEach(() => { unmount(); vi.clearAllMocks() })
  const mcpUp = () => ({ ...createInitialHealth('mcp', 'MCP server', 'in-process'), state: 'listening' as ServiceState, port: 19333 })
  const hooksUp = () => ({ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' as ServiceState })
  const note = (c: HTMLElement) => c.querySelector('[data-testid="services-note"]')?.textContent
  function withVision(launch: ReturnType<typeof vi.fn>, stop: ReturnType<typeof vi.fn>): void {
    ;(globalThis as any).window.electronAPI.vision = { launch, stop }
  }

  it('the MCP server\'s menu: Restart (off), Start browser, Stop browser, Show log, Copy report; Stop browser is red; no other row has them', async () => {
    mockApi({ capturedAt: 1, services: [hooksUp(), mcpUp()], log: [] })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const items = await menuOf(r.container, row(r.container, 'mcp'))
    expect(items.map((b) => b.textContent)).toEqual(['Restart', 'Start browser', 'Stop browser', 'Show log', 'Copy report'])
    expect(named(items, 'Restart').getAttribute('aria-disabled')).toBe('true')
    expect(named(items, 'Start browser').getAttribute('aria-disabled')).not.toBe('true')
    expect(named(items, 'Stop browser').getAttribute('data-red')).toBe('')
    await act(async () => { document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    const hooks = await menuOf(r.container, row(r.container, 'hooks'))
    expect(hooks.map((b) => b.textContent)).toEqual(['Restart', 'Show log', 'Copy report'])
  })

  // 2.1.3-beta.39: Vision's browser follows the Vision switch, so while it is
  // off Start browser is refused with its reason, in Restart's own shape (the
  // item, and the reason under it, read by its description); Stop browser is
  // not (it ends nothing wrong).
  it('while Vision is off, Start browser is refused with Vision is off and runs nothing; Stop browser still runs', async () => {
    const { useSettingsStore, DEFAULT_SETTINGS, DEFAULT_CONDUCTOR_TOOLS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, conductorTools: { ...DEFAULT_CONDUCTOR_TOOLS, vision: false } } })
    mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
    const launch = vi.fn().mockResolvedValue({ ok: true, pid: 1 })
    const stop = vi.fn().mockResolvedValue({ ok: true })
    withVision(launch, stop)
    const r = await renderPanel({ onClose: () => {} })
    unmount = () => { r.unmount(); useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } }) }
    const items = await menuOf(r.container, row(r.container, 'mcp'))
    expect(items.map((b) => b.textContent)).toEqual(['Restart', 'Start browser', 'Stop browser', 'Show log', 'Copy report'])
    const start = named(items, 'Start browser')
    expect(start.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(start.getAttribute('aria-describedby')!)!.textContent).toBe('Vision is off')
    await click(start)
    expect(launch).not.toHaveBeenCalled()
    expect(named(items, 'Stop browser').getAttribute('aria-disabled')).not.toBe('true')
  })

  it('with the master off, Start browser is refused, and the reason names Agent tools', async () => {
    const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, conductorToolsEnabled: false } })
    mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
    withVision(vi.fn(), vi.fn())
    const r = await renderPanel({ onClose: () => {} })
    unmount = () => { r.unmount(); useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } }) }
    const start = named(await menuOf(r.container, row(r.container, 'mcp')), 'Start browser')
    expect(start.getAttribute('aria-disabled')).toBe('true')
    // The reason names the switch that is off: here the master (Agent tools), not Vision.
    expect(document.getElementById(start.getAttribute('aria-describedby')!)!.textContent).toBe('Agent tools are off')
  })

  it('Start browser runs the store\'s launch once and says Started; one that did not start says Not started', async () => {
    mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
    const launch = vi.fn().mockResolvedValue({ ok: true, pid: 1 })
    const stop = vi.fn().mockResolvedValue({ ok: true })
    withVision(launch, stop)
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    await click(named(await menuOf(r.container, row(r.container, 'mcp')), 'Start browser'))
    await act(async () => { await Promise.resolve() })
    expect(launch).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
    expect(note(r.container)).toBe('Started')
    launch.mockResolvedValue({ ok: false, error: 'Port 9222 is in use' })
    await click(named(await menuOf(r.container, row(r.container, 'mcp')), 'Start browser'))
    await act(async () => { await Promise.resolve() })
    expect(launch).toHaveBeenCalledTimes(2)
    expect(note(r.container)).toBe('Not started')
  })

  it('Stop browser runs the store\'s stop once and says Stopped; one that failed says Not stopped', async () => {
    mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
    const launch = vi.fn().mockResolvedValue({ ok: true, pid: 1 })
    const stop = vi.fn().mockResolvedValue({ ok: true })
    withVision(launch, stop)
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    await click(named(await menuOf(r.container, row(r.container, 'mcp')), 'Stop browser'))
    await act(async () => { await Promise.resolve() })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(launch).not.toHaveBeenCalled()
    expect(note(r.container)).toBe('Stopped')
    stop.mockRejectedValue(new Error('gone'))
    await click(named(await menuOf(r.container, row(r.container, 'mcp')), 'Stop browser'))
    await act(async () => { await Promise.resolve() })
    expect(stop).toHaveBeenCalledTimes(2)
    expect(note(r.container)).toBe('Not stopped')
  })

  // A press that failed says its two words, and the whole reason when the
  // note is pointed at (the tab toast's rule): the store's words for a Start
  // (what main answered, else its own), the error's for a Stop. A press that
  // worked, or one with no reason to give, has no title.
  describe('the reason a browser press failed', () => {
    const title = (c: HTMLElement) => c.querySelector('[data-testid="services-note"]')?.getAttribute('title')
    const press = async (c: HTMLElement, label: 'Start browser' | 'Stop browser') => {
      await click(named(await menuOf(c, row(c, 'mcp')), label))
      await act(async () => { await Promise.resolve() })
    }

    it('Start: the answer\'s error, else the store\'s own words, else the rejection\'s; a Start that worked has none', async () => {
      mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
      const launch = vi.fn().mockResolvedValue({ ok: true, pid: 1 })
      withVision(launch, vi.fn().mockResolvedValue({ ok: true }))
      const r = await renderPanel({ onClose: () => {} })
      unmount = r.unmount
      await press(r.container, 'Start browser')
      expect([note(r.container), title(r.container)]).toEqual(['Started', null])
      launch.mockResolvedValue({ ok: false, error: 'Port 9222 is in use' })
      await press(r.container, 'Start browser')
      expect([note(r.container), title(r.container)]).toEqual(['Not started', 'Port 9222 is in use'])
      launch.mockResolvedValue({ ok: false })
      await press(r.container, 'Start browser')
      expect([note(r.container), title(r.container)]).toEqual(['Not started', 'Failed to launch browser'])
      launch.mockRejectedValue(new Error('the app could not be reached'))
      await press(r.container, 'Start browser')
      expect([note(r.container), title(r.container)]).toEqual(['Not started', 'the app could not be reached'])
      launch.mockResolvedValue({ ok: true, pid: 2 })
      await press(r.container, 'Start browser')
      expect([note(r.container), title(r.container)]).toEqual(['Started', null])
    })

    it('Stop: the error\'s words, without the wrapper a rejected invoke puts in front; a Stop that worked has none', async () => {
      mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
      // vision:stop rejects as Electron's invoke does when main throws.
      const stop = vi.fn().mockRejectedValue(new Error('Error invoking remote method \'vision:stop\': Error: the browser would not close'))
      withVision(vi.fn(), stop)
      const r = await renderPanel({ onClose: () => {} })
      unmount = r.unmount
      await press(r.container, 'Stop browser')
      expect([note(r.container), title(r.container)]).toEqual(['Not stopped', 'the browser would not close'])
      stop.mockResolvedValue({ ok: true })
      await press(r.container, 'Stop browser')
      expect([note(r.container), title(r.container)]).toEqual(['Stopped', null])
    })

    it('a note with a reason stays while it is pointed at, then fades as any note does, and its reason goes with it', async () => {
      mockApi({ capturedAt: 1, services: [mcpUp()], log: [] })
      withVision(vi.fn().mockResolvedValue({ ok: false, error: 'Port 9222 is in use' }), vi.fn())
      const r = await renderPanel({ onClose: () => {} })
      unmount = r.unmount
      const items = await menuOf(r.container, row(r.container, 'mcp'))
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await click(named(items, 'Start browser'))
        await act(async () => { await Promise.resolve() })
        const shown = () => r.container.querySelector('.svc-note')?.hasAttribute('data-on')
        const el = r.container.querySelector('[data-testid="services-note"]') as HTMLElement
        expect([note(r.container), shown()]).toEqual(['Not started', true])
        await act(async () => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
        await act(async () => { vi.advanceTimersByTime(10_000) })
        expect(shown()).toBe(true)
        await act(async () => { el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })) })
        await act(async () => { vi.advanceTimersByTime(2_300) })
        expect(shown()).toBe(false)
        // A faded note keeps its place but gives no reason: pointing at the
        // blank spot it left shows nothing.
        expect(title(r.container)).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a press with no reason of its own to give has no title: a refused Relaunch', async () => {
      restartMock.mockResolvedValue({ ok: false, reason: 'busy' })
      const down = { ...createInitialHealth('mcp', 'MCP server', 'in-process'), state: 'crashed' as ServiceState, lastError: { message: 'Port 43917 is in use', ts: 1 } }
      mockApi({ capturedAt: 1, services: [down], log: [] })
      const r = await renderPanel({ onClose: () => {} })
      unmount = r.unmount
      await click(row(r.container, 'mcp').querySelector('[data-fold="why"] .svc-act')!)
      expect([note(r.container), title(r.container)]).toEqual(['Not relaunched', null])
      restartMock.mockResolvedValue({ ok: true })
    })
  })

  it('the MCP server\'s lines show under its own item: Show log lists them alone', async () => {
    mockApi({
      capturedAt: 1,
      services: [hooksUp(), mcpUp()],
      log: [
        { ts: 1, serviceId: 'hooks', level: 'info', code: 'bound', message: 'bound :19334 pid=1' },
        { ts: 2, serviceId: 'mcp', level: 'info', code: 'started', message: 'on port 19333' },
        { ts: 3, serviceId: 'mcp', level: 'warn', code: 'stopped', message: 'on port 19333' },
      ],
    })
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    await click(named(await menuOf(r.container, row(r.container, 'mcp')), 'Show log'))
    const evs = Array.from(r.container.querySelectorAll('[data-testid="services-log"] .svc-ev'))
    expect(evs.map((e) => [e.getAttribute('data-item'), e.querySelector('.svc-ev-m')?.textContent])).toEqual([
      ['svc:mcp', 'stopped on port 19333'],
      ['svc:mcp', 'started on port 19333'],
    ])
    expect(r.container.querySelector('[data-log-scope]')?.textContent).toBe('MCP server')
    await click(r.container.querySelector('[data-testid="services-view-simple"]') as HTMLElement)
  })
})

// 2.1.3-beta.36 (lane SVB): the v3 pixels the approved Services and Sentinel v4
// page differs on, and what the panel does with its layout reads.
describe('the v4 page\'s pixels on the v3 overlay (2.1.3-beta.36)', () => {
  let unmount: () => void
  afterEach(() => {
    unmount?.()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('the panel stands 8px under its anchor, its sections scroll within 160 to 866, a card\'s chevron focus ring is 1px out and the App head\'s 3px in', () => {
    const panel = /\.svc-panel \{([^}]*)\}/.exec(SERVICES_CSS)?.[1] ?? ''
    expect(panel).toMatch(/top: calc\(100% \+ 8px\)/)
    expect(panel).toMatch(/--svc-room: max\(160px, min\(866px, calc\(100vh - 103px\)\)\)/)
    // The panel's own height and its room differ by the 54 the head, border and padding take (49 + 54 = 103): they move together.
    expect(Number(/max-height: calc\(100vh - (\d+)px\)/.exec(panel)?.[1]) + 54).toBe(Number(/calc\(100vh - (\d+)px\)\)\)/.exec(panel)?.[1]))
    expect(SERVICES_CSS).toMatch(/\.svc-panel button\.svc-exp:focus-visible \{[^}]*outline-offset: 1px;/)
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-label > \.svc-exp:focus-visible \{ outline-offset: -3px; \}/)
  })

  it('a state pill wraps its dot and word in .svc-st-in, the word in its own .svc-st-w', async () => {
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const pill = row(r.container, 'hooks').querySelector('.svc-st') as HTMLElement
    const inner = pill.querySelector(':scope > .svc-st-in') as HTMLElement
    expect(inner).not.toBeNull()
    expect(Array.from(inner.children).map((c) => c.className)).toEqual(['svc-dot', 'svc-st-w'])
    expect(pill.querySelector('.svc-st-w')?.textContent).toBe('running')
    expect(pill.textContent).toBe('running')
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-st-in \{[^}]*transition: opacity/)
  })

  it('a note that worked draws the tick before its words; a refusal draws none; the words stay while it fades', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'))
    ;(navigator as any).clipboard = { writeText }
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const note = () => r.container.querySelector('[data-testid="services-note"]') as HTMLElement
    const copyDiagnostics = async () => {
      await click(r.container.querySelector('[data-testid="services-panel-menu"]') as HTMLElement)
      const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
      await click(named(items, 'Copy report'))
    }
    await copyDiagnostics()
    expect(note().textContent).toBe('Copied')
    expect(note().hasAttribute('data-tick')).toBe(true)
    const children = Array.from(note().children)
    expect(children.map((c) => c.tagName.toLowerCase() + '.' + (c.getAttribute('class') ?? ''))).toEqual(['svg.', 'span.svc-note-t'])
    expect(children[0].getAttribute('aria-hidden')).toBe('true')
    expect(r.container.querySelector('.svc-note')?.hasAttribute('data-on')).toBe(true)
    // It fades after a moment; its words and tick stay while it does.
    await act(async () => { vi.advanceTimersByTime(2300) })
    expect(r.container.querySelector('.svc-note')?.hasAttribute('data-on')).toBe(false)
    expect(note().textContent).toBe('Copied')
    expect(note().querySelector('svg')).not.toBeNull()
    await copyDiagnostics()
    expect(note().textContent).toBe('Not copied')
    expect(note().hasAttribute('data-tick')).toBe(false)
    expect(note().querySelector('svg')).toBeNull()
    expect(r.container.querySelector('.svc-note')?.hasAttribute('data-on')).toBe(true)
  })

  it('a second note with the same words is a new text node, so the status region says it again', async () => {
    vi.useFakeTimers()
    ;(navigator as any).clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
    mockApi(mkSnap('listening'))
    const r = await renderPanel({ onClose: () => {} })
    unmount = r.unmount
    const words = () => r.container.querySelector('.svc-note-t') as HTMLElement
    const copyDiagnostics = async () => {
      await click(r.container.querySelector('[data-testid="services-panel-menu"]') as HTMLElement)
      const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
      await click(named(items, 'Copy report'))
    }
    const region = r.container.querySelector('.svc-note') as HTMLElement
    expect(region.getAttribute('role')).toBe('status')
    await copyDiagnostics()
    const first = words().firstChild
    expect(first?.textContent).toBe('Copied')
    // The first has faded (its words stay); the same words again, new nodes.
    await act(async () => { vi.advanceTimersByTime(2300) })
    expect(region.hasAttribute('data-on')).toBe(false)
    expect(words().firstChild).toBe(first)
    await copyDiagnostics()
    expect(region.hasAttribute('data-on')).toBe(true)
    expect(words().textContent).toBe('Copied')
    expect(words().firstChild).not.toBe(first)
    // Two in a row while one still shows: the same.
    const second = words().firstChild
    await copyDiagnostics()
    expect(words().firstChild).not.toBe(second)
  })

  it('a table\'s header cells are all 9px and muted: the Session cell too, after the row rule it would otherwise take', () => {
    const rules = SERVICES_CSS.split('\n')
    const row = rules.findIndex((l) => l.startsWith('.svc-panel .svc-tr > .svc-td-n {'))
    const head = rules.findIndex((l) => l.startsWith('.svc-panel .svc-th > span, .svc-panel .svc-th > .svc-td-n {'))
    expect(row).toBeGreaterThan(0)
    // Equal specificity: the later rule wins, so the header's comes after the row's.
    expect(head).toBeGreaterThan(row)
    expect(rules[head]).toMatch(/font-size: 9px;[^}]*text-transform: uppercase;[^}]*color: var\(--text-muted\);/)
    expect(rules[row]).toMatch(/font-size: 11px; color: var\(--card-name\)/)
  })

  it('the scrollbar tracks of the panel are transparent, so no black band stands between the columns', () => {
    const rule = /(\.svc-panel::-webkit-scrollbar-track[^{}]*)\{([^}]*)\}/.exec(SERVICES_CSS)
    expect(rule?.[2].trim()).toBe('background: transparent;')
    const selectors = (rule?.[1] ?? '').split(',').map((s) => s.trim())
    expect(selectors).toEqual([
      '.svc-panel::-webkit-scrollbar-track',
      '.svc-panel .svc-scroll::-webkit-scrollbar-track',
      '.svc-panel .svc-sec--log .svc-tray::-webkit-scrollbar-track',
      '.svc-panel .svc-tbl::-webkit-scrollbar-track',
    ])
    // Each is a scroller of the panel.
    for (const scroller of ['.svc-panel \\{[^}]*overflow: hidden auto', '\\.svc-scroll \\{[^}]*overflow: hidden auto', '\\.svc-sec--log \\.svc-tray \\{[^}]*overflow: hidden auto', '\\.svc-tbl \\{[^}]*overflow: hidden auto']) expect(SERVICES_CSS).toMatch(new RegExp(scroller))
  })

  it('the app\'s read is a card of its section: the tray\'s own surface and line, radius 9 and highlight, its head at the top', () => {
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-sec > \.svc-fold\[data-fold="usage"\] \.svc-use-head \{ margin-top: 0; \}/)
    const card = /\.svc-panel \.svc-sec > \.svc-fold\[data-fold="usage"\] \.svc-use-g \{([^}]*)\}/.exec(SERVICES_CSS)?.[1] ?? ''
    expect(card).toMatch(/padding: 3px calc\(var\(--use-in\) - 1px\) 5px;/)
    expect(card).toMatch(/border-radius: 9px;/)
    expect(card).toMatch(/border-color: var\(--card-line\);/)
    expect(card).toMatch(/background: var\(--card-surface\);/)
    expect(card).toMatch(/box-shadow: inset 0 1px 0 rgba\(255,255,255,\.025\);/)
    // The tray it sits beside is drawn from the same two.
    const tray = /\.svc-panel \.svc-tray \{([^}]*)\}/.exec(SERVICES_CSS)?.[1] ?? ''
    expect(tray).toMatch(/border: 1px solid var\(--card-line\); background-color: var\(--card-surface\)/)
  })

  it('the note\'s tick and ellipsis are in the styles: its padding with a tick is the page\'s 7px, its words cut with an ellipsis', () => {
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-note-in\[data-tick\] \{ padding: 0 9px 0 7px; \}/)
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-note-in svg \{[^}]*width: 10px; height: 10px; color: var\(--status-success\)/)
    expect(SERVICES_CSS).toMatch(/\.svc-panel \.svc-note-t \{[^}]*text-overflow: ellipsis/)
  })

  it('a section that grows or shrinks is read again (ResizeObserver) and the fade follows; the observer goes with the panel', async () => {
    type Watch = { cb: () => void; seen: Element[]; gone: boolean }
    const watches: Watch[] = []
    ;(globalThis as any).ResizeObserver = class {
      w: Watch
      constructor(cb: () => void) { this.w = { cb, seen: [], gone: false }; watches.push(this.w) }
      observe(el: Element) { this.w.seen.push(el) }
      unobserve() {}
      disconnect() { this.w.gone = true }
    }
    const height = { n: 0 }
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get() { return height.n } })
    try {
      mockApi(mkSnap('listening'))
      const r = await renderPanel({ onClose: () => {} })
      const scroll = r.container.querySelector('[data-testid="svc-main-scroll"]') as HTMLElement
      expect(scroll.hasAttribute('data-more')).toBe(false)
      expect(watches).toHaveLength(1)
      // The scrolling box and each section in it are watched.
      expect(watches[0].seen[0]).toBe(scroll)
      expect(watches[0].seen.slice(1)).toEqual(Array.from(scroll.children))
      height.n = 600
      await act(async () => { watches[0].cb() })
      expect(scroll.hasAttribute('data-more')).toBe(true)
      height.n = 0
      await act(async () => { watches[0].cb() })
      expect(scroll.hasAttribute('data-more')).toBe(false)
      r.unmount()
      expect(watches[0].gone).toBe(true)
      unmount = () => {}
    } finally {
      delete (globalThis as any).ResizeObserver
      if (real) Object.defineProperty(Element.prototype, 'scrollHeight', real)
      else delete (Element.prototype as any).scrollHeight
    }
  })

  it('the layout is read when something changes, not on every render', async () => {
    const reads = { n: 0 }
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')
    // The panel's reads: the menu measures itself to be placed (the one menu part, 2.1.3-beta.38).
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get(this: Element) { if (!this.closest?.('[data-item-menu]')) reads.n++; return 0 } })
    try {
      ;(navigator as any).clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
      mockApi(mkSnap('listening'))
      const r = await renderPanel({ onClose: () => {} })
      unmount = r.unmount
      const before = reads.n
      expect(before).toBeGreaterThan(0)
      // A menu opening, a choice and a note: three renders that change no section.
      await click(r.container.querySelector('[data-testid="services-panel-menu"]') as HTMLElement)
      const items = Array.from(document.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[]
      await click(named(items, 'Copy report'))
      expect(r.container.querySelector('[data-testid="services-note"]')?.textContent).toBe('Copied')
      expect(reads.n).toBe(before)
    } finally {
      if (real) Object.defineProperty(Element.prototype, 'scrollHeight', real)
      else delete (Element.prototype as any).scrollHeight
    }
  })
})
