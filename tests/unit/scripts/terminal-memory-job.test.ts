import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Terminal memory (os) job of ci.yml (2.1.3-beta.43, lane MEM43, #848): the
 * built app with full terminals widened and narrowed, the window's typed-array
 * bytes judged, and what the graphics process holds across tab changes. It is
 * evidence for a change, not a check a pull request or the
 * release waits for, so it must start ONLY on a dispatch that names it, run
 * with retries off (a retried or flaky test fails the job) and keep its
 * readings. Its condition is EVALUATED here for each event, as
 * snap-e2e-job.test.ts does.
 *
 * Not checked here: what the spec measures (the dispatch shows it) and the
 * steps' shell beyond the flags they pass.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; env?: Record<string, unknown>; steps: Step[]; strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['terminal-memory']
const SPEC = 'tests/e2e/terminal-memory.spec.ts'
/** What the graphics process holds across tab changes, in the same job (#848). */
const GRAPHICS = 'tests/e2e/terminal-graphics.spec.ts'
const OSES = ['windows-2025', 'macos-15']

/** The checks the branch rulesets require (as in ci-cadence.test.ts). */
const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const runs = (ctx: GhaContext) => {
  expect(job, 'ci.yml has no `terminal-memory` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const names = () => job.steps.map((s) => String(s.name ?? s.uses))

describe('ci.yml: the Terminal memory job runs only on a dispatch that names it', () => {
  it('exists once, on windows-2025 and macos-15, both run whatever the other one does', () => {
    expect(job, 'ci.yml has no `terminal-memory` job').toBeDefined()
    expect(job.strategy?.matrix).toEqual({ os: OSES })
    expect(job.strategy?.['fail-fast']).toBe(false)
    expect(OSES.map((os) => String(evalValue(job.name, { matrix: { os } })))).toEqual(['Terminal memory (windows-2025)', 'Terminal memory (macos-15)'])
    expect(OSES.map((os) => String(evalValue(job['runs-on'], { matrix: { os } })))).toEqual(OSES)
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Terminal memory')).map(([id]) => id)).toEqual(['terminal-memory'])
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push()), 'push').toBe(false)
  })

  it('starts on a dispatch with terminal_memory set, and on no other dispatch', () => {
    expect(runs(dispatch({ terminal_memory: true }))).toBe(true)
    expect(runs(dispatch({ terminal_memory: false }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'terminal_memory')
    expect(others.length, 'the other inputs are read from the workflow').toBeGreaterThan(2)
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(runs(dispatch(all))).toBe(false)
    expect(runs(dispatch({ ...all, terminal_memory: true }))).toBe(true)
  })

  it('is named by one boolean dispatch input that is off unless set, within the 25 a workflow may have', () => {
    const input = ci.on.workflow_dispatch.inputs.terminal_memory
    expect(input, 'no terminal_memory dispatch input').toBeDefined()
    expect(input.type).toBe('boolean')
    expect(input.default).toBe(false)
    expect(input.required).toBe(false)
    expect(Object.keys(ci.on.workflow_dispatch.inputs).length).toBeLessThanOrEqual(25)
  })

  it('is none of the required checks, not a Test job, not needed by any job, and not in release.yml or the release gate', () => {
    for (const os of OSES) {
      const name = String(evalValue(job.name, { matrix: { os } }))
      expect(REQUIRED_CHECKS).not.toContain(name)
      expect(name.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(name)).toBe(false)
    }
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('terminal-memory'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    expect(read('.github/workflows/release.yml')).not.toMatch(/terminal[-_]memory/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/terminal[-_ ]memory/i)
  })
})

describe('ci.yml: the Terminal memory job only reads, runs Playwright once per test, and keeps its readings', () => {
  it('has read-only permissions, no secret anywhere, and a checkout that leaves no token on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
  })

  it('pins every action by commit, reads no expression in a shell line, and has no step that continues on error', () => {
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBeGreaterThanOrEqual(4)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    for (const s of job.steps) expect(s['continue-on-error'], String(s.name ?? s.uses)).toBeUndefined()
    expect(JSON.stringify(job.env ?? {})).not.toContain('runner.')
  })

  it('sets the Windows screen to 1920 x 1080 and fails the job when it is not', () => {
    const screen = step('Set the screen to 1920 x 1080')
    expect(String(screen.if)).toBe("runner.os == 'Windows'")
    expect(screen.shell).toBe('pwsh')
    expect(String(screen.run)).toContain('Set-DisplayResolution -Width 1920 -Height 1080 -Force')
    expect(String(screen.run)).toMatch(/if \(\$bounds\.Width -ne 1920 -or \$bounds\.Height -ne 1080\) \{ throw/)
  })

  it('rebuilds the native modules on macOS only, the close-on-exec line first, and builds the app before the check', () => {
    expect(step('Install dependencies').run).toBe('npm ci --ignore-scripts')
    expect(step('Install Electron binary').run).toBe('node node_modules/electron/install.js')
    const rebuild = step('Rebuild native modules')
    expect(String(rebuild.if)).toBe("runner.os == 'macOS'")
    expect(String(rebuild.run).split('\n')[0]).toBe('node scripts/node-pty-close-on-exec.mjs')
    expect(step('Build the app').run).toBe('npm run build')
    const order = ['Install dependencies', 'Install Electron binary', 'Rebuild native modules', 'Build the app', 'Run the terminal memory check', 'Fail a run Playwright retried or reported flaky', 'Upload the readings and the report']
    const at = order.map((n) => names().indexOf(n))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('runs the graphics check in the same step, after the memory check, into the same uploaded folder', () => {
    const cmd = String(step('Run the terminal memory check').run).trim()
    expect(cmd.split(/\s+/).filter((a) => a.endsWith('.spec.ts'))).toEqual([SPEC, GRAPHICS])
    const spec = read(GRAPHICS)
    expect(spec).toContain('MEMORY_E2E_OUT')
    expect(spec).toContain("'graphics-readings.json'")
  })

  it("gives the job more time than the two specs' own limits and about 10 minutes of install and build", () => {
    // Each `test.setTimeout` of a spec, in minutes; a form this does not read fails by the count below.
    const limits = (file: string): number[] => {
      const text = read(file)
      const found = [...text.matchAll(/test\.setTimeout\((?:(\d+) \* )?60_000\)/g)].map((m) => Number(m[1] ?? 1))
      expect(found.length, file).toBe(text.match(/test\.setTimeout\(/g)!.length)
      return found
    }
    const sum = (n: number[]) => n.reduce((a, b) => a + b, 0)
    // The graphics spec sets one limit for its close, one for the test it makes for each count of tabs, and one for
    // the picture of the letter under the cursor.
    const [close, each, letter] = limits(GRAPHICS)
    const tabCounts = read(GRAPHICS).match(/const TAB_COUNTS = \[([^\]]+)\]/)![1].split(',').length
    const specs = sum(limits(SPEC)) + close + each * tabCounts + letter
    expect(job['timeout-minutes']).toBeGreaterThanOrEqual(10 + specs)
  })

  it('runs its specs with retries off and one worker, and fails a retried or flaky run', () => {
    const run = step('Run the terminal memory check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(step('Fail a run Playwright retried').env?.REPORT)
    expect(String(run.env?.MEMORY_E2E_OUT)).toBe('${{ runner.temp }}/terminal-memory')
    const check = step('Fail a run Playwright retried or reported flaky')
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
  })

  it('uploads the readings and the report as terminal-memory-<os> even when a step failed', () => {
    const upload = step('Upload the readings')
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('terminal-memory-${{ matrix.os }}')
    expect(upload.with?.path).toBe(step('Run the terminal memory check').env?.MEMORY_E2E_OUT)
  })
})

describe(`${SPEC}: what it judges`, () => {
  const spec = read(SPEC)

  it('judges the typed-array bytes alone, and fails by name where they are not given', () => {
    expect(spec).toContain("await cdp.send('HeapProfiler.collectGarbage')")
    expect(spec).toContain("if (typeof usage.backingStorageSize !== 'number') {")
    expect(spec).toContain('return usage.backingStorageSize')
  })

  it('takes the lines a terminal keeps from the app\'s own constant', () => {
    expect(spec).toContain("import { TERMINAL_SCROLLBACK_LINES } from '../../src/shared/terminal-scrollback'")
    expect(spec).toContain('MEMORY_E2E_OUT')
  })

  it('waits for what says so, not for a time: the one fixed wait is for a build with no settled mark', () => {
    expect(spec.match(/waitForTimeout\([^)]*\)/g)).toEqual(['waitForTimeout(UNMARKED_WAIT_MS)'])
  })
})
