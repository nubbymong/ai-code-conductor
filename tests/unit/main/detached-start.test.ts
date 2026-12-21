// [host] 2.1.3-beta.42 (WAIT42 PR 5, #823): the start of the update's installer without holding the main process.
//
// The call that holds is the creation of the process itself: the system reads the whole new file before it lets it run, which held the
// main process for 2.1 s (and for up to 5 s no tick) in both real updates measured. detached-start.ts does it on a one-shot worker thread,
// and this file holds the two halves:
//  - the worker's body (detached-start-worker.cjs), run for real on this thread with a stand-in for its port: the program it starts
//    here is a harmless stand-in, this Node itself running a one-line script, never an installer;
//  - the main side (detached-start.ts) with a stand-in for the Worker class (the test isolation guard refuses an eval worker thread):
//    what the worker is given, what it answers, and what the app does with no answer, an error, a worker that failed before it took the
//    start and one that died after.
// What the update does with the outcome (the error box, the latch, the exit that never comes without "started") is update-handlers.test.ts's.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const h = vi.hoisted(() => ({
  made: [] as Array<{ source: unknown; options: Record<string, unknown>; emit: (ev: string, a?: unknown) => void; unrefs: number }>,
  throwOnStart: false,
}))
vi.mock('node:worker_threads', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:worker_threads')>()
  const { EventEmitter: Emitter } = await import('node:events')
  class Worker extends Emitter {
    unrefs = 0
    constructor(source: unknown, options: Record<string, unknown>) {
      super()
      if (h.throwOnStart) throw new Error('no thread to give')
      const rec = { source, options, emit: (ev: string, a?: unknown) => { this.emit(ev, a) }, unrefs: 0 }
      h.made.push(rec)
      this.unref = () => { rec.unrefs++ }
    }
    unref = () => {}
    terminate(): Promise<number> { return Promise.resolve(0) }
  }
  return { ...real, Worker, default: { ...real, Worker } }
})

import { DETACHED_START_LIMIT_MS, DETACHED_START_WORKER_SOURCE, startDetached } from '../../../src/main/detached-start'

const nodeRequire = createRequire(import.meta.url)
let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ccc-detached-start-'))
  h.made = []
  h.throwOnStart = false
})
afterEach(() => {
  vi.useRealTimers()
  delete process.env.CCC_DETACHED_PROBE
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

// ── The body of the worker ──────────────────────────────────────────────────

interface Call { file: string; args: string[]; options: Record<string, unknown>; postedBefore: string[] }

/** The worker's text as the worker runs it, on this thread: `workerData` and `parentPort` are the stand-in's. `cp` stands in for child_process. */
function runBody(workerData: unknown, cp?: (calls: Call[], posted: unknown[]) => unknown) {
  const posted: Array<{ at?: string; [k: string]: unknown }> = []
  const calls: Call[] = []
  let closed = false
  const parentPort = { postMessage: (m: { at?: string }) => { posted.push(m) }, close: () => { closed = true } }
  const stand = cp ? cp(calls, posted) : undefined
  const fakeRequire = (id: string) => {
    if (id === 'node:worker_threads') return { workerData, parentPort }
    if (id === 'node:child_process' && stand) return stand
    return nodeRequire(id)
  }
  new Function('require', DETACHED_START_WORKER_SOURCE)(fakeRequire)
  return { posted, calls, closed: () => closed }
}

/** A child_process whose spawn records what it is called with and what had been posted by then, and gives back a child that `script` drives. */
const fakeProcess = (script: (child: EventEmitter & { unref: () => void }) => void, unrefs: { n: number } = { n: 0 }) => (calls: Call[], posted: unknown[]) => ({
  spawn: (file: string, args: string[], options: Record<string, unknown>) => {
    calls.push({ file, args, options, postedBefore: posted.map((m) => String((m as { at?: string }).at)) })
    const child = new EventEmitter() as EventEmitter & { unref: () => void }
    child.unref = () => { unrefs.n++ }
    script(child)
    return child
  },
})

describe('the worker body (detached-start-worker.cjs)', () => {
  it('says taken right before the call, starts the program detached with no shell and nothing attached, and says started once it has started', () => {
    const unrefs = { n: 0 }
    const run = runBody({ file: 'C:/stage/Setup.exe', args: ['--one', '--two'] }, fakeProcess((child) => { queueMicrotask(() => child.emit('spawn')) }, unrefs))
    expect(run.calls).toHaveLength(1)
    expect(run.calls[0].file).toBe('C:/stage/Setup.exe')
    expect(run.calls[0].args).toEqual(['--one', '--two'])
    expect(run.calls[0].options).toMatchObject({ detached: true, stdio: 'ignore' })
    expect(run.calls[0].options.shell).toBeUndefined()
    // taken is told BEFORE the call, so a thread that dies in it is known to have been in it
    expect(run.calls[0].postedBefore).toEqual(['taken'])
    return Promise.resolve().then(() => {
      expect(run.posted).toEqual([{ at: 'taken' }, { at: 'started' }])
      expect(unrefs.n).toBe(1)
      expect(run.closed()).toBe(true)
    })
  })

  it('an error of the start comes back as it is today: its code and its text, once, and the child is let go', () => {
    const unrefs = { n: 0 }
    const run = runBody({ file: 'C:/stage/Setup.exe', args: [] }, fakeProcess((child) => {
      queueMicrotask(() => { child.emit('error', Object.assign(new Error('spawn C:/stage/Setup.exe EACCES'), { code: 'EACCES' })); child.emit('spawn') })
    }, unrefs))
    return Promise.resolve().then(() => {
      expect(run.posted).toEqual([{ at: 'taken' }, { at: 'error', code: 'EACCES', message: 'spawn C:/stage/Setup.exe EACCES' }])
      expect(unrefs.n).toBe(1)
    })
  })

  it('a start that throws at once is the same error, told once', () => {
    const run = runBody({ file: 'C:/stage/Setup.exe', args: [] }, () => ({ spawn: () => { throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' }) } }))
    expect(run.posted).toEqual([{ at: 'taken' }, { at: 'error', code: 'UNKNOWN', message: 'spawn UNKNOWN' }])
  })

  it('starts a real program, which is this Node itself, and answers started', async () => {
    const out = join(dir, 'ran.txt')
    const run = runBody({ file: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(out)}, 'ran')`] })
    await vi.waitFor(() => expect(run.posted.map((m) => m.at)).toEqual(['taken', 'started']), { timeout: 10_000 })
    await vi.waitFor(() => expect(existsSync(out)).toBe(true), { timeout: 10_000 })
  }, 20_000)

  it('a real program that is not there is an ENOENT error with its text, as the start reports it today', async () => {
    const run = runBody({ file: join(dir, 'no-such-setup.exe'), args: [] })
    await vi.waitFor(() => expect(run.posted.map((m) => m.at)).toEqual(['taken', 'error']), { timeout: 10_000 })
    expect(run.posted[1].code).toBe('ENOENT')
    expect(String(run.posted[1].message)).toMatch(/ENOENT/)
  }, 20_000)

  it('the program gets the environment of the app (a Setup without its temp folder would not start), not an empty one', async () => {
    process.env.CCC_DETACHED_PROBE = 'from-the-app'
    const out = join(dir, 'probe.txt')
    runBody({ file: process.execPath, args: ['-e', `require('fs').writeFileSync(${JSON.stringify(out)}, process.env.CCC_DETACHED_PROBE || 'missing')`] })
    await vi.waitFor(() => expect(existsSync(out) && readFileSync(out, 'utf8')).toBe('from-the-app'), { timeout: 10_000 })
  }, 20_000)

  it('hands the call the whole environment it runs with, as the option the start reads', () => {
    const run = runBody({ file: 'C:/stage/Setup.exe', args: [] }, fakeProcess(() => {}))
    expect(run.calls[0].options.env).toBe(process.env)
  })

  it('a program or arguments that are not strings of main are refused before any call: nothing is started', () => {
    for (const data of [undefined, null, {}, { file: '', args: [] }, { file: 7, args: [] }, { file: 'x', args: 'a' }, { file: 'x', args: [1] }, { file: 'x' }]) {
      const run = runBody(data, fakeProcess(() => {}))
      expect(run.calls, JSON.stringify(data)).toHaveLength(0)
      expect(run.posted.map((m) => m.at), JSON.stringify(data)).toEqual(['error'])
    }
  })

  it('takes nothing from anyone: it listens for no message and reads no command line, so the path and the arguments come from the worker data main made it with', () => {
    expect(DETACHED_START_WORKER_SOURCE).not.toMatch(/parentPort\s*\.\s*on\s*\(/)
    expect(DETACHED_START_WORKER_SOURCE).not.toMatch(/\.on\(\s*['"]message['"]/)
    expect(DETACHED_START_WORKER_SOURCE).not.toMatch(/process\s*\.\s*argv/)
    expect(DETACHED_START_WORKER_SOURCE).not.toMatch(/shell\s*:\s*true/)
    expect(DETACHED_START_WORKER_SOURCE).not.toMatch(/\b(?:exec|execFile|execSync|spawnSync)\b/)
  })
})

// ── The main side ───────────────────────────────────────────────────────────

const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(0) }

describe('the main side (detached-start.ts)', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('makes one worker from the worker text with the program and the arguments main gives it, the environment of the app, and lets it go (it never keeps the app up)', () => {
    startDetached('C:/stage/Setup.exe', ['--a', '--b'], { startHere: vi.fn() })
    expect(h.made).toHaveLength(1)
    expect(h.made[0].source).toBe(DETACHED_START_WORKER_SOURCE)
    expect(h.made[0].options.eval).toBe(true)
    expect(h.made[0].options.workerData).toEqual({ file: 'C:/stage/Setup.exe', args: ['--a', '--b'] })
    expect(h.made[0].options.env).toBe(process.env)
    expect(h.made[0].unrefs).toBe(1)
  })

  it('started: the start resolves, and what is over says started', async () => {
    const start = startDetached('C:/stage/Setup.exe', [], { startHere: vi.fn() })
    h.made[0].emit('message', { at: 'taken' })
    h.made[0].emit('message', { at: 'started' })
    await expect(start.result).resolves.toBeUndefined()
    await expect(start.over).resolves.toBe('started')
    expect(start.isOver()).toBe(true)
  })

  it('an error of the worker is the start\'s error: its text and its code, at once, and no start is made here', async () => {
    const startHere = vi.fn()
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    start.result.catch(() => {})
    h.made[0].emit('message', { at: 'taken' })
    h.made[0].emit('message', { at: 'error', code: 'EACCES', message: 'spawn EACCES' })
    await expect(start.result).rejects.toMatchObject({ message: 'spawn EACCES', code: 'EACCES' })
    await expect(start.over).resolves.toBe('error')
    expect(startHere).not.toHaveBeenCalled()
  })

  it('A WORKER THAT NEVER ANSWERS: at 30 s the start is still waited for and nothing is started here; at 2 minutes it fails, with what is over still pending', async () => {
    const startHere = vi.fn()
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    let outcome = 'pending'
    start.result.then(() => { outcome = 'started' }, () => { outcome = 'failed' })
    h.made[0].emit('message', { at: 'taken' })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(outcome).toBe('pending')
    await vi.advanceTimersByTimeAsync(DETACHED_START_LIMIT_MS - 30_000 - 1)
    expect(outcome).toBe('pending')
    await vi.advanceTimersByTimeAsync(1)
    expect(outcome).toBe('failed')
    await expect(start.result).rejects.toThrow(/did not answer/i)
    expect(start.isOver()).toBe(false)
    expect(startHere).not.toHaveBeenCalled()
    expect(DETACHED_START_LIMIT_MS).toBe(120_000)
  })

  it('a started that comes after the limit is told in what is over, and the start has already failed (it is not started twice, and not answered twice)', async () => {
    const start = startDetached('C:/stage/Setup.exe', [], { startHere: vi.fn() })
    start.result.catch(() => {})
    h.made[0].emit('message', { at: 'taken' })
    await vi.advanceTimersByTimeAsync(DETACHED_START_LIMIT_MS)
    await expect(start.result).rejects.toThrow()
    h.made[0].emit('message', { at: 'started' })
    await expect(start.over).resolves.toBe('started')
  })

  it('a worker that fails before it took the start (an error, then its end, with no word) falls back to the start made here, once', async () => {
    const startHere = vi.fn(() => Promise.resolve())
    const start = startDetached('C:/stage/Setup.exe', ['--x'], { startHere })
    h.made[0].emit('error', new Error('the worker failed to load'))
    h.made[0].emit('exit', 1)
    await expect(start.result).resolves.toBeUndefined()
    expect(startHere).toHaveBeenCalledTimes(1)
    expect(startHere).toHaveBeenCalledWith('C:/stage/Setup.exe', ['--x'])
    await expect(start.over).resolves.toBe('here')
  })

  it('a worker that cannot be made falls back the same way, and the error of that start is the start\'s error', async () => {
    h.throwOnStart = true
    const startHere = vi.fn(() => Promise.reject(Object.assign(new Error('spawn EACCES'), { code: 'EACCES' })))
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    await expect(start.result).rejects.toMatchObject({ message: 'spawn EACCES' })
    expect(startHere).toHaveBeenCalledTimes(1)
    await expect(start.over).resolves.toBe('here')
  })

  it('a worker that dies AFTER it took the start does not fall back: that would be a second start. It is no answer, and what is over says gone', async () => {
    const startHere = vi.fn()
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    let outcome = 'pending'
    start.result.then(() => { outcome = 'started' }, () => { outcome = 'failed' })
    h.made[0].emit('message', { at: 'taken' })
    h.made[0].emit('error', new Error('the thread crashed in the call'))
    h.made[0].emit('exit', 1)
    await flush()
    expect(startHere).not.toHaveBeenCalled()
    expect(outcome).toBe('pending')
    await expect(start.over).resolves.toBe('gone')
    await vi.advanceTimersByTimeAsync(DETACHED_START_LIMIT_MS)
    expect(outcome).toBe('failed')
    expect(startHere).not.toHaveBeenCalled()
  })

  it('a worker that ends with no word AFTER the limit failed the start: nothing was taken, so nothing holds the latch any more and nothing is started here', async () => {
    const startHere = vi.fn()
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    start.result.catch(() => {})
    await vi.advanceTimersByTimeAsync(DETACHED_START_LIMIT_MS)
    await expect(start.result).rejects.toThrow()
    // The start has failed (the error box is shown) but the thread has not said its last word: what is over is still pending.
    expect(start.isOver()).toBe(false)
    h.made[0].emit('exit', 1)
    await expect(start.over).resolves.toBe('gone')
    expect(start.isOver()).toBe(true)
    expect(startHere).not.toHaveBeenCalled()
  })

  it('a worker that ends with no word BEFORE the limit and before it took the start is still the fallback, as it was (the limit has not failed anything yet)', async () => {
    const startHere = vi.fn(() => Promise.resolve())
    const start = startDetached('C:/stage/Setup.exe', [], { startHere })
    await vi.advanceTimersByTimeAsync(5_000)
    h.made[0].emit('exit', 1)
    await expect(start.result).resolves.toBeUndefined()
    await expect(start.over).resolves.toBe('here')
    expect(startHere).toHaveBeenCalledTimes(1)
  })

  it('a word of another shape is no answer: only the closed words count', async () => {
    const start = startDetached('C:/stage/Setup.exe', [], { startHere: vi.fn() })
    let outcome = 'pending'
    start.result.then(() => { outcome = 'started' }, () => { outcome = 'failed' })
    for (const m of ['started', 7, null, {}, { at: 'done' }, { at: 'started', extra: 1 }, { at: 'error', message: 5 }, { at: 5 }, []]) h.made[0].emit('message', m)
    await flush()
    expect(outcome).toBe('pending')
  })

  it('MAIN\'S TIMERS RUN while the start is under way: a start that takes 2 s holds nothing here, and a timer made at the same time fires on its time', async () => {
    const start = startDetached('C:/stage/Setup.exe', [], { startHere: vi.fn() })
    let ticks = 0
    const timer = setInterval(() => { ticks++ }, 100)
    h.made[0].emit('message', { at: 'taken' })
    setTimeout(() => { h.made[0].emit('message', { at: 'started' }) }, 2_000)
    let outcome = 'pending'
    start.result.then(() => { outcome = 'started' })
    await vi.advanceTimersByTimeAsync(1_999)
    expect(outcome).toBe('pending')
    expect(ticks).toBe(19)
    await vi.advanceTimersByTimeAsync(1)
    expect(outcome).toBe('started')
    expect(ticks).toBe(20)
    clearInterval(timer)
  })

  it('there is no start of a program on this thread but the fallback: the module calls spawn nowhere else, and never a synchronous one', async () => {
    const { readFileSync: read } = await import('node:fs')
    const text = read(join(__dirname, '../../../src/main/detached-start.ts'), 'utf8')
    expect(text).not.toMatch(/\b(?:spawnSync|execSync|execFileSync|exec|execFile)\s*\(/)
    expect(text.match(/\bspawn\s*\(/g) ?? []).toHaveLength(1)
  })
})
