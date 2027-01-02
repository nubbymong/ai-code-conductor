// @vitest-environment jsdom
/**
 * 2.1.3-beta.43 (OPT40 PR 5): main pushes the services picture only when something the title bar
 * shows flips, so the open Services page reads the picture itself, once a second, for the counters
 * it draws (serviceHealth:get, the same answer it takes as it opens). Closed, it reads nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { DiagnosticsSnapshot } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { createServiceRegistry } from '../../../src/main/services/service-registry'
import { TokenomicsSupervisor } from '../../../src/main/tokenomics/tk-supervisor'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import { tkFolders } from '../../helpers/tk-folders'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const snapAt = (events: number): DiagnosticsSnapshot => ({ capturedAt: 1, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening', eventsTotal: events }] })

let asked = 0
const get = vi.fn(async () => snapAt(++asked))

const { default: ConductorServicesPanel } = await import('../../../src/renderer/components/ConductorServicesPanel')

let root: Root
let container: HTMLElement
const render = async (open: boolean) => {
  await act(async () => { root.render(React.createElement(ConductorServicesPanel, { open, onClose: () => {} })) })
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
}
const pass = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
const figure = (id: string, name: string) => Array.from(container.querySelector(`[data-service-id="${id}"] [data-counters]`)?.children ?? []).find((c) => c.firstElementChild?.textContent === name)?.lastElementChild?.textContent
const events = () => figure('hooks', 'Events')

beforeEach(() => {
  vi.useFakeTimers()
  asked = 0
  get.mockReset()
  get.mockImplementation(async () => snapAt(++asked))
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, servicesView: 'advanced' }, updateSettings: vi.fn(async () => {}) as never })
  ;(window as any).electronAPI = { serviceHealth: { get, restart: vi.fn(), onUpdate: vi.fn().mockReturnValue(() => {}) } }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => { act(() => { root.unmount() }); container.remove(); vi.useRealTimers() })

describe('the Services page reads its picture while it is open', () => {
  it('the first open asks once', async () => {
    await render(true)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it('its counters move once a second, with no push from main', async () => {
    await render(true)
    const first = Number(events())
    expect(first).toBeGreaterThan(0)
    await pass(1000)
    expect(Number(events())).toBe(first + 1)
    await pass(3000)
    expect(Number(events())).toBe(first + 4)
  })

  it('closed, it reads nothing; opened again, it has the figures of that moment', async () => {
    await render(true)
    await render(false)
    const before = get.mock.calls.length
    await pass(10_000)
    expect(get.mock.calls.length).toBe(before)
    await render(true)
    expect(get.mock.calls.length).toBeGreaterThan(before)
    expect(Number(events())).toBe(asked)
  })

  // Main pushes nothing for a walk's figures: the open page has them from its own read of the real row.
  it('a full pass\'s files and figures are on the open page within two seconds, with no push from main', async () => {
    const pushes: string[] = []
    const worker = new FakeTkWorkerTransport()
    const sup = new TokenomicsSupervisor({
      forkChild: () => ({ transport: worker, kill: () => worker.kill(), onExit: () => {}, pid: () => 4321 }),
      dbPath: ':memory:', pricing: {}, configs: [], ...tkFolders('/a', '/b'),
      emit: (channel) => { pushes.push(channel) },
    })
    const registry = createServiceRegistry({ hooks: () => null, logging: () => null, tokenomics: () => sup, watchdog: () => null, mcp: () => ({ running: false, port: 0 }) })
    get.mockImplementation(async () => registry.snapshot())
    sup.start()
    worker.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 3 })
    await render(true)
    expect(figure('tokenomics', 'Events')).toBe('3')
    const before = pushes.length
    worker.emitToMain({
      type: 'index-complete', firstIndex: false, drained: true, filesFailed: 0, eventsTotal: 41,
      walk: { at: 1, ms: 1, transcripts: { dirs: 1, entries: 1, files: 6 }, rollouts: { dirs: 1, entries: 1, files: 3 }, filesRead: 1 },
    })
    await pass(2000)
    expect(figure('tokenomics', 'Events')).toBe('41')
    expect(figure('tokenomics', 'Files')).toBe('9')
    expect(pushes).toHaveLength(before)
    sup.shutdown()
  })

  it('no more than one read a second while it stays open', async () => {
    await render(true)
    const before = get.mock.calls.length
    await pass(5_000)
    expect(get.mock.calls.length - before).toBe(5)
  })
})
