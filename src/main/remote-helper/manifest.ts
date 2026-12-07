/**
 * The host helpers the installer carries, and their manifest (2.1.3-beta.17,
 * plan section A1's contract with A2; from 2.1.3-beta.19, section 1.3, one
 * per machine architecture; from 2.1.3-beta.29, plan section 5.1, one per row
 * of the host table below): `resources/helper/manifest.json` lists each file
 * the installer put beside the Windows helper by its path (relative to
 * `resources/helper`, forward slashes), its version and its SHA-256.
 *
 * A machine gets only the file of its own row (HOST_HELPER_ROWS), and only
 * once the app has hashed it again and found the manifest's hash: an install
 * that was changed after it was built uploads nothing. The system and
 * architecture a host reports (`uname -s`, `uname -m`) only select a row of
 * that fixed table, by equality, and never form a path. The hash a host
 * reports for its copy is checked against the manifest too (machines.ts),
 * never against host data.
 */
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { HELPER_FOLDER_RE, SHA256_RE } from '../session-helper/protocol'
import { windowsLaunchHash } from './scripts-windows'

export const MANIFEST_NAME = 'manifest.json'

/** Where a dev run (not packaged) finds the manifest, as the packaging
 *  scripts put it before packaging (scripts/verify-bundled-helper.mjs
 *  MANIFEST_SOURCE): `node scripts/write-helper-manifest.mjs` writes it for
 *  the helpers there (with --only-present, a dev run lists the ones it has).
 *  Each row names where a dev run finds its own file (HostHelperRow.dev). */
export const DEV_MANIFEST = 'helper/target/helper-manifest/manifest.json'

const VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?$/

/** The manifest's entry for `wanted`, read strictly: an object with `files`
 *  (or a bare list) of `{ path, version, sha256 }`. Null when there is none. */
export function manifestEntry(json: unknown, wanted: string): { version: string; sha256: string } | null {
  const list = Array.isArray(json) ? json : json && typeof json === 'object' ? (json as { files?: unknown }).files : undefined
  if (!Array.isArray(list)) return null
  for (const e of list) {
    if (!e || typeof e !== 'object') continue
    const { path: p, version, sha256 } = e as Record<string, unknown>
    if (typeof p !== 'string' || p.replace(/\\/g, '/') !== wanted) continue
    if (typeof version !== 'string' || !VERSION_RE.test(version)) return null
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) return null
    return { version, sha256 }
  }
  return null
}

/** Where this build keeps the manifest and one host helper. */
export interface BundledHelperPaths {
  manifest: string
  file: string
}

/** A 64-bit little-endian ELF file for `machine`: the file a row may hand out. */
function elfFor(bytes: Buffer, machine: number): boolean {
  return bytes.length >= 64 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46 && bytes[4] === 2 && bytes[5] === 1 && bytes.readUInt16LE(18) === machine
}

async function readManifest(file: string): Promise<{ ok: true; json: unknown } | { ok: false }> {
  try {
    return { ok: true, json: JSON.parse(await fs.promises.readFile(file, 'utf8')) }
  } catch {
    return { ok: false }
  }
}

/* ---------------------------------------------------------------------------
 * The host helper table (2.1.3-beta.29, plan section 5.1; aicc_planning#490).
 *
 * One row per system and architecture a machine can be added on, each with
 * the one helper file for it, in this fixed order: linux-x64, linux-arm64,
 * darwin-arm64, darwin-x64. A row is found by BOTH of the host's
 * answers, `uname -s` and `uname -m`, each compared by equality: Linux never
 * reports `arm64` and Darwin never reports `aarch64`, and `x86_64` is two rows
 * told apart only by the system. The answers select a row and never form a
 * path. A row's id is also its folder under resources/helper, so its manifest
 * path is `<id>/aicc-helper`.
 *
 * The 32-bit ARM Linux row is on HOLD in 2.1.3-beta.29 (plan step L5.11: no
 * CI leg could run its file), so it is not in the table and no build carries
 * its file. Its file check (`elf32-arm-hard-float`) stays, with its tests, so
 * the row's return is one row here.
 *
 * The Linux-only names of before this table, by architecture alone, are gone
 * (plan step L7.2): every caller reads these.
 *
 * 2.1.3-beta.30 (plan lane L1, sections 4.3 C6 and C8, and 4.6; planning
 * #492 and #530): the types name a Windows system and its two rows,
 * `windows-x64` and `windows-arm64`, each found by the Windows probe's
 * system and architecture answers (`AMD64`, `ARM64`), by equality, as
 * above. A row names its own helper file (`aicc-helper` for every row
 * before, so each keeps its path; a Windows row's ends in `.exe`) and may
 * carry more files beside it (a Windows row's two console files), each
 * checked as the helper is: a console library has the same header as a
 * program. A Windows file is checked by its PE header (`pe64`).
 *
 * 2.1.3-beta.30 (plan step L3.1): the two Windows rows, after the four
 * above, x64 then arm64. Each carries three files in its folder:
 * `aicc-helper.exe` and the bundled console beside it,
 * `conpty/conpty.dll` and `conpty/OpenConsole.exe` (plan C6), the files
 * node-pty ships for that architecture. Their dev places are where the
 * packaging puts them before a package is made
 * (`helper/target/helper-<row id>/`, scripts/verify-bundled-helper.mjs).
 * From plan step L5.3, readBundledHostHelper(s) read a row's console files
 * too, each checked as its helper is, for the upload (BundledHostHelper
 * `extras`).
 * ------------------------------------------------------------------------- */

/** A row's id: its folder under resources/helper (`<id>/<its helper file>`). */
export type HostRowId = 'linux-x64' | 'linux-arm64' | 'darwin-arm64' | 'darwin-x64' | 'windows-x64' | 'windows-arm64'

/** A system a row is for, as the host names it: `uname -s` on a POSIX
 *  machine; `Windows` for a Windows one, the Windows probe's fixed answer
 *  (2.1.3-beta.30, plan C4). */
export type HostSystem = 'Linux' | 'Darwin' | 'Windows'

/** A host's two answers as it gave them: its system (`uname -s`) and its
 *  architecture (`uname -m`). A machine's record satisfies it: the record
 *  keeps the host's own architecture answer, never a normalised one, so the
 *  same two answers find the same row again. */
export interface HostPair {
  readonly os: string
  readonly arch: string
}

/** What a row's file must be, each read from fixed offsets of the file:
 *  - `elf64`: a 64-bit little-endian ELF file for `machine`;
 *  - `elf32-arm-hard-float`: a 32-bit little-endian ELF file for `machine`
 *    (ARM, 40) whose flags word says EABI version 5 and the hard-float ABI;
 *  - `mach-o`: a thin 64-bit Mach-O executable for `cpu` that carries a code
 *    signature;
 *  - `pe64` (2.1.3-beta.30, plan lane L1): a 64-bit Windows program or
 *    library (PE32+) whose header names `machine`: 0x8664 for x64, 0xAA64
 *    for arm64. A program and a library have the same header, so a row's
 *    console library is checked by it too. */
export type HostFileCheck =
  | { readonly kind: 'elf64'; readonly machine: number }
  | { readonly kind: 'elf32-arm-hard-float'; readonly machine: number }
  | { readonly kind: 'mach-o'; readonly cpu: number }
  | { readonly kind: 'pe64'; readonly machine: number }

/** One row of the host table: a system, the architecture answers it takes,
 *  the helper file for them, and (from 2.1.3-beta.30) any files that go
 *  beside it. */
export interface HostHelperRow {
  readonly id: HostRowId
  /** The system, as the host names it (HostSystem). */
  readonly os: HostSystem
  /** Every architecture answer the row takes (`uname -m`; on Windows the
   *  probe's), each compared by equality. */
  readonly arches: readonly string[]
  /** How the app names it to the user. */
  readonly name: string
  /** Its helper's path in the manifest, and under resources/helper:
   *  `<id>/<its file>`, `<id>/aicc-helper` for every row before
   *  2.1.3-beta.30 (hostRow). */
  readonly path: string
  /** Where a dev run finds it. */
  readonly dev: string
  /** What its file must be, and (2.1.3-beta.30) each of its extra files. */
  readonly check: HostFileCheck
  /** 2.1.3-beta.30 (plan lane L1, C6): the files the row carries beside its
   *  helper, each with its path in the manifest and under resources/helper
   *  (`<id>/<its path in the row's folder>`) and where a dev run finds it:
   *  a Windows row's two console files, `conpty/conpty.dll` and
   *  `conpty/OpenConsole.exe`, which go beside the helper on the machine.
   *  Each must be of the row's kind (`check`). Absent: the helper alone, as
   *  for every row before. The two Windows rows carry them (plan step L3.1),
   *  and the packaging lists and checks all three files of a row
   *  (scripts/write-helper-manifest.mjs, scripts/verify-bundled-helper.mjs).
   *  readBundledHostHelper still reads a row's helper alone: reading the
   *  console files with their hashes for the upload is plan step L5.3's. */
  readonly extraFiles?: ReadonlyArray<{ readonly path: string; readonly dev: string }>
  /** A vendor ships its assistant CLI for this system. False for a system no
   *  vendor builds for: a machine there runs plain terminals through the
   *  helper (plan D7). The 32-bit ARM Linux row, one such row, is on HOLD
   *  (plan step L5.11). The arm64 Windows row is false until fact F12 shows
   *  both CLIs there (2.1.3-beta.30, plan C8). */
  readonly vendorCli: boolean
}

/** A row as the table writes it: its helper's file name in its folder
 *  (`file`; absent: `aicc-helper`, which every row before 2.1.3-beta.30
 *  takes, so each keeps its path) and the files beside it, each by its path
 *  in that folder (`extraFiles`). hostRow makes their manifest paths. */
type HostRowSpec = Omit<HostHelperRow, 'path' | 'extraFiles'> & {
  readonly file?: string
  readonly extraFiles?: ReadonlyArray<{ readonly file: string; readonly dev: string }>
}

function hostRow(row: HostRowSpec): HostHelperRow {
  const { file = 'aicc-helper', extraFiles, ...rest } = row
  return Object.freeze({
    ...rest,
    path: `${row.id}/${file}`,
    arches: Object.freeze([...row.arches]),
    check: Object.freeze({ ...row.check }),
    ...(extraFiles ? { extraFiles: Object.freeze(extraFiles.map((f) => Object.freeze({ path: `${row.id}/${f.file}`, dev: f.dev }))) } : {}),
  })
}

/** The two console files a Windows row carries beside its helper, by their
 *  path in the row's folder (2.1.3-beta.30, plan C6). */
const WINDOWS_CONSOLE_FILES = ['conpty/conpty.dll', 'conpty/OpenConsole.exe'] as const

/** A Windows row (2.1.3-beta.30, plan step L3.1): the probe's architecture
 *  answer, its name, its machine type, and whether a vendor builds its CLI
 *  for it. Its helper is `aicc-helper.exe`; it, and each console file, has
 *  its dev place under `helper/target/helper-<id>/`. */
function windowsRow(id: 'windows-x64' | 'windows-arm64', arch: string, name: string, machine: number, vendorCli: boolean): HostRowSpec {
  const dev = `helper/target/helper-${id}`
  return {
    id, os: 'Windows', arches: [arch], name, file: 'aicc-helper.exe', dev: `${dev}/aicc-helper.exe`, check: { kind: 'pe64', machine }, vendorCli,
    extraFiles: WINDOWS_CONSOLE_FILES.map((file) => ({ file, dev: `${dev}/${file}` })),
  }
}

/** The host table, in its fixed order. The two Linux rows keep the paths and
 *  dev places of 2.1.3-beta.19 (the Helper job's helper-linux-musl artifact,
 *  the arm64 job's helper-linux-musl-arm64 artifact). */
export const HOST_HELPER_ROWS: readonly HostHelperRow[] = Object.freeze([
  hostRow({ id: 'linux-x64', os: 'Linux', arches: ['x86_64'], name: 'Linux x86-64', dev: 'helper/target/helper-linux-musl/aicc-helper', check: { kind: 'elf64', machine: 62 }, vendorCli: true }),
  hostRow({ id: 'linux-arm64', os: 'Linux', arches: ['aarch64'], name: 'Linux arm64', dev: 'helper/target/helper-linux-musl-arm64/aicc-helper', check: { kind: 'elf64', machine: 183 }, vendorCli: true }),
  hostRow({ id: 'darwin-arm64', os: 'Darwin', arches: ['arm64'], name: 'Mac, Apple silicon', dev: 'helper/target/helper-darwin-arm64/aicc-helper', check: { kind: 'mach-o', cpu: 0x0100000c }, vendorCli: true }),
  hostRow({ id: 'darwin-x64', os: 'Darwin', arches: ['x86_64'], name: 'Mac, Intel', dev: 'helper/target/helper-darwin-x64/aicc-helper', check: { kind: 'mach-o', cpu: 0x01000007 }, vendorCli: true }),
  hostRow(windowsRow('windows-x64', 'AMD64', 'Windows x86-64', 0x8664, true)),
  // vendorCli false for now: fact F12 (plan C8) says whether both pinned
  // assistant CLIs install and answer a turn on Windows on Arm through the
  // helper, and its CLI half is read after lane L6. The orchestrator sets
  // it true on F12's proof alone, and the cut list names the run.
  hostRow(windowsRow('windows-arm64', 'ARM64', 'Windows arm64', 0xaa64, false)),
])

/** The row of a host's system and architecture, as the host gave them, or
 *  null when the table has none (`armv6l`, `armv7l`, a BSD, an empty
 *  answer, a 32-bit Windows `x86`). Both are compared by equality only: the
 *  host's text selects a row and never forms a path. A Windows machine's
 *  `AMD64` takes the x64 row and `ARM64` the arm64 row (plan C8): an x64
 *  answer from an emulated ssh server on an arm64 PC takes the x64 files,
 *  which run there. */
export function hostHelperRow(os: unknown, arch: unknown): HostHelperRow | null {
  for (const row of HOST_HELPER_ROWS) if (row.os === os && row.arches.some((a) => a === arch)) return row
  return null
}

/** The row with this id, or null. */
export function hostHelperRowById(id: unknown): HostHelperRow | null {
  for (const row of HOST_HELPER_ROWS) if (row.id === id) return row
  return null
}

/** The SHA-256 the manifest gives the helper of the host's row: null when the
 *  host has no row, or the manifest no entry for it. */
export function manifestSha256ForHost(json: unknown, host: HostPair): string | null {
  const row = hostHelperRow(host?.os, host?.arch)
  return row ? (manifestEntry(json, row.path)?.sha256 ?? null) : null
}

/** A 32-bit little-endian ELF file for `machine` (ARM) built for EABI version
 *  5 and the hard-float ABI: at least the 52-byte header, the ELF magic, class
 *  1 and data 1, the machine at 18, and the flags word at 36 with 5 in its top
 *  byte (0x05000000) and the hard-float bit (0x400). */
function elf32ArmHardFloat(bytes: Buffer, machine: number): boolean {
  if (bytes.length < 52 || bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46 || bytes[4] !== 1 || bytes[5] !== 1) return false
  if (bytes.readUInt16LE(18) !== machine) return false
  const flags = bytes.readUInt32LE(36)
  return flags >>> 24 === 5 && (flags & 0x400) !== 0
}

/** The PE signature (`PE\0\0`) and PE32+'s optional header magic. */
const PE_SIGNATURE = 0x00004550
const PE32_PLUS = 0x20b
/** PE32+'s optional header up to its data directories, in bytes. */
const PE32_PLUS_OPTIONAL_MIN = 112

/** A 64-bit Windows program or library (PE32+) whose header names
 *  `machine`, read from fixed offsets only: at least the 64-byte DOS header,
 *  with `MZ` at 0 and at 0x3c the PE header's offset, which is past the DOS
 *  header; there the signature `PE\0\0`, the machine type (+4), the
 *  optional header's size (+20, at least PE32+'s 112 bytes before its data
 *  directories, all of them inside the file), and its magic (+24, 0x20b).
 *  A PE32 file (0x10b), a DOS program, an ELF or a Mach-O file, and a file
 *  cut short anywhere before the end of that header are refused. */
function peFor(bytes: Buffer, machine: number): boolean {
  if (bytes.length < 64 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return false
  const pe = bytes.readUInt32LE(0x3c)
  if (pe < 64 || pe + 24 + PE32_PLUS_OPTIONAL_MIN > bytes.length) return false
  if (bytes.readUInt32LE(pe) !== PE_SIGNATURE || bytes.readUInt16LE(pe + 4) !== machine) return false
  const optional = bytes.readUInt16LE(pe + 20)
  if (optional < PE32_PLUS_OPTIONAL_MIN || pe + 24 + optional > bytes.length) return false
  return bytes.readUInt16LE(pe + 24) === PE32_PLUS
}

const MH_MAGIC_64 = 0xfeedfacf
const MH_EXECUTE = 2
const LC_CODE_SIGNATURE = 0x1d

/** Whether a 64-bit Mach-O file's load commands name a code signature
 *  (LC_CODE_SIGNATURE, 0x1d). They start at offset 32; their count is at 16
 *  and their total size at 20. The walk reads only inside them: 32 plus the
 *  stated total stays within the file, each command is at least 8 bytes, and
 *  the running total never passes the stated total. A command that breaks a
 *  bound refuses the file, wherever the signature is. As each command is at
 *  least 8 bytes, the walk ends within the file's own size, whatever count it
 *  states. */
function machoSigned(bytes: Buffer): boolean {
  const count = bytes.readUInt32LE(16)
  const total = bytes.readUInt32LE(20)
  if (32 + total > bytes.length) return false
  let used = 0
  let signed = false
  for (let i = 0; i < count; i++) {
    if (used + 8 > total) return false
    const cmd = bytes.readUInt32LE(32 + used)
    const size = bytes.readUInt32LE(32 + used + 4)
    if (size < 8 || used + size > total) return false
    if (cmd === LC_CODE_SIGNATURE) signed = true
    used += size
  }
  return signed
}

/** A thin 64-bit little-endian Mach-O executable for `cpu` that carries a
 *  code signature: at least the 32-byte header, the magic 0xfeedfacf at 0 (a
 *  universal file, 0xcafebabe, is refused), the CPU type at 4, the file type 2
 *  (an executable) at 12, and the signature command among its load commands. */
function machoFor(bytes: Buffer, cpu: number): boolean {
  if (bytes.length < 32 || bytes.readUInt32LE(0) !== MH_MAGIC_64) return false
  if (bytes.readUInt32LE(4) !== cpu || bytes.readUInt32LE(12) !== MH_EXECUTE) return false
  return machoSigned(bytes)
}

/** Whether `bytes` is the file `row` may hand out (row.check), read from fixed
 *  offsets only: its helper, or (2.1.3-beta.30) one of its extra files. The
 *  static rule (no program interpreter, no shared library) is the packaging
 *  check's (scripts/verify-bundled-helper.mjs); a Windows file's imports are
 *  scripts/check-pe-imports.mjs's. */
export function hostHelperFileFits(bytes: Uint8Array, row: HostHelperRow): boolean {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const check = row.check
  if (check.kind === 'elf64') return elfFor(b, check.machine)
  if (check.kind === 'elf32-arm-hard-float') return elf32ArmHardFloat(b, check.machine)
  if (check.kind === 'pe64') return peFor(b, check.machine)
  return machoFor(b, check.cpu)
}

/** A file a row carries beside its helper (a Windows row's two console
 *  files): its manifest path, its file here, SHA-256 and size. */
export interface BundledExtraFile {
  path: string
  file: string
  sha256: string
  size: number
}

/** The helper a machine is given: its row's id and manifest path, its file
 *  here, version, SHA-256, size, and the folder it goes into on the host
 *  (`<version>-<first 12 hex>`). 2.1.3-beta.30 (plan step L5.3): a row
 *  with more files beside its helper has them here too (`extras`, in the
 *  row's order), each checked as the helper is, and its folder is named by
 *  their launch hash, not its helper's hash alone. */
export interface BundledHostHelper {
  id: HostRowId
  path: string
  file: string
  version: string
  sha256: string
  size: number
  folder: string
  extras?: BundledExtraFile[]
}

/** The sentence for a build that carries no usable host helper. */
export const NO_HOST_HELPER = 'This build of the app carries no session helper for another machine, so no machine can be added from it.'
/** The sentence for an install whose host helper is not the one its manifest names. */
export const CHANGED_HOST_HELPER = 'A session helper in this install is not the one its manifest names, so it is not uploaded anywhere. Reinstall the app.'

/** Where this build keeps the manifest and `row`'s helper: resources/helper
 *  in an installed app (the package's layout); in a dev run, the row's dev
 *  place. The row is always named: no row is taken by default. */
export function bundledHostHelperPaths(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }, row: HostHelperRow): BundledHelperPaths {
  if (opts.isPackaged) {
    const dir = path.join(opts.resourcesPath, 'helper')
    return { manifest: path.join(dir, MANIFEST_NAME), file: path.join(dir, ...row.path.split('/')) }
  }
  return { manifest: path.join(opts.appPath, ...DEV_MANIFEST.split('/')), file: path.join(opts.appPath, ...row.dev.split('/')) }
}

/** One row's helper, checked against the manifest read already: there and
 *  right (ok), not there (none: no entry, no file), or there and not the
 *  manifest's file or not the row's kind of file (changed). */
async function readHostRow(json: unknown, file: string, row: HostHelperRow): Promise<{ state: 'ok'; helper: BundledHostHelper } | { state: 'none' } | { state: 'changed' }> {
  const entry = manifestEntry(json, row.path)
  if (!entry) return { state: 'none' }
  let bytes: Buffer
  try {
    bytes = await fs.promises.readFile(file)
  } catch {
    return { state: 'none' }
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== entry.sha256 || !hostHelperFileFits(bytes, row)) return { state: 'changed' }
  const folder = `${entry.version}-${sha256.slice(0, 12)}`
  if (!HELPER_FOLDER_RE.test(folder)) return { state: 'none' }
  // 2.1.3-beta.30 (plan step L5.3): a row's files beside its helper, each
  // at its place relative to the helper's file (the package's and a dev
  // run's layout alike), each named by the manifest with the helper's
  // version, its hash the manifest's and its header the row's kind.
  const extras: BundledExtraFile[] = []
  for (const x of row.extraFiles ?? []) {
    const e = manifestEntry(json, x.path)
    if (!e || e.version !== entry.version) return { state: 'none' }
    const at = path.join(path.dirname(file), ...x.path.slice(row.id.length + 1).split('/'))
    let b: Buffer
    try {
      b = await fs.promises.readFile(at)
    } catch {
      return { state: 'none' }
    }
    const h = createHash('sha256').update(b).digest('hex')
    if (h !== e.sha256 || !hostHelperFileFits(b, row)) return { state: 'changed' }
    extras.push({ path: x.path, file: at, sha256: h, size: b.length })
  }
  // 2.1.3-beta.30 (review fix round): a row with files beside its helper
  // names its folder there by the launch hash of all of them (its files in
  // WINDOWS_HELPER_FILES' order, as row.extraFiles lists them), so a build
  // that changes a console file and not the helper puts the files in a new
  // folder, never over the one a running session there still uses.
  const named = row.extraFiles ? launchFolder(entry.version, [sha256, ...extras.map((e) => e.sha256)]) : folder
  if (!named || !HELPER_FOLDER_RE.test(named)) return { state: 'none' }
  return { state: 'ok', helper: { id: row.id, path: row.path, file, version: entry.version, sha256, size: bytes.length, folder: named, ...(row.extraFiles ? { extras } : {}) } }
}

/** A Windows row's helper folder: its version and the first 12 of its
 *  files' launch hash (scripts-windows.ts windowsLaunchHash); null when its
 *  files are not the three a launch hashes. */
function launchFolder(version: string, hashes: readonly string[]): string | null {
  try {
    return `${version}-${windowsLaunchHash(hashes).slice(0, 12)}`
  } catch {
    return null
  }
}

/**
 * One host helper at `paths`, for `row`, checked: the manifest reads, names
 * the row's file, the file's SHA-256 is the manifest's and the file is the
 * row's kind (hostHelperFileFits). Answers why not otherwise, in a plain
 * sentence.
 */
export async function readBundledHostHelper(paths: BundledHelperPaths, row: HostHelperRow): Promise<{ ok: true; helper: BundledHostHelper } | { ok: false; why: string }> {
  const m = await readManifest(paths.manifest)
  if (!m.ok) return { ok: false, why: NO_HOST_HELPER }
  const r = await readHostRow(m.json, paths.file, row)
  if (r.state === 'changed') return { ok: false, why: CHANGED_HOST_HELPER }
  if (r.state === 'none') return { ok: false, why: NO_HOST_HELPER }
  return { ok: true, helper: r.helper }
}

/**
 * Every host helper this build carries, each checked as readBundledHostHelper
 * checks one, in the table's order. A package carries every row's (the packaging
 * check fails one without any of them); a dev run lists the ones it has. None,
 * or any one there that is not its manifest's file: none is offered, with the
 * plain sentence why.
 */
export async function readBundledHostHelpers(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }): Promise<{ ok: true; helpers: BundledHostHelper[] } | { ok: false; why: string }> {
  const m = await readManifest(bundledHostHelperPaths(opts, HOST_HELPER_ROWS[0]).manifest)
  if (!m.ok) return { ok: false, why: NO_HOST_HELPER }
  const helpers: BundledHostHelper[] = []
  for (const row of HOST_HELPER_ROWS) {
    const r = await readHostRow(m.json, bundledHostHelperPaths(opts, row).file, row)
    if (r.state === 'changed') return { ok: false, why: CHANGED_HOST_HELPER }
    if (r.state === 'ok') helpers.push(r.helper)
  }
  return helpers.length > 0 ? { ok: true, helpers } : { ok: false, why: NO_HOST_HELPER }
}
