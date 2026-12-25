// 2.1.3-beta.43 (#849): what happened since the last reading of the minute line
// (log-minute.ts): a count for each kind, so a step in the figures can be read
// beside what was done. A closed list of kinds; a detail is a number or a word
// of a closed list, never a text of anybody's. Each kind is marked where it is
// known (the doors below); compaction, an account switch, a sign-in or
// sign-out, a change of displays and the lock also write a line of their own.
//
// Imports nothing of Electron: index.ts hands in the events and the lists.

import type { HookEvent } from '../shared/hook-types'
import { APP_PAGES } from '../shared/log-marks'
import { logError, logInfo, logWarn } from './debug-logger'
import { startedOnOtherAccount } from './log-facts'

/** The kinds. A kind with a `count` is written with how often; the others by what they say, once. */
export type MarkKind =
  | 'paste' | 'canvas' | 'canvas closed' | 'canvas review' | 'canvas approved' | 'canvas rejected' | 'page'
  | 'compaction' | 'account switch' | 'sign-in' | 'sign-out'
  | 'display' | 'locked' | 'unlocked' | 'window hidden' | 'window shown'

const COUNTED: ReadonlySet<MarkKind> = new Set<MarkKind>(['paste', 'canvas', 'canvas closed', 'canvas review', 'canvas approved', 'canvas rejected', 'compaction', 'account switch', 'sign-in', 'sign-out'])

/** The kinds whose detail is added up and said after the count, as one of them and as several. */
const AMOUNTS: Partial<Record<MarkKind, readonly [string, string]>> = { paste: ['KB', 'KB'], 'canvas review': ['note', 'notes'] }

/** What happened since the last take, in the order it first happened. */
const marks = new Map<string, { kind: MarkKind; times: number; amount: number }>()

/** One more of `kind`. `detail`: a paste's size in KB, a review's number of notes, a page's id, the word a change of
 *  displays is said with. */
export function mark(kind: MarkKind, detail?: number | string): void {
  const key = (kind === 'page' || kind === 'display') && detail !== undefined ? `${kind} ${detail}` : kind
  let of = marks.get(key)
  if (!of) marks.set(key, of = { kind, times: 0, amount: 0 })
  of.times++
  if (AMOUNTS[kind] && typeof detail === 'number' && Number.isFinite(detail) && detail > 0) of.amount += Math.round(detail)
}

/** What happened since the last take, each in the words of the line, and the count starts again. */
export function takeMarks(): string[] {
  const out = [...marks].map(([key, of]) => {
    const unit = AMOUNTS[of.kind]
    if (COUNTED.has(of.kind)) return `${key} ${of.times}${unit && of.amount > 0 ? ` (${of.amount} ${unit[of.amount === 1 ? 0 : 1]})` : ''}`
    return of.times > 1 ? `${key} x${of.times}` : key
  })
  marks.clear()
  return out
}

// ── The window ──────────────────────────────────────────────────────────────

export type WindowState = 'front' | 'behind' | 'hidden'

/** The window's state from its own three answers: hidden when it is not visible or is minimised (or cannot be
 *  asked), else in front or behind by its focus. */
export function windowStateOf(win: { isVisible(): boolean; isMinimized(): boolean; isFocused(): boolean }): WindowState {
  try {
    if (!win.isVisible() || win.isMinimized()) return 'hidden'
    return win.isFocused() ? 'front' : 'behind'
  } catch { return 'hidden' }
}

let windowState: WindowState | null = null

/** The window is now in `state` (index.ts, from the window's own events). Going out of sight and back are marks. */
export function noteWindowState(state: WindowState): void {
  if (state === windowState) return
  if (windowState !== null) {
    if (state === 'hidden') mark('window hidden')
    else if (windowState === 'hidden') mark('window shown')
  }
  windowState = state
}

export function windowStateNow(): WindowState {
  return windowState ?? 'hidden'
}

// ── The doors ───────────────────────────────────────────────────────────────

/** Compaction: SessionStart that says its source is a compaction, from any assistant, here or on another machine.
 *  Returns the unsubscribe. */
export function watchHookMarks(subscribe: (consumer: (e: HookEvent) => void) => () => void): () => void {
  return subscribe((e) => {
    if (e.event !== 'SessionStart' || (e.payload as { source?: unknown } | undefined)?.source !== 'compact') return
    mark('compaction')
    logInfo(`[hooks] ${e.sessionId}: the conversation was compacted`)
  })
}

/** pty:spawn started the tab: an account switch is a start on another account than its last one (log-facts.ts). */
export function noteTabStarted(tab: unknown): void {
  if (typeof tab !== 'string' || !startedOnOtherAccount(tab)) return
  mark('account switch')
  logInfo(`[accounts] ${tab}: a start on another account`)
}

/** Who is signed in, as the last list that was read said; null until one was. */
let signedIn: Set<string> | null = null

/** The accounts as they are now: a sign-in and a sign-out each once. A state that says neither (a check under way)
 *  changes nothing. */
export function noteSignedIn(accounts: ReadonlyArray<{ id: string; lastKnownAuthState: string }>): void {
  if (signedIn === null) {
    // The first list is where the comparison starts.
    signedIn = new Set(accounts.filter((a) => a.lastKnownAuthState === 'signed-in').map((a) => a.id))
    return
  }
  const here = new Set<string>()
  const now = signedIn
  const signedOut = (id: string): void => {
    now.delete(id)
    mark('sign-out')
    logInfo(`[accounts] ${id}: signed out`)
  }
  for (const a of accounts) {
    here.add(a.id)
    if (a.lastKnownAuthState === 'signed-in' && !now.has(a.id)) {
      now.add(a.id)
      mark('sign-in')
      logInfo(`[accounts] ${a.id}: signed in`)
    } else if ((a.lastKnownAuthState === 'signed-out' || a.lastKnownAuthState === 'expired') && now.has(a.id)) signedOut(a.id)
  }
  for (const id of [...now]) if (!here.has(id)) signedOut(id)
}

/** Hear every change of the accounts (the accounts service's own listeners). A list that could not be read (the
 *  registry in recovery or unavailable) is none: what the last one said stands. */
export function watchSignIns(service: { subscribe(listener: () => void): unknown; snapshot(): { registry: { mode: string }; accounts: ReadonlyArray<{ id: string; lastKnownAuthState: string }> } }): void {
  const compare = (): void => {
    try {
      const now = service.snapshot()
      if (now.registry.mode === 'ready') noteSignedIn(now.accounts)
    } catch { /* never stops the accounts */ }
  }
  service.subscribe(compare)
  compare()
}

/** A screen as far as a mark says it: its size and its scale. */
export interface MarkDisplay { size: { width: number; height: number }; scaleFactor: number }
/** Displays are marked once this long went by with no display event. */
const DISPLAY_QUIET_MS = 1_500
let readDisplays: (() => readonly MarkDisplay[]) | null = null
/** The displays of the last mark: their sizes, sorted. */
let seenDisplays: string[] | null = null
let displayTimer: ReturnType<typeof setTimeout> | null = null

function displaySizes(): string[] | null {
  try {
    return readDisplays ? readDisplays().map((d) => `${d.size.width}x${d.size.height}@${d.scaleFactor}`).sort() : null
  } catch { return null }
}

export function watchDisplays(read: () => readonly MarkDisplay[]): void {
  readDisplays = read
  seenDisplays = displaySizes()
}

/** A display came, went or changed (window-home.ts hands each event on): looked at after a quiet. */
export function noteDisplayEvent(): void {
  if (displayTimer) clearTimeout(displayTimer)
  displayTimer = setTimeout(() => {
    displayTimer = null
    const now = displaySizes()
    if (!now) return
    const was = seenDisplays
    seenDisplays = now
    if (!was || was.join() === now.join()) return
    const what = was.length !== now.length ? `${was.length} to ${now.length}` : `${now.length}, other sizes`
    mark('display', what)
    logInfo(`[window] display ${what}`)
  }, DISPLAY_QUIET_MS)
  displayTimer.unref?.()
}

/** The computer locked and unlocked (Windows and macOS tell; Linux does not). */
export function watchLock(power: { on(event: 'lock-screen' | 'unlock-screen', listener: () => void): unknown }): void {
  power.on('lock-screen', () => { mark('locked'); logInfo('[main] the computer was locked') })
  power.on('unlock-screen', () => { mark('unlocked'); logInfo('[main] the computer was unlocked') })
}

// ── A start that started nothing ────────────────────────────────────────────

/** Why a start that threw started nothing, in the app's own words. */
export type StartFailure =
  | 'invalid parameters' | 'its connection does not match a saved config' | 'refused for a session on another machine'
  | 'its assistant is not in this version'
  | `its account was refused (${string})` | 'a step before the start failed' | 'the start failed'

/** An error's code as a line may carry it. Never its message, which may hold a path or a text of the user. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{1,39}$/

/** What a line may say of an error: its code, or its kind (its class name), and never its message. */
export function errorKind(err: unknown): string {
  const { code, name } = (err ?? {}) as { code?: unknown; name?: unknown }
  if (typeof code === 'string' && ERROR_CODE.test(code)) return code
  return typeof name === 'string' && /^[A-Za-z]{1,40}$/.test(name) ? name : 'unknown'
}

/** pty:spawn answered that it started nothing: its one line, with the refusal's code. */
export function noteStartRefused(tab: string, code: string): void {
  logWarn(`[spawn] ${tab}: the session did not start: refused (${code})`)
}

/** pty:spawn threw: its one line, with where it failed and the error's code. A start that waited past pty:spawn's
 *  answer says its own failure (pty-manager.ts), and no line is written here for it. */
export function noteStartFailed(tab: string, why: StartFailure, err: unknown): void {
  const code = (err as { code?: unknown } | null | undefined)?.code
  logError(`[spawn] ${tab}: the session did not start: ${why}${typeof code === 'string' && ERROR_CODE.test(code) ? ` (${code})` : ''}`)
}

// ── What only the window knows (log:mark) ───────────────────────────────────

const PAGES: ReadonlySet<string> = new Set(APP_PAGES)
const PASTE_KB_MAX = 1_000_000
/** The most marks a second the window is heard. */
const WINDOW_PER_SECOND = 20
let secondFrom = 0
let inSecond = 0

/** A mark the app's own window sent (ipc/debug-handlers.ts checks the sender): a kind of the closed list with a
 *  number or a page's id, at most 20 a second. Anything else is dropped without a word. */
export function noteWindowMark(kind: unknown, detail: unknown): void {
  const at = Date.now()
  if (at - secondFrom >= 1_000 || at < secondFrom) { secondFrom = at; inSecond = 0 }
  if (++inSecond > WINDOW_PER_SECOND) return
  if (kind === 'paste' && typeof detail === 'number' && Number.isInteger(detail) && detail >= 0 && detail <= PASTE_KB_MAX) mark('paste', detail)
  else if ((kind === 'canvas' || kind === 'canvas closed') && detail === 1) mark(kind)
  else if (kind === 'page' && typeof detail === 'string' && PAGES.has(detail)) mark('page', detail)
}

/** Test seam. */
export function _resetLogMarksForTest(): void {
  marks.clear()
  windowState = null
  signedIn = null
  readDisplays = null
  seenDisplays = null
  if (displayTimer) clearTimeout(displayTimer)
  displayTimer = null
  secondFrom = 0
  inSecond = 0
}
