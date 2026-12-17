// Performance harness, CI half (scripts/perf, see README.md; 2.1.3-beta.40, OPT40 PR 1): the measure on a
// GitHub-hosted Windows runner, as the `perf-plan`, `perf-measure` and `perf-report` jobs of ci.yml run it.
// Each ci.yml step is one command of this file, so what they do is under test
// (tests/unit/scripts/perf-ci-measure.test.ts) and not only in YAML:
//
//   plan      from PERF_BUILDS, PERF_PARTS, PERF_QUICK and WINDOWS_INSTALLER: the legs (one per build and
//             part), their order and whether it is a quick check, written to $GITHUB_OUTPUT
//   get       --build <name> --dir <dir> [--artifact-dir <dir>]: a published build's installer downloaded
//             from this repository's own releases and refused, deleted, unless its SHA-256 is the one
//             pinned in builds.json; the candidate's is the one installer in the artifact the same run built
//   install   --build <name> --installer <file>: the pinned sum checked AGAIN, as the last thing before the
//             installer runs (silently, for this user), then the installed app found and written out
//   measure   --part probes|day --build <name> --exe <exe> --version <v> --root <root> --out <dir> --keep <dir> [--quick]:
//             run-matrix.cjs for one run, on a staging root of its own, then the seed's project folders put back,
//             the run's own report written beside its readings and the readings copied into --keep
//   report    --in <dir> --out <file> --order <names>: report.cjs --builds in the order given
//
// install and measure change the machine they run on, so they run only on a GitHub-hosted Windows runner (guard.cjs
// hostedRunnerRefusal) and refuse any other machine first, before anything is hashed, installed or run.
// The builds it downloads are the ones in builds.json, by SHA-256: a wrong sum stops the leg before
// anything is installed or run. The job has read-only permissions and no secret, and the harness it starts
// is given none (runEnv). Nothing is published.
'use strict'

const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { hostedRunnerRefusal } = require('./lib/guard.cjs')
const { spawnSync } = require('child_process')

const HERE = __dirname
const REPO = path.resolve(HERE, '..', '..')
const PIN_FILE = path.join(HERE, 'builds.json')
const CANDIDATE = 'candidate'
const PARTS = Object.freeze(['probes', 'day'])
const MAX_BUILDS = 3
const PRODUCT = 'AI Code Conductor'
const DEFAULT_BUILDS = '2.1.2,2.1.3-beta.39'
const DEFAULT_PARTS = 'probes,day'

/** The pinned builds: { <version>: { tag, file, bytes, sha256 } }. */
function loadPins(file = PIN_FILE) {
  const pins = JSON.parse(fs.readFileSync(file, 'utf8')).builds
  if (!pins || typeof pins !== 'object') throw new Error(`${file} has no builds`)
  return pins
}

const list = (text) => String(text).split(',').map((s) => s.trim()).filter(Boolean)

/**
 * The legs a dispatch plans, from its inputs (as environment variables; unset means the default): one
 * leg per build and part, in the order given. A probes leg runs the probes grid twice (the spread
 * between the two is what a cell is read against), a day leg runs the day once. The candidate is the
 * installer the same dispatch builds (`windows_installer`): without it there is nothing to measure.
 * Throws, naming the input, before any runner starts.
 */
function planLegs(env, pins = loadPins()) {
  const builds = list(env.PERF_BUILDS === undefined ? DEFAULT_BUILDS : env.PERF_BUILDS)
  if (!builds.length) throw new Error('PERF_BUILDS names no build')
  if (builds.length > MAX_BUILDS) throw new Error(`PERF_BUILDS: at most ${MAX_BUILDS} builds, not ${builds.length}`)
  const known = [...Object.keys(pins), CANDIDATE]
  const seen = new Set()
  for (const b of builds) {
    if (seen.has(b)) throw new Error(`PERF_BUILDS: ${b} twice`)
    seen.add(b)
    if (!known.includes(b)) throw new Error(`PERF_BUILDS: unknown build ${b}: one of ${known.join(', ')}`)
  }
  if (builds.includes(CANDIDATE) && env.WINDOWS_INSTALLER !== 'true') throw new Error('PERF_BUILDS: candidate needs the windows_installer input (the same dispatch builds the installer it measures)')
  const parts = list(env.PERF_PARTS === undefined ? DEFAULT_PARTS : env.PERF_PARTS)
  if (!parts.length) throw new Error('PERF_PARTS names no part')
  const seenParts = new Set()
  for (const p of parts) {
    if (seenParts.has(p)) throw new Error(`PERF_PARTS: ${p} twice`)
    seenParts.add(p)
    if (!PARTS.includes(p)) throw new Error(`PERF_PARTS: unknown part ${p}: one of ${PARTS.join(', ')}`)
  }
  const q = env.PERF_QUICK === undefined || env.PERF_QUICK === '' ? 'false' : env.PERF_QUICK
  if (q !== 'true' && q !== 'false') throw new Error(`PERF_QUICK must be true or false, not ${q}`)
  const quick = q === 'true'
  // The probes grid is about 41 minutes a run and the day about 2 h 45, each with the install, the
  // checkout and the dependencies in front; a quick check is under an hour.
  const timeoutMinutes = (part) => (quick ? 60 : part === 'probes' ? 130 : 210)
  const legs = builds.flatMap((build) => parts.map((part) => ({
    id: `${build}-${part}`, build, part, runs: part === 'probes' ? 2 : 1, label: build, quick, timeoutMinutes: timeoutMinutes(part), source: build === CANDIDATE ? 'installer' : 'published',
  })))
  return { legs, order: builds, quick }
}

/** Where a published build's installer is: this repository's own release, over https. */
function installerUrl(pin, env) {
  const server = String(env.GITHUB_SERVER_URL || '').replace(/\/+$/, '')
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(server)) throw new Error(`GITHUB_SERVER_URL must be an https address, not ${JSON.stringify(env.GITHUB_SERVER_URL || '')}`)
  const repo = String(env.GITHUB_REPOSITORY || '')
  const parts = repo.split('/')
  if (parts.length !== 2 || !parts.every((x) => /^[\w.-]+$/.test(x) && x !== '.' && x !== '..')) throw new Error(`GITHUB_REPOSITORY must be owner/name, not ${JSON.stringify(repo)}`)
  return `${server}/${repo}/releases/download/${pin.tag}/${pin.file}`
}

/** The SHA-256 of a file, as lower-case hex. */
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256')
    fs.createReadStream(file).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')))
  })
}

/** Throws unless `file` has the pinned sum. Nothing else is checked, and nothing runs. */
async function verifyInstaller(file, pin, deps = {}) {
  const got = String((await (deps.hash || sha256File)(file)) || '').toLowerCase()
  if (!/^[0-9a-f]{64}$/.test(got) || got !== String(pin.sha256).toLowerCase()) {
    throw new Error(`${path.basename(file)}: its SHA-256 ${got || '(not read)'} is not the pinned one ${pin.sha256}: refused, nothing was run`)
  }
}

/** Downloads a published installer into `dir` and refuses it, deleting it, unless its sum is the pinned one. Returns its path. */
async function fetchPinned(pin, dir, env, deps = {}) {
  const url = installerUrl(pin, env)
  const dest = path.join(dir, pin.file)
  await (deps.download || download)(url, dest)
  try {
    await verifyInstaller(dest, pin, deps)
  } catch (e) {
    ;(deps.remove || ((f) => fs.rmSync(f, { force: true })))(dest)
    throw e
  }
  return dest
}

/** Installs a published installer silently, for this user, once its sum is the pinned one: the check is the
 *  last thing before the installer runs, whatever happened to the file since it was fetched. */
async function installPinned(file, pin, deps = {}) {
  await verifyInstaller(file, pin, deps)
  const r = (deps.run || runInstaller)(file, ['/S'])
  if (r !== undefined && r !== null && r !== 0) throw new Error(`${path.basename(file)} /S exited ${r}`)
}

function runInstaller(file, args) {
  const r = spawnSync(file, args, { stdio: 'inherit', timeout: 15 * 60_000, windowsHide: true })
  if (r.error) throw r.error
  return r.status
}

/** GET url into dest (redirects followed: a release asset is served from another host). */
async function download(url, dest) {
  const { pipeline } = require('stream/promises')
  const { Readable } = require('stream')
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status} ${res.statusText}`)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest))
}

/** The installed app of this user: AI Code Conductor.exe in exactly one folder directly under
 *  %LOCALAPPDATA%\Programs (the folder's name is the installer's, and differs between builds). */
function findInstalledApp(env, fsx = fs) {
  const root = env.LOCALAPPDATA
  if (!root || !path.win32.isAbsolute(root)) throw new Error('LOCALAPPDATA is not a full path')
  const programs = path.win32.join(root, 'Programs')
  let dirs = []
  try { dirs = fsx.readdirSync(programs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { dirs = [] }
  const found = dirs.map((d) => path.win32.join(programs, d, `${PRODUCT}.exe`)).filter((f) => fsx.existsSync(f))
  if (found.length !== 1) throw new Error(`expected one ${PRODUCT}.exe directly under ${programs}'s folders, found ${found.length}${found.length ? ': ' + found.join(', ') : ''}`)
  return found[0]
}

const QUICK_PROBES = ['--settle', '30', '--mode-settle', '20', '--window', '20', '--profile', '20', '--starts', '1']
const QUICK_DAY = ['--day-minutes', '12', '--day-read-at', '2,6', '--day-rest', '2', '--window', '30']

/** run-matrix.cjs's arguments for one run of a part: the build under test and where its readings go,
 *  then the part's plan. The probes run 1, 10 and 25 tabs (the fill at 25, no focus windows); the day is
 *  ten tabs for two hours. A quick check shortens each so the harness can be seen to run. */
function matrixArgs({ part, quick = false, version, exe, label, out }) {
  const plan = part === 'probes' ? ['--probes', '--n', '1,10,25', '--focus-at', 'none', ...(quick ? QUICK_PROBES : [])]
    : part === 'day' ? ['--day', ...(quick ? QUICK_DAY : [])]
      : null
  if (!plan) throw new Error(`unknown part ${part}: one of ${PARTS.join(', ')}`)
  return ['--prepare', '--app-version', version, '--app-exe', exe, '--label', label, '--out', out, ...plan]
}

/** The environment the harness starts with: the runner's, without anything token-like, as a test machine, on `root`. */
function runEnv(root, env) {
  const out = {}
  for (const [k, v] of Object.entries(env)) if (!/TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(k)) out[k] = v
  return { ...out, CCC_PERF_TEST_VM: '1', CCC_STAGE_ROOT: root }
}

// ---- the commands ----

const argOf = (argv, name, required = true) => {
  const i = argv.indexOf(name)
  if (i < 0 || argv[i + 1] === undefined) { if (required) throw new Error(`${name} is needed`); return undefined }
  return argv[i + 1]
}

/** key=value into $GITHUB_OUTPUT (or the log, outside Actions). */
function setOutput(key, value) {
  const line = `${key}=${value}`
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, line + '\n')
  console.log(line)
}

function candidateInstaller(dir) {
  const found = fs.readdirSync(dir).filter((n) => /^AI-Code-Conductor-.*\.exe$/.test(n))
  if (found.length !== 1) throw new Error(`expected one installer in ${dir}, found ${found.length}`)
  return path.join(dir, found[0])
}

async function main(argv) {
  const [cmd] = argv
  // The two commands that change this machine for good ask first, before anything is hashed, run or restored.
  if (cmd === 'install' || cmd === 'measure') {
    const why = hostedRunnerRefusal({ platform: process.platform, env: process.env })
    if (why) throw new Error(why)
  }
  const pins = loadPins()
  if (cmd === 'plan') {
    const p = planLegs({ PERF_BUILDS: process.env.PERF_BUILDS, PERF_PARTS: process.env.PERF_PARTS, PERF_QUICK: process.env.PERF_QUICK, WINDOWS_INSTALLER: process.env.WINDOWS_INSTALLER }, pins)
    setOutput('matrix', JSON.stringify({ include: p.legs }))
    setOutput('order', p.order.join(' '))
    setOutput('quick', String(p.quick))
    console.log(`${p.legs.length} legs: ${p.legs.map((l) => l.id).join(', ')}${p.quick ? ' (a quick check)' : ''}`)
  } else if (cmd === 'get') {
    const build = argOf(argv, '--build')
    const dir = argOf(argv, '--dir')
    if (build === CANDIDATE) setOutput('installer', candidateInstaller(argOf(argv, '--artifact-dir')))
    else {
      if (!pins[build]) throw new Error(`unknown build ${build}`)
      const file = await fetchPinned(pins[build], dir, process.env)
      console.log(`${path.basename(file)}: SHA-256 is the pinned one`)
      setOutput('installer', file)
    }
  } else if (cmd === 'install') {
    const build = argOf(argv, '--build')
    const file = argOf(argv, '--installer')
    if (build === CANDIDATE) {
      if (!fs.existsSync(file)) throw new Error(`no installer at ${file}`)
      const r = runInstaller(file, ['/S'])
      if (r !== 0) throw new Error(`${path.basename(file)} /S exited ${r}`)
    } else {
      if (!pins[build]) throw new Error(`unknown build ${build}`)
      await installPinned(file, pins[build])
    }
    const exe = findInstalledApp(process.env)
    console.log(`installed: ${exe}`)
    setOutput('exe', exe)
    setOutput('version', build === CANDIDATE ? JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version : build)
  } else if (cmd === 'measure') {
    const part = argOf(argv, '--part')
    const root = argOf(argv, '--root')
    const args = matrixArgs({ part, quick: argv.includes('--quick'), version: argOf(argv, '--version'), exe: argOf(argv, '--exe'), label: argOf(argv, '--label'), out: argOf(argv, '--out') })
    const env = runEnv(root, process.env)
    console.log(`run-matrix.cjs ${args.join(' ')}`)
    const r = spawnSync(process.execPath, [path.join(HERE, 'run-matrix.cjs'), ...args], { env, stdio: 'inherit', windowsHide: true })
    // The project folders the seed made outside the root are put back, whatever the run did.
    spawnSync(process.execPath, [path.join(REPO, 'scripts', 'readme-shots', 'stage', 'seed.js'), '--restore'], { env, stdio: 'inherit', windowsHide: true })
    const out = argOf(argv, '--out')
    // This run's own report beside its readings, for whoever opens the folder (best effort: the table does not need it).
    if (fs.existsSync(path.join(out, 'run.json'))) spawnSync(process.execPath, [path.join(HERE, 'report.cjs'), out], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true })
    // The readings are kept, for the upload, whatever the run ended with.
    const keep = argOf(argv, '--keep', false)
    if (keep && fs.existsSync(out)) fs.cpSync(out, path.join(keep, path.basename(out)), { recursive: true })
    if (r.status !== 0) throw new Error(`run-matrix.cjs exited ${r.status}`)
  } else if (cmd === 'report') {
    const inDir = argOf(argv, '--in')
    const out = argOf(argv, '--out')
    const order = argOf(argv, '--order').split(/\s+/).filter(Boolean)
    for (const b of order) fs.mkdirSync(path.join(inDir, b), { recursive: true })
    const args = [path.join(HERE, 'report.cjs'), '--builds', ...order.map((b) => path.join(inDir, b)), '--out', out, ...(argv.includes('--quick') ? ['--quick'] : [])]
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true })
    if (r.status !== 0) throw new Error(`report.cjs exited ${r.status}`)
  } else {
    throw new Error('usage: ci-measure.cjs plan | get | install | measure | report')
  }
}

module.exports = { loadPins, planLegs, installerUrl, sha256File, verifyInstaller, fetchPinned, installPinned, findInstalledApp, matrixArgs, runEnv, PARTS, CANDIDATE }

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { console.error('ci-measure: ' + (e && e.message ? e.message : e)); process.exit(1) })
}
