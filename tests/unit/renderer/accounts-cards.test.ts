// What an account card shows and where it goes (2.1.3-beta.32;
// the approved "Accounts page" mockup
// v1): cards.ts's rules.
//  - The weekly order: the states first (usable, out, to sign in, inactive),
//    then the least of the week used; never the 5h window's order (the room
//    order beta.31 used), and ties in the order they came.
//  - The judged window: the week; the 5h window only while it is used up and
//    the week is not (the blocker); a per-model window never while an
//    account-wide one is there.
//  - The reset: one big number of hours, rounded up, the "back" of a used-up
//    window, and, once it has passed, the age of the window's last reading
//    ("4d ago"; F2, owner 12 Dec 2026: No reading since reset, never 0%).
//  - 2.1.3-beta.33 lane V2 (the approved mockup v2): the card's pie is the
//    WEEK, in the one band rule's colour, whatever the judged window; the
//    small red "5h" mark only while the 5h window blocks; the bar draws the
//    5h window's row only then (barBuckets).
// PURE: the functions over hand-made entries and buckets, and the owner's
// seed (tests/unit/renderer/fixtures/accounts-page-seeds.ts).
import { describe, it, expect } from 'vitest'
import { canRefresh, cardReset, cardRole, cardUsage, cardWeek, judgedUsed, judgedWindow, needsSignIn, weeklyOrder } from '../../../src/renderer/components/accounts/cards'
import { barBuckets } from '../../../src/renderer/components/accounts/UsageCell'
import { ledgerItems } from '../../../src/renderer/components/accounts/ledger'
import { sortEntries, type UsageGridEntry } from '../../../src/renderer/utils/accountUsageGrid'
import type { UsageBucket } from '../../../src/shared/usage-types'
import { noReadingSinceReset } from '../../../src/shared/usage-labels'
import { judgedBucket } from '../../../src/shared/sentinel-account-pick'
import { DAY, DEC, HOUR, MIN, NOW, model, on, ownerSeed, pid, session, weekly } from './fixtures/accounts-page-seeds'

const entry = (key: string, weeklyUsed: number | null, fiveHourUsed: number | null, state: UsageGridEntry['state'] = 'ready'): UsageGridEntry => ({
  key, providerId: 'claude', name: key, state, inUse: false, fiveHourUsed, weeklyUsed, backAt: null, nextReset: null,
})
const keys = (es: readonly UsageGridEntry[]) => es.map((e) => e.key)

describe('the weekly order (#564)', () => {
  it('the least of the week used first', () => {
    expect(keys(weeklyOrder([entry('a', 36, 9), entry('b', 3, null), entry('c', 59, 23), entry('d', 18, 64)]))).toEqual(['b', 'd', 'a', 'c'])
  })

  it('never the 5h window\'s order: a busy 5h window with a light week comes first, unlike the room order', () => {
    const light = entry('light-week', 10, 80)
    const heavy = entry('heavy-week', 50, 0)
    expect(keys(weeklyOrder([heavy, light]))).toEqual(['light-week', 'heavy-week'])
    // beta.31's room order (sortEntries) put the 5h window first: the reverse.
    expect(keys(sortEntries([heavy, light]))).toEqual(['heavy-week', 'light-week'])
  })

  it('a 5h window at 100 with the week not full is out: after every usable account, however light its week', () => {
    const blocked = entry('blocked', 5, 100, 'out')
    expect(keys(weeklyOrder([entry('a', 90, 10), blocked, entry('b', 40, 5)]))).toEqual(['b', 'a', 'blocked'])
  })

  it('the states in their order: usable, out, to sign in, inactive; within each, the week', () => {
    const es = [entry('parked', 1, null, 'parked'), entry('sign', 2, null, 'sign-in'), entry('out-b', 70, 100, 'out'), entry('out-a', 30, 100, 'out'), entry('ready', 99, 0, 'ready'), entry('in-use', 50, 0, 'in-use')]
    expect(keys(weeklyOrder(es))).toEqual(['in-use', 'ready', 'out-a', 'out-b', 'sign', 'parked'])
  })

  it('a week past its reset (not known): after every known figure in its state, never judged by its 5h window', () => {
    const past = { ...entry('past-week', null, 7), weeklyPastReset: true as const }
    expect(judgedUsed(past)).toBeNull()
    expect(keys(weeklyOrder([past, entry('full', 96, 10), entry('light', 4, 90)]))).toEqual(['light', 'full', 'past-week'])
  })

  it('no weekly window: its 5h window\'s share; no figure at all after every figure; ties keep the order they came in', () => {
    expect(judgedUsed({ weeklyUsed: null, fiveHourUsed: 40 })).toBe(40)
    expect(judgedUsed({ weeklyUsed: 12, fiveHourUsed: 40 })).toBe(12)
    expect(judgedUsed({ weeklyUsed: null, fiveHourUsed: null })).toBeNull()
    expect(keys(weeklyOrder([entry('none', null, null), entry('five-only', null, 40), entry('tie-1', 20, 1), entry('tie-2', 20, 99)]))).toEqual(['tie-1', 'tie-2', 'five-only', 'none'])
  })
})

describe('the judged window (#564)', () => {
  const at = (ms: number) => NOW + ms
  it('the week', () => {
    expect(judgedWindow([session(9, at(2 * HOUR)), weekly(36, at(3 * DAY))], NOW)?.label).toBe('Weekly')
  })

  it('the 5h window while it is used up and the week is not: the blocker', () => {
    expect(judgedWindow([session(100, at(4 * HOUR)), weekly(45, at(3 * DAY))], NOW)?.label).toBe('5h')
  })

  it('both used up: the week, the longer wait', () => {
    expect(judgedWindow([session(100, at(4 * HOUR)), weekly(100, at(3 * DAY))], NOW)?.label).toBe('Weekly')
  })

  it('a 5h window used up before its reset passed: no longer a blocker', () => {
    expect(judgedWindow([session(100, at(-5 * MIN)), weekly(45, at(3 * DAY))], NOW)?.label).toBe('Weekly')
  })

  it('a per-model window (Opus at 92) is never the figure while the week is there', () => {
    expect(judgedWindow([session(23, at(4 * HOUR)), weekly(59, at(2 * DAY)), model('Opus', 92, at(2 * DAY))], NOW)?.label).toBe('Weekly')
  })

  it('no account-wide window: the per-model window used most; none at all: no window', () => {
    expect(judgedWindow([model('Opus', 30, at(DAY)), model('Sonnet', 70, at(DAY))], NOW)?.label).toBe('Sonnet')
    expect(judgedWindow([], NOW)).toBeNull()
  })
})

describe('the week\'s pie and the 5h mark (lane V2, mockup v2)', () => {
  const at = (ms: number) => NOW + ms
  const pie = (bs: UsageBucket[]) => cardWeek(bs, judgedWindow(bs, NOW)!, NOW, false)

  it('the 5h mark only at 100 with the week under it; never at 99, never with the week used up too', () => {
    expect(pie([session(100, at(4 * HOUR)), weekly(40, at(3 * DAY))]).fiveOut).toBe(true)
    expect(pie([session(99, at(4 * HOUR)), weekly(40, at(3 * DAY))]).fiveOut).toBe(false)
    expect(pie([session(100, at(4 * HOUR)), weekly(100, at(3 * DAY))]).fiveOut).toBe(false)
    expect(pie([session(100, at(-5 * MIN)), weekly(40, at(3 * DAY))]).fiveOut).toBe(false)
  })

  it('the pie is the week\'s share in the one band rule: 49 green, 50 amber, 89 amber, 90 red', () => {
    expect([49, 50, 89, 90].map((w) => pie([session(10, at(HOUR)), weekly(w, at(DAY))]).week.band)).toEqual(['green', 'amber', 'amber', 'red'])
    expect(pie([session(100, at(HOUR)), weekly(20, at(DAY))]).week).toMatchObject({ used: 20, band: 'green', label: 'Weekly' })
  })

  it('a reading with no weekly window: the judged window is the pie, and no mark', () => {
    const only5h = pie([session(100, at(HOUR))])
    expect(only5h.week).toMatchObject({ used: 100, band: 'red', label: '5h' })
    expect(only5h.fiveOut).toBe(false)
    expect(pie([model('Opus', 30, at(DAY)), model('Sonnet', 70, at(DAY))]).week).toMatchObject({ used: 70, label: 'Sonnet', title: 'Sonnet 70% used · Opus 30% used' })
  })

  it('the bar\'s windows: the 5h row only while it blocks (or is the only account-wide window); every other window kept', () => {
    const labels = (bs: UsageBucket[]) => barBuckets(bs, NOW).map((b) => b.label)
    expect(labels([session(23, at(HOUR)), weekly(59, at(DAY)), model('Opus', 92, at(DAY))])).toEqual(['Weekly', 'Opus'])
    expect(labels([session(100, at(HOUR)), weekly(59, at(DAY)), model('Opus', 92, at(DAY))])).toEqual(['5h', 'Weekly', 'Opus'])
    expect(labels([session(100, at(HOUR)), weekly(100, at(DAY))])).toEqual(['Weekly'])
    expect(labels([session(40, at(HOUR))])).toEqual(['5h'])
  })
})

describe('a card\'s reset: one big number of hours, rounded up; a past one', () => {
  const w = (percent: number, ms: number): Pick<UsageBucket, 'resetsAt' | 'percent'> => ({ percent, resetsAt: new Date(NOW + ms).toISOString() })

  it('99 h and a minute is 100 h; 59 minutes is 1 h', () => {
    expect(cardReset(w(10, 99 * HOUR + MIN), NOW)).toMatchObject({ kind: 'hours', hours: 100, back: false })
    expect(cardReset(w(10, 59 * MIN), NOW)).toMatchObject({ kind: 'hours', hours: 1, back: false })
  })

  it('a used-up window: its hours until it is back', () => {
    expect(cardReset(w(100, 4 * HOUR + 22 * MIN), NOW)).toMatchObject({ kind: 'hours', hours: 5, back: true })
  })

  it('passed: the age of the window\'s last reading where the hours sit ("4d ago"), the exact reset time its title; with no reading time, nothing', () => {
    const past = cardReset(w(40, -(22 * HOUR + 5 * MIN)), NOW, NOW - 4 * DAY - HOUR)
    expect(past).toMatchObject({ kind: 'past', text: '4d ago' })
    expect(past!.title.length).toBeGreaterThan(0)
    expect(cardReset(w(40, -(3 * DAY + HOUR)), NOW, NOW - 22 * HOUR)).toMatchObject({ kind: 'past', text: '22h ago' })
    expect(cardReset(w(40, -HOUR), NOW)).toBeNull()
  })

  it('no reset time: nothing', () => {
    expect(cardReset({ percent: 10, resetsAt: '' }, NOW)).toBeNull()
  })
})

describe('a card\'s figure and reset over the owner\'s seed', () => {
  const items = () => {
    const { initialOpen: _o, reloadProfiles: _r, ...data } = ownerSeed()
    return ledgerItems({ ...data, now: NOW })
  }
  const usageOf = (name: string) => cardUsage(items().find((i) => i.name === name)!, NOW, false)

  it('Work: its week, 36% used, and the hours to that week\'s reset', () => {
    const u = usageOf('Work')
    expect(u.figure).toMatchObject({ kind: 'figure', used: 36, label: 'Weekly' })
    expect(u.reset).toMatchObject({ kind: 'hours', back: false })
  })

  it('Client A (5h at 100, week 45): the 5h window, 100%, back in its hours', () => {
    const u = usageOf('Client A')
    expect(u.figure).toMatchObject({ kind: 'figure', used: 100, label: '5h' })
    expect(u.reset).toMatchObject({ kind: 'hours', hours: Math.ceil((on(DEC, 3, 18, 40) - NOW) / HOUR), back: true })
  })

  it('Lab (Opus 92, week 59): the week', () => {
    expect(usageOf('Lab').figure).toMatchObject({ kind: 'figure', used: 59, label: 'Weekly' })
  })

  it('Teaching (inactive) and Client C (to sign in): no figure, no reset', () => {
    for (const name of ['Teaching', 'Client C']) {
      const u = usageOf(name)
      expect(u.figure.kind, name).not.toBe('figure')
      expect(u.reset, name).toBeNull()
    }
  })
})

// F2 (owner, 12 Dec 2026): the window an account is judged by past its reset
// with no newer reading is "No reading since reset", with the age of the last
// reading: a grey pie, never 0%, and Refresh is offered only in that state.
describe('No reading since reset: the card', () => {
  const itemOf = (buckets: UsageBucket[], over: Record<string, unknown> = {}, inactive = false) => {
    const { initialOpen: _o, reloadProfiles: _r, ...data } = ownerSeed()
    const id = pid('res3arch')
    data.profiles.usage[id] = { ...data.profiles.usage[id], fetchedAt: NOW - 4 * DAY, stale: true, ...over, buckets }
    if (inactive) data.profiles.list = data.profiles.list.map((p) => p.id === id ? { ...p, active: false } : p)
    return ledgerItems({ ...data, now: NOW }).find((i) => i.name === 'Research')!
  }

  it('the week past its reset with its 5h window ahead: the state, a grey pie with no figure, the age where the hours sit; never 0% and never the 5h window', () => {
    const u = cardUsage(itemOf([session(7, NOW + HOUR), weekly(100, NOW - HOUR)]), NOW, false)
    expect(u.figure).toEqual({ kind: 'past', label: 'Weekly', at: NOW - 4 * DAY })
    expect(u.week).toMatchObject({ used: null, band: 'none', approx: false })
    expect(u.week!.title).toBe('No reading since reset · 4 days ago')
    expect(u.reset).toMatchObject({ kind: 'past', text: '4d ago' })
    expect(u.fiveOut).toBe(false)
  })

  it('a window kept from an older reading carries its own age', () => {
    const kept = { ...weekly(80, NOW - HOUR), readingAt: NOW - 6 * DAY }
    expect(cardUsage(itemOf([kept]), NOW, false).figure).toEqual({ kind: 'past', label: 'Weekly', at: NOW - 6 * DAY })
  })

  it('a per-model window past its reset in the pie\'s hover says the state\'s own words', () => {
    const buckets = [weekly(30, NOW + 2 * DAY), model('Fable', 90, NOW - HOUR)]
    expect(cardWeek(buckets, buckets[0], NOW, false).week.title).toBe('Weekly 30% used · Fable: No reading since reset')
  })

  it('a 5h window alone past its reset beside a known week: the week\'s figure, not the state', () => {
    const u = cardUsage(itemOf([session(80, NOW - HOUR), weekly(30, NOW + 2 * DAY)]), NOW, false)
    expect(u.figure).toMatchObject({ kind: 'figure', used: 30 })
  })

  it('Refresh: offered in the state only, on an idle usable account; never with a known figure, while its read runs, inactive, or to sign in', () => {
    expect(canRefresh(itemOf([weekly(100, NOW - HOUR)]), NOW)).toBe(true)
    expect(canRefresh(itemOf([weekly(100, NOW - HOUR)]), NOW, true)).toBe(false)
    expect(canRefresh(itemOf([weekly(40, NOW + DAY)], { fetchedAt: NOW - HOUR }), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(100, NOW - HOUR)], { active: false }, true), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(100, NOW - HOUR)], { signInLapsed: true }), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(100, NOW - HOUR)], { inSession: true }), NOW)).toBe(false)
  })

  it('Refresh is offered by the one rule main reads by (noReadingSinceReset over judgedBucket): a reading with only a 5h window, or only per-model windows, past its reset shows the state with no Refresh', () => {
    const readings: UsageBucket[][] = [
      [weekly(100, NOW - HOUR)],
      [session(80, NOW - HOUR), weekly(30, NOW - HOUR)],
      [session(80, NOW - HOUR)],
      [model('Fable', 90, NOW - HOUR)],
      [weekly(40, NOW + DAY)],
    ]
    for (const buckets of readings) {
      const main = noReadingSinceReset(judgedBucket(buckets, NOW), NOW)
      expect(canRefresh(itemOf(buckets, { fetchedAt: NOW - HOUR }), NOW), JSON.stringify(buckets.map((b) => b.key))).toBe(main)
    }
    // The 5h-only one still reads the state on the card: no figure, never 0%.
    expect(cardUsage(itemOf([session(80, NOW - HOUR)]), NOW, false).figure.kind).toBe('past')
    expect(canRefresh(itemOf([session(80, NOW - HOUR)], { fetchedAt: NOW - HOUR }), NOW)).toBe(false)
  })
})

// 2.1.3-beta.45 (#904): an account with no session open whose newest reading
// is over 6 hours old says its age where the reset's hours sit, keeps its
// figure, and may be refreshed.
describe('an old reading: the card', () => {
  const itemOf = (buckets: UsageBucket[], over: Record<string, unknown> = {}, inactive = false) => {
    const { initialOpen: _o, reloadProfiles: _r, ...data } = ownerSeed()
    const id = pid('res3arch')
    data.profiles.usage[id] = { ...data.profiles.usage[id], fetchedAt: NOW - 8 * HOUR, stale: true, ...over, buckets }
    if (inactive) data.profiles.list = data.profiles.list.map((p) => p.id === id ? { ...p, active: false } : p)
    return ledgerItems({ ...data, now: NOW }).find((i) => i.name === 'Research')!
  }

  it('keeps its figure, says its age where the hours sit, the reset in the hover', () => {
    const u = cardUsage(itemOf([weekly(40, NOW + 2 * DAY)]), NOW, false)
    expect(u.figure).toMatchObject({ kind: 'figure', used: 40 })
    expect(u.reset).toMatchObject({ kind: 'old', text: '8h ago' })
    expect(u.reset!.title).toContain('Reset')
  })

  it('at 6 hours and younger, the hours to the reset as before', () => {
    for (const age of [HOUR, 6 * HOUR]) {
      expect(cardUsage(itemOf([weekly(40, NOW + 2 * DAY)], { fetchedAt: NOW - age }), NOW, false).reset).toMatchObject({ kind: 'hours' })
    }
  })

  it('a window newer than the reading says the reading\'s age no more', () => {
    const kept = { ...weekly(40, NOW + 2 * DAY), readingAt: NOW - HOUR }
    expect(cardUsage(itemOf([kept]), NOW, false).reset).toMatchObject({ kind: 'hours' })
  })

  it('an account main does not read offers no Refresh, in either state, and still says its age', () => {
    const it0 = itemOf([weekly(40, NOW + 2 * DAY)])
    const asRegistry = (buckets: UsageBucket[], readable?: false) => ({
      ...it0, source: 'registry' as const, row: undefined,
      view: { accountId: 'a', providerId: it0.providerId, status: 'ok' as const, source: 'last-seen' as const, buckets, readingAt: NOW - 8 * HOUR, ...(readable === false ? { readable } : {}) },
    })
    for (const buckets of [[weekly(40, NOW + 2 * DAY)], [weekly(100, NOW - HOUR)]]) {
      expect(canRefresh(asRegistry(buckets), NOW)).toBe(true)
      expect(canRefresh(asRegistry(buckets, false), NOW)).toBe(false)
    }
    expect(cardUsage(asRegistry([weekly(40, NOW + 2 * DAY)], false), NOW, false).reset).toMatchObject({ kind: 'old', text: '8h ago' })
  })

  it('Refresh: offered on an idle account, a used-up one too; never in use, inactive, to sign in, or while its read runs', () => {
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)]), NOW)).toBe(true)
    expect(canRefresh(itemOf([weekly(100, NOW + 2 * DAY)]), NOW)).toBe(true)
    expect(canRefresh(itemOf([session(100, NOW + HOUR), weekly(10, NOW + 2 * DAY)]), NOW)).toBe(true)
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)], { fetchedAt: NOW - HOUR }), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)]), NOW, true)).toBe(false)
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)], { inSession: true }), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)], { signInLapsed: true }), NOW)).toBe(false)
    expect(canRefresh(itemOf([weekly(40, NOW + 2 * DAY)], {}, true), NOW)).toBe(false)
  })
})

// Review F2 (lane L7 fix round): the role word and the "sign in" button;
// lane V2: the week's pie and the 5h mark, as cards.ts decides them.
describe('the mockup\u2019s pie, role and sign-in, over the owner\u2019s seed', () => {
  const items = () => {
    const { initialOpen: _o, reloadProfiles: _r, ...data } = ownerSeed()
    return ledgerItems({ ...data, now: NOW })
  }
  const itemOf = (name: string) => items().find((i) => i.name === name)!

  it('the pie: the week\u2019s share in its band, named with the per-model windows, never the 5h window unless it blocks; none where there is no figure', () => {
    expect(cardUsage(itemOf('Lab'), NOW, false)).toMatchObject({
      week: { used: 59, approx: false, band: 'amber', label: 'Weekly', title: 'Weekly 59% used · Opus 92% used' },
      fiveOut: false,
    })
    expect(cardUsage(itemOf('Work'), NOW, false).week).toMatchObject({ used: 36, band: 'green' })
    for (const name of ['Teaching', 'Client C']) {
      expect(cardUsage(itemOf(name), NOW, false).week, name).toBeNull()
      expect(cardUsage(itemOf(name), NOW, false).fiveOut, name).toBe(false)
    }
  })

  it('Client A (5h at 100, week 45): the pie is still the week, green; the 5h mark is on; the reset is when the 5h window is back', () => {
    const u = cardUsage(itemOf('Client A'), NOW, false)
    expect(u.week).toMatchObject({ used: 45, band: 'green', label: 'Weekly', title: '5h 100% used · Weekly 45% used' })
    expect(u.fiveOut).toBe(true)
    expect(u.figure).toMatchObject({ used: 100, label: '5h' })
    expect(u.reset).toMatchObject({ back: true })
  })

  it('the role: Primary or Default, the first the account holds; no other role is a card\u2019s', () => {
    expect(cardRole({ roles: ['Primary'] })).toBe('Primary')
    expect(cardRole({ roles: ['Setup incomplete', 'Default'] })).toBe('Default')
    expect(cardRole({ roles: ['Reviewer', 'Setup incomplete'] })).toBeNull()
    expect(cardRole({ roles: [] })).toBeNull()
  })

  it('sign in: an entry to sign in, or a sign-in that has ended, is gone or cannot renew; never an inactive account or one the app does not hold', () => {
    const work = itemOf('Work')
    const at = (auth: Partial<NonNullable<typeof work.auth>>) => ({ ...work, auth: { ...work.auth!, ...auth } })
    expect(needsSignIn(work, NOW)).toBe(false)
    // Ends tomorrow: still fine (the dot says so).
    expect(needsSignIn(at({ refreshTokenExpiresAt: NOW + DAY }), NOW)).toBe(false)
    expect(needsSignIn(at({ refreshTokenExpiresAt: NOW }), NOW)).toBe(true)
    expect(needsSignIn(at({ credentialsMissing: true }), NOW)).toBe(true)
    expect(needsSignIn(at({ hasRefreshToken: false }), NOW)).toBe(true)
    expect(needsSignIn({ ...work, entry: { ...work.entry, state: 'sign-in' } }, NOW)).toBe(true)
    expect(needsSignIn({ ...at({ credentialsMissing: true }), entry: { ...work.entry, state: 'parked' } }, NOW)).toBe(false)
    expect(needsSignIn({ ...at({ credentialsMissing: true }), source: 'registry' as const }, NOW)).toBe(false)
    expect(needsSignIn(itemOf('Client C'), NOW)).toBe(true)
  })

  // Review F2c (second round): the bar's own rule (canOfferSignInAgain) for
  // a registry account. The button opens Sign in again, which main refuses
  // for this computer's own sign-in (its CLI signs it in) and for a blocked
  // account (confirmed first), so those keep their dot.
  it('a registry account waiting on a sign-in: the button only where the app may sign it in again', () => {
    const build = itemOf('Build')
    const waiting = (over: Partial<NonNullable<typeof build.registry>>) => ({ ...build, entry: { ...build.entry, state: 'sign-in' as const }, registry: { ...build.registry!, lastKnownAuthState: 'signed-out' as const, ...over } })
    // Added in the app: the button.
    expect(needsSignIn(waiting({}), NOW)).toBe(true)
    // This computer's own sign-in, as the legacy connectivity left it.
    expect(needsSignIn(waiting({ external: true, unverified: true, authMethod: 'external', identityAssurance: 'realm-only' }), NOW)).toBe(false)
    // Blocked by its provider, and archived.
    expect(needsSignIn(waiting({ operationalState: 'blocked' }), NOW)).toBe(false)
    expect(needsSignIn(waiting({ lifecycle: 'archived' }), NOW)).toBe(false)
    // Not waiting on a sign-in: never, whatever its own sign-in here says.
    expect(needsSignIn(build, NOW)).toBe(false)
    expect(needsSignIn({ ...build, registry: undefined }, NOW)).toBe(false)
  })
})
