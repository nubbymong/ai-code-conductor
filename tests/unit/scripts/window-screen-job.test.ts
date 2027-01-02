import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Window screen (os) job of ci.yml (issue #848; lane MEM43, pull request 3).
 * It builds the app and, on the Windows runner, changes the screen's resolution
 * and moves the pointer, so it must start ONLY on a dispatch that names it, never
 * on a pull request or a push, and its spec must skip itself anywhere else. Its
 * condition is EVALUATED here for each event, as the other job tests do.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; steps: Step[]; strategy?: { matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown }
type Input = { type?: string; default?: unknown; required?: boolean }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['window-screen']
const SPEC = 'tests/e2e/window-screen.spec.ts'
const OSES = ['windows-2025', 'macos-15']

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}

describe('ci.yml: the Window screen job runs only on a dispatch that names it', () => {
  it('exists on the Windows and macOS runners, and on no other', () => {
    expect(job, 'ci.yml has no `window-screen` job').toBeDefined()
    expect(job.strategy?.matrix.os).toEqual(OSES)
    expect(OSES.map((os) => String(evalValue(job.name, { matrix: { os } })))).toEqual(['Window screen (windows-2025)', 'Window screen (macos-15)'])
    expect(OSES.map((os) => String(evalValue(job['runs-on'], { matrix: { os } })))).toEqual(OSES)
  })

  it('never starts on a pull request or a push, and starts on a dispatch with terminal_memory set alone', () => {
    for (const action of ci.on.pull_request.types) expect(evalIf(job.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), action).toBe(false)
    expect(evalIf(job.if, push())).toBe(false)
    expect(evalIf(job.if, dispatch({ terminal_memory: true }))).toBe(true)
    expect(evalIf(job.if, dispatch({ terminal_memory: false }))).toBe(false)
    expect(evalIf(job.if, dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'terminal_memory')
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(evalIf(job.if, dispatch(all))).toBe(false)
  })

  it('is named by a boolean input that is off unless set, within the 25 inputs GitHub allows', () => {
    const input = ci.on.workflow_dispatch.inputs.terminal_memory
    expect(input).toMatchObject({ type: 'boolean', default: false, required: false })
    expect(Object.keys(ci.on.workflow_dispatch.inputs).length).toBeLessThanOrEqual(25)
  })

  it('is none of the required checks, no job needs it, and the release does not run it', () => {
    for (const os of OSES) expect(TEST_JOB_RE.test(String(evalValue(job.name, { matrix: { os } })))).toBe(false)
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('window-screen'))).toBe(false)
    expect(read('.github/workflows/release.yml')).not.toMatch(/window[-_]screen|terminal_memory/)
  })
})

describe('ci.yml: the Window screen job only reads, runs Playwright once per test, and keeps its readings', () => {
  it('has read-only permissions, no secret, pinned actions, and a checkout that leaves no token on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    for (const u of job.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    for (const s of job.steps) expect(s['continue-on-error'], String(s.name ?? s.uses)).toBeUndefined()
    expect(job['continue-on-error']).toBeUndefined()
  })

  it('sets the Windows screen to 1920 by 1080 and fails when it is not, before the check', () => {
    const set = step('Set the screen')
    expect(set.if).toBe("runner.os == 'Windows'")
    expect(String(set.run)).toContain('Set-DisplayResolution -Width 1920 -Height 1080')
    expect(String(set.run)).toContain('exit 1')
    const names = job.steps.map((s) => String(s.name ?? s.uses))
    expect(names.indexOf('Build the app')).toBeLessThan(names.indexOf('Set the screen to 1920 x 1080'))
    expect(names.indexOf('Set the screen to 1920 x 1080')).toBeLessThan(names.indexOf('Run the window screen check'))
  })

  it('runs the one spec with retries off and one worker, and fails a run that was retried or flaky', () => {
    const run = step('Run the window screen check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(step('Fail a run Playwright retried').env?.REPORT)
    expect(String(step('Fail a run Playwright retried').run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
  })

  it('the spec changes the screen only where the job says so, and the job says so', () => {
    expect(step('Run the window screen check').env?.WINDOW_SCREEN_CI).toBe('1')
    const spec = read(SPEC)
    expect(spec).toContain("process.env.WINDOW_SCREEN_CI === '1'")
    expect(spec).toContain('test.skip(!IN_CI')
    // Every command line the spec runs goes through the one door that refuses outside CI.
    expect(spec.match(/execFileSync\(/g)).toHaveLength(1)
    expect(spec).toContain("if (!IN_CI) throw new Error('refused outside CI')")
  })

  it('uploads the readings whatever happened', () => {
    const upload = step('Upload the readings')
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('window-screen-${{ matrix.os }}')
    expect(String(upload.with?.path)).toContain(String(step('Run the window screen check').env?.WINDOW_SCREEN_OUT))
  })
})
