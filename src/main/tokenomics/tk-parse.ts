import { longestIdNameStartsWith } from '../../shared/model-registry'
import type { TkEvent } from './tk-types'

/** A price-key list's lookup index: a Set for the exact hits, and each
 *  model's answer remembered (P3.8 round 1, Q2). Built once per list: the
 *  worker hands the same array until the prices change. */
interface PriceKeyIndex { exact: Set<string>; memo: Map<string, string> }
const priceKeyIndexes = new WeakMap<string[], PriceKeyIndex>()
/** Remembered answers per list, at most: a bound, not a working limit. */
const PRICE_MEMO_MAX = 10_000

/** A Claude model's price key: its own id when priced, else the longest
 *  price key it starts with (a dated id takes its undated entry), else
 *  itself (no price). A key that stops inside a number is not one the model
 *  starts with, and a model written with a dot is read with the dot as a
 *  hyphen too (longestIdNameStartsWith, the model matcher's own rule): the
 *  dated id of Fable 5 is not priced as Fable 5.2, and claude-opus-5.5 is
 *  priced as Opus 5.5, not as Opus 5. */
function toPriceModel(model: string, priceKeys: string[]): string {
  let index = priceKeyIndexes.get(priceKeys)
  if (!index) {
    index = { exact: new Set(priceKeys), memo: new Map() }
    priceKeyIndexes.set(priceKeys, index)
  }
  if (index.exact.has(model)) return model
  const known = index.memo.get(model)
  if (known !== undefined) return known
  const answer = longestIdNameStartsWith(model, priceKeys) || model
  if (index.memo.size < PRICE_MEMO_MAX) index.memo.set(model, answer)
  return answer
}

/** #843: the price name a stored turn takes now, or null when its stored name
 *  stays (the worker also leaves one that charges the same). toPriceModel is
 *  the one rule: its answer is taken only when the list holds it and it matches
 *  the model more closely than the stored name (the model's own name, or a
 *  longer name it starts with). A list that is empty or shorter therefore
 *  never moves a turn to a worse name, and a turn already under its model's
 *  own name is never moved. A stored name the model does not start with as an
 *  id (2.1.3-beta.44) is not its name however long it is: it too goes to the
 *  name the list gives the model, when the list holds it. */
export function closerPriceModel(model: string, stored: string, priceKeys: string[]): string | null {
  const next = toPriceModel(model, priceKeys)
  // Not held by the list: toPriceModel gives the model's own name back for "no price".
  if (next === stored || !priceKeyIndexes.get(priceKeys)!.exact.has(next)) return null
  const own = longestIdNameStartsWith(model, [stored]) === stored
  return next === model || next.length > stored.length || !own ? next : null
}

export function extractCwdFromLine(line: string): string | null {
  if (!line.includes('"cwd"')) return null
  try {
    const obj = JSON.parse(line)
    return typeof obj.cwd === 'string' && obj.cwd ? obj.cwd : null
  } catch { return null }
}

export function parseClaudeUsageLine(line: string, priceKeys: string[]): TkEvent | null {
  if (!line.includes('"type":"assistant"') && !line.includes('"type": "assistant"')) return null
  let entry: any
  try { entry = JSON.parse(line) } catch { return null }
  if (entry.type !== 'assistant') return null
  const usage = entry.message?.usage
  if (!usage) return null
  const messageId = String(entry.message?.id ?? '')
  if (!messageId) return null
  const requestId = String(entry.requestId ?? '')
  const model = String(entry.message?.model ?? 'unknown')
  const ts = entry.timestamp ? Date.parse(entry.timestamp) : 0
  return {
    dedupKey: `c:${messageId}:${requestId}`,
    sessionId: String(entry.sessionId ?? ''),
    provider: 'claude',
    model,
    priceModel: toPriceModel(model, priceKeys),
    ts: Number.isFinite(ts) ? ts : 0,
    cwd: typeof entry.cwd === 'string' ? entry.cwd : '',
    inTok: usage.input_tokens || 0,
    outTok: usage.output_tokens || 0,
    cacheReadTok: usage.cache_read_input_tokens || 0,
    cacheCreateTok: usage.cache_creation_input_tokens || 0,
  }
}

// What is kept of a conversation on another machine whose words are not kept (logging/machine-copies.ts): for each parser here, the
// lines it takes numbers from, written again from the fields it reads and nothing else.
const short = (v: unknown, max = 200): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const counted = (v: unknown): number | undefined => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : undefined)

/** parseClaudeUsageLine's line, cut to what it reads; null for a line it takes no numbers from. */
export function claudeUsageLineOf(line: string): string | null {
  if (!line.includes('"type":"assistant"') && !line.includes('"type": "assistant"')) return null
  let e: any
  try { e = JSON.parse(line) } catch { return null }
  const u = e?.message?.usage
  if (e?.type !== 'assistant' || !u || !short(e.message.id)) return null
  return JSON.stringify({
    type: 'assistant', timestamp: short(e.timestamp, 40), sessionId: short(e.sessionId), requestId: short(e.requestId), cwd: short(e.cwd, 4096),
    message: { id: short(e.message.id), model: short(e.message.model), usage: { input_tokens: counted(u.input_tokens), output_tokens: counted(u.output_tokens), cache_read_input_tokens: counted(u.cache_read_input_tokens), cache_creation_input_tokens: counted(u.cache_creation_input_tokens) } },
  })
}

/** codexEventsFromRollout's lines (the head, a turn's model, a token count), cut to what it reads. Every token count stays, so the
 *  turns number as in the whole file. */
export function codexUsageLineOf(line: string): string | null {
  let e: any
  try { e = JSON.parse(line) } catch { return null }
  const p = e?.payload
  const kept = (payload: unknown): string => JSON.stringify({ type: e.type, timestamp: short(e.timestamp, 40), payload })
  if (e?.type === 'session_meta') return kept({ id: short(p?.id), cwd: short(p?.cwd, 4096), model: short(p?.model) })
  if (e?.type === 'turn_context') return p?.model ? kept({ model: short(p.model) }) : null
  if (e?.type !== 'event_msg' || p?.type !== 'token_count' || !p.info?.total_token_usage) return null
  const tokens = (u: any): object | undefined => u ? { input_tokens: counted(u.input_tokens), cached_input_tokens: counted(u.cached_input_tokens), output_tokens: counted(u.output_tokens) } : undefined
  return kept({ type: 'token_count', info: { total_token_usage: tokens(p.info.total_token_usage), last_token_usage: tokens(p.info.last_token_usage) } })
}

/** The conversation a record among `lines` says its own was forked from, or null. */
export function forkedFromOf(lines: string): string | null {
  for (const line of lines.split('\n')) {
    if (!line.includes('forked')) continue
    try {
      const e = JSON.parse(line) as { forkedFrom?: { sessionId?: unknown }; payload?: { forked_from_id?: unknown } }
      const id = e.forkedFrom?.sessionId ?? e.payload?.forked_from_id
      if (typeof id === 'string' && id) return id
    } catch { /* not a record */ }
  }
  return null
}

/** The two transcript formats, by the names the transcripts store keeps them under; a package names which one its files are. */
export type TranscriptFormat = 'claude-jsonl' | 'codex-rollout'
export const USAGE_LINE_OF: Readonly<Record<TranscriptFormat, (line: string) => string | null>> = {
  'claude-jsonl': claudeUsageLineOf,
  'codex-rollout': codexUsageLineOf,
}

/** The line that names a file's session, cut to its fields, or null: kept in a copy whatever the switches say, since no usage of
 *  the file is counted without it. A rollout's is its head; every line of a transcript names its own. */
export const SESSION_LINE_OF: Readonly<Record<TranscriptFormat, (line: string) => string | null>> = {
  'claude-jsonl': () => null,
  'codex-rollout': (line) => { const cut = codexUsageLineOf(line); return cut?.startsWith('{"type":"session_meta"') ? cut : null },
}

/** What a rollout's own header lines would have told us, for a caller that is
 *  reading the file from the middle and cannot see them. A rollout announces
 *  its session id and cwd once (`session_meta`, first line) and its model in
 *  `turn_context` lines near the top; a reader resuming past all of that has
 *  to be told, or it produces no events at all (no session id) and prices what
 *  it does produce as 'unknown', which matches no pricing row and costs $0. */
export interface CodexRolloutSeed { sessionId?: string; cwd?: string; model?: string }

/** `_priceKeys` is kept for callers: a Codex turn is priced by its model's
 *  own id (P3.8 round 1), so no key list decides it. */
export function codexEventsFromRollout(text: string, _priceKeys: string[], startOrdinal: number, seed?: CodexRolloutSeed, turnLines?: number[]): TkEvent[] {
  const lines = text.split('\n').filter(Boolean)
  // Anything the file itself states overrides the seed: the seed is only a
  // stand-in for header lines this slice of the file cannot see.
  let sessionId = seed?.sessionId ?? ''
  let cwd = seed?.cwd ?? ''
  let model = seed?.model ?? ''
  let baseTs = 0
  // #307: the FIRST session_meta is the file's own identity. A SUBAGENT rollout
  // carries a SECOND session_meta naming its parent (thread_source 'subagent',
  // forked_from_id) — and taking the last id seen re-labelled the subagent's
  // turns with the parent's session, collapsing their per-file ordinals onto the
  // parent's so INSERT OR IGNORE dropped ~half of all Codex turns (measured
  // 49.3%). Lock the identity on the first real id (or the seed, which is the
  // header a mid-file reader already learned) and ignore later session_meta.
  let identityLocked = !!seed?.sessionId
  // The model is captured PER TURN, at the point the turn is read. Carrying one
  // mutable `model` and stamping the final value on every turn priced a whole
  // slice at whichever model it happened to end on: a session that switched
  // from a premium model to a cheap one billed entirely at the cheap one, and
  // the price of identical bytes then depended on where the reader split them.
  const turns: Array<{ ts: number; inNonCached: number; cached: number; out: number; model: string; line: number }> = []

  for (const [at, line] of lines.entries()) {
    let evt: any
    try { evt = JSON.parse(line) } catch { continue }
    if (evt.type === 'session_meta') {
      // Once the identity is locked, a later session_meta is parent metadata
      // (#307) — skip it entirely so it cannot steal the id, cwd or base ts.
      // A per-turn model change still arrives via `turn_context` below, so
      // pricing is unaffected.
      if (identityLocked) continue
      const p = evt.payload ?? {}
      // Only overwrite with something real: a malformed header must not wipe a
      // seed and leave us with no session id, which discards the whole slice.
      if (p.id) sessionId = String(p.id)
      if (p.cwd) cwd = String(p.cwd)
      if (p.model) model = String(p.model)
      baseTs = evt.timestamp ? Date.parse(evt.timestamp) : 0
      // Lock on the first session_meta that actually names a session; a
      // malformed first header (no id) still lets a real later one supply it.
      if (p.id) identityLocked = true
      continue
    }
    if (evt.type === 'turn_context' && evt.payload?.model) { model = String(evt.payload.model); continue }
    if (evt.type !== 'event_msg') continue
    const payload = evt.payload ?? {}
    if (payload.type !== 'token_count') continue
    const info = payload.info
    if (!info?.total_token_usage) continue
    const total = info.total_token_usage
    const last = info.last_token_usage
    const u = last ?? total
    const inputTotal = Number(u.input_tokens ?? 0)
    const cached = Number(u.cached_input_tokens ?? 0)
    // reasoning_output_tokens is a SUBSET of output_tokens (verified against real
    // rollouts: total_tokens == input + output exactly) — adding it double-counts.
    const out = Number(u.output_tokens ?? 0)
    turns.push({
      ts: evt.timestamp ? Date.parse(evt.timestamp) : baseTs,
      inNonCached: Math.max(0, inputTotal - cached),
      cached,
      out,
      model,
      line: at,
    })
  }

  if (!sessionId) return []
  const events: TkEvent[] = []
  for (let i = startOrdinal; i < turns.length; i++) {
    const t = turns[i]
    const turnModel = t.model || model || 'unknown'
    const ts = Number.isFinite(t.ts) ? t.ts : baseTs
    events.push({
      dedupKey: `x:${sessionId}:${i}`,
      sessionId,
      provider: 'codex',
      model: turnModel,
      // P3.8 round 1 (M1): priced by its own id, exactly as the session strip
      // prices it (providers/codex/pricing.ts): a model no price names has no
      // price, never a shorter key's.
      priceModel: turnModel,
      ts,
      cwd,
      inTok: t.inNonCached,
      outTok: t.out,
      cacheReadTok: t.cached,
      cacheCreateTok: 0,
    })
    // Which line of `text` (empty lines apart) each turn returned was read from.
    turnLines?.push(t.line)
  }
  return events
}
