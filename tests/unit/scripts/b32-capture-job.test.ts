/**
 * ci.yml's two capture steps of plan 2.1.3-beta.32, lane L11 step L11.1, and
 * the driver they run (scripts/ci/b32-capture.cjs): each step runs only on a
 * dispatch that sets b32_capture (default false, so no push or pull request
 * run changes), only on its one leg, as one node command; the driver runs its
 * vitest parts with retries off and a json report of its own, and judges each
 * from that report (partVerdict). Its facts run under a config of their own,
 * so no push or pull request run loads a file of the capture.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { createRequire } from 'module'
import { resolve } from 'path'
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'

interface Step { name?: string; uses?: string; if?: string; run?: string; env?: Record<string, string>; shell?: string }
interface Job { steps: Step[] }
const root = resolve(__dirname, '..', '..', '..')
const ci = yaml.load(readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8')) as { on: { workflow_dispatch: { inputs: Record<string, { type: string; default: unknown }> } }; jobs: Record<string, Job> }
const req = createRequire(__filename)
const cap = req('../../../scripts/ci/b32-capture.cjs') as {
  partVerdict: (r: unknown) => { ok: boolean; why: string }
  partArgs: (args: string[], report: string) => string[]
}

const LINUX = 'remote-helper-e2e'
/** The conformance job of the second CLI: the one whose step runs the driver's second mode. */
const SECOND = Object.entries(ci.jobs).find(([, j]) => (j.steps ?? []).some((s) => /b32-capture\.cjs second/.test(s.run ?? '')))?.[0] ?? '(none)'
const linuxStep = () => ci.jobs[LINUX].steps.find((s) => /beta\.32 capture run/.test(s.name ?? ''))!
const secondStep = () => ci.jobs[SECOND].steps.find((s) => /beta\.32 capture run/.test(s.name ?? ''))!
const ctx = (inputs: Record<string, unknown>, extra: GhaContext): GhaContext => ({ github: { event_name: 'workflow_dispatch' }, inputs, ...extra })
const names = (job: string) => ci.jobs[job].steps.map((s) => s.name ?? s.uses ?? '')

describe('ci.yml: the beta.32 capture run (plan 2.1.3-beta.32, lane L11 step L11.1)', () => {
  it('has the input b32_capture, a boolean that defaults to false', () => {
    expect(ci.on.workflow_dispatch.inputs.b32_capture).toMatchObject({ type: 'boolean', default: false })
  })

  it('runs its linux step only on the linux-x64 leg of a dispatch that sets b32_capture, also after a red check', () => {
    const s = linuxStep()
    expect(s).toBeDefined()
    const on = (leg: string, inputs: Record<string, unknown>) => evalIf(s.if, ctx(inputs, { matrix: { leg } }))
    expect(on('linux-x64', { b32_capture: true, remote_helper_e2e: true })).toBe(true)
    expect(on('linux-x64', { b32_capture: false, remote_helper_e2e: true })).toBe(false)
    expect(on('linux-x64', { remote_helper_e2e: true })).toBe(false)
    expect(on('linux-x64', {})).toBe(false)
    expect(on('linux-arm64', { b32_capture: true, remote_helper_e2e: true })).toBe(false)
    // gha-expr's cancelled() is false: the condition names it, so a cancelled run skips the step.
    expect(String(s.if).startsWith('${{ !cancelled() && ')).toBe(true)
  })

  it('runs its second step only on the pinned Linux leg of a dispatch that sets b32_capture', () => {
    const s = secondStep()
    expect(s).toBeDefined()
    const on = (os: string, kind: string, inputs: Record<string, unknown>) => evalIf(s.if, ctx(inputs, { matrix: { cli: kind }, runner: { os } }))
    expect(on('Linux', 'pinned', { b32_capture: true })).toBe(true)
    expect(on('Linux', 'pinned', { b32_capture: false })).toBe(false)
    expect(on('Linux', 'pinned', {})).toBe(false)
    for (const [os, kind] of [['Linux', 'minimum'], ['Linux', 'rc'], ['macOS', 'pinned'], ['Windows', 'pinned']]) expect(on(os, kind, { b32_capture: true }), `${os} ${kind}`).toBe(false)
  })

  it('is one node command per step, with no expression in a shell line and no way to pass when it fails', () => {
    const l = linuxStep()
    const s = secondStep()
    expect(String(l.run).trim()).toBe('node scripts/ci/b32-capture.cjs claude "$B32_CAPTURE_DIR"')
    expect(String(s.run).trim().split('\n').at(-1)).toBe('node scripts/ci/b32-capture.cjs second "$B32_CAPTURE_DIR"')
    for (const step of [l, s]) {
      expect(String(step.run)).not.toContain('${{')
      expect(String(step.run)).not.toMatch(/\bset \+e\b|\|\||\|\s*true\b|--passWithNoTests/)
      expect(String(step.run)).not.toMatch(/\bvitest\b/)
      expect(step.shell).toBe('bash')
      expect(step).not.toHaveProperty('continue-on-error')
    }
    expect(l.env?.B32_CAPTURE_SIGN_IN).toBe('1')
    expect(l.env?.B32_CAPTURE_DIR).toBe('${{ runner.temp }}/remote-helper-e2e/b32-capture')
    expect(s.env?.B32_CAPTURE_DIR).toBe(`\${{ runner.temp }}/${SECOND}/b32-capture`)
    expect(s.env?.B32_CAPTURE_ARGS).toBe('[]')
  })

  it('writes under the folder each job uploads, and sits where no check of either job is moved', () => {
    const ln = names(LINUX)
    const at = ln.indexOf(String(linuxStep().name))
    expect(ln[at - 1]).toBe('Fail the extra arguments check when no test ran, or one did not pass')
    expect(ln[at + 1]).toBe('Provision a password sshd beside it (planning #487)')
    const sn = names(SECOND)
    const st = sn.indexOf(String(secondStep().name))
    expect(sn[st - 1]).toBe('Flag-drift suite against this install')
    expect(sn[st + 1]).toMatch(/^No run of the CLI touched the runner's own \w+ home$/)
    expect(SECOND).toMatch(/-conformance$/)
  })
})

describe('the driver\'s vitest parts (scripts/ci/b32-capture.cjs)', () => {
  it('runs the facts under a config of their own, so no push or pull request run loads a file of the capture', () => {
    // The unit config takes every *.test.ts under tests/integration: no file of the capture may end so.
    expect(readFileSync(resolve(root, 'vitest.config.ts'), 'utf8')).toContain("'tests/integration/**/*.test.ts'")
    const files = readdirSync(resolve(root, 'tests/integration')).filter((f) => f.startsWith('b32-capture-'))
    expect(files.filter((f) => f.endsWith('.test.ts'))).toEqual([])
    expect(files).toEqual(expect.arrayContaining(['b32-capture-facts.capture.ts', 'b32-capture-sign-in.capture.ts']))
    expect(readFileSync(resolve(root, 'scripts/ci/b32-capture-facts.vitest.config.ts'), 'utf8')).toContain("include: ['tests/integration/b32-capture-facts.capture.ts']")
    const src = readFileSync(resolve(root, 'scripts/ci/b32-capture.cjs'), 'utf8')
    expect(src).toContain("const FACTS_CONFIG = 'scripts/ci/b32-capture-facts.vitest.config.ts';")
    expect(src).toContain("vitestPart('facts', ['--config', FACTS_CONFIG]")
  })

  it('runs each part with retries off and a json report of its own', () => {
    expect(cap.partArgs(['tests/x.test.ts'], '/o/vitest-b32-facts.json')).toEqual(['tests/x.test.ts', '--retry=0', '--reporter=default', '--reporter=json', '--outputFile.json=/o/vitest-b32-facts.json'])
    const src = readFileSync(resolve(root, 'scripts/ci/b32-capture.cjs'), 'utf8')
    expect(src).toContain("path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...partArgs(args, report)")
  })

  it('judges a part from its report: a pass needs a test passed, none failed and none retried; a skipped fact is not a pass', () => {
    const file = (retry = 0) => ({ assertionResults: [{ status: 'passed', retryCount: retry }] })
    expect(cap.partVerdict({ numPassedTests: 3, numFailedTests: 0, numPendingTests: 0, testResults: [file()] })).toEqual({ ok: true, why: '3 passed' })
    expect(cap.partVerdict({ numPassedTests: 2, numFailedTests: 0, numPendingTests: 4, testResults: [file()] })).toEqual({ ok: true, why: '2 passed, 4 skipped' })
    expect(cap.partVerdict({ numPassedTests: 2, numFailedTests: 1, testResults: [file()] }).ok).toBe(false)
    expect(cap.partVerdict({ numPassedTests: 2, numFailedTests: 0, testResults: [file(1)] })).toEqual({ ok: false, why: '1 test(s) were retried' })
    expect(cap.partVerdict({ numPassedTests: 0, numFailedTests: 0, numPendingTests: 6, testResults: [] })).toEqual({ ok: false, why: 'no test passed (6 skipped)' })
    expect(cap.partVerdict({})).toEqual({ ok: false, why: 'no test ran' })
    expect(cap.partVerdict(null)).toEqual({ ok: false, why: 'no test ran' })
  })
})
