// HOST QUARANTINE: starts ci-measure.cjs install, measure and probes for real, and only that script's own machine guard stops them from installing a build. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * The perf measure's CI half (scripts/perf/ci-measure.cjs and scripts/perf/builds.json; 2.1.3-beta.40,
 * OPT40 PR 1): which legs a dispatch plans (one probes leg for every build and one day leg for each, the candidate only with its installer),
 * the published installers pinned by SHA-256 and refused, before anything is run, when the sum is wrong,
 * and the arguments each leg gives the harness (every one of them accepted by run-matrix.cjs).
 *
 * Stand-ins for the network, the hash and the installer. The one part that starts the real script (install,
 * measure and probes, each refused on a desktop before it does anything) is why this suite stays off a desktop.
 */
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { readFileSync } from 'fs'
import { spawnSync } from 'child_process'
import { tmpdir } from 'os'
import { STABLE212 } from '../../../scripts/ci/windows-install-check.mjs'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const req = createRequire(join(PERF, 'report.cjs'))
type Pin = { tag: string; file: string; sha256: string }
type Leg = { id: string; name: string; build: string; builds: string; part: string; rounds: number; runs: number; label: string; quick: boolean; timeoutMinutes: number; source: string }
type Installed = { exe: string; version: string }
type ProbesDeps = {
  getInstaller?: (build: string, o: { temp: string; artifactDir: string; env: Record<string, string | undefined> }) => Promise<string> | string
  installBuild?: (build: string, file: string, env: Record<string, string | undefined>) => Promise<Installed> | Installed
  measureRun?: (o: { part: string; build: string; exe: string; version: string; root: string; out: string; keep: string; quick: boolean; env: Record<string, string | undefined> }) => Promise<void> | void
  uninstallBuild?: (exe: string, env: Record<string, string | undefined>) => Promise<void> | void
  cleanupAfterFailedInstall?: (env: Record<string, string | undefined>) => Promise<void> | void
  removeRoot?: (root: string) => void
  log?: (line: string) => void
}
type UninstallDeps = { run?: (file: string, args: string[]) => number | null; stopUnder?: (dir: string) => void; remove?: (dir: string) => void; list?: (dir: string) => string[]; exists?: (file: string) => boolean }
type Deps = { wait?: (ms: number) => Promise<void> | void; hash?: (file: string) => Promise<string> | string; download?: (url: string, file: string) => Promise<void> | void; run?: (file: string, args: string[]) => unknown; remove?: (file: string) => void; exists?: (file: string) => boolean }
const M = req('./ci-measure.cjs') as {
  loadPins: (file?: string) => Record<string, Pin>
  planLegs: (env: Record<string, string | undefined>, pins?: Record<string, Pin>) => { legs: Leg[]; order: string[]; quick: boolean }
  installerUrl: (pin: Pin, env: Record<string, string | undefined>) => string
  verifyInstaller: (file: string, pin: Pin, deps?: Deps) => Promise<void>
  fetchPinned: (pin: Pin, dir: string, env: Record<string, string | undefined>, deps?: Deps) => Promise<string>
  installPinned: (file: string, pin: Pin, deps?: Deps) => Promise<void>
  findInstalledApp: (env: Record<string, string | undefined>, fsx: { readdirSync: (p: string, o: unknown) => Array<{ name: string; isDirectory: () => boolean }>; existsSync: (p: string) => boolean }) => string
  matrixArgs: (o: { part: string; quick?: boolean; version: string; exe: string; label: string; out: string }) => string[]
  probesSchedule: (order: string[], rounds: number) => Array<{ round: number; build: string }>
  runProbesLeg: (o: { part?: string; order: string[]; rounds: number; quick?: boolean; temp: string; keep: string; artifactDir?: string; env?: Record<string, string | undefined> }, deps?: ProbesDeps) => Promise<{ failures: string[]; stopped: string | null }>
  uninstallBuild: (exe: string, env: Record<string, string | undefined>, deps?: UninstallDeps) => Promise<void> | void
  MAX_LEG_MINUTES: number
  runEnv: (root: string, env: Record<string, string | undefined>) => Record<string, string | undefined>
}
const MR = req('./run-matrix.cjs') as { parseOptions: (argv: string[]) => Record<string, any>; planMatrix: (o: Record<string, any>) => Array<Record<string, any>> }
const PINS = M.loadPins()

describe('the published installers the measure runs against', () => {
  it('pins each build by its release tag, file name and SHA-256, those the jobs start from among them', () => {
    // beta.41 (WAIT42 PR 7): the build the restore reading is judged against; its sum is the one GitHub records for the release's installer.
    // beta.42 (#871): an update the update-keeps-sessions job can start from once a later beta is out. A later pin needs no change here.
    expect(Object.keys(PINS)).toEqual(expect.arrayContaining(['2.1.2', '2.1.3-beta.39', '2.1.3-beta.41', '2.1.3-beta.42']))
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

  // Run 50076018327 (head 34f6dc16b, quick): the probes leg's first download of 2.1.3-beta.39 ended with "fetch failed" (the network, once),
  // that build lost its first round, the leg failed. A download that fails is tried again, with a wait, before the turn is given up.
  describe('a download that fails on the network', () => {
    const env = { GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'owner/repo' }
    const flaky = (failures: number, cause?: unknown) => {
      const s = stand(pin.sha256)
      const waits: number[] = []
      let attempt = 0
      s.deps.download = async (u, f) => {
        attempt++
        s.calls.push(`download ${attempt} ${f}`)
        if (attempt <= failures) throw Object.assign(new TypeError('fetch failed'), cause === undefined ? {} : { cause })
      }
      s.deps.wait = (ms) => { waits.push(ms) }
      return { s, waits }
    }

    it('is tried again, after a wait that grows, and the sum is checked once it came', async () => {
      const { s, waits } = flaky(2)
      const file = await M.fetchPinned(pin, 'C:/dl', env, s.deps)
      expect(file.replace(/\\/g, '/')).toBe('C:/dl/AI-Code-Conductor-2.1.2.exe')
      expect(s.calls.filter((c) => c.startsWith('download ')).length).toBe(3)
      expect(waits).toEqual([5000, 20000])
      expect(s.calls.filter((c) => c.startsWith('hash ')).length).toBe(1)
    })

    it('takes away what a failed attempt left, so no half file is hashed or kept', async () => {
      const { s } = flaky(1)
      await M.fetchPinned(pin, 'C:/dl', env, s.deps)
      const order = s.calls.map((c) => c.replace(/\\/g, '/')).filter((c) => /^(download|remove|hash)/.test(c))
      expect(order).toEqual(['download 1 C:/dl/AI-Code-Conductor-2.1.2.exe', 'remove C:/dl/AI-Code-Conductor-2.1.2.exe', 'download 2 C:/dl/AI-Code-Conductor-2.1.2.exe', 'hash C:/dl/AI-Code-Conductor-2.1.2.exe'])
    })

    it('gives up after three attempts, naming the address, the attempts and what the network said', async () => {
      const { s, waits } = flaky(9, Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))
      const err = await M.fetchPinned(pin, 'C:/dl', env, s.deps).catch((e: Error) => e)
      expect(String((err as Error).message)).toContain('https://github.com/owner/repo/releases/download/v2.1.2/AI-Code-Conductor-2.1.2.exe')
      expect(String((err as Error).message)).toMatch(/3 attempts/)
      expect(String((err as Error).message)).toContain('ECONNRESET')
      expect(s.calls.filter((c) => c.startsWith('download ')).length).toBe(3)
      expect(waits).toEqual([5000, 20000])
      expect(s.calls.some((c) => c.startsWith('hash ') || c.startsWith('run '))).toBe(false)
    })

    it('does not try again for a wrong sum: that is a refusal, not a network error', async () => {
      const bad = stand('f'.repeat(64))
      let downloads = 0
      bad.deps.download = async () => { downloads++ }
      bad.deps.wait = () => { throw new Error('waited') }
      await expect(M.fetchPinned(pin, 'C:/dl', env, bad.deps)).rejects.toThrow(/SHA-256/)
      expect(downloads).toBe(1)
    })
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
  const THREE = { PERF_BUILDS: '2.1.2,2.1.3-beta.39,candidate', WINDOWS_INSTALLER: 'true' }

  // Review decision: the same build has read up to 30 % apart between dispatches, even at the same clock, and the spread beside it is two
  // runs on one runner. So the probes of every build run on ONE runner, in turn, A B C A B C, and the day stays one leg a build.
  it('plans ONE probes leg for all the builds and one day leg for each, by default and in the order given', () => {
    const p = plan({})
    expect(p.order).toEqual(['2.1.2', '2.1.3-beta.39'])
    expect(p.legs.map((l) => l.id)).toEqual(['probes', '2.1.2-day', '2.1.3-beta.39-day'])
    const [probes, ...days] = p.legs
    expect([probes.part, probes.builds, probes.rounds, probes.runs, probes.source, probes.build]).toEqual(['probes', '2.1.2 2.1.3-beta.39', 2, 4, 'published', 'all'])
    expect(days.map((l) => [l.part, l.builds, l.rounds, l.runs, l.source, l.label])).toEqual([['day', '2.1.2', 1, 1, 'published', '2.1.2'], ['day', '2.1.3-beta.39', 1, 1, 'published', '2.1.3-beta.39']])
    expect(p.legs.every((l) => !l.quick)).toBe(true)
    const reversed = plan({ PERF_BUILDS: '2.1.3-beta.39, 2.1.2' })
    expect(reversed.order).toEqual(['2.1.3-beta.39', '2.1.2'])
    expect(reversed.legs[0].builds).toBe('2.1.3-beta.39 2.1.2')
  })

  it('names each leg for the job, and the probes leg after the builds it holds', () => {
    const p = plan(THREE)
    expect(p.legs.map((l) => l.name)).toEqual(['probes: 2.1.2, 2.1.3-beta.39, candidate', '2.1.2, day', '2.1.3-beta.39, day', 'candidate, day'])
  })

  it('schedules the builds A B C A B C: the whole round again, not each build twice in a row', () => {
    expect(M.probesSchedule(['a', 'b', 'c'], 2).map((s) => `${s.round}${s.build}`)).toEqual(['1a', '1b', '1c', '2a', '2b', '2c'])
    expect(M.probesSchedule(['a'], 2).map((s) => `${s.round}${s.build}`)).toEqual(['1a', '2a'])
  })

  // The probes run 28.6 minutes each on the runner (28 min 41 s and 28 min 37 s in run 50041312030), 10.3 in a quick check;
  // an install and an uninstall add about a minute. Three builds, twice: 6 runs, about 3 hours.
  it('gives the probes leg room for every run of every build, and keeps it under 5 hours with three builds', () => {
    expect(M.MAX_LEG_MINUTES).toBe(300)
    const minutes = (env: Record<string, string>) => plan(env).legs.find((l) => l.part === 'probes')!.timeoutMinutes
    expect(minutes(THREE)).toBe(2 * 3 * 40 + 15)
    expect(minutes(THREE)).toBeLessThanOrEqual(300)
    expect(minutes(THREE)).toBeGreaterThanOrEqual(6 * 30 + 15)
    expect(minutes({ PERF_BUILDS: '2.1.2,2.1.3-beta.39' })).toBe(2 * 2 * 40 + 15)
    expect(minutes({ PERF_BUILDS: '2.1.2' })).toBe(2 * 1 * 40 + 15)
    expect(minutes({ ...THREE, PERF_QUICK: 'true' })).toBe(2 * 3 * 15 + 15)
    expect(minutes({ ...THREE, PERF_QUICK: 'true' })).toBeGreaterThanOrEqual(6 * 12 + 15)
  })

  it('gives a day leg room for its two hours, and a quick check a short one', () => {
    const day = plan({}).legs.find((l) => l.part === 'day')!
    expect(day.timeoutMinutes).toBeGreaterThanOrEqual(165 + 30)
    const quick = plan({ PERF_QUICK: 'true' })
    expect(quick.quick).toBe(true)
    expect(quick.legs.every((l) => l.quick && l.timeoutMinutes < 120)).toBe(true)
  })

  it('takes parts by name, one or both, the legs in the order the parts are given', () => {
    expect(plan({ PERF_PARTS: 'probes' }).legs.map((l) => l.id)).toEqual(['probes'])
    expect(plan({ PERF_PARTS: 'day' }).legs.map((l) => l.id)).toEqual(['2.1.2-day', '2.1.3-beta.39-day'])
    expect(plan({ PERF_PARTS: 'day,probes' }).legs.map((l) => l.id)).toEqual(['2.1.2-day', '2.1.3-beta.39-day', 'probes'])
  })

  // 2.1.3-beta.40, DRAW40: what draws the window, asked for by name and never by default.
  it('plans the drawing part as ONE leg for all the builds, one round, only when it is named, and keeps three builds under 5 hours', () => {
    expect(plan(THREE).legs.some((l) => l.part === 'drawing')).toBe(false)
    const [leg, ...rest] = plan({ ...THREE, PERF_PARTS: 'drawing' }).legs
    expect(rest).toEqual([])
    expect([leg.id, leg.name, leg.builds, leg.rounds, leg.runs, leg.source]).toEqual(['drawing', 'drawing: 2.1.2, 2.1.3-beta.39, candidate', '2.1.2 2.1.3-beta.39 candidate', 1, 3, 'installer'])
    expect(leg.timeoutMinutes).toBe(3 * 90 + 15)
    expect(plan({ PERF_BUILDS: '2.1.2', PERF_PARTS: 'drawing', PERF_QUICK: 'true' }).legs[0].timeoutMinutes).toBe(20 + 15)
  })

  it('takes the candidate as the third build, only when the same dispatch builds the installer, in the probes leg and its own day leg', () => {
    const p = plan(THREE)
    expect(p.order).toEqual(['2.1.2', '2.1.3-beta.39', 'candidate'])
    expect(p.legs.map((l) => [l.id, l.source])).toEqual([['probes', 'installer'], ['2.1.2-day', 'published'], ['2.1.3-beta.39-day', 'published'], ['candidate-day', 'installer']])
    // The probes leg of two published builds has no installer to download.
    expect(plan({}).legs[0].source).toBe('published')
    expect(() => plan({ PERF_BUILDS: '2.1.2,candidate' })).toThrow(/candidate needs the windows_installer input/)
    expect(() => plan({ PERF_BUILDS: '2.1.2,candidate', WINDOWS_INSTALLER: 'false' })).toThrow(/candidate needs the windows_installer input/)
  })

  it.each([
    // The known builds are builds.json's, so a new pin changes nothing here.
    [{ PERF_BUILDS: '2.1.1' }, new RegExp(`unknown build 2\\.1\\.1: one of ${[...Object.keys(PINS), 'candidate'].join(', ').replace(/\./g, '\\.')}`)],
    [{ PERF_BUILDS: '' }, /names no build/],
    [{ PERF_BUILDS: '2.1.2,2.1.2' }, /2\.1\.2 twice/],
    [{ PERF_BUILDS: '2.1.2,2.1.3-beta.39,candidate,x', WINDOWS_INSTALLER: 'true' }, /at most 3 builds/],
    [{ PERF_BUILDS: '2.1.2; rm -rf /' }, /unknown build/],
    [{ PERF_BUILDS: '$(whoami)' }, /unknown build/],
    [{ PERF_PARTS: 'weekly' }, /unknown part weekly: one of probes, day, drawing/],
    [{ PERF_PARTS: '' }, /names no part/],
    [{ PERF_PARTS: 'day,day' }, /day twice/],
    [{ PERF_QUICK: 'maybe' }, /PERF_QUICK/],
  ])('refuses %j before any runner starts', (env, message) => {
    expect(() => plan(env as Record<string, string>)).toThrow(message as RegExp)
  })
})

describe('the probes leg: every build in turn on one runner, each from a clean profile and a clean uninstall', () => {
  const ENV = { LOCALAPPDATA: 'C:\\Users\\runner\\AppData\\Local' }
  const exeOf = (build: string) => `C:\\Users\\runner\\AppData\\Local\\Programs\\${build}\\AI Code Conductor.exe`
  /** Fakes that record what happened, in order. */
  function stand(over: ProbesDeps = {}) {
    const calls: string[] = []
    const roots: string[] = []
    const outs: string[] = []
    const keeps: string[] = []
    const deps: ProbesDeps = {
      getInstaller: (build) => { calls.push(`get ${build}`); return `C:\\dl\\${build}.exe` },
      installBuild: (build, file) => { calls.push(`install ${build} ${file}`); return { exe: exeOf(build), version: build } },
      measureRun: (o) => { calls.push(`measure ${o.build}`); roots.push(o.root); outs.push(o.out); keeps.push(o.keep) },
      uninstallBuild: (exe) => { calls.push(`uninstall ${exe.split('\\')[6]}`) },
      cleanupAfterFailedInstall: () => { calls.push('cleanup') },
      removeRoot: (r) => { calls.push(`remove-root ${r.split('\\').pop()}`) },
      log: () => {},
      ...over,
    }
    return { deps, calls, roots, outs, keeps }
  }
  const leg = (o: Partial<Parameters<typeof M.runProbesLeg>[0]> = {}) => ({ order: ['A', 'B', 'C'], rounds: 2, quick: false, temp: 'D:\\a\\_temp', keep: 'perf-results', artifactDir: 'installer', env: ENV, ...o })

  it('installs, measures and uninstalls each build in the order A B C A B C, getting each installer once', async () => {
    const s = stand()
    const r = await M.runProbesLeg(leg(), s.deps)
    expect(r).toEqual({ failures: [], stopped: null })
    const steps = s.calls.filter((c) => !c.startsWith('remove-root'))
    expect(steps).toEqual([
      'get A', 'install A C:\\dl\\A.exe', 'measure A', 'uninstall A',
      'get B', 'install B C:\\dl\\B.exe', 'measure B', 'uninstall B',
      'get C', 'install C C:\\dl\\C.exe', 'measure C', 'uninstall C',
      'install A C:\\dl\\A.exe', 'measure A', 'uninstall A',
      'install B C:\\dl\\B.exe', 'measure B', 'uninstall B',
      'install C C:\\dl\\C.exe', 'measure C', 'uninstall C',
    ])
  })

  it("gives every run a staging root of its own, so each build starts from a clean profile, and the readings go to the build's folder as probes-<round>", async () => {
    const s = stand()
    await M.runProbesLeg(leg(), s.deps)
    expect(new Set(s.roots).size).toBe(6)
    expect(s.roots.every((r) => r.startsWith('D:\\a\\_temp\\perf-stage-probes-'))).toBe(true)
    s.outs.forEach((out, i) => expect(out.startsWith(s.roots[i] + '\\perf-out\\probes-')).toBe(true))
    expect(s.outs.map((o) => o.split('\\').pop())).toEqual(['probes-1', 'probes-1', 'probes-1', 'probes-2', 'probes-2', 'probes-2'])
    expect(s.keeps).toEqual(['perf-results\\A', 'perf-results\\B', 'perf-results\\C', 'perf-results\\A', 'perf-results\\B', 'perf-results\\C'])
    // A root is taken away once its readings are kept, so six profiles do not pile up.
    expect(s.calls.filter((c) => c.startsWith('remove-root')).length).toBe(6)
  })

  it('measures the rest when one build fails to install, tries that build again next round, and says what failed', async () => {
    let n = 0
    const s = stand({ installBuild: (build, file) => { s.calls.push(`install ${build}`); if (build === 'B' && ++n === 1) throw new Error('B /S exited 1'); return { exe: exeOf(build), version: build } } })
    const r = await M.runProbesLeg(leg(), s.deps)
    expect(r.stopped).toBeNull()
    expect(r.failures).toEqual(['B, round 1: B /S exited 1'])
    expect(s.calls.filter((c) => c.startsWith('measure'))).toEqual(['measure A', 'measure C', 'measure A', 'measure B', 'measure C'])
    // What the failed install left behind is taken away before the next build installs.
    expect(s.calls.indexOf('cleanup')).toBeGreaterThan(s.calls.indexOf('install B'))
    expect(s.calls.indexOf('cleanup')).toBeLessThan(s.calls.indexOf('install C'))
  })

  it('uninstalls a build whose measure failed, and goes on with the next', async () => {
    const s = stand({ measureRun: (o) => { s.calls.push(`measure ${o.build}`); if (o.build === 'A' && o.out.endsWith('probes-1')) throw new Error('run-matrix.cjs exited 1') } })
    const r = await M.runProbesLeg(leg(), s.deps)
    expect(r.failures).toEqual(['A, round 1: run-matrix.cjs exited 1'])
    expect(s.calls.filter((c) => !c.startsWith('remove-root')).slice(0, 4)).toEqual(['get A', 'install A C:\\dl\\A.exe', 'measure A', 'uninstall A'])
    expect(s.calls.filter((c) => c.startsWith('measure')).length).toBe(6)
  })

  it('stops when an uninstall fails: the next install would find two builds', async () => {
    const s = stand({ uninstallBuild: () => { throw new Error('the uninstaller exited 5') } })
    const r = await M.runProbesLeg(leg(), s.deps)
    expect(r.stopped).toMatch(/A, round 1/)
    expect(r.failures).toEqual(['A, round 1: uninstall: the uninstaller exited 5'])
    expect(s.calls.filter((c) => c.startsWith('install')).length).toBe(1)
  })

  it('stops when what a failed install left cannot be taken away either', async () => {
    const s = stand({ installBuild: () => { throw new Error('exited 1') }, cleanupAfterFailedInstall: () => { throw new Error('locked') } })
    const r = await M.runProbesLeg(leg(), s.deps)
    expect(r.stopped).toMatch(/A, round 1/)
    expect(r.failures[0]).toMatch(/A, round 1: exited 1/)
    expect(r.failures[1]).toMatch(/A, round 1: clean-up: locked/)
    expect(s.calls.filter((c) => c.startsWith('get')).length).toBe(1)
  })

  it('does not start a second round it cannot finish a build of: one build, two rounds, and the readings of each kept', async () => {
    const s = stand()
    await M.runProbesLeg(leg({ order: ['A'] }), s.deps)
    expect(s.outs.map((o) => o.split('\\').pop())).toEqual(['probes-1', 'probes-2'])
  })

  it('takes the same turns for the drawing part, on roots and in folders of its own name', async () => {
    const parts: string[] = []
    const s = stand()
    await M.runProbesLeg(leg({ part: 'drawing', order: ['A', 'B'], rounds: 1 }), { ...s.deps, measureRun: (o) => { parts.push(String((o as { part?: string }).part)); s.deps.measureRun!(o) } })
    expect(parts).toEqual(['drawing', 'drawing'])
    expect(s.outs.map((o) => o.split('\\').pop())).toEqual(['drawing-1', 'drawing-1'])
    expect(s.roots.map((r) => r.split('\\').pop())).toEqual(['perf-stage-drawing-1-A', 'perf-stage-drawing-1-B'])
    expect(s.calls.filter((c) => c.startsWith('uninstall'))).toHaveLength(2)
  })
})

describe('uninstalling a build cleanly, so the next one finds none', () => {
  const ENV = { LOCALAPPDATA: 'C:\\Users\\runner\\AppData\\Local' }
  const DIR = 'C:\\Users\\runner\\AppData\\Local\\Programs\\AI Code Conductor'
  const EXE = `${DIR}\\AI Code Conductor.exe`
  const UN = `${DIR}\\Uninstall AI Code Conductor.exe`
  function stand(over: UninstallDeps = {}) {
    const calls: string[] = []
    const deps: UninstallDeps = {
      list: () => ['AI Code Conductor.exe', 'Uninstall AI Code Conductor.exe', 'resources'],
      stopUnder: (d) => { calls.push(`stop ${d}`) },
      run: (f, a) => { calls.push(`run ${f} ${a.join(' ')}`); return 0 },
      remove: (d) => { calls.push(`remove ${d}`) },
      exists: () => false,
      ...over,
    }
    return { deps, calls }
  }

  it('ends what runs from the folder, runs its uninstaller silently and waiting, takes the folder away, and checks that nothing is left', async () => {
    const s = stand()
    await M.uninstallBuild(EXE, ENV, s.deps)
    expect(s.calls).toEqual([`stop ${DIR}`, `run ${UN} /S _?=${DIR}`, `remove ${DIR}`])
  })

  it('refuses an app that is not directly in a folder of this user\'s Programs, and a file that is not the app', async () => {
    for (const exe of ['C:\\Program Files\\AI Code Conductor\\AI Code Conductor.exe', 'C:\\Users\\runner\\AppData\\Local\\Programs\\AI Code Conductor.exe', `${DIR}\\sub\\AI Code Conductor.exe`, `${DIR}\\other.exe`, 'AI Code Conductor.exe']) {
      const s = stand()
      await expect(Promise.resolve().then(() => M.uninstallBuild(exe, ENV, s.deps)), exe).rejects.toThrow(/Programs|not the installed app/)
      expect(s.calls, exe).toEqual([])
    }
  })

  it('refuses when the folder holds no uninstaller or two, and takes nothing away', async () => {
    for (const list of [['AI Code Conductor.exe'], ['AI Code Conductor.exe', 'Uninstall A.exe', 'Uninstall B.exe']]) {
      const s = stand({ list: () => list })
      await expect(Promise.resolve().then(() => M.uninstallBuild(EXE, ENV, s.deps))).rejects.toThrow(/uninstaller/)
      expect(s.calls.some((c) => c.startsWith('remove')), list.join()).toBe(false)
    }
  })

  it('throws, and leaves the folder, when the uninstaller does not exit with 0, a null status included', async () => {
    for (const status of [null, 1, 5]) {
      const s = stand({ run: (f, a) => { s.calls.push('run'); return status } })
      await expect(Promise.resolve().then(() => M.uninstallBuild(EXE, ENV, s.deps)), String(status)).rejects.toThrow(/uninstaller exited/)
      expect(s.calls.some((c) => c.startsWith('remove'))).toBe(false)
    }
  })

  it('throws when the app is still there after the folder was taken away', async () => {
    const s = stand({ exists: () => true })
    await expect(Promise.resolve().then(() => M.uninstallBuild(EXE, ENV, s.deps))).rejects.toThrow(/still there/)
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

  it('has the drawing part read 1 and 10 busy tabs with every switch, and a quick check fewer, all accepted by the harness', () => {
    const full = MR.parseOptions(M.matrixArgs({ part: 'drawing', ...common }))
    expect([full.drawing, full.day, full.ns, full.window]).toEqual([true, false, [1, 10], 60])
    const quick = MR.parseOptions(M.matrixArgs({ part: 'drawing', quick: true, ...common }))
    expect([quick.ns, quick.drawSwitches]).toEqual([[1, 10], ['still-meters', 'no-sidebar']])
    expect(quick.settle + quick.window).toBeLessThan(60)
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
  // probes installs, measures and uninstalls every build (and takes the install folder away): it may not start on a desktop.
  it.each(desktops)('probes refuses %s before it fetches, installs or measures anything', (_name, env) => {
    const r = run(['probes', '--order', '2.1.2', '--rounds', '2', '--temp', tmpdir(), '--keep', join(tmpdir(), 'perf-no-keep')], env)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/GitHub-hosted Windows runner/)
    expect(r.stderr).not.toMatch(/SHA-256|ENOENT|unknown build/)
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
