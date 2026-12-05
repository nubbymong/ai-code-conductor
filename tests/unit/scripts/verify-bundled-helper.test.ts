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
  makeManifest,
  MANIFEST,
  MANIFEST_SOURCE,
  manifestProblems,
  manifestText,
  sha256Hex,
} from '../../../scripts/verify-bundled-helper.mjs'
import { hostHelperManifest } from '../../../scripts/write-helper-manifest.mjs'
import {
  DARWIN_ARM64_HELPER, DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER, DARWIN_X64_HELPER_SOURCE, elf32ArmStaticProblems, HOST_FILES, HOST_HELPERS, hostFileCheckProblems, hostFileProblems, machoProblems,
  PACKAGE_IDS, PACKAGES, parseArgs as verifyArgs, pe64Problems, WINDOWS_ARM64_HELPER, WINDOWS_ARM64_HELPER_SOURCE, WINDOWS_CONSOLE_FILES, WINDOWS_X64_HELPER, WINDOWS_X64_HELPER_SOURCE,
} from '../../../scripts/verify-bundled-helper.mjs'
import { resourcesArch, runsHere } from '../../../scripts/verify-bundled-helper.mjs'
import { parseArgs as writerArgs } from '../../../scripts/write-helper-manifest.mjs'
import { main as fixtureMain } from '../../../scripts/ci/elf32-arm-fixture.mjs'
import { buildFatMacho, buildMacho, LC_CODE_SIGNATURE, LC_MAIN, LC_SEGMENT_64, MACHO_CPU_ARM64, MACHO_CPU_X86_64 } from './macho-image'
import { asLibrary, buildPe, PE_ARM64, PE_X64, STATIC_HELPER, TODAYS_HELPER, windowsRowFiles } from './pe-image'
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
/** A static ARMv7 hard-float program (2.1.3-beta.29), and the file check of the 32-bit ARM Linux row it was for. That row
 *  is on HOLD (plan step L5.11: no CI leg could run its file), so it is not in HOST_HELPERS and no package carries the
 *  file; its check stays in the script (hostFileProblems, elf32ArmStaticProblems), tested here on a check of its own, so
 *  the row's return is one row. */
const ARMV7_STATIC = buildElf32Arm({ body: [9, 10, 11, 12] })
const ARMV7_CHECK = Object.freeze({ kind: 'elf32-arm-hard-float', machine: 40 })
/** The two thin signed macOS programs (2.1.3-beta.29). */
const MACOS_ARM64 = buildMacho({ body: [13, 14, 15, 16] })
const MACOS_X64 = buildMacho({ cpu: MACHO_CPU_X86_64, body: [17, 18, 19, 20] })
/** Each Windows row's three files (2.1.3-beta.30, pe-image.ts): its helper and its two console files. */
const winFiles = (machine: number) => {
  const f = windowsRowFiles(machine)
  return { helper: Buffer.from(f.helper), dll: Buffer.from(f.dll), console: Buffer.from(f.console) }
}
const WIN_X64_FILES = winFiles(PE_X64)
const WIN_ARM64_FILES = winFiles(PE_ARM64)
/** Every host file a package carries, by its path under resources/helper/, as packaged (2.1.3-beta.30: ten). */
const HOST_BYTES: Readonly<Record<string, Buffer>> = Object.freeze({
  [LINUX_HELPER]: LINUX_STATIC, [LINUX_ARM64_HELPER]: ARM_STATIC, [DARWIN_ARM64_HELPER]: MACOS_ARM64, [DARWIN_X64_HELPER]: MACOS_X64,
  'windows-x64/aicc-helper.exe': WIN_X64_FILES.helper, 'windows-x64/conpty/conpty.dll': WIN_X64_FILES.dll, 'windows-x64/conpty/OpenConsole.exe': WIN_X64_FILES.console,
  'windows-arm64/aicc-helper.exe': WIN_ARM64_FILES.helper, 'windows-arm64/conpty/conpty.dll': WIN_ARM64_FILES.dll, 'windows-arm64/conpty/OpenConsole.exe': WIN_ARM64_FILES.console,
})
/** The same files by their source path, as the writer reads them. */
const BY_SOURCE: Readonly<Record<string, Buffer>> = Object.freeze(Object.fromEntries(HOST_FILES.map((f: { path: string; source: string }) => [f.source, HOST_BYTES[f.path]])))
type Platform = 'win32' | 'darwin' | 'linux'
const PKG: Record<Platform, string> = { win32: 'win', darwin: 'mac', linux: 'linux' }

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

function check(platform: Platform, files: Record<string, Buffer>, said: string | (() => string) = 'aicc-helper 0.1.0\n', more: { appHelperOnly?: boolean } = {}) {
  const version = vi.fn(typeof said === 'function' ? said : () => said)
  const fs = fakeFs(files)
  const problems = bundledHelperProblems(RES, { platform, expectedVersion: '0.1.0', fs, version, ...more })
  return { problems, version, read: fs.read }
}

const exe = (platform: 'win32' | 'darwin' | 'linux') => join(RES, 'helper', helperExeName(platform))
const linuxHelper = join(RES, 'helper', 'linux-x64', 'aicc-helper')
const linuxFolder = join(RES, 'helper', 'linux-x64')
const armHelper = join(RES, 'helper', 'linux-arm64', 'aicc-helper')
const armFolder = join(RES, 'helper', 'linux-arm64')
const macArmHelper = join(RES, 'helper', 'darwin-arm64', 'aicc-helper')
const macArmFolder = join(RES, 'helper', 'darwin-arm64')
const macX64Helper = join(RES, 'helper', 'darwin-x64', 'aicc-helper')
const macX64Folder = join(RES, 'helper', 'darwin-x64')
const manifestFile = join(RES, 'helper', 'manifest.json')
/** A host file's place in the package, by its path under resources/helper/. */
const hostFile = (path: string) => join(RES, 'helper', ...path.split('/'))

/** The host files named by windowsPackage's short names, and any other by its path (2.1.3-beta.30). */
type Newer = { macArm?: Buffer; macX64?: Buffer; host?: Record<string, Buffer> }

/** The manifest for the host files' bytes, as the writer writes it for `pkg` (each one not named as packaged). */
const manifestFor = (x64: Buffer, arm: Buffer = ARM_STATIC, version = '0.1.0', newer: Newer = {}, pkg = 'win') => Buffer.from(manifestText(makeManifest({
  version,
  sha256: Object.fromEntries(Object.entries({
    ...HOST_BYTES, [LINUX_HELPER]: x64, [LINUX_ARM64_HELPER]: arm, [DARWIN_ARM64_HELPER]: newer.macArm ?? MACOS_ARM64, [DARWIN_X64_HELPER]: newer.macX64 ?? MACOS_X64, ...(newer.host ?? {}),
  }).map(([path, b]) => [path, sha256Hex(b)])),
  package: pkg,
})))

type Over = { exe?: Buffer; linux?: Buffer | null; arm?: Buffer | null; macArm?: Buffer | null; macX64?: Buffer | null; host?: Record<string, Buffer | null>; manifest?: Buffer | null; more?: Record<string, Buffer> }

/** A whole package for `platform`: the app's helper, every host row's files and their manifest written for this
 *  package, each as given (null: not there; `host` by its path under resources/helper/). */
function packageFor(platform: Platform, over: Over = {}) {
  const pick = (b: Buffer | null | undefined, packaged: Buffer) => (b === undefined ? packaged : b)
  const app = platform === 'win32' ? WIN_STATIC : Buffer.concat([platform === 'linux' ? ELF : MACHO, Buffer.alloc(100)])
  const bytes: Record<string, Buffer | null> = {
    ...HOST_BYTES, [LINUX_HELPER]: pick(over.linux, LINUX_STATIC), [LINUX_ARM64_HELPER]: pick(over.arm, ARM_STATIC),
    [DARWIN_ARM64_HELPER]: pick(over.macArm, MACOS_ARM64), [DARWIN_X64_HELPER]: pick(over.macX64, MACOS_X64), ...(over.host ?? {}),
  }
  const files: Record<string, Buffer> = { [exe(platform)]: over.exe ?? app }
  for (const [path, b] of Object.entries(bytes)) if (b !== null) files[hostFile(path)] = b
  const present = Object.fromEntries(Object.entries(bytes).filter((e): e is [string, Buffer] => e[1] !== null))
  const manifest = over.manifest === undefined ? manifestFor(present[LINUX_HELPER] ?? LINUX_STATIC, present[LINUX_ARM64_HELPER] ?? ARM_STATIC, '0.1.0', { macArm: present[DARWIN_ARM64_HELPER], macX64: present[DARWIN_X64_HELPER], host: present }, PKG[platform]) : over.manifest
  if (manifest !== null) files[manifestFile] = manifest
  return { ...files, ...(over.more ?? {}) }
}

/** A whole Windows package (packageFor). */
const windowsPackage = (over: Over = {}) => packageFor('win32', over)

describe('verify-bundled-helper: the installer carries the session helper', () => {
  it('the right program for each OS, saying the version helper/Cargo.toml names, passes, every package with every host row\'s files and its own manifest (2.1.3-beta.30)', () => {
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      const { problems, version, read } = check(platform, packageFor(platform))
      expect(problems, platform).toEqual([])
      expect(version).toHaveBeenCalledWith(exe(platform))
      // Every host file and the manifest are read whole in every package; the
      // app's own helper only in the Windows one (its imports).
      const host = [...Object.keys(HOST_BYTES).map(hostFile), manifestFile]
      expect(read.mock.calls.map((c) => c[0]).sort(), platform).toEqual((platform === 'win32' ? [exe('win32'), ...host] : host).sort())
    }
    expect(helperExeName('win32')).toBe('aicc-helper.exe')
    expect(helperExeName('linux')).toBe('aicc-helper')
    const ROWS = ['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64', 'windows-x64', 'windows-arm64']
    expect(expectedEntries('win32')).toEqual(['aicc-helper.exe', ...ROWS, 'manifest.json'])
    expect(expectedEntries('linux')).toEqual(['aicc-helper', ...ROWS, 'manifest.json'])
    expect(expectedEntries('darwin')).toEqual(['aicc-helper', ...ROWS, 'manifest.json'])
    expect(expectedEntries('linux', { appHelperOnly: true })).toEqual(['aicc-helper'])
    expect(expectedEntries('darwin', { appHelperOnly: true })).toEqual(['aicc-helper'])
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
    // The same in the macOS and Linux packages, which carry the host files too from 2.1.3-beta.30.
    for (const platform of ['linux', 'darwin'] as const) {
      const more = check(platform, packageFor(platform, { more: { [join(RES, 'helper', 'aicc-fake-cli')]: ELF } }))
      expect(more.problems, platform).toEqual([`${join(RES, 'helper')} holds more than the helper: aicc-fake-cli`])
      expect(more.version).not.toHaveBeenCalled()
      // A test package checked for the app's helper alone (--app-helper-only) holds nothing else: a host folder or the manifest fails it.
      const alone = check(platform, { [exe(platform)]: platform === 'linux' ? ELF : MACHO, [join(RES, 'helper', 'linux-x64', 'aicc-helper')]: LINUX_STATIC, [join(RES, 'helper', 'manifest.json')]: Buffer.from('{}') }, undefined, { appHelperOnly: true })
      expect(alone.problems, platform).toEqual([`${join(RES, 'helper')} holds more than the helper: linux-x64, manifest.json`])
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
    expect(check('linux', packageFor('linux'), 'aicc-helper 0.0.9\n').problems).toEqual([`${exe('linux')} says "aicc-helper 0.0.9", not "aicc-helper 0.1.0"`])
    expect(check('linux', packageFor('linux'), () => { throw new Error('exit 1') }).problems).toEqual([`${exe('linux')} version did not run: exit 1`])
    expect(check('darwin', { [exe('darwin')]: MACHO }, 'aicc-helper 0.0.9\n', { appHelperOnly: true }).problems).toEqual([`${exe('darwin')} says "aicc-helper 0.0.9", not "aicc-helper 0.1.0"`])
  })

  // 2.1.3-beta.30 (plan step L3.3, planning #491): the macOS and Linux packages carry the host files and a manifest
  // too, so a Mac or Linux app can add a machine; each is checked as the Windows package's are, before anything runs.
  it('a macOS or Linux package without the host files, or with a wrong one, fails before its helper is run', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const bare = check(platform, { [exe(platform)]: platform === 'linux' ? ELF : MACHO })
      const name = PACKAGES[platform].name
      expect(bare.problems, platform).toEqual(HOST_HELPERS.map((h: { id: string; what: string }) => `${join(RES, 'helper', h.id)} is missing: the ${name} package carries the ${h.what} there`))
      expect(bare.version).not.toHaveBeenCalled()
      const wrong = check(platform, packageFor(platform, { host: { [WINDOWS_ARM64_HELPER]: WIN_X64_FILES.helper } }))
      expect(wrong.problems, platform).toEqual([`${hostFile(WINDOWS_ARM64_HELPER)} is built for x64, not arm64`])
      expect(wrong.version).not.toHaveBeenCalled()
      const noManifest = check(platform, packageFor(platform, { manifest: null }))
      expect(noManifest.problems, platform).toEqual([`${manifestFile} is missing or empty`])
    }
  })

  it('--app-helper-only checks a macOS or Linux test package\'s own helper alone, and is refused for Windows', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const r = check(platform, { [exe(platform)]: platform === 'linux' ? ELF : MACHO }, undefined, { appHelperOnly: true })
      expect(r.problems, platform).toEqual([])
      expect(r.version).toHaveBeenCalledWith(exe(platform))
      expect(r.read).not.toHaveBeenCalled()
    }
    const win = check('win32', windowsPackage(), undefined, { appHelperOnly: true })
    expect(win.problems).toEqual(['the Windows package always carries the host helpers, so --app-helper-only is refused for it: it is for a macOS or Linux test package built without them'])
    expect(win.version).not.toHaveBeenCalled()
    expect(check('sunos' as Platform, {}).problems).toEqual(['no package is made on "sunos": only on win32, darwin, linux'])
    // The command takes that option and no other.
    expect(verifyArgs([])).toEqual({ appHelperOnly: false })
    expect(verifyArgs(['--app-helper-only'])).toEqual({ appHelperOnly: true })
    for (const argv of [['--app-helper'], ['--only-present'], ['dist'], ['--app-helper-only', 'x']]) expect('problem' in verifyArgs(argv), argv.join(' ')).toBe(true)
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

  it('each Windows app\'s own helper is checked for its PACKAGE\'s architecture, and one this machine cannot run is checked by reading only (2.1.3-beta.30, plan L10.3)', () => {
    const ARM_RES = join('dist', 'win-arm64-unpacked', 'resources')
    const armExe = join(ARM_RES, 'helper', 'aicc-helper.exe')
    const ARM_APP = Buffer.from(buildPe({ imports: STATIC_HELPER, machine: PE_ARM64 }).bytes)
    /** The Windows package fixture moved to `res`, with `appHelper` as its own helper. */
    const pkgAt = (res: string, appHelper: Buffer) => Object.fromEntries(Object.entries(windowsPackage({ exe: appHelper })).map(([k, v]) => [k.startsWith(RES) ? res + k.slice(RES.length) : k, v]))
    const run = (res: string, appHelper: Buffer, arch: string, version: ((f: string) => string) | null) => bundledHelperProblems(res, { platform: 'win32', expectedVersion: '0.1.0', fs: fakeFs(pkgAt(res, appHelper)), version, arch })
    // The arm64 app with an arm64 helper passes on the x64 build job, and nothing runs.
    expect(run(ARM_RES, ARM_APP, 'arm64', null)).toEqual([])
    // ...and where it can run (the arm64 install job), its version is asked for.
    const version = vi.fn(() => 'aicc-helper 0.1.0\n')
    expect(run(ARM_RES, ARM_APP, 'arm64', version)).toEqual([])
    expect(version).toHaveBeenCalledWith(armExe)
    // An x64 helper in the arm64 app fails, and the other way round.
    expect(run(ARM_RES, WIN_STATIC, 'arm64', null)).toEqual([`${armExe} is built for x64, not arm64, the machine type it is checked for.`])
    expect(run(RES, ARM_APP, 'x64', null)).toEqual([`${exe('win32')} is built for arm64, not x64, the machine type it is checked for.`])
    expect(run(ARM_RES, ARM_APP, 'ia32', null)).toEqual([`${armExe}: no Windows package of architecture "ia32" is made, only x64 and arm64`])
    // The package's architecture comes from its folder's name; the x64 job runs x64 only, Windows on Arm runs both.
    expect(resourcesArch('dist', ARM_RES, 'x64')).toBe('arm64')
    expect(resourcesArch('dist', RES, 'arm64')).toBe('x64')
    expect(resourcesArch('dist', join('dist', 'elsewhere', 'resources'), 'arm64')).toBe('arm64')
    expect(runsHere('arm64', 'x64', 'win32')).toBe(false)
    expect(runsHere('x64', 'x64', 'win32')).toBe(true)
    expect(runsHere('x64', 'arm64', 'win32')).toBe(true)
    expect(runsHere('arm64', 'arm64', 'win32')).toBe(true)
    expect(runsHere('x64', 'arm64', 'linux')).toBe(false)
    expect(runsHere('universal', 'arm64', 'darwin')).toBe(true)
    // main() takes the architecture per package, and runs the version only where it can.
    const src = readFileSync(join(ROOT, 'scripts', 'verify-bundled-helper.mjs'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toMatch(/const arch = resourcesArch\(dist, dir\)\n\s+const runs = runsHere\(arch\)/)
    expect(src).toMatch(/version: runs \? \(file\) => execFileSync\(file, \['version'\][^\n]*: null,\n\s+appHelperOnly,\n\s+arch,\n/)
  })

  it('a packaged Windows helper that names no DLL, is not x64, or cannot be read as a program fails before it is run', () => {
    const none = check('win32', windowsPackage({ exe: Buffer.from(buildPe().bytes) }))
    expect(none.problems).toEqual([`${exe('win32')} names no imported DLL, so this check would prove nothing about it.`])
    expect(none.version).not.toHaveBeenCalled()
    const x86 = check('win32', windowsPackage({ exe: Buffer.from(buildPe({ plus: false, imports: STATIC_HELPER }).bytes) }))
    expect(x86.problems).toEqual([`${exe('win32')} is built for x86, not x64, the machine type it is checked for.`])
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
    // The table, in the manifest's order, each with its own file check, is HOST_HELPERS (its own describe below).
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
    const winListed = { v: 1, package: 'win', files: [{ path: 'aicc-helper.exe', version: '0.1.0', sha256: sha256Hex(WIN_STATIC) }] }
    const named = check('win32', windowsPackage({ manifest: Buffer.from(JSON.stringify(winListed)) }))
    expect(named.problems).toHaveLength(1)
    expect(named.problems[0]).toMatch(/lists the app's own helper, which electron-builder signs in the package after the manifest is written/)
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

  it('the manifest is exactly {v: 1, package, files: [{path, version, sha256}, ...]}: every host file in the table\'s order; one fewer, one more or another order fail', () => {
    const x = sha256Hex(LINUX_STATIC)
    const a = sha256Hex(ARM_STATIC)
    const m = sha256Hex(MACOS_ARM64)
    const i = sha256Hex(MACOS_X64)
    const sha256: Record<string, string> = Object.fromEntries(Object.entries(HOST_BYTES).map(([p, b]) => [p, sha256Hex(b)]))
    const entry = (path: string, sha: string) => ({ path, version: '0.1.0', sha256: sha })
    const one = entry('linux-x64/aicc-helper', x)
    const two = entry('linux-arm64/aicc-helper', a)
    const three = entry('darwin-arm64/aicc-helper', m)
    const four = entry('darwin-x64/aicc-helper', i)
    // 2.1.3-beta.30: each Windows row's helper, then its two console files.
    const rest = ['windows-x64/aicc-helper.exe', 'windows-x64/conpty/conpty.dll', 'windows-x64/conpty/OpenConsole.exe', 'windows-arm64/aicc-helper.exe', 'windows-arm64/conpty/conpty.dll', 'windows-arm64/conpty/OpenConsole.exe'].map((p) => entry(p, sha256[p]))
    const all = [one, two, three, four, ...rest]
    expect(all.map((e) => e.path)).toEqual(HOST_FILES.map((f: { path: string }) => f.path))
    const good = { v: 1, package: 'win', files: all }
    /** null: no package asked for (a dev run's manifest). */
    const problems = (mf: unknown, pkg: string | null = 'win') => manifestProblems(typeof mf === 'string' ? mf : JSON.stringify(mf), { expectedVersion: '0.1.0', sha256, package: pkg ?? undefined })
    expect(problems(good)).toEqual([])
    expect(makeManifest({ version: '0.1.0', sha256, package: 'win' })).toEqual(good)
    expect(Object.keys(makeManifest({ version: '0.1.0', sha256, package: 'mac' }))).toEqual(['v', 'package', 'files'])
    // A manifest of what is there (a dev run's) names no package, and is checked so only when no package is asked for.
    expect(makeManifest({ version: '0.1.0', sha256 })).toEqual({ v: 1, files: all })
    expect(problems({ v: 1, files: all }, null)).toEqual([])
    // A hash given for a path the table does not have is never listed; the order is the table's.
    expect(makeManifest({ version: '0.1.0', sha256: { ...Object.fromEntries(rest.map((e) => [e.path, e.sha256])), [DARWIN_X64_HELPER]: i, 'linux-armv6/aicc-helper': x, [LINUX_HELPER]: x, [DARWIN_ARM64_HELPER]: m, [LINUX_ARM64_HELPER]: a, 'freebsd-x64/aicc-helper': x }, package: 'win' })).toEqual(good)
    expect(makeManifest({ version: '0.1.0', sha256: { [DARWIN_ARM64_HELPER]: m, [LINUX_HELPER]: x } })).toEqual({ v: 1, files: [one, three] })
    expect(manifestText(good)).toBe(`${JSON.stringify(good, null, 2)}\n`)
    expect(problems('not json')).toEqual(['is not JSON'])
    expect(problems([good])).toEqual(['is not a JSON object'])
    expect(problems({ ...good, extra: 1 })).toEqual(['has the fields extra, files, package, v, not exactly v, package and files'])
    expect(problems({ v: 1, files: all })).toEqual(['has the fields files, v, not exactly v, package and files'])
    expect(problems(good, null)).toEqual(['has the fields files, package, v, not exactly v and files'])
    expect(problems({ ...good, v: 2 })).toEqual(['is version 2, not 1'])
    // Another package's manifest is refused: the Mac rows' bytes differ between packages (plan choice C5).
    expect(problems({ ...good, package: 'mac' })).toEqual(['was written for the "mac" package, not "win": the Mac rows\' bytes differ between packages, so each package\'s manifest is its own (node scripts/write-helper-manifest.mjs --package win)'])
    for (const other of ['linux', 'Win', 'windows', '', null, 1]) expect(problems({ ...good, package: other }), String(other)).toHaveLength(1)
    expect(problems({ ...good, package: 'mac' }, 'mac')).toEqual([])
    expect(problems({ ...good, package: 'linux' }, 'linux')).toEqual([])
    expect(problems({ v: 1, package: 'win', files: {} })).toEqual(['files is not a list'])
    const count = (n: number) => [`lists ${n} files, not exactly 10 (the host files ${all.map((e) => e.path).join(', ')}, in that order)`]
    expect(problems({ ...good, files: [] })).toEqual(count(0))
    // One fewer: a package's manifest without any one host file fails, a Windows console file too.
    for (let k = 0; k < all.length; k++) expect(problems({ ...good, files: all.filter((_, j) => j !== k) }), all[k].path).toEqual(count(9))
    // The four of 2.1.3-beta.29 alone, and the two Linux files alone, fail.
    expect(problems({ ...good, files: [one, two, three, four] })).toEqual(count(4))
    expect(problems({ ...good, files: [one, two] })).toEqual(count(2))
    // One more: another row, or one of them listed twice.
    expect(problems({ ...good, files: [...all, entry('linux-armv6/aicc-helper', x)] })).toEqual(count(11))
    expect(problems({ ...good, files: [...all, four] })).toEqual(count(11))
    expect(problems({ ...good, files: [{ path: 'linux-x64/aicc-helper', version: '0.1.0' }, two, three, four, ...rest] })).toEqual(['its entry 1 has the fields path, version, not exactly path, version and sha256'])
    expect(problems({ ...good, files: [{ ...one, path: 'linux-helper' }, two, three, four, ...rest] })).toEqual(['its entry 1 names "linux-helper", not linux-x64/aicc-helper'])
    // In another order, each entry is refused in the other's place.
    expect(problems({ ...good, files: [two, one, three, four, ...rest] })).toEqual(['its entry 1 names "linux-arm64/aicc-helper", not linux-x64/aicc-helper', 'its entry 2 names "linux-x64/aicc-helper", not linux-arm64/aicc-helper'])
    expect(problems({ ...good, files: [one, two, four, three, ...rest] })).toEqual(['its entry 3 names "darwin-x64/aicc-helper", not darwin-arm64/aicc-helper', 'its entry 4 names "darwin-arm64/aicc-helper", not darwin-x64/aicc-helper'])
    expect(problems({ ...good, files: [one, three, two, four, ...rest] })).toEqual(['its entry 2 names "darwin-arm64/aicc-helper", not linux-arm64/aicc-helper', 'its entry 3 names "linux-arm64/aicc-helper", not darwin-arm64/aicc-helper'])
    expect(problems({ ...good, files: [four, three, two, one, ...rest] })).toEqual([
      'its entry 1 names "darwin-x64/aicc-helper", not linux-x64/aicc-helper',
      'its entry 2 names "darwin-arm64/aicc-helper", not linux-arm64/aicc-helper',
      'its entry 3 names "linux-arm64/aicc-helper", not darwin-arm64/aicc-helper',
      'its entry 4 names "linux-x64/aicc-helper", not darwin-x64/aicc-helper',
    ])
    // A Windows row's console files swapped, and the two Windows rows swapped whole.
    expect(problems({ ...good, files: [one, two, three, four, rest[0], rest[2], rest[1], ...rest.slice(3)] })).toEqual(['its entry 6 names "windows-x64/conpty/OpenConsole.exe", not windows-x64/conpty/conpty.dll', 'its entry 7 names "windows-x64/conpty/conpty.dll", not windows-x64/conpty/OpenConsole.exe'])
    expect(problems({ ...good, files: [one, two, three, four, ...rest.slice(3), ...rest.slice(0, 3)] })).toHaveLength(6)
    expect(problems({ ...good, files: [one, { ...two, version: '0.0.9' }, three, four, ...rest] })).toEqual(['its entry 2 says version "0.0.9", not 0.1.0'])
    expect(problems({ ...good, files: [one, two, { ...three, sha256: m.toUpperCase() }, four, ...rest] })).toEqual(['its entry 3 has a sha256 that is not 64 lower-case hex characters'])
    expect(problems({ ...good, files: [{ ...one, sha256: '0'.repeat(64) }, two, three, four, ...rest] })).toEqual([`its entry 1 says sha256 ${'0'.repeat(64)}, but the packaged linux-x64/aicc-helper's is ${x}`])
    // The arm64 entry holding the x86-64 file's hash, and the Intel Mac entry holding the x86-64 Linux file's (one file in two places), fail.
    expect(problems({ ...good, files: [one, { ...two, sha256: x }, three, four, ...rest] })).toEqual([`its entry 2 says sha256 ${x}, but the packaged linux-arm64/aicc-helper's is ${a}`])
    expect(problems({ ...good, files: [one, two, three, { ...four, sha256: x }, ...rest] })).toEqual([`its entry 4 says sha256 ${x}, but the packaged darwin-x64/aicc-helper's is ${i}`])
    // The arm64 row's console library holding the x64 one's hash.
    const armDll = 'windows-arm64/conpty/conpty.dll'
    expect(problems({ ...good, files: [one, two, three, four, ...rest.map((e) => (e.path === armDll ? { ...e, sha256: sha256['windows-x64/conpty/conpty.dll'] } : e))] })).toEqual([`its entry 9 says sha256 ${sha256['windows-x64/conpty/conpty.dll']}, but the packaged ${armDll}'s is ${sha256[armDll]}`])
    // The app's own helper, keyed by its path (2.1.3-beta.30): at the top of resources/helper/, in any case, after ./
    // and with either slash, it is refused wherever it is listed. A Windows row's helper in its own folder is listed (good, above).
    for (const path of ['aicc-helper.exe', 'AICC-HELPER.EXE', 'aicc-helper', 'Aicc-Helper', './aicc-helper.exe', '.\\aicc-helper.exe', './aicc-helper']) {
      expect(problems({ ...good, files: [...all, { ...one, path }] })[0], path).toMatch(/^lists the app's own helper/)
    }
    // Anywhere else it is not the app's helper: a path the table does not have, refused as one.
    for (const path of ['resources/helper/aicc-helper.exe', 'x/aicc-helper', 'aicc-helper.exe.sig']) expect(problems({ ...good, files: [...all, { ...one, path }] }), path).toEqual(count(11))
  })

  it('the writer makes the manifest the check accepts from every host file, for the package it is given, and refuses any one missing or not its row\'s kind of file before anything is packaged', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const all = { ...BY_SOURCE }
    const made = hostHelperManifest(all, cargo, { package: 'win' })
    expect(made.problems).toEqual([])
    const sha256 = Object.fromEntries(Object.entries(HOST_BYTES).map(([p, b]) => [p, sha256Hex(b)]))
    expect(made.text).toBe(manifestText(makeManifest({ version: '0.1.0', sha256, package: 'win' })))
    expect(JSON.parse(made.text!).files.map((f: { path: string }) => f.path)).toEqual(HOST_FILES.map((h: { path: string }) => h.path))
    expect(JSON.parse(made.text!).package).toBe('win')
    expect(manifestProblems(made.text!, { expectedVersion: '0.1.0', sha256, package: 'win' })).toEqual([])
    // And the whole package with it passes.
    expect(check('win32', windowsPackage({ manifest: Buffer.from(made.text!) })).problems).toEqual([])
    // A package needs every row: by default any one file missing stops it, a console file too.
    for (const f of HOST_FILES) expect(hostHelperManifest({ ...all, [f.source]: null }, cargo, { package: 'win' }), f.path).toEqual({ problems: [`${f.source} is missing or empty`] })
    expect(hostHelperManifest({ ...all, [DARWIN_X64_HELPER_SOURCE]: Buffer.alloc(0) }, cargo)).toEqual({ problems: [`${DARWIN_X64_HELPER_SOURCE} is missing or empty`] })
    expect(hostHelperManifest(null, cargo)).toEqual({ problems: HOST_FILES.map((f: { source: string }) => `${f.source} is missing or empty`) })
    // The four files of 2.1.3-beta.29 alone: the two Windows rows' six are named.
    const four = Object.fromEntries(HOST_FILES.slice(0, 4).map((f: { source: string }) => [f.source, all[f.source]]))
    expect(hostHelperManifest(four, cargo)).toEqual({ problems: HOST_FILES.slice(4).map((f: { source: string }) => `${f.source} is missing or empty`) })
    // Each is checked for its own row's kind of file.
    for (const [source, wrong, why] of [
      [LINUX_HELPER_SOURCE, buildElf({ needed: true }), ['names a shared library (a NEEDED entry), so it is not static']],
      [LINUX_ARM64_HELPER_SOURCE, LINUX_STATIC, ['is built for ELF machine 62, not AArch64 (183)']],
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

  // 2.1.3-beta.30 (plan step L3.3, planning #530): a Windows row is three files, each of the row's machine type, and
  // the helper's imports pass the import check for it. The fixtures are headers only (pe-image.ts).
  it('the writer refuses a Windows row in which any of its three files is not of the row\'s machine type, and an arm64 helper that fails the import check', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const all = { ...BY_SOURCE }
    const armDll = 'helper/target/helper-windows-arm64/conpty/conpty.dll'
    const armConsole = 'helper/target/helper-windows-arm64/conpty/OpenConsole.exe'
    const x64Console = 'helper/target/helper-windows-x64/conpty/OpenConsole.exe'
    expect([WINDOWS_X64_HELPER_SOURCE, WINDOWS_ARM64_HELPER_SOURCE]).toEqual(['helper/target/helper-windows-x64/aicc-helper.exe', 'helper/target/helper-windows-arm64/aicc-helper.exe'])
    for (const [source, wrong, why] of [
      // An x64 console library in the arm64 row: the case emulation would hide on a Windows on Arm PC.
      [armDll, WIN_X64_FILES.dll, ['is built for x64, not arm64']],
      [armConsole, WIN_X64_FILES.console, ['is built for x64, not arm64']],
      [x64Console, WIN_ARM64_FILES.console, ['is built for arm64, not x64']],
      // The x64 helper in the arm64 row's place, and the other way round.
      [WINDOWS_ARM64_HELPER_SOURCE, WIN_X64_FILES.helper, ['is built for x64, not arm64']],
      [WINDOWS_X64_HELPER_SOURCE, WIN_ARM64_FILES.helper, ['is built for arm64, not x64']],
      // A 32-bit program, a Linux program, a cut header.
      [WINDOWS_ARM64_HELPER_SOURCE, Buffer.from(buildPe({ plus: false, machine: PE_ARM64, imports: STATIC_HELPER }).bytes), ['is not a 64-bit Windows program (PE32+)']],
      [armDll, ARM_STATIC, ['is not a Windows program (no MZ header)']],
      [armConsole, WIN_ARM64_FILES.console.subarray(0, 0x40 + 24 + 100), ['has its PE header at offset 64, inside its DOS header or too near the end of the file to hold it']],
      // The arm64 helper that does not carry its own C runtime: the import check, for arm64.
      [WINDOWS_ARM64_HELPER_SOURCE, Buffer.from(buildPe({ machine: PE_ARM64, imports: ['kernel32.dll', 'VCRUNTIME140.dll'] }).bytes), ["does not carry its own C runtime: it imports VCRUNTIME140.dll. Windows cannot start it on a PC without Microsoft's Visual C++ runtime. All its imports: kernel32.dll, VCRUNTIME140.dll."]],
      [WINDOWS_ARM64_HELPER_SOURCE, Buffer.from(buildPe({ machine: PE_ARM64 }).bytes), ['names no imported DLL, so this check would prove nothing about it.']],
    ] as Array<[string, Buffer, string[]]>) {
      expect(hostHelperManifest({ ...all, [source]: wrong }, cargo, { package: 'win' }), `${source}: ${why[0]}`).toEqual({ problems: why.map((w) => `${source} ${w}`) })
    }
    // A console file is not held to the import rules: it ships as node-pty ships it, and only its machine type is its row's rule.
    expect(hostHelperManifest({ ...all, [armDll]: Buffer.from(asLibrary(buildPe({ machine: PE_ARM64, imports: ['VCRUNTIME140.dll'] }).bytes)) }, cargo, { package: 'win' }).problems).toEqual([])
    expect(hostHelperManifest({ ...all, [armConsole]: Buffer.from(buildPe({ machine: PE_ARM64 }).bytes) }, cargo, { package: 'win' }).problems).toEqual([])
  })

  it('every package\'s manifest names its package, and only the two Mac rows may differ between them (plan choice C5)', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    // build-macos signs the two Mac host helpers again with the Developer ID: other bytes, the same kind of file.
    const macSigned = { [DARWIN_ARM64_HELPER_SOURCE]: buildMacho({ body: [21, 22] }), [DARWIN_X64_HELPER_SOURCE]: buildMacho({ cpu: MACHO_CPU_X86_64, body: [23, 24] }) }
    const made: Record<string, { v: number; package: string; files: Array<{ path: string; sha256: string }> }> = {}
    for (const pkg of PACKAGE_IDS as string[]) {
      const r = hostHelperManifest({ ...BY_SOURCE, ...(pkg === 'mac' ? macSigned : {}) }, cargo, { package: pkg })
      expect(r.problems, pkg).toEqual([])
      made[pkg] = JSON.parse(r.text!)
      expect(made[pkg].package).toBe(pkg)
    }
    expect(Object.keys(made)).toEqual(['win', 'mac', 'linux'])
    const differ = (p: string, q: string) => made[p].files.filter((f, k) => f.sha256 !== made[q].files[k].sha256).map((f) => f.path)
    expect(differ('win', 'linux')).toEqual([])
    expect(differ('win', 'mac')).toEqual([DARWIN_ARM64_HELPER, DARWIN_X64_HELPER])
    expect(made.win.files.map((f) => f.path)).toEqual(made.mac.files.map((f) => f.path))
    // Each passes in its own package, and another package's fails there, by its package even where every hash holds.
    const macBytes = { [DARWIN_ARM64_HELPER]: macSigned[DARWIN_ARM64_HELPER_SOURCE], [DARWIN_X64_HELPER]: macSigned[DARWIN_X64_HELPER_SOURCE] }
    const text = (pkg: string) => Buffer.from(manifestText(made[pkg]))
    expect(check('darwin', packageFor('darwin', { macArm: macBytes[DARWIN_ARM64_HELPER], macX64: macBytes[DARWIN_X64_HELPER], manifest: text('mac') })).problems).toEqual([])
    expect(check('linux', packageFor('linux', { manifest: text('linux') })).problems).toEqual([])
    expect(check('win32', packageFor('win32', { manifest: text('win') })).problems).toEqual([])
    expect(check('win32', packageFor('win32', { manifest: text('linux') })).problems).toEqual([`${manifestFile} was written for the "linux" package, not "win": the Mac rows' bytes differ between packages, so each package's manifest is its own (node scripts/write-helper-manifest.mjs --package win)`])
    expect(check('darwin', packageFor('darwin', { manifest: text('win') })).problems).toHaveLength(1)
    // The Windows package's manifest in a mac package whose Mac rows were signed again: refused.
    expect(check('darwin', packageFor('darwin', { macArm: macBytes[DARWIN_ARM64_HELPER], macX64: macBytes[DARWIN_X64_HELPER], manifest: Buffer.from(manifestText({ ...made.win, package: 'mac' })) })).problems).toEqual([
      `${manifestFile} its entry 3 says sha256 ${made.win.files[2].sha256}, but the packaged ${DARWIN_ARM64_HELPER}'s is ${made.mac.files[2].sha256}`,
      `${manifestFile} its entry 4 says sha256 ${made.win.files[3].sha256}, but the packaged ${DARWIN_X64_HELPER}'s is ${made.mac.files[3].sha256}`,
    ])
  })

  it('a dev run, each leg of the remote helper device check (the helper of its own row) and a build job list what they have: --only-present', () => {
    const cargo = '[package]\nname = "aicc-helper"\nversion = "0.1.0"\n'
    const x64Only = hostHelperManifest({ [LINUX_HELPER_SOURCE]: LINUX_STATIC }, cargo, { onlyPresent: true })
    expect(x64Only).toEqual({ problems: [], text: manifestText({ v: 1, files: [{ path: LINUX_HELPER, version: '0.1.0', sha256: sha256Hex(LINUX_STATIC) }] }) })
    // The macOS job's two files, in the table's order.
    const macs = hostHelperManifest({ [DARWIN_X64_HELPER_SOURCE]: MACOS_X64, [DARWIN_ARM64_HELPER_SOURCE]: MACOS_ARM64 }, cargo, { onlyPresent: true })
    expect(JSON.parse(macs.text!).files.map((f: { path: string }) => f.path)).toEqual([DARWIN_ARM64_HELPER, DARWIN_X64_HELPER])
    // A Windows row is listed whole, its three files, or not at all (2.1.3-beta.30): a host is given all three.
    const winRow = Object.fromEntries(HOST_FILES.filter((f: { row: { id: string } }) => f.row.id === 'windows-arm64').map((f: { source: string }) => [f.source, BY_SOURCE[f.source]]))
    expect(JSON.parse(hostHelperManifest(winRow, cargo, { onlyPresent: true }).text!).files.map((f: { path: string }) => f.path)).toEqual(['windows-arm64/aicc-helper.exe', 'windows-arm64/conpty/conpty.dll', 'windows-arm64/conpty/OpenConsole.exe'])
    expect(hostHelperManifest({ [WINDOWS_ARM64_HELPER_SOURCE]: WIN_ARM64_FILES.helper }, cargo, { onlyPresent: true })).toEqual({ problems: WINDOWS_CONSOLE_FILES.map((f: string) => `helper/target/helper-windows-arm64/${f} is missing or empty: the windows-arm64 row is listed whole or not at all`) })
    // Still at least one, and each one there still checked.
    expect(hostHelperManifest({}, cargo, { onlyPresent: true })).toEqual({ problems: [`no host helper is there: ${HOST_HELPERS.map((h: { source: string }) => h.source).join(', ')}`] })
    expect(hostHelperManifest({ [LINUX_HELPER_SOURCE]: ARM_STATIC }, cargo, { onlyPresent: true })).toEqual({ problems: [`${LINUX_HELPER_SOURCE} is built for ELF machine 183, not x86-64 (62)`] })
    expect(hostHelperManifest({ [DARWIN_ARM64_HELPER_SOURCE]: MACOS_X64 }, cargo, { onlyPresent: true })).toEqual({ problems: [`${DARWIN_ARM64_HELPER_SOURCE} is built for Mach-O CPU 0x01000007, not arm64 (0x0100000c)`] })
    // A package from such a manifest fails the packaged check: it names no package.
    expect(check('win32', windowsPackage({ manifest: Buffer.from(x64Only.text!) })).problems).toEqual([`${manifestFile} has the fields files, v, not exactly v, package and files`])
    // A package's manifest is never one of what is there, and the package is one of the three.
    expect(hostHelperManifest(BY_SOURCE, cargo, { onlyPresent: true, package: 'win' })).toEqual({ problems: ["a package's manifest lists every row, so --package and --only-present do not go together"] })
    expect(hostHelperManifest(BY_SOURCE, cargo, { package: 'msi' })).toEqual({ problems: ['--package takes win, mac, linux, not "msi"'] })
  })

  it('the writer takes --package win|mac|linux for a package, or --only-present, one of the two and nothing else', () => {
    expect(PACKAGE_IDS).toEqual(['win', 'mac', 'linux'])
    expect(PACKAGES).toEqual({ win32: { id: 'win', name: 'Windows' }, darwin: { id: 'mac', name: 'macOS' }, linux: { id: 'linux', name: 'Linux' } })
    for (const pkg of ['win', 'mac', 'linux']) {
      expect(writerArgs(['--package', pkg])).toEqual({ onlyPresent: false, package: pkg })
      expect(writerArgs([`--package=${pkg}`])).toEqual({ onlyPresent: false, package: pkg })
    }
    expect(writerArgs(['--only-present'])).toEqual({ onlyPresent: true })
    expect(writerArgs([])).toEqual({ problem: "a package's manifest names its package: give --package (or --only-present for a dev run)" })
    expect(writerArgs(['--package', 'win', '--only-present'])).toEqual({ problem: "a package's manifest lists every row, so --package and --only-present do not go together" })
    expect(writerArgs(['--package'])).toEqual({ problem: '--package takes win, mac, linux, not nothing' })
    for (const argv of [['--package', 'msi'], ['--package', 'Win'], ['--package='], ['--package', 'win', '--package', 'mac'], ['--only-present', '--only-present'], ['--present'], ['win']]) {
      expect('problem' in writerArgs(argv), argv.join(' ')).toBe(true)
    }
  })
})

// 2.1.3-beta.29 (plan section 5.1, aicc_planning#490): the Windows package
// carries four host helpers, one per row of the host table, each checked for
// its own kind of file by reading fixed offsets: ELF64 for the two 64-bit Linux
// rows, a thin signed Mach-O for the two macOS rows. The 32-bit ARM Linux row
// (ELF32 ARM hard-float) is on HOLD (plan step L5.11); its check stays, on a
// check of its own (ARMV7_CHECK).
describe('verify-bundled-helper: the host helpers\' file checks (2.1.3-beta.29)', () => {
  const MAC_ARM = buildMacho({ body: [1, 2, 3] })
  const MAC_X64 = buildMacho({ cpu: MACHO_CPU_X86_64, body: [4, 5, 6] })
  const checkOf = (id: string) => HOST_HELPERS.find((h: { id: string }) => h.id === id)!.check

  it('the table: six rows in the manifest\'s order, each with its folder, its source, its file check and how a problem names it', () => {
    const console = (id: string, what: string) => WINDOWS_CONSOLE_FILES.map((f: string) => ({ path: `${id}/${f}`, source: `helper/target/helper-${id}/${f}`, what: `${f.split('/').pop()} of the ${what}` }))
    expect(HOST_HELPERS).toEqual([
      { id: 'linux-x64', os: 'Linux', path: LINUX_HELPER, source: LINUX_HELPER_SOURCE, check: { kind: 'elf64', machine: 62 }, what: 'static x86-64 Linux helper' },
      { id: 'linux-arm64', os: 'Linux', path: LINUX_ARM64_HELPER, source: LINUX_ARM64_HELPER_SOURCE, check: { kind: 'elf64', machine: 183 }, what: 'static AArch64 Linux helper' },
      { id: 'darwin-arm64', os: 'Darwin', path: DARWIN_ARM64_HELPER, source: DARWIN_ARM64_HELPER_SOURCE, check: { kind: 'mach-o', cpu: 0x0100000c }, what: 'arm64 macOS helper' },
      { id: 'darwin-x64', os: 'Darwin', path: DARWIN_X64_HELPER, source: DARWIN_X64_HELPER_SOURCE, check: { kind: 'mach-o', cpu: 0x01000007 }, what: 'x86-64 macOS helper' },
      // 2.1.3-beta.30 (plan step L3.1): each Windows row's helper, with its two console files beside it.
      { id: 'windows-x64', os: 'Windows', path: WINDOWS_X64_HELPER, source: WINDOWS_X64_HELPER_SOURCE, check: { kind: 'pe64', machine: 0x8664 }, what: 'x64 Windows helper', extraFiles: console('windows-x64', 'x64 Windows helper') },
      { id: 'windows-arm64', os: 'Windows', path: WINDOWS_ARM64_HELPER, source: WINDOWS_ARM64_HELPER_SOURCE, check: { kind: 'pe64', machine: 0xaa64 }, what: 'arm64 Windows helper', extraFiles: console('windows-arm64', 'arm64 Windows helper') },
    ])
    expect(WINDOWS_CONSOLE_FILES).toEqual(['conpty/conpty.dll', 'conpty/OpenConsole.exe'])
    expect([DARWIN_ARM64_HELPER, DARWIN_X64_HELPER]).toEqual(['darwin-arm64/aicc-helper', 'darwin-x64/aicc-helper'])
    expect([DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER_SOURCE]).toEqual(['helper/target/helper-darwin-arm64/aicc-helper', 'helper/target/helper-darwin-x64/aicc-helper'])
    // No row takes the 32-bit ARM check while that row is on HOLD (plan step L5.11).
    expect(HOST_HELPERS.filter((h: { check: { kind: string } }) => h.check.kind === 'elf32-arm-hard-float')).toEqual([])
    // Each row's folder is its id.
    for (const h of HOST_HELPERS) expect(h.path, h.id).toBe(`${h.id}/${h.os === 'Windows' ? 'aicc-helper.exe' : 'aicc-helper'}`)
    expect(Object.isFrozen(HOST_HELPERS) && HOST_HELPERS.every((h: { extraFiles?: object[] }) => Object.isFrozen(h) && (h.extraFiles ?? []).every((f) => Object.isFrozen(f)))).toBe(true)
    // The flat list of every file the manifest lists: each row's helper, then the files beside it.
    expect(HOST_FILES.map((f: { path: string; helper: boolean; row: { id: string } }) => [f.row.id, f.path, f.helper])).toEqual([
      ['linux-x64', LINUX_HELPER, true], ['linux-arm64', LINUX_ARM64_HELPER, true], ['darwin-arm64', DARWIN_ARM64_HELPER, true], ['darwin-x64', DARWIN_X64_HELPER, true],
      ['windows-x64', WINDOWS_X64_HELPER, true], ['windows-x64', 'windows-x64/conpty/conpty.dll', false], ['windows-x64', 'windows-x64/conpty/OpenConsole.exe', false],
      ['windows-arm64', WINDOWS_ARM64_HELPER, true], ['windows-arm64', 'windows-arm64/conpty/conpty.dll', false], ['windows-arm64', 'windows-arm64/conpty/OpenConsole.exe', false],
    ])
    expect(Object.isFrozen(HOST_FILES)).toBe(true)
  })

  // 2.1.3-beta.30 (plan step L3.3): a 64-bit Windows file (PE32+) of the row's machine type, read from fixed offsets.
  it('a 64-bit Windows program or library of the row\'s machine type passes; the other machine, a 32-bit one and anything that is not PE32+ fail', () => {
    const checkOf2 = (id: string) => HOST_HELPERS.find((h: { id: string }) => h.id === id)!.check
    for (const [machine, files] of [[PE_X64, WIN_X64_FILES], [PE_ARM64, WIN_ARM64_FILES]] as const) {
      for (const b of [files.helper, files.dll, files.console]) expect(pe64Problems(b, machine)).toEqual([])
    }
    expect(hostFileProblems(WIN_X64_FILES.dll, checkOf2('windows-x64'))).toEqual([])
    // An x64 console library in the arm64 row, and an arm64 one in the x64 row.
    expect(hostFileProblems(WIN_X64_FILES.dll, checkOf2('windows-arm64'))).toEqual(['is built for x64, not arm64'])
    expect(hostFileProblems(WIN_ARM64_FILES.dll, checkOf2('windows-x64'))).toEqual(['is built for arm64, not x64'])
    expect(pe64Problems(Buffer.from(buildPe({ plus: false, imports: ['kernel32.dll'] }).bytes), PE_X64)).toEqual(['is built for x86, not x64'])
    expect(pe64Problems(Buffer.from(buildPe({ plus: false, machine: PE_X64, imports: ['kernel32.dll'] }).bytes), PE_X64)).toEqual(['is not a 64-bit Windows program (PE32+)'])
    expect(pe64Problems(LINUX_STATIC, PE_X64)).toEqual(['is not a Windows program (no MZ header)'])
    expect(pe64Problems(MACOS_ARM64, PE_ARM64)).toEqual(['is not a Windows program (no MZ header)'])
    expect(pe64Problems(Buffer.concat([MZ, Buffer.alloc(100)]), PE_X64)).toEqual(['has its PE header at offset 0, inside its DOS header or too near the end of the file to hold it'])
    const moved = Buffer.from(WIN_X64_FILES.helper)
    moved.writeUInt32LE(0x00004551, 0x40)
    expect(pe64Problems(moved, PE_X64)).toEqual(['has no PE signature at offset 64'])
    const small = Buffer.from(WIN_X64_FILES.helper)
    small.writeUInt16LE(100, 0x40 + 20)
    expect(pe64Problems(small, PE_X64)).toEqual(["has an optional header of 100 bytes, less than PE32+'s 112 or past the end of the file"])
    // PE files on every other row, and ELF and Mach-O files on the Windows rows.
    for (const id of ['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64']) expect(hostFileProblems(WIN_X64_FILES.helper, checkOf2(id)), id).toHaveLength(1)
    for (const id of ['windows-x64', 'windows-arm64']) for (const b of [LINUX_STATIC, ARM_STATIC, MACOS_ARM64, MACOS_X64]) expect(hostFileProblems(b, checkOf2(id)), id).toEqual(['is not a Windows program (no MZ header)'])
  })

  it('a Windows row\'s helper also passes the import check for its machine type; its console files are held to their machine type alone', () => {
    const file = (path: string) => HOST_FILES.find((f: { path: string }) => f.path === path)!
    expect(hostFileCheckProblems(WIN_ARM64_FILES.helper, file(WINDOWS_ARM64_HELPER))).toEqual([])
    expect(hostFileCheckProblems(WIN_X64_FILES.helper, file(WINDOWS_X64_HELPER))).toEqual([])
    const crt = Buffer.from(buildPe({ machine: PE_ARM64, imports: TODAYS_HELPER }).bytes)
    expect(hostFileCheckProblems(crt, file(WINDOWS_ARM64_HELPER))[0]).toMatch(/^does not carry its own C runtime: it imports VCRUNTIME140\.dll/)
    expect(hostFileCheckProblems(crt, file('windows-arm64/conpty/OpenConsole.exe'))).toEqual([])
    // The machine type comes first: a wrong one is named once, not again by the import check.
    expect(hostFileCheckProblems(WIN_X64_FILES.helper, file(WINDOWS_ARM64_HELPER))).toEqual(['is built for x64, not arm64'])
    // A file the import check cannot read, past the header check.
    const noImports = Buffer.from(WIN_ARM64_FILES.helper)
    noImports.writeUInt16LE(0, 0x40 + 6)
    expect(hostFileCheckProblems(noImports, file(WINDOWS_ARM64_HELPER))[0]).toMatch(/^cannot be read as a Windows program: /)
    // The other rows' files are held to their kind alone, as before.
    expect(hostFileCheckProblems(LINUX_STATIC, file(LINUX_HELPER))).toEqual([])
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

  it('an ELF64 file on the 32-bit ARM check fails, and each Linux row keeps its own ELF64 check', () => {
    const armv7 = ARMV7_CHECK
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
  const ARMV7 = ARMV7_CHECK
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

// The whole Windows package from 2.1.3-beta.29: the helper, four host helpers,
// each alone in the folder named by its row's id, and their manifest.
describe('verify-bundled-helper: the Windows package carries all four host helpers (2.1.3-beta.29)', () => {
  it('a package with three of the four, or the two Linux files only, fails, naming each folder that is missing, and the Windows helper is not run', () => {
    for (const [gone, folder, what] of [
      ['linux', linuxFolder, 'static x86-64 Linux helper'],
      ['arm', armFolder, 'static AArch64 Linux helper'],
      ['macArm', macArmFolder, 'arm64 macOS helper'],
      ['macX64', macX64Folder, 'x86-64 macOS helper'],
    ] as const) {
      const { problems, version } = check('win32', windowsPackage({ [gone]: null, manifest: manifestFor(LINUX_STATIC) }))
      expect(problems, gone).toEqual([`${folder} is missing: the Windows package carries the ${what} there`])
      expect(version).not.toHaveBeenCalled()
    }
    const twoOnly = check('win32', windowsPackage({ macArm: null, macX64: null, manifest: manifestFor(LINUX_STATIC) }))
    expect(twoOnly.problems).toEqual([
      `${macArmFolder} is missing: the Windows package carries the arm64 macOS helper there`,
      `${macX64Folder} is missing: the Windows package carries the x86-64 macOS helper there`,
    ])
  })

  it('a package with a fifth folder, or more beside a host helper, fails', () => {
    const fifth = check('win32', windowsPackage({ more: { [join(RES, 'helper', 'linux-armv6', 'aicc-helper')]: ARMV7_STATIC } }))
    expect(fifth.problems).toEqual([`${join(RES, 'helper')} holds more than the helper: linux-armv6`])
    expect(fifth.version).not.toHaveBeenCalled()
    expect(check('win32', windowsPackage({ more: { [join(macArmFolder, 'aicc-fake-cli')]: MACOS_ARM64 } })).problems).toEqual([`${macArmFolder} holds more than the macOS helper: aicc-fake-cli`])
    expect(check('win32', windowsPackage({ more: { [join(armFolder, 'aicc-helper.sig')]: ARM_STATIC } })).problems).toEqual([`${armFolder} holds more than the Linux helper: aicc-helper.sig`])
    expect(check('win32', windowsPackage({ macX64: Buffer.alloc(0) })).problems).toEqual([`${macX64Helper} is empty or not a file`])
  })

  it('a file that is not its row\'s kind fails in its place, even when the manifest holds its hash, and the Windows helper is not run', () => {
    for (const [over, file, why] of [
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
    expect(wrong.problems).toEqual([`${manifestFile} its entry 4 says sha256 ${sha256Hex(otherMac)}, but the packaged darwin-x64/aicc-helper's is ${sha256Hex(MACOS_X64)}`])
    expect(wrong.version).not.toHaveBeenCalled()
    const files = JSON.parse(manifestFor(LINUX_STATIC).toString('utf8')).files
    const swapped = check('win32', windowsPackage({ manifest: Buffer.from(JSON.stringify({ v: 1, package: 'win', files: [files[0], files[2], files[1], ...files.slice(3)] })) }))
    expect(swapped.problems).toEqual([
      `${manifestFile} its entry 2 names "darwin-arm64/aicc-helper", not linux-arm64/aicc-helper`,
      `${manifestFile} its entry 3 names "linux-arm64/aicc-helper", not darwin-arm64/aicc-helper`,
    ])
  })
})

// 2.1.3-beta.30 (plan steps L3.1 and L3.3, planning #492 and #530): every package
// carries the two Windows rows, three files each, read and never run, so any
// runner checks the arm64 files too.
describe('verify-bundled-helper: the two Windows rows, three files each, in every package (2.1.3-beta.30)', () => {
  const x64Folder = join(RES, 'helper', 'windows-x64')
  const armFolder64 = join(RES, 'helper', 'windows-arm64')

  it('a package without a Windows row, or without one of its console files, fails naming it, and nothing is run', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      const name = PACKAGES[platform].name
      const gone = check(platform, packageFor(platform, { host: { [WINDOWS_ARM64_HELPER]: null, 'windows-arm64/conpty/conpty.dll': null, 'windows-arm64/conpty/OpenConsole.exe': null } }))
      expect(gone.problems, platform).toEqual([`${armFolder64} is missing: the ${name} package carries the arm64 Windows helper there`])
      expect(gone.version).not.toHaveBeenCalled()
      const noDll = check(platform, packageFor(platform, { host: { 'windows-x64/conpty/conpty.dll': null } }))
      expect(noDll.problems, platform).toEqual([`${hostFile('windows-x64/conpty/conpty.dll')} is missing`])
      expect(noDll.version).not.toHaveBeenCalled()
      const noConpty = check(platform, packageFor(platform, { host: { 'windows-arm64/conpty/conpty.dll': null, 'windows-arm64/conpty/OpenConsole.exe': null } }))
      expect(noConpty.problems, platform).toEqual([`${hostFile('windows-arm64/conpty/conpty.dll')} is missing`, `${hostFile('windows-arm64/conpty/OpenConsole.exe')} is missing`])
      const noHelper = check(platform, packageFor(platform, { host: { [WINDOWS_X64_HELPER]: null } }))
      expect(noHelper.problems, platform).toEqual([`${hostFile(WINDOWS_X64_HELPER)} is missing`])
      expect(check(platform, packageFor(platform, { host: { 'windows-arm64/conpty/OpenConsole.exe': Buffer.alloc(0) } })).problems).toEqual([`${hostFile('windows-arm64/conpty/OpenConsole.exe')} is empty or not a file`])
    }
  })

  it('a Windows row\'s folder holds its helper and its conpty folder, and that its two console files, nothing else', () => {
    expect(check('win32', windowsPackage({ more: { [join(x64Folder, 'aicc-fake-cli.exe')]: WIN_STATIC } })).problems).toEqual([`${x64Folder} holds more than the Windows helper and its console files: aicc-fake-cli.exe`])
    expect(check('darwin', packageFor('darwin', { more: { [join(armFolder64, 'conpty', 'conpty.pdb')]: MZ } })).problems).toEqual([`${join(armFolder64, 'conpty')} holds more than the Windows helper and its console files: conpty.pdb`])
    // The console files beside the helper, not in conpty/, are refused, and their own places named as missing.
    const flat = check('linux', packageFor('linux', { host: { 'windows-x64/conpty/conpty.dll': null, 'windows-x64/conpty/OpenConsole.exe': null }, more: { [join(x64Folder, 'conpty.dll')]: WIN_X64_FILES.dll, [join(x64Folder, 'OpenConsole.exe')]: WIN_X64_FILES.console } }))
    expect(flat.problems).toEqual([
      `${x64Folder} holds more than the Windows helper and its console files: conpty.dll, OpenConsole.exe`,
      `${hostFile('windows-x64/conpty/conpty.dll')} is missing`,
      `${hostFile('windows-x64/conpty/OpenConsole.exe')} is missing`,
    ])
  })

  it('each of the three files must be of its row\'s machine type, the helper must pass the import check for it, and none is run', () => {
    for (const [path, wrong, why] of [
      // An x64 console library in the arm64 row: on a Windows on Arm PC emulation would hide it.
      ['windows-arm64/conpty/conpty.dll', WIN_X64_FILES.dll, ['is built for x64, not arm64']],
      ['windows-arm64/conpty/OpenConsole.exe', WIN_X64_FILES.console, ['is built for x64, not arm64']],
      ['windows-x64/conpty/conpty.dll', WIN_ARM64_FILES.dll, ['is built for arm64, not x64']],
      [WINDOWS_ARM64_HELPER, WIN_X64_FILES.helper, ['is built for x64, not arm64']],
      [WINDOWS_X64_HELPER, LINUX_STATIC, ['is not a Windows program (no MZ header)']],
      [WINDOWS_ARM64_HELPER, Buffer.from(buildPe({ machine: PE_ARM64, imports: ['kernel32.dll', 'VCRUNTIME140.dll'] }).bytes), ["does not carry its own C runtime: it imports VCRUNTIME140.dll. Windows cannot start it on a PC without Microsoft's Visual C++ runtime. All its imports: kernel32.dll, VCRUNTIME140.dll."]],
    ] as Array<[string, Buffer, string[]]>) {
      for (const platform of ['win32', 'darwin'] as const) {
        const { problems, version } = check(platform, packageFor(platform, { host: { [path]: wrong } }))
        expect(problems, `${platform} ${path}: ${why[0]}`).toEqual(why.map((w) => `${hostFile(path)} ${w}`))
        expect(version).not.toHaveBeenCalled()
      }
    }
    // The two rows swapped whole: each file is refused in the other's place.
    const swapped = check('win32', windowsPackage({ host: {
      [WINDOWS_X64_HELPER]: WIN_ARM64_FILES.helper, 'windows-x64/conpty/conpty.dll': WIN_ARM64_FILES.dll, 'windows-x64/conpty/OpenConsole.exe': WIN_ARM64_FILES.console,
      [WINDOWS_ARM64_HELPER]: WIN_X64_FILES.helper, 'windows-arm64/conpty/conpty.dll': WIN_X64_FILES.dll, 'windows-arm64/conpty/OpenConsole.exe': WIN_X64_FILES.console,
    } }))
    expect(swapped.problems).toHaveLength(6)
  })

  it('a console file that is not the one the manifest names fails by its hash', () => {
    const other = Buffer.from(asLibrary(buildPe({ machine: PE_ARM64, imports: ['kernel32.dll', 'advapi32.dll'] }).bytes))
    const r = check('win32', windowsPackage({ manifest: manifestFor(LINUX_STATIC, ARM_STATIC, '0.1.0', { host: { 'windows-arm64/conpty/conpty.dll': other } }) }))
    expect(r.problems).toEqual([`${manifestFile} its entry 9 says sha256 ${sha256Hex(other)}, but the packaged windows-arm64/conpty/conpty.dll's is ${sha256Hex(WIN_ARM64_FILES.dll)}`])
    expect(r.version).not.toHaveBeenCalled()
  })
})
