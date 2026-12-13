import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// #202: two profile homes were found signed into the SAME account. That is not
// cosmetic — refreshing in one rotates the OAuth refresh token and invalidates the
// copies in the others, producing exactly the "OAuth session expired and could not
// be refreshed" failures seen in #191.
//
// Crucially, `refreshIdentity` OVERWRITES profiles.json's accountEmail with
// whatever the home reports, so a wrong sign-in silently RELABELS the profile and
// the label-vs-home divergence disappears while the duplication remains. Both
// checks are therefore required, and these tests pin that.

const h = vi.hoisted(() => ({ root: '', profiles: [] as Array<{ id: string; accountEmail: string; active?: boolean }>, warned: [] as string[], listed: 0 }))

vi.mock('../../src/main/account-profiles', () => ({
  getProfileConfigDir: (id: string) => join(h.root, id),
  listProfiles: () => { h.listed++; return h.profiles }
}))
vi.mock('../../src/main/debug-logger', () => ({ logWarn: (m: string) => { h.warned.push(m) } }))

import { readAllProfileAuthInfo, readProfileAuthInfo, signInProblemOf, readClaudeSignInProblem, readClaudeSignInProblems, signedInAsOther } from '../../src/main/account-auth-info'

function seed(
  id: string,
  opts: { oauthEmail?: string; refreshToken?: string; expiresAt?: number; refreshTokenExpiresAt?: number; noCreds?: boolean; rateLimitTier?: unknown; planDisplayName?: unknown; organizationName?: unknown } = {}
): void {
  const home = join(h.root, id)
  mkdirSync(join(home, '.claude'), { recursive: true })
  if (!opts.noCreds) {
    writeFileSync(
      join(home, '.claude', '.credentials.json'),
      JSON.stringify({
        claudeAiOauth: {
          accessToken: 'a'.repeat(20),
          refreshToken: opts.refreshToken ?? 'r'.repeat(20),
          expiresAt: opts.expiresAt ?? 1785800025758,
          refreshTokenExpiresAt: opts.refreshTokenExpiresAt ?? 1787000000000,
          subscriptionType: 'team',
          ...(opts.rateLimitTier !== undefined ? { rateLimitTier: opts.rateLimitTier } : {}),
        }
      })
    )
  }
  if (opts.oauthEmail !== undefined || opts.planDisplayName !== undefined || opts.organizationName !== undefined) {
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ oauthAccount: {
      ...(opts.oauthEmail !== undefined ? { emailAddress: opts.oauthEmail } : {}),
      ...(opts.planDisplayName !== undefined ? { planDisplayName: opts.planDisplayName } : {}),
      ...(opts.organizationName !== undefined ? { organizationName: opts.organizationName } : {}),
    } }))
  }
}

describe('readProfileAuthInfo', () => {
  beforeEach(() => {
    h.root = mkdtempSync(join(tmpdir(), 'auth-info-'))
    h.profiles = []
  })
  afterEach(() => {
    try { rmSync(h.root, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  it('reads both expiries and the subscription tier', () => {
    seed('p1', { oauthEmail: 'a@example.com', expiresAt: 111, refreshTokenExpiresAt: 222 })
    const info = readProfileAuthInfo('p1', 'a@example.com')
    expect(info.credentialsMissing).toBeUndefined()
    expect(info.hasRefreshToken).toBe(true)
    expect(info.expiresAt).toBe(111)
    expect(info.refreshTokenExpiresAt).toBe(222)
    expect(info.subscriptionType).toBe('team')
    expect(info.oauthEmail).toBe('a@example.com')
  })

  // nubbymong/aicc_planning#445 (review F5): the usage tier beside the plan, a
  // raw code (no longer the plan pill since #511); a value that is not a string is none.
  it('reads the usage tier beside the plan, and only a string', () => {
    seed('p1', { rateLimitTier: 'default_claude_max_20x' })
    expect(readProfileAuthInfo('p1').rateLimitTier).toBe('default_claude_max_20x')
    seed('p2', { rateLimitTier: 20 })
    expect(readProfileAuthInfo('p2').rateLimitTier).toBeUndefined()
    seed('p3')
    expect(readProfileAuthInfo('p3').rateLimitTier).toBeUndefined()
  })

  // nubbymong/aicc_planning#511: the plan name the account itself reports, as
  // Claude Code records it beside the email; any name the data carries, read
  // at run time, and nothing that is not a short string.
  it('reads the plan name the account reports, whatever it is, and only a short string', () => {
    seed('p1', { oauthEmail: 'a@example.com', planDisplayName: 'Zephyr Plan 7' })
    expect(readProfileAuthInfo('p1').planDisplayName).toBe('Zephyr Plan 7')
    seed('p2', { planDisplayName: 99 })
    expect(readProfileAuthInfo('p2').planDisplayName).toBeUndefined()
    seed('p3', { planDisplayName: 'x'.repeat(65) })
    expect(readProfileAuthInfo('p3').planDisplayName).toBeUndefined()
    seed('p4', { oauthEmail: 'd@example.com', rateLimitTier: 'default_claude_max_20x' })
    expect(readProfileAuthInfo('p4').planDisplayName).toBeUndefined() // a tier code is not a plan name
  })

  // nubbymong/aicc_planning#499 (F5, F15): the organisation Claude Code
  // records beside the email, for the account's open line; display text under
  // the plan name's shape rule: a string, trimmed, at most 120 characters.
  it('reads the organisation the account belongs to, and only a string of at most 120 characters', () => {
    seed('p1', { oauthEmail: 'a@example.com', organizationName: '  Northwind Research  ' })
    expect(readProfileAuthInfo('p1').organizationName).toBe('Northwind Research')
    seed('p2', { oauthEmail: 'b@example.com', organizationName: 42 })
    expect(readProfileAuthInfo('p2').organizationName).toBeUndefined()
    seed('p3', { oauthEmail: 'c@example.com', organizationName: { name: 'Northwind' } })
    expect(readProfileAuthInfo('p3').organizationName).toBeUndefined()
    seed('p4', { oauthEmail: 'd@example.com', organizationName: 'x'.repeat(121) })
    expect(readProfileAuthInfo('p4').organizationName).toBeUndefined()
    seed('p5', { oauthEmail: 'e@example.com', organizationName: 'y'.repeat(120) })
    expect(readProfileAuthInfo('p5').organizationName).toBe('y'.repeat(120))
    seed('p6', { oauthEmail: 'f@example.com', organizationName: '   ' })
    expect(readProfileAuthInfo('p6').organizationName).toBeUndefined()
    seed('p7', { oauthEmail: 'g@example.com' })
    expect(readProfileAuthInfo('p7').organizationName).toBeUndefined()
  })

  it('flags missing credentials instead of throwing', () => {
    seed('p1', { noCreds: true, oauthEmail: 'a@example.com' })
    expect(readProfileAuthInfo('p1', 'a@example.com').credentialsMissing).toBe(true)
  })

  it('survives an unparseable credentials file', () => {
    const home = join(h.root, 'p1')
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(join(home, '.claude', '.credentials.json'), '{ truncated')
    expect(readProfileAuthInfo('p1').credentialsMissing).toBe(true)
  })

  it('records when the credentials were last written', () => {
    // This is what retires a stale auth failure: signing in rewrites the file, and
    // signing in does not produce a new Insights run to compare against.
    const before = Date.now() - 1000
    seed('p1', { oauthEmail: 'a@example.com' })
    const info = readProfileAuthInfo('p1', 'a@example.com')
    expect(info.credentialsUpdatedAt).toBeGreaterThanOrEqual(before)
    expect(info.credentialsUpdatedAt).toBeLessThanOrEqual(Date.now() + 1000)
  })

  it('reports an absent refresh token distinctly from absent credentials', () => {
    seed('p1', { refreshToken: '' })
    const info = readProfileAuthInfo('p1')
    expect(info.credentialsMissing).toBeUndefined()
    expect(info.hasRefreshToken).toBe(false)
  })
})

describe('readAllProfileAuthInfo identity cross-check', () => {
  beforeEach(() => {
    h.root = mkdtempSync(join(tmpdir(), 'auth-info-'))
    h.profiles = []
  })
  afterEach(() => {
    try { rmSync(h.root, { recursive: true, force: true }) } catch { /* ignore */ }
  })

  it('detects the real contamination: three homes on one account', () => {
    // The observed dev state, with made-up names: two profiles labelled
    // acct01/ops whose homes both report acct03.
    h.profiles = [
      { id: 'acct01', accountEmail: 'acct-01@example.com' },
      { id: 'ops', accountEmail: 'ops@example.com' },
      { id: 'acct02', accountEmail: 'acct-02@example.com' },
      { id: 'acct03', accountEmail: 'acct-03@example.com' }
    ]
    seed('acct01', { oauthEmail: 'acct-03@example.com' })
    seed('ops', { oauthEmail: 'acct-03@example.com' })
    seed('acct02', { oauthEmail: 'acct-02@example.com' })
    seed('acct03', { oauthEmail: 'acct-03@example.com' })

    const infos = readAllProfileAuthInfo()
    const byId = new Map(infos.map((i) => [i.profileId, i]))

    expect(byId.get('acct01')!.identityMismatch).toBe(true)
    expect(byId.get('ops')!.identityMismatch).toBe(true)
    expect(byId.get('acct02')!.identityMismatch).toBe(false)

    // The duplication is the part that actually breaks tokens.
    expect(byId.get('acct01')!.duplicateOfProfileIds?.sort()).toEqual(['acct03', 'ops'])
    expect(byId.get('acct03')!.duplicateOfProfileIds?.sort()).toEqual(['acct01', 'ops'])
    expect(byId.get('acct02')!.duplicateOfProfileIds).toBeUndefined()
  })

  it('still detects duplicates after refreshIdentity has relabelled the profiles', () => {
    // The case a divergence-only check would MISS: profiles.json has been
    // overwritten to match each home, so nothing diverges — yet two profiles are
    // still one account and will keep invalidating each other.
    h.profiles = [
      { id: 'p1', accountEmail: 'shared@example.com' },
      { id: 'p2', accountEmail: 'shared@example.com' }
    ]
    seed('p1', { oauthEmail: 'shared@example.com' })
    seed('p2', { oauthEmail: 'shared@example.com' })

    const infos = readAllProfileAuthInfo()
    expect(infos.every((i) => i.identityMismatch === false)).toBe(true)
    expect(infos[0].duplicateOfProfileIds).toEqual(['p2'])
    expect(infos[1].duplicateOfProfileIds).toEqual(['p1'])
  })

  it('matches identities case-insensitively', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'A@Example.com' },
      { id: 'p2', accountEmail: 'a@example.com' }
    ]
    seed('p1', { oauthEmail: 'A@Example.COM' })
    seed('p2', { oauthEmail: 'a@example.com' })
    const infos = readAllProfileAuthInfo()
    expect(infos[0].duplicateOfProfileIds).toEqual(['p2'])
    expect(infos[0].identityMismatch).toBe(false)
  })

  it('does not pair profiles that merely both lack a home identity', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'a@example.com' },
      { id: 'p2', accountEmail: 'b@example.com' }
    ]
    seed('p1')
    seed('p2')
    const infos = readAllProfileAuthInfo()
    expect(infos.every((i) => i.duplicateOfProfileIds === undefined)).toBe(true)
    // No home identity to compare against, so no mismatch claim either.
    expect(infos.every((i) => i.identityMismatch === undefined)).toBe(true)
  })

  it('returns a row per profile even when a home is entirely missing', () => {
    h.profiles = [{ id: 'ghost', accountEmail: 'g@example.com' }]
    const infos = readAllProfileAuthInfo()
    expect(infos).toHaveLength(1)
    expect(infos[0].credentialsMissing).toBe(true)
  })
})

// nubbymong/aicc_planning#444: the Account usage page asks for a sign-in again
// for a duplicate or wrong-account profile. That stops the account's usage
// read, so a duplicate counts only a twin that can actually spend this
// profile's sign-in: one that is active, holds a sign-in (a refresh token) and
// whose own home is the same account. The panel's wider duplicate warning
// (duplicateOfProfileIds) is unchanged.
describe('signInProblemOf / readClaudeSignInProblem', () => {
  beforeEach(() => {
    h.root = mkdtempSync(join(tmpdir(), 'auth-info-'))
    h.profiles = []
    h.warned.length = 0
  })
  afterEach(() => {
    try { rmSync(h.root, { recursive: true, force: true }) } catch { /* ignore */ }
  })
  const all = (ids: string[]) => new Set(ids)

  it('an active, signed-in twin whose home is the same account is a duplicate, named with the account', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'one@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test' })
    const infos = readAllProfileAuthInfo({ quiet: true })
    expect(signInProblemOf(infos, 'p1', all(['p1', 'p2']))).toEqual({ kind: 'duplicate', account: 'two@example.test', profileIds: ['p2'] })
    expect(signInProblemOf(infos, 'p2', all(['p1', 'p2']))).toEqual({ kind: 'duplicate', account: 'two@example.test', profileIds: ['p1'] })
    expect(readClaudeSignInProblem('p1')).toEqual({ kind: 'duplicate', account: 'two@example.test', profileIds: ['p2'] })
  })

  it('a PARKED twin is not a duplicate: the working account keeps its reading', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test', active: false }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test' })
    expect(readClaudeSignInProblem('p1')).toBeNull()
    // The panel's warning still names it.
    expect(readAllProfileAuthInfo({ quiet: true })[0].duplicateOfProfileIds).toEqual(['p2'])
  })

  it('a SIGNED-OUT twin is not a duplicate, whether its home names the account or only its label does', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' },
      { id: 'p3', accountEmail: 'two@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test', noCreds: true })
    seed('p3', { noCreds: true })
    expect(readClaudeSignInProblem('p1')).toBeNull()
  })

  it('a twin that matches only by its label (its home names no account) is not proof of a duplicate', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2')
    expect(readClaudeSignInProblem('p1')).toBeNull()
  })

  it('a twin whose sign-in holds no refresh token cannot spend this one: not a duplicate', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test', refreshToken: '' })
    expect(readClaudeSignInProblem('p1')).toBeNull()
  })

  it('a profile signed in as a different account than its label is the wrong account, with both named', () => {
    h.profiles = [{ id: 'p1', accountEmail: 'one@example.test' }]
    seed('p1', { oauthEmail: 'other@example.test' })
    expect(readClaudeSignInProblem('p1')).toEqual({ kind: 'wrong-account', signedInAs: 'other@example.test', labelledAs: 'one@example.test' })
  })

  it('a profile on its own account, or one not listed, has no problem', () => {
    h.profiles = [{ id: 'p1', accountEmail: 'one@example.test' }]
    seed('p1', { oauthEmail: 'one@example.test' })
    expect(readClaudeSignInProblem('p1')).toBeNull()
    expect(readClaudeSignInProblem('nope')).toBeNull()
  })

  it('quiet: the check the usage page makes once per account logs nothing; the panel read still warns', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test' })
    readClaudeSignInProblem('p1')
    expect(h.warned).toEqual([])
    readAllProfileAuthInfo()
    expect(h.warned).toHaveLength(1)
  })

  // nubbymong/aicc_planning#509 (review MINOR): the page's pass over every
  // account read the profile list and every profile's sign-in files again for
  // each account. One read now serves the whole pass.
  it('#509: the check for a whole pass reads the profile list and every sign-in once, answers each profile as the one-profile check does, and logs nothing', () => {
    h.profiles = [
      { id: 'p1', accountEmail: 'two@example.test' },
      { id: 'p2', accountEmail: 'two@example.test' },
      { id: 'p3', accountEmail: 'one@example.test' }
    ]
    seed('p1', { oauthEmail: 'two@example.test' })
    seed('p2', { oauthEmail: 'two@example.test' })
    seed('p3', { oauthEmail: 'other@example.test' })
    h.listed = 0
    const lookup = readClaudeSignInProblems()
    const ids = ['p1', 'p2', 'p3', 'nope']
    const answers = ids.map((id) => lookup(id))
    expect(h.listed).toBe(1)
    expect(answers[0]).toEqual({ kind: 'duplicate', account: 'two@example.test', profileIds: ['p2'] })
    expect(answers[2]).toEqual({ kind: 'wrong-account', signedInAs: 'other@example.test', labelledAs: 'one@example.test' })
    expect(answers[3]).toBeNull()
    expect(answers).toEqual(ids.map((id) => readClaudeSignInProblem(id)))
    expect(h.warned).toEqual([])
  })
})

// The sign-in guard (owner, 12 Dec 2026): at the end of a sign-in on this
// computer, the home's identity against the account it was meant for (its
// label as it stood). No label (a new account) or no identity read: nothing
// to compare.
describe('signedInAsOther', () => {
  it('another account than the label: true; the same one in any case: false', () => {
    expect(signedInAsOther('a@corp.example', 'b@corp.example')).toBe(true)
    expect(signedInAsOther('A@Corp.Example', 'a@corp.example')).toBe(false)
  })
  it('no label, or no identity read: never "other"', () => {
    for (const [label, as] of [['', 'b@x.example'], [undefined, 'b@x.example'], ['  ', 'b@x.example'], ['a@x.example', null], ['a@x.example', ''], [null, null]] as const) {
      expect(signedInAsOther(label as never, as as never), `${label} / ${as}`).toBe(false)
    }
  })
})
