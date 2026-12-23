// The window's own screen (issue #848; lane MEM43, pull request 3). The
// surface only: the behaviour is not written yet.

export interface Rect { x: number; y: number; width: number; height: number }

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

export interface HomeRecord {
  changeStarted(): void
  changeSettled(): void
  displayAfterInput(ms: number): void
}

export interface WindowHomeDeps {
  window: HomeWindow
  screen: HomeScreen
  power: Listens
  clock: HomeClock
  places: boolean
  record?: HomeRecord
}

export interface WindowHome {
  settled(): Promise<void>
  awayHome(): (Rect & { isMaximized: boolean }) | null
  dispose(): void
}

export const QUIET_MS = 1_500
export const CHANGE_CAP_MS = 10_000
export const ASK_QUIET_MS = 80
export const INPUT_WAIT_MS = 8_000

export function createWindowHome(_deps: WindowHomeDeps): WindowHome {
  return {
    settled: () => Promise.resolve(),
    awayHome: () => null,
    dispose: () => {},
  }
}
