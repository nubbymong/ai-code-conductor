/**
 * [host] Where the performance harness may run and what it may touch
 * (scripts/perf/lib/guard.cjs, and the README staging helpers it relies on):
 * only the Windows test VM or a GitHub-hosted Windows runner, with the opt-in
 * set, never a desktop that sets it (or sets GITHUB_ACTIONS beside it); only
 * the app launch.js started, holding both debug ports; a results
 * folder inside the staging root; a port check that failed read as busy,
 * never as free; and launch.js's stop treating "part of the tree had already
 * ended" as the success it is, while an app still running stays a failure.
 *
 * Every command is a stand-in: nothing is started, read or written.
 */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
import { join, resolve } from 'path'
import { readFileSync } from 'fs'

const PERF = resolve(__dirname, '..', '..', '..', 'scripts', 'perf')
const STAGE_DIR = resolve(PERF, '..', 'readme-shots', 'stage')
type FakeExec = (cmd: string, args: string[]) => string
const G = createRequire(join(PERF, 'lib', 'guard.cjs'))('./guard.cjs') as {
  testVmRefusal: (o: { platform: string; env: Record<string, string | undefined>; model?: string; manufacturer?: string }) => string | null
  hostedRunner: (env: Record<string, string | undefined> | undefined) => boolean
  hostedRunnerRefusal: (o: { platform: string; env: Record<string, string | undefined> | undefined }) => string | null
  machineKind: (o: { env: Record<string, string | undefined>; model?: string; manufacturer?: string; processor?: string | null }) => { kind: string; model: string | null; manufacturer: string | null; processor?: string }
  machineModel: (exec: (cmd: string, args: string[]) => string) => { model?: string; manufacturer?: string }
  processorName: (exec: (cmd: string, args: string[]) => string) => string | null
  checkStagedApp: (S: unknown, rec: Record<string, unknown>, ports: number[], deps?: { platform: string; exec: FakeExec }) => unknown
  resultsDir: (S: unknown, stage: { ROOT: string }, given: string | null, stamp: string) => string
}
const stageReq = createRequire(join(STAGE_DIR, 'stage-root.js'))
const S = stageReq('./stage-root.js') as { portOwnerPid: (port: number, platform: string, exec: FakeExec) => number | null | undefined }
const L = stageReq('./launch.js') as { endTreeWin: (rec: { pid: number }, deps: Record<string, unknown>) => number }

describe('only on the Windows test VM, and only when asked to there', () => {
  const VM = { model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' }
  it('runs on a Hyper-V guest with CCC_PERF_TEST_VM=1', () => {
    expect(G.testVmRefusal({ platform: 'win32', env: { CCC_PERF_TEST_VM: '1' }, ...VM })).toBeNull()
  })
  it.each([
    ['another platform', { platform: 'linux', env: { CCC_PERF_TEST_VM: '1' }, ...VM }, /only on the Windows test VM/],
    ['no opt-in', { platform: 'win32', env: {}, ...VM }, /CCC_PERF_TEST_VM=1 is not set/],
    ['an opt-in that is not 1', { platform: 'win32', env: { CCC_PERF_TEST_VM: 'yes' }, ...VM }, /CCC_PERF_TEST_VM=1 is not set/],
    ['a desktop that set the opt-in', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }, /not a Hyper-V virtual machine/],
    ['another hypervisor', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1' }, model: 'Virtual Machine', manufacturer: 'innotek GmbH' }, /not a Hyper-V virtual machine/],
    ['a model that could not be read', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1' } }, /not a Hyper-V virtual machine/],
  ])('refuses %s', (_name, o, message) => {
    expect(G.testVmRefusal(o as Parameters<typeof G.testVmRefusal>[0])).toMatch(message as RegExp)
  })
  it("reads the machine's model, and nothing when it cannot", () => {
    expect(G.machineModel(() => 'Virtual Machine|Microsoft Corporation\r\n')).toEqual({ model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })
    expect(G.machineModel(() => { throw new Error('no powershell') })).toEqual({})
  })
})

describe('a GitHub-hosted Windows runner may run it, beside the test VM', () => {
  const RUNNER = { CCC_PERF_TEST_VM: '1', GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' }
  it('runs on a GitHub-hosted Windows runner with the opt-in, whatever its model says', () => {
    expect(G.testVmRefusal({ platform: 'win32', env: RUNNER })).toBeNull()
    expect(G.testVmRefusal({ platform: 'win32', env: RUNNER, model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })).toBeNull()
    expect(G.hostedRunner(RUNNER)).toBe(true)
  })
  it.each([
    ['a runner without the opt-in', { platform: 'win32', env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' } }, /CCC_PERF_TEST_VM=1 is not set/],
    ['a runner whose opt-in is not 1', { platform: 'win32', env: { ...RUNNER, CCC_PERF_TEST_VM: 'true' } }, /CCC_PERF_TEST_VM=1 is not set/],
    ['a self-hosted runner', { platform: 'win32', env: { ...RUNNER, RUNNER_ENVIRONMENT: 'self-hosted' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }, /not a Hyper-V virtual machine/],
    ['a desktop that sets GITHUB_ACTIONS and the opt-in, but not RUNNER_ENVIRONMENT', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1', GITHUB_ACTIONS: 'true' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }, /not a Hyper-V virtual machine/],
    ['a desktop that sets RUNNER_ENVIRONMENT but is not in Actions', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1', RUNNER_ENVIRONMENT: 'github-hosted' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }, /not a Hyper-V virtual machine/],
    ['GITHUB_ACTIONS set to something other than true', { platform: 'win32', env: { ...RUNNER, GITHUB_ACTIONS: 'false' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }, /not a Hyper-V virtual machine/],
    ['a Linux runner', { platform: 'linux', env: RUNNER }, /only on the Windows test VM/],
    ['a macOS runner', { platform: 'darwin', env: RUNNER }, /only on the Windows test VM/],
  ])('refuses %s', (_name, o, message) => {
    expect(G.testVmRefusal(o as Parameters<typeof G.testVmRefusal>[0])).toMatch(message as RegExp)
  })
  // ci-measure.cjs install and measure change this machine for good (an installer runs, silently, for this user):
  // they ask this before anything is hashed, run or restored.
  it('lets a step that installs or starts a build run only on a GitHub-hosted Windows runner', () => {
    expect(G.hostedRunnerRefusal({ platform: 'win32', env: RUNNER })).toBeNull()
  })
  it.each([
    ['a desktop', { platform: 'win32', env: {} }],
    ['a desktop with the opt-in only', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1' } }],
    ['a desktop that sets GITHUB_ACTIONS only', { platform: 'win32', env: { GITHUB_ACTIONS: 'true' } }],
    ['a desktop that sets RUNNER_ENVIRONMENT only', { platform: 'win32', env: { RUNNER_ENVIRONMENT: 'github-hosted' } }],
    ['a self-hosted runner', { platform: 'win32', env: { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'self-hosted' } }],
    ['the test VM, which has no business installing builds', { platform: 'win32', env: { CCC_PERF_TEST_VM: '1' } }],
    ['a Linux runner', { platform: 'linux', env: RUNNER }],
    ['no environment at all', { platform: 'win32', env: undefined }],
  ])('refuses %s', (_name, o) => {
    expect(G.hostedRunnerRefusal(o as Parameters<typeof G.hostedRunnerRefusal>[0])).toMatch(/GitHub-hosted Windows runner/)
  })
  it('says which kind of machine it was, for the report', () => {
    expect(G.machineKind({ env: RUNNER, model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })).toEqual({ kind: 'GitHub-hosted runner', model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })
    expect(G.machineKind({ env: { CCC_PERF_TEST_VM: '1' }, model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })).toEqual({ kind: 'Hyper-V test VM', model: 'Virtual Machine', manufacturer: 'Microsoft Corporation' })
    expect(G.machineKind({ env: {} })).toEqual({ kind: 'unknown', model: null, manufacturer: null })
    // A desktop that set one half of the pair reads as what it is.
    expect(G.machineKind({ env: { GITHUB_ACTIONS: 'true' }, model: 'Precision 7960 Tower', manufacturer: 'Dell Inc.' }).kind).toBe('unknown')
  })

  // The processor is named in the run record, so a table can say when two builds were measured on different ones (the processor
  // moves a processor cell by up to 30 % between dispatches, even at the same clock, and a runner is drawn for each leg).
  it("names the processor beside the kind of machine, when it was read, and leaves the field out when it was not", () => {
    expect(G.machineKind({ env: RUNNER, model: 'Virtual Machine', manufacturer: 'Microsoft Corporation', processor: 'AMD EPYC 7763 64-Core Processor' })).toEqual({ kind: 'GitHub-hosted runner', model: 'Virtual Machine', manufacturer: 'Microsoft Corporation', processor: 'AMD EPYC 7763 64-Core Processor' })
    expect(G.machineKind({ env: RUNNER, processor: null })).not.toHaveProperty('processor')
    expect(G.processorName(() => 'AMD EPYC 7763 64-Core Processor  \r\n')).toBe('AMD EPYC 7763 64-Core Processor')
    expect(G.processorName(() => '')).toBeNull()
    expect(G.processorName(() => { throw new Error('no powershell') })).toBeNull()
  })

  it("has the sampler's header name the processor too, so a results folder says what it ran on even without the run record", () => {
    const ps1 = readFileSync(join(PERF, 'sample-processes.ps1'), 'utf8')
    expect(ps1).toMatch(/Win32_Processor/)
    expect(ps1).toMatch(/cpuName\s*=/)
    expect(readFileSync(join(PERF, 'run-matrix.cjs'), 'utf8')).toMatch(/processor: ?G\.processorName\(|G\.processorName\(\)/)
  })
})

describe('only the app launch.js started, holding both ports', () => {
  const Sfull = stageReq('./stage-root.js')
  const rec = { pid: 4242, port: 9333, exe: 'C:\\Apps\\AI Code Conductor\\AI Code Conductor.exe', startedAt: '2026-11-17T01:00:00.000Z', dataDir: 'C:\\x' }
  const live = `${rec.exe}|2026-11-17T01:00:00.500Z`
  const exec = (owners: Record<number, string | Error>, row = live): FakeExec => (_cmd, args) => {
    const script = args.join(' ')
    const port = /-LocalPort (\d+)/.exec(script)
    if (port) { const o = owners[Number(port[1])]; if (o instanceof Error) throw o; return o ?? '' }
    if (/Win32_Process/.test(script)) return row
    throw new Error('unexpected ' + script)
  }
  it('passes when the recorded app holds the debug port and the inspector port', () => {
    expect(G.checkStagedApp(Sfull, rec, [9333, 9229], { platform: 'win32', exec: exec({ 9333: '4242', 9229: '4242' }) })).toBe(rec)
  })
  it('refuses another process on the inspector port, or a port check that failed', () => {
    expect(() => G.checkStagedApp(Sfull, rec, [9333, 9229], { platform: 'win32', exec: exec({ 9333: '4242', 9229: '5555' }) })).toThrow(/port 9229 is not held by the app launch.js started \(pid 4242; held by pid 5555\)/)
    expect(() => G.checkStagedApp(Sfull, rec, [9229], { platform: 'win32', exec: exec({ 9333: '4242', 9229: new Error('timed out') }) })).toThrow(/held by an unknown process/)
    expect(() => G.checkStagedApp(Sfull, rec, [9229], { platform: 'win32', exec: exec({ 9333: '4242', 9229: '' }) })).toThrow(/held by nothing/)
  })
  it('refuses when the recorded app is gone or another process holds its debug port', () => {
    expect(() => G.checkStagedApp(Sfull, rec, [9229], { platform: 'win32', exec: exec({ 9333: '4242', 9229: '4242' }, '') })).toThrow(/not running any more/)
    expect(() => G.checkStagedApp(Sfull, rec, [9229], { platform: 'win32', exec: exec({ 9333: '7', 9229: '4242' }) })).toThrow(/port 9333 is not held by the recorded app/)
  })
})

describe('a results folder inside the staging root', () => {
  const Sfull = stageReq('./stage-root.js')
  const stage = { ROOT: 'C:\\Users\\User\\b7p-run' }
  it('defaults to perf-out under the root, and takes a folder inside it', () => {
    expect(G.resultsDir(Sfull, stage, null, '20261117-010000')).toBe(join(stage.ROOT, 'perf-out', '20261117-010000'))
    if (process.platform === 'win32') expect(G.resultsDir(Sfull, stage, 'C:\\Users\\User\\b7p-run\\out-1', 'x')).toBe('C:\\Users\\User\\b7p-run\\out-1')
  })
  it('refuses a folder outside the root, or one given relative', () => {
    expect(() => G.resultsDir(Sfull, stage, 'out-1', 'x')).toThrow(/absolute/)
    if (process.platform === 'win32') {
      expect(() => G.resultsDir(Sfull, stage, 'C:\\Users\\User\\Downloads\\out', 'x')).toThrow(/not inside the staging root/)
      expect(() => G.resultsDir(Sfull, stage, 'C:\\Users\\User\\b7p-run', 'x')).toThrow(/not inside the staging root/)
    }
  })
})

describe('a port check that failed is not a free port', () => {
  it('reads the owner, nothing listening, and a failed check apart on Windows', () => {
    expect(S.portOwnerPid(9333, 'win32', () => '4242\r\n')).toBe(4242)
    expect(S.portOwnerPid(9333, 'win32', () => '')).toBeNull()
    expect(S.portOwnerPid(9333, 'win32', () => { throw new Error('timed out') })).toBeUndefined()
  })
  it('lets only "no listener" read as free on Windows: any other error of the query exits non-zero, which reads as unknown', () => {
    let script = ''
    expect(S.portOwnerPid(9333, 'win32', (_cmd, args) => { script = args.join(' '); return '' })).toBeNull()
    // A silenced error (a CIM or WMI failure) would print nothing and exit 0, which reads as free.
    expect(script).not.toMatch(/SilentlyContinue|-EA\b|ErrorActionPreference/i)
    expect(script).toMatch(/try \{ \(Get-NetTCPConnection -State Listen -LocalPort 9333 -ErrorAction Stop \| Select-Object -First 1\)\.OwningProcess \} catch \{/)
    expect(script).toMatch(/\$_\.CategoryInfo\.Category -ne 'ObjectNotFound'/)
    // A missing cmdlet is ObjectNotFound too: without this clause it would print nothing, exit 0
    // and read as free, where it must read as unknown.
    expect(script).toMatch(/if \(\$_\.CategoryInfo\.Category -ne 'ObjectNotFound' -or \$_\.Exception -is \[System\.Management\.Automation\.CommandNotFoundException\]\) \{ exit 1 \}/)
    // `powershell -Command` exits 1 after a caught "no match" unless told otherwise (seen on Windows
    // 11 with port 1): without this every free port would read as unknown.
    expect(script).toMatch(/\}; exit 0$/)
    // The non-zero exit, whatever it printed.
    expect(S.portOwnerPid(9333, 'win32', () => { throw Object.assign(new Error('Command failed'), { status: 1, stdout: '4242\r\n' }) })).toBeUndefined()
  })
  it("reads lsof's no-match exit as free, and any other failure as unknown, on macOS and Linux", () => {
    expect(S.portOwnerPid(9333, 'darwin', () => { throw Object.assign(new Error('exit 1'), { status: 1, stdout: '' }) })).toBeNull()
    expect(S.portOwnerPid(9333, 'linux', () => { throw Object.assign(new Error('no lsof'), { status: 127, stdout: '' }) })).toBeUndefined()
  })
})

describe("launch.js stop: taskkill's exit and the app's own end", () => {
  const rec = { pid: 4242 }
  const said: string[] = []
  const log = (l: string) => { said.push(l) }
  it('is done when taskkill ends the tree', () => {
    expect(L.endTreeWin(rec, { exec: () => '', stillRunning: () => true, wait: () => undefined, log })).toBe(0)
  })
  it('is done when taskkill exits non-zero because part of the tree had already ended, once the app itself is gone', () => {
    let checks = 0
    const code = L.endTreeWin(rec, { exec: () => { throw Object.assign(new Error('exit 128'), { status: 128 }) }, stillRunning: () => ++checks < 3, wait: () => undefined, log })
    expect(code).toBe(128)
    expect(said.at(-1)).toMatch(/taskkill exited 128: part of the tree had already ended; the app itself has ended/)
  })
  it('fails when the app is still running after taskkill and five seconds', () => {
    let waits = 0
    expect(() => L.endTreeWin(rec, { exec: () => { throw Object.assign(new Error('exit 1'), { status: 1 }) }, stillRunning: () => true, wait: () => { waits++ }, log })).toThrow(/taskkill exited 1 and the app \(pid 4242\) is still running/)
    expect(waits).toBe(10)
  })
})
