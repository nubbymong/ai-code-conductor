// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1): the
// pure parts of the Accounts dashboard's data. The one view matcher, each rule
// kind; the readers of the two settings keys; the default name; the calendar
// days a throwaway's day is counted in; and the one count of the sessions
// running on each account that the page's "In use" reads.
import { describe, it, expect } from 'vitest'
import {
  accountMatchesView, ruleHolds, countMatching, accountViewsOf, accountContextOf, accountViewRuleOf, accountViewNameOf,
  sessionsOnAccounts, accountsInUse, accountKeyOf, ACCOUNT_VIEWS_MAX, ACCOUNT_VIEW_RULES_MAX, ACCOUNT_VIEW_NAME_MAX,
  type AccountViewSubject, type AccountViewRule,
} from '../../../src/shared/account-views'
import {
  defaultAccountName, calendarDayNumber, isCalendarDay, throwawayDaysLeft, localDay, type SessionAccountEntry,
} from '../../../src/shared/account-types'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'
import type { ProviderId } from '../../../src/shared/types'

const [FIRST, SECOND] = PROVIDER_IDS as readonly [ProviderId, ProviderId]
const TODAY = '2026-12-07'
const subject = (over: Partial<AccountViewSubject> = {}): AccountViewSubject =>
  ({ providerId: FIRST, inUse: false, weeklyLeft: 50, throwaway: false, active: true, ...over })

describe('the view matcher, one rule kind at a time', () => {
  it('In use: yes or no, by the merged count', () => {
    expect(ruleHolds({ kind: 'inUse', is: true }, subject({ inUse: true }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'inUse', is: true }, subject({ inUse: false }), TODAY)).toBe(false)
    expect(ruleHolds({ kind: 'inUse', is: false }, subject({ inUse: false }), TODAY)).toBe(true)
  })

  it('Weekly left at least or at most N%, both ends inclusive; no reading never matches', () => {
    expect(ruleHolds({ kind: 'weeklyLeft', op: 'atLeast', percent: 40 }, subject({ weeklyLeft: 40 }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'weeklyLeft', op: 'atLeast', percent: 40 }, subject({ weeklyLeft: 39 }), TODAY)).toBe(false)
    expect(ruleHolds({ kind: 'weeklyLeft', op: 'atMost', percent: 40 }, subject({ weeklyLeft: 40 }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'weeklyLeft', op: 'atMost', percent: 40 }, subject({ weeklyLeft: 41 }), TODAY)).toBe(false)
    for (const op of ['atLeast', 'atMost'] as const) {
      expect(ruleHolds({ kind: 'weeklyLeft', op, percent: 0 }, subject({ weeklyLeft: null }), TODAY), op).toBe(false)
      expect(ruleHolds({ kind: 'weeklyLeft', op, percent: 100 }, subject({ weeklyLeft: Number.NaN }), TODAY), op).toBe(false)
    }
  })

  it('Provider: only that provider', () => {
    expect(ruleHolds({ kind: 'provider', providerId: FIRST }, subject({ providerId: FIRST }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'provider', providerId: SECOND }, subject({ providerId: FIRST }), TODAY)).toBe(false)
  })

  it('Throwaway: yes or no', () => {
    expect(ruleHolds({ kind: 'throwaway', is: true }, subject({ throwaway: true }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'throwaway', is: true }, subject({ throwaway: false }), TODAY)).toBe(false)
    expect(ruleHolds({ kind: 'throwaway', is: false }, subject({ throwaway: false }), TODAY)).toBe(true)
  })

  it('Expires within N days: a throwaway whose day is N days away or less, a passed day included', () => {
    const rule: AccountViewRule = { kind: 'expiresWithin', days: 7 }
    expect(ruleHolds(rule, subject({ throwaway: true, throwawayUntil: '2026-12-14' }), TODAY)).toBe(true)
    expect(ruleHolds(rule, subject({ throwaway: true, throwawayUntil: '2026-12-15' }), TODAY)).toBe(false)
    expect(ruleHolds(rule, subject({ throwaway: true, throwawayUntil: TODAY }), TODAY)).toBe(true)
    expect(ruleHolds(rule, subject({ throwaway: true, throwawayUntil: '2026-12-01' }), TODAY)).toBe(true)
    // Not a throwaway, or one with no day (or a day no calendar has): never.
    expect(ruleHolds(rule, subject({ throwaway: false, throwawayUntil: '2026-12-08' }), TODAY)).toBe(false)
    expect(ruleHolds(rule, subject({ throwaway: true }), TODAY)).toBe(false)
    expect(ruleHolds(rule, subject({ throwaway: true, throwawayUntil: '2026-02-31' }), TODAY)).toBe(false)
    // Across a month and a year.
    expect(ruleHolds({ kind: 'expiresWithin', days: 1 }, subject({ throwaway: true, throwawayUntil: '2027-01-01' }), '2026-12-31')).toBe(true)
  })

  it('Active (D22): yes or no', () => {
    expect(ruleHolds({ kind: 'active', is: false }, subject({ active: false }), TODAY)).toBe(true)
    expect(ruleHolds({ kind: 'active', is: false }, subject({ active: true }), TODAY)).toBe(false)
  })

  it('a view holds only when every rule does; no rule shows every account', () => {
    const view = { rules: [{ kind: 'inUse', is: false }, { kind: 'weeklyLeft', op: 'atLeast', percent: 30 }] as AccountViewRule[] }
    expect(accountMatchesView(subject({ weeklyLeft: 30 }), view, TODAY)).toBe(true)
    expect(accountMatchesView(subject({ weeklyLeft: 30, inUse: true }), view, TODAY)).toBe(false)
    expect(accountMatchesView(subject({ weeklyLeft: 29 }), view, TODAY)).toBe(false)
    expect(accountMatchesView(subject({ weeklyLeft: null, inUse: true }), { rules: [] }, TODAY)).toBe(true)
    expect(countMatching([subject({ weeklyLeft: 80 }), subject({ weeklyLeft: 10 }), subject({ weeklyLeft: 31 })], view, TODAY)).toBe(2)
  })
})

describe('the saved views and the chosen context, as read from settings', () => {
  it('keeps well-formed views and rules, drops a rule it does not read but never the view', () => {
    const views = accountViewsOf([
      { id: 'v1', name: '  Free  now ', rules: [{ kind: 'inUse', is: false }, { kind: 'nope' }, { kind: 'weeklyLeft', op: 'atLeast', percent: 30 }] },
      { id: 'v1', name: 'Same id again', rules: [] },
      { id: 'bad id!', name: 'x', rules: [] },
      { id: 'v2', name: '\u202e\u200b', rules: [] },
      { id: 'v3', name: 'Expiring', rules: [{ kind: 'expiresWithin', days: 400 }, { kind: 'provider', providerId: 'nobody' }, { kind: 'weeklyLeft', op: 'atLeast', percent: 30.5 }] },
      'not a view',
    ])
    expect(views).toEqual([
      { id: 'v1', name: 'Free now', rules: [{ kind: 'inUse', is: false }, { kind: 'weeklyLeft', op: 'atLeast', percent: 30 }] },
      { id: 'v3', name: 'Expiring', rules: [] },
    ])
  })

  it('reads every rule kind back as it was written', () => {
    const rules: AccountViewRule[] = [
      { kind: 'inUse', is: true }, { kind: 'weeklyLeft', op: 'atMost', percent: 100 }, { kind: 'provider', providerId: SECOND },
      { kind: 'throwaway', is: false }, { kind: 'expiresWithin', days: 0 }, { kind: 'active', is: false },
    ]
    for (const r of rules) expect(accountViewRuleOf(JSON.parse(JSON.stringify(r)))).toEqual(r)
  })

  it('holds to the bounds: views, rules, name length', () => {
    const many = Array.from({ length: ACCOUNT_VIEWS_MAX + 5 }, (_, i) => ({ id: `v${i}`, name: `View ${i}`, rules: [] }))
    expect(accountViewsOf(many)).toHaveLength(ACCOUNT_VIEWS_MAX)
    const rules = Array.from({ length: ACCOUNT_VIEW_RULES_MAX + 3 }, () => ({ kind: 'inUse', is: true }))
    expect(accountViewsOf([{ id: 'a', name: 'A', rules }])[0].rules).toHaveLength(ACCOUNT_VIEW_RULES_MAX)
    expect(accountViewNameOf('x'.repeat(500))).toHaveLength(ACCOUNT_VIEW_NAME_MAX)
    expect(accountViewNameOf('line\none\u001b[31m')).toBe('line one [31m')
  })

  it('a value that is not a list is no views', () => {
    for (const raw of [undefined, null, 'views', 3, { id: 'v' }]) expect(accountViewsOf(raw)).toEqual([])
  })

  it('the context: Availability by default, a view only while it is saved', () => {
    const views = [{ id: 'v1' }]
    expect(accountContextOf(undefined, views)).toEqual({ kind: 'availability' })
    expect(accountContextOf({ kind: 'all', providerId: SECOND }, views)).toEqual({ kind: 'all', providerId: SECOND })
    expect(accountContextOf({ kind: 'view', viewId: 'v1', hideInUse: true }, views)).toEqual({ kind: 'view', viewId: 'v1', hideInUse: true })
    expect(accountContextOf({ kind: 'view', viewId: 'gone', hideInUse: true }, views)).toEqual({ kind: 'availability', hideInUse: true })
    expect(accountContextOf({ kind: 'availability', providerId: 'nobody', hideInUse: 'yes' }, views)).toEqual({ kind: 'availability' })
  })
})

describe('the default name on add', () => {
  it('is the provider name and one more than the accounts listed', () => {
    expect(defaultAccountName('Claude Code', [])).toBe('Claude Code 1')
    expect(defaultAccountName('Claude Code', ['', 'Work', 'a@b.c', '', '', '', '', '', ''])).toBe('Claude Code 10')
  })

  it('never repeats a number a name of the same shape already uses', () => {
    expect(defaultAccountName('Claude Code', ['Claude Code 7', ''])).toBe('Claude Code 8')
    expect(defaultAccountName('Claude Code', ['Claude Code 2', 'Claude Code 1'])).toBe('Claude Code 3')
    // Only that exact shape counts.
    expect(defaultAccountName('Claude Code', ['Claude Code 07', 'Claude Code 9 old', 'claude code 40'])).toBe('Claude Code 4')
  })
})

describe('calendar days', () => {
  it('a day a calendar has, and none that it does not', () => {
    expect(isCalendarDay('2028-02-29')).toBe(true)
    for (const d of ['2027-02-29', '2026-02-31', '2026-04-31', '2026-13-01', '9 Dec 2026', '', null]) expect(isCalendarDay(d), String(d)).toBe(false)
    expect((calendarDayNumber('2026-12-08') ?? 0) - (calendarDayNumber('2026-12-07') ?? 0)).toBe(1)
  })

  it("days left: 0 on the day, below 0 once passed, null for a day that is not one", () => {
    expect(throwawayDaysLeft('2026-12-14', TODAY)).toBe(7)
    expect(throwawayDaysLeft(TODAY, TODAY)).toBe(0)
    expect(throwawayDaysLeft('2026-12-06', TODAY)).toBe(-1)
    expect(throwawayDaysLeft(undefined, TODAY)).toBeNull()
    expect(throwawayDaysLeft('2026-12-14', 'today')).toBeNull()
  })

  it("localDay is this computer's own calendar day", () => {
    const at = new Date(2026, 11, 7, 23, 59, 0).getTime()
    expect(localDay(at)).toBe('2026-12-07')
    expect(localDay(at + 60_000)).toBe('2026-12-08')
  })
})

describe('sessions per account (the merged count the page calls In use)', () => {
  const entry = (sessionId: string, accountId: string, over: Partial<SessionAccountEntry> = {}): SessionAccountEntry =>
    ({ sessionId, providerId: FIRST, accountId, title: `tab ${sessionId}`, ...over })

  it('a session left running with no tab moves its account to In use', () => {
    const record = [entry('s1', 'profile-a', { overSsh: true })]
    expect(accountsInUse({ record }).size).toBe(0)
    const inUse = accountsInUse({ record, leftRunning: [{ sessionId: 's1', label: 'old label' }] })
    expect([...inUse]).toEqual([accountKeyOf(FIRST, 'profile-a')])
    const [s] = sessionsOnAccounts({ record, leftRunning: [{ sessionId: 's1', label: 'old label' }] }).get(accountKeyOf(FIRST, 'profile-a'))!
    expect(s).toMatchObject({ from: 'left-running', title: 'tab s1', overSsh: true })
  })

  it('a session kept on a machine counts by its record, only while its program runs', () => {
    const did = 'a'.repeat(32)
    const record = [entry('s2', 'acct-1', { providerId: SECOND, machineId: did })]
    const kept = (running: boolean) => [{ did, sessions: [{ sid: 'x', appSessionId: 's2', untilEnded: true, attached: false, running }] }]
    expect(sessionsOnAccounts({ record, kept: kept(true) }).get(accountKeyOf(SECOND, 'acct-1'))).toMatchObject([{ from: 'kept', machineId: did }])
    expect(accountsInUse({ record, kept: kept(false) }).size).toBe(0)
  })

  it('a held session on This computer with no tab counts by the account main named', () => {
    const held = [{ id: 'ag1', kind: FIRST, label: 'Session', accountId: 'profile-b' }]
    expect([...accountsInUse({ record: [], held })]).toEqual([accountKeyOf(FIRST, 'profile-b')])
    // A plain terminal and a report name no account.
    expect(accountsInUse({ record: [], held: [{ id: 'pt1', kind: 'plain', label: 'Terminal' }, { id: 'ag2', kind: FIRST, label: 'Insights', run: true, accountId: 'profile-b' }] }).size).toBe(0)
  })

  it('an unknown account is not counted', () => {
    const did = 'b'.repeat(32)
    const sources = {
      record: [] as SessionAccountEntry[],
      held: [{ id: 'ag1', kind: FIRST, label: 'Session' }],
      kept: [{ did, sessions: [{ sid: 'x', appSessionId: 'nobody', untilEnded: true, attached: false, running: true }, { sid: 'y', appSessionId: null, untilEnded: false, attached: false, running: true }] }],
      leftRunning: [{ sessionId: 'nobody-either', label: 'x' }],
    }
    expect(accountsInUse(sources).size).toBe(0)
  })

  it('once per app session id: a tab, its held session and its left-running entry are one session', () => {
    const did = 'c'.repeat(32)
    const record = [entry('s3', 'profile-c', { machineId: did })]
    const map = sessionsOnAccounts({
      record,
      tabs: [{ sessionId: 's3', providerId: FIRST, accountId: 'profile-c', title: 'The tab' }],
      held: [{ id: 'ag3', kind: FIRST, label: 'Session', tabId: 's3', accountId: 'profile-c' }],
      kept: [{ did, sessions: [{ sid: 'z', appSessionId: 's3', untilEnded: true, attached: true, running: true }] }],
      leftRunning: [{ sessionId: 's3', label: 'x', did }],
    })
    expect(map.get(accountKeyOf(FIRST, 'profile-c'))).toEqual([
      { key: 's3', sessionId: 's3', providerId: FIRST, accountId: 'profile-c', title: 'The tab', from: 'tab', machineId: did },
    ])
  })

  it("a Claude Code tab that names no account counts for the primary: the page resolves it, the count keeps it", () => {
    // The page passes each tab with the account it resolved (the primary
    // for a tab that names none, providerAccountsStore claudeSessionsOnProfile).
    const map = sessionsOnAccounts({ record: [], tabs: [{ sessionId: 't1', providerId: FIRST, accountId: 'profile-primary', title: 'T' }] })
    expect([...map.keys()]).toEqual([accountKeyOf(FIRST, 'profile-primary')])
  })

  it('a held session of another provider than the record names takes no account from it', () => {
    const record = [entry('s4', 'profile-d', { providerId: SECOND })]
    expect(accountsInUse({ record, held: [{ id: 'ag4', kind: FIRST, label: 'S', tabId: 's4' }] }).size).toBe(0)
  })
})
