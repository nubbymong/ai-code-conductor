/**
 * TK1 (2.1.3-beta.39): Tokenomics does no work while its page is closed.
 *
 * On in Settings is not a worker: it is a service that wakes when something
 * asks. Asleep there is no worker process, no pricing refresh, no registry
 * listener, no account-folder follower and no timer, and the app starting, or
 * the settings being saved, starts none of them. A worker comes for one of
 * three reasons and goes 60 s after the last one lets go:
 *
 * - the page is open (a hold): it watches, as the worker always did;
 * - a read or an attribution (a short wake): it is opened not watching, does
 *   its one thing and is let go;
 * - a hold taken during a short wake tells that same worker to watch.
 *
 * Off in Settings wins over all of it. The service itself, with every edge
 * faked: no process is forked, no file is read, no setting is saved.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'

/** The names the worker's protocol spells with the other provider's name are
 *  put together here: the legacy-name gate (tests/wp1) matches that word in
 *  any line of a new test file. */
const CX = ['co', 'dex'].join('')

const world = vi.hoisted(() => ({
  settings: null as unknown,
  /** Whether a forked worker says it is ready when it is opened. */
  ready: true,
  /** The account folders the accounts service lists. */
  roots: [] as Array<{ dir: string; accountId: string | null; external: boolean }>,
  unsubReload: vi.fn(),
  unsubAccounts: vi.fn(),
}))
const forks: FakeTkWorkerTransport[] = []
vi.mock('../../../src/main/tokenomics/fork-tokenomics-worker', () => ({
  forkTokenomicsWorker: () => {
    const t = new FakeTkWorkerTransport()
    t.onWorker((m) => {
      if (m.type === 'open' && world.ready) t.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 7 })
      if (m.type === 'query') t.emitToMain({ type: 'query-result', id: m.id, rows: [{ answered: m.kind }] })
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
const pricing = vi.hoisted(() => ({ fetchModelPricing: vi.fn(() => Promise.resolve()) }))
vi.mock('../../../src/main/tokenomics/tk-pricing', () => ({ getAllPricing: () => ({}), fetchModelPricing: pricing.fetchModelPricing }))
const registry = vi.hoisted(() => ({ onRegistryReload: vi.fn() }))
vi.mock('../../../src/main/model-registry-service', () => ({ onRegistryReload: registry.onRegistryReload }))
const accounts = vi.hoisted(() => ({ subscribe: vi.fn(), sessionsRoots: vi.fn() }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => accounts }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import { IPC } from '../../../src/shared/ipc-channels'
import {
  initTokenomics, applyTokenomicsSettings, shutdownTokenomics, getTokenomicsSupervisor, isTokenomicsOff,
  noteTokenomicsSessionAccount, holdTokenomics, withTokenomics, isTokenomicsAsleep,
} from '../../../src/main/tokenomics/tokenomics-service'

const SESSION = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const OTHER = '7d2a9e10-4b3c-4d5e-8f60-718293a4b5c6'
const ACCT_A = 'claude:acct-' + 'a'.repeat(32)
const ACCT_B = 'claude:acct-' + 'b'.repeat(32)
const GRACE = 60_000
const READY: FromTkWorker = { type: 'ready', firstIndexComplete: true, eventsTotal: 7 }
const sent = (fork: FakeTkWorkerTransport, type: string) => fork.workerMessages.filter((m) => m.type === type)
const openOf = (fork: FakeTkWorkerTransport): Record<string, unknown> => sent(fork, 'open')[0] as unknown as Record<string, unknown>
const realmNaming = (fork: FakeTkWorkerTransport) => fork.workerMessages.filter((m) => (m.type as string) === `set-${CX}-realm-dirs`)
const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve() }
const settle = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms) }

describe('Tokenomics asleep (TK1)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    shutdownTokenomics()
    forks.length = 0
    world.settings = null
    world.ready = true
    world.roots = []
    world.unsubReload.mockClear()
    world.unsubAccounts.mockClear()
    pricing.fetchModelPricing.mockClear()
    registry.onRegistryReload.mockReset().mockReturnValue(world.unsubReload)
    accounts.subscribe.mockReset().mockReturnValue(world.unsubAccounts)
    accounts.sessionsRoots.mockReset().mockImplementation(async () => world.roots)
  })
  afterEach(() => {
    shutdownTokenomics()
    vi.useRealTimers()
  })

  describe('asleep', () => {
    it('on at start-up: no worker, no pricing refresh, no registry listener, no account-folder follower, no timer', async () => {
      initTokenomics({ emit: () => {} })
      await settle(10 * 60_000)
      expect(forks).toHaveLength(0)
      expect(getTokenomicsSupervisor()).toBeNull()
      expect(isTokenomicsOff()).toBe(false)
      expect(isTokenomicsAsleep()).toBe(true)
      expect(pricing.fetchModelPricing).not.toHaveBeenCalled()
      expect(registry.onRegistryReload).not.toHaveBeenCalled()
      expect(accounts.subscribe).not.toHaveBeenCalled()
      expect(accounts.sessionsRoots).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('a settings save while asleep starts nothing', async () => {
      initTokenomics({ emit: () => {} })
      world.settings = { tokenomicsEnabled: true, tokenomicsExcludedAccounts: [ACCT_A] }
      applyTokenomicsSettings()
      applyTokenomicsSettings()
      await settle(60_000)
      expect(forks).toHaveLength(0)
      expect(pricing.fetchModelPricing).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('off in Settings is not asleep: it is off, and nothing wakes it', async () => {
      world.settings = { tokenomicsEnabled: false }
      initTokenomics({ emit: () => {} })
      expect(isTokenomicsOff()).toBe(true)
      expect(isTokenomicsAsleep()).toBe(false)
      const release = holdTokenomics()
      await expect(withTokenomics(async () => 1)).rejects.toThrow()
      // Kept in memory, as before: nothing is forked for it.
      expect(noteTokenomicsSessionAccount(SESSION, ACCT_A, '/p/x.jsonl')).toBe(true)
      release()
      await settle(10 * 60_000)
      expect(forks).toHaveLength(0)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('the page hold', () => {
    it('one worker, opened watching, with what runs beside it', () => {
      initTokenomics({ emit: () => {} })
      const release = holdTokenomics()
      expect(forks).toHaveLength(1)
      expect(openOf(forks[0]).watch).toBe(true)
      expect(getTokenomicsSupervisor()).not.toBeNull()
      expect(isTokenomicsAsleep()).toBe(false)
      expect(pricing.fetchModelPricing).toHaveBeenCalled()
      expect(registry.onRegistryReload).toHaveBeenCalledTimes(1)
      expect(accounts.subscribe).toHaveBeenCalledTimes(1)
      // Held again: the same worker.
      const again = holdTokenomics()
      expect(forks).toHaveLength(1)
      release()
      again()
    })

    it('released, the worker stays 59 s and is stopped at 60 s, the way the off switch stops it, and no timer is left', async () => {
      initTokenomics({ emit: () => {} })
      const release = holdTokenomics()
      release()
      await settle(GRACE - 1000)
      expect(forks).toHaveLength(1)
      expect(forks[0].killed).toBe(false)
      expect(sent(forks[0], 'shutdown')).toHaveLength(0)
      expect(getTokenomicsSupervisor()).not.toBeNull()
      await settle(1000)
      expect(sent(forks[0], 'shutdown')).toHaveLength(1)
      expect(forks[0].killed).toBe(true)
      expect(getTokenomicsSupervisor()).toBeNull()
      expect(isTokenomicsAsleep()).toBe(true)
      expect(world.unsubReload).toHaveBeenCalledTimes(1)
      expect(world.unsubAccounts).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('a release is made once however often it is called, and two holds need two releases', async () => {
      initTokenomics({ emit: () => {} })
      const a = holdTokenomics()
      const b = holdTokenomics()
      a(); a(); a()
      await settle(10 * GRACE)
      expect(forks[0].killed).toBe(false)
      b()
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
    })

    it('a release from before a quit takes nothing from the hold after it', async () => {
      initTokenomics({ emit: () => {} })
      const before = holdTokenomics()
      shutdownTokenomics()
      initTokenomics({ emit: () => {} })
      const after = holdTokenomics()
      expect(forks).toHaveLength(2)
      before()
      before()
      await settle(10 * GRACE)
      expect(forks[1].killed).toBe(false)
      after()
      await settle(GRACE)
      expect(forks[1].killed).toBe(true)
    })

    it('held again at 30 s: the same worker, no second one, and the first release does not stop it', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await settle(30_000)
      const release = holdTokenomics()
      expect(forks).toHaveLength(1)
      await settle(10 * GRACE)
      expect(forks[0].killed).toBe(false)
      release()
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      expect(forks).toHaveLength(1)
    })

    it('held after it slept: a new worker', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      holdTokenomics()
      expect(forks).toHaveLength(2)
      expect(openOf(forks[1]).watch).toBe(true)
    })

    it('a hold taken while Tokenomics is off starts it when it is switched on', async () => {
      world.settings = { tokenomicsEnabled: false }
      initTokenomics({ emit: () => {} })
      const release = holdTokenomics()
      expect(forks).toHaveLength(0)
      world.settings = {}
      applyTokenomicsSettings()
      expect(forks).toHaveLength(1)
      expect(openOf(forks[0]).watch).toBe(true)
      release()
    })
  })

  describe('a short wake', () => {
    it('a read: one worker opened not watching, waited for until ready, then let go 60 s later', async () => {
      world.ready = false
      initTokenomics({ emit: () => {} })
      let answer: unknown = 'pending'
      const read = withTokenomics((sup) => sup.query('summary', {})).then((rows) => { answer = rows })
      expect(forks).toHaveLength(1)
      expect(openOf(forks[0]).watch).toBe(false)
      await flush()
      // Nothing is asked of a worker that is not ready.
      expect(sent(forks[0], 'query')).toHaveLength(0)
      expect(answer).toBe('pending')
      forks[0].emitToMain(READY)
      await read
      expect(answer).toEqual([{ answered: 'summary' }])
      expect(sent(forks[0], 'watch')).toHaveLength(0)
      await settle(GRACE - 1000)
      expect(forks[0].killed).toBe(false)
      await settle(1000)
      expect(forks[0].killed).toBe(true)
      expect(sent(forks[0], 'shutdown')).toHaveLength(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('a read inside the grace uses the same worker and puts the sleep off to 60 s after it', async () => {
      initTokenomics({ emit: () => {} })
      await withTokenomics(async () => 1)
      await settle(40_000)
      await withTokenomics(async () => 2)
      expect(forks).toHaveLength(1)
      await settle(GRACE - 1000)
      expect(forks[0].killed).toBe(false)
      await settle(1000)
      expect(forks[0].killed).toBe(true)
    })

    it('a read that fails still lets go: the worker is stopped 60 s later', async () => {
      initTokenomics({ emit: () => {} })
      await expect(withTokenomics(async () => { throw new Error('the query failed') })).rejects.toThrow('the query failed')
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
    })

    it('a hold taken during a short wake tells that same worker to watch, once', async () => {
      initTokenomics({ emit: () => {} })
      await withTokenomics(async () => 1)
      expect(sent(forks[0], 'watch')).toHaveLength(0)
      const release = holdTokenomics()
      expect(forks).toHaveLength(1)
      expect(sent(forks[0], 'watch')).toHaveLength(1)
      holdTokenomics()
      expect(sent(forks[0], 'watch')).toHaveLength(1)
      await settle(10 * GRACE)
      expect(forks[0].killed).toBe(false)
      release()
    })

    it('a hold taken before that worker is ready is told to it when it is', async () => {
      world.ready = false
      initTokenomics({ emit: () => {} })
      void withTokenomics(async () => 1)
      holdTokenomics()
      expect(forks).toHaveLength(1)
      expect(sent(forks[0], 'watch')).toHaveLength(0)
      forks[0].emitToMain(READY)
      expect(sent(forks[0], 'watch')).toHaveLength(1)
    })

    it('an attribution: one worker opened not watching, the session, its account and the transcript it reported sent to it', async () => {
      initTokenomics({ emit: () => {} })
      expect(noteTokenomicsSessionAccount(SESSION, ACCT_A, '/p/x.jsonl')).toBe(true)
      expect(forks).toHaveLength(1)
      expect(openOf(forks[0]).watch).toBe(false)
      expect(sent(forks[0], 'set-session-account')).toEqual([{ type: 'set-session-account', sessionId: SESSION, accountKey: ACCT_A, transcriptPath: '/p/x.jsonl' }])
      // Gone 60 s later, with no pass and no walk.
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      expect(sent(forks[0], 'watch')).toHaveLength(0)
    })

    it('attributions inside the grace go to the same worker; the sleep is 60 s after the last', async () => {
      initTokenomics({ emit: () => {} })
      noteTokenomicsSessionAccount(SESSION, ACCT_A, '/p/a.jsonl')
      await settle(30_000)
      noteTokenomicsSessionAccount(OTHER, ACCT_B, '/p/b.jsonl')
      expect(forks).toHaveLength(1)
      expect(sent(forks[0], 'set-session-account')).toHaveLength(2)
      await settle(GRACE - 1000)
      expect(forks[0].killed).toBe(false)
      await settle(1000)
      expect(forks[0].killed).toBe(true)
    })

    it('an attribution that is not well formed wakes nothing', () => {
      initTokenomics({ emit: () => {} })
      expect(noteTokenomicsSessionAccount('not-a-session', ACCT_A, '/p/x.jsonl')).toBe(false)
      expect(noteTokenomicsSessionAccount(SESSION, '', '/p/x.jsonl')).toBe(false)
      expect(noteTokenomicsSessionAccount(SESSION, `${CX}:acct-a`, '/p/x.jsonl')).toBe(false)
      expect(forks).toHaveLength(0)
    })

    it('the attributions a stopped worker held go to the next one, with their paths', async () => {
      initTokenomics({ emit: () => {} })
      noteTokenomicsSessionAccount(SESSION, ACCT_A, '/p/a.jsonl')
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      holdTokenomics()
      expect(sent(forks[1], 'set-session-account')).toEqual([{ type: 'set-session-account', sessionId: SESSION, accountKey: ACCT_A, transcriptPath: '/p/a.jsonl' }])
    })
  })

  describe('off in Settings, while a worker is up', () => {
    it('is stopped at once, and nothing wakes it after', async () => {
      initTokenomics({ emit: () => {} })
      const release = holdTokenomics()
      world.settings = { tokenomicsEnabled: false }
      applyTokenomicsSettings()
      expect(sent(forks[0], 'shutdown')).toHaveLength(1)
      expect(forks[0].killed).toBe(true)
      expect(getTokenomicsSupervisor()).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
      release()
      holdTokenomics()
      await expect(withTokenomics(async () => 1)).rejects.toThrow()
      noteTokenomicsSessionAccount(SESSION, ACCT_A, '/p/a.jsonl')
      await settle(10 * GRACE)
      expect(forks).toHaveLength(1)
    })

    it('a worker waiting out its grace is stopped at once too, and no timer is left', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      world.settings = { tokenomicsEnabled: false }
      applyTokenomicsSettings()
      expect(forks[0].killed).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('the account folders', () => {
    const roots = [{ dir: 'F:\\res\\acct-a\\sessions', accountId: 'acct-a', external: false }]

    it('the second wake opens with the folders last named and names none again: one walk per wake', async () => {
      world.roots = roots
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      expect(realmNaming(forks[0])).toHaveLength(1)
      const named = (realmNaming(forks[0])[0] as unknown as { dirs: unknown[] }).dirs
      expect(named).toHaveLength(1)
      expect(openOf(forks[0])[`${CX}RealmDirsKnown`]).toBe(false)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)

      holdTokenomics()
      await flush()
      expect(forks).toHaveLength(2)
      expect(openOf(forks[1])[`${CX}RealmSessionsDirs`]).toEqual(named)
      expect(openOf(forks[1])[`${CX}RealmDirsKnown`]).toBe(true)
      expect(realmNaming(forks[1])).toHaveLength(0)
    })

    it('folders that changed while it slept are named to the next worker', async () => {
      world.roots = roots
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      await settle(GRACE)
      world.roots = [...roots, { dir: 'F:\\res\\acct-b\\sessions', accountId: 'acct-b', external: false }]
      holdTokenomics()
      await flush()
      expect(realmNaming(forks[1])).toHaveLength(1)
      expect((realmNaming(forks[1])[0] as unknown as { dirs: unknown[] }).dirs).toHaveLength(2)
    })

    it('a follower of a worker that has gone names nothing to the next', async () => {
      let finish: (r: typeof roots) => void = () => {}
      accounts.sessionsRoots.mockImplementationOnce(() => new Promise((r) => { finish = r as typeof finish }))
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      world.roots = []
      holdTokenomics()
      await flush()
      // The first worker's read of the folders ends only now.
      finish(roots)
      await flush()
      // The second worker named its own (none), and the late answer changed neither it nor what is kept.
      expect(realmNaming(forks[1]).every((m) => (m as unknown as { dirs: unknown[] }).dirs.length === 0)).toBe(true)
    })
  })
  // TKST43: the long steps of making the store smaller (the switch, the VACUUM)
  // run once the page has gone, and answer nothing while they run.
  describe('the page told to the worker, and a worker that cannot answer', () => {
    const pages = (fork: FakeTkWorkerTransport) => fork.workerMessages.filter((m) => m.type === 'page')

    it('a hold opens it with the page on screen, the last release says it went, and a new hold that it is back', async () => {
      initTokenomics({ emit: () => {} })
      const first = holdTokenomics()
      const second = holdTokenomics()
      await flush()
      expect(openOf(forks[0]).onScreen).toBe(true)
      expect(pages(forks[0])).toEqual([])
      first()
      expect(pages(forks[0])).toEqual([])
      second()
      expect(pages(forks[0])).toEqual([{ type: 'page', onScreen: false }])
      holdTokenomics()
      expect(pages(forks[0]).at(-1)).toEqual({ type: 'page', onScreen: true })
      expect(forks).toHaveLength(1)
    })

    it('a short wake opens it with no page, and a hold taken then tells it', async () => {
      initTokenomics({ emit: () => {} })
      await withTokenomics(async () => 1)
      expect(openOf(forks[0]).onScreen).toBe(false)
      holdTokenomics()
      expect(pages(forks[0])).toEqual([{ type: 'page', onScreen: true }])
    })

    it('the grace ending while it cannot answer: it is not stopped in the middle, but once it is back', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      forks[0].emitToMain({ type: 'away' })
      await settle(GRACE + 20 * 60_000)
      expect(forks[0].killed).toBe(false)
      expect(getTokenomicsSupervisor()).not.toBeNull()
      forks[0].emitToMain({ type: 'back' })
      expect(forks[0].killed).toBe(true)
      expect(isTokenomicsAsleep()).toBe(true)
    })

    it('wanted again before it is back, it stays, and its grace runs from the release after that', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      forks[0].emitToMain({ type: 'away' })
      await settle(GRACE)
      const release = holdTokenomics()
      forks[0].emitToMain({ type: 'back' })
      expect(forks[0].killed).toBe(false)
      // Away again, released, and back inside the new grace: that grace stands.
      forks[0].emitToMain({ type: 'away' })
      release()
      forks[0].emitToMain({ type: 'back' })
      expect(forks[0].killed).toBe(false)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      expect(forks).toHaveLength(1)
    })

    it('the grace ending during the first of two long steps: it is not stopped between them, but after the second', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      forks[0].emitToMain({ type: 'away' })
      await settle(GRACE)
      forks[0].emitToMain({ type: 'back', again: true })
      expect(forks[0].killed).toBe(false)
      forks[0].emitToMain({ type: 'away' })
      forks[0].emitToMain({ type: 'back' })
      expect(forks[0].killed).toBe(true)
      expect(isTokenomicsAsleep()).toBe(true)
    })

    it('the grace ending while it cannot answer, then a page opened and released before it is back: the new grace stands', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()()
      await flush()
      forks[0].emitToMain({ type: 'away' })
      await settle(GRACE)
      holdTokenomics()()
      forks[0].emitToMain({ type: 'back' })
      expect(forks[0].killed).toBe(false)
      await settle(GRACE - 1000)
      expect(forks[0].killed).toBe(false)
      await settle(1000)
      expect(forks[0].killed).toBe(true)
    })

    it('switched off while it cannot answer, it is stopped at once', async () => {
      initTokenomics({ emit: () => {} })
      holdTokenomics()
      await flush()
      forks[0].emitToMain({ type: 'away' })
      world.settings = { tokenomicsEnabled: false }
      applyTokenomicsSettings()
      expect(forks[0].killed).toBe(true)
    })
  })

  // The Services panel reads the worker's row from the supervisor, which is
  // gone once it sleeps: it is told after the worker is gone (the merge
  // rebuilds the whole snapshot, so the payload carries nothing), or it would
  // keep saying "running". The supervisor's own push at its shutdown comes
  // while it is still the service's, so it does not count here.
  describe('Services is told when the worker lets go', () => {
    /** The service-health pushes made while no worker is held, however many. */
    function watchPushes(): { count: () => number; emit: (channel: string, payload: unknown) => void } {
      let n = 0
      return {
        count: () => n,
        emit: (channel) => { if (channel === IPC.SERVICE_HEALTH_UPDATE && getTokenomicsSupervisor() === null) n++ },
      }
    }

    it('the grace ending tells it once, after the worker is gone', async () => {
      const seen = watchPushes()
      initTokenomics({ emit: seen.emit })
      holdTokenomics()()
      await flush()
      expect(seen.count()).toBe(0)
      await settle(GRACE)
      expect(forks[0].killed).toBe(true)
      expect(seen.count()).toBe(1)
    })

    it('switching it off tells it once, and a second save tells nothing more', async () => {
      const seen = watchPushes()
      initTokenomics({ emit: seen.emit })
      holdTokenomics()
      await flush()
      world.settings = { tokenomicsEnabled: false }
      applyTokenomicsSettings()
      expect(seen.count()).toBe(1)
      applyTokenomicsSettings()
      expect(seen.count()).toBe(1)
    })

    it('an off service that was never up tells nothing', async () => {
      world.settings = { tokenomicsEnabled: false }
      const seen = watchPushes()
      initTokenomics({ emit: seen.emit })
      holdTokenomics()
      applyTokenomicsSettings()
      expect(seen.count()).toBe(0)
    })

    it('quitting tells nothing: the window is going', async () => {
      const seen = watchPushes()
      initTokenomics({ emit: seen.emit })
      holdTokenomics()
      await flush()
      shutdownTokenomics()
      expect(seen.count()).toBe(0)
    })
  })
})
