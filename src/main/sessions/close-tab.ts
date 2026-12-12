/**
 * The tab's close (planning #307 phase 3; plan S2.5.2): the tab-close rows of
 * the release table (release-table.ts), walked once: the end of the tab's run
 * as a close (pty-manager.ts's killPty with `close`: the Restart mark taken, a
 * pending start cancelled with its parked end, then endRun), then what the tab
 * holds (its scope in the session directory; nothing yet, S2.9 adds to it).
 *
 * ONE caller: the pty:kill handler, for a close (ipc/pty-handlers.ts; T1
 * stays there, after this). A Restart's kill stays killPty with `restart`,
 * and no sweep reaches here (killAllPty, gracefulExitAllPty, a quit's forced
 * kill, the update install): a sweep ends runs, never a tab.
 *
 * Names no provider.
 */
import { killPty } from '../pty-manager'
import { walkTabClose, type TabCloseCalls } from './release-table'
import { releaseTabScope } from './session-directory'

const TAB_CLOSE_ROWS: TabCloseCalls = {
  closeRun: (id) => killPty(id, { reason: 'close' }),
  tabScope: (id) => releaseTabScope(id),
}

/** The tab `sessionId` is closed: its run ends as a close, then what the tab holds goes. */
export function closeTab(sessionId: string): void {
  walkTabClose(TAB_CLOSE_ROWS, sessionId)
}
