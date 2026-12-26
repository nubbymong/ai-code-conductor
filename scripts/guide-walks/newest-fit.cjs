// Which recorded pictures the guide-page check builds with: of each walk and
// theme, the newest pack that was recorded from the walk file of this tree (its
// SHA-256 is in the pack; lib/walk-hash.cjs). A pack of another walk is passed
// over, however new, and however many steps it has. The walks left without one
// are named, with why.
//
//   node scripts/guide-walks/newest-fit.cjs <out folder> [<run folder> ...]
//
// The run folders hold one run's packs each, the newest first. It installs
// nothing. It ends with 1 where no pack of any walk fits.
'use strict'

const fs = require('fs')
const path = require('path')
const { checkPack, THEMES } = require('./lib/recorded.cjs')
const { lists } = require('./lib/pick.cjs')
const { WALKS } = require('./lib/walk-hash.cjs')

function newestFit({ out, runs, walks = WALKS, print = console.log }) {
  const wanted = lists(walks).whole.flatMap((walk) => THEMES.map((theme) => `${walk}-${theme}`))
  let taken = 0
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
      taken += 1
      found = true
      break
    }
    if (!found) print(`no recording fits: ${name} (${why})`)
  }
  print(`${taken} of ${wanted.length} walk pictures have a recording that fits this tree`)
  return taken ? 0 : 1
}

module.exports = { newestFit }

if (require.main === module) {
  const [out, ...runs] = process.argv.slice(2)
  if (!out) {
    console.error('usage: node scripts/guide-walks/newest-fit.cjs <out folder> [<run folder> ...]')
    process.exit(64)
  }
  process.exit(newestFit({ out: path.resolve(out), runs: runs.map((r) => path.resolve(r)) }))
}
