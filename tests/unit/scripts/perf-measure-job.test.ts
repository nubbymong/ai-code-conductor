import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The perf measure jobs of ci.yml (2.1.3-beta.40, OPT40 PR 1): perf-plan, perf-measure and perf-report. They
 * download the published installers, install them on a GitHub-hosted Windows runner and drive them, so they
 * must start ONLY on a dispatch that names them, never on a pull request or a push, never be one of the
 * checks a PR waits for, publish nothing, and read no secret. Their conditions are EVALUATED here for each
 * event, as escape-stall-stress-job.test.ts evaluates the Escape stall stress job's.
 *
 * Not checked here: what the legs measure (the dispatch shows it) and the harness itself
 * (perf-plan.test.ts, perf-probes.test.ts, perf-report.test.ts, perf-ci-measure.test.ts).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; 'timeout-minutes'?: unknown; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: unknown }; permissions?: Record<string, string>; 'continue-on-error'?: unknown; outputs?: Record<string, string> }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const plan = ci.jobs['perf-plan']
const measure = ci.jobs['perf-measure']
const report = ci.jobs['perf-report']
const JOBS = { 'perf-plan': plan, 'perf-measure': measure, 'perf-report': report }

const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']
// The planned legs (ci-measure.cjs planLegs): ONE probes leg for every build, in turn, on one runner; one day leg a build.
const PROBES_LEG = { id: 'probes', name: 'probes: 2.1.2, 2.1.3-beta.39', build: 'all', builds: '2.1.2 2.1.3-beta.39', part: 'probes', rounds: 2, runs: 4, label: 'probes', quick: false, timeoutMinutes: 175, source: 'published' }
const DAY_LEG = { id: '2.1.2-day', name: '2.1.2, day', build: '2.1.2', builds: '2.1.2', part: 'day', rounds: 1, runs: 1, label: '2.1.2', quick: false, timeoutMinutes: 210, source: 'published' }

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
  needs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {}, needs: {} })
const dispatch = (inputs: Record<string, unknown>, needs: Record<string, unknown> = {}): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
  needs,
})
const result = (r: string) => ({ result: r })
const step = (job: Job, start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const exists = () => {
  for (const [id, j] of Object.entries(JOBS)) expect(j, `ci.yml has no \`${id}\` job`).toBeDefined()
}

describe('ci.yml: the perf measure runs only on a dispatch that names it', () => {
  it('is named by four inputs: a switch, the builds, the parts and a quick check, all off or at their defaults unless set', () => {
    const inputs = ci.on.workflow_dispatch.inputs
    expect(inputs.perf_measure).toMatchObject({ type: 'boolean', default: false, required: false })
    expect(inputs.perf_builds).toMatchObject({ type: 'string', default: '2.1.2,2.1.3-beta.39', required: false })
    expect(inputs.perf_parts).toMatchObject({ type: 'string', default: 'probes,day', required: false })
    expect(inputs.perf_quick).toMatchObject({ type: 'boolean', default: false, required: false })
    for (const n of ['perf_measure', 'perf_builds', 'perf_parts', 'perf_quick']) expect(inputs[n].description, n).toMatch(/\S/)
    // The descriptions say what the dispatch does now: three parts, the drawing one only when named, and a quick check shortens each.
    expect(inputs.perf_measure.description).toMatch(/what draws the window/)
    expect(inputs.perf_parts.description).toMatch(/drawing \(what draws the window/)
    expect(inputs.perf_parts.description).toMatch(/terminals \(12 and then 25 plain terminals/)
    expect(inputs.perf_quick.description).toMatch(/shorten each part/)
    expect(inputs.perf_quick.description).toMatch(/for the terminals leg of two/)
    expect(inputs.perf_quick.description).not.toMatch(/both parts/)
    // GitHub allows 25 dispatch inputs.
    expect(Object.keys(inputs).length).toBeLessThanOrEqual(25)
  })

  it('says in the job comment that the plan has a drawing leg when it is named, and that the probes count frames too', () => {
    // The job's long comment stands in docs/ci-notes.md, under its own heading.
    const text = read('docs/ci-notes.md')
    const comment = text.slice(text.indexOf('2.1.3-beta.40 (OPT40 PR 1, the proof in CI)'), text.indexOf('perf-report: the table, one column per build'))
    expect(comment.replace(/\s*\n\s*/g, ' ')).toMatch(/ONE probes leg for every build, one day leg for each and, when named, one drawing leg/)
    expect(comment.replace(/\s*\n\s*/g, ' ')).toMatch(/Their busy windows also count how often the window draws/)
  })

  it('never starts on a pull request or a push, whatever the action or the labels', () => {
    exists()
    for (const [id, j] of Object.entries(JOBS)) {
      for (const action of ci.on.pull_request.types) expect(evalIf(j.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `${id} on pull_request ${action}`).toBe(false)
      expect(evalIf(j.if, push()), `${id} on push`).toBe(false)
    }
  })

  it('plans on a dispatch with perf_measure set, and on no other dispatch, even with every other input on', () => {
    exists()
    expect(evalIf(plan.if, dispatch({ perf_measure: true }))).toBe(true)
    expect(evalIf(plan.if, dispatch({ perf_measure: false }))).toBe(false)
    expect(evalIf(plan.if, dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([n]) => n !== 'perf_measure')
    const all = Object.fromEntries(others.map(([n, input]) => [n, input.type === 'boolean' ? true : '1.2.3']))
    expect(evalIf(plan.if, dispatch(all))).toBe(false)
    expect(evalIf(plan.if, dispatch({ ...all, perf_measure: true }))).toBe(true)
  })

  it('measures after the plan, and after the installer job whether it ran or was skipped, but not after it failed', () => {
    exists()
    expect([].concat(measure.needs as never)).toEqual(['perf-plan', 'release-windows-installer'])
    const on = { perf_measure: true }
    const needs = (plan_: string, installer: string) => ({ 'perf-plan': result(plan_), 'release-windows-installer': result(installer) })
    expect(evalIf(measure.if, dispatch(on, needs('success', 'skipped')))).toBe(true)
    expect(evalIf(measure.if, dispatch(on, needs('success', 'success')))).toBe(true)
    expect(evalIf(measure.if, dispatch(on, needs('success', 'failure')))).toBe(false)
    expect(evalIf(measure.if, dispatch(on, needs('success', 'cancelled')))).toBe(false)
    expect(evalIf(measure.if, dispatch(on, needs('failure', 'skipped')))).toBe(false)
    expect(evalIf(measure.if, dispatch(on, needs('skipped', 'skipped')))).toBe(false)
    expect(evalIf(measure.if, dispatch({ perf_measure: false }, needs('success', 'skipped')))).toBe(false)
    expect(evalIf(measure.if, dispatch({}, needs('success', 'skipped')))).toBe(false)
  })

  it('writes its table after every leg has ended, whatever they ended with, so a leg that failed shows as "not measured"', () => {
    exists()
    expect([].concat(report.needs as never)).toEqual(['perf-plan', 'perf-measure'])
    const needs = (plan_: string, m: string) => ({ 'perf-plan': result(plan_), 'perf-measure': result(m) })
    for (const m of ['success', 'failure', 'cancelled', 'skipped']) expect(evalIf(report.if, dispatch({ perf_measure: true }, needs('success', m))), m).toBe(true)
    expect(evalIf(report.if, dispatch({ perf_measure: true }, needs('failure', 'skipped')))).toBe(false)
    expect(evalIf(report.if, dispatch({ perf_measure: false }, needs('success', 'success')))).toBe(false)
  })

  it('is none of the required checks and does not read as a Test job, and no other job waits on it', () => {
    exists()
    const names = [plan.name, report.name, evalValue(measure.name, { matrix: PROBES_LEG }), evalValue(measure.name, { matrix: DAY_LEG })].map(String)
    for (const name of names) {
      expect(REQUIRED_CHECKS).not.toContain(name)
      expect(name.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(name)).toBe(false)
    }
    for (const [id, j] of Object.entries(ci.jobs)) {
      if (id in JOBS) continue
      for (const n of Object.keys(JOBS)) expect(([] as unknown[]).concat(j.needs ?? []), `${id} needs ${n}`).not.toContain(n)
    }
    for (const j of Object.values(JOBS)) expect(j['continue-on-error']).toBeUndefined()
  })
})

describe('ci.yml: the perf measure legs', () => {
  it('run one probes leg for every build and one day leg a build, on GitHub-hosted windows-2025 runners, from the plan, each with the time the plan gives it', () => {
    exists()
    expect(measure['runs-on']).toBe('windows-2025')
    expect(measure.strategy?.['fail-fast']).toBe(false)
    const planned = JSON.stringify({ include: [PROBES_LEG, DAY_LEG] })
    const ctx = { needs: { 'perf-plan': { outputs: { matrix: planned } } } }
    expect(evalValue(measure.strategy?.matrix, ctx)).toEqual(JSON.parse(planned))
    expect(String(evalValue(measure.name, { matrix: PROBES_LEG }))).toBe('Perf measure (probes: 2.1.2, 2.1.3-beta.39)')
    expect(String(evalValue(measure.name, { matrix: DAY_LEG }))).toBe('Perf measure (2.1.2, day)')
    expect(Number(evalValue(measure['timeout-minutes'], { matrix: PROBES_LEG }))).toBe(175)
    expect(Number(evalValue(measure['timeout-minutes'], { matrix: DAY_LEG }))).toBe(210)
  })

  it('plans on Linux and tells the legs the matrix, the order and whether it is a quick check', () => {
    exists()
    expect(plan['runs-on']).toBe('ubuntu-latest')
    expect(Object.keys(plan.outputs ?? {}).sort()).toEqual(['matrix', 'order', 'quick'])
    for (const k of ['matrix', 'order', 'quick']) expect(plan.outputs?.[k]).toBe(`\${{ steps.plan.outputs.${k} }}`)
    const s = step(plan, 'Plan the legs')
    expect(s.id).toBe('plan')
    expect(s.run).toBe('node scripts/perf/ci-measure.cjs plan')
    expect(s.env).toEqual({ PERF_BUILDS: '${{ inputs.perf_builds }}', PERF_PARTS: '${{ inputs.perf_parts }}', PERF_QUICK: '${{ inputs.perf_quick }}', WINDOWS_INSTALLER: '${{ inputs.windows_installer }}' })
  })

  it("gets the installer, installs it and measures, in that order, for a day leg: the pinned build downloaded and its sum checked, the candidate from the run's own installer", () => {
    exists()
    const names = measure.steps.map((s) => String(s.name ?? s.uses ?? ''))
    const at = (start: string) => names.findIndex((n) => n.startsWith(start))
    expect(at('Get the installer')).toBeGreaterThan(at('Install dependencies'))
    expect(at('Install the build')).toBeGreaterThan(at('Get the installer'))
    expect(at('Measure the day')).toBeGreaterThan(at('Install the build'))
    // The probes leg gets, installs, measures and uninstalls every build itself, in one step, so that none of it is in YAML.
    expect(step(measure, 'Get the installer').if).toBe("${{ matrix.part == 'day' }}")
    expect(step(measure, 'Install the build').if).toBe("${{ matrix.part == 'day' }}")
    const dl = measure.steps.find((s) => String(s.uses ?? '').startsWith('actions/download-artifact@'))
    expect(dl?.if).toBe("${{ matrix.source == 'installer' }}")
    expect(dl?.with).toEqual({ name: 'windows-installer-${{ github.sha }}', path: 'installer' })
    expect(step(measure, 'Get the installer').run).toBe('node scripts/perf/ci-measure.cjs get --build "$BUILD" --dir "$RUNNER_TEMP/perf-installer" --artifact-dir installer')
    expect(step(measure, 'Install the build').run).toBe('node scripts/perf/ci-measure.cjs install --build "$BUILD" --installer "$INSTALLER"')
  })

  it('measures the probes, or what draws the window, of every build in turn in ONE step, from the plan, and the day once, each on a staging root of its own', () => {
    exists()
    const probes = step(measure, 'Measure every build in turn')
    expect(probes.if).toBe("${{ matrix.part == 'probes' || matrix.part == 'drawing' || matrix.part == 'terminals' }}")
    expect(probes.run).toBe('node scripts/perf/ci-measure.cjs probes --part "$PART" --order "$ORDER" --rounds "$ROUNDS" --temp "$RUNNER_TEMP" --keep "$KEEP" --artifact-dir installer $QUICK')
    expect(probes.env).toEqual({ PART: '${{ matrix.part }}', ORDER: '${{ matrix.builds }}', ROUNDS: '${{ matrix.rounds }}', KEEP: 'perf-results', QUICK: "${{ matrix.quick && '--quick' || '' }}" })
    // The old two steps, one for each run of one build, are gone: nothing runs a build's probes outside the loop.
    expect(measure.steps.some((s) => /^Measure the probes, run \d/.test(String(s.name ?? '')))).toBe(false)
    const day = step(measure, 'Measure the day')
    expect(day.if).toBe("${{ matrix.part == 'day' }}")
    expect(day.run).toMatch(/^node scripts\/perf\/ci-measure\.cjs measure --part day --build "\$BUILD" --label "\$BUILD" --exe "\$EXE" --version "\$VERSION" --root "\$ROOT" --out "\$OUT" --keep "\$KEEP"( \$QUICK)?$/)
    expect(String(day.env?.OUT).startsWith(String(day.env?.ROOT))).toBe(true)
    expect(day.env?.KEEP).toBe('perf-results/${{ matrix.build }}')
    expect(day.env?.BUILD).toBe('${{ matrix.build }}')
    expect(day.env?.EXE).toBe('${{ steps.install.outputs.exe }}')
    expect(measure.steps.find((s) => s.id === 'install')?.name).toBe('Install the build')
  })

  it('uploads the readings of each leg by name, even after a time-out (a cancelled leg), and its table is the one the report job writes', () => {
    exists()
    const up = measure.steps.find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@'))
    // A leg that runs for hours and is stopped by its limit is cancelled: !cancelled() would not run, and the runs it finished would be lost.
    expect(up?.if).toBe('${{ always() }}')
    expect(up?.with).toMatchObject({ name: 'perf-${{ matrix.id }}', path: 'perf-results', 'if-no-files-found': 'warn' })
    const dl = report.steps.find((s) => String(s.uses ?? '').startsWith('actions/download-artifact@'))
    expect(dl?.with).toMatchObject({ pattern: 'perf-*', 'merge-multiple': true, path: 'perf-in' })
    const table = step(report, 'Write the table')
    expect(table.run).toBe('node scripts/perf/ci-measure.cjs report --in perf-in --out perf-report/stable-notes.md --order "$ORDER" $QUICK')
    expect(table.env).toMatchObject({ ORDER: '${{ needs.perf-plan.outputs.order }}', QUICK: "${{ needs.perf-plan.outputs.quick == 'true' && '--quick' || '' }}" })
    const summary = step(report, 'Print the table')
    expect(summary.run).toBe('cat perf-report/stable-notes.md >> "$GITHUB_STEP_SUMMARY"')
    const upTable = report.steps.find((s) => String(s.uses ?? '').startsWith('actions/upload-artifact@'))
    expect(upTable?.with).toMatchObject({ name: 'stable-notes', path: 'perf-report' })
  })
})

describe('ci.yml: the perf measure jobs only read, and publish nothing', () => {
  it('have read-only permissions, no secret anywhere, a checkout that leaves no token on disk, and every action pinned by commit', () => {
    exists()
    for (const [id, j] of Object.entries(JOBS)) {
      expect(j.permissions, id).toEqual({ contents: 'read' })
      expect(JSON.stringify(j), id).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token|GH_TOKEN/)
      const checkout = j.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
      expect(checkout?.with, id).toEqual({ 'persist-credentials': false })
      for (const s of j.steps.filter((x) => x.uses)) expect(String(s.uses), `${id}: ${s.uses}`).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40} # v\d+$|^actions\/[a-z-]+@[0-9a-f]{40}$/)
    }
  })

  it('reads no expression in a shell line: every value reaches its step through env', () => {
    exists()
    for (const [id, j] of Object.entries(JOBS)) for (const s of j.steps) expect(String(s.run ?? ''), `${id}: ${s.name}`).not.toContain('${{')
  })

  it('release, tag, push, comment or call the API with nothing: no publishing command in any of them', () => {
    exists()
    const text = JSON.stringify(JOBS)
    for (const word of ['gh release', 'gh api', 'gh pr', 'gh issue', 'git push', 'git tag', 'npm publish', 'contents: write', 'contents\\":\\"write', 'id-token', 'electron-builder', 'release.yml']) expect(text, word).not.toContain(word)
  })

  it('is the only thing that downloads an installer, from the pins and no other address', () => {
    exists()
    for (const [id, j] of Object.entries(JOBS)) for (const s of j.steps) expect(String(s.run ?? ''), `${id}: ${s.name}`).not.toMatch(/Invoke-WebRequest|curl |wget |https?:\/\//)
    expect(read('scripts/perf/ci-measure.cjs')).toContain("const PIN_FILE = path.join(HERE, 'builds.json')")
  })
})
