// @vitest-environment jsdom
//
// The Accounts dashboard's merged sessions (2.1.3-beta.31,
// plan 3.1 "Sessions per account"), as the page
// reads them: useAccountSessions over a stubbed bridge (L2 fix round, review
// MAJOR: the renderer's wiring behind every count had no test of its own).
//  - each source counts a session once, by its app session id;
//  - a left-running entry known to be dead is not counted;
//  - a machine whose list did not come back is skipped;
//  - a tab that names no account here (an SSH tab) takes the one the app's
//    record names for it, and is said to run over SSH;
//  - the machines' kept sessions are read when the page is shown, never on
//    the quiet re-read.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { SessionAccountEntry } from '../../../src/shared/account-types'
import type { AccountRunningSession } from '../../../src/shared/account-views'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const record = vi.fn(async (): Promise<SessionAccountEntry[]> => [])
const held = vi.fn(async (): Promise<unknown> => ({ sessions: [] }))
const kept = vi.fn(async (): Promise<unknown> => ({ machines: [] }))
const remoteState = vi.fn(async (): Promise<unknown> => ({ machines: [] }))
const usageHistory = vi.fn(async () => [])
Object.defineProperty(window, 'electronAPI', {
  writable: true, configurable: true,
  value: {
    accounts: { sessions: record, usageHistory, setThrowaway: vi.fn(async () => ({ ok: true })) },
    machines: { status: held, remote: { sessions: kept, state: remoteState } },
  },
})

const { useAccountSessions, tabsWithRecord, SESSIONS_REREAD_MS } = await import('../../../src/renderer/components/accounts/useAccountSessions')
type Tab = Parameters<typeof useAccountSessions>[0][number]
const { TabOnScreen } = await import('../../../src/renderer/stores/paneOcclusionStore')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')
const { EMPTY_REACH_VIEW } = await import('../../../src/shared/reach-view')

let container: HTMLDivElement
let root: Root
let got: ReadonlyMap<string, readonly AccountRunningSession[]> = new Map()
let all: Record<string, unknown> = {}
function Probe({ tabs }: { tabs: readonly Tab[] }) {
  const data = useAccountSessions(tabs)
  got = data.sessions
  all = data as unknown as Record<string, unknown>
  return null
}
const flush = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }) }
async function mount(tabs: readonly Tab[], shown = true) {
  await act(async () => { root.render(<TabOnScreen shown={shown}><Probe tabs={tabs} /></TabOnScreen>) })
  await flush()
}
const entry = (sessionId: string, accountId: string, over: Partial<SessionAccountEntry> = {}): SessionAccountEntry => ({ sessionId, providerId: 'claude', accountId, title: sessionId, ...over })
const ids = (key: string) => (got.get(key) ?? []).map((s) => s.key)

beforeEach(() => {
  for (const f of [record, held, kept, remoteState, usageHistory]) f.mockClear()
  record.mockResolvedValue([]); held.mockResolvedValue({ sessions: [] }); kept.mockResolvedValue({ machines: [] })
  useDetachedRemotesStore.setState({ entries: [] })
  _resetReachForTest()
  got = new Map()
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount()); container.remove()
  vi.useRealTimers()
})

describe('useAccountSessions: the sessions on each account', () => {
  it('a session seen by every source counts once, by its app session id', async () => {
    record.mockResolvedValue([entry('t-1', 'p-1', { heldId: 'h-1' })])
    held.mockResolvedValue({ sessions: [{ id: 'h-1', kind: 'claude', label: 'api', tabId: 't-1', accountId: 'p-1' }] })
    kept.mockResolvedValue({ machines: [{ did: 'm-1', ok: true, sessions: [{ sid: 's-1', appSessionId: 't-1', untilEnded: true, attached: true, running: true, accountId: 'p-1' }] }] })
    await mount([{ sessionId: 't-1', providerId: 'claude', accountId: 'p-1', title: 'api' }])
    expect(ids('claude:p-1')).toEqual(['t-1'])
    expect(got.get('claude:p-1')![0].from).toBe('tab')
  })

  it('a held session no tab shows counts once its record names the account', async () => {
    record.mockResolvedValue([entry('t-2', 'p-2', { heldId: 'h-2' })])
    held.mockResolvedValue({ sessions: [{ id: 'h-2', kind: 'claude', label: 'worker' }] })
    await mount([])
    expect(ids('claude:p-2')).toEqual(['t-2'])
    expect(got.get('claude:p-2')![0].from).toBe('held')
  })

  it('a left-running entry main says has ended is not counted; one it does not is', async () => {
    record.mockResolvedValue([entry('lr-dead', 'p-3'), entry('lr-live', 'p-3')])
    useDetachedRemotesStore.setState({ entries: [{ sessionId: 'lr-dead', label: 'old' }, { sessionId: 'lr-live', label: 'new' }] as never })
    applyReachView({ ...EMPTY_REACH_VIEW, cards: { ready: ['lr-live'], ended: ['lr-dead'] } } as never)
    await mount([])
    expect(ids('claude:p-3')).toEqual(['lr-live'])
  })

  it('a machine whose list did not come back is skipped; a running session on one that did counts', async () => {
    record.mockResolvedValue([entry('k-1', 'p-4'), entry('k-2', 'p-4')])
    kept.mockResolvedValue({
      machines: [
        { did: 'm-down', ok: false, sessions: [{ sid: 'a', appSessionId: 'k-1', untilEnded: true, attached: false, running: true }] },
        { did: 'm-up', ok: true, sessions: [{ sid: 'b', appSessionId: 'k-2', untilEnded: true, attached: false, running: true }] },
      ],
    })
    await mount([])
    expect(ids('claude:p-4')).toEqual(['k-2'])
    expect(got.get('claude:p-4')![0].machineId).toBe('m-up')
  })

  it('a tab that names no account takes the one the record names for it, over SSH', async () => {
    record.mockResolvedValue([entry('ssh-1', 'p-5', { overSsh: true })])
    await mount([{ sessionId: 'ssh-1', providerId: 'claude', accountId: '', title: 'deploy' }])
    expect(ids('claude:p-5')).toEqual(['ssh-1'])
    expect(got.get('claude:p-5')![0]).toMatchObject({ from: 'tab', sessionId: 'ssh-1', title: 'deploy', overSsh: true })
  })

  it("the machines' kept sessions are read when the page is shown, not on the quiet re-read; nothing is read while hidden", async () => {
    vi.useFakeTimers()
    await mount([], false)
    expect(record).not.toHaveBeenCalled()
    expect(kept).not.toHaveBeenCalled()
    await mount([], true)
    expect(record).toHaveBeenCalledTimes(1)
    expect(kept).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(SESSIONS_REREAD_MS) })
    await flush()
    expect(record).toHaveBeenCalledTimes(2)
    expect(held).toHaveBeenCalledTimes(2)
    expect(kept).toHaveBeenCalledTimes(1)
  })

  // 2.1.3-beta.33 lane V2 fix round: nothing on the page draws the kept usage
  // history any more (no spark, no weekly curve), so it is never read, on
  // open or on screen: a read every minute re-drew the page for nothing.
  // 2.1.3-beta.44: the repeated read asks main for what it holds with no program started (the helper's listing is one).
  it('ten re-reads ask quietly; the first read and a return to the page do not, and what comes shows at the next', async () => {
    vi.useFakeTimers()
    await mount([])
    expect(held.mock.calls).toEqual([[false]])
    expect(record.mock.calls).toEqual([[false]])
    for (let i = 0; i < 10; i++) await act(async () => { vi.advanceTimersByTime(SESSIONS_REREAD_MS) })
    expect(held.mock.calls.slice(1)).toEqual(Array(10).fill([true]))
    expect(record.mock.calls.slice(1)).toEqual(Array(10).fill([true]))
    record.mockResolvedValue([entry('t-new', 'p9')])
    held.mockResolvedValue({ sessions: [{ id: 'h1', kind: 'claude', label: 'API', tabId: 't-new', accountId: 'p9' }] })
    await act(async () => { vi.advanceTimersByTime(SESSIONS_REREAD_MS) })
    await flush()
    expect(ids('claude:p9')).toEqual(['t-new'])
    await mount([], false)
    await mount([])
    expect(held.mock.calls.at(-1)).toEqual([false])
  })

  it('the kept usage history is never read, on open or after a minute on screen, and is not handed on', async () => {
    vi.useFakeTimers()
    await mount([], true)
    await act(async () => { vi.advanceTimersByTime(60_000) })
    await flush()
    expect(record).toHaveBeenCalled()
    expect(usageHistory).not.toHaveBeenCalled()
    expect(Object.keys(all).sort()).toEqual(['machineNames', 'sessions'])
  })
})

describe('tabsWithRecord', () => {
  it("fills a tab's account from the record only for the tab's own provider, and drops a tab nothing names", () => {
    const tabs: Tab[] = [
      { sessionId: 'a', providerId: 'claude', accountId: 'p-1', title: 'a' },
      { sessionId: 'b', providerId: 'claude', accountId: '', title: 'b' },
      { sessionId: 'c', providerId: 'claude', accountId: '', title: 'c' },
    ]
    const out = tabsWithRecord(tabs, [entry('a', 'p-9'), entry('b', 'p-2'), { ...entry('c', 'x-1'), providerId: 'gemini' as never }])
    expect(out.map((t) => [t.sessionId, t.accountId])).toEqual([['a', 'p-1'], ['b', 'p-2']])
  })
})
