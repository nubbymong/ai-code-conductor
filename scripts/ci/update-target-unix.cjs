// The steps of update-mac-linux.yml that pick and check what is published, kept
// out of the workflow so that no expression is spliced into a shell line. The
// macOS and Linux counterpart of update-target.cjs (which picks Windows
// installers only), with its tag order.
//
//   node scripts/ci/update-target-unix.cjs inputs
//     Checks what the run was asked for (ASKED_FROM: versions separated by spaces
//     or commas; ASKED_CHANNEL: beta or stable; an empty one is the default) and
//     writes `from=` (a JSON list) and `channel=` to GITHUB_OUTPUT.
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

const { readFileSync, appendFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { basename } = require('node:path')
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

/** What the run was asked for, each part checked before anything uses it. */
function asked(fromText, channelText) {
  const from = String(fromText || DEFAULT_FROM).split(/[ ,]+/).filter(Boolean)
  if (!from.length || from.length > 6) throw new Error(`name from one to six versions, not ${from.length}`)
  for (const v of from) if (!ASKED_VERSION.test(v)) throw new Error(`not a version: ${JSON.stringify(v)}`)
  if (new Set(from).size !== from.length) throw new Error('a version is named twice')
  const channel = String(channelText || DEFAULT_CHANNEL)
  if (!CHANNELS.includes(channel)) throw new Error(`not an update channel: ${JSON.stringify(channel)}`)
  return { from, channel }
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
    const { from, channel } = asked(process.env.ASKED_FROM, process.env.ASKED_CHANNEL)
    output({ from: JSON.stringify(from), channel })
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
    throw new Error('usage: update-target-unix.cjs inputs | expect --from <v> --releases <file> --platform linux|darwin --channel beta|stable | verify --file <f> --sums <CHECKSUMS.txt> | ran --readings <file>')
  }
}

module.exports = { asked, choose, ranToTheEnd }

if (require.main === module) {
  try { main(process.argv.slice(2)) } catch (e) {
    console.error(`update-target-unix: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
