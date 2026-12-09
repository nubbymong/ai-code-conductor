/**
 * Snap's CI test switch (2.1.3-beta.32, plan v3.3 section 3.2 L2.6; planning
 * #554; src/main/screenshot-capture.ts). A Snap keeps its picture in memory
 * and writes no file. For the Snap checks in CI only (tests/e2e/
 * snap-windows.spec.ts, which read the picture a press took from the
 * screenshots folder), a press also writes it there when the app runs
 * unpackaged with CCC_E2E_SNAP_FILE=1 in the environment it started with.
 *
 *  - The switch is the environment only, read once when main loads the file:
 *    set later, or cleared later, it changes nothing.
 *  - It is off in a packaged app, and when the app cannot say whether it is
 *    packaged; off for any value but 1.
 *  - Off: a Snap writes nothing. On: one file, under a name of its own,
 *    unmarked and not on the fetch list, so the sweep and the fetch timers
 *    never take it from under the CI check.
 *
 * Mutants this must catch: the switch read at each press (a later env change
 * turns it on); the packaged check dropped; a Snap writing its file with the
 * switch off.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ resources: '', app: undefined as undefined | { isPackaged: boolean } }))
vi.mock('electron', () => ({
  // Read at each access, so each fresh load of screenshot-capture sees this test's app.
  app: { get isPackaged() { return h.app?.isPackaged } },
  BrowserWindow: class {},
  desktopCapturer: { getSources: async () => [] },
  dialog: { showMessageBox: async () => ({ response: 1 }) },
  ipcMain: { removeAllListeners: () => {} },
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
  shell: { openExternal: async () => {} },
  systemPreferences: { getMediaAccessStatus: () => 'granted' },
}))
vi.mock('../../../../src/main/data-paths', () => ({ getResourcesDirectory: () => h.resources }))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const ENV = 'CCC_E2E_SNAP_FILE'
const TEST_PREFIX = 'b32-snap-test-switch-'
h.resources = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), TEST_PREFIX)))
const FOLDER = path.join(h.resources, 'screenshots')
afterAll(() => {
  // TEST CLEANUP GUARD: only the folder this file made, by its own prefix, directly in the temp folder.
  const d = h.resources
  if (path.basename(d).startsWith(TEST_PREFIX) && path.dirname(d) === fs.realpathSync.native(os.tmpdir())) fs.rmSync(d, { recursive: true, force: true })
})

const before = process.env[ENV]
const picture = () => ({ isEmpty: () => false, toJPEG: () => Buffer.from('jpeg') }) as unknown as Electron.NativeImage
const listing = () => (fs.existsSync(FOLDER) ? fs.readdirSync(FOLDER).sort() : [])

/** Load screenshot-capture afresh, as main's start does, with these facts. */
async function load(o: { env: string | undefined; app: undefined | { isPackaged: boolean } }) {
  vi.resetModules()
  if (o.env === undefined) delete process.env[ENV]
  else process.env[ENV] = o.env
  h.app = o.app
  const capture = await import('../../../../src/main/screenshot-capture')
  const sweep = await import('../../../../src/main/pictures-sweep')
  return { capture, sweep }
}

beforeEach(() => { fs.rmSync(FOLDER, { recursive: true, force: true }) })
afterEach(() => {
  if (before === undefined) delete process.env[ENV]
  else process.env[ENV] = before
})

describe('the switch: unpackaged, and CCC_E2E_SNAP_FILE=1, and nothing else', () => {
  it('snapTestFileSwitch is on only for a known unpackaged app with the switch set to 1', async () => {
    const { capture } = await load({ env: undefined, app: { isPackaged: false } })
    const on = capture.snapTestFileSwitch
    expect(capture.SNAP_TEST_FILE_ENV).toBe(ENV)
    expect(on({ isPackaged: false, env: { [ENV]: '1' } })).toBe(true)
    expect(on({ isPackaged: true, env: { [ENV]: '1' } })).toBe(false)
    expect(on({ isPackaged: undefined, env: { [ENV]: '1' } })).toBe(false)
    for (const v of ['0', 'true', 'yes', ' 1', '', undefined]) expect(on({ isPackaged: false, env: { [ENV]: v } }), String(v)).toBe(false)
  })

  it('off (unset): a Snap writes nothing, and setting it afterwards changes nothing', async () => {
    const { capture } = await load({ env: undefined, app: { isPackaged: false } })
    expect(capture.snapWritesTestFile()).toBe(false)
    process.env[ENV] = '1'
    expect(capture.snapWritesTestFile()).toBe(false)
    const key = capture.keepSnapPicture(picture())
    expect(key).toMatch(/^snap-[0-9a-f]{24}$/)
    expect(listing()).toEqual([])
  })

  it('a packaged app, or one that cannot say: off, with the switch set', async () => {
    for (const app of [{ isPackaged: true }, undefined]) {
      const { capture } = await load({ env: '1', app })
      expect(capture.snapWritesTestFile(), JSON.stringify(app)).toBe(false)
      capture.keepSnapPicture(picture())
      expect(listing()).toEqual([])
    }
  })

  it('on: each Snap also writes one file of its own, unmarked and off the fetch list; clearing the switch afterwards changes nothing', async () => {
    const { capture, sweep } = await load({ env: '1', app: { isPackaged: false } })
    expect(capture.snapWritesTestFile()).toBe(true)
    delete process.env[ENV]
    expect(capture.snapWritesTestFile()).toBe(true)
    capture.keepSnapPicture(picture())
    capture.keepSnapPicture(picture())
    const files = listing()
    expect(files).toHaveLength(2)
    for (const f of files) {
      expect(f).toMatch(/^screenshot-\d+-[0-9a-f]{8}\.jpg$/)
      expect(sweep.isPendingFetchPicture(f)).toBe(false)
      expect(fs.readFileSync(path.join(FOLDER, f), 'utf8')).toBe('jpeg')
    }
  })
})

describe('nothing but the environment at start reaches the switch: no setting, no imported config, no call from the window', () => {
  const root = path.join(__dirname, '..', '..', '..', '..')
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')

  it('the switch is read in one place, once, from the environment the app started with', () => {
    const src = read('src/main/screenshot-capture.ts')
    expect(src.match(/process\.env/g)).toHaveLength(1)
    expect(src).toMatch(/^const SNAP_TEST_FILE_ON = snapTestFileSwitch\(\{ isPackaged: appIsPackaged\(\), env: process\.env \}\)\r?$/m)
    expect(src.match(/SNAP_TEST_FILE_ON\s*=/g)).toHaveLength(1)
    // No config read, and no channel of its own in this file.
    expect(src).not.toMatch(/readConfig|ipcMain\.(handle|on)\(/)
  })

  it('no other source file names the switch, or asks whether it is on', () => {
    const named: string[] = []
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`
        if (e.isDirectory()) walk(rel)
        else if (/\.(ts|tsx)$/.test(e.name) && /CCC_E2E_SNAP_FILE|SNAP_TEST_FILE_ENV|snapWritesTestFile|snapTestFileSwitch/.test(read(rel))) named.push(rel)
      }
    }
    walk('src')
    expect(named).toEqual(['src/main/screenshot-capture.ts'])
  })
})
