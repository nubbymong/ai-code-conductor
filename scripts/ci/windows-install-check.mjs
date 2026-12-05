#!/usr/bin/env node
// 2.1.3-beta.30 (plan steps L10.5 and L10.6, choice C13, planning #530): the
// install and update checks of the one Windows installer, which carries an
// x64 app and an arm64 app and installs the arm64 one on a Windows on Arm PC.
// Run on a Windows runner of each architecture (windows-2025 for x64,
// windows-11-arm for arm64) by release.yml's install job (before anything is
// published) and by ci.yml's release-branch test installer jobs. It runs only
// with the runner's own Node and this checkout's scripts: no npm install.
//
//   node scripts/ci/windows-install-check.mjs install --installer <exe> --arch x64|arm64
//
// installs silently (/S) and proves, each with a printed line:
//   1. the install record names this installer's version and a folder;
//   2. every program, library and native module in that folder is of the
//      machine type it must be (verify-native-unpack.mjs
//      packageMachineProblems: `arch`, or the architecture its path names;
//      elevate.exe and the uninstaller x86), with the inventory printed;
//   3. the app's own helper and the host rows pass verify-bundled-helper.mjs
//      for the installed app, its `version` says the version helper/Cargo.toml
//      names (run here: this runner can run the file), and `selftest` passes;
//   4. the installed program, run as Node (ELECTRON_RUN_AS_NODE), is
//      `arch`; in it node-pty starts a terminal under the console it bundles
//      for `arch` (the OpenConsole.exe started for it is that file, of that
//      machine type, and the terminal answers), better-sqlite3 opens a
//      database, and node-screenshots loads (an arm64 program cannot load an
//      x64 module, so loading proves the module's architecture);
//   5. the app itself starts (with a fresh data folder, CCC_E2E_DATA_DIR),
//      writes "[boot] AI Code Conductor <version> running as win32-<arch>" to
//      its app.log and creates its log database (transcripts.db, a SQLite
//      file), and is then stopped.
//
//   node scripts/ci/windows-install-check.mjs update --from <old.exe> --from-sha256 <hex>
//        --to <new.exe> --before x64|arm64 --arch x64|arm64
//
// installs the old build (its SHA-256 must be the one given), checks its
// architecture, plants a settings file in the app's default data folder,
// installs the new build over it, and proves the new install is of `arch`
// (every file, as in 2), names the new version, kept the settings file byte
// for byte, and starts (as in 5). When the old and the new installer are the
// same file, the new build over itself stands in for a later build (none
// exists when this one is made), and the line says so. A session kept across
// the update is not held by this job; its reading says so.
//
// Exit 0: every check passed. Exit 1: one failed; each failure is printed.
// Exit 2: the arguments are not ones it takes.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isEntryPoint, machineName } from '../check-pe-imports.mjs'
import { ELEVATE, MACHINE_OF_ARCH, packageMachineProblems, peMachineOf } from '../verify-native-unpack.mjs'
import { bundledHelperProblems, cargoVersion } from '../verify-bundled-helper.mjs'

export const PRODUCT = 'AI Code Conductor'
export const APP_EXE = `${PRODUCT}.exe`
/** The NSIS uninstaller electron-builder writes into the install folder: an x86 program. */
export const UNINSTALLER = `Uninstall ${PRODUCT}.exe`
export const ARCHS = Object.freeze(['x64', 'arm64'])
/** The last build before the two-architecture installer (2.1.3-beta.29): its installer's name, size and SHA-256 (fact F23's baseline). */
export const BETA29 = Object.freeze({ version: '2.1.3-beta.29', file: 'AI-Code-Conductor-2.1.3-beta.29.exe', bytes: 197430704, sha256: '9a429b84d3862c1e395378dcdc79d4354aba424affaefb0d2639cb788f4c6df5' })
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1')
/** The Windows variables the app and the probes need, and nothing else of the job's environment. */
export const ENV_KEEP = Object.freeze(['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATH', 'Path', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'NUMBER_OF_PROCESSORS', 'OS', 'COMPUTERNAME', 'PUBLIC', 'ALLUSERSPROFILE', 'PSModulePath'])

const USAGE = [
  'usage: node scripts/ci/windows-install-check.mjs install --installer <exe> --arch x64|arm64',
  '       node scripts/ci/windows-install-check.mjs update --from <old.exe> --from-sha256 <hex> --to <new.exe> --before x64|arm64 --arch x64|arm64',
].join('\n')

/** The arguments of one command; `{ problem }` for any it does not take. */
export function parseArgs(argv) {
  const [command, ...rest] = argv
  const takes = {
    install: { values: ['installer', 'arch'], flags: [] },
    update: { values: ['from', 'from-sha256', 'to', 'before', 'arch'], flags: [] },
  }[command]
  if (!takes) return { problem: `the command is install or update, not ${JSON.stringify(command ?? null)}` }
  const out = { command }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    const key = a.startsWith('--') ? a.slice(2) : null
    if (key && takes.flags.includes(key)) {
      if (key in out) return { problem: `${a} is given more than once` }
      out[key] = true
      continue
    }
    if (!key || !takes.values.includes(key)) return { problem: `${command} takes no argument ${JSON.stringify(a)}` }
    if (key in out) return { problem: `${a} is given more than once` }
    const v = rest[++i]
    if (v === undefined || v.startsWith('--')) return { problem: `${a} needs a value` }
    out[key] = v
  }
  for (const key of takes.values) if (!(key in out)) return { problem: `${command} needs --${key}` }
  for (const key of ['arch', 'before']) if (key in out && !ARCHS.includes(out[key])) return { problem: `--${key} takes ${ARCHS.join(' or ')}, not ${JSON.stringify(out[key])}` }
  if ('from-sha256' in out && !/^[0-9a-f]{64}$/.test(out['from-sha256'])) return { problem: '--from-sha256 takes a SHA-256 in lower-case hex' }
  for (const key of ['installer', 'from', 'to']) if (key in out && versionOfInstaller(out[key]) === null) return { problem: `--${key} must name an installer AI-Code-Conductor-<version>.exe, not ${JSON.stringify(out[key])}` }
  return out
}

/** The version an installer's file name carries (AI-Code-Conductor-<version>.exe), or null. */
export function versionOfInstaller(file) {
  const m = /^AI-Code-Conductor-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.exe$/.exec(basename(String(file)))
  return m ? m[1] : null
}

/** The line the app writes to app.log at start (src/main/index.ts). */
export const bootLine = (version, arch) => `[boot] ${PRODUCT} ${version} running as win32-${arch}`

/** Whether `bytes` start as a SQLite database does. */
export const isSqliteHeader = (bytes) => Buffer.from(bytes ?? []).subarray(0, 16).equals(SQLITE_HEADER)

/** The environment for a program this check starts: ENV_KEEP from `env`, plus `extra`. */
export function cleanEnv(env, extra = {}) {
  const out = {}
  for (const k of ENV_KEEP) if (typeof env[k] === 'string') out[k] = env[k]
  return { ...out, ...extra }
}

/** The folder of the uninstaller an UninstallString names ("C:\...\Uninstall X.exe" /currentuser), or null. */
export function folderOfUninstallString(s) {
  const m = /^\s*"([^"]+)"/.exec(String(s ?? '')) ?? /^\s*(\S+\.exe)\b/i.exec(String(s ?? ''))
  return m ? win32.dirname(m[1]) : null
}

/** The installed files' machine-type check: the package's rules, with the NSIS uninstaller x86. */
export function installedMachineProblems(installDir, arch, opts = {}) {
  return packageMachineProblems(installDir, arch, { x86Files: [ELEVATE, UNINSTALLER], ...opts })
}

/** What is wrong with an install record (`record`, from the registry) for `version`. */
export function recordProblems(record, version) {
  if (!record) return [`no install record of ${PRODUCT} was found (HKCU or HKLM Uninstall)`]
  const problems = []
  if (record.DisplayVersion !== version) problems.push(`the install record says version ${JSON.stringify(record.DisplayVersion)}, not ${version}`)
  if (!record.folder) problems.push(`the install record names no folder (UninstallString ${JSON.stringify(record.UninstallString)})`)
  return problems
}

/**
 * What is wrong with the probe's reading (`r`, the JSON the installed
 * program printed as Node) for an install of `arch` in `installDir`.
 */
export function probeProblems(r, { arch, installDir }) {
  if (!r || typeof r !== 'object') return ['the probe printed no reading']
  const problems = []
  if (r.platform !== 'win32' || r.arch !== arch) problems.push(`the installed program runs as ${r.platform}-${r.arch}, not win32-${arch}`)
  const bundled = win32.join(installDir, 'resources', 'app.asar.unpacked', 'node_modules', 'node-pty', 'prebuilds', `win32-${arch}`, 'conpty', 'OpenConsole.exe')
  if (!r.pty?.answered) problems.push(`the terminal did not answer: ${r.pty?.error ?? 'no output'}`)
  if (!r.pty?.console) problems.push('no OpenConsole.exe was started for the terminal: it did not run under the bundled console')
  else if (r.pty.console.toLowerCase() !== bundled.toLowerCase()) problems.push(`the terminal's console is ${r.pty.console}, not the bundled ${bundled}`)
  if (!r.sqlite?.ok) problems.push(`better-sqlite3 did not open a database: ${r.sqlite?.error ?? 'no reading'}`)
  if (!r.screenshots?.ok) problems.push(`node-screenshots did not load: ${r.screenshots?.error ?? 'no reading'}`)
  return problems
}

/**
 * The probe the installed program runs as Node (ELECTRON_RUN_AS_NODE): it
 * prints one JSON line. Its modules are the installed app's own:
 * node-pty and better-sqlite3 from app.asar.unpacked (asarUnpack), and
 * node-screenshots as the app loads it (app.asar, which loads its native
 * module from app.asar.unpacked), or else its native package directly.
 */
export const PROBE_SOURCE = String.raw`'use strict'
const { execFileSync } = require('child_process')
const path = require('path')
const os = require('os')
const fs = require('fs')
const [installDir, nonce, work] = process.argv.slice(2)
const res = path.join(installDir, 'resources')
const unpacked = path.join(res, 'app.asar.unpacked', 'node_modules')
const out = { platform: process.platform, arch: process.arch, electron: process.versions.electron, node: process.versions.node, pid: process.pid }
const done = () => { process.stdout.write('PROBE ' + JSON.stringify(out) + '\n'); process.exit(0) }
const msg = (e) => String((e && e.message) || e).split('\n')[0]
try {
  const Database = require(path.join(unpacked, 'better-sqlite3'))
  const db = new Database(path.join(work, 'probe.db'))
  db.exec('create table t (x integer)')
  db.prepare('insert into t values (?)').run(7)
  out.sqlite = { ok: db.prepare('select x from t').get().x === 7, version: db.prepare('select sqlite_version() as v').get().v }
  db.close()
} catch (e) { out.sqlite = { ok: false, error: msg(e) } }
try {
  try {
    require(path.join(res, 'app.asar', 'node_modules', 'node-screenshots'))
    out.screenshots = { ok: true, via: 'app.asar/node_modules/node-screenshots' }
  } catch (first) {
    require(path.join(unpacked, 'node-screenshots-win32-' + process.arch + '-msvc'))
    out.screenshots = { ok: true, via: 'app.asar.unpacked/node_modules/node-screenshots-win32-' + process.arch + '-msvc', asarError: msg(first) }
  }
} catch (e) { out.screenshots = { ok: false, error: msg(e) } }
let pty
try {
  pty = require(path.join(unpacked, 'node-pty')).spawn('cmd.exe', ['/d', '/q', '/k'], { name: 'xterm', cols: 100, rows: 30, cwd: work, env: process.env, useConpty: true, useConptyDll: true })
} catch (e) { out.pty = { answered: false, error: msg(e) }; done() }
let text = ''
pty.onData((d) => { text += d })
out.pty = { answered: false }
setTimeout(() => {
  try {
    const list = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='OpenConsole.exe'\" | ForEach-Object { [string]$_.ParentProcessId + '|' + $_.ExecutablePath }"], { encoding: 'utf8', timeout: 60000, windowsHide: true })
    const mine = list.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split('|')).filter(([ppid]) => Number(ppid) === process.pid)
    out.pty.consoles = mine.map(([, p]) => p)
    out.pty.console = mine.length === 1 ? mine[0][1] : null
  } catch (e) { out.pty.consoleError = msg(e) }
  // The typed line holds a caret the shell drops, so the answer differs from the echo of what was typed.
  pty.write('echo PTY-^OK-' + nonce + '\r')
}, 3000)
const started = Date.now()
const timer = setInterval(() => {
  if (text.includes('PTY-OK-' + nonce)) out.pty.answered = true
  if (out.pty.answered || Date.now() - started > 45000) {
    clearInterval(timer)
    if (!out.pty.answered) out.pty.error = 'no answer in 45 s; the screen held ' + JSON.stringify(text.slice(-300))
    try { pty.kill() } catch {}
    setTimeout(done, 500)
  }
}, 250)
`

/** The install record of the app, from the registry (HKCU, then HKLM), or null. */
function readInstallRecord() {
  const ps = `$keys = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')
$r = Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '${PRODUCT}*' } | Select-Object -First 1 DisplayName, DisplayVersion, UninstallString, InstallLocation, PSPath
if ($r) { $r | ConvertTo-Json -Compress } else { 'null' }`
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim()
  const record = JSON.parse(text || 'null')
  if (!record) return null
  return { ...record, folder: record.InstallLocation || folderOfUninstallString(record.UninstallString) }
}

/** Run an installer silently and return its exit status. */
function runInstaller(file, log) {
  const t = Date.now()
  const r = spawnSync(file, ['/S'], { stdio: 'inherit', timeout: 15 * 60_000, windowsHide: true, env: cleanEnv(process.env) })
  log(`installer ${basename(file)} /S exited ${r.status}${r.error ? ` (${r.error.message})` : ''} after ${Math.round((Date.now() - t) / 1000)} s`)
  return r.status
}

const sha256Of = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Read a file's machine type, or null. */
function machineOfFile(file) {
  try {
    const got = peMachineOf((o, n) => readFileSync(file).subarray(o, o + n))
    return 'machine' in got ? got.machine : null
  } catch {
    return null
  }
}

/** Every process whose program is under `folder`: `[pid, path]`. */
function processesUnder(folder) {
  const ps = "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { [string]$_.ProcessId + '|' + $_.ExecutablePath }"
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true })
  const want = resolve(folder).toLowerCase() + sep
  return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split('|')).filter(([, p]) => p && resolve(p).toLowerCase().startsWith(want)).map(([pid, p]) => [Number(pid), p])
}

function stopTree(pid) {
  spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
}

/** Check 2: every file of the install, by machine type. */
function checkFiles(installDir, arch, log) {
  const { problems, inventory } = installedMachineProblems(installDir, arch)
  const counts = {}
  for (const i of inventory) {
    const name = i.machine === null ? 'not Windows' : machineName(i.machine)
    counts[name] = (counts[name] ?? 0) + 1
  }
  log(`files: ${inventory.length} programs, libraries and native modules in ${installDir} checked by machine type (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}); resources/helper/ is checked as the helper`)
  for (const i of inventory) log(`  ${i.machine === null ? '-' : machineName(i.machine)}  ${i.file}  (${i.rule})`)
  const exe = join(installDir, APP_EXE)
  const m = machineOfFile(exe)
  log(`files: ${APP_EXE} is ${m === null ? 'not a Windows program' : machineName(m)}`)
  if (m !== MACHINE_OF_ARCH[arch]) problems.push(`${APP_EXE} is ${m === null ? 'not a Windows program' : machineName(m)}, not ${arch}`)
  return problems
}

/** Check 3: the installed helper, its version and its self-test. */
function checkHelper(installDir, arch, root, log) {
  const expectedVersion = cargoVersion(readFileSync(join(root, 'helper', 'Cargo.toml'), 'utf8'))
  const res = join(installDir, 'resources')
  const helper = join(res, 'helper', 'aicc-helper.exe')
  const disk = {
    list: (dir) => { try { return statSync(dir).isDirectory() ? readdirSync(dir) : null } catch { return null } },
    size: (file) => { try { const st = statSync(file); return st.isFile() ? st.size : 0 } catch { return 0 } },
    head: (file, n) => readFileSync(file).subarray(0, n),
    read: (file) => readFileSync(file),
  }
  let said = ''
  const problems = bundledHelperProblems(res, {
    platform: 'win32',
    expectedVersion,
    fs: disk,
    arch,
    version: (file) => (said = execFileSync(file, ['version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true, env: cleanEnv(process.env) })),
  })
  log(`helper: ${helper} says ${JSON.stringify(said.trim())}; the package's helper checks ${problems.length === 0 ? 'pass' : 'FAIL'}`)
  const st = spawnSync(helper, ['selftest'], { encoding: 'utf8', timeout: 120_000, windowsHide: true, env: cleanEnv(process.env) })
  const tail = `${st.stdout ?? ''}${st.stderr ?? ''}`.trim().split(/\r?\n/).slice(-6).join(' | ')
  log(`helper: selftest exited ${st.status}${st.error ? ` (${st.error.message})` : ''}: ${tail}`)
  if (st.status !== 0) problems.push(`${helper} selftest exited ${st.status}`)
  return problems
}

/** Check 4: the installed program as Node, with the app's own native modules. */
function checkProbe(installDir, arch, log) {
  const work = mkdtempSync(join(tmpdir(), 'aicc-install-probe-'))
  const probe = join(work, 'probe.cjs')
  writeFileSync(probe, PROBE_SOURCE)
  const nonce = randomBytes(6).toString('hex')
  const r = spawnSync(join(installDir, APP_EXE), [probe, installDir, nonce, work], { encoding: 'utf8', timeout: 120_000, windowsHide: true, env: cleanEnv(process.env, { ELECTRON_RUN_AS_NODE: '1' }) })
  const line = (r.stdout ?? '').split(/\r?\n/).find((l) => l.startsWith('PROBE '))
  let reading = null
  try { reading = line ? JSON.parse(line.slice(6)) : null } catch { reading = null }
  log(`probe: ${APP_EXE} as Node exited ${r.status}: ${line ? line.slice(6) : `no reading; ${(r.stderr ?? '').trim().split(/\r?\n/).slice(-4).join(' | ')}`}`)
  const problems = probeProblems(reading, { arch, installDir })
  if (reading?.pty?.console) {
    const m = machineOfFile(reading.pty.console)
    log(`probe: the terminal ran under ${reading.pty.console} (${m === null ? 'not a Windows program' : machineName(m)})`)
    if (m !== MACHINE_OF_ARCH[arch]) problems.push(`the console the terminal ran under is ${m === null ? 'not a Windows program' : machineName(m)}, not ${arch}`)
  }
  rmSync(work, { recursive: true, force: true })
  return problems
}

/** Check 5: the app starts, says its version and architecture, and opens its log database. */
async function checkAppStarts(installDir, arch, version, log) {
  const data = mkdtempSync(join(tmpdir(), 'aicc-install-data-'))
  const appLog = join(data, 'debug', 'app.log')
  const db = join(data, 'transcripts.db')
  const want = bootLine(version, arch)
  const child = spawn(join(installDir, APP_EXE), [], { stdio: 'ignore', windowsHide: false, env: cleanEnv(process.env, { CCC_E2E_DATA_DIR: data }) })
  let exited = null
  child.on('exit', (code) => { exited = code })
  const started = Date.now()
  let line = null
  let dbOk = false
  while (Date.now() - started < 180_000 && exited === null && !(line && dbOk)) {
    await new Promise((r) => setTimeout(r, 2000))
    if (!line && existsSync(appLog)) line = readFileSync(appLog, 'utf8').split(/\r?\n/).find((l) => l.includes(want)) ?? null
    if (!dbOk && existsSync(db)) { try { dbOk = isSqliteHeader(readFileSync(db).subarray(0, 16)) } catch { dbOk = false } }
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  log(`app: ${line ? `app.log says: ${line.trim()}` : `no line "${want}" in ${appLog}`} (after ${seconds} s)`)
  log(`app: ${dbOk ? `the log database ${db} is a SQLite file` : `the log database ${db} is ${existsSync(db) ? 'not a SQLite file' : 'missing'}`}`)
  const problems = []
  if (exited !== null) problems.push(`the app exited ${exited} within ${seconds} s`)
  if (!line) problems.push(`the app did not write "${want}" to app.log in ${seconds} s`)
  if (!dbOk) problems.push(`the app did not open its log database (${db}) in ${seconds} s`)
  if (!line || !dbOk) {
    const tail = existsSync(appLog) ? readFileSync(appLog, 'utf8').trim().split(/\r?\n/).slice(-15) : []
    for (const l of tail) log(`app: app.log | ${l}`)
  }
  if (exited === null) stopTree(child.pid)
  await new Promise((r) => setTimeout(r, 3000))
  for (const [pid, p] of processesUnder(installDir)) {
    log(`app: stopping ${p} (${pid}), left after the app`)
    stopTree(pid)
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  return problems
}

/** The app's default settings file for this user (data folder, then resources/CONFIG). */
function settingsFile() {
  return join(process.env.LOCALAPPDATA ?? '', PRODUCT, 'resources', 'CONFIG', 'settings.json')
}

async function install({ installer, arch }, root, log) {
  const version = versionOfInstaller(installer)
  const bytes = statSync(installer).size
  log(`installer: ${basename(installer)} is ${bytes} bytes (${BETA29.version}'s was ${BETA29.bytes}: ${(bytes / BETA29.bytes).toFixed(2)} times); SHA-256 ${sha256Of(installer)}`)
  log(`runner: Node runs as ${process.platform}-${process.arch}; PROCESSOR_ARCHITECTURE=${process.env.PROCESSOR_ARCHITECTURE}`)
  const problems = []
  const status = runInstaller(installer, log)
  if (status !== 0) return [`the installer exited ${status}`]
  const record = readInstallRecord()
  log(`record: ${JSON.stringify(record)}`)
  problems.push(...recordProblems(record, version))
  if (!record?.folder) return problems
  const dir = record.folder
  problems.push(...checkFiles(dir, arch, log))
  problems.push(...checkHelper(dir, arch, root, log))
  problems.push(...checkProbe(dir, arch, log))
  problems.push(...(await checkAppStarts(dir, arch, version, log)))
  return problems
}

/** One install over the one before: the record, the architecture of every file, the settings, the start. */
async function updateOnto(file, arch, planted, log) {
  const version = versionOfInstaller(file)
  const status = runInstaller(file, log)
  if (status !== 0) return [`the installer ${basename(file)} exited ${status}`]
  const record = readInstallRecord()
  log(`record: ${JSON.stringify(record)}`)
  const problems = recordProblems(record, version)
  if (!record?.folder) return problems
  problems.push(...checkFiles(record.folder, arch, log))
  const kept = existsSync(planted.file) && readFileSync(planted.file).equals(planted.bytes)
  log(`settings: ${planted.file} ${kept ? 'kept byte for byte' : existsSync(planted.file) ? 'CHANGED' : 'GONE'}`)
  if (!kept) problems.push(`the settings file ${planted.file} was not kept`)
  problems.push(...(await checkAppStarts(record.folder, arch, version, log)))
  return problems
}

async function update(args, log) {
  const from = args.from
  const sum = sha256Of(from)
  log(`from: ${basename(from)}, ${statSync(from).size} bytes, SHA-256 ${sum}`)
  if (sum !== args['from-sha256']) return [`${basename(from)}'s SHA-256 is ${sum}, not ${args['from-sha256']}: refused, nothing installed`]
  const status = runInstaller(from, log)
  if (status !== 0) return [`the installer ${basename(from)} exited ${status}`]
  const before = readInstallRecord()
  log(`record before: ${JSON.stringify(before)}`)
  const problems = recordProblems(before, versionOfInstaller(from))
  if (problems.length > 0) return problems
  const m = machineOfFile(join(before.folder, APP_EXE))
  log(`before: ${APP_EXE} is ${m === null ? 'not a Windows program' : machineName(m)}`)
  if (m !== MACHINE_OF_ARCH[args.before]) return [`the old install is ${m === null ? 'not a Windows program' : machineName(m)}, not ${args.before}`]
  // A settings file in the app's default data folder, as the app keeps it.
  const file = settingsFile()
  mkdirSync(dirname(file), { recursive: true })
  const bytes = Buffer.from(`${JSON.stringify({ installCheckMarker: randomBytes(8).toString('hex') }, null, 2)}\n`)
  writeFileSync(file, bytes)
  log(`settings: planted ${file} (${bytes.length} bytes)`)
  const planted = { file, bytes }
  if (sha256Of(args.to) === sum) log(`later build: ${basename(args.to)} is installed over itself, standing in for a later build (none exists when this one is made)`)
  problems.push(...(await updateOnto(args.to, args.arch, planted, log)))
  log('kept session: NOT SHOWN. This job holds no session across the update: no terminal is kept by the session helper while the installer runs, so whether one survives is not read here.')
  return problems
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if ('problem' in args) {
    console.error(`[install-check] ${args.problem}\n${USAGE}`)
    return 2
  }
  if (process.platform !== 'win32') {
    console.error('[install-check] runs on Windows only')
    return 2
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  const log = (l) => console.log(`[install-check] ${l}`)
  const problems = args.command === 'install' ? await install(args, root, log) : await update(args, log)
  for (const p of problems) console.log(`[install-check] FAIL: ${p}`)
  if (problems.length > 0) return 1
  console.log(`[install-check] PASS: ${args.command} on win32-${args.arch} (${relative(root, args.installer ?? args.to)})`)
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = await main()
