// Codex's figures group (../parts/figures.ts): its rollouts, `rollout-*.jsonl` under the user's `.codex/sessions` and
// under each account's own sessions folder. A rollout says its session id and folder once at its top and its model as
// it goes, so it is read a piece at a time, carrying both; the folder it is in says whose it is.
import type { FiguresPart, UsageSeed } from '../parts/figures'
import type { TkEvent } from '../../tokenomics/tk-types'

/**
 * How much of a Codex rollout's head to scan for its identity lines.
 *
 * 64 KB was too small twice over on a real tree: `session_meta` alone reached
 * 47 KB, and the first `turn_context` (the line that names the model, and so
 * decides what every turn costs) was measured at 36-116 KB into the file, past
 * the window in 12 of 14 sampled rollouts. This is read at most once per file -
 * the identity is persisted on the cursor afterwards - so the window can afford
 * to be generous.
 */
const CODEX_HEAD_BYTES = 1024 * 1024
const CODEX_MARK_TOKEN = Buffer.from('"token_count"')
const CODEX_MARK_META = Buffer.from('"session_meta"')
const CODEX_MARK_TURN = Buffer.from('"turn_context"')
/**
 * The longest line the Codex parser can possibly want. Everything past this is
 * tool output, and skipping it undecoded is the whole point of the pre-filter.
 *
 * This was 64 KB, which was not a safety margin at all: a rollout's
 * `session_meta` line carries the instruction blob AND the serialised tool
 * schemas, so it grows with the user's AGENTS.md and with every MCP server
 * they add. Measured across a real 320-rollout tree it reached 47 KB — 72 % of
 * that bound, and climbing every month. Crossing it did not degrade
 * gracefully: without `session_meta` the parser has no session id and returns
 * NOTHING, while the cursor still advanced, so the rollout's entire spend
 * disappeared silently and permanently. 1 MB is ~21x the observed maximum; a
 * `token_count` line is under 1 KB.
 */
const CODEX_MAX_LINE = 1024 * 1024
/** Codex rollouts get a bigger tick: nearly every byte is skipped by the
 *  byte-level pre-filter without being decoded, so a tick is I/O, not CPU.
 *  16 MB on a 2.5 GB rollout meant ~160 sweeps to finish one file; 64 MB is
 *  ~40, and a sweep over an 80 GB tree stays under a minute. */
const CODEX_TICK_BYTES = 64 * 1024 * 1024

/** `_priceKeys` is kept for callers: a Codex turn is priced by its model's
 *  own id (P3.8 round 1), so no key list decides it.
 *
 *  `seed` is what the rollout's own header lines would have told us, for a
 *  caller that is reading the file from the middle and cannot see them. A
 *  rollout announces its session id and cwd once (`session_meta`, first line)
 *  and its model in `turn_context` lines near the top; a reader resuming past
 *  all of that has to be told, or it produces no events at all (no session id)
 *  and prices what it does produce as 'unknown', which matches no pricing row
 *  and costs $0. */
export function codexEventsFromRollout(text: string, _priceKeys: string[], startOrdinal: number, seed?: UsageSeed, turnLines?: number[]): TkEvent[] {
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
      dedupKey: codexTurnKey(sessionId, i),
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

/** A turn's key: its session and its place among the file's token counts. */
function codexTurnKey(sessionId: string, ordinal: number): string {
  return `x:${sessionId}:${ordinal}`
}

/**
 * What a rollout's header lines say about it, learned from whatever lines are
 * to hand. Kept separate from event parsing on purpose: a tick can hold the
 * header and no turns at all, and it still has to teach the next tick who
 * this file belongs to and what model it is billing.
 */
function codexIdentityFrom(lines: string[], seed: UsageSeed): UsageSeed {
  let { sessionId, cwd, model } = seed
  // #307: first session_meta is the file's identity; a subagent rollout's
  // SECOND session_meta names its parent and must not steal the id (that
  // collapsed subagent turns onto the parent and dropped ~half of them). The
  // seed IS the header a prior read already learned, so a set seed id locks it.
  // Model still tracks the last one named (turn_context updates continue).
  let idLocked = !!sessionId
  for (const line of lines) {
    if (!line) continue
    let evt: { type?: string; payload?: Record<string, unknown> }
    try { evt = JSON.parse(line) } catch { continue }
    const p = evt?.payload ?? {}
    if (evt?.type === 'session_meta') {
      if (idLocked) continue
      if (p.id) { sessionId = String(p.id); idLocked = true }
      if (p.cwd) cwd = String(p.cwd)
      if (p.model) model = String(p.model)
    } else if (evt?.type === 'turn_context' && p.model) model = String(p.model)
  }
  return { sessionId, cwd, model }
}

/** Byte-level "could this line matter" test, run before any decode. */
function codexLineOfInterest(lb: Buffer): boolean {
  // The giant lines are tool output. The bound has to clear the largest line
  // we actually WANT, which is `session_meta` - it carries the instruction
  // blob and the serialised tool schemas, so it grows with the user's setup.
  if (lb.length > CODEX_MAX_LINE) return false
  return lb.includes(CODEX_MARK_TOKEN) || lb.includes(CODEX_MARK_META) || lb.includes(CODEX_MARK_TURN)
}

/**
 * The identity lines of a rollout, from the bytes of its top. Used only to
 * LEARN the identity once; it is then carried on the file's cursor. Returns
 * them joined, or null when the head holds none.
 *
 * The window has to clear a whole `session_meta` line plus the first
 * `turn_context`, and `session_meta` was measured at 47 KB on a real tree and
 * growing - a 64 KB window left no margin, and running out of it produced
 * zero events rather than a degraded result.
 */
function codexHeadLines(buf: Buffer): string | null {
  const n = buf.length
  if (n <= 0) return null
  // Look for the two DISTINCT things the head can tell us, not simply for the
  // first few matching lines: taking "the first 4 markers" meant a rollout
  // whose turn_context lines precede its session_meta yielded four models and
  // no session id at all - and without a session id the parser returns
  // nothing, so the whole tick was discarded.
  const lines: string[] = []
  let haveMeta = false
  let turns = 0
  let ls = 0
  for (;;) {
    const nl = buf.indexOf(0x0a, ls)
    if (nl === -1 || nl >= n) break
    const lb = buf.subarray(ls, nl)
    ls = nl + 1
    if (!haveMeta && lb.includes(CODEX_MARK_META)) { lines.push(lb.toString('utf8')); haveMeta = true }
    else if (turns < 3 && lb.includes(CODEX_MARK_TURN)) { lines.push(lb.toString('utf8')); turns++ }
    if (haveMeta && turns > 0) break
  }
  return lines.length ? lines.join(String.fromCharCode(10)) : null
}

export const CODEX_FIGURES = Object.freeze<FiguresPart>({
  id: 'codex',
  home: ['.codex', 'sessions'],
  files: { startsWith: 'rollout-', endsWith: '.jsonl' },
  owner: 'folder',
  reader: {
    by: 'piece',
    noun: 'codex rollout',
    pieceBytes: CODEX_TICK_BYTES,
    maxLineBytes: CODEX_MAX_LINE,
    headBytes: CODEX_HEAD_BYTES,
    wants: codexLineOfInterest,
    headOf: codexHeadLines,
    identityOf: codexIdentityFrom,
    turnsOf: codexEventsFromRollout,
    keyOf: codexTurnKey,
  },
  copyFormat: 'codex-rollout',
})
