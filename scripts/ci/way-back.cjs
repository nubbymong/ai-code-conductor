'use strict'
// The parts of .github/workflows/way-back.yml that are not the run itself
// (tests/e2e/way-back.spec.ts): checking what was asked, getting each version's
// package and checking its sum, and reading the run's record at the end.
//
//   node scripts/ci/way-back.cjs inputs            ASKED_NEW, ASKED_BUILD_RUN
//   node scripts/ci/way-back.cjs fetch             REPO, NEW, BUILD_DIR, DEST, GH_TOKEN
//   node scripts/ci/way-back.cjs ran --readings <f>
//   node scripts/ci/way-back.cjs summary --readings <f>
const { execFileSync } = require('child_process')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

/** A published version: three numbers, with or without -beta.N or -rc.N. */
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(-(beta|rc)\.\d{1,3})?$/
/** The number of a workflow run. */
const RUN = /^[0-9]{6,20}$/
/** The version the chain starts from, and the older one it goes back to. */
const OLD = '2.1.2'
const OLDER = '2.1.0'
const DEFAULT_NEW = '2.2.0-rc.2'

/** What was asked, checked; throws with the name of what was wrong. An input left out is the default. */
function asked(env) {
  const run = String(env.ASKED_BUILD_RUN ?? '').trim()
  const version = String(env.ASKED_NEW ?? '').trim()
  if (run && !RUN.test(run)) throw new Error('build_run is not the number of a run')
  if (version && !VERSION.test(version)) throw new Error('new is not a version')
  if (run && version) throw new Error('give new or build_run, not both')
  return { new: run ? '' : version || DEFAULT_NEW, build_run: run }
}

/** Which file of a release or a build is this system's package. */
function packageName(names, platform) {
  const want = platform === 'win32' ? /^AI-Code-Conductor-[0-9A-Za-z.-]+?\.exe$/
    : platform === 'linux' ? /^AI-Code-Conductor-[0-9A-Za-z.-]+-linux-x86_64\.AppImage$/
      : /^AI-?Code-?Conductor-[0-9A-Za-z.-]+-(mac|macos\d+)\.dmg$/
  const found = names.filter((n) => want.test(n))
  if (found.length !== 1) throw new Error(`${found.length} packages for ${platform} among: ${names.join(', ')}`)
  return found[0]
}

/** The sums a CHECKSUMS.txt lists, by file name. */
function sumsOf(text) {
  const out = new Map()
  for (const line of String(text).split('\n')) {
    const m = /^([0-9a-fA-F]{64})[ \t]+\*?(\S.*?)\s*$/.exec(line.trim())
    if (m) out.set(m[2].replace(/^.*[/\\]/, ''), m[1].toLowerCase())
  }
  return out
}

/** The version an update manifest (latest.yml and its siblings) names. */
function manifestVersion(text) {
  const m = /^version:\s*['"]?([0-9A-Za-z.-]+)['"]?\s*$/m.exec(String(text))
  if (!m || !VERSION.test(m[1])) throw new Error('the manifest of the build names no version')
  return m[1]
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

function gh(args) {
  execFileSync('gh', args, { stdio: 'inherit', timeout: 10 * 60_000 })
}

/** One published version's package, its sum checked against that release's CHECKSUMS.txt. */
function fromRelease(repo, version, platform, dest) {
  const dir = path.join(dest, version)
  fs.mkdirSync(dir, { recursive: true })
  gh(['release', 'download', `v${version}`, '--repo', repo, '--pattern', 'CHECKSUMS.txt', '--dir', dir])
  const sums = sumsOf(fs.readFileSync(path.join(dir, 'CHECKSUMS.txt'), 'utf8'))
  const file = packageName([...sums.keys()], platform)
  gh(['release', 'download', `v${version}`, '--repo', repo, '--pattern', file, '--dir', dir])
  const got = sha256File(path.join(dir, file))
  if (got !== sums.get(file)) throw new Error(`${file}: its SHA-256 is not the one its release's CHECKSUMS.txt gives`)
  console.log(`${file}: SHA-256 ${got}, as CHECKSUMS.txt of v${version} gives it`)
  return { version, file: path.join(dir, file), sha256: got, source: `release v${version}` }
}

/** The package a build of this repository made, taken from its artifact; its sum is printed into the record. */
function fromBuild(dir, platform) {
  const names = fs.readdirSync(dir)
  const file = packageName(names, platform)
  const manifest = names.find((n) => /\.yml$/.test(n))
  if (!manifest) throw new Error('the build has no update manifest')
  const version = manifestVersion(fs.readFileSync(path.join(dir, manifest), 'utf8'))
  const got = sha256File(path.join(dir, file))
  console.log(`${file}: SHA-256 ${got} (version ${version}, from a build)`)
  return { version, file: path.join(dir, file), sha256: got, source: 'a build of release.yml' }
}

/** Every package the chain installs, and packages.json saying which is which. */
function fetchAll(env, platform) {
  const dest = env.DEST
  const repo = env.REPO
  if (!dest || !repo) throw new Error('DEST and REPO are needed')
  if (!env.BUILD_DIR && !VERSION.test(env.NEW ?? '')) throw new Error('NEW is not a version')
  const packages = {
    old: fromRelease(repo, OLD, platform, dest),
    older: fromRelease(repo, OLDER, platform, dest),
    new: env.BUILD_DIR ? fromBuild(env.BUILD_DIR, platform) : fromRelease(repo, env.NEW, platform, dest),
  }
  if (packages.new.version === OLD || packages.new.version === OLDER) throw new Error('the new version is one the chain goes back to')
  fs.writeFileSync(path.join(dest, 'packages.json'), JSON.stringify(packages, null, 2))
  return packages
}

const argOf = (argv, name) => {
  const i = argv.indexOf(name)
  if (i < 0 || argv[i + 1] === undefined) throw new Error(`${name} is missing`)
  return argv[i + 1]
}

/** Why a run's record does not show a whole run; null where every step was read. */
function notRun(record) {
  if (!record || typeof record !== 'object') return 'the run left no record'
  if (record.complete !== true) return 'the run did not reach its last reading'
  if (!Array.isArray(record.rows) || record.rows.length !== 6) return 'the record does not hold the six steps of the chain'
  return null
}

function main(argv) {
  const [command] = argv
  if (command === 'inputs') {
    const out = asked(process.env)
    const text = Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join('')
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, text)
    process.stdout.write(text)
    return
  }
  if (command === 'fetch') {
    fetchAll(process.env, process.platform)
    return
  }
  if (command === 'ran' || command === 'summary') {
    let record = null
    try { record = JSON.parse(fs.readFileSync(argOf(argv, '--readings'), 'utf8')) } catch { /* said below */ }
    const why = notRun(record)
    if (command === 'ran') {
      if (why) throw new Error(why)
      console.log('every step of the chain was read')
      return
    }
    console.log(`### The way back, ${record?.leg ?? 'unknown system'}`)
    console.log('')
    console.log(record?.table || 'No table: the run left none.')
    if (why) console.log(`\n**${why}.**`)
    for (const [title, list] of [['Faults', record?.faults], ['Notes', record?.notes]]) {
      if (Array.isArray(list) && list.length) console.log(`\n${title}:\n\n${list.map((l) => `- ${String(l).slice(0, 400)}`).join('\n')}`)
    }
    return
  }
  throw new Error('inputs, fetch, ran or summary')
}

module.exports = { VERSION, RUN, OLD, OLDER, DEFAULT_NEW, asked, packageName, sumsOf, manifestVersion, notRun }

if (require.main === module) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(`way-back: ${e.message}`)
    process.exit(1)
  }
}
