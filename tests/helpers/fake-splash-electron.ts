/**
 * A stand-in for the part of Electron the splash window (src/main/splash-window.ts) uses: windows that keep a log of what was asked of
 * them and the time (the suites run on fake timers), the screens, the system's animation setting and the one IPC door.
 *
 * Nothing here starts a real window or touches the desktop. A suite mocks 'electron' with `electronFake` and reads `world`:
 *
 *   vi.mock('electron', async () => (await import('../../helpers/fake-splash-electron')).electronFake)
 *
 * `world.reset()` is called before each test: the windows made, the screens (one, 1920 x 1040 of work area at 100 percent), the animation setting,
 * the system the windows behave as (Windows) and the log.
 */
import { vi } from 'vitest'

export interface Rect { x: number; y: number; width: number; height: number }
export interface FakeDisplay { id: number; bounds: Rect; workArea: Rect; scaleFactor: number }

export interface Entry { at: number; who: string; what: string; arg?: unknown }

type Listener = (...args: unknown[]) => void

// One world for every copy of this module: a suite that resets its modules (vi.resetModules) gets a second copy of this file
// through the mocked 'electron', and it must be the same windows, screens and log the suite itself reads.
const shared = globalThis as unknown as { __fakeSplashWorld?: World; __fakeSplashDoors?: Doors; __fakeSplashNextId?: number }

interface World {
  windows: FakeBrowserWindow[]
  displays: FakeDisplay[]
  reducedMotion: boolean
  /** The system the windows behave as: maximize() of a hidden window shows it and, off macOS, makes it the active window as well. */
  platform: 'win32' | 'linux' | 'darwin'
  /** A system where showInactive() is not supported (Wayland): the call shows the window as show() does, and it becomes the active one. */
  showInactiveActivates: boolean
  log: Entry[]
  throws: Set<string>
  reset(): void
  of(who: string, what: string): Entry[]
}
interface Doors {
  on: Map<string, (...args: any[]) => void>
  handle: Map<string, (...args: any[]) => unknown>
  reset(): void
}

const makeWorld = (): World => ({
  windows: [] as FakeBrowserWindow[],
  displays: [] as FakeDisplay[],
  reducedMotion: false,
  platform: 'win32',
  showInactiveActivates: false,
  log: [] as Entry[],
  /** A call that is to throw, by `who.what`. */
  throws: new Set<string>(),
  reset(): void {
    const w = shared.__fakeSplashWorld!
    w.windows = []
    w.displays = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 }]
    w.reducedMotion = false
    w.platform = 'win32'
    w.showInactiveActivates = false
    w.log = []
    w.throws = new Set()
  },
  /** The entries of one kind, in order. */
  of(who: string, what: string): Entry[] {
    return shared.__fakeSplashWorld!.log.filter((e) => e.who === who && e.what === what)
  },
})
export const world: World = (shared.__fakeSplashWorld ??= makeWorld())
if (world.displays.length === 0) world.reset()

export class FakeBrowserWindow {
  readonly id = (shared.__fakeSplashNextId = (shared.__fakeSplashNextId ?? 0) + 1)
  readonly opts: Record<string, unknown>
  destroyed = false
  visible = false
  /** The window the keyboard is in: made so by show() and by focus(), not by showInactive(). */
  active = false
  minimized = false
  maximized = false
  opacity = 1
  alwaysOnTop: boolean
  parent: FakeBrowserWindow | null = null
  bounds: Rect
  /** Every loadFile call: the file, its query and its hash. */
  loads: Array<{ file: string; query?: Record<string, string>; hash?: string }> = []
  /** Every loadURL call (the splash never makes one). */
  urls: string[] = []
  private listeners = new Map<string, Listener[]>()
  readonly webContents: FakeWebContents

  constructor(opts: Record<string, unknown>) {
    this.opts = opts
    this.alwaysOnTop = opts.alwaysOnTop === true
    this.bounds = {
      x: typeof opts.x === 'number' ? opts.x : 0,
      y: typeof opts.y === 'number' ? opts.y : 0,
      width: typeof opts.width === 'number' ? opts.width : 800,
      height: typeof opts.height === 'number' ? opts.height : 600,
    }
    this.webContents = new FakeWebContents(this)
    world.windows.push(this)
    this.note('new', opts)
  }

  private note(what: string, arg?: unknown): void {
    world.log.push({ at: Date.now(), who: `window${this.id}`, what, arg })
    if (world.throws.has(`window.${what}`)) throw new Error(`${what} threw`)
  }

  on(ev: string, fn: Listener): this {
    this.listeners.set(ev, [...(this.listeners.get(ev) ?? []), fn])
    return this
  }

  once(ev: string, fn: Listener): this {
    const wrapped: Listener = (...a) => { this.off(ev, wrapped); fn(...a) }
    return this.on(ev, wrapped)
  }

  off(ev: string, fn: Listener): this {
    this.listeners.set(ev, (this.listeners.get(ev) ?? []).filter((f) => f !== fn))
    return this
  }

  removeListener(ev: string, fn: Listener): this { return this.off(ev, fn) }

  /** What the system does: fire an event at the window's own listeners. */
  emit(ev: string, ...args: unknown[]): void {
    for (const fn of [...(this.listeners.get(ev) ?? [])]) fn(...args)
  }

  listenerCount(ev: string): number { return (this.listeners.get(ev) ?? []).length }

  loadFile(file: string, o?: { query?: Record<string, string>; hash?: string }): Promise<void> {
    this.loads.push({ file, query: o?.query, hash: o?.hash })
    this.note('loadFile', { file, ...o })
    return Promise.resolve()
  }

  loadURL(url: string): Promise<void> {
    this.urls.push(url)
    this.note('loadURL', url)
    return Promise.resolve()
  }

  /** The keyboard is in one window of the desktop at a time: the one that is made the active window takes it from the others. */
  private activate(): void {
    for (const w of world.windows) w.active = false
    this.active = true
  }

  show(): void { this.visible = true; this.activate(); this.note('show') }
  /** Shown without being made the active window, except where the system does not support it (Wayland), where it is shown as show() does. */
  showInactive(): void {
    this.visible = true
    if (world.showInactiveActivates) this.activate()
    this.note('showInactive')
  }
  hide(): void { this.visible = false; this.active = false; this.note('hide') }
  /** Takes the keyboard when it is shown and not minimised (the real call does nothing for a hidden window). */
  focus(): void {
    this.note('focus')
    if (this.visible && !this.minimized && !this.destroyed) this.activate()
  }
  isFocused(): boolean { return this.active && !this.destroyed }
  isMinimized(): boolean { return this.minimized }
  isVisible(): boolean { return this.visible && !this.destroyed }
  isDestroyed(): boolean { return this.destroyed }
  isMaximized(): boolean { return this.maximized }

  /**
   * As Electron's maximize() does for a window that is not shown: it SHOWS it, and on Windows (ShowWindow with SW_SHOWMAXIMIZED, then Activate)
   * and Linux makes it the active window too. Only macOS shows it without the keyboard. The activation here is instant, which is the Windows
   * case; on X11 and Wayland a window manager activates a window some time after it is mapped, which this fake does not model.
   */
  maximize(): void {
    this.maximized = true
    if (!this.visible && !this.minimized) {
      this.visible = true
      if (world.platform !== 'darwin') this.activate()
    }
    this.note('maximize')
    this.emit('maximize')
  }

  setOpacity(o: number): void {
    this.opacity = o
    this.note('setOpacity', o)
  }

  setAlwaysOnTop(flag: boolean): void {
    this.alwaysOnTop = flag
    this.note('setAlwaysOnTop', flag)
  }

  setParentWindow(parent: FakeBrowserWindow | null): void {
    this.parent = parent
    this.note('setParentWindow', parent?.id ?? null)
  }

  setPosition(x: number, y: number): void {
    this.bounds = { ...this.bounds, x, y }
    this.note('setPosition', { x, y })
  }

  setBounds(b: Partial<Rect>): void {
    this.bounds = { ...this.bounds, ...b }
    this.note('setBounds', b)
  }

  getBounds(): Rect { return { ...this.bounds } }

  destroy(): void {
    if (this.destroyed) return
    this.note('destroy')
    this.destroyed = true
    this.active = false
    this.emit('closed')
  }
}

export class FakeWebContents {
  readonly mainFrame = { name: 'main-frame' }
  private listeners = new Map<string, Listener[]>()
  sent: Array<{ channel: string; payload: unknown }> = []
  constructor(readonly owner: FakeBrowserWindow) {}
  on(ev: string, fn: Listener): this {
    this.listeners.set(ev, [...(this.listeners.get(ev) ?? []), fn])
    return this
  }
  emit(ev: string, ...args: unknown[]): void {
    for (const fn of [...(this.listeners.get(ev) ?? [])]) fn(...args)
  }
  send(channel: string, payload: unknown): void {
    this.sent.push({ channel, payload })
  }
  isDestroyed(): boolean { return this.owner.destroyed }
}

/** The door's handlers by channel, and a call as the system makes it. */
export const doors: Doors = (shared.__fakeSplashDoors ??= {
  on: new Map<string, (...args: any[]) => void>(),
  handle: new Map<string, (...args: any[]) => unknown>(),
  reset(): void { shared.__fakeSplashDoors!.on.clear(); shared.__fakeSplashDoors!.handle.clear() },
})

const displayMatching = (r: Rect): FakeDisplay => {
  const cx = r.x + r.width / 2
  const cy = r.y + r.height / 2
  return world.displays.find((d) => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height) ?? world.displays[0]
}

export const electronFake = {
  BrowserWindow: FakeBrowserWindow,
  app: {
    getVersion: () => '2.1.3-beta.42',
    getName: () => 'AI Code Conductor',
    isPackaged: true,
    getAppPath: () => process.cwd(),
    getPath: () => process.cwd(),
    getAppMetrics: () => [],
  },
  screen: {
    getAllDisplays: () => world.displays,
    getPrimaryDisplay: () => world.displays[0],
    getDisplayMatching: (r: Rect) => displayMatching(r),
    getDisplayNearestPoint: (p: { x: number; y: number }) => displayMatching({ x: p.x, y: p.y, width: 1, height: 1 }),
  },
  systemPreferences: {
    getAnimationSettings: () => ({ shouldRenderRichAnimation: !world.reducedMotion, scrollAnimationsEnabled: !world.reducedMotion, prefersReducedMotion: world.reducedMotion }),
  },
  ipcMain: {
    on: vi.fn((ch: string, fn: (...a: any[]) => void) => { doors.on.set(ch, fn) }),
    handle: vi.fn((ch: string, fn: (...a: any[]) => unknown) => { doors.handle.set(ch, fn) }),
    removeAllListeners: vi.fn(),
    removeHandler: vi.fn(),
  },
}
