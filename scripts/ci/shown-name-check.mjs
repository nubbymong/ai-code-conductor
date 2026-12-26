#!/usr/bin/env node
// What the packaged app shows as its name, on macOS and Linux (2.1.3-beta.45): the release's macOS and Linux jobs run it on their own
// package. Windows is checked by windows-install-check.mjs, on a real install.
//
//   node scripts/ci/shown-name-check.mjs mac --dmg <file.dmg>
//       Mounts the image: the volume carries the name people read, the .app keeps its file name, its Info.plist names the program,
//       macOS shows the name for that file in three system languages (the runner's language setting is changed and put back), and the
//       app, started once from a copy on a data folder of its own, says the name in its first log line.
//   node scripts/ci/shown-name-check.mjs linux --appimage <file.AppImage>
//       Unpacks the AppImage: the menu entry names the program, and the program, started once on a data folder of its own, says the
//       name in its first log line. It needs a display (xvfb-run).
//
// The two names are read from package.json: build.productName (what people read) and build.mac.executableName (the .app's file name,
// which the name does not move). Exit 0: everything is as expected. Exit 1: each thing that is not is printed. Exit 2: the arguments.
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isEntryPoint } from '../check-pe-imports.mjs'

const PACKAGE = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
/** The name people read, and the macOS app's file name (which stays). */
export const NAMES = Object.freeze({ shown: PACKAGE.build.productName, file: PACKAGE.build.mac.executableName, version: PACKAGE.version })

const USAGE = 'usage: node scripts/ci/shown-name-check.mjs mac --dmg <file.dmg> | linux --appimage <file.AppImage>'

/** The arguments of one command; `{ problem }` for any it does not take. */
export function parseArgs(argv) {
  const [command, flag, value, ...rest] = argv
  const want = { mac: '--dmg', linux: '--appimage' }[command]
  if (!want) return { problem: `the command is mac or linux, not ${JSON.stringify(command ?? null)}` }
  if (flag !== want || !value || rest.length > 0) return { problem: `${command} takes ${want} <file> and nothing else` }
  return { command, file: value }
}

/** The first log line the app writes (src/main/index.ts). */
export const bootLine = (shown, version, platform, arch) => `[boot] ${shown} ${version} running as ${platform}-${arch}`

/** The key=value lines of a desktop entry's [Desktop Entry] group. */
export function desktopEntry(text) {
  const out = {}
  let inside = false
  for (const line of String(text).split(/\r?\n/)) {
    if (line.startsWith('[')) inside = line.trim() === '[Desktop Entry]'
    else if (inside && line.includes('=')) out[line.slice(0, line.indexOf('='))] = line.slice(line.indexOf('=') + 1)
  }
  return out
}

/** What is wrong with the AppImage's menu entry: it names the program. */
export function desktopEntryProblems(text, shown) {
  const entry = desktopEntry(text)
  return entry.Name === shown ? [] : [`the menu entry names it ${JSON.stringify(entry.Name ?? null)}, not ${shown}`]
}

/**
 * What is wrong with the app's Info.plist, as an object: the name macOS keeps for the bundle is the program's (the menu bar and the
 * helpers' names follow it); the bundle's file name is the one that does not move.
 */
export function plistProblems(info, { shown, file }) {
  const problems = []
  if (info?.CFBundleName !== shown) problems.push(`CFBundleName is ${JSON.stringify(info?.CFBundleName ?? null)}, not ${shown}`)
  if (info?.CFBundleExecutable !== file) problems.push(`CFBundleExecutable is ${JSON.stringify(info?.CFBundleExecutable ?? null)}, not ${file}`)
  // With the file's own name here and the flag set, macOS shows the name of the language folders (scripts/mac-shown-name.cjs).
  if (info?.CFBundleDisplayName !== file) problems.push(`CFBundleDisplayName is ${JSON.stringify(info?.CFBundleDisplayName ?? null)}, not ${file}`)
  if (info?.LSHasLocalizedDisplayName !== true) problems.push('LSHasLocalizedDisplayName is not true')
  return problems
}

/** The system languages the shown name is asked for in. */
export const LANGUAGES = Object.freeze(['en', 'fr', 'ja'])

/** What is wrong with the names macOS showed, `[language, name]` each; an ".app" it adds is not part of the name. */
export function displayNameProblems(seen, shown) {
  return seen.filter(([, name]) => String(name).replace(/\.app$/, '') !== shown).map(([language, name]) => `a Mac set to ${language} shows ${JSON.stringify(name)}, not ${shown}`)
}

/** The name macOS shows for the file `app` with each of LANGUAGES as the user's first language, which is put back afterwards. */
function displayNames(app) {
  const defaults = (args) => execFileSync('defaults', args, { encoding: 'utf8', timeout: 60_000 })
  let before = null
  try { before = defaults(['read', '-g', 'AppleLanguages']).match(/[A-Za-z0-9_-]+/g) } catch { before = null }
  const script = `ObjC.import('Foundation'); ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(${JSON.stringify(app)}))`
  try {
    return LANGUAGES.map((language) => {
      defaults(['write', '-g', 'AppleLanguages', '-array', language])
      return [language, execFileSync('osascript', ['-l', 'JavaScript', '-e', script], { encoding: 'utf8', timeout: 60_000 }).trim()]
    })
  } finally {
    if (before?.length) defaults(['write', '-g', 'AppleLanguages', '-array', ...before])
    else try { defaults(['delete', '-g', 'AppleLanguages']) } catch { /* it was not set */ }
  }
}

/** What is wrong with the mounted image's volume name: the name, then the version. */
export function volumeProblems(volume, shown) {
  return typeof volume === 'string' && volume.startsWith(shown) ? [] : [`the image's volume is called ${JSON.stringify(volume ?? null)}, not ${shown}`]
}

/** Start `program` once on a data folder of its own and wait for `want` in its app.log; the problems, none when it said it. */
async function startsAndSays(program, args, want, log) {
  const data = mkdtempSync(join(tmpdir(), 'aicc-name-data-'))
  const appLog = join(data, 'debug', 'app.log')
  const child = spawn(program, args, { stdio: 'ignore', detached: true, env: { ...process.env, CCC_E2E_DATA_DIR: data } })
  let exited = null
  child.on('exit', (code, signal) => { exited = signal ?? code })
  child.on('error', (err) => { exited = err.message })
  const started = Date.now()
  let said = null
  while (Date.now() - started < 180_000 && exited === null && said === null) {
    await new Promise((r) => setTimeout(r, 2000))
    if (existsSync(appLog)) said = readFileSync(appLog, 'utf8').split(/\r?\n/).find((l) => l.includes(want)) ?? null
  }
  log(said ? `app.log says: ${said.trim()}` : `no line "${want}" in ${appLog}${exited === null ? '' : ` (the app ended: ${exited})`}`)
  if (!said && existsSync(appLog)) for (const l of readFileSync(appLog, 'utf8').trim().split(/\r?\n/).slice(-15)) log(`app.log | ${l}`)
  // The whole group, this run's own: Electron starts helpers of its own.
  try { process.kill(-child.pid, 'SIGKILL') } catch { /* it has ended */ }
  return said ? [] : [`the app did not write "${want}" to app.log`]
}

async function mac(dmg, log) {
  const mount = mkdtempSync(join(tmpdir(), 'aicc-name-mount-'))
  execFileSync('hdiutil', ['attach', resolve(dmg), '-nobrowse', '-readonly', '-mountpoint', mount], { stdio: 'inherit', timeout: 5 * 60_000 })
  const problems = []
  const work = mkdtempSync(join(tmpdir(), 'aicc-name-app-'))
  try {
    const volume = /^\s*Volume Name:\s*(.+?)\s*$/m.exec(execFileSync('diskutil', ['info', mount], { encoding: 'utf8', timeout: 60_000 }))?.[1]
    log(`the image's volume is ${JSON.stringify(volume ?? null)}`)
    problems.push(...volumeProblems(volume, NAMES.shown))
    const bundle = `${NAMES.file}.app`
    log(`the image holds ${readdirSync(mount).join(', ')}`)
    if (!existsSync(join(mount, bundle))) return [...problems, `the image holds no ${bundle}: the app's file name does not change`]
    // A copy to start: a read-only image is not where an app runs.
    const app = join(work, bundle)
    execFileSync('ditto', [join(mount, bundle), app], { timeout: 5 * 60_000 })
    const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', join(app, 'Contents', 'Info.plist')], { encoding: 'utf8', timeout: 60_000 }))
    log(`Info.plist: CFBundleName ${JSON.stringify(info.CFBundleName)}, CFBundleExecutable ${JSON.stringify(info.CFBundleExecutable)}`)
    problems.push(...plistProblems(info, NAMES))
    const seen = displayNames(app)
    log(`macOS shows it as ${seen.map(([language, name]) => `${JSON.stringify(name)} (${language})`).join(', ')}`)
    problems.push(...displayNameProblems(seen, NAMES.shown))
    const program = join(app, 'Contents', 'MacOS', NAMES.file)
    problems.push(...(await startsAndSays(program, [], bootLine(NAMES.shown, NAMES.version, 'darwin', process.arch), log)))
  } finally {
    try { execFileSync('hdiutil', ['detach', mount, '-force'], { stdio: 'ignore', timeout: 5 * 60_000 }) } catch { /* the runner is thrown away */ }
    rmSync(work, { recursive: true, force: true, maxRetries: 3 })
  }
  return problems
}

async function linux(appImage, log) {
  const work = mkdtempSync(join(tmpdir(), 'aicc-name-appimage-'))
  const image = join(work, 'app.AppImage')
  copyFileSync(resolve(appImage), image)
  chmodSync(image, 0o755)
  execFileSync(image, ['--appimage-extract'], { cwd: work, stdio: 'ignore', timeout: 10 * 60_000 })
  const root = join(work, 'squashfs-root')
  const entries = readdirSync(root).filter((f) => f.endsWith('.desktop'))
  if (entries.length !== 1) return [`the AppImage holds ${entries.length} menu entries at its root, not one`]
  const text = readFileSync(join(root, entries[0]), 'utf8')
  const entry = desktopEntry(text)
  log(`menu entry ${entries[0]}: Name ${JSON.stringify(entry.Name)}, StartupWMClass ${JSON.stringify(entry.StartupWMClass)}`)
  const problems = desktopEntryProblems(text, NAMES.shown)
  // The program keeps the npm name (build.linux has no executableName).
  const program = join(root, PACKAGE.name)
  problems.push(...(await startsAndSays(program, ['--no-sandbox'], bootLine(NAMES.shown, NAMES.version, 'linux', process.arch), log)))
  rmSync(work, { recursive: true, force: true, maxRetries: 3 })
  return problems
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if ('problem' in args) {
    console.error(`[shown-name] ${args.problem}\n${USAGE}`)
    return 2
  }
  const log = (l) => console.log(`[shown-name] ${l}`)
  const problems = args.command === 'mac' ? await mac(args.file, log) : await linux(args.file, log)
  for (const p of problems) console.log(`[shown-name] FAIL: ${p}`)
  if (problems.length > 0) return 1
  console.log(`[shown-name] PASS: ${args.command} shows ${NAMES.shown}`)
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = await main()
