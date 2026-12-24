/**
 * resume-handlers.ts — the exact-conversation resume target IPC (bug #5, T8b).
 *
 * Moved here from the now-deleted logsdb-handlers.ts (Logs v2 deletion sweep,
 * T18). Behaviour is IDENTICAL: resolve a session's exact-conversation resume
 * target ({uuid,cwd}) from the latest bound transcript, or null. Fully fail-safe
 * (any miss => null) so the renderer's save-time enrichment simply omits the
 * field. Reaches the transcript binder via logging-service (never imports a DB).
 *
 * No default export (project convention).
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { getTranscriptBinder, getLogSupervisor } from '../logging/logging-service'
import { resolveResumeTargetFromTranscript } from '../logging/transcript-discovery'
import { isExactBindSourceActive } from '../hooks'
import { logWarn } from '../debug-logger'

const sessionIdSchema = z.string().min(1).max(200)

export function registerResumeHandlers(): void {
  // T8b (bug #5) + #480: resolve a session's exact-conversation resume target.
  // The live EXACT bind first; the durable session_conversation row (written on
  // every authenticated EXACT bind) when the session has none. A heuristic
  // (newest-file) guess is used only in the hooks-off fallback below, never with
  // hooks on — that folder scan is what resumed a sibling card's conversation
  // for same-repo sessions. Its callers are Save and close (App.tsx) and, from
  // 2.1.3-beta.24, a tab whose held terminal was lost, which starts again on
  // the conversation this names for its own id
  // (renderer/utils/heldTerminalLost.ts). Restore does not come here: it
  // resumes what session-state.json names, or the row when that file is
  // behind it (the session:load step,
  // session-restore-newest.ts has the rules). Returns {uuid,cwd} or null;
  // fully fail-safe (any miss => null) so the renderer's save-time enrichment
  // simply omits the field, and a lost tab starts as its own Restart does.
  ipcMain.handle(IPC.LOGS_GET_RESUME_TARGET, async (_e, sessionId: string) => {
    try {
      sessionIdSchema.parse(sessionId)
      let path: string | null = null
      // Prefer the LIVE exact bind. During a live session — including the
      // graceful close-all save that enriches session-state — it is the freshest
      // authoritative source, so a /clear rotation that has not yet flushed to
      // the durable table cannot make us persist a staler uuid (adversarial
      // round 1). Never getLatestTranscriptPath, which also returns heuristic
      // binds.
      path = getTranscriptBinder()?.getExactResumeTarget(sessionId) ?? null
      // Fall back to the durable record — the source after an app restart, when
      // the in-memory bind is gone. Not while main cannot know which conversation
      // this run is on: an earlier run's record would be a guess.
      if (!path && getTranscriptBinder()?.conversationUnknown(sessionId) !== true) {
        try {
          const rows = await getLogSupervisor()?.query('session-conversation', { sessionId })
          const row = rows?.[0] as { path?: string } | undefined
          if (row?.path) path = row.path
        } catch {
          /* durable lookup is best-effort; a miss simply yields null (fresh) */
        }
      }
      // #480 hooks-off fallback: when no EXACT source can arrive (hooks disabled
      // or gateway down), fall back to the heuristic bind and WARN, so a
      // hooks-off user still gets app-relaunch resume. Best-effort: it can cross
      // if several cards share one repo folder — the trade the exact-only path
      // makes for the default (hooks-on) config.
      if (!path && !isExactBindSourceActive()) {
        path = getTranscriptBinder()?.getLatestTranscriptPath(sessionId) ?? null
        if (path) {
          logWarn(`[resume] #480 hooks-off fallback for ${sessionId}: hooks inactive, using heuristic bind (best-effort; may cross if multiple cards share this repo)`)
        }
      }
      if (!path) return null
      return resolveResumeTargetFromTranscript(path)
    } catch {
      return null
    }
  })
}
