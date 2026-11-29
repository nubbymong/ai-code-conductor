import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'

/**
 * The Windows app exe's ProductVersion string (aicc_planning#457).
 *
 * The installer is built in CI only, so these tests run electron-builder's own
 * resource-edit-then-sign step (app-builder-lib WinPackager.signApp, which
 * edits the exe's version resource and then signs it) on a small stand-in exe,
 * with the afterPack and afterSign hooks package.json names, loaded the way
 * electron-builder loads them. Only the signing itself is replaced: a stand-in
 * records what the exe says at the moment it would be signed.
 */

const root = resolve(__dirname, '../../..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8'))
const requireHere = createRequire(join(root, 'package.json'))
// The app-builder-lib electron-builder runs, and the resedit it edits exes with.
const builderLibPkg = requireHere.resolve('app-builder-lib/package.json', {
  paths: [dirname(requireHere.resolve('electron-builder/package.json'))],
})
const requireBuilderLib = createRequire(builderLibPkg)
// Through the package's own entry: loading winPackager alone trips its import cycle.
const { WinPackager, AppInfo } = requireBuilderLib('./out/index')
const ResEdit = requireBuilderLib('resedit')

type Hook = (context: unknown) => Promise<void>
type Numbers = [number, number, number, number]
type ExeVersion = { strings: Record<string, string>; product: Numbers; file: Numbers }

/** The four numbers in a pair of VS_FIXEDFILEINFO words. */
function numbers(ms: number, ls: number): Numbers {
  return [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff]
}

/** What Windows reads from an exe's version resource. */
function readExe(file: string): ExeVersion {
  const exe = ResEdit.NtExecutable.from(readFileSync(file), { ignoreCert: true })
  const info = ResEdit.Resource.VersionInfo.fromEntries(ResEdit.NtExecutableResource.from(exe).entries)[0]
  const fixed = info.fixedInfo
  return {
    strings: info.getStringValues({ lang: 1033, codepage: 1200 }),
    product: numbers(fixed.productVersionMS, fixed.productVersionLS),
    file: numbers(fixed.fileVersionMS, fixed.fileVersionLS),
  }
}

/** A small exe whose version resource is laid out as electron.exe's is (one en-US string table). */
function writeExe(file: string, version: string): void {
  const exe = ResEdit.NtExecutable.createEmpty(false, false)
  const res = ResEdit.NtExecutableResource.from(exe)
  const info = ResEdit.Resource.VersionInfo.createEmpty()
  info.lang = 1033
  // The numbers first: resedit's number setters also rewrite the strings.
  info.setFileVersion(version)
  info.setProductVersion(version)
  info.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Electron', FileVersion: version, ProductVersion: version })
  info.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  writeFileSync(file, Buffer.from(exe.generate()))
}

/** A hook package.json names, loaded as electron-builder loads it (the named export first). */
function hookFromConfig(name: 'afterPack' | 'afterSign'): Hook | null {
  const ref = pkg.build[name]
  if (typeof ref !== 'string') return null
  const mod = requireHere(resolve(root, ref))
  return mod[name] ?? mod.default ?? mod
}

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'aicc-exe-version-'))
  // electron-builder adds a CI build number to the four-number form; none here.
  for (const name of ['BUILD_NUMBER', 'TRAVIS_BUILD_NUMBER', 'APPVEYOR_BUILD_NUMBER', 'CIRCLE_BUILD_NUM', 'BUILD_BUILDNUMBER', 'CI_PIPELINE_IID']) {
    vi.stubEnv(name, '')
  }
})
afterEach(() => {
  vi.unstubAllEnvs()
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

/**
 * Package an app at `version` as electron-builder does on Windows: afterPack,
 * then signApp (version resource edit, then signing), then afterSign.
 */
async function packWindows(version: string, opts: { hooks?: boolean; platform?: string } = {}) {
  const hooks = opts.hooks ?? true
  const appOutDir = join(dir, 'win-unpacked')
  mkdirSync(appOutDir)
  const appInfo = new AppInfo(
    { metadata: { name: pkg.name, version, author: pkg.author }, config: { productName: pkg.build.productName } },
    null,
    pkg.build.win,
  )
  const exePath = join(appOutDir, `${appInfo.productFilename}.exe`)
  writeExe(exePath, '44.11.3')
  // Another program at the top of the app folder, which electron-builder signs as it is.
  const otherPath = join(appOutDir, 'other.exe')
  writeExe(otherPath, '1.0.0')

  const signed: { file: string; productVersion: string }[] = []
  const packager = Object.create(WinPackager.prototype)
  Object.assign(packager, {
    appInfo,
    platformSpecificBuildOptions: pkg.build.win,
    // electronDist set: electron-builder's local build cache stays out of the way.
    info: { config: { ...pkg.build, electronDist: 'stand-in' } },
    getIconPath: async () => null,
    signIf: async (file: string) => {
      signed.push({ file, productVersion: readExe(file).strings.ProductVersion })
      return true
    },
  })
  const context = {
    appOutDir,
    outDir: dir,
    arch: 1,
    targets: [],
    packager,
    electronPlatformName: opts.platform ?? 'win32',
  }

  const afterPack = hooks ? hookFromConfig('afterPack') : null
  if (afterPack) await afterPack(context)
  await WinPackager.prototype.signApp.call(packager, context, false)
  const afterSign = hooks ? hookFromConfig('afterSign') : null
  if (afterSign) await afterSign(context)

  const atSigning = signed.find((s) => resolve(s.file) === resolve(exePath))
  return { exe: readExe(exePath), other: readExe(otherPath), atSigning, context, packager }
}

describe('Windows app exe ProductVersion', () => {
  it('a beta exe says the full prerelease version as its ProductVersion, already when it is signed', async () => {
    const { exe, atSigning } = await packWindows('2.1.3-beta.21')
    expect(atSigning?.productVersion).toBe('2.1.3-beta.21')
    expect(exe.strings.ProductVersion).toBe('2.1.3-beta.21')
    expect(exe.strings.FileVersion).toBe('2.1.3-beta.21')
  })

  it('a final release exe says the plain version, not the four-number form', async () => {
    const { exe, atSigning } = await packWindows('2.1.3')
    expect(atSigning?.productVersion).toBe('2.1.3')
    expect(exe.strings.ProductVersion).toBe('2.1.3')
    expect(exe.strings.FileVersion).toBe('2.1.3')
  })

  it('the numeric version fields keep the four numbers electron-builder writes', async () => {
    for (const version of ['2.1.3-beta.21', '2.1.3']) {
      const stamped = await packWindows(version)
      rmSync(join(dir, 'win-unpacked'), { recursive: true, force: true })
      const plain = await packWindows(version, { hooks: false })
      rmSync(join(dir, 'win-unpacked'), { recursive: true, force: true })
      expect(stamped.exe.product).toEqual([2, 1, 3, 0])
      expect(stamped.exe.product).toEqual(plain.exe.product)
      expect(stamped.exe.file).toEqual(plain.exe.file)
      expect(stamped.exe.strings.FileVersion).toBe(plain.exe.strings.FileVersion)
    }
  })

  it('electron-builder on its own still writes the four-number form (if this fails, the hook may no longer be needed)', async () => {
    const { exe } = await packWindows('2.1.3-beta.21', { hooks: false })
    expect(exe.strings.ProductVersion).toBe('2.1.3.0')
  })

  it('only the app exe is stamped, not the other programs electron-builder signs', async () => {
    const { other } = await packWindows('2.1.3-beta.21')
    expect(other.strings.ProductVersion).toBe('1.0.0')
    expect(other.strings.FileVersion).toBe('1.0.0')
  })

  it('the build stops when the app exe was signed without the stamp', async () => {
    const { context } = await packWindows('2.1.3-beta.21', { hooks: false })
    const afterSign = hookFromConfig('afterSign')
    expect(afterSign).toBeTypeOf('function')
    await expect(afterSign!(context)).rejects.toThrow(/reads ProductVersion 2\.1\.3\.0, not 2\.1\.3-beta\.21/)
  })

  it('macOS and Linux builds are left alone', async () => {
    for (const platform of ['darwin', 'linux']) {
      const signIf = async () => true
      const context = { appOutDir: dir, electronPlatformName: platform, packager: { signIf, appInfo: { version: '2.1.3' } } }
      await hookFromConfig('afterPack')!(context)
      await hookFromConfig('afterSign')!(context)
      expect(context.packager.signIf).toBe(signIf)
    }
  })

  it('package.json runs the stamp and the check for every packaging, from a file that is not shipped', () => {
    expect(pkg.build.afterPack).toBe('./scripts/win-exe-version.cjs')
    expect(pkg.build.afterSign).toBe('./scripts/win-exe-version.cjs')
    expect(existsSync(join(root, 'scripts/win-exe-version.cjs'))).toBe(true)
    expect(pkg.build.files).not.toContain('scripts/win-exe-version.cjs')
  })
})
