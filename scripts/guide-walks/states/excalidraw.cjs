// The sketch is pasted into the session: the sample CLI shows the picture it is
// given (../stand-in/picture-paste.cjs).
'use strict'

const standIn = require('../stand-in/picture-paste.cjs')

module.exports = ({ stage }) => standIn.add(stage.NPM_BIN)
