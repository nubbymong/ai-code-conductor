// Verifies native modules are unpacked from the asar after packaging.
//
// The logging worker (better-sqlite3) and the PTY layer (node-pty) load .node
// binaries at runtime via require(). If electron-builder's asar packing does NOT
// unpack them (the auto-detection has historically missed transitive .node's),
// the packaged app fails ONLY at runtime with ERR_DLOPEN_FAILED / module-not-found
// — invisible to the build. This asserts the binaries are present under
// app.asar.unpacked so a broken package is caught in CI, not by a user.
//
// Run AFTER a package build (e.g. `npm run package` or `npm run package:win`,
// which emit dist/win-unpacked/...). Cross-platform: searches dist/ for the
// app.asar.unpacked tree so it also works for the macOS layout.
//
// On Windows it also asserts node-pty's bundled ConPTY files, conpty.dll and
// OpenConsole.exe, beside the conpty.node node-pty loads
// (verify-bundled-conpty.mjs): without them a PTY that asks for the bundled
// ConPTY falls back to the system one.
//
// From 2.1.3-beta.30 (plan step L10.3, choice C13) every check
// is by the PACKAGE's architecture, not the build machine's: the one Windows
// installer carries an x64 app (dist/win-unpacked) and an arm64 app
// (dist/win-arm64-unpacked), both packaged on an x64 machine. The package's
// platform and architecture come from its folder's name, as electron-builder
// names it (packageOfAppDir). For each package:
//
//   - each native module the app loads is found where ITS OWN loader looks
//     for it on that platform and architecture, in the loader's order, and
//     the file it would load is reported (requiredModules);
//   - on Windows, every Windows program, library and native module in the
//     app (.exe, .dll, .node) is of the machine type it must be
//     (packageMachineProblems): the architecture the deepest folder or file
//     name of its path names (node-pty's prebuilds/win32-arm64/...,
//     node-screenshots-win32-x64-msvc/..., third_party/.../win10-arm64/...),
//     and otherwise the package's own; electron-builder's elevate.exe is
//     x86 in every Windows package. So the file a loader picks in the arm64
//     app is arm64, an x64 module where the arm64 app would load it fails,
//     and another architecture's copy kept beside it (named for its
//     architecture, never loaded) is allowed. resources/helper/ is left to
//     verify-bundled-helper.mjs, which checks each of its files by its row.
//
// From 2.1.3-beta.45 it also holds each package's app.asar to the Feature
// Guide's pictures the build was given (scripts/guide-walks/fetch.cjs laid them
// out): each is in it, byte for byte, and no other. A release's build
// (GUIDE_PICTURES_REQUIRED=true, release.yml) is also held to recorded.json:
// every pack it names was laid out, and it names some.
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join, relative, resolve, sep } from 'node:path'
import { bundledConptyProblems } from './verify-bundled-conpty.mjs'
import { isEntryPoint, machineName } from './check-pe-imports.mjs'

/** COFF machine types by the architecture names electron-builder and Node use. */
export const MACHINE_OF_ARCH = Object.freeze({ x64: 0x8664, arm64: 0xaa64, ia32: 0x14c })
/** Path name parts that name an architecture (split on `-`, `_` and `.`), and the architecture each names. */
const ARCH_TOKENS = Object.freeze({ x64: 'x64', amd64: 'x64', arm64: 'arm64', aarch64: 'arm64', ia32: 'ia32' })
/** The extensions of the Windows files whose machine type is checked. */
const PE_FILE = /\.(?:exe|dll|node)$/i
/** electron-builder's elevation helper: one x86 program, in every Windows package. */
export const ELEVATE = 'resources/elevate.exe'
/** The folder verify-bundled-helper.mjs checks file by file. */
export const HELPER_DIR = 'resources/helper/'

/**
 * The platform and architecture of the package electron-builder writes to
 * dist/<name>: `win-unpacked` (x64, its default), `win-arm64-unpacked`,
 * `mac`, `mac-arm64`, `linux-unpacked`, `linux-arm64-unpacked` and so on.
 * Null for a folder it does not name that way.
 */
export function packageOfAppDir(name) {
  const m = /^(win|mac|mas|linux)(?:-(x64|ia32|arm64|armv7l|universal))?(?:-unpacked)?$/.exec(name)
  if (!m) return null
  const platform = { win: 'win32', mac: 'darwin', mas: 'darwin', linux: 'linux' }[m[1]]
  return { platform, arch: m[2] ?? 'x64' }
}

/**
 * The native files the app loads, per module, each as the list of places
 * its own loader tries, in its order (paths under node_modules):
 * better-sqlite3 (lib/binding.js: a compiled binary in build/Debug, then
 * build/Release, then its prebuild for the platform and architecture), node-pty
 * (lib/utils.js loadNativeModule: build/Release, build/Debug, then
 * prebuilds/<platform>-<arch>, each beside lib/ and then inside it) and, on
 * Windows, node-screenshots (index.js: its own folder's file, then the
 * package for the platform and architecture).
 */
export function requiredModules(platform, arch) {
  const nodePty = (name) => ['build/Release', 'build/Debug', `prebuilds/${platform}-${arch}`].flatMap((d) => [`node-pty/${d}/${name}.node`, `node-pty/lib/${d}/${name}.node`])
  const out = [
    { label: 'better-sqlite3', candidates: ['better-sqlite3/build/Debug/better_sqlite3.node', 'better-sqlite3/build/Release/better_sqlite3.node', `better-sqlite3/prebuilds/${platform}-${arch}.node`] },
  ]
  if (platform === 'win32') {
    out.push({ label: 'node-pty (conpty)', candidates: nodePty('conpty') })
    out.push({ label: 'node-pty (conpty_console_list)', candidates: nodePty('conpty_console_list') })
    const file = `node-screenshots.win32-${arch}-msvc.node`
    out.push({ label: 'node-screenshots', candidates: [`node-screenshots/${file}`, `node-screenshots-win32-${arch}-msvc/${file}`] })
  } else {
    out.push({ label: 'node-pty', candidates: nodePty('pty') })
  }
  return out
}

/** The architecture a path names: that of the deepest folder or file name with an architecture part, or null. */
export function archNamedBy(relPath) {
  const parts = relPath.split(/[\\/]/)
  for (let i = parts.length - 1; i >= 0; i--) {
    const tokens = parts[i].toLowerCase().split(/[-_.]/)
    for (let t = tokens.length - 1; t >= 0; t--) {
      // x86_64 is one name that `_` splits in two.
      if (tokens[t] === '64' && tokens[t - 1] === 'x86') return 'x64'
      if (Object.hasOwn(ARCH_TOKENS, tokens[t])) return ARCH_TOKENS[tokens[t]]
    }
  }
  return null
}

/**
 * The machine type of a Windows file (its COFF header's), or why it has
 * none: `{ machine }` or `{ problem }`. `read(offset, length)` returns at most
 * that many of the file's bytes from that offset.
 */
export function peMachineOf(read) {
  const dos = Buffer.from(read(0, 64))
  if (dos.length < 64 || dos[0] !== 0x4d || dos[1] !== 0x5a) return { problem: 'is not a Windows file (no MZ header)' }
  const at = dos.readUInt32LE(0x3c)
  const head = Buffer.from(read(at, 6))
  if (head.length < 6 || head.readUInt32LE(0) !== 0x00004550) return { problem: `has no PE signature at offset ${at}` }
  return { machine: head.readUInt16LE(4) }
}

function readerFor(file) {
  return (offset, length) => {
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(length)
      const n = readSync(fd, buf, 0, length, offset)
      return buf.subarray(0, n)
    } finally {
      closeSync(fd)
    }
  }
}

/** Every file under `dir`, by its path from `dir` with forward slashes. */
export function filesUnder(dir) {
  const out = []
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.isFile()) out.push(relative(dir, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

/**
 * What is wrong with the machine types of a Windows package of `arch`
 * (`appDir`, e.g. dist/win-arm64-unpacked), and what it holds: `problems`
 * (empty when every file is right) and `inventory` (each checked file, its
 * machine type and the rule it met). A .node that is not a Windows file is
 * another platform's prebuild and is never loaded on Windows: it is listed,
 * not checked. A .exe or .dll that is not a Windows file is a problem.
 * `x86Files` are the paths that are x86 whatever the package: ELEVATE in a
 * package; an installed app adds its NSIS uninstaller
 * (scripts/ci/windows-install-check.mjs).
 */
export function packageMachineProblems(appDir, arch, { files, reader = (rel) => readerFor(join(appDir, rel)), x86Files = [ELEVATE] } = {}) {
  const problems = []
  const inventory = []
  const own = MACHINE_OF_ARCH[arch]
  if (own === undefined) return { problems: [`no machine type is known for the package architecture ${JSON.stringify(arch)}`], inventory }
  for (const rel of files ?? filesUnder(appDir)) {
    if (!PE_FILE.test(rel) || rel.startsWith(HELPER_DIR)) continue
    const got = peMachineOf(reader(rel))
    if ('problem' in got) {
      if (/\.node$/i.test(rel)) inventory.push({ file: rel, machine: null, rule: 'not a Windows file: another platform\'s prebuild, never loaded here' })
      else problems.push(`${rel} ${got.problem}`)
      continue
    }
    const named = archNamedBy(rel)
    const [want, rule] = x86Files.includes(rel)
      ? [MACHINE_OF_ARCH.ia32, rel === ELEVATE ? 'electron-builder\'s elevate.exe is x86 in every Windows package' : 'an NSIS program, x86 in every Windows install']
      : named ? [MACHINE_OF_ARCH[named], `its path names ${named}`] : [own, `the package is ${arch}`]
    inventory.push({ file: rel, machine: got.machine, rule })
    if (got.machine !== want) problems.push(`${rel} is ${machineName(got.machine)}, not ${machineName(want)} (${rule})`)
  }
  return { problems, inventory }
}

/** Find every `app.asar.unpacked/node_modules` dir under dist/ (win + mac layouts). */
export function findUnpackedNodeModules(root) {
  const found = []
  function walk(dir, depth) {
    if (depth > 8 || !existsSync(dir)) return
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const full = join(dir, e.name)
      if (e.name === 'app.asar.unpacked') {
        const nm = join(full, 'node_modules')
        if (existsSync(nm)) found.push(nm)
        continue // don't descend into the unpacked tree
      }
      walk(full, depth + 1)
    }
  }
  walk(root, 0)
  return found
}

// Read only when the pictures are asked about: windows-install-check.mjs imports
// this file in a job that installs no packages.
const require = createRequire(import.meta.url)
const recordedLib = () => require('./guide-walks/lib/recorded.cjs')

/** Where the page's public pictures lie in the built app. */
const builtPictures = () => `out/renderer/${basename(recordedLib().FOLDERS.pictures)}`

/** What the build was given of the guide's pictures: each laid-out text, by its pack's name, with the pictures it names. */
function laidPictures(root) {
  const folder = join(root, recordedLib().FOLDERS.texts)
  const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.json')) : []
  return new Map(files.map((f) => [f.replace(/\.json$/, '.pack'), JSON.parse(readFileSync(join(folder, f), 'utf8')).images]))
}

/** What is wrong with a release build's pictures before any package is read: what recorded.json accepts against what was laid out. */
function releasePictureProblems(root, laid) {
  const { RECORDED_FILE, parseRecorded } = recordedLib()
  let list
  try { list = parseRecorded(readFileSync(join(root, RECORDED_FILE), 'utf8')) } catch (e) { return [e.message] }
  if (!list.packs.length) return ['no pictures are accepted (recorded.json holds no pack): a release has none to carry']
  const accepted = new Set(list.packs.map((p) => p.name))
  return [
    ...[...accepted].filter((name) => !laid.has(name)).map((name) => `${name} is accepted and was not laid out for the build`),
    ...[...laid.keys()].filter((name) => !accepted.has(name)).map((name) => `${name} is laid out and is not in recorded.json`),
  ]
}

/** What is wrong with the pictures inside one app.asar: each the texts name is there with the bytes the build was given, and no other. */
export function guidePictureProblems(asarFile, root, laid) {
  if (!existsSync(asarFile)) return [`${asarFile} is not there`]
  const asar = require('@electron/asar')
  const built = builtPictures()
  const inside = new Set(asar.listPackage(asarFile).map((p) => p.replace(/\\/g, '/').replace(/^\//, '')).filter((p) => p.startsWith(`${built}/`)).map((p) => p.slice(built.length + 1)))
  const wanted = new Map([...laid.values()].flat().map((image) => [image.name, image.bytes]))
  const problems = []
  for (const [name, bytes] of wanted) {
    if (!inside.has(name)) { problems.push(`${name} is missing`); continue }
    const packed = asar.extractFile(asarFile, join(...built.split('/'), name))
    if (packed.length !== bytes || !packed.equals(readFileSync(join(root, recordedLib().FOLDERS.pictures, name)))) problems.push(`${name} holds other bytes than the build was given`)
  }
  for (const name of inside) if (!wanted.has(name)) problems.push(`${name} is a picture no text names`)
  return problems
}

const isFileOnDisk = (p) => {
  try { return statSync(p).isFile() } catch { return false }
}

/**
 * Check every package under `distDir`. Returns true when all pass; `log`
 * takes each line. A package whose folder name does not say its platform
 * and architecture is checked as this machine's (`fallback`), and says so.
 */
export function verifyDist(distDir, { log = console.log, fallback = { platform: process.platform, arch: process.arch }, pictures } = {}) {
  const nmDirs = findUnpackedNodeModules(distDir)
  if (nmDirs.length === 0) {
    log('[verify-native-unpack] No app.asar.unpacked/node_modules found under dist/. Is asar enabled and a package built?')
    return false
  }
  let ok = true
  const laid = pictures ? laidPictures(pictures.root) : null
  if (pictures?.required) {
    for (const problem of releasePictureProblems(pictures.root, laid)) {
      ok = false
      log(`[verify-native-unpack] the guide: ${problem}`)
    }
  } else if (laid && !laid.size) {
    log('[verify-native-unpack] the guide: no pictures in this build (none were laid out)')
  }
  for (const nm of nmDirs) {
    const appName = relative(distDir, nm).split(sep)[0]
    let pkg = packageOfAppDir(appName)
    if (!pkg) {
      pkg = fallback
      log(`[verify-native-unpack] ${appName}: its name does not say its architecture; checked as this machine's (${pkg.platform}-${pkg.arch})`)
    }
    log(`[verify-native-unpack] package ${appName}: ${pkg.platform}-${pkg.arch}`)
    for (const { label, candidates } of requiredModules(pkg.platform, pkg.arch)) {
      const picked = candidates.find((rel) => isFileOnDisk(join(nm, rel)))
      if (picked) {
        log(`[verify-native-unpack] ${label}: OK  (${join(nm, picked)})`)
      } else {
        ok = false
        log(`[verify-native-unpack] ${label}: MISSING  (looked at: ${candidates.map((rel) => join(nm, rel)).join(' | ')})`)
      }
    }
    // PR-level ADR-009 round 1 (D5): on Windows, node-pty's bundled ConPTY files
    // (conpty.dll, OpenConsole.exe) beside the conpty.node it loads.
    for (const problem of bundledConptyProblems(nm, pkg.platform, pkg.arch)) {
      ok = false
      log(`[verify-native-unpack] node-pty bundled ConPTY: MISSING  (${problem})`)
    }
    // The pictures, in the app.asar beside this unpacked tree.
    if (laid && (laid.size || pictures.required)) {
      const problems = guidePictureProblems(join(nm, '..', '..', 'app.asar'), pictures.root, laid)
      for (const problem of problems) log(`[verify-native-unpack] ${appName}: the guide: ${problem}`)
      if (problems.length) ok = false
      else log(`[verify-native-unpack] ${appName}: the guide: ${new Set([...laid.values()].flat().map((i) => i.name)).size} pictures of ${laid.size} pack(s), each as the build was given them`)
    }
    if (pkg.platform === 'win32') {
      const { problems, inventory } = packageMachineProblems(join(distDir, appName), pkg.arch)
      const counts = {}
      for (const i of inventory) {
        const name = i.machine === null ? 'not Windows' : machineName(i.machine)
        counts[name] = (counts[name] ?? 0) + 1
      }
      log(`[verify-native-unpack] ${appName}: ${inventory.length} Windows files checked by machine type (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')}); ${HELPER_DIR} is verify:helper's`)
      for (const i of inventory) log(`[verify-native-unpack]   ${i.machine === null ? '-' : machineName(i.machine)}  ${i.file}  (${i.rule})`)
      for (const p of problems) {
        ok = false
        log(`[verify-native-unpack] ${appName}: WRONG MACHINE  ${p}`)
      }
    }
  }
  return ok
}

function main() {
  const distDir = resolve(process.cwd(), 'dist')
  if (!existsSync(distDir)) {
    console.error('[verify-native-unpack] dist/ not found — run `npm run package` first.')
    return 1
  }
  if (!verifyDist(distDir, { pictures: { root: process.cwd(), required: process.env.GUIDE_PICTURES_REQUIRED === 'true' } })) {
    console.error('[verify-native-unpack] FAIL — a required native binary is not unpacked, or is not of its package\'s machine type, or the guide\'s pictures are not in an app. Check "asarUnpack" in package.json build config, which architecture each file is, and the lines of the guide above.')
    return 1
  }
  console.log('[verify-native-unpack] PASS — native binaries unpacked, each of its package\'s machine type.')
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = main()
