/**
 * app-session-durability.ts: the app's one session durability core
 * (session-durability.ts), composed from main's live sources. Kept out of
 * index.ts so the wiring itself is unit-testable without the Electron main
 * entry (tests/unit/main/app-session-durability.test.ts); index.ts calls it
 * once, at the same point it always composed the core.
 *
 * saveEnriched enriches each Claude session's exact resume target from the
 * live transcript binder, so every persisted file is resumable, not only the
 * graceful close (Group 1). flushOnExit persists the cached state on any
 * non-graceful exit (Group 2); clear (fixer 11) removes the saved file and
 * drops the cache on an intentional clear, whatever the removal did, so the
 * flush never resurrects a discarded set (F1). The binder is read
 * lazily per call: it may init after this module loads.
 *
 * persistOnMove saves the cached state when a tab's exact
 * bind moves it to another conversation (index.ts wires it to the binder
 * through initLogging), and loadNewest, the session:load step, takes each
 * Claude tab's conversation record when the saved file is behind it
 * (session-restore-newest.ts has the rules).
 *
 * Every save, and the start, keeps one conversation on one
 * tab (session-resume-enrich.ts, session-restore-newest.ts).
 */
import { createSessionDurability, type SessionDurability } from './session-durability'
import { saveSessionState, saveSessionStateDurable, loadSessionState, clearSessionState } from './session-state'
import { isExactBindSourceActive } from './hooks'
import { getTranscriptBinder, getLogSupervisor } from './logging/logging-service'
import { resolveResumeTargetFromTranscript } from './logging/transcript-discovery'
import { getKeptCodexConversation, uncertainCodexConversationIds, rememberUncertainCodexConversationsFrom } from './pty-manager'
import { remoteTabResumeTarget } from './remote-helper'
import { conversationRunningTimesForSave, rememberConversationRunningTimesFrom } from './conversation-running-time'
import { seedRestoredSessions } from './launch-one-at-a-time'
import { logInfo } from './debug-logger'
import { preferNewerConversationRecords, type ConversationRecord } from './session-restore-newest'
import { tryGetProvider } from './providers'
import type { ProviderId } from '../shared/providers'

/**
 * A tab's durable conversation record (the transcripts
 * database's session_conversation row), read through the logging worker.
 * Null when it has none, or when logging is off this run (no worker: nothing
 * to wait for). Rejects while the worker cannot answer yet, so the caller
 * asks again (session-restore-newest.ts).
 */
export async function readConversationRecord(sessionId: string): Promise<ConversationRecord | null> {
  const supervisor = getLogSupervisor()
  if (!supervisor) return null
  const rows = await supervisor.query('session-conversation', { sessionId })
  const row = (Array.isArray(rows) ? rows[0] : undefined) as Partial<ConversationRecord> | undefined
  return row && typeof row.uuid === 'string' && typeof row.path === 'string' && typeof row.updatedAt === 'number'
    ? { uuid: row.uuid, path: row.path, updatedAt: row.updatedAt }
    : null
}

/** Whether the transcript binder records the conversations of `provider`'s sessions. */
const recordsConversationsOf = (provider: ProviderId): boolean => tryGetProvider(provider)?.recordedByTranscriptBinder === true

export function createAppSessionDurability(): SessionDurability {
  return createSessionDurability({
    enrichDeps: {
      // #480: exact bind is the source of truth; the heuristic path is used only as
      // the hooks-off fallback (gated by isExactBindSourceActive) so this main-side
      // enrichment can never persist a cross-prone heuristic guess in the default
      // (hooks-on) config, matching the resume-handlers IPC.
      getExactResumeTarget: (id) => getTranscriptBinder()?.getExactResumeTarget(id) ?? null,
      getLatestTranscriptPath: (id) => getTranscriptBinder()?.getLatestTranscriptPath(id) ?? null,
      isExactBindSourceActive,
      // A session's last exact bind this run, kept after
      // its CLI exits or while a Restart's next run has not bound yet.
      getLastExactResumeTarget: (id) => getTranscriptBinder()?.getLastExactResumeTarget(id) ?? null,
      // A run that was given nothing that reports a move, with no report since.
      isConversationUnknown: (id) => getTranscriptBinder()?.conversationUnknown(id) === true,
      resolveResumeTargetFromTranscript,
      // Which tabs a bind stamps: asked of the tab's own provider.
      recordsConversationsOf,
      // P3.5: the conversation a Codex session is on, as main keeps it
      // (pty-manager); 2.1.3-beta.25 phase 2: for a tab on another machine,
      // the one its hook events named (remote-helper), so a restored tab
      // carries on with it there.
      getProviderResumeTarget: (id) => getKeptCodexConversation(id) ?? remoteTabResumeTarget(id) ?? null,
      // A Claude tab through the session
      // helper on another machine: the one its hook events there named.
      getRemoteResumeTarget: (id) => remoteTabResumeTarget(id) ?? null,
      // P3.6: the conversations a Switch account never carries, kept across a relaunch.
      getUncertainProviderConversations: uncertainCodexConversationIds,
      // P3.7: each conversation's running time, carried on across a relaunch.
      getConversationRunningTimes: conversationRunningTimesForSave,
      // A tab a save gives no conversation, since another tab has it.
      log: logInfo,
    },
    save: saveSessionState,
    // 2.1.3-beta.34 (freeze tracking): session:save's disk flush off the
    // main thread. Looked up when called.
    saveDurable: (state) => saveSessionStateDurable(state),
    load: loadSessionState,
    // Fixer 11: the session:clear path (index.ts) clears through the core,
    // which drops the cache whatever the clear did. Looked up when called.
    clear: () => clearSessionState(),
    // A closed session's kept last exact bind is dropped.
    retainSessions: (open) => { getTranscriptBinder()?.retainLastExact(open) },
    // P3.6: read back before any restored session respawns. P3.7: the running
    // times too, even when the uncertain list cannot be read back.
    readBack: (state) => {
      try {
        try {
          rememberUncertainCodexConversationsFrom(state)
        } finally {
          rememberConversationRunningTimesFrom(state)
        }
      } finally {
        // P3.13 (round 1, M1): the sessions saved at the last quit keep their
        // right to run beside another copy of a config that is not Multi Spawn
        // (the first load of this run only; launch-one-at-a-time.ts).
        seedRestoredSessions(state)
      }
    },
    // At the session:load, a Claude tab whose conversation
    // record the saved tab state is behind resumes the record's conversation
    // (session-restore-newest.ts has the rules). Which tabs is the provider
    // registry's answer, asked by each tab's own provider id: a provider
    // whose conversations the transcript binder records.
    preferNewer: (state) => preferNewerConversationRecords(state, {
      recordsConversationsOf,
      readRecord: readConversationRecord,
      resolveResumeTargetFromTranscript,
      log: logInfo,
    }),
    log: logInfo,
  })
}
