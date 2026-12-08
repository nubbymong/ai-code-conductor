/**
 * 2.1.3-beta.32 (lane L15; planning #566; the approved "Notices and dialogs"
 * mockup v1, its re-attaching): each terminal's link to its session while
 * it is not live, by its pty id (a tab's, or its partner's). `attaching`: a
 * start that attaches to a kept session (a tab the session helper keeps,
 * restored after an app update or a quit, reconnecting, or starting again
 * after its machine's helper update: TerminalView, utils/helperUpdate.ts)
 * holds its screen back, with nothing said, until its first output, when
 * the screen fades back in (no pulse). `restarting`: the app restarts it
 * itself (a terminal the session helper lost, started again: TerminalView),
 * and the screen is held back further. `off`: its helper update failed,
 * and only its notice says so. Absent: live.
 *
 * Not drawn here, for want of the files (lane L15's open point, for the lane
 * that owns them): the mockup's ring lamps on the tab, its header and its
 * card, the card pill's grey dots, and the one Restart button that reads
 * Restarting. Each reads `links[ptyId]` of this store.
 */
import type { CSSProperties } from 'react'
import { create } from 'zustand'

export type TabLinkState = 'attaching' | 'restarting' | 'off'

interface TabLinkStore {
  links: Record<string, TabLinkState>
  set: (tabId: string, state: TabLinkState | null) => void
}

export const useTabLinkStore = create<TabLinkStore>((set) => ({
  links: {},
  set: (tabId, state) => set((s) => {
    if ((s.links[tabId] ?? null) === state) return s
    const links = { ...s.links }
    if (state) links[tabId] = state
    else delete links[tabId]
    return { links }
  }),
}))

/** The link a terminal's start leaves (TerminalView, at its spawn): one
 *  already attaching (a helper update's restart) or restarting (the app's
 *  own Restart) stays so until the first output; else a start that attaches
 *  to a kept session (`reattaches`) is attaching; any other start, or an
 *  `off` one started again, is live at once. */
export function linkAtStart(prev: TabLinkState | undefined, reattaches: boolean): TabLinkState | null {
  if (prev === 'attaching' || prev === 'restarting') return prev
  return reattaches ? 'attaching' : null
}

/** The mockup's held-back screen: its pane at .34 and nearly grey while a
 *  tab re-attaches (or its link is off), .1 while it restarts; it fades back
 *  on attach. With reduced motion it changes at once. */
export const HELD_BACK = Object.freeze({
  attaching: { opacity: 0.34, saturate: 0.2 },
  off: { opacity: 0.34, saturate: 0.2 },
  restarting: { opacity: 0.1, saturate: 0.2 },
  fadeMs: 240,
} as const)

/** The style the terminal's pane takes for `state` (none: live). */
export function heldBackStyle(state: TabLinkState | undefined, reducedMotion: boolean): CSSProperties {
  const look = state ? HELD_BACK[state] : null
  return {
    opacity: look ? look.opacity : 1,
    filter: look ? `saturate(${look.saturate})` : 'none',
    transition: reducedMotion ? 'none' : `opacity ${HELD_BACK.fadeMs}ms ease, filter ${HELD_BACK.fadeMs}ms ease`,
  }
}
