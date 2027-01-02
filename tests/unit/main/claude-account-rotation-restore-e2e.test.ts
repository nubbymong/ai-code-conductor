// HOST QUARANTINE: changes ACLs on temp folders (through the app's own folder hardening). [CI] [VM] only -- never run on the owner's machine.
// rc.14 review F6, end to end with the REAL account-profiles code over a temp
// resources root: A rotates its sign-in without exiting, B signs in to A's
// shared home, and A is put back. The identity copy followed the rotation, so A
// gets a current identity; no copy of a sign-in is kept beside an account, so
// none is put back and A asks to sign in.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import {
  _setRootsForTest, createProfile, upsertProfile, listProfiles, getProfileConfigDir,
  restoreProfileIdentityFromCanonical, backupProfileHomeToCanonical, getAccountIdentityDir,
} from '../../../src/main/account-profiles'
import * as identity from '../../../src/main/claude-account-identity'

let base: string
let clock = Date.now()
function writeHome(profileId: string, email: string, refreshToken: string) {
  const home = getProfileConfigDir(profileId)
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true })
  // The .claude.json carries the sign-in's name as a mark, so a case can tell which one was copied.
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email }, mark: refreshToken }))
  const creds = path.join(home, '.claude', '.credentials.json')
  fs.writeFileSync(creds, JSON.stringify({ claudeAiOauth: { accessToken: 'at', refreshToken } }))
  clock += 5000
  fs.utimesSync(creds, new Date(clock), new Date(clock))
}
const jsonAt = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8')) as { mark?: string; oauthAccount: { emailAddress: string } }
const canonicalMark = (profileId: string) => jsonAt(path.join(getAccountIdentityDir(profileId), '.claude.json')).mark

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vitest-rot-e2e-'))
  const resourcesDir = path.join(base, 'res'); const sharedRoot = path.join(base, 'home', '.claude')
  fs.mkdirSync(resourcesDir, { recursive: true }); fs.mkdirSync(sharedRoot, { recursive: true })
  _setRootsForTest({ resourcesDir, sharedRoot })
  identity._resetForTest()
})
afterEach(() => {
  identity._resetForTest()
  _setRootsForTest(null)
  try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* best-effort */ }
})

describe('capture B, restore A, after A rotated mid-session', () => {
  it('REGRESSION: restoring A puts back the identity the poll kept current, and no sign-in', async () => {
    const a = createProfile('A')
    upsertProfile({ ...a, accountEmail: 'a@corp.test' })
    writeHome(a.id, 'a@corp.test', 'rt-old')
    backupProfileHomeToCanonical(a.id) // what add-account / the last exit left behind
    expect(canonicalMark(a.id)).toBe('rt-old')

    // A session on A is running and its identity is being polled.
    identity.startWatchingAccountIdentity('s1', a.id)
    await identity.recheckAllAsync() // first observation

    // The CLI rotates A's refresh token mid-session (email unchanged).
    writeHome(a.id, 'a@corp.test', 'rt-new')
    await identity.recheckAllAsync() // the change is seen...
    await identity.recheckAllAsync() // ...and, seen again unchanged, has settled (adversarial pass on #598)
    expect(canonicalMark(a.id)).toBe('rt-new') // the fix: the identity copy followed the rotation

    // /login inside that session switches the SHARED home to B (A's current token is overwritten).
    writeHome(a.id, 'b@corp.test', 'rt-b')
    await identity.recheckAllAsync()
    await identity.recheckAllAsync() // settled -- and the email changed: the guarded backup must NOT back B up over A
    expect(canonicalMark(a.id)).toBe('rt-new')

    // Capture of B ends with restoring A's identity.
    expect(restoreProfileIdentityFromCanonical(a.id)).toBe(true)
    const restored = jsonAt(path.join(getProfileConfigDir(a.id), '.claude.json'))
    expect(restored.oauthAccount.emailAddress).toBe('a@corp.test')
    expect(restored.mark).toBe('rt-new')
    expect(fs.existsSync(path.join(getProfileConfigDir(a.id), '.claude', '.credentials.json'))).toBe(false)
    expect(fs.existsSync(path.join(getAccountIdentityDir(a.id), '.credentials.json'))).toBe(false)
    expect(listProfiles().find((p) => p.id === a.id)?.accountEmail).toBe('a@corp.test')
    identity.stopWatchingAccountIdentity('s1')
  })
})
