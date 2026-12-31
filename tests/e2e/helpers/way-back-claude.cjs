'use strict'
// The stand-in for Claude Code of tests/e2e/way-back.spec.ts. It is put on the
// runner's PATH under the name claude. It answers --version, records each start
// and waits. Of its environment a start records only which folder HOME and
// USERPROFILE name (an account's, the computer's own, another or none) and
// whether CLAUDE_CONFIG_DIR or a sign-in variable is set, never a value. It
// reaches no network and reads no sign-in's values.
const fs = require('fs')
const os = require('os')
const path = require('path')

const VERSION = '2.1.351'
/** The variables that would sign a session in by something else than the files of the home it is given. */
const SIGN_IN_VARIABLES = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_IDENTITY_TOKEN', 'ANTHROPIC_IDENTITY_TOKEN_FILE',
  'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR', 'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
]
const COMMANDS = ['auth', 'mcp', 'config', 'update', 'doctor', 'plugin', 'install']

/** The same folder, by its own path on disk; case tells nothing on Windows and macOS. */
function sameFolder(a, b) {
  const plain = (p) => {
    let at = path.resolve(p)
    try { at = fs.realpathSync(at) } catch { /* not there: compared as written */ }
    return process.platform === 'linux' ? at : at.toLowerCase()
  }
  return plain(a) === plain(b)
}

/** `own` is the computer's own home as the system records it, whatever the variables say. */
function folderOf(dir, own) {
  if (!dir) return 'none'
  const account = /account-profiles[\\/](profile-[a-z0-9]+-[a-f0-9]+)[\\/]?$/i.exec(dir)
  if (account) return account[1]
  return sameFolder(dir, own) ? 'the computer\'s own home' : 'another folder'
}

/** What a start records of its environment. */
function environmentRead(env, own) {
  return {
    fromHome: folderOf(env.HOME, own),
    fromUserProfile: folderOf(env.USERPROFILE, own),
    configDirSet: env.CLAUDE_CONFIG_DIR === undefined ? 'no' : 'yes',
    signInVarSet: SIGN_IN_VARIABLES.some((name) => env[name] !== undefined) ? 'yes' : 'no',
  }
}

module.exports = { folderOf, environmentRead, SIGN_IN_VARIABLES }

if (require.main === module) {
  const args = process.argv.slice(2)
  let kind = 'other'
  if (args.includes('--version') || args.includes('-v')) kind = 'version'
  else if (process.stdin.isTTY && process.stdout.isTTY && !args.includes('-p') && !args.includes('--print') && !(args[0] && COMMANDS.includes(args[0]))) kind = 'session'

  try {
    fs.appendFileSync(path.join(__dirname, 'record.jsonl'), `${JSON.stringify({
      at: Date.now(), kind, cwd: process.cwd(), ...environmentRead(process.env, os.userInfo().homedir),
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
}
