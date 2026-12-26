// The Sentinel walk needs a check that has found something: Sentinel is
// switched on, and its own state file says the installed versions are checked
// (so no analysis runs at the start) with one made-up warning about a Claude
// Code release. Its quoted line is the one the app's own tests use.
'use strict'

const fs = require('fs')
const path = require('path')

/** The versions the stand-ins answer (fake-claude.js, fake-guide-codex.js). */
const CLAUDE = '2.1.290'
const CODEX = '0.177.1'

module.exports = function states({ stage }) {
  const settings = path.join(stage.RES, 'CONFIG', 'settings.json')
  const data = JSON.parse(fs.readFileSync(settings, 'utf8'))
  data.sentinelEnabled = true
  fs.writeFileSync(settings, JSON.stringify(data, null, 2))
  const dir = path.join(stage.RES, 'sentinel')
  fs.mkdirSync(dir, { recursive: true })
  const at = Date.now() - 2 * 24 * 60 * 60 * 1000
  fs.writeFileSync(path.join(dir, 'sentinel-state.json'), JSON.stringify({
    lastSeenCcVersion: CLAUDE, highestCheckedCcVersion: CLAUDE,
    lastSeenCodexVersion: CODEX, highestCheckedCodexVersion: CODEX,
    analyzing: false, lastAnalysisAt: at, lastAnalysisError: null,
    findings: [{
      id: `cc:${CLAUDE}:1`, kind: 'compat', severity: 'warn', status: 'open', surface: 3,
      title: 'Status line payload drops cost',
      evidence: 'statusline payload drops cost',
      createdAt: at, ccVersionFrom: '2.1.278', ccVersionTo: CLAUDE,
    }],
  }, null, 2))
}
