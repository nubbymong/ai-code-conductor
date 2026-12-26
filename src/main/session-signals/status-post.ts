// src/main/session-signals/status-post.ts
// The status line a session POSTs to the app, and the one shape filter every
// status payload passes (2.1.3-beta.40, lane LEG39, PR 6: moved here from
// statusline-watcher.ts, with the SSH terminal sentinel path deleted).
//
// Since the harmonise-remote unification the primary delivery for a session
// that runs on this computer is an HTTP POST to the Conductor MCP server's
// /status endpoint, which binds the payload to the session its credential was
// issued for and lands in deliverStatusPost. The status file watch
// (status-file.ts) is the local fallback (MCP server unbound, stale per-session
// settings); a tab through the session helper has its own entry
// (helper-status.ts). All three pass sanitiseStatusPayload and then the same
// fan-out (status.ts deliverStatus).
import type { BrowserWindow } from 'electron'

import { logWarn } from '../debug-logger'
import { sanitiseTranscriptPath } from '../logging/transcript-discovery'
import type { StatuslineData } from '../../shared/types'
import { deliverStatus } from './status'

/** The window the status line reaches, set once by the file watch's start
 *  (status-file.ts startStatuslineWatcher). Until then a payload has no window
 *  to reach and is dropped. */
let statusWindow: (() => BrowserWindow | null) | null = null

export function setStatusWindow(getWindow: (() => BrowserWindow | null) | null): void {
  statusWindow = getWindow
}

export function getStatusWindow(): (() => BrowserWindow | null) | null {
  return statusWindow
}

/** Sessions a refused update has been logged for: one line per session, so
 *  a stream of them cannot fill the log. Bounded; cleared when full. */
const otherSessionLogged = new Set<string>()
const OTHER_SESSION_LOGGED_MAX = 256

/** Whether a payload naming `named` is taken for the session `from` it
 *  arrived from: only when they are the same session. Said once per session
 *  in the log, with neither the payload nor the session it named. */
export function isOwnSession(named: unknown, from: string, via: string): boolean {
  if (named === from) return true
  if (!otherSessionLogged.has(from)) {
    if (otherSessionLogged.size >= OTHER_SESSION_LOGGED_MAX) otherSessionLogged.clear()
    otherSessionLogged.add(from)
    logWarn(`[status-post] a status update from session ${from} (${via}) named another session; not taken`)
  }
  return false
}

/**
 * Deliver a statusline payload that arrived as a STRING (not via the file
 * watcher) to the renderer. The one caller is the Conductor MCP server's
 * /status ingest, which binds the payload to the session its credential was
 * issued for before it gets here. Every payload passes the same shape filter
 * regardless of origin.
 */
export function deliverStatusPost(json: string): void {
  if (!statusWindow) return
  try {
    const parsed: unknown = JSON.parse(json)
    const data = sanitiseStatusPayload(parsed)
    if (!data) return
    deliverStatus(data, statusWindow)
  } catch { /* ignore malformed payloads */ }
}

/**
 * Length cap for every free string a status payload can carry.
 *
 * Adversarial review (ADR-009): the sanitiser bounded `sessionId` and nothing
 * else, so every other string -- model name, reset timestamps, account label --
 * was copied at whatever length the sender chose, on every tick, straight into
 * the renderer. 256 is generous for every real field (Claude's longest model
 * display name is well under 40) and the same bound `sessionId` already used.
 */
const STATUS_STRING_MAX = 256

/** Cap on `usageBuckets` entries. Real payloads carry 2-6 (5h + per-model weekly). */
const STATUS_BUCKETS_MAX = 32

/**
 * Maximum length of a remote account label, and the display charset it must
 * match. An email address and nothing else.
 *
 * THE single validator for this field (ADR-009), shared by the /status ingest
 * (sanitiseStatusPayload below) and the account label a tab through the session
 * helper reads on its host (helper-status.ts setHelperAccount). Both are fed by
 * a REMOTE host that chooses the value, both surface it as a label next to the
 * session. It is never interpreted, never a credential, never an auth key; the
 * gate is a display gate, so anything that is not plainly an email is dropped
 * rather than repaired.
 */
export const REMOTE_ACCOUNT_MAX = 254
export const REMOTE_ACCOUNT_DISPLAY_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/

/** Returns the label when it passes the display gate, `undefined` otherwise. */
export function sanitiseRemoteAccountEmail(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length === 0 || v.length > REMOTE_ACCOUNT_MAX) return undefined
  return REMOTE_ACCOUNT_DISPLAY_RE.test(v) ? v : undefined
}

/**
 * Shape-check a status payload before it is fanned out.
 *
 * A payload can be REMOTE-CONTROLLED: the host you connected to decides its
 * contents, and it reached `JSON.parse` with no validation at all. Everything
 * downstream -- the renderer, the telemetry fan-out, the transcript binder --
 * was trusting a `StatuslineData` type assertion over a value the type system
 * never checked.
 *
 * Deliberately a shape filter, not a strict schema. Rejecting the whole payload
 * on one unexpected field would break the statusline against any CLI version
 * whose fields we do not yet know about, which is a reliability regression paid
 * for no security gain. Instead: require an object with a usable `sessionId`,
 * then keep only fields whose runtime type matches the declared one and drop
 * the rest. A hostile host can still send *valid* values -- that is inherent to
 * a statusline -- but it can no longer smuggle a value of the wrong TYPE into
 * code that assumed otherwise.
 */
export function sanitiseStatusPayload(v: unknown): StatuslineData | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const src = v as Record<string, unknown>

  // sessionId is the routing key -- without a usable one there is nothing to
  // fan out to. Bounded because it is used to build log lines and lookups.
  const sessionId = src.sessionId
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > STATUS_STRING_MAX) return null

  const out: Record<string, unknown> = { sessionId }
  for (const [key, val] of Object.entries(src)) {
    if (key === 'sessionId') continue
    // A helper tab's not-shown reasons are main's own (setHelperAccount),
    // never a payload's: whatever a host or a file says of them is dropped.
    // Nor is the mark that a status's windows are of a time not known, nor the
    // time its extra usage was read, nor the resume list's word on a pick, nor
    // the version of the CLI the tab runs (main reads that), nor the app's mark on a
    // status file it wrote for a take-over (status-file.ts).
    if (key === 'remoteAccountNotShown' || key === 'remoteUsageNotShown' || key === 'remoteAccountBinding' || key === 'remoteTokenSignIn' || key === 'remoteSignInMethod' || key === 'windowsTimeUnknown' || key === 'rateLimitExtraAt' || key === 'fullAccessGiven' || key === 'cliVersion' || key === 'forTakeOver') continue
    // The remote account label. A hostile remote controls this field, and the
    // renderer prefers it where more than one source gives one: it is run
    // through the one display validator, and anything that fails is DROPPED.
    if (key === 'accountEmail') {
      const clean = sanitiseRemoteAccountEmail(val)
      if (clean !== undefined) out[key] = clean
      continue
    }
    // Per-model usage buckets: an array of small label/percent records the
    // renderer draws directly. Bound the array AND the strings inside it -- the
    // generic object passthrough below would otherwise let a hostile remote hand
    // the renderer thousands of buckets carrying megabyte-long labels.
    if (key === 'usageBuckets') {
      const clean = sanitiseUsageBuckets(val)
      if (clean !== null) out[key] = clean
      continue
    }
    // rateLimitExtra is the ONE nested object the renderer reads by field
    // (SessionStatusStrip renders `.usedUsd.toFixed(2)` gated only on
    // `.enabled`). A hostile remote that posts `{enabled:true}` with the
    // numbers missing/typed wrong throws in the render and the App-level
    // ErrorBoundary blanks the whole window -- persistently, since the next
    // tick re-poisons the store (ADR-009 re-attack R1). Structurally validate
    // it here at the single ingest chokepoint: all four fields must be the
    // right type or the key is dropped (the previous good value stays on
    // screen). This is also why the generic object pass-through below is gone
    // -- no other nested object is read by field, so none should ride through.
    if (key === 'rateLimitExtra') {
      const clean = sanitiseRateLimitExtra(val)
      if (clean !== null) out[key] = clean
      continue
    }
    // transcriptPath goes to the SAME transcript binder the hooks gateway feeds,
    // and the gateway shape-filters it (#180). This side only type-checked it, so
    // the two sources disagreed about the same field: any string, any length, any
    // characters. Use the one filter, so a third source added later cannot pick
    // the weaker of two.
    if (key === 'transcriptPath') {
      const clean = sanitiseTranscriptPath(val)
      if (clean !== null) out[key] = clean
      continue
    }
    const t = typeof val
    // Scalars are copied when they are finite/real; objects are passed through
    // for the nested shapes (rateLimitExtra) that the renderer already treats
    // defensively. Strings are LENGTH-BOUNDED: every one of them is a label the
    // renderer puts on screen, and an unbounded copy let a hostile remote push
    // an arbitrarily long value through the fan-out on every tick. Over-long
    // values are dropped, not truncated -- a half-string is not a better label
    // than none, and dropping keeps the previous good value on screen.
    if (t === 'string') { if ((val as string).length <= STATUS_STRING_MAX) out[key] = val }
    else if (t === 'boolean') out[key] = val
    else if (t === 'number' && Number.isFinite(val as number)) out[key] = val
    // Objects are NOT passed through generically any more: the only nested
    // shapes the renderer reads (usageBuckets, rateLimitExtra) are validated
    // above, and an unhandled object can only be dead weight or a render hazard.
  }
  return out as unknown as StatuslineData
}

/**
 * Validate the extra-usage block: every field the renderer reads must be the
 * right type, or the whole key is dropped. Returns null (key omitted) for a
 * non-object or any field mismatch -- fail closed, keeping the last good value.
 */
export function sanitiseRateLimitExtra(v: unknown): { enabled: boolean; utilization: number; usedUsd: number; limitUsd: number } | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  if (typeof o.enabled !== 'boolean') return null
  for (const k of ['utilization', 'usedUsd', 'limitUsd'] as const) {
    if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) return null
  }
  return { enabled: o.enabled, utilization: o.utilization as number, usedUsd: o.usedUsd as number, limitUsd: o.limitUsd as number }
}

/**
 * Bound the per-model usage-bucket array: at most STATUS_BUCKETS_MAX entries,
 * each an object whose string fields are length-capped the same way every other
 * displayed string is. Non-object entries are dropped. Returns null when the
 * value is not an array at all (the key is then omitted entirely).
 */
export function sanitiseUsageBuckets(v: unknown): unknown[] | null {
  if (!Array.isArray(v)) return null
  const out: unknown[] = []
  for (const entry of v.slice(0, STATUS_BUCKETS_MAX)) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
    const clean: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(entry as Record<string, unknown>)) {
      if (typeof val === 'string') { if (val.length <= STATUS_STRING_MAX) clean[k] = val }
      else if (typeof val === 'number') { if (Number.isFinite(val)) clean[k] = val }
      else if (typeof val === 'boolean') clean[k] = val
    }
    out.push(clean)
  }
  return out
}
