// A Claude account's sign-in is kept once on this computer: in the account's own
// folder, where Claude Code keeps it. The identity folder inside it holds the
// account's name, email and Claude Code state, never a token.
//
// Each case is one thing that must not break, held together with "no second
// copy". A token is a made-up string, and `tokenFiles` reads every file under the
// accounts folder to say which ones hold it, so a copy under any name is seen.
//
// Host-safe: node:child_process is mocked and every program start throws, so no
// access list is read or changed; the folders are plain temp folders of this
// file. The link cases are in claude-identity-copy-links.test.ts (CI and VM).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('node:child_process', () => {
  const no = (): never => { throw new Error('no process in this test') }
  const stubs = { execFileSync: no, execFile: no, spawn: no, spawnSync: no, execSync: no, exec: no, fork: no }
  return { ...stubs, default: stubs }
})
const h = vi.hoisted(() => ({ lines: [] as string[] }))
vi.mock('../../../src/main/debug-logger', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/debug-logger')>()
  const keep = (m: string): void => { h.lines.push(m) }
  return { ...real, logInfo: keep, logWarn: keep, logError: keep }
})

import * as profiles from '../../../src/main/account-profiles'
import * as identity from '../../../src/main/claude-account-identity'
import { runFirstRunCapture } from '../../../src/main/first-run-accounts'
import type { SaveRequest } from '../../../src/main/offthread-save'
import { backupRealClaudeOnce, removeSnapshotSignIns } from '../../../src/main/claude-backup'

let base = ''
let realHome = ''
let sharedRoot = ''

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vitest-one-copy-'))
  realHome = path.join(base, 'home')
  sharedRoot = path.join(realHome, '.claude')
  fs.mkdirSync(path.join(base, 'resources'), { recursive: true })
  fs.mkdirSync(sharedRoot, { recursive: true })
  profiles._setRootsForTest({ resourcesDir: path.join(base, 'resources'), sharedRoot })
  identity._resetClaudeAccounts()
  h.lines.length = 0
})
afterEach(() => {
  vi.restoreAllMocks()
  identity._resetClaudeAccounts()
  profiles._setRootsForTest(null)
  fs.rmSync(base, { recursive: true, force: true })
})

const idJson = (email: string): string => JSON.stringify({ oauthAccount: { emailAddress: email }, projects: { '/work': { hasTrustDialogAccepted: true } } })
const credJson = (token: string, expiresAt = 1000): string => JSON.stringify({ claudeAiOauth: { accessToken: `${token}-access`, refreshToken: token, expiresAt } })
const homeOf = (id: string): string => profiles.getProfileConfigDir(id)
const ownCred = (id: string): string => path.join(homeOf(id), '.claude', '.credentials.json')
const copyOf = (id: string): string => path.join(profiles.getAccountIdentityDir(id), '.credentials.json')
const identityFile = (id: string): string => path.join(profiles.getAccountIdentityDir(id), '.claude.json')
const emailIn = (file: string): string => (JSON.parse(fs.readFileSync(file, 'utf8')) as { oauthAccount: { emailAddress: string } }).oauthAccount.emailAddress

/** What a sign-in in the account's folder writes: its identity and its sign-in. */
function signIn(id: string, email: string, token: string, expiresAt?: number): void {
  fs.mkdirSync(path.join(homeOf(id), '.claude'), { recursive: true })
  fs.writeFileSync(path.join(homeOf(id), '.claude.json'), idJson(email))
  fs.writeFileSync(ownCred(id), credJson(token, expiresAt))
}
/** A listed account, signed in. */
function account(email: string, token: string): string {
  const p = profiles.createProfile(email)
  profiles.upsertProfile({ ...p, accountEmail: email })
  signIn(p.id, email, token)
  return p.id
}
/** What an earlier version kept beside an account: the identity and a second copy of the sign-in. */
function plantCopy(id: string, token: string, email = 'a@example.test'): void {
  fs.mkdirSync(profiles.getAccountIdentityDir(id), { recursive: true })
  fs.writeFileSync(identityFile(id), idJson(email))
  fs.writeFileSync(copyOf(id), credJson(token))
}
/** Every file under `root`, links not followed, by path relative to it. */
function filesUnder(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string): void => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const st = fs.lstatSync(full)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) walk(full)
      else out.set(path.relative(root, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8'))
    }
  }
  if (fs.existsSync(root)) walk(root)
  return out
}
/** The files under the accounts folder that hold `token`. */
const tokenFiles = (token: string): string[] => [...filesUnder(profiles.getProfilesRoot())].filter(([, text]) => text.includes(token)).map(([rel]) => rel).sort()
const onlyOwn = (id: string): string[] => [`${id}/.claude/.credentials.json`]
const signedIn = (id: string): boolean => profiles.readProfileCredentialStamp(id).signedIn

describe('nothing the app runs takes a sign-in out of a stored copy', () => {
  it('with a copy holding another sign-in beside an account, and the account folder without its own, the copy goes nowhere', async () => {
    const id = account('me@example.test', 'tok-own')
    profiles.setPrimaryProfile(id)
    fs.writeFileSync(path.join(realHome, '.claude.json'), idJson('me@example.test'))
    plantCopy(id, 'tok-stored', 'me@example.test') // and this computer has no sign-in of its own
    fs.rmSync(ownCred(id)) // the worst case: the stored copy is the newest sign-in the app has

    runFirstRunCapture()
    profiles.cleanupSessionHomes()
    profiles.syncPrimaryCredentialsWithGlobal()
    expect(profiles.restoreProfileIdentityFromCanonical(id)).toBe(true)
    profiles.captureDetectedAccount(id)
    await profiles.backupProfileHomeToCanonicalOffThread(id, { startsIcacls: () => false })
    profiles.backupProfileHomeToCanonical(id)

    const holding = [...filesUnder(base)].filter(([, text]) => text.includes('tok-stored')).map(([rel]) => rel)
    // The copy itself may be written over; its sign-in is never anywhere else.
    expect(holding.filter((rel) => rel !== `resources/account-profiles/${id}/identity/.credentials.json`)).toEqual([])
  })
})

describe('one sign-in per account, and everything an account does still works', () => {
  it('adding an account: the sign-in of this computer taken in keeps it in the account folder only', () => {
    fs.writeFileSync(path.join(realHome, '.claude.json'), idJson('me@example.test'))
    fs.writeFileSync(path.join(sharedRoot, '.credentials.json'), credJson('tok-own'))

    const p = profiles.captureGlobalLogin()!
    expect(signedIn(p.id)).toBe(true)
    expect(profiles.readCanonicalIdentityEmail(p.id)).toBe('me@example.test')
    expect(tokenFiles('tok-own')).toEqual(onlyOwn(p.id))
  })

  it('/login to another account inside a session: the new account is added, the first keeps its name and email, and no sign-in is copied', () => {
    const a = account('a@example.test', 'tok-a')
    profiles.backupProfileHomeToCanonical(a)
    signIn(a, 'b@example.test', 'tok-b') // the /login writes into the same account folder

    const added = profiles.captureDetectedAccount(a)!
    expect(profiles.restoreProfileIdentityFromCanonical(a)).toBe(true)

    expect(emailIn(path.join(homeOf(a), '.claude.json'))).toBe('a@example.test')
    expect(signedIn(a)).toBe(false) // shows Sign in, as before
    expect(signedIn(added.id)).toBe(true)
    expect(profiles.readCanonicalIdentityEmail(added.id)).toBe('b@example.test')
    expect(tokenFiles('tok-a')).toEqual([])
    expect(tokenFiles('tok-b')).toEqual(onlyOwn(added.id))
  })

  it('signing out: the account keeps its name and email, and no sign-in is left anywhere', () => {
    const id = account('a@example.test', 'tok-a')
    profiles.backupProfileHomeToCanonical(id) // a session's end
    fs.rmSync(ownCred(id)) // /logout inside a session: Claude Code removes its own file
    profiles.backupProfileHomeToCanonical(id)

    expect(tokenFiles('tok-a')).toEqual([])
    expect(profiles.readCanonicalIdentityEmail(id)).toBe('a@example.test')
    expect(profiles.listProfiles().find((p) => p.id === id)?.accountEmail).toBe('a@example.test')
    expect(profiles.removeProfileIdentityCredentials(id)).toBe(true)
  })

  it('the first account and this computer\'s own sign-in still follow each other, with no copy', () => {
    const id = account('me@example.test', 'tok-old')
    profiles.setPrimaryProfile(id)
    fs.writeFileSync(path.join(realHome, '.claude.json'), idJson('me@example.test'))
    fs.writeFileSync(path.join(sharedRoot, '.credentials.json'), credJson('tok-outside', 9000))

    expect(profiles.syncPrimaryCredentialsWithGlobal()).toBe('global->profile')
    expect(tokenFiles('tok-outside')).toEqual(onlyOwn(id))

    signIn(id, 'me@example.test', 'tok-inside', 20_000)
    expect(profiles.syncPrimaryCredentialsWithGlobal()).toBe('profile->global')
    expect(fs.readFileSync(path.join(sharedRoot, '.credentials.json'), 'utf8')).toContain('tok-inside')
    expect(tokenFiles('tok-inside')).toEqual(onlyOwn(id))
  })

  it('switching account carries the conversation; both accounts stay signed in and no sign-in is copied', () => {
    const a = account('a@example.test', 'tok-a')
    const b = account('b@example.test', 'tok-b')
    const talk = (id: string): string => path.join(homeOf(id), '.claude', 'projects', 'work', 'talk.jsonl')
    fs.mkdirSync(path.dirname(talk(a)), { recursive: true })
    fs.writeFileSync(talk(a), '{"type":"user"}\n')
    identity.captureClaudeAccount('s1', a)

    profiles.backupProfileHomeToCanonical(a) // the old launch ends
    identity.captureClaudeAccount('s1', b) // the same tab starts under the other account

    expect(identity.getClaudeAccount('s1')).toBe('b@example.test')
    expect(fs.readFileSync(talk(b), 'utf8')).toBe('{"type":"user"}\n')
    expect([signedIn(a), signedIn(b)]).toEqual([true, true])
    expect(tokenFiles('tok-a')).toEqual(onlyOwn(a))
    expect(tokenFiles('tok-b')).toEqual(onlyOwn(b))
  })

  it('the identity copy is written without any token field', () => {
    const id = account('a@example.test', 'tok-a')
    fs.writeFileSync(path.join(homeOf(id), '.claude.json'), JSON.stringify({
      oauthAccount: { emailAddress: 'a@example.test', accessToken: 'tok-inline' },
      primaryApiKey: 'tok-key',
      mcpServers: { thing: { env: { THING_TOKEN: 'tok-env' } } },
      projects: { '/work': { hasTrustDialogAccepted: true } },
    }))
    profiles.backupProfileHomeToCanonical(id)
    const kept = fs.readFileSync(identityFile(id), 'utf8')
    for (const t of ['tok-inline', 'tok-key', 'tok-env']) expect(kept).not.toContain(t)
    expect(JSON.parse(kept)).toMatchObject({ oauthAccount: { emailAddress: 'a@example.test' }, projects: { '/work': { hasTrustDialogAccepted: true } } })
  })
})

describe('the start removes the copies an earlier version kept', () => {
  it('every account stays signed in across the update, the one with a session open and the closed one', async () => {
    const open = account('a@example.test', 'tok-open')
    const closed = account('b@example.test', 'tok-closed')
    plantCopy(open, 'tok-open', 'a@example.test')
    plantCopy(closed, 'tok-closed', 'b@example.test')
    identity.captureClaudeAccount('s-open', open)
    const before = [open, closed].map((id) => fs.readFileSync(ownCred(id), 'utf8'))

    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 2, rewritten: 0, left: 0 })

    expect([open, closed].map((id) => fs.readFileSync(ownCred(id), 'utf8'))).toEqual(before)
    expect([signedIn(open), signedIn(closed)]).toEqual([true, true])
    expect([profiles.readCanonicalIdentityEmail(open), profiles.readCanonicalIdentityEmail(closed)]).toEqual(['a@example.test', 'b@example.test'])
    // The open session goes on: its rotation's backup and its exit's write no copy.
    expect(await profiles.backupProfileHomeToCanonicalOffThread(open, { startsIcacls: () => false })).toBe('done')
    profiles.backupProfileHomeToCanonical(open)
    expect(tokenFiles('tok-open')).toEqual(onlyOwn(open))
    expect(tokenFiles('tok-closed')).toEqual(onlyOwn(closed))
  })

  it('an account whose own sign-in file is gone reads signed out before and after: nothing in the app signs it in from a stored copy', async () => {
    const id = account('a@example.test', 'tok-a')
    plantCopy(id, 'tok-only', 'a@example.test')
    fs.rmSync(ownCred(id))
    expect(signedIn(id)).toBe(false)
    // The one restore the app runs puts the identity back and no sign-in.
    expect(profiles.restoreProfileIdentityFromCanonical(id)).toBe(true)
    expect(fs.existsSync(ownCred(id))).toBe(false)

    await profiles.removeStoredSignInCopies()
    expect(signedIn(id)).toBe(false)
    expect(tokenFiles('tok-only')).toEqual([])
    expect(profiles.readCanonicalIdentityEmail(id)).toBe('a@example.test')
  })

  it('removes those files and nothing else, from listed accounts and from a folder no longer listed', async () => {
    const a = account('a@example.test', 'tok-a')
    const b = account('b@example.test', 'tok-b')
    plantCopy(a, 'tok-a')
    const unlisted = 'profile-zzz999-abcdef'
    plantCopy(unlisted, 'tok-gone')
    // Not an account folder: left alone.
    const other = path.join(profiles.getProfilesRoot(), '.owner-only-ready', 'identity')
    fs.mkdirSync(other, { recursive: true })
    fs.writeFileSync(path.join(other, '.credentials.json'), 'not an account')
    // A file where the identity folder should be: nothing to remove, nothing thrown.
    fs.writeFileSync(profiles.getAccountIdentityDir(b), 'not a folder')
    const before = filesUnder(base)

    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 2, rewritten: 0, left: 0 })

    const after = filesUnder(base)
    const gone = [...before.keys()].filter((k) => !after.has(k)).sort()
    expect(gone).toEqual([a, unlisted].map((id) => `resources/account-profiles/${id}/identity/.credentials.json`).sort())
    expect([...after.keys()].filter((k) => !before.has(k))).toEqual([])
    for (const [k, v] of after) expect(v, k).toBe(before.get(k))
  })

  it('a copy that cannot be removed is left for the next start and stops nothing', async () => {
    const a = account('a@example.test', 'tok-a')
    const b = account('b@example.test', 'tok-b')
    plantCopy(a, 'tok-a')
    plantCopy(b, 'tok-b')
    const real = fs.rmSync.bind(fs)
    const held = vi.spyOn(fs, 'rmSync').mockImplementation(((p: fs.PathLike, o?: fs.RmOptions) => {
      if (String(p) === copyOf(a)) throw Object.assign(new Error('held'), { code: 'EPERM' })
      return real(p, o)
    }) as typeof fs.rmSync)

    h.lines.length = 0
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 1, rewritten: 0, left: 1 })
    // One line for all of it, with counts: no line of its own for the one that stayed, and no path or account.
    expect(h.lines).toHaveLength(1)
    expect(h.lines[0]).toContain('removed 1 ')
    expect(h.lines[0]).toContain('1 could not be done')
    for (const named of [a, b, base]) expect(h.lines[0]).not.toContain(named)
    expect(fs.existsSync(copyOf(b))).toBe(false)
    held.mockRestore()
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 1, rewritten: 0, left: 0 })
    expect(fs.existsSync(copyOf(a))).toBe(false)
  })

  it('says it in one line with counts and no path or account; with nothing to do it says nothing', async () => {
    const a = account('a@example.test', 'tok-a')
    plantCopy(a, 'tok-a')
    h.lines.length = 0
    await profiles.removeStoredSignInCopies()
    expect(h.lines).toHaveLength(1)
    expect(h.lines[0]).toContain('removed 1 ')
    expect(h.lines[0]).not.toContain(base)
    expect(h.lines[0]).not.toContain(a)
    expect(h.lines[0]).not.toContain('tok-')
    h.lines.length = 0
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(h.lines).toEqual([])
  })

  it('a copy an older version run afterwards makes again goes at the next start; with no accounts folder there is nothing to do', async () => {
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 0, rewritten: 0, left: 0 })
    const a = account('a@example.test', 'tok-a')
    plantCopy(a, 'tok-a')
    await profiles.removeStoredSignInCopies()
    plantCopy(a, 'tok-a') // the older version's next backup
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 1, rewritten: 0, left: 0 })
    // What an older version reads is there: the identity, and the account folder's own sign-in.
    expect(emailIn(identityFile(a))).toBe('a@example.test')
    expect(signedIn(a)).toBe(true)
  })
})

/** What an earlier version wrote into the identity folder: the file as Claude Code had it, token fields and all. */
function plantOldIdentity(id: string, email = 'a@example.test'): string {
  fs.mkdirSync(profiles.getAccountIdentityDir(id), { recursive: true })
  const text = JSON.stringify({
    oauthAccount: { emailAddress: email },
    primaryApiKey: 'tok-key',
    mcpServers: { thing: { env: { THING_TOKEN: 'tok-env' } } },
    projects: { '/work': { hasTrustDialogAccepted: true } },
  }, null, 2)
  fs.writeFileSync(identityFile(id), text)
  return text
}
/** The start's write made on this thread, so a case reads it at once: the folder proven, the text saved. */
const here = { prove: async (): Promise<boolean> => true, save: (r: SaveRequest): boolean => r.now(r.text) }

describe('the start writes an older identity file again without its token fields', () => {
  it('a signed-out account with an older identity file holds no token field after the start, and its email still reads', async () => {
    const id = account('a@example.test', 'tok-a')
    plantOldIdentity(id)
    // Signed out before the update: no account in its own identity file, so no backup ever writes the copy.
    fs.writeFileSync(path.join(homeOf(id), '.claude.json'), JSON.stringify({ projects: {} }))
    fs.rmSync(ownCred(id))

    expect(await profiles.removeStoredSignInCopies(here)).toEqual({ removed: 0, rewritten: 1, left: 0 })

    const kept = fs.readFileSync(identityFile(id), 'utf8')
    expect(kept).not.toContain('tok-')
    expect(JSON.parse(kept).projects).toEqual({ '/work': { hasTrustDialogAccepted: true } })
    expect(profiles.readCanonicalIdentityEmail(id)).toBe('a@example.test')
    // The next start finds nothing to do, and proves no folder for it.
    const prove = vi.fn(async () => true)
    expect(await profiles.removeStoredSignInCopies({ ...here, prove })).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(prove).not.toHaveBeenCalled()
  })

  it('an identity file with no token field is not touched, and no folder is proven for it', async () => {
    const id = account('a@example.test', 'tok-a')
    fs.mkdirSync(profiles.getAccountIdentityDir(id), { recursive: true })
    const text = JSON.stringify({ oauthAccount: { emailAddress: 'a@example.test' }, projects: {} }, null, 2)
    fs.writeFileSync(identityFile(id), text)
    const prove = vi.fn(async () => true)
    expect(await profiles.removeStoredSignInCopies({ ...here, prove })).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(prove).not.toHaveBeenCalled()
    expect(fs.readFileSync(identityFile(id), 'utf8')).toBe(text)
  })

  it('the calling thread writes nothing: the folder is proven first, then the text is handed to the save', async () => {
    const id = account('a@example.test', 'tok-a')
    const planted = plantOldIdentity(id)
    const order: string[] = []
    const saves: SaveRequest[] = []
    await profiles.removeStoredSignInCopies({
      prove: async (p) => { order.push(`prove ${p}`); return true },
      save: (r) => { order.push('save'); saves.push(r); return true },
    })
    expect(order).toEqual([`prove ${id}`, 'save'])
    expect(fs.readFileSync(identityFile(id), 'utf8')).toBe(planted)
    expect(saves[0].file).toBe(identityFile(id))
    expect(saves[0].keep).toBe(false)
    expect(saves[0].text).not.toContain('tok-')
  })

  it('a folder that cannot be shown owner-only is left for the next start, and the others are still done', async () => {
    const a = account('a@example.test', 'tok-a')
    const b = account('b@example.test', 'tok-b')
    const planted = plantOldIdentity(a)
    plantOldIdentity(b, 'b@example.test')
    expect(await profiles.removeStoredSignInCopies({ ...here, prove: async (p) => p !== a })).toEqual({ removed: 0, rewritten: 1, left: 1 })
    expect(fs.readFileSync(identityFile(a), 'utf8')).toBe(planted)
    expect(fs.readFileSync(identityFile(b), 'utf8')).not.toContain('tok-')
  })

  // Mutation to prove this can fail: count the file as rewritten whether or not the save was lost.
  it('a save that is lost as it is handed over leaves the account counted as left', async () => {
    const id = account('a@example.test', 'tok-a')
    const planted = plantOldIdentity(id)
    const lost = (r: SaveRequest): boolean => { r.lost?.(); return true }
    expect(await profiles.removeStoredSignInCopies({ ...here, save: lost })).toEqual({ removed: 0, rewritten: 0, left: 1 })
    expect(fs.readFileSync(identityFile(id), 'utf8')).toBe(planted)
  })

  it('a file that is not JSON is written again as an empty object', async () => {
    const id = account('a@example.test', 'tok-a')
    fs.mkdirSync(profiles.getAccountIdentityDir(id), { recursive: true })
    fs.writeFileSync(identityFile(id), '{"primaryApiKey":"tok-torn')
    expect(await profiles.removeStoredSignInCopies(here)).toEqual({ removed: 0, rewritten: 1, left: 0 })
    expect(fs.readFileSync(identityFile(id), 'utf8')).toBe('{}')
  })

  it.each(['identity folder', 'identity file'])('never through a link: an %s that reads as one is not read or written', async (which) => {
    const id = account('a@example.test', 'tok-a')
    const planted = plantOldIdentity(id)
    const linked = which === 'identity folder' ? profiles.getAccountIdentityDir(id) : identityFile(id)
    const real = fs.promises.lstat.bind(fs.promises)
    // A link is simulated by what lstat reports (the real ones: claude-identity-copy-links.test.ts).
    vi.spyOn(fs.promises, 'lstat').mockImplementation((async (p: fs.PathLike) => String(p) === linked
      ? { isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true } as fs.Stats
      : real(p)) as typeof fs.promises.lstat)
    const prove = vi.fn(async () => true)
    expect(await profiles.removeStoredSignInCopies({ ...here, prove })).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(prove).not.toHaveBeenCalled()
    expect(fs.readFileSync(identityFile(id), 'utf8')).toBe(planted)
  })
})

describe('the one-time snapshot of this computer\'s settings holds no sign-in', () => {
  const resources = (): string => path.join(base, 'resources')
  const snapshotDir = (name = 'initial'): string => path.join(resources(), 'claude-config-backups', name)
  /** This computer's own Claude Code, signed in, with a settings file; answers its sign-in file. */
  function ownSignIn(): string {
    fs.writeFileSync(path.join(realHome, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'me@example.test' }, primaryApiKey: 'tok-key' }))
    fs.writeFileSync(path.join(sharedRoot, '.credentials.json'), credJson('tok-own'))
    fs.writeFileSync(path.join(sharedRoot, 'settings.json'), '{"model":"x"}')
    return path.join(sharedRoot, '.credentials.json')
  }
  /** A snapshot as an earlier version made it: the sign-in file beside the settings. */
  function earlierSnapshot(name: string): void {
    fs.mkdirSync(path.join(snapshotDir(name), '.claude'), { recursive: true })
    fs.writeFileSync(path.join(snapshotDir(name), '.claude.json'), '{"oauthAccount":{"emailAddress":"me@example.test"}}')
    fs.writeFileSync(path.join(snapshotDir(name), '.claude', '.credentials.json'), credJson('tok-old'))
    fs.writeFileSync(path.join(snapshotDir(name), '.claude', 'settings.json'), '{}')
  }
  const signInOf = (name: string): string => path.join(snapshotDir(name), '.claude', '.credentials.json')
  const startRemoval = (): ReturnType<typeof profiles.removeStoredSignInCopies> =>
    profiles.removeStoredSignInCopies({ alsoRemove: () => removeSnapshotSignIns(resources()) })

  it('a new snapshot leaves the sign-in file out and holds the identity file without token fields', () => {
    const own = ownSignIn()
    const dest = backupRealClaudeOnce({ homeDir: realHome, resourcesDir: resources() })!
    expect(dest).toBe(snapshotDir())
    expect(fs.existsSync(signInOf('initial'))).toBe(false)
    expect(fs.readFileSync(path.join(dest, '.claude', 'settings.json'), 'utf8')).toBe('{"model":"x"}')
    expect([...filesUnder(dest).values()].filter((text) => text.includes('tok-'))).toEqual([])
    expect(JSON.parse(fs.readFileSync(path.join(dest, '.claude.json'), 'utf8')).oauthAccount.emailAddress).toBe('me@example.test')
    expect(JSON.parse(fs.readFileSync(path.join(dest, '.backup-complete.json'), 'utf8')).present.sort()).toEqual(['.claude.json', '.claude/settings.json'])
    expect(fs.readFileSync(own, 'utf8')).toBe(credJson('tok-own'))
  })

  it('the start removes the sign-in file from an earlier snapshot and from a left-over one, and nothing else', async () => {
    ownSignIn()
    earlierSnapshot('initial')
    earlierSnapshot('initial.tmp')
    const before = filesUnder(base)
    expect(await startRemoval()).toEqual({ removed: 2, rewritten: 0, left: 0 })
    const after = filesUnder(base)
    expect([...before.keys()].filter((k) => !after.has(k)).sort())
      .toEqual(['initial', 'initial.tmp'].map((name) => `resources/claude-config-backups/${name}/.claude/.credentials.json`).sort())
    for (const [k, v] of after) expect(v, k).toBe(before.get(k))
    expect(await startRemoval()).toEqual({ removed: 0, rewritten: 0, left: 0 })
  })

  it('this computer\'s own sign-in file is never opened for writing, moved or removed', async () => {
    const own = ownSignIn()
    earlierSnapshot('initial.tmp')
    const stamp = fs.statSync(own).mtimeMs
    const touched: string[] = []
    const watch = <T extends object>(on: T, name: keyof T, at: number[]): void => {
      const real = (on[name] as (...a: unknown[]) => unknown).bind(on)
      vi.spyOn(on as Record<string, (...a: unknown[]) => unknown>, name as string).mockImplementation((...a: unknown[]) => {
        if (at.some((i) => path.resolve(String(a[i])) === path.resolve(own))) touched.push(String(name))
        return real(...a)
      })
    }
    for (const name of ['writeFileSync', 'openSync', 'rmSync', 'unlinkSync', 'truncateSync', 'chmodSync'] as const) watch(fs, name, [0])
    watch(fs, 'renameSync', [0, 1])
    watch(fs, 'copyFileSync', [1])
    for (const name of ['writeFile', 'open', 'rm', 'unlink', 'truncate', 'chmod'] as const) watch(fs.promises, name, [0])
    watch(fs.promises, 'rename', [0, 1])

    backupRealClaudeOnce({ homeDir: realHome, resourcesDir: resources() })
    await startRemoval()

    vi.restoreAllMocks()
    expect(touched).toEqual([])
    expect(fs.readFileSync(own, 'utf8')).toBe(credJson('tok-own'))
    expect(fs.statSync(own).mtimeMs).toBe(stamp)
  })

  it('a sign-in file of the snapshot that cannot be removed is left for the next start, and counted', async () => {
    earlierSnapshot('initial')
    vi.spyOn(fs.promises, 'unlink').mockRejectedValue(Object.assign(new Error('held'), { code: 'EPERM' }))
    expect(await startRemoval()).toEqual({ removed: 0, rewritten: 0, left: 1 })
    expect(fs.existsSync(signInOf('initial'))).toBe(true)
  })

  it.each(['claude-config-backups', 'initial', '.claude'])('never through a link: the %s folder reading as one keeps the file where it is', async (which) => {
    earlierSnapshot('initial')
    const linked = which === 'claude-config-backups' ? path.join(resources(), which) : which === 'initial' ? snapshotDir() : path.join(snapshotDir(), which)
    const real = fs.promises.lstat.bind(fs.promises)
    // Simulated by what lstat reports (a real one: claude-backup.test.ts).
    vi.spyOn(fs.promises, 'lstat').mockImplementation((async (p: fs.PathLike) => String(p) === linked
      ? { isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true } as fs.Stats
      : real(p)) as typeof fs.promises.lstat)
    expect(await removeSnapshotSignIns(resources())).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(fs.existsSync(signInOf('initial'))).toBe(true)
  })

  const identityOf = (name = 'initial'): string => path.join(snapshotDir(name), '.claude.json')
  /** A snapshot whose identity file an earlier version took as Claude Code had it, token fields and all. */
  function olderIdentityIn(name: string): string {
    earlierSnapshot(name)
    const text = JSON.stringify({ oauthAccount: { emailAddress: 'me@example.test' }, primaryApiKey: 'tok-old-key', projects: {} }, null, 2)
    fs.writeFileSync(identityOf(name), text)
    return text
  }
  const rewrite = (over: Partial<typeof here> = {}): ReturnType<typeof removeSnapshotSignIns> => removeSnapshotSignIns(resources(), { ...here, ...over })

  it('the start writes an earlier snapshot\'s identity file again without its token fields, and nothing else of the snapshot changes', async () => {
    olderIdentityIn('initial')
    olderIdentityIn('initial.tmp')
    const before = filesUnder(base)
    expect(await rewrite()).toEqual({ removed: 2, rewritten: 2, left: 0 })
    const after = filesUnder(base)
    expect([...after.keys()].filter((k) => !before.has(k))).toEqual([])
    expect([...after].filter(([k, v]) => v !== before.get(k)).map(([k]) => k).sort())
      .toEqual(['initial', 'initial.tmp'].map((name) => `resources/claude-config-backups/${name}/.claude.json`).sort())
    for (const name of ['initial', 'initial.tmp']) {
      expect(JSON.parse(fs.readFileSync(identityOf(name), 'utf8'))).toEqual({ oauthAccount: { emailAddress: 'me@example.test' }, projects: {} })
    }
    // The next start finds nothing to do, and proves no folder for it.
    const prove = vi.fn(async () => true)
    expect(await rewrite({ prove })).toEqual({ removed: 0, rewritten: 0, left: 0 })
    expect(prove).not.toHaveBeenCalled()
  })

  it('the calling thread writes nothing of the snapshot: its folder is proven first, then the text is handed to the save', async () => {
    const planted = olderIdentityIn('initial')
    const order: string[] = []
    const saves: SaveRequest[] = []
    await removeSnapshotSignIns(resources(), {
      prove: async (dir: string) => { order.push(`prove ${dir}`); return true },
      save: (r) => { order.push('save'); saves.push(r); return true },
    })
    expect(order).toEqual([`prove ${snapshotDir()}`, 'save'])
    expect(fs.readFileSync(identityOf(), 'utf8')).toBe(planted)
    expect(saves[0]).toMatchObject({ file: identityOf(), keep: false })
    expect(saves[0].text).not.toContain('tok-')
  })

  it('a snapshot folder that cannot be shown owner-only is left for the next start, and counted', async () => {
    const planted = olderIdentityIn('initial')
    expect(await rewrite({ prove: async () => false })).toEqual({ removed: 1, rewritten: 0, left: 1 })
    expect(fs.readFileSync(identityOf(), 'utf8')).toBe(planted)
  })

  it.each(['claude-config-backups', 'initial', '.claude.json'])('never through a link: with %s reading as one, the snapshot\'s identity file is not written', async (which) => {
    const planted = olderIdentityIn('initial')
    const linked = which === 'claude-config-backups' ? path.join(resources(), which) : which === 'initial' ? snapshotDir() : identityOf()
    const real = fs.promises.lstat.bind(fs.promises)
    // Simulated by what lstat reports, as above.
    vi.spyOn(fs.promises, 'lstat').mockImplementation((async (p: fs.PathLike) => String(p) === linked
      ? { isDirectory: () => false, isFile: () => false, isSymbolicLink: () => true } as fs.Stats
      : real(p)) as typeof fs.promises.lstat)
    const prove = vi.fn(async () => true)
    // With the link at the identity file alone, the sign-in file beside it still goes.
    expect(await rewrite({ prove })).toEqual({ removed: which === '.claude.json' ? 1 : 0, rewritten: 0, left: 0 })
    expect(prove).not.toHaveBeenCalled()
    expect(fs.readFileSync(identityOf(), 'utf8')).toBe(planted)
  })

  it('the start counts the snapshot\'s rewrite with the rest', async () => {
    olderIdentityIn('initial')
    expect(await profiles.removeStoredSignInCopies({ alsoRemove: () => removeSnapshotSignIns(resources(), here) })).toEqual({ removed: 1, rewritten: 1, left: 0 })
  })
})

describe('a folder a quit left behind brings no copy back', () => {
  /** What a folder is called while the app is making it anew: moved aside until the new one is in place. */
  const ASIDE = '.owner-only-old'
  /** The folder check with every folder passing, so only what was left behind is settled. */
  async function check(id: string): Promise<void> {
    profiles._setCredentialFolderRuleForTest(async (dirs) => dirs.map((dir) => ({ dir, ok: true, detail: 'owner-only' })))
    try { await profiles.checkProfileCredentialFolders(id) } finally { profiles._setCredentialFolderRuleForTest(null) }
  }

  it('an old identity folder beside the one in place is cleared, and its copy is not carried back', async () => {
    const id = account('a@example.test', 'tok-a')
    const aside = profiles.getAccountIdentityDir(id) + ASIDE
    fs.mkdirSync(aside, { recursive: true })
    fs.writeFileSync(path.join(aside, '.credentials.json'), credJson('tok-left'))
    await check(id)
    expect(fs.existsSync(aside)).toBe(false)
    expect(tokenFiles('tok-left')).toEqual([])
    expect(fs.readFileSync(ownCred(id), 'utf8')).toBe(credJson('tok-a'))
  })

  it('an old account folder beside the one in place is cleared: a newer sign-in of its own is carried in, its identity copy is not', async () => {
    const id = account('a@example.test', 'tok-a')
    const aside = homeOf(id) + ASIDE
    fs.mkdirSync(profiles.getAccountIdentityDir(id), { recursive: true })
    fs.writeFileSync(identityFile(id), idJson('a@example.test'))
    fs.mkdirSync(path.join(aside, '.claude'), { recursive: true })
    fs.mkdirSync(path.join(aside, 'identity'))
    const newer = path.join(aside, '.claude', '.credentials.json')
    fs.writeFileSync(newer, credJson('tok-new'))
    const later = new Date(Date.now() + 60_000)
    fs.utimesSync(newer, later, later)
    fs.writeFileSync(path.join(aside, 'identity', '.credentials.json'), credJson('tok-left'))
    await check(id)
    expect(fs.existsSync(aside)).toBe(false)
    expect(fs.readFileSync(ownCred(id), 'utf8')).toBe(credJson('tok-new'))
    expect(tokenFiles('tok-left')).toEqual([])
  })

  it.each(['identity folder', 'account folder'])('the %s moved aside with none in place goes back without the copy', async (which) => {
    const id = account('a@example.test', 'tok-a')
    plantCopy(id, 'tok-left', 'a@example.test')
    const dir = which === 'identity folder' ? profiles.getAccountIdentityDir(id) : homeOf(id)
    fs.renameSync(dir, dir + ASIDE)
    await check(id)
    expect(fs.existsSync(dir + ASIDE)).toBe(false)
    expect(tokenFiles('tok-left')).toEqual([])
    expect(fs.readFileSync(ownCred(id), 'utf8')).toBe(credJson('tok-a'))
    expect(emailIn(identityFile(id))).toBe('a@example.test')
  })
})
