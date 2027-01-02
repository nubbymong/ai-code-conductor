'use strict'
// The name a Mac shows the app as (2.1.3-beta.45).
//
// The .app keeps its file name, "AI Code Conductor.app": the updater, the
// permission lists and every place that holds its path stay right. Finder, the
// Dock and Launchpad show the name of the language folders instead when
// Info.plist's CFBundleDisplayName is the file's own name and
// LSHasLocalizedDisplayName is true (package.json build.mac.extendInfo). So
// after packing, every language folder gets build/mac/en.lproj/InfoPlist.strings.
//
// This runs in the afterPack hook (scripts/win-exe-version.cjs), before the app
// is signed, so the signature covers the folders' files. It is a build-time
// script only and is not packaged into the app.

const { mkdir, readdir, readFile, writeFile } = require('fs/promises')
const path = require('path')

const SOURCE = path.join(__dirname, '..', 'build', 'mac', 'en.lproj', 'InfoPlist.strings')
const NAME_LINE = /^\s*"?CFBundleDisplayName"?\s*=.*$/

/** The text of a strings file the bundle already holds, or null. A binary or unreadable one stops the build: it is not rewritten blind. */
async function textOf(file) {
  let bytes
  try {
    bytes = await readFile(file)
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
  if (bytes.subarray(0, 8).toString('latin1').startsWith('bplist')) {
    throw new Error(`${file} is a binary property list: the shown name cannot be added to it (scripts/mac-shown-name.cjs)`)
  }
  return bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.subarray(2).toString('utf16le') : bytes.toString('utf8')
}

/** Put the shown name in every language folder of the app at `appPath`, keeping what each already says. Returns how many. */
async function writeShownName(appPath) {
  const added = (await readFile(SOURCE, 'utf8')).split(/\r?\n/).filter(Boolean)
  const resources = path.join(appPath, 'Contents', 'Resources')
  const folders = (await readdir(resources, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name.endsWith('.lproj')).map((e) => e.name)
  if (!folders.includes('en.lproj')) {
    await mkdir(path.join(resources, 'en.lproj'), { recursive: true })
    folders.push('en.lproj')
  }
  for (const folder of folders) {
    const file = path.join(resources, folder, 'InfoPlist.strings')
    const kept = ((await textOf(file)) ?? '').split(/\r?\n/).filter((line) => line.trim() !== '' && !NAME_LINE.test(line))
    await writeFile(file, `${[...kept, ...added].join('\n')}\n`)
  }
  return folders.length
}

module.exports = { writeShownName }
