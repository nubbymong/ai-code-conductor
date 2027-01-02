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
 *   The exit of the terminal that gave up writes no line of its own, whatever
 *   its code (keptLinkEndsExit), while the tab is in the session run it gave
 *   up in: main's own line before it says what happened and names Reconnect. A lost link ends with -1; a Reconnect that found its
 *   machine still down ends with the notice's 1 (remote-helper/session.ts
 *   direct()), after `gaveup` and the note that names Reconnect.
 * - `back` or `retrying`: it is not off any more. The toast goes, and so
 *   does the link, but only if this set it (a helper update's off is its
 *   own).
 * - A press (either one) goes to main's door only (pressFarTab, 2.1.3-beta.42): a tab that waits for its machine is tried now
 *   (`started`); one that is attached, or that another connection took, attaches again to the SAME holder in place (`started`:
 *   its connection is closed and made again; nothing is held or launched); one whose session is over there says Ended (`ended`);
 *   and one with nothing held to attach to runs its own Restart (`restart`: a launch that was not made, a refused start).
 *   `gone` changes nothing: the tab stays as it was. A press never starts a program by itself, and never ends one.
 *
 * A word of an earlier terminal of the tab never overrides a later one's.
 * A session another connection took reads Disconnected too, from main's list of the tabs taken (keptLinkTaken, below, for a window
 * that heard no word of it), with a hover of its own (KEPT_LINK_TAKEN_WHY, not the lost link's); its terminal stays, and its Reconnect
 * takes the session back in place.
 * Heard once for the app (listenForKeptLinks, set up by the first terminal
 * view), separate from the title bar's listener (lib/linkRetry.ts), which
 * names the machine. No timer runs.
 *
 * Nothing here retries by itself: a tab that waits for its machine is tried by the machine's one owner of the tries (main,
 * remote-helper/reach.ts), and the words come from main's view (stores/reachStore.ts).
 */
import { create } from 'zustand'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useTabLinkStore } from '../stores/tabLinkStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import { sessionRunStamp } from '../components/TabToast'
import { restartSessionNow } from '../hooks/useRestartSession'
import { isHelperTab } from './sessionLaunch'
import type { LinkRetryWord } from '../../shared/link-retry'
import type { HeldReconnectAnswer } from '../../shared/held-link'

/** The hover of the tab's Disconnected: why, in a line (main's own line in the
 *  terminal says the same, and what to press). */
export const KEPT_LINK_WHY = 'The link to its machine stayed down.'

/** The hover of the Disconnected of a session another connection took (main lists the tab as taken): what happened to it, and Reconnect takes it back. */
export const KEPT_LINK_TAKEN_WHY = 'Another connection took this session.'

/** The origin the Disconnected toast carries. */
export const KEPT_LINK_ORIGIN = 'kept-link'

/** A tab Disconnected: the terminal that said so, the tab's session run
 *  (components/TabToast.tsx sessionRunStamp) it said it in, and whether this
 *  set the tab's link off (a helper update's off was there first, and is its
 *  own). */
export interface KeptOff {
  terminal: number
  run: string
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
function raiseDisconnected(tabId: string, why: string = KEPT_LINK_WHY): void {
  const tab = useSessionStore.getState().getSession(tabId)
  if (!tab) return
  usePasteHintStore.getState().notify(tabId, {
    text: TOAST_WORDS.disconnected,
    title: why,
    tone: 'error',
    icon: 'off',
    ms: null,
    origin: KEPT_LINK_ORIGIN,
    // The tab's session run alone: a restart of its partner terminal leaves it Disconnected.
    run: sessionRunStamp(tab),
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
    const tab = useSessionStore.getState().getSession(id)
    if (!keptFarTab(tab)) return
    // Another gave-up terminal of the tab (a Reconnect that found the machine still down) is Disconnected again.
    const ownsLink = was ? was.ownsLink : useTabLinkStore.getState().links[id] !== 'off'
    setOff(id, { terminal: w.terminal, run: sessionRunStamp(tab), ownsLink })
    useTabLinkStore.getState().set(id, 'off')
    raiseDisconnected(id)
    return
  }
  if (was) clearOff(id, was, true)
}

/**
 * 2.1.3-beta.42 (REACH41 PR 3, review round): main lists the tab as taken (another connection took its session; its terminal
 * stays, its link off). It reads Disconnected here, with Reconnect, whether or not main's `gaveup` word reached this window (a
 * window that reloaded did not hear it; a retry never open before says none of its own). One notice: heard again, nothing is raised.
 */
export function keptLinkTaken(tabId: string): void {
  if (useKeptLinkStore.getState().off[tabId]) return
  const tab = useSessionStore.getState().getSession(tabId)
  if (!keptFarTab(tab)) return
  const ownsLink = useTabLinkStore.getState().links[tabId] !== 'off'
  // Terminal 0: no terminal of the tab's is older, so a word of a real one takes over from it.
  setOff(tabId, { terminal: 0, run: sessionRunStamp(tab), ownsLink })
  useTabLinkStore.getState().set(tabId, 'off')
  raiseDisconnected(tabId, KEPT_LINK_TAKEN_WHY)
}

/** The tab left main's taken list (it attached again, ended there, or closed): it is not Disconnected for that any more. */
export function keptLinkRetaken(tabId: string): void {
  const was = useKeptLinkStore.getState().off[tabId]
  if (was) clearOff(tabId, was, true)
}

/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): the press on a tab of another machine, by main's door only. `restart` runs the tab's own
 * Restart (keeping its partner terminal), the one thing a start of a program is ever made by; every other answer changes nothing
 * here (the tab's words come from main's view of the machines, stores/reachStore.ts). A door that cannot be reached reads `gone`.
 */
export async function pressFarTab(tabId: string): Promise<HeldReconnectAnswer> {
  let answer: HeldReconnectAnswer = 'gone'
  try { answer = (await window.electronAPI?.pty?.reconnectHeld?.(tabId)) ?? 'gone' } catch { answer = 'gone' }
  if (answer === 'restart') {
    const tab = useSessionStore.getState().getSession(tabId)
    if (tab) restartSessionNow(tab, undefined, { keepPartner: true })
  }
  return answer
}

/**
 * Reconnect pressed on the tab `tabId` (its status line, or its Disconnected toast), while its link is still off from this: the
 * door above decides. A tab that is attached again or waits for its machine is not Disconnected any more (the toast goes); one that
 * is over there or restarts leaves it too (its own words say Ended, or its Restart runs); `gone` leaves it Disconnected,
 * Reconnect live.
 */
export function reconnectKeptTab(tabId: string): void {
  const was = useKeptLinkStore.getState().off[tabId]
  if (!was) return
  const tab = useSessionStore.getState().getSession(tabId)
  // Its link is not off any more (another Reconnect, the title bar's, started it again): nothing to press.
  if (!tab || useTabLinkStore.getState().links[tabId] !== 'off') { clearOff(tabId, was, false); return }
  void pressFarTab(tabId).then((answer) => {
    if (answer === 'gone') return
    // The tab is not Disconnected any more: attached, waiting for its machine, over there, or restarting (its start reads the link).
    const now = useKeptLinkStore.getState().off[tabId]
    if (now) clearOff(tabId, now, answer !== 'restart')
  })
}

/** Whether a terminal's exit is the end of a tab that is Disconnected here:
 *  main's own line has said it, so the exit adds none, whatever its code. The
 *  entry is set by the `gaveup` of the terminal that then exits, in the tab's
 *  session run of that word, and goes at a press or a word that the link is
 *  back. A restart that is neither (the title bar's Reconnect, or a start
 *  that starts nothing and says no word) moves the run on and leaves the
 *  entry in place, so it holds only while the tab's session run is the one it
 *  was said in: the exit of a later run is written as any exit is. A restart
 *  of a partner terminal alone does not move the session's run. */
export function keptLinkEndsExit(tabId: string): boolean {
  const was = useKeptLinkStore.getState().off[tabId]
  return was !== undefined && was.run === sessionRunStamp(useSessionStore.getState().getSession(tabId))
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
