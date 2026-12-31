// The steps of update-mac-linux.yml that pick and check what is published, kept
// out of the workflow so that no expression is spliced into a shell line. The
// macOS and Linux counterpart of update-target.cjs (which picks Windows
// installers only), with its tag order.
//
//   node scripts/ci/update-target-unix.cjs inputs
//     Checks what the run was asked for (ASKED_FROM: versions separated by spaces
//     or commas; ASKED_CHANNEL: beta or stable; an empty one is the default;
//     ASKED_BUILD_RUN: the number of a release.yml run, empty for none) and
//     writes `from=` (a JSON list), `channel=` and `build_run=` to GITHUB_OUTPUT.
//   node scripts/ci/update-target-unix.cjs build --run <file> --artifacts <file>
//     The two files hold what the API answers for the run BUILD_RUN and for its
//     artifacts. Fails unless it is a finished, green release.yml run of the
//     repository REPO, started by hand, on a commit of that repository, that
//     still holds both packages. Writes `sha=` (the commit it built).
//   node scripts/ci/update-target-unix.cjs package --dir <folder> --platform linux|darwin
//     <folder> holds one of those two artifacts. The one package in it, checked
//     against its update manifest (the version and the SHA-512). Writes `expect=`
//     and `asset=`.
//   node scripts/ci/update-target-unix.cjs expect --from <version> --releases <file> --platform linux|darwin --channel beta|stable
//     <file> holds the releases list as `gh api repos/<owner>/<repo>/releases?per_page=100`
//     answers it. The version the installed <version> will take itself to on
//     that channel, as src/main/github-update.ts chooses it (the newest
//     published release above it, on stable only a final one; a draft is never
//     offered), the file of that release for this platform, and the file of
//     <version> itself. Writes `expect=`, `asset=` and `old=` to GITHUB_OUTPUT.
//   node scripts/ci/update-target-unix.cjs verify --file <path> --sums <CHECKSUMS.txt>
//     Fails unless the file has the SHA-256 its release's CHECKSUMS.txt gives it.
//   node scripts/ci/update-target-unix.cjs ran --readings <readings.json>
//     Fails unless the run's readings hold its last one, so that a job whose
//     test was skipped or stopped on the way is not green.
'use strict'

const { readFileSync, appendFileSync, readdirSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { basename, join } = require('node:path')
const { parseTag, compareTags, checksumProblem } = require('./update-target.cjs')

const PLAIN_NAME = /^[0-9A-Za-z._+-]+$/
const FILE_OF = {
  linux: /^(AI-Code-Conductor|AI-Dev-Conductor)-[0-9A-Za-z.+-]+-linux-x86_64\.AppImage$/,
  darwin: /^(AICodeConductor|AIDevConductor)-[0-9A-Za-z.+-]+-macos\d+\.dmg$/,
}

const CHANNELS = ['beta', 'stable']
/** What a push runs; the same defaults as the workflow's inputs. */
const DEFAULT_FROM = '2.2.0-rc.1 2.1.2'
const DEFAULT_CHANNEL = 'beta'
const ASKED_VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(-(beta|rc)\.\d{1,3})?$/

/** The number of a workflow run. */
const RUN_NUMBER = /^[1-9][0-9]{5,19}$/
/** The workflow whose packages a new install takes, and its two artifacts of them. */
const BUILD_WORKFLOW = '.github/workflows/release.yml'
const BUILD_ARTIFACTS = ['macos-dmg', 'linux-appimage']
const MANIFEST_OF = { linux: 'latest-linux.yml', darwin: 'latest-mac.yml' }

/** What the run was asked for, each part checked before anything uses it. */
function asked(fromText, channelText, buildText) {
  const from = String(fromText || DEFAULT_FROM).split(/[ ,]+/).filter(Boolean)
  if (!from.length || from.length > 6) throw new Error(`name from one to six versions, not ${from.length}`)
  for (const v of from) if (!ASKED_VERSION.test(v)) throw new Error(`not a version: ${JSON.stringify(v)}`)
  if (new Set(from).size !== from.length) throw new Error('a version is named twice')
  const channel = String(channelText || DEFAULT_CHANNEL)
  if (!CHANNELS.includes(channel)) throw new Error(`not an update channel: ${JSON.stringify(channel)}`)
  const buildRun = String(buildText || '')
  if (buildRun && !RUN_NUMBER.test(buildRun)) throw new Error(`not the number of a run: ${JSON.stringify(buildRun)}`)
  return { from, channel, ...(buildRun ? { buildRun } : {}) }
}

/**
 * Why the run numbered `number` is not a build whose packages may be installed here; null where it is. `run` and
 * `listed` are the API's answers for the run and for its artifacts. Only a finished, green run of release.yml of this
 * repository, started by hand on one of its own commits: an artifact's name alone says nothing of who made it.
 */
function buildProblem(number, run, listed, repo) {
  if (!RUN_NUMBER.test(String(number))) return 'not the number of a run'
  if (!repo || String(run?.id) !== String(number)) return 'the answer is not about the run that was asked for'
  if (run.repository?.full_name !== repo) return 'the run is not of this repository'
  if (run.head_repository?.full_name !== repo) return 'the run built a commit of another repository'
  if (run.path !== BUILD_WORKFLOW) return `the run is not of ${BUILD_WORKFLOW}`
  if (run.event !== 'workflow_dispatch') return 'the run was not started by hand'
  if (run.status !== 'completed' || run.conclusion !== 'success') return 'the run has not ended green'
  for (const name of BUILD_ARTIFACTS) {
    const held = (listed?.artifacts ?? []).filter((a) => a?.name === name && a.expired === false)
    if (held.length !== 1) return `the run holds ${held.length} artifacts named ${name} that have not expired`
  }
  return null
}

/**
 * The one package of this system in `dir`, with the version its update manifest gives it. The manifest comes out of
 * the same artifact, so its SHA-512 shows the file is whole and is the one the build named, not who made it.
 */
function buildPackage(dir, platform) {
  const wanted = FILE_OF[platform]
  if (!wanted) throw new Error(`no such platform: ${JSON.stringify(platform)}`)
  const names = readdirSync(dir).filter((n) => wanted.test(n))
  if (names.length !== 1) throw new Error(`the build holds ${names.length} files for ${platform} under a name this check knows`)
  const [asset] = names
  if (!PLAIN_NAME.test(asset)) throw new Error(`a file name this job cannot hand on: ${JSON.stringify(asset)}`)
  const manifest = require('js-yaml').load(readFileSync(join(dir, MANIFEST_OF[platform]), 'utf8'))
  const version = String(manifest?.version ?? '')
  if (!ASKED_VERSION.test(version)) throw new Error(`the manifest of the build names no version: ${JSON.stringify(version)}`)
  const listed = (manifest.files ?? []).filter((f) => f?.url === asset)
  if (listed.length !== 1) throw new Error(`the manifest of the build does not list ${asset} once`)
  if (createHash('sha512').update(readFileSync(join(dir, asset))).digest('base64') !== listed[0].sha512) {
    throw new Error(`${asset}: its SHA-512 is not the one the build's manifest gives`)
  }
  return { expect: version, asset }
}

/** The one file of a release for this platform. Throws where there is none, or more than one. */
function fileOf(release, platform) {
  const wanted = FILE_OF[platform]
  if (!wanted) throw new Error(`no such platform: ${JSON.stringify(platform)}`)
  const names = (release.assets ?? []).map((a) => String(a?.name ?? '')).filter((n) => wanted.test(n))
  if (!names.length) throw new Error(`release ${release.tag_name} has no file for ${platform} under a name this check knows, so there is nothing to install`)
  if (names.length > 1) throw new Error(`release ${release.tag_name} has ${names.length} files for ${platform}`)
  if (!PLAIN_NAME.test(names[0])) throw new Error(`a file name this job cannot hand on: ${JSON.stringify(names[0])}`)
  return names[0]
}

function choose(releases, from, platform, channel) {
  if (!parseTag(from)) throw new Error(`not a version: ${JSON.stringify(from)}`)
  if (!CHANNELS.includes(channel)) throw new Error(`not an update channel: ${JSON.stringify(channel)}`)
  const published = releases.filter((r) => !r?.draft && parseTag(r?.tag_name))
  const old = published.find((r) => r.tag_name === `v${from}`)
  if (!old) throw new Error(`no published release v${from}`)
  let best = null
  for (const r of published) {
    // On stable only a final release is offered (a final tag has no rank).
    if (channel === 'stable' && parseTag(r.tag_name)[3] !== Infinity) continue
    if (compareTags(r.tag_name, from) > 0 && (!best || compareTags(r.tag_name, best.tag_name) > 0)) best = r
  }
  if (!best) throw new Error(`no published release on the ${channel} channel is newer than ${from}: the installed app would not update`)
  return { expect: best.tag_name.replace(/^v/, ''), asset: fileOf(best, platform), old: fileOf(old, platform) }
}

/** The last reading tests/e2e/update-mac-linux.spec.ts takes, once the app has been quit. */
const LAST_READING = 'after-quit'

/** Throws unless `text`, the run's readings, holds the last one. */
function ranToTheEnd(text) {
  let readings = null
  try { readings = JSON.parse(text) } catch { /* said below */ }
  if (!readings || typeof readings !== 'object') throw new Error('there are no readings to read: the test did not run')
  if (!Object.prototype.hasOwnProperty.call(readings, LAST_READING)) {
    throw new Error(`the readings do not hold the last one (${LAST_READING}): the test did not run to its end`)
  }
}

function argOf(argv, name) {
  const i = argv.indexOf(name)
  if (i < 0 || argv[i + 1] === undefined) throw new Error(`${name} is missing`)
  return argv[i + 1]
}

function output(pairs) {
  const text = Object.entries(pairs).map(([k, v]) => `${k}=${v}\n`).join('')
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text)
  process.stdout.write(text)
}

function main(argv) {
  if (argv[0] === 'inputs') {
    const { from, channel, buildRun } = asked(process.env.ASKED_FROM, process.env.ASKED_CHANNEL, process.env.ASKED_BUILD_RUN)
    output({ from: JSON.stringify(from), channel, build_run: buildRun ?? '' })
  } else if (argv[0] === 'build') {
    const run = JSON.parse(readFileSync(argOf(argv, '--run'), 'utf8'))
    const why = buildProblem(process.env.BUILD_RUN, run, JSON.parse(readFileSync(argOf(argv, '--artifacts'), 'utf8')), process.env.REPO)
    if (why) throw new Error(why)
    if (!/^[0-9a-f]{40}$/.test(String(run.head_sha))) throw new Error('the run names no commit')
    output({ sha: run.head_sha })
  } else if (argv[0] === 'package') {
    output(buildPackage(argOf(argv, '--dir'), argOf(argv, '--platform')))
  } else if (argv[0] === 'expect') {
    const releases = JSON.parse(readFileSync(argOf(argv, '--releases'), 'utf8'))
    if (!Array.isArray(releases)) throw new Error('the releases file does not hold a list')
    output(choose(releases, argOf(argv, '--from'), argOf(argv, '--platform'), argOf(argv, '--channel')))
  } else if (argv[0] === 'verify') {
    const file = argOf(argv, '--file')
    const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex')
    const why = checksumProblem(readFileSync(argOf(argv, '--sums'), 'utf8'), { file: basename(file), sha256 })
    if (why) throw new Error(why)
    console.log(`${basename(file)}: has the SHA-256 its release gives it`)
  } else if (argv[0] === 'ran') {
    const file = argOf(argv, '--readings')
    let text = ''
    try { text = readFileSync(file, 'utf8') } catch { /* no file: the test did not run */ }
    ranToTheEnd(text)
    console.log('the run reached its last reading')
  } else {
    throw new Error('usage: update-target-unix.cjs inputs | build --run <f> --artifacts <f> | package --dir <d> --platform linux|darwin | expect --from <v> --releases <file> --platform linux|darwin --channel beta|stable | verify --file <f> --sums <CHECKSUMS.txt> | ran --readings <file>')
  }
}

module.exports = { asked, choose, ranToTheEnd, buildProblem, buildPackage }

if (require.main === module) {
  try { main(process.argv.slice(2)) } catch (e) {
    console.error(`update-target-unix: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
