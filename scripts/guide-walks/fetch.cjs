// From src/shared/guide/recorded.json to the two folders the page reads. The
// packs it names are taken from the run it names, or, when the run's files are
// gone, from that version's release file (guide-pictures-<version>.zip). Every
// pack is held to its size and SHA-256 before it is opened, then to its form,
// its pictures and its walk. The two folders are written only when every pack
// has passed, and then hold these packs and nothing else.
//
//   node scripts/guide-walks/fetch.cjs [--repo <checkout>]
//
// It ends with 0 when the folders are written, or when no pictures are accepted
// yet (a build that is no release needs none), and 1 when anything is refused.
'use strict'

const fs = require('fs')
const path = require('path')
const { REPO, RECORDED_FILE, FOLDERS, parseRecorded, sha256, checkPack } = require('./lib/recorded.cjs')
const { askGitHub, runPacks, releasePacks, zipEntries } = require('./lib/github.cjs')
const { unpack } = require('./unpack.cjs')

/** The packs of a zip as the list names them, by name, or an Error. */
function packsOf(list, zip) {
  const wanted = new Map(list.packs.map((p) => [p.name, p]))
  const found = new Map()
  for (const entry of zipEntries(zip)) {
    const { name } = entry
    if (/[/\\]/.test(name) || name === '.' || name === '..') throw new Error(`${JSON.stringify(name)} leaves its folder`)
    const want = wanted.get(name)
    if (!want) throw new Error(`${name} is in the packs and not in recorded.json`)
    if (found.has(name)) throw new Error(`${name} is in the zip twice`)
    if (entry.size > want.size) throw new Error(`${name} is larger than recorded.json says (${entry.size} bytes, not ${want.size})`)
    if (entry.size !== want.size) throw new Error(`${name} is not of the size recorded.json says (${entry.size} bytes, not ${want.size})`)
    let data
    try { data = entry.read() } catch (e) { throw new Error(`${name} could not be read: ${e.message}`) }
    if (sha256(data) !== want.sha256) throw new Error(`${name} has another SHA-256 than recorded.json says`)
    found.set(name, data)
  }
  const missing = list.packs.filter((p) => !found.has(p.name)).map((p) => p.name)
  if (missing.length) throw new Error(`${missing.join(', ')}: missing from the packs`)
  return found
}

/** Lay the packs out in a folder beside the checkout's own, then put that in the
 *  place of the two the page reads. The texts go first and come last: a build in
 *  between has none, so it shows no picture rather than another's. */
function lay(repo, packs, walks) {
  const stage = fs.mkdtempSync(path.join(repo, '.guide-fetch-'))
  try {
    const to = { pictures: path.join(stage, 'pictures'), text: path.join(stage, 'texts'), walks }
    for (const data of packs.values()) unpack(data, to)
    const pictures = path.join(repo, FOLDERS.pictures)
    const texts = path.join(repo, FOLDERS.texts)
    fs.rmSync(texts, { recursive: true, force: true })
    fs.rmSync(pictures, { recursive: true, force: true })
    for (const [from, target] of [[to.pictures, pictures], [to.text, texts]]) {
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.renameSync(from, target)
    }
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

function fetchPictures({ repo = REPO, ask = askGitHub, print = console.log } = {}) {
  try {
    const list = parseRecorded(fs.readFileSync(path.join(repo, RECORDED_FILE), 'utf8'))
    if (!list.packs.length) {
      print('no pictures are accepted yet: recorded.json holds no pack, so nothing is fetched')
      return 0
    }
    let from = `the run ${list.run}`
    let zip = runPacks(ask, list.run)
    if (!zip) {
      from = `the release v${list.version}`
      zip = releasePacks(ask, list.version)
    }
    if (!zip) throw new Error(`neither the run ${list.run} nor the release v${list.version} has the packs`)
    const packs = packsOf(list, zip)
    const walks = path.join(repo, 'src', 'shared', 'guide', 'walks')
    for (const [name, data] of packs) checkPack(data, name, walks)
    lay(repo, packs, walks)
    print(`${packs.size} pack(s) from ${from} laid out in ${FOLDERS.pictures} and ${FOLDERS.texts}`)
    return 0
  } catch (e) {
    print(`refused: ${e.message}`)
    return 1
  }
}

module.exports = { fetchPictures }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--repo')
  const repo = at >= 0 ? argv.splice(at, 2)[1] : undefined
  if (argv.length || (at >= 0 && !repo)) {
    console.error('usage: node scripts/guide-walks/fetch.cjs [--repo <checkout>]')
    process.exit(64)
  }
  process.exit(fetchPictures(repo ? { repo: path.resolve(repo) } : {}))
}
