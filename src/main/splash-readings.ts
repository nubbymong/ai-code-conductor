/**
 * The splash's readings (2.1.3-beta.42, WAIT42 PR 6, #825). Off by default; one environment variable (CCC_SPLASH_READINGS=1) turns them on.
 *
 * The design was measured on a strong card only. Before it ships it is read on integrated graphics: the page keeps a histogram of its frame
 * times and, where the card has it, the GPU time of a frame (EXT_disjoint_timer_query_webgl2), and says them on its console behind the
 * `readings` query flag; main logs what the page says, the processes' load twice a second, the time to the splash's first frame and the
 * time to the app window's show. Budget: 2 ms of GPU a frame, and no app window shown later than in 2.1.3-beta.41 by more than 100 ms; over
 * budget the particle count goes down and nothing else. CI has no graphics card: these numbers are taken by hand on a real PC.
 *
 * Nothing here reaches the page: it reads what the page prints and what the system says of its own processes.
 */
import { app, type BrowserWindow } from 'electron'
import { logInfo } from './debug-logger'

const TAG = '[splash-readings]'
const SAMPLE_MS = 500

/** True when the readings were asked for. */
export function readingsWanted(): boolean {
  return process.env.CCC_SPLASH_READINGS === '1'
}

export interface SplashReadings {
  /** The splash drew its first frame. */
  firstFrame(): void
  /** The app window was shown. */
  appShown(): void
  stop(): void
}

/** A console message, in either of the shapes Electron has given it (one event object, or the older arguments). */
function messageOf(args: unknown[]): string {
  const first = args[0]
  if (typeof first === 'object' && first !== null && 'message' in first) return String((first as { message: unknown }).message)
  return typeof args[2] === 'string' ? args[2] : ''
}

export function startSplashReadings(win: BrowserWindow, createdAt: number): SplashReadings {
  const since = (): number => Date.now() - createdAt
  logInfo(`${TAG} started`)
  win.webContents.on('console-message', (...args: unknown[]) => {
    const text = messageOf(args)
    if (text.startsWith(TAG)) logInfo(text)
  })
  const timer = setInterval(() => {
    try {
      const rows = app.getAppMetrics().map((m) => `${m.type}:${m.pid} cpu ${m.cpu.percentCPUUsage.toFixed(1)}% ws ${Math.round(m.memory.workingSetSize / 1024)} MB`)
      logInfo(`${TAG} +${since()} ms ${rows.join('; ')}`)
    } catch { /* a reading is never worth a failed start */ }
  }, SAMPLE_MS)
  return {
    firstFrame: () => logInfo(`${TAG} splash first frame at +${since()} ms`),
    appShown: () => logInfo(`${TAG} app window shown at +${since()} ms`),
    stop: () => clearInterval(timer),
  }
}
