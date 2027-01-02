import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Askpass on an older ssh job of ci.yml (2.1.3-beta.39, lane LEG39, PR 5):
 * the probe of the older askpass rule on a real OpenSSH older than 8.4
 * (scripts/ci/askpass-older-ssh-probe.sh). Like the Remote helper e2e job it
 * is section evidence: it starts ONLY on a dispatch that names
 * `remote_helper_e2e`, is none of the checks a pull request or the release
 * gate waits for, only reads, and pins its actions by commit. The script's
 * cases are what the dispatch shows; this file holds the job's shape and the
 * script's cases by name, so a case cannot be dropped unseen.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; uses?: string; run?: string; shell?: string; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; steps: Step[]; permissions?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, { type?: string }> } }; jobs: Record<string, Job> }
const job = ci.jobs['askpass-older-ssh']
const SCRIPT = 'scripts/ci/askpass-older-ssh-probe.sh'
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

describe('ci.yml: the Askpass on an older ssh job starts only on a dispatch that names remote_helper_e2e', () => {
  it('exists, on a Linux runner, with a time limit', () => {
    expect(job, 'ci.yml has no `askpass-older-ssh` job').toBeDefined()
    expect(job['runs-on']).toBe('ubuntu-latest')
    expect(job['timeout-minutes']).toBeGreaterThan(0)
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(evalIf(job.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(job.if, push()), 'push').toBe(false)
  })

  it('starts on a dispatch with remote_helper_e2e set, and on no other dispatch', () => {
    expect(evalIf(job.if, dispatch({ remote_helper_e2e: true }))).toBe(true)
    expect(evalIf(job.if, dispatch({ remote_helper_e2e: false }))).toBe(false)
    expect(evalIf(job.if, dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'remote_helper_e2e')
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(evalIf(job.if, dispatch(all))).toBe(false)
    expect(evalIf(job.if, dispatch({ ...all, remote_helper_e2e: true }))).toBe(true)
  })

  it('is none of the required checks, not a Test job, not needed by any job, and not in release.yml or the release gate', () => {
    const name = String(job.name)
    expect(REQUIRED_CHECKS).not.toContain(name)
    expect(TEST_JOB_RE.test(name)).toBe(false)
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('askpass-older-ssh'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    expect(read('.github/workflows/release.yml')).not.toMatch(/askpass-older-ssh/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/askpass-older-ssh/)
  })
})

describe('ci.yml: the Askpass on an older ssh job only reads, and runs the probe script', () => {
  it('has read-only permissions, no secret anywhere, and a checkout that leaves no token on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
  })

  it('pins every action by commit and reads no expression in a shell line', () => {
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBeGreaterThanOrEqual(2)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of job.steps) if (s.run) expect(s.run, String(s.name)).not.toContain('${{')
  })

  it('runs the one script, in bash', () => {
    const run = job.steps.filter((s) => s.run)
    expect(run).toHaveLength(1)
    expect(run[0].shell).toBe('bash')
    expect(run[0].run).toBe(`bash ${SCRIPT}`)
  })
})

describe('the probe script: its five cases, each by name, and what makes it safe to run', () => {
  const script = read(SCRIPT)

  it('stops on any error and unset variable, and cleans up whatever happens', () => {
    expect(script).toContain('set -euo pipefail')
    expect(script).toMatch(/trap cleanup EXIT/)
  })

  it('probes an ssh older than 8.4: case A fails the run when the container\'s ssh is not', () => {
    expect(script).toContain('FROM ubuntu:20.04')
    expect(script).toMatch(/A: the container's ssh is OpenSSH .* not older than 8\.4/)
  })

  it('runs B (no terminal, DISPLAY set: signs in, the askpass run once), C (no DISPLAY: it does not) and D (a terminal: it does not), and each must hold', () => {
    expect(script).toMatch(/-e DISPLAY=\S+/)
    expect(script).toContain('B: the older ssh did not run the askpass once and sign in with no terminal and DISPLAY set')
    expect(script).toContain('C: the control signed in, or ran the askpass, with no DISPLAY')
    expect(script).toContain('D: the control signed in, or ran the askpass, with a terminal attached')
    // The terminal case really attaches one.
    expect(script).toMatch(/docker run -t /)
  })

  it('runs E: a child Node starts with detached: true has no controlling terminal, one started without it has', () => {
    expect(script).toContain("{ detached: true }")
    expect(script).toContain('E-RESULT attached=TTY detached=NOTTY')
    expect(script).toMatch(/script -qec/)
  })

  it('answers ssh\'s own password prompt only, and the password is masked, in a file, and in no argument, variable or log line', () => {
    expect(script).toContain("*\"'s password: \"*) exec cat /probe/password")
    expect(script).toContain('echo "::add-mask::$PW"')
    expect(script).toMatch(/printf '%s' "\$PW" > "\$D\/password"/)
    expect(script).toContain('unset PW')
    // Nothing prints the password file, and the askpass logs the prompt (never the answer).
    expect(script).not.toMatch(/cat\s+"?\$D\/password/)
    expect(script).not.toMatch(/echo\s+"?\$PW|printf[^\n]*\$PW[^\n]*>&?2/)
  })

  it('uses a throwaway account and a loopback sshd on a port of its own, and no host of anyone\'s', () => {
    expect(script).toContain('USER_NAME=aicc-probe')
    expect(script).toContain('ListenAddress 127.0.0.1')
    expect(script).toContain('AllowUsers $USER_NAME')
    expect(script).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b(?<!127\.0\.0\.1)/)
  })
})
