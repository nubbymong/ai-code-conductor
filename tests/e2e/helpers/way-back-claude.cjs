'use strict'
// The stand-in for Claude Code of tests/e2e/way-back.spec.ts. It is put on the
// runner's PATH under the name claude. It answers --version, records each start
// (its folder and which account folder it was given, never anything else of its
// environment) and waits. It reaches no network and reads no sign-in's values.
const fs = require('fs')
const path = require('path')

const VERSION = '2.1.351'
const args = process.argv.slice(2)
const idOf = (dir) => /account-profiles[\\/](profile-[a-z0-9]+-[a-f0-9]+)/i.exec(dir || '')?.[1] || (dir ? 'not an account folder' : 'none')
const COMMANDS = ['auth', 'mcp', 'config', 'update', 'doctor', 'plugin', 'install']

let kind = 'other'
if (args.includes('--version') || args.includes('-v')) kind = 'version'
else if (process.stdin.isTTY && process.stdout.isTTY && !args.includes('-p') && !args.includes('--print') && !(args[0] && COMMANDS.includes(args[0]))) kind = 'session'

const fromUserProfile = idOf(process.env.USERPROFILE)
const fromHome = idOf(process.env.HOME)
const account = [fromUserProfile, fromHome].find((v) => v.startsWith('profile-')) || 'not an account folder'
try {
  fs.appendFileSync(path.join(__dirname, 'record.jsonl'), `${JSON.stringify({
    at: Date.now(), kind, cwd: process.cwd(), account, fromHome, fromUserProfile,
    args: args.filter((a) => a.startsWith('-')).concat(COMMANDS.includes(args[0]) ? args.slice(0, 2) : []),
  })}\n`)
} catch { /* the check reads no start, and faults it */ }

if (kind === 'version') {
  process.stdout.write(`${VERSION} (Claude Code)\n`)
  process.exit(0)
}
if (kind === 'other') {
  // Nothing else is answered: where the app asks for a sign-in state, it then reads it itself.
  process.stderr.write('stand-in Claude Code: it runs no model\n')
  process.exit(1)
}
process.stdout.write('stand-in Claude Code: session started. It waits.\r\n> ')
process.stdin.resume()
setInterval(() => {}, 60_000)
