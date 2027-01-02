// The one Switch account list of the window (2.1.3-beta.44, the approved
// drawing "Switch account" v4): which session it is for and what opened it.
// Every door opens it here; SwitchMenu.tsx draws it.
import { create } from 'zustand'

/** The five doors: the status line's account, the header's, a session card's
 *  menu, and the two notices (which open it for their tab). */
export type SwitchDoor = 'strip' | 'head' | 'card' | 'notice'

export interface SwitchOpening {
  sessionId: string
  from: SwitchDoor
  /** What was pressed (a card: the card); null: found by the tab's door. */
  anchor: Element | null
  /** Opened by a key: the first account that can be chosen takes the focus. */
  keys: boolean
  seq: number
}

interface SwitchMenuStore {
  open: SwitchOpening | null
  close: () => void
}

export const useSwitchMenuStore = create<SwitchMenuStore>((set) => ({
  open: null,
  close: () => set({ open: null }),
}))

/** A press is ignored this long after what is under the pointer changed, so
 *  the second half of a double press takes nothing. */
export const HUSH_MS = 400

let quietUntil = 0
/** The drawing's hush: no press anywhere for a moment, as a list opens under a
 *  door or goes from under a press. */
export function hushPresses(): void {
  quietUntil = Date.now() + HUSH_MS
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) window.addEventListener(type, swallow, true)
}
/** For tests: the hush is module state, and one test is not the next. */
export function endHush(): void {
  quietUntil = 0
}
function swallow(e: Event): void {
  const left = quietUntil - Date.now()
  // (A clock set back never keeps presses out for longer than the hush.)
  if (left <= 0 || left > HUSH_MS) return
  e.preventDefault()
  e.stopPropagation()
}

let seq = 0
/** The list on screen registers how it closes, so its own door closes it. */
export const shownList: { close: (() => void) | null } = { close: null }

/** A door was pressed: the list for `sessionId` opens at it. The same door
 *  pressed again closes it. */
export function openSwitchMenu(sessionId: string, from: SwitchDoor, anchor: Element | null, keys: boolean): void {
  // A door was pressed (a notice's list opens by itself).
  if (from !== 'notice') hushPresses()
  const open = useSwitchMenuStore.getState().open
  if (open && open.sessionId === sessionId && open.from === from && from !== 'card' && shownList.close) { shownList.close(); return }
  useSwitchMenuStore.setState({ open: { sessionId, from, anchor, keys, seq: ++seq } })
}
