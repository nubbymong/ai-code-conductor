// Which walks and steps use a changed source file (or folder) or a feature map
// id, so a change says which steps to record again and read.
//
//   node scripts/guide-walks/used-by.mjs <path or map id> [...]
//
// A path matches the file a step names itself, and the "files" of the map
// feature behind a step's map id. A map id matches itself and what is under it.
//
// It ends with 0 when it lists uses, 20 when no walk uses anything asked (its
// own code, so that a crash, which ends with 1, is not read as "none") and 2 on
// a bad call.

import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const { loadMap } = createRequire(import.meta.url)('./lib/map.cjs')

/** fits.cjs reads this code as "no walk uses it". */
const NO_USE = 20
const asked = process.argv.slice(2)
if (!asked.length) {
  console.error('usage: node scripts/guide-walks/used-by.mjs <path or map id> [...]')
  process.exit(2)
}

const map = loadMap()
const WALKS = join(here, '..', '..', 'src', 'shared', 'guide', 'walks')
const walks = readdirSync(WALKS).filter((f) => f.endsWith('.json')).map((f) => ({ id: f.replace(/\.json$/, ''), ...JSON.parse(readFileSync(join(WALKS, f), 'utf8')) }))

/** Every part a walk names, with where it stands. */
function* refs(walk) {
  for (const [i, a] of (walk.sample?.setup || []).entries()) if (a.target) yield { at: `setup ${i + 1}`, how: 'target', t: a.target }
  for (const [name, view] of Object.entries(walk.views || {})) for (const t of view.parts) if (t !== 'window') yield { at: `view ${name}`, how: 'view', t }
  for (const [i, s] of walk.steps.entries()) {
    const at = `step ${i + 1} "${s.title}"`
    for (const a of s.acts) {
      if (a.target) yield { at, how: 'target', t: a.target }
      if (a.to) yield { at, how: 'target', t: a.to }
    }
    for (const t of s.shows || []) yield { at, how: 'shows', t }
  }
}

const under = (file, path) => file === path || file.startsWith(`${path}/`)
let none = true
for (const raw of asked) {
  const want = raw.replace(/\\/g, '/').replace(/\/+$/, '')
  const isPath = want.includes('/')
  const found = []
  for (const walk of walks) {
    for (const { at, how, t } of refs(walk)) {
      let via = null
      if (isPath) {
        if (t.file && under(t.file, want)) via = `${t.file} (${t.testid || t.uxid || t.tour || t.label || t.button || 'card'})`
        else if (t.map && map.get(t.map)?.files.some((f) => under(f, want))) via = t.map
      } else if (t.map && (t.map === want || t.map.startsWith(`${want}.`))) via = t.map
      if (via) found.push(`  ${walk.id}: ${at}, ${how}, ${via}`)
    }
  }
  const lines = [...new Set(found)]
  console.log(`${raw}: ${lines.length ? `${lines.length} use(s)` : 'no walk uses it'}`)
  for (const line of lines) console.log(line)
  if (found.length) none = false
}
process.exit(none ? NO_USE : 0)
