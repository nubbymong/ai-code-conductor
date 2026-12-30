// From a run of the recorder to src/shared/guide/recorded.json and the pages'
// pictures, given the run's number and the folder its artifacts were laid in:
//
//   gh run download <run> -D <folder>
//   CCC_SHOTS_DENYLIST=<private list> node scripts/guide-walks/accept.cjs <run> <folder> [--out <file>] [--repo <checkout>]
//
// It takes only a run of this repository's guide-walks.yml that ended green,
// started from guide-walks/all, of a commit that is an ancestor of the one
// checked out. The folder's packs must be the run's own and hold every feature
// in both themes, once each, recorded from the walks of this tree and the
// version of that commit, with every step of its walk, by number and title, each
// with its picture and its text. The run's text and the
// words each pack holds are read against the private list, a file outside the
// checkout; without it nothing is accepted. The pictures of the pages (readme.json)
// are then cut out of those packs with Python (readme-cut.py) into
// docs/screenshots, and recorded.json names each by its size and SHA-256. With
// --out both go beside that file and the checkout is left as it is. Nothing is
// written unless all of this passes.
//
// It ends with 0 when recorded.json is written, 1 when anything is refused and 2
// when there is no list, so nothing was checked.
'use strict'

const fs = require('fs')
const os = require('os')
const path = require('path')
const { PICTURES, readList, cutPictures, cutWithPython } = require('./lib/readme.cjs')
const { REPO, RECORDED_FILE, PACK_NAME, guideNames, requiredPacks, parseRecorded, formatRecorded, sha256, checkPack, gitOf } = require('./lib/recorded.cjs')
const { REPOSITORY, askGitHub, runPacks, zipEntries } = require('./lib/github.cjs')
const { checkRun, judge, stringsOf } = require('./lib/private-text.cjs')
const { loadDenyList } = require('../readme-shots/stage/scan-text.js')

const WORKFLOW = '.github/workflows/guide-walks.yml'
const BRANCH = 'guide-walks/all'

const no = (why) => { throw new Error(why) }

/** The run's commit, after all that is asked of the run itself. */
function commitOfRun(run, ask, git) {
  const info = ask(`actions/runs/${run}`)
  if (!info) no(`there is no run ${run}`)
  if (info.repository?.full_name !== REPOSITORY || info.head_repository?.full_name !== REPOSITORY) no(`run ${run} is not a run of ${REPOSITORY}`)
  if (String(info.path).split('@')[0] !== WORKFLOW) no(`run ${run} is not a run of guide-walks.yml`)
  if (info.status !== 'completed' || info.conclusion !== 'success') no(`run ${run} did not end green`)
  if (info.head_branch !== BRANCH) no(`run ${run} was not started from ${BRANCH}, which records every walk`)
  const commit = info.head_sha
  if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) no(`run ${run} names no commit`)
  const ancestor = git.isAncestor(commit)
  if (ancestor === 'missing') no(`the run's commit is not in this checkout: git fetch origin ${commit}`)
  if (ancestor !== 'yes') no(`the run's commit ${commit} is not an ancestor of the one checked out`)
  return commit
}

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name)
    return e.isDirectory() ? filesUnder(file) : [file]
  })
}

/** The folder's packs by name: each the name of a feature's, and once. */
function packsIn(files, features) {
  const packs = new Map()
  for (const file of files.filter((f) => f.endsWith('.pack'))) {
    const name = path.basename(file)
    const named = PACK_NAME.exec(name)
    if (!named || !features.includes(named[1])) no(`no pack is called ${name}`)
    if (packs.has(name)) no(`${name} stands twice in the folder`)
    packs.set(name, fs.readFileSync(file))
  }
  return packs
}

/** The folder's packs are the ones the run itself holds, byte for byte. */
function sameAsRun(packs, zip) {
  const seen = new Set()
  for (const entry of zipEntries(zip)) {
    const mine = packs.get(entry.name)
    if (!mine || seen.has(entry.name) || entry.size !== mine.length || !entry.read().equals(mine)) no(`${entry.name}: the folder's is not this run's (or it has none): lay the run's artifacts in a new folder`)
    seen.add(entry.name)
  }
  for (const name of packs.keys()) if (!seen.has(name)) no(`${name} is not this run's: the run holds no such pack`)
}

/** Each pack holds every step of its walk (`walks`), by number and title, and
 *  each of its steps has its picture in it and its text in the run's files. */
function wholeSteps(headers, files, walks) {
  const records = new Map()
  for (const file of files.filter((f) => path.basename(f) === 'steps.json')) {
    const dir = path.dirname(file)
    const walk = `${path.basename(path.dirname(dir))} ${path.basename(dir)}`
    // Two takes of one walk in a folder: which text belongs to the pack would be chance.
    if (records.has(walk)) no(`${walk}: steps.json stands twice in the folder`)
    records.set(walk, dir)
  }
  for (const header of headers.values()) {
    const walk = `${header.feature} ${header.theme}`
    const dir = records.get(walk)
    if (!dir) no(`${walk}: no steps.json in the folder`)
    let record
    try { record = JSON.parse(fs.readFileSync(path.join(dir, 'steps.json'), 'utf8')) } catch { no(`${walk}: steps.json cannot be read`) }
    if (record.walkSha256 !== header.walkSha256) no(`${walk}: the text in the folder is of another recording than the pack`)
    if (!Array.isArray(header.steps) || !header.steps.length) no(`${walk}: the pack holds no step`)
    // The walk file is the one the pack was recorded from (checkPack).
    const wanted = JSON.parse(fs.readFileSync(path.join(walks, `${header.feature}.json`), 'utf8')).steps
    wanted.forEach((want, i) => {
      if (!header.steps.some((step) => step.n === i + 1 && step.title === want.title)) no(`${walk}: the pack lacks step ${i + 1} "${want.title}" of its walk`)
    })
    if (header.steps.length !== wanted.length) no(`${walk}: the pack holds ${header.steps.length} steps, its walk ${wanted.length}`)
    for (const step of header.steps) {
      if (!Number.isInteger(step.n) || !Number.isInteger(step.still) || step.still < 1 || step.still > header.layers.length) no(`${walk}: a step of the pack has no picture`)
      if (!fs.existsSync(path.join(dir, `${String(step.n).padStart(2, '0')}-text.txt`))) no(`${walk}: step ${step.n} has no text in the folder`)
    }
  }
}

/** Nothing of the list, or of its rules, in the run's text or a pack's words.
 *  A picture's name and the walk's SHA-256 are numbers, not words. */
function nothingPrivate(folder, headers, terms) {
  const found = checkRun(folder, terms)
  for (const [name, header] of headers) {
    const { rules } = judge(name, '', terms, stringsOf({ ...header, images: undefined, walkSha256: undefined }))
    if (rules.length) found.push({ file: name, rules })
  }
  if (found.length) no(`private text in ${found.map((f) => `${f.file} (${f.rules.join(', ')})`).join('; ')}`)
}

/** The list a run is accepted with, or an Error. */
function listOf({ run, folder, repo, ask, git, terms }) {
  if (!/^[1-9]\d{0,14}$/.test(String(run))) no(`the run is a number, not ${JSON.stringify(run)}`)
  const id = Number(run)
  const commit = commitOfRun(id, ask, git)
  const version = JSON.parse(git.show(commit, 'package.json') || no(`the run's commit has no package.json`)).version
  const guide = guideNames()
  const files = filesUnder(folder)
  const packs = packsIn(files, guide.names)
  const zip = runPacks(ask, id)
  if (!zip) no(`run ${id}'s files are gone from GitHub: record the walks again`)
  sameAsRun(packs, zip)
  const missing = requiredPacks(guide).filter((name) => !packs.has(name))
  if (missing.length) no(`${missing.join(', ')}: missing from the run's packs`)
  const names = [...packs.keys()].sort()
  const headers = new Map()
  const walks = path.join(repo, 'src', 'shared', 'guide', 'walks')
  for (const name of names) {
    const header = checkPack(packs.get(name), name, walks)
    if (header.build !== version) no(`${name} was recorded from version ${header.build}, not ${version} of its commit`)
    headers.set(name, header)
  }
  wholeSteps(headers, files, walks)
  nothingPrivate(folder, headers, terms)
  return { list: { v: 1, run: id, commit, version, packs: names.map((name) => ({ name, size: packs.get(name).length, sha256: sha256(packs.get(name)) })) }, packs, headers }
}

function accept({ run, folder, repo = REPO, out, env = process.env, ask = askGitHub, git = gitOf(repo), print = console.log, cut = cutWithPython } = {}) {
  let terms
  try { terms = loadDenyList(env, repo).terms } catch {
    // Not the reason given: it names the list's file.
    print('CCC_SHOTS_DENYLIST names no private list that can be read outside the checkout: nothing is accepted')
    return 2
  }
  let made
  try {
    const { list, packs, headers } = listOf({ run, folder, repo, ask, git, terms })
    made = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-readme-'))
    const readme = cutPictures({ list: readList(repo), packs, headers, into: made, sha256, cut })
    const text = formatRecorded({ ...list, readme })
    parseRecorded(text)
    const target = out || path.join(repo, RECORDED_FILE)
    const pictures = out ? path.dirname(path.resolve(out)) : path.join(repo, PICTURES)
    fs.mkdirSync(pictures, { recursive: true })
    for (const p of readme) fs.copyFileSync(path.join(made, p.name), path.join(pictures, p.name))
    fs.writeFileSync(`${target}.new`, text)
    fs.renameSync(`${target}.new`, target)
    const bytes = list.packs.reduce((all, p) => all + p.size, 0)
    print(`accepted run ${list.run} (commit ${list.commit}, version ${list.version}): ${list.packs.length} packs, ${Math.round(bytes / 1024)} KB, written to ${out ? target : RECORDED_FILE}; ${readme.length} README pictures in ${out ? pictures : PICTURES}`)
    return 0
  } catch (e) {
    print(`refused: ${e.message}`)
    return 1
  } finally {
    if (made) fs.rmSync(made, { recursive: true, force: true })
  }
}

module.exports = { accept }

if (require.main === module) {
  const argv = process.argv.slice(2)
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : undefined }
  const out = opt('--out')
  const repo = opt('--repo')
  if (argv.length !== 2) {
    console.error('usage: node scripts/guide-walks/accept.cjs <run> <folder> [--out <file>] [--repo <checkout>]')
    process.exit(64)
  }
  process.exit(accept({ run: argv[0], folder: path.resolve(argv[1]), ...(out ? { out: path.resolve(out) } : {}), ...(repo ? { repo: path.resolve(repo) } : {}) }))
}
