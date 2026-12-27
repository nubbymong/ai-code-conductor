// The status line's walk shows when each limit resets: the setting is on, and
// the strip's cost, token, changed-line and duration figures are off so the
// reset times have room (the walk hides the sidebar for the same reason).
'use strict'

const stripSettings = require('../lib/strip-settings.cjs')

module.exports = function states({ stage }) {
  stripSettings(stage, { showResetTime: true })
}
