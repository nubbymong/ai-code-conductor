/**
 * The pictures folder in main (2.1.3-beta.32, plan v3.3 D17, D18, D21, D22,
 * section 3.2 L2.2, L2.4, L2.5; planning #554): src/main/pictures-sweep.ts and
 * the names in src/shared/pictures.ts, against a real folder of this file's
 * own in the temp folder (the resources folder is pointed at it).
 *
 *  - The names: the three prefixes are the app's pictures; this build's mark
 *    is on every name it writes, and on no name an earlier build wrote.
 *  - D21, the fetch files: a file main wrote goes 60 seconds after its first
 *    fetch, or 10 minutes after it was written, whichever is sooner; a fetch
 *    of a name main did not write deletes nothing, ever.
 *  - D22, the sweep: only marked files written since this build was made and
 *    older than 10 minutes, directly in the folder, never through a link; a
 *    file older than the build's stamp is left, marked or not.
 *  - D18, the summary: the count, the size and the oldest, of the three
 *    prefixes directly in the folder.
 *  - D17, Clear: the three prefixes directly in the folder and nothing else.
 *
 * Mutants this must catch (each red here, see the lane's journal): the
 * 60-second rule dropped (the 10-minute timer alone); a fetch of an unlisted
 * name deleting it; the sweep without the stamp, or without the mark; Clear
 * taking every file in the folder; the summary counting a sub-folder's files.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ resources: '' }))
vi.mock('../../../src/main/data-paths', () => ({ getResourcesDirectory: () => h.resources }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const sweep = await import('../../../src/main/pictures-sweep')
const names = await import('../../../src/shared/pictures')

const TEST_PREFIX = 'b32-pictures-folder-'
h.resources = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
const FOLDER = path.join(h.resources, 'screenshots')
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  const d = h.resources
  if (path.basename(d).startsWith(TEST_PREFIX) && path.dirname(d) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(d, { recursive: true, force: true })
})

/** A file in the folder (or a sub-folder of it), with its date set. */
function put(name: string, mtimeMs: number, bytes = 10, folder = FOLDER): string {
  fs.mkdirSync(folder, { recursive: true })
  const file = path.join(folder, name)
  fs.writeFileSync(file, Buffer.alloc(bytes, 1))
  fs.utimesSync(file, mtimeMs / 1000, mtimeMs / 1000)
  return file
}
const listing = (folder = FOLDER) => (fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [])

beforeEach(() => {
  sweep._resetFetchPicturesForTest()
  fs.rmSync(FOLDER, { recursive: true, force: true })
})
afterEach(() => {
  vi.useRealTimers()
  sweep._resetFetchPicturesForTest()
})

describe('the names: the app\'s pictures, and this build\'s mark', () => {
  it('the three prefixes with a picture extension are the app\'s pictures; nothing else is', () => {
    for (const n of ['screenshot-2026-11-28-101500.jpg', 'clipboard-1234.png', 'clipboard-1-abcd.GIF', 'vision-1700000000000.jpg', 'screenshot-1-a-temp.webp']) {
      expect(names.isAppPictureName(n), n).toBe(true)
    }
    for (const n of ['catalogue.json', 'notes.png', 'screenshot-1.txt', 'clipboard-1', 'Screenshot-1.jpg', 'sub/screenshot-1.jpg', 'sub\\vision-1.jpg', '', 'x-vision-1.jpg']) {
      expect(names.isAppPictureName(n), n).toBe(false)
    }
  })

  it('every name this build writes carries the mark; no name an earlier build wrote does', () => {
    const n = names.tempPictureName('clipboard', '.PNG', 1700000000000.7, 'abcd1234')
    expect(n).toBe('clipboard-1700000000000-abcd1234-temp.png')
    expect(names.isTempPictureName(n)).toBe(true)
    expect(names.isTempPictureName(names.tempPictureName('screenshot', '.jpg', 1, 'ff'))).toBe(true)
    // Names earlier builds wrote: Snap's dated name, the clipboard's, a copied file's, vision's.
    for (const old of ['screenshot-2026-11-28-101500.jpg', 'screenshot-2026-11-28-101500-1.jpg', 'clipboard-1700000000000.jpg', 'clipboard-1700000000000-abcd.png', 'vision-1700000000000.jpg']) {
      expect(names.isTempPictureName(old), old).toBe(false)
    }
    // The mark on a name that is not one of the app's pictures is not this build's.
    expect(names.isTempPictureName('notes-temp.png')).toBe(false)
    expect(names.isTempPictureName('screenshot-1-temp.txt')).toBe(false)
  })

  it('the Settings line\'s state: a count and a size, or nothing when there are none', () => {
    expect(names.formatPictureBytes(0)).toBe('0 B')
    expect(names.formatPictureBytes(512)).toBe('512 B')
    expect(names.formatPictureBytes(3.4 * 1024)).toBe('3.4 KB')
    expect(names.formatPictureBytes(160 * 1024 * 1024)).toBe('160 MB')
    expect(names.formatPictureBytes(1.25 * 1024 ** 3)).toBe('1.3 GB')
    expect(names.picturesStateText({ ok: true, count: 3255, bytes: 160 * 1024 * 1024, oldest: 1 })).toBe('3,255 pictures · 160 MB')
    expect(names.picturesStateText({ ok: true, count: 1, bytes: 2048, oldest: 1 })).toBe('1 picture · 2 KB')
    expect(names.picturesStateText({ ok: true, count: 0, bytes: 0 })).toBeNull()
    expect(names.picturesStateText({ ok: false, why: 'x' })).toBeNull()
    expect(names.picturesStateText(null)).toBeNull()
  })
})

describe('D21: a fetch file goes 60 seconds after its first fetch, or 10 minutes after it was written', () => {
  const T0 = 1_800_000_000_000

  it('writes a marked file of its own, readable by this user only, and lists it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const file = sweep.writeTempPicture('screenshot', Buffer.from('jpeg'), '.jpg')
    expect(path.dirname(file)).toBe(FOLDER)
    expect(path.basename(file)).toMatch(/^screenshot-1800000000000-[0-9a-f]{8}-temp\.jpg$/)
    expect(fs.readFileSync(file, 'utf8')).toBe('jpeg')
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
    expect(sweep.isPendingFetchPicture(path.basename(file))).toBe(true)
  })

  it('never fetched: still there just before 10 minutes, gone at 10 minutes', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const file = sweep.writeTempPicture('clipboard', Buffer.from('a'), '.jpg')
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS - 1)
    expect(fs.existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(fs.existsSync(file)).toBe(false)
    expect(sweep.isPendingFetchPicture(path.basename(file))).toBe(false)
  })

  it('fetched after a minute: gone 60 seconds later, not before; a second fetch moves nothing', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const file = sweep.writeTempPicture('screenshot', Buffer.from('a'), '.jpg')
    const name = path.basename(file)
    vi.advanceTimersByTime(60_000)
    sweep.markPictureFetched(name)
    vi.advanceTimersByTime(30_000)
    sweep.markPictureFetched(name)
    vi.advanceTimersByTime(sweep.FETCHED_PICTURE_MS - 30_000 - 1)
    expect(fs.existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('fetched late: the 10-minute mark comes first and wins', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const file = sweep.writeTempPicture('screenshot', Buffer.from('a'), '.jpg')
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS - 20_000)
    sweep.markPictureFetched(path.basename(file))
    vi.advanceTimersByTime(20_000 - 1)
    expect(fs.existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('a fetch of a name main did not write deletes nothing, ever: an earlier build\'s picture, or one that only looks like this build\'s', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const old = put('screenshot-2026-11-28-101500.jpg', T0 - 86_400_000)
    const lookalike = put('clipboard-1800000000000-deadbeef-temp.jpg', T0)
    for (const f of [old, lookalike]) sweep.markPictureFetched(path.basename(f))
    sweep.markPictureFetched('../escape-temp.jpg')
    sweep.markPictureFetched(42 as never)
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS * 3)
    expect(fs.existsSync(old)).toBe(true)
    expect(fs.existsSync(lookalike)).toBe(true)
  })

  it('only a marked name goes on the list', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(T0)
    const plain = put('clipboard-1800000000000.jpg', T0)
    sweep.noteTempPicture(plain)
    expect(sweep.isPendingFetchPicture(path.basename(plain))).toBe(false)
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS * 2)
    expect(fs.existsSync(plain)).toBe(true)
  })
})

describe('D22: the sweep takes only this build\'s marked files older than 10 minutes, directly in the folder', () => {
  const STAMP = 1_800_000_000_000
  const NOW = STAMP + 5 * 3_600_000
  const OLD = NOW - sweep.TEMP_PICTURE_MAX_MS - 1

  it('takes a marked file written since the build and older than 10 minutes; leaves every other file', () => {
    put('screenshot-1800000000000-aaaa0001-temp.jpg', OLD)
    put('clipboard-1800000000000-aaaa0002-temp.png', STAMP)
    // Marked, but older than this build's stamp: left (a file this build did not write).
    put('screenshot-1700000000000-aaaa0003-temp.jpg', STAMP - 1)
    // Marked and this build's, but younger than 10 minutes: its own timer's.
    put('clipboard-1800000000000-aaaa0004-temp.jpg', NOW - sweep.TEMP_PICTURE_MAX_MS + 1000)
    // Earlier builds' pictures, whatever their date: left for the user's Clear.
    put('screenshot-2026-11-28-101500.jpg', STAMP - 86_400_000)
    put('vision-1800000000000.jpg', OLD)
    put('clipboard-1800000000000.jpg', OLD)
    // Not the app's at all.
    put('notes-temp.png', OLD)
    put('catalogue.json', OLD)
    // In a sub-folder: never.
    put('screenshot-1800000000000-aaaa0005-temp.jpg', OLD, 10, path.join(FOLDER, 'sub'))

    expect(sweep.sweepPictures(FOLDER, NOW, STAMP)).toBe(2)
    expect(listing()).toEqual([
      'catalogue.json',
      'clipboard-1800000000000-aaaa0004-temp.jpg',
      'clipboard-1800000000000.jpg',
      'notes-temp.png',
      'screenshot-1700000000000-aaaa0003-temp.jpg',
      'screenshot-2026-11-28-101500.jpg',
      'sub',
      'vision-1800000000000.jpg',
    ])
    expect(listing(path.join(FOLDER, 'sub'))).toEqual(['screenshot-1800000000000-aaaa0005-temp.jpg'])
  })

  it('with no build stamp (a run that does not know it) sweeps nothing', () => {
    put('screenshot-1800000000000-aaaa0001-temp.jpg', OLD)
    expect(sweep.sweepPictures(FOLDER, NOW, null)).toBe(0)
    expect(listing()).toEqual(['screenshot-1800000000000-aaaa0001-temp.jpg'])
    expect(sweep.buildStamp()).toBeNull()
  })

  it('a missing folder: nothing, and no throw', () => {
    expect(sweep.sweepPictures(path.join(FOLDER, 'not-there'), NOW, STAMP)).toBe(0)
  })

  it('never follows a link: a link named like a marked picture, to a file outside, is left and so is its target', () => {
    const outside = put('target.jpg', OLD, 10, path.join(h.resources, 'outside'))
    fs.mkdirSync(FOLDER, { recursive: true })
    const link = path.join(FOLDER, 'screenshot-1800000000000-aaaa0009-temp.jpg')
    try {
      fs.symlinkSync(outside, link, 'file')
    } catch {
      // No right to make a file link here (Windows without developer mode): nothing to check.
      return
    }
    expect(sweep.sweepPictures(FOLDER, NOW, STAMP)).toBe(0)
    expect(fs.existsSync(outside)).toBe(true)
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true)
  })

  it('the sweep in main starts once: one pass now, then one an hour; a second start adds nothing', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const stop = sweep.startPicturesSweep()
    expect(vi.getTimerCount()).toBe(1)
    const again = sweep.startPicturesSweep()
    expect(vi.getTimerCount()).toBe(1)
    stop()
    again()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('D18, D17: the summary and Clear read the three prefixes directly in the one folder, and nothing else', () => {
  const T = 1_700_000_000_000

  beforeEach(() => {
    put('screenshot-2026-11-28-101500.jpg', T + 3000, 100)
    put('clipboard-1700000000000.png', T + 1000, 20)
    put('vision-1700000000000.jpg', T + 2000, 3)
    put('screenshot-1800000000000-aaaa0001-temp.jpg', T + 4000, 4)
    put('catalogue.json', T, 1000)
    put('notes.png', T, 1000)
    put('screenshot-1.txt', T, 1000)
    put('vision-1.jpg', T, 1000, path.join(FOLDER, 'sub'))
  })

  it('the summary: their count, their size and the oldest one\'s date', () => {
    expect(sweep.summarizePictures()).toEqual({ ok: true, count: 4, bytes: 127, oldest: T + 1000 })
  })

  it('a folder with none, or no folder: none', () => {
    expect(sweep.summarizePictures(path.join(FOLDER, 'empty-not-there'))).toEqual({ ok: true, count: 0, bytes: 0 })
  })

  it('Clear removes those four, and leaves the other files and the sub-folder', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    sweep.noteTempPicture(path.join(FOLDER, 'screenshot-1800000000000-aaaa0001-temp.jpg'))
    expect(sweep.clearPictures()).toEqual({ ok: true, removed: 4, bytes: 127, left: 0 })
    expect(listing()).toEqual(['catalogue.json', 'notes.png', 'screenshot-1.txt', 'sub'])
    expect(listing(path.join(FOLDER, 'sub'))).toEqual(['vision-1.jpg'])
    expect(sweep.isPendingFetchPicture('screenshot-1800000000000-aaaa0001-temp.jpg')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(sweep.summarizePictures()).toEqual({ ok: true, count: 0, bytes: 0 })
  })
})
