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
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import type { TkEvent } from '../../../src/main/tokenomics/tk-types'

const T0 = Date.UTC(2026, 5, 1, 10, 0, 0)
const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 }, 'gpt-5.5': { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } }

const ev = (i: number, over: Partial<TkEvent & { configId: string }> = {}): TkEvent & { configId: string } => ({
  dedupKey: `c:m${i}:r${i}`, sessionId: 's1', provider: 'claude' as never, model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8',
  ts: T0 + i * 60_000, cwd: 'F:\\proj', inTok: 10, outTok: 20, cacheReadTok: 5, cacheCreateTok: 3, configId: 'a', ...over,
})
const codexEv = (i: number): TkEvent & { configId: string } => ev(i, { dedupKey: `x:cx:${i}`, sessionId: 'cx', provider: 'codex' as never, model: 'gpt-5.5', priceModel: 'gpt-5.5' })
const cursor = (p: string) => ({ path: p, size: 10, mtime: T0, lastOffset: 10, lastIngestedAt: T0, scannedTo: 10 })

/** How many times the one COUNT statement over tk_events ran. */
const countRuns = { n: 0 }
const isTheCount = (sql: string): boolean => /SELECT COUNT\(\*\) AS n FROM tk_events\b/.test(sql)

describe('tk-db keeps the event count', () => {
  let tmp: string
  let opened: ReturnType<typeof openTkDbRaw>[]
  const openTkDb = (p: string) => { const db = openTkDbRaw(p); opened.push(db); return db }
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

  it('the one-off re-index leaves the count equal to a real COUNT(*)', () => {
    const p = path.join(tmp, 'tk.db')
    const first = openTkDb(p)
    first.raw.prepare('DELETE FROM tk_meta WHERE key = ?').run('codexReindex307')
    first.insertEventsWithCursor([ev(1), ev(2)], cursor('C:/gone/claude-old.jsonl'))
    first.insertEventsWithCursor([codexEv(1), codexEv(2), codexEv(3)], cursor('C:/codex/sessions/2026/rollout-2026-06-01T10-00-00-abc.jsonl'))
    first.setMeta('firstIndexComplete', '1')
    expect(first.eventCount()).toBe(5)
    first.close()
    // The re-index runs at this open and deletes the three Codex rows.
    const second = openTkDb(p)
    expect(second.eventCount()).toBe(2)
    expect(second.eventCount()).toBe(realCount(second))
  })

  it('any delete on the connection makes the next ask count again, whoever wrote it', () => {
    const db = openTkDb(':memory:')
    db.insertEvents([ev(1), ev(2), ev(3), codexEv(4)])
    expect(db.eventCount()).toBe(4)
    expect(countRuns.n).toBe(1)
    db.raw.prepare("DELETE FROM tk_events WHERE provider = 'codex'").run()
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

describe('the usage worker does not count the index after every pass', () => {
  let tmp: string
  let worker: { stop: () => void } | null = null
  beforeEach(() => {
    tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tkcountw-')))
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
    try { worker?.stop() } catch { /* already stopped */ }
    worker = null
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('100 passes with nothing new run the COUNT statement once', async () => {
    const claudeDir = path.join(tmp, 'claude')
    fs.mkdirSync(path.join(claudeDir, 'F--proj'), { recursive: true })
    fs.writeFileSync(path.join(claudeDir, 'F--proj', 's1.jsonl'), [
      { type: 'user', cwd: 'F:\\proj', sessionId: 's1' },
      { type: 'assistant', timestamp: '2026-06-01T10:00:00Z', sessionId: 's1', requestId: 'r1',
        message: { id: 'm1', model: 'claude-opus-4-8', usage: { input_tokens: 1000, output_tokens: 0 } } },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n')
    const fake = new FakeTkWorkerTransport()
    const msgs: FromTkWorker[] = []
    fake.onMessage((m) => msgs.push(m))
    worker = createTokenomicsWorker(fake.asWorkerSide(), {})
    const completes = () => msgs.filter((m) => m.type === 'index-complete').length
    const until = async (pred: () => boolean, what: string) => {
      for (let i = 0; i < 400 && !pred(); i++) await new Promise((r) => setTimeout(r, 10))
      if (!pred()) throw new Error(`timed out waiting for ${what}`)
    }
    fake.post({ type: 'open', dbPath: ':memory:', pricing: PRICING, configs: [], claudeProjectsDir: claudeDir, codexSessionsDir: path.join(tmp, 'codex') })
    await until(() => msgs.some((m) => m.type === 'ready') && completes() >= 1, 'the first pass')
    const before = completes()
    for (let i = 1; i <= 100; i++) {
      fake.post({ type: 'reindex' })
      await until(() => completes() >= before + i, `pass ${i}`)
    }
    const totals = msgs.filter((m) => m.type === 'index-complete').map((m) => (m as { eventsTotal: number }).eventsTotal)
    expect(totals.length).toBeGreaterThanOrEqual(101)
    expect(new Set(totals)).toEqual(new Set([1]))
    expect(countRuns.n).toBe(1)
  }, 30_000)
})
