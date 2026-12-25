/**
 * The window's own screen (issue #848; lane MEM43, pull request 3):
 * src/main/window-home.ts on a fake screen, clock, power monitor and window.
 *
 * The app remembers the display and the bounds the user gave the window. When
 * displays go off and come back it puts the window back there once, and it
 * answers the window's one question, "has the size settled?", once. Every time
 * here is the fake clock's: no test waits for real.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  canPlaceWindows,
  createWindowHome,
  ASK_QUIET_MS,
  CHANGE_CAP_MS,
  INPUT_WAIT_MS,
  POINTER_ANSWER_MS,
  QUIET_MS,
  type HomeDisplay,
  type Rect,
  type WindowHome,
} from '../../../src/main/window-home'

const screenOf = (id: number, label: string, x: number, width = 2560, height = 1440, scaleFactor = 1): HomeDisplay => ({
  id, label, scaleFactor,
  bounds: { x, y: 0, width, height },
  workArea: { x, y: 0, width, height: height - 40 },
  size: { width, height },
})

/** The laptop's own panel and the large screen beside it. */
const PANEL = screenOf(1, 'Panel', 0, 1920, 1080)
const LARGE = screenOf(2, 'Large', 1920)
/** A window the user placed on the large screen. */
const HOME_BOUNDS: Rect = { x: 2100, y: 100, width: 1800, height: 1100 }
const ELSEWHERE: Rect = { x: 100, y: 60, width: 1600, height: 900 }

class FakeScreen extends EventEmitter {
  displays: HomeDisplay[] = [PANEL, LARGE]
  cursor = { x: 500, y: 500 }
  getAllDisplays(): HomeDisplay[] { return this.displays }
  getCursorScreenPoint(): { x: number; y: number } { return { ...this.cursor } }
  /** The large screen goes, or comes back (under another id when said). */
  goes(id = LARGE.id): void { const gone = this.displays.find((d) => d.id === id)!; this.displays = this.displays.filter((d) => d.id !== id); this.emit('display-removed', {}, gone) }
  comes(d: HomeDisplay = LARGE): void { this.displays = [...this.displays, d]; this.emit('display-added', {}, d) }
}

class FakeWindow extends EventEmitter {
  webContents = new EventEmitter()
  bounds: Rect = { ...HOME_BOUNDS }
  normal: Rect = { ...HOME_BOUNDS }
  maximized = false
  fullScreen = false
  minimized = false
  destroyed = false
  /** How many of the next setBounds calls land 40 px off. */
  wrong = 0
  /** A system that refuses a position: setBounds changes nothing. */
  refuses = false
  /** How long this system takes over full screen (macOS): until it is done it
   *  says nothing and takes no place. */
  slow = 0
  moving = false
  asked: boolean | null = null
  sets: Rect[] = []
  isDestroyed(): boolean { return this.destroyed }
  isMaximized(): boolean { return this.maximized }
  isFullScreen(): boolean { return this.fullScreen }
  isMinimized(): boolean { return this.minimized }
  getBounds(): Rect { return { ...this.bounds } }
  getNormalBounds(): Rect { return { ...this.normal } }
  setBounds(b: Rect): void {
    this.sets.push({ ...b })
    if (this.refuses || (this.slow > 0 && (this.fullScreen || this.moving))) return
    const at = this.wrong > 0 ? (this.wrong--, { ...b, x: b.x + 40 }) : { ...b }
    this.bounds = at
    this.normal = at
    this.emit('move')
    this.emit('resize')
  }
  maximize(): void { this.maximized = true; this.emit('maximize'); this.emit('resize') }
  unmaximize(): void { this.maximized = false; this.bounds = { ...this.normal }; this.emit('unmaximize'); this.emit('resize') }
  setFullScreen(on: boolean): void {
    if (this.slow === 0) return this.tellFullScreen(on)
    if (this.moving) { this.asked = on; return }
    if (on === this.fullScreen) return
    this.moving = true
    setTimeout(() => {
      this.moving = false
      this.tellFullScreen(on)
      const asked = this.asked
      this.asked = null
      if (asked !== null) this.setFullScreen(asked)
    }, this.slow)
  }
  tellFullScreen(on: boolean): void { this.fullScreen = on; this.emit(on ? 'enter-full-screen' : 'leave-full-screen'); this.emit('resize') }
  /** The system moves the window itself (a display went). */
  systemMoves(to: Rect): void { this.bounds = { ...to }; this.normal = { ...to }; this.emit('move'); this.emit('resize') }
  /** The user drags it. */
  userMoves(to: Rect): void { this.emit('will-move'); this.emit('will-resize'); this.systemMoves(to) }
}

interface World {
  screen: FakeScreen
  power: EventEmitter
  window: FakeWindow
  home: WindowHome
  records: string[]
  /** Questions asked, and how many are answered. */
  ask(): { done: boolean }
  run(ms: number): Promise<void>
  input(type: string): void
  /** The pointer moved to another place on the screen, over the window. */
  movePointer(): void
}

const made: WindowHome[] = []
afterEach(() => {
  for (const h of made.splice(0)) h.dispose()
  vi.useRealTimers()
})

async function world(opts: { places?: boolean; window?: Partial<FakeWindow>; displays?: HomeDisplay[]; early?: (screen: FakeScreen) => void; willResizeIsUsers?: boolean } = {}): Promise<World> {
  vi.useFakeTimers({ now: 1_000_000 })
  const screen = new FakeScreen()
  if (opts.displays) screen.displays = opts.displays
  const power = new EventEmitter()
  const window = Object.assign(new FakeWindow(), opts.window ?? {})
  const records: string[] = []
  const home = createWindowHome({
    window,
    screen,
    power,
    clock: { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    places: opts.places ?? true,
    willResizeIsUsers: opts.willResizeIsUsers ?? true,
    record: {
      changeStarted: () => records.push('started'),
      changeSettled: () => records.push('settled'),
      displayAfterInput: (ms) => records.push(`display ${ms} ms after input`),
    },
  })
  made.push(home)
  opts.early?.(screen)
  // The place the window has held for a while is its home.
  await vi.advanceTimersByTimeAsync(20_000)
  return {
    screen, power, window, home, records,
    ask: () => {
      const q = { done: false }
      void home.settled().then(() => { q.done = true })
      return q
    },
    run: async (ms) => { await vi.advanceTimersByTimeAsync(ms) },
    input: (type) => { window.webContents.emit('input-event', {}, { type }) },
    movePointer: () => {
      screen.cursor = { x: screen.cursor.x + 7, y: screen.cursor.y + 3 }
      window.webContents.emit('input-event', {}, { type: 'mouseMove' })
    },
  }
}

/** The large screen goes and the system moves the window to the panel. */
async function screenOff(w: World): Promise<void> {
  w.screen.goes()
  w.window.systemMoves(ELSEWHERE)
  await w.run(CHANGE_CAP_MS)
}

describe('when nothing goes on', () => {
  it('a question is answered after a short quiet, and a resize starts the quiet again', async () => {
    const w = await world()
    const q = w.ask()
    await w.run(ASK_QUIET_MS - 1)
    expect(q.done).toBe(false)
    w.window.userMoves({ ...HOME_BOUNDS, width: 1700 })
    await w.run(ASK_QUIET_MS - 1)
    expect(q.done).toBe(false)
    await w.run(1)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([])
  })

  it('a stream of resizes is answered all the same, by the cap', async () => {
    const w = await world()
    const q = w.ask()
    for (let i = 0; i < 300 && !q.done; i++) { w.window.userMoves({ ...HOME_BOUNDS, width: 1500 + (i % 2) }); await w.run(50) }
    expect(q.done).toBe(true)
  })

  it('a change of the work area alone (a taskbar, a dock) is no change of screen', async () => {
    const w = await world()
    w.screen.emit('display-metrics-changed', {}, LARGE, ['workArea'])
    const q = w.ask()
    await w.run(ASK_QUIET_MS)
    expect(q.done).toBe(true)
    expect(w.records).toEqual([])
  })
})

describe('a display goes and comes back', () => {
  it('the window comes home with one setBounds, one answer, and no answer before it: after 8 hours away', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    await w.run(8 * 3_600_000)
    expect(q.done).toBe(false)
    expect(w.window.sets).toEqual([])
    w.screen.comes()
    await w.run(QUIET_MS - 1)
    expect(q.done).toBe(false)
    await w.run(1)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
    expect(q.done).toBe(false)
    await w.run(QUIET_MS)
    expect(q.done).toBe(true)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
    // Home is unchanged: a second round ends at the same place.
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a window the system moved before it told of the display is not taken for the user\'s own move', async () => {
    const w = await world()
    w.screen.displays = [PANEL]
    w.window.systemMoves(ELSEWHERE)
    await w.run(400)
    w.screen.emit('display-removed', {}, LARGE)
    await w.run(30_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a system move a few seconds after a change settled, with no event of its own, is not taken as home', async () => {
    const w = await world()
    w.screen.goes()
    await w.run(QUIET_MS)
    w.window.systemMoves(ELSEWHERE)
    await w.run(30_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a screen that flickers every second ends its change by the cap', async () => {
    const w = await world()
    const q = w.ask()
    let answeredAt = -1
    const from = Date.now()
    for (let i = 0; i < 30; i++) {
      w.screen.emit('display-metrics-changed', {}, LARGE, ['bounds'])
      await w.run(1_000)
      if (q.done && answeredAt < 0) answeredAt = Date.now() - from
    }
    expect(q.done).toBe(true)
    expect(answeredAt).toBeLessThanOrEqual(CHANGE_CAP_MS + 1_000)
  })

  it('a first setBounds that lands wrong is made once more', async () => {
    const w = await world()
    await screenOff(w)
    w.window.wrong = 1
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([HOME_BOUNDS, HOME_BOUNDS])
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  const elsewhere = (d: HomeDisplay, x: number): HomeDisplay => ({ ...d, bounds: { ...d.bounds, x }, workArea: { ...d.workArea, x } })
  const known: Array<[string, HomeDisplay, Rect]> = [
    ['its label, size and scale, at other bounds', elsewhere({ ...LARGE, id: 77 }, -2560), { ...HOME_BOUNDS, x: HOME_BOUNDS.x - LARGE.bounds.x - 2560 }],
    ['its bounds and scale, under another label', { ...LARGE, id: 78, label: '' }, HOME_BOUNDS],
  ]
  for (const [by, back, ends] of known) {
    it(`the same screen under a new id is known by ${by}`, async () => {
      const w = await world()
      await screenOff(w)
      w.screen.comes(back)
      await w.run(CHANGE_CAP_MS)
      expect(w.window.getBounds()).toEqual(ends)
    })
  }

  const others: Array<[string, HomeDisplay]> = [
    ['at its bounds with another scale', { ...LARGE, id: 79, label: '', scaleFactor: 1.25 }],
    ['of its label with another size, elsewhere', elsewhere({ ...screenOf(80, 'Large', 0, 1920, 1080) }, 9000)],
    ['of its size and scale with another label, elsewhere', elsewhere({ ...LARGE, id: 81, label: 'Other' }, 9000)],
  ]
  for (const [which, screen] of others) {
    it(`a screen ${which} is not taken for it`, async () => {
      const w = await world()
      await screenOff(w)
      w.screen.comes(screen)
      await w.run(CHANGE_CAP_MS)
      expect(w.window.sets).toEqual([])
    })
  }

  it('a screen that comes back at another place takes the window with it', async () => {
    const w = await world()
    await screenOff(w)
    w.screen.comes({ ...LARGE, bounds: { ...LARGE.bounds, x: -2560 }, workArea: { ...LARGE.workArea, x: -2560 } })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual({ ...HOME_BOUNDS, x: HOME_BOUNDS.x - LARGE.bounds.x - 2560 })
  })

  it('two equal screens under new ids: the one at the same bounds, else not known', async () => {
    const twin = { ...LARGE, id: 3, bounds: { ...LARGE.bounds, x: 1920 + 2560 }, workArea: { ...LARGE.workArea, x: 1920 + 2560 } }
    const w = await world({ displays: [PANEL, LARGE, twin] })
    w.screen.goes(LARGE.id)
    w.screen.goes(twin.id)
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    w.screen.comes({ ...twin, id: 9 })
    w.screen.comes({ ...LARGE, id: 8 })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
    // Neither of the two at the home's bounds: nobody can say which is the home.
    w.screen.goes(8)
    w.screen.goes(9)
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    const q = w.ask()
    w.screen.comes({ ...LARGE, id: 10, bounds: { ...LARGE.bounds, x: 9000 }, workArea: { ...LARGE.workArea, x: 9000 } })
    w.screen.comes({ ...LARGE, id: 11, bounds: { ...LARGE.bounds, x: 12000 }, workArea: { ...LARGE.workArea, x: 12000 } })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(ELSEWHERE)
    expect(q.done).toBe(false)
  })

  it('a lower resolution keeps the window inside the screen, and the higher one gives it its own size back', async () => {
    const w = await world()
    const small = { ...LARGE, bounds: { ...LARGE.bounds, width: 1280, height: 720 }, workArea: { ...LARGE.workArea, width: 1280, height: 680 }, size: { width: 1280, height: 720 } }
    w.screen.displays = [PANEL, small]
    w.screen.emit('display-metrics-changed', {}, small, ['bounds', 'workArea'])
    await w.run(CHANGE_CAP_MS)
    const fitted = w.window.getBounds()
    expect(fitted.x).toBeGreaterThanOrEqual(small.workArea.x)
    expect(fitted.x + fitted.width).toBeLessThanOrEqual(small.workArea.x + small.workArea.width)
    expect(fitted.y + fitted.height).toBeLessThanOrEqual(small.workArea.height)
    await w.run(30_000)
    w.screen.displays = [PANEL, LARGE]
    w.screen.emit('display-metrics-changed', {}, LARGE, ['bounds', 'workArea'])
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })
})

describe('a wake while the screen is away', () => {
  for (const [name, wake] of [['the pointer', (w: World) => w.movePointer()], ['a key', (w: World) => w.input('rawKeyDown')]] as const) {
    for (const after of [1_000, 3_000, 5_000]) {
      it(`${name} wakes the screens and the display comes ${after} ms later: one setBounds, one answer at the home size, none before it`, async () => {
        const w = await world()
        await screenOff(w)
        const q = w.ask()
        await w.run(3_600_000)
        wake(w)
        for (let t = 0; t < after; t += 250) { await w.run(250); wake(w) }
        expect(q.done).toBe(false)
        w.screen.comes()
        await w.run(QUIET_MS)
        expect(q.done).toBe(false)
        await w.run(QUIET_MS)
        expect(q.done).toBe(true)
        expect(w.window.sets).toEqual([HOME_BOUNDS])
        expect(w.records).toContain(`display ${after} ms after input`)
      })
    }
  }

  it('a resume of the PC in the wait ends it with no answer, and the display that follows takes the window home', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.movePointer()
    await w.run(2_000)
    w.power.emit('resume')
    await w.run(1_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
  })

  it('a display that never returns: no answer at the first input or any input in the wait, one at the first after it, the size as it is', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.input('mouseDown')
    for (let t = 0; t < INPUT_WAIT_MS - 500; t += 500) { await w.run(500); w.movePointer(); w.input('rawKeyDown') }
    expect(q.done).toBe(false)
    await w.run(1_000)
    expect(q.done).toBe(false)
    w.input('mouseWheel')
    await w.run(0)
    expect(q.done).toBe(true)
    expect(w.window.getBounds()).toEqual(ELSEWHERE)
    expect(w.window.sets).toEqual([])
  })

  it('a pointer the window was moved under starts no wait', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.input('mouseMove')
    w.input('mouseEnter')
    await w.run(INPUT_WAIT_MS + 1_000)
    w.input('mouseMove')
    await w.run(1_000)
    expect(q.done).toBe(false)
    w.movePointer()
    await w.run(INPUT_WAIT_MS + 1_000)
    expect(q.done).toBe(false)
    w.movePointer()
    await w.run(POINTER_ANSWER_MS - 1)
    expect(q.done).toBe(false)
    await w.run(1)
    expect(q.done).toBe(true)
  })

  it('a change of screen while still away starts the wait again', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.input('mouseDown')
    await w.run(INPUT_WAIT_MS + 100)
    w.power.emit('unlock-screen')
    await w.run(CHANGE_CAP_MS)
    w.input('mouseDown')
    await w.run(100)
    expect(q.done).toBe(false)
  })

  it('a screen slower than the wait: the answer at the first input after it, and the window still goes home when it comes', async () => {
    const w = await world()
    await screenOff(w)
    w.ask()
    w.movePointer()
    await w.run(INPUT_WAIT_MS + 500)
    w.movePointer()
    await w.run(3_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
    expect(w.records).toContain(`display ${INPUT_WAIT_MS + 3_500} ms after input`)
  })
})

describe('home', () => {
  it('the user who moves the window while the screen is away gives it a new home, and the question is answered', async () => {
    const w = await world()
    await screenOff(w)
    await w.run(30_000)
    const q = w.ask()
    w.window.userMoves({ x: 200, y: 100, width: 1500, height: 850 })
    await w.run(3_000)
    expect(q.done).toBe(true)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual({ x: 200, y: 100, width: 1500, height: 850 })
    expect(w.window.sets).toEqual([])
  })

  it('the user\'s drag soon after a change is remembered once the change is old enough', async () => {
    const w = await world()
    w.screen.emit('display-added', {}, LARGE)
    await w.run(3_000)
    const to = { ...HOME_BOUNDS, x: 2300 }
    w.window.userMoves(to)
    await w.run(20_000)
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(to)
  })

  it('a maximised window goes back to its screen, maximised', async () => {
    const w = await world({ window: { maximized: true } as Partial<FakeWindow> })
    w.screen.goes()
    w.window.bounds = { x: 0, y: 0, width: 1920, height: 1040 }
    w.window.normal = { ...ELSEWHERE }
    w.window.emit('move')
    w.window.emit('resize')
    await w.run(CHANGE_CAP_MS)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.isMaximized()).toBe(true)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
  })

  it('a full screen window goes back to its screen, full screen', async () => {
    const w = await world({ window: { fullScreen: true } as Partial<FakeWindow> })
    w.screen.goes()
    w.window.fullScreen = false
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.isFullScreen()).toBe(true)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
  })

  it('a minimised window is left alone and goes home when it is shown again', async () => {
    const w = await world()
    await screenOff(w)
    w.window.minimized = true
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
    w.window.minimized = false
    w.window.emit('restore')
    expect(w.window.sets).toEqual([HOME_BOUNDS])
  })

  it('a window off every display is left alone: it has no home', async () => {
    const w = await world({ window: { bounds: { x: -10_000, y: -10_000, width: 1800, height: 1100 }, normal: { x: -10_000, y: -10_000, width: 1800, height: 1100 } } as Partial<FakeWindow> })
    w.screen.goes()
    const q = w.ask()
    await w.run(CHANGE_CAP_MS)
    expect(q.done).toBe(true)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
  })

  it('a window moved off every display gives up its home', async () => {
    const w = await world()
    w.window.userMoves({ x: -10_000, y: -10_000, width: 1800, height: 1100 })
    await w.run(3_000)
    w.screen.goes()
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
  })

  it('a system that refuses positions is not asked to move, and the question is answered', async () => {
    const w = await world({ places: false })
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    w.screen.comes()
    const q = w.ask()
    await w.run(CHANGE_CAP_MS)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([])
  })

  it('a setBounds the system ignores is made twice and no more', async () => {
    const w = await world()
    await screenOff(w)
    w.window.refuses = true
    const q = w.ask()
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toHaveLength(2)
    expect(q.done).toBe(true)
  })

  it('while the window is away from its home, home is what there is to save', async () => {
    const w = await world()
    expect(w.home.awayHome()).toBeNull()
    await screenOff(w)
    expect(w.home.awayHome()).toEqual({ ...HOME_BOUNDS, isMaximized: false })
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.home.awayHome()).toBeNull()
  })
})

describe('sleep and the end of the window', () => {
  it('a timer that fires long after its time (the PC slept) starts its wait again', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.input('mouseDown')
    await w.run(1_000)
    vi.setSystemTime(Date.now() + 3_600_000)
    await w.run(INPUT_WAIT_MS)
    w.input('mouseDown')
    await w.run(0)
    expect(q.done).toBe(false)
    await w.run(INPUT_WAIT_MS)
    w.input('mouseDown')
    await w.run(0)
    expect(q.done).toBe(true)
  })

  it('a closed window takes its questions with it and listens to nothing', async () => {
    const w = await world()
    await screenOff(w)
    const q = w.ask()
    w.window.destroyed = true
    w.window.emit('closed')
    await w.run(0)
    expect(q.done).toBe(true)
    expect(w.screen.listenerCount('display-added')).toBe(0)
    expect(w.screen.listenerCount('display-removed')).toBe(0)
    expect(w.screen.listenerCount('display-metrics-changed')).toBe(0)
    expect(w.power.listenerCount('resume')).toBe(0)
    expect(w.power.listenerCount('unlock-screen')).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a question asked of a disposed home is answered at once', async () => {
    const w = await world()
    w.home.dispose()
    const q = w.ask()
    await w.run(0)
    expect(q.done).toBe(true)
  })
})

describe('a system that places no window', () => {
  it('is Linux under Wayland, unless the app runs on X11; Windows and macOS place windows', () => {
    expect(canPlaceWindows('linux', { XDG_SESSION_TYPE: 'wayland' }, '')).toBe(false)
    expect(canPlaceWindows('linux', { WAYLAND_DISPLAY: 'wayland-0' }, '')).toBe(false)
    expect(canPlaceWindows('linux', { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }, 'x11')).toBe(true)
    expect(canPlaceWindows('linux', { XDG_SESSION_TYPE: 'x11' }, '')).toBe(true)
    expect(canPlaceWindows('win32', { XDG_SESSION_TYPE: 'wayland' }, '')).toBe(true)
    expect(canPlaceWindows('darwin', {}, '')).toBe(true)
  })
})

describe('home is still the user\'s', () => {
  it('a drag soon after the screen went is a new home at once: the screen\'s return does not undo it', async () => {
    const w = await world()
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    await w.run(QUIET_MS + 500)
    const to = { x: 200, y: 100, width: 1500, height: 850 }
    w.window.userMoves(to)
    await w.run(3_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(to)
    expect(w.window.sets).toEqual([])
  })

  it('a move the system makes before it tells of the screen is never taken for home, however late it tells', async () => {
    const w = await world()
    w.window.systemMoves(ELSEWHERE)
    w.screen.displays = [PANEL]
    await w.run(3_000)
    w.screen.emit('display-removed', {}, LARGE)
    await w.run(CHANGE_CAP_MS)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a change of screen in the first seconds of a window still leaves it a home', async () => {
    const w = await world({ early: (screen) => screen.emit('display-metrics-changed', {}, LARGE, ['bounds']) })
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a clock set back does not stop the home being taken', async () => {
    const w = await world()
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    vi.setSystemTime(Date.now() - 3_600_000)
    const to = { x: 2200, y: 120, width: 1500, height: 850 }
    w.window.userMoves(to)
    await w.run(3_000)
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(to)
  })
})

describe('what the system does by itself', () => {
  // Read in CI on Windows (run of the window screen job): with a change of resolution the system moves the pointer
  // itself and reports it as a mouse move a few milliseconds before it tells of the screen.
  for (const [name, change] of [['the screen comes back', (w: World) => w.screen.comes()], ['another screen changes', (w: World) => w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])]] as const) {
    it(`the pointer move the system makes just before ${name} answers nothing`, async () => {
      const w = await world()
      await screenOff(w)
      const q = w.ask()
      w.movePointer()
      await w.run(INPUT_WAIT_MS + 500)
      w.movePointer()
      await w.run(6)
      change(w)
      expect(q.done).toBe(false)
      await w.run(QUIET_MS - 1)
      expect(q.done).toBe(false)
    })
  }

  it('where the system announces its own resizes too (read in CI on macOS), one while the screen is away is not the user\'s', async () => {
    const w = await world({ willResizeIsUsers: false })
    await screenOff(w)
    await w.run(30_000)
    w.screen.cursor = { x: 1, y: 1 }
    w.window.emit('will-resize')
    w.window.systemMoves({ x: 0, y: 0, width: 1280, height: 720 })
    // Within the time after a change in which only the user's own drag is taken.
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
    // And one the system makes just after the screen went, which the 10 s rule alone would not take.
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    await w.run(QUIET_MS + 500)
    w.window.emit('will-resize')
    w.window.systemMoves({ x: 0, y: 0, width: 1280, height: 720 })
    await w.run(3_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })
})

describe('a change of resolution on the window\'s own screen', () => {
  // Read in CI on Windows: the system fits the window itself, and a move on top of that changes where the system puts
  // it when the resolution comes back (a second resize on the way).
  const SMALL = screenOf(LARGE.id, 'Large', 1920, 1280, 720)
  const resolution = (w: World, to: HomeDisplay, window: Rect) => {
    w.screen.displays = [PANEL, to]
    w.window.systemMoves(window)
    w.screen.emit('display-metrics-changed', {}, to, ['bounds', 'workArea'])
  }

  it('a screen with no room for the window\'s place leaves it where the system fitted it, and home waits for the room', async () => {
    const w = await world()
    resolution(w, SMALL, { x: 1929, y: 1, width: 1280, height: 720 })
    const q = w.ask()
    await w.run(CHANGE_CAP_MS)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([])
    await w.run(30_000)
    resolution(w, LARGE, { x: 1920, y: -8, width: 2560, height: 1448 })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
  })

  const after: Array<[string, (w: World) => void]> = [
    ['a resize that changes nothing', (w) => { w.window.emit('resize') }],
    ['an unlock', (w) => { w.power.emit('unlock-screen') }],
  ]
  for (const [name, happens] of after) {
    it(`a window fitted to a smaller screen: ${name} leaves home waiting for the room`, async () => {
      const w = await world()
      resolution(w, SMALL, { x: 1929, y: 1, width: 1280, height: 720 })
      await w.run(3_000)
      happens(w)
      await w.run(30_000)
      resolution(w, LARGE, { x: 1920, y: -8, width: 2560, height: 1448 })
      await w.run(CHANGE_CAP_MS)
      expect(w.window.sets).toEqual([HOME_BOUNDS])
    })
  }

  it('one the system left out of reach is brought inside it', async () => {
    const w = await world()
    resolution(w, SMALL, { x: 3_100, y: 690, width: 1280, height: 720 })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([{ x: 1920, y: 0, width: 1280, height: 680 }])
  })
})

describe('two screens that look the same: home is never the other one', () => {
  // Two screens side by side of one size and one scale: two makes, or one model bought twice.
  const left = (label: string) => screenOf(11, label, 0)
  const right = (label: string) => screenOf(12, label, 2560)
  const ON_LEFT: Rect = { x: 200, y: 100, width: 1400, height: 800 }
  const ON_RIGHT: Rect = { x: 2760, y: 100, width: 1400, height: 800 }
  const at = (d: HomeDisplay, x: number): HomeDisplay => ({ ...d, bounds: { ...d.bounds, x }, workArea: { ...d.workArea, x } })
  const opens = (bounds: Rect) => ({ bounds: { ...bounds }, normal: { ...bounds } }) as Partial<FakeWindow>

  it('the primary of two makes goes and returns: the window ends on it, not on the one that took its place', async () => {
    const one = left('Make One')
    const two = right('Make Two')
    const w = await world({ displays: [one, two], window: opens(ON_LEFT) })
    // The one that stays is the primary now, at the bounds the other had.
    w.screen.displays = [at(two, 0)]
    w.screen.emit('display-removed', {}, one)
    w.screen.emit('display-metrics-changed', {}, at(two, 0), ['bounds', 'workArea'])
    await w.run(CHANGE_CAP_MS)
    // It comes back: the other goes to its old place and the system takes the window along.
    w.screen.displays = [one, two]
    w.window.systemMoves(ON_RIGHT)
    w.screen.emit('display-added', {}, one)
    w.screen.emit('display-metrics-changed', {}, two, ['bounds', 'workArea'])
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(ON_LEFT)
  })

  it('the second of two of one model goes and returns: the window comes back to it', async () => {
    const one = left('Same Model')
    const two = right('Same Model')
    const w = await world({ displays: [one, two], window: opens(ON_RIGHT) })
    w.screen.goes(two.id)
    w.window.systemMoves(ON_LEFT)
    await w.run(CHANGE_CAP_MS)
    w.screen.comes(two)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(ON_RIGHT)
  })

  it('both asleep and the other one wakes first: the window still ends on its own', async () => {
    const one = left('Same Model')
    const two = right('Same Model')
    const w = await world({ displays: [one, two], window: opens(ON_RIGHT) })
    w.screen.goes(one.id)
    w.screen.goes(two.id)
    w.window.systemMoves({ x: 0, y: 0, width: 1024, height: 728 })
    await w.run(CHANGE_CAP_MS)
    w.screen.comes(one)
    await w.run(3_000)
    w.screen.comes(two)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(ON_RIGHT)
  })

  it('both back under new ids, the other one first: nothing moves until the one at home\'s place is there', async () => {
    const one = left('Same Model')
    const two = right('Same Model')
    const w = await world({ displays: [one, two], window: opens(ON_RIGHT) })
    w.screen.goes(one.id)
    w.screen.goes(two.id)
    w.window.systemMoves({ x: 0, y: 0, width: 1024, height: 728 })
    await w.run(CHANGE_CAP_MS)
    w.screen.comes({ ...one, id: 31 })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
    w.screen.comes({ ...two, id: 32 })
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(ON_RIGHT)
  })

  it('the system puts the window back on its own screen itself: the app moves it nowhere', async () => {
    const one = left('Make One')
    const two = right('Make Two')
    const w = await world({ displays: [one, two], window: opens(ON_LEFT) })
    w.screen.displays = [at(two, 0)]
    w.screen.emit('display-removed', {}, one)
    await w.run(CHANGE_CAP_MS)
    w.screen.displays = [one, two]
    w.window.systemMoves(ON_LEFT)
    w.screen.emit('display-added', {}, one)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
    expect(w.window.getBounds()).toEqual(ON_LEFT)
  })
})

describe('what the user did after a wake or an unlock stays', () => {
  const SNAPPED: Rect = { x: 1920, y: 0, width: 1280, height: 1400 }
  const maximise = (w: World) => { w.window.bounds = { ...LARGE.workArea }; w.window.maximize() }
  /** The large screen goes and comes back: the window ends at its home. */
  const screenRound = async (w: World) => {
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
  }
  const did: Array<[string, (w: World) => void, (w: World) => void]> = [
    ['maximised', maximise, (w) => expect(w.window.isMaximized()).toBe(true)],
    ['snapped by the keyboard (no drag event)', (w) => w.window.systemMoves(SNAPPED), (w) => expect(w.window.getBounds()).toEqual(SNAPPED)],
    ['made full screen', (w) => w.window.setFullScreen(true), (w) => expect(w.window.isFullScreen()).toBe(true)],
  ]
  for (const [name, act, holds] of did) {
    it(`${name} 5 seconds after an unlock: the next unlock leaves it so, and a later return of the screen brings it back so`, async () => {
      const w = await world()
      w.power.emit('unlock-screen')
      await w.run(5_000)
      act(w)
      await w.run(3_600_000)
      w.power.emit('unlock-screen')
      await w.run(CHANGE_CAP_MS)
      holds(w)
      expect(w.window.sets).toEqual([])
      await screenRound(w)
      holds(w)
    })
  }

  it('a window maximised one second after an unlock, while the change settles, stays maximised and is home so', async () => {
    const w = await world()
    w.power.emit('unlock-screen')
    await w.run(1_000)
    maximise(w)
    await w.run(60_000)
    expect(w.window.isMaximized()).toBe(true)
    await screenRound(w)
    expect(w.window.isMaximized()).toBe(true)
  })

  const changes: Array<[string, (w: World) => void]> = [
    ['an unlock', (w) => w.power.emit('unlock-screen')],
    ['a change of another screen', (w) => w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])],
  ]
  for (const [what, start] of changes) {
    it(`a drag one second after ${what}, while it settles, is not undone: it is the new home`, async () => {
      const w = await world()
      start(w)
      await w.run(1_000)
      const to = { x: 2300, y: 120, width: 1500, height: 850 }
      for (let i = 0; i < 4; i++) { w.window.userMoves({ ...to, x: to.x - 60 + i * 20 }); await w.run(50) }
      await w.run(60_000)
      expect(w.window.sets).toEqual([])
      await screenRound(w)
      expect(w.window.getBounds()).toEqual(to)
    })
  }
})

describe('the user\'s drag is not undone by a screen event that follows it', () => {
  const TO: Rect = { x: 2300, y: 120, width: 1500, height: 850 }
  const otherScreen = (w: World) => w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])

  it('both screens asleep, the window\'s own wakes first and is dragged: the slower one coming later moves nothing', async () => {
    const w = await world()
    w.screen.goes(PANEL.id)
    w.screen.goes(LARGE.id)
    w.window.systemMoves({ x: 0, y: 0, width: 1024, height: 728 })
    await w.run(3_600_000)
    w.screen.comes(LARGE)
    await w.run(3_500)
    w.window.userMoves(TO)
    await w.run(2_500)
    w.screen.comes(PANEL)
    await w.run(20_000)
    expect(w.window.getBounds()).toEqual(TO)
  })

  const soon: Array<[string, boolean, number, number]> = [
    ['1 s after an unlock, another screen\'s event 0.4 s later', true, 1_000, 400],
    ['3 s after an unlock, another screen\'s event 4 s later', true, 3_000, 4_000],
    ['with nothing going on, another screen\'s event a second later, before the window held it', false, 0, 1_000],
  ]
  for (const [name, unlock, at, then] of soon) {
    it(`a drag ${name}: it stays, and is home`, async () => {
      const w = await world()
      if (unlock) w.power.emit('unlock-screen')
      await w.run(at)
      w.window.userMoves(TO)
      await w.run(then)
      otherScreen(w)
      await w.run(60_000)
      expect(w.window.getBounds()).toEqual(TO)
      await screenOff(w)
      w.screen.comes()
      await w.run(CHANGE_CAP_MS)
      expect(w.window.getBounds()).toEqual(TO)
    })
  }

  it('a drag soon after a change is home once the window has held it, before those 10 s are up: its own screen going then changes nothing', async () => {
    const w = await world()
    w.power.emit('unlock-screen')
    await w.run(3_000)
    w.window.userMoves(TO)
    await w.run(3_000)
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(TO)
  })

  it('a drag whose screen goes before it is home is dropped, even with the screen back at once: the system\'s place is not taken for it', async () => {
    const w = await world()
    w.window.userMoves(TO)
    await w.run(500)
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    await w.run(500)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a drag whose screen changes its resolution before it is home is dropped: the place the system fitted it to is not taken for it', async () => {
    const w = await world()
    const small = screenOf(LARGE.id, 'Large', 1920, 1280, 720)
    w.window.userMoves(TO)
    await w.run(500)
    w.screen.displays = [PANEL, small]
    w.window.systemMoves({ x: 1920, y: 0, width: 1280, height: 680 })
    w.screen.emit('display-metrics-changed', {}, small, ['bounds', 'workArea'])
    await w.run(500)
    w.screen.displays = [PANEL, LARGE]
    w.screen.emit('display-metrics-changed', {}, LARGE, ['bounds', 'workArea'])
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a drag that is home already counts for no later change: a system move with another screen\'s event is put back', async () => {
    const w = await world()
    w.window.userMoves(TO)
    await w.run(5_000)
    otherScreen(w)
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(TO)
  })
})

describe('what is not taken for the user\'s place, or lost', () => {
  it('a screen that goes after a drag in the same change: where the system then puts the window is not the drag\'s', async () => {
    const w = await world()
    w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])
    await w.run(500)
    w.window.userMoves({ ...HOME_BOUNDS, x: 2300 })
    await w.run(200)
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a minimised window still owed its place gets it, shown again while an unlock settles', async () => {
    const w = await world()
    await screenOff(w)
    w.window.minimized = true
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    w.power.emit('unlock-screen')
    await w.run(500)
    w.window.minimized = false
    w.window.emit('restore')
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })
})

describe('a system that takes its time over full screen (macOS)', () => {
  /** Full screen on the large screen; that screen goes and the system shows the window, full screen still, on the panel. */
  async function fullScreenAway(): Promise<World> {
    const w = await world({ window: { fullScreen: true, slow: 700 } as Partial<FakeWindow> })
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    return w
  }

  it('leaves full screen, is moved once it has, and goes full screen again on its own screen', async () => {
    const w = await fullScreenAway()
    const q = w.ask()
    w.screen.comes()
    await w.run(QUIET_MS + 300)
    // Still on the way out of full screen: no place is asked of it yet.
    expect(w.window.sets).toEqual([])
    expect(q.done).toBe(false)
    await w.run(10_000)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
    expect(w.window.getNormalBounds()).toEqual(HOME_BOUNDS)
    expect(w.window.isFullScreen()).toBe(true)
    expect(q.done).toBe(true)
  })

  it('a system that never says it left ends the wait at the cap, and a later leaving moves nothing', async () => {
    const w = await fullScreenAway()
    w.window.slow = 3_600_000
    const q = w.ask()
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([])
    w.window.tellFullScreen(false)
    expect(w.window.sets).toEqual([])
  })

  it('the question is not answered while it is still on the way out of full screen, however long that takes under the cap', async () => {
    const w = await fullScreenAway()
    w.window.slow = 1_800
    const q = w.ask()
    w.screen.comes()
    // Past the quiet that follows the putting back, not past the leaving.
    await w.run(QUIET_MS + QUIET_MS + 100)
    expect(q.done).toBe(false)
    await w.run(10_000)
    expect(q.done).toBe(true)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
    expect(w.window.isFullScreen()).toBe(true)
  })

  it('an unlock while it is leaving full screen does not drop the move', async () => {
    const w = await fullScreenAway()
    w.window.minimized = true
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    w.window.minimized = false
    w.window.emit('restore')
    await w.run(200)
    w.power.emit('unlock-screen')
    await w.run(10_000)
    expect(w.window.sets).toEqual([HOME_BOUNDS])
    expect(w.window.isFullScreen()).toBe(true)
  })

  it('a screen that goes again while it is leaving drops the half made move', async () => {
    const w = await fullScreenAway()
    w.screen.comes()
    await w.run(QUIET_MS + 300)
    w.screen.goes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
  })
})

describe('what an input costs while the window is where it belongs', () => {
  it('a thousand mouse moves with nothing going on read the pointer\'s place not once', async () => {
    const w = await world()
    const read = vi.spyOn(w.screen, 'getCursorScreenPoint')
    for (let i = 0; i < 1_000; i++) w.input('mouseMove')
    expect(read).not.toHaveBeenCalled()
  })
})

describe('a place owed to a minimised window', () => {
  it('a window minimised over one change and shown again during the next is not taken for away afterwards', async () => {
    const w = await world()
    await screenOff(w)
    w.window.minimized = true
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])
    await w.run(500)
    w.window.minimized = false
    w.window.emit('restore')
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
    // At home again: the window's own place is the one to save.
    expect(w.home.awayHome()).toBeNull()
  })
})

describe('each rule, where nothing else would do its work', () => {
  /** Home's screen is away and the question is open. */
  async function awayAsking(): Promise<{ w: World; q: { done: boolean } }> {
    const w = await world()
    await screenOff(w)
    return { w, q: w.ask() }
  }

  it('a resume of the PC ends the wait: an input past the old wait only starts a new one', async () => {
    const { w, q } = await awayAsking()
    w.movePointer()
    await w.run(2_000)
    w.power.emit('resume')
    await w.run(INPUT_WAIT_MS)
    w.input('mouseDown')
    await w.run(0)
    expect(q.done).toBe(false)
  })

  it('a change of screen in the wait stops that wait: it cannot make a later input answer', async () => {
    const { w, q } = await awayAsking()
    w.input('mouseDown')
    await w.run(1_000)
    w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])
    await w.run(INPUT_WAIT_MS)
    w.input('mouseDown')
    await w.run(0)
    expect(q.done).toBe(false)
  })

  it('the pointer\'s place is read as the screen goes: a pointer the window is moved under afterwards is still none', async () => {
    const w = await world()
    // The pointer went elsewhere since, with no input to the window.
    w.screen.cursor = { x: 900, y: 900 }
    await screenOff(w)
    const q = w.ask()
    w.input('mouseMove')
    await w.run(INPUT_WAIT_MS + 1_000)
    w.movePointer()
    await w.run(POINTER_ANSWER_MS)
    expect(q.done).toBe(false)
  })

  it('an input from while the screen was gone is not measured against a later change, when the screen came back with no event', async () => {
    const w = await world()
    await screenOff(w)
    w.movePointer()
    w.screen.displays = [PANEL, LARGE]
    w.window.systemMoves(ELSEWHERE)
    await w.run(3_600_000)
    w.screen.emit('display-metrics-changed', {}, LARGE, ['bounds'])
    await w.run(CHANGE_CAP_MS)
    expect(w.records.filter((r) => r.startsWith('display '))).toEqual([])
  })

  it('a question right after the system moved the window, before it told of the screen, waits for the change', async () => {
    const w = await world()
    w.screen.displays = [PANEL]
    w.window.systemMoves(ELSEWHERE)
    const q = w.ask()
    await w.run(ASK_QUIET_MS)
    expect(q.done).toBe(false)
  })

  const covering: Array<[string, Partial<FakeWindow>]> = [
    ['maximised', { maximized: true }],
    ['full screen', { fullScreen: true }],
  ]
  for (const [how, state] of covering) {
    it(`the home of a ${how} window is its normal bounds, not the bounds that cover the screen`, async () => {
      const w = await world({ window: { ...state, bounds: { ...LARGE.workArea }, normal: { ...HOME_BOUNDS } } as Partial<FakeWindow> })
      w.screen.goes()
      w.window.systemMoves(ELSEWHERE)
      await w.run(CHANGE_CAP_MS)
      w.screen.comes()
      await w.run(CHANGE_CAP_MS)
      expect(w.window.sets).toEqual([HOME_BOUNDS])
    })
  }

  it('a quit in the middle of a change, or with a minimised window still owed its place, saves home', async () => {
    const w = await world()
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    expect(w.home.awayHome()).toEqual({ ...HOME_BOUNDS, isMaximized: false })
    await w.run(CHANGE_CAP_MS)
    w.window.minimized = true
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.home.awayHome()).toEqual({ ...HOME_BOUNDS, isMaximized: false })
  })

  it('a screen that comes back with no event of its own, found at the wake, still takes the window home', async () => {
    const w = await world()
    await screenOff(w)
    w.screen.displays = [PANEL, LARGE]
    w.power.emit('resume')
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a place the system refuses is asked for in two rounds at most, however often the screens change meanwhile', async () => {
    const w = await world()
    await screenOff(w)
    w.window.refuses = true
    w.screen.comes()
    // Each event comes after a putting back and before its quiet is over, so it is all one change.
    for (let i = 0; i < 2; i++) {
      await w.run(QUIET_MS + 500)
      w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])
    }
    await w.run(CHANGE_CAP_MS)
    // Two rounds of two calls each.
    expect(w.window.sets).toHaveLength(4)
  })

  it('a drag that only moves the window (no resize announced) is the user\'s', async () => {
    const w = await world({ willResizeIsUsers: false })
    w.power.emit('unlock-screen')
    await w.run(500)
    const to = { ...HOME_BOUNDS, x: 2300 }
    w.screen.emit('display-metrics-changed', {}, PANEL, ['bounds'])
    await w.run(500)
    w.window.emit('will-move')
    w.window.systemMoves(to)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.sets).toEqual([])
    expect(w.window.getBounds()).toEqual(to)
  })

  it('a window that opened minimised takes its home when it is first shown', async () => {
    const w = await world({ window: { minimized: true } as Partial<FakeWindow> })
    w.window.minimized = false
    w.window.emit('restore')
    await w.run(3_000)
    await screenOff(w)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })
})

describe('rules that decide where the window ends', () => {
  it('a resize that changes nothing while its screen is away (minimise and show) does not make that place home', async () => {
    const w = await world()
    await screenOff(w)
    await w.run(30_000)
    w.window.emit('resize')
    await w.run(5_000)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a screen of the same size plugged in after the start is not taken for the window\'s own', async () => {
    const first = screenOf(21, 'A', 0)
    const later = screenOf(22, 'B', 2560)
    const at: Rect = { x: 200, y: 100, width: 1400, height: 800 }
    const w = await world({ displays: [first], window: { bounds: { ...at }, normal: { ...at } } as Partial<FakeWindow> })
    w.screen.comes(later)
    await w.run(60_000)
    // The window's own goes and the later one moves to its place, the window on it.
    w.screen.displays = [{ ...later, bounds: { ...first.bounds }, workArea: { ...first.workArea } }]
    w.screen.emit('display-removed', {}, first)
    await w.run(CHANGE_CAP_MS)
    // It comes back, and the system leaves the window on the other one.
    w.screen.displays = [first, later]
    w.window.systemMoves({ ...at, x: 2760 })
    w.screen.emit('display-added', {}, first)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(at)
  })

  it('a window the system moves again just after it was put back is put back again', async () => {
    const w = await world()
    await screenOff(w)
    w.screen.comes()
    await w.run(QUIET_MS + 500)
    w.screen.emit('display-metrics-changed', {}, LARGE, ['bounds'])
    w.window.systemMoves(ELSEWHERE)
    await w.run(CHANGE_CAP_MS)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })

  it('a window the system maximised while its screen was away goes home not maximised', async () => {
    const w = await world()
    w.screen.goes()
    w.window.systemMoves(ELSEWHERE)
    w.window.maximize()
    await w.run(CHANGE_CAP_MS)
    w.screen.comes()
    await w.run(CHANGE_CAP_MS)
    expect(w.window.isMaximized()).toBe(false)
    expect(w.window.getBounds()).toEqual(HOME_BOUNDS)
  })
})
