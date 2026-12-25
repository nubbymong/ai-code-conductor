// The review walk's stand-ins answer a request for a review by the other
// assistant (made up; stand-in/review-turn.cjs says how). The second
// assistant's session is taken up where it left off, so it shows a
// conversation: the made-up one about the API reference is made the last one
// used, which puts it first in the list the session starts with.
'use strict'

const fs = require('fs')
const path = require('path')
const standIn = require('../stand-in/review-turn.cjs')

const TAKEN_UP = 'Regenerate the API reference pages'

/** The conversation files under `dir`, `depth` folders down (year, month, day). */
const filesUnder = (dir, depth) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name)
  if (e.isDirectory()) return depth > 0 ? filesUnder(full, depth - 1) : []
  return depth === 0 && e.name.endsWith('.jsonl') ? [full] : []
})

function takeUp(resources) {
  const realms = path.join(resources, 'codex-realms')
  const file = fs.readdirSync(realms)
    .flatMap((realm) => {
      const sessions = path.join(realms, realm, 'sessions')
      return fs.existsSync(sessions) ? filesUnder(sessions, 3) : []
    })
    .find((f) => fs.readFileSync(f, 'utf8').includes(TAKEN_UP))
  if (!file) throw new Error(`no seeded conversation says "${TAKEN_UP}"`)
  // The list is in the order of each file's last line, by the time it says.
  fs.appendFileSync(file, `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'task_complete' } })}\n`)
  return file
}

module.exports = function states({ stage }) {
  standIn.add(stage.NPM_BIN)
  takeUp(stage.RES)
}
module.exports.takeUp = takeUp
module.exports.TAKEN_UP = TAKEN_UP
