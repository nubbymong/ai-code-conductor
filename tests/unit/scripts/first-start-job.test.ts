import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The first start job of ci.yml (2.1.3-beta.45, the one short setup) and the
 * one spec it runs, tests/e2e/first-start.spec.ts: the built and packaged app
 * on Windows, macOS and Linux with an empty home walks the whole new setup.
 * The spec installs the assistants from the network and writes the runner's
 * registry and proxy, so it runs ONLY on a dispatch that names it, never on a
 * pull request or a push, and never by a plain `playwright test`.
 *
 * Not checked here: what the run shows (the dispatch does).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; 'timeout-minutes'?: number; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown }
type Input = { type?: string; default?: unknown; required?: boolean; options?: string[]; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['first-start']
const SPEC = 'tests/e2e/first-start.spec.ts'
const spec = read(SPEC)

const OSES = ['windows-2025', 'macos-15', 'ubuntu-latest']
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
const pr = (action: string): GhaContext => ({ github: { event_name: 'pull_request', event: { action, pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } }, inputs: {} })
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const runs = (ctx: GhaContext) => {
  expect(job, 'ci.yml has no `first-start` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}

describe('ci.yml: first_start takes the place of the capture run', () => {
  it('is a choice, off or walk, off unless set, within the 25 inputs GitHub allows, and nothing of b32_capture is left', () => {
    const inputs = ci.on.workflow_dispatch.inputs
    const input = inputs.first_start
    expect(input, 'no first_start dispatch input').toBeDefined()
    expect(input.type).toBe('choice')
    expect(input.options).toEqual(['off', 'walk'])
    expect(input.default).toBe('off')
    expect(input.required).toBe(false)
    expect(input.description).toMatch(/\S/)
    expect(Object.keys(inputs).length).toBeLessThanOrEqual(25)
    expect(read('.github/workflows/ci.yml')).not.toMatch(/b32_capture|b32-capture/)
  })
})

describe('ci.yml: the first start job runs only on a dispatch that asks for the walk', () => {
  it('runs on the three systems, each whatever another one does, and is none of the required checks', () => {
    expect(job).toBeDefined()
    expect(job.strategy?.matrix).toEqual({ os: OSES })
    expect(job.strategy?.['fail-fast']).toBe(false)
    expect(job['runs-on']).toBe('${{ matrix.os }}')
    expect(job.name).toBe('First start (${{ matrix.os }})')
    for (const os of OSES) expect(TEST_JOB_RE.test(`First start (${os})`)).toBe(false)
    expect(job.needs).toBeUndefined()
    expect(job['continue-on-error']).toBeUndefined()
    expect(job['timeout-minutes']).toBeGreaterThan(20)
  })

  it('never starts on a pull request or a push, and on a dispatch only with first_start walk', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action)), `pull_request ${action}`).toBe(false)
    expect(runs(push())).toBe(false)
    expect(runs(dispatch({ first_start: 'walk' }))).toBe(true)
    expect(runs(dispatch({ first_start: 'off' }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
  })

  it('only reads, with every action pinned by commit and no token left on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    for (const s of job.steps.filter((x) => x.uses)) expect(String(s.uses)).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    // Nothing from the dispatch reaches a shell line.
    for (const s of job.steps) expect(s.run ?? '').not.toMatch(/\$\{\{\s*(inputs|github\.event)/)
  })
})

describe('ci.yml: the first start job packages the app and walks the setup in it', () => {
  const names = () => job.steps.map((s) => String(s.name ?? s.uses ?? ''))
  const at = (start: string) => names().findIndex((n) => n.startsWith(start))

  it('builds the helper and the app, packages it unsigned, then runs the one spec', () => {
    const order = ['Install dependencies', 'Build the app', 'Package the app', 'Walk the first start']
    for (const n of order) expect(at(n), n).toBeGreaterThanOrEqual(0)
    for (let i = 1; i < order.length; i++) expect(at(order[i]), order[i]).toBeGreaterThan(at(order[i - 1]))
    const helper = job.steps.filter((s) => /cargo build/.test(s.run ?? ''))
    expect(helper.length, 'the session helper is built for each system').toBe(2)
    for (const s of helper) expect(job.steps.indexOf(s)).toBeLessThan(at('Package the app'))
    for (const s of job.steps.filter((x) => String(x.name ?? '').startsWith('Package the app'))) {
      expect(s.run).toContain('--dir')
      expect(s.run).toContain('--publish never')
      expect(s.env?.CSC_IDENTITY_AUTO_DISCOVERY).toBe('false')
    }
  })

  it('checks the Windows helper it built before it is packaged', () => {
    const i = job.steps.findIndex((s) => s.if === "runner.os == 'Windows'" && /cargo build/.test(s.run ?? ''))
    expect(i).toBeGreaterThan(0)
    expect(job.steps[i + 1].run?.trim()).toBe('node scripts/check-pe-imports.mjs helper/target/release/aicc-helper.exe')
    expect(job.steps[i + 1].if).toBe(job.steps[i].if)
  })

  it('runs the spec alone, with retries off, one worker and the gate that lets it run, and fails a retried run', () => {
    const walk = job.steps.filter((s) => String(s.name ?? '').startsWith('Walk the first start'))
    expect(walk.length).toBeGreaterThan(0)
    for (const s of walk) {
      expect(s.run).toContain('npx playwright test tests/e2e/first-start.spec.ts --retries=0 --workers=1 --reporter=list,json')
      expect(s.env?.AICC_FIRST_START).toBe('1')
      expect(String(s.env?.AICC_FIRST_START_APP ?? '')).toContain('dist/')
    }
    expect(job.steps.some((s) => (s.run ?? '').includes('playwright-no-retry.mjs'))).toBe(true)
  })

  it('uploads the pictures and the timings of each system, also from a failed run', () => {
    const up = step('Upload the first start pictures')
    expect(up.if).toBe('${{ !cancelled() }}')
    expect(up.with?.name).toBe('first-start-${{ matrix.os }}')
  })
})

describe('the first start spec never runs by itself', () => {
  it('skips unless the job turns it on, and no other job runs it', () => {
    expect(spec).toContain("test.skip(process.env.AICC_FIRST_START !== '1'")
    for (const [id, j] of Object.entries(ci.jobs)) {
      if (id === 'first-start') continue
      for (const s of j.steps ?? []) expect(s.run ?? '', id).not.toContain('first-start.spec')
    }
    // The helper that makes a new computer refuses to outside CI as well.
    expect(read('tests/e2e/helpers/first-start.ts')).toContain("process.env.AICC_FIRST_START !== '1' || !process.env.CI")
    expect(readdirSync(resolve(ROOT, 'tests/e2e')).filter((f) => f.startsWith('first-start'))).toEqual(['first-start.spec.ts'])
  })
})
