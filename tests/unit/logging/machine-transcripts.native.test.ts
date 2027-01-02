/**
 * Conversations of other machines in the transcripts store (2.1.3-beta.44):
 * a run's machine stands on its conversation and in its project's key; a
 * conversation deleted takes the words of its copy with it
 * (logging/machine-copies.ts); a machine left out takes its rows and no
 * other's. The worker reads a copy as any transcript.
 */
import { existsSync, mkdtempSync, rmSync, readFileSync, writeFileSync, readdirSync, realpathSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createTranscriptsWorker, type TranscriptsWorker } from '../../../src/main/logging/transcripts-worker'
import { FakeTranscriptsWorkerTransport, type FromTranscriptsWorker, type ToTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import { openTkDb } from '../../../src/main/tokenomics/tk-db'
import { copiesRoot, copyId, copyName, copyPath, cutNoted, digestOf, forgetMachineCopies, writeCopyMeta } from '../../../src/main/logging/machine-copies'

const DID_A = 'a'.repeat(32)
const DID_B = 'b'.repeat(32)

const said = (role: 'user' | 'assistant', text: string, n = 0): string =>
  JSON.stringify({ type: role, timestamp: '2026-03-01T10:00:00.000Z', ...(role === 'assistant' ? { requestId: `r${n}` } : {}), message: { role, ...(role === 'assistant' ? { id: `m${n}`, model: 'claude-opus-4-8', usage: { input_tokens: 5, output_tokens: 1 } } : {}), content: text } }) + '\n'

let dir: string
let workers: TranscriptsWorker[] = []
beforeEach(() => { dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'mtx-'))) })
afterEach(() => { for (const w of workers.splice(0)) w.stop(); rmSync(dir, { recursive: true, force: true }) })

const dbPath = () => join(dir, 'transcripts.db')

function boot() {
  const fake = new FakeTranscriptsWorkerTransport()
  const out: FromTranscriptsWorker[] = []
  fake.onMessage((m) => out.push(m))
  const worker = createTranscriptsWorker(fake.asWorkerSide())
  workers.push(worker)
  const send = (m: ToTranscriptsWorker) => fake.post(m)
  let id = 0
  const query = (kind: string, args: Record<string, unknown> = {}): unknown[] => {
    send({ type: 'query', id: ++id, kind, args })
    const res = out.find((m) => m.type === 'query-result' && m.id === id) as unknown as { rows: unknown[] } | undefined
    if (!res) throw new Error(JSON.stringify(out.slice(-6)))
    return res.rows
  }
  send({ type: 'open', dbPath: dbPath() })
  // A new database: its one-time build ends at once.
  worker.buildStepNow()
  return { send, query, worker, out }
}

/** A copy of machine `did` holding `text`, as machine-conversations.ts leaves it. */
async function copy(did: string, text: string, conversation?: string): Promise<string> {
  const root = copiesRoot(dir)
  const id = copyId(did, 'claude-jsonl', `h:${digestOf(Buffer.from(text))}`, 0)
  const file = copyName(id, 0, 'claude-jsonl')
  await writeCopyMeta(root, did, id, { file, format: 'claude-jsonl', accounts: [], len: Buffer.byteLength(text), taken: Buffer.byteLength(text), rev: 0, skipping: false, tail: digestOf(Buffer.from(text).subarray(-1024)), wordsFrom: 0, seenOff: false, ...(conversation ? { conversation } : {}) })
  writeFileSync(copyPath(root, did, file), text)
  return copyPath(root, did, file)
}

function run(h: ReturnType<typeof boot>, sessionId: string, path: string, machine?: string): void {
  h.send({ type: 'run-start', meta: { sessionId, configLabel: sessionId, projectCwd: '/home/pat/garden', provider: 'claude', startedAt: 100, ...(machine ? { machine } : {}) } })
  h.send({ type: 'transcript-bind', sessionId, path, confidence: 'exact' })
  h.worker.tickNow()
  h.send({ type: 'run-end', sessionId, ts: 200, status: 'exited' })
}

const rows = <T>(sql: string): T[] => {
  const raw = new Database(dbPath())
  try { return raw.prepare(sql).all() as T[] } finally { raw.close() }
}
const conversations = () => rows<{ convId: number; machineId: string | null; projectKey: string }>('SELECT convId, machineId, projectKey FROM conversations ORDER BY convId')
const local = () => { const p = join(dir, '11111111-2222-4333-8444-555555555555.jsonl'); writeFileSync(p, said('user', 'here words') + said('assistant', 'here reply', 1)); return p }

/** One conversation here and one on each of two machines, all in folders of the same name. */
async function three() {
  const h = boot()
  const a = await copy(DID_A, said('user', 'alpha words') + said('assistant', 'alpha reply', 2))
  const b = await copy(DID_B, said('user', 'bravo words') + said('assistant', 'bravo reply', 3))
  run(h, 'here', local())
  run(h, 'on-a', a, DID_A)
  run(h, 'on-b', b, DID_B)
  return { h, a, b }
}

describe('conversations of other machines', () => {
  it('stand under their machine, in a project of that machine alone', async () => {
    await three()
    const got = conversations()
    expect(got.map((c) => c.machineId)).toEqual([null, DID_A, DID_B])
    expect(new Set(got.map((c) => c.projectKey)).size).toBe(3)
  })

  it('deleting one notes its copy and leaves the cut to the main process, which alone writes to it', async () => {
    const { h, a, b } = await three()
    const id = conversations()[1].convId
    expect(h.query('delete-conversation', { conversationId: id })).toEqual([expect.objectContaining({ deleted: true })])
    expect(readFileSync(a, 'utf8')).toContain('alpha words')
    expect(h.out.filter((m) => m.type === 'cut-copies')).toEqual([{ type: 'cut-copies', dids: [DID_A] }])
    // A note nobody took up is said again at the next open.
    h.worker.stop()
    const again = boot()
    expect(again.out.filter((m) => m.type === 'cut-copies')).toEqual([{ type: 'cut-copies', dids: [DID_A] }])
    expect(await cutNoted(copiesRoot(dir), DID_A)).toBe(1)
    expect(existsSync(`${a}.tocut`)).toBe(false)
    expect(readFileSync(a, 'utf8')).not.toContain('alpha')
    expect(readFileSync(a, 'utf8')).toContain('"m2"')
    expect(readFileSync(b, 'utf8')).toContain('bravo words')
  })

  it('a delete that is refused, and Delete all, leave the copy of a conversation that stays', async () => {
    const h = boot()
    const a = await copy(DID_A, said('user', 'alpha words') + said('assistant', 'alpha reply', 2))
    // Its run goes on: the conversation is live, so neither delete takes it.
    h.send({ type: 'run-start', meta: { sessionId: 'on-a', configLabel: 'on-a', projectCwd: '/home/pat/garden', provider: 'claude', startedAt: 100, machine: DID_A } })
    h.send({ type: 'transcript-bind', sessionId: 'on-a', path: a, confidence: 'exact' })
    h.worker.tickNow()
    expect(h.query('delete-conversation', { conversationId: conversations()[0].convId })).toEqual([expect.objectContaining({ deleted: false })])
    expect(existsSync(`${a}.tocut`)).toBe(false)
    h.query('clear-all')
    expect(conversations()).toHaveLength(1)
    expect(existsSync(`${a}.tocut`)).toBe(false)
    expect(readFileSync(a, 'utf8')).toContain('alpha words')
  })

  it('delete all and Keep for cut the copies of what they delete', async () => {
    const { h, a, b } = await three()
    h.query('clear-all')
    expect(h.out.filter((m) => m.type === 'cut-copies')).toEqual([{ type: 'cut-copies', dids: [DID_A, DID_B] }])
    for (const did of [DID_A, DID_B]) await cutNoted(copiesRoot(dir), did)
    for (const p of [a, b]) expect(readFileSync(p, 'utf8')).not.toContain('words')
  })

  it('delete all takes a copy with no note beside it, and one the index never read', async () => {
    const h = boot()
    const a = await copy(DID_A, said('user', 'alpha words'))
    run(h, 'on-a', a, DID_A)
    // The app stopped between the first append to a new copy and the write of its note; another copy is not read yet.
    const loose = await copy(DID_A, said('user', 'loose words'))
    rmSync(loose.replace(/\.jsonl$/, '.copy.json'))
    const unread = await copy(DID_B, said('user', 'unread words'))
    h.query('clear-all')
    for (const did of [DID_A, DID_B]) await cutNoted(copiesRoot(dir), did)
    expect(existsSync(loose)).toBe(false)
    for (const p of [a, unread]) expect(readFileSync(p, 'utf8')).not.toContain('words')
  })

  it('Keep for in the worker notes the copies of what it deletes, and they are cut', async () => {
    const { h, a, b } = await three()
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    h.send({ type: 'retention', days: 30, chosen: true })
    for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
    expect(conversations()).toEqual([])
    const dids = new Set(h.out.flatMap((m) => (m.type === 'cut-copies' ? m.dids : [])))
    expect([...dids].sort()).toEqual([DID_A, DID_B])
    for (const did of dids) await cutNoted(copiesRoot(dir), did)
    for (const p of [a, b]) expect(readFileSync(p, 'utf8')).not.toContain('words')
  })

  it('gives a conversation of a machine the key Tokenomics stored it by, so its cost is found', async () => {
    const h = boot()
    run(h, 'on-a', await copy(DID_A, said('user', 'alpha words') + said('assistant', 'alpha reply', 2), 's1'), DID_A)
    const [{ convId }] = conversations()
    const [{ facts }] = h.query('conversation-detail', { conversationId: convId }) as Array<{ facts: { fileKeys: string[] } }>
    const [place] = h.query('conversation-place', { conversationId: convId }) as Array<{ files: Array<{ key: string }> }>
    expect(place.files.map((f) => f.key)).toEqual(facts.fileKeys)
    const usage = openTkDb(join(dir, 'tk.db'))
    usage.insertEvents([{ dedupKey: 'c:m2:r2', sessionId: 's1', machine: DID_A, provider: 'claude', model: 'claude-opus-4-8', priceModel: 'claude-opus-4-8', ts: 100, cwd: '/home/pat/garden', inTok: 1_000_000, outTok: 0, cacheReadTok: 0, cacheCreateTok: 0, configId: null }])
    const costs = facts.fileKeys.map((key) => usage.querySessionDetail({ 'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 } }, key)?.costUsd)
    usage.close()
    expect(costs).toEqual([5])
  })

  it('a machine left out takes its rows alone, while open and at the next open', async () => {
    const { h } = await three()
    await forgetMachineCopies(copiesRoot(dir), DID_A, true)
    h.query('delete-machine')
    expect(conversations().map((c) => c.machineId)).toEqual([null, DID_B])
    expect(rows<{ content: string }>("SELECT content FROM messages WHERE content LIKE '%alpha%'")).toEqual([])
    expect(rows('SELECT 1 AS x FROM runs WHERE machineId = \'' + DID_A + '\'')).toEqual([])
    expect(readdirSync(copiesRoot(dir)).filter((n) => n.startsWith('transcripts.'))).toEqual([])
    h.worker.stop()
    await forgetMachineCopies(copiesRoot(dir), DID_B, true)
    boot()
    expect(conversations().map((c) => c.machineId)).toEqual([null])
  })

  it('a store of an earlier build takes the column, and keeps its rows', () => {
    const h = boot()
    run(h, 'here', local())
    h.worker.stop()
    const raw = new Database(dbPath())
    raw.exec('ALTER TABLE runs DROP COLUMN machineId')
    raw.close()
    openTranscriptsDb(dbPath()).close()
    expect(rows('SELECT machineId FROM runs')).toEqual([{ machineId: null }])
    expect(conversations()).toHaveLength(1)
  })
})
