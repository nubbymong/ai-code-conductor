// 2.1.3-beta.17 (A1, remote step 1): write the session helper's manifest
// BEFORE the Windows package is made. The Windows installer carries the
// static Linux helpers the app uploads to a Linux machine, and this manifest
// beside them; the app checks the file it uploaded against the manifest's hash.
// From 2.1.3-beta.19 (section 1.3) there are two, one per machine architecture:
//
//   helper/target/helper-linux-musl/aicc-helper         (the Helper job's helper-linux-musl artifact, x86-64)
//   helper/target/helper-linux-musl-arm64/aicc-helper   (the arm64 job's helper-linux-musl-arm64 artifact)
//     -> helper/target/helper-manifest/manifest.json
//
// package.json's build.win.extraResources copies them to
// resources/helper/linux-x64/aicc-helper, resources/helper/linux-arm64/aicc-helper
// and resources/helper/manifest.json. The manifest lists the Linux helpers
// only: electron-builder signs aicc-helper.exe in the packaged folder, which
// changes its bytes after any hash written here (scripts/verify-bundled-helper.mjs
// has the shape, and checks the packaged copies). It refuses a Linux helper
// that is not a static ELF program for its own machine (x86-64 or AArch64),
// before anything is packaged.
//
// From 2.1.3-beta.29 (plan section 5.1) it lists the four host helpers
// (verify-bundled-helper.mjs HOST_HELPERS), each checked for its own row's
// kind of file before it is listed:
//
//   helper/target/helper-darwin-arm64/aicc-helper      (the macOS job's helper-darwin-arm64 artifact)
//   helper/target/helper-darwin-x64/aicc-helper        (the macOS job's helper-darwin-x64 artifact)
//
// beside the two above, copied to resources/helper/<row id>/aicc-helper. The
// 32-bit ARM Linux row is on HOLD (plan step L5.11), so its helper is not
// listed.
//
// From 2.1.3-beta.30 (plan step L3.1) it also lists the two Windows rows,
// x64 and arm64, three files each, every one checked for the row's machine
// type before anything is listed (the app's own PE check, pe64Problems):
//
//   helper/target/helper-windows-<arch>/aicc-helper.exe          (signed by build-windows)
//   helper/target/helper-windows-<arch>/conpty/conpty.dll        (as node-pty ships it)
//   helper/target/helper-windows-<arch>/conpty/OpenConsole.exe   (as node-pty ships it)
//
// A Windows row's helper also passes the import check for its machine type
// (scripts/check-pe-imports.mjs). A row is listed whole or not at all: it
// refuses a row that has some of its files and not the others, even with
// --only-present, since a host is given all three or none.
//
// A package needs every row, so by default all must be there, and the
// manifest names the package it is written for (`--package`, 2.1.3-beta.30:
// win, mac or linux): every package carries the host files, and the mac
// package's two Mac rows are signed with the Developer ID by build-macos
// while the others carry them as their job signed them (plan choice C5), so
// each package's manifest is its own and scripts/verify-bundled-helper.mjs
// refuses another package's. A dev run of the app, each leg of the remote
// helper device check (remote-helper-e2e builds its own row's helper only)
// and each build job (on its own files) list what they have: with
// --only-present the manifest lists each row that is there, names no
// package, and at least one row must be there. The two do not go together.
//
//   node scripts/write-helper-manifest.mjs --package win|mac|linux
//   node scripts/write-helper-manifest.mjs --only-present
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isEntryPoint } from './check-pe-imports.mjs'
import { cargoVersion, HOST_FILES, HOST_HELPERS, hostFileCheckProblems, MANIFEST_SOURCE, makeManifest, manifestText, PACKAGE_IDS, sha256Hex } from './verify-bundled-helper.mjs'

/**
 * The manifest's text for the host files' bytes (`files`, by each one's
 * source path in HOST_FILES; null or empty: not there) and
 * helper/Cargo.toml's text, or the problems that stop it. Every row must be
 * there unless `onlyPresent`, and then at least one; a row there must have
 * all its files (a Windows row's helper and its two console files), and each
 * must pass its check (hostFileCheckProblems: the row's kind of file, of its
 * machine type; a Windows helper's imports). A package's manifest names its
 * package (`package`, one of PACKAGE_IDS); a manifest of what is there
 * (`onlyPresent`) names none, and the two are refused together. Pure, so the
 * unit test drives it.
 */
export function hostHelperManifest(files, cargoToml, { onlyPresent = false, package: pkg } = {}) {
  if (pkg !== undefined && !PACKAGE_IDS.includes(pkg)) return { problems: [`--package takes ${PACKAGE_IDS.join(', ')}, not ${JSON.stringify(pkg)}`] }
  if (pkg !== undefined && onlyPresent) return { problems: ["a package's manifest lists every row, so --package and --only-present do not go together"] }
  const version = cargoVersion(cargoToml)
  if (!version) return { problems: ['helper/Cargo.toml names no package version'] }
  const problems = []
  const sha256 = {}
  for (const row of HOST_HELPERS) {
    const own = HOST_FILES.filter((f) => f.row === row)
    const there = own.filter((f) => files?.[f.source] && files[f.source].length > 0)
    if (there.length === 0) {
      if (!onlyPresent) problems.push(...own.map((f) => `${f.source} is missing or empty`))
      continue
    }
    for (const f of own) if (!there.includes(f)) problems.push(`${f.source} is missing or empty${onlyPresent ? `: the ${row.id} row is listed whole or not at all` : ''}`)
    for (const f of there) {
      const wrong = hostFileCheckProblems(files[f.source], f)
      if (wrong.length > 0) problems.push(...wrong.map((p) => `${f.source} ${p}`))
      else sha256[f.path] = sha256Hex(files[f.source])
    }
  }
  if (problems.length > 0) return { problems }
  if (Object.keys(sha256).length === 0) return { problems: [`no host helper is there: ${HOST_HELPERS.map((h) => h.source).join(', ')}`] }
  return { problems: [], text: manifestText(makeManifest({ version, sha256, package: pkg })) }
}

const USAGE = 'usage: node scripts/write-helper-manifest.mjs --package win|mac|linux, or --only-present'

/**
 * The options the command takes: `--package <name>` (or `--package=<name>`)
 * for a package's manifest, or `--only-present` for a dev run's or a build
 * job's; exactly one of the two. Anything else is refused.
 * @param {string[]} flags the arguments after the script
 * @returns {{ onlyPresent: boolean, package?: string } | { problem: string }}
 */
export function parseArgs(flags) {
  let pkg
  let onlyPresent = false
  for (let i = 0; i < flags.length; i++) {
    const f = flags[i]
    if (f === '--only-present') {
      if (onlyPresent) return { problem: '--only-present is given more than once' }
      onlyPresent = true
    } else if (f === '--package' || f.startsWith('--package=')) {
      const value = f === '--package' ? flags[++i] : f.slice('--package='.length)
      if (pkg !== undefined) return { problem: '--package is given more than once' }
      if (!PACKAGE_IDS.includes(value)) return { problem: `--package takes ${PACKAGE_IDS.join(', ')}, not ${value === undefined ? 'nothing' : JSON.stringify(value)}` }
      pkg = value
    } else {
      return { problem: `it takes no argument ${JSON.stringify(f)}` }
    }
  }
  if (pkg !== undefined && onlyPresent) return { problem: "a package's manifest lists every row, so --package and --only-present do not go together" }
  if (pkg === undefined && !onlyPresent) return { problem: "a package's manifest names its package: give --package (or --only-present for a dev run)" }
  return pkg === undefined ? { onlyPresent } : { onlyPresent, package: pkg }
}

function main(argv = process.argv) {
  const args = parseArgs(argv.slice(2))
  if ('problem' in args) {
    console.error(`[write-helper-manifest] FAIL: ${args.problem}. ${USAGE}`)
    return 2
  }
  const { onlyPresent, package: pkg } = args
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const files = {}
  for (const f of HOST_FILES) {
    try {
      files[f.source] = readFileSync(join(root, f.source))
    } catch {
      files[f.source] = null
    }
  }
  const { problems, text } = hostHelperManifest(files, readFileSync(join(root, 'helper', 'Cargo.toml'), 'utf8'), { onlyPresent, package: pkg })
  if (problems.length > 0) {
    for (const p of problems) console.error(`[write-helper-manifest] ${p}`)
    console.error(`[write-helper-manifest] FAIL: every package carries every host row's files. Put the helper-linux-musl artifact of a Helper run on this commit (ci.yml, or release.yml's Linux helper job) at ${HOST_HELPERS[0].source}, the helper-linux-musl-arm64 artifact of the arm64 job's run at ${HOST_HELPERS[1].source}, the helper-darwin-arm64 and helper-darwin-x64 artifacts of the macOS job's run at ${HOST_HELPERS[2].source} and ${HOST_HELPERS[3].source}, and each Windows row's signed helper and node-pty's two console files for its architecture at ${HOST_HELPERS.slice(4).flatMap((h) => HOST_FILES.filter((f) => f.row === h).map((f) => f.source)).join(', ')} (release.yml's build-windows puts them there), then run this again (a dev run or a build job that has only some rows: --only-present).`)
    return 1
  }
  const out = join(root, MANIFEST_SOURCE)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, text)
  console.log(`[write-helper-manifest] ${MANIFEST_SOURCE}: ${text.trim().replace(/\s+/g, ' ')}`)
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = main()
