// The Ask Conductor walk asks a question and shows the answer: the stage's copy of the sample CLI is made to answer it
// with the guide's own words (stand-in/ask-answer.cjs).
'use strict'

const standIn = require('../stand-in/ask-answer.cjs')

module.exports = function states({ stage }) {
  standIn.add(stage.NPM_BIN)
}
