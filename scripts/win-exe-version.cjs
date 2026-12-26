'use strict'
// The Windows app exe's ProductVersion string.
//
// electron-builder writes the app exe's version resource itself, just before
// it signs the exe: app-builder-lib's WinPackager.signAndEditResources calls
// util/resEdit editWindowsResources and then this.signIf(exe). It gives
// ProductVersion the four-number Windows form (2.1.3-beta.21 becomes 2.1.3.0,
// and a final 2.1.3 becomes 2.1.3.0 too), and unlike FileVersion it never puts
// the full version back into the string. So file properties showed a beta exe
// as the plain 2.1.3, while FileVersion, the uninstaller, Add/Remove Programs
// and the app itself all said 2.1.3-beta.21.
//
// An afterPack hook cannot simply write the string, because afterPack runs
// before that resource edit, which would overwrite it. So afterPack wraps this
// packager's signIf, the step the resource edit calls next: for the app exe
// only, the wrapper writes package.json's version into the ProductVersion
// string and then signs as before, so the signature covers the stamped exe.
// Only the string changes. The numeric PRODUCTVERSION and FILEVERSION fields
// keep the four numbers electron-builder wrote, and the NSIS installer and the
// updater, which work from package.json's version, are not touched.
//
// afterSign then reads the exe back and fails the build if the string is not
// package.json's version, so an electron-builder upgrade that moves this seam
// stops the build instead of quietly shipping 2.1.3.0 again.
//
// Neither hook stamps anything on macOS or Linux. On macOS afterPack puts the
// shown name in the app's language folders (scripts/mac-shown-name.cjs), before
// the app is signed. On Linux afterPack returns at once, and electron-builder
// never calls afterSign at all, because nothing is signed there: every Linux
// packaging logs `skipping "afterSign" hook as no signing occurred, perhaps
// you intended "afterPack"?`. That warning is expected and does not mean a
// hook is misconfigured. afterSign can only be set at the top level of the
// build config, not per platform, so the Windows check has to live there.
//
// This file is a build-time hook only and is not packaged into the app
// (build.files does not match it).

const { readFile, writeFile } = require('fs/promises')
const path = require('path')
const { createRequire } = require('module')

/**
 * resedit, from the app-builder-lib electron-builder runs, so this edit uses
 * the same library (and the same copy) as electron-builder's own edit.
 */
function loadResedit() {
  const builder = path.dirname(require.resolve('electron-builder/package.json'))
  const builderLib = require.resolve('app-builder-lib/package.json', { paths: [builder] })
  return createRequire(builderLib)('resedit')
}

/** The app exe electron-builder edits and signs: <appOutDir>/<productFilename>.exe. */
function appExePath(context) {
  return path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`)
}

/** The version every Windows surface should name: package.json's version, as written. */
function appVersion(context) {
  const version = context.packager.appInfo.version
  if (typeof version !== 'string' || version.trim() === '') {
    throw new Error('The app has no version to stamp into the exe ProductVersion')
  }
  return version
}

/**
 * Write `version` into the ProductVersion string of every language the exe's
 * version resource has. The numeric fields are left as they are.
 */
async function stampProductVersion(exePath, version) {
  const { NtExecutable, NtExecutableResource, Resource } = loadResedit()
  const exe = NtExecutable.from(await readFile(exePath))
  const res = NtExecutableResource.from(exe)
  const info = Resource.VersionInfo.fromEntries(res.entries)[0]
  const languages = info ? info.getAllLanguagesForStringValues() : []
  if (!info || languages.length === 0) {
    throw new Error(`${exePath} has no version strings to stamp the ProductVersion into`)
  }
  for (const lang of languages) info.setStringValues(lang, { ProductVersion: version })
  info.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  await writeFile(exePath, Buffer.from(exe.generate()))
}

/** The ProductVersion string of each language in the exe's version resource. */
async function readProductVersions(exePath) {
  const { NtExecutable, NtExecutableResource, Resource } = loadResedit()
  // The exe is signed by now; resedit reads a signed exe only when told to.
  const exe = NtExecutable.from(await readFile(exePath), { ignoreCert: true })
  const info = Resource.VersionInfo.fromEntries(NtExecutableResource.from(exe).entries)[0]
  if (!info) return []
  return info.getAllLanguagesForStringValues().map((lang) => info.getStringValues(lang).ProductVersion)
}

async function afterPack(context) {
  if (context.electronPlatformName === 'darwin') {
    await require('./mac-shown-name.cjs').writeShownName(path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`))
    return
  }
  if (context.electronPlatformName !== 'win32') return
  const { packager } = context
  const signIf = packager.signIf
  if (typeof signIf !== 'function') {
    throw new Error(
      'electron-builder no longer signs the app exe through packager.signIf, so the exe ProductVersion ' +
        'cannot be stamped (scripts/win-exe-version.cjs): find the step between its resource edit and its signing',
    )
  }
  const exePath = path.resolve(appExePath(context))
  const version = appVersion(context)
  packager.signIf = async function signIfWithProductVersion(file) {
    if (path.resolve(file) === exePath) await stampProductVersion(file, version)
    return signIf.call(this, file)
  }
}

async function afterSign(context) {
  if (context.electronPlatformName !== 'win32') return
  const exePath = appExePath(context)
  const version = appVersion(context)
  const found = await readProductVersions(exePath)
  if (found.length === 0 || found.some((v) => v !== version)) {
    throw new Error(
      `${exePath} reads ProductVersion ${found.length ? found.join(', ') : '(none)'}, not ${version}: ` +
        'the stamp in scripts/win-exe-version.cjs did not run before signing',
    )
  }
}

module.exports = { afterPack, afterSign }
