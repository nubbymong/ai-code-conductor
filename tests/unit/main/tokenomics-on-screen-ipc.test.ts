/**
 * TK1 (2.1.3-beta.39): how the Tokenomics page and every read reach the
 * service, through its IPC handlers and the real service and supervisor, with
 * the worker faked.
 *
 * - TOKENOMICS2_ON_SCREEN takes `{ onScreen: boolean }` and nothing else, only
 *   from the app window's main frame. True holds the service (one worker,
 *   watching); false releases it; and a renderer that goes away (destroyed,
 *   crashed, its main frame sent to another document) lets go.
 * - Every read wakes a sleeping service (one worker, not watching) and answers
 *   from the database; the index status answers the database's own, not a
 *   default and not "indexing", while the worker comes up.
 * - Off in Settings: every handler answers off and nothing forks.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'

const world = vi.hoisted(() => ({
  settings: null as unknown,
  ready: true,
  unsubReload: vi.fn(),
  unsubAccounts: vi.fn(),
}))
const forks: FakeTkWorkerTransport[] = []
const STATUS = { firstIndexComplete: true, indexing: false, filesDone: 4, filesTotal: 4, eventsTotal: 7, filesFailed: 0, lastIndexAt: 1, accountReread: null }
vi.mock('../../../src/main/tokenomics/fork-tokenomics-worker', () => ({
  forkTokenomicsWorker: () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => {
      if (m.type === 'open' && world.ready) t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 7 })
      if (m.type === 'query') {
        const rows: Record<string, unknown[]> = {
          summary: [{ kpis: {} }], sessions: [{ rows: [], nextCursor: null }], 'session-detail': [{ sessionId: 's1' }], accounts: [[]], 'index-status': [STATUS],
        }
        t.emitToMain({ type: 'query-result', id: m.id, rows: rows[m.kind] ?? [] })
      }
    })
    forks.push(t)
    return { transport: t, kill: () => t.kill(), onExit: () => {} }
  },
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => []),
  readConfigChecked: vi.fn((key: string) => {
    if (key !== 'settings') return { outcome: 'ok', value: [] }
    return world.settings === null ? { outcome: 'absent', value: null } : { outcome: 'ok', value: world.settings }
  }),
}))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => 'F:\\data', getResourcesDirectory: () => 'F:\\resources' }))
vi.mock('../../../src/main/tokenomics/tk-pricing', () => ({ getAllPricing: () => ({}), fetchModelPricing: vi.fn(() => Promise.resolve()) }))
vi.mock('../../../src/main/model-registry-service', () => ({ onRegistryReload: vi.fn(() => world.unsubReload) }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ subscribe: vi.fn(() => world.unsubAccounts), sessionsRoots: vi.fn(async () => []) }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const handlers = new Map<string, (e: unknown, a?: unknown) => unknown>()
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (e: unknown, a?: unknown) => unknown) => handlers.set(ch, fn) } }))

import { initTokenomics, shutdownTokenomics, getTokenomicsSupervisor } from '../../../src/main/tokenomics/tokenomics-service'
import { registerTokenomics2Handlers } from '../../../src/main/ipc/tokenomics2-handlers'
import { onRendererLeave } from '../../../src/main/ipc/renderer-leave'
import { IPC } from '../../../src/shared/ipc-channels'

class FakeWc extends EventEmitter {
  id = 7
  mainFrame = { parent: null }
  send = vi.fn()
  count = (ev: string): number => this.listenerCount(ev)
  emitWith(ev: string, ...args: unknown[]): void { this.emit(ev, ...args) }
}
const open = (fork: FakeTkWorkerTransport): Record<string, unknown> => fork.workerMessages.find((m) => m.type === 'open') as unknown as Record<string, unknown>
const sent = (fork: FakeTkWorkerTransport, type: string) => fork.workerMessages.filter((m) => m.type === type)
const GRACE = 60_000

describe('the Tokenomics page and reads reach the service (TK1)', () => {
  let wc: FakeWc
  let win: { isDestroyed: () => boolean; webContents: FakeWc } | null
  const fromApp = () => ({ sender: wc, senderFrame: wc.mainFrame })
  const call = (channel: string, args?: unknown, e: unknown = fromApp()): Promise<unknown> => Promise.resolve().then(() => handlers.get(channel)!(e, args))
  const hold = (on: boolean) => call(IPC.TOKENOMICS2_ON_SCREEN, { onScreen: on })
  const settle = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }

  beforeEach(() => {
    vi.useFakeTimers()
    shutdownTokenomics()
    forks.length = 0
    handlers.clear()
    world.settings = null
    world.ready = true
    wc = new FakeWc()
    win = { isDestroyed: () => false, webContents: wc }
    initTokenomics({ emit: () => {} })
    registerTokenomics2Handlers(() => win as never)
  })
  afterEach(() => {
    shutdownTokenomics()
    vi.useRealTimers()
  })

  describe('TOKENOMICS2_ON_SCREEN', () => {
    it('takes { onScreen: boolean } and nothing else', async () => {
      for (const bad of [undefined, null, {}, { onScreen: 'true' }, { onScreen: 1 }, { onScreen: null }, { onScreen: true, extra: 1 }, { onscreen: true }, true, 'yes', [true]]) {
        await expect(call(IPC.TOKENOMICS2_ON_SCREEN, bad), JSON.stringify(bad)).rejects.toBeTruthy()
      }
      expect(forks).toHaveLength(0)
    })

    it('answers only the app window\'s main frame', async () => {
      const other = new FakeWc()
      for (const e of [
        { sender: other, senderFrame: other.mainFrame },                  // another window or a webview
        { sender: wc, senderFrame: { parent: wc.mainFrame } },            // an embedded frame
        { sender: wc, senderFrame: null },                                // a frame that went away
        { sender: wc, senderFrame: { parent: null } },                    // a fenced frame's own root
      ]) {
        await expect(call(IPC.TOKENOMICS2_ON_SCREEN, { onScreen: true }, e)).rejects.toBeTruthy()
      }
      win = null
      await expect(hold(true)).rejects.toBeTruthy()
      win = { isDestroyed: () => true, webContents: wc }
      await expect(hold(true)).rejects.toBeTruthy()
      expect(forks).toHaveLength(0)
    })

    it('true holds the service: one worker, watching; false lets go, and it is stopped 60 s later', async () => {
      await hold(true)
      expect(forks).toHaveLength(1)
      expect(open(forks[0]).watch).toBe(true)
      await hold(false)
      await settle(GRACE - 1000)
      expect(forks[0].killed).toBe(false)
      await settle(1000)
      expect(forks[0].killed).toBe(true)
      expect(getTokenomicsSupervisor()).toBeNull()
    })

    it('true asked again is still one hold, and one false lets go of it', async () => {
      await hold(true)
      await hold(true)
      await hold(true)
      expect(forks).toHaveLength(1)
      await hold(false)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      // False with nothing held changes nothing.
      await expect(hold(false)).resolves.toBeUndefined()
    })

    it('held while a short wake is under way: the same worker, told to watch', async () => {
      await call(IPC.TOKENOMICS2_SUMMARY, {})
      expect(open(forks[0]).watch).toBe(false)
      await hold(true)
      expect(forks).toHaveLength(1)
      expect(sent(forks[0], 'watch')).toHaveLength(1)
    })

    it('a renderer that is destroyed, crashes, or whose main frame goes to another document lets go', async () => {
      for (const leave of [
        (w: FakeWc) => w.emit('destroyed'),
        (w: FakeWc) => w.emit('render-process-gone'),
        (w: FakeWc) => w.emitWith('did-start-navigation', { isMainFrame: true, isSameDocument: false }),
        (w: FakeWc) => w.emitWith('did-start-navigation', {}, 'app://x', false, true),
      ]) {
        shutdownTokenomics()
        forks.length = 0
        handlers.clear()
        wc = new FakeWc()
        win = { isDestroyed: () => false, webContents: wc }
        initTokenomics({ emit: () => {} })
        registerTokenomics2Handlers(() => win as never)
        await hold(true)
        leave(wc)
        await settle(GRACE)
        expect(forks[0].killed).toBe(true)
        // Its listeners are gone with it.
        expect(wc.count('destroyed') + wc.count('render-process-gone') + wc.count('did-start-navigation')).toBe(0)
      }
    })

    it('a same-document navigation, or a subframe\'s, lets go of nothing', async () => {
      for (const stay of [
        (w: FakeWc) => w.emitWith('did-start-navigation', { isMainFrame: true, isSameDocument: true }),
        (w: FakeWc) => w.emitWith('did-start-navigation', { isMainFrame: false, isSameDocument: false }),
        (w: FakeWc) => w.emitWith('did-start-navigation', {}, 'app://x', true, true),
      ]) {
        shutdownTokenomics()
        forks.length = 0
        handlers.clear()
        wc = new FakeWc()
        win = { isDestroyed: () => false, webContents: wc }
        initTokenomics({ emit: () => {} })
        registerTokenomics2Handlers(() => win as never)
        await hold(true)
        stay(wc)
        await settle(10 * GRACE)
        expect(forks[0].killed).toBe(false)
      }
    })

    it('held again after a renderer reload: the page asks again, and there is one hold, not two', async () => {
      await hold(true)
      wc.emitWith('did-start-navigation', { isMainFrame: true, isSameDocument: false })
      await hold(true)
      expect(forks).toHaveLength(1)
      await hold(false)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
    })

    it('switched off in Settings, it holds nothing and forks nothing', async () => {
      world.settings = { tokenomicsEnabled: false }
      initTokenomics({ emit: () => {} })
      await expect(hold(true)).resolves.toBeUndefined()
      await settle(10 * GRACE)
      expect(forks).toHaveLength(0)
    })
  })

  describe('reads while asleep', () => {
    it.each([
      ['summary', IPC.TOKENOMICS2_SUMMARY, {}],
      ['sessions', IPC.TOKENOMICS2_SESSIONS, {}],
      ['session-detail', IPC.TOKENOMICS2_SESSION_DETAIL, { sessionId: 's1' }],
      ['accounts', IPC.TOKENOMICS2_ACCOUNTS, {}],
    ])('%s wakes it: one worker, not watching, and the answer comes from it', async (kind, channel, args) => {
      expect(getTokenomicsSupervisor()).toBeNull()
      await call(channel, args)
      expect(forks).toHaveLength(1)
      expect(open(forks[0]).watch).toBe(false)
      expect(sent(forks[0], 'query').map((m) => (m as { kind: string }).kind)).toEqual([kind])
      // Another read inside the grace is the same worker.
      await call(channel, args)
      expect(forks).toHaveLength(1)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
    })

    it('the index status is the database\'s own: complete, not a default and not "indexing"', async () => {
      const status = await call(IPC.TOKENOMICS2_INDEX_STATUS)
      expect(status).toMatchObject({ firstIndexComplete: true, indexing: false, eventsTotal: 7 })
      expect(forks).toHaveLength(1)
      expect(open(forks[0]).watch).toBe(false)
    })

    it('the index status waits for the worker to be ready instead of answering a default', async () => {
      world.ready = false
      let answer: unknown = 'pending'
      const asked = call(IPC.TOKENOMICS2_INDEX_STATUS).then((s) => { answer = s })
      await settle(100)
      expect(answer).toBe('pending')
      forks[0].emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 7 } as FromTkWorker)
      await asked
      expect(answer).toMatchObject({ firstIndexComplete: true, indexing: false })
    })

    it('a worker that reports a fault before it is ready is answered with that fault, not after the timeout', async () => {
      world.ready = false
      let answer: unknown = 'pending'
      const asked = call(IPC.TOKENOMICS2_INDEX_STATUS).then((s) => { answer = s })
      await settle(10)
      forks[0].emitToMain({ type: 'error', message: 'open failed: disk I/O error' })
      await asked
      expect(answer).toMatchObject({ error: 'open failed: disk I/O error', indexing: false })
    })

    it('the page open: held first, then the status, and one worker for both', async () => {
      await hold(true)
      const status = await call(IPC.TOKENOMICS2_INDEX_STATUS)
      expect(status).toMatchObject({ firstIndexComplete: true })
      expect(forks).toHaveLength(1)
      expect(open(forks[0]).watch).toBe(true)
    })
  })

  describe('switched off in Settings', () => {
    it('every handler answers off, and nothing forks', async () => {
      world.settings = { tokenomicsEnabled: false }
      initTokenomics({ emit: () => {} })
      expect(await call(IPC.TOKENOMICS2_SUMMARY, {})).toBeNull()
      expect(await call(IPC.TOKENOMICS2_SESSIONS, {})).toEqual({ rows: [], nextCursor: null })
      expect(await call(IPC.TOKENOMICS2_SESSION_DETAIL, { sessionId: 's1' })).toBeNull()
      expect(await call(IPC.TOKENOMICS2_ACCOUNTS, {})).toEqual([])
      expect(await call(IPC.TOKENOMICS2_RESCAN)).toEqual({ ok: false, reason: 'off' })
      expect(await call(IPC.TOKENOMICS2_INDEX_STATUS)).toMatchObject({ off: true, indexing: false, firstIndexComplete: false })
      await hold(true)
      expect(forks).toHaveLength(0)
    })
  })
})

describe('onRendererLeave', () => {
  const listeners = (wc: FakeWc): number => wc.count('destroyed') + wc.count('render-process-gone') + wc.count('did-start-navigation')

  it('runs once, however many ways the renderer leaves, and takes its listeners off', () => {
    const wc = new FakeWc()
    const fn = vi.fn()
    onRendererLeave(wc as never, fn)
    expect(listeners(wc)).toBe(3)
    wc.emit('render-process-gone')
    wc.emit('destroyed')
    wc.emitWith('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(listeners(wc)).toBe(0)
  })

  it('detached, it never runs, and leaves no listener', () => {
    const wc = new FakeWc()
    const fn = vi.fn()
    const detach = onRendererLeave(wc as never, fn)
    detach()
    expect(listeners(wc)).toBe(0)
    wc.emit('destroyed')
    wc.emit('render-process-gone')
    expect(fn).not.toHaveBeenCalled()
  })

  it('a renderer that is already gone is no error', () => {
    const gone = { once: () => { throw new Error('gone') }, on: () => { throw new Error('gone') }, removeListener: () => { throw new Error('gone') } }
    expect(() => onRendererLeave(gone as never, () => {})()).not.toThrow()
  })
})
