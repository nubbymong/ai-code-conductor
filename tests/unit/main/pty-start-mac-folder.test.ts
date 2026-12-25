/**
 * On a Mac, a tab on this computer in a folder macOS guards waits for the
 * app's notice before it starts; a tab closed while it waits starts nothing.
 * The start's own refusal of an option stands for "the start ran".
 */
import { describe, it, expect, vi, afterAll, beforeEach } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => unknown>()
const listeners = new Map<string, (...a: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => { handlers.set(ch, fn) },
    on: (ch: string, fn: (...a: unknown[]) => unknown) => { listeners.set(ch, fn) },
  },
  BrowserWindow: class {},
}))
vi.mock('../../../src/main/pty-manager', () => ({
  spawnPty: vi.fn(), writePty: vi.fn(), resizePty: vi.fn(), killPty: vi.fn(),
  isSessionLiveOrStarting: () => false,
  isSessionWritable: () => false,
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/sessions/close-tab', () => ({ closeTab: vi.fn() }))
const told: Array<{ dir: string; done: () => void }> = []
vi.mock('../../../src/main/mac-permission', () => ({
  guardedFolder: (dir: string) => dir.includes('Documents'),
  beforeFolder: (dir: string) => new Promise<void>((done) => { told.push({ dir, done }) }),
}))

const { registerPtyHandlers } = await import('../../../src/main/ipc/pty-handlers')
registerPtyHandlers(() => ({} as never))
const spawn = handlers.get('pty:spawn')!
const SID = 'a1b2c3d4e5f6a1b2c3d4e5f6'
/** Options the start itself refuses, so a start that ran says so. */
const refused = (cwd: string) => ({ cwd, cols: 'not a number' })
const ran = (cwd: string, over: Record<string, unknown> = {}) =>
  Promise.resolve().then(() => spawn({}, SID, { ...refused(cwd), ...over })).then(() => 'nothing started', () => 'the start ran')

const realPlatform = process.platform
const on = (platform: string) => Object.defineProperty(process, 'platform', { value: platform, configurable: true })
beforeEach(() => { told.length = 0; on('darwin') })
afterAll(() => { on(realPlatform) })

describe('a start in a folder macOS guards', () => {
  it('waits for the notice, then starts', async () => {
    let settled = false
    const end = ran('/Users/sam/Documents/app').then((r) => { settled = true; return r })
    await new Promise((r) => setTimeout(r, 0))
    expect(told.map((t) => t.dir)).toEqual(['/Users/sam/Documents/app'])
    expect(settled).toBe(false)
    told[0].done()
    expect(await end).toBe('the start ran')
  })

  it('a tab closed while it waits starts nothing', async () => {
    const end = ran('/Users/sam/Documents/app')
    await new Promise((r) => setTimeout(r, 0))
    listeners.get('pty:kill')!({}, SID)
    told[0].done()
    expect(await end).toBe('nothing started')
  })

  it('a second start of the tab while the first waits: one start', async () => {
    const first = ran('/Users/sam/Documents/app')
    const second = ran('/Users/sam/Documents/app')
    await new Promise((r) => setTimeout(r, 0))
    told.forEach((t) => t.done())
    expect([await first, await second]).toEqual(['nothing started', 'the start ran'])
  })

  it('another folder, a tab on another machine and another system start at once', async () => {
    expect(await ran('/Users/sam/code')).toBe('the start ran')
    expect(await ran('/Users/sam/Documents/app', { ssh: { host: 'box.lan', port: 22, username: 'builder', remotePath: '~' } })).toBe('the start ran')
    for (const platform of ['win32', 'linux']) {
      on(platform)
      expect(await ran('/Users/sam/Documents/app'), platform).toBe('the start ran')
    }
    expect(told).toEqual([])
  })
})
