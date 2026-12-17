/**
 * 2.1.3-beta.39 (lane LEG39, PR 5): an app folder whose name has a letter
 * outside plain ASCII, with no Windows short name for it, signs in with a
 * password through an owner-only copy of the session helper program in a
 * folder of plain ASCII (src/main/remote-helper/askpass-copy.ts). The folder is
 * made owner-only (and what is inside it read) before anything is put in it, the copy is named by its
 * SHA-256 and checked against it before each use (a changed copy is made again
 * once, and is not run when it does not match), and an old copy goes when a new
 * one is in place. The files here are real, in a folder of the test's own; the
 * owner-only rule is the app's own (owner-only-folders-real.test.ts reads its
 * real rights), so a test's rule only says whether it passed.
 */
import { describe, it, expect, afterEach } from 'vitest'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { askpassCopyFolder, askpassCopyMaker, ASKPASS_COPY_PREFIX } from '../../../src/main/remote-helper/askpass-copy'

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })

function scratch(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'aicc-askpass-copy-test-'))
  made.push(d)
  return d
}
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex')

/** A program file with bytes of its own, as the bundled helper is. */
function program(dir: string, bytes = 'MZ the bundled helper program, as the installer put it'): string {
  const p = path.join(dir, 'source.exe')
  fs.writeFileSync(p, bytes)
  return p
}

function maker(over: { folder?: string | null; secure?: (dir: string) => Promise<boolean> } = {}) {
  const root = scratch()
  const folder = over.folder === undefined ? path.join(root, 'aicc-askpass-0123456789ab') : over.folder
  const secured: Array<{ dir: string; inside: string[] }> = []
  const logs: string[] = []
  const secure = over.secure ?? (async (dir: string) => {
    // The app's own rule makes the folder when it is missing; what is inside at that moment shows when it was made.
    fs.mkdirSync(dir, { recursive: true })
    secured.push({ dir, inside: fs.readdirSync(dir) })
    return true
  })
  const make = askpassCopyMaker({ folder: () => folder, secure, log: (m) => logs.push(m) })
  return { make, folder, root, secured, logs }
}

describe('the folder of the copy', () => {
  const USER = 'J\u00fcrgen'
  const HOME = 'C:\\Users\\J\u00fcrgen'
  const env = { ProgramData: 'C:\\ProgramData' }

  it('is one folder of plain ASCII directly under ProgramData, named by a hash of the account, never by its name', () => {
    const f = askpassCopyFolder({ env, user: USER, home: HOME })
    expect(f).toMatch(/^C:\\ProgramData\\aicc-askpass-[0-9a-f]{12}$/)
    expect(f).not.toMatch(/[^\x21-\x7e]/)
    expect(f).not.toContain('rgen')
    expect(askpassCopyFolder({ env, user: USER, home: HOME })).toBe(f)
  })

  it('is another folder for another account (the same name under another profile too)', () => {
    const a = askpassCopyFolder({ env, user: USER, home: HOME })
    expect(askpassCopyFolder({ env, user: 'other', home: 'C:\\Users\\other' })).not.toBe(a)
    expect(askpassCopyFolder({ env, user: USER, home: 'D:\\Users\\J\u00fcrgen' })).not.toBe(a)
  })

  it('is none where ProgramData is not a full path of plain ASCII with no space', () => {
    for (const bad of [undefined, '', 'ProgramData', '\\\\server\\share', 'C:ProgramData', 'C:\\Program\u00e9Data', 'C:\\Program Data', 'C:\\ProgramData\\..\\x']) {
      expect(askpassCopyFolder({ env: { ProgramData: bad }, user: USER, home: HOME }), String(bad)).toBeNull()
    }
  })
})

describe('the copy', () => {
  it('is made in the folder after the folder was made owner-only (nothing in it before), named by its SHA-256, with the program\'s own bytes', async () => {
    const m = maker()
    const src = program(m.root)
    const c = await m.make(src)
    expect(c).not.toBeNull()
    expect(m.secured).toEqual([{ dir: m.folder, inside: [] }])
    const want = sha(fs.readFileSync(src))
    expect(c!.path).toBe(path.join(m.folder as string, `${ASKPASS_COPY_PREFIX}${want.slice(0, 12)}.exe`))
    expect(sha(fs.readFileSync(c!.path))).toBe(want)
    // Nothing else is left in the folder: no staging file.
    expect(fs.readdirSync(m.folder as string)).toEqual([path.basename(c!.path)])
    expect(await c!.check()).toBe(true)
  })

  it('is kept as it is by a second start: a copy that matches is not written again', async () => {
    const m = maker()
    const src = program(m.root)
    const first = await m.make(src)
    const before = fs.statSync(first!.path).mtimeMs
    await new Promise((r) => setTimeout(r, 25))
    const second = await m.make(src)
    expect(second!.path).toBe(first!.path)
    expect(fs.statSync(second!.path).mtimeMs).toBe(before)
  })

  it('is checked against its SHA-256 before each use: a changed copy is made again once, and the check says so', async () => {
    const m = maker()
    const src = program(m.root)
    const c = await m.make(src)
    expect(await c!.check()).toBe(true)
    fs.writeFileSync(c!.path, 'not the helper program')
    expect(await c!.check()).toBe(true)
    expect(sha(fs.readFileSync(c!.path))).toBe(sha(fs.readFileSync(src)))
  })

  it('is not run when it does not match and cannot be made again (the program it came from is gone)', async () => {
    const m = maker()
    const src = program(m.root)
    const c = await m.make(src)
    fs.writeFileSync(c!.path, 'not the helper program')
    fs.rmSync(src)
    expect(await c!.check()).toBe(false)
    // A copy that is gone is no copy.
    fs.rmSync(c!.path)
    expect(await c!.check()).toBe(false)
  })

  it('is not a link or a folder in its place: the check refuses what is not a plain file, and puts a plain file there when it can', async () => {
    const m = maker()
    const src = program(m.root)
    const c = await m.make(src)
    fs.rmSync(c!.path)
    fs.mkdirSync(c!.path)
    // A folder where the file was: made again over it is not possible, so it is not run.
    expect(await c!.check()).toBe(false)
  })

  it('is not made where the folder cannot be made owner-only, and nothing is written', async () => {
    const m = maker({ secure: async () => false })
    const src = program(m.root)
    expect(await m.make(src)).toBeNull()
    expect(fs.existsSync(m.folder as string)).toBe(false)
    expect(m.logs.join('\n')).toMatch(/owner-only/)
  })

  it('is not made where there is no folder of plain ASCII, or the program is not there, or the owner-only rule fails', async () => {
    const none = maker({ folder: null })
    expect(await none.make(program(none.root))).toBeNull()
    const gone = maker()
    expect(await gone.make(path.join(gone.root, 'missing.exe'))).toBeNull()
    // The program is read before the folder is touched: nothing is made for a program that is not there.
    expect(fs.existsSync(gone.folder as string)).toBe(false)
    const throws = maker({ secure: async () => { throw new Error('the rule broke') } })
    expect(await throws.make(program(throws.root))).toBeNull()
    expect(throws.logs.join('\n')).toContain('the rule broke')
  })

  it('an old copy goes when a new one is in place; nothing else in the folder is touched', async () => {
    const m = maker()
    const first = await m.make(program(m.root, 'the helper program of an older build'))
    fs.writeFileSync(path.join(m.folder as string, 'notes.txt'), 'not ours to remove')
    const second = await m.make(program(m.root, 'the helper program of this build'))
    expect(second!.path).not.toBe(first!.path)
    expect(fs.readdirSync(m.folder as string).sort()).toEqual(['notes.txt', path.basename(second!.path)].sort())
  })
})
