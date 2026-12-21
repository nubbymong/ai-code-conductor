// [CI, VM] The pictures folder's sweep, summary and Clear against REAL links
// (2.1.3-beta.32, plan v3.3 D17, D18, D22, section 3.2 L2.4, L2.5;
// src/main/pictures-sweep.ts): junctions on Windows, symbolic links
// elsewhere, planted in a temp folder of this file's own. Nothing here follows
// a link: a link named like one of the app's pictures is not taken, and a
// linked folder is never read into. The rest is pictures-folder.test.ts.
//
// HOST QUARANTINE: this suite writes a temp directory and plants junctions or
// links in it. [CI] [VM] only -- never run on the owner's machine.
//
// Mutants this must catch: the plain-file checks dropped (neither the entry's
// type nor its lstat looked at, so a file link is counted and cleared); a
// linked folder read into.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

// Every call here names its folder; the app's own folder is never reached.
vi.mock('../../../src/main/data-paths', () => ({ getResourcesDirectory: () => '' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const sweep = await import('../../../src/main/pictures-sweep')
const { TEMP_PICTURE_SINCE_MS } = await import('../../../src/shared/pictures')

const TEST_PREFIX = 'b32-pictures-sweep-links-'
const ROOT = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  if (path.basename(ROOT).startsWith(TEST_PREFIX) && path.dirname(ROOT) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(ROOT, { recursive: true, force: true })
})

const FOLDER = path.join(ROOT, 'screenshots')
const OUTSIDE = path.join(ROOT, 'outside')
const SINCE = TEMP_PICTURE_SINCE_MS
const NOW = SINCE + 5 * 3_600_000
const OLD = NOW - sweep.TEMP_PICTURE_MAX_MS - 60_000

function put(file: string, mtimeMs: number, bytes = 10): string {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, Buffer.alloc(bytes, 1))
  fs.utimesSync(file, mtimeMs / 1000, mtimeMs / 1000)
  return file
}

beforeEach(() => {
  fs.rmSync(FOLDER, { recursive: true, force: true })
  fs.rmSync(OUTSIDE, { recursive: true, force: true })
})

describe('nothing in the pictures folder is followed through a link', () => {
  it('a linked folder named like a picture folder: never read into by the summary, Clear or the sweep', async () => {
    put(path.join(OUTSIDE, 'screenshot-1800000000000-aaaa0001-temp.jpg'), OLD, 50)
    put(path.join(OUTSIDE, 'vision-1700000000000.jpg'), OLD, 50)
    fs.mkdirSync(FOLDER, { recursive: true })
    fs.symlinkSync(OUTSIDE, path.join(FOLDER, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    put(path.join(FOLDER, 'clipboard-1700000000000.jpg'), OLD, 7)

    expect(await sweep.summarizePictures(FOLDER)).toEqual({ ok: true, count: 1, bytes: 7, oldest: Math.trunc(OLD) })
    expect(await sweep.sweepPictures(FOLDER, NOW, SINCE)).toBe(0)
    expect(await sweep.clearPictures(FOLDER)).toEqual({ ok: true, removed: 1, bytes: 7, left: 0 })
    expect(fs.readdirSync(OUTSIDE).sort()).toEqual(['screenshot-1800000000000-aaaa0001-temp.jpg', 'vision-1700000000000.jpg'])
    expect(fs.readdirSync(FOLDER)).toEqual(['linked'])
  })

  it('a file link named like one of the app\'s pictures (where this run may make one): not counted, not swept, not cleared; its target stays', async (ctx) => {
    const target = put(path.join(OUTSIDE, 'target.jpg'), OLD, 50)
    fs.mkdirSync(FOLDER, { recursive: true })
    const link = path.join(FOLDER, 'screenshot-1800000000000-aaaa0009-temp.jpg')
    try {
      fs.symlinkSync(target, link, 'file')
    } catch {
      // Windows without the right to make a file link: reported as a skip, not
      // a pass, so a green run shows whether this case ran.
      ctx.skip('this run cannot make a file link')
    }
    expect(await sweep.summarizePictures(FOLDER)).toEqual({ ok: true, count: 0, bytes: 0 })
    expect(await sweep.sweepPictures(FOLDER, NOW, SINCE)).toBe(0)
    expect(await sweep.clearPictures(FOLDER)).toEqual({ ok: true, removed: 0, bytes: 0, left: 0 })
    expect(fs.existsSync(target)).toBe(true)
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
  })
})
