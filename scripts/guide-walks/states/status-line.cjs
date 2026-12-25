// The status line's walk shows when each limit resets: the setting is on, and
// the strip's cost, token, changed-line and duration figures are off so the
// reset times have room (the walk hides the sidebar for the same reason).
'use strict'

const fs = require('fs')
const path = require('path')

module.exports = function states({ stage }) {
  const file = path.join(stage.RES, 'CONFIG', 'settings.json')
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
  settings.statusLine = { ...(settings.statusLine || {}), showResetTime: true, showCost: false, showTokens: false, showLinesChanged: false, showDuration: false }
  fs.writeFileSync(file, JSON.stringify(settings, null, 2))
}
