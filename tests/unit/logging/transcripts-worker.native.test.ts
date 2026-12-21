/**
 * Native test for src/main/logging/transcripts-worker.ts — must run under
 * Electron-as-Node (npm run test:unit:native) because transcripts-db loads
 * better-sqlite3 (Electron ABI).
 *
 * Drives the worker through FakeTranscriptsWorkerTransport.asWorkerSide() and
 * the test handle's tickNow() — fully deterministic, no fake timers. Fresh tmp
 * dir per test (mkdtempSync) — NEVER touches real paths.
 */
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, statSync, existsSync, openSync, readSync, closeSync } from 'fs'
import { join } from 'path'
import { homedir, tmpdir } from 'os'
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTranscriptsWorker, classifyUserRow } from '../../../src/main/logging/transcripts-worker'
import type { TranscriptsWorker, TranscriptsWorkerFs } from '../../../src/main/logging/transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { FromTranscriptsWorker, ToTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** One Claude-transcript JSONL conversation line. */
function jl(role: 'user' | 'assistant', text: string, ts = '2026-06-06T10:00:00.000Z'): string {
  return JSON.stringify({ type: role, timestamp: ts, message: { role, content: text } }) + '\n'
}

interface Harness {
  fake: FakeTranscriptsWorkerTransport
  worker: TranscriptsWorker
  out: FromTranscriptsWorker[]
  send: (m: ToTranscriptsWorker) => void
  /** The new-messages posts that stored lines so far (a tail that starts says so with count 0: not these). */
  newMessages: () => Extract<FromTranscriptsWorker, { type: 'new-messages' }>[]
}

describe('transcripts-worker', () => {
  let dir: string
  let dbPath: string
  const liveWorkers: TranscriptsWorker[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'transcripts-worker-'))
    dbPath = join(dir, 'transcripts.db')
  })

  afterEach(() => {
    for (const w of liveWorkers.splice(0)) w.stop()
    rmSync(dir, { recursive: true, force: true })
  })

  function makeWorker(): Harness {
    const fake = new FakeTranscriptsWorkerTransport()
    const out: FromTranscriptsWorker[] = []
    fake.onMessage((m) => out.push(m))
    const worker = createTranscriptsWorker(fake.asWorkerSide())
    liveWorkers.push(worker)
    return {
      fake,
      worker,
      out,
      send: (m) => fake.post(m),
      newMessages: () =>
        out.filter((m): m is Extract<FromTranscriptsWorker, { type: 'new-messages' }> => m.type === 'new-messages' && m.count > 0),
    }
  }

  /** Boot a worker with an opened DB + one running session 's1' (configId cfg1). */
  function bootWithRun(h: Harness, sessionId = 's1'): void {
    h.send({ type: 'open', dbPath })
    expect(h.out.some((m) => m.type === 'ready')).toBe(true)
    h.send({
      type: 'run-start',
      meta: { sessionId, configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 },
    })
  }

  const inspect = <T>(fn: (raw: InstanceType<typeof Database>) => T): T => {
    const raw = new Database(dbPath)
    try {
      return fn(raw)
    } finally {
      raw.close()
    }
  }

  // -------------------------------------------------------------------------
  // open
  // -------------------------------------------------------------------------

  it('open posts ready', () => {
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    // The open is a job the process tells (WAIT42 PR 4): busy before it, ready in it, done after it.
    const types = h.out.map((m) => m.type)
    expect(h.out[0]).toEqual({ type: 'busy', job: 'open', limitMs: 120_000 })
    expect(h.out.slice(-2)).toEqual([{ type: 'ready' }, { type: 'done', job: 'open' }])
    expect(types.filter((t) => t === 'ready')).toHaveLength(1)
  })

  it('open closes dangling runs as crashed (endedAt = last message ts, else startedAt)', () => {
    // Pre-seed: a previous app session died with two runs still 'running'.
    const seed = openTranscriptsDb(dbPath)
    const withMsgs = seed.insertRun({ sessionId: 'dangling-a', configLabel: 'A', provider: 'claude', startedAt: 50 })
    seed.appendMessages(withMsgs, [{ idx: 0, ts: 70, role: 'user', kind: 'message', content: 'x' }])
    seed.insertRun({ sessionId: 'dangling-b', configLabel: 'B', provider: 'claude', startedAt: 60 })
    seed.close()

    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    expect(h.out.some((m) => m.type === 'ready')).toBe(true)

    const rows = inspect((raw) =>
      raw.prepare('SELECT sessionId, status, endedAt FROM runs ORDER BY runId').all(),
    ) as { sessionId: string; status: string; endedAt: number }[]
    expect(rows[0]).toMatchObject({ sessionId: 'dangling-a', status: 'crashed', endedAt: 70 })
    expect(rows[1]).toMatchObject({ sessionId: 'dangling-b', status: 'crashed', endedAt: 60 })
  })

  it('query before open posts a correlated error (never crashes)', () => {
    const h = makeWorker()
    h.send({ type: 'query', id: 9, kind: 'conversation-groups', args: { by: 'recent' } })
    const err = h.out.find((m) => m.type === 'error')
    expect(err).toMatchObject({ type: 'error', id: 9 })
    expect((err as { message: string }).message).toMatch(/before open/)
  })

  // -------------------------------------------------------------------------
  // ingest: bind -> tick -> rows + new-messages + cursor
  // -------------------------------------------------------------------------

  it('run-start + bind + tick ingests appended lines, posts new-messages, advances the cursor', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'hello') + jl('assistant', 'world'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })

    h.worker.tickNow()

    // new-messages carries the session + config attribution and the row count.
    expect(h.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 2 }])

    // Rows reached the DB in order (read through the conversation the build and the upkeep made of them).
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    h.send({ type: 'query', id: 90, kind: 'conversation-for-session', args: { sessionId: 's1' } })
    const conversationId = (h.out.find((m) => m.type === 'query-result' && m.id === 90) as { rows: Array<{ conversationId: number }> }).rows[0].conversationId
    h.send({
      type: 'query', id: 1, kind: 'read-messages',
      args: { conversationId, anchor: 'tail', dir: 'older', limit: 10 },
    })
    const res = h.out.find((m) => m.type === 'query-result' && m.id === 1) as { rows: { content: string }[] }
    expect(res.rows.map((r) => r.content)).toEqual(['hello', 'world'])

    // Cursor == full file byte length (everything consumed).
    const cur = inspect((raw) => raw.prepare('SELECT ingestCursor, status FROM transcripts').get()) as {
      ingestCursor: number
      status: string
    }
    expect(cur.ingestCursor).toBe(Buffer.byteLength(jl('user', 'hello') + jl('assistant', 'world')))
    expect(cur.status).toBe('tailing')
  })

  it('subsequent appends are picked up incrementally without duplicates', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'one'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    appendFileSync(tPath, jl('assistant', 'two'))
    h.worker.tickNow()
    h.worker.tickNow() // an extra tick with no new bytes must add nothing

    const idxRows = inspect((raw) => raw.prepare('SELECT idx, content FROM messages ORDER BY idx').all()) as {
      idx: number
      content: string
    }[]
    expect(idxRows).toEqual([
      { idx: 0, content: 'one' },
      { idx: 1, content: 'two' },
    ])
    expect(h.newMessages().map((m) => m.count)).toEqual([1, 1])
  })

  // -------------------------------------------------------------------------
  // partial trailing line
  // -------------------------------------------------------------------------

  it('a partial trailing line is not consumed until its newline arrives (exactly one message)', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    const full = jl('user', 'complete-me')
    const half = full.slice(0, 25) // no trailing newline
    writeFileSync(tPath, half)
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })

    h.worker.tickNow()
    expect(h.newMessages()).toHaveLength(0)
    let cur = inspect((raw) => raw.prepare('SELECT ingestCursor FROM transcripts').get()) as { ingestCursor: number }
    expect(cur.ingestCursor).toBe(0) // nothing consumed

    appendFileSync(tPath, full.slice(25))
    h.worker.tickNow()
    expect(h.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 1 }])
    cur = inspect((raw) => raw.prepare('SELECT ingestCursor FROM transcripts').get()) as { ingestCursor: number }
    expect(cur.ingestCursor).toBe(Buffer.byteLength(full))
  })

  // -------------------------------------------------------------------------
  // rotation
  // -------------------------------------------------------------------------

  it('a second bind for the same session (new path) gets ord 1 and appends a clear divider row', () => {
    const h = makeWorker()
    bootWithRun(h)
    const p1 = join(dir, 'a.jsonl')
    const p2 = join(dir, 'b.jsonl')
    writeFileSync(p1, jl('user', 'before-clear'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: p1, confidence: 'exact' })
    h.worker.tickNow()

    writeFileSync(p2, jl('user', 'after-clear'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: p2, confidence: 'exact' })
    h.worker.tickNow()

    const tRows = inspect((raw) => raw.prepare('SELECT path, ord, status FROM transcripts ORDER BY ord').all()) as {
      path: string
      ord: number
      status: string
    }[]
    expect(tRows.map((r) => r.ord)).toEqual([0, 1])
    // The rotated-away transcript is retired; the new one tails.
    expect(tRows[0].status).toBe('complete')
    expect(tRows[1].status).toBe('tailing')

    const msgs = inspect((raw) => raw.prepare('SELECT idx, kind, content FROM messages ORDER BY idx').all()) as {
      idx: number
      kind: string
      content: string
    }[]
    expect(msgs.map((m) => m.kind)).toEqual(['message', 'clear', 'message'])
    expect(msgs[2].content).toBe('after-clear')
  })

  // -------------------------------------------------------------------------
  // resume after worker death
  // -------------------------------------------------------------------------

  it('a fresh worker on the same db resumes tailing from the cursor with no duplicate idx', () => {
    const h1 = makeWorker()
    bootWithRun(h1)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'first') + jl('assistant', 'second'))
    h1.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h1.worker.tickNow()
    h1.worker.stop() // simulate worker death (no run-end, no shutdown handshake)

    // The app keeps writing while the worker is down.
    appendFileSync(tPath, jl('user', 'third'))

    const h2 = makeWorker()
    h2.send({ type: 'open', dbPath })
    expect(h2.out.some((m) => m.type === 'ready')).toBe(true)
    h2.worker.tickNow()

    const rows = inspect((raw) => raw.prepare('SELECT idx, content FROM messages ORDER BY idx').all()) as {
      idx: number
      content: string
    }[]
    expect(rows).toEqual([
      { idx: 0, content: 'first' },
      { idx: 1, content: 'second' },
      { idx: 2, content: 'third' },
    ])
    // Resumed tail attributes new-messages to the right session/config.
    expect(h2.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 1 }])
  })

  it('resume re-opens a dangling run to running (worker-only restart) and keeps ingesting into the same run', () => {
    // Worker 1: a live session 's1' with a tailing transcript + some messages.
    const h1 = makeWorker()
    bootWithRun(h1)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'alpha') + jl('assistant', 'beta'))
    h1.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h1.worker.tickNow()
    const runId = inspect((raw) => raw.prepare('SELECT runId FROM runs').get()) as { runId: number }
    h1.worker.stop() // worker-only death — Claude is still alive, no run-end

    // Worker 2 opens the same db: (a) closeDanglingRuns first marks the run crashed.
    // We can't observe the intermediate state directly, but the resume loop reopens
    // it — verify the END state is 'running' with endedAt NULL.
    const h2 = makeWorker()
    h2.send({ type: 'open', dbPath })
    expect(h2.out.some((m) => m.type === 'ready')).toBe(true)

    let run = inspect((raw) => raw.prepare('SELECT status, endedAt FROM runs').get()) as {
      status: string
      endedAt: number | null
    }
    expect(run).toEqual({ status: 'running', endedAt: null })

    // (c) Claude appends a new line; a tick ingests it into the SAME run, no dup idx.
    appendFileSync(tPath, jl('user', 'gamma'))
    h2.worker.tickNow()

    const rows = inspect((raw) => raw.prepare('SELECT runId, idx, content FROM messages ORDER BY idx').all()) as {
      runId: number
      idx: number
      content: string
    }[]
    expect(rows).toEqual([
      { runId: runId.runId, idx: 0, content: 'alpha' },
      { runId: runId.runId, idx: 1, content: 'beta' },
      { runId: runId.runId, idx: 2, content: 'gamma' },
    ])
    run = inspect((raw) => raw.prepare('SELECT status FROM runs').get()) as { status: string }
    expect(run.status).toBe('running') // still running, NOT crashed
  })

  it('a dangling run with NO tailing transcript stays crashed on resume', () => {
    // Pre-seed a run that died 'running' but its transcript was already 'complete'
    // (no resumable tail) — closeDanglingRuns crashes it and resume must NOT reopen it.
    const seed = openTranscriptsDb(dbPath)
    const r = seed.insertRun({ sessionId: 'dead', configLabel: 'D', provider: 'claude', startedAt: 100 })
    const t = seed.bindTranscript(r, join(dir, 'done.jsonl'), { confidence: 'exact', parserVersion: 1 })
    seed.setTranscriptStatus(t.transcriptId, 'complete') // not 'tailing' → not resumable
    seed.appendMessages(r, [{ idx: 0, ts: 120, role: 'user', kind: 'message', content: 'x' }])
    seed.close()

    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    expect(h.out.some((m) => m.type === 'ready')).toBe(true)

    const run = inspect((raw) => raw.prepare('SELECT status, endedAt FROM runs').get()) as {
      status: string
      endedAt: number
    }
    expect(run).toMatchObject({ status: 'crashed', endedAt: 120 })
  })

  // -------------------------------------------------------------------------
  // failure modes
  // -------------------------------------------------------------------------

  it('a missing transcript file marks the binding failed (messages kept), warns once, never crashes', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 'gone.jsonl')
    writeFileSync(tPath, jl('user', 'kept'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    rmSync(tPath)

    h.worker.tickNow()
    h.worker.tickNow() // further ticks are no-ops, no repeated warns / crashes

    const t = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(t.status).toBe('failed')
    const kept = inspect((raw) => raw.prepare('SELECT COUNT(*) AS c FROM messages').get()) as { c: number }
    expect(kept.c).toBe(1) // ingested messages survive the failure
    const warns = h.out.filter((m) => m.type === 'log' && m.entry.level === 'warn' && /missing/.test(m.entry.message))
    expect(warns).toHaveLength(1)
  })

  // P3.16 final-head VM finding D1 (row 31): Claude Code names a new
  // conversation's transcript before it writes the file (at the first message).
  it('a transcript bound before its file is written waits for it (still tailing, no warn) and reads it from the first message', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 'fresh.jsonl')
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    h.worker.tickNow()
    let t = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(t.status).toBe('tailing')

    writeFileSync(tPath, jl('user', 'first'))
    h.worker.tickNow()
    t = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(t.status).toBe('tailing')
    const rows = inspect((raw) => raw.prepare('SELECT content FROM messages ORDER BY idx').all()) as { content: string }[]
    expect(rows.map((r) => r.content)).toEqual(['first'])
    const warns = h.out.filter((m) => m.type === 'log' && m.entry.level === 'warn' && /missing/.test(m.entry.message))
    expect(warns).toHaveLength(0)
  })

  it('a worker restart while a tail waits for its file resumes the wait, and the file is read when it comes', () => {
    const h1 = makeWorker()
    bootWithRun(h1)
    const tPath = join(dir, 'fresh.jsonl')
    h1.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h1.worker.tickNow()
    h1.worker.stop() // worker-only death, no shutdown handshake

    const h2 = makeWorker()
    h2.send({ type: 'open', dbPath })
    h2.worker.tickNow()
    writeFileSync(tPath, jl('user', 'first'))
    h2.worker.tickNow()

    const rows = inspect((raw) => raw.prepare('SELECT content FROM messages ORDER BY idx').all()) as { content: string }[]
    expect(rows.map((r) => r.content)).toEqual(['first'])
    expect(h2.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 1 }])
  })

  it('malformed lines are skipped (counted, not fatal); valid lines around them still ingest', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'good-1') + '{{{not json\n' + 'also-not-json\n' + jl('assistant', 'good-2'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()

    const rows = inspect((raw) => raw.prepare('SELECT content FROM messages ORDER BY idx').all()) as {
      content: string
    }[]
    expect(rows.map((r) => r.content)).toEqual(['good-1', 'good-2'])
    // The malformed bytes were still consumed (cursor passes them).
    const cur = inspect((raw) => raw.prepare('SELECT ingestCursor, status FROM transcripts').get()) as {
      ingestCursor: number
      status: string
    }
    expect(cur.status).toBe('tailing')
    expect(cur.ingestCursor).toBeGreaterThan(0)
  })

  it('a transcript that shrinks below the cursor is marked failed with a single warn (no crash)', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'line-one') + jl('assistant', 'line-two'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow() // cursor advances past both lines

    const before = inspect((raw) => raw.prepare('SELECT ingestCursor, status FROM transcripts').get()) as {
      ingestCursor: number
      status: string
    }
    expect(before.ingestCursor).toBeGreaterThan(0)
    expect(before.status).toBe('tailing')

    // Truncate the file shorter than the cursor (in-place truncation — unexpected
    // for append-only transcripts).
    writeFileSync(tPath, jl('user', 'x'))
    h.worker.tickNow()
    h.worker.tickNow() // a further tick must not re-warn / crash (tail already dropped)

    const after = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(after.status).toBe('failed')
    const warns = h.out.filter(
      (m) => m.type === 'log' && m.entry.level === 'warn' && /shrank below cursor/.test(m.entry.message),
    )
    expect(warns).toHaveLength(1)
  })

  it('a transcript-bind for an unknown session is dropped with a warn', () => {
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    h.send({ type: 'transcript-bind', sessionId: 'nobody', path: join(dir, 'x.jsonl'), confidence: 'exact' })
    const warn = h.out.find((m) => m.type === 'log' && m.entry.level === 'warn')
    expect(warn).toBeDefined()
    const count = inspect((raw) => raw.prepare('SELECT COUNT(*) AS c FROM transcripts').get()) as { c: number }
    expect(count.c).toBe(0)
  })

  // -------------------------------------------------------------------------
  // run lifecycle
  // -------------------------------------------------------------------------

  it('run-end final-drains pending lines, marks transcripts complete, and closes the run', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'written-just-before-exit'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    // NO tick before the run ends — run-end must drain it.
    h.send({ type: 'run-end', sessionId: 's1', ts: 999, status: 'exited' })

    const run = inspect((raw) => raw.prepare('SELECT status, endedAt FROM runs').get()) as {
      status: string
      endedAt: number
    }
    expect(run).toEqual({ status: 'exited', endedAt: 999 })
    const t = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(t.status).toBe('complete')
    const msg = inspect((raw) => raw.prepare('SELECT content FROM messages').get()) as { content: string }
    expect(msg.content).toBe('written-just-before-exit')
  })

  it('R-002: a second run-start for one session AUTHORITATIVELY closes the prior open run (no double-tail)', () => {
    // In-session Restart / Switch-account reuses the sessionId: the respawn's
    // run-start can land before the old PTY's async exit delivers run-end. The
    // new run-start must retire the prior run (status='exited') so its transcript
    // does not stay 'tailing' and get ingested a second time.
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    expect(h.out.some((m) => m.type === 'ready')).toBe(true)

    // First run-start for 's1' (runId A) + bind a live transcript that is tailing.
    h.send({
      type: 'run-start',
      meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 },
    })
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'on-run-a'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()

    // Second run-start for the SAME session, NO run-end between (the race, runId B).
    h.send({
      type: 'run-start',
      meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 200 },
    })

    const runIds = inspect((raw) =>
      raw.prepare('SELECT runId, startedAt FROM runs ORDER BY runId').all(),
    ) as { runId: number; startedAt: number }[]
    expect(runIds).toHaveLength(2)
    const runA = runIds[0].runId
    const runB = runIds[1].runId

    // Prior run A is now CLOSED ('exited'), not left 'running'.
    const aStatus = inspect((raw) => raw.prepare('SELECT status FROM runs WHERE runId = ?').get(runA)) as {
      status: string
    }
    expect(aStatus.status).toBe('exited')
    // Run A's transcript is retired ('complete'), so the worker no longer tails it.
    const aTranscript = inspect((raw) =>
      raw.prepare('SELECT status FROM transcripts WHERE runId = ?').get(runA),
    ) as { status: string }
    expect(aTranscript.status).toBe('complete')

    // The respawn binds the SAME file to run B; further appends ingest ONCE (run B
    // only), not twice. Before the fix, run A's stale tail would also ingest them.
    appendFileSync(tPath, jl('assistant', 'after-restart'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()

    const afterRows = inspect((raw) =>
      raw.prepare("SELECT runId FROM messages WHERE content = 'after-restart'").all(),
    ) as { runId: number }[]
    expect(afterRows).toHaveLength(1)
    expect(afterRows[0].runId).toBe(runB)
  })

  it('R-003: the shutdown MESSAGE finalizes still-open runs as exited and retires their tails (clean quit)', () => {
    // On a clean app quit the worker receives the `shutdown` message. Any run
    // whose PTY exit never delivered a run-end (async before-quit ordering) must
    // be closed here, not left 'running' to be resurrected + double-tailed next
    // boot. (A worker-only kill does NOT send shutdown — see the resume tests.)
    const h = makeWorker()
    bootWithRun(h) // opens DB + run-start for s1
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'live-at-quit'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()

    // Clean app quit.
    h.send({ type: 'shutdown' })

    const run = inspect((raw) => raw.prepare('SELECT status, endedAt FROM runs').get()) as {
      status: string
      endedAt: number | null
    }
    expect(run.status).toBe('exited')
    expect(run.endedAt).not.toBeNull()
    const t = inspect((raw) => raw.prepare('SELECT status FROM transcripts').get()) as { status: string }
    expect(t.status).toBe('complete')
  })

  it('R-003: a worker-only kill (stop(), no shutdown message) leaves open runs RUNNING for resume', () => {
    // Guards the app-quit vs worker-restart distinction: stop() alone must NOT
    // finalize runs, or a worker crash/restart would wrongly mark live runs
    // exited (and the resume loop would not reopen them).
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'still-live'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()

    h.worker.stop() // worker-only death — NO shutdown message

    const run = inspect((raw) => raw.prepare('SELECT status, endedAt FROM runs').get()) as {
      status: string
      endedAt: number | null
    }
    expect(run).toEqual({ status: 'running', endedAt: null })
  })

  it('R-003: a boot-resurrected orphan (resumed tail, no sessionToRun entry) is closed by the next run-start', () => {
    // closeDanglingRuns marks a crashed run, then the resume loop reopens it to
    // 'running' + re-tails — but sessionToRun is intentionally NOT repopulated.
    // The next run-start for that session must STILL close the orphan (DB lookup),
    // or the resumed orphan and the new run both tail the same file.
    const seed = openTranscriptsDb(dbPath)
    const orphan = seed.insertRun({ sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 50 })
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'pre-crash'))
    const bound = seed.bindTranscript(orphan, tPath, { confidence: 'exact', parserVersion: 1 })
    seed.setTranscriptStatus(bound.transcriptId, 'tailing') // resumable on next open
    seed.close()

    const h = makeWorker()
    h.send({ type: 'open', dbPath }) // closeDanglingRuns -> reopenRun resurrects the orphan tail
    expect(h.out.some((m) => m.type === 'ready')).toBe(true)

    // The respawn's run-start arrives (sessionToRun is empty for s1 here).
    h.send({
      type: 'run-start',
      meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 200 },
    })

    const rows = inspect((raw) => raw.prepare('SELECT runId, status FROM runs ORDER BY runId').all()) as {
      runId: number
      status: string
    }[]
    expect(rows).toHaveLength(2)
    // The orphan (runId = orphan) is closed; only the new run stays running.
    expect(rows.find((r) => r.runId === orphan)!.status).toBe('exited')
    expect(rows.find((r) => r.runId !== orphan)!.status).toBe('running')
    // Its transcript is retired so the worker stops double-tailing it.
    const t = inspect((raw) => raw.prepare('SELECT status FROM transcripts WHERE runId = ?').get(orphan)) as {
      status: string
    }
    expect(t.status).toBe('complete')
  })

  it('run-account sets accountEmail on the open run', () => {
    const h = makeWorker()
    bootWithRun(h)
    h.send({ type: 'run-account', sessionId: 's1', accountEmail: 'user@example.com' })
    const run = inspect((raw) => raw.prepare('SELECT accountEmail FROM runs').get()) as { accountEmail: string }
    expect(run.accountEmail).toBe('user@example.com')
  })

  // -------------------------------------------------------------------------
  // queries
  // -------------------------------------------------------------------------

  it('serves the conversation queries, ingest-stats and search round-trips', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'please look into the uniqueXYZneedle problem now') + jl('assistant', 'done'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    const ask = (id: number, kind: string, args: Record<string, unknown>): unknown[] => {
      h.send({ type: 'query', id, kind, args })
      return (h.out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows
    }

    // while the one-time build has not run the groups say so and hold none
    expect(ask(1, 'conversation-groups', { by: 'recent' })).toEqual([{ building: true, groups: [] }])
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    const groups = ask(2, 'conversation-groups', { by: 'recent' }) as Array<{ building: boolean; groups: Array<{ key: string; count: number; live: number }> }>
    expect(groups[0].building).toBe(false)
    expect(groups[0].groups).toMatchObject([{ key: 'live', count: 1, live: 1 }])

    const list = ask(3, 'conversations', { by: 'recent', key: 'live', limit: 10 }) as Array<{ conversationId: number; title: string; live: boolean }>
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ title: 'please look into the uniqueXYZneedle problem now', live: true })
    const convId = list[0].conversationId
    expect(ask(4, 'outline', { conversationId: convId })).toMatchObject([{ prompts: [{ idx: 0 }], resumes: [] }])
    expect(ask(5, 'conversation-for-session', { sessionId: 's1' })).toEqual([{ conversationId: convId, title: 'please look into the uniqueXYZneedle problem now', live: true }])
    expect(ask(6, 'conversation-for-session', { sessionId: 'nope' })).toEqual([])
    expect(ask(7, 'read-messages', { conversationId: convId, anchor: 'tail', dir: 'older', limit: 10 }).map((r) => (r as { kind: string }).kind)).toEqual(['message', 'message'])

    const stats = ask(8, 'ingest-stats', { sessionId: 's1' }) as Array<{ messageCount: number }>
    expect(stats[0].messageCount).toBe(2)

    const hits = ask(9, 'search', { query: 'uniqueXYZneedle' })
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ conversationId: convId, idx: 0, role: 'user', title: 'please look into the uniqueXYZneedle problem now', live: true })

    // a live conversation is not deleted; an ended one is
    expect(ask(10, 'delete-conversation', { conversationId: convId })).toEqual([{ deleted: false, live: true }])
    h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
    expect(ask(11, 'delete-conversation', { conversationId: convId })).toEqual([{ deleted: true, deletedRuns: 1, deletedMessages: 2 }])
    expect(ask(12, 'conversations', { by: 'recent', key: 'live', limit: 10 })).toEqual([])
  })

  it('serves the facts and lists of an open conversation: its counts, and nothing for one that is not there', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 'd1.jsonl')
    writeFileSync(tPath, jl('user', 'please summarise the open questions in the notes') + jl('assistant', 'two remain'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    const ask = (id: number, kind: string, args: Record<string, unknown>): unknown[] => {
      h.send({ type: 'query', id, kind, args })
      return (h.out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows
    }
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    const convId = (ask(1, 'conversations', { by: 'recent', key: 'live', limit: 10 }) as Array<{ conversationId: number }>)[0].conversationId
    const rows = ask(2, 'conversation-detail', { conversationId: convId }) as Array<{ facts: Record<string, unknown>; tools: unknown[]; files: unknown[] }>
    expect(rows).toHaveLength(1)
    expect(rows[0].facts).toMatchObject({ conversationId: convId, provider: 'claude', nPrompt: 1, nReply: 1, nTool: 0, nFile: 0, runs: 1, live: true, sessionId: 's1' })
    expect(rows[0].tools).toEqual([])
    expect(rows[0].files).toEqual([])
    expect(ask(3, 'conversation-detail', { conversationId: convId + 1000 })).toEqual([])
    expect(ask(4, 'conversation-detail', { conversationId: 'x' })).toEqual([])
  })

  it('serves what the actions read: where a conversation lives, its name, the list Export all walks, and its rows from the start', () => {
    const h = makeWorker()
    bootWithRun(h)
    const ID = '019dd000-0001-7000-8000-00000000000a'
    const tPath = join(dir, `rollout-${ID}.jsonl`)
    writeFileSync(tPath, jl('user', 'please summarise the open questions in the notes') + jl('assistant', 'two remain') + jl('user', 'and the third one too') + jl('assistant', 'later'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
    const ask = (id: number, kind: string, args: Record<string, unknown>): unknown[] => {
      h.send({ type: 'query', id, kind, args })
      return (h.out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows
    }
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    const convId = (ask(1, 'conversation-for-session', { sessionId: 's1' }) as Array<{ conversationId: number }>)[0].conversationId

    // where it lives: the harness's own key of the file (the id in its name), its path, the config of its last run
    expect(ask(2, 'conversation-place', { conversationId: convId })).toMatchObject([{
      conversationId: convId, provider: 'claude', machineId: null, live: false, configId: 'cfg1',
      title: 'please summarise the open questions in the notes', files: [{ key: ID, path: tPath }],
    }])
    expect(ask(3, 'conversation-place', { conversationId: convId + 1000 })).toEqual([])
    expect(ask(4, 'conversation-place', { conversationId: 'x' })).toEqual([])

    // the name: kept, and cleared by an empty one
    expect(ask(5, 'rename-conversation', { conversationId: convId, name: ' Mine ' })).toEqual([{ title: 'Mine' }])
    expect(ask(6, 'conversation-for-session', { sessionId: 's1' })).toMatchObject([{ title: 'Mine' }])
    expect(ask(7, 'rename-conversation', { conversationId: convId, name: '' })).toEqual([{ title: 'please summarise the open questions in the notes' }])
    expect(ask(8, 'rename-conversation', { conversationId: convId + 1000, name: 'x' })).toEqual([])
    expect(ask(9, 'rename-conversation', { conversationId: convId, name: 5 })).toEqual([{ title: 'please summarise the open questions in the notes' }])

    // the list Export all walks, and the rows read from the start
    expect(ask(10, 'export-list', {})).toMatchObject([{ conversationId: convId, title: 'please summarise the open questions in the notes' }])
    const head = ask(11, 'read-messages', { conversationId: convId, anchor: 'head', dir: 'newer', limit: 3 }) as Array<{ idx: number; content: string }>
    expect(head.map((r) => r.idx)).toEqual([0, 1, 2])
    const next = ask(12, 'read-messages', { conversationId: convId, anchor: { runId: 1, idx: 2 }, dir: 'newer', limit: 3 }) as Array<{ idx: number }>
    expect(next.map((r) => r.idx)).toEqual([3])
  })

  it('the project groups mark the home folder, and a question that names no grouping is answered with an error', () => {
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    h.send({ type: 'run-start', meta: { sessionId: 'sh', configId: 'cfgH', configLabel: 'APP', provider: 'claude', projectCwd: homedir(), startedAt: 100 } })
    h.send({ type: 'run-start', meta: { sessionId: 'sw', configId: 'cfgW', configLabel: 'APP', provider: 'claude', projectCwd: '/work/alpha', startedAt: 101 } })
    writeFileSync(join(dir, 'h1.jsonl'), jl('user', 'one in the home folder') + jl('assistant', 'ok'))
    writeFileSync(join(dir, 'w1.jsonl'), jl('user', 'one in a work folder') + jl('assistant', 'ok'))
    h.send({ type: 'transcript-bind', sessionId: 'sh', path: join(dir, 'h1.jsonl'), confidence: 'exact' })
    h.send({ type: 'transcript-bind', sessionId: 'sw', path: join(dir, 'w1.jsonl'), confidence: 'exact' })
    h.worker.tickNow()
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    h.send({ type: 'query', id: 1, kind: 'conversation-groups', args: { by: 'projects' } })
    const res = (h.out.find((m) => m.type === 'query-result' && m.id === 1) as { rows: Array<{ groups: Array<{ name: string; isHome?: boolean }> }> }).rows[0].groups
    expect(res.map((g) => [g.name === homedir(), g.isHome === true])).toEqual(expect.arrayContaining([[true, true], [false, false]]))
    expect(res).toHaveLength(2)
    h.send({ type: 'query', id: 2, kind: 'conversation-groups', args: { by: 'sideways' } })
    expect(h.out.find((m) => m.type === 'error' && m.id === 2)).toBeDefined()
  })

  it('the home folder is marked on an open conversation\'s facts, on a list row and on a match, as it is on a project group', () => {
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    h.send({ type: 'run-start', meta: { sessionId: 'sh', configId: 'cfgH', configLabel: 'APP', provider: 'claude', projectCwd: homedir(), startedAt: 100 } })
    h.send({ type: 'run-start', meta: { sessionId: 'sw', configId: 'cfgW', configLabel: 'APP', provider: 'claude', projectCwd: '/work/alpha', startedAt: 101 } })
    writeFileSync(join(dir, 'h1.jsonl'), jl('user', 'one in the home folder zebra') + jl('assistant', 'ok'))
    writeFileSync(join(dir, 'w1.jsonl'), jl('user', 'one in a work folder zebra') + jl('assistant', 'ok'))
    h.send({ type: 'transcript-bind', sessionId: 'sh', path: join(dir, 'h1.jsonl'), confidence: 'exact' })
    h.send({ type: 'transcript-bind', sessionId: 'sw', path: join(dir, 'w1.jsonl'), confidence: 'exact' })
    h.worker.tickNow()
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    let id = 0
    const ask = (kind: string, args: Record<string, unknown>): any[] => {
      id++
      h.send({ type: 'query', id, kind, args })
      return (h.out.find((m) => m.type === 'query-result' && m.id === id) as { rows: unknown[] }).rows
    }
    const rows = ask('conversations', { by: 'recent', key: 'live', limit: 10 }) as Array<{ conversationId: number; sessionId: string | null; projectIsHome?: boolean }>
    expect(rows).toHaveLength(2)
    const home = rows.find((r) => r.sessionId === 'sh')!
    const work = rows.find((r) => r.sessionId === 'sw')!
    expect([home.projectIsHome === true, work.projectIsHome === true]).toEqual([true, false])
    const detail = (n: number) => (ask('conversation-detail', { conversationId: n })[0] as { facts: { projectIsHome?: boolean } }).facts
    expect(detail(home.conversationId).projectIsHome).toBe(true)
    expect(detail(work.conversationId).projectIsHome === true).toBe(false)
    const hits = ask('search', { query: 'zebra' }) as Array<{ conversationId: number; projectIsHome?: boolean }>
    expect(hits.length).toBe(2)
    expect(hits.map((x) => [x.conversationId === home.conversationId, x.projectIsHome === true]).sort()).toEqual([[false, false], [true, true]])
  })

  it('the re-entrancy guard clears in finally even when a drain throws (next tick still runs)', () => {
    // fsImpl that throws on the FIRST readSync only, then delegates to real fs.
    // The throw escapes drainTail -> tickNow's per-tail catch marks that tail
    // failed and the outer finally clears `ticking`, so the NEXT tick is not wedged.
    let firstRead = true
    const fsImpl = {
      statSync: (p: string) => statSync(p),
      openSync: (p: string, flags: string) => openSync(p, flags),
      readSync: (fd: number, buffer: Buffer, offset: number, length: number, position: number) => {
        if (firstRead) {
          firstRead = false
          throw new Error('synthetic read failure')
        }
        return readSync(fd, buffer, offset, length, position)
      },
      closeSync: (fd: number) => closeSync(fd),
    }
    const fake = new FakeTranscriptsWorkerTransport()
    const out: FromTranscriptsWorker[] = []
    fake.onMessage((m) => out.push(m))
    const worker = createTranscriptsWorker(fake.asWorkerSide(), fsImpl)
    liveWorkers.push(worker)
    const send = (m: ToTranscriptsWorker) => fake.post(m)

    send({ type: 'open', dbPath })
    send({
      type: 'run-start',
      meta: { sessionId: 'bad', configId: 'cfgBad', configLabel: 'BAD', provider: 'claude', startedAt: 100 },
    })
    send({
      type: 'run-start',
      meta: { sessionId: 'good', configId: 'cfgGood', configLabel: 'GOOD', provider: 'claude', startedAt: 100 },
    })
    const pBad = join(dir, 'bad.jsonl')
    const pGood = join(dir, 'good.jsonl')
    writeFileSync(pBad, jl('user', 'will-fail'))
    writeFileSync(pGood, jl('user', 'healthy'))
    send({ type: 'transcript-bind', sessionId: 'bad', path: pBad, confidence: 'exact' })

    // First tick: the bad tail's read throws -> caught, marked failed, ticking cleared.
    worker.tickNow()
    const badStatus = inspect((raw) =>
      raw.prepare("SELECT status FROM transcripts WHERE path = ?").get(pBad),
    ) as { status: string }
    expect(badStatus.status).toBe('failed')
    expect(out.some((m) => m.type === 'error')).toBe(false) // never crashes the worker

    // Bind a healthy transcript and tick again: if `ticking` were stuck true this
    // would be a silent no-op. It ingests, proving the guard cleared in finally.
    send({ type: 'transcript-bind', sessionId: 'good', path: pGood, confidence: 'exact' })
    worker.tickNow()
    const goodMsg = inspect((raw) =>
      raw.prepare("SELECT content FROM messages m JOIN runs r ON r.runId = m.runId WHERE r.sessionId = 'good'").get(),
    ) as { content: string } | undefined
    expect(goodMsg?.content).toBe('healthy')
  })

  it('an unknown query kind posts a correlated error, not a crash (poison guard)', () => {
    const h = makeWorker()
    bootWithRun(h)
    h.send({ type: 'query', id: 42, kind: 'bogus-kind', args: {} })
    const err = h.out.find((m) => m.type === 'error')
    expect(err).toMatchObject({ type: 'error', id: 42 })
    expect((err as { message: string }).message).toMatch(/unknown query kind/)
    // The worker is still alive and serving.
    h.send({ type: 'query', id: 43, kind: 'conversation-groups', args: { by: 'recent' } })
    expect(h.out.some((m) => m.type === 'query-result' && m.id === 43)).toBe(true)
  })

  it('a query whose args throw posts a correlated error (read-messages without scope)', () => {
    const h = makeWorker()
    bootWithRun(h)
    h.send({ type: 'query', id: 5, kind: 'read-messages', args: {} })
    const err = h.out.find((m) => m.type === 'error' && m.id === 5)
    expect(err).toBeDefined()
  })

  // -------------------------------------------------------------------------
  // health + shutdown
  // -------------------------------------------------------------------------

  it('healthNow reports tailing count, messagesTotal, and dbBytes', () => {
    const h = makeWorker()
    bootWithRun(h)
    const tPath = join(dir, 't1.jsonl')
    writeFileSync(tPath, jl('user', 'a') + jl('user', 'b'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
    h.worker.tickNow()
    h.worker.healthNow()
    // LG1: a beat is also posted at ready, and when the tail count changes; this one is the last.
    const health = h.out.filter((m) => m.type === 'health').at(-1) as Extract<FromTranscriptsWorker, { type: 'health' }>
    expect(health).toBeDefined()
    expect(health.tailing).toBe(1)
    expect(health.messagesTotal).toBe(2)
    expect(health.dbBytes).toBeGreaterThan(0)
  })

  it('shutdown stops the worker; subsequent messages answer "before open"', () => {
    const h = makeWorker()
    bootWithRun(h)
    h.send({ type: 'shutdown' })
    h.send({ type: 'query', id: 6, kind: 'conversation-groups', args: { by: 'recent' } })
    const err = h.out.find((m) => m.type === 'error' && m.id === 6)
    expect((err as { message: string }).message).toMatch(/before open/)
  })

  // -------------------------------------------------------------------------
  // recent-sessions query
  // -------------------------------------------------------------------------

  it('recent-sessions returns sessions matching projectDir, ordered by lastActive DESC, respects limit', () => {
    // seed directly via openTranscriptsDb so we can set projectCwd
    const seed = openTranscriptsDb(dbPath)
    // s1 in our project, closed at 1500
    seed.insertRun({
      sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude',
      startedAt: 1000, projectCwd: 'F:\\MY_PROJECT',
    })
    seed.closeRun('s1', 1500, 'exited')
    // s2 in our project, open (startedAt=2000, no endedAt) — lastActive=2000
    seed.insertRun({
      sessionId: 's2', configId: 'cfg2', configLabel: 'APP', provider: 'claude',
      startedAt: 2000, projectCwd: 'F:\\MY_PROJECT',
    })
    // s3 in a DIFFERENT project — must be excluded
    seed.insertRun({
      sessionId: 's3', configId: 'cfg3', configLabel: 'OTHER', provider: 'claude',
      startedAt: 3000, projectCwd: 'C:\\OtherProject',
    })
    seed.close()

    const h = makeWorker()
    h.send({ type: 'open', dbPath })

    // mangleCwdToProjectDir('F:\\MY_PROJECT') = 'F--MY-PROJECT'
    h.send({ type: 'query', id: 10, kind: 'recent-sessions', args: { projectDir: 'F--MY-PROJECT', limit: 5 } })
    const res = h.out.find((m) => m.type === 'query-result' && m.id === 10) as { rows: { sessionId: string; lastActive: number }[] }
    expect(res).toBeDefined()
    // s2 (lastActive=2000) before s1 (lastActive=1500); s3 excluded
    expect(res.rows.map((r) => r.sessionId)).toEqual(['s2', 's1'])
    expect(res.rows[0].lastActive).toBe(2000)
    expect(res.rows[1].lastActive).toBe(1500)

    // limit=1 returns only the most recent
    h.send({ type: 'query', id: 11, kind: 'recent-sessions', args: { projectDir: 'F--MY-PROJECT', limit: 1 } })
    const res1 = h.out.find((m) => m.type === 'query-result' && m.id === 11) as { rows: { sessionId: string }[] }
    expect(res1.rows.map((r) => r.sessionId)).toEqual(['s2'])

    // wrong projectDir → empty
    h.send({ type: 'query', id: 12, kind: 'recent-sessions', args: { projectDir: 'X--NOPE', limit: 5 } })
    const resNone = h.out.find((m) => m.type === 'query-result' && m.id === 12) as { rows: unknown[] }
    expect(resNone.rows).toHaveLength(0)
  })

  // P3.12 (row 31): a Codex rollout, end to end through the real DB.
  it('P3.12: a Codex rollout bound as codex-rollout is indexed with the Codex normalizer; read back with its provider; unbind retires it', () => {
    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    h.send({ type: 'run-start', meta: { sessionId: 'cx1', configId: 'cfgX', configLabel: 'CODEX', provider: 'codex', startedAt: 100 } })
    const T = '2026-09-27T10:00:00.000Z'
    const rollout = join(dir, 'rollout-2026-09-27T10-00-00-019dd000-0001-7000-8000-00000000000a.jsonl')
    writeFileSync(rollout, [
      { timestamp: T, type: 'session_meta', payload: { id: '019dd000-0001-7000-8000-00000000000a', cwd: '/w' } },
      { timestamp: T, type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'INJECTED' }] } },
      { timestamp: T, type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', id: 'u', content: [{ type: 'text', text: 'codexNeedle please' }] } } },
      { timestamp: T, type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c', arguments: JSON.stringify({ command: ['bash', '-lc', 'git status'] }) } },
      { timestamp: T, type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', id: 'a', content: [{ type: 'Text', text: 'done' }] } } },
    ].map((o) => JSON.stringify(o)).join('\n') + '\n')
    const st = statSync(rollout, { bigint: true })
    h.send({ type: 'transcript-bind', sessionId: 'cx1', path: rollout, confidence: 'exact', sourceFormat: 'codex-rollout', sourceIdentity: `${st.dev}:${st.ino}` })
    h.worker.tickNow()
    for (let i = 0; i < 5; i++) h.worker.buildStepNow()
    h.send({ type: 'query', id: 30, kind: 'conversation-for-session', args: { sessionId: 'cx1' } })
    const cxConversation = (h.out.find((m) => m.type === 'query-result' && m.id === 30) as { rows: Array<{ conversationId: number }> }).rows[0].conversationId
    h.send({ type: 'query', id: 31, kind: 'read-messages', args: { conversationId: cxConversation, anchor: 'tail', dir: 'older', limit: 50 } })
    const page = h.out.find((m) => m.type === 'query-result' && m.id === 31) as { rows: Array<{ role: string; kind: string; content: string; toolName: string | null; provider: string }> }
    expect(page.rows.map((r) => [r.role, r.kind, r.kind === 'tool_call' ? r.toolName : r.content, r.provider])).toEqual([
      ['user', 'message', 'codexNeedle please', 'codex'],
      ['assistant', 'tool_call', 'shell', 'codex'],
      ['assistant', 'message', 'done', 'codex'],
    ])
    for (let i = 0; i < 5; i++) h.worker.buildStepNow() // a search places a hit through the model the build made
    h.send({ type: 'query', id: 32, kind: 'search', args: { query: 'INJECTED' } })
    expect((h.out.find((m) => m.type === 'query-result' && m.id === 32) as { rows: unknown[] }).rows).toHaveLength(0)
    h.send({ type: 'query', id: 33, kind: 'search', args: { query: 'codexNeedle' } })
    expect((h.out.find((m) => m.type === 'query-result' && m.id === 33) as { rows: unknown[] }).rows).toHaveLength(1)
    expect(inspect((raw) => raw.prepare('SELECT sourceFormat, status FROM transcripts').get())).toEqual({ sourceFormat: 'codex-rollout', status: 'tailing' })
    h.send({ type: 'transcript-unbind', sessionId: 'cx1', path: rollout })
    expect(inspect((raw) => raw.prepare('SELECT status FROM transcripts').get())).toEqual({ status: 'complete' })
  })

  // -------------------------------------------------------------------------
  // LOG1: the one-time clean-up, driven by the handle's cleanupStepNow()
  // -------------------------------------------------------------------------

  const cleanupLines = (h: Harness): string[] =>
    h.out.flatMap((m) => (m.type === 'log' && m.entry.message.startsWith('[cleanup]') ? [m.entry.message] : []))
  const cleanupState = (): string | undefined =>
    inspect((raw) => (raw.prepare("SELECT value FROM meta WHERE key = 'cleanup'").get() as { value: string } | undefined)?.value)
  const readable = (): unknown[] =>
    inspect((raw) => raw.prepare("SELECT runId, idx, kind, content FROM messages WHERE kind <> 'unknown' ORDER BY id").all())

  it('LOG1: cleanupStepNow takes a file an earlier build made from pending to done, logs it once, and leaves every readable row', () => {
    openTranscriptsDb(dbPath).close()
    inspect((raw) => {
      raw.exec("DROP TRIGGER IF EXISTS messages_rail; DROP TABLE IF EXISTS rail_buckets; DELETE FROM meta WHERE key IN ('cleanup', 'cleanupCursor')")
      raw.pragma('auto_vacuum = 0')
      raw.exec('VACUUM')
      const run = Number(raw.prepare("INSERT INTO runs (sessionId, configId, configLabel, provider, startedAt, status) VALUES ('old', 'cfgOld', 'APP', 'claude', 1, 'exited')").run().lastInsertRowid)
      const insert = raw.prepare('INSERT INTO messages (runId, idx, ts, role, kind, content, raw) VALUES (?, ?, ?, ?, ?, ?, ?)')
      raw.transaction(() => {
        for (let i = 0; i < 5000; i++) {
          if (i % 10 === 0) insert.run(run, i, 100 + i, 'user', 'message', 'old row ' + i, null)
          else insert.run(run, i, 0, 'system', 'unknown', '', 'x'.repeat(2000))
        }
      })()
    })
    const keep = readable()
    expect(keep).toHaveLength(500)
    const sizeBefore = statSync(dbPath).size
    const unknownRows = (): number =>
      inspect((raw) => (raw.prepare("SELECT COUNT(*) AS c FROM messages WHERE kind = 'unknown'").get() as { c: number }).c)

    const h = makeWorker()
    h.send({ type: 'open', dbPath })
    expect(cleanupState()).toBe('pending')
    // LG1: the beat at ready is not the clean-up's; the clean-up's is the one after it.
    const beatsAtOpen = h.out.filter((m) => m.type === 'health').length
    // Right after open nothing is removed: the first step waits.
    expect(unknownRows()).toBe(4500)
    h.worker.cleanupStepNow()
    expect(cleanupState()).toBe('pending')
    expect(unknownRows()).toBeLessThan(4500)
    expect(unknownRows()).toBeGreaterThan(0)
    // A query posted between two steps is answered.
    h.send({ type: 'query', id: 70, kind: 'conversation-groups', args: { by: 'recent' } })
    expect(h.out.some((m) => m.type === 'query-result' && m.id === 70)).toBe(true)
    for (let i = 0; i < 20 && cleanupState() !== 'done'; i++) h.worker.cleanupStepNow()
    expect(cleanupState()).toBe('done')
    expect(readable()).toEqual(keep)
    expect(unknownRows()).toBe(0)
    expect(statSync(dbPath).size).toBeLessThan(sizeBefore)
    const lines = cleanupLines(h)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^\[cleanup\] removed 4500 records the app does not read; transcripts\.db [\d.]+ MiB -> [\d.]+ MiB$/)
    // One health beat followed it, carrying the smaller file.
    const beats = (h.out.filter((m) => m.type === 'health') as Extract<FromTranscriptsWorker, { type: 'health' }>[]).slice(beatsAtOpen)
    expect(beats).toHaveLength(1)
    expect(beats[0].dbBytes).toBe(statSync(dbPath).size)
    // Another call is a no-op once it is done.
    h.worker.cleanupStepNow()
    expect(cleanupLines(h)).toHaveLength(1)
  })

  it('LOG1: a file this build made reaches done at once with nothing removed and nothing said', () => {
    const h = makeWorker()
    bootWithRun(h)
    expect(cleanupState()).toBe('pending')
    for (let i = 0; i < 5 && cleanupState() !== 'done'; i++) h.worker.cleanupStepNow()
    expect(cleanupState()).toBe('done')
    expect(cleanupLines(h)).toEqual([])
  })

  // -------------------------------------------------------------------------
  // LG1: the final drain reads to the end of the file
  //
  // A tick reads at most 16 MiB of a transcript (MAX_TICK_BYTES) and the rest on
  // the next ticks; the drain at a run's end and at unbind was ONE such read, so
  // a run that ended with more than that unread kept the rest unread for good.
  // The transcript here is synthetic (an in-memory file port: 40 MiB of
  // records the app skips, then one real line), so no 40 MiB file is written.
  // -------------------------------------------------------------------------

  describe('LG1: the final drain', () => {
    const MiB = 1024 * 1024
    const PAD = Buffer.from(JSON.stringify({ type: 'progress', pad: 'x'.repeat(64_000) }) + '\n')
    const finalDrainsAt = (bodyBytes: number, finalBytes: Buffer): { size: number; port: TranscriptsWorkerFs; stats: () => number } => {
      const lines = Math.ceil(bodyBytes / PAD.length)
      const body = lines * PAD.length
      let stats = 0
      const FAKE = join(dir, 'synthetic.jsonl')
      const port: TranscriptsWorkerFs = {
        statSync: (path) => {
          if (path !== FAKE) return statSync(path)
          if (++stats > 60) throw new Error('the final drain did not end')
          return { size: body + finalBytes.length }
        },
        openSync: (path, flags) => (path === FAKE ? 9999 : openSync(path, flags)),
        readSync: (fd, buf, offset, length, position) => {
          if (fd !== 9999) return readSync(fd, buf, offset, length, position)
          const total = body + finalBytes.length
          const n = Math.max(0, Math.min(length, total - position))
          let done = 0
          while (done < n) {
            const at = position + done
            if (at < body) {
              const from = at % PAD.length
              const take = Math.min(n - done, PAD.length - from, body - at)
              PAD.copy(buf, offset + done, from, from + take)
              done += take
            } else {
              const take = n - done
              finalBytes.copy(buf, offset + done, at - body, at - body + take)
              done += take
            }
          }
          return n
        },
        closeSync: (fd) => { if (fd !== 9999) closeSync(fd) },
      }
      return { size: body + finalBytes.length, port, stats: () => stats }
    }
    const boundSynthetic = (port: TranscriptsWorkerFs) => {
      const fake = new FakeTranscriptsWorkerTransport()
      const out: FromTranscriptsWorker[] = []
      fake.onMessage((m) => out.push(m))
      const worker = createTranscriptsWorker(fake.asWorkerSide(), port)
      liveWorkers.push(worker)
      const send = (m: ToTranscriptsWorker) => fake.post(m)
      const FAKE = join(dir, 'synthetic.jsonl')
      send({ type: 'open', dbPath })
      send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      send({ type: 'transcript-bind', sessionId: 's1', path: FAKE, confidence: 'exact' })
      return { send, out, FAKE }
    }
    const cursor = (): number => inspect((raw) => (raw.prepare('SELECT ingestCursor AS c FROM transcripts').get() as { c: number }).c)
    const stored = (): string[] => inspect((raw) => (raw.prepare("SELECT content FROM messages WHERE kind = 'message' ORDER BY id").all() as { content: string }[]).map((r) => r.content))
    const LAST = Buffer.from(jl('user', 'the last line'))

    it('a run that ends with 40 MiB unread stores all of it, not the first 16 MiB', () => {
      const f = finalDrainsAt(40 * MiB, LAST)
      const h = boundSynthetic(f.port)
      expect(cursor()).toBe(0)
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      expect(cursor()).toBe(f.size)
      expect(stored()).toEqual(['the last line'])
      expect(inspect((raw) => raw.prepare('SELECT status FROM transcripts').get())).toEqual({ status: 'complete' })
    })

    it('a transcript let go (unbind) with 40 MiB unread stores all of it too', () => {
      const f = finalDrainsAt(40 * MiB, LAST)
      const h = boundSynthetic(f.port)
      h.send({ type: 'transcript-unbind', sessionId: 's1', path: h.FAKE })
      expect(cursor()).toBe(f.size)
      expect(stored()).toEqual(['the last line'])
      expect(inspect((raw) => raw.prepare('SELECT status FROM transcripts').get())).toEqual({ status: 'complete' })
    })

    it('a trailing partial line ends the drain where the last whole line ends, without looping', () => {
      const partial = Buffer.from('{"type":"user","timestamp":"2026-06-06T10:00:00.000Z","message":{"role":"user","content":"half a li')
      const f = finalDrainsAt(20 * MiB, partial)
      const h = boundSynthetic(f.port)
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      expect(cursor()).toBe(f.size - partial.length)
      expect(stored()).toEqual([])
      // Two bounded reads moved the cursor and a third did not: stat once for the bind, once per read.
      expect(f.stats()).toBeLessThanOrEqual(4)
    })

    it('control: a file that fits in one read is drained, and the drain asks at most once more', () => {
      const f = finalDrainsAt(2 * MiB, LAST)
      const h = boundSynthetic(f.port)
      const before = f.stats()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      expect(stored()).toEqual(['the last line'])
      // The read that moved the cursor, and at most one more that finds nothing left.
      expect(f.stats() - before).toBeLessThanOrEqual(2)
    })
  })

  // -------------------------------------------------------------------------
  // LOGS40: the conversation model, kept as the rows come in
  // -------------------------------------------------------------------------

  describe('LOGS40: live conversation upkeep', () => {
    const at = (n: number): string => new Date(Date.UTC(2026, 5, 6, 10, 0, 0) + n * 1000).toISOString()
    const rec = (role: 'user' | 'assistant', text: string, n: number): string => jl(role, text, at(n))
    const ms = (n: number): number => Date.parse(at(n))
    const fileOf = (n: string): string => join(dir, `00000000-0000-4000-8000-0000000000${n}.jsonl`)
    const P1 = 'please add a login form to the settings page'
    const P2 = 'now add tests for the form please thanks'

    const metaValue = (key: string): string | undefined =>
      inspect((raw) => (raw.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value)
    /** The build, taken to its end (a file with no run is built in two steps). */
    const buildToDone = (h: Harness): void => {
      for (let i = 0; i < 30 && metaValue('conversations') !== 'done'; i++) h.worker.buildStepNow()
      expect(metaValue('conversations')).toBe('done')
    }
    const startRun = (h: Harness, sessionId: string, startedAt: number, cwd = '/work/alpha'): void =>
      h.send({ type: 'run-start', meta: { sessionId, configId: 'cfg1', configLabel: 'APP', projectCwd: cwd, provider: 'claude', startedAt } })
    /** A worker on a built file with one running session 's1' in /work/alpha. */
    const bootBuilt = (h: Harness, sessionId = 's1'): void => {
      h.send({ type: 'open', dbPath })
      expect(h.out.some((m) => m.type === 'ready')).toBe(true)
      buildToDone(h)
      startRun(h, sessionId, 100)
    }
    const bind = (h: Harness, sessionId: string, path: string): void =>
      h.send({ type: 'transcript-bind', sessionId, path, confidence: 'exact' })
    const convs = (): Array<Record<string, unknown>> =>
      inspect((raw) => raw.prepare('SELECT convId, provider, projectCwd, name, harnessTitle, titleIsCustom, harnessSummary, firstPrompt, firstTs, lastTs, nPrompt, nReply, nTool, lastRunId FROM conversations ORDER BY convId').all()) as Array<Record<string, unknown>>
    const spansOf = (sessionId: string): Array<Record<string, unknown>> =>
      inspect((raw) => raw.prepare(`SELECT s.fromIdx, s.toIdx, s.shown, s.convId FROM conversation_spans s JOIN runs r ON r.runId = s.runId WHERE r.sessionId = ? ORDER BY r.runId, s.fromIdx`).all(sessionId)) as Array<Record<string, unknown>>
    const runIdOf = (sessionId: string): number =>
      (inspect((raw) => raw.prepare('SELECT MAX(runId) AS id FROM runs WHERE sessionId = ?').get(sessionId)) as { id: number }).id

    it('the first rows of a new file make a conversation of its own, and the push says which', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('assistant', 'And the tests too', 30))
      bind(h, 's1', a)
      h.worker.tickNow()
      const [c] = convs()
      expect(convs()).toHaveLength(1)
      expect(c).toMatchObject({ provider: 'claude', projectCwd: '/work/alpha', nPrompt: 1, nReply: 2, nTool: 0, firstPrompt: P1, firstTs: ms(10), lastTs: ms(30), lastRunId: runIdOf('s1') })
      expect(spansOf('s1')).toEqual([{ fromIdx: 0, toIdx: null, shown: 1, convId: c.convId }])
      expect(h.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 3, conversationId: c.convId }])
    })

    it('the next flush adds to it once, and a prompt of fewer than six words does not name it', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', 'hi there', 10) + rec('assistant', 'hello', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ nPrompt: 1, nReply: 1, firstPrompt: null })
      appendFileSync(a, rec('user', P2, 30) + rec('assistant', 'added', 40))
      h.worker.tickNow()
      h.worker.tickNow()
      expect(convs()).toHaveLength(1)
      expect(convs()[0]).toMatchObject({ nPrompt: 2, nReply: 2, firstPrompt: P2, lastTs: ms(40) })
      expect(spansOf('s1')).toHaveLength(1)
    })

    it('the kinds of user rows are kept, and only the user\'s own words count as prompts', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure', 20) + rec('user', '<command-name>/clear</command-name>', 30) + rec('user', '[Request interrupted by user]', 40))
      bind(h, 's1', a)
      h.worker.tickNow()
      expect(inspect((raw) => raw.prepare('SELECT kind FROM messages ORDER BY idx').all().map((r) => (r as { kind: string }).kind))).toEqual(['message', 'message', 'command', 'interrupt'])
      expect(convs()[0]).toMatchObject({ nPrompt: 1, nReply: 1 })
    })

    it('title records are facts: a custom title beats an automatic one and is not replaced by a later one', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const meta = (o: object): string => JSON.stringify(o) + '\n'
      writeFileSync(a, meta({ type: 'ai-title', aiTitle: 'Auto name' }) + rec('user', P1, 10))
      bind(h, 's1', a)
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ harnessTitle: 'Auto name', titleIsCustom: 0 })
      appendFileSync(a, meta({ type: 'custom-title', customTitle: 'My name' }))
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ harnessTitle: 'My name', titleIsCustom: 1 })
      appendFileSync(a, meta({ type: 'ai-title', aiTitle: 'Auto later' }) + meta({ type: 'summary', summary: 'Worked on the form' }))
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ harnessTitle: 'My name', titleIsCustom: 1, harnessSummary: 'Worked on the form' })
    })

    it('a title that comes before any row still names the conversation the rows then make', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, JSON.stringify({ type: 'custom-title', customTitle: 'Early name' }) + '\n')
      bind(h, 's1', a)
      h.worker.tickNow()
      appendFileSync(a, rec('user', P1, 10) + rec('assistant', 'ok', 20))
      h.worker.tickNow()
      expect(convs()).toHaveLength(1)
      expect(convs()[0]).toMatchObject({ harnessTitle: 'Early name', titleIsCustom: 1, nPrompt: 1, nReply: 1 })
    })

    it('a session that reads the file again from its start makes copies, not rows of the conversation', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('assistant', 'And the tests too', 30))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's2', 300)
      bind(h, 's2', a) // another session: read from the start
      h.worker.tickNow()
      // the whole replay is copies: counts unchanged, nothing new to say
      expect(convs()[0]).toMatchObject({ nPrompt: 1, nReply: 2, lastTs: ms(30) })
      expect(spansOf('s2')).toEqual([{ fromIdx: 0, toIdx: null, shown: 0, convId: convs()[0].convId }])
      appendFileSync(a, rec('user', P2, 40) + rec('assistant', 'added', 50))
      h.worker.tickNow()
      expect(spansOf('s2')).toEqual([
        { fromIdx: 0, toIdx: 2, shown: 0, convId: convs()[0].convId },
        { fromIdx: 3, toIdx: null, shown: 1, convId: convs()[0].convId },
      ])
      expect(convs()[0]).toMatchObject({ nPrompt: 2, nReply: 3, lastTs: ms(50), lastRunId: runIdOf('s2') })
    })

    it('a continuation in the same session goes on from its cursor and makes no copy', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's1', 300)
      bind(h, 's1', a)
      appendFileSync(a, rec('user', P2, 40) + rec('assistant', 'added', 50))
      h.worker.tickNow()
      const second = inspect((raw) => raw.prepare(`SELECT s.fromIdx, s.toIdx, s.shown FROM conversation_spans s WHERE s.runId = ?`).all(runIdOf('s1'))) as unknown[]
      expect(second).toEqual([{ fromIdx: 0, toIdx: null, shown: 1 }])
      expect(convs()[0]).toMatchObject({ nPrompt: 2, nReply: 2 })
    })

    it('a rotation closes the old span at its divider and opens the new file\'s after it', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const d = fileOf('0d')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      writeFileSync(d, rec('user', 'start a fresh topic about the database migration plan', 30) + rec('assistant', 'ok migration', 40))
      bind(h, 's1', d)
      h.worker.tickNow()
      const [ca, cd] = convs()
      expect(convs()).toHaveLength(2)
      // idx 2 is the divider: the last row of A's span; D's span starts after it
      expect(spansOf('s1')).toEqual([
        { fromIdx: 0, toIdx: 2, shown: 1, convId: ca.convId },
        { fromIdx: 3, toIdx: null, shown: 1, convId: cd.convId },
      ])
      expect(ca).toMatchObject({ nPrompt: 1, nReply: 1 })
      expect(cd).toMatchObject({ nPrompt: 1, nReply: 1 })
    })

    it('a return to the first file goes back into its conversation', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const d = fileOf('0d')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      writeFileSync(d, rec('user', 'start a fresh topic about the database migration plan', 30) + rec('assistant', 'ok migration', 40))
      bind(h, 's1', d)
      h.worker.tickNow()
      appendFileSync(a, rec('user', 'back to the form once more please', 50) + rec('assistant', 'ok form', 60))
      bind(h, 's1', a) // A, D, A
      h.worker.tickNow()
      const [ca, cd] = convs()
      expect(convs()).toHaveLength(2)
      const spans = spansOf('s1')
      expect(spans.map((s) => s.convId)).toEqual([ca.convId, cd.convId, ca.convId])
      expect(spans[1].toIdx).toBe((spans[2].fromIdx as number) - 1)
      expect(spans[2].toIdx).toBeNull()
      expect(ca).toMatchObject({ nPrompt: 2, nReply: 2 })
    })

    it('run-end closes the open span at the run\'s last row, and a shutdown closes every one', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const d = fileOf('0d')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      writeFileSync(d, rec('user', 'start a fresh topic about the database migration plan', 30))
      bind(h, 's1', a)
      startRun(h, 's2', 150)
      bind(h, 's2', d)
      h.worker.tickNow()
      expect(spansOf('s1')[0].toIdx).toBeNull()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      expect(spansOf('s1')).toMatchObject([{ fromIdx: 0, toIdx: 1 }])
      expect(spansOf('s2')[0].toIdx).toBeNull()
      h.send({ type: 'shutdown' })
      expect(spansOf('s2')).toMatchObject([{ fromIdx: 0, toIdx: 0 }])
    })

    it('a run-start for a session that never ended retires the old run and closes its span', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      startRun(h, 's1', 300) // no run-end in between
      expect(inspect((raw) => raw.prepare('SELECT s.toIdx FROM conversation_spans s WHERE s.runId = ?').all(runIdOf('s1') - 1))).toEqual([{ toIdx: 1 }])
    })

    it('a run that ended with no row leaves no empty span and no empty conversation', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, JSON.stringify({ type: 'custom-title', customTitle: 'Only a title' }) + '\n')
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      expect(spansOf('s1')).toEqual([])
    })

    it('a restarted worker closes the spans of runs that ended and keeps a resumed tail\'s open', () => {
      const h1 = makeWorker()
      bootBuilt(h1)
      const a = fileOf('0a')
      const d = fileOf('0d')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      writeFileSync(d, rec('user', 'start a fresh topic about the database migration plan', 30) + rec('assistant', 'ok migration', 40))
      bind(h1, 's1', a)
      startRun(h1, 's2', 150)
      bind(h1, 's2', d)
      h1.worker.tickNow()
      h1.worker.stop() // worker death: no run-end, no shutdown
      // s2's transcript is no longer tailing: its run is closed as crashed at open
      inspect((raw) => raw.prepare(`UPDATE transcripts SET status = 'complete' WHERE runId = ?`).run(runIdOf('s2')))
      const h2 = makeWorker()
      h2.send({ type: 'open', dbPath })
      expect(spansOf('s1')).toMatchObject([{ fromIdx: 0, toIdx: null }])
      expect(spansOf('s2')).toMatchObject([{ fromIdx: 0, toIdx: 1 }])
    })

    it('a file that repeats three rows of another in the same project joins it, and the repeats are copies', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const b = fileOf('0b')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30) + rec('assistant', 'welcome', 40))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's2', 300)
      writeFileSync(b, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30) + rec('user', 'continue with the docs for the form', 60) + rec('assistant', 'docs written', 70))
      bind(h, 's2', b)
      h.worker.tickNow()
      expect(convs()).toHaveLength(1)
      expect(inspect((raw) => (raw.prepare('SELECT COUNT(*) AS c FROM conversation_files').get() as { c: number }).c)).toBe(2)
      expect(spansOf('s2')).toEqual([
        { fromIdx: 0, toIdx: 2, shown: 0, convId: convs()[0].convId },
        { fromIdx: 3, toIdx: null, shown: 1, convId: convs()[0].convId },
      ])
      expect(convs()[0]).toMatchObject({ nPrompt: 3, nReply: 3, lastTs: ms(70) })
    })

    it('the push of a join says which conversation was merged away, so a page that had it open follows', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const b = fileOf('0b')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30) + rec('assistant', 'welcome', 40))
      bind(h, 's1', a)
      h.worker.tickNow()
      const first = convs()[0].convId as number
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's2', 300)
      // the new file's first rows arrive one at a time: its own conversation exists before they are enough to join
      writeFileSync(b, rec('user', P1, 10))
      bind(h, 's2', b)
      h.worker.tickNow()
      expect(convs()).toHaveLength(2)
      const second = convs()[1].convId as number
      appendFileSync(b, rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30) + rec('user', 'continue with the docs for the form', 60))
      h.worker.tickNow()
      expect(convs()).toHaveLength(1)
      const last = h.newMessages()[h.newMessages().length - 1]
      expect(last).toMatchObject({ sessionId: 's2', conversationId: first, mergedFrom: second })
      // a later push of the same file says nothing of a merge
      appendFileSync(b, rec('assistant', 'docs written', 70))
      h.worker.tickNow()
      const after = h.newMessages()[h.newMessages().length - 1]
      expect(after).toMatchObject({ sessionId: 's2', conversationId: first })
      expect('mergedFrom' in after).toBe(false)
    })

    it('a tab named before its first row is named when the first row is placed', () => {
      const h = makeWorker()
      bootBuilt(h)
      h.send({ type: 'run-rename', sessionId: 's1', configLabel: 'Renamed', customName: 'Named early' })
      expect(convs()).toEqual([])
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ name: 'Named early' })
      // and the name is spent: a later conversation of the tab is not named by it
      expect(inspect((raw) => raw.prepare('SELECT COUNT(*) AS c FROM conversations WHERE name IS NOT NULL').get())).toEqual({ c: 1 })
    })

    it('the join is looked for on each flush until the file has fifty rows', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const b = fileOf('0b')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's2', 300)
      writeFileSync(b, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's2', b)
      h.worker.tickNow()
      expect(convs()).toHaveLength(2) // two equal rows: too few
      appendFileSync(b, rec('user', 'ok thanks for that work', 30) + rec('user', 'continue with the docs for the form', 60))
      h.worker.tickNow()
      expect(convs()).toHaveLength(1) // the third came
    })

    it('control: two repeated rows do not join, and three in another project do not either', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      const b = fileOf('0b')
      const c = fileOf('0c')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      startRun(h, 's2', 300)
      writeFileSync(b, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'a different thing in this file now', 70))
      bind(h, 's2', b)
      h.worker.tickNow()
      startRun(h, 's3', 400, '/work/beta')
      writeFileSync(c, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20) + rec('user', 'ok thanks for that work', 30) + rec('user', 'and another thing for beta only', 80))
      bind(h, 's3', c)
      h.worker.tickNow()
      expect(convs()).toHaveLength(3)
    })

    it('a rename with a custom name names the live conversation; one without leaves it', () => {
      const h = makeWorker()
      bootBuilt(h)
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      h.send({ type: 'run-rename', sessionId: 's1', configLabel: 'Renamed', customName: 'My chosen name' })
      expect(convs()[0]).toMatchObject({ name: 'My chosen name' })
      expect(inspect((raw) => raw.prepare('SELECT configLabel FROM runs').get())).toEqual({ configLabel: 'Renamed' })
      h.send({ type: 'run-rename', sessionId: 's1', configLabel: 'Renamed again' })
      expect(convs()[0]).toMatchObject({ name: 'My chosen name' })
    })

    it('rows flushed before the build reached the run are placed by the build, once, and later rows are counted once', () => {
      const h = makeWorker()
      bootWithRun(h) // the build has not run
      const a = fileOf('0a')
      writeFileSync(a, rec('user', P1, 10) + rec('assistant', 'Sure, here is the form', 20))
      bind(h, 's1', a)
      h.worker.tickNow()
      expect(convs()).toEqual([])
      expect(h.newMessages()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 2 }])
      buildToDone(h)
      expect(convs()).toHaveLength(1)
      expect(convs()[0]).toMatchObject({ nPrompt: 1, nReply: 1 })
      expect(spansOf('s1')).toMatchObject([{ fromIdx: 0, toIdx: null, shown: 1 }])
      appendFileSync(a, rec('user', P2, 30) + rec('assistant', 'added', 40))
      h.worker.tickNow()
      expect(convs()[0]).toMatchObject({ nPrompt: 2, nReply: 2 })
    })
  })

  describe('LOGS40: the build, run from the worker', () => {
    const builtNotices = (h: Harness): unknown[] => h.out.filter((m) => m.type === 'new-messages' && (m as { built?: boolean }).built === true)
    const buildLines = (h: Harness): string[] =>
      h.out.flatMap((m) => (m.type === 'log' && m.entry.message.startsWith('[conversations]') ? [m.entry.message] : []))

    function seed(): void {
      const db = openTranscriptsDb(dbPath)
      const r1 = db.insertRun({ sessionId: 'old1', configLabel: 'A', projectCwd: '/work/alpha', provider: 'claude', startedAt: 1000 })
      db.bindTranscript(r1, join(dir, '00000000-0000-4000-8000-0000000000a1.jsonl'), { confidence: 'exact', parserVersion: 2 })
      db.appendMessages(r1, [
        { idx: 0, ts: 1001, role: 'user', kind: 'message', content: 'please add a login form to the settings page' },
        { idx: 1, ts: 1002, role: 'assistant', kind: 'message', content: 'Sure' },
        { idx: 2, ts: 1003, role: 'user', kind: 'message', content: '<command-name>/clear</command-name>' },
        { idx: 3, ts: 1004, role: 'user', kind: 'message', content: '<turn_aborted>\nstopped\n</turn_aborted>' },
      ])
      db.closeRun('old1', 1100, 'exited')
      const r2 = db.insertRun({ sessionId: 'old2', configLabel: 'B', projectCwd: '/work/beta', provider: 'codex', startedAt: 2000 })
      db.bindTranscript(r2, join(dir, 'rollout-2026-06-06T10-00-00-00000000-0000-4000-8000-0000000000b2.jsonl'), { confidence: 'exact', parserVersion: 2, sourceFormat: 'codex-rollout', sourceIdentity: '1:2' })
      db.appendMessages(r2, [
        { idx: 0, ts: 2001, role: 'user', kind: 'message', content: '<turn_aborted>\nstopped\n</turn_aborted>' },
        { idx: 1, ts: 2002, role: 'user', kind: 'message', content: '<command-name>/clear</command-name>' },
        { idx: 2, ts: 2003, role: 'assistant', kind: 'message', content: 'Sure' },
      ])
      db.closeRun('old2', 2100, 'exited')
      db.close()
    }
    const kindsOf = (sessionId: string): string[] =>
      inspect((raw) => raw.prepare('SELECT m.kind FROM messages m JOIN runs r ON r.runId = m.runId WHERE r.sessionId = ? ORDER BY m.idx').all(sessionId).map((x) => (x as { kind: string }).kind))

    it('buildStepNow takes an older file from pending to done, says so once, and reads each run by its own harness', () => {
      seed()
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      expect(builtNotices(h)).toHaveLength(0)
      for (let i = 0; i < 20 && h.worker && inspect((raw) => (raw.prepare("SELECT value FROM meta WHERE key = 'conversations'").get() as { value: string } | undefined)?.value) !== 'done'; i++) h.worker.buildStepNow()
      expect(buildLines(h)).toEqual(['[conversations] built 2 conversations from 2 runs; 0 parts paired by default'])
      expect(builtNotices(h)).toEqual([{ type: 'new-messages', sessionId: '', configId: null, count: 0, conversationId: null, built: true }])
      // the first harness's rules read the first run, the second's the second
      expect(kindsOf('old1')).toEqual(['message', 'message', 'command', 'message'])
      expect(kindsOf('old2')).toEqual(['interrupt', 'message', 'message'])
      // done is done: another call says nothing more
      h.worker.buildStepNow()
      expect(buildLines(h)).toHaveLength(1)
      expect(builtNotices(h)).toHaveLength(1)
    })

    it('a worker opened on a built file does not build again or say anything', () => {
      seed()
      const h1 = makeWorker()
      h1.send({ type: 'open', dbPath })
      for (let i = 0; i < 20; i++) h1.worker.buildStepNow()
      h1.worker.stop()
      const h2 = makeWorker()
      h2.send({ type: 'open', dbPath })
      for (let i = 0; i < 5; i++) h2.worker.buildStepNow()
      expect(buildLines(h2)).toEqual([])
      expect(builtNotices(h2)).toEqual([])
    })

    it('the next build step is an immediate that is not unref\'d: an unref\'d one does not keep an idle worker thread\'s loop turning', () => {
      seed()
      const spy = vi.spyOn(globalThis, 'setImmediate')
      try {
        const h = makeWorker()
        h.send({ type: 'open', dbPath })
        const at = spy.mock.calls.findIndex((c) => (c[0] as { name?: string }).name === 'buildStepNow')
        expect(at).toBeGreaterThanOrEqual(0)
        expect((spy.mock.results[at].value as { hasRef: () => boolean }).hasRef()).toBe(true)
      } finally {
        spy.mockRestore()
      }
    })
  })

  describe('LOGS40: Index subagents off', () => {
    /** A subagent's line: the same shape as a main one, flagged isSidechain. */
    const side = (text: string, ts = '2026-06-06T10:00:01.000Z'): string =>
      JSON.stringify({ type: 'assistant', isSidechain: true, timestamp: ts, message: { role: 'assistant', content: text } }) + '\n'
    const storedKinds = (): Array<{ idx: number; kind: string; content: string }> =>
      inspect((raw) => raw.prepare('SELECT idx, kind, content FROM messages ORDER BY runId, idx').all()) as Array<{ idx: number; kind: string; content: string }>

    function startRun(h: Harness, sessionId: string, subagents?: boolean): void {
      h.send({
        type: 'run-start',
        meta: { sessionId, configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100, ...(subagents === undefined ? {} : { subagents }) },
      })
    }

    it('a run started with subagents false stores no row of a subagent; the main rows keep their order', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      startRun(h, 's1', false)
      const tPath = join(dir, 't1.jsonl')
      writeFileSync(tPath, jl('user', 'first') + side('from the subagent') + jl('assistant', 'second'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      h.worker.tickNow()
      expect(storedKinds()).toEqual([
        { idx: 0, kind: 'message', content: 'first' },
        { idx: 1, kind: 'message', content: 'second' },
      ])
    })

    it('control: a run started with no word, or true, keeps the subagent rows (a run started before the change)', () => {
      for (const flag of [undefined, true]) {
        const h = makeWorker()
        h.send({ type: 'open', dbPath })
        startRun(h, flag === undefined ? 'sa' : 'sb', flag)
        const tPath = join(dir, flag === undefined ? 'ta.jsonl' : 'tb.jsonl')
        writeFileSync(tPath, jl('user', 'first') + side('from the subagent'))
        h.send({ type: 'transcript-bind', sessionId: flag === undefined ? 'sa' : 'sb', path: tPath, confidence: 'exact' })
        h.worker.tickNow()
      }
      expect(storedKinds().filter((r) => r.kind === 'sidechain').map((r) => r.content)).toEqual(['from the subagent', 'from the subagent'])
    })

    it('a worker restarted while the run is live goes on without the subagent rows (the run keeps the choice it started with)', () => {
      const h1 = makeWorker()
      h1.send({ type: 'open', dbPath })
      startRun(h1, 's1', false)
      const tPath = join(dir, 't1.jsonl')
      writeFileSync(tPath, jl('user', 'alpha'))
      h1.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      h1.worker.tickNow()
      h1.worker.stop() // worker-only death: no run-end
      appendFileSync(tPath, side('from the subagent') + jl('assistant', 'beta'))
      const h2 = makeWorker()
      h2.send({ type: 'open', dbPath })
      h2.worker.tickNow()
      expect(storedKinds()).toEqual([
        { idx: 0, kind: 'message', content: 'alpha' },
        { idx: 1, kind: 'message', content: 'beta' },
      ])
    })
  })

  // LOGS40 PR 4: Keep for through the worker and a real file: an ended conversation older than the age is deleted, the
  // one still being written is not, the file is checkpointed after, and it is done in steps, not on a timer.
  describe('LOGS40 PR 4: Keep for', () => {
    const OLD = '2020-01-01T00:00:00.000Z'
    const counts = (): { conversations: number; messages: number; runs: number } =>
      inspect((raw) => ({
        conversations: (raw.prepare('SELECT COUNT(*) AS c FROM conversations').get() as { c: number }).c,
        messages: (raw.prepare('SELECT COUNT(*) AS c FROM messages').get() as { c: number }).c,
        runs: (raw.prepare('SELECT COUNT(*) AS c FROM runs').get() as { c: number }).c,
      }))
    function seedOld(h: Harness, sessionId: string, endIt: boolean): void {
      h.send({ type: 'run-start', meta: { sessionId, configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      const path = join(dir, `${sessionId}.jsonl`)
      writeFileSync(path, jl('user', `question of ${sessionId}`, OLD) + jl('assistant', `answer of ${sessionId}`, OLD))
      h.send({ type: 'transcript-bind', sessionId, path, confidence: 'exact' })
      h.worker.tickNow()
      if (endIt) h.send({ type: 'run-end', sessionId, ts: 200, status: 'exited' })
    }

    it('a word of 30 days deletes the ended conversation that is older, and not the one still being written; the file is checkpointed after', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      seedOld(h, 'ended', true)
      seedOld(h, 'live', false)
      for (let i = 0; i < 5; i++) h.worker.buildStepNow()
      expect(counts()).toMatchObject({ conversations: 2, messages: 4, runs: 2 })
      // the word of this index's first start has no earlier time to compare the clock with: it deletes nothing
      h.send({ type: 'retention', days: 30 })
      for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
      expect(counts()).toMatchObject({ conversations: 2, messages: 4, runs: 2 })
      // the user's own choice does
      h.send({ type: 'retention', days: 30, chosen: true })
      for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
      expect(counts()).toEqual({ conversations: 1, messages: 2, runs: 1 })
      expect(inspect((raw) => raw.prepare('SELECT content FROM messages ORDER BY idx').all())).toEqual([{ content: 'question of live' }, { content: 'answer of live' }])
      // the log is flushed into the file
      expect(existsSync(`${dbPath}-wal`) ? statSync(`${dbPath}-wal`).size : 0).toBe(0)
      // the people who had the list open are told it changed
      expect(h.out.some((m) => m.type === 'new-messages' && (m as { built?: true }).built === true && m.count === 0)).toBe(true)
    })

    it('control: with Forever (no word, or null) nothing is deleted, however many steps are asked for', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      seedOld(h, 'ended', true)
      for (let i = 0; i < 5; i++) h.worker.buildStepNow()
      for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
      h.send({ type: 'retention', days: null })
      for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
      expect(counts()).toMatchObject({ conversations: 1, messages: 2 })
    })

    it('it is applied as a conversation is read at its last time: a conversation written today is not older than 30 days', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      h.send({ type: 'run-start', meta: { sessionId: 'fresh', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      const path = join(dir, 'fresh.jsonl')
      const now = new Date().toISOString()
      writeFileSync(path, jl('user', 'a question from today', now) + jl('assistant', 'an answer from today', now))
      h.send({ type: 'transcript-bind', sessionId: 'fresh', path, confidence: 'exact' })
      h.worker.tickNow()
      h.send({ type: 'run-end', sessionId: 'fresh', ts: 200, status: 'exited' })
      for (let i = 0; i < 5; i++) h.worker.buildStepNow()
      h.send({ type: 'retention', days: 30, chosen: true })
      for (let i = 0; i < 10; i++) h.worker.pruneStepNow()
      expect(counts()).toMatchObject({ conversations: 1, messages: 2 })
    })

    it('Size is the file\'s pages; Reclaim space, with room on the drive, answers the sizes before and after, the second no larger', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      seedOld(h, 'ended', true)
      const q = (id: number, kind: string): Record<string, number | boolean> => {
        h.send({ type: 'query', id, kind, args: {} })
        return (h.out.find((m) => m.type === 'query-result' && m.id === id) as { rows: Array<Record<string, number | boolean>> }).rows[0]
      }
      const size = q(1, 'storage')
      expect(size.bytes).toBeGreaterThan(0)
      expect(typeof size.ready).toBe('boolean')
      const r = q(2, 'reclaim')
      expect(r).toMatchObject({ before: expect.any(Number), after: expect.any(Number) })
      expect(r.after as number).toBeLessThanOrEqual(r.before as number)
    })
  })

  describe('LOGS40: the kind of a stored row, by harness', () => {
    it('classifyUserRow reads a row with the rules of the harness that wrote it, and an unknown one as a message', () => {
      expect(classifyUserRow('claude', '<command-name>/x</command-name>')).toBe('command')
      expect(classifyUserRow('claude', '<turn_aborted>x</turn_aborted>')).toBe('message')
      expect(classifyUserRow('codex', '<turn_aborted>x</turn_aborted>')).toBe('interrupt')
      expect(classifyUserRow('codex', '<command-name>/x</command-name>')).toBe('message')
      expect(classifyUserRow('other', '<command-name>/x</command-name>')).toBe('message')
    })
  })
})
