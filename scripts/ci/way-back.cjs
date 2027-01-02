'use strict'
// The parts of .github/workflows/way-back.yml that are not the run itself
// (tests/e2e/way-back.spec.ts): checking what was asked, getting each version's
// package and checking its sum, and reading the run's record at the end.
//
//   node scripts/ci/way-back.cjs inputs            ASKED_NEW, ASKED_BUILD_RUN
//   node scripts/ci/way-back.cjs build --run <f> --artifacts <f>    REPO, BUILD_RUN
//     The two files hold what the API answers for that run and for its artifacts.
//     Fails unless it is a finished, green release.yml run of this repository,
//     started by hand, on a commit of this repository, that still holds the three
//     packages (the rules of the macOS and Linux update check). Writes `sha=` and
//     `branch=`.
//   node scripts/ci/way-back.cjs fetch             REPO, NEW, DEST, GH_TOKEN, and for a build BUILD_DIR, BUILD_RUN, BUILD_SHA, BUILD_BRANCH
//   node scripts/ci/way-back.cjs tokens --dir <folder>
//     Takes out of the folder's text files any that holds an invented token, before
//     the folder is uploaded, and fails where there was one.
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
/** The workflow whose packages a build run gives, and its artifacts of them. */
const BUILD_WORKFLOW = '.github/workflows/release.yml'
const BUILD_ARTIFACTS = ['windows-installer', 'linux-appimage', 'macos-dmg']
const MANIFEST_OF = { win32: 'latest.yml', linux: 'latest-linux.yml', darwin: 'latest-mac.yml' }
const COMMIT = /^[0-9a-f]{40}$/
const BRANCH = /^[0-9A-Za-z][0-9A-Za-z._\/-]{0,199}$/
/** The shape of the invented sign-in tokens of the check (tests/e2e/helpers/way-back-judges.ts, TOKENS). */
const TOKEN = /made-up-(access|refresh)-token-[a-z]+-[0-9]{12}/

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

/**
 * Why the run numbered `number` is not a build whose packages may be installed
 * here; null where it is. `run` and `listed` are the API's answers for the run
 * and for its artifacts.
 */
function buildProblem(number, run, listed, repo) {
  if (!RUN.test(String(number))) return 'not the number of a run'
  if (!repo || String(run?.id) !== String(number)) return 'the answer is not about the run that was asked for'
  if (run.repository?.full_name !== repo) return 'the run is not of this repository'
  if (run.head_repository?.full_name !== repo) return 'the run built a commit of another repository'
  if (run.path !== BUILD_WORKFLOW) return `the run is not of ${BUILD_WORKFLOW}`
  if (run.event !== 'workflow_dispatch') return 'the run was not started by hand'
  if (run.status !== 'completed' || run.conclusion !== 'success') return 'the run has not ended green'
  if (!COMMIT.test(String(run.head_sha))) return 'the run names no commit'
  if (!BRANCH.test(String(run.head_branch))) return 'the run names no branch'
  for (const name of BUILD_ARTIFACTS) {
    const held = (listed?.artifacts ?? []).filter((a) => a?.name === name && a.expired === false)
    if (held.length !== 1) return `the run holds ${held.length} artifacts named ${name} that have not expired`
  }
  return null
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

/** The number, commit and branch of the build run whose packages are taken, each checked. */
function buildOf(env) {
  const build = { run: String(env.BUILD_RUN ?? ''), commit: String(env.BUILD_SHA ?? ''), branch: String(env.BUILD_BRANCH ?? '') }
  if (!RUN.test(build.run) || !COMMIT.test(build.commit) || !BRANCH.test(build.branch)) throw new Error('the build run, its commit and its branch are needed')
  return build
}

/**
 * The package a build run of this repository made, taken from its artifact and
 * checked against its update manifest (the SHA-512 it gives). Its SHA-256 is
 * printed into the record.
 */
function fromBuild(dir, platform, build) {
  const names = fs.readdirSync(dir)
  const file = packageName(names, platform)
  const manifest = MANIFEST_OF[platform]
  if (!names.includes(manifest)) throw new Error(`the build has no update manifest (${manifest})`)
  const text = fs.readFileSync(path.join(dir, manifest), 'utf8')
  const version = manifestVersion(text)
  const listed = (require('js-yaml').load(text)?.files ?? []).filter((f) => f?.url === file)
  if (listed.length !== 1) throw new Error(`the manifest of the build does not list ${file} once`)
  if (crypto.createHash('sha512').update(fs.readFileSync(path.join(dir, file))).digest('base64') !== listed[0].sha512) {
    throw new Error(`${file}: its SHA-512 is not the one the build's manifest gives`)
  }
  const got = sha256File(path.join(dir, file))
  console.log(`${file}: SHA-256 ${got} (version ${version}, from run ${build.run}, commit ${build.commit})`)
  return { version, file: path.join(dir, file), sha256: got, source: `release.yml run ${build.run}`, build }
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
    new: env.BUILD_DIR ? fromBuild(env.BUILD_DIR, platform, buildOf(env)) : fromRelease(repo, env.NEW, platform, dest),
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

/** Why a run's record does not show a whole run; null where every step was read and the record says what ran. */
function notRun(record) {
  if (!record || typeof record !== 'object') return 'the run left no record'
  if (record.complete !== true) return 'the run did not reach its last reading'
  if (!Array.isArray(record.rows) || record.rows.length !== 6) return 'the record does not hold the six steps of the chain'
  if (!VERSION.test(String(record.new))) return 'the record does not say which version was the new one'
  if (!COMMIT.test(String(record.record?.check?.commit))) return 'the record does not say which commit of the check ran'
  if (!record.record?.runner?.image) return 'the record does not name the runner\'s image'
  if (!record.record?.startedAt || !record.record?.endedAt) return 'the record does not hold the start and end time'
  return null
}

/** The lines of the run's summary that say what ran: the check, the runner, the times and the build. */
function recordLines(record) {
  const r = record?.record
  if (!r) return []
  return [
    `New version: ${record.new}${r.build ? `, the packages of release.yml run ${r.build.run} (commit ${r.build.commit}, branch ${r.build.branch})` : ', from its release'}`,
    `The check: commit ${r.check?.commit}, run ${r.check?.run}`,
    `Runner: ${r.runner?.image} ${r.runner?.version ?? ''} (${r.runner?.system})`.trim(),
    `From ${r.startedAt} to ${r.endedAt ?? 'no end recorded'}`,
  ]
}

/** Every text file under `dir` that holds an invented token is emptied of it; the names are returned. */
function scrubTokens(dir) {
  const found = []
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const file = path.join(at, e.name)
      if (e.isDirectory()) { walk(file); continue }
      if (/\.png$/i.test(e.name)) continue
      if (!TOKEN.test(fs.readFileSync(file, 'utf8'))) continue
      fs.writeFileSync(file, 'left out: it held an invented token\n')
      found.push(path.relative(dir, file).replace(/\\/g, '/'))
    }
  }
  walk(dir)
  return found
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
  if (command === 'build') {
    const run = JSON.parse(fs.readFileSync(argOf(argv, '--run'), 'utf8'))
    const why = buildProblem(process.env.BUILD_RUN, run, JSON.parse(fs.readFileSync(argOf(argv, '--artifacts'), 'utf8')), process.env.REPO)
    if (why) throw new Error(why)
    const text = `sha=${run.head_sha}\nbranch=${run.head_branch}\n`
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, text)
    process.stdout.write(text)
    return
  }
  if (command === 'fetch') {
    fetchAll(process.env, process.platform)
    return
  }
  if (command === 'tokens') {
    const dir = argOf(argv, '--dir')
    if (!fs.existsSync(dir)) {
      console.log('nothing to upload')
      return
    }
    const found = scrubTokens(dir)
    if (found.length) throw new Error(`an invented token was in ${found.join(', ')}; taken out before the upload`)
    console.log('no invented token in what is uploaded')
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
    for (const line of recordLines(record)) console.log(`- ${line}`)
    console.log('')
    console.log(record?.table || 'No table: the run left none.')
    if (why) console.log(`\n**${why}.**`)
    for (const [title, list] of [['Faults', record?.faults], ['Notes', record?.notes]]) {
      if (Array.isArray(list) && list.length) console.log(`\n${title}:\n\n${list.map((l) => `- ${String(l).slice(0, 400)}`).join('\n')}`)
    }
    return
  }
  throw new Error('inputs, build, fetch, tokens, ran or summary')
}

module.exports = { VERSION, RUN, OLD, OLDER, DEFAULT_NEW, asked, packageName, sumsOf, manifestVersion, buildProblem, buildOf, fromBuild, scrubTokens, recordLines, notRun }

if (require.main === module) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(`way-back: ${e.message}`)
    process.exit(1)
  }
}
