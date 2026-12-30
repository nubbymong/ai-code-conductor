// HOST QUARANTINE: this suite makes temp folders, changes their access lists and starts icacls and whoami. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// The folder-rights step with the real icacls and whoami (Windows): a folder
// that holds entries of its own for LOCAL SERVICE and for the Users group ends
// with the user's and SYSTEM's full control alone, and the answer is yes, by
// either form of the step, for a plain folder name and for one with letters
// outside ASCII. The list is read back here with icacls /save, so accounts
// appear as SDDL writes them: SY for SYSTEM, LS for LOCAL SERVICE, BU for the
// Users group, and LA for the computer's built-in Administrator.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { hardenCredentialDir, hardenCredentialDirProven, hardenCredentialDirProvenOffThread, forgetHardenedDir, _icaclsCallsForTest, _resetAclStateForTest } from '../../../src/main/account-profiles'
import { sidFromWhoami } from '../../../src/main/owner-only-folders'

const IS_WIN = process.platform === 'win32'
const PREFIX = 'ccc-acl-real-names-'
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const ICACLS = path.join(SYSTEM32, 'icacls.exe')
/** LOCAL SERVICE and the Users group, by SID. */
const OTHERS = ['*S-1-5-19:(OI)(CI)RX', '*S-1-5-32-545:(OI)(CI)RX']
const made: string[] = []

afterAll(() => {
  // Only this suite's own folders, by their prefix and parent.
  const tmp = fs.realpathSync.native(os.tmpdir())
  for (const d of made.splice(0)) {
    if (path.basename(d).startsWith(PREFIX) && path.dirname(d) === tmp) fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
})

function icacls(args: string[]): void {
  execFileSync(ICACLS, args, { stdio: 'ignore', windowsHide: true, timeout: 30_000 })
}

/** The accounts the list of `dir` names, and whether any entry is inherited. */
function listOf(dir: string, scratch: string): { who: string[]; inherited: boolean } {
  const out = path.join(scratch, `acl-${Math.random().toString(16).slice(2)}.txt`)
  icacls([dir, '/save', out])
  const sddl = fs.readFileSync(out).toString('utf16le').split(/\r?\n/)[1] ?? ''
  fs.unlinkSync(out)
  const entries = [...sddl.matchAll(/\(([^()]*)\)/g)].map((m) => m[1].split(';'))
  return { who: [...new Set(entries.map((e) => e[5]))].sort(), inherited: entries.some((e) => e[1].includes('ID')) }
}

/** The user's SID, as a list names it. */
function userAsListed(): string {
  const sid = sidFromWhoami(execFileSync(path.join(SYSTEM32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'latin1', windowsHide: true, timeout: 30_000 }))
  expect(sid, 'whoami gave the user\'s SID').not.toBe('')
  return /^S-1-5-21-[\d-]+-500$/.test(sid) ? 'LA' : sid
}

describe.runIf(IS_WIN)('the folder-rights step with the real icacls', () => {
  // The app is warmed up first, on a folder of this file's own, so it knows
  // this machine's pair before a case asks: at most three tries, as one icacls
  // run can end at its time limit on a busy runner, and it fails if none learns.
  beforeAll(() => {
    _resetAclStateForTest()
    const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), PREFIX))
    made.push(root)
    const dir = path.join(root, 'warm-up')
    fs.mkdirSync(dir)
    let cost = 0
    for (let attempt = 0; attempt < 3 && cost !== 1; attempt++) {
      forgetHardenedDir(dir)
      const before = _icaclsCallsForTest()
      const ok = hardenCredentialDir(dir)
      cost = ok ? _icaclsCallsForTest() - before : 0
    }
    expect(cost, 'warm-up: a folder that is right already costs one read').toBe(1)
  }, 120_000)

  const forms: Array<[string, (dir: string) => Promise<boolean>]> = [
    ['on the main thread', async (dir) => hardenCredentialDirProven(dir)],
    ['off the main thread', (dir) => hardenCredentialDirProvenOffThread(dir)],
  ]
  for (const [form, harden] of forms) {
    for (const name of ['plain', 'Jos\u00e9 \u0141\u00f3d\u017a']) {
      it(`${form}, a folder named ${name}: keeps the user and SYSTEM alone, and answers yes`, async () => {
        const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), PREFIX))
        made.push(root)
        const dir = path.join(root, name)
        fs.mkdirSync(dir)
        icacls([dir, '/grant', ...OTHERS])
        const before = listOf(dir, root)
        expect(before.who, 'fixture: the two entries are there').toEqual(expect.arrayContaining(['LS', 'BU']))

        expect(await harden(dir)).toBe(true)

        const after = listOf(dir, root)
        expect(after.who).toEqual([userAsListed(), 'SY'].sort())
        expect(after.inherited).toBe(false)
        const file = path.join(dir, 'still-mine.txt')
        fs.writeFileSync(file, 'x')
        expect(fs.readFileSync(file, 'utf8')).toBe('x')
      }, 120_000)
    }
  }
})
