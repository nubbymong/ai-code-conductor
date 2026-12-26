// scripts/ci/shown-name-check.mjs: what the packaged app shows as its name on macOS and Linux. Its judgements are pure and driven here
// with small fixtures; the mount, the unpacking and the start run in the release's jobs alone, whose steps are pinned below.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { LANGUAGES, NAMES, bootLine, desktopEntry, desktopEntryProblems, displayNameProblems, parseArgs, plistProblems, volumeProblems } from '../../../scripts/ci/shown-name-check.mjs'
import { APP_NAME, MAC_FILE_NAME } from '../../../src/shared/app-name'

const ROOT = resolve(__dirname, '../../..')
type Step = { name?: string; run?: string; env?: Record<string, string> }
const release = yaml.load(readFileSync(resolve(ROOT, '.github/workflows/release.yml'), 'utf8')) as { jobs: Record<string, { steps: Step[] }> }
const stepsNamed = (job: string): string[] => release.jobs[job].steps.map((s) => s.name ?? '')

describe('shown-name-check', () => {
  it("takes the two names from package.json: the one people read, and the .app's file name", () => {
    expect(NAMES.shown).toBe(APP_NAME)
    expect(NAMES.file).toBe(MAC_FILE_NAME)
  })

  it('takes one command and its file, and nothing else', () => {
    expect(parseArgs(['mac', '--dmg', 'a.dmg'])).toEqual({ command: 'mac', file: 'a.dmg' })
    expect(parseArgs(['linux', '--appimage', 'a.AppImage'])).toEqual({ command: 'linux', file: 'a.AppImage' })
    for (const bad of [[], ['windows'], ['mac'], ['mac', '--dmg'], ['mac', '--appimage', 'a'], ['linux', '--appimage', 'a', 'more']]) {
      expect(parseArgs(bad), bad.join(' ')).toHaveProperty('problem')
    }
  })

  it("looks for the app's own first log line", () => {
    const index = readFileSync(resolve(ROOT, 'src/main/index.ts'), 'utf8')
    expect(index).toContain('logInfo(`[boot] ${APP_NAME} ${app.getVersion()} running as ${process.platform}-${process.arch}`)')
    expect(bootLine(APP_NAME, '1.0.0', 'darwin', 'arm64')).toBe(`[boot] ${APP_NAME} 1.0.0 running as darwin-arm64`)
  })

  it('reads the menu entry of the Desktop Entry group alone', () => {
    const text = ['[Desktop Entry]', `Name=${APP_NAME}`, 'StartupWMClass=x', '[Desktop Action new]', 'Name=New window'].join('\n')
    expect(desktopEntry(text)).toEqual({ Name: APP_NAME, StartupWMClass: 'x' })
    expect(desktopEntryProblems(text, APP_NAME)).toEqual([])
    expect(desktopEntryProblems('[Desktop Entry]\nName=AI Code Conductor', APP_NAME)).toHaveLength(1)
    expect(desktopEntryProblems('', APP_NAME)).toHaveLength(1)
  })

  it('wants the program name in the Info.plist and the volume, and the file name unmoved', () => {
    const good = { CFBundleName: APP_NAME, CFBundleExecutable: MAC_FILE_NAME, CFBundleDisplayName: MAC_FILE_NAME, LSHasLocalizedDisplayName: true }
    expect(plistProblems(good, NAMES)).toEqual([])
    expect(plistProblems({ ...good, CFBundleDisplayName: APP_NAME }, NAMES)).toHaveLength(1)
    expect(plistProblems({ ...good, LSHasLocalizedDisplayName: false }, NAMES)).toHaveLength(1)
    expect(plistProblems({ ...good, CFBundleName: MAC_FILE_NAME }, NAMES)).toHaveLength(1)
    expect(plistProblems({ ...good, CFBundleExecutable: APP_NAME }, NAMES)).toHaveLength(1)
    expect(plistProblems(undefined, NAMES)).toHaveLength(4)
    expect(volumeProblems(`${APP_NAME} 2.1.3-beta.45-arm64`, APP_NAME)).toEqual([])
    expect(volumeProblems('AI Code Conductor 2.1.3', APP_NAME)).toHaveLength(1)
    expect(volumeProblems(undefined, APP_NAME)).toHaveLength(1)
  })

  it('wants the Mac to show the name in each language asked, the extension or not', () => {
    expect(LANGUAGES).toHaveLength(3)
    expect(displayNameProblems([['en', APP_NAME], ['fr', `${APP_NAME}.app`]], APP_NAME)).toEqual([])
    expect(displayNameProblems([['ja', MAC_FILE_NAME]], APP_NAME)).toEqual([`a Mac set to ja shows ${JSON.stringify(MAC_FILE_NAME)}, not ${APP_NAME}`])
  })

  it("is run by the release's macOS and Linux jobs on the package each built, after it is built", () => {
    const step = (job: string): Step => release.jobs[job].steps.find((s) => (s.run ?? '').includes('shown-name-check.mjs'))!
    expect(step('build-macos').run).toContain('node scripts/ci/shown-name-check.mjs mac --dmg "$DMG"')
    expect(step('build-macos').env).toEqual({ DMG: '${{ steps.dmg.outputs.path }}' })
    expect(step('build-linux').run).toContain('shown-name-check.mjs linux --appimage')
    for (const job of ['build-macos', 'build-linux']) {
      const names = stepsNamed(job)
      expect(names.indexOf(step(job).name!)).toBeGreaterThan(names.findIndex((n) => /^Package /.test(n)))
    }
  })
})
