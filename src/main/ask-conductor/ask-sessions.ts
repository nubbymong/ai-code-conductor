// Which sessions are Ask Conductor on Claude Code, as main launched them
// (2.1.3-beta.34, the approved "Ask Conductor with mods" v2, canvas 5811407c).
//
// pty:spawn knows a launch is Ask Conductor's (ipc/pty-handlers.ts, its Ask
// block, where the help folder is rebuilt); the places that act on it later
// do not: the Claude Code spawn's environment (providers/claude/spawn.ts),
// which carries the Ask mod's folder for this session alone, the session's
// settings file (hooks/per-session-settings.ts), which pre-allows the
// read-only app_state tool, and the Conductor MCP server, which offers that
// tool to an Ask Conductor session and to no other. pty:spawn marks the
// launch here right before it hands it on, and clears the mark for any other
// launch of the same id; a session that ends is forgotten.
//
// Main only: nothing from the window sets a mark but pty:spawn's own Ask
// branch, which runs only for a launch it has made Ask Conductor's (the help
// folder rebuilt and set as its working folder).

interface AskLaunch {
  /** The Ask mod's folder for this launch, or null: no mod (an older Claude
   *  Code, a folder that could not be written, a session on another machine). */
  modDir: string | null
}

const launches = new Map<string, AskLaunch>()

/** pty:spawn, right before an Ask Conductor launch on Claude Code is handed on. */
export function markAskLaunch(sessionId: string, modDir: string | null): void {
  launches.set(sessionId, { modDir })
}

/** pty:spawn, for any other launch of the id; and a session that ends. */
export function forgetAskLaunch(sessionId: string): void {
  launches.delete(sessionId)
}

/** The session's latest launch was Ask Conductor's, on Claude Code. */
export function isAskConductorSession(sessionId: string | null | undefined): boolean {
  return typeof sessionId === 'string' && launches.has(sessionId)
}

/** The Ask mod's folder for the session's launch, or null: not an Ask
 *  Conductor launch, or one without the mod. */
export function askModDirFor(sessionId: string | null | undefined): string | null {
  if (typeof sessionId !== 'string') return null
  return launches.get(sessionId)?.modDir ?? null
}

export function _resetAskLaunchesForTest(): void {
  launches.clear()
}
