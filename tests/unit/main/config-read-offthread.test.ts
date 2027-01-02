/**
 * The worker thread that reads a kept config file for the outside-change check
 * (FRZ39): the body of config-read-worker.cjs, run for real on files made here, and
 * config-read-offthread.ts, which starts it and turns its one answer into a promise.
 *
 * The test isolation guard refuses a worker thread, so the body runs on this thread
 * with a stand-in for its port (as memory-map-worker.test.ts does), and the wrapper
 * runs with a stand-in for `Worker`. That a read leaves the MAIN thread no open handle,
 * and so cannot lose a save, is config-manager-save-while-checking.test.ts's.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'

const h = vi.hoisted(() => ({
  /** What the next `new Worker` does: given the fake, it drives it. */
  script: null as null | ((w: import('node:events').EventEmitter & { terminated: boolean }) => void),
  throwOnStart: false,
  started: [] as Array<{ source: string; options: { eval?: boolean; workerData?: unknown; env?: unknown } }>,
  fakes: [] as Array<import('node:events').EventEmitter & { terminated: boolean; unrefs: number }>,
}))

vi.mock('node:worker_threads', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:worker_threads')>()
  const { EventEmitter } = await import('node:events')
  class FakeWorker extends EventEmitter {
    terminated = false
    unrefs = 0
    constructor(source: string, options: { eval?: boolean; workerData?: unknown; env?: unknown }) {
      super()
      if (h.throwOnStart) throw new Error('no thread to give')
      h.started.push({ source, options })
      h.fakes.push(this)
      const run = h.script
      if (run) queueMicrotask(() => run(this))
    }
    unref(): void { this.unrefs++ }
    terminate(): Promise<number> { this.terminated = true; return Promise.resolve(0) }
  }
  return { ...real, Worker: FakeWorker, default: { ...real, Worker: FakeWorker } }
})

import { CONFIG_READ_TIMEOUT_MS, CONFIG_READ_WORKER_SOURCE, readTextOffThread } from '../../../src/main/config-read-offthread'

const nodeRequire = createRequire(import.meta.url)

/** The worker's body on this thread: its one answer (or undefined when it posts none). */
function runBody(workerData: unknown): unknown {
  const posted: unknown[] = []
  const fakeRequire = (id: string) =>
    id === 'node:worker_threads' ? { workerData, parentPort: { postMessage: (m: unknown) => posted.push(m) } } : nodeRequire(id)
  new Function('require', CONFIG_READ_WORKER_SOURCE)(fakeRequire)
  expect(posted.length).toBeLessThanOrEqual(1) // exactly one answer, or none
  return posted[0]
}

let dir = ''
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(tmpdir(), 'cfg-read-'))
  h.script = null
  h.throwOnStart = false
  h.started = []
  h.fakes = []
})
afterEach(() => {
  vi.useRealTimers()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the worker body (config-read-worker.cjs)', () => {
  it('answers with the file\'s text, read as utf-8', () => {
    const file = path.join(dir, 'settings.json')
    const text = JSON.stringify({ name: 'caf\u00e9 \u2603', n: 1 }, null, 2)
    fs.writeFileSync(file, text)
    expect(runBody({ file })).toEqual({ ok: true, text })
  })

  it('names the errno of a file that is not there, so the caller can tell gone from unreadable', () => {
    const answer = runBody({ file: path.join(dir, 'missing.json') }) as { ok: boolean; code?: string; message?: string }
    expect(answer.ok).toBe(false)
    expect(answer.code).toBe('ENOENT')
    expect(typeof answer.message).toBe('string')
  })

  it('names the errno of a path that cannot be read as a file (a folder)', () => {
    const answer = runBody({ file: dir }) as { ok: boolean; code?: string }
    expect(answer.ok).toBe(false)
    expect(['EISDIR', 'EPERM', 'EACCES', 'EIO']).toContain(answer.code)
  })

  it('answers not-ok, and reads nothing, when it is given no file or a thing that is not a path', () => {
    expect(runBody({})).toEqual({ ok: false, message: 'no file named' })
    expect(runBody(undefined)).toEqual({ ok: false, message: 'no file named' })
    expect(runBody({ file: 42 })).toEqual({ ok: false, message: 'no file named' })
    expect(runBody({ file: '' })).toEqual({ ok: false, message: 'no file named' })
  })
})

describe('readTextOffThread (config-read-offthread.ts)', () => {
  it('starts one eval worker with the file and an empty environment, and resolves with its text', async () => {
    h.script = (w) => w.emit('message', { ok: true, text: '{"a":1}' })
    await expect(readTextOffThread('/x/settings.json')).resolves.toBe('{"a":1}')
    expect(h.started.length).toBe(1)
    expect(h.started[0].source).toBe(CONFIG_READ_WORKER_SOURCE)
    expect(h.started[0].options).toMatchObject({ eval: true, workerData: { file: '/x/settings.json' }, env: {} })
    expect(h.fakes[0].unrefs).toBe(1) // it never keeps the app alive
  })

  it('rejects with the errno the worker named', async () => {
    h.script = (w) => w.emit('message', { ok: false, code: 'ENOENT', message: 'ENOENT: no such file' })
    await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('takes only an errno-shaped code from the worker: anything else is EWORKER', async () => {
    for (const code of ['enoent', 'x', 'A'.repeat(40), 'E NOENT', 7, null, undefined]) {
      h.script = (w) => w.emit('message', { ok: false, code, message: 'm' })
      await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'EWORKER' })
    }
  })

  it('rejects EWORKER on an answer of a shape it does not know (no text, text that is not a string, nothing)', async () => {
    for (const answer of [{ ok: true }, { ok: true, text: 5 }, { text: 'x' }, 'text', null, 42]) {
      h.script = (w) => w.emit('message', answer)
      await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'EWORKER' })
    }
  })

  it('rejects EWORKER when the worker fails or ends without an answer', async () => {
    h.script = (w) => w.emit('error', new Error('boom'))
    await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'EWORKER' })
    h.script = (w) => w.emit('exit', 1)
    await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'EWORKER' })
  })

  it('rejects EWORKER when no thread can be started, and starts nothing', async () => {
    h.throwOnStart = true
    await expect(readTextOffThread('/x/settings.json')).rejects.toMatchObject({ code: 'EWORKER' })
    expect(h.started).toEqual([])
  })

  it('answers once: an exit that follows the answer changes nothing', async () => {
    h.script = (w) => { w.emit('message', { ok: true, text: 'a' }); w.emit('exit', 0); w.emit('error', new Error('late')) }
    await expect(readTextOffThread('/x/settings.json')).resolves.toBe('a')
  })

  it('ends a worker that does not answer in time, and rejects ETIMEDOUT (a drive that does not answer holds that worker alone)', async () => {
    vi.useFakeTimers()
    h.script = () => { /* never answers */ }
    const p = readTextOffThread('/x/settings.json')
    const settled = expect(p).rejects.toMatchObject({ code: 'ETIMEDOUT' })
    await vi.advanceTimersByTimeAsync(CONFIG_READ_TIMEOUT_MS - 1)
    expect(h.fakes[0].terminated).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await settled
    expect(h.fakes[0].terminated).toBe(true)
  })

  it('an answer in time clears the time-out: nothing is ended afterwards', async () => {
    vi.useFakeTimers()
    h.script = (w) => w.emit('message', { ok: true, text: 'a' })
    await expect(readTextOffThread('/x/settings.json')).resolves.toBe('a')
    await vi.advanceTimersByTimeAsync(CONFIG_READ_TIMEOUT_MS * 2)
    expect(h.fakes[0].terminated).toBe(false)
  })
})
