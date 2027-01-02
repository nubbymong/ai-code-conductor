// What the usage readers (each package's, providers/<id>/figures.ts) and the programs that keep copies of another
// machine's conversations (logging/) share: which price-list name a model takes, and what is kept of a line.
import { longestIdNameStartsWith } from '../../shared/model-registry'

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
export function toPriceModel(model: string, priceKeys: string[]): string {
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

// What is kept of a conversation on another machine whose words are not kept (logging/machine-copies.ts): for each
// package's reader, the lines it takes numbers from, written again from the fields it reads and nothing else.
const short = (v: unknown, max = 200): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const counted = (v: unknown): number | undefined => (Number.isSafeInteger(v) && (v as number) >= 0 ? v as number : undefined)

/** The line Claude Code's reader counts (parseClaudeUsageLine, providers/claude/figures.ts), cut to what it reads; null for a line it takes no numbers from. */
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

/** The lines Codex's reader takes (codexEventsFromRollout, providers/codex/figures.ts: the head, a turn's model, a
 *  token count), cut to what it reads. Every token count stays, so the turns number as in the whole file. */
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
