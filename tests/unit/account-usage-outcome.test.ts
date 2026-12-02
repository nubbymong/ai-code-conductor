import { describe, it, expect } from 'vitest'
import { resolveUsageOutcome, type RawResult } from '../../src/main/usage/account-usage'
import { USAGE_DETAIL_RENEWING, USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_EXPIRED, USAGE_DETAIL_NOT_SIGNED_IN, USAGE_DETAIL_WRONG_ACCOUNT, type AccountUsage, type UsageBucket } from '../../src/shared/usage-types'

const base: AccountUsage = {
  profileId: 'p1', email: 'a@b.c', name: 'A', isPrimary: false,
  status: 'error', buckets: [], fetchedAt: 1000,
}
const cachedBucket: UsageBucket = { key: 'session:', label: '5h', group: 'session', percent: 10, resetsAt: '', severity: 'normal' }
const cached = { buckets: [cachedBucket], credits: undefined, fetchedAt: 500 }

const ok = (data: unknown): RawResult => ({ ok: true, data })
const fail = (httpStatus: number | null): RawResult => ({ ok: false, httpStatus, retryAfterMs: null })

describe('resolveUsageOutcome — account panel state matrix', () => {
  it('signed OUT -> needs-login (the ONLY Sign in case)', () => {
    const r = resolveUsageOutcome(base, { signedIn: false, tokenUsable: false }, undefined)
    expect(r.status).toBe('needs-login')
    expect(r.detail).toBe(USAGE_DETAIL_NOT_SIGNED_IN)
  })

  it('signed in + unusable token + no cache -> soft refresh hint, NOT Sign in', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: false }, undefined)
    expect(r.status).toBe('error')
    expect(r.detail).toMatch(/^signed in/)
  })

  it('signed in + unusable token + cache -> stale ok with cached figures', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: false }, cached)
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(true)
    expect(r.buckets).toEqual(cached.buckets)
    expect(r.fetchedAt).toBe(500) // shows the real age of the cached data
  })

  it('signed in + 401 + no cache -> soft refresh hint (never needs-login)', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(401) }, undefined)
    expect(r.status).toBe('error')
    expect(r.detail).toMatch(/^signed in/)
  })

  it('signed in + 401 + cache -> stale ok', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(401) }, cached)
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(true)
  })

  it('signed in + 429-after-retries + no cache -> error HTTP 429', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(429) }, undefined)
    expect(r.status).toBe('error')
    expect(r.detail).toBe('HTTP 429')
  })

  it('signed in + 429 + cache -> stale ok (never blank a working account)', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(429) }, cached)
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(true)
  })

  it('signed in + network error + no cache -> error network', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(null) }, undefined)
    expect(r.status).toBe('error')
    expect(r.detail).toBe('network error')
  })

  it('signed in + success -> fresh ok (not stale), parsed buckets', () => {
    const data = { limits: [{ group: 'session', kind: 'session', percent: 42, resets_at: '', severity: 'normal' }] }
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: ok(data) }, cached)
    expect(r.status).toBe('ok')
    expect(r.stale).toBe(false)
    expect(r.buckets.length).toBe(1)
    expect(r.buckets[0].label).toBe('5h')
    expect(r.buckets[0].percent).toBe(42)
  })
})

describe('resolveUsageOutcome: Sign in again only when the user must sign in', () => {
  // nubbymong/aicc_planning#509: the app renews no sign-in, so nothing it
  // does can find one expired: a lapsed token, or one the usage read refused,
  // keeps the last reading (never Sign in again) until a session opens.
  it('a lapsed or refused token keeps the last reading, never Sign in again', () => {
    for (const r of [
      resolveUsageOutcome(base, { signedIn: true, tokenUsable: false }, cached),
      resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(401) }, cached),
      resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(403) }, cached),
    ]) {
      expect(r.status).toBe('ok')
      expect(r.stale).toBe(true)
      expect(r.buckets).toEqual([cachedBucket])
    }
  })

  it('a duplicate or wrong-account sign-in is needs-login, with its reason', () => {
    const dup = { kind: 'duplicate' as const, account: 'a@b.c', profileIds: ['p2'] }
    const wrong = { kind: 'wrong-account' as const, signedInAs: 'z@b.c', labelledAs: 'a@b.c' }
    expect(resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, signInProblem: dup }, cached)).toMatchObject({ status: 'needs-login', detail: USAGE_DETAIL_DUPLICATE, signInProblem: dup, buckets: [] })
    expect(resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, signInProblem: wrong }, cached)).toMatchObject({ status: 'needs-login', detail: USAGE_DETAIL_WRONG_ACCOUNT, signInProblem: wrong, buckets: [] })
  })

  it('no sign-in at all is still the not-signed-in reason first', () => {
    expect(resolveUsageOutcome(base, { signedIn: false, tokenUsable: false, signInProblem: { kind: 'duplicate', account: 'a@b.c', profileIds: ['p2'] } }, cached).detail).toBe(USAGE_DETAIL_NOT_SIGNED_IN)
  })

  it('a lapsed token with no reading is the signed-in hint, never "open a session"', () => {
    const r = resolveUsageOutcome(base, { signedIn: true, tokenUsable: false }, undefined)
    expect(r.detail).toMatch(/^signed in/)
    expect(r.detail).not.toMatch(/open a session/)
  })

  // nubbymong/aicc_planning#445 (review F6): the renewing hint's detail is one
  // shared constant (since nubbymong/aicc_planning#509 the background check's
  // own record: the page shows no Refreshing state).
  it("the renewing hint's detail is the shared constant, for a lapsed token and a 401 alike", () => {
    expect(resolveUsageOutcome(base, { signedIn: true, tokenUsable: false }, undefined).detail).toBe(USAGE_DETAIL_RENEWING)
    expect(resolveUsageOutcome(base, { signedIn: true, tokenUsable: true, fetch: fail(401) }, undefined).detail).toBe(USAGE_DETAIL_RENEWING)
  })
})

// nubbymong/aicc_planning#444 review P4-1: main and the page share the details
// by constant, so neither can reword one alone.
describe('the needs-login details are the shared constants', () => {
  it('each is a distinct, plain value', () => {
    const all = [USAGE_DETAIL_NOT_SIGNED_IN, USAGE_DETAIL_EXPIRED, USAGE_DETAIL_DUPLICATE, USAGE_DETAIL_WRONG_ACCOUNT, USAGE_DETAIL_RENEWING]
    expect(new Set(all).size).toBe(all.length)
    expect(USAGE_DETAIL_EXPIRED).toBe('session expired')
    expect(USAGE_DETAIL_NOT_SIGNED_IN).toBe('not signed in')
  })
})
