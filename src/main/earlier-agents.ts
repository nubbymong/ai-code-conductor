// Earlier agents (2.1.3-beta.39): the agents a user saved with cloud agents
// before it was retired, read and shown, never started. Cloud agents is
// retired in 2.1.3 (replaced in a later version), and its saved list,
// CONFIG/cloud-agents.json, is kept byte for byte for it. This module is the one place the
// app reads it, so a past user can still see every agent they saved and copy its
// prompt and output.
//
// A plain read, and only that:
//  - through config-manager's readConfig, which opens the file, parses it and
//    answers null on any failure. Never readConfigChecked (its default moves a
//    file that does not parse aside to <name>.corrupt-<time>, which is a write),
//    never the persist latch, never the cloud agent manager (whose start-up
//    sweeps the agents a quit left running and writes the list back);
//  - nothing is written, moved, created or removed, so the file's bytes and its
//    time are as they were, for the later version;
//  - a list that is missing, is not a list or does not parse is an empty one.
//
// What it answers is what a reader needs and no more (EarlierAgentRow): no
// folder, no config or profile id, no account, no cost, no token figure. The
// saved output is read on request, for one agent.
import { readConfig } from './config-manager'
import type { EarlierAgentRow, EarlierAgentStatus } from '../shared/types'

/** The states an agent ended in. Every other saved state (running, pending,
 *  anything not known) reads as stopped: a quit ended it and nothing resumes it. */
const ENDED: ReadonlySet<string> = new Set<EarlierAgentStatus>(['completed', 'failed', 'cancelled'])

/** The saved records, as the file holds them: the objects of a list, else none. */
function savedRecords(): Array<Record<string, unknown>> {
  const saved = readConfig<unknown>('cloudAgents')
  if (!Array.isArray(saved)) return []
  return saved.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r))
}

const textOf = (v: unknown): string => (typeof v === 'string' ? v : '')
const timeOf = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** The saved agents, newest first, as rows. A record with no id is skipped. */
export function listEarlierAgents(): EarlierAgentRow[] {
  const rows: Array<{ row: EarlierAgentRow; index: number }> = []
  savedRecords().forEach((r, index) => {
    const id = textOf(r.id)
    if (!id) return
    const error = textOf(r.error)
    const row: EarlierAgentRow = {
      id,
      name: textOf(r.name),
      prompt: textOf(r.description),
      status: typeof r.status === 'string' && ENDED.has(r.status) ? (r.status as EarlierAgentStatus) : 'stopped',
      at: timeOf(r.updatedAt) ?? timeOf(r.createdAt) ?? 0,
      hasOutput: textOf(r.output).length > 0,
    }
    if (error) row.error = error
    rows.push({ row, index })
  })
  // Newest first; agents saved at the same time keep the later one first, as the
  // file lists them in the order they were made.
  rows.sort((a, b) => b.row.at - a.row.at || b.index - a.index)
  return rows.map((e) => e.row)
}

/** One saved agent's output, exactly as it was saved. An empty string for an id
 *  that is not text, an agent that is not saved, or one that saved no output. */
export function earlierAgentOutput(id: unknown): string {
  if (typeof id !== 'string' || !id) return ''
  const record = savedRecords().find((r) => r.id === id)
  return record ? textOf(record.output) : ''
}
