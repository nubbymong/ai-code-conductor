// How Chat reads a window of rows (LOGS40): your prompts and the replies stand as they
// are; everything between two messages (tool calls, background results, commands,
// interruptions, harness context) folds into ONE line that opens to the calls. A day, a
// resume, a rotation and a compaction are lines with their time. One that falls inside
// a run of calls sits inside its fold, so the fold stays one. The walk is the one Plain
// reads too (shared/logs-plain.ts), so both views have the same boundaries.
import { isQuietRow, isToolRow, walkRows, type LogRow, type WalkItem } from '../../../shared/logs-plain'

/** A boundary line: a day, or a divider between runs and files (from the shared walk). */
export type BoundaryItem = Extract<WalkItem, { type: 'day' | 'divider' }>
/** A row that lies in a fold: a tool call or a subagent's step, or a quiet kind. */
export interface FoldRow { type: 'row'; key: string; seq: number; row: LogRow }
export type FoldItem = FoldRow | BoundaryItem | CompactionBlock

export interface CompactionBlock { type: 'compaction'; key: string; seq: number; row: LogRow }
export interface MessageBlock { type: 'prompt' | 'reply'; key: string; seq: number; row: LogRow }
export interface FoldBlock {
  type: 'fold'
  key: string
  /** The first row's place, where the fold stands. */
  seq: number
  items: FoldItem[]
  /** The label: "7 tools", "1 background result · 9 tools" (the kinds the reader did not type first, then the tools). */
  label: string
  /** The tools by how often they ran: "Bash 3 · Agent 1" (a single call is its name alone). */
  detail: string
}
export type ChatBlock = BoundaryItem | CompactionBlock | MessageBlock | FoldBlock

const NOUNS: ReadonlyArray<readonly [string, string, string]> = [
  ['background', 'background result', 'background results'],
  ['command', 'command', 'commands'],
  ['interrupt', 'interruption', 'interruptions'],
  ['context', 'context line', 'context lines'],
  ['sidechain', 'subagent message', 'subagent messages'],
]

/** Most tool names the fold's detail lists; the rest are in the fold when it opens. */
const DETAIL_MAX = 8

/**
 * The words of a fold, from the rows in it. A fold cut by an edge of what is loaded holds at
 * least what is counted (older or newer calls may be in the part not loaded): its counts say so.
 */
function describeFold(items: readonly FoldItem[], cut: boolean): { label: string; detail: string } {
  const quiet: Record<string, number> = {}
  const tools = new Map<string, number>()
  let nTools = 0
  for (const it of items) {
    if (it.type !== 'row') continue
    if (isToolRow(it.row)) {
      nTools++
      const name = it.row.toolName ?? 'tool'
      tools.set(name, (tools.get(name) ?? 0) + 1)
    } else quiet[it.row.kind] = (quiet[it.row.kind] ?? 0) + 1
  }
  const more = cut ? '+' : ''
  const plural = (n: number) => cut || n !== 1
  const parts: string[] = []
  for (const [kind, one, many] of NOUNS) if (quiet[kind]) parts.push(`${quiet[kind]}${more} ${plural(quiet[kind]) ? many : one}`)
  if (nTools) parts.push(`${nTools}${more} ${plural(nTools) ? 'tools' : 'tool'}`)
  const ranked = [...tools].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const detail = nTools === 1 && !cut
    ? ranked[0][0]
    : ranked.slice(0, DETAIL_MAX).map(([n, c]) => `${n} ${c}${more}`).join(' \u00b7 ') + (ranked.length > DETAIL_MAX ? ' \u2026' : '')
  return { label: parts.join(' \u00b7 '), detail }
}

/** Which ends of the conversation the rows reach; a window that does not reach one cannot say what is beyond it. */
export interface WindowEdges {
  atStart?: boolean
  atEnd?: boolean
}

/** What the rows read as in Chat, in order. With no word on the edges the rows are taken as the whole conversation. */
export function buildChatBlocks(rows: readonly LogRow[], now: number = Date.now(), edges: WindowEdges = {}): ChatBlock[] {
  const atStart = edges.atStart ?? true
  const atEnd = edges.atEnd ?? true
  const out: ChatBlock[] = []
  let fold: FoldItem[] | null = null
  // The fold began with the first row of the window: whatever lies before it is not loaded.
  let foldStartsWindow = false
  let rowsSeen = 0
  // Boundaries seen while a fold is open: inside it if more calls follow, after it if a message does.
  let pending: Array<BoundaryItem | CompactionBlock> = []

  const closeFold = (last: boolean): void => {
    if (fold) {
      const first = fold.find((i): i is FoldRow => i.type === 'row')
      const cut = (foldStartsWindow && !atStart) || (last && !atEnd)
      if (first) out.push({ type: 'fold', key: `fold:${first.key}`, seq: first.seq, items: fold, ...describeFold(fold, cut) })
    }
    fold = null
    for (const p of pending) out.push(p)
    pending = []
  }

  for (const it of walkRows(rows, now, { atEnd })) {
    if (it.type === 'day' || it.type === 'divider') {
      if (fold) pending.push(it)
      else out.push(it)
      continue
    }
    const row = it.row
    rowsSeen++
    if (row.kind === 'compaction') {
      const c: CompactionBlock = { type: 'compaction', key: it.key, seq: it.seq, row }
      if (fold) pending.push(c)
      else out.push(c)
      continue
    }
    if (row.kind === 'message') {
      closeFold(false)
      out.push({ type: row.role === 'user' ? 'prompt' : 'reply', key: it.key, seq: it.seq, row })
      continue
    }
    if (isToolRow(row) || isQuietRow(row)) {
      if (!fold) {
        fold = []
        foldStartsWindow = rowsSeen === 1
      }
      for (const p of pending) fold.push(p)
      pending = []
      fold.push({ type: 'row', key: it.key, seq: it.seq, row })
    }
  }
  closeFold(true)
  return out
}
