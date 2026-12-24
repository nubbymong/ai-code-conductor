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
const events = () => Array.from(container.querySelector('[data-service-id="hooks"] [data-counters]')?.children ?? []).find((c) => c.firstElementChild?.textContent === 'Events')?.lastElementChild?.textContent

beforeEach(() => {
  vi.useFakeTimers()
  asked = 0
  get.mockClear()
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

  it('no more than one read a second while it stays open', async () => {
    await render(true)
    const before = get.mock.calls.length
    await pass(5_000)
    expect(get.mock.calls.length - before).toBe(5)
  })
})
