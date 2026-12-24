/**
 * 2.1.3-beta.40 (FRZ40 PR 4): the index's event count is kept, not counted again.
 *
 * The usage worker posts `index-complete` after every pass with `eventCount()`,
 * which used to run `SELECT COUNT(*) FROM tk_events`: a walk of a whole index
 * (23,719 pages, 97 MB, for 4.5 million rows on one install), about one every
 * 2.5 s while the Tokenomics page was open. Now the number is counted ONCE
 * (the first time it is asked for), moved by the rows a committed transaction
 * inserted, and counted again only after a delete or a write that rolled back.
 *
 * Every case over both shapes of the store (TKST43): the old table and the
 * compact one.
 *
 * Host-safe: an in-memory or temp-folder database, no process, no real folder
 * outside the temp one. The COUNT statement is observed by wrapping the one
 * prepared statement, so the test counts its runs without changing the query.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { openTkDb as openTkDbRaw } from '../../../src/main/tokenomics/tk-db'
import type { TkEvent } from '../../../src/main/tokenomics/tk-types'

const T0 = Date.UTC(2026, 5, 1, 10, 0, 0)
const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }

const ev = (i: number, over: Partial<TkEvent & { configId: string }> = {}): TkEvent & { configId: string } => ({
  dedupKey: `c:m${i}:r${i}`, sessionId: 's1', provider: 'claude' as never, model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8',
  ts: T0 + i * 60_000, cwd: 'F:\\proj', inTok: 10, outTok: 20, cacheReadTok: 5, cacheCreateTok: 3, configId: 'a', ...over,
})
/** An event of another session, so a delete can single it out. */
const otherEv = (i: number): TkEvent & { configId: string } => ev(i, { dedupKey: `o:m${i}:r${i}`, sessionId: 'other' })
const cursor = (p: string) => ({ path: p, size: 10, mtime: T0, lastOffset: 10, lastIngestedAt: T0, scannedTo: 10 })

/** How many times the one COUNT statement over the stored turns ran: the old
 *  table's, or the compact one's. */
const countRuns = { n: 0 }
const isTheCount = (sql: string): boolean => /SELECT COUNT\(\*\) AS n FROM tk_(events|turns)\b/.test(sql)

describe.each(['old', 'compact'])('tk-db keeps the event count (%s shape)', (which) => {
  let tmp: string
  let opened: ReturnType<typeof openTkDbRaw>[]
  const openTkDb = (p: string) => {
    const db = openTkDbRaw(p)
    opened.push(db)
    if (which === 'compact') while (!db.compactStep(() => true).finished) { /* to the end */ }
    return db
  }
  /** Takes a session's turns out of the table they are stored in. */
  const deleteSql = which === 'compact'
    ? "DELETE FROM tk_turns WHERE sessionId = (SELECT id FROM tk_text WHERE s = 'other')"
    : "DELETE FROM tk_events WHERE sessionId = 'other'"
  /** A COUNT the test makes itself, phrased so the wrapper does not take it for the app's own. */
  const realCount = (db: ReturnType<typeof openTkDbRaw>): number => Number((db.raw.prepare('SELECT count(1) AS c FROM tk_events').get() as { c: number | bigint }).c)

  beforeEach(() => {
    tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tkcount-')))
    opened = []
    countRuns.n = 0
    const realPrepare = Database.prototype.prepare
    vi.spyOn(Database.prototype, 'prepare').mockImplementation(function (this: unknown, sql: string) {
      const stmt = realPrepare.call(this, sql) as { get: (...a: unknown[]) => unknown }
      if (isTheCount(sql)) {
        const get = stmt.get.bind(stmt)
        stmt.get = (...a: unknown[]) => { countRuns.n++; return get(...a) }
      }
      return stmt
    } as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    for (const db of opened) { try { db.close() } catch { /* already closed */ } }
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('1,000 calls run the COUNT statement once', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev(1), ev(2), ev(3)])
    for (let i = 0; i < 1000; i++) expect(db.eventCount()).toBe(3)
    expect(countRuns.n).toBe(1)
  })

  it('an insert, a duplicate and a mixed batch keep the count equal to a real COUNT(*), with no second COUNT', () => {
    const db = openTkDb(':memory:')
    expect(db.eventCount()).toBe(0)
    expect(db.insertEvents([ev(1), ev(2)])).toBe(2)
    expect(db.eventCount()).toBe(2)
    // The same two again are not counted; one new one is.
    expect(db.insertEvents([ev(1), ev(2), ev(3)])).toBe(1)
    expect(db.eventCount()).toBe(3)
    // Two equal keys in one batch count once.
    expect(db.insertEvents([ev(4), ev(4)])).toBe(1)
    expect(db.eventCount()).toBe(realCount(db))
    expect(db.eventCount()).toBe(4)
    expect(countRuns.n).toBe(1)
  })

  it('the transaction that carries a cursor moves the count the same way', () => {
    const db = openTkDb(':memory:')
    expect(db.eventCount()).toBe(0)
    expect(db.insertEventsWithCursor([ev(1), ev(2)], cursor('C:/a.jsonl'))).toBe(2)
    expect(db.eventCount()).toBe(2)
    expect(db.insertEventsWithCursor([ev(2), ev(3)], cursor('C:/a.jsonl'))).toBe(1)
    expect(db.eventCount()).toBe(realCount(db))
    expect(db.eventCount()).toBe(3)
    expect(countRuns.n).toBe(1)
  })

  it('a write that rolled back leaves the count equal to a real COUNT(*)', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev(1)])
    expect(db.eventCount()).toBe(1)
    // The second event is missing a field its upserts bind: the batch throws after the first was inserted.
    const broken = { ...ev(3) } as Record<string, unknown>
    delete broken.model
    expect(() => db.insertEvents([ev(2), broken as never])).toThrow()
    expect(realCount(db)).toBe(1)
    expect(db.eventCount()).toBe(1)
    // The same through the cursor transaction: the cursor row is refused after the rows went in.
    expect(() => db.insertEventsWithCursor([ev(5)], { ...cursor('C:/b.jsonl'), size: undefined as never })).toThrow()
    expect(realCount(db)).toBe(1)
    expect(db.eventCount()).toBe(1)
    // And it still moves with a good write after the bad ones.
    db.insertEvents([ev(6)])
    expect(db.eventCount()).toBe(2)
    expect(db.eventCount()).toBe(realCount(db))
  })

  it('any delete on the connection makes the next ask count again, whoever wrote it', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev(1), ev(2), ev(3), otherEv(4)])
    expect(db.eventCount()).toBe(4)
    expect(countRuns.n).toBe(1)
    db.raw.prepare(deleteSql).run()
    expect(db.eventCount()).toBe(3)
    expect(db.eventCount()).toBe(realCount(db))
    expect(countRuns.n).toBe(2)
    // And it moves again with the next insert, with no further COUNT.
    db.insertEvents([ev(9)])
    expect(db.eventCount()).toBe(4)
    expect(countRuns.n).toBe(2)
  })

  it('the rebuild takes its total from the kept count', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev(1), ev(2), ev(3)])
    expect(db.eventCount()).toBe(3)
    expect(countRuns.n).toBe(1)
    db.beginRollupRebuild()
    const step = db.stepRollupRebuild(2)
    expect(step.total).toBe(3)
    expect(countRuns.n).toBe(1)
    let guard = 0
    while (!db.stepRollupRebuild(2).finished && guard++ < 10) { /* step */ }
    expect(db.eventCount()).toBe(realCount(db))
    expect(countRuns.n).toBe(1)
  })

  it('a second open of the same file counts again', () => {
    const p = path.join(tmp, 'tk.db')
    const first = openTkDb(p)
    first.insertEvents([ev(1), ev(2)])
    expect(first.eventCount()).toBe(2)
    first.close()
    const second = openTkDb(p)
    expect(second.eventCount()).toBe(2)
    expect(countRuns.n).toBe(2)
    second.insertEvents([ev(3)])
    expect(second.eventCount()).toBe(3)
    expect(countRuns.n).toBe(2)
  })
})
