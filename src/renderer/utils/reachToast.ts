/**
 * 2.1.3-beta.42 (lane REACH41, PR 3): the tab's toast for a tab of another machine that waits for its machine, whose session is over
 * there, or whose launch was not made (words and the tab's standing come from main: stores/reachStore.ts, shared/reach-view.ts).
 *
 * One notice for the whole outage, changing in place as the machine's state changes (Reconnecting, Checking, Unreachable, Needs
 * Check): never a new toast for each step, and none raised twice for the same word. A notice the user closed stays closed for the
 * outage: nothing is raised at the next try, and it comes back only for a new outage (the tab left main's lists and waits again) or for
 * what asks something the closed word did not (Needs Check, Ended, Launch not made). How far ssh got is the hover. A tab that
 * waits is trying by itself; Reconnect is offered only where the user's press does something (Unreachable, Needs Check). An
 * ended session and a launch not made say so, with Restart, which is the tab's own and the only thing that starts a program.
 * A tab that another connection took reads Disconnected, with Reconnect, from main's list (keptLinkTaken, keptLink.ts): its own
 * notice and its own giver, not this module's.
 *
 * This does not use the held link's store (utils/heldLink.ts is for tabs on this computer): the toast is the tab's notice with its
 * own giver (`origin`), and goes when the tab leaves the lists or restarts.
 */
import { useReachStore, standingIn, tabMachineIn } from '../stores/reachStore'
import { useSessionStore } from '../stores/sessionStore'
import { usePasteHintStore } from '../stores/pasteHintStore'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import { MACHINE_STATE_WORDS } from '../lib/linkRetry'
import { reachHover } from '../../shared/machine-reach'
import { sessionRunStamp } from '../components/TabToast'
import { pressFarTab, keptLinkTaken, keptLinkRetaken } from './keptLink'
import { restartSessionNow } from '../hooks/useRestartSession'
import { sessionMachine } from './hostAccounts'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import type { ReachView } from '../../shared/reach-view'

export const REACH_TOAST_ORIGIN = 'reach'

/** What each tab's toast says now, so a word is raised once and a change is told in place. */
const said = new Map<string, string>()
/** The tabs whose notice the user closed: nothing more is raised for them until they leave the lists, but for Needs Check, Ended and Launch not made. */
const closed = new Set<string>()
/** The tabs main listed as taken at the last view (their Disconnected is let go of when they leave it). */
let takenBefore = new Set<string>()

function wordOf(view: ReachView, tabId: string, did: string | undefined): { text: string; hover?: string; press: boolean; restart: boolean } | null {
  const standing = standingIn(view, tabId)
  if (standing === 'ended') return { text: TOAST_WORDS.ended, press: false, restart: true }
  if (standing === 'notMade') return { text: TOAST_WORDS.launchNotMade, press: false, restart: true }
  if (standing !== 'waiting') return null
  const m = tabMachineIn(view, tabId, did)
  // How far the last try got, then the address hint where main says so (words only: the addresses are on the Machines page's hover).
  const how = reachHover(m?.how, m?.changed !== undefined)
  const hover = how ? { hover: how } : {}
  switch (m?.state) {
    case 'needs-check': return { text: MACHINE_STATE_WORDS['needs-check'], ...hover, press: true, restart: false }
    case 'unreachable': return { text: MACHINE_STATE_WORDS.unreachable, ...hover, press: true, restart: false }
    case 'checking': return { text: MACHINE_STATE_WORDS.checking, ...hover, press: false, restart: false }
    default: return { text: MACHINE_STATE_WORDS.reconnecting, ...hover, press: false, restart: false }
  }
}

/** The toasts for the view: raised, changed in place, or resolved. */
export function syncReachToasts(view: ReachView): void {
  const hints = usePasteHintStore.getState()
  const sessions = useSessionStore.getState()
  const stood = new Set<string>()
  for (const id of [...view.waiting, ...view.ended, ...view.notMade]) {
    stood.add(id)
    const tab = sessions.getSession(id)
    if (!tab) continue
    const w = wordOf(view, id, sessionMachine(tab, useHostAccountsStore.getState().machines)?.did)
    if (!w) continue
    const key = `${w.text}|${w.hover ?? ''}|${w.press ? 1 : 0}`
    // The notice this module raised is no longer up: the user closed it (a restart of the tab leaves the lists, below).
    if (said.has(id) && hints.held[id]?.origin !== REACH_TOAST_ORIGIN) closed.add(id)
    if (closed.has(id)) {
      if (w.text !== MACHINE_STATE_WORDS['needs-check'] && !w.restart) continue
      if (said.get(id) === key) continue
      closed.delete(id)
    }
    if (said.get(id) === key) continue
    said.set(id, key)
    hints.notify(id, {
      text: w.text,
      ...(w.hover ? { title: w.hover } : {}),
      tone: w.restart ? 'needs' : w.press ? 'error' : 'info',
      ...(w.press ? { icon: 'off' as const } : {}),
      ms: null,
      origin: REACH_TOAST_ORIGIN,
      run: sessionRunStamp(tab),
      ...(w.press ? { action: { label: TOAST_WORDS.reconnect, run: () => { void pressFarTab(id) } } } : {}),
      ...(w.restart ? { action: { label: TOAST_WORDS.restart, run: () => { const live = useSessionStore.getState().getSession(id); if (live) restartSessionNow(live, undefined, { keepPartner: true }) } } } : {}),
    })
  }
  for (const id of [...said.keys()]) {
    if (stood.has(id)) continue
    said.delete(id)
    closed.delete(id)
    hints.resolve(id, REACH_TOAST_ORIGIN)
  }
  const taken = new Set(view.taken)
  for (const id of taken) keptLinkTaken(id)
  for (const id of takenBefore) if (!taken.has(id)) keptLinkRetaken(id)
  takenBefore = taken
}

let listening = false

/** The toasts follow main's view, heard once for the app (the first terminal view sets it up). */
export function listenForReachToasts(): void {
  if (listening) return
  listening = true
  useReachStore.subscribe((s, before) => { if (s.view !== before.view) syncReachToasts(s.view) })
}

/** Tests: forget what was said, and listen again. */
export function _resetReachToastsForTest(): void {
  listening = false
  said.clear()
  closed.clear()
  takenBefore = new Set()
}
