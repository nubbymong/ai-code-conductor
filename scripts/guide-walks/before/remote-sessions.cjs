// Before the app's first start: the Linux machine this walk runs a session on (linux-machine.cjs).
'use strict'

module.exports = (given) => require('./linux-machine.cjs').bringUp(given)
