#!/usr/bin/env node
// 2.1.3-beta.29 (plan section 5.5, aicc_planning#490): made 32-bit ARM ELF
// files, the negative controls of the 32-bit ARM helper's static check.
//
// The other Linux helper jobs prove their readelf check can fail on the job's
// own glibc debug build. The 32-bit ARM job cannot: on its runner a debug
// build is 64-bit, and a real dynamic ARMv7 build would need a cross compiler
// and armhf libraries. So the controls are made here, by name:
//
//   dynamic     a 32-bit ARM ELF program, EABI version 5, hard-float, with an
//               INTERP header and a NEEDED entry: the check must answer
//               "not static" (status 1)
//   soft-float  a static 32-bit ARM ELF program whose flags say the soft-float
//               ABI: the check must answer "not hard-float" (status 3)
//
// Each is a whole, small ELF file that readelf reads like a real one: a
// 52-byte header, 32-byte program headers (LOAD over the whole file, INTERP,
// DYNAMIC), the interpreter's path, a string table, and 8-byte dynamic
// entries whose string table address the LOAD header maps. It is never run.
// The same builder (elf32Arm) makes the unit suite's 32-bit fixtures
// (tests/unit/scripts/elf-image.ts), and the unit suite feeds these two files
// to the packaging check (scripts/verify-bundled-helper.mjs,
// elf32ArmStaticProblems) and expects the matching refusals, so what each
// control means is pinned without readelf. Node built-ins only.
//
//   node scripts/ci/elf32-arm-fixture.mjs <dynamic|soft-float> <file>
import { writeFileSync } from 'node:fs'
import { isEntryPoint } from '../check-pe-imports.mjs'

/** e_machine for 32-bit ARM. */
export const EM_ARM = 40
/** The ARM EABI version 5 mark: the flags word's top byte. */
export const EF_ARM_EABI_VER5 = 0x05000000
/** The flags word's hard-float and soft-float ABI bits. */
export const EF_ARM_ABI_FLOAT_HARD = 0x400
export const EF_ARM_ABI_FLOAT_SOFT = 0x200
/** What a hard-float ARMv7 build of Rust's armv7-unknown-linux-musleabihf target says. */
export const HARD_FLOAT_FLAGS = EF_ARM_EABI_VER5 | EF_ARM_ABI_FLOAT_HARD
export const SOFT_FLOAT_FLAGS = EF_ARM_EABI_VER5 | EF_ARM_ABI_FLOAT_SOFT

const PT_LOAD = 1
const PT_DYNAMIC = 2
const PT_INTERP = 3
const DT_NULL = 0
const DT_NEEDED = 1
const DT_STRTAB = 5
const DT_STRSZ = 10
const DT_FLAGS_1 = 0x6ffffffb
const DF_1_PIE = 0x08000000
const EHSIZE = 52
const PHENT = 32
/** Where the LOAD header maps the file's first byte. */
const BASE = 0x10000
const INTERP = '/lib/ld-linux-armhf.so.3'
const LIBRARY = 'libc.so.6'

/**
 * A 32-bit little-endian ELF file for `machine` (ARM unless named) with the
 * flags word `flags` (EABI version 5, hard-float, unless named): a LOAD header
 * over the whole file, an INTERP header when `interp`, a DYNAMIC header unless
 * `dynamic` is false (a static-pie program has one, with no NEEDED entry), and
 * a NEEDED entry in it when `needed`. `body` is put after the headers, so two
 * files can differ in their content. Returns the bytes.
 */
export function elf32Arm({ machine = EM_ARM, flags = HARD_FLOAT_FLAGS, interp = false, dynamic = true, needed = false, body = [] } = {}) {
  const types = [PT_LOAD, ...(interp ? [PT_INTERP] : []), ...(dynamic ? [PT_DYNAMIC] : [])]
  const interpAt = EHSIZE + types.length * PHENT
  const interpText = interp ? Buffer.from(`${INTERP}\0`, 'latin1') : Buffer.alloc(0)
  const strAt = interpAt + interpText.length
  const strText = needed ? Buffer.from(`\0${LIBRARY}\0`, 'latin1') : Buffer.alloc(0)
  const dynAt = Math.ceil((strAt + strText.length) / 4) * 4
  const entries = dynamic
    ? [...(needed ? [[DT_NEEDED, 1], [DT_STRTAB, BASE + strAt], [DT_STRSZ, strText.length]] : []), [DT_FLAGS_1, DF_1_PIE], [DT_NULL, 0]]
    : []
  const dynSize = entries.length * 8
  const bodyAt = dynAt + dynSize
  const b = Buffer.alloc(bodyAt + body.length)
  // The header: magic, class 1 (32-bit), data 1 (little-endian), version 1.
  b.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1], 0)
  b.writeUInt16LE(3, 16) // e_type: ET_DYN, as a static-pie program is
  b.writeUInt16LE(machine, 18)
  b.writeUInt32LE(1, 20) // e_version
  b.writeUInt32LE(BASE + bodyAt, 24) // e_entry
  b.writeUInt32LE(EHSIZE, 28) // e_phoff
  b.writeUInt32LE(0, 32) // e_shoff: no section headers
  b.writeUInt32LE(flags >>> 0, 36) // e_flags
  b.writeUInt16LE(EHSIZE, 40) // e_ehsize
  b.writeUInt16LE(PHENT, 42) // e_phentsize
  b.writeUInt16LE(types.length, 44) // e_phnum
  b.writeUInt16LE(40, 46) // e_shentsize
  b.writeUInt16LE(0, 48) // e_shnum
  b.writeUInt16LE(0, 50) // e_shstrndx
  // The program headers: type, offset, vaddr, paddr, filesz, memsz, flags, align.
  types.forEach((type, i) => {
    const at = EHSIZE + i * PHENT
    const [offset, size, perm, align] =
      type === PT_LOAD ? [0, b.length, 5, 0x1000] : type === PT_INTERP ? [interpAt, interpText.length, 4, 1] : [dynAt, dynSize, 6, 4]
    b.writeUInt32LE(type, at)
    b.writeUInt32LE(offset, at + 4)
    b.writeUInt32LE(BASE + offset, at + 8)
    b.writeUInt32LE(BASE + offset, at + 12)
    b.writeUInt32LE(size, at + 16)
    b.writeUInt32LE(size, at + 20)
    b.writeUInt32LE(perm, at + 24)
    b.writeUInt32LE(align, at + 28)
  })
  interpText.copy(b, interpAt)
  strText.copy(b, strAt)
  entries.forEach(([tag, value], i) => {
    b.writeInt32LE(tag | 0, dynAt + i * 8)
    b.writeUInt32LE(value >>> 0, dynAt + i * 8 + 4)
  })
  b.set(body, bodyAt)
  return b
}

/** The controls, by the name the job gives. */
export const FIXTURES = Object.freeze({
  dynamic: () => elf32Arm({ interp: true, needed: true }),
  'soft-float': () => elf32Arm({ flags: SOFT_FLOAT_FLAGS }),
})

/** Writes the named control to the named file. Exit 0 when written, 2 when it is not asked for right. */
export function main(argv = process.argv, write = writeFileSync, log = console.log, error = console.error) {
  const args = argv.slice(2)
  const [name, file] = args
  if (args.length !== 2 || !Object.hasOwn(FIXTURES, name) || !file) {
    error(`[elf32-arm-fixture] FAIL: it takes one of ${Object.keys(FIXTURES).join(', ')} and a file to write, not ${JSON.stringify(args)}`)
    return 2
  }
  const bytes = FIXTURES[name]()
  write(file, bytes)
  log(`[elf32-arm-fixture] ${file}: the ${name} control, ${bytes.length} bytes`)
  return 0
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = main()
