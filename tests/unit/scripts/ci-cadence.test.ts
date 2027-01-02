import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalExpr, evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { testedTreeStep, CI_WORKFLOW_PATH, REUSE_PR_BASES } from '../../../scripts/ci/reuse-green-ci.mjs'
import { main as gateMain, GATE_LABELS } from '../../../scripts/ci/desktop-gate.mjs'
import { main as partsMain } from '../../../scripts/ci/all-parts-passed.mjs'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The fast beta cadence (ADR-028), as the workflows carry it out. The
 * conditions are EVALUATED here against the events GitHub sends, not matched
 * as text: what matters is which runs start, which are cancelled and which
 * checks report, and a condition can read right and do the wrong thing.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; shell?: string; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: string | string[]; steps: Step[]; permissions?: Record<string, string>; outputs?: Record<string, string>; strategy?: { matrix: Record<string, unknown>; 'fail-fast'?: boolean }; 'runs-on'?: string; 'continue-on-error'?: unknown; concurrency?: unknown; 'timeout-minutes'?: number }
type Workflow = { on: Record<string, any>; jobs: Record<string, Job>; concurrency?: { group: string; 'cancel-in-progress': unknown }; permissions?: Record<string, string> }
const load = (p: string) => yaml.load(read(p)) as Workflow

const ci = load('.github/workflows/ci.yml')
const release = load('.github/workflows/release.yml')

/** What the Test jobs add to `npx vitest run`: reporters and nothing else (the
 *  JSON report is kept for scripts/wp1/skip-ledger.mjs). No file filter, no -t. */
const TEST_JOB_REPORTERS = '--reporter=default --reporter=github-actions --reporter=json --outputFile.json=${{ runner.temp }}/vitest-unit.json'

/** The checks the three branch rulesets require (protect-beta, protect-main,
 *  protect-release-lines), as read on 2026-11-14. Rulesets are not in the
 *  repository, so the names are held here: a job renamed away from one of
 *  them would leave every PR waiting on a check that never reports. */
const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']

/** The events that start the macOS and Linux Test jobs, and Test (windows-2025) with them: a push to main, and a pull request
 *  labelled ci-run (not for another label change or a text edit). Held as text so a change to it is seen: the Windows jobs
 *  carry the same condition as their own copy, and the parts add a dispatch of their own to it (windows_tests). */
const PUSH_AND_PR_IF = "github.event_name == 'push' || (contains(github.event.pull_request.labels.*.name, 'ci-run') && github.event.action != 'unlabeled' && (github.event.action != 'labeled' || github.event.label.name == 'ci-run') && (github.event.action != 'edited' || github.event.changes.base.ref.from != ''))"

// ── The events ──────────────────────────────────────────────────────
/** `base` is the PR's base branch now; `changes` is what an `edited` event
 *  says changed (GitHub sends `changes.base.ref.from` only when the base did). */
/** `attempt` is the run attempt: 1 for the run an event starts, 2 and up when
 *  that run is started again by hand. A re-run replays the event it began with. */
type PrOpts = { labels?: string[]; label?: string; number?: number; runId?: number; base?: string | null; changes?: Record<string, unknown>; attempt?: number | string }
const pr = (action: string, { labels = [], label, number = 12, runId = 5001, base = 'beta', changes, attempt = 1 }: PrOpts = {}): GhaContext => ({
  github: {
    event_name: 'pull_request', run_id: runId, run_attempt: attempt, workflow: 'CI', ref: `refs/pull/${number}/merge`, head_ref: 'fix/thing', base_ref: base ?? '',
    event: {
      action, number, ...(label ? { label: { name: label } } : {}), ...(changes ? { changes } : {}),
      pull_request: { number, labels: labels.map((name) => ({ name })), ...(base === null ? {} : { base: { ref: base } }) },
    },
  },
  inputs: {},
})
/** The two kinds of `edited` event: the base branch was changed, or only text was. */
const retargeted = (from: string, opts: PrOpts = {}) => pr('edited', { ...opts, changes: { base: { ref: { from }, sha: { from: 'a'.repeat(40) } } } })
const textEdited = (opts: PrOpts = {}) => pr('edited', { ...opts, changes: { title: { from: 'old title' }, body: { from: 'old text' } } })
const push = (runId = 7001, ref = 'refs/heads/main', attempt: number | string = 1): GhaContext => ({ github: { event_name: 'push', run_id: runId, run_attempt: attempt, workflow: 'CI', ref, head_ref: '', event: {} }, inputs: {} })
const dispatch = (runId = 9001, attempt: number | string = 1): GhaContext => ({ github: { event_name: 'workflow_dispatch', run_id: runId, run_attempt: attempt, workflow: 'CI', ref: 'refs/heads/beta', head_ref: '', event: {} }, inputs: { helper: false, codex_rc_version: '', conformance_prove_red: false } })

const group = (ctx: GhaContext) => String(evalValue(ci.concurrency!.group, ctx))
const cancels = (ctx: GhaContext) => evalIf(ci.concurrency!['cancel-in-progress'], ctx)
const runs = (job: string, ctx: GhaContext) => evalIf(ci.jobs[job].if, ctx)

describe('the expression evaluator the workflow tests stand on', () => {
  it('reads GitHub expressions as GitHub does: precedence, operand values, loose and case-blind comparison, the .* filter', () => {
    const ctx: GhaContext = { github: { event_name: 'pull_request', event: { pull_request: { labels: [{ name: 'ci-run' }, { name: 'Bug' }] } } }, inputs: { on: true }, steps: { a: { outputs: { v: 'true' } } } }
    expect(evalExpr("true || false && false", ctx)).toBe(true)
    expect(evalExpr("(true || false) && false", ctx)).toBe(false)
    expect(evalExpr("false && 'x' || 'y'", ctx)).toBe('y')
    expect(evalExpr("true && 'x' || 'y'", ctx)).toBe('x')
    expect(evalExpr("github.event_name == 'PULL_REQUEST'", ctx)).toBe(true)
    expect(evalExpr("github.event_name != 'push'", ctx)).toBe(true)
    expect(evalExpr("contains(github.event.pull_request.labels.*.name, 'ci-run')", ctx)).toBe(true)
    expect(evalExpr("contains(github.event.pull_request.labels.*.name, 'bug')", ctx)).toBe(true)
    expect(evalExpr("contains(github.event.pull_request.labels.*.name, 'ci')", ctx)).toBe(false)
    expect(evalExpr("contains('release/v1', 'RELEASE/')", ctx)).toBe(true)
    expect(evalExpr("github.event.label.name == 'ci-run'", ctx)).toBe(false)
    expect(evalExpr("github.event.label.name", ctx)).toBe(null)
    expect(evalExpr("steps.a.outputs.v != 'false'", ctx)).toBe(true)
    expect(evalExpr("steps.missing.outputs.v != 'false'", ctx)).toBe(true)
    expect(evalExpr("steps.missing.outputs.v == ''", ctx)).toBe(true)
    expect(evalExpr("!inputs.on", ctx)).toBe(false)
    expect(evalExpr("format('a-{0}-{1}', 7, 'b')", ctx)).toBe('a-7-b')
    expect(JSON.parse(String(evalExpr("toJSON(steps)", ctx)))).toEqual({ a: { outputs: { v: 'true' } } })
    expect(evalExpr("startsWith('release/x', 'release/') && !cancelled()", ctx)).toBe(true)
    expect(evalExpr("'it''s'", ctx)).toBe("it's")
    expect(evalValue("${{ inputs.on && 'yes' || 'no' }}", ctx)).toBe('yes')
    expect(evalValue("pre-${{ github.event_name }}-post", ctx)).toBe('pre-pull_request-post')
    expect(evalIf("${{ !inputs.on }}", ctx)).toBe(false)
    expect(evalIf(undefined, ctx)).toBe(true)
    expect(() => evalExpr("hashFiles('x')", ctx)).toThrow(/unsupported function/)
    expect(() => evalExpr("nope.x == 1", ctx)).toThrow(/unknown context/)
    expect(() => evalExpr("github.event_name ==", ctx)).toThrow()
  })
})

describe('ci.yml: a newer run supersedes the older one, and only where that is safe', () => {
  it('starts on every PR event the label and base checks need, and on a push to main only', () => {
    expect(ci.on.pull_request.types).toEqual(['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled', 'edited'])
    expect(ci.on.pull_request.branches).toEqual(['main', 'beta', 'release/**'])
    expect(ci.on.push).toEqual({ branches: ['main'] })
    // No workflow-level path filter: a run that never starts never reports, and
    // a required check that never reports blocks the merge.
    for (const ev of ['pull_request', 'push']) for (const k of ['paths', 'paths-ignore']) expect(ci.on[ev][k], `${ev}.${k}`).toBeUndefined()
  })

  it('a push to the same PR cancels the run before it; another PR, a push to main and a dispatch are never cancelled', () => {
    expect(ci.concurrency, 'ci.yml has no concurrency').toBeDefined()
    // The code events of one PR share a group, and that group cancels.
    const code = group(pr('synchronize'))
    expect(code).toBe('ci-pr-12')
    for (const action of ['opened', 'reopened', 'synchronize']) {
      expect(group(pr(action, { labels: ['ci-run'] })), action).toBe(code)
      expect(cancels(pr(action)), action).toBe(true)
    }
    expect(group(pr('synchronize', { runId: 5002 }))).toBe(code)
    expect(group(pr('synchronize', { number: 13 }))).toBe('ci-pr-13')
    // A push (main is the only branch that pushes here) and a dispatch each get
    // a group of their own, so nothing can cancel them and none waits on another.
    expect(group(push(7001))).toBe('ci-run-7001')
    expect(group(push(7002))).toBe('ci-run-7002')
    expect(cancels(push())).toBe(false)
    expect(group(dispatch(9001))).toBe('ci-run-9001')
    expect(cancels(dispatch())).toBe(false)
    for (const ref of ['refs/heads/main', 'refs/heads/beta', 'refs/heads/release/v2.1.3']) expect(cancels(push(7003, ref)), ref).toBe(false)
  })

  it('a label change never cancels the tests of the same PR: it runs in a group of its own, except the ci-run label that asks for them', () => {
    const code = group(pr('synchronize', { labels: ['ci-run'] }))
    const labels = 'ci-pr-12-labels'
    expect(group(pr('labeled', { labels: ['ci-run', 'desktop-tested'], label: 'desktop-tested' }))).toBe(labels)
    expect(group(pr('labeled', { labels: ['ci-run', 'runtime-validated'], label: 'runtime-validated' }))).toBe(labels)
    expect(group(pr('unlabeled', { labels: ['ci-run'], label: 'desktop-tested' }))).toBe(labels)
    expect(group(pr('unlabeled', { labels: [], label: 'ci-run' }))).toBe(labels)
    expect(labels).not.toBe(code)
    // Adding ci-run asks for a test run: it joins the code group and replaces the run in it.
    expect(group(pr('labeled', { labels: ['ci-run'], label: 'ci-run' }))).toBe(code)
    // Label runs of another PR are apart too.
    expect(group(pr('labeled', { labels: ['x'], label: 'x', number: 13 }))).toBe('ci-pr-13-labels')
  })

  it('an edit of the title or description never cancels the tests either; a change of base branch is a code event and does', () => {
    const code = group(pr('synchronize', { labels: ['ci-run'] }))
    expect(group(textEdited({ labels: ['ci-run'] }))).toBe('ci-pr-12-labels')
    expect(group(pr('edited', { labels: ['ci-run'] }))).toBe('ci-pr-12-labels')
    expect(group(pr('edited', { labels: ['ci-run'], changes: {} }))).toBe('ci-pr-12-labels')
    expect(group(textEdited({ number: 13 }))).toBe('ci-pr-13-labels')
    // The merge under test changed: the run on the old base is superseded.
    expect(group(retargeted('beta', { labels: ['ci-run'], base: 'main' }))).toBe(code)
    expect(group(retargeted('main', { base: 'beta' }))).toBe(code)
    expect(cancels(retargeted('beta', { base: 'main' }))).toBe(true)
  })

  it('a run started again by hand never joins the group of its PR, so it cannot cancel the run on the current head', () => {
    // GitHub evaluates the group of a re-run from the event the run began
    // with: an old run of PR 12 would come out as ci-pr-12 and, with
    // cancel-in-progress, stop the matrix running on the PR's newest commit.
    const live = [group(pr('synchronize', { labels: ['ci-run'] })), group(pr('labeled', { labels: ['ci-run', 'in-beta'], label: 'in-beta' }))]
    expect(live).toEqual(['ci-pr-12', 'ci-pr-12-labels'])
    const events: [string, PrOpts][] = [
      ['opened', {}], ['synchronize', { labels: ['ci-run'] }], ['reopened', {}],
      ['labeled', { labels: ['ci-run'], label: 'ci-run' }], ['labeled', { labels: ['ci-run', 'in-beta'], label: 'in-beta' }], ['unlabeled', { label: 'ci-run' }],
      ['edited', { changes: { title: { from: 'old' } } }], ['edited', { changes: { base: { ref: { from: 'beta' } } }, base: 'main' }],
    ]
    for (const [action, opts] of events) {
      // The context carries the attempt as a number or as text; both are read.
      for (const attempt of [2, 3, '2', '10']) {
        const g = group(pr(action, { ...opts, runId: 4000, attempt }))
        expect(g, `${action}, attempt ${attempt}`).toBe('ci-run-4000')
        expect(live, `${action}, attempt ${attempt}`).not.toContain(g)
      }
      // Two old runs started again do not meet each other either.
      expect(group(pr(action, { ...opts, runId: 4001, attempt: 2 })), action).toBe('ci-run-4001')
      // The first attempt is the live run: in its PR's group, as text or as a number.
      for (const attempt of [1, '1']) expect(live, `${action}, attempt ${attempt}`).toContain(group(pr(action, { ...opts, attempt })))
    }
    // A push or a dispatch started again keeps the group of its own run.
    expect(group(push(7001, 'refs/heads/main', 2))).toBe('ci-run-7001')
    expect(group(dispatch(9001, 3))).toBe('ci-run-9001')
    // A run id is unique in the repository, so no PR group can be mistaken for one of these.
    expect(group(pr('synchronize', { number: 4000 }))).toBe('ci-pr-4000')
  })

  it('no job has a concurrency of its own, and no other workflow cancels a run', () => {
    for (const [id, job] of Object.entries(ci.jobs)) expect(job.concurrency, id).toBeUndefined()
    // The release is never cancelled or queued behind another: it has no concurrency at all.
    expect(release.concurrency).toBeUndefined()
    for (const [id, job] of Object.entries(release.jobs)) expect(job.concurrency, id).toBeUndefined()
    expect(Object.keys(release.on)).toEqual(['workflow_dispatch'])
  })
})

describe('ci.yml: a label change does not restart the tests', () => {
  const MATRIX_JOBS = ['test', 'test-windows-part', 'test-windows-build', 'test-windows', 'codex-conformance']

  it('the OS matrices run on a push, on a PR event that carries ci-run, and when ci-run is added: on no other label change', () => {
    for (const job of MATRIX_JOBS) {
      expect(runs(job, push()), job).toBe(true)
      for (const action of ['opened', 'synchronize', 'reopened']) {
        expect(runs(job, pr(action, { labels: ['ci-run'] })), `${job} ${action} with ci-run`).toBe(true)
        expect(runs(job, pr(action, { labels: ['desktop-tested'] })), `${job} ${action} without ci-run`).toBe(false)
        expect(runs(job, pr(action)), `${job} ${action} with no label`).toBe(false)
      }
      expect(runs(job, pr('labeled', { labels: ['ci-run'], label: 'ci-run' })), `${job}: ci-run added`).toBe(true)
      expect(runs(job, pr('labeled', { labels: ['ci-run', 'desktop-tested'], label: 'desktop-tested' })), `${job}: another label added`).toBe(false)
      expect(runs(job, pr('labeled', { labels: ['ci-run', 'in-beta'], label: 'in-beta' })), `${job}: another label added`).toBe(false)
      expect(runs(job, pr('unlabeled', { labels: ['ci-run'], label: 'desktop-tested' })), `${job}: a label removed`).toBe(false)
      expect(runs(job, pr('unlabeled', { labels: [], label: 'ci-run' })), `${job}: ci-run removed`).toBe(false)
      // An edit is not a code change either, unless it changes the base branch.
      expect(runs(job, textEdited({ labels: ['ci-run'] })), `${job}: title edited`).toBe(false)
      expect(runs(job, pr('edited', { labels: ['ci-run'] })), `${job}: edited, nothing named`).toBe(false)
      expect(runs(job, retargeted('beta', { labels: ['ci-run'], base: 'main' })), `${job}: base changed`).toBe(true)
      expect(runs(job, retargeted('beta', { labels: [], base: 'main' })), `${job}: base changed, no ci-run`).toBe(false)
    }
    for (const job of ['test', 'test-windows-part', 'test-windows-build', 'test-windows']) expect(runs(job, dispatch()), job).toBe(false)
    // A dispatch that names `helper` runs the Helper job (helper-ci-job.test.ts)
    // and still none of the Test jobs. GitHub gives the inputs as strings in
    // github.event.inputs, and with their declared types in `inputs`.
    const helperDispatch: GhaContext = { ...dispatch(), github: { ...(dispatch().github as Record<string, unknown>), event: { inputs: { helper: 'true', codex_rc_version: '', conformance_prove_red: 'false' } } }, inputs: { helper: true, codex_rc_version: '', conformance_prove_red: false } }
    for (const job of ['test', 'test-windows-part', 'test-windows-build', 'test-windows']) expect(runs(job, helperDispatch), `${job} on a helper dispatch`).toBe(false)
    expect(runs('codex-conformance', dispatch())).toBe(true)
  })

  it('the label-driven check still updates on every PR event, and the cheap always-on jobs are never skipped', () => {
    for (const action of ci.on.pull_request.types as string[]) {
      const ctx = pr(action, { labels: ['ci-run'], label: 'desktop-tested' })
      expect(runs('desktop-gate', ctx), action).toBe(true)
      // A skipped job reports "skipped" under its own name, over an earlier red
      // result for the same commit: this one runs again instead (about a minute).
      expect(runs('changelog', ctx), action).toBe(true)
    }
    expect(runs('desktop-gate', push())).toBe(false)
  })
})

describe('ci.yml: the Desktop test gate is at release level on beta, and pre-release on stable (ADR-028, rule 9)', () => {
  const gate = ci.jobs['desktop-gate']
  const NOT_MAIN = ['beta', 'release/v2.1.3', 'release/v2.2.0', 'maintenance', 'main-old', 'not-main', 'mainline']
  /** The pull request as GitHub serves it NOW, which is what the gate reads. */
  const live = (base: string, labels: string[] = [], number = 12) => ({ number, state: 'open', base: { ref: base }, labels: labels.map((name) => ({ name })) })
  /** What the gate job does with a PR event while the PR is in the state
   *  `now`: the job's own condition and its step's env are evaluated against
   *  the event, and the step's script (scripts/ci/desktop-gate.mjs) is run with
   *  that env and nothing else, GitHub answering with `now`. */
  const decide = async (ctx: GhaContext, now: unknown): Promise<{ pass: boolean; asked: string[] } | 'not run'> => {
    if (!evalIf(gate.if, ctx)) return 'not run'
    const step = gate.steps[gate.steps.length - 1]
    if (!evalIf(step.if, ctx)) return 'not run'
    const env: Record<string, string> = { GITHUB_REPOSITORY: 'o/r' }
    for (const [k, v] of Object.entries(step.env ?? {})) env[k] = String(evalValue(v, { ...ctx, secrets: { GITHUB_TOKEN: 'placeholder' } }) ?? '')
    const asked: string[] = []
    const code = await gateMain([], env, { log: () => {}, sleep: async () => {}, get: async (p: string) => { asked.push(p); return now } })
    return { pass: code === 0, asked }
  }

  it('keeps its name, runs on every PR event whatever the base or the labels, and can never be skipped or pass on a failure', () => {
    expect(gate.name).toBe('Desktop test gate')
    // Decided inside the job: a job skipped by its condition reports as passed.
    expect(gate.if).toBe("github.event_name == 'pull_request'")
    expect(gate.needs).toBeUndefined()
    expect(gate['continue-on-error']).toBeUndefined()
    // Reads, never writes: the checkout, and the pull request as it is now.
    expect(gate.permissions).toEqual({ contents: 'read', 'pull-requests': 'read' })
    expect(gate.steps).toHaveLength(2)
    const [checkout, step] = gate.steps
    expect(checkout.uses).toMatch(/^actions\/checkout@/)
    // The token is not left on disk: nothing after the checkout uses git.
    expect(checkout.with).toEqual({ 'persist-credentials': false })
    expect(step.run).toBe('node scripts/ci/desktop-gate.mjs')
    expect(step.uses).toBeUndefined()
    for (const s of gate.steps) {
      // No step condition at all: on every PR event both run, and the script decides.
      expect(s.if, s.name ?? s.uses).toBeUndefined()
      expect(s['continue-on-error'], s.name ?? s.uses).toBeUndefined()
    }
    for (const action of ci.on.pull_request.types as string[]) for (const base of ['beta', 'main', 'release/v2.1.3']) expect(runs('desktop-gate', pr(action, { base })), `${action} into ${base}`).toBe(true)
    expect(runs('desktop-gate', dispatch())).toBe(false)
  })

  it('reads the pull request as it is now: the event gives the step the PR number and nothing else', async () => {
    const step = gate.steps[1]
    expect(step.env).toEqual({ GH_TOKEN: '${{ secrets.GITHUB_TOKEN }}', PR_NUMBER: '${{ github.event.pull_request.number }}' })
    // Neither the base branch nor a label of the event reaches the decision.
    const text = JSON.stringify(gate)
    for (const stale of [/base\.ref/, /base_ref/, /labels/, /label\.name/, /event\.changes/, /head_ref/]) expect(text, String(stale)).not.toMatch(stale)
    const d = await decide(pr('synchronize', { number: 31 }), live('beta', [], 31))
    expect(d).toEqual({ pass: true, asked: ['/repos/o/r/pulls/31'] })
  })

  it('a PR into beta or a release line passes with no label, on every event', async () => {
    for (const base of NOT_MAIN) {
      for (const action of ci.on.pull_request.types as string[]) {
        for (const labels of [[], ['ci-run'], ['desktop-tested'], ['skip-desktop-test', 'ci-run']]) {
          expect(await decide(pr(action, { base, labels, label: labels[0] }), live(base, labels)), `${action} into ${base} with [${labels}]`).toMatchObject({ pass: true })
        }
      }
    }
  })

  it('a PR into main, the stable promotion, still needs one of the three labels', async () => {
    expect(GATE_LABELS).toEqual(['desktop-tested', 'runtime-validated', 'skip-desktop-test'])
    for (const action of ci.on.pull_request.types as string[]) {
      expect(await decide(pr(action, { base: 'main' }), live('main')), `${action}, no label`).toMatchObject({ pass: false })
      expect(await decide(pr(action, { base: 'main' }), live('main', ['ci-run', 'in-beta', 'desktop-test', 'desktop-tested-not'])), `${action}, other labels`).toMatchObject({ pass: false })
      for (const l of GATE_LABELS) expect(await decide(pr(action, { base: 'main', labels: ['ci-run', l], label: l }), live('main', ['ci-run', l])), `${action}, ${l}`).toMatchObject({ pass: true })
    }
    // A pull request GitHub does not serve, or serves without a base, decides nothing: the check fails.
    for (const now of [null, {}, { number: 12, labels: [] }, live('', ['desktop-tested']), live('beta', [], 13)]) expect(await decide(pr('opened'), now), JSON.stringify(now)).toMatchObject({ pass: false })
  })

  it('a green earned on a beta base does not survive a retarget to main: the base change is an event, and the gate is decided again', async () => {
    expect(await decide(pr('synchronize', { base: 'beta' }), live('beta'))).toMatchObject({ pass: true })
    // GitHub sends `edited` for a base change, and nothing else.
    expect(ci.on.pull_request.types).toContain('edited')
    expect(ci.on.pull_request.branches).toContain('main')
    expect(await decide(retargeted('beta', { base: 'main' }), live('main'))).toMatchObject({ pass: false })
    expect(await decide(retargeted('release/v2.1.3', { base: 'main', labels: ['ci-run'] }), live('main', ['ci-run']))).toMatchObject({ pass: false })
    expect(await decide(retargeted('beta', { base: 'main', labels: ['desktop-tested'] }), live('main', ['desktop-tested']))).toMatchObject({ pass: true })
    // And the other way: off main, the label stops mattering.
    expect(await decide(retargeted('main', { base: 'beta' }), live('beta'))).toMatchObject({ pass: true })
    // On a PR into main a label change is still an event that decides it again.
    for (const t of ['labeled', 'unlabeled']) expect(ci.on.pull_request.types).toContain(t)
    expect(await decide(pr('unlabeled', { base: 'main', labels: ['ci-run'], label: 'desktop-tested' }), live('main', ['ci-run']))).toMatchObject({ pass: false })
    expect(await decide(pr('labeled', { base: 'main', labels: ['ci-run', 'runtime-validated'], label: 'runtime-validated' }), live('main', ['ci-run', 'runtime-validated']))).toMatchObject({ pass: true })
    // A text edit of a PR into main decides it again as well, from the labels it has now.
    expect(await decide(textEdited({ base: 'main' }), live('main'))).toMatchObject({ pass: false })
  })

  it('a run started again replays the event it began with, and the gate still decides from the PR as it is now', async () => {
    // 1. A run on a PR into beta: green. 2. The PR is retargeted to main.
    // 3. "Re-run all jobs" on the run of step 1: its event still says beta,
    //    and it becomes the newest Desktop test gate check on the commit.
    const began = pr('synchronize', { base: 'beta' })
    expect(await decide(began, live('beta'))).toMatchObject({ pass: true })
    for (const attempt of [2, 3]) {
      const again = pr('synchronize', { base: 'beta', attempt })
      expect(runs('desktop-gate', again)).toBe(true)
      expect(await decide(again, live('main')), `attempt ${attempt}`).toEqual({ pass: false, asked: ['/repos/o/r/pulls/12'] })
      expect(await decide(again, live('main', ['desktop-tested'])), `attempt ${attempt}`).toMatchObject({ pass: true })
    }
    // The same for a label: the run began while desktop-tested was on a PR into main; the label is gone now.
    const labelled = pr('labeled', { base: 'main', labels: ['ci-run', 'desktop-tested'], label: 'desktop-tested', attempt: 2 })
    expect(await decide(labelled, live('main', ['ci-run']))).toMatchObject({ pass: false })
    // And a run that began red on main is green once the PR is back on beta.
    expect(await decide(pr('opened', { base: 'main', attempt: 2 }), live('beta'))).toMatchObject({ pass: true })
  })

  it('no release-evidence gate was added for it: the release workflow and the release gate know nothing of these labels', () => {
    const text = read('.github/workflows/release.yml') + read('scripts/release-gate.mjs')
    for (const l of GATE_LABELS) expect(text, l).not.toContain(l)
  })
})

describe('ci.yml: a docs-only change skips the suite on Windows and macOS, and the required checks still report', () => {
  const test = ci.jobs.test
  const part = ci.jobs['test-windows-part']
  const build = ci.jobs['test-windows-build']
  const winTest = ci.jobs['test-windows']
  /** The jobs that decide the scope themselves and gate every later step on it. */
  const SCOPED: Array<[string, Job]> = [['test', test], ['test-windows-part', part], ['test-windows-build', build]]
  const stepCtx = (suite: string | undefined, os: string, headRef = 'fix/thing'): GhaContext => ({
    github: { event_name: 'pull_request', head_ref: headRef, sha: 'a'.repeat(40) },
    runner: { os, temp: 'D:\\a\\_temp' }, matrix: { os: os === 'Windows' ? 'windows-2025' : os === 'macOS' ? 'macos-latest' : 'ubuntu-latest', part: 2 }, strategy: { 'job-total': 4 },
    steps: { scope: { outputs: suite === undefined ? {} : { suite } }, tree: { outputs: { sha: 'b'.repeat(40) } } },
  })
  /** Every name a job reports: one per matrix combination. */
  const reportedNames = (job: Job): string[] => {
    let combos: Array<Record<string, unknown>> = [{}]
    for (const [k, v] of Object.entries(job.strategy?.matrix ?? {})) combos = combos.flatMap((c) => (Array.isArray(v) ? v : [v]).map((x) => ({ ...c, [k]: x })))
    const name = job.name ?? ''
    // A plain name is not an expression: only a name with ${{ }} in it is evaluated.
    return combos.map((matrix) => (name.includes('${{') ? String(evalValue(name, { matrix, strategy: { 'job-total': combos.length } })) : name))
  }
  const allNames = Object.entries(ci.jobs).flatMap(([id, job]) => reportedNames(job).map((name) => ({ id, name })))
  const TEST_JOBS = ['Test (macos-latest)', 'Test (ubuntu-latest)', 'Test (windows-2025)']

  it('the required checks are reported once each, by the Test jobs, and no job is skipped for its paths', () => {
    expect(test.name).toBe('Test (${{ matrix.os }})')
    expect(test.strategy?.matrix.os).toEqual(['macos-latest', 'ubuntu-latest'])
    expect(winTest.name).toBe('Test (${{ matrix.os }})')
    expect(winTest.strategy?.matrix.os).toEqual(['windows-2025'])
    expect(allNames.filter((n) => n.name === 'Test (windows-2025)').map((n) => n.id)).toEqual(['test-windows'])
    expect(allNames.filter((n) => n.name === 'Test (macos-latest)').map((n) => n.id)).toEqual(['test'])
    for (const check of REQUIRED_CHECKS) expect(allNames.filter((n) => n.name === check), check).toHaveLength(1)
    // The release gate and the green-run reuse read every job TEST_JOB_RE
    // matches, and the reuse reads a job named "Test (..." as a run that ran
    // the tests: exactly the three Test jobs, one per OS. The Windows parts
    // and the build are named apart.
    expect(allNames.filter((n) => TEST_JOB_RE.test(n.name)).map((n) => n.name).sort()).toEqual(TEST_JOBS)
    expect(allNames.filter((n) => n.name.startsWith('Test (')).map((n) => n.name).sort()).toEqual(TEST_JOBS)
    // No job's own condition knows anything of paths: the decision is taken inside each job.
    for (const [id, job] of [...SCOPED, ['test-windows', winTest] as [string, Job]]) expect(String(job.if), id).not.toMatch(/scope|paths|needs\./)
    for (const [id, job] of SCOPED) expect(job.needs, id).toBeUndefined()
  })

  it('a Test job skipped as a whole reports no Test name: each is named from its matrix', () => {
    // A job skipped by its condition (a label change, an edit) reports its name
    // unexpanded, and GitHub counts a skipped check as passed. A plain
    // `Test (windows-2025)` skipped on a label change would stand over a red one.
    const testJobs = Object.entries(ci.jobs).filter(([, job]) => reportedNames(job).some((n) => n.startsWith('Test (')))
    expect(testJobs.map(([id]) => id).sort()).toEqual(['test', 'test-windows'])
    for (const [id, job] of testJobs) {
      expect(job.name, id).toBe('Test (${{ matrix.os }})')
      expect(REQUIRED_CHECKS, id).not.toContain(job.name)
      expect(TEST_JOB_RE.test(job.name!), id).toBe(false)
    }
    // And no job with a plain name looks like a Test job.
    for (const [id, job] of Object.entries(ci.jobs)) {
      const raw = job.name ?? id
      if (!raw.includes('${{')) expect(raw.startsWith('Test ('), id).toBe(false)
    }
    // The Windows parts and the build too: skipped on a label change, a plain
    // name would show as skipped over the result the commit already has.
    for (const id of ['test-windows-part', 'test-windows-build']) expect(ci.jobs[id].name, id).toMatch(/\$\{\{ matrix\.(part|os) \}\}/)
    // From 2.1.3-beta.30 (plan L10.7) each runs on x64 and on Windows on Arm.
    expect(ci.jobs['test-windows-build'].strategy?.matrix.os).toEqual(['windows-2025', 'windows-11-arm'])
    expect(reportedNames(ci.jobs['test-windows-build'])).toEqual(['Build and native tests (windows-2025)', 'Build and native tests (windows-11-arm)'])
    expect(reportedNames(part)).toEqual(['windows-2025', 'windows-11-arm'].flatMap((os) => [1, 2, 3, 4].map((n) => `Test part ${n} of 4 (${os})`)))
  })

  it('each job that runs the suite checks out the merge commit with its base, decides the scope, and every later step obeys it', () => {
    for (const [id, job] of SCOPED) {
      const [checkout, scope, ...rest] = job.steps
      expect(checkout.uses, id).toMatch(/^actions\/checkout@/)
      // Depth 2: the merge commit and its parents, so the diff against the base
      // can be read. No git operation in these jobs needs the token, so it is
      // not left in .git/config while the PR's code runs.
      expect(checkout.with, id).toEqual({ 'fetch-depth': 2, 'persist-credentials': false })
      expect(checkout.if, id).toBeUndefined()
      expect(scope.id, id).toBe('scope')
      expect(scope.run, id).toBe('node scripts/ci/change-scope.mjs')
      expect(scope.if, id).toBeUndefined()
      expect(scope['continue-on-error'], id).toBeUndefined()
      expect(rest.length, id).toBeGreaterThan(4)
      for (const step of rest) {
        const label = `${id}: ${step.name ?? step.uses ?? step.run}`
        expect(step.if, `"${label}" has no condition`).toBeDefined()
        for (const os of ['Windows', 'macOS', 'Linux']) {
          // Skipped on the literal 'false', whatever else the step asks for.
          expect(evalIf(step.if, stepCtx('false', os)), `"${label}" on ${os}, suite=false`).toBe(false)
          expect(evalIf(step.if, stepCtx('false', os, 'release/v2.1.3')), `"${label}" on ${os}, suite=false, release branch`).toBe(false)
          // And only on it: 'true', and an output that was never written, leave
          // the step to its own condition (fail closed: the suite runs).
          expect(evalIf(step.if, stepCtx(undefined, os)), `"${label}" on ${os}, no output`).toBe(evalIf(step.if, stepCtx('true', os)))
          expect(evalIf(step.if, stepCtx(undefined, os, 'release/v2.1.3')), `"${label}" on ${os}, no output, release branch`).toBe(evalIf(step.if, stepCtx('true', os, 'release/v2.1.3')))
        }
      }
    }
  })

  it('with the suite on, the steps run where they ran before: macOS and Linux in one job, Windows in the parts and the build', () => {
    const on = (job: Job, name: string, os: string, headRef?: string) => {
      const step = job.steps.find((s) => s.name === name)
      expect(step, `no step "${name}"`).toBeDefined()
      return evalIf(step!.if, stepCtx('true', os, headRef))
    }
    const SUITE = ['Install dependencies', 'Install Electron binary', 'Typecheck', 'Fetch the WP1 ledger\'s bound commit', 'Unit tests', 'Unit tests (native / SQLite under Electron-as-Node)', 'Build']
    for (const os of ['macOS', 'Linux']) for (const name of SUITE) expect(on(test, name, os), `${name} on ${os}`).toBe(true)
    expect(on(test, 'Rebuild native modules', 'macOS')).toBe(true)
    expect(on(test, 'Rebuild native modules', 'Linux')).toBe(true)
    // node-pty's close-on-exec line goes in first, inside that step (no step of its own; the guard is node-pty-close-on-exec.test.ts).
    expect(String(test.steps.find((s) => s.name === 'Rebuild native modules')?.run).split('\n')[0]).toBe('node scripts/node-pty-close-on-exec.mjs')
    // Windows: each of those steps in exactly one of its two jobs, and no native rebuild.
    const PART = ['Install dependencies', 'Install Electron binary', 'Fetch the WP1 ledger\'s bound commit', 'Unit tests']
    const BUILD = ['Install dependencies', 'Install Electron binary', 'Typecheck', 'Unit tests (native / SQLite under Electron-as-Node)', 'Build']
    for (const name of PART) expect(on(part, name, 'Windows'), `part: ${name}`).toBe(true)
    for (const name of BUILD) expect(on(build, name, 'Windows'), `build: ${name}`).toBe(true)
    for (const name of SUITE) expect(PART.includes(name) || BUILD.includes(name), name).toBe(true)
    for (const name of ['Typecheck', 'Unit tests (native / SQLite under Electron-as-Node)', 'Build']) expect(part.steps.some((s) => s.name === name), `part: ${name}`).toBe(false)
    for (const name of ['Fetch the WP1 ledger\'s bound commit', 'Unit tests']) expect(build.steps.some((s) => s.name === name), `build: ${name}`).toBe(false)
    for (const job of [part, build]) expect(job.steps.some((s) => s.name === 'Rebuild native modules')).toBe(false)
    // Nothing on Windows compiles native code (npm ci --ignore-scripts, no
    // rebuild, electron-builder --config.npmRebuild=false), so no Windows job
    // sets up Python for node-gyp; macOS and Linux, which rebuild, still do.
    const python = (job: Job) => job.steps.filter((s) => /^actions\/setup-python@/.test(s.uses ?? '') || /\bpip\b/.test(s.run ?? ''))
    for (const [id, job] of [['test-windows-part', part], ['test-windows-build', build]] as Array<[string, Job]>) expect(python(job), id).toEqual([])
    expect(python(test)).toHaveLength(2)
    // The Windows test installer is packaged in a job of its own (from
    // 2.1.3-beta.17), which needs the helpers' jobs (the arm64 Linux one from
    // 2.1.3-beta.19, the macOS one from 2.1.3-beta.29): the same rules as the
    // build job for native code, with no Python.
    const installer = ci.jobs['release-windows-installer']
    expect(python(installer)).toEqual([])
    expect(installer.steps.find((s) => s.name === 'Package Windows installer (release/* branches only)')!.run).toContain('--config.npmRebuild=false')
    expect(installer.steps.find((s) => s.name === 'Install dependencies')!.run).toBe('npm ci --ignore-scripts')
    expect(build.steps.find((s) => s.name === 'Install dependencies')!.run).toBe('npm ci --ignore-scripts')
    // The installers: macOS in the test job, Windows in its own job, each on a release/* branch only.
    const fromRelease = (ctx: GhaContext): GhaContext => ({ ...ctx, github: { ...(ctx.github as Record<string, unknown>), head_ref: 'release/v2.1.3' } })
    // 2.1.3-beta.30 (plan L10.5, L10.6): the install and update-path jobs of
    // the test installer run under the same rule, and a dispatch asking for
    // the installer (windows_installer) runs all of them, and only that one.
    const INSTALLER_JOBS = ['release-windows-installer', 'release-helper-linux', 'release-helper-linux-arm64', 'release-helper-darwin', 'release-helper-windows-arm64', 'release-windows-install', 'release-windows-update']
    const asking = (inputs: Record<string, unknown>): GhaContext => ({ ...dispatch(), inputs: { ...(dispatch().inputs as Record<string, unknown>), ...inputs } })
    for (const id of INSTALLER_JOBS) {
      expect(runs(id, fromRelease(pr('synchronize', { labels: ['ci-run'] }))), `${id}: a release/* PR with ci-run`).toBe(true)
      expect(runs(id, fromRelease(pr('labeled', { labels: ['ci-run'], label: 'ci-run' }))), `${id}: ci-run added to a release/* PR`).toBe(true)
      expect(runs(id, pr('synchronize', { labels: ['ci-run'] })), `${id}: another branch`).toBe(false)
      expect(runs(id, fromRelease(pr('synchronize'))), `${id}: no ci-run`).toBe(false)
      expect(runs(id, fromRelease(pr('labeled', { labels: ['ci-run', 'in-beta'], label: 'in-beta' }))), `${id}: another label`).toBe(false)
      expect(runs(id, fromRelease(textEdited({ labels: ['ci-run'] }))), `${id}: a text edit`).toBe(false)
      expect(runs(id, push()), `${id}: a push`).toBe(false)
      expect(runs(id, dispatch()), `${id}: a dispatch`).toBe(false)
      expect(runs(id, asking({ windows_installer: true })), `${id}: a dispatch asking for the Windows installer`).toBe(true)
      expect(runs(id, asking({ windows_installer: false, windows_tests: true, helper: true })), `${id}: a dispatch asking for something else`).toBe(false)
    }
    expect(ci.jobs['release-windows-install'].needs).toEqual(['release-windows-installer'])
    expect(ci.jobs['release-windows-update'].needs).toEqual(['release-windows-installer'])
    // Nothing the required checks wait for needs them, and the build job packages nothing now:
    // only the test installer's own install and update-path jobs need it, and (2.1.3-beta.40, OPT40
    // PR 1) the perf measure's legs, which measure the installer a same-dispatch `candidate` names:
    // a dispatch-only job, started whether the installer ran or was skipped (perf-measure-job.test.ts).
    for (const [id, job] of Object.entries(ci.jobs)) {
      if (!['release-windows-installer', 'release-windows-install', 'release-windows-update', 'perf-measure'].includes(id)) expect(([] as unknown[]).concat(job.needs ?? []), id).not.toContain('release-windows-installer')
    }
    for (const id of ['release-windows-install', 'release-windows-update']) {
      for (const [other, job] of Object.entries(ci.jobs)) expect(([] as unknown[]).concat(job.needs ?? []), `${other} needs ${id}`).not.toContain(id)
    }
    expect(installer.needs).toEqual(['release-helper-linux', 'release-helper-linux-arm64', 'release-helper-darwin', 'release-helper-windows-arm64'])
    for (const name of ['Package Windows installer (release/* branches only)', 'Verify native modules unpacked (release/* branches only)', 'Upload Windows installer']) {
      expect(build.steps.some((s) => s.name === name), `build: ${name}`).toBe(false)
    }
    expect(on(test, 'Package macOS DMG (release/* branches only)', 'macOS', 'release/v2.1.3')).toBe(true)
    expect(on(test, 'Package macOS DMG (release/* branches only)', 'macOS')).toBe(false)
    expect(on(test, 'Upload macOS DMG', 'Linux', 'release/v2.1.3')).toBe(false)
    // Each installer step is in one job of the workflow, so a release/* PR packages each once.
    for (const name of ['Package Windows installer (release/* branches only)', 'Verify native modules unpacked (release/* branches only)', 'Upload Windows installer', 'Package macOS DMG (release/* branches only)', 'Upload macOS DMG']) {
      expect(Object.values(ci.jobs).flatMap((j) => j.steps.filter((s) => s.name === name)), name).toHaveLength(1)
    }
    expect(test.steps.find((s) => s.name === 'Unit tests')!.run).toBe(`npx vitest run ${TEST_JOB_REPORTERS}`)
    expect(test.steps.find((s) => s.name === 'Unit tests')!.env).toBeUndefined()
    // On Windows the unit tests are given a temp folder and nothing else. It is on the runner's other disk, as the
    // system disk, where TEMP is, can stand almost still for minutes (#839, #924); windows-11-arm's parts keep the
    // runner's TEMP, so the suite also runs with one in the user's own profile.
    const TEMP = '${{ steps.temp.outputs.dir }}'
    const tempFor = (job: Job, name: string, os: string) => {
      const at = job.steps.findIndex((s) => s.name === name)
      expect(job.steps[at].env, name).toEqual({ TEMP, TMP: TEMP })
      const before = job.steps.findIndex((s) => s.id === 'temp')
      expect(before, `${name}: its folder is made before it`).toBeLessThan(at)
      expect(job.steps[before].if).toBe(job.steps[at].if)
      // A failed one ends the job: without it TEMP would be empty.
      expect(job.steps[before]['continue-on-error']).toBeUndefined()
      return String(evalValue(job.steps[before].run!, { matrix: { os }, runner: { temp: 'D:\\a\\_temp' } } as unknown as GhaContext)).trim()
    }
    const NATIVE = 'Unit tests (native / SQLite under Electron-as-Node)'
    const made = 'node scripts/ci/test-temp-folder.mjs'
    expect(tempFor(part, 'Unit tests', 'windows-2025')).toBe(`${made} D:\\a\\_temp`)
    expect(tempFor(part, 'Unit tests', 'windows-11-arm')).toBe(made)
    for (const os of ['windows-2025', 'windows-11-arm']) expect(tempFor(build, NATIVE, os)).toBe(`${made} D:\\a\\_temp`)
    // The folder that is timed is the one the tests get.
    expect(build.steps.find((s) => s.run?.includes('flush-write-timing.mjs'))!.run).toBe(`node scripts/ci/flush-write-timing.mjs "$env:TEMP" "${TEMP}"`)
  })

  it('the Test jobs end by naming the tree they tested, after the suite and the build, and only when the suite ran', () => {
    const names = test.steps.map((s) => s.name)
    const read = test.steps[test.steps.length - 2]
    const last = test.steps[test.steps.length - 1]
    expect(read.id).toBe('tree')
    expect(read.run).toBe(`echo "sha=$(git rev-parse --verify 'HEAD^{tree}')" >> "$GITHUB_OUTPUT"`)
    expect(read.shell).toBe('bash')
    expect(last.name).toBe('Tested tree ${{ steps.tree.outputs.sha }}')
    // The name the release looks for is the name this step gets.
    expect(evalValue(last.name, stepCtx('true', 'Linux'))).toBe(testedTreeStep('b'.repeat(40)))
    for (const before of ['Unit tests', 'Unit tests (native / SQLite under Electron-as-Node)', 'Build']) expect(names.indexOf(before), before).toBeLessThan(names.length - 2)
    expect(names.indexOf('Unit tests')).toBeGreaterThan(1)
    // Neither step survives a failure or a skipped suite: no always(), no continue-on-error.
    for (const s of [read, last]) {
      expect(String(s.if)).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/)
      expect(s['continue-on-error']).toBeUndefined()
      expect(evalIf(s.if, stepCtx('false', 'macOS'))).toBe(false)
    }
    // Test (windows-2025): the check of every part, then the same two steps,
    // gated on what the check read from the parts.
    expect(winTest.steps.map((s) => s.id ?? s.uses?.replace(/@.*/, ''))).toEqual(['actions/checkout', 'parts', 'tree', undefined])
    const [checkout, parts, winRead, winLast] = winTest.steps
    expect(checkout.with).toEqual({ 'persist-credentials': false })
    expect(parts.run).toBe('node scripts/ci/all-parts-passed.mjs')
    expect(winRead.run).toBe(read.run)
    expect(winRead.shell).toBe('bash')
    expect(winLast.name).toBe(last.name)
    const winCtx = (suite: string | undefined): GhaContext => ({ steps: { parts: { outputs: suite === undefined ? {} : { suite } }, tree: { outputs: { sha: 'c'.repeat(40) } } } })
    expect(evalValue(winLast.name, winCtx('true'))).toBe(testedTreeStep('c'.repeat(40)))
    for (const s of [checkout, parts]) expect(s.if, s.name ?? s.uses).toBeUndefined()
    for (const s of [winRead, winLast]) {
      expect(String(s.if)).not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/)
      expect(s['continue-on-error']).toBeUndefined()
      expect(evalIf(s.if, winCtx('true'))).toBe(true)
      expect(evalIf(s.if, winCtx('false'))).toBe(false)
    }
  })
})

describe('ci.yml: Windows runs in parts side by side, and Test (windows-2025) passes only when every part did', () => {
  const test = ci.jobs.test
  const part = ci.jobs['test-windows-part']
  const build = ci.jobs['test-windows-build']
  const winTest = ci.jobs['test-windows']
  const parts = (part.strategy?.matrix.part ?? []) as number[]
  const norm = (s: unknown) => String(s).replace(/\s+/g, ' ').trim()

  it('four parts, numbered 1 to 4, each running its share of the whole suite with nothing filtered out, on x64 and on Windows on Arm', () => {
    expect(parts).toEqual([1, 2, 3, 4])
    expect(part.strategy?.['fail-fast']).toBe(false)
    expect(build.strategy?.['fail-fast']).toBe(false)
    // From 2.1.3-beta.30 (plan L10.7): both runners, each running the whole suite in its four parts.
    expect(part.strategy?.matrix.os).toEqual(['windows-2025', 'windows-11-arm'])
    expect(build.strategy?.matrix.os).toEqual(['windows-2025', 'windows-11-arm'])
    // A Windows PowerShell start that looks up a bare name costs about 20 s on Windows on Arm's runner, so its test budget is four times x64's.
    // vitest.config.ts names the cases that lean on it there (over 30 s in run 47531909140): secret-ref-shell-parse,
    // spawn-claude-launcher-lookup-powershell-2 and -3. Re-read those before narrowing it.
    expect(read('vitest.config.ts')).toContain("testTimeout: process.platform === 'win32' && process.arch === 'arm64' ? 120_000 : 30_000,")
    expect(read('vitest.config.ts')).toContain("hookTimeout: process.platform === 'win32' && process.arch === 'arm64' ? 120_000 : 30_000,")
    for (const line of ['testTimeout: 15_000,', 'hookTimeout: 15_000,']) expect(read('vitest.native.config.ts')).toContain(line)
    // The parts run the same steps on both runners: nothing is added on Arm alone.
    expect(part.steps.filter((s) => /runner\.arch|matrix\.os/.test(String(s.if ?? '')))).toEqual([])
    const ctx = (p: number, os = 'windows-2025'): GhaContext => ({ matrix: { part: p, of: (part.strategy?.matrix.of as number[])[0], os }, strategy: { 'job-total': 2 * parts.length }, runner: { temp: 'D:\\a\\_temp' } })
    expect(parts.map((p) => evalValue(part.name, ctx(p)))).toEqual(['Test part 1 of 4 (windows-2025)', 'Test part 2 of 4 (windows-2025)', 'Test part 3 of 4 (windows-2025)', 'Test part 4 of 4 (windows-2025)'])
    expect(parts.map((p) => evalValue(part.name, ctx(p, 'windows-11-arm')))).toEqual(['Test part 1 of 4 (windows-11-arm)', 'Test part 2 of 4 (windows-11-arm)', 'Test part 3 of 4 (windows-11-arm)', 'Test part 4 of 4 (windows-11-arm)'])
    const unit = part.steps.find((s) => s.name === 'Unit tests')!
    // The count is matrix.of, held to the number of parts here, so a part added to both splits the suite one more way
    // on each runner (strategy.job-total counts the runners too, so it is not the count).
    expect(part.strategy?.matrix.of).toEqual([parts.length])
    expect(unit.run).toContain('--shard=${{ matrix.part }}/${{ matrix.of }}')
    expect(unit.run).not.toContain('job-total')
    for (const p of parts) {
      const cmd = String(evalValue(unit.run, ctx(p)))
      expect(cmd.startsWith(`npx vitest run --shard=${p}/4 `), cmd).toBe(true)
      // Past the shard, reporters only: vitest's two defaults on Actions and its JSON report. No file filter, no -t.
      expect(cmd.slice(`npx vitest run --shard=${p}/4 `.length).split(' ')).toEqual(['--reporter=default', '--reporter=github-actions', '--reporter=json', '--outputFile.json=D:\\a\\_temp/vitest-part.json'])
    }
    // The summary reads the report the suite wrote, and runs after a failed suite too.
    const slow = part.steps[part.steps.length - 1]
    expect(slow.name).toBe('Slowest test files in this part')
    expect(String(evalValue(slow.run, ctx(3, 'windows-11-arm')))).toBe('node scripts/ci/slow-test-files.mjs "D:\\a\\_temp/vitest-part.json" 15 "part 3 of 4 on windows-11-arm"')
    expect(String(slow.if)).toMatch(/!cancelled\(\)/)
    expect(slow['continue-on-error']).toBeUndefined()
    for (const [id, job] of [['test-windows-part', part], ['test-windows-build', build]] as Array<[string, Job]>) {
      expect(job['runs-on'], id).toBe('${{ matrix.os }}')
      expect(job.outputs, id).toEqual({ suite: '${{ steps.scope.outputs.suite }}' })
    }
    for (const [id, job] of [['test-windows-part', part], ['test-windows-build', build], ['test-windows', winTest]] as Array<[string, Job]>) {
      expect(job['timeout-minutes'], id).toBeGreaterThan(0)
      expect(job['timeout-minutes'], id).toBeLessThanOrEqual(30)
    }
  })

  it('Test (windows-2025) needs every part and the build, starts whatever they ended with, and otherwise starts as the Test jobs do', () => {
    expect(winTest.needs).toEqual(['test-windows-part', 'test-windows-build'])
    // always(): a job whose need failed is skipped by default, and a skipped job reports as passed.
    // Not !cancelled(): in a run cancelled as a whole that does not start the
    // job, which can then report skipped, and skipped counts as passed. With
    // always() it starts there too and fails (run 43784523959).
    expect(norm(winTest.if)).toBe(`always() && (${PUSH_AND_PR_IF})`)
    expect(String(winTest.if)).not.toMatch(/cancelled\(\)|success\(\)|failure\(\)/)
    // The Windows parts and build also start on a dispatch asking for them (windows_tests, 2.1.3-beta.30, plan L10.7);
    // the required check does not, and a dispatch is never reused by a release (reuse-green-ci.mjs REUSE_EVENTS).
    for (const id of ['test-windows-part', 'test-windows-build']) expect(norm(ci.jobs[id].if), id).toBe(`${PUSH_AND_PR_IF} || (github.event_name == 'workflow_dispatch' && inputs.windows_tests)`)
    const asking = (inputs: Record<string, unknown>): GhaContext => ({ ...dispatch(), inputs: { ...(dispatch().inputs as Record<string, unknown>), ...inputs } })
    for (const id of ['test-windows-part', 'test-windows-build']) {
      expect(evalIf(ci.jobs[id].if, asking({ windows_tests: true })), `${id}: a dispatch asking for the Windows tests`).toBe(true)
      expect(evalIf(ci.jobs[id].if, asking({ windows_tests: false, windows_installer: true })), `${id}: a dispatch asking for something else`).toBe(false)
    }
    for (const id of ['test', 'test-windows']) expect(evalIf(ci.jobs[id].if, asking({ windows_tests: true })), id).toBe(false)
    expect(winTest['runs-on']).toBe('ubuntu-latest')
    expect(winTest.permissions).toEqual({ contents: 'read' })
    expect(winTest['continue-on-error']).toBeUndefined()
    const step = winTest.steps.find((s) => s.id === 'parts')!
    expect(step.env).toEqual({ NEEDS: '${{ toJSON(needs) }}', EXPECT: 'test-windows-part test-windows-build' })
    expect(step.env!.EXPECT.split(' ')).toEqual(winTest.needs)
    expect(step['continue-on-error']).toBeUndefined()
  })

  it('passes only when every part and the build passed, for each result a job can end with', () => {
    const step = winTest.steps.find((s) => s.id === 'parts')!
    /** The step as GitHub runs it: its env evaluated against `needs`, then the script, with that env and nothing else. */
    const decide = (needs: Record<string, unknown>) => {
      const env: Record<string, string> = {}
      // An env value is text, with only its ${{ }} parts evaluated.
      for (const [k, v] of Object.entries(step.env ?? {})) env[k] = v.includes('${{') ? String(evalValue(v, { needs }) ?? '') : v
      const out: string[] = []
      const code = partsMain({ ...env, GITHUB_OUTPUT: 'out.txt' }, { log: () => {}, write: (_f: string, t: string) => { out.push(t) } })
      return { code, out: out.join('') }
    }
    const need = (result: string, suite = 'true') => ({ result, outputs: { suite } })
    const RESULTS = ['success', 'failure', 'cancelled', 'skipped']
    for (const a of RESULTS) {
      for (const b of RESULTS) {
        const r = decide({ 'test-windows-part': need(a), 'test-windows-build': need(b) })
        expect(r.code, `parts ${a}, build ${b}`).toBe(a === 'success' && b === 'success' ? 0 : 1)
        expect(r.out, `parts ${a}, build ${b}`).toBe(a === 'success' && b === 'success' ? 'suite=true\n' : '')
      }
    }
    // A documentation-only change: every part skipped the suite and passed, so the check passes and names no tree.
    expect(decide({ 'test-windows-part': need('success', 'false'), 'test-windows-build': need('success', 'false') })).toEqual({ code: 0, out: 'suite=false\n' })
    // Parts that disagree on the scope, a part missing, or an extra one: red.
    expect(decide({ 'test-windows-part': need('success', 'false'), 'test-windows-build': need('success') }).code).toBe(1)
    expect(decide({ 'test-windows-part': need('success') }).code).toBe(1)
    expect(decide({ 'test-windows-part': need('success'), 'test-windows-build': need('success'), other: need('success') }).code).toBe(1)
  })
})

describe('ci.yml: a dispatch can run the macOS and Linux Test jobs (posix_tests), and only them', () => {
  const test = ci.jobs.test
  const norm = (s: unknown) => String(s).replace(/\s+/g, ' ').trim()
  const asking = (inputs: Record<string, unknown>): GhaContext => ({ ...dispatch(), inputs: { ...(dispatch().inputs as Record<string, unknown>), ...inputs } })
  const input = (ci.on.workflow_dispatch.inputs as Record<string, { type?: string; required?: boolean; default?: unknown; description?: string }>).posix_tests

  it('the input exists: a boolean that is off by default, with a description in the style of windows_tests', () => {
    expect(input, 'ci.yml has no posix_tests dispatch input').toBeDefined()
    expect(input).toMatchObject({ type: 'boolean', required: false, default: false })
    expect(String(input?.description)).toMatch(/^Run the macOS and Linux Test jobs /)
    expect(String(input?.description)).toContain('as a ci-run pull request does')
    // Its Windows twin is named for what it does not do.
    expect(String(input?.description)).toContain('windows_tests')
  })

  it('a dispatch that sets it starts the macOS and Linux Test jobs; one without it does not', () => {
    expect(evalIf(test.if, asking({ posix_tests: true }))).toBe(true)
    expect(evalIf(test.if, asking({ posix_tests: false }))).toBe(false)
    expect(evalIf(test.if, dispatch())).toBe(false)
    // Another input never starts them, whatever it is set to.
    for (const name of Object.keys(ci.on.workflow_dispatch.inputs).filter((n) => n !== 'posix_tests')) {
      const value = (ci.on.workflow_dispatch.inputs as Record<string, { type?: string }>)[name].type === 'boolean' ? true : 'set'
      expect(evalIf(test.if, asking({ [name]: value })), `a dispatch that sets ${name}`).toBe(false)
    }
    // The test matrix is the two POSIX runners the input names.
    expect(test.strategy?.matrix.os).toEqual(['macos-latest', 'ubuntu-latest'])
  })

  it('its push and pull request conditions stay exactly as they were, and the input is one more way in', () => {
    expect(norm(test.if)).toBe(`${PUSH_AND_PR_IF} || (github.event_name == 'workflow_dispatch' && inputs.posix_tests)`)
    // Evaluated: a push runs, a pull request runs with ci-run on a code event, and neither runs without its reason.
    expect(evalIf(test.if, push())).toBe(true)
    expect(evalIf(test.if, pr('synchronize', { labels: ['ci-run'] }))).toBe(true)
    expect(evalIf(test.if, pr('synchronize'))).toBe(false)
    expect(evalIf(test.if, pr('labeled', { labels: ['ci-run', 'in-beta'], label: 'in-beta' }))).toBe(false)
    expect(evalIf(test.if, retargeted('beta', { labels: ['ci-run'], base: 'main' }))).toBe(true)
  })

  it('no other job reads it: of every job, the Test job alone changes with it, and no step or output of the others names it', () => {
    for (const [id, job] of Object.entries(ci.jobs)) {
      if (id === 'test') continue
      expect(JSON.stringify(job), `${id} names posix_tests`).not.toContain('posix_tests')
    }
    // The Test job reads it in its condition and nowhere else.
    const { if: _if, ...rest } = test
    expect(JSON.stringify(rest)).not.toContain('posix_tests')
    // And nothing waits on the Test job or reads its result: Test (windows-2025) waits for the Windows jobs, which a dispatch with
    // this input alone leaves out.
    for (const [id, job] of Object.entries(ci.jobs)) expect(([] as unknown[]).concat(job.needs ?? []), `${id} needs test`).not.toContain('test')
    expect(evalIf(ci.jobs['test-windows'].if, asking({ posix_tests: true }))).toBe(false)
    for (const id of ['test-windows-part', 'test-windows-build']) expect(evalIf(ci.jobs[id].if, asking({ posix_tests: true })), id).toBe(false)
  })

  it('on a dispatch the suite really runs: the scope step is the one that answers true for it, and every later step reads that answer', () => {
    const scope = test.steps.find((s) => s.id === 'scope')!
    expect(scope.run).toBe('node scripts/ci/change-scope.mjs')
    expect(scope.env).toBeUndefined()
    expect(scope.if).toBeUndefined()
    // The step's own answer for a dispatch is change-scope.test.ts; here every other step is held to it.
    for (const s of test.steps.filter((x) => x !== scope && !x.uses?.startsWith('actions/checkout'))) {
      expect(String(s.if), `${s.name ?? s.uses}`).toContain("steps.scope.outputs.suite != 'false'")
    }
  })
})

describe('release.yml: a beta release reuses green CI for the same tree; a stable release runs the suite', () => {
  const reuse = release.jobs['ci-reuse']
  const relCtx = (channel: string, reuseOut: string | undefined, dryRun = false): GhaContext => ({
    inputs: { channel, dry_run: dryRun, skip_vt: false },
    needs: { gate: { result: 'success', outputs: {} }, 'ci-reuse': { result: 'success', outputs: reuseOut === undefined ? {} : { reuse: reuseOut } } },
    secrets: {}, env: {}, steps: {},
  })
  const suiteStepsOf = (id: string) => release.jobs[id].steps.filter((s) => /\bvitest\b/.test(s.run ?? ''))

  it('the lookup job reads and never writes, is never skipped, and cannot fail the release', () => {
    expect(reuse, 'release.yml has no ci-reuse job').toBeDefined()
    expect(reuse.permissions).toEqual({ contents: 'read', actions: 'read', 'pull-requests': 'read' })
    // A skipped job skips the jobs that need it: this one has no condition, and
    // a failure in it counts as a pass for them.
    expect(reuse.if).toBeUndefined()
    expect(reuse.needs).toBeUndefined()
    expect(reuse['continue-on-error']).toBe(true)
    const find = reuse.steps.find((s) => s.id === 'find')!
    expect(find.run).toBe('node scripts/ci/reuse-green-ci.mjs')
    expect(find['continue-on-error']).toBe(true)
    expect(find.env).toEqual({ GH_TOKEN: '${{ secrets.GITHUB_TOKEN }}', CHANNEL: '${{ inputs.channel }}' })
    expect(reuse.outputs).toEqual({ reuse: '${{ steps.find.outputs.reuse }}', run_id: '${{ steps.find.outputs.run_id }}' })
    // Nothing but the checkout, node and the lookup: no install, no secret beyond the read token.
    expect(reuse.steps.map((s) => s.uses?.replace(/@.*/, '') ?? s.run)).toEqual(['actions/checkout', 'actions/setup-node', 'node scripts/ci/reuse-green-ci.mjs'])
    expect(JSON.stringify(reuse)).not.toMatch(/secrets\.(?!GITHUB_TOKEN)/)
  })

  it('the two jobs that run the suite wait for the lookup, and skip the suite on beta only, on the literal true only', () => {
    for (const id of ['build-windows', 'build-linux']) {
      // Each also needs the helper jobs whose files it packages (2.1.3-beta.17; arm64 from 2.1.3-beta.19; macOS from
      // 2.1.3-beta.29; Windows on Arm from 2.1.3-beta.30), and build-linux build-windows, whose signed Windows host files it takes.
      const helpers = ['helper-linux', 'helper-linux-arm64', 'helper-darwin', 'helper-windows-arm64']
      expect(release.jobs[id].needs, id).toEqual(id === 'build-windows' ? ['gate', 'ci-reuse', ...helpers] : ['gate', 'ci-reuse', ...helpers, 'build-windows'])
      const steps = suiteStepsOf(id)
      expect(steps.map((s) => s.name), id).toEqual(['Run tests'])
      const cond = steps[0].if
      expect(cond, `${id}: Run tests has no condition`).toBeDefined()
      expect(evalIf(cond, relCtx('beta', 'true')), `${id} beta, reuse`).toBe(false)
      expect(evalIf(cond, relCtx('beta', 'true', true)), `${id} beta dry run, reuse`).toBe(false)
      for (const out of ['false', '', undefined, 'True ', '1', 'yes']) expect(evalIf(cond, relCtx('beta', out)), `${id} beta, reuse=${out}`).toBe(true)
      // Stable and dev run the suite whatever the lookup printed.
      for (const channel of ['stable', 'dev', '']) for (const out of ['true', 'false', undefined]) expect(evalIf(cond, relCtx(channel, out)), `${id} ${channel}, reuse=${out}`).toBe(true)
      // The stable candidate phase is declared on the step as before; on Windows with the temp folder of ci.yml's
      // Windows parts (#924), made before the suite under the same condition.
      const WP1_PHASE = "${{ inputs.channel == 'stable' && !inputs.dry_run && 'candidate' || '' }}"
      const all = release.jobs[id].steps
      const made = all.findIndex((s) => s.id === 'temp')
      const TEMP = '${{ steps.temp.outputs.dir }}'
      expect(steps[0].env).toEqual(id === 'build-windows' ? { TEMP, TMP: TEMP, WP1_PHASE } : { WP1_PHASE })
      expect(made, id).toBe(id === 'build-windows' ? all.indexOf(steps[0]) - 1 : -1)
      if (made >= 0) {
        expect(all[made]).toEqual({ name: 'The temp folder of the tests', id: 'temp', if: cond, run: 'node scripts/ci/test-temp-folder.mjs ${{ runner.temp }}' })
      }
      expect(steps[0].run).toBe('npx vitest run')
    }
  })

  it('nothing else in the release depends on the lookup: no build, signing, notarization, upload or publish step', () => {
    const mentions: string[] = []
    for (const [id, job] of Object.entries(release.jobs)) {
      if (/ci-reuse/.test(String(job.if ?? ''))) mentions.push(`${id} (job)`)
      for (const s of job.steps) if (/ci-reuse/.test(JSON.stringify({ if: s.if, env: s.env, with: s.with, run: s.run }))) mentions.push(`${id}: ${s.name}`)
    }
    expect(mentions).toEqual(['build-windows: The temp folder of the tests', 'build-windows: Run tests', 'build-linux: Run tests'])
    // The jobs that run no suite do not wait for the lookup (build-macos waits for the helper jobs and build-windows
    // from 2.1.3-beta.30, as build-linux does).
    expect(release.jobs['build-macos'].needs).toEqual(['gate', 'helper-linux', 'helper-linux-arm64', 'helper-darwin', 'helper-windows-arm64', 'build-windows'])
    // From 2.1.3-beta.30 (plan L10.5) nothing is published before the installer installed on x64 and Windows on Arm.
    expect(release.jobs.release.needs).toEqual(['build-windows', 'build-macos', 'build-linux', 'install-windows'])
    expect(release.jobs['install-windows'].needs).toEqual(['build-windows'])
    expect(release.jobs.gate.needs).toBeUndefined()
    expect(suiteStepsOf('build-macos')).toEqual([])
  })

  it('what CI ran is what the release would run: the same command on the same runner images, in the workflow the lookup reads', () => {
    expect(CI_WORKFLOW_PATH).toBe('.github/workflows/ci.yml')
    // A PR run is reused only for a PR into a line that already exists and is
    // protected; ci.yml runs on PRs into each of them.
    for (const base of REUSE_PR_BASES) expect(ci.on.pull_request.branches, base).toContain(base)
    expect(REUSE_PR_BASES.some((b) => /[*?]|release/.test(b))).toBe(false)
    // Linux: the Test job's own runner, and the release's command with reporters added.
    const ciOses = ci.jobs.test.strategy!.matrix.os as string[]
    const ciSuite = ci.jobs.test.steps.find((s) => s.name === 'Unit tests')!
    expect(ciOses).toContain(release.jobs['build-linux']['runs-on'])
    expect(ciSuite.run).toBe(`${suiteStepsOf('build-linux')[0].run} ${TEST_JOB_REPORTERS}`)
    // Windows: the parts' runner, and the release's command split into the
    // parts' shards, with reporters added and nothing filtered out (the parts
    // describe above pins the rest of the command).
    // (From 2.1.3-beta.30 the parts run on Windows on Arm as well; the x64 entry is the release's runner.)
    const part = ci.jobs['test-windows-part']
    expect(part['runs-on']).toBe('${{ matrix.os }}')
    expect(part.strategy?.matrix.os).toContain(release.jobs['build-windows']['runs-on'])
    const partRun = part.steps.find((s) => s.name === 'Unit tests')!.run!
    expect(partRun.startsWith(`${suiteStepsOf('build-windows')[0].run} --shard=\${{ matrix.part }}/\${{ matrix.of }} --reporter=`), partRun).toBe(true)
  })

  it('the Windows release job fetches the NSIS compiler before its suite, as the Windows parts do', () => {
    // 2.1.3-beta.9's release (run 44624973440) found no green run to reuse and
    // ran the suite itself; the job had no MAKENSIS, so the makensis tripwire in
    // installer-nsis-behaviour.test.ts failed it. A stable release always runs
    // the suite, so it would have failed the same way.
    const FETCH = 'node scripts/ci/fetch-makensis.mjs'
    const part = ci.jobs['test-windows-part'].steps
    expect(part.findIndex((s) => s.run === FETCH), 'ci.yml Windows parts fetch the compiler').toBeGreaterThanOrEqual(0)
    expect(part.findIndex((s) => s.run === FETCH)).toBeLessThan(part.findIndex((s) => s.name === 'Unit tests'))
    const win = release.jobs['build-windows'].steps
    const fetch = win.findIndex((s) => s.run === FETCH)
    const suite = win.indexOf(suiteStepsOf('build-windows')[0])
    expect(fetch, 'build-windows has no NSIS compiler fetch').toBeGreaterThanOrEqual(0)
    expect(fetch, 'the fetch comes after the install').toBeGreaterThan(win.findIndex((s) => s.name === 'Install dependencies'))
    expect(fetch, 'the fetch comes before the suite').toBeLessThan(suite)
    // Unconditional: a stable or a not-reused beta release needs it, and when
    // the suite is skipped it only warms the cache the installer step reads.
    expect(win[fetch].if).toBeUndefined()
    // Linux and macOS have no makensis probe to feed.
    expect(release.jobs['build-linux'].steps.some((s) => s.run === FETCH)).toBe(false)
    expect(release.jobs['build-macos'].steps.some((s) => s.run === FETCH)).toBe(false)
  })
})

describe('the written rules match (AGENTS.md, CONTRIBUTING.md, the adversarial-review skill, ADR-028)', () => {
  it('no doc still asks for an open-ended review loop or a separate version-bump PR', () => {
    const skill = read('.claude/skills/adversarial-review/SKILL.md')
    expect(skill).not.toMatch(/until a pass returns clean/i)
    expect(skill).not.toMatch(/repeat fix -> re-attack/i)
    expect(skill).toMatch(/one pass, one fix batch, one confirmation/i)
    expect(skill).toMatch(/narrow check of that fix diff/i)
    const agents = read('AGENTS.md')
    expect(agents).toMatch(/## Beta cadence/)
    expect(agents).toMatch(/ADR-028/)
    for (const doc of ['AGENTS.md', 'CONTRIBUTING.md']) {
      const text = read(doc)
      expect(text, doc).toMatch(/one review round/i)
      expect(text, doc).toMatch(/last content PR/i)
      expect(text, doc).toMatch(/reuses? green CI/i)
    }
    expect(read('architecture/decisions/2026-11-14-adr-028-fast-beta-cadence.md')).toMatch(/^# ADR-028: /)
  })

  it('rule 2 says what the one round is off the security paths, and what its two terms mean', () => {
    for (const doc of ['AGENTS.md', 'CONTRIBUTING.md']) {
      const text = read(doc)
      // The change that is not security-sensitive: one independent review, both questions, no loop.
      expect(text, doc).toMatch(/A change that touches no security-sensitive path gets one independent review on the frozen head/)
      expect(text, doc).toMatch(/both what was agreed and whether it is correct and tested/)
      // The two terms the cadence stands on, defined where the rule is.
      expect(text, doc).toMatch(/\*\*Frozen head:\*\* no more commits to the reviewed files once the review starts/)
      expect(text, doc).toMatch(/\*\*Narrow check:\*\* one independent attacker, on the fix diff only/)
    }
    const adr = read('architecture/decisions/2026-11-14-adr-028-fast-beta-cadence.md').replace(/\s+/g, ' ')
    expect(adr).toMatch(/A change that touches no security-sensitive path gets one independent review on the frozen head/)
    expect(adr).toMatch(/for an unattended one the cap of two rounds becomes the round plus at most one narrow check/)
  })

  it('ADR-009 says in its own status line what became of each bound it set, the unattended one included', () => {
    const status = read('architecture/decisions/2026-07-30-adr-009-adversarial-review-for-security-changes.md').split('\n').find((l) => l.startsWith('- **Status:**'))!
    expect(status).toMatch(/Amended by ADR-028/)
    expect(status).toMatch(/interactive/)
    // Point 8 capped an unattended caller at two rounds; the skill now gives it the round and one narrow check.
    expect(status).toMatch(/unattended caller'?s? cap of two rounds is now the one round plus at most one narrow check/)
    // The body is the record as decided; each amended point carries a pointer.
    const body = read('architecture/decisions/2026-07-30-adr-009-adversarial-review-for-security-changes.md')
    expect(body.match(/\(Amended by ADR-028: see Status\.\)/g) ?? []).toHaveLength(2)
    expect(read('.claude/skills/adversarial-review/SKILL.md')).toMatch(/Unattended \/ loop caller: BOUNDED\.\*\* The round, then at most one narrow check/)
  })

  it('no release instruction still runs the version-bumping script on a beta whose bump is already merged', () => {
    // Rule 5: the bump rides in the last content PR. `npm run release -- --beta`
    // without --no-bump bumps again and commits, which also gives the tree a
    // new hash and loses the green-CI reuse of rule 4.
    const cut = /gh workflow run release\.yml --ref beta -f channel=beta/
    const copilot = read('.github/copilot-instructions.md')
    expect(copilot).not.toMatch(/Beta releases: `npm run release -- --beta` from beta branch/)
    expect(copilot).toMatch(cut)
    expect(copilot).toMatch(/last content PR/i)
    for (const line of copilot.split('\n')) if (/npm run release -- --beta/.test(line)) expect(line).toMatch(/--no-bump/)
    const versioning = read('docs/versioning.md')
    const flow = versioning.slice(versioning.indexOf('## End-to-end flow'))
    expect(flow).not.toMatch(/`scripts\/release\.js` \(local bump \+ dispatch\)/)
    expect(flow).toMatch(cut)
    expect(flow).toMatch(/last content PR/i)
    expect(flow).toMatch(/--no-bump/)
    expect(flow).toMatch(/never without `--no-bump`/)
    // AGENTS.md and CONTRIBUTING.md name the same command for the cut.
    expect(read('AGENTS.md')).toMatch(/gh workflow run release\.yml --ref beta -f channel=beta/)
  })

  it('rule 9 is written where the old rule was: a PR into beta needs no desktop-test label, the promotion PR into main does', () => {
    const rule = /Desktop testing is at release level on beta and pre-release on stable,\s+not per PR/
    for (const doc of ['AGENTS.md', 'CONTRIBUTING.md', 'architecture/decisions/2026-11-14-adr-028-fast-beta-cadence.md']) expect(read(doc), doc).toMatch(rule)
    const contributing = read('CONTRIBUTING.md')
    expect(contributing).toMatch(/A PR into `beta` \(or a `release\/\*` line\) needs no label/)
    expect(contributing).toMatch(/A PR into `main` \(the stable promotion, `release\/vX\.Y\.Z` → `main`\) must\s+carry a label/)
    // The old rule, in the words it had: every PR needed the label to merge.
    expect(contributing).not.toMatch(/a PR does not merge on\s+green CI alone/)
    expect(contributing).not.toMatch(/branch protection for `beta`/)
    // The loop skills, their contract and the PR body loop-tree writes no longer
    // send a beta PR to a desktop test or ask a human for the label.
    for (const doc of ['.claude/skills/StartLoop/SKILL.md', '.claude/skills/SessionLoop/SKILL.md', 'docs/loop-autonomy.md', 'scripts/loop-tree.mjs', '.claude/skills/adversarial-review/SKILL.md']) {
      const text = read(doc)
      expect(text, doc).not.toMatch(/after a desktop test/i)
      expect(text, doc).not.toMatch(/appl(y|ies) `desktop-tested`/i)
      expect(text, doc).not.toMatch(/exercised in the desktop app/i)
      expect(text, doc).not.toMatch(/\(desktop-tested[ ,]/)
    }
    // What stays true is still said: a headless run cannot vouch for the screen.
    expect(read('.claude/skills/StartLoop/SKILL.md')).toMatch(/NOT desktop-verified/)
    expect(read('scripts/loop-tree.mjs')).toMatch(/NOT desktop-verified by the loop/)
    // The check reads the PR as it is now, and the docs say what that means for a re-run.
    expect(contributing).toMatch(/reads the pull request as it is now/)
    expect(read('AGENTS.md')).toMatch(/from the PR as it is now/)
  })
})
