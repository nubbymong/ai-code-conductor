import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Escape stall stress job of ci.yml (2.1.3-beta.38, lane SD38) and the
 * one spec it runs, tests/e2e/escape-stall-stress.spec.ts: an experiment that
 * starts the built app again and again on the Windows runners, so it must
 * start ONLY on a dispatch that names it, never on a pull request or a push,
 * and never be one of the checks a PR waits for. Its condition is EVALUATED
 * here for each event, as probe-p21-job.test.ts evaluates the Probe P21
 * job's. The spec's occlusion-off module, the arm's whole difference, is run
 * here against a stand-in command line: it must add its feature to the list
 * Playwright's loader set, never replace it (a replaced list would turn
 * Playwright's own disabled features back on in that arm only).
 *
 * Not checked here: what the runs measure (the dispatch shows it) and the
 * busy desktop's PowerShell beyond its being started by the spec.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; 'timeout-minutes'?: number; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['escape-stall-stress']
const SPEC = 'tests/e2e/escape-stall-stress.spec.ts'
const spec = read(SPEC)

/** The checks the branch rulesets require (as in ci-cadence.test.ts). */
const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']
const COMBOS = [
  { os: 'windows-2025', desktop: 'quiet' }, { os: 'windows-2025', desktop: 'busy' },
  { os: 'windows-11-arm', desktop: 'quiet' }, { os: 'windows-11-arm', desktop: 'busy' },
]

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
// GitHub's two views of a dispatch's inputs: the inputs context keeps each
// input's type, github.event.inputs holds every value as a string.
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const runs = (ctx: GhaContext) => {
  expect(job, 'ci.yml has no `escape-stall-stress` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}

describe('ci.yml: the Escape stall stress job runs only on a dispatch that names it', () => {
  it('exists once, on windows-2025 and windows-11-arm, each on a quiet and a busy desktop, every combination run whatever another one does', () => {
    expect(job, 'ci.yml has no `escape-stall-stress` job').toBeDefined()
    expect(job.strategy?.matrix).toEqual({ os: ['windows-2025', 'windows-11-arm'], desktop: ['quiet', 'busy'] })
    expect(job.strategy?.['fail-fast']).toBe(false)
    expect(COMBOS.map((matrix) => String(evalValue(job.name, { matrix })))).toEqual([
      'Escape stall stress (windows-2025, quiet desktop)', 'Escape stall stress (windows-2025, busy desktop)',
      'Escape stall stress (windows-11-arm, quiet desktop)', 'Escape stall stress (windows-11-arm, busy desktop)',
    ])
    expect(COMBOS.map((matrix) => String(evalValue(job['runs-on'], { matrix })))).toEqual(['windows-2025', 'windows-2025', 'windows-11-arm', 'windows-11-arm'])
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Escape stall stress')).map(([id]) => id)).toEqual(['escape-stall-stress'])
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push()), 'push').toBe(false)
  })

  it('starts on a dispatch with escape_stall_stress set, and on no other dispatch', () => {
    expect(runs(dispatch({ escape_stall_stress: true }))).toBe(true)
    expect(runs(dispatch({ escape_stall_stress: false }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
    // Every other input of the workflow turned on (a boolean true, a text a version): still not it.
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'escape_stall_stress')
    expect(others.length, 'the other inputs are read from the workflow').toBeGreaterThan(2)
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(runs(dispatch(all))).toBe(false)
    expect(runs(dispatch({ ...all, escape_stall_stress: true }))).toBe(true)
  })

  it('is named by one boolean dispatch input that is off unless set', () => {
    const input = ci.on.workflow_dispatch.inputs.escape_stall_stress
    expect(input, 'no escape_stall_stress dispatch input').toBeDefined()
    expect(input.type).toBe('boolean')
    expect(input.default).toBe(false)
    expect(input.required).toBe(false)
    expect(input.description).toMatch(/\S/)
  })

  it('is none of the required checks and does not read as a Test job, so neither a PR nor the release gate waits on it', () => {
    for (const matrix of COMBOS) {
      const name = String(evalValue(job.name, { matrix }))
      expect(REQUIRED_CHECKS).not.toContain(name)
      expect(name.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(name)).toBe(false)
    }
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('escape-stall-stress'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
  })
})

describe('ci.yml: the Escape stall stress job only reads, runs the one spec, and uploads its counts and stall readings by name', () => {
  it('has read-only permissions, no secret anywhere, a checkout that leaves no token on disk, and every action pinned by commit', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBe(3)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
  })

  it('runs the stress spec alone, with retries off and one worker, at least 40 starts per arm, the desktop from its matrix, and fails a retried run', () => {
    const run = step('Run the Escape stall stress spec')
    expect(run.run).toBe('npx playwright test tests/e2e/escape-stall-stress.spec.ts --retries=0 --workers=1 --reporter=list,json --output "$ESCAPE_STRESS_RESULTS"')
    expect(run.env?.ESCAPE_STALL_STRESS).toBe('1')
    expect(Number(run.env?.ESCAPE_STRESS_STARTS)).toBeGreaterThanOrEqual(40)
    expect(run.env?.ESCAPE_STRESS_DESKTOP).toBe('${{ matrix.desktop }}')
    const next = job.steps[job.steps.indexOf(run) + 1]
    expect(next.run).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(next.if).toBe('${{ !cancelled() }}')
    // Its limit covers the install and build and twice the starts at the spec's own 30 s each.
    expect(job['timeout-minutes']).toBeGreaterThanOrEqual(6 + Math.ceil((2 * Number(run.env?.ESCAPE_STRESS_STARTS) * 30) / 60))
    expect(spec).toMatch(/const START_BUDGET_MS = 30_000/)
  })

  it('reads no expression in a shell line: every folder reaches its step through env', () => {
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
  })

  it('uploads the spec\'s results and summary and the launch-stall files of its output folder by name, never the whole folder', () => {
    const upload = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@'))
    expect(upload?.with?.name).toBe('escape-stall-stress-${{ matrix.os }}-${{ matrix.desktop }}')
    expect(String(upload?.with?.path).trim().split('\n').map((p) => p.trim())).toEqual([
      '${{ runner.temp }}/escape-stress/stress-results.json',
      '${{ runner.temp }}/escape-stress/summary.md',
      '${{ runner.temp }}/escape-stress/results/**/launch-stall-*.json',
    ])
  })

  it('no other job runs the stress spec, and the spec is skipped unless the job asks for it', () => {
    for (const [id, j] of Object.entries(ci.jobs)) {
      if (id === 'escape-stall-stress') continue
      for (const s of j.steps ?? []) expect(String(s.run ?? ''), `${id}: ${s.name}`).not.toContain('escape-stall-stress')
    }
    expect(spec).toContain("const STRESS = process.env.ESCAPE_STALL_STRESS === '1'")
    expect(spec).toContain("test.skip(!STRESS, 'the escape-stall-stress job only (ci.yml, dispatch input escape_stall_stress)')")
  })
})

describe(`${SPEC}: the occlusion-off arm adds its feature to Playwright's list and changes nothing else`, () => {
  /** The module's text as the spec writes it (its lines are string literals, one name substituted). */
  const moduleText = (): string => {
    const start = spec.indexOf('const OCCLUSION_OFF_MODULE = [')
    const end = spec.indexOf("].join('\\n')", start)
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    const body = spec.slice(start + 'const OCCLUSION_OFF_MODULE = ['.length, end)
    return (new Function('FEATURE', `return [${body}].join('\\n')`) as (f: string) => string)('CalculateNativeWinOcclusion')
  }
  /** Runs the module against a stand-in command line holding `value`, with `argv` as process.argv; answers the switch and argv after. */
  const runModule = (value: string, argv: string[], file = 'D:\\t\\occlusion-off.cjs'): { value: string; argv: string[]; appends: number } => {
    let current = value
    let appends = 0
    const commandLine = { getSwitchValue: (name: string) => (name === 'disable-features' ? current : ''), appendSwitch: (name: string, v: string) => { if (name === 'disable-features') { current = v; appends++ } } }
    const fakeProcess = { argv: argv.slice() }
    ;(new Function('require', 'process', '__filename', moduleText()) as (r: unknown, p: unknown, f: string) => void)((m: string) => (m === 'electron' ? { app: { commandLine } } : {}), fakeProcess, file)
    return { value: current, argv: fakeProcess.argv, appends }
  }

  it('adds CalculateNativeWinOcclusion to the list Playwright set, keeping every entry of it', () => {
    const playwright = 'AvoidUnnecessaryBeforeUnloadCheckSync,DestroyProfileOnBrowserClose,PaintHolding,Translate'
    expect(runModule(playwright, ['electron.exe', 'app.js']).value).toBe(`${playwright},CalculateNativeWinOcclusion`)
    expect(runModule('', ['electron.exe']).value).toBe('CalculateNativeWinOcclusion')
    // Once only, whatever is already there.
    expect(runModule('PaintHolding,CalculateNativeWinOcclusion', ['electron.exe']).value).toBe('PaintHolding,CalculateNativeWinOcclusion')
  })

  it('takes its own `-r <file>` out of the app\'s argv and nothing else', () => {
    const file = 'D:\\t\\occlusion-off.cjs'
    expect(runModule('PaintHolding', ['electron.exe', '-r', file, 'D:\\a\\out\\main\\index.js', '--user-data-dir=x'], file).argv).toEqual(['electron.exe', 'D:\\a\\out\\main\\index.js', '--user-data-dir=x'])
    expect(runModule('PaintHolding', ['electron.exe', 'D:\\a\\out\\main\\index.js'], file).argv).toEqual(['electron.exe', 'D:\\a\\out\\main\\index.js'])
  })

  it('is given to Electron with -r only in its own arm, before the app\'s path (launchIsolatedApp\'s electronArgs)', () => {
    expect(spec).toContain("electronArgs: arm === 'occlusion-off' ? ['-r', moduleFile] : [],")
    expect(read('tests/e2e/helpers/electron-app.ts')).toContain('args: [...(opts?.electronArgs ?? []), APP_PATH, ')
    // A B B A: each pair holds one start of each arm, and the arm that goes first alternates.
    const armOf = (new Function(`return ${/const armOf = (\(n: number\): Arm => [^\n]+)/.exec(spec)?.[1].replace(': number', '').replace('): Arm', ')')}`) as () => (n: number) => string)()
    expect(Array.from({ length: 8 }, (_, n) => armOf(n))).toEqual(['as-is', 'occlusion-off', 'occlusion-off', 'as-is', 'as-is', 'occlusion-off', 'occlusion-off', 'as-is'])
  })
})

describe(`${SPEC}: a healthy start's baseline for the stall's key probes, and what the switch reading is`, () => {
  it('runs the stall\'s two key probes on every start that answered, after its baseline readings, and counts whether the page saw each', () => {
    const readings = spec.indexOf('const [main, pageState, frames] = await Promise.all([')
    const probes = spec.indexOf('const probes = keyProbeCalls(app, page)')
    expect(readings).toBeGreaterThan(0)
    expect(probes).toBeGreaterThan(readings)
    expect(spec).toContain('const nativeKey = await probeKey(probes.nativeKey, probes.renderer)')
    expect(spec).toContain('const devtoolsKey = await probeKey(probes.devtoolsKey, probes.renderer)')
    expect(spec).toContain('baseline: { main, page: pageState, frames, nativeKey, devtoolsKey }')
    // The summary counts them beside the stalls: the native key seen, the DevTools key acknowledged and seen.
    expect(spec).toMatch(/\| native key seen \| devtools key acknowledged \| devtools key seen \|/)
  })

  it('names the switch reading for what it reads: main\'s command line (app.commandLine), not Chromium\'s feature state', () => {
    expect(spec).toContain("| switch on main's command line |")
    expect(spec).not.toContain('feature off in main')
  })
})
