/**
 * The folders this run has made owner-only by chmod on POSIX (account-profiles.ts posixHardenedDirs), which a
 * save on the file thread asks about (provenFolderForOffThreadSave) -- FRZ40 pull request 2, review round.
 *
 * The set was described as "small by nature (CONFIG)", but every hardenCredentialDir call adds to it (every
 * profile's .claude folder, every identity folder), and forgetHardenedDir -- which a failed write into a
 * folder calls so the folder is proved again -- did not touch it on POSIX, so a folder that had stopped being
 * owner-only was still answered as proved. Now: forgetHardenedDir deletes the entry (the next save takes the
 * main-thread path, which chmods again), and the set holds at most POSIX_HARDENED_DIRS_MAX folders, the oldest
 * going first (a folder that is gone from it is simply hardened again at its next use).
 *
 * IS_POSIX is read when the module loads, so the platform is set before it is imported; chmodSync is a stub
 * that records (and may be made to fail), the rest of fs is the real one.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

const h = vi.hoisted(() => ({ chmods: [] as string[], failChmod: false }))

vi.mock('fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('fs')>()
  const chmodSync = (p: string, ...rest: unknown[]) => {
    h.chmods.push(String(p))
    if (h.failChmod) throw Object.assign(new Error('not permitted'), { code: 'EPERM' })
    void rest
  }
  return { ...real, chmodSync, default: { ...real, chmodSync } }
})

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
type Profiles = typeof import('../../../src/main/account-profiles')
let ap: Profiles

beforeEach(async () => {
  h.chmods = []
  h.failChmod = false
  Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
  vi.resetModules()
  ap = await import('../../../src/main/account-profiles')
})

afterEach(() => {
  Object.defineProperty(process, 'platform', realPlatform)
  vi.resetModules()
})

describe('posixHardenedDirs', () => {
  it('a folder hardened this run is answered as owner-only, and one never hardened is not', () => {
    expect(ap.hardenCredentialDir('/data/a')).toBe(true)
    expect(ap.provenFolderForOffThreadSave('/data/a')).toEqual({ identity: null, ownerOnly: true })
    expect(ap.provenFolderForOffThreadSave('/data/b')).toBeNull()
  })

  it('forgetHardenedDir drops it: the next save is answered "not proved" and takes the main-thread path', () => {
    ap.hardenCredentialDir('/data/a')
    ap.forgetHardenedDir('/data/a')
    expect(ap.provenFolderForOffThreadSave('/data/a')).toBeNull()
    expect(ap.hardenCredentialDir('/data/a')).toBe(true) // and a chmod proves it again
    expect(ap.provenFolderForOffThreadSave('/data/a')).toEqual({ identity: null, ownerOnly: true })
  })

  it('a chmod that failed leaves nothing proved for the folder', () => {
    ap.hardenCredentialDir('/data/a')
    h.failChmod = true
    expect(ap.hardenCredentialDir('/data/a')).toBe(false)
    expect(ap.provenFolderForOffThreadSave('/data/a')).toBeNull()
  })

  it('holds at most POSIX_HARDENED_DIRS_MAX folders: the oldest goes, the newest stays', () => {
    const max = ap.POSIX_HARDENED_DIRS_MAX
    for (let i = 0; i < max + 10; i++) ap.hardenCredentialDir(`/data/p${i}`)
    expect(ap.provenFolderForOffThreadSave('/data/p0')).toBeNull()
    expect(ap.provenFolderForOffThreadSave('/data/p9')).toBeNull()
    expect(ap.provenFolderForOffThreadSave('/data/p10')).not.toBeNull()
    expect(ap.provenFolderForOffThreadSave(`/data/p${max + 9}`)).not.toBeNull()
  })

  it('hardening a folder again does not take a second place', () => {
    const max = ap.POSIX_HARDENED_DIRS_MAX
    for (let i = 0; i < max; i++) ap.hardenCredentialDir(`/data/p${i}`)
    for (let k = 0; k < 20; k++) ap.hardenCredentialDir('/data/p0')
    expect(ap.provenFolderForOffThreadSave('/data/p0')).not.toBeNull()
    expect(ap.provenFolderForOffThreadSave(`/data/p${max - 1}`)).not.toBeNull()
  })
})
