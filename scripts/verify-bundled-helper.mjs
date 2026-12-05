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
// (section 1.3) it carries two, one per machine architecture:
// resources/helper/linux-x64/aicc-helper (x86-64) and
// resources/helper/linux-arm64/aicc-helper (arm64, which Linux reports as
// aarch64). From 2.1.3-beta.29 (plan section 5.1) it carries four host
// helpers, one per row of the host table (HOST_HELPERS), each in the folder
// named by its row's id: linux-x64, linux-arm64, darwin-arm64 (Apple silicon)
// and darwin-x64 (Intel Macs). The 32-bit ARM Linux row is on HOLD (plan step
// L5.11), so it is not in the table; its file check (elf32ArmStaticProblems)
// stays for its return. The manifest lists all four, in that order:
//
//   {"v":1,"files":[{"path":"linux-x64/aicc-helper","version":"<helper/Cargo.toml>","sha256":"<64 lower-case hex>"},
//                   {"path":"linux-arm64/aicc-helper", ...},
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
// From 2.1.3-beta.30 (plan steps L3.1 and L3.3, planning #491, #492 and
// #530) every package carries the host files and a manifest, the macOS and
// Linux packages too, so a Mac or Linux app can add a machine. Two Windows
// rows join the table, windows-x64 and windows-arm64, three files each:
// aicc-helper.exe, conpty/conpty.dll and conpty/OpenConsole.exe, every one a
// 64-bit Windows file (PE32+) of the row's machine type (pe64Problems), and
// each Windows host helper's imports pass scripts/check-pe-imports.mjs for
// that machine type. They are checked by reading, never run, so any runner
// checks every row. The manifest names the package it was written for:
//
//   {"v":1,"package":"win"|"mac"|"linux","files":[...each row's files, in the table's order...]}
//
// since the mac package's two Mac rows are signed with the Developer ID
// and the others' are not (plan choice C5): a manifest written for another
// package fails. The rule that keeps the app's own helper out of the
// manifest is keyed by its path, `aicc-helper(.exe)` at the top of
// resources/helper/; a Windows row's helper in its own folder is listed. The
// import rule and the version run below stay for the app's own helper.
// `--app-helper-only` checks the app's helper alone, for a macOS or Linux
// test package built without the host files (ci.yml's release-branch test
// job); it is refused for Windows, whose package always carries them.
//
// Run after `npm run verify:package` in every release packaging job, and at
// the end of every package script (`npm run verify:helper`). The checks
// themselves (bundledHelperProblems, elfStaticProblems, elf32ArmStaticProblems,
// machoProblems, manifestProblems) are pure apart from what they are handed,
// so the unit test drives them.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHECKED_MACHINES, importProblems, isEntryPoint, machineName, readImports } from './check-pe-imports.mjs'
import { packageOfAppDir } from './verify-native-unpack.mjs'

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
/** The arm64 (Apple silicon) macOS helper in the Windows package, relative to resources/helper/ (2.1.3-beta.29). */
export const DARWIN_ARM64_HELPER = 'darwin-arm64/aicc-helper'
/** The x86-64 (Intel) macOS helper in the Windows package, relative to resources/helper/ (2.1.3-beta.29). */
export const DARWIN_X64_HELPER = 'darwin-x64/aicc-helper'
/** Where the release job puts the arm64 macOS helper before packaging (the helper-darwin-arm64 artifact). */
export const DARWIN_ARM64_HELPER_SOURCE = 'helper/target/helper-darwin-arm64/aicc-helper'
/** Where the release job puts the x86-64 macOS helper before packaging (the helper-darwin-x64 artifact). */
export const DARWIN_X64_HELPER_SOURCE = 'helper/target/helper-darwin-x64/aicc-helper'
/** The x64 Windows host helper, relative to resources/helper/ (2.1.3-beta.30, plan step L3.1). */
export const WINDOWS_X64_HELPER = 'windows-x64/aicc-helper.exe'
/** The arm64 Windows host helper, relative to resources/helper/ (2.1.3-beta.30, planning #530). */
export const WINDOWS_ARM64_HELPER = 'windows-arm64/aicc-helper.exe'
/** Where build-windows puts the signed x64 Windows host helper before packaging (2.1.3-beta.30). */
export const WINDOWS_X64_HELPER_SOURCE = 'helper/target/helper-windows-x64/aicc-helper.exe'
/** Where build-windows puts the signed arm64 Windows host helper before packaging (the helper-windows-arm64 job's file, signed). */
export const WINDOWS_ARM64_HELPER_SOURCE = 'helper/target/helper-windows-arm64/aicc-helper.exe'
/** The two console files a Windows row carries beside its helper, by their
 *  path in the row's folder (2.1.3-beta.30, plan C6): the bundled console
 *  node-pty ships for that architecture. */
export const WINDOWS_CONSOLE_FILES = Object.freeze(['conpty/conpty.dll', 'conpty/OpenConsole.exe'])

const EM_X86_64 = 62
const EM_AARCH64 = 183
const EM_ARM = 40
/** Each ELF machine a Linux helper is built for, by the name readelf gives it. */
const MACHINE_NAMES = { [EM_X86_64]: 'x86-64', [EM_AARCH64]: 'AArch64', [EM_ARM]: 'ARM' }
/** The Mach-O CPU types a macOS helper is built for (CPU_TYPE_ARM64, CPU_TYPE_X86_64). */
const MACHO_ARM64 = 0x0100000c
const MACHO_X86_64 = 0x01000007
const CPU_NAMES = { [MACHO_ARM64]: 'arm64', [MACHO_X86_64]: 'x86-64' }
/** The PE machine types a Windows host helper is built for (x64, arm64). */
const PE_X64 = 0x8664
const PE_ARM64 = 0xaa64

/**
 * A Windows row (2.1.3-beta.30, plan step L3.1): its helper, aicc-helper.exe,
 * and its two console files (`extraFiles`), each with its path under
 * resources/helper/ and where the packaging puts it before packaging
 * (helper/target/helper-<id>/). All three must be PE32+ files of the row's
 * machine type; the helper must also pass the import check for it
 * (scripts/check-pe-imports.mjs).
 */
function windowsRow(id, machine, what) {
  const source = `helper/target/helper-${id}`
  return Object.freeze({
    id, os: 'Windows', path: `${id}/aicc-helper.exe`, source: `${source}/aicc-helper.exe`, check: Object.freeze({ kind: 'pe64', machine }), what,
    extraFiles: Object.freeze(WINDOWS_CONSOLE_FILES.map((f) => Object.freeze({ path: `${id}/${f}`, source: `${source}/${f}`, what: `${f.split('/').pop()} of the ${what}` }))),
  })
}

/**
 * The host helpers the Windows package carries from 2.1.3-beta.29 (plan
 * section 5.1), one per host row, in the manifest's order: each row's id (its
 * folder under resources/helper/), its system as the host names it
 * (`uname -s`; `Windows` for a Windows row), its path under
 * resources/helper/, where the release job puts it before packaging, the
 * file check it must pass, how a problem names it, and (from 2.1.3-beta.30,
 * plan step L3.1) the files it carries beside its helper (`extraFiles`, a
 * Windows row's two console files; absent for the others), each checked as
 * its helper is. src/main/remote-helper/manifest.ts (HOST_HELPER_ROWS) holds
 * the app's side of the same table.
 */
export const HOST_HELPERS = Object.freeze([
  Object.freeze({ id: 'linux-x64', os: 'Linux', path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, check: Object.freeze({ kind: 'elf64', machine: EM_X86_64 }), what: 'static x86-64 Linux helper' }),
  Object.freeze({ id: 'linux-arm64', os: 'Linux', path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, check: Object.freeze({ kind: 'elf64', machine: EM_AARCH64 }), what: 'static AArch64 Linux helper' }),
  Object.freeze({ id: 'darwin-arm64', os: 'Darwin', path: DARWIN_ARM64_HELPER, source: DARWIN_ARM64_HELPER_SOURCE, check: Object.freeze({ kind: 'mach-o', cpu: MACHO_ARM64 }), what: 'arm64 macOS helper' }),
  Object.freeze({ id: 'darwin-x64', os: 'Darwin', path: DARWIN_X64_HELPER, source: DARWIN_X64_HELPER_SOURCE, check: Object.freeze({ kind: 'mach-o', cpu: MACHO_X86_64 }), what: 'x86-64 macOS helper' }),
  windowsRow('windows-x64', PE_X64, 'x64 Windows helper'),
  windowsRow('windows-arm64', PE_ARM64, 'arm64 Windows helper'),
])

/**
 * Every file the manifest lists, in its order: each row's helper, then the
 * files it carries beside it (2.1.3-beta.30). Each names its row, its path
 * under resources/helper/, its source, how a problem names it, and whether it
 * is the row's helper (a Windows helper also passes the import check).
 */
export const HOST_FILES = Object.freeze(HOST_HELPERS.flatMap((row) => [
  Object.freeze({ row, path: row.path, source: row.source, what: row.what, helper: true }),
  ...(row.extraFiles ?? []).map((f) => Object.freeze({ row, path: f.path, source: f.source, what: f.what, helper: false })),
]))

/**
 * The package each OS's build makes (2.1.3-beta.30): the name the manifest
 * records and scripts/write-helper-manifest.mjs takes (`--package`), and
 * how a problem names it.
 */
export const PACKAGES = Object.freeze({
  win32: Object.freeze({ id: 'win', name: 'Windows' }),
  darwin: Object.freeze({ id: 'mac', name: 'macOS' }),
  linux: Object.freeze({ id: 'linux', name: 'Linux' }),
})

/** The manifest's package names, in PACKAGES' order. */
export const PACKAGE_IDS = Object.freeze(Object.values(PACKAGES).map((p) => p.id))

/** What each OS's resources/helper/ holds, and nothing else: the helper, one
 *  folder per host row (its id), and the manifest; on every OS from
 *  2.1.3-beta.30. With `appHelperOnly` (a macOS or Linux test package built
 *  without the host files) the helper alone. */
export function expectedEntries(platform, { appHelperOnly = false } = {}) {
  return appHelperOnly ? [helperExeName(platform)] : [helperExeName(platform), ...HOST_HELPERS.map((h) => h.id), MANIFEST]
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

const PE_SIGNATURE = 0x00004550
const PE32_PLUS = 0x20b
/** PE32+'s optional header up to its data directories, in bytes. */
const PE32_PLUS_OPTIONAL_MIN = 112

/**
 * Why `bytes` is not a 64-bit Windows program or library (PE32+) for
 * `machine` (0x8664 x64, 0xaa64 arm64): an empty list when it is one
 * (2.1.3-beta.30, plan step L3.3). A Windows row's three files are each
 * checked by it: a console library has the same header as a program. Read
 * from fixed offsets only, the rule of the app's own check
 * (src/main/remote-helper/manifest.ts, `pe64`), which cannot import this
 * script: at least the 64-byte DOS header with `MZ` at 0; at 0x3c the PE
 * header's offset, past the DOS header, with the header and PE32+'s 112
 * bytes of optional header inside the file; there the signature `PE\0\0`,
 * the machine type (+4), the optional header's size (+20, at least 112 and
 * inside the file) and its magic (+24, 0x20b). The two copies are held to
 * one answer by a shared test (tests/unit/remote-helper/manifest.test.ts).
 */
export function pe64Problems(bytes, machine) {
  const b = Buffer.from(bytes)
  if (b.length < 64 || b[0] !== 0x4d || b[1] !== 0x5a) return ['is not a Windows program (no MZ header)']
  const pe = b.readUInt32LE(0x3c)
  if (pe < 64 || pe + 24 + PE32_PLUS_OPTIONAL_MIN > b.length) return [`has its PE header at offset ${pe}, inside its DOS header or too near the end of the file to hold it`]
  if (b.readUInt32LE(pe) !== PE_SIGNATURE) return [`has no PE signature at offset ${pe}`]
  const built = b.readUInt16LE(pe + 4)
  if (built !== machine) return [`is built for ${machineName(built)}, not ${machineName(machine)}`]
  const optional = b.readUInt16LE(pe + 20)
  if (optional < PE32_PLUS_OPTIONAL_MIN || pe + 24 + optional > b.length) return [`has an optional header of ${optional} bytes, less than PE32+'s ${PE32_PLUS_OPTIONAL_MIN} or past the end of the file`]
  if (b.readUInt16LE(pe + 24) !== PE32_PLUS) return ['is not a 64-bit Windows program (PE32+)']
  return []
}

/** Why `bytes` fails a host row's file check (`check`, a row of HOST_HELPERS'
 *  check): an empty list when it passes. */
export function hostFileProblems(bytes, check) {
  if (check?.kind === 'elf64') return elfStaticProblems(bytes, check.machine)
  if (check?.kind === 'elf32-arm-hard-float') return elf32ArmStaticProblems(bytes, check.machine)
  if (check?.kind === 'mach-o') return machoProblems(bytes, check.cpu)
  if (check?.kind === 'pe64') return pe64Problems(bytes, check.machine)
  return [`has no file check of kind ${JSON.stringify(check?.kind)}`]
}

/**
 * Why one file a host row carries (`file`, an entry of HOST_FILES) is not
 * the one it must be: its row's file check, and for a Windows row's helper,
 * once that passes, the import check for the row's machine type
 * (scripts/check-pe-imports.mjs importProblems: its own C runtime, the
 * window-manager DLLs delay-loaded, at least one DLL named). A console file
 * ships as node-pty ships it, so only its machine type is its row's rule.
 * Read only; never run, so any runner checks any row.
 */
export function hostFileCheckProblems(bytes, file) {
  const kind = hostFileProblems(bytes, file.row.check)
  if (kind.length > 0 || !file.helper || file.row.check.kind !== 'pe64') return kind
  let found
  try {
    found = readImports(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  } catch (err) {
    return [`cannot be read as a Windows program: ${err?.message ?? err}`]
  }
  return importProblems(found, file.row.check.machine)
}

/** The manifest for the host helpers of this version: `sha256` gives each
 *  file's SHA-256 by its path, and the entries keep HOST_FILES' order, each
 *  row's helper then the files beside it (a path that is not in the table is
 *  never listed). A package's manifest names its package (`package`, one of
 *  PACKAGE_IDS; 2.1.3-beta.30); a dev run's names none. */
export function makeManifest({ version, sha256, package: pkg }) {
  const files = HOST_FILES.filter((f) => typeof sha256[f.path] === 'string').map((f) => ({ path: f.path, version, sha256: sha256[f.path] }))
  return pkg === undefined ? { v: 1, files } : { v: 1, package: pkg, files }
}

/** The manifest as written: two-space JSON and a line end. */
export const manifestText = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`

/**
 * The app's own helper, keyed by its path (2.1.3-beta.30, plan step L3.3):
 * `aicc-helper.exe` or `aicc-helper` at the top of resources/helper/, in any
 * letter case, after `./` and with either slash. It is never listed:
 * electron-builder signs the Windows one in the package after the manifest is
 * written. A host row's helper in its own folder (`windows-x64/aicc-helper.exe`)
 * is listed like any other host file.
 */
const isAppHelper = (p) => typeof p === 'string' && /^(?:\.[\\/])*aicc-helper(?:\.exe)?$/i.test(p)

/**
 * What is wrong with a manifest's text, against the version helper/Cargo.toml
 * names, the SHA-256 of each packaged host file (`sha256`, by its path) and
 * the package it is in (`package`, one of PACKAGE_IDS): an empty list when it
 * is right. Exactly `{v: 1, package, files: [{path, version, sha256}, ...]}`
 * (without `package` when none is given), one entry per host file in
 * HOST_FILES' order (each row's helper, then a Windows row's two console
 * files); one that names the app's own helper, or another package, is
 * refused.
 */
export function manifestProblems(text, { expectedVersion, sha256, package: pkg }) {
  let m
  try {
    m = JSON.parse(text)
  } catch {
    return ['is not JSON']
  }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return ['is not a JSON object']
  const keys = Object.keys(m).sort()
  if (pkg === undefined && keys.join(',') !== 'files,v') return [`has the fields ${keys.join(', ') || '(none)'}, not exactly v and files`]
  if (pkg !== undefined && keys.join(',') !== 'files,package,v') return [`has the fields ${keys.join(', ') || '(none)'}, not exactly v, package and files`]
  if (m.v !== 1) return [`is version ${JSON.stringify(m.v)}, not 1`]
  if (pkg !== undefined && m.package !== pkg) return [`was written for the ${JSON.stringify(m.package)} package, not ${JSON.stringify(pkg)}: the Mac rows' bytes differ between packages, so each package's manifest is its own (node scripts/write-helper-manifest.mjs --package ${pkg})`]
  if (!Array.isArray(m.files)) return ['files is not a list']
  if (m.files.some((f) => isAppHelper(f?.path))) return ["lists the app's own helper, which electron-builder signs in the package after the manifest is written, so its hash could never hold: only the host files are listed"]
  if (m.files.length !== HOST_FILES.length) return [`lists ${m.files.length} files, not exactly ${HOST_FILES.length} (the host files ${HOST_FILES.map((h) => h.path).join(', ')}, in that order)`]
  const problems = []
  m.files.forEach((f, i) => {
    const want = HOST_FILES[i]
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

/** How a problem names what a row's folder may hold: its helper, and a
 *  Windows row's console files beside it. */
const rowHolds = (want) => (want.os === 'Windows' ? 'the Windows helper and its console files' : `the ${want.os === 'Darwin' ? 'macOS' : 'Linux'} helper`)

/**
 * What is wrong with one host row (`want`, a row of HOST_HELPERS) in a
 * package's resources/helper/ (`folder`; `packageName` names the package):
 * its problems, and the bytes of each of its files that is there to read, by
 * its path. The row's folder holds its files and nothing else, at every
 * depth (a Windows row's `conpty` folder holds its two console files alone),
 * and each file passes its check (hostFileCheckProblems).
 */
function oneHostHelper(folder, want, fs, packageName) {
  const files = HOST_FILES.filter((f) => f.row === want)
  const rowFolder = join(folder, want.id)
  if (fs.list(rowFolder) === null) return { problems: [`${rowFolder} is missing: the ${packageName} package carries the ${want.what} there`], bytes: {} }
  const problems = []
  // Each folder of the row, by its path under resources/helper/, with the names it may hold.
  const holds = new Map()
  for (const f of files) {
    const parts = f.path.split('/')
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/')
      if (!holds.has(dir)) holds.set(dir, new Set())
      holds.get(dir).add(parts[i])
    }
  }
  for (const [dir, names] of holds) {
    const at = join(folder, ...dir.split('/'))
    const entries = fs.list(at)
    if (entries === null) continue
    const others = entries.filter((n) => !names.has(n))
    if (others.length > 0) problems.push(`${at} holds more than ${rowHolds(want)}: ${others.join(', ')}`)
  }
  const bytes = {}
  for (const f of files) {
    const file = join(folder, ...f.path.split('/'))
    const inside = fs.list(dirname(file))
    if (inside === null || !inside.includes(basename(file))) {
      problems.push(`${file} is missing`)
      continue
    }
    if (!fs.size(file)) {
      problems.push(`${file} is empty or not a file`)
      continue
    }
    bytes[f.path] = fs.read(file)
    for (const p of hostFileCheckProblems(bytes[f.path], f)) problems.push(`${file} ${p}`)
  }
  return { problems, bytes }
}

/**
 * What is wrong with the host helpers and the manifest in a package's
 * resources/helper/ (`folder`; `pkg`, an entry of PACKAGES): an empty list
 * when all are right. Each file is checked for its own row's kind of file,
 * and a package without any one of them fails; the manifest must be the one
 * written for this package.
 */
function hostHelperProblems(folder, { expectedVersion, fs, pkg }) {
  const problems = []
  const sha256 = {}
  for (const want of HOST_HELPERS) {
    const one = oneHostHelper(folder, want, fs, pkg.name)
    problems.push(...one.problems)
    for (const [p, b] of Object.entries(one.bytes)) sha256[p] = sha256Hex(b)
  }
  if (problems.length > 0) return problems
  const manifestFile = join(folder, MANIFEST)
  if (!fs.size(manifestFile)) return [`${manifestFile} is missing or empty`]
  for (const p of manifestProblems(fs.read(manifestFile).toString('utf8'), { expectedVersion, sha256, package: pkg.id })) problems.push(`${manifestFile} ${p}`)
  return problems
}

/**
 * What is wrong with the helper in one packaged resources folder: an empty
 * list when it is right. `fs` gives the folder's entries, a file's first
 * bytes and size, and a file's whole bytes (the Windows helper's imports, the
 * host files and the manifest); `version` runs the packaged helper's
 * `version` command, only once everything else is right. From 2.1.3-beta.30
 * the host files and the manifest are checked in every package, before
 * anything runs; `appHelperOnly` leaves them out of a macOS or Linux test
 * package, and is refused for Windows.
 */
export function bundledHelperProblems(resourcesDir, opts) {
  const { platform, expectedVersion, fs, version, appHelperOnly = false, arch = 'x64' } = opts
  const exe = helperExeName(platform)
  const folder = join(resourcesDir, 'helper')
  const pkg = PACKAGES[platform]
  if (!pkg) return [`no package is made on ${JSON.stringify(platform)}: only on ${Object.keys(PACKAGES).join(', ')}`]
  if (appHelperOnly && platform === 'win32') return ['the Windows package always carries the host helpers, so --app-helper-only is refused for it: it is for a macOS or Linux test package built without them']
  const problems = []
  const entries = fs.list(folder)
  if (entries === null) return [`${folder} is missing`]
  const allowed = expectedEntries(platform, { appHelperOnly })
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
    // 2.1.3-beta.30 (plan step L10.3, choice C13): the app's own helper is
    // checked for its PACKAGE's machine type (x64 in dist/win-unpacked, arm64
    // in dist/win-arm64-unpacked), not the build machine's; importProblems
    // fails a program of another machine type.
    const machine = Object.hasOwn(CHECKED_MACHINES, arch) ? CHECKED_MACHINES[arch] : undefined
    if (machine === undefined) return [`${file}: no Windows package of architecture ${JSON.stringify(arch)} is made, only ${Object.keys(CHECKED_MACHINES).join(' and ')}`]
    let found
    try {
      found = readImports(fs.read(file))
    } catch (err) {
      return [`${file} cannot be read as a Windows program: ${err?.message ?? err}`]
    }
    const wrong = importProblems(found, machine)
    if (wrong.length > 0) return wrong.map((p) => `${file} ${p}`)
  }
  if (!appHelperOnly) {
    const hosts = hostHelperProblems(folder, { expectedVersion, fs, pkg })
    if (hosts.length > 0) return hosts
  }
  // A package of an architecture this machine cannot run (the arm64 app on
  // the x64 build job) is checked by reading only: `version` is null, and
  // its version run is the install job's, on a machine of that architecture.
  if (version === null) return problems
  let said = ''
  try {
    said = String(version(file)).trim()
  } catch (err) {
    return [`${file} version did not run: ${err?.message ?? err}`]
  }
  if (said !== `aicc-helper ${expectedVersion}`) problems.push(`${file} says "${said}", not "aicc-helper ${expectedVersion}"`)
  return problems
}

/**
 * The architecture of the package whose resources folder is `dir` under
 * `dist`, from its folder's name as electron-builder writes it
 * (verify-native-unpack.mjs packageOfAppDir: win-unpacked is x64,
 * win-arm64-unpacked arm64), or this machine's (`here`) for a folder named
 * another way (2.1.3-beta.30, plan step L10.3).
 */
export function resourcesArch(dist, dir, here = process.arch) {
  return packageOfAppDir(relative(dist, dir).split(/[\\/]/)[0])?.arch ?? here
}

/**
 * Whether this machine (`here`, on `platform`) can run a program of the
 * package architecture `arch`: its own, a macOS universal one, and on
 * Windows on Arm an x64 one (Windows runs x64 programs there). The x64
 * build job cannot run the arm64 app's helper.
 */
export function runsHere(arch, here = process.arch, platform = process.platform) {
  return arch === here || (platform === 'darwin' && arch === 'universal') || (platform === 'win32' && here === 'arm64' && arch === 'x64')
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

/**
 * The options the command takes: `--app-helper-only` alone (2.1.3-beta.30).
 * Anything else is refused, so a mistyped option never checks less than it
 * says.
 * @returns {{ appHelperOnly: boolean } | { problem: string }}
 */
export function parseArgs(argv) {
  const unknown = argv.filter((a) => a !== '--app-helper-only')
  if (unknown.length > 0) return { problem: `it takes no argument ${unknown.map((a) => JSON.stringify(a)).join(', ')}; usage: node scripts/verify-bundled-helper.mjs [--app-helper-only]` }
  return { appHelperOnly: argv.includes('--app-helper-only') }
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if ('problem' in args) {
    console.error(`[verify-bundled-helper] ${args.problem}`)
    process.exit(2)
  }
  const { appHelperOnly } = args
  if (appHelperOnly && process.platform === 'win32') {
    console.error('[verify-bundled-helper] the Windows package always carries the host helpers: --app-helper-only is for a macOS or Linux test package only')
    process.exit(2)
  }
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
    // 2.1.3-beta.30 (plan step L10.3): each package by its own architecture;
    // one this machine cannot run is checked by reading, and says so.
    const arch = resourcesArch(dist, dir)
    const runs = runsHere(arch)
    const problems = bundledHelperProblems(dir, {
      platform: process.platform,
      expectedVersion,
      fs: diskFs,
      version: runs ? (file) => execFileSync(file, ['version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }) : null,
      appHelperOnly,
      arch,
    })
    if (problems.length === 0) {
      const extra = appHelperOnly ? ', the app\'s helper alone (--app-helper-only: a test package without the host files)' : `, with ${HOST_FILES.map((h) => h.path).join(', ')} and ${MANIFEST}`
      const ran = runs ? `aicc-helper ${expectedVersion}` : `${arch}, checked by reading: this ${process.arch} machine cannot run it, so its version run is the install job's, on ${arch}`
      console.log(`[verify-bundled-helper] ${join(dir, 'helper', helperExeName())}: OK (${ran}${extra})`)
    }
    for (const p of problems) {
      ok = false
      console.log(`[verify-bundled-helper] MISSING OR WRONG: ${p}`)
    }
  }
  if (!ok) {
    const pkg = PACKAGES[process.platform]
    const hostHint = !appHelperOnly && pkg
      ? ` The ${pkg.name} package also carries every host row's files: put the helper-linux-musl artifact of a Helper run on this commit (or release.yml's) at ${LINUX_HELPER_SOURCE}, the helper-linux-musl-arm64 artifact of the arm64 job's run at ${LINUX_ARM64_HELPER_SOURCE}, the helper-darwin-arm64 and helper-darwin-x64 artifacts of the macOS job's run at ${DARWIN_ARM64_HELPER_SOURCE} and ${DARWIN_X64_HELPER_SOURCE}, and each Windows row's signed helper with node-pty's two console files for its architecture at ${HOST_FILES.filter((f) => f.row.os === 'Windows').map((f) => f.source).join(', ')} (release.yml's build-windows signs them and uploads them for the other packages), then run node scripts/write-helper-manifest.mjs --package ${pkg.id} before packaging.`
      : ''
    console.error(`[verify-bundled-helper] FAIL: the installer must ship the session helper, and on Windows one that carries its own C runtime. Build it first: cargo build --release --locked, run in helper/ (so it reads helper/.cargo/config.toml).${process.platform === 'win32' ? ' Each Windows app takes its own helper from helper/target/app-win-<arch>/aicc-helper.exe (2.1.3-beta.30): copy that build there as app-win-x64, and put the helper-windows-arm64 artifact at app-win-arm64.' : ''}${hostHint}`)
    process.exit(1)
  }
  console.log('[verify-bundled-helper] PASS: the session helper is packaged.')
}

// Through a junction or symlink too: a missed run would exit 0 having checked nothing.
if (isEntryPoint(process.argv[1], import.meta.url)) main()
