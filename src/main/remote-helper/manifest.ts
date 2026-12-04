/**
 * The Linux helpers the installer carries, and their manifest (2.1.3-beta.17,
 * plan section A1's contract with A2; from 2.1.3-beta.19, section 1.3, one
 * per machine architecture): `resources/helper/manifest.json` lists each file
 * the installer put beside the Windows helper by its path (relative to
 * `resources/helper`, forward slashes), its version and its SHA-256. The
 * static Linux helpers are `linux-x64/aicc-helper` (x86-64) and
 * `linux-arm64/aicc-helper` (arm64, which Linux reports as aarch64).
 *
 * A machine gets only the file of its own architecture's row (LINUX_HELPER_ROWS),
 * and only once the app has hashed it again and found the manifest's hash: an
 * install that was changed after it was built uploads nothing. The
 * architecture a host reports (`uname -m`) only selects a row of that fixed
 * table, by equality, and never forms a path. The hash a host reports for its
 * copy is checked against the manifest too (machines.ts), never against host
 * data.
 */
import { createHash } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { HELPER_FOLDER_RE, SHA256_RE } from '../session-helper/protocol'

/** The x86-64 Linux helper's path in the manifest, and under resources/helper. */
export const LINUX_HELPER_PATH = 'linux-x64/aicc-helper'
/** The arm64 Linux helper's path in the manifest, and under resources/helper (2.1.3-beta.19). */
export const LINUX_ARM64_HELPER_PATH = 'linux-arm64/aicc-helper'
export const MANIFEST_NAME = 'manifest.json'

/** Where a dev run (not packaged) finds the helpers and the manifest, as A1's
 *  scripts put them before packaging (scripts/verify-bundled-helper.mjs
 *  LINUX_HELPERS and MANIFEST_SOURCE): the Helper job's helper-linux-musl
 *  artifact, the arm64 job's helper-linux-musl-arm64 artifact, and the
 *  manifest `node scripts/write-helper-manifest.mjs` writes for them (with
 *  --only-present, a dev run lists the ones it has). */
export const DEV_LINUX_HELPER = 'helper/target/helper-linux-musl/aicc-helper'
export const DEV_LINUX_ARM64_HELPER = 'helper/target/helper-linux-musl-arm64/aicc-helper'
export const DEV_MANIFEST = 'helper/target/helper-manifest/manifest.json'

/** A Linux machine architecture the app adds, as Linux's `uname -m` names it. */
export type LinuxArch = 'x86_64' | 'aarch64'

/** One row of the fixed table: a machine architecture and the one helper file
 *  for it. */
export interface LinuxHelperRow {
  arch: LinuxArch
  /** How the app names it to the user. */
  name: string
  /** Its path in the manifest, and under resources/helper. */
  path: string
  /** Where a dev run finds it. */
  dev: string
  /** The ELF machine its file is built for (EM_X86_64, EM_AARCH64). */
  machine: number
}

/** The fixed table (Add and Check, the routing, the cards): x86_64 takes
 *  linux-x64/aicc-helper and aarch64 takes linux-arm64/aicc-helper. Any other
 *  architecture (armv7l, armhf, ...) has no row and is refused. */
export const LINUX_HELPER_ROWS: readonly LinuxHelperRow[] = Object.freeze([
  Object.freeze<LinuxHelperRow>({ arch: 'x86_64', name: 'x86-64', path: LINUX_HELPER_PATH, dev: DEV_LINUX_HELPER, machine: 62 }),
  Object.freeze<LinuxHelperRow>({ arch: 'aarch64', name: 'arm64', path: LINUX_ARM64_HELPER_PATH, dev: DEV_LINUX_ARM64_HELPER, machine: 183 }),
])

/** The row of a machine's architecture as its host reported it, or null when
 *  the table has none. Compared by equality only: the host's text selects a
 *  row and never forms a path. */
export function linuxHelperRow(arch: unknown): LinuxHelperRow | null {
  for (const row of LINUX_HELPER_ROWS) if (row.arch === arch) return row
  return null
}

/** The helper a machine is given: its architecture and manifest path, its file
 *  here, version, SHA-256, size, and the folder it goes into on the host
 *  (`<version>-<first 12 hex>`). */
export interface BundledLinuxHelper {
  arch: LinuxArch
  path: string
  file: string
  version: string
  sha256: string
  size: number
  folder: string
}

const VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?$/

/** The manifest's entry for `wanted`, read strictly: an object with `files`
 *  (or a bare list) of `{ path, version, sha256 }`. Null when there is none. */
export function manifestEntry(json: unknown, wanted: string = LINUX_HELPER_PATH): { version: string; sha256: string } | null {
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

/** The SHA-256 the manifest gives the helper of `arch`'s row: null when the
 *  architecture has no row, or the manifest no entry for it. Every compare of
 *  a machine's helper with this build's goes through this, by the machine's
 *  own architecture. */
export function manifestSha256For(json: unknown, arch: unknown): string | null {
  const row = linuxHelperRow(arch)
  return row ? (manifestEntry(json, row.path)?.sha256 ?? null) : null
}

/** Where this build keeps the manifest and one Linux helper. */
export interface BundledHelperPaths {
  manifest: string
  file: string
}

/** Where this build keeps the manifest and `row`'s Linux helper (x86-64 when
 *  none is named): resources/helper in an installed app (the package's
 *  layout); in a dev run, A1's places. */
export function bundledHelperPaths(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }, row: LinuxHelperRow = LINUX_HELPER_ROWS[0]): BundledHelperPaths {
  if (opts.isPackaged) {
    const dir = path.join(opts.resourcesPath, 'helper')
    return { manifest: path.join(dir, MANIFEST_NAME), file: path.join(dir, ...row.path.split('/')) }
  }
  return { manifest: path.join(opts.appPath, ...DEV_MANIFEST.split('/')), file: path.join(opts.appPath, ...row.dev.split('/')) }
}

/** The sentence for a build that carries no usable Linux helper. */
export const NO_LINUX_HELPER = 'This build of the app carries no Linux session helper, so no machine can be added from it.'
/** The sentence for an install whose Linux helper is not the one its manifest names. */
export const CHANGED_LINUX_HELPER = 'The Linux session helper in this install is not the one its manifest names, so it is not uploaded anywhere. Reinstall the app.'

/** A 64-bit little-endian ELF file for `machine`: the file a row may hand out. */
function elfFor(bytes: Buffer, machine: number): boolean {
  return bytes.length >= 64 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46 && bytes[4] === 2 && bytes[5] === 1 && bytes.readUInt16LE(18) === machine
}

/** One row's helper, checked against the manifest read already: there and
 *  right (ok), not there (none: no entry, no file), or there and not the
 *  manifest's file or not built for the row's machine (changed). */
async function readRow(json: unknown, file: string, row: LinuxHelperRow): Promise<{ state: 'ok'; helper: BundledLinuxHelper } | { state: 'none' } | { state: 'changed' }> {
  const entry = manifestEntry(json, row.path)
  if (!entry) return { state: 'none' }
  let bytes: Buffer
  try {
    bytes = await fs.promises.readFile(file)
  } catch {
    return { state: 'none' }
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== entry.sha256 || !elfFor(bytes, row.machine)) return { state: 'changed' }
  const folder = `${entry.version}-${sha256.slice(0, 12)}`
  if (!HELPER_FOLDER_RE.test(folder)) return { state: 'none' }
  return { state: 'ok', helper: { arch: row.arch, path: row.path, file, version: entry.version, sha256, size: bytes.length, folder } }
}

async function readManifest(file: string): Promise<{ ok: true; json: unknown } | { ok: false }> {
  try {
    return { ok: true, json: JSON.parse(await fs.promises.readFile(file, 'utf8')) }
  } catch {
    return { ok: false }
  }
}

/**
 * One Linux helper at `paths` (`row`'s; x86-64 when none is named), checked:
 * the manifest reads, names the file, the file's SHA-256 is the manifest's and
 * it is built for the row's machine. Answers why not otherwise, in a plain
 * sentence.
 */
export async function readBundledLinuxHelper(paths: BundledHelperPaths, row: LinuxHelperRow = LINUX_HELPER_ROWS[0]): Promise<{ ok: true; helper: BundledLinuxHelper } | { ok: false; why: string }> {
  const m = await readManifest(paths.manifest)
  if (!m.ok) return { ok: false, why: NO_LINUX_HELPER }
  const r = await readRow(m.json, paths.file, row)
  if (r.state === 'changed') return { ok: false, why: CHANGED_LINUX_HELPER }
  if (r.state === 'none') return { ok: false, why: NO_LINUX_HELPER }
  return { ok: true, helper: r.helper }
}

/**
 * Every Linux helper this build carries, each checked as readBundledLinuxHelper
 * checks one, in the table's order. A package carries both (the packaging
 * check fails one without either); a dev run lists the ones it has. None, or
 * any one there that is not its manifest's file: none is offered, with the
 * plain sentence why.
 */
export async function readBundledLinuxHelpers(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }): Promise<{ ok: true; helpers: BundledLinuxHelper[] } | { ok: false; why: string }> {
  const m = await readManifest(bundledHelperPaths(opts).manifest)
  if (!m.ok) return { ok: false, why: NO_LINUX_HELPER }
  const helpers: BundledLinuxHelper[] = []
  for (const row of LINUX_HELPER_ROWS) {
    const r = await readRow(m.json, bundledHelperPaths(opts, row).file, row)
    if (r.state === 'changed') return { ok: false, why: CHANGED_LINUX_HELPER }
    if (r.state === 'ok') helpers.push(r.helper)
  }
  return helpers.length > 0 ? { ok: true, helpers } : { ok: false, why: NO_LINUX_HELPER }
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
 * These names are additive. The Linux-only names above (LINUX_HELPER_ROWS,
 * linuxHelperRow, manifestSha256For, bundledHelperPaths,
 * readBundledLinuxHelper(s), BundledLinuxHelper) keep working, unchanged,
 * until every caller has moved to these (plan section 7.8).
 * ------------------------------------------------------------------------- */

/** A row's id: its folder under resources/helper (`<id>/aicc-helper`). */
export type HostRowId = 'linux-x64' | 'linux-arm64' | 'darwin-arm64' | 'darwin-x64'

/** A system a row is for, as `uname -s` names it. */
export type HostSystem = 'Linux' | 'Darwin'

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
 *    signature. */
export type HostFileCheck =
  | { readonly kind: 'elf64'; readonly machine: number }
  | { readonly kind: 'elf32-arm-hard-float'; readonly machine: number }
  | { readonly kind: 'mach-o'; readonly cpu: number }

/** One row of the host table: a system, the architecture answers it takes,
 *  and the one helper file for them. */
export interface HostHelperRow {
  readonly id: HostRowId
  /** The system, as `uname -s` names it. */
  readonly os: HostSystem
  /** Every `uname -m` answer the row takes, each compared by equality. */
  readonly arches: readonly string[]
  /** How the app names it to the user. */
  readonly name: string
  /** Its path in the manifest, and under resources/helper: `<id>/aicc-helper`. */
  readonly path: string
  /** Where a dev run finds it. */
  readonly dev: string
  /** What its file must be. */
  readonly check: HostFileCheck
  /** A vendor ships its assistant CLI for this system. False for a system no
   *  vendor builds for: a machine there runs plain terminals through the
   *  helper (plan D7). No row of the table is false while the 32-bit ARM
   *  Linux row, the one such row, is on HOLD (plan step L5.11). */
  readonly vendorCli: boolean
}

function hostRow(row: Omit<HostHelperRow, 'path'>): HostHelperRow {
  return Object.freeze({ ...row, path: `${row.id}/aicc-helper`, arches: Object.freeze([...row.arches]), check: Object.freeze({ ...row.check }) })
}

/** The host table, in its fixed order. The first two rows are the Linux rows
 *  above (the same paths and dev places), now with their system named. */
export const HOST_HELPER_ROWS: readonly HostHelperRow[] = Object.freeze([
  hostRow({ id: 'linux-x64', os: 'Linux', arches: ['x86_64'], name: 'Linux x86-64', dev: DEV_LINUX_HELPER, check: { kind: 'elf64', machine: 62 }, vendorCli: true }),
  hostRow({ id: 'linux-arm64', os: 'Linux', arches: ['aarch64'], name: 'Linux arm64', dev: DEV_LINUX_ARM64_HELPER, check: { kind: 'elf64', machine: 183 }, vendorCli: true }),
  hostRow({ id: 'darwin-arm64', os: 'Darwin', arches: ['arm64'], name: 'Mac, Apple silicon', dev: 'helper/target/helper-darwin-arm64/aicc-helper', check: { kind: 'mach-o', cpu: 0x0100000c }, vendorCli: true }),
  hostRow({ id: 'darwin-x64', os: 'Darwin', arches: ['x86_64'], name: 'Mac, Intel', dev: 'helper/target/helper-darwin-x64/aicc-helper', check: { kind: 'mach-o', cpu: 0x01000007 }, vendorCli: true }),
])

/** The row of a host's system and architecture, as the host gave them, or
 *  null when the table has none (`armv6l`, `armv7l`, a BSD, an empty
 *  answer). Both are compared by equality only: the host's text selects a row
 *  and never forms a path. */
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
 *  offsets only. The static rule (no program interpreter, no shared library)
 *  is the packaging check's (scripts/verify-bundled-helper.mjs), as for the
 *  Linux rows above. */
export function hostHelperFileFits(bytes: Uint8Array, row: HostHelperRow): boolean {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const check = row.check
  if (check.kind === 'elf64') return elfFor(b, check.machine)
  if (check.kind === 'elf32-arm-hard-float') return elf32ArmHardFloat(b, check.machine)
  return machoFor(b, check.cpu)
}

/** The helper a machine is given: its row's id and manifest path, its file
 *  here, version, SHA-256, size, and the folder it goes into on the host
 *  (`<version>-<first 12 hex>`). */
export interface BundledHostHelper {
  id: HostRowId
  path: string
  file: string
  version: string
  sha256: string
  size: number
  folder: string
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
  return { state: 'ok', helper: { id: row.id, path: row.path, file, version: entry.version, sha256, size: bytes.length, folder } }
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
 * checks one, in the table's order. A package carries all four (the packaging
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
