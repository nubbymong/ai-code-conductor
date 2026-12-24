import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Update keeps sessions job of ci.yml (2.1.3-beta.43, #871): a published
 * version is installed on a GitHub Windows runner, sessions are started in it,
 * it updates itself to whatever is published now, and the sessions are read in
 * the new one. It is evidence for a change, not a check a pull request or the
 * release waits for, so it must start ONLY on a dispatch that names a version
 * to update from, run with retries off and keep its readings.
 *
 * Not checked here: what the spec asserts (the dispatch shows it).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; 'timeout-minutes'?: number; env?: Record<string, unknown>; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown }
type Input = { type?: string; required?: boolean; default?: unknown; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['update-keeps-sessions']
const SPEC = 'tests/e2e/update-keeps-sessions.spec.ts'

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

describe('ci.yml: the update_from input', () => {
  it('is a string, empty by default, and the last of at most 25 inputs GitHub allows a workflow', () => {
    const inputs = ci.on.workflow_dispatch.inputs
    expect(inputs.update_from).toMatchObject({ type: 'string', required: false, default: '' })
    expect(Object.keys(inputs).at(-1)).toBe('update_from')
    expect(Object.keys(inputs).length).toBeLessThanOrEqual(25)
    expect(read('.github/workflows/ci.yml')).toMatch(/GitHub allows a workflow 25 inputs[^\n]*\n(\s*#[^\n]*\n)*\s*update_from:/)
  })
})

describe('ci.yml: the Update keeps sessions job runs only on a dispatch that names a version', () => {
  it('has one leg for each way of installing Codex, neither stopping the other', () => {
    expect(job, 'ci.yml has no `update-keeps-sessions` job').toBeDefined()
    expect(job.strategy).toEqual({ 'fail-fast': false, matrix: { leg: ['npm', 'exe'] } })
    expect(job['runs-on']).toBe('windows-2025')
    expect(String(evalValue(job.name, { matrix: { leg: 'npm' } }))).toBe('Update keeps sessions (windows-2025, npm)')
    expect(job['timeout-minutes']).toBeGreaterThan(0)
  })

  it('starts with a version in update_from, and on nothing else', () => {
    expect(evalIf(job.if, dispatch({ update_from: '2.1.3-beta.41' }))).toBe(true)
    expect(evalIf(job.if, dispatch({ update_from: '' }))).toBe(false)
    expect(evalIf(job.if, dispatch({ windows_tests: true, snap_e2e: true, windows_installer: true }))).toBe(false)
    for (const action of ci.on.pull_request.types) expect(evalIf(job.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(job.if, { github: { event_name: 'push', event: {} }, inputs: {} }), 'push').toBe(false)
  })

  it('is none of the required checks, not needed by any job, and not in release.yml or the release gate', () => {
    expect(TEST_JOB_RE.test('Update keeps sessions (windows-2025, npm)')).toBe(false)
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('update-keeps-sessions'))).toBe(false)
    expect(read('.github/workflows/release.yml')).not.toMatch(/update-keeps-sessions|update_from/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/update[-_ ]keeps/i)
  })
})

describe('ci.yml: the Update keeps sessions job only reads, installs what is published, runs Playwright once, and keeps its readings', () => {
  it('has read-only permissions, no secret, pinned actions, no expression in a shell line and no step that continues on error', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\./)
    // The one token: the read of the published releases, in its own step, never the spec's or the app's.
    const withToken = job.steps.filter((s) => /github\.token|GITHUB_TOKEN|GH_TOKEN/.test(JSON.stringify(s)))
    expect(withToken.map((s) => s.name)).toEqual(['Read what is published and check the pins'])
    expect(job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))?.with).toEqual({ 'persist-credentials': false })
    for (const u of job.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) {
      expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
      expect(s['continue-on-error'], String(s.name ?? s.uses)).toBeUndefined()
    }
    expect(job['continue-on-error']).toBeUndefined()
    expect(JSON.stringify(job.env)).toContain('${{ inputs.update_from }}')
  })

  it('checks and installs the old version before the CLIs, then runs the spec, in that order', () => {
    const order = ['Install dependencies', 'Read what is published and check the pins', 'Get the old installer', 'Install the old version', 'Install Codex', 'Install Claude Code', 'Run the update check', 'Fail a run Playwright retried', 'Upload the readings']
    const at = order.map((n) => names().findIndex((x) => x.startsWith(n)))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(step('Get the old installer').run).toContain('node scripts/perf/ci-measure.cjs get --build "$FROM"')
    expect(step('Install the old version').run).toContain('node scripts/perf/ci-measure.cjs install --build "$FROM"')
    expect(step('Read what is published').run).toContain('update-target.cjs expect --from "$FROM"')
    expect(step('Read what is published').run).toContain('update-target.cjs checksums --version "$FROM"')
  })

  it('never names a version the app must arrive at', () => {
    expect(JSON.stringify(job)).not.toMatch(/2\.1\.3-(beta|rc)\.\d/)
  })

  it('runs the one spec with retries off and one worker, fails a retried or flaky run, and uploads the readings even when a step failed', () => {
    const run = step('Run the update check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(step('Fail a run Playwright retried').env?.REPORT)
    expect(step('Fail a run Playwright retried').if).toBe('${{ !cancelled() }}')
    const upload = step('Upload the readings')
    expect(upload.if).toBe('always()')
    expect(upload.with?.path).toBe(run.env?.UKS_OUT)
  })

  it('hands the spec the installer the app will download, read with the version, and the spec writes no name of its own', () => {
    expect(step('Run the update check').env?.UKS_INSTALLER).toBe('${{ steps.published.outputs.installer }}')
    const spec = read(SPEC)
    expect(spec).toContain('process.env.UKS_INSTALLER')
    expect(spec).not.toMatch(/AI[ -](Code|Dev)[ -]Conductor/)
  })

  it('the spec refuses every machine but a GitHub-hosted runner, as it drives an installed app in the runner\'s own profile', () => {
    const spec = read(SPEC)
    expect(spec).toContain('hostedRunnerRefusal(')
    expect(spec).toMatch(/test\.skip\(\s*REFUSED !== null/)
    expect(spec).not.toMatch(/electron\.launch\(/)
  })

  it('the spec checks the old app is the version named, and that each approved command wrote its file', () => {
    const spec = read(SPEC)
    expect(spec).toMatch(/if \(oldVersion !== FROM\) fault\(/)
    for (const file of ['uks-asked-1.txt', 'uks-asked-2.txt']) expect(spec, file).toMatch(new RegExp(`existsSync\\(path\\.join\\(projectOf\\(root, [A-Za-z_]+\\), '${file.replace('.', '\\.')}'\\)\\)`))
  })
})
