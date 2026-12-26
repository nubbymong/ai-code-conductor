import { describe, it, expect, afterAll } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve, win32 } from 'path'
import { Script } from 'vm'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { APP_NAME } from '../../../src/shared/app-name'
import { buildPe } from './pe-image'
import {
  APP_DIRS,
  BETA29,
  BETA37,
  BETA44,
  SHOWN_NAME,
  FORMER_NAME,
  linkProblems,
  markerProblems,
  pictureDistance,
  iconProblems,
  SAME_ICON,
  RECORD_NAME_TEST,
  shownNameOf,
  MACHINES_PAGE_NOT_SHOWN,
  STABLE212,
  countsLineOf,
  countsLineProblems,
  inventoryOf,
  inventoryProblems,
  seedCopies,
  PROBE_SOURCE,
  UNINSTALLER,
  UPDATER_ARGUMENTS,
  installerArguments,
  updaterLegProblems,
  freshInstallProblems,
  keptFolderProblems,
  savedFolderProblems,
  SAVED_FOLDER_CASES,
  appFileLists,
  bootLine,
  cleanEnv,
  completenessProblems,
  extraFiles,
  fileListOf,
  folderOfUninstallString,
  hiveOf,
  installedMachineProblems,
  isSqliteHeader,
  parseAppFileLists,
  parseArgs,
  probeProblems,
  recordProblems,
  scopeProblems,
  settingsFileOf,
  settingsLine,
  versionOfInstaller,
} from '../../../scripts/ci/windows-install-check.mjs'
import { packageOfAppDir } from '../../../scripts/verify-native-unpack.mjs'
import { updaterInstallerArguments } from '../../../src/main/installer-arguments'

/**
 * 2.1.3-beta.30 (plan steps L10.5 and L10.6, choice C13): the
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
  it('takes files, install and update with exactly their arguments', () => {
    const lists = 'app-files/windows-app-files.json'
    expect(parseArgs(['install', '--installer', 'installer/AI-Code-Conductor-2.1.3-beta.30.exe', '--arch', 'arm64', '--scope', 'per-machine', '--files', lists])).toEqual({ command: 'install', installer: 'installer/AI-Code-Conductor-2.1.3-beta.30.exe', arch: 'arm64', scope: 'per-machine', files: lists })
    const sum = 'a'.repeat(64)
    expect(parseArgs(['update', '--from', 'old/AI-Code-Conductor-2.1.3-beta.29.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-2.1.3-beta.30.exe', '--before', 'x64', '--arch', 'arm64', '--files', lists])).toEqual({ command: 'update', from: 'old/AI-Code-Conductor-2.1.3-beta.29.exe', 'from-sha256': sum, to: 'AI-Code-Conductor-2.1.3-beta.30.exe', before: 'x64', arch: 'arm64', files: lists })
    expect(parseArgs(['files', '--dist', 'dist', '--out', lists])).toEqual({ command: 'files', dist: 'dist', out: lists })
    const install = ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'x64']
    for (const bad of [
      [],
      ['uninstall'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe'],
      ['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'ia32', '--scope', 'per-user', '--files', lists],
      ['install', '--installer', 'setup.exe', '--arch', 'x64', '--scope', 'per-user', '--files', lists],
      [...install, '--arch', 'x64', '--scope', 'per-user', '--files', lists],
      [...install, '--scope', 'per-user', '--files', lists, '--again'],
      // The scope and the package's file list are never left to a default.
      [...install, '--files', lists],
      [...install, '--scope', 'per-user'],
      [...install, '--scope', 'everyone', '--files', lists],
      ['update', '--from', 'AI-Code-Conductor-1.0.0.exe', '--from-sha256', 'ABC', '--to', 'AI-Code-Conductor-1.0.1.exe', '--before', 'x64', '--arch', 'x64', '--files', lists],
      ['update', '--from', 'AI-Code-Conductor-1.0.0.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-1.0.1.exe', '--arch', 'x64', '--files', lists],
      ['update', '--from', 'AI-Code-Conductor-1.0.0.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-1.0.1.exe', '--before', 'x64', '--arch', 'x64'],
      ['files', '--dist', 'dist'],
    ]) expect(parseArgs(bad), bad.join(' ')).toHaveProperty('problem')
    expect(versionOfInstaller('C:\\a\\AI-Code-Conductor-2.1.3-beta.30.exe')).toBe('2.1.3-beta.30')
    expect(versionOfInstaller('C:/a/AI-Code-Conductor-2.1.3-beta.30.exe')).toBe('2.1.3-beta.30')
    expect(versionOfInstaller('AI-Code-Conductor-2.1.3-beta.30-store.appx')).toBeNull()
  })

  it('reads the boot line the app writes (src/main/index.ts) and a SQLite file\'s header', () => {
    const index = readFileSync(join(ROOT, 'src', 'main', 'index.ts'), 'utf8')
    // The name is the package's (src/shared/app-name.ts), and the check looks for the same one.
    expect(index).toContain('logInfo(`[boot] ${APP_NAME} ${app.getVersion()} running as ${process.platform}-${process.arch}`)')
    expect(bootLine('1.0.0', 'x64')).toBe(`[boot] ${APP_NAME} 1.0.0 running as win32-x64`)
    // A build of before the new name says the former one.
    expect(bootLine('2.1.3-beta.30', 'arm64', FORMER_NAME)).toBe('[boot] AI Code Conductor 2.1.3-beta.30 running as win32-arm64')
    expect(shownNameOf(APP_NAME)).toBe(APP_NAME)
    expect(shownNameOf('AI Code Conductor 2.1.2')).toBe(FORMER_NAME)
    expect(RECORD_NAME_TEST).toContain(`-like '${APP_NAME}*'`)
    expect(RECORD_NAME_TEST).toContain("-like 'AI Code Conductor*'")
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

  it('reads which hive an install record is in, and holds each install to its scope: per-user under this user\'s Programs, per-machine under the 64-bit Program Files (L10.4)', () => {
    const hklm = 'Microsoft.PowerShell.Core\\Registry::HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\x'
    const hkcu = 'Microsoft.PowerShell.Core\\Registry::HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\x'
    expect(hiveOf(hklm)).toBe('HKLM')
    expect(hiveOf(hkcu)).toBe('HKCU')
    expect(hiveOf(undefined)).toBeNull()
    const env = { ProgramW6432: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\r\\AppData\\Local' }
    const machine = { PSPath: hklm, folder: 'C:\\Program Files\\AI Code Conductor' }
    const user = { PSPath: hkcu, folder: 'C:\\Users\\r\\AppData\\Local\\Programs\\AI Code Conductor' }
    expect(scopeProblems(machine, 'per-machine', env)).toEqual([])
    expect(scopeProblems({ ...machine, folder: 'c:\\program files\\AI Code Conductor' }, 'per-machine', env)).toEqual([])
    expect(scopeProblems(user, 'per-user', env)).toEqual([])
    // The 32-bit Program Files, a folder that only starts with the right name, and the wrong hive.
    expect(scopeProblems({ ...machine, folder: 'C:\\Program Files (x86)\\AI Code Conductor' }, 'per-machine', env)).toEqual(['a per-machine install is in C:\\Program Files (x86)\\AI Code Conductor, not under the 64-bit Program Files (C:\\Program Files)'])
    expect(scopeProblems({ ...machine, folder: 'C:\\Program Files2\\AI Code Conductor' }, 'per-machine', env)).toHaveLength(1)
    expect(scopeProblems({ ...machine, PSPath: hkcu }, 'per-machine', env)).toEqual([`a per-machine install is recorded under HKCU (${hkcu}), not HKLM`])
    expect(scopeProblems(machine, 'per-user', env)).toHaveLength(2)
    // A root that is not a full path is never guessed at.
    expect(scopeProblems(machine, 'per-machine', {})).toEqual(['ProgramW6432 is not set to a full path (null), so the 64-bit Program Files is not known'])
    expect(scopeProblems(user, 'per-user', { LOCALAPPDATA: 'AppData\\Local' })).toEqual(['LOCALAPPDATA is not set to a full path ("AppData\\\\Local"), so this user\'s Programs folder is not known'])
    // No record: recordProblems says so.
    expect(scopeProblems(null, 'per-machine', env)).toEqual([])
  })

  it('the update plants its settings file only under a LOCALAPPDATA that is a full path, never relative to the checkout', () => {
    expect(settingsFileOf({ LOCALAPPDATA: 'C:\\Users\\r\\AppData\\Local' })).toBe(win32.join('C:\\Users\\r\\AppData\\Local', 'AI Code Conductor', 'resources', 'CONFIG', 'settings.json'))
    expect(settingsFileOf({})).toBeNull()
    expect(settingsFileOf({ LOCALAPPDATA: '' })).toBeNull()
    expect(settingsFileOf({ LOCALAPPDATA: 'AppData\\Local' })).toBeNull()
    expect(settingsFileOf({ LOCALAPPDATA: '\\AppData\\Local' })).toBeNull()
    // What the reading claims: the file is still there, unchanged; the updated app is started on a fresh data folder and never reads it.
    const src = readFileSync(join(ROOT, 'scripts', 'ci', 'windows-install-check.mjs'), 'utf8')
    expect(src).not.toMatch(/byte for byte/)
    expect(src).toContain('is still there, unchanged by the update')
  })

  it('records each packaged app\'s files (path and size), and finds a file the installer left out or cut short (run 47524548245)', () => {
    // The two app folders electron-builder writes, by the architecture verify-native-unpack.mjs reads from their names.
    for (const [arch, name] of Object.entries(APP_DIRS)) expect(packageOfAppDir(name), name).toEqual({ platform: 'win32', arch })
    const dist = mkdtempSync(join(tmpdir(), 'ccc-install-files-'))
    made.push(dist)
    for (const [name, files] of [['win-unpacked', { 'AI Code Conductor.exe': 'x64-app', 'resources/app.asar': 'asar' }], ['win-arm64-unpacked', { 'AI Code Conductor.exe': 'arm64-app!', 'resources/app.asar': 'asar', 'ffmpeg.dll': 'dll' }]] as const) {
      for (const [rel, text] of Object.entries(files)) {
        const f = join(dist, name, ...rel.split('/'))
        mkdirSync(dirname(f), { recursive: true })
        writeFileSync(f, text)
      }
    }
    expect(fileListOf(join(dist, 'win-arm64-unpacked'))).toEqual([['AI Code Conductor.exe', 10], ['ffmpeg.dll', 3], ['resources/app.asar', 4]])
    const got = appFileLists(dist)
    expect(got).toEqual({ lists: { x64: [['AI Code Conductor.exe', 7], ['resources/app.asar', 4]], arm64: [['AI Code Conductor.exe', 10], ['ffmpeg.dll', 3], ['resources/app.asar', 4]] } })
    // Both apps or nothing.
    rmSync(join(dist, 'win-arm64-unpacked'), { recursive: true, force: true })
    expect(appFileLists(dist)).toEqual({ problems: [`no win-arm64-unpacked under ${dist}: the installer carries the x64 and the arm64 app, and both are listed`] })
    // The JSON the packaging job writes reads back, and nothing else does.
    const lists = { x64: [['a.exe', 1]], arm64: [['a.exe', 2]] }
    expect(parseAppFileLists(JSON.stringify(lists))).toEqual({ lists })
    for (const bad of ['', 'null', '[]', '{"x64":[["a.exe",1]]}', '{"x64":[],"arm64":[["a.exe",1]]}', '{"x64":[["a.exe","1"]],"arm64":[["a.exe",1]]}', '{"x64":[["../a.exe",1]],"arm64":[["a.exe",1]]}', '{"x64":[["C:/a.exe",1]],"arm64":[["a.exe",1]]}']) {
      expect(parseAppFileLists(bad), bad).toHaveProperty('problem')
    }

    const listed: Array<[string, number]> = [['AI Code Conductor.exe', 10], ['ffmpeg.dll', 3], ['resources/app.asar', 4]]
    const installed: Array<[string, number]> = [...listed, [UNINSTALLER, 9]]
    expect(completenessProblems(listed, installed)).toEqual([])
    expect(extraFiles(listed, installed)).toEqual([UNINSTALLER])
    // Windows file names: the case may differ.
    expect(completenessProblems(listed, installed.map(([r, b]) => [r.toUpperCase(), b] as [string, number]))).toEqual([])
    // The silent failure of run 47524548245: arm64 programs and libraries left out, the install still exiting 0.
    expect(completenessProblems(listed, installed.filter(([r]) => !/\.(exe|dll)$/.test(r) || r === UNINSTALLER))).toEqual(['2 of the package\'s 3 files are not in the install (the installer left them out): AI Code Conductor.exe, ffmpeg.dll'])
    expect(completenessProblems(listed, installed.map(([r, b]) => [r, r === 'ffmpeg.dll' ? 1 : b] as [string, number]))).toEqual(['1 of the package\'s 3 files is not the size the package holds: ffmpeg.dll is 1 bytes, the package\'s 3'])
    const many: Array<[string, number]> = Array.from({ length: 8 }, (_, i) => [`f${i}.dll`, 1])
    expect(completenessProblems(many, [])).toEqual(['8 of the package\'s 8 files are not in the install (the installer left them out): f0.dll, f1.dll, f2.dll, f3.dll, f4.dll, and 3 more'])
    expect(completenessProblems([], installed)).toEqual(['the package\'s file list is empty, so the install cannot be checked against it'])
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
    // Each architecture installed for this user, and the arm64 app once more
    // for all users (/allusers; plan step L10.4): its folder must be under the
    // 64-bit Program Files. A runner is an administrator, so that install
    // needs no elevation there.
    const INSTALLS = [
      { os: 'windows-2025', arch: 'x64', scope: 'per-user' },
      { os: 'windows-11-arm', arch: 'arm64', scope: 'per-user' },
      { os: 'windows-11-arm', arch: 'arm64', scope: 'per-machine' },
    ]
    const downloads = (job: Job) => job.steps.filter((s) => s.uses?.startsWith('actions/download-artifact@')).map((s) => s.with)

    const inst = release['install-windows']
    expect(inst.name).toBe('Install on ${{ matrix.os }} (${{ matrix.arch }}, ${{ matrix.scope }})')
    expect(inst.needs).toEqual(['build-windows'])
    expect(inst.if).toBeUndefined()
    expect(inst.strategy).toEqual({ 'fail-fast': false, matrix: { include: INSTALLS } })
    expect(inst['runs-on']).toBe('${{ matrix.os }}')
    expect(inst.permissions).toEqual({ contents: 'read' })
    // The installer, and the list of every file of each app as build-windows packaged it.
    expect(downloads(inst)).toEqual([{ name: 'windows-installer', path: 'installer' }, { name: 'windows-app-files', path: 'app-files' }])
    const run = inst.steps.at(-1)!
    expect(run.env).toEqual({ INSTALLER: 'installer/${{ needs.build-windows.outputs.installer }}', ARCH: '${{ matrix.arch }}', SCOPE: '${{ matrix.scope }}' })
    expect(run.run).toBe('node scripts/ci/windows-install-check.mjs install --installer "$env:INSTALLER" --arch "$env:ARCH" --scope "$env:SCOPE" --files app-files/windows-app-files.json')
    expect(release.release.needs).toContain('install-windows')
    // The job holds no secret.
    expect(JSON.stringify(inst)).not.toMatch(/secrets\./)
    // build-windows lists each app's files after packaging, signing and
    // checking them, and before the Store package (a second electron-builder
    // run, which writes win-unpacked again, unsigned), in an artifact of its
    // own: the release job publishes the windows-installer artifact only.
    const bw = release['build-windows'].steps
    const listAt = bw.findIndex((s) => s.name === "Record each app's files")
    expect(bw[listAt]?.run).toBe('node scripts/ci/windows-install-check.mjs files --dist dist --out app-files/windows-app-files.json')
    expect(listAt).toBeGreaterThan(bw.findIndex((s) => s.name === 'Verify Windows signature'))
    expect(listAt).toBeLessThan(bw.findIndex((s) => s.name === 'Package Microsoft Store MSIX'))
    const listUp = bw.findIndex((s) => s.name === "Upload each app's file list")
    expect(listUp).toBeGreaterThan(listAt)
    expect(bw[listUp].with).toEqual({ name: 'windows-app-files', path: 'app-files/windows-app-files.json', 'if-no-files-found': 'error' })
    expect(JSON.stringify(release.release.steps)).not.toContain('windows-app-files')

    const ciInst = ci['release-windows-install']
    expect(ciInst.name).toBe('Install the test installer on ${{ matrix.os }} (${{ matrix.arch }}, ${{ matrix.scope }})')
    expect(ciInst.strategy).toEqual({ 'fail-fast': false, matrix: { include: INSTALLS } })
    const ciLists = { name: 'windows-app-files-${{ github.sha }}', path: 'app-files' }
    expect(downloads(ciInst)).toEqual([{ name: 'windows-installer-${{ github.sha }}', path: 'installer' }, ciLists])
    expect(ciInst.steps.at(-1)!.env).toEqual({ ARCH: '${{ matrix.arch }}', SCOPE: '${{ matrix.scope }}' })
    expect(ciInst.steps.at(-1)!.run).toContain('node scripts/ci/windows-install-check.mjs install --installer $exe[0].FullName --arch $env:ARCH --scope $env:SCOPE --files app-files/windows-app-files.json')
    const upd = ci['release-windows-update']
    expect(upd.strategy!.matrix.include).toEqual([
      { path: 'x64 to x64', os: 'windows-2025', from: 'beta29', before: 'x64', arch: 'x64' },
      { path: 'x64 to arm64', os: 'windows-11-arm', from: 'beta29', before: 'x64', arch: 'arm64' },
      { path: 'arm64 to arm64', os: 'windows-11-arm', from: 'new', before: 'arm64', arch: 'arm64' },
      // 2.1.3-beta.38 (the upgrade migration): from 2.1.2 and from the latest beta, each started once on a seeded data folder first.
      { path: '2.1.2 x64 to x64, seeded', os: 'windows-2025', from: 'stable212', before: 'x64', arch: 'x64', seed: 'tests/fixtures/upgrade/stable-2.1.2' },
      { path: '2.1.2 x64 to arm64, seeded', os: 'windows-11-arm', from: 'stable212', before: 'x64', arch: 'arm64', seed: 'tests/fixtures/upgrade/stable-2.1.2' },
      { path: 'beta.37 x64 to x64, seeded', os: 'windows-2025', from: 'beta37', before: 'x64', arch: 'x64', seed: 'tests/fixtures/upgrade/beta-latest' },
      // 2.1.3-beta.42 (WAIT42 PR 5): the new Setup started with the arguments the app's updater passes (--ccc-update, no kind), over an older install:
      // per user and for all users, on x64 and on Windows on Arm. The update paths above stay as they are (a plain silent Setup).
      { path: 'beta.29 x64 to x64, started as the app does, per user', os: 'windows-2025', from: 'beta29', before: 'x64', arch: 'x64', scope: 'per-user', updater: 'yes' },
      { path: 'beta.29 x64 to x64, started as the app does, all users', os: 'windows-2025', from: 'beta29', before: 'x64', arch: 'x64', scope: 'per-machine', updater: 'yes' },
      { path: 'beta.29 x64 to arm64, started as the app does, per user', os: 'windows-11-arm', from: 'beta29', before: 'x64', arch: 'arm64', scope: 'per-user', updater: 'yes' },
      { path: 'arm64 to arm64, started as the app does, all users', os: 'windows-11-arm', from: 'new', before: 'arm64', arch: 'arm64', scope: 'per-machine', updater: 'yes' },
      // 2.1.3-beta.45 (the new name): from 2.1.2 and from beta.44, per user and for all users, the old app closed and open.
      { path: 'new name, from 2.1.2, per user, app closed', os: 'windows-2025', from: 'stable212', before: 'x64', arch: 'x64', scope: 'per-user', updater: 'yes', seed: 'tests/fixtures/upgrade/stable-2.1.2' },
      { path: 'new name, from 2.1.2, per user, app open', os: 'windows-2025', from: 'stable212', before: 'x64', arch: 'x64', scope: 'per-user', updater: 'yes', open: 'yes' },
      { path: 'new name, from 2.1.2, all users, app closed, desktop link removed', os: 'windows-2025', from: 'stable212', before: 'x64', arch: 'x64', scope: 'per-machine', updater: 'yes', seed: 'tests/fixtures/upgrade/stable-2.1.2', removed: 'yes' },
      { path: 'new name, from 2.1.2, all users, app open', os: 'windows-2025', from: 'stable212', before: 'x64', arch: 'x64', scope: 'per-machine', updater: 'yes', open: 'yes' },
      { path: 'new name, from beta.44, per user, app closed, then back', os: 'windows-2025', from: 'beta44', before: 'x64', arch: 'x64', scope: 'per-user', updater: 'yes', seed: 'tests/fixtures/upgrade/beta-latest', back: 'yes' },
      { path: 'new name, from beta.44, per user, app open', os: 'windows-2025', from: 'beta44', before: 'x64', arch: 'x64', scope: 'per-user', updater: 'yes', seed: 'tests/fixtures/upgrade/beta-latest', open: 'yes', held: 'yes' },
      { path: 'new name, from beta.44, all users, app closed', os: 'windows-2025', from: 'beta44', before: 'x64', arch: 'x64', scope: 'per-machine', updater: 'yes', seed: 'tests/fixtures/upgrade/beta-latest' },
      { path: 'new name, from beta.44, all users, app open, then back', os: 'windows-2025', from: 'beta44', before: 'x64', arch: 'x64', scope: 'per-machine', updater: 'yes', seed: 'tests/fixtures/upgrade/beta-latest', open: 'yes', back: 'yes' },
    ])
    const updRun = upd.steps.at(-1)!.run!
    expect(updRun).toContain(`/releases/download/v${BETA29.version}/${BETA29.file}`)
    expect(updRun).toContain(`$sum = '${BETA29.sha256}'`)
    expect(downloads(upd)).toEqual([{ name: 'windows-installer-${{ github.sha }}', path: 'installer' }, ciLists])
    expect(updRun).toContain('node scripts/ci/windows-install-check.mjs update --from $from --from-sha256 $sum --to $to --before $env:BEFORE --arch $env:ARCH --files app-files/windows-app-files.json @seed @mode')
    // The scope of the install the old build makes, and whether the new Setup is started with the app's own arguments, come from the matrix and nothing else.
    expect(upd.steps.at(-1)!.env).toMatchObject({ SCOPE: '${{ matrix.scope }}', UPDATER: '${{ matrix.updater }}' })
    expect(updRun).toContain("if ($env:SCOPE) { $mode += @('--scope', $env:SCOPE) }")
    expect(updRun).toContain("if ($env:UPDATER -eq 'yes') { $mode += '--updater' }")
    // The two older installers, downloaded from their releases and refused unless their SHA-256 is the pinned one.
    for (const old of [STABLE212, BETA37, BETA44]) {
      expect(updRun).toContain(`/releases/download/v${old.version}/${old.file}`)
      expect(updRun).toContain(`$sum = '${old.sha256}'`)
    }
    expect(upd.steps.at(-1)!.env).toMatchObject({ SEED: '${{ matrix.seed }}', OPEN: '${{ matrix.open }}', BACK: '${{ matrix.back }}', REMOVED: '${{ matrix.removed }}' })
    for (const flag of ["'--open'", "'--back'", "'--removed-desktop-link'", "'--held'"]) expect(updRun).toContain(`$mode += ${flag}`)
    expect(upd.steps.at(-1)!.env).toMatchObject({ HELD: '${{ matrix.held }}' })
    expect(updRun).toContain("if ($env:HELD -eq 'yes') { $mode += '--held' }")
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
    // Each app's files, listed after packaging and uploaded beside the installer for the install and update jobs.
    const ciListAt = steps.findIndex((s) => s.name === "Record each app's files")
    expect(steps[ciListAt]?.run).toBe('node scripts/ci/windows-install-check.mjs files --dist dist --out app-files/windows-app-files.json')
    expect(ciListAt).toBeGreaterThan(pack)
    const ciListUp = steps.findIndex((s) => s.name === "Upload each app's file list")
    expect(ciListUp).toBeGreaterThan(ciListAt)
    expect(steps[ciListUp].with).toEqual({ name: 'windows-app-files-${{ github.sha }}', path: 'app-files/windows-app-files.json', 'if-no-files-found': 'error', 'retention-days': 14 })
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

  it('2.1.3-beta.38 (the upgrade migration): update takes a seed folder, once, and install takes none', () => {
    const lists = 'app-files/windows-app-files.json'
    const sum = 'a'.repeat(64)
    const update = ['update', '--from', 'old/AI-Code-Conductor-2.1.2.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-2.1.3-beta.38.exe', '--before', 'x64', '--arch', 'x64', '--files', lists]
    expect(parseArgs([...update, '--seed', 'tests/fixtures/upgrade/stable-2.1.2'])).toMatchObject({ command: 'update', seed: 'tests/fixtures/upgrade/stable-2.1.2' })
    expect(parseArgs(update)).not.toHaveProperty('seed')
    expect(parseArgs([...update, '--seed', 'a', '--seed', 'b'])).toHaveProperty('problem')
    expect(parseArgs([...update, '--seed'])).toHaveProperty('problem')
    expect(parseArgs(['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'x64', '--scope', 'per-user', '--files', lists, '--seed', 'x'])).toHaveProperty('problem')
    expect(STABLE212).toEqual({ version: '2.1.2', file: 'AI-Code-Conductor-2.1.2.exe', sha256: 'bde4e97c9282891ddae3d1070bcc0d6950207c6858c9d242ff14b9f68c2e2049' })
    expect(BETA37).toEqual({ version: '2.1.3-beta.37', file: 'AI-Code-Conductor-2.1.3-beta.37.exe', sha256: '4ee37924f32d3faf94099a560baa2a4b694581f96adbc6bdf85269393d51b633' })
  })

  it('a seed folder\'s files go where the app reads them: the config files under resources/CONFIG, the machines file in the data root; nothing else', () => {
    const seed = installFolder({ 'configs.json': Buffer.from('[]'), 'settings.json': Buffer.from('{}'), 'remote-machines.json': Buffer.from('{}'), 'notes.txt': Buffer.from('x') })
    const data = win32.join('C:\\', 'data')
    expect(seedCopies(seed, data)).toEqual([
      { from: join(seed, 'configs.json'), to: win32.join(data, 'resources', 'CONFIG', 'configs.json') },
      { from: join(seed, 'remote-machines.json'), to: win32.join(data, 'remote-machines.json') },
      { from: join(seed, 'settings.json'), to: win32.join(data, 'resources', 'CONFIG', 'settings.json') },
    ])
    for (const name of ['stable-2.1.2', 'beta-latest']) expect(seedCopies(join(ROOT, 'tests/fixtures/upgrade', name), data).length, name).toBeGreaterThanOrEqual(4)
  })

  it('the inventory: the saved configs, tabs and left-running sessions by id, the same after the update or a problem naming what went', () => {
    const data = installFolder({
      'resources/CONFIG/configs.json': Buffer.from(JSON.stringify([{ id: 'c1' }, { id: 'c2' }, { nope: 1 }])),
      'resources/CONFIG/session-state.json': Buffer.from(JSON.stringify({ sessions: [{ id: 't1' }], detachedRemotes: [{ sessionId: 'l1' }] })),
    })
    const before = inventoryOf(data)
    expect(before).toEqual({ configs: ['c1', 'c2'], tabs: ['t1'], leftRunning: ['l1'] })
    expect(inventoryProblems(before, { configs: ['c1', 'c2', 'c3'], tabs: ['t1'], leftRunning: ['l1'] })).toEqual([])
    expect(inventoryProblems(before, { configs: ['c1'], tabs: [], leftRunning: ['l1'] })).toEqual(['the update dropped saved configs: c2', 'the update dropped saved tabs: t1'])
    expect(inventoryOf(installFolder({}))).toEqual({ configs: [], tabs: [], leftRunning: [] })
  })

  it('the counts line: read from the app\'s log, and a problem when it is absent or names a host, a user or an address', () => {
    const line = '[upgrade] old configs: machines 8, configs 25, left-running 1, left elsewhere 1, skipped entries 2, switch never saved; page due'
    expect(countsLineOf(`a\n[2026-12-13 10:00:00.000] [INFO] ${line}\nb`)).toBe(line)
    expect(countsLineOf('nothing here')).toBeNull()
    // The app ends a line with what it is about (#849): that is not the counts line's own words.
    expect(countsLineOf(`[2026-12-23T10:00:00.000Z] [INFO] ${line} | feature=updates.app\r\nb`)).toBe(line)
    expect(countsLineProblems(countsLineOf(`x ${line} | machine="Build box" feature=updates.app`))).toEqual([])
    expect(countsLineProblems(line)).toEqual([])
    expect(countsLineProblems(null)).toEqual(['the updated app wrote no counts line ([upgrade] old configs:) to its log'])
    for (const bad of [line.replace('machines 8', 'machines dev@linux1.example'), line.replace('configs 25', 'configs 10.0.0.1'), `${line} linux1.example`]) {
      expect(countsLineProblems(bad), bad).toEqual([`the counts line names a host, a user or an address: ${bad}`])
    }
  })

  it('a seeded entry says what it does not show: the machines page is not driven there, and the updated app starts on the seeded folder, not a fresh one', () => {
    expect(MACHINES_PAGE_NOT_SHOWN).toBe('machines page: NOT SHOWN. The updated app is started on the seeded folder and its counts line read; the page is not driven here.')
    const file = win32.join('C:\\', 'data', 'settings.json')
    expect(settingsLine(file, true, true, false)).toBe(`settings: ${file} is still there, unchanged by the update (the updated app starts on a fresh data folder below, so whether it reads this file is not shown)`)
    const seeded = settingsLine(file, true, true, true)
    expect(seeded).toBe(`settings: ${file} is still there, unchanged by the update (the updated app starts on the seeded data folder below, not on this file's, so whether it reads this file is not shown)`)
    expect(seeded).not.toContain('fresh')
    for (const s of [false, true]) {
      expect(settingsLine(file, false, true, s)).toBe(`settings: ${file} was CHANGED by the update`)
      expect(settingsLine(file, false, false, s)).toBe(`settings: ${file} is GONE after the update`)
    }
    // update logs the page line for a seeded entry, first in its seeded block.
    const source = readFileSync(join(ROOT, 'scripts/ci/windows-install-check.mjs'), 'utf8')
    expect(source).toMatch(/if \(seeded\) \{\s*log\(MACHINES_PAGE_NOT_SHOWN\)/)
    expect(source).toMatch(/log\(settingsLine\(planted\.file, same, existsSync\(planted\.file\), seeded !== null\)\)/)
  })
})

describe('windows-install-check: an update started as the app starts it (2.1.3-beta.42, WAIT42 PR 5, #823)', () => {
  const lists = 'app-files/windows-app-files.json'
  const sum = 'a'.repeat(64)
  const update = ['update', '--from', 'old/AI-Code-Conductor-2.1.3-beta.29.exe', '--from-sha256', sum, '--to', 'AI-Code-Conductor-2.1.3-beta.42.exe', '--before', 'x64', '--arch', 'x64', '--files', lists]

  it('update takes the scope of the old install and one flag, --updater, each once; install takes no flag', () => {
    expect(parseArgs([...update, '--updater', '--scope', 'per-machine'])).toMatchObject({ command: 'update', updater: true, scope: 'per-machine' })
    expect(parseArgs(update)).not.toHaveProperty('updater')
    expect(parseArgs([...update, '--updater', '--updater'])).toHaveProperty('problem')
    expect(parseArgs([...update, '--scope', 'everyone'])).toHaveProperty('problem')
    expect(parseArgs([...update, '--scope', 'per-user', '--scope', 'per-user'])).toHaveProperty('problem')
    expect(parseArgs(['install', '--installer', 'AI-Code-Conductor-2.1.3.exe', '--arch', 'x64', '--scope', 'per-user', '--files', lists, '--updater'])).toHaveProperty('problem')
  })

  it('the arguments of the update are the app\'s own, word for word: /S and what the updater passes, with no kind and no --updated', () => {
    expect(UPDATER_ARGUMENTS).toEqual(updaterInstallerArguments('win32'))
    expect(installerArguments('per-user', true)).toEqual(['/S', '--ccc-update'])
    // Whichever kind the old install was: the app names none, Setup reads its records.
    expect(installerArguments('per-machine', true)).toEqual(['/S', '--ccc-update'])
    for (const a of [installerArguments('per-user', true), installerArguments('per-machine', true)]) {
      for (const word of ['--updated', '/allusers', '/currentuser']) expect(a).not.toContain(word)
    }
    // The checks that are not the app's way keep their arguments.
    expect(installerArguments('per-user', false)).toEqual(['/S'])
    expect(installerArguments('per-machine', false)).toEqual(['/S', '/allusers'])
  })

  const same = {
    before: { folder: 'C:\\Program Files\\AI Code Conductor' },
    after: { folder: 'c:\\program files\\AI Code Conductor\\' },
    records: 1,
    valuesBefore: { DataDirectory: 'D:\\data', ResourcesDirectory: 'D:\\res' },
    valuesAfter: { DataDirectory: 'D:\\data', ResourcesDirectory: 'D:\\res' },
    foldersAfter: { DataDirectory: true, ResourcesDirectory: true },
  }

  it('passes an update that stayed in its folder, left one uninstall record and left the recorded data and resources folders as they were', () => {
    expect(updaterLegProblems(same)).toEqual([])
  })

  it('names each thing that went wrong: another folder or registry key, a second or no uninstall record, a folder value changed or its folder gone', () => {
    expect(updaterLegProblems({ ...same, before: { ...same.before, PSPath: 'HKCU:\\a' }, after: { ...same.after, PSPath: 'HKCU:\\b' } }).join('\n')).toMatch(/registry key changed/)
    expect(updaterLegProblems({ ...same, after: { folder: 'C:\\Users\\r\\AppData\\Local\\Programs\\AI Code Conductor' } }).join('\n')).toMatch(/not in the folder of the install it replaced/)
    expect(updaterLegProblems({ ...same, after: { folder: null } }).join('\n')).toMatch(/not in the folder of the install it replaced/)
    expect(updaterLegProblems({ ...same, records: 2 }).join('\n')).toMatch(/2 uninstall records/)
    expect(updaterLegProblems({ ...same, records: 0 }).join('\n')).toMatch(/0 uninstall records/)
    expect(updaterLegProblems({ ...same, valuesAfter: { ...same.valuesAfter, DataDirectory: 'C:\\other' } }).join('\n')).toMatch(/DataDirectory registry value was changed/)
    expect(updaterLegProblems({ ...same, valuesAfter: { ...same.valuesAfter, ResourcesDirectory: null } }).join('\n')).toMatch(/ResourcesDirectory registry value was changed/)
    expect(updaterLegProblems({ ...same, foldersAfter: { DataDirectory: false, ResourcesDirectory: true } }).join('\n')).toMatch(/DataDirectory folder .* is gone/)
  })

  const at = (place: string, name: string) => ({ place, name: `${name}.lnk` })
  const old = [at('Desktop', FORMER_NAME), at('Programs', FORMER_NAME)]

  it('wants one link under the new name in each place that had one, and none under the former one', () => {
    expect(linkProblems(old, [at('Desktop', SHOWN_NAME), at('Programs', SHOWN_NAME)], SHOWN_NAME, FORMER_NAME)).toEqual([])
    // A place that had none is not asked for one (a desktop link the person had removed).
    expect(linkProblems([at('Programs', FORMER_NAME)], [at('Desktop', SHOWN_NAME), at('Programs', SHOWN_NAME)], SHOWN_NAME, FORMER_NAME)).toEqual([])
    expect(linkProblems(old, [at('Desktop', FORMER_NAME), at('Desktop', SHOWN_NAME), at('Programs', SHOWN_NAME)], SHOWN_NAME, FORMER_NAME).join('\n')).toMatch(/Desktop holds .* and .*not .* alone[\s\S]*is left in Desktop/)
    expect(linkProblems(old, [at('Programs', SHOWN_NAME)], SHOWN_NAME, FORMER_NAME)).toEqual([`Desktop holds no link to the app, not ${SHOWN_NAME}.lnk alone`])
    expect(linkProblems(old, old, SHOWN_NAME, FORMER_NAME).length).toBeGreaterThan(1)
    // Going back asks the same the other way round; an update that keeps the name asks only for the one link.
    expect(linkProblems([at('Programs', SHOWN_NAME)], [at('Programs', FORMER_NAME)], FORMER_NAME, SHOWN_NAME)).toEqual([])
    expect(linkProblems(old, old, FORMER_NAME, FORMER_NAME)).toEqual([])
  })

  it('wants each stand-in for a sign-in byte for byte', () => {
    const markers = [{ file: 'a', bytes: Buffer.from('1') }, { file: 'b', bytes: Buffer.from('2') }]
    const read = (kept: Record<string, string>) => (file: string) => (file in kept ? Buffer.from(kept[file]) : null)
    expect(markerProblems(markers, read({ a: '1', b: '2' }))).toEqual([])
    expect(markerProblems(markers, read({ a: '1' }))).toEqual(['b is gone or changed'])
    expect(markerProblems(markers, read({ a: '9', b: '2' }))).toEqual(['a is gone or changed'])
  })

  it('tells one icon from another by how far their pictures are apart', () => {
    const app = Buffer.alloc(4096, 100)
    const nearly = Buffer.alloc(4096, 100 + SAME_ICON)
    const other = Buffer.alloc(4096, 100 + SAME_ICON + 1)
    expect(pictureDistance(app, app)).toBe(0)
    expect(pictureDistance(app, Buffer.alloc(16))).toBe(Infinity)
    expect(iconProblems([app, nearly, other])).toEqual([])
    expect(iconProblems([app, other, other])).toEqual(["the uninstaller does not show the app's icon"])
    expect(iconProblems([app, app, nearly])).toEqual(["the installer shows the app's icon, not its own"])
    expect(iconProblems([app, undefined as unknown as Buffer, undefined as unknown as Buffer])).toHaveLength(2)
  })

  it('pins the published beta of the former name that the new-name legs start from and go back to', () => {
    expect(BETA44).toEqual({ version: '2.1.3-beta.44', file: 'AI-Code-Conductor-2.1.3-beta.44.exe', sha256: 'e04ad01d47777974e45ea13c601cc7be68b3251303e4a269498a171ca16654c3' })
  })

  it('takes the new-name legs\' own flags on an update, and nowhere else', () => {
    const hex = 'a'.repeat(64)
    const base = ['update', '--from', BETA44.file, '--from-sha256', hex, '--to', 'AI-Code-Conductor-2.1.3-beta.45.exe', '--before', 'x64', '--arch', 'x64', '--files', 'f.json']
    expect(parseArgs([...base, '--open', '--back', '--removed-desktop-link'])).toMatchObject({ open: true, back: true, 'removed-desktop-link': true })
    expect(parseArgs(['install', '--installer', 'n.exe', '--arch', 'x64', '--scope', 'per-user', '--files', 'f.json', '--open'])).toHaveProperty('problem')
  })

  it('--held holds a terminal across the update, and needs the old app left open', () => {
    const hex = 'a'.repeat(64)
    const base = ['update', '--from', BETA44.file, '--from-sha256', hex, '--to', 'AI-Code-Conductor-2.1.3-beta.45.exe', '--before', 'x64', '--arch', 'x64', '--files', 'f.json']
    expect(parseArgs([...base, '--open', '--held'])).toMatchObject({ open: true, held: true })
    expect(parseArgs([...base, '--held'])).toHaveProperty('problem')
    const source = readFileSync(join(ROOT, 'scripts/ci/windows-install-check.mjs'), 'utf8')
    const body = source.slice(source.indexOf('async function update(args, log)'), source.indexOf('async function main('))
    // Held while the old app runs and before the new build is installed; read back after it, and ended whatever happened.
    expect(body.indexOf('holdTerminal(')).toBeGreaterThan(body.indexOf('if (open)'))
    expect(body.indexOf('holdTerminal(')).toBeLessThan(body.indexOf('updateOnto('))
    expect(body.indexOf('readHeld(')).toBeGreaterThan(body.indexOf('updateOnto('))
    expect(body.indexOf('endHeld(')).toBeGreaterThan(body.indexOf('} finally {'))
  })

  it('every update keeps both folder values and their folders, however Setup was started', () => {
    const values = { DataDirectory: 'D:\\data', ResourcesDirectory: 'D:\\res' }
    const there = { DataDirectory: true, ResourcesDirectory: true }
    expect(keptFolderProblems(values, values, there)).toEqual([])
    expect(keptFolderProblems(values, { ...values, DataDirectory: null }, there).join('\n')).toMatch(/DataDirectory registry value was changed/)
    expect(keptFolderProblems(values, values, { ...there, ResourcesDirectory: false }).join('\n')).toMatch(/ResourcesDirectory folder .* is gone/)
    const source = readFileSync(join(ROOT, 'scripts/ci/windows-install-check.mjs'), 'utf8')
    const body = source.slice(source.indexOf('async function update(args, log)'), source.indexOf('async function main('))
    // Planted before the leg's own branch, so the seeded updates from a published installer hold it too.
    expect(body.indexOf('plantFolderValues(log)')).toBeGreaterThan(-1)
    expect(body.indexOf('plantFolderValues(log)')).toBeLessThan(body.indexOf('if (open)'))
    expect(source.slice(source.indexOf('async function updateOnto('), source.indexOf('async function update(args, log)'))).toContain('updaterLegProblems(')
    expect(source.slice(source.indexOf('export function updaterLegProblems('), source.indexOf('export function linkProblems('))).toContain('keptFolderProblems(')
  })

  it('a fresh install saves no data or resources folder; each value it did save is named', () => {
    expect(freshInstallProblems({ DataDirectory: null, ResourcesDirectory: null })).toEqual([])
    expect(freshInstallProblems({ DataDirectory: 'C:\\d', ResourcesDirectory: null }).join('\n')).toMatch(/^a fresh install saved DataDirectory = "C:\\\\d"/)
    expect(freshInstallProblems({ DataDirectory: null, ResourcesDirectory: '' })).toHaveLength(1)
  })

  it('the two planted folders are not full paths: one leads to the app\'s data, one to nothing', () => {
    expect(SAVED_FOLDER_CASES.map((c) => c.data)).toEqual([true, false])
    for (const c of SAVED_FOLDER_CASES) expect(win32.isAbsolute(c.value), c.value).toBe(false)
  })

  it('passes a saved folder read where the app\'s data is and saved so, and one left as saved with the app on its default folder', () => {
    const leadsTo = 'C:\\t\\aicc-saved-data'
    expect(savedFolderProblems({ value: 'aicc-saved-data', data: true, leadsTo, valueAfter: 'c:\\T\\aicc-saved-data', ranOn: 'leadsTo', made: true })).toEqual([])
    expect(savedFolderProblems({ value: 'aicc-saved-nothing', data: false, leadsTo: 'C:\\t\\x', valueAfter: 'aicc-saved-nothing', ranOn: 'default', made: false })).toEqual([])
  })

  it('names a saved folder not saved as its full path, one written over, a start on the wrong folder and a folder made', () => {
    const held = { value: 'v', data: true, leadsTo: 'C:\\t\\v', valueAfter: 'v', ranOn: null, made: true }
    expect(savedFolderProblems(held).join('\n')).toMatch(/full path C:\\t\\v is saved in its place/)
    expect(savedFolderProblems(held).join('\n')).toMatch(/did not run on C:\\t\\v/)
    const gone = { value: 'v', data: false, leadsTo: 'C:\\t\\v', valueAfter: 'C:\\t\\v', ranOn: 'leadsTo', made: true }
    const said = savedFolderProblems(gone).join('\n')
    expect(said).toMatch(/stays as saved/)
    expect(said).toMatch(/did not run on its default data folder/)
    expect(said).toMatch(/was made/)
  })

  it('the install reads the folder values before the app starts, and starts the app on the two planted folders', () => {
    const source = readFileSync(join(ROOT, 'scripts/ci/windows-install-check.mjs'), 'utf8')
    const body = source.slice(source.indexOf('async function install('), source.indexOf('export const MACHINES_PAGE_NOT_SHOWN'))
    expect(body.indexOf('freshInstallProblems(')).toBeGreaterThan(-1)
    expect(body.indexOf('freshInstallProblems(')).toBeLessThan(body.indexOf('checkAppStarts('))
    expect(body.indexOf('checkSavedFolders(')).toBeGreaterThan(body.indexOf('checkAppStarts('))
    // The start on a planted folder passes no data folder of the job's own.
    const start = source.slice(source.indexOf('async function startsOn('), source.indexOf('async function checkSavedFolders('))
    expect(start).toContain('env: cleanEnv(process.env) })')
    expect(start).not.toContain('CCC_E2E_DATA_DIR')
  })

  it('the update reads the facts BEFORE the app is started and says what it did and did not show: the wizard is not drawn', () => {
    const source = readFileSync(join(ROOT, 'scripts/ci/windows-install-check.mjs'), 'utf8')
    expect(source).toContain('updaterLegProblems(')
    expect(source).toMatch(/wizard: NOT DRAWN/)
  })
})
