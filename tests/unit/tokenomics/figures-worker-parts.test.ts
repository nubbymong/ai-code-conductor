// The usage worker by the parts it reads with: the app's two and two made-up ones. Kite (tests/fixtures/third-harness)
// has accounts that keep their files in folders of their own and is read a line at a time; Wren, made here from Kite,
// has files that name no account, each session's named with a prefix, and no folder for sub-agents. A file read on
// its own (by the 5 s check, the watcher, or before an account change) is read by its own part, under the account of
// its folder; and a rollout whose identity is not on its progress row learns it from its first bytes.
//
// Host-safe: the real worker and real files in a temp folder, a stand-in for the index database, a watcher that
// reports only what a case says, and the 5 s timer driven by hand. No process.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as realFs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker, ToTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'

vi.mock('../../../src/shared/providers/ids', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/providers/ids')>()
  const ids = [...real.PROVIDER_IDS, 'kite', 'wren']
  return { ...real, PROVIDER_IDS: ids, isProviderId: (v: unknown) => ids.includes(v as never) }
})
vi.mock('../../../src/main/providers/compose-figures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/providers/compose-figures')>()
  const { tkAccountKeyOk } = await import('../../../src/main/tokenomics/tk-types')
  const { KITE_FIGURES } = await import('../../fixtures/third-harness/figures')
  const kite = KITE_FIGURES.reader
  if (kite.by !== 'line') throw new Error('Kite is read a line at a time')
  const wren = {
    ...KITE_FIGURES,
    id: 'wren' as typeof KITE_FIGURES.id,
    home: ['.wren', 'hops'],
    files: { startsWith: 'hop-', endsWith: '.log' },
    owner: 'session' as const,
    reader: { ...kite, turnOf: (line: string, keys: string[]) => { const turn = kite.turnOf(line, keys); return turn && { ...turn, provider: 'wren' } } },
  }
  const parts = [...real.FIGURES_PARTS, KITE_FIGURES, wren]
  const figuresOf = (id: string) => parts.find((p) => p.id === id)
  return {
    FIGURES_PARTS: parts,
    figuresOf,
    figuresOfFormat: (f: string) => parts.find((p) => p.copyFormat === f),
    tkSessionAccountKeyOk: (key: unknown) => tkAccountKeyOk(key) && figuresOf(String(key).split(':')[0])?.owner === 'session',
  }
})

const store = vi.hoisted(() => ({
  /** Each turn stored: its session, its account (its own, else its session's), its tokens read and its model. */
  turns: [] as Array<[string, string, number, string]>,
  cursors: new Map<string, Record<string, unknown>>(),
  sessions: new Map<string, string>(),
  /** How many of the next questions for a file's place fail. */
  cursorFails: 0,
}))
vi.mock('../../../src/main/tokenomics/tk-db', () => {
  const insert = (events: Array<{ sessionId: string; accountKey?: string; inTok: number; model: string }>): number => {
    store.turns.push(...events.map((e): [string, string, number, string] => [e.sessionId, e.accountKey || store.sessions.get(e.sessionId) || '', e.inTok, e.model]))
    return events.length
  }
  return {
    TK_REBUILD_PAGE: 5000,
    openTkDb: () => ({
      getFileCursor: (p: string) => { if (store.cursorFails > 0) { store.cursorFails--; throw new Error('database is locked') } return store.cursors.get(p) ?? null },
      setFileCursor: (c: { path: string }) => { store.cursors.set(c.path, c) },
      insertEvents: insert,
      insertEventsWithCursor: (events: Parameters<typeof insert>[0], c: { path: string }) => { store.cursors.set(c.path, c); return insert(events) },
      setSessionAccount: (sessionId: string, accountKey: string) => { store.sessions.set(sessionId, accountKey); return { recorded: true, stamped: 0 } },
      raw: { prepare: () => ({ get: (sessionId: string) => (store.sessions.has(sessionId) ? { accountKey: store.sessions.get(sessionId) } : undefined) }) },
      getSessionCwd: () => '',
      rekeyPriceModels: () => 0,
      forgetMachine: () => {},
      accountRereadPending: () => false,
      rollupsDirty: () => false,
      getMeta: () => undefined,
      setMeta: () => {},
      eventCount: () => store.turns.length,
      compactStep: () => ({ state: 'done', finished: true }),
      compactSwitchOrVacuumNext: () => false,
      upsertConfigs: () => {},
      listFilePaths: () => [...store.cursors.keys()],
      deleteFileRows: (paths: string[]) => { for (const p of paths) store.cursors.delete(p); return paths.length },
      close: () => {},
    }),
  }
})

// ── The made-up files ───────────────────────────────────────────────────────

const SID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const OTHER_SID = '1b2c3d4e-5f60-4b7c-9d8e-0f1a2b3c4d5e'
/** A turn as Kite writes it, and as Wren does. */
const kiteLine = (flight: string, turn: number, input: number): string =>
  JSON.stringify({ flight, turn, at: '2027-01-01T10:00:00Z', model: 'kite-small', cwd: 'C:\\demo\\alpha', used: { in: input, out: 0, held: 0 } }) + '\n'
const claudeLine = (session: string, id: string, input: number): string => JSON.stringify({
  type: 'assistant', timestamp: '2027-01-01T10:00:00Z', sessionId: session, requestId: `r-${id}`, cwd: 'C:\\demo\\alpha',
  message: { id, model: 'claude-opus-4-8', usage: { input_tokens: input, output_tokens: 1 } },
}) + '\n'
const meta = (id: string, at: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: 'session_meta', timestamp: at, payload: { id, cwd: 'C:\\demo\\alpha', ...extra } }) + '\n'
const context = (model: string): string => JSON.stringify({ type: 'turn_context', payload: { model } }) + '\n'
const count = (at: string, input: number): string =>
  JSON.stringify({ type: 'event_msg', timestamp: at, payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, output_tokens: 1 } } } }) + '\n'

// ── The worker ──────────────────────────────────────────────────────────────

const HEAD_BYTES = 1024 * 1024
let root = ''
const dirs = { claude: '', codex: '', kiteOwn: '', kiteAccount: '', wren: '' }
let stop: (() => void) | null = null
let transport: FakeTkWorkerTransport
let worker: ReturnType<typeof createTokenomicsWorker>
let messages: FromTkWorker[] = []
const watchCbs = new Map<string, (event: string, name: string) => void>()
const listings: string[] = []
/** The file whose first bytes cannot be read. */
let headFails = ''
const opened = new Map<number, string>()

const wrapped = new Proxy(realFs, {
  get(target, prop) {
    switch (prop) {
      case 'watch': return (dir: string, _options: unknown, cb: (event: string, name: string) => void) => { watchCbs.set(dir, cb); return { close() {}, on() {} } }
      case 'readdirSync': return (dir: string, options: unknown) => { listings.push(String(dir)); return (realFs.readdirSync as (d: string, o: unknown) => unknown)(dir, options) }
      case 'openSync': return (file: string, flags: string) => { const fd = realFs.openSync(file, flags); opened.set(fd, String(file)); return fd }
      case 'readSync': return (fd: number, buf: Buffer, offset: number, length: number, position: number) => {
        if (opened.get(fd) === headFails && length === HEAD_BYTES && position === 0) throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' })
        return realFs.readSync(fd, buf, offset, length, position)
      }
      default: return (target as unknown as Record<PropertyKey, unknown>)[prop]
    }
  },
}) as typeof realFs

function put(dir: string, name: string, text: string): string {
  const file = path.join(dir, ...name.split('/'))
  realFs.mkdirSync(path.dirname(file), { recursive: true })
  realFs.writeFileSync(file, text)
  return file
}

/** Every warning and error the worker said, errors of a message it could not handle included. */
const said = (): string[] => messages.flatMap((m) => (m.type === 'log' && m.entry.level !== 'info' ? [m.entry.message] : m.type === 'error' ? [m.message] : []))

async function drained(from: number): Promise<void> {
  const done = (): boolean => messages.slice(from).some((m) => m.type === 'index-complete' && m.drained)
  for (let i = 0; i < 2000 && !done(); i++) await new Promise((r) => setTimeout(r, 2))
  expect(done(), 'the read came to its end').toBe(true)
}
/** Send the worker a message and wait for the pass it starts. */
async function told(msg: ToTkWorker): Promise<void> {
  const from = messages.length
  transport.post(msg)
  await drained(from)
}
/** The 5 s timer comes round once; what it starts is read before this returns. */
function tick(): void {
  vi.advanceTimersByTime(5000)
}

/** Open the worker on the made-up folders, Kite's one account's among them, and wait for its first pass. */
async function start(assistants: Array<{ id: string; dir: string }> = []): Promise<void> {
  transport = new FakeTkWorkerTransport()
  transport.onMessage((m) => messages.push(m))
  worker = createTokenomicsWorker(transport.asWorkerSide(), { fs: wrapped, watchDebounceMs: 1 })
  stop = () => worker.stop()
  await told({
    type: 'open', dbPath: path.join(root, 'data', 'tk.db'), pricing: {}, configs: [], watch: true, onScreen: false,
    assistants: [{ id: 'claude', dir: dirs.claude }, { id: 'codex', dir: dirs.codex }, { id: 'kite', dir: dirs.kiteOwn }, { id: 'wren', dir: dirs.wren }, ...assistants],
    accountFolders: [{ id: 'codex', dirs: [] }, { id: 'kite', dirs: [{ dir: dirs.kiteAccount, accountKey: 'kite:acct-k1' }] }],
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  root = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tk-parts-')))
  Object.assign(dirs, {
    claude: path.join(root, '.claude', 'projects'), codex: path.join(root, '.codex', 'sessions'),
    kiteOwn: path.join(root, '.kite', 'flights'), kiteAccount: path.join(root, 'kite-account'), wren: path.join(root, '.wren', 'hops'),
  })
  for (const dir of Object.values(dirs)) realFs.mkdirSync(dir, { recursive: true })
  store.turns.length = 0
  store.cursors.clear()
  store.sessions.clear()
  messages = []
  watchCbs.clear()
  listings.length = 0
  headFails = ''
  opened.clear()
})
afterEach(() => {
  stop?.()
  stop = null
  vi.useRealTimers()
  realFs.rmSync(root, { recursive: true, force: true })
})

// ── The cases ───────────────────────────────────────────────────────────────

describe('a file that grew, read on its own', () => {
  // Mutation: the 5 s check reading what grew by a transcript folder's part turns this red: Kite's file is read by
  // another reader, which finds nothing, and its place moves on.
  it('is read by its own part and counted to the account of its folder', async () => {
    const file = put(dirs.kiteAccount, 'flight-a.log', kiteLine('a', 1, 100))
    await start()
    expect(store.turns).toEqual([['a', 'kite:acct-k1', 100, 'kite-small']])
    realFs.appendFileSync(file, kiteLine('a', 2, 5000))
    const walked = listings.length
    tick()
    expect(store.turns.slice(1)).toEqual([['a', 'kite:acct-k1', 5000, 'kite-small']])
    expect(listings.length, 'read by the 5 s check, with no folder listed').toBe(walked)
  })

  // Mutation: the note of an account folder's file kept over a walk turns this red: the 5 s check reads a file of a
  // folder that is no longer named.
  it('goes by the accounts its folders are named for now', async () => {
    const file = put(dirs.kiteAccount, 'flight-a.log', kiteLine('a', 1, 100))
    await start()
    await told({ type: 'set-account-folders', id: 'kite', dirs: [{ dir: dirs.kiteAccount, accountKey: 'kite:acct-k2' }] })
    realFs.appendFileSync(file, kiteLine('a', 2, 200))
    tick()
    expect(store.turns.slice(1)).toEqual([['a', 'kite:acct-k2', 200, 'kite-small']])
    await told({ type: 'set-account-folders', id: 'kite', dirs: [] })
    realFs.appendFileSync(file, kiteLine('a', 3, 300))
    tick()
    expect(store.turns).toHaveLength(2)
  })

  // Mutation: the 5 s check, or a watcher's report, handing what grew to the first transcript folder's part turns
  // this red.
  it('of a second transcript folder is read by that folder\'s part, from the 5 s check and from a report', async () => {
    put(dirs.claude, `p/${OTHER_SID}.jsonl`, claudeLine(OTHER_SID, 'm1', 1))
    const file = put(dirs.wren, `hop-${SID}.log`, kiteLine(SID, 1, 100))
    await start()
    realFs.appendFileSync(file, kiteLine(SID, 2, 200))
    tick()
    realFs.appendFileSync(file, kiteLine(SID, 3, 300))
    const from = messages.length
    watchCbs.get(dirs.wren)!('change', `hop-${SID}.log`)
    await drained(from)
    expect(store.turns.filter(([session]) => session === SID).map(([, , tokens]) => tokens)).toEqual([100, 200, 300])
    expect(said()).toEqual([])
  })
})

describe('what the 5 s check goes on asking about', () => {
  // Mutation: every note dropped by a walk, not only an account folder's, turns this red: the walk did not list the
  // folder again, so nothing asks about the file any more.
  it('a transcript in a sub-agents\' folder the walk did not list again', async () => {
    const agent = put(dirs.claude, `p/${SID}/subagents/agent-a.jsonl`, claudeLine(SID, 'm1', 100))
    const past = new Date(Date.now() - 60_000)
    realFs.utimesSync(path.dirname(agent), past, past)
    await start()
    listings.length = 0
    const from = messages.length
    worker.tickNow()
    await drained(from)
    expect(listings, 'the sub-agents\' folder is remembered').not.toContain(path.dirname(agent))
    realFs.appendFileSync(agent, claudeLine(SID, 'm2', 200))
    tick()
    expect(store.turns.map(([, , tokens]) => tokens)).toEqual([100, 200])
  })

  // Mutation: a file whose place cannot be told handed to the first transcript folder's part turns this red.
  it('a file whose place the index cannot tell, by its own part and account', async () => {
    const file = put(dirs.kiteAccount, 'flight-a.log', kiteLine('a', 1, 100))
    await start()
    realFs.appendFileSync(file, kiteLine('a', 2, 200))
    store.cursorFails = 1
    tick()
    expect(store.turns.slice(1)).toEqual([['a', 'kite:acct-k1', 200, 'kite-small']])
  })
})

describe('a session moved to another account', () => {
  const move = (accountKey: string, transcriptPath?: string): void => {
    transport.post({ type: 'set-session-account', sessionId: SID, accountKey, ...(transcriptPath ? { transcriptPath } : {}) })
  }

  // Mutations, each red: the transcript's name without the part's prefix (it is not read); the first transcript
  // folder's part taken for the account's (not read); a sub-agents' folder looked for where the part has none (the
  // account is not recorded).
  it('has its own transcript, named as its part names it, read under the old account first', async () => {
    const file = put(dirs.wren, `hop-${SID}.log`, kiteLine(SID, 1, 100))
    await start()
    move('wren:acct-a')
    realFs.appendFileSync(file, kiteLine(SID, 2, 200))
    move('wren:acct-b', file)
    expect(store.turns.slice(1)).toEqual([[SID, 'wren:acct-a', 200, 'kite-small']])
    expect(store.sessions.get(SID)).toBe('wren:acct-b')
    expect(said()).toEqual([])
    // A file of the session's id alone is not one of this part's.
    realFs.appendFileSync(file, kiteLine(SID, 3, 300))
    move('wren:acct-c', put(dirs.wren, `${SID}.log`, kiteLine(SID, 4, 400)))
    expect(store.turns).toHaveLength(2)
    expect(said()).toEqual(['a session transcript was not read before its account changed: it is not that session\'s own transcript in the projects folder'])
  })

  // Mutation: every file of the sub-agents' folder read, whatever its name, turns this red.
  it('has the usage files of its sub-agents\' folder read with it, and no other file there', async () => {
    const file = put(dirs.claude, `p/${SID}.jsonl`, claudeLine(SID, 'm1', 100))
    const agent = put(dirs.claude, `p/${SID}/subagents/agent-a.jsonl`, claudeLine(SID, 'm2', 200))
    await start()
    move('claude:acct-a')
    realFs.appendFileSync(agent, claudeLine(SID, 'm3', 300))
    put(dirs.claude, `p/${SID}/subagents/notes.txt`, claudeLine(SID, 'm4', 400))
    move('claude:acct-b', file)
    expect(store.turns.slice(2)).toEqual([[SID, 'claude:acct-a', 300, 'claude-opus-4-8']])
    expect(said()).toEqual([])
  })
})

describe('the progress of transcripts that are gone', () => {
  const again = async (): Promise<void> => {
    // A later moment than the first pass stored at.
    const stored = Math.max(...[...store.cursors.values()].map((c) => Number(c.lastIngestedAt)))
    while (Date.now() <= stored) await new Promise((r) => setTimeout(r, 1))
    const from = messages.length
    worker.tickNow()
    await drained(from)
  }

  // Mutations, each red: a folder that gave no file not held apart (the rows under the folder that went are
  // dropped); every folder held apart (the row of the file that went is kept).
  it('is dropped in a folder that has files, and kept under one that is gone', async () => {
    const kept = put(dirs.claude, `p/${SID}.jsonl`, claudeLine(SID, 'm1', 1))
    const gone = put(dirs.claude, `p/${OTHER_SID}.jsonl`, claudeLine(OTHER_SID, 'm2', 1))
    const away = put(dirs.wren, `hop-${SID}.log`, kiteLine(SID, 1, 1))
    await start()
    realFs.rmSync(gone)
    realFs.rmSync(dirs.wren, { recursive: true })
    await again()
    expect([...store.cursors.keys()].sort()).toEqual([kept, away].sort())
  })

  // Mutation: the files of a folder the walk remembered not counted among what the folder gave turns this red: the
  // folder reads as one that gave none, and nothing under it is dropped.
  it('is dropped where every file left is in a sub-agents\' folder the walk did not list again', async () => {
    const gone = put(dirs.claude, `p/${OTHER_SID}.jsonl`, claudeLine(OTHER_SID, 'm1', 1))
    const agent = put(dirs.claude, `p/${SID}/subagents/agent-a.jsonl`, claudeLine(SID, 'm2', 1))
    // Left alone long enough for the walk to remember it.
    const past = new Date(Date.now() - 60_000)
    realFs.utimesSync(path.dirname(agent), past, past)
    await start()
    realFs.rmSync(gone)
    listings.length = 0
    await again()
    expect(listings, 'the sub-agents\' folder is remembered').not.toContain(path.dirname(agent))
    expect([...store.cursors.keys()]).toEqual([agent])
  })
})

describe('an assistant with no part', () => {
  // Mutations, each red: a folder of one opened as if it had a part (the open fails); account folders named for one
  // taken as an assistant's (the naming fails).
  it('is left out, at the open and when its account folders are named', async () => {
    put(dirs.claude, `p/${SID}.jsonl`, claudeLine(SID, 'm1', 1))
    await start([{ id: 'gone', dir: path.join(root, 'gone') }])
    await told({ type: 'set-account-folders', id: 'gone', dirs: [{ dir: path.join(root, 'gone-account'), accountKey: '' }] })
    expect(said()).toEqual([])
    expect(store.turns).toHaveLength(1)
  })
})

describe('a rollout whose identity is not on its progress row', () => {
  const T = '2027-01-01T10:00:00Z'
  /** A rollout read once up to where it now ends, its row holding no identity; then one more turn. */
  function halfRead(name: string, top: string): { file: string; at: number } {
    const file = put(dirs.codex, name, top + count(T, 100))
    const st = realFs.statSync(file)
    store.cursors.set(file, { path: file, size: st.size, mtime: st.mtimeMs, lastOffset: st.size, scannedTo: st.size, lastIngestedAt: 0, codexSessionId: '', codexModel: '', codexCwd: '', codexTurns: 1, accountKey: 'codex:external', readMark: '' })
    realFs.appendFileSync(file, count(T, 200))
    return { file, at: st.size }
  }

  // Mutations, each red: only the first 64 KB of a rollout read for its identity; no identity taken from them.
  it('learns it from the file\'s first bytes, past 64 KB of them', async () => {
    halfRead('rollout-a.jsonl', meta('x-big', T, { instructions: 'x'.repeat(70_000) }) + context('gpt-5.5'))
    await start()
    expect(store.turns).toEqual([['x-big', 'codex:external', 200, 'gpt-5.5']])
    expect(said()).toEqual([])
  })

  // Mutations, each red: a failed read of the first bytes let out of the worker's own read (the pass ends, and the
  // next rollout is not read); the rollout's name in the log line changed.
  it('says so when those bytes cannot be read, and reads the others', async () => {
    const first = halfRead('rollout-a.jsonl', meta('x-first', T) + context('gpt-5.5'))
    halfRead('rollout-b.jsonl', meta('x-next', T) + context('gpt-5.5'))
    headFails = first.file
    await start()
    expect(store.turns).toEqual([['x-next', 'codex:external', 200, 'gpt-5.5']])
    expect(said()).toEqual([`codex rollout ${first.file}: no session identity for 1 line(s) at offset ${first.at}`])
  })

  // Mutation: what the log calls a rollout changed turns this red.
  it('says how many turns it dropped for want of a time', async () => {
    const file = put(dirs.codex, 'rollout-a.jsonl', meta('x-timeless', 'no time') + count('no time', 100))
    await start()
    expect(store.turns).toEqual([])
    expect(said()).toEqual([`codex rollout ${file}: dropped 1 turn(s) with an unusable timestamp`])
  })
})
