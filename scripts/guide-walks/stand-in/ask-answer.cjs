// What the sample Claude Code answers when the Ask Conductor walk asks its question (the app's text-only run of one
// question, src/main/ask-conductor/answer.ts): the sentences of the guide's own Session marks walk, so the answer in
// the picture is true of this app and changes when the guide's words do.
//
// The sample CLIs are the recorder's (scripts/readme-shots/stage). The stage keeps its own copy of each in a folder
// it made, and this writes the answer into that copy, never into the file in the repository. A copy that no longer
// reads as this expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')
const { swap } = require('../lib/swap.cjs')

const QUESTION = 'What do the marks on a session card mean?'
// Long enough for the recorder to turn the question under way into pictures, and shorter than the app waits.
const ANSWER_MS = 35000
/** The steps of the guide's walk about the marks that say what one of them means. */
const MARK_STEPS = ['Working', 'Needs you', 'Idle']

/** The answer: what the guide's own steps say of each mark, in the guide's order. */
function answerFrom(walk) {
  const said = MARK_STEPS.map((title) => walk.steps.find((s) => s.title === title))
  if (said.some((s) => !s)) throw new Error(`the guide's walk about the marks has no step called one of ${MARK_STEPS.join(', ')}`)
  return said.map((s) => s.says).join(' ')
}

/** The one-shot line of the stage's copy, as it reads. */
const ONE_SHOT = "if (argv.includes('-p') || argv.includes('--print')) { process.stdout.write('{}\\n'); process.exit(0) }"

/** The stage's copy with the walk's question answered; any other one-shot run prints nothing of use, as before. */
function claudeCopy(text, answer, ms = ANSWER_MS) {
  const code = [
    "if (argv.includes('-p') || argv.includes('--print')) {",
    "  let asked = ''",
    "  if (argv.includes('stream-json')) { try { asked = fs.readFileSync(0, 'utf8') } catch { asked = '' } }",
    `  if (asked.includes(${JSON.stringify(QUESTION)})) {`,
    `    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${ms})`,
    `    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: ${JSON.stringify(answer)} }) + '\\n')`,
    "  } else process.stdout.write('{}\\n')",
    '  process.exit(0)',
    '}',
  ]
  return swap(text, ONE_SHOT, code.join('\n'), 'the one-shot run')
}

/** Write the answer into the stage's copy of the sample Claude Code. */
function add(bin) {
  const walk = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'shared', 'guide', 'walks', 'session-marks.json'), 'utf8'))
  const file = path.join(bin, 'fake-claude.js')
  fs.writeFileSync(file, claudeCopy(fs.readFileSync(file, 'utf8'), answerFrom(walk)))
}

module.exports = { add, claudeCopy, answerFrom, QUESTION, ANSWER_MS }
