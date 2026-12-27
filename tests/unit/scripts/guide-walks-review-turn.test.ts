// The review walk writes one more turn into the stage's copies of the two
// sample CLIs. These hold it to the sample CLIs as they stand: a change there
// fails here, not in a recording.
import { readFileSync, mkdtempSync, rmSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const standIn = require('../../../scripts/guide-walks/stand-in/review-turn.cjs')
const states = require('../../../scripts/guide-walks/states/code-review.cjs')
const content = require('../../../scripts/readme-shots/stage/content.js')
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

describe('the conversation the second session takes up', () => {
  const line = (text: string) => `${JSON.stringify({ timestamp: '2026-01-01T00:00:00.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })}\n`
  const seeded = (words: string[]) => {
    folder = mkdtempSync(join(tmpdir(), 'review-turn-'))
    const day = join(folder, 'codex-realms', 'r1', 'sessions', '2026', '01', '01')
    mkdirSync(day, { recursive: true })
    return words.map((w, i) => {
      const file = join(day, `rollout-${i}.jsonl`)
      writeFileSync(file, line(w))
      return file
    })
  }

  it('is one the sample data holds', () => {
    expect(JSON.stringify(content.CODEX_LOG_RUNS)).toContain(states.TAKEN_UP)
  })

  it('is made the last one used, and no other is touched', () => {
    const [other, wanted] = seeded(['Something else', `${states.TAKEN_UP} from the spec.`])
    const before = readFileSync(other, 'utf8')
    expect(states.takeUp(folder)).toBe(wanted)
    const rows = readFileSync(wanted, 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l))
    expect(Date.parse(rows.at(-1).timestamp)).toBeGreaterThan(Date.parse(rows[0].timestamp))
    expect(readFileSync(other, 'utf8')).toBe(before)
  })

  it('is refused when the sample data no longer holds it', () => {
    seeded(['Something else'])
    expect(() => states.takeUp(folder)).toThrow(/no seeded conversation/)
  })
})

// The review is of the changes the sample session shows, so it names its files.
describe('the files a made-up review names', () => {
  it('Codex finds things in the two files the sample session wrote', () => {
    const turns = readFileSync(join(__dirname, '../../../scripts/guide-walks/stand-in/review-turn.cjs'), 'utf8')
    const session = readFileSync(join(__dirname, '../../../scripts/readme-shots/stage/content.js'), 'utf8')
    const named = [...turns.matchAll(/\bsrc\/[\w/]+\.tsx?\b/g)].map((m) => m[0])
    expect(named).toEqual(['src/hooks/usePromo.ts', 'src/checkout/Summary.tsx'])
    for (const file of named) expect(session).toContain(`file_path: '${file}'`)
  })
})
