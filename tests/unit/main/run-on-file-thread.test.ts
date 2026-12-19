/**
 * A program started from the file thread, so the start is not made on the main thread (FRZ40 pull request 2,
 * 2.1.3-beta.40).
 *
 * The measure behind it: one start of the access-list program, as execFile returns (the process is made on the
 * thread that calls it), took 8.4 ms in the middle on a Windows 2025 runner (6.7 to 10.4, 21 runs) and 13.1 ms on
 * an arm one (12.3 to 13.8). Over the 2 ms the plan set, so the start goes to the file thread
 * (src/main/file-thread-worker.cjs, job `run`, on a thread of its own per drive).
 *
 * startProgramOnFileThread asks the file thread for one run and answers a promise of { code, stdout } as
 * execFile's callback would have given them. When the thread could not take the run (it was refused, the path is
 * not absolute) it answers null AT ONCE, not a promise: nothing was started, and the caller goes on in the same
 * turn with its own start, as it always did (the off-thread hardening tests hold the caller to that turn). A run
 * that was taken and has not answered within its time limit and a margin is answered as one that did not end
 * (code null), never started a second time.
 *
 * The thread here is a stand-in the test holds. No program is started and none is named by its real name.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { join, resolve } from 'node:path'
import { startProgramOnFileThread, RUN_ANSWER_MARGIN_MS, RUN_QUEUE_WAIT_MS } from '../../../src/main/run-on-file-thread'
import type { FileAnswer, FileJob, FileThreads } from '../../../src/main/file-thread'

afterEach(() => { vi.useRealTimers() })

type Sent = { job: Extract<FileJob, { kind: 'run' }>; done: (a: FileAnswer) => void }
function held(refuse = false): FileThreads & { sent: Sent[] } {
  const t = {
    sent: [] as Sent[],
    submit(job: FileJob, done: (a: FileAnswer) => void): boolean {
      if (refuse) return false
      if (job.kind === 'run') t.sent.push({ job, done })
      return true
    },
    shutdown(): void { /* nothing runs */ },
  }
  return t
}
const TOOL = resolve(join('system', 'tool.exe'))
const AT = resolve(join('folder', 'x'))
const base = { program: TOOL, args: ['/a', 'b c'], at: AT, timeoutMs: 5000, capture: null as null | 'utf8' | 'latin1' }
/** The promise of a run that the thread took (fails the test when it was not). */
function taken(p: ReturnType<typeof startProgramOnFileThread>): NonNullable<typeof p> {
  expect(p, 'the thread took the run').not.toBeNull()
  return p!
}

describe('startProgramOnFileThread', () => {
  it('sends one run job with the program, its arguments, the path the lane is chosen by, the time limit and the environment', async () => {
    const t = held()
    const before = Date.now()
    const p = taken(startProgramOnFileThread({ ...base, env: { SystemRoot: 'C:\\Windows', Odd: 'x' }, threads: () => t }))
    expect(t.sent).toHaveLength(1)
    const { notAfter, ...rest } = t.sent[0].job
    expect(rest).toEqual({ kind: 'run', file: AT, program: TOOL, args: ['/a', 'b c'], timeoutMs: 5000, capture: null, env: { SystemRoot: 'C:\\Windows', Odd: 'x' } })
    // The latest time the run may START: the time of the send and the wait the caller allows for the runs ahead of it.
    expect(notAfter).toBeGreaterThanOrEqual(before + RUN_QUEUE_WAIT_MS)
    expect(notAfter).toBeLessThanOrEqual(Date.now() + RUN_QUEUE_WAIT_MS)
    t.sent[0].done({ kind: 'ran', code: 0, text: '' })
    await expect(p).resolves.toEqual({ code: 0, stdout: '' })
  })

  it('answers the exit code and what the program wrote, when asked to capture it', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, capture: 'latin1', env: {}, threads: () => t }))
    expect(t.sent[0].job.capture).toBe('latin1')
    t.sent[0].done({ kind: 'ran', code: 3, text: 'one line' })
    await expect(p).resolves.toEqual({ code: 3, stdout: 'one line' })
  })

  it('a run that did not end on its own (killed on the limit, never started) is code null', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    t.sent[0].done({ kind: 'ran', code: null, text: '' })
    await expect(p).resolves.toEqual({ code: null, stdout: '' })
  })

  it('a run that was NOT taken (a path that is not absolute, a thread that refuses or throws) answers null at once, not a promise, and nothing is sent', () => {
    const t = held()
    expect(startProgramOnFileThread({ ...base, at: 'relative\\x', env: {}, threads: () => t })).toBeNull()
    expect(startProgramOnFileThread({ ...base, program: 'tool.exe', env: {}, threads: () => t })).toBeNull()
    expect(t.sent).toEqual([])
    expect(startProgramOnFileThread({ ...base, env: {}, threads: () => held(true) })).toBeNull()
    const thrower: FileThreads = { submit: () => { throw new Error('gone') }, shutdown: () => {} }
    expect(startProgramOnFileThread({ ...base, env: {}, threads: () => thrower })).toBeNull()
  })

  it('a thread that failed with the run out (EWORKER) gives null from the promise: the caller starts the program itself', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    t.sent[0].done({ kind: 'error', name: 'EWORKER' })
    await expect(p).resolves.toBeNull()
  })

  it('an error the job itself answered (the arguments were not accepted) is a run that did not end, not a reason to start it here', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    t.sent[0].done({ kind: 'error', name: 'EINVAL' })
    await expect(p).resolves.toEqual({ code: null, stdout: '' })
  })

  it('an answer in a shape not known is a run that did not end', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    t.sent[0].done({ kind: 'peek', exists: true })
    await expect(p).resolves.toEqual({ code: null, stdout: '' })
  })

  it('a thread that never answers (a drive that does not) ends the wait at the time limit and a margin, and a late answer changes nothing', async () => {
    vi.useFakeTimers()
    const t = held()
    let result: unknown = 'pending'
    void taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t })).then((r) => { result = r })
    // The wait counts from the send: what the runs ahead of it may take, its own limit, and a margin.
    await vi.advanceTimersByTimeAsync(RUN_QUEUE_WAIT_MS + base.timeoutMs + RUN_ANSWER_MARGIN_MS - 1)
    expect(result).toBe('pending')
    await vi.advanceTimersByTimeAsync(2)
    expect(result).toEqual({ code: null, stdout: '' })
    expect(t.sent).toHaveLength(1) // not started a second time
    t.sent[0].done({ kind: 'ran', code: 0, text: '' })
    expect(result).toEqual({ code: null, stdout: '' })
  })

  it('a run that waited behind a slow one is never started once its caller has given it up: the job\'s own latest start is before the caller\'s give-up by the run\'s limit', async () => {
    vi.useFakeTimers()
    const t = held()
    let result: unknown = 'pending'
    void taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t })).then((r) => { result = r })
    const { notAfter } = t.sent[0].job
    const sentAt = Date.now()
    // The caller gives up at notAfter + timeoutMs + margin. A run that STARTS by notAfter has ended by
    // notAfter + timeoutMs (its own limit counts from its start), so the caller never gives up on a run
    // that is still going, and no run starts after the caller is gone.
    expect(notAfter - sentAt).toBe(RUN_QUEUE_WAIT_MS)
    await vi.advanceTimersByTimeAsync(notAfter - sentAt + base.timeoutMs + RUN_ANSWER_MARGIN_MS + 1)
    expect(result).toEqual({ code: null, stdout: '' })
    expect(Date.now()).toBeGreaterThan(notAfter) // the thread's own check refuses a start now (file-thread.test.ts)
  })

  it('an answer in the same turn as the send (an in-process reader) is taken, and leaves no timer running', async () => {
    vi.useFakeTimers()
    const t: FileThreads = { submit: (_job, done) => { done({ kind: 'ran', code: 0, text: '' }); return true }, shutdown: () => {} }
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    await expect(p).resolves.toEqual({ code: 0, stdout: '' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the wait ends with the answer: no timer is left running', async () => {
    vi.useFakeTimers()
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, env: {}, threads: () => t }))
    t.sent[0].done({ kind: 'ran', code: 0, text: '' })
    await p
    expect(vi.getTimerCount()).toBe(0)
  })

  it('the environment is the process\'s own, as execFile would have given it, when none is passed: text values only', async () => {
    const t = held()
    const p = taken(startProgramOnFileThread({ ...base, threads: () => t }))
    const env = t.sent[0].job.env
    expect(typeof env).toBe('object')
    for (const v of Object.values(env)) expect(typeof v).toBe('string')
    expect(env.PATH ?? env.Path ?? '').toBe(process.env.PATH ?? process.env.Path ?? '')
    t.sent[0].done({ kind: 'ran', code: 0, text: '' })
    await p
  })
})
