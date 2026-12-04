// 2.1.3-beta.6 (plan section B): the installer ships the session helper as
// resources/helper/aicc-helper (aicc-helper.exe on Windows), built from
// helper/ by the release workflow before packaging, and nothing else of
// helper/. This fails the package when the helper is missing, is not a
// program for this OS, says another version than helper/Cargo.toml, or has
// other files beside it. On Windows it also fails when the packaged helper
// does not carry its own C runtime, is not x64, names no imported DLL
// (2.1.3-beta.8 section C4), or imports a window-manager DLL at load time
// rather than delay-loading it (2.1.3-beta.14 C6): the rules of
// scripts/check-pe-imports.mjs. This is the packaged, signed copy that ships,
// whatever built it.
//
// From 2.1.3-beta.17 (A1, remote step 1) the Windows package also carries the
// static Linux helper the app uploads to a Linux machine, and a manifest beside
// the Windows helper, resources/helper/manifest.json. From 2.1.3-beta.19
// (section 1.3) it carries two, one per machine architecture (LINUX_HELPERS):
// resources/helper/linux-x64/aicc-helper (x86-64) and
// resources/helper/linux-arm64/aicc-helper (arm64, which Linux reports as
// aarch64). From 2.1.3-beta.29 (plan section 5.1) it carries five host
// helpers, one per row of the host table (HOST_HELPERS), each in the folder
// named by its row's id: linux-x64, linux-arm64, linux-armv7 (32-bit ARM,
// ARMv7 hard-float), darwin-arm64 (Apple silicon) and darwin-x64 (Intel Macs).
// The manifest lists all five, in that order:
//
//   {"v":1,"files":[{"path":"linux-x64/aicc-helper","version":"<helper/Cargo.toml>","sha256":"<64 lower-case hex>"},
//                   {"path":"linux-arm64/aicc-helper", ...}, {"path":"linux-armv7/aicc-helper", ...},
//                   {"path":"darwin-arm64/aicc-helper", ...}, {"path":"darwin-x64/aicc-helper", ...}]}
//
// `path` is relative to resources/helper/. scripts/write-helper-manifest.mjs
// writes it BEFORE packaging, so it lists the host helpers only: it never
// lists aicc-helper.exe, which electron-builder signs in the packaged folder
// (release.yml's build-windows), changing its bytes after any hash written
// earlier. On Windows this then fails the package when any host helper is
// missing or not alone in its folder, or is not its row's kind of file: a
// static ELF64 program for its own machine (x86-64 or AArch64), a static
// 32-bit ARM ELF program built for EABI version 5 and hard-float, or a thin,
// signed 64-bit Mach-O program for its own CPU (the static rule for each ELF
// file is the Helper job's: no program interpreter, no shared library); or
// when the manifest is missing, is not exactly that shape, names the Windows
// helper, says another version, or holds another hash than a packaged file's.
// The host helpers cannot run here, so their version is the manifest's,
// checked against helper/Cargo.toml.
//
// Run after `npm run verify:package` in every release packaging job, and at
// the end of every package script (`npm run verify:helper`). The checks
// themselves (bundledHelperProblems, elfStaticProblems, elf32ArmStaticProblems,
// machoProblems, manifestProblems) are pure apart from what they are handed,
// so the unit test drives them.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importProblems, isEntryPoint, readImports } from './check-pe-imports.mjs'

export const helperExeName = (platform = process.platform) => (platform === 'win32' ? 'aicc-helper.exe' : 'aicc-helper')

/** The x86-64 static Linux helper in the Windows package, relative to resources/helper/. */
export const LINUX_HELPER = 'linux-x64/aicc-helper'
/** The arm64 (AArch64) static Linux helper in the Windows package, relative to resources/helper/ (2.1.3-beta.19). */
export const LINUX_ARM64_HELPER = 'linux-arm64/aicc-helper'
/** The manifest in the Windows package, relative to resources/helper/. */
export const MANIFEST = 'manifest.json'
/** Where the release job puts the x86-64 static Linux helper before packaging (the Helper job's artifact, helper-linux-musl). */
export const LINUX_HELPER_SOURCE = 'helper/target/helper-linux-musl/aicc-helper'
/** Where the release job puts the arm64 static Linux helper before packaging (the arm64 job's artifact, helper-linux-musl-arm64). */
export const LINUX_ARM64_HELPER_SOURCE = 'helper/target/helper-linux-musl-arm64/aicc-helper'
/** Where scripts/write-helper-manifest.mjs writes the manifest before packaging. */
export const MANIFEST_SOURCE = 'helper/target/helper-manifest/manifest.json'
/** The 32-bit ARM (ARMv7, hard-float) static Linux helper in the Windows package, relative to resources/helper/ (2.1.3-beta.29). */
export const LINUX_ARMV7_HELPER = 'linux-armv7/aicc-helper'
/** The arm64 (Apple silicon) macOS helper in the Windows package, relative to resources/helper/ (2.1.3-beta.29). */
export const DARWIN_ARM64_HELPER = 'darwin-arm64/aicc-helper'
/** The x86-64 (Intel) macOS helper in the Windows package, relative to resources/helper/ (2.1.3-beta.29). */
export const DARWIN_X64_HELPER = 'darwin-x64/aicc-helper'
/** Where the release job puts the 32-bit ARM static Linux helper before packaging (the helper-linux-musl-armv7 artifact). */
export const LINUX_ARMV7_HELPER_SOURCE = 'helper/target/helper-linux-musl-armv7/aicc-helper'
/** Where the release job puts the arm64 macOS helper before packaging (the helper-darwin-arm64 artifact). */
export const DARWIN_ARM64_HELPER_SOURCE = 'helper/target/helper-darwin-arm64/aicc-helper'
/** Where the release job puts the x86-64 macOS helper before packaging (the helper-darwin-x64 artifact). */
export const DARWIN_X64_HELPER_SOURCE = 'helper/target/helper-darwin-x64/aicc-helper'

const EM_X86_64 = 62
const EM_AARCH64 = 183
const EM_ARM = 40
/** Each ELF machine a Linux helper is built for, by the name readelf gives it. */
const MACHINE_NAMES = { [EM_X86_64]: 'x86-64', [EM_AARCH64]: 'AArch64', [EM_ARM]: 'ARM' }
/** The Mach-O CPU types a macOS helper is built for (CPU_TYPE_ARM64, CPU_TYPE_X86_64). */
const MACHO_ARM64 = 0x0100000c
const MACHO_X86_64 = 0x01000007
const CPU_NAMES = { [MACHO_ARM64]: 'arm64', [MACHO_X86_64]: 'x86-64' }

/**
 * The static Linux helpers the Windows package carries, one per machine
 * architecture, in the manifest's order: each one's path under
 * resources/helper/, where the release job puts it before packaging, and the
 * ELF machine it must be built for. src/main/remote-helper/manifest.ts
 * (LINUX_HELPER_ROWS) holds the app's side of the same table.
 */
export const LINUX_HELPERS = Object.freeze([
  Object.freeze({ path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, machine: EM_X86_64 }),
  Object.freeze({ path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, machine: EM_AARCH64 }),
])

/**
 * The host helpers the Windows package carries from 2.1.3-beta.29 (plan
 * section 5.1), one per host row, in the manifest's order: each row's id (its
 * folder under resources/helper/), its system as `uname -s` names it, its path
 * under resources/helper/, where the release job puts it before packaging,
 * the file check it must pass, and how a problem names it.
 * src/main/remote-helper/manifest.ts (HOST_HELPER_ROWS) holds the app's side
 * of the same table. LINUX_HELPERS above is its first two rows in the old
 * shape, kept for the callers that still read it until they move to this one.
 */
export const HOST_HELPERS = Object.freeze([
  Object.freeze({ id: 'linux-x64', os: 'Linux', path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, check: Object.freeze({ kind: 'elf64', machine: EM_X86_64 }), what: 'static x86-64 Linux helper' }),
  Object.freeze({ id: 'linux-arm64', os: 'Linux', path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, check: Object.freeze({ kind: 'elf64', machine: EM_AARCH64 }), what: 'static AArch64 Linux helper' }),
  Object.freeze({ id: 'linux-armv7', os: 'Linux', path: LINUX_ARMV7_HELPER, source: LINUX_ARMV7_HELPER_SOURCE, check: Object.freeze({ kind: 'elf32-arm-hard-float', machine: EM_ARM }), what: 'static 32-bit ARM Linux helper' }),
  Object.freeze({ id: 'darwin-arm64', os: 'Darwin', path: DARWIN_ARM64_HELPER, source: DARWIN_ARM64_HELPER_SOURCE, check: Object.freeze({ kind: 'mach-o', cpu: MACHO_ARM64 }), what: 'arm64 macOS helper' }),
  Object.freeze({ id: 'darwin-x64', os: 'Darwin', path: DARWIN_X64_HELPER, source: DARWIN_X64_HELPER_SOURCE, check: Object.freeze({ kind: 'mach-o', cpu: MACHO_X86_64 }), what: 'x86-64 macOS helper' }),
])

/** What each OS's resources/helper/ holds, and nothing else: on Windows the
 *  helper, one folder per host row (its id), and the manifest. */
export function expectedEntries(platform) {
  return platform === 'win32' ? [helperExeName(platform), ...HOST_HELPERS.map((h) => h.path.split('/')[0]), MANIFEST] : [helperExeName(platform)]
}

/** The first bytes a program for each OS starts with. */
const MAGIC = {
  win32: [Buffer.from('MZ')],
  linux: [Buffer.from([0x7f, 0x45, 0x4c, 0x46])],
  // Mach-O 64-bit (either byte order) and a universal binary.
  darwin: [Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), Buffer.from([0xfe, 0xed, 0xfa, 0xcf]), Buffer.from([0xca, 0xfe, 0xba, 0xbe])],
}

/** helper/Cargo.toml's package version. */
export function cargoVersion(cargoToml) {
  const pkg = /\[package\]([\s\S]*?)(?:\n\[|$)/.exec(cargoToml)
  const m = pkg && /^version\s*=\s*"([^"]+)"/m.exec(pkg[1])
  return m ? m[1] : null
}

export const sha256Hex = (bytes) => createHash('sha256').update(bytes).digest('hex')

const PT_DYNAMIC = 2
const PT_INTERP = 3
const DT_NULL = 0n
const DT_NEEDED = 1n
// The same two tags in the 32-bit layout, where a dynamic entry's tag is 32 bits (a number, not a bigint).
const DT_NULL32 = 0
const DT_NEEDED32 = 1

/**
 * Why `bytes` is not a static ELF program for `machine` (x86-64 unless
 * another is named; AArch64 for the arm64 helper): an empty list when it is
 * one. The Helper job's rule (ci.yml, "Check the Linux helper is static", and
 * the arm64 job's "Check the arm64 Linux helper is static"), read from the
 * file itself: a 64-bit little-endian ELF file for that machine that names no
 * program interpreter (no INTERP header) and no shared library (no NEEDED
 * entry in its dynamic section).
 */
export function elfStaticProblems(bytes, machine = EM_X86_64) {
  const b = Buffer.from(bytes)
  if (b.length < 64 || !b.subarray(0, 4).equals(MAGIC.linux[0])) return ['is not an ELF file']
  if (b[4] !== 2) return ['is not a 64-bit ELF file']
  if (b[5] !== 1) return ['is not a little-endian ELF file']
  const built = b.readUInt16LE(18)
  if (built !== machine) return [`is built for ELF machine ${built}, not ${MACHINE_NAMES[machine] ?? 'that machine'} (${machine})`]
  const phoff = Number(b.readBigUInt64LE(32))
  const phentsize = b.readUInt16LE(54)
  const phnum = b.readUInt16LE(56)
  if (phnum === 0 || phentsize < 56 || phoff + phnum * phentsize > b.length) return ['has no program headers that can be read']
  const problems = []
  let needed = false
  for (let i = 0; i < phnum; i++) {
    const at = phoff + i * phentsize
    const type = b.readUInt32LE(at)
    if (type === PT_INTERP) problems.push('names a program interpreter (an INTERP header), so it is not static')
    if (type !== PT_DYNAMIC) continue
    const offset = Number(b.readBigUInt64LE(at + 8))
    const size = Number(b.readBigUInt64LE(at + 32))
    if (offset + size > b.length) {
      problems.push('has a dynamic section that cannot be read')
      continue
    }
    for (let e = offset; e + 16 <= offset + size; e += 16) {
      const tag = b.readBigInt64LE(e)
      if (tag === DT_NULL) break
      if (tag === DT_NEEDED) needed = true
    }
  }
  if (needed) problems.push('names a shared library (a NEEDED entry), so it is not static')
  return problems
}

const hex8 = (n) => `0x${(n >>> 0).toString(16).padStart(8, '0')}`

/**
 * Why `bytes` is not a static 32-bit ARM ELF program built for EABI version 5
 * and the hard-float ABI (the 32-bit ARM helper's file): an empty list when it
 * is one. Read from the file itself, at fixed offsets: a 32-bit little-endian
 * ELF file for `machine` (ARM, 40) whose flags word (offset 36) has 5 in its
 * top byte and the hard-float bit 0x400, then the static rule of
 * elfStaticProblems in the 32-bit layout: the program header table's offset at
 * 28 (32 bits), entry size at 42 (at least 32), count at 44; in each entry the
 * type at +0, the file offset at +4 and the file size at +16; dynamic entries
 * of 8 bytes, a 32-bit tag then a 32-bit value. No INTERP header, no NEEDED
 * entry. The Helper job's readelf check (statuses 0 static, 1 not static, 2
 * not a 32-bit ARM ELF file, 3 not hard-float) reads the same things.
 */
export function elf32ArmStaticProblems(bytes, machine = EM_ARM) {
  const b = Buffer.from(bytes)
  if (b.length < 52 || !b.subarray(0, 4).equals(MAGIC.linux[0])) return ['is not an ELF file']
  if (b[4] !== 1) return ['is not a 32-bit ELF file']
  if (b[5] !== 1) return ['is not a little-endian ELF file']
  const built = b.readUInt16LE(18)
  if (built !== machine) return [`is built for ELF machine ${built}, not ${MACHINE_NAMES[machine] ?? 'that machine'} (${machine})`]
  const flags = b.readUInt32LE(36)
  const abi = []
  if (flags >>> 24 !== 5) abi.push(`is built for ARM EABI version ${flags >>> 24}, not 5 (its flags are ${hex8(flags)})`)
  if ((flags & 0x400) === 0) abi.push(`is not built for the hard-float ABI (its flags are ${hex8(flags)}, without 0x400)`)
  if (abi.length > 0) return abi
  const phoff = b.readUInt32LE(28)
  const phentsize = b.readUInt16LE(42)
  const phnum = b.readUInt16LE(44)
  if (phnum === 0 || phentsize < 32 || phoff + phnum * phentsize > b.length) return ['has no program headers that can be read']
  const problems = []
  let needed = false
  for (let i = 0; i < phnum; i++) {
    const at = phoff + i * phentsize
    const type = b.readUInt32LE(at)
    if (type === PT_INTERP) problems.push('names a program interpreter (an INTERP header), so it is not static')
    if (type !== PT_DYNAMIC) continue
    const offset = b.readUInt32LE(at + 4)
    const size = b.readUInt32LE(at + 16)
    if (offset + size > b.length) {
      problems.push('has a dynamic section that cannot be read')
      continue
    }
    for (let e = offset; e + 8 <= offset + size; e += 8) {
      const tag = b.readInt32LE(e)
      if (tag === DT_NULL32) break
      if (tag === DT_NEEDED32) needed = true
    }
  }
  if (needed) problems.push('names a shared library (a NEEDED entry), so it is not static')
  return problems
}

const MH_MAGIC_64 = 0xfeedfacf
const FAT_MAGICS = [0xcafebabe, 0xcafebabf]
const MH_EXECUTE = 2
const LC_CODE_SIGNATURE = 0x1d

/**
 * Why `bytes` is not a thin, signed 64-bit Mach-O program for `cpu` (a macOS
 * helper's file): an empty list when it is one. Read from the file itself, at
 * fixed offsets: at least the 32-byte header; the magic 0xfeedfacf at 0 (a
 * universal file, 0xcafebabe, is refused by name); the CPU type at 4; the file
 * type 2, an executable, at 12. The load commands start at offset 32, their
 * count at 16 and their total size at 20, and the walk is bounded: 32 plus the
 * stated total stays within the file, each command is at least 8 bytes, and
 * the running total never passes the stated total. One of them must be the
 * code-signature command (LC_CODE_SIGNATURE, 0x1d): the build job signs both
 * macOS files. The macOS job's own checks (lipo, codesign, otool) read the
 * same files with Apple's tools.
 */
export function machoProblems(bytes, cpu) {
  const b = Buffer.from(bytes)
  if (b.length >= 4 && FAT_MAGICS.includes(b.readUInt32BE(0))) return ['is a universal (fat) Mach-O file, not a thin one for one architecture']
  if (b.length < 32 || b.readUInt32LE(0) !== MH_MAGIC_64) return ['is not a 64-bit Mach-O file']
  const built = b.readUInt32LE(4)
  if (built !== cpu) return [`is built for Mach-O CPU ${hex8(built)}, not ${CPU_NAMES[cpu] ?? 'that CPU'} (${hex8(cpu)})`]
  const type = b.readUInt32LE(12)
  if (type !== MH_EXECUTE) return [`is Mach-O file type ${type}, not an executable (2)`]
  const count = b.readUInt32LE(16)
  const total = b.readUInt32LE(20)
  if (32 + total > b.length) return [`has load commands whose stated total (${total} bytes) runs past the end of the file`]
  let used = 0
  let signed = false
  for (let i = 0; i < count; i++) {
    if (used + 8 > total) return [`states ${count} load commands, more than their stated total (${total} bytes) holds`]
    const cmd = b.readUInt32LE(32 + used)
    const size = b.readUInt32LE(32 + used + 4)
    if (size < 8) return [`has a load command of ${size} bytes, less than 8`]
    if (used + size > total) return [`has load commands that run past their stated total (${total} bytes)`]
    if (cmd === LC_CODE_SIGNATURE) signed = true
    used += size
  }
  if (!signed) return ['carries no code signature (no LC_CODE_SIGNATURE load command)']
  return []
}

/** Why `bytes` fails a host row's file check (`check`, a row of HOST_HELPERS'
 *  check): an empty list when it passes. */
export function hostFileProblems(bytes, check) {
  if (check?.kind === 'elf64') return elfStaticProblems(bytes, check.machine)
  if (check?.kind === 'elf32-arm-hard-float') return elf32ArmStaticProblems(bytes, check.machine)
  if (check?.kind === 'mach-o') return machoProblems(bytes, check.cpu)
  return [`has no file check of kind ${JSON.stringify(check?.kind)}`]
}

/** The manifest for the host helpers of this version: `sha256` gives each
 *  one's SHA-256 by its path, and the entries keep HOST_HELPERS' order (a
 *  path that is not in the table is never listed). */
export function makeManifest({ version, sha256 }) {
  return { v: 1, files: HOST_HELPERS.filter((h) => typeof sha256[h.path] === 'string').map((h) => ({ path: h.path, version, sha256: sha256[h.path] })) }
}

/** The manifest as written: two-space JSON and a line end. */
export const manifestText = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`

const isWindowsHelper = (p) => typeof p === 'string' && /(^|[\\/])aicc-helper\.exe$/i.test(p)

/**
 * What is wrong with a manifest's text, against the version helper/Cargo.toml
 * names and the SHA-256 of each packaged host helper (`sha256`, by its
 * path): an empty list when it is right. Exactly
 * `{v: 1, files: [{path, version, sha256}, ...]}`, one entry per host helper
 * in HOST_HELPERS' order, five in all; one that names the Windows helper is
 * refused.
 */
export function manifestProblems(text, { expectedVersion, sha256 }) {
  let m
  try {
    m = JSON.parse(text)
  } catch {
    return ['is not JSON']
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['is not a JSON object']
  const keys = Object.keys(m).sort()
  if (keys.join(',') !== 'files,v') return [`has the fields ${keys.join(', ') || '(none)'}, not exactly v and files`]
  if (m.v !== 1) return [`is version ${JSON.stringify(m.v)}, not 1`]
  if (!Array.isArray(m.files)) return ['files is not a list']
  if (m.files.some((f) => isWindowsHelper(f?.path))) return ['lists the Windows helper, which electron-builder signs in the package after the manifest is written, so its hash could never hold: only the host helpers are listed']
  if (m.files.length !== HOST_HELPERS.length) return [`lists ${m.files.length} files, not exactly ${HOST_HELPERS.length} (the host helpers ${HOST_HELPERS.map((h) => h.path).join(', ')}, in that order)`]
  const problems = []
  m.files.forEach((f, i) => {
    const want = HOST_HELPERS[i]
    const at = `its entry ${i + 1}`
    const fields = f && typeof f === 'object' && !Array.isArray(f) ? Object.keys(f).sort() : []
    if (fields.join(',') !== 'path,sha256,version') {
      problems.push(`${at} has the fields ${fields.join(', ') || '(none)'}, not exactly path, version and sha256`)
      return
    }
    if (f.path !== want.path) problems.push(`${at} names ${JSON.stringify(f.path)}, not ${want.path}`)
    if (f.version !== expectedVersion) problems.push(`${at} says version ${JSON.stringify(f.version)}, not ${expectedVersion}`)
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) problems.push(`${at} has a sha256 that is not 64 lower-case hex characters`)
    else if (f.path === want.path && f.sha256 !== sha256[want.path]) problems.push(`${at} says sha256 ${f.sha256}, but the packaged ${want.path}'s is ${sha256[want.path]}`)
  })
  return problems
}

/**
 * What is wrong with one host helper (`want`, a row of HOST_HELPERS) in a
 * Windows package's resources/helper/ (`folder`): its problems, and its bytes
 * once it is there to read.
 */
function oneHostHelper(folder, want, fs) {
  const [sub, name] = want.path.split('/')
  const subFolder = join(folder, sub)
  const file = join(folder, sub, name)
  const entries = fs.list(subFolder)
  if (entries === null) return { problems: [`${subFolder} is missing: the Windows package carries the ${want.what} there`] }
  const problems = []
  const others = entries.filter((n) => n !== name)
  if (others.length > 0) problems.push(`${subFolder} holds more than the ${want.os === 'Darwin' ? 'macOS' : 'Linux'} helper: ${others.join(', ')}`)
  if (!entries.includes(name)) return { problems: [...problems, `${file} is missing`] }
  if (!fs.size(file)) return { problems: [...problems, `${file} is empty or not a file`] }
  const bytes = fs.read(file)
  for (const p of hostFileProblems(bytes, want.check)) problems.push(`${file} ${p}`)
  return { problems, bytes }
}

/**
 * What is wrong with the host helpers and the manifest in a Windows package's
 * resources/helper/ (`folder`): an empty list when all are right. Each helper
 * is checked for its own row's kind of file, and a package without any one of
 * the five fails.
 */
function hostHelperProblems(folder, { expectedVersion, fs }) {
  const problems = []
  const sha256 = {}
  for (const want of HOST_HELPERS) {
    const one = oneHostHelper(folder, want, fs)
    problems.push(...one.problems)
    if (one.bytes) sha256[want.path] = sha256Hex(one.bytes)
  }
  if (problems.length > 0) return problems
  const manifestFile = join(folder, MANIFEST)
  if (!fs.size(manifestFile)) return [`${manifestFile} is missing or empty`]
  for (const p of manifestProblems(fs.read(manifestFile).toString('utf8'), { expectedVersion, sha256 })) problems.push(`${manifestFile} ${p}`)
  return problems
}

/**
 * What is wrong with the helper in one packaged resources folder: an empty
 * list when it is right. `fs` gives the folder's entries, a file's first
 * bytes and size, and a file's whole bytes (the Windows helper's imports, the
 * Linux helpers and the manifest); `version` runs the packaged helper's
 * `version` command, only once everything else is right.
 */
export function bundledHelperProblems(resourcesDir, opts) {
  const { platform, expectedVersion, fs, version } = opts
  const exe = helperExeName(platform)
  const folder = join(resourcesDir, 'helper')
  const problems = []
  const entries = fs.list(folder)
  if (entries === null) return [`${folder} is missing`]
  const allowed = expectedEntries(platform)
  const others = entries.filter((n) => !allowed.includes(n))
  if (others.length > 0) problems.push(`${folder} holds more than the helper: ${others.join(', ')}`)
  if (!entries.includes(exe)) return [...problems, `${join(folder, exe)} is missing`]
  const file = join(folder, exe)
  const size = fs.size(file)
  if (!size) return [...problems, `${file} is empty or not a file`]
  const head = fs.head(file, 4)
  const magic = MAGIC[platform] ?? []
  if (!magic.some((m) => head.subarray(0, m.length).equals(m))) problems.push(`${file} is not a program for ${platform}`)
  if (problems.length > 0) return problems
  if (platform === 'win32') {
    let found
    try {
      found = readImports(fs.read(file))
    } catch (err) {
      return [`${file} cannot be read as a Windows program: ${err?.message ?? err}`]
    }
    const wrong = importProblems(found)
    if (wrong.length > 0) return wrong.map((p) => `${file} ${p}`)
    const hosts = hostHelperProblems(folder, { expectedVersion, fs })
    if (hosts.length > 0) return hosts
  }
  let said = ''
  try {
    said = String(version(file)).trim()
  } catch (err) {
    return [`${file} version did not run: ${err?.message ?? err}`]
  }
  if (said !== `aicc-helper ${expectedVersion}`) problems.push(`${file} says "${said}", not "aicc-helper ${expectedVersion}"`)
  return problems
}

/** Every packaged resources folder under dist/: the parent of each app.asar.unpacked. */
export function findResourcesDirs(root) {
  const found = []
  const walk = (dir, depth) => {
    if (depth > 8 || !existsSync(dir)) return
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const full = join(dir, e.name)
      if (e.name === 'app.asar.unpacked') { found.push(dir); continue }
      walk(full, depth + 1)
    }
  }
  walk(root, 0)
  return found
}

const diskFs = {
  list: (dir) => {
    try { return statSync(dir).isDirectory() ? readdirSync(dir) : null } catch { return null }
  },
  size: (file) => {
    try { const st = statSync(file); return st.isFile() ? st.size : 0 } catch { return 0 }
  },
  head: (file, n) => readFileSync(file).subarray(0, n),
  read: (file) => readFileSync(file),
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const dist = join(root, 'dist')
  const expectedVersion = cargoVersion(readFileSync(join(root, 'helper', 'Cargo.toml'), 'utf8'))
  if (!expectedVersion) {
    console.error('[verify-bundled-helper] helper/Cargo.toml names no package version')
    process.exit(1)
  }
  const dirs = findResourcesDirs(dist)
  if (dirs.length === 0) {
    console.error('[verify-bundled-helper] no packaged app under dist/: run the packaging first')
    process.exit(1)
  }
  let ok = true
  for (const dir of dirs) {
    const problems = bundledHelperProblems(dir, {
      platform: process.platform,
      expectedVersion,
      fs: diskFs,
      version: (file) => execFileSync(file, ['version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }),
    })
    if (problems.length === 0) {
      const extra = process.platform === 'win32' ? `, with ${HOST_HELPERS.map((h) => h.path).join(', ')} and ${MANIFEST}` : ''
      console.log(`[verify-bundled-helper] ${join(dir, 'helper', helperExeName())}: OK (aicc-helper ${expectedVersion}${extra})`)
    }
    for (const p of problems) {
      ok = false
      console.log(`[verify-bundled-helper] MISSING OR WRONG: ${p}`)
    }
  }
  if (!ok) {
    const linux = process.platform === 'win32'
      ? ` The Windows package also carries the five host helpers: put the helper-linux-musl artifact of a Helper run on this commit (or release.yml's) at ${LINUX_HELPER_SOURCE}, the helper-linux-musl-arm64 artifact of the arm64 job's run at ${LINUX_ARM64_HELPER_SOURCE}, the helper-linux-musl-armv7 artifact of the 32-bit ARM job's run at ${LINUX_ARMV7_HELPER_SOURCE}, and the helper-darwin-arm64 and helper-darwin-x64 artifacts of the macOS job's run at ${DARWIN_ARM64_HELPER_SOURCE} and ${DARWIN_X64_HELPER_SOURCE}, then run node scripts/write-helper-manifest.mjs before packaging.`
      : ''
    console.error(`[verify-bundled-helper] FAIL: the installer must ship the session helper, and on Windows one that carries its own C runtime. Build it first: cargo build --release --locked, run in helper/ (so it reads helper/.cargo/config.toml).${linux}`)
    process.exit(1)
  }
  console.log('[verify-bundled-helper] PASS: the session helper is packaged.')
}

// Through a junction or symlink too: a missed run would exit 0 having checked nothing.
if (isEntryPoint(process.argv[1], import.meta.url)) main()
