// The splash's time (2.1.3-beta.42, WAIT42 PR 6, #825). It stands for 5.2 s from its first frame, or until the app is ready, whichever
// is later; 1.6 s with reduced motion; a cover is never started on a restore younger than 0.3 s; the 15 s backstop stays. The app's
// own window is shown at its own ready-to-show, not when the splash's hold ends. A fake clock throughout: nothing here waits for real.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FakeBrowserWindow, world, doors } from '../../helpers/fake-splash-electron'

vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn() }))
vi.mock('../../../src/main/window-state', () => ({
  loadWindowState: () => ({ x: 200, y: 100, width: 1400, height: 900, isMaximized: false }),
  clampToVisibleDisplay: (s: unknown) => s,
}))

type Mod = typeof import('../../../src/main/splash-window')
let mod: Mod
const T0 = 1_000_000
let splash: FakeBrowserWindow
let app: FakeBrowserWindow

/** Open the splash and let it draw its first frame at `shownAfter` ms from T0. */
async function start(shownAfter = 0): Promise<void> {
  mod.createSplashWindow()
  splash = world.windows[0]
  app = new FakeBrowserWindow({ width: 1400, height: 900, x: 200, y: 100 })
  vi.advanceTimersByTime(shownAfter)
  splash.emit('ready-to-show')
}

/** When the splash's end began, as a time from T0: its first fade step, a swap's destroy, or the page told to dock. */
function endedAt(): number | null {
  const mine = `window${splash.id}`
  const marks = world.log.filter((e) => e.who === mine && (e.what === 'setOpacity' || e.what === 'destroy' || (e.what === 'loadFile' && (e.arg as { hash?: string }).hash === 'dock')))
  return marks.length === 0 ? null : marks[0].at - T0
}

const runTo = (ms: number): void => { vi.advanceTimersByTime(Math.max(0, T0 + ms - Date.now())) }
/** The app's window says its word at `ms` from T0. */
const wordAt = (ms: number, restoring: boolean): void => {
  runTo(ms)
  mod.splashWord(restoring)
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  // The splash is out of an e2e run unless forced (splash-window.ts); the suite is that run's own data dir.
  vi.stubEnv('CCC_FORCE_SPLASH', '1')
  world.reset()
  doors.reset()
  vi.resetModules()
  mod = await import('../../../src/main/splash-window')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

describe('how long the splash stands', () => {
  it('is 5.2 s from its first frame, and nothing is kept for after the app is ready', () => {
    expect(mod.SPLASH_MIN_MS).toBe(5200)
    expect('SPLASH_POST_READY_MS' in mod).toBe(false)
  })

  it.each([
    [2000, 5200],
    [3300, 5200],
    [4500, 5200],
    [6000, 6000],
  ])('the app ready at %i ms ends the splash at %i ms (nothing to restore)', async (ready, ends) => {
    await start()
    runTo(ready)
    wordAt(ready, false)
    if (ends > ready) {
      runTo(ends - 1)
      expect(endedAt(), 'not before').toBeNull()
    }
    runTo(ends)
    expect(endedAt()).toBe(ends)
  })

  it('is counted from the first frame, not from the window made: a splash slow to draw keeps its whole time', async () => {
    await start(700)
    runTo(2000)
    wordAt(2000, false)
    runTo(5899)
    expect(endedAt()).toBeNull()
    runTo(5900)
    expect(endedAt()).toBe(5900)
  })

  it('waits for the app however late it is: no word, no end before the 15 s backstop', async () => {
    await start()
    runTo(14_999)
    expect(endedAt()).toBeNull()
    runTo(15_000)
    expect(endedAt()).toBe(15_000)
  })

  it('is 1.6 s with reduced motion, and then the splash is swapped out at once (no fade)', async () => {
    world.reducedMotion = true
    await start()
    runTo(500)
    wordAt(500, false)
    runTo(1599)
    expect(endedAt()).toBeNull()
    runTo(1600)
    expect(endedAt()).toBe(1600)
    expect(world.of(`window${splash.id}`, 'setOpacity'), 'a swap has no fade').toHaveLength(0)
    expect(splash.destroyed).toBe(true)
  })

  it('tells the page the still form by its query when the system asks for reduced motion, and only then', async () => {
    world.reducedMotion = true
    await start()
    expect(splash.loads[0].query?.still).toBe('1')
    world.reset()
    vi.resetModules()
    mod = await import('../../../src/main/splash-window')
    await start()
    expect(splash.loads[0].query?.still).toBeUndefined()
  })
})

describe('a cover is never started on a restore younger than 0.3 s', () => {
  it('a restore under way from 5.0 s holds the splash to 5.3 s', async () => {
    await start()
    runTo(5000)
    wordAt(5000, true)
    runTo(5299)
    expect(endedAt()).toBeNull()
    runTo(5300)
    expect(endedAt()).toBe(5300)
  })

  it('a restore under way from 4.8 s or earlier is old enough at 5.2 s: no wait', async () => {
    await start()
    runTo(4800)
    wordAt(4800, true)
    runTo(5200)
    expect(endedAt()).toBe(5200)
  })

  it('the same late ready with nothing to restore waits for no one', async () => {
    await start()
    runTo(5000)
    wordAt(5000, false)
    runTo(5200)
    expect(endedAt()).toBe(5200)
  })

  it('a restore under way from 6.0 s is 0.3 s old at 6.3 s', async () => {
    await start()
    runTo(6000)
    wordAt(6000, true)
    runTo(6299)
    expect(endedAt()).toBeNull()
    runTo(6300)
    expect(endedAt()).toBe(6300)
  })

  it('the rule has its own number in the still form: after 1.3 s, not after 4.9 s', async () => {
    world.reducedMotion = true
    await start()
    runTo(1400)
    wordAt(1400, true)
    runTo(1699)
    expect(endedAt()).toBeNull()
    runTo(1700)
    expect(endedAt()).toBe(1700)
  })

  it('a restore that ended by itself under the wait is no wait: the last word decides', async () => {
    await start()
    runTo(5000)
    wordAt(5000, true)
    runTo(5100)
    wordAt(5100, false)
    runTo(5200)
    expect(endedAt()).toBe(5200)
  })
})

describe('the app window is shown at its own ready-to-show, not when the splash is done', () => {
  // Under a splash the window is shown without being made the active window (showInactive; splash-window-place.test.ts holds the keyboard's side).
  it('shows at once, maximised first, and the splash is still up under the same word', async () => {
    await start()
    runTo(1900)
    mod.revealAppWindow(app as never, { maximize: true })
    const order = world.log.filter((e) => e.who === `window${app.id}` && (e.what === 'maximize' || e.what === 'showInactive')).map((e) => e.what)
    expect(order).toEqual(['maximize', 'showInactive'])
    expect(world.of(`window${app.id}`, 'showInactive')[0].at - T0).toBe(1900)
    expect(splash.destroyed).toBe(false)
    expect(endedAt()).toBeNull()
  })

  it('a window not maximised is shown without a maximise', async () => {
    await start()
    mod.revealAppWindow(app as never, { maximize: false })
    expect(world.of(`window${app.id}`, 'maximize')).toHaveLength(0)
    expect(world.of(`window${app.id}`, 'showInactive')).toHaveLength(1)
  })

  it('with no splash up the app window is shown at once all the same', () => {
    const lone = new FakeBrowserWindow({ width: 1400, height: 900 })
    mod.revealAppWindow(lone as never, { maximize: false })
    expect(world.of(`window${lone.id}`, 'show')).toHaveLength(1)
  })

  it('index.ts does not hold the window for the splash: no timer, no minimum, no beat after ready', () => {
    const src = readFileSync(join(__dirname, '../../../src/main/index.ts'), 'utf-8')
    expect(src.match(/SPLASH_MIN_MS|SPLASH_POST_READY_MS|splashShownAt/)?.[0] ?? null).toBeNull()
    const start = src.indexOf("mainWindow.on('ready-to-show'")
    const end = src.indexOf("mainWindow.on('close'", start)
    expect(start).toBeGreaterThan(0)
    expect(src.slice(start, end).match(/setTimeout/)?.[0] ?? null).toBeNull()
  })

  it('the least size of the app window is the one number the splash plan clamps to, not a copy of it', () => {
    const src = readFileSync(join(__dirname, '../../../src/main/index.ts'), 'utf-8')
    expect(src.match(/minWidth:\s*(\S+),/)?.[1]).toBe('APP_WINDOW_MIN_WIDTH')
    expect(src.match(/minHeight:\s*(\S+),/)?.[1]).toBe('APP_WINDOW_MIN_HEIGHT')
    expect(src).toMatch(/import \{[^}]*APP_WINDOW_MIN_WIDTH[^}]*APP_WINDOW_MIN_HEIGHT[^}]*\} from '.\/splash-plan'/)
  })
})
