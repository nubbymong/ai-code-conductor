// The guide's stand-in on a real Windows console (node-pty), with the terminal
// that shows it, for guide-stand-in-conpty.test.ts. A copy of the stand-in and
// its stage file go into `root`, a folder of the caller's own; its home, app
// data and data folder are inside it, and it is given no settings file, so it
// runs no hook and opens no connection.
'use strict'

const fs = require('fs')
const path = require('path')
const { Terminal } = require('@xterm/headless')

const STAGE_DIR = path.resolve(__dirname, '..', '..', 'scripts', 'readme-shots', 'stage')
const COLUMNS = 146
const ROWS = 30
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/** Lays the stand-in out in `root`, on the sample session that waits for an answer. */
function lay(root) {
  const bin = path.join(root, 'bin')
  for (const d of [bin, path.join(root, 'home'), path.join(root, 'status')]) fs.mkdirSync(d, { recursive: true })
  for (const f of ['fake-claude.js', 'fake-guide.js', 'fake-mode.js', 'content.js']) fs.copyFileSync(path.join(STAGE_DIR, f), path.join(bin, f))
  const session = require(path.join(bin, 'content.js')).SESSIONS.find((s) => s.label === 'api-gateway')
  fs.writeFileSync(path.join(bin, 'fake-stage.json'), JSON.stringify({ mode: 'guide', root, home: path.join(root, 'home'), statusDir: path.join(root, 'status'), guide: { theme: 'dark', states: { [session.id]: 'needs-you' } } }))
  return session
}

/** Starts it in a console of `rows` rows. The terminal that shows it has ROWS
 *  rows throughout, as the app's has: the app takes a row from the program
 *  alone. `answered()` counts the cursor reports the terminal gave, so the
 *  questions the console passed on to it. */
function open(root, session, { rows = ROWS } = {}) {
  const pty = require('node-pty')
  const home = path.join(root, 'home')
  const term = new Terminal({ cols: COLUMNS, rows: ROWS, scrollback: 1000, allowProposedApi: true })
  const run = pty.spawn(process.execPath, [path.join(root, 'bin', 'fake-claude.js'), '--resume', session.resumeUuid], {
    name: 'xterm-256color',
    cols: COLUMNS,
    rows,
    cwd: root,
    env: { ...process.env, CLAUDE_MULTI_SESSION_ID: session.id, CCC_E2E_DATA_DIR: path.join(root, 'e2e-data'), HOME: home, USERPROFILE: home, APPDATA: path.join(root, 'appdata'), LOCALAPPDATA: path.join(root, 'localappdata') },
    useConpty: true,
  })
  let drewAt = Date.now()
  let reports = 0
  run.onData((d) => { drewAt = Date.now(); term.write(d) })
  term.onData((d) => {
    if (/\x1b\[\d+;\d+R/.test(d)) reports++
    run.write(d)
  })
  const ended = new Promise((done) => run.onExit(() => done()))
  const under = (words) => {
    const buffer = term.buffer.active
    let at = -1
    for (let i = 0; i < term.rows; i++) if ((buffer.getLine(buffer.viewportY + i)?.translateToString(true) || '').includes(words)) at = i
    return at < 0 ? -1 : term.rows - 1 - at
  }
  return {
    under,
    answered: () => reports,
    /** The program's rows alone, as the app takes a row away and gives it back. */
    rows(next) { run.resize(COLUMNS, next); drewAt = Date.now() },
    /** The screen holds `words`, and nothing has arrived or changed for `quiet` ms. */
    async stands(words, quiet = 800, within = 40000) {
      for (const end = Date.now() + within; !(under(words) >= 0 && Date.now() - drewAt >= quiet); await sleep(50)) {
        if (Date.now() > end) throw new Error(`the screen never stood with "${words}" on it`)
      }
    },
    async close() {
      run.kill()
      await Promise.race([ended, sleep(5000)])
      term.dispose()
    },
  }
}

module.exports = { lay, open, ROWS }
