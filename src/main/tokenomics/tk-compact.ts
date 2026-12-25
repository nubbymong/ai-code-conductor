/**
 * The compact shape of the stored turns (TKST43), and the change of a store
 * into it.
 *
 * A store holds one row for each answer an assistant gave, and keeps it for
 * good (the source file is often gone). The first shape kept each turn as
 * texts under a long text key, held twice (the row and its own index), with
 * two more indexes over two of those texts. The compact shape:
 *  - tk_text holds each repeated text once; tk_turns holds a turn as its place
 *    in the ingest order (rid, the old rowid), numbers, and the ids of its texts;
 *  - tk_turn_keys holds each turn's key once, as the first 16 bytes of SHA-256
 *    of the same key text as before;
 *  - tk_events is a VIEW that reads as the old table did, less the key, so every
 *    read, and every change of a turn's account or price name (a trigger writes
 *    those through), is one statement for both shapes. Only the insert of a turn
 *    and the stamp by key are written per shape (the turn writers below).
 *
 * THE KEY. Two turns are one when their key texts are the same, as before. Two
 * DIFFERENT texts would be taken for one only if the first 128 bits of their
 * SHA-256 were equal: among n turns the chance is about n*n/2^129, about
 * 1.5e-19 for ten thousand million turns. It does not happen in practice.
 *
 * THE CHANGE of an existing store goes in steps, each one transaction, so it
 * stops anywhere and goes on the next time: a page of turns is copied and
 * checked, row for row and key for key, while the old table stays the one that
 * is read and written. Triggers note what changes in it behind the copy (they
 * are plain SQL, so a build from before this that runs in between fires them
 * too), and those rows are copied again. Hashed keys come in no order, and
 * writing each into the key table as its turn is copied would rewrite a page of
 * it for almost every turn: they are first set aside in buckets by their first
 * byte, each only added to at its end, and the key table is then built from
 * them bucket by bucket, in key order. When nothing is left, the counts are
 * compared and the old table is replaced by the view, in one transaction (the
 * switch). The file's space is then given back by one VACUUM. Those two steps
 * take long: dropping the old table reads every page of it and its indexes, and
 * the VACUUM writes what is kept again. The worker answers nothing during
 * either, so each waits until the usage page has gone (tokenomics-worker.ts);
 * turns that arrive while the switch waits are copied first, in the steps as
 * before. It asks for room before it starts and before the VACUUM, and a run
 * that goes on with a change begun before asks again at its first step; it
 * leaves the store as it is when there is none. A copy that differs is thrown
 * away, and this version does not try that store again.
 *
 * AN OLDER BUILD. Nothing reads the store's schemaVersion: an older build runs
 * its own CREATE ... IF NOT EXISTS against what is there. On a compact store
 * its CREATE INDEX on tk_events is refused (a view takes no index), so its
 * open fails, it writes nothing, and its usage page shows the database error.
 * This build reads the store as before.
 */
import { createHash } from 'crypto'
import type Database from 'better-sqlite3'

/** Turns copied per step. */
export const TK_COMPACT_PAGE = 5000
/** The buckets keys are set aside in: one is built per step. */
const KEY_BUCKETS = 64
/** The version of the change: a store one version refused is tried by the next. */
const TK_COMPACT_VERSION = '1'
/** Room asked for beside what a step needs. */
const ROOM_MARGIN = 64 * 1024 * 1024

/** A turn's columns, in the old table's order less its key. */
const COLUMNS = ['sessionId', 'provider', 'model', 'priceModel', 'ts', 'day', 'configId', 'projectDir', 'inTok', 'outTok', 'cacheReadTok', 'cacheCreateTok', 'accountKey', 'machine'] as const
/** Those that are texts: in tk_turns they hold the text's id in tk_text. */
const TEXTS: ReadonlySet<string> = new Set(['sessionId', 'provider', 'model', 'priceModel', 'day', 'configId', 'projectDir', 'accountKey', 'machine'])
/** Those a row may leave NULL: no config, and a turn stored by a build from before the machine (read as this computer's). */
const NULLABLE: ReadonlySet<string> = new Set(['configId', 'machine'])
const LIST = COLUMNS.join(', ')

const TABLES = `
CREATE TABLE tk_text (id INTEGER PRIMARY KEY, s TEXT NOT NULL UNIQUE);
CREATE TABLE tk_turns (rid INTEGER PRIMARY KEY, ${COLUMNS.map((c) => `${c} INTEGER${NULLABLE.has(c) ? '' : ' NOT NULL'}`).join(', ')});
CREATE INDEX idx_turns_session ON tk_turns(sessionId);
CREATE TABLE tk_turn_keys (k BLOB PRIMARY KEY, rid INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE tk_turn_keys_aside (bucket INTEGER NOT NULL, rid INTEGER NOT NULL, k BLOB NOT NULL, PRIMARY KEY (bucket, rid)) WITHOUT ROWID;
`

/** The compact turns read as the old table's columns, less its key. A session
 *  is joined, not looked up, so a query by session uses the session index. */
const viewSql = (name: string): string => `CREATE VIEW ${name} AS SELECT t.rid AS rowid, ${COLUMNS.map((c) => (
  c === 'sessionId' ? 'sid.s AS sessionId' : c === 'machine' ? "COALESCE((SELECT s FROM tk_text WHERE id = t.machine), '') AS machine"
    : TEXTS.has(c) ? `(SELECT s FROM tk_text WHERE id = t.${c}) AS ${c}` : `t.${c} AS ${c}`
)).join(', ')} FROM tk_turns t LEFT JOIN tk_text sid ON sid.id = t.sessionId`

/** A turn's account or price name changed through the view. */
const VIEW_WRITE = `CREATE TRIGGER tk_events_write INSTEAD OF UPDATE OF accountKey, priceModel ON tk_events
BEGIN
  INSERT OR IGNORE INTO tk_text(s) VALUES (NEW.accountKey), (NEW.priceModel);
  UPDATE tk_turns SET accountKey = (SELECT id FROM tk_text WHERE s = NEW.accountKey),
    priceModel = (SELECT id FROM tk_text WHERE s = NEW.priceModel) WHERE rid = OLD.rowid;
END`

/** What changes in the old table behind the copy, noted for another copy. */
const captureSql = (when: 'insert' | 'update' | 'delete'): string => {
  const row = when === 'insert' ? 'NEW' : 'OLD'
  return `CREATE TRIGGER tk_turns_capture_${when} AFTER ${when.toUpperCase()} ON tk_events
    WHEN ${row}.rowid <= (SELECT CAST(value AS INTEGER) FROM tk_meta WHERE key = 'compactRowid')
  BEGIN INSERT OR IGNORE INTO tk_turns_changed(rid, dedupKey) VALUES (${row}.rowid, ${row}.dedupKey); END`
}

/** The 16 bytes a turn's key text is kept as. */
const turnKey = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest().subarray(0, 16)

/** The SQL functions the compact shape's statements key a turn with: the text
 *  is hashed as SQLite holds it, whether it comes from a parameter or a column;
 *  and the bucket of a key, in key order. */
export function tkRegisterTurnKey(sqlite: Database.Database): void {
  sqlite.function('tk_turn_key', { deterministic: true }, (text: unknown) => (typeof text === 'string' ? turnKey(text) : null))
  sqlite.function('tk_key_bucket', { deterministic: true }, (k: unknown) => (Buffer.isBuffer(k) ? Math.floor((k[0] * KEY_BUCKETS) / 256) : null))
}

/** True when the store's turns are in the compact shape. */
export function tkIsCompact(sqlite: Database.Database): boolean {
  return (sqlite.prepare("SELECT type FROM sqlite_master WHERE name = 'tk_events'").get() as { type?: string } | undefined)?.type === 'view'
}

/** 2.1.3-beta.44: the machine's column in the compact tables of a store that has them without it (compact, or a copy under way),
 *  with the views made again over it. The caller holds a transaction. */
export function tkAddMachine(sqlite: Database.Database): void {
  const cols = (t: string): string[] => (sqlite.pragma(`table_info(${t})`) as Array<{ name: string }>).map((c) => c.name)
  if (cols('tk_turns').length === 0) return
  if (!cols('tk_turns').includes('machine')) sqlite.exec('ALTER TABLE tk_turns ADD COLUMN machine INTEGER')
  for (const view of ['tk_events', 'tk_turns_check']) {
    const made = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'view' AND name = ?").get(view)
    if (!made || cols(view).includes('machine')) continue
    // Dropping a view drops its write trigger with it.
    sqlite.exec(`DROP VIEW ${view}`)
    sqlite.exec(viewSql(view))
    if (view === 'tk_events') sqlite.exec(VIEW_WRITE)
  }
}

/** The two writes of a turn that differ by shape. */
export interface TkTurnWriter {
  /** A batch of writes begins, inside its transaction. */
  begin(): void
  /** As INSERT OR IGNORE: changes 0 when the turn is stored already, or its row
   *  is refused. */
  insert(row: Record<string, unknown>): { changes: number; lastInsertRowid: number | bigint }
  /** A stored turn with no account takes one, by its key, from the same
   *  machine's line ('' this computer). Returns rows changed. */
  restamp(dedupKey: string, accountKey: string, machine: string): number
  /** The stored turn of this key goes, where it is a machine's: the session it
   *  was in, else null. */
  dropMachine(dedupKey: string): string | null
}

export function tkTextTurnWriter(sqlite: Database.Database): TkTurnWriter {
  const insert = sqlite.prepare(`INSERT OR IGNORE INTO tk_events (dedupKey, ${LIST}) VALUES (@dedupKey, ${COLUMNS.map((c) => `@${c}`).join(', ')})`)
  const restamp = sqlite.prepare("UPDATE tk_events SET accountKey = @accountKey WHERE dedupKey = @dedupKey AND accountKey = '' AND machine = @machine")
  const machines = sqlite.prepare("SELECT sessionId FROM tk_events WHERE dedupKey = ? AND machine <> ''")
  const drop = sqlite.prepare("DELETE FROM tk_events WHERE dedupKey = ? AND machine <> ''")
  return {
    begin: () => {},
    dropMachine: (dedupKey) => {
      const held = machines.get(dedupKey) as { sessionId: string } | undefined
      if (!held) return null
      drop.run(dedupKey)
      return held.sessionId
    },
    insert: (row) => insert.run(row),
    restamp: (dedupKey, accountKey, machine) => restamp.run({ dedupKey, accountKey, machine }).changes,
  }
}

/** The caller holds a transaction: the turn and its key are stored together. */
export function tkCompactTurnWriter(sqlite: Database.Database): TkTurnWriter {
  const stored = sqlite.prepare('SELECT 1 FROM tk_turn_keys WHERE k = ?')
  const textId = sqlite.prepare('SELECT id FROM tk_text WHERE s = ?')
  const addText = sqlite.prepare('INSERT INTO tk_text(s) VALUES (?)')
  const turn = sqlite.prepare(`INSERT OR IGNORE INTO tk_turns (${LIST}) VALUES (${COLUMNS.map(() => '?').join(', ')})`)
  const key = sqlite.prepare('INSERT INTO tk_turn_keys (k, rid) VALUES (?, ?)')
  // A turn stored before the machine's column holds none, which is this computer's.
  const restamp = sqlite.prepare("UPDATE tk_turns SET accountKey = ? WHERE rid = (SELECT rid FROM tk_turn_keys WHERE k = ?) AND accountKey = ? AND COALESCE((SELECT s FROM tk_text WHERE id = tk_turns.machine), '') = ?")
  const machines = sqlite.prepare(`SELECT t.rid AS rid, sid.s AS sessionId FROM tk_turns t JOIN tk_text sid ON sid.id = t.sessionId
    WHERE t.rid = (SELECT rid FROM tk_turn_keys WHERE k = ?) AND COALESCE((SELECT s FROM tk_text WHERE id = t.machine), '') <> ''`)
  const dropTurn = sqlite.prepare('DELETE FROM tk_turns WHERE rid = ?')
  const dropKey = sqlite.prepare('DELETE FROM tk_turn_keys WHERE k = ?')
  // The ids of the texts this batch has met: a session's turns share nearly
  // all of theirs. A batch that fails takes its new ids back with it, so each
  // batch begins with none.
  const ids = new Map<string, number | bigint>()
  const idOf = (text: unknown): number | bigint | null => {
    // Only no config at all is no text; anything else would be lost in silence.
    if (text === null) return null
    if (typeof text !== 'string') throw new TypeError(`a stored turn's text is not a text: ${typeof text}`)
    let id = ids.get(text)
    if (id === undefined) {
      id = (textId.get(text) as { id: number } | undefined)?.id ?? addText.run(text).lastInsertRowid
      ids.set(text, id)
    }
    return id
  }
  return {
    begin: () => ids.clear(),
    dropMachine: (dedupKey) => {
      const k = turnKey(dedupKey)
      const held = machines.get(k) as { rid: number; sessionId: string } | undefined
      if (!held) return null
      dropTurn.run(held.rid)
      dropKey.run(k)
      return held.sessionId
    },
    insert: (row) => {
      // As the old shape's named parameters: a field the row does not hold
      // throws, and its batch is taken back.
      for (const c of COLUMNS) if (!(c in row)) throw new RangeError(`Missing named parameter "${c}"`)
      if (typeof row.dedupKey !== 'string') throw new RangeError('Missing named parameter "dedupKey"')
      const k = turnKey(row.dedupKey)
      if (stored.get(k)) return { changes: 0, lastInsertRowid: 0 }
      const info = turn.run(...COLUMNS.map((c) => (TEXTS.has(c) ? idOf(row[c]) : row[c])))
      if (info.changes) key.run(k, info.lastInsertRowid)
      return info
    },
    restamp: (dedupKey, accountKey, machine) => restamp.run(idOf(accountKey), turnKey(dedupKey), idOf(''), machine).changes,
  }
}

/** Where the change stands: 'copy' (turns being copied; the old table is in
 *  use), 'vacuum' (switched; the space is to be given back), 'done',
 *  'no-room' (the room check said no; asked again next time), 'refused' (a copy
 *  differed; the old table stays). */
export type TkCompactState = 'copy' | 'vacuum' | 'done' | 'no-room' | 'refused'
export interface TkCompactStep {
  state: TkCompactState
  /** No further step does anything now. */
  finished: boolean
  /** The file's size before the change and after it, on the step that gave the space back. */
  bytesBefore?: number
  bytesAfter?: number
}

export interface TkCompactor {
  step(hasRoom: (needBytes: number) => boolean, maxRows?: number): TkCompactStep
  /** True when the next step takes long: the switch or the VACUUM. */
  switchOrVacuumNext(): boolean
}

class CopyDiffers extends Error {}

/** `onSwitched` runs when the old table has been replaced by the view. */
export function tkCompactor(sqlite: Database.Database, opts: { onSwitched: () => void; log?: (message: string) => void }): TkCompactor {
  const getMeta = sqlite.prepare('SELECT value FROM tk_meta WHERE key = ?')
  const putMeta = sqlite.prepare('INSERT INTO tk_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  const dropMeta = sqlite.prepare('DELETE FROM tk_meta WHERE key = ?')
  const meta = (key: string): string | undefined => (getMeta.get(key) as { value?: string } | undefined)?.value
  const setMeta = (key: string, value: string): void => { putMeta.run(key, value) }
  const pragma = (name: string): number => Number(sqlite.pragma(name, { simple: true }))
  const refused = `refused:${TK_COMPACT_VERSION}`
  /** This run has been told there is room for the copy. */
  let roomAsked = false
  /** The statements a step runs, each prepared once however many rows or steps
   *  it serves. */
  const statements = new Map<string, Database.Statement>()
  const prepared = (sql: string): Database.Statement => {
    let statement = statements.get(sql)
    if (!statement) statements.set(sql, (statement = sqlite.prepare(sql)))
    return statement
  }

  /** The tables the change makes, gone: a refused copy, or one begun anew. */
  const dropCopy = (): void => {
    sqlite.exec(`DROP TRIGGER IF EXISTS tk_turns_capture_insert; DROP TRIGGER IF EXISTS tk_turns_capture_update;
      DROP TRIGGER IF EXISTS tk_turns_capture_delete; DROP VIEW IF EXISTS tk_turns_check; DROP TABLE IF EXISTS tk_turns_changed;
      DROP TABLE IF EXISTS tk_turns; DROP TABLE IF EXISTS tk_turn_keys; DROP TABLE IF EXISTS tk_turn_keys_aside;
      DROP TABLE IF EXISTS tk_text;`)
    dropMeta.run('compactRowid')
    dropMeta.run('compactBucket')
  }

  const start = sqlite.transaction((fileBytes: number): void => {
    // No statement reads tk_events by day: its pages go to the copy.
    sqlite.exec('DROP INDEX IF EXISTS idx_events_day')
    dropCopy()
    sqlite.exec(TABLES)
    sqlite.exec(viewSql('tk_turns_check'))
    sqlite.exec('CREATE TABLE tk_turns_changed (rid INTEGER PRIMARY KEY, dedupKey TEXT)')
    for (const when of ['insert', 'update', 'delete'] as const) sqlite.exec(captureSql(when))
    setMeta('compactRowid', '0')
    setMeta('compactBytes', String(fileBytes))
    setMeta('compactState', 'copy')
  })

  /** Copies the old table's rows of a rowid range and checks them: every
   *  column of every row the same both ways, and every key held for its row,
   *  set aside for its bucket while the key table is not built yet. */
  const copyRange = (lo: number, hi: number, aside: boolean): void => {
    const range = { lo, hi }
    const rows = 'rowid > @lo AND rowid <= @hi'
    const each = 'FROM tk_events e WHERE e.rowid > @lo AND e.rowid <= @hi'
    prepared(`INSERT OR IGNORE INTO tk_text(s) ${[...TEXTS].map((c) => `SELECT ${c} FROM tk_events WHERE ${rows}`).join(' UNION ')}`).run(range)
    prepared(`INSERT INTO tk_turns (rid, ${LIST}) SELECT e.rowid, ${COLUMNS.map((c) => (
      TEXTS.has(c) ? `(SELECT id FROM tk_text WHERE s = e.${c})` : `e.${c}`
    )).join(', ')} ${each}`).run(range)
    prepared(aside
      ? `INSERT INTO tk_turn_keys_aside (bucket, rid, k) SELECT tk_key_bucket(tk_turn_key(e.dedupKey)), e.rowid, tk_turn_key(e.dedupKey) ${each}`
      : `INSERT INTO tk_turn_keys (k, rid) SELECT tk_turn_key(e.dedupKey), e.rowid ${each} ORDER BY 1`).run(range)
    const old = `SELECT rowid, ${LIST} FROM tk_events WHERE ${rows}`
    const copy = `SELECT rowid, ${LIST} FROM tk_turns_check WHERE ${rows}`
    const keyHeld = aside
      ? '(SELECT k FROM tk_turn_keys_aside WHERE bucket = tk_key_bucket(tk_turn_key(e.dedupKey)) AND rid = e.rowid) IS NOT tk_turn_key(e.dedupKey)'
      : '(SELECT rid FROM tk_turn_keys WHERE k = tk_turn_key(e.dedupKey)) IS NOT e.rowid'
    const { bad } = prepared(`SELECT EXISTS(${old} EXCEPT ${copy}) OR EXISTS(${copy} EXCEPT ${old})
      OR EXISTS(SELECT 1 ${each} AND ${keyHeld}) AS bad`).get(range) as { bad: number }
    if (bad) throw new CopyDiffers(`the copy of turns ${lo + 1} to ${hi} differs from the stored ones`)
  }

  /** One bucket of the keys set aside goes into the key table, in key order. */
  const buildKeys = (bucket: number): void => {
    prepared('INSERT INTO tk_turn_keys (k, rid) SELECT k, rid FROM tk_turn_keys_aside WHERE bucket = ? ORDER BY k').run(bucket)
    setMeta('compactBucket', String(bucket + 1))
    if (bucket + 1 === KEY_BUCKETS) sqlite.exec('DROP TABLE tk_turn_keys_aside')
  }

  /** Rows that changed behind the copy, copied again as they are now. */
  const copyAgain = (changed: Array<{ rid: number; dedupKey: string | null }>, aside: boolean): void => {
    const forgetKey = prepared('DELETE FROM tk_turn_keys WHERE k = tk_turn_key(@dedupKey) AND rid = @rid')
    const forgetAside = aside ? prepared('DELETE FROM tk_turn_keys_aside WHERE bucket = tk_key_bucket(tk_turn_key(@dedupKey)) AND rid = @rid') : null
    const forgetTurn = prepared('DELETE FROM tk_turns WHERE rid = ?')
    const noted = prepared('DELETE FROM tk_turns_changed WHERE rid = ?')
    for (const row of changed) {
      forgetKey.run(row)
      forgetAside?.run(row)
      forgetTurn.run(row.rid)
      copyRange(row.rid - 1, row.rid, aside)
      noted.run(row.rid)
    }
  }

  /** The old table replaced by the view, once the counts agree. */
  const switchOver = (): void => {
    const n = sqlite.prepare('SELECT (SELECT COUNT(*) FROM tk_events) AS old, (SELECT COUNT(*) FROM tk_turns) AS turns, (SELECT COUNT(*) FROM tk_turn_keys) AS keys').get() as { old: number; turns: number; keys: number }
    if (n.turns !== n.old || n.keys !== n.old) throw new CopyDiffers(`the copy holds ${n.turns} turns and ${n.keys} keys for ${n.old} stored`)
    // Dropping the table drops its indexes and the capture triggers with it.
    sqlite.exec('DROP VIEW tk_turns_check; DROP TABLE tk_events; DROP TABLE tk_turns_changed;')
    sqlite.exec(viewSql('tk_events'))
    sqlite.exec(VIEW_WRITE)
    setMeta('schemaVersion', '3')
    setMeta('compactState', 'vacuum')
    dropMeta.run('compactRowid')
    dropMeta.run('compactBucket')
  }

  /** One transaction: a bucket of keys, else the rows that changed behind the
   *  copy, else the next page of turns, else (every turn copied) the start of
   *  the key table or, with it built, the switch. True when it switched. */
  const copyStep = sqlite.transaction((maxRows: number): boolean => {
    const bucket = meta('compactBucket')
    if (bucket !== undefined && Number(bucket) < KEY_BUCKETS) {
      buildKeys(Number(bucket))
      return false
    }
    const aside = bucket === undefined
    const changed = prepared('SELECT rid, dedupKey FROM tk_turns_changed ORDER BY rid LIMIT ?').all(maxRows) as Array<{ rid: number; dedupKey: string | null }>
    if (changed.length > 0) {
      copyAgain(changed, aside)
      return false
    }
    const lo = Number(meta('compactRowid'))
    const { hi } = prepared('SELECT MAX(rowid) AS hi FROM (SELECT rowid FROM tk_events WHERE rowid > ? ORDER BY rowid LIMIT ?)').get(lo, maxRows) as { hi: number | null }
    if (hi !== null) {
      copyRange(lo, hi, aside)
      setMeta('compactRowid', String(hi))
      return false
    }
    if (aside) {
      setMeta('compactBucket', '0')
      return false
    }
    switchOver()
    return true
  })

  const refuse = sqlite.transaction((): void => {
    dropCopy()
    setMeta('compactState', refused)
  })

  /** What a change begun in an earlier run still needs: the share of the turns
   *  not yet copied, of what the whole copy was asked for; an eighth at least,
   *  for the key table and the switch. */
  const roomForTheRest = (): number => {
    const copied = Number(meta('compactRowid') ?? 0)
    const { last } = sqlite.prepare('SELECT MAX(rowid) AS last FROM tk_events').get() as { last: number | null }
    const left = meta('compactBucket') === undefined && last ? Math.max(0, last - copied) / last : 0
    return Math.ceil((Number(meta('compactBytes') ?? 0) / 2) * Math.max(left, 1 / 8)) + ROOM_MARGIN
  }

  const reclaim = (hasRoom: (needBytes: number) => boolean): TkCompactStep => {
    const pageSize = pragma('page_size')
    const kept = (pragma('page_count') - pragma('freelist_count')) * pageSize
    // A VACUUM writes the kept data twice: its copy and its log.
    if (!hasRoom(2 * kept + ROOM_MARGIN)) return { state: 'no-room', finished: true }
    sqlite.exec('VACUUM')
    const before = Number(meta('compactBytes') ?? 0)
    setMeta('compactState', 'done')
    sqlite.pragma('wal_checkpoint(TRUNCATE)')
    return { state: 'done', finished: true, bytesBefore: before, bytesAfter: pragma('page_count') * pageSize }
  }

  /** The switch is next when every turn is copied and the key table built, and
   *  no turn waits: none changed behind the copy, none past the last copied. */
  const switchNext = (): boolean => meta('compactState') === 'copy' && Number(meta('compactBucket')) >= KEY_BUCKETS
    && !prepared('SELECT 1 FROM tk_turns_changed LIMIT 1').get()
    && !prepared('SELECT 1 FROM tk_events WHERE rowid > ? LIMIT 1').get(Number(meta('compactRowid')))

  return {
    switchOrVacuumNext: () => (tkIsCompact(sqlite) ? meta('compactState') === 'vacuum' : switchNext()),
    step: (hasRoom, maxRows = TK_COMPACT_PAGE) => {
      const state = meta('compactState')
      if (tkIsCompact(sqlite)) return state === 'vacuum' ? reclaim(hasRoom) : { state: 'done', finished: true }
      if (state === refused) return { state: 'refused', finished: true }
      try {
        if (state !== 'copy') {
          // The copy and its log, beside the old rows: half the file is ample.
          const fileBytes = pragma('page_count') * pragma('page_size')
          if (!hasRoom(Math.ceil(fileBytes / 2) + ROOM_MARGIN)) return { state: 'no-room', finished: true }
          start.immediate(fileBytes)
        } else if (!roomAsked && !hasRoom(roomForTheRest())) {
          return { state: 'no-room', finished: true }
        }
        roomAsked = true
        if (!copyStep.immediate(Math.max(1, Math.floor(maxRows)))) return { state: 'copy', finished: false }
        opts.onSwitched()
        return { state: 'vacuum', finished: false }
      } catch (err) {
        // A copy that differs, or a row the copy cannot hold, is the same the
        // next time: it is thrown away. Anything else (a full or failing disk)
        // has rolled its step back, and a later step goes on from where it was.
        const code = String((err as { code?: unknown } | null)?.code ?? '')
        if (!(err instanceof CopyDiffers) && !code.startsWith('SQLITE_CONSTRAINT')) throw err
        refuse.immediate()
        opts.log?.(`[tokenomics] the stored usage keeps its old shape: ${err instanceof Error ? err.message : String(err)}`)
        return { state: 'refused', finished: true }
      }
    },
  }
}
