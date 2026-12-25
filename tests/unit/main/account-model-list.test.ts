// 2.1.3-beta.44: what each account is served is kept with the account, in
// memory: its own list for a program that lists one, read with its usage; else
// the models marked "only where served" that a session on it has run.
import { describe, it, expect, vi } from 'vitest'
import { harness, addCodexAccount, managedHome, claudeSnapshot } from '../../wp1/accounts-harness'
import type { CliScript } from '../../wp1/accounts-harness'

const P1 = 'profile-served-1'
const list = (...ids: string[]) => ({ exitCode: 0, stdout: JSON.stringify({ models: ids.map((slug, i) => ({ slug, display_name: slug, visibility: 'list', priority: i, supported_reasoning_levels: [{ effort: 'low' }] })) }) })

async function setup() {
  const byHome = new Map<string, string[]>()
  const script: CliScript = { 'debug models': (r) => list(...(byHome.get(r.home) ?? ['gpt-test-a'])) }
  const h = await harness({ script, claude: [claudeSnapshot(P1, { isDefault: true })], usageReads: { gapMs: 0, retryFloorMs: 0 } })
  h.service.onAccountModelList('codex', () => {})
  const realm = (id: string) => h.doc().accounts.find((a) => a.id === id)!.authRealmId
  const view = (id: string) => h.service.snapshot().accounts.find((a) => a.id === id)!
  const add = async (name: string, ids: string[]) => {
    const id = await addCodexAccount(h, name)
    byHome.set(managedHome(realm(id)), ids)
    return id
  }
  return { h, add, view }
}
/** Reads until both accounts have a list: a read takes the account asked longest ago. */
async function readLists(h: Awaited<ReturnType<typeof setup>>['h'], n: number) {
  for (let i = 0; i < n; i++) expect(await h.service.readAccountModelList('codex', { waitMs: 5_000 })).toBe(true)
}

describe('what an account is served', () => {
  it('two accounts of one program with two lists: each view carries its own, whole', async () => {
    const { h, add, view } = await setup()
    const a = await add('A', ['gpt-test-a', 'gpt-test-both'])
    const b = await add('B', ['gpt-test-b', 'gpt-test-both'])
    expect(view(a).servedModels).toBeUndefined()
    await readLists(h, 2)
    expect(view(a).servedModels).toEqual({ ids: ['gpt-test-a', 'gpt-test-both'], whole: true })
    expect(view(b).servedModels).toEqual({ ids: ['gpt-test-b', 'gpt-test-both'], whole: true })
    expect(h.service.servedModelsOf(a)).toEqual(view(a).servedModels)
    expect([...h.service.servedModelsOfAny('codex').ids].sort()).toEqual(['gpt-test-a', 'gpt-test-b', 'gpt-test-both'])
    expect(h.service.servedModelsOfAny('codex').whole).toBe(false)
  })

  it('a sign-out takes the account\'s list with it, and so does turning it off', async () => {
    const { h, add, view } = await setup()
    const a = await add('A', ['gpt-test-a'])
    const b = await add('B', ['gpt-test-b'])
    await readLists(h, 2)
    await vi.waitFor(() => expect(h.leases.count(a) + h.leases.count(b)).toBe(0))
    expect((await h.service.logout({ accountId: a })).ok).toBe(true)
    expect(view(a).servedModels).toBeUndefined()
    expect(h.service.servedModelsOf(a)).toBeNull()
    expect(await h.service.setLifecycle({ accountId: b, lifecycle: 'inactive' })).toEqual({ ok: true })
    expect(view(b).servedModels).toBeUndefined()
    expect(h.service.servedModelsOfAny('codex').ids).toEqual([])
  })

  it('a model a session ran is added to the account its profile is, and said to the window once', async () => {
    const { h } = await setup()
    const account = () => h.service.snapshot().accounts.find((a) => a.legacyId === P1)!
    let said = 0
    h.service.subscribe(() => { said++ })
    h.service.noteModelRan(P1, 'marked-model-1')
    h.service.noteModelRan(P1, 'marked-model-1')
    h.service.noteModelRan('profile-not-here', 'marked-model-1')
    expect(account().servedModels).toEqual({ ids: ['marked-model-1'], whole: false })
    expect(said).toBe(1)
  })
})
