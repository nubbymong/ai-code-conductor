// src/main/effort-tracker.ts
// Live reasoning-effort tracker. Claude reports the active effort on every hook
// event as `payload.effort.level`; CCC's status strip otherwise only knows the
// effort the user picked THROUGH CCC, so a globally-set effort never shows. This
// reads the live value, dedupes per session, and pushes it to the renderer.
// Mirrors channel-permissions.ts (subscribe once at boot; push via webContents).
import { BrowserWindow } from 'electron'
import { onHookEvent } from './session-signals/hooks'
import { IPC } from '../shared/ipc-channels'
import type { HookEvent } from '../shared/hook-types'
import { getRegistry } from './model-registry-service'
import { sentinelObserve } from './sentinel/index'
import { hold } from './sessions/release-table'
import {
  noteSessionStart,
  noteSubagentStart,
  noteSubagentStop,
  noteBackgroundToolStart,
  noteBackgroundToolStop,
  noteTurnEnd,
  noteWorkEvent,
  isBackgroundContext,
} from './background-context'

// Tool calls that launch a BACKGROUND agent whose model/effort must not repaint
// the main strip. The tool's Pre/PostToolUse bracket the background window
// RACE-FREE (they fire on the main transcript, in order, around the whole
// agent), which is what the fire-and-forget SubagentStart signal cannot do.
// Names span CC versions/features: Task + Agent launch subagents; Workflow
// launches a dynamic workflow.
const BACKGROUND_SPAWN_TOOLS: ReadonlySet<string> = new Set(['Task', 'Agent', 'Workflow'])

// DELIBERATE behaviour change (spec 2026-06-11 §3/§4): unknown effort levels
// now display verbatim instead of being silently dropped. A hardcoded VALID set
// would re-create the documented restore crash (see pty-handlers.ts effortLevel
// comment). Unknown levels are also reported to the Sentinel observer seam so
// Phase 2 can detect new CC-shipped effort values automatically.

const lastBySession = new Map<string, string>()
let started = false

let effortObserver: ((value: string) => void) | null = null
/** Sentinel Trigger A hook (wired in Phase 2); test seam until then. */
export function setEffortObserver(fn: ((value: string) => void) | null): void { effortObserver = fn }
export const _setEffortObserverForTest = setEffortObserver

export function effortFromEvent(e: HookEvent): string | undefined {
  const eff = (e.payload as { effort?: unknown }).effort
  if (!eff || typeof eff !== 'object') return undefined
  const level = (eff as { level?: unknown }).level
  if (typeof level !== 'string' || !level) return undefined
  const known = getRegistry().effortLevels.some((l) => l.value === level)
  if (!known) { try { effortObserver?.(level) } catch { /* observer must not break tracking */ } }
  return level                                // permissive: unknown levels still display (spec §3/§4)
}

function pushEffort(sessionId: string, effortLevel: string): void {
  for (const w of BrowserWindow.getAllWindows()) {
    try { w.webContents.send(IPC.HOOKS_EFFORT_UPDATE, { sessionId, effortLevel }) } catch { /* window destroyed */ }
  }
}

function transcriptOf(e: HookEvent): string | undefined {
  const tp = (e.payload as { transcript_path?: unknown }).transcript_path
  return typeof tp === 'string' ? tp : undefined
}

function track(e: HookEvent): void {
  // #849: the agents and workflows at work, for the app log's minute line.
  noteWorkEvent(e)
  // Background-context lifecycle (see background-context.ts): anchor the main
  // transcript at SessionStart, bracket subagent/workflow-agent execution with
  // SubagentStart/Stop. These carry no effort we want to push.
  if (e.event === 'SessionStart') { noteSessionStart(e.sessionId, transcriptOf(e)); return }
  if (e.event === 'SubagentStart') { noteSubagentStart(e.sessionId, e.agentId); return }
  if (e.event === 'SubagentStop') { noteSubagentStop(e.sessionId, e.agentId); return }
  // Turn ended -> drop the session's last-effort so the map can't grow
  // unbounded, and clear any dangling subagent depth. Mirrors
  // channel-permissions.ts clearing per-session state on Stop.
  if (e.event === 'Stop') { lastBySession.delete(e.sessionId); noteTurnEnd(e.sessionId); return }

  // A background-spawning tool call (Task/Agent/Workflow) brackets the whole
  // background agent race-free. BOTH bracket ops run AFTER this event's own
  // effort is evaluated, so the spawn tool's own Pre/PostToolUse events are
  // themselves treated as still-background at the effort check:
  //   - PreToolUse: the main window's effort is still active, so it is pushed,
  //     THEN we enter background for the agent about to run.
  //   - PostToolUse: the closing event's own effort.level is the finishing
  //     agent's, not the main window's, so it stays SUPPRESSED (still in
  //     background); we exit only after. This mirrors SubagentStop, which never
  //     trusts its own event's effort, and closes a one-tick flicker to the
  //     subagent's / workflow agent's effort on the closing event that trusting
  //     it there would open (adversarial review, #285). The next genuine
  //     main-window event repaints the strip.
  const spawnTool = !!e.toolName && BACKGROUND_SPAWN_TOOLS.has(e.toolName)

  const level = effortFromEvent(e)
  // A subagent / workflow agent's effort must not repaint the main strip: its
  // PreToolUse/PostToolUse events reach the main session's hook endpoint, but
  // the effort is the agent's, not the main window's.
  if (level && e.sessionId
      && !isBackgroundContext(e.sessionId, transcriptOf(e), e)
      && lastBySession.get(e.sessionId) !== level) {
    lastBySession.set(e.sessionId, level)
    hold(e.sessionId, 'effort', forgetSessionEffort) // S2.9: let go of at the tab's session's end (release-table.ts)
    pushEffort(e.sessionId, level)
  }

  if (spawnTool && e.event === 'PreToolUse') noteBackgroundToolStart(e.sessionId, e)
  if (spawnTool && e.event === 'PostToolUse') noteBackgroundToolStop(e.sessionId, e)
}

/** Test seam. */
export function _emitForTest(e: HookEvent): void { track(e) }
/** Test seam. */
export function _resetEffort(): void { lastBySession.clear() }

/** Plan S2.6, H7: the session's end lets go of its last effort level (a
 *  session that ends mid-turn sends no Stop). The release table's effort
 *  row's release (held since S2.9: said where a level is kept, above). */
export function forgetSessionEffort(sessionId: string): void {
  lastBySession.delete(sessionId)
}

export function startEffortTracker(): void {
  if (started) return
  started = true
  // Wire Sentinel Trigger A: unknown effort levels are reported for registry
  // proposals. sentinelObserve is a no-op before initSentinel (fail-open).
  setEffortObserver((v) => { try { sentinelObserve({ kind: 'effort', value: v, source: 'hooks' }) } catch { /* must not break tracking */ } })
  // The gateway's events, from the session signals module (ADR-030 row 13).
  onHookEvent(track)
}

/** beta.34 S2.1.2: whether the last effort level is
 *  held for `sessionId` (lastBySession), for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function effortHeldForTest(sessionId: string): boolean {
  return lastBySession.has(sessionId)
}
