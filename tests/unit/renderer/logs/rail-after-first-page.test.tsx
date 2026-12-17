// @vitest-environment jsdom
// tests/unit/renderer/logs/rail-after-first-page.test.tsx
//
// LOG1: with the REAL windowing hook, opening a slot reads the transcript's
// first page before the timeline rail reads its summary. The worker handles one
// message at a time, so a rail read posted first would hold the first page
// behind it; the rail's read is posted only after the page lands or fails.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const PAGE = [{ runId: 7, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }]
const slots = [
  { slotKey: 'c1', configId: 'c1', configLabel: 'APP', accountEmail: null, lastActive: 300, runCount: 1, messageCount: 1 },
]

const listSlots = vi.fn()
const readMessages = vi.fn()
const turnSummary = vi.fn()
const onNewMessages = vi.fn(() => () => {})

vi.mock('../../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({ configs: [{ id: 'c1', label: 'APP' }] }),
}))
vi.mock('../../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: any) => sel({ settings: { loggingEnabled: true, accountAliases: {}, sentinelEnabled: false } }),
}))
vi.mock('../../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import GlobalLogsView from '../../../../src/renderer/components/GlobalLogsView'

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))

async function openSlot() {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(<GlobalLogsView />) })
  await act(async () => { await tick(50) })
  const appBtn = Array.from(container.querySelectorAll('button')).find((b) => /APP/.test(b.textContent || ''))!
  await act(async () => { appBtn.click(); await tick() })
  return { container, cleanup: () => { act(() => root.unmount()); container.remove() } }
}

beforeEach(() => {
  listSlots.mockReset().mockResolvedValue(slots)
  readMessages.mockReset()
  turnSummary.mockReset().mockResolvedValue([])
  onNewMessages.mockClear()
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(globalThis as any).window.electronAPI = {
    logs2: { listSlots, readMessages, turnSummary, onNewMessages, search: vi.fn().mockResolvedValue([]) },
  }
})

describe('opening a slot: the first page before the rail (LOG1)', () => {
  it('the page is read at once; the rail is not read until it lands, then once, after it', async () => {
    let resolveRead: (rows: unknown[]) => void = () => {}
    readMessages.mockImplementation(() => new Promise((res) => { resolveRead = res }))
    const { cleanup } = await openSlot()
    expect(readMessages).toHaveBeenCalledTimes(1)
    expect(readMessages.mock.calls[0][0]).toMatchObject({ scope: { configId: 'c1' }, anchor: 'tail' })
    expect(turnSummary).not.toHaveBeenCalled()

    await act(async () => { resolveRead(PAGE); await tick() })
    expect(turnSummary).toHaveBeenCalledTimes(1)
    expect(turnSummary).toHaveBeenCalledWith({ scope: { configId: 'c1' } })
    // The order of the two reads: the page first.
    expect(readMessages.mock.invocationCallOrder[0]).toBeLessThan(turnSummary.mock.invocationCallOrder[0])
    cleanup()
  })

  it('a page that fails to load still lets the rail read, once', async () => {
    readMessages.mockRejectedValue(new Error('worker timed out'))
    const { cleanup } = await openSlot()
    await act(async () => { await tick() })
    expect(readMessages).toHaveBeenCalled()
    expect(turnSummary).toHaveBeenCalledTimes(1)
    cleanup()
  })

  it('the rail is not read again by a live-follow push of the page', async () => {
    let push: (e: { sessionId: string; configId: string | null; count: number }) => void = () => {}
    onNewMessages.mockImplementation(((h: typeof push) => { push = h; return () => {} }) as never)
    readMessages.mockResolvedValue(PAGE)
    const { cleanup } = await openSlot()
    await act(async () => { await tick() })
    expect(turnSummary).toHaveBeenCalledTimes(1)
    await act(async () => { push({ sessionId: 's', configId: 'c1', count: 1 }); await tick() })
    expect(turnSummary).toHaveBeenCalledTimes(1)
    cleanup()
  })
})
