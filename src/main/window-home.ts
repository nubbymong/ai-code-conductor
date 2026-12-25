// The window's own screen (issue #848; lane MEM43, pull request 3).
//
// When displays sleep or are unplugged the system moves the window, and every
// size on the way reaches the terminals. This keeps the window's HOME (its
// display, its bounds, maximised or full screen, as the user last left them),
// puts the window back once when that display returns, and answers one
// question: has the window's size settled?
//
// ONE PER WINDOW. Everything is passed in (screen, power monitor, clock,
// window), so the tests need no Electron, and nothing here reads a session.
//
// HOME is taken when the window has held a place for HOME_HOLD_MS after a move
// or a resize, with no screen or power event in the last HOME_AFTER_CHANGE_MS:
// a move the system makes because a display went is never taken for the
// user's. Inside that time the window is looked at again when it is up, so a
// maximise or a snap made then is kept. A drag of the user's own (will-move,
// will-resize) waits for no such time: it is home once the window has held it,
// or when a change settles, while the screen it left the window on is as it
// was. While the window is away from its screen only such a drag is taken.
//
// A CHANGE begins with a screen event, 'resume', 'unlock-screen', or a move or
// resize while the list of displays differs from the one at the last settle.
// It is SETTLED after QUIET_MS with no event, CHANGE_CAP_MS after it began at
// the latest. Then the window goes home, unless only a wake or an unlock made
// the change: nothing moved the window then. Where home's display is still gone the
// window is AWAY: it stays where the system put it and the question stays open.
// The first input then starts a wait of INPUT_WAIT_MS that a change ends (the
// pointer that wakes the screens reaches the window before the display is
// back), and only an input after the wait answers, with the size as it is.

export interface Rect { x: number; y: number; width: number; height: number }

/** A display, as Electron's screen gives it (the parts read). */
export interface HomeDisplay {
  id: number
  label: string
  bounds: Rect
  workArea: Rect
  size: { width: number; height: number }
  scaleFactor: number
}

interface Listens {
  on(event: string, fn: (...args: never[]) => void): unknown
  removeListener(event: string, fn: (...args: never[]) => void): unknown
}

export interface HomeScreen extends Listens {
  getAllDisplays(): HomeDisplay[]
  getCursorScreenPoint(): { x: number; y: number }
}

export interface HomeWindow extends Listens {
  webContents: Listens
  isDestroyed(): boolean
  isMaximized(): boolean
  isFullScreen(): boolean
  isMinimized(): boolean
  getBounds(): Rect
  getNormalBounds(): Rect
  setBounds(bounds: Rect): void
  maximize(): void
  unmaximize(): void
  setFullScreen(on: boolean): void
}

export interface HomeClock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** What the freeze record hears of a change (freeze-record.ts). */
export interface HomeRecord {
  changeStarted(): void
  changeSettled(): void
  /** How long after the first input the display came back. */
  displayAfterInput(ms: number): void
}

export interface WindowHomeDeps {
  window: HomeWindow
  screen: HomeScreen
  /** 'resume' and 'unlock-screen' (Electron's powerMonitor). */
  power: Listens
  clock: HomeClock
  /** False where the system refuses a window's position (Wayland): the window
   *  is then never moved, and only the one answer at the end applies. */
  places: boolean
  /** False where the system sends 'will-resize' for resizes nobody dragged
   *  (macOS): only 'will-move' then says the user has the window. */
  willResizeIsUsers: boolean
  record?: HomeRecord
  log?: (line: string) => void
  /** Each display event as the system sends it, before anything is made of it (the app log's marks, log-marks.ts). */
  onDisplayEvent?: () => void
}

export interface WindowHome {
  /** Answers once the window's size has settled. */
  settled(): Promise<void>
  /** Home, while the window is away from it: what there is to save. Null when
   *  the window's own place is the one to save. */
  awayHome(): (Rect & { isMaximized: boolean }) | null
  dispose(): void
}

/** A change is settled after this long with no screen event, move or resize... */
export const QUIET_MS = 1_500
/** ...and this long after it began at the latest. */
export const CHANGE_CAP_MS = 10_000
/** The same for the putting back. */
export const RESTORE_CAP_MS = 5_000
/** A question with no change going on is answered after this long with no resize.
 *  Read in CI: with a change of resolution Windows resizes the window about
 *  30 ms before it tells of the screen, inside this. */
export const ASK_QUIET_MS = 80
/** A question with no change going on is answered this long after it came, at the latest. */
export const ASK_CAP_MS = 10_000
export const HOME_HOLD_MS = 2_000
export const HOME_AFTER_CHANGE_MS = 10_000
/** The wait the first input starts while the home's display is gone. */
export const INPUT_WAIT_MS = 8_000
/** A pointer move answers this long after it, if no change of screen followed:
 *  the system moves the pointer itself just before it tells of one (read in
 *  CI on Windows). */
export const POINTER_ANSWER_MS = 500
/** A timer this late means the PC slept: its wait starts again. */
export const LATE_TIMER_MS = 5_000
/** Two places this close are one place (a display's scale rounds). */
const CLOSE_PX = 2
/** A setBounds putting back, at most, in one change. */
const PUTS_MAX = 2

const DISPLAY_EVENTS = ['display-added', 'display-removed', 'display-metrics-changed'] as const
const POWER_EVENTS = ['resume', 'unlock-screen'] as const
/** Input that is a key, a button or the wheel. */
const PRESSES = new Set(['keyDown', 'rawKeyDown', 'char', 'mouseDown', 'mouseWheel', 'contextMenu', 'pointerDown', 'touchStart', 'gestureTapDown', 'gestureScrollBegin'])
/** Input of the pointer, which counts only at another place on the screen: a
 *  window moved under a still pointer gets these too. */
const POINTER = new Set(['mouseMove', 'mouseEnter', 'mouseLeave'])

type TimerName = 'quiet' | 'cap' | 'askQuiet' | 'askCap' | 'hold' | 'wait' | 'pointer' | 'leave'
interface Home { display: HomeDisplay; bounds: Rect; maximized: boolean; fullScreen: boolean }

/** Whether the system lets the window be placed: not under Wayland, where a
 *  window can neither read nor set its own position. */
export function canPlaceWindows(platform: string, env: Record<string, string | undefined>, ozonePlatform: string): boolean {
  if (platform !== 'linux' || ozonePlatform === 'x11') return true
  return env.XDG_SESSION_TYPE !== 'wayland' && !env.WAYLAND_DISPLAY
}

const near = (a: Rect, b: Rect): boolean =>
  Math.abs(a.x - b.x) <= CLOSE_PX && Math.abs(a.y - b.y) <= CLOSE_PX && Math.abs(a.width - b.width) <= CLOSE_PX && Math.abs(a.height - b.height) <= CLOSE_PX

const shared = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))

/** The display most of `rect` is on; null for a place off every display. */
function displayOf(rect: Rect, displays: HomeDisplay[]): HomeDisplay | null {
  let best: HomeDisplay | null = null
  let most = 0
  for (const d of displays) {
    const area = shared(rect, d.bounds)
    if (area > most) { most = area; best = d }
  }
  return best
}

/** A screen as it is: which, where, how big and at what scale (not its work area). */
const keyOf = (d: HomeDisplay): string => `${d.id}:${d.bounds.x},${d.bounds.y},${d.bounds.width}x${d.bounds.height}@${d.scaleFactor}`
const listOf = (displays: HomeDisplay[]): string => displays.map(keyOf).sort().join('|')

const sameShape = (a: HomeDisplay, b: HomeDisplay): boolean =>
  a.size.width === b.size.width && a.size.height === b.size.height && a.scaleFactor === b.scaleFactor

/** The home's screen among `displays`: the same id. Else one of those that
 *  never were there beside it (`beside`: a screen read in one list with home's
 *  is another screen, not home's under a new id): the one with the same label,
 *  size and scale, else the one at the same bounds and scale. Where two look the
 *  same, or one did beside it, only home's bounds say which. Null when nobody
 *  can say. */
function findHome(displays: HomeDisplay[], was: HomeDisplay, beside: ReadonlyMap<number, HomeDisplay>): HomeDisplay | null {
  const byId = displays.find((d) => d.id === was.id)
  if (byId) return byId
  const others = displays.filter((d) => !beside.has(d.id))
  const looksSame = (d: HomeDisplay) => d.label === was.label && sameShape(d, was)
  const sameBounds = (d: HomeDisplay) => near(d.bounds, was.bounds)
  const alike = others.filter(looksSame)
  if (alike.length > 1 || (alike.length === 1 && [...beside.values()].some(looksSame))) {
    const there = alike.filter(sameBounds)
    return there.length === 1 ? there[0] : null
  }
  if (alike.length === 1) return alike[0]
  const there = others.filter((d) => sameBounds(d) && d.scaleFactor === was.scaleFactor)
  return there.length === 1 ? there[0] : null
}

/** `rect` moved and, where it has to be, made smaller so that all of it is in `area`. */
function inside(rect: Rect, area: Rect): Rect {
  const width = Math.min(rect.width, area.width)
  const height = Math.min(rect.height, area.height)
  return {
    x: Math.min(Math.max(rect.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(rect.y, area.y), area.y + area.height - height),
    width,
    height,
  }
}

/** The top middle of the window, where it is taken hold of, is in `area`. */
function reachable(rect: Rect, area: Rect): boolean {
  const x = rect.x + rect.width / 2
  return x >= area.x && x < area.x + area.width && rect.y >= area.y - CLOSE_PX && rect.y < area.y + area.height
}

/** Where home's bounds are on its screen as it is now. */
function placeOn(home: Home, display: HomeDisplay): Rect {
  const moved = {
    ...home.bounds,
    x: home.bounds.x + display.bounds.x - home.display.bounds.x,
    y: home.bounds.y + display.bounds.y - home.display.bounds.y,
  }
  return sameShape(display, home.display) && shared(moved, display.workArea) > 0 ? moved : inside(moved, display.workArea)
}

export function createWindowHome(deps: WindowHomeDeps): WindowHome {
  const { window: win, screen, power, clock, record } = deps
  /** Held now: a closed window no longer hands it out. */
  const contents = win.webContents
  const timers = new Map<TimerName, unknown>()
  const waiting: Array<() => void> = []
  const listening: Array<[Listens, string, (...args: never[]) => void]> = []
  let disposed = false
  let home: Home | null = null
  /** The change going on. `screens`: the screens themselves changed in it (a
   *  wake or an unlock is not that). */
  let change: { restoring: boolean; puts: number; from: number; screens: boolean } | null = null
  /** Where the window was when a change of the screens last left it, or when it was last taken for home. */
  let rest = ''
  /** Home's display is gone: the question stays open until input says otherwise. */
  let away: { waited: boolean; accepted: boolean; since: number } | null = null
  /** Home's display is back but the window was minimised. */
  let owed = false
  /** The window was asked to leave full screen so it can be moved: the rest of the putting back waits for its word. */
  let leaving: (() => void) | null = null
  /** For each display, the others it was ever read in one list with. */
  const besides = new Map<number, Map<number, HomeDisplay>>()
  /** The displays at the last settle. */
  let seen = listOf(readDisplays())
  let changedAt = Number.NEGATIVE_INFINITY
  /** The screen the user's drag left the window on; null once that drag is home, or dropped. */
  let draggedOn: string | null = null
  let pointer = screen.getCursorScreenPoint()
  let firstInputAt: number | null = null

  const say = (line: string): void => { try { deps.log?.(`[window] ${line}`) } catch { /* a log line never stops the window */ } }

  /** The displays now, remembering which are there together. */
  function readDisplays(): HomeDisplay[] {
    const displays = screen.getAllDisplays()
    for (const one of displays) {
      const beside = besides.get(one.id) ?? new Map<number, HomeDisplay>()
      for (const other of displays) if (other.id !== one.id) beside.set(other.id, other)
      besides.set(one.id, beside)
    }
    return displays
  }

  const placeNow = (): string => JSON.stringify([win.getBounds(), win.isMaximized(), win.isFullScreen()])

  function noteRest(): void {
    if (!win.isDestroyed() && !win.isMinimized()) rest = placeNow()
  }

  /** Home's screen as it is now, or null. */
  const homeScreen = (displays: HomeDisplay[], was: HomeDisplay): HomeDisplay | null => findHome(displays, was, besides.get(was.id) ?? new Map())

  function stop(name: TimerName): void {
    const handle = timers.get(name)
    if (handle === undefined) return
    clock.clearTimeout(handle)
    timers.delete(name)
  }

  function arm(name: TimerName, ms: number, fn: () => void): void {
    stop(name)
    const due = clock.now() + ms
    timers.set(name, clock.setTimeout(() => {
      timers.delete(name)
      if (disposed) return
      if (clock.now() - due > LATE_TIMER_MS) arm(name, ms, fn)
      else fn()
    }, ms))
  }

  function listen(to: Listens, event: string, fn: (...args: never[]) => void): void {
    to.on(event, fn)
    listening.push([to, event, fn])
  }

  // ── The question ──────────────────────────────────────────────────────────

  function answer(): void {
    stop('askQuiet')
    stop('askCap')
    for (const done of waiting.splice(0)) done()
  }

  /** The quiet wait of a question with no change going on. */
  function armAsk(): void {
    if (waiting.length === 0 || change || (away && !away.accepted)) return
    if (!timers.has('askQuiet')) arm('askQuiet', ASK_QUIET_MS, answer)
    if (!timers.has('askCap')) arm('askCap', ASK_CAP_MS, answer)
  }

  function settled(): Promise<void> {
    if (disposed) return Promise.resolve()
    return new Promise<void>((resolve) => {
      waiting.push(resolve)
      armAsk()
    })
  }

  // ── A change ──────────────────────────────────────────────────────────────

  /** `screens`: the screens themselves changed (not a wake or an unlock alone). */
  function begin(screens: boolean): void {
    if (disposed) return
    changedAt = clock.now()
    stop('hold')
    stop('askQuiet')
    stop('askCap')
    stop('wait')
    stop('pointer')
    away = null
    if (!change) {
      change = { restoring: false, puts: 0, from: clock.now(), screens: false }
      say('the screens are changing')
      record?.changeStarted()
      arm('cap', CHANGE_CAP_MS, finish)
    } else {
      change.restoring = false
    }
    if (screens) {
      change.screens = true
      // A drag stays the user's while the screen it left the window on is as it was. Once that screen goes or
      // changes, where the window is is the system's: the drag is dropped for good.
      if (draggedOn !== null && !readDisplays().some((d) => keyOf(d) === draggedOn)) draggedOn = null
      // A half made move to home's screen is dropped with the screens it was made for.
      leaving = null
      stop('leave')
    }
    arm('quiet', QUIET_MS, finish)
  }

  function end(how: string): void {
    stop('quiet')
    stop('cap')
    if (change) say(`${how} after ${clock.now() - change.from} ms`)
    change = null
    record?.changeSettled()
  }

  function done(how: string): void {
    end(how)
    answer()
  }

  function goAway(): void {
    end('the screens settled without the window\'s own')
    away = { waited: false, accepted: false, since: clock.now() }
    pointer = screen.getCursorScreenPoint()
    noteRest()
  }

  function finish(): void {
    // While the window is on its way out of full screen, its word or the wait's end brings this back.
    if (!change || leaving) return
    stop('quiet')
    stop('cap')
    if (win.isDestroyed()) return done('the window went')
    const displays = readDisplays()
    if (listOf(displays) !== seen) change.screens = true
    seen = listOf(displays)
    // No home yet (the screens changed as the window opened): look again.
    if (!home) { done('the screens settled'); arm('hold', HOME_HOLD_MS, hold); return }
    // The user's drag stands: where the window is now is theirs.
    if (draggedOn !== null) { takeHome(); return done('the user has the window') }
    const display = homeScreen(displays, home.display)
    if (!display) return goAway()
    // Its screen is here: an input from while it was gone measures nothing later.
    firstInputAt = null
    // A screen of the same shape elsewhere takes home with it.
    if (sameShape(display, home.display)) home = { ...home, bounds: placeOn(home, display), display }
    // A wake or an unlock alone moved nothing: where the window is is the user's, and hold takes it.
    if (!change.screens && !owed) { done('the PC woke'); arm('hold', HOME_HOLD_MS, hold); return }
    if (deps.places) {
      if (win.isMinimized()) { owed = true; return done('the screens settled') }
      // Shown now: it is put where it belongs here, so nothing is owed any more.
      owed = false
      if (!change.restoring && change.puts < PUTS_MAX && !atHome(home, display)) {
        change.restoring = true
        change.puts += 1
        put(home, display)
        say('back on its own screen')
        arm('quiet', QUIET_MS, finish)
        arm('cap', RESTORE_CAP_MS, finish)
        return
      }
    }
    noteRest()
    done('the screens settled')
  }

  function atHome(h: Home, display: HomeDisplay): boolean {
    if (win.isMaximized() !== h.maximized || win.isFullScreen() !== h.fullScreen) return false
    const now = win.getBounds()
    const onIt = displayOf(now, readDisplays())?.id === display.id
    if (h.maximized || h.fullScreen) return onIt
    if (near(now, placeOn(h, display))) return true
    // A screen with no room for the place the user gave (a lower resolution):
    // what the system fitted there stands, and home waits for the room.
    const room = h.bounds.width <= display.workArea.width && h.bounds.height <= display.workArea.height
    const fitted = now.width <= display.bounds.width + CLOSE_PX && now.height <= display.bounds.height + CLOSE_PX
    return !room && onIt && fitted && reachable(now, display.workArea)
  }

  function put(h: Home, display: HomeDisplay): void {
    const to = placeOn(h, display)
    const place = (): void => {
      if (win.isMaximized()) win.unmaximize()
      win.setBounds(to)
      // Between two displays of two scales the first call can land wrong.
      if (!near(win.getBounds(), to)) win.setBounds(to)
      if (h.maximized) win.maximize()
      if (h.fullScreen) win.setFullScreen(true)
    }
    if (!win.isFullScreen()) return place()
    // macOS leaves full screen in its own time and takes no place until it has
    // ('leave-full-screen'); where it says so at once, this is all one step.
    leaving = place
    arm('leave', RESTORE_CAP_MS, () => { leaving = null; finish() })
    win.setFullScreen(false)
  }

  function onLeftFullScreen(): void {
    const place = leaving
    if (!place || win.isDestroyed()) return
    leaving = null
    stop('leave')
    place()
    if (change) arm('quiet', QUIET_MS, finish)
  }

  // ── Home ──────────────────────────────────────────────────────────────────

  function takeHome(): void {
    if (win.isDestroyed() || win.isMinimized()) return
    const at = win.getBounds()
    const display = displayOf(at, readDisplays())
    const maximized = win.isMaximized()
    const fullScreen = win.isFullScreen()
    // A place off every display is nobody's home.
    home = display ? { display, bounds: maximized || fullScreen ? win.getNormalBounds() : at, maximized, fullScreen } : null
    owed = false
    draggedOn = null
    rest = placeNow()
    if (away) {
      stop('wait')
      stop('pointer')
      away = null
      firstInputAt = null
      armAsk()
    }
  }

  function hold(): void {
    if (change || leaving || win.isDestroyed()) return
    // The system may move the window before it tells of the screen.
    if (listOf(readDisplays()) !== seen) { begin(true); return }
    const since = clock.now() - changedAt
    // A drag is the user's however soon after a change, and while its screen is away.
    if (draggedOn !== null) takeHome()
    // Where a change left the window is not the user's place (a screen with no
    // room for it): only a move from there is. A clock set back reads as long ago.
    else if (since < 0 || since >= HOME_AFTER_CHANGE_MS) { if (!home || placeNow() !== rest) takeHome() }
    // Inside that time look again once it is up: a maximise or a snap is taken
    // then. While its screen is away only a drag counts, and that is taken above.
    else if (!away) arm('hold', HOME_AFTER_CHANGE_MS - since, hold)
  }

  // ── What the system says ──────────────────────────────────────────────────

  function onDisplay(_event: unknown, _display: unknown, changed?: string[]): void {
    try { deps.onDisplayEvent?.() } catch { /* never stops the window's own screen */ }
    // A taskbar or a dock that moves changes the work area alone: no screen went or came.
    if (changed && changed.length > 0 && changed.every((c) => c === 'workArea')) return
    begin(true)
    if (firstInputAt === null || !home || !homeScreen(readDisplays(), home.display)) return
    record?.displayAfterInput(clock.now() - firstInputAt)
    firstInputAt = null
  }

  function onGeometry(resize: boolean): void {
    if (disposed || win.isDestroyed()) return
    if (change) { arm('quiet', QUIET_MS, finish); return }
    // The system may move the window before it tells of the display.
    if (listOf(readDisplays()) !== seen) { begin(true); return }
    if (resize) { stop('askQuiet'); armAsk() }
    arm('hold', HOME_HOLD_MS, hold)
  }

  function onRestore(): void {
    if (!home) { arm('hold', HOME_HOLD_MS, hold); return }
    if (!owed || change) return
    owed = false
    const display = homeScreen(readDisplays(), home.display)
    if (display && !win.isDestroyed() && !atHome(home, display)) put(home, display)
  }

  function isInput(type: string): boolean {
    if (PRESSES.has(type)) return true
    if (!POINTER.has(type)) return false
    const at = screen.getCursorScreenPoint()
    const moved = at.x !== pointer.x || at.y !== pointer.y
    pointer = at
    return moved
  }

  function onInput(_event: unknown, input: { type: string }): void {
    // Only while the window is away is an input looked at: a mouse move reads the pointer's place.
    if (disposed || change || !away || away.accepted || !isInput(input.type)) return
    firstInputAt ??= clock.now()
    if (timers.has('wait')) return
    if (!away.waited) {
      arm('wait', INPUT_WAIT_MS, () => { if (away) away.waited = true })
      return
    }
    if (!POINTER.has(input.type)) accept()
    else if (!timers.has('pointer')) arm('pointer', POINTER_ANSWER_MS, accept)
  }

  /** Home's screen did not come back: the size stays as it is. */
  function accept(): void {
    if (!away || away.accepted) return
    away.accepted = true
    say('its own screen did not come back: the size stays as it is')
    answer()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    for (const name of [...timers.keys()]) stop(name)
    for (const [from, event, fn] of listening.splice(0)) {
      try { from.removeListener(event, fn) } catch { /* the window is gone with its listeners */ }
    }
    for (const resolve of waiting.splice(0)) resolve()
  }

  for (const event of DISPLAY_EVENTS) listen(screen, event, onDisplay)
  for (const event of POWER_EVENTS) listen(power, event, () => begin(false))
  listen(win, 'move', () => onGeometry(false))
  listen(win, 'resize', () => onGeometry(true))
  for (const event of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) listen(win, event, () => onGeometry(false))
  const userHasIt = (): void => {
    // Read before this step of the move. A place off every screen matches none of them.
    const on = displayOf(win.getBounds(), readDisplays())
    draggedOn = on ? keyOf(on) : ''
  }
  listen(win, 'will-move', userHasIt)
  if (deps.willResizeIsUsers) listen(win, 'will-resize', userHasIt)
  listen(win, 'leave-full-screen', onLeftFullScreen)
  listen(win, 'restore', onRestore)
  listen(win, 'closed', dispose)
  listen(contents, 'input-event', onInput as unknown as (...args: never[]) => void)
  // The place the window opens at is its home once it has held it.
  arm('hold', HOME_HOLD_MS, hold)

  return {
    settled,
    awayHome: () => (home && (change || away || owed || leaving) ? { ...home.bounds, isMaximized: home.maximized } : null),
    dispose,
  }
}
