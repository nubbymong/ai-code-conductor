// Performance harness, CI half (scripts/perf, see README.md; 2.1.3-beta.40, OPT40 PR 1): the measure on a
// GitHub-hosted Windows runner, as the `perf-plan`, `perf-measure` and `perf-report` jobs of ci.yml run it.
// Each ci.yml step is one command of this file, so what they do is under test
// (tests/unit/scripts/perf-ci-measure.test.ts) and not only in YAML:
//
//   plan      from PERF_BUILDS, PERF_PARTS, PERF_QUICK and WINDOWS_INSTALLER: the legs (ONE probes leg for
//             every build, one day leg for each), their order and whether it is a quick check, written to $GITHUB_OUTPUT
//             (a drawing or a terminals part is one leg for every build too)
//   get       --build <name> --dir <dir> [--artifact-dir <dir>]: a published build's installer downloaded
//             from this repository's own releases and refused, deleted, unless its SHA-256 is the one
//             pinned in builds.json; the candidate's is the one installer in the artifact the same run built
//   install   --build <name> --installer <file>: the pinned sum checked AGAIN, as the last thing before the
//             installer runs (silently, for this user), then the installed app found and written out
//   measure   --part probes|day|drawing --build <name> --exe <exe> --version <v> --root <root> --out <dir> --keep <dir> [--quick]:
//             run-matrix.cjs for one run, on a staging root of its own, then the seed's project folders put back,
//             the run's own report written beside its readings and the readings copied into --keep
//   probes    --order <names> --rounds <n> --temp <dir> --keep <dir> [--artifact-dir <dir>] [--quick]: the probes leg.
//             Every build in turn on THIS runner, the whole round again (A B C A B C): each run gets the installer
//             (once for each build), checks its sum and installs it, measures it on a staging root of its own (a clean
//             profile) and uninstalls it (its folder taken away and checked gone), so no build is measured on a runner
//             another build was not. The readings go to <keep>/<build>/probes-<round>. With --part drawing the
//             same turns run what draws the window (run-matrix.cjs --drawing), once for each build
//   report    --in <dir> --out <file> --order <names>: report.cjs --builds in the order given
//
// install, measure and probes change the machine they run on, so they run only on a GitHub-hosted Windows runner (guard.cjs
// hostedRunnerRefusal) and refuse any other machine first, before anything is hashed, installed, run or taken away.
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
const PARTS = Object.freeze(['probes', 'day', 'drawing', 'terminals'])
/** The parts that are ONE leg for every build in turn on one runner: how many rounds each runs. A drawing run
 *  reads the window as it is before and after every switch, so its spread is its own. */
const ONE_LEG = Object.freeze({ probes: 2, drawing: 1, terminals: 2 })
/** The rounds of a part that is one leg for every build, or null: only a part of that name, never one every object has (toString). */
const oneLegRounds = (part) => (Object.hasOwn(ONE_LEG, part) ? ONE_LEG[part] : null)
const MAX_BUILDS = 3
const PRODUCT = 'AI Code Conductor'
const DEFAULT_BUILDS = '2.1.2,2.1.3-beta.39'
const DEFAULT_PARTS = 'probes,day'
/** The longest a leg may be given: five hours (a hosted job may run six). */
const MAX_LEG_MINUTES = 300
/** What one run of the probes grid is given, install and uninstall included, for a leg's time limit: it took 28 min 41 s
 *  and 28 min 37 s on the runner (run 50041312030), and 10 min 15 s as a quick check (run 50060708450); the limit is generous. */
const PROBES_RUN_MINUTES = Object.freeze({ full: 40, quick: 15 })
/** One drawing run: about 68 minutes planned (every switch at 1 and at 10 tabs), about 13 as a quick check (run 50149583692 took under 10). */
const DRAWING_RUN_MINUTES = Object.freeze({ full: 90, quick: 20 })
/** One terminals run of a build (12, then 25 terminals), install and uninstall included: about 18 minutes planned. */
const TERMINALS_RUN_MINUTES = Object.freeze({ full: 30, quick: 15 })
/** What a day leg is given: its two hours took 2 h 13 min on the runner (run 50041312030). */
const DAY_LEG_MINUTES = Object.freeze({ full: 210, quick: 60 })
const LEG_SETUP_MINUTES = 15

/** The pinned builds: { <version>: { tag, file, sha256 } }. */
function loadPins(file = PIN_FILE) {
  const pins = JSON.parse(fs.readFileSync(file, 'utf8')).builds
  if (!pins || typeof pins !== 'object') throw new Error(`${file} has no builds`)
  return pins
}

const list = (text) => String(text).split(',').map((s) => s.trim()).filter(Boolean)

/**
 * The legs a dispatch plans, from its inputs (as environment variables; unset means the default), in the
 * order the parts are given. The probes are ONE leg for every build: the same build has read up to 30 %
 * apart between dispatches, even at the same clock, so a processor figure compares only with the other
 * builds of the same probes leg, and the spread beside a cell is two runs on one runner, so the builds are
 * measured in turn on the same runner and the whole round is run again (A B C A B C): the spread is the
 * two rounds. What draws the window (`drawing`) is one leg for every build too, one round, and plain terminals (`terminals`) are one too, both rounds after one unmeasured
 * pass (a quick check of two builds took 20 minutes without the pass, run 51806822717). The day is one leg for each build, run once. The candidate is the installer
 * the same dispatch builds (`windows_installer`): without it there is nothing to measure. Each leg's time
 * limit is its runs at what one took on the runner, with room; a limit over five hours is refused here,
 * before any runner starts (three builds are 255 minutes). Throws, naming the input.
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
  // The probes grid took 28.6 minutes a run on the runner (the limit gives each 40) and the day about
  // 2 h 13 (its limit is 3 h 30), each with the install, the checkout and the dependencies in front; a
  // quick check is under an hour.
  const kind = quick ? 'quick' : 'full'
  const legs = []
  for (const part of parts) {
    const rounds = oneLegRounds(part)
    if (rounds) {
      const timeoutMinutes = rounds * builds.length * { probes: PROBES_RUN_MINUTES, drawing: DRAWING_RUN_MINUTES, terminals: TERMINALS_RUN_MINUTES }[part][kind] + LEG_SETUP_MINUTES
      if (timeoutMinutes > MAX_LEG_MINUTES) throw new Error(`the ${part} leg of ${builds.length} builds needs ${timeoutMinutes} minutes: more than the ${MAX_LEG_MINUTES} a leg may have`)
      legs.push({
        id: part, name: `${part}: ${builds.join(', ')}`, build: 'all', builds: builds.join(' '), part, rounds, runs: rounds * builds.length,
        label: part, quick, timeoutMinutes, source: builds.includes(CANDIDATE) ? 'installer' : 'published',
      })
    } else {
      for (const build of builds) {
        legs.push({
          id: `${build}-${part}`, name: `${build}, ${part}`, build, builds: build, part, rounds: 1, runs: 1,
          label: build, quick, timeoutMinutes: DAY_LEG_MINUTES[kind], source: build === CANDIDATE ? 'installer' : 'published',
        })
      }
    }
  }
  return { legs, order: builds, quick }
}

/** The probes leg's turns: the whole round of builds, then the round again (A B C A B C), never a build twice in a row. */
function probesSchedule(order, rounds) {
  const turns = []
  for (let round = 1; round <= rounds; round++) for (const build of order) turns.push({ round, build })
  return turns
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
  await downloadWithRetry(url, dest, deps)
  try {
    await verifyInstaller(dest, pin, deps)
  } catch (e) {
    ;(deps.remove || ((f) => fs.rmSync(f, { force: true })))(dest)
    throw e
  }
  return dest
}

/** What a network error says beneath "fetch failed": its code and message, or null. */
const causeOf = (e) => {
  const c = e && e.cause
  if (!c) return null
  return c.code ? `${c.code}: ${c.message}` : (c.message || String(c))
}

/** Waits (ms) before the second and third attempt at a download: a runner's network fails once in a while (run 50076018327's first download of a
 *  pinned installer ended with "fetch failed" and cost that build a round). A wrong SHA-256 is a refusal, not a network error, and is never fetched again. */
const DOWNLOAD_WAITS_MS = Object.freeze([5000, 20000])

async function downloadWithRetry(url, dest, deps = {}) {
  const get = deps.download || download
  const remove = deps.remove || ((f) => fs.rmSync(f, { force: true }))
  const wait = deps.wait || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const attempts = DOWNLOAD_WAITS_MS.length + 1
  for (let attempt = 1; ; attempt++) {
    try {
      await get(url, dest)
      return
    } catch (e) {
      // What a failed attempt left is never hashed or kept.
      try { remove(dest) } catch { /* nothing was written */ }
      const why = `${messageOf(e)}${causeOf(e) ? ` (${causeOf(e)})` : ''}`
      if (attempt >= attempts) throw new Error(`${url}: ${attempts} attempts failed, the last: ${why}`)
      console.log(`download of ${path.basename(dest)} failed (${why}); trying again in ${DOWNLOAD_WAITS_MS[attempt - 1] / 1000} s`)
      await wait(DOWNLOAD_WAITS_MS[attempt - 1])
    }
  }
}

/** Installs a published installer silently, for this user, once its sum is the pinned one: the check is the
 *  last thing before the installer runs, whatever happened to the file since it was fetched. */
async function installPinned(file, pin, deps = {}) {
  await verifyInstaller(file, pin, deps)
  const r = (deps.run || runInstaller)(file, ['/S'])
  if (r !== 0) throw new Error(`${path.basename(file)} /S exited ${r}`)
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
  const found = installedApps(env, fsx)
  if (found.length !== 1) throw new Error(`expected one ${PRODUCT}.exe directly under ${programsDir(env)}'s folders, found ${found.length}${found.length ? ': ' + found.join(', ') : ''}`)
  return found[0]
}

/** This user's Programs folder (%LOCALAPPDATA%\Programs), where the installer puts the app. */
function programsDir(env) {
  const root = env.LOCALAPPDATA
  if (!root || !path.win32.isAbsolute(root)) throw new Error('LOCALAPPDATA is not a full path')
  return path.win32.join(root, 'Programs')
}

/** Every AI Code Conductor.exe directly in a folder of this user's Programs: none, one or several. */
function installedApps(env, fsx = fs) {
  const programs = programsDir(env)
  let dirs = []
  try { dirs = fsx.readdirSync(programs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) } catch { dirs = [] }
  return dirs.map((d) => path.win32.join(programs, d, `${PRODUCT}.exe`)).filter((f) => fsx.existsSync(f))
}

const QUICK_PROBES = ['--settle', '30', '--mode-settle', '20', '--window', '20', '--profile', '20', '--starts', '1']
const QUICK_DRAWING = ['--settle', '20', '--window', '15', '--draw-switches', 'still-meters,no-sidebar', '--draw-trace', '5']
const QUICK_DAY = ['--day-minutes', '12', '--day-read-at', '2,6', '--day-rest', '2', '--window', '30']
const QUICK_TERMINALS = ['--settle', '20', '--window', '30']
/** The pass a terminals leg starts with and does not count: 12 terminals opened and closed, as the first run on a new runner opens cold shells that keep more memory. */
const WARM_TERMINALS = ['--n', '12', ...QUICK_TERMINALS]

/** run-matrix.cjs's arguments for one run of a part: the build under test and where its readings go,
 *  then the part's plan. The probes run 1, 10 and 25 tabs (the fill at 25, no focus windows); the day is
 *  ten tabs for two hours. A quick check shortens each so the harness can be seen to run. */
function matrixArgs({ part, quick = false, warm = false, version, exe, label, out }) {
  // The probes end with the restore reading (WAIT42 PR 7): twenty sessions saved and started again, read from outside the app.
  const plan = part === 'probes' ? ['--probes', '--n', '1,10,25', '--focus-at', 'none', '--restore-at', '20', ...(quick ? QUICK_PROBES : [])]
    : part === 'day' ? ['--day', ...(quick ? QUICK_DAY : [])]
      : part === 'drawing' ? ['--drawing', ...(quick ? QUICK_DRAWING : [])]
        : part === 'terminals' ? ['--terminals', ...(warm ? WARM_TERMINALS : quick ? QUICK_TERMINALS : [])]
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

const candidateVersion = () => JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version
const messageOf = (e) => (e && e.message ? e.message : String(e))

/** A build's installer file: a published build's downloaded and its sum checked (into `temp`), the candidate's the one in the artifact. */
async function getInstaller(build, { temp, artifactDir, env }, deps = {}) {
  if (build === CANDIDATE) {
    if (!artifactDir) throw new Error('--artifact-dir is needed for the candidate')
    return candidateInstaller(artifactDir)
  }
  const pin = loadPins()[build]
  if (!pin) throw new Error(`unknown build ${build}`)
  return fetchPinned(pin, path.join(temp, 'perf-installer'), env, deps)
}

/** Installs a build (a published one only once its sum is the pinned one again, the candidate's from this run's own installer)
 *  silently, for this user, and finds the app it put in Programs: { exe, version }. */
async function installBuild(build, file, env, deps = {}) {
  if (build === CANDIDATE) {
    if (!fs.existsSync(file)) throw new Error(`no installer at ${file}`)
    const r = (deps.run || runInstaller)(file, ['/S'])
    if (r !== 0) throw new Error(`${path.basename(file)} /S exited ${r}`)
  } else {
    const pin = loadPins()[build]
    if (!pin) throw new Error(`unknown build ${build}`)
    await installPinned(file, pin, deps)
  }
  return { exe: findInstalledApp(env), version: build === CANDIDATE ? candidateVersion() : build }
}

/** Ends whatever still runs from `dir` (the app, its helper and its holders: files in use would stop the uninstall). Best effort. */
function stopProcessesUnder(dir) {
  const script = "$d = $env:PERF_DIR.TrimEnd([char]92) + [char]92; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Start-Sleep -Seconds 2"
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, PERF_DIR: dir }, stdio: 'inherit', windowsHide: true, timeout: 120_000 })
}

/** Runs an uninstaller and waits for it: Start-Process puts the file in quotes and the arguments as given (NSIS's `_?=<dir>`, which keeps
 *  the uninstaller in its place and makes it wait, must have no quotes). The file and the arguments go through the environment. */
function runUninstaller(file, args) {
  const script = "$p = Start-Process -FilePath $env:PERF_FILE -ArgumentList ($env:PERF_ARGS -split [char]10) -Wait -PassThru; exit $p.ExitCode"
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, PERF_FILE: file, PERF_ARGS: args.join('\n') }, stdio: 'inherit', windowsHide: true, timeout: 5 * 60_000 })
  if (r.error) throw r.error
  return r.status
}

/**
 * Uninstalls the build at `exe` so the next one finds none: ends what runs from its folder, runs the folder's own uninstaller silently and
 * waiting (`/S _?=<folder>`), takes the folder away (the waiting uninstaller leaves itself in it) and checks the app is gone. It acts only on
 * a folder directly in this user's Programs that holds the app, and refuses anything else before it ends, runs or removes anything.
 */
function uninstallBuild(exe, env, deps = {}) {
  const w = path.win32
  const programs = programsDir(env)
  const file = String(exe)
  const dir = w.dirname(file)
  if (w.basename(file) !== `${PRODUCT}.exe`) throw new Error(`${file} is not the installed app (${PRODUCT}.exe)`)
  if (w.dirname(dir).toLowerCase() !== programs.toLowerCase()) throw new Error(`${dir} is not a folder directly in ${programs}: nothing was ended, run or removed`)
  const uninstallers = (deps.list || ((d) => fs.readdirSync(d)))(dir).filter((n) => /^Uninstall .+\.exe$/i.test(n))
  if (uninstallers.length !== 1) throw new Error(`expected one uninstaller in ${dir}, found ${uninstallers.length}`)
  ;(deps.stopUnder || stopProcessesUnder)(dir)
  const status = (deps.run || runUninstaller)(w.join(dir, uninstallers[0]), ['/S', `_?=${dir}`])
  if (status !== 0) throw new Error(`the uninstaller exited ${status}`)
  ;(deps.remove || ((d) => fs.rmSync(d, { recursive: true, force: true })))(dir)
  if ((deps.exists || fs.existsSync)(file)) throw new Error(`${PRODUCT}.exe is still there after the uninstall`)
}

/** What a failed install may have left: take the one app that is installed away (nothing is fine; two cannot be told apart, so that is an error). */
function cleanupAfterFailedInstall(env, deps = {}) {
  const found = (deps.apps || installedApps)(env)
  if (found.length > 1) throw new Error(`more than one app is installed: ${found.join(', ')}`)
  if (found.length === 1) uninstallBuild(found[0], env, deps)
}

/** A staging root taken away once its readings are kept. Best effort: a root that cannot be removed is not a failed run. */
function removeRoot(root) {
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 1000 }) } catch { /* left for the runner to throw away */ }
}

/**
 * One run of run-matrix.cjs for `build` on a staging root of its own (`root`), then the seed's project folders put back, the run's own
 * report beside its readings, and the readings copied into `keep` whatever the run ended with. Throws when the run did not end well.
 */
function measureRun({ part, build, exe, version, root, out, keep, quick, warm, env }) {
  const args = matrixArgs({ part, quick, warm, version, exe, label: build, out })
  const e = runEnv(root, env)
  console.log(`run-matrix.cjs ${args.join(' ')}`)
  const r = spawnSync(process.execPath, [path.join(HERE, 'run-matrix.cjs'), ...args], { env: e, stdio: 'inherit', windowsHide: true })
  // The project folders the seed made outside the root are put back, whatever the run did.
  spawnSync(process.execPath, [path.join(REPO, 'scripts', 'readme-shots', 'stage', 'seed.js'), '--restore'], { env: e, stdio: 'inherit', windowsHide: true })
  // This run's own report beside its readings, for whoever opens the folder (best effort: the table does not need it).
  if (fs.existsSync(path.join(out, 'run.json'))) spawnSync(process.execPath, [path.join(HERE, 'report.cjs'), out], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true })
  // The readings are kept, for the upload, whatever the run ended with.
  if (keep && fs.existsSync(out)) fs.cpSync(out, path.join(keep, path.basename(out)), { recursive: true })
  if (r.status !== 0) throw new Error(`run-matrix.cjs exited ${r.status}`)
}

/**
 * The probes leg (or the drawing leg: `part`): every build in turn on THIS runner, the whole round again (probesSchedule), each turn getting the installer (once
 * for each build), installing it, measuring it on a staging root of its own (a clean profile) and uninstalling it, so no build is
 * measured beside another's files. A turn that fails is recorded and the others go on (a build's readings are kept as each run ends);
 * an uninstall that fails, or a failed install that cannot be cleared, stops the leg, as the next install would find two builds.
 * Returns { failures, stopped }.
 */
async function runProbesLeg({ part = 'probes', order, rounds, quick = false, temp, keep, artifactDir, env = process.env }, deps = {}) {
  const d = { getInstaller, installBuild, measureRun, uninstallBuild, cleanupAfterFailedInstall, removeRoot, log: console.log, ...deps }
  const failures = []
  const installers = new Map()
  let stopped = null
  // A terminals leg starts with the unmeasured pass (round 0), on the first build; nothing of it is kept.
  const warmUp = part === 'terminals' ? [{ round: 0, build: order[0], warm: true }] : []
  for (const { round, build, warm } of [...warmUp, ...probesSchedule(order, rounds)]) {
    const where = warm ? `${build}, the unmeasured pass` : `${build}, round ${round}`
    const root = path.win32.join(temp, `perf-stage-${part}-${round}-${build}`)
    let installed = null
    d.log(`${part}: ${where}`)
    try {
      if (!installers.has(build)) installers.set(build, await d.getInstaller(build, { temp, artifactDir, env }))
      installed = await d.installBuild(build, installers.get(build), env)
    } catch (e) {
      failures.push(`${where}: ${messageOf(e)}`)
      try { await d.cleanupAfterFailedInstall(env) } catch (c) { failures.push(`${where}: clean-up: ${messageOf(c)}`); stopped = where }
    }
    if (installed) {
      try {
        await d.measureRun({ part, build, exe: installed.exe, version: installed.version, root, out: path.win32.join(root, 'perf-out', `${part}-${round}`), keep: warm ? undefined : path.win32.join(keep, build), quick, warm, env })
      } catch (e) {
        failures.push(`${where}: ${messageOf(e)}`)
      }
      d.removeRoot(root)
      try { await d.uninstallBuild(installed.exe, env) } catch (e) { failures.push(`${where}: uninstall: ${messageOf(e)}`); stopped = where }
    }
    if (stopped) { d.log(`${part}: stopped at ${stopped}: the next install would find two builds`); break }
  }
  return { failures, stopped }
}

async function main(argv) {
  const [cmd] = argv
  // The commands that change this machine for good ask first, before anything is hashed, run, restored or taken away.
  if (cmd === 'install' || cmd === 'measure' || cmd === 'probes') {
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
    const { exe, version } = await installBuild(build, file, process.env)
    console.log(`installed: ${exe}`)
    setOutput('exe', exe)
    setOutput('version', version)
  } else if (cmd === 'measure') {
    measureRun({ part: argOf(argv, '--part'), build: argOf(argv, '--label'), exe: argOf(argv, '--exe'), version: argOf(argv, '--version'), root: argOf(argv, '--root'), out: argOf(argv, '--out'), keep: argOf(argv, '--keep', false), quick: argv.includes('--quick'), env: process.env })
  } else if (cmd === 'probes') {
    const order = argOf(argv, '--order').split(/\s+/).filter(Boolean)
    if (!order.length) throw new Error('--order names no build')
    for (const b of order) if (b !== CANDIDATE && !pins[b]) throw new Error(`unknown build ${b}`)
    const rounds = Number(argOf(argv, '--rounds'))
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 4) throw new Error('--rounds must be 1 to 4')
    const part = argOf(argv, '--part', false) || 'probes'
    if (!oneLegRounds(part)) throw new Error(`--part must be one of ${Object.keys(ONE_LEG).join(', ')}`)
    const r = await runProbesLeg({ part, order, rounds, quick: argv.includes('--quick'), temp: argOf(argv, '--temp'), keep: argOf(argv, '--keep'), artifactDir: argOf(argv, '--artifact-dir', false), env: process.env })
    if (r.failures.length) throw new Error(`${r.failures.length} turn${r.failures.length === 1 ? '' : 's'} failed: ${r.failures.join('; ')}${r.stopped ? ` (stopped at ${r.stopped})` : ''}`)
  } else if (cmd === 'report') {
    const inDir = argOf(argv, '--in')
    const out = argOf(argv, '--out')
    const order = argOf(argv, '--order').split(/\s+/).filter(Boolean)
    for (const b of order) fs.mkdirSync(path.join(inDir, b), { recursive: true })
    const args = [path.join(HERE, 'report.cjs'), '--builds', ...order.map((b) => path.join(inDir, b)), '--out', out, ...(argv.includes('--quick') ? ['--quick'] : [])]
    const r = spawnSync(process.execPath, args, { stdio: 'inherit', windowsHide: true })
    if (r.status !== 0) throw new Error(`report.cjs exited ${r.status}`)
  } else {
    throw new Error('usage: ci-measure.cjs plan | get | install | measure | probes | report')
  }
}

module.exports = { oneLegRounds, loadPins, planLegs, probesSchedule, runProbesLeg, uninstallBuild, cleanupAfterFailedInstall, installerUrl, sha256File, verifyInstaller, fetchPinned, installPinned, findInstalledApp, installedApps, matrixArgs, runEnv, PARTS, CANDIDATE, MAX_LEG_MINUTES }

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { console.error('ci-measure: ' + (e && e.message ? e.message : e)); process.exit(1) })
}
