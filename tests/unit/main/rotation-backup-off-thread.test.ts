/**
 * The backup a credential rotation triggers makes no file call on the main thread (FRZ40 pull request 2,
 * point (a), 2.1.3-beta.40).
 *
 * The follower (claude-account-identity.ts followCredentialRotation) runs from a 5 s poll. Its backup,
 * backupProfileHomeToCanonical, read the profile's .claude.json (twice: once for the text, once for the
 * email), the accounts list and the credentials, then wrote both into the identity folder, all on the
 * main thread. One poll waited 22.9 s on 15 Dec 2026 for that folder's rights check; the check moved off
 * the thread earlier, the file calls were still there.
 *
 * backupProfileHomeToCanonicalOffThread does the same job with the same rules:
 *  - the reads are read jobs of the file thread (one read of .claude.json: its text and its email);
 *  - the email guard is the same: a home that names another account than the profile's is not backed up,
 *    an identity-less home never overwrites a profile that has an account, a profile with no account yet
 *    (a first capture) is backed up;
 *  - the writes are save jobs (offthread-save.ts): staged beside the file, exclusive, owner-only, into the
 *    folder the main process proved, which the thread checks by its file identity at the moment it writes;
 *  - a folder whose proof lapsed while the reads ran is not written to: 'later' (the follower stays armed);
 *  - what the thread cannot answer (not taken, too big, no answer in time) goes the old way, whole.
 *
 * `deps` carry the saver, the thread, the proof question and the old way, so nothing here writes a file or
 * reads an access list: the account folders are plain temp folders of the test's own, and the saves are
 * recorded. `node:fs` is wrapped to count the main thread's reads of the files named.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

const h = vi.hoisted(() => ({ reads: [] as string[] }))
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const wrapped = {
    ...real,
    readFileSync: (...a: Parameters<typeof real.readFileSync>) => { h.reads.push(String(a[0])); return real.readFileSync(...a) },
  }
  return { ...wrapped, default: wrapped }
})

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { _setRootsForTest, backupProfileHomeToCanonicalOffThread, getAccountIdentityDir, getProfileConfigDir, getProfilesRoot } from '../../../src/main/account-profiles'
import type { SaveRequest } from '../../../src/main/offthread-save'
import type { FileThreads } from '../../../src/main/file-thread'

const ID = 'profile-aaa111'
const IS_POSIX = process.platform !== 'win32'
let root = ''
let saves: SaveRequest[] = []
let fell: string[] = []

const deps = (over: Partial<NonNullable<Parameters<typeof backupProfileHomeToCanonicalOffThread>[1]>> = {}) => ({
  startsIcacls: () => false,
  save: (r: SaveRequest) => { saves.push(r); return true },
  fallback: (id: string) => { fell.push(id) },
  ...over,
})
const home = (): string => getProfileConfigDir(ID)
const claudeJson = (email: string | null): string => JSON.stringify(email ? { oauthAccount: { emailAddress: email }, projects: {} } : { projects: {} })
function lay(opts: { email?: string | null; creds?: string | null; json?: string | null; profileEmail?: string | null | 'absent'; profilesFile?: string | null }): void {
  fs.mkdirSync(path.join(home(), '.claude'), { recursive: true })
  if (opts.json !== null) fs.writeFileSync(path.join(home(), '.claude.json'), opts.json ?? claudeJson(opts.email === undefined ? 'a@x.test' : opts.email))
  if (opts.creds !== null) fs.writeFileSync(path.join(home(), '.claude', '.credentials.json'), opts.creds ?? '{"claudeAiOauth":{"accessToken":"at","refreshToken":"rt"}}')
  const list = opts.profileEmail === 'absent' ? [] : [{ id: ID, name: 'one', ...(opts.profileEmail === null ? {} : { accountEmail: opts.profileEmail ?? 'a@x.test' }) }]
  fs.mkdirSync(getProfilesRoot(), { recursive: true })
  if (opts.profilesFile !== null) fs.writeFileSync(path.join(getProfilesRoot(), 'profiles.json'), opts.profilesFile ?? JSON.stringify({ profiles: list }))
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rot-backup-'))
  _setRootsForTest({ resourcesDir: root, sharedRoot: path.join(root, 'shared') })
  saves = []
  fell = []
  h.reads = []
})
afterEach(() => {
  _setRootsForTest(null)
  fs.rmSync(root, { recursive: true, force: true })
})

describe('a rotation backed up off the main thread', () => {
  it('reads the home and the list on the file thread, and saves both files into the identity folder with the account\'s own text', async () => {
    lay({})
    const json = fs.readFileSync(path.join(home(), '.claude.json'), 'utf8')
    const creds = fs.readFileSync(path.join(home(), '.claude', '.credentials.json'), 'utf8')
    h.reads = []
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    expect(h.reads, 'no read on the main thread').toEqual([])
    expect(saves.map((s) => s.file)).toEqual([path.join(getAccountIdentityDir(ID), '.claude.json'), path.join(getAccountIdentityDir(ID), '.credentials.json')])
    expect(saves.map((s) => s.text)).toEqual([json, creds])
    expect(saves.map((s) => s.mode)).toEqual(IS_POSIX ? [0o600, 0o600] : [null, null])
    expect(fell).toEqual([])
  })

  it('the email guard: another account\'s home is not backed up; an identity-less home never overwrites a profile that has an account; a profile with no account yet is backed up', async () => {
    lay({ email: 'other@x.test' })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('nothing')
    lay({ email: null })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('nothing')
    lay({ json: '{ not json', email: undefined })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('nothing')
    expect(saves).toEqual([])
    lay({ email: 'other@x.test', profileEmail: null })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    expect(saves).toHaveLength(2)
  })

  it('the same email in another letter case or with spaces is the same account', async () => {
    lay({ email: '  A@X.test ' })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
  })

  it('no .claude.json: nothing to back up; no credentials file: only the identity is saved', async () => {
    lay({ json: null })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('nothing')
    expect(saves).toEqual([])
    fs.rmSync(path.join(home(), '.claude', '.credentials.json'), { force: true })
    lay({ creds: null })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    expect(saves.map((s) => path.basename(s.file))).toEqual(['.claude.json'])
  })

  it('an accounts list that is not there, or does not read, names no profile: the guard lets the backup through, as listProfiles did', async () => {
    lay({ profilesFile: null })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    saves = []
    lay({ profilesFile: '{ broken' })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    saves = []
    lay({ profilesFile: JSON.stringify({ profiles: 'no' }) })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
  })

  it('a folder whose proof lapsed while the reads ran is not written to: later, nothing saved, and the old way is not used either', async () => {
    lay({})
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ startsIcacls: () => true }))).toBe('later')
    expect(saves).toEqual([])
    expect(fell).toEqual([])
  })

  it('what the thread cannot answer goes the old way, whole: a thread that does not take the job, an answer that is too long', async () => {
    lay({})
    const refusing: FileThreads = { submit: () => false, shutdown: () => {} }
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => refusing }))).toBe('done')
    expect(fell).toEqual([ID])
    expect(saves).toEqual([])
    const tooLong: FileThreads = { submit: (_j, done) => { done({ kind: 'toolong', size: 9e9 }); return true }, shutdown: () => {} }
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => tooLong }))).toBe('done')
    expect(fell).toEqual([ID, ID])
  })

  it('an invalid profile id backs up nothing and reads nothing', async () => {
    expect(await backupProfileHomeToCanonicalOffThread('../x', deps())).toBe('nothing')
    expect(h.reads).toEqual([])
  })

  it('each save carries the old way for its own file, which writes that file and no other', async () => {
    lay({})
    await backupProfileHomeToCanonicalOffThread(ID, deps())
    expect(saves).toHaveLength(2)
    for (const s of saves) expect(typeof s.now).toBe('function')
  })
})

describe('where it is wired', () => {
  const read = (rel: string): string => fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8').replace(/\r\n/g, '\n')
  it('the follower awaits it, stays armed on later, and the quit flushes the identity saves with the config ones', () => {
    const follower = read('src/main/claude-account-identity.ts')
    expect(follower).toMatch(/backupProfileHomeToCanonicalOffThread\(profileId\)/)
    expect(follower).toMatch(/outcome === 'later' && rotationStampByProfile\.get\(profileId\) === seen\) seen\.armed = true/)
    expect(read('src/main/config-saves.ts')).toMatch(/written \+= flushIdentitySavesAtQuit\(\)/)
  })
})
