/**
 * 2.1.3-beta.34 (the approved "Restart session" mockup v2, canvas 838cdcb5,
 * its tab this computer's session helper holds): Reconnect beside the status
 * line's Restart on a tab on this computer that the session helper holds.
 *
 * Main says each such tab's link to its holder (shared/held-link.ts, channel
 * pty:heldLink): `up` while its terminal is attached, `off` once its
 * connection kept dropping and it waits, its holder kept, for the tab's
 * Reconnect, `none` once it is over. This keeps the last word of each tab's
 * terminal now (useHeldLinkStore), heard once for the app whether or not a
 * view of the tab listens (listenForHeldLinks, set up by the first terminal
 * view, before any held terminal exists).
 *
 * - `up`: the tab draws Reconnect, held back (the link is up: there is
 *   nothing to make again).
 * - `off`: the tab's link is off (stores/tabLinkStore.ts: its screen and its
 *   controls held back) and its toast says Disconnected, the mockup's reason
 *   on its hover, with Reconnect; Reconnect on the status line is live too,
 *   the one control that is.
 * - A press (either one): the link reads re-attaching, the toast goes, and
 *   main attaches the terminal again to the session its holder kept, from
 *   the last byte seen (pty:reconnectHeld). Nothing is ended and nothing
 *   starts. Its next word settles it: `up` (live again), or `off` (it failed:
 *   Disconnected again, Reconnect live). A holder gone by then is lost, and
 *   the tab starts again on its own (utils/heldTerminalLost.ts).
 *
 * A word from an earlier terminal of the tab (a lower `terminal`) never
 * overrides a later one's, so a tab started again is not left with its
 * earlier terminal's state.
 */
import { create } from 'zustand'
import { useSessionStore } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import { sessionRunStamp } from '../components/TabToast'
import type { HeldLinkWord, HeldReconnectAnswer } from '../../shared/held-link'

/** The hover of the tab's Disconnected: the mockup's reason, word for word. */
export const HELD_LINK_WHY = 'The session helper did not answer.'

/** The origin the Disconnected toast carries. */
export const HELD_LINK_ORIGIN = 'held-link'

/** A tab's held terminal now: its number, its link off, a Reconnect pressed
 *  and not yet answered by a word. */
export interface HeldTab {
  terminal: number
  off: boolean
  pressed: boolean
}

interface HeldLinkStore {
  tabs: Record<string, HeldTab>
}

export const useHeldLinkStore = create<HeldLinkStore>(() => ({ tabs: {} }))

export interface HeldLinkDeps {
  /** Main's door for the press (pty.reconnectHeld). */
  reconnect: (tabId: string) => Promise<HeldReconnectAnswer>
}

function appDeps(): HeldLinkDeps {
  return {
    reconnect: async (tabId) => {
      const api = window.electronAPI?.pty
      if (typeof api?.reconnectHeld !== 'function') return 'gone'
      return api.reconnectHeld(tabId)
    },
  }
}

function setTab(tabId: string, tab: HeldTab | null): void {
  useHeldLinkStore.setState((s) => {
    const tabs = { ...s.tabs }
    if (tab) tabs[tabId] = tab
    else delete tabs[tabId]
    return { tabs }
  })
}

/** The tab's link, as this set it, let go of: `off` it set for an off
 *  link, `attaching` it set for a press. Any other link (a Restart's
 *  restarting, a restore's attaching) is the giver's own. */
function settleLink(tabId: string, was: HeldTab): void {
  const link = useTabLinkStore.getState().links[tabId]
  if ((link === 'off' && was.off) || (link === 'attaching' && was.pressed)) useTabLinkStore.getState().set(tabId, null)
}

/** The tab's toast: Disconnected, the reason on its hover, with Reconnect. */
function raiseDisconnected(tabId: string, deps: HeldLinkDeps): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  usePasteHintStore.getState().notify(tabId, {
    text: TOAST_WORDS.disconnected,
    title: HELD_LINK_WHY,
    tone: 'error',
    icon: 'off',
    ms: null,
    origin: HELD_LINK_ORIGIN,
    // The tab's session run alone: a restart of its partner terminal leaves it Disconnected.
    run: sessionRunStamp(tab),
    action: { label: TOAST_WORDS.reconnect, run: () => { void reconnectHeldTab(tabId, deps) } },
  })
}

/** One word of main's on a tab's link. */
export function heldLinkWord(w: HeldLinkWord, deps: HeldLinkDeps = appDeps()): void {
  const was = useHeldLinkStore.getState().tabs[w.sessionId]
  // An earlier terminal of the tab: its word is not the tab's now.
  if (was && w.terminal < was.terminal) return
  if (w.link === 'none') {
    if (!was || was.terminal !== w.terminal) return
    setTab(w.sessionId, null)
    settleLink(w.sessionId, was)
    usePasteHintStore.getState().resolve(w.sessionId, HELD_LINK_ORIGIN)
    return
  }
  if (w.link === 'off') {
    setTab(w.sessionId, { terminal: w.terminal, off: true, pressed: false })
    useTabLinkStore.getState().set(w.sessionId, 'off')
    raiseDisconnected(w.sessionId, deps)
    return
  }
  setTab(w.sessionId, { terminal: w.terminal, off: false, pressed: false })
  if (was) settleLink(w.sessionId, was)
  usePasteHintStore.getState().resolve(w.sessionId, HELD_LINK_ORIGIN)
}

/**
 * Reconnect pressed on the tab `tabId` (its status line, or its Disconnected
 * toast): only while its link is off and no press waits for its answer.
 * Answers once main has answered.
 */
export async function reconnectHeldTab(tabId: string, deps: HeldLinkDeps = appDeps()): Promise<void> {
  const tab = useHeldLinkStore.getState().tabs[tabId]
  if (!tab?.off || tab.pressed) return
  setTab(tabId, { ...tab, pressed: true })
  usePasteHintStore.getState().resolve(tabId, HELD_LINK_ORIGIN)
  if (useTabLinkStore.getState().links[tabId] === 'off') useTabLinkStore.getState().set(tabId, 'attaching')
  let answer: HeldReconnectAnswer | null
  try { answer = await deps.reconnect(tabId) } catch { answer = null }
  const now = useHeldLinkStore.getState().tabs[tabId]
  // A word came meanwhile, and settled it.
  if (!now || now.terminal !== tab.terminal || !now.pressed) return
  // It attaches again: its next word settles it.
  if (answer === 'started') return
  // Its link was not off after all, or it is over or ending (its exit says
  // so, and its `none` follows): nothing more to press.
  if (answer === 'linked' || answer === 'gone') {
    setTab(tabId, { terminal: tab.terminal, off: false, pressed: false })
    settleLink(tabId, now)
    return
  }
  // No answer: off as it was, Reconnect live again.
  setTab(tabId, { terminal: tab.terminal, off: true, pressed: false })
  useTabLinkStore.getState().set(tabId, 'off')
  raiseDisconnected(tabId, deps)
}

/** Whether the tab is one this computer's session helper holds (its
 *  Reconnect is drawn), and whether that Reconnect takes a press now. */
export function heldReconnectOf(tab: HeldTab | undefined): { shown: boolean; live: boolean } {
  return { shown: !!tab, live: !!tab && tab.off && !tab.pressed }
}

let listening = false

/** Main's words on held links, heard once for the app (the first
 *  TerminalView sets it up, as it does the lost-terminal listener). */
export function listenForHeldLinks(api: { onHeldLink?: (cb: (w: HeldLinkWord) => void) => () => void } | undefined = window.electronAPI?.pty): void {
  if (listening || typeof api?.onHeldLink !== 'function') return
  listening = true
  api.onHeldLink((w) => heldLinkWord(w))
}

/** Tests: listen again, and forget every tab. */
export function _resetHeldLinksForTest(): void {
  listening = false
  useHeldLinkStore.setState({ tabs: {} })
}
