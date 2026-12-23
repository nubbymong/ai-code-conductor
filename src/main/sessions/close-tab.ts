/**
 * The tab's close (plan S2.5.2): the tab-close rows of
 * the release table (release-table.ts), walked once: the end of the tab's run
 * as a close (pty-manager.ts's killPty with `close`: the Restart mark taken, a
 * pending start cancelled with its parked end, then endRun), then what the tab
 * holds under the tab-close rows (S2.9: its browser view, a held row: held where
 * webview-manager.ts opens the view, let go of here at the row's place), then
 * the tab's account, let go of, and the tab marked closed (closedMark, in the
 * session directory).
 *
 * ONE caller: the pty:kill handler, for a close or the sandbox setup's Stop
 * (ipc/pty-handlers.ts; T1 stays there, after this). A Restart's kill stays killPty with `restart`,
 * and no sweep reaches here (killAllPty, gracefulExitAllPty, a quit's forced
 * kill, the update install): a sweep ends runs, never a tab.
 *
 * Names no provider.
 */
import { forTabClose } from '../log-scope'
import { killPty } from '../pty-manager'
import { walkTabClose, type TabCloseCalls } from './release-table'
import { markTabClosed } from './session-directory'

const TAB_CLOSE_ROWS: TabCloseCalls = {
  closeRun: (id) => killPty(id, { reason: 'close' }),
  closedMark: (id) => markTabClosed(id),
}

/** The tab `sessionId` is closed: its run ends as a close, then what the tab holds goes. With `tabStays` (the sandbox
 *  setup's Stop) what belongs with a tab still on screen is left. */
export function closeTab(sessionId: string, tabStays = false): void {
  // #849: the app log keeps each run's account, then, of a tab that is gone, nothing more.
  forTabClose(sessionId, () => walkTabClose(TAB_CLOSE_ROWS, sessionId, tabStays), tabStays)
}
