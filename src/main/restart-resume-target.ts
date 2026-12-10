/**
 * T8b (bug #5): the conversation a Claude Code tab's Restart or Switch
 * account carries on with, read off the transcript binder.
 *
 * In-session Restart / Switch account REUSE the session id: the renderer's
 * kill (`pty:kill`, reason 'restart') comes first, then the spawn. The old
 * run's end clears the binder's bind for the id (endRun, at its exit), so the
 * spawn reads the live conversation's resume target at its top, before its
 * own kill (pty-manager.ts spawnPty), and that works while the old CLI is
 * still winding down. A HELD session (the session helper on this computer)
 * ends at once: its exit reaches the app about 20 ms after the Restart's kill,
 * before the spawn, so the spawn found the bind cleared and showed the list of
 * earlier conversations (2.1.3-beta.19 fix round; on published beta.18 too:
 * 'Killing PTY' 05:53:18.682Z, 'PTY exited ... code 1' 18.704Z, 'Spawning
 * PTY' 18.724Z, 'resume=none'). So a Restart's kill reads it too, before the
 * session is killed, and the spawn that follows takes that one when the
 * binder no longer holds one. Only for a run whose spawn could read one (a
 * Claude Code session on this computer, not a terminal, not over SSH: the
 * binder tracks those transcripts only). A close drops what a Restart kept;
 * the next spawn of the id takes it, once, whatever it is.
 *
 * Fail-open everywhere: a miss leaves no target and the spawn falls back to
 * its usual behaviour.
 */
import { getTranscriptBinder } from './logging/logging-service'
import { isExactBindSourceActive } from './hooks'
import { resolveResumeTargetFromTranscript } from './logging/transcript-discovery'
import { logInfo, logWarn } from './debug-logger'
import { onFreshStart } from './fresh-conversation'

export interface ResumeTarget { uuid: string; cwd: string }

/**
 * aicc_planning#235: the conversation a Claude Code launch of `sessionId` may
 * resume, its restored tab's target or the one its Restart carries on with.
 * A conversation that another tab's live run is on (that tab's exact bind
 * owns it, the transcript binder's one-owner rule) is not resumed: two CLIs
 * would write one transcript. A restored tab not started yet still carries
 * its target on the renderer's record after another tab opened that
 * conversation with /resume, and nothing else stops it. The launch then
 * starts without it, in the tab's own folder, and the log says why. The
 * tab's own conversation, or one no live tab is on, passes as it is; so does
 * every target when the binder cannot say (logging off, or its answer
 * fails). The binder only ever owns conversations it records, so another
 * provider's target passes.
 */
export function resumableTarget<T extends ResumeTarget>(sessionId: string, target: T | undefined): T | undefined {
  if (!target) return target
  try {
    const owner = getTranscriptBinder()?.liveOwnerOf(target.uuid) ?? null
    if (owner === null || owner === sessionId) return target
    logInfo(`[pty] T8b resume target dropped for ${sessionId}: tab ${owner} is live on conversation ${target.uuid}, and one conversation is never resumed by two tabs, so this tab starts without it`)
    return undefined
  } catch (err) {
    logWarn(`[pty] T8b could not ask which tab is live on conversation ${target.uuid} for ${sessionId}, so it is resumed as asked: ${(err as Error)?.message ?? err}`)
    return target
  }
}

/** Each session's latest run: whether its spawn could read a target. */
const readableRuns = new Map<string, boolean>()
/** What a Restart's kill read, by session id, until the next spawn of the id takes it. */
const keptByRestart = new Map<string, ResumeTarget>()
// planning #533: a tab that asks for a new conversation lets go of the target its Restart's kill read
// (fresh-conversation.ts), even when that start is then refused.
onFreshStart((sessionId) => { keptByRestart.delete(sessionId) })

/** The conversation the binder holds for the session now; null when none. */
function readNow(sessionId: string): ResumeTarget | null {
  try {
    // #480: resume ONLY from an EXACT (authenticated) bind. The previous
    // getLatestTranscriptPath() also returned heuristic binds — a newest-file
    // scan of the shared per-repo transcript folder — which resumed a SIBLING
    // card's conversation when several cards ran in one repo. An exact-only
    // capture means "resume the conversation the hook confirmed for THIS
    // session, or start fresh"; a fresh start beats reopening a stranger.
    const binder = getTranscriptBinder()
    let latest = binder?.getExactResumeTarget(sessionId) ?? null
    // Hooks-off fallback: when no EXACT source can ever arrive (hooks disabled
    // or gateway down), fall back to the heuristic bind and WARN. In that
    // degraded config there is no authenticated source, so best-effort resume
    // beats never resuming — but it can cross if cards share a repo folder.
    if (!latest && !isExactBindSourceActive()) {
      latest = binder?.getLatestTranscriptPath(sessionId) ?? null
      if (latest) {
        logWarn(`[pty] #480 hooks-off resume fallback for ${sessionId}: hooks inactive, using heuristic bind ${latest} (best-effort; may cross if multiple cards share this repo)`)
      }
    }
    return latest ? resolveResumeTargetFromTranscript(latest) : null
  } catch (err) {
    logWarn(`[pty] T8b resume-target capture failed for ${sessionId}: ${(err as Error)?.message ?? err}`)
    return null
  }
}

/**
 * The spawn's capture, at its top, before its own kill: the target the
 * binder holds now, else the one the Restart's kill before it read (a held
 * session's exit came in between). `readable`: this spawn is of a Claude Code
 * session on this computer, not a terminal, not over SSH; otherwise none.
 * What a Restart kept is taken either way, and the run's kind remembered for
 * its own Restart.
 */
export function captureResumeTarget(sessionId: string, readable: boolean): ResumeTarget | null {
  const kept = keptByRestart.get(sessionId) ?? null
  keptByRestart.delete(sessionId)
  readableRuns.set(sessionId, readable)
  if (!readable) return null
  return readNow(sessionId) ?? kept
}

/**
 * A kill of the session (pty-manager.ts killPty). A Restart's reads the
 * target now, before the session is killed, when its run's spawn could read
 * one; a close drops what was kept and forgets the run; any other kill (a
 * spawn's own, a quit) drops what was kept.
 */
export function noteKillForResume(sessionId: string, reason: 'restart' | 'close' | undefined): void {
  keptByRestart.delete(sessionId)
  if (reason === 'close') { readableRuns.delete(sessionId); return }
  if (reason !== 'restart' || readableRuns.get(sessionId) !== true) return
  const target = readNow(sessionId)
  if (target) keptByRestart.set(sessionId, target)
}

/** beta.34 S2.1.2 (planning #307 phase 3): whether each of this module's
 *  per-tab stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function resumeStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { readableRuns: readableRuns.has(sessionId), keptByRestart: keptByRestart.has(sessionId) }
}
