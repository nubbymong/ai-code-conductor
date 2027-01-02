// Claude Code's figures group (../parts/figures.ts): its transcripts, one JSON record to a line, under the user's
// `.claude/projects`. Every line says its session; no file says an account, so the app says which one a session runs
// under. A subagent's transcript is in its session's `subagents` folder.
import type { FiguresPart } from '../parts/figures'
import type { TkEvent } from '../../tokenomics/tk-types'
import { toPriceModel } from '../../tokenomics/tk-parse'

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

export const CLAUDE_FIGURES = Object.freeze<FiguresPart>({
  id: 'claude',
  home: ['.claude', 'projects'],
  files: { startsWith: '', endsWith: '.jsonl' },
  owner: 'session',
  subagents: 'subagents',
  reader: { by: 'line', folderOf: extractCwdFromLine, turnOf: parseClaudeUsageLine },
  copyFormat: 'claude-jsonl',
})
