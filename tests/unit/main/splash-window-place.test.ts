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
