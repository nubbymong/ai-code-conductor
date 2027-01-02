// What the figures database holds and answers for the made-up corpus (tests/fixtures/figures-records), held byte for
// byte: the real worker stores it, and every answer of the summary (its daily series and unpriced models in it), the
// sessions, the accounts and a change of prices is compared. A database built again from the recorded rows answers
// the same, so a database written earlier opens with the same totals and is written in the same shape.
//
// The database is built for Electron, so this runs with the other native tests. Real files in a temp folder, a
// watcher that reports nothing, and no process.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import Database from 'better-sqlite3'
import * as realFs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as corpus from '../../fixtures/figures-records/corpus'
import { expectRecord, neutral } from '../../fixtures/figures-records/record'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { openTkDb } from '../../../src/main/tokenomics/tk-db'
import { tkRegisterTurnKey } from '../../../src/main/tokenomics/tk-compact'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker, ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { copiesRoot } from '../../../src/main/logging/machine-copies'
import { tkFolders } from '../../helpers/tk-folders'

// Days and hours are of local time.
process.env.TZ = 'UTC'

interface Folders { claude: string; codex: string; accounts: Array<{ dir: string; accountKey: string }> }

/** The open message the worker gets for these folders. */
function openMessage(dbPath: string, f: Folders): ToTkWorker {
  return {
    type: 'open', dbPath, pricing: corpus.PRICES, configs: corpus.CONFIGS,
    ...tkFolders(f.claude, f.codex, f.accounts),
    watch: true, onScreen: false,
  }
}

/** A made-up later price list: the unpriced model has a price, and a dated model has its own. */
const LATER_PRICES = {
  ...corpus.PRICES,
  'made-up-model-9': { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.25 },
  'claude-opus-4-8-20260101': { input: 7, output: 35, cacheRead: 0.7, cacheWrite: 8.75 },
}

// ── What is asked ─────────────────────────────────────────────────────────────

type Kind = 'summary' | 'sessions' | 'session-detail' | 'accounts'
type Ask = (kind: Kind, args: Record<string, unknown>) => any

const SUMMARY_FILTERS: Record<string, Record<string, unknown>> = {
  all: {},
  'no config': { configId: null },
  'one config': { configId: 'cfg-alpha' },
  'one model': { model: 'claude-opus-4-8-20260101' },
  'a range': { from: Date.parse('2026-12-27T00:00:00Z'), to: Date.parse('2026-12-30T23:00:00Z') },
  'accounts left out': { excludeAccountKeys: corpus.LEFT_OUT },
  claude: { provider: 'claude' },
  codex: { provider: 'codex' },
  'one account': { provider: 'codex', accountKey: corpus.CODEX_ACCOUNT_1 },
  'recorded to nobody': { provider: 'codex', accountKey: '' },
  'claude recorded to nobody': { provider: 'claude', accountKey: '' },
  'one claude account, others left out': { provider: 'claude', accountKey: corpus.CLAUDE_ACCOUNT_2, excludeAccountKeys: corpus.LEFT_OUT },
}

/** Models and configs of one cost may come in either order: here, by name. */
function tiesByName<T extends { costUsd: number | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => ((b.costUsd ?? -1) - (a.costUsd ?? -1)) || (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
}

/** Dollar figures to a billionth: sums of the same rows are the same whichever way SQLite adds them. */
const rounded = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' && !Number.isInteger(x) ? Math.round(x * 1e9) / 1e9 : x)))

function answers(ask: Ask): Record<string, unknown> {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(corpus.NOW_MS)
  try {
    const out: Record<string, unknown> = {}
    out.accounts = ask('accounts', {})
    out['accounts, some left out'] = ask('accounts', { excludeAccountKeys: corpus.LEFT_OUT })
    for (const [name, filter] of Object.entries(SUMMARY_FILTERS)) {
      const s = ask('summary', filter)
      out[`summary: ${name}`] = { ...s, modelSplit: tiesByName(s.modelSplit), costByConfig: tiesByName(s.costByConfig) }
      out[`sessions: ${name}`] = ask('sessions', filter)
    }
    const page = ask('sessions', { limit: 3 })
    out['sessions: a first page'] = page
    out['sessions: the next page'] = ask('sessions', { limit: 3, cursor: page.nextCursor })
    out['sessions: a search'] = ask('sessions', { search: 'beta' })
    for (const row of ask('sessions', { limit: 100 }).rows as Array<{ sessionId: string; key?: string }>) {
      const id = row.key ?? row.sessionId
      const detail = (excludeAccountKeys?: string[]): unknown => {
        const d = ask('session-detail', { sessionId: id, ...(excludeAccountKeys ? { excludeAccountKeys } : {}) })
        return d ? { ...d, byModel: tiesByName(d.byModel) } : d
      }
      out[`session ${row.sessionId}${row.key ? ' of a machine' : ''}`] = { all: detail(), 'accounts left out': detail(corpus.LEFT_OUT) }
    }
    return rounded(neutral(out)) as Record<string, unknown>
  } finally {
    vi.useRealTimers()
  }
}

// ── What is stored ────────────────────────────────────────────────────────────

/** Figures of the run itself, not of the files: when it ran, and the file's size then. */
const RUN_COLUMNS: Record<string, readonly string[]> = { tk_files: ['mtime', 'lastIngestedAt'], tk_session_accounts: ['setAt'] }
const RUN_META = ['lastIndexAt', 'compactBytes']

interface Dump { schema: Array<{ type: string; name: string; sql: string }>; tables: Record<string, Array<Record<string, unknown>>> }

function dump(dbPath: string, root: string): Dump {
  const db = new Database(dbPath)
  try {
    const schema = (db.prepare('SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name').all() as Dump['schema'])
      .map((s) => ({ type: s.type, name: s.name, sql: s.sql.replace(/\r\n/g, '\n') }))
    const tables: Dump['tables'] = {}
    for (const t of schema.filter((s) => s.type === 'table')) {
      const columns = (db.pragma(`table_info(${t.name})`) as Array<{ name: string }>).map((c) => c.name)
      const rows = db.prepare(`SELECT * FROM ${t.name} ORDER BY ${columns.map((_, i) => i + 1).join(', ')}`).all() as Array<Record<string, unknown>>
      tables[t.name] = rows
        .filter((r) => t.name !== 'tk_meta' || !RUN_META.includes(r.key as string))
        .map((r) => Object.fromEntries(columns.filter((c) => !RUN_COLUMNS[t.name]?.includes(c)).map((c) => {
          const v = r[c]
          if (Buffer.isBuffer(v)) return [c, { hex: v.toString('hex') }]
          // A path of the run's own folder, named the same whatever the computer.
          if (typeof v === 'string' && v.startsWith(root)) return [c, `<root>${v.slice(root.length).replace(/\\/g, '/')}`]
          return [c, v]
        })))
    }
    return { schema, tables }
  } finally {
    db.close()
  }
}

/** A database holding the recorded rows, as the build that wrote them left it. */
function restore(dbPath: string, from: Dump): void {
  const db = new Database(dbPath)
  try {
    tkRegisterTurnKey(db)
    // All in one transaction: a commit for each row is a write to the disk for each.
    db.transaction(() => {
      const order = ['table', 'index', 'view', 'trigger']
      for (const s of [...from.schema].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))) db.exec(s.sql)
      for (const [table, rows] of Object.entries(from.tables)) {
        for (const row of rows) {
          // A column the record leaves out is of the run that wrote it.
          const full: Record<string, unknown> = { ...row }
          for (const c of RUN_COLUMNS[table] ?? []) full[c] = 0
          const names = Object.keys(full)
          const value = (v: unknown): unknown => (v && typeof v === 'object' ? Buffer.from((v as { hex: string }).hex, 'hex') : v)
          db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((n) => value(full[n])))
        }
      }
    })()
  } finally {
    db.close()
  }
}

// ── The run ───────────────────────────────────────────────────────────────────

const roots: string[] = []
const temp = (): string => {
  const root = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tk-figures-')))
  roots.push(root)
  return root
}
afterAll(() => { for (const r of roots) realFs.rmSync(r, { recursive: true, force: true }) })

function writeAll(base: string, files: Readonly<Record<string, string>>): void {
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(base, ...rel.split('/'))
    realFs.mkdirSync(path.dirname(file), { recursive: true })
    realFs.writeFileSync(file, text)
  }
}

describe('the figures database over the made-up corpus', () => {
  let stored: Dump
  let first: Record<string, unknown>
  let later: Record<string, unknown>

  beforeAll(async () => {
    const root = temp()
    const claude = path.join(root, 'home', '.claude', 'projects')
    const codex = path.join(root, 'home', '.codex', 'sessions')
    const accounts = Object.keys(corpus.CODEX_ACCOUNT_FILES).map((accountKey, i) => ({ accountKey, dir: path.join(root, 'accounts', `a${i + 1}`, 'sessions') }))
    const data = path.join(root, 'data')
    writeAll(claude, corpus.CLAUDE_FILES)
    writeAll(codex, corpus.CODEX_HOME_FILES)
    for (const a of accounts) writeAll(a.dir, corpus.CODEX_ACCOUNT_FILES[a.accountKey])
    writeAll(copiesRoot(data), corpus.COPY_FILES)
    const dbPath = path.join(data, 'tk.db')

    const transport = new FakeTkWorkerTransport()
    const msgs: FromTkWorker[] = []
    transport.onMessage((m) => msgs.push(m))
    const fs = { ...realFs, watch: () => ({ close: () => {}, on: () => {} }) } as unknown as typeof realFs
    const worker = createTokenomicsWorker(transport.asWorkerSide(), { fs, watchDebounceMs: 1 })
    const drained = async (from: number): Promise<void> => {
      for (let i = 0; i < 1000 && !msgs.slice(from).some((m) => m.type === 'index-complete' && m.drained); i++) await new Promise((r) => setTimeout(r, 5))
      expect(msgs.slice(from).some((m) => m.type === 'index-complete' && m.drained), 'the read came to its end').toBe(true)
    }
    let id = 0
    const ask: Ask = (kind, args) => {
      const n = ++id
      transport.post({ type: 'query', id: n, kind, args })
      const res = msgs.find((m) => (m.type === 'query-result' || m.type === 'error') && m.id === n) as any
      expect(res?.type, res?.message).toBe('query-result')
      return res.rows[0]
    }
    try {
      transport.post(openMessage(dbPath, { claude, codex, accounts }))
      for (const [sessionId, accountKey] of corpus.SESSION_ACCOUNTS) transport.post({ type: 'set-session-account', sessionId, accountKey })
      await drained(0)
      const again = msgs.length
      worker.tickNow()
      await drained(again)
      first = answers(ask)
      // Read beside the worker, before the new prices move any stored price name.
      stored = dump(dbPath, root)
      transport.post({ type: 'set-pricing', pricing: LATER_PRICES })
      later = answers(ask)
    } finally {
      worker.stop()
    }
  }, 60_000)

  it('gives the same answers', () => {
    expectRecord('db-answers.json', first)
  })

  it('gives the same answers after a change of prices', () => {
    expectRecord('db-answers-later-prices.json', later)
  })

  it('writes the same tables and rows', () => {
    expectRecord('db-tables.json', stored)
  })

  it('opens a database holding the recorded rows with the same totals', () => {
    const dbPath = path.join(temp(), 'tk.db')
    const recorded = JSON.parse(realFs.readFileSync(path.resolve(__dirname, '../../fixtures/figures-records/db-tables.json'), 'utf8')) as Dump
    restore(dbPath, recorded)
    const db = openTkDb(dbPath)
    try {
      expectRecord('db-answers.json', answers((kind, args) => (
        kind === 'summary' ? db.querySummary(corpus.PRICES, args as never)
          : kind === 'sessions' ? db.querySessions(corpus.PRICES, args as never)
            : kind === 'accounts' ? db.queryAccounts((args as { excludeAccountKeys?: unknown }).excludeAccountKeys)
              : db.querySessionDetail(corpus.PRICES, String(args.sessionId), args.excludeAccountKeys)
      )))
    } finally {
      db.close()
    }
  })
})
