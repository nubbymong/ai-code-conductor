/**
 * The old SSH path's paste file (2.1.3-beta.32, plan v3.3 D21, section 3.2
 * L2.2; planning #554; src/main/ipc/clipboard-handlers.ts saveClipboardImage).
 * A paste to a tab on the usual SSH path still needs a file on the app's
 * computer, for the host fetch tool to read. It is written under this build's
 * mark, readable by this user only, put on main's fetch list, and goes 10
 * minutes after it was written if nothing fetches it. A copied image file is
 * copied there and listed the same way. A write that fails pastes nothing.
 *
 * Mutants this must catch: the file written unlisted (it is then kept for
 * good); written under an unmarked name (the sweep could never take it).
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ resources: '', image: null as unknown, copied: null as unknown }))
vi.mock('electron', () => ({ ipcMain: { handle: () => {} } }))
vi.mock('../../../src/main/data-paths', () => ({ getResourcesDirectory: () => h.resources }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/clipboard-image', () => ({ readClipboardImageWithRetry: async () => h.image }))
vi.mock('../../../src/main/clipboard-text', () => ({ readClipboardTextWithRetry: async () => '' }))
vi.mock('../../../src/main/clipboard-file', () => ({ readClipboardImageFilePath: async () => h.copied }))

const { saveClipboardImage } = await import('../../../src/main/ipc/clipboard-handlers')
const sweep = await import('../../../src/main/pictures-sweep')

const TEST_PREFIX = 'b32-clipboard-fetch-'
h.resources = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
const FOLDER = path.join(h.resources, 'screenshots')
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  const d = h.resources
  if (path.basename(d).startsWith(TEST_PREFIX) && path.dirname(d) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(d, { recursive: true, force: true })
})

const bitmap = { getSize: () => ({ width: 10, height: 10 }), resize: () => bitmap, toJPEG: () => Buffer.from('clip-jpeg') }

beforeEach(() => {
  sweep._resetFetchPicturesForTest()
  fs.rmSync(FOLDER, { recursive: true, force: true })
  h.image = null
  h.copied = { error: 'no-image' }
})
afterEach(() => {
  vi.useRealTimers()
  sweep._resetFetchPicturesForTest()
})

describe('the old SSH path\'s paste file: marked, listed, and gone 10 minutes after it was written', () => {
  it('a picture on the clipboard: one marked file of this build, on the list, gone at 10 minutes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(1_800_000_000_000)
    h.image = bitmap
    const r = await saveClipboardImage()
    expect('path' in r).toBe(true)
    const file = (r as { path: string }).path
    expect(path.dirname(file)).toBe(FOLDER)
    expect(path.basename(file)).toMatch(/^clipboard-1800000000000-[0-9a-f]{8}-temp\.jpg$/)
    expect(fs.readFileSync(file, 'utf8')).toBe('clip-jpeg')
    expect(sweep.isPendingFetchPicture(path.basename(file))).toBe(true)
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('a copied image file: its copy is put on the same list', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    fs.mkdirSync(FOLDER, { recursive: true })
    const copy = path.join(FOLDER, 'clipboard-1800000000000-abcd1234-temp.png')
    fs.writeFileSync(copy, 'png')
    h.copied = { path: copy }
    expect(await saveClipboardImage()).toEqual({ path: copy })
    expect(sweep.isPendingFetchPicture(path.basename(copy))).toBe(true)
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS)
    expect(fs.existsSync(copy)).toBe(false)
  })

  it('nothing on the clipboard: nothing written, and the reason', async () => {
    expect(await saveClipboardImage()).toEqual({ error: 'no-image' })
    expect(fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER) : []).toEqual([])
  })

  it('a file that cannot be written: nothing to paste', async () => {
    h.image = bitmap
    // The folder's place is taken by a file, so nothing can be written in it.
    fs.writeFileSync(FOLDER, 'not a folder')
    try {
      expect(await saveClipboardImage()).toEqual({ error: 'no-image' })
    } finally {
      fs.rmSync(FOLDER, { force: true })
    }
  })
})
