/**
 * The steps of a close or an update, as the cover of the app's window says them (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * ONE closed union, one way: main tells the app's own window which step it is on, BEFORE the step's work starts, so a main
 * process that is then held still has the right word on screen (the light moves in the window's own process). The window
 * never answers and never asks; main never reads a step from any window.
 *
 *   saving            the window's own first word of a close or an update that saves (never sent by main: the save is the window's)
 *   sessions          a close: `total` sessions are to be closed, `closed` of them are, `kept` more were let go of and run on
 *   checking-release  an update asks GitHub again for the release
 *   downloading       the installer is being read: `done` bytes of `total`, or of an unknown total (no length from the server)
 *   checking-download the downloaded installer's digest is checked
 *   keeping           an update lets go of `kept` held sessions and ends the rest
 *   opening-setup     the installer is started; the last word there can be before the app ends
 *   splash-gone       the splash's window is destroyed, however it ended (2.1.3-beta.42, WAIT42 PR 6): what the window held back for it comes now
 *
 * Every number is a whole number inside a bound; a value that does not parse makes the whole step not parse, and the window
 * drops it (appStepFrom answers null). Main parses what it is about to send through the same function, so a step the window
 * would drop is not sent at all.
 */

/** The step names, once. */
export const APP_STEP_NAMES = [
  'saving',
  'sessions',
  'checking-release',
  'downloading',
  'checking-download',
  'keeping',
  'opening-setup',
  'splash-gone',
] as const

export type AppStepName = (typeof APP_STEP_NAMES)[number]

export type AppStep =
  | { step: 'saving' }
  | { step: 'sessions'; closed: number; kept: number; total: number }
  | { step: 'checking-release' }
  | { step: 'downloading'; done: number; total: number | null }
  | { step: 'checking-download' }
  | { step: 'keeping'; kept: number }
  | { step: 'opening-setup' }
  | { step: 'splash-gone' }

/** The most sessions a count may name. */
export const APP_STEP_MAX_SESSIONS = 10_000
/** The most bytes a download may name (a terabyte): an installer is a few hundred megabytes. */
export const APP_STEP_MAX_BYTES = 1_000_000_000_000

const isWhole = (v: unknown, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max

/** True for an object made by an object literal or by JSON, not an array, a class or a null prototype with a trick. */
function isPlain(raw: unknown): raw is Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false
  const proto = Object.getPrototypeOf(raw)
  return proto === Object.prototype || proto === null
}

/** The keys a step may have: exactly these, no more, no fewer. */
const KEYS: Record<AppStepName, readonly string[]> = {
  saving: ['step'],
  sessions: ['step', 'closed', 'kept', 'total'],
  'checking-release': ['step'],
  downloading: ['step', 'done', 'total'],
  'checking-download': ['step'],
  keeping: ['step', 'kept'],
  'opening-setup': ['step'],
  'splash-gone': ['step'],
}

/** What a quit says of the sessions it ends: `total` to close, `closed` of them closed so far, `kept` more let go of and running on. */
export interface SessionsProgress {
  total: number
  closed: number
  kept: number
}

/** The step a value is, or null when it is not one (a name not in the union, a key too many or too few, a number out of its bound). */
export function appStepFrom(raw: unknown): AppStep | null {
  if (!isPlain(raw)) return null
  const name = raw.step
  if (typeof name !== 'string' || !(APP_STEP_NAMES as readonly string[]).includes(name)) return null
  const keys = Object.keys(raw).sort().join(',')
  if (keys !== [...KEYS[name as AppStepName]].sort().join(',')) return null
  switch (name as AppStepName) {
    case 'saving':
    case 'checking-release':
    case 'checking-download':
    case 'opening-setup':
    case 'splash-gone':
      return { step: name as 'saving' }
    case 'sessions': {
      const { closed, kept, total } = raw
      if (!isWhole(total, APP_STEP_MAX_SESSIONS) || !isWhole(closed, APP_STEP_MAX_SESSIONS) || !isWhole(kept, APP_STEP_MAX_SESSIONS)) return null
      if (closed > total) return null
      return { step: 'sessions', closed, kept, total }
    }
    case 'downloading': {
      const { done } = raw
      const total = raw.total
      if (!isWhole(done, APP_STEP_MAX_BYTES)) return null
      if (total === null) return { step: 'downloading', done, total: null }
      if (!isWhole(total, APP_STEP_MAX_BYTES) || total < 1 || done > total) return null
      return { step: 'downloading', done, total }
    }
    case 'keeping': {
      const { kept } = raw
      if (!isWhole(kept, APP_STEP_MAX_SESSIONS)) return null
      return { step: 'keeping', kept }
    }
  }
}

/** The one word of what the cover's number counts for a download: megabytes, as the design reads "76 of 152 MB". */
export const APP_STEP_MB = 1_000_000
