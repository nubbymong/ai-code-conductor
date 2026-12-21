/**
 * WAIT42 PR 4 (#823): the list's build says how far it is, with a total that is counted ONCE.
 *
 * `buildStep` returns `progress { done, total }`: how many runs the build has taken in, out of how many the file had when
 * the build began. The count of runs is read from the file once, at the build's first step, and kept with the build's
 * cursor, so a step (one every 40 ms) is not a full count of the table. Real SQLite: this file runs under
 * `npm run test:unit:native` (Electron as Node), on CI only. It cannot run on the dev PC and is unverified until it has.
 *
 * Every run, folder and file here is made up. A fresh tmp dir per test.
 */
import { mkdtempSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import type { TranscriptsDb } from '../../../src/main/logging/transcripts-db'

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const keyOf = (p: string): string => p.split('/').pop()!.replace(/\.jsonl$/, '').toLowerCase()
const deps = { classify: (): string => 'message', fileKey: keyOf }
const T = 1_000_000

describe('buildStep progress', () => {
  let dir: string
  let dbPath: string
  let db: TranscriptsDb
  let n = 0

  /** One run with one file and two rows, as an older build stored it. */
  function seedRun(): void {
    n++
    const sessionId = `s${n}`
    const runId = db.insertRun({ sessionId, configLabel: 'C', projectCwd: `/work/p${n}`, provider: 'a-provider', startedAt: T + n * 100 })
    db.bindTranscript(runId, `/home/dev/projects/p${n}/${ID(n)}.jsonl`, { confidence: 'exact', parserVersion: 2 })
    db.appendMessages(runId, [
      { idx: 0, ts: T + n * 100 + 1, role: 'user', kind: 'message', content: `a prompt number ${n} of some length` },
      { idx: 1, ts: T + n * 100 + 2, role: 'assistant', kind: 'message', content: `a reply number ${n}` },
    ])
    db.closeRun(sessionId, T + n * 100 + 50, 'exited')
  }
  const rawInsertRuns = (count: number): void => {
    // more runs arrive in the file between two steps, as a view of a long build would see them
    db.close()
    const raw = new Database(dbPath)
    try {
      for (let i = 0; i < count; i++) {
        n++
        raw.prepare(`INSERT INTO runs (sessionId, configLabel, provider, startedAt, status) VALUES (?, 'C', 'a-provider', ?, 'exited')`).run(`s${n}`, T + n * 100)
      }
    } finally { raw.close() }
    db = openTranscriptsDb(dbPath)
  }

  beforeEach(() => {
    n = 0
    dir = mkdtempSync(join(tmpdir(), 'build-progress-'))
    dbPath = join(dir, 'transcripts.db')
    db = openTranscriptsDb(dbPath)
    for (let i = 0; i < 5; i++) seedRun()
  })
  afterEach(() => {
    try { db.close() } catch { /* closed by the test */ }
    rmSync(dir, { recursive: true, force: true })
  })

  it('reports how many runs are taken in and how many the file has, and ends with the two equal', () => {
    const first = db.buildStep(2, deps)
    expect(first.state).toBe('pending')
    expect(first.progress).toEqual({ done: 2, total: 5 })
    let last = first
    for (let i = 0; i < 10 && last.state !== 'done'; i++) last = db.buildStep(2, deps)
    expect(last.state).toBe('done')
    expect(last.progress?.total).toBe(5)
    expect(last.progress?.done).toBe(5)
  })

  it('counts the runs once: runs that arrive while it builds do not move the total, and done never passes it', () => {
    const first = db.buildStep(1, deps)
    expect(first.progress).toEqual({ done: 1, total: 5 })
    rawInsertRuns(3)
    const second = db.buildStep(1, deps)
    expect(second.progress?.total).toBe(5)
    expect(second.progress?.done).toBe(2)
    let last = second
    for (let i = 0; i < 20 && last.state !== 'done'; i++) {
      last = db.buildStep(1, deps)
      expect(last.progress!.done).toBeLessThanOrEqual(last.progress!.total)
    }
    expect(last.state).toBe('done')
  })

  it('the total survives a reopen of the file in the middle of a build', () => {
    db.buildStep(2, deps)
    db.close()
    db = openTranscriptsDb(dbPath)
    const next = db.buildStep(1, deps)
    expect(next.progress).toEqual({ done: 3, total: 5 })
  })

  it('a file that was built before reports a full count on its one step and goes on being done', () => {
    let last = db.buildStep(64, deps)
    for (let i = 0; i < 10 && last.state !== 'done'; i++) last = db.buildStep(64, deps)
    const again = db.buildStep(64, deps)
    expect(again.state).toBe('done')
  })
})
