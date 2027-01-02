/**
 * Kite, the made-up third assistant (tests/fixtures/third-harness), with usage files of its own. Listed beside the two
 * in the figures parts, it goes through the real service, supervisor, worker and database, and the page: the folder of
 * its account and this computer's own are read, each turn is counted to whose folder it is in, priced by its package's
 * price list and summed apart, and the page names it as its package does. A turn added to its account's file after
 * the first pass is read by the 5 s check, as that account's.
 *
 * Runs on the real database; the worker runs in this process, over real files in the test's own folders, with a
 * watcher that reports nothing.
 */
import { describe, it, expect, vi, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

const h = vi.hoisted(() => ({
  ids: ['claude', 'codex', 'kite'],
  root: '',
  asked: [] as string[],
}))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  return { ...real, PROVIDER_IDS: h.ids, isProviderId: (v: unknown) => h.ids.includes(v as string) }
})
vi.mock('../../../src/main/providers/compose-figures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/providers/compose-figures')>()
  const { KITE_FIGURES } = await import('../../fixtures/third-harness/figures')
  const parts = [...real.FIGURES_PARTS, KITE_FIGURES]
  return { ...real, FIGURES_PARTS: parts, figuresOf: (id: string) => parts.find((p) => p.id === id), figuresOfFormat: (f: string) => parts.find((p) => p.copyFormat === f) }
})
vi.mock('../../../src/main/tokenomics/fork-tokenomics-worker', async () => {
  const { FakeTkWorkerTransport } = await import('../../../src/main/tokenomics/tk-worker-transport')
  const { createTokenomicsWorker } = await import('../../../src/main/tokenomics/tokenomics-worker')
  const real = await import('node:fs')
  const quiet = { ...real, watch: () => ({ close: () => {}, on: () => {} }) }
  return {
    appProcessMetrics: () => [],
    forkTokenomicsWorker: () => {
      const transport = new FakeTkWorkerTransport()
      const worker = createTokenomicsWorker(transport.asWorkerSide(), { fs: quiet as never, watchDebounceMs: 1 })
      return { transport, kill: () => worker.stop(), onExit: () => {} }
    },
  }
})
vi.mock('../../../src/main/tokenomics/tk-pricing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/tokenomics/tk-pricing')>()),
  fetchModelPricing: async () => {},
}))
vi.mock('../../../src/main/model-registry-service', () => ({ onRegistryReload: () => () => {} }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => path.join(h.root, 'data'), getResourcesDirectory: () => path.join(h.root, 'resources') }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => [], readConfigChecked: () => ({ outcome: 'absent', value: null }) }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({
    sessionsRoots: async (id: string) => {
      h.asked.push(id)
      return id === 'kite' ? [{ dir: path.join(h.root, 'kite-account'), accountId: 'acct-k1', external: false }] : []
    },
    subscribe: () => () => {},
  }),
}))

const mainCore = await import('../../../src/main/providers/core')
const windowCore = await import('../../../src/renderer/providers/core')
const { kitePackage } = await import('../../fixtures/third-harness/main')
const { kiteDescriptor } = await import('../../fixtures/third-harness/window')
mainCore._resetProviderRegistryForTest()
mainCore.registerProviderPackage(kitePackage)
windowCore._resetRendererProviderRegistryForTest()
windowCore.registerRendererProvider(kiteDescriptor)
const labels = await import('../../../src/renderer/components/tokenomics/tk-labels')
const tk = await import('../../../src/main/tokenomics/tokenomics-service')

const turn = (flight: string, n: number, input: number): string =>
  JSON.stringify({ flight, turn: n, at: `2027-01-01T10:0${n}:00Z`, model: 'kite-small', cwd: 'C:\\demo\\alpha', used: { in: input, out: 0, held: 0 } }) + '\n'

afterAll(() => {
  tk.shutdownTokenomics()
  mainCore._resetProviderRegistryForTest()
  windowCore._resetRendererProviderRegistryForTest()
  if (h.root) fs.rmSync(h.root, { recursive: true, force: true })
})

describe('a third assistant\'s usage', () => {
  // Mutation: a line file's turns left without its folder's account, the service following one assistant's account
  // folders only, the sums as a fixed pair, or the 5 s check reading what grew by a transcript folder's part, each
  // turns this red.
  it('is read from its folders, counted to its accounts, priced, summed apart and shown by its name', async () => {
    h.root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kite-figures-')))
    const put = (file: string, text: string): void => {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text)
    }
    fs.mkdirSync(path.join(h.root, 'data'))
    // This computer's own sign-in, under the (test's) home folder; and one account's folder.
    put(path.join(os.homedir(), '.kite', 'flights', 'flight-own.log'), turn('own', 1, 1_000_000))
    put(path.join(h.root, 'kite-account', 'flight-a.log'), turn('a', 1, 2_000_000) + 'not a turn\n' + turn('a', 2, 500_000))
    put(path.join(h.root, 'kite-account', 'notes.log'), turn('x', 1, 9))

    // The 5 s check is driven by hand.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    tk.initTokenomics({ emit: () => {} })
    const release = tk.holdTokenomics()
    const ask = async (kind: string, args: Record<string, unknown> = {}): Promise<any> => {
      return tk.withTokenomics((sup) => sup.query(kind, args))
    }
    let summary: any
    await vi.waitFor(async () => {
      summary = (await ask('summary'))[0]
      expect(summary.kpis.lifeToDateTokens.total).toBe(3_500_000)
    }, { timeout: 10_000, interval: 10 })
    const accounts = (await ask('accounts'))[0]

    expect(h.asked).toContain('kite')
    expect(accounts).toEqual([{ provider: 'kite', accountKey: 'kite:acct-k1' }, { provider: 'kite', accountKey: 'kite:external' }])
    // Its package's price: one dollar a million tokens read.
    expect(summary.kpis.lifeToDateCostUsd).toBeCloseTo(3.5, 6)
    expect(summary.kpisByProvider.kite.lifeToDateCostUsd).toBeCloseTo(3.5, 6)
    expect(summary.kpisByProvider.claude.lifeToDateCostUsd).toBe(0)
    expect(summary.dailySeries.map((d: any) => [d.day, d.byProvider.kite, d.tokensByProvider.kite])).toEqual([[expect.any(String), expect.closeTo(3.5, 6), 3_500_000]])
    expect(summary.unpriced).toEqual([])

    fs.appendFileSync(path.join(h.root, 'kite-account', 'flight-a.log'), turn('a', 3, 700_000))
    let grown: any
    await vi.waitFor(async () => {
      vi.advanceTimersByTime(5000)
      grown = (await ask('summary', { provider: 'kite', accountKey: 'kite:acct-k1' }))[0]
      expect(grown.kpis.lifeToDateTokens.total).toBe(3_200_000)
    }, { timeout: 10_000, interval: 10 })
    expect(grown.kpis.lifeToDateCostUsd).toBeCloseTo(3.2, 6)
    release()
    vi.useRealTimers()

    expect(labels.tkProvidersWithData(accounts)).toEqual(['kite'])
    expect(labels.tkProviderLabel('kite')).toBe(kiteDescriptor.pageName ?? kiteDescriptor.displayName)
    expect(labels.tkProviderColor('kite')).toBe(`var(--color-${kiteDescriptor.accentToken})`)
    expect(labels.tkAccountGroups(accounts, null)).toEqual([{
      provider: 'kite', label: labels.tkProviderLabel('kite'),
      options: [
        { value: 'kite|kite:acct-k1', provider: 'kite', accountKey: 'kite:acct-k1', label: labels.TK_REMOVED_ACCOUNT },
        { value: 'kite|kite:external', provider: 'kite', accountKey: 'kite:external', label: labels.TK_THIS_COMPUTER },
      ],
    }])
  }, 30_000)
})
