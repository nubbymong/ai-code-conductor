/**
 * LG1 (2.1.3-beta.39): the log worker does no work while no Logs view is on
 * screen. Native test (better-sqlite3 under Electron-as-Node), the worker driven
 * through its fake transport with fake timers and a real database.
 *
 *  - Opened with no live session it has no timer at all and posts no health.
 *  - FOLLOW (a message from main: a Logs view is on screen) is the one state that
 *    makes it read live transcripts every second, with one pass at once as it
 *    turns on. Off, it reads once a minute, only while a tail exists.
 *  - Health has no interval: it is posted when the tail count changes, after a
 *    pass that stored lines (at most once per 10 s), and once more when the
 *    worker goes quiet, so the throughput falls to 0. A quiet worker posts nothing.
 *  - A tail that starts says so (a new-messages with count 0), so a pane waiting
 *    for its conversation finds it at the bind, however the bind came about.
 *  - A transcript with more than one pass's bytes unread is read at the fast period
 *    until it has caught up, then once a minute again.
 */
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'fs'
import * as nodeFs from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { openTranscriptsDb } from '../../../src/main/logging/transcripts-db'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTranscriptsWorker } from '../../../src/main/logging/transcripts-worker'
import type { TranscriptsWorker, TranscriptsWorkerFs } from '../../../src/main/logging/transcripts-worker'
import { FakeTranscriptsWorkerTransport } from '../../../src/main/logging/log-worker-transport'
import type { FromTranscriptsWorker, ToTranscriptsWorker } from '../../../src/main/logging/log-worker-transport'

const jl = (role: 'user' | 'assistant', text: string): string =>
  JSON.stringify({ type: role, timestamp: '2026-06-06T10:00:00.000Z', message: { role, content: text } }) + '\n'

type Health = Extract<FromTranscriptsWorker, { type: 'health' }>
interface Beat extends Health { at: number }

describe('transcripts-worker follow (LG1)', () => {
  let dir: string
  let dbPath: string
  let tPath: string
  const live: TranscriptsWorker[] = []
  /** statSync calls on the transcript: one per tail pass over it. */
  let transcriptStats = 0

  beforeEach(() => {
    vi.useFakeTimers()
    dir = mkdtempSync(join(tmpdir(), 'transcripts-worker-follow-'))
    dbPath = join(dir, 'transcripts.db')
    tPath = join(dir, 't1.jsonl')
    transcriptStats = 0
  })
  afterEach(() => {
    for (const w of live.splice(0)) w.stop()
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  const countingFs: TranscriptsWorkerFs = {
    statSync: (p) => { if (p === tPath) transcriptStats++; return nodeFs.statSync(p) },
    openSync: nodeFs.openSync,
    readSync: nodeFs.readSync,
    closeSync: nodeFs.closeSync,
    fstatSync: nodeFs.fstatSync as TranscriptsWorkerFs['fstatSync'],
    statfsSync: nodeFs.statfsSync as TranscriptsWorkerFs['statfsSync'],
  }

  function makeWorker(port: TranscriptsWorkerFs = countingFs) {
    const fake = new FakeTranscriptsWorkerTransport()
    const out: FromTranscriptsWorker[] = []
    const beats: Beat[] = []
    fake.onMessage((m) => {
      out.push(m)
      if (m.type === 'health') beats.push({ ...m, at: Date.now() })
    })
    const worker = createTranscriptsWorker(fake.asWorkerSide(), port)
    live.push(worker)
    const send = (m: ToTranscriptsWorker | { type: 'follow'; on: boolean }): void => fake.post(m as ToTranscriptsWorker)
    /** The posts that stored lines (a tail that starts posts one too, with count 0). */
    const stored = (): number => out.filter((m) => m.type === 'new-messages' && m.count > 0).length
    /** The tails that started: the one-time build's `built` notice and its `building` count are count 0 posts too, and are not one. */
    const starts = (): Extract<FromTranscriptsWorker, { type: 'new-messages' }>[] =>
      out.filter((m): m is Extract<FromTranscriptsWorker, { type: 'new-messages' }> => m.type === 'new-messages' && m.count === 0 && !m.built && !m.building)
    return { worker, out, beats, send, stored, starts }
  }
  type H = ReturnType<typeof makeWorker>

  /** Opened, one running session s1, and a transcript of two lines bound to it. */
  function boundRun(h: H): void {
    h.send({ type: 'open', dbPath })
    h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
    writeFileSync(tPath, jl('user', 'one') + jl('assistant', 'two'))
    h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
  }
  const append = (text: string): void => appendFileSync(tPath, jl('user', text))
  const pass = (ms: number): void => { vi.advanceTimersByTime(ms) }

  describe('no live session, no work', () => {
    it('opened with no open runs it has no timer once its one-time clean-up and build have run, and posts no health in 30 minutes', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      // (the open is a job the process tells: ready, then its done)
      expect(h.out.at(-2)).toEqual({ type: 'ready' })
      expect(h.out.at(-1)).toEqual({ type: 'done', job: 'open' })
      pass(13_000) // the clean-up step (10 s after ready) and the conversation build (12 s) run and end on a new file
      expect(vi.getTimerCount()).toBe(0)
      const atStart = h.beats.length
      pass(30 * 60_000)
      expect(h.beats.length).toBe(atStart)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('follow on with no tail arms no timer either, and turning it off changes nothing', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      pass(13_000)
      h.send({ type: 'follow', on: true })
      expect(vi.getTimerCount()).toBe(0)
      pass(5 * 60_000)
      h.send({ type: 'follow', on: false })
      expect(vi.getTimerCount()).toBe(0)
      expect(h.beats).toHaveLength(2) // the one at ready, and the one after the clean-up's compaction
    })
  })

  describe('follow off: one pass a minute, only while a tail exists', () => {
    it('reads nothing at 1 s, and one pass at 60 s', () => {
      const h = makeWorker()
      boundRun(h)
      transcriptStats = 0
      pass(59_000)
      expect(transcriptStats).toBe(0)
      expect(h.stored()).toBe(0)
      pass(1_000)
      expect(transcriptStats).toBe(1)
      expect(h.stored()).toBe(1)
      append('three')
      pass(59_000)
      expect(transcriptStats).toBe(1)
      pass(1_000)
      expect(transcriptStats).toBe(2)
      expect(h.stored()).toBe(2)
    })

    it('the last tail stopped: no tail timer is left, and the worker settles to no timer at all', () => {
      const h = makeWorker()
      boundRun(h)
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      pass(60_000) // the health's settling posts, then nothing
      expect(vi.getTimerCount()).toBe(0)
      transcriptStats = 0
      pass(10 * 60_000)
      expect(transcriptStats).toBe(0)
    })
  })

  describe('follow on: one pass at once, then every second', () => {
    it('reads at once as it turns on, then each second', () => {
      const h = makeWorker()
      boundRun(h)
      expect(h.stored()).toBe(0)
      h.send({ type: 'follow', on: true })
      expect(h.stored()).toBe(1) // the catch-up, with no time passed
      append('three')
      pass(999)
      expect(h.stored()).toBe(1)
      pass(1)
      expect(h.stored()).toBe(2)
      append('four')
      pass(1_000)
      expect(h.stored()).toBe(3)
    })

    it('off again: back to one pass a minute', () => {
      const h = makeWorker()
      boundRun(h)
      h.send({ type: 'follow', on: true })
      pass(2_000)
      h.send({ type: 'follow', on: false })
      append('late')
      transcriptStats = 0
      pass(59_000)
      expect(transcriptStats).toBe(0)
      pass(1_000)
      expect(transcriptStats).toBe(1)
    })

    it('the same word sent twice changes nothing: no second pass, no new timer', () => {
      const h = makeWorker()
      boundRun(h)
      h.send({ type: 'follow', on: true })
      expect(h.stored()).toBe(1) // the catch-up
      const timers = vi.getTimerCount()
      transcriptStats = 0
      h.send({ type: 'follow', on: true })
      h.send({ type: 'follow', on: true })
      expect(transcriptStats).toBe(0)
      expect(vi.getTimerCount()).toBe(timers)
      h.send({ type: 'follow', on: false })
      const slow = vi.getTimerCount()
      h.send({ type: 'follow', on: false })
      expect(vi.getTimerCount()).toBe(slow)
    })

    it('a tail that starts while following is read within a second', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      h.send({ type: 'follow', on: true })
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      writeFileSync(tPath, jl('user', 'one'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      pass(1_000)
      expect(h.stored()).toBe(1)
    })
  })

  describe('health has no interval', () => {
    it('is posted at ready, when the tail count changes, after a pass that stored lines (at most once per 10 s), and once more when quiet', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      pass(25_000) // ready's beat, and the one the clean-up's compaction of a new file posts (at 10 s); then silence
      const base = h.beats.length
      expect(base).toBe(2)
      h.send({ type: 'follow', on: true })
      expect(h.beats).toHaveLength(base)

      const t0 = Date.now()
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      writeFileSync(tPath, jl('user', 'one') + jl('assistant', 'two'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      // The tail count changed: a beat at once.
      expect(h.beats.slice(base).map((b) => [b.tailing, b.messagesTotal])).toEqual([[1, 0]])

      pass(1_000) // the pass stores two lines: owed, but not before 10 s after the last beat
      append('three')
      pass(1_000)
      append('four')
      pass(7_000)
      expect(h.beats).toHaveLength(base + 1)
      pass(1_000) // 10 s after the beat at the bind
      expect(h.beats).toHaveLength(base + 2)
      expect(h.beats[base + 1]).toMatchObject({ tailing: 1, messagesTotal: 4 })
      expect(h.beats[base + 1].at - t0).toBe(10_000)

      pass(10_000) // quiet: one more, the same total, so the throughput falls to 0
      expect(h.beats).toHaveLength(base + 3)
      expect(h.beats[base + 2].messagesTotal).toBe(4)
      expect(h.beats[base + 2].at - h.beats[base + 1].at).toBe(10_000)

      pass(10 * 60_000) // and then nothing, while it goes on following
      expect(h.beats).toHaveLength(base + 3)
    })

    it('a run that ends posts the fall in the tail count, and then it settles', () => {
      const h = makeWorker()
      boundRun(h)
      pass(30_000)
      const before = h.beats.length
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      pass(60_000)
      expect(h.beats[before]).toMatchObject({ tailing: 0 })
      const settled = h.beats.length
      pass(30 * 60_000)
      expect(h.beats.length).toBe(settled)
    })

    it('a clock set back does not stretch the gap: the beat owed after a bind comes within 10 s', () => {
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      pass(25_000)
      const base = h.beats.length
      vi.setSystemTime(Date.now() - 60 * 60_000)
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      writeFileSync(tPath, jl('user', 'one'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      pass(10_000)
      expect(h.beats.length).toBeGreaterThan(base)
      expect(h.beats[base]).toMatchObject({ tailing: 1 })
    })

    it.each([
      ['a deleted conversation', (convId: number) => ({ type: 'query' as const, id: 1, kind: 'delete-conversation', args: { conversationId: convId } })],
      ['clear all', () => ({ type: 'query' as const, id: 1, kind: 'clear-all', args: {} })],
    ])('%s posts one beat with no live session, so the file size is not left as it was', (_name, queryOf) => {
      // an ended conversation, built, for the delete to take
      const seed = openTranscriptsDb(dbPath)
      const run = seed.insertRun({ sessionId: 'd1', configLabel: 'APP', provider: 'claude', startedAt: 1 })
      seed.bindTranscript(run, 'C:/t/d1.jsonl', { confidence: 'exact', parserVersion: 3 })
      seed.appendMessages(run, [{ idx: 0, ts: 10, role: 'user', kind: 'message', content: 'one' }, { idx: 1, ts: 11, role: 'assistant', kind: 'message', content: 'two' }])
      seed.closeRun('d1', 12, 'exited')
      for (let i = 0; i < 20 && seed.buildStep(5, { classify: () => 'message', fileKey: (p) => p }).state !== 'done'; i++) { /* step */ }
      const convId = seed.conversationForSession('d1')!.conversationId
      seed.close()
      const query = queryOf(convId)
      const h = makeWorker()
      h.send({ type: 'open', dbPath })
      pass(25_000)
      const base = h.beats.length
      h.send(query)
      expect(h.out.some((m) => m.type === 'query-result' && m.id === 1)).toBe(true)
      expect(h.beats.length).toBe(base + 1)
      pass(10 * 60_000)
      expect(h.beats.length).toBeLessThanOrEqual(base + 2) // and the one quiet beat after it
    })
  })
  describe('a tail that starts says so', () => {
    const start = (h: H): void => {
      h.send({ type: 'open', dbPath })
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
    }

    it('a bind posts a new-messages for its session with count 0, before any line is stored', () => {
      const h = makeWorker()
      start(h)
      expect(h.starts()).toEqual([])
      writeFileSync(tPath, jl('user', 'one'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      expect(h.starts()).toEqual([{ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 0 }])
      expect(h.stored()).toBe(0)
    })

    it('a resumed conversation binds at its saved cursor, stores nothing, and still says so', () => {
      const h = makeWorker()
      start(h)
      writeFileSync(tPath, jl('user', 'one') + jl('assistant', 'two'))
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      h.send({ type: 'follow', on: true }) // the catch-up stores the two lines
      expect(h.stored()).toBe(1)
      h.send({ type: 'run-end', sessionId: 's1', ts: 200, status: 'exited' })
      const before = h.starts().length
      // The session restarts: a new run for the same session binds the same file.
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 300 } })
      h.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      pass(5_000)
      expect(h.stored()).toBe(1) // nothing new was written, so nothing was stored
      expect(h.starts()).toHaveLength(before + 1)
      expect(h.starts().at(-1)).toEqual({ type: 'new-messages', sessionId: 's1', configId: 'cfg1', count: 0 })
    })

    it('a worker that starts again and resumes its tails says so for each session, and only after ready (a pane that flips at it asks a worker that answers)', () => {
      const first = makeWorker()
      start(first)
      const t2 = join(dir, 't2.jsonl')
      first.send({ type: 'run-start', meta: { sessionId: 's2', configId: 'cfg2', configLabel: 'OTHER', provider: 'claude', startedAt: 110 } })
      writeFileSync(tPath, jl('user', 'one'))
      writeFileSync(t2, jl('user', 'uno'))
      first.send({ type: 'transcript-bind', sessionId: 's1', path: tPath, confidence: 'exact' })
      first.send({ type: 'transcript-bind', sessionId: 's2', path: t2, confidence: 'exact' })
      first.worker.stop() // the worker dies: no run-end, no shutdown
      const second = makeWorker()
      second.send({ type: 'open', dbPath })
      const ready = second.out.findIndex((m) => m.type === 'ready')
      expect(ready).toBeGreaterThanOrEqual(0)
      const said = second.out.slice(ready + 1).filter((m) => m.type === 'new-messages')
      expect(said).toHaveLength(2)
      expect(said.map((m) => (m as { sessionId: string }).sessionId).sort()).toEqual(['s1', 's2'])
      expect(said.every((m) => (m as { count: number }).count === 0)).toBe(true)
      // None went out before ready: the supervisor answers no query until it has handled ready.
      expect(second.starts()).toHaveLength(2)
    })
  })

  describe('a transcript with a backlog is read at the fast period until it has caught up', () => {
    const MiB = 1024 * 1024
    const PAD = Buffer.from(JSON.stringify({ type: 'progress', pad: 'x'.repeat(64_000) }) + '\n')
    const LAST = Buffer.from(jl('user', 'the last line'))
    /** An in-memory transcript: records the app skips, then the given end. */
    function synthetic(bodyBytes: number, end: Buffer): { port: TranscriptsWorkerFs; path: string; stats: () => number } {
      const body = Math.ceil(bodyBytes / PAD.length) * PAD.length
      const path = join(dir, 'synthetic.jsonl')
      let stats = 0
      const port: TranscriptsWorkerFs = {
        statSync: (p) => {
          if (p !== path) return nodeFs.statSync(p)
          stats++
          return { size: body + end.length } as ReturnType<TranscriptsWorkerFs['statSync']>
        },
        openSync: (p, flags) => (p === path ? 9999 : nodeFs.openSync(p, flags)),
        readSync: (fd, buf, offset, length, position) => {
          if (fd !== 9999) return nodeFs.readSync(fd, buf, offset, length, position)
          const total = body + end.length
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
              end.copy(buf, offset + done, at - body, at - body + take)
              done += take
            }
          }
          return n
        },
        closeSync: (fd) => { if (fd !== 9999) nodeFs.closeSync(fd) },
      }
      return { port, path, stats: () => stats }
    }
    function bindSynthetic(f: ReturnType<typeof synthetic>): H {
      const h = makeWorker(f.port)
      h.send({ type: 'open', dbPath })
      h.send({ type: 'run-start', meta: { sessionId: 's1', configId: 'cfg1', configLabel: 'APP', provider: 'claude', startedAt: 100 } })
      h.send({ type: 'transcript-bind', sessionId: 's1', path: f.path, confidence: 'exact' })
      return h
    }

    it('40 MiB bound for the first time with follow off: the first pass at 1 s, the rest each second, then one pass a minute', () => {
      const f = synthetic(40 * MiB, LAST)
      const h = bindSynthetic(f)
      const bound = f.stats()
      expect(bound).toBe(1) // the bind's one stat is continuationStart's: its size starts the tail, which does not stat again
      pass(999)
      expect(f.stats()).toBe(bound) // nothing before the first second
      pass(1) // the first pass reads 16 MiB and leaves more: at once, not a minute after the bind
      expect(f.stats()).toBe(bound + 1)
      expect(h.stored()).toBe(0)
      pass(1_000)
      expect(h.stored()).toBe(0)
      pass(1_000) // the third reaches the end: 3 s, not 62 s
      expect(h.stored()).toBe(1)
      const passes = f.stats()
      pass(59_000)
      expect(f.stats()).toBe(passes) // caught up: back to once a minute
      pass(1_000)
      expect(f.stats()).toBe(passes + 1)
    })

    it('a worker that starts again over a transcript 40 MiB past its cursor reads it at the fast period from its start, not a minute after', () => {
      const first = bindSynthetic(synthetic(2 * MiB, Buffer.alloc(0)))
      pass(60_000) // the one pass reads the 2 MiB (records the app skips): the cursor is at its end
      first.worker.stop() // the worker dies with the run open
      const second = makeWorker(synthetic(40 * MiB, LAST).port)
      second.send({ type: 'open', dbPath })
      pass(2_000)
      expect(second.stored()).toBe(0)
      pass(1_000) // 16 MiB at 1 s, 16 MiB at 2 s, the rest and the last line at 3 s
      expect(second.stored()).toBe(1)
    })

    it('a trailing partial line is not a backlog: it does not hold the fast period', () => {
      const partial = Buffer.from('{"type":"user","timestamp":"2026-06-06T10:00:00.000Z","message":{"role":"user","content":"half a li')
      const f = synthetic(20 * MiB, partial)
      const h = bindSynthetic(f)
      pass(2_000) // 16 MiB at 1 s, more behind it; the rest up to the partial line at 2 s
      const passes = f.stats()
      pass(59_000)
      expect(f.stats()).toBe(passes)
      pass(1_000)
      expect(f.stats()).toBe(passes + 1)
      expect(h.stored()).toBe(0)
    })

    it('a file that fits in one pass never leaves the once-a-minute period', () => {
      const f = synthetic(2 * MiB, LAST)
      const h = bindSynthetic(f)
      pass(60_000)
      expect(h.stored()).toBe(1)
      const passes = f.stats()
      pass(59_000)
      expect(f.stats()).toBe(passes)
    })
  })
})
