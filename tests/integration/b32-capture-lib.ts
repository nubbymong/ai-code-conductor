/**
 * The readers of the beta.32 capture run (plan 2.1.3-beta.32, lane L11 step
 * L11.1): what tests/integration/b32-capture-facts.capture.ts measures facts
 * F11, F13, F14 and F15 with, from the recordings that
 * scripts/ci/b32-capture.cjs and tests/integration/b32-capture-sign-in.capture.ts
 * write (and the frames under tests/fixtures/b32-capture/). Pure, apart from
 * `replay`, which feeds a headless xterm. Unit tested in
 * tests/unit/scripts/b32-capture-lib.test.ts.
 */
import { Terminal } from '@xterm/headless'

export interface RecEvent { t: number; ev: string; label?: string; keys?: string; code?: number; signal?: number | null; screen?: string; hex?: string }
export interface Recording {
  format: string
  fact: string
  name: string
  program?: string
  cols: number
  rows: number
  t0: number
  reached: boolean
  why?: string | null
  chunks: { t: number; hex: string }[]
  events: RecEvent[]
  scrubbed?: Record<string, number>
}
export interface Chunk { t: number; text: string }

/** The recording's chunks as text, each decoded from its bytes. */
export function chunksOf(rec: Pick<Recording, 'chunks'>): Chunk[] {
  const dec = new TextDecoder('utf-8')
  return rec.chunks.map((c) => ({ t: c.t, text: dec.decode(Buffer.from(c.hex, 'hex'), { stream: true }) }))
}
export const streamOf = (chunks: Chunk[]): string => chunks.map((c) => c.text).join('')
/** The time of a mark, or undefined. */
export const markAt = (rec: Pick<Recording, 'events'>, label: string): number | undefined => rec.events.find((e) => e.ev === 'mark' && e.label === label)?.t

const ESC = '\u001b'
const BEL = '\u0007'

/** Every escape sequence out (CSI, OSC to BEL or ST, and the two-character ones). */
export function stripEscapes(s: string): string {
  return s
    .replace(/\u001b\][\s\S]*?(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b[PX^_][\s\S]*?\u001b\\/g, '')
    .replace(/\u001b[()*+-./][0-~]/g, '')
    .replace(/\u001b[@-Z\\-_=>78]/g, '')
}

export interface OscLink { uri: string; params: string; text: string }

/** The terminal hyperlinks (OSC 8) in `stream`: each opened one's target,
 *  its parameters and the visible text up to its close (escapes out). */
export function oscLinks(stream: string): OscLink[] {
  const re = /\u001b\]8;([^;\u0007\u001b]*);([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g
  const out: OscLink[] = []
  let open: { uri: string; params: string; from: number } | null = null
  let m: RegExpExecArray | null
  while ((m = re.exec(stream))) {
    if (open) out.push({ uri: open.uri, params: open.params, text: stripEscapes(stream.slice(open.from, m.index)) })
    open = m[2] ? { uri: m[2], params: m[1], from: re.lastIndex } : null
  }
  if (open) out.push({ uri: open.uri, params: open.params, text: stripEscapes(stream.slice(open.from)) })
  return out
}

export interface Row { y: number; text: string; wrapped: boolean; underline: boolean[] }

/** Feeds the chunks (up to time `until`) to a headless xterm of the
 *  recording's size and returns every line of its buffer: the text (right
 *  trimmed), whether xterm wrapped it onto the line before (isWrapped), and
 *  which of its cells are underlined. `each` sees the terminal after every
 *  chunk. */
export async function replay(chunks: Chunk[], cols: number, rows: number, opts: { until?: number; each?: (t: number, term: Terminal) => void } = {}): Promise<Row[]> {
  const term = new Terminal({ cols, rows, scrollback: 10000, allowProposedApi: true })
  try {
    for (const c of chunks) {
      if (opts.until !== undefined && c.t > opts.until) break
      await new Promise<void>((r) => term.write(c.text, r))
      opts.each?.(c.t, term)
    }
    return linesOf(term)
  } finally {
    term.dispose()
  }
}

export function linesOf(term: Terminal, from = 0, to?: number): Row[] {
  const buf = term.buffer.active
  const out: Row[] = []
  const end = to ?? buf.length
  for (let y = from; y < end; y++) {
    const line = buf.getLine(y)
    if (!line) continue
    const underline: boolean[] = []
    for (let x = 0; x < term.cols; x++) underline.push(!!line.getCell(x)?.isUnderline())
    out.push({ y, text: line.translateToString(true), wrapped: line.isWrapped, underline })
  }
  return out
}

/** The view's rows (the CLI's screen). */
export function screenRows(term: Terminal): Row[] {
  const buf = term.buffer.active
  return linesOf(term, buf.viewportY, buf.viewportY + term.rows)
}

/** The view's rows as text only (cheap enough to read after every chunk). */
export function screenTexts(term: Terminal): string[] {
  const buf = term.buffer.active
  const out: string[] = []
  for (let y = buf.viewportY; y < buf.viewportY + term.rows; y++) out.push(buf.getLine(y)?.translateToString(true) ?? '')
  return out
}

export interface AddressRows { rows: Row[]; joined: string; cols: { start: number; end: number }[] }

/** The rows an address starting `prefix` is drawn on: the row it starts on,
 *  then each next row while the address goes on (a row xterm wrapped, or a
 *  row whose trimmed text has no space and whose characters an address may
 *  hold). `joined` is the address read across them. */
export function addressRows(lines: Row[], prefix = 'https://'): AddressRows | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = lines[i].text.indexOf(prefix)
    if (at < 0) continue
    const first = lines[i].text.slice(at).split(/\s/)[0]
    const rows = [lines[i]]
    const cols = [{ start: at, end: at + first.length }]
    let joined = first
    for (let j = i + 1; j < lines.length; j++) {
      const t = lines[j].text
      const body = t.trim()
      if (body === '' || /\s/.test(body) || !/^[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/.test(body)) break
      if (!lines[j].wrapped && !/[?&=%/]/.test(body) && body.length < 8) break
      rows.push(lines[j])
      const start = t.length - t.trimStart().length
      cols.push({ start, end: start + body.length })
      joined += body
    }
    return { rows, joined, cols }
  }
  return null
}

export interface Placed { y: number; start: number; end: number; piece: string; wrapped: boolean; spaceBefore: boolean | null; prefix: string }

/** The rows `command` is drawn on, in order: where on each it starts and
 *  ends (columns), whether xterm wrapped the row, whether a space stood
 *  between it and the row before (false: the break fell inside a word), and
 *  what stands before it on the row. Null when it is not on the screen. */
export function locate(lines: Row[], command: string): Placed[] | null {
  const least = Math.min(6, command.length)
  // Each place a row could start the command: after a non-word character,
  // its rest of the row a start of the command (or the whole of it).
  const starts: { i: number; at: number }[] = []
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text
    for (let at = 0; at + least <= t.length; at++) {
      if (at > 0 && /[A-Za-z0-9]/.test(t[at - 1])) continue
      const s = t.slice(at).replace(/\s+$/, '')
      if (s.length >= least && (command.startsWith(s) || s.startsWith(command))) starts.push({ i, at })
    }
  }
  for (const { i, at } of starts) {
    const firstText = lines[i].text.slice(at).replace(/\s+$/, '')
    if (firstText.startsWith(command)) return [{ y: lines[i].y, start: at, end: at + command.length, piece: command, wrapped: lines[i].wrapped, spaceBefore: null, prefix: lines[i].text.slice(0, at) }]
    const placed: Placed[] = [{ y: lines[i].y, start: at, end: at + firstText.length, piece: firstText, wrapped: lines[i].wrapped, spaceBefore: null, prefix: lines[i].text.slice(0, at) }]
    let rest = command.slice(firstText.length)
    for (let j = i + 1; j < lines.length && rest.length > 0; j++) {
      const t = lines[j].text.replace(/\s+$/, '')
      const want = rest.replace(/^\s+/, '')
      let k = -1
      for (let x = 0; x < t.length; x++) {
        const s = t.slice(x)
        if (/[A-Za-z0-9]/.test(t.slice(0, x))) break
        if (s && (want.startsWith(s) || s.startsWith(want))) { k = x; break }
      }
      if (k < 0) break
      const body = t.slice(k)
      const used = Math.min(body.length, want.length)
      placed.push({ y: lines[j].y, start: k, end: k + used, piece: body.slice(0, used), wrapped: lines[j].wrapped, spaceBefore: rest.length !== want.length, prefix: t.slice(0, k) })
      rest = want.slice(used)
    }
    if (rest.length === 0) return placed
  }
  return null
}

export interface WrapFacts {
  rows: number
  firstStart: number
  contStarts: number[]
  ends: number[]
  xtermWrapped: boolean[]
  /** Breaks between two letters or digits, with no space: the row was filled. */
  breaksInWord: number
  /** Breaks with no space after a mark (a `-` or a `/`, say): a place the TUI
   *  may break at, so the row was not filled to the width. */
  breaksAfterMark: number
  /** Each break after a mark: the row it ends (from 0), the column it ends at
   *  and the mark. */
  afterMarks: { row: number; end: number; mark: string }[]
  /** The TUI's wrap width: at least `low`, at most `high`; exact when a
   *  break fell inside a word (that row was filled to it). */
  widthLow: number | null
  widthHigh: number | null
  marginLow: number | null
  marginHigh: number | null
  contIndent: number | null
}

/** The wrap width, right margin and continuation indent `placed` shows on a
 *  terminal of `cols` columns. */
export function wrapFacts(placed: Placed[], command: string, cols: number): WrapFacts {
  const ends = placed.map((p) => p.end)
  let low: number | null = null
  let high: number | null = null
  let inWord = 0
  let afterMark = 0
  const afterMarks: { row: number; end: number; mark: string }[] = []
  for (let i = 0; i < placed.length - 1; i++) {
    const next = placed[i + 1]
    if (next.wrapped) continue
    low = Math.max(low ?? 0, ends[i])
    // The next row's first word (to its next space), which did not fit. A
    // TUI that breaks at marks too would have fit a part of it: the whole word
    // gives a bound that holds whichever places it breaks at.
    const word = next.piece.split(/\s+/)[0].length
    if (next.spaceBefore === false && /[A-Za-z0-9]$/.test(placed[i].piece) && /^[A-Za-z0-9]/.test(next.piece)) {
      inWord += 1
      high = Math.min(high ?? Infinity, ends[i])
    } else if (next.spaceBefore === false) {
      // After a mark, no space: width < end + its length.
      afterMark += 1
      afterMarks.push({ row: i, end: ends[i], mark: placed[i].piece.slice(-1) })
      high = Math.min(high ?? Infinity, ends[i] + word - 1)
    } else {
      // After a space: width < end + 1 + its length.
      high = Math.min(high ?? Infinity, ends[i] + word)
    }
  }
  // No TUI draws past the terminal's last column.
  if (high !== null && high !== Infinity) high = Math.min(high, cols)
  const contStarts = placed.slice(1).map((p) => p.start)
  const same = contStarts.length > 0 && contStarts.every((s) => s === contStarts[0])
  return {
    rows: placed.length,
    firstStart: placed[0]?.start ?? 0,
    contStarts,
    ends,
    xtermWrapped: placed.map((p) => p.wrapped),
    breaksInWord: inWord,
    breaksAfterMark: afterMark,
    afterMarks,
    widthLow: low,
    widthHigh: high === Infinity ? null : high,
    marginLow: high === null || high === Infinity ? null : cols - high,
    marginHigh: low === null ? null : cols - low,
    contIndent: same ? contStarts[0] : null,
  }
}

export interface WrapVerdict {
  /** The wrap width every form allows: the highest of their lows to the
   *  lowest of their highs. Null on a side no form bounds. */
  widthLow: number | null
  widthHigh: number | null
  marginLow: number | null
  marginHigh: number | null
  /** False when no one width fits every form (a low above a high). */
  consistent: boolean
  /** The continuation indents the forms showed (each form's own, when even). */
  indents: number[]
  /** The forms broken over rows, whose bounds were read. */
  from: string[]
  /** Each break after a mark, by form. */
  afterMarks: { key: string; row: number; end: number; mark: string }[]
}

/** One provider's answer at one width, from the forms it printed (prose, a
 *  code block, a `!` line, a token): the wrap width they all allow, its right
 *  margin, the continuation indent and the breaks after a mark. */
export function wrapVerdict(forms: { key: string; facts: WrapFacts }[], cols: number): WrapVerdict {
  const broken = forms.filter((f) => f.facts.rows > 1)
  const lows = broken.map((f) => f.facts.widthLow).filter((v): v is number => v !== null)
  const highs = broken.map((f) => f.facts.widthHigh).filter((v): v is number => v !== null)
  const low = lows.length ? Math.max(...lows) : null
  const high = highs.length ? Math.min(...highs) : null
  return {
    widthLow: low,
    widthHigh: high,
    marginLow: high === null ? null : cols - high,
    marginHigh: low === null ? null : cols - low,
    consistent: low === null || high === null || low <= high,
    indents: [...new Set(broken.map((f) => f.facts.contIndent).filter((v): v is number => v !== null))].sort((a, b) => a - b),
    from: broken.map((f) => f.key),
    afterMarks: broken.flatMap((f) => f.facts.afterMarks.map((m) => ({ key: f.key, ...m }))),
  }
}

/** Elapsed times as a task row shows them, with each one's shape; never a
 *  time of day (`done 12:29 PM`, capture run 48059149840). */
const TIME_RE = /(?<![\w.:])(\d+h ?\d+m(?: ?\d+s)?|\d+m ?\d+s|\d+h|\d+m|\d+(?:\.\d+)?s|\d+:\d\d(?::\d\d)?)(?![\w:])(?! ?[AaPp]\.?[Mm]\b)/g
export function timeTokens(text: string): string[] {
  return [...text.matchAll(TIME_RE)].map((m) => m[1])
}
/** A time's shape, its digits as N: `41m31s` is NmNs, `2h17m` NhNm. */
export const timeShape = (token: string): string => token.replace(/\d+(?:\.\d+)?/g, 'N')

/** How often a time of this shape changes: per second (it shows seconds:
 *  `Ns`, `Nm Ns`, `NmNs`, `N:N`), per minute (minutes, no seconds: `Nm`,
 *  `NhNm`) or slower (`Nh`). */
export type TimeRate = 'per second' | 'per minute' | 'slower'
export const TIME_RATES: readonly TimeRate[] = ['per second', 'per minute', 'slower']
export const rateOf = (shape: string): TimeRate => (/Ns|N:N/.test(shape) ? 'per second' : /Nm/.test(shape) ? 'per minute' : 'slower')

/** The shapes seen, by how often they change, and the rates no shape seen has. */
export function timeRates(shapes: string[]): { reached: Partial<Record<TimeRate, string[]>>; notReached: TimeRate[] } {
  const reached: Partial<Record<TimeRate, string[]>> = {}
  for (const s of new Set(shapes)) (reached[rateOf(s)] ??= []).push(s)
  return { reached, notReached: TIME_RATES.filter((r) => !reached[r]) }
}

/** A time token in seconds (`2h17m`, `1m 5s`, `41s`, `0:42`), or null. */
export function secondsOf(token: string): number | null {
  const colon = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(token)
  if (colon) return colon[3] === undefined ? Number(colon[1]) * 60 + Number(colon[2]) : Number(colon[1]) * 3600 + Number(colon[2]) * 60 + Number(colon[3])
  const m = /^(?:(\d+)h)? ?(?:(\d+)m)? ?(?:(\d+(?:\.\d+)?)s)?$/.exec(token)
  if (!m || (m[1] === undefined && m[2] === undefined && m[3] === undefined)) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

export interface TimedRow { key: string; sample: string; changes: { t: number; times: string[] }[] }

/** Feeds samples of the screen's rows (time, rows) and keeps, for each row
 *  that shows an elapsed time, each time it showed a new one. A row is known
 *  by its text with its times and its other numbers taken out: an agent's row
 *  also counts its tokens (`· ↑ 10 tokens`, then 12, capture run
 *  48059149840), and is still one row. */
export function timedRows(): { add(t: number, rows: string[]): void; rows(): TimedRow[] } {
  const by = new Map<string, TimedRow>()
  return {
    add(t, rows) {
      for (const text of rows) {
        const times = timeTokens(text)
        if (times.length === 0) continue
        const key = text.replace(TIME_RE, '#').replace(/\d+(?:[.,]\d+)*[kKmM]?/g, 'N').replace(/\s+/g, ' ').trim()
        const r = by.get(key) ?? { key, sample: text.trim(), changes: [] }
        const last = r.changes[r.changes.length - 1]
        if (!last || last.times.join(' ') !== times.join(' ')) r.changes.push({ t, times })
        by.set(key, r)
      }
    },
    rows: () => [...by.values()],
  }
}

/** The chunks within [from, to): how many, and the longest time with none
 *  (from the window's start to the first, between two, and from the last to
 *  its end). */
export function gaps(chunks: Chunk[], from: number, to: number): { count: number; maxGapMs: number } {
  const ts = chunks.map((c) => c.t).filter((t) => t >= from && t < to)
  let prev = from
  let max = 0
  for (const t of ts) { max = Math.max(max, t - prev); prev = t }
  max = Math.max(max, to - prev)
  return { count: ts.length, maxGapMs: max }
}

/** A log of lines `<ms since the epoch> <JSON>`, as the capture's hook and
 *  status line commands write it; a line whose JSON does not read is kept as
 *  `bad`. */
export function stampedLines(text: string): { t: number; json: Record<string, unknown> | null; bad?: string }[] {
  const raw: { t: number; body: string }[] = []
  for (const line of text.split('\n')) {
    const m = /^(\d{1,16}) (.*)$/.exec(line)
    if (m) raw.push({ t: Number(m[1]), body: m[2] })
    else if (raw.length) raw[raw.length - 1].body += `\n${line}`
  }
  return raw.map(({ t, body }) => {
    let json: Record<string, unknown> | null = null
    try { const v = JSON.parse(body); json = v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { json = null }
    return json ? { t, json } : { t, json: null, bad: body.trim().slice(0, 200) }
  })
}

const get = (o: unknown, p: string): unknown => p.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null)

/** The phase a time falls in: the last mark at or before it. */
export function phaseOf(marks: { label: string; at: number }[], at: number): string {
  let p = 'start'
  for (const m of [...marks].sort((a, b) => a.at - b.at)) if (m.at <= at) p = m.label
  return p
}

export interface HookRow { phase: string; event: string; tool: string | null; agentId: boolean; agentType: string | null; transcript: 'main' | 'other' | 'none'; session: 'main' | 'other' | 'none'; effort: string | null; count: number }

/** The hook events, each with what tells an agent's apart: its agent id,
 *  its transcript against the main one (SessionStart's, else the first
 *  event's), its session against the main one, and its effort; counted by
 *  phase. Also every field name the events carried, by event. */
export function hookRows(lines: { t: number; json: Record<string, unknown> | null }[], marks: { label: string; at: number }[]): { rows: HookRow[]; fields: Record<string, string[]>; main: { session: string | null; transcript: string | null } } {
  const evs = lines.filter((l) => l.json).map((l) => ({ t: l.t, j: l.json! }))
  const start = evs.find((e) => e.j.hook_event_name === 'SessionStart') ?? evs[0]
  const main = { session: start ? str(start.j.session_id) : null, transcript: start ? str(start.j.transcript_path) : null }
  const fields: Record<string, Set<string>> = {}
  const by = new Map<string, HookRow>()
  for (const { t, j } of evs) {
    const event = str(j.hook_event_name) ?? '?'
    const keys = Object.keys(j).flatMap((k) => (j[k] && typeof j[k] === 'object' && !Array.isArray(j[k]) ? Object.keys(j[k] as object).map((s) => `${k}.${s}`) : [k]))
    for (const k of keys) (fields[event] ??= new Set()).add(k)
    const tp = str(j.transcript_path)
    const sid = str(j.session_id)
    const effort = str(get(j, 'effort.level')) ?? str(j.effort)
    const row: HookRow = {
      phase: phaseOf(marks, t), event, tool: str(j.tool_name), agentId: !!str(j.agent_id), agentType: str(j.agent_type),
      transcript: tp === null ? 'none' : tp === main.transcript ? 'main' : 'other',
      session: sid === null ? 'none' : sid === main.session ? 'main' : 'other',
      effort, count: 1,
    }
    const key = JSON.stringify({ ...row, count: 0 })
    const had = by.get(key)
    if (had) had.count += 1
    else by.set(key, row)
  }
  return { rows: [...by.values()], fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, [...v].sort()])), main }
}

export interface StatusRow { phase: string; effort: string | null; model: string | null; session: 'main' | 'other' | 'none'; transcript: 'main' | 'other' | 'none'; count: number }

/** The status line's input over time: its effort, model, session and
 *  transcript (against the hooks' main ones), counted by phase; and every
 *  field name it carried. */
export function statusRows(lines: { t: number; json: Record<string, unknown> | null }[], marks: { label: string; at: number }[], main: { session: string | null; transcript: string | null }): { rows: StatusRow[]; fields: string[] } {
  const fields = new Set<string>()
  const by = new Map<string, StatusRow>()
  for (const { t, json: j } of lines) {
    if (!j) continue
    for (const k of Object.keys(j)) {
      const v = j[k]
      if (v && typeof v === 'object' && !Array.isArray(v)) for (const s of Object.keys(v)) fields.add(`${k}.${s}`)
      else fields.add(k)
    }
    const sid = str(j.session_id)
    const tp = str(j.transcript_path)
    const row: StatusRow = {
      phase: phaseOf(marks, t), effort: str(get(j, 'effort.level')) ?? str(j.effort), model: str(get(j, 'model.id')),
      session: sid === null ? 'none' : sid === main.session ? 'main' : 'other',
      transcript: tp === null ? 'none' : tp === main.transcript ? 'main' : 'other', count: 1,
    }
    const key = JSON.stringify({ ...row, count: 0 })
    const had = by.get(key)
    if (had) had.count += 1
    else by.set(key, row)
  }
  return { rows: [...by.values()], fields: [...fields].sort() }
}

/** The status line's effort before the first turn (its readings at start
 *  and at ready) and while the agents ran after a turn (main-turn-ended,
 *  workflow-main-ended), and whether it changed between them. With no
 *  reading on either side nothing is compared (capture run 48059149840 had
 *  none in the ready phase itself, only at start). `agents` are the efforts
 *  the agents ran at: when none differs from the readings before the turn, a
 *  status line that followed an agent would read the same as one that did
 *  not, so nothing is decided (capture run 48059149840: every agent at high,
 *  as the main session). */
export function effortChange(rows: StatusRow[], agents: string[]): { before: string[]; during: string[]; agents: string[]; verdict: 'changed' | 'unchanged' | 'not measured' | 'not decided' } {
  const of = (phases: string[]): string[] => [...new Set(rows.filter((r) => phases.includes(r.phase)).map((r) => r.effort ?? 'none'))]
  const before = of(['start', 'ready'])
  const during = of(['main-turn-ended', 'workflow-main-ended'])
  const efforts = [...new Set(agents)]
  if (before.length === 0 || during.length === 0) return { before, during, agents: efforts, verdict: 'not measured' }
  if (efforts.every((e) => before.includes(e))) return { before, during, agents: efforts, verdict: 'not decided' }
  // Changed: an effort while they ran that no reading before the turn showed.
  return { before, during, agents: efforts, verdict: during.every((e) => before.includes(e)) ? 'unchanged' : 'changed' }
}

export interface AgentReading {
  /** The agent's type, or, with none on its events, the phase they fell in. */
  agent: string
  efforts: string[]
  events: number
  /** Its tool events (PreToolUse, PostToolUse), and the tools they name. */
  toolEvents: number
  tools: string[]
  /** How its tool events tell themselves from the main session's. */
  withAgentId: number
  otherTranscript: number
  otherSession: number
}

/** The hook events by who sent them: the main session's efforts, and per
 *  agent its efforts and its tool events. An event is an agent's when it
 *  carries an agent id, a transcript or session other than the main one, or
 *  names a tool only the agents call (`agentTools`: the capture's main turn
 *  never calls Read). */
export function agentReadings(rows: HookRow[], agentTools: string[]): { main: string[]; agents: AgentReading[]; toolEventsInAgents: number } {
  const isAgent = (r: HookRow) => r.agentId || r.transcript === 'other' || r.session === 'other' || (r.tool !== null && agentTools.includes(r.tool))
  const tool = (r: HookRow) => r.event === 'PreToolUse' || r.event === 'PostToolUse'
  const main = [...new Set(rows.filter((r) => !isAgent(r) && r.effort !== null).map((r) => r.effort!))]
  const by = new Map<string, AgentReading>()
  for (const r of rows.filter(isAgent)) {
    const key = r.agentType ?? `no type, in ${r.phase}`
    const a = by.get(key) ?? { agent: key, efforts: [], events: 0, toolEvents: 0, tools: [], withAgentId: 0, otherTranscript: 0, otherSession: 0 }
    if (r.effort !== null && !a.efforts.includes(r.effort)) a.efforts.push(r.effort)
    a.events += r.count
    if (tool(r)) {
      a.toolEvents += r.count
      if (r.tool && !a.tools.includes(r.tool)) a.tools.push(r.tool)
      if (r.agentId) a.withAgentId += r.count
      if (r.transcript === 'other') a.otherTranscript += r.count
      if (r.session === 'other') a.otherSession += r.count
    }
    by.set(key, a)
  }
  const agents = [...by.values()]
  return { main, agents, toolEventsInAgents: agents.reduce((n, a) => n + a.toolEvents, 0) }
}

/** How many times `stream` turns an underline on (SGR 4, 4:1 to 4:5, or 21):
 *  an underline the program asked for, unlike the one xterm draws on the
 *  cells of a marked link (OSC 8). */
export function sgrUnderlines(stream: string): number {
  let n = 0
  for (const m of stream.matchAll(/\u001b\[([0-9;:]*)m/g)) {
    const ps = m[1].split(';')
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i]
      // A colour of 256 (38;5;N) or of 24 bits (38;2;R;G;B): its numbers are no attributes.
      if (['38', '48', '58'].includes(p)) { i += ps[i + 1] === '5' ? 2 : ps[i + 1] === '2' ? 4 : 0; continue }
      if (p === '4' || p === '21' || /^4:[1-5]$/.test(p)) n += 1
    }
  }
  return n
}

export { ESC, BEL }
