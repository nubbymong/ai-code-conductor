// [CI, VM] vision_screenshot's saveTo against REAL links (2.1.3-beta.32, plan
// v3.3 D20, section 3.2 L2.3; src/main/picture-save.ts):
// junctions on Windows, symbolic links elsewhere, planted in a temp folder of
// this file's own. A path written inside the session's own folders whose real
// path leaves them is refused as a link: a link on the way, a link at the last
// step, a link into another session's folder; and a file that is itself a link.
// The rest of the rule is picture-save.test.ts.
//
// HOST QUARANTINE: this suite writes a temp directory and plants junctions or
// links in it. [CI] [VM] only -- never run on the owner's machine.
//
// Mutant this must catch: the link check dropped (the real path alone decides,
// and a link out of the project reads as "outside", or as "ok" when it points
// into the temp folder).
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { checkSaveTo, realSaveToDisk, type SaveToSession } from '../../../src/main/picture-save'

const TEST_PREFIX = 'b32-picture-save-links-'
const ROOT = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  if (path.basename(ROOT).startsWith(TEST_PREFIX) && path.dirname(ROOT) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(ROOT, { recursive: true, force: true })
})

const dir = (...parts: string[]) => { const d = path.join(ROOT, ...parts); fs.mkdirSync(d, { recursive: true }); return d }
const PROJECT = dir('project')
const OTHER = dir('other-session')
const ELSEWHERE = dir('elsewhere')
const TEMP = dir('temp')
const FOLDER_LINK = process.platform === 'win32' ? 'junction' : 'dir'

const disk = realSaveToDisk(() => null)
const me = (o: Partial<SaveToSession> = {}): SaveToSession => ({
  sessionId: 'tab-1', where: 'local', ownFolders: [PROJECT], otherFolders: [OTHER], tempFolder: null, ...o,
})
const refusal = (raw: string, s: SaveToSession = me()) => {
  const r = checkSaveTo(raw, s, disk)
  return r.ok ? 'ok' : r.refusal
}

describe('saveTo and real links', () => {
  it('a link out of the project, as the folder itself (the last step) and further down: refused as a link', () => {
    const via = path.join(PROJECT, 'to-elsewhere')
    fs.symlinkSync(ELSEWHERE, via, FOLDER_LINK)
    dir('elsewhere', 'deeper')
    expect(refusal(path.join(via, 'a.png'))).toBe('link')
    expect(refusal(path.join(via, 'deeper', 'a.png'))).toBe('link')
    expect(fs.readdirSync(ELSEWHERE)).toEqual(['deeper'])
  })

  it('a link into another session\'s folder, or into the temp folder when it is not offered: a link; when it is offered, the temp folder\'s', () => {
    const toTemp = path.join(PROJECT, 'to-temp')
    fs.symlinkSync(TEMP, toTemp, FOLDER_LINK)
    // The temp folder itself is allowed when named as itself...
    expect(refusal(path.join(TEMP, 'a.png'), me({ tempFolder: TEMP }))).toBe('ok')
    // ...and reached through a link it is the temp folder's to allow, not the link's.
    expect(refusal(path.join(toTemp, 'a.png'), me({ tempFolder: TEMP }))).toBe('ok')
    expect(refusal(path.join(toTemp, 'a.png'))).toBe('link')
    const toOther = path.join(PROJECT, 'to-other')
    fs.symlinkSync(OTHER, toOther, FOLDER_LINK)
    expect(refusal(path.join(toOther, 'a.png'))).toBe('link')
  })

  it('a link inside the project to another folder of the project: the real folder is the project\'s, taken', () => {
    const inner = dir('project', 'inner')
    const toInner = path.join(PROJECT, 'to-inner')
    fs.symlinkSync(inner, toInner, FOLDER_LINK)
    const r = checkSaveTo(path.join(toInner, 'a.jpg'), me(), disk)
    expect(r).toEqual({ ok: true, file: path.join(inner, 'a.jpg'), format: 'jpg' })
  })

  it('a file that is a link (where this run may make one): refused as a link, and its target is not touched', (ctx) => {
    const target = path.join(ELSEWHERE, 'target.png')
    fs.writeFileSync(target, 'keep me')
    const at = path.join(PROJECT, 'linked.png')
    try {
      fs.symlinkSync(target, at, 'file')
    } catch {
      // Windows without the right to make a file link: reported as a skip, not
      // a pass, so a green run shows whether this case ran.
      ctx.skip('this run cannot make a file link')
    }
    expect(refusal(at)).toBe('link')
    expect(fs.readFileSync(target, 'utf8')).toBe('keep me')
  })
})
