// The dynamic workflows walk writes one more turn into the stage's copy of the
// sample CLI. These hold it to the sample CLI as it stands, and to what the app
// counts of a running workflow: a change there fails here, not in a recording.
import { readFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { Script } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { runningReadingOf } from '../../../src/shared/hook-types'
import { cardRunOf } from '../../../src/renderer/components/sidebar/cardState'

const require = createRequire(import.meta.url)
const standIn = require('../../../scripts/guide-walks/stand-in/workflow-turn.cjs')
const STAGE = join(__dirname, '../../../scripts/readme-shots/stage')
const read = (name: string) => readFileSync(join(STAGE, name), 'utf8')

let folder = ''
afterEach(() => {
  if (folder) rmSync(folder, { recursive: true, force: true })
  folder = ''
})

describe('the workflow turn of the sample CLI', () => {
  it('goes into the stage copy, which still parses, and into no file of the repository', () => {
    folder = mkdtempSync(join(tmpdir(), 'workflow-turn-'))
    copyFileSync(join(STAGE, 'fake-guide.js'), join(folder, 'fake-guide.js'))
    const before = read('fake-guide.js')
    standIn.add(folder)
    const made = readFileSync(join(folder, 'fake-guide.js'), 'utf8')
    for (const words of [standIn.CLAUDE.first, standIn.CLAUDE.then, standIn.CLAUDE.done]) expect(made).toContain(words)
    expect(() => new Script(made.replace(/^#!.*/, ''))).not.toThrow()
    expect(read('fake-guide.js')).toBe(before)
  })

  it('stops when the sample CLI no longer reads as expected', () => {
    expect(() => standIn.claudeCopy('const nothing = 1')).toThrow(/does not read as expected/)
  })

  it('answers only a request for a workflow', () => {
    expect(standIn.CLAUDE.asks.test('Run a workflow that checks the promo code change.')).toBe(true)
    expect(standIn.CLAUDE.asks.test('run the tests')).toBe(false)
  })

  it('says what runs the way the app counts it: one workflow is one thing running, and none when it is done', () => {
    const stop = (tasks: unknown[]) => runningReadingOf('Stop', { background_tasks: tasks })
    expect(cardRunOf(stop([standIn.RUNNING]))?.words).toBe('1 agent running')
    expect(cardRunOf(stop([]))).toBeUndefined()
  })
})
