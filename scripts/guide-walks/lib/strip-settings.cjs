// The status line in a walk's sample: at the recorder's window size the strip
// is crowded, so the walks that show one of its readings leave the cost, token,
// changed-line and duration figures off, and say whether reset times stay.
'use strict'

const fs = require('fs')
const path = require('path')

module.exports = function stripSettings(stage, { showResetTime }) {
  const file = path.join(stage.RES, 'CONFIG', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  settings.statusLine = { ...(settings.statusLine || {}), showResetTime, showCost: false, showTokens: false, showLinesChanged: false, showDuration: false }
  fs.writeFileSync(file, JSON.stringify(settings, null, 2))
}
