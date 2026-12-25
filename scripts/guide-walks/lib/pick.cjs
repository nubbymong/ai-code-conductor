// Which walks a run records, from the branch's name: guide-walks/all (every
// walk that has steps) or guide-walks/<name> (that walk). The name is matched
// against the walk files there are and never put into a command as text: what
// is written out comes from that list.
//
//   node scripts/guide-walks/lib/pick.cjs <branch name>   prints walks=a,b
'use strict'

const fs = require('fs')
const path = require('path')

const WALKS = path.resolve(__dirname, '..', '..', '..', 'src', 'shared', 'guide', 'walks')

/** The names of the walk files, and of those that have steps. */
function lists(dir = WALKS) {
  const all = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort()
  const whole = all.filter((n) => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8')).steps.length > 0)
  return { all, whole }
}

/** The walks of a branch name, or an Error that says why none. */
function pick(ref, dir = WALKS) {
  const m = /^guide-walks\/([a-z][a-z-]{0,40})$/.exec(String(ref || ''))
  if (!m) throw new Error('a run starts from a branch called guide-walks/all or guide-walks/<walk>')
  const { all, whole } = lists(dir)
  if (m[1] === 'all') return whole
  const name = all.find((n) => n === m[1])
  if (!name) throw new Error('that branch names no walk')
  if (!whole.includes(name)) throw new Error(`the walk ${name} has no steps yet`)
  return [name]
}

module.exports = { lists, pick }

if (require.main === module) {
  try { process.stdout.write(`walks=${pick(process.argv[2]).join(',')}\n`) } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
