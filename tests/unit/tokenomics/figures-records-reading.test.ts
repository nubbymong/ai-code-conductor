// What the usage reading gives for the made-up corpus (tests/fixtures/figures-records), held byte for byte: every
// event, cursor and seed the two readers give, whole files and piece by piece, through the real worker.
//
// Host-safe: real files in a temp folder, a stand-in for the index database that records what it is handed (the
// database is built for Electron), a watcher that reports nothing, and no process.
import { describe, it, expect, vi, afterEach } from 'vitest'
import * as realFs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import * as corpus from '../../fixtures/figures-records/corpus'
import { expectRecord, neutral } from '../../fixtures/figures-records/record'
import { claudeUsageLineOf, codexUsageLineOf, closerPriceModel, forkedFromOf, USAGE_LINE_OF, SESSION_LINE_OF } from '../../../src/main/tokenomics/tk-parse'
import { parseClaudeUsageLine, extractCwdFromLine } from '../../../src/main/providers/claude/figures'
import { codexEventsFromRollout } from '../../../src/main/providers/codex/figures'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker, ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { copiesRoot } from '../../../src/main/logging/machine-copies'
import { tkFolders } from '../../helpers/tk-folders'

// ── How the code is asked ─────────────────────────────────────────────────────

const read = {
  claudeLine: (line: string) => ({ folder: extractCwdFromLine(line), turn: parseClaudeUsageLine(line, corpus.PRICE_KEYS), kept: claudeUsageLineOf(line) }),
  codex: (text: string, ordinal: number, seed?: { sessionId?: string; cwd?: string; model?: string }) => {
    const lines: number[] = []
    const turns = codexEventsFromRollout(text, corpus.PRICE_KEYS, ordinal, seed, lines)
    return { turns, lines }
  },
  codexLine: (line: string) => codexUsageLineOf(line),
}

interface Folders { claude: string; codex: string; accounts: Array<{ dir: string; accountKey: string }> }

/** The open message the worker gets for these folders. */
function openMessage(dbPath: string, f: Folders): ToTkWorker {
  return {
    type: 'open', dbPath, pricing: corpus.PRICES, configs: corpus.CONFIGS,
    ...tkFolders(f.claude, f.codex, f.accounts),
    watch: true, onScreen: false,
  }
}

// ── The stand-in database ─────────────────────────────────────────────────────

const store = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  cursors: new Map<string, Record<string, unknown>>(),
  folders: new Map<string, string>(),
  meta: new Map<string, string>(),
  events: 0,
}))
vi.mock('../../../src/main/tokenomics/tk-db', () => {
  const kept = (c: Record<string, unknown>): Record<string, unknown> => {
    const { lastIngestedAt: _at, mtime: _mtime, ...rest } = c
    return rest
  }
  const remember = (events: Array<Record<string, any>>): number => {
    for (const e of events) {
      const key = `${e.sessionId}|${e.machine ?? ''}`
      if (e.cwd && !store.folders.has(key)) store.folders.set(key, e.cwd)
    }
    store.events += events.length
    return events.length
  }
  return {
    TK_REBUILD_PAGE: 5000,
    openTkDb: () => ({
      getFileCursor: (p: string) => store.cursors.get(p) ?? null,
      setFileCursor: (c: Record<string, unknown>) => { store.cursors.set(c.path as string, c); store.calls.push({ call: 'cursor', cursor: kept(c) }) },
      insertEvents: (events: Array<Record<string, any>>) => { store.calls.push({ call: 'insert', events: events.map((e) => ({ ...e })) }); return remember(events) },
      insertEventsWithCursor: (events: Array<Record<string, any>>, c: Record<string, unknown>) => {
        store.calls.push({ call: 'insert-with-cursor', events: events.map((e) => ({ ...e })), cursor: kept(c) })
        store.cursors.set(c.path as string, c)
        return remember(events)
      },
      getSessionCwd: (sessionId: string, machine?: string) => store.folders.get(`${sessionId}|${machine ?? ''}`) ?? '',
      setSessionAccount: (sessionId: string, accountKey: string) => { store.calls.push({ call: 'session-account', sessionId, accountKey }); return { recorded: true, stamped: 0 } },
      rekeyPriceModels: () => 0,
      forgetMachine: () => {},
      accountRereadPending: () => false,
      rollupsDirty: () => false,
      getMeta: (k: string) => store.meta.get(k),
      setMeta: (k: string, v: string) => { store.meta.set(k, v) },
      eventCount: () => store.events,
      compactStep: () => ({ state: 'done', finished: true }),
      compactSwitchOrVacuumNext: () => false,
      upsertConfigs: () => {},
      listFilePaths: () => [...store.cursors.keys()],
      deleteFileRows: (paths: string[]) => { store.calls.push({ call: 'forget-files', paths: [...paths].sort() }); let n = 0; for (const p of paths) if (store.cursors.delete(p)) n++; return n },
      raw: { prepare: () => ({ get: () => undefined }) },
      close: () => {},
    }),
  }
})

// ── The computer ──────────────────────────────────────────────────────────────

const roots: string[] = []
const stops: Array<() => void> = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  for (const r of roots.splice(0)) realFs.rmSync(r, { recursive: true, force: true })
})

function writeAll(base: string, files: Readonly<Record<string, string>>, append = false): void {
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(base, ...rel.split('/'))
    realFs.mkdirSync(path.dirname(file), { recursive: true })
    if (append) realFs.appendFileSync(file, text)
    else realFs.writeFileSync(file, text)
  }
}

function computer() {
  const root = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tk-records-')))
  roots.push(root)
  const claude = path.join(root, 'home', '.claude', 'projects')
  const codex = path.join(root, 'home', '.codex', 'sessions')
  const accounts = Object.keys(corpus.CODEX_ACCOUNT_FILES).map((accountKey, i) => ({ accountKey, dir: path.join(root, 'accounts', `a${i + 1}`, 'sessions') }))
  const data = path.join(root, 'data')
  writeAll(claude, corpus.CLAUDE_FILES)
  writeAll(codex, corpus.CODEX_HOME_FILES)
  for (const a of accounts) writeAll(a.dir, corpus.CODEX_ACCOUNT_FILES[a.accountKey])
  writeAll(copiesRoot(data), corpus.COPY_FILES)
  return { root, claude, codex, accounts, data, dbPath: path.join(data, 'tk.db') }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 2))

/** Run the worker over the corpus: one full read, then what is written after it. `piece` bounds one read of a file. */
async function runWorker(piece: number | undefined, extra: Readonly<Record<string, string>> = {}): Promise<unknown> {
  store.calls.length = 0
  store.cursors.clear()
  store.folders.clear()
  store.meta.clear()
  store.events = 0
  const pc = computer()
  writeAll(pc.codex, extra)
  const transport = new FakeTkWorkerTransport()
  const ends: Array<{ drained: boolean }> = []
  transport.onMessage((m: FromTkWorker) => {
    if (m.type === 'log') store.calls.push({ call: 'log', level: m.entry.level, message: m.entry.message })
    if (m.type !== 'index-complete') return
    const walk = m.walk ? { transcripts: m.walk.transcripts, rollouts: m.walk.rollouts, filesRead: m.walk.filesRead } : undefined
    ends.push({ drained: m.drained })
    store.calls.push({ call: 'pass', drained: m.drained, filesFailed: m.filesFailed, walk })
  })
  const fs = { ...realFs, watch: () => ({ close: () => {}, on: () => {} }) } as unknown as typeof realFs
  const worker = createTokenomicsWorker(transport.asWorkerSide(), { fs, watchDebounceMs: 1, ...(piece ? { maxTickBytes: piece } : {}) })
  stops.push(() => worker.stop())
  const drained = async (from: number): Promise<void> => {
    for (let i = 0; i < 2000 && !ends.slice(from).some((e) => e.drained); i++) await settle()
    expect(ends.slice(from).some((e) => e.drained), 'the read came to its end').toBe(true)
  }
  transport.post(openMessage(pc.dbPath, { claude: pc.claude, codex: pc.codex, accounts: pc.accounts }))
  for (const [sessionId, accountKey] of corpus.SESSION_ACCOUNTS) transport.post({ type: 'set-session-account', sessionId, accountKey })
  await drained(0)
  const first = ends.length
  store.calls.push({ call: 'written-since' })
  writeAll(pc.claude, corpus.CLAUDE_APPENDED, true)
  writeAll(pc.claude, corpus.CLAUDE_REPLACED)
  writeAll(pc.codex, corpus.CODEX_APPENDED, true)
  writeAll(pc.codex, corpus.CODEX_TRUNCATED)
  for (const a of pc.accounts) writeAll(a.dir, corpus.CODEX_ACCOUNT_APPENDED[a.accountKey] ?? {}, true)
  worker.tickNow()
  await drained(first)
  return neutral(store.calls, [[pc.root, '<root>']])
}

// ── The records ───────────────────────────────────────────────────────────────

describe('the readers over the made-up corpus', () => {
  it('give the same turns, folders and kept lines for every transcript line', () => {
    const out: Record<string, unknown> = {}
    const all = { ...corpus.CLAUDE_FILES, ...Object.fromEntries(Object.entries(corpus.CLAUDE_APPENDED).map(([k, v]) => [`appended/${k}`, v])) }
    for (const [name, text] of Object.entries(all)) {
      out[name] = text.split('\n').map((line) => ({
        ...read.claudeLine(line),
        forkedFrom: forkedFromOf(line),
        usageLine: USAGE_LINE_OF['claude-jsonl'](line),
        sessionLine: SESSION_LINE_OF['claude-jsonl'](line),
      }))
    }
    expectRecord('claude-lines.json', neutral(out))
  })

  it('give the same turns for every rollout, whole, from a later turn, and with what an earlier read knew', () => {
    const out: Record<string, unknown> = {}
    const seed = { sessionId: 'seed-session', cwd: corpus.BETA, model: 'seed-model' }
    const files = {
      ...corpus.CODEX_HOME_FILES,
      ...corpus.CODEX_GIANT,
      ...Object.assign({}, ...Object.values(corpus.CODEX_ACCOUNT_FILES)),
    } as Record<string, string>
    for (const [name, text] of Object.entries(files)) {
      const lines = text.split('\n')
      const without = lines.slice(1).join('\n')
      out[name] = {
        whole: read.codex(text, 0),
        fromSecond: read.codex(text, 1),
        seeded: read.codex(text, 0, seed),
        withoutHead: read.codex(without, 0),
        withoutHeadSeeded: read.codex(without, 2, seed),
        kept: lines.map((line) => ({
          kept: read.codexLine(line),
          usageLine: USAGE_LINE_OF['codex-rollout'](line),
          sessionLine: SESSION_LINE_OF['codex-rollout'](line),
        })).filter((l) => l.kept !== null || l.sessionLine !== null),
        forkedFrom: forkedFromOf(text),
      }
    }
    expectRecord('codex-rollouts.json', neutral(out))
  })

  it('move a stored price name the same way', () => {
    const models = ['claude-opus-4-8-20260101', 'claude-opus-4-8', 'claude-sonnet-4-6[1m]', 'made-up-model-9', 'gpt-5.3-codex-spark', 'gpt-5.5', 'claude-opus-4.8']
    const stored = [...models, 'claude-opus-4', 'claude-opus', 'gpt-5']
    const out = models.flatMap((model) => stored.map((name) => ({ model, name, next: closerPriceModel(model, name, corpus.PRICE_KEYS) })))
    expectRecord('price-names.json', neutral(out))
  })
})

describe('the worker over the made-up corpus', () => {
  it('stores the same turns and cursors reading the files whole', async () => {
    expectRecord('worker-whole.json', await runWorker(undefined, corpus.CODEX_GIANT))
  }, 60_000)

  it('stores the same turns, cursors and seeds reading them piece by piece', async () => {
    expectRecord('worker-pieces.json', await runWorker(1500))
  }, 60_000)
})
