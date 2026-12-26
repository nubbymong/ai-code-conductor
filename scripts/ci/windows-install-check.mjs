#!/usr/bin/env node
// 2.1.3-beta.30 (plan steps L10.5 and L10.6, choice C13): the
// install and update checks of the one Windows installer, which carries an
// x64 app and an arm64 app and installs the arm64 one on a Windows on Arm PC.
// Run on a Windows runner of each architecture (windows-2025 for x64,
// windows-11-arm for arm64) by release.yml's install job (before anything is
// published) and by ci.yml's release-branch test installer jobs. It runs only
// with the runner's own Node and this checkout's scripts: no npm install.
//
//   node scripts/ci/windows-install-check.mjs files --dist <dist> --out <json>
//
// runs on the packaging job, after electron-builder: it writes the path and
// size of every file of each app the installer carries (dist/win-unpacked for
// x64, dist/win-arm64-unpacked for arm64) to <json>, which the install and
// update jobs read. Both apps must be there.
//
//   node scripts/ci/windows-install-check.mjs install --installer <exe> --arch x64|arm64
//        --scope per-user|per-machine --files <json>
//
// installs silently (/S; per-machine adds /allusers, which a runner, an
// administrator, takes without elevating) and proves, each with a printed line:
//   1. the install record names this installer's version and a folder, and
//      is the scope's: per-user in HKCU under this user's Programs folder
//      (LOCALAPPDATA\Programs), per-machine in HKLM under the 64-bit Program
//      Files (ProgramW6432; plan step L10.4);
//   2. every file of the package for `arch` (from <json>) is in that folder
//      with the size the package holds: the installer's extractor can leave a
//      file out and still exit 0 (run 47524548245), and a file left out is
//      one no machine-type read would ever see;
//   3. every program, library and native module in that folder is of the
//      machine type it must be (verify-native-unpack.mjs
//      packageMachineProblems: `arch`, or the architecture its path names;
//      elevate.exe and the uninstaller x86), with the inventory printed;
//   4. the app's own helper and the host rows pass verify-bundled-helper.mjs
//      for the installed app, its `version` says the version helper/Cargo.toml
//      names (run here: this runner can run the file), and `selftest` passes;
//   5. the installed program, run as Node (ELECTRON_RUN_AS_NODE), is
//      `arch`; in it node-pty starts a terminal under the console it bundles
//      for `arch` (the OpenConsole.exe started for it is that file, of that
//      machine type, and the terminal answers), better-sqlite3 opens a
//      database, and node-screenshots loads (an arm64 program cannot load an
//      x64 module, so loading proves the module's architecture);
//   6. the app itself starts (with a fresh data folder, CCC_E2E_DATA_DIR),
//      writes "[boot] AI Dev Conductor <version> running as win32-<arch>" to
//      its app.log and creates its log database (transcripts.db, a SQLite
//      file), and is then stopped;
//   7. the silent install recorded no data or resources folder;
//   8. the installed app, started with no CCC_E2E_DATA_DIR on a saved data
//      folder that is not a full path (planted in the registry as an earlier
//      installer could save one, the app started in a folder of this job's):
//      one that leads to the app's own data is read there and saved as that
//      full path; one that leads to nothing is left as saved, nothing is made
//      there, and the app runs on its default data folder.
//
//   node scripts/ci/windows-install-check.mjs update --from <old.exe> --from-sha256 <hex>
//        --to <new.exe> --before x64|arm64 --arch x64|arm64 --files <json>
//
// installs the old build for this user (its SHA-256 must be the one given),
// checks its architecture, plants a settings file in the app's default data
// folder (under LOCALAPPDATA, which must be a full path), installs the new
// build over it, and proves the new install is per-user (as in 1), holds
// every file of the package for `arch` (as in 2), is of `arch` (every file,
// as in 3), names the new version, left the settings file there unchanged,
// and starts (as in 6). That reading shows only that the update did not
// delete or change the file: the updated app is started on a fresh data
// folder, so whether it reads the file is not shown. When the old and the
// new installer are the same file, the new build over itself stands in for a
// later build (none exists when this one is made), and the line says so. A
// session kept across the update is held only with --held (below); without it
// the job's reading says that none is.
// With --updater (2.1.3-beta.42, WAIT42 PR 5, #823) the new build is started as the app's own updater starts it: silent, with the one flag the
// updater passes (--ccc-update; src/main/installer-arguments.ts, held equal by a test) and no kind of install, over an old install made for
// this user or, with --scope per-machine, for every user. Before the app is started it proves the update (1) landed in the folder of the install
// it replaced, (2) left one uninstall record, (3) left a data and a resources folder recorded under the app's registry key as they were (two
// values this job plants before the update, and the folders they name), and (4) left the app's registry key as it was.
// A silent Setup draws no wizard: that its Welcome page and the question of who the install is for are skipped, that the install-location page
// shows once, and that the app starts by itself at the end, is read only in build/installer.nsh's guard test, and by the owner on the first real update after
// 2.1.3-beta.42; the job's line says so (wizard: NOT DRAWN).
// With --held (with --open) the old install's session helper holds a terminal before the update, and after it the new
// install's helper lists it, finds the same processes, shows its earlier output and types into it
// (scripts/ci/held-session.mjs). The app is not driven: that it takes the terminal back into a tab is not shown.
// With --seed <folder> (2.1.3-beta.38, the upgrade migration), the old app is
// started once on a data folder seeded from that folder, then the updated app
// on the SAME folder (not a fresh one): its counts line of the old configs is
// read and the saved configs, tabs and left-running sessions must all still
// be there. The update's Machines page is not driven there; its line says so.
// From 2.1.3-beta.45 (the new name) every update also proves the links: in each place (the desktop, the Start menu) that had a link to the app
// there is one link to it afterwards, under the new name, and none under the former one; and two stand-ins for what keeps a sign-in (a file in
// the app's userData folder and one under the resources folder) are there unchanged. With --open the old app is left running while Setup
// starts, and none of its programs may run afterwards. With --back the former installer is then run over the new build, and the same holds the
// other way round: the former name is back, and the new one is gone. With --removed-desktop-link the desktop link is removed before the update,
// and what the update does about it is written down. A program cannot be pinned to the taskbar by a script: what is pinned is written down,
// and a pin's fate is not shown. The fresh install also checks the icons: the uninstaller keeps the app's, and Setup has its own.
//
// Exit 0: every check passed. Exit 1: one failed; each failure is printed.
// Exit 2: the arguments are not ones it takes.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isEntryPoint, machineName } from '../check-pe-imports.mjs'
import { ELEVATE, MACHINE_OF_ARCH, filesUnder, packageMachineProblems, peMachineOf } from '../verify-native-unpack.mjs'
import { bundledHelperProblems, cargoVersion } from '../verify-bundled-helper.mjs'
import { endHeld, holdTerminal, readHeld } from './held-session.mjs'

const PACKAGE = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
/** The program's file name (build.win.executableName): the exe, its uninstaller, the install folder and the data folder. It does not change with the name. */
export const PRODUCT = PACKAGE.build.win.executableName
/** The name people read (build.productName): the Apps list, the shortcuts and the boot line. */
export const SHOWN_NAME = PACKAGE.build.productName
/** The name every release before 2.1.3-beta.45 showed. */
export const FORMER_NAME = 'AI Code Conductor'
/** The name an install record says it is shown as: this build's, or the one the older builds had. */
export const shownNameOf = (displayName) => (String(displayName ?? '').startsWith(SHOWN_NAME) ? SHOWN_NAME : FORMER_NAME)
/** A PowerShell test for an install record of the app, whichever of its names it shows. */
export const RECORD_NAME_TEST = `($_.DisplayName -like '${SHOWN_NAME}*' -or $_.DisplayName -like '${FORMER_NAME}*')`
export const APP_EXE = `${PRODUCT}.exe`
/** The NSIS uninstaller electron-builder writes into the install folder: an x86 program. */
export const UNINSTALLER = `Uninstall ${PRODUCT}.exe`
export const ARCHS = Object.freeze(['x64', 'arm64'])
/** Who an install is for: this user (/S), or every user of the PC (/S /allusers). */
export const SCOPES = Object.freeze(['per-user', 'per-machine'])
/** The folder under dist/ electron-builder packs each app of the one installer from. */
export const APP_DIRS = Object.freeze({ x64: 'win-unpacked', arm64: 'win-arm64-unpacked' })
/** 2.1.3-beta.38 (the upgrade migration): the published 2.1.2 and 2.1.3-beta.37 installers the seeded update entries start from, by their pinned SHA-256. */
export const STABLE212 = Object.freeze({ version: '2.1.2', file: 'AI-Code-Conductor-2.1.2.exe', sha256: 'bde4e97c9282891ddae3d1070bcc0d6950207c6858c9d242ff14b9f68c2e2049' })
export const BETA37 = Object.freeze({ version: '2.1.3-beta.37', file: 'AI-Code-Conductor-2.1.3-beta.37.exe', sha256: '4ee37924f32d3faf94099a560baa2a4b694581f96adbc6bdf85269393d51b633' })
/** 2.1.3-beta.45 (the new name): the last published beta of the former name, which the update legs start from and go back to. Its SHA-256 is the release's own (CHECKSUMS.txt). */
export const BETA44 = Object.freeze({ version: '2.1.3-beta.44', file: 'AI-Code-Conductor-2.1.3-beta.44.exe', sha256: 'e04ad01d47777974e45ea13c601cc7be68b3251303e4a269498a171ca16654c3' })
/** The last build before the two-architecture installer (2.1.3-beta.29): its installer's name, size and SHA-256 (fact F23's baseline). */
export const BETA29 = Object.freeze({ version: '2.1.3-beta.29', file: 'AI-Code-Conductor-2.1.3-beta.29.exe', bytes: 197430704, sha256: '9a429b84d3862c1e395378dcdc79d4354aba424affaefb0d2639cb788f4c6df5' })
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1')
/** The Windows variables the app and the probes need, and nothing else of the job's environment. */
export const ENV_KEEP = Object.freeze(['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATH', 'Path', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'NUMBER_OF_PROCESSORS', 'OS', 'COMPUTERNAME', 'PUBLIC', 'ALLUSERSPROFILE', 'PSModulePath'])

const USAGE = [
  'usage: node scripts/ci/windows-install-check.mjs files --dist <dist> --out <json>',
  '       node scripts/ci/windows-install-check.mjs install --installer <exe> --arch x64|arm64 --scope per-user|per-machine --files <json>',
  '       node scripts/ci/windows-install-check.mjs update --from <old.exe> --from-sha256 <hex> --to <new.exe> --before x64|arm64 --arch x64|arm64 --files <json> [--seed <folder>] [--scope per-user|per-machine] [--updater] [--open] [--back] [--removed-desktop-link] [--held]',
].join('\n')

/** The arguments of one command; `{ problem }` for any it does not take. */
export function parseArgs(argv) {
  const [command, ...rest] = argv
  const takes = {
    files: { values: ['dist', 'out'], flags: [] },
    install: { values: ['installer', 'arch', 'scope', 'files'], flags: [] },
    update: { values: ['from', 'from-sha256', 'to', 'before', 'arch', 'files'], flags: ['updater', 'open', 'back', 'removed-desktop-link', 'held'], optional: ['seed', 'scope'] },
  }[command]
  if (!takes) return { problem: `the command is files, install or update, not ${JSON.stringify(command ?? null)}` }
  const out = { command }
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    const key = a.startsWith('--') ? a.slice(2) : null
    if (key && takes.flags.includes(key)) {
      if (key in out) return { problem: `${a} is given more than once` }
      out[key] = true
      continue
    }
    if (!key || !(takes.values.includes(key) || (takes.optional ?? []).includes(key))) return { problem: `${command} takes no argument ${JSON.stringify(a)}` }
    if (key in out) return { problem: `${a} is given more than once` }
    const v = rest[++i]
    if (v === undefined || v.startsWith('--')) return { problem: `${a} needs a value` }
    out[key] = v
  }
  for (const key of takes.values) if (!(key in out)) return { problem: `${command} needs --${key}` }
  if (out.held && !out.open) return { problem: '--held needs --open: the terminal is held while the old app runs' }
  for (const key of ['arch', 'before']) if (key in out && !ARCHS.includes(out[key])) return { problem: `--${key} takes ${ARCHS.join(' or ')}, not ${JSON.stringify(out[key])}` }
  if ('scope' in out && !SCOPES.includes(out.scope)) return { problem: `--scope takes ${SCOPES.join(' or ')}, not ${JSON.stringify(out.scope)}` }
  if ('from-sha256' in out && !/^[0-9a-f]{64}$/.test(out['from-sha256'])) return { problem: '--from-sha256 takes a SHA-256 in lower-case hex' }
  for (const key of ['installer', 'from', 'to']) if (key in out && versionOfInstaller(out[key]) === null) return { problem: `--${key} must name an installer AI-Code-Conductor-<version>.exe, not ${JSON.stringify(out[key])}` }
  return out
}

/** The version an installer's file name carries (AI-Code-Conductor-<version>.exe), or null. */
export function versionOfInstaller(file) {
  const m = /^AI-Code-Conductor-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.exe$/.exec(win32.basename(String(file)))
  return m ? m[1] : null
}

/** The line the app writes to app.log at start (src/main/index.ts). */
export const bootLine = (version, arch, name = SHOWN_NAME) => `[boot] ${name} ${version} running as win32-${arch}`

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

/** 2.1.3-beta.38 (the upgrade migration): a seed folder's config files, read where the app keeps them (resources/CONFIG). */
export const SEED_CONFIG_FILES = Object.freeze(['app-meta.json', 'configs.json', 'session-state.json', 'settings.json'])
/** The machines file, in the data root beside the mark (session-helper/install.ts instanceRecordPath). */
export const SEED_MACHINES_FILE = 'remote-machines.json'

/** Where each file of the seed folder `seed` goes in the data folder `data`, by name; a file of no other name is not copied. */
export function seedCopies(seed, data) {
  const out = []
  for (const name of readdirSync(seed).sort()) {
    if (SEED_CONFIG_FILES.includes(name)) out.push({ from: join(seed, name), to: win32.join(data, 'resources', 'CONFIG', name) })
    else if (name === SEED_MACHINES_FILE) out.push({ from: join(seed, name), to: win32.join(data, name) })
  }
  return out
}

/** A JSON file's value, or null when it is not there or does not parse. */
function readJsonOrNull(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null }
}

/** The ids of the entries of `list` that name one under `key`, sorted. */
const idsOf = (list, key) => (Array.isArray(list) ? list : []).map((e) => (e && typeof e === 'object' ? e[key] : undefined)).filter((v) => typeof v === 'string' && v.length > 0).sort()

/** What a data folder holds, by id: its saved configs, its saved tabs and its left-running sessions. */
export function inventoryOf(data) {
  const config = join(data, 'resources', 'CONFIG')
  const state = readJsonOrNull(join(config, 'session-state.json'))
  return {
    configs: idsOf(readJsonOrNull(join(config, 'configs.json')), 'id'),
    tabs: idsOf(state?.sessions, 'id'),
    leftRunning: idsOf(state?.detachedRemotes, 'sessionId'),
  }
}

/** An inventory by count (the log names no id). */
const sizesOf = (inv) => ({ configs: inv.configs.length, tabs: inv.tabs.length, leftRunning: inv.leftRunning.length })

/** Each kind of entry the update dropped (one there before and not after). */
export function inventoryProblems(before, after) {
  const problems = []
  for (const [key, what] of [['configs', 'saved configs'], ['tabs', 'saved tabs'], ['leftRunning', 'left-running sessions']]) {
    const gone = before[key].filter((id) => !after[key].includes(id))
    if (gone.length > 0) problems.push(`the update dropped ${what}: ${gone.join(', ')}`)
  }
  return problems
}

/** The app's counts line of the old configs (src/main/upgrade/move-record.ts moveCountsLine), from its log text, or null.
 *  A line of the log ends with what it is about, after " | " (src/main/debug-logger.ts): those are not its words. */
export const COUNTS_LINE_START = '[upgrade] old configs:'
export function countsLineOf(text) {
  for (const l of String(text ?? '').split(/\r?\n/)) {
    const at = l.indexOf(COUNTS_LINE_START)
    if (at >= 0) return l.slice(at).split(' | ')[0].trim()
  }
  return null
}

/** The counts line is there, and names no host, user or address (it counts, it never lists). */
export function countsLineProblems(line) {
  if (line === null) return [`the updated app wrote no counts line (${COUNTS_LINE_START}) to its log`]
  if (/@|\d+\.\d+\.\d+\.\d+|[a-z0-9-]+\.[a-z]{2,}/i.test(line)) return [`the counts line names a host, a user or an address: ${line}`]
  return []
}

/** Whether `p` is a full Windows path (a drive and a backslash): a root this check never guesses at. */
const isFullWindowsPath = (p) => typeof p === 'string' && /^[A-Za-z]:\\/.test(p)

/** Whether `child` is inside `parent`, by Windows path rules (case does not count). */
function isUnder(child, parent) {
  if (typeof child !== 'string' || typeof parent !== 'string') return false
  const c = win32.normalize(child).toLowerCase()
  const p = win32.normalize(parent).toLowerCase().replace(/\\+$/, '')
  return c.startsWith(`${p}\\`)
}

/** The hive of an install record, from its PSPath: 'HKLM', 'HKCU', or null. */
export function hiveOf(psPath) {
  const p = String(psPath ?? '')
  if (/::HKEY_LOCAL_MACHINE\\/i.test(p)) return 'HKLM'
  if (/::HKEY_CURRENT_USER\\/i.test(p)) return 'HKCU'
  return null
}

/**
 * What is wrong with where an install of `scope` went (`record`, from the
 * registry), with the folders `env` names: a per-user install is recorded in
 * HKCU and lives under this user's Programs folder (LOCALAPPDATA\Programs, as
 * multiUser.nsh's setInstallModePerUser picks it); a per-machine one is
 * recorded in HKLM and lives under the 64-bit Program Files (ProgramW6432):
 * on Windows on Arm too, where the installer is an x86 program and the arm64
 * app must still not go to the 32-bit Program Files (plan step L10.4).
 * No record: recordProblems says so.
 */
export function scopeProblems(record, scope, env) {
  if (!record) return []
  const problems = []
  const hive = hiveOf(record.PSPath)
  const [wantHive, rootName, root, what] = scope === 'per-machine'
    ? ['HKLM', 'ProgramW6432', env.ProgramW6432, 'the 64-bit Program Files']
    : ['HKCU', 'LOCALAPPDATA', isFullWindowsPath(env.LOCALAPPDATA) ? win32.join(env.LOCALAPPDATA, 'Programs') : env.LOCALAPPDATA, 'this user\'s Programs folder']
  if (hive !== wantHive) problems.push(`a ${scope} install is recorded under ${hive ?? 'no known hive'} (${record.PSPath}), not ${wantHive}`)
  if (!isFullWindowsPath(env[rootName])) problems.push(`${rootName} is not set to a full path (${JSON.stringify(env[rootName] ?? null)}), so ${what} is not known`)
  else if (!isUnder(record.folder, root)) problems.push(`a ${scope} install is in ${record.folder}, not under ${what} (${root})`)
  return problems
}

/** Every file of an app folder: [path from the folder with forward slashes, bytes], sorted by path. */
export function fileListOf(dir) {
  return filesUnder(dir).map((rel) => [rel, statSync(join(dir, ...rel.split('/'))).size])
}

/**
 * The file list of each app the installer carries, from the packaged folders
 * under `dist` (APP_DIRS): `{ lists: { x64, arm64 } }`, or `{ problems }`
 * when either folder is missing or empty.
 */
export function appFileLists(dist) {
  const lists = {}
  const problems = []
  for (const [arch, name] of Object.entries(APP_DIRS)) {
    const dir = join(dist, name)
    let isDir = false
    try { isDir = statSync(dir).isDirectory() } catch { isDir = false }
    if (!isDir) { problems.push(`no ${name} under ${dist}: the installer carries the x64 and the arm64 app, and both are listed`); continue }
    lists[arch] = fileListOf(dir)
    if (lists[arch].length === 0) problems.push(`${join(dist, name)} holds no file`)
  }
  return problems.length > 0 ? { problems } : { lists }
}

/** The file lists the packaging job wrote (appFileLists), read back: `{ lists }`, or `{ problem }`. */
export function parseAppFileLists(text) {
  let v
  try { v = JSON.parse(text) } catch (err) { return { problem: `the file list is not JSON: ${err.message}` } }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { problem: 'the file list is not an object of one list per architecture' }
  for (const arch of Object.keys(APP_DIRS)) {
    const list = v[arch]
    if (!Array.isArray(list) || list.length === 0) return { problem: `the file list holds no files for ${arch}` }
    for (const e of list) {
      if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string' || !Number.isSafeInteger(e[1]) || e[1] < 0) return { problem: `an ${arch} entry is not [path, bytes]: ${JSON.stringify(e)}` }
      if (e[0] === '' || e[0].startsWith('/') || /^[A-Za-z]:/.test(e[0]) || e[0].includes('\\') || e[0].split('/').includes('..')) return { problem: `an ${arch} entry is not a path inside the app: ${JSON.stringify(e[0])}` }
    }
  }
  return { lists: Object.fromEntries(Object.keys(APP_DIRS).map((arch) => [arch, v[arch]])) }
}

/** The names of up to `show` items, and how many more. */
const someOf = (items, show) => `${items.slice(0, show).join(', ')}${items.length > show ? `, and ${items.length - show} more` : ''}`

/**
 * What the install lacks of its package: each file of `listed` (the
 * package's [path, bytes]) must be in `installed` (the install folder's) with
 * the same size. Windows file names, so case does not count. Files of the
 * install that the package does not hold (the uninstaller the installer
 * writes) are extraFiles, not problems here.
 */
export function completenessProblems(listed, installed, show = 5) {
  if (listed.length === 0) return ['the package\'s file list is empty, so the install cannot be checked against it']
  const have = new Map(installed.map(([rel, bytes]) => [rel.toLowerCase(), bytes]))
  const missing = []
  const resized = []
  for (const [rel, bytes] of listed) {
    const got = have.get(rel.toLowerCase())
    if (got === undefined) missing.push(rel)
    else if (got !== bytes) resized.push(`${rel} is ${got} bytes, the package's ${bytes}`)
  }
  const problems = []
  const n = (count, one, many) => `${count} of the package's ${listed.length} files ${count === 1 ? one : many}`
  if (missing.length > 0) problems.push(`${n(missing.length, 'is', 'are')} not in the install (the installer left ${missing.length === 1 ? 'it' : 'them'} out): ${someOf(missing, show)}`)
  if (resized.length > 0) problems.push(`${n(resized.length, 'is not the size', 'are not the size')} the package holds: ${someOf(resized, show)}`)
  return problems
}

/** The files of the install the package does not hold, by path. */
export function extraFiles(listed, installed) {
  const known = new Set(listed.map(([rel]) => rel.toLowerCase()))
  return installed.map(([rel]) => rel).filter((rel) => !known.has(rel.toLowerCase()))
}

/** What is wrong with an install record (`record`, from the registry) for `version`, shown in the Apps list as `name` when one is given. */
export function recordProblems(record, version, name = null) {
  if (!record) return [`no install record of ${SHOWN_NAME} was found (HKCU or HKLM Uninstall)`]
  const problems = []
  if (name !== null && !String(record.DisplayName ?? '').startsWith(name)) problems.push(`the Apps list calls it ${JSON.stringify(record.DisplayName)}, not ${name}`)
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
$r = Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue | Where-Object { ${RECORD_NAME_TEST} } | Select-Object -First 1 DisplayName, DisplayVersion, UninstallString, InstallLocation, PSPath
if ($r) { $r | ConvertTo-Json -Compress } else { 'null' }`
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim()
  const record = JSON.parse(text || 'null')
  if (!record) return null
  return { ...record, folder: record.InstallLocation || folderOfUninstallString(record.UninstallString) }
}

/**
 * What the app's updater passes to Setup on Windows (src/main/installer-arguments.ts UPDATE_ARGUMENT; tests/unit/scripts/windows-install-check.test.ts
 * holds the two equal): one flag of its own, no kind of install, and never --updated (which makes Setup keep the shortcuts it finds).
 */
export const UPDATER_ARGUMENTS = Object.freeze(['--ccc-update'])

/**
 * The arguments of one silent run of Setup. `updater`: as the app's own updater starts it (silent, plus its flag, and no kind whatever the old
 * install's: Setup reads which kinds are recorded). Otherwise a silent Setup for this user, or for every user (/allusers).
 */
export function installerArguments(scope, updater = false) {
  if (updater) return ['/S', ...UPDATER_ARGUMENTS]
  return scope === 'per-machine' ? ['/S', '/allusers'] : ['/S']
}

/** Run an installer silently, for this user or (per-machine) for every user, and return its exit status. */
function runInstaller(file, log, scope = 'per-user', updater = false) {
  const t = Date.now()
  const args = installerArguments(scope, updater)
  const r = spawnSync(file, args, { stdio: 'inherit', timeout: 15 * 60_000, windowsHide: true, env: cleanEnv(process.env) })
  log(`installer ${basename(file)} ${args.join(' ')} exited ${r.status}${r.error ? ` (${r.error.message})` : ''} after ${Math.round((Date.now() - t) / 1000)} s`)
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

/** Check 2: every file of the package is in the install, with the package's size. */
function checkComplete(installDir, arch, listed, log) {
  const installed = fileListOf(installDir)
  const problems = completenessProblems(listed, installed)
  const extra = extraFiles(listed, installed)
  log(`files: ${problems.length === 0 ? `all ${listed.length} files of the ${arch} package are in ${installDir} with the package's sizes` : `the install does not hold the ${arch} package's ${listed.length} files as packaged`}; ${extra.length} file${extra.length === 1 ? '' : 's'} the package does not hold${extra.length > 0 ? `: ${someOf(extra, 20)}` : ''}`)
  return problems
}

/** Check 3: every file of the install, by machine type. */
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

/** Check 4: the installed helper, its version and its self-test. */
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

/** Check 5: the installed program as Node, with the app's own native modules. */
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

/** The app's log and the older copies it keeps beside it when it fills (src/main/debug-logger.ts rotateLogFiles), oldest first. */
export const APP_LOGS = Object.freeze(['app.log.3', 'app.log.2', 'app.log.1', 'app.log'])
/** One log file is told from another by how it starts: each begins with its own first line and that line's time. */
const LOG_HEAD = 512
/** How long the app must still run after its own boot line. */
export const APP_UP_MS = 10_000

const logBytes = (file) => { try { return readFileSync(file) } catch { return null } }

/** What the log files in `dir` hold now: each one's length and first bytes. Read before a start. */
export function logMark(dir) {
  return APP_LOGS.map((name) => logBytes(join(dir, name))).filter((b) => b?.length).map((b) => ({ size: b.length, head: Buffer.from(b.subarray(0, LOG_HEAD)) }))
}

/**
 * What the app's log gained since `mark`, oldest first. A file that starts as a marked one did, and is no shorter, is that
 * file, under its own name or (the log rotated) a later one, so only what it gained counts; any other file is new.
 */
export function logSince(dir, mark) {
  return APP_LOGS.map((name) => {
    const b = logBytes(join(dir, name))
    if (!b) return ''
    const seen = Math.max(0, ...mark.filter((m) => b.length >= m.size && b.subarray(0, m.head.length).equals(m.head)).map((m) => m.size))
    return b.subarray(seen).toString('utf8')
  }).join('')
}

/** What the start check does on the machine; a test gives its own, with a clock of its own. */
export const SYSTEM = Object.freeze({
  start: (exe, data) => {
    const child = spawn(exe, [], { stdio: 'ignore', windowsHide: false, env: cleanEnv(process.env, { CCC_E2E_DATA_DIR: data }) })
    let exited = null
    child.on('exit', (code, signal) => { exited = code ?? signal })
    return { pid: child.pid, exited: () => exited }
  },
  stopTree,
  processesUnder,
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => Date.now(),
})

/**
 * Check 6: the app starts, says its version and architecture, opens its log
 * database, and is still running APP_UP_MS after its boot line. Only what this
 * start added to the log is read: a data folder an earlier start used holds that
 * start's lines, the same boot line and counts line among them.
 *
 * `seeded` (2.1.3-beta.38, the upgrade migration): the app starts on that
 * data folder instead of a fresh one, which is kept, and once it is up its
 * counts line of the old configs is read from its log (`seeded.counts`).
 */
export async function checkAppStarts(installDir, arch, version, log, seeded = null, name = SHOWN_NAME, system = SYSTEM) {
  const data = seeded ? seeded.data : mkdtempSync(join(tmpdir(), 'aicc-install-data-'))
  const logDir = join(data, 'debug')
  const appLog = join(logDir, 'app.log')
  const db = join(data, 'transcripts.db')
  const want = bootLine(version, arch, name)
  // Both read before the start: what an earlier start left is not this start's.
  const mark = logMark(logDir)
  const dbWas = existsSync(db)
  const app = system.start(join(installDir, APP_EXE), data)
  const started = system.now()
  let line = null
  let lineAt = 0
  let dbOk = false
  while (system.now() - started < 180_000 && app.exited() === null && !(line && dbOk)) {
    await system.sleep(2000)
    if (!line) {
      line = logSince(logDir, mark).split(/\r?\n/).find((l) => l.includes(want)) ?? null
      if (line) lineAt = system.now()
    }
    if (!dbOk && existsSync(db)) { try { dbOk = isSqliteHeader(readFileSync(db).subarray(0, 16)) } catch { dbOk = false } }
  }
  if (seeded && line && app.exited() === null) {
    while (system.now() - started < 270_000 && app.exited() === null && seeded.counts === null) {
      await system.sleep(2000)
      seeded.counts = countsLineOf(logSince(logDir, mark))
    }
    log(`app: the counts line: ${seeded.counts ?? 'none'}`)
  }
  // An app that ends soon after its boot line did not start.
  while (line && app.exited() === null && system.now() - lineAt < APP_UP_MS) await system.sleep(1000)
  const exited = app.exited()
  const seconds = Math.round((system.now() - started) / 1000)
  const afterLine = line ? `, ${Math.round((system.now() - lineAt) / 1000)} s after its boot line` : ''
  log(`app: ${line ? `app.log says: ${line.trim()}` : `no line "${want}" in ${appLog}`} (after ${seconds} s)`)
  log(`app: ${dbOk ? `the log database ${db} is a SQLite file` : `the log database ${db} is ${existsSync(db) ? 'not a SQLite file' : 'missing'}`}${dbWas ? ' (it was there before this start)' : ''}`)
  if (line) log(`app: ${exited === null ? `still running${afterLine}` : `ended (${exited})${afterLine}`}`)
  const problems = []
  if (exited !== null) problems.push(`the app exited ${exited} within ${seconds} s of its start${afterLine}`)
  if (!line) problems.push(`the app did not write "${want}" to app.log in ${seconds} s`)
  if (!dbOk) problems.push(`the app did not open its log database (${db}) in ${seconds} s`)
  if (!line || !dbOk) {
    for (const l of logSince(logDir, mark).trim().split(/\r?\n/).filter(Boolean).slice(-15)) log(`app: app.log | ${l}`)
  }
  if (app.exited() === null) system.stopTree(app.pid)
  await system.sleep(3000)
  for (const [pid, p] of system.processesUnder(installDir)) {
    log(`app: stopping ${p} (${pid}), left after the app`)
    system.stopTree(pid)
  }
  if (!seeded) rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  return problems
}

/**
 * 2.1.3-beta.38 (the upgrade migration): the old install started once on
 * the seeded data folder `data`, as its user would have run it before
 * updating, then stopped. It writes what it writes; nothing is judged but
 * that it started and did not exit by itself.
 */
async function startOld(installDir, data, version, log, keepOpen = false) {
  const appLog = join(data, 'debug', 'app.log')
  const child = spawn(join(installDir, APP_EXE), [], { stdio: 'ignore', windowsHide: false, env: cleanEnv(process.env, { CCC_E2E_DATA_DIR: data }) })
  let exited = null
  child.on('exit', (code) => { exited = code })
  const started = Date.now()
  while (Date.now() - started < 120_000 && exited === null && !(Date.now() - started > 30_000 && existsSync(appLog))) {
    await new Promise((r) => setTimeout(r, 2000))
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  log(`old app: ${version} started on its data folder; ${existsSync(appLog) ? 'its app.log is there' : 'no app.log'} after ${seconds} s`)
  const problems = exited !== null ? [`the old app (${version}) exited ${exited} within ${seconds} s on its data folder`] : []
  // Left running for an install over an open app; the caller reads which processes it holds.
  if (keepOpen) { child.unref(); return problems }
  if (exited === null) stopTree(child.pid)
  await new Promise((r) => setTimeout(r, 3000))
  for (const [pid, p] of processesUnder(installDir)) {
    log(`old app: stopping ${p} (${pid}), left after the app`)
    stopTree(pid)
  }
  return problems
}

/**
 * The app's default settings file for this user (its data folder under
 * LOCALAPPDATA, then resources/CONFIG), or null when LOCALAPPDATA is not a
 * full path: never a folder relative to where this runs.
 */
export function settingsFileOf(env) {
  return isFullWindowsPath(env.LOCALAPPDATA) ? win32.join(env.LOCALAPPDATA, PRODUCT, 'resources', 'CONFIG', 'settings.json') : null
}

/** The packaging job's file lists (appFileLists), read from `file`: `{ lists }` or `{ problem }`. */
function readAppFileLists(file) {
  let text
  try { text = readFileSync(file, 'utf8') } catch (err) { return { problem: `the file list ${file} cannot be read: ${err.message}` } }
  const got = parseAppFileLists(text)
  return 'problem' in got ? { problem: `${file}: ${got.problem}` } : got
}

/** `files`: write each packaged app's file list for the install and update jobs. */
function files({ dist, out }, log) {
  const got = appFileLists(dist)
  if ('problems' in got) return got.problems
  mkdirSync(dirname(resolve(out)), { recursive: true })
  writeFileSync(out, `${JSON.stringify(got.lists)}\n`)
  log(`files: wrote ${out}: ${Object.entries(got.lists).map(([arch, list]) => `${arch} ${list.length} files (${APP_DIRS[arch]})`).join(', ')}`)
  return []
}

async function install({ installer, arch, scope, files: listFile }, root, log) {
  const version = versionOfInstaller(installer)
  const read = readAppFileLists(listFile)
  if ('problem' in read) return [`${read.problem}: refused, nothing installed`]
  const bytes = statSync(installer).size
  log(`installer: ${basename(installer)} is ${bytes} bytes (${BETA29.version}'s was ${BETA29.bytes}: ${(bytes / BETA29.bytes).toFixed(2)} times); SHA-256 ${sha256Of(installer)}`)
  log(`runner: Node runs as ${process.platform}-${process.arch}; PROCESSOR_ARCHITECTURE=${process.env.PROCESSOR_ARCHITECTURE}; ProgramW6432=${process.env.ProgramW6432}; installing ${scope}`)
  const problems = []
  const status = runInstaller(installer, log, scope)
  if (status !== 0) return [`the installer exited ${status}`]
  const record = readInstallRecord()
  log(`record: ${JSON.stringify(record)}`)
  problems.push(...recordProblems(record, version, SHOWN_NAME))
  if (!record?.folder) return problems
  const where = scopeProblems(record, scope, process.env)
  log(`scope: ${where.length === 0 ? `a ${scope} install, recorded under ${hiveOf(record.PSPath)}, in ${record.folder}` : 'NOT the scope asked for'}`)
  problems.push(...where)
  const dir = record.folder
  const saved = readFolderValues().values
  log(`folder values after the install: ${JSON.stringify(saved)}`)
  problems.push(...freshInstallProblems(saved))
  problems.push(...checkComplete(dir, arch, read.lists[arch], log))
  problems.push(...checkFiles(dir, arch, log))
  problems.push(...checkHelper(dir, arch, root, log))
  problems.push(...checkProbe(dir, arch, log))
  const links = linksInto(scope, dir)
  log(`links: ${linkWords(links)}`)
  // A fresh install: one link under the program's name in each place, and none under the former one.
  problems.push(...linkProblems([{ place: 'Desktop' }, { place: 'Programs' }], links, SHOWN_NAME, FORMER_NAME))
  const icons = iconPictures([join(dir, APP_EXE), join(dir, UNINSTALLER), resolve(installer)])
  log(`icons at 32 pixels, how far from the app's: the uninstaller ${pictureDistance(icons[0], icons[1]).toFixed(1)}, the installer ${pictureDistance(icons[0], icons[2]).toFixed(1)}`)
  problems.push(...iconProblems(icons))
  problems.push(...(await checkAppStarts(dir, arch, version, log)))
  problems.push(...(await checkSavedFolders(dir, arch, version, log)))
  return problems
}

/** 2.1.3-beta.38 (the upgrade migration): what a seeded entry does not show. */
export const MACHINES_PAGE_NOT_SHOWN = 'machines page: NOT SHOWN. The updated app is started on the seeded folder and its counts line read; the page is not driven here.'

/** The settings line: whether the update left the file planted in the app's
 *  default data folder as it was. The updated app starts on a data folder of
 *  its own (a fresh one, or the seeded one when `seeded`), so whether it
 *  reads that file is not shown either way. */
export function settingsLine(file, same, exists, seeded) {
  const start = seeded
    ? 'the updated app starts on the seeded data folder below, not on this file\'s'
    : 'the updated app starts on a fresh data folder below'
  return `settings: ${file} ${same ? `is still there, unchanged by the update (${start}, so whether it reads this file is not shown)` : exists ? 'was CHANGED by the update' : 'is GONE after the update'}`
}

/** The two values under the app's own registry key that name the data and resources folders (src/main/data-paths.ts; build/installer.nsh ReadUserPath). */
export const FOLDER_VALUES = Object.freeze(['DataDirectory', 'ResourcesDirectory'])
const BRAND_KEY_PS = 'HKCU:\\Software\\AI Code Conductor'

/**
 * What one install over another must leave as it was. `f`: the install record before and after (`before`, `after`: folder and registry
 * path), how many uninstall records of the app there are after (`records`), the two folder values before and after (`valuesBefore`,
 * `valuesAfter`) and whether each folder is still there (`foldersAfter`).
 */
export function updaterLegProblems(f) {
  const problems = []
  const norm = (p) => (typeof p === 'string' && p !== '' ? win32.normalize(p).toLowerCase().replace(/\\+$/, '') : '')
  if (norm(f.before?.folder) === '' || norm(f.before?.folder) !== norm(f.after?.folder)) {
    problems.push(`the install landed in ${f.after?.folder ?? 'no folder'}, not in the folder of the install it replaced, ${f.before?.folder ?? 'no folder'}`)
  }
  if ((f.before?.PSPath ?? '') !== (f.after?.PSPath ?? '')) problems.push(`the Apps list entry's registry key changed: it was ${f.before?.PSPath}, it is ${f.after?.PSPath}`)
  if (f.records !== 1) problems.push(`${f.records} uninstall records of the app stand after the update, not one`)
  problems.push(...keptFolderProblems(f.valuesBefore, f.valuesAfter, f.foldersAfter))
  return problems
}

/**
 * What is wrong with the app's links after one install over another: `before` and `after` list the links that lead into the install
 * folder, each `{ place, name }` (place: Desktop or Programs). In each place that had one there is exactly one, under `name`, and no
 * link under `former` is left anywhere.
 */
export function linkProblems(before, after, name, former) {
  const problems = []
  for (const place of [...new Set(before.map((l) => l.place))]) {
    const here = after.filter((l) => l.place === place).map((l) => l.name)
    if (here.length !== 1 || here[0] !== `${name}.lnk`) problems.push(`${place} holds ${here.length === 0 ? 'no link to the app' : here.join(' and ')}, not ${name}.lnk alone`)
  }
  if (former !== name) for (const l of after.filter((l) => l.name === `${former}.lnk`)) problems.push(`the link ${l.name} is left in ${l.place}`)
  return problems
}

/** What is wrong with the folder values after a fresh silent install: it saves none. */
export function freshInstallProblems(values) {
  return FOLDER_VALUES.filter((key) => (values?.[key] ?? null) !== null)
    .map((key) => `a fresh install saved ${key} = ${JSON.stringify(values[key])}; the app's first run chooses the folder`)
}

/** Saved data folders that are not full paths, each started on once: one leads to the app's own data, one to nothing. */
export const SAVED_FOLDER_CASES = Object.freeze([
  Object.freeze({ value: 'aicc-saved-data', data: true }),
  Object.freeze({ value: 'aicc-saved-nothing', data: false }),
])

/**
 * What is wrong with a start on a saved data folder that was not a full path. `f`: the case (`value`, `data`), the folder it leads to
 * from where the app was started (`leadsTo`), the value after the start (`valueAfter`), which folder's app.log got the boot line
 * (`ranOn`: 'leadsTo', 'default' or null) and whether `leadsTo` is there after (`made`).
 */
export function savedFolderProblems(f) {
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && win32.normalize(a).toLowerCase() === win32.normalize(b).toLowerCase()
  const problems = []
  if (f.data) {
    if (!same(f.valueAfter, f.leadsTo)) problems.push(`the saved folder ${f.value} leads to the app's data, so its full path ${f.leadsTo} is saved in its place; the value is ${JSON.stringify(f.valueAfter)}`)
    if (f.ranOn !== 'leadsTo') problems.push(`the app did not run on ${f.leadsTo}, where the app's data is`)
  } else {
    if (f.valueAfter !== f.value) problems.push(`the saved folder ${f.value} leads to nothing, so it stays as saved; the value is ${JSON.stringify(f.valueAfter)}`)
    if (f.ranOn !== 'default') problems.push('the app did not run on its default data folder')
    if (f.made) problems.push(`${f.leadsTo} was made, though nothing of the app's was there`)
  }
  return problems
}

/** Set one folder value under the app's registry key, or take it away (`value` null). The key is made when it is not there. */
function setFolderValue(key, value) {
  const set = value === null
    ? `Remove-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -ErrorAction SilentlyContinue`
    : `if (-not (Test-Path -Path '${BRAND_KEY_PS}')) { New-Item -Path '${BRAND_KEY_PS}' | Out-Null }; Set-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -Value '${value.replace(/'/g, "''")}'`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', set], { encoding: 'utf8', timeout: 60_000, windowsHide: true })
}

/** The installed app started in `cwd` with no data folder of this job's, until one of `logs` (name to app.log) holds `want`: that name, or null. */
async function startsOn(installDir, cwd, logs, want, log) {
  const textOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')
  // What a log held before this start is not this start's.
  const held = Object.fromEntries(Object.entries(logs).map(([name, file]) => [name, textOf(file).length]))
  const child = spawn(join(installDir, APP_EXE), [], { cwd, stdio: 'ignore', windowsHide: false, env: cleanEnv(process.env) })
  let exited = null
  child.on('exit', (code) => { exited = code })
  const started = Date.now()
  let on = null
  while (Date.now() - started < 180_000 && exited === null && on === null) {
    await new Promise((r) => setTimeout(r, 2000))
    for (const [name, file] of Object.entries(logs)) {
      if (textOf(file).slice(held[name]).includes(want)) on = name
    }
  }
  log(`saved folder: ${on === null ? `no "${want}" in any app.log` : `the app ran on ${logs[on]}`} after ${Math.round((Date.now() - started) / 1000)} s${exited === null ? '' : `, exited ${exited}`}`)
  if (exited === null) stopTree(child.pid)
  await new Promise((r) => setTimeout(r, 3000))
  for (const [pid, p] of processesUnder(installDir)) {
    log(`saved folder: stopping ${p} (${pid}), left after the app`)
    stopTree(pid)
  }
  return on
}

/** Check 8: the two planted saved folders (SAVED_FOLDER_CASES). */
async function checkSavedFolders(installDir, arch, version, log) {
  if (!isFullWindowsPath(process.env.LOCALAPPDATA)) return [`LOCALAPPDATA is not set to a full path (${JSON.stringify(process.env.LOCALAPPDATA ?? null)}), so the default data folder is not known`]
  const defaultLog = win32.join(process.env.LOCALAPPDATA, PRODUCT, 'debug', 'app.log')
  // Never over a value that is there.
  if (readFolderValues().values.DataDirectory !== null) return ['DataDirectory is already set, so no folder is planted over it']
  const problems = []
  for (const c of SAVED_FOLDER_CASES) {
    const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'aicc-saved-')))
    const leadsTo = win32.join(cwd, c.value)
    if (c.data) mkdirSync(join(leadsTo, 'sessions'), { recursive: true })
    try {
      setFolderValue('DataDirectory', c.value)
      const ranOn = await startsOn(installDir, cwd, { leadsTo: win32.join(leadsTo, 'debug', 'app.log'), default: defaultLog }, bootLine(version, arch), log)
      const valueAfter = readFolderValues().values.DataDirectory
      log(`saved folder: DataDirectory was ${JSON.stringify(c.value)} (${c.data ? "leading to the app's data" : 'leading to nothing'}), is ${JSON.stringify(valueAfter)}`)
      problems.push(...savedFolderProblems({ ...c, leadsTo, valueAfter, ranOn, made: existsSync(leadsTo) }))
    } finally {
      setFolderValue('DataDirectory', null)
      try { rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 }) } catch { /* the runner is thrown away */ }
    }
  }
  return problems
}

/** What an update changed of the two folder values it must keep (before and after), and each saved folder that is gone after it. */
export function keptFolderProblems(valuesBefore, valuesAfter, foldersAfter) {
  const problems = []
  for (const key of FOLDER_VALUES) {
    const was = valuesBefore?.[key] ?? null
    const now = valuesAfter?.[key] ?? null
    if (was !== now) problems.push(`the ${key} registry value was changed by the update: it was ${JSON.stringify(was)}, it is ${JSON.stringify(now)}`)
    if (was && foldersAfter?.[key] !== true) problems.push(`the ${key} folder ${was} is gone after the update`)
  }
  return problems
}

/** How many uninstall records of the product stand, in HKCU and in both views of HKLM. */
function countInstallRecords() {
  const ps = `$keys = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*', 'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')
@(Get-ItemProperty -Path $keys -ErrorAction SilentlyContinue | Where-Object { ${RECORD_NAME_TEST} }).Count`
  return Number.parseInt(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim(), 10)
}

/** The folders a link of this scope is made in (this user's, or every user's), by the place's name: Desktop and the Start menu's Programs. */
const linkFolders = (scope) => (scope === 'per-machine' ? { Desktop: 'CommonDesktopDirectory', Programs: 'CommonPrograms' } : { Desktop: 'Desktop', Programs: 'Programs' })

/** The links in those folders that lead into `installDir`: `{ place, name, path }` each. */
function linksInto(scope, installDir) {
  const each = Object.entries(linkFolders(scope)).map(([place, kind]) => `Get-ChildItem -LiteralPath ([Environment]::GetFolderPath('${kind}')) -Filter '*.lnk' -File -ErrorAction SilentlyContinue | ForEach-Object { [pscustomobject]@{ place = '${place}'; name = $_.Name; path = $_.FullName; target = $s.CreateShortcut($_.FullName).TargetPath } }`)
  const ps = `$s = New-Object -ComObject WScript.Shell; $all = @(${each.join('; ')}); ConvertTo-Json -Compress -InputObject $all`
  const all = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim() || '[]')
  const under = `${resolve(installDir).toLowerCase()}${sep}`
  return [all].flat().filter((l) => typeof l?.target === 'string' && resolve(l.target).toLowerCase().startsWith(under))
}

const linkWords = (links) => (links.length === 0 ? 'none' : links.map((l) => `${l.place}/${l.name}`).join(', '))

/** What this user's taskbar keeps pinned, by file name. A script cannot pin a program, so this only writes down what stands there. */
function pinnedNames() {
  const dir = win32.join(process.env.APPDATA ?? '', 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar')
  try { return readdirSync(dir).join(', ') || 'nothing' } catch { return 'no pinned folder' }
}

/**
 * Stand-ins for what the app keeps a sign-in in: a file in its userData folder (%APPDATA%, the npm name) and one under the resources
 * folder's account-profiles. An install over another, either way, leaves both unchanged.
 */
function plantSignInMarkers(resources, log) {
  const files = [win32.join(process.env.APPDATA ?? '', PACKAGE.name, 'install-check-sign-in.bin'), win32.join(resources, 'account-profiles', 'install-check', 'sign-in.bin')]
  return files.map((file) => {
    mkdirSync(dirname(file), { recursive: true })
    const bytes = randomBytes(64)
    writeFileSync(file, bytes)
    log(`sign-ins: planted ${file}`)
    return { file, bytes }
  })
}

/** Each planted sign-in file that is gone or changed. */
export function markerProblems(markers, read = (file) => (existsSync(file) ? readFileSync(file) : null)) {
  return markers.filter((m) => !read(m.file)?.equals(m.bytes)).map((m) => `${m.file} is gone or changed`)
}

/** The 32 pixel picture of each file's icon: its pixels as blue, green, red and opacity bytes, the colours scaled by the opacity. */
function iconPictures(files) {
  const list = files.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ')
  const ps = `Add-Type -AssemblyName System.Drawing; foreach ($f in @(${list})) { $b = [System.Drawing.Icon]::ExtractAssociatedIcon($f).ToBitmap(); $o = New-Object 'System.Collections.Generic.List[byte]'; for ($y = 0; $y -lt 32; $y++) { for ($x = 0; $x -lt 32; $x++) { $c = $b.GetPixel($x, $y); foreach ($v in @($c.B, $c.G, $c.R)) { $o.Add([byte][math]::Floor($v * $c.A / 255)) }; $o.Add($c.A) } }; [Convert]::ToBase64String($o.ToArray()) }`
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim().split(/\r?\n/).map((l) => Buffer.from(l.trim(), 'base64'))
}

/** How far two pictures of one size are apart: the mean difference of their bytes, 0 to 255; Infinity when they cannot be compared. */
export function pictureDistance(a, b) {
  if (!a?.length || a.length !== b?.length) return Infinity
  let total = 0
  for (let i = 0; i < a.length; i += 1) total += Math.abs(a[i] - b[i])
  return total / a.length
}

/** Two pictures no further apart than this are one icon: a program may hold it at another colour depth. */
export const SAME_ICON = 8

/** What is wrong with the three icons: the installer has its own, and the uninstaller keeps the app's. */
export function iconProblems([app, uninstaller, installer]) {
  const problems = []
  if (!(pictureDistance(app, uninstaller) <= SAME_ICON)) problems.push('the uninstaller does not show the app\'s icon')
  if (!installer?.length || pictureDistance(app, installer) <= SAME_ICON) problems.push('the installer shows the app\'s icon, not its own')
  return problems
}

/** Plant the two folder values (and the two folders they name), as an earlier installer saved them, unless the key already holds them; the values as they stand. */
function plantFolderValues(log) {
  const dirs = {}
  const ps = (cmd) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim()
  // Never New-Item -Force on a key that is there: it can clear what the key holds.
  ps(`if (-not (Test-Path -Path '${BRAND_KEY_PS}')) { New-Item -Path '${BRAND_KEY_PS}' | Out-Null }`)
  const planted = []
  for (const key of FOLDER_VALUES) {
    const there = ps(`(Get-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -ErrorAction SilentlyContinue).'${key}'`)
    if (there) { dirs[key] = there; continue }
    const dir = mkdtempSync(join(tmpdir(), `aicc-update-${key.toLowerCase()}-`))
    ps(`Set-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -Value '${dir.replace(/'/g, "''")}'`)
    dirs[key] = dir
    planted.push({ key, dir })
  }
  log(`folder values: ${FOLDER_VALUES.map((k) => `${k} = ${dirs[k]}`).join('; ')} (${planted.length} planted by this job, the rest already there)`)
  return { values: dirs, planted }
}

/** The folder values as the registry holds them now, each null when not set, and whether each folder exists. */
function readFolderValues() {
  const values = {}
  const folders = {}
  for (const key of FOLDER_VALUES) {
    const v = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -ErrorAction SilentlyContinue).'${key}'`], { encoding: 'utf8', timeout: 60_000, windowsHide: true }).trim()
    values[key] = v || null
    folders[key] = v ? existsSync(v) : false
  }
  return { values, folders }
}

/** Take back what plantFolderValues planted: the two values, and their folders. The key itself stays when it held anything of its own. */
function unplantFolderValues(planted) {
  for (const { key, dir } of planted) {
    try { execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Remove-ItemProperty -Path '${BRAND_KEY_PS}' -Name '${key}' -ErrorAction SilentlyContinue`], { timeout: 60_000, windowsHide: true }) } catch { /* the runner is thrown away */ }
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 }) } catch { /* ditto */ }
  }
}

/**
 * One install over the one before: the record, the links, the package's files, the architecture of every file, the settings, the start.
 * `mode`: the `scope` of the install it replaces and `updater` (started as the app's own updater starts it); what the old install left
 * (`before`, its record; `former`, its name; `linksBefore`; `valuesBefore`; `markers`) and the processes of an app left open (`openPids`).
 */
async function updateOnto(file, arch, listed, planted, log, seeded, mode) {
  const version = versionOfInstaller(file)
  const status = runInstaller(file, log, mode.scope, mode.updater)
  if (status !== 0) return [`the installer ${basename(file)} exited ${status}`]
  const record = readInstallRecord()
  log(`record: ${JSON.stringify(record)}`)
  const problems = recordProblems(record, version, SHOWN_NAME)
  if (!record?.folder) return problems
  problems.push(...scopeProblems(record, mode.scope, process.env))
  if (mode.openPids) {
    const still = processesUnder(record.folder).filter(([pid]) => mode.openPids.includes(pid))
    log(`open app: ${mode.openPids.length} process(es) ran from the folder when Setup started, ${still.length} after it`)
    if (mode.openPids.length === 0) problems.push('the old app was not running when Setup started')
    if (still.length > 0) problems.push(`Setup left ${still.length} process(es) of the open app running: ${still.map(([, p]) => basename(p)).join(', ')}`)
  }
  // Read before the app is started: nothing the app does can have changed these.
  const now = readFolderValues()
  const linksAfter = linksInto(mode.scope, record.folder)
  const facts = { before: mode.before, after: record, records: countInstallRecords(), valuesBefore: mode.valuesBefore, valuesAfter: now.values, foldersAfter: now.folders }
  log(`over the old install: setup was started with ${installerArguments(mode.scope, mode.updater).join(' ')}; folder ${record.folder} (before: ${mode.before.folder}); ${facts.records} uninstall record(s); ${FOLDER_VALUES.map((k) => `${k} ${now.values[k] === mode.valuesBefore[k] ? 'unchanged' : 'CHANGED'}`).join(', ')}; links before: ${linkWords(mode.linksBefore)}; after: ${linkWords(linksAfter)}; pinned on the taskbar: ${pinnedNames()} (a script cannot pin, so a pin's fate is NOT SHOWN)`)
  if (mode.updater) log('wizard: NOT DRAWN. A silent Setup shows no page, so that it skips its Welcome page and the question of who the install is for, shows the install-location page once, and starts the app by itself at the end, is held by the guard test of build/installer.nsh and is for the owner to see on the first real update after 2.1.3-beta.42.')
  problems.push(...updaterLegProblems(facts))
  problems.push(...linkProblems(mode.linksBefore, linksAfter, SHOWN_NAME, mode.former))
  problems.push(...markerProblems(mode.markers))
  problems.push(...checkComplete(record.folder, arch, listed, log))
  problems.push(...checkFiles(record.folder, arch, log))
  // Only that the update did not delete or change it: no installer writes
  // there, and the updated app below starts on a data folder of its own
  // (CCC_E2E_DATA_DIR: a fresh one, or with --seed the seeded one), so it
  // never reads this file.
  const same = existsSync(planted.file) && readFileSync(planted.file).equals(planted.bytes)
  log(settingsLine(planted.file, same, existsSync(planted.file), seeded !== null))
  if (!same) problems.push(`the settings file ${planted.file} did not stay as it was`)
  problems.push(...(await checkAppStarts(record.folder, arch, version, log, seeded)))
  return problems
}

/** The former installer run over the new build, as a person would run it: the former name is back, and nothing is lost. */
async function goBack(file, arch, log, seeded, mode) {
  const version = versionOfInstaller(file)
  const before = readInstallRecord()
  const linksBefore = linksInto(mode.scope, before.folder)
  const status = runInstaller(file, log, mode.scope)
  if (status !== 0) return [`going back: the installer ${basename(file)} exited ${status}`]
  const record = readInstallRecord()
  log(`going back: record: ${JSON.stringify(record)}`)
  const problems = recordProblems(record, version, mode.former)
  if (!record?.folder) return problems
  const now = readFolderValues()
  const linksAfter = linksInto(mode.scope, record.folder)
  log(`going back: ${linkWords(linksBefore)} became ${linkWords(linksAfter)}`)
  problems.push(...updaterLegProblems({ before, after: record, records: countInstallRecords(), valuesBefore: mode.valuesBefore, valuesAfter: now.values, foldersAfter: now.folders }))
  problems.push(...linkProblems(linksBefore, linksAfter, mode.former, SHOWN_NAME))
  problems.push(...markerProblems(mode.markers))
  problems.push(...(await checkAppStarts(record.folder, arch, version, log, seeded ? { data: seeded.data, counts: 'not asked of the former build' } : null, mode.former)))
  if (seeded) problems.push(...inventoryProblems(seeded.before, inventoryOf(seeded.data)))
  return problems.map((p) => (p.startsWith('going back:') ? p : `going back: ${p}`))
}

async function update(args, log) {
  // A settings file in the app's default data folder, as the app keeps it:
  // under a LOCALAPPDATA that is a full path, or nowhere.
  const file = settingsFileOf(process.env)
  if (file === null) return [`LOCALAPPDATA is not set to a full path (${JSON.stringify(process.env.LOCALAPPDATA ?? null)}): refused, nothing installed`]
  const read = readAppFileLists(args.files)
  if ('problem' in read) return [`${read.problem}: refused, nothing installed`]
  const from = args.from
  const sum = sha256Of(from)
  log(`from: ${basename(from)}, ${statSync(from).size} bytes, SHA-256 ${sum}`)
  if (sum !== args['from-sha256']) return [`${basename(from)}'s SHA-256 is ${sum}, not ${args['from-sha256']}: refused, nothing installed`]
  const scope = args.scope ?? 'per-user'
  const updater = args.updater === true
  const open = args.open === true
  const status = runInstaller(from, log, scope)
  if (status !== 0) return [`the installer ${basename(from)} exited ${status}`]
  const before = readInstallRecord()
  log(`record before: ${JSON.stringify(before)}`)
  const problems = recordProblems(before, versionOfInstaller(from))
  // A per-user install is the older paths' as they were; the all-users one is held to the scope it was asked for.
  if (scope === 'per-machine') problems.push(...scopeProblems(before, scope, process.env))
  if (problems.length > 0) return problems
  const former = shownNameOf(before.DisplayName)
  if (args['removed-desktop-link']) {
    for (const l of linksInto(scope, before.folder).filter((l) => l.place === 'Desktop')) rmSync(l.path, { force: true })
    log('the desktop link was removed, as a person may')
  }
  const linksBefore = linksInto(scope, before.folder)
  log(`before: shown as ${former}; links: ${linkWords(linksBefore)}; pinned on the taskbar: ${pinnedNames()}`)
  if (linksBefore.length === 0) return ['the old install made no link to the app, so the leg shows nothing of the links']
  const m = machineOfFile(join(before.folder, APP_EXE))
  log(`before: ${APP_EXE} is ${m === null ? 'not a Windows program' : machineName(m)}`)
  if (m !== MACHINE_OF_ARCH[args.before]) return [`the old install is ${m === null ? 'not a Windows program' : machineName(m)}, not ${args.before}`]
  mkdirSync(dirname(file), { recursive: true })
  const bytes = Buffer.from(`${JSON.stringify({ installCheckMarker: randomBytes(8).toString('hex') }, null, 2)}\n`)
  writeFileSync(file, bytes)
  log(`settings: planted ${file} (${bytes.length} bytes)`)
  const planted = { file, bytes }
  if (sha256Of(args.to) === sum) log(`later build: ${basename(args.to)} is installed over itself, standing in for a later build (none exists when this one is made)`)
  // 2.1.3-beta.38 (the upgrade migration): a data folder as the old build left it, the old app started on it once,
  // then the updated app on the SAME folder: its counts line of the old configs, and every config, tab and
  // left-running session still there.
  let seeded = null
  if (args.seed) {
    const seedDir = resolve(args.seed)
    if (!existsSync(seedDir)) return [`the seed folder ${args.seed} is not there`]
    const data = mkdtempSync(join(tmpdir(), 'aicc-update-seed-'))
    const copies = seedCopies(seedDir, data)
    for (const c of copies) { mkdirSync(dirname(c.to), { recursive: true }); writeFileSync(c.to, readFileSync(c.from)) }
    log(`seed: ${args.seed}, ${copies.length} files: ${copies.map((c) => basename(c.from)).join(', ')}`)
    problems.push(...(await startOld(before.folder, data, versionOfInstaller(from), log)))
    seeded = { data, before: inventoryOf(data), counts: null }
    log(`inventory before the update: ${JSON.stringify(sizesOf(seeded.before))}`)
  }
  // Every update keeps the two folder values an earlier installer saved (planted here: a silent install of the old build saves none).
  const folderPlants = plantFolderValues(log)
  const valuesBefore = readFolderValues().values
  const markers = plantSignInMarkers(valuesBefore.ResourcesDirectory, log)
  const mode = { scope, updater, before, former, linksBefore, valuesBefore, markers, openPids: null }
  let held = null
  try {
    if (open) {
      const data = seeded ? seeded.data : mkdtempSync(join(tmpdir(), 'aicc-update-open-'))
      problems.push(...(await startOld(before.folder, data, versionOfInstaller(from), log, true)))
      mode.openPids = processesUnder(before.folder).map(([pid]) => pid)
    }
    // A terminal the old install's helper holds while the old app runs, as a person has one.
    if (args.held) {
      try {
        held = await holdTerminal({ installDir: before.folder, env: cleanEnv(process.env), log })
      } catch (err) {
        problems.push(`held: the old install's helper did not hold a terminal: ${err.message}`)
      }
    }
    problems.push(...(await updateOnto(args.to, args.arch, read.lists[args.arch], planted, log, seeded, mode)))
    if (held) {
      try {
        problems.push(...(await readHeld({ held, installDir: readInstallRecord()?.folder ?? before.folder, env: cleanEnv(process.env), log })))
      } catch (err) {
        problems.push(`held: the terminal could not be read after the update: ${err.message}`)
      }
    }
    if (args['removed-desktop-link']) log(`the desktop link the person had removed: after the update ${linkWords(linksInto(scope, before.folder).filter((l) => l.place === 'Desktop'))}`)
    if (args.back) problems.push(...(await goBack(from, args.arch, log, seeded, mode)))
  } finally {
    if (held) endHeld({ held })
    unplantFolderValues(folderPlants.planted)
  }
  if (seeded) {
    log(MACHINES_PAGE_NOT_SHOWN)
    const after = inventoryOf(seeded.data)
    log(`inventory after the update: ${JSON.stringify(sizesOf(after))}`)
    problems.push(...inventoryProblems(seeded.before, after))
    problems.push(...countsLineProblems(seeded.counts))
    rmSync(seeded.data, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  }
  log(held
    ? 'kept session: the terminal the old install\'s helper held is read above with the new install\'s helper. That the new app shows it in a tab again is NOT SHOWN here; the Update keeps sessions job (ci.yml, the update_from dispatch input) reads that on a published build.'
    : 'kept session: NOT SHOWN here. This job holds no session across the update; the Update keeps sessions job (ci.yml, the update_from dispatch input) reads that on a published build.')
  return problems
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if ('problem' in args) {
    console.error(`[install-check] ${args.problem}\n${USAGE}`)
    return 2
  }
  const log = (l) => console.log(`[install-check] ${l}`)
  if (args.command === 'files') {
    const problems = files(args, log)
    for (const p of problems) console.log(`[install-check] FAIL: ${p}`)
    return problems.length > 0 ? 1 : 0
  }
  if (process.platform !== 'win32') {
    console.error('[install-check] runs on Windows only')
    return 2
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
  const problems = args.command === 'install' ? await install(args, root, log) : await update(args, log)
  for (const p of problems) console.log(`[install-check] FAIL: ${p}`)
  if (problems.length > 0) return 1
  console.log(`[install-check] PASS: ${args.command}${args.scope ? ` ${args.scope}` : ''} on win32-${args.arch} (${relative(root, args.installer ?? args.to)})`)
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = await main()
