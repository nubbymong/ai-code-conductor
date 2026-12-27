/**
 * How the Feature Guide's tools read what the gh program answers
 * (scripts/guide-walks/lib/github.cjs, askGitHub): "not found" and "gone" mean
 * there is nothing, so fetch.cjs goes on from a run to its release's file; any
 * other failure is refused, so a tool never reads an outage as "nothing".
 *
 * The program is a function of this file. PATH is an empty folder for the
 * whole file, so no real gh can be started, and nothing is connected to.
 */
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const req = createRequire(resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks', 'lib', 'github.cjs'))
type Run = (file: string, args: string[], options: unknown) => Buffer
const lib = () => req('./github.cjs') as {
  askGitHub: (path: string, how?: { raw?: boolean; accept?: string; run?: Run }) => unknown
}

let empty = ''
beforeAll(() => { empty = mkdtempSync(join(tmpdir(), 'guide-no-gh-')); vi.stubEnv('PATH', empty) })
afterAll(() => { vi.unstubAllEnvs(); rmSync(empty, { recursive: true, force: true }) })

/** A gh that fails with this on its error output. */
const failing = (said: string): Run => () => {
  throw Object.assign(new Error('Command failed: gh api'), { stderr: Buffer.from(said) })
}

describe('what gh answers', () => {
  it('is the parsed JSON, asked of this repository alone', () => {
    const asked: unknown[] = []
    const run: Run = (file, args) => { asked.push([file, args]); return Buffer.from('{"a":1}') }
    expect(lib().askGitHub('actions/runs/7', { run })).toEqual({ a: 1 })
    expect(asked).toEqual([['gh', ['api', 'repos/nubbymong/ai-code-conductor/actions/runs/7']]])
  })

  it('is the bytes of a download, asked with the type it wants', () => {
    const asked: string[][] = []
    const run: Run = (_file, args) => { asked.push(args); return Buffer.from('PK\x03\x04') }
    expect(lib().askGitHub('releases/assets/9', { raw: true, accept: 'application/octet-stream', run })).toEqual(Buffer.from('PK\x03\x04'))
    expect(asked[0].slice(2)).toEqual(['-H', 'Accept: application/octet-stream'])
  })

  it.each([
    'gh: Not Found (HTTP 404)\n',
    'gh: Gone (HTTP 410)\n',
  ])('is nothing where it says %s', (said) => {
    expect(lib().askGitHub('actions/runs/7/artifacts', { run: failing(said) })).toBeNull()
  })

  it.each([
    'gh: Resource not accessible by integration (HTTP 403)\n',
    'gh: Server Error (HTTP 500)\n',
    'gh: Bad Gateway (HTTP 502)\n',
    'error connecting to api.github.com\n',
  ])('is refused where it says %s', (said) => {
    expect(() => lib().askGitHub('actions/runs/7', { run: failing(said) })).toThrow(`GitHub did not answer about actions/runs/7: ${said.trim()}`)
  })

  it('is refused where the program did not start', () => {
    const run: Run = () => { throw new Error('spawnSync gh ENOENT') }
    expect(() => lib().askGitHub('actions/runs/7', { run })).toThrow('GitHub did not answer about actions/runs/7: spawnSync gh ENOENT')
  })
})
