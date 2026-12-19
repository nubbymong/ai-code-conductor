/**
 * LOG1: what the transcripts worker does about the records the app does not
 * read, and how it paces the one-time clean-up of the rows an earlier build
 * stored for them.
 *
 * Host-safe: the SQLite layer (transcripts-db, better-sqlite3 built for
 * Electron) is replaced by an in-memory fake with the same contract, and the
 * transcript files by an in-memory file port, so the worker's own logic runs
 * under plain Node with nothing on disk. The SQL itself is covered by the
 * native tests (npm run test:unit:native).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { tmpdir } from 'node:os'

interface Run { runId: number; sessionId: string; configId: string | null; status: string }
interface Tr { id: number; runId: number; path: string; status: string; cursor: number }
interface Msg { runId: number; idx: number; ts: number; role: string; kind: string; content: string; toolName?: string; toolMeta?: string }

interface Step { state: string; removed: number }
interface Reclaim { state: string; bytesBefore: number; bytesAfter: number; needBytes: number }

const fake = vi.hoisted(() => ({
  runs: [] as Run[],
  trs: [] as Tr[],
  msgs: [] as Msg[],
  next: 1,
  /** The clean-up: the maxIds each cleanupStep was called with, and what it answers. */
  stepCalls: [] as number[],
  step: ((_maxIds: number) => ({ state: 'done', removed: 0 })) as (maxIds: number) => unknown,
  /** The hasRoom check each reclaimSpace was handed, and what it answers. */
  reclaimCalls: [] as Array<(needBytes: number) => boolean>,
  /** The conversation build (LOGS40): the maxRuns each buildStep was called with, the time each was given, and what it answers. */
  buildCalls: [] as number[],
  buildBudgets: [] as Array<number | undefined>,
  build: ((_maxRuns: number) => ({ state: 'done', runs: 0 })) as (maxRuns: number) => unknown,
  /** Whether the file says the build is done (what the groups answer reads). */
  built: true as boolean,
  reclaim: ((_hasRoom: (needBytes: number) => boolean) => ({ state: 'done', bytesBefore: 0, bytesAfter: 0, needBytes: 0 })) as (hasRoom: (needBytes: number) => boolean) => unknown,
  /** LOGS40 PR 4: Keep for. The (cutoff, max) each pruneOlderThan was called with and what it answers, the checkpoints, the export lists asked. */
  pruneCalls: [] as Array<{ cutoff: number; max: number }>,
  clock: 'agrees' as 'agrees' | null | { seen: number; heldAt: number | null; jumped: boolean },
  clockNotes: [] as number[],
  nextClock: null as any,
  prune: ((_cutoff: number, _max: number) => ({ deleted: 0, deletedMessages: 0, more: false })) as (cutoff: number, max: number) => unknown,
  checkpoints: 0,
  exportCutoffs: [] as Array<number | undefined>,
  storageNows: [] as number[],
}))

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
      return { conversationId: null }
    },
    nextIdx: (runId: number) => { const own = fake.msgs.filter((m) => m.runId === runId); return own.length ? Math.max(...own.map((m) => m.idx)) + 1 : 0 },
    lastMessageTs: () => null,
    cleanupStep: (maxIds: number) => { fake.stepCalls.push(maxIds); return fake.step(maxIds) },
    reclaimSpace: (hasRoom: (needBytes: number) => boolean) => { fake.reclaimCalls.push(hasRoom); return fake.reclaim(hasRoom) },
    // LOGS40: the conversation upkeep the worker asks of the file; nothing here answers a conversation.
    buildStep: (maxRuns: number, _deps: unknown, pace?: { budgetMs: number }) => { fake.buildCalls.push(maxRuns); fake.buildBudgets.push(pace?.budgetMs); return fake.build(maxRuns) },
    conversationsBuilt: () => fake.built,
    conversationGroups: () => [],
    closeEndedSpans: () => {},
    closeRunSpans: () => {},
    findTranscript: () => null,
    nameLiveConversation: () => false,
    // What the index's own meta row holds of the clock; 'agrees' is an index that was open a moment ago and is under no wait.
    indexClock: (now: number, ranMs?: number) => {
      fake.clockNotes.push(now)
      if (fake.clock === 'agrees') return { seen: now, heldAt: null, jumped: false }
      return (fake.clock = fake.nextClock(fake.clock, now, ranMs))
    },
    checkpoint: () => { fake.checkpoints++ },
    pruneOlderThan: (cutoff: number, max: number) => { fake.pruneCalls.push({ cutoff, max }); return fake.prune(cutoff, max) },
    exportList: (cutoff?: number) => { fake.exportCutoffs.push(cutoff); return [] },
    storage: (now: number) => { fake.storageNows.push(now); return { bytes: 4096, conversations: 3, ready: true, older: { 365: 0, 90: 1, 30: 2 } } },
    close: () => {},
  }),
}))

const { createTranscriptsWorker } = await import('../../../src/main/logging/transcripts-worker')
const { FakeTranscriptsWorkerTransport } = await import('../../../src/main/logging/log-worker-transport')
const { nextIndexClock } = await import('../../../src/shared/logs-retention')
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
function boot(opts: { dbPath?: string; statfsSync?: unknown } = {}) {
  const t = new FakeTranscriptsWorkerTransport()
  const out: Out[] = []
  t.onMessage((m) => out.push(m))
  const port = { ...memoryFs(files), ...(opts.statfsSync ? { statfsSync: opts.statfsSync } : {}) }
  const w = createTranscriptsWorker(t.asWorkerSide(), port as never)
  workers.push(w)
  const send = (m: In) => t.post(m)
  send({ type: 'open', dbPath: opts.dbPath ?? ':memory:' })
  return { w, out, send }
}
const logs = (out: Out[]): string[] => out.flatMap((m) => (m.type === 'log' ? [m.entry.message] : []))
const noted = (out: Out[]): string[] => logs(out).filter((m) => m.startsWith(NOTE))
const append = (path: string, ...lines: string[]): void => {
  files.set(path, Buffer.concat([files.get(path) ?? Buffer.alloc(0), Buffer.from(lines.join('\n') + '\n')]))
}

beforeEach(() => {
  fake.runs = []; fake.trs = []; fake.msgs = []; fake.next = 1
  fake.stepCalls = []; fake.reclaimCalls = []; fake.buildCalls = []; fake.buildBudgets = []
  fake.clock = 'agrees'; fake.clockNotes = []; fake.nextClock = nextIndexClock
  fake.pruneCalls = []; fake.checkpoints = 0; fake.exportCutoffs = []; fake.storageNows = []
  fake.prune = () => ({ deleted: 0, deletedMessages: 0, more: false })
  fake.build = () => ({ state: 'done', runs: 0 })
  fake.built = true
  fake.step = () => ({ state: 'done', removed: 0 })
  fake.reclaim = () => ({ state: 'done', bytesBefore: 0, bytesAfter: 0, needBytes: 0 })
  files = new Map()
})
afterEach(() => {
  for (const w of workers.splice(0)) w.stop()
  vi.useRealTimers()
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

describe('the one-time clean-up, paced by the worker (LOG1)', () => {
  const DB = '/data/transcripts.db'
  const MiB = 1024 * 1024
  const step = (state: string, removed = 0): Step => ({ state, removed })
  const healthBeats = (out: Out[]) => out.filter((m): m is Extract<Out, { type: 'health' }> => m.type === 'health')

  it('the first step is 10 s after ready, not at open, and asks for 2048 ids', () => {
    vi.useFakeTimers()
    fake.step = () => step('pending', 1)
    const { out } = boot({ dbPath: DB })
    expect(out.some((m) => m.type === 'ready')).toBe(true)
    expect(fake.stepCalls).toEqual([])
    vi.advanceTimersByTime(9_999)
    expect(fake.stepCalls).toEqual([])
    vi.advanceTimersByTime(1)
    expect(fake.stepCalls).toEqual([2048])
  })

  it('while pending, the next step comes 10 ms after the last, never sooner', () => {
    vi.useFakeTimers()
    fake.step = () => step('pending', 1)
    boot({ dbPath: DB })
    vi.advanceTimersByTime(10_000)
    expect(fake.stepCalls).toHaveLength(1)
    vi.advanceTimersByTime(9)
    expect(fake.stepCalls).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(fake.stepCalls).toHaveLength(2)
    vi.advanceTimersByTime(9)
    expect(fake.stepCalls).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(fake.stepCalls).toHaveLength(3)
  })

  it('a file whose clean-up is already done: one answer, then nothing is armed, nothing logged or compacted', () => {
    vi.useFakeTimers()
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(60_000)
    expect(fake.stepCalls).toHaveLength(1)
    expect(fake.reclaimCalls).toHaveLength(0)
    expect(logs(out).filter((m) => m.startsWith('[cleanup]'))).toEqual([])
  })

  it('at the vacuum state it asks to compact; done is logged once with the total and both sizes, and one health beat follows it', () => {
    vi.useFakeTimers()
    files.set(DB, Buffer.alloc(5 * MiB))
    const answers = [step('pending', 3), step('pending', 4), step('vacuum', 5)]
    fake.step = () => answers.shift() ?? step('done')
    fake.reclaim = () => {
      files.set(DB, Buffer.alloc(Math.round(2.5 * MiB)))
      return { state: 'done', bytesBefore: 5 * MiB, bytesAfter: Math.round(2.5 * MiB), needBytes: 0 }
    }
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10_000)
    expect(fake.reclaimCalls).toHaveLength(0)
    const beatsBefore = healthBeats(out).length
    vi.advanceTimersByTime(20)
    expect(fake.reclaimCalls).toHaveLength(1)
    expect(logs(out).filter((m) => m.startsWith('[cleanup]'))).toEqual([
      '[cleanup] removed 12 records the app does not read; transcripts.db 5.0 MiB -> 2.5 MiB',
    ])
    // The beat that reports the smaller file is posted at once, not at the next interval.
    const beats = healthBeats(out)
    expect(beats.length).toBe(beatsBefore + 1)
    expect(beats[beats.length - 1].dbBytes).toBe(Math.round(2.5 * MiB))
    // Nothing is armed after it.
    vi.advanceTimersByTime(60_000)
    expect(fake.stepCalls).toHaveLength(3)
    expect(fake.reclaimCalls).toHaveLength(1)
  })

  it('a new file (nothing removed, no room asked for) writes no line, and still posts its one health beat', () => {
    vi.useFakeTimers()
    files.set(DB, Buffer.alloc(MiB / 4))
    const answers = [step('pending', 0), step('vacuum', 0)]
    fake.step = () => answers.shift() ?? step('done')
    fake.reclaim = () => ({ state: 'done', bytesBefore: MiB / 4, bytesAfter: MiB / 4, needBytes: 0 })
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10_000)
    expect(fake.reclaimCalls).toHaveLength(0)
    const beatsBefore = healthBeats(out).length
    vi.advanceTimersByTime(10)
    expect(fake.reclaimCalls).toHaveLength(1)
    expect(logs(out).filter((m) => m.startsWith('[cleanup]'))).toEqual([])
    expect(healthBeats(out)).toHaveLength(beatsBefore + 1)
  })

  it('a compaction that ran says so even when no row was removed (control: the line is not only for deletes)', () => {
    vi.useFakeTimers()
    files.set(DB, Buffer.alloc(3 * MiB))
    fake.step = () => step('vacuum', 0)
    fake.reclaim = () => ({ state: 'done', bytesBefore: 3 * MiB, bytesAfter: 2 * MiB, needBytes: 700 * MiB })
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10_000)
    expect(logs(out).filter((m) => m.startsWith('[cleanup]'))).toEqual([
      '[cleanup] removed 0 records the app does not read; transcripts.db 3.0 MiB -> 2.0 MiB',
    ])
  })

  it('with no room to compact it says so once and arms nothing; the next worker life asks again', () => {
    vi.useFakeTimers()
    fake.step = () => step('vacuum', 2)
    fake.reclaim = () => ({ state: 'no-room', bytesBefore: 0, bytesAfter: 0, needBytes: 700 * MiB })
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10 * 60_000)
    const said = logs(out).filter((m) => m.startsWith('[cleanup]'))
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/not enough free space.*700(\.0)? MiB/)
    expect(fake.stepCalls).toHaveLength(1)
    expect(fake.reclaimCalls).toHaveLength(1)
  })

  it('a step that throws is logged once and ends the clean-up for this worker life', () => {
    vi.useFakeTimers()
    fake.step = () => { throw new Error('disk I/O error') }
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10 * 60_000)
    expect(fake.stepCalls).toHaveLength(1)
    const said = logs(out).filter((m) => m.startsWith('[cleanup]'))
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('disk I/O error')
  })

  it('a reclaimSpace that throws ends it too, after one log line', () => {
    vi.useFakeTimers()
    fake.step = () => step('vacuum', 0)
    fake.reclaim = () => { throw new Error('database or disk is full') }
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(10 * 60_000)
    expect(fake.stepCalls).toHaveLength(1)
    expect(fake.reclaimCalls).toHaveLength(1)
    expect(logs(out).filter((m) => m.startsWith('[cleanup]'))).toHaveLength(1)
  })

  it('stop() clears the pending timer, the first one and the paced next one', () => {
    vi.useFakeTimers()
    fake.step = () => step('pending', 1)
    const first = boot({ dbPath: DB })
    first.w.stop()
    vi.advanceTimersByTime(60_000)
    expect(fake.stepCalls).toEqual([])
    const second = boot({ dbPath: DB })
    vi.advanceTimersByTime(10_000)
    expect(fake.stepCalls).toHaveLength(1)
    second.w.stop()
    vi.advanceTimersByTime(60_000)
    expect(fake.stepCalls).toHaveLength(1)
  })

  it('cleanupStepNow runs one step at once and puts the start timer out, so there is one chain, not two', () => {
    vi.useFakeTimers()
    fake.step = () => step('pending', 1)
    const { w } = boot({ dbPath: DB }) as unknown as { w: { cleanupStepNow(): void } }
    w.cleanupStepNow()
    expect(fake.stepCalls).toHaveLength(1)
    vi.advanceTimersByTime(100)
    expect(fake.stepCalls).toHaveLength(11)
    vi.advanceTimersByTime(9_900) // to 10 s: the start timer would have fired here
    expect(fake.stepCalls).toHaveLength(1001)
  })

  describe('whether there is room: the folder of the database and the temp folder, both', () => {
    const asked = (): boolean => {
      const hasRoom = fake.reclaimCalls[0]
      return hasRoom(100 * MiB)
    }
    const fsOf = (free: Record<string, number | 'throw'>) => {
      const calls: string[] = []
      const statfsSync = (p: string) => {
        calls.push(p)
        const v = free[p]
        if (v === 'throw') throw new Error('EPERM')
        return { bavail: Math.floor((v ?? 0) / 4096), bsize: 4096 }
      }
      return { statfsSync, calls }
    }
    const run = (free: (tmp: string) => Record<string, number | 'throw'>, withFs = true): { answer: boolean; calls: string[] } => {
      for (const w of workers.splice(0)) w.stop()
      fake.reclaimCalls = []
      vi.useFakeTimers()
      fake.step = () => step('vacuum', 0)
      fake.reclaim = () => ({ state: 'no-room', bytesBefore: 0, bytesAfter: 0, needBytes: 0 })
      const tmp = tmpdir()
      const fsp = fsOf(free(tmp))
      boot({ dbPath: DB, statfsSync: withFs ? fsp.statfsSync : undefined })
      vi.advanceTimersByTime(10_000)
      return { answer: asked(), calls: fsp.calls }
    }

    it('room on both drives answers yes, and it is the database folder and the temp folder that were asked', () => {
      const r = run((tmp) => ({ '/data': 500 * MiB, [tmp]: 500 * MiB }))
      expect(r.answer).toBe(true)
      expect(r.calls.sort()).toEqual(['/data', tmpdir()].sort())
    })

    it('no room on the database drive answers no', () => {
      expect(run((tmp) => ({ '/data': 10 * MiB, [tmp]: 500 * MiB })).answer).toBe(false)
    })

    it('no room on the temp drive answers no', () => {
      expect(run((tmp) => ({ '/data': 500 * MiB, [tmp]: 10 * MiB })).answer).toBe(false)
    })

    it('a statfs that throws answers no, and so does a port with none', () => {
      expect(run((tmp) => ({ '/data': 'throw', [tmp]: 500 * MiB })).answer).toBe(false)
      expect(run((tmp) => ({ '/data': 500 * MiB, [tmp]: 500 * MiB }), false).answer).toBe(false)
    })
  })
})

// LOGS40 PR 1: the one-time build of the conversations is paced by the worker: it starts at once after
// ready (the page waits on it), a step of a few runs at a time, a pause between, nothing armed once it is
// done. LOG1's clean-up is armed only when the build has ended, so a clean-up step or a VACUUM never
// runs beside the build or before it.
describe('the one-time conversation build, paced by the worker (LOGS40)', () => {
  const DB = '/data/transcripts.db'
  const built = (out: Out[]) => out.filter((m) => m.type === 'new-messages' && (m as { built?: boolean }).built === true)
  const said = (out: Out[]) => logs(out).filter((m) => m.startsWith('[conversations]'))
  const ask = (send: (m: In) => void, out: Out[], id: number, kind: string, args: Record<string, unknown>): Record<string, unknown> => {
    send({ type: 'query', id, kind, args })
    return (out.find((m) => m.type === 'query-result' && m.id === id) as { rows: Array<Record<string, unknown>> }).rows[0]
  }

  it('the first step is at ready, not seconds after it, and is sized by time: up to 64 runs in 40 ms', () => {
    vi.useFakeTimers()
    fake.build = () => ({ state: 'pending', runs: 4 })
    const { out } = boot({ dbPath: DB })
    expect(out.some((m) => m.type === 'ready')).toBe(true)
    expect(fake.buildCalls).toEqual([])
    vi.advanceTimersByTime(0)
    expect(fake.buildCalls).toEqual([64])
    expect(fake.buildBudgets).toEqual([40])
  })

  // On Windows a timer of 0 ms is 15.6 ms (200 chained setTimeout(0) took 3 s), so the pause between
  // two steps is a setImmediate: the loop's next poll answers a posted query, and the build does not idle.
  it('while it is not done the next step follows at once, as an immediate and not a timer; never in the same turn', () => {
    vi.useFakeTimers()
    fake.build = () => ({ state: 'pending', runs: 4 })
    boot({ dbPath: DB })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const immediates = vi.spyOn(globalThis, 'setImmediate')
    vi.advanceTimersByTime(0)
    expect(fake.buildCalls).toHaveLength(1) // one step a turn: the next waits for the loop to come round
    vi.advanceTimersByTime(0)
    expect(fake.buildCalls).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(fake.buildCalls).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(fake.buildCalls).toHaveLength(3)
    expect(immediates.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(timers.mock.calls.filter(([, ms]) => (ms ?? 0) < 1_000)).toEqual([]) // no pause of milliseconds on a timer
    timers.mockRestore(); immediates.mockRestore()
  })

  it('the step that ends it says so once and tells the page once; nothing is armed after it', () => {
    vi.useFakeTimers()
    const answers: unknown[] = [
      { state: 'pending', runs: 4 },
      { state: 'index', runs: 1 },
      { state: 'done', runs: 0, totals: { conversations: 7, runs: 9, defaulted: 1, failed: 0 } },
    ]
    fake.build = () => answers.shift() ?? { state: 'done', runs: 0 }
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(30)
    expect(fake.buildCalls).toEqual([64, 64, 64])
    expect(said(out)).toEqual(['[conversations] built 7 conversations from 9 runs; 1 parts paired by default'])
    expect(built(out)).toHaveLength(1)
    vi.advanceTimersByTime(60_000)
    expect(fake.buildCalls).toHaveLength(3)
    expect(built(out)).toHaveLength(1)
  })

  it('a run the build left out is named in the log, once, with the reason', () => {
    vi.useFakeTimers()
    const answers: unknown[] = [
      { state: 'pending', runs: 4, failedRuns: [{ runId: 12, message: 'classifier broke' }] },
      { state: 'done', runs: 0, totals: { conversations: 7, runs: 9, defaulted: 0, failed: 1 } },
    ]
    fake.build = () => answers.shift() ?? { state: 'done', runs: 0 }
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(30)
    expect(said(out)).toEqual([
      '[conversations] run 12 left out: classifier broke',
      '[conversations] built 7 conversations from 9 runs; 0 parts paired by default; 1 runs left out',
    ])
  })

  it('a file that was built before answers once, says nothing and tells nobody', () => {
    vi.useFakeTimers()
    const { out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(60_000)
    expect(fake.buildCalls).toHaveLength(1)
    expect(said(out)).toEqual([])
    expect(built(out)).toEqual([])
  })

  it('once it is done a step asked for by hand asks the file nothing more', () => {
    vi.useFakeTimers()
    fake.build = () => ({ state: 'done', runs: 0, totals: { conversations: 1, runs: 1, defaulted: 0, failed: 0 } })
    const { w, out } = boot({ dbPath: DB })
    vi.advanceTimersByTime(1_000)
    expect(fake.buildCalls).toHaveLength(1)
    w.buildStepNow()
    w.buildStepNow()
    expect(fake.buildCalls).toHaveLength(1)
    expect(said(out)).toHaveLength(1)
    expect(built(out)).toHaveLength(1)
  })

  it('stop() clears the timer: no step comes after it', () => {
    vi.useFakeTimers()
    fake.build = () => ({ state: 'pending', runs: 4 })
    const { w } = boot({ dbPath: DB })
    vi.advanceTimersByTime(0)
    expect(fake.buildCalls).toHaveLength(1)
    w.stop()
    vi.advanceTimersByTime(60_000)
    expect(fake.buildCalls).toHaveLength(1)
  })

  describe('the order of the build and the clean-up', () => {
    /** One log of everything the file is asked, in order, with the fake time of each. */
    const trail: string[] = []
    beforeEach(() => { trail.length = 0 })
    const record = (): void => {
      fake.build = () => { trail.push('build'); return trail.filter((x) => x === 'build').length < 4 ? { state: 'pending', runs: 4 } : { state: 'done', runs: 0, totals: { conversations: 1, runs: 1, defaulted: 0, failed: 0 } } }
      fake.step = () => { trail.push('cleanup'); return { state: 'vacuum', removed: 5 } }
      fake.reclaim = () => { trail.push('vacuum'); return { state: 'done', bytesBefore: 10, bytesAfter: 5, needBytes: 5 } }
    }

    it('no clean-up step and no VACUUM runs before the build has ended, and the clean-up starts 10 s after it', () => {
      vi.useFakeTimers()
      record()
      boot({ dbPath: DB })
      vi.advanceTimersByTime(3) // the four steps, a turn of the loop apart (1 ms on the fake clock): the build ends at 3 ms
      expect(trail).toEqual(['build', 'build', 'build', 'build'])
      vi.advanceTimersByTime(9_999)
      expect(trail).toEqual(['build', 'build', 'build', 'build'])
      vi.advanceTimersByTime(1)
      expect(trail).toEqual(['build', 'build', 'build', 'build', 'cleanup', 'vacuum'])
    })

    it('a build that is still going when the old clean-up time has passed holds the clean-up back', () => {
      vi.useFakeTimers()
      fake.build = () => { trail.push('build'); return { state: 'pending', runs: 4 } }
      fake.step = () => { trail.push('cleanup'); return { state: 'done', removed: 0 } }
      boot({ dbPath: DB })
      vi.advanceTimersByTime(60_000)
      expect(trail.includes('cleanup')).toBe(false)
      expect(trail.length).toBeGreaterThan(100)
    })

    it('a build that stopped on an error also lets the clean-up start, 10 s later', () => {
      vi.useFakeTimers()
      fake.build = () => { trail.push('build'); throw new Error('disk I/O error') }
      fake.step = () => { trail.push('cleanup'); return { state: 'done', removed: 0 } }
      boot({ dbPath: DB })
      vi.advanceTimersByTime(9_999)
      expect(trail).toEqual(['build'])
      vi.advanceTimersByTime(1)
      expect(trail).toEqual(['build', 'cleanup'])
    })
  })

  describe('a build that stopped on an error', () => {
    const boom = (): void => { fake.build = () => { throw new Error('disk I/O error') } }

    it('is logged once, tells the page so it lists again, and the groups say failed (not an empty list)', () => {
      vi.useFakeTimers()
      boom()
      fake.built = false
      const { out, send } = boot({ dbPath: DB })
      vi.advanceTimersByTime(10 * 60_000)
      expect(fake.buildCalls).toHaveLength(1)
      expect(said(out)).toHaveLength(1)
      expect(said(out)[0]).toContain('disk I/O error')
      expect(built(out)).toHaveLength(1)
      expect(ask(send, out, 1, 'conversation-groups', { by: 'recent' })).toEqual({ building: true, failed: true, groups: [] })
    })

    it('a step asked for by hand after it asks the file nothing more', () => {
      vi.useFakeTimers()
      boom()
      const { w } = boot({ dbPath: DB })
      vi.advanceTimersByTime(1_000)
      w.buildStepNow()
      expect(fake.buildCalls).toHaveLength(1)
    })

    it('Retry arms the build again from where it stopped, and the groups stop saying failed once it is built', () => {
      vi.useFakeTimers()
      boom()
      fake.built = false
      const { out, send } = boot({ dbPath: DB })
      vi.advanceTimersByTime(1_000)
      expect(fake.buildCalls).toHaveLength(1)
      // the file recovers
      fake.build = () => { fake.built = true; return { state: 'done', runs: 0, totals: { conversations: 2, runs: 2, defaulted: 0, failed: 0 } } }
      // a plain read of the list does not retry (the built notice would loop)
      expect(ask(send, out, 1, 'conversation-groups', { by: 'recent' })).toMatchObject({ building: true, failed: true })
      vi.advanceTimersByTime(1_000)
      expect(fake.buildCalls).toHaveLength(1)
      // the Retry does
      ask(send, out, 2, 'conversation-groups', { by: 'recent', retry: true })
      vi.advanceTimersByTime(0)
      expect(fake.buildCalls).toHaveLength(2)
      expect(ask(send, out, 3, 'conversation-groups', { by: 'recent' })).toEqual({ building: false, groups: [] })
      expect(built(out)).toHaveLength(2)
    })

    it('a Retry on a build that did not fail changes nothing', () => {
      vi.useFakeTimers()
      fake.build = () => ({ state: 'pending', runs: 4 })
      fake.built = false
      const { out, send } = boot({ dbPath: DB })
      vi.advanceTimersByTime(0)
      ask(send, out, 1, 'conversation-groups', { by: 'recent', retry: true })
      vi.advanceTimersByTime(0)
      expect(fake.buildCalls).toHaveLength(1)
    })
  })
})

// ---------------------------------------------------------------------------
// LOGS40 PR 4: Settings, Logs group. Keep for is applied by the worker in steps, at the start and when the setting
// changes, never on a timer; Size and Reclaim space are read and run by the worker too (the SQL itself is in the native
// tests: transcripts-db.native.test.ts, transcripts-cleanup.native.test.ts, transcripts-worker.native.test.ts).
// ---------------------------------------------------------------------------
describe('Keep for: the worker prunes in steps and never on a timer (LOGS40 PR 4)', () => {
  const DB = '/data/transcripts.db'
  const DAY = 86_400_000
  const NOW = Date.UTC(2026, 11, 18, 12, 0, 0)
  const MiB = 1024 * 1024
  const builtNotices = (out: Out[]) => out.filter((m) => m.type === 'new-messages' && (m as { built?: true }).built === true)
  const retentionLogs = (out: Out[]) => logs(out).filter((m) => m.startsWith('[retention]'))
  const ask = (send: (m: In) => void, out: Out[], id: number, kind: string, args: Record<string, unknown>): { rows?: unknown[]; error?: string } => {
    send({ type: 'query', id, kind, args })
    const ok = out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] } | undefined
    if (ok) return { rows: ok.rows }
    const bad = out.find((m) => m.type === 'error' && m.id === id) as { message: string } | undefined
    return { error: bad?.message }
  }
  /** A worker whose conversation build is over (the prune waits for it), with the clock at NOW. The fake clock moves with
   *  the timers: a cutoff is read from it where the worker reads it (the moment of the word), as `cutoffAt`. */
  function bootBuilt() {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const b = boot({ dbPath: DB })
    vi.advanceTimersByTime(1)
    return b
  }
  const cutoffAt = (days: number): number => Date.now() - days * DAY

  it('with no word nothing is pruned, however long the worker runs (never on a timer)', () => {
    bootBuilt()
    vi.advanceTimersByTime(48 * 3_600_000)
    expect(fake.pruneCalls).toEqual([])
  })

  it('a word of 90 days: the first step is the next turn, with the cutoff of now minus 90 days and a few conversations', () => {
    const { send } = bootBuilt()
    const expected = cutoffAt(90)
    send({ type: 'retention', days: 90 })
    expect(fake.pruneCalls).toEqual([])
    vi.advanceTimersByTime(0)
    expect(fake.pruneCalls).toHaveLength(1)
    expect(fake.pruneCalls[0].cutoff).toBe(expected)
    expect(fake.pruneCalls[0].max).toBeGreaterThan(0)
    expect(fake.pruneCalls[0].max).toBeLessThanOrEqual(16)
  })

  it('it goes a step a turn, with the cutoff of the start; the file is checkpointed once, at the end, with one notice, one line and one health beat', () => {
    const { send, out } = bootBuilt()
    const answers = [{ deleted: 2, deletedMessages: 40, more: true }, { deleted: 2, deletedMessages: 10, more: true }, { deleted: 1, deletedMessages: 5, more: false }]
    fake.prune = () => answers.shift() ?? { deleted: 0, deletedMessages: 0, more: false }
    const beatsBefore = out.filter((m) => m.type === 'health').length
    const expected = cutoffAt(90)
    send({ type: 'retention', days: 90 })
    vi.advanceTimersByTime(0)
    expect(fake.pruneCalls).toHaveLength(1)
    expect(fake.checkpoints).toBe(0)
    vi.setSystemTime(Date.now() + 3_600_000)
    vi.advanceTimersByTime(1)
    expect(fake.pruneCalls).toHaveLength(2)
    expect(fake.checkpoints).toBe(0)
    expect(builtNotices(out)).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(fake.pruneCalls).toHaveLength(3)
    expect(new Set(fake.pruneCalls.map((c) => c.cutoff))).toEqual(new Set([expected]))
    expect(fake.checkpoints).toBe(1)
    expect(builtNotices(out)).toHaveLength(1)
    expect(retentionLogs(out)).toEqual(['[retention] removed 5 conversations older than 90 days'])
    expect(out.filter((m) => m.type === 'health').length).toBe(beatsBefore + 1)
    // and then nothing, however long: never on a timer
    vi.advanceTimersByTime(48 * 3_600_000)
    expect(fake.pruneCalls).toHaveLength(3)
    expect(fake.checkpoints).toBe(1)
  })

  it('nothing older: no checkpoint, no notice, no line', () => {
    const { send, out } = bootBuilt()
    send({ type: 'retention', days: 30 })
    vi.advanceTimersByTime(0)
    expect(fake.pruneCalls).toHaveLength(1)
    expect(fake.checkpoints).toBe(0)
    expect(builtNotices(out)).toHaveLength(0)
    expect(retentionLogs(out)).toEqual([])
  })

  it('Forever (null) stops a chain that is going, and starts none', () => {
    const { send } = bootBuilt()
    fake.prune = () => ({ deleted: 1, deletedMessages: 1, more: true })
    send({ type: 'retention', days: 30 })
    vi.advanceTimersByTime(0)
    expect(fake.pruneCalls).toHaveLength(1)
    send({ type: 'retention', days: null })
    vi.advanceTimersByTime(60_000)
    expect(fake.pruneCalls).toHaveLength(1)
    send({ type: 'retention', days: null })
    vi.advanceTimersByTime(60_000)
    expect(fake.pruneCalls).toHaveLength(1)
  })

  it('a shorter word while a chain is going starts it again from the new cutoff, and the old one is not called again', () => {
    const { send } = bootBuilt()
    fake.prune = () => ({ deleted: 1, deletedMessages: 1, more: true })
    const first = cutoffAt(365)
    send({ type: 'retention', days: 365 })
    vi.advanceTimersByTime(0)
    const second = cutoffAt(30)
    send({ type: 'retention', days: 30 })
    vi.advanceTimersByTime(0)
    vi.advanceTimersByTime(1)
    const cutoffs = fake.pruneCalls.map((c) => c.cutoff)
    expect(cutoffs[0]).toBe(first)
    expect(cutoffs.slice(1).every((c) => c === second)).toBe(true)
    expect(cutoffs.length).toBeGreaterThanOrEqual(3)
  })

  describe('a clock that has just jumped deletes nothing', () => {
    const HOUR = 3_600_000
    const HELD = /^\[retention\] nothing removed: /
    /** One life of the worker at `now`: its start with the saved age as main sends it at ready, what it deleted and said, and what it is asked after. */
    function life(now: number, o: { runs?: number; then?: (send: (m: In) => void) => void } = {}) {
      vi.useFakeTimers()
      vi.setSystemTime(now)
      fake.pruneCalls = []
      const { send, out, w } = boot({ dbPath: DB })
      vi.advanceTimersByTime(1)
      send({ type: 'retention', days: 30 })
      vi.advanceTimersByTime(1)
      const atStart = fake.pruneCalls.length
      o.then?.(send)
      vi.advanceTimersByTime(1)
      const asked = fake.pruneCalls.length - atStart
      if (o.runs) vi.advanceTimersByTime(o.runs)
      const said = retentionLogs(out).filter((m) => HELD.test(m)).length
      w.stop()
      vi.useRealTimers()
      return { start: atStart, asked, said }
    }
    const choose = (send: (m: In) => void) => send({ type: 'retention', days: 90, chosen: true } as In)
    /** An index that was open at NOW and is under no wait. */
    const settled = () => { fake.clock = { seen: NOW, heldAt: null, jumped: false } }

    it('the first start, with no time kept, keeps it and deletes nothing; a start a day later does', () => {
      fake.clock = null
      expect(life(NOW)).toMatchObject({ start: 0, said: 1 })
      expect((fake.clock as any).seen).toBeGreaterThanOrEqual(NOW)
      expect(life(NOW + 2 * HOUR), 'the same day').toMatchObject({ start: 0, said: 1 })
      expect(life(NOW + DAY + HOUR)).toMatchObject({ start: 1, said: 0 })
    })

    it('a clock that agrees deletes at each start, up to 7 days after the last time the index was open', () => {
      settled()
      for (const at of [HOUR, DAY, 8 * DAY, 8 * DAY + HOUR]) expect(life(NOW + at), String(at)).toMatchObject({ start: 1, said: 0 })
    })

    it('a jump forward: nothing is deleted then, nor by the next starts of that day', () => {
      settled()
      expect(life(NOW + 400 * DAY)).toMatchObject({ start: 0, said: 1 })
      expect(life(NOW + 400 * DAY + HOUR)).toMatchObject({ start: 0, said: 1 })
    })

    it('a wrong clock put right: the way back is a jump too, and the right clock deletes a day after', () => {
      settled()
      expect(life(NOW + 400 * DAY).start).toBe(0)
      expect(life(NOW + 5 * 60_000), 'put right minutes later').toMatchObject({ start: 0, said: 1 })
      expect(life(NOW + 3 * HOUR).start).toBe(0)
      expect(life(NOW + DAY + HOUR)).toMatchObject({ start: 1, said: 0 })
      expect(fake.pruneCalls[0].cutoff).toBeGreaterThanOrEqual(NOW + DAY + HOUR - 30 * DAY)
      expect(fake.pruneCalls[0].cutoff).toBeLessThan(NOW + DAY + HOUR - 30 * DAY + 1_000)
    })

    it('a jump backward deletes nothing, and a start a day later does', () => {
      settled()
      expect(life(NOW - HOUR)).toMatchObject({ start: 0, said: 1 })
      expect(life(NOW + DAY)).toMatchObject({ start: 1 })
    })

    it('a month away costs one day: the first start back deletes nothing, the next day\'s does', () => {
      settled()
      expect(life(NOW + 30 * DAY)).toMatchObject({ start: 0, said: 1 })
      expect(life(NOW + 31 * DAY)).toMatchObject({ start: 1, said: 0 })
    })

    it('starts 8, 14 or 30 days apart: every second one deletes, and so does a choice made at it', () => {
      for (const days of [8, 14, 30]) {
        settled()
        for (let n = 1; n <= 6; n++) {
          const deletes = n % 2 === 0 ? 1 : 0
          expect(life(NOW + n * days * DAY, { then: choose }), `${days} days apart, start ${n}`).toMatchObject({ start: deletes, asked: deletes })
        }
      }
    })

    it('the same with the app left open for two days each time', () => {
      settled()
      for (let n = 1; n <= 6; n++) expect(life(NOW + n * 14 * DAY, { runs: 2 * DAY }).start, `start ${n}`).toBe(n % 2 === 0 ? 1 : 0)
    })

    it('a choice made a day after the jump, in an app that stayed open, deletes', () => {
      settled()
      let asked = 0
      life(NOW + 14 * DAY, { runs: 0, then: (send) => {
        vi.advanceTimersByTime(DAY)
        fake.pruneCalls = []
        choose(send)
        vi.advanceTimersByTime(1)
        asked = fake.pruneCalls.length
      } })
      expect(asked).toBe(1)
    })

    it('a clock a few minutes behind the last start is no jump: the start deletes, and so does a choice', () => {
      settled()
      expect(life(NOW - 9 * 60_000, { then: choose })).toMatchObject({ start: 1, asked: 1, said: 0 })
    })

    it('a choice just confirmed deletes at once, also on the first day, but waits as a start does after a jump', () => {
      settled()
      expect(life(NOW + HOUR, { then: choose })).toMatchObject({ start: 1, asked: 1, said: 0 })
      fake.clock = null
      expect(life(NOW, { then: choose }), 'no jump: there was nothing to compare with').toMatchObject({ start: 0, asked: 1 })
      settled()
      expect(life(NOW + 30 * DAY, { then: choose }), 'the clock has just jumped').toMatchObject({ start: 0, asked: 0, said: 2 })
      expect(life(NOW + 31 * DAY, { then: choose })).toMatchObject({ start: 1, asked: 1 })
    })

    it('an app left open for weeks was not away: its worker vouches for that time, and the next start deletes', () => {
      settled()
      expect(life(NOW + HOUR, { runs: 20 * DAY }).start).toBe(1)
      expect((fake.clock as any)).toMatchObject({ heldAt: null, jumped: false })
      expect(life(NOW + 20 * DAY + 3 * HOUR)).toMatchObject({ start: 1, said: 0 })
    })

    it('with no age saved the time is kept all the same, and nothing is said', () => {
      fake.clock = null
      vi.useFakeTimers(); vi.setSystemTime(NOW)
      const { out } = boot({ dbPath: DB })
      vi.advanceTimersByTime(1)
      expect((fake.clock as any)?.seen).toBe(NOW)
      expect(retentionLogs(out)).toEqual([])
    })

    it('a time that cannot be kept deletes nothing', () => {
      const { send, out } = bootBuilt()
      fake.nextClock = () => { throw new Error('disk I/O error') }
      fake.clock = null
      send({ type: 'retention', days: 30 })
      vi.advanceTimersByTime(1)
      expect(fake.pruneCalls).toEqual([])
      expect(retentionLogs(out)).toEqual(['[retention] stopped: disk I/O error'])
    })
  })

  it('a word that is none of 1 year, 90 or 30 days prunes nothing', () => {
    const { send } = bootBuilt()
    for (const days of [0, 1, 45, -30, 1e9, Number.NaN, '30', {}]) send({ type: 'retention', days } as unknown as In)
    vi.advanceTimersByTime(60_000)
    expect(fake.pruneCalls).toEqual([])
  })

  it('a word that comes before the conversation build has ended waits for it, and then starts', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    let ended = false
    fake.build = () => (ended ? { state: 'done', runs: 0 } : { state: 'pending', runs: 1 })
    fake.built = false
    const { send } = boot({ dbPath: DB })
    vi.advanceTimersByTime(1)
    send({ type: 'retention', days: 90 })
    vi.advanceTimersByTime(20)
    expect(fake.pruneCalls).toEqual([])
    ended = true
    vi.advanceTimersByTime(5)
    expect(fake.pruneCalls.length).toBeGreaterThanOrEqual(1)
    // the cutoff is read when the chain starts, a few fake milliseconds after the word
    expect(fake.pruneCalls[0].cutoff).toBeGreaterThanOrEqual(NOW - 90 * DAY)
    expect(fake.pruneCalls[0].cutoff).toBeLessThan(NOW - 90 * DAY + 1_000)
  })

  it('a step that throws is logged once and ends the chain; the next word starts it again', () => {
    const { send, out } = bootBuilt()
    fake.prune = () => { throw new Error('disk I/O error') }
    send({ type: 'retention', days: 30 })
    vi.advanceTimersByTime(60_000)
    expect(fake.pruneCalls).toHaveLength(1)
    expect(retentionLogs(out)).toEqual(['[retention] stopped: disk I/O error'])
    fake.prune = () => ({ deleted: 0, deletedMessages: 0, more: false })
    send({ type: 'retention', days: 30 })
    vi.advanceTimersByTime(0)
    expect(fake.pruneCalls).toHaveLength(2)
  })

  it('storage: the file\'s size and the counts, read at the time of the question', () => {
    const { send, out } = bootBuilt()
    const at = Date.now()
    expect(ask(send, out, 1, 'storage', {}).rows).toEqual([{ bytes: 4096, conversations: 3, ready: true, older: { 365: 0, 90: 1, 30: 2 } }])
    expect(fake.storageNows).toEqual([at])
  })

  it('Export first: the list is the one the delete takes (the same cutoff); with no age it is the whole list; an age that is no choice is refused', () => {
    const { send, out } = bootBuilt()
    const expected = cutoffAt(90)
    ask(send, out, 1, 'export-list', { olderThanDays: 90 })
    ask(send, out, 2, 'export-list', {})
    expect(fake.exportCutoffs).toEqual([expected, undefined])
    expect(ask(send, out, 3, 'export-list', { olderThanDays: 45 }).error).toMatch(/olderThanDays/)
    expect(fake.exportCutoffs).toHaveLength(2)
  })

  it('Reclaim space: the sizes before and after, a health beat at once; with no room, the room it needs and nothing else', () => {
    const { send, out } = bootBuilt()
    fake.reclaim = () => ({ state: 'done', bytesBefore: 5 * MiB, bytesAfter: 3 * MiB, needBytes: 0 })
    const beats = out.filter((m) => m.type === 'health').length
    expect(ask(send, out, 1, 'reclaim', {}).rows).toEqual([{ before: 5 * MiB, after: 3 * MiB }])
    expect(out.filter((m) => m.type === 'health').length).toBe(beats + 1)
    fake.reclaim = () => ({ state: 'no-room', bytesBefore: 5 * MiB, bytesAfter: 5 * MiB, needBytes: 700 * MiB })
    const beatsAfter = out.filter((m) => m.type === 'health').length
    expect(ask(send, out, 2, 'reclaim', {}).rows).toEqual([{ noRoom: true, need: 700 * MiB }])
    expect(out.filter((m) => m.type === 'health').length).toBe(beatsAfter)
  })

  it('Reclaim space asks the drive: the database folder and the temp folder both need the room, and none known is no room', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    const free = (n: number) => () => ({ bavail: Math.floor(n / 4096), bsize: 4096 })
    fake.reclaim = (hasRoom) => (hasRoom(100 * MiB) ? { state: 'done', bytesBefore: 9, bytesAfter: 8, needBytes: 100 * MiB } : { state: 'no-room', bytesBefore: 9, bytesAfter: 9, needBytes: 100 * MiB })
    for (const [fsOpts, expected] of [
      [{ statfsSync: free(200 * MiB) }, { before: 9, after: 8 }],
      [{ statfsSync: free(50 * MiB) }, { noRoom: true, need: 100 * MiB }],
      [{}, { noRoom: true, need: 100 * MiB }],
    ] as const) {
      const b = boot({ dbPath: DB, ...fsOpts })
      vi.advanceTimersByTime(1)
      expect(ask(b.send, b.out, 1, 'reclaim', {}).rows).toEqual([expected])
      b.w.stop()
    }
  })
})
