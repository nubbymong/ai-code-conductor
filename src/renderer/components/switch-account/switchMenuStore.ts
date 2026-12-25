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

let seq = 0
/** The list on screen registers how it closes, so its own door closes it. */
export const shownList: { close: (() => void) | null } = { close: null }

/** A door was pressed: the list for `sessionId` opens at it. The same door
 *  pressed again closes it. */
export function openSwitchMenu(sessionId: string, from: SwitchDoor, anchor: Element | null, keys: boolean): void {
  const open = useSwitchMenuStore.getState().open
  if (open && open.sessionId === sessionId && open.from === from && from !== 'card' && shownList.close) { shownList.close(); return }
  useSwitchMenuStore.setState({ open: { sessionId, from, anchor, keys, seq: ++seq } })
}
