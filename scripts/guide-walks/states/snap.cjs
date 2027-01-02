// The snapped picture goes into the session: the sample CLI shows it and answers
// about it (../stand-in/picture-paste.cjs).
'use strict'

const standIn = require('../stand-in/picture-paste.cjs')

module.exports = ({ stage }) => standIn.add(stage.NPM_BIN, { answer: true })
