import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
// Plain ESM with main() behind an entry-point check: importing it runs nothing.
import {
  bundledHelperProblems,
  cargoVersion,
  elfStaticProblems,
  expectedEntries,
  findResourcesDirs,
  helperExeName,
  LINUX_ARM64_HELPER,
  LINUX_ARM64_HELPER_SOURCE,
  LINUX_HELPER,
  LINUX_HELPER_SOURCE,
  LINUX_HELPERS,
  makeManifest,
  MANIFEST,
  MANIFEST_SOURCE,
  manifestProblems,
  manifestText,
  sha256Hex,
} from '../../../scripts/verify-bundled-helper.mjs'
import { helperManifest, hostHelperManifest } from '../../../scripts/write-helper-manifest.mjs'
import {
  DARWIN_ARM64_HELPER, DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER, DARWIN_X64_HELPER_SOURCE, elf32ArmStaticProblems, HOST_HELPERS, hostFileProblems, LINUX_ARMV7_HELPER, LINUX_ARMV7_HELPER_SOURCE, machoProblems,
} from '../../../scripts/verify-bundled-helper.mjs'
import { main as fixtureMain } from '../../../scripts/ci/elf32-arm-fixture.mjs'
import { buildFatMacho, buildMacho, LC_CODE_SIGNATURE, LC_MAIN, LC_SEGMENT_64, MACHO_CPU_ARM64, MACHO_CPU_X86_64 } from './macho-image'
import { buildPe, STATIC_HELPER, TODAYS_HELPER } from './pe-image'
import { buildElf, buildElf32Arm, ELF32_ARM_CONTROLS, HARD_FLOAT_FLAGS, SOFT_FLOAT_FLAGS } from './elf-image'
import { escapeRegExp } from '../../helpers/escape-regexp'

// The packaging check that the installer carries the session helper
// (2.1.3-beta.6, plan section B), and on Windows that the packaged copy
// carries its own C runtime (2.1.3-beta.8 section C4). From 2.1.3-beta.17
// (A1, remote step 1) the Windows package also carries the static Linux
// helper and its manifest; from 2.1.3-beta.19 (section 1.3, aicc_planning#438)
// two of them, x86-64 and arm64, each checked for its own machine. It is
// handed a fake folder and a fake `version` run, so nothing starts here.

const ROOT = resolve(__dirname, '../../..')
const RES = join('dist', 'win-unpacked', 'resources')
const MZ = Buffer.from('MZ\x90\x00')
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46])
const MACHO = Buffer.from([0xcf, 0xfa, 0xed, 0xfe])
/** A Windows helper that carries its own C runtime, and today's that does not (pe-image.ts). */
const WIN_STATIC = Buffer.from(buildPe({ imports: STATIC_HELPER }).bytes)
const WIN_TODAY = Buffer.from(buildPe({ imports: TODAYS_HELPER }).bytes)
/** A static-pie x86-64 program, as Rust's musl target links it (elf-image.ts). */
const LINUX_STATIC = buildElf({ body: [1, 2, 3, 4] })
/** A static-pie AArch64 program, as Rust's aarch64 musl target links it. */
const ARM_STATIC = buildElf({ machine: 183, body: [5, 6, 7, 8] })
/** A static ARMv7 hard-float program, and the two thin signed macOS programs (2.1.3-beta.29). */
const ARMV7_STATIC = buildElf32Arm({ body: [9, 10, 11, 12] })
const MACOS_ARM64 = buildMacho({ body: [13, 14, 15, 16] })
const MACOS_X64 = buildMacho({ cpu: MACHO_CPU_X86_64, body: [17, 18, 19, 20] })

function fakeFs(files: Record<string, Buffer>) {
  return {
    list: (dir: string) => {
      const prefix = `${dir}${dir.includes('\\') ? '\\' : '/'}`
      const inside = Object.keys(files).filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length).split(/[\\/]/)[0])
      return inside.length === 0 && !(dir in files) ? null : [...new Set(inside)]
    },
    size: (file: string) => files[file]?.length ?? 0,
    head: (file: string, n: number) => (files[file] ?? Buffer.alloc(0)).subarray(0, n),
    read: vi.fn((file: string) => files[file] ?? Buffer.alloc(0)),
  }
}

function check(platform: 'win32' | 'darwin' | 'linux', files: Record<string, Buffer>, said: string | (() => string) = 'aicc-helper 0.1.0\n') {
  const version = vi.fn(typeof said === 'function' ? said : () => said)
  const fs = fakeFs(files)
  const problems = bundledHelperProblems(RES, { platform, expectedVersion: '0.1.0', fs, version })
  return { problems, version, read: fs.read }
}

const exe = (platform: 'win32' | 'darwin' | 'linux') => join(RES, 'helper', helperExeName(platform))
const linuxHelper = join(RES, 'helper', 'linux-x64', 'aicc-helper')
const linuxFolder = join(RES, 'helper', 'linux-x64')
const armHelper = join(RES, 'helper', 'linux-arm64', 'aicc-helper')
const armFolder = join(RES, 'helper', 'linux-arm64')
const armv7Helper = join(RES, 'helper', 'linux-armv7', 'aicc-helper')
const armv7Folder = join(RES, 'helper', 'linux-armv7')
const macArmHelper = join(RES, 'helper', 'darwin-arm64', 'aicc-helper')
const macArmFolder = join(RES, 'helper', 'darwin-arm64')
const macX64Helper = join(RES, 'helper', 'darwin-x64', 'aicc-helper')
const macX64Folder = join(RES, 'helper', 'darwin-x64')
const manifestFile = join(RES, 'helper', 'manifest.json')

/** The three host helpers added in 2.1.3-beta.29, by the name windowsPackage takes. */
type Newer = { armv7?: Buffer; macArm?: Buffer; macX64?: Buffer }

/** The manifest for the five host helpers' bytes, as the writer writes it (each of the newer three as packaged unless named). */
const manifestFor = (x64: Buffer, arm: Buffer = ARM_STATIC, version = '0.1.0', newer: Newer = {}) => Buffer.from(manifestText(makeManifest({
  version,
  sha256: {
    [LINUX_HELPER]: sha256Hex(x64), [LINUX_ARM64_HELPER]: sha256Hex(arm), [LINUX_ARMV7_HELPER]: sha256Hex(newer.armv7 ?? ARMV7_STATIC),
    [DARWIN_ARM64_HELPER]: sha256Hex(newer.macArm ?? MACOS_ARM64), [DARWIN_X64_HELPER]: sha256Hex(newer.macX64 ?? MACOS_X64),
  },
})))

/** A whole Windows package: the helper, the five host helpers and their manifest, each as given (null: not there). */
function windowsPackage(over: { exe?: Buffer; linux?: Buffer | null; arm?: Buffer | null; armv7?: Buffer | null; macArm?: Buffer | null; macX64?: Buffer | null; manifest?: Buffer | null; more?: Record<string, Buffer> } = {}) {
  const pick = (b: Buffer | null | undefined, packaged: Buffer) => (b === undefined ? packaged : b)
  const linux = pick(over.linux, LINUX_STATIC)
  const arm = pick(over.arm, ARM_STATIC)
  const armv7 = pick(over.armv7, ARMV7_STATIC)
  const macArm = pick(over.macArm, MACOS_ARM64)
  const macX64 = pick(over.macX64, MACOS_X64)
  const files: Record<string, Buffer> = { [exe('win32')]: over.exe ?? WIN_STATIC }
  for (const [file, bytes] of [[linuxHelper, linux], [armHelper, arm], [armv7Helper, armv7], [macArmHelper, macArm], [macX64Helper, macX64]] as const) if (bytes !== null) files[file] = bytes
  const newer = { armv7: armv7 ?? undefined, macArm: macArm ?? undefined, macX64: macX64 ?? undefined }
  const manifest = over.manifest === undefined ? manifestFor(linux ?? LINUX_STATIC, arm ?? ARM_STATIC, '0.1.0', newer) : over.manifest
  if (manifest !== null) files[manifestFile] = manifest
  return { ...files, ...(over.more ?? {}) }
}

describe('verify-bundled-helper: the installer carries the session helper', () => {
  it('the right program for each OS, saying the version helper/Cargo.toml names, passes (Windows with the Linux helper and its manifest)', () => {
    for (const [platform, files] of [
      ['win32', windowsPackage()],
      ['linux', { [exe('linux')]: Buffer.concat([ELF, Buffer.alloc(100)]) }],
      ['darwin', { [exe('darwin')]: Buffer.concat([MACHO, Buffer.alloc(100)]) }],
    ] as const) {
      const { problems, version, read } = check(platform, files)
      expect(problems, platform).toEqual([])
      expect(version).toHaveBeenCalledWith(exe(platform))
      // Only the Windows package's files are read whole: its helper's imports,
      // the five host helpers and the manifest. The others are not PE images.
      if (platform === 'win32') expect(read.mock.calls.map((c) => c[0]).sort()).toEqual([exe('win32'), linuxHelper, armHelper, armv7Helper, macArmHelper, macX64Helper, manifestFile].sort())
      else expect(read).not.toHaveBeenCalled()
    }
    expect(helperExeName('win32')).toBe('aicc-helper.exe')
    expect(helperExeName('linux')).toBe('aicc-helper')
    expect(expectedEntries('win32')).toEqual(['aicc-helper.exe', 'linux-x64', 'linux-arm64', 'linux-armv7', 'darwin-arm64', 'darwin-x64', 'manifest.json'])
    expect(expectedEntries('linux')).toEqual(['aicc-helper'])
    expect(expectedEntries('darwin')).toEqual(['aicc-helper'])
  })

  it('no helper folder, or no helper in it, fails', () => {
    expect(check('win32', {}).problems).toEqual([`${join(RES, 'helper')} is missing`])
    const { problems, version } = check('win32', { [join(RES, 'helper', 'something.txt')]: Buffer.from('x') })
    expect(problems).toEqual([
      `${join(RES, 'helper')} holds more than the helper: something.txt`,
      `${exe('win32')} is missing`,
    ])
    expect(version).not.toHaveBeenCalled()
  })

  it('anything else in the folder fails, the program is not run', () => {
    const { problems, version } = check('win32', windowsPackage({ more: { [join(RES, 'helper', 'aicc-fake-cli.exe')]: MZ } }))
    expect(problems).toEqual([`${join(RES, 'helper')} holds more than the helper: aicc-fake-cli.exe`])
    expect(version).not.toHaveBeenCalled()
    // The Linux helper's folder and the manifest belong only to the Windows package.
    for (const platform of ['linux', 'darwin'] as const) {
      const more = check(platform, { [exe(platform)]: platform === 'linux' ? ELF : MACHO, [join(RES, 'helper', 'linux-x64', 'aicc-helper')]: LINUX_STATIC, [join(RES, 'helper', 'manifest.json')]: Buffer.from('{}') })
      expect(more.problems, platform).toEqual([`${join(RES, 'helper')} holds more than the helper: linux-x64, manifest.json`])
    }
  })

  it('an empty file, or a program for another OS, fails before it is run', () => {
    expect(check('win32', windowsPackage({ exe: Buffer.alloc(0) })).problems).toEqual([`${exe('win32')} is empty or not a file`])
    for (const [platform, wrong] of [['win32', ELF], ['linux', MZ], ['darwin', ELF]] as const) {
      const { problems, version } = check(platform, platform === 'win32' ? windowsPackage({ exe: wrong }) : { [exe(platform)]: wrong })
      expect(problems, platform).toEqual([`${exe(platform)} is not a program for ${platform}`])
      expect(version).not.toHaveBeenCalled()
    }
  })

  it('another version, or a version run that fails, fails', () => {
    expect(check('linux', { [exe('linux')]: ELF }, 'aicc-helper 0.0.9\n').problems).toEqual([`${exe('linux')} says "aicc-helper 0.0.9", not "aicc-helper 0.1.0"`])
    expect(check('linux', { [exe('linux')]: ELF }, () => { throw new Error('exit 1') }).problems).toEqual([`${exe('linux')} version did not run: exit 1`])
  })

  it('a packaged Windows helper that imports a C runtime DLL fails before it is run (the signed copy that ships is checked)', () => {
    const { problems, version } = check('win32', windowsPackage({ exe: WIN_TODAY }))
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(new RegExp(`^${escapeRegExp(exe('win32'))} does not carry its own C runtime: it imports VCRUNTIME140\\.dll, api-ms-win-crt-runtime-l1-1-0\\.dll, `))
    expect(problems[0]).toContain("Windows cannot start it on a PC without Microsoft's Visual C++ runtime.")
    expect(version).not.toHaveBeenCalled()
    const one = check('win32', windowsPackage({ exe: Buffer.from(buildPe({ imports: ['kernel32.dll', 'VCRUNTIME140.dll'] }).bytes) }))
    expect(one.problems).toEqual([`${exe('win32')} does not carry its own C runtime: it imports VCRUNTIME140.dll. Windows cannot start it on a PC without Microsoft's Visual C++ runtime. All its imports: kernel32.dll, VCRUNTIME140.dll.`])
  })

  it('a packaged Windows helper that names no DLL, is not x64, or cannot be read as a program fails before it is run', () => {
    const none = check('win32', windowsPackage({ exe: Buffer.from(buildPe().bytes) }))
    expect(none.problems).toEqual([`${exe('win32')} names no imported DLL, so this check would prove nothing about it.`])
    expect(none.version).not.toHaveBeenCalled()
    const x86 = check('win32', windowsPackage({ exe: Buffer.from(buildPe({ plus: false, imports: STATIC_HELPER }).bytes) }))
    expect(x86.problems).toEqual([`${exe('win32')} is built for x86, not x64: the Windows installer ships an x64 helper only (package.json build.win.target).`])
    expect(x86.version).not.toHaveBeenCalled()
    // MZ and nothing behind it: the magic check passes, the import table cannot be read.
    const bare = check('win32', windowsPackage({ exe: Buffer.concat([MZ, Buffer.alloc(100)]) }))
    expect(bare.problems).toEqual([`${exe('win32')} cannot be read as a Windows program: no PE signature at offset 0`])
    expect(bare.version).not.toHaveBeenCalled()
  })

  it('runs main() whenever node is started with it, by any path (a junction included)', () => {
    const src = readFileSync(join(ROOT, 'scripts', 'verify-bundled-helper.mjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/\nif \(isEntryPoint\(process\.argv\[1\], import\.meta\.url\)\) main\(\)\n?$/)
    expect(src).not.toContain('resolve(process.argv[1]) === fileURLToPath(import.meta.url)')
    const writer = readFileSync(join(ROOT, 'scripts', 'write-helper-manifest.mjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(writer).toMatch(/\nif \(isEntryPoint\(process\.argv\[1\], import\.meta\.url\)\) process\.exitCode = main\(\)\n?$/)
  })

  it('reads the version from helper/Cargo.toml\'s package section', () => {
    expect(cargoVersion('[package]\nname = "aicc-helper"\nversion = "1.2.3"\n\n[dependencies]\nx = "=0.1.0"\n')).toBe('1.2.3')
    expect(cargoVersion('[dependencies]\nversion = "9.9.9"\n')).toBeNull()
    expect(cargoVersion(readFileSync(join(ROOT, 'helper', 'Cargo.toml'), 'utf8'))).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('finds every packaged resources folder: the parent of each app.asar.unpacked', () => {
    const dir = mkdtempSync(join(tmpdir(), 'aicc-verify-helper-'))
    try {
      mkdirSync(join(dir, 'win-unpacked', 'resources', 'app.asar.unpacked'), { recursive: true })
      mkdirSync(join(dir, 'mac-arm64', 'App.app', 'Contents', 'Resources', 'app.asar.unpacked'), { recursive: true })
      writeFileSync(join(dir, 'latest.yml'), 'x')
      expect(findResourcesDirs(dir).sort()).toEqual([
        join(dir, 'mac-arm64', 'App.app', 'Contents', 'Resources'),
        join(dir, 'win-unpacked', 'resources'),
      ].sort())
      expect(findResourcesDirs(join(dir, 'nothing-here'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('verify-bundled-helper: the Windows package carries the static Linux helper and its manifest (2.1.3-beta.17)', () => {
  it('the paths are the ones the app reads and the release job writes', () => {
    expect(LINUX_HELPER).toBe('linux-x64/aicc-helper')
    expect(LINUX_ARM64_HELPER).toBe('linux-arm64/aicc-helper')
    expect(MANIFEST).toBe('manifest.json')
    expect(LINUX_HELPER_SOURCE).toBe('helper/target/helper-linux-musl/aicc-helper')
    expect(LINUX_ARM64_HELPER_SOURCE).toBe('helper/target/helper-linux-musl-arm64/aicc-helper')
    expect(MANIFEST_SOURCE).toBe('helper/target/helper-manifest/manifest.json')
    // The table, in the manifest's order, each for its own ELF machine (x86-64 62, AArch64 183).
    expect(LINUX_HELPERS).toEqual([
      { path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, machine: 62 },
      { path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, machine: 183 },
    ])
  })

  it('no Linux helper, or more beside it, fails, and the Windows helper is not run', () => {
    const missing = check('win32', windowsPackage({ linux: null, manifest: manifestFor(LINUX_STATIC) }))
    expect(missing.problems).toEqual([`${linuxFolder} is missing: the Windows package carries the static x86-64 Linux helper there`])
    expect(missing.version).not.toHaveBeenCalled()
    const crowded = check('win32', windowsPackage({ more: { [join(linuxFolder, 'aicc-fake-cli')]: LINUX_STATIC } }))
    expect(crowded.problems).toEqual([`${linuxFolder} holds more than the Linux helper: aicc-fake-cli`])
    expect(crowded.version).not.toHaveBeenCalled()
    const empty = check('win32', windowsPackage({ linux: Buffer.alloc(0) }))
    expect(empty.problems).toEqual([`${linuxHelper} is empty or not a file`])
  })

  it('a Linux helper that is not a static x86-64 program fails, and the Windows helper is not run', () => {
    for (const [wrong, why] of [
      [buildElf({ needed: true }), 'names a shared library (a NEEDED entry), so it is not static'],
      [buildElf({ interp: true }), 'names a program interpreter (an INTERP header), so it is not static'],
      [buildElf({ machine: 183 }), 'is built for ELF machine 183, not x86-64 (62)'],
      [Buffer.concat([MZ, Buffer.alloc(100)]), 'is not an ELF file'],
    ] as const) {
      const { problems, version } = check('win32', windowsPackage({ linux: wrong }))
      expect(problems, why).toEqual([`${linuxHelper} ${why}`])
      expect(version).not.toHaveBeenCalled()
    }
  })

  it('a package without the arm64 helper, or with one that is not a static AArch64 program, fails, and the Windows helper is not run (2.1.3-beta.19)', () => {
    const missing = check('win32', windowsPackage({ arm: null, manifest: manifestFor(LINUX_STATIC) }))
    expect(missing.problems).toEqual([`${armFolder} is missing: the Windows package carries the static AArch64 Linux helper there`])
    expect(missing.version).not.toHaveBeenCalled()
    // Without either: both are named.
    const neither = check('win32', windowsPackage({ linux: null, arm: null, manifest: manifestFor(LINUX_STATIC) }))
    expect(neither.problems).toEqual([
      `${linuxFolder} is missing: the Windows package carries the static x86-64 Linux helper there`,
      `${armFolder} is missing: the Windows package carries the static AArch64 Linux helper there`,
    ])
    const crowded = check('win32', windowsPackage({ more: { [join(armFolder, 'aicc-fake-cli')]: ARM_STATIC } }))
    expect(crowded.problems).toEqual([`${armFolder} holds more than the Linux helper: aicc-fake-cli`])
    for (const [wrong, why] of [
      [LINUX_STATIC, 'is built for ELF machine 62, not AArch64 (183)'],
      [buildElf({ machine: 183, needed: true }), 'names a shared library (a NEEDED entry), so it is not static'],
      [buildElf({ machine: 183, interp: true }), 'names a program interpreter (an INTERP header), so it is not static'],
      [buildElf({ machine: 183, cls: 1 }), 'is not a 64-bit ELF file'],
    ] as const) {
      const { problems, version } = check('win32', windowsPackage({ arm: wrong }))
      expect(problems, why).toEqual([`${armHelper} ${why}`])
      expect(version).not.toHaveBeenCalled()
    }
    // The two files swapped: each is refused in the other's place.
    const swapped = check('win32', windowsPackage({ linux: ARM_STATIC, arm: LINUX_STATIC }))
    expect(swapped.problems).toEqual([`${linuxHelper} is built for ELF machine 183, not x86-64 (62)`, `${armHelper} is built for ELF machine 62, not AArch64 (183)`])
  })

  it('a manifest that is missing, holds another hash, or names the Windows helper fails, and the Windows helper is not run', () => {
    const none = check('win32', windowsPackage({ manifest: null }))
    expect(none.problems).toEqual([`${manifestFile} is missing or empty`])
    expect(none.version).not.toHaveBeenCalled()
    // The hash of another Linux helper: the packaged one is not the one the manifest names.
    const other = buildElf({ body: [9, 9, 9, 9] })
    const wrongHash = check('win32', windowsPackage({ manifest: manifestFor(other) }))
    expect(wrongHash.problems).toEqual([`${manifestFile} its entry 1 says sha256 ${sha256Hex(other)}, but the packaged linux-x64/aicc-helper's is ${sha256Hex(LINUX_STATIC)}`])
    const otherArm = buildElf({ machine: 183, body: [8, 8] })
    const wrongArm = check('win32', windowsPackage({ manifest: manifestFor(LINUX_STATIC, otherArm) }))
    expect(wrongArm.problems).toEqual([`${manifestFile} its entry 2 says sha256 ${sha256Hex(otherArm)}, but the packaged linux-arm64/aicc-helper's is ${sha256Hex(ARM_STATIC)}`])
    expect(wrongArm.version).not.toHaveBeenCalled()
    expect(wrongHash.version).not.toHaveBeenCalled()
    const winListed = { v: 1, files: [{ path: 'aicc-helper.exe', version: '0.1.0', sha256: sha256Hex(WIN_STATIC) }] }
    const named = check('win32', windowsPackage({ manifest: Buffer.from(JSON.stringify(winListed)) }))
    expect(named.problems).toHaveLength(1)
    expect(named.problems[0]).toMatch(/lists the Windows helper, which electron-builder signs in the package after the manifest is written/)
    expect(named.version).not.toHaveBeenCalled()
  })

  it('reads a static-pie program, a fully static one and a dynamic one as the Helper job\'s readelf check does', () => {
    expect(elfStaticProblems(buildElf())).toEqual([])
    expect(elfStaticProblems(buildElf({ dynamic: false }))).toEqual([])
    expect(elfStaticProblems(buildElf({ needed: true }))).toEqual(['names a shared library (a NEEDED entry), so it is not static'])
    expect(elfStaticProblems(buildElf({ interp: true, needed: true }))).toEqual(['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static'])
    expect(elfStaticProblems(buildElf({ cls: 1 }))).toEqual(['is not a 64-bit ELF file'])
    expect(elfStaticProblems(buildElf({ machine: 183 }))).toEqual(['is built for ELF machine 183, not x86-64 (62)'])
    // For the arm64 helper the machine is AArch64 (183), and the same rules hold.
    expect(elfStaticProblems(ARM_STATIC, 183)).toEqual([])
    expect(elfStaticProblems(buildElf({ machine: 183, dynamic: false }), 183)).toEqual([])
    expect(elfStaticProblems(LINUX_STATIC, 183)).toEqual(['is built for ELF machine 62, not AArch64 (183)'])
    expect(elfStaticProblems(buildElf({ machine: 183, needed: true }), 183)).toEqual(['names a shared library (a NEEDED entry), so it is not static'])
    expect(elfStaticProblems(buildElf({ machine: 183, interp: true }), 183)).toEqual(['names a program interpreter (an INTERP header), so it is not static'])
    expect(elfStaticProblems(Buffer.from('not a program at all, but long enough to read a header from it............'))).toEqual(['is not an ELF file'])
    // Program headers that run past the end of the file.
    expect(elfStaticProblems(buildElf().subarray(0, 100))).toEqual(['has no program headers that can be read'])
  })

  it('the manifest is exactly {v: 1, files: [{path, version, sha256}, ...]}: the five host helpers in the table\'s order; four, six or another order fail', () => {
    const x = sha256Hex(LINUX_STATIC)
    const a = sha256Hex(ARM_STATIC)
    const r = sha256Hex(ARMV7_STATIC)
    const m = sha256Hex(MACOS_ARM64)
    const i = sha256Hex(MACOS_X64)
    const sha256 = { [LINUX_HELPER]: x, [LINUX_ARM64_HELPER]: a, [LINUX_ARMV7_HELPER]: r, [DARWIN_ARM64_HELPER]: m, [DARWIN_X64_HELPER]: i }
    const entry = (path: string, sha: string) => ({ path, version: '0.1.0', sha256: sha })
    const one = entry('linux-x64/aicc-helper', x)
    const two = entry('linux-arm64/aicc-helper', a)
    const three = entry('linux-armv7/aicc-helper', r)
    const four = entry('darwin-arm64/aicc-helper', m)
    const five = entry('darwin-x64/aicc-helper', i)
    const all = [one, two, three, four, five]
    const good = { v: 1, files: all }
    const problems = (mf: unknown) => manifestProblems(typeof mf === 'string' ? mf : JSON.stringify(mf), { expectedVersion: '0.1.0', sha256 })
    expect(problems(good)).toEqual([])
    expect(makeManifest({ version: '0.1.0', sha256 })).toEqual(good)
    // A hash given for a path the table does not have is never listed; the order is the table's.
    expect(makeManifest({ version: '0.1.0', sha256: { [DARWIN_X64_HELPER]: i, 'linux-armv6/aicc-helper': x, [LINUX_ARMV7_HELPER]: r, [LINUX_HELPER]: x, [DARWIN_ARM64_HELPER]: m, [LINUX_ARM64_HELPER]: a, 'freebsd-x64/aicc-helper': x } })).toEqual(good)
    expect(makeManifest({ version: '0.1.0', sha256: { [DARWIN_ARM64_HELPER]: m, [LINUX_HELPER]: x } })).toEqual({ v: 1, files: [one, four] })
    expect(manifestText(good)).toBe(`${JSON.stringify(good, null, 2)}\n`)
    expect(problems('not json')).toEqual(['is not JSON'])
    expect(problems([good])).toEqual(['is not a JSON object'])
    expect(problems({ ...good, extra: 1 })).toEqual(['has the fields extra, files, v, not exactly v and files'])
    expect(problems({ ...good, v: 2 })).toEqual(['is version 2, not 1'])
    expect(problems({ v: 1, files: {} })).toEqual(['files is not a list'])
    const count = (n: number) => [`lists ${n} files, not exactly 5 (the host helpers linux-x64/aicc-helper, linux-arm64/aicc-helper, linux-armv7/aicc-helper, darwin-arm64/aicc-helper, darwin-x64/aicc-helper, in that order)`]
    expect(problems({ v: 1, files: [] })).toEqual(count(0))
    // Four: a package's manifest without any one of the five fails.
    for (let k = 0; k < all.length; k++) expect(problems({ v: 1, files: all.filter((_, j) => j !== k) }), all[k].path).toEqual(count(4))
    // The two Linux files alone (a package's manifest before 2.1.3-beta.29) fail.
    expect(problems({ v: 1, files: [one, two] })).toEqual(count(2))
    // Six: a sixth row, or one of the five listed twice.
    expect(problems({ v: 1, files: [...all, entry('linux-armv6/aicc-helper', x)] })).toEqual(count(6))
    expect(problems({ v: 1, files: [...all, five] })).toEqual(count(6))
    expect(problems({ v: 1, files: [{ path: 'linux-x64/aicc-helper', version: '0.1.0' }, two, three, four, five] })).toEqual(['its entry 1 has the fields path, version, not exactly path, version and sha256'])
    expect(problems({ v: 1, files: [{ ...one, path: 'aicc-helper' }, two, three, four, five] })).toEqual(['its entry 1 names "aicc-helper", not linux-x64/aicc-helper'])
    // In another order, each entry is refused in the other's place.
    expect(problems({ v: 1, files: [two, one, three, four, five] })).toEqual(['its entry 1 names "linux-arm64/aicc-helper", not linux-x64/aicc-helper', 'its entry 2 names "linux-x64/aicc-helper", not linux-arm64/aicc-helper'])
    expect(problems({ v: 1, files: [one, two, three, five, four] })).toEqual(['its entry 4 names "darwin-x64/aicc-helper", not darwin-arm64/aicc-helper', 'its entry 5 names "darwin-arm64/aicc-helper", not darwin-x64/aicc-helper'])
    expect(problems({ v: 1, files: [one, two, four, three, five] })).toEqual(['its entry 3 names "darwin-arm64/aicc-helper", not linux-armv7/aicc-helper', 'its entry 4 names "linux-armv7/aicc-helper", not darwin-arm64/aicc-helper'])
    expect(problems({ v: 1, files: [...all].reverse() })).toEqual([
      'its entry 1 names "darwin-x64/aicc-helper", not linux-x64/aicc-helper',
      'its entry 2 names "darwin-arm64/aicc-helper", not linux-arm64/aicc-helper',
      'its entry 4 names "linux-arm64/aicc-helper", not darwin-arm64/aicc-helper',
      'its entry 5 names "linux-x64/aicc-helper", not darwin-x64/aicc-helper',
    ])
    expect(problems({ v: 1, files: [one, { ...two, version: '0.0.9' }, three, four, five] })).toEqual(['its entry 2 says version "0.0.9", not 0.1.0'])
    expect(problems({ v: 1, files: [one, two, three, { ...four, sha256: m.toUpperCase() }, five] })).toEqual(['its entry 4 has a sha256 that is not 64 lower-case hex characters'])
    expect(problems({ v: 1, files: [{ ...one, sha256: '0'.repeat(64) }, two, three, four, five] })).toEqual([`its entry 1 says sha256 ${'0'.repeat(64)}, but the packaged linux-x64/aicc-helper's is ${x}`])
    // The arm64 entry holding the x86-64 file's hash, and the Intel Mac entry holding the x86-64 Linux file's (one file in two places), fail.
    expect(problems({ v: 1, files: [one, { ...two, sha256: x }, three, four, five] })).toEqual([`its entry 2 says sha256 ${x}, but the packaged linux-arm64/aicc-helper's is ${a}`])
    expect(problems({ v: 1, files: [one, two, three, four, { ...five, sha256: x }] })).toEqual([`its entry 5 says sha256 ${x}, but the packaged darwin-x64/aicc-helper's is ${i}`])
    // The Windows helper is refused wherever it is listed, beside the host helpers too.
    for (const path of ['aicc-helper.exe', 'resources/helper/aicc-helper.exe', 'AICC-HELPER.EXE']) {
      expect(problems({ v: 1, files: [...all, { ...one, path }] })[0], path).toMatch(/^lists the Windows helper/)
    }
  })

  it('the writer makes the manifest the check accepts from all five host helpers, and refuses any one missing or not its row\'s kind of file before anything is packaged', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const all = { [LINUX_HELPER_SOURCE]: LINUX_STATIC, [LINUX_ARM64_HELPER_SOURCE]: ARM_STATIC, [LINUX_ARMV7_HELPER_SOURCE]: ARMV7_STATIC, [DARWIN_ARM64_HELPER_SOURCE]: MACOS_ARM64, [DARWIN_X64_HELPER_SOURCE]: MACOS_X64 }
    const made = hostHelperManifest(all, cargo)
    expect(made.problems).toEqual([])
    const sha256 = { [LINUX_HELPER]: sha256Hex(LINUX_STATIC), [LINUX_ARM64_HELPER]: sha256Hex(ARM_STATIC), [LINUX_ARMV7_HELPER]: sha256Hex(ARMV7_STATIC), [DARWIN_ARM64_HELPER]: sha256Hex(MACOS_ARM64), [DARWIN_X64_HELPER]: sha256Hex(MACOS_X64) }
    expect(made.text).toBe(manifestText(makeManifest({ version: '0.1.0', sha256 })))
    expect(JSON.parse(made.text!).files.map((f: { path: string }) => f.path)).toEqual(HOST_HELPERS.map((h: { path: string }) => h.path))
    expect(manifestProblems(made.text!, { expectedVersion: '0.1.0', sha256 })).toEqual([])
    // And the whole package with it passes.
    expect(check('win32', windowsPackage({ manifest: Buffer.from(made.text!) })).problems).toEqual([])
    // A package needs all five: by default any one missing stops it.
    for (const h of HOST_HELPERS) expect(hostHelperManifest({ ...all, [h.source]: null }, cargo), h.id).toEqual({ problems: [`${h.source} is missing or empty`] })
    expect(hostHelperManifest({ ...all, [DARWIN_X64_HELPER_SOURCE]: Buffer.alloc(0) }, cargo)).toEqual({ problems: [`${DARWIN_X64_HELPER_SOURCE} is missing or empty`] })
    expect(hostHelperManifest(null, cargo)).toEqual({ problems: HOST_HELPERS.map((h: { source: string }) => `${h.source} is missing or empty`) })
    // The two Linux files alone (what a package carried before 2.1.3-beta.29): the three newer ones are named.
    expect(hostHelperManifest({ [LINUX_HELPER_SOURCE]: LINUX_STATIC, [LINUX_ARM64_HELPER_SOURCE]: ARM_STATIC }, cargo)).toEqual({ problems: [`${LINUX_ARMV7_HELPER_SOURCE} is missing or empty`, `${DARWIN_ARM64_HELPER_SOURCE} is missing or empty`, `${DARWIN_X64_HELPER_SOURCE} is missing or empty`] })
    // Each is checked for its own row's kind of file.
    for (const [source, wrong, why] of [
      [LINUX_HELPER_SOURCE, buildElf({ needed: true }), ['names a shared library (a NEEDED entry), so it is not static']],
      [LINUX_ARM64_HELPER_SOURCE, LINUX_STATIC, ['is built for ELF machine 62, not AArch64 (183)']],
      [LINUX_ARMV7_HELPER_SOURCE, ELF32_ARM_CONTROLS.dynamic(), ['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static']],
      [LINUX_ARMV7_HELPER_SOURCE, ELF32_ARM_CONTROLS['soft-float'](), ['is not built for the hard-float ABI (its flags are 0x05000200, without 0x400)']],
      [LINUX_ARMV7_HELPER_SOURCE, ARM_STATIC, ['is not a 32-bit ELF file']],
      [DARWIN_ARM64_HELPER_SOURCE, buildFatMacho([MACOS_ARM64, MACOS_X64]), ['is a universal (fat) Mach-O file, not a thin one for one architecture']],
      [DARWIN_ARM64_HELPER_SOURCE, buildMacho({ signed: false }), ['carries no code signature (no LC_CODE_SIGNATURE load command)']],
      [DARWIN_ARM64_HELPER_SOURCE, buildMacho({ total: 80 }), ['has load commands that run past their stated total (80 bytes)']],
      [DARWIN_X64_HELPER_SOURCE, MACOS_ARM64, ['is built for Mach-O CPU 0x0100000c, not x86-64 (0x01000007)']],
      [DARWIN_X64_HELPER_SOURCE, LINUX_STATIC, ['is not a 64-bit Mach-O file']],
    ] as Array<[string, Buffer, string[]]>) {
      expect(hostHelperManifest({ ...all, [source]: wrong }, cargo), `${source}: ${why[0]}`).toEqual({ problems: why.map((w) => `${source} ${w}`) })
    }
    // The two macOS files swapped: each is refused in the other's place.
    expect(hostHelperManifest({ ...all, [DARWIN_ARM64_HELPER_SOURCE]: MACOS_X64, [DARWIN_X64_HELPER_SOURCE]: MACOS_ARM64 }, cargo)).toEqual({ problems: [`${DARWIN_ARM64_HELPER_SOURCE} is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)`, `${DARWIN_X64_HELPER_SOURCE} is built for Mach-O CPU 0x0100000c, not x86-64 (0x01000007)`] })
    expect(hostHelperManifest(all, '[dependencies]\n')).toEqual({ problems: ['helper/Cargo.toml names no package version'] })
  })

  it('a dev run, the remote helper device check (x86-64 only) and a build job list what they have: --only-present', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const x64Only = hostHelperManifest({ [LINUX_HELPER_SOURCE]: LINUX_STATIC }, cargo, { onlyPresent: true })
    expect(x64Only).toEqual({ problems: [], text: manifestText({ v: 1, files: [{ path: LINUX_HELPER, version: '0.1.0', sha256: sha256Hex(LINUX_STATIC) }] }) })
    const armv7Only = hostHelperManifest({ [LINUX_ARMV7_HELPER_SOURCE]: ARMV7_STATIC }, cargo, { onlyPresent: true })
    expect(armv7Only.text).toBe(manifestText({ v: 1, files: [{ path: LINUX_ARMV7_HELPER, version: '0.1.0', sha256: sha256Hex(ARMV7_STATIC) }] }))
    // The macOS job's two files, in the table's order.
    const macs = hostHelperManifest({ [DARWIN_X64_HELPER_SOURCE]: MACOS_X64, [DARWIN_ARM64_HELPER_SOURCE]: MACOS_ARM64 }, cargo, { onlyPresent: true })
    expect(JSON.parse(macs.text!).files.map((f: { path: string }) => f.path)).toEqual([DARWIN_ARM64_HELPER, DARWIN_X64_HELPER])
    // Still at least one, and each one there still checked.
    expect(hostHelperManifest({}, cargo, { onlyPresent: true })).toEqual({ problems: [`no host helper is there: ${LINUX_HELPER_SOURCE}, ${LINUX_ARM64_HELPER_SOURCE}, ${LINUX_ARMV7_HELPER_SOURCE}, ${DARWIN_ARM64_HELPER_SOURCE}, ${DARWIN_X64_HELPER_SOURCE}`] })
    expect(hostHelperManifest({ [LINUX_HELPER_SOURCE]: ARM_STATIC }, cargo, { onlyPresent: true })).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is built for ELF machine 183, not x86-64 (62)`] })
    expect(hostHelperManifest({ [DARWIN_ARM64_HELPER_SOURCE]: MACOS_X64 }, cargo, { onlyPresent: true })).toEqual({ problems: [`${DARWIN_ARM64_HELPER_SOURCE} is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)`] })
    expect(hostHelperManifest({ [LINUX_ARMV7_HELPER_SOURCE]: ELF32_ARM_CONTROLS['soft-float']() }, cargo, { onlyPresent: true })).toEqual({ problems: [`${LINUX_ARMV7_HELPER_SOURCE} is not built for the hard-float ABI (its flags are 0x05000200, without 0x400)`] })
    // A package from such a manifest fails the packaged check.
    expect(check('win32', windowsPackage({ manifest: Buffer.from(x64Only.text!) })).problems).toEqual([`${manifestFile} lists 1 files, not exactly 5 (the host helpers linux-x64/aicc-helper, linux-arm64/aicc-helper, linux-armv7/aicc-helper, darwin-arm64/aicc-helper, darwin-x64/aicc-helper, in that order)`])
  })

  it('the old two-row writer (helperManifest) keeps its answers for the callers that still use it, until they move', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const both = { [LINUX_HELPER_SOURCE]: LINUX_STATIC, [LINUX_ARM64_HELPER_SOURCE]: ARM_STATIC }
    const made = helperManifest(both, cargo)
    expect(made.problems).toEqual([])
    expect(made.text).toBe(manifestText(makeManifest({ version: '0.1.0', sha256: { [LINUX_HELPER]: sha256Hex(LINUX_STATIC), [LINUX_ARM64_HELPER]: sha256Hex(ARM_STATIC) } })))
    // It never asks for, or lists, the three newer files.
    expect(helperManifest({ ...both, [LINUX_ARMV7_HELPER_SOURCE]: ARMV7_STATIC, [DARWIN_ARM64_HELPER_SOURCE]: MACOS_ARM64 }, cargo)).toEqual(made)
    expect(helperManifest({ ...both, [LINUX_ARM64_HELPER_SOURCE]: null }, cargo)).toEqual({ problems: [`${LINUX_ARM64_HELPER_SOURCE} is missing or empty`] })
    expect(helperManifest({ [LINUX_ARM64_HELPER_SOURCE]: ARM_STATIC }, cargo)).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is missing or empty`] })
    expect(helperManifest({ ...both, [LINUX_HELPER_SOURCE]: Buffer.alloc(0) }, cargo)).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is missing or empty`] })
    expect(helperManifest(null, cargo)).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is missing or empty`, `${LINUX_ARM64_HELPER_SOURCE} is missing or empty`] })
    expect(helperManifest({ ...both, [LINUX_HELPER_SOURCE]: buildElf({ needed: true }) }, cargo)).toEqual({ problems: [`${LINUX_HELPER_SOURCE} names a shared library (a NEEDED entry), so it is not static`] })
    expect(helperManifest({ ...both, [LINUX_ARM64_HELPER_SOURCE]: LINUX_STATIC }, cargo)).toEqual({ problems: [`${LINUX_ARM64_HELPER_SOURCE} is built for ELF machine 62, not AArch64 (183)`] })
    expect(helperManifest({ [LINUX_HELPER_SOURCE]: ARM_STATIC, [LINUX_ARM64_HELPER_SOURCE]: LINUX_STATIC }, cargo)).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is built for ELF machine 183, not x86-64 (62)`, `${LINUX_ARM64_HELPER_SOURCE} is built for ELF machine 62, not AArch64 (183)`] })
    expect(helperManifest(both, '[dependencies]\n')).toEqual({ problems: ['helper/Cargo.toml names no package version'] })
    const x64Only = helperManifest({ [LINUX_HELPER_SOURCE]: LINUX_STATIC }, cargo, { onlyPresent: true })
    expect(x64Only).toEqual({ problems: [], text: manifestText({ v: 1, files: [{ path: LINUX_HELPER, version: '0.1.0', sha256: sha256Hex(LINUX_STATIC) }] }) })
    expect(helperManifest({ [LINUX_ARM64_HELPER_SOURCE]: ARM_STATIC }, cargo, { onlyPresent: true }).text).toBe(manifestText({ v: 1, files: [{ path: LINUX_ARM64_HELPER, version: '0.1.0', sha256: sha256Hex(ARM_STATIC) }] }))
    expect(helperManifest({}, cargo, { onlyPresent: true })).toEqual({ problems: [`no Linux helper is there: ${LINUX_HELPER_SOURCE}, ${LINUX_ARM64_HELPER_SOURCE}`] })
    expect(helperManifest({ [LINUX_HELPER_SOURCE]: ARM_STATIC }, cargo, { onlyPresent: true })).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is built for ELF machine 183, not x86-64 (62)`] })
  })

  it('the writer takes --only-present and nothing else', () => {
    const src = readFileSync(join(ROOT, 'scripts', 'write-helper-manifest.mjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toContain("const unknown = flags.filter((f) => f !== '--only-present')")
    expect(src).toContain("const onlyPresent = flags.includes('--only-present')")
  })
})

// 2.1.3-beta.29 (plan section 5.1, aicc_planning#490): the Windows package
// carries five host helpers, one per row of the host table, each checked for
// its own kind of file by reading fixed offsets: ELF64 for the two 64-bit Linux
// rows, ELF32 ARM hard-float for the 32-bit ARM row, a thin signed Mach-O for
// the two macOS rows.
describe('verify-bundled-helper: the host helpers\' file checks (2.1.3-beta.29)', () => {
  const MAC_ARM = buildMacho({ body: [1, 2, 3] })
  const MAC_X64 = buildMacho({ cpu: MACHO_CPU_X86_64, body: [4, 5, 6] })
  const checkOf = (id: string) => HOST_HELPERS.find((h: { id: string }) => h.id === id)!.check

  it('the table: five rows in the manifest\'s order, each with its folder, its source, its file check and how a problem names it', () => {
    expect(HOST_HELPERS).toEqual([
      { id: 'linux-x64', os: 'Linux', path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, check: { kind: 'elf64', machine: 62 }, what: 'static x86-64 Linux helper' },
      { id: 'linux-arm64', os: 'Linux', path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, check: { kind: 'elf64', machine: 183 }, what: 'static AArch64 Linux helper' },
      { id: 'linux-armv7', os: 'Linux', path: LINUX_ARMV7_HELPER, source: LINUX_ARMV7_HELPER_SOURCE, check: { kind: 'elf32-arm-hard-float', machine: 40 }, what: 'static 32-bit ARM Linux helper' },
      { id: 'darwin-arm64', os: 'Darwin', path: DARWIN_ARM64_HELPER, source: DARWIN_ARM64_HELPER_SOURCE, check: { kind: 'mach-o', cpu: 0x0100000c }, what: 'arm64 macOS helper' },
      { id: 'darwin-x64', os: 'Darwin', path: DARWIN_X64_HELPER, source: DARWIN_X64_HELPER_SOURCE, check: { kind: 'mach-o', cpu: 0x01000007 }, what: 'x86-64 macOS helper' },
    ])
    expect([LINUX_ARMV7_HELPER, DARWIN_ARM64_HELPER, DARWIN_X64_HELPER]).toEqual(['linux-armv7/aicc-helper', 'darwin-arm64/aicc-helper', 'darwin-x64/aicc-helper'])
    expect([LINUX_ARMV7_HELPER_SOURCE, DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER_SOURCE]).toEqual(['helper/target/helper-linux-musl-armv7/aicc-helper', 'helper/target/helper-darwin-arm64/aicc-helper', 'helper/target/helper-darwin-x64/aicc-helper'])
    // Each row's folder is its id, and the old two-row export is the first two rows, unchanged.
    for (const h of HOST_HELPERS) expect(h.path, h.id).toBe(`${h.id}/aicc-helper`)
    expect(LINUX_HELPERS.map((h: { path: string; source: string; machine: number }) => ({ path: h.path, source: h.source, check: { kind: 'elf64', machine: h.machine } }))).toEqual(HOST_HELPERS.slice(0, 2).map((h: { path: string; source: string; check: unknown }) => ({ path: h.path, source: h.source, check: h.check })))
    expect(Object.isFrozen(HOST_HELPERS) && HOST_HELPERS.every((h: object) => Object.isFrozen(h))).toBe(true)
  })

  it('a thin, signed 64-bit Mach-O executable for the row\'s CPU passes; the other CPU, a universal file and anything else fail', () => {
    expect(machoProblems(MAC_ARM, MACHO_CPU_ARM64)).toEqual([])
    expect(machoProblems(MAC_X64, MACHO_CPU_X86_64)).toEqual([])
    expect(hostFileProblems(MAC_ARM, checkOf('darwin-arm64'))).toEqual([])
    expect(hostFileProblems(MAC_X64, checkOf('darwin-x64'))).toEqual([])
    // Each in the other's place.
    expect(hostFileProblems(MAC_X64, checkOf('darwin-arm64'))).toEqual(['is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)'])
    expect(hostFileProblems(MAC_ARM, checkOf('darwin-x64'))).toEqual(['is built for Mach-O CPU 0x0100000c, not x86-64 (0x01000007)'])
    // A universal file (lipo -create of the two) is refused by name, for both rows.
    const fat = buildFatMacho([MAC_ARM, MAC_X64])
    for (const id of ['darwin-arm64', 'darwin-x64']) expect(hostFileProblems(fat, checkOf(id)), id).toEqual(['is a universal (fat) Mach-O file, not a thin one for one architecture'])
    // Not an executable (a dylib is type 6), a 32-bit Mach-O, a Linux or Windows program, a header cut short.
    expect(machoProblems(buildMacho({ fileType: 6 }), MACHO_CPU_ARM64)).toEqual(['is Mach-O file type 6, not an executable (2)'])
    const thirtyTwo = Buffer.from(MAC_ARM)
    thirtyTwo.writeUInt32LE(0xfeedface, 0)
    expect(machoProblems(thirtyTwo, MACHO_CPU_ARM64)).toEqual(['is not a 64-bit Mach-O file'])
    expect(machoProblems(buildElf(), MACHO_CPU_ARM64)).toEqual(['is not a 64-bit Mach-O file'])
    expect(machoProblems(Buffer.concat([MZ, Buffer.alloc(100)]), MACHO_CPU_ARM64)).toEqual(['is not a 64-bit Mach-O file'])
    expect(machoProblems(MAC_ARM.subarray(0, 31), MACHO_CPU_ARM64)).toEqual(['is not a 64-bit Mach-O file'])
  })

  it('a Mach-O file must carry the code-signature load command: an unsigned one fails, wherever its commands would put it', () => {
    expect(machoProblems(buildMacho({ signed: false }), MACHO_CPU_ARM64)).toEqual(['carries no code signature (no LC_CODE_SIGNATURE load command)'])
    expect(machoProblems(buildMacho({ cpu: MACHO_CPU_X86_64, signed: false }), MACHO_CPU_X86_64)).toEqual(['carries no code signature (no LC_CODE_SIGNATURE load command)'])
    // The signature first, last, or alone: each passes.
    for (const commands of [[[LC_CODE_SIGNATURE, 16], [LC_SEGMENT_64, 72]], [[LC_SEGMENT_64, 72], [LC_MAIN, 24], [LC_CODE_SIGNATURE, 16]], [[LC_CODE_SIGNATURE, 16]]] as Array<Array<[number, number]>>) {
      expect(machoProblems(buildMacho({ commands }), MACHO_CPU_ARM64), JSON.stringify(commands)).toEqual([])
    }
    // The signature's number in another field (the CPU subtype, the body) is not a load command.
    const inBody = buildMacho({ signed: false, body: [LC_CODE_SIGNATURE, 0, 0, 0, 16, 0, 0, 0] })
    expect(machoProblems(inBody, MACHO_CPU_ARM64)).toEqual(['carries no code signature (no LC_CODE_SIGNATURE load command)'])
  })

  it('the load-command walk is bounded: a command under 8 bytes, commands past their stated total, a total past the file, or a count the total cannot hold fail, the signature there or not', () => {
    // A command of 4 bytes, after the signature (its 8-byte head inside the stated total): refused, not read as signed.
    expect(machoProblems(buildMacho({ commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 4]], total: 24 }), MACHO_CPU_ARM64)).toEqual(['has a load command of 4 bytes, less than 8'])
    expect(machoProblems(buildMacho({ commands: [[LC_CODE_SIGNATURE, 0]], total: 8 }), MACHO_CPU_ARM64)).toEqual(['has a load command of 0 bytes, less than 8'])
    // The commands' sizes run past the total the header states (72 + 24 + 16 = 112 > 80).
    expect(machoProblems(buildMacho({ total: 80 }), MACHO_CPU_ARM64)).toEqual(['has load commands that run past their stated total (80 bytes)'])
    // The last command's size alone runs past the total, the signature before it: no later command's head catches it.
    expect(machoProblems(buildMacho({ commands: [[LC_CODE_SIGNATURE, 16], [LC_MAIN, 24]], total: 24 }), MACHO_CPU_ARM64)).toEqual(['has load commands that run past their stated total (24 bytes)'])
    // One command whose size alone runs past the total, the signature after it.
    expect(machoProblems(buildMacho({ commands: [[LC_SEGMENT_64, 4096], [LC_CODE_SIGNATURE, 16]], total: 88 }), MACHO_CPU_ARM64)).toEqual(['has load commands that run past their stated total (88 bytes)'])
    // A stated total past the end of the file.
    expect(machoProblems(buildMacho({ total: 100_000 }), MACHO_CPU_ARM64)).toEqual(['has load commands whose stated total (100000 bytes) runs past the end of the file'])
    expect(machoProblems(buildMacho({ total: 0xffffffff }), MACHO_CPU_ARM64)).toEqual(['has load commands whose stated total (4294967295 bytes) runs past the end of the file'])
    // A count more than the stated total holds: the walk stops at the total, it does not read on.
    expect(machoProblems(buildMacho({ count: 4 }), MACHO_CPU_ARM64)).toEqual(['states 4 load commands, more than their stated total (112 bytes) holds'])
    expect(machoProblems(buildMacho({ count: 0xffffffff }), MACHO_CPU_ARM64)).toEqual(['states 4294967295 load commands, more than their stated total (112 bytes) holds'])
    // A count of none: no command is read, so no signature is found.
    expect(machoProblems(buildMacho({ count: 0 }), MACHO_CPU_ARM64)).toEqual(['carries no code signature (no LC_CODE_SIGNATURE load command)'])
  })

  it('an ELF64 file on the 32-bit ARM row fails, and each Linux row keeps its own ELF64 check', () => {
    const armv7 = checkOf('linux-armv7')
    for (const wrong of [buildElf(), buildElf({ machine: 183 }), buildElf({ machine: 40 })]) expect(hostFileProblems(wrong, armv7)).toEqual(['is not a 32-bit ELF file'])
    expect(hostFileProblems(MAC_ARM, armv7)).toEqual(['is not an ELF file'])
    expect(hostFileProblems(LINUX_STATIC, checkOf('linux-x64'))).toEqual([])
    expect(hostFileProblems(ARM_STATIC, checkOf('linux-arm64'))).toEqual([])
    expect(hostFileProblems(ARM_STATIC, checkOf('linux-x64'))).toEqual(['is built for ELF machine 183, not x86-64 (62)'])
    for (const id of ['linux-x64', 'linux-arm64']) expect(hostFileProblems(MAC_ARM, checkOf(id)), id).toEqual(['is not an ELF file'])
    expect(hostFileProblems(LINUX_STATIC, { kind: 'pe' })).toEqual(['has no file check of kind "pe"'])
  })
})

// The 32-bit ARM helper's file (2.1.3-beta.29, plan sections 5.1 and 5.5): a
// static ARMv7 program built for EABI version 5 and the hard-float ABI, read in
// the 32-bit ELF layout. Its fixtures come from the one generator the CI job's
// negative controls come from (scripts/ci/elf32-arm-fixture.mjs).
describe('verify-bundled-helper: the 32-bit ARM helper\'s check, and the generator of its controls (2.1.3-beta.29)', () => {
  const ARMV7 = HOST_HELPERS.find((h: { id: string }) => h.id === 'linux-armv7')!.check
  const NOT_HARD = (flags: number) => `is not built for the hard-float ABI (its flags are 0x${flags.toString(16).padStart(8, '0')}, without 0x400)`

  it('a static ARMv7 hard-float program passes, a static-pie one or a fully static one', () => {
    expect(HARD_FLOAT_FLAGS).toBe(0x05000400)
    expect(elf32ArmStaticProblems(buildElf32Arm())).toEqual([])
    expect(elf32ArmStaticProblems(buildElf32Arm({ dynamic: false }))).toEqual([])
    expect(hostFileProblems(buildElf32Arm({ body: [1, 2] }), ARMV7)).toEqual([])
  })

  it('the flags word must say EABI version 5 and hard-float: a soft-float file, another EABI version or no flags fail', () => {
    expect(SOFT_FLOAT_FLAGS).toBe(0x05000200)
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: SOFT_FLOAT_FLAGS }))).toEqual([NOT_HARD(SOFT_FLOAT_FLAGS)])
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: 0x04000400 }))).toEqual(['is built for ARM EABI version 4, not 5 (its flags are 0x04000400)'])
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: 0 }))).toEqual(['is built for ARM EABI version 0, not 5 (its flags are 0x00000000)', NOT_HARD(0)])
    // The hard-float bit beside a soft-float one is still hard-float; the version is the whole top byte.
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: 0x05000600 }))).toEqual([])
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: 0x15000400 }))).toEqual(['is built for ARM EABI version 21, not 5 (its flags are 0x15000400)'])
    // The flags come before the static rule, as the job's readelf statuses do (3 before 1).
    expect(elf32ArmStaticProblems(buildElf32Arm({ flags: SOFT_FLOAT_FLAGS, interp: true, needed: true }))).toEqual([NOT_HARD(SOFT_FLOAT_FLAGS)])
  })

  it('a dynamic 32-bit ARM program fails: an INTERP header, a NEEDED entry, or both', () => {
    expect(elf32ArmStaticProblems(buildElf32Arm({ interp: true }))).toEqual(['names a program interpreter (an INTERP header), so it is not static'])
    expect(elf32ArmStaticProblems(buildElf32Arm({ needed: true }))).toEqual(['names a shared library (a NEEDED entry), so it is not static'])
    expect(elf32ArmStaticProblems(buildElf32Arm({ interp: true, needed: true }))).toEqual(['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static'])
  })

  it('anything that is not a 32-bit little-endian ARM ELF file fails, and headers that cannot be read fail', () => {
    // A 64-bit file of any machine (the ARMv7 row takes no ELF64 file), another machine in 32 bits, a big-endian file.
    expect(elf32ArmStaticProblems(buildElf({ machine: 40 }))).toEqual(['is not a 32-bit ELF file'])
    expect(elf32ArmStaticProblems(ARM_STATIC)).toEqual(['is not a 32-bit ELF file'])
    expect(elf32ArmStaticProblems(buildElf32Arm({ machine: 3 }))).toEqual(['is built for ELF machine 3, not ARM (40)'])
    const big = buildElf32Arm()
    big[5] = 2
    expect(elf32ArmStaticProblems(big)).toEqual(['is not a little-endian ELF file'])
    expect(elf32ArmStaticProblems(buildElf32Arm().subarray(0, 51))).toEqual(['is not an ELF file'])
    expect(elf32ArmStaticProblems(buildMacho())).toEqual(['is not an ELF file'])
    // Program headers that run past the end of the file, or entries smaller than the 32-bit layout's 32 bytes.
    expect(elf32ArmStaticProblems(buildElf32Arm().subarray(0, 100))).toEqual(['has no program headers that can be read'])
    const small = buildElf32Arm()
    small.writeUInt16LE(28, 42)
    expect(elf32ArmStaticProblems(small)).toEqual(['has no program headers that can be read'])
    const none = buildElf32Arm()
    none.writeUInt16LE(0, 44)
    expect(elf32ArmStaticProblems(none)).toEqual(['has no program headers that can be read'])
    // A DYNAMIC header whose section runs past the end of the file.
    const cut = buildElf32Arm({ needed: true })
    expect(elf32ArmStaticProblems(cut.subarray(0, cut.length - 4))).toEqual(['has a dynamic section that cannot be read'])
    // The 32-bit check reads 32-bit headers: the 64-bit one finds no 64-bit file in them.
    expect(elfStaticProblems(buildElf32Arm(), 40)).toEqual(['is not a 64-bit ELF file'])
  })

  it('the job\'s two controls are refused by this check as the job\'s statuses say: dynamic is "not static" (1), soft-float is "not hard-float" (3)', () => {
    expect(Object.keys(ELF32_ARM_CONTROLS)).toEqual(['dynamic', 'soft-float'])
    const dynamic = ELF32_ARM_CONTROLS.dynamic()
    const soft = ELF32_ARM_CONTROLS['soft-float']()
    expect(hostFileProblems(dynamic, ARMV7)).toEqual(['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static'])
    expect(hostFileProblems(soft, ARMV7)).toEqual([NOT_HARD(SOFT_FLOAT_FLAGS)])
    // Each control is otherwise a good file: the dynamic one is hard-float ARM, the soft-float one static.
    expect(dynamic.readUInt32LE(36)).toBe(HARD_FLOAT_FLAGS)
    expect(elf32ArmStaticProblems(Buffer.concat([soft.subarray(0, 36), Buffer.from([0x00, 0x04, 0x00, 0x05]), soft.subarray(40)]))).toEqual([])
    // The same bytes every time, and the generator is the one elf-image.ts uses.
    expect(ELF32_ARM_CONTROLS.dynamic().equals(dynamic)).toBe(true)
    expect(buildElf32Arm({ interp: true, needed: true }).equals(dynamic)).toBe(true)
  })

  it('a control is a whole ELF file readelf reads like a real one: the interpreter\'s path, and a NEEDED entry naming libc through a string table the LOAD header maps', () => {
    const b = ELF32_ARM_CONTROLS.dynamic()
    const phoff = b.readUInt32LE(28)
    const headers = Array.from({ length: b.readUInt16LE(44) }, (_, i) => {
      const at = phoff + i * b.readUInt16LE(42)
      return { type: b.readUInt32LE(at), offset: b.readUInt32LE(at + 4), vaddr: b.readUInt32LE(at + 8), size: b.readUInt32LE(at + 16) }
    })
    expect(headers.map((h) => h.type)).toEqual([1, 3, 2])
    expect([b.readUInt16LE(40), b.readUInt16LE(42), b.readUInt32LE(32), b.readUInt16LE(48)]).toEqual([52, 32, 0, 0])
    const [load, interp, dyn] = headers
    expect({ offset: load.offset, size: load.size }).toEqual({ offset: 0, size: b.length })
    expect(b.subarray(interp.offset, interp.offset + interp.size).toString('latin1')).toBe('/lib/ld-linux-armhf.so.3\0')
    const tags = new Map<number, number>()
    for (let e = dyn.offset; e + 8 <= dyn.offset + dyn.size; e += 8) tags.set(b.readInt32LE(e), b.readUInt32LE(e + 4))
    const strtab = tags.get(5)! - load.vaddr
    expect(b.subarray(strtab + tags.get(1)!, strtab + tags.get(10)!).toString('latin1')).toBe('libc.so.6\0')
    expect(tags.get(0)).toBe(0)
  })

  it('the generator writes the control it is asked for, to the file it is given, and refuses anything else', () => {
    const wrote: Array<[string, Buffer]> = []
    const write = (file: string, bytes: Buffer) => { wrote.push([file, bytes]) }
    const said: string[] = []
    for (const name of ['dynamic', 'soft-float'] as const) {
      expect(fixtureMain(['node', 'elf32-arm-fixture.mjs', name, `out/${name}`], write, (s: string) => said.push(s), (s: string) => said.push(s))).toBe(0)
    }
    expect(wrote.map(([file, bytes]) => [file, bytes.equals(ELF32_ARM_CONTROLS[file.slice(4) as 'dynamic' | 'soft-float']())])).toEqual([['out/dynamic', true], ['out/soft-float', true]])
    expect(said[0]).toMatch(/^\[elf32-arm-fixture\] out\/dynamic: the dynamic control, \d+ bytes$/)
    for (const args of [[], ['dynamic'], ['static', 'out/x'], ['__proto__', 'out/x'], ['toString', 'out/x'], ['dynamic', ''], ['dynamic', 'out/x', 'more']]) {
      const errors: string[] = []
      expect(fixtureMain(['node', 'elf32-arm-fixture.mjs', ...args], write, () => {}, (s: string) => errors.push(s)), JSON.stringify(args)).toBe(2)
      expect(errors[0], JSON.stringify(args)).toMatch(/^\[elf32-arm-fixture\] FAIL: it takes one of dynamic, soft-float and a file to write/)
    }
    expect(wrote).toHaveLength(2)
  })

  it('the generator runs main() whenever node is started with it, and needs nothing but Node\'s own modules', () => {
    const src = readFileSync(join(ROOT, 'scripts', 'ci', 'elf32-arm-fixture.mjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/\nif \(isEntryPoint\(process\.argv\[1\], import\.meta\.url\)\) process\.exitCode = main\(\)\n?$/)
    const imports = [...src.matchAll(/^import .* from '([^']+)'$/gm)].map((m) => m[1])
    expect(imports).toEqual(['node:fs', '../check-pe-imports.mjs'])
    const peImports = [...readFileSync(join(ROOT, 'scripts', 'check-pe-imports.mjs'), 'utf8').matchAll(/^import .* from '([^']+)'\r?$/gm)].map((m) => m[1])
    expect(peImports.every((m) => m.startsWith('node:')), peImports.join(', ')).toBe(true)
  })
})

// The whole Windows package from 2.1.3-beta.29: the helper, five host helpers,
// each alone in the folder named by its row's id, and their manifest.
describe('verify-bundled-helper: the Windows package carries all five host helpers (2.1.3-beta.29)', () => {
  it('a package with four of the five, or the two Linux files only, fails, naming each folder that is missing, and the Windows helper is not run', () => {
    for (const [gone, folder, what] of [
      ['linux', linuxFolder, 'static x86-64 Linux helper'],
      ['arm', armFolder, 'static AArch64 Linux helper'],
      ['armv7', armv7Folder, 'static 32-bit ARM Linux helper'],
      ['macArm', macArmFolder, 'arm64 macOS helper'],
      ['macX64', macX64Folder, 'x86-64 macOS helper'],
    ] as const) {
      const { problems, version } = check('win32', windowsPackage({ [gone]: null, manifest: manifestFor(LINUX_STATIC) }))
      expect(problems, gone).toEqual([`${folder} is missing: the Windows package carries the ${what} there`])
      expect(version).not.toHaveBeenCalled()
    }
    const twoOnly = check('win32', windowsPackage({ armv7: null, macArm: null, macX64: null, manifest: manifestFor(LINUX_STATIC) }))
    expect(twoOnly.problems).toEqual([
      `${armv7Folder} is missing: the Windows package carries the static 32-bit ARM Linux helper there`,
      `${macArmFolder} is missing: the Windows package carries the arm64 macOS helper there`,
      `${macX64Folder} is missing: the Windows package carries the x86-64 macOS helper there`,
    ])
  })

  it('a package with a sixth folder, or more beside a host helper, fails', () => {
    const sixth = check('win32', windowsPackage({ more: { [join(RES, 'helper', 'linux-armv6', 'aicc-helper')]: ARMV7_STATIC } }))
    expect(sixth.problems).toEqual([`${join(RES, 'helper')} holds more than the helper: linux-armv6`])
    expect(sixth.version).not.toHaveBeenCalled()
    expect(check('win32', windowsPackage({ more: { [join(macArmFolder, 'aicc-fake-cli')]: MACOS_ARM64 } })).problems).toEqual([`${macArmFolder} holds more than the macOS helper: aicc-fake-cli`])
    expect(check('win32', windowsPackage({ more: { [join(armv7Folder, 'aicc-helper.sig')]: ARMV7_STATIC } })).problems).toEqual([`${armv7Folder} holds more than the Linux helper: aicc-helper.sig`])
    expect(check('win32', windowsPackage({ macX64: Buffer.alloc(0) })).problems).toEqual([`${macX64Helper} is empty or not a file`])
  })

  it('a file that is not its row\'s kind fails in its place, even when the manifest holds its hash, and the Windows helper is not run', () => {
    for (const [over, file, why] of [
      [{ armv7: ARM_STATIC }, armv7Helper, ['is not a 32-bit ELF file']],
      [{ armv7: ELF32_ARM_CONTROLS.dynamic() }, armv7Helper, ['names a program interpreter (an INTERP header), so it is not static', 'names a shared library (a NEEDED entry), so it is not static']],
      [{ armv7: ELF32_ARM_CONTROLS['soft-float']() }, armv7Helper, ['is not built for the hard-float ABI (its flags are 0x05000200, without 0x400)']],
      [{ macArm: MACOS_X64 }, macArmHelper, ['is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)']],
      [{ macArm: buildMacho({ signed: false }) }, macArmHelper, ['carries no code signature (no LC_CODE_SIGNATURE load command)']],
      [{ macX64: buildFatMacho([MACOS_ARM64, MACOS_X64]) }, macX64Helper, ['is a universal (fat) Mach-O file, not a thin one for one architecture']],
      [{ macX64: buildMacho({ cpu: MACHO_CPU_X86_64, count: 0xffffffff }) }, macX64Helper, ['states 4294967295 load commands, more than their stated total (112 bytes) holds']],
      [{ macX64: LINUX_STATIC }, macX64Helper, ['is not a 64-bit Mach-O file']],
    ] as Array<[Record<string, Buffer>, string, string[]]>) {
      const { problems, version } = check('win32', windowsPackage(over))
      expect(problems, why[0]).toEqual(why.map((w) => `${file} ${w}`))
      expect(version).not.toHaveBeenCalled()
    }
    // The two macOS files swapped: each is refused in the other's place.
    expect(check('win32', windowsPackage({ macArm: MACOS_X64, macX64: MACOS_ARM64 })).problems).toEqual([
      `${macArmHelper} is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)`,
      `${macX64Helper} is built for Mach-O CPU 0x0100000c, not x86-64 (0x01000007)`,
    ])
  })

  it('a manifest that holds another hash for a newer row fails, and one in another order fails', () => {
    const otherMac = buildMacho({ cpu: MACHO_CPU_X86_64, body: [7, 7] })
    const wrong = check('win32', windowsPackage({ manifest: manifestFor(LINUX_STATIC, ARM_STATIC, '0.1.0', { macX64: otherMac }) }))
    expect(wrong.problems).toEqual([`${manifestFile} its entry 5 says sha256 ${sha256Hex(otherMac)}, but the packaged darwin-x64/aicc-helper's is ${sha256Hex(MACOS_X64)}`])
    expect(wrong.version).not.toHaveBeenCalled()
    const files = JSON.parse(manifestFor(LINUX_STATIC).toString('utf8')).files
    const swapped = check('win32', windowsPackage({ manifest: Buffer.from(JSON.stringify({ v: 1, files: [files[0], files[1], files[3], files[2], files[4]] })) }))
    expect(swapped.problems).toEqual([
      `${manifestFile} its entry 3 names "darwin-arm64/aicc-helper", not linux-armv7/aicc-helper`,
      `${manifestFile} its entry 4 names "linux-armv7/aicc-helper", not darwin-arm64/aicc-helper`,
    ])
  })
})
