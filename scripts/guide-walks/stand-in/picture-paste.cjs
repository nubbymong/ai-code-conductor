// A picture pasted into the sample CLI, for the walk of Excalidraw: the app
// presses the CLI's image paste key (Esc then v) with a picture on the
// clipboard, and Claude Code shows "[Image #1]" in its prompt. The stage keeps
// its own copy of the sample CLI in a folder it made, and this writes into that
// copy, never into the file in the repository. A copy that no longer reads as
// this expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')

const FILE = 'fake-guide.js'

/** `text` with `from` replaced by `to`, which has to be there exactly once. */
function swap(text, from, to, what) {
  const parts = text.split(from)
  if (parts.length !== 2) throw new Error(`the sample CLI does not read as expected: ${what}`)
  return parts.join(to)
}

/** The copy with the paste key read. */
function copy(text) {
  const strip = "s = s.replace(/\\x1b\\[[0-9;?<>=]*[ -/]*[@-~]/g, '')"
  return swap(text, strip, `s = s.split('\\x1bv').join('[Image #1] ')\n    ${strip}`, 'what arrives at the prompt')
}

/** Write it into the stage's copy of the sample CLI. */
function add(bin) {
  const file = path.join(bin, FILE)
  fs.writeFileSync(file, copy(fs.readFileSync(file, 'utf8')))
}

module.exports = { add, copy }
