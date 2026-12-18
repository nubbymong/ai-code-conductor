/**
 * 2.1.3-beta.40 (issue 805; the approved "Notices and dialogs" mockup v1 and
 * "Restart session" mockup v2): a tab on another machine that the machine's
 * session helper keeps, whose re-attach gave up, is Disconnected, as a tab
 * this computer's helper holds is (utils/heldLink.ts).
 *
 * Main says each tab's own terminal's retry on pty:linkRetry
 * (shared/link-retry.ts): `gaveup` once every try to attach it again failed,
 * and nothing tries on its own. The terminal then exits (-1), and until now
 * that was all the tab said: a grey exit line, no toast, and a Restart that
 * main refuses (the exit let go of the tab's transport). Reconnect, the
 * re-attach, was drawn beside it as the same grey pill. Now, for a tab kept
 * on its machine (the one that draws Reconnect: utils/sessionLaunch.ts
 * isHelperTab, remoteVia `helper`, not `remoteNotKept`):
 *
 * - `gaveup`: the tab's link reads off (its screen and its controls held
 *   back, stores/tabLinkStore.ts) and its toast says Disconnected, the
 *   reason on its hover, with Reconnect. Reconnect on the status line is
 *   live too, the one control that is (components/RemoteRestartControl.tsx).
 *   The terminal's exit of the loss writes no line of its own
 *   (keptLinkEndsExit): main's own line says what happened and names
 *   Reconnect.
 * - `back` or `retrying`: it is not off any more. The toast goes, and so
 *   does the link, but only if this set it (a helper update's off is its
 *   own).
 * - A press (either one): the tab starts again keeping its partner terminal,
 *   and attaches to the session its machine kept (nothing there is ended).
 *   Its next word settles it: `back`, or `gaveup` again, which is
 *   Disconnected again with Reconnect live. A Restart the tab refuses leaves
 *   it Disconnected.
 *
 * A word of an earlier terminal of the tab never overrides a later one's.
 * Heard once for the app (listenForKeptLinks, set up by the first terminal
 * view), separate from the title bar's listener (lib/linkRetry.ts), which
 * names the machine. No timer runs.
 *
 * Nothing retries by itself: that needs polling, or a start that only
 * attaches, and it is the owner's call.
 */
import { create } from 'zustand'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import { tabRunStamp } from '../components/TabToast'
import { restartSessionNow } from '../hooks/useRestartSession'
import { isHelperTab } from './sessionLaunch'
import type { LinkRetryWord } from '../../shared/link-retry'

/** The hover of the tab's Disconnected: why, in a line (main's own line in the
 *  terminal says the same, and what to press). */
export const KEPT_LINK_WHY = 'The link to its machine stayed down.'

/** The origin the Disconnected toast carries. */
export const KEPT_LINK_ORIGIN = 'kept-link'

/** The exit code a terminal gives up with (main's LOST_EXIT_CODE,
 *  session-helper/helper-pty.ts): the loss the word before it told of. */
export const KEPT_LOST_EXIT_CODE = -1

/** A tab Disconnected: the terminal that said so, and whether this set the
 *  tab's link off (a helper update's off was there first, and is its own). */
export interface KeptOff {
  terminal: number
  ownsLink: boolean
}

interface KeptLinkStore {
  off: Record<string, KeptOff>
}

export const useKeptLinkStore = create<KeptLinkStore>(() => ({ off: {} }))

function setOff(tabId: string, off: KeptOff | null): void {
  useKeptLinkStore.setState((s) => {
    const next = { ...s.off }
    if (off) next[tabId] = off
    else delete next[tabId]
    return { off: next }
  })
}

/** Whether the tab is one its machine keeps for its Reconnect: the tab that
 *  draws one (lib/restartControl.ts hasReconnect), a CLI tab through the
 *  session helper that is not an away/clock one. */
function keptFarTab(tab: Session | undefined): tab is Session {
  return !!tab && isHelperTab(tab, false) && tab.remoteVia === 'helper' && tab.remoteNotKept !== true
}

/** The tab's toast: Disconnected, the reason on its hover, with Reconnect. */
function raiseDisconnected(tabId: string): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  usePasteHintStore.getState().notify(tabId, {
    text: TOAST_WORDS.disconnected,
    title: KEPT_LINK_WHY,
    tone: 'error',
    icon: 'off',
    ms: null,
    origin: KEPT_LINK_ORIGIN,
    run: tabRunStamp(tab),
    action: { label: TOAST_WORDS.reconnect, run: () => reconnectKeptTab(tabId) },
  })
}

/** It is not Disconnected any more (its link is back, or a press took it):
 *  the toast goes, and the link this set. */
function clearOff(tabId: string, was: KeptOff, letGoLink: boolean): void {
  setOff(tabId, null)
  usePasteHintStore.getState().resolve(tabId, KEPT_LINK_ORIGIN)
  if (letGoLink && was.ownsLink && useTabLinkStore.getState().links[tabId] === 'off') useTabLinkStore.getState().set(tabId, null)
}

/** One word of main's on a tab's retry. */
export function keptLinkWord(w: LinkRetryWord): void {
  const id = w.sessionId
  const was = useKeptLinkStore.getState().off[id]
  // An earlier terminal of the tab: its word is not the tab's now.
  if (was && w.terminal < was.terminal) return
  if (w.word === 'gaveup') {
    if (was && was.terminal === w.terminal) return
    if (!keptFarTab(useSessionStore.getState().getSession(id))) return
    // Another gave-up terminal of the tab (a Reconnect that found the machine still down) is Disconnected again.
    const ownsLink = was ? was.ownsLink : useTabLinkStore.getState().links[id] !== 'off'
    setOff(id, { terminal: w.terminal, ownsLink })
    useTabLinkStore.getState().set(id, 'off')
    raiseDisconnected(id)
    return
  }
  if (was) clearOff(id, was, true)
}

/**
 * Reconnect pressed on the tab `tabId` (its status line, or its Disconnected
 * toast): only while its link is still off from this. The tab starts again,
 * keeping its partner terminal; its start attaches to the session its machine
 * kept. A Restart the tab refuses leaves it Disconnected, Reconnect live.
 */
export function reconnectKeptTab(tabId: string): void {
  const was = useKeptLinkStore.getState().off[tabId]
  if (!was) return
  const tab = useSessionStore.getState().getSession(tabId)
  // Its link is not off any more (another Reconnect, the title bar's, started it again): nothing to press.
  if (!tab || useTabLinkStore.getState().links[tabId] !== 'off') { clearOff(tabId, was, false); return }
  // The start that follows reads the link, and sets what it is (re-attaching).
  clearOff(tabId, was, false)
  if (restartSessionNow(tab, undefined, { keepPartner: true })) return
  setOff(tabId, was)
  raiseDisconnected(tabId)
}

/** Whether a terminal's exit is the loss of a tab that is Disconnected here:
 *  main's own line has said it, so the exit adds none. */
export function keptLinkEndsExit(tabId: string, exitCode: unknown): boolean {
  return exitCode === KEPT_LOST_EXIT_CODE && useKeptLinkStore.getState().off[tabId] !== undefined
}

let listening = false

/** Main's words on tabs' retries, heard once for the app (the first
 *  TerminalView sets it up, as it does the held links'). */
export function listenForKeptLinks(api: { onLinkRetry?: (cb: (w: LinkRetryWord) => void) => () => void } | undefined = window.electronAPI?.pty): void {
  if (listening || typeof api?.onLinkRetry !== 'function') return
  listening = true
  api.onLinkRetry((w) => keptLinkWord(w))
}

/** Tests: listen again, and forget every tab. */
export function _resetKeptLinksForTest(): void {
  listening = false
  useKeptLinkStore.setState({ off: {} })
}
