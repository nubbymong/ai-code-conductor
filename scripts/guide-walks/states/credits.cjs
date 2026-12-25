// The credits walk's status strip leaves off its reset times and its cost,
// token, changed-line and duration figures: on a crowded strip the Copilot
// figure is the first to give way, and at this window's size it would not be in
// the picture at all.
'use strict'

const fs = require('fs')
const path = require('path')

module.exports = function states({ stage }) {
  const file = path.join(stage.RES, 'CONFIG', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  settings.statusLine = { ...(settings.statusLine || {}), showResetTime: false, showCost: false, showTokens: false, showLinesChanged: false, showDuration: false }
  fs.writeFileSync(file, JSON.stringify(settings, null, 2))
}
