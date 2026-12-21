// The splash's place (2.1.3-beta.42, WAIT42 PR 6, #825). It stands on the middle of the bounds the app's window will take, the same
// clampToVisibleDisplay(loadWindowState()) the window uses (the work area of its screen when the window is maximised), held whole on
// that screen. It becomes the app window's child, is not always on top and follows it. Where it cannot be on that middle (a screen's
// edge, Wayland) the hand-over is the plain fade.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeBrowserWindow, world, doors, type Rect } from '../../helpers/fake-splash-electron'

const plan = vi.hoisted(() => ({
  saved: { x: 200, y: 100, width: 1400, height: 900, isMaximized: false } as Record<string, unknown>,
  /** What the clamp answers: null leaves the saved state as it is (a place that is on a screen). */
  clamped: null as Record<string, unknown> | null,
  clampCalls: [] as unknown[],
}))
vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn() }))
vi.mock('../../../src/main/window-state', () => ({
  loadWindowState: () => plan.saved,
  clampToVisibleDisplay: (s: unknown) => { plan.clampCalls.push(s); return plan.clamped ?? s },
}))

type Mod = typeof import('../../../src/main/splash-window')
let mod: Mod
let splash: FakeBrowserWindow
let app: FakeBrowserWindow
const T0 = 2_000_000
const runFor = (ms: number): void => { vi.advanceTimersByTime(ms) }
const runTo = (ms: number): void => { vi.advanceTimersByTime(Math.max(0, T0 + ms - Date.now())) }

const centreOf = (r: Rect): { x: number; y: number } => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

async function open(): Promise<void> {
  mod.createSplashWindow()
  splash = world.windows[0]
  splash.emit('ready-to-show')
}

/** The app window, made where the clamp put it. */
function makeApp(bounds: Rect): void {
  app = new FakeBrowserWindow({ ...bounds })
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  // The splash is out of an e2e run unless forced (splash-window.ts); the suite is that run's own data dir.
  vi.stubEnv('CCC_FORCE_SPLASH', '1')
  world.reset()
  doors.reset()
  plan.saved = { x: 200, y: 100, width: 1400, height: 900, isMaximized: false }
  plan.clamped = null
  plan.clampCalls = []
  vi.resetModules()
  mod = await import('../../../src/main/splash-window')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('where the splash opens', () => {
  it('is 720 x 430 on the middle of the window the app will open, not the primary screen and not "centred"', async () => {
    await open()
    expect(splash.opts.width).toBe(720)
    expect(splash.opts.height).toBe(430)
    expect(splash.opts.center, 'the old place: the middle of the primary screen').toBeUndefined()
    expect(splash.opts.x).toBe(200 + 700 - 360)
    expect(splash.opts.y).toBe(100 + 450 - 215)
  })

  it('asks the window state exactly as the window does: the clamp is given what was saved, and its answer is used', async () => {
    plan.saved = { x: 9000, y: 9000, width: 1400, height: 900, isMaximized: false }
    plan.clamped = { x: 260, y: 70, width: 1400, height: 900, isMaximized: false }
    await open()
    expect(plan.clampCalls).toEqual([plan.saved])
    expect(splash.opts.x).toBe(260 + 700 - 360)
    expect(splash.opts.y).toBe(70 + 450 - 215)
  })

  it('a first window (no saved place, clamped to the middle of the primary work area) opens where the window will', async () => {
    plan.saved = { width: 3200, height: 1800, isMaximized: false }
    plan.clamped = { x: 0, y: 0, width: 1920, height: 1040, isMaximized: false }
    await open()
    expect(centreOf({ x: splash.opts.x as number, y: splash.opts.y as number, width: 720, height: 430 })).toEqual({ x: 960, y: 520 })
  })

  it('a maximised window: the middle of the work area of the screen that holds the saved bounds', async () => {
    world.displays = [
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 },
      { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 }, scaleFactor: 1 },
    ]
    plan.saved = { x: 1912, y: -8, width: 2576, height: 1416, isMaximized: true }
    await open()
    expect(centreOf({ x: splash.opts.x as number, y: splash.opts.y as number, width: 720, height: 430 })).toEqual({ x: 1920 + 1280, y: 700 })
  })

  it.each([1, 1.25, 1.5])('at %s of the scale the middle is within one physical pixel of the window\'s, in whole pixels', async (scale) => {
    world.displays[0].scaleFactor = scale
    plan.saved = { x: 123, y: 77, width: 1283, height: 801, isMaximized: false }
    await open()
    const x = splash.opts.x as number
    const y = splash.opts.y as number
    expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true)
    const c = centreOf({ x, y, width: 720, height: 430 })
    expect(Math.abs(c.x - (123 + 1283 / 2)) * scale).toBeLessThanOrEqual(1)
    expect(Math.abs(c.y - (77 + 801 / 2)) * scale).toBeLessThanOrEqual(1)
  })

  it('is held whole on its screen: a window near the edge moves the splash in', async () => {
    plan.saved = { x: 1500, y: 100, width: 1400, height: 900, isMaximized: false }
    await open()
    expect((splash.opts.x as number) + 720).toBeLessThanOrEqual(1920)
    expect(splash.opts.x).toBe(1920 - 720)
  })

  it('stands on top of other windows until the app\'s window is there', async () => {
    await open()
    expect(splash.opts.alwaysOnTop).toBe(true)
    expect(splash.opts.skipTaskbar).toBe(true)
  })
})

describe('the app window comes in over it and the splash follows', () => {
  beforeEach(async () => {
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
  })

  it('becomes its child and is no longer always on top', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    expect(splash.parent).toBe(app)
    expect(splash.alwaysOnTop).toBe(false)
  })

  it('follows a move: the middle stays the window\'s', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    app.bounds = { x: 500, y: 300, width: 1400, height: 900 }
    app.emit('move')
    expect(centreOf(splash.bounds)).toEqual({ x: 500 + 700, y: 300 + 450 })
  })

  it.each(['resize', 'maximize', 'unmaximize', 'restore'])('follows its %s', (ev) => {
    mod.revealAppWindow(app as never, { maximize: false })
    app.bounds = { x: 0, y: 0, width: 1920, height: 1040 }
    app.emit(ev)
    expect(centreOf(splash.bounds)).toEqual({ x: 960, y: 520 })
  })

  it('follows only until it is gone: no listener is left on the app window, and a late move touches nothing', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    const before = (ev: string): number => app.listenerCount(ev)
    expect(before('move')).toBeGreaterThan(0)
    mod.splashWord(false)
    runFor(20_000)
    expect(splash.destroyed).toBe(true)
    for (const ev of ['move', 'resize', 'maximize', 'unmaximize', 'restore']) expect(app.listenerCount(ev), ev).toBe(0)
    const calls = world.of(`window${splash.id}`, 'setPosition').length
    app.emit('move')
    expect(world.of(`window${splash.id}`, 'setPosition')).toHaveLength(calls)
  })

  it('a splash that was moved in to stay on its screen follows the window to where it can again be on its middle', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    app.bounds = { x: 1500, y: 100, width: 1400, height: 900 }
    app.emit('move')
    expect(splash.bounds.x + 720).toBeLessThanOrEqual(1920)
    app.bounds = { x: 400, y: 100, width: 1400, height: 900 }
    app.emit('move')
    expect(centreOf(splash.bounds)).toEqual({ x: 1100, y: 550 })
  })
})

describe('the hand-over: the mark goes to its place, or the plain fade', () => {
  const dockLoads = (): number => splash.loads.filter((l) => l.hash === 'dock').length

  async function handOver(restoring: boolean): Promise<void> {
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    runTo(2000)
    mod.splashWord(restoring)
    runTo(5200)
  }

  it('into a cover: the page is sent to #dock (nothing else changes), and the fade follows 450 ms later', async () => {
    await handOver(true)
    expect(dockLoads()).toBe(1)
    expect(splash.loads.at(-1)?.hash).toBe('dock')
    expect(splash.loads.at(-1)?.query).toEqual(splash.loads[0].query)
    expect(world.of(`window${splash.id}`, 'setOpacity')).toHaveLength(0)
    runFor(449)
    expect(world.of(`window${splash.id}`, 'setOpacity')).toHaveLength(0)
    runFor(1)
    expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
    runFor(2000)
    expect(splash.destroyed).toBe(true)
  })

  it('into the app (nothing to restore): the plain fade, the page is not moved', async () => {
    await handOver(false)
    expect(dockLoads()).toBe(0)
    expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
  })

  it('the last word before the hand-over decides: true, then false, is the plain fade', async () => {
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    runTo(2000)
    mod.splashWord(true)
    runTo(4000)
    mod.splashWord(false)
    runTo(5200)
    expect(dockLoads()).toBe(0)
    expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
  })

  it('false, then true before the hand-over, is the dock', async () => {
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    runTo(2000)
    mod.splashWord(false)
    runTo(4000)
    mod.splashWord(true)
    runTo(5200)
    expect(dockLoads()).toBe(1)
  })

  it('a splash moved in to stay on its screen is not on the window\'s middle: the plain fade, though a restore is under way', async () => {
    plan.saved = { x: 1500, y: 100, width: 1400, height: 900, isMaximized: false }
    await open()
    makeApp({ x: 1500, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    runTo(2000)
    mod.splashWord(true)
    runTo(5200)
    expect(dockLoads()).toBe(0)
    expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
  })

  it('on Wayland, which places windows itself, the plain fade', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'linux' })
    vi.stubEnv('XDG_SESSION_TYPE', 'wayland')
    try {
      await handOver(true)
      expect(dockLoads()).toBe(0)
      expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }
  })

  it('in the still form it is a swap, with no travel: the splash goes at once', async () => {
    world.reducedMotion = true
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    runTo(500)
    mod.splashWord(true)
    runTo(1900)
    expect(dockLoads()).toBe(0)
    expect(world.of(`window${splash.id}`, 'setOpacity')).toHaveLength(0)
    expect(splash.destroyed).toBe(true)
  })

  it('a word after the hand-over has begun changes nothing', async () => {
    await handOver(false)
    mod.splashWord(true)
    runFor(2000)
    expect(dockLoads()).toBe(0)
  })
})

describe('the keyboard stays off the app while the splash stands', () => {
  // A start that restores with nothing asked runs under the splash, and the front tab takes the focus the moment its window is the ACTIVE one,
  // so a blind Enter or Escape would go into a session that cannot be seen. The app's window is therefore shown without being made active while a
  // splash is up, and is given the keyboard when the splash is gone, whatever ended it.
  const ofApp = (what: string): ReturnType<typeof world.of> => world.of(`window${app.id}`, what)

  beforeEach(async () => {
    await open()
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
  })

  it('is shown under the splash but not made the active window: the keyboard stays in the splash', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    expect(app.visible).toBe(true)
    expect(ofApp('showInactive')).toHaveLength(1)
    expect(ofApp('show')).toHaveLength(0)
    expect(app.active).toBe(false)
    expect(splash.active).toBe(true)
    mod.splashWord(false)
    runTo(5000)
    expect(app.active, 'still under the splash 200 ms before its end').toBe(false)
    expect(ofApp('focus')).toHaveLength(0)
  })

  it('a maximised window is maximised first and shown the same way', () => {
    mod.revealAppWindow(app as never, { maximize: true })
    expect(app.maximized).toBe(true)
    expect(ofApp('showInactive')).toHaveLength(1)
    expect(ofApp('show')).toHaveLength(0)
  })

  // Electron's maximize() of a window that is not shown SHOWS it and, on Windows (ShowWindow with SW_SHOWMAXIMIZED, then Activate) and Linux,
  // makes it the active window too, so the showInactive() that follows changes nothing. A window saved maximised would then hold the keyboard
  // under the splash, and the front tab's terminal would take it. The keyboard is given back to the splash at once. showInactive() is not
  // supported on Wayland, where even a window that is not maximised is shown active: the same hand-back.
  it.each(['win32', 'linux'] as const)('a window saved maximised is not the active window under the splash (%s: maximize() of a hidden window activates it)', (platform) => {
    world.platform = platform
    mod.revealAppWindow(app as never, { maximize: true })
    expect(app.visible).toBe(true)
    expect(app.active, 'the keyboard is not in the app window').toBe(false)
    expect(splash.active, 'the keyboard is back in the splash').toBe(true)
    expect(world.of(`window${splash.id}`, 'focus')).toHaveLength(1)
    mod.splashWord(false)
    runTo(5000)
    expect(app.active, 'still under the splash 200 ms before its end').toBe(false)
    expect(ofApp('focus')).toHaveLength(0)
  })

  it('on macOS maximize() shows the window without the keyboard: nothing is taken back, because nothing was taken', () => {
    world.platform = 'darwin'
    mod.revealAppWindow(app as never, { maximize: true })
    expect(app.visible).toBe(true)
    expect(app.active).toBe(false)
    expect(splash.active).toBe(true)
    expect(world.of(`window${splash.id}`, 'focus')).toHaveLength(0)
  })

  it('where showInactive() is not supported (Wayland) a window that is not maximised is given back to the splash too', () => {
    world.showInactiveActivates = true
    mod.revealAppWindow(app as never, { maximize: false })
    expect(app.visible).toBe(true)
    expect(app.active).toBe(false)
    expect(splash.active).toBe(true)
    mod.splashWord(false)
    runTo(5200)
    runFor(2000)
    expect(splash.destroyed).toBe(true)
    expect(app.active, 'and the app has it when the splash is gone').toBe(true)
  })

  it('a window that did not take the keyboard is not followed by a needless focus of the splash', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    expect(world.of(`window${splash.id}`, 'focus')).toHaveLength(0)
  })

  it('a splash that will not take the keyboard back (focus throws) does not stop the window from being shown and followed', () => {
    world.throws.add('window.focus')
    mod.revealAppWindow(app as never, { maximize: true })
    expect(app.visible).toBe(true)
    expect(app.parent).toBeNull()
    expect(splash.parent?.id).toBe(app.id)
  })

  const ends: Array<[string, () => void]> = [
    ['the hand-over into the app', (): void => { mod.splashWord(false); runTo(5200); runFor(2000) }],
    ['the hand-over into a cover', (): void => { mod.splashWord(true); runTo(5200); runFor(3000) }],
    ['the 15 s backstop', (): void => { runTo(15_000); runFor(2000) }],
    ['a splash page that did not load', (): void => { runTo(1000); splash.webContents.emit('did-fail-load', {}, -2); runFor(2000) }],
    ['a splash page that died', (): void => { runTo(1000); splash.webContents.emit('render-process-gone'); runFor(2000) }],
  ]

  it.each(ends)('gives the app window the keyboard when the splash is gone: %s', (_name, end) => {
    mod.revealAppWindow(app as never, { maximize: false })
    end()
    expect(splash.destroyed).toBe(true)
    expect(app.active).toBe(true)
    expect(ofApp('focus')).toHaveLength(1)
    const log = world.log.map((e) => `${e.who}:${e.what}`)
    expect(log.indexOf(`window${app.id}:focus`), 'after the splash is destroyed, not before').toBeGreaterThan(log.indexOf(`window${splash.id}:destroy`))
  })

  it.each(ends)('a window saved maximised gets the keyboard when the splash is gone, once: %s', (_name, end) => {
    mod.revealAppWindow(app as never, { maximize: true })
    expect(app.active).toBe(false)
    end()
    expect(splash.destroyed).toBe(true)
    expect(app.active).toBe(true)
    expect(ofApp('focus')).toHaveLength(1)
  })

  it('in the still form (a swap) too', () => {
    world.reducedMotion = true
    mod.createSplashWindow()
    const still = world.windows[world.windows.length - 1]
    still.emit('ready-to-show')
    mod.revealAppWindow(app as never, { maximize: false })
    mod.splashWord(false)
    runFor(2000)
    expect(still.destroyed).toBe(true)
    expect(app.active).toBe(true)
  })

  it('a splash that is already fading when the window is shown: still not active until it is gone', () => {
    mod.splashWord(false)
    runTo(5200)
    expect(world.of(`window${splash.id}`, 'setOpacity').length).toBeGreaterThan(0)
    expect(splash.destroyed).toBe(false)
    mod.revealAppWindow(app as never, { maximize: false })
    expect(ofApp('show')).toHaveLength(0)
    expect(app.active).toBe(false)
    runFor(2000)
    expect(app.active).toBe(true)
  })

  it('with no splash up the window is shown as before: made the active window at once', async () => {
    world.reset()
    vi.resetModules()
    mod = await import('../../../src/main/splash-window')
    makeApp({ x: 200, y: 100, width: 1400, height: 900 })
    mod.revealAppWindow(app as never, { maximize: false })
    expect(ofApp('show')).toHaveLength(1)
    expect(ofApp('showInactive')).toHaveLength(0)
    expect(app.active).toBe(true)
  })

  it('a splash that is already gone when the window is shown: shown as before, and no second focus later', () => {
    mod.splashWord(false)
    runTo(5200)
    runFor(2000)
    expect(splash.destroyed).toBe(true)
    mod.revealAppWindow(app as never, { maximize: false })
    expect(ofApp('show')).toHaveLength(1)
    expect(app.active).toBe(true)
    expect(ofApp('focus')).toHaveLength(0)
  })

  it('a window that is minimised when the splash ends is not pulled up', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    app.minimized = true
    mod.splashWord(false)
    runTo(5200)
    runFor(2000)
    expect(splash.destroyed).toBe(true)
    expect(app.active).toBe(false)
    expect(ofApp('focus')).toHaveLength(0)
  })

  it('a window destroyed under the splash is not asked for the focus', () => {
    mod.revealAppWindow(app as never, { maximize: false })
    app.destroy()
    mod.splashWord(false)
    runTo(5200)
    runFor(2000)
    expect(splash.destroyed).toBe(true)
    expect(ofApp('focus')).toHaveLength(0)
  })
})
