// The review walk's stand-ins answer a request for a review by the other
// assistant (made up; stand-in/review-turn.cjs says how).
'use strict'

const standIn = require('../stand-in/review-turn.cjs')

module.exports = function states({ stage }) {
  standIn.add(stage.NPM_BIN)
}
