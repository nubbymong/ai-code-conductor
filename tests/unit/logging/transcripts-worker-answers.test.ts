/**
 * WAIT42 PR 4 (#823): what the transcripts worker says so that main can tell a busy process from one that does not answer.
 *
 * The worker is one synchronous thread that takes its messages in their order. It keeps no timer for this. It answers:
 *  - `ping` with `pong`, between its steps (the list's build, the clean-up, Keep for), so a slow build that moves answers;
 *  - every ONE long call (opening the index, the compaction, Reclaim, a checkpoint, deleting all or one, the prompt index and
 *    the final read of a transcript) with `busy` and the job's name and its own limit BEFORE it, and `done` after it, also
 *    when it throws, so main holds its count off for as long as the job's limit says and no longer;
 *  - the list's build with `building { done, total }` on the new-messages event, at most 4 a second, only while a view follows.
 *
 * Host-safe: the SQLite layer is a fake with the same contract (the SQL is the native tests'), the transcript files an
 * in-memory port, so the worker's own logic runs under plain Node. Time is fake except in the one test that needs the
 * event loop's own turns (a MessageChannel stands for the pipe).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MessageChannel } from 'node:worker_threads'

type Out = import('../../../src/main/logging/log-worker-transport').FromTranscriptsWorker
type In = import('../../../src/main/logging/log-worker-transport').ToTranscriptsWorker
type Loose = { type: string; [k: string]: unknown }

const fake = vi.hoisted(() => {
  const state = {
    /** What the worker has posted so far (the worker under test sets it at boot). */
    out: [] as Array<{ type: string; job?: string; [k: string]: unknown }>,
    /** For each long call of the file: its name and the job that was open (busy, not yet done) when it ran. */
    longCalls: [] as Array<{ name: string; openJob: string | null }>,
    /** A long call that throws, by name, once. */
    throwIn: null as string | null,
    runs: [] as Array<{ runId: number; sessionId: string; status: string }>,
    trs: [] as Array<{ id: number; runId: number; path: string; status: string; cursor: number }>,
    next: 1,
    buildCalls: 0,
    build: ((_n: number): unknown => ({ state: 'done', runs: 0 })) as (n: number) => unknown,
    built: true,
    step: ((): unknown => ({ state: 'done', removed: 0 })) as () => unknown,
    reclaim: ((): unknown => ({ state: 'done', bytesBefore: 0, bytesAfter: 0, needBytes: 0 })) as () => unknown,
    prune: ((): unknown => ({ deleted: 0, deletedMessages: 0, more: false })) as () => unknown,
    deleted: true,
    openedWith: [] as Array<string | null>,
  }
  return state
})

/** The job that is open now: a busy with no done after it. */
function openJobNow(): string | null {
  const open: string[] = []
  for (const m of fake.out) {
    if (m.type === 'busy') open.push(String(m.job))
    else if (m.type === 'done') { const i = open.lastIndexOf(String(m.job)); if (i >= 0) open.splice(i, 1) }
  }
  return open.length > 0 ? open[open.length - 1] : null
}
function long<T>(name: string, run: () => T): T {
  fake.longCalls.push({ name, openJob: openJobNow() })
  if (fake.throwIn === name) { fake.throwIn = null; throw new Error(`${name} failed`) }
  return run()
}

vi.mock('../../../src/main/logging/transcripts-db', () => ({
  openTranscriptsDb: () => {
    fake.longCalls.push({ name: 'open', openJob: openJobNow() })
    if (fake.throwIn === 'open') { fake.throwIn = null; throw new Error('open failed') }
    return {
      closeDanglingRuns: () => 0,
      listResumableTranscripts: () => [],
      getRunScope: (runId: number) => { const r = fake.runs.find((x) => x.runId === runId); return r ? { sessionId: r.sessionId, configId: null } : null },
      getOpenRunId: () => null,
      insertRun: (m: { sessionId: string }) => { const runId = fake.next++; fake.runs.push({ runId, sessionId: m.sessionId, status: 'running' }); return runId },
      closeRun: () => {},
      closeAllOpenRuns: () => [],
      bindTranscript: (runId: number, path: string) => {
        const t = { id: fake.next++, runId, path, status: 'pending', cursor: 0 }
        fake.trs.push(t)
        return { transcriptId: t.id, ord: 0, isNew: true, cursor: 0, sourceFormat: 'claude-jsonl', status: 'pending', identityChanged: false, readDigest: null }
      },
      findTranscript: (_runId: number, path: string) => { const t = fake.trs.find((x) => x.path === path); return t ? { transcriptId: t.id } : null },
      priorBindings: () => [],
      advanceCursor: () => {},
      setTranscriptStatus: (id: number, status: string) => { const t = fake.trs.find((x) => x.id === id); if (t) t.status = status },
      appendMessages: () => {},
      appendBatch: () => ({ conversationId: null }),
      nextIdx: () => 0,
      lastMessageTs: () => null,
      closeEndedSpans: () => {},
      closeRunSpans: () => {},
      nameLiveConversation: () => false,
      indexClock: (now: number) => ({ seen: now, heldAt: null, jumped: false }),
      cleanupStep: () => fake.step(),
      reclaimSpace: () => long('reclaimSpace', () => fake.reclaim()),
      checkpoint: () => long('checkpoint', () => undefined),
      clearAll: () => long('clearAll', () => ({ deletedRuns: 1, deletedMessages: 2 })),
      deleteConversation: () => long('deleteConversation', () => ({ deleted: fake.deleted })),
      conversationKeys: () => [],
      deleteMachine: () => long('deleteMachine', () => 1),
      // every call is recorded with the job that is open when it is made: the one that ends the build is the prompt index
      buildStep: (n: number) => { fake.buildCalls++; fake.longCalls.push({ name: 'buildStep', openJob: openJobNow() }); return fake.build(n) },
      conversationsBuilt: () => fake.built,
      conversationGroups: () => [],
      pruneOlderThan: () => fake.prune(),
      exportList: () => [],
      storage: () => ({ bytes: 4096, conversations: 3, ready: true, older: { 365: 0, 90: 1, 30: 2 } }),
      close: () => {},
    }
  },
}))

const { createTranscriptsWorker } = await import('../../../src/main/logging/transcripts-worker')
const { FakeTranscriptsWorkerTransport } = await import('../../../src/main/logging/log-worker-transport')

const L = (obj: object): string => JSON.stringify(obj)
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
function boot(opts: { open?: boolean } = {}) {
  const t = new FakeTranscriptsWorkerTransport()
  const out: Out[] = []
  fake.out = out as never
  t.onMessage((m) => out.push(m))
  const w = createTranscriptsWorker(t.asWorkerSide(), memoryFs(files) as never)
  workers.push(w)
  const send = (m: In | Loose) => t.post(m as In)
  if (opts.open !== false) send({ type: 'open', dbPath: ':memory:' })
  return { w, out, send }
}
const types = (out: Out[]): string[] => out.map((m) => m.type)
const jobsOf = (out: Out[]): Array<{ type: 'busy' | 'done'; job: string; limitMs?: number }> =>
  out.filter((m) => m.type === 'busy' || m.type === 'done').map((m) => m as never)

beforeEach(() => {
  fake.out = []; fake.longCalls = []; fake.throwIn = null
  fake.runs = []; fake.trs = []; fake.next = 1; fake.buildCalls = 0
  fake.build = () => ({ state: 'done', runs: 0 })
  fake.built = true
  fake.step = () => ({ state: 'done', removed: 0 })
  fake.reclaim = () => ({ state: 'done', bytesBefore: 0, bytesAfter: 0, needBytes: 0 })
  fake.prune = () => ({ deleted: 0, deletedMessages: 0, more: false })
  fake.deleted = true
  files = new Map()
})
afterEach(() => {
  for (const w of workers.splice(0)) w.stop()
  vi.useRealTimers()
})

describe('ping: the worker answers between its steps', () => {
  it('answers a ping with a pong', () => {
    const { out, send } = boot()
    send({ type: 'ping' })
    expect(types(out).filter((t) => t === 'pong')).toHaveLength(1)
  })

  it('answers before it has opened anything, and posts no error for it', () => {
    const { out, send } = boot({ open: false })
    send({ type: 'ping' })
    expect(types(out)).toEqual(['pong'])
  })

  it('answers every ping, one pong each, in the order they came among other messages', () => {
    const { out, send } = boot()
    send({ type: 'ping' })
    send({ type: 'run-start', meta: { sessionId: 's1', configLabel: 'C', provider: 'a-provider', startedAt: 1 } })
    send({ type: 'ping' })
    const seq = types(out).filter((t) => t === 'pong' || t === 'ready' || t === 'error')
    expect(seq).toEqual(['ready', 'pong', 'pong'])
  })

  it('a pong goes between two steps of a build of a large index, not at its end', async () => {
    const STEPS = 3000
    fake.built = false
    fake.build = () => (fake.buildCalls < STEPS
      ? { state: 'pending', runs: 4 }
      : { state: 'done', runs: 0, totals: { conversations: 1, runs: 1, defaulted: 0, failed: 0 } })
    const { port1, port2 } = new MessageChannel()
    const host = { post: (m: Out) => port1.postMessage(m), onMessage: (h: (m: In) => void) => { port1.on('message', h) } }
    const w = createTranscriptsWorker(host as never, memoryFs(files) as never)
    workers.push(w)
    let stepsAtPong = -1
    const ended = new Promise<void>((resolve) => {
      port2.on('message', (m: Out) => {
        if (m.type === 'ready') port2.postMessage({ type: 'ping' })
        if (m.type === 'pong') stepsAtPong = fake.buildCalls
        if (m.type === 'new-messages' && m.built) resolve()
      })
    })
    port2.postMessage({ type: 'open', dbPath: ':memory:' })
    await ended
    port1.close(); port2.close()
    expect(stepsAtPong).toBeGreaterThan(0)
    expect(stepsAtPong).toBeLessThan(STEPS - 1)
  })
})

describe('busy and done: one long call is told before it starts and after it ends', () => {
  /** Each long call is made while its job is open, and the job is closed by its done, also after a throw. */
  const closedAround = (out: Out[], job: string): boolean => {
    const j = jobsOf(out).filter((x) => x.job === job)
    const b = j.findIndex((x) => x.type === 'busy')
    const d = j.findIndex((x) => x.type === 'done')
    return b >= 0 && d > b
  }

  it('opening the index says busy with its own 2 minutes, then ready, and done after it', () => {
    const { out } = boot()
    const j = jobsOf(out)
    expect(j[0]).toEqual({ type: 'busy', job: 'open', limitMs: 120_000 })
    expect(j[j.length - 1]).toEqual({ type: 'done', job: 'open' })
    expect(types(out).indexOf('ready')).toBeGreaterThan(types(out).indexOf('busy'))
    expect(fake.longCalls.find((c) => c.name === 'open')?.openJob).toBe('open')
  })

  it('an index that cannot be opened is busy and done as well, and says why', () => {
    fake.throwIn = 'open'
    const { out } = boot()
    expect(closedAround(out, 'open')).toBe(true)
    expect(out.some((m) => m.type === 'error')).toBe(true)
    expect(types(out)).not.toContain('ready')
  })

  it('the clean-up\'s compaction is busy with 10 minutes, and done when it throws too', () => {
    vi.useFakeTimers()
    fake.step = () => ({ state: 'vacuum', removed: 1 })
    const { out } = boot()
    vi.advanceTimersByTime(10_000)
    expect(fake.longCalls.find((c) => c.name === 'reclaimSpace')?.openJob).toBe('compaction')
    expect(jobsOf(out).find((x) => x.type === 'busy' && x.job === 'compaction')).toMatchObject({ limitMs: 600_000 })
    expect(closedAround(out, 'compaction')).toBe(true)
  })

  it('a compaction that throws is done all the same', () => {
    vi.useFakeTimers()
    fake.step = () => ({ state: 'vacuum', removed: 1 })
    fake.throwIn = 'reclaimSpace'
    const { out } = boot()
    vi.advanceTimersByTime(10_000)
    expect(closedAround(out, 'compaction')).toBe(true)
  })

  it('Reclaim space is busy with 10 minutes', () => {
    const { out, send } = boot()
    send({ type: 'query', id: 1, kind: 'reclaim', args: {} })
    expect(fake.longCalls.find((c) => c.name === 'reclaimSpace')?.openJob).toBe('reclaim')
    expect(jobsOf(out).find((x) => x.type === 'busy' && x.job === 'reclaim')).toMatchObject({ limitMs: 600_000 })
    expect(closedAround(out, 'reclaim')).toBe(true)
    expect(out.some((m) => m.type === 'query-result' && m.id === 1)).toBe(true)
  })

  it('Reclaim that throws answers its asker with an error, and is done', () => {
    const { out, send } = boot()
    fake.throwIn = 'reclaimSpace'
    send({ type: 'query', id: 7, kind: 'reclaim', args: {} })
    expect(closedAround(out, 'reclaim')).toBe(true)
    expect(out.find((m) => m.type === 'error' && m.id === 7)).toBeDefined()
  })

  it('deleting all is busy, with its checkpoint inside it and not a second job', () => {
    const { out, send } = boot()
    send({ type: 'query', id: 2, kind: 'clear-all', args: {} })
    expect(fake.longCalls.filter((c) => c.name === 'clearAll' || c.name === 'checkpoint').map((c) => c.openJob)).toEqual(['delete-all', 'delete-all'])
    expect(jobsOf(out).filter((x) => x.type === 'busy' && x.job !== 'open')).toHaveLength(1)
    expect(closedAround(out, 'delete-all')).toBe(true)
  })

  it('deleting one conversation is busy, and done when it throws', () => {
    const { out, send } = boot()
    send({ type: 'query', id: 3, kind: 'delete-conversation', args: { conversationId: 5 } })
    expect(fake.longCalls.find((c) => c.name === 'deleteConversation')?.openJob).toBe('delete')
    expect(closedAround(out, 'delete')).toBe(true)
    fake.throwIn = 'deleteConversation'
    send({ type: 'query', id: 4, kind: 'delete-conversation', args: { conversationId: 5 } })
    expect(jobsOf(out).filter((x) => x.job === 'delete' && x.type === 'done')).toHaveLength(2)
  })

  it('a machine left out is busy while its rows go, at the open too, and never one job inside another', () => {
    const data = mkdtempSync(join(tmpdir(), 'tw-forget-'))
    const note = (did: string): string => join(data, 'machine-conversations', `transcripts.forget-${did}`)
    mkdirSync(join(data, 'machine-conversations'))
    writeFileSync(note('a'.repeat(32)), '')
    const { out, send } = boot({ open: false })
    send({ type: 'open', dbPath: join(data, 'transcripts.db') })
    writeFileSync(note('b'.repeat(32)), '')
    send({ type: 'query', id: 9, kind: 'delete-machine', args: {} })
    expect(fake.longCalls.filter((c) => c.name === 'deleteMachine').map((c) => c.openJob)).toEqual(['delete', 'delete'])
    let depth = 0
    for (const m of jobsOf(out)) { depth += m.type === 'busy' ? 1 : -1; expect(depth).toBeGreaterThanOrEqual(0); expect(depth).toBeLessThanOrEqual(1) }
    expect(existsSync(note('a'.repeat(32))) || existsSync(note('b'.repeat(32)))).toBe(false)
    rmSync(data, { recursive: true, force: true })
  })

  it('the checkpoint that ends Keep for is a job of its own', () => {
    vi.useFakeTimers()
    fake.prune = () => ({ deleted: 2, deletedMessages: 9, more: false })
    const { out, send } = boot()
    send({ type: 'retention', days: 90, chosen: true })
    vi.advanceTimersByTime(10)
    expect(fake.longCalls.find((c) => c.name === 'checkpoint')?.openJob).toBe('checkpoint')
    expect(closedAround(out, 'checkpoint')).toBe(true)
  })

  it('the prompt index at the end of the build is a job, and a step of the build is not', () => {
    vi.useFakeTimers()
    fake.built = false
    const answers: unknown[] = [
      { state: 'pending', runs: 4 },
      { state: 'index', runs: 1 },
      { state: 'done', runs: 0, totals: { conversations: 7, runs: 9, defaulted: 0, failed: 0 } },
    ]
    fake.build = () => answers.shift() ?? { state: 'done', runs: 0 }
    const { out } = boot()
    vi.advanceTimersByTime(30)
    const calls = fake.longCalls.filter((c) => c.name === 'buildStep')
    expect(calls.map((c) => c.openJob)).toEqual([null, null, 'prompt-index'])
    expect(closedAround(out, 'prompt-index')).toBe(true)
    expect(jobsOf(out).filter((x) => x.type === 'busy' && x.job === 'prompt-index')).toHaveLength(1)
  })

  describe('the final read of a transcript, which reads to the file\'s end with no limit', () => {
    const PATH = '/projects/a/conv-1.jsonl'
    /** A long transcript of records the app does not show: the final read stores nothing and posts nothing of its own. */
    function bigQuietTranscript(): void {
      const line = L({ type: 'a-record-nobody-shows', timestamp: '2026-10-01T10:00:00.000Z' })
      files.set(PATH, Buffer.from(Array.from({ length: 2000 }, () => line).join('\n') + '\n'))
    }
    function bound() {
      bigQuietTranscript()
      const b = boot()
      b.send({ type: 'run-start', meta: { sessionId: 's1', configLabel: 'C', provider: 'a-provider', startedAt: 1 } })
      b.send({ type: 'transcript-bind', sessionId: 's1', path: PATH, confidence: 'exact' })
      return b
    }

    it('at a run\'s end it is busy first and done after, with nothing of the worker\'s between that says otherwise', () => {
      const { out, send } = bound()
      const before = out.length
      send({ type: 'run-end', sessionId: 's1', ts: 5, status: 'exited' })
      const mine = out.slice(before)
      expect(mine[0]).toMatchObject({ type: 'busy', job: 'final-read', limitMs: 600_000 })
      expect(mine[mine.length - 1]).toMatchObject({ type: 'done', job: 'final-read' })
    })

    it('at an unbind it is a job too', () => {
      const { out, send } = bound()
      const before = out.length
      send({ type: 'transcript-unbind', sessionId: 's1', path: PATH })
      expect(closedAround(out.slice(before), 'final-read')).toBe(true)
    })

    it('a run that starts over the same session retires the old run\'s tails with the same job', () => {
      const { out, send } = bound()
      const before = out.length
      send({ type: 'run-start', meta: { sessionId: 's1', configLabel: 'C', provider: 'a-provider', startedAt: 9 } })
      expect(closedAround(out.slice(before), 'final-read')).toBe(true)
    })
  })

  it('no job is left open: every busy has its done, whatever the order of the messages', () => {
    vi.useFakeTimers()
    fake.step = () => ({ state: 'vacuum', removed: 1 })
    const { out, send } = boot()
    send({ type: 'query', id: 1, kind: 'reclaim', args: {} })
    send({ type: 'query', id: 2, kind: 'clear-all', args: {} })
    send({ type: 'query', id: 3, kind: 'delete-conversation', args: { conversationId: 1 } })
    vi.advanceTimersByTime(60_000)
    const open = new Set<string>()
    for (const m of jobsOf(out)) { if (m.type === 'busy') open.add(m.job); else open.delete(m.job) }
    expect([...open]).toEqual([])
  })

  it('never one job inside another: busy, done, busy, done', () => {
    const { out, send } = boot()
    send({ type: 'query', id: 1, kind: 'clear-all', args: {} })
    send({ type: 'query', id: 2, kind: 'delete-conversation', args: { conversationId: 1 } })
    let depth = 0
    for (const m of jobsOf(out)) { depth += m.type === 'busy' ? 1 : -1; expect(depth).toBeGreaterThanOrEqual(0); expect(depth).toBeLessThanOrEqual(1) }
    expect(depth).toBe(0)
  })
})

describe('a new long call cannot go unsaid', () => {
  // Every method of the index is one of the two lists. A method that is added must be put in one of them, and a long one
  // is told by busy and done in the worker (the tests above name each), so a new long call cannot slip in unsaid.
  const LONG = ['reclaimSpace', 'checkpoint', 'clearAll', 'deleteConversation', 'deleteMachine', 'buildStep']
  const SHORT = [
    'insertRun', 'closeRun', 'getOpenRunId', 'closeAllOpenRuns', 'setRunAccount', 'renameRun', 'closeDanglingRuns', 'reopenRun', 'getRunScope',
    'lastMessageTs', 'bindTranscript', 'findTranscript', 'priorBindings', 'setTranscriptStatus', 'advanceCursor', 'listResumableTranscripts',
    'appendMessages', 'appendBatch', 'closeRunSpans', 'closeEndedSpans', 'nameLiveConversation', 'nextIdx', 'readMessagesPage', 'conversationGroups',
    'conversations', 'outline', 'conversationForSession', 'conversationDetail', 'conversationPlace', 'renameConversation', 'exportList', 'storage',
    'pruneOlderThan', 'indexClock', 'conversationsBuilt', 'searchMessages', 'ingestStats', 'cleanupStep', 'sessionActivity',
    'upsertSessionConversation', 'getSessionConversation', 'conversationKeys', 'close',
  ]
  const methodsOfTheIndex = (): string[] => {
    const src = readFileSync(join(process.cwd(), 'src/main/logging/transcripts-db.ts'), 'utf8').replace(/\r\n/g, '\n')
    const start = src.indexOf('export interface TranscriptsDb {')
    const end = src.indexOf('\n}\n', start)
    return [...src.slice(start, end).matchAll(/^ {2}([a-zA-Z]+)\(/gm)].map((m) => m[1])
  }

  it('every method of the index is named as short or long', () => {
    const named = new Set([...LONG, ...SHORT])
    const unnamed = methodsOfTheIndex().filter((m) => !named.has(m))
    expect(unnamed).toEqual([])
  })

  it('no method is on both lists, and none named here is gone from the index', () => {
    expect(LONG.filter((m) => SHORT.includes(m))).toEqual([])
    const have = new Set(methodsOfTheIndex())
    expect([...LONG, ...SHORT].filter((m) => !have.has(m))).toEqual([])
  })

  // The long calls of the worker's own source: each index method that is one long call, and the final read of a transcript
  // (its definition is not a call).
  const LONG_CALLS: Array<{ name: string; re: RegExp }> = [
    ...['reclaimSpace', 'checkpoint', 'clearAll', 'deleteConversation', 'deleteMachine'].map((name) => ({ name, re: new RegExp(`db!?\\.${name}\\(`, 'g') })),
    { name: 'drainTailToEnd', re: /(?<!function )\bdrainTailToEnd\(/g },
  ]

  it('the worker calls each long method only inside a job: the nearest job( before each call is still open there', () => {
    const src = readFileSync(join(process.cwd(), 'src/main/logging/transcripts-worker.ts'), 'utf8')
    for (const { name, re } of LONG_CALLS) {
      const calls = [...src.matchAll(re)].map((m) => m.index ?? 0)
      expect(calls.length, name).toBeGreaterThan(0)
      for (const at of calls) {
        const read = jobOpenAt(src, at)
        expect(read.nearest, `${name} at ${at}: no job( before it`).not.toBeNull()
        expect(read.open, `${name} at ${at}: the nearest job( before it is closed`).toBe(true)
      }
    }
  })

  it('the check reads the code, not a window of it: a call after a closed job(, or after none, is outside', () => {
    const inside = (code: string, call: string): boolean => jobOpenAt(code, code.indexOf(call)).open
    const outside = [
      ["job('compaction', L, () => x()); const r = db!.reclaimSpace(hasRoom)", 'db!.reclaimSpace('],
      ['const r = db!.reclaimSpace(hasRoom)', 'db!.reclaimSpace('],
      ["job('x', L, () => { return ')(' }); db!.checkpoint()", 'db!.checkpoint('],
      ["job('x', L, () => /\\(/.test(s)); db!.checkpoint()", 'db!.checkpoint('],
      ["job('x', L, () => `${f(')')}(`); db!.checkpoint()", 'db!.checkpoint('],
      ["job('x', L, () => y) // job(\ndb!.checkpoint()", 'db!.checkpoint('],
      ["/* job( */ db!.clearAll()", 'db!.clearAll('],
      ["queue.job('x', L, () => db!.checkpoint())", 'db!.checkpoint('],
    ]
    for (const [code, call] of outside) expect(inside(code, call), code).toBe(false)
    const within = [
      ["job('reclaim', L, () => db!.reclaimSpace(hasRoom))", 'db!.reclaimSpace('],
      ["job('x', L, () => {\n  // a ) in a comment\n  const s = ')'\n  return db!.checkpoint()\n})", 'db!.checkpoint('],
      ["job('x', L, () => { if (a(b)) return f(`${')'}`, /\\)/); return db!.clearAll() })", 'db!.clearAll('],
      ["job('final-read', L, () => drainTailToEnd(tail)) // pick up", 'drainTailToEnd('],
    ]
    for (const [code, call] of within) expect(inside(code, call), code).toBe(true)
  })
})

/** Reads `src` as code from its start up to `at`: strings, template text, comments and regular expressions are passed over,
 *  and each `(` stays open until its `)`. `nearest`: where the nearest `job(` call before `at` opens (a method named job, or
 *  the word in a string or comment, is none); `open`: whether that parenthesis is still open at `at`, so whatever stands
 *  at `at` is inside the job's arguments. */
function jobOpenAt(src: string, at: number): { nearest: number | null; open: boolean } {
  const opens: number[] = []
  let nearest: number | null = null
  let prev = ''
  for (let i = 0; i < at; i++) {
    const c = src[i]
    if (/\s/.test(c)) continue
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? at : e; continue }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? at : e + 1; continue }
    if (c === '/' && (prev === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prev))) { i = skipRegex(src, i); prev = 'r'; continue }
    if (c === "'" || c === '"') { i = skipQuoted(src, i); prev = 'q'; continue }
    if (c === '`') { i = skipTemplate(src, i); prev = 'q'; continue }
    if (c === '(') {
      opens.push(i)
      if (src.slice(i - 3, i) === 'job' && !/[\w$.]/.test(src[i - 4] ?? '')) nearest = i
    } else if (c === ')') {
      opens.pop()
    }
    prev = c
  }
  return { nearest, open: nearest !== null && opens.includes(nearest) }
}
function skipQuoted(src: string, i: number): number {
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === '\\') { j++; continue }
    if (src[j] === src[i] || src[j] === '\n') return j
  }
  return src.length
}
function skipTemplate(src: string, i: number): number {
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j]
    if (c === '\\') { j++; continue }
    if (c === '`') return j
    if (c === '$' && src[j + 1] === '{') {
      let depth = 1
      for (j += 2; j < src.length && depth > 0; j++) {
        const d = src[j]
        if (d === "'" || d === '"') j = skipQuoted(src, j)
        else if (d === '`') j = skipTemplate(src, j)
        else if (d === '{') depth++
        else if (d === '}') depth--
      }
      j-- // the outer loop's step lands just past the closing brace
    }
  }
  return src.length
}
function skipRegex(src: string, i: number): number {
  let inClass = false
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j]
    if (c === '\\') { j++; continue }
    if (c === '\n') return j
    if (inClass) { if (c === ']') inClass = false; continue }
    if (c === '[') inClass = true
    else if (c === '/') return j
  }
  return src.length
}

describe('the build says how far it is', () => {
  beforeEach(() => vi.useFakeTimers())

  const building = (out: Out[]) => out.filter((m): m is Extract<Out, { type: 'new-messages' }> => m.type === 'new-messages' && 'building' in m && (m as { building?: unknown }).building !== undefined)
  const step = (done: number, total: number) => ({ state: 'pending', runs: 4, progress: { done, total } })

  it('puts building { done, total } on the new-messages event, with count 0 and no session', () => {
    fake.built = false
    fake.build = () => step(339, 1380)
    const { out, send } = boot()
    send({ type: 'follow', on: true })
    vi.advanceTimersByTime(0)
    const b = building(out)
    expect(b).toHaveLength(1)
    expect(b[0]).toMatchObject({ sessionId: '', configId: null, count: 0, building: { done: 339, total: 1380 } })
  })

  it('at most four a second: a burst of steps inside 250 ms posts one, the next step after it posts again', () => {
    fake.built = false
    let n = 0
    fake.build = () => step(++n, 100)
    const { out, send } = boot()
    send({ type: 'follow', on: true })
    for (let i = 0; i < 20; i++) vi.advanceTimersByTime(1)
    expect(building(out).length).toBeLessThanOrEqual(1)
    vi.advanceTimersByTime(250)
    expect(building(out).length).toBe(2)
    vi.advanceTimersByTime(1000)
    expect(building(out).length).toBeLessThanOrEqual(2 + 4)
  })

  it('says nothing while no Transcripts view follows', () => {
    fake.built = false
    fake.build = () => step(10, 100)
    const { out } = boot()
    vi.advanceTimersByTime(2_000)
    expect(building(out)).toEqual([])
  })

  it('a view that turns on in the middle of the build is told at the next step, not at the end', () => {
    fake.built = false
    fake.build = () => step(50, 100)
    const { out, send } = boot()
    vi.advanceTimersByTime(500)
    expect(building(out)).toEqual([])
    send({ type: 'follow', on: true })
    vi.advanceTimersByTime(5)
    expect(building(out).length).toBeGreaterThanOrEqual(1)
  })

  it('a view that turns off stops it', () => {
    fake.built = false
    fake.build = () => step(50, 100)
    const { out, send } = boot()
    send({ type: 'follow', on: true })
    vi.advanceTimersByTime(300)
    const seen = building(out).length
    send({ type: 'follow', on: false })
    vi.advanceTimersByTime(5_000)
    expect(building(out).length).toBe(seen)
  })

  it('the list\'s first answer carries the same two numbers, so the first paint has them', () => {
    fake.built = false
    fake.build = () => step(339, 1380)
    const { out, send } = boot()
    vi.advanceTimersByTime(0)
    send({ type: 'query', id: 1, kind: 'conversation-groups', args: { by: 'recent' } })
    const answer = out.find((m) => m.type === 'query-result' && m.id === 1) as { rows: Array<Record<string, unknown>> }
    expect(answer.rows[0]).toMatchObject({ building: true, done: 339, total: 1380 })
  })

  it('a list that is built carries no count', () => {
    fake.built = true
    const { out, send } = boot()
    send({ type: 'query', id: 1, kind: 'conversation-groups', args: { by: 'recent' } })
    const answer = out.find((m) => m.type === 'query-result' && m.id === 1) as { rows: Array<Record<string, unknown>> }
    expect(answer.rows[0]).toMatchObject({ building: false })
    expect(answer.rows[0]).not.toHaveProperty('total')
  })

  it('a step with no count in its answer posts none (a file counted by an older build)', () => {
    fake.built = false
    fake.build = () => ({ state: 'pending', runs: 4 })
    const { out, send } = boot()
    send({ type: 'follow', on: true })
    vi.advanceTimersByTime(300)
    expect(building(out)).toEqual([])
  })
})

// The e2e check's hold (tests/e2e/logs-page.spec.ts): a query of main's under its e2e gate makes the worker hold itself in
// one synchronous call behind the job helper, on its next turn. Here: the worker's gate, the order of its words, its times.
describe('the hold the e2e check asks for', () => {
  afterEach(() => { vi.unstubAllEnvs() })
  const turn = () => new Promise<void>((r) => setImmediate(r))
  const answer = (out: Out[], id: number) => out.find((m) => (m.type === 'query-result' || m.type === 'error') && (m as { id?: number }).id === id) as Loose | undefined

  it('without the e2e gate of its environment it is an unknown kind: an error, and no job', async () => {
    vi.stubEnv('CCC_E2E_WATCHDOG', '')
    vi.stubEnv('CCC_E2E_DATA_DIR', '')
    const { out, send } = boot()
    send({ type: 'query', id: 91, kind: 'hold-for-test', args: { ms: 5 } })
    await turn()
    expect(answer(out, 91)).toMatchObject({ type: 'error', message: 'unknown query kind: hold-for-test' })
    expect(jobsOf(out).filter((j) => j.job === 'hold-for-test')).toEqual([])
  })

  it('with the gate: answered at once, then on the next turn busy, the call, done; read gives the call\'s own times', async () => {
    vi.stubEnv('CCC_E2E_WATCHDOG', '1')
    vi.stubEnv('CCC_E2E_DATA_DIR', 'X:/e2e-data')
    const { out, send } = boot()
    const before = out.length
    send({ type: 'query', id: 92, kind: 'hold-for-test', args: { ms: 30 } })
    expect(answer(out, 92)).toMatchObject({ type: 'query-result', rows: [{ scheduled: true }] })
    // nothing of the job yet: it starts on the next turn, as a timer's job does
    expect(jobsOf(out.slice(before))).toEqual([])
    await turn()
    expect(jobsOf(out.slice(before))).toEqual([{ type: 'busy', job: 'hold-for-test', limitMs: 10 * 60_000 }, { type: 'done', job: 'hold-for-test' }])
    send({ type: 'query', id: 93, kind: 'hold-for-test', args: { read: true } })
    const times = (answer(out, 93) as { rows: Array<{ startedAt: number; endedAt: number }> }).rows[0]
    expect(times.endedAt - times.startedAt).toBeGreaterThanOrEqual(30)
  })

  it('a hold is never longer than its cap: an oversized ask is clamped by the worker itself', async () => {
    vi.stubEnv('CCC_E2E_WATCHDOG', '1')
    vi.stubEnv('CCC_E2E_DATA_DIR', 'X:/e2e-data')
    const { HOLD_FOR_TEST_MAX_MS } = await import('../../../src/main/logging/log-worker-transport')
    expect(HOLD_FOR_TEST_MAX_MS).toBe(60_000)
    const { out, send } = boot()
    // A clock that moves 1 s each time the hold's loop reads it, so the 60 s of the cap pass in a few dozen reads, not in a minute.
    // Without the worker's own clamp the ten minutes asked would take six hundred reads and the call would read ten times as long.
    let reads = 0
    const base = 1_700_000_000_000
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => base + reads++ * 1000)
    try {
      send({ type: 'query', id: 94, kind: 'hold-for-test', args: { ms: 10 * 60_000 } })
      await turn()
      expect(jobsOf(out).filter((j) => j.job === 'hold-for-test').map((j) => j.type)).toEqual(['busy', 'done'])
    } finally { clock.mockRestore() }
    send({ type: 'query', id: 95, kind: 'hold-for-test', args: { read: true } })
    const held = (answer(out, 95) as { rows: Array<{ startedAt: number; endedAt: number }> }).rows[0]
    // the loop ends at the first read that is the cap past the start; the call's own end is the read after that one
    expect(held.endedAt - held.startedAt).toBeGreaterThanOrEqual(HOLD_FOR_TEST_MAX_MS)
    expect(held.endedAt - held.startedAt).toBeLessThanOrEqual(HOLD_FOR_TEST_MAX_MS + 5_000)
  })
})
