import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join, resolve, sep } from 'path'

/**
 * The Windows app exe's ProductVersion string.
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
// electron-builder's own matchers, which decide which project files go into the app.
const { getMainFileMatchers, getFileMatchers } = requireBuilderLib('./out/fileMatcher')
const ResEdit = requireBuilderLib('resedit')

type Hook = (context: unknown) => Promise<void>
type Numbers = [number, number, number, number]
type ExeVersion = {
  strings: Record<string, string>
  productByLanguage: Record<number, string>
  product: Numbers
  file: Numbers
}
type Matcher = {
  from: string
  isEmpty(): boolean
  containsOnlyIgnore(): boolean
  prependPattern(pattern: string): void
  createFilter(): (file: string, stat: ReturnType<typeof statSync>) => boolean
}

/** The four numbers in a pair of VS_FIXEDFILEINFO words. */
function numbers(ms: number, ls: number): Numbers {
  return [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff]
}

/** What Windows reads from an exe's version resource. */
function readExe(file: string): ExeVersion {
  const exe = ResEdit.NtExecutable.from(readFileSync(file), { ignoreCert: true })
  const info = ResEdit.Resource.VersionInfo.fromEntries(ResEdit.NtExecutableResource.from(exe).entries)[0]
  const fixed = info.fixedInfo
  const languages: { lang: number; codepage: number }[] = info.getAllLanguagesForStringValues()
  return {
    strings: info.getStringValues({ lang: 1033, codepage: 1200 }),
    productByLanguage: Object.fromEntries(languages.map((l) => [l.lang, info.getStringValues(l).ProductVersion])),
    product: numbers(fixed.productVersionMS, fixed.productVersionLS),
    file: numbers(fixed.fileVersionMS, fixed.fileVersionLS),
  }
}

/**
 * A small exe whose version resource is laid out as electron.exe's is: one
 * en-US string table, unless more languages are asked for.
 */
function writeExe(file: string, version: string, languages: number[] = [1033]): void {
  const exe = ResEdit.NtExecutable.createEmpty(false, false)
  const res = ResEdit.NtExecutableResource.from(exe)
  const info = ResEdit.Resource.VersionInfo.createEmpty()
  info.lang = languages[0]
  // The numbers first: resedit's number setters also rewrite the strings.
  info.setFileVersion(version)
  info.setProductVersion(version)
  for (const lang of languages) {
    info.setStringValues({ lang, codepage: 1200 }, { ProductName: 'Electron', FileVersion: version, ProductVersion: version })
  }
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

/**
 * Whether electron-builder would copy `file` from the project into the app for
 * a platform: build.files (into the asar), extraResources and extraFiles, each
 * decided by electron-builder's own matchers, with its default patterns.
 */
function isShipped(file: string, platformOptions: Record<string, unknown>): boolean {
  const outDir = resolve(root, pkg.build.directories.output)
  const info = {
    isPrepackedAppAsar: false,
    config: pkg.build,
    projectDir: root,
    buildResourcesDir: resolve(root, pkg.build.directories.buildResources),
    debugLogger: { isEnabled: false },
  }
  const expand = (s: string) => s
  const matchers: Matcher[] = [
    ...getMainFileMatchers(root, join(dir, 'app'), expand, platformOptions, { info }, outDir, false),
    ...['extraResources', 'extraFiles'].flatMap(
      (name) =>
        getFileMatchers(pkg.build, name, join(dir, 'resources'), {
          macroExpander: expand,
          customBuildOptions: platformOptions,
          globalOutDir: outDir,
          defaultSrc: root,
        }) ?? [],
    ),
  ]
  const stat = statSync(file)
  return matchers.some((m) => {
    // As electron-builder's copyFiles does: a file named as the source is copied as it is,
    if (file === m.from) return true
    if (!file.startsWith(m.from + sep)) return false
    // and a folder with no patterns of its own (or only exclusions) is copied whole.
    if (m.isEmpty() || m.containsOnlyIgnore()) m.prependPattern('**/*')
    return m.createFilter()(file, stat)
  })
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
async function packWindows(
  version: string,
  opts: { hooks?: boolean; platform?: string; appExeLanguages?: number[] } = {},
) {
  const hooks = opts.hooks ?? true
  const appOutDir = join(dir, 'win-unpacked')
  mkdirSync(appOutDir)
  const appInfo = new AppInfo(
    { metadata: { name: pkg.name, version, author: pkg.author }, config: { productName: pkg.build.productName } },
    null,
    pkg.build.win,
  )
  const exePath = join(appOutDir, `${appInfo.productFilename}.exe`)
  writeExe(exePath, '44.11.3', opts.appExeLanguages)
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

  it('an exe with more than one language says the full version in every one of them', async () => {
    // electron-builder edits only the first string table; the stamp must reach all of them.
    const { exe } = await packWindows('2.1.3-beta.21', { appExeLanguages: [1033, 2057] })
    expect(exe.productByLanguage).toEqual({ 1033: '2.1.3-beta.21', 2057: '2.1.3-beta.21' })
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

  // Mutation to prove this can fail: have afterSign check only the first
  // language's string (found[0]); this exe's first one is right, so the
  // build would go on with the second one still wrong.
  it('the build stops when any one language of the app exe is not stamped, not only the first', async () => {
    const { context } = await packWindows('2.1.3-beta.21', { hooks: false, appExeLanguages: [1033, 2057] })
    const exePath = join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
    // The full version in the en-US table only, written as writeExe writes it.
    const exe = ResEdit.NtExecutable.from(readFileSync(exePath))
    const res = ResEdit.NtExecutableResource.from(exe)
    const info = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0]
    info.setStringValues({ lang: 1033, codepage: 1200 }, { ProductVersion: '2.1.3-beta.21' })
    info.outputToResourceEntries(res.entries)
    res.outputResource(exe)
    writeFileSync(exePath, Buffer.from(exe.generate()))
    expect(readExe(exePath).productByLanguage).toEqual({ 1033: '2.1.3-beta.21', 2057: '44.11.3' })
    await expect(hookFromConfig('afterSign')!(context)).rejects.toThrow(
      /reads ProductVersion 2\.1\.3-beta\.21, 44\.11\.3, not 2\.1\.3-beta\.21/,
    )
  })

  // Mutation to prove this can fail: drop afterSign's empty-list branch
  // (found.length === 0); an exe with no version strings then passes, since
  // no string in an empty list differs from the version.
  it('the build stops when the app exe has no version strings at all', async () => {
    const appOutDir = join(dir, 'no-version')
    mkdirSync(appOutDir)
    const productFilename = pkg.build.productName
    writeFileSync(join(appOutDir, `${productFilename}.exe`), Buffer.from(ResEdit.NtExecutable.createEmpty(false, false).generate()))
    const context = { appOutDir, electronPlatformName: 'win32', packager: { appInfo: { version: '2.1.3-beta.21', productFilename } } }
    await expect(hookFromConfig('afterSign')!(context)).rejects.toThrow(/reads ProductVersion \(none\), not 2\.1\.3-beta\.21/)
  })

  it('the build stops when electron-builder no longer signs the app exe through signIf', async () => {
    // What an electron-builder upgrade that moved the step between the resource edit and signing would hand afterPack.
    const appInfo = { version: '2.1.3-beta.21', productFilename: pkg.build.productName }
    const context = { appOutDir: dir, electronPlatformName: 'win32', packager: { appInfo } }
    await expect(hookFromConfig('afterPack')!(context)).rejects.toThrow(
      /no longer signs the app exe through packager\.signIf/,
    )
  })

  // macOS builds get the shown name's language folders in afterPack (mac-shown-name.test.ts); no exe is stamped there.
  it('macOS and Linux builds have no exe stamped', async () => {
    const appOutDir = join(dir, 'mac-and-linux')
    mkdirSync(join(appOutDir, `${pkg.build.mac.executableName}.app`, 'Contents', 'Resources'), { recursive: true })
    for (const platform of ['darwin', 'linux']) {
      const signIf = async () => true
      const context = { appOutDir, electronPlatformName: platform, packager: { signIf, appInfo: { version: '2.1.3', productFilename: pkg.build.mac.executableName } } }
      await hookFromConfig('afterPack')!(context)
      await hookFromConfig('afterSign')!(context)
      expect(context.packager.signIf).toBe(signIf)
    }
  })

  it('package.json runs the stamp and the check for every packaging, from a file that is not shipped', () => {
    expect(pkg.build.afterPack).toBe('./scripts/win-exe-version.cjs')
    expect(pkg.build.afterSign).toBe('./scripts/win-exe-version.cjs')
    const hook = join(root, 'scripts', 'win-exe-version.cjs')
    expect(existsSync(hook)).toBe(true)
    for (const platform of ['win', 'mac', 'linux']) {
      const options = pkg.build[platform] ?? {}
      // The matching is live: a script the app does ship is matched.
      expect(isShipped(join(root, 'scripts', 'vision-cli.js'), options), `${platform}: vision-cli.js`).toBe(true)
      expect(isShipped(hook, options), `${platform}: win-exe-version.cjs`).toBe(false)
    }
  })
})
