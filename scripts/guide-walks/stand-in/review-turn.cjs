// What the two sample CLIs answer when a walk asks one assistant for a review
// by the other. Every line of it is made up: an assistant's own words about an
// invented change. Nothing here imitates how either program prints a tool call.
//
// The sample CLIs are the recorder's (scripts/readme-shots/stage). The stage
// keeps its own copy of each in a folder it made, and this writes one more turn
// into those copies, never into the files in the repository. A copy that no
// longer reads as this expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')

// Long enough for the picture of the review running to be taken first.
const ANSWER_MS = 12000

const CLAUDE = {
  file: 'fake-guide.js',
  asks: /\bcodex\b.*\breview\b/i,
  first: 'I am asking Codex to review your uncommitted changes.',
  then: 'Codex found two things. In src/checkout/usePromo.ts a code is applied twice if the button is pressed twice. In src/checkout/discount.ts an expired code is still accepted until the page is loaded again.',
}

const CODEX = {
  file: 'fake-guide-codex.js',
  asks: /\bclaude( code)?\b.*\breview\b/i,
  first: 'I am asking Claude Code to review the uncommitted changes.',
  then: 'Claude Code found one thing. In openapi/gateway.yaml the new limit has no example, and POST /v1/keys does not list the 429 reply.',
}

/** `text` with `from` replaced by `to`, which has to be there exactly once. */
function swap(text, from, to, what) {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`the sample CLI does not read as expected: ${what}`)
  return parts.join(to)
}

/** The turn, as code for the copy: the first line, then the answer. */
function turn(cli, working) {
  return [
    `if (${cli.asks}.test(text)) {`,
    ...working,
    `      setTimeout(() => push({ type: 'text', text: ${JSON.stringify(cli.first)} }), 700)`,
    `      setTimeout(() => { push({ type: 'text', text: ${JSON.stringify(cli.then)} }); state = 'idle'; drawBlock(); hook('Stop', { stop_hook_active: false }) }, ${ANSWER_MS})`,
    `      return`,
    `    }`,
  ].join('\n')
}

function claudeCopy(text) {
  const code = turn(CLAUDE, [
    `      hook('UserPromptSubmit', { prompt: text })`,
    `      state = 'working'; workStarted = Date.now(); drawBlock()`,
  ])
  return swap(text, "} else if (!text.startsWith('/')) {", `} else if (!text.startsWith('/')) {\n      ${code}`, 'the turn after a prompt')
}

function codexCopy(text) {
  const code = turn(CODEX, [
    `      openRollout(); write('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }); writeTurn(); sessionStart()`,
    `      hook('UserPromptSubmit', { prompt: text })`,
    `      state = 'working'; workedSince = Date.now(); drawBlock()`,
  ])
  const push = "    push({ type: 'user', text })\n    begin(text,"
  return swap(text.replace(/\r\n/g, '\n'), push, `    push({ type: 'user', text })\n    ${code}\n    begin(text,`, 'a submitted prompt')
}

/** Write the review turn into the stage's copies of both sample CLIs. */
function add(bin) {
  for (const [cli, copy] of [[CLAUDE, claudeCopy], [CODEX, codexCopy]]) {
    const file = path.join(bin, cli.file)
    fs.writeFileSync(file, copy(fs.readFileSync(file, 'utf8')))
  }
}

module.exports = { add, claudeCopy, codexCopy, CLAUDE, CODEX }
