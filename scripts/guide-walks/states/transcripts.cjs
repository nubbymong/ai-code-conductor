// The Transcripts walk shows a conversation from another machine: the sample
// machine the walks of the other machines use (before/linux-machine.cjs:
// studio.example, account dev), which the app here holds as one it has added,
// and one conversation of a session there, as the app keeps it on this computer.
// Nothing reaches a machine: the name is in the runner's hosts file only when a
// walk adds it, and this walk adds none.
'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const C = require('../../readme-shots/stage/content.js')

const DID = '5ca1ab1e5ca1ab1e5ca1ab1e5ca1ab1e'
const BUILDER = path.resolve(__dirname, '..', '..', 'readme-shots', 'stage', 'build-transcripts-db.py')

/** The record the app keeps of a machine added (remote-helper/machines.ts). */
const record = (now) => ({
  v: 1,
  installId: '0123456789abcdef0123456789abcdef',
  machines: [{
    did: DID, host: 'studio.example', port: 22, user: 'dev', label: 'studio', hostName: 'studio',
    os: 'Linux', arch: 'x86_64', home: '/srv/dev', shell: '/bin/bash', path: '/usr/local/bin:/usr/bin:/bin',
    helper: { version: '2.1.3-beta.45', sha256: 'a'.repeat(64), folder: '2.1.3-beta.45-aaaaaaaaaaaa' },
    check: { at: now - C.HOUR, ok: true },
  }],
})

/** The conversation, as the transcripts database takes a run. */
function run(file, now) {
  const startedAt = now - 5 * C.HOUR
  const turns = [
    ['user', 'message', 'Give the pricing page its own route and a test for it.'],
    ['assistant', 'message', 'I will look at how the routes are listed first.'],
    ['assistant', 'tool_call', '', 'Read', { file_path: '/srv/dev/projects/site/src/routes.ts' }],
    ['assistant', 'message', 'The routes are one list. I added /pricing to it, with a test that reads the list.'],
    ['user', 'message', 'Good. Run the tests.'],
    ['assistant', 'tool_call', '', 'Bash', { command: 'npm test' }],
    ['assistant', 'message', 'All tests pass.'],
  ]
  const rows = turns.map(([role, kind, content, toolName, input], i) => ({
    ts: startedAt + (i + 1) * 40000, role, kind, content, ...(toolName ? { toolName, toolMeta: JSON.stringify(input) } : {}),
  }))
  const alex = C.ACCOUNTS.find((a) => a.key === 'alex')
  return {
    sessionId: 'c0ffee00c0ffee00c0ffee00', configId: 'cfg-studio-site', configLabel: 'marketing', projectCwd: '/srv/dev/projects/site',
    accountEmail: alex.email, profileId: alex.id, provider: 'claude', machineId: DID,
    startedAt, endedAt: startedAt + 6 * C.MIN, path: file, rows,
  }
}

/** The database, from the sample history with this conversation in it (the seed built it without). */
const buildDb = (seed, db) => { execFileSync('python', [BUILDER, seed, db], { stdio: 'inherit', timeout: 120000 }) }

module.exports = function states({ stage, now = Date.now(), build = buildDb }) {
  fs.writeFileSync(path.join(stage.DATA, 'remote-machines.json'), JSON.stringify(record(now), null, 2))
  const file = path.join(stage.RUNNER, 'studio-site.jsonl')
  const entry = run(file, now)
  fs.writeFileSync(file, `${entry.rows.map((r) => JSON.stringify({ type: r.role, timestamp: new Date(r.ts).toISOString(), message: { role: r.role, content: r.content } })).join('\n')}\n`)
  const seed = path.join(stage.RUNNER, 'transcripts-seed.json')
  const doc = JSON.parse(fs.readFileSync(seed, 'utf8'))
  doc.runs = [...doc.runs.filter((r) => r.machineId !== DID), entry]
  fs.writeFileSync(seed, JSON.stringify(doc))
  build(seed, path.join(stage.DATA, 'transcripts.db'))
}
module.exports.DID = DID
