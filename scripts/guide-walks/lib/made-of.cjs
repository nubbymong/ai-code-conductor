// The one list of what the app and its recording are made of: every tracked
// file of the repository but the ones named here, which reach neither. A new
// folder therefore counts by itself. The recording workflow keys the app it
// built by this list without the walk files (a walk changes what is recorded,
// not the app), and pictures belong to a release only when nothing on the list
// differs from the commit they were taken from.
//
//   node scripts/guide-walks/lib/made-of.cjs key    prints key=... and version=...
'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const REPO = path.resolve(__dirname, '..', '..', '..')

/** What reaches neither the app nor the recording, and why. Nothing else is left out. */
const LEFT_OUT = [
  [/^docs\//, 'documents'],
  [/^[^/]+\.md$/, "the project's texts at the top"],
  [/^LICENSE$/, "the project's texts at the top"],
  [/^CONTEXT\.d\//, 'the running log'],
  [/^architecture\//, 'decision records'],
  [/^tests\//, 'tests'],
  [/^\.github\/(?!workflows\/guide-walks\.yml$)/, 'every workflow but the recording, and the settings of issues and reviews'],
  [/^\.claude\//, "the agents' own settings"],
  [/^\.husky\//, 'commit hooks'],
]
/** The walk files: they say what is recorded, and the recorded app is the same without them. */
const WALK_FILES = /^src\/shared\/guide\/walks\/[^/]+\.json$/
/** The one small text that names the pictures: written after the take, so no comparison holds it. */
const RECORDED = 'src/shared/guide/recorded.json'

const madeOf = (file) => !LEFT_OUT.some(([re]) => re.test(file))

/** `git ls-files -s -z` as { file, id } rows: the id is the file's content in git, whatever the line endings of a checkout. */
function parseStage(text) {
  return String(text).split('\0').filter(Boolean).map((row) => {
    const m = /^\d+ ([0-9a-f]+) \d+\t([\s\S]+)$/.exec(row)
    if (!m) throw new Error('git ls-files -s gave a row of another shape')
    return { id: m[1], file: m[2] }
  })
}

/** The key of the app a recording is made from. */
function buildKey(rows) {
  const lines = rows.filter((r) => madeOf(r.file) && !WALK_FILES.test(r.file) && r.file !== RECORDED).map((r) => `${r.id} ${r.file}`).sort()
  if (!lines.length) throw new Error('no file of the app is listed')
  return crypto.createHash('sha256').update(lines.join('\n')).digest('hex')
}

const tracked = (repo = REPO) => parseStage(execFileSync('git', ['-C', repo, 'ls-files', '-s', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))

module.exports = { LEFT_OUT, WALK_FILES, RECORDED, madeOf, parseStage, buildKey, tracked }

if (require.main === module) {
  if (process.argv[2] !== 'key') { console.error('usage: node scripts/guide-walks/lib/made-of.cjs key'); process.exit(2) }
  const { version } = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'))
  process.stdout.write(`key=guide-app-${buildKey(tracked()).slice(0, 32)}\nversion=${version}\n`)
}
