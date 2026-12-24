/**
 * 2.1.3-beta.43 (held output): the one place the window says to main which terminals nobody sees, so main may join their
 * output (main/session-output.ts: at most four sends a second, every byte in order). The whole list goes each time, once
 * for the views of one change. A terminal not in it is on screen.
 *
 * "On screen" is the rule the terminal's own queue writes by (hiddenOutputQueue): its view is shown, or it is the active
 * session's own terminal under another pane, which the status strip and the command bar read.
 */
import { SCREEN_READ_LIVE_MS } from './hiddenOutputQueue'

const offScreen = new Set<string>()
/** Off-screen terminals whose screen is being read (a command gate): main sends them each piece at once meanwhile. */
const reading = new Map<string, ReturnType<typeof setTimeout>>()
let queued = false

function canSay(): boolean { return typeof window.electronAPI?.pty?.setOffScreen === 'function' }

function say(): void {
  if (canSay()) window.electronAPI.pty.setOffScreen([...offScreen].filter((id) => !reading.has(id)))
}

function sayAfterThisChange(): void {
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; say() })
}

export function sayTerminalOnScreen(sessionId: string, shown: boolean): void {
  if (shown) {
    if (offScreen.delete(sessionId)) sayAfterThisChange()
  } else if (!offScreen.has(sessionId)) {
    offScreen.add(sessionId)
    sayAfterThisChange()
  }
}

/** The view is gone. */
export function forgetTerminalOnScreen(sessionId: string): void { sayTerminalOnScreen(sessionId, true) }

/**
 * A screen read of a terminal is about to happen. For one nobody sees, main is asked at once to send what it holds and
 * each piece as it comes for SCREEN_READ_LIVE_MS. True the first time: what main held is not here yet, so the screen
 * read now does not show it.
 */
export function wakeTerminalOutput(sessionId: string): boolean {
  if (!offScreen.has(sessionId) || !canSay()) return false
  const before = reading.get(sessionId)
  if (before !== undefined) clearTimeout(before)
  reading.set(sessionId, setTimeout(() => { reading.delete(sessionId); sayAfterThisChange() }, SCREEN_READ_LIVE_MS))
  if (before !== undefined) return false
  say()
  return true
}
