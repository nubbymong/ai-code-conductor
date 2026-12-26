// The release gate's question: does the commit at hand show what the Feature
// Guide's pictures were taken from? It compares the commit recorded.json names
// with HEAD over the one list of what the app is made of (lib/made-of.cjs), so
// anything of the app counts, the version and the changelog among them, and a
// document or the list of pictures itself does not.
//
//   node scripts/guide-walks/fits.cjs [--repo <checkout>] [--fetch]
//
// With --fetch (release.yml's gate, whose checkout holds one commit) the
// recorded commit is first asked of origin where it is not there.
//
// It ends with 0 when the pictures belong to this commit, 1 when they do not or
// were never accepted, and 2 when it could not be asked. It installs nothing:
// only the list of the guide entries behind a changed file (used-by.mjs) needs
// the checkout's packages.
'use strict'

const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { madeOf, RECORDED } = require('./lib/made-of.cjs')
const { REPO, RECORDED_FILE, parseRecorded, missingPacks, gitOf } = require('./lib/recorded.cjs')

const TODO = 'To do: push this commit to guide-walks/all, look at the sheets of what changed, accept the run (node scripts/guide-walks/accept.cjs <run> <folder>) and commit src/shared/guide/recorded.json.'
const WALK = /^src\/shared\/guide\/walks\/([^/]+)\.json$/

/** used-by's lines for these files ("walk: step 2 "Title", how, part"), or null
 *  where it could not say: it did not run, or crashed (with no packages). */
function usedByLines(files) {
  const lines = []
  for (let i = 0; i < files.length; i += 100) {
    const out = spawnSync(process.execPath, [path.join(__dirname, 'used-by.mjs'), ...files.slice(i, i + 100)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    // 20: no walk uses any of them (used-by.mjs's own code).
    if (out.status !== 0 && out.status !== 20) return null
    lines.push(...out.stdout.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim()))
  }
  return [...new Set(lines)]
}

/** A guide entry by the name a person reads. */
function entryName(repo, walk) {
  try { return JSON.parse(fs.readFileSync(path.join(repo, 'src', 'shared', 'guide', 'walks', `${walk}.json`), 'utf8')).name } catch { return walk }
}

function guideEntries(repo, differ, usedBy) {
  const lines = []
  const sources = []
  for (const file of differ) {
    const walk = WALK.exec(file)
    if (walk) lines.push(`Guide entry "${entryName(repo, walk[1])}": its walk file differs`)
    else if (file.includes('/')) sources.push(file)
  }
  const used = sources.length ? usedBy(sources) : []
  if (!used) return [...lines, 'Which steps press the other files could not be asked here: node scripts/guide-walks/used-by.mjs <file> ... says it where the packages are installed.']
  for (const line of used) {
    const at = line.indexOf(': ')
    lines.push(`Guide entry "${entryName(repo, line.slice(0, at))}", ${line.slice(at + 2)}`)
  }
  return lines
}

function fits({ repo = REPO, git = gitOf(repo), usedBy = usedByLines, print = console.log, fetch = false } = {}) {
  let list, then, now
  try {
    list = parseRecorded(fs.readFileSync(path.join(repo, RECORDED_FILE), 'utf8'))
    if (!list.packs.length) { print(`the pictures were never accepted: ${RECORDED_FILE} holds no pack. ${TODO}`); return 1 }
    const missing = missingPacks(list)
    if (missing.length) { print(`the accepted pictures are not whole, ${missing.length} pack(s) are missing: ${missing.join(', ')}. ${TODO}`); return 1 }
    then = git.tree(list.commit)
    if (!then && fetch) {
      git.fetch(list.commit)
      then = git.tree(list.commit)
    }
    now = git.tree('HEAD')
  } catch (e) {
    print(e.message)
    return 2
  }
  if (!then || !now) {
    print(`the commit the pictures were taken from is not in this checkout: git fetch origin ${list.commit}`)
    return 2
  }
  const differ = [...new Set([...then.keys(), ...now.keys()])]
    .filter((file) => madeOf(file) && file !== RECORDED && then.get(file) !== now.get(file))
    .sort()
  if (!differ.length) {
    print(`the pictures belong to this commit: nothing of the app differs from ${list.commit} (run ${list.run}, version ${list.version})`)
    return 0
  }
  print(`the pictures are of another state of the app: ${differ.length} file(s) differ from ${list.commit}, the commit they were taken from`)
  for (const file of differ) print(`  ${file}`)
  for (const line of guideEntries(repo, differ, usedBy)) print(line)
  print(TODO)
  return 1
}

module.exports = { fits, usedByLines }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--repo')
  const repo = at >= 0 ? argv.splice(at, 2)[1] : undefined
  const fetching = argv.indexOf('--fetch')
  if (fetching >= 0) argv.splice(fetching, 1)
  if (argv.length || (at >= 0 && !repo)) {
    console.error('usage: node scripts/guide-walks/fits.cjs [--repo <checkout>] [--fetch]')
    process.exit(2)
  }
  process.exit(fits({ ...(repo ? { repo: path.resolve(repo) } : {}), fetch: fetching >= 0 }))
}
