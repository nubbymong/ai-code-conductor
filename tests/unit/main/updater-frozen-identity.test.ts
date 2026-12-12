// The update identity is frozen while the updater learns the next repository
// name (2.1.3-beta.36, lane RNU). Every installed build finds its update by
// these: the NSIS upgrade key comes from appId, the install folder and the
// .app bundle from executableName, and the updater of every earlier build
// matches the release files by their name prefix. A change to any of them is
// a migration, not a rename, and is not part of this lane (or of the display
// rename that follows it). The display name (build.productName) is not pinned
// here: the display rename changes it on purpose.
//
// The guard is a function over the three files, so it is shown failing on a
// drifted copy of each below: a pin that cannot fail pins nothing.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '../../..')
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8').split('\r\n').join('\n')

type Pkg = {
  name?: unknown
  productName?: unknown
  executableName?: unknown
  build: {
    appId?: unknown
    executableName?: unknown
    win?: { executableName?: unknown }
    mac?: { executableName?: unknown; artifactName?: unknown }
    linux?: { artifactName?: unknown }
    nsis?: { artifactName?: unknown }
    appx?: { artifactName?: unknown }
  }
}

/** What has drifted from the frozen update identity, one line each; empty when nothing has. */
function frozenIdentityDrift(pkg: Pkg, updater: string, releaseYml: string): string[] {
  const out: string[] = []
  const pin = (what: string, got: unknown, want: unknown): void => { if (got !== want) out.push(`${what}: ${JSON.stringify(got)}, frozen at ${JSON.stringify(want)}`) }
  pin('appId', pkg.build.appId, 'com.claudeconductor.app')
  pin('npm name (userData folder)', pkg.name, 'claude-conductor')
  pin('top-level productName (would move userData)', pkg.productName, undefined)
  pin('top-level executableName', pkg.executableName, undefined)
  pin('build.executableName', pkg.build.executableName, undefined)
  pin('Windows executableName (install folder, exe)', pkg.build.win?.executableName, 'AI Code Conductor')
  pin('Mac executableName (.app bundle)', pkg.build.mac?.executableName, 'AI Code Conductor')
  pin('Windows installer name', pkg.build.nsis?.artifactName, 'AI-Code-Conductor-${version}.${ext}')
  // The macOS number follows build.mac.minimumSystemVersion (the brand guard
  // pins the two together); the name before it is frozen.
  const mac = pkg.build.mac?.artifactName
  if (typeof mac !== 'string' || !/^AICodeConductor-\$\{version\}-macos\d{1,3}\.\$\{ext\}$/.test(mac)) {
    out.push(`Mac download name: ${JSON.stringify(mac)}, frozen at "AICodeConductor-\${version}-macosNN.\${ext}"`)
  }
  pin('Linux download name', pkg.build.linux?.artifactName, 'AI-Code-Conductor-${version}-linux-${arch}.${ext}')
  pin('Store package name', pkg.build.appx?.artifactName, 'AI-Code-Conductor-${version}-store.${ext}')
  if (!releaseYml.includes('INSTALLER="AI-Code-Conductor-${VERSION}.exe"')) out.push('release.yml no longer publishes AI-Code-Conductor-<version>.exe')
  // The updater must still take what is published, and still the names of
  // every earlier release.
  const prefixes = /const INSTALLER_PREFIXES = \[([^\]]+)\]/.exec(updater)?.[1] ?? ''
  for (const p of ['ClaudeCommandCenter-', 'AI-Code-Conductor-']) {
    if (!prefixes.includes(`'${p}'`)) out.push(`the updater no longer accepts the ${p} installers`)
  }
  if (!/AICodeConductor/.test(/const MAC_FLOORED_DMG = (.+)/.exec(updater)?.[1] ?? '')) out.push('the updater no longer accepts the AICodeConductor-...-macosNN.dmg downloads')
  return out
}

const PKG = JSON.parse(read('package.json')) as Pkg
const UPDATER = read('src/main/github-update.ts')
const RELEASE = read('.github/workflows/release.yml')

describe('the update identity stays frozen while the updater learns the next name', () => {
  it('appId, the npm name, executableName, the installer names, and what the updater accepts are as shipped', () => {
    expect(frozenIdentityDrift(PKG, UPDATER, RELEASE)).toEqual([])
  })

  const clone = (): Pkg => JSON.parse(JSON.stringify(PKG)) as Pkg
  it.each([
    ['another appId', (p: Pkg) => { p.build.appId = 'com.aidevconductor.app' }, /appId/],
    ['another npm name', (p: Pkg) => { p.name = 'ai-dev-conductor' }, /npm name/],
    ['a top-level productName', (p: Pkg) => { p.productName = 'AI Dev Conductor' }, /top-level productName/],
    ['another Windows executableName', (p: Pkg) => { p.build.win!.executableName = 'AI Dev Conductor' }, /Windows executableName/],
    ['another Mac executableName', (p: Pkg) => { p.build.mac!.executableName = 'AI Dev Conductor' }, /Mac executableName/],
    ['another Windows installer name', (p: Pkg) => { p.build.nsis!.artifactName = 'AI-Dev-Conductor-${version}.${ext}' }, /Windows installer name/],
    ['another Mac download name', (p: Pkg) => { p.build.mac!.artifactName = 'AIDevConductor-${version}-macos13.${ext}' }, /Mac download name/],
    ['another Linux download name', (p: Pkg) => { p.build.linux!.artifactName = 'AI-Dev-Conductor-${version}-linux-${arch}.${ext}' }, /Linux download name/],
  ])('fails on %s', (_label, drift, says) => {
    const p = clone()
    drift(p)
    const found = frozenIdentityDrift(p, UPDATER, RELEASE)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatch(says)
  })

  it('fails when the updater drops an earlier installer name, or release.yml publishes another', () => {
    expect(frozenIdentityDrift(PKG, UPDATER.replace(/'AI-Code-Conductor-',?\s*/, ''), RELEASE)).toEqual(['the updater no longer accepts the AI-Code-Conductor- installers'])
    expect(frozenIdentityDrift(PKG, UPDATER.replace(/'ClaudeCommandCenter-',?\s*/, ''), RELEASE)).toEqual(['the updater no longer accepts the ClaudeCommandCenter- installers'])
    expect(frozenIdentityDrift(PKG, UPDATER.replace(/(const MAC_FLOORED_DMG = .*?)AICodeConductor\|?/, '$1'), RELEASE)).toEqual(['the updater no longer accepts the AICodeConductor-...-macosNN.dmg downloads'])
    expect(frozenIdentityDrift(PKG, UPDATER, RELEASE.replace('INSTALLER="AI-Code-Conductor-${VERSION}.exe"', 'INSTALLER="AI-Dev-Conductor-${VERSION}.exe"'))).toHaveLength(1)
  })
})
