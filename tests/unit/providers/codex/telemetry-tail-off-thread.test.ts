// The rollout tail never waits for a drive on the main thread (2.1.3-beta.40, FRZ40).
//
// The 500 ms tail timer used to open, fstat and close the rollout at every poll,
// changed or not (about 4,370 opens an hour with a session open; four freezes of 4 to 24 s
// on 14 Dec 2026 sat in them). Now each poll sends ONE job to the file thread
// (src/main/file-thread.ts) and applies the answer when it comes. The reader here is a
// stand-in the test holds: a job runs when the test says (the file is read as it is THEN),
// and is answered when the test says, or never. Real files in a temp folder, fake timers.
// The pick file's poll is a 'peek' job, and the pick is read as it always was only when
// the peek says the file is there.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  /** Every synchronous fs call of these names, with its path, made while `watch` is true. */
  watch: false,
  calls: [] as Array<{ name: string; path: string }>,
}))
vi.mock('fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs')>()
  const wrapped: Record<string, unknown> = { ...actual }
  for (const name of ['openSync', 'fstatSync', 'readSync', 'closeSync', 'lstatSync']) {
    const fn = (actual as Record<string, unknown>)[name] as (...a: unknown[]) => unknown
    wrapped[name] = (...args: unknown[]) => {
      if (h.watch) h.calls.push({ name, path: typeof args[0] === 'string' ? args[0] : '' })
      return fn(...args)
    }
  }
  return { ...wrapped, default: wrapped }
})
vi.mock('../../../../src/main/conversation-running-time', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../src/main/conversation-running-time')>()
  return { ...actual, noteConversationRunningTime: vi.fn(actual.noteConversationRunningTime) }
})

import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'fs'
import { join, dirname, basename } from 'path'
import { tmpdir } from 'os'
import { watchAndClaimRollout, __codexCountsSettledForTests } from '../../../../src/main/providers/codex/telemetry'
import { codexFolderIdentity } from '../../../../src/main/providers/codex/rollout-lookup'
import { noteConversationRunningTime, conversationRunningTime, __resetConversationRunningTimesForTests } from '../../../../src/main/conversation-running-time'
import { runFileJob } from '../../../helpers/in-process-file-threads'
import type { FileAnswer, FileJob, FileThreads } from '../../../../src/main/file-thread'
import type { StatuslineData } from '../../../../src/shared/types'

const ID = '019dd000-0001-7000-8000-0000000000c1'
const ID2 = '019dd000-0001-7000-8000-0000000000c2'
const temps: string[] = []
const pickDirs: string[] = []
beforeEach(() => { __resetConversationRunningTimesForTests() })
afterEach(async () => {
  vi.useRealTimers()
  h.watch = false
  h.calls = []
  vi.mocked(noteConversationRunningTime).mockClear()
  await __codexCountsSettledForTests()
  for (const t of temps.splice(0)) if (dirname(t) === tmpdir() && /^ccc-test-codex-tail-/.test(basename(t))) rmSync(t, { recursive: true, force: true })
  for (const d of pickDirs.splice(0)) {
    if (dirname(d) !== tmpdir() || !/^ccc-codex-pick-/.test(basename(d))) continue
    try { unlinkSync(join(d, 'pick.json')) } catch { /* not there */ }
    try { rmdirSync(d) } catch { /* not empty, or gone */ }
  }
})

const pad = (n: number) => String(n).padStart(2, '0')
function realm(): string {
  const base = mkdtempSync(join(tmpdir(), 'ccc-test-codex-tail-'))
  temps.push(base)
  return join(base, 'sessions')
}
function today(sessions: string): string {
  const d = new Date()
  const dir = join(sessions, String(d.getUTCFullYear()), pad(d.getUTCMonth() + 1), pad(d.getUTCDate()))
  mkdirSync(dir, { recursive: true })
  return dir
}
const metaLine = (id: string, cwd: string) => JSON.stringify({ timestamp: new Date().toISOString(), type: 'session_meta', payload: { id, timestamp: new Date().toISOString(), cwd, cli_version: '0.155.1' } })
// A token_count's total is `input` (no output), so the tokens in the window the status line reports (inputTokens) are `input`, the marker the assertions read.
const tokenLine = (input: number) => JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0, total_tokens: input } }, rate_limits: null } })
function rollout(sessions: string, id: string, ...lines: string[]): string {
  const file = join(today(sessions), `rollout-x-${id}.jsonl`)
  writeFileSync(file, lines.map((l) => l + '\n').join(''))
  return file
}

interface Job { job: FileJob; done: (a: FileAnswer) => void; answer: FileAnswer | null }
/** A file thread the test holds: a job runs when the test says (the file is read as it is then) and is
 *  answered when the test says, or never. */
class Held implements FileThreads {
  jobs: Job[] = []
  refuse = false
  submit(job: FileJob, done: (a: FileAnswer) => void): boolean {
    if (this.refuse) return false
    this.jobs.push({ job, done, answer: null })
    return true
  }
  shutdown(): void { /* nothing runs */ }
  gains(): Job[] { return this.jobs.filter((j) => j.job.kind === 'gain') }
  peeks(): Job[] { return this.jobs.filter((j) => j.job.kind === 'peek') }
  /** The job runs now: the file is read as it is at this moment. */
  run(j: Job): void { j.answer = runFileJob(j.job) }
  deliver(j: Job, answer?: FileAnswer): void { j.done(answer ?? j.answer!) }
  answer(j: Job): void { this.run(j); this.deliver(j) }
}

function watch(sessions: string, resumeId: string | undefined, threads: FileThreads | undefined, extra: Record<string, unknown> = {}) {
  const updates: StatuslineData[] = []
  const claims: string[] = []
  const releases: number[] = []
  const src = watchAndClaimRollout('sess-tail', '/p/demo', Date.now(), (d) => updates.push(d), sessions, undefined, {
    ...(resumeId ? { resumeId } : {}),
    ...(threads ? { fileThreads: threads } : {}),
    onClaim: (c) => claims.push(c.id),
    onRelease: () => releases.push(claims.length),
    ...extra,
  })
  return { updates, claims, releases, src }
}
const tokens = (updates: StatuslineData[]) => updates.map((u) => u.inputTokens).filter((n) => n !== undefined)

describe('the tail sends one job at a time and the main thread makes no file call for it', () => {
  it('with a reader that never answers, 20 ticks send ONE job and not one file call is made for the rollout (today 20 opens)', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { claims, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    expect(claims).toEqual([ID])
    expect(held.gains()).toHaveLength(1) // the claim's first read
    h.watch = true
    await vi.advanceTimersByTimeAsync(10_000) // 20 ticks of 500 ms
    h.watch = false
    src.stop()
    expect(held.gains()).toHaveLength(1)
    expect(h.calls.filter((c) => c.path === file)).toEqual([])
    expect(h.calls.filter((c) => c.name === 'openSync' || c.name === 'readSync')).toEqual([])
  })

  it('the claim is reported at once; the figures arrive with the answer', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { claims, updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    expect(claims).toEqual([ID])
    expect(tokens(updates)).toEqual([])
    held.answer(held.gains()[0])
    expect(tokens(updates)).toEqual([5])
    src.stop()
  })

  it('a job the thread refused is asked again at the next tick, and the main thread reads nothing instead', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    held.refuse = true
    const { claims, updates, src } = watch(sessions, ID, held)
    h.watch = true
    await vi.advanceTimersByTimeAsync(2_000)
    expect(claims).toEqual([ID])
    expect(updates).toEqual([])
    expect(h.calls.filter((c) => c.path === file && c.name !== 'lstatSync')).toEqual([]) // the claim's own look at the file's identity aside
    held.refuse = false
    await vi.advanceTimersByTimeAsync(600)
    h.watch = false
    expect(held.gains()).toHaveLength(1)
    held.answer(held.gains()[0])
    expect(tokens(updates)).toEqual([5])
    src.stop()
  })
})

describe('a late answer changes nothing', () => {
  it('one that comes after stop() emits nothing and settles nothing again', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    const first = held.gains()[0]
    held.run(first)
    src.stop()
    // stop() with a job out settles the running time once (the keep of this run).
    expect(vi.mocked(noteConversationRunningTime)).toHaveBeenCalledTimes(1)
    held.deliver(first)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(updates.filter((u) => u.inputTokens === 5)).toEqual([])
    expect(vi.mocked(noteConversationRunningTime)).toHaveBeenCalledTimes(1)
    expect(held.gains()).toHaveLength(1)
  })

  it('one that comes after the claim moved to another rollout is dropped; the new claim\'s own answer is applied', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(111))
    const second = rollout(sessions, ID2, metaLine(ID2, '/p/demo'), tokenLine(222))
    const held = new Held()
    const { claims, updates, releases, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    expect(claims).toEqual([ID])
    const old = held.gains()[0]
    held.run(old)
    // The session's own hook names another rollout: the claim is let go and the new one claimed.
    expect(src.noteExactRollout(second)).toMatchObject({ id: ID2 })
    expect(releases).toHaveLength(1)
    expect(held.gains()).toHaveLength(2)
    // The old job's answer comes late: it is dropped, and does not free the new claim's job slot either.
    held.deliver(old)
    expect(tokens(updates).filter((n) => n === 111)).toEqual([])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(held.gains()).toHaveLength(2) // still one job out for the new claim
    held.answer(held.gains()[1])
    expect(tokens(updates).filter((n) => n === 222).length).toBeGreaterThan(0)
    src.stop()
  })
})

describe('a late answer for the same rollout claimed again', () => {
  it('the claim number drops it: only the answer of the claim that is held is applied, and no second job goes out', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const first = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(111))
    const second = rollout(sessions, ID2, metaLine(ID2, '/p/demo'), tokenLine(222))
    const held = new Held()
    const { claims, updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    const stale = held.gains()[0] // the first claim of the first rollout
    held.run(stale)
    expect(src.noteExactRollout(second)).toMatchObject({ id: ID2 }) // the claim moves away ...
    expect(src.noteExactRollout(first)).toMatchObject({ id: ID }) // ... and comes back to the very same file
    expect(claims.length).toBeGreaterThanOrEqual(1)
    expect(held.gains()).toHaveLength(3)
    // The old claim's answer reaches a watch that holds the same path again: dropped, nothing emitted.
    held.deliver(stale)
    expect(tokens(updates).filter((n) => n === 111)).toEqual([])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(held.gains()).toHaveLength(3) // the held claim's job is still the one out: it was not freed by the old answer
    held.answer(held.gains()[2])
    expect(tokens(updates).filter((n) => n === 111)).toHaveLength(1)
    src.stop()
  })
})

describe('a claim that ends before its first answer loses none of the conversation\'s earlier running time', () => {
  // The claim used to read the rollout in the turn that made it, so the turns it proves were in the
  // read state before anything could settle the run. Now the first read is an answer that comes later
  // (one stalled drive: as late as the stall). A claim that ends before it must keep the run's windows
  // as gaps, for the next run to count, as a large rollout's unfinished count does.
  const T0 = Date.parse('2026-12-17T10:00:00.000Z')
  const HOUR = 3_600_000
  const HALF = 30 * 60_000
  const iso = (t: number) => new Date(t).toISOString()
  const metaAt = (id: string, t: number) => JSON.stringify({ timestamp: iso(t), type: 'session_meta', payload: { id, timestamp: iso(t), cwd: '/p/demo', cli_version: '0.155.1' } })
  /** A turn completed at `t` after `ms` of work (the shape the rollout records). */
  const doneAt = (t: number, ms: number) => JSON.stringify({ timestamp: iso(t), type: 'event_msg', payload: { type: 'task_complete', turn_id: 't', last_agent_message: 'ok', started_at: Math.floor((t - ms) / 1000), completed_at: Math.floor(t / 1000), duration_ms: ms } })
  /** A conversation the app never ran: two turns of 30 minutes in its rollout, both finished before this launch. */
  function twoTurns(sessions: string): string {
    return rollout(sessions, ID, metaAt(ID, T0 - 4 * HOUR), doneAt(T0 - 3 * HOUR, HALF), doneAt(T0 - 2 * HOUR, HALF), tokenLine(5))
  }
  /** The next run, on a reader that answers at once (the suite's default): the Duration its first figures show. */
  function nextRunDuration(sessions: string): number {
    const next = watch(sessions, ID, undefined)
    next.src.stop()
    return next.updates[0]?.totalDurationMs ?? -1
  }

  it('stop() before the first answer keeps the turns that read has not counted for the next run', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    twoTurns(sessions)
    const held = new Held()
    const { claims, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    expect(claims).toEqual([ID])
    expect(held.gains()).toHaveLength(1) // asked, never answered
    src.stop()
    // The span before the launch is still to be counted: not "all counted, up to now".
    expect(conversationRunningTime(ID)).toEqual({ ms: 300, until: T0 + 300, gaps: [{ from: 0, to: T0 }] })
    // The next run, on a working reader, shows the two turns (an hour) and the 300 ms.
    expect(nextRunDuration(sessions)).toBe(2 * HALF + 300)
  })

  it('a claim moved to another rollout before the first answer keeps them too', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    twoTurns(sessions)
    const second = rollout(sessions, ID2, metaAt(ID2, T0), tokenLine(9))
    const held = new Held()
    const { src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    expect(held.gains()).toHaveLength(1)
    expect(src.noteExactRollout(second)).toMatchObject({ id: ID2 }) // lets the first claim go: its run is settled here
    expect(conversationRunningTime(ID)).toEqual({ ms: 300, until: T0 + 300, gaps: [{ from: 0, to: T0 }] })
    src.stop()
    expect(nextRunDuration(sessions)).toBe(2 * HALF + 300)
  })

  it('an error as the first answer leaves them to the next run; the first good answer counts them and the mark goes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    twoTurns(sessions)
    const held = new Held()
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    held.deliver(held.gains()[0], { kind: 'error', name: 'EIO' })
    src.stop()
    expect(conversationRunningTime(ID)).toEqual({ ms: 300, until: T0 + 300, gaps: [{ from: 0, to: T0 }] })

    // The same, with a second try that is good: the turns are counted, and nothing is left over.
    __resetConversationRunningTimesForTests()
    const again = new Held()
    const w = watch(sessions, ID, again)
    await vi.advanceTimersByTimeAsync(300)
    again.deliver(again.gains()[0], { kind: 'error', name: 'EIO' })
    await vi.advanceTimersByTimeAsync(600)
    again.answer(again.gains()[1])
    expect(w.updates.at(-1)?.totalDurationMs).toBe(2 * HALF + 900)
    w.src.stop()
    expect(conversationRunningTime(ID)).toEqual({ ms: 2 * HALF + 900, until: T0 + 1_200, gaps: [] })
    expect(updates).toEqual([])
  })

  it('a thread that refuses every job leaves them to the next run too', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    twoTurns(sessions)
    const held = new Held()
    held.refuse = true
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(2_000)
    src.stop()
    expect(updates).toEqual([])
    expect(conversationRunningTime(ID)).toEqual({ ms: 2_000, until: T0 + 2_000, gaps: [{ from: 0, to: T0 }] })
    expect(nextRunDuration(sessions)).toBe(2 * HALF + 2_000)
  })

  it('two tabs on one conversation: the first stops before its answer, and the second\'s answer takes the keeping over without losing them', async () => {
    // Tab A keeps the time; tab B reads the same rollout beside it (a shared claim, whose read state
    // is built with no windows). A ends before its first answer, so its windows are kept as gaps.
    // B's answer then takes the keeping over (emit): B's state has counted none of those turns, so it
    // must not store the time as "all counted". It marks its state as not counted and reads again
    // from the start with the run's windows at its next tick.
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    twoTurns(sessions)
    const heldA = new Held()
    const a = watch(sessions, ID, heldA)
    await vi.advanceTimersByTimeAsync(300)
    const heldB = new Held()
    const shared: string[] = []
    const b = watch(sessions, ID, heldB, { onShared: (s: { id: string }) => shared.push(s.id) })
    await vi.advanceTimersByTimeAsync(300)
    expect(a.claims).toEqual([ID])
    expect(shared).toEqual([ID]) // B reads it beside A: a shared claim
    expect(heldA.gains()).toHaveLength(1)
    expect(heldB.gains()).toHaveLength(1)
    a.src.stop()
    expect(conversationRunningTime(ID)).toEqual({ ms: 600, until: T0 + 600, gaps: [{ from: 0, to: T0 }] })

    // B's first answer: it takes the keeping over, and the span before the launch is still a gap.
    heldB.answer(heldB.gains()[0])
    expect(conversationRunningTime(ID)).toEqual({ ms: 600, until: T0 + 600, gaps: [{ from: 0, to: T0 }] })

    // Its next tick reads again from the start, with the run's windows: the two turns are counted,
    // and nothing is left over.
    await vi.advanceTimersByTimeAsync(500)
    expect(heldB.gains()).toHaveLength(2)
    expect(heldB.gains()[1].job).toMatchObject({ kind: 'gain', offset: 0 })
    heldB.answer(heldB.gains()[1])
    expect(b.updates.at(-1)?.totalDurationMs).toBe(2 * HALF + 1_100)
    b.src.stop()
    expect(conversationRunningTime(ID)).toEqual({ ms: 2 * HALF + 1_100, until: T0 + 1_100, gaps: [] })
    // The next run shows the two turns (an hour) and the time the app ran it.
    expect(nextRunDuration(sessions)).toBe(2 * HALF + 1_100)
  })

  it('a shared claim whose keeper left nothing to count reads on as before: no read from the start', async () => {
    // The control: A's time was kept whole (its read was answered and counted), so B's take-over has
    // no gaps to count and asks no read from the start.
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    const file = twoTurns(sessions)
    const heldA = new Held()
    const a = watch(sessions, ID, heldA)
    await vi.advanceTimersByTimeAsync(300)
    heldA.answer(heldA.gains()[0])
    const heldB = new Held()
    const b = watch(sessions, ID, heldB)
    await vi.advanceTimersByTimeAsync(300)
    heldB.answer(heldB.gains()[0])
    a.src.stop()
    expect(conversationRunningTime(ID)).toMatchObject({ gaps: [] })
    // The rollout grows: B's answer to that takes the keeping over, on a read that goes on from where it was.
    appendFileSync(file, tokenLine(7) + '\n')
    await vi.advanceTimersByTimeAsync(500)
    expect(heldB.gains()).toHaveLength(2)
    expect((heldB.gains()[1].job as { offset: number }).offset).toBeGreaterThan(0)
    heldB.answer(heldB.gains()[1])
    await vi.advanceTimersByTimeAsync(500)
    expect(heldB.gains()).toHaveLength(3)
    expect((heldB.gains()[2].job as { offset: number }).offset).toBeGreaterThan(0)
    b.src.stop()
    expect(conversationRunningTime(ID)).toMatchObject({ gaps: [] })
  })

  it('a conversation that already had gaps and a counted part of them keeps both', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(T0)
    const sessions = realm()
    // Before the app first ran it: a turn of 30 minutes (a gap the last run had counted 20 minutes of);
    // then a run of 40 minutes that ended an hour ago; since then one more turn of 30 minutes.
    rollout(sessions, ID, metaAt(ID, T0 - 6 * HOUR), doneAt(T0 - 4.5 * HOUR, HALF), doneAt(T0 - HALF, HALF), tokenLine(5))
    noteConversationRunningTime(ID, 40 * 60_000, T0 - HOUR, [{ from: T0 - 5 * HOUR, to: T0 - 4 * HOUR }], 20 * 60_000)
    vi.mocked(noteConversationRunningTime).mockClear()
    const held = new Held()
    const { src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    src.stop()
    expect(conversationRunningTime(ID)).toEqual({
      ms: 40 * 60_000 + 300,
      until: T0 + 300,
      gaps: [{ from: T0 - 5 * HOUR, to: T0 - 4 * HOUR }, { from: T0 - HOUR, to: T0 }],
      gapMs: 20 * 60_000,
    })
    // The next run counts both spans' turns (an hour), on top of the 40 minutes it has.
    expect(nextRunDuration(sessions)).toBe(40 * 60_000 + 300 + 2 * HALF)
  })
})

describe('another file at the claimed path', () => {
  it('is answered changed with no bytes: the claim is let go, and claimed again', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { claims, updates, releases, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    held.answer(held.gains()[0])
    expect(tokens(updates)).toEqual([5])
    // A different file takes the place.
    const other = join(dirname(file), 'incoming.tmp')
    writeFileSync(other, metaLine(ID, '/p/demo') + '\n' + tokenLine(99) + '\n')
    renameSync(other, file)
    await vi.advanceTimersByTimeAsync(600)
    const second = held.gains()[1]
    held.answer(second)
    expect(second.answer?.kind).toBe('changed')
    expect(tokens(updates)).toEqual([5]) // none of the other file's bytes were used
    await vi.advanceTimersByTimeAsync(600)
    expect(releases).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claims).toEqual([ID, ID])
    held.answer(held.gains()[2])
    expect(tokens(updates).at(-1)).toBe(99)
    src.stop()
  })

  it('a changed file whose answer carries bytes anyway is not used: the identity is checked before any byte', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { updates, releases, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    held.answer(held.gains()[0])
    await vi.advanceTimersByTimeAsync(600)
    const next = held.gains()[1]
    const forged = Buffer.from(tokenLine(7777) + '\n')
    held.deliver(next, { kind: 'grew', identity: '0:0', size: 99_999, bytes: forged, read: forged.length })
    expect(tokens(updates)).toEqual([5])
    await vi.advanceTimersByTimeAsync(600)
    expect(releases).toHaveLength(1)
    src.stop()
  })
})

describe('the offset moves only with an applied answer', () => {
  it('an unanswered job leaves it, and an error answer leaves it; an applied one moves it by the lines used', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const first = metaLine(ID, '/p/demo') + '\n' + tokenLine(5) + '\n'
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    const firstJob = held.gains()[0]
    expect((firstJob.job as { offset: number }).offset).toBe(0)
    // not answered: nothing more is sent, so nothing moves
    await vi.advanceTimersByTimeAsync(3_000)
    expect(held.gains()).toHaveLength(1)
    held.deliver(firstJob, { kind: 'error', name: 'EIO' })
    await vi.advanceTimersByTimeAsync(600)
    expect(held.gains()).toHaveLength(2)
    expect((held.gains()[1].job as { offset: number }).offset).toBe(0) // an error moved nothing
    held.answer(held.gains()[1])
    expect(tokens(updates)).toEqual([5])
    await vi.advanceTimersByTimeAsync(600)
    expect((held.gains()[2].job as { offset: number }).offset).toBe(Buffer.byteLength(first))
    appendFileSync(file, tokenLine(6) + '\n')
    held.answer(held.gains()[2])
    expect(tokens(updates)).toEqual([5, 6])
    src.stop()
  })

  it('a slow answer, then growth, loses and repeats no line', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const six = tokenLine(6) + '\n'
    const held = new Held()
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    const slow = held.gains()[0]
    held.run(slow) // reads the file as it is now
    appendFileSync(file, six) // grows while the answer is on its way
    await vi.advanceTimersByTimeAsync(2_000)
    expect(held.gains()).toHaveLength(1) // one job at a time: nothing else was sent
    held.deliver(slow)
    expect(tokens(updates)).toEqual([5])
    await vi.advanceTimersByTimeAsync(600)
    const next = held.gains()[1]
    held.answer(next)
    expect(next.answer).toMatchObject({ kind: 'grew' })
    expect(Buffer.from((next.answer as { bytes: Buffer }).bytes).toString()).toBe(six) // exactly the lines after the first answer
    expect(tokens(updates)).toEqual([5, 6])
    await vi.advanceTimersByTimeAsync(600)
    held.answer(held.gains()[2])
    expect(held.gains()[2].answer?.kind).toBe('same')
    expect(tokens(updates)).toEqual([5, 6]) // nothing repeated
    src.stop()
  })

  it('a last line that is not finished waits for the rest', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const whole = tokenLine(8)
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'))
    appendFileSync(file, whole.slice(0, 40)) // cut: no newline yet
    const held = new Held()
    const { updates, src } = watch(sessions, ID, held)
    await vi.advanceTimersByTimeAsync(300)
    held.answer(held.gains()[0])
    expect(tokens(updates)).toEqual([])
    appendFileSync(file, whole.slice(40) + '\n')
    await vi.advanceTimersByTimeAsync(600)
    held.answer(held.gains()[1])
    expect(tokens(updates)).toEqual([8])
    src.stop()
  })
})

describe('the allowance mark is asked once per answer that is read', () => {
  it('not by a tick, not for an answer that brings nothing; once for each that brings lines', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const file = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const held = new Held()
    const asked: string[] = []
    const { src } = watch(sessions, ID, held, { allowanceAfter: (p: string) => { asked.push(p); return null } })
    await vi.advanceTimersByTimeAsync(300)
    expect(asked).toHaveLength(0) // a job out is not a read
    held.answer(held.gains()[0])
    expect(asked).toHaveLength(1)
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(500)
      held.answer(held.gains().at(-1)!) // quiet: same
    }
    expect(held.gains().at(-1)!.answer?.kind).toBe('same')
    expect(asked).toHaveLength(1) // today: asked at every one of those polls
    appendFileSync(file, tokenLine(6) + '\n')
    await vi.advanceTimersByTimeAsync(500)
    held.answer(held.gains().at(-1)!)
    expect(asked).toHaveLength(2)
    src.stop()
  })
})

describe('the pick file is looked at by a peek, and read only when it is there', () => {
  function pickFolder(): { dir: string; file: string; made: NonNullable<ReturnType<typeof codexFolderIdentity>> } {
    const dir = mkdtempSync(join(tmpdir(), 'ccc-codex-pick-'))
    pickDirs.push(dir)
    const made = codexFolderIdentity(dir)
    if (!made) throw new Error('the pick folder was not made')
    return { dir, file: join(dir, 'pick.json'), made }
  }

  it('20 ticks with a reader that never answers send ONE peek and make no call on the pick file (today an lstat at every tick)', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    const { file, made } = pickFolder()
    const held = new Held()
    const { src } = watch(sessions, undefined, held, { pickFile: file, pickFolder: made })
    h.watch = true
    await vi.advanceTimersByTimeAsync(5_000)
    h.watch = false
    expect(held.peeks()).toHaveLength(1)
    expect(h.calls.filter((c) => c.path === file)).toEqual([])
    src.stop()
  })

  it('a peek that says it is not there reads nothing; one that says it is there reads it as before, and the decision is taken', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    const rolloutFile = rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    const { file, made } = pickFolder()
    const held = new Held()
    const { claims, updates, src } = watch(sessions, undefined, held, { pickFile: file, pickFolder: made })
    h.watch = true
    await vi.advanceTimersByTimeAsync(300)
    held.answer(held.peeks()[0]) // not there
    await vi.advanceTimersByTimeAsync(300)
    expect(h.calls.filter((c) => c.path === file)).toEqual([])
    expect(claims).toEqual([])
    // The picker writes its decision: the conversation to resume.
    writeFileSync(file, JSON.stringify({ id: ID }))
    const next = held.peeks()[1]
    held.answer(next)
    expect(next.answer).toEqual({ kind: 'peek', exists: true })
    expect(h.calls.filter((c) => c.path === file && c.name === 'openSync')).toHaveLength(1) // readPick's own no-follow open
    await vi.advanceTimersByTimeAsync(600)
    h.watch = false
    expect(src.pick()?.decided).toEqual({ id: ID })
    expect(claims).toEqual([ID])
    held.answer(held.gains()[0])
    expect(tokens(updates)).toEqual([5])
    expect(rolloutFile).toBeTruthy()
    src.stop()
  })

  it('after the claim the pick file is peeked at once at a time too, and a new decision lets the claim go', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(5))
    rollout(sessions, ID2, metaLine(ID2, '/p/demo'), tokenLine(9))
    const { file, made } = pickFolder()
    const held = new Held()
    const { claims, releases, src } = watch(sessions, undefined, held, { pickFile: file, pickFolder: made })
    writeFileSync(file, JSON.stringify({ id: ID }))
    await vi.advanceTimersByTimeAsync(300)
    held.answer(held.peeks()[0])
    await vi.advanceTimersByTimeAsync(600)
    expect(claims).toEqual([ID])
    await vi.advanceTimersByTimeAsync(5_000)
    const peeksOut = held.peeks().length
    // one peek at a time while the claim is held, and none while a peek is out
    expect(held.peeks().filter((p) => p.answer === null).length).toBe(1)
    // the picker decides again
    writeFileSync(file, JSON.stringify({ id: ID2 }))
    for (const p of held.peeks().filter((q) => q.answer === null)) held.answer(p)
    await vi.advanceTimersByTimeAsync(600)
    expect(releases.length).toBe(1)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claims).toEqual([ID, ID2])
    expect(peeksOut).toBeGreaterThan(0)
    src.stop()
  })
})

describe('a picker launch\'s claim search is bounded (FRZ40 pull request 2, 2.1.3-beta.40)', () => {
  // A picker launch has no deadline: it waits for the user, however long that takes. Until now it
  // asked the pick file every 250 ms for as long as the tab lived (14,400 looks an hour, each one a
  // job on the file thread, a tab left on the picker overnight included). Now: full pace for the
  // first 5 minutes (the time a person takes to choose; the claim follows a choice within a quarter
  // of a second), then every 2 seconds (8 times slower; an hour is 1,200 + 1,650 looks, 80 percent
  // fewer than 14,400). A choice made late is still claimed, at most 2 seconds after it is made (the next look) and as the
  // thread answers it.
  // The search ends with the program: stop() clears it, whichever pace it is at.
  const FAST_MS = 5 * 60_000
  function pickFolder(): { dir: string; file: string; made: NonNullable<ReturnType<typeof codexFolderIdentity>> } {
    const dir = mkdtempSync(join(tmpdir(), 'ccc-codex-pick-'))
    pickDirs.push(dir)
    const made = codexFolderIdentity(dir)
    if (!made) throw new Error('the pick folder was not made')
    return { dir, file: join(dir, 'pick.json'), made }
  }
  /** A reader that answers in the same turn from the real file, counting the looks it is asked for. */
  function counting(): FileThreads & { looks: number } {
    const t = {
      looks: 0,
      submit(job: FileJob, done: (a: FileAnswer) => void): boolean {
        if (job.kind === 'peek') t.looks++
        done(runFileJob(job))
        return true
      },
      shutdown(): void { /* nothing runs */ },
    }
    return t
  }

  it('250 ms for the first 5 minutes, then every 2 seconds', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    const { file, made } = pickFolder()
    const threads = counting()
    const { src } = watch(sessions, undefined, threads, { pickFile: file, pickFolder: made })
    await vi.advanceTimersByTimeAsync(FAST_MS)
    const fast = threads.looks
    expect(fast).toBeGreaterThanOrEqual(1195)
    expect(fast).toBeLessThanOrEqual(1205)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    const slow = threads.looks - fast
    expect(slow).toBeGreaterThanOrEqual(298)
    expect(slow).toBeLessThanOrEqual(302)
    src.stop()
  })

  it('a choice made after the slow pace began is still claimed, within 2 seconds of being made', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    const { file, made } = pickFolder()
    const threads = counting()
    const { claims, src } = watch(sessions, undefined, threads, { pickFile: file, pickFolder: made })
    await vi.advanceTimersByTimeAsync(FAST_MS + 20 * 60_000)
    expect(claims).toEqual([])
    rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(7))
    writeFileSync(file, JSON.stringify({ id: ID }))
    await vi.advanceTimersByTimeAsync(2_100)
    expect(claims).toEqual([ID])
    src.stop()
  })

  it('a choice whose look comes back in a later turn is claimed when it comes back, not a pace later (a real thread answers on its own clock)', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    for (const idle of [60_000, FAST_MS + 20 * 60_000]) {
      const { file, made } = pickFolder()
      const held = new Held()
      const { claims, src } = watch(sessions, undefined, held, { pickFile: file, pickFolder: made })
      await vi.advanceTimersByTimeAsync(idle)
      for (const j of held.peeks()) held.answer(j) // looks found nothing there
      rollout(sessions, ID, metaLine(ID, '/p/demo'), tokenLine(7))
      writeFileSync(file, JSON.stringify({ id: ID }))
      await vi.advanceTimersByTimeAsync(2_100) // a tick has asked: one look is out
      const out = held.peeks().filter((j) => j.answer === null)
      expect(out).toHaveLength(1)
      expect(claims).toEqual([])
      held.answer(out[0]) // the thread answers: exists
      expect(claims, 'claimed as the answer arrives').toEqual([ID])
      src.stop()
      claims.length = 0
      rmSync(sessions, { recursive: true, force: true })
      mkdirSync(sessions, { recursive: true })
    }
  })

  it('stop() ends the search at either pace: nothing is asked afterwards', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    for (const stopAt of [60_000, FAST_MS + 60_000]) {
      const { file, made } = pickFolder()
      const threads = counting()
      const { src } = watch(sessions, undefined, threads, { pickFile: file, pickFolder: made })
      await vi.advanceTimersByTimeAsync(stopAt)
      src.stop()
      const at = threads.looks
      await vi.advanceTimersByTimeAsync(30 * 60_000)
      expect(threads.looks).toBe(at)
    }
  })

  it('a launch with no picker is not slowed: its deadline is 30 seconds, as before', async () => {
    vi.useFakeTimers()
    const sessions = realm()
    mkdirSync(sessions, { recursive: true })
    const threads = counting()
    const { updates, src } = watch(sessions, undefined, threads)
    await vi.advanceTimersByTimeAsync(29_000)
    expect(updates).toEqual([])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(updates.some((u) => u.usageUnavailable === 'no-reading')).toBe(true)
    src.stop()
  })
})
