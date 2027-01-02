/**
 * The GitHub sync and a window that is gone (2.1.3-beta.40, lane CLIC40).
 *
 * The owner's log of the beta.39 update: "Unhandled rejection: TypeError:
 * Object has been destroyed" from emitSyncState, called by a sync timer after
 * the window was gone. The handlers sent through `getWindow()?.webContents`:
 * main's getter hands back the window object even after it is destroyed, and
 * reading `webContents` on it throws.
 *
 * Two parts, held here over the real SyncOrchestrator and a window double:
 *  - one guarded send (github/sync-lifecycle.ts sendToAppWindow) does nothing
 *    when the window is gone, whichever way it went (no window, a destroyed
 *    one, a destroyed webContents, a send that throws), and a sync that is in
 *    flight when the window goes neither throws nor rejects;
 *  - the sync stops at the app's exit paths: SyncOrchestrator.stop() clears
 *    every timer and arms none again (the update exit and the quit run it
 *    through stopGitHubSync).
 * The wiring in the handlers and at the exits is in
 * tests/unit/main/github-sync-window-gone.test.ts.
 *
 * Mutants, each shown red: the guard taken out (a destroyed window throws);
 * stop() left a pause (its timers stay).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { BrowserWindow } from 'electron'
import { SyncOrchestrator } from '../../../src/main/github/session/sync-orchestrator'
import type { SyncStateEvent, SyncOrchestratorDeps } from '../../../src/main/github/session/sync-orchestrator'
import { sendToAppWindow, setGitHubSyncStopper, stopGitHubSync } from '../../../src/main/github/sync-lifecycle'

/** A window as Electron has it: after destroy(), isDestroyed() is true and
 *  reading `webContents` throws. */
function fakeWindow() {
  const sent: Array<{ channel: string; payload: unknown }> = []
  let destroyed = false
  const win = {
    isDestroyed: () => destroyed,
    get webContents() {
      if (destroyed) throw new TypeError('Object has been destroyed')
      return { isDestroyed: () => false, send: (channel: string, payload: unknown) => { sent.push({ channel, payload }) } }
    },
  }
  return { win: win as unknown as BrowserWindow, sent, destroy: () => { destroyed = true } }
}

describe('sendToAppWindow', () => {
  it('sends to a live window, once, and says so', () => {
    const w = fakeWindow()
    expect(sendToAppWindow(() => w.win, 'chan', { a: 1 })).toBe(true)
    expect(w.sent).toEqual([{ channel: 'chan', payload: { a: 1 } }])
  })

  it('does nothing, and throws nothing, when there is no window', () => {
    expect(sendToAppWindow(() => null, 'chan', 1)).toBe(false)
  })

  it('does nothing, and throws nothing, for a destroyed window (reading its webContents would throw)', () => {
    const w = fakeWindow()
    w.destroy()
    expect(() => w.win.webContents).toThrow('Object has been destroyed')
    expect(sendToAppWindow(() => w.win, 'chan', 1)).toBe(false)
    expect(w.sent).toEqual([])
  })

  it('does nothing for a live window whose webContents is destroyed', () => {
    const send = vi.fn()
    const win = { isDestroyed: () => false, webContents: { isDestroyed: () => true, send } } as unknown as BrowserWindow
    expect(sendToAppWindow(() => win, 'chan', 1)).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('does nothing, and throws nothing, when the window goes between the check and the send', () => {
    const win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: () => { throw new TypeError('Object has been destroyed') } } } as unknown as BrowserWindow
    expect(() => sendToAppWindow(() => win, 'chan', 1)).not.toThrow()
    expect(sendToAppWindow(() => win, 'chan', 1)).toBe(false)
  })

  it('does nothing when asking for the window throws', () => {
    expect(sendToAppWindow(() => { throw new Error('no window') }, 'chan', 1)).toBe(false)
  })
})

describe('a sync in flight when the window goes', () => {
  const cache = { repos: {} as Record<string, unknown>, lru: [] as string[] }
  const cacheStore = {
    load: async () => cache,
    update: async (fn: (c: typeof cache) => void | Promise<void>) => { await fn(cache) },
  } as unknown as SyncOrchestratorDeps['cacheStore']

  it('neither throws nor rejects, and nothing is sent once the window is gone', async () => {
    const w = fakeWindow()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const states: SyncStateEvent[] = []
    const orch = new SyncOrchestrator({
      cacheStore,
      getConfig: async () => null,
      emitData: (p) => { sendToAppWindow(() => w.win, 'data', p) },
      emitSyncState: (p) => { states.push(p); sendToAppWindow(() => w.win, 'state', p) },
      fetchers: {
        pr: async () => { await gate; return { status: 'empty' } },
        runs: async () => ({ status: 'empty' }),
        reviews: async () => ({ status: 'empty' }),
      },
    })
    orch.registerSession({ sessionId: 's1', slug: 'a/b', branch: 'main', integration: { enabled: true, autoDetected: false } })
    const inFlight = orch.syncNow('s1')
    await Promise.resolve()
    expect(w.sent.filter((s) => s.channel === 'state').length, 'the syncing state reached the live window').toBeGreaterThan(0)
    const before = w.sent.length
    w.destroy() // the update exit destroys the window while the fetch is out
    release()
    await expect(inFlight).resolves.toBeUndefined()
    expect(states.map((s) => s.state)).toContain('synced')
    expect(w.sent.length, 'nothing is sent after the window went').toBe(before)
    orch.stop()
  })

  it('without the guard the same sync rejects (the shape of the bug)', async () => {
    const w = fakeWindow()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const orch = new SyncOrchestrator({
      cacheStore,
      getConfig: async () => null,
      emitData: () => {},
      emitSyncState: (p) => { (w.win as BrowserWindow).webContents.send('state', p) },
      fetchers: {
        pr: async () => { await gate; return { status: 'empty' } },
        runs: async () => ({ status: 'empty' }),
        reviews: async () => ({ status: 'empty' }),
      },
    })
    // Paused, so registering starts no sync of its own: the one under test is syncNow's.
    orch.pause()
    orch.registerSession({ sessionId: 's2', slug: 'a/b', branch: 'main', integration: { enabled: true, autoDetected: false } })
    const inFlight = orch.syncNow('s2').catch((e: unknown) => e)
    await Promise.resolve()
    w.destroy()
    release()
    const outcome = await inFlight
    expect(outcome).toBeInstanceOf(TypeError)
    expect(String((outcome as Error).message)).toContain('Object has been destroyed')
    orch.stop()
  })
})

describe('SyncOrchestrator.stop (the app\'s exit paths)', () => {
  const cache = { repos: {} as Record<string, unknown>, lru: [] as string[] }
  const cacheStore = {
    load: async () => cache,
    update: async (fn: (c: typeof cache) => void | Promise<void>) => { await fn(cache) },
  } as unknown as SyncOrchestratorDeps['cacheStore']

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  function make() {
    const pr = vi.fn(async () => ({ status: 'empty' as const }))
    const orch = new SyncOrchestrator({
      cacheStore,
      getConfig: async () => null,
      emitData: () => {},
      emitSyncState: () => {},
      fetchers: { pr, runs: async () => ({ status: 'empty' as const }), reviews: async () => ({ status: 'empty' as const }) },
    })
    return { orch, pr }
  }
  const register = (orch: SyncOrchestrator, id: string) =>
    orch.registerSession({ sessionId: id, slug: 'a/b', branch: 'main', integration: { enabled: true, autoDetected: false } })

  it('clears every timer, and no sync runs after it, however long the app takes to go', async () => {
    const { orch, pr } = make()
    register(orch, 's1')
    register(orch, 's2')
    await vi.advanceTimersByTimeAsync(1000) // the first syncs ran; the interval timers are armed
    expect(vi.getTimerCount(), 'timers are armed').toBeGreaterThan(0)
    const ran = pr.mock.calls.length
    orch.stop()
    expect(vi.getTimerCount(), 'no timer is left').toBe(0)
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(pr.mock.calls.length, 'no sync after stop').toBe(ran)
  })

  it('arms nothing again: a sync that ends after stop does not re-arm its timer, and a session registered after it starts nothing', async () => {
    const { orch, pr } = make()
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    pr.mockImplementationOnce(async () => { await gate; return { status: 'empty' as const } })
    register(orch, 's1')
    await vi.advanceTimersByTimeAsync(10)
    orch.stop()
    release()
    await vi.advanceTimersByTimeAsync(10)
    expect(vi.getTimerCount(), 'the sync that was out re-armed nothing').toBe(0)
    const ran = pr.mock.calls.length
    register(orch, 's3')
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
    expect(pr.mock.calls.length).toBe(ran)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is safe twice, and with nothing registered', () => {
    const { orch } = make()
    expect(() => { orch.stop(); orch.stop() }).not.toThrow()
  })
})

describe('stopGitHubSync', () => {
  it('runs what the handlers registered, and never throws, even from a stop that throws', () => {
    const stop = vi.fn(() => { throw new Error('a stop failed') })
    setGitHubSyncStopper(stop)
    expect(() => stopGitHubSync()).not.toThrow()
    expect(stop).toHaveBeenCalledTimes(1)
    setGitHubSyncStopper(null)
    expect(() => stopGitHubSync()).not.toThrow()
    expect(stop).toHaveBeenCalledTimes(1)
  })
})
