// HOST QUARANTINE: changes ACLs on temp folders and files; starts real icacls and whoami processes. [CI] [VM] only -- never run on the owner's machine.
//
// A session's token file, as real icacls leaves it (2.1.3-beta.35).
// spawn-folders-off-main-thread.test.ts drives the same code
// against a fake icacls; this file checks the fake's two claims against the
// real one, on the Windows legs of CI:
//
// - the blanks the app makes ahead (session-token-files.ts) read back with an
//   access list of their own, protected, the user and SYSTEM alone, explicit:
//   the read the app parses (account-profiles.ts protectFilesOwnerOnlyOffThread)
//   proves every blank of a batch;
// - a token written into one and moved into ~/.claude keeps that list, and
//   keeps it when another tool later grants a group read on ~/.claude, passed
//   down to what is in it; while a file that took its list from its folder
//   (the control) does take that reader.
//
// The checks of each list are this file's own, independent of the parsing
// under test, and by SID or SDDL abbreviation, never a localized name.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const h = vi.hoisted(() => ({ home: '', warned: [] as string[] }))

vi.mock('node:os', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:os')>()
  const homedir = (): string => h.home
  return { ...real, default: { ...real, homedir }, homedir }
})
vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logInfo: () => {},
  logWarn: (m: string) => { h.warned.push(String(m)) },
}))

const os = await import('node:os')
const { armStartOffThread, _resetStartOffThreadForTest } = await import('../../../src/main/start-off-thread')
const {
  prepareSessionStagingDir, writeSessionTokenFile, _blanksForTest, _resetSessionTokenFilesForTest, BLANKS_TARGET,
} = await import('../../../src/main/hooks/session-token-files')
const { localSessionFilesDir, localSessionStagingDir } = await import('../../../src/main/hooks/local-session-files-dir')
const {
  _icaclsCallsForTest, _resetAclStateForTest, fileAclIsOwnerOnlyProtected, forgetHardenedDir, hardenCredentialDir,
} = await import('../../../src/main/account-profiles')

const IS_WINDOWS = process.platform === 'win32'
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const ICACLS = path.join(SYSTEM32, 'icacls.exe')
const WHOAMI = path.join(SYSTEM32, 'whoami.exe')
/** Guests, by SID: a group every Windows has, standing for the reader another
 *  tool adds. */
const GUESTS = 'S-1-5-32-546'

let root = ''
let userSid = ''

/** The access list icacls saves for `file`, as SDDL. */
function sddlOf(file: string): string {
  const out = path.join(root, `save-${process.hrtime.bigint()}.txt`)
  execFileSync(ICACLS, [file, '/save', out], { stdio: 'ignore', windowsHide: true })
  const lines = fs.readFileSync(out).toString('utf16le').replace(/^\uFEFF/, '').split(/\r?\n/)
  fs.rmSync(out, { force: true })
  expect(lines[0].toLowerCase(), 'the save names the file').toBe(path.basename(file).toLowerCase())
  return lines[1]
}

/** Whether `sddl` is protected and holds the user's and SYSTEM's full control
 *  alone, explicit; with the reason when not. */
function ownerOnlyOwn(sddl: string): string {
  const dacl = sddl.split('S:')[0]
  const m = /^D:([A-Z]*)((?:\([^()]*\))+)$/.exec(dacl)
  if (!m) return `not a list: ${sddl}`
  if (!m[1].includes('P')) return `not protected: ${sddl}`
  let mine = false
  for (const ace of m[2].slice(1, -1).split(')(')) {
    const [type, flags, rights, , , account] = ace.split(';')
    const me = account === userSid || (account === 'LA' && /-500$/.test(userSid))
    if (type !== 'A' || flags !== '' || !(rights === 'FA' || /^0x0*1f01ff$/i.test(rights)) || !(me || account === 'SY')) return `entry ${ace}: ${sddl}`
    if (me) mine = true
  }
  return mine ? 'owner-only' : `no entry of the user's: ${sddl}`
}

beforeAll(() => {
  if (!IS_WINDOWS) return
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-token-acl-'))
  h.home = path.join(root, 'home')
  fs.mkdirSync(path.join(h.home, '.claude'), { recursive: true })
  const who = execFileSync(WHOAMI, ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true })
  userSid = /"(S-1-[\d-]+)"/.exec(who)?.[1] ?? ''
  _resetAclStateForTest()
  _resetSessionTokenFilesForTest()
  // The app is warmed up first, on a folder of this file's own, so it knows
  // this machine's pair before a case asks: at most three tries, as one icacls
  // run can end at its time limit on a busy runner, and it fails if none learns.
  const warm = path.join(root, 'warm-up')
  fs.mkdirSync(warm)
  let cost = 0
  for (let attempt = 0; attempt < 3 && cost !== 1; attempt++) {
    forgetHardenedDir(warm)
    const before = _icaclsCallsForTest()
    const ok = hardenCredentialDir(warm)
    cost = ok ? _icaclsCallsForTest() - before : 0
  }
  expect(cost, 'warm-up: a folder that is right already costs one read').toBe(1)
  armStartOffThread()
}, 120_000)

afterAll(() => {
  _resetStartOffThreadForTest()
  _resetSessionTokenFilesForTest()
  _resetAclStateForTest()
  if (root) fs.rmSync(root, { recursive: true, force: true })
})

describe.runIf(IS_WINDOWS)('a session\'s token file, as real icacls leaves it', () => {
  it('the batch made ahead: every blank proven, each read back protected, the user and SYSTEM alone', async () => {
    expect(userSid, 'the user\'s SID').toMatch(/^S-1-5-/)
    expect(localSessionFilesDir()).toBe(path.join(h.home, '.claude'))
    expect(await prepareSessionStagingDir(), `made ready; the log: ${h.warned.join(' | ')}`).toBe(true)
    const blanks = _blanksForTest()
    expect(blanks.length, 'every blank of the batch proven by the real read').toBe(BLANKS_TARGET)
    for (const b of blanks) {
      expect(path.dirname(b)).toBe(localSessionStagingDir())
      expect(ownerOnlyOwn(sddlOf(b)), path.basename(b)).toBe('owner-only')
    }
  }, 120_000)

  it('a token written into one and moved into ~/.claude keeps that list, starting no program, and keeps it when another tool grants a group read on ~/.claude; a file that took its list from its folder takes the reader', () => {
    const claude = localSessionFilesDir()
    const token = path.join(claude, 'ccc-status-real.url')
    const runs = _icaclsCallsForTest()
    writeSessionTokenFile(token, 'http://127.0.0.1:1/status?token=t')
    expect(_icaclsCallsForTest() - runs, 'no icacls run for the write').toBe(0)
    expect(fs.readFileSync(token, 'utf8')).toBe('http://127.0.0.1:1/status?token=t')
    const atWrite = sddlOf(token)
    expect(ownerOnlyOwn(atWrite), 'as written').toBe('owner-only')
    expect(fileAclIsOwnerOnlyProtected(atWrite, userSid), 'and as the app reads it').toBe(true)

    // The control: a file made in the staging folder takes its list from it,
    // and is moved into ~/.claude the same way.
    const plainStaged = path.join(localSessionStagingDir(), 'plain-control.txt')
    fs.writeFileSync(plainStaged, 'x')
    const plain = path.join(claude, 'plain-control.txt')
    fs.renameSync(plainStaged, plain)
    expect(sddlOf(plain), 'the control takes its folder\'s list, not a list of its own').not.toMatch(/^D:P/)

    // Another tool grants its group read on ~/.claude, passed down to what is in it.
    execFileSync(ICACLS, [claude, '/grant', `*${GUESTS}:(OI)(CI)R`], { stdio: 'ignore', windowsHide: true })
    const readerOf = (sddl: string): boolean => sddl.includes(`;${GUESTS})`) || sddl.includes(';BG)')
    expect(readerOf(sddlOf(plain)), 'the control: the reader reaches a file that takes its folder\'s list').toBe(true)
    const after = sddlOf(token)
    expect(readerOf(after), 'the reader does not reach the token file').toBe(false)
    expect(ownerOnlyOwn(after), 'still the user and SYSTEM alone').toBe('owner-only')
    expect(fs.readFileSync(token, 'utf8')).toBe('http://127.0.0.1:1/status?token=t')
  }, 60_000)
})
