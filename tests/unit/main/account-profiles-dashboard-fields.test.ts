// [host] 2.1.3-beta.31, lane L1 (plan section
// 3.1): the app's own accounts (profiles.json) take the Accounts dashboard's
// three fields. An account added with no name takes the default name (the
// provider's name and the next number) marked `nameIsDefault`, which a rename
// clears; the throwaway mark and its day are written beside the rename,
// where the record stands.
//
// Not checked here: createProfile and captureDetectedAccount end to end (they
// make a profile home with links: account-profiles.test.ts, a CI suite);
// both name the account through withDefaultName, which is checked here.
//
// Host-safe: only profiles.json in a temp folder of the test's own is written.
// Every program start is refused, no link is made and no access list is read
// or changed.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  const no = (file: unknown) => { throw new Error(`no process in this test: ${String(file)}`) }
  const stubs = { execFileSync: vi.fn(no), execFile: vi.fn(no), spawn: vi.fn(no), spawnSync: vi.fn(no), execSync: vi.fn(no), exec: vi.fn(no), fork: vi.fn(no) }
  return { ...real, ...stubs, default: { ...real, ...stubs } }
})

vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: () => {}, logInfo: () => {}, logError: () => {} }
})

import {
  _setRootsForTest, getProfilesRoot, listProfiles, upsertProfile, setProfileThrowaway, makeProfileActive, withDefaultName,
  ProfilesUnreadableError, PROFILES_PROVIDER_NAME,
} from '../../../src/main/account-profiles'
import { expireProfiles } from '../../../src/main/throwaway-expiry'
import { seedProfiles, failProfileReads } from './profiles-file-helpers'
import type { AccountProfile } from '../../../src/shared/account-types'

const A: AccountProfile = { id: 'profile-a1', name: 'Home', accountEmail: 'a@example.com', createdAt: 1, isPrimary: true }
const B: AccountProfile = { id: 'profile-b2', name: '', accountEmail: 'b@example.com', createdAt: 2 }
const NEW: AccountProfile = { id: 'profile-n9', name: '', accountEmail: '', createdAt: 9 }

let tmp = ''
let file = ''
const realRead = fs.readFileSync

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-dashboard-fields-'))
  _setRootsForTest({ resourcesDir: path.join(tmp, 'resources'), sharedRoot: path.join(tmp, 'shared') })
  file = path.join(getProfilesRoot(), 'profiles.json')
  vi.spyOn(fs, 'symlinkSync').mockImplementation(() => { throw new Error('no link in this test') })
  vi.spyOn(fs, 'linkSync').mockImplementation(() => { throw new Error('no link in this test') })
})
afterEach(() => {
  vi.restoreAllMocks()
  _setRootsForTest(null)
  if (tmp && path.resolve(tmp).startsWith(path.resolve(os.tmpdir()) + path.sep)) fs.rmSync(tmp, { recursive: true, force: true })
  tmp = ''
})

const seed = (profiles: unknown[]): void => { seedProfiles(file, JSON.stringify({ profiles }, null, 2)) }
const named = (...names: string[]) => ({ profiles: names.map((name, i) => ({ id: `profile-x${i}`, name, accountEmail: '', createdAt: i })) })

describe('the default name of an account added with none', () => {
  it("is the provider's name and one more than the accounts listed", () => {
    expect(PROFILES_PROVIDER_NAME).toBe('Claude Code')
    expect(withDefaultName(NEW, named())).toEqual({ ...NEW, name: 'Claude Code 1', nameIsDefault: true })
    expect(withDefaultName(NEW, named('Home', '', 'a', 'b', 'c', 'd', 'e', 'f', 'g')).name).toBe('Claude Code 10')
  })

  it('never repeats a number a default name already uses', () => {
    expect(withDefaultName(NEW, named('Claude Code 7')).name).toBe('Claude Code 8')
    // Only the exact shape counts: "Claude Code 7b" and "My Claude Code 9" are names of the user's own.
    expect(withDefaultName(NEW, named('Claude Code 7b', 'My Claude Code 9', 'x')).name).toBe('Claude Code 4')
  })

  it("keeps a name of the user's own, unmarked; the default sent back unchanged is marked", () => {
    expect(withDefaultName({ ...NEW, name: 'Work' }, named('Home'))).toEqual({ ...NEW, name: 'Work' })
    expect(withDefaultName({ ...NEW, name: 'Claude Code 2' }, named('Home'))).toEqual({ ...NEW, name: 'Claude Code 2', nameIsDefault: true })
  })
})

describe('a rename clears the default mark', () => {
  it('a new name drops nameIsDefault; an edit that keeps the name keeps it', () => {
    seed([A, { ...B, name: 'Claude Code 2', nameIsDefault: true }])
    upsertProfile({ ...B, name: 'Claude Code 2', nameIsDefault: true, active: false })
    expect(listProfiles()[1]).toMatchObject({ name: 'Claude Code 2', nameIsDefault: true, active: false })
    upsertProfile({ ...B, name: 'Side', nameIsDefault: true, active: false })
    expect(listProfiles()[1]).toEqual({ ...B, name: 'Side', active: false })
    expect(listProfiles().map((p) => p.id)).toEqual([A.id, B.id])
  })
})

describe('the throwaway write for an app account (accounts:set-throwaway)', () => {
  it('marks it with its day where it stands, every other account and key as it was', () => {
    seedProfiles(file, JSON.stringify({ future: 1, profiles: [A, B, 'not a profile'] }, null, 2))
    expect(setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2026-12-09' })).toBe(true)
    const disk = JSON.parse(realRead(file, 'utf8') as string)
    expect(disk).toEqual({ future: 1, profiles: [A, { ...B, throwaway: true, throwawayUntil: '2026-12-09' }, 'not a profile'] })
  })

  it('a mark with no day drops the day; clearing the mark drops both', () => {
    seed([A, { ...B, throwaway: true, throwawayUntil: '2026-12-09' }])
    expect(setProfileThrowaway(B.id, { throwaway: true })).toBe(true)
    expect(listProfiles()[1]).toEqual({ ...B, throwaway: true })
    expect(setProfileThrowaway(B.id, { throwaway: false })).toBe(true)
    expect(listProfiles()[1]).toEqual(B)
  })

  it('refuses a day no calendar has and an account that is not listed, writing nothing', () => {
    seed([A, B])
    const before = realRead(file)
    expect(setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2026-02-31' })).toBe(false)
    expect(setProfileThrowaway('profile-zz', { throwaway: true })).toBe(false)
    expect(setProfileThrowaway('../x', { throwaway: true })).toBe(false)
    expect(realRead(file)).toEqual(before)
  })

  // #910: an account its day made inactive comes back once that day no longer
  // stands; one the user made inactive stays so.
  describe('on an account that is inactive', () => {
    const TODAY = '2026-12-28'
    const EXPIRED: AccountProfile = { ...B, active: false, throwaway: true, throwawayUntil: '2026-12-26', throwawayExpiredOn: '2026-12-27' }
    const b2 = () => listProfiles().find((p) => p.id === B.id)!

    it('from its day: clearing the mark makes it active, in the same write, and drops the day that was applied', () => {
      seed([A, EXPIRED])
      expect(setProfileThrowaway(B.id, { throwaway: false }, TODAY)).toBe(true)
      expect(b2()).toEqual({ ...B, active: true })
    })

    it('the day put back after it was lifted is applied again by the next pass', () => {
      seed([A, EXPIRED])
      setProfileThrowaway(B.id, { throwaway: false }, TODAY)
      setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2026-12-26' }, TODAY)
      expect(b2()).not.toHaveProperty('throwawayExpiredOn')
      expect(expireProfiles(listProfiles(), TODAY)).toEqual([B.id])
    })

    it('a day still to come drops the applied day too, on an account made active again since; a day that has passed keeps it', () => {
      const again: AccountProfile = { ...EXPIRED, active: true }
      seed([A, again])
      setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2026-12-27' }, TODAY)
      expect(b2().throwawayExpiredOn).toBe('2026-12-27')
      setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2027-01-02' }, TODAY)
      expect(b2()).toEqual({ ...B, active: true, throwaway: true, throwawayUntil: '2027-01-02' })
    })

    it('from its day: a day that has not passed makes it active; one that has, or none, does not', () => {
      seed([A, EXPIRED])
      setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: '2026-12-27' }, TODAY)
      expect(b2().active).toBe(false)
      setProfileThrowaway(B.id, { throwaway: true }, TODAY)
      expect(b2().active).toBe(false)
      setProfileThrowaway(B.id, { throwaway: true, throwawayUntil: TODAY }, TODAY)
      expect(b2()).toMatchObject({ active: true, throwaway: true, throwawayUntil: TODAY })
    })

    it('by the user, or with no day behind it: the mark changes, the account stays inactive', () => {
      for (const p of [{ ...EXPIRED, inactiveByHand: true }, { ...B, active: false, throwaway: true }] as AccountProfile[]) {
        seed([A, p])
        setProfileThrowaway(B.id, { throwaway: false }, TODAY)
        expect(b2()).toMatchObject({ active: false })
        expect(b2()).not.toHaveProperty('throwaway')
      }
    })
  })

  it('a sign-in to it makes it active where it stands; an active account, an unknown one and a bad id: nothing is written', () => {
    seed([A, { ...B, active: false, inactiveByHand: true, throwaway: true, throwawayUntil: '2026-12-26', throwawayExpiredOn: '2026-12-27' }, NEW])
    expect(makeProfileActive(B.id)).toBe(true)
    expect(listProfiles()).toEqual([A, { ...B, active: true, throwaway: true, throwawayUntil: '2026-12-26', throwawayExpiredOn: '2026-12-27' }, NEW])
    // Its day was applied once: the next pass leaves it active.
    const after = listProfiles()
    expect(expireProfiles(after, '2026-12-29')).toEqual([])
    const before = fs.statSync(file).mtimeMs
    for (const id of [B.id, A.id, 'profile-zz', '../x']) expect(makeProfileActive(id), id).toBe(false)
    expect(fs.statSync(file).mtimeMs).toBe(before)
  })

  it('a sign-in on an account whose day has passed and was not applied yet keeps today as applied, so the next pass leaves it', () => {
    seed([A, { ...B, active: false, throwaway: true, throwawayUntil: '2026-12-26' }])
    expect(makeProfileActive(B.id, '2026-12-28')).toBe(true)
    expect(listProfiles()[1]).toEqual({ ...B, active: true, throwaway: true, throwawayUntil: '2026-12-26', throwawayExpiredOn: '2026-12-28' })
    expect(expireProfiles(listProfiles(), '2026-12-29')).toEqual([])
    // On its day, or before, nothing has passed: the day still applies after it.
    seed([A, { ...B, active: false, throwaway: true, throwawayUntil: '2026-12-28' }])
    expect(makeProfileActive(B.id, '2026-12-28')).toBe(true)
    expect(listProfiles()[1]).not.toHaveProperty('throwawayExpiredOn')
  })

  // Mutation to prove this can fail: leave an active account as it is.
  it('a sign-in after its day, before the pass has made it inactive, leaves it active for good', () => {
    seed([A, { ...B, throwaway: true, throwawayUntil: '2026-12-28' }])
    expect(makeProfileActive(B.id, '2026-12-29')).toBe(false)
    expect(expireProfiles(listProfiles(), '2026-12-29')).toEqual([])
    expect(listProfiles()[1]).toEqual({ ...B, throwaway: true, throwawayUntil: '2026-12-28', throwawayExpiredOn: '2026-12-29' })
    // On its day nothing has passed: nothing is written, and the pass takes it the day after.
    seed([A, { ...B, throwaway: true, throwawayUntil: '2026-12-29' }])
    const before = fs.readFileSync(file, 'utf8')
    expect(makeProfileActive(B.id, '2026-12-29')).toBe(false)
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
    expect(expireProfiles(listProfiles(), '2026-12-30')).toEqual([B.id])
  })

  it('made active on a list that cannot be read: said so, and nothing is written (#910)', () => {
    const before = seedProfiles(file, JSON.stringify({ profiles: [A, { ...B, active: false }] }, null, 2))
    failProfileReads(file, 'EBUSY')
    expect(() => makeProfileActive(B.id)).toThrow(ProfilesUnreadableError)
    vi.restoreAllMocks()
    expect(realRead(file)).toEqual(before)
  })

  it('a list that cannot be read is said so, and nothing is written', () => {
    const before = seedProfiles(file, JSON.stringify({ profiles: [A, B] }, null, 2))
    failProfileReads(file, 'EBUSY')
    expect(() => setProfileThrowaway(B.id, { throwaway: true })).toThrow(ProfilesUnreadableError)
    vi.restoreAllMocks()
    expect(realRead(file)).toEqual(before)
  })
})
