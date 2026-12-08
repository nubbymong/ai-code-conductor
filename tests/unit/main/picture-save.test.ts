/**
 * vision_screenshot's saveTo rule (2.1.3-beta.32, plan v3.3 D19, D20, section
 * 3.2 L2.3; planning #554; src/main/picture-save.ts). By default the tool
 * keeps nothing; a session that asks for a copy names a file, and the file is
 * written only inside that session's own folders (its project folder, its
 * designated worktree) or the temp folder, and refused otherwise, each with
 * its reason. Two halves:
 *  - against real folders and links of this file's own in the temp folder
 *    (the disk the app uses, with the canvas's root check stood in by a
 *    table): links on the way and at the last step, another session's
 *    folder, outside, an existing file, a name that differs only by case;
 *  - against a Windows-shaped disk of its own (any OS): device, network and
 *    stream paths, reserved names, system folders, case.
 *
 * Mutants this must catch (each red here, see the lane's journal): the link
 * check dropped (the real path alone decides); the deepest-folder rule
 * dropped (any own folder wins); the exclusive write dropped (a file
 * replaced); case kept on Windows (a system folder in other case taken); the
 * remote refusal dropped.
 */
import { afterAll, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  checkSaveTo, writeSaveTo, realSaveToDisk, isWithin, SAVE_TO_LINES, SAVE_TO_MAX_BYTES, SAVE_TO_MAX_PATH,
  type FolderRefusal, type SaveToDisk, type SaveToSession,
} from '../../../src/main/picture-save'

const TEST_PREFIX = 'b32-picture-save-'
const ROOT = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  if (path.basename(ROOT).startsWith(TEST_PREFIX) && path.dirname(ROOT) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(ROOT, { recursive: true, force: true })
})

const dir = (...parts: string[]) => { const d = path.join(ROOT, ...parts); fs.mkdirSync(d, { recursive: true }); return d }
const PROJECT = dir('project')
const WORKTREE = dir('worktree')
const OTHER = dir('other-session')
const ELSEWHERE = dir('elsewhere')
const TEMP = dir('temp')
/** A sub-folder of the project that is another session's own project folder. */
const NESTED_OTHER = dir('project', 'packages', 'app')

/** The canvas's root check, stood in by a table of real folders. */
const CANVAS: Record<string, FolderRefusal> = {}
const disk = realSaveToDisk((_sid, folder) => CANVAS[folder] ?? null)

const me = (o: Partial<SaveToSession> = {}): SaveToSession => ({
  sessionId: 'tab-1', where: 'local', ownFolders: [PROJECT, WORKTREE], otherFolders: [OTHER, NESTED_OTHER], tempFolder: TEMP, ...o,
})
const refusal = (raw: unknown, s: SaveToSession = me(), d: SaveToDisk = disk) => {
  const r = checkSaveTo(raw, s, d)
  return r.ok ? 'ok' : r.refusal
}

/** Whether this test can make a link of `type` here (a file link needs a right Windows may not give). */
function link(target: string, at: string, type: 'junction' | 'file' | 'dir'): boolean {
  try { fs.symlinkSync(target, at, type); return true } catch { return false }
}

describe('saveTo on this computer\'s disk: the session\'s own folders and the temp folder only', () => {
  it('the project folder, a folder inside it, the worktree and the temp folder: taken, with the format the name asks for', () => {
    const inside = dir('project', 'shots')
    for (const [file, format] of [
      [path.join(PROJECT, 'page.png'), 'png'],
      [path.join(inside, 'page.JPG'), 'jpg'],
      [path.join(WORKTREE, 'page.jpg'), 'jpg'],
      [path.join(TEMP, 'page.PNG'), 'png'],
    ] as const) {
      const r = checkSaveTo(file, me(), disk)
      expect(r, file).toEqual({ ok: true, file, format })
    }
  })

  it('a session on another machine, or none: refused, before the path is read', () => {
    expect(refusal(path.join(PROJECT, 'a.png'), me({ where: 'remote' }))).toBe('remote')
    expect(refusal(path.join(PROJECT, 'a.png'), me({ sessionId: null }))).toBe('no-session')
    expect(refusal(path.join(PROJECT, 'a.png'), me({ where: 'gone' }))).toBe('no-session')
    expect(checkSaveTo(path.join(PROJECT, 'a.png'), me({ where: 'remote' }), disk)).toEqual({ ok: false, refusal: 'remote', line: SAVE_TO_LINES.remote })
  })

  it('a path that is not plain, or a name that is not .jpg or .png', () => {
    for (const bad of ['', 'page.png', './page.png', 42, null, path.join(PROJECT, 'a\u0000.png'), path.join(PROJECT, 'a\n.png'), path.join(PROJECT, 'x'.repeat(SAVE_TO_MAX_PATH) + '.png')]) {
      expect(refusal(bad), JSON.stringify(bad)).toBe('bad-path')
    }
    for (const bad of ['a.gif', 'a.jpeg', 'a', '.png', 'a.png.txt']) {
      expect(refusal(path.join(PROJECT, bad)), bad).toBe('bad-name')
    }
  })

  it('a folder that does not exist, or a file where the folder should be', () => {
    fs.writeFileSync(path.join(PROJECT, 'not-a-folder'), 'x')
    expect(refusal(path.join(PROJECT, 'missing', 'a.png'))).toBe('no-folder')
    expect(refusal(path.join(PROJECT, 'not-a-folder', 'a.png'))).toBe('no-folder')
  })

  it('the canvas\'s root check decides home, a volume root, a dot-folder under home and the app\'s own folder', () => {
    const cases: Array<[FolderRefusal, string]> = [
      ['home-or-ancestor', 'home'], ['volume-root', 'volume-root'], ['dot-dir-under-home', 'dot-folder'],
      ['resources-dir', 'app-folder'], ['inside-resources-dir', 'app-folder'], ['not-a-directory', 'no-folder'], ['bad-session-id', 'bad-path'],
    ]
    const judged = dir('project', 'judged')
    for (const [canvas, expected] of cases) {
      CANVAS[judged] = canvas
      expect(refusal(path.join(judged, 'a.png')), String(canvas)).toBe(expected)
    }
    delete CANVAS[judged]
    expect(refusal(path.join(judged, 'a.png'))).toBe('ok')
  })

  it('another session\'s folder: refused, and inside the project the deepest folder decides', () => {
    expect(refusal(path.join(OTHER, 'a.png'), me({ ownFolders: [PROJECT], tempFolder: null }))).toBe('other-session')
    expect(refusal(path.join(OTHER, 'a.png'), me({ ownFolders: [PROJECT], otherFolders: [], tempFolder: null }))).toBe('outside')
    // The other session's project folder inside this one's: the deeper one, theirs, decides.
    expect(refusal(path.join(NESTED_OTHER, 'a.png'))).toBe('other-session')
    expect(refusal(path.join(NESTED_OTHER, 'a.png'), me({ otherFolders: [] }))).toBe('ok')
    // This session's folder inside another's: this one's decides.
    expect(refusal(path.join(PROJECT, 'a.png'), me({ otherFolders: [ROOT] }))).toBe('ok')
  })

  it('anywhere else: outside', () => {
    expect(refusal(path.join(ELSEWHERE, 'a.png'), me({ tempFolder: null }))).toBe('outside')
    expect(refusal(path.join(TEMP, 'a.png'), me({ tempFolder: null }))).toBe('outside')
  })

  it('a link on the way, and a link at the last step, out of the project: refused as a link', () => {
    const viaJunction = path.join(PROJECT, 'to-elsewhere')
    if (!link(ELSEWHERE, viaJunction, process.platform === 'win32' ? 'junction' : 'dir')) return
    // The link is the folder itself (the last folder on the way).
    expect(refusal(path.join(viaJunction, 'a.png'), me({ tempFolder: null }))).toBe('link')
    // A folder further down through the link.
    const deeper = dir('elsewhere', 'deeper')
    expect(fs.existsSync(deeper)).toBe(true)
    expect(refusal(path.join(viaJunction, 'deeper', 'a.png'), me({ tempFolder: null }))).toBe('link')
    // A link into another session's folder.
    const toOther = path.join(PROJECT, 'to-other')
    if (link(OTHER, toOther, process.platform === 'win32' ? 'junction' : 'dir')) {
      expect(refusal(path.join(toOther, 'a.png'), me({ tempFolder: null }))).toBe('link')
    }
  })

  it('a file that is a link: refused as a link (where this test may make one)', () => {
    const target = path.join(ELSEWHERE, 'target.png')
    fs.writeFileSync(target, 'x')
    const at = path.join(PROJECT, 'linked.png')
    if (!link(target, at, 'file')) return
    expect(refusal(at)).toBe('link')
  })

  it('a file already there is never replaced, and on a disk that ignores case a name that differs only by case is the same file', () => {
    const there = path.join(PROJECT, 'Shot.png')
    fs.writeFileSync(there, 'keep me')
    expect(refusal(there)).toBe('exists')
    const otherCase = path.join(PROJECT, 'shot.PNG')
    if (process.platform === 'win32' || process.platform === 'darwin') {
      expect(refusal(otherCase)).toBe('exists')
    }
    // A file that appears between the check and the write is not replaced either.
    const late = path.join(PROJECT, 'late.png')
    const checked = checkSaveTo(late, me(), disk)
    expect(checked.ok).toBe(true)
    fs.writeFileSync(late, 'arrived first')
    expect(writeSaveTo(checked as { file: string }, Buffer.from('mine'), disk)).toEqual({ ok: false, refusal: 'exists', line: SAVE_TO_LINES.exists })
    expect(fs.readFileSync(late, 'utf8')).toBe('arrived first')
    expect(fs.readFileSync(there, 'utf8')).toBe('keep me')
  })

  it('the write: the bytes, readable by this user only; too large refused', () => {
    const file = path.join(WORKTREE, 'written.jpg')
    const checked = checkSaveTo(file, me(), disk)
    expect(writeSaveTo(checked as { file: string }, Buffer.from('jpeg bytes'), disk)).toEqual({ ok: true, file })
    expect(fs.readFileSync(file, 'utf8')).toBe('jpeg bytes')
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    const big = Buffer.alloc(SAVE_TO_MAX_BYTES + 1)
    expect(writeSaveTo({ file: path.join(WORKTREE, 'big.jpg') }, big, disk)).toEqual({ ok: false, refusal: 'too-large', line: SAVE_TO_LINES['too-large'] })
    expect(fs.existsSync(path.join(WORKTREE, 'big.jpg'))).toBe(false)
  })
})

describe('saveTo on a Windows-shaped disk (any OS): device, network and stream paths, reserved names, system folders, case', () => {
  const FOLDERS = new Set(['C:\\Proj', 'C:\\Proj\\Shots', 'C:\\Windows\\Temp', 'C:\\Program Files\\App', 'D:\\Sys\\Root', 'C:\\Users\\me\\AppData\\Local\\Temp'])
  const FILES = new Set(['C:\\Proj\\Shot.png'])
  /** The real spelling of a path: case as on the disk. */
  const real = (p: string) => {
    const r = path.win32.resolve(p)
    for (const f of [...FOLDERS, ...FILES]) if (f.toLowerCase() === r.toLowerCase()) return f
    if (FOLDERS.has(path.win32.dirname(r))) return r
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  }
  const stat = (isDir: boolean) => ({ isDirectory: () => isDir, isSymbolicLink: () => false }) as fs.Stats
  const win: SaveToDisk = {
    platform: 'win32',
    realpath: real,
    lstat: (p) => {
      const r = real(p)
      if (FOLDERS.has(r)) return stat(true)
      if (FILES.has(r)) return stat(false)
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    },
    folderCheck: () => null,
    writeNew: () => { throw new Error('not here') },
  }
  const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', ProgramData: 'C:\\ProgramData', windir: 'D:\\Sys\\Root' }
  const s = me({ ownFolders: ['C:\\Proj'], otherFolders: [], tempFolder: 'C:\\Users\\me\\AppData\\Local\\Temp' })
  const winRefusal = (raw: string, session: SaveToSession = s) => { const r = checkSaveTo(raw, session, win, env); return r.ok ? 'ok' : r.refusal }

  it('a drive path in the project, in any case and with either slash: taken, as the file\'s real spelling', () => {
    expect(checkSaveTo('c:/proj/shots/a.png', s, win, env)).toEqual({ ok: true, file: 'C:\\Proj\\Shots\\a.png', format: 'png' })
    expect(winRefusal('C:\\PROJ\\a.jpg')).toBe('ok')
    expect(winRefusal('C:\\Users\\me\\AppData\\Local\\Temp\\a.jpg')).toBe('ok')
  })

  it('device, network and stream paths, reserved names, and a trailing dot or space: not plain', () => {
    for (const bad of [
      '\\\\?\\C:\\Proj\\a.png', '\\\\.\\C:\\Proj\\a.png', '\\\\server\\share\\a.png', '//server/share/a.png',
      'C:\\Proj\\a.png:stream', 'C:\\Proj\\con.png', 'C:\\Proj\\NUL', 'C:\\Proj\\lpt1.jpg', 'C:\\Proj\\com\u00b9.png', 'C:\\Proj\\aux\\a.png',
      'C:\\Proj\\a.png.', 'C:\\Proj\\a.png ', 'C:\\Proj\\dir.\\a.png', 'C:a.png', '\\Proj\\a.png',
    ]) {
      expect(winRefusal(bad), bad).toBe('bad-path')
    }
  })

  it('a system folder, by the environment and by its usual place, in any case: refused', () => {
    expect(winRefusal('C:\\Windows\\Temp\\a.png', me({ ownFolders: ['C:\\Windows'], otherFolders: [], tempFolder: null }))).toBe('system-folder')
    expect(winRefusal('c:\\windows\\temp\\a.png', me({ ownFolders: ['C:\\Windows'], otherFolders: [], tempFolder: null }))).toBe('system-folder')
    expect(winRefusal('C:\\Program Files\\App\\a.png', me({ ownFolders: ['C:\\Program Files\\App'], otherFolders: [], tempFolder: null }))).toBe('system-folder')
    expect(winRefusal('D:\\Sys\\Root\\a.png', me({ ownFolders: ['D:\\Sys'], otherFolders: [], tempFolder: null }))).toBe('system-folder')
  })

  it('a file there in other case: the same file; another session\'s folder in other case: still theirs', () => {
    expect(winRefusal('C:\\Proj\\SHOT.PNG')).toBe('exists')
    expect(winRefusal('C:\\Proj\\Shots\\a.png', me({ ownFolders: ['C:\\Proj'], otherFolders: ['c:\\proj\\shots'], tempFolder: null }))).toBe('other-session')
  })

  it('isWithin folds case on Windows and macOS, not on Linux, and never takes a sibling that shares a prefix', () => {
    expect(isWithin('C:\\Proj', 'c:\\proj\\a', 'win32')).toBe(true)
    expect(isWithin('C:\\Proj', 'C:\\Project\\a', 'win32')).toBe(false)
    expect(isWithin('/Users/me/Proj', '/users/me/proj/a', 'darwin')).toBe(true)
    expect(isWithin('/home/me/Proj', '/home/me/proj/a', 'linux')).toBe(false)
    expect(isWithin('/home/me/proj', '/home/me/proj-2/a', 'linux')).toBe(false)
    expect(isWithin('/home/me/proj/', '/home/me/proj', 'linux')).toBe(true)
  })
})
