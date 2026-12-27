/**
 * [host] What the sample Claude Code answers in the Ask Conductor walk (scripts/guide-walks/stand-in/ask-answer.cjs):
 * the walk's question is answered with the sentences of the guide's own Session marks walk, in the form the app reads
 * a text-only run in (providers/claude/review.ts), so the picture shows an answer that is true of this app. Anything
 * else the app asks of the one-shot run answers nothing, as before.
 *
 * The stand-in runs as a child process from a folder of the test's own, as seed.js lays it out, with a home of the
 * test's own, so it opens no connection and writes nothing outside that folder.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'
import { ASK_RUN_MS } from '../../../src/shared/ask-answer'
import { askMaterial } from '../../../src/shared/ask-material'
import { GUIDE_WALKS } from '../../../src/shared/guide'
import { parseClaudeResult } from '../../../src/main/providers/claude/review'

const REPO = resolve(__dirname, '..', '..', '..')
const STAGE_DIR = join(REPO, 'scripts', 'readme-shots', 'stage')
const req = createRequire(join(REPO, 'scripts', 'guide-walks', 'stand-in', 'ask-answer.cjs'))
const standIn = req('./ask-answer.cjs') as {
  QUESTION: string
  ANSWER_MS: number
  answerFrom: (walk: unknown) => string
  claudeCopy: (text: string, answer: string, ms?: number) => string
}

const answer = standIn.answerFrom(GUIDE_WALKS['session-marks'])

let root: string
beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-walks-ask-')))
  for (const d of ['bin', 'home']) mkdirSync(join(root, d), { recursive: true })
  for (const f of ['fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) copyFileSync(join(STAGE_DIR, f), join(root, 'bin', f))
  const copy = join(root, 'bin', 'fake-claude.js')
  writeFileSync(copy, standIn.claudeCopy(readFileSync(copy, 'utf8'), answer, 0))
  writeFileSync(join(root, 'bin', 'fake-stage.json'), JSON.stringify({ mode: 'guide', root, home: join(root, 'home'), statusDir: join(root, 'status'), guide: { theme: 'dark', states: {} } }))
})
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

/** The one-shot run as the app makes it: its arguments, and the whole prompt on standard input. */
function ask(prompt: string, args: string[] = ['-p', '--model', 'sonnet', '--output-format', 'stream-json', '--verbose']): string {
  const own = join(root, 'home')
  const env = { ...process.env, HOME: own, USERPROFILE: own, APPDATA: join(root, 'appdata'), LOCALAPPDATA: join(root, 'localappdata'), CCC_E2E_DATA_DIR: join(root, 'e2e-data') }
  const run = spawnSync(process.execPath, [join(root, 'bin', 'fake-claude.js'), ...args], { cwd: root, env, input: prompt, encoding: 'utf8', timeout: 30000 })
  expect(run.status, run.stderr).toBe(0)
  return run.stdout
}

describe('the answer of the Ask walk', () => {
  it('is made of sentences the guide itself says, about the marks', () => {
    const marks = GUIDE_WALKS['session-marks'].steps.map((s) => s.says)
    const sentences = marks.filter((s) => answer.includes(s))
    expect(sentences.length).toBe(3)
    expect(sentences.join(' ')).toBe(answer)
    for (const word of ['working', 'needs you', 'idle']) expect(answer).toContain(word)
  })

  it('answers a question whose guide material holds those sentences', () => {
    const material = askMaterial(standIn.QUESTION)
    expect(material).not.toBeNull()
    for (const s of GUIDE_WALKS['session-marks'].steps.map((x) => x.says).filter((x) => answer.includes(x))) expect(material).toContain(s)
  })

  it('is what the walk types', () => {
    const typed = GUIDE_WALKS.ask.steps.flatMap((s) => s.acts).find((a) => a.do === 'type')
    expect(typed?.text).toBe(standIn.QUESTION)
  })

  // The recorder turns the moving line of the question under way into pictures for some fifteen seconds; the answer
  // comes after that, and before the app gives the run up.
  it('is slow enough for the pictures of the question under way, and quicker than the app gives up', () => {
    expect(standIn.ANSWER_MS).toBeGreaterThanOrEqual(30000)
    expect(standIn.ANSWER_MS).toBeLessThan(ASK_RUN_MS)
  })
})

describe('the sample Claude Code with the Ask walk\'s turn written in', () => {
  it('answers the walk\'s question in the form the app reads', () => {
    const out = parseClaudeResult(ask(`Answer from the guide.\n${standIn.QUESTION}\nThe guide: ...`))
    expect(out?.text).toBe(answer)
  })

  it('answers nothing to another question', () => {
    expect(parseClaudeResult(ask('How do I start another session?'))).toBeNull()
  })

  it('keeps its other one-shot runs as they were', () => {
    expect(ask('anything', ['-p', 'hello']).trim()).toBe('{}')
  })

  it('refuses a copy that does not read as expected', () => {
    expect(() => standIn.claudeCopy('nothing of it', answer)).toThrow(/does not read as expected/)
  })
})
