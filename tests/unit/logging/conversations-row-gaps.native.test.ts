/**
 * Native test: runs whose rows have GAPS in their numbering, as the clean-up of
 * an older index leaves them (it takes rows out and renumbers none).
 *
 * The join rule looks for a new file's first rows in an older conversation with
 * a search over a run's row numbers. In 2.1.3-beta.40 that search never ended
 * when it landed in a gap just before its own upper bound, so the one-time build
 * of the conversation list stopped for good on the first such run, and the
 * worker with it: no list, no indexing, one processor core in use.
 *
 * An endless loop in one thread can't be timed out by the test runner, so the
 * search's own reads are counted here, and the count throws past a limit no
 * search over these few rows can reach.
 *
 * Every row, folder and id here is made up. A fresh tmp dir per test.
 */
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import type { TranscriptsDb, NewMessage } from '../../../src/main/logging/transcripts-db'

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const fileOf = (n: number): string => `/home/dev/projects/alpha/${ID(n)}.jsonl`
const keyOf = (p: string): string => p.split('/').pop()!.replace(/\.jsonl$/, '')
const T = 1_000_000
const READS_MAX = 2_000

/** Twelve rows of a file, 10 ms apart. A newer file repeats rows 4 to 7 of them. */
const OLDER = Array.from({ length: 12 }, (_, i) => ({ ts: T + 100 + i * 10, role: i % 2 ? 'assistant' : 'user', kind: 'message', content: `line ${i} about the settings form` }))
const REPEATED = OLDER.slice(4, 8)
const OWN = [
  { ts: T + 5000, role: 'user', kind: 'message', content: 'now add the tests for the settings form' },
  { ts: T + 5010, role: 'assistant', kind: 'message', content: 'the tests are added' },
]

/** Row numbers for OLDER's rows: each a step of 1 from the last, plus the gap named before it. */
const numbered = (gapBefore: Record<number, number>): NewMessage[] => {
  let idx = -1
  return OLDER.map((r, i) => ({ ...r, idx: (idx += 1 + (gapBefore[i] ?? 0)) }))
}

/** Made-up random gaps, the same on every run (a small generator of its own). */
const randomGaps = (seed: number): Record<number, number> => {
  let x = seed * 2654435761 % 2 ** 32
  const next = (): number => (x = (x * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32
  const out: Record<number, number> = {}
  for (let i = 0; i < OLDER.length; i++) if (next() < 0.5) out[i] = 1 + Math.floor(next() * 90)
  return out
}

describe('conversations over runs with gaps in their row numbers', () => {
  let dir: string
  let db: TranscriptsDb
  let reads = 0
  const prepare = Database.prototype.prepare

  beforeEach(() => {
    reads = 0
    vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (this: InstanceType<typeof Database>, sql: string) {
      const st = prepare.call(this, sql)
      if (/^\s*SELECT idx, ts FROM messages WHERE runId = \? AND idx >= \? AND idx <= \? ORDER BY idx LIMIT 1\s*$/.test(sql)) {
        const get = st.get.bind(st)
        st.get = ((...args: unknown[]) => {
          if (++reads > READS_MAX) throw new Error(`the search read ${READS_MAX} rows and had not ended`)
          return get(...args)
        }) as typeof st.get
      }
      return st
    } as typeof prepare)
    dir = mkdtempSync(join(tmpdir(), 'conversations-gaps-'))
    db = openTranscriptsDb(join(dir, 'transcripts.db'))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    try { db.close() } catch { /* closed by the test */ }
    rmSync(dir, { recursive: true, force: true })
  })

  const deps = { classify: () => 'message', fileKey: keyOf }
  const insertRun = (sessionId: string, at: number): number =>
    db.insertRun({ sessionId, configLabel: 'L', projectCwd: '/work/alpha', accountEmail: 'dev@example.test', provider: 'claude', startedAt: T + at })
  const build = (): ReturnType<TranscriptsDb['buildStep']>[] => {
    const steps = [db.buildStep(4, deps)]
    while (steps[steps.length - 1].state !== 'done') {
      expect(steps.length).toBeLessThan(20)
      steps.push(db.buildStep(4, deps))
    }
    return steps
  }
  const seedBoth = (older: NewMessage[]): void => {
    const a = insertRun('s1', 50)
    db.bindTranscript(a, fileOf(1), { confidence: 'exact', parserVersion: 3 })
    db.appendMessages(a, older)
    db.closeRun('s1', T + 900, 'exited')
    const b = insertRun('s2', 4000)
    db.bindTranscript(b, fileOf(2), { confidence: 'exact', parserVersion: 3 })
    db.appendMessages(b, [...REPEATED, ...OWN].map((r, idx) => ({ ...r, idx })))
    db.closeRun('s2', T + 6000, 'exited')
  }
  /** The one conversation both files make: rows 0 to 11 and the newer file's own two. */
  const expectJoined = (): void => {
    const list = db.conversations({ by: 'machines', key: '', limit: 5 })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ lastTs: T + 5010, nPrompt: 7, nReply: 7 })
  }

  it('the search counts its reads, so a search that never ends fails here and does not hang', () => {
    seedBoth(numbered({}))
    build()
    expect(reads).toBeGreaterThan(0)
    expectJoined()
  })

  const CASES: Array<[string, Record<number, number>]> = [
    ['one wide gap before the repeated rows', { 4: 60 }],
    ['one wide gap inside the repeated rows', { 6: 60 }],
    ['one wide gap after the repeated rows', { 8: 60 }],
    ['a gap before every row', Object.fromEntries(OLDER.map((_, i) => [i, 7]))],
    ['the run starts far from 0', { 0: 500 }],
  ]
  it.each(CASES)('the build ends and joins the two files: %s', (_name, gaps) => {
    seedBoth(numbered(gaps))
    const steps = build()
    expect(steps.flatMap((s) => s.failedRuns ?? [])).toEqual([])
    expect(steps[steps.length - 1].totals).toMatchObject({ conversations: 1, runs: 2, failed: 0 })
    expectJoined()
  })

  // Each of the 60 databases is in memory: made on disk one after another they took 4 to 9
  // seconds on the hosted Windows runners, and once 16, past this file's limit of 15. What
  // the build and the join read does not depend on where the rows are kept. The named cases
  // above and the live case below stay on files.
  it('the build ends and joins the two files for 60 made-up patterns of gaps', () => {
    for (let seed = 1; seed <= 60; seed++) {
      db.close()
      db = openTranscriptsDb(':memory:')
      reads = 0
      seedBoth(numbered(randomGaps(seed)))
      expect(build().flatMap((s) => s.failedRuns ?? []), `pattern ${seed}`).toEqual([])
      expectJoined()
    }
  })

  it('rows stored while a session runs join the older file too', () => {
    for (const [name, gaps] of CASES) {
      db.close()
      db = openTranscriptsDb(join(dir, `live-${CASES.findIndex((c) => c[0] === name)}.db`))
      reads = 0
      build() // nothing stored yet: rows are placed as they come
      const a = insertRun('s1', 50)
      const ta = db.bindTranscript(a, fileOf(1), { confidence: 'exact', parserVersion: 3 }).transcriptId
      db.appendBatch(a, ta, numbered(gaps), 1, undefined, { fileKey: keyOf(fileOf(1)) })
      const b = insertRun('s2', 4000)
      const tb = db.bindTranscript(b, fileOf(2), { confidence: 'exact', parserVersion: 3 }).transcriptId
      db.appendBatch(b, tb, [...REPEATED, ...OWN].map((r, idx) => ({ ...r, idx })), 1, undefined, { fileKey: keyOf(fileOf(2)) })
      expectJoined()
    }
  })
})
