// A made-up computer's usage files for the figures records beside this file: every kind of line Claude Code and Codex
// write, the broken and odd ones among them. Every name, folder, id and figure here is invented. The lines are built
// as strings, so their bytes are the same on every checkout (the records hold offsets and marks of those bytes).
//
// The records are made from exactly these bytes: a change here changes them.

const J = (o: unknown): string => JSON.stringify(o)
/** Lines of a file, each ended. */
const file = (...lines: string[]): string => lines.map((l) => l + '\n').join('')

export const ALPHA = 'C:\\demo\\alpha'
export const BETA = 'C:\\demo\\beta'

/** Claude session ids, as a transcript file names them. */
export const S1 = '11111111-1111-4111-8111-111111111111'
export const S2 = '22222222-2222-4222-8222-222222222222'
export const S3 = '33333333-3333-4333-8333-333333333333'

export const CLAUDE_ACCOUNT = 'claude:acct-one'
export const CLAUDE_ACCOUNT_2 = 'claude:acct-two'
export const CODEX_ACCOUNT_1 = 'codex:acct-red'
export const CODEX_ACCOUNT_2 = 'codex:acct-blue'
export const MACHINE = 'abababababababababababababababab'

/** A made-up price list, dollars per million tokens. `made-up-model-9` and `gpt-9.9-terra` are in none of it. */
export const PRICES = {
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'gpt-5.5': { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0 },
  'gpt-5.3-codex': { input: 1.5, output: 10, cacheRead: 0.15, cacheWrite: 0 },
}
export const PRICE_KEYS = Object.keys(PRICES)

export const CONFIGS = [
  { configId: 'cfg-alpha', label: 'Alpha', workingDirectory: ALPHA },
  { configId: 'cfg-beta', label: 'Beta', workingDirectory: BETA },
]

// ── Claude Code ───────────────────────────────────────────────────────────────

interface Turn { sid?: string; id?: string; req?: string; model?: string; ts?: string; cwd?: string; inp?: number; out?: number; read?: number; write?: number; extra?: object }

/** One assistant record of a transcript. */
function asst(t: Turn): string {
  return J({
    parentUuid: null, isSidechain: false, userType: 'external',
    ...(t.cwd !== undefined ? { cwd: t.cwd } : {}),
    sessionId: t.sid ?? S1, version: '2.1.0', type: 'assistant',
    ...(t.req !== undefined ? { requestId: t.req } : {}),
    ...(t.ts !== undefined ? { timestamp: t.ts } : {}),
    message: {
      ...(t.id !== undefined ? { id: t.id } : {}),
      type: 'message', role: 'assistant',
      ...(t.model !== undefined ? { model: t.model } : {}),
      content: [{ type: 'text', text: 'made up' }],
      usage: {
        input_tokens: t.inp ?? 0, output_tokens: t.out ?? 0,
        cache_read_input_tokens: t.read ?? 0, cache_creation_input_tokens: t.write ?? 0,
        service_tier: 'standard',
      },
    },
    ...(t.extra ?? {}),
  })
}
const user = (sid: string, cwd: string, ts: string, text: string): string =>
  J({ parentUuid: null, isSidechain: false, cwd, sessionId: sid, type: 'user', message: { role: 'user', content: text }, timestamp: ts })

const S1_LINES = [
  J({ type: 'summary', summary: 'A made up summary', leafUuid: 'u-1' }),
  user(S1, ALPHA, '2026-12-30T09:00:00.000Z', 'Add a test'),
  asst({ id: 'msg_a1', req: 'req_a1', model: 'claude-opus-4-8-20260101', ts: '2026-12-30T09:00:05.000Z', cwd: ALPHA, inp: 1200, out: 300, read: 4000, write: 800 }),
  // The same turn written twice, as a streamed answer is.
  asst({ id: 'msg_a1', req: 'req_a1', model: 'claude-opus-4-8-20260101', ts: '2026-12-30T09:00:05.000Z', cwd: ALPHA, inp: 1200, out: 300, read: 4000, write: 800 }),
  // No request id, no folder of its own.
  asst({ id: 'msg_a2', model: 'claude-sonnet-4-6', ts: '2026-12-22T11:00:00.000Z', inp: 10, out: 20, read: 30, write: 40 }),
  // A model no price names, and one with no model.
  asst({ id: 'msg_a3', req: 'req_a3', model: 'made-up-model-9', ts: '2026-12-31T12:00:00.000Z', cwd: ALPHA, inp: 500, out: 60 }),
  asst({ id: 'msg_a4', req: 'req_a4', ts: '2026-12-31T12:00:01.000Z', cwd: ALPHA, inp: 5, out: 6 }),
  // The program's own entry, with nothing used.
  asst({ id: 'msg_a5', req: 'req_a5', model: '<synthetic>', ts: '2026-12-31T12:00:02.000Z', cwd: ALPHA }),
  // No time, and a time that is not one.
  asst({ id: 'msg_a6', req: 'req_a6', model: 'claude-opus-4-8', cwd: ALPHA, inp: 1, out: 1 }),
  asst({ id: 'msg_a7', req: 'req_a7', model: 'claude-opus-4-8', ts: 'not a time', cwd: ALPHA, inp: 2, out: 2 }),
  // No message id; no usage.
  asst({ req: 'req_a8', model: 'claude-opus-4-8', ts: '2026-12-31T12:00:03.000Z', cwd: ALPHA, inp: 9, out: 9 }),
  J({ type: 'assistant', sessionId: S1, timestamp: '2026-12-31T12:00:04.000Z', message: { id: 'msg_a9', model: 'claude-opus-4-8', role: 'assistant', content: [] } }),
  // Records of other kinds, one of which quotes an assistant record inside it.
  J({ type: 'system', subtype: 'turn_duration', durationMs: 900, cwd: ALPHA, sessionId: S1, timestamp: '2026-12-31T12:00:05.000Z' }),
  J({ type: 'progress', sessionId: S1, data: { type: 'assistant', message: { id: 'msg_in', usage: { input_tokens: 99, output_tokens: 99 } } } }),
  J({ type: 'file-history-snapshot', messageId: 'msg_a1', snapshot: {} }),
  J({ type: 'queue-operation', operation: 'enqueue', sessionId: S1 }),
  // Broken records.
  '{"type":"assistant","message":{"id":"msg_broken"',
  'not json at all',
  '',
  // Spaced as another writer spaces it, and ended with a carriage return.
  `{"type": "assistant", "sessionId": "${S1}", "requestId": "req_b1", "timestamp": "2026-12-19T08:30:00.000Z", "cwd": "C:\\\\demo\\\\alpha", "message": {"id": "msg_b1", "model": "claude-sonnet-4-6", "usage": {"input_tokens": 7, "output_tokens": 8}}}`,
  asst({ id: 'msg_b2', req: 'req_b2', model: 'claude-opus-4-8', ts: '2026-12-26T20:15:00.000Z', cwd: ALPHA, inp: 3, out: 4 }) + '\r',
]

/** A long tool result: longer than the small budget of the piece-by-piece read. */
const LONG_USER = user(S1, ALPHA, '2026-12-31T13:00:00.000Z', 'x'.repeat(2000))
const S1_TAIL = [
  LONG_USER,
  asst({ id: 'msg_c1', req: 'req_c1', model: 'claude-opus-4-8', ts: '2026-12-31T13:00:05.000Z', cwd: ALPHA, inp: 11, out: 12, read: 13, write: 14 }),
]
/** A line with no newline yet: a file being written. */
const PARTIAL = '{"type":"assistant","sessionId":"' + S1 + '","message":{"id":"msg_part","usa'

const SUBAGENT_LINES = [
  asst({ id: 'msg_s1', req: 'req_s1', model: 'claude-sonnet-4-6', ts: '2026-12-30T09:05:00.000Z', cwd: ALPHA, inp: 100, out: 50, extra: { isSidechain: true, agentId: 'a1' } }),
  asst({ id: 'msg_s2', req: 'req_s2', model: 'claude-sonnet-4-6', ts: '2026-12-30T09:05:10.000Z', inp: 101, out: 51, extra: { isSidechain: true, agentId: 'a1' } }),
]

const S2_LINES = [
  user(S2, BETA, '2026-12-18T10:00:00.000Z', 'Look at the build'),
  asst({ sid: S2, id: 'msg_d1', req: 'req_d1', model: 'claude-opus-4-8', ts: '2026-12-18T10:00:04.000Z', cwd: BETA, inp: 2000, out: 400, read: 100, write: 50 }),
  asst({ sid: S2, id: 'msg_d2', req: 'req_d2', model: 'made-up-model-9', ts: '2026-12-28T10:00:04.000Z', cwd: BETA, inp: 20, out: 4 }),
]

/** A conversation forked from the first: it repeats a turn under the same keys. */
const S3_LINES = [
  J({ type: 'user', cwd: ALPHA, sessionId: S3, forkedFrom: { sessionId: S1, messageUuid: 'u-2' }, message: { role: 'user', content: 'go on' }, timestamp: '2026-12-31T14:00:00.000Z' }),
  asst({ sid: S3, id: 'msg_a1', req: 'req_a1', model: 'claude-opus-4-8-20260101', ts: '2026-12-30T09:00:05.000Z', cwd: ALPHA, inp: 1200, out: 300, read: 4000, write: 800 }),
  asst({ sid: S3, id: 'msg_e1', req: 'req_e1', model: 'claude-sonnet-4-6', ts: '2026-12-31T14:00:09.000Z', cwd: ALPHA, inp: 15, out: 25 }),
]

/** Below the user's home: `.claude/projects/<key>`. */
export const CLAUDE_FILES: Readonly<Record<string, string>> = {
  [`C--demo-alpha/${S1}.jsonl`]: file(...S1_LINES, ...S1_TAIL) + PARTIAL,
  [`C--demo-alpha/${S1}/subagents/agent-a1.jsonl`]: file(...SUBAGENT_LINES),
  [`C--demo-alpha/${S1}/subagents/agent-a1.meta.json`]: J({ agentType: 'general-purpose' }),
  [`C--demo-alpha/${S3}.jsonl`]: file(...S3_LINES),
  [`C--demo-beta/${S2}.jsonl`]: file(...S2_LINES),
  'C--demo-alpha/memory/notes.md': 'made up notes\n',
  'C--demo-beta/empty.jsonl': '',
}

/** What is written to these files after the first read. */
export const CLAUDE_APPENDED: Readonly<Record<string, string>> = {
  [`C--demo-alpha/${S1}.jsonl`]: 'ge":{}}}\n' + file(
    asst({ id: 'msg_f1', req: 'req_f1', model: 'claude-opus-4-8', ts: '2026-12-31T15:00:00.000Z', cwd: ALPHA, inp: 70, out: 80 }),
  ),
  [`C--demo-alpha/${S1}/subagents/agent-a1.jsonl`]: file(
    asst({ id: 'msg_s3', req: 'req_s3', model: 'claude-sonnet-4-6', ts: '2026-12-31T15:00:01.000Z', cwd: ALPHA, inp: 1, out: 2 }),
  ),
}
/** A file made again at the path of one already read, longer than what was read of it. */
export const CLAUDE_REPLACED: Readonly<Record<string, string>> = {
  [`C--demo-beta/${S2}.jsonl`]: file(
    asst({ sid: S2, id: 'msg_g1', req: 'req_g1', model: 'claude-opus-4-8', ts: '2026-12-31T16:00:00.000Z', cwd: BETA, inp: 1, out: 1 }),
    ...S2_LINES,
    asst({ sid: S2, id: 'msg_g2', req: 'req_g2', model: 'claude-opus-4-8', ts: '2026-12-31T16:00:01.000Z', cwd: BETA, inp: 2, out: 2 }),
  ),
}

// ── Codex ─────────────────────────────────────────────────────────────────────

const meta = (id: string | undefined, ts: string, cwd: string, extra: object = {}): string =>
  J({ timestamp: ts, type: 'session_meta', payload: { ...(id !== undefined ? { id } : {}), cwd, originator: 'codex_cli_rs', cli_version: '0.155.1', instructions: 'made up instructions', ...extra } })
const context = (ts: string, model: string | undefined): string =>
  J({ timestamp: ts, type: 'turn_context', payload: { ...(model !== undefined ? { model } : {}), effort: 'medium', approval_policy: 'on-request' } })
interface Count { input?: number; cached?: number; output?: number; reasoning?: number }
const usage = (c: Count): object => ({ input_tokens: c.input ?? 0, cached_input_tokens: c.cached ?? 0, output_tokens: c.output ?? 0, reasoning_output_tokens: c.reasoning ?? 0, total_tokens: (c.input ?? 0) + (c.output ?? 0) })
const count = (ts: string | undefined, total: Count, last?: Count): string =>
  J({ ...(ts !== undefined ? { timestamp: ts } : {}), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage(total), ...(last ? { last_token_usage: usage(last) } : {}), model_context_window: 272000 }, rate_limits: { primary: { used_percent: 12 } } } })
const said = (ts: string, text: string): string => J({ timestamp: ts, type: 'event_msg', payload: { type: 'agent_message', message: text } })
const toolOutput = (ts: string, text: string): string => J({ timestamp: ts, type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: text } })

const HOME_1 = [
  meta('cx-home-1', '2026-12-20T10:00:00.000Z', ALPHA, { model: 'gpt-5.5' }),
  context('2026-12-20T10:00:01.000Z', 'gpt-5.5'),
  said('2026-12-20T10:00:02.000Z', 'made up words'),
  count('2026-12-20T10:00:03.000Z', { input: 1000, cached: 200, output: 300, reasoning: 100 }, { input: 1000, cached: 200, output: 300, reasoning: 100 }),
  J({ timestamp: '2026-12-20T10:00:04.000Z', type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: null } }),
  J({ timestamp: '2026-12-20T10:00:04.500Z', type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: usage({ input: 5 }) } } }),
  toolOutput('2026-12-20T10:00:05.000Z', 'ran it'),
  // Only a total; more cached than there is input; no time; a time that is not one.
  count('2026-12-20T10:01:00.000Z', { input: 2500, cached: 900, output: 700 }),
  count('2026-12-20T10:02:00.000Z', { input: 2600, cached: 3000, output: 701 }, { input: 100, cached: 400, output: 1 }),
  count(undefined, { input: 2700, output: 702 }, { input: 100, output: 1 }),
  count('no time', { input: 2800, output: 703 }, { input: 100, output: 1 }),
  '{"timestamp":"2026-12-20T10:03:00.000Z","type":"event_msg","payload":{"type":"token_count"',
  'not json either',
  // A compacted conversation goes on.
  J({ timestamp: '2026-12-20T10:04:00.000Z', type: 'compacted', payload: { message: 'made up summary', replacement_history: [] } }),
  count('2026-12-20T10:05:00.000Z', { input: 3000, cached: 100, output: 800 }, { input: 200, cached: 100, output: 97 }),
]

/** A sub-agent's rollout: its own header, then its parent's. */
const SUB = [
  meta('cx-sub', '2026-12-28T09:00:00.000Z', ALPHA, { thread_source: 'subagent', forked_from_id: 'cx-home-1' }),
  meta('cx-home-1', '2026-12-20T10:00:00.000Z', BETA, { model: 'gpt-5.3-codex' }),
  context('2026-12-28T09:00:01.000Z', 'gpt-5.3-codex'),
  count('2026-12-28T09:00:02.000Z', { input: 400, cached: 40, output: 30 }, { input: 400, cached: 40, output: 30 }),
  count('2026-12-28T09:00:03.000Z', { input: 900, cached: 90, output: 60 }, { input: 500, cached: 50, output: 30 }),
]

/** A header with no id, its turns; then a file whose context lines come before its header. */
const NO_ID = [
  meta(undefined, '2026-12-29T08:00:00.000Z', ALPHA),
  context('2026-12-29T08:00:01.000Z', 'gpt-5.5'),
  count('2026-12-29T08:00:02.000Z', { input: 10, output: 1 }, { input: 10, output: 1 }),
]
const LATE_HEADER = [
  context('2026-12-29T09:00:00.000Z', 'gpt-5.5'),
  context('2026-12-29T09:00:01.000Z', undefined),
  meta('cx-late', '2026-12-29T09:00:02.000Z', BETA),
  count('2026-12-29T09:00:03.000Z', { input: 20, output: 2 }, { input: 20, output: 2 }),
]

/** A conversation whose model changes, then one model no price names. */
const ACCOUNT_1 = [
  meta('cx-red-1', '2026-12-27T07:00:00.000Z', BETA),
  context('2026-12-27T07:00:01.000Z', 'gpt-5.5'),
  count('2026-12-27T07:00:02.000Z', { input: 100, output: 10 }, { input: 100, output: 10 }),
  context('2026-12-27T07:10:00.000Z', 'gpt-5.3-codex'),
  count('2026-12-27T07:10:01.000Z', { input: 300, cached: 60, output: 30 }, { input: 200, cached: 60, output: 20 }),
  context('2026-12-27T07:20:00.000Z', 'gpt-9.9-terra'),
  count('2026-12-27T07:20:01.000Z', { input: 700, output: 70 }, { input: 400, output: 40 }),
]
/** A forked rollout, and one with no model anywhere. */
const ACCOUNT_2_FORK = [
  meta('cx-blue-fork', '2026-12-17T12:00:00.000Z', ALPHA, { forked_from_id: 'cx-red-1', model: 'gpt-5.5' }),
  count('2026-12-17T12:00:01.000Z', { input: 1000, output: 100 }, { input: 1000, output: 100 }),
]
const ACCOUNT_2_NO_MODEL = [
  meta('cx-blue-2', '2026-12-31T18:00:00.000Z', BETA),
  count('2026-12-31T18:00:01.000Z', { input: 44, output: 4 }, { input: 44, output: 4 }),
]

/** Below the user's home: `.codex/sessions`. */
export const CODEX_HOME_FILES: Readonly<Record<string, string>> = {
  '2026/12/20/rollout-2026-12-20T10-00-00-cx-home-1.jsonl': file(...HOME_1),
  '2026/12/28/rollout-2026-12-28T09-00-00-cx-sub.jsonl': file(...SUB),
  '2026/12/29/rollout-2026-12-29T08-00-00-no-id.jsonl': file(...NO_ID),
  '2026/12/29/rollout-2026-12-29T09-00-00-cx-late.jsonl': file(...LATE_HEADER),
  '2026/12/29/rollout-empty.jsonl': '',
  '2026/12/29/notes.jsonl': file(J({ note: 'not a rollout' })),
}
/** An account's own sessions folder each. */
export const CODEX_ACCOUNT_FILES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [CODEX_ACCOUNT_1]: { '2026/12/27/rollout-2026-12-27T07-00-00-cx-red-1.jsonl': file(...ACCOUNT_1) },
  [CODEX_ACCOUNT_2]: {
    '2026/12/17/rollout-2026-12-17T12-00-00-cx-blue-fork.jsonl': file(...ACCOUNT_2_FORK),
    '2026/12/31/rollout-2026-12-31T18-00-00-cx-blue-2.jsonl': file(...ACCOUNT_2_NO_MODEL),
  },
}

export const CODEX_APPENDED: Readonly<Record<string, string>> = {
  '2026/12/20/rollout-2026-12-20T10-00-00-cx-home-1.jsonl': file(count('2026-12-31T19:00:00.000Z', { input: 3500, cached: 150, output: 900 }, { input: 500, cached: 50, output: 100 })),
}
export const CODEX_ACCOUNT_APPENDED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [CODEX_ACCOUNT_1]: { '2026/12/27/rollout-2026-12-27T07-00-00-cx-red-1.jsonl': file(count('2026-12-31T19:30:00.000Z', { input: 900, output: 90 }, { input: 200, output: 20 })) },
}
/** A rollout cut shorter than what was read of it. */
export const CODEX_TRUNCATED: Readonly<Record<string, string>> = {
  '2026/12/28/rollout-2026-12-28T09-00-00-cx-sub.jsonl': file(...SUB.slice(0, 4)),
}

/** A rollout with a tool output line past the longest line the reader decodes. Read whole only. */
export const CODEX_GIANT: Readonly<Record<string, string>> = {
  '2026/12/30/rollout-2026-12-30T11-00-00-cx-giant.jsonl': file(
    meta('cx-giant', '2026-12-30T11:00:00.000Z', ALPHA, { model: 'gpt-5.5' }),
    toolOutput('2026-12-30T11:00:01.000Z', '"token_count" '.repeat(90_000)),
    count('2026-12-30T11:00:02.000Z', { input: 12, output: 3 }, { input: 12, output: 3 }),
  ),
}

// ── Another machine's copies ─────────────────────────────────────────────────

const COPY_ID = '0a0a0a0a-1b1b-4c2c-8d3d-4e4e4e4e4e4e'
const ROLLOUT_ID = '0b0b0b0b-1c1c-4d2d-8e3e-4f4f4f4f4f4f'
const COPY_LINES = [
  asst({ id: 'msg_m1', req: 'req_m1', model: 'claude-opus-4-8', ts: '2026-12-29T06:00:00.000Z', cwd: '/srv/demo', inp: 900, out: 90 }),
  asst({ id: 'msg_m2', req: 'req_m2', model: 'claude-sonnet-4-6', ts: '2026-12-29T06:01:00.000Z', cwd: '/srv/demo', inp: 800, out: 80 }),
  // A turn this computer has too: it counts here, not as the machine's.
  asst({ id: 'msg_a2', model: 'claude-sonnet-4-6', ts: '2026-12-22T11:00:00.000Z', inp: 10, out: 20, read: 30, write: 40 }),
]
const ROLLOUT_LINES = [
  meta('cx-there', '2026-12-29T07:00:00.000Z', '/srv/demo', { model: 'gpt-5.5' }),
  context('2026-12-29T07:00:01.000Z', 'gpt-5.5'),
  count('2026-12-29T07:00:02.000Z', { input: 600, cached: 60, output: 60 }, { input: 600, cached: 60, output: 60 }),
  count('2026-12-29T07:00:03.000Z', { input: 1100, cached: 100, output: 100 }, { input: 500, cached: 40, output: 40 }),
]

/** The bytes of the first `n` lines of a copy, as its note counts them. */
const bytesOf = (lines: readonly string[], n: number): number => Buffer.byteLength(file(...lines.slice(0, n)), 'utf8')
const note = (name: string, format: string, lines: readonly string[], accounts: Array<[number, string]>): string =>
  J({ file: name, format, accounts, len: bytesOf(lines, lines.length), taken: bytesOf(lines, lines.length), rev: 0, skipping: false, tail: '', wordsFrom: 0, seenOff: false })

/** Below the copies folder: `<machine>/<file>`. The account changes part way through the transcript. */
export const COPY_FILES: Readonly<Record<string, string>> = {
  [`${MACHINE}/${COPY_ID}.jsonl`]: file(...COPY_LINES),
  [`${MACHINE}/${COPY_ID}.copy.json`]: note(`${COPY_ID}.jsonl`, 'claude-jsonl', COPY_LINES, [[0, CLAUDE_ACCOUNT], [bytesOf(COPY_LINES, 1), CLAUDE_ACCOUNT_2]]),
  [`${MACHINE}/rollout-${ROLLOUT_ID}.jsonl`]: file(...ROLLOUT_LINES),
  [`${MACHINE}/${ROLLOUT_ID}.copy.json`]: note(`rollout-${ROLLOUT_ID}.jsonl`, 'codex-rollout', ROLLOUT_LINES, [[0, ''], [bytesOf(ROLLOUT_LINES, 3), CODEX_ACCOUNT_1]]),
}

/** The accounts Claude sessions are reported under (the second session under none). */
export const SESSION_ACCOUNTS: ReadonlyArray<readonly [string, string]> = [[S1, CLAUDE_ACCOUNT], [S3, CLAUDE_ACCOUNT_2]]
/** The accounts Settings leaves out in the records' left-out cases. */
export const LEFT_OUT = [CLAUDE_ACCOUNT, CODEX_ACCOUNT_2]
/** The time the figures are asked for. */
export const NOW_MS = Date.parse('2027-01-01T12:00:00.000Z')
