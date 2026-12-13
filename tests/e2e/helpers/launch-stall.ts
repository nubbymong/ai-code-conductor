/**
 * A launch step that does not answer, named and read (2.1.3-beta.37, lane
 * STALLDIAG). Step 1 of the lane: the API its unit test pins, red first.
 * pressOrRead and bounded still do what launchIsolatedApp does today (wait
 * for the press however long it takes, a failed one let go); the rest is not
 * built yet.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-launch-stall.test.ts).
 */

/** The step a press that does not answer is recorded as (the launch probe's step). */
export const STALL_STEP = 'escape unanswered'
/** How long one press may take before the start is read and named. */
export const PRESS_ANSWER_MS = 10_000
/** The most any one reading, or keeping them, may take. */
export const READING_LIMIT_MS = 5_000

export interface StallLimits { pressMs: number; readingMs: number }
export const STALL_LIMITS: StallLimits = { pressMs: PRESS_ANSWER_MS, readingMs: READING_LIMIT_MS }

/** A bounded call's outcome, with the time it took. */
export type Reading<T> =
  | { outcome: 'answered'; ms: number; value: T }
  | { outcome: 'threw'; ms: number; error: string }
  | { outcome: 'no answer'; ms: number }

/** One of the app's processes: main, or one under it. */
export interface AppProcess {
  pid: number
  ppid: number
  kind: string
  state: string | null
  threads?: string
  args: string
}

/** What a start whose press did not answer is read as. */
export interface StallReadings {
  step: string
  press: string
  pressLimitMs: number
  readingLimitMs: number
  at: string
  main: Reading<unknown>
  renderer: Reading<unknown>
  processes: Reading<AppProcess[]>
  appLog: Reading<string[] | null>
}

/** Every call pressOrRead makes, given to it. */
export interface StallCalls {
  press: () => Promise<unknown>
  main: () => Promise<unknown>
  renderer: () => Promise<unknown>
  processes: () => Promise<AppProcess[]>
  appLog: () => Promise<string[] | null>
  keep: (readings: StallReadings) => Promise<string> | string
  step?: (name: string) => void
}

/** A start whose press did not answer: the step, a one-line summary of the readings, the readings and the file they are kept in. */
export class LaunchStallError extends Error {
  readonly step: string
  readonly summary: string
  readonly readings: StallReadings
  readonly file: string | null
  constructor(readings: StallReadings, summary: string, file: string | null) {
    super(`launch step "${readings.step}" (${readings.press}: no answer in ${readings.pressLimitMs} ms): ${summary}`)
    this.name = 'LaunchStallError'
    this.step = readings.step
    this.summary = summary
    this.readings = readings
    this.file = file
  }
}

const NOT_YET = 'launch-stall: not built yet (lane STALLDIAG, step 2)'

/** Step 1: today's way, with no limit. */
export async function bounded<T>(call: () => Promise<T> | T, _limitMs: number): Promise<Reading<T>> {
  try {
    return { outcome: 'answered', ms: 0, value: await call() }
  } catch (err) {
    return { outcome: 'threw', ms: 0, error: String(err) }
  }
}

/** Step 1: today's way: the press waited for however long it takes, a failed one let go. */
export async function pressOrRead(calls: StallCalls, _press: string, _limits: StallLimits = STALL_LIMITS): Promise<void> {
  await Promise.resolve().then(calls.press).catch(() => {})
}

export function processKind(_args: string, _pid: number, _mainPid: number): string { throw new Error(NOT_YET) }
export function processTree<T extends { pid: number; ppid: number }>(_rows: T[], _rootPid: number): T[] { throw new Error(NOT_YET) }
export type ProcessRow = { pid: number; ppid: number; args: string; stat?: string; responding?: boolean | null; threads?: string | null }
export function parseWindowsRows(_json: string): ProcessRow[] { throw new Error(NOT_YET) }
export function parsePosixRows(_text: string): ProcessRow[] { throw new Error(NOT_YET) }
export function appProcessRows(_rows: ProcessRow[], _mainPid: number, _scrub: (s: string) => string): AppProcess[] { throw new Error(NOT_YET) }
export function logTail(_text: string, _cut: boolean, _max: number, _scrub: (s: string) => string): string[] { throw new Error(NOT_YET) }
