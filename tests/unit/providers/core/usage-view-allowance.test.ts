// @vitest-environment node
//
// HDEF39 PR 2 (the harness definition's weeklyUsage item; the PR 1 fragment's
// note): an account's usage VIEW carries the kind of allowance its package's
// reading gave (`budget` and its budget), so the window can tell a money
// budget from windows and draw nothing for a kind it does not know. A reading
// with no kind (every reading today) gives a view with none, and a reading is
// never given a kind the package did not give.
//
// PURE: the accounts service on the WP1 harness's store, with the second
// harness's usage port replaced by a stand-in that answers what a test says.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import * as wp1 from '../../../wp1/accounts-harness'
import { PROVIDER_IDS, DEFAULT_PROVIDER_ID } from '../../../../src/shared/providers'
import { AccountsService } from '../../../../src/main/providers/core'
import type { ProviderPackage, UsageReading } from '../../../../src/main/providers/core'
import type { ProviderAccountUsageView } from '../../../../src/shared/providers'

const { harness, nextHex } = wp1
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const Cap = SECOND.charAt(0).toUpperCase() + SECOND.slice(1)
/** The second harness's account, set up through the harness's own helper (named by its id). */
const addSecondAccount = (wp1 as unknown as Record<string, (h: unknown, name: string) => Promise<string>>)[`add${Cap}Account`]

const BUDGET = { currency: 'USD', used: 12.5, limit: 40, resetsAt: 1_900_000_000_000 }

/** The service of the harness's own store and leases, handed a second harness whose usage answers `reading` as its last-seen one. */
async function viewOf(reading: UsageReading | null): Promise<ProviderAccountUsageView> {
  const h = await harness()
  const a = await addSecondAccount(h, 'Third')
  const standIn: ProviderPackage = {
    ...(h as unknown as Record<string, ProviderPackage>)[SECOND],
    usage: { live: async () => ({ ok: true, reading: null }), lastSeen: async () => ({ ok: true, reading }) },
  }
  const service = new AccountsService({
    store: () => h.store, leases: h.leases, secrets: h.secrets,
    packages: () => [h.claude, standIn],
    preference: () => 'on', experimentalEnabled: () => [], platform: 'win32', randomHex: nextHex,
    reconcileLegacy: async () => {}, beta2ExternalAdoptionForTests: true, log: () => {},
  })
  const r = await service.readAccountUsage({ accountId: a })
  if (!r.ok) throw new Error(`usage: ${r.code}`)
  return r.usage
}

const windows = (over: Partial<UsageReading> = {}): UsageReading => ({
  buckets: [{ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 40, resetsAt: '', severity: 'normal' }],
  readingAt: 5000, planLabel: null, ...over,
})

describe('the usage view carries the reading\'s allowance kind', () => {
  it('a budget reading gives a view with the kind and the budget, whole', async () => {
    const view = await viewOf({ buckets: [], readingAt: 5000, planLabel: null, kind: 'budget', budget: BUDGET })
    expect(view.status).toBe('ok')
    expect(view.kind).toBe('budget')
    expect(view.budget).toEqual(BUDGET)
    expect(view.buckets).toEqual([])
  })

  it('a reading with no kind gives a view with neither key (every reading today)', async () => {
    const view = await viewOf(windows())
    expect(view.status).toBe('ok')
    expect(view.buckets.map((b) => b.percent)).toEqual([40])
    expect(view).not.toHaveProperty('kind')
    expect(view).not.toHaveProperty('budget')
  })

  it('a windows reading that says so keeps its kind, and no budget', async () => {
    const view = await viewOf(windows({ kind: 'windows' }))
    expect(view.kind).toBe('windows')
    expect(view).not.toHaveProperty('budget')
  })

  it('no reading gives no kind', async () => {
    const view = await viewOf(null)
    expect(view).not.toHaveProperty('kind')
    expect(view).not.toHaveProperty('budget')
  })

  it('a budget that is not a plain used-of-allowed (a text for a number) is not carried as one', async () => {
    const bad = { buckets: [], readingAt: 5000, planLabel: null, kind: 'budget', budget: { currency: 'USD', used: 'lots', limit: null } } as unknown as UsageReading
    const view = await viewOf(bad)
    expect(view).not.toHaveProperty('budget')
    expect(view.kind).not.toBe('budget')
  })
})

describe('a kind this build does not know', () => {
  it('is carried by its name alone, never as windows, and never with a budget', async () => {
    const future = { buckets: [], readingAt: 5000, planLabel: null, kind: 'prepaid', budget: BUDGET } as unknown as UsageReading
    const view = await viewOf(future)
    expect(view.kind).toBe('prepaid')
    expect(view).not.toHaveProperty('budget')
  })

  it('a kind that is not a plain lower-case word is carried as none', async () => {
    const bad = { buckets: [], readingAt: 5000, planLabel: null, kind: 'Prepaid; DROP' } as unknown as UsageReading
    const view = await viewOf(bad)
    expect(view).not.toHaveProperty('kind')
  })
})

describe('the shared type and the service say the same thing (the review\'s cast and comment findings)', () => {
  const root = path.resolve(__dirname, '../../../..')
  const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')

  it('an unknown kind is a member of the allowance type, so no double cast puts one in', () => {
    expect(read('src/main/providers/core/accounts-service.ts')).not.toMatch(/as unknown as ProviderUsageAllowance/)
    expect(read('src/shared/providers/accounts-view.ts')).toMatch(/ProviderUnknownUsageKind/)
  })

  it('no comment says the kind is not read yet: the service carries it and the cell guards it', () => {
    // A comment's lines read as one: a phrase may run over the end of a line.
    const prose = (file: string): string => read(file).replace(/\r?\n\s*\*\s*/g, ' ')
    for (const file of ['src/shared/providers/accounts-view.ts', 'src/main/providers/core/package.ts']) {
      expect(prose(file), file).not.toMatch(/does not read (a|the) kind yet/)
      expect(prose(file), file).not.toMatch(/to carry it to the view, and does not yet/)
    }
  })
})
