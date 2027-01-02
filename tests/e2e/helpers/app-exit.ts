/**
 * The app's own process ending under a test (2.1.3-beta.40, lane SNAPD740).
 *
 * The Snap spec's D7 lost the app twice to an exit of its own (code
 * 3221226356, 0xC0000374, STATUS_HEAP_CORRUPTION). Its finally then called
 * app.evaluate on the app that was gone, and Playwright reported that call's
 * "Target page, context or browser has been closed": the first error, and the
 * exit code, were lost. A test's set-back that needs the app runs only while
 * the app's process runs; when the test failed and the process has ended, its
 * error carries the exit code.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-app-exit.test.ts).
 */

/** The parts of the app's ChildProcess (ElectronApplication.process()) read here. */
export interface AppProcess {
  readonly exitCode: number | null
  readonly signalCode: NodeJS.Signals | string | null
  once(event: 'exit', listener: () => void): unknown
  removeListener(event: 'exit', listener: () => void): unknown
}

/** How the app's process ended. */
export interface AppExit { code: number | null; signal: string | null }

/** The Windows status codes a crash of the app has been seen to end with, by name. */
const STATUS_NAMES: Record<number, string> = {
  0xc0000005: 'STATUS_ACCESS_VIOLATION',
  0xc0000374: 'STATUS_HEAP_CORRUPTION',
  0xc0000409: 'STATUS_STACK_BUFFER_OVERRUN',
  0xc00000fd: 'STATUS_STACK_OVERFLOW',
  0x80000003: 'STATUS_BREAKPOINT',
}

/** How the process ended, or null while Node has not seen it exit. */
export function appExit(p: AppProcess | undefined): AppExit | null {
  if (!p) return null
  if (p.exitCode === null && p.signalCode === null) return null
  return { code: p.exitCode, signal: p.signalCode === null ? null : String(p.signalCode) }
}

/**
 * Whether the process has ended, waiting up to `waitMs` for Node to see its
 * exit: a call that failed because the app went away can fail before the
 * exit is seen. Returns how it ended, or null if it still runs.
 */
export function appExitWithin(p: AppProcess | undefined, waitMs: number): Promise<AppExit | null> {
  const now = appExit(p)
  if (now || !p || waitMs <= 0) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      p.removeListener('exit', done)
      resolve(appExit(p))
    }
    const timer = setTimeout(done, waitMs)
    p.once('exit', done)
  })
}

/** An exit in words: `code 3221226356 (0xC0000374, STATUS_HEAP_CORRUPTION), signal none`. */
export function exitWords(e: AppExit): string {
  let code = 'none'
  if (e.code !== null) {
    const unsigned = e.code >>> 0
    const name = STATUS_NAMES[unsigned]
    code = unsigned >= 0x80000000
      ? `${e.code} (0x${unsigned.toString(16).toUpperCase().padStart(8, '0')}${name ? `, ${name}` : ''})`
      : String(e.code)
  }
  return `code ${code}, signal ${e.signal ?? 'none'}`
}

/** `err` with the app's exit added to its message, the same object (its stack kept). */
export function withAppExit(err: unknown, e: AppExit): Error {
  const words = `the app's own process had exited (${exitWords(e)})`
  if (err instanceof Error) {
    if (!err.message.includes(words)) err.message = `${err.message}\n${words}`
    return err
  }
  return new Error(`${String(err)}\n${words}`)
}

/** How long a failed body waits for Node to see the app's exit, at most. */
export const EXIT_SEEN_MS = 2_000

/**
 * Run `body`, then `setBack` (a call that needs the app) unless the app's
 * process has ended. A body that failed throws its own error, with the exit
 * code when the app has ended, never the set-back's: when the app runs the
 * set-back's own failure is dropped behind it. After a body that passed, an
 * app that has ended is said with its exit code, and the set-back's failure
 * is thrown, as a finally would.
 */
export async function setBackWhileRunning<T>(p: AppProcess | undefined, body: () => Promise<T>, setBack: () => Promise<unknown>): Promise<T> {
  let result: T
  try {
    result = await body()
  } catch (err) {
    const ended = await appExitWithin(p, EXIT_SEEN_MS)
    if (ended) throw withAppExit(err, ended)
    await setBack().catch(() => undefined)
    throw err
  }
  const ended = appExit(p)
  if (ended) throw withAppExit(new Error('the test\'s body passed, and then the app\'s own process had ended before its set-back'), ended)
  await setBack()
  return result
}
