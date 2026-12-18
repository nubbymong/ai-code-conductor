/**
 * logs-plain.ts: how a conversation's rows read as lines (LOGS40, the open conversation).
 *
 * Two views draw the same rows. Chat folds what lies between two messages; Plain draws one
 * line a row. Both read the rows through the ONE walk below, so they share their boundaries:
 * a day line before the first row and wherever the day changes, and a line for each resume,
 * rotation and compaction, with its time. Plain's lines are built here too, as data: the
 * view draws them as text nodes, never as Markdown (a prompt and a reply are shown whole, as
 * typed), and "Copy text" reads the same lines (plainText).
 *
 * Pure: no Node module, no Electron, no DOM. Times are local time, as the reader sees them.
 */

/** A stored row, as the page reads it (the shape of a stitched message). */
export interface LogRow {
  runId: number
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName: string | null
  toolMeta: string | null
  /** The run's provider: names the assistant of a reply. */
  provider?: string
}

/** The rows the reader did not type, each one quiet line: its kind's word. */
export const QUIET_WORDS: Readonly<Record<string, string>> = {
  command: 'Command',
  background: 'Background',
  interrupt: 'Interrupted',
  compaction: 'Compacted',
  context: 'Context',
  /** A subagent's words (a step of its that is not a tool call). */
  sidechain: 'Subagent',
}

/** The part of a row that says whether it is a tool call. */
type ToolFields = { kind: string; toolName: string | null }

/** Is this row a tool call: the call itself, or a step of a subagent that is one? A subagent's words are not a tool. */
export const isToolRow = (row: ToolFields): boolean => row.kind === 'tool_call' || (row.kind === 'sidechain' && !!row.toolName)

/** A quiet kind that is not a boundary: it folds between messages in Chat and is a quiet line in Plain. */
export const isQuietRow = (row: ToolFields): boolean =>
  row.kind === 'command' || row.kind === 'background' || row.kind === 'interrupt' || row.kind === 'context' || (row.kind === 'sidechain' && !row.toolName)

/** The row's address, as the page keys it. */
export const rowKey = (m: { runId: number; idx: number }): string => `${m.runId}:${m.idx}`

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const pad2 = (n: number): string => String(n).padStart(2, '0')

/** Hours and minutes, local time. */
export function clockTime(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** A day's key (YYYY-MM-DD, local time). */
export function dayKey(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/** "Sun 13 Dec", with the year ("Sat 13 Dec 2025") when it is not the year of `now`, or always (`yearAlways`: a file read years later). */
export function dayLabel(ts: number, now: number = Date.now(), yearAlways = false): string {
  const d = new Date(ts)
  const year = !yearAlways && d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`
}

/** The words of a tool input are cut here (the line is cut to the width by the page as well). */
const TOOL_LINE_MAX = 240
/** The keys a tool's input is read by, in order: what the call did, then what it was about. */
const TOOL_INPUT_KEYS = ['command', 'file_path', 'pattern', 'query', 'url', 'description', 'prompt'] as const

/** The first line of a tool call's input: the app keeps a few keys of it as JSON (toolMeta). Nothing when it has none. */
export function toolInputLine(_toolName: string | null, toolMeta: string | null): string {
  if (!toolMeta) return ''
  let source = toolMeta
  try {
    const parsed: unknown = JSON.parse(toolMeta)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      source = ''
      for (const k of TOOL_INPUT_KEYS) {
        const v = (parsed as Record<string, unknown>)[k]
        if (typeof v === 'string' && v.trim() !== '') { source = v; break }
      }
    } else if (typeof parsed === 'string') {
      source = parsed
    }
  } catch { /* not JSON: its own first line */ }
  const first = source.split('\n')[0].trim()
  return first.length > TOOL_LINE_MAX ? `${first.slice(0, TOOL_LINE_MAX)}\u2026` : first
}

/** What a boundary line is. */
export type BoundaryKind = 'day' | 'resume' | 'continued' | 'note' | 'compaction'

/** What the walk gives: a day line, a divider between runs and files, or a row. */
export type WalkItem =
  | { type: 'day'; key: string; label: string; ts: number }
  | { type: 'divider'; key: string; boundary: 'resume' | 'continued' | 'note'; label: string; time: string; ts: number; row: LogRow }
  | { type: 'row'; key: string; seq: number; row: LogRow }

/** The words of a divider: the ones it carries when it has them (a stretch not indexed), else "Resumed" for a new run and "Continued" for a new file. */
function dividerOf(row: LogRow, seq: number): WalkItem {
  const own = row.content.trim()
  const boundary = own !== '' ? 'note' : row.kind === 'relaunch' ? 'resume' : 'continued'
  const label = own !== '' ? own : row.kind === 'relaunch' ? 'Resumed' : 'Continued'
  return { type: 'divider', key: `${rowKey(row)}#${seq}`, boundary, label, time: clockTime(row.ts), ts: row.ts, row }
}

/** A row of a kind the page draws (the others are left out, as the page query leaves them out). */
const isDrawn = (row: LogRow): boolean =>
  row.kind === 'message' || row.kind === 'clear' || row.kind === 'relaunch' || row.kind === 'compaction' || row.kind === 'sidechain' || isToolRow(row) || isQuietRow(row)

export interface WalkOptions {
  /** The window holds the last row of the conversation: a rotation that ends it has nothing after it, so it says nothing. */
  atEnd?: boolean
  /** The day (as dayKey gives it) the rows before these ended on: a part of a long conversation that goes on from it has no day line of its own for it. */
  afterDay?: string | null
  /** Every day line names its year (an export is read years later); the page leaves it out for this year. */
  yearAlways?: boolean
}

/**
 * The rows, in order, with the day lines put in and the dividers made into items. A day line
 * comes before the first item of a new day, a divider's own day counted (a tab reopened late
 * one night whose first message is the next morning reads both days). `seq` is the row's place
 * among the rows given (so a view can keep its place when it is drawn the other way). A rotation
 * (Continued) that is the last thing in a window that holds the end of the conversation is left
 * out: it is said for a line that is followed by more.
 */
export function walkRows(rows: readonly LogRow[], now: number = Date.now(), opts: WalkOptions = {}): WalkItem[] {
  const out: WalkItem[] = []
  let day: string | null = opts.afterDay ?? null
  let pending: Array<{ item: Extract<WalkItem, { type: 'divider' }>; seq: number }> = []
  const dayLine = (ts: number, seq: number): void => {
    const k = dayKey(ts)
    if (k === day) return
    day = k
    // the row's place in the key: rows that step back across midnight read the same day twice, and no two items may share a key
    out.push({ type: 'day', key: `day:${k}#${seq}`, label: dayLabel(ts, now, opts.yearAlways === true), ts })
  }
  const flush = (): void => {
    for (const d of pending) {
      dayLine(d.item.ts, d.seq)
      out.push(d.item)
    }
    pending = []
  }
  rows.forEach((row, seq) => {
    if (!isDrawn(row)) return
    if (row.kind === 'clear' || row.kind === 'relaunch') {
      pending.push({ item: dividerOf(row, seq) as Extract<WalkItem, { type: 'divider' }>, seq })
      return
    }
    flush()
    dayLine(row.ts, seq)
    out.push({ type: 'row', key: rowKey(row), seq, row })
  })
  if (opts.atEnd) pending = pending.filter((d) => d.item.boundary !== 'continued')
  flush()
  return out
}

/** One line of Plain. */
export interface PlainLine {
  /** The row's key (or the day's, or the divider's): the page finds a line by it. */
  key: string
  type: 'prompt' | 'reply' | 'tool' | 'quiet' | 'boundary'
  /** Hours and minutes; empty on a day line. */
  time: string
  /** Who said it: "You", or the harness's name. Empty for a tool, a quiet line and a boundary. */
  who: string
  /** The words as written (a prompt, a reply), the first line of the input (a tool), the whole line (a boundary). */
  text: string
  /** The tool's name, or the quiet line's kind word. */
  label?: string
  boundary?: BoundaryKind
  /** The match the reader picked. */
  marked: boolean
  /** The time of the row (or of the day) the line is made from, in ms. */
  ts: number
  /** The row's place among the rows given, so a view drawn the other way keeps its place; none on a day line. */
  seq?: number
  /** The run's provider, on a reply. */
  provider?: string
}

export interface PlainOptions {
  /** The harness's name for a provider id (the app's registry); the shared code names none. */
  harnessName: (provider: string | undefined) => string
  /** The match the reader picked, if it is in these rows. */
  picked?: { runId: number; idx: number } | null
  now?: number
  /** The rows end with the end of the conversation (see walkRows). */
  atEnd?: boolean
  /** The day the rows before these ended on (see walkRows). */
  afterDay?: string | null
  /** Every day line names its year (see walkRows). */
  yearAlways?: boolean
}

/** The lines of Plain for these rows: one a prompt or a reply, one a tool call, one a quiet kind, one a boundary. */
export function buildPlainLines(rows: readonly LogRow[], opts: PlainOptions): PlainLine[] {
  const picked = opts.picked ? rowKey(opts.picked) : null
  const out: PlainLine[] = []
  for (const it of walkRows(rows, opts.now, { atEnd: opts.atEnd, afterDay: opts.afterDay, yearAlways: opts.yearAlways })) {
    if (it.type === 'day') {
      out.push({ key: it.key, type: 'boundary', time: '', who: '', text: it.label, boundary: 'day', marked: false, ts: it.ts })
      continue
    }
    if (it.type === 'divider') {
      out.push({ key: it.key, type: 'boundary', time: it.time, who: '', text: `${it.label} ${it.time}`, boundary: it.boundary, marked: false, ts: it.ts })
      continue
    }
    const m = it.row
    const marked = it.key === picked
    const time = clockTime(m.ts)
    if (m.kind === 'compaction') {
      out.push({ key: it.key, type: 'boundary', time, who: '', text: `${QUIET_WORDS.compaction} ${time}`, boundary: 'compaction', marked, ts: m.ts, seq: it.seq })
    } else if (isToolRow(m)) {
      out.push({ key: it.key, type: 'tool', time, who: '', text: toolInputLine(m.toolName, m.toolMeta), label: m.toolName ?? 'tool', marked, ts: m.ts, seq: it.seq })
    } else if (m.kind === 'message') {
      const you = m.role === 'user'
      out.push({ key: it.key, type: you ? 'prompt' : 'reply', time, who: you ? 'You' : opts.harnessName(m.provider), text: m.content, marked, ts: m.ts, seq: it.seq, provider: m.provider })
    } else {
      out.push({ key: it.key, type: 'quiet', time, who: '', text: '', label: QUIET_WORDS[m.kind], marked, ts: m.ts, seq: it.seq })
    }
  }
  return out
}

/**
 * One line of Plain as text, as Copy text writes it: the time, then who said it (or the tool, or the kind),
 * then the words, two spaces apart. A boundary is its own words. A message keeps its line breaks, each
 * line after the first indented by two spaces.
 */
export function plainLineText(line: PlainLine): string {
  if (line.type === 'boundary') return line.text
  const words = line.text.replace(/\r\n?/g, '\n').split('\n').join('\n  ')
  const name = line.type === 'prompt' || line.type === 'reply' ? line.who : (line.label ?? '')
  return `${line.time}  ${name}${words === '' ? '' : `  ${words}`}`
}

/** The lines of Plain as text, one after the other: what Copy text puts on the clipboard. */
export function plainText(lines: readonly PlainLine[]): string {
  return lines.map(plainLineText).join('\n')
}
