// rc.14 review F7 + adversarial pass on #598: the re-auth poll's generation
// stamp carries NO credential material across the bridge -- a stat-shaped string,
// a boolean and the time the sign-in lapses (no secret), no other value of the
// file -- and the reader refuses an invalid id itself, so a future caller that
// forgets the handler's check still cannot traverse out of the profiles root.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

import { _setRootsForTest, getProfileConfigDir, readProfileCredentialStamp } from '../../../src/main/account-profiles'

let root = ''
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-stamp-'))
  _setRootsForTest({ resourcesDir: root, sharedRoot: path.join(root, '.claude') })
})
afterEach(() => {
  _setRootsForTest(null)
  try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* best-effort */ }
})

const TOKEN = 'sk-ant-oat01-SECRET-TOKEN-VALUE'
const REFRESH = 'sk-ant-ort01-SECRET-REFRESH-VALUE'
// A stamp is "<mtime ms, 13 digits>:<size, a few digits>", so it can never hold a
// 16-digit run (the colon splits it) -- unlike a short value such as 1234, which a
// real mtime hits by chance about one run in a thousand. The file's mtime is also
// pinned (an even whole second, so any filesystem keeps it exact: FAT stores a
// file's time in 2 s steps): the stamp must not depend on the clock.
const LAPSES_AT = 4242424242424242
const PINNED_MTIME = new Date('2026-01-02T03:04:06.000Z')
function writeCreds(id: string, body: unknown): string {
  const dir = path.join(getProfileConfigDir(id), '.claude')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, '.credentials.json')
  fs.writeFileSync(file, JSON.stringify(body))
  return file
}

describe('readProfileCredentialStamp', () => {
  it('returns a stat stamp, a signed-in flag and when the sign-in lapses, and nothing else from the file', () => {
    const file = writeCreds('profile-a1', { claudeAiOauth: { accessToken: TOKEN, refreshToken: REFRESH, expiresAt: LAPSES_AT, email: 'x@y.z' } })
    fs.utimesSync(file, PINNED_MTIME, PINNED_MTIME)
    const st = fs.statSync(file)
    expect(Math.round(st.mtimeMs)).toBe(PINNED_MTIME.getTime())
    const r = readProfileCredentialStamp('profile-a1')
    expect(Object.keys(r).sort()).toEqual(['expiresAt', 'signedIn', 'stamp'])
    expect(r.signedIn).toBe(true)
    expect(r.expiresAt).toBe(LAPSES_AT)
    expect(r.stamp).toBe(`${PINNED_MTIME.getTime()}:${st.size}`)
    const serialized = JSON.stringify(r)
    for (const secret of ['SECRET', TOKEN, REFRESH, 'x@y.z']) expect(serialized).not.toContain(secret)
  })

  it.each([
    ['no time', { accessToken: TOKEN }],
    ['a time that is no number', { accessToken: TOKEN, expiresAt: '4242424242424242' }],
    ['a time beside no token', { expiresAt: LAPSES_AT }],
  ])('the lapse time is null where the file gives none (%s)', (_why, claudeAiOauth) => {
    writeCreds('profile-a5', { claudeAiOauth })
    expect(readProfileCredentialStamp('profile-a5').expiresAt).toBeNull()
  })

  // JSON reads a number too large to hold as Infinity.
  it('a lapse time that is not finite is null', () => {
    const file = writeCreds('profile-a7', {})
    fs.writeFileSync(file, `{"claudeAiOauth":{"accessToken":"${TOKEN}","expiresAt":1e999}}`)
    expect(readProfileCredentialStamp('profile-a7')).toMatchObject({ signedIn: true, expiresAt: null })
  })

  it('a lapsed sign-in whose file gains only another entry: a new stamp, the same lapse time', () => {
    const lapsed = { claudeAiOauth: { accessToken: TOKEN, refreshToken: REFRESH, expiresAt: 1000 } }
    const file = writeCreds('profile-a6', lapsed)
    fs.utimesSync(file, PINNED_MTIME, PINNED_MTIME)
    const before = readProfileCredentialStamp('profile-a6')
    writeCreds('profile-a6', { ...lapsed, mcpOAuth: { server: { accessToken: TOKEN } } })
    const after = readProfileCredentialStamp('profile-a6')
    expect(after.stamp).not.toBe(before.stamp)
    expect([before.expiresAt, after.expiresAt]).toEqual([1000, 1000])
    expect(after.signedIn).toBe(true)
  })

  it('the stamp changes when the file is rewritten (that is what the re-auth poll keys on)', () => {
    const file = writeCreds('profile-a3', { claudeAiOauth: { accessToken: TOKEN } })
    const before = readProfileCredentialStamp('profile-a3').stamp
    fs.writeFileSync(file, JSON.stringify({ claudeAiOauth: { accessToken: TOKEN + '-rotated-longer' } }))
    const t = new Date(Date.now() + 10_000)
    fs.utimesSync(file, t, t)
    expect(readProfileCredentialStamp('profile-a3').stamp).not.toBe(before)
  })

  it('a file without tokens is not signed in; a missing file has no stamp', () => {
    writeCreds('profile-a2', { claudeAiOauth: { expiresAt: 1 } })
    expect(readProfileCredentialStamp('profile-a2')).toMatchObject({ signedIn: false })
    expect(readProfileCredentialStamp('profile-a2').stamp).toMatch(/^\d+:\d+$/)
    expect(readProfileCredentialStamp('profile-none')).toEqual({ stamp: null, signedIn: false, expiresAt: null })
  })

  it('an unparseable file still yields a stamp, and reads as not signed in', () => {
    const dir = path.join(getProfileConfigDir('profile-a4'), '.claude')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, '.credentials.json'), '{ not json')
    expect(readProfileCredentialStamp('profile-a4')).toMatchObject({ signedIn: false })
  })

  it('refuses an invalid id itself (the IPC handler is not the only gate)', () => {
    for (const id of ['..', '../x', '..\\..\\.claude', 'C:\\Users\\dev', '', 'P1', 'x'.repeat(129)]) {
      expect(() => readProfileCredentialStamp(id), JSON.stringify(id)).toThrow()
    }
  })
})
