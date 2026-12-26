import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { posix, resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
import { DARWIN_ARM64_HELPER, DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER, DARWIN_X64_HELPER_SOURCE, HOST_FILES, LINUX_ARM64_HELPER_SOURCE, LINUX_HELPER_SOURCE, MANIFEST_SOURCE, WINDOWS_ARM64_HELPER_SOURCE } from '../../../scripts/verify-bundled-helper.mjs'

/**
 * 2.1.3-beta.17 (A1, remote step 1): the Windows installer carries the static
 * Linux helper the app uploads to a Linux machine, and the manifest of its
 * hash. release.yml builds it in a Linux job with the Helper job's three
 * steps word for word, build-windows needs that job, downloads its file to
 * where package.json's extraResources takes it, and writes the manifest
 * before electron-builder signs and packages anything. ci.yml's release/*
 * test installer does the same in two jobs of its own. Read as the workflow
 * carries it out, not matched as text where it can be avoided.
 *
 * From 2.1.3-beta.19 (section 1.3) the installer also
 * carries the arm64 static Linux helper: release.yml's helper-linux-arm64 job
 * and the release/* test installer's arm64 job build it on GitHub's arm64
 * runner with the arm64 Helper job's four steps word for word (ci.yml
 * helper-linux-arm64), and the Windows jobs need both Linux jobs and download
 * both files before the manifest is written.
 *
 * From 2.1.3-beta.29 (plan section 5.6) it also carries
 * the two macOS helpers. Each release twin (release.yml helper-darwin, and the
 * release/* test installer's release-helper-darwin) runs the macOS Helper
 * job's steps after the toolchain step word for word, controls included, but
 * for its test run, and the Windows jobs need all three jobs and download all
 * four files before the manifest is written. The 32-bit ARM Linux row is on
 * HOLD (plan step L5.11), so neither workflow builds its helper.
 *
 * From 2.1.3-beta.30 (plan C5 and L3.4) every package
 * carries every host row, the two Windows rows included (three files each).
 * A Windows on Arm job builds and tests the arm64 Windows helper, with no
 * secret. build-windows lays out the two Windows rows, signs the two Windows
 * host helpers itself (outside the packager, which copies single-file entries
 * untouched), checks them and the console files, writes its manifest, and
 * uploads the host files. build-macos and build-linux need the helper jobs and
 * build-windows, take the same files, and write their own manifest;
 * build-macos signs the two Mac host helpers first, so the manifests may differ
 * in the Mac rows only. A dry run builds all three packages.
 *
 * Not checked here: that the musl build links and that readelf prints what
 * the check looks for (only CI builds Rust; the check proves itself on the
 * glibc debug build every run), that the runner's signtool signs with the
 * cloud key or that notarization keeps the pre-signed Mac helpers (the release
 * dry run shows those: plan F13), nor that a dry run of release.yml starts
 * from a branch (a dispatch shows that).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; with?: Record<string, unknown>; shell?: string; env?: Record<string, string>; 'working-directory'?: string; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
type Job = { name?: string; if?: unknown; needs?: string | string[]; steps: Step[]; permissions?: Record<string, string>; 'runs-on'?: string; env?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { jobs: Record<string, Job> }
const release = yaml.load(read('.github/workflows/release.yml')) as { on: { workflow_dispatch: { inputs: Record<string, { description?: string }> } }; jobs: Record<string, Job & { id?: string }> }
const pkg = JSON.parse(read('package.json')) as { build: { win: { extraResources: Array<{ from: string; to: string; filter?: string[] }>; signtoolOptions: { signingHashAlgorithms: string[]; rfc3161TimeStampServer: string } } } }

type HostFile = { row: { id: string; os: string }; path: string; source: string; helper: boolean }
/** The two Windows rows' files (2.1.3-beta.30): each row's helper, then its two console files. */
const WINDOWS_FILES = (HOST_FILES as HostFile[]).filter((f) => f.row.os === 'Windows')
/** The release.yml helper jobs every package job needs (2.1.3-beta.30). */
const HELPER_JOBS = ['helper-linux', 'helper-linux-arm64', 'helper-darwin', 'helper-windows-arm64']
/** The four helpers every package job downloads from their jobs: the step, the job, its upload step, the folder package.json copies. */
const HOST_DOWNLOADS = [
  ['Download the static Linux helper', 'helper-linux', 'Upload the static Linux helper', LINUX_HELPER_SOURCE],
  ['Download the static arm64 Linux helper', 'helper-linux-arm64', 'Upload the static arm64 Linux helper', LINUX_ARM64_HELPER_SOURCE],
  ['Download the arm64 macOS helper', 'helper-darwin', 'Upload the arm64 macOS helper', DARWIN_ARM64_HELPER_SOURCE],
  ['Download the x86-64 macOS helper', 'helper-darwin', 'Upload the x86-64 macOS helper', DARWIN_X64_HELPER_SOURCE],
] as const
const LAYOUT = 'Lay out the Windows host helpers'
const SIGN_WIN = 'Sign the Windows host helpers'
const SIGN_MAC = 'Sign the macOS host helpers'
const UPLOAD_HOSTS = 'Upload the Windows host helpers'
/** The single-quoted items of a PowerShell `$name = @(...)` line in a step. */
const psList = (run: string, name: string): string[] => {
  const m = new RegExp(`^\\s*\\$${name} = @\\(([^)]*)\\)$`, 'm').exec(run)
  if (!m) throw new Error(`no $${name} = @(...) line`)
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1])
}
const increasing = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1] < x)

/** The Helper job's three steps that make the static Linux helper. */
const THREE = ['Build the static Linux helper', 'Check the Linux helper is static', 'Upload the static Linux helper']
/** The arm64 Helper job's four steps that make the arm64 static Linux helper (2.1.3-beta.19). */
const ARM_FOUR = ['Build the static arm64 Linux helper', 'Check the arm64 Linux helper is static', 'Run the arm64 Linux helper once', 'Upload the static arm64 Linux helper']
const DEBUG_BUILD = 'Build the glibc debug helper the static check compares against'
/** The macOS Helper job's steps after its toolchain step, all but its test run (2.1.3-beta.29). */
const MAC_STEPS = ['Build the arm64 macOS helper', 'Build the x86-64 macOS helper', 'Make the negative controls of the macOS checks', 'Check the macOS helpers', 'Run the macOS helpers once', 'Write the manifest for the macOS helpers', 'Upload the arm64 macOS helper', 'Upload the x86-64 macOS helper']
const MAC_TEST = 'Test the helper on x86-64 macOS, under Rosetta'
/**
 * The two files new in 2.1.3-beta.29, as the Windows jobs take them: the
 * download step's name, the Helper job and upload step it comes from, and
 * the dev folder package.json copies (scripts/verify-bundled-helper.mjs).
 */
const NEW_FILES = [
  ['Download the arm64 macOS helper', 'helper-darwin', 'Upload the arm64 macOS helper', DARWIN_ARM64_HELPER_SOURCE],
  ['Download the x86-64 macOS helper', 'helper-darwin', 'Upload the x86-64 macOS helper', DARWIN_X64_HELPER_SOURCE],
] as const

const step = (job: Job, name: string): Step => {
  const s = job.steps.find((x) => x.name === name)
  if (!s) throw new Error(`no step named "${name}"`)
  return s
}
const indexOf = (job: Job, pred: (s: Step) => boolean, what: string): number => {
  const i = job.steps.findIndex(pred)
  if (i < 0) throw new Error(`no step for ${what}`)
  return i
}
/**
 * A step as it does its work: everything but its condition. A step that may
 * fail without failing the job (`continue-on-error`), or that is cut off
 * early (`timeout-minutes`), does its work differently, so both are part of it.
 */
const work = (s: Step) => ({ name: s.name, uses: s.uses, with: s.with, shell: s.shell, run: s.run, env: s.env, wd: s['working-directory'], continueOnError: s['continue-on-error'], timeoutMinutes: s['timeout-minutes'] })
const needsOf = (job: Job) => ([] as string[]).concat(job.needs ?? [])

/**
 * A release twin of a 2.1.3-beta.29 Helper job: checkout and the pinned
 * toolchain, then `names`, each the Helper job's step word for word but for
 * its condition (the twin has none: it always builds) and, for an upload,
 * the artifact name `upload` gives it. `names` must be every step of the
 * Helper job after its toolchain step, less `left`, so a step added there
 * reaches the twin too.
 */
function expectTwin(twin: Job, helperJob: Job, names: readonly string[], upload: (name: string) => string, left: readonly string[] = []) {
  expect(twin['runs-on']).toBe(helperJob['runs-on'])
  // A twin builds the files that ship, so a failed control must fail it: no job or step may carry on past
  // an error, and its time limit is its Helper job's.
  expect(twin['continue-on-error']).toBeUndefined()
  expect(twin['timeout-minutes']).toBe(helperJob['timeout-minutes'])
  for (const s of twin.steps) expect(s['continue-on-error'], s.name ?? s.uses).toBeUndefined()
  const toolchain = helperJob.steps.findIndex((s) => s.name === 'Install the pinned Rust toolchain')
  expect(helperJob.steps.slice(toolchain + 1).map((s) => s.name).filter((n) => !left.includes(n!))).toEqual(names)
  expect(twin.steps.map((s) => s.name ?? s.uses)).toEqual([helperJob.steps[0].uses, 'Install the pinned Rust toolchain', ...names])
  expect(twin.steps[0].with).toEqual({ 'persist-credentials': false })
  expect(work(step(twin, 'Install the pinned Rust toolchain'))).toEqual(work(step(ci.jobs.helper, 'Install the pinned Rust toolchain')))
  for (const name of names) {
    const mine = step(twin, name)
    const theirs = step(helperJob, name)
    if (/^actions\/upload-artifact@/.test(theirs.uses ?? '')) {
      expect(work(mine), name).toEqual({ ...work(theirs), with: { ...theirs.with, name: upload(String(theirs.with!.name)) } })
    } else {
      expect(work(mine), name).toEqual(work(theirs))
    }
  }
  for (const s of twin.steps) expect(s.if, s.name ?? s.uses).toBeUndefined()
  for (const s of twin.steps) if (s.uses) expect(s.uses, s.uses).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/)
  for (const name of left) expect(twin.steps.some((s) => s.name === name), name).toBe(false)
  expect(twin.permissions).toEqual({ contents: 'read' })
  expect(JSON.stringify(twin)).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN/)
}

describe('release.yml: a Linux job builds the static Linux helper with the Helper job\'s steps', () => {
  const linux = release.jobs['helper-linux']
  const helper = ci.jobs.helper

  it('is a Linux job that needs the gate, has no condition (a dry run runs it too), reads only and holds no secret', () => {
    expect(linux, 'release.yml has no helper-linux job').toBeDefined()
    expect(linux.name).toBe('Static Linux helper')
    expect(linux['runs-on']).toBe('ubuntu-latest')
    expect(needsOf(linux)).toEqual(['gate'])
    expect(linux.if).toBeUndefined()
    expect(linux.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(linux)).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN/)
    // build-windows, which needs it, has no condition either: a dry run builds,
    // signs and checks the Windows package with the Linux helper in it.
    expect(release.jobs['build-windows'].if).toBeUndefined()
  })

  it('its three steps are the Helper job\'s word for word, after the glibc debug build the check compares against', () => {
    for (const name of THREE) expect(work(step(linux, name)), name).toEqual(work(step(helper, name)))
    const at = (name: string) => linux.steps.findIndex((s) => s.name === name)
    const [build, check, upload] = THREE.map(at)
    expect(at(DEBUG_BUILD)).toBeGreaterThan(at('Install the pinned Rust toolchain'))
    expect(build).toBeGreaterThan(at(DEBUG_BUILD))
    expect([check, upload]).toEqual([build + 1, build + 2])
    // The debug build is the program the check must find not static.
    expect(step(linux, DEBUG_BUILD).run).toBe('cargo build --locked --bin aicc-helper')
    expect(step(helper, 'Check the Linux helper is static').run).toContain('is_static target/debug/aicc-helper')
    // The same toolchain step as the Helper job, and every cargo step in helper/ with --locked.
    expect(work(step(linux, 'Install the pinned Rust toolchain'))).toEqual(work(step(helper, 'Install the pinned Rust toolchain')))
    for (const s of linux.steps) {
      if (/^\s*(cargo|rustup|rustc)\b/m.test(s.run ?? '')) expect(s['working-directory'], s.name).toBe('helper')
      for (const line of (s.run ?? '').split('\n')) if (/^\s*cargo (build|test)\b/.test(line)) expect(line, s.name).toContain('--locked')
    }
    expect(step(linux, 'Upload the static Linux helper').with).toMatchObject({ name: 'helper-linux-musl', path: posix.dirname(LINUX_HELPER_SOURCE) })
  })
})

describe('release.yml: an arm64 job builds the arm64 static Linux helper with the arm64 Helper job\'s steps (2.1.3-beta.19)', () => {
  const arm = release.jobs['helper-linux-arm64']
  const armHelper = ci.jobs['helper-linux-arm64']

  it('is a job on GitHub\'s arm64 runner that needs the gate, has no condition (a dry run runs it too), reads only and holds no secret', () => {
    expect(arm, 'release.yml has no helper-linux-arm64 job').toBeDefined()
    expect(arm.name).toBe('Static arm64 Linux helper')
    expect(arm['runs-on']).toBe('ubuntu-24.04-arm')
    expect(needsOf(arm)).toEqual(['gate'])
    expect(arm.if).toBeUndefined()
    expect(arm.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(arm)).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN/)
    expect(arm.env).toEqual(release.jobs['helper-linux'].env)
  })

  it('its four steps are the arm64 Helper job\'s word for word, on the same runner, after the glibc debug build the check compares against', () => {
    expect(arm['runs-on']).toBe(armHelper['runs-on'])
    for (const name of ARM_FOUR) expect(work(step(arm, name)), name).toEqual(work(step(armHelper, name)))
    const at = (name: string) => arm.steps.findIndex((s) => s.name === name)
    const [build, check, once, upload] = ARM_FOUR.map(at)
    expect(at(DEBUG_BUILD)).toBeGreaterThan(at('Install the pinned Rust toolchain'))
    expect(build).toBe(at(DEBUG_BUILD) + 1)
    expect([check, once, upload]).toEqual([build + 1, build + 2, build + 3])
    expect(step(arm, DEBUG_BUILD).run).toBe('cargo build --locked --bin aicc-helper')
    expect(work(step(arm, 'Install the pinned Rust toolchain'))).toEqual(work(step(ci.jobs.helper, 'Install the pinned Rust toolchain')))
    for (const s of arm.steps) {
      if (/^\s*(cargo|rustup|rustc)\b/m.test(s.run ?? '')) expect(s['working-directory'], s.name).toBe('helper')
      for (const line of (s.run ?? '').split('\n')) if (/^\s*cargo (build|test)\b/.test(line)) expect(line, s.name).toContain('--locked')
      expect(s.if, s.name).toBeUndefined()
    }
    expect(step(arm, 'Upload the static arm64 Linux helper').with).toMatchObject({ name: 'helper-linux-musl-arm64', path: posix.dirname(LINUX_ARM64_HELPER_SOURCE) })
    // The two Linux jobs upload under two names, so build-windows takes each.
    expect(step(arm, 'Upload the static arm64 Linux helper').with!.name).not.toBe(step(release.jobs['helper-linux'], 'Upload the static Linux helper').with!.name)
  })
})

describe('release.yml: a macOS job builds the new helpers with the macOS Helper job\'s steps (2.1.3-beta.29)', () => {
  // The 32-bit ARM Linux row is on HOLD (plan step L5.11): no job builds, checks or uploads its helper.
  it('no job builds a 32-bit ARM helper while that row is on HOLD', () => {
    for (const [id, j] of Object.entries(release.jobs)) expect(JSON.stringify(j), id).not.toMatch(/armv7|musleabihf|elf32-arm/)
  })

  it('the macOS job: on the macOS runner, needs the gate, no condition, the macOS Helper job\'s steps word for word (both builds and ad hoc signatures, the three checks and their controls, one run of each), all but its test run', () => {
    const mac = release.jobs['helper-darwin']
    expect(mac, 'release.yml has no helper-darwin job').toBeDefined()
    expect(mac.name).toBe('macOS helpers')
    expect(mac['runs-on']).toBe('macos-latest')
    expect(needsOf(mac)).toEqual(['gate'])
    expect(mac.if).toBeUndefined()
    expect(mac.env).toEqual(release.jobs['helper-linux'].env)
    expectTwin(mac, ci.jobs['helper-darwin'], MAC_STEPS, (n) => n, [MAC_TEST])
    expect(JSON.stringify(mac)).not.toMatch(/cargo test\b/)
    expect([...JSON.stringify(mac).matchAll(/codesign --force --sign (\S+)/g)].map((m) => m[1])).toEqual(['-', '-'])
    expect(step(mac, 'Upload the arm64 macOS helper').with).toMatchObject({ name: 'helper-darwin-arm64', path: posix.dirname(DARWIN_ARM64_HELPER_SOURCE) })
    expect(step(mac, 'Upload the x86-64 macOS helper').with).toMatchObject({ name: 'helper-darwin-x64', path: posix.dirname(DARWIN_X64_HELPER_SOURCE) })
  })

  it('every helper job of release.yml uploads under a name of its own, and build-windows\' host files under another', () => {
    const names = [...HELPER_JOBS, 'build-windows'].flatMap((id) => release.jobs[id].steps.filter((s) => /^actions\/upload-artifact@/.test(s.uses ?? '') && /^helper-/.test(String(s.with!.name))).map((s) => s.with!.name))
    expect(names).toEqual(['helper-linux-musl', 'helper-linux-musl-arm64', 'helper-darwin-arm64', 'helper-darwin-x64', 'helper-windows-arm64', 'helper-windows-hosts'])
  })
})

describe('release.yml: a Windows on Arm job builds and tests the arm64 Windows helper (2.1.3-beta.30)', () => {
  const arm = release.jobs['helper-windows-arm64']

  it('is a job on GitHub\'s Windows on Arm runner that needs the gate, has no condition (a dry run runs it too), reads only and holds no secret', () => {
    expect(arm, 'release.yml has no helper-windows-arm64 job').toBeDefined()
    expect(arm.name).toBe('arm64 Windows helper')
    expect(arm['runs-on']).toBe('windows-11-arm')
    expect(needsOf(arm)).toEqual(['gate'])
    expect(arm.if).toBeUndefined()
    expect(arm.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(arm)).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN/)
    expect(arm.env).toEqual(release.jobs['helper-linux'].env)
    expect(arm['timeout-minutes']).toBe(release.jobs['helper-linux']['timeout-minutes'])
    expect(arm['continue-on-error']).toBeUndefined()
    for (const s of arm.steps) {
      expect(s.if, s.name ?? s.uses).toBeUndefined()
      expect(s['continue-on-error'], s.name ?? s.uses).toBeUndefined()
      if (s.uses) expect(s.uses, s.uses).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/)
    }
    // It sits directly before build-windows, which needs it.
    const ids = Object.keys(release.jobs)
    expect(ids.indexOf('build-windows')).toBe(ids.indexOf('helper-windows-arm64') + 1)
  })

  it('tests, then builds the release helper with --locked in helper/, checks it for the arm64 machine type, and uploads it from the folder build-windows puts it back in', () => {
    expect(arm.steps.map((s) => s.name ?? s.uses)).toEqual([ci.jobs.helper.steps[0].uses, 'Install the pinned Rust toolchain', 'Test the helper on Windows on Arm', 'Build the arm64 Windows helper', 'Check the arm64 Windows helper carries its own C runtime', 'Upload the arm64 Windows helper'])
    expect(arm.steps[0].with).toEqual({ 'persist-credentials': false })
    expect(work(step(arm, 'Install the pinned Rust toolchain'))).toEqual(work(step(ci.jobs.helper, 'Install the pinned Rust toolchain')))
    const test = step(arm, 'Test the helper on Windows on Arm')
    expect({ run: test.run, wd: test['working-directory'], shell: test.shell, minutes: test['timeout-minutes'] }).toEqual({ run: 'cargo test --locked', wd: 'helper', shell: 'bash', minutes: step(ci.jobs.helper, 'Test')['timeout-minutes'] })
    const build = step(arm, 'Build the arm64 Windows helper')
    expect(build['working-directory']).toBe('helper')
    expect((build.run ?? '').split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['cargo build --locked --release', 'mkdir -p target/helper-windows-arm64', 'cp target/release/aicc-helper.exe target/helper-windows-arm64/'])
    expect(`helper/target/helper-windows-arm64/aicc-helper.exe`).toBe(WINDOWS_ARM64_HELPER_SOURCE)
    expect(step(arm, 'Check the arm64 Windows helper carries its own C runtime').run).toBe('node scripts/check-pe-imports.mjs --machine arm64 helper/target/release/aicc-helper.exe')
    expect(step(arm, 'Upload the arm64 Windows helper').with).toEqual({ name: 'helper-windows-arm64', path: posix.dirname(WINDOWS_ARM64_HELPER_SOURCE), 'if-no-files-found': 'error', 'retention-days': 14 })
  })
})

describe('release.yml: build-windows packages every host row and its manifest', () => {
  const win = release.jobs['build-windows']

  it('needs every helper job, beside the gate and the green-run lookup; the macOS and Linux package jobs need them and build-windows too', () => {
    expect(needsOf(win)).toEqual(['gate', 'ci-reuse', ...HELPER_JOBS])
    // The release job is wired as before, and from 2.1.3-beta.30 (plan L10.5)
    // also waits for the installer to install on x64 and on Windows on Arm.
    expect(needsOf(release.jobs.release)).toEqual(['build-windows', 'build-macos', 'build-linux', 'install-windows'])
    expect(needsOf(release.jobs['build-macos'])).toEqual(['gate', ...HELPER_JOBS, 'build-windows'])
    expect(needsOf(release.jobs['build-linux'])).toEqual(['gate', 'ci-reuse', ...HELPER_JOBS, 'build-windows'])
  })

  it('downloads each file to where package.json takes it, lays out the Windows rows, signs the two Windows host helpers, writes the manifest, uploads the host files, then packages and checks: in that order', () => {
    const at = (name: string) => indexOf(win, (s) => s.name === name, name)
    const helperBuild = at('Build the session helper')
    const downloads = [...HOST_DOWNLOADS.map(([name]) => at(name)), at('Download the arm64 Windows helper')]
    const esigner = indexOf(win, (s) => s.id === 'esigner', 'the signing setup')
    const manifest = indexOf(win, (s) => s.run?.trim() === 'node scripts/write-helper-manifest.mjs --package win', 'the manifest')
    const pack = indexOf(win, (s) => /npx electron-builder --win --publish never/.test(s.run ?? ''), 'the packaging')
    const verify = indexOf(win, (s) => s.run?.trim() === 'npm run verify:helper', 'the packaged check')
    for (const d of downloads) expect(d, win.steps[d].name).toBeGreaterThan(helperBuild)
    expect(increasing([...downloads, at(LAYOUT), esigner, at(SIGN_WIN), manifest, at(UPLOAD_HOSTS), pack, verify, at('Verify Windows signature')])).toBe(true)
    // Every step but the signing ones runs on every build; a dev build without signing secrets hashes the unsigned files.
    for (const i of [...downloads, at(LAYOUT), manifest, at(UPLOAD_HOSTS), verify]) expect(win.steps[i].if, win.steps[i].name).toBeUndefined()
    expect(win.steps[at(SIGN_WIN)].if).toBe(win.steps[esigner].if)
    // Each download takes what its job uploads, to the folder the extraResources entry copies and the manifest writer reads.
    for (const [name, jobId, uploadName, source] of HOST_DOWNLOADS) {
      expect(win.steps[at(name)].uses, name).toBe(win.steps[downloads[0]].uses)
      expect(win.steps[at(name)].with, name).toEqual({ name: step(release.jobs[jobId], uploadName).with!.name, path: posix.dirname(source) })
    }
    expect(step(win, 'Download the arm64 Windows helper').uses).toBe(win.steps[downloads[0]].uses)
    expect(step(win, 'Download the arm64 Windows helper').with).toEqual({ name: step(release.jobs['helper-windows-arm64'], 'Upload the arm64 Windows helper').with!.name, path: posix.dirname(WINDOWS_ARM64_HELPER_SOURCE) })
  })

  it('lays out the Windows rows: the x64 host helper is the build the import check read, each console file is node-pty\'s for its row\'s machine, and the arm64 helper is its job\'s', () => {
    const s = step(win, LAYOUT)
    expect(s.shell).toBe('bash')
    const lines = (s.run ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
    expect(lines[0]).toBe('set -euo pipefail')
    const consoleDirs = [...new Set(WINDOWS_FILES.filter((f) => !f.helper).map((f) => posix.dirname(f.source)))]
    expect(lines[1]).toBe(`mkdir -p ${consoleDirs.join(' ')}`)
    const copies: Record<string, string> = {}
    for (const l of lines.slice(2)) {
      const [cp, from, to, ...rest] = l.split(/\s+/)
      expect([cp, rest], l).toEqual(['cp', []])
      copies[to] = from
    }
    const want: Record<string, string> = {}
    for (const f of WINDOWS_FILES) {
      if (f.source === WINDOWS_ARM64_HELPER_SOURCE) continue
      want[f.source] = f.helper ? 'helper/target/release/aicc-helper.exe' : `node_modules/node-pty/prebuilds/win32-${f.row.id.replace(/^windows-/, '')}/${f.path.slice(f.row.id.length + 1)}`
    }
    expect(copies).toEqual(want)
    // The copied program is the one checked for the x64 machine type, directly after it was built.
    const build = indexOf(win, (s) => s.name === 'Build the session helper', 'the helper build')
    expect(win.steps[build + 1].run).toBe('node scripts/check-pe-imports.mjs helper/target/release/aicc-helper.exe')
  })

  it('signs the two Windows host helpers outside the packager, with the leaf loaded above and package.json\'s hash and timestamp server, checks each by the installer\'s rule, and checks the console files are Microsoft\'s', () => {
    const s = step(win, SIGN_WIN)
    const esigner = win.steps.find((x) => x.id === 'esigner')!
    expect(s.if).toBe("env.HAS_SIGNING == 'true'")
    expect(esigner.if).toBe(s.if)
    const ctx = (has: string): GhaContext => ({ env: { HAS_SIGNING: has } })
    expect(evalIf(s.if, ctx('true'))).toBe(true)
    expect(evalIf(s.if, ctx('false'))).toBe(false)
    expect(s.shell).toBe('pwsh')
    expect(s.env).toEqual({ SIGN_THUMBPRINT: '${{ steps.esigner.outputs.thumbprint }}' })
    const run = s.run ?? ''
    expect(run.split('\n')[0]).toBe("$ErrorActionPreference = 'Stop'")
    expect(psList(run, 'helpers')).toEqual(WINDOWS_FILES.filter((f) => f.helper).map((f) => f.source))
    expect(psList(run, 'console')).toEqual(WINDOWS_FILES.filter((f) => !f.helper).map((f) => f.source))
    const { signingHashAlgorithms: [hash], rfc3161TimeStampServer: tsa } = pkg.build.win.signtoolOptions
    expect(pkg.build.win.signtoolOptions.signingHashAlgorithms).toEqual(['sha256'])
    // One signing call, in the loop over the two helpers: nothing else is signed here.
    expect(run.match(/& \$signtool /g)).toEqual(['& $signtool '])
    expect(run).toContain(`& $signtool sign /sha1 $env:SIGN_THUMBPRINT /fd ${hash} /tr ${tsa} /td ${hash} $helper`)
    for (const rule of [
      "if (-not $env:SIGN_THUMBPRINT) { throw",
      'if ($LASTEXITCODE -ne 0) { throw',
      "if ($hs.Status -ne 'Valid') { throw",
      'if ($hs.SignerCertificate.Thumbprint -ne $env:SIGN_THUMBPRINT) { throw',
      'if (-not $hs.TimeStamperCertificate) { throw',
      "if ($cs.Status -ne 'Valid') { throw",
      "if ($cs.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation, O=Microsoft Corporation, *') { throw",
      'if (-not $cs.TimeStamperCertificate) { throw',
    ]) expect(run, rule).toContain(rule)
    expect(JSON.stringify(s)).not.toMatch(/secrets\./)
  })

  it('uploads the Windows host files as the manifest hashes them, from the folders package.json copies, under one parent', () => {
    const up = step(win, UPLOAD_HOSTS)
    expect(up.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    const dirs = [...new Set(WINDOWS_FILES.filter((f) => f.helper).map((f) => posix.dirname(f.source)))]
    expect(up.with).toEqual({ name: 'helper-windows-hosts', path: `${dirs.join('\n')}\n`, 'if-no-files-found': 'error', 'retention-days': 14 })
    for (const f of WINDOWS_FILES) expect(dirs.some((d) => f.source.startsWith(`${d}/`)), f.source).toBe(true)
    // The artifact's root is their common parent, where build-macos and build-linux put it back.
    expect([...new Set(dirs.map((d) => posix.dirname(d)))]).toEqual(['helper/target'])
  })

  it('the signature check after packaging covers the app\'s helper, both Windows host helpers and the four console files, in every packaged app folder', () => {
    const run = step(win, 'Verify Windows signature').run ?? ''
    expect(psList(run, 'ours')).toEqual(['aicc-helper.exe', ...WINDOWS_FILES.filter((f) => f.helper).map((f) => f.path)])
    expect(psList(run, 'theirs')).toEqual(WINDOWS_FILES.filter((f) => !f.helper).map((f) => f.path))
    for (const rule of [
      "if ($unpacked.Count -eq 0) { throw",
      'if (-not (Test-Path -LiteralPath $helper -PathType Leaf)) { throw "$helper is missing" }',
      "if ($hs.Status -ne 'Valid') { throw",
      'if ($hs.SignerCertificate.Thumbprint -ne $env:SIGN_THUMBPRINT) { throw',
      'if (-not $hs.TimeStamperCertificate) { throw',
      'if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "$file is missing" }',
      "if ($cs.Status -ne 'Valid') { throw",
      "if ($cs.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation, O=Microsoft Corporation, *') { throw",
      'if (-not $cs.TimeStamperCertificate) { throw',
    ]) expect(run, rule).toContain(rule)
  })

  it('package.json copies each folder\'s one file to resources/helper/linux-x64 and linux-arm64, and the manifest to resources/helper', () => {
    const entries = pkg.build.win.extraResources
    expect(entries).toContainEqual({ from: posix.dirname(LINUX_HELPER_SOURCE), to: 'helper/linux-x64', filter: [posix.basename(LINUX_HELPER_SOURCE)] })
    expect(entries).toContainEqual({ from: posix.dirname(LINUX_ARM64_HELPER_SOURCE), to: 'helper/linux-arm64', filter: [posix.basename(LINUX_ARM64_HELPER_SOURCE)] })
    expect(entries).toContainEqual({ from: posix.dirname(MANIFEST_SOURCE), to: 'helper', filter: [posix.basename(MANIFEST_SOURCE)] })
    // The Windows helper's entry stays first and stays a folder entry (it is
    // signed). From 2.1.3-beta.30 (plan C13, L10.1) its folder is the
    // package's architecture's, which electron-builder fills in.
    expect(entries[0]).toEqual({ from: 'helper/target/app-win-${arch}', to: 'helper', filter: ['aicc-helper.exe'] })
  })

  it('lays out each Windows app\'s own helper before anything is signed: the x64 app\'s is the build the import check read, the arm64 app\'s the arm64 job\'s, both unsigned (2.1.3-beta.30, plan C13)', () => {
    const at = (name: string) => indexOf(win, (s) => s.name === name, name)
    const arm = step(win, 'Download the arm64 Windows helper for the arm64 app')
    expect(arm.uses).toBe(step(win, 'Download the arm64 Windows helper').uses)
    expect(arm.with).toEqual({ name: step(release.jobs['helper-windows-arm64'], 'Upload the arm64 Windows helper').with!.name, path: 'helper/target/app-win-arm64' })
    const x64 = step(win, "Lay out the x64 app's helper")
    expect(x64.shell).toBe('bash')
    expect((x64.run ?? '').split('\n').map((l) => l.trim()).filter(Boolean)).toEqual([
      'set -euo pipefail',
      'mkdir -p helper/target/app-win-x64',
      'cp helper/target/release/aicc-helper.exe helper/target/app-win-x64/aicc-helper.exe',
    ])
    const esigner = indexOf(win, (s) => s.id === 'esigner', 'the signing setup')
    const pack = indexOf(win, (s) => /npx electron-builder --win --publish never/.test(s.run ?? ''), 'the packaging')
    expect(increasing([at('Build the session helper'), at('Download the arm64 Windows helper for the arm64 app'), at("Lay out the x64 app's helper"), esigner, at(SIGN_WIN), pack])).toBe(true)
    for (const name of ['Download the arm64 Windows helper for the arm64 app', "Lay out the x64 app's helper"]) expect(step(win, name).if, name).toBeUndefined()
    // The signing step signs the host helpers only, never the app's own (electron-builder signs those in the package).
    expect(step(win, SIGN_WIN).run).not.toContain('app-win-')
    // ci.yml's release/* test installer lays them out the same way.
    const ciWin = ci.jobs['release-windows-installer']
    expect(step(ciWin, 'Download the arm64 Windows helper for the arm64 app').with).toEqual({ name: step(ciWin, 'Download the arm64 Windows helper').with!.name, path: 'helper/target/app-win-arm64' })
    expect(step(ciWin, "Lay out the x64 app's helper").run).toBe(x64.run)
    const ciPack = indexOf(ciWin, (s) => s.run?.trim() === 'npx electron-builder --win --publish never --config.npmRebuild=false', 'the test packaging')
    expect(indexOf(ciWin, (s) => s.name === "Lay out the x64 app's helper", 'the x64 app helper layout')).toBeLessThan(ciPack)
    expect(indexOf(ciWin, (s) => s.name === 'Download the arm64 Windows helper for the arm64 app', 'the arm64 app helper download')).toBeLessThan(ciPack)
  })
})

describe('release.yml: the macOS and Linux packages carry every host row too, the Windows rows as build-windows signed them (2.1.3-beta.30)', () => {
  const win = release.jobs['build-windows']

  for (const [id, own] of [['build-macos', 'mac'], ['build-linux', 'linux']] as const) {
    it(`${id}: takes every host file before it writes its own package's manifest, packages after, and checks what it packaged`, () => {
      const job = release.jobs[id]
      const at = (name: string) => indexOf(job, (s) => s.name === name, `${id}: ${name}`)
      const helperBuild = at('Build the session helper')
      const manifest = indexOf(job, (s) => s.run?.trim() === `node scripts/write-helper-manifest.mjs --package ${own}`, `${id}: the manifest`)
      const pack = indexOf(job, (s) => new RegExp(`npx electron-builder --${own}\\b`).test(s.run ?? ''), `${id}: the packaging`)
      const verify = indexOf(job, (s) => s.run?.trim() === 'npm run verify:helper', `${id}: the packaged check`)
      // The same four downloads as build-windows, word for word, and the Windows host files build-windows uploads.
      const downloads = HOST_DOWNLOADS.map(([name]) => at(name))
      for (const [name] of HOST_DOWNLOADS) expect(work(step(job, name)), name).toEqual(work(step(win, name)))
      const hosts = at('Download the Windows host helpers')
      expect(job.steps[hosts].uses).toBe(step(win, HOST_DOWNLOADS[0][0]).uses)
      expect(job.steps[hosts].with).toEqual({ name: step(win, UPLOAD_HOSTS).with!.name, path: 'helper/target' })
      expect(increasing([helperBuild, ...downloads, hosts, manifest, pack, verify])).toBe(true)
      for (const i of [...downloads, hosts, manifest, verify]) expect(job.steps[i].if, job.steps[i].name).toBeUndefined()
      // One manifest, its own package's; the unsigned arm64 Windows helper is never taken, only the signed one.
      expect(job.steps.filter((s) => /write-helper-manifest/.test(s.run ?? ''))).toHaveLength(1)
      // Beside the host files, the Feature Guide's packs (guide-release-job.test.ts), which are none.
      expect(job.steps.filter((s) => /^actions\/download-artifact@/.test(s.uses ?? '')).map((s) => s.with!.name).filter((n) => n !== 'guide-packs-release')).toEqual([...HOST_DOWNLOADS.map(([, jobId, up]) => step(release.jobs[jobId], up).with!.name), 'helper-windows-hosts'])
    })
  }

  it('only the Mac rows may differ between the three manifests: after the downloads, build-linux touches no host file and build-macos signs the two Mac host helpers only', () => {
    const touching = (job: Job) => job.steps.filter((s) => (HOST_FILES as HostFile[]).some((f) => (s.run ?? '').includes(posix.dirname(f.source)))).map((s) => s.name)
    expect(touching(release.jobs['build-linux'])).toEqual([])
    expect(touching(release.jobs['build-macos'])).toEqual([SIGN_MAC])
    const sign = step(release.jobs['build-macos'], SIGN_MAC).run ?? ''
    const named = (HOST_FILES as HostFile[]).filter((f) => sign.includes(posix.dirname(f.source))).map((f) => f.source)
    expect(named).toEqual([DARWIN_ARM64_HELPER_SOURCE, DARWIN_X64_HELPER_SOURCE])
    // build-windows changes host files only before its manifest: the layout and the signing; after it, it only uploads them.
    const win = release.jobs['build-windows']
    const manifest = win.steps.findIndex((s) => s.run?.trim() === 'node scripts/write-helper-manifest.mjs --package win')
    const changing = win.steps.filter((s, i) => i > manifest && (HOST_FILES as HostFile[]).some((f) => (s.run ?? '').includes(posix.dirname(f.source))))
    expect(changing.map((s) => s.name)).toEqual([])
    expect(touching(win)).toEqual([LAYOUT, SIGN_WIN])
  })

  it('build-macos signs the two Mac host helpers with its one Developer ID identity, the hardened runtime and a secure timestamp, after the certificate import and before the manifest, and checks each', () => {
    const mac = release.jobs['build-macos']
    const at = (name: string) => indexOf(mac, (s) => s.name === name, name)
    const manifest = indexOf(mac, (s) => s.run?.trim() === 'node scripts/write-helper-manifest.mjs --package mac', 'the manifest')
    expect(increasing([at('Download the x86-64 macOS helper'), at('Import signing certificate'), at(SIGN_MAC), manifest, at('Package macOS DMG')])).toBe(true)
    const s = step(mac, SIGN_MAC)
    expect(s.if).toBeUndefined()
    expect(s.shell).toBe('bash')
    expect(s.env).toBeUndefined()
    const run = s.run ?? ''
    expect(run.split('\n')[0]).toBe('set -euo pipefail')
    expect(run).toContain(`for helper in ${DARWIN_ARM64_HELPER_SOURCE} ${DARWIN_X64_HELPER_SOURCE}; do`)
    expect(run).toContain('keychain="$RUNNER_TEMP/build.keychain-db"')
    expect(step(mac, 'Import signing certificate').run).toContain('KEYCHAIN_PATH=$RUNNER_TEMP/build.keychain-db')
    expect(run).toContain(`ids=$(security find-identity -v -p codesigning "$keychain" | awk '/"Developer ID Application: /{print $2}' | sort -u)`)
    expect(run).toContain('codesign --force --sign "$ids" --keychain "$keychain" --options runtime --timestamp "$helper"')
    expect(run).not.toMatch(/--entitlements|--deep/)
    expect(run.match(/codesign --force/g)).toHaveLength(1)
    for (const rule of ['!= 1 ]; then', 'codesign --verify --strict --verbose=2 "$helper"', "grep -q '^Authority=Developer ID Application: '", "grep -q '^CodeDirectory .*flags=.*runtime'", "grep -q '^Timestamp='", '[ "$team" = "not set" ]']) expect(run, rule).toContain(rule)
    expect(JSON.stringify(s)).not.toMatch(/secrets\./)
  })

  it('build-macos checks the packaged signatures of the app\'s helper and both Mac host helpers: the app\'s team and the hardened runtime', () => {
    const run = step(release.jobs['build-macos'], "Verify the session helper's signature").run ?? ''
    expect(run).toContain(`for rel in aicc-helper ${DARWIN_ARM64_HELPER} ${DARWIN_X64_HELPER}; do`)
    for (const rule of ['helper="$app/Contents/Resources/helper/$rel"', 'codesign --verify --strict --verbose=2 "$helper"', '[ "$helper_team" != "$app_team" ]', "grep -q '^CodeDirectory .*flags=.*runtime'"]) expect(run, rule).toContain(rule)
  })

  it('a dry run builds, signs and checks all three packages and publishes nothing: no package or helper job has a condition, and the release and the rc roll still skip a dry run', () => {
    for (const id of ['build-windows', 'build-macos', 'build-linux', ...HELPER_JOBS]) expect(release.jobs[id].if, id).toBeUndefined()
    const ctx = (dry: boolean): GhaContext => ({ inputs: { channel: 'beta', dry_run: dry, skip_vt: false }, needs: { 'build-windows': { result: 'success', outputs: { tag: 'v2.1.3-rc.1' } } } })
    for (const id of ['release', 'roll-rc']) {
      expect(evalIf(release.jobs[id].if, ctx(true)), `${id} on a dry run`).toBe(false)
      expect(evalIf(release.jobs[id].if, ctx(false)), `${id} on a release`).toBe(true)
    }
    expect(release.on.workflow_dispatch.inputs.dry_run.description).toBe('Dry run: build + sign + verify the Windows, macOS and Linux packages — no tag, no release')
  })

  it('the operator guide says what a dry run does as the workflow does it: all three packages, the macOS one notarized, and says how the host helpers are signed', () => {
    const guide = read('docs/code-signing.md')
    // The paragraph that follows the dry-run command: it must not call the run Windows-only.
    const para = /dry_run=true\n```\n\n([\s\S]*?)\n\n/.exec(guide)?.[1] ?? ''
    expect(para.length).toBeGreaterThan(0)
    expect(para).not.toMatch(/Windows installer only|no macOS or\s+Linux jobs/)
    for (const word of ['Windows', 'macOS', 'Linux', 'notarized', 'no tag, no release']) expect(para.replace(/\s+/g, ' ').toLowerCase(), word).toContain(word.toLowerCase())
    // A dry run really does build the two other packages: neither job is cut by the dry_run input.
    for (const id of ['build-macos', 'build-linux']) expect(release.jobs[id].if, id).toBeUndefined()
    // The guide names the explicit signing step of the Windows host helpers and the macOS one's identity.
    expect(guide).toContain(`"${SIGN_WIN}"`)
    expect(guide).toMatch(/build-macos signs the two Mac host helpers/)
  })

  it('the comments in release.yml say what the packages carry now: each package\'s helper check names every host row\'s files, and the Store package step records the arm64 files it carries', () => {
    const lines = read('.github/workflows/release.yml').split('\n')
    /** The unbroken comment block above each step of that name, one string per step. */
    const commentAbove = (stepName: string): string[] =>
      lines.flatMap((l, i) => {
        if (l.trim() !== `- name: ${stepName}`) return []
        const block: string[] = []
        for (let j = i - 1; j >= 0 && lines[j].trim().startsWith('#'); j--) block.unshift(lines[j].trim().replace(/^#\s?/, ''))
        return [block.join(' ')]
      })
    const checks = commentAbove('Verify the session helper is packaged')
    expect(checks, 'one per package job').toHaveLength(3)
    for (const c of checks) {
      expect(c).toContain("every host row's files")
      expect(c).toContain('manifest')
      expect(c).not.toContain('nothing else of helper/ (scripts/verify-bundled-helper.mjs): a package without it fails here')
    }
    const store = commentAbove('Package Microsoft Store MSIX')
    expect(store).toHaveLength(1)
    expect(store[0]).toContain('windows-arm64')
    expect(store[0]).toContain('App Certification Kit')
  })

  it('the Windows console files fail closed: the signing step has no second signing call for them, and a console file that is not Microsoft\'s valid, timestamped signature stops it, as the packaged check does', () => {
    const run = step(release.jobs['build-windows'], SIGN_WIN).run ?? ''
    // The one signtool call is the helpers' (the other test pins its text); the console loop only reads.
    const consoleLoop = run.slice(run.indexOf('foreach ($file in $console)'))
    expect(consoleLoop).not.toContain('$signtool')
    for (const rule of ["if ($cs.Status -ne 'Valid') { throw", "-notlike 'CN=Microsoft Corporation, O=Microsoft Corporation, *') { throw", 'if (-not $cs.TimeStamperCertificate) { throw']) expect(consoleLoop, rule).toContain(rule)
    const text = read('.github/workflows/release.yml')
    expect(text).toContain('this step fails closed instead')
  })
})

describe('ci.yml: the release/* test installer packages them the same way, in jobs of its own', () => {
  const linux = ci.jobs['release-helper-linux']
  const win = ci.jobs['release-windows-installer']
  const helper = ci.jobs.helper

  it('the Linux job runs the Helper job\'s steps, uploading under a name the Helper job does not use', () => {
    for (const name of THREE.slice(0, 2)) expect(work(step(linux, name)), name).toEqual(work(step(helper, name)))
    const upload = step(linux, 'Upload the static Linux helper')
    expect(work(upload)).toEqual({ ...work(step(helper, 'Upload the static Linux helper')), with: { ...step(helper, 'Upload the static Linux helper').with, name: 'helper-linux-musl-installer' } })
    // A run of a release/* PR can upload both, and two uploads of one name would collide.
    expect(upload.with!.name).not.toBe(step(helper, 'Upload the static Linux helper').with!.name)
    expect(step(linux, DEBUG_BUILD).run).toBe('cargo build --locked --bin aicc-helper')
    expect(linux.permissions).toEqual({ contents: 'read' })
  })

  it('the Windows job needs every helper job, downloads their uploads to the folders package.json takes, and writes the manifest before packaging', () => {
    const arm = ci.jobs['release-helper-linux-arm64']
    expect(needsOf(win)).toEqual(['release-helper-linux', 'release-helper-linux-arm64', 'release-helper-darwin', 'release-helper-windows-arm64'])
    expect(win.if).toBe(linux.if)
    expect(arm.if).toBe(linux.if)
    expect(ci.jobs['release-helper-darwin'].if).toBe(linux.if)
    expect(ci.jobs['release-helper-windows-arm64'].if).toBe(linux.if)
    const download = indexOf(win, (s) => /^actions\/download-artifact@/.test(s.uses ?? ''), 'the download')
    expect(win.steps[download].with).toEqual({ name: step(linux, 'Upload the static Linux helper').with!.name, path: posix.dirname(LINUX_HELPER_SOURCE) })
    const armDownload = indexOf(win, (s) => s.name === 'Download the static arm64 Linux helper', 'the arm64 download')
    expect(win.steps[armDownload].with).toEqual({ name: step(arm, 'Upload the static arm64 Linux helper').with!.name, path: posix.dirname(LINUX_ARM64_HELPER_SOURCE) })
    const manifest = indexOf(win, (s) => s.run?.trim() === 'node scripts/write-helper-manifest.mjs --package win', 'the manifest')
    const pack = indexOf(win, (s) => s.run?.trim() === 'npx electron-builder --win --publish never --config.npmRebuild=false', 'the packaging')
    expect(download).toBeLessThan(manifest)
    expect(armDownload).toBeLessThan(manifest)
    expect(manifest).toBeLessThan(pack)
    expect(win.permissions).toEqual({ contents: 'read' })
    // The two files new in 2.1.3-beta.29, each from its release/* twin, before the manifest.
    for (const [name, jobId, uploadName, source] of NEW_FILES) {
      const at = indexOf(win, (s) => s.name === name, name)
      expect(win.steps[at].uses, name).toBe(win.steps[download].uses)
      expect(at, name).toBeGreaterThan(armDownload)
      expect(at, name).toBeLessThan(manifest)
      expect(win.steps[at].with, name).toEqual({ name: step(ci.jobs[`release-${jobId}`], uploadName).with!.name, path: posix.dirname(source) })
    }
    // 2.1.3-beta.30: the arm64 Windows helper from its release/* twin, and the Windows rows laid out word for word as
    // release.yml's build-windows lays them out, both before the manifest. Nothing is signed in this job.
    const winArm = indexOf(win, (s) => s.name === 'Download the arm64 Windows helper', 'the arm64 Windows download')
    expect(win.steps[winArm].with).toEqual({ name: step(ci.jobs['release-helper-windows-arm64'], 'Upload the arm64 Windows helper').with!.name, path: posix.dirname(WINDOWS_ARM64_HELPER_SOURCE) })
    const layout = indexOf(win, (s) => s.name === LAYOUT, 'the layout')
    expect(work(win.steps[layout])).toEqual(work(step(release.jobs['build-windows'], LAYOUT)))
    expect(increasing([indexOf(win, (s) => s.name === 'Download the x86-64 macOS helper', 'the last macOS download'), winArm, layout, manifest, pack])).toBe(true)
    expect(JSON.stringify(win)).not.toMatch(/signtool|codesign|secrets\./)
  })

  it('the arm64 Windows job runs release.yml\'s helper-windows-arm64 steps word for word on the same runner, all but its test run, uploading under a name the Helper job does not use (2.1.3-beta.30)', () => {
    const twin = ci.jobs['release-helper-windows-arm64']
    expect(twin.name).toBe('arm64 Windows helper (release/* test installer)')
    expect(twin.env).toEqual(linux.env)
    expectTwin(twin, release.jobs['helper-windows-arm64'], ['Build the arm64 Windows helper', 'Check the arm64 Windows helper carries its own C runtime', 'Upload the arm64 Windows helper'], (n) => `${n}-installer`, ['Test the helper on Windows on Arm'])
    expect(step(twin, 'Upload the arm64 Windows helper').with!.name).toBe('helper-windows-arm64-installer')
  })

  it('the macOS job runs the macOS Helper job\'s steps word for word on the same runner, all but its test run, uploading under names that job does not use', () => {
    const mac = ci.jobs['release-helper-darwin']
    expect(mac.name).toBe('macOS helpers (release/* test installer)')
    expect(mac.env).toEqual(linux.env)
    expectTwin(mac, ci.jobs['helper-darwin'], MAC_STEPS, (n) => `${n}-installer`, [MAC_TEST])
    expect(JSON.stringify(mac)).not.toMatch(/cargo test\b/)
    // The job sits directly after the arm64 one, before the Windows job.
    const ids = Object.keys(ci.jobs)
    expect(ids.slice(ids.indexOf('release-helper-linux-arm64'), ids.indexOf('release-windows-installer') + 1)).toEqual(['release-helper-linux-arm64', 'release-helper-darwin', 'release-helper-windows-arm64', 'release-windows-installer'])
    // Every release/* upload has a name of its own, apart from the Helper jobs' (the Helper job's Windows legs name
    // theirs from the matrix: each leg's name is read from its include entry).
    const upNames = (id: string) => ci.jobs[id].steps.filter((s) => /^actions\/upload-artifact@/.test(s.uses ?? '')).map((s) => String(s.with!.name))
    const twins = ['release-helper-linux', 'release-helper-linux-arm64', 'release-helper-darwin', 'release-helper-windows-arm64'].flatMap(upNames)
    expect(twins).toEqual(['helper-linux-musl-installer', 'helper-linux-musl-arm64-installer', 'helper-darwin-arm64-installer', 'helper-darwin-x64-installer', 'helper-windows-arm64-installer'])
    const legs = ((ci.jobs.helper as Job & { strategy?: { matrix: { include?: Array<{ artifact?: string }> } } }).strategy?.matrix.include ?? []).map((e) => String(e.artifact))
    expect(legs).toEqual(['helper-windows', 'helper-windows-arm64'])
    const helpers = [...['helper', 'helper-linux-arm64', 'helper-darwin'].flatMap(upNames), ...legs]
    for (const n of twins) expect(helpers, n).not.toContain(n)
  })

  it('the arm64 job runs the arm64 Helper job\'s steps on the same runner, uploading under a name that job does not use', () => {
    const arm = ci.jobs['release-helper-linux-arm64']
    const armHelper = ci.jobs['helper-linux-arm64']
    expect(arm['runs-on']).toBe('ubuntu-24.04-arm')
    expect(arm['runs-on']).toBe(armHelper['runs-on'])
    for (const name of ARM_FOUR.slice(0, 3)) expect(work(step(arm, name)), name).toEqual(work(step(armHelper, name)))
    const upload = step(arm, 'Upload the static arm64 Linux helper')
    expect(work(upload)).toEqual({ ...work(step(armHelper, 'Upload the static arm64 Linux helper')), with: { ...step(armHelper, 'Upload the static arm64 Linux helper').with, name: 'helper-linux-musl-arm64-installer' } })
    expect(upload.with!.name).not.toBe(step(armHelper, 'Upload the static arm64 Linux helper').with!.name)
    expect(upload.with!.name).not.toBe(step(linux, 'Upload the static Linux helper').with!.name)
    expect(step(arm, DEBUG_BUILD).run).toBe('cargo build --locked --bin aicc-helper')
    expect(work(step(arm, 'Install the pinned Rust toolchain'))).toEqual(work(step(helper, 'Install the pinned Rust toolchain')))
    const at = (name: string) => arm.steps.findIndex((s) => s.name === name)
    expect(ARM_FOUR.map(at)).toEqual([at(DEBUG_BUILD) + 1, at(DEBUG_BUILD) + 2, at(DEBUG_BUILD) + 3, at(DEBUG_BUILD) + 4])
    for (const s of arm.steps) expect(s.if, s.name).toBeUndefined()
    expect(arm.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(arm)).not.toMatch(/secrets\.|github\.token|GITHUB_TOKEN/)
  })
})
