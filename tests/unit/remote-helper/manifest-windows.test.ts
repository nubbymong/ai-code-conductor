/**
 * 2.1.3-beta.30 (plan lane L1, sections 4.3 C6 and C8, and 4.6; planning #492
 * and #530): the host table's contract for Windows machines, before any
 * Windows row is in it (lane L3, step L3.1, adds the two).
 *
 * - The types name a Windows system and two row ids, `windows-x64` and
 *   `windows-arm64`; the table itself holds the four rows of beta.29, each at
 *   its own path `<id>/aicc-helper`, none with extra files, and no Windows
 *   answer selects a row yet.
 * - bundledHostHelperPaths finds a row's helper file when it is not named
 *   aicc-helper, in a package and in a dev run. hostRow's file and
 *   extraFiles mapping is lane L3.1's to test, through the real rows.
 * - A Windows file is checked by its PE header, read from fixed offsets: a
 *   64-bit program or library (PE32+) whose machine type is the row's (x64
 *   0x8664, arm64 0xAA64). A wrong machine, a short file, a file that is not
 *   PE, an ELF file and a Mach-O file are refused, and the reading agrees
 *   with the packaging check's own (scripts/check-pe-imports.mjs).
 *
 * PURE: byte buffers built in memory (tests/unit/scripts/pe-image.ts); nothing
 * is written or run.
 */
import { describe, it, expect } from 'vitest'
import { join } from 'path'
import {
  HOST_HELPER_ROWS, bundledHostHelperPaths, hostHelperFileFits, hostHelperRow, hostHelperRowById, manifestSha256ForHost,
  type HostHelperRow, type HostRowId, type HostSystem,
} from '../../../src/main/remote-helper/manifest'
import { readImports } from '../../../scripts/check-pe-imports.mjs'
import { buildPe } from '../scripts/pe-image'
import { buildElf } from '../scripts/elf-image'
import { buildMacho, MACHO_CPU_X86_64 } from '../scripts/macho-image'

const X64 = 0x8664
const ARM64 = 0xaa64

/** The two Windows rows as lane L3 is to write them, made here by hand: they are not in the table yet. */
const WIN_X64: HostHelperRow = {
  id: 'windows-x64', os: 'Windows', arches: ['AMD64'], name: 'Windows x64', path: 'windows-x64/aicc-helper.exe',
  dev: 'helper/target/test-windows-x64/aicc-helper.exe', check: { kind: 'pe64', machine: X64 }, vendorCli: true,
  extraFiles: [
    { path: 'windows-x64/conpty/conpty.dll', dev: 'helper/target/test-windows-x64/conpty/conpty.dll' },
    { path: 'windows-x64/conpty/OpenConsole.exe', dev: 'helper/target/test-windows-x64/conpty/OpenConsole.exe' },
  ],
}
const WIN_ARM64: HostHelperRow = {
  ...WIN_X64, id: 'windows-arm64', arches: ['ARM64'], name: 'Windows arm64', path: 'windows-arm64/aicc-helper.exe',
  dev: 'helper/target/test-windows-arm64/aicc-helper.exe', check: { kind: 'pe64', machine: ARM64 },
  extraFiles: [
    { path: 'windows-arm64/conpty/conpty.dll', dev: 'helper/target/test-windows-arm64/conpty/conpty.dll' },
    { path: 'windows-arm64/conpty/OpenConsole.exe', dev: 'helper/target/test-windows-arm64/conpty/OpenConsole.exe' },
  ],
}
const WINDOWS_ROWS = [WIN_X64, WIN_ARM64]

const buf = (u: Uint8Array) => Buffer.from(u.buffer, u.byteOffset, u.byteLength)
/** A 64-bit Windows program (PE32+) for `machine`, as the Rust toolchain builds the helper. */
const program = (machine: number) => buf(buildPe({ machine }).bytes)
/** The same header as a library: the file header's flags say DLL (0x2000). buildPe's PE header is at 0x40. */
function library(machine: number): Buffer {
  const b = Buffer.from(program(machine))
  b.writeUInt16LE(b.readUInt16LE(0x40 + 22) | 0x2000, 0x40 + 22)
  return b
}
/** A copy of `b` with `edit` applied. */
function edited(b: Buffer, edit: (c: Buffer) => void): Buffer {
  const c = Buffer.from(b)
  edit(c)
  return c
}

describe('the types name a Windows system and its two rows; the table holds none of them yet', () => {
  it('a Windows system and both Windows row ids are names the types take', () => {
    const system: HostSystem = 'Windows'
    const ids: HostRowId[] = ['windows-x64', 'windows-arm64']
    expect([system, ...ids]).toEqual(['Windows', 'windows-x64', 'windows-arm64'])
  })

  it('the table is the four rows of 2.1.3-beta.29, each at <id>/aicc-helper, none with extra files', () => {
    expect(HOST_HELPER_ROWS.map((r) => r.id)).toEqual(['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64'])
    for (const row of HOST_HELPER_ROWS) {
      expect(row.path, row.id).toBe(`${row.id}/aicc-helper`)
      expect('extraFiles' in row, row.id).toBe(false)
      expect(Object.keys(row).sort(), row.id).toEqual(['arches', 'check', 'dev', 'id', 'name', 'os', 'path', 'vendorCli'])
    }
  })

  it('no Windows answer selects a row, and no Windows id is a row, until lane L3 adds them', () => {
    for (const arch of ['AMD64', 'ARM64', 'x86', 'x86_64', 'aarch64', 'arm64']) expect(hostHelperRow('Windows', arch), arch).toBeNull()
    for (const id of ['windows-x64', 'windows-arm64']) expect(hostHelperRowById(id), id).toBeNull()
    expect(manifestSha256ForHost({ v: 1, files: [{ path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: 'a'.repeat(64) }] }, { os: 'Windows', arch: 'AMD64' })).toBeNull()
  })
})

describe('bundledHostHelperPaths for a row whose helper file is not named aicc-helper', () => {
  // This covers bundledHostHelperPaths only. hostRow's own `file` and `extraFiles` mapping (the helper
  // at <id>/<file>, each extra file at <id>/<its file>) is NOT tested here: hostRow is not exported, and
  // exporting it would change the export list that manifest-old-names-scan.test.ts pins. Lane L3 (step
  // L3.1) adds the real Windows rows and must test that mapping through them.
  const where = { resourcesPath: join('R', 'resources'), appPath: join('A', 'app') }

  it('in a package the file is under resources/helper at its manifest path; in a dev run it is at its dev place', () => {
    const packaged = bundledHostHelperPaths({ ...where, isPackaged: true }, WIN_X64)
    expect(packaged).toEqual({ manifest: join('R', 'resources', 'helper', 'manifest.json'), file: join('R', 'resources', 'helper', 'windows-x64', 'aicc-helper.exe') })
    const dev = bundledHostHelperPaths({ ...where, isPackaged: false }, WIN_ARM64)
    expect(dev.file).toBe(join('A', 'app', 'helper', 'target', 'test-windows-arm64', 'aicc-helper.exe'))
  })
})

describe('a Windows file is checked by its PE header, read from fixed offsets', () => {
  it('a 64-bit program, and a library with the same header, of the row\'s machine type fit their row', () => {
    expect(hostHelperFileFits(program(X64), WIN_X64)).toBe(true)
    expect(hostHelperFileFits(program(ARM64), WIN_ARM64)).toBe(true)
    expect(hostHelperFileFits(library(X64), WIN_X64)).toBe(true)
    expect(hostHelperFileFits(library(ARM64), WIN_ARM64)).toBe(true)
    // A Uint8Array that is not a Buffer reads the same.
    expect(hostHelperFileFits(buildPe({ machine: ARM64 }).bytes, WIN_ARM64)).toBe(true)
  })

  it('a wrong machine type is refused: the other row\'s, 32-bit x86, 32-bit ARM', () => {
    expect(hostHelperFileFits(program(X64), WIN_ARM64)).toBe(false)
    expect(hostHelperFileFits(program(ARM64), WIN_X64)).toBe(false)
    expect(hostHelperFileFits(library(X64), WIN_ARM64)).toBe(false)
    expect(hostHelperFileFits(library(ARM64), WIN_X64)).toBe(false)
    for (const machine of [0x14c, 0x1c4, 0]) for (const row of WINDOWS_ROWS) expect(hostHelperFileFits(program(machine), row), `${machine.toString(16)} on ${row.id}`).toBe(false)
  })

  it('a 32-bit program (PE32) is refused, even with the row\'s machine type', () => {
    for (const row of WINDOWS_ROWS) {
      expect(hostHelperFileFits(buf(buildPe({ plus: false, machine: row.check.kind === 'pe64' ? row.check.machine : 0 }).bytes), row), row.id).toBe(false)
      expect(hostHelperFileFits(buf(buildPe({ plus: false }).bytes), row), row.id).toBe(false)
    }
  })

  it('a short file is refused wherever it is cut, and never throws', () => {
    const whole = program(X64)
    expect(hostHelperFileFits(whole, WIN_X64)).toBe(true)
    // 0x40: the PE header; +24: the optional header, 240 bytes in PE32+.
    for (const n of [0, 2, 63, 64, 0x40 + 4, 0x40 + 24, 0x40 + 24 + 111, 0x40 + 24 + 239]) expect(hostHelperFileFits(whole.subarray(0, n), WIN_X64), `${n} bytes`).toBe(false)
    expect(hostHelperFileFits(whole.subarray(0, 0x40 + 24 + 240), WIN_X64)).toBe(true)
  })

  it('a PE header offset outside the file, or inside the DOS header, is refused', () => {
    const whole = program(X64)
    for (const at of [0xffffffff, 0xfffffff0, whole.length, whole.length - 25]) {
      expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt32LE(at, 0x3c)), WIN_X64), `offset ${at}`).toBe(false)
    }
    // The same headers moved to offset 8, so all of them read there: refused only because they sit inside the DOS header.
    const inside = edited(whole, (c) => { whole.copy(c, 8, 0x40, 0x40 + 24 + 240); c.writeUInt32LE(8, 0x3c) })
    expect(inside.readUInt32LE(8)).toBe(0x00004550)
    expect(inside.readUInt16LE(8 + 4)).toBe(X64)
    expect(inside.readUInt16LE(8 + 24)).toBe(0x20b)
    expect(hostHelperFileFits(inside, WIN_X64)).toBe(false)
  })

  it('an optional header smaller than PE32+\'s, or one said to run past the end of the file, is refused', () => {
    const whole = program(X64)
    for (const size of [0, 2, 111]) expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt16LE(size, 0x40 + 20)), WIN_X64), `size ${size}`).toBe(false)
    expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt16LE(112, 0x40 + 20)), WIN_X64)).toBe(true)
    expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt16LE(0xffff, 0x40 + 20)), WIN_X64)).toBe(false)
  })

  it('a file that is not PE is refused: no MZ, no PE signature, a DOS program, text', () => {
    const whole = program(X64)
    expect(hostHelperFileFits(edited(whole, (c) => { c[0] = 0x4e }), WIN_X64)).toBe(false)
    expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt32LE(0x00004551, 0x40)), WIN_X64)).toBe(false)
    expect(hostHelperFileFits(edited(whole, (c) => c.writeUInt32LE(0, 0x3c)), WIN_X64)).toBe(false)
    expect(hostHelperFileFits(Buffer.from('MZ is not a header\n'.repeat(40)), WIN_X64)).toBe(false)
  })

  it('ELF and Mach-O files are refused by both Windows rows, and PE files by every row of the table', () => {
    const others = [buildElf({ body: [1] }), buildElf({ machine: 183, body: [2] }), buildMacho({ body: [3] }), buildMacho({ cpu: MACHO_CPU_X86_64, body: [4] })]
    for (const row of WINDOWS_ROWS) for (const [i, b] of others.entries()) expect(hostHelperFileFits(b, row), `file ${i} on ${row.id}`).toBe(false)
    for (const row of HOST_HELPER_ROWS) for (const b of [program(X64), program(ARM64), library(X64), library(ARM64)]) expect(hostHelperFileFits(b, row), row.id).toBe(false)
  })

  it('it agrees with the packaging check\'s reading of the same files (scripts/check-pe-imports.mjs readImports)', () => {
    const files = [program(X64), program(ARM64), library(X64), library(ARM64), program(0x14c), program(0x1c4), buf(buildPe({ plus: false }).bytes), buf(buildPe({ plus: false, machine: X64 }).bytes)]
    for (const [i, b] of files.entries()) {
      const read = readImports(new Uint8Array(b)) as { format: string; machine: number }
      for (const row of WINDOWS_ROWS) {
        const machine = row.check.kind === 'pe64' ? row.check.machine : -1
        expect(hostHelperFileFits(b, row), `file ${i} on ${row.id}`).toBe(read.format === 'PE32+' && read.machine === machine)
      }
    }
  })
})
