// The restart walk types into a session and presses Restart. What was typed is
// still in the conversation afterwards, as the real program has it: the stage's
// copy of the sample CLI is made to keep it (stand-in/kept-turns.cjs).
'use strict'

const standIn = require('../stand-in/kept-turns.cjs')

module.exports = function states({ stage }) {
  standIn.add(stage.NPM_BIN)
}
