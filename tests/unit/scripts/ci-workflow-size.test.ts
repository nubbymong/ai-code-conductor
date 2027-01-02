/**
 * GitHub starts no run of a workflow file over 512,000 bytes: the run ends at
 * once as `startup_failure` and no job says why. These hold ci.yml well under
 * that, and hold each note it points to in docs/ci-notes.md.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../..')
// The repository stores LF; a Windows checkout may hold CRLF, which GitHub never sees.
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
const LIMIT = 490_000

describe('ci.yml: small enough for GitHub to start it', () => {
  it(`is at most ${LIMIT} bytes as the repository stores it`, () => {
    const bytes = Buffer.byteLength(read('.github/workflows/ci.yml'))
    expect(
      bytes,
      `ci.yml is ${bytes} bytes. GitHub starts no run of a workflow file over 512,000 bytes: the run ends at once as startup_failure and no job says why. Move long comment blocks into docs/ci-notes.md and leave one line in ci.yml that names the heading.`,
    ).toBeLessThanOrEqual(LIMIT)
  })

  it('names only headings that docs/ci-notes.md has', () => {
    const headings = read('docs/ci-notes.md').split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3))
    const named = [...read('.github/workflows/ci.yml').matchAll(/docs\/ci-notes\.md, "([^"]+)"/g)].map((m) => m[1])
    expect(named.length, 'ci.yml points to no note').toBeGreaterThan(0)
    for (const h of named) expect(headings, h).toContain(h)
  })
})
