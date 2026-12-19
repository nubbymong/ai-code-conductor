import { Activity, memo, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import type { ViewType } from '../types/views'
import type { PageView } from '../page-tabs'
import { PageCloseScope, TabOnScreen } from '../stores/paneOcclusionStore'
import SettingsPage, { type SettingsTabRequest } from './SettingsPage'
import GlobalLogsView from './GlobalLogsView'
import InsightsPage from './InsightsPage'
import CloudAgentsPage from './CloudAgentsPage'
import TokenomicsPage from './TokenomicsPage'
import MachinesPage from './MachinesPage'
import AgentToolsPage from './AgentToolsPage'
import MemoryPage from './MemoryPage'
import FeatureGuidePage from './FeatureGuidePage'
import { AccountsRoute } from './accounts/AccountsRoute'
import type { MachineFocus } from './machines/useMachineFocus'
import type { GuideCardRequest } from '../utils/openGuide'

/**
 * The page pane: where every page tab (Settings, Logs, Tokenomics, the Feature
 * Guide, ...) is kept while another tab shows. One part, in one place, instead
 * of a gate per timer per page.
 *
 * A page that is not on screen runs nothing. It sits in React's Activity,
 * hidden: React keeps its state and its DOM (hidden with display: none) and
 * runs every effect's cleanup, so its timers, intervals, frames, push
 * listeners, ResizeObservers and store subscriptions are all let go; shown
 * again, every effect runs again, so the page reads afresh on its return
 * without being told (a store subscription is an effect too: a hidden page
 * does not repaint when a store changes). tests/unit/renderer/
 * page-hidden-idle.test.tsx proves it for every page in PAGE_TAB_META.
 *
 * Three things follow from that, and all are on purpose:
 *  - EVERY effect of a page runs again at each show, whatever its deps. What
 *    resets, fills, focuses, selects or scrolls on a change (a form refilled, a
 *    name selected, a transcript scrolled to a row) uses useOnChange /
 *    useOnChangeLayout (stores/paneOcclusionStore.ts): once per key, never
 *    because the page was shown. tests/unit/architecture/page-effects-run-once.test.ts
 *    fails an effect of the pages that does otherwise.
 *  - What a page does that must END only when the page really closes (a
 *    sign-in the user started) is not a plain cleanup: it uses
 *    usePageCloseEffect (stores/paneOcclusionStore.ts), which does not run at a
 *    hide. And what such a page HOLDS (a part-filled form, a running sign-in) is
 *    said with usePageKeep: `onKept` hears it, `onKeptReader` lets App ask what
 *    it holds now (work that ends while the page is hidden is never heard), and
 *    opening another page pins a page that holds work instead of closing it
 *    (page-tabs.ts).
 *  - What a page portals onto document.body is not hidden with it by React (it
 *    hides the page's own boxes), though its effects are let go. So a page's
 *    body portals are drawn in a box that goes with the page (PortalOnScreen's
 *    PageLayer, stores/paneOcclusionStore.ts): a dialog is hidden when the
 *    page is and back with it, what was typed in it kept; and a menu or popover
 *    closes by its own rule (below).
 *
 * TabOnScreen stays inside: the menu, overlay and key rules read it. A hide takes
 * two steps, so those rules run before the effects are let go: the tab leaves the
 * screen first (a menu open on the page closes, its hold on the native panes is
 * released), and the Activity is hidden in the step after. A show is one step.
 * The page's close scope is told it is hidden only in that second step, when
 * React really hides the page: work that ends in the first step (a question
 * sent, an account added) has ended, it is not work the hide interrupted.
 */
export function PageHost({ shown, onKept, onKeptReader, children }: { shown: boolean; onKept?: (holds: boolean) => void; onKeptReader?: (read: (() => boolean) | null) => void; children?: ReactNode }): ReactElement {
  // False for the one render that follows a hide: the page is off screen and its
  // layers have heard it, but its effects are still set up.
  const [settled, setSettled] = useState(!shown)
  useEffect(() => { setSettled(!shown) }, [shown])
  return (
    // display: none here as well as in the Activity, so a hidden page takes no
    // room in the column (the Activity hides the page's own boxes only).
    <div className="flex-1 flex flex-col min-h-0" style={{ display: shown ? 'flex' : 'none' }}>
      <PageCloseScope shown={shown || !settled} onKept={onKept} onKeptReader={onKeptReader}>
        <Activity mode={shown || !settled ? 'visible' : 'hidden'}>
          <TabOnScreen shown={shown}>{children}</TabOnScreen>
        </Activity>
      </PageCloseScope>
    </div>
  )
}

/** What App hands every page: one object, made once, every member stable. */
export interface PageActions {
  /** Show the sessions; the page stays open in its tab. */
  onNavigateToSessions: () => void
  /** Close a page's tab and show the sessions: a page's own close button, which the tab above it also carries. */
  onClosePage: (page: PageView) => void
  onOpenTokenomics: () => void
  /** Show a machine (null: This computer) on the Machines page. */
  onOpenMachine: (did: string | null) => void
  onJumpToSession: (sessionId: string) => void
  onLogsSessionConsumed: () => void
  onUpdateRequested: () => void
  onGuideCardShown: () => void
  onStartTour: () => void
}

export interface PageBodyProps {
  page: ViewType
  /** Is this page's tab the one on screen? Machines and Agent tools read again when it is. */
  shown: boolean
  actions: PageActions
  /** The session whose log Logs opens on; only the Logs page is handed one. */
  logsSession: string | null
  /** The ask for a Settings tab (a request, counted: the same tab asked again is a new one); only the Settings page is handed one. */
  settingsTab: SettingsTabRequest | null
  /** An update is under way; only the Settings page is handed it. */
  updateBusy: boolean
  /** The machine Machines opens on; only the Machines page is handed one. */
  machineFocus: MachineFocus | undefined
  /** The card the Feature Guide opens on; only the Feature Guide is handed one. */
  guideCard: GuideCardRequest | null
}

/**
 * One page, for a given view. Memoised, and App hands it props that do not
 * change from one App render to the next (the callbacks are stable, and each
 * page is handed only the values it reads): React renders a hidden subtree at
 * low priority when its props change, and App re-renders often, so without
 * this a hidden page would repaint on every App render.
 */
export const PageBody = memo(function PageBody({ page, shown, actions, logsSession, settingsTab, updateBusy, machineFocus, guideCard }: PageBodyProps): ReactElement | null {
  // A page's own close button closes its tab, as the tab's own does (it used to
  // show the sessions and leave the tab open, so two buttons both named Close
  // sat one above the other and did different things).
  const closeThis = (): void => { if (page !== 'sessions') actions.onClosePage(page) }
  switch (page) {
    case 'logs': return <GlobalLogsView initialSessionId={logsSession} onInitialSessionConsumed={actions.onLogsSessionConsumed} onNavigateToSessions={actions.onNavigateToSessions} onOpenTokenomics={actions.onOpenTokenomics} />
    case 'settings': return <SettingsPage initialTab={settingsTab?.tab} initialSection={settingsTab?.section} tabRequest={settingsTab?.n} onNavigateToSessions={actions.onNavigateToSessions} onUpdateRequested={actions.onUpdateRequested} updateBusy={updateBusy} />
    case 'insights': return <InsightsPage onNavigateToSessions={actions.onNavigateToSessions} />
    case 'cloud-agents': return <CloudAgentsPage onClose={closeThis} />
    case 'tokenomics': return <TokenomicsPage />
    // `active` is kept as it was: it costs nothing beside the host.
    case 'machines': return <MachinesPage active={shown} focusMachine={machineFocus} onClose={closeThis} />
    case 'vision': return <AgentToolsPage active={shown} onClose={closeThis} />
    case 'memory': return <MemoryPage onClose={closeThis} onJumpToSession={actions.onJumpToSession} />
    case 'accounts': return <AccountsRoute onClose={closeThis} onNavigateToSessions={actions.onNavigateToSessions} onOpenTokenomics={actions.onOpenTokenomics} onOpenMachine={actions.onOpenMachine} />
    case 'help': return <FeatureGuidePage openCard={guideCard} onCardShown={actions.onGuideCardShown} onClose={closeThis} onNavigateToSessions={actions.onNavigateToSessions} onStartTour={actions.onStartTour} />
    case 'sessions': return null
    // A view added to ViewType with no page here fails the typecheck.
    default: { const unreachable: never = page; return unreachable }
  }
})
