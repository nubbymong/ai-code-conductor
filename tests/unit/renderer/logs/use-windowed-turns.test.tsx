// @vitest-environment jsdom
// tests/unit/renderer/logs/use-windowed-turns.test.tsx
//
// Hook test for the GB-safe windowed transcript pager. Mirrors the repo's
// no-@testing-library pattern: a tiny local `renderHook` shim (react-dom/client
// + react `act`) and a partial electronAPI assignment so jsdom's window
// survives react-dom's commit phase.
//
// The mock `logs2.readMessages` is anchor/dir-driven: it serves canned pages
// from a synthetic transcript so we can assert page mounting/unmounting and the
// tail/older/jump cursors. `onNewMessages` records the callback + returns an
// unsub spy so we can fire a live push and assert teardown.
import React from 'react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import {
  useWindowedTurns,
  PAGE_SIZE,
  MAX_PAGES,
  type Logs2Message,
} from '../../../../src/renderer/hooks/useWindowedTurns'
import { TabOnScreen } from '../../../../src/renderer/stores/paneOcclusionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function renderHook<T>(hook: () => T): { result: { current: T }; unmount: () => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const result = { current: undefined as unknown as T }
  const HookHost: React.FC = () => {
    result.current = hook()
    return null
  }
  act(() => {
    root.render(<HookHost />)
  })
  return {
    result,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

// ---- Synthetic transcript: a single run with N messages, idx 0..N-1 --------
const RUN = 1
const TOTAL = PAGE_SIZE * 5 // 500 messages → 5 pages

function makeMsg(idx: number): Logs2Message {
  return {
    runId: RUN,
    idx,
    ts: 1000 + idx,
    role: idx % 2 === 0 ? 'user' : 'assistant',
    kind: 'message',
    content: `msg ${idx}`,
    toolName: null,
    toolMeta: null,
  }
}

const ALL: Logs2Message[] = Array.from({ length: TOTAL }, (_, i) => makeMsg(i))
// What the mock serves: the whole synthetic run, unless a test swaps it (a short one, a longer one).
let DATA: Logs2Message[] = ALL

// Serve a window of the synthetic transcript according to anchor/dir. This
// MIRRORS the real backend's strict-exclusive tuple semantics (transcripts-db.ts
// readMessagesPage): there is NO centered read. The worker (transcripts-worker.ts)
// coerces any non-'newer' dir to 'older' and logs2-handlers defaults dir to
// 'older', so a missing dir behaves like 'older'.
//  - anchor 'tail'            → the last PAGE_SIZE messages
//  - anchor {runId,idx} older → the PAGE_SIZE messages STRICTLY before idx
//  - anchor {runId,idx} newer → the PAGE_SIZE messages STRICTLY after idx
//    (idx may be -1; the first row strictly after idx:-1 is idx:0)
function serve(args: {
  scope: unknown
  anchor?: 'tail' | { runId: number; idx: number }
  dir?: 'older' | 'newer'
  limit?: number
}): Logs2Message[] {
  const limit = args.limit ?? PAGE_SIZE
  if (!args.anchor || args.anchor === 'tail') {
    // 'tail' + 'newer' is empty in the backend (nothing after the tail); the
    // hook never issues it, so this branch only needs the older/default case.
    return DATA.slice(Math.max(0, DATA.length - limit))
  }
  const { idx } = args.anchor
  if (args.dir === 'newer') {
    // Strictly AFTER idx → first returned row is idx+1. For idx:-1 that's row 0.
    const start = idx + 1
    return DATA.slice(Math.max(0, start), Math.max(0, start) + limit)
  }
  // 'older' (or no dir, which the backend coerces to 'older'): strictly BEFORE idx.
  const end = idx
  return DATA.slice(Math.max(0, end - limit), Math.max(0, end))
}

let readMessages: ReturnType<typeof vi.fn>
let onNewCb: ((e: { sessionId: string; configId: string | null; count: number }) => void) | null
let unsub: ReturnType<typeof vi.fn>

beforeEach(() => {
  DATA = ALL
  onNewCb = null
  unsub = vi.fn()
  readMessages = vi.fn(async (args: any) => serve(args))
  ;(globalThis as any).window.electronAPI = {
    logs2: {
      readMessages,
      onNewMessages: (fn: any) => {
        onNewCb = fn
        return unsub
      },
    },
  }
})

const SCOPE = { conversationId: 1 } as const

// Flush microtasks (awaited readMessages + the .then state writes).
async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('useWindowedTurns', () => {
  it('opens at the tail (first read uses anchor:tail) and is following', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(readMessages).toHaveBeenCalledTimes(1)
    const firstArgs = readMessages.mock.calls[0][0]
    expect(firstArgs.anchor).toBe('tail')
    // The newest page is mounted; the last message is the very last idx.
    const msgs = result.current.messages
    expect(msgs.length).toBe(PAGE_SIZE)
    expect(msgs[msgs.length - 1].idx).toBe(TOTAL - 1)
    expect(msgs[0].idx).toBe(TOTAL - PAGE_SIZE)
    // Initial state follows the tail.
    expect(result.current.follow).toBe(true)
  })

  it('scroll-up loads an OLDER page (prepended) using the oldest mounted cursor', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const oldestBefore = result.current.messages[0].idx // TOTAL - PAGE_SIZE
    await act(async () => {
      await result.current.loadOlder()
    })
    await flush()
    // A second read happened, anchored at the oldest mounted (runId,idx), older.
    expect(readMessages).toHaveBeenCalledTimes(2)
    const secondArgs = readMessages.mock.calls[1][0]
    expect(secondArgs.dir).toBe('older')
    expect(secondArgs.anchor).toEqual({ runId: RUN, idx: oldestBefore })
    // The older page is prepended → first message moves back a page; tail intact.
    const msgs = result.current.messages
    expect(msgs[0].idx).toBe(oldestBefore - PAGE_SIZE)
    expect(msgs[msgs.length - 1].idx).toBe(TOTAL - 1)
    expect(msgs.length).toBe(PAGE_SIZE * 2)
  })

  it('caps mounted pages at 3, dropping the far (bottom) page on the 4th older load', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    // Load 3 older pages → would be 4 pages mounted; cap drops the bottom-most.
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await result.current.loadOlder()
      })
      await flush()
    }
    const msgs = result.current.messages
    // Only 3 pages remain mounted (GB-safe), 300 messages.
    expect(msgs.length).toBe(PAGE_SIZE * 3)
    // The bottom (tail) page was dropped — the last idx is no longer TOTAL-1.
    expect(msgs[msgs.length - 1].idx).toBeLessThan(TOTAL - 1)
    expect(result.current.pageCount).toBe(3)
  })

  it('a live push appends the tail ONLY when following', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(result.current.follow).toBe(true)
    const callsBefore = readMessages.mock.calls.length
    act(() => {
      onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 1 })
    })
    await flush()
    // A push while following refreshes the tail page (a 'tail' read fires).
    const newCalls = readMessages.mock.calls.slice(callsBefore)
    expect(newCalls.length).toBeGreaterThanOrEqual(1)
    expect(newCalls.some((c) => c[0].anchor === 'tail')).toBe(true)
  })

  it('a live push does NOT append when scrolled up (follow=false)', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    // User scrolls up → not at bottom.
    act(() => result.current.setFollow(false))
    expect(result.current.follow).toBe(false)
    const callsBefore = readMessages.mock.calls.length
    act(() => {
      onNewCb!({ sessionId: 's1', configId: null, count: 3, conversationId: 1 })
    })
    await flush()
    // No new read while not following.
    expect(readMessages.mock.calls.length).toBe(callsBefore)
  })

  it('ignores live pushes for a different scope', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const callsBefore = readMessages.mock.calls.length
    act(() => {
      onNewCb!({ sessionId: 'OTHER', configId: null, count: 1, conversationId: 2 })
    })
    await flush()
    expect(readMessages.mock.calls.length).toBe(callsBefore)
  })

  // LOGS40: the page reads a conversation, not a config. A push names the
  // conversation its rows went into; a session's own pane still reads by session.
  it('retry reads the first page again after it failed, and the error is over when it lands', async () => {
    readMessages.mockRejectedValueOnce(new Error('worker down'))
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(result.current.error).not.toBeNull()
    expect(result.current.messages).toHaveLength(0)
    expect(readMessages).toHaveBeenCalledTimes(1)
    await act(async () => { result.current.retry() })
    await flush()
    expect(readMessages).toHaveBeenCalledTimes(2)
    expect(readMessages.mock.calls[1][0].anchor).toBe('tail')
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(false)
    expect(result.current.messages.length).toBeGreaterThan(0)
  })

  it('a conversation scope reads that conversation, and only a push for it makes it read again', async () => {
    const CONV = { conversationId: 12 } as const
    const { result } = renderHook(() => useWindowedTurns(CONV))
    await flush()
    expect(readMessages.mock.calls[0][0].scope).toEqual({ conversationId: 12 })
    expect(result.current.follow).toBe(true)
    const callsBefore = readMessages.mock.calls.length
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 99 } as never) })
    await flush()
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1 }) })
    await flush()
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: null } as never) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(callsBefore)
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 12 } as never) })
    await flush()
    const newCalls = readMessages.mock.calls.slice(callsBefore).map((c) => c[0])
    expect(newCalls.some((a) => a.anchor === 'tail' && a.scope.conversationId === 12)).toBe(true)
  })

  it('another conversation is another scope: the hook reads again for the new one', async () => {
    const Host: React.FC<{ scope: Parameters<typeof useWindowedTurns>[0] }> = ({ scope }) => {
      useWindowedTurns(scope)
      return null
    }
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => { root.render(<Host scope={{ conversationId: 7 }} />) })
    await flush()
    const callsBefore = readMessages.mock.calls.length
    act(() => { root.render(<Host scope={{ conversationId: 8 }} />) })
    await flush()
    expect(readMessages.mock.calls.length).toBeGreaterThan(callsBefore)
    expect(readMessages.mock.calls.at(-1)![0].scope).toEqual({ conversationId: 8 })
    act(() => root.unmount())
    container.remove()
  })

  it('jumpTo loads a window that CONTAINS the target idx and turns follow OFF', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const callsBefore = readMessages.mock.calls.length
    const target = 250
    await act(async () => {
      await result.current.jumpTo({ runId: RUN, idx: target })
    })
    await flush()

    // REGRESSION GUARD: the backend has NO centered read — 'older'/'newer' are
    // STRICTLY exclusive of the anchor tuple. A forward page must therefore be
    // anchored at idx-1 with dir:'newer' so its FIRST row is the target itself.
    const jumpCalls = readMessages.mock.calls.slice(callsBefore).map((c) => c[0])
    const newerCall = jumpCalls.find((a) => a.dir === 'newer')
    expect(newerCall).toBeTruthy()
    expect(newerCall.anchor).toEqual({ runId: RUN, idx: target - 1 })
    // And an older page anchored strictly before the target.
    const olderCall = jumpCalls.find((a) => a.dir === 'older')
    expect(olderCall).toBeTruthy()
    expect(olderCall.anchor).toEqual({ runId: RUN, idx: target })
    // There must be NO redundant no-dir "center" read.
    expect(jumpCalls.some((a) => a.dir === undefined)).toBe(false)

    expect(result.current.follow).toBe(false)
    const msgs = result.current.messages
    // The mounted window MUST contain the target idx (this fails against the old
    // centerless backend, where a no-dir read returned [], dropping the target).
    expect(msgs.some((m) => m.idx === target)).toBe(true)
  })

  it('exposes jumpTarget (coords + a fresh nonce per jump); null until the first jump', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    // No jump yet: the view has nothing to scroll/highlight.
    expect(result.current.jumpTarget).toBeNull()

    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 120 }) })
    await flush()
    const first = result.current.jumpTarget
    expect(first).toMatchObject({ runId: RUN, idx: 120 })
    expect(typeof first!.nonce).toBe('number')

    // A second jump (even to a different target) must carry a DISTINCT nonce so a
    // repeat jump re-fires the view's scroll/highlight rather than being deduped.
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
    await flush()
    const second = result.current.jumpTarget
    expect(second).toMatchObject({ runId: RUN, idx: 300 })
    expect(second!.nonce).not.toBe(first!.nonce)
  })

  it('clears jumpTarget when the scope re-initializes (no stale highlight target)', async () => {
    // A host that re-runs the hook with a SWAPPABLE scope so we exercise the
    // in-place scope re-init path (the conversation changes) WITHOUT a
    // remount — the case GlobalLogsView's keyed panel hides but the
    // tab's pane allows. A stale jumpTarget here could scroll/flash the wrong row
    // (runIds are per-transcript, not globally unique).
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const result = { current: undefined as unknown as ReturnType<typeof useWindowedTurns> }
    const Host: React.FC<{ scope: Parameters<typeof useWindowedTurns>[0] }> = ({ scope }) => {
      result.current = useWindowedTurns(scope)
      return null
    }
    act(() => { root.render(<Host scope={{ conversationId: 1 }} />) })
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 200 }) })
    await flush()
    expect(result.current.jumpTarget).not.toBeNull()

    // Re-init on a DIFFERENT scope must wipe the stale jump target.
    act(() => { root.render(<Host scope={{ conversationId: 2 }} />) })
    await flush()
    expect(result.current.jumpTarget).toBeNull()

    act(() => root.unmount())
    container.remove()
  })

  it('jumpTo to idx 0 still includes the target (idx-1 = -1 newer anchor)', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => {
      await result.current.jumpTo({ runId: RUN, idx: 0 })
    })
    await flush()
    const msgs = result.current.messages
    expect(msgs.some((m) => m.idx === 0)).toBe(true)
    expect(msgs[0].idx).toBe(0)
  })

  it('unsubscribes from onNewMessages on unmount', async () => {
    const { unmount } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    unmount()
    expect(unsub).toHaveBeenCalledTimes(1)
  })

  it('does not throw if readMessages rejects (empty, not crashed)', async () => {
    readMessages.mockRejectedValueOnce(new Error('worker down'))
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(result.current.messages).toEqual([])
    expect(result.current.error).toBeTruthy()
  })

  it('dedups: the same (runId,idx) is not double-rendered across pages', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => {
      await result.current.loadOlder()
    })
    await flush()
    const ids = result.current.messages.map((m) => `${m.runId}:${m.idx}`)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

// LG1 (2.1.3-beta.39): the live follow is for the pane on screen. A session's Logs
// pane kept mounted in a tab that is not shown hears no push and reads nothing; when
// its tab comes back, a pane that follows reads the tail page once, so it is current
// at once. (Inside a page the page host lets the hook's effects go at a hide and sets
// them up again at a show, which reads the tail once as well: page-hidden-idle.)
describe('useWindowedTurns: the live follow is for the pane on screen (LG1)', () => {
  const subs = new Set<(e: { sessionId: string; configId: string | null; count: number }) => void>()
  const push = (sessionId = 's1', conversationId = 1): void => { for (const cb of [...subs]) cb({ sessionId, configId: null, count: 1, conversationId }) }

  beforeEach(() => {
    subs.clear()
    ;(globalThis as any).window.electronAPI.logs2.onNewMessages = (fn: (e: { sessionId: string; configId: string | null; count: number }) => void) => {
      subs.add(fn)
      return () => { subs.delete(fn) }
    }
  })

  function mountInTab(initiallyShown: boolean) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const result = { current: undefined as unknown as ReturnType<typeof useWindowedTurns> }
    const Probe: React.FC = () => { result.current = useWindowedTurns(SCOPE); return null }
    const render = (shown: boolean) => act(() => { root.render(<TabOnScreen shown={shown}><Probe /></TabOnScreen>) })
    render(initiallyShown)
    return { result, render, unmount: () => { act(() => root.unmount()); container.remove() } }
  }
  const tailReads = (): number => readMessages.mock.calls.filter((c) => c[0].anchor === 'tail').length

  it('on screen a push reads the tail page, as before (control)', async () => {
    const t = mountInTab(true)
    await flush()
    expect(tailReads()).toBe(1)
    push()
    await flush()
    expect(tailReads()).toBe(2)
    t.unmount()
  })

  it('a push while its tab is off screen is ignored: nothing is read, and nothing is listened to', async () => {
    const t = mountInTab(true)
    await flush()
    t.render(false)
    await flush()
    expect(subs.size).toBe(0)
    push()
    push()
    await flush()
    expect(tailReads()).toBe(1)
    t.unmount()
  })

  it('back on screen it reads the tail page once, and a push is heard again', async () => {
    const t = mountInTab(true)
    await flush()
    t.render(false)
    await flush()
    push()
    await flush()
    expect(tailReads()).toBe(1) // nothing was read while it was off screen
    t.render(true)
    await flush()
    expect(tailReads()).toBe(2)
    expect(subs.size).toBe(1)
    push()
    await flush()
    expect(tailReads()).toBe(3)
    t.unmount()
  })

  it('a reader scrolled up (not following) is not taken to the tail when the tab comes back', async () => {
    const t = mountInTab(true)
    await flush()
    act(() => t.result.current.setFollow(false))
    t.render(false)
    await flush()
    t.render(true)
    await flush()
    expect(tailReads()).toBe(1)
    t.unmount()
  })

  it('a pane that mounts in a tab that is not shown reads its first page and hears nothing until it is shown', async () => {
    const t = mountInTab(false)
    await flush()
    expect(tailReads()).toBe(1)
    expect(subs.size).toBe(0)
    t.render(true)
    await flush()
    expect(subs.size).toBe(1)
    t.unmount()
  })
})

// ---- LOGS40 PR 2: pages of 200, both ways ----------------------------------
describe('useWindowedTurns: pages both ways (LOGS40)', () => {
  const key = (m: Logs2Message) => m.idx
  const idxs = (r: { current: ReturnType<typeof useWindowedTurns> }) => r.current.messages.map(key)

  it('three pages are held (control: unchanged by this lane)', () => {
    expect(MAX_PAGES).toBe(3)
  })

  it('a page is 200 rows', async () => {
    expect(PAGE_SIZE).toBe(200)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(readMessages.mock.calls[0][0].limit).toBe(200)
    expect(result.current.messages.length).toBe(200)
  })

  it('opens at the end, and at the start only when the whole conversation fits one page', async () => {
    const a = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(a.result.current.atEnd).toBe(true)
    expect(a.result.current.atStart).toBe(false)
    a.unmount()
    DATA = ALL.slice(0, 40)
    const b = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(b.result.current.atStart).toBe(true)
    expect(b.result.current.atEnd).toBe(true)
  })

  it('loadOlder at the very start reads nothing more, and says it is at the start', async () => {
    DATA = ALL.slice(0, 40)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const before = readMessages.mock.calls.length
    await act(async () => { await result.current.loadOlder() })
    expect(readMessages.mock.calls.length).toBe(before)
  })

  it('a jump reads 100 rows before the line and 100 after it, and lands it in the middle', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 500 }) })
    await flush()
    const calls = readMessages.mock.calls.slice(from).map((c) => c[0])
    const older = calls.find((a) => a.dir === 'older')
    const newer = calls.find((a) => a.dir === 'newer')
    expect(older.limit).toBe(100)
    expect(older.anchor).toEqual({ runId: RUN, idx: 500 })
    expect(newer.limit).toBe(101) // the line and 100 after it
    expect(newer.anchor).toEqual({ runId: RUN, idx: 499 })
    const ids = idxs(result)
    expect(ids[0]).toBe(400)
    expect(ids[ids.length - 1]).toBe(600)
    expect(ids.indexOf(500)).toBe(100)
    expect(result.current.atStart).toBe(false)
    expect(result.current.atEnd).toBe(false)
    expect(result.current.follow).toBe(false)
  })

  it('a jump near the start or the end knows it is there', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 30 }) })
    await flush()
    expect(result.current.atStart).toBe(true)
    expect(result.current.atEnd).toBe(false)
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: TOTAL - 10 }) })
    await flush()
    expect(result.current.atStart).toBe(false)
    expect(result.current.atEnd).toBe(true)
  })

  it('loadNewer reads the page after the last row held, and appends it', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
    await flush()
    const last = result.current.messages[result.current.messages.length - 1]
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadNewer() })
    await flush()
    const call = readMessages.mock.calls[from][0]
    expect(call.dir).toBe('newer')
    expect(call.limit).toBe(200)
    expect(call.anchor).toEqual({ runId: RUN, idx: last.idx })
    const ids = idxs(result)
    expect(ids[ids.length - 1]).toBe(last.idx + 200)
    expect(new Set(ids).size).toBe(ids.length)
    expect(result.current.atEnd).toBe(false)
  })

  it('loadNewer reaching the end says so, and then reads nothing', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: TOTAL - 250 }) })
    await flush()
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(idxs(result)[idxs(result).length - 1]).toBe(TOTAL - 1)
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadNewer() })
    expect(readMessages.mock.calls.length).toBe(from)
  })

  it('holds three pages going down too: the oldest goes, the start is no longer held, and the view is told', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 100 }) })
    await flush()
    expect(result.current.atStart).toBe(false)
    const token = result.current.trimToken
    for (let i = 0; i < 3; i++) {
      await act(async () => { await result.current.loadNewer() })
      await flush()
    }
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.messages.length).toBeLessThanOrEqual(MAX_PAGES * PAGE_SIZE)
    expect(result.current.trimToken).toBeGreaterThan(token)
    expect(result.current.atStart).toBe(false)
  })

  it('loading older until the newest page goes means the end is no longer held', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(result.current.atEnd).toBe(true)
    for (let i = 0; i < 3; i++) {
      await act(async () => { await result.current.loadOlder() })
      await flush()
    }
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.atEnd).toBe(false)
    const from = readMessages.mock.calls.length
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 1 }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from) // no live read away from the end
  })

  it('live follow is at the end and only while followed: a push while scrolled up reads nothing but says there is more below', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    act(() => result.current.setFollow(false))
    const from = readMessages.mock.calls.length
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 2, conversationId: 1 }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from)
    expect(result.current.atEnd).toBe(false)
    // reading down to the new lines is Newer's job, and it ends at the end again
    DATA = [...ALL, makeMsg(TOTAL), makeMsg(TOTAL + 1)]
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(idxs(result)[idxs(result).length - 1]).toBe(TOTAL + 1)
  })

  it('a reader away from the end cannot be made to follow', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
    await flush()
    act(() => result.current.setFollow(true))
    expect(result.current.follow).toBe(false)
  })

  it('a live refresh of the tail joins what is held: no gap and no row twice', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(idxs(result)[0]).toBe(TOTAL - 2 * PAGE_SIZE)
    DATA = [...ALL, makeMsg(TOTAL), makeMsg(TOTAL + 1), makeMsg(TOTAL + 2)]
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 3, conversationId: 1 }) })
    await flush()
    const ids = idxs(result)
    expect(ids[ids.length - 1]).toBe(TOTAL + 2)
    expect(ids[0]).toBe(TOTAL - 2 * PAGE_SIZE) // the older page is still held
    for (let i = 1; i < ids.length; i++) expect(ids[i]).toBe(ids[i - 1] + 1) // contiguous
    expect(result.current.pageCount).toBeLessThanOrEqual(MAX_PAGES)
  })

  it('a live refresh keeps memory flat: rows beyond three pages are let go from the top', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    for (let n = 1; n <= 8; n++) {
      DATA = [...ALL, ...Array.from({ length: n * 150 }, (_, i) => makeMsg(TOTAL + i))]
      act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 150, conversationId: 1 }) })
      await flush()
    }
    expect(result.current.messages.length).toBeLessThanOrEqual(MAX_PAGES * PAGE_SIZE)
    const ids = idxs(result)
    expect(ids[ids.length - 1]).toBe(TOTAL + 8 * 150 - 1)
    expect(result.current.atEnd).toBe(true)
  })

  it('an older page that could not be read is said in its own place, and the window is as it was; the next try clears it', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const held = result.current.messages.length
    readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(result.current.pageError).toBe('older')
    expect(result.current.messages.length).toBe(held)
    expect(result.current.loadingOlder).toBe(false)
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(result.current.pageError).toBeNull()
    expect(result.current.messages.length).toBe(2 * PAGE_SIZE)
  })

  it('a newer page that could not be read is said in its own place too', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
    await flush()
    readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.pageError).toBe('newer')
    expect(result.current.loadingNewer).toBe(false)
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.pageError).toBeNull()
  })

  it('a conversation scope pages the same way (the page asks by conversation)', async () => {
    const { result } = renderHook(() => useWindowedTurns({ conversationId: 7 }))
    await flush()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(readMessages.mock.calls[1][0].scope).toEqual({ conversationId: 7 })
    expect(result.current.messages.length).toBe(2 * PAGE_SIZE)
  })
})

// ---- LOGS40 PR 2, the review round: the window's edge states ---------------
describe('useWindowedTurns: the edges (LOGS40 review round)', () => {
  const idxs = (r: { current: ReturnType<typeof useWindowedTurns> }) => r.current.messages.map((m) => m.idx)
  /** A read that stays open until the test lets it answer. */
  function held() {
    let release: (rows: Logs2Message[]) => void = () => undefined
    const answer = new Promise<Logs2Message[]>((res) => { release = res })
    return { answer, release }
  }

  it('a jump made while an older page is on its way does not leave the older row waiting for good', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let older: Promise<void> = Promise.resolve()
    act(() => { older = result.current.loadOlder() })
    expect(result.current.loadingOlder).toBe(true)
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
    await flush()
    await act(async () => { slow.release(ALL.slice(0, 200)); await older })
    await flush()
    expect(result.current.loadingOlder).toBe(false)
    // and the next older page is read (the window is the jump's)
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from + 1)
    expect(result.current.loadingOlder).toBe(false)
  })

  it('a jump made while a newer page is on its way does not leave the newer row waiting for good', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 100 }) })
    await flush()
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let newer: Promise<void> = Promise.resolve()
    act(() => { newer = result.current.loadNewer() })
    expect(result.current.loadingNewer).toBe(true)
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 350 }) })
    await flush()
    await act(async () => { slow.release(ALL.slice(202, 402)); await newer })
    await flush()
    expect(result.current.loadingNewer).toBe(false)
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from + 1)
  })

  it('a reader scrolled up who comes back to a page that was hidden is told there may be more below', async () => {
    const t = (() => {
      const container = document.createElement('div')
      document.body.appendChild(container)
      const root = createRoot(container)
      const result = { current: undefined as unknown as ReturnType<typeof useWindowedTurns> }
      const Probe: React.FC = () => { result.current = useWindowedTurns(SCOPE); return null }
      const render = (shown: boolean) => act(() => { root.render(<TabOnScreen shown={shown}><Probe /></TabOnScreen>) })
      render(true)
      return { result, render, unmount: () => { act(() => root.unmount()); container.remove() } }
    })()
    await flush()
    expect(t.result.current.atEnd).toBe(true)
    act(() => t.result.current.setFollow(false)) // scrolled up
    t.render(false)
    await flush()
    // while it was away the session wrote two more lines (nothing was heard)
    DATA = [...ALL, makeMsg(TOTAL), makeMsg(TOTAL + 1)]
    t.render(true)
    await flush()
    expect(t.result.current.atEnd).toBe(false) // the Newer row is there
    await act(async () => { await t.result.current.loadNewer() })
    await flush()
    const ids = t.result.current.messages.map((m) => m.idx)
    expect(ids[ids.length - 1]).toBe(TOTAL + 1)
    expect(t.result.current.atEnd).toBe(true)
    t.unmount()
  })

  it('a reader who was following still reads the tail on the way back (control)', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const result = { current: undefined as unknown as ReturnType<typeof useWindowedTurns> }
    const Probe: React.FC = () => { result.current = useWindowedTurns(SCOPE); return null }
    const render = (shown: boolean) => act(() => { root.render(<TabOnScreen shown={shown}><Probe /></TabOnScreen>) })
    render(true)
    await flush()
    render(false)
    await flush()
    DATA = [...ALL, makeMsg(TOTAL)]
    render(true)
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.messages[result.current.messages.length - 1].idx).toBe(TOTAL)
    act(() => root.unmount())
    container.remove()
  })

  it('a newer page that reaches the end, asked for by a reader still at the bottom, goes back to following', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    act(() => result.current.setFollow(false)) // scrolled up
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 2, conversationId: 1 }) }) // a push says there is more
    await flush()
    expect(result.current.atEnd).toBe(false)
    DATA = [...ALL, makeMsg(TOTAL), makeMsg(TOTAL + 1)]
    // the reader scrolls to the bottom: the Newer page is asked for, and they are still there when it lands
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => true }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
  })

  it('a newer page for a reader who has scrolled away since does not take them back to following', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    act(() => result.current.setFollow(false))
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 1 }) })
    await flush()
    DATA = [...ALL, makeMsg(TOTAL)]
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => false }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(false)
    // and asked for with no word on the reader, it never follows
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 1 }) })
    await flush()
    DATA = [...ALL, makeMsg(TOTAL), makeMsg(TOTAL + 1)]
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.follow).toBe(false)
  })

  it('a jump that cannot be read over rows already held says so in place, and Retry repeats the jump', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    const held0 = result.current.messages.length
    readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 250 }) })
    await flush()
    expect(result.current.pageError).toBe('jump')
    expect(result.current.messages.length).toBe(held0) // the window is as it was
    expect(result.current.loading).toBe(false)
    const from = readMessages.mock.calls.length
    act(() => result.current.retry())
    await flush()
    const calls = readMessages.mock.calls.slice(from).map((c) => c[0])
    expect(calls.some((a) => a.dir === 'newer' && a.anchor.idx === 249)).toBe(true) // the same jump
    expect(calls.some((a) => a.anchor === 'tail')).toBe(false) // not the tail
    expect(result.current.pageError).toBeNull()
    expect(idxs(result)).toContain(250)
  })

  it('a jump that cannot be read with nothing held is a failed read, and Retry repeats the jump, not the tail', async () => {
    readMessages.mockImplementation(async () => { throw new Error('worker busy') })
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    expect(result.current.error).toBeTruthy()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 250 }) })
    await flush()
    expect(result.current.error).toBeTruthy()
    expect(result.current.messages.length).toBe(0)
    readMessages.mockImplementation(async (args: any) => serve(args))
    const from = readMessages.mock.calls.length
    act(() => result.current.retry())
    await flush()
    const calls = readMessages.mock.calls.slice(from).map((c) => c[0])
    expect(calls.some((a) => a.anchor === 'tail')).toBe(false)
    expect(idxs(result)).toContain(250)
    expect(result.current.error).toBeNull()
  })

  it('Newer reads on from the last real row held, not from a divider that ends the window', async () => {
    const run2 = (idx: number): Logs2Message => ({ ...makeMsg(idx), runId: 2 })
    const divider: Logs2Message = { runId: 2, idx: -1, ts: 5000, role: 'system', kind: 'relaunch', content: '', toolName: null, toolMeta: null }
    readMessages.mockImplementation(async (a: any) => {
      if (a.anchor === 'tail') return [makeMsg(10), makeMsg(11)]
      if (a.dir === 'older' && a.limit === 100) return [makeMsg(8), makeMsg(9)]
      if (a.dir === 'newer' && a.limit === 101) return [...Array.from({ length: 100 }, (_, i) => makeMsg(10 + i)), divider] // a full forward page that ends on the seam of a run
      return [run2(5)]
    })
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 10 }) })
    await flush()
    readMessages.mockClear()
    await act(async () => { await result.current.loadNewer() })
    await flush()
    const call = readMessages.mock.calls.map((c) => c[0]).find((a) => a.dir === 'newer')
    expect(call.anchor).toEqual({ runId: RUN, idx: 109 })
  })

  it('Older reads on from the first real row held, not from a divider that opens the window', async () => {
    const lead: Logs2Message = { runId: RUN, idx: -1, ts: 900, role: 'system', kind: 'relaunch', content: '', toolName: null, toolMeta: null }
    readMessages.mockImplementation(async (a: any) => {
      if (a.anchor === 'tail') return [makeMsg(500), makeMsg(501)]
      // the older half of a jump: a full 100 rows, the first of them a divider
      if (a.dir === 'older' && a.limit === 100) return [lead, ...Array.from({ length: 99 }, (_, i) => makeMsg(51 + i))]
      if (a.dir === 'newer' && a.limit === 101) return [makeMsg(150), makeMsg(151)]
      return [makeMsg(1)]
    })
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 150 }) })
    await flush()
    expect(result.current.atStart).toBe(false)
    expect(result.current.messages[0].idx).toBe(-1)
    readMessages.mockClear()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    const call = readMessages.mock.calls.map((c) => c[0]).find((a) => a.dir === 'older')
    expect(call.anchor).toEqual({ runId: RUN, idx: 51 })
  })
})

// ---- LOGS40 PR 2, the second review round: a fill never trades one end for the other; follow only where the end was ----
describe('useWindowedTurns: fills, and where following comes back (LOGS40 second review round)', () => {
  const idxs = (r: { current: ReturnType<typeof useWindowedTurns> }) => r.current.messages.map((m) => m.idx)
  const rowsTo = (n: number): Logs2Message[] => Array.from({ length: n }, (_, i) => makeMsg(i))
  /** A read that stays open until the test lets it answer. */
  function held() {
    let release: (rows: Logs2Message[]) => void = () => undefined
    const answer = new Promise<Logs2Message[]>((res) => { release = res })
    return { answer, release }
  }

  it('a fill reads no page when three are held, and the end and the follow are kept; a press still reads it (control)', async () => {
    DATA = rowsTo(PAGE_SIZE * 8)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    for (let i = 0; i < 2; i++) { await act(async () => { await result.current.loadOlder() }); await flush() }
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadOlder({ fill: true }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from)
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
    // a press is the reader's: it reads, and the newest page goes
    await act(async () => { await result.current.loadOlder({ fill: false }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from + 1)
    expect(result.current.atEnd).toBe(false)
  })

  it('a fill fills: with fewer than three pages held it reads, at either end', async () => {
    DATA = rowsTo(PAGE_SIZE * 8)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.loadOlder({ fill: true }) })
    await flush()
    expect(result.current.pageCount).toBe(2)
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
    await flush()
    expect(result.current.pageCount).toBe(2)
    await act(async () => { await result.current.loadNewer({ fill: true }) })
    await flush()
    expect(result.current.pageCount).toBe(3)
    expect(idxs(result)[idxs(result).length - 1]).toBe(1000)
  })

  it('a fill for the newer end reads no page when three are held; the oldest page is not let go', async () => {
    DATA = rowsTo(PAGE_SIZE * 8)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
    await flush()
    await act(async () => { await result.current.loadNewer() })
    await flush()
    expect(result.current.pageCount).toBe(MAX_PAGES)
    const first = idxs(result)[0]
    const from = readMessages.mock.calls.length
    await act(async () => { await result.current.loadNewer({ fill: true }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from)
    expect(idxs(result)[0]).toBe(first)
    // a press reads it, and the oldest page goes
    await act(async () => { await result.current.loadNewer({ fill: false }) })
    await flush()
    expect(readMessages.mock.calls.length).toBe(from + 1)
    expect(idxs(result)[0]).toBeGreaterThan(first)
  })

  it('two fills asked together from two pages: the second to land is let go, so the window stays at three pages', async () => {
    DATA = rowsTo(PAGE_SIZE * 8)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
    await flush()
    expect(result.current.pageCount).toBe(2)
    const older = held()
    const newer = held()
    readMessages.mockImplementationOnce(() => older.answer)
    readMessages.mockImplementationOnce(() => newer.answer)
    let a: Promise<void> = Promise.resolve()
    let b: Promise<void> = Promise.resolve()
    act(() => { a = result.current.loadOlder({ fill: true }) })
    act(() => { b = result.current.loadNewer({ fill: true }) })
    await act(async () => { older.release(DATA.slice(400, 600)); await a })
    await act(async () => { newer.release(DATA.slice(801, 1001)); await b })
    await flush()
    expect(result.current.pageCount).toBe(MAX_PAGES)
    const ids = idxs(result)
    expect(ids[0]).toBe(400)
    expect(ids[ids.length - 1]).toBe(800) // the newer page was let go: the window did not turn the other way
    expect(result.current.loadingNewer).toBe(false)
  })

  it('a newer page that lands at the end for a reader who jumped there does not make them follow: the end was never held', async () => {
    DATA = rowsTo(500)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 350 }) })
    await flush()
    expect(result.current.atEnd).toBe(false)
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => true }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(false)
    expect(idxs(result)[idxs(result).length - 1]).toBe(499)
  })

  it('a newer read that comes back empty for a reader at the bottom is the end: they follow (control, a window that had it)', async () => {
    DATA = rowsTo(451)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 350 }) })
    await flush()
    expect(result.current.atEnd).toBe(false) // exactly a full forward page: the end is not known yet
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => true }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
  })

  it('a newer page that was let go as formed again takes no part: no follow, no trim token', async () => {
    DATA = rowsTo(1000)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    for (let i = 0; i < 2; i++) { await act(async () => { await result.current.loadOlder() }); await flush() }
    expect(result.current.pageCount).toBe(MAX_PAGES)
    act(() => result.current.setFollow(false)) // scrolled up
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 50, conversationId: 1 }) }) // a push: more below
    await flush()
    expect(result.current.atEnd).toBe(false)
    DATA = rowsTo(1050)
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let newer: Promise<void> = Promise.resolve()
    act(() => { newer = result.current.loadNewer({ stillAtBottom: () => true }) })
    // while it is on its way, an older page lets the newest page go: the window the newer page was asked for is gone
    await act(async () => { await result.current.loadOlder() })
    await flush()
    const trim = result.current.trimToken
    expect(idxs(result)[idxs(result).length - 1]).toBe(799)
    await act(async () => { slow.release(DATA.slice(1000, 1050)); await newer })
    await flush()
    expect(result.current.trimToken).toBe(trim)
    expect(result.current.follow).toBe(false)
    expect(idxs(result)[idxs(result).length - 1]).toBe(799)
    expect(result.current.loadingNewer).toBe(false)
  })

  it('two fills of a window that only missed rows land in the same batch: the one let go takes no part, though no draw has happened between them', async () => {
    DATA = rowsTo(1000)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(result.current.pageCount).toBe(2)
    act(() => result.current.setFollow(false))
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 10, conversationId: 1 }) })
    await flush()
    expect(result.current.atEnd).toBe(false) // behind
    DATA = rowsTo(1010)
    const older = held()
    const newer = held()
    readMessages.mockImplementationOnce(() => older.answer)
    readMessages.mockImplementationOnce(() => newer.answer)
    const trim = result.current.trimToken
    let a: Promise<void> = Promise.resolve()
    let b: Promise<void> = Promise.resolve()
    act(() => { a = result.current.loadOlder({ fill: true }) })
    act(() => { b = result.current.loadNewer({ fill: true, stillAtBottom: () => true }) })
    // both answers in ONE batch: the second continuation runs before React has drawn the first one's page
    await act(async () => { older.release(DATA.slice(400, 600)); newer.release(DATA.slice(1000, 1010)); await a; await b })
    await flush()
    const ids = idxs(result)
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(ids[0]).toBe(400)
    expect(ids[ids.length - 1]).toBe(999) // the older page was taken, the newer one was not
    expect(result.current.atEnd).toBe(false)
    expect(result.current.follow).toBe(false)
    expect(result.current.trimToken).toBe(trim)
  })

  it('a window that only missed rows keeps that through an older page that does not cut it: its last page makes a reader at the bottom follow (control)', async () => {
    DATA = rowsTo(1000)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    act(() => result.current.setFollow(false))
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 10, conversationId: 1 }) })
    await flush()
    expect(result.current.atEnd).toBe(false)
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(result.current.pageCount).toBe(2) // nothing was cut
    DATA = rowsTo(1010)
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => true }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
  })

  it('a window whose end an older page cut is no longer one that only missed rows: its last page, read forward, does not make a reader follow', async () => {
    DATA = rowsTo(500)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    // a jump that holds the end of the conversation, its last page short
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 460 }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    act(() => result.current.setFollow(false))
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 20, conversationId: 1 }) })
    await flush()
    expect(result.current.atEnd).toBe(false) // behind: it held the end, and a push said there is more
    await act(async () => { await result.current.loadOlder() })
    await flush()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    // the third older page let the newest go: the window ends in the middle of the conversation
    expect(idxs(result)[idxs(result).length - 1]).toBe(459)
    DATA = rowsTo(520)
    await act(async () => { await result.current.loadNewer({ stillAtBottom: () => true }) })
    await flush()
    expect(result.current.atEnd).toBe(true)
    expect(idxs(result)[idxs(result).length - 1]).toBe(519)
    expect(result.current.follow).toBe(false)
  })

  it('an older page that was let go as formed again takes no part: no prepend token, and a reader who follows still follows', async () => {
    DATA = rowsTo(1000)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    for (let i = 0; i < 2; i++) { await act(async () => { await result.current.loadOlder() }); await flush() }
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.atEnd).toBe(true)
    expect(result.current.follow).toBe(true)
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let older: Promise<void> = Promise.resolve()
    act(() => { older = result.current.loadOlder() }) // a fourth page would let the newest go
    // while it is on its way, a live push is read: the window joins the tail, and its oldest page goes
    DATA = rowsTo(1050)
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 50, conversationId: 1 }) })
    await flush()
    expect(idxs(result)[0]).toBe(450)
    expect(result.current.follow).toBe(true)
    const prepend = result.current.prependToken
    await act(async () => { slow.release(DATA.slice(200, 400)); await older })
    await flush()
    expect(result.current.prependToken).toBe(prepend) // nothing came in above the reader
    expect(result.current.follow).toBe(true) // and the newest page did not go
    expect(idxs(result)[0]).toBe(450)
    expect(idxs(result)[idxs(result).length - 1]).toBe(1049)
    expect(result.current.atEnd).toBe(true)
    expect(result.current.loadingOlder).toBe(false)
  })

  it('an older page asked for at two pages that lands on three lets the newest go: the end is no longer held, and following ends with it', async () => {
    DATA = rowsTo(500)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.loadOlder() })
    await flush()
    expect(result.current.pageCount).toBe(2)
    expect(result.current.follow).toBe(true)
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let older: Promise<void> = Promise.resolve()
    act(() => { older = result.current.loadOlder() }) // asked at two pages: nothing would go
    // while it is on its way, live rows come and the window joins them: three pages, the same oldest row
    DATA = rowsTo(650)
    act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 150, conversationId: 1 }) })
    await flush()
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(idxs(result)[0]).toBe(100)
    expect(result.current.follow).toBe(true)
    await act(async () => { slow.release(DATA.slice(0, 100)); await older })
    await flush()
    expect(idxs(result)[0]).toBe(0)
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(result.current.atEnd).toBe(false) // a fourth page: the newest went
    expect(result.current.follow).toBe(false) // so the reader no longer follows an end the window does not hold
  })

  it('a newer page asked for at two pages that lands after an older page made three lets the oldest go, and says so', async () => {
    DATA = rowsTo(1000)
    const { result } = renderHook(() => useWindowedTurns(SCOPE))
    await flush()
    await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
    await flush()
    expect(result.current.pageCount).toBe(2)
    const slow = held()
    readMessages.mockImplementationOnce(() => slow.answer)
    let newer: Promise<void> = Promise.resolve()
    act(() => { newer = result.current.loadNewer() }) // asked at two pages: nothing would go
    await act(async () => { await result.current.loadOlder() }) // meanwhile the window comes to three
    await flush()
    expect(result.current.pageCount).toBe(MAX_PAGES)
    expect(idxs(result)[0]).toBe(400)
    const trim = result.current.trimToken
    await act(async () => { slow.release(DATA.slice(801, 1000)); await newer })
    await flush()
    expect(idxs(result)[0]).toBe(600) // the oldest page went to make room
    expect(idxs(result)[idxs(result).length - 1]).toBe(999)
    expect(result.current.trimToken).toBe(trim + 1) // so the view puts the reader's line back
  })

  describe('a jump that could not be read is let go by any later read that succeeds', () => {
    const failedJump = async () => {
      const t = renderHook(() => useWindowedTurns(SCOPE))
      await flush()
      readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
      await act(async () => { await t.result.current.jumpTo({ runId: RUN, idx: 250 }) })
      await flush()
      expect(t.result.current.pageError).toBe('jump')
      return t
    }

    it('an older page', async () => {
      DATA = rowsTo(PAGE_SIZE * 8)
      const { result } = await failedJump()
      await act(async () => { await result.current.loadOlder() })
      await flush()
      expect(result.current.pageError).toBeNull()
    })

    it('a newer page', async () => {
      DATA = rowsTo(PAGE_SIZE * 8)
      const { result } = renderHook(() => useWindowedTurns(SCOPE))
      await flush()
      await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
      await flush()
      readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
      await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 300 }) })
      await flush()
      expect(result.current.pageError).toBe('jump')
      await act(async () => { await result.current.loadNewer() })
      await flush()
      expect(result.current.pageError).toBeNull()
    })

    it('the tail read again for a reader who follows', async () => {
      const { result } = await failedJump()
      act(() => result.current.setFollow(true)) // back at the bottom of the end it holds
      act(() => { onNewCb!({ sessionId: 's1', configId: null, count: 1, conversationId: 1 }) })
      await flush()
      expect(result.current.pageError).toBeNull()
    })

    it('but an older page that succeeds does not let go a newer page that failed (control)', async () => {
      DATA = rowsTo(PAGE_SIZE * 8)
      const { result } = renderHook(() => useWindowedTurns(SCOPE))
      await flush()
      await act(async () => { await result.current.jumpTo({ runId: RUN, idx: 700 }) })
      await flush()
      readMessages.mockImplementationOnce(async () => { throw new Error('worker busy') })
      await act(async () => { await result.current.loadNewer() })
      await flush()
      expect(result.current.pageError).toBe('newer')
      await act(async () => { await result.current.loadOlder() })
      await flush()
      expect(result.current.pageError).toBe('newer')
    })
  })
})

// ---- LOGS40 PR 3 (the merge check's nit): a conversation opened on a picked match reads only the window around it ----
describe('useWindowedTurns: a window opened on a line', () => {
  const idxs = (r: { current: ReturnType<typeof useWindowedTurns> }) => r.current.messages.map((m) => m.idx)
  const LINE = { runId: RUN, idx: 250 }

  it('its first reads are the jump\'s two, and the tail is never read: not following, the line is the jump target', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE, LINE))
    await flush()
    const calls = readMessages.mock.calls.map((c) => c[0])
    expect(calls.some((a) => a.anchor === 'tail')).toBe(false)
    expect(calls).toHaveLength(2)
    expect(calls.find((a) => a.dir === 'newer').anchor).toEqual({ runId: RUN, idx: 249 })
    expect(calls.find((a) => a.dir === 'older').anchor).toEqual({ runId: RUN, idx: 250 })
    expect(idxs(result)).toContain(250)
    expect(result.current.follow).toBe(false)
    expect(result.current.loading).toBe(false)
    expect(result.current.jumpTarget).toMatchObject({ runId: RUN, idx: 250 })
  })

  it('a line it could not open on is a failed read, and Retry reads that window again, not the tail', async () => {
    readMessages.mockImplementation(async () => { throw new Error('worker busy') })
    const { result } = renderHook(() => useWindowedTurns(SCOPE, LINE))
    await flush()
    expect(result.current.error).toBeTruthy()
    expect(result.current.messages.length).toBe(0)
    readMessages.mockImplementation(async (args: any) => serve(args))
    const from = readMessages.mock.calls.length
    act(() => result.current.retry())
    await flush()
    const calls = readMessages.mock.calls.slice(from).map((c) => c[0])
    expect(calls.some((a) => a.anchor === 'tail')).toBe(false)
    expect(idxs(result)).toContain(250)
    expect(result.current.error).toBeNull()
  })

  it('the line is for the window it opens: another conversation is read at its tail', async () => {
    const { result, rerender } = renderHookWith(1, LINE)
    await flush()
    expect(idxs(result)).toContain(250)
    const from = readMessages.mock.calls.length
    rerender(2)
    await flush()
    const calls = readMessages.mock.calls.slice(from).map((c) => c[0])
    expect(calls.some((a) => a.anchor === 'tail')).toBe(true)
    expect(result.current.follow).toBe(true)
  })

  it('without a line it opens at the tail, as it did (control)', async () => {
    const { result } = renderHook(() => useWindowedTurns(SCOPE, null))
    await flush()
    expect(readMessages.mock.calls.map((c) => c[0].anchor)).toEqual(['tail'])
    expect(result.current.follow).toBe(true)
  })

  /** A hook whose scope can be changed while it is mounted. */
  function renderHookWith(id: number, line: { runId: number; idx: number } | null) {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const result = { current: undefined as unknown as ReturnType<typeof useWindowedTurns> }
    const Host: React.FC<{ id: number }> = ({ id: n }) => { result.current = useWindowedTurns({ conversationId: n }, line); return null }
    act(() => { root.render(<Host id={id} />) })
    return { result, rerender: (n: number) => { act(() => { root.render(<Host id={n} />) }) } }
  }
})
