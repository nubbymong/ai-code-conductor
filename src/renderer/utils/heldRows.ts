// What a terminal the session helper holds on this computer says on the
// Machines page, and which buttons its row offers (planning #518, the
// approved mockup "machines-uniform" v4, sections 4 and 5). Pure: no store,
// no bridge.
import type { HeldSession } from '../../shared/machines'
import type { ProviderId } from '../../shared/providers'
import { PROVIDER_NAMES } from '../provider-names'
import type { RowTone } from './machineList'

/** The CLI an agent session's row names (2.1.3-beta.7); null for a plain or
 *  partner terminal, and for a kind this version does not know. */
export function agentName(kind: HeldSession['kind']): string | null {
  return Object.prototype.hasOwnProperty.call(PROVIDER_NAMES, kind) ? PROVIDER_NAMES[kind as ProviderId] : null
}

/** Does a tab of the app show this held terminal? `tabOpen` says so for a
 *  tab's session. A report the app runs itself (`run`, an Insights report)
 *  has `tabOpen` true while it runs and no tab at all: it never counts as in
 *  a tab. */
export function heldInTab(s: Pick<HeldSession, 'tabOpen' | 'run'>): boolean {
  return s.tabOpen && s.run !== true
}

/** What a row says: a dot's tone and a few words (2.1.3-beta.32 lane L6,
 *  #565: no sentence). */
export interface HeldState { tone: RowTone; text: string }

/** What a held terminal is doing, in the approved mockup's words: first
 *  whether a tab of the app shows it ("In a tab", "No tab"), then whatever
 *  else is true, after a comma. Which state it is in is decided as before
 *  (2.1.3-beta.23), on `attached`, `tabOpen` and its kind: an agent session
 *  no tab shows is one a crash or a quit left, being ended; one an update
 *  kept for its restored tab (`tabOpen`) waits for that tab. */
export function heldState(s: Pick<HeldSession, 'attached' | 'tabOpen' | 'kind' | 'run'>): HeldState {
  if (agentName(s.kind) !== null && !s.attached && !s.tabOpen) return { tone: 'none', text: 'No tab, ending' }
  const inTab = heldInTab(s)
  if (s.attached) return inTab ? { tone: 'ok', text: 'In a tab' } : { tone: 'ok', text: 'No tab, attached' }
  return inTab ? { tone: 'warn', text: 'In a tab, detached' } : { tone: 'warn', text: 'No tab' }
}

/** Go to tab: a row whose state starts "In a tab" and whose tab the app has
 *  open now. An agent session's tab is gone to; a terminal's only once it
 *  is attached (one that waits for the app keeps Re-attach, which brings its
 *  tab forward itself). The tab is the one main names (`tabId`), and only
 *  while the app's session list holds it: Go to does nothing for an id it
 *  does not hold. */
export function offersGoToTab(s: Pick<HeldSession, 'attached' | 'tabOpen' | 'kind' | 'run' | 'tabId'>, openTabs: ReadonlySet<string>): boolean {
  return heldInTab(s) && (agentName(s.kind) !== null || s.attached) && !!s.tabId && openTabs.has(s.tabId)
}
