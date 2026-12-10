/**
 * aicc_planning#570 (beta.33 lane V5): the carry of a switched
 * conversation's workflow journals for the tabs of this computer
 * (carried-journals.ts holds its rules), with the doors the app calls:
 *
 *  - noteLocalClaudeLaunch: every launch of a tab (launch-bindings.ts);
 *  - noteLocalClaudeTranscript: every transcript path its hooks and status
 *    line report (index.ts, the transcript route's bind step);
 *  - noteLocalClaudePrompt: every prompt its hooks report, heard from the
 *    session signals module by startLocalJournalCarries (index.ts, at boot);
 *  - forgetLocalClaudeCarry: a close, not a Restart (pty-handlers.ts).
 *
 * Its carries write the arm and every answer to the main log
 * (makeLocalJournalCarries): a copy across accounts leaves a trace, and the
 * log line is the live check's proof. A module of its own so that
 * carried-journals.ts, whose patterns and bounds the remote script tables
 * read, imports no logger.
 */
import * as os from 'os'
import * as path from 'path'
import { logInfo } from '../debug-logger'
import { onHookEvent } from '../session-signals/hooks'
import { JournalCarries, type CarryLaunch } from './carried-journals'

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

/** A launch of tab `sessionId` on this computer (null: one that runs no Claude Code here). Never throws. */
export function noteLocalClaudeLaunch(sessionId: string, launch: CarryLaunch | null): void {
  try { localCarries().launched(sessionId, launch) } catch { /* the launch goes on */ }
}

/** A transcript path tab `sessionId`'s hooks or status line reported. Never throws. */
export function noteLocalClaudeTranscript(sessionId: string, transcriptPath: string): void {
  try { void localCarries().reported(sessionId, transcriptPath) } catch { /* the report goes on */ }
}

/** A prompt tab `sessionId`'s hooks reported (UserPromptSubmit). Never throws. */
export function noteLocalClaudePrompt(sessionId: string): void {
  try { localCarries().prompted(sessionId) } catch { /* the prompt goes on */ }
}

let started = false
/** Hear the hooks' prompts (UserPromptSubmit), once, at boot: a prompt
 *  while a switched session's last report names the conversation it
 *  carried means Claude Code stayed on it (the gateway hands the transcript
 *  path over before the event). */
export function startLocalJournalCarries(): void {
  if (started) return
  started = true
  onHookEvent((e) => { if (e.event === 'UserPromptSubmit' && typeof e.sessionId === 'string') noteLocalClaudePrompt(e.sessionId) })
}

/** Tab `sessionId` closed. */
export function forgetLocalClaudeCarry(sessionId: string): void {
  try { localCarries().forget(sessionId) } catch { /* nothing held */ }
}
