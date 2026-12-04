// nubbymong/aicc_planning#445 (the approved mockup v1), regrouped by #510,
// read as used by #507, projected by #509: the Account usage page's grid
// rules, pure. Each card's state from the verdicts the app already has; every
// figure the share USED, a window past its reset reading 0% used; the sort by
// room (the 5h window, else the weekly one for an account with no 5h window),
// the week, name or the soonest reset (#518; ties keep the list's order); the groups In use, Not in use
// and Not usable now; the free account with the most room; the summary's
// counts; the provider filter and the saved choices read back; settle-then-
// sort; and the rate limit countdown's text.
import { describe, it, expect } from 'vitest'
import {
  resolveUsageSort, resolveUsageProviderFilter, filterEntries, filterShows,
  windowUsed, usedNow, usedUpWindow, usageRowState, usageRowInUse, accountViewState, accountViewInUse, usageRowEntry, accountViewEntry,
  sortEntries, bandEntries, bandOf, bandNote, mostRoom, mostRoomDetail, countStates, arrangeCards, roomUsed, countdownText, soonestResetWindow,
  USAGE_SORT_KEYS, USAGE_SORT_LABEL, type UsageGridEntry, type UsageCardState,
} from '../../../src/renderer/utils/accountUsageGrid'
import { USAGE_DETAIL_RENEWING, type AccountUsage, type UsageBucket } from '../../../src/shared/usage-types'
import type { ProviderAccountUsageView, ProviderId } from '../../../src/shared/providers'

const NOW = Date.UTC(2026, 10, 27, 12, 0, 0)
const HOUR = 3_600_000
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString()
const bucket = (key: string, label: string, group: string, percent: number, resetsAt = at(2)): UsageBucket =>
  ({ key, label, group, percent, resetsAt, severity: 'normal' })
const five = (used: number, resetsAt = at(2)) => bucket('session:', '5h', 'session', used, resetsAt)
const week = (used: number, resetsAt = at(48)) => bucket('weekly_all:', 'Weekly', 'weekly', used, resetsAt)
const fable = (used: number) => bucket('weekly:Fable', 'Fable', 'weekly', used, at(48))

const row = (over: Partial<AccountUsage> = {}): AccountUsage => ({
  profileId: 'p1', email: 'a@example.com', name: 'A', isPrimary: false, active: true,
  status: 'ok', buckets: [five(20), week(40)], fetchedAt: NOW - 60_000, ...over,
})
const view = (over: Partial<ProviderAccountUsageView> = {}): ProviderAccountUsageView => ({
  accountId: 'acct-1', providerId: 'codex', status: 'ok', source: 'read', readingAt: NOW - 60_000,
  buckets: [five(20), week(40)], ...over,
})
const rowOpts = (over: { active?: boolean; loading?: boolean } = {}) =>
  ({ active: true, now: NOW, loading: false, ...over })

/** An entry: `h` and `w` are the share USED of 5h and the week (null: not
 *  reported); `nextReset`, when its soonest reset still to come is (ms). */
const e = (name: string, state: UsageCardState, h: number | null, w: number | null, opts: { providerId?: ProviderId; backAt?: string | null; inUse?: boolean; nextReset?: number | null } = {}): UsageGridEntry =>
  ({ key: `${opts.providerId ?? 'claude'}:${name}`, providerId: opts.providerId ?? 'claude', name, state, inUse: opts.inUse ?? state === 'in-use', fiveHourUsed: h, weeklyUsed: w, backAt: opts.backAt ?? null, nextReset: opts.nextReset ?? null })
const names = (list: readonly UsageGridEntry[]) => list.map((x) => x.name)

describe('the saved sort and filter, read back', () => {
  it('a sort is one of its four keys, anything else the room default; the labels say no "left"', () => {
    for (const k of ['5h', 'weekly', 'name', 'reset'] as const) expect(resolveUsageSort(k)).toBe(k)
    for (const bad of [undefined, null, '', 'Weekly', 'h', 5, {}, 'Resets soonest', 'resets']) expect(resolveUsageSort(bad), String(bad)).toBe('5h')
    expect(Object.values(USAGE_SORT_LABEL)).toEqual(['Room', 'Weekly', 'Name', 'Resets soonest'])
    expect(USAGE_SORT_KEYS).toEqual(['5h', 'weekly', 'name', 'reset'])
  })

  it('a filter names a provider the page shows, and only when it shows more than one', () => {
    expect(resolveUsageProviderFilter('codex', ['claude', 'codex'])).toBe('codex')
    expect(resolveUsageProviderFilter('all', ['claude', 'codex'])).toBe('all')
    expect(resolveUsageProviderFilter('codex', ['claude'])).toBe('all')
    for (const bad of [undefined, 'gemini', 7, '']) expect(resolveUsageProviderFilter(bad, ['claude', 'codex'])).toBe('all')
  })

  it('a filter keeps one provider\'s entries in their order; All keeps every one', () => {
    const list = [e('a', 'ready', 50, 50), e('w', 'ready', 50, 50, { providerId: 'codex' }), e('b', 'ready', 50, 50)]
    expect(names(filterEntries(list, 'codex'))).toEqual(['w'])
    expect(names(filterEntries(list, 'all'))).toEqual(['a', 'w', 'b'])
    expect(filterShows('claude', 'codex')).toBe(false)
  })
})

describe('the figures: what is USED of each window, projected past a reset (#507, #509)', () => {
  it('5h and the week used, from the account-wide windows; a per-model bucket is not one', () => {
    const list = [five(9), fable(70), week(36)]
    expect(windowUsed(list, 'session', NOW)).toBe(9)
    expect(windowUsed(list, 'weekly', NOW)).toBe(36)
  })

  it('a window whose reset has passed reads 0% used (not "no reading"); a missing one has no figure', () => {
    expect(windowUsed([five(80, at(-1)), week(30)], 'session', NOW)).toBe(0)
    expect(usedNow(five(80, at(-1)), NOW)).toBe(0)
    expect(usedNow(five(80, at(1)), NOW)).toBe(80)
    expect(windowUsed([week(10)], 'session', NOW)).toBeNull()
    expect(windowUsed([five(130)], 'session', NOW)).toBe(100)
  })

  it('a used-up 5h or week is out until its reset; a used-up model bucket, or one past its reset, is not', () => {
    expect(usedUpWindow([five(100), week(10)], NOW)?.key).toBe('session:')
    expect(usedUpWindow([five(10), week(100)], NOW)?.key).toBe('weekly_all:')
    expect(usedUpWindow([week(100)], NOW)?.key).toBe('weekly_all:') // a weekly-only account
    expect(usedUpWindow([five(10), week(10), fable(100)], NOW)).toBeNull()
    expect(usedUpWindow([five(100, at(-1))], NOW)).toBeNull()
  })

  it('room is the 5h window when reported, else the weekly one; the weekly sort always the week', () => {
    expect(roomUsed(e('a', 'ready', 20, 70), 'tightest')).toBe(20)
    expect(roomUsed(e('a', 'ready', null, 70), 'tightest')).toBe(70)
    expect(roomUsed(e('a', 'ready', 20, 70), 'weekly')).toBe(70)
  })
})

describe('a Claude Code card\'s state', () => {
  it('Parked: the profile is inactive, or the reading says so', () => {
    expect(usageRowState(row(), rowOpts({ active: false }))).toBe('parked')
    expect(usageRowState(row({ status: 'inactive' }), rowOpts())).toBe('parked')
    expect(usageRowState(undefined, rowOpts({ active: false, loading: true }))).toBe('parked')
  })

  it('no reading: pending on the first load, else unread', () => {
    expect(usageRowState(undefined, rowOpts({ loading: true }))).toBe('pending')
    expect(usageRowState(undefined, rowOpts())).toBe('unread')
  })

  it('Sign in again is the reading\'s own needs-login verdict', () => {
    expect(usageRowState(row({ status: 'needs-login', buckets: [] }), rowOpts())).toBe('sign-in')
    expect(usageRowState(row({ status: 'needs-login', inSession: true, buckets: [] }), rowOpts())).toBe('sign-in')
  })

  it('Out until a reset, even with an open session (which still counts as in use)', () => {
    const r = row({ buckets: [five(100), week(30)], inSession: true })
    expect(usageRowState(r, rowOpts())).toBe('out')
    expect(usageRowInUse(r, true)).toBe(true)
  })

  it('In use: live from its open session, with or without a figure yet; never when parked', () => {
    expect(usageRowState(row({ inSession: true }), rowOpts())).toBe('in-use')
    expect(usageRowState(row({ status: 'waiting', inSession: true, buckets: [] }), rowOpts())).toBe('in-use')
    expect(usageRowInUse(row({ inSession: true }), false)).toBe(false)
    expect(usageRowInUse(row(), true)).toBe(false)
  })

  it('no Refreshing state: an idle account\'s kept figure is ready, and a renewing detail with none is unread', () => {
    expect(usageRowState(row({ stale: true }), rowOpts())).toBe('ready')
    expect(usageRowState(row({ status: 'error', detail: USAGE_DETAIL_RENEWING, buckets: [] }), rowOpts())).toBe('unread')
  })

  it('Ready with figures; unread with none; Off for a provider switched off', () => {
    expect(usageRowState(row(), rowOpts())).toBe('ready')
    expect(usageRowState(row({ buckets: [] }), rowOpts())).toBe('unread')
    expect(usageRowState(row({ status: 'error', detail: 'no reading yet', buckets: [] }), rowOpts())).toBe('unread')
    expect(usageRowState(row({ status: 'off', buckets: [] }), rowOpts())).toBe('off')
  })

  it('an entry carries the used figures of an ok reading, projected, and whether it is in use', () => {
    const ok = usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(9), week(36)] }), rowOpts())
    expect(ok).toEqual({ key: 'claude:p1', providerId: 'claude', name: 'A', state: 'ready', inUse: false, fiveHourUsed: 9, weeklyUsed: 36, backAt: null, nextReset: Date.parse(at(2)) })
    const projected = usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(95, at(-1)), week(36)], stale: true }), rowOpts())
    expect(projected).toMatchObject({ state: 'ready', fiveHourUsed: 0, weeklyUsed: 36 })
    const out = usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(100, at(3)), week(36)], inSession: true }), rowOpts())
    expect(out).toMatchObject({ state: 'out', inUse: true, backAt: at(3) })
    const weeklyOnly = usageRowEntry('claude', 'p1', 'A', row({ buckets: [week(30)] }), rowOpts())
    expect(weeklyOnly).toMatchObject({ state: 'ready', fiveHourUsed: null, weeklyUsed: 30 })
  })
})

describe('a registry account\'s card state (Codex: its own in-use signal is a live view)', () => {
  const acct = (lifecycle: 'active' | 'inactive' = 'active') => ({ id: 'acct-1', providerId: 'codex' as ProviderId, lifecycle })
  const o = (loading = false) => ({ now: NOW, loading })

  it('every state', () => {
    expect(accountViewState(acct('inactive'), view(), o())).toBe('parked')
    expect(accountViewState(acct(), undefined, o(true))).toBe('pending')
    expect(accountViewState(acct(), view({ status: 'not-signed-in', source: 'last-seen' }), o())).toBe('sign-in')
    expect(accountViewState(acct(), view({ buckets: [five(100), week(20)] }), o())).toBe('out')
    expect(accountViewState(acct(), view({ source: 'live' }), o())).toBe('in-use')
    expect(accountViewState(acct(), view({ source: 'last-seen' }), o())).toBe('ready')
  })

  it('in use is a live view; used up and live is still in use', () => {
    expect(accountViewInUse(acct(), view({ source: 'live' }))).toBe(true)
    expect(accountViewInUse(acct(), view({ source: 'live', buckets: [five(100), week(20)] }))).toBe(true)
    expect(accountViewInUse(acct(), view({ source: 'read' }))).toBe(false)
    expect(accountViewInUse(acct('inactive'), view({ source: 'live' }))).toBe(false)
    const entry = accountViewEntry(acct(), 'Work', view({ source: 'live', buckets: [five(100), week(30)] }), o())
    expect(entry).toMatchObject({ key: 'codex:acct-1', state: 'out', inUse: true, fiveHourUsed: 100, weeklyUsed: 30 })
  })
})

describe('the sort (least used first: most room)', () => {
  it('by room: usable first, then out, to sign in and parked; least 5h used first, then least of the week', () => {
    const list = [
      e('parked', 'parked', null, null),
      e('busy', 'ready', 78, 88),
      e('signin', 'sign-in', null, null),
      e('out', 'out', 100, 70),
      e('light', 'ready', 9, 36),
      e('tieBusyWeek', 'ready', 33, 90),
      e('tieLightWeek', 'in-use', 33, 30),
    ]
    expect(names(sortEntries(list, '5h'))).toEqual(['light', 'tieLightWeek', 'tieBusyWeek', 'busy', 'out', 'signin', 'parked'])
  })

  it('a weekly-only account is measured by its week, never pushed below the others for lacking a 5h window', () => {
    const list = [e('five50', 'ready', 50, 10), e('weeklyOnly20', 'ready', null, 20), e('five10', 'ready', 10, 90)]
    expect(names(sortEntries(list, '5h'))).toEqual(['five10', 'weeklyOnly20', 'five50'])
  })

  it('by the week: least of the week used first, then least 5h', () => {
    const list = [e('a', 'ready', 9, 36), e('b', 'ready', 52, 20), e('c', 'ready', 10, 36), e('weeklyOnly', 'ready', null, 25)]
    expect(names(sortEntries(list, 'weekly'))).toEqual(['b', 'weeklyOnly', 'a', 'c'])
  })

  it('by name: A to Z, ignoring case, numbers in order', () => {
    const list = [e('work 10', 'ready', 1, 1), e('Bravo', 'parked', null, null), e('alpha', 'out', 100, 0), e('Work 2', 'ready', 99, 99)]
    expect(names(sortEntries(list, 'name'))).toEqual(['alpha', 'Bravo', 'Work 2', 'work 10'])
  })

  it('a card with no figure goes after every card with one, in its rank; ties keep the list\'s order', () => {
    expect(names(sortEntries([e('none', 'unread', null, null), e('some', 'ready', 95, 95)], '5h'))).toEqual(['some', 'none'])
    const tied = [e('x', 'ready', 50, 50), e('y', 'ready', 50, 50), e('z', 'ready', 50, 50)]
    expect(names(sortEntries(tied, '5h'))).toEqual(['x', 'y', 'z'])
    expect(names(sortEntries([...tied].reverse(), 'weekly'))).toEqual(['z', 'y', 'x'])
  })
})

// Planning #518, the owner on 4 Dec 2026, once the Resets column counted
// down from now: "Yes then you have a good numeric people can ordeer by if
// they wish". A fourth sort, Resets soonest.
describe('the Resets soonest sort', () => {
  const T = (hours: number) => NOW + hours * HOUR

  it('the soonest reset still to come of the account-wide windows: a used-up one by when it is back; per-model and past windows count for nothing', () => {
    expect(soonestResetWindow([five(20, at(2)), week(40, at(48))], NOW)!.key).toBe('session:')
    expect(soonestResetWindow([five(20, at(50)), week(40, at(48))], NOW)!.key).toBe('weekly_all:')
    // The 5h window past its reset: the week's is the next.
    expect(soonestResetWindow([five(20, at(-1)), week(40, at(48))], NOW)!.key).toBe('weekly_all:')
    // A per-model window resetting sooner is not the account's.
    expect(soonestResetWindow([bucket('weekly:Fable', 'Fable', 'weekly', 95, at(1)), week(40, at(48))], NOW)!.key).toBe('weekly_all:')
    // A used-up window counts by when it is back (its reset).
    expect(soonestResetWindow([five(100, at(3)), week(40, at(48))], NOW)!.key).toBe('session:')
    // A tie goes to the 5h window.
    expect(soonestResetWindow([week(40, at(2)), five(20, at(2))], NOW)!.key).toBe('session:')
    // None ahead, none readable, none at all; at its reset time exactly it has reset.
    expect(soonestResetWindow([five(20, at(-1)), week(40, at(-2))], NOW)).toBeNull()
    expect(soonestResetWindow([five(20, 'not a time'), week(40, '')], NOW)).toBeNull()
    expect(soonestResetWindow([], NOW)).toBeNull()
    expect(soonestResetWindow([five(20, at(0))], NOW)).toBeNull()
  })

  it('an entry carries that time; none for a line that shows no meters (to sign in, parked, nothing read)', () => {
    expect(usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(9, at(2)), week(36, at(48))] }), rowOpts()).nextReset).toBe(T(2))
    expect(usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(100, at(3)), week(36, at(48))] }), rowOpts())).toMatchObject({ state: 'out', nextReset: T(3) })
    expect(usageRowEntry('claude', 'p1', 'A', row({ buckets: [five(9, at(-1)), week(36, at(48))] }), rowOpts()).nextReset).toBe(T(48))
    expect(usageRowEntry('claude', 'p1', 'A', row({ status: 'needs-login' }), rowOpts()).nextReset).toBeNull()
    expect(usageRowEntry('claude', 'p1', 'A', row(), rowOpts({ active: false })).nextReset).toBeNull()
    expect(usageRowEntry('claude', 'p1', 'A', undefined, rowOpts()).nextReset).toBeNull()
    const acct = { id: 'acct-1', providerId: 'codex' as ProviderId, lifecycle: 'active' as const }
    expect(accountViewEntry(acct, 'W', view(), { now: NOW, loading: false }).nextReset).toBe(T(2))
    // A signed-out Codex account keeps its last-seen bars for the room sort, but its line shows none.
    expect(accountViewEntry(acct, 'W', view({ status: 'not-signed-in', source: 'last-seen' }), { now: NOW, loading: false }).nextReset).toBeNull()
  })

  it('earliest first; a used-up line by when it is back; lines with no reset last; ties by name', () => {
    const list = [
      e('later', 'ready', 10, 10, { nextReset: T(4) }),
      e('none', 'unread', null, null),
      e('Back', 'out', 100, 10, { backAt: at(1), nextReset: T(1) }),
      e('soon', 'ready', 90, 90, { nextReset: T(2) }),
      e('Zulu', 'ready', 50, 50, { nextReset: T(3) }),
      e('alpha', 'ready', 50, 50, { nextReset: T(3) }),
      e('parked', 'parked', null, null),
      e('Charlie', 'sign-in', null, null),
    ]
    expect(names(sortEntries(list, 'reset'))).toEqual(['Back', 'soon', 'alpha', 'Zulu', 'later', 'Charlie', 'none', 'parked'])
    // In the groups, the order holds inside each.
    expect(bandEntries(sortEntries(list, 'reset'), 'reset').map((b) => [b.id, names(b.entries)])).toEqual([
      ['free', ['soon', 'alpha', 'Zulu', 'later', 'none']],
      ['not', ['Back', 'Charlie', 'parked']],
    ])
  })

  it('the bold window and the most room keep Room\'s rule; the free group says its order', () => {
    const list = [e('busy', 'ready', 80, 10, { nextReset: T(1) }), e('light', 'ready', 10, 80, { nextReset: T(9) })]
    expect(mostRoom(list, 'reset')!.name).toBe('light')
    expect(mostRoom(list, 'reset')).toBe(mostRoom(list, '5h'))
    expect(mostRoomDetail(list[1], 'reset')).toBe(mostRoomDetail(list[1], '5h'))
    expect(bandNote('free', 'reset')).toBe('free to start on, soonest reset first')
  })

  it('settle, then sort: the settled times place the lines, not a reading that arrived since', () => {
    const settled = [e('a', 'ready', 10, 10, { nextReset: T(5) }), e('b', 'ready', 10, 10, { nextReset: T(1) })]
    const live = [e('a', 'ready', 10, 10, { nextReset: T(0.5) }), e('b', 'ready', 10, 10, { nextReset: T(1) })]
    expect(names(arrangeCards(live, settled, 'reset').bands[0].entries)).toEqual(['b', 'a'])
  })
})

describe('the groups (#510): In use, Not in use, Not usable now', () => {
  it('In use first (the same signal as its badge), Not in use most room first, Not usable now last', () => {
    const list = sortEntries([
      e('freeBusy', 'ready', 80, 50),
      e('live', 'in-use', 40, 40),
      e('freeLight', 'ready', 10, 20),
      e('out', 'out', 100, 90, { backAt: at(1) }),
      e('parked', 'parked', null, null),
      e('signin', 'sign-in', null, null),
      e('noReading', 'unread', null, null),
    ], '5h')
    const bands = bandEntries(list, '5h')
    expect(bands.map((b) => [b.id, b.title, names(b.entries)])).toEqual([
      ['in-use', 'In use', ['live']],
      ['free', 'Not in use', ['freeLight', 'freeBusy', 'noReading']],
      ['not', 'Not usable now', ['out', 'signin', 'parked']],
    ])
  })

  it('each note is one short line in used words, never naming a window', () => {
    expect(bandNote('in-use', '5h')).toBe('a session is open on it now')
    expect(bandNote('free', '5h')).toBe('free to start on, most room first')
    expect(bandNote('free', 'weekly')).toBe('free to start on, most room first')
    expect(bandNote('free', 'name')).toBe('free to start on, A to Z')
    expect(bandNote('not', '5h')).toBe('out until a reset, signed out or parked')
    for (const id of ['in-use', 'free', 'not'] as const) {
      for (const sort of ['5h', 'weekly', 'name', 'reset'] as const) expect(bandNote(id, sort)).not.toMatch(/5h|left|week/i)
    }
  })

  it('an account in use that is used up stays in In use; a parked or signed-out one never is', () => {
    expect(bandOf(e('a', 'out', 100, 50, { inUse: true }))).toBe('in-use')
    expect(bandOf(e('a', 'out', 100, 50))).toBe('not')
    expect(bandOf(e('a', 'parked', null, null, { inUse: true }))).toBe('not')
    expect(bandOf(e('a', 'sign-in', null, null, { inUse: true }))).toBe('not')
  })

  it('a weekly-only account sits in each group by the same rule', () => {
    expect(bandOf(e('w', 'in-use', null, 30))).toBe('in-use')
    expect(bandOf(e('w', 'ready', null, 30))).toBe('free')
    expect(bandOf(e('w', 'out', null, 100))).toBe('not')
  })

  it('the groups apply to every sort, keeping the sort\'s order inside each; an empty group is left out', () => {
    const list = [e('b', 'ready', 10, 10), e('a', 'in-use', 90, 90), e('c', 'ready', 5, 5)]
    expect(bandEntries(sortEntries(list, 'name'), 'name').map((b) => [b.id, names(b.entries)])).toEqual([['in-use', ['a']], ['free', ['b', 'c']]])
    expect(bandEntries([], '5h')).toEqual([])
  })
})

describe('the most room, and the summary', () => {
  it('the first ready card NOT in use with a figure; an account in use is never offered', () => {
    const list = [e('live', 'in-use', 1, 1), e('unread', 'unread', null, null), e('ok', 'ready', 60, 10), e('light', 'ready', 20, 90)]
    expect(mostRoom(list, '5h')?.name).toBe('light')
    expect(mostRoom(list, 'weekly')?.name).toBe('ok')
    expect(mostRoom([e('out', 'out', 100, 1), e('parked', 'parked', null, null)], '5h')).toBeNull()
  })

  it('a weekly-only account can have the most room', () => {
    expect(mostRoom([e('five', 'ready', 60, 5), e('weeklyOnly', 'ready', null, 10)], '5h')?.name).toBe('weeklyOnly')
  })

  it('the summary says what is used, sorted window first, and names no window the account does not report', () => {
    expect(mostRoomDetail(e('A', 'ready', 9, 36), '5h')).toBe(', 9% of 5h and 36% of the week used.')
    expect(mostRoomDetail(e('A', 'ready', 9, 36), 'weekly')).toBe(', 36% of the week and 9% of 5h used.')
    expect(mostRoomDetail(e('A', 'ready', null, 36), '5h')).toBe(', 36% of the week used.')
  })

  it('an estimate\'s figures are marked "~" in the summary too, as its line marks them (#517)', () => {
    expect(mostRoomDetail(e('A', 'ready', 0, 18), '5h', true)).toBe(', ~0% of 5h and ~18% of the week used.')
    expect(mostRoomDetail(e('A', 'ready', null, 18), 'weekly', true)).toBe(', ~18% of the week used.')
    expect(mostRoomDetail(e('A', 'ready', 0, 18), '5h', false)).toBe(', 0% of 5h and 18% of the week used.')
  })

  it('the counts: in use (used up or not), free, out with the soonest back, to sign in, parked', () => {
    const c = countStates([
      e('a', 'ready', 1, 1), e('b', 'in-use', 1, 1), e('c', 'out', 100, 1, { inUse: true }),
      e('d', 'out', 100, 1, { backAt: at(5) }), e('f', 'out', 100, 1, { backAt: at(2) }), e('g', 'sign-in', null, null),
      e('h', 'parked', null, null), e('i', 'unread', null, null),
    ])
    expect(c).toEqual({ inUse: 2, free: 2, out: 2, firstBack: at(2), signIn: 1, parked: 1 })
  })
})

describe('settle, then sort', () => {
  const basis = [e('a', 'ready', 80, 80), e('b', 'ready', 50, 50), e('c', 'in-use', 10, 10)]

  it('before the first settle, every card is drawn at once in the list\'s own order, in no group', () => {
    const r = arrangeCards(basis, null, '5h')
    expect(r.bands).toEqual([])
    expect(names(r.unplaced)).toEqual(['a', 'b', 'c'])
    expect(r.best).toBeNull()
  })

  it('once settled, the cards are sorted and grouped by the settled figures', () => {
    const r = arrangeCards(basis, basis, '5h')
    expect(r.bands.map((b) => [b.id, names(b.entries)])).toEqual([['in-use', ['c']], ['free', ['b', 'a']]])
    expect(r.best?.name).toBe('b')
  })

  it('while a load runs, a reading that would reorder the cards moves nothing', () => {
    const live = [e('a', 'ready', 0, 0), e('b', 'ready', 50, 50), e('c', 'ready', 90, 90)]
    expect(arrangeCards(live, basis, '5h').bands.map((b) => [b.id, names(b.entries)])).toEqual([['in-use', ['c']], ['free', ['b', 'a']]])
    expect(arrangeCards(live, live, '5h').bands.map((b) => [b.id, names(b.entries)])).toEqual([['free', ['a', 'b', 'c']]])
  })

  it('a card that appears during a load waits after the groups', () => {
    const live = [...basis, e('new', 'pending', null, null)]
    expect(names(arrangeCards(live, basis, '5h').unplaced)).toEqual(['new'])
  })
})

describe('the rate limit countdown\'s text (#509)', () => {
  it('minutes and seconds, hours past an hour, and 0:00 once it has come', () => {
    expect(countdownText(NOW + 4 * 60_000 + 32_000, NOW)).toBe('4:32')
    expect(countdownText(NOW + 9_000, NOW)).toBe('0:09')
    expect(countdownText(NOW + 500, NOW)).toBe('0:01')
    expect(countdownText(NOW + HOUR + 4 * 60_000 + 5_000, NOW)).toBe('1:04:05')
    expect(countdownText(NOW - 1_000, NOW)).toBe('0:00')
  })
})
