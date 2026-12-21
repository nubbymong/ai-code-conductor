/**
 * WAIT42 PR 4 (#823): `busy` must LEAVE the worker before the synchronous block it announces, not after it.
 *
 * A worker is one thread. A job such as the compaction holds it for minutes, and nothing else it posts can leave until the
 * block ends. If `busy` were queued behind the block, main would meet the silence with no word of it and name the
 * process as not answering for exactly the work it announced. So the helper posts `busy`, and the pipe must carry it out
 * at once.
 *
 * Here the real helper (`src/main/logging/worker-job.ts`) is compiled and run in a real thread (worker_threads) with a
 * short real spin, and the main thread stamps when each word ARRIVES. Electron's utilityProcess pipe (`parentPort`) is a
 * different pipe and cannot be driven here (native tests and Electron are CI-only on this PC); this proves the helper
 * posts first and that nothing in it defers the post. The same property on the utilityProcess pipe is read by the live
 * run on CI and, if a system failed it, the fix is to start the job one loop turn later.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { transformSync } from 'esbuild'

const SPIN_MS = 300

function compiledHelper(): string {
  const src = readFileSync(join(process.cwd(), 'src/main/logging/worker-job.ts'), 'utf8')
  return transformSync(src, { loader: 'ts', format: 'cjs' }).code
}

interface Arrival { type: string; job?: string; arrivedAt: number; endStamp?: number }

function run(spinInside: boolean, throws: boolean): Promise<Arrival[]> {
  const code = `
    const { parentPort } = require('node:worker_threads')
    const exports_ = {}
    ;(function (exports, module) { ${compiledHelper()} })(exports_, { exports: exports_ })
    const job = exports_.createJobRunner((m) => parentPort.postMessage(m))
    const spin = (ms) => { const end = Date.now() + ms; while (Date.now() < end) { /* a synchronous block */ } }
    try {
      job('compaction', 600000, () => { ${spinInside ? 'spin(' + SPIN_MS + ')' : ''}; ${throws ? "throw new Error('boom')" : ''} })
    } catch (e) { /* the job's own failure is the worker's to handle */ }
    parentPort.postMessage({ type: 'end', endStamp: Date.now() })
  `
  return new Promise((resolve, reject) => {
    const seen: Arrival[] = []
    const w = new Worker(code, { eval: true })
    w.on('message', (m: { type: string; job?: string; endStamp?: number }) => {
      seen.push({ ...m, arrivedAt: Date.now() })
      if (m.type === 'end') { void w.terminate(); resolve(seen) }
    })
    w.on('error', reject)
  })
}

describe('the job helper posts busy before the block it announces', () => {
  it('busy arrives while the synchronous block is still running, and done only after it', async () => {
    const seen = await run(true, false)
    const busy = seen.find((m) => m.type === 'busy')!
    const done = seen.find((m) => m.type === 'done')!
    const end = seen.find((m) => m.type === 'end')!
    expect(busy).toMatchObject({ job: 'compaction' })
    expect(done).toMatchObject({ job: 'compaction' })
    // the block lasted SPIN_MS; busy was in main's hands well before it ended
    expect(busy.arrivedAt).toBeLessThan(end.endStamp! - SPIN_MS / 2)
    expect(done.arrivedAt).toBeGreaterThanOrEqual(busy.arrivedAt)
  })

  it('a job that throws is done as well, and its error leaves the helper', async () => {
    const seen = await run(false, true)
    expect(seen.map((m) => m.type)).toEqual(['busy', 'done', 'end'])
  })
})
