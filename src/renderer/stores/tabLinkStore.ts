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
 * or the user pressed the status line's Restart (markRestarting), and the
 * screen is held back further. `off`: its helper update failed, and only
 * its notice says so. Absent: live.
 *
 * Drawn by each surface from `links[<tab id>]` (2.1.3-beta.33, lane V1, from
 * the Fable review of the released beta.32): the lamp on the tab (TabBar,
 * styles.css .tab[data-link]) and in its header (SessionHeader,
 * headerLampStyle) is a ring, and the card's pill (sidebar/Badges.tsx
 * CardStatePill) is the grey dots, each fading up to the solid lamp on
 * attach; the status line's Restart (components/RestartWord.tsx) reads
 * Restarting while the tab restarts.
 */
import type { CSSProperties } from 'react'
import { create } from 'zustand'
import { LINK_WORDS } from '../lib/tab-toast-words'

export type TabLinkState = 'attaching' | 'restarting' | 'off'

/** How long after a Restarting tab's start came back, output that arrived
 *  before it (which may be the ended run's last bytes: TerminalView) settles
 *  the link by itself when no other output follows. */
export const EARLY_OUTPUT_GRACE_MS = 1500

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

/** What a reader hears of a tab whose link is `state`: its lamp's label,
 *  and its card pill's after where the tab runs. */
export function linkSay(state: TabLinkState): string {
  return LINK_WORDS[state]
}

/** The header's lamp (SessionHeader): its own colour, solid while the tab is
 *  live, and a ring of it while it is not (re-attaching, restarting, or its
 *  link off), the one fading to the other with no pulse; with reduced
 *  motion it changes at once. */
export function headerLampStyle(state: TabLinkState | undefined, colour: string, reducedMotion: boolean): CSSProperties {
  return {
    backgroundColor: state ? 'transparent' : colour,
    boxShadow: `inset 0 0 0 2px ${state ? `color-mix(in srgb, ${colour} 64%, transparent)` : 'transparent'}`,
    transition: reducedMotion ? 'none' : `background-color ${HELD_BACK.fadeMs}ms ease, box-shadow ${HELD_BACK.fadeMs}ms ease`,
  }
}

/** The header's line in the tab's colour, held back with its lamp while the
 *  tab is not live (the mockup's .26), back on attach. */
export function headerLineStyle(state: TabLinkState | undefined, reducedMotion: boolean): CSSProperties {
  return {
    opacity: state ? 0.26 : 1,
    transition: reducedMotion ? 'none' : `opacity ${HELD_BACK.fadeMs}ms ease`,
  }
}

/** The user pressed the status line's Restart and the tab restarts: its
 *  link reads restarting until the new start's first output (TerminalView;
 *  linkAtStart keeps it through the start), or until that start ends with
 *  nothing started. */
export function markRestarting(tabId: string): void {
  useTabLinkStore.getState().set(tabId, 'restarting')
}
