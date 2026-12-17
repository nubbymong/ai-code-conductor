// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// Flat slot summaries from logs2.listSlots. 'c1' is live (configStore mock has
// it); 'dead' is not -> Orphaned bucket.
const slots = [
  { slotKey: 'c1', configId: 'c1', configLabel: 'APP', accountEmail: null, lastActive: 300, runCount: 2, messageCount: 12 },
  { slotKey: 'orph', configId: 'dead', configLabel: 'OLD', accountEmail: null, lastActive: 100, runCount: 1, messageCount: 3 },
]

const listSlots = vi.fn().mockResolvedValue(slots)
const search = vi.fn().mockResolvedValue([
  { runId: 7, idx: 4, configId: 'c1', sessionId: 'c1', snippet: 'a [needle] here' },
])
const deleteSlot = vi.fn().mockResolvedValue({ deletedRuns: 1, deletedMessages: 3 })
const clearAll = vi.fn().mockResolvedValue({ deletedRuns: 3, deletedMessages: 30 })
const turnSummary = vi.fn().mockResolvedValue([])
const onNewMessages = vi.fn(() => () => {})
const setFollow = vi.fn().mockResolvedValue(undefined)

// Capture jumpTo so we can assert a search-hit click forwards to the shared hook.
const jumpToSpy = vi.fn().mockResolvedValue(undefined)

// Mock the windowing hook so the transcript view renders without real reads and
// we can observe the shared jumpTo being invoked by a hit click. Its state is
// read at each render (LOG1: the rail reads only once the first page is in, so
// a test sets the hook to loading with no messages, then to loaded).
const hook = vi.hoisted(() => {
  const page = [{ runId: 7, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'hi', toolName: null, toolMeta: null }]
  return {
    page,
    state: { loading: false, messages: page as unknown[] },
    rerender: (() => {}) as () => void,
  }
})
vi.mock('../../../src/renderer/hooks/useWindowedTurns', async () => {
  const react = await import('react')
  return {
    useWindowedTurns: () => {
      const [, force] = react.useState(0)
      hook.rerender = () => force((n: number) => n + 1)
      return {
        messages: hook.state.messages,
        pageCount: 1,
        follow: true,
        loading: hook.state.loading,
        loadingOlder: false,
        error: null,
        setFollow: vi.fn(),
        loadOlder: vi.fn().mockResolvedValue(undefined),
        jumpTo: jumpToSpy,
        prependToken: 0,
      }
    },
  }
})

let loggingEnabled = true

beforeEach(() => {
  loggingEnabled = true
  hook.state = { loading: false, messages: hook.page }
  listSlots.mockClear(); search.mockClear(); deleteSlot.mockClear(); clearAll.mockClear()
  turnSummary.mockClear(); jumpToSpy.mockClear(); setFollow.mockClear()
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  // jsdom doesn't implement Element.scrollTo; the transcript view auto-sticks to
  // the bottom while following, so stub it.
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(globalThis as any).confirm = vi.fn(() => true)
  ;(globalThis as any).alert = vi.fn()
  ;(globalThis as any).window.electronAPI = {
    logs2: { listSlots, search, deleteSlot, clearAll, turnSummary, onNewMessages, setFollow },
  }
})

vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({ configs: [{ id: 'c1', label: 'APP' }] }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  // Sentinel on: the header carries no Sentinel finding even then (2.1.3-beta.34, TK).
  useSettingsStore: (sel: any) => sel({ settings: { loggingEnabled, accountAliases: {}, sentinelEnabled: true } }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import GlobalLogsView from '../../../src/renderer/components/GlobalLogsView'
import { useSentinelStore } from '../../../src/renderer/stores/sentinelStore'

const mount = async (el: React.ReactElement) => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(el) })
  await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
  return { container, cleanup: () => { root.unmount(); container.remove() } }
}

describe('GlobalLogsView (logs2)', () => {
  it('renders flat slots from listSlots and an Orphaned bucket', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    expect(listSlots).toHaveBeenCalled()
    expect(container.textContent).toMatch(/APP/)
    expect(container.textContent).toMatch(/OLD/)
    expect(container.textContent).toMatch(/Orphaned/i)
    cleanup()
  })

  it('LG1: each slot row carries a test hook, so the harness can time the page to its first row', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    try {
      expect(container.querySelectorAll('[data-testid="log-slot"]')).toHaveLength(slots.length)
    } finally {
      cleanup() // the page's follow count is the module's: a mount left behind would hide the next case's
    }
  })

  it('LG1: follows live while it is mounted, and lets go when it is not', async () => {
    const { cleanup } = await mount(<GlobalLogsView />)
    expect(setFollow.mock.calls).toEqual([[true]])
    cleanup()
    expect(setFollow.mock.calls).toEqual([[true], [false]])
  })

  it('selecting a slot scopes the transcript (renders the chat surface)', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const appBtn = Array.from(container.querySelectorAll('button')).find((b) => /APP/.test(b.textContent || ''))!
    await act(async () => { appBtn.click(); await new Promise((r) => setTimeout(r, 10)) })
    // The presentational transcript scroller mounts once a slot is selected.
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    cleanup()
  })

  it('typing a query calls logs2.search and shows the hit list', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const input = container.querySelector('input[type="text"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'needle')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 350))
    })
    expect(search).toHaveBeenCalledWith({ query: 'needle', limit: expect.any(Number) })
    expect(container.textContent).toMatch(/needle/)
    cleanup()
  })

  it('clicking a search hit forwards to the shared hook jumpTo', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const input = container.querySelector('input[type="text"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'needle')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 350))
    })
    const hitBtn = Array.from(container.querySelectorAll('button')).find((b) => /needle/.test(b.textContent || ''))!
    // Clicking the hit clears the query (revealing the transcript) and jumps.
    await act(async () => { hitBtn.click(); await new Promise((r) => setTimeout(r, 30)) })
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 7, idx: 4 })
    cleanup()
  })

  it('clicking a slot while searching clears the query and shows the transcript', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    // Type a query to enter search mode.
    const input = container.querySelector('input[type="text"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'needle')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 350))
    })
    // Hit list is visible; transcript not yet shown.
    expect(container.textContent).toMatch(/needle/)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeFalsy()
    // Click the APP slot button in the tree.
    const appBtn = Array.from(container.querySelectorAll('button')).find((b) => /APP/.test(b.textContent || '') && !b.textContent?.includes('needle'))!
    await act(async () => { appBtn.click(); await new Promise((r) => setTimeout(r, 30)) })
    // Query cleared -> hit list gone; transcript panel rendered.
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    cleanup()
  })

  it('changing accountFilter deselects a slot that is no longer visible', async () => {
    // Seed a second slot with a different account so the filter can hide it.
    const slotWithAccount = { slotKey: 'c1', configId: 'c1', configLabel: 'APP', accountEmail: 'alice@example.com', lastActive: 300, runCount: 2, messageCount: 12 }
    listSlots.mockResolvedValueOnce([slotWithAccount])
    const { container, cleanup } = await mount(<GlobalLogsView />)
    // Select the APP slot.
    const appBtn = Array.from(container.querySelectorAll('button')).find((b) => /APP/.test(b.textContent || ''))!
    await act(async () => { appBtn.click(); await new Promise((r) => setTimeout(r, 10)) })
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    // Change the accountFilter to a different email — the slot is now filtered out.
    const select = container.querySelector('select') as HTMLSelectElement
    if (select) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
        setter.call(select, 'other@example.com')
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 20))
      })
      // Selected slot filtered out -> right pane reverts to empty state.
      expect(container.querySelector('[data-testid="chat-transcript"]')).toBeFalsy()
    }
    cleanup()
  })

  it('clear-all confirms and calls logs2.clearAll', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const btn = Array.from(container.querySelectorAll('button')).find((b) => /clear all/i.test(b.textContent || ''))!
    await act(async () => { btn.click(); await new Promise((r) => setTimeout(r, 10)) })
    expect((globalThis as any).confirm).toHaveBeenCalled()
    expect(clearAll).toHaveBeenCalled()
    cleanup()
  })

  it('deleting a slot uses honest copy and calls logs2.deleteSlot', async () => {
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const delBtn = Array.from(container.querySelectorAll('button')).find((b) => /Delete this slot/i.test(b.getAttribute('title') || ''))!
    await act(async () => { delBtn.click(); await new Promise((r) => setTimeout(r, 10)) })
    const msg = (globalThis as any).confirm.mock.calls.at(-1)?.[0] as string
    expect(msg).toMatch(/indexed history/i)
    expect(msg).toMatch(/~\/\.claude/)
    // P3.12: a Codex slot's conversation is in its account's sessions folder.
    expect(msg).toMatch(/Codex account's sessions folder/)
    expect(deleteSlot).toHaveBeenCalled()
    cleanup()
  })

  it('shows an enable-CTA when logging is disabled', async () => {
    loggingEnabled = false
    const { container, cleanup } = await mount(<GlobalLogsView />)
    expect(container.textContent).toMatch(/Enable session logging in Settings/i)
    cleanup()
  })

  it('orphan slot (configId:null, slotKey "orphan:s1") scopes by the BARE sessionId', async () => {
    // Reproduces the seam mismatch: listSlots synthesizes an orphan slotKey as
    // "orphan:<sessionId>", but the DB matches the BARE runs.sessionId column. The
    // scope passed downstream must strip the "orphan:" prefix. The real (unmocked)
    // TimelineRail self-fetches turnSummary({ scope }), so we observe the scope there.
    listSlots.mockResolvedValueOnce([
      { slotKey: 'orphan:s1', configId: null, configLabel: 'ORPH', accountEmail: null, lastActive: 200, runCount: 1, messageCount: 4 },
    ])
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const orphBtn = Array.from(container.querySelectorAll('button')).find((b) => /ORPH/.test(b.textContent || ''))!
    await act(async () => { orphBtn.click(); await new Promise((r) => setTimeout(r, 30)) })
    // The bare sessionId ('s1') must reach the transcript scope, not 'orphan:s1'.
    expect(turnSummary).toHaveBeenCalledWith({ scope: { sessionId: 's1' } })
    const scopes = turnSummary.mock.calls.map((c: any[]) => c[0]?.scope)
    expect(scopes).not.toContainEqual({ sessionId: 'orphan:s1' })
    cleanup()
  })

  it('a search hit for an orphan slot maps to that slot via the bare sessionId', async () => {
    // The slot is keyed "orphan:s1"; the FTS hit carries the bare sessionId 's1'.
    // The hit→slot mapping must compare against the stripped key.
    listSlots.mockResolvedValueOnce([
      { slotKey: 'orphan:s1', configId: null, configLabel: 'ORPH', accountEmail: null, lastActive: 200, runCount: 1, messageCount: 4 },
    ])
    search.mockResolvedValueOnce([
      { runId: 3, idx: 9, configId: null, sessionId: 's1', snippet: 'has a [needle] here' },
    ])
    const { container, cleanup } = await mount(<GlobalLogsView />)
    const input = container.querySelector('input[type="text"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'needle')
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 350))
    })
    // The hit row's label should resolve to the orphan slot's label (proves the
    // bare-sessionId hit mapped to the "orphan:s1" slot).
    const hitBtn = Array.from(container.querySelectorAll('button')).find((b) => /needle/.test(b.textContent || ''))!
    expect(hitBtn.textContent).toMatch(/ORPH/)
    // Clicking it selects the orphan slot and jumps via the shared hook.
    await act(async () => { hitBtn.click(); await new Promise((r) => setTimeout(r, 30)) })
    expect(jumpToSpy).toHaveBeenCalledWith({ runId: 3, idx: 9 })
    // And the selected orphan slot scopes the rail by the bare sessionId.
    expect(turnSummary).toHaveBeenCalledWith({ scope: { sessionId: 's1' } })
    cleanup()
  })
})

// LOG1: the timeline rail reads only once the transcript's first page is in, so
// the worker's one queue never puts the rail ahead of the page.
describe('GlobalLogsView: the rail after the first page (LOG1)', () => {
  const selectApp = async (container: HTMLElement) => {
    const appBtn = Array.from(container.querySelectorAll('button')).find((b) => /APP/.test(b.textContent || ''))!
    await act(async () => { appBtn.click(); await new Promise((r) => setTimeout(r, 10)) })
  }

  it('a selected slot posts no turnSummary while its first page is loading; with the page in, one for that scope', async () => {
    hook.state = { loading: true, messages: [] }
    const { container, cleanup } = await mount(<GlobalLogsView />)
    await selectApp(container)
    expect(container.querySelector('[data-testid="chat-transcript"]')).toBeTruthy()
    expect(turnSummary).not.toHaveBeenCalled()
    await act(async () => {
      hook.state = { loading: false, messages: hook.page }
      hook.rerender()
      await new Promise((r) => setTimeout(r, 10))
    })
    expect(turnSummary).toHaveBeenCalledTimes(1)
    expect(turnSummary).toHaveBeenCalledWith({ scope: { configId: 'c1' } })
    cleanup()
  })

  it('a page that is over with nothing in it (it failed, or the slot is empty) still lets the rail read, once', async () => {
    hook.state = { loading: false, messages: [] }
    const { container, cleanup } = await mount(<GlobalLogsView />)
    await selectApp(container)
    expect(turnSummary).toHaveBeenCalledTimes(1)
    cleanup()
  })

  it('a window that holds messages keeps the rail reading even while a jump loads', async () => {
    hook.state = { loading: true, messages: hook.page }
    const { container, cleanup } = await mount(<GlobalLogsView />)
    await selectApp(container)
    expect(turnSummary).toHaveBeenCalledTimes(1)
    cleanup()
  })
})

// 2.1.3-beta.34 (TK, B2/B3): no page shows a Sentinel finding. The header used
// to carry a badge with the finding's own sentence for any open finding tagged
// logs, the leftovers the Sentinel panel no longer lists among them; the
// title-bar Sentinel part is now the one place a finding shows.
describe('GlobalLogsView header: no Sentinel badge', () => {
  it('names no Sentinel finding tagged for this page, a leftover or a breaking one, with Sentinel on', async () => {
    useSentinelStore.setState({ snap: {
      lastSeenCcVersion: '2.1.251', analyzing: false, lastAnalysisAt: 1, lastAnalysisError: null,
      findings: [
        { id: 'cc:2.1.195:2', kind: 'compat', severity: 'info', title: 'Log line format note', evidence: '- A log note', affectedFeature: 'logs', badgeText: 'A leftover sentence about the logs.', status: 'open', createdAt: 1 },
        { id: 'minver:logs-x', kind: 'compat', severity: 'high', title: 'Older than required for: logs', evidence: 'logs contract', affectedFeature: 'logs', badgeText: 'Needs a newer Claude Code for the logs.', status: 'open', createdAt: 2 },
      ],
    } })
    try {
      const { container, cleanup } = await mount(<GlobalLogsView />)
      expect(container.textContent).toMatch(/APP/)
      expect(container.textContent).not.toContain('A leftover sentence about the logs.')
      expect(container.textContent).not.toContain('Needs a newer Claude Code for the logs.')
      expect(container.textContent).not.toContain('Older than required')
      cleanup()
    } finally {
      useSentinelStore.setState({ snap: null })
    }
  })
})
