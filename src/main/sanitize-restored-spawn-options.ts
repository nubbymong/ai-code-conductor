/**
 * sanitize-restored-spawn-options.ts — fail-open repair of a RESTORED session's
 * persisted spawn fields (#397 Group 5).
 *
 * A relaunched session's spawn options come straight out of session-state.json.
 * When that file is corrupt (or was written by an older schema), two fields can be
 * invalid, and the strict spawnOptionsSchema parse in pty-handlers would reject the
 * WHOLE spawn on any of them — so the session never launches, defeating the goal
 * that a session on disk is always restartable.
 *
 * Repair them fail-OPEN, before the strict parse:
 *   - `resume` ({uuid,cwd}): an invalid uuid or cwd is DROPPED, and the spawn falls
 *     back to the resume picker. Dropping — never ACCEPTING — an invalid uuid keeps
 *     the charset guard that stops shell injection at the unquoted interpolation
 *     site; this helper only ever removes or floors, it never widens what the
 *     strict schema would accept.
 * What a harness's own options and fields are held to is its package's
 * (HarnessOptionsPart, each package's options.ts):
 *   - codex `permissionsPreset`: a missing/invalid preset is floored to the
 *     least-privilege 'read-only' so the codex session still launches.
 *   - codex `model`: an invalid one is DROPPED; the session launches on the
 *     CLI's default model.
 *   - codex `reasoningEffort`: one off CODEX_EFFORTS is DROPPED; the session
 *     launches on its model's default effort (P3.8).
 *   - codex `extraArgs`: a value codexExtraArgsProblem refuses is DROPPED; the
 *     session launches without them (P3.11). This runs on every pty:spawn.
 *
 * Every other field is left untouched and still strict-parses downstream. Pure and
 * dependency-injected for logging so it unit-tests without the Electron ABI (and
 * without pulling node-pty through pty-manager). Returns a shallow copy; never
 * mutates the input.
 */
import { UUID_RE } from './logging/transcript-discovery'
import { harnessOptionsParts } from './providers'
import { CODEX_MODEL_ID_MAX, CODEX_MODEL_ID_RE } from '../shared/model-registry'
import type { RestoredSpawnLaunch } from './providers/core'
import { CODEX_PERMISSION_PRESETS } from '../shared/types'

/** The Codex permission presets (the one list, src/shared/types.ts). 'plan'
 *  (P3.8, L2; round 2, PM1) is Claude's Plan mode launch option: it launches
 *  read-only, as 'read-only' does, then Codex's own /plan is typed into its
 *  first ready prompt. */
export const CODEX_PRESETS = CODEX_PERMISSION_PRESETS

// ── The spawn schema's own rules for the two persisted claude fields ─────────
// Exported and consumed by spawnOptionsSchema (pty-handlers) so the sanitizer
// and the strict parse can NEVER drift: what this module drops is exactly what
// the schema would reject (#413 review, S2). Values and comments live with the
// schema's fields — see pty-handlers for why each rule exists.

export const PERMISSION_MODES = ['default', 'acceptEdits', 'auto', 'plan', 'dontAsk', 'bypassPermissions', 'manual'] as const

/** A Codex model id (`gpt-5.5`, `gpt-oss:20b`, `provider/model`), bounded and
 *  charset-limited like the Claude model: it becomes a launch argument. The
 *  first character is alphanumeric, so the value can never read as a flag.
 *  '' means "no override", as for Claude. One definition, shared with the
 *  Codex picker (P3.8 round 1): it offers only ids that pass. */
export const CODEX_MODEL_MAX = CODEX_MODEL_ID_MAX
export const CODEX_MODEL_RE = CODEX_MODEL_ID_RE

/** The Codex CLI's reasoning efforts (its ReasoningEffort values, 0.153.4),
 *  the only values `-c model_reasoning_effort=<value>` is built from (P3.8,
 *  row 40). 'none' means "no override" to the spawn, as it always has. */
export const CODEX_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] as const

// The extra CLI arguments rules (both assistants) live in src/shared/extra-args.ts,
// so the session dialog reads the same rule; re-exported here for main.
export {
  EXTRA_ARGS_MAX,
  EXTRA_ARGS_CHARSET_RE,
  extraArgsBaseProblem,
  extraArgsRefineOk,
  claudeExtraArgsProblem,
  codexExtraArgWords,
  codexExtraArgsProblem,
} from '../shared/extra-args'

export function sanitizeRestoredSpawnOptions<T>(
  options: T,
  log: (msg: string) => void = () => {},
  launch: RestoredSpawnLaunch = {},
): T {
  const o = options as any
  if (!o || typeof o !== 'object') return options
  const out: any = { ...o }

  if (out.resume) {
    const r = out.resume
    const okUuid = r && typeof r.uuid === 'string' && UUID_RE.test(r.uuid)
    const okCwd = r && typeof r.cwd === 'string' && r.cwd.length >= 1 && r.cwd.length <= 4096
    if (!okUuid || !okCwd) {
      log('[pty] #397: dropping an invalid persisted resume target; falling back to the resume picker')
      out.resume = undefined
    }
  }

  // Each harness's own part of the request, by its package's checks
  // (HarnessOptionsPart): every harness's options object first, then the
  // fields a harness sends beside it.
  const parts = harnessOptionsParts()
  for (const [id, part] of parts) part.restoredOptions?.(out, out.provider === id, log)
  for (const [, part] of parts) part.restoredFields?.(out, log, launch)

  return out as T
}
