/**
 * The pictures folder in main (2.1.3-beta.32, plan v3.3 D17, D18, D21, D22,
 * section 3.2 L2.2, L2.4, L2.5): src/main/pictures-sweep.ts and
 * the names in src/shared/pictures.ts, against a real folder of this file's
 * own in the temp folder (the resources folder is pointed at it).
 *
 *  - The names: the three prefixes are the app's pictures; the mark is on the
 *    names the fetch-file builds wrote, and on no name an earlier build wrote.
 *    (The fetch files themselves, D21, went with the old SSH path's host fetch
 *    tool in 2.1.3-beta.40; the sweep still takes what such a build left.)
 *  - D22, the sweep: only marked files dated on or after the day the mark came
 *    in and older than 10 minutes, directly in the folder. The date is a fixed
 *    one, not the running build's own time: a fetch file the previous run left
 *    when an update restarted the app was written by an OLDER build, and is
 *    taken. The sweep runs at start, again 10 minutes after it, and every
 *    hour. (Never through a link: pictures-sweep-links.test.ts, which plants
 *    links.)
 *  - D18, the summary: the count, the size and the oldest, of the three
 *    prefixes directly in the folder.
 *  - D17, Clear: the three prefixes directly in the folder and nothing else.
 *
 * Mutants this must catch (each red here, see the lane's journal): the sweep
 * without the date, or without the mark; the sweep's date put back to the
 * running build's own time (a file an older build wrote is then left for
 * good); the sweep's 10-minute follow-up pass dropped; Clear taking every file
 * in the folder; the summary counting a sub-folder's files; a pass taking a
 * file another pass is removing (two Clears at once then count a picture
 * twice where both removals succeed, as on Windows).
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
  fs.rmSync(FOLDER, { recursive: true, force: true })
})
afterEach(() => {
  vi.useRealTimers()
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

  it('a name a build of the fetch-file days wrote carries the mark; no name an earlier build wrote does', () => {
    expect(names.isTempPictureName('clipboard-1700000000000-abcd1234-temp.png')).toBe(true)
    expect(names.isTempPictureName('screenshot-1-ff-temp.jpg')).toBe(true)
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

describe('D22: the sweep takes only marked files dated since the mark came in and older than 10 minutes, directly in the folder', () => {
  const SINCE = names.TEMP_PICTURE_SINCE_MS
  const NOW = SINCE + 5 * 3_600_000
  const OLD = NOW - sweep.TEMP_PICTURE_MAX_MS - 1

  it('takes a marked file dated since the mark came in and older than 10 minutes; leaves every other file', async () => {
    put('screenshot-1800000000000-aaaa0001-temp.jpg', OLD)
    put('clipboard-1800000000000-aaaa0002-temp.png', SINCE)
    // Marked, but dated before the mark came in: left (no build wrote it).
    put('screenshot-1700000000000-aaaa0003-temp.jpg', SINCE - 1)
    // Marked and in date, but younger than 10 minutes: its own timer's.
    put('clipboard-1800000000000-aaaa0004-temp.jpg', NOW - sweep.TEMP_PICTURE_MAX_MS + 1000)
    // Earlier builds' pictures, whatever their date: left for the user's Clear.
    put('screenshot-2026-11-28-101500.jpg', SINCE - 86_400_000)
    put('vision-1800000000000.jpg', OLD)
    put('clipboard-1800000000000.jpg', OLD)
    // Not the app's at all.
    put('notes-temp.png', OLD)
    put('catalogue.json', OLD)
    // In a sub-folder: never.
    put('screenshot-1800000000000-aaaa0005-temp.jpg', OLD, 10, path.join(FOLDER, 'sub'))

    expect(await sweep.sweepPictures(FOLDER, NOW, SINCE)).toBe(2)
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

  it('a date that is not a number sweeps nothing', async () => {
    put('screenshot-1800000000000-aaaa0001-temp.jpg', OLD)
    expect(await sweep.sweepPictures(FOLDER, NOW, Number.NaN)).toBe(0)
    expect(listing()).toEqual(['screenshot-1800000000000-aaaa0001-temp.jpg'])
  })

  it('a missing folder: nothing, and no throw', async () => {
    expect(await sweep.sweepPictures(path.join(FOLDER, 'not-there'), NOW, SINCE)).toBe(0)
  })

  it('the mark came in on 2026-12-08, before any build that writes it', () => {
    expect(SINCE).toBe(Date.UTC(2026, 11, 8))
  })

  // Never through a link: pictures-sweep-links.test.ts (it plants links, so it
  // runs in CI and on the test VM only).

  describe('in main', () => {
    const MIN = 60_000
    let stop: (() => void) | null = null
    afterEach(() => { stop?.(); stop = null })

    it('the start takes, on the app\'s own folder, a marked file an OLDER build left (older than the running build), and leaves a younger one and an unmarked one', async () => {
      const T0 = Date.now()
      // 11 minutes old: written by the previous run, which ended with an update restart.
      const left = put('clipboard-1800000000000-aaaa0001-temp.jpg', T0 - 11 * MIN)
      const young = put('clipboard-1800000000000-aaaa0002-temp.jpg', T0 - 2 * MIN)
      const unmarked = put('vision-1800000000000.jpg', T0 - 11 * MIN)
      stop = sweep.startPicturesSweep()
      await vi.waitFor(() => expect(fs.existsSync(left)).toBe(false))
      expect(fs.existsSync(young)).toBe(true)
      expect(fs.existsSync(unmarked)).toBe(true)
    })

    it('one pass on the app\'s own folder answers how many it took, as of the time it is given', async () => {
      const T0 = Date.now()
      const f = put('clipboard-1800000000000-aaaa0003-temp.jpg', T0 - 5 * MIN)
      expect(await sweep.picturesSweepPass(T0)).toBe(0)
      expect(fs.existsSync(f)).toBe(true)
      expect(await sweep.picturesSweepPass(T0 + 5 * MIN + 1)).toBe(1)
      expect(fs.existsSync(f)).toBe(false)
    })

    it('runs a pass now, one 10 minutes after the start (for a file still younger than that at the start), then one an hour; a second start adds nothing', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
      vi.setSystemTime(1_800_000_000_000)
      const pass = vi.fn(async (_now: number) => 0)
      stop = sweep.startPicturesSweep(pass)
      expect(pass).toHaveBeenCalledTimes(1)
      expect(pass).toHaveBeenLastCalledWith(1_800_000_000_000)
      const again = sweep.startPicturesSweep(pass)
      expect(pass).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(2)
      vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS)
      expect(pass).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(1_000)
      expect(pass).toHaveBeenCalledTimes(2)
      vi.advanceTimersByTime(sweep.PICTURES_SWEEP_EVERY_MS - sweep.TEMP_PICTURE_MAX_MS - 1_000)
      expect(pass).toHaveBeenCalledTimes(3)
      vi.advanceTimersByTime(sweep.PICTURES_SWEEP_EVERY_MS)
      expect(pass).toHaveBeenCalledTimes(4)
      expect(pass).toHaveBeenLastCalledWith(1_800_000_000_000 + 2 * sweep.PICTURES_SWEEP_EVERY_MS)
      stop()
      again()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('a pass that throws or rejects stops nothing: the next one still runs', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
      const pass = vi.fn<(now: number) => Promise<number>>()
      pass.mockImplementationOnce(() => { throw new Error('sync') })
      pass.mockImplementationOnce(async () => { throw new Error('async') })
      pass.mockResolvedValue(0)
      stop = sweep.startPicturesSweep(pass)
      vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS + 1_000)
      vi.advanceTimersByTime(sweep.PICTURES_SWEEP_EVERY_MS)
      expect(pass).toHaveBeenCalledTimes(3)
    })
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

  it('the summary: their count, their size and the oldest one\'s date', async () => {
    expect(await sweep.summarizePictures()).toEqual({ ok: true, count: 4, bytes: 127, oldest: T + 1000 })
  })

  it('a folder with none, or no folder: none', async () => {
    expect(await sweep.summarizePictures(path.join(FOLDER, 'empty-not-there'))).toEqual({ ok: true, count: 0, bytes: 0 })
  })

  it('Clear removes those four, and leaves the other files and the sub-folder', async () => {
    expect(await sweep.clearPictures()).toEqual({ ok: true, removed: 4, bytes: 127, left: 0 })
    expect(listing()).toEqual(['catalogue.json', 'notes.png', 'screenshot-1.txt', 'sub'])
    expect(listing(path.join(FOLDER, 'sub'))).toEqual(['vision-1.jpg'])
    expect(await sweep.summarizePictures()).toEqual({ ok: true, count: 0, bytes: 0 })
  })

  it('two Clears at once (a double press) remove each picture once: nothing is counted twice, and nothing a file already gone is reported as left', async () => {
    const [a, b] = await Promise.all([sweep.clearPictures(), sweep.clearPictures()])
    expect(a.ok && b.ok).toBe(true)
    if (a.ok && b.ok) {
      expect(a.removed + b.removed).toBe(4)
      expect(a.bytes + b.bytes).toBe(127)
      expect(a.left + b.left).toBe(0)
    }
    expect(listing()).toEqual(['catalogue.json', 'notes.png', 'screenshot-1.txt', 'sub'])
  })

  it('two Clears at once count each picture once where two removals of one file can both succeed, as on Windows (made so on every system)', async () => {
    // Windows can answer success to two removals of one file at once: each
    // opens the file and marks it for deletion before either closes it (seen
    // once in CI, the test above: 5 removed of 4). The removal here answers
    // so on every system: one that finds the file there succeeds. Each is
    // held until both Clears' four are under way, or for 200 ms when the
    // second Clear starts none of its own (it leaves them to the first).
    let calls = 0
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const timer = setTimeout(() => release(), 200)
    const unlink = vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
      const there = fs.existsSync(file as string)
      if (++calls >= 8) release()
      await gate
      if (!there) throw Object.assign(new Error('gone'), { code: 'ENOENT' })
      fs.rmSync(file as string, { force: true })
    })
    try {
      const [a, b] = await Promise.all([sweep.clearPictures(), sweep.clearPictures()])
      expect(a.ok && b.ok).toBe(true)
      if (a.ok && b.ok) {
        expect(a.removed + b.removed).toBe(4)
        expect(a.bytes + b.bytes).toBe(127)
        expect(a.left + b.left).toBe(0)
      }
    } finally {
      clearTimeout(timer)
      unlink.mockRestore()
    }
    expect(listing()).toEqual(['catalogue.json', 'notes.png', 'screenshot-1.txt', 'sub'])
  })

  it('a folder that cannot be read says so, in a line with no path: the summary and Clear', async () => {
    // A file where the folder should be: readdir answers an error code, never a path.
    const notAFolder = path.join(h.resources, 'a-file')
    fs.writeFileSync(notAFolder, 'x')
    const s = await sweep.summarizePictures(notAFolder)
    const c = await sweep.clearPictures(notAFolder)
    for (const answer of [s, c]) {
      expect(answer.ok).toBe(false)
      expect('why' in answer ? answer.why : '').toMatch(/^the folder could not be read \([A-Z]+\)$/)
      expect(JSON.stringify(answer)).not.toContain('a-file')
    }
  })

  it('a large folder is read and cleared a batch at a time, and main\'s loop runs between the batches', async () => {
    fs.rmSync(FOLDER, { recursive: true, force: true })
    for (let i = 0; i < 200; i++) put(`vision-${1_700_000_000_000 + i}.jpg`, 1_700_000_000_000, 5)
    // The event loop's own turns: each one is a chance for main to answer something else.
    let turns = 0
    let spinning = true
    const spin = (): void => { if (!spinning) return; turns++; setImmediate(spin) }
    setImmediate(spin)
    try {
      expect(await sweep.summarizePictures()).toMatchObject({ ok: true, count: 200, bytes: 1000 })
      expect(await sweep.clearPictures()).toEqual({ ok: true, removed: 200, bytes: 1000, left: 0 })
    } finally { spinning = false }
    expect(listing()).toEqual([])
    // Not a measure of speed: the work is not one synchronous block, so the loop turned while it ran.
    expect(turns).toBeGreaterThan(0)
  })
})
