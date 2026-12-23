// What a Codex session on another machine sends the app through the session
// helper there, past its terminal (2.1.3-beta.25 plan phase 3):
// its hook events and its status line, each cut to a
// keep-list here and read field by field, so nothing the host writes reaches
// the app in any other shape.
//
// - Hook events. The app keeps what the attention mark, the canvas notes'
//   turn boundary and the conversation need (CODEX_REMOTE_HOOK_KEEP): the
//   event's kind, Codex's conversation id, and the turn, tool, call and agent
//   ids the attention mark pairs a question with its own answer by
//   (attention-source.ts). Each must be of its own shape (codexRemoteHookFields):
//   a field too long, of another type, or holding a path is dropped. Prompts,
//   tool inputs and results, the transcript path and the folder never come.
// - The status line. Codex has no status command; the helper's hook mode, at
//   each of Codex's hook events, reads Codex's one session file for the
//   conversation (helper/src/codex_status.rs) and posts only numbers and
//   labels: the model, the effort, the token counts, the context window and
//   the account's limits, the time of each report and the helper's own clock
//   when it made the status. No conversation text leaves the host. The app cuts the status to CODEX_REMOTE_STATUS_KEEP and
//   maps it as the local tail maps Codex's session file (telemetry.ts
//   mapTokenCountToStatusline, withAllowance), field by field again here.
//
// Pure, with no import that reaches Electron: core loads it under plain Node
// too (tests/live/remote-helper-device.live.ts).
import { normaliseCodexRateLimits, mergeAllowanceReadings, withAllowance, isoFromEpochMs, CODEX_DEFAULT_LIMIT_ID } from './rate-limits'
import type { AllowanceReading } from '../../../shared/usage-types'
import { CODEX_CONVERSATION_ID_RE } from './rollout-lookup'
import { computeCodexCostUsd } from './pricing'
import { effortWord } from '../../../shared/effort-word'
import type { RemoteStatusLine } from '../types'
import type { RunRights } from '../../../shared/types'

/** What of a hook event the app keeps for a Codex session on another machine. */
export const CODEX_REMOTE_HOOK_KEEP: readonly string[] = ['hook_event_name', 'session_id', 'turn_id', 'tool_name', 'tool_use_id', 'agent_id']

/** A hook kind: one plain word. */
const HOOK_KIND_RE = /^[A-Za-z]{1,64}$/
/** A turn, tool or call id as Codex writes them: no space, no slash, no
 *  backslash, so a path is never one. */
const HOOK_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/

/** The shape each kept hook field must have. */
const HOOK_FIELD_SHAPES: Readonly<Record<string, RegExp>> = {
  hook_event_name: HOOK_KIND_RE,
  session_id: CODEX_CONVERSATION_ID_RE,
  turn_id: HOOK_ID_RE,
  tool_name: HOOK_ID_RE,
  tool_use_id: HOOK_ID_RE,
  agent_id: HOOK_ID_RE,
}

/** A hook event's payload, already cut to CODEX_REMOTE_HOOK_KEEP, with every
 *  field that is not a string of its own shape dropped. Untrusted input. */
export function codexRemoteHookFields(payload: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [name, shape] of Object.entries(HOOK_FIELD_SHAPES)) {
    const v = Object.prototype.hasOwnProperty.call(payload, name) ? payload[name] : undefined
    if (typeof v === 'string' && shape.test(v)) out[name] = v
  }
  return out
}

/** What of a status the app keeps for a Codex session on another machine:
 *  the payload the helper's hook mode posts (helper/src/codex_status.rs). */
export const CODEX_REMOTE_STATUS_KEEP: readonly string[] = [
  'model', 'effort', 'window',
  'tokens.input', 'tokens.cached', 'tokens.output', 'tokens.reasoning', 'tokens.total',
  'last.input', 'last.output',
  'limits.id', 'limits.plan',
  'limits.primary.used', 'limits.primary.minutes', 'limits.primary.resets',
  'limits.secondary.used', 'limits.secondary.minutes', 'limits.secondary.resets',
  // 2.1.3-beta.42 (PARI42 PR 8): the time of the line that gave `limits`, which need not be the count's `at`.
  'limits.at',
  'at',
  // The helper's own clock when it made the status (PARI42 PR 8): a report's age is that clock less the report's time.
  'now',
  // 2.1.3-beta.42 (PARI42 PR 8): from helper 0.5.0, the newest report of each limit by its id, the lines and the time.
  'reports[].id', 'reports[].name', 'reports[].plan', 'reports[].at',
  'reports[].primary.used', 'reports[].primary.minutes', 'reports[].primary.resets',
  'reports[].secondary.used', 'reports[].secondary.minutes', 'reports[].secondary.resets',
  'reports[].credits.has', 'reports[].credits.unlimited', 'reports[].credits.balance', 'reports[].credits.none',
  'lines.added', 'lines.removed', 'ms',
  // 2.1.3-beta.42 (#847): from helper 0.5.0, what the conversation's settings say the session may do, labels alone.
  'rights.turn.sandbox', 'rights.turn.asks', 'rights.turn.reviewer', 'rights.turn.wider', 'rights.turn.plan',
  'rights.conv.sandbox', 'rights.conv.asks', 'rights.conv.reviewer', 'rights.conv.wider', 'rights.conv.plan',
]

/** The words a set of rights may be said in (shared/types.ts RunRights); any other is none. */
const SANDBOX_WORDS: readonly RunRights['sandbox'][] = ['read-only', 'workspace', 'none', 'other']
const ASKS_WORDS: readonly RunRights['asks'][] = ['on-request', 'never', 'other']
const REVIEWER_WORDS: readonly RunRights['reviewer'][] = ['user', 'assistant', 'other']

/** One set of rights from a machine, each field of its closed list, else none at all. */
function rightsOf(raw: unknown): RunRights | undefined {
  const r = objectAt(raw)
  const sandbox = SANDBOX_WORDS.find((w) => w === r.sandbox)
  const asks = ASKS_WORDS.find((w) => w === r.asks)
  const reviewer = REVIEWER_WORDS.find((w) => w === r.reviewer)
  if (!sandbox || !asks || !reviewer) return undefined
  return { sandbox, asks, reviewer, ...(r.wider === true ? { wider: true as const } : {}), ...(r.plan === true ? { plan: true as const } : {}) }
}

/** The most reports read of one status (the helper sends at most 8). */
const REPORTS_MAX = 8
/** A limit's id as Codex names it. */
const LIMIT_ID_RE = /^[A-Za-z0-9._-]{1,64}$/

/** A model as Codex names it (the launch's own model charset). */
const MODEL_RE = /^[A-Za-z0-9._:-]{1,64}$/
/** The reading's time: an ISO instant in UTC, as Codex stamps each line. */
const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/
/** A plan as Codex names it. */
const PLAN_RE = /^[a-z_]{1,32}$/

/** The largest integer the app reads exactly. */
const MAX_COUNT = Number.MAX_SAFE_INTEGER

const objectAt = (v: unknown): Readonly<Record<string, unknown>> =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
/** A count: a whole number from 0, within what the app reads exactly. */
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_COUNT ? v : undefined)
/** A label of `re`'s shape. */
const label = (v: unknown, re: RegExp): string | undefined => (typeof v === 'string' && re.test(v) ? v : undefined)
/** A percentage as Codex reports one used: a finite number from 0 to 1000. */
const percent = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? v : undefined)

/** One limit window as the rollout's rate_limits names it (rate-limits.ts
 *  reads it again: its window length and reset bounds). */
function windowOf(raw: unknown): Record<string, number> | undefined {
  const w = objectAt(raw)
  const used = percent(w.used)
  if (used === undefined) return undefined
  const minutes = count(w.minutes)
  const resets = count(w.resets)
  return { used_percent: used, ...(minutes !== undefined ? { window_minutes: minutes } : {}), ...(resets !== undefined ? { resets_at: resets } : {}) }
}

/** A report's credits as the rollout's rate_limits names them: null for "none now", none for no statement. */
function creditsOf(raw: unknown): Record<string, unknown> | null | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const c = objectAt(raw)
  return c.none === true ? null : { has_credits: c.has, unlimited: c.unlimited, balance: c.balance }
}

/** A report stamped later than the status that carries it, by more than this, is of no usable time (the same clock made both). */
const REPORT_AHEAD_MAX_MS = 60_000

/**
 * When one report was read, by this computer's clock: the age it had on the machine (the status's own clock, `machineNow`, less the
 * report's time `at`) taken from `now` here, so a wrong clock there does no harm, and an old report is as old here. Null when
 * either is unknown or the report is later than its status by more than that: a time not known, never now.
 */
function readHere(at: number, machineNow: number | undefined, now: number): number | null {
  if (machineNow === undefined || !Number.isFinite(at) || at > machineNow + REPORT_AHEAD_MAX_MS) return null
  return now - Math.max(0, machineNow - at)
}

/**
 * One reading of the reports a status holds (`reports`, the newest of each limit), read by the rules the local tail reads a
 * rollout by (rate-limits.ts), each with its own age (readHere). Null when none reads.
 */
function reportsReading(payload: Readonly<Record<string, unknown>>, now: number): AllowanceReading | null {
  if (!Array.isArray(payload.reports)) return null
  const machineNow = count(payload.now)
  const reports = payload.reports.slice(0, REPORTS_MAX).map((raw) => {
    const r = objectAt(raw)
    const at = label(r.at, AT_RE)
    return { r, at: at ? Date.parse(at) : NaN }
  })
  // Oldest first, as the merge takes them.
  reports.sort((a, b) => (Number.isFinite(a.at) ? a.at : -Infinity) - (Number.isFinite(b.at) ? b.at : -Infinity))
  return mergeAllowanceReadings(reports.map(({ r, at }) => {
    const id = label(r.id, LIMIT_ID_RE)
    if (!id) return null
    const primary = windowOf(r.primary)
    const secondary = windowOf(r.secondary)
    const plan = label(r.plan, PLAN_RE)
    const credits = creditsOf(r.credits)
    const raw = {
      limit_id: id,
      ...(typeof r.name === 'string' ? { limit_name: r.name } : {}),
      ...(plan ? { plan_type: plan } : {}),
      ...(primary ? { primary } : {}),
      ...(secondary ? { secondary } : {}),
      ...(credits !== undefined ? { credits } : {}),
    }
    return normaliseCodexRateLimits(raw, 'rollout', readHere(at, machineNow, now), now)
  }))
}

/**
 * The tab's status line from one status, already cut to
 * CODEX_REMOTE_STATUS_KEEP, as the local tail shows one (telemetry.ts): the
 * model and effort, the token counts, the context window and how full it is
 * (the last response's tokens over it, else the conversation's total), the
 * cost of the counts at this computer's own price list (2.1.3-beta.42, PARI42
 * PR 6, D33: the one sum the local tail makes, pricing.ts computeCodexCostUsd;
 * the host sends the counts only, never a price), and
 * the default limit's five-hour and weekly use with their resets. From helper
 * 0.5.0 (2.1.3-beta.42, PARI42 PR 8) every limit the session file reports, by
 * its name, goes as `machineLimits`, the account's credits as `machineCredits`
 * (main alone turns them into the strip's fields; no host can set them), and
 * the lines and time as the local tail shows them. No path. Every
 * field of another shape is dropped. Null when nothing is left to show.
 * `now` is the clock the limits' reset bounds are read against. A status
 * with a count and no five-hour or weekly window also carries
 * `allowanceReported` (CXF38 part 2), never credits.
 */
export function codexRemoteStatusLine(payload: Readonly<Record<string, unknown>>, now: number = Date.now()): RemoteStatusLine | null {
  const s: RemoteStatusLine = {}
  const model = label(payload.model, MODEL_RE)
  if (model) s.model = model
  // The one bound for an effort word from a machine (shared/effort-word.ts), the same the Claude Code mapping takes.
  const effort = effortWord(payload.effort)
  if (effort) s.reasoningEffort = effort
  const tokens = objectAt(payload.tokens)
  const output = count(tokens.output)
  if (output !== undefined) s.outputTokens = output
  // D33: the counts times this computer's prices, as telemetry.ts mapTokenCountToStatusline makes it: none for a model with no
  // price, and none unless the input and output counts are whole numbers and the cached count is one or not sent (not sent reads as
  // none cached; one that is not a count prices nothing, rather than a guess).
  const input = count(tokens.input)
  const cached = tokens.cached === undefined ? 0 : count(tokens.cached)
  if (model && input !== undefined && output !== undefined && cached !== undefined) {
    const cost = computeCodexCostUsd(model, { inputTokens: input, cachedInputTokens: cached, outputTokens: output })
    if (cost !== null && Number.isFinite(cost)) s.costUsd = cost
  }
  const window = count(payload.window)
  if (window !== undefined && window > 0) {
    s.contextWindowSize = window
    const last = objectAt(payload.last)
    const lastTokens = (count(last.input) ?? 0) + (count(last.output) ?? 0)
    const inWindow = lastTokens > 0 ? lastTokens : count(tokens.total)
    // The strip's "N / window" is the tokens occupying the window, the figure
    // the share is measured from, not the conversation's
    // cumulative input, which passes the window after a few turns.
    if (inWindow !== undefined) {
      s.inputTokens = inWindow
      s.contextUsedPercent = Math.min(100, (inWindow / window) * 100)
    }
  }
  const lines = objectAt(payload.lines)
  const added = count(lines.added)
  const removed = count(lines.removed)
  if (added !== undefined && removed !== undefined) {
    s.linesAdded = added
    s.linesRemoved = removed
  }
  const ms = count(payload.ms)
  if (ms !== undefined) s.totalDurationMs = ms
  const rights = objectAt(payload.rights)
  const turn = rightsOf(rights.turn)
  const conv = rightsOf(rights.conv)
  if (turn || conv) s.machineRights = { ...(turn ? { turn } : {}), ...(conv ? { conv } : {}) }
  const reading = reportsReading(payload, now)
  if (reading) {
    const { usageBuckets, allowanceCredits, windowsTimeUnknown, ...allowance } = withAllowance<RemoteStatusLine>({}, reading, true)
    Object.assign(s, allowance)
    // The pair's time is not known: told to main, which draws it so and files nothing.
    if (windowsTimeUnknown) s.machineTimeUnknown = true
    if (usageBuckets) s.machineLimits = usageBuckets as RemoteStatusLine['machineLimits']
    s.machineCredits = allowanceCredits ?? null
  }
  const limits = objectAt(payload.limits)
  const primary = windowOf(limits.primary)
  const secondary = windowOf(limits.secondary)
  if (!reading && (primary || secondary)) {
    const id = label(limits.id, /^[A-Za-z0-9._-]{1,64}$/)
    const plan = label(limits.plan, PLAN_RE)
    // A holder from before the status's clock sends none: its pair is read as it always was (no time of its own).
    const machineNow = count(payload.now)
    // The pair's own line's time. A helper that sends its clock dates its limits line (`limits.at`) whenever that line's time
    // reads, so without it the time is not known, never the count's; an older helper sends neither, and takes the count's.
    const at = label(machineNow !== undefined || limits.at !== undefined ? limits.at : payload.at, AT_RE)
    const atMs = at ? Date.parse(at) : NaN
    const readAt = machineNow === undefined ? (Number.isFinite(atMs) ? atMs : null) : readHere(atMs, machineNow, now)
    const raw = { ...(id ? { limit_id: id } : {}), ...(plan ? { plan_type: plan } : {}), ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) }
    const reading = normaliseCodexRateLimits(raw, 'rollout', readAt, now)
    const main = reading?.limits.find((l) => l.limitId === CODEX_DEFAULT_LIMIT_ID)
    if (main?.primary) {
      s.rateLimitCurrent = Math.round(main.primary.usedPercent)
      const iso = isoFromEpochMs(main.primary.resetsAt)
      if (iso) s.rateLimitCurrentResets = iso
    }
    if (main?.secondary) {
      s.rateLimitWeekly = Math.round(main.secondary.usedPercent)
      const iso = isoFromEpochMs(main.secondary.resetsAt)
      if (iso) s.rateLimitWeeklyResets = iso
    }
    if (machineNow !== undefined && (main?.primary || main?.secondary)) {
      if (readAt === null) s.machineTimeUnknown = true
      else s.rateLimitsAt = readAt
    }
  }
  // CXF38 part 2 (2.1.3-beta.38): a count (the conversation's token totals)
  // is from the token_count Codex writes its rate limits on; one that came
  // with no five-hour or weekly window reported none, so none is coming (the
  // strip says not reported, once, and stops waiting). Main's mark alone: the host's own keys never reach
  // here (the keep-list), and its credits never do (the helper posts none).
  const counted = [tokens.input, tokens.cached, tokens.output, tokens.reasoning, tokens.total].some((v) => count(v) !== undefined)
  if (counted && s.rateLimitCurrent === undefined && s.rateLimitWeekly === undefined) s.allowanceReported = true
  return Object.keys(s).length > 0 ? s : null
}
