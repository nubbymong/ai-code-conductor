/**
 * FRZ39 review finding: a settings SAVE that lands while the outside-change check
 * is reading settings.json must not be lost.
 *
 * The hazard, on Windows (measured on NTFS and on ReFS, Node 24): a rename over a
 * file that has ANY open handle fails with EPERM, and the app's own save
 * (atomic-write.ts) is a synchronous stage-then-rename whose retries wait with the
 * main thread BLOCKED. fs.promises.readFile opens, reads and closes in separate
 * turns of the event loop, so the main thread's own handle stays open between
 * them, can never close while the save waits, and every retry fails: the save is
 * lost (150 of 150 first attempts in the reviewer's run). The check therefore reads
 * on a worker thread (config-read-worker.cjs), where the file is opened, read and
 * closed inside one synchronous call, and the main thread holds no handle at any
 * time.
 *
 * This test drives the REAL config-manager over a real folder with the REAL atomic
 * writer, and starts the check the way a read does. Each round it lets the check
 * get as far as k turns of the event loop (k = 0 to 7), blocks the main thread for
 * a few milliseconds as a save's rename retry does, and then saves. With the read
 * through fs.promises.readFile (the mutation that was run to see this go red) the
 * saves of the middle rounds are lost on Windows; with the worker every one lands.
 *
 * The test isolation guard refuses a worker thread, so the worker (its own text,
 * config-read-worker.cjs, unchanged) runs in a child process, which is likewise a
 * separate thread of control reading the file in one synchronous call. That is the
 * property under test: the reading side holds a handle only while it runs, never
 * while the main thread is blocked. Nothing outside a temp folder is touched.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { join } from 'path'
import { tmpdir } from 'os'

vi.mock('node:worker_threads', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:worker_threads')>()
  const { EventEmitter } = await import('node:events')
  const { spawn } = await import('node:child_process')
  // The worker's body, run as a script: `require('node:worker_threads')` answers with
  // the request and a port that prints the one answer.
  const RUNNER = [
    "const fake = (id) => id === 'node:worker_threads'",
    "  ? { workerData: JSON.parse(process.env.CFG_WORKER_DATA), parentPort: { postMessage: (m) => process.stdout.write(JSON.stringify(m)) } }",
    '  : require(id)',
    "new Function('require', process.env.CFG_WORKER_SOURCE)(fake)",
  ].join('\n')
  class ChildAsWorker extends EventEmitter {
    private readonly child
    constructor(source: string, opts: { workerData: unknown }) {
      super()
      this.child = spawn(process.execPath, ['-e', RUNNER], {
        env: { ...process.env, CFG_WORKER_SOURCE: source, CFG_WORKER_DATA: JSON.stringify(opts.workerData) },
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      })
      let out = ''
      this.child.stdout.on('data', (d: Buffer) => { out += d.toString('utf8') })
      this.child.once('error', (e: Error) => this.emit('error', e))
      this.child.once('close', () => {
        try { this.emit('message', JSON.parse(out)) } catch { /* no answer: the exit below says so */ }
        this.emit('exit', 0)
      })
    }
    unref(): void { this.child.unref() }
    terminate(): Promise<number> { this.child.kill(); return Promise.resolve(0) }
  }
  return { ...real, Worker: ChildAsWorker, default: { ...real, Worker: ChildAsWorker } }
})

// account-profiles' write helper is the REAL atomic writer here (no ACL hardening, which a
// unit test must not do): stage, then rename with the retry that blocks the main thread.
vi.mock('../../src/main/account-profiles', async () => {
  const fs = await vi.importActual<typeof import('fs')>('fs')
  const { atomicWriteFileSync } = await vi.importActual<typeof import('../../src/main/atomic-write')>('../../src/main/atomic-write')
  return {
    atomicWriteSecure: (file: string, data: string) => atomicWriteFileSync(file, data),
    mkdirSecure: (dir: string) => { fs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    hardenCredentialDirForWrite: () => true,
    hardenCredentialFile: () => {},
  }
})

import { getResourcesDirectory } from '../../src/main/ipc/setup-handlers'
import { KEPT_CHECK_EVERY_MS } from '../../src/main/config-kept'
import { readConfig, writeConfig } from '../../src/main/config-manager'

const realFs = await vi.importActual<typeof import('fs')>('fs')
const T0 = 5_000_000_000_000
const roots: string[] = []

afterEach(() => {
  vi.useRealTimers()
  for (const r of roots.splice(0)) { try { realFs.rmSync(r, { recursive: true, force: true }) } catch { /* swept with the worker's temp root */ } }
})

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Block this thread, as a save's rename retry does while it waits. */
function blockFor(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

describe('a save made while the outside-change check is reading', () => {
  it('lands, whatever turn of the check it meets, and the file holds it', async () => {
    const root = realFs.mkdtempSync(join(tmpdir(), 'kept-save-'))
    roots.push(root)
    realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
    const file = join(root, 'CONFIG', 'settings.json')
    vi.mocked(getResourcesDirectory).mockReturnValue(root)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)

    const lost: string[] = []
    let round = 0
    for (let rep = 0; rep < 2; rep++) {
      for (let turns = 0; turns <= 7; turns++, round++) {
        // The app's own save, then a moment for the stat that names its time and size.
        if (!writeConfig('settings', { round, own: true })) lost.push(`round ${round}, its own save before the check`)
        await sleep(25)
        // Somebody else changes the file (a longer text: the size moves whatever the clock does).
        realFs.writeFileSync(file, JSON.stringify({ round, outside: 'x'.repeat(10 + round) }))
        vi.setSystemTime(Date.now() + KEPT_CHECK_EVERY_MS + 1)
        readConfig('settings') // answers from memory and starts the check: stat, then the read
        for (let t = 0; t < turns; t++) await new Promise((r) => setImmediate(r))
        blockFor(3) // the main thread waits, as the rename retry of a save does
        const saved = { round, save: 'while the check reads', turns }
        if (!writeConfig('settings', saved)) lost.push(`round ${round} (after ${turns} turns)`)
        else expect(JSON.parse(realFs.readFileSync(file, 'utf-8'))).toEqual(saved)
      }
    }
    await sleep(600) // the reads the saves overtook finish, and are dropped
    expect(lost).toEqual([])
    expect(round).toBe(16)
  }, 60_000)

  it('and a change made outside is still read, on the worker, when no save overtakes it', async () => {
    const root = realFs.mkdtempSync(join(tmpdir(), 'kept-read-'))
    roots.push(root)
    realFs.mkdirSync(join(root, 'CONFIG'), { recursive: true })
    const file = join(root, 'CONFIG', 'settings.json')
    vi.mocked(getResourcesDirectory).mockReturnValue(root)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    expect(writeConfig('settings', { n: 1 })).toBe(true)
    await sleep(25)
    realFs.writeFileSync(file, JSON.stringify({ n: 2, longer: 'than before' }))
    vi.setSystemTime(Date.now() + KEPT_CHECK_EVERY_MS + 1)
    expect(readConfig('settings')).toEqual({ n: 1 }) // asked: answered from memory
    // A child process stands in for the worker thread, and under load (a full guard run) its start can take seconds.
    for (let i = 0; i < 400 && (readConfig('settings') as { n: number }).n !== 2; i++) await sleep(50)
    expect(readConfig('settings')).toEqual({ n: 2, longer: 'than before' })
  }, 40_000)
})
