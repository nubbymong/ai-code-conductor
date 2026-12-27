/**
 * [host] From 2.1.3-beta.30 (plan step L10.6, choice C13) one
 * Windows installer carries the x64 app and the arm64 app, and installs the one
 * that matches the PC. The Windows update check in every shipped build takes
 * the FIRST file of a release whose name starts `ClaudeCommandCenter-` or
 * `AI-Code-Conductor-` and ends `.exe` (src/main/github-update.ts,
 * INSTALLER_PREFIXES and the pick in checkGitHubRelease; the builds from
 * 2.1.0-rc.5 to 2.1.1-beta.1 in tests/fixtures/updater/shipped-update-check.ts).
 * So a release must carry exactly one such file: a second one (an x64-only or
 * arm64-only installer) would be taken or not by its place in the list, and an
 * x64 PC could be handed the arm64 one. The picker is not changed; this pins
 * what a release carries instead.
 *
 * electron-builder 26 makes one installer for all of a target's
 * architectures, and ALSO one per architecture when the installer's name holds
 * `${arch}` (NsisTarget.finishBuild); with `buildUniversalInstaller: false` it
 * makes only the per-architecture ones. Both are shown from its own code
 * below. Releases come from a faked GitHub API; nothing real is fetched.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { shippedUpdateCheck } from '../../fixtures/updater/shipped-update-check'
import { expandArtifactName } from '../../../src/main/artifact-name'
import { createRequire } from 'module'

const h = vi.hoisted(() => ({ releases: [] as unknown[], channel: 'beta', running: '2.1.3-beta.29' }))

vi.mock('https', () => {
  const { EventEmitter: EE } = require('events')
  const get = (_url: string, _opts: unknown, cb: (res: unknown) => void) => {
    const res = new EE()
    res.statusCode = 200
    res.headers = {}
    setImmediate(() => {
      cb(res)
      res.emit('data', Buffer.from(JSON.stringify(h.releases)))
      res.emit('end')
    })
    return new EE()
  }
  return { default: { get }, get }
})
vi.mock('electron', () => ({ app: { getVersion: () => h.running, getPath: () => '/mock/userData' } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({ updateChannel: h.channel }) }))
vi.mock('../../../src/main/registry', () => ({ readRegistry: () => null, writeRegistry: () => true }))
vi.mock('../../../src/main/data-paths', () => ({ getDataDirectory: () => '/mock/dataDir' }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {} }))

const ROOT = join(__dirname, '../../..')
// The name the release gives its file of guide pictures, from the tool that writes it.
const { releaseFile } = createRequire(__filename)('../../../scripts/guide-walks/lib/github.cjs') as { releaseFile: (version: string) => string }
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown> }
type Job = { needs?: string | string[]; steps: Step[] }
const release = (yaml.load(readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n')) as { jobs: Record<string, Job> }).jobs
const NSIS_TARGET = readFileSync(join(ROOT, 'node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js'), 'utf8')
// electron-builder's own macro expansion, as it names each file.
const { expandMacro } = require(join(ROOT, 'node_modules/app-builder-lib/out/util/macroExpander.js')) as {
  expandMacro: (pattern: string, arch: string | null, appInfo: unknown, extra?: Record<string, string>) => string
}

const VERSION = '2.1.3-beta.30'
const TAG = `v${VERSION}`

/** The Windows target of package.json: its architectures, the installer's name pattern, and whether it builds one installer for them all. */
function windowsTarget(p = pkg) {
  const nsis = (p.build.win.target as Array<{ target: string; arch: string[] }>).filter((t) => t.target === 'nsis')
  if (nsis.length !== 1) throw new Error(`package.json build.win.target has ${nsis.length} nsis entries`)
  const pattern = String(p.build.nsis?.artifactName ?? p.build.win.artifactName ?? p.build.artifactName)
  return { archs: nsis[0].arch, pattern, universal: p.build.nsis?.buildUniversalInstaller !== false }
}

/**
 * The .exe files electron-builder's NSIS target writes for these
 * architectures: one for them all (arch null) unless the universal installer
 * is turned off, plus one per architecture when there are several and the name
 * holds `${arch}`, or when the universal installer is off. Names come from
 * electron-builder's own expandMacro.
 */
function installersMade(t: { archs: string[]; pattern: string; universal: boolean }, version = VERSION): string[] {
  const appInfo = { version, productName: 'AI Code Conductor', productFilename: 'AI Code Conductor', sanitizedProductName: 'AI Code Conductor', name: 'ai-code-conductor' }
  const name = (arch: string | null) => expandMacro(t.pattern, arch, appInfo, { ext: 'exe', os: 'win' })
  if (!t.universal) return t.archs.map((a) => name(a))
  const out = [name(t.archs.length === 1 ? t.archs[0] : null)]
  if (t.pattern.includes('${arch}') && t.archs.length > 1) out.push(...t.archs.map((a) => name(a)))
  return out
}

/** Every file of a release, as the release job attaches them: the three artifacts it downloads, and CHECKSUMS.txt. */
function releaseFiles(windowsExes: string[]): string[] {
  const mac = expandArtifactName(String(pkg.build.mac.artifactName), { version: VERSION, ext: 'dmg', arch: 'arm64' })!
  const linux = (pkg.build.linux.target as Array<{ target: string; arch: string[] }>).filter((t) => t.target === 'AppImage')
    .flatMap((t) => t.arch.map((a) => expandArtifactName(String(pkg.build.linux.artifactName), { version: VERSION, ext: 'AppImage', arch: a === 'x64' ? 'x86_64' : a })!))
  return ['CHECKSUMS.txt', ...windowsExes, ...windowsExes.map((e) => `${e}.blockmap`), 'latest.yml', mac, `${mac}.blockmap`, 'latest-mac.yml', ...linux, 'latest-linux.yml']
}
const asRelease = (names: string[]) => ({ tag_name: TAG, draft: false, prerelease: true, assets: names.map((name) => ({ name, browser_download_url: `https://x/${TAG}/${name}` })) })

/** The shipped Windows picker's answer for a release carrying `names`. */
async function shippedPick(names: string[]): Promise<string | null> {
  const r = await shippedUpdateCheck({ releases: [asRelease(names)] as never, running: '2.1.0', channel: 'beta', platform: 'win32' })
  return r?.installerName ?? null
}

const realPlatform = process.platform
async function currentPick(names: string[]): Promise<string | null> {
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
  vi.resetModules()
  const u = await import('../../../src/main/github-update')
  h.releases = [asRelease(names)]
  const r = await u.checkGitHubRelease()
  return r?.installerName ?? null
}
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
})

/** The files of a release each picker would take, each one shown alone: the picker's own code decides, not a copy of its rule. */
async function pickable(names: string[], pick: (names: string[]) => Promise<string | null>): Promise<string[]> {
  const out: string[] = []
  for (const n of names) if ((await pick([n])) === n) out.push(n)
  return out
}

describe('a release carries exactly one file the Windows update check can take (L10.6)', () => {
  it('electron-builder makes one installer for both architectures from package.json, under the name release.yml uploads', () => {
    const t = windowsTarget()
    expect(t.archs).toEqual(['x64', 'arm64'])
    expect(t.universal).toBe(true)
    expect(t.pattern).not.toContain('${arch}')
    expect(installersMade(t)).toEqual([`AI-Code-Conductor-${VERSION}.exe`])
    // The rule above is electron-builder's: per-architecture installers only for a name with ${arch}, or with the universal one off.
    expect(NSIS_TARGET).toContain('if (pattern.includes("${arch}") && this.archs.size > 1) {')
    expect(NSIS_TARGET).toContain('const buildSeparateInstallers = this.options.buildUniversalInstaller === false;')
    expect(NSIS_TARGET).toContain('const primaryArch = archs.size === 1 ?')
    // build-windows names the installer the same way, and uploads that one .exe with its blockmap and latest.yml.
    const win = release['build-windows']
    expect(win.steps.some((s) => (s.run ?? '').includes('INSTALLER="AI-Code-Conductor-${VERSION}.exe"'))).toBe(true)
    const upload = win.steps.find((s) => s.with?.name === 'windows-installer')!
    expect(String(upload.with!.path).trim().split('\n')).toEqual([
      'dist/${{ steps.version.outputs.installer }}',
      'dist/${{ steps.version.outputs.installer }}.blockmap',
      'dist/latest.yml',
    ])
    // The release attaches only the Windows, macOS and Linux artifacts (and the checksums it makes), none of them another .exe.
    const downloads = release.release.steps.filter((s) => s.uses?.startsWith('actions/download-artifact@')).map((s) => s.with?.name)
    expect(downloads).toEqual(['windows-installer', 'macos-dmg', 'linux-appimage', 'guide-packs-release'])
    // The guide's packs are not attached as they come: they go outside artifacts/ and into one zip there.
    expect(release.release.steps.find((s) => s.with?.name === 'guide-packs-release')!.with!.path).toBe('guide-packs-release')
    for (const [job, artifact] of [['build-macos', 'macos-dmg'], ['build-linux', 'linux-appimage']]) {
      const paths = String(release[job].steps.find((s) => s.with?.name === artifact)!.with!.path).trim().split('\n')
      for (const p of paths) expect(p, `${artifact}: ${p}`).not.toMatch(/\.exe$|\*$/)
    }
  })

  it('the shipped update check and this one each take exactly one file of the release: the installer for both architectures', async () => {
    const files = releaseFiles(installersMade(windowsTarget()))
    expect(await pickable(files, shippedPick)).toEqual([`AI-Code-Conductor-${VERSION}.exe`])
    expect(await pickable(files, currentPick)).toEqual([`AI-Code-Conductor-${VERSION}.exe`])
    expect(await shippedPick(files)).toBe(`AI-Code-Conductor-${VERSION}.exe`)
    expect(await currentPick(files)).toBe(`AI-Code-Conductor-${VERSION}.exe`)
  })

  it('negative control: an installer name with ${arch} would put a second and a third file in the release, and the shipped check takes whichever is first', async () => {
    // (Separate installers under this name, buildUniversalInstaller: false, would
    // write the arm64 one over the x64 one; the first test's universal pin refuses that.)
    expect(windowsTarget({ ...pkg, build: { ...pkg.build, nsis: { ...pkg.build.nsis, buildUniversalInstaller: false } } }).universal).toBe(false)
    for (const p of [
      { ...pkg, build: { ...pkg.build, nsis: { ...pkg.build.nsis, artifactName: 'AI-Code-Conductor-${version}-${arch}.${ext}' } } },
    ]) {
      const exes = installersMade(windowsTarget(p))
      expect(exes.length, exes.join(', ')).toBeGreaterThan(1)
      const files = releaseFiles(exes)
      const taken = await pickable(files, shippedPick)
      expect(taken.length, taken.join(', ')).toBeGreaterThan(1)
      // Whichever is listed first wins: an arm64 installer first is handed to an x64 PC.
      const armFirst = [...files.filter((f) => /arm64\.exe$/.test(f)), ...files.filter((f) => !/arm64\.exe$/.test(f))]
      expect(await shippedPick(armFirst)).toMatch(/arm64\.exe$/)
    }
    // With a name holding ${arch} and both architectures, electron-builder makes the shared one and one for each.
    expect(installersMade({ archs: ['x64', 'arm64'], pattern: 'AI-Code-Conductor-${version}-${arch}.${ext}', universal: true }))
      .toEqual([`AI-Code-Conductor-${VERSION}.exe`, `AI-Code-Conductor-${VERSION}-x64.exe`, `AI-Code-Conductor-${VERSION}-arm64.exe`])
  })
})

// 2.1.3-beta.45 (GUIDE45 PR 10): a release also keeps the Feature Guide's
// pictures, guide-pictures-<version>.zip. No update check takes it for an
// installer, on any system, wherever it stands among the release's files.
describe('the release’s file of guide pictures is no installer', () => {
  const ZIP = releaseFile(VERSION)
  const proc = process as unknown as { getSystemVersion?: () => string }
  const realGetSystemVersion = proc.getSystemVersion
  afterEach(() => {
    if (realGetSystemVersion) proc.getSystemVersion = realGetSystemVersion
    else delete proc.getSystemVersion
  })

  /** What the current update check takes of a release carrying `names`, on `platform`. */
  async function pickOn(platform: NodeJS.Platform, names: string[]): Promise<string | null> {
    Object.defineProperty(process, 'platform', { value: platform, configurable: true })
    proc.getSystemVersion = () => '26.0'
    vi.resetModules()
    const u = await import('../../../src/main/github-update')
    h.releases = [asRelease(names)]
    return (await u.checkGitHubRelease())?.installerName ?? null
  }

  it.each(['win32', 'darwin', 'linux'] as NodeJS.Platform[])('on %s: taken neither alone nor first, in the middle or last', async (platform) => {
    expect(ZIP).toBe(`guide-pictures-${VERSION}.zip`)
    const files = releaseFiles(installersMade(windowsTarget()))
    const taken = await pickOn(platform, files)
    expect(taken, platform).not.toBeNull()
    expect(await pickOn(platform, [ZIP])).toBeNull()
    for (const at of [0, Math.floor(files.length / 2), files.length]) {
      const withZip = [...files.slice(0, at), ZIP, ...files.slice(at)]
      expect(await pickOn(platform, withZip), `${platform}, at ${at}`).toBe(taken)
    }
  })

  it('the shipped Windows check does not take it either, and reads the same installer beside it', async () => {
    const files = releaseFiles(installersMade(windowsTarget()))
    expect(await shippedPick([ZIP])).toBeNull()
    expect(await shippedPick([ZIP, ...files])).toBe(`AI-Code-Conductor-${VERSION}.exe`)
  })
})
