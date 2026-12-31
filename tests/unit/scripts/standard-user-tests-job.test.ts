/**
 * standard-user-tests.yml runs the four cases that need a Windows user who is
 * not an administrator. Held here: its judge fails when any of the four did not
 * run and pass; the four names are still the names in their files; and the
 * workflow starts where ci.yml starts its full run, reads only, and runs the
 * scripts that make the user, run exactly the two files and judge the report.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { judge, CASES, FILES } from '../../integration/standard-user-cases.mjs'

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')

type Step = { name?: string; if?: unknown; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; shell?: string; 'continue-on-error'?: unknown }
type Job = { if?: unknown; steps: Step[]; 'runs-on'?: string; 'continue-on-error'?: unknown; permissions?: unknown; strategy?: unknown }
type Workflow = { on: Record<string, any>; jobs: Record<string, Job>; concurrency?: { group: string; 'cancel-in-progress': unknown }; permissions?: Record<string, string> }
const load = (p: string) => yaml.load(read(p)) as Workflow

const FILE = '.github/workflows/standard-user-tests.yml'
const workflow = load(FILE)
const ci = load('.github/workflows/ci.yml')
const job = workflow.jobs['standard-user-tests']

interface Case { title: string; status: string; failureMessages?: string[] }
/** A report as vitest writes it, every case of the four passed, with what `change` makes of each file's cases. */
function report(change: (file: string, cases: Case[]) => Case[] = (_f, c) => c, success = true) {
  return {
    success,
    testResults: FILES.map((file) => ({
      name: `C:\\work\\checkout\\${file.replace(/\//g, '\\')}`,
      status: 'passed',
      assertionResults: change(file, [
        ...CASES.filter((c) => c.file === file).map((c) => ({ title: c.name, status: 'passed' })),
        { title: 'a case that needs an administrator', status: 'skipped' },
      ]),
    })),
  }
}
const faultsOf = (r: unknown) => judge(r).faults.join('\n')

describe('the judge of the four cases', () => {
  it('passes a report in which all four ran and passed, and names them and what else was skipped', () => {
    const got = judge(report())
    expect(got.faults).toEqual([])
    expect(got.ran).toEqual(CASES.map((c) => c.name))
    expect(got.skipped).toEqual(['a case that needs an administrator', 'a case that needs an administrator'])
  })

  it('fails when any one of the four is skipped, pending, failed, gone or there twice', () => {
    for (const k of CASES) {
      const one = (status: string) => report((_f, cases) => cases.map((c) => (c.title === k.name ? { ...c, status, failureMessages: ['expected true\n  at x'] } : c)))
      expect(faultsOf(one('skipped')), k.name).toContain(`still skipped: ${k.name}`)
      expect(faultsOf(one('pending'))).toContain(`still pending: ${k.name}`)
      expect(faultsOf(one('failed'))).toContain(`failed: ${k.name}: expected true`)
      expect(faultsOf(report((_f, cases) => cases.filter((c) => c.title !== k.name)))).toContain(`not in the run (0): ${k.name}`)
      expect(faultsOf(report((_f, cases) => cases.flatMap((c) => (c.title === k.name ? [c, c] : [c]))))).toContain(`not in the run once (2): ${k.name}`)
    }
  })

  it('fails another failed case, a file that failed outside its cases, a file missing or added, and no report', () => {
    expect(faultsOf(report((_f, cases) => [...cases, { title: 'another', status: 'failed', failureMessages: ['boom'] }]))).toContain('failed: another: boom')
    const outside = report()
    outside.testResults[0] = { ...outside.testResults[0], status: 'failed' }
    expect(faultsOf(outside)).toContain('failed outside its cases')
    expect(faultsOf({ success: true, testResults: report().testResults.slice(1) })).toContain(`${FILES[0]} is in the report 0 times`)
    expect(faultsOf({ success: true, testResults: [...report().testResults, { name: '/x/tests/unit/other.test.ts', assertionResults: [] }] })).toContain('another file ran')
    expect(faultsOf(report((_f, c) => c, false))).toContain('did not succeed')
    expect(faultsOf(null)).toContain('no report')
    expect(faultsOf({})).toContain('no report')
  })

  it('names four cases, each as its own file has it', () => {
    expect(CASES.length).toBe(4)
    expect(new Set(CASES.map((c) => c.name)).size).toBe(4)
    for (const k of CASES) {
      expect(FILES).toContain(k.file)
      const source = read(k.file).replace(/\\'/g, "'")
      expect(source.split(`'${k.name}'`).length + source.split(`"${k.name}"`).length, k.name).toBe(3)
    }
  })
})

const event = (event_name: 'push' | 'workflow_dispatch'): GhaContext => ({ github: { event_name, run_id: 7001, run_attempt: 1, event: {} }, inputs: {} })
const pr = (action: string, labels: string[], label?: string): GhaContext => ({
  github: { event_name: 'pull_request', run_id: 5001, run_attempt: 1, event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: labels.map((name) => ({ name })) } } },
  inputs: {},
})
const EVENTS: GhaContext[] = [
  event('push'), event('workflow_dispatch'),
  ...['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled', 'edited'].flatMap((a) => [[], ['ci-run']].flatMap((labels) => [undefined, 'ci-run', 'other'].map((l) => pr(a, labels, l)))),
]

describe('how standard-user-tests.yml starts and runs', () => {
  it("starts on a pull request as ci.yml does, by hand, and on its own probe branch, its job on ci.yml's Test condition", () => {
    expect(workflow.on.pull_request).toEqual(ci.on.pull_request)
    expect(workflow.on.push).toEqual({ branches: ['probe/standard-user-tests'] })
    expect(Object.keys(workflow.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch'])
    for (const ctx of EVENTS) {
      const eventName = (ctx.github as { event_name: string }).event_name
      expect(evalIf(job.if, ctx)).toBe(eventName === 'pull_request' ? evalIf(ci.jobs.test.if, ctx) : true)
      expect(String(evalValue(workflow.concurrency!.group, ctx))).toBe(String(evalValue(ci.concurrency!.group, ctx)).replace(/^ci-/, 'standard-user-tests-'))
      expect(evalIf(workflow.concurrency!['cancel-in-progress'], ctx)).toBe(evalIf(ci.concurrency!['cancel-in-progress'], ctx))
    }
  })

  it('is one Windows job that reads only, holds no secret, pins its actions as ci.yml does and forgives nothing', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['standard-user-tests'])
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(job.permissions).toBeUndefined()
    expect(job['runs-on']).toBe('windows-2025')
    expect(job['continue-on-error']).toBeUndefined()
    expect(read(FILE)).not.toContain('secrets.')
    const pinned = new Set(Object.values(ci.jobs).flatMap((j) => (j.steps ?? []).map((s) => s.uses ?? '')).filter((u) => /@[0-9a-f]{40}$/.test(u)))
    const uses = job.steps.map((s) => s.uses).filter((u): u is string => !!u)
    expect(uses.length).toBe(3)
    for (const u of uses) expect([...pinned], u).toContain(u)
    expect(job.steps[0].with).toEqual({ 'persist-credentials': false })
    for (const s of job.steps) {
      expect(s['continue-on-error'], s.name).toBeUndefined()
      expect(String(s.run ?? ''), s.name).not.toContain('${{')
    }
  })

  it('runs the script that makes the user, then judges the report whatever that step ended with', () => {
    const run = job.steps.findIndex((s) => s.run?.includes('standard-user-run.ps1'))
    const judged = job.steps.findIndex((s) => s.run?.includes('standard-user-cases.mjs'))
    expect(run).toBeGreaterThan(0)
    expect(judged).toBe(run + 1)
    expect(job.steps[run].if).toBeUndefined()
    expect(job.steps[judged].if).toBe('${{ !cancelled() }}')
    expect(job.steps[judged].run).toBe('node tests/integration/standard-user-cases.mjs "$OUT/report.json"')
  })

  it('the user is checked from its own token, runs exactly the two files with the default config, and is removed', () => {
    const inner = read('tests/integration/standard-user-inner.ps1')
    const line = inner.split('\n').find((l) => l.includes('vitest.mjs run'))!
    expect(line).toContain(`vitest.mjs run ${FILES.join(' ')} --reporter=default --reporter=json`)
    expect(line).not.toContain('--config')
    expect(inner).toContain("$_.SID -eq 'S-1-5-32-544'")
    expect(inner).toContain('if ($inRole -or $held) { throw')
    const outer = read('tests/integration/standard-user-run.ps1')
    expect(outer).toContain("if ($env:GITHUB_ACTIONS -ne 'true') { throw")
    expect(outer).toMatch(/finally \{\n\s*Remove-LocalUser -Name \$user/)
    // The password is made in the run and never written out.
    expect(outer).toContain('RandomNumberGenerator]::Fill')
    for (const l of outer.split('\n').filter((x) => /Write-(Output|Host)|Set-Content|Out-File|add-mask/i.test(x))) expect(l).not.toMatch(/\$password|\$random/)
  })
})
