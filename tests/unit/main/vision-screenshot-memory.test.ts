/**
 * Vision's screenshot and the host fetch tool (2.1.3-beta.32, plan v3.3 D19,
 * D20, D21, section 3.2 L2.2, L2.3; planning #554).
 *
 *  - VisionManager's screenshot returns the picture from memory and writes
 *    nothing (until this beta each one was saved in the shared screenshots
 *    folder, kept for good, and read back from there).
 *  - vision_screenshot's answer (conductor-mcp-server visionScreenshotResult):
 *    the picture inline, and with saveTo a copy where the rule allows, a line
 *    naming the file written or saying why not; a refused copy still returns
 *    the picture.
 *  - fetch_host_screenshot's read (imageFileToMcpContent) marks a fetch file
 *    main wrote fetched, so it goes 60 seconds later; it deletes no name main
 *    did not write.
 *
 * Mutants this must catch (each red here, see the lane's journal): the
 * screenshot written to the folder again; the copy written with no rule (a
 * remote tab's saveTo written); the fetch never marked (the file waits 10
 * minutes); a fetch of an unlisted name deleting it.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ resources: '', size: { width: 800, height: 600 }, resized: [] as unknown[] }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '.', getPath: () => h.resources, getVersion: () => '0.0.0', on: () => {} },
  BrowserWindow: class { static getAllWindows() { return [] } },
  nativeImage: {
    createFromBuffer: (buf: Buffer) => ({
      getSize: () => h.size,
      resize: (o: unknown) => { h.resized.push(o); return { toJPEG: () => Buffer.from('downscaled') } },
      toPNG: () => Buffer.concat([Buffer.from('png:'), buf]),
    }),
  },
  ipcMain: { handle: () => {}, on: () => {}, removeHandler: () => {} },
  WebContentsView: class {},
  net: {},
  session: {},
  dialog: {},
}))
vi.mock('../../../src/main/data-paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/data-paths')>()),
  getResourcesDirectory: () => h.resources,
}))
// The fetch tool reads the folder through setup-handlers' re-export.
vi.mock('../../../src/main/ipc/setup-handlers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/ipc/setup-handlers')>()),
  getResourcesDirectory: () => h.resources,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }))

const { _setCdpForTest, VisionManager } = await import('../../../src/main/vision-manager')
const { visionScreenshotResult, imageFileToMcpContent } = await import('../../../src/main/conductor-mcp-server')
const { realSaveToDisk, SAVE_TO_LINES } = await import('../../../src/main/picture-save')
const sweep = await import('../../../src/main/pictures-sweep')

const TEST_PREFIX = 'b32-vision-memory-'
h.resources = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
const FOLDER = path.join(h.resources, 'screenshots')
const PROJECT = path.join(h.resources, 'project')
fs.mkdirSync(PROJECT, { recursive: true })
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  const d = h.resources
  if (path.basename(d).startsWith(TEST_PREFIX) && path.dirname(d) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(d, { recursive: true, force: true })
})

/** A browser with one page, as chrome-remote-interface answers it. */
function fakeCdp() {
  const targets: Array<{ id: string; type: string; title: string; url: string }> = []
  let next = 1
  const page = () => ({
    Page: { enable: async () => {}, navigate: async () => {}, loadEventFired: async () => {}, captureScreenshot: async () => ({ data: Buffer.from('jpeg-bytes').toString('base64') }), reload: async () => {} },
    Runtime: { enable: async () => {}, evaluate: async () => ({ result: { value: undefined } }) },
    Emulation: { setDeviceMetricsOverride: async () => {} },
    Input: { dispatchMouseEvent: async () => {}, dispatchKeyEvent: async () => {} },
    close: async () => {},
  })
  const root = () => ({
    Target: {
      createBrowserContext: async () => ({ browserContextId: 'ctx-1' }),
      createTarget: async () => { const id = `tgt-${next++}`; targets.push({ id, type: 'page', title: '', url: 'about:blank' }); return { targetId: id } },
      closeTarget: async () => {},
      disposeBrowserContext: async () => {},
    },
    close: async () => {},
  })
  const cdp: any = async (o: any) => (o && o.target ? page() : root())
  cdp.List = async () => targets.map((t) => ({ ...t }))
  return cdp
}

const listing = () => (fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).sort() : [])

beforeEach(() => {
  h.size = { width: 800, height: 600 }
  h.resized = []
  sweep._resetFetchPicturesForTest()
  fs.rmSync(FOLDER, { recursive: true, force: true })
})
afterEach(() => {
  vi.useRealTimers()
  sweep._resetFetchPicturesForTest()
})

describe('VisionManager\'s screenshot: the picture from memory, and no file', () => {
  let vm: InstanceType<typeof VisionManager>
  afterEach(async () => { await vm.stop(); _setCdpForTest(null) })

  it('a page that fits: its bytes as they came, inline; the screenshots folder is not made', async () => {
    _setCdpForTest(fakeCdp())
    vm = new VisionManager(9222, 'chrome')
    await vm.start(() => null)
    const r = await vm.executeCommand({ command: 'screenshot', args: [], sessionId: 'tab-1' })
    expect(r).toEqual({ ok: true, image: { base64: Buffer.from('jpeg-bytes').toString('base64'), mimeType: 'image/jpeg' } })
    expect('path' in r).toBe(false)
    expect(fs.existsSync(FOLDER)).toBe(false)
  })

  it('a wide page: downscaled to 1280 wide, inline; still no file', async () => {
    h.size = { width: 2560, height: 1440 }
    _setCdpForTest(fakeCdp())
    vm = new VisionManager(9222, 'chrome')
    await vm.start(() => null)
    const r = await vm.executeCommand({ command: 'screenshot', args: [], sessionId: 'tab-1' })
    expect(r).toEqual({ ok: true, image: { base64: Buffer.from('downscaled').toString('base64'), mimeType: 'image/jpeg' } })
    expect(h.resized).toEqual([{ width: 1280, height: 720 }])
    expect(listing()).toEqual([])
  })
})

describe('vision_screenshot\'s answer: the picture inline; saveTo keeps a copy only where the rule allows', () => {
  const jpeg = Buffer.from('jpeg-bytes')
  const shot = { ok: true, image: { base64: jpeg.toString('base64'), mimeType: 'image/jpeg' as const } }
  const picture = { type: 'image', data: jpeg.toString('base64'), mimeType: 'image/jpeg' }
  const deps = (where: 'local' | 'remote' | 'gone' = 'local') => ({
    session: vi.fn(async (sessionId: string | null) => ({ sessionId, where, ownFolders: [PROJECT], otherFolders: [], tempFolder: null })),
    disk: realSaveToDisk(() => null),
    toPng: vi.fn(async (b: Buffer) => Buffer.concat([Buffer.from('png:'), b])),
  })

  it('no saveTo: the picture alone; nothing asked of the disk', async () => {
    const d = deps()
    const before = fs.readdirSync(PROJECT)
    for (const none of [undefined, null, '']) {
      expect(await visionScreenshotResult(shot, none, 'tab-1', d)).toEqual({ content: [picture] })
    }
    expect(d.session).not.toHaveBeenCalled()
    expect(fs.readdirSync(PROJECT)).toEqual(before)
    expect(listing()).toEqual([])
  })

  it('a failed screenshot, or one with no picture: the error, and no picture', async () => {
    const failed = await visionScreenshotResult({ ok: false, error: 'Not connected' }, undefined, 'tab-1', deps())
    expect(JSON.stringify(failed)).toContain('Not connected')
    expect(JSON.stringify(failed)).not.toContain('"type":"image"')
    const empty = await visionScreenshotResult({ ok: true }, undefined, 'tab-1', deps())
    expect(JSON.stringify(empty)).toContain('The screenshot returned no picture.')
  })

  it('saveTo a .jpg in the project folder: the picture, and the file written with its bytes, named in the line', async () => {
    const file = path.join(PROJECT, 'page.jpg')
    const d = deps()
    const r = await visionScreenshotResult(shot, file, 'tab-1', d)
    expect(r).toEqual({ content: [picture, { type: 'text', text: JSON.stringify({ saved: file }) }] })
    expect(fs.readFileSync(file)).toEqual(jpeg)
    expect(d.session).toHaveBeenCalledWith('tab-1')
    expect(d.toPng).not.toHaveBeenCalled()
  })

  it('saveTo a .png: the copy is a PNG', async () => {
    const file = path.join(PROJECT, 'page.png')
    const d = deps()
    await visionScreenshotResult(shot, file, 'tab-1', d)
    expect(d.toPng).toHaveBeenCalledTimes(1)
    expect(fs.readFileSync(file, 'utf8')).toBe('png:jpeg-bytes')
  })

  it('a refused saveTo still returns the picture, with the reason; nothing is written', async () => {
    const remote = await visionScreenshotResult(shot, path.join(PROJECT, 'remote.jpg'), 'tab-1', deps('remote'))
    expect(remote).toEqual({ content: [picture, { type: 'text', text: JSON.stringify({ saved: false, why: SAVE_TO_LINES.remote }) }] })
    const outside = await visionScreenshotResult(shot, path.join(h.resources, 'outside.jpg'), 'tab-1', deps())
    expect(outside.content[1]).toEqual({ type: 'text', text: JSON.stringify({ saved: false, why: SAVE_TO_LINES.outside }) })
    const unbound = await visionScreenshotResult(shot, path.join(PROJECT, 'unbound.jpg'), null, deps())
    expect(unbound.content[1]).toEqual({ type: 'text', text: JSON.stringify({ saved: false, why: SAVE_TO_LINES['no-session'] }) })
    expect(fs.existsSync(path.join(PROJECT, 'remote.jpg'))).toBe(false)
    expect(fs.existsSync(path.join(h.resources, 'outside.jpg'))).toBe(false)
    expect(fs.existsSync(path.join(PROJECT, 'unbound.jpg'))).toBe(false)
  })

  it('a session that cannot be read: the picture, and not saved', async () => {
    const d = { ...deps(), session: vi.fn(async () => { throw new Error('gone') }) }
    const r = await visionScreenshotResult(shot, path.join(PROJECT, 'x.jpg'), 'tab-1', d)
    expect(r.content[0]).toEqual(picture)
    expect(r.content[1]).toEqual({ type: 'text', text: JSON.stringify({ saved: false, why: 'not saved: the file could not be written' }) })
  })
})

describe('fetch_host_screenshot\'s read marks a fetch file main wrote, and deletes nothing else', () => {
  it('a fetch file: read inline, then gone 60 seconds later', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(1_800_000_000_000)
    const file = sweep.writeTempPicture('clipboard', Buffer.from('fetch-me'), '.jpg')
    const r = imageFileToMcpContent(path.basename(file))
    expect(r.content[0]).toEqual({ type: 'image', data: Buffer.from('fetch-me').toString('base64'), mimeType: 'image/jpeg' })
    vi.advanceTimersByTime(sweep.FETCHED_PICTURE_MS - 1)
    expect(fs.existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('a picture an earlier build kept: read, and left where it is', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    fs.mkdirSync(FOLDER, { recursive: true })
    const old = path.join(FOLDER, 'screenshot-2026-11-28-101500.jpg')
    fs.writeFileSync(old, 'old')
    expect(imageFileToMcpContent(path.basename(old)).content[0]).toMatchObject({ type: 'image' })
    vi.advanceTimersByTime(sweep.TEMP_PICTURE_MAX_MS * 3)
    expect(fs.existsSync(old)).toBe(true)
  })

  it('a name with a folder in it: refused, nothing read or marked', () => {
    for (const bad of ['../x.jpg', 'sub/x.jpg', 'sub\\x.jpg', '']) {
      expect(imageFileToMcpContent(bad)).toMatchObject({ isError: true })
    }
  })
})
