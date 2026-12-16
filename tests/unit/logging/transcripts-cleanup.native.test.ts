/**
 * Native test for the one-time clean-up of the logs index (LOG1): the rows an
 * earlier build stored for records the app does not read are removed in small
 * resumable steps, the rail summary is filled for every row kept, and the file
 * is compacted once and set to give space back from then on.
 *
 * Must run under Electron-as-Node (npm run test:unit:native) because
 * better-sqlite3 is built for Electron's ABI. The earlier build's file is made
 * once, and each test opens its own copy in a fresh tmp dir (mkdtempSync): made
 * before every test, it could pass the hook's 10 s limit on a runner with a slow
 * disk. Both dirs are removed here; nothing outside them is touched.
 */
import { mkdtempSync, rmSync, copyFileSync, statSync, existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import type { TranscriptsDb } from '../../../src/main/logging/transcripts-db'

type Raw = InstanceType<typeof Database>

const RECOUNT = `
  SELECT runId, idx >> 5 AS bucket, MIN(idx) AS firstIdx, MIN(ts) AS firstTs,
         SUM(kind = 'message') AS nMessage, SUM(kind = 'tool_call') AS nTool,
         SUM(kind = 'sidechain') AS nSidechain, SUM(kind = 'clear') AS nClear
  FROM messages WHERE kind <> 'unknown' GROUP BY runId, idx >> 5 ORDER BY runId, bucket`
const STORED = `SELECT runId, bucket, firstIdx, firstTs, nMessage, nTool, nSidechain, nClear FROM rail_buckets ORDER BY runId, bucket`

describe('the one-time clean-up of the logs index (LOG1)', () => {
  let oldDir: string
  let oldPath: string
  let dir: string
  let dbPath: string
  let db: TranscriptsDb | undefined
  /** runIds: two runs of one config, one of another. */
  let runs: number[]

  const inspect = <T>(fn: (raw: Raw) => T, path = dbPath): T => {
    const raw = new Database(path)
    try {
      return fn(raw)
    } finally {
      raw.close()
    }
  }
  const meta = (key: string, path = dbPath): string | undefined =>
    inspect((raw) => (raw.prepare(`SELECT value FROM meta WHERE key = ?`).get(key) as { value: string } | undefined)?.value, path)
  const count = (sql: string, path = dbPath): number =>
    inspect((raw) => (raw.prepare(sql).get() as { c: number }).c, path)
  const maxId = (path = dbPath): number => count(`SELECT MAX(id) AS c FROM messages`, path)
  const unknownCount = (path = dbPath): number => count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown'`, path)

  /**
   * A file an earlier build made: no rail table or trigger, no clean-up marker,
   * auto_vacuum NONE (0), and rows stored as that build stored them: the real
   * rows (messages, tool calls, a clear divider) among rows of kind unknown with
   * empty content and a 4 KB raw each (some with ts 0), plus one unknown row
   * that carries content (the control, which must be kept).
   */
  function makeOldFile(path: string): number[] {
    openTranscriptsDb(path).close()
    const raw = new Database(path)
    let ids: number[] = []
    try {
      raw.exec(`DROP TRIGGER IF EXISTS messages_rail; DROP TABLE IF EXISTS rail_buckets; DELETE FROM meta WHERE key IN ('cleanup', 'cleanupCursor')`)
      raw.pragma('auto_vacuum = 0')
      raw.exec('VACUUM')
      expect(raw.pragma('auto_vacuum', { simple: true })).toBe(0)
      const insertRun = raw.prepare(`INSERT INTO runs (sessionId, configId, configLabel, provider, startedAt, status) VALUES (?, ?, 'APP', 'claude', ?, 'exited')`)
      ids = [
        Number(insertRun.run('sA1', 'cfgA', 100).lastInsertRowid),
        Number(insertRun.run('sA2', 'cfgA', 200).lastInsertRowid),
        Number(insertRun.run('sB1', 'cfgB', 300).lastInsertRowid),
      ]
      const insert = raw.prepare(`INSERT INTO messages (runId, idx, ts, role, kind, content, toolName, toolMeta, raw) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      const big = 'x'.repeat(4096)
      raw.transaction(() => {
        ids.forEach((runId, r) => {
          for (let i = 0; i < 1000; i++) {
            // The last 600 rows of the newest run are all unknown: the top ids of the file.
            const unknown = (r === 2 && i >= 400) || i % 3 !== 0
            if (unknown) {
              insert.run(runId, i, i % 2 === 0 ? 0 : 1000 + i, 'system', 'unknown', '', null, null, big)
            } else if ((i / 3) % 40 === 0 && i > 0) {
              insert.run(runId, i, 1000 + i, 'system', 'clear', 'new conversation', null, null, null)
            } else if ((i / 3) % 5 === 4) {
              insert.run(runId, i, 1000 + i, 'assistant', 'tool_call', '', 'Bash', '{"command":"ls"}', null)
            } else {
              insert.run(runId, i, 1000 + i, i % 2 === 0 ? 'user' : 'assistant', 'message', `msg ${runId}-${i} word${i % 7}`, null, null, null)
            }
          }
          // The control: kind unknown, but it carries content. Not the top id, so
          // the rows above it are all rows the app does not read.
          if (r === 1) insert.run(runId, 1000, 2000, 'system', 'unknown', 'keep me', null, null, big)
        })
      })()
    } finally {
      raw.close()
    }
    return ids
  }

  /** Every page of a scope, tail first then each older page, flattened oldest first. */
  const allPages = (d: TranscriptsDb, scope: { configId: string }): string[] => {
    const out: string[] = []
    let page = d.readMessagesPage(scope, { anchor: 'tail', dir: 'older', limit: 100 })
    for (let guard = 0; guard < 200 && page.length > 0; guard++) {
      out.unshift(...page.map((m) => `${m.runId}:${m.idx}:${m.kind}:${m.content}`))
      const first = page.find((m) => m.kind !== 'relaunch')
      if (!first) break
      page = d.readMessagesPage(scope, { anchor: { runId: first.runId, idx: first.idx }, dir: 'older', limit: 100 })
    }
    return out
  }

  const hits = (d: TranscriptsDb, word: string): string[] =>
    d.searchMessages(word, 5000).map((h) => `${h.runId}:${h.idx}:${h.snippet}`).sort()

  const stepToVacuum = (d: TranscriptsDb, maxIds: number): number => {
    let removed = 0
    for (let guard = 0; guard < 10_000; guard++) {
      const s = d.cleanupStep(maxIds)
      removed += s.removed
      if (s.state !== 'pending') {
        expect(s.state).toBe('vacuum')
        return removed
      }
    }
    throw new Error('the clean-up never reached the vacuum state')
  }

  beforeAll(() => {
    oldDir = mkdtempSync(join(tmpdir(), 'transcripts-cleanup-old-'))
    oldPath = join(oldDir, 'transcripts.db')
    runs = makeOldFile(oldPath)
    // Closed whole: no write-ahead log is left beside it, so a copy of this one file is all of it.
    expect(existsSync(`${oldPath}-wal`)).toBe(false)
  }, 60_000)

  afterAll(() => {
    rmSync(oldDir, { recursive: true, force: true })
  })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'transcripts-cleanup-'))
    dbPath = join(dir, 'transcripts.db')
    copyFileSync(oldPath, dbPath)
    db = undefined
  })

  afterEach(() => {
    try {
      db?.close()
    } catch {
      // already closed by the test
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it('the first open of an old file marks the clean-up pending with the cursor just above the newest id, and runs nothing else', () => {
    const top = maxId()
    const unknownBefore = unknownCount()
    expect(unknownBefore).toBeGreaterThan(2000)
    db = openTranscriptsDb(dbPath)
    expect(meta('cleanup')).toBe('pending')
    expect(meta('cleanupCursor')).toBe(String(top + 1))
    // Nothing was removed at open, and the file is still not compacted.
    expect(unknownCount()).toBe(unknownBefore)
    expect(inspect((raw) => raw.pragma('auto_vacuum', { simple: true }))).toBe(0)
    expect(count(`SELECT COUNT(*) AS c FROM rail_buckets`)).toBe(0)
  })

  it('a second open, once the table exists, does not mark it pending again or move the cursor', () => {
    const top = maxId()
    db = openTranscriptsDb(dbPath)
    db.cleanupStep(256)
    db.close()
    expect(meta('cleanupCursor')).toBe(String(top + 1 - 256))
    db = openTranscriptsDb(dbPath)
    expect(meta('cleanup')).toBe('pending')
    expect(meta('cleanupCursor')).toBe(String(top + 1 - 256))
  })

  it('one cleanupStep(256) deletes unknown rows only inside the top 256 ids and moves the cursor by 256', () => {
    const top = maxId()
    db = openTranscriptsDb(dbPath)
    const inTop = count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown' AND id > ${top - 256}`)
    const below = count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown' AND id <= ${top - 256}`)
    expect(inTop).toBeGreaterThan(0)
    const r = db.cleanupStep(256)
    expect(r).toEqual({ state: 'pending', removed: inTop })
    expect(count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown' AND id > ${top - 256}`)).toBe(0)
    expect(count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown' AND id <= ${top - 256}`)).toBe(below)
    expect(meta('cleanupCursor')).toBe(String(top + 1 - 256))
  })

  it('closed after three steps and reopened, the state and cursor are as left, and the run goes on to the same end', () => {
    const top = maxId()
    db = openTranscriptsDb(dbPath)
    for (let i = 0; i < 3; i++) db.cleanupStep(256)
    db.close()
    expect(meta('cleanup')).toBe('pending')
    expect(meta('cleanupCursor')).toBe(String(top + 1 - 768))
    db = openTranscriptsDb(dbPath)
    expect(meta('cleanupCursor')).toBe(String(top + 1 - 768))
    stepToVacuum(db, 256)
    expect(unknownCount()).toBe(1) // the control
    expect(meta('cleanup')).toBe('vacuum')
    expect(meta('cleanupCursor')).toBe('0')
  })

  it('stepping to the end gives the same rows and rail rows as one pass with a large maxIds on a copy', () => {
    const copy = join(dir, 'copy.db')
    copyFileSync(dbPath, copy)
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 256)
    db.close()
    db = undefined
    const whole = openTranscriptsDb(copy)
    stepToVacuum(whole, 1_000_000)
    whole.close()
    const dump = (path: string) =>
      inspect((raw) => raw.prepare(`SELECT id, runId, idx, ts, role, kind, content, toolName, toolMeta FROM messages ORDER BY id`).all(), path)
    expect(dump(dbPath)).toEqual(dump(copy))
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(inspect((raw) => raw.prepare(STORED).all(), copy))
  })

  it('the control row (kind unknown, with content) is kept; every empty unknown row is gone', () => {
    db = openTranscriptsDb(dbPath)
    const removed = stepToVacuum(db, 512)
    expect(removed).toBeGreaterThan(2000)
    expect(inspect((raw) => raw.prepare(`SELECT kind, content FROM messages WHERE kind = 'unknown'`).all())).toEqual([{ kind: 'unknown', content: 'keep me' }])
  })

  it('a row with content or tool fields is never taken for one the app does not read', () => {
    inspect((raw) => {
      const run = runs[0]
      raw.prepare(`INSERT INTO messages (runId, idx, ts, role, kind, content, toolName, toolMeta) VALUES (?, 5000, 1, 'system', 'unknown', '', 'Bash', NULL)`).run(run)
      raw.prepare(`INSERT INTO messages (runId, idx, ts, role, kind, content, toolName, toolMeta) VALUES (?, 5001, 1, 'system', 'unknown', '', NULL, '{}')`).run(run)
    })
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 100_000)
    expect(count(`SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown'`)).toBe(3)
  })

  it('nothing readable is lost: every page of both scopes and every search are the same before and after, and the search index is intact', () => {
    db = openTranscriptsDb(dbPath)
    const words = ['word0', 'word1', 'word2', 'word3', 'word4', 'word5', 'word6', 'msg']
    const pagesBefore = { cfgA: allPages(db, { configId: 'cfgA' }), cfgB: allPages(db, { configId: 'cfgB' }) }
    const hitsBefore = words.map((w) => hits(db!, w))
    expect(pagesBefore.cfgA.length).toBeGreaterThan(400)
    expect(pagesBefore.cfgA.some((p) => p.includes(':unknown:'))).toBe(false)
    expect(hitsBefore.every((h) => h.length > 0)).toBe(true)

    stepToVacuum(db, 300)
    const reclaimed = db.reclaimSpace(() => true)
    expect(reclaimed.state).toBe('done')

    expect({ cfgA: allPages(db, { configId: 'cfgA' }), cfgB: allPages(db, { configId: 'cfgB' }) }).toEqual(pagesBefore)
    expect(words.map((w) => hits(db!, w))).toEqual(hitsBefore)
    // INSERT INTO messages_fts(messages_fts) VALUES('integrity-check') throws when the index is inconsistent.
    expect(() => inspect((raw) => raw.prepare(`INSERT INTO messages_fts(messages_fts) VALUES('integrity-check')`).run())).not.toThrow()
  })

  it('rail_buckets equals a GROUP BY recount after the clean-up', () => {
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 300)
    const stored = inspect((raw) => raw.prepare(STORED).all())
    expect(stored.length).toBeGreaterThan(0)
    expect(stored).toEqual(inspect((raw) => raw.prepare(RECOUNT).all()))
  })

  it('a row appended before its bucket is reached is counted once (the recount replaces, it does not add)', () => {
    db = openTranscriptsDb(dbPath)
    // The trigger counts the new row at once, in a bucket the steps have not reached yet.
    const run = runs[0]
    const idx = db.nextIdx(run)
    db.appendMessages(run, [{ idx, ts: 5000, role: 'user', kind: 'message', content: 'a late row word3' }])
    const bucket = idx >> 5
    const bucketRows = `SELECT COUNT(*) AS c FROM messages WHERE runId = ${run} AND idx >= ${bucket * 32} AND idx < ${bucket * 32 + 32} AND kind <> 'unknown'`
    expect(count(bucketRows)).toBeGreaterThan(1) // the late row shares its bucket with older rows
    stepToVacuum(db, 256)
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(inspect((raw) => raw.prepare(RECOUNT).all()))
    const row = inspect((raw) => raw.prepare(`SELECT nMessage + nTool + nSidechain + nClear AS n FROM rail_buckets WHERE runId = ? AND bucket = ?`).get(run, bucket)) as { n: number }
    expect(row.n).toBe(count(bucketRows))
  })

  it('a row inserted once the top range is clean takes an id below the old top, and is counted once', () => {
    const top = maxId()
    db = openTranscriptsDb(dbPath)
    db.cleanupStep(256) // the top 256 ids are rows the app does not read: gone
    expect(maxId()).toBeLessThan(top - 255)
    const run = runs[0]
    const idx = db.nextIdx(run)
    db.appendMessages(run, [{ idx, ts: 5000, role: 'user', kind: 'message', content: 'a late row word3' }])
    expect(count(`SELECT id AS c FROM messages WHERE content = 'a late row word3'`)).toBeLessThan(top)
    stepToVacuum(db, 256)
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(inspect((raw) => raw.prepare(RECOUNT).all()))
  })

  it('a step repeated after a crash (the cursor not saved, the deletes made) changes nothing', () => {
    db = openTranscriptsDb(dbPath)
    const top = maxId()
    db.cleanupStep(256)
    const after = inspect((raw) => raw.prepare(STORED).all())
    // As if the cursor write was lost: put it back and run the same step again.
    inspect((raw) => raw.prepare(`UPDATE meta SET value = ? WHERE key = 'cleanupCursor'`).run(String(top + 1)))
    expect(db.cleanupStep(256)).toEqual({ state: 'pending', removed: 0 })
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(after)
    stepToVacuum(db, 256)
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(inspect((raw) => raw.prepare(RECOUNT).all()))
  })

  it('a step that fails changes nothing: its deletes, its recount and its cursor roll back together, and the next step goes through', () => {
    db = openTranscriptsDb(dbPath)
    const top = maxId()
    inspect((raw) => raw.exec(`CREATE TRIGGER boom BEFORE INSERT ON rail_buckets BEGIN SELECT RAISE(ABORT, 'boom'); END`))
    const unknownBefore = unknownCount()
    expect(() => db!.cleanupStep(1_000_000)).toThrow(/boom/)
    expect(unknownCount()).toBe(unknownBefore)
    expect(meta('cleanup')).toBe('pending')
    expect(meta('cleanupCursor')).toBe(String(top + 1))
    expect(count(`SELECT COUNT(*) AS c FROM rail_buckets`)).toBe(0)
    inspect((raw) => raw.exec(`DROP TRIGGER boom`))
    expect(stepToVacuum(db, 1_000_000)).toBeGreaterThan(2000)
    expect(inspect((raw) => raw.prepare(STORED).all())).toEqual(inspect((raw) => raw.prepare(RECOUNT).all()))
  })

  it('reclaimSpace with no room says so, stays in the vacuum state, and changes nothing; with room it compacts once', () => {
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 1_000_000)
    const sizeBefore = statSync(dbPath).size
    const need = inspect((raw) => {
      const pages = raw.pragma('page_count', { simple: true }) as number
      const free = raw.pragma('freelist_count', { simple: true }) as number
      const size = raw.pragma('page_size', { simple: true }) as number
      return 2 * (pages - free) * size + 64 * 1024 * 1024
    })

    const asked: number[] = []
    const none = db.reclaimSpace((n) => { asked.push(n); return false })
    expect(none.state).toBe('no-room')
    expect(asked).toEqual([need])
    expect(none.needBytes).toBe(need)
    expect(meta('cleanup')).toBe('vacuum')
    expect(inspect((raw) => raw.pragma('auto_vacuum', { simple: true }))).toBe(0)

    const done = db.reclaimSpace((n) => { asked.push(n); return true })
    expect(done.state).toBe('done')
    expect(asked).toEqual([need, need])
    expect(meta('cleanup')).toBe('done')
    expect(inspect((raw) => raw.pragma('auto_vacuum', { simple: true }))).toBe(2)
    expect(inspect((raw) => raw.pragma('freelist_count', { simple: true }))).toBe(0)
    const sizeAfter = statSync(dbPath).size
    expect(sizeAfter).toBeLessThan(sizeBefore)
    expect(done.bytesAfter).toBeLessThan(done.bytesBefore)
    // The log is flushed into the file: the WAL is empty (or gone).
    expect(existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0).toBe(0)
  })

  it('a reopen reads done: no marker again, cleanupStep removes nothing, reclaimSpace does nothing', () => {
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 1_000_000)
    expect(db.reclaimSpace(() => true).state).toBe('done')
    db.close()
    // A row an older build run after this one would write (the known limit): the clean-up, recorded done, leaves it.
    inspect((raw) => raw.prepare(`INSERT INTO messages (runId, idx, ts, role, kind, content, raw) VALUES (?, 9000, 1, 'system', 'unknown', '', 'x')`).run(runs[0]))
    db = openTranscriptsDb(dbPath)
    expect(meta('cleanup')).toBe('done')
    expect(db.cleanupStep(1_000_000)).toEqual({ state: 'done', removed: 0 })
    expect(db.reclaimSpace(() => true).state).toBe('idle')
    expect(count(`SELECT COUNT(*) AS c FROM messages WHERE idx = 9000`)).toBe(1)
    // Pages still leave it out.
    expect(allPages(db, { configId: 'cfgA' }).some((p) => p.includes(':9000:'))).toBe(false)
  })

  it('a file this build made reaches done with incremental_vacuum alone: hasRoom is never asked', () => {
    const fresh = join(dir, 'fresh.db')
    const f = openTranscriptsDb(fresh)
    try {
      const run = f.insertRun({ sessionId: 'n1', configId: 'cfgN', configLabel: 'APP', provider: 'claude', startedAt: 1 })
      f.appendMessages(run, Array.from({ length: 2000 }, (_, i) => ({ idx: i, ts: i, role: 'user', kind: 'message', content: `fresh row ${i} ${'y'.repeat(200)}` })))
      f.deleteSlot({ configId: 'cfgN' })
      expect(inspect((raw) => raw.pragma('freelist_count', { simple: true }), fresh) as number).toBeGreaterThan(0)
      expect(inspect((raw) => raw.pragma('auto_vacuum', { simple: true }), fresh)).toBe(2)
      expect(meta('cleanup', fresh)).toBe('pending')
      let asked = 0
      let state = f.cleanupStep(2048).state
      for (let i = 0; i < 100 && state === 'pending'; i++) state = f.cleanupStep(2048).state
      expect(state).toBe('vacuum')
      const r = f.reclaimSpace(() => { asked++; return false })
      expect(r.state).toBe('done')
      expect(asked).toBe(0)
      expect(meta('cleanup', fresh)).toBe('done')
      expect(inspect((raw) => raw.pragma('freelist_count', { simple: true }), fresh)).toBe(0)
    } finally {
      f.close()
    }
  })

  it('on a done file, Delete slot then checkpoint() gives the space back', () => {
    db = openTranscriptsDb(dbPath)
    stepToVacuum(db, 1_000_000)
    db.reclaimSpace(() => true)
    const run = db.insertRun({ sessionId: 'big', configId: 'cfgBig', configLabel: 'APP', provider: 'claude', startedAt: 9000 })
    inspect((raw) => {
      raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
        INSERT INTO messages (runId, idx, ts, role, kind, content) SELECT ?, i, i, 'user', 'message', 'big row ' || i || ' ' || hex(randomblob(60)) FROM n`).run(run)
    })
    db.checkpoint()
    const grown = statSync(dbPath).size
    db.deleteSlot({ configId: 'cfgBig' })
    db.checkpoint()
    expect(inspect((raw) => raw.pragma('freelist_count', { simple: true }))).toBe(0)
    expect(statSync(dbPath).size).toBeLessThan(grown)
    // The rail rows of the deleted run went with it.
    expect(count(`SELECT COUNT(*) AS c FROM rail_buckets WHERE runId = ${run}`)).toBe(0)
  }, 120_000)
})
