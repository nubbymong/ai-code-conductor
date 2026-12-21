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
import { createTranscriptsWorker } from '../../../src/main/logging/transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { FromTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'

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

/**
 * WAIT42 PR 4 (#823), the list while it builds (the approved design: "Earlier 215 appears as soon as the list has read it,
 * and its count rises; it opens as it does today"). The rule: while meta('conversations') is not 'done', the list answers
 * the conversations the build has made so far, each group with its count NOW; a count may still rise at the next step (the
 * build goes oldest first, so the older groups fill first and the newest come last). Real SQLite, under Electron as Node.
 */
describe('the list while the build runs', () => {
  let dir: string
  let dbPath: string
  let n = 0

  /** `count` runs, one file and one prompt with its reply each, as an older build stored them (no conversation yet). */
  function seedOlderFile(count: number): void {
    const db = openTranscriptsDb(dbPath)
    try {
      for (let i = 0; i < count; i++) {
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
    } finally { db.close() }
  }

  beforeEach(() => {
    n = 0
    dir = mkdtempSync(join(tmpdir(), 'build-list-'))
    dbPath = join(dir, 'transcripts.db')
  })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('the index answers the groups read so far, with their counts now, a group opens, and the counts rise at the next step', () => {
    seedOlderFile(5)
    const db = openTranscriptsDb(dbPath)
    try {
      // nothing built yet: no group, nothing to open
      expect(db.conversationGroups('recent')).toEqual([])
      db.buildStep(2, deps)
      expect(db.conversationsBuilt()).toBe(false)
      const first = db.conversationGroups('recent')
      expect(first.map((g) => [g.key, g.count])).toEqual([['earlier', 2]])
      // the group opens as it does once built: its rows, newest first, and the head of one of them
      const rows = db.conversations({ by: 'recent', key: 'earlier', limit: 10 })
      expect(rows.map((r) => r.title)).toEqual(['a prompt number 2 of some length', 'a prompt number 1 of some length'])
      expect(db.conversationDetail(rows[0].conversationId)).not.toBeNull()
      db.buildStep(2, deps)
      expect(db.conversationGroups('recent').map((g) => [g.key, g.count])).toEqual([['earlier', 4]])
      // what the delete by age counts stays unknown until the build is done: a count that still rises is not offered to delete by
      expect(db.storage(T + 10_000).ready).toBe(false)
      for (let i = 0; i < 10 && !db.conversationsBuilt(); i++) db.buildStep(2, deps)
      expect(db.conversationGroups('recent').map((g) => [g.key, g.count])).toEqual([['earlier', 5]])
      expect(db.storage(T + 10_000).ready).toBe(true)
    } finally { db.close() }
  })

  it('the worker, stopped in the middle of a build, answers building with the groups read so far, and a rising count on the next read', () => {
    seedOlderFile(100)
    const fake = new FakeTranscriptsWorkerTransport()
    const out: FromTranscriptsWorker[] = []
    fake.onMessage((m) => out.push(m))
    const worker = createTranscriptsWorker(fake.asWorkerSide())
    try {
      fake.post({ type: 'open', dbPath })
      expect(out.some((m) => m.type === 'ready')).toBe(true)
      let id = 0
      const groupsNow = (): { building: boolean; done?: number; total?: number; groups: Array<{ key: string; count: number }> } => {
        id++
        fake.post({ type: 'query', id, kind: 'conversation-groups', args: { by: 'recent' } })
        const res = out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] } | undefined
        expect(res, `the answer to query ${id}`).toBeDefined()
        return res!.rows[0] as { building: boolean; done?: number; total?: number; groups: Array<{ key: string; count: number }> }
      }
      // one step of the build (at most 64 runs of the 100): the test calls it, as the worker's own turn would
      worker.buildStepNow()
      const first = groupsNow()
      expect(first.building).toBe(true)
      expect(first.total).toBe(100)
      expect(first.groups).toHaveLength(1)
      expect(first.groups[0].key).toBe('earlier')
      expect(first.groups[0].count).toBeGreaterThan(0)
      expect(first.groups[0].count).toBeLessThan(100)
      expect(first.groups[0].count).toBe(first.done) // two rows a run: no conversation joins another (the join rule reads three)
      // the group opens while the build runs
      id++
      fake.post({ type: 'query', id, kind: 'conversations', args: { by: 'recent', key: 'earlier', limit: 10 } })
      const opened = out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }
      expect(opened.rows).toHaveLength(Math.min(10, first.groups[0].count))
      // the next step: still building, the same group, a higher count
      worker.buildStepNow()
      const second = groupsNow()
      expect(second.building).toBe(true)
      expect(second.groups.map((g) => g.key)).toEqual(['earlier'])
      expect(second.groups[0].count).toBeGreaterThan(first.groups[0].count)
      // built: the whole list, and no count of the build
      for (let i = 0; i < 10 && groupsNow().building; i++) worker.buildStepNow()
      const built = groupsNow()
      expect(built.building).toBe(false)
      expect(built.done).toBeUndefined()
      expect(built.groups).toEqual([expect.objectContaining({ key: 'earlier', count: 100 })])
    } finally { worker.stop() }
  })
})
