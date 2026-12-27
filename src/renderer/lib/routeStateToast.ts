/**
 * 2.1.3-beta.38 (the remote cutover, ADR-046): an SSH tab's route state as
 * its toast, from main's note (shared/remote-machines.ts routeNoteOf: the
 * reason's KEY, then its sentence). The state and its one action come from
 * the one closed map by key (REMOTE_ROUTE_STATES), never from the sentence,
 * which is only the toast's title (and stays in main's log). The approved
 * Notices and dialogs v1: a state, a 1 to 3 word action, the whole reason on
 * hover.
 *
 * Each action is wired, through doors the app already has:
 * - Install (2.1.3-beta.45): the "Set up this machine" window for the tab's
 *   saved config (setup/SetUpMachineDialog.tsx). Nothing connects until the
 *   user presses Set up and start there, and the tab then starts by itself.
 * - Check: its machine's Check (the Machines page's own call), then the
 *   tab's Restart, which routes the tab again.
 * - Retry: the tab's Restart, which tries the helper update again (main's
 *   retry press, helper-update.ts retryNextStart).
 * - End: the tab's session under tmux is ended and the tab closes, as the
 *   close dialog's End does (sshCloseStore endRemoteAndClose).
 * - Edit config: the config's editor, through the sidebar's one door
 *   (EDIT_CONFIG_EVENT: its guard for a config with a live session first).
 */
import { REMOTE_ROUTE_ACTION_WORDS, REMOTE_ROUTE_STATES, routeNoteFrom, routeNoteOfStartedTab, type RemoteActionResult, type RemoteRouteAction } from '../../shared/remote-machines'
import { parentOfPartnerPtyId, partnerPlaceOfPtyId } from '../../shared/multi-spawn-rule'
import { usePasteHintStore, type TabNoticeInput } from '../stores/pasteHintStore'
import { useSessionStore, type Session } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { restartPartnerNow, restartSessionNow } from '../hooks/useRestartSession'
import { endRemoteAndClose } from '../stores/sshCloseStore'
import { sessionMachine } from '../utils/hostAccounts'
import { OPEN_MACHINES_EVENT, type OpenMachinesDetail } from '../components/machines/useMachineFocus'
import { tabRunStamp } from '../components/TabToast'
import { pressFarTab } from '../utils/keptLink'
import { tabStanding } from '../stores/reachStore'
import { LAUNCH_NOTE_MS } from './tab-toast-words'
import { useConfigStore } from '../stores/configStore'
import { useMachineSetupStore } from '../stores/machineSetupStore'
import { persistsThere, startingName, targetOf } from '../setup/finish-rows'
import { machineTabNotice, routeNoteOrigin } from '../setup/machine-tab'
import { tabShowsSetUp } from '../components/sidebar/useMachineNotSetUp'
import { terminalNoteLine } from '../utils/launchNote'

/** The sidebar's door to a config's editor (Sidebar requestEditConfig). */
export const EDIT_CONFIG_EVENT = 'app:editConfig'

/** What the actions reach, given by the app (and by tests). */
export interface RouteActionDeps {
  getSession: (id: string) => Session | undefined
  /** The added machine a tab runs on (utils/hostAccounts.ts sessionMachine), or none. */
  machineOf: (session: Session) => string | undefined
  check: (did: string) => Promise<RemoteActionResult | undefined>
  /** Terminal `ptyId` (a tab's, or its partner's) starts again by its own Restart. */
  restart: (ptyId: string) => boolean
  /** 2.1.3-beta.42: the press on a tab of another machine that main keeps in its lists (the door only). */
  press?: (tabId: string) => Promise<unknown>
  /** 2.1.3-beta.42: whether main keeps the tab in one of its lists (waiting, taken, ended, launch not made): a tab its machine keeps. */
  kept?: (tabId: string) => boolean
  /** The tab's session under tmux ended, and the tab closed. */
  end: (tabId: string) => Promise<void>
  openMachines: (detail: OpenMachinesDetail) => void
  editConfig: (configId: string) => void
  /** 2.1.3-beta.45: the "Set up this machine" window for a tab's saved config; false when the config cannot be read. */
  setUp: (configId: string, tabId: string) => boolean
}

export function appRouteActionDeps(): RouteActionDeps {
  return {
    getSession: (id) => useSessionStore.getState().getSession(id),
    machineOf: (session) => sessionMachine(session, useHostAccountsStore.getState().machines)?.did,
    check: async (did) => window.electronAPI?.machines?.remote?.check?.(did),
    restart: (ptyId) => {
      const parent = parentOfPartnerPtyId(ptyId)
      const tab = useSessionStore.getState().getSession(parent ?? ptyId)
      if (!tab) return false
      return parent ? restartPartnerNow(tab, undefined, { place: partnerPlaceOfPtyId(ptyId) ?? 'session' }) : restartSessionNow(tab, undefined, { keepPartner: true })
    },
    end: (tabId) => endRemoteAndClose(tabId),
    press: (tabId) => pressFarTab(tabId),
    kept: (tabId) => tabStanding(tabId) !== null,
    openMachines: (detail) => { window.dispatchEvent(new CustomEvent(OPEN_MACHINES_EVENT, { detail })) },
    editConfig: (configId) => { window.dispatchEvent(new CustomEvent(EDIT_CONFIG_EVENT, { detail: { configId } })) },
    setUp: (configId, tabId) => {
      const config = useConfigStore.getState().configs.find((c) => c.id === configId)
      if (!config) return false
      return useMachineSetupStore.getState().ask(config, () => {
        const tab = useSessionStore.getState().getSession(tabId)
        if (tab) restartSessionNow(tab, undefined, { keepPartner: true })
      }, tabId)
    },
  }
}

/** What pressing `action` on terminal `ptyId`'s toast does. */
export function routeActionRun(action: RemoteRouteAction, ptyId: string, deps: RouteActionDeps): () => void {
  const tabId = parentOfPartnerPtyId(ptyId) ?? ptyId
  return () => {
    const tab = deps.getSession(tabId)
    if (!tab) return
    usePasteHintStore.getState().resolve(tabId, routeNoteOrigin(ptyId))
    // The window for this machine alone; a tab with no saved config opens the Machines page.
    if (action === 'install') { if (!tab.configId || !deps.setUp(tab.configId, tabId)) deps.openMachines({}); return }
    if (action === 'editConfig') { if (tab.configId) deps.editConfig(tab.configId); return }
    if (action === 'retry') { deps.restart(ptyId); return }
    if (action === 'end') { void deps.end(tabId).catch(() => {}); return }
    // Check: its machine's, then the tab's Restart; a tab no added machine is
    // found for opens the Machines page, where Check is. A tab its machine keeps (main lists it) is pressed instead of restarted:
    // the press only attaches, or says the tab's own Restart is the way on (2.1.3-beta.42).
    const did = deps.machineOf(tab)
    if (!did) { deps.openMachines({}); return }
    const kept = deps.kept?.(tabId) === true && deps.press !== undefined
    void deps.check(did).catch(() => undefined).then(() => { if (kept) void deps.press!(tabId); else deps.restart(ptyId) })
  }
}

export { routeNoteOrigin }

/** What a tab's machine that is not set up is said to be, from its set-up's record where there is one. Null when the
 *  tab names no saved config's machine. */
function machineNoticeOf(tab: Session): ReturnType<typeof machineTabNotice> {
  const config = useConfigStore.getState().configs.find((c) => c.id === tab.configId)
  const target = targetOf(config)
  if (!config || !target) return null
  const record = useMachineSetupStore.getState().records[target.target]
  return machineTabNotice({
    name: record?.name.trim() || record?.startingName || startingName(target.host, config.label),
    state: record?.state.kind === 'done' ? { kind: 'ready' } : record?.state ?? { kind: 'ready' },
    asks: record?.question?.kind ?? null,
    persistent: persistsThere(config),
  })
}

/**
 * Main's route note for terminal `ptyId` (a tab's or its partner's), raised as
 * its tab's toast. A NOT-YET start (the usual SSH path), or a tab attached to
 * its session under tmux (2.1.3-beta.39), is an info note that
 * goes once it has been seen; a tab that started nothing keeps its toast
 * until a Restart of the tab resolves it. False for a note that does not lead
 * with a reason key, which the caller says as a plain start note.
 */
export function sayRouteNote(ptyId: string, note: string, deps: RouteActionDeps = appRouteActionDeps()): boolean {
  const read = routeNoteFrom(note)
  if (!read) return false
  const tabId = parentOfPartnerPtyId(ptyId) ?? ptyId
  const tab = deps.getSession(tabId)
  if (!tab) return true
  const { state, action } = REMOTE_ROUTE_STATES[read.reason]
  // A machine that was never set up: said of the machine, as its set-up's record says it.
  const setUp = action === 'install' ? machineNoticeOf(tab) : null
  // The tab's own pane says it, with its button (setup/TabMachineView.tsx): no notice says it beside it.
  if (setUp && ptyId === tabId && tabShowsSetUp(tab)) { usePasteHintStore.getState().resolve(tabId, routeNoteOrigin(ptyId)); return true }
  const started = routeNoteOfStartedTab(read.reason)
  const title = terminalNoteLine(read.sentence)
  const notice: TabNoticeInput = {
    text: setUp ? setUp.text : state,
    ...(setUp?.hint ? { hint: [setUp.hint], title: `${setUp.text}. ${setUp.hint}` } : title ? { title } : {}),
    tone: started ? 'info' : 'needs',
    ms: started ? LAUNCH_NOTE_MS : null,
    origin: routeNoteOrigin(ptyId),
    run: tabRunStamp(tab),
    ...(started ? { queue: true, untilSeen: true } : {}),
    ...(action && (!setUp || setUp.action) ? { action: { label: setUp?.action ?? REMOTE_ROUTE_ACTION_WORDS[action], run: routeActionRun(action, ptyId, deps) } } : {}),
  }
  usePasteHintStore.getState().notify(tabId, notice)
  return true
}
