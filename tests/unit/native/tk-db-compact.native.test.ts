/**
 * TKST43: the stored turns take a fraction of the disk they took, and nothing
 * of them is lost. A store holds one row for each answer an assistant gave;
 * the compact shape (tk-compact.ts) keeps each repeated text once and a turn's
 * key once, as 16 bytes made from the same text.
 *
 * What these tests hold to: every figure every query gives is the same before
 * and after; a turn read again is stored once whatever form its key takes; an
 * existing store is changed in steps that can stop anywhere and go on later,
 * with the old rows whole until the switch; what is written while it copies is
 * carried; it asks for room first; a copy that differs is thrown away; and a
 * build from before it does not write into a compact store.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createHash } from 'crypto'
import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { openTkDb, type TkDb } from '../../../src/main/tokenomics/tk-db'
import { openTkDb as openReleasedTkDb } from '../../fixtures/tokenomics/tk-db-v1'
import type { TkEvent } from '../../../src/main/tokenomics/tk-types'

const PRICING = {
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
  'gpt-5.5': { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
}
const T1 = Date.parse('2026-06-01T10:00:00Z')
const NOW = T1 + 40 * 86_400_000
const ROOM = (): boolean => true
const SESSIONS = Array.from({ length: 9 }, (_, i) => `0b6f3c2e-9d41-4f8a-a1c2-3e4d5f60${String(7000 + i)}`)
const A = 'claude:acct-' + 'a'.repeat(32)
const B = 'claude:acct-' + 'b'.repeat(32)

type Turn = TkEvent & { configId?: string | null }
/** The i-th made-up turn: both assistants, several sessions, configs, projects,
 *  days, models, a model with no price, and turns with and without an account. */
function turn(i: number): Turn {
  const codex = i % 4 === 3
  const sessionId = codex ? `cx-${i % 3}` : SESSIONS[i % SESSIONS.length]
  const model = codex ? 'gpt-5.5' : ['claude-opus-4-8', 'claude-haiku-4-5-20251001', 'claude-unpriced-1'][i % 3]
  return {
    dedupKey: codex ? `x:${sessionId}:${i}` : `c:msg_${i}:${i % 5 === 0 ? '' : 'req_' + i}`,
    sessionId,
    provider: codex ? 'codex' : 'claude',
    model,
    priceModel: model.startsWith('claude-haiku') ? 'claude-haiku-4-5' : model,
    ts: T1 + i * 5 * 3_600_000,
    cwd: `F:\\proj-${i % 4}`,
    inTok: 1000 + i,
    outTok: 10 + i,
    cacheReadTok: 7 * i,
    cacheCreateTok: codex ? 0 : 3 * i,
    configId: ['cfg-a', 'cfg-b', '', null][i % 4],
    accountKey: codex ? (i % 3 ? 'codex:external' : '') : [A, B, ''][i % 3],
  }
}
const turns = (from: number, to: number): Turn[] => Array.from({ length: to - from }, (_, k) => turn(from + k))

/** Every figure the page asks for, over the filters it asks with. */
function figures(db: TkDb): unknown {
  const filters = [{}, { provider: 'claude' as const }, { accountKey: A }, { configId: 'cfg-a' }, { configId: null }, { model: 'gpt-5.5' }, { excludeAccountKeys: [A] }, { excludeAccountKeys: [B, 'codex:external'] }, { from: T1 + 86_400_000, to: T1 + 9 * 86_400_000 }]
  const lists = filters.map((f) => db.querySessions(PRICING, { ...f, limit: 200 }))
  return {
    summaries: filters.map((f) => db.querySummary(PRICING, f, NOW)),
    lists,
    details: [...SESSIONS, 'cx-0', 'cx-1', 'cx-2'].map((s) => [db.querySessionDetail(PRICING, s), db.querySessionDetail(PRICING, s, [A]), db.querySessionDetail(PRICING, s, [B])]),
    accounts: db.queryAccounts(),
    count: db.eventCount(),
  }
}

/** Every stored turn by every column, grouped as the figures are cut. */
function sums(db: TkDb): unknown {
  return db.raw.prepare(`SELECT provider, model, priceModel, day, sessionId, configId, projectDir, accountKey, COUNT(*) AS n,
      SUM(inTok) AS i, SUM(outTok) AS o, SUM(cacheReadTok) AS cr, SUM(cacheCreateTok) AS cc, SUM(ts) AS t
    FROM tk_events GROUP BY 1,2,3,4,5,6,7,8 ORDER BY 1,2,3,4,5,6,7,8`).all()
}

const shape = (db: TkDb): string => (db.raw.prepare("SELECT type FROM sqlite_master WHERE name = 'tk_events'").get() as { type: string }).type
const names = (db: TkDb): string[] => (db.raw.prepare('SELECT name FROM sqlite_master ORDER BY name').all() as Array<{ name: string }>).map((r) => r.name)

/** Steps until it says it is finished; returns how many it took. */
function compactAll(db: TkDb, maxRows = 7, between?: (step: number) => void): number {
  for (let n = 1; n < 10_000; n++) {
    if (db.compactStep(ROOM, maxRows).finished) return n
    between?.(n)
  }
  throw new Error('it never finished')
}

/** A store with its turns, some sessions moved to another account. */
function seed(db: TkDb, count = 60): void {
  db.upsertConfigs([{ configId: 'cfg-a', label: 'A', workingDirectory: 'F:\\proj-0' }])
  db.insertEvents(turns(0, count))
  db.setSessionAccount(SESSIONS[2], B, 1)
  db.setSessionAccount(SESSIONS[1], A, 2)
  db.insertEvents([{ ...turn(1), dedupKey: 'c:moved:1', accountKey: '' }])
}

describe('the compact shape of the stored turns (TKST43)', () => {
  let tmp: string
  let dbPath: string
  const open: TkDb[] = []
  const tk = (p = dbPath): TkDb => { const db = openTkDb(p); open.push(db); return db }
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tkcompact-'))
    dbPath = path.join(tmp, 'tk.db')
  })
  afterEach(() => {
    for (const db of open.splice(0)) { try { db.close() } catch { /* closed */ } }
    fs.rmSync(tmp, { recursive: true, force: true })
  })

  it('every figure, and every sum by any column, reads the same after as before', () => {
    const db = tk()
    seed(db)
    const before = figures(db)
    const beforeSums = sums(db)
    expect(shape(db)).toBe('table')
    compactAll(db)
    expect(shape(db)).toBe('view')
    expect(db.compactStep(ROOM)).toMatchObject({ state: 'done', finished: true })
    expect(figures(db)).toEqual(before)
    expect(sums(db)).toEqual(beforeSums)
    // What the change left behind: none of its own working tables, and no index nothing reads.
    for (const gone of ['tk_turns_check', 'tk_turns_changed', 'tk_turn_keys_aside', 'idx_events_day', 'idx_events_session']) expect(names(db)).not.toContain(gone)
    expect(db.getMeta('compactState')).toBe('done')
    // Nothing gives space back a page at a time later, so none is asked of the file.
    expect(Number(db.raw.pragma('auto_vacuum', { simple: true }))).toBe(0)
    db.close()
    const again = tk()
    expect(figures(again)).toEqual(before)
    expect(again.compactStep(ROOM)).toMatchObject({ state: 'done', finished: true })
    // The count follows a turn taken from the compact table.
    const count = again.eventCount()
    again.raw.prepare('DELETE FROM tk_turns WHERE rid = 1').run()
    expect(again.eventCount()).toBe(count - 1)
  })

  it('the file takes under half the disk it took', () => {
    const db = tk()
    // Within a fortnight, so the daily totals are as few as a real store's
    // beside its turns, with keys and sessions of a real length.
    const real = (t: Turn, n: number): Turn => ({ ...t, dedupKey: `c:msg_01${'q'.repeat(12)}${n}:req_011C${'z'.repeat(20)}`, sessionId: SESSIONS[n % 9], ts: T1 + n * 60_000 })
    for (let i = 0; i < 20_000; i += 2000) db.insertEvents(turns(i, i + 2000).map((t, k) => real(t, i + k)))
    db.checkpoint()
    const before = fs.statSync(dbPath).size
    compactAll(db, 5000)
    db.checkpoint()
    expect(fs.statSync(dbPath).size).toBeLessThan(before / 2)
  })

  it('a turn read again is stored once: every form of both assistants keys as before', () => {
    const forms = [
      'c:msg_01XFDUDYJgAACzvnptvVoYEL:req_011CRGJ3Rz3kQ6tC8nZ6XUzj',
      'c:msg_01XFDUDYJgAACzvnptvVoYEL:',
      'c:msg_01XFDUDYJgAACzvnptvVoYEL:req_011CRGJ3Rz3kQ6tC8nZ6XUzJ',
      'c:MSG_01XFDUDYJgAACzvnptvVoYEL:req_011CRGJ3Rz3kQ6tC8nZ6XUzj',
      'c:a:b:c', 'c:a:b', 'x:a:b', 'c:caf\u00e9:1', 'c:cafe\u0301:1', 'c:\ud800:1', `c:${'m'.repeat(5000)}:r`,
      'x:0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182:0',
      'x:0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182:1',
      'x:0b6f3c2e-9d41-4f8a-a1c2-3e4d5f607182:10',
      'x:0B6F3C2E-9D41-4F8A-A1C2-3E4D5F607182:0',
    ]
    const offered = (db: TkDb, keys: string[]): number[] => keys.map((dedupKey, i) => db.insertEvents([{ ...turn(0), dedupKey, ts: T1 + i }]))
    const old = tk(path.join(tmp, 'old.db'))
    const first = offered(old, forms)
    const second = offered(old, forms)
    expect(first).toEqual(forms.map(() => 1))
    expect(second).toEqual(forms.map(() => 0))
    // Stored compact from the start: the same answers.
    const born = tk(path.join(tmp, 'born.db'))
    compactAll(born)
    expect(offered(born, forms)).toEqual(first)
    expect(offered(born, forms)).toEqual(second)
    // Stored in the old shape, then changed: every one of them is known.
    compactAll(old)
    expect(offered(old, forms)).toEqual(second)
    expect(offered(old, ['c:msg_new:req_new'])).toEqual([1])
    expect((born.raw.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT k) AS d, MIN(LENGTH(k)) AS l FROM tk_turn_keys').get())).toEqual({ n: forms.length, d: forms.length, l: 16 })
  })

  it.each(['old', 'compact'])('a turn with a text or a count missing throws, and nothing of its batch or its place in the file is kept (%s shape)', (which) => {
    const db = tk()
    if (which === 'compact') compactAll(db)
    const cursor = { path: 'F:/a.jsonl', size: 10, mtime: T1, lastOffset: 10, lastIngestedAt: T1, scannedTo: 10 }
    for (const field of ['dedupKey', 'sessionId', 'provider', 'model', 'priceModel', 'inTok']) {
      const bad = { ...turn(2), dedupKey: 'c:bad:1' } as Record<string, unknown>
      delete bad[field]
      expect(() => db.insertEventsWithCursor([turn(1), bad as never], cursor), field).toThrow()
      expect([db.eventCount(), db.getFileCursor(cursor.path) ?? null], field).toEqual([0, null])
    }
    expect(db.insertEventsWithCursor([turn(1)], cursor)).toBe(1)
  })

  it('a text that is not one is refused in the compact shape, not left out without a word', () => {
    const db = tk()
    compactAll(db)
    for (const sessionId of [7, undefined]) expect(() => db.insertEvents([{ ...turn(1), sessionId: sessionId as never }])).toThrow()
    expect(db.eventCount()).toBe(0)
  })

  it('a turn stored before its account was known is stamped by its key, once', () => {
    const db = tk()
    db.insertEvents([{ ...turn(3), dedupKey: 'x:cx-1:0', accountKey: '' }])
    compactAll(db)
    expect(db.insertEvents([{ ...turn(3), dedupKey: 'x:cx-1:0', accountKey: 'codex:acct-a' }])).toBe(0)
    const of = () => db.raw.prepare('SELECT accountKey FROM tk_events').all()
    expect(of()).toEqual([{ accountKey: 'codex:acct-a' }])
    expect(db.rollupsDirty()).toBe(true)
    db.insertEvents([{ ...turn(3), dedupKey: 'x:cx-1:0', accountKey: 'codex:acct-b' }])
    expect(of()).toEqual([{ accountKey: 'codex:acct-a' }])
  })

  it('stopped after any step and opened again, it reads the old rows and goes on where it was', () => {
    const made = tk()
    seed(made, 30)
    const before = figures(made)
    const beforeSums = sums(made)
    made.close()
    const master = fs.readFileSync(dbPath)
    let steps = 0
    { const p = path.join(tmp, 'count.db'); fs.writeFileSync(p, master); steps = compactAll(tk(p)) }
    expect(steps).toBeGreaterThan(4)
    for (let stopAt = 1; stopAt < steps; stopAt++) {
      const p = path.join(tmp, `stop-${stopAt}.db`)
      fs.writeFileSync(p, master)
      const first = tk(p)
      for (let i = 0; i < stopAt; i++) first.compactStep(ROOM, 7)
      expect(figures(first), `part way, ${stopAt}`).toEqual(before)
      first.close()
      const next = tk(p)
      expect(figures(next), `reopened, ${stopAt}`).toEqual(before)
      compactAll(next)
      expect(figures(next), `finished, ${stopAt}`).toEqual(before)
      expect(sums(next), `finished, ${stopAt}`).toEqual(beforeSums)
      next.close()
    }
  }, 120_000)

  it('what is written while it copies is carried: new turns, stamps, a session moved and prices renamed', () => {
    const extra = (db: TkDb, step: number): void => {
      if (step === 2) db.insertEvents(turns(60, 75))
      // A re-read of turns already copied and not yet copied: nothing twice.
      if (step === 3) db.insertEvents(turns(0, 75))
      // A stamp of turns already copied (by their session, and by their key).
      if (step === 4) db.setSessionAccount(SESSIONS[0], B, 3)
      if (step === 5) db.insertEvents([{ ...turn(3), accountKey: 'codex:acct-z' }])
      if (step === 6) db.rekeyPriceModels((model, stored) => (model === 'claude-haiku-4-5-20251001' && stored === 'claude-haiku-4-5' ? model : null))
    }
    const control = tk(path.join(tmp, 'control.db'))
    seed(control)
    for (let s = 1; s <= 8; s++) extra(control, s)
    const db = tk()
    seed(db)
    const steps = compactAll(db, 7, (s) => extra(db, s))
    expect(steps).toBeGreaterThan(8)
    expect(shape(db)).toBe('view')
    // The account rollups of a stamped store are rebuilt, as before.
    for (const d of [control, db]) if (d.rollupsDirty()) { d.beginRollupRebuild(); while (!d.stepRollupRebuild(11).finished) { /* to the end */ } }
    expect(sums(db)).toEqual(sums(control))
    expect(figures(db)).toEqual(figures(control))
  })

  it('a turn taken out and put back behind the copy is held once, at whatever step', () => {
    const made = tk()
    seed(made, 30)
    const count = made.eventCount()
    made.close()
    const master = fs.readFileSync(dbPath)
    let steps = 0
    { const p = path.join(tmp, 'count.db'); fs.writeFileSync(p, master); steps = compactAll(tk(p)) }
    for (const at of [1, 3, Math.floor(steps / 2), steps - 3, steps - 2]) {
      const p = path.join(tmp, `again-${at}.db`)
      fs.writeFileSync(p, master)
      const db = tk(p)
      for (let i = 0; i < at && shape(db) === 'table'; i++) db.compactStep(ROOM, 7)
      if (shape(db) !== 'table') continue
      db.raw.prepare('DELETE FROM tk_events WHERE dedupKey = ?').run(turn(0).dedupKey)
      expect(db.insertEvents([turn(0)]), `put back at step ${at}`).toBe(1)
      compactAll(db)
      expect(shape(db), `changed at step ${at}`).toBe('view')
      expect(db.eventCount()).toBe(count)
      expect(db.insertEvents([turn(0)])).toBe(0)
    }
  })

  it('the statements of the change are prepared once, not for each row copied again', () => {
    const db = tk()
    seed(db, 600)
    const touch = (to: number): void => { db.raw.prepare('UPDATE tk_events SET inTok = inTok + 1 WHERE rowid <= ?').run(to) }
    // Each kind of step taken once: pages copied, and a changed row copied again.
    db.compactStep(ROOM, 50)
    db.compactStep(ROOM, 50)
    touch(1)
    db.compactStep(ROOM, 50)
    touch(60)
    const spy = vi.spyOn(Database.prototype, 'prepare')
    try {
      for (let i = 0; i < 3; i++) db.compactStep(ROOM, 50)
      // Asking what shape the store is in is the one read prepared as asked.
      expect(spy.mock.calls.map(([sql]) => sql).filter((sql) => !sql.includes('sqlite_master'))).toEqual([])
    } finally {
      spy.mockRestore()
    }
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM tk_turns_changed').get() as { n: number }).n).toBe(0)
  })

  it('a full disk part way leaves the old rows whole, and a later run finishes', () => {
    const db = tk()
    seed(db, 600)
    const before = figures(db)
    db.compactStep(ROOM, 50)
    const pages = Number(db.raw.pragma('page_count', { simple: true }))
    db.raw.pragma(`max_page_count = ${pages}`)
    expect(() => compactAll(db, 50)).toThrow(/full/)
    expect(shape(db)).toBe('table')
    expect(figures(db)).toEqual(before)
    db.raw.pragma('max_page_count = 1073741823')
    compactAll(db, 50)
    expect(shape(db)).toBe('view')
    expect(figures(db)).toEqual(before)
  })

  it('with no room it is left as it is, and asks again the next time', () => {
    const db = tk()
    seed(db)
    const asked: number[] = []
    const none = db.compactStep((need) => { asked.push(need); return false }, 7)
    expect(none).toMatchObject({ state: 'no-room', finished: true })
    expect(asked[0]).toBeGreaterThan(64 * 1024 * 1024)
    expect(shape(db)).toBe('table')
    expect(names(db)).not.toContain('tk_turns')
    // Asked again with room, it goes.
    expect(db.compactStep(ROOM, 7)).toMatchObject({ state: 'copy', finished: false })
  })

  it('each run asks for room at its first step: a change begun earlier copies nothing more without it', () => {
    const margin = 64 * 1024 * 1024
    /** A store part way through the change after this many steps, then closed
     *  and opened again: what the first step of the next run asks for. */
    const partWay = (name: string, steps: number) => {
      const p = path.join(tmp, name)
      const first = tk(p)
      seed(first, 600)
      for (let i = 0; i < steps; i++) first.compactStep(ROOM, 50)
      first.close()
      const db = tk(p)
      const copied = () => (db.raw.prepare('SELECT COUNT(*) AS n FROM tk_turns').get() as { n: number }).n
      return { db, copied }
    }
    const early = partWay('early.db', 2)
    const before = figures(early.db)
    const at = early.copied()
    expect(at).toBeGreaterThan(0)
    const asked: number[] = []
    const none = (need: number): boolean => { asked.push(need); return false }
    expect(early.db.compactStep(none, 50)).toMatchObject({ state: 'no-room', finished: true })
    expect(early.db.compactStep(none, 50)).toMatchObject({ state: 'no-room', finished: true })
    expect(early.copied()).toBe(at)
    expect(asked).toHaveLength(2)
    expect(figures(early.db)).toEqual(before)
    // It asks for what is still to be copied: less, the further it got.
    const late: number[] = []
    partWay('late.db', 9).db.compactStep((need) => { late.push(need); return false }, 50)
    expect(late[0]).toBeGreaterThan(margin)
    expect(late[0]).toBeLessThan(asked[0])
    // With room it goes on, asking once for the copy and once for the VACUUM.
    asked.length = 0
    while (!early.db.compactStep((need) => { asked.push(need); return true }, 50).finished) { /* to the end */ }
    expect(asked).toHaveLength(2)
    expect(shape(early.db)).toBe('view')
    expect(figures(early.db)).toEqual(before)
  })

  it('with room to copy but none to give the space back, it switches and gives it back later', () => {
    const db = tk()
    seed(db)
    const before = figures(db)
    let last = db.compactStep(ROOM, 100)
    while (!last.finished && shape(db) !== 'view') last = db.compactStep(ROOM, 100)
    expect(db.compactStep(() => false, 100)).toMatchObject({ state: 'no-room', finished: true })
    expect(figures(db)).toEqual(before)
    expect(db.getMeta('compactState')).toBe('vacuum')
    db.close()
    const next = tk()
    expect(next.compactStep(ROOM, 100)).toMatchObject({ state: 'done', finished: true })
    expect(next.getMeta('compactState')).toBe('done')
    expect(figures(next)).toEqual(before)
  })

  it('a copy that differs is thrown away and not tried again by this version', () => {
    const db = tk()
    seed(db)
    const before = figures(db)
    db.compactStep(ROOM, 7)
    db.raw.exec('CREATE TRIGGER spoil AFTER INSERT ON tk_turns BEGIN UPDATE tk_turns SET outTok = outTok + 1 WHERE rid = NEW.rid; END')
    expect(db.compactStep(ROOM, 7)).toMatchObject({ state: 'refused', finished: true })
    expect(shape(db)).toBe('table')
    for (const gone of ['tk_turns', 'tk_turn_keys', 'tk_turn_keys_aside', 'tk_text', 'tk_turns_check', 'tk_turns_changed', 'spoil']) expect(names(db)).not.toContain(gone)
    expect(figures(db)).toEqual(before)
    expect(db.compactStep(ROOM, 7)).toMatchObject({ state: 'refused', finished: true })
    expect(names(db)).not.toContain('tk_turns')
    expect(db.insertEvents([turn(500)])).toBe(1)
  })

  it('a batch its cursor refuses takes its new texts back: the next turns do not take their ids', () => {
    const db = tk()
    compactAll(db)
    const cursor = { path: 'F:/a.jsonl', size: undefined as never, mtime: T1, lastOffset: 10, lastIngestedAt: T1, scannedTo: 10 }
    const first = { ...turn(0), dedupKey: 'c:first:1', sessionId: 'sess-first', model: 'model-first', priceModel: 'model-first' }
    expect(() => db.insertEventsWithCursor([first], cursor)).toThrow()
    expect(db.insertEvents([{ ...turn(0), dedupKey: 'c:second:1', sessionId: 'sess-second', model: 'model-second', priceModel: 'model-second' }])).toBe(1)
    expect(db.insertEvents([first])).toBe(1)
    expect(db.raw.prepare('SELECT sessionId, provider, model, priceModel FROM tk_events ORDER BY rowid').all()).toEqual(
      ['second', 'first'].map((n) => ({ sessionId: `sess-${n}`, provider: 'claude', model: `model-${n}`, priceModel: `model-${n}` })))
  })

  it('a price name changed on the compact store is read back under its new name', () => {
    const db = tk()
    seed(db)
    compactAll(db)
    const of = () => db.raw.prepare("SELECT DISTINCT priceModel FROM tk_events WHERE model = 'claude-haiku-4-5-20251001'").all()
    expect(of()).toEqual([{ priceModel: 'claude-haiku-4-5' }])
    expect(db.rekeyPriceModels((model, stored) => (model === 'claude-haiku-4-5-20251001' && stored === 'claude-haiku-4-5' ? model : null))).toBe(1)
    expect(of()).toEqual([{ priceModel: 'claude-haiku-4-5-20251001' }])
  })

  it.each([['a turn', 'DELETE FROM tk_turns WHERE rid = 5'], ['a key', 'DELETE FROM tk_turn_keys WHERE rid = 5']])('with %s missing from the copy at the switch it is refused, and the old rows stay whole', (_what, remove) => {
    const db = tk()
    seed(db)
    const before = figures(db)
    const beforeSums = sums(db)
    // Every turn copied and the key table built: the next step is the switch.
    for (let i = 0; i < 1000 && db.getMeta('compactBucket') !== '64'; i++) db.compactStep(ROOM, 7)
    expect(shape(db)).toBe('table')
    expect(db.raw.prepare(remove).run().changes).toBe(1)
    expect(db.compactStep(ROOM, 7)).toMatchObject({ state: 'refused', finished: true })
    expect(shape(db)).toBe('table')
    expect(figures(db)).toEqual(before)
    expect(sums(db)).toEqual(beforeSums)
  })

  it.each(['set aside', 'in the key table'])('with a wrong key %s it is refused, and the old rows stay whole', (where) => {
    const db = tk()
    seed(db)
    if (where === 'set aside') db.compactStep(ROOM, 7)
    else {
      // The keys built: a row that changes behind the copy is copied straight into them.
      for (let i = 0; i < 1000 && db.getMeta('compactBucket') !== '64'; i++) db.compactStep(ROOM, 7)
      db.raw.prepare('UPDATE tk_events SET inTok = inTok + 1 WHERE rowid = 5').run()
    }
    const before = sums(db)
    const table = where === 'set aside' ? 'tk_turn_keys_aside' : 'tk_turn_keys'
    db.raw.exec(`CREATE TRIGGER spoil AFTER INSERT ON ${table} BEGIN UPDATE ${table} SET k = CAST(printf('%016d', NEW.rid) AS BLOB) WHERE rid = NEW.rid; END`)
    expect(db.compactStep(ROOM, 7)).toMatchObject({ state: 'refused', finished: true })
    expect(shape(db)).toBe('table')
    expect(sums(db)).toEqual(before)
  })

  it('says so before each of the two long steps, the switch and the VACUUM, and before no other', () => {
    const db = tk()
    seed(db)
    const long: string[] = []
    for (let done = false; !done;) {
      const told = db.compactSwitchOrVacuumNext()
      const from = shape(db)
      done = db.compactStep(ROOM, 7).finished
      const did = from === 'table' && shape(db) === 'view' ? 'switch' : done ? 'vacuum' : 'copy'
      if (told) long.push(did)
      else expect(did).toBe('copy')
    }
    expect(long).toEqual(['switch', 'vacuum'])
    expect(db.compactSwitchOrVacuumNext()).toBe(false)
  })

  it('the switch is not next while a turn waits to be copied: one past the copy, or one changed behind it', () => {
    const db = tk()
    seed(db)
    for (let i = 0; i < 1000 && !db.compactSwitchOrVacuumNext(); i++) db.compactStep(ROOM, 7)
    expect([db.compactSwitchOrVacuumNext(), shape(db)]).toEqual([true, 'table'])
    // One more turn, past the last one copied.
    db.insertEvents([turn(500)])
    expect(db.compactSwitchOrVacuumNext()).toBe(false)
    db.compactStep(ROOM, 7)
    expect([db.compactSwitchOrVacuumNext(), shape(db)]).toEqual([true, 'table'])
    // One already copied, changed.
    db.raw.prepare('UPDATE tk_events SET inTok = inTok + 1 WHERE rowid = 5').run()
    expect(db.compactSwitchOrVacuumNext()).toBe(false)
    db.compactStep(ROOM, 7)
    expect([db.compactSwitchOrVacuumNext(), shape(db)]).toEqual([true, 'table'])
    db.compactStep(ROOM, 7)
    expect(shape(db)).toBe('view')
  })

  it('the totals kept for builds from before MP9 are left as they are on a compact store, which none of them can open', () => {
    const db = tk()
    seed(db)
    compactAll(db)
    const old = () => ['tk_daily', 'tk_heatmap'].map((t) => db.raw.prepare(`SELECT * FROM ${t} ORDER BY 1, 2, 3, 4, 5`).all())
    const before = old()
    expect(before.map((rows) => rows.length > 0)).toEqual([true, true])
    db.insertEvents(turns(100, 130))
    expect(old()).toEqual(before)
    // This build's own totals take them.
    expect(db.querySummary(PRICING, {}, NOW).kpis.lifeToDateCostUsd).toBeGreaterThan(0)
    expect((db.raw.prepare('SELECT SUM(msgCount) AS n FROM tk_daily2').get() as { n: number }).n).toBe(db.eventCount())
  })

  it('a build from before it cannot open a compact store, and writes nothing', () => {
    const db = tk()
    seed(db)
    compactAll(db)
    const before = sums(db)
    db.close()
    // The released build leaves its handle open when its open fails: it is
    // closed here, so the folder can go.
    const handles = new Set<Database.Database>()
    const exec = Database.prototype.exec
    const spy = vi.spyOn(Database.prototype, 'exec').mockImplementation(function (this: Database.Database, sql: string) { handles.add(this); return exec.call(this, sql) })
    try {
      expect(() => openReleasedTkDb(dbPath)).toThrow(/views may not be indexed/)
    } finally {
      spy.mockRestore()
      for (const handle of handles) handle.close()
    }
    const again = tk()
    expect(sums(again)).toEqual(before)
    expect(again.compactStep(ROOM)).toMatchObject({ state: 'done', finished: true })
  })

  it('a build from before it that runs part way through adds its turns, and they are carried', () => {
    const db = tk()
    seed(db)
    const count = db.eventCount()
    db.compactStep(ROOM, 7)
    db.compactStep(ROOM, 7)
    db.close()
    const released = openReleasedTkDb(dbPath)
    expect(released.insertEvents([{ ...turn(0), dedupKey: 'c:released:1' }, turn(2)])).toBe(1)
    released.close()
    const next = tk()
    compactAll(next)
    expect(next.eventCount()).toBe(count + 1)
    expect(next.insertEvents([{ ...turn(0), dedupKey: 'c:released:1' }])).toBe(0)
  })

  it('an empty store changes at once', () => {
    const db = tk()
    compactAll(db)
    expect(shape(db)).toBe('view')
    db.insertEvents(turns(0, 8))
    expect(db.eventCount()).toBe(8)
    expect(db.getSessionCwd(SESSIONS[0])).toBe('F:\\proj-0')
  })

  it('a key is the first 16 bytes of SHA-256 of its text, so every later build reads it the same', () => {
    const db = tk()
    compactAll(db)
    db.insertEvents([{ ...turn(0), dedupKey: 'c:msg_1:req_1' }])
    const row = db.raw.prepare('SELECT lower(hex(k)) AS k FROM tk_turn_keys').get() as { k: string }
    expect(row.k).toBe(createHash('sha256').update('c:msg_1:req_1').digest('hex').slice(0, 32))
  })
})
