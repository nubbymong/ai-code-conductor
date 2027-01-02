/**
 * The usage database takes any assistant the app has: a third one beside the two is stored, attributed and summed as
 * they are, by what its package says about its files, and one the app does not have counts in the totals and in no
 * split. Runs on the real database.
 */
import { it, expect, vi } from 'vitest'

const h = vi.hoisted(() => ({ ids: ['claude', 'codex', 'kite'] }))
vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  return { ...real, PROVIDER_IDS: h.ids, isProviderId: (v: unknown) => h.ids.includes(v as string) }
})
// The third assistant's files name no account, as the first one's do.
vi.mock('../../../src/main/providers/compose-figures', async () => {
  const { tkAccountKeyOk } = await import('../../../src/main/tokenomics/tk-types')
  const saysNoAccount = (id: string): boolean => id === 'claude' || id === 'kite'
  return { saysNoAccount, tkSessionAccountKeyOk: (key: unknown) => tkAccountKeyOk(key) && saysNoAccount(String(key).split(':')[0]) }
})

import { accountOfKey, describeBothShapes, openShaped as openTkDb } from './tk-store-shapes'
import { tkStoredSessionId } from '../../../src/main/tokenomics/tk-types'

const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }
const T1 = Date.parse('2026-06-01T10:00:00Z')
const SID = '0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182'
const KITE = 'kite:acct-' + 'a'.repeat(32)
function ev(dedupKey: string, provider: string): any {
  return { dedupKey, sessionId: SID, provider, model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8', ts: T1, cwd: '/w', inTok: 1_000_000, outTok: 0, cacheReadTok: 0, cacheCreateTok: 0, configId: null }
}

/** The account the stored turn with this key carries. */
const accountOf = (db: ReturnType<typeof openTkDb>, key: string): string => (accountOfKey(db, key) as { accountKey: string }).accountKey

describeBothShapes('the usage database takes any assistant', () => {
  // Mutation: a session's account given to a turn whatever its assistant -> the other one's turn takes it.
  it('gives a turn its session account when it is of the turn\'s own assistant', () => {
    const db = openTkDb(':memory:')
    expect(db.setSessionAccount(SID, KITE, 1)).toEqual({ recorded: true, stamped: 0 })
    db.insertEvents([ev('k:1', 'kite'), ev('c:1', 'claude')])
    expect(accountOf(db, 'k:1')).toBe(KITE)
    expect(accountOf(db, 'c:1')).toBe('')
  })

  // Mutation: the stored rows attributed by one assistant's name -> the third one's are left as they were.
  it('attributes what is already stored of the session, and no other assistant\'s', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev('k:1', 'kite'), ev('c:1', 'claude')])
    expect(db.setSessionAccount(SID, KITE, 2)).toEqual({ recorded: true, stamped: 1 })
    expect(accountOf(db, 'k:1')).toBe(KITE)
    expect(accountOf(db, 'c:1')).toBe('')
    expect(db.queryAccounts()).toEqual([{ provider: 'claude', accountKey: '' }, { provider: 'kite', accountKey: KITE }])
    // One whose files say the account is attributed by them, never by a session's record.
    expect(db.setSessionAccount(SID, 'codex:acct-c', 3)).toEqual({ recorded: false, stamped: 0 })
  })

  // Mutation: a session row stamped by a turn read again whatever its assistant -> the row of a session whose files
  // name no account takes one.
  it('stamps a session row from a turn read again only where the files say the account', () => {
    const db = openTkDb(':memory:')
    const machine = 'b'.repeat(32)
    const turns = [{ ...ev('c:9', 'claude'), machine }, { ...ev('x:9', 'codex'), sessionId: 'codex-session' }]
    db.insertEvents(turns)
    db.insertEvents([{ ...turns[0], accountKey: 'claude:acct-c' }, { ...turns[1], accountKey: 'codex:acct-x' }])
    const rowOf = (sessionId: string): unknown => db.raw.prepare('SELECT accountKey FROM tk_sessions WHERE sessionId = ?').get(sessionId)
    expect(rowOf(tkStoredSessionId(SID, machine))).toEqual({ accountKey: '' })
    expect(rowOf('codex-session')).toEqual({ accountKey: 'codex:acct-x' })
    // The turns themselves did take it.
    expect(accountOf(db, 'c:9')).toBe('claude:acct-c')
    expect(accountOf(db, 'x:9')).toBe('codex:acct-x')
  })

  // Mutation: the figures' split as a fixed pair -> no figure for the third assistant.
  it('sums each of them apart, and an unknown one in the totals alone', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev('k:1', 'kite'), { ...ev('g:1', 'gone'), sessionId: 'other' }])
    const s = db.querySummary(PRICING, {}, T1 + 1000)
    expect(s.kpis.lifeToDateCostUsd).toBeCloseTo(10, 6)
    expect(Object.keys(s.kpisByProvider)).toEqual(['claude', 'codex', 'kite'])
    expect(s.kpisByProvider.kite.lifeToDateCostUsd).toBeCloseTo(5, 6)
    expect(s.kpisByProvider.claude.lifeToDateCostUsd).toBe(0)
    expect(s.dailySeries[0].costUsd).toBeCloseTo(10, 6)
    expect(s.dailySeries[0].byProvider).toEqual({ claude: 0, codex: 0, kite: expect.closeTo(5, 6) })
  })
})
