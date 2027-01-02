// The splash's debug readings (2.1.3-beta.42, WAIT42 PR 6, #825): off unless CCC_SPLASH_READINGS=1; then the page's console lines that carry the tag are
// logged, the processes' load is logged twice a second, and the time to the splash's first frame and to the app window's show is logged.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeBrowserWindow, world } from '../../helpers/fake-splash-electron'

vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
const logged = vi.hoisted(() => ({ lines: [] as string[] }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: (m: string) => { logged.lines.push(m) } }))
vi.mock('../../../src/main/window-state', () => ({
  loadWindowState: () => ({ x: 200, y: 100, width: 1400, height: 900, isMaximized: false }),
  clampToVisibleDisplay: (s: unknown) => s,
}))

type Mod = typeof import('../../../src/main/splash-window')
let mod: Mod
let metrics = 0
let fakeApp: { getAppMetrics: () => unknown }
const T0 = 2_000_000
const mine = (): string[] => logged.lines.filter((l) => l.startsWith('[splash-readings]'))

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  vi.stubEnv('CCC_FORCE_SPLASH', '1')
  logged.lines.length = 0
  metrics = 0
  world.reset()
  vi.resetModules()
  // The module the splash sees is the one re-made after the reset: its stand-in app is the one to set.
  fakeApp = ((await import('electron')) as unknown as { app: { getAppMetrics: () => unknown } }).app
  fakeApp.getAppMetrics = () => { metrics++; return [{ type: 'Browser', pid: 1, cpu: { percentCPUUsage: 12.34 }, memory: { workingSetSize: 204_800 } }] }
  mod = await import('../../../src/main/splash-window')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('readings are off by default', () => {
  it('no reading is made, no process is asked, and the page is not asked to make any', () => {
    mod.createSplashWindow()
    const splash = world.windows[0]
    splash.emit('ready-to-show')
    vi.advanceTimersByTime(3000)
    expect(mine()).toEqual([])
    expect(metrics).toBe(0)
    expect(splash.loads[0].query.readings).toBeUndefined()
  })

  it('a page console line is not logged when readings are off', () => {
    mod.createSplashWindow()
    world.windows[0].webContents.emit('console-message', { message: '[splash-readings] frames 10' })
    expect(mine()).toEqual([])
  })
})

describe('readings on (CCC_SPLASH_READINGS=1)', () => {
  beforeEach(() => { vi.stubEnv('CCC_SPLASH_READINGS', '1') })

  it('the page is asked for its own readings, by one flag', () => {
    mod.createSplashWindow()
    expect(world.windows[0].loads[0].query.readings).toBe('1')
  })

  it('logs the time to the splash\'s first frame and to the app window\'s show, from the splash\'s making', () => {
    mod.createSplashWindow()
    const splash = world.windows[0]
    vi.advanceTimersByTime(180)
    splash.emit('ready-to-show')
    vi.advanceTimersByTime(520)
    const app = new FakeBrowserWindow({ width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    expect(mine()).toContain('[splash-readings] splash first frame at +180 ms')
    expect(mine()).toContain('[splash-readings] app window shown at +700 ms')
  })

  it('logs the processes twice a second, and stops when the splash is gone', () => {
    mod.createSplashWindow()
    world.windows[0].emit('ready-to-show')
    vi.advanceTimersByTime(2000)
    expect(metrics).toBe(4)
    expect(mine().some((l) => /Browser:1 cpu 12\.3% ws 200 MB/.test(l))).toBe(true)
    mod.closeSplashWindow()
    vi.advanceTimersByTime(1000)
    const after = metrics
    vi.advanceTimersByTime(5000)
    expect(metrics).toBe(after)
  })

  it('logs the page\'s tagged console lines (the electron event object, and the older arguments), and no other', () => {
    mod.createSplashWindow()
    const wc = world.windows[0].webContents
    wc.emit('console-message', { message: '[splash-readings] frames 60 worst 20.1 ms' })
    wc.emit('console-message', {}, 3, '[splash-readings] older shape', 1, 'x')
    wc.emit('console-message', { message: 'some other page line' })
    wc.emit('console-message', { message: 'sneaky [splash-readings] not at the start' })
    expect(mine()).toContain('[splash-readings] frames 60 worst 20.1 ms')
    expect(mine()).toContain('[splash-readings] older shape')
    expect(logged.lines.some((l) => l.includes('some other page line') || l.includes('sneaky'))).toBe(false)
  })

  it('a metrics call that throws costs the splash nothing', () => {
    fakeApp.getAppMetrics = () => { throw new Error('not now') }
    mod.createSplashWindow()
    world.windows[0].emit('ready-to-show')
    expect(() => vi.advanceTimersByTime(1500)).not.toThrow()
  })
})

describe('splash-readings.ts, as written', () => {
  it('lives apart from splash-window.ts, so the splash module keeps its read-only use of app', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const win = readFileSync(join(__dirname, '../../../src/main/splash-window.ts'), 'utf-8')
    expect(win).not.toMatch(/getAppMetrics/)
    const readingsSrc = readFileSync(join(__dirname, '../../../src/main/splash-readings.ts'), 'utf-8')
    expect(readingsSrc).toMatch(/getAppMetrics/)
    expect(readingsSrc).not.toMatch(/ipcMain|webContents\.send|\.session\b|executeJavaScript/)
  })
})
