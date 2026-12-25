// The Snap walk: Snap's page covers the screen at the screen's own scale, and
// the window has to stand whole on it, so the screen is made 1920 by 1080, as
// ci.yml's Snap job does it. Only a GitHub-hosted Windows runner is changed
// (the signs of one: ../stand-in/github-api.cjs).
'use strict'

const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const { refusal } = require('../stand-in/github-api.cjs')

const RESIZE = 'Set-DisplayResolution -Width 1920 -Height 1080 -Force'

/** Set the screen's size, or refuse where this machine may not be changed. */
function setScreen({ facts, run }) {
  const why = refusal(facts)
  if (why) throw new Error(`refusing: ${why}`)
  run('pwsh', ['-NoProfile', '-NonInteractive', '-Command', RESIZE], { stdio: 'inherit', timeout: 120000 })
}

module.exports = function before() {
  setScreen({ facts: { platform: process.platform, env: process.env, user: os.userInfo().username, exists: fs.existsSync }, run: execFileSync })
}
module.exports.setScreen = setScreen
