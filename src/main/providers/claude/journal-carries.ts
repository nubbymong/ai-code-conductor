/**
 * beta.33 lane V5: the carry of a switched
 * conversation's workflow journals for the tabs of this computer
 * (sessions/carried-journals.ts holds its rules). HDEF39 PR 2: the Claude
 * package's own (it was sessions/local-journal-carries.ts), and the app
 * reaches it through the package's lifecycle (`switchCarry`: a launch, a
 * reported transcript and a close; `hookEvent`: the prompt), never by name.
 *
 *  - launched: every launch of a tab (launch-bindings.ts's carryLaunched);
 *  - reported: every transcript path its hooks and status line report
 *    (index.ts, the transcript route's bind step: carryTranscriptReported);
 *  - prompted: every prompt its hooks report, heard by the lifecycle's
 *    hookEvent from the session signals module's one subscription;
 *  - forget: a close, not a Restart (pty-handlers.ts's carryForgotten).
 *
 * Its carries write the arm and every answer to the main log
 * (makeLocalJournalCarries): a copy across accounts leaves a trace, and the
 * log line is the live check's proof. A module of its own so that
 * carried-journals.ts, whose patterns and bounds the remote script tables
 * read, imports no logger.
 */
import * as os from 'os'
import * as path from 'path'
import { logInfo } from '../../debug-logger'
import { JournalCarries } from '../../sessions/carried-journals'
import type { ProviderLifecycle } from '../types'

/** This computer's carries: the shared projects folder every account's
 *  folder links to, and the main log (every arm and answer is in it). */
export function makeLocalJournalCarries(projectsRoot: () => string = () => path.join(os.homedir(), '.claude', 'projects')): JournalCarries {
  return new JournalCarries({ projectsRoot, log: (m) => logInfo(m) })
}

/** This computer's tabs (pty-manager's launches, the hooks' reports). */
let local: JournalCarries | null = null
function localCarries(): JournalCarries {
  local ??= makeLocalJournalCarries()
  return local
}

/** Test seam: the carries the doors use (null: the default, made at the next door). */
export function _setLocalJournalCarriesForTest(c: JournalCarries | null): void { local = c }

/** The lifecycle's carry doors. None throws: the launch, the report and the close go on. */
export const CLAUDE_SWITCH_CARRY: NonNullable<ProviderLifecycle['switchCarry']> = Object.freeze({
  /** A launch of tab `sessionId` on this computer (null: one that runs no Claude Code here). */
  launched(sessionId, launch) {
    try { localCarries().launched(sessionId, launch) } catch { /* the launch goes on */ }
  },
  /** A transcript path tab `sessionId`'s hooks or status line reported. */
  reported(sessionId, transcriptPath) {
    try { void localCarries().reported(sessionId, transcriptPath) } catch { /* the report goes on */ }
  },
  /** Tab `sessionId` closed. */
  forget(sessionId) {
    try { localCarries().forget(sessionId) } catch { /* nothing held */ }
  },
})

/** A prompt tab `sessionId`'s hooks reported (UserPromptSubmit): a prompt
 *  while a switched session's last report names the conversation it carried
 *  means Claude Code stayed on it (the gateway hands the transcript path over
 *  before the event). Never throws. */
export function claudeCarryPrompted(sessionId: string): void {
  try { localCarries().prompted(sessionId) } catch { /* the prompt goes on */ }
}
