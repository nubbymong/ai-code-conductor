// The small steps of ci.yml's update-keeps-sessions job (#871), kept out of the
// workflow so that no expression is ever spliced into a shell line.
//
//   node scripts/ci/update-target.cjs expect --from <version> --releases <file>
//     The version the installed <version> will take itself to: the newest
//     published release above it, ordered as the app's own update check orders
//     them (src/main/github-update.ts: a final release above rc above beta; a
//     final build is offered only final releases; a draft is never offered; a
//     release with no Windows installer is skipped). <file> holds the releases
//     list as `gh api repos/<owner>/<repo>/releases?per_page=100` answers it.
//     Writes `expect=` and `asset=` to GITHUB_OUTPUT. Fails, saying so, when
//     nothing newer is published: the app would not update at all.
//   node scripts/ci/update-target.cjs checksums --version <version> --file <CHECKSUMS.txt>
//     The pin of <version> in scripts/perf/builds.json against the release's own
//     CHECKSUMS.txt. Fails on a missing line or another sum.
'use strict'

const { readFileSync, appendFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

const ROOT = resolve(__dirname, '..', '..')
const TAG = /^v?(\d+)\.(\d+)\.(\d+)(?:-(beta|rc)(?:\.(\d+))?)?$/

/** A tag as the numbers it is ordered by, or null for a shape the app does not offer. */
function parseTag(tag) {
  const m = TAG.exec(String(tag))
  if (!m) return null
  const [, major, minor, patch, pre, n] = m
  return [Number(major), Number(minor), Number(patch), pre === 'beta' ? 2 : pre === 'rc' ? 3 : Infinity, n ? Number(n) : 0]
}

function compareTags(a, b) {
  const x = parseTag(a)
  const y = parseTag(b)
  if (!x || !y) return 0
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  return 0
}

/** The release the installed `from` would offer itself: { version, asset }, or null. */
function newestFor(releases, from) {
  const running = parseTag(from)
  if (!running) throw new Error(`not a version: ${JSON.stringify(from)}`)
  const finalOnly = running[3] === Infinity
  let best = null
  for (const r of releases) {
    if (r?.draft) continue
    const at = parseTag(r?.tag_name)
    if (!at || (finalOnly && at[3] !== Infinity) || compareTags(r.tag_name, from) <= 0) continue
    const asset = (r.assets ?? []).map((a) => a?.name).find((n) => typeof n === 'string' && /^AI-Code-Conductor-[0-9A-Za-z.-]+\.exe$/.test(n))
    if (!asset) continue
    if (!best || compareTags(r.tag_name, best.tag) > 0) best = { tag: r.tag_name, version: r.tag_name.replace(/^v/, ''), asset }
  }
  return best ? { version: best.version, asset: best.asset } : null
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
    const next = newestFor(releases, from)
    if (!next) throw new Error(`no published release is newer than ${from}: the installed app would not update, so this job cannot start from it`)
    output({ expect: next.version, asset: next.asset })
  } else if (what === 'checksums') {
    const version = argOf(argv, '--version')
    const pins = JSON.parse(readFileSync(join(ROOT, 'scripts', 'perf', 'builds.json'), 'utf8')).builds
    const pin = pins[version]
    if (!pin) throw new Error(`scripts/perf/builds.json pins no ${version}`)
    const why = checksumProblem(readFileSync(argOf(argv, '--file'), 'utf8'), pin)
    if (why) throw new Error(why)
    console.log(`${pin.file}: the pinned SHA-256 is the release's own`)
  } else {
    throw new Error('usage: update-target.cjs expect --from <v> --releases <file> | checksums --version <v> --file <CHECKSUMS.txt>')
  }
}

module.exports = { parseTag, compareTags, newestFor, checksumProblem }

if (require.main === module) {
  try { main(process.argv.slice(2)) } catch (e) {
    console.error(`update-target: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
