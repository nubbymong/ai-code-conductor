// What a Mac shows the app as (2.1.3-beta.45): the .app keeps its file name, and the language folders inside it give the name people
// read. scripts/mac-shown-name.cjs writes them, from the afterPack hook (scripts/win-exe-version.cjs), before the app is signed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { APP_NAME, MAC_FILE_NAME } from '../../../src/shared/app-name'

const root = resolve(__dirname, '../../..')
const require = createRequire(__filename)
const pkg = require(join(root, 'package.json')) as { build: { afterPack: string; files: string[]; mac: { executableName: string; extendInfo: Record<string, unknown> } } }
const hook = require(join(root, pkg.build.afterPack)) as { afterPack: (context: unknown) => Promise<void> }
const LINE = `CFBundleDisplayName = "${APP_NAME}";`

let dir = ''
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'ccc-mac-name-')) })
afterAll(() => { rmSync(dir, { recursive: true, force: true }) })

/** A bundle of the app's file name with these language folders, and what is already in them. */
function bundle(name: string, folders: Record<string, string | null>): { appOutDir: string; resources: string } {
  const appOutDir = join(dir, name)
  const resources = join(appOutDir, `${MAC_FILE_NAME}.app`, 'Contents', 'Resources')
  mkdirSync(resources, { recursive: true })
  for (const [folder, strings] of Object.entries(folders)) {
    mkdirSync(join(resources, folder))
    if (strings !== null) writeFileSync(join(resources, folder, 'InfoPlist.strings'), strings)
  }
  return { appOutDir, resources }
}
const context = (appOutDir: string) => ({ appOutDir, electronPlatformName: 'darwin', packager: { appInfo: { version: '2.1.3', productFilename: MAC_FILE_NAME } } })
const read = (resources: string, folder: string): string => readFileSync(join(resources, folder, 'InfoPlist.strings'), 'utf8')

describe('the name a Mac shows', () => {
  it('the strings file names the program as package.json does', () => {
    expect(readFileSync(join(root, 'build/mac/en.lproj/InfoPlist.strings'), 'utf8').trim()).toBe(LINE)
  })

  it("Info.plist names the .app's own file name, which lets the language folders give the shown name; the bundle name is left to the build", () => {
    const info = pkg.build.mac.extendInfo
    expect(info.CFBundleDisplayName).toBe(MAC_FILE_NAME)
    expect(info.CFBundleDisplayName).toBe(pkg.build.mac.executableName)
    expect(info.LSHasLocalizedDisplayName).toBe(true)
    expect(info).not.toHaveProperty('CFBundleName')
  })

  it('every language folder of the packaged app gets the name, and a missing English one is made', async () => {
    const { appOutDir, resources } = bundle('all', { 'fr.lproj': null, 'ja.lproj': null })
    await hook.afterPack(context(appOutDir))
    for (const folder of ['en.lproj', 'fr.lproj', 'ja.lproj']) expect(read(resources, folder).trim(), folder).toBe(LINE)
    expect(existsSync(join(resources, 'InfoPlist.strings'))).toBe(false)
  })

  it('what a language folder already says is kept, its own name line replaced', async () => {
    const { appOutDir, resources } = bundle('kept', { 'en.lproj': 'NSHumanReadableCopyright = "c";\nCFBundleDisplayName = "Electron";\n' })
    await hook.afterPack(context(appOutDir))
    expect(read(resources, 'en.lproj').split('\n').filter(Boolean)).toEqual(['NSHumanReadableCopyright = "c";', LINE])
  })

  it('a strings file it cannot read as text stops the build', async () => {
    const { appOutDir } = bundle('binary', { 'en.lproj': 'bplist00\u0000' })
    await expect(hook.afterPack(context(appOutDir))).rejects.toThrow(/binary/)
  })

  it('the script is not shipped in the app', () => {
    expect(pkg.build.files.some((f) => f.includes('mac-shown-name') || f === 'scripts/**')).toBe(false)
  })
})
