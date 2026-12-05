import { describe, it, expect, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve, win32 } from 'path'
import { Script } from 'vm'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { buildPe } from './pe-image'
import {
  BETA29,
  PROBE_SOURCE,
  UNINSTALLER,
  bootLine,
  cleanEnv,
  folderOfUninstallString,
  installedMachineProblems,
  isSqliteHeader,
  parseArgs,
  probeProblems,
  recordProblems,
  versionOfInstaller,
} from '../../../scripts/ci/windows-install-check.mjs'

/**
 * 2.1.3-beta.30 (plan steps L10.5 and L10.6, choice C13, planning #530): the
 * install job installs the one Windows installer on x64 and on Windows on Arm
 * before anything is published, and the update-path jobs install it over
 * 2.1.3-beta.29. The script's checks are pure apart from what they read on the
 * runner, so they are driven here with small fixtures; the runner jobs are the
 * evidence that the readings are what these checks expect.
 */

const ROOT = resolve(__dirname, '../../..')
const X64 = 0x8664
const ARM64 = 0xaa64
const X86 = 0x14c
const pe = (machine: number) => Buffer.from(buildPe({ machine, plus: machine !== X86, imports: ['kernel32.dll'] }).bytes)
const made: string[] = []
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true })
})
const NM = 'resources/app.asar.unpacked/node_modules'
function installFolder(files: Record<string, Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'ccc-install-check-'))
  made.push(dir)
  for (const [rel, b] of Object.entries(files)) {
    const f = join(dir, ...rel.split('/'))
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, b)
  }
  return dir
}
const armInstall = (over: Record<string, Buffer> = {}) => installFolder({
  'AI Code Conductor.exe': pe(ARM64),
  [UNINSTALLER]: pe(X86),
  'resources/elevate.exe': pe(X86),
  'ffmpeg.dll': pe(ARM64),
  [`${NM}/node-pty/prebuilds/win32-arm64/conpty.node`]: pe(ARM64),
  [`${NM}/node-pty/prebuilds/win32-x64/conpty.node`]: pe(X64),
  [`${NM}/better-sqlite3/prebuilds/win32-arm64.node`]: pe(ARM64),
  'resources/helper/windows-x64/aicc-helper.exe': pe(X64),
  ...over,
})

describe('windows-install-check: the install job and the update paths (L10.5, L10.6)', () => {
  it('takes install and update with exactly their arguments', () => {
    expect(parseArgs(['install', '--installer', 'installer/AI-Code-Conductor-2.1.3-beta.30.exe', '--arch', 'arm64'])).toEqual({ command: 'install', installer: 'installer/AI-Code-Conductor-2.1.3-beta.30.exe', arch: 'arm64' })
    const sum = 'a'.repeat(64)
    expect(parseArgs(['update', '--from', 'old/AI-Code-Conductor-2.1.3-beta.29.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-2.1.3-beta.30.exe', '--before', 'x64', '--arch', 'arm64'])).toEqual({ command: 'update', from: 'old/AI-Code-Conductor-2.1.3-beta.29.exe', 'from-sha256': sum, to: 'AI-Code-Conductor-2.1.3-beta.30.exe', before: 'x64', arch: 'arm64' })
    for (const bad of [
      [],
      ['uninstall'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'ia32'],
      ['install', '--installer', 'setup.exe', '--arch', 'x64'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'x64', '--arch', 'x64'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'x64', '--again'],
      ['update', '--from', 'AI-Code-Conductor-1.0.0.exe', '--from-sha256', 'ABC', '--to', 'AI-Code-Conductor-1.0.1.exe', '--before', 'x64', '--arch', 'x64'],
      ['update', '--from', 'AI-Code-Conductor-1.0.0.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-1.0.1.exe', '--arch', 'x64'],
    ]) expect(parseArgs(bad), bad.join(' ')).toHaveProperty('problem')
    expect(versionOfInstaller('C:\\a\\AI-Code-Conductor-2.1.3-beta.30.exe')).toBe('2.1.3-beta.30')
    expect(versionOfInstaller('AI-Code-Conductor-2.1.3-beta.30-store.appx')).toBeNull()
  })

  it('reads the boot line the app writes (src/main/index.ts) and a SQLite file\'s header', () => {
    const index = readFileSync(join(ROOT, 'src', 'main', 'index.ts'), 'utf8')
    expect(index).toContain('logInfo(`[boot] AI Code Conductor ${app.getVersion()} running as ${process.platform}-${process.arch}`)')
    expect(bootLine('2.1.3-beta.30', 'arm64')).toBe('[boot] AI Code Conductor 2.1.3-beta.30 running as win32-arm64')
    expect(isSqliteHeader(Buffer.from('SQLite format 3\0\x10\x00', 'latin1'))).toBe(true)
    expect(isSqliteHeader(Buffer.alloc(16))).toBe(false)
    expect(isSqliteHeader(Buffer.alloc(0))).toBe(false)
  })

  it('starts the app and the probes with the Windows variables only, never the job\'s tokens', () => {
    const env = cleanEnv({ SystemRoot: 'C:\\Windows', PATH: 'C:\\x', LOCALAPPDATA: 'C:\\L', GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret', ACTIONS_RUNTIME_TOKEN: 'secret', NODE_OPTIONS: '--require x' }, { CCC_E2E_DATA_DIR: 'C:\\d' })
    expect(env).toEqual({ SystemRoot: 'C:\\Windows', PATH: 'C:\\x', LOCALAPPDATA: 'C:\\L', CCC_E2E_DATA_DIR: 'C:\\d' })
  })

  it('reads the install folder from the install record and checks the record\'s version', () => {
    expect(folderOfUninstallString('"C:\\Users\\r\\AppData\\Local\\Programs\\AI Code Conductor\\Uninstall AI Code Conductor.exe" /currentuser')).toBe('C:\\Users\\r\\AppData\\Local\\Programs\\AI Code Conductor')
    // Windows path rules on every system the suite runs on.
    expect(folderOfUninstallString('C:\\P\\App\\uninstall.exe /S')).toBe('C:\\P\\App')
    expect(folderOfUninstallString('')).toBeNull()
    expect(recordProblems({ DisplayVersion: '2.1.3-beta.30', folder: 'C:\\x' }, '2.1.3-beta.30')).toEqual([])
    expect(recordProblems({ DisplayVersion: '2.1.3-beta.29', folder: 'C:\\x' }, '2.1.3-beta.30')).toEqual(['the install record says version "2.1.3-beta.29", not 2.1.3-beta.30'])
    expect(recordProblems(null, '2.1.3-beta.30')).toHaveLength(1)
    expect(recordProblems({ DisplayVersion: '2.1.3-beta.30', folder: null, UninstallString: '' }, '2.1.3-beta.30')).toHaveLength(1)
  })

  it('passes an arm64 install whose every program and module is arm64 (the uninstaller and elevate.exe x86, the copies named for x64 x64), and fails a wrong one', () => {
    expect(installedMachineProblems(armInstall(), 'arm64').problems).toEqual([])
    // The x64 app installed where the arm64 one belongs.
    expect(installedMachineProblems(armInstall({ 'AI Code Conductor.exe': pe(X64) }), 'arm64').problems).toEqual(['AI Code Conductor.exe is x64, not arm64 (the package is arm64)'])
    // An x64 native module where the arm64 app loads it.
    expect(installedMachineProblems(armInstall({ [`${NM}/better-sqlite3/prebuilds/win32-arm64.node`]: pe(X64) }), 'arm64').problems).toEqual(['resources/app.asar.unpacked/node_modules/better-sqlite3/prebuilds/win32-arm64.node is x64, not arm64 (its path names arm64)'])
    // A file left by an older x64 install that the update did not replace.
    expect(installedMachineProblems(armInstall({ 'libEGL.dll': pe(X64) }), 'arm64').problems).toEqual(['libEGL.dll is x64, not arm64 (the package is arm64)'])
    // The uninstaller is x86 by name only.
    expect(installedMachineProblems(armInstall({ [UNINSTALLER]: pe(ARM64) }), 'arm64').problems).toEqual([`${UNINSTALLER} is arm64, not x86 (an NSIS program, x86 in every Windows install)`])
  })

  it('reads the probe: the installed program\'s architecture, the terminal under the bundled console, the database and the screenshot module', () => {
    const dir = 'C:\\P\\AI Code Conductor'
    const bundled = win32.join(dir, 'resources', 'app.asar.unpacked', 'node_modules', 'node-pty', 'prebuilds', 'win32-arm64', 'conpty', 'OpenConsole.exe')
    const good = { platform: 'win32', arch: 'arm64', pty: { answered: true, console: bundled }, sqlite: { ok: true }, screenshots: { ok: true } }
    expect(probeProblems(good, { arch: 'arm64', installDir: dir })).toEqual([])
    expect(probeProblems({ ...good, pty: { answered: true, console: bundled.toUpperCase() } }, { arch: 'arm64', installDir: dir })).toEqual([])
    expect(probeProblems({ ...good, arch: 'x64' }, { arch: 'arm64', installDir: dir })).toEqual(['the installed program runs as win32-x64, not win32-arm64'])
    expect(probeProblems({ ...good, pty: { answered: true, console: 'C:\\Windows\\System32\\conhost.exe' } }, { arch: 'arm64', installDir: dir })[0]).toMatch(/^the terminal's console is C:\\Windows\\System32\\conhost\.exe, not the bundled /)
    expect(probeProblems({ ...good, pty: { answered: true, console: bundled.replace('win32-arm64', 'win32-x64') } }, { arch: 'arm64', installDir: dir })).toHaveLength(1)
    expect(probeProblems({ ...good, pty: { answered: false, error: 'no answer', console: null } }, { arch: 'arm64', installDir: dir })).toEqual(['the terminal did not answer: no answer', 'no OpenConsole.exe was started for the terminal: it did not run under the bundled console'])
    expect(probeProblems({ ...good, sqlite: { ok: false, error: 'x' }, screenshots: { ok: false, error: 'y' } }, { arch: 'arm64', installDir: dir })).toEqual(['better-sqlite3 did not open a database: x', 'node-screenshots did not load: y'])
    expect(probeProblems(null, { arch: 'arm64', installDir: dir })).toEqual(['the probe printed no reading'])
  })

  it('the probe is a script the installed program can run as Node: the app\'s own modules, the bundled console asked for as the app asks', () => {
    expect(() => new Script(PROBE_SOURCE)).not.toThrow()
    expect(PROBE_SOURCE).toContain("useConpty: true, useConptyDll: true")
    expect(readFileSync(join(ROOT, 'src', 'main', 'bundled-conpty.ts'), 'utf8')).toContain('const BUNDLED_CONPTY_OPTIONS: ConptySpawnOptions = Object.freeze({ useConpty: true, useConptyDll: true })')
    expect(PROBE_SOURCE).toContain("path.join(res, 'app.asar.unpacked', 'node_modules')")
    // The typed line differs from the answer, so the echo of the typing never reads as an answer.
    expect(PROBE_SOURCE).toContain("pty.write('echo PTY-^OK-' + nonce + '\\r')")
    expect(PROBE_SOURCE).toContain("text.includes('PTY-OK-' + nonce)")
  })

  it('release.yml installs on x64 and Windows on Arm before anything is published; ci.yml does the same for the release/* test installer, with the update paths', () => {
    type Step = { name?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; if?: unknown; shell?: string }
    type Job = { name?: string; if?: unknown; needs?: string | string[]; 'runs-on'?: string; strategy?: { 'fail-fast'?: boolean; matrix: { include: Array<Record<string, string>> } }; steps: Step[]; permissions?: Record<string, string> }
    const load = (f: string) => (yaml.load(readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')) as { jobs: Record<string, Job> }).jobs
    const release = load('.github/workflows/release.yml')
    const ci = load('.github/workflows/ci.yml')
    const BOTH = [{ os: 'windows-2025', arch: 'x64' }, { os: 'windows-11-arm', arch: 'arm64' }]

    const inst = release['install-windows']
    expect(inst.needs).toEqual(['build-windows'])
    expect(inst.if).toBeUndefined()
    expect(inst.strategy).toEqual({ 'fail-fast': false, matrix: { include: BOTH } })
    expect(inst['runs-on']).toBe('${{ matrix.os }}')
    expect(inst.permissions).toEqual({ contents: 'read' })
    expect(inst.steps.find((s) => s.uses?.startsWith('actions/download-artifact@'))?.with).toEqual({ name: 'windows-installer', path: 'installer' })
    const run = inst.steps.at(-1)!
    expect(run.env).toEqual({ INSTALLER: 'installer/${{ needs.build-windows.outputs.installer }}', ARCH: '${{ matrix.arch }}' })
    expect(run.run).toBe('node scripts/ci/windows-install-check.mjs install --installer "$env:INSTALLER" --arch "$env:ARCH"')
    expect(release.release.needs).toContain('install-windows')
    // The job holds no secret.
    expect(JSON.stringify(inst)).not.toMatch(/secrets\./)

    const ciInst = ci['release-windows-install']
    expect(ciInst.strategy).toEqual({ 'fail-fast': false, matrix: { include: BOTH } })
    expect(ciInst.steps.find((s) => s.uses?.startsWith('actions/download-artifact@'))?.with).toEqual({ name: 'windows-installer-${{ github.sha }}', path: 'installer' })
    expect(ciInst.steps.at(-1)!.run).toContain('node scripts/ci/windows-install-check.mjs install --installer $exe[0].FullName --arch $env:ARCH')
    const upd = ci['release-windows-update']
    expect(upd.strategy!.matrix.include).toEqual([
      { path: 'x64 to x64', os: 'windows-2025', from: 'beta29', before: 'x64', arch: 'x64' },
      { path: 'x64 to arm64', os: 'windows-11-arm', from: 'beta29', before: 'x64', arch: 'arm64' },
      { path: 'arm64 to arm64', os: 'windows-11-arm', from: 'new', before: 'arm64', arch: 'arm64' },
    ])
    const updRun = upd.steps.at(-1)!.run!
    expect(updRun).toContain(`/releases/download/v${BETA29.version}/${BETA29.file}`)
    expect(updRun).toContain(`$sum = '${BETA29.sha256}'`)
    expect(updRun).toContain('node scripts/ci/windows-install-check.mjs update --from $from --from-sha256 $sum --to $to --before $env:BEFORE --arch $env:ARCH')
    for (const job of [ciInst, upd]) expect(JSON.stringify(job)).not.toMatch(/secrets\.|GH_TOKEN/)
    // The installer job prints the size beside 2.1.3-beta.29's, after packaging and before the upload.
    const steps = ci['release-windows-installer'].steps
    const size = steps.findIndex((s) => s.name === "Print the installer's size beside 2.1.3-beta.29's")
    // A test installer is never published: on a dispatch electron-builder would try to, and stop for want of a token (run 47523237743).
    const pack = steps.findIndex((s) => s.run?.trim() === 'npx electron-builder --win --publish never --config.npmRebuild=false')
    expect(pack, 'the packaging step, never publishing').toBeGreaterThan(-1)
    expect(size).toBeGreaterThan(pack)
    expect(size).toBeLessThan(steps.findIndex((s) => s.name === 'Upload Windows installer'))
    expect(steps[size].run).toContain(`$old = ${BETA29.bytes}`)
  })

  it('release.yml\'s signature check takes both apps and every program in each', () => {
    const wf = readFileSync(join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n')
    const at = wf.indexOf('      - name: Verify Windows signature\n')
    const step = wf.slice(at, wf.indexOf('\n      - name:', at + 10))
    expect(step).toContain("foreach ($want in @('win-unpacked', 'win-arm64-unpacked')) {")
    expect(step).toContain("$every = @(Get-ChildItem -LiteralPath $dir.FullName -Recurse -File -Filter '*.exe' | Where-Object { $named -notcontains $_.FullName.ToLowerInvariant() })")
    expect(step).toContain('if ($es.Status -ne \'Valid\') { throw "Signature on $file is $($es.Status): $($es.StatusMessage)" }')
    expect(step).toContain('if (-not $microsoftConsole -and $es.SignerCertificate.Thumbprint -ne $env:SIGN_THUMBPRINT)')
    expect(step).toContain("$microsoftConsole = $item.Name -eq 'OpenConsole.exe' -and $file -like '*\\node_modules\\node-pty\\*'")
  })

  it('each app is packed with a 7z filter the installer\'s own extractor reads (BCJ), never 7-Zip\'s ARM64 filter', () => {
    // Run 47524548245: packed with 7-Zip's own choice, every arm64 .exe and .dll
    // was left out of the install (the arm64 app without its exe, the x64 app
    // without its arm64 helper) and the installer still exited 0. 7-Zip 24.09
    // gives arm64 programs its ARM64 filter; Nsis7z, which extracts each app at
    // install time, has no ARM64 decoder.
    type Step = { name?: string; run?: string; env?: Record<string, string> }
    const jobsOf = (f: string) => (yaml.load(readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n')) as { jobs: Record<string, { steps: Step[] }> }).jobs
    for (const [file, job, name] of [
      ['.github/workflows/release.yml', 'build-windows', 'Package Windows installer'],
      ['.github/workflows/ci.yml', 'release-windows-installer', 'Package Windows installer (release/* branches only)'],
    ]) {
      const step = jobsOf(file)[job].steps.find((s) => s.name === name)
      expect(step?.run, `${file} ${job}`).toMatch(/npx electron-builder --win /)
      expect(step?.env?.ELECTRON_BUILDER_7Z_FILTER, `${file} ${job}`).toBe('BCJ')
    }
    // electron-builder hands it to 7-Zip as -mf=BCJ (its own code), and without it names no filter.
    const { compute7zCompressArgs } = require(join(ROOT, 'node_modules/app-builder-lib/out/targets/archive.js')) as { compute7zCompressArgs: (format: string, options: Record<string, unknown>) => string[] }
    const was = process.env.ELECTRON_BUILDER_7Z_FILTER
    try {
      delete process.env.ELECTRON_BUILDER_7Z_FILTER
      expect(compute7zCompressArgs('7z', { isRegularFile: true, method: 'DEFAULT', compression: 'normal' }).filter((a) => a.startsWith('-mf'))).toEqual([])
      process.env.ELECTRON_BUILDER_7Z_FILTER = 'BCJ'
      expect(compute7zCompressArgs('7z', { isRegularFile: true, method: 'DEFAULT', compression: 'normal' }).filter((a) => a.startsWith('-mf'))).toEqual(['-mf=BCJ'])
    } finally {
      if (was === undefined) delete process.env.ELECTRON_BUILDER_7Z_FILTER
      else process.env.ELECTRON_BUILDER_7Z_FILTER = was
    }
    // The installer extracts each app with Nsis7z.
    expect(readFileSync(join(ROOT, 'node_modules/app-builder-lib/templates/nsis/include/extractAppPackage.nsh'), 'utf8')).toContain('Nsis7z::Extract')
  })
})
