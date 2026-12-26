// A conversation that was typed into is still there when it is started again:
// the real program reads it back, the sample one (scripts/readme-shots/stage)
// only knows the seeded turns. This writes into the stage's own copy of it,
// never into the file in the repository: every turn said is added to a file
// beside the copy, named by the conversation, and a start of that conversation
// shows those turns after the seeded ones. A copy that no longer reads as this
// expects stops the run.
'use strict'

const fs = require('fs')
const path = require('path')
const { swap } = require('../lib/swap.cjs')

const FILE = "path.join(__dirname, 'kept-' + convId + '.jsonl')"

/** The copy of the sample CLI, keeping what is said into it. */
function claudeCopy(text) {
  const saved = swap(
    text.replace(/\r\n/g, '\n'),
    '  function push(it) {\n    items.push(it)\n',
    `  function push(it) {\n    items.push(it)\n    fs.appendFileSync(${FILE}, JSON.stringify(it) + '\\n')\n`,
    'a turn as it is said',
  )
  const start = "  else if (!resume || !fromTranscript()) items.push({ type: 'header' })\n"
  return swap(
    saved,
    start,
    `${start}  if (fs.existsSync(${FILE})) for (const line of fs.readFileSync(${FILE}, 'utf8').split('\\n')) if (line) items.push(JSON.parse(line))\n`,
    'the conversation a start shows',
  )
}

/** Make the copy in `dir` keep its conversations. */
function add(dir) {
  const file = path.join(dir, 'fake-guide.js')
  fs.writeFileSync(file, claudeCopy(fs.readFileSync(file, 'utf8')))
}

module.exports = { add, claudeCopy }
