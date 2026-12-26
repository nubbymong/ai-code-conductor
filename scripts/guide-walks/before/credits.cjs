// The Copilot credits walk: GitHub's answers on the runner come from a stand-in
// (../stand-in/github-api.cjs), which refuses every other machine.
'use strict'

const standIn = require('../stand-in/github-api.cjs')

module.exports = ({ env }) => standIn.install(env)
