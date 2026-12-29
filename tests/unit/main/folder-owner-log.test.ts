// The app log while the start asks whose its folders are (src/main/folder-owner-start.ts folderOwnerStep), with the
// step's own ports: nothing is written to the file in between, and what was said is written afterwards. The folders and
// the app's own data are this test's; the owner read of Windows is handed in, so nothing is started.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const at = vi.hoisted(() => ({ root: '', ready: async (): Promise<void> => {} }))
vi.unmock('../../../src/main/debug-logger')
vi.mock('child_process', () => ({ execFile: vi.fn(), execFileSync: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: () => at.root, getVersion: () => '2.2.0', whenReady: () => at.ready(), exit: () => {}, isPackaged: true }, dialog: {} }))
vi.mock('../../../src/main/data-paths', () => ({
  getDataDirectory: () => path.join(at.root, 'data'),
  getResourcesDirectory: () => path.join(at.root, 'data', 'resources'),
  dataFoldersUnreadable: () => null,
  isDevOrE2eRun: () => false,
  stopStartWith: () => {},
}))
vi.mock('../../../src/main/owner-only-folders', () => ({ readFolderOwnersWindows: async () => null }))

const settled = (): Promise<void> => new Promise((r) => setTimeout(r, 200))
const log = (): string => {
  try { return fs.readFileSync(path.join(at.root, 'data', 'debug', 'app.log'), 'utf8') } catch { return '' }
}

describe('the app log while the start asks whose its folders are', () => {
  beforeEach(() => {
    at.root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-folder-owner-log-'))
    fs.mkdirSync(path.join(at.root, 'data', 'resources'), { recursive: true })
    vi.resetModules()
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    try { fs.rmSync(at.root, { recursive: true, force: true }) } catch { /* best effort */ }
  })

  // Mutation to prove this can fail: leave holdLog or releaseLog of the step's own ports empty, or hold after ready.
  it('is held from before the wait for the app to be ready until the step is done, and written from then on', async () => {
    const logger = await import('../../../src/main/debug-logger')
    const { folderOwnerStep } = await import('../../../src/main/folder-owner-start')
    let goOn = (): void => {}
    at.ready = () => new Promise<void>((r) => { goOn = r })
    const step = folderOwnerStep(null, () => {})
    await settled()
    logger.logInfo('[test] while it is asked')
    await settled()
    expect(log()).toBe('')
    goOn()
    expect(await step).toBeNull()
    logger.logInfo('[test] after the step')
    await settled()
    const now = log()
    expect(now.indexOf('while it is asked')).toBeGreaterThanOrEqual(0)
    expect(now.indexOf('after the step')).toBeGreaterThan(now.indexOf('while it is asked'))
    logger.closeDebugLogger()
    await settled()
  })

  it('a link at the path itself is told from a folder and from nothing there', async () => {
    const { windowsFolderPorts } = await import('../../../src/main/folder-owner')
    const data = path.join(at.root, 'data')
    const link = path.join(at.root, 'link')
    fs.symlinkSync(data, link, 'junction')
    const { isLink } = windowsFolderPorts()
    expect([await isLink(link), await isLink(data), await isLink(path.join(at.root, 'none'))]).toEqual([true, false, false])
    fs.unlinkSync(link)
  })
})
