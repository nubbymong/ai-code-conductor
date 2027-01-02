// HOST QUARANTINE: starts a real program (this Node itself, running a one-line script that writes a file) through the update installer's worker body, and one that is not there. [CI] [VM] only -- never run on the owner's machine.
//
// 2.1.3-beta.42 (WAIT42 PR 5, #823): the three cases of detached-start.test.ts that start a real program, kept apart from the host-safe ones. The
// worker body (detached-start-worker.cjs) is run on this thread with a stand-in for its port, and its own `require('node:child_process')` is the real
// one, so what it starts is a real detached process: this Node, running a one-line script, never an installer. The ones that need no program
// (what is said and in what order, the errors, what is refused before any call) are detached-start.test.ts's and run anywhere.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { createRequire } from 'node:module'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DETACHED_START_WORKER_SOURCE } from '../../../src/main/detached-start'

const nodeRequire = createRequire(import.meta.url)
let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ccc-detached-start-')) })
afterEach(() => {
  delete process.env.CCC_DETACHED_PROBE
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

/** The worker's text as the worker runs it, on this thread: `workerData` and `parentPort` are the stand-in's; child_process is the real one. */
function runBody(workerData: unknown) {
  const posted: Array<{ at?: string; [k: string]: unknown }> = []
  const parentPort = { postMessage: (m: { at?: string }) => { posted.push(m) }, close: () => {} }
  const fakeRequire = (id: string) => (id === 'node:worker_threads' ? { workerData, parentPort } : nodeRequire(id))
  new Function('require', DETACHED_START_WORKER_SOURCE)(fakeRequire)
  return { posted }
}

describe('the worker body (detached-start-worker.cjs), with a real program', () => {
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

})
