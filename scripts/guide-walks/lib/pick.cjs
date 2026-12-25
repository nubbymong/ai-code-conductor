// Which walks a run records, from the branch's name: guide-walks/all (every
// walk that has steps) or guide-walks/<name> (that walk). The name is matched
// against the walk files there are and never put into a command as text: what
// is written out comes from that list.
//
// The run records them on several runners at once: the walks of a machine on a
// runner of their own, the others shared out, four or more to a runner.
//
//   node scripts/guide-walks/lib/pick.cjs <branch name>   prints walks=a,b and matrix={...}
'use strict'

const fs = require('fs')
const path = require('path')

const WALKS = path.resolve(__dirname, '..', '..', '..', 'src', 'shared', 'guide', 'walks')
/** The walks that need a machine made on their runner. */
const MACHINE_WALKS = ['machines', 'remote-sessions']
const RUNNERS = 8
const EACH = 4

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

/** The runners of a run: each with the walks it records. */
function matrix(walks) {
  const own = walks.filter((w) => MACHINE_WALKS.includes(w))
  const rest = walks.filter((w) => !MACHINE_WALKS.includes(w))
  const runners = Math.min(RUNNERS, Math.ceil(rest.length / EACH))
  const include = []
  for (let i = 0; i < runners; i++) include.push({ shard: String(i + 1), walks: rest.filter((_, k) => k % runners === i).join(',') })
  if (own.length) include.push({ shard: 'machines', walks: own.join(',') })
  return { include }
}

module.exports = { MACHINE_WALKS, lists, pick, matrix }

if (require.main === module) {
  try {
    const walks = pick(process.argv[2])
    process.stdout.write(`walks=${walks.join(',')}\nmatrix=${JSON.stringify(matrix(walks))}\n`)
  } catch (e) {
    console.error(e.message)
    process.exit(1)
  }
}
