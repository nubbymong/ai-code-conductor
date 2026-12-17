// How Chat reads a window of rows (LOGS40): your prompts and the replies stand as they
// are; everything between two messages (tool calls, background results, commands,
// interruptions, harness context) folds into ONE line that opens to the calls. A day, a
// resume, a rotation and a compaction are lines with their time. One that falls inside
// a run of calls sits inside its fold, so the fold stays one. The walk is the one Plain
// reads too (shared/logs-plain.ts), so both views have the same boundaries.
import { isQuietKind, isToolKind, walkRows, type LogRow, type WalkItem } from '../../../shared/logs-plain'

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
]

/** Most tool names the fold's detail lists; the rest are in the fold when it opens. */
const DETAIL_MAX = 8

/** The words of a fold, from the rows in it. */
function describeFold(items: readonly FoldItem[]): { label: string; detail: string } {
  const quiet: Record<string, number> = {}
  const tools = new Map<string, number>()
  let nTools = 0
  for (const it of items) {
    if (it.type !== 'row') continue
    if (isToolKind(it.row.kind)) {
      nTools++
      const name = it.row.toolName ?? 'tool'
      tools.set(name, (tools.get(name) ?? 0) + 1)
    } else quiet[it.row.kind] = (quiet[it.row.kind] ?? 0) + 1
  }
  const parts: string[] = []
  for (const [kind, one, many] of NOUNS) if (quiet[kind]) parts.push(`${quiet[kind]} ${quiet[kind] === 1 ? one : many}`)
  if (nTools) parts.push(`${nTools} ${nTools === 1 ? 'tool' : 'tools'}`)
  const ranked = [...tools].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const detail = nTools === 1
    ? ranked[0][0]
    : ranked.slice(0, DETAIL_MAX).map(([n, c]) => `${n} ${c}`).join(' \u00b7 ') + (ranked.length > DETAIL_MAX ? ' \u2026' : '')
  return { label: parts.join(' \u00b7 '), detail }
}

/** What the rows read as in Chat, in order. */
export function buildChatBlocks(rows: readonly LogRow[], now: number = Date.now()): ChatBlock[] {
  const out: ChatBlock[] = []
  let fold: FoldItem[] | null = null
  // Boundaries seen while a fold is open: inside it if more calls follow, after it if a message does.
  let pending: Array<BoundaryItem | CompactionBlock> = []

  const closeFold = (): void => {
    if (fold) {
      const first = fold.find((i): i is FoldRow => i.type === 'row')
      if (first) out.push({ type: 'fold', key: `fold:${first.key}`, seq: first.seq, items: fold, ...describeFold(fold) })
    }
    fold = null
    for (const p of pending) out.push(p)
    pending = []
  }

  for (const it of walkRows(rows, now)) {
    if (it.type === 'day' || it.type === 'divider') {
      if (fold) pending.push(it)
      else out.push(it)
      continue
    }
    const row = it.row
    if (row.kind === 'compaction') {
      const c: CompactionBlock = { type: 'compaction', key: it.key, seq: it.seq, row }
      if (fold) pending.push(c)
      else out.push(c)
      continue
    }
    if (row.kind === 'message') {
      closeFold()
      out.push({ type: row.role === 'user' ? 'prompt' : 'reply', key: it.key, seq: it.seq, row })
      continue
    }
    if (isToolKind(row.kind) || isQuietKind(row.kind)) {
      if (!fold) fold = []
      for (const p of pending) fold.push(p)
      pending = []
      fold.push({ type: 'row', key: it.key, seq: it.seq, row })
    }
  }
  closeFold()
  return out
}
