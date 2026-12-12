// The reading behind the 12 Dec 2026 incident, as a test fixture (made-up
// ids, no address): account B's held reading was another account's windows,
// filed under B by a tab on another machine on 8 Dec, and its weekly reset
// passed on 12 Dec with no newer reading. The page then read it as about 0%
// used and ranked it first; its real weekly was 96%.
//
// The rule it pins (src/shared/usage-labels.ts usedNow): a window past its
// reset has no known figure. It reads "No reading since reset" with the age
// of its last reading, and sorts after every known figure.
import type { UsageBucket } from '../../../src/shared/usage-types'
import type { AccountUsage } from '../../../src/shared/usage-types'

/** The moment the fixture is read at. */
export const INCIDENT_NOW = Date.parse('2026-12-12T07:30:00.000Z')

/** Two accounts: B holds the misfiled reading, A a current one. */
export const ACCT_A = 'acct-a'
export const ACCT_B = 'acct-b'

/** When B's held reading was filed (the tab's frame on 8 Dec). */
export const B_FETCHED_AT = Date.parse('2026-12-08T08:07:03.641Z')
/** When B's per-model weekly window was last read (its own background check). */
export const B_MODEL_READ_AT = Date.parse('2026-12-08T07:49:28.445Z')

/** B's held windows: the 5h and the weekly both past their resets; the
 *  per-model weekly current, kept from an older reading with its own time. */
export function accountBBuckets(): UsageBucket[] {
  return [
    { key: 'session:', label: '5h', group: 'session', percent: 7, resetsAt: '2026-12-08T10:50:00.000Z', severity: 'normal' },
    { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 100, resetsAt: '2026-12-12T06:00:00.000Z', severity: 'normal' },
    { key: 'weekly_scoped:Fable', label: 'Fable', group: 'weekly', percent: 66, resetsAt: '2026-12-13T02:00:00.048574+00:00', severity: 'normal', readingAt: B_MODEL_READ_AT },
  ]
}

/** A's current weekly: 96% used, its reset still ahead. */
export const A_WEEKLY_RESETS = '2026-12-13T02:00:00.000Z'
export function accountABuckets(): UsageBucket[] {
  return [
    { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 96, resetsAt: A_WEEKLY_RESETS, severity: 'normal' },
  ]
}

/** B's held reading as main hands it to the page: an idle account's last
 *  reading, an estimate (its sign-in had lapsed). */
export function accountBUsage(over: Partial<AccountUsage> = {}): AccountUsage {
  return {
    profileId: ACCT_B, email: null, name: 'B', isPrimary: false, active: true,
    status: 'ok', stale: true, estimate: true, buckets: accountBBuckets(), fetchedAt: B_FETCHED_AT, ...over,
  }
}

/** A's reading: a current one. */
export function accountAUsage(over: Partial<AccountUsage> = {}): AccountUsage {
  return {
    profileId: ACCT_A, email: null, name: 'A', isPrimary: false, active: true,
    status: 'ok', stale: true, buckets: accountABuckets(), fetchedAt: Date.parse('2026-12-12T07:00:00.000Z'), ...over,
  }
}

// -- The misfiled frame (F1.1): what the tab sent on 8 Dec --

/** When the frame came. */
export const FRAME_AT = Date.parse('2026-12-08T08:07:00.000Z')
/** B's own weekly window, held then: its reset on 13 Dec. */
export const B_OWN_WEEKLY_RESETS = '2026-12-13T02:00:00.000Z'
/** The frame's windows: another account's, its weekly resetting on 12 Dec. */
export function foreignFrameBuckets(): UsageBucket[] {
  return [
    { key: 'session:', label: '5h', group: 'session', percent: 7, resetsAt: '2026-12-08T10:50:00.000Z', severity: 'normal' },
    { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 100, resetsAt: '2026-12-12T06:00:00.000Z', severity: 'normal' },
  ]
}
