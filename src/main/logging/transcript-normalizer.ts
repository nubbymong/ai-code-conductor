/**
 * transcript-normalizer.ts — Versioned, defensive JSONL-to-NewMessage normalizer.
 *
 * This is ONE of exactly TWO modules allowed to know Claude Code's transcript
 * JSONL format (the other being discovery). Everything else consumes its output.
 *
 * Design contract:
 *  - NEVER throws on any input, including shape drift, unknown types, or
 *    malformed JSON.
 *  - Maps the real 605k-line histogram (2026-06-06) faithfully.
 *  - PARSER_VERSION is bumped whenever the output shape or mapping rules change.
 *  - What is not kept: a record type the app does not read (Claude Code's
 *    internal records, its copies of API requests among them, and any type a
 *    later version adds) and a user or assistant entry this cannot read give NO
 *    row. They are counted (stats.unknown) and their type is named
 *    (stats.unknownTypes, bounded by recordTypeName); nothing of the line is
 *    stored. Thinking, tool results and metadata are skipped as before.
 */

import type { NewMessage, ConversationFacts } from './transcripts-db'
import { SUMMARY_MAX_CHARS, TITLE_MAX_CHARS, labelText } from './conversations'

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export const PARSER_VERSION = 3

/**
 * Message kind produced by the normalizer. transcripts-db keeps kind as string.
 * LOGS40: a user row that is not the user's own words has a kind of its own
 * (a command or its output, a background task's notice, an interrupt, the
 * compaction summary, context the harness added), so the page can draw it as one
 * quiet line and the counts of prompts count only the user's words.
 */
export type MessageKind =
  | 'message' | 'tool_call' | 'sidechain'
  | 'command' | 'background' | 'interrupt' | 'compaction' | 'context'

/** The kinds a user row can have. */
export type UserRowKind = Extract<MessageKind, 'message' | 'command' | 'background' | 'interrupt' | 'compaction' | 'context'>

const REMINDER_RE = /^\s*<system-reminder>[\s\S]*?<\/system-reminder>/

/**
 * The kind of a user row, from its text alone (a stored row is read the same
 * way the normalizer reads a new one). A prefix names it; a block the user
 * pasted that holds such a tag later on stays a message. Reminders the harness
 * put in front of the user's words are not the words: a row of reminders and
 * nothing else is context, one with words after them is a message.
 */
export function classifyUserText(text: string): UserRowKind {
  let t = text
  let stripped = false
  for (let m = REMINDER_RE.exec(t); m !== null; m = REMINDER_RE.exec(t)) {
    t = t.slice(m[0].length)
    stripped = true
  }
  t = t.trimStart()
  if (t === '') return stripped ? 'context' : 'message'
  if (/^<(?:command-name|command-message|local-command-stdout|local-command-stderr|bash-input|bash-stdout|bash-stderr)>/.test(t)) return 'command'
  if (t.startsWith('<task-notification>')) return 'background'
  // A message another agent, another session or a teammate sent to this session: not the reader's words
  // (it can wait in the queue as one). The CLI's own text matching also allows a backslash after the "<".
  if (/^<\\?(?:agent-message|cross-session-message|teammate-message)(?=[\s>])/.test(t)) return 'background'
  if (t.startsWith('[Request interrupted by user')) return 'interrupt'
  if (t.startsWith('This session is being continued from a previous conversation')) return 'compaction'
  if (/^<(?:local-command-caveat|user-prompt-submit-hook|session-start-hook)>/.test(t)) return 'context'
  return 'message'
}

export interface NormalizerStats {
  malformed: number
  skippedMeta: number
  /** Records it does not read (no row is made for them). */
  unknown: number
  /** Count of individual content parts that hit the unknown fall-through. */
  unknownParts: number
  /** The type names of the records counted in `unknown`, each once, through
   *  recordTypeName, at most UNKNOWN_TYPES_MAX of them. */
  unknownTypes: string[]
}

/** The most queued prompts one normalizer waits to meet again. */
const QUEUED_MAX = 32

/** The most record-type names one normalizer keeps in stats.unknownTypes. */
const UNKNOWN_TYPES_MAX = 32

const RECORD_TYPE_NAME_RE = /^[A-Za-z0-9_.-]{1,64}$/

/**
 * A record type's name as it may be kept and logged: 1 to 64 characters of
 * letters, digits, underscore, dot and dash as it is; anything else (too long,
 * empty, a space or a control character, not a string) is '(other)'. A
 * transcript is untrusted text: no other form of a name reaches the log.
 */
export function recordTypeName(type: unknown): string {
  return typeof type === 'string' && RECORD_TYPE_NAME_RE.test(type) ? type : '(other)'
}

/** Count one record the normalizer does not read, and keep its type's name
 *  (once, up to UNKNOWN_TYPES_MAX names). The Codex rollout normalizer counts
 *  its unread records the same way. */
export function countUnknownRecord(stats: NormalizerStats, type: unknown): void {
  stats.unknown++
  const name = recordTypeName(type)
  if (stats.unknownTypes.length < UNKNOWN_TYPES_MAX && !stats.unknownTypes.includes(name)) stats.unknownTypes.push(name)
}

export interface Normalizer {
  push(line: string): NewMessage[]
  stats: NormalizerStats
  /** LOGS40: what the records pushed since the last call say of the
   *  conversation itself (its title, its summary), once; {} when nothing. */
  takeFacts(): ConversationFacts
}

/**
 * P3.16 (M1): `skip` says whether a record written at a time (its own
 * `timestamp`, else the one of the record before it in this read; null when
 * there is none) is left out: nothing of it is indexed, and one divider
 * (`skippedLabel`) goes where a skipped run of records was, before the next
 * rows kept. The rule a Codex rollout's records are read by
 * (codex-rollout-normalizer.ts), for a Claude transcript.
 *
 * LOGS40: `subagents: false` (Settings, Logs group: Index subagents off) leaves out every entry a
 * subagent wrote (isSidechain): no row, so the indexes of the rows around it stay in a row. Absent
 * or true keeps them, as a run started before the choice did.
 */
export function makeNormalizer(opts?: { startIdx?: number; startTs?: number; skip?: (recordTs: number | null) => boolean; skippedLabel?: string; subagents?: boolean }): Normalizer {
  const inner = makeRecordNormalizer(opts)
  if (!opts?.skip) return inner
  const skip = opts.skip
  const label = opts.skippedLabel ?? ''
  /** The last record time this read has seen (its own records only). */
  let lastOwnTs: number | null = null
  let skipped = false

  function push(line: string): NewMessage[] {
    if (typeof line !== 'string' || !line.trim()) return []
    let entry: unknown
    try { entry = JSON.parse(line) } catch { return inner.push(line) }
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return inner.push(line)
    const own = recordTime((entry as Record<string, unknown>)['timestamp'])
    if (own !== null) lastOwnTs = own
    if (skip(own ?? lastOwnTs)) {
      if (yieldsRows(entry as Record<string, unknown>, opts?.subagents !== false)) skipped = true
      return []
    }
    const out = inner.push(line)
    if (skipped && out.length > 0) {
      // The divider takes the first row's place; the rows move up by one.
      const first = out[0]
      for (const m of out) m.idx++
      inner.advanceIdx()
      out.unshift({ idx: first.idx - 1, ts: first.ts, role: 'system', kind: 'clear', content: label })
      skipped = false
    }
    return out
  }

  return { push, stats: inner.stats, takeFacts: inner.takeFacts }
}

/** A date-time with a zone designator (Z or an offset), the form Claude Code writes. */
const ZONED_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/

/** P3.16 (M1): a record's time for the not-indexed rule, when its stamp is a
 *  date-time with a zone designator. A stamp with none is no time (Date.parse
 *  would read it as the machine's local time, not the clock the windows are
 *  kept in), as for a Codex record. */
function recordTime(value: unknown): number | null {
  if (typeof value !== 'string' || !ZONED_TIME_RE.test(value)) return null
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : null
}

/** P3.16 (M1): whether a record would give rows (so leaving it out leaves a
 *  divider): only a conversation entry, and only with content that shows
 *  (text, an image, a tool call). Metadata, an entry of any other type (a
 *  record the app does not read gives no row) and a conversation entry it
 *  cannot read give none. */
function yieldsRows(obj: Record<string, unknown>, subagents: boolean): boolean {
  if (obj['isMeta'] === true) return false
  if (!subagents && obj['isSidechain'] === true) return false
  const type = typeof obj['type'] === 'string' ? obj['type'] : undefined
  if (type === 'queue-operation') return obj['operation'] === 'enqueue' && typeof obj['content'] === 'string' && obj['content'].trim() !== ''
  if (type !== 'user' && type !== 'assistant') return false
  const message = obj['message']
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return false
  const content = (message as Record<string, unknown>)['content']
  if (typeof content === 'string') return content.trim() !== ''
  if (!Array.isArray(content)) return false
  return content.some((p) => {
    if (p === null || typeof p !== 'object' || Array.isArray(p)) return false
    const part = p as Record<string, unknown>
    return (part['type'] === 'text' && typeof part['text'] === 'string' && part['text'] !== '') || part['type'] === 'image' || part['type'] === 'tool_use'
  })
}

function makeRecordNormalizer(opts?: { startIdx?: number; startTs?: number; subagents?: boolean }): Normalizer & { advanceIdx(): void } {
  let nextIdx = opts?.startIdx ?? 0
  let lastTs = opts?.startTs ?? 0
  // LOGS40: the facts not yet taken; a custom title seen is never replaced by an automatic one.
  let pending: ConversationFacts = {}
  let customSeen = false

  function noteFact(obj: Record<string, unknown>, type: string): void {
    const field = type === 'custom-title' ? obj['customTitle'] : type === 'ai-title' ? obj['aiTitle'] : obj['summary']
    if (typeof field !== 'string') return
    if (type === 'summary') {
      const text = labelText(field, SUMMARY_MAX_CHARS)
      if (text) pending.harnessSummary = text
      return
    }
    const title = labelText(field, TITLE_MAX_CHARS)
    if (!title) return
    if (type === 'custom-title') {
      customSeen = true
      pending.harnessTitle = title
      pending.titleIsCustom = true
    } else if (!customSeen) {
      pending.harnessTitle = title
      pending.titleIsCustom = false
    }
  }

  function takeFacts(): ConversationFacts {
    const out = pending
    pending = {}
    return out
  }

  // LOGS40: the words the reader typed while a reply was running, from queue records.
  // An 'enqueue' record is the prompt's row (it is the only place the words are written when
  // the prompt is absorbed into the running reply). The user entry that may follow it repeats
  // the words and is not a second prompt, but only when it follows a 'dequeue' record at once:
  //   - 'dequeue' (no words): the oldest queued prompt is sent, its user entry comes next, so
  //     one entry with queued words is now owed (`due`). The next reply of the assistant
  //     ends the wait: an entry after it is a prompt of its own.
  //   - 'remove' (the words, when it has them): that prompt is out of the queue, and no entry
  //     is written for it. A 'remove' with no words takes out the oldest.
  //   - 'popAll': every queued prompt is back in the input box; nothing is owed.
  // Entries with the same words that no dequeue announced are never taken for a repeat, so a
  // short prompt typed again later ('yes', 'continue') keeps its row.
  const queued: string[] = []
  let due = 0

  function processQueueRecord(obj: Record<string, unknown>): NewMessage[] {
    const operation = obj['operation']
    const content = obj['content']
    if (operation === 'dequeue') {
      if (queued.length > 0) due++
      stats.skippedMeta++
      return []
    }
    if (operation === 'remove') {
      const words = typeof content === 'string' ? content.trim() : ''
      const at = words === '' ? 0 : queued.indexOf(words)
      if (at >= 0 && queued.length > 0) queued.splice(at, 1)
      stats.skippedMeta++
      return []
    }
    if (operation === 'popAll') {
      queued.length = 0
      due = 0
      stats.skippedMeta++
      return []
    }
    if (operation !== 'enqueue' || typeof content !== 'string' || content.trim() === '') {
      stats.skippedMeta++
      return []
    }
    queued.push(content.trim())
    if (queued.length > QUEUED_MAX) queued.shift()
    return [{ idx: nextIdx++, ts: resolveTs(obj), role: 'user', kind: classifyUserText(content), content }]
  }

  /** A user entry that repeats the words of a prompt a 'dequeue' just sent: met once, and not a row of its own. */
  function metQueued(role: string, isSidechain: boolean, content: string): boolean {
    if (role !== 'user' || isSidechain || due === 0 || queued.length === 0) return false
    const at = queued.indexOf(content.trim())
    if (at < 0) return false
    queued.splice(at, 1)
    due--
    return true
  }

  const stats: NormalizerStats = { malformed: 0, skippedMeta: 0, unknown: 0, unknownParts: 0, unknownTypes: [] }

  function push(line: string): NewMessage[] {
    // 0. Blank/whitespace-only line — not malformed, just empty (e.g. trailing newline)
    if (!line.trim()) return []

    // 1. Parse JSON — malformed → silent empty
    let entry: unknown
    try {
      entry = JSON.parse(line)
    } catch {
      stats.malformed++
      return []
    }

    // Reject non-object values (null, number, string, array, boolean)
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      stats.malformed++
      return []
    }

    const obj = entry as Record<string, unknown>

    // 2. isMeta shortcut — any entry flagged isMeta:true is always metadata
    if (obj['isMeta'] === true) {
      stats.skippedMeta++
      return []
    }

    const entryType = typeof obj['type'] === 'string' ? obj['type'] : undefined

    // 2b. A prompt typed while a reply runs: the queue record is the reader's words.
    if (entryType === 'queue-operation') return processQueueRecord(obj)

    // 3. Known metadata/skip types
    if (entryType !== undefined && SKIP_TYPES.has(entryType)) {
      if (entryType === 'custom-title' || entryType === 'ai-title' || entryType === 'summary') noteFact(obj, entryType)
      stats.skippedMeta++
      return []
    }

    // 4. Conversation entries: user / assistant
    if (entryType === 'user' || entryType === 'assistant') {
      // LOGS40: Index subagents off: what a subagent wrote is read as metadata (counted, no row).
      if (opts?.subagents === false && obj['isSidechain'] === true) {
        stats.skippedMeta++
        return []
      }
      return processConversationEntry(obj, entryType)
    }

    // 5. A record type the app does not read: counted and named, no row.
    countUnknownRecord(stats, entryType)
    return []
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  function resolveTs(obj: Record<string, unknown>): number {
    // Prefer ISO string `timestamp`
    if (typeof obj['timestamp'] === 'string') {
      const ms = Date.parse(obj['timestamp'])
      if (!isNaN(ms)) {
        lastTs = ms
        return ms
      }
    }
    // Fall back to numeric `ts`
    if (typeof obj['ts'] === 'number' && isFinite(obj['ts'])) {
      lastTs = obj['ts']
      return obj['ts']
    }
    // Inherit lastTs (or 0 if none seen yet)
    return lastTs
  }

  /** The kind of a text row: a sidechain row stays one; the user's rows are read by their text. */
  function rowKind(role: string, isSidechain: boolean, content: string): MessageKind {
    if (isSidechain) return 'sidechain'
    return role === 'user' ? classifyUserText(content) : 'message'
  }

  function processConversationEntry(
    obj: Record<string, unknown>,
    entryType: string,
  ): NewMessage[] {
    const messageField = obj['message']
    if (messageField === null || typeof messageField !== 'object' || Array.isArray(messageField)) {
      // No message field or wrong shape: not readable, counted, no row.
      countUnknownRecord(stats, entryType)
      return []
    }

    const msgObj = messageField as Record<string, unknown>
    // role: from message.role, falling back to entry type
    const role = typeof msgObj['role'] === 'string' ? msgObj['role'] : entryType
    const isSidechain = obj['isSidechain'] === true
    // A reply of the assistant is written between a prompt and the next: no user entry is owed any more.
    if (role === 'assistant' && !isSidechain) due = 0
    const ts = resolveTs(obj)
    const content = msgObj['content']

    // --- Plain string content (13k real entries) ---
    if (typeof content === 'string') {
      if (content.trim() === '') return []
      if (metQueued(role, isSidechain, content)) return []
      return [
        {
          idx: nextIdx++,
          ts,
          role,
          kind: rowKind(role, isSidechain, content),
          content,
        },
      ]
    }

    // --- Array content ---
    if (Array.isArray(content)) {
      return processContentArray(content, role, ts, isSidechain, obj)
    }

    // --- Unrecognizable content shape: counted, no row ---
    countUnknownRecord(stats, entryType)
    return []
  }

  function processContentArray(
    parts: unknown[],
    role: string,
    ts: number,
    isSidechain: boolean,
    obj: Record<string, unknown>,
  ): NewMessage[] {
    const out: NewMessage[] = []

    // Accumulate text and image fragments into one message
    const textFragments: string[] = []

    // Flush the accumulated text/image message if any
    const flushMessage = () => {
      if (textFragments.length > 0) {
        const content = textFragments.join('\n\n')
        if (content.trim() !== '' && !metQueued(role, isSidechain, content)) {
          out.push({
            idx: nextIdx++,
            ts,
            role,
            kind: rowKind(role, isSidechain, content),
            content,
          })
        }
        textFragments.length = 0
      }
    }

    for (const part of parts) {
      if (part === null || typeof part !== 'object' || Array.isArray(part)) {
        // Non-object part (null / primitive / array) — count in part-level drift telemetry
        stats.unknownParts++
        continue
      }

      const p = part as Record<string, unknown>
      const partType = typeof p['type'] === 'string' ? p['type'] : undefined

      if (partType === 'text') {
        // Accumulate text
        const text = typeof p['text'] === 'string' ? p['text'] : ''
        if (text.length > 0) textFragments.push(text)
        continue
      }

      if (partType === 'image') {
        // Append literal '[image]' token to current message
        textFragments.push('[image]')
        continue
      }

      if (partType === 'thinking') {
        // v1 decision: skip thinking parts
        continue
      }

      if (partType === 'tool_result') {
        // Privacy + size: skip tool results entirely
        continue
      }

      if (partType === 'tool_use') {
        // Each tool_use becomes a separate tool_call row AFTER flushing any
        // accumulated text so the ordering is: message first, then tool_calls.
        flushMessage()
        const toolName = typeof p['name'] === 'string' ? p['name'] : ''
        const toolMeta = buildToolMeta(p['input'])
        out.push({
          idx: nextIdx++,
          ts,
          role,
          kind: (isSidechain ? 'sidechain' : 'tool_call') as MessageKind,
          content: '',
          toolName,
          toolMeta,
        })
        continue
      }

      // Unknown part type — count in part-level drift telemetry (not entry-level unknown)
      stats.unknownParts++
    }

    flushMessage()

    // If the entry produced nothing (e.g. all tool_result or all whitespace text),
    // return empty without incrementing stats — this is expected behaviour.
    return out
  }

  return { push, stats, takeFacts, advanceIdx: () => { nextIdx++ } }
}

// ---------------------------------------------------------------------------
// Module-level constants and utilities
// ---------------------------------------------------------------------------

/** Types counted in skippedMeta — known metadata, 15%+ of real entries. */
const SKIP_TYPES = new Set([
  'attachment',
  'last-prompt',
  'pr-link',
  'permission-mode',
  'custom-title',
  'agent-name',
  'system',
  'queue-operation',
  'mode',
  'ai-title',
  'progress',
  'worktree-state',
  'file-history-snapshot',
  'summary',
  // LOG1: Claude Code's internal records, written since about October. The app
  // never shows them; the biggest are its copies of API requests (and the
  // blobs of those). Skipped as metadata, not counted as unknown.
  'api-request',
  'api-request-blob',
  'data-flow-records',
  'file-history-delta',
  'atis-latch',
  'session-owner',
  'bridge-session',
])

/** Safely stringify any value without throwing. */
function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v) ?? ''
  } catch {
    return ''
  }
}

/** Preview keys extracted for toolMeta. Order matters: earlier keys survive cap longer. */
const TOOL_META_KEYS = ['file_path', 'command', 'url', 'query', 'pattern', 'prompt', 'description'] as const

const TOOL_META_VALUE_CAP = 200
const TOOL_META_TOTAL_CAP = 2048

/** Truncate a string value to TOOL_META_VALUE_CAP chars, guarding against a lone high surrogate. */
function capMetaValue(s: string): string {
  if (s.length <= TOOL_META_VALUE_CAP) return s
  let cut = TOOL_META_VALUE_CAP
  const lastCode = s.charCodeAt(cut - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) cut--
  return s.slice(0, cut)
}

/**
 * Build a bounded JSON string of notable tool arguments.
 *
 * - Extracts only TOOL_META_KEYS; ignores all other input fields.
 * - Truncates each string value to 200 chars (surrogate-safe).
 * - If the serialized JSON exceeds 2048 chars, drops trailing keys in reverse
 *   TOOL_META_KEYS order until it fits. Falls back to '{"_truncated":true}'
 *   only if even {file_path} alone would exceed the cap.
 * - The Codex rollout normalizer (P3.12) builds its preview with this too.
 */
export function buildToolMeta(input: unknown): string {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return '{}'

  const inp = input as Record<string, unknown>
  const preview: Record<string, string> = {}

  for (const key of TOOL_META_KEYS) {
    const val = inp[key]
    if (val !== undefined) {
      const str = typeof val === 'string' ? val : safeStringify(val)
      preview[key] = capMetaValue(str)
    }
  }

  let json = safeStringify(preview)
  if (json.length <= TOOL_META_TOTAL_CAP) return json

  // Drop trailing preview keys (in reverse TOOL_META_KEYS order) until it fits
  const keysInOrder = [...TOOL_META_KEYS] as string[]
  for (let i = keysInOrder.length - 1; i >= 0; i--) {
    delete preview[keysInOrder[i]]
    json = safeStringify(preview)
    if (json.length <= TOOL_META_TOTAL_CAP) return json
  }

  // Even {file_path} alone exceeded the cap — return sentinel
  return '{"_truncated":true}'
}
