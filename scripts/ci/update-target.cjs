// The small steps of ci.yml's update-keeps-sessions job (#871), kept out of the
// workflow so that no expression is ever spliced into a shell line.
//
//   node scripts/ci/update-target.cjs expect --from <version> --releases <file>
//     The version the installed <version> will take itself to, chosen as the
//     app's own update check chooses it (src/main/github-update.ts): the newest
//     published release above it that its channel offers (a final release above
//     rc above beta; a final build is offered only final releases; a draft is
//     never offered), and then that release's Windows installer, under any name
//     the app takes (INSTALLER_PREFIXES, read from its updater), the newest name
//     first. Where it has none, the app offers nothing, not the release below.
//     The names are this tree's, not those of the installed <version>: 2.1.2
//     does not take the AI-Dev-Conductor- name, so for a release that has only
//     that one this script names an installer 2.1.2 would not offer itself.
//     <file> holds the releases list as `gh api
//     repos/<owner>/<repo>/releases?per_page=100` answers it. Writes `expect=`
//     and `installer=` (that file's name) to GITHUB_OUTPUT. Fails, saying why,
//     when the app would not update at all.
//   node scripts/ci/update-target.cjs order --a <version> --b <version>
//     Prints 1, 0 or -1: the release scripts' order of the two.
//   node scripts/ci/update-target.cjs checksums --version <version> --file <CHECKSUMS.txt>
//     The pin of <version> in scripts/perf/builds.json against the release's own
//     CHECKSUMS.txt. Fails on a missing line or another sum.
'use strict'

const { readFileSync, appendFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const ROOT = resolve(__dirname, '..', '..')
// A tag's parts and the order of two, as the release scripts hold them (node 22.12 and later requires an .mjs).
const { parseReleaseTag: parseTag, compareReleaseTags } = require('../release-discord-notify.mjs')
// A name the steps after this one can hand on: a shell output, and the name the presser looks for.
const PLAIN_NAME = /^[0-9A-Za-z._+-]+$/

/** The names the app takes an installer under, read from its own updater so the two cannot part. */
function installerPrefixes() {
  const source = readFileSync(join(ROOT, 'src', 'main', 'github-update.ts'), 'utf8')
  const list = /^const INSTALLER_PREFIXES = \[([^\]]*)\]/m.exec(source)?.[1].match(/'[^']+'/g)?.map((s) => s.slice(1, -1))
  if (!list?.length) throw new Error('src/main/github-update.ts no longer declares INSTALLER_PREFIXES as this job reads it')
  return list
}

/** The Windows installer of `assets` the app would take: of the names it takes, the newest; null where there is none. */
function installerOf(assets) {
  const prefixes = installerPrefixes()
  const rank = (name) => prefixes.reduce((at, p, i) => (name.startsWith(p) ? i : at), -1)
  return (assets ?? []).map((a) => String(a?.name ?? '')).filter((n) => n.endsWith('.exe') && rank(n) >= 0).sort((a, b) => rank(b) - rank(a))[0] ?? null
}

/** 1 when a is above b, -1 when below, 0 when equal or when either is no tag. */
function compareTags(a, b) {
  return parseTag(a) && parseTag(b) ? Math.sign(compareReleaseTags(a, b)) : 0
}

/** The release the installed `from` would offer itself: { version, installer }. Throws the sentence saying why it would offer none. */
function newestFor(releases, from) {
  const running = parseTag(from)
  if (!running) throw new Error(`not a version: ${JSON.stringify(from)}`)
  const finalOnly = running[3] === Infinity
  let best = null
  for (const r of releases) {
    if (r?.draft) continue
    const at = parseTag(r?.tag_name)
    if (!at || (finalOnly && at[3] !== Infinity) || compareTags(r.tag_name, from) <= 0) continue
    if (!best || compareTags(r.tag_name, best.tag_name) > 0) best = r
  }
  if (!best) throw new Error(`no published release is newer than ${from}: the installed app would not update, so this job cannot start from it`)
  const version = best.tag_name.replace(/^v/, '')
  const installer = installerOf(best.assets)
  if (!installer) throw new Error(`the newest release, ${version}, has no Windows installer yet, so the app offers nothing`)
  if (!PLAIN_NAME.test(installer)) throw new Error(`the installer of ${version} has a name this job cannot hand on: ${JSON.stringify(installer)}`)
  return { version, installer }
}

/** Why `manifest` (a release's CHECKSUMS.txt) does not give `pin` its sum, or null. */
function checksumProblem(manifest, pin) {
  const sums = String(manifest).split('\n')
    .map((line) => /^([0-9a-fA-F]{64})[ \t]+\*?(\S.*?)\s*$/.exec(line.trim()))
    .filter((m) => m && m[2].replace(/^.*[/\\]/, '') === pin.file)
    .map((m) => m[1].toLowerCase())
  if (!sums.length) return `CHECKSUMS.txt has no line for ${pin.file}`
  if (sums.some((s) => s !== pin.sha256.toLowerCase())) return `CHECKSUMS.txt gives ${pin.file} another SHA-256 than the pin`
  return null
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
  const [what] = argv
  if (what === 'expect') {
    const from = argOf(argv, '--from')
    const releases = JSON.parse(readFileSync(argOf(argv, '--releases'), 'utf8'))
    if (!Array.isArray(releases)) throw new Error('the releases file does not hold a list')
    const best = newestFor(releases, from)
    output({ expect: best.version, installer: best.installer })
  } else if (what === 'order') {
    // As text: a number through console.log is coloured where the caller forces colours.
    process.stdout.write(`${compareTags(argOf(argv, '--a'), argOf(argv, '--b'))}\n`)
  } else if (what === 'checksums') {
    const version = argOf(argv, '--version')
    const pins = JSON.parse(readFileSync(join(ROOT, 'scripts', 'perf', 'builds.json'), 'utf8')).builds
    const pin = pins[version]
    if (!pin) throw new Error(`scripts/perf/builds.json pins no ${version}`)
    const why = checksumProblem(readFileSync(argOf(argv, '--file'), 'utf8'), pin)
    if (why) throw new Error(why)
    console.log(`${pin.file}: the pinned SHA-256 is the release's own`)
  } else {
    throw new Error('usage: update-target.cjs expect --from <v> --releases <file> | order --a <v> --b <v> | checksums --version <v> --file <CHECKSUMS.txt>')
  }
}

module.exports = { parseTag, compareTags, installerPrefixes, newestFor, checksumProblem, main }

if (require.main === module) {
  try { main(process.argv.slice(2)) } catch (e) {
    console.error(`update-target: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
