import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Back after update (os) job of ci.yml (2.1.3-beta.43, #877): the built app
 * updates itself and starts again in a narrower window, and every tab is back
 * with no click. It is evidence for a change, not a check a pull request or the
 * release waits for, so it must start ONLY on a dispatch that names it, run
 * with retries off (a retried or flaky test fails the job) and keep its
 * readings. Its condition is EVALUATED here for each event, as
 * snap-e2e-job.test.ts does.
 *
 * Not checked here: what the spec asserts (the dispatch shows it) and the
 * steps' shell beyond the flags they pass.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; env?: Record<string, unknown>; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] } }; jobs: Record<string, Job> }
const job = ci.jobs['back-after-update']
const SPEC = 'tests/e2e/back-after-update.spec.ts'

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const names = () => job.steps.map((s) => String(s.name ?? s.uses))

describe('ci.yml: the Back after update job runs only on a dispatch that names it', () => {
  it('is Back after update (windows-2025), started by snap_e2e on a dispatch and by nothing else', () => {
    expect(job, 'ci.yml has no `back-after-update` job').toBeDefined()
    expect(job.strategy?.matrix).toEqual({ os: ['windows-2025'] })
    expect(String(evalValue(job.name, { matrix: { os: 'windows-2025' } }))).toBe('Back after update (windows-2025)')
    expect(evalIf(job.if, dispatch({ snap_e2e: true }))).toBe(true)
    expect(evalIf(job.if, dispatch({ snap_e2e: false }))).toBe(false)
    expect(evalIf(job.if, dispatch({ terminal_memory: true, remote_helper_e2e: true }))).toBe(false)
    for (const action of ci.on.pull_request.types) expect(evalIf(job.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(job.if, { github: { event_name: 'push', event: {} }, inputs: {} }), 'push').toBe(false)
  })

  it('is none of the required checks, not needed by any job, and not in release.yml or the release gate', () => {
    expect(TEST_JOB_RE.test('Back after update (windows-2025)')).toBe(false)
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('back-after-update'))).toBe(false)
    expect(read('.github/workflows/release.yml')).not.toMatch(/back-after-update/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/back[-_ ]after/i)
  })
})

describe('ci.yml: the Back after update job only reads, runs Playwright once, and keeps its readings', () => {
  it('has read-only permissions, no secret, pinned actions, no expression in a shell line and no step that continues on error', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    expect(job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))?.with).toEqual({ 'persist-credentials': false })
    for (const u of job.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) {
      expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
      expect(s['continue-on-error'], String(s.name ?? s.uses)).toBeUndefined()
    }
    expect(job['continue-on-error']).toBeUndefined()
  })

  it('builds the helper, the fake CLI and the app, puts the helper beside it and widens the screen before the check', () => {
    expect(step('Build the helper and the fake CLI').run).toBe('cargo build --locked --release --bin aicc-helper --bin aicc-fake-cli')
    expect(step('Install dependencies').run).toBe('npm ci --ignore-scripts')
    expect(String(step('Set the screen to 1920 x 1080').run)).toContain('Set-DisplayResolution -Width 1920 -Height 1080 -Force')
    const order = ['Build the helper and the fake CLI', 'Set the screen', 'Install dependencies', 'Build the app', 'Put the session helper beside the built app', 'Run the back after update check', 'Fail a run Playwright retried', 'Upload the readings']
    const at = order.map((n) => names().findIndex((x) => x.startsWith(n)))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('runs the one spec with retries off and one worker, fails a retried or flaky run, and uploads the readings even when a step failed', () => {
    const run = step('Run the back after update check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(step('Fail a run Playwright retried').env?.REPORT)
    expect(step('Fail a run Playwright retried').if).toBe('${{ !cancelled() }}')
    const upload = step('Upload the readings')
    expect(upload.if).toBe('always()')
    expect(upload.with?.path).toBe(run.env?.BACK_E2E_OUT)
  })
})
