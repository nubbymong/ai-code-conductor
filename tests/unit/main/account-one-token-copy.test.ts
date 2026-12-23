// A Claude account's sign-in is kept once on this computer: in the account's own
// folder, where Claude Code keeps it. The identity folder beside it holds the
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
