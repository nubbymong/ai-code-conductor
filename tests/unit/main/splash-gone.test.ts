// How the app window learns of the splash (2.1.3-beta.42, WAIT42 PR 6, #825), main to window:
//  - whether one is up goes into the window's load address (splash=1), only when a splash window exists as the page is loaded;
//  - that it has gone is one more step on app:step, splash-gone, sent when the splash's window is destroyed, whatever ended it (the
//    hand-over, a page that did not load or died, the backstop), and again at the end of every page load while no splash is up
//    (a reload keeps the address, and a splash can end before the page is there).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeBrowserWindow, world } from '../../helpers/fake-splash-electron'
import { mainIndexSource } from '../../helpers/app-window-events'

vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn() }))
vi.mock('../../../src/main/window-state', () => ({
  loadWindowState: () => ({ x: 200, y: 100, width: 1400, height: 900, isMaximized: false }),
  clampToVisibleDisplay: (s: unknown) => s,
}))

type Mod = typeof import('../../../src/main/splash-window')
type Steps = typeof import('../../../src/main/app-steps')
let mod: Mod
let steps: Steps
let splash: FakeBrowserWindow
let app: FakeBrowserWindow
const T0 = 4_000_000

const gone = (): number => app.webContents.sent.filter((s) => s.channel === 'app:step' && (s.payload as { step?: string }).step === 'splash-gone').length
const heard = (): unknown[] => app.webContents.sent.map((s) => s.payload)

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  vi.stubEnv('CCC_FORCE_SPLASH', '1')
  world.reset()
  vi.resetModules()
  mod = await import('../../../src/main/splash-window')
  steps = await import('../../../src/main/app-steps')
  app = new FakeBrowserWindow({ width: 1400, height: 900 })
  steps.setStepWindow(() => app as never)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

function open(): void {
  mod.createSplashWindow()
  splash = world.windows.find((w) => w !== app)!
  splash.emit('ready-to-show')
}

describe('splash=1 in the window\'s load address', () => {
  it('is there only while a splash window exists', () => {
    expect(mod.appPageQuery(), 'no splash made').toEqual({})
    open()
    expect(mod.appPageQuery()).toEqual({ splash: '1' })
    mod.splashWord(false)
    vi.advanceTimersByTime(20_000)
    expect(splash.destroyed).toBe(true)
    expect(mod.appPageQuery(), 'a splash that is gone').toEqual({})
  })

  it('is there from the splash\'s creation, before it has drawn its first frame (the page loads at once after)', () => {
    mod.createSplashWindow()
    expect(mod.appPageQuery()).toEqual({ splash: '1' })
  })

  it('is not there for a splash that was skipped (an end-to-end run, a page that is not found)', () => {
    vi.stubEnv('CCC_FORCE_SPLASH', '0')
    vi.stubEnv('CCC_E2E_DATA_DIR', '/some/data/dir')
    mod.createSplashWindow()
    expect(world.windows.filter((w) => w !== app)).toHaveLength(0)
    expect(mod.appPageQuery()).toEqual({})
  })

  it('goes into a development address too, beside what it has, and into none that already has it', () => {
    open()
    expect(mod.withSplashFlag('http://localhost:5173/')).toBe('http://localhost:5173/?splash=1')
    expect(mod.withSplashFlag('http://localhost:5173/?a=1#x')).toBe('http://localhost:5173/?a=1&splash=1#x')
    expect(mod.withSplashFlag('http://localhost:5173/?splash=1')).toBe('http://localhost:5173/?splash=1')
  })

  it('leaves a development address alone with no splash up, and one that is no address as it is', () => {
    expect(mod.withSplashFlag('http://localhost:5173/')).toBe('http://localhost:5173/')
    open()
    expect(mod.withSplashFlag('not an address')).toBe('not an address')
  })

  it('index.ts puts it into both ways of loading the page, and asks at the time of the load', () => {
    const src = mainIndexSource()
    expect(/mainWindow\.loadURL\(withSplashFlag\(process\.env\.ELECTRON_RENDERER_URL\)\)/.test(src), 'the development address').toBe(true)
    expect(/mainWindow\.loadFile\(join\(__dirname, '\.\.\/renderer\/index\.html'\), \{ query: appPageQuery\(\) \}\)/.test(src), 'the built page').toBe(true)
  })
})

describe('splash-gone: one word when the splash\'s window is destroyed, whatever ended it', () => {
  it('the hand-over: after the fade, the window destroyed', () => {
    open()
    mod.splashWord(false)
    vi.advanceTimersByTime(5200)
    expect(gone(), 'not before the window is destroyed').toBe(0)
    vi.advanceTimersByTime(1000)
    expect(splash.destroyed).toBe(true)
    expect(gone()).toBe(1)
  })

  it('the hand-over into a cover (the dock, then the fade)', () => {
    open()
    mod.revealAppWindow(app as never, { maximize: false })
    mod.splashWord(true)
    vi.advanceTimersByTime(5200 + 450 + 1000)
    expect(splash.destroyed).toBe(true)
    expect(gone()).toBe(1)
  })

  it('a page that did not load', () => {
    open()
    splash.webContents.emit('did-fail-load')
    vi.advanceTimersByTime(1000)
    expect(splash.destroyed).toBe(true)
    expect(gone()).toBe(1)
  })

  it('a page that died', () => {
    open()
    splash.webContents.emit('render-process-gone')
    vi.advanceTimersByTime(1000)
    expect(splash.destroyed).toBe(true)
    expect(gone()).toBe(1)
  })

  it('the backstop: no word ever, 15 s, and the word goes all the same', () => {
    open()
    vi.advanceTimersByTime(15_000 + 1000)
    expect(splash.destroyed).toBe(true)
    expect(gone()).toBe(1)
  })

  it('an end by the code (a failed window, a headless run) says it too', () => {
    open()
    mod.closeSplashWindow()
    vi.advanceTimersByTime(1000)
    expect(gone()).toBe(1)
  })

  it('a window destroyed by anything else, at any moment, says it once', () => {
    open()
    splash.destroy()
    expect(gone()).toBe(1)
  })

  it('a second end, at the same time or later, says nothing more', () => {
    open()
    mod.closeSplashWindow()
    mod.closeSplashWindow()
    vi.advanceTimersByTime(30_000)
    expect(gone()).toBe(1)
  })

  it('a send that fails (no window, a destroyed one) never stops the splash from going', () => {
    open()
    steps.setStepWindow(() => null)
    mod.closeSplashWindow()
    vi.advanceTimersByTime(1000)
    expect(splash.destroyed).toBe(true)
  })

  it('it is the step of the union, sent to the app window and to no other', () => {
    open()
    mod.closeSplashWindow()
    vi.advanceTimersByTime(1000)
    expect(heard()).toEqual([{ step: 'splash-gone' }])
    expect(splash.webContents.sent).toEqual([])
  })
})

describe('splash-gone again at the end of every page load while no splash is up', () => {
  it('a page load with a splash up says nothing: the splash will say it when it goes', () => {
    open()
    mod.noteAppPageLoaded()
    expect(gone()).toBe(0)
  })

  it('a reload after the splash is gone says it again, each time', () => {
    open()
    mod.closeSplashWindow()
    vi.advanceTimersByTime(1000)
    expect(gone()).toBe(1)
    mod.noteAppPageLoaded()
    mod.noteAppPageLoaded()
    expect(gone()).toBe(3)
  })

  it('a start with no splash says it at the end of its page load', () => {
    mod.noteAppPageLoaded()
    expect(gone()).toBe(1)
  })

  it('index.ts asks at every page load of the app window', () => {
    expect(/mainWindow\.webContents\.on\('did-finish-load', \(\) => noteAppPageLoaded\(\)\)/.test(mainIndexSource())).toBe(true)
  })
})
