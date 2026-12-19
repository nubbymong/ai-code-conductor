/**
 * Native test for src/main/logging/transcripts-db.ts — must run under
 * Electron-as-Node (npm run test:unit:native) because better-sqlite3 is built
 * for Electron's ABI.
 *
 * A fresh tmp dir per test (mkdtempSync) — NEVER touches real paths.
 */
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import { normaliseClaudeFolder } from '../../../src/main/logging/claude-folder-key'
import type { TranscriptsDb } from '../../../src/main/logging/transcripts-db'

type Msg = {
  idx: number
  ts: number
  role: string
  kind: string
  content: string
  toolName?: string
  toolMeta?: string
  raw?: string
}

describe('transcripts-db', () => {
  let dir: string
  let dbPath: string
  let db: TranscriptsDb

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'transcripts-db-'))
    dbPath = join(dir, 'transcripts.db')
    db = openTranscriptsDb(dbPath)
  })

  afterEach(() => {
    try {
      db.close()
    } catch {
      // already closed by the test
    }
    rmSync(dir, { recursive: true, force: true })
  })

  // Direct-inspection helper for columns the public API intentionally does not
  // expose (raw, meta, run status). Opens a second connection on the same file.
  const inspect = <T>(fn: (raw: InstanceType<typeof Database>) => T): T => {
    const raw = new Database(dbPath)
    try {
      return fn(raw)
    } finally {
      raw.close()
    }
  }

  const runMeta = (over: Partial<Parameters<TranscriptsDb['insertRun']>[0]> = {}) => ({
    sessionId: 's1',
    configLabel: 'APP_DEV',
    provider: 'claude',
    startedAt: 100,
    ...over,
  })

  const msg = (idx: number, over: Partial<Msg> = {}): Msg => ({
    idx,
    ts: 1000 + idx,
    role: 'user',
    kind: 'message',
    content: `msg ${idx}`,
    ...over,
  })

  // The conversation model of what the tests stored: bind a file to a run first (a run with no file has no conversation).
  const buildModel = (): void => {
    const deps = { classify: () => 'message', fileKey: (p: string) => p.split('/').pop() ?? p }
    for (let i = 0; i < 20 && db.buildStep(5, deps).state !== 'done'; i++) { /* step */ }
  }

  // -------------------------------------------------------------------------
  // 1. schema + reopen
  // -------------------------------------------------------------------------

  it('open creates schema v1; reopening the same file is idempotent and keeps data', () => {
    const runId = db.insertRun(runMeta())
    expect(typeof runId).toBe('number')
    db.close()

    const { metaValue, tables, autoVacuum } = (() => {
      const raw = new Database(dbPath)
      try {
        const m = raw.prepare(`SELECT value FROM meta WHERE key = 'schemaVersion'`).get() as
          | { value: string }
          | undefined
        const t = (
          raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]
        ).map((r) => r.name)
        return { metaValue: m?.value, tables: t, autoVacuum: raw.pragma('auto_vacuum', { simple: true }) }
      } finally {
        raw.close()
      }
    })()
    expect(metaValue).toBe('1')
    expect(tables).toEqual(expect.arrayContaining(['runs', 'transcripts', 'messages', 'meta', 'conversations', 'conversation_files', 'conversation_spans']))
    expect(tables).not.toContain('rail_buckets')
    // LOG1: a file made by this build gives space back (INCREMENTAL = 2) from the start.
    expect(autoVacuum).toBe(2)

    // Reopen — CREATE IF NOT EXISTS / INSERT OR IGNORE guards make this a no-op
    db = openTranscriptsDb(dbPath)
    const stats = db.ingestStats('s1')
    expect(stats).not.toBeNull()
    expect(stats!.messageCount).toBe(0)
    expect(stats!.transcripts).toEqual([])
  })

  // -------------------------------------------------------------------------
  // 2. insertRun is per-spawn
  // -------------------------------------------------------------------------

  it('insertRun twice with the same sessionId creates two distinct runs', () => {
    const r1 = db.insertRun(runMeta({ startedAt: 100 }))
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))
    expect(r1).not.toBe(r2)

    const count = inspect(
      (raw) => (raw.prepare(`SELECT COUNT(*) AS c FROM runs WHERE sessionId = 's1'`).get() as { c: number }).c,
    )
    expect(count).toBe(2)
  })

  // -------------------------------------------------------------------------
  // 3. closeRun / setRunAccount target the latest OPEN run
  // -------------------------------------------------------------------------

  it('closeRun closes only the latest open run; setRunAccount targets the latest open run', () => {
    const r1 = db.insertRun(runMeta({ startedAt: 100 }))
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))

    db.closeRun('s1', 999, 'exited')
    let rows = inspect((raw) =>
      raw.prepare(`SELECT runId, status, endedAt, accountEmail FROM runs ORDER BY runId`).all(),
    ) as { runId: number; status: string; endedAt: number | null; accountEmail: string | null }[]
    expect(rows.find((r) => r.runId === r2)).toMatchObject({ status: 'exited', endedAt: 999 })
    expect(rows.find((r) => r.runId === r1)).toMatchObject({ status: 'running', endedAt: null })

    // r1 is now the latest open run — setRunAccount must hit it, not r2
    db.setRunAccount('s1', 'second@example.com')
    rows = inspect((raw) =>
      raw.prepare(`SELECT runId, status, endedAt, accountEmail FROM runs ORDER BY runId`).all(),
    ) as { runId: number; status: string; endedAt: number | null; accountEmail: string | null }[]
    expect(rows.find((r) => r.runId === r1)!.accountEmail).toBe('second@example.com')
    expect(rows.find((r) => r.runId === r2)!.accountEmail).toBeNull()

    // Close r1, then a third closeRun is a no-op (no open run left)
    db.closeRun('s1', 1000, 'crashed')
    expect(() => db.closeRun('s1', 1001, 'exited')).not.toThrow()
    rows = inspect((raw) =>
      raw.prepare(`SELECT runId, status, endedAt, accountEmail FROM runs ORDER BY runId`).all(),
    ) as { runId: number; status: string; endedAt: number | null; accountEmail: string | null }[]
    expect(rows.find((r) => r.runId === r1)).toMatchObject({ status: 'crashed', endedAt: 1000 })
    expect(rows.find((r) => r.runId === r2)).toMatchObject({ status: 'exited', endedAt: 999 })
  })

  it('renameRun updates configLabel on the latest open run (session rename -> logs durability)', () => {
    const r1 = db.insertRun(runMeta({ startedAt: 100 }))
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))

    // Latest open run is r2 — rename must hit it, not r1.
    db.renameRun('s1', 'IM-8315 keychain fix')
    let rows = inspect((raw) =>
      raw.prepare(`SELECT runId, configLabel FROM runs ORDER BY runId`).all(),
    ) as { runId: number; configLabel: string }[]
    expect(rows.find((r) => r.runId === r2)!.configLabel).toBe('IM-8315 keychain fix')
    expect(rows.find((r) => r.runId === r1)!.configLabel).toBe('APP_DEV')

    // No open run left -> no-op, no throw.
    db.closeRun('s1', 300, 'exited')
    db.closeRun('s1', 301, 'exited')
    expect(() => db.renameRun('s1', 'ignored')).not.toThrow()
    rows = inspect((raw) =>
      raw.prepare(`SELECT runId, configLabel FROM runs ORDER BY runId`).all(),
    ) as { runId: number; configLabel: string }[]
    expect(rows.find((r) => r.runId === r2)!.configLabel).toBe('IM-8315 keychain fix')
  })

  it('getOpenRunId returns the latest open run (null when none); closeAllOpenRuns closes every open run', () => {
    const r1 = db.insertRun(runMeta({ startedAt: 100 }))
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))
    // Latest open run for s1 is r2.
    expect(db.getOpenRunId('s1')).toBe(r2)
    expect(db.getOpenRunId('nobody')).toBeNull()

    // closeAllOpenRuns finalizes both and returns their ids.
    const closed = db.closeAllOpenRuns(777, 'exited').sort((a, b) => a - b)
    expect(closed).toEqual([r1, r2].sort((a, b) => a - b))
    const rows = inspect((raw) =>
      raw.prepare(`SELECT runId, status, endedAt FROM runs ORDER BY runId`).all(),
    ) as { runId: number; status: string; endedAt: number }[]
    expect(rows.every((r) => r.status === 'exited' && r.endedAt === 777)).toBe(true)

    // No open runs left → getOpenRunId null, closeAllOpenRuns a no-op (empty).
    expect(db.getOpenRunId('s1')).toBeNull()
    expect(db.closeAllOpenRuns(888, 'exited')).toEqual([])
  })

  // -------------------------------------------------------------------------
  // 4. bindTranscript upsert + ord assignment
  // -------------------------------------------------------------------------

  it('bindTranscript upserts by (runId, path): re-bind keeps id+ord, new path gets ord+1', () => {
    const r1 = db.insertRun(runMeta())

    const a = db.bindTranscript(r1, 'C:/transcripts/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    expect(a.isNew).toBe(true)
    expect(a.ord).toBe(0)

    const a2 = db.bindTranscript(r1, 'C:/transcripts/a.jsonl', {
      confidence: 'heuristic',
      sourceVersion: '2.1.0',
      parserVersion: 2,
    })
    expect(a2.isNew).toBe(false)
    expect(a2.transcriptId).toBe(a.transcriptId)
    expect(a2.ord).toBe(0)

    const b = db.bindTranscript(r1, 'C:/transcripts/b.jsonl', { confidence: 'exact', parserVersion: 1 })
    expect(b.isNew).toBe(true)
    expect(b.ord).toBe(1)
    expect(b.transcriptId).not.toBe(a.transcriptId)

    // ord is per-run: a different run starts back at 0
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))
    const c = db.bindTranscript(r2, 'C:/transcripts/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    expect(c.isNew).toBe(true)
    expect(c.ord).toBe(0)
  })

  it('setTranscriptStatus / advanceCursor / listResumableTranscripts round-trip', () => {
    const r1 = db.insertRun(runMeta())
    const a = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 3 })
    const b = db.bindTranscript(r1, 'C:/t/b.jsonl', { confidence: 'heuristic', parserVersion: 3 })

    expect(db.listResumableTranscripts()).toEqual([])

    db.setTranscriptStatus(a.transcriptId, 'tailing')
    db.advanceCursor(a.transcriptId, 4096)
    db.setTranscriptStatus(b.transcriptId, 'failed')

    expect(db.listResumableTranscripts()).toEqual([
      { transcriptId: a.transcriptId, runId: r1, path: 'C:/t/a.jsonl', ingestCursor: 4096, parserVersion: 3, sourceFormat: 'claude-jsonl', sourceIdentity: null, readDigest: null },
    ])

    db.setTranscriptStatus(a.transcriptId, 'complete')
    expect(db.listResumableTranscripts()).toEqual([])
  })

  // -------------------------------------------------------------------------
  // 5. appendMessages + nextIdx + UNIQUE(runId, idx)
  // -------------------------------------------------------------------------

  it('appendMessages + nextIdx; duplicate idx throws and rolls back the whole batch', () => {
    const r1 = db.insertRun(runMeta())
    expect(db.nextIdx(r1)).toBe(0)

    db.appendMessages(r1, [msg(0), msg(1)])
    expect(db.nextIdx(r1)).toBe(2)

    // duplicate idx in a fresh batch → throws
    expect(() => db.appendMessages(r1, [msg(1)])).toThrow()

    // single transaction: a batch where the SECOND row collides rolls back the first too
    expect(() => db.appendMessages(r1, [msg(2), msg(0)])).toThrow()
    expect(db.nextIdx(r1)).toBe(2)

    // empty batch is a no-op
    expect(() => db.appendMessages(r1, [])).not.toThrow()

    // nextIdx is per-run
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))
    expect(db.nextIdx(r2)).toBe(0)
  })

  it('appendMessages throws FOREIGN KEY constraint when the run has been deleted by clear all', () => {
    const r1 = db.insertRun(runMeta({ configId: 'cfgFK', startedAt: 100 }))
    db.appendMessages(r1, [msg(0)])
    db.closeRun('s1', 150, 'exited')
    db.clearAll()
    // The run no longer exists — FOREIGN KEY constraint must fire
    expect(() => db.appendMessages(r1, [msg(1)])).toThrow()
  })

  // -------------------------------------------------------------------------
  // 8. searchMessages (FTS)
  // -------------------------------------------------------------------------

  it('searchMessages finds content via FTS and returns (runId, idx) + snippet + the conversation it is placed in', () => {
    const r1 = db.insertRun(runMeta({ configId: 'cfg1', startedAt: 100 }))
    db.bindTranscript(r1, 'C:/t/one.jsonl', { confidence: 'exact', parserVersion: 3 })
    db.appendMessages(r1, [msg(0, { content: 'deploy AND release uniqueneedle done' })])
    const r2 = db.insertRun(runMeta({ sessionId: 's2', configId: 'cfg1', startedAt: 200 }))
    db.bindTranscript(r2, 'C:/t/two.jsonl', { confidence: 'exact', parserVersion: 3 })
    db.appendMessages(
      r2,
      Array.from({ length: 5 }, (_, i) => msg(i, { content: `sharedterm ${i}` })),
    )
    buildModel()

    const hits = db.searchMessages('uniqueneedle')
    expect(hits.length).toBe(1)
    expect(hits[0]).toMatchObject({ runId: r1, idx: 0, conversationId: db.conversationForSession('s1')?.conversationId, role: 'user' })
    expect(hits[0].snippet).toContain('uniqueneedle')

    // bare FTS operator word matches literally (token double-quoting)
    expect(db.searchMessages('AND').length).toBe(1)

    // limit respected
    expect(db.searchMessages('sharedterm', 3).length).toBe(3)
  })

  it('searchMessages never throws on operator/syntax-heavy queries', () => {
    const r1 = db.insertRun(runMeta())
    db.appendMessages(r1, [msg(0, { content: 'plain text' })])

    expect(() => db.searchMessages('AND OR NOT (')).not.toThrow()
    expect(() => db.searchMessages('foo(bar')).not.toThrow()
    expect(() => db.searchMessages('"unbalanced')).not.toThrow()
    expect(() => db.searchMessages('  ')).not.toThrow()
  })

  // -------------------------------------------------------------------------
  // 10. clearAll preserves running runs
  // -------------------------------------------------------------------------

  it('clearAll preserves running runs and their messages/transcripts', () => {
    const live = db.insertRun(runMeta({ sessionId: 'live', configId: 'cfgL', startedAt: 100 })) // stays running
    db.appendMessages(live, [msg(0), msg(1)])
    db.bindTranscript(live, 'C:/t/live.jsonl', { confidence: 'exact', parserVersion: 1 })

    const done = db.insertRun(runMeta({ sessionId: 'done', configId: 'cfgD', startedAt: 50 }))
    db.appendMessages(done, [msg(0)])
    db.closeRun('done', 60, 'exited')

    const res = db.clearAll()
    expect(res).toEqual({ deletedRuns: 1, deletedMessages: 1 })

    // live run intact: messages + transcript survive
    const stats = db.ingestStats('live')
    expect(stats!.messageCount).toBe(2)
    expect(stats!.transcripts).toEqual([{ path: 'C:/t/live.jsonl', status: 'pending', ord: 0 }])

    // ended run gone
    expect(db.ingestStats('done')).toBeNull()
  })

  // -------------------------------------------------------------------------
  // 11. raw column
  // -------------------------------------------------------------------------

  it('raw is never written (LOG1): a stored row reads NULL, even when a caller passes one', () => {
    const r1 = db.insertRun(runMeta())
    db.appendMessages(r1, [
      msg(0, { content: 'normal row' }),
      msg(1, { content: 'second row', raw: '{"unparsed":true}' }),
    ])

    const rows = inspect((raw) =>
      raw.prepare(`SELECT idx, kind, raw FROM messages WHERE runId = ? ORDER BY idx`).all(r1),
    ) as { idx: number; kind: string; raw: string | null }[]
    expect(rows.map((r) => r.raw)).toEqual([null, null])
  })

  // -------------------------------------------------------------------------
  // ingestStats
  // -------------------------------------------------------------------------

  it('ingestStats targets the latest open run, falls back to the latest run, null when none', () => {
    expect(db.ingestStats('nope')).toBeNull()

    const r1 = db.insertRun(runMeta({ startedAt: 100 }))
    db.bindTranscript(r1, 'C:/t/r1.jsonl', { confidence: 'exact', parserVersion: 1 })
    db.appendMessages(r1, [msg(0)])
    db.closeRun('s1', 150, 'exited')

    // no open run → falls back to the latest run (r1)
    let stats = db.ingestStats('s1')
    expect(stats!.messageCount).toBe(1)
    expect(stats!.transcripts).toEqual([{ path: 'C:/t/r1.jsonl', status: 'pending', ord: 0 }])

    // a new OPEN run takes precedence even with fewer messages
    const r2 = db.insertRun(runMeta({ startedAt: 200 }))
    db.bindTranscript(r2, 'C:/t/r2.jsonl', { confidence: 'heuristic', parserVersion: 1 })
    stats = db.ingestStats('s1')
    expect(stats!.messageCount).toBe(0)
    expect(stats!.transcripts).toEqual([{ path: 'C:/t/r2.jsonl', status: 'pending', ord: 0 }])
  })

  // -------------------------------------------------------------------------
  // checkpoint
  // -------------------------------------------------------------------------

  it('checkpoint() runs without throwing and the db remains usable', () => {
    const r1 = db.insertRun(runMeta())
    db.appendMessages(r1, [msg(0)])
    db.closeRun('s1', 150, 'exited')
    db.clearAll()
    expect(() => db.checkpoint()).not.toThrow()
    // db is still functional after checkpoint
    expect(() => db.insertRun(runMeta())).not.toThrow()
  })

  // -------------------------------------------------------------------------
  // appendBatch — rows + cursor in ONE transaction (tail-loop atomicity)
  // -------------------------------------------------------------------------

  it('appendBatch commits messages AND the cursor together', () => {
    const r1 = db.insertRun(runMeta())
    const t = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 1 })

    db.appendBatch(r1, t.transcriptId, [msg(0), msg(1)], 120)

    expect(db.nextIdx(r1)).toBe(2)
    const cur = inspect((raw) =>
      raw.prepare('SELECT ingestCursor FROM transcripts WHERE id = ?').get(t.transcriptId),
    ) as { ingestCursor: number }
    expect(cur.ingestCursor).toBe(120)
  })

  it('appendBatch with an empty batch still advances the cursor (meta-only lines)', () => {
    const r1 = db.insertRun(runMeta())
    const t = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    db.appendBatch(r1, t.transcriptId, [], 64)
    expect(db.nextIdx(r1)).toBe(0)
    const cur = inspect((raw) =>
      raw.prepare('SELECT ingestCursor FROM transcripts WHERE id = ?').get(t.transcriptId),
    ) as { ingestCursor: number }
    expect(cur.ingestCursor).toBe(64)
  })

  it('a failing appendBatch rolls back BOTH messages and cursor (crash-window duplication impossible)', () => {
    const r1 = db.insertRun(runMeta())
    const t = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    db.appendBatch(r1, t.transcriptId, [msg(0), msg(1)], 100)

    // Second batch collides on idx 1 — the WHOLE transaction must roll back:
    // neither msg(2) nor the cursor advance to 200 may survive.
    expect(() => db.appendBatch(r1, t.transcriptId, [msg(1), msg(2)], 200)).toThrow(/UNIQUE/)

    expect(db.nextIdx(r1)).toBe(2) // msg(2) was rolled back
    const cur = inspect((raw) =>
      raw.prepare('SELECT ingestCursor FROM transcripts WHERE id = ?').get(t.transcriptId),
    ) as { ingestCursor: number }
    expect(cur.ingestCursor).toBe(100) // cursor still matches what is stored
  })

  // -------------------------------------------------------------------------
  // closeDanglingRuns / getRunScope / lastMessageTs / bind cursor
  // -------------------------------------------------------------------------

  it('closeDanglingRuns crashes every running run: endedAt = last message ts, else startedAt', () => {
    const withMsgs = db.insertRun(runMeta({ sessionId: 'a', startedAt: 50 }))
    db.appendMessages(withMsgs, [msg(0, { ts: 70 }), msg(1, { ts: 90 })])
    db.insertRun(runMeta({ sessionId: 'b', startedAt: 60 }))
    const closedBefore = db.insertRun(runMeta({ sessionId: 'c', startedAt: 10 }))
    db.closeRun('c', 20, 'exited')
    void closedBefore

    expect(db.closeDanglingRuns()).toBe(2)
    // Idempotent: nothing left running.
    expect(db.closeDanglingRuns()).toBe(0)

    const rows = inspect((raw) =>
      raw.prepare('SELECT sessionId, status, endedAt FROM runs ORDER BY runId').all(),
    ) as { sessionId: string; status: string; endedAt: number }[]
    expect(rows.find((r) => r.sessionId === 'a')).toMatchObject({ status: 'crashed', endedAt: 90 })
    expect(rows.find((r) => r.sessionId === 'b')).toMatchObject({ status: 'crashed', endedAt: 60 })
    expect(rows.find((r) => r.sessionId === 'c')).toMatchObject({ status: 'exited', endedAt: 20 })
  })

  it('reopenRun restores a crashed run to running and clears endedAt', () => {
    const r1 = db.insertRun(runMeta({ sessionId: 'reopen', startedAt: 100 }))
    db.appendMessages(r1, [msg(0, { ts: 150 })])
    // closeDanglingRuns marks it crashed with endedAt = last message ts
    expect(db.closeDanglingRuns()).toBe(1)
    let row = inspect((raw) =>
      raw.prepare('SELECT status, endedAt FROM runs WHERE runId = ?').get(r1),
    ) as { status: string; endedAt: number | null }
    expect(row).toMatchObject({ status: 'crashed', endedAt: 150 })

    db.reopenRun(r1)
    row = inspect((raw) =>
      raw.prepare('SELECT status, endedAt FROM runs WHERE runId = ?').get(r1),
    ) as { status: string; endedAt: number | null }
    expect(row).toEqual({ status: 'running', endedAt: null })

    // A reopened run is once again the latest OPEN run for closeRun/setRunAccount.
    db.closeRun('reopen', 999, 'exited')
    row = inspect((raw) =>
      raw.prepare('SELECT status, endedAt FROM runs WHERE runId = ?').get(r1),
    ) as { status: string; endedAt: number | null }
    expect(row).toMatchObject({ status: 'exited', endedAt: 999 })
  })

  it('getRunScope returns sessionId + configId (null when absent); null for a missing run', () => {
    const r1 = db.insertRun(runMeta({ configId: 'cfg9' }))
    expect(db.getRunScope(r1)).toEqual({ sessionId: 's1', configId: 'cfg9' })
    const r2 = db.insertRun(runMeta({ sessionId: 's2' }))
    expect(db.getRunScope(r2)).toEqual({ sessionId: 's2', configId: null })
    expect(db.getRunScope(99999)).toBeNull()
  })

  it('LOGS40: a run started with Index subagents off says so (getRunScope subagents: false); on, unsaid or true says nothing more', () => {
    const off = db.insertRun(runMeta({ sessionId: 's-off', subagents: false }))
    expect(db.getRunScope(off)).toEqual({ sessionId: 's-off', configId: null, subagents: false })
    for (const [sid, flag] of [['s-on', true], ['s-unsaid', undefined]] as const) {
      const r = db.insertRun(runMeta({ sessionId: sid, ...(flag === undefined ? {} : { subagents: flag }) }))
      expect(db.getRunScope(r)).toEqual({ sessionId: sid, configId: null })
    }
  })

  it('LOGS40: a file made before the subagents column gets it, and its old runs read as on', () => {
    const before = db.insertRun(runMeta({ sessionId: 's-old' }))
    db.close()
    inspect((raw) => {
      expect((raw.prepare('PRAGMA table_info(runs)').all() as Array<{ name: string }>).map((c) => c.name)).toContain('subagents')
      raw.exec('ALTER TABLE runs DROP COLUMN subagents')
    })
    db = openTranscriptsDb(dbPath)
    expect(db.getRunScope(before)).toEqual({ sessionId: 's-old', configId: null })
    const off = db.insertRun(runMeta({ sessionId: 's-new', subagents: false }))
    expect(db.getRunScope(off)).toEqual({ sessionId: 's-new', configId: null, subagents: false })
  })

  it('lastMessageTs returns max(ts) for the run, null when it has no messages', () => {
    const r1 = db.insertRun(runMeta())
    expect(db.lastMessageTs(r1)).toBeNull()
    db.appendMessages(r1, [msg(0, { ts: 500 }), msg(1, { ts: 300 })])
    expect(db.lastMessageTs(r1)).toBe(500)
  })

  it('bindTranscript reports the current ingestCursor (0 for new; persisted value on re-bind)', () => {
    const r1 = db.insertRun(runMeta())
    const fresh = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    expect(fresh.cursor).toBe(0)
    db.advanceCursor(fresh.transcriptId, 4242)
    const rebound = db.bindTranscript(r1, 'C:/t/a.jsonl', { confidence: 'exact', parserVersion: 1 })
    expect(rebound.isNew).toBe(false)
    expect(rebound.cursor).toBe(4242)
  })

  // -------------------------------------------------------------------------
  // sessionActivity
  // -------------------------------------------------------------------------

  describe('sessionActivity', () => {
    it('sessionActivity groups by sessionId with lastActive = MAX(COALESCE(endedAt, startedAt)) and latest-run projectCwd', () => {
      // s1: two runs — first closed (endedAt=1500), second open (startedAt=2000, no endedAt)
      // lastActive for s1 = MAX(COALESCE(1500,1000), COALESCE(null,2000)) = MAX(1500, 2000) = 2000
      // projectCwd for s1 comes from the LATEST run (second run = /project/s1-v2)
      const r1 = db.insertRun(runMeta({ sessionId: 's1', startedAt: 1000, projectCwd: '/project/s1-v1' }))
      db.closeRun('s1', 1500, 'exited')
      db.insertRun(runMeta({ sessionId: 's1', startedAt: 2000, projectCwd: '/project/s1-v2' }))
      void r1

      // s2: single run, closed at 800
      db.insertRun(runMeta({ sessionId: 's2', startedAt: 700, projectCwd: '/project/s2' }))
      db.closeRun('s2', 800, 'exited')

      const rows = db.sessionActivity()
      // ordered by lastActive DESC: s1 (2000) first, s2 (800) second
      expect(rows.length).toBe(2)
      const s1 = rows.find((r) => r.sessionId === 's1')!
      expect(s1.lastActive).toBe(2000)
      expect(s1.projectCwd).toBe('/project/s1-v2')

      const s2 = rows.find((r) => r.sessionId === 's2')!
      expect(s2.lastActive).toBe(800)
      expect(s2.projectCwd).toBe('/project/s2')

      // s1 appears before s2 (DESC lastActive)
      expect(rows[0].sessionId).toBe('s1')
      expect(rows[1].sessionId).toBe('s2')
    })
  })

  describe('#480 durable session_conversation map', () => {
    it('upserts and reads back the exact conversation for a session', () => {
      const p = '/home/.claude/projects/proj/11111111-1111-4111-8111-111111111111.jsonl'
      db.upsertSessionConversation({ sessionId: 's1', uuid: '11111111-1111-4111-8111-111111111111', path: p, updatedAt: 100 })
      expect(db.getSessionConversation('s1')).toEqual({
        uuid: '11111111-1111-4111-8111-111111111111', path: p, updatedAt: 100,
      })
    })

    it('is last-write-wins per session (a /clear rotation replaces the row)', () => {
      const p1 = '/home/.claude/projects/proj/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jsonl'
      const p2 = '/home/.claude/projects/proj/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jsonl'
      db.upsertSessionConversation({ sessionId: 's1', uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', path: p1, updatedAt: 100 })
      db.upsertSessionConversation({ sessionId: 's1', uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', path: p2, updatedAt: 200 })
      expect(db.getSessionConversation('s1')).toEqual({
        uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', path: p2, updatedAt: 200,
      })
    })

    it('keeps distinct sessions independent and returns null for unknown ones', () => {
      db.upsertSessionConversation({ sessionId: 's1', uuid: '11111111-1111-4111-8111-111111111111', path: '/p/1.jsonl', updatedAt: 1 })
      db.upsertSessionConversation({ sessionId: 's2', uuid: '22222222-2222-4222-8222-222222222222', path: '/p/2.jsonl', updatedAt: 2 })
      expect(db.getSessionConversation('s1')?.uuid).toBe('11111111-1111-4111-8111-111111111111')
      expect(db.getSessionConversation('s2')?.uuid).toBe('22222222-2222-4222-8222-222222222222')
      expect(db.getSessionConversation('nope')).toBeNull()
    })

    it('does NOT require an open run (survives a missing run row)', () => {
      // No insertRun for 's-orphan' — the durable map is keyed by sessionId, not runId.
      const p = '/home/.claude/projects/proj/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jsonl'
      db.upsertSessionConversation({ sessionId: 's-orphan', uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', path: p, updatedAt: 5 })
      expect(db.getSessionConversation('s-orphan')?.path).toBe(p)
    })

    it('maps a uuid to at most one session — a new owner evicts the prior row', () => {
      // Adversarial round 1: without eviction, two durable rows would point at
      // the same conversation and both cards would `--resume` it after a restart.
      const uuid = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
      const p = `/home/.claude/projects/proj/${uuid}.jsonl`
      db.upsertSessionConversation({ sessionId: 'sA', uuid, path: p, updatedAt: 1 })
      db.upsertSessionConversation({ sessionId: 'sB', uuid, path: p, updatedAt: 2 }) // handoff
      expect(db.getSessionConversation('sA')).toBeNull() // stale row evicted
      expect(db.getSessionConversation('sB')?.uuid).toBe(uuid)
      // A different uuid for the same session is unaffected by the eviction rule.
      db.upsertSessionConversation({ sessionId: 'sA', uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', path: '/p/e.jsonl', updatedAt: 3 })
      expect(db.getSessionConversation('sA')?.uuid).toBe('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')
      expect(db.getSessionConversation('sB')?.uuid).toBe(uuid)
    })

    it('recreates the table on open for a pre-existing DB (IF NOT EXISTS migration)', () => {
      // Simulate a DB written before #480: drop the table, reopen via the real
      // opener, and confirm the DDL restores it and round-trips.
      db.close()
      const raw = new Database(dbPath)
      raw.exec('DROP TABLE session_conversation')
      raw.close()
      const db2 = openTranscriptsDb(dbPath)
      try {
        db2.upsertSessionConversation({ sessionId: 's', uuid: 'ffffffff-ffff-4fff-8fff-ffffffffffff', path: '/p/f.jsonl', updatedAt: 1 })
        expect(db2.getSessionConversation('s')?.uuid).toBe('ffffffff-ffff-4fff-8fff-ffffffffffff')
      } finally {
        db2.close()
      }
    })
  })

  // -------------------------------------------------------------------------
  // P3.12 (row 31): a Codex rollout's format, the run's provider on each page
  // row, and the provider on session activity
  // -------------------------------------------------------------------------

  describe('P3.12: Codex rollouts', () => {
    it('a binding keeps the format it was made with (default Claude\'s), and a restart resumes with it', () => {
      const r1 = db.insertRun(runMeta({ provider: 'codex' }))
      const a = db.bindTranscript(r1, 'C:/r/rollout-a.jsonl', { confidence: 'heuristic', parserVersion: 1, sourceFormat: 'codex-rollout' })
      expect(a).toMatchObject({ isNew: true, sourceFormat: 'codex-rollout' })
      // A re-bind (the hook confirming the claim) keeps the format.
      const again = db.bindTranscript(r1, 'C:/r/rollout-a.jsonl', { confidence: 'exact', parserVersion: 1 })
      expect(again).toMatchObject({ isNew: false, transcriptId: a.transcriptId, sourceFormat: 'codex-rollout' })
      const c = db.bindTranscript(r1, 'C:/t/c.jsonl', { confidence: 'exact', parserVersion: 1 })
      expect(c.sourceFormat).toBe('claude-jsonl')
      db.setTranscriptStatus(a.transcriptId, 'tailing')
      expect(db.listResumableTranscripts()).toEqual([
        { transcriptId: a.transcriptId, runId: r1, path: 'C:/r/rollout-a.jsonl', ingestCursor: 0, parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: null, readDigest: null },
      ])
      expect(inspect((raw) => raw.prepare('SELECT sourceFormat, confidence FROM transcripts WHERE id = ?').get(a.transcriptId))).toEqual({ sourceFormat: 'codex-rollout', confidence: 'exact' })
      expect(db.findTranscript(r1, 'C:/r/rollout-a.jsonl')).toEqual({ transcriptId: a.transcriptId })
      expect(db.findTranscript(r1, 'C:/r/none.jsonl')).toBeNull()
    })

    it('each page row (and a relaunch divider) carries its run\'s provider', () => {
      // one conversation: the same file, taken up again by a second run
      const r1 = db.insertRun(runMeta({ sessionId: 's1', configId: 'cfg1', provider: 'codex', startedAt: 100 }))
      db.bindTranscript(r1, 'C:/t/rollout-9.jsonl', { confidence: 'exact', parserVersion: 1 })
      db.appendMessages(r1, [{ idx: 0, ts: 110, role: 'assistant', kind: 'message', content: 'first words' }])
      db.closeRun('s1', 150, 'exited')
      const r2 = db.insertRun(runMeta({ sessionId: 's1', configId: 'cfg1', provider: 'codex', startedAt: 200 }))
      db.bindTranscript(r2, 'C:/t/rollout-9.jsonl', { confidence: 'exact', parserVersion: 1 })
      db.appendMessages(r2, [{ idx: 0, ts: 210, role: 'assistant', kind: 'message', content: 'second words' }])
      db.closeRun('s1', 250, 'exited')
      buildModel()
      const conversationId = db.conversationForSession('s1')!.conversationId
      const page = db.readMessagesPage({ conversationId }, { anchor: 'tail', dir: 'older', limit: 10 })
      expect(page.map((m) => [m.kind, m.provider])).toEqual([['message', 'codex'], ['relaunch', 'codex'], ['message', 'codex']])
      const older = db.readMessagesPage({ conversationId }, { anchor: { runId: r2, idx: 0 }, dir: 'older', limit: 10 })
      expect(older.map((m) => [m.kind, m.provider])).toEqual([['message', 'codex'], ['relaunch', 'codex']])
      const newer = db.readMessagesPage({ conversationId }, { anchor: { runId: r1, idx: 0 }, dir: 'newer', limit: 10 })
      expect(newer.map((m) => [m.kind, m.provider])).toEqual([['relaunch', 'codex'], ['message', 'codex']])
    })

    it('session activity names each session\'s provider (its latest run\'s)', () => {
      db.insertRun(runMeta({ sessionId: 'a', provider: 'claude', startedAt: 1, projectCwd: '/p' }))
      db.insertRun(runMeta({ sessionId: 'b', provider: 'codex', startedAt: 2, projectCwd: '/p' }))
      expect(db.sessionActivity().map((r) => [r.sessionId, r.provider])).toEqual([['b', 'codex'], ['a', 'claude']])
    })
  })

  describe('P3.12 round 1: a Codex rollout\'s identity and the bindings earlier runs made', () => {
    it('stores the identity, returns the status and says when another file is at the path (read from its start)', () => {
      const r1 = db.insertRun(runMeta({ provider: 'codex' }))
      const a = db.bindTranscript(r1, 'C:/r/2026/09/29/rollout-x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '1:10' })
      expect(a).toMatchObject({ isNew: true, status: 'pending', identityChanged: false })
      db.advanceCursor(a.transcriptId, 500)
      db.setTranscriptStatus(a.transcriptId, 'complete')
      const same = db.bindTranscript(r1, 'C:/r/2026/09/29/rollout-x.jsonl', { confidence: 'exact', parserVersion: 1, sourceIdentity: '1:10' })
      expect(same).toMatchObject({ isNew: false, status: 'complete', identityChanged: false, cursor: 500 })
      const other = db.bindTranscript(r1, 'C:/r/2026/09/29/rollout-x.jsonl', { confidence: 'exact', parserVersion: 1, sourceIdentity: '1:11' })
      expect(other).toMatchObject({ isNew: false, identityChanged: true, cursor: 0 })
      db.setTranscriptStatus(a.transcriptId, 'tailing')
      expect(db.listResumableTranscripts()[0]).toMatchObject({ sourceIdentity: '1:11' })
    })

    it('P3.12: search lists a turn of a Codex conversation indexed by two sessions once (the second run\'s replay is a copy)', () => {
      const r1 = db.insertRun(runMeta({ provider: 'codex', startedAt: 1 }))
      const r2 = db.insertRun(runMeta({ sessionId: 's2', provider: 'codex', startedAt: 2 }))
      // Both runs read the same conversation (the same rollout id, one in another account's folder).
      db.bindTranscript(r1, 'C:/a/sessions/2026/09/29/rollout-2026-09-29T10-00-00-019dd000-0001-7000-8000-0000000000c1.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '1:1' })
      db.bindTranscript(r2, 'C:/b/sessions/2026/09/29/rollout-2026-09-29T10-00-00-019dd000-0001-7000-8000-0000000000c1.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '2:2' })
      for (const r of [r1, r2]) db.appendMessages(r, [{ idx: 0, ts: 500, role: 'user', kind: 'message', content: 'twicefoundneedle here' }])
      db.appendMessages(r2, [{ idx: 1, ts: 600, role: 'user', kind: 'message', content: 'twicefoundneedle again' }])
      buildModel()
      expect(db.searchMessages('twicefoundneedle').map((h) => [h.runId, h.idx]).sort()).toEqual([[r1, 0], [r2, 1]].sort())
      expect(new Set(db.searchMessages('twicefoundneedle').map((h) => h.conversationId)).size).toBe(1)
    })

    it('P3.12: the digest of what a Codex tail read is stored with its cursor, and returned where a continuation reads it', () => {
      const r1 = db.insertRun(runMeta({ provider: 'codex', startedAt: 1 }))
      const p = 'C:/a/sessions/2026/09/29/rollout-1_z.jsonl'
      const x = db.bindTranscript(r1, p, { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '1:1' })
      expect(x.readDigest).toBeNull()
      db.appendBatch(r1, x.transcriptId, [], 10, 'aa')
      db.setTranscriptStatus(x.transcriptId, 'tailing')
      expect(db.listResumableTranscripts()[0]).toMatchObject({ ingestCursor: 10, readDigest: 'aa' })
      db.appendBatch(r1, x.transcriptId, [], 20)
      expect(db.listResumableTranscripts()[0]).toMatchObject({ ingestCursor: 20, readDigest: 'aa' })
      db.advanceCursor(x.transcriptId, 30, 'bb')
      expect(db.bindTranscript(r1, p, { confidence: 'exact', parserVersion: 1, sourceIdentity: '1:1' })).toMatchObject({ cursor: 30, readDigest: 'bb' })
      const r2 = db.insertRun(runMeta({ provider: 'codex', startedAt: 2 }))
      expect(db.priorBindings(r2, 'rollout-1_z.jsonl', 's1', 'codex-rollout')[0]).toMatchObject({ ingestCursor: 30, readDigest: 'bb' })
      db.advanceCursor(x.transcriptId, 40, null)
      expect(db.priorBindings(r2, 'rollout-1_z.jsonl', 's1', 'codex-rollout')[0]).toMatchObject({ ingestCursor: 40, readDigest: null })
      expect(db.bindTranscript(r1, p, { confidence: 'exact', parserVersion: 1, sourceIdentity: '9:9' })).toMatchObject({ cursor: 0, identityChanged: true, readDigest: null })
    })

    it('lists the same session\'s earlier runs\' Codex bindings of the same file name only (whole name, Codex format, the latest run first)', () => {
      const r1 = db.insertRun(runMeta({ provider: 'codex', startedAt: 1 }))
      const other = db.insertRun(runMeta({ sessionId: 's2', provider: 'codex', startedAt: 2 }))
      const r2 = db.insertRun(runMeta({ provider: 'codex', startedAt: 3 }))
      const r3 = db.insertRun(runMeta({ provider: 'codex', startedAt: 4 }))
      const x = db.bindTranscript(r1, 'C:/a/sessions/2026/09/29/rollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '1:1' })
      db.advanceCursor(x.transcriptId, 70)
      db.bindTranscript(r1, 'C:/a/sessions/2026/09/29/Xrollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout' })
      db.bindTranscript(r1, 'C:/c/rollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1 })
      db.bindTranscript(other, 'C:/d/sessions/2026/09/29/rollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '4:4' })
      const y = db.bindTranscript(r2, 'C:/b/sessions/2026/09/29/rollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '2:2' })
      db.bindTranscript(r3, 'C:/e/sessions/2026/09/29/rollout-1_x.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '3:3' })
      expect(db.priorBindings(r3, 'rollout-1_x.jsonl', 's1', 'codex-rollout')).toEqual([
        { transcriptId: y.transcriptId, path: 'C:/b/sessions/2026/09/29/rollout-1_x.jsonl', ingestCursor: 0, sourceIdentity: '2:2', runStartedAt: 3, readDigest: null },
        { transcriptId: x.transcriptId, path: 'C:/a/sessions/2026/09/29/rollout-1_x.jsonl', ingestCursor: 70, sourceIdentity: '1:1', runStartedAt: 1, readDigest: null },
      ])
      expect(db.priorBindings(r2, 'rollout-1_x.jsonl', 's1', 'codex-rollout').map((r) => r.transcriptId)).toEqual([x.transcriptId])
      expect(db.priorBindings(r3, 'rollout-1_x.jsonl', 's2', 'codex-rollout').map((r) => r.path)).toEqual(['C:/d/sessions/2026/09/29/rollout-1_x.jsonl'])
      expect(db.priorBindings(r3, 'rollout-1_x.jsonl', '', 'codex-rollout')).toEqual([])
    })

    it('P3.16 (M1): the earlier bindings are of the format asked for: a Claude transcript\'s, with the digest of what was read, never a Codex rollout\'s of the same name', () => {
      const r1 = db.insertRun(runMeta({ startedAt: 1 }))
      const r2 = db.insertRun(runMeta({ startedAt: 2 }))
      const name = '7f3e0c1a-0000-4000-8000-0000000000d1.jsonl'
      const claude = db.bindTranscript(r1, `C:/h/.claude/projects/C--w/${name}`, { confidence: 'exact', parserVersion: 1 })
      db.appendBatch(r1, claude.transcriptId, [], 120, 'cc')
      db.bindTranscript(r1, `C:/a/sessions/2026/09/29/${name}`, { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '1:1' })
      expect(db.priorBindings(r2, name, 's1', 'claude-jsonl')).toEqual([
        { transcriptId: claude.transcriptId, path: `C:/h/.claude/projects/C--w/${name}`, ingestCursor: 120, sourceIdentity: null, runStartedAt: 1, readDigest: 'cc' },
      ])
      expect(db.priorBindings(r2, name, 's1', 'codex-rollout').map((r) => r.path)).toEqual([`C:/a/sessions/2026/09/29/${name}`])
      expect(db.priorBindings(r2, name, 's1', 'other' as never)).toEqual([])
    })

    it('P3.16 (M1): search lists a turn of a Claude conversation indexed by two sessions once', () => {
      const r1 = db.insertRun(runMeta({ startedAt: 1 }))
      const r2 = db.insertRun(runMeta({ sessionId: 's2', startedAt: 2 }))
      const p = 'C:/h/.claude/projects/C--w/7f3e0c1a-0000-4000-8000-0000000000d2.jsonl'
      db.bindTranscript(r1, p, { confidence: 'exact', parserVersion: 1 })
      db.bindTranscript(r2, p, { confidence: 'exact', parserVersion: 1 })
      for (const r of [r1, r2]) db.appendMessages(r, [{ idx: 0, ts: 500, role: 'user', kind: 'message', content: 'claudetwiceneedle here' }])
      db.appendMessages(r2, [{ idx: 1, ts: 600, role: 'user', kind: 'message', content: 'claudetwiceneedle again' }])
      buildModel()
      expect(db.searchMessages('claudetwiceneedle').map((h) => [h.runId, h.idx]).sort()).toEqual([[r1, 0], [r2, 1]].sort())
    })

    it('adds the identity column to a database made before it', () => {
      db.close()
      const raw = new Database(dbPath)
      raw.exec('ALTER TABLE transcripts DROP COLUMN sourceIdentity')
      raw.exec('ALTER TABLE transcripts DROP COLUMN readDigest')
      raw.close()
      const db2 = openTranscriptsDb(dbPath)
      try {
        const r = db2.insertRun(runMeta({ provider: 'codex' }))
        expect(db2.bindTranscript(r, 'C:/r/rollout-y.jsonl', { confidence: 'exact', parserVersion: 1, sourceFormat: 'codex-rollout', sourceIdentity: '2:2' }).isNew).toBe(true)
      } finally {
        db2.close()
      }
    })
  })
  // LOG1: a stored row of kind 'unknown' (one an older build wrote, content ''
  // and the line in raw) is never part of a page, so a page holds the real rows
  // it was asked for even where the one-time clean-up has not reached yet.
  describe('a page holds no unknown row (LOG1)', () => {
    const addUnknown = (runId: number, idx: number, ts: number): void => {
      inspect((raw) =>
        raw
          .prepare(`INSERT INTO messages (runId, idx, ts, role, kind, content, raw) VALUES (?, ?, ?, 'system', 'unknown', '', ?)`)
          .run(runId, idx, ts, '{"type":"future-record"}'),
      )
    }
    /** Run 1: 150 real rows at even idx with an unknown row at each odd idx; run 2: 20 of each, written later. Both read one file: one conversation (`cid`). */
    const fill = () => {
      const r1 = db.insertRun(runMeta({ configId: 'cfg', startedAt: 100 }))
      const r2 = db.insertRun(runMeta({ configId: 'cfg', startedAt: 200 }))
      for (const [run, n, at] of [[r1, 150, 1000], [r2, 20, 100_000]] as const) {
        db.bindTranscript(run, 'C:/t/unknown-rows.jsonl', { confidence: 'exact', parserVersion: 1 })
        for (let k = 0; k < n; k++) {
          db.appendMessages(run, [msg(2 * k, { content: `real ${run}:${2 * k}`, ts: at + 2 * k })])
          addUnknown(run, 2 * k + 1, k % 3 === 0 ? 0 : at + 2 * k + 1)
        }
      }
      db.closeRun('s1', 200_000, 'exited')
      buildModel()
      return { r1, r2, cid: db.conversationForSession('s1')!.conversationId }
    }
    const keys = (page: { runId: number; idx: number; kind: string }[]) => page.filter((m) => m.kind !== 'relaunch').map((m) => [m.runId, m.idx])

    it('the tail page holds the last 100 real rows, none unknown, in order, with the relaunch row at the run seam', () => {
      const { r1, r2, cid } = fill()
      const page = db.readMessagesPage({ conversationId: cid }, { anchor: 'tail', dir: 'older', limit: 100 })
      expect(page.some((m) => m.kind === 'unknown')).toBe(false)
      const expected = [
        ...Array.from({ length: 20 }, (_, k) => [r2, 2 * k]),
      ]
      const tailOfR1 = Array.from({ length: 80 }, (_, k) => [r1, 2 * (70 + k)])
      expect(keys(page)).toEqual([...tailOfR1, ...expected])
      expect(keys(page)).toHaveLength(100)
      // The relaunch row sits between run 1's last row and run 2's first.
      const seam = page.findIndex((m) => m.kind === 'relaunch')
      expect(page[seam - 1]).toMatchObject({ runId: r1, idx: 298 })
      expect(page[seam + 1]).toMatchObject({ runId: r2, idx: 0 })
      expect(page.filter((m) => m.kind === 'relaunch')).toHaveLength(1)
    })

    it('an older page holds the real rows just before its anchor, none unknown', () => {
      const { r1, cid } = fill()
      const page = db.readMessagesPage({ conversationId: cid }, { anchor: { runId: r1, idx: 140 }, dir: 'older', limit: 30 })
      expect(page.some((m) => m.kind === 'unknown')).toBe(false)
      expect(keys(page)).toEqual(Array.from({ length: 30 }, (_, k) => [r1, 80 + 2 * k]))
    })

    it('a newer page holds the real rows just after its anchor, none unknown, with the relaunch row between runs', () => {
      const { r1, r2, cid } = fill()
      const page = db.readMessagesPage({ conversationId: cid }, { anchor: { runId: r1, idx: 296 }, dir: 'newer', limit: 5 })
      expect(page.some((m) => m.kind === 'unknown')).toBe(false)
      expect(keys(page)).toEqual([[r1, 298], [r2, 0], [r2, 2], [r2, 4], [r2, 6]])
      expect(page.map((m) => m.kind === 'relaunch')).toEqual([false, true, false, false, false, false])
    })

    it('control: a scope of only unknown rows reads as empty, and a real row is still found among them', () => {
      const r1 = db.insertRun(runMeta({ configId: 'only', startedAt: 100 }))
      const { transcriptId } = db.bindTranscript(r1, 'C:/t/only-unknown.jsonl', { confidence: 'exact', parserVersion: 1 })
      for (let k = 0; k < 5; k++) addUnknown(r1, k, 1000 + k)
      // the run is live, so the build gave its file a conversation: and nothing real is stored in it
      buildModel()
      const cid = db.conversationForSession('s1')!.conversationId
      expect(db.readMessagesPage({ conversationId: cid }, { anchor: 'tail', dir: 'older', limit: 10 })).toEqual([])
      db.appendBatch(r1, transcriptId, [msg(9, { content: 'the one real row' })], 100, undefined, { fileKey: 'only-unknown', facts: {} })
      const page = db.readMessagesPage({ conversationId: cid }, { anchor: 'tail', dir: 'older', limit: 10 })
      expect(page.map((m) => m.content)).toEqual(['the one real row'])
    })
  })

  // -------------------------------------------------------------------------
  // LOGS40: the conversation reads (groups, list, outline, page, search, delete)
  // -------------------------------------------------------------------------

  describe('LOGS40: the conversation reads', () => {
    const D0 = Date.UTC(2026, 5, 6, 12, 0, 0)
    const DAY = 86_400_000
    /** The clock the days are read by: the last of the runs below is five days after the first, so all are within a week. */
    const NOW = D0 + 5 * DAY + 3_600_000
    const fileOf = (n: number): string => `/home/dev/.claude/projects/x/00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}.jsonl`
    const keyOf = (path: string): string => path.split('/').pop()!.replace(/\.jsonl$/, '')
    const deps = { classify: (_p: string, t: string): string => (t.startsWith('<command-name>') ? 'command' : 'message'), fileKey: keyOf }
    const dayKey = (ts: number): string => {
      const d = new Date(ts)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    type Row = [number, string, string, string]
    const rowsOf = (list: Row[]): Msg[] => list.map(([t, role, kind, content], i) => ({ idx: i, ts: D0 + t, role, kind, content }))

    const PROMPT0 = 'Please add a login form to the settings page now'
    const runIds: Record<string, number> = {}
    /** One run as an older build stored it (user rows all kind 'message'); `live` leaves it running. */
    function seedRun(name: string, o: { sessionId: string; at: number; cwd: string; account: string; provider?: string; files: number[]; rows: Row[]; live?: boolean; configId?: string }): void {
      const runId = db.insertRun({ sessionId: o.sessionId, ...(o.configId ? { configId: o.configId } : {}), configLabel: `CFG_${name}`, projectCwd: o.cwd, accountEmail: o.account, provider: o.provider ?? 'claude', startedAt: D0 + o.at })
      for (const f of o.files) db.bindTranscript(runId, fileOf(f), { confidence: 'exact', parserVersion: 3 })
      db.appendMessages(runId, rowsOf(o.rows))
      if (!o.live) db.closeRun(o.sessionId, D0 + o.at + 900_000, 'exited')
      runIds[name] = runId
    }
    const A_ROWS: Row[] = [
      [100_010, 'user', 'message', PROMPT0],
      [100_020, 'assistant', 'message', 'Sure, I will add it'],
      [100_021, 'assistant', 'tool_call', ''],
      [100_030, 'user', 'message', '<command-name>/clear</command-name>'],
      [100_040, 'user', 'message', 'ok thanks for that'],
      [100_050, 'assistant', 'message', 'welcome'],
    ]
    const conv = (name: string): number => {
      const row = inspect((raw) => raw.prepare('SELECT s.convId AS convId FROM conversation_spans s WHERE s.runId = ? ORDER BY s.fromIdx LIMIT 1').get(runIds[name])) as { convId: number }
      return row.convId
    }
    const buildAll = (): void => {
      for (let i = 0; i < 40 && db.buildStep(3, deps).state !== 'done'; i++) { /* step */ }
      expect(db.conversationsBuilt()).toBe(true)
    }

    beforeEach(() => {
      seedRun('r1', { sessionId: 's1', at: 100_000, cwd: '/work/alpha', account: 'a@example.test', files: [1], rows: A_ROWS, configId: 'cfg-a' })
      // run 2 reads file A again from its start (the replay: copies) and adds two rows
      seedRun('r2', { sessionId: 's2', at: 2_000_000, cwd: '/work/alpha', account: 'b@example.test', files: [1], configId: 'cfg-b', rows: [
        ...A_ROWS,
        [2_000_010, 'user', 'message', 'now add tests for it please thanks'],
        [2_000_020, 'assistant', 'message', 'added the tests'],
      ] })
      seedRun('r3', { sessionId: 's3', at: 2 * DAY, cwd: '/work/beta', account: 'c@example.test', files: [3], rows: [
        [2 * DAY + 10, 'user', 'message', 'the zebra crossing needs a new sign'],
        [2 * DAY + 20, 'assistant', 'message', 'zebra noted'],
      ] })
      seedRun('r0', { sessionId: 's4', at: 3 * DAY, cwd: '/work/alpha', account: 'a@example.test', files: [4], rows: [
        [3 * DAY + 10, 'user', 'message', 'start the database migration plan please'],
        [3 * DAY + 20, 'assistant', 'message', 'ok migration'],
      ] })
      seedRun('r4', { sessionId: 's4', at: 3 * DAY + 1_000_000, cwd: '/work/alpha', account: 'a@example.test', files: [4], live: true, rows: [
        [3 * DAY + 1_002_010, 'user', 'message', 'also add a rollback step to it'],
        [3 * DAY + 1_002_020, 'assistant', 'message', 'ok rollback'],
      ] })
      seedRun('r5', { sessionId: 's5', at: 4 * DAY, cwd: '/work/gamma', account: 'd@example.test', provider: 'other', files: [5], rows: [
        [4 * DAY + 10, 'user', 'message', 'summarise the open questions in the notes'],
        [4 * DAY + 20, 'assistant', 'message', 'two remain'],
      ] })
      seedRun('r6', { sessionId: 's6', at: 4 * DAY, cwd: '/work/gamma', account: 'd@example.test', provider: 'other', files: [6], rows: [
        [4 * DAY + 10, 'user', 'message', 'plan the release notes for friday please'],
        [4 * DAY + 20, 'assistant', 'message', 'drafted'],
      ] })
      // run 7 rotates from file E to file H: a conversation with a reply and one without
      seedRun('r7', { sessionId: 's7', at: 5 * DAY, cwd: '/work/alpha', account: 'a@example.test', files: [7, 8], rows: [
        [5 * DAY + 10, 'user', 'message', 'refactor the settings store for clarity'],
        [5 * DAY + 20, 'assistant', 'message', 'done'],
        [5 * DAY + 25, 'system', 'clear', ''],
        [5 * DAY + 30, 'user', 'message', 'one prompt and no reply yet'],
      ] })
      buildAll()
    })

    const lastOf = (name: string): number => (inspect((raw) => raw.prepare('SELECT lastTs FROM conversations WHERE convId = ?').get(conv(name))) as { lastTs: number }).lastTs

    describe('the groups', () => {
      it('a file that is not built answers nothing, and the build is said to be unfinished', () => {
        const fresh = join(dir, 'fresh.db')
        const f = openTranscriptsDb(fresh)
        try {
          expect(f.conversationsBuilt()).toBe(false)
          expect(f.conversationGroups('recent')).toEqual([])
        } finally {
          f.close()
        }
      })

      it('recent: the live ones first as one group, then a group a day, newest first, each conversation once', () => {
        const g = db.conversationGroups('recent', NOW)
        expect(g.map((x) => x.key)).toEqual(['live', dayKey(lastOf('r7')), dayKey(lastOf('r5')), dayKey(lastOf('r3')), dayKey(lastOf('r1'))])
        expect(g[0]).toMatchObject({ key: 'live', name: null, count: 1, live: 1 })
        expect(g.slice(1).map((x) => x.count)).toEqual([1, 2, 1, 1])
        // the live conversation is not counted in its day
        expect(g.slice(1).some((x) => x.key === dayKey(lastOf('r4')))).toBe(false)
      })

      it('dates: a group a day with the live one in its own day, and how many of it are live', () => {
        const g = db.conversationGroups('dates', NOW)
        expect(g.map((x) => [x.key, x.count, x.live])).toEqual([
          [dayKey(lastOf('r7')), 1, 0],
          [dayKey(lastOf('r5')), 2, 0],
          [dayKey(lastOf('r4')), 1, 1],
          [dayKey(lastOf('r3')), 1, 0],
          [dayKey(lastOf('r1')), 1, 0],
        ])
      })

      it('projects: by project folder, named by the folder, newest first, a conversation with no reply not counted', () => {
        const g = db.conversationGroups('projects')
        expect(g.map((x) => [x.name, x.count])).toEqual([['/work/alpha', 3], ['/work/gamma', 2], ['/work/beta', 1]])
        expect(g[0].key).toBe(normaliseClaudeFolder('/work/alpha'))
        expect(g[0].lastTs).toBe(lastOf('r7'))
      })

      it('machines: one group for this computer, with no name', () => {
        expect(db.conversationGroups('machines')).toMatchObject([{ key: '', name: null, count: 6 }])
      })

      it('accounts: by the account of the conversation\'s last run', () => {
        const g = db.conversationGroups('accounts')
        expect(g.map((x) => [x.key, x.count])).toEqual([['a@example.test', 2], ['d@example.test', 2], ['c@example.test', 1], ['b@example.test', 1]])
      })
    })

    describe('the list', () => {
      const list = (by: string, key: string, extra: Record<string, unknown> = {}) => db.conversations({ by: by as 'recent', key, limit: 10, now: NOW, ...extra })

      it('a project\'s conversations, newest first, with what a row shows', () => {
        const rows = list('projects', normaliseClaudeFolder('/work/alpha'))
        expect(rows.map((r) => r.conversationId)).toEqual([conv('r7'), conv('r4'), conv('r1')])
        expect(rows[2]).toEqual({
          conversationId: conv('r1'), title: PROMPT0, provider: 'claude', projectCwd: '/work/alpha', machineId: null, accountEmail: 'b@example.test', sessionId: 's2',
          nPrompt: 3, nReply: 3, nTool: 1, firstTs: D0 + 100_010, lastTs: D0 + 2_000_020, live: false,
        })
        expect(rows[1]).toMatchObject({ live: true, nPrompt: 2, nReply: 2 })
      })

      it('the live group and a day: the live conversation is in one only', () => {
        expect(list('recent', 'live').map((r) => r.conversationId)).toEqual([conv('r4')])
        expect(list('recent', dayKey(lastOf('r4')))).toEqual([])
        expect(list('dates', dayKey(lastOf('r4'))).map((r) => r.conversationId)).toEqual([conv('r4')])
      })

      it('the account and the machine groups', () => {
        expect(list('accounts', 'd@example.test').map((r) => r.conversationId).sort()).toEqual([conv('r5'), conv('r6')].sort())
        expect(list('machines', '')).toHaveLength(6)
      })

      it('a conversation with no reply is in no list', () => {
        const all = list('machines', '')
        expect(all.map((r) => r.conversationId)).not.toContain(inspect((raw) => (raw.prepare("SELECT convId FROM conversations WHERE nReply = 0").get() as { convId: number }).convId))
      })

      it('the title is the name, else the harness title, else the first prompt, else the last run\'s label', () => {
        const id = conv('r5')
        const titleOf = (): string => list('projects', normaliseClaudeFolder('/work/gamma')).find((r) => r.conversationId === id)!.title
        expect(titleOf()).toBe('summarise the open questions in the notes')
        // no prompt of six words: the first prompt of any length, then the label of the last run, then the folder, then a word
        inspect((raw) => raw.prepare("UPDATE conversations SET firstPrompt = NULL, anyPrompt = 'hi' WHERE convId = ?").run(id))
        expect(titleOf()).toBe('hi')
        inspect((raw) => raw.prepare('UPDATE conversations SET anyPrompt = NULL WHERE convId = ?').run(id))
        expect(titleOf()).toBe('CFG_r5')
        inspect((raw) => raw.prepare("UPDATE runs SET configLabel = '' WHERE runId = ?").run(runIds.r5))
        expect(titleOf()).toBe('gamma')
        inspect((raw) => raw.prepare("UPDATE conversations SET projectCwd = NULL WHERE convId = ?").run(id))
        expect(list('machines', '').find((r) => r.conversationId === id)!.title).toBe('Conversation')
        inspect((raw) => raw.prepare("UPDATE conversations SET projectCwd = '/work/gamma' WHERE convId = ?").run(id))
        inspect((raw) => raw.prepare("UPDATE runs SET configLabel = 'CFG_r5' WHERE runId = ?").run(runIds.r5))
        inspect((raw) => raw.prepare("UPDATE conversations SET harnessTitle = 'Auto title' WHERE convId = ?").run(id))
        expect(titleOf()).toBe('Auto title')
        inspect((raw) => raw.prepare("UPDATE conversations SET name = 'My name' WHERE convId = ?").run(id))
        expect(titleOf()).toBe('My name')
        inspect((raw) => raw.prepare("UPDATE conversations SET name = '' WHERE convId = ?").run(id))
        expect(titleOf()).toBe('Auto title')
      })

      it('pages by (last time, id): no repeat and no gap, ties on the time break by id', () => {
        const key = normaliseClaudeFolder('/work/gamma')
        const first = list('projects', key, { limit: 1 })
        expect(first).toHaveLength(1)
        // the two conversations of that project have the same last time
        expect(lastOf('r5')).toBe(lastOf('r6'))
        const second = list('projects', key, { limit: 1, before: { lastTs: first[0].lastTs, conversationId: first[0].conversationId } })
        expect(second).toHaveLength(1)
        expect(new Set([first[0].conversationId, second[0].conversationId])).toEqual(new Set([conv('r5'), conv('r6')]))
        expect(first[0].conversationId).toBeGreaterThan(second[0].conversationId)
        expect(list('projects', key, { limit: 1, before: { lastTs: second[0].lastTs, conversationId: second[0].conversationId } })).toEqual([])
      })

      it('an unknown key is empty, and the most a page holds is 200', () => {
        expect(list('projects', 'nowhere')).toEqual([])
        expect(db.conversations({ by: 'machines', key: '', limit: 0 })).toEqual([])
        expect(db.conversations({ by: 'machines', key: '', limit: 100_000 }).length).toBe(6)
      })
    })

    describe('the outline', () => {
      it('a tick for each of the user\'s own prompts, one for each resume, in reading order', () => {
        const o = db.outline(conv('r1'))
        expect(Object.keys(o).sort()).toEqual(['prompts', 'resumes'])
        expect(o.prompts.map((i) => [i.runId, i.idx])).toEqual([
          [runIds.r1, 0],
          [runIds.r1, 4],
          [runIds.r2, 6],
        ])
        expect(o.resumes.map((i) => [i.runId, i.idx])).toEqual([[runIds.r2, 6]])
        expect(o.prompts[0].ts).toBe(D0 + 100_010)
        expect(o.resumes[0].ts).toBe(D0 + 2_000_010)
      })

      it('a conversation of one span has no resume, and an unknown one has no item', () => {
        expect(db.outline(conv('r3')).resumes).toEqual([])
        expect(db.outline(conv('r3')).prompts).toHaveLength(1)
        expect(db.outline(999_999)).toEqual({ prompts: [], resumes: [] })
      })
    })

    describe('reading a conversation', () => {
      const page = (a: number, p: { anchor: 'tail' | { runId: number; idx: number }; dir: 'older' | 'newer'; limit: number }) => db.readMessagesPage({ conversationId: a }, p)

      it('its rows through the spans that are shown, in order, with a relaunch where the run changes and no copy', () => {
        const rows = page(conv('r1'), { anchor: 'tail', dir: 'older', limit: 50 })
        expect(rows.map((r) => [r.runId, r.idx, r.kind])).toEqual([
          [runIds.r1, 0, 'message'], [runIds.r1, 1, 'message'], [runIds.r1, 2, 'tool_call'], [runIds.r1, 3, 'command'], [runIds.r1, 4, 'message'], [runIds.r1, 5, 'message'],
          [runIds.r2, -1, 'relaunch'],
          [runIds.r2, 6, 'message'], [runIds.r2, 7, 'message'],
        ])
      })

      it('the tail is the last rows; older and newer pages continue from an anchor without a repeat or a gap', () => {
        const a = conv('r1')
        const tail = page(a, { anchor: 'tail', dir: 'older', limit: 3 })
        expect(tail.map((r) => [r.runId, r.idx])).toEqual([[runIds.r1, 5], [runIds.r2, -1], [runIds.r2, 6], [runIds.r2, 7]])
        const older = page(a, { anchor: { runId: runIds.r2, idx: 6 }, dir: 'older', limit: 2 })
        expect(older.map((r) => [r.runId, r.idx])).toEqual([[runIds.r1, 4], [runIds.r1, 5], [runIds.r2, -1]])
        const newer = page(a, { anchor: { runId: runIds.r1, idx: 4 }, dir: 'newer', limit: 3 })
        expect(newer.filter((r) => r.kind !== 'relaunch').map((r) => [r.runId, r.idx])).toEqual([[runIds.r1, 5], [runIds.r2, 6], [runIds.r2, 7]])
        expect(page(a, { anchor: 'tail', dir: 'newer', limit: 5 })).toEqual([])
        expect(page(a, { anchor: { runId: runIds.r1, idx: 0 }, dir: 'older', limit: 5 })).toEqual([])
      })

      it('a run that holds two conversations gives each its own part', () => {
        expect(page(conv('r7'), { anchor: 'tail', dir: 'older', limit: 10 }).map((r) => [r.idx, r.kind])).toEqual([[0, 'message'], [1, 'message'], [2, 'clear']])
      })

      it('a conversation that is live reads through its open span', () => {
        expect(page(conv('r4'), { anchor: 'tail', dir: 'older', limit: 10 }).map((r) => [r.runId, r.idx, r.kind])).toEqual([
          [runIds.r0, 0, 'message'], [runIds.r0, 1, 'message'], [runIds.r4, -1, 'relaunch'], [runIds.r4, 0, 'message'], [runIds.r4, 1, 'message'],
        ])
      })

      it('an unknown conversation is empty', () => {
        expect(page(999_999, { anchor: 'tail', dir: 'older', limit: 10 })).toEqual([])
      })
    })

    describe('searching', () => {
      it('a hit is placed: where it is, in which conversation, with no copy of a row that was read again', () => {
        const hits = db.searchMessages('login')
        expect(hits).toHaveLength(1) // the replay of the prompt in run 2 is a copy
        expect(hits[0]).toMatchObject({ runId: runIds.r1, idx: 0, conversationId: conv('r1'), ts: D0 + 100_010, role: 'user', provider: 'claude', projectCwd: '/work/alpha', machineId: null })
        // the matched words sit between two control characters, never between brackets
        expect(hits[0].snippet).toContain('\u0001login\u0002')
        expect(Object.keys(hits[0]).sort()).toEqual(['conversationId', 'idx', 'live', 'machineId', 'projectCwd', 'provider', 'role', 'runId', 'snippet', 'title', 'ts'])
      })

      it('the limit counts hits that are placed, not the copies the index also holds', () => {
        expect(db.searchMessages('login', 1)).toHaveLength(1)
        expect(db.searchMessages('zebra').map((h) => h.conversationId)).toEqual([conv('r3'), conv('r3')])
      })

      it('a blank query is empty, and a failure is thrown, not an empty answer', () => {
        expect(db.searchMessages('   ')).toEqual([])
        expect(() => db.searchMessages('AND OR NOT (')).not.toThrow()
        db.close()
        expect(() => db.searchMessages('login')).toThrow()
      })
    })

    // LOGS40 PR 4: Settings, Logs group (Keep for, Size). The set of conversations that are "older than" is one rule, read by the
    // dialog's count (storage), by Export first (exportList(cutoff)) and by the delete (pruneOlderThan): never one that is live,
    // and never one the page does not list (no reply).
    describe('storage and Keep for (LOGS40 PR 4)', () => {
      const ageOf = (name: string, daysAgo: number): void => {
        inspect((raw) => raw.prepare('UPDATE conversations SET lastTs = ? WHERE convId = ?').run(NOW - daysAgo * DAY, conv(name)))
      }
      /** r1 400 days old, r3 100, r5 40, r6 20, r7 1; r4 is live and 500 days old by its last time. */
      beforeEach(() => {
        ageOf('r1', 400); ageOf('r3', 100); ageOf('r5', 40); ageOf('r6', 20); ageOf('r7', 1); ageOf('r4', 500)
      })
      const idsOlder = (days: number): number[] => db.exportList(NOW - days * DAY).map((c) => c.conversationId)
      const stored = (sql: string, ...a: unknown[]): number => (inspect((raw) => raw.prepare(sql).get(...a)) as { c: number }).c

      it('storage: the file\'s size, the conversations a list shows, and how many are older than 1 year, 90 and 30 days (never a live one, never one with no reply)', () => {
        const s = db.storage(NOW)
        const shape = inspect((raw) => (raw.pragma('page_count', { simple: true }) as number) * (raw.pragma('page_size', { simple: true }) as number))
        expect(s.bytes).toBe(shape)
        expect(s.bytes).toBeGreaterThan(0)
        // r1, r3, r4 (live), r5, r6, r7: six listed; r7's second conversation has no reply and is in no list
        expect(s.conversations).toBe(6)
        expect(s.older).toEqual({ 365: 1, 90: 2, 30: 3 })
        // the counts are known: the build is done (a count of 0 is then a real nothing)
        expect(s.ready).toBe(true)
        expect(Object.keys(s).sort()).toEqual(['bytes', 'conversations', 'older', 'ready'])
      })

      it('storage on a file whose build is not done says the counts are not known: zero conversations older is not the same as not counted', () => {
        const fresh = join(dir, 'fresh-storage.db')
        const f = openTranscriptsDb(fresh)
        try {
          expect(f.storage(NOW)).toMatchObject({ ready: false, conversations: 0, older: { 365: 0, 90: 0, 30: 0 } })
          expect(f.storage(NOW).bytes).toBeGreaterThan(0)
        } finally {
          f.close()
        }
      })

      it('Export first lists exactly the conversations older than the cutoff, oldest first; with no cutoff it lists every one the page shows', () => {
        expect(idsOlder(365)).toEqual([conv('r1')])
        expect(idsOlder(90)).toEqual([conv('r1'), conv('r3')])
        expect(idsOlder(30)).toEqual([conv('r1'), conv('r3'), conv('r5')])
        expect(db.exportList().map((c) => c.conversationId)).toContain(conv('r4'))
        expect(idsOlder(30)).not.toContain(conv('r4'))
      })

      it('the clock is kept in the index: the last time it was open, over a close, and the wait of a jump', () => {
        expect(db.indexClock(NOW)).toEqual({ seen: NOW, heldAt: NOW, jumped: false })
        expect(db.indexClock(NOW + DAY)).toEqual({ seen: NOW + DAY, heldAt: null, jumped: false })
        expect(db.indexClock(NOW + 400 * DAY)).toEqual({ seen: NOW + 400 * DAY, heldAt: NOW + 400 * DAY, jumped: true })
        expect(inspect((raw) => raw.prepare("SELECT value FROM meta WHERE key = 'clock'").get())).toEqual({ value: JSON.stringify({ seen: NOW + 400 * DAY, heldAt: NOW + 400 * DAY, jumped: true }) })
        expect(db.indexClock(NOW + 2 * DAY)).toEqual({ seen: NOW + 2 * DAY, heldAt: NOW + 2 * DAY, jumped: true })
      })

      it('a conversation whose last time is not known (0) is never old: not counted, not exported first, not deleted', () => {
        const before = db.storage(NOW).older
        const id = conv('r1')
        inspect((raw) => raw.prepare('UPDATE conversations SET lastTs = 0 WHERE convId = ?').run(id))
        expect(db.storage(NOW)).toMatchObject({ conversations: 6, older: { 365: before[365] - 1, 90: before[90] - 1, 30: before[30] - 1 } })
        for (const days of [365, 90, 30]) expect(idsOlder(days)).not.toContain(id)
        db.pruneOlderThan(NOW, 100)
        expect(db.exportList().map((c) => c.conversationId)).toContain(id)
      })

      it('pruneOlderThan deletes the same conversations the count and Export first named, and nothing else', () => {
        const named = idsOlder(30)
        const res = db.pruneOlderThan(NOW - 30 * DAY, 100)
        expect(res).toMatchObject({ deleted: 3, more: false })
        for (const id of named) expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', id)).toBe(0)
        for (const name of ['r4', 'r6', 'r7']) expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', conv(name))).toBe(1)
        expect(db.storage(NOW).older).toEqual({ 365: 0, 90: 0, 30: 0 })
        expect(db.storage(NOW).conversations).toBe(3)
      })

      it('it deletes index rows only: the rows of the conversation, its search entries and the runs that leave empty; another conversation in the same run keeps its rows', () => {
        db.pruneOlderThan(NOW - 30 * DAY, 100)
        expect(stored('SELECT COUNT(*) AS c FROM messages WHERE runId IN (?, ?, ?, ?)', runIds.r1, runIds.r2, runIds.r3, runIds.r5)).toBe(0)
        expect(stored('SELECT COUNT(*) AS c FROM runs WHERE runId IN (?, ?, ?, ?)', runIds.r1, runIds.r2, runIds.r3, runIds.r5)).toBe(0)
        expect(db.searchMessages('login')).toEqual([])
        expect(db.searchMessages('zebra')).toEqual([])
        // r6 is 20 days old: kept, and searchable
        expect(db.searchMessages('release').map((h) => h.conversationId)).toEqual([conv('r6')])
      })

      it('a conversation that is live is never pruned, however old its last time (control: it was counted by neither the count nor Export first)', () => {
        const live = conv('r4')
        const before = stored('SELECT COUNT(*) AS c FROM messages WHERE runId IN (?, ?)', runIds.r0, runIds.r4)
        db.pruneOlderThan(NOW + 1000 * DAY, 100)
        expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', live)).toBe(1)
        expect(stored('SELECT COUNT(*) AS c FROM messages WHERE runId IN (?, ?)', runIds.r0, runIds.r4)).toBe(before)
        // a conversation with no reply is not pruned either: the page never showed it, and Delete all is what clears it
        expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE nReply = 0')).toBe(1)
      })

      it('it goes in steps: at most the number asked for a call, the oldest first, and the answer says whether more are left', () => {
        const cutoff = NOW - 30 * DAY
        const [r1, r3, r5] = [conv('r1'), conv('r3'), conv('r5')] // read before the delete takes their spans
        expect(db.pruneOlderThan(cutoff, 2)).toMatchObject({ deleted: 2, more: true })
        expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE convId IN (?, ?)', r1, r3)).toBe(0)
        expect(stored('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', r5)).toBe(1)
        expect(db.pruneOlderThan(cutoff, 2)).toMatchObject({ deleted: 1, more: false })
        expect(db.pruneOlderThan(cutoff, 2)).toMatchObject({ deleted: 0, more: false })
      })

      it('nothing older than the cutoff: nothing is deleted', () => {
        expect(db.pruneOlderThan(NOW - 1000 * DAY, 100)).toMatchObject({ deleted: 0, deletedMessages: 0, more: false })
        expect(db.storage(NOW).conversations).toBe(6)
      })
    })

    describe('deleting', () => {
      const count = (sql: string, ...a: unknown[]): number => (inspect((raw) => raw.prepare(sql).get(...a)) as { c: number }).c

      it('a conversation takes every row of its spans, copies too, and the runs they leave empty', () => {
        const a = conv('r1')
        const res = db.deleteConversation(a)
        expect(res).toEqual({ deleted: true, deletedRuns: 2, deletedMessages: 6 + 8 })
        expect(count('SELECT COUNT(*) AS c FROM messages WHERE runId IN (?, ?)', runIds.r1, runIds.r2)).toBe(0)
        expect(count('SELECT COUNT(*) AS c FROM runs WHERE runId IN (?, ?)', runIds.r1, runIds.r2)).toBe(0)
        expect(count('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', a)).toBe(0)
        expect(count('SELECT COUNT(*) AS c FROM conversation_files WHERE convId = ?', a)).toBe(0)
        expect(count('SELECT COUNT(*) AS c FROM conversation_spans WHERE convId = ?', a)).toBe(0)
        expect(db.searchMessages('login')).toEqual([])
        // the others are as they were
        expect(db.conversations({ by: 'machines', key: '', limit: 10 })).toHaveLength(5)
      })

      it('a run that holds another conversation stays, with that one\'s rows', () => {
        const e = conv('r7')
        expect(db.deleteConversation(e)).toMatchObject({ deleted: true, deletedRuns: 0, deletedMessages: 3 })
        expect(count('SELECT COUNT(*) AS c FROM messages WHERE runId = ?', runIds.r7)).toBe(1)
        expect(count('SELECT COUNT(*) AS c FROM runs WHERE runId = ?', runIds.r7)).toBe(1)
      })

      it('a conversation that is live is not deleted, and an unknown one is not either', () => {
        const d = conv('r4')
        const before = count('SELECT COUNT(*) AS c FROM messages')
        expect(db.deleteConversation(d)).toEqual({ deleted: false, live: true })
        expect(db.deleteConversation(999_999)).toEqual({ deleted: false })
        expect(count('SELECT COUNT(*) AS c FROM messages')).toBe(before)
        expect(count('SELECT COUNT(*) AS c FROM conversations WHERE convId = ?', d)).toBe(1)
      })

      it('clear all removes what is not running, the conversations left with no span, and counts the rest again', () => {
        const res = db.clearAll()
        expect(res.deletedRuns).toBe(7)
        expect(count('SELECT COUNT(*) AS c FROM conversations')).toBe(1)
        const d = conv('r4')
        expect(inspect((raw) => raw.prepare('SELECT nPrompt, nReply, firstPrompt, lastRunId FROM conversations WHERE convId = ?').get(d))).toEqual({
          nPrompt: 1, nReply: 1, firstPrompt: 'also add a rollback step to it', lastRunId: runIds.r4,
        })
        expect(db.conversations({ by: 'machines', key: '', limit: 10 }).map((r) => r.conversationId)).toEqual([d])
      })
    })

    describe('a conversation for a session', () => {
      it('is the conversation of the session\'s latest run, and none for a session that has none', () => {
        expect(db.conversationForSession('s2')).toEqual({ conversationId: conv('r1'), title: PROMPT0, live: false })
        expect(db.conversationForSession('s1')?.conversationId).toBe(conv('r1'))
        // a live conversation says so, and carries its title
        expect(db.conversationForSession('s4')).toEqual({ conversationId: conv('r4'), title: 'start the database migration plan please', live: true })
        expect(db.conversationForSession('nope')).toBeNull()
      })
    })

    describe('a page anchored in a copy (the first row after a replay)', () => {
      const page = (a: number, p: { anchor: { runId: number; idx: number }; dir: 'older' | 'newer'; limit: number }) => db.readMessagesPage({ conversationId: a }, p)

      it('newer from a row that lies in a replayed stretch reads the first row of the run that is shown, and older from it reads what came before the replay', () => {
        const a = conv('r1')
        // run 2 read file A again: its rows 0 to 5 are copies, so no shown span of the run starts at or before row 5
        const newer = page(a, { anchor: { runId: runIds.r2, idx: 5 }, dir: 'newer', limit: 5 })
        expect(newer.map((r) => [r.runId, r.idx])).toEqual([[runIds.r2, 6], [runIds.r2, 7]])
        const older = page(a, { anchor: { runId: runIds.r2, idx: 5 }, dir: 'older', limit: 20 })
        expect(older.filter((r) => r.kind !== 'relaunch').map((r) => [r.runId, r.idx])).toEqual([0, 1, 2, 3, 4, 5].map((i) => [runIds.r1, i]))
      })

      it('a run with no shown span at all reads nothing from its own rows (control: the answer was empty and still is)', () => {
        expect(page(conv('r1'), { anchor: { runId: runIds.r3, idx: 0 }, dir: 'newer', limit: 5 })).toEqual([])
      })
    })

    describe('the facts and lists of an open conversation', () => {
      const F_DAY = 6 * DAY
      const at = (s: number): number => D0 + F_DAY + s * 1000
      const msgsOf = (list: Array<[number, string, string, string, string?, string?]>): Msg[] =>
        list.map(([s, role, kind, content, toolName, toolMeta], i) => ({ idx: i, ts: at(s), role, kind, content, ...(toolName ? { toolName } : {}), ...(toolMeta ? { toolMeta } : {}) }))
      const edit = (s: number, file: string): [number, string, string, string, string, string] => [s, 'assistant', 'tool_call', '', 'Edit', JSON.stringify({ file_path: file })]
      const FILE = 41
      /** Run `name` writes file 41: the rows as its own idx 0..n (a later run starts with the rows of the earlier: a replay). */
      function put(name: string, o: { sessionId: string; account: string; startedAt: number; rows: Array<[number, string, string, string, string?, string?]> }): void {
        const runId = db.insertRun({ sessionId: o.sessionId, configLabel: `F_${name}`, projectCwd: '/work/delta', accountEmail: o.account, provider: 'claude', startedAt: o.startedAt })
        const { transcriptId } = db.bindTranscript(runId, fileOf(FILE), { confidence: 'exact', parserVersion: 3 })
        const msgs = msgsOf(o.rows)
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(FILE)), facts: {} })
        db.closeRun(o.sessionId, o.startedAt + 3_000_000, 'exited')
        runIds[name] = runId
      }
      const FIRST: Array<[number, string, string, string, string?, string?]> = [
        [0, 'user', 'message', 'make the settings page remember the view'],
        [60, 'assistant', 'message', 'on it'],
        edit(120, '/work/delta/src/a.ts'),
        edit(180, '/work/delta/src/a.ts'),
        [240, 'assistant', 'tool_call', '', 'Write', JSON.stringify({ file_path: '/work/delta/src/b.ts' })],
        [300, 'assistant', 'tool_call', '', 'Bash', JSON.stringify({ command: 'npm test' })],
      ]
      /** A run that reads the file again from its start (copies), then writes two more rows an hour later. */
      const SECOND: Array<[number, string, string, string, string?, string?]> = [...FIRST, edit(3600, '/work/delta/src/a.ts'), [3720, 'assistant', 'message', 'done']]
      let fid: number
      beforeEach(() => {
        put('f1', { sessionId: 'f1', account: 'e@example.test', startedAt: at(0), rows: FIRST })
        put('f2', { sessionId: 'f2', account: 'f@example.test', startedAt: at(3500), rows: SECOND })
        fid = db.conversationForSession('f2')!.conversationId
      })

      it('the facts: counts over the shown rows, the runs and accounts that wrote them, the file keys, and where it ran', () => {
        const d = db.conversationDetail(fid)!
        expect(d.facts).toMatchObject({
          conversationId: fid, provider: 'claude', projectCwd: '/work/delta', machineId: null, sessionId: 'f2', live: false,
          nPrompt: 1, nReply: 2, nTool: 5, nFile: 2, runs: 2,
          accounts: ['e@example.test', 'f@example.test'], fileKeys: [keyOf(fileOf(FILE))],
          firstTs: at(0), lastTs: at(3720),
        })
      })

      it('hours: the time each shown stretch ran, added up, not the time from the first row to the last', () => {
        // the first run: 0 to 300 s; the second shows only its last two rows: 3600 to 3720 s
        expect(db.conversationDetail(fid)!.facts.activeMs).toBe(300_000 + 120_000)
      })

      it('the tools are counted over the shown rows (a replay is not counted again), most used first, a tie by name', () => {
        expect(db.conversationDetail(fid)!.tools).toEqual([{ name: 'Edit', count: 3 }, { name: 'Bash', count: 1 }, { name: 'Write', count: 1 }])
      })

      it('a subagent\'s tool call is a tool, as the Chat fold counts it: in the chip\'s count and in the list, and its words are not', () => {
        const runId = db.insertRun({ sessionId: 'f9', configLabel: 'F9', projectCwd: '/work/delta', provider: 'claude', startedAt: at(10_000) })
        const { transcriptId } = db.bindTranscript(runId, fileOf(44), { confidence: 'exact', parserVersion: 3 })
        const msgs = msgsOf([
          [10_000, 'user', 'message', 'look into the build for me please'],
          [10_060, 'assistant', 'tool_call', '', 'Agent', JSON.stringify({ description: 'look' })],
          [10_120, 'assistant', 'sidechain', '', 'Read', JSON.stringify({ file_path: '/work/delta/src/a.ts' })],
          [10_180, 'assistant', 'sidechain', '', 'Read', JSON.stringify({ file_path: '/work/delta/src/b.ts' })],
          [10_240, 'assistant', 'sidechain', '', 'Grep', JSON.stringify({ pattern: 'x' })],
          [10_300, 'assistant', 'sidechain', 'the subagent says something in words'],
          [10_360, 'assistant', 'message', 'done'],
        ])
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(44)), facts: {} })
        const d = db.conversationDetail(db.conversationForSession('f9')!.conversationId)!
        // Agent 1 + Read 2 + Grep 1: the same four that Chat's fold counts (isToolRow); the subagent's words make no tool
        expect(d.facts.nTool).toBe(4)
        expect(d.tools).toEqual([{ name: 'Read', count: 2 }, { name: 'Agent', count: 1 }, { name: 'Grep', count: 1 }])
        expect(d.tools.reduce((n, t) => n + t.count, 0)).toBe(d.facts.nTool)
      })

      it('the files are the ones an edit tool touched, counted over the shown rows, most touched first, and counted once each', () => {
        const d = db.conversationDetail(fid)!
        expect(d.files).toEqual([{ path: '/work/delta/src/a.ts', count: 3 }, { path: '/work/delta/src/b.ts', count: 1 }])
        expect(d.facts.nFile).toBe(2)
      })

      it('a tool\'s input that is not JSON (cut where it was kept) is no file and no error', () => {
        const runId = db.insertRun({ sessionId: 'f3', configLabel: 'F3', projectCwd: '/work/delta', provider: 'claude', startedAt: at(7200) })
        const { transcriptId } = db.bindTranscript(runId, fileOf(42), { confidence: 'exact', parserVersion: 3 })
        const msgs = msgsOf([[7200, 'user', 'message', 'cut input here please'], [7260, 'assistant', 'tool_call', '', 'Edit', '{"file_path":"/work/delta/src/c.ts","old_str":"abc'], [7320, 'assistant', 'message', 'ok']])
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(42)), facts: {} })
        const id = db.conversationForSession('f3')!.conversationId
        const d = db.conversationDetail(id)!
        expect(d.files).toEqual([])
        expect(d.tools).toEqual([{ name: 'Edit', count: 1 }])
      })

      it('the list of files is cut at 500 and the count of files is not', () => {
        const runId = db.insertRun({ sessionId: 'f4', configLabel: 'F4', projectCwd: '/work/delta', provider: 'claude', startedAt: at(9000) })
        const { transcriptId } = db.bindTranscript(runId, fileOf(43), { confidence: 'exact', parserVersion: 3 })
        const rows: Array<[number, string, string, string, string?, string?]> = [[9000, 'user', 'message', 'touch very many files please']]
        for (let i = 0; i < 520; i++) rows.push(edit(9001 + i, `/work/delta/gen/f${String(i).padStart(3, '0')}.ts`))
        rows.push([9600, 'assistant', 'message', 'done'])
        const msgs = msgsOf(rows)
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(43)), facts: {} })
        const d = db.conversationDetail(db.conversationForSession('f4')!.conversationId)!
        expect(d.files).toHaveLength(500)
        expect(d.facts.nFile).toBe(520)
      })

      it('a conversation with no tool has none of either, and an unknown one is null', () => {
        const d = db.conversationDetail(conv('r3'))!
        expect(d.tools).toEqual([])
        expect(d.files).toEqual([])
        expect(d.facts).toMatchObject({ nPrompt: 1, nReply: 1, nTool: 0, nFile: 0, runs: 1, accounts: ['c@example.test'], activeMs: 10 })
        expect(db.conversationDetail(999_999)).toBeNull()
      })

      it('a conversation that is being written says so', () => {
        expect(db.conversationDetail(conv('r4'))!.facts).toMatchObject({ live: true, runs: 2, accounts: ['a@example.test'] })
      })

      // The second run started at 3500 s and read the file again (copies), then went on at 3600 s: the stretch that is
      // shown starts at 3600, and that is when the conversation was taken up again, not when the run started.
      describe('where a divider stands: at the start of the stretch that is shown', () => {
        const dividers = (rows: Array<{ runId: number; idx: number; ts: number; kind: string }>) => rows.filter((r) => r.kind === 'relaunch').map((r) => [r.runId, r.idx, r.ts])

        it('read from the tail: the divider between the runs is dated by the stretch it opens', () => {
          const rows = db.readMessagesPage({ conversationId: fid }, { anchor: 'tail', dir: 'older', limit: 100 })
          expect(dividers(rows)).toEqual([[runIds.f2, -1, at(3600)]])
        })

        it('an Older page that ends at the first row of a run puts the divider at the end of the page, dated by the stretch', () => {
          const rows = db.readMessagesPage({ conversationId: fid }, { anchor: { runId: runIds.f2, idx: 6 }, dir: 'older', limit: 3 })
          expect(rows.map((r) => [r.runId, r.idx])).toEqual([[runIds.f1, 3], [runIds.f1, 4], [runIds.f1, 5], [runIds.f2, -1]])
          expect(dividers(rows)).toEqual([[runIds.f2, -1, at(3600)]])
        })

        it('a Newer page that starts in the next run puts the divider at its start, dated by the stretch', () => {
          const rows = db.readMessagesPage({ conversationId: fid }, { anchor: { runId: runIds.f1, idx: 5 }, dir: 'newer', limit: 5 })
          expect(rows.map((r) => [r.runId, r.idx])).toEqual([[runIds.f2, -1], [runIds.f2, 6], [runIds.f2, 7]])
          expect(dividers(rows)).toEqual([[runIds.f2, -1, at(3600)]])
        })

        it('a run that has a stretch before and after another run is dated by each stretch\'s own start', () => {
          // run f1 wrote file 41 up to 300 s; run f3 (file 44) is a different conversation; a later run f5 reads file 41 again, then goes on at 9900 s
          put('f5', { sessionId: 'f5', account: 'e@example.test', startedAt: at(9800), rows: [...FIRST, [9900, 'user', 'message', 'and one more thing please'], [9960, 'assistant', 'message', 'done again']] })
          const id = db.conversationForSession('f5')!.conversationId
          expect(id).toBe(fid)
          const rows = db.readMessagesPage({ conversationId: id }, { anchor: 'tail', dir: 'older', limit: 100 })
          expect(dividers(rows)).toEqual([[runIds.f2, -1, at(3600)], [runIds.f5, -1, at(9900)]])
        })
      })

      it('the files are counted once each across the tools that edit them, and a path the app cut short is listed as it was kept', () => {
        const runId = db.insertRun({ sessionId: 'f6', configLabel: 'F6', projectCwd: '/work/delta', provider: 'claude', startedAt: at(12000) })
        const { transcriptId } = db.bindTranscript(runId, fileOf(45), { confidence: 'exact', parserVersion: 3 })
        const longPath = `/work/delta/${'d'.repeat(230)}/z.ts`
        const cut = JSON.stringify({ file_path: longPath.slice(0, 200) })
        const msgs = msgsOf([
          [12000, 'user', 'message', 'edit and write the same file and a long one'],
          [12010, 'assistant', 'tool_call', '', 'Edit', JSON.stringify({ file_path: '/work/delta/src/same.ts' })],
          [12020, 'assistant', 'tool_call', '', 'Write', JSON.stringify({ file_path: '/work/delta/src/same.ts' })],
          [12030, 'assistant', 'tool_call', '', 'MultiEdit', JSON.stringify({ file_path: '/work/delta/src/same.ts' })],
          [12040, 'assistant', 'tool_call', '', 'Edit', cut],
          [12050, 'assistant', 'tool_call', '', 'NotebookEdit', JSON.stringify({ notebook_path: '/work/delta/n.ipynb' })],
          [12060, 'assistant', 'message', 'done'],
        ])
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(45)), facts: {} })
        const d = db.conversationDetail(db.conversationForSession('f6')!.conversationId)!
        expect(d.files).toEqual([{ path: '/work/delta/src/same.ts', count: 3 }, { path: longPath.slice(0, 200), count: 1 }])
        expect(d.facts.nFile).toBe(2)
        expect(d.tools).toEqual([{ name: 'Edit', count: 2 }, { name: 'MultiEdit', count: 1 }, { name: 'NotebookEdit', count: 1 }, { name: 'Write', count: 1 }])
      })
    })

    describe('the facts a live batch brings', () => {
      it('a custom title is kept against an automatic one from a later batch, even a later tail', () => {
        const runId = db.insertRun({ sessionId: 'live1', configLabel: 'L', projectCwd: '/work/alpha', provider: 'claude', startedAt: D0 + 9 * DAY })
        const { transcriptId } = db.bindTranscript(runId, fileOf(40), { confidence: 'exact', parserVersion: 3 })
        const put = (facts: { harnessTitle?: string; titleIsCustom?: boolean }) => db.appendBatch(runId, transcriptId, [], 1, undefined, { fileKey: keyOf(fileOf(40)), facts })
        put({ harnessTitle: 'Auto one', titleIsCustom: false })
        const id = db.conversationForSession('live1')
        const row = () => inspect((raw) => raw.prepare("SELECT harnessTitle, titleIsCustom FROM conversations WHERE convId = (SELECT convId FROM conversation_files WHERE fileKey = ?)").get(keyOf(fileOf(40))))
        expect(id).toBeNull() // no row yet: no span, but the facts have a conversation to live in
        expect(row()).toEqual({ harnessTitle: 'Auto one', titleIsCustom: 0 })
        put({ harnessTitle: 'Mine', titleIsCustom: true })
        put({ harnessTitle: 'Auto two', titleIsCustom: false })
        expect(row()).toEqual({ harnessTitle: 'Mine', titleIsCustom: 1 })
        put({ harnessTitle: 'Mine again', titleIsCustom: true })
        expect(row()).toEqual({ harnessTitle: 'Mine again', titleIsCustom: 1 })
      })
    })

    // LOGS40 pull request 3 (the actions): where a conversation lives (for Resume, Open project folder and the export), its name,
    // the list an Export all walks, and a read from the start of a conversation (the export's first page).
    describe('what the actions read', () => {
      const place = (id: number) => db.conversationPlace(id, keyOf)

      it('where it lives: the title, the folder, the machine, the config it last ran on, the times and its harness files', () => {
        expect(place(conv('r1'))).toEqual({
          conversationId: conv('r1'), provider: 'claude', projectCwd: '/work/alpha', machineId: null, live: false,
          // run 2 wrote the last rows of the conversation, so its config is the last one
          configId: 'cfg-b', summary: null, firstPrompt: PROMPT0, title: PROMPT0,
          firstTs: D0 + 100_010, lastTs: lastOf('r1'),
          // both runs read file 1: one file, once
          files: [{ key: keyOf(fileOf(1)), path: fileOf(1) }],
        })
      })

      it('a run that moved on to another file: each conversation lists only the file it is made of', () => {
        expect(place(conv('r7'))!.files).toEqual([{ key: keyOf(fileOf(7)), path: fileOf(7) }])
        const other = (inspect((raw) => raw.prepare('SELECT convId FROM conversation_files WHERE fileKey = ?').get(keyOf(fileOf(8)))) as { convId: number }).convId
        expect(place(other)!.files).toEqual([{ key: keyOf(fileOf(8)), path: fileOf(8) }])
      })

      it('a conversation that is live says so, and has no config when its run had none', () => {
        expect(place(conv('r4'))).toMatchObject({ live: true, configId: null })
      })

      it('the summary the harness wrote is kept for a start from this', () => {
        const runId = db.insertRun({ sessionId: 'sum1', configLabel: 'S', projectCwd: '/work/zeta', provider: 'claude', startedAt: D0 + 9 * DAY })
        const { transcriptId } = db.bindTranscript(runId, fileOf(50), { confidence: 'exact', parserVersion: 3 })
        const msgs = rowsOf([[9 * DAY + 10, 'user', 'message', 'write the summary of the whole thing for me'], [9 * DAY + 20, 'assistant', 'message', 'here it is']])
        db.appendBatch(runId, transcriptId, msgs, msgs.length, undefined, { fileKey: keyOf(fileOf(50)), facts: { harnessSummary: 'A made-up summary of the work' } })
        expect(place(db.conversationForSession('sum1')!.conversationId)!.summary).toBe('A made-up summary of the work')
      })

      it('none for a conversation that is not there', () => {
        expect(place(999_999)).toBeNull()
      })

      it('Rename: the name is the title (the reader\'s own words come first), an empty one clears it, and it is cut at 200', () => {
        const a = conv('r1')
        expect(db.renameConversation(a, '  My own name  ')).toEqual({ title: 'My own name' })
        expect(place(a)!.title).toBe('My own name')
        expect(db.conversations({ by: 'projects', key: normaliseClaudeFolder('/work/alpha'), limit: 50, now: NOW }).find((r) => r.conversationId === a)!.title).toBe('My own name')
        // empty clears: back to the first prompt
        expect(db.renameConversation(a, '   ')).toEqual({ title: PROMPT0 })
        expect(inspect((raw) => raw.prepare('SELECT name FROM conversations WHERE convId = ?').get(a))).toEqual({ name: null })
        expect(db.renameConversation(a, 'x'.repeat(250))!.title).toHaveLength(200)
        expect(db.renameConversation(999_999, 'nobody')).toBeNull()
      })

      it('the list Export all walks: the conversations a reader sees (with a reply), oldest first, with the title and the first time', () => {
        const list = db.exportList()
        // r7's second conversation has a prompt and no reply: it is in no list, and so not in the export
        const r7Files = inspect((raw) => raw.prepare("SELECT convId FROM conversation_files WHERE fileKey = ?").get(keyOf(fileOf(8)))) as { convId: number }
        expect(list.map((c) => c.conversationId)).not.toContain(r7Files.convId)
        expect(list.map((c) => c.conversationId)).toContain(conv('r1'))
        expect(list.find((c) => c.conversationId === conv('r1'))).toEqual({ conversationId: conv('r1'), title: PROMPT0, firstTs: D0 + 100_010 })
        const firsts = list.map((c) => c.firstTs)
        expect([...firsts].sort((x, y) => x - y)).toEqual(firsts)
      })

      it('the export\'s first page is the start of the conversation; pages after it join to the whole, with no repeat and no gap', () => {
        const a = conv('r1')
        const whole = db.readMessagesPage({ conversationId: a }, { anchor: 'tail', dir: 'older', limit: 100 })
        const first = db.readMessagesPage({ conversationId: a }, { anchor: 'head', dir: 'newer', limit: 3 })
        expect(first.map((r) => [r.runId, r.idx])).toEqual(whole.slice(0, 3).map((r) => [r.runId, r.idx]))
        const got = [...first]
        for (let guard = 0; guard < 20; guard++) {
          const last = got[got.length - 1]
          const next = db.readMessagesPage({ conversationId: a }, { anchor: { runId: last.runId, idx: last.idx }, dir: 'newer', limit: 3 })
          if (next.length === 0) break
          got.push(...next)
        }
        expect(got.map((r) => [r.runId, r.idx, r.kind])).toEqual(whole.map((r) => [r.runId, r.idx, r.kind]))
        expect(db.readMessagesPage({ conversationId: a }, { anchor: 'head', dir: 'older', limit: 3 })).toEqual([])
      })
    })
  })
})

// LOGSDEL40 (characterisation, true of the bundled SQLite and pinned here, not of our code): with no log service, Delete all removes
// transcripts.db first and the -wal / -shm / -journal files after it. If a process holding one of those keeps a -wal in place for a
// moment, the next open of the index must NOT bring the old rows back from it: SQLite drops a WAL it finds beside a database file that
// is empty or missing (pagerOpenWalIfPresent). If an SQLite upgrade ever changes that rule, the order of that delete has to change.
describe('transcripts-db: a stale -wal beside a removed database is dropped, never read back (LOGSDEL40)', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'transcripts-stale-wal-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  const runCount = (dbFile: string): number => {
    const raw = new Database(dbFile)
    try {
      return (raw.prepare('SELECT COUNT(*) AS n FROM runs').get() as { n: number }).n
    } finally {
      raw.close()
    }
  }

  it('opening a new index file beside a copy of the old -wal finds no old rows', () => {
    const dbPath = join(dir, 'transcripts.db')
    const walPath = dbPath + '-wal'
    let db = openTranscriptsDb(dbPath)
    try {
      db.insertRun({ sessionId: 's1', configLabel: 'APP_DEV', provider: 'claude', startedAt: 100 })
      db.insertRun({ sessionId: 's2', configLabel: 'APP_DEV', provider: 'claude', startedAt: 200 })
      // The rows live in the WAL while the connection is open (no checkpoint yet): keep a copy of it, as a holder that survived would.
      const stale = readFileSync(walPath)
      expect(stale.length).toBeGreaterThan(0)
      db.close()
      // The index is deleted: the database file first (the -wal is dropped by the close of the last connection).
      rmSync(dbPath, { force: true })
      rmSync(walPath, { force: true })
      rmSync(dbPath + '-shm', { force: true })
      writeFileSync(walPath, stale)
      expect(existsSync(dbPath)).toBe(false)
      db = openTranscriptsDb(dbPath)
      db.close()
      expect(runCount(dbPath)).toBe(0)
    } finally {
      try { db.close() } catch { /* closed */ }
    }
  })
})
