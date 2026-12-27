// The README's pictures (scope: six of the app's own screens, cut out of the
// recordings). scripts/guide-walks/readme.json lists each: the walk, the step,
// the theme and the view of the walk it is cut by, its file in docs/screenshots
// and the words that say what it shows. The recorder measures those views
// (record.cjs), accept.cjs cuts the pictures out of the accepted packs with
// readme-cut.py, and recorded.json names each by its size and SHA-256.
'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const LIST_FILE = 'scripts/guide-walks/readme.json'
const PICTURES = 'docs/screenshots'
const FILE = /^guide-[a-z0-9-]+\.png$/
const KEYS = ['name', 'walk', 'step', 'theme', 'view', 'pad', 'file', 'alt']

const REPO = path.resolve(__dirname, '..', '..', '..')

/** A pad's four sides, top, right, bottom and left, or null where it is none. */
function sidesOf(pad) {
  const sides = Array.isArray(pad) ? pad : [pad, pad, pad, pad]
  return sides.length === 4 && sides.every((p) => Number.isInteger(p) && p >= 0) ? sides : null
}

/** The list of a checkout, or an Error that says what is wrong with it. */
function readList(repo = REPO) {
  const no = (why) => { throw new Error(`${LIST_FILE} ${why}`) }
  let list
  try { list = JSON.parse(fs.readFileSync(path.join(repo, LIST_FILE), 'utf8')) } catch { no('cannot be read') }
  if (!Array.isArray(list) || !list.length) no('lists no picture')
  const seen = new Set()
  for (const e of list) {
    const keys = Object.keys(e).filter((k) => k !== 'width').sort().join()
    if (keys !== [...KEYS].sort().join()) no(`has an entry without its ${KEYS.join(', ')} (and a width, where it is shown narrower than the page)`)
    if (!FILE.test(e.file)) no(`names a file that is none: ${JSON.stringify(e.file)}`)
    if (!['dark', 'light'].includes(e.theme)) no(`gives ${e.name} no theme`)
    if (!Number.isInteger(e.step) || e.step < 1) no(`gives ${e.name} no step`)
    if (!sidesOf(e.pad)) no(`gives ${e.name} no pad (a number, or one for the top, right, bottom and left)`)
    if (/["<>\r\n]/.test(e.alt) || !e.alt) no(`gives ${e.name} no words that can stand in an alt`)
    if (e.width !== undefined && !(Number.isInteger(e.width) && e.width > 0)) no(`gives ${e.name} no width`)
    for (const key of [e.name, e.file]) {
      if (seen.has(key)) no(`names ${key} twice`)
      seen.add(key)
    }
  }
  return list
}

/** The line README shows a picture by. */
const imageLine = (e) => `<img src="${PICTURES}/${e.file}" alt="${e.alt}"${e.width === undefined ? '' : ` width="${e.width}"`}>`

/** The views the list asks of a walk, by step number: the recorder measures them
 *  on that step, though the page looks through none of them. */
function viewsAsked(walk, list = readList()) {
  const asked = new Map()
  for (const e of list.filter((x) => x.walk === walk)) asked.set(e.step, [...(asked.get(e.step) || []), e.view])
  return asked
}

/** The box an entry's picture is cut by: its view as the pack holds it, widened by the pad. */
function boxOf(entry, header) {
  const view = header.views && header.views[entry.view]
  if (!view || !Array.isArray(view.b)) throw new Error(`${entry.walk} ${entry.theme}: the pack holds no view ${entry.view} for the README's ${entry.name}`)
  if (!header.steps.some((s) => s.n === entry.step)) throw new Error(`${entry.walk} ${entry.theme}: the pack holds no step ${entry.step} for the README's ${entry.name}`)
  const [x, y, w, h] = view.b
  const [top, right, bottom, left] = sidesOf(entry.pad)
  return [x - left, y - top, w + left + right, h + top + bottom]
}

/** Cut a job's pictures with Python (readme-cut.py needs Pillow, as the packer does). */
function cutWithPython(job, { run = execFileSync, env = process.env } = {}) {
  const file = path.join(path.dirname(job[0].out), 'job.json')
  fs.writeFileSync(file, JSON.stringify(job))
  const script = path.join(__dirname, '..', 'readme-cut.py')
  const programs = env.CCC_PYTHON ? [env.CCC_PYTHON] : ['python', 'python3']
  for (const [i, program] of programs.entries()) {
    try {
      run(program, ['-B', script, file], { stdio: ['ignore', 'pipe', 'pipe'] })
      return
    } catch (e) {
      if (e.code === 'ENOENT' && i + 1 < programs.length) continue
      const said = String(e.stderr || '').trim().split('\n').pop()
      throw new Error(`the README's pictures could not be cut: ${said || e.message}`)
    }
  }
}

/** Each listed picture, cut from `packs` (name to bytes, their headers in
 *  `headers`) into `into`: [{ name, size, sha256 }] in the list's order. */
function cutPictures({ list, packs, headers, into, sha256, cut = cutWithPython }) {
  const job = list.map((e) => {
    const name = `${e.walk}-${e.theme}.pack`
    const data = packs.get(name)
    const header = headers.get(name)
    if (!data || !header) throw new Error(`no pack ${name} for the README's ${e.name}`)
    const pack = path.join(into, name)
    fs.writeFileSync(pack, data)
    return { pack, step: e.step, box: boxOf(e, header), out: path.join(into, e.file) }
  })
  cut(job)
  return list.map((e) => {
    let data
    try { data = fs.readFileSync(path.join(into, e.file)) } catch { throw new Error(`the README's ${e.file} was not cut`) }
    return { name: e.file, size: data.length, sha256: sha256(data) }
  })
}

module.exports = { LIST_FILE, PICTURES, FILE, readList, imageLine, viewsAsked, boxOf, cutWithPython, cutPictures }
