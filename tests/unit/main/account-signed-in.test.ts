// #910: a web sign-in (claude.ai, chatgpt.com) to an inactive account makes it
// active again, only when the email that signed in is the account's own.
// Host-safe: every store is the test's own, in memory.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const stores = vi.hoisted(() => ({
  profiles: [] as Array<{ id: string; accountEmail?: string }>,
  accounts: [] as Array<{ id: string; lifecycle: string; providerLabel?: string }>,
  profile: vi.fn((_id: string) => true),
  registry: vi.fn(async (_id: string) => true),
}))
vi.mock('../../../src/main/account-profiles', () => ({ listProfiles: () => stores.profiles, makeProfileActive: (id: string) => stores.profile(id) }))
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ snapshot: () => ({ accounts: stores.accounts }) }),
  makeRegistryAccountActive: (id: string) => stores.registry(id),
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import { webSignInFinished, signInMatch } from '../../../src/main/account-signed-in'
import { logInfo, logWarn } from '../../../src/main/debug-logger'
import { noteWebSignedIn, onWebSignedIn } from '../../../src/main/account-web/signed-in'

const P = { profileId: 'profile-a1' }
const R = { accountId: 'acct-0123456789abcdef' }

beforeEach(() => {
  stores.profiles = [{ id: P.profileId, accountEmail: 'Me@Example.com' }]
  stores.accounts = [{ id: R.accountId, lifecycle: 'inactive', providerLabel: 'me@example.com' }]
  stores.profile.mockClear()
  stores.registry.mockClear()
  vi.mocked(logInfo).mockClear()
  vi.mocked(logWarn).mockClear()
})
afterEach(() => onWebSignedIn(null))

describe('whose sign-in it was', () => {
  it("by the two emails: the account's own, another's, or not known", () => {
    expect(signInMatch('me@example.com', ' ME@example.com ')).toBe('own')
    expect(signInMatch('me@example.com', 'you@example.com')).toBe('other')
    for (const [own, email] of [[undefined, 'me@example.com'], ['', 'me@example.com'], ['me@example.com', null], ['Work account', 'me@example.com'], ['', '']] as const) {
      expect(signInMatch(own, email), String(own)).toBe('unknown')
    }
  })

  it('folds the letters A to Z only', () => {
    expect(signInMatch('kate@example.com', '\u212Aate@example.com')).toBe('other')
    expect(signInMatch('\u00C4da@example.com', '\u00E4da@example.com')).toBe('other')
    expect(signInMatch('\u00C4DA@example.com', '\u00C4da@EXAMPLE.com')).toBe('own')
  })
})

describe('a web sign-in that finished', () => {
  it("as the account itself: one of the app's own accounts and a registry account are made active", () => {
    expect(webSignInFinished(P, 'me@example.com')).toBe('own')
    expect(stores.profile.mock.calls).toEqual([[P.profileId]])
    expect(webSignInFinished(R, 'me@example.com')).toBe('own')
    expect(stores.registry.mock.calls).toEqual([[R.accountId]])
  })

  it('as somebody else, with no email read, or on an account that is not there: nothing changes', () => {
    for (const owner of [P, R]) {
      expect(webSignInFinished(owner, 'you@example.com')).toBe('other')
      expect(webSignInFinished(owner, null)).toBe('unknown')
    }
    stores.profiles = []
    stores.accounts = []
    for (const owner of [P, R]) expect(webSignInFinished(owner, 'me@example.com')).toBe('unknown')
    expect(stores.profile).not.toHaveBeenCalled()
    expect(stores.registry).not.toHaveBeenCalled()
  })

  it('an active registry account is told of it too, for a throwaway day that has passed; an archived one is left as it is', () => {
    stores.accounts[0].lifecycle = 'archived'
    expect(webSignInFinished(R, 'me@example.com')).toBe('own')
    expect(stores.registry).not.toHaveBeenCalled()
    stores.accounts[0].lifecycle = 'active'
    expect(webSignInFinished(R, 'me@example.com')).toBe('own')
    expect(stores.registry.mock.calls).toEqual([[R.accountId]])
  })

  it('a list that cannot be written never fails the sign-in', () => {
    stores.profile.mockImplementationOnce(() => { throw new Error('unreadable') })
    expect(webSignInFinished(P, 'me@example.com')).toBe('own')
  })

  it('what is logged names the account and the failure by its code or name, never its message or an email', () => {
    stores.profile.mockImplementationOnce(() => { throw Object.assign(new Error('me@example.com at a path'), { code: 'EBUSY' }) })
    webSignInFinished(P, 'me@example.com')
    stores.profile.mockImplementationOnce(() => { throw new RangeError('me@example.com') })
    webSignInFinished(P, 'me@example.com')
    expect(vi.mocked(logWarn).mock.calls.map((c) => c.join(' '))).toEqual([
      `[accounts] ${P.profileId} was not made active after a sign-in: EBUSY`,
      `[accounts] ${P.profileId} was not made active after a sign-in: RangeError`,
    ])
    webSignInFinished(P, 'me@example.com')
    for (const line of [...vi.mocked(logInfo).mock.calls, ...vi.mocked(logWarn).mock.calls]) expect(line.join(' ')).not.toContain('@')
  })
})

describe('the seam', () => {
  it('answers not known with no listener, or one that fails', () => {
    expect(noteWebSignedIn(P, 'me@example.com')).toBe('unknown')
    onWebSignedIn(() => { throw new Error('no') })
    expect(noteWebSignedIn(P, 'me@example.com')).toBe('unknown')
  })

  it('the app sets its listener at start, and each sign-in tells it once its record is written', () => {
    const src = (f: string) => readFileSync(join(__dirname, '../../../src/main', f), 'utf8')
    expect(src('index.ts')).toContain('onWebSignedIn(webSignInFinished)')
    expect(src('index.ts')).toContain('setRegistryInactive: (id) => makeRegistryInactiveForItsDay(id)')
    expect(src('ipc/account-web-handlers.ts')).toMatch(/flushPartitionCookies\([^\n]*\n\s*noteWebSignedIn\(\{ profileId: id \}, state\.session\.accountEmail\)/)
    expect(src('ipc/codex-web-handlers.ts')).toMatch(/flushPartitionCookies\([^\n]*\n\s*noteWebSignedIn\(\{ accountId: el\.id \}, state\.session\.accountEmail\)/)
  })
})
