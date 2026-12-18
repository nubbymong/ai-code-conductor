// @vitest-environment jsdom
// tests/unit/renderer/logs/open-conversation.test.tsx
//
// The open conversation of the Logs page with its REAL window (LOGS40 review round): what it asks
// of the worker and in which order, when it asks again, and what stays where it is while the
// reader looks at the Tools or the Files. The page's own test mocks the window hook; this one
// does not, because the order of the reads is the point.
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../../src/renderer/stores/settingsStore', async () => {
  const react = await import('react')
  const cache = { settings: { logsView: undefined, accountAliases: {}, theme: 'dark' }, updateSettings: vi.fn() }
  const subscribe = () => () => {}
  return { useSettingsStore: Object.assign((sel: any) => react.useSyncExternalStore(subscribe, () => sel(cache)), { getState: () => cache }) }
})
vi.mock('../../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))

import OpenConversation from '../../../../src/renderer/components/logs/OpenConversation'

const msg = (idx: number) => ({
  runId: 1, idx, ts: 1_700_000_000_000 + idx * 1000, role: idx % 2 === 0 ? 'user' : 'assistant', kind: 'message',
  content: `line ${idx}`, toolName: null, toolMeta: null,
})
const ROWS = Array.from({ length: 400 }, (_, i) => msg(i))
function serve(a: { anchor?: 'tail' | { runId: number; idx: number }; dir?: string; limit?: number }) {
  const limit = a.limit ?? 200
  if (!a.anchor || a.anchor === 'tail') return ROWS.slice(ROWS.length - limit)
  const { idx } = a.anchor
  if (a.dir === 'newer') return ROWS.slice(Math.max(0, idx + 1), Math.max(0, idx + 1) + limit)
  return ROWS.slice(Math.max(0, idx - limit), Math.max(0, idx))
}

const DETAIL = {
  facts: {
    conversationId: 5, provider: 'claude', projectCwd: '/work/alpha', machineId: null, sessionId: 's5', live: false,
    firstTs: 1_700_000_000_000, lastTs: 1_700_000_400_000, nPrompt: 200, nReply: 200, nTool: 0, nFile: 0, activeMs: 60_000, runs: 1,
    accounts: [], fileKeys: [],
  },
  tools: [{ name: 'Bash', count: 3 }],
  files: [],
}

let calls: string[]
let readMessages: ReturnType<typeof vi.fn>
let conversation: ReturnType<typeof vi.fn>
let outline: ReturnType<typeof vi.fn>
const roots: Array<() => void> = []

beforeEach(() => {
  calls = []
  readMessages = vi.fn(async (a: any) => { calls.push('read'); return serve(a) })
  conversation = vi.fn(async () => { calls.push('conversation'); return DETAIL })
  outline = vi.fn(async () => { calls.push('outline'); return { prompts: [], resumes: [] } })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  ;(HTMLElement.prototype as any).scrollIntoView = (HTMLElement.prototype as any).scrollIntoView ?? function () {}
  ;(globalThis as any).window.electronAPI = {
    logs2: { readMessages, conversation, outline, onNewMessages: () => () => {}, setFollow: vi.fn() },
    tokenomics: { sessionDetail: vi.fn().mockResolvedValue(null) },
  }
})
afterEach(() => { while (roots.length) roots.pop()!() })

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
type Props = Partial<React.ComponentProps<typeof OpenConversation>>
const propsOf = (over: Props = {}): React.ComponentProps<typeof OpenConversation> => ({
  conversationId: 5, title: 'A conversation', live: false, changed: 0, hits: [], jumpRequest: null, accountName: () => null, onDelete: () => {}, ...over,
})
async function mount(over: Props = {}) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => { root.render(<OpenConversation {...propsOf(over)} />) })
  await act(async () => { await wait(30) })
  roots.push(() => { act(() => root.unmount()); container.remove() })
  return {
    container,
    again: async (next: Props) => { await act(async () => { root.render(<OpenConversation {...propsOf(next)} />) }); await act(async () => { await wait(30) }) },
  }
}
const byId = (c: ParentNode, id: string) => c.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

describe('OpenConversation: what it asks of the worker, and when', () => {
  it('the pages of messages go out first: on a picked match, every read of the window is sent before the conversation\'s facts', async () => {
    await mount({ jumpRequest: { runId: 1, idx: 300, seq: 1 } })
    expect(calls.filter((c) => c === 'read').length).toBe(2)
    expect(calls.indexOf('conversation')).toBeGreaterThan(calls.lastIndexOf('read'))
    expect(calls.filter((c) => c === 'conversation')).toHaveLength(1)
  })

  it('opened on a picked match, it reads the window around the line and never the tail', async () => {
    await mount({ jumpRequest: { runId: 1, idx: 300, seq: 1 } })
    const asked = readMessages.mock.calls.map((c) => c[0])
    expect(asked.some((a) => a.anchor === 'tail')).toBe(false)
    expect(asked.map((a) => a.dir).sort()).toEqual(['newer', 'older'])
  })

  it('a match picked later, in the conversation that is open, jumps within it once; a request an earlier mount took is not run at all', async () => {
    const m = await mount()
    expect(readMessages.mock.calls.map((c) => c[0].anchor)).toEqual(['tail'])
    readMessages.mockClear()
    await m.again({ jumpRequest: { runId: 1, idx: 300, seq: 1 } })
    expect(readMessages.mock.calls.map((c) => c[0].dir).sort()).toEqual(['newer', 'older'])
    // mounted again for the conversation that took it, with a request the reader's page took already: the tail, and no window
    const taken = await mount({ conversationId: 6, jumpRequest: { runId: 1, idx: 300, seq: 1, taken: true } })
    expect(taken.container).toBeTruthy()
    const forSix = readMessages.mock.calls.slice(2).map((c) => c[0])
    expect(forSix.map((a) => a.anchor)).toEqual(['tail'])
  })

  it('opened at the tail, the facts wait for the first page: none while it is on its way, one when it has landed', async () => {
    let land: (rows: unknown[]) => void = () => {}
    readMessages.mockImplementation(() => new Promise((r) => { calls.push('read'); land = r }))
    await mount()
    expect(calls).toEqual(['read'])
    expect(conversation).not.toHaveBeenCalled()
    await act(async () => { land(ROWS.slice(200)); await wait(30) })
    expect(conversation).toHaveBeenCalledTimes(1)
    expect(conversation).toHaveBeenCalledWith({ conversationId: 5 })
  })

  it('a page that failed or came empty still lets the facts be read (they are the head, not the page)', async () => {
    readMessages.mockRejectedValue(new Error('busy'))
    await mount()
    expect(conversation).toHaveBeenCalledTimes(1)
  })

  it('the head and the outline are read again only when this conversation moved on, not for any other that did', async () => {
    const m = await mount({ changed: 0 })
    expect(conversation).toHaveBeenCalledTimes(1)
    expect(outline).toHaveBeenCalledTimes(1)
    await m.again({ changed: 0, title: 'A conversation, renamed' })
    expect(conversation).toHaveBeenCalledTimes(1)
    expect(outline).toHaveBeenCalledTimes(1)
    await m.again({ changed: 1 })
    expect(conversation).toHaveBeenCalledTimes(2)
    expect(outline).toHaveBeenCalledTimes(2)
  })

  it('a conversation that stops being live is read again (its hours have stopped growing)', async () => {
    const m = await mount({ live: true })
    expect(conversation).toHaveBeenCalledTimes(1)
    await m.again({ live: false })
    expect(conversation).toHaveBeenCalledTimes(2)
  })
})

describe('OpenConversation: the reader\'s place while Tools or Files shows', () => {
  it('the messages stay where they are, unseen, and are the same ones when the reader comes back (no new page, no jump)', async () => {
    const { container } = await mount()
    const scroller = byId(container, 'chat-transcript')!
    expect(scroller).toBeTruthy()
    const readsBefore = readMessages.mock.calls.length
    const tools = byId(container, 'logs-chip-tools')!
    await act(async () => { tools.click(); await wait(20) })
    // the list is drawn, over the messages; the messages are still there, as the very same elements, and not offered to anyone
    expect(byId(container, 'logs-tools')).toBeTruthy()
    expect(byId(container, 'chat-transcript')).toBe(scroller)
    expect(scroller.closest('.lg-main')?.hasAttribute('data-away')).toBe(true)
    expect(byId(container, 'logs-view')).toBeNull()
    await act(async () => { byId(container, 'logs-chip-files')!.click(); await wait(20) })
    expect(byId(container, 'chat-transcript')).toBe(scroller)
    await act(async () => { byId(container, 'logs-chip-messages')!.click(); await wait(20) })
    expect(byId(container, 'chat-transcript')).toBe(scroller)
    expect(scroller.closest('.lg-main')?.hasAttribute('data-away')).toBe(false)
    expect(byId(container, 'logs-tools')).toBeNull()
    expect(byId(container, 'logs-view')).toBeTruthy()
    expect(readMessages.mock.calls.length).toBe(readsBefore)
    expect(scroller.getAttribute('data-ux-id')).toBe('logs-messages')
  })

  it('the outline stays too: it does not read again for a visit to Tools', async () => {
    const { container } = await mount()
    const rail = byId(container, 'logs-outline')
    expect(rail).toBeTruthy()
    const reads = outline.mock.calls.length
    await act(async () => { byId(container, 'logs-chip-tools')!.click(); await wait(20) })
    await act(async () => { byId(container, 'logs-chip-messages')!.click(); await wait(20) })
    expect(byId(container, 'logs-outline')).toBe(rail)
    expect(outline.mock.calls.length).toBe(reads)
  })
})
