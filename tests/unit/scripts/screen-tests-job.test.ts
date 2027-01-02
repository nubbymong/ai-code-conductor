/**
 * screen-tests.yml: the workflow of the end-to-end files that no other workflow
 * starts. Held here: every tests/e2e/*.spec.ts is started by some workflow, so
 * a new file with no job fails; the workflow starts where ci.yml starts its
 * full run; it runs every file of a part on its own, with retries off; its
 * macOS and Linux job runs the Codex rows files and the two mode files the same
 * way; and the stand-in model it starts answers what the real-Codex tests wait
 * for.
 */
import { describe, it, expect, afterEach } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Server } from 'node:http'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { createPlainStandIn, PROMPT, REPLY, ROW_USAGE } from '../../integration/codex-plain-stand-in.mjs'
import { rowPrompt, rowReply } from '../../e2e/helpers/codex-row-judges'

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')

type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown>; shell?: string; 'continue-on-error'?: unknown }
type Part = { part: string; files: string; real_cli?: boolean }
type Job = { if?: unknown; steps: Step[]; strategy?: { matrix: { part: string[]; include: Part[] }; 'fail-fast'?: boolean }; 'runs-on'?: string; 'continue-on-error'?: unknown; permissions?: Record<string, string> }
type Workflow = { on: Record<string, any>; jobs: Record<string, Job>; concurrency?: { group: string; 'cancel-in-progress': unknown }; permissions?: Record<string, string> }
const load = (p: string) => yaml.load(read(p)) as Workflow

const SCREEN = '.github/workflows/screen-tests.yml'
const screen = load(SCREEN)
const ci = load('.github/workflows/ci.yml')
const job = screen.jobs['screen-tests']
const parts = job.strategy!.matrix.include
const rows = screen.jobs['rows-mac-linux']

/** The other workflows that start end-to-end files. */
const OTHER_WORKFLOWS = ['ci.yml', 'update-mac-linux.yml', 'guide-walks.yml', 'way-back.yml']
/** A spec file no workflow starts, by name, each with its reason. */
const NO_JOB: Record<string, string> = {}

/** Every end-to-end test file in the tree, as a workflow names it. */
function specFiles(dir = 'tests/e2e'): string[] {
  return readdirSync(resolve(ROOT, dir)).flatMap((name) => {
    const at = `${dir}/${name}`
    if (statSync(resolve(ROOT, at)).isDirectory()) return specFiles(at)
    return name.endsWith('.spec.ts') ? [at] : []
  }).sort()
}

/** The spec files a workflow's steps start: each one named on a command line that runs `playwright test`. */
function startedBy(wf: Workflow): string[] {
  const out: string[] = []
  for (const j of Object.values(wf.jobs)) {
    for (const s of j.steps ?? []) {
      for (const line of String(s.run ?? '').replace(/\\\n/g, ' ').split('\n')) {
        if (line.trim().startsWith('#') || !line.includes('playwright test ')) continue
        for (const m of line.matchAll(/tests\/e2e\/[\w./-]+?\.spec\.ts/g)) out.push(m[0])
      }
    }
  }
  return out
}

const screenFiles = (of: Part[] = parts) => of.flatMap((p) => p.files.split(/\s+/).filter(Boolean)).map((n) => `tests/e2e/${n}.spec.ts`)

/** The files no workflow starts, and the names a workflow has that are no file. */
function judge(all: string[], started: string[]): { unstarted: string[]; missing: string[] } {
  return {
    unstarted: all.filter((f) => !started.includes(f) && !(f in NO_JOB)),
    missing: [...new Set(started.filter((f) => !all.includes(f)))],
  }
}

const elsewhere = OTHER_WORKFLOWS.flatMap((f) => startedBy(load(`.github/workflows/${f}`)))

describe('every end-to-end file is started by a workflow', () => {
  it('screen-tests.yml and ci.yml, update-mac-linux.yml, guide-walks.yml and way-back.yml together start every tests/e2e spec file', () => {
    const all = specFiles()
    expect(all.length).toBeGreaterThan(20)
    expect(elsewhere.length, 'the other workflows start no file: the reading of them is broken').toBeGreaterThan(20)
    const { unstarted, missing } = judge(all, [...screenFiles(), ...elsewhere])
    expect(unstarted, `no workflow starts these: add each to a part of ${SCREEN}, or to a job of another workflow`).toEqual([])
    expect(missing, 'a workflow names a spec file that is not there').toEqual([])
    for (const [file, reason] of Object.entries(NO_JOB)) {
      expect(all, `${file} is excepted and is not there`).toContain(file)
      expect(reason.length, `${file} is excepted with no reason`).toBeGreaterThan(0)
    }
  })

  it('the check can fail: a file with no job, a name taken out of the workflow, and a name that is no file are each reported', () => {
    const all = specFiles()
    const started = [...screenFiles(), ...elsewhere]
    expect(judge([...all, 'tests/e2e/brand-new.spec.ts'], started).unstarted).toEqual(['tests/e2e/brand-new.spec.ts'])
    const one = screenFiles().find((f) => !elsewhere.includes(f))!
    expect(judge(all, started.filter((f) => f !== one)).unstarted).toEqual([one])
    expect(judge(all, [...started, 'tests/e2e/gone.spec.ts']).missing).toEqual(['tests/e2e/gone.spec.ts'])
    // The reading of a workflow: a command split over two lines counts, a comment does not.
    const wf: Workflow = { on: {}, jobs: { a: { steps: [{ run: '# npx playwright test tests/e2e/a.spec.ts\nnpx playwright test \\\n  tests/e2e/b.spec.ts tests/e2e/c.spec.ts --retries=0\necho tests/e2e/d.spec.ts' }] } } }
    expect(startedBy(wf)).toEqual(['tests/e2e/b.spec.ts', 'tests/e2e/c.spec.ts'])
  })

  it('names each of its files once, and each part has files', () => {
    const files = screenFiles()
    expect(files.length).toBe(new Set(files).size)
    expect(job.strategy!.matrix.part).toEqual(parts.map((p) => p.part))
    for (const p of parts) expect(screenFiles([p]).length, p.part).toBeGreaterThan(0)
  })
})

type PrOpts = { labels?: string[]; label?: string; changes?: Record<string, unknown> }
const pr = (action: string, { labels = [], label, changes }: PrOpts = {}): GhaContext => ({
  github: {
    event_name: 'pull_request', run_id: 5001, run_attempt: 1,
    event: { action, ...(label ? { label: { name: label } } : {}), ...(changes ? { changes } : {}), pull_request: { number: 12, labels: labels.map((name) => ({ name })) } },
  },
  inputs: {},
})
const other = (event_name: 'push' | 'workflow_dispatch', run_id = 7001): GhaContext => ({ github: { event_name, run_id, run_attempt: 1, event: {} }, inputs: {} })

const PR_EVENTS: Array<[string, GhaContext]> = ['opened', 'synchronize', 'reopened', 'labeled', 'unlabeled', 'edited'].flatMap((action) =>
  [[], ['ci-run'], ['other'], ['ci-run', 'other']].flatMap((labels) =>
    [undefined, 'ci-run', 'other'].flatMap((label) =>
      [undefined, { base: { ref: { from: 'beta' } } }, { title: { from: 'old' } }].map((changes): [string, GhaContext] =>
        [`${action} labels=${labels.join('+')} label=${label ?? '-'} changes=${changes ? Object.keys(changes)[0] : '-'}`, pr(action, { labels, label, changes })]))))

describe('when screen-tests.yml starts', () => {
  it('on a pull request as ci.yml does, by hand, and on a push to probe/screen-tests only', () => {
    expect(screen.on.pull_request).toEqual(ci.on.pull_request)
    expect(screen.on.push).toEqual({ branches: ['probe/screen-tests'] })
    expect(Object.keys(screen.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch'])
  })

  it("its job runs on exactly the pull request events ci.yml's Test jobs run on, and on every push and dispatch it gets", () => {
    let started = 0
    for (const [what, ctx] of PR_EVENTS) {
      const full = evalIf(ci.jobs.test.if, ctx)
      expect(evalIf(job.if, ctx), what).toBe(full)
      expect(evalIf(rows.if, ctx), what).toBe(full)
      expect(evalIf(ci.jobs['test-windows-part'].if, ctx), what).toBe(full)
      if (full) started++
    }
    expect(started).toBeGreaterThan(0)
    expect(started).toBeLessThan(PR_EVENTS.length)
    expect(evalIf(job.if, other('push'))).toBe(true)
    expect(evalIf(job.if, other('workflow_dispatch'))).toBe(true)
    expect(evalIf(rows.if, other('push'))).toBe(true)
    expect(evalIf(rows.if, other('workflow_dispatch'))).toBe(true)
  })

  it('has a concurrency group of its own, shared and cancelled as ci.yml does it', () => {
    const group = (wf: Workflow, ctx: GhaContext) => String(evalValue(wf.concurrency!.group, ctx))
    for (const [what, ctx] of [...PR_EVENTS, ['push', other('push')], ['dispatch', other('workflow_dispatch', 9001)]] as Array<[string, GhaContext]>) {
      expect(group(screen, ctx), what).toBe(group(ci, ctx).replace(/^ci-/, 'screen-tests-'))
      expect(evalIf(screen.concurrency!['cancel-in-progress'], ctx), what).toBe(evalIf(ci.concurrency!['cancel-in-progress'], ctx))
    }
  })
})

describe('how screen-tests.yml runs', () => {
  const runStep = job.steps.find((s) => s.name === 'Run each file on its own')!

  it('reads only, holds no secret, leaves no token on disk and pins every action to the commit ci.yml pins', () => {
    expect(screen.permissions).toEqual({ contents: 'read' })
    expect(job.permissions).toBeUndefined()
    expect(read(SCREEN)).not.toContain('secrets.')
    const pinned = new Set(Object.values(ci.jobs).flatMap((j) => (j.steps ?? []).map((s) => s.uses ?? '')).filter((u) => /@[0-9a-f]{40}$/.test(u)))
    const uses = job.steps.map((s) => s.uses).filter((u): u is string => !!u)
    expect(uses.length).toBe(3)
    for (const u of uses) expect([...pinned], u).toContain(u)
    expect(job.steps.find((s) => s.uses?.startsWith('actions/checkout@'))!.with).toEqual({ 'persist-credentials': false })
    for (const s of job.steps) expect(String(s.run ?? ''), s.name).not.toContain('${{')
  })

  it('runs on windows-2025, every part to its end, and no step forgives a failure', () => {
    expect(job['runs-on']).toBe('windows-2025')
    expect(job.strategy!['fail-fast']).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    for (const s of job.steps) expect(s['continue-on-error'], s.name).toBeUndefined()
  })

  it('runs each file of its part alone with retries off, judges its report, goes on after a red one and ends red', () => {
    const run = runStep.run!
    expect(runStep.shell).toBe('bash')
    expect(runStep.env!.FILES).toBe('${{ matrix.files }}')
    expect(run).toContain('for name in $FILES; do')
    const loop = run.slice(run.indexOf('for name in $FILES; do'), run.indexOf('\ndone', run.indexOf('for name in $FILES; do')))
    expect(loop).toContain('npx playwright test "tests/e2e/$name.spec.ts" --retries=0 --workers=1 --reporter=list,json')
    expect(loop).toContain('PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/$name.json"')
    expect(loop).toContain('node scripts/ci/playwright-no-retry.mjs "$OUT/$name.json" || ok=false')
    expect(loop).toContain('stats.skipped')
    // bash runs the step with -e: every command of the loop that can fail is caught, so no file is left unrun.
    for (const line of loop.split('\n').map((l) => l.trim()).filter((l) => /(^|\s)(npx|node)\s/.test(l))) expect(line, line).toMatch(/\|\| ok=false$/)
    // No shell `exit` inside the loop: it would leave the files after it unrun.
    expect(loop).not.toMatch(/(^|;|&&|\|\|)\s*exit\b/m)
    expect(run.trimEnd()).toMatch(/if \[ -n "\$red" \]; then\n\s*echo "red files:\$red"\n\s*exit 1\n\s*fi$/)
  })

  it("keeps each part's reports for 30 days, whatever the run's end", () => {
    const keep = job.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!
    expect(keep.if).toBe('always()')
    expect(keep.with).toEqual({ name: 'screen-tests-${{ matrix.part }}', path: '${{ runner.temp }}/screen-tests', 'retention-days': 30, 'if-no-files-found': 'error' })
    expect(runStep.env!.OUT).toBe('${{ runner.temp }}/screen-tests')
  })

  it('the part that runs the real launch and the rows installs the real CLI and starts the stand-in model, and only that part', () => {
    expect(parts.filter((p) => p.files.split(/\s+/).includes('codex-real-launch'))).toEqual(parts.filter((p) => p.real_cli))
    expect(parts.filter((p) => p.files.split(/\s+/).includes('codex-rows'))).toEqual(parts.filter((p) => p.real_cli))
    expect(parts.filter((p) => p.files.split(/\s+/).includes('codex-setup-rows'))).toEqual(parts.filter((p) => p.real_cli))
    expect(parts.filter((p) => p.real_cli).length).toBe(1)
    const installs = job.steps.filter((s) => /npm install --global --prefix/.test(s.run ?? ''))
    expect(installs.length).toBe(1)
    expect(installs[0].if).toBe('matrix.real_cli')
    for (const line of installs[0].run!.split('\n').filter((l) => l.includes('npm install'))) {
      expect(line).toContain('--ignore-scripts')
      expect(line).toContain('--cache "$RUNNER_TEMP/npm-codex-cache"')
    }
    expect(runStep.run).toContain('node tests/integration/codex-plain-stand-in.mjs "$RUNNER_TEMP/stand-in.url"')
    expect(runStep.run).toContain('export CCC_E2E_FAKE_MODEL_URL')
  })
})

describe('the macOS and Linux job of the Codex rows and mode files', () => {
  const run = rows.steps.find((s) => s.name === 'Run the rows')!

  it('is one job on each of the two systems, reading only, pinned as ci.yml pins, with no failure forgiven', () => {
    expect((rows.strategy!.matrix as unknown as { os: string[] }).os).toEqual(['ubuntu-24.04', 'macos-15'])
    expect(rows['runs-on']).toBe('${{ matrix.os }}')
    expect(rows.strategy!['fail-fast']).toBe(false)
    expect(rows.permissions).toBeUndefined()
    expect(rows['continue-on-error']).toBeUndefined()
    const pinned = new Set(Object.values(ci.jobs).flatMap((j) => (j.steps ?? []).map((s) => s.uses ?? '')).filter((u) => /@[0-9a-f]{40}$/.test(u)))
    const uses = rows.steps.map((s) => s.uses).filter((u): u is string => !!u)
    expect(uses.length).toBe(4)
    for (const u of uses) expect([...pinned], u).toContain(u)
    expect(rows.steps.find((s) => s.uses?.startsWith('actions/checkout@'))!.with).toEqual({ 'persist-credentials': false })
    for (const s of rows.steps) {
      expect(s['continue-on-error'], s.name).toBeUndefined()
      expect(String(s.run ?? ''), s.name).not.toContain('${{')
    }
  })

  it('runs the two rows files with retries off and judges their report: no retry, nothing skipped', () => {
    expect(run.shell).toBe('bash')
    expect(run.run).toContain('npx playwright test tests/e2e/codex-rows.spec.ts tests/e2e/codex-setup-rows.spec.ts --retries=0 --workers=1 --reporter=list,json')
    expect(run.run).toContain('node scripts/ci/playwright-no-retry.mjs "$OUT/codex-rows.json" || ok=false')
    expect(run.run).toContain('stats.skipped')
    expect(run.run).toContain('xvfb-run')
    expect(run.run).toMatch(/if \[ "\$ok" != true \]; then\n\s*echo '::error::red: codex-rows'\n\s*exit 1\n\s*fi$/m)
  })

  it('runs the two mode files in the same job, each on its own with retries off and its report judged, also after red rows', () => {
    const mode = rows.steps.find((s) => s.name === 'Run the mode files')!
    expect(run.id).toBe('rows')
    expect(rows.steps.indexOf(mode)).toBe(rows.steps.indexOf(run) + 1)
    expect(mode.if).toBe("${{ !cancelled() && steps.rows.outcome != 'skipped' }}")
    expect(mode.shell).toBe('bash')
    expect(mode.env!.OUT).toBe(run.env!.OUT)
    const named = /for name in ([\w -]+); do/.exec(mode.run!)![1].split(' ')
    expect(named).toEqual(['codex-mode-restart', 'codex-mode-enable-disable'])
    // The same files the codex part runs on Windows.
    const codex = parts.find((p) => p.part === 'codex')!.files.split(/\s+/)
    for (const name of named) expect(codex).toContain(name)
    const loop = mode.run!.slice(mode.run!.indexOf('for name in '), mode.run!.indexOf('\ndone', mode.run!.indexOf('for name in ')))
    expect(loop).toContain('npx playwright test "tests/e2e/$name.spec.ts" --retries=0 --workers=1 --reporter=list,json')
    expect(loop).toContain('PLAYWRIGHT_JSON_OUTPUT_NAME="$OUT/$name.json" ${display[@]+"${display[@]}"}')
    expect(loop).toContain('node scripts/ci/playwright-no-retry.mjs "$OUT/$name.json" || ok=false')
    expect(loop).toContain('stats.skipped')
    for (const line of loop.split('\n').map((l) => l.trim()).filter((l) => /(^|\s)(npx|node)\s/.test(l))) expect(line, line).toMatch(/\|\| ok=false$/)
    expect(loop).not.toMatch(/(^|;|&&|\|\|)\s*exit\b/m)
    expect(mode.run).toContain('xvfb-run')
    expect(mode.run!.trimEnd()).toMatch(/if \[ -n "\$red" \]; then\n\s*echo "red files:\$red"\n\s*exit 1\n\s*fi$/)
  })

  it('installs the two real CLIs with no install script and starts the stand-in model', () => {
    const installs = rows.steps.filter((s) => /npm install --global --prefix/.test(s.run ?? ''))
    expect(installs.length).toBe(1)
    const lines = installs[0].run!.split('\n').filter((l) => l.includes('npm install'))
    expect(lines.length).toBe(2)
    for (const line of lines) {
      expect(line).toContain('--ignore-scripts')
      expect(line).toContain('--cache "$RUNNER_TEMP/npm-codex-cache"')
    }
    expect(run.run).toContain('node tests/integration/codex-plain-stand-in.mjs "$RUNNER_TEMP/stand-in.url"')
    expect(run.run).toContain('export CCC_E2E_FAKE_MODEL_URL')
    expect(run.env!.CCC_E2E_REAL_CODEX).toContain('steps.at_minimum.outputs.bin')
    expect(run.env!.CCC_E2E_REAL_CODEX).toContain('steps.at_pinned.outputs.bin')
  })

  it("keeps each system's report, whatever the run's end", () => {
    const keep = rows.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))!
    expect(keep.if).toBe('always()')
    expect(keep.with).toEqual({ name: 'codex-rows-${{ matrix.os }}', path: '${{ runner.temp }}/codex-rows', 'retention-days': 30, 'if-no-files-found': 'error' })
  })
})

describe('the stand-in model of the real-Codex tests', () => {
  let server: Server | null = null
  afterEach(async () => {
    const s = server
    server = null
    if (s) await new Promise<void>((done) => { s.close(() => done()); s.closeAllConnections() })
  })

  it('answers the prompt the test types with the line it waits for, and anything else with ok', async () => {
    const spec = read('tests/e2e/codex-real-launch.spec.ts')
    expect(spec).toContain(`const PROMPT = '${PROMPT}'`)
    expect(spec).toContain(`const REPLY = '${REPLY}'`)
    const said: string[] = []
    server = createPlainStandIn((line: string) => said.push(line)) as Server
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`
    const post = async (text: string) => (await fetch(`${base}/responses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text }] }] }) })).text()
    const answered = await post(`${PROMPT}`)
    expect(answered).toContain(`"text":"${REPLY} (stand-in)"`)
    expect(answered).toContain('event: response.completed')
    expect(await post('hello')).toContain('"text":"ok"')
    expect((await fetch(`${base}/models`)).status).toBe(404)
    expect(said).toEqual(['POST /v1/responses: the prompt, answered', 'POST /v1/responses: another request, ok', 'GET /v1/models: nothing here'])
  })

  it("answers each of the rows test's prompts with its own line and figures, by the last one a history holds", async () => {
    const said: string[] = []
    server = createPlainStandIn((line: string) => said.push(line)) as Server
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', () => done()))
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`
    const message = (text: string) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] })
    const post = async (...texts: string[]) => (await fetch(`${base}/responses`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm', input: texts.map(message) }) })).text()
    const usage = (answer: string) => {
      const data = /event: response\.completed\ndata: (.*)/.exec(answer)![1]
      const u = JSON.parse(data).response.usage
      return [u.input_tokens, u.input_tokens_details.cached_tokens, u.output_tokens, u.total_tokens]
    }
    for (const [tag, [input, cached, output]] of Object.entries(ROW_USAGE)) {
      const answered = await post('<environment>', rowPrompt(tag))
      expect(answered, tag).toContain(`"text":"${rowReply(tag)} (stand-in)"`)
      expect(usage(answered), tag).toEqual([input, cached, output, input + output])
    }
    expect(await post(rowPrompt('A1'), rowPrompt('A2'), 'context')).toContain(`"text":"${rowReply('A2')} (stand-in)"`)
    expect(said[0]).toBe('POST /v1/responses: the rows prompt A1, answered')
    // No two turns of a run carry the same figures, in any of the three kinds.
    for (const i of [0, 1, 2]) expect(new Set(Object.values(ROW_USAGE).map((u) => u[i])).size).toBe(Object.keys(ROW_USAGE).length)
  })
})
