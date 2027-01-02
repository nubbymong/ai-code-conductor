// The folders and account keys the usage service names to its worker, held byte for byte (tests/fixtures/figures-records):
// at the start, and as accounts are added, signed out, made inactive and archived, before the registry is read, when
// it cannot be read, when asking it fails, with no accounts service, and with CODEX_HOME inherited and not.
//
// Host-safe: the real service, the real supervisor and the real accounts service over its in-memory harness; the worker
// is a stand-in that records what it is told. No process, no disk beyond the harness's memory.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as os from 'node:os'
import { expectRecord, neutral } from '../../fixtures/figures-records/record'
import type { Harness, HarnessOpts } from '../../wp1/accounts-harness'

const world = vi.hoisted(() => ({
  sent: [] as Array<Record<string, any>>,
  service: null as null | { sessionsRoots(id: never): Promise<unknown>; subscribe(l: () => void): () => void },
}))
vi.mock('../../../src/main/tokenomics/fork-tokenomics-worker', async () => {
  const { FakeTkWorkerTransport } = await import('../../../src/main/tokenomics/tk-worker-transport')
  return {
    appProcessMetrics: () => [],
    forkTokenomicsWorker: () => {
      const transport = new FakeTkWorkerTransport()
      transport.onWorker((m) => {
        world.sent.push(m as unknown as Record<string, any>)
        if (m.type === 'open') queueMicrotask(() => transport.emitToMain({ type: 'ready', firstIndexComplete: true, eventsTotal: 0 }))
      })
      return { transport, kill: () => {}, onExit: () => {} }
    },
  }
})
vi.mock('../../../src/main/tokenomics/tk-pricing', () => ({ getAllPricing: () => ({}), fetchModelPricing: async () => {} }))
vi.mock('../../../src/main/model-registry-service', () => ({ onRegistryReload: () => () => {} }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => 'C:\\data', getResourcesDirectory: () => 'C:\\res' }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => [], readConfigChecked: () => ({ outcome: 'absent', value: null }) }))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => world.service }))

/** A message the worker gets, by what it says of folders; null for the others. */
function folders(m: Record<string, any>): Record<string, unknown> | null {
  if (m.type === 'open') {
    const home = Object.fromEntries(m.assistants.map((a: { id: string; dir: string }) => [a.id, a.dir]))
    const codex = m.accountFolders.find((f: { id: string }) => f.id === 'codex')
    return { said: 'open', database: m.dbPath, home, accounts: codex?.dirs ?? [], named: !!codex }
  }
  if (m.type === 'set-account-folders') return { said: 'account folders', assistant: m.id, accounts: m.dirs }
  return null
}

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 4)) }

/** Account and realm ids are the registry's own: named by the order they are first seen. */
function named(value: unknown): unknown {
  const ids = new Map<string, string>()
  return JSON.parse(JSON.stringify(value).replace(/[0-9a-f]{16,}/g, (id) => {
    if (!ids.has(id)) ids.set(id, `<id ${ids.size + 1}>`)
    return ids.get(id)!
  }))
}

const record: Record<string, unknown> = {}
const inherited = process.env.CODEX_HOME

beforeEach(() => {
  vi.resetModules()
  world.sent.length = 0
  world.service = null
  delete process.env.CODEX_HOME
})
afterEach(() => { if (inherited === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = inherited })

async function app(o: HarnessOpts | null) {
  const harnessModule = await import('../../wp1/accounts-harness')
  const h: Harness | null = o ? await harnessModule.harness(o) : null
  world.service = h ? (h.service as unknown as typeof world.service) : null
  const tk = await import('../../../src/main/tokenomics/tokenomics-service')
  const said: unknown[] = []
  let seen = 0
  const step = async (what: string): Promise<void> => {
    await settle()
    said.push({ after: what, said: world.sent.slice(seen).map(folders).filter((f) => f !== null) })
    seen = world.sent.length
  }
  const start = async (): Promise<void> => { tk.initTokenomics({ emit: () => {} }); tk.holdTokenomics(); await step('the start') }
  const done = (name: string): void => {
    tk.shutdownTokenomics()
    record[name] = named(neutral(said, [[os.homedir(), '<home>']]))
  }
  return { h: h!, harnessModule, tk, step, start, done }
}

describe('what the usage service names to its worker', () => {
  it('follows the accounts as they come and go', async () => {
    const a = await app({})
    await a.start()
    const one = await a.harnessModule.addCodexAccount(a.h, 'A')
    await a.step('an account is added')
    const two = await a.harnessModule.addCodexAccount(a.h, 'B', 'apiKey')
    await a.step('another is added')
    a.h.signedIn.set(a.harnessModule.EXT_HOME.toLowerCase(), 'chatgpt')
    const own = await a.h.service.adoptExternalDefault({ providerId: 'codex' })
    expect(own.ok).toBe(true)
    await a.step('this computer\'s own sign-in is there')
    expect((await a.h.service.logout({ accountId: one })).ok).toBe(true)
    await a.step('an account is signed out')
    expect((await a.h.service.setLifecycle({ accountId: two, lifecycle: 'inactive' })).ok).toBe(true)
    await a.step('an account is made inactive')
    expect((await a.h.service.setLifecycle({ accountId: two, lifecycle: 'archived' })).ok).toBe(true)
    await a.step('it is archived')
    a.done('accounts come and go')
  })

  it('names nothing before the registry is read', async () => {
    let settled = false
    const a = await app({ registrySettled: () => settled })
    const store = a.h.store
    await a.harnessModule.addCodexAccount(a.h, 'A')
    a.h.useStore(null)
    await a.start()
    a.h.useStore(store)
    settled = true
    await a.harnessModule.addCodexAccount(a.h, 'B')
    await a.step('the registry is read')
    a.done('registry not read yet')
  })

  it('names none when the registry cannot be read', async () => {
    const a = await app({})
    await a.harnessModule.addCodexAccount(a.h, 'A')
    a.h.store.status = () => ({ mode: 'recovery', reason: 'invalid', problems: ['made up'] })
    await a.start()
    a.done('registry cannot be read')
  })

  it('names none when the first look fails, and keeps what it had when a later one does', async () => {
    const a = await app({})
    await a.harnessModule.addCodexAccount(a.h, 'A')
    const real = a.h.service.sessionsRoots.bind(a.h.service)
    let fail = true
    const listeners: Array<() => void> = []
    world.service = {
      sessionsRoots: async (id: never) => { if (fail) throw new Error('registry busy'); return real(id) },
      subscribe: (l: () => void) => { listeners.push(l); return () => {} },
    }
    await a.start()
    fail = false
    listeners.forEach((l) => l())
    await a.step('a later look answers')
    fail = true
    listeners.forEach((l) => l())
    await a.step('and a later one fails')
    a.done('a look that fails')
  })

  it('names none with no accounts service', async () => {
    const a = await app(null)
    await a.start()
    a.done('no accounts service')
  })

  it('with CODEX_HOME inherited', async () => {
    process.env.CODEX_HOME = 'D:\\elsewhere\\codex-home'
    const { memoryFs } = await import('../../wp1/accounts-harness')
    const disk = memoryFs()
    disk.fs.mkdirSecure('D:\\elsewhere\\codex-home')
    const a = await app({ hostEnv: { CODEX_HOME: 'D:\\elsewhere\\codex-home' }, folders: disk })
    a.h.signedIn.set('d:\\elsewhere\\codex-home', 'chatgpt')
    const own = await a.h.service.adoptExternalDefault({ providerId: 'codex' })
    expect(own).toMatchObject({ ok: true })
    await a.start()
    a.done('CODEX_HOME inherited')
  })

  it('and the record of it all', () => {
    expectRecord('folders.json', record)
  })
})
