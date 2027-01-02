// The account keys and the daily series go by the assistants the app has, whatever they are: a third id beside the
// two is keyed and split as they are, and an id the app does not have counts in the totals and nowhere else.
import { describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ ids: ['claude', 'codex', 'kite'] }))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  return { ...real, PROVIDER_IDS: h.ids, isProviderId: (v: unknown) => h.ids.includes(v as string) }
})

import { tkAccountKey, tkAccountKeyOk, tkExcludedAccounts } from '../../../src/main/tokenomics/tk-types'
import { tkDailySeriesOf } from '../../../src/main/tokenomics/tk-summary'

describe('usage of any assistant the app has', () => {
  // Mutation: the account key's pattern as the two names -> the third assistant's key is refused.
  it('has account keys, and an assistant the app does not have has none', () => {
    expect(tkAccountKey('kite', 'acct-k')).toBe('kite:acct-k')
    expect(tkAccountKeyOk('kite:acct-k')).toBe(true)
    expect(tkAccountKeyOk('gone:acct-g')).toBe(false)
    expect(tkAccountKeyOk('kite:bad id')).toBe(false)
    expect(tkAccountKeyOk(':acct-k')).toBe(false)
    expect(tkAccountKeyOk('kite')).toBe(false)
    expect(tkExcludedAccounts(['kite:acct-k', 'gone:acct-g', 'claude:acct-c'])).toEqual(['kite:acct-k', 'claude:acct-c'])
  })

  // Mutation: the day's split as a fixed pair -> the third assistant has no figure of its own.
  it('splits a day by each of them, and counts an unknown one in the day alone', () => {
    const row = (provider: string, costUsd: number, inTok: number) => ({ day: '2026-06-01', provider, costUsd, inTok })
    const [day] = tkDailySeriesOf([row('claude', 5, 10), row('gone', 2, 4), row('kite', 1, 3)])
    expect(day.costUsd).toBe(8)
    expect(day.tokens.total).toBe(17)
    expect(Object.keys(day.byProvider)).toEqual(['claude', 'codex', 'kite'])
    expect(day.byProvider).toEqual({ claude: 5, codex: 0, kite: 1 })
    expect(day.tokensByProvider).toEqual({ claude: 10, codex: 0, kite: 3 })
  })
})
