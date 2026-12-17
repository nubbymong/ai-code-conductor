/**
 * The perf measure's CI half (scripts/perf/ci-measure.cjs and scripts/perf/builds.json; 2.1.3-beta.40,
 * OPT40 PR 1): which legs a dispatch plans (one per build and part, the candidate only with its installer),
 * the published installers pinned by SHA-256 and refused, before anything is run, when the sum is wrong,
 * and the arguments each leg gives the harness (every one of them accepted by run-matrix.cjs).
 *
 * Stand-ins for the network, the hash and the installer: nothing is downloaded, installed or started.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { readFileSync } from 'fs'
import { spawnSync } from 'child_process'
import { tmpdir } from 'os'
import { STABLE212 } from '../../../scripts/ci/windows-install-check.mjs'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type Pin = { tag: string; file: string; sha256: string }
type Leg = { id: string; build: string; part: string; runs: number; label: string; quick: boolean; timeoutMinutes: number; source: string }
type Deps = { hash?: (file: string) => Promise<string> | string; download?: (url: string, file: string) => Promise<void> | void; run?: (file: string, args: string[]) => unknown; remove?: (file: string) => void; exists?: (file: string) => boolean }
const M = req('./ci-measure.cjs') as {
  loadPins: (file?: string) => Record<string, Pin>
  planLegs: (env: Record<string, string | undefined>, pins?: Record<string, Pin>) => { legs: Leg[]; order: string[]; quick: boolean }
  installerUrl: (pin: Pin, env: Record<string, string | undefined>) => string
  verifyInstaller: (file: string, pin: Pin, deps?: Deps) => Promise<void>
  fetchPinned: (pin: Pin, dir: string, env: Record<string, string | undefined>, deps?: Deps) => Promise<string>
  installPinned: (file: string, pin: Pin, deps?: Deps) => Promise<void>
  findInstalledApp: (env: Record<string, string | undefined>, fsx: { readdirSync: (p: string, o: unknown) => Array<{ name: string; isDirectory: () => boolean }>; existsSync: (p: string) => boolean }) => string
  matrixArgs: (o: { part: string; quick?: boolean; version: string; exe: string; label: string; out: string }) => string[]
  runEnv: (root: string, env: Record<string, string | undefined>) => Record<string, string | undefined>
}
const MR = req('./run-matrix.cjs') as { parseOptions: (argv: string[]) => Record<string, any>; planMatrix: (o: Record<string, any>) => Array<Record<string, any>> }
const PINS = M.loadPins()

describe('the published installers the measure runs against', () => {
  it('pins 2.1.2 and 2.1.3-beta.39, each by its release tag, file name and SHA-256', () => {
    expect(Object.keys(PINS)).toEqual(['2.1.2', '2.1.3-beta.39'])
    for (const [version, pin] of Object.entries(PINS)) {
      expect(pin.tag).toBe('v' + version)
      expect(pin.file).toBe(`AI-Code-Conductor-${version}.exe`)
      expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/)
      // Nothing reads a size, so none is kept: the sum is the pin.
      expect(Object.keys(pin).sort()).toEqual(['file', 'sha256', 'tag'])
    }
  })

  it("holds 2.1.2's sum as the install check does, so the two cannot drift apart", () => {
    expect(PINS['2.1.2'].sha256).toBe(STABLE212.sha256)
    expect(PINS['2.1.2'].file).toBe(STABLE212.file)
  })

  it("downloads from this repository's own releases, over https, with the tag and file of the pin", () => {
    const env = { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'owner/repo' }
    expect(M.installerUrl(PINS['2.1.2'], env)).toBe('https://github.com/owner/repo/releases/download/v2.1.2/AI-Code-Conductor-2.1.2.exe')
    expect(() => M.installerUrl(PINS['2.1.2'], { ...env, GITHUB_SERVER_URL: 'http://github.com' })).toThrow(/https/)
    expect(() => M.installerUrl(PINS['2.1.2'], { GITHUB_SERVER_URL: 'https://github.com' })).toThrow(/GITHUB_REPOSITORY/)
    expect(() => M.installerUrl(PINS['2.1.2'], { ...env, GITHUB_REPOSITORY: 'owner/../x' })).toThrow(/GITHUB_REPOSITORY/)
  })
})

describe('refusing an installer whose sum is not the pinned one, before anything runs it', () => {
  const pin = PINS['2.1.2']
  const stand = (hash: string) => {
    const calls: string[] = []
    const deps: Deps = {
      hash: async (f) => { calls.push('hash ' + f); return hash },
      download: async (u, f) => { calls.push(`download ${u} ${f}`) },
      run: (f, a) => { calls.push(`run ${f} ${a.join(' ')}`); return 0 },
      remove: (f) => { calls.push('remove ' + f) },
      exists: () => true,
    }
    return { deps, calls }
  }

  it('installs silently when the sum is the pinned one, in either case of letters', async () => {
    const ok = stand(pin.sha256.toUpperCase())
    await M.installPinned('C:/x/old.exe', pin, ok.deps)
    expect(ok.calls).toEqual(['hash C:/x/old.exe', 'run C:/x/old.exe /S'])
  })

  // Review finding: a null exit status (an installer ended by a signal or a time limit) passed here, and was refused on the candidate's path.
  it('refuses an installer that did not exit with 0, a null status included, as the candidate\'s install does', async () => {
    for (const status of [null, undefined, 1, 3010]) {
      const s = stand(pin.sha256)
      s.deps.run = (f, a) => { s.calls.push(`run ${f} ${a.join(' ')}`); return status }
      await expect(M.installPinned('C:/x/old.exe', pin, s.deps), String(status)).rejects.toThrow(/\/S exited/)
    }
  })

  it('throws on a wrong sum and has run nothing', async () => {
    const bad = stand('0'.repeat(64))
    await expect(M.installPinned('C:/x/old.exe', pin, bad.deps)).rejects.toThrow(/SHA-256/)
    expect(bad.calls.some((c) => c.startsWith('run '))).toBe(false)
    await expect(M.verifyInstaller('C:/x/old.exe', pin, bad.deps)).rejects.toThrow(/is not the pinned one/)
    // An empty or malformed answer from the hash is no match either.
    for (const h of ['', 'abc', undefined as unknown as string]) {
      const s = stand(h)
      await expect(M.installPinned('C:/x/old.exe', pin, s.deps)).rejects.toThrow(/SHA-256/)
      expect(s.calls.some((c) => c.startsWith('run '))).toBe(false)
    }
  })

  it('removes a download whose sum is wrong, and names the file and both sums', async () => {
    const bad = stand('f'.repeat(64))
    const env = { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'owner/repo' }
    const err = await M.fetchPinned(pin, 'C:/dl', env, bad.deps).catch((e: Error) => e)
    expect(String((err as Error).message)).toMatch(/AI-Code-Conductor-2\.1\.2\.exe/)
    expect(String((err as Error).message)).toContain(pin.sha256)
    expect(String((err as Error).message)).toContain('f'.repeat(64))
    expect(bad.calls.filter((c) => c.startsWith('remove ')).length).toBe(1)
    expect(bad.calls.some((c) => c.startsWith('run '))).toBe(false)
    const good = stand(pin.sha256)
    const file = await M.fetchPinned(pin, 'C:/dl', env, good.deps)
    expect(file.replace(/\\/g, '/')).toBe('C:/dl/AI-Code-Conductor-2.1.2.exe')
    expect(good.calls.some((c) => c.startsWith('remove '))).toBe(false)
  })
})

describe('the legs a dispatch plans', () => {
  const plan = (env: Record<string, string | undefined>) => M.planLegs(env)

  it('runs the two published builds, each in a probes leg and a day leg, by default and in the order given', () => {
    const p = plan({})
    expect(p.order).toEqual(['2.1.2', '2.1.3-beta.39'])
    expect(p.legs.map((l) => l.id)).toEqual(['2.1.2-probes', '2.1.2-day', '2.1.3-beta.39-probes', '2.1.3-beta.39-day'])
    expect(p.legs.map((l) => [l.runs, l.source])).toEqual([[2, 'published'], [1, 'published'], [2, 'published'], [1, 'published']])
    expect(p.legs.every((l) => l.label === l.build && !l.quick)).toBe(true)
    expect(plan({ PERF_BUILDS: '2.1.3-beta.39, 2.1.2' }).order).toEqual(['2.1.3-beta.39', '2.1.2'])
  })

  it('gives a day leg room for its two hours and a probes leg for its two runs, and a quick check a short one', () => {
    const [probes, day] = plan({}).legs
    expect(probes.timeoutMinutes).toBeGreaterThanOrEqual(2 * 41 + 20)
    expect(day.timeoutMinutes).toBeGreaterThanOrEqual(165 + 30)
    const quick = plan({ PERF_QUICK: 'true' })
    expect(quick.quick).toBe(true)
    expect(quick.legs.every((l) => l.quick && l.timeoutMinutes < 100)).toBe(true)
  })

  it('takes parts by name, one or both', () => {
    expect(plan({ PERF_PARTS: 'probes' }).legs.map((l) => l.part)).toEqual(['probes', 'probes'])
    expect(plan({ PERF_PARTS: 'day,probes' }).legs.map((l) => l.id)).toEqual(['2.1.2-day', '2.1.2-probes', '2.1.3-beta.39-day', '2.1.3-beta.39-probes'])
  })

  it('takes the candidate as the third build, only when the same dispatch builds the installer', () => {
    const p = plan({ PERF_BUILDS: '2.1.2,2.1.3-beta.39,candidate', WINDOWS_INSTALLER: 'true' })
    expect(p.order).toEqual(['2.1.2', '2.1.3-beta.39', 'candidate'])
    expect(p.legs.filter((l) => l.build === 'candidate').map((l) => [l.part, l.source])).toEqual([['probes', 'installer'], ['day', 'installer']])
    expect(() => plan({ PERF_BUILDS: '2.1.2,candidate' })).toThrow(/candidate needs the windows_installer input/)
    expect(() => plan({ PERF_BUILDS: '2.1.2,candidate', WINDOWS_INSTALLER: 'false' })).toThrow(/candidate needs the windows_installer input/)
  })

  it.each([
    [{ PERF_BUILDS: '2.1.1' }, /unknown build 2\.1\.1: one of 2\.1\.2, 2\.1\.3-beta\.39, candidate/],
    [{ PERF_BUILDS: '' }, /names no build/],
    [{ PERF_BUILDS: '2.1.2,2.1.2' }, /2\.1\.2 twice/],
    [{ PERF_BUILDS: '2.1.2,2.1.3-beta.39,candidate,x', WINDOWS_INSTALLER: 'true' }, /at most 3 builds/],
    [{ PERF_BUILDS: '2.1.2; rm -rf /' }, /unknown build/],
    [{ PERF_BUILDS: '$(whoami)' }, /unknown build/],
    [{ PERF_PARTS: 'weekly' }, /unknown part weekly: one of probes, day/],
    [{ PERF_PARTS: '' }, /names no part/],
    [{ PERF_PARTS: 'day,day' }, /day twice/],
    [{ PERF_QUICK: 'maybe' }, /PERF_QUICK/],
  ])('refuses %j before any runner starts', (env, message) => {
    expect(() => plan(env as Record<string, string>)).toThrow(message as RegExp)
  })
})

describe("what each leg gives the harness", () => {
  const common = { version: '2.1.2', exe: 'C:\\Users\\runner\\AppData\\Local\\Programs\\AI Code Conductor\\AI Code Conductor.exe', label: '2.1.2', out: 'D:\\a\\_temp\\perf-stage-1\\perf-out\\probes-1' }
  const at = (a: string[], flag: string) => a[a.indexOf(flag) + 1]

  it('puts the app, its version, its label and the results folder on every command', () => {
    for (const part of ['probes', 'day']) for (const quick of [false, true]) {
      const a = M.matrixArgs({ part, quick, ...common })
      expect([at(a, '--app-version'), at(a, '--app-exe'), at(a, '--label'), at(a, '--out')]).toEqual([common.version, common.exe, common.label, common.out])
      expect(a).toContain('--prepare')
    }
  })

  it('has the probes run 1, 10 and 25 tabs with the fill at 25 and no focus windows, and the day run its day, all accepted by the harness', () => {
    const probes = MR.parseOptions(M.matrixArgs({ part: 'probes', ...common }))
    expect([probes.probes, probes.day, probes.ns, probes.focusAt, probes.fillAt]).toEqual([true, false, [1, 10, 25], [], [25]])
    expect(MR.planMatrix(probes).filter((r) => r.kind === 'grid').flatMap((r) => r.phases.map((p: { tag: string }) => p.tag))).toEqual(expect.arrayContaining(['n10-idle', 'n10-busy', 'n25-busy']))
    const day = MR.parseOptions(M.matrixArgs({ part: 'day', ...common }))
    expect([day.day, day.ns, day.dayMinutes, day.dayReadAt, day.load]).toEqual([true, [10], 120, [5, 30], 'status=2,chunks=30,hooks=2'])
  })

  it('shortens both for a quick check of the harness and still gives the readings the table reads', () => {
    const probes = MR.parseOptions(M.matrixArgs({ part: 'probes', quick: true, ...common }))
    expect(probes.ns).toEqual([1, 10, 25])
    expect(probes.settle + probes.window).toBeLessThan(120)
    const tags = MR.planMatrix(probes).flatMap((r) => r.phases.map((p: { tag: string }) => p.tag))
    expect(tags).toEqual(expect.arrayContaining(['n10-idle', 'n10-busy', 'n25-busy']))
    const day = MR.parseOptions(M.matrixArgs({ part: 'day', quick: true, ...common }))
    expect(day.dayMinutes).toBeLessThanOrEqual(15)
    expect(MR.planMatrix(day)[0].phases.map((p: { mode: string }) => p.mode)).toEqual(['busy', 'busy', 'busy', 'idle'])
  })

  it('refuses a part it does not know', () => {
    expect(() => M.matrixArgs({ part: 'weekly', ...common })).toThrow(/unknown part/)
  })

  it("starts the harness as a test machine on a root of the leg's own, and never carries the runner's token along", () => {
    const env = M.runEnv('D:\\a\\_temp\\perf-stage-1', { PATH: 'p', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', GITHUB_TOKEN: 'x', GH_TOKEN: 'y' })
    expect(env).toMatchObject({ CCC_PERF_TEST_VM: '1', CCC_STAGE_ROOT: 'D:\\a\\_temp\\perf-stage-1', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted', PATH: 'p' })
    expect(env.GITHUB_TOKEN).toBeUndefined()
    expect(env.GH_TOKEN).toBeUndefined()
  })
})

// install runs a build's installer, silently, for this user, and measure starts the harness and then the seed's
// restore: both change the machine they run on, so neither is allowed to start on a desktop (a pin check and a
// refusal of the harness come too late for the install, which is the one step that cannot be undone).
describe('the commands that change a machine run only on a GitHub-hosted Windows runner', () => {
  const CLI = join(PERF, 'ci-measure.cjs')
  const bareEnv = (extra: Record<string, string> = {}) => ({ PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ...extra })
  const run = (args: string[], env: Record<string, string>) => spawnSync(process.execPath, [CLI, ...args], { env, encoding: 'utf8', timeout: 30_000 })
  const desktops: Array<[string, Record<string, string>]> = [
    ['a desktop', bareEnv()],
    ['a desktop with the opt-in', bareEnv({ CCC_PERF_TEST_VM: '1' })],
    ['a desktop that sets GITHUB_ACTIONS and nothing else', bareEnv({ GITHUB_ACTIONS: 'true' })],
  ]
  it.each(desktops)('install refuses %s before it hashes or runs anything', (_name, env) => {
    const r = run(['install', '--build', '2.1.2', '--installer', join(tmpdir(), 'perf-no-such-installer.exe')], env)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/GitHub-hosted Windows runner/)
    expect(r.stderr).not.toMatch(/SHA-256|ENOENT/)
  })
  it.each(desktops)('measure refuses %s before it starts the harness or the seed restore', (_name, env) => {
    const r = run(['measure'], env)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/GitHub-hosted Windows runner/)
  })
})

describe('the pins file', () => {
  it('is plain JSON of one object, with nothing but the builds in it', () => {
    const raw = JSON.parse(readFileSync(join(PERF, 'builds.json'), 'utf8'))
    expect(Object.keys(raw)).toEqual(['builds'])
  })
})

describe('finding the app the installer put in this user\'s Programs folder', () => {
  const LOCAL = 'C:\\Users\\runner\\AppData\\Local'
  const fsx = (folders: string[], withExe: string[]) => ({
    readdirSync: () => folders.map((name) => ({ name, isDirectory: () => true })),
    existsSync: (p: string) => withExe.some((f) => p === `${LOCAL}\\Programs\\${f}\\AI Code Conductor.exe`),
  })

  it('returns the one folder that holds the app, whatever the installer named it', () => {
    expect(M.findInstalledApp({ LOCALAPPDATA: LOCAL }, fsx(['Microsoft VS Code', 'AI Code Conductor'], ['AI Code Conductor']))).toBe(`${LOCAL}\\Programs\\AI Code Conductor\\AI Code Conductor.exe`)
    expect(M.findInstalledApp({ LOCALAPPDATA: LOCAL }, fsx(['ai-code-conductor'], ['ai-code-conductor']))).toBe(`${LOCAL}\\Programs\\ai-code-conductor\\AI Code Conductor.exe`)
  })

  it('refuses none and two, and a LOCALAPPDATA that is not a full path', () => {
    expect(() => M.findInstalledApp({ LOCALAPPDATA: LOCAL }, fsx(['x'], []))).toThrow(/found 0/)
    expect(() => M.findInstalledApp({ LOCALAPPDATA: LOCAL }, fsx(['a', 'b'], ['a', 'b']))).toThrow(/found 2/)
    expect(() => M.findInstalledApp({ LOCALAPPDATA: 'AppData' }, fsx([], []))).toThrow(/LOCALAPPDATA/)
    expect(() => M.findInstalledApp({}, fsx([], []))).toThrow(/LOCALAPPDATA/)
  })
})
