/**
 * The backup a credential rotation triggers makes no file call on the main thread (FRZ40 pull request 2,
 * point (a), 2.1.3-beta.40).
 *
 * The follower (claude-account-identity.ts followCredentialRotation) runs from a 5 s poll. Its backup,
 * backupProfileHomeToCanonical, read the profile's .claude.json (twice: once for the text, once for the
 * email) and the accounts list, then wrote into the identity folder, all on the main thread. One poll
 * waited 22.9 s on 15 Dec 2026 for that folder's rights check; the check moved off the thread earlier,
 * the file calls were still there. The sign-in itself is never read or written: Claude Code keeps it in
 * the account's own folder.
 *
 * backupProfileHomeToCanonicalOffThread does the same job with the same rules:
 *  - the reads are read jobs of the file thread (one read of .claude.json: its text and its email);
 *  - the email guard is the same: a home that names another account than the profile's is not backed up,
 *    an identity-less home never overwrites a profile that has an account, a profile with no account yet
 *    (a first capture) is backed up;
 *  - the write is a save job (offthread-save.ts): staged beside the file, exclusive, owner-only, into the
 *    folder the main process proved, which the thread checks by its file identity at the moment it writes;
 *  - a folder whose proof lapsed while the reads ran is not written to: 'later' (the follower stays armed);
 *  - the reads are two jobs, a stall apart: the sign-in's stamp is looked at again after them, and a
 *    /login that landed between the reads, or a watch that ended, hands nothing over: 'later' (review
 *    round, finding 2);
 *  - a drive or thread that did not answer a read (not taken, an I/O error, no answer in 30 s) is
 *    'unanswered': nothing is saved and NOTHING is done the old way on this thread, which would only
 *    wait for the same drive (review round, finding 3); a file that the drive answered about but this
 *    app may not read is absent as to .claude.json (nothing to back up, as readFileSync's throw was) but
 *    unanswered as to the accounts list (unless it is not there): the guard is not skipped; one too long
 *    is 'nothing', said once;
 *  - the save is a reading, not kept (offthread-save.ts `keep: false`), and carries the owner's `lost`.
 *
 * `deps` carry the saver, the thread, the proof question and the old way, so nothing here writes a file or
 * reads an access list: the account folders are plain temp folders of the test's own, and the saves are
 * recorded. `node:fs` is wrapped to count the main thread's reads of the files named.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

const h = vi.hoisted(() => ({ reads: [] as string[], warns: [] as string[] }))
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  return { ...real, logWarn: (m: string) => { h.warns.push(m) }, logInfo: () => {}, logError: () => {} }
})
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
import type { FileAnswer, FileJob, FileThreads } from '../../../src/main/file-thread'
import { runFileJob } from '../../helpers/in-process-file-threads'

const ID = 'profile-aaa111'
const IS_POSIX = process.platform !== 'win32'
let root = ''
let saves: SaveRequest[] = []

const deps = (over: Partial<NonNullable<Parameters<typeof backupProfileHomeToCanonicalOffThread>[1]>> = {}) => ({
  startsIcacls: () => false,
  save: (r: SaveRequest) => { saves.push(r); return true },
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
  h.reads = []
  h.warns = []
})
afterEach(() => {
  _setRootsForTest(null)
  fs.rmSync(root, { recursive: true, force: true })
})

describe('a rotation backed up off the main thread', () => {
  it('reads the home and the list on the file thread, and saves the account\'s identity, never its sign-in', async () => {
    lay({})
    const json = fs.readFileSync(path.join(home(), '.claude.json'), 'utf8')
    h.reads = []
    const read: string[] = []
    const thread: FileThreads = { submit: (job, done) => { read.push(path.basename(job.file)); done(runFileJob(job)); return true }, shutdown: () => {} }
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => thread }))).toBe('done')
    expect(h.reads, 'no read on the main thread').toEqual([])
    expect(read, 'the sign-in file is not read').toEqual(['.claude.json', 'profiles.json'])
    expect(saves.map((s) => s.file)).toEqual([path.join(getAccountIdentityDir(ID), '.claude.json')])
    expect(saves.map((s) => s.text)).toEqual([json])
    expect(saves.map((s) => s.mode)).toEqual(IS_POSIX ? [0o600] : [null])
    // A reading of a file that others write too: not kept, never replayed at the quit.
    expect(saves.map((s) => s.keep)).toEqual([false])
  })

  it('a token field in the account\'s .claude.json is not in what is saved', async () => {
    lay({ json: JSON.stringify({ oauthAccount: { emailAddress: 'a@x.test', accessToken: 'tok-inline' }, primaryApiKey: 'tok-key' }) })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
    expect(saves).toHaveLength(1)
    expect(JSON.parse(saves[0].text as string)).toEqual({ oauthAccount: { emailAddress: 'a@x.test' } })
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
    expect(saves).toHaveLength(1)
  })

  it('the same email in another letter case or with spaces is the same account', async () => {
    lay({ email: '  A@X.test ' })
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps())).toBe('done')
  })

  it('no .claude.json: nothing to back up; no credentials file: the identity is saved all the same', async () => {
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

  it('a folder whose proof lapsed while the reads ran is not written to: later, nothing saved', async () => {
    lay({})
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ startsIcacls: () => true }))).toBe('later')
    expect(saves).toEqual([])
  })

  it('a drive or thread that did not answer a read is unanswered: nothing saved, nothing read or written the old way on this thread', async () => {
    lay({})
    h.reads = []
    const refusing: FileThreads = { submit: () => false, shutdown: () => {} }
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => refusing }))).toBe('unanswered')
    for (const name of ['EIO', 'EWORKER', 'ETIMEDOUT', 'EBUSY', 'UNKNOWN', 'ENETDOWN']) {
      const failing: FileThreads = { submit: (_j, done) => { done({ kind: 'error', name }); return true }, shutdown: () => {} }
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => failing })), name).toBe('unanswered')
    }
    expect(saves).toEqual([])
    expect(h.reads, 'no file call on this thread for what the drive did not answer').toEqual([])
  })

  it('each of the two reads can be the one that stalls: still unanswered, and nothing is saved', async () => {
    lay({})
    for (let stalled = 0; stalled < 2; stalled++) {
      let n = 0
      const thread: FileThreads = { submit: (job, done) => { if (n++ === stalled) done({ kind: 'error', name: 'EIO' }); else done(runFileJob(job)); return true }, shutdown: () => {} }
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => thread })), `read ${stalled + 1}`).toBe('unanswered')
    }
    expect(saves).toEqual([])
  })

  it('a read that never answers is unanswered after thirty seconds', async () => {
    lay({})
    vi.useFakeTimers()
    try {
      const silent: FileThreads = { submit: () => true, shutdown: () => {} }
      const pending = backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => silent }))
      await vi.advanceTimersByTimeAsync(29_999)
      let settled = false
      void pending.then(() => { settled = true })
      await Promise.resolve()
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toBe('unanswered')
    } finally { vi.useRealTimers() }
    expect(saves).toEqual([])
  })

  const failing = (file: string, name: string): FileThreads => ({ submit: (job, done) => { done(job.file.endsWith(file) ? { kind: 'error', name } : runFileJob(job)); return true }, shutdown: () => {} })

  it('a .claude.json this app may not read is no identity: nothing to back up', async () => {
    lay({})
    for (const name of ['EACCES', 'EPERM', 'ENOENT']) {
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => failing('.claude.json', name) })), name).toBe('nothing')
    }
    expect(saves).toEqual([])
  })

  it('an accounts list the drive answered about but gave no text of, other than not being there, is unanswered: the guard is never skipped for it', async () => {
    lay({ email: 'other@x.test', profileEmail: 'a@x.test' })
    // A list that is not there names no profile (listProfiles did): the backup goes on.
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => failing('profiles.json', 'ENOENT') }))).toBe('done')
    saves = []
    // Any other answer says nothing sure of who the profile is: the home that was switched to another
    // account must not be saved into this profile's identity folder, so nothing is saved and it is asked again.
    for (const name of ['EACCES', 'EPERM', 'ELOOP', 'EINVAL', 'ENAMETOOLONG', 'EISDIR', 'ENOTDIR', 'EFBIG']) {
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => failing('profiles.json', name) })), name).toBe('unanswered')
    }
    expect(saves).toEqual([])
  })

  it('a sign-in file this app may not read changes nothing: it is not read', async () => {
    lay({})
    for (const name of ['EACCES', 'EPERM']) {
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => failing('.credentials.json', name) })), name).toBe('done')
    }
    expect(saves.map((s) => path.basename(s.file))).toEqual(['.claude.json', '.claude.json'])
  })

  it('a file too long for the backup is nothing, said once and without a path', async () => {
    lay({})
    const tooLong: FileThreads = { submit: (_j, done) => { done({ kind: 'toolong', size: 9e9 }); return true }, shutdown: () => {} }
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => tooLong }))).toBe('nothing')
    expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => tooLong }))).toBe('nothing')
    expect(saves).toEqual([])
    expect(h.warns.filter((w) => /larger than the backup takes/.test(w))).toHaveLength(1)
    expect(h.warns.join('\n')).not.toContain(root)
  })

  it('the lost note of the caller travels with the save', async () => {
    lay({})
    const lost = (): void => {}
    await backupProfileHomeToCanonicalOffThread(ID, deps({ lost }))
    expect(saves.map((s) => s.lost)).toEqual([lost])
  })

  describe('the credential stamp is looked at again after the reads', () => {
    /** A thread that holds each job until the test answers it, with the worker's own job function. */
    function held(): { thread: FileThreads; next: () => Promise<FileJob> } {
      const queue: Array<{ job: FileJob; done: (a: FileAnswer) => void }> = []
      return {
        thread: { submit: (job, done) => { queue.push({ job, done }); return true }, shutdown: () => {} },
        next: async () => {
          for (let i = 0; i < 50 && queue.length === 0; i++) await new Promise((r) => setImmediate(r))
          const one = queue.shift()
          if (!one) throw new Error('no job was sent')
          one.done(runFileJob(one.job))
          return one.job
        },
      }
    }
    const credFile = (): string => path.join(home(), '.claude', '.credentials.json')
    const stamp = (): string => String(fs.statSync(credFile()).mtimeMs)
    const login = (): void => {
      // A /login to another account lands between two of the reads: its token, a later stamp.
      fs.writeFileSync(credFile(), '{"claudeAiOauth":{"accessToken":"at-b","refreshToken":"rt-b"}}')
      const later = new Date(Date.now() + 10_000)
      fs.utimesSync(credFile(), later, later)
    }

    it('a /login between the reads hands nothing over: later, no save', async () => {
      lay({})
      const before = stamp()
      const t = held()
      const run = backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => t.thread, confirm: async () => stamp() === before }))
      await t.next() // .claude.json: this account's email
      login()
      await t.next() // the accounts list
      expect(await run).toBe('later')
      expect(saves, 'nothing is written while the sign-in is moving').toEqual([])
    })

    it('the sign-in that stayed as it was is handed over: done, the identity saved', async () => {
      lay({})
      const before = stamp()
      const t = held()
      const run = backupProfileHomeToCanonicalOffThread(ID, deps({ threads: () => t.thread, confirm: async () => stamp() === before }))
      await t.next(); await t.next()
      expect(await run).toBe('done')
      expect(saves).toHaveLength(1)
    })

    it('a caller that says the watch ended (confirm false) hands nothing over either, and the proof is not even asked', async () => {
      lay({})
      let asked = 0
      expect(await backupProfileHomeToCanonicalOffThread(ID, deps({ confirm: async () => false, startsIcacls: () => { asked++; return false } }))).toBe('later')
      expect(saves).toEqual([])
      expect(asked).toBe(0)
    })

    it('nothing awaits between the last look and the hand-over: the confirm is asked once, after the second read', async () => {
      lay({})
      const order: string[] = []
      const thread: FileThreads = { submit: (job, done) => { order.push(`read ${path.basename(job.file)}`); done(runFileJob(job)); return true }, shutdown: () => {} }
      await backupProfileHomeToCanonicalOffThread(ID, deps({
        threads: () => thread,
        confirm: async () => { order.push('confirm'); return true },
        startsIcacls: () => { order.push('proof'); return false },
        save: (r) => { order.push(`save ${path.basename(r.file)}`); saves.push(r); return true },
      }))
      expect(order).toEqual(['read .claude.json', 'read profiles.json', 'confirm', 'proof', 'save .claude.json'])
    })
  })

  it('an invalid profile id backs up nothing and reads nothing', async () => {
    expect(await backupProfileHomeToCanonicalOffThread('../x', deps())).toBe('nothing')
    expect(h.reads).toEqual([])
  })

  it('the save carries the old way for its own file, which writes that file and no other', async () => {
    lay({})
    await backupProfileHomeToCanonicalOffThread(ID, deps())
    expect(saves).toHaveLength(1)
    for (const s of saves) expect(typeof s.now).toBe('function')
    // What each one writes when it is called is held in claude-account-rotation-hardening.test.ts, where
    // the access-list program is a fake (writing into the identity folder asks for its rights).
  })
})

describe('where it is wired', () => {
  const read = (rel: string): string => fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8').replace(/\r\n/g, '\n')
  it('the follower awaits it, stays armed on later, and the quit flushes the identity saves with the config ones', () => {
    const follower = read('src/main/claude-account-identity.ts')
    expect(follower).toMatch(/backupProfileHomeToCanonicalOffThread\(profileId, \{ confirm, lost: again \}\)/)
    expect(follower).toMatch(/if \(outcome === 'later'\) seen\.armed = true/)
    expect(follower).toMatch(/else if \(outcome === 'unanswered'\) again\(\)/)
    expect(read('src/main/config-saves.ts')).toMatch(/written \+= flushIdentitySavesAtQuit\(\)/)
  })
})
