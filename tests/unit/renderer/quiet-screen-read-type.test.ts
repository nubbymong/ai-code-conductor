// HOST QUARANTINE: starts the repo's own tsc, a short-lived child process, on snippets it writes in a per-run folder under the system temp folder (removed afterwards). [CI] [VM] only -- never run on the owner's machine.
// @vitest-environment node
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * 2.1.3-beta.31 lane L5r (recheck): quietScreenRead is quiet only while its
 * `read` runs, and `read` must be synchronous. An async reader would call
 * prepareScreenRead after the quiet scope had ended, as an ordinary read, and
 * the hidden tab's batching would be lost with no error. The signature
 * refuses a `read` that returns a Promise, which is a COMPILE-time fact, and
 * `npm run typecheck` does not look at tests/, so it is pinned here by running
 * the repo's own tsc (the native one: there is no in-process compiler API) on
 * snippets that import the real source.
 *
 * The run can fail both ways, and the test shows it: the synchronous snippet
 * has no diagnostic, each async one has an error, and no snippet fails on its
 * import (a missing module would make every async case pass for nothing).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { spawnSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { fileURLToPath } from 'url'

const TSC = fileURLToPath(new URL('../../../node_modules/typescript/bin/tsc', import.meta.url))
const SOURCE = fileURLToPath(new URL('../../../src/renderer/components/terminal/hiddenOutputQueue.ts', import.meta.url))
  .replace(/\\/g, '/')
  .replace(/\.ts$/, '')

const SNIPPETS: Record<string, string> = {
  // What the app's own reader does: a synchronous read of the rows or null.
  'sync-ok.ts': `
import { quietScreenRead } from ${JSON.stringify(SOURCE)}
declare function readRows(): string[] | null
declare function readNothing(): void
export const rows: string[] | null = quietScreenRead(() => readRows())
export const count: number = quietScreenRead(() => 1)
export const nothing: void = quietScreenRead(() => readNothing())
// The result keeps its own type: it is not any, and not unknown.
// @ts-expect-error a number is not a string
export const wrong: string = quietScreenRead(() => 1)
`,
  'async-arrow.ts': `
import { quietScreenRead } from ${JSON.stringify(SOURCE)}
export const r = quietScreenRead(async () => null)
`,
  'promise-resolve.ts': `
import { quietScreenRead } from ${JSON.stringify(SOURCE)}
export const r = quietScreenRead(() => Promise.resolve(['row']))
`,
  'maybe-promise.ts': `
import { quietScreenRead } from ${JSON.stringify(SOURCE)}
export const r = quietScreenRead((): string[] | Promise<string[]> | null => null)
`,
  'thenable.ts': `
import { quietScreenRead } from ${JSON.stringify(SOURCE)}
declare const later: PromiseLike<string[]>
export const r = quietScreenRead(() => later)
`,
}
const REFUSED = ['async-arrow.ts', 'promise-resolve.ts', 'maybe-promise.ts', 'thenable.ts']

let dir = ''
let status: number | null = null
let output = ''
/** tsc's diagnostics by snippet: `file(line,col): error TSnnnn: ...`. */
const errors = new Map<string, string[]>()

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'quiet-screen-read-type-'))
  for (const [name, text] of Object.entries(SNIPPETS)) writeFileSync(join(dir, name), text)
  const res = spawnSync(
    process.execPath,
    [
      TSC, '--noEmit', '--strict', '--pretty', 'false', '--skipLibCheck',
      '--target', 'ES2022', '--module', 'ES2022', '--moduleResolution', 'bundler', '--lib', 'ES2022,DOM',
      ...Object.keys(SNIPPETS),
    ],
    { cwd: dir, encoding: 'utf8', timeout: 100_000 },
  )
  status = res.status
  output = `${res.stdout ?? ''}${res.stderr ?? ''}`
  for (const line of output.split(/\r?\n/)) {
    const m = /^(.+?)\(\d+,\d+\): error (TS\d+): /.exec(line)
    if (m) errors.set(m[1], [...(errors.get(m[1]) ?? []), m[2]])
  }
}, 120_000)

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('quietScreenRead refuses a read that returns a Promise (L5r)', () => {
  it('tsc ran and reported: it is not a run that found nothing to say', () => {
    expect(status, output).not.toBe(0)
    expect(errors.size).toBeGreaterThan(0)
  })

  it('no snippet fails on its import: every refusal below is about the read', () => {
    for (const [file, codes] of errors) {
      expect(codes, `${file}: ${output}`).not.toContain('TS2307')
      expect(codes, `${file}: ${output}`).not.toContain('TS6053')
    }
  })

  it('a synchronous read compiles, and the result keeps its type', () => {
    expect(errors.get('sync-ok.ts') ?? [], output).toEqual([])
  })

  it.each(REFUSED)('%s is a type error', (file) => {
    expect(errors.get(file) ?? [], output).not.toEqual([])
  })
})
