// Which recorded pictures the guide-page check builds with: of each walk and
// theme, the newest pack that was recorded from the walk file of this tree (its
// SHA-256 is in the pack; lib/walk-hash.cjs). A pack of another walk is passed
// over, however new, and however many steps it has. The walks left without one
// are named, with why, in the log and in the job's summary (GITHUB_STEP_SUMMARY),
// and the page shows them without pictures, as the app does.
//
//   node scripts/guide-walks/newest-fit.cjs <out folder> [<run folder> ...]
//   node scripts/guide-walks/newest-fit.cjs --own-runs <list.json> <owner/repo>
//
// The second prints the ids of that list of runs (GitHub's answer) that are of
// the repository itself, newest first, one a line.
//
// The run folders hold one run's packs each, the newest first. It installs
// nothing. It ends with 1 only where a case of the check has no walk to look at
// (tests/e2e/guide-page-walks.json), and says how to record one.
'use strict'

const fs = require('fs')
const path = require('path')
const { checkPack, THEMES } = require('./lib/recorded.cjs')
const { walkNames } = require('./lib/pick.cjs')
const { WALKS } = require('./lib/walk-hash.cjs')

/** The walks the check's cases look at. */
const NEEDS = path.join(__dirname, '..', '..', 'tests', 'e2e', 'guide-page-walks.json')

/** The cases with no walk to look at: none of its walks has a recording that
 *  fits in both themes and as many steps as the case takes. */
function unmet(needs, fitting, walks) {
  const steps = (walk) => JSON.parse(fs.readFileSync(path.join(walks, `${walk}.json`), 'utf8')).steps.length
  return Object.entries(needs).filter(([name, choices]) => name !== '$comment'
    && !choices.some(([walk, step]) => THEMES.every((theme) => fitting.has(`${walk}-${theme}`)) && steps(walk) >= step))
}

/** The ids of the runs in GitHub's answer that are this repository's own, newest first. */
function ownRuns(answer, repository) {
  return (answer.workflow_runs || [])
    .filter((run) => run.head_repository?.full_name === repository)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map((run) => run.id)
    .filter(Number.isInteger)
}

function newestFit({ out, runs, walks = WALKS, needs = JSON.parse(fs.readFileSync(NEEDS, 'utf8')), summary, print = console.log }) {
  const wanted = walkNames(walks).flatMap((walk) => THEMES.map((theme) => `${walk}-${theme}`))
  const fitting = new Set()
  const without = []
  for (const name of wanted) {
    const file = `${name}.pack`
    let why = 'no run holds it'
    let found = false
    for (const run of runs) {
      const from = path.join(run, file)
      if (!fs.existsSync(from)) continue
      const data = fs.readFileSync(from)
      try {
        checkPack(data, file, walks)
      } catch (e) {
        // The newest one that does not fit is the one to speak of.
        if (why === 'no run holds it') why = e.message
        continue
      }
      fs.mkdirSync(out, { recursive: true })
      fs.writeFileSync(path.join(out, file), data)
      print(`${file}: of the run ${path.basename(run)}`)
      fitting.add(name)
      found = true
      break
    }
    if (!found) {
      without.push(`${name} (${why})`)
      print(`no recording fits: ${without[without.length - 1]}`)
    }
  }
  const count = `${fitting.size} of ${wanted.length} walk pictures have a recording that fits this tree`
  print(count)
  const red = unmet(needs, fitting, walks)
  const cases = red.map(([name, choices]) => `"${name}" (${choices.map(([walk]) => walk).join(' or ')})`).join(', ')
  const why = `the guide-page check cannot run: no recording fits a walk of its case ${cases}. To record it, push this commit to a branch guide-walks/all (or guide-walks/<walk>) and run this job again once that run ends green.`
  if (red.length) print(why)
  if (summary) {
    const shown = without.length ? ['Shown without their pictures, as in the app:', '', ...without.map((w) => `- ${w}`)] : []
    fs.appendFileSync(summary, ['### The Feature Guide\'s recorded pictures', '', `${count}.`, '', ...shown, '', ...(red.length ? [why, ''] : [])].join('\n'))
  }
  return red.length ? 1 : 0
}

module.exports = { newestFit, ownRuns }

if (require.main === module) {
  if (process.argv[2] === '--own-runs') {
    const [list, repository] = process.argv.slice(3)
    if (!list || !repository) {
      console.error('usage: node scripts/guide-walks/newest-fit.cjs --own-runs <list.json> <owner/repo>')
      process.exit(64)
    }
    for (const id of ownRuns(JSON.parse(fs.readFileSync(list, 'utf8')), repository)) console.log(id)
    process.exit(0)
  }
  const [out, ...runs] = process.argv.slice(2)
  if (!out) {
    console.error('usage: node scripts/guide-walks/newest-fit.cjs <out folder> [<run folder> ...]')
    process.exit(64)
  }
  process.exit(newestFit({ out: path.resolve(out), runs: runs.map((r) => path.resolve(r)), summary: process.env.GITHUB_STEP_SUMMARY }))
}
