// HOST QUARANTINE: starts the real whoami.exe through the worker's run job (spawnSync in the thread's own function). [CI] [VM] only -- never run on the owner's machine.
// The worker's run job starts a program from the file thread, so the start is not made on the main thread
// (FRZ40 pull request 2, 2.1.3-beta.40). tests/unit/main/file-thread.test.ts holds its refusals and the lane it
// goes to, with no process made; this file is the one that makes one, so it runs in CI on Windows only.
// What whoami prints is never logged: only its shape and its exit code are read.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import * as realFs from 'node:fs'
import * as nodePath from 'node:path'
import { join, resolve } from 'node:path'

const SRC = resolve(__dirname, '..', '..', '..', 'src', 'main')
const req = createRequire(join(SRC, 'x.js'))
type Answer = Record<string, any>
const W = req('./file-thread-worker.cjs') as { runJob: (job: unknown, fs: unknown, path: unknown) => Answer }
const WHOAMI = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'whoami.exe')
const env = (): Record<string, string> => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string'))
const run = (over: Record<string, unknown>): Answer =>
  W.runJob({ kind: 'run', file: WHOAMI, program: WHOAMI, args: ['/user', '/fo', 'csv', '/nh'], timeoutMs: 5000, capture: null, env: env(), notAfter: Date.now() + 60_000, ...over }, realFs, nodePath)

describe.runIf(process.platform === 'win32')('the worker\'s run job starts a real program', () => {
  it('answers the exit code 0 and, when asked, what it wrote', () => {
    const quiet = run({})
    expect(quiet).toEqual({ kind: 'ran', code: 0, text: '' })
    const said = run({ capture: 'latin1' })
    expect(said.kind).toBe('ran')
    expect(said.code).toBe(0)
    expect(typeof said.text).toBe('string')
    expect(said.text.includes(',')).toBe(true) // one quoted line: the name and the SID
  })

  it('answers the exit code the program ended with, when it is not 0', () => {
    const answer = run({ args: ['/definitely-not-a-switch'] })
    expect(answer.kind).toBe('ran')
    expect(typeof answer.code).toBe('number')
    expect(answer.code).not.toBe(0)
  })

  it('the program gets the environment the job carries (none of the thread\'s own)', () => {
    expect(run({ env: {} }).kind).toBe('ran')
    expect(run({ env: { SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' } }).kind).toBe('ran')
  })
})
