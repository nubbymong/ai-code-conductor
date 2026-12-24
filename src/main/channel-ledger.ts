// src/main/channel-ledger.ts
import { readdir } from 'fs/promises'
import { join } from 'path'
import type { LedgerRecord } from '../shared/channel-types'
import { appendLine, channelsDir } from './channel-storage'
import { redactHookPayload } from './hooks/hook-payload-redactor'
import { isRealFolder, reapAttachments, removeFile } from './channel-attachments'
import { logInfo, logWarn } from './debug-logger'

let seq = 0
function newId(): string { return `${Date.now().toString(36)}-${(seq++).toString(36)}` }

export function ledgerFileForDate(d: Date = new Date()): string {
  return `${d.toISOString().slice(0, 10)}.jsonl`
}

type LedgerInput = Omit<LedgerRecord, 'id' | 'ts'> & { ts?: string }

// Appends a single redacted record. The summary is redacted; the full payload
// body is NEVER written here (Section 2.F). Returns the record id.
export function appendLedger(input: LedgerInput): string {
  const record: LedgerRecord = {
    id: newId(),
    ts: input.ts ?? new Date().toISOString(),
    source: input.source,
    target: input.target,
    transport: input.transport,
    kind: input.kind,
    summary: redactHookPayload(input.summary),
    firedBy: input.firedBy,
    attachmentPath: input.attachmentPath,
  }
  appendLine(ledgerFileForDate(new Date(record.ts)), JSON.stringify(record))
  cleanUpFor(new Date())
  return record.id
}

// ── The clean-up ────────────────────────────────────────────────────────────
// It runs when the first line of a new day is written (no timer), and never
// before the window has drawn. It deletes files of the user's installation, so
// it takes only files the app made: by their exact name form, in the app's own
// folder, never a link, older than the keeping, never today's.

const DAY_MS = 86_400_000
const LEDGER_RE = /^\d{4}-\d{2}-\d{2}\.jsonl$/

let drawn = false
/** The day of a line written before the window had drawn. */
let beforeDrawn: Date | null = null
/** The day the clean-up last ran for. */
let cleanedFor: string | null = null
let cleaning: Promise<void> = Promise.resolve()

function cleanUpFor(now: Date): void {
  const day = ledgerFileForDate(now)
  if (day === cleanedFor) return
  if (!drawn) { beforeDrawn = now; return }
  cleanedFor = day
  cleaning = rotateLedgers(now).then(
    ({ ledgers, attachments }) => {
      if (ledgers || attachments) logInfo(`[channels] removed ${ledgers} ledger files and ${attachments} attachments older than 30 days`)
    },
    (err) => logWarn(`[channels] the ledger clean-up failed: ${String(err)}`),
  )
}

/** The window has drawn: the clean-up may run from here on. */
export function startLedgerCleanup(): void {
  drawn = true
  const waiting = beforeDrawn
  beforeDrawn = null
  if (waiting) cleanUpFor(waiting)
}

/** The clean-up in flight, for a test. */
export function ledgerCleanupDone(): Promise<void> {
  return cleaning
}

/** The day a name states (UTC midnight), or null when it is not exactly a name the app writes. */
function ledgerDay(name: string): number | null {
  if (!LEDGER_RE.test(name)) return null
  const at = Date.parse(`${name.slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(at) && ledgerFileForDate(new Date(at)) === name ? at : null
}

// Deletes ledger files whose whole day is older than `retentionDays`, and the
// attachments of the same age (#487 audit): the ledger rotates, and what a
// record's `attachmentPath` points at rotates with it.
export async function rotateLedgers(now: Date = new Date(), retentionDays = 30): Promise<{ ledgers: number; attachments: number }> {
  const dir = channelsDir()
  if (!(await isRealFolder(dir))) return { ledgers: 0, attachments: 0 }
  const cutoff = now.getTime() - retentionDays * DAY_MS
  const today = ledgerFileForDate(now)
  let ledgers = 0
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // A link or a folder is not a file, whatever it is named.
    const day = entry.isFile() && entry.name !== today ? ledgerDay(entry.name) : null
    if (day === null || day + DAY_MS > cutoff) continue
    if (await removeFile(join(dir, entry.name))) ledgers++
  }
  return { ledgers, attachments: await reapAttachments(now, retentionDays) }
}
