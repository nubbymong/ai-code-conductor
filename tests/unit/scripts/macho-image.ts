/**
 * A tiny macOS program (64-bit Mach-O) built in memory, for the tests of the
 * macOS helpers the Windows package carries (scripts/verify-bundled-helper.mjs,
 * scripts/write-helper-manifest.mjs, src/main/remote-helper/manifest.ts). It
 * is never written outside a test's temp folder or run: only the parts the
 * file check reads are real (the 32-byte header and the load commands' cmd and
 * cmdsize words). A universal (fat) file is built from thin ones the way
 * `lipo -create` lays one out.
 */

/** CPU_TYPE_ARM64 and CPU_TYPE_X86_64, as a Mach-O header names them. */
export const MACHO_CPU_ARM64 = 0x0100000c
export const MACHO_CPU_X86_64 = 0x01000007
/** The load commands a thin program here carries: LC_SEGMENT_64 (__PAGEZERO), LC_MAIN, LC_CODE_SIGNATURE. */
export const LC_SEGMENT_64 = 0x19
export const LC_MAIN = 0x80000028
export const LC_CODE_SIGNATURE = 0x1d

export type MachoSpec = {
  /** The CPU type at offset 4: arm64 (the default) or x86-64. */
  cpu?: number
  /** The file type at offset 12: 2, an executable (the default). */
  fileType?: number
  /** Whether the load commands include LC_CODE_SIGNATURE (the default: yes, as `codesign --sign -` leaves it). */
  signed?: boolean
  /** The load commands as [cmd, cmdsize] pairs, in place of the default ones. */
  commands?: Array<[number, number]>
  /** The count written at offset 16, in place of the number of commands. */
  count?: number
  /** The total size written at offset 20, in place of the commands' real total. */
  total?: number
  /** Bytes after the load commands, so two programs can differ in their content. */
  body?: number[]
}

export function buildMacho({ cpu = MACHO_CPU_ARM64, fileType = 2, signed = true, commands, count, total, body = [] }: MachoSpec = {}): Buffer {
  const cmds: Array<[number, number]> = commands ?? [[LC_SEGMENT_64, 72], [LC_MAIN, 24], ...(signed ? [[LC_CODE_SIGNATURE, 16] as [number, number]] : [])]
  // A command's bytes are its stated size, except where a test states a size the walk must refuse.
  const room = cmds.reduce((n, [, size]) => n + Math.max(size, 8), 0)
  // A fixture is small: a stated size meant to overrun belongs in `total` or a modest command, never a huge allocation.
  if (room > 1 << 20) throw new Error(`buildMacho: the commands would need ${room} bytes; state the overrun with a smaller size`)
  const b = Buffer.alloc(32 + room + body.length)
  b.writeUInt32LE(0xfeedfacf, 0)
  b.writeUInt32LE(cpu, 4)
  b.writeUInt32LE(0, 8)
  b.writeUInt32LE(fileType, 12)
  b.writeUInt32LE(count ?? cmds.length, 16)
  b.writeUInt32LE(total ?? cmds.reduce((n, [, size]) => n + size, 0), 20)
  b.writeUInt32LE(0x00200085, 24) // MH_NOUNDEFS | MH_DYLDLINK | MH_TWOLEVEL | MH_PIE
  let at = 32
  for (const [cmd, size] of cmds) {
    b.writeUInt32LE(cmd, at)
    b.writeUInt32LE(size, at + 4)
    at += Math.max(size, 8)
  }
  b.set(body, at)
  return b
}

/** A universal (fat) file holding `thin` programs, as `lipo -create` makes one (big-endian header, 2^14 alignment). */
export function buildFatMacho(thin: Buffer[]): Buffer {
  const align = 1 << 14
  let at = align
  const placed = thin.map((t) => {
    const offset = at
    at += Math.ceil(t.length / align) * align
    return { t, offset }
  })
  const b = Buffer.alloc(at)
  b.writeUInt32BE(0xcafebabe, 0)
  b.writeUInt32BE(thin.length, 4)
  placed.forEach(({ t, offset }, i) => {
    const e = 8 + i * 20
    b.writeUInt32BE(t.readUInt32LE(4), e)
    b.writeUInt32BE(t.readUInt32LE(8), e + 4)
    b.writeUInt32BE(offset, e + 8)
    b.writeUInt32BE(t.length, e + 12)
    b.writeUInt32BE(14, e + 16)
    t.copy(b, offset)
  })
  return b
}
