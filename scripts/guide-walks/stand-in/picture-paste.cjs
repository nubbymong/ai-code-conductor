// A picture pasted into the sample CLI, for the walks of Excalidraw and Snap:
// the app presses the CLI's image paste key (Esc then v) with a picture on the
// clipboard, and Claude Code shows "[Image #1]" in its prompt. The stage keeps
// its own copy of the sample CLI in a folder it made, and this writes into that
// copy, never into the file in the repository. A copy that no longer reads as
// this expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')

const FILE = 'fake-guide.js'
/** Snap's sentence (src/shared/clipboard-paste.ts), where a walk asks for the answer. */
const ASKS = /snapped a region of my screen/
// Long enough for the picture of the prompt sent to be taken first.
const ANSWER_MS = 8000
// Made up: an assistant's own words about the region the Snap walk takes.
const ANSWER = 'I see the test run in your picture: 25 passed, none failed. What should I do with it?'

/** `text` with `from` replaced by `to`, which has to be there exactly once. */
function swap(text, from, to, what) {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`the sample CLI does not read as expected: ${what}`)
  return parts.join(to)
}

/** The copy with the paste key read, and with `answer`, the answer to Snap's sentence. */
function copy(text, { answer = false } = {}) {
  const strip = "s = s.replace(/\\x1b\\[[0-9;?<>=]*[ -/]*[@-~]/g, '')"
  let out = swap(text, strip, `s = s.split('\\x1bv').join('[Image #1] ')\n    ${strip}`, 'what arrives at the prompt')
  if (!answer) return out
  const turn = [
    `if (${ASKS}.test(text)) {`,
    `      hook('UserPromptSubmit', { prompt: text })`,
    `      state = 'working'; workStarted = Date.now(); drawBlock()`,
    `      setTimeout(() => { push({ type: 'text', text: ${JSON.stringify(ANSWER)} }); state = 'idle'; drawBlock(); hook('Stop', { stop_hook_active: false }) }, ${ANSWER_MS})`,
    `      return`,
    `    }`,
  ].join('\n')
  out = swap(out, "} else if (!text.startsWith('/')) {", `} else if (!text.startsWith('/')) {\n      ${turn}`, 'the turn after a prompt')
  return out
}

/** Write it into the stage's copy of the sample CLI. */
function add(bin, how) {
  const file = path.join(bin, FILE)
  fs.writeFileSync(file, copy(fs.readFileSync(file, 'utf8'), how))
}

module.exports = { add, copy, ASKS, ANSWER }
