// Isolated module for PTY lifecycle tracking.
// Separated from TerminalView so that HMR of components doesn't reset the Set.
import { forgetSpawnEnd } from './utils/spawnEndNotice'
import { partnerPtyIdOf, PARTNER_PLACES } from '../shared/multi-spawn-rule'

/** Session id -> the token of the spawn that started its current PTY. */
const spawnedPtys = new Map<string, number>()
let lastToken = 0

/** Session ids whose current start found a session running already and attached to it (kept over an update here, or kept on its machine). */
const takenOver = new Set<string>()

/** The session's current start took over a running session (2.1.3-beta.43, #877): its card is to have the status it had before. */
export function markTakenOver(sessionId: string): void {
  takenOver.add(sessionId)
}

export function isTakenOver(sessionId: string): boolean {
  return takenOver.has(sessionId)
}

export function hasSpawned(sessionId: string): boolean {
  return spawnedPtys.has(sessionId)
}

/** Record that a spawn of `sessionId` is starting, and return its token. The
 *  token stays the session's current one until the tracker is cleared (an
 *  exit, a Restart, a close) or another spawn replaces it; a view that is
 *  merely remounted (a partner-terminal restart re-keys the main view) keeps
 *  it. */
export function markSpawned(sessionId: string): number {
  const token = ++lastToken
  spawnedPtys.set(sessionId, token)
  takenOver.delete(sessionId)
  for (const listener of [...spawnListeners]) {
    try { listener(sessionId) } catch { /* a listener never stops a start */ }
  }
  return token
}

const spawnListeners = new Set<(sessionId: string) => void>()

/** 2.1.3-beta.34 (lane UH): be told when a session's PTY
 *  starts (markSpawned), so the restore notice drops a tab the moment it
 *  starts. Returns the way to stop listening. */
export function onSpawned(listener: (sessionId: string) => void): () => void {
  spawnListeners.add(listener)
  return () => { spawnListeners.delete(listener) }
}

/** The token of the spawn that started the session's current PTY, if any
 *  (P3.8 round 1: a typed command's Enter goes only to the run it was typed
 *  into). */
export function currentSpawnToken(sessionId: string): number | undefined {
  return spawnedPtys.get(sessionId)
}

/** Whether the spawn holding `token` is still this session's current one. */
export function isCurrentSpawn(sessionId: string, token: number | undefined): boolean {
  return token !== undefined && spawnedPtys.get(sessionId) === token
}

export function clearSpawned(sessionId: string): void {
  spawnedPtys.delete(sessionId)
  takenOver.delete(sessionId)
}

/** `restart`: a Restart ends the session's processes (their next ones
 *  follow, a hidden partner's when its view is shown), so main does not take
 *  their exits as the session's end (P3.16a round 2, Q5). Absent: a close.
 *  `keepPartner` (with `restart`): a partner terminal
 *  that runs is left running (a tab that starts again on its own). */
export function killSessionPty(sessionId: string, opts: { restart?: boolean; keepPartner?: boolean } = {}): void {
  spawnedPtys.delete(sessionId)
  takenOver.delete(sessionId)
  // Closed, or restarted afresh: a start-ended report kept for a view that
  // never listened belongs to the run that is going (utils/spawnEndNotice).
  forgetSpawnEnd(sessionId)
  const kill = (id: string) => (opts.restart ? window.electronAPI.pty.kill(id, 'restart') : window.electronAPI.pty.kill(id))
  kill(sessionId)
  // Also kill the partner PTYs (both, on a session on another machine:
  // Command buttons v1, ADR-040): a Restart only one that was spawned; a
  // close always, so main ends a partner's record too when a Restart ended
  // its process and its view was not shown again (fixer 3, F1).
  if (opts.restart && opts.keepPartner) return
  for (const place of PARTNER_PLACES) {
    const partnerId = partnerPtyIdOf(sessionId, place)
    if (spawnedPtys.has(partnerId) || !opts.restart) {
      spawnedPtys.delete(partnerId)
      kill(partnerId)
    }
  }
}
