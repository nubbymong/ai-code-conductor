// The update walk closes the app and starts it again as the next version. Between the two, the data folder is made what
// the version before left: its marks say that version ran last and showed its notes, and this computer was never named,
// so the second page of the update has something left to set up.
'use strict'

const fs = require('fs')
const path = require('path')

/** The stable release before this release line: a person who comes from it reads the big lines of what is new. */
const BEFORE = '2.1.2'

function edit(file, change) {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  change(value)
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}

module.exports = function closed({ stage }) {
  const config = path.join(stage.RES, 'CONFIG')
  edit(path.join(config, 'app-meta.json'), (meta) => {
    Object.assign(meta, { setupVersion: BEFORE, lastSeenVersion: BEFORE, lastRunVersion: BEFORE })
    delete meta.updateFlow
  })
  edit(path.join(config, 'settings.json'), (settings) => { settings.localMachineName = '' })
}
