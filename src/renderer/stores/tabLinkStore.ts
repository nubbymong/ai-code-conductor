/**
 * 2.1.3-beta.32 (lane L15; planning #566; the approved "Notices and dialogs"
 * mockup v1, its re-attaching): each tab's link to its session while it is
 * not live. `attaching`: it starts again on its own (a kept tab re-attaching
 * after a helper update) and its screen is held back, with nothing said,
 * until its first output, when the screen fades back in (no pulse).
 * `restarting`: a Restart runs, and the screen is held back further. `off`:
 * the link is lost and only its notice says so. Absent: live.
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
