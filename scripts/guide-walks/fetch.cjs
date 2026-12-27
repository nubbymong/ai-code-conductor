// From src/shared/guide/recorded.json to the two folders the page reads. The
// packs it names are taken from the run it names, or, when the run's files are
// gone, from that version's release file (guide-pictures-<version>.zip). Every
// pack is held to its size and SHA-256 before it is opened, then to its form,
// its pictures and its walk. The two folders are written only when every pack
// has passed, and then hold these packs and nothing else.
//
//   node scripts/guide-walks/fetch.cjs [--repo <checkout>]
//   node scripts/guide-walks/fetch.cjs --keep <folder>
//   node scripts/guide-walks/fetch.cjs --from <folder> [--zip <folder>]
//
// A release fetches once (release.yml): its gate keeps the packs as files
// (--keep, and `packs=<how many>` for the steps after it), each build takes them
// from that folder and holds them to the text again (--from), and the release
// job puts them in the release's own file (--from with --zip), which a later
// fetch asks for.
//
// It ends with 0 when what was asked is done, or when no pictures are accepted
// yet (a build that is no release needs none; --zip refuses that), and 1 when
// anything is refused.
'use strict'

const fs = require('fs')
const path = require('path')
const { REPO, RECORDED_FILE, FOLDERS, parseRecorded, sha256, checkPack } = require('./lib/recorded.cjs')
const { askGitHub, runPacks, releasePacks, releaseFile, zipEntries, storedZip } = require('./lib/github.cjs')
const { unpack } = require('./unpack.cjs')

/** The packs of a zip or of a folder (`entries`: { name, size, read() }) as the list names them, by name, or an Error. */
function packsOf(list, entries) {
  const wanted = new Map(list.packs.map((p) => [p.name, p]))
  const found = new Map()
  for (const entry of entries) {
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

/** The files of a folder of packs, in the shape zipEntries gives. */
function folderEntries(folder) {
  let listed
  try { listed = fs.readdirSync(folder, { withFileTypes: true }) } catch { throw new Error(`the folder of packs ${folder} is not there`) }
  return listed.map((d) => {
    if (!d.isFile()) throw new Error(`${d.name} in ${folder} is not a file`)
    const file = path.join(folder, d.name)
    return { name: d.name, size: fs.statSync(file).size, read: () => fs.readFileSync(file) }
  })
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

/** The packs as files in a folder of its own: nothing that is there already is written over or taken away. */
function write(folder, packs) {
  if (fs.existsSync(folder) && fs.readdirSync(folder).length) throw new Error(`${folder} is not empty`)
  fs.mkdirSync(folder, { recursive: true })
  for (const [name, data] of packs) fs.writeFileSync(path.join(folder, name), data)
}

/** Asked of GitHub: the run's own packs, or the release's file where the run has none. */
function download(list, ask) {
  let from = `the run ${list.run}`
  let zip = runPacks(ask, list.run)
  if (!zip) {
    from = `the release v${list.version}`
    zip = releasePacks(ask, list.version)
  }
  if (!zip) throw new Error(`neither the run ${list.run} nor the release v${list.version} has the packs`)
  return { from, entries: zipEntries(zip) }
}

function fetchPictures({ repo = REPO, ask = askGitHub, print = console.log, keep, from, zip, output } = {}) {
  try {
    const list = parseRecorded(fs.readFileSync(path.join(repo, RECORDED_FILE), 'utf8'))
    const said = (count) => { if (output) fs.appendFileSync(output, `packs=${count}\n`) }
    if (!list.packs.length) {
      // A release keeps a file of its pictures: with none there is no release.
      if (zip) throw new Error('no pictures are accepted yet: recorded.json holds no pack, so there is no file for the release')
      print('no pictures are accepted yet: recorded.json holds no pack, so nothing is fetched')
      said(0)
      return 0
    }
    const source = from ? { from: `the folder ${from}`, entries: folderEntries(from) } : download(list, ask)
    const packs = packsOf(list, source.entries)
    const walks = path.join(repo, 'src', 'shared', 'guide', 'walks')
    for (const [name, data] of packs) checkPack(data, name, walks)
    if (keep) {
      write(keep, packs)
      print(`${packs.size} pack(s) from ${source.from} kept in ${keep}`)
      said(packs.size)
    } else if (zip) {
      fs.mkdirSync(zip, { recursive: true })
      const file = path.join(zip, releaseFile(list.version))
      fs.writeFileSync(file, storedZip([...packs]))
      print(`${packs.size} pack(s) from ${source.from} put in ${file}`)
    } else {
      lay(repo, packs, walks)
      print(`${packs.size} pack(s) from ${source.from} laid out in ${FOLDERS.pictures} and ${FOLDERS.texts}`)
    }
    return 0
  } catch (e) {
    print(`refused: ${e.message}`)
    return 1
  }
}

module.exports = { fetchPictures }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const opts = {}
  let wrong = false
  for (const name of ['repo', 'keep', 'from', 'zip']) {
    const at = argv.indexOf(`--${name}`)
    if (at < 0) continue
    const value = argv.splice(at, 2)[1]
    if (!value || value.startsWith('--')) wrong = true
    else opts[name] = path.resolve(value)
  }
  if (wrong || argv.length || (opts.keep && (opts.from || opts.zip)) || (opts.zip && !opts.from)) {
    console.error('usage: node scripts/guide-walks/fetch.cjs [--repo <checkout>] [--keep <folder> | --from <folder> [--zip <folder>]]')
    process.exit(64)
  }
  process.exit(fetchPictures({ ...opts, output: process.env.GITHUB_OUTPUT }))
}
