// A throwaway account's day (owner, 12 Dec 2026): it works all of its day and
// becomes inactive at the midnight that ends it (owner, 25 Dec 2026), through
// the existing inactive state, and stays so until the user makes it active;
// that sticks (the day the expiry was applied is kept), and a later day re-arms
// the rule. Never the primary, never the last active account; a running session
// is left alone; an account already past its day becomes inactive once. A registry account follows the same rule through
// the accounts service, and a refusal is tried again at the next turn.
// Host-safe: every store is the test's own, in memory.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { isAccountActive, localDay, throwawayExpiryDue, type AccountProfile } from '../../../src/shared/account-types'
import {
  applyThrowawayExpiry, expireProfiles, throwawayExpiryTurn, _resetThrowawayExpiryForTest,
  type ThrowawayExpiryDeps, type ThrowawayRegistryAccount,
} from '../../../src/main/throwaway-expiry'

const DAY = '2026-12-10'
/** The day after DAY: the first on which DAY's expiry is due. */
const NEXT = '2026-12-11'
const prof = (id: string, over: Partial<AccountProfile> = {}): AccountProfile => ({ id, name: id, accountEmail: '', createdAt: 0, ...over })
const throwaway = (id: string, until: string, over: Partial<AccountProfile> = {}) => prof(id, { throwaway: true, throwawayUntil: until, ...over })

describe('the rule (shared/account-types.ts throwawayExpiryDue)', () => {
  it('due only once its day is past, never on it or before; only a throwaway with a day', () => {
    expect(throwawayExpiryDue(throwaway('a', DAY), '2026-12-09')).toBe(false)
    expect(throwawayExpiryDue(throwaway('a', DAY), DAY)).toBe(false)
    expect(throwawayExpiryDue(throwaway('a', DAY), NEXT)).toBe(true)
    expect(throwawayExpiryDue(throwaway('a', DAY), '2027-01-03')).toBe(true)
    expect(throwawayExpiryDue(prof('a', { throwawayUntil: DAY }), NEXT)).toBe(false)
    expect(throwawayExpiryDue(prof('a', { throwaway: true }), NEXT)).toBe(false)
  })

  it('applied since its day: not due again; a later day re-arms it once past', () => {
    expect(throwawayExpiryDue(throwaway('a', DAY, { throwawayExpiredOn: NEXT }), '2026-12-12')).toBe(false)
    expect(throwawayExpiryDue(throwaway('a', '2026-12-20', { throwawayExpiredOn: NEXT }), '2026-12-20')).toBe(false)
    expect(throwawayExpiryDue(throwaway('a', '2026-12-20', { throwawayExpiredOn: NEXT }), '2026-12-21')).toBe(true)
  })

  // An older version applied the expiry as the day began, and kept the day itself: it does not count as applied.
  it('a mark that equals the day itself was applied too early and counts as not applied', () => {
    expect(throwawayExpiryDue(throwaway('a', DAY, { throwawayExpiredOn: DAY }), DAY)).toBe(false)
    expect(throwawayExpiryDue(throwaway('a', DAY, { throwawayExpiredOn: DAY }), NEXT)).toBe(true)
  })
})

/** profiles.json in memory, edited as updateProfilesStrict edits it: copies,
 *  one write per edit that changed something. */
function profileStore(list: AccountProfile[] | null) {
  const s = { list, writes: 0 }
  const editProfiles = (edit: (p: AccountProfile[]) => boolean): boolean => {
    if (!s.list) return false
    const copies = s.list.map((p) => ({ ...p }))
    if (edit(copies)) { s.list = copies; s.writes++ }
    return true
  }
  return { s, editProfiles }
}

describe('an app profile', () => {
  it('on its day nothing happens; after it, inactive with the day it was applied, in one write; nothing else of it changes', async () => {
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', DAY)])
    expect(await applyThrowawayExpiry({ today: () => DAY, editProfiles })).toEqual({ expired: [], refused: [], waiting: false })
    expect(s.writes).toBe(0)
    const pass = await applyThrowawayExpiry({ today: () => NEXT, editProfiles })
    expect(pass).toEqual({ expired: ['spare'], refused: [], waiting: false })
    expect(s.writes).toBe(1)
    expect(s.list![1]).toEqual({ ...throwaway('spare', DAY), active: false, throwawayExpiredOn: NEXT })
  })

  it('made inactive, it is inactive by the one rule every pick and start reads: a start on it gets the existing refusal', async () => {
    vi.doMock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
    const { inactiveAccountRefusal } = await import('../../../src/main/account-profiles')
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', DAY, { name: 'Spare' })])
    expect(inactiveAccountRefusal('spare', () => s.list!)).toBeNull()
    await applyThrowawayExpiry({ today: () => NEXT, editProfiles })
    expect(isAccountActive(s.list![1])).toBe(false)
    expect(inactiveAccountRefusal('spare', () => s.list!)).toContain('"Spare"')
  })

  it('never the primary, never the last active account', () => {
    expect(expireProfiles([throwaway('main', DAY, { isPrimary: true }), prof('other')], NEXT)).toEqual([])
    const lone = [throwaway('a', DAY), prof('b', { active: false })]
    expect(expireProfiles(lone, NEXT)).toEqual([])
    expect(lone[0].active).toBeUndefined()
    // Two due, no primary: the second stays, the last active.
    expect(expireProfiles([throwaway('a', DAY), throwaway('b', DAY)], NEXT)).toEqual(['a'])
  })

  it('an account already past its day becomes inactive once, at the first start; made active again, it stays active', async () => {
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', '2026-11-01')])
    expect((await applyThrowawayExpiry({ today: () => DAY, editProfiles })).expired).toEqual(['spare'])
    // The user makes it active (the handler writes active, keeping the rest).
    s.list![1] = { ...s.list![1], active: true }
    expect((await applyThrowawayExpiry({ today: () => DAY, editProfiles })).expired).toEqual([])
    expect((await applyThrowawayExpiry({ today: () => '2026-12-11', editProfiles })).expired).toEqual([])
    // A restart: the turn's own state starts afresh and the saved list is read again.
    _resetThrowawayExpiryForTest()
    await throwawayExpiryTurn({ today: () => '2026-12-11', editProfiles })
    expect(s.list![1].active).toBe(true)
    expect(s.writes).toBe(1)
  })

  it('already inactive: its day applied is kept, and no line says it was made inactive', async () => {
    const lines: string[] = []
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', DAY, { active: false })])
    expect((await applyThrowawayExpiry({ today: () => NEXT, editProfiles, log: (m) => lines.push(m) })).expired).toEqual(['spare'])
    expect(s.list![1]).toMatchObject({ active: false, throwawayExpiredOn: NEXT })
    expect(lines.join('\n')).not.toContain('made inactive')
  })

  // #910: clearing the mark brings back only an account its day made inactive.
  it('inactive before its day: the user made it so, and its record says it; inactive from an earlier day: it does not', () => {
    const list = [prof('main', { isPrimary: true }), throwaway('parked', DAY, { active: false }), throwaway('expired', DAY, { active: false, throwawayExpiredOn: '2026-12-02' }), throwaway('spare', DAY)]
    expect(expireProfiles(list, NEXT)).toEqual(['parked', 'expired', 'spare'])
    expect(list.map((p) => p.inactiveByHand)).toEqual([undefined, true, undefined, undefined])
  })

  it('an expiry that takes an active account leaves no mark of the user\'s on it', () => {
    const list = [prof('main', { isPrimary: true }), throwaway('spare', DAY, { active: true, inactiveByHand: true })]
    expect(expireProfiles(list, NEXT)).toEqual(['spare'])
    expect(list[1]).toEqual(throwaway('spare', DAY, { active: false, throwawayExpiredOn: NEXT }))
  })

  it('made inactive as its day began by an older version and made active again: inactive once more after it', async () => {
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', DAY, { active: true, throwawayExpiredOn: DAY })])
    expect((await applyThrowawayExpiry({ today: () => NEXT, editProfiles })).expired).toEqual(['spare'])
    s.list![1] = { ...s.list![1], active: true }
    expect((await applyThrowawayExpiry({ today: () => '2026-12-12', editProfiles })).expired).toEqual([])
    expect(s.list![1].active).toBe(true)
  })

  it.each([
    ['a month end', new Date(2026, 10, 30, 23, 59), new Date(2026, 11, 1, 0, 1)],
    ['a year end', new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1)],
  ])('by this computer\'s own clock over %s: nothing on its day, inactive at the first turn after midnight', async (_name, last, first) => {
    _resetThrowawayExpiryForTest()
    const { s, editProfiles } = profileStore([prof('main', { isPrimary: true }), throwaway('spare', localDay(last.getTime()))])
    let now = last.getTime()
    const deps: ThrowawayExpiryDeps = { today: () => localDay(now), editProfiles }
    await throwawayExpiryTurn(deps)
    expect(isAccountActive(s.list![1])).toBe(true)
    now = first.getTime()
    await throwawayExpiryTurn(deps)
    expect(isAccountActive(s.list![1])).toBe(false)
    expect(s.list![1].throwawayExpiredOn).toBe(localDay(now))
  })

  it('a list that cannot be read changes nothing, and the next turn looks again', async () => {
    const pass = await applyThrowawayExpiry({ today: () => DAY, editProfiles: () => false })
    expect(pass).toEqual({ expired: [], refused: [], waiting: true })
  })
})

describe('a registry account', () => {
  const acct = (id: string, over: Partial<ThrowawayRegistryAccount> = {}): ThrowawayRegistryAccount => ({ id, providerId: 'p1', lifecycle: 'active', ...over })
  function registry(accounts: ThrowawayRegistryAccount[], refuse: Set<string> = new Set()) {
    const calls: string[] = []
    const marks: Array<[string, string]> = []
    const deps: ThrowawayExpiryDeps = {
      today: () => NEXT,
      editProfiles: () => true,
      registryAccounts: () => accounts,
      setRegistryInactive: async (id) => { calls.push(id); if (refuse.has(id)) return false; const a = accounts.find((x) => x.id === id)!; a.lifecycle = 'inactive'; return true },
      markRegistry: (id, day) => { marks.push([id, day]); const a = accounts.find((x) => x.id === id)!; a.throwawayExpiredOn = day; return true },
    }
    return { deps, calls, marks }
  }
  /** A registry that answers copies, so a reading taken earlier stays as it was. */
  function live(start: ThrowawayRegistryAccount[], onInactive: (id: string, now: ThrowawayRegistryAccount[]) => void = () => {}) {
    const s = { accounts: start }
    const calls: string[] = []
    const marks: Array<[string, boolean | undefined]> = []
    const writes = { fail: 0 }
    const deps: ThrowawayExpiryDeps = {
      today: () => NEXT,
      editProfiles: () => true,
      registryAccounts: () => s.accounts.map((a) => ({ ...a })),
      setRegistryInactive: async (id) => { calls.push(id); s.accounts.find((x) => x.id === id)!.lifecycle = 'inactive'; onInactive(id, s.accounts); return true },
      markRegistry: (id, day, byHand) => {
        marks.push([id, byHand])
        if (writes.fail > 0) { writes.fail--; return false }
        s.accounts.find((x) => x.id === id)!.throwawayExpiredOn = day
        return true
      },
    }
    return { s, deps, calls, marks, writes }
  }
  const due = { throwaway: true, throwawayUntil: DAY }

  it.each([
    ['its day has moved on', (now: ThrowawayRegistryAccount[]) => { now[1].throwawayUntil = '2026-12-30' }],
    ['it is no longer a throwaway', (now: ThrowawayRegistryAccount[]) => { delete now[1].throwawayUntil; delete now[1].throwaway }],
    ['it is gone', (now: ThrowawayRegistryAccount[]) => { now.splice(1, 1) }],
  ])('each account is read afresh before it is acted on: %s', async (_what, change) => {
    _resetThrowawayExpiryForTest()
    const t = live([acct('acct-a', due), acct('acct-b', due), acct('acct-c')], (id, now) => { if (id === 'acct-a') change(now) })
    expect(await applyThrowawayExpiry(t.deps)).toEqual({ expired: ['acct-a'], refused: [], waiting: false })
    expect(t.calls).toEqual(['acct-a'])
    expect(t.marks.map((m) => m[0])).toEqual(['acct-a'])
  })

  it('never the last active of its provider, as the accounts stand by then', async () => {
    _resetThrowawayExpiryForTest()
    const t = live([acct('acct-a', due), acct('acct-b', due)])
    expect((await applyThrowawayExpiry(t.deps)).expired).toEqual(['acct-a'])
    expect(t.calls).toEqual(['acct-a'])
  })

  it('says whose act the inactive state was: the expiry\'s, the user\'s, or as it was', async () => {
    _resetThrowawayExpiryForTest()
    const t = live([
      acct('acct-a', due),
      acct('acct-parked', { ...due, lifecycle: 'inactive' }),
      acct('acct-rearmed', { ...due, lifecycle: 'inactive', throwawayExpiredOn: '2026-12-02' }),
      acct('acct-z'),
    ])
    await applyThrowawayExpiry(t.deps)
    expect(t.marks).toEqual([['acct-a', false], ['acct-parked', true], ['acct-rearmed', undefined]])
  })

  it('an account the pass made inactive is never the user\'s own when the write of its day failed', async () => {
    _resetThrowawayExpiryForTest()
    const t = live([acct('acct-a', due), acct('acct-b')])
    t.writes.fail = 1
    await throwawayExpiryTurn(t.deps)
    await throwawayExpiryTurn(t.deps)
    expect(t.calls).toEqual(['acct-a'])
    expect(t.marks).toEqual([['acct-a', false], ['acct-a', false]])
    // Once its day is written, a later day of an account the user has since made inactive is theirs again.
    const a = t.s.accounts[0]
    a.throwawayExpiredOn = undefined
    await applyThrowawayExpiry(t.deps)
    expect(t.marks.at(-1)).toEqual(['acct-a', true])
  })

  it('one the user has put away by hand since the pass took it keeps its mark', async () => {
    _resetThrowawayExpiryForTest()
    const t = live([acct('acct-a', due), acct('acct-b')])
    t.writes.fail = 1
    await applyThrowawayExpiry(t.deps)
    // Made active and put away again by the user, the day still not written.
    t.s.accounts[0].inactiveByHand = true
    await applyThrowawayExpiry(t.deps)
    expect(t.marks).toEqual([['acct-a', false], ['acct-a', true]])
  })

  it.each([
    [
      'seen active',
      (now: ThrowawayRegistryAccount[]) => { now[0].lifecycle = 'active'; now[1].lifecycle = 'inactive' },
      (now: ThrowawayRegistryAccount[]) => { now[0].lifecycle = 'inactive'; now[1].lifecycle = 'active' },
    ],
    [
      'no longer due',
      (now: ThrowawayRegistryAccount[]) => { now[0].throwawayUntil = '2026-12-30' },
      (now: ThrowawayRegistryAccount[]) => { now[0].throwawayUntil = DAY },
    ],
  ])('one the pass took is no longer its own once it is %s', async (_what, away, back) => {
    _resetThrowawayExpiryForTest()
    const t = live([acct('acct-a', due), acct('acct-b')])
    t.writes.fail = 1
    await applyThrowawayExpiry(t.deps)
    away(t.s.accounts)
    await applyThrowawayExpiry(t.deps)
    back(t.s.accounts)
    await applyThrowawayExpiry(t.deps)
    expect(t.calls).toEqual(['acct-a'])
    expect(t.marks).toEqual([['acct-a', false], ['acct-a', true]])
  })

  it('through the service, then its day kept; never the last active of its provider; a mirrored, archived or not-due one is left alone', async () => {
    const accounts = [
      acct('acct-a', { throwaway: true, throwawayUntil: DAY }),
      acct('acct-b'),
      acct('acct-solo', { providerId: 'p2', throwaway: true, throwawayUntil: DAY }),
      acct('acct-mirror', { legacyLinked: true, throwaway: true, throwawayUntil: DAY }),
      acct('acct-old', { lifecycle: 'archived', throwaway: true, throwawayUntil: DAY }),
      acct('acct-later', { throwaway: true, throwawayUntil: '2026-12-30' }),
    ]
    const { deps, calls, marks } = registry(accounts)
    expect(await applyThrowawayExpiry(deps)).toEqual({ expired: ['acct-a'], refused: [], waiting: false })
    expect(calls).toEqual(['acct-a'])
    expect(marks).toEqual([['acct-a', NEXT]])
  })

  it('a refusal (in use) is tried again at the next turn, the same day; once done, no more turns that day', async () => {
    _resetThrowawayExpiryForTest()
    const refuse = new Set(['acct-a'])
    const { deps, calls } = registry([acct('acct-a', { throwaway: true, throwawayUntil: DAY }), acct('acct-b')], refuse)
    await throwawayExpiryTurn(deps)
    expect(calls).toEqual(['acct-a'])
    refuse.clear()
    await throwawayExpiryTurn(deps)
    expect(calls).toEqual(['acct-a', 'acct-a'])
    await throwawayExpiryTurn(deps)
    expect(calls).toHaveLength(2)
  })
})

describe('the turns', () => {
  beforeEach(() => _resetThrowawayExpiryForTest())

  it('one pass per day: a turn the same day does nothing; the next day looks again', async () => {
    let today = DAY
    let passes = 0
    const deps: ThrowawayExpiryDeps = { today: () => today, editProfiles: () => { passes++; return true } }
    await throwawayExpiryTurn(deps)
    await throwawayExpiryTurn(deps)
    expect(passes).toBe(1)
    today = '2026-12-11'
    await throwawayExpiryTurn(deps)
    expect(passes).toBe(2)
  })

  it('a registry not ready yet is looked at again at the next turn', async () => {
    let ready = false
    let looked = 0
    const deps: ThrowawayExpiryDeps = { today: () => DAY, editProfiles: () => true, registryAccounts: () => { looked++; return ready ? [] : null } }
    await throwawayExpiryTurn(deps)
    ready = true
    await throwawayExpiryTurn(deps)
    await throwawayExpiryTurn(deps)
    expect(looked).toBe(2)
  })
})
