// The verbose logging baseline at start follows the update channel in effect
// (aicc_planning#469). It read the saved setting alone, so the first run of a
// beta build, which had saved nothing yet, logged without the verbose lines,
// and so did every run of a beta installed over a finished stable install. It
// now asks getUpdateChannel(), the same rule the update check uses (the saved
// choice, or else the running build's channel).
//
// Read from the source: the start sequence runs inside Electron's ready
// handler, which no unit test here starts; getUpdateChannel itself is pinned
// in tests/unit/github-update.test.ts and the rule in
// tests/unit/shared/build-identity.test.ts.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/** A source file with its comments taken out (a line comment, a block comment). */
function code(rel: string): string {
  return fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/[ \t]\/\/ .*$/gm, '')
}

const index = code('src/main/index.ts')

describe('the verbose logging baseline at start (aicc_planning#469)', () => {
  it('is turned on when the update channel in effect is beta', () => {
    const at = index.indexOf('setVerboseBaseline(true)')
    expect(at, 'setVerboseBaseline(true) is called').toBeGreaterThanOrEqual(0)
    const line = index.slice(index.lastIndexOf('\n', at) + 1, index.indexOf('\n', at))
    expect(line).toMatch(/\bif \(getUpdateChannel\(\) === 'beta'\)/)
  })

  it('takes that channel from the updater', () => {
    expect(index).toMatch(/import \{[^}]*\bgetUpdateChannel\b[^}]*\} from '\.\/github-update'/)
  })

  it('does not read the saved channel on its own', () => {
    expect(index).not.toMatch(/\.updateChannel\b/)
  })
})
