// The credits walk's status strip leaves off its reset times and its cost,
// token, changed-line and duration figures: on a crowded strip the Copilot
// figure is the first to give way, and at this window's size it would not be in
// the picture at all.
'use strict'

const stripSettings = require('../lib/strip-settings.cjs')

module.exports = function states({ stage }) {
  stripSettings(stage, { showResetTime: false })
}
