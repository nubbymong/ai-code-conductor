/**
 * What the app's window holds back while the splash is up (2.1.3-beta.42, WAIT42 PR 6, #825).
 *
 * Main puts splash=1 in the window's load address when a splash window exists as the page loads, and says the step splash-gone (the preload keeps it
 * as a latch: window.electronAPI.splash) when the splash's window is destroyed, however it ended. Until then the window draws only its ground and
 * its buttons, the app, or the Restoring cover: nothing that waits for the user (no waiting block, no set-up screen, no page, no prompt, no Resume
 * window), so nothing is read, answered or focused behind a window the user cannot see into. Each comes at the word and takes the focus then.
 * A terminal is held the same way (focusUnlessSplash): the app window is shown under the splash without the keyboard, but where a system gives it the
 * keyboard all the same (a window saved maximised, X11, Wayland), no terminal takes the focus on its own until the word, and the front tab takes it then
 * (unless the user is typing in an input by then).
 *
 * A start with no splash has no splash=1 in its address: nothing here holds anything, and no word is waited for. The address is one flag compared with
 * "1"; the page never reads anything else of what main puts there.
 */
import { useEffect, useState } from 'react'
import { launchDialogsSuppressed, type BootGate } from '../utils/bootGates'

/**
 * The window's own backstop for the word. Main's splash ends itself by 15 s whatever happens and says splash-gone then; if that word is lost all the
 * same (a page that was reloaded, a send that failed), nothing held back stays held for good.
 */
export const SPLASH_HOLD_MAX_MS = 20_000

/** When this page's script began: the one clock of the backstop, for the guard (splashStillUp) and for every hook (useSplashUp) alike. */
const loadedAt = Date.now()

/** True when the address says a splash was up as this page loaded: splash=1 exactly (not 11, not 0, not empty, not another name). */
export function toldOfSplash(search: string): boolean {
  try {
    return new URLSearchParams(search).get('splash') === '1'
  } catch {
    return false
  }
}

interface SplashDoor {
  gone: () => unknown
  onGone: (cb: () => void) => () => void
}

/** The preload's door to the splash's end, or null where the page has none (a page outside the app, a test's partial stand-in). */
function splashDoor(): SplashDoor | null {
  const door = (window as unknown as { electronAPI?: { splash?: Partial<SplashDoor> } }).electronAPI?.splash
  return door && typeof door.gone === 'function' && typeof door.onGone === 'function' ? (door as SplashDoor) : null
}

/**
 * Whether the splash is up now, read where nothing is drawn (a frame callback, an event handler): told of it by the address, not gone by the word,
 * and not past the window's own backstop. The same answer useSplashUp gives, for code that cannot wait for a render.
 */
export function splashStillUp(): boolean {
  if (!toldOfSplash(window.location.search)) return false
  if (Date.now() - loadedAt >= SPLASH_HOLD_MAX_MS) return false
  const door = splashDoor()
  // Strictly false: anything else (a stand-in that answers with a promise, a latch already set) is not a splash that is still up.
  return door !== null && door.gone() === false
}

/**
 * The one guard for a terminal that takes the focus on its own (its attach, its tab becoming the active one, the window taking the keyboard): nothing is
 * focused while the splash is up. A focus it skips is not lost: the front tab takes it at the word (useActiveTabEffect).
 * What follows the user's own act is not asked of this: a click on the terminal, and a command chip's hand-off (every sender is a press or a menu choice,
 * and the command is already written into the session, so a keyboard left on the chip would send it again at the next Enter).
 */
export function focusUnlessSplash(term: { focus: () => void } | null | undefined): void {
  if (term && !splashStillUp()) term.focus()
}

/**
 * True while the splash is up, from the first render: told of it by the address, and not yet gone. False at once for a page told of none, for a
 * page with no door to main, and for one whose preload already holds the word. Goes false at the word, or after the window's own backstop.
 */
export function useSplashUp(): boolean {
  const [up, setUp] = useState<boolean>(splashStillUp)
  useEffect(() => {
    if (!up) return
    const door = splashDoor()
    if (door === null) { setUp(false); return }
    const off = door.onGone(() => setUp(false))
    // The same clock as splashStillUp (20 s from the page's load, not from this mount), so a hook that mounts late lets go with the guard.
    const timer = setTimeout(() => setUp(false), Math.max(0, SPLASH_HOLD_MAX_MS - (Date.now() - loadedAt)))
    return () => { off(); clearTimeout(timer) }
  }, [up])
  return up
}

/** The turn of the boot chain that is DRAWN: none while the splash is up, so no page, prompt or Resume window is shown (or takes the focus) behind it. One
 *  turn is the exception (2.1.3-beta.42, #825): the restoring turn's cover is drawn under the splash, which hands over to it (it takes no focus and has no
 *  button), and the run behind it starts when the window is ready. */
export function shownGate(gate: BootGate | null, splashUp: boolean): BootGate | null {
  return splashUp && gate !== 'restoring' ? null : gate
}

/** Whether the launch dialogs wait: behind a splash as behind a gate (the Resume offer still lets them through, as before). */
export function launchDialogsHeld(turnGate: BootGate | null, splashUp: boolean): boolean {
  return splashUp || launchDialogsSuppressed(turnGate)
}
