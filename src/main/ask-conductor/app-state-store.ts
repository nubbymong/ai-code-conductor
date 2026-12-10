// The newest app state the window handed main for Ask Conductor (2.1.3-beta.34,
// the approved "Ask Conductor with mods" v2): what the Conductor MCP server's
// read-only `app_state` tool answers. Kept in memory only, never written.
//
// Every value is rebuilt by readAskAppState (shared/ask-app-state.ts) on the
// way in, so what is kept is the allowlist's fields and nothing else; a value
// that is not one is refused and the kept one stays.
import { readAskAppState, type AskAppState } from '../../shared/ask-app-state'

/** A value older than this is no longer live: the tool still answers it,
 *  marked stale, so the session can say how old it is. */
export const ASK_APP_STATE_STALE_MS = 60_000

let latest: { state: AskAppState; receivedAt: number } | null = null

/** The window's newest value: kept when it reads as one. */
export function noteAskAppState(raw: unknown, now: number = Date.now()): boolean {
  const state = readAskAppState(raw)
  if (!state) return false
  latest = { state, receivedAt: now }
  return true
}

/** What the tool answers: the newest value and whether it is live, or null
 *  before the window has handed one. */
export function askAppStateNow(now: number = Date.now()): { state: AskAppState; live: boolean } | null {
  if (!latest) return null
  return { state: latest.state, live: now - latest.receivedAt <= ASK_APP_STATE_STALE_MS }
}

export function _resetAskAppStateForTest(): void {
  latest = null
}
