/**
 * WAIT42 PR 4 (#823): the list's build says how far it is, with a total that is counted ONCE.
 *
 * `buildStep` returns `progress { done, total }`: how many runs the build has taken in, out of how many the file had when
 * the build began. The count of runs is read from the file once, at the build's first step, and kept with the build's
 * cursor, so a step (one every 40 ms) is not a full count of the table. Real SQLite: CI runs this file under
 * `npm run test:unit:native` (Electron as Node). It was also run on the development PC under plain Node with the repository's
 * own native config (`vitest.native.config.ts`), where better-sqlite3 loads (Electron's Node and that Node share one ABI).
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

/**
 * WAIT42 PR 4 (#823), a delete while the list builds. Since the list opens while the one-time build runs, a conversation can
 * be deleted before the build has taken in every run that belongs to it: a later run on the same file, and a file that carries
 * it on (a resumed copy that replays its rows). The delete has to stick, and no more than that: what the build reaches
 * afterwards of that conversation is deleted only as far as it EXISTED when the delete was made (the rows this PC had stored by
 * then, whatever the times in the transcript say). Rows written after the delete stay and form a conversation of their own,
 * as work done after a delete made once the build is done does. A delete after the build leaves no record, and a session that
 * is still running when the build reaches it is never taken. Real SQLite, under Electron as Node.
 */
describe('a delete while the build runs', () => {
  let dir: string
  let dbPath: string
  let db: TranscriptsDb
  const sessions: Record<string, number> = {}

  const FILE_A = `/home/dev/projects/alpha/${ID(101)}.jsonl`
  const FILE_B = `/home/dev/projects/alpha/${ID(102)}.jsonl`
  const FILE_C = `/home/dev/projects/beta/${ID(103)}.jsonl`
  type Row = [number, string, string] // [ts after T, role, content]
  const PROMPT = 'Please add a login form to the settings page now'
  const RUN1: Row[] = [[10, 'user', PROMPT], [20, 'assistant', 'Sure, I will add it'], [30, 'user', 'ok thanks'], [40, 'assistant', 'welcome']]
  const RUN2: Row[] = [[2010, 'user', 'now add tests for it please thanks'], [2020, 'assistant', 'added the tests']]
  // the carried-on file replays every row of run 1 at its own times, then adds two of its own
  const RUN3: Row[] = [...RUN1, [3010, 'user', 'continue with the docs for the form component'], [3020, 'assistant', 'docs written']]
  const RUN4: Row[] = [[4010, 'user', 'a separate topic about the caching layer please'], [4020, 'assistant', 'ok caching']]

  /** One run on one file, as an older build stored it (no conversation yet). */
  function seedRunOn(name: string, file: string, cwd: string, startedAt: number, list: Row[], status = 'exited'): number {
    const sessionId = `s-${name}`
    const runId = db.insertRun({ sessionId, configLabel: 'C', projectCwd: cwd, provider: 'a-provider', startedAt: T + startedAt })
    db.bindTranscript(runId, file, { confidence: 'exact', parserVersion: 2 })
    db.appendMessages(runId, list.map(([ts, role, content], idx) => ({ idx, ts: T + ts, role, kind: 'message', content })))
    if (status !== 'running') db.closeRun(sessionId, T + startedAt + 900, status)
    sessions[name] = runId
    return runId
  }
  const inspect = <V>(fn: (raw: InstanceType<typeof Database>) => V): V => {
    const raw = new Database(dbPath)
    try { return fn(raw) } finally { raw.close() }
  }
  const rowsOf = (runId: number): number => inspect((raw) => (raw.prepare('SELECT COUNT(*) AS c FROM messages WHERE runId = ?').get(runId) as { c: number }).c)
  /** What the build keeps of a delete made while it runs (a file with no such table keeps none). */
  const record = (): { files: number; rows: number } => inspect((raw) => {
    const count = (table: string): number => {
      try { return (raw.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c } catch { return 0 }
    }
    return { files: count('build_deleted_files'), rows: count('build_deleted_rows') }
  })
  const finish = (): void => {
    let last = db.buildStep(1, deps)
    for (let i = 0; i < 40 && last.state !== 'done'; i++) last = db.buildStep(1, deps)
    expect(last.state).toBe('done')
  }
  const groupCounts = (): Array<[string, number]> => db.conversationGroups('recent').map((g) => [g.key, g.count])
  const idOfFile = (file: string): number | undefined => inspect((raw) => (raw.prepare('SELECT convId FROM conversation_files WHERE fileKey = ?').get(keyOf(file)) as { convId: number } | undefined)?.convId)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'build-delete-'))
    dbPath = join(dir, 'transcripts.db')
    db = openTranscriptsDb(dbPath)
    seedRunOn('r1', FILE_A, '/work/alpha', 100, RUN1)
    seedRunOn('r2', FILE_A, '/work/alpha', 2000, RUN2)
    seedRunOn('r3', FILE_B, '/work/alpha', 3000, RUN3)
    seedRunOn('r4', FILE_C, '/work/beta', 4000, RUN4)
  })
  afterEach(() => {
    try { db.close() } catch { /* closed by the test */ }
    rmSync(dir, { recursive: true, force: true })
  })

  it('a conversation deleted mid-build stays deleted: a later run on its file and a file that carries it on do not bring it back', () => {
    db.buildStep(1, deps)
    const shown = db.conversationGroups('recent')
    expect(shown.map((g) => g.count)).toEqual([1])
    const convId = idOfFile(FILE_A)!
    expect(db.deleteConversation(convId)).toMatchObject({ deleted: true })
    expect(groupCounts()).toEqual([])
    // the build goes on to the later run on the same file, to the file that replays it, and to a conversation of its own
    finish()
    expect(groupCounts()).toEqual([['earlier', 1]])
    expect(db.conversations({ by: 'recent', key: 'earlier', limit: 10 }).map((r) => r.title)).toEqual(['a separate topic about the caching layer please'])
    expect(idOfFile(FILE_A)).toBeUndefined()
    expect(idOfFile(FILE_B)).toBeUndefined()
    expect(idOfFile(FILE_C)).toBeDefined()
    // what it had left is deleted as the delete would have taken it: the rows, and the runs they leave empty
    for (const name of ['r1', 'r2', 'r3']) expect(rowsOf(sessions[name]), name).toBe(0)
    expect(rowsOf(sessions.r4)).toBe(2)
  })

  it('the delete holds across a reopen of the file in the middle of the build, and the record is gone when the build is done', () => {
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    expect(record().files).toBeGreaterThan(0)
    expect(record().rows).toBeGreaterThan(0)
    db.close()
    db = openTranscriptsDb(dbPath)
    db.buildStep(1, deps)
    expect(groupCounts()).toEqual([])
    finish()
    expect(groupCounts()).toEqual([['earlier', 1]])
    expect(record()).toEqual({ files: 0, rows: 0 })
  })

  it('a delete after the build leaves no record', () => {
    finish()
    const before = db.conversationGroups('recent')
    expect(before.map((g) => g.count)).toEqual([2])
    const convId = idOfFile(FILE_A)!
    expect(db.deleteConversation(convId)).toMatchObject({ deleted: true })
    expect(record()).toEqual({ files: 0, rows: 0 })
    expect(groupCounts()).toEqual([['earlier', 1]])
  })

  it('a session that is running when the build reaches it is kept whole, the rows it had at the delete too', () => {
    // a session that was already writing to the file when its conversation was deleted, and is still going
    const live = seedRunOn('live', FILE_A, '/work/alpha', 5000, [[5010, 'user', 'a prompt of a session that is still going'], [5020, 'assistant', 'and its reply so far']], 'running')
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    finish()
    expect(rowsOf(live)).toBe(2)
    expect(idOfFile(FILE_A)).toBeDefined()
    // the running session is a group of its own (the live ones first), the other conversation is the one that was not deleted
    expect(groupCounts().reduce((sum, [, count]) => sum + count, 0)).toBe(2)
  })

  it('a file whose kept record has no mark (the shape an earlier build of this work made) opens, and its file is taken whole', () => {
    db.close()
    const raw = new Database(dbPath)
    try {
      raw.exec(`
        DROP TABLE build_deleted_files; DROP TABLE build_deleted_rows;
        CREATE TABLE build_deleted_files (fileKey TEXT PRIMARY KEY);
        CREATE TABLE build_deleted_rows (provider TEXT NOT NULL, projectKey TEXT NOT NULL, rkey TEXT NOT NULL, hash TEXT NOT NULL, isText INTEGER NOT NULL);
      `)
      raw.prepare('INSERT INTO build_deleted_files (fileKey) VALUES (?)').run(keyOf(FILE_A))
    } finally { raw.close() }
    db = openTranscriptsDb(dbPath)
    finish()
    for (const name of ['r1', 'r2']) expect(rowsOf(sessions[name]), name).toBe(0)
    expect(rowsOf(sessions.r4)).toBe(2)
  })

  const titles = (): string[] => db.conversations({ by: 'recent', key: 'earlier', limit: 10 }).map((r) => r.title)
  const LATER_PROMPT = 'a prompt written after the delete, on the same file'
  const LATER: Row[] = [[5110, 'user', LATER_PROMPT], [5120, 'assistant', 'and the reply to it']]

  it('a run that was running at the delete and ended before the build reached it: its rows from before go, the rows after stay', () => {
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, [[5010, 'user', 'a prompt written before the delete'], [5020, 'assistant', 'a reply written before the delete']], 'running')
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    // the session goes on writing to its file after the delete, then ends
    db.appendMessages(r5, LATER.map(([ts, role, content], i) => ({ idx: 2 + i, ts: T + ts, role, kind: 'message', content })))
    db.closeRun('s-r5', T + 5200, 'exited')
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([LATER_PROMPT, 'a separate topic about the caching layer please'])
    for (const name of ['r1', 'r2', 'r3']) expect(rowsOf(sessions[name]), name).toBe(0)
  })

  it('a run that started on the deleted file after the delete and ended before the build reached it keeps all its rows', () => {
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, LATER)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([LATER_PROMPT, 'a separate topic about the caching layer please'])
    expect(titles().join('|')).not.toContain('login form')
    for (const name of ['r1', 'r2', 'r3']) expect(rowsOf(sessions[name]), name).toBe(0)
  })

  it('what is kept is what this PC stored after the delete, not what the transcript says the time was (a remote machine\'s clock)', () => {
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    // a remote machine whose clock is behind: its rows are stamped earlier than the conversation's own rows were, and arrive after the delete
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, [[1, 'user', 'a prompt stamped by a clock that is behind'], [2, 'assistant', 'its reply, stamped the same way']])
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual(['a separate topic about the caching layer please', 'a prompt stamped by a clock that is behind'])
  })

  /** Every read of the kept fingerprints that a statement makes with `all`, while `stop` has not been called (better-sqlite3 gives
   *  every statement the one prototype, so a spy there sees the statements the db prepared at open). */
  const watchFingerprintReads = (): { reads: string[]; stop: () => void } => {
    const probe = new Database(':memory:')
    const proto = Object.getPrototypeOf(probe.prepare('SELECT 1')) as { all: (...args: unknown[]) => unknown }
    probe.close()
    const original = proto.all
    const reads: string[] = []
    proto.all = function (this: { source: string }, ...args: unknown[]): unknown {
      if (this.source.includes('FROM build_deleted_rows')) reads.push(this.source)
      return original.apply(this, args)
    }
    return { reads, stop: () => { proto.all = original } }
  }

  it('a build that has seen no delete never reads the kept fingerprints of a file it places', () => {
    const watch = watchFingerprintReads()
    try {
      finish()
      expect(watch.reads).toEqual([])
    } finally { watch.stop() }
  })

  it('a build that has seen a delete reads them for each new file (so the count above is not an empty watch)', () => {
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    const watch = watchFingerprintReads()
    try {
      finish()
      expect(watch.reads.length).toBeGreaterThan(0)
    } finally { watch.stop() }
  })

  it('a later run that is taken from a kept file is kept as a fingerprint too: a fork that replays both runs is found, not listed again', () => {
    const FILE_E = `/home/dev/projects/gamma/${ID(105)}.jsonl`
    const FILE_F = `/home/dev/projects/gamma/${ID(106)}.jsonl`
    const E1: Row[] = [[6010, 'user', 'a gamma prompt about the export of the report'], [6020, 'assistant', 'the export is added']]
    const E2: Row[] = [[7010, 'user', 'a second gamma prompt about the report footer'], [7020, 'assistant', 'the footer is added']]
    seedRunOn('e1', FILE_E, '/work/gamma', 6000, E1)
    seedRunOn('e2', FILE_E, '/work/gamma', 7000, E2)
    // a fork of the file that replays both runs at their own times
    const f1 = seedRunOn('f1', FILE_F, '/work/gamma', 8000, [...E1, ...E2])
    // the build has taken in the four older runs and the first run on the file, whose two rows are too few to carry a join alone
    db.buildStep(5, deps)
    expect(db.deleteConversation(idOfFile(FILE_E)!)).toMatchObject({ deleted: true })
    finish()
    expect(rowsOf(sessions.e2)).toBe(0)
    expect(rowsOf(f1)).toBe(0)
    expect(idOfFile(FILE_F)).toBeUndefined()
    expect(titles().join('|')).not.toContain('gamma')
    expect(groupCounts()).toEqual([['earlier', 2]])
  })

  it('the mark is read after the delete\'s own rows are gone: a run stored after it is given the ids those rows held, and is kept', () => {
    // the conversation that holds the highest ids is deleted: the next rows stored take the ids it had
    db.buildStep(4, deps)
    expect(db.deleteConversation(idOfFile(FILE_C)!)).toMatchObject({ deleted: true })
    const r5 = seedRunOn('r5', FILE_C, '/work/beta', 5000, LATER)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toContain(LATER_PROMPT)
  })

  it('a replay that arrives after the delete is not a carrier: the rows its file already held, unrelated to the deleted conversation, stay', () => {
    const FILE_D = `/home/dev/projects/alpha/${ID(104)}.jsonl`
    const OWN: Row[] = [[3510, 'user', 'an unrelated prompt about the build pipeline'], [3520, 'assistant', 'the pipeline is described'], [3530, 'user', 'and one more question about caching']]
    const r6 = seedRunOn('r6', FILE_D, '/work/alpha', 3500, OWN, 'running')
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    // after the delete the session replays the deleted conversation's rows (a resume of it), then ends
    db.appendMessages(r6, RUN1.map(([ts, role, content], i) => ({ idx: OWN.length + i, ts: T + ts, role, kind: 'message', content })))
    db.closeRun('s-r6', T + 5200, 'exited')
    finish()
    expect(rowsOf(r6)).toBe(OWN.length + RUN1.length)
  })

  it('a file that carries the conversation on and was still being written at the delete: the replay goes, what it wrote after stays', () => {
    const FILE_D = `/home/dev/projects/alpha/${ID(104)}.jsonl`
    // a resumed copy that replays the first run's rows (the carrier), still running at the delete
    const r6 = seedRunOn('r6', FILE_D, '/work/alpha', 3500, RUN1, 'running')
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    db.appendMessages(r6, LATER.map(([ts, role, content], i) => ({ idx: RUN1.length + i, ts: T + ts, role, kind: 'message', content })))
    db.closeRun('s-r6', T + 5200, 'exited')
    finish()
    expect(rowsOf(r6)).toBe(2)
    expect(titles()).toEqual([LATER_PROMPT, 'a separate topic about the caching layer please'])
    expect(titles().join('|')).not.toContain('login form')
    expect(idOfFile(FILE_D)).toBeDefined()
  })

  /*
   * messages.id has no AUTOINCREMENT: a row stored now gets the highest id left, plus one. So when the build deletes rows (its own
   * take of a deleted file, a second delete, Delete all, the clean-up) and they were the highest ones, the ids they held are given
   * out again, and work written after the delete reads as older than the delete's mark and would be taken. The mark is therefore
   * lowered to the highest id left after every such delete, which keeps what is below it true: every row that existed at the
   * delete and is still there is at or below it, and every row stored later is above it.
   */
  const LAST: Row[] = [[6010, 'user', 'a prompt on the deleted file, stored after every other run'], [6020, 'assistant', 'and its reply']]
  const AFTER_TAKE: Row[] = [[7110, 'user', 'a prompt written after the build took the last run'], [7120, 'assistant', 'its reply, on the same file']]
  const AFTER_TAKE_PROMPT = AFTER_TAKE[0][2]
  const asRows = (list: Row[], from = 0): Array<{ idx: number; ts: number; role: string; kind: string; content: string }> =>
    list.map(([ts, role, content], i) => ({ idx: from + i, ts: T + ts, role, kind: 'message', content }))
  /** The second delete of the highest rows: the first conversation is deleted, the build goes on, the conversation that holds the
   *  highest ids is deleted too, and nothing is left, so the next row stored is given id 1 again. */
  const deleteTwiceLeavingNothing = (): void => {
    db.buildStep(1, deps) // run 1: the conversation on the first file
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    db.buildStep(3, deps) // runs 2 and 3 are taken, run 4 is built as a conversation of its own, which holds the highest ids
    expect(db.deleteConversation(idOfFile(FILE_C)!)).toMatchObject({ deleted: true })
  }

  it('the build\'s own take of the highest rows hands their ids out again: a run that starts after the take is kept', () => {
    // a later run on the deleted file, stored after every other run, holds the highest ids
    const last = seedRunOn('last', FILE_A, '/work/alpha', 6000, LAST)
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    // the build takes runs 2, 3, 4 and then that run, and nothing was stored in between
    for (let i = 0; i < 4; i++) db.buildStep(1, deps)
    expect(rowsOf(last)).toBe(0)
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 7000, AFTER_TAKE)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([AFTER_TAKE_PROMPT, 'a separate topic about the caching layer please'])
    expect(titles().join('|')).not.toContain('login form')
  })

  it('the same, for a restored session that was idle at the delete and writes after the take', () => {
    const last = seedRunOn('last', FILE_A, '/work/alpha', 6000, LAST)
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 7000, [], 'running')
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    for (let i = 0; i < 4; i++) db.buildStep(1, deps)
    expect(rowsOf(last)).toBe(0)
    db.appendMessages(r5, asRows(AFTER_TAKE))
    db.closeRun('s-r5', T + 7900, 'exited')
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([AFTER_TAKE_PROMPT, 'a separate topic about the caching layer please'])
  })

  it('a second delete of the highest rows hands their ids out again: a run written after it on the first deleted file is kept', () => {
    deleteTwiceLeavingNothing()
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, LATER)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([LATER_PROMPT])
  })

  it('the same for the fingerprints: a replay of the first conversation written after the second delete is not a carrier of it', () => {
    deleteTwiceLeavingNothing()
    const FILE_D = `/home/dev/projects/alpha/${ID(104)}.jsonl`
    const r5 = seedRunOn('r5', FILE_D, '/work/alpha', 5000, RUN1)
    finish()
    expect(rowsOf(r5)).toBe(RUN1.length)
    expect(idOfFile(FILE_D)).toBeDefined()
  })

  it('Delete all while the list builds hands the highest ids out again too: a run written after it is kept', () => {
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    db.buildStep(3, deps)
    expect(db.clearAll().deletedMessages).toBeGreaterThan(0)
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, LATER)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toEqual([LATER_PROMPT])
  })

  it('the clean-up of empty rows, run while the list builds, hands the highest ids out again too: a run written after it is kept', () => {
    // two empty rows of no kind, stored after everything, as an older build left them, with the one-time clean-up pending over them
    db.appendMessages(sessions.r4, [
      { idx: 2, ts: T + 4030, role: 'assistant', kind: 'unknown', content: '' },
      { idx: 3, ts: T + 4040, role: 'assistant', kind: 'unknown', content: '' },
    ])
    db.close()
    const raw = new Database(dbPath)
    try {
      raw.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('cleanup', 'pending')`).run()
      raw.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('cleanupCursor', '1000')`).run()
    } finally { raw.close() }
    db = openTranscriptsDb(dbPath)
    db.buildStep(1, deps)
    expect(db.deleteConversation(idOfFile(FILE_A)!)).toMatchObject({ deleted: true })
    expect(db.cleanupStep(5000)).toMatchObject({ removed: 2 })
    const r5 = seedRunOn('r5', FILE_A, '/work/alpha', 5000, LATER)
    finish()
    expect(rowsOf(r5)).toBe(2)
    expect(titles()).toContain(LATER_PROMPT)
  })

  it('a record with no mark is not lowered by a delete of rows: it stays taken whole, what is stored later on its file too', () => {
    db.close()
    const raw = new Database(dbPath)
    try {
      raw.exec(`
        DROP TABLE build_deleted_files; DROP TABLE build_deleted_rows;
        CREATE TABLE build_deleted_files (fileKey TEXT PRIMARY KEY);
        CREATE TABLE build_deleted_rows (provider TEXT NOT NULL, projectKey TEXT NOT NULL, rkey TEXT NOT NULL, hash TEXT NOT NULL, isText INTEGER NOT NULL);
      `)
      raw.prepare('INSERT INTO build_deleted_files (fileKey) VALUES (?)').run(keyOf(FILE_A))
    } finally { raw.close() }
    db = openTranscriptsDb(dbPath)
    db.buildStep(1, deps) // run 1 is taken whole: rows go, and the lowering of marks that follows leaves this record as it is
    expect(rowsOf(sessions.r1)).toBe(0)
    const late = seedRunOn('late', FILE_A, '/work/alpha', 5000, LATER)
    finish()
    expect(rowsOf(late)).toBe(0)
    expect(rowsOf(sessions.r2)).toBe(0)
    expect(rowsOf(sessions.r4)).toBe(2)
  })
})
