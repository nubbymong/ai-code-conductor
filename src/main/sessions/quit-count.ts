// How far a quit is (2.1.3-beta.42, WAIT42 PR 5, #823): the count the cover of a close says ("1 of 3 closed, 2 kept"). It covers every session,
// local and remote alike, so it lives with the session directory and not with the remote helper; pty-manager.ts has a line cap it may only go down.
import type { SessionsProgress } from '../../shared/app-steps'
import { currentRuns } from './session-directory'

/** What a quit tells the cover, once before the first session is asked to end and then after each one's own end. */
export type QuitProgress = (p: SessionsProgress) => void

/**
 * Whether this terminal is a remote session its machine keeps until it is ended (an SSH Persistent tab's, or one a tab attached to): a
 * quit lets go of it and does not end it, so a close counts it as kept, never as closed. Read before the quit asks any session to end.
 * It reads the one flag the remote helper's terminal carries and names no class, so a terminal that is not a remote helper's (a local
 * session's node-pty process) has none and reads false.
 */
export function keptThroughQuit(pty: unknown): boolean {
  return typeof pty === 'object' && pty !== null && (pty as { untilEnded?: unknown }).untilEnded === true
}

/**
 * How many sessions main holds right now that their machine keeps until they are ended (keptThroughQuit, read of each current run's terminal).
 * A quit and an update let go of these on every system and end none of them, whatever the answer of the update dialog: the cover of an update
 * says them with the local sessions it hands to the session helper, which is the dialog's own count (its keptCount: those kept there plus
 * those kept here). Read before anything is ended.
 */
export function keptRemoteSessions(): number {
  return currentRuns().filter((run) => keptThroughQuit(run.ptyProcess)).length
}

/**
 * Ends every session of a quit with `endOne` (all at once, each waited for as its own promise) and tells `progress` how far it is: once with
 * the whole count BEFORE the first session is asked to end (a session its machine keeps is let go of and not ended: it is counted in `kept` and
 * left out of `total`), then after each session's own end with one more closed. A session force killed at the cap is closed too. A callback that
 * throws stops nothing, and with none given nothing is said and the quit is what it was.
 */
export async function exitAllCounted(
  ids: readonly string[],
  endOne: (id: string) => Promise<void>,
  ptyOf: (id: string) => unknown,
  progress?: QuitProgress,
): Promise<void> {
  const kept = new Set(ids.filter((id) => keptThroughQuit(ptyOf(id))))
  const say = (closed: number): void => {
    try { progress?.({ total: ids.length - kept.size, closed, kept: kept.size }) } catch { /* a word on a cover never stops a quit */ }
  }
  let closed = 0
  say(closed)
  await Promise.all(ids.map(async (id) => {
    await endOne(id)
    if (!kept.has(id)) say(++closed)
  }))
}
