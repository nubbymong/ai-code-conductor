// The review walk writes one more turn into the stage's copies of the two
// sample CLIs. These hold it to the sample CLIs as they stand: a change there
// fails here, not in a recording.
import { readFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const standIn = require('../../../scripts/guide-walks/stand-in/review-turn.cjs')
const STAGE = join(__dirname, '../../../scripts/readme-shots/stage')
const read = (name: string) => readFileSync(join(STAGE, name), 'utf8')

let folder = ''
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true })
  folder = ''
})

describe('the review turn of the sample CLIs', () => {
  it('goes into both copies, which still parse, and into no file of the repository', () => {
    folder = mkdtempSync(join(tmpdir(), 'review-turn-'))
    for (const name of ['fake-guide.js', 'fake-guide-codex.js']) copyFileSync(join(STAGE, name), join(folder, name))
    const before = [read('fake-guide.js'), read('fake-guide-codex.js')]
    standIn.add(folder)
    for (const [name, cli] of [['fake-guide.js', standIn.CLAUDE], ['fake-guide-codex.js', standIn.CODEX]] as const) {
      const made = readFileSync(join(folder, name), 'utf8')
      expect(made).toContain(cli.first)
      expect(made).toContain(cli.then)
      expect(() => new Script(made.replace(/^#!.*/, ''))).not.toThrow()
    }
    expect([read('fake-guide.js'), read('fake-guide-codex.js')]).toEqual(before)
  })

  it('stops when a sample CLI no longer reads as expected', () => {
    expect(() => standIn.claudeCopy('const nothing = 1')).toThrow(/does not read as expected/)
    expect(() => standIn.codexCopy('const nothing = 1')).toThrow(/does not read as expected/)
  })

  it('answers only a request for a review by the other assistant', () => {
    expect(standIn.CLAUDE.asks.test('Ask Codex to review my uncommitted changes')).toBe(true)
    expect(standIn.CLAUDE.asks.test('run the tests')).toBe(false)
    expect(standIn.CODEX.asks.test('Ask Claude Code to review my uncommitted changes')).toBe(true)
    expect(standIn.CODEX.asks.test('review the gateway file')).toBe(false)
  })
})
