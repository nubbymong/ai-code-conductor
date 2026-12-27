import { describe, it, expect, afterAll } from 'vitest'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { spawnSync } from 'child_process'
import { createHash } from 'crypto'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { buildPe } from './pe-image'
import {
  ELEVATE,
  archNamedBy,
  packageMachineProblems,
  packageOfAppDir,
  peMachineOf,
  requiredModules,
  verifyDist,
} from '../../../scripts/verify-native-unpack.mjs'

/**
 * 2.1.3-beta.30 (plan step L10.3, choice C13): the one Windows
 * installer carries an x64 app (dist/win-unpacked) and an arm64 app
 * (dist/win-arm64-unpacked), both packaged on the x64 build job, so
 * `npm run verify:package` checks each by its PACKAGE's architecture, read
 * from its folder's name, never the build machine's: each native module is
 * found where its own loader looks for that architecture, and every Windows
 * file in the app is of the machine type its path names, or else of the
 * package's. Small PE header fixtures (pe-image.ts) stand in for the files.
 */

const X64 = 0x8664
const ARM64 = 0xaa64
const X86 = 0x14c
const pe = (machine: number) => Buffer.from(buildPe({ machine, plus: machine !== X86, imports: ['kernel32.dll'] }).bytes)
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, ...new Array(56).fill(0)])

const made: string[] = []
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})
const NM = 'resources/app.asar.unpacked/node_modules'

/** A Windows app folder as electron-builder lays it out, for `arch`, with every file a loader picks of that architecture. */
function windowsApp(arch: 'x64' | 'arm64'): Record<string, Buffer> {
  const own = arch === 'x64' ? X64 : ARM64
  const files: Record<string, Buffer> = {
    'AI Code Conductor.exe': pe(own),
    'ffmpeg.dll': pe(own),
    'd3dcompiler_47.dll': pe(own),
    [ELEVATE]: pe(X86),
    // The app's own helper and the host rows: verify:helper's, not this check's.
    'resources/helper/aicc-helper.exe': pe(X64),
    'resources/helper/windows-arm64/aicc-helper.exe': pe(ARM64),
    'resources/helper/windows-x64/conpty/OpenConsole.exe': pe(X64),
  }
  for (const a of ['x64', 'arm64'] as const) {
    const m = a === 'x64' ? X64 : ARM64
    files[`${NM}/better-sqlite3/prebuilds/win32-${a}.node`] = pe(m)
    files[`${NM}/node-pty/prebuilds/win32-${a}/conpty.node`] = pe(m)
    files[`${NM}/node-pty/prebuilds/win32-${a}/conpty_console_list.node`] = pe(m)
    files[`${NM}/node-pty/prebuilds/win32-${a}/conpty/conpty.dll`] = pe(m)
    files[`${NM}/node-pty/prebuilds/win32-${a}/conpty/OpenConsole.exe`] = pe(m)
    files[`${NM}/node-pty/third_party/conpty/1.25.260303002/win10-${a}/conpty.dll`] = pe(m)
    files[`${NM}/node-screenshots-win32-${a}-msvc/node-screenshots.win32-${a}-msvc.node`] = pe(m)
  }
  // Other platforms' prebuilds ride along and are never loaded on Windows.
  files[`${NM}/better-sqlite3/prebuilds/linux-x64.node`] = ELF
  files[`${NM}/node-pty/prebuilds/darwin-arm64/pty.node`] = ELF
  return files
}

/** Write `apps` (folder name -> files) under a new dist/ and return it. */
function dist(apps: Record<string, Record<string, Buffer>>): string {
  const root = mkdtempSync(join(tmpdir(), 'ccc-native-unpack-'))
  made.push(root)
  for (const [app, files] of Object.entries(apps)) {
    for (const [rel, bytes] of Object.entries(files)) {
      const file = join(root, app, ...rel.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, bytes)
    }
  }
  return root
}
function verify(apps: Record<string, Record<string, Buffer>>) {
  const lines: string[] = []
  const ok = verifyDist(dist(apps), { log: (l: string) => lines.push(l), fallback: { platform: 'win32', arch: 'x64' } })
  return { ok, out: lines.join('\n') }
}

describe('verify-native-unpack: each package by its own architecture (L10.3)', () => {
  it('reads the platform and architecture from the folder electron-builder writes each package to', () => {
    expect(packageOfAppDir('win-unpacked')).toEqual({ platform: 'win32', arch: 'x64' })
    expect(packageOfAppDir('win-arm64-unpacked')).toEqual({ platform: 'win32', arch: 'arm64' })
    expect(packageOfAppDir('win-ia32-unpacked')).toEqual({ platform: 'win32', arch: 'ia32' })
    expect(packageOfAppDir('mac-arm64')).toEqual({ platform: 'darwin', arch: 'arm64' })
    expect(packageOfAppDir('mac')).toEqual({ platform: 'darwin', arch: 'x64' })
    expect(packageOfAppDir('linux-unpacked')).toEqual({ platform: 'linux', arch: 'x64' })
    expect(packageOfAppDir('linux-arm64-unpacked')).toEqual({ platform: 'linux', arch: 'arm64' })
    for (const other of ['installer', '__appx-x64', 'win-unpacked-old', 'builder-debug.yml']) expect(packageOfAppDir(other), other).toBeNull()
  })

  it('looks for each native module where its own loader looks, for the package\'s architecture, in its order', () => {
    const arm = Object.fromEntries(requiredModules('win32', 'arm64').map((m: { label: string; candidates: string[] }) => [m.label, m.candidates]))
    expect(arm['better-sqlite3']).toEqual([
      'better-sqlite3/build/Debug/better_sqlite3.node', 'better-sqlite3/build/Release/better_sqlite3.node',
      'better-sqlite3/prebuilds/win32-arm64.node',
    ])
    expect(arm['node-pty (conpty)']).toEqual([
      'node-pty/build/Release/conpty.node', 'node-pty/lib/build/Release/conpty.node',
      'node-pty/build/Debug/conpty.node', 'node-pty/lib/build/Debug/conpty.node',
      'node-pty/prebuilds/win32-arm64/conpty.node', 'node-pty/lib/prebuilds/win32-arm64/conpty.node',
    ])
    expect(arm['node-pty (conpty_console_list)'].at(-2)).toBe('node-pty/prebuilds/win32-arm64/conpty_console_list.node')
    expect(arm['node-screenshots']).toEqual(['node-screenshots/node-screenshots.win32-arm64-msvc.node', 'node-screenshots-win32-arm64-msvc/node-screenshots.win32-arm64-msvc.node'])
    expect(requiredModules('linux', 'x64').map((m: { label: string }) => m.label)).toEqual(['better-sqlite3', 'node-pty'])
    // The loaders themselves, as installed: the order above is theirs.
    const nm = resolve(__dirname, '../../../node_modules')
    expect(readFileSync(join(nm, 'node-pty/lib/utils.js'), 'utf8')).toContain("var dirs = ['build/Release', 'build/Debug', \"prebuilds/\".concat(process.platform, \"-\").concat(process.arch)];")
    expect(readFileSync(join(nm, 'better-sqlite3/lib/binding.js'), 'utf8')).toMatch(/'build', 'Debug'[\s\S]*'build', 'Release'[\s\S]*if \(fs\.existsSync\(filename\)\)[\s\S]*require\(getPrebuildPath\(\) \|\| filename\)/)
    expect(readFileSync(join(nm, 'node-screenshots/index.js'), 'utf8')).toContain("require('./node-screenshots.win32-arm64-msvc.node')")
  })

  it('names the architecture of a path by its deepest folder or file name that has one', () => {
    expect(archNamedBy('node_modules/node-pty/prebuilds/win32-arm64/conpty/OpenConsole.exe')).toBe('arm64')
    expect(archNamedBy('node_modules/node-screenshots-win32-x64-msvc/node-screenshots.win32-x64-msvc.node')).toBe('x64')
    expect(archNamedBy('node_modules/node-pty/third_party/conpty/1.25.260303002/win10-arm64/conpty.dll')).toBe('arm64')
    expect(archNamedBy('node_modules/better-sqlite3/prebuilds/win32-arm64.node')).toBe('arm64')
    expect(archNamedBy('x64/thing/arm64-tool.exe')).toBe('arm64')
    expect(archNamedBy('lib/x86_64/a.dll')).toBe('x64')
    for (const none of ['AI Code Conductor.exe', 'd3dcompiler_47.dll', 'node_modules/better-sqlite3/build/Release/better_sqlite3.node', 'win32/a.dll', 'resources/elevate.exe']) expect(archNamedBy(none), none).toBeNull()
  })

  it('reads a Windows file\'s machine type from its header, and says why a file has none', () => {
    const reader = (b: Buffer) => (o: number, n: number) => b.subarray(o, o + n)
    expect(peMachineOf(reader(pe(ARM64)))).toEqual({ machine: ARM64 })
    expect(peMachineOf(reader(pe(X86)))).toEqual({ machine: X86 })
    expect(peMachineOf(reader(ELF))).toEqual({ problem: 'is not a Windows file (no MZ header)' })
    expect(peMachineOf(reader(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)])))).toEqual({ problem: 'has no PE signature at offset 0' })
  })

  it('passes an x64 app and an arm64 app, each of its own machine type, with the other architecture\'s copies named for it beside them', () => {
    const { ok, out } = verify({ 'win-unpacked': windowsApp('x64'), 'win-arm64-unpacked': windowsApp('arm64') })
    expect(ok, out).toBe(true)
    expect(out).toContain('package win-arm64-unpacked: win32-arm64')
    expect(out).toMatch(/node-screenshots: OK .*win-arm64-unpacked.*node-screenshots-win32-arm64-msvc[\\/]node-screenshots\.win32-arm64-msvc\.node/)
    expect(out).toMatch(/node-pty \(conpty\): OK .*win-arm64-unpacked.*prebuilds[\\/]win32-arm64[\\/]conpty\.node/)
    expect(out).toMatch(/better-sqlite3: OK .*win-unpacked.*prebuilds[\\/]win32-x64\.node/)
    const counts = /win-arm64-unpacked: \d+ Windows files checked by machine type \(([^)]*)\)/.exec(out)?.[1] ?? ''
    expect(counts.split(', ').sort()).toEqual(['arm64 10', 'not Windows 2', 'x64 7', 'x86 1'])
    expect(out).toContain('x86  resources/elevate.exe  (electron-builder\'s elevate.exe is x86 in every Windows package)')
    expect(out).toContain('arm64  AI Code Conductor.exe  (the package is arm64)')
    // resources/helper/ is verify:helper's: its x64 app helper in the arm64 fixture is not read here.
    expect(out).toContain("resources/helper/ is verify:helper's")
    expect(out).not.toMatch(/resources\/helper\/\S/)
  })

  it('fails a wrong program inside the arm64 package: an x64 app exe or library where the arm64 app runs it', () => {
    for (const rel of ['AI Code Conductor.exe', 'ffmpeg.dll']) {
      const { ok, out } = verify({ 'win-arm64-unpacked': { ...windowsApp('arm64'), [rel]: pe(X64) } })
      expect(ok, rel).toBe(false)
      expect(out).toContain(`win-arm64-unpacked: WRONG MACHINE  ${rel} is x64, not arm64 (the package is arm64)`)
    }
    // And the other way round in the x64 package.
    const back = verify({ 'win-unpacked': { ...windowsApp('x64'), 'ffmpeg.dll': pe(ARM64) } })
    expect(back.ok).toBe(false)
    expect(back.out).toContain('WRONG MACHINE  ffmpeg.dll is arm64, not x64 (the package is x64)')
  })

  it('fails an x64 native module in the arm64 package where its loader would pick it, and one in a folder named for arm64', () => {
    // node-pty's loader tries build/Release before the prebuild: an x64 build there is what the arm64 app would load.
    const built = verify({ 'win-arm64-unpacked': { ...windowsApp('arm64'), [`${NM}/node-pty/build/Release/conpty.node`]: pe(X64) } })
    expect(built.ok).toBe(false)
    expect(built.out).toContain('WRONG MACHINE  resources/app.asar.unpacked/node_modules/node-pty/build/Release/conpty.node is x64, not arm64 (the package is arm64)')
    const prebuilt = verify({ 'win-arm64-unpacked': { ...windowsApp('arm64'), [`${NM}/better-sqlite3/prebuilds/win32-arm64.node`]: pe(X64) } })
    expect(prebuilt.ok).toBe(false)
    expect(prebuilt.out).toContain('better-sqlite3/prebuilds/win32-arm64.node is x64, not arm64 (its path names arm64)')
    // better-sqlite3's loader (13.2.0) tries a compiled binary before the prebuild: an x64 one left in build/Release is what the arm64 app would load.
    const compiled = verify({ 'win-arm64-unpacked': { ...windowsApp('arm64'), [`${NM}/better-sqlite3/build/Release/better_sqlite3.node`]: pe(X64) } })
    expect(compiled.ok).toBe(false)
    expect(compiled.out).toMatch(/better-sqlite3: OK .*build[\\/]Release[\\/]better_sqlite3\.node/)
    expect(compiled.out).toContain('WRONG MACHINE  resources/app.asar.unpacked/node_modules/better-sqlite3/build/Release/better_sqlite3.node is x64, not arm64 (the package is arm64)')
    const screenshots = verify({ 'win-arm64-unpacked': { ...windowsApp('arm64'), [`${NM}/node-screenshots-win32-arm64-msvc/node-screenshots.win32-arm64-msvc.node`]: pe(X64) } })
    expect(screenshots.ok).toBe(false)
  })

  it('fails the arm64 package when a module its loader needs for arm64 is missing (the x64 one alone is not enough)', () => {
    const files = windowsApp('arm64')
    delete files[`${NM}/node-screenshots-win32-arm64-msvc/node-screenshots.win32-arm64-msvc.node`]
    const { ok, out } = verify({ 'win-arm64-unpacked': files })
    expect(ok).toBe(false)
    expect(out).toMatch(/node-screenshots: MISSING/)
    const noPty = windowsApp('arm64')
    delete noPty[`${NM}/node-pty/prebuilds/win32-arm64/conpty/OpenConsole.exe`]
    const pty = verify({ 'win-arm64-unpacked': noPty })
    expect(pty.ok).toBe(false)
    expect(pty.out).toMatch(/node-pty bundled ConPTY: MISSING .*win32-arm64[\\/]conpty[\\/]OpenConsole\.exe is missing/)
  })

  it('fails an elevate.exe that is not x86, and a .exe or .dll that is not a Windows file; another platform\'s .node is listed, not failed', () => {
    const elevate = verify({ 'win-unpacked': { ...windowsApp('x64'), [ELEVATE]: pe(X64) } })
    expect(elevate.ok).toBe(false)
    expect(elevate.out).toContain('resources/elevate.exe is x64, not x86')
    const notPe = packageMachineProblems('app', 'arm64', { files: ['a.dll', 'b.node'], reader: () => () => ELF })
    expect(notPe.problems).toEqual(['a.dll is not a Windows file (no MZ header)'])
    expect(notPe.inventory).toEqual([{ file: 'b.node', machine: null, rule: 'not a Windows file: another platform\'s prebuild, never loaded here' }])
    expect(packageMachineProblems('app', 'armv7l', { files: [] }).problems).toEqual(['no machine type is known for the package architecture "armv7l"'])
  })

  it('checks a package whose folder does not say its architecture as this machine\'s, and says so', () => {
    const { ok, out } = verify({ 'custom-out': windowsApp('x64') })
    expect(ok, out).toBe(true)
    expect(out).toContain("custom-out: its name does not say its architecture; checked as this machine's (win32-x64)")
  })
})

// 2.1.3-beta.45 (GUIDE45 PR 10): the Feature Guide's pictures are in the packed
// app of each system, in both apps of the Windows installer. The check reads
// each app.asar beside the unpacked tree, against what the build was given (the
// texts and pictures fetch.cjs laid out) and, in a release, against recorded.json.
describe('verify-native-unpack: the guide’s pictures are in each packed app', () => {
  it('@electron/asar, which the check requires, is declared here at the version the lockfile holds', () => {
    const read = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../../..', name), 'utf8'))
    const lock = read('package-lock.json')
    const held = lock.packages['node_modules/@electron/asar'].version
    expect(read('package.json').devDependencies['@electron/asar']).toBe(held)
    expect(lock.packages[''].devDependencies['@electron/asar']).toBe(held)
  })

  // (createPackageFromFiles, not createPackage: the latter lists files with glob 7, which this repository's
  // minimatch override leaves unable to. electron-builder writes app.asar itself; the check only reads it.)
  const asar = createRequire(__filename)('@electron/asar') as { createPackageFromFiles: (from: string, to: string, files: string[]) => Promise<void> }
  /** Every folder and file under `dir`, a folder before what it holds. */
  const under = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => [join(dir, e.name), ...(e.isDirectory() ? under(join(dir, e.name)) : [])])
  const ONE = Buffer.from('\0\0\0\x20ftypavif\0\0\0\0the first picture', 'latin1')
  const TWO = Buffer.from('\0\0\0\x20ftypavif\0\0\0\0the second picture', 'latin1')
  const nameOf = (b: Buffer) => `${createHash('sha256').update(b).digest('hex').slice(0, 20)}.avif`
  const PICTURES: Array<[string, Buffer]> = [[nameOf(ONE), ONE], [nameOf(TWO), TWO]]

  /** A folder of this test's own, with these files. */
  function folder(files: Record<string, Buffer | string>): string {
    const root = mkdtempSync(join(tmpdir(), 'ccc-guide-asar-'))
    made.push(root)
    for (const [rel, bytes] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      writeFileSync(join(root, rel), bytes)
    }
    return root
  }

  /** A checkout as fetch.cjs leaves it: the texts, the pictures and recorded.json. */
  function given({ texts = [['canvas-dark', PICTURES]] as Array<[string, Array<[string, Buffer]>]>, accepted = ['canvas-dark.pack'] } = {}) {
    const files: Record<string, Buffer | string> = {
      'src/shared/guide/recorded.json': JSON.stringify(accepted.length
        ? { v: 1, run: 7, commit: 'a'.repeat(40), version: '1.2.3', packs: accepted.map((name) => ({ name, size: 10, sha256: 'b'.repeat(64) })) }
        : { v: 1, run: null, commit: null, version: null, packs: [] }),
    }
    for (const [pack, pictures] of texts) {
      files[`src/renderer/guide/pictures/${pack}.json`] = JSON.stringify({ images: pictures.map(([name, b]) => ({ name, bytes: b.length })) })
      for (const [name, b] of pictures) files[`src/renderer/public/guide-pictures/${name}`] = b
    }
    return folder(files)
  }

  /** Windows apps, each with an app.asar holding these pictures. */
  async function packed(apps: Record<string, Array<[string, Buffer]> | null>): Promise<string> {
    const archOf = (app: string) => (app.includes('arm64') ? 'arm64' : 'x64')
    const out = dist(Object.fromEntries(Object.keys(apps).map((app) => [app, windowsApp(archOf(app))])))
    for (const [app, pictures] of Object.entries(apps)) {
      if (!pictures) continue
      const source = folder({ 'out/main/index.js': 'x', ...Object.fromEntries(pictures.map(([n, b]) => [`out/renderer/guide-pictures/${n}`, b])) })
      await asar.createPackageFromFiles(source, join(out, app, 'resources', 'app.asar'), under(source))
    }
    return out
  }

  function check(out: string, root: string, required: boolean) {
    const lines: string[] = []
    const ok = verifyDist(out, { log: (l: string) => lines.push(l), fallback: { platform: 'win32', arch: 'x64' }, pictures: { root, required } })
    return { ok, out: lines.join('\n') }
  }

  const BOTH = { 'win-unpacked': PICTURES, 'win-arm64-unpacked': PICTURES }

  it('passes a release’s build where both Windows apps hold every picture, and says how many', async () => {
    const got = check(await packed(BOTH), given(), true)
    expect(got.ok, got.out).toBe(true)
    for (const app of ['win-unpacked', 'win-arm64-unpacked']) expect(got.out).toContain(`${app}: the guide: 2 pictures of 1 pack(s)`)
  }, 60_000)

  it.each<[string, Record<string, Array<[string, Buffer]> | null>, RegExp]>([
    ['the arm64 app holds one picture less', { ...BOTH, 'win-arm64-unpacked': [PICTURES[0]] }, /win-arm64-unpacked.*missing/],
    ['a picture is other bytes of the same length', { ...BOTH, 'win-unpacked': [PICTURES[0], [PICTURES[1][0], Buffer.from(PICTURES[1][1].map((b, i) => (i === 14 ? b ^ 1 : b)))]] }, /win-unpacked.*other bytes/],
    ['an app holds a picture no text names', { ...BOTH, 'win-unpacked': [...PICTURES, ['f'.repeat(20) + '.avif', ONE]] }, /win-unpacked.*no text names/],
    ['an app has no app.asar', { ...BOTH, 'win-arm64-unpacked': null }, /win-arm64-unpacked.*app\.asar/],
  ])('fails when %s', async (_what, apps, why) => {
    const got = check(await packed(apps), given(), true)
    expect(got.ok).toBe(false)
    expect(got.out).toMatch(why)
  }, 60_000)

  it.each<[string, Parameters<typeof given>[0], RegExp]>([
    ['nothing was laid out', { texts: [] }, /canvas-dark\.pack.*not laid out/],
    ['one accepted pack was not laid out', { accepted: ['canvas-dark.pack', 'canvas-light.pack'] }, /canvas-light\.pack.*not laid out/],
    ['no pack is accepted', { accepted: [], texts: [] }, /no pictures are accepted/],
    ['a pack is laid out that is not accepted', { texts: [['canvas-dark', PICTURES], ['memory-dark', PICTURES]] }, /memory-dark.*not in recorded\.json/],
  ])('a release’s build fails when %s', async (_what, what, why) => {
    const got = check(await packed(BOTH), given(what), true)
    expect(got.ok).toBe(false)
    expect(got.out).toMatch(why)
  }, 60_000)

  it('a build that is no release goes on with no pictures, and says so', async () => {
    const got = check(await packed({ 'win-unpacked': null }), given({ texts: [] }), false)
    expect(got.ok, got.out).toBe(true)
    expect(got.out).toContain('the guide: no pictures in this build')
  }, 60_000)

  it('a build that is no release is still held to what it was given', async () => {
    const got = check(await packed({ 'win-unpacked': [PICTURES[0]] }), given(), false)
    expect(got.ok).toBe(false)
    expect(got.out).toMatch(/missing/)
  }, 60_000)

  it('run as the release runs it, GUIDE_PICTURES_REQUIRED=true demands them and nothing else does', async () => {
    const root = given({ texts: [] })
    const apps = await packed({ 'win-unpacked': null })
    cpSync(apps, join(root, 'dist'), { recursive: true })
    const script = resolve(__dirname, '../../../scripts/verify-native-unpack.mjs')
    const run = (required: string | undefined) => {
      const env = { ...process.env }
      delete env.GUIDE_PICTURES_REQUIRED
      if (required !== undefined) env.GUIDE_PICTURES_REQUIRED = required
      return spawnSync(process.execPath, [script], { cwd: root, env, encoding: 'utf8' })
    }
    expect(run('true').status).toBe(1)
    expect(run('true').stdout).toMatch(/not laid out/)
    for (const other of [undefined, 'false', '']) expect(run(other).status, String(other)).toBe(0)
  }, 60_000)
})
