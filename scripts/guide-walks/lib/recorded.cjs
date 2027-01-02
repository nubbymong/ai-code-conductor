// The list of the Feature Guide's accepted pictures
// (src/shared/guide/recorded.json): the one place that says its form, its limits
// and the two folders the page reads, and the checks of one pack. accept.cjs
// writes the list, fetch.cjs takes the packs it names into a build and fits.cjs
// holds a release to the commit it names.
'use strict'

const crypto = require('crypto')
const path = require('path')
const { spawnSync } = require('child_process')
const { RECORDED } = require('./made-of.cjs')
const { walkMismatch } = require('./walk-hash.cjs')
const { FILE } = require('./readme.cjs')
const { readPack } = require('../unpack.cjs')

const REPO = path.resolve(__dirname, '..', '..', '..')
const RECORDED_FILE = RECORDED
/** What the page reads (.gitignore names both): the pictures as the build's
 *  public files, and beside the page's code the texts that say what lies where. */
const FOLDERS = { pictures: 'src/renderer/public/guide-pictures', texts: 'src/renderer/guide/pictures' }
/** In bytes: the pictures of the whole guide in an installer, and one pack. */
const LIMITS = { whole: 30 * 1024 * 1024, pack: 4 * 1024 * 1024 }
const THEMES = ['dark', 'light']
const PACK_NAME = /^([a-z0-9-]+)-(dark|light)\.pack$/
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$/

/** The guide's features and the themes. types.ts holds types and plain data
 *  only, which Node reads as it is, so a job that installs no packages reads it
 *  too. */
function guideNames() {
  const types = require(path.join(REPO, 'src', 'shared', 'guide', 'types.ts'))
  return { names: [...types.GUIDE_NAMES], themes: [...THEMES] }
}

const hasKeys = (value, keys) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join() === [...keys].sort().join()

/** The topic of the guide's list that holds a feature, or null where none does. */
function topicOf(name) {
  const types = require(path.join(REPO, 'src', 'shared', 'guide', 'types.ts'))
  return types.GUIDE_TOPICS.find((t) => t.guides.includes(name))?.id ?? null
}

/** The list read from its text, or an Error that says what is wrong with it. */
function parseRecorded(text) {
  const no = (why) => { throw new Error(`recorded.json ${why}`) }
  let list
  try { list = JSON.parse(text) } catch { no('is not JSON') }
  const keys = ['v', 'run', 'commit', 'version', 'packs']
  if (!hasKeys(list, keys) && !hasKeys(list, [...keys, 'readme'])) no('has not the keys v, run, commit, version and packs (and readme, the README\'s pictures)')
  if (list.v !== 1) no('is not of form 1')
  if (!Array.isArray(list.packs)) no('has no list of packs')
  if (list.readme !== undefined) {
    if (!Array.isArray(list.readme)) no('has no list of README pictures')
    const pictured = new Set()
    for (const p of list.readme) {
      if (!hasKeys(p, ['name', 'size', 'sha256'])) no('has a README picture without its name, size and SHA-256 alone')
      if (typeof p.name !== 'string' || !FILE.test(p.name)) no(`names a README picture that is none: ${JSON.stringify(p.name)}`)
      if (pictured.has(p.name)) no(`names ${p.name} twice`)
      pictured.add(p.name)
      if (!Number.isSafeInteger(p.size) || p.size < 1 || p.size > LIMITS.pack) no(`gives ${p.name} no size a picture may have`)
      if (typeof p.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(p.sha256)) no(`gives ${p.name} no SHA-256`)
    }
  }
  if (!list.packs.length) {
    if (list.run !== null || list.commit !== null || list.version !== null) no('names a run, a commit or a version and no pack')
    if (list.readme && list.readme.length) no('names README pictures and no pack')
    return list
  }
  if (!Number.isSafeInteger(list.run) || list.run < 1) no('names no run')
  if (typeof list.commit !== 'string' || !/^[0-9a-f]{40}$/.test(list.commit)) no('names no commit')
  if (typeof list.version !== 'string' || !VERSION.test(list.version)) no('names no version')
  const features = new Set(guideNames().names)
  const seen = new Set()
  let whole = 0
  for (const pack of list.packs) {
    if (!hasKeys(pack, ['name', 'size', 'sha256'])) no('has a pack without its name, size and SHA-256 alone')
    const named = typeof pack.name === 'string' && PACK_NAME.exec(pack.name)
    if (!named || !features.has(named[1])) no(`names a pack that is none: no pack is called ${JSON.stringify(pack.name)}`)
    if (seen.has(pack.name)) no(`names ${pack.name} twice`)
    seen.add(pack.name)
    if (!Number.isSafeInteger(pack.size) || pack.size < 1) no(`gives ${pack.name} no size`)
    if (pack.size > LIMITS.pack) no(`gives ${pack.name} ${pack.size} bytes: too large, one pack is at most 4 MB`)
    if (typeof pack.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(pack.sha256)) no(`gives ${pack.name} no SHA-256`)
    whole += pack.size
  }
  if (whole > LIMITS.whole) no(`names ${whole} bytes of packs: the pictures are at most 30 MB in all`)
  return list
}

const formatRecorded = (list) => `${JSON.stringify(list, null, 2)}\n`

/** The packs a whole list holds: each feature, in both themes. */
function requiredPacks({ names, themes } = guideNames()) {
  return names.flatMap((n) => themes.map((t) => `${n}-${t}.pack`))
}

function missingPacks(list, guide) {
  const have = new Set(list.packs.map((p) => p.name))
  return requiredPacks(guide).filter((name) => !have.has(name))
}

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

const isAvif = (bytes) => bytes.length > 12 && bytes.toString('latin1', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('latin1', 8, 12))

/** A pack's header, after all that can be asked of the pack itself: its form
 *  (unpack.cjs), its name, that every file in it is a picture, and that it was
 *  recorded from the walk in `walks`. */
function checkPack(data, name, walks) {
  const { header, pictures } = readPack(data)
  if (`${header.feature}-${header.theme}.pack` !== name) throw new Error(`${name} holds the pack of ${header.feature} ${header.theme}`)
  for (const [file, bytes] of pictures) if (!isAvif(bytes)) throw new Error(`${name}: ${file} is not a picture (AVIF)`)
  const wrong = walkMismatch(header, walks)
  if (wrong) throw new Error(wrong)
  return header
}

/** git, as the tools ask it. A commit is a SHA-1 the callers have checked, or HEAD. */
function gitOf(repo = REPO) {
  const git = (args) => {
    const out = spawnSync('git', ['-C', repo, ...args], { maxBuffer: 256 * 1024 * 1024 })
    if (out.error) throw new Error(`git could not be run: ${out.error.message}`)
    return out
  }
  const failed = (what, out) => new Error(`git ${what} failed: ${String(out.stderr).trim().split('\n')[0]}`)
  const here = (commit) => git(['cat-file', '-e', `${commit}^{commit}`]).status === 0
  return {
    /** Asks origin for one commit (the callers have checked it is a SHA-1), for a checkout that holds one only. */
    fetch(commit) {
      const out = git(['fetch', '--no-tags', '--depth=1', 'origin', commit])
      if (out.status !== 0) throw failed('fetch', out)
    },
    /** Each file of a commit with its mode and content id, or null where the commit is not here. */
    tree(commit) {
      if (!here(commit)) return null
      const out = git(['ls-tree', '-r', '-z', '--full-tree', commit])
      if (out.status !== 0) throw failed('ls-tree', out)
      return new Map(String(out.stdout).split('\0').filter(Boolean).map((row) => {
        const tab = row.indexOf('\t')
        const [mode, , id] = row.slice(0, tab).split(' ')
        return [row.slice(tab + 1), `${mode} ${id}`]
      }))
    },
    /** Whether the commit is an ancestor of the one checked out: 'yes', 'no' or 'missing'. */
    isAncestor(commit) {
      if (!here(commit)) return 'missing'
      const out = git(['merge-base', '--is-ancestor', commit, 'HEAD'])
      if (out.status !== 0 && out.status !== 1) throw failed('merge-base', out)
      return out.status === 0 ? 'yes' : 'no'
    },
    /** A file's text as the commit holds it, or null. */
    show(commit, file) {
      const out = git(['show', `${commit}:${file}`])
      return out.status === 0 ? out.stdout.toString('utf8') : null
    },
  }
}

module.exports = { REPO, RECORDED_FILE, FOLDERS, LIMITS, THEMES, PACK_NAME, guideNames, topicOf, parseRecorded, formatRecorded, requiredPacks, missingPacks, sha256, checkPack, gitOf }
