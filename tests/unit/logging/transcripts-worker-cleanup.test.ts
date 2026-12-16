/**
 * LOG1: what the transcripts worker does about the records the app does not
 * read, and (later in this file) how it paces the one-time clean-up.
 *
 * Host-safe: the SQLite layer (transcripts-db, better-sqlite3 built for
 * Electron) is replaced by an in-memory fake with the same contract, and the
 * transcript files by an in-memory file port, so the worker's own logic runs
 * under plain Node with nothing on disk. The SQL itself is covered by the
 * native tests (npm run test:unit:native).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'

interface Run { runId: number; sessionId: string; configId: string | null; status: string }
interface Tr { id: number; runId: number; path: string; status: string; cursor: number }
interface Msg { runId: number; idx: number; ts: number; role: string; kind: string; content: string; toolName?: string; toolMeta?: string }

const fake = vi.hoisted(() => ({ runs: [] as Run[], trs: [] as Tr[], msgs: [] as Msg[], next: 1 }))

vi.mock('../../../src/main/logging/transcripts-db', () => ({
  openTranscriptsDb: () => ({
    closeDanglingRuns: () => 0,
    listResumableTranscripts: () => [],
    getRunScope: (runId: number) => { const r = fake.runs.find((x) => x.runId === runId); return r ? { sessionId: r.sessionId, configId: r.configId } : null },
    getOpenRunId: () => null,
    insertRun: (m: { sessionId: string; configId?: string }) => {
      const runId = fake.next++
      fake.runs.push({ runId, sessionId: m.sessionId, configId: m.configId ?? null, status: 'running' })
      return runId
    },
    closeRun: () => {},
    closeAllOpenRuns: () => [],
    bindTranscript: (runId: number, path: string) => {
      const t: Tr = { id: fake.next++, runId, path, status: 'pending', cursor: 0 }
      fake.trs.push(t)
      return { transcriptId: t.id, ord: 0, isNew: true, cursor: 0, sourceFormat: 'claude-jsonl', status: 'pending', identityChanged: false, readDigest: null }
    },
    priorBindings: () => [],
    advanceCursor: (id: number, cursor: number) => { const t = fake.trs.find((x) => x.id === id); if (t) t.cursor = cursor },
    setTranscriptStatus: (id: number, status: string) => { const t = fake.trs.find((x) => x.id === id); if (t) t.status = status },
    appendMessages: (runId: number, msgs: Msg[]) => { for (const m of msgs) fake.msgs.push({ ...m, runId }) },
    appendBatch: (runId: number, id: number, msgs: Msg[], cursor: number) => {
      for (const m of msgs) fake.msgs.push({ ...m, runId })
      const t = fake.trs.find((x) => x.id === id)
      if (t) t.cursor = cursor
    },
    nextIdx: (runId: number) => { const own = fake.msgs.filter((m) => m.runId === runId); return own.length ? Math.max(...own.map((m) => m.idx)) + 1 : 0 },
    lastMessageTs: () => null,
    close: () => {},
  }),
}))

const { createTranscriptsWorker } = await import('../../../src/main/logging/transcripts-worker')
const { FakeTranscriptsWorkerTransport } = await import('../../../src/main/logging/log-worker-transport')
type Out = import('../../../src/main/logging/log-worker-transport').FromTranscriptsWorker
type In = import('../../../src/main/logging/log-worker-transport').ToTranscriptsWorker

const L = (obj: object): string => JSON.stringify(obj)
const T = '2026-10-01T10:00:00.000Z'
const user = (text: string): string => L({ type: 'user', timestamp: T, message: { role: 'user', content: text } })
const NOTE = '[normalize] skipped a record type it does not read: '

/** An in-memory file port: the worker reads these files as it reads real ones. */
function memoryFs(files: Map<string, Buffer>) {
  let nextFd = 3
  const open = new Map<number, string>()
  return {
    statSync: (p: string) => {
      const b = files.get(p)
      if (!b) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return { size: b.length }
    },
    openSync: (p: string) => { const fd = nextFd++; open.set(fd, p); return fd },
    readSync: (fd: number, buf: Buffer, offset: number, length: number, position: number) => {
      const b = files.get(open.get(fd)!)!
      const n = Math.max(0, Math.min(length, b.length - position))
      b.copy(buf, offset, position, position + n)
      return n
    },
    closeSync: (fd: number) => { open.delete(fd) },
  }
}

const workers: Array<{ stop: () => void }> = []
let files: Map<string, Buffer>
function boot() {
  const t = new FakeTranscriptsWorkerTransport()
  const out: Out[] = []
  t.onMessage((m) => out.push(m))
  const w = createTranscriptsWorker(t.asWorkerSide(), memoryFs(files))
  workers.push(w)
  const send = (m: In) => t.post(m)
  send({ type: 'open', dbPath: ':memory:' })
  return { w, out, send }
}
const logs = (out: Out[]): string[] => out.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))
const noted = (out: Out[]): string[] => logs(out).filter((m) => m.startsWith(NOTE))
const append = (path: string, ...lines: string[]): void => {
  files.set(path, Buffer.concat([files.get(path) ?? Buffer.alloc(0), Buffer.from(lines.join('\n') + '\n')]))
}

beforeEach(() => {
  fake.runs = []; fake.trs = []; fake.msgs = []; fake.next = 1
  files = new Map()
})
afterEach(() => {
  for (const w of workers.splice(0)) w.stop()
})

describe('a record type the app does not read (LOG1)', () => {
  const PATH = '/projects/a/conv-1.jsonl'
  function tail() {
    const b = boot()
    b.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'c1', configLabel: 'Config', provider: 'claude', startedAt: 1 } })
    b.send({ type: 'transcript-bind', sessionId: 's1', path: PATH, confidence: 'exact' })
    return b
  }

  it('logs each unread type once, names nothing for an internal one, and stores only the message', () => {
    append(PATH,
      L({ type: 'api-request', timestamp: T, params: {} }),
      L({ type: 'future-record', timestamp: T }),
      L({ type: 'future-record', timestamp: T }),
      user('hello'))
    const { w, out } = tail()
    w.tickNow()
    expect(noted(out)).toEqual([NOTE + 'future-record'])
    expect(logs(out).join('\n')).not.toContain('api-request')
    expect(fake.msgs.map((m) => [m.kind, m.content])).toEqual([['message', 'hello']])
  })

  it('the name is logged once per worker life, however many ticks meet it again', () => {
    append(PATH, L({ type: 'future-record' }), user('one'))
    const { w, out } = tail()
    w.tickNow()
    append(PATH, L({ type: 'future-record' }), L({ type: 'other-record' }), user('two'))
    w.tickNow()
    append(PATH, L({ type: 'other-record' }), L({ type: 'future-record' }))
    w.tickNow()
    expect(noted(out)).toEqual([NOTE + 'future-record', NOTE + 'other-record'])
    expect(fake.msgs.map((m) => m.content)).toEqual(['one', 'two'])
  })

  it('a name that is not 1 to 64 safe characters is logged as (other), and a crafted type puts nothing else in the log', () => {
    append(PATH,
      L({ type: 'X'.repeat(65) }),
      L({ type: 'bell\u0007 and\nnewline' }),
      L({ type: 'esc\u001b[31m' }),
      L({ type: 'has space' }),
      user('x'))
    const { w, out } = tail()
    w.tickNow()
    expect(noted(out)).toEqual([NOTE + '(other)'])
    for (const m of logs(out)) expect(m).not.toMatch(/[\u0000-\u001f]/)
  })

  it('at most 64 names are logged a worker life, whichever tails meet them', () => {
    const b = boot()
    for (const k of ['a', 'b', 'c']) {
      const path = `/projects/${k}/conv.jsonl`
      append(path, ...Array.from({ length: 30 }, (_, i) => L({ type: `rec-${k}${i}` })), user('x'))
      b.send({ type: 'run-start', meta: { sessionId: `s-${k}`, configId: `c-${k}`, configLabel: 'Config', provider: 'claude', startedAt: 1 } })
      b.send({ type: 'transcript-bind', sessionId: `s-${k}`, path, confidence: 'exact' })
    }
    b.w.tickNow()
    expect(noted(b.out)).toHaveLength(64)
    expect(fake.msgs).toHaveLength(3)
  })
})
