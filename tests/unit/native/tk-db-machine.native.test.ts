/**
 * The machine a turn came from (2.1.3-beta.44): one new column, added by the
 * store's own upgrade step on a store of 2.1.2, of beta 42 and of beta 43 (each
 * made up here), with every total the same before and after; a message met here
 * and on a machine counted once; a machine left out taking its rows and no
 * other's; and the worker reading the copies (logging/machine-copies.ts).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { openTkDb, type TkDb } from '../../../src/main/tokenomics/tk-db'
import { openTkDb as openReleasedTkDb } from '../../fixtures/tokenomics/tk-db-v1'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport, type FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { copiesRoot, copyId, copyName, copyPath, digestOf, forgetMachineCopies, writeCopyMeta } from '../../../src/main/logging/machine-copies'
import { createMachineConversations } from '../../../src/main/logging/machine-conversations'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper/signals'
import { LOGGING_CONSENT_VERSION } from '../../../src/shared/logging-consent-version'
import type { TranscriptFormat } from '../../../src/main/tokenomics/tk-parse'
import { describeBothShapes, openShaped } from './tk-store-shapes'
import { tkFolders } from '../../helpers/tk-folders'

const PRICING = { 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }
const T1 = Date.parse('2026-06-01T10:00:00Z')
const DID_A = 'a'.repeat(32)
const DID_B = 'b'.repeat(32)
const ev = (i: number, extra: Record<string, unknown> = {}): any => ({
  dedupKey: `c:m${i}:r${i}`, sessionId: 's1', provider: 'claude', model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8',
  ts: T1 + i * 3_600_000, cwd: 'F:\\proj', inTok: 1000 + i, outTok: 10 + i, cacheReadTok: 0, cacheCreateTok: 0, configId: 'a', ...extra,
})

let tmp: string
beforeEach(() => { tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'tkm-'))) })
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }) })

const sums = (raw: Database.Database) => ({
  turns: raw.prepare('SELECT COUNT(*) AS n, SUM(inTok) AS i, SUM(outTok) AS o FROM tk_events').get(),
  sessions: raw.prepare('SELECT COUNT(*) AS n, SUM(inTok) AS i, SUM(outTok) AS o, SUM(msgCount) AS m FROM tk_sessions').get(),
})
const columns = (raw: Database.Database, table: string) => (raw.pragma(`table_info(${table})`) as Array<{ name: string }>).map((c) => c.name)
const rebuilt = (db: TkDb) => { if (!db.rollupsDirty()) return; db.beginRollupRebuild(); while (!db.stepRollupRebuild(100).finished) { /* step */ } }
const cost = (db: TkDb) => { rebuilt(db); return db.querySummary(PRICING, {}, T1 + 86_400_000).kpis.lifeToDateCostUsd }

describe('the machine column on a store of an earlier build', () => {
  const made: Record<string, (p: string) => void> = {
    '2.1.2': (p) => {
      const db = openReleasedTkDb(p)
      db.insertEvents([ev(1), ev(2)])
      db.close()
    },
    'beta 42 (the text shape)': (p) => {
      const db = openTkDb(p)
      db.insertEvents([ev(1), ev(2)])
      db.close()
      const raw = new Database(p)
      raw.exec('ALTER TABLE tk_events DROP COLUMN machine; ALTER TABLE tk_sessions DROP COLUMN machine')
      raw.close()
    },
    'beta 43 (the compact shape)': (p) => {
      const db = openTkDb(p)
      db.insertEvents([ev(1), ev(2)])
      while (!db.compactStep(() => true).finished) { /* a page at a time */ }
      db.close()
      const raw = new Database(p)
      const view = (raw.prepare("SELECT sql FROM sqlite_master WHERE name = 'tk_events'").get() as { sql: string }).sql
      const triggers = raw.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'tk_events'").all() as Array<{ sql: string }>
      const without = view.replace(/, COALESCE\(\(SELECT s FROM tk_text WHERE id = t\.machine\), ''\) AS machine/, '')
      expect(without).not.toBe(view)
      raw.exec('DROP VIEW tk_events; ALTER TABLE tk_turns DROP COLUMN machine; ALTER TABLE tk_sessions DROP COLUMN machine')
      raw.exec(without)
      for (const t of triggers) raw.exec(t.sql)
      raw.close()
    },
  }

  for (const [name, make] of Object.entries(made)) {
    it(`${name}: every total is the same after the upgrade, and every turn is this computer's`, () => {
      const p = path.join(tmp, 'tk.db')
      make(p)
      const before = new Database(p)
      const then = sums(before)
      expect(columns(before, 'tk_sessions')).not.toContain('machine')
      before.close()
      const db = openTkDb(p)
      expect(sums(db.raw)).toEqual(then)
      expect(db.raw.prepare('SELECT DISTINCT machine FROM tk_events').all()).toEqual([{ machine: '' }])
      expect(columns(db.raw, 'tk_sessions')).toContain('machine')
      expect(db.insertEvents([ev(3)])).toBe(1)
      expect(cost(db)).toBeGreaterThan(0)
      db.close()
      // Opened again: nothing more to add.
      const again = openTkDb(p)
      expect(again.eventCount()).toBe(3)
      again.close()
    })
  }

  it('a 2.1.2 store upgraded opens with the released 2.1.2 store code, and a compact store takes a row written without the machine', () => {
    const p = path.join(tmp, 'tk.db')
    made['2.1.2'](p)
    openTkDb(p).close()
    const older = openReleasedTkDb(p)
    expect(older.insertEvents([ev(9)])).toBe(1)
    older.close()
    const q = path.join(tmp, 'compact.db')
    made['beta 43 (the compact shape)'](q)
    openTkDb(q).close()
    const raw = new Database(q)
    // Beta 43 writes the columns it knows.
    const cols = columns(raw, 'tk_turns').filter((c) => c !== 'machine' && c !== 'rid')
    raw.exec(`INSERT INTO tk_turns (${cols.join(', ')}) SELECT ${cols.join(', ')} FROM tk_turns LIMIT 1`)
    expect(raw.prepare('SELECT machine FROM tk_events ORDER BY rowid DESC LIMIT 1').get()).toEqual({ machine: '' })
    raw.close()
  })
})

describeBothShapes('turns of machines', () => {
  it('counts a message met here and on a machine once, as this computer\'s, either way round', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1), ev(2, { machine: DID_A, sessionId: 's2' })])
    // The machine's turn met here gives way: one row is stored for it, this computer's.
    expect(db.insertEvents([ev(1, { machine: DID_A }), ev(2, { sessionId: 's2' })])).toBe(1)
    expect(db.eventCount()).toBe(2)
    expect(db.forgetMachine(DID_A)).toBe(0)
    expect(db.eventCount()).toBe(2)
    db.close()
  })

  it('a machine left out takes its turns and sessions, and moves no other figure', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1), ev(2, { machine: DID_B, sessionId: 's-b' })])
    const without = { ...sums(db.raw), cost: cost(db) }
    db.insertEvents([ev(3, { machine: DID_A, sessionId: 's-a' }), ev(4, { machine: DID_A }), ev(5, { machine: DID_A, sessionId: 's-a' })])
    db.setFileCursor({ path: path.join(tmp, DID_A, 'x.jsonl'), size: 1, mtime: 1, lastOffset: 1, lastIngestedAt: 1, scannedTo: 1, readMark: '' })
    expect(db.forgetMachine(DID_A)).toBe(3)
    expect({ ...sums(db.raw), cost: cost(db) }).toEqual(without)
    expect(db.listFilePaths()).toEqual([])
    // Ticked again, its turns come in again.
    expect(db.insertEvents([ev(3, { machine: DID_A, sessionId: 's-a' })])).toBe(1)
    db.close()
  })
})

describeBothShapes('a machine\'s session is its own', () => {
  const here = { cwd: 'F:\\here', configId: 'cfg-here', accountKey: 'claude:acct-here', model: 'claude-opus-4-8' }
  const there = { machine: DID_A, cwd: '/home/pat/garden', configId: null, accountKey: 'claude:acct-there', model: 'claude-opus-4-1' }
  const sessions = (db: TkDb) => {
    rebuilt(db)
    return db.querySessions(PRICING, {}).rows.map((r) => {
      const d = db.querySessionDetail(PRICING, r.key ?? r.sessionId)!
      return { id: d.sessionId, machine: r.key !== undefined, n: d.msgCount, dir: d.projectDir, account: d.accountKey, config: d.configId, models: d.byModel.map((m) => m.model) }
    }).sort((a, b) => Number(a.machine) - Number(b.machine))
  }
  const local = (n: number) => ({ id: 's1', machine: false, n, dir: 'F:\\here', account: 'claude:acct-here', config: 'cfg-here', models: ['claude-opus-4-8'] })
  const away = (n: number) => ({ id: 's1', machine: true, n, dir: '/home/pat/garden', account: 'claude:acct-there', config: null, models: ['claude-opus-4-1'] })

  it('a message met on a machine first and here after is this computer\'s: its figures, account, folder and model', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1, there), ev(2, there)])
    expect(db.insertEvents([ev(1, here)])).toBe(1)
    expect(db.eventCount()).toBe(2)
    expect(sessions(db)).toEqual([local(1), away(1)])
    const only = openShaped(path.join(tmp, 'only.db'))
    only.insertEvents([ev(1, here), ev(2, there)])
    expect(cost(db)).toBeCloseTo(cost(only), 9)
    only.close()
    db.close()
  })

  it('a machine\'s turns of a session id that is this computer\'s too never join that session, its account or its turns', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1, { ...here, accountKey: '' })])
    db.setSessionAccount('s1', 'claude:acct-here', T1)
    db.insertEvents([ev(1, there), ev(2, { ...there, accountKey: '' })])
    rebuilt(db)
    const rows = db.querySessions(PRICING, {}).rows
    expect(rows.map((r) => [r.sessionId, r.key !== undefined, r.msgCount, r.accountKey]).sort()).toEqual([['s1', false, 1, 'claude:acct-here'], ['s1', true, 1, '']])
    expect(db.querySessions(PRICING, { search: 's1' }).rows).toHaveLength(2)
    expect(db.querySessions(PRICING, { search: DID_A.slice(0, 8) }).rows).toEqual([])
    db.close()
  })

  it('a machine\'s turn never stamps an account on a turn of this computer', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1, { ...here, accountKey: '' })])
    expect(db.insertEvents([ev(1, there)])).toBe(0)
    expect(db.raw.prepare('SELECT accountKey, machine FROM tk_events').all()).toEqual([{ accountKey: '', machine: '' }])
    expect(sessions(db)).toEqual([{ ...local(1), account: '' }])
    db.close()
  })

  it('says the figures hold a machine\'s usage only while a turn of one is stored', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    db.insertEvents([ev(1, here)])
    expect(db.querySummary(PRICING, {}, T1).machines).toBeUndefined()
    db.insertEvents([ev(2, there)])
    expect(db.querySummary(PRICING, {}, T1).machines).toBe(true)
    db.forgetMachine(DID_A)
    expect(db.querySummary(PRICING, {}, T1).machines).toBeUndefined()
    db.close()
  })

  it('a message two machines hold is still counted once one of them is left out', () => {
    const db = openShaped(path.join(tmp, 'tk.db'))
    const dir = path.join(tmp, 'machine-conversations')
    const cursor = (p: string) => ({ path: p, size: 1, mtime: 1, lastOffset: 1, lastIngestedAt: 1, scannedTo: 1, readMark: '' })
    db.insertEvents([ev(1, { machine: DID_A }), ev(1, { machine: DID_B })])
    db.setFileCursor(cursor(path.join(dir, DID_A, 'a.jsonl')))
    db.setFileCursor(cursor(path.join(dir, DID_B, 'b.jsonl')))
    db.setFileCursor(cursor(path.join(tmp, 'local.jsonl')))
    expect(db.forgetMachine(DID_A, dir)).toBe(1)
    // The other machine's copy is read again from its start; a file of this computer is not.
    expect(db.listFilePaths()).toEqual([path.join(tmp, 'local.jsonl')])
    expect(db.insertEvents([ev(1, { machine: DID_B })])).toBe(1)
    expect(db.eventCount()).toBe(1)
    db.close()
  })
})

describe('the worker and the copies of machines', () => {
  const usage = (n: number) => JSON.stringify({ type: 'assistant', timestamp: '2026-06-01T10:00:00Z', sessionId: 's1', requestId: `r${n}`, message: { id: `m${n}`, model: 'claude-opus-4-8', usage: { input_tokens: 1_000_000, output_tokens: 0 } } }) + '\n'
  const rollout = [
    { type: 'session_meta', timestamp: '2026-06-01T10:00:00Z', payload: { id: 'cx-9', cwd: '/home/pat/garden', model: 'claude-opus-4-8' } },
    { type: 'event_msg', timestamp: '2026-06-01T10:00:05Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1_000_000, cached_input_tokens: 0, output_tokens: 0 }, last_token_usage: { input_tokens: 1_000_000, cached_input_tokens: 0, output_tokens: 0 } } } },
  ].map((l) => JSON.stringify(l) + '\n').join('')
  /** Waits for what a test expects, with a limit: nothing here goes by how long a pass takes. */
  const until = async (what: string, ok: () => boolean | Promise<boolean>): Promise<void> => {
    // The runner's own limit is the only one, so a slow drive is not a failure.
    void what
    while (!await ok()) await new Promise((r) => setTimeout(r, 10))
  }
  const costs = (total: () => Promise<number>, usd: number) => until(`a total of ${usd}`, async () => Math.abs(await total() - usd) < 1e-4)
  let stop: (() => void) | null = null
  afterEach(() => { stop?.(); stop = null })

  async function copy(did: string, format: TranscriptFormat, text: string, accounts: Array<[number, string]> = [[0, '']]): Promise<string> {
    const root = copiesRoot(path.join(tmp, 'data'))
    const id = copyId(did, format, `h:${digestOf(Buffer.from(text.slice(0, 80)))}`, 0)
    const file = copyName(id, 0, format)
    await writeCopyMeta(root, did, id, { file, format, accounts, len: Buffer.byteLength(text), taken: Buffer.byteLength(text), rev: 0, skipping: false, tail: digestOf(Buffer.from(text).subarray(-1024)), wordsFrom: 0, seenOff: false })
    fs.writeFileSync(copyPath(root, did, file), text)
    return copyPath(root, did, file)
  }

  async function start(watchCbs = new Map<string, (event: string, filename: string | null) => void>(), opened: (file: string) => void = () => {}, configs: Array<{ configId: string; label: string; workingDirectory: string }> = []) {
    const claudeDir = path.join(tmp, 'claude')
    fs.mkdirSync(path.join(claudeDir, 'F--proj'), { recursive: true })
    fs.writeFileSync(path.join(claudeDir, 'F--proj', 's0.jsonl'), usage(1))
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true })
    const watched = new Proxy(fs, {
      get: (target, prop) => (prop === 'watch'
        ? (dir: string, _o: unknown, cb: (e: string, f: string | null) => void) => { watchCbs.set(dir, cb); return { close() {}, on() {} } }
        : prop === 'openSync'
          ? (file: string, flags: string) => { opened(String(file)); return target.openSync(file, flags) }
          : (target as unknown as Record<string | symbol, unknown>)[prop]),
    }) as typeof fs
    const msgs: FromTkWorker[] = []
    const fake = new FakeTkWorkerTransport()
    fake.onMessage((m) => msgs.push(m))
    const w = createTokenomicsWorker(fake.asWorkerSide(), { fs: watched, watchDebounceMs: 5 })
    stop = () => w.stop()
    fake.post({ type: 'open', dbPath: path.join(tmp, 'data', 'tokenomics.db'), pricing: PRICING, configs, ...tkFolders(claudeDir, path.join(tmp, 'codex'))})
    await until('the first index', () => msgs.some((m) => m.type === 'index-progress' && m.filesDone === m.filesTotal))
    return async (): Promise<number> => {
      const id = Math.floor(Math.random() * 1e9)
      const answer = () => msgs.find((m) => m.type === 'query-result' && (m as { id?: number }).id === id) as unknown as { rows: Array<{ kpis: { lifeToDateCostUsd: number } }> } | undefined
      fake.post({ type: 'query', id, kind: 'summary', args: {} })
      await until('the summary', () => answer() !== undefined)
      return answer()!.rows[0].kpis.lifeToDateCostUsd
    }
  }

  it('reads them under their machine, a message here and there once', async () => {
    await copy(DID_A, 'claude-jsonl', usage(1) + usage(2))
    await copy(DID_B, 'codex-rollout', rollout)
    const total = await start()
    // Message 1 once, message 2 of machine A, and machine B's one turn.
    await costs(total, 15)
  })

  it('files a machine\'s folder under no config here, though one works in a folder of that name', async () => {
    await copy(DID_A, 'claude-jsonl', usage(2).replace('"sessionId":"s1"', '"sessionId":"s9","cwd":"/home/pat/garden"'))
    await costs(await start(new Map(), undefined, [{ configId: 'cfg-here', label: 'Garden', workingDirectory: '/home/pat/garden' }]), 10)
    const raw = new Database(path.join(tmp, 'data', 'tokenomics.db'))
    expect(raw.prepare("SELECT COALESCE(configId, '') AS configId, projectDir FROM tk_events WHERE machine <> ''").all()).toEqual([{ configId: '', projectDir: '/home/pat/garden' }])
    raw.close()
  })

  it('gives the event loop back between copies', async () => {
    await copy(DID_A, 'claude-jsonl', usage(2))
    await copy(DID_B, 'claude-jsonl', usage(3))
    let turned = false
    const seen: boolean[] = []
    await start(new Map(), (file) => {
      if (!file.startsWith(copiesRoot(path.join(tmp, 'data')))) return
      seen.push(turned)
      setImmediate(() => { turned = true })
    })
    await until('both copies read', () => seen.length >= 2)
    expect(seen.slice(0, 2)).toEqual([false, true])
  })

  /** The note beside the copy of machine `did`, as it is, and a way to write it anew. */
  const noteBeside = (did: string) => {
    const dir = path.join(copiesRoot(path.join(tmp, 'data')), did)
    const file = path.join(dir, fs.readdirSync(dir).find((n) => n.endsWith('.copy.json'))!)
    return { meta: JSON.parse(fs.readFileSync(file, 'utf8')), write: (meta: unknown) => fs.writeFileSync(file, JSON.stringify(meta)) }
  }
  const filedUnder = () => {
    const raw = new Database(path.join(tmp, 'data', 'tokenomics.db'))
    const rows = raw.prepare("SELECT accountKey FROM tk_events WHERE machine <> '' ORDER BY rowid").all() as Array<{ accountKey: string }>
    raw.close()
    return rows.map((r) => r.accountKey)
  }

  it('reads a copy no further than the length its note gives, so a line added before its note is written is filed as noted', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    const file = await copy(DID_A, 'claude-jsonl', usage(2), [[0, 'claude:acct-a']])
    // Added, and the note beside not written yet.
    fs.appendFileSync(file, usage(3))
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    const total = await start(cbs)
    await costs(total, 10)
    expect(filedUnder()).toEqual(['claude:acct-a'])
    const note = noteBeside(DID_A)
    note.write({ ...note.meta, len: Buffer.byteLength(usage(2) + usage(3)), accounts: [[0, 'claude:acct-a'], [Buffer.byteLength(usage(2)), 'claude:acct-b']] })
    cbs.get(root)!('change', path.relative(root, file))
    await costs(total, 15)
    expect(filedUnder()).toEqual(['claude:acct-a', 'claude:acct-b'])
  })

  it('passes over a copy whose cut is not finished beside it, its note still saying the old length', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    // As a cut leaves it between the rename and the note: the copy already shorter, the note's offsets those of the longer one.
    const longer = Buffer.byteLength(usage(2)) + 200
    const file = await copy(DID_A, 'claude-jsonl', usage(2) + usage(3), [[0, 'claude:acct-a'], [longer, 'claude:acct-b']])
    const note = noteBeside(DID_A)
    note.write({ ...note.meta, len: longer + Buffer.byteLength(usage(3)) })
    fs.writeFileSync(`${file}.tocut`, '')
    await copy(DID_B, 'claude-jsonl', usage(4))
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    await start(cbs)
    await until('the other machine read', () => filedUnder().length > 0)
    expect(filedUnder()).toEqual([''])
    note.write({ ...note.meta, len: Buffer.byteLength(usage(2) + usage(3)), accounts: [[0, 'claude:acct-a'], [Buffer.byteLength(usage(2)), 'claude:acct-b']] })
    fs.rmSync(`${file}.tocut`)
    cbs.get(root)!('change', path.relative(root, file))
    await until('the cut copy read', () => filedUnder().length === 3)
    expect(filedUnder().sort()).toEqual(['', 'claude:acct-a', 'claude:acct-b'])
  })

  it('stores nothing of a copy whose cut begins while it is read, and reads it once the cut\'s note has gone', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    const files = [await copy(DID_A, 'claude-jsonl', usage(2)), await copy(DID_B, 'codex-rollout', rollout)]
    let cutting = true
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    await start(cbs, (file) => { if (cutting && files.includes(file)) fs.writeFileSync(`${file}.tocut`, '') })
    // A pass is one turn of the loop for each copy, so a mark seen here is one its read has ended under.
    await until('both copies read', () => files.every((file) => fs.existsSync(`${file}.tocut`)))
    expect(filedUnder()).toEqual([])
    cutting = false
    for (const file of files) fs.rmSync(`${file}.tocut`)
    cbs.get(root)!('change', path.relative(root, files[0]))
    await until('both read after the cuts', () => filedUnder().length === 2)
  })

  it('reads a rollout no further than the length its note gives', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    const file = await copy(DID_A, 'codex-rollout', rollout)
    const next = JSON.stringify({ type: 'event_msg', timestamp: '2026-06-01T10:00:09Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 2_000_000, cached_input_tokens: 0, output_tokens: 0 }, last_token_usage: { input_tokens: 1_000_000, cached_input_tokens: 0, output_tokens: 0 } } } }) + '\n'
    // Added, and the note beside not written yet.
    fs.appendFileSync(file, next)
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    const total = await start(cbs)
    await costs(total, 10)
    const note = noteBeside(DID_A)
    note.write({ ...note.meta, len: Buffer.byteLength(rollout + next) })
    cbs.get(root)!('change', path.relative(root, file))
    await costs(total, 15)
  })

  it('reads a copy by its note as it is when that copy is read', async () => {
    const first = await copy(DID_A, 'claude-jsonl', usage(2))
    await copy(DID_B, 'claude-jsonl', usage(3), [[0, 'claude:acct-old']])
    const note = noteBeside(DID_B)
    await start(new Map(), (file) => { if (file === first) note.write({ ...note.meta, accounts: [[0, 'claude:acct-new']] }) })
    await until('both turns', () => filedUnder().length === 2)
    expect(filedUnder()).toEqual(['', 'claude:acct-new'])
  })

  it('counts a rollout whose words begin at a later byte, copied while Tokenomics was off, once it is on', async () => {
    const line = (type: string, payload: unknown) => JSON.stringify({ type, timestamp: '2026-06-01T10:00:00Z', payload }) + '\n'
    const count = (n: number) => line('event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: n * 1000, cached_input_tokens: 0, output_tokens: 0 }, last_token_usage: { input_tokens: 1000, cached_input_tokens: 0, output_tokens: 0 } } })
    let held = line('session_meta', { id: 'cx-5', model: 'claude-opus-4-8' }) + count(1)
    let settings: Record<string, unknown> = { loggingConsentSeen: true, loggingConsentVersion: LOGGING_CONSENT_VERSION, loggingEnabled: false }
    /** The app's own copying, started again each time, with Tokenomics off. */
    const turn = async () => {
      const mc = createMachineConversations({
        dataDir: () => path.join(tmp, 'data'), settings: () => settings, configOff: () => false, configIds: () => [], machines: () => [], usageOn: () => false,
        files: () => ({
          list: async () => ({ gen: 1, cut: false, entries: [{ n: 1, kind: 'conversation', size: held.length, time: 1, id: '00000000-0000-4000-8000-000000000005' }] }),
          read: async (ask) => ({ bytes: Buffer.from(held).subarray(ask.from, ask.from + ask.max), size: held.length }),
        }),
        transcripts: () => ({ runStart() {}, runEnd() {}, bindTranscript() {}, query: async () => [] }),
        account: () => ({ at: 0, id: null }), changed() {}, log() {}, now: () => 1,
      })
      const signals = mc.watch({ event: () => {} } as unknown as RemoteSignalDeps, { appId: 'tab', did: DID_A, provider: 'codex', format: 'codex-rollout', cwd: '/home/pat/garden', configLabel: 'Garden', accountKey: '' })
      signals.event('tab', { kind: 'Stop' } as never)
      await mc.settle()
    }
    await turn()
    settings = { ...settings, loggingEnabled: true }
    await turn()
    held += count(2)
    await turn()
    await start()
    const raw = new Database(path.join(tmp, 'data', 'tokenomics.db'))
    try {
      await until('the turn counted', () => (raw.prepare("SELECT COUNT(*) AS n FROM tk_events WHERE machine <> ''").get() as { n: number }).n === 1)
    } finally { raw.close() }
  })

  it('files each line of a copy under the account noted from its byte, for both formats', async () => {
    const claude = usage(2) + usage(3)
    const count = (n: number) => JSON.stringify({ type: 'event_msg', timestamp: `2026-06-01T10:00:${n}Z`, payload: { type: 'token_count', info: { total_token_usage: { input_tokens: n * 1000, cached_input_tokens: 0, output_tokens: 0 }, last_token_usage: { input_tokens: 1000, cached_input_tokens: 0, output_tokens: 0 } } } }) + '\n'
    const codex = JSON.stringify({ type: 'session_meta', timestamp: '2026-06-01T10:00:00Z', payload: { id: 'cx-7', model: 'claude-opus-4-8' } }) + '\n' + count(11) + count(22)
    await copy(DID_A, 'claude-jsonl', claude, [[0, 'claude:acct-a'], [Buffer.byteLength(usage(2)), 'claude:acct-b']])
    await copy(DID_B, 'codex-rollout', codex, [[0, 'codex:acct-c'], [Buffer.byteLength(codex) - Buffer.byteLength(count(22)), 'codex:acct-d']])
    await start()
    const raw = new Database(path.join(tmp, 'data', 'tokenomics.db'))
    await until('the four turns', () => (raw.prepare("SELECT COUNT(*) AS n FROM tk_events WHERE machine <> ''").get() as { n: number }).n === 4)
    const got = (raw.prepare("SELECT sessionId, accountKey FROM tk_events WHERE machine <> '' ORDER BY sessionId, ts, rowid").all() as Array<{ sessionId: string; accountKey: string }>).map((r) => r.accountKey)
    raw.close()
    expect(got).toEqual(['codex:acct-c', 'codex:acct-d', 'claude:acct-a', 'claude:acct-b'])
  })

  it('keeps counting a message two machines hold, in the same pass as one of them is left out', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    await copy(DID_A, 'claude-jsonl', usage(2))
    await copy(DID_B, 'claude-jsonl', usage(2) + usage(3))
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    const total = await start(cbs)
    await costs(total, 15)
    await forgetMachineCopies(root, DID_A, true)
    cbs.get(root)!('rename', `usage.forget-${DID_A}`)
    // The note goes once the machine's rows are deleted; the other copy is read again in the same pass.
    await until('the note taken', () => !fs.existsSync(path.join(root, `usage.forget-${DID_A}`)))
    expect(await total()).toBeCloseTo(15, 5)
  })

  it('reads a copy written while it is open, and forgets a machine left out', async () => {
    const root = copiesRoot(path.join(tmp, 'data'))
    const file = await copy(DID_A, 'claude-jsonl', usage(2))
    await copy(DID_B, 'claude-jsonl', usage(3))
    const cbs = new Map<string, (event: string, filename: string | null) => void>()
    const total = await start(cbs)
    await costs(total, 15)
    fs.appendFileSync(file, usage(4))
    const note = noteBeside(DID_A)
    note.write({ ...note.meta, len: note.meta.len + Buffer.byteLength(usage(4)) })
    cbs.get(root)!('change', path.relative(root, file))
    await costs(total, 20)
    await forgetMachineCopies(root, DID_A, true)
    cbs.get(root)!('rename', `usage.forget-${DID_A}`)
    await costs(total, 10)
    expect(fs.existsSync(path.join(root, `usage.forget-${DID_A}`))).toBe(false)
  })
})
