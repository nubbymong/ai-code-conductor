// @vitest-environment jsdom
//
// LG1 (2.1.3-beta.39): Logs does no work while no Logs view is on screen.
//
// What the renderer owes main: a count of the Logs views on screen (the Logs page,
// and a session's Logs pane), which says follow ON when the first appears and OFF
// when the last goes (lib/logs-follow.ts), and nothing else. This file drives the
// real components, stores and windowing hook, with window.electronAPI as a
// recording stand-in and fake timers:
//   - the count sends on the edges only; a release made twice counts once;
//   - the Logs page holds while it is mounted, so through the page host a hide
//     sends OFF once and the 15 minutes after it are silent, and a show sends ON
//     and reads the list once each;
//   - a session's Logs pane holds only while it can index and is on screen;
//   - it asks ingestStatus once when it shows, never on a clock, and flips to the
//     transcript on the first line of ITS session (or the bind, which says so);
//   - a transcript it is showing is never taken away by a later answer that finds
//     none (a new run of the session that has not bound yet) or by a rejected one.
import React, { type ReactElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { PageHost } from '../../../src/renderer/components/PageHost'
import { TabOnScreen } from '../../../src/renderer/stores/paneOcclusionStore'
import GlobalLogsView from '../../../src/renderer/components/GlobalLogsView'
import LogsPane from '../../../src/renderer/components/LogsPane'
import { useSettingsStore, DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { waitDeadlinesLeft } from '../../../src/renderer/components/ui/Waiting'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// ---------------------------------------------------------------- the bridge
type NewMessages = { sessionId: string; configId: string | null; count: number; conversationId?: number | null; mergedFrom?: number | null }
let calls: string[] = []
let answers: Record<string, (...a: any[]) => unknown> = {}
const listeners = new Set<(e: NewMessages) => void>()
const fire = (e: NewMessages): void => { for (const cb of [...listeners]) cb(e) }
const callsTo = (name: string): number => calls.filter((c) => c === name).length
/** Every setFollow word sent so far, in order. */
const words = (): boolean[] => follows

let follows: boolean[] = []
function makeBridge(path = ''): any {
  return new Proxy(function () {}, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      return makeBridge(path ? `${path}.${String(prop)}` : String(prop))
    },
    apply(_t, _this, args) {
      calls.push(path)
      if (path === 'logs2.setFollow') follows.push(args[0] as boolean)
      if (path === 'logs2.onNewMessages') {
        const cb = args[0] as (e: NewMessages) => void
        listeners.add(cb)
        return () => { listeners.delete(cb) }
      }
      if (/\.on[A-Z][A-Za-z]*$/.test(path) && typeof args[0] === 'function') return () => {}
      const a = answers[path]
      return Promise.resolve(typeof a === 'function' ? a(...args) : a)
    },
  })
}

let container: HTMLDivElement
let root: Root
const settle = async (ms = 0): Promise<void> => {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve() })
}
const show = async (el: ReactElement): Promise<void> => { await act(async () => { root.render(el) }); await settle() }

beforeEach(() => {
  calls = []
  follows = []
  answers = {}
  listeners.clear()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  ;(window as any).electronAPI = makeBridge()
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
  ;(HTMLElement.prototype as any).scrollTo = (HTMLElement.prototype as any).scrollTo ?? function () {}
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, loggingEnabled: true } as never })
  useConfigStore.setState({ configs: [{ id: 'c1', label: 'APP', provider: 'claude', workingDirectory: 'C:/work', claudeOptions: {} }] as never })
  useSessionStore.setState({ sessions: [{ id: 's1', status: 'working', label: 'APP', provider: 'claude', configId: 'c1', workingDirectory: 'C:/work' }] as never })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  // This file resets its modules (the count cases), so the guard that ends every file (tests/helpers/waiting-guard.ts) reads the copy of the
  // waiting part loaded last, not the one the components above mount: a part left mounted is read here, from the file's own import (#836).
  expect(waitDeadlinesLeft(), 'a waiting part is still mounted after the test: its moments are still registered with the one timer').toBe(0)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// ------------------------------------------------------------------ the count
describe('the count of Logs views on screen (lib/logs-follow.ts)', () => {
  // A module of its own for each case: the count is the module's.
  const MODULE = '../../../src/renderer/lib/logs-follow'
  const fresh = async (): Promise<{ acquireLogsFollow: () => () => void }> => {
    vi.resetModules()
    return import(/* @vite-ignore */ MODULE)
  }

  it('says ON once for two holders, and OFF once when both have let go', async () => {
    const { acquireLogsFollow } = await fresh()
    const a = acquireLogsFollow()
    expect(words()).toEqual([true])
    const b = acquireLogsFollow()
    expect(words()).toEqual([true])
    a()
    expect(words()).toEqual([true])
    b()
    expect(words()).toEqual([true, false])
  })

  it('a release made twice counts once', async () => {
    const { acquireLogsFollow } = await fresh()
    const a = acquireLogsFollow()
    const b = acquireLogsFollow()
    a(); a(); a()
    expect(words()).toEqual([true])
    b()
    expect(words()).toEqual([true, false])
  })

  it('holds again after a full release: ON is said again', async () => {
    const { acquireLogsFollow } = await fresh()
    acquireLogsFollow()()
    acquireLogsFollow()
    expect(words()).toEqual([true, false, true])
  })

  it('sends nothing but the edges, and a bridge without setFollow is no error', async () => {
    const { acquireLogsFollow } = await fresh()
    ;(window as any).electronAPI = { logs2: {} }
    expect(() => acquireLogsFollow()()).not.toThrow()
    ;(window as any).electronAPI = makeBridge()
    const held = [acquireLogsFollow(), acquireLogsFollow(), acquireLogsFollow()]
    for (const r of held) r()
    expect(calls.filter((c) => c === 'logs2.setFollow')).toHaveLength(2)
  })
})

// ------------------------------------------------------------- the Logs page
describe('the Logs page holds while it is on screen', () => {
  const page = (shown: boolean): ReactElement => <PageHost shown={shown}><GlobalLogsView /></PageHost>

  beforeEach(() => { answers = { 'logs2.conversationGroups': () => ({ building: false, groups: [{ key: 'live', name: null, count: 1, live: 1, lastTs: Date.now() }] }) } })

  it('mounted it says ON, and unmounted it says OFF', async () => {
    await show(<GlobalLogsView />)
    expect(words()).toEqual([true])
    await act(async () => { root.render(<div />) })
    await settle()
    expect(words()).toEqual([true, false])
  })

  it('says ON before it reads the list, so the catch-up pass has run when the counts are read (on mount, and at each show)', async () => {
    const order = (from: number): string[] => calls.slice(from).filter((c) => c === 'logs2.setFollow' || c === 'logs2.conversationGroups')
    await show(page(true))
    expect(order(0)).toEqual(['logs2.setFollow', 'logs2.conversationGroups'])
    await show(page(false))
    const again = calls.length
    await show(page(true))
    expect(order(again)).toEqual(['logs2.setFollow', 'logs2.conversationGroups'])
  })

  it('through the page host: a hide says OFF once and the next 15 minutes say nothing; a show says ON and reads the list once each', async () => {
    await show(page(true))
    expect(words()).toEqual([true])
    expect(callsTo('logs2.conversationGroups')).toBe(1)

    await show(page(false))
    expect(words()).toEqual([true, false])
    const from = calls.length
    await settle(15 * 60_000)
    expect(calls.slice(from)).toEqual([])

    const again = calls.length
    await show(page(true))
    expect(words()).toEqual([true, false, true])
    expect(calls.slice(again).filter((c) => c === 'logs2.conversationGroups')).toHaveLength(1)
    expect(calls.slice(again).filter((c) => c === 'logs2.setFollow')).toHaveLength(1)
  })
})

// ----------------------------------------------------- a session's Logs pane
describe('a session\'s Logs pane', () => {
  const pane = (shown = true): ReactElement => <TabOnScreen shown={shown}><LogsPane sessionId="s1" /></TabOnScreen>
  const emptyReason = (): string | null | undefined => (container.querySelector('[data-testid="log-empty-state"]') as HTMLElement | null)?.getAttribute('data-reason')
  const NONE = { transcripts: [], messageCount: 0 }

  describe('holds follow only while it can index and is on screen', () => {
    it('on screen, indexing: ON; its tab hidden: OFF; back: ON; closed: OFF', async () => {
      answers = { 'logs2.ingestStatus': () => NONE }
      await show(pane(true))
      expect(words()).toEqual([true])
      await show(pane(false))
      expect(words()).toEqual([true, false])
      await show(pane(true))
      expect(words()).toEqual([true, false, true])
      await act(async () => { root.render(<div />) })
      await settle()
      expect(words()).toEqual([true, false, true, false])
    })

    it('a pane mounted in a hidden tab holds nothing', async () => {
      answers = { 'logs2.ingestStatus': () => NONE, 'logs2.readMessages': () => [] }
      await show(pane(false))
      expect(words()).toEqual([])
    })

    it.each([
      ['a shell', { shellOnly: true }],
      ['a session on another machine', { sessionType: 'ssh' }],
    ])('%s has no transcript to follow: it holds nothing', async (_name, patch) => {
      useSessionStore.setState({ sessions: [{ id: 's1', status: 'working', label: 'APP', provider: 'claude', configId: 'c1', workingDirectory: 'C:/work', ...patch }] as never })
      await show(pane(true))
      expect(words()).toEqual([])
    })

    it('with indexing switched off it holds nothing', async () => {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, loggingEnabled: false } as never })
      await show(pane(true))
      expect(words()).toEqual([])
    })
  })

  describe('finds its transcript without a clock', () => {
    it('asks ingestStatus once when it shows, and not again in the next 10 minutes while there is no transcript', async () => {
      answers = { 'logs2.ingestStatus': () => NONE }
      await show(pane(true))
      expect(callsTo('logs2.ingestStatus')).toBe(1)
      expect(emptyReason()).toBe('no-transcript')
      await settle(10 * 60_000)
      expect(callsTo('logs2.ingestStatus')).toBe(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('flips to the transcript at the first stored line of its own session, and not at another session\'s', async () => {
      answers = { 'logs2.ingestStatus': () => NONE, 'logs2.readMessages': () => [] }
      await show(pane(true))
      expect(emptyReason()).toBe('no-transcript')
      await act(async () => { fire({ sessionId: 'other', configId: 'c1', count: 3 }) })
      await settle()
      expect(emptyReason()).toBe('no-transcript')
      await act(async () => { fire({ sessionId: 's1', configId: 'c1', count: 1 }) })
      await settle()
      expect(emptyReason()).toBeUndefined()
      expect(callsTo('logs2.ingestStatus')).toBe(1)
    })

    it('a line stored while the pane was answering is not lost to the answer that was already on its way', async () => {
      let answer: (v: unknown) => void = () => {}
      answers = { 'logs2.ingestStatus': () => new Promise((r) => { answer = r }), 'logs2.readMessages': () => [] }
      await show(pane(true))
      await act(async () => { fire({ sessionId: 's1', configId: 'c1', count: 1 }) })
      await act(async () => { answer(NONE) })
      await settle()
      expect(emptyReason()).toBeUndefined()
    })

    it('hears nothing while it is off screen, and asks once more when it is back', async () => {
      answers = { 'logs2.ingestStatus': () => NONE }
      await show(pane(true))
      await show(pane(false))
      expect(listeners.size).toBe(0)
      await settle(10 * 60_000)
      expect(callsTo('logs2.ingestStatus')).toBe(1)
      answers = { 'logs2.ingestStatus': () => ({ transcripts: [{ path: 'p', status: 'tailing', ord: 0 }], messageCount: 5 }), 'logs2.readMessages': () => [] }
      await show(pane(true))
      expect(callsTo('logs2.ingestStatus')).toBe(2)
      expect(emptyReason()).toBeUndefined()
    })

    describe('a transcript on screen stays', () => {
      const THERE = { transcripts: [{ path: 'p', status: 'tailing', ord: 0 }], messageCount: 5 }
      const reads = { 'logs2.readMessages': () => [] }

      it('shown again while the session\'s new run has no transcript yet (a Restart or Switch Account): it is still there', async () => {
        answers = { 'logs2.ingestStatus': () => THERE, ...reads }
        await show(pane(true))
        expect(emptyReason()).toBeUndefined()
        await show(pane(false))
        answers = { 'logs2.ingestStatus': () => NONE, ...reads }
        await show(pane(true))
        expect(callsTo('logs2.ingestStatus')).toBe(2)
        expect(emptyReason()).toBeUndefined()
      })

      it('shown again with no answer at all (nothing known for the session): it is still there', async () => {
        answers = { 'logs2.ingestStatus': () => THERE, ...reads }
        await show(pane(true))
        await show(pane(false))
        answers = { 'logs2.ingestStatus': () => null, ...reads }
        await show(pane(true))
        expect(emptyReason()).toBeUndefined()
      })

      it('shown again while the log worker is restarting (the question is rejected): it is still there', async () => {
        answers = { 'logs2.ingestStatus': () => THERE, ...reads }
        await show(pane(true))
        await show(pane(false))
        answers = { 'logs2.ingestStatus': () => Promise.reject(new Error('logging worker not available')), ...reads }
        await show(pane(true))
        expect(callsTo('logs2.ingestStatus')).toBe(2)
        expect(emptyReason()).toBeUndefined()
      })

      it('a first question that is rejected does not say there is no conversation: the waiting line stands there (no conversation to read yet), and the bind\'s push (count 0) names it and brings the messages', async () => {
        let held: unknown[] = []
        answers = { 'logs2.ingestStatus': () => Promise.reject(new Error('logging worker not available')), 'logs2.readMessages': () => held }
        await show(pane(true))
        expect(emptyReason()).toBeUndefined()
        expect(container.querySelector('[data-testid="logs-pane-wait"]')).toBeTruthy()
        expect(callsTo('logs2.readMessages')).toBe(0)
        held = [{ runId: 1, idx: 0, ts: 1, role: 'assistant', kind: 'message', content: 'the first line of the conversation', toolName: null, toolMeta: null }]
        await act(async () => { fire({ sessionId: 's1', configId: 'c1', count: 0, conversationId: 7 }) })
        await settle()
        expect(emptyReason()).toBeUndefined()
        expect(callsTo('logs2.ingestStatus')).toBe(1)
        expect(callsTo('logs2.readMessages')).toBeGreaterThan(0)
        expect(container.textContent).toContain('the first line of the conversation')
      })
    })

    describe('what the transcript view says is what its latest read found', () => {
      // The transcript view says "Could not load" only for a read that failed,
      // so a later read that succeeds, with no rows, must take the line away.
      const COULDNT = /Could not load/
      let down = true
      const rejectedAtFirst = async (): Promise<void> => {
        down = true
        answers = {
          'logs2.ingestStatus': () => Promise.reject(new Error('logging worker not available')),
          'logs2.conversationForSession': () => ({ conversationId: 7, title: 'A title', live: true }),
          'logs2.readMessages': () => (down ? Promise.reject(new Error('logging worker not available')) : []),
        }
        await show(pane(true))
        expect(container.textContent).toMatch(COULDNT)
        down = false
      }

      it('the first question and the first read rejected, then the bind\'s push (count 0) and a read that finds no rows: no error line', async () => {
        await rejectedAtFirst()
        await act(async () => { fire({ sessionId: 's1', configId: 'c1', count: 0, conversationId: 7 }) })
        await settle()
        expect(callsTo('logs2.readMessages')).toBe(2)
        expect(container.textContent).not.toMatch(COULDNT)
      })

      it('the same, the pane hidden and shown again instead of a push: no error line', async () => {
        await rejectedAtFirst()
        await show(pane(false))
        await show(pane(true))
        expect(callsTo('logs2.readMessages')).toBe(2)
        expect(container.textContent).not.toMatch(COULDNT)
      })
    })

    it('indexing switched on while the pane is open, and its first question rejected: it does not say there is no conversation', async () => {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, loggingEnabled: false } as never })
      answers = { 'logs2.ingestStatus': () => Promise.reject(new Error('logging worker not available')), 'logs2.readMessages': () => [] }
      await show(pane(true))
      expect(emptyReason()).toBe('logging-off')
      expect(callsTo('logs2.ingestStatus')).toBe(0)
      await act(async () => { useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, loggingEnabled: true } as never }) })
      await settle()
      expect(callsTo('logs2.ingestStatus')).toBe(1)
      expect(emptyReason()).toBeUndefined()
    })

    it('a transcript that is already there shows at once, from the one answer', async () => {
      answers = { 'logs2.ingestStatus': () => ({ transcripts: [{ path: 'p', status: 'tailing', ord: 0 }], messageCount: 5 }), 'logs2.readMessages': () => [] }
      await show(pane(true))
      expect(emptyReason()).toBeUndefined()
      expect(callsTo('logs2.ingestStatus')).toBe(1)
    })
  })
})
