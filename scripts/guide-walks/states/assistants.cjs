// The two assistants' walk starts before the second one is in use: Codex is
// switched off (it has been answered for, so no first-time question shows) and
// no Codex session is running, so the walk switches it on and starts one.
'use strict'

const fs = require('fs')
const path = require('path')

module.exports = function states({ stage }) {
  const config = path.join(stage.RES, 'CONFIG')
  const change = (name, edit) => {
    const file = path.join(config, name)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    edit(data)
    fs.writeFileSync(file, JSON.stringify(data, null, 2))
  }
  change('settings.json', (s) => { s.codexEnabled = false })
  change('session-state.json', (s) => { s.sessions = s.sessions.filter((x) => x.provider !== 'codex') })
}
