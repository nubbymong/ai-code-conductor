// The dynamic workflows walk's stand-in answers a request for a workflow (made
// up; stand-in/workflow-turn.cjs says how).
'use strict'

const standIn = require('../stand-in/workflow-turn.cjs')

module.exports = function states({ stage }) {
  standIn.add(stage.NPM_BIN)
}
