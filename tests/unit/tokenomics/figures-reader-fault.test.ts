// A package's usage reader that throws on a file (providers/<id>/figures.ts, run by the usage worker): that file is left
// as one that cannot be read, every other file of every assistant is read, and the log says so once for the package,
// without what the reader was reading.
//
// Host-safe: real files in a temp folder, a stand-in for the index database, a watcher that reports nothing, and no
// process.
import { describe, it, expect, vi, afterEach } from 'vitest'
import * as realFs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { createTokenomicsWorker } from '../../../src/main/tokenomics/tokenomics-worker'
import { FakeTkWorkerTransport } from '../../../src/main/tokenomics/tk-worker-transport'
import type { FromTkWorker } from '../../../src/main/tokenomics/tk-worker-transport'
import { tkFolders } from '../../helpers/tk-folders'

/** The word that makes the stand-in readers below throw, with what they were reading in the error. */
const BAD = 'unreadable-by-the-reader'

vi.mock('../../../src/main/providers/compose-figures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/providers/compose-figures')>()
  const failOn = (text: string): void => { if (text.includes(BAD)) throw new TypeError(`could not read ${text}`) }
  const parts = real.FIGURES_PARTS.map((part) => {
    const reader = part.reader
    return {
      ...part,
      reader: reader.by === 'line'
        ? { ...reader, turnOf: (line: string, keys: string[]) => { failOn(line); return reader.turnOf(line, keys) } }
        : { ...reader, turnsOf: (...args: Parameters<typeof reader.turnsOf>) => { failOn(args[0]); return reader.turnsOf(...args) } },
    }
  })
  return { FIGURES_PARTS: parts, figuresOf: (id: string) => parts.find((p) => p.id === id), figuresOfFormat: (f: string) => parts.find((p) => p.copyFormat === f) }
})

const store = vi.hoisted(() => ({ sessions: [] as string[], cursors: new Map<string, unknown>() }))
vi.mock('../../../src/main/tokenomics/tk-db', () => {
  const insert = (events: Array<{ sessionId: string }>): number => { store.sessions.push(...events.map((e) => e.sessionId)); return events.length }
  return {
    TK_REBUILD_PAGE: 5000,
    openTkDb: () => ({
      getFileCursor: (p: string) => store.cursors.get(p) ?? null,
      setFileCursor: (c: { path: string }) => { store.cursors.set(c.path, c) },
      insertEvents: insert,
      insertEventsWithCursor: (events: Array<{ sessionId: string }>, c: { path: string }) => { store.cursors.set(c.path, c); return insert(events) },
      getSessionCwd: () => '',
      rekeyPriceModels: () => 0,
      forgetMachine: () => {},
      accountRereadPending: () => false,
      rollupsDirty: () => false,
      getMeta: () => undefined,
      setMeta: () => {},
      eventCount: () => store.sessions.length,
      compactStep: () => ({ state: 'done', finished: true }),
      compactSwitchOrVacuumNext: () => false,
      upsertConfigs: () => {},
      listFilePaths: () => [...store.cursors.keys()],
      deleteFileRows: () => 0,
      raw: { prepare: () => ({ get: () => undefined }) },
      close: () => {},
    }),
  }
})

const roots: string[] = []
const stops: Array<() => void> = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  for (const r of roots.splice(0)) realFs.rmSync(r, { recursive: true, force: true })
  store.sessions.length = 0
  store.cursors.clear()
})

const claudeLine = (session: string, id: string, model = 'claude-opus-4-8'): string => JSON.stringify({
  type: 'assistant', timestamp: '2027-01-01T10:00:00Z', sessionId: session, requestId: `r-${id}`, cwd: 'C:\\demo\\alpha',
  message: { id, model, usage: { input_tokens: 1, output_tokens: 1 } },
}) + '\n'

const rollout = (session: string, model = 'gpt-5.5'): string => [
  { type: 'session_meta', timestamp: '2027-01-01T10:00:00Z', payload: { id: session, cwd: 'C:\\demo\\alpha', model } },
  { type: 'event_msg', timestamp: '2027-01-01T10:00:01Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 1, output_tokens: 1 } } } },
].map((l) => JSON.stringify(l)).join('\n') + '\n'

describe('a usage reader that throws', () => {
  it('leaves its file unread, reads the rest and says so once for its package', async () => {
    const root = realFs.realpathSync.native(realFs.mkdtempSync(path.join(os.tmpdir(), 'tk-fault-')))
    roots.push(root)
    const claude = path.join(root, '.claude', 'projects')
    const codex = path.join(root, '.codex', 'sessions')
    const put = (dir: string, name: string, text: string): string => {
      const file = path.join(dir, name)
      realFs.mkdirSync(path.dirname(file), { recursive: true })
      realFs.writeFileSync(file, text)
      return file
    }
    // Names in the order the walk takes them: a good file, two the reader throws on, a good one.
    put(claude, 'p/a.jsonl', claudeLine('c-first', 'm1'))
    const badClaude = [put(claude, 'p/b.jsonl', claudeLine('c-bad', 'm2', BAD)), put(claude, 'p/c.jsonl', claudeLine('c-worse', 'm3', BAD))]
    put(claude, 'p/d.jsonl', claudeLine('c-last', 'm4'))
    put(codex, 'rollout-a.jsonl', rollout('x-first'))
    const badCodex = [put(codex, 'rollout-b.jsonl', rollout('x-bad', BAD)), put(codex, 'rollout-c.jsonl', rollout('x-worse', BAD))]
    put(codex, 'rollout-d.jsonl', rollout('x-last'))

    const transport = new FakeTkWorkerTransport()
    const logs: string[] = []
    const passes: Array<{ drained: boolean; failed: number | undefined }> = []
    transport.onMessage((m: FromTkWorker) => {
      if (m.type === 'log') logs.push(m.entry.message)
      if (m.type === 'error') logs.push(m.message)
      if (m.type === 'index-complete') passes.push({ drained: m.drained, failed: m.filesFailed })
    })
    const fs = { ...realFs, watch: () => ({ close: () => {}, on: () => {} }) } as unknown as typeof realFs
    const worker = createTokenomicsWorker(transport.asWorkerSide(), { fs, watchDebounceMs: 1 })
    stops.push(() => worker.stop())
    const drained = async (from: number): Promise<void> => {
      for (let i = 0; i < 2000 && !passes.slice(from).some((p) => p.drained); i++) await new Promise((r) => setTimeout(r, 2))
      expect(passes.slice(from).some((p) => p.drained), 'the read came to its end').toBe(true)
    }
    transport.post({
      type: 'open', dbPath: path.join(root, 'data', 'tk.db'), pricing: {}, configs: [],
      ...tkFolders(claude, codex),
      watch: true, onScreen: false,
    })
    await drained(0)

    // Mutation: ingestFile without its catch turns this red: a piece reader's throw ends the pass, and the rollouts
    // after the first bad one are not read.
    expect([...store.sessions].sort()).toEqual(['c-first', 'c-last', 'x-first', 'x-last'])
    for (const file of [...badClaude, ...badCodex]) expect(store.cursors.has(file), file).toBe(false)
    expect(passes.at(-1)).toEqual({ drained: true, failed: 4 })
    // Mutation: said for every file, or with the error's own message, turns these red.
    const said = logs.filter((l) => l.startsWith('read failed for '))
    expect(said).toEqual([
      `read failed for ${badClaude[0]}: the claude reader failed (TypeError); others it fails on are counted, not named`,
      `read failed for ${badCodex[0]}: the codex reader failed (TypeError); others it fails on are counted, not named`,
    ])
    expect(logs.join('\n')).not.toContain(BAD)

    const from = passes.length
    worker.tickNow()
    await drained(from)
    expect(logs.filter((l) => l.startsWith('read failed for '))).toHaveLength(2)
  }, 60_000)
})
