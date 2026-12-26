import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Snap e2e (os) job of ci.yml (plan 2.1.3-beta.16, section A1).
 * It builds the helper and the app and presses Snap on the
 * GitHub Windows runner's own desktop, so it must start ONLY on a dispatch that
 * names it, never on a pull request or a push, and must not be one of the
 * checks a PR or the release gate waits for: it is section evidence, like a
 * test-machine line. Playwright must run with retries off, and a run the
 * report shows as retried or flaky must fail the job (rule 27). Its condition
 * is EVALUATED here for each event, as probe-p21-job.test.ts does.
 *
 * Not checked here: what the spec asserts (the dispatch shows it), the
 * scripts' judging (snap-e2e-scripts.test.ts), and the steps' bash beyond the
 * flags they pass.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'working-directory'?: string; 'continue-on-error'?: unknown }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; env?: Record<string, unknown>; steps: Step[]; strategy?: { matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['snap-e2e']

/** The checks the branch rulesets require (as in ci-cadence.test.ts). */
const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']
const OSES = ['windows-2025']
const SPEC = 'tests/e2e/snap-windows.spec.ts'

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
  expect(job, 'ci.yml has no `snap-e2e` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const names = () => job.steps.map((s) => String(s.name ?? s.uses))

describe('ci.yml: the Snap e2e job runs only on a dispatch that names it', () => {
  it('exists, as Snap e2e (windows-2025), on the Windows runner only', () => {
    expect(job, 'ci.yml has no `snap-e2e` job').toBeDefined()
    expect(job.strategy?.matrix.os).toEqual(OSES)
    expect(OSES.map((os) => String(evalValue(job.name, { matrix: { os } })))).toEqual(['Snap e2e (windows-2025)'])
    expect(OSES.map((os) => String(evalValue(job['runs-on'], { matrix: { os } })))).toEqual(['windows-2025'])
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Snap e2e')).map(([id]) => id)).toEqual(['snap-e2e'])
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push()), 'push').toBe(false)
  })

  it('starts on a dispatch with snap_e2e set, and on no other dispatch', () => {
    expect(runs(dispatch({ conformance_prove_red: false, snap_e2e: true }))).toBe(true)
    expect(runs(dispatch({ conformance_prove_red: false, snap_e2e: false }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'snap_e2e')
    expect(others.length, 'the other inputs are read from the workflow').toBeGreaterThan(2)
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(runs(dispatch(all))).toBe(false)
    expect(runs(dispatch({ ...all, snap_e2e: true }))).toBe(true)
  })

  it('does not start the Probe P21 or the Probe P19 job, and neither of their dispatches starts it', () => {
    expect(evalIf(ci.jobs['probe-p21'].if, dispatch({ snap_e2e: true }))).toBe(false)
    expect(evalIf(ci.jobs['probe-p19'].if, dispatch({ snap_e2e: true }))).toBe(false)
    expect(runs(dispatch({ probe_p21: true }))).toBe(false)
    expect(runs(dispatch({ probe_p19: true }))).toBe(false)
  })

  it('is named by one boolean dispatch input that is off unless set', () => {
    const input = ci.on.workflow_dispatch.inputs.snap_e2e
    expect(input, 'no snap_e2e dispatch input').toBeDefined()
    expect(input.type).toBe('boolean')
    expect(input.default).toBe(false)
    expect(input.required).toBe(false)
  })

  it('is none of the required checks, not a Test job, not needed by any job, and not in release.yml or the release gate', () => {
    for (const os of OSES) {
      const name = String(evalValue(job.name, { matrix: { os } }))
      expect(REQUIRED_CHECKS).not.toContain(name)
      expect(name.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(name)).toBe(false)
    }
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('snap-e2e'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    expect(read('.github/workflows/release.yml')).not.toMatch(/snap[-_]e2e|snap-windows/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/snap[-_ ]e2e|snap-windows/i)
  })
})

describe('ci.yml: the Snap e2e job only reads, runs Playwright once per test, and keeps its readings', () => {
  it('has read-only permissions, no secret anywhere, and a checkout that leaves no token on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
  })

  it('pins every action by commit', () => {
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBeGreaterThanOrEqual(3)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
  })

  it('reads no expression in a shell line, and no runner value in the job env', () => {
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    expect(JSON.stringify(job.env ?? {})).not.toContain('runner.')
  })

  // continue-on-error is a key of the step, never text of its command: a
  // red or retried Playwright run, or the step that fails the job on one,
  // with that key set leaves the job green.
  it('2.1.3-beta.43: the start measure reads the build under test alone: no earlier commit is fetched or built', () => {
    const run = step('Measure the start and the first open of the canvas')
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['PLAYWRIGHT_JSON_OUTPUT_NAME', 'START_MEASURE_OUT', 'START_RESULTS'])
    expect(job.steps.filter((s) => /git (fetch|worktree)|electron-vite build/.test(String(s.run ?? '')))).toEqual([])
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(String(run.name)))
  })

  it('has no step that continues on error, so a red check or a red no-retry check fails the job', () => {
    for (const s of job.steps) expect(s['continue-on-error'], String(s.name ?? s.uses)).toBeUndefined()
  })

  it('builds the helper in release with the lock file and checks its imports, installs as the Windows test jobs do, and builds the app, before Playwright runs', () => {
    const build = step('Build the helper')
    // 2.1.3-beta.38: and the fake CLI, which the crash keepers check runs as Claude Code.
    expect(build.run).toBe('cargo build --locked --release --bin aicc-helper --bin aicc-fake-cli')
    expect(build['working-directory']).toBe('helper')
    expect(step('Check the helper carries its own C runtime').run).toBe('node scripts/check-pe-imports.mjs helper/target/release/aicc-helper.exe')
    expect(step('Install dependencies').run).toBe('npm ci --ignore-scripts')
    expect(step('Install Electron binary').run).toBe('node node_modules/electron/install.js')
    expect(step('Build the app').run).toBe('npm run build')
    const order = ['Build the helper (release)', 'Check the helper carries its own C runtime', 'Install dependencies', 'Install Electron binary', 'Build the app', 'Capture from a basic-user token', 'Run the Snap end-to-end check', 'Fail a run Playwright retried or reported flaky', 'Upload the readings and the report']
    const at = order.map((n) => names().indexOf(n))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('runs the one spec with retries off and one worker, handing it the built helper', () => {
    const run = step('Run the Snap end-to-end check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
    // The flag that turns playwright.config.ts's one retry off, and no other retry setting.
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    // The JSON report the next step reads is written where it reads it.
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(step('Fail a run Playwright retried').env?.REPORT)
    expect(String(run.env?.SNAP_E2E_HELPER)).toMatch(/helper\\target\\release\\aicc-helper\.exe$/)
    expect(String(run.env?.SNAP_E2E_OUT)).toBe('${{ runner.temp }}/snap-e2e')
    expect(read(SPEC)).toContain('SNAP_E2E_HELPER')
  })

  // Plan 2.1.3-beta.18, section 7.5: the spec's Codex tab
  // runs Codex 0.157.1 from npm, installed as the Probe P19 job installs it.
  it('installs Codex 0.157.1 from npm into a prefix and a cache of its own with scripts off, before Playwright runs, and hands the spec that prefix', () => {
    const install = step('Install Codex 0.157.1 into its own prefix')
    expect(install.shell).toBe('bash')
    expect(String(install.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "@openai/codex@$CODEX_VERSION"')
    expect(install.env?.CODEX_VERSION).toBe('0.157.1')
    expect(install.env?.PREFIX).toBe('${{ runner.temp }}/snap-codex')
    expect(install.env?.NPM_CACHE).toBe('${{ runner.temp }}/npm-snap-codex-cache')
    expect(names().indexOf('Install Codex 0.157.1 into its own prefix')).toBeLessThan(names().indexOf('Run the Snap end-to-end check'))
    expect(step('Run the Snap end-to-end check').env?.SNAP_E2E_CODEX).toBe(install.env?.PREFIX)
    expect(read(SPEC)).toContain('SNAP_E2E_CODEX')
  })

  it('fails the job when the report shows a retried, flaky or failed test, even after a red Playwright step', () => {
    const check = step('Fail a run Playwright retried or reported flaky')
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
  })

  it('reads one capture from a basic-user token, as a measurement, into the folder it uploads', () => {
    const basic = step('Capture from a basic-user token')
    expect(String(basic.run).trim()).toBe('node scripts/ci/snap-basic-user.mjs --helper helper/target/release/aicc-helper.exe --out "$SNAP_OUT/basic-user"')
    expect(basic.shell).toBe('bash')
    expect(basic.env?.SNAP_OUT).toBe('${{ runner.temp }}/snap-e2e')
  })

  it('uploads the readings and the report as snap-e2e-<os> even when a step failed', () => {
    const upload = step('Upload the readings')
    expect(String(upload.uses)).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('snap-e2e-${{ matrix.os }}')
    expect(String(upload.with?.path)).toContain(String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT))
  })

  it('has a job timeout, which no step raises', () => {
    // Since 2.1.3-beta.21 (plan phase 2, 2.3) set per dispatch from the press
    // count times each test's bound plus the build: 45 for parts one and
    // two, then what the paste part adds (its path-route
    // group left `gate`). Playwright gives every beforeAll, afterAll and test
    // a slot of its own at the project timeout unless it sets one (worker
    // timeSlot, 1.63), so a close hook counts. The Accounts layout check and
    // the window motion check were not in the sum; each adds its slots
    // as the tab toast layout check does (lane L19)
    // and the sidebar refresh shots do (lane L16).
    // Every figure below is read from the specs.
    const minutes = (paste: string) => Number(evalValue(job['timeout-minutes'], dispatch({ snap_e2e: true, snap_e2e_paste: paste })))
    const MIN = 60_000
    const config = Number(/^\s*timeout:\s*(\d[\d_]*)/m.exec(read('playwright.config.ts'))?.[1]?.replace(/_/g, ''))
    expect(config, 'the project timeout in playwright.config.ts').toBe(30_000)
    // One spec file: its hooks and tests, and the bounds they set themselves. A spec may also bound its whole describe
    // (`test.describe.configure({ mode: 'serial', timeout })`, once): that is the bound of every slot of the file with none
    // of its own, a close hook included (a ceiling: a hook that sets none may take the project's, which is shorter).
    const slots = (file: string) => {
      const src = read(file)
      expect(src, `${file}: a shape this count does not hold for`).not.toMatch(/test\.(beforeEach|afterEach|slow)\(/)
      const described = [...src.matchAll(/\.configure\(\{[^}]*\btimeout:\s*(\d[\d_]*)/g)].map((m) => Number(m[1].replace(/_/g, '')))
      expect(described.length, `${file}: more than one describe bound`).toBeLessThanOrEqual(1)
      const hooks = (src.match(/^\s*test\.(beforeAll|afterAll)\(/gm) ?? []).length
      const tests = (src.match(/^\s*test\(/gm) ?? []).length
      const own = [...src.matchAll(/test\.setTimeout\((\d[\d_]*)\)/g)].map((m) => Number(m[1].replace(/_/g, '')))
      expect(own.length, `${file}: more bounds than slots`).toBeLessThanOrEqual(hooks + tests)
      const described0 = described[0]
      return { hooks, tests, own, described: described0, ms: own.reduce((a, b) => a + b, 0) + (hooks + tests - own.length) * (described0 ?? config) }
    }
    const accounts = slots('tests/e2e/accounts-page.spec.ts')
    expect({ hooks: accounts.hooks, tests: accounts.tests, own: accounts.own }, 'the Accounts spec: two hooks and three tests, all at the config\'s timeout').toEqual({ hooks: 2, tests: 3, own: [] })
    expect(accounts.ms / MIN).toBe(2.5)
    const motion = slots('tests/e2e/window-motion.spec.ts')
    expect({ hooks: motion.hooks, tests: motion.tests, own: motion.own }, 'the motion spec: its start hook, then its three tests (the third, 2.1.3-beta.42, the waiting part\'s loops, bound 120 s); its close hook takes the config\'s').toEqual({ hooks: 2, tests: 3, own: [150_000, 180_000, 270_000, 120_000] })
    // 2.1.3-beta.43 (#860): the second test waits for a quiet tab's working chip to go, so its bound is 270 s, where it was 180.
    expect(motion.ms / MIN).toBe(12.5)
    const toast = slots('tests/e2e/tab-toast.spec.ts')
    expect({ hooks: toast.hooks, tests: toast.tests, own: toast.own }, 'the toast spec: its start hook, then its seven tests, four of them with a bound of their own; its close hook takes the config\'s').toEqual({ hooks: 2, tests: 7, own: [150_000, 60_000, 60_000, 60_000, 60_000] })
    expect(toast.ms / MIN).toBe(8.5)
    const sidebar = slots('tests/e2e/sidebar-refresh.spec.ts')
    // 2.1.3-beta.33 lane SB: three more shots of the sidebar v8 (Saved, the
    // search and the compact view), each at the config timeout.
    // 2.1.3-beta.42 (REACH41 PR 7): a second describe, the Left running group in an app of its own: a start hook with a bound of 150 s, three
    // tests at the config timeout, and its close hook at the config timeout too.
    expect({ hooks: sidebar.hooks, tests: sidebar.tests, own: sidebar.own }, 'the sidebar refresh spec: its start hook, then its seven shots, each at the config timeout, as its close hook is; then the Left running describe, its own start hook, three tests and its close hook').toEqual({ hooks: 4, tests: 10, own: [150_000, 150_000] })
    expect(sidebar.ms / MIN).toBe(11)
    // 2.1.3-beta.36 lane SVB: the Services usage shots, its start hook and
    // one test with bounds of their own.
    const services = slots('tests/e2e/services-sentinel-v4.spec.ts')
    // Moved (STAT40, 2.1.3-beta.40): two tests more, the Slow shots (dark and light of This week and
    // of Freezes today), each with a bound of its own: 8 min, where it was 6; then a third, the lost-session
    // part's shots in each state (dark and light, at 1600 and 1280) with a bound of 90 s: 9.5 min; then (third review round) a
    // ninth, the same part on a folded bar, bound 90 s too: 11 min; then (QUITTIME40, 2.1.3-beta.40) a tenth, the user's Close all in a second
    // app with the first closed by the e2e quit, bound 120 s: 13 min. 2.1.3-beta.43 (#850) adds two, Slow with two added
    // machines and a note with a reason, each bound 60 s: 15 min.
    expect({ hooks: services.hooks, tests: services.tests, own: services.own }, 'the Services usage spec: its start hook, then its twelve tests, eight with a bound of their own; its close hook takes the config\'s').toEqual({ hooks: 2, tests: 12, own: [150_000, 60_000, 60_000, 60_000, 60_000, 60_000, 90_000, 90_000, 120_000] })
    expect(services.ms / MIN).toBe(15)
    // 2.1.3-beta.36 lane SVS: the Sentinel shots, its start hook bound and
    // five tests at the config timeout.
    const sentinel = slots('tests/e2e/sentinel-v4.spec.ts')
    expect({ hooks: sentinel.hooks, tests: sentinel.tests, own: sentinel.own }, 'the Sentinel spec: its start hook, then its five tests at the config timeout, as its close hook is').toEqual({ hooks: 2, tests: 5, own: [150_000] })
    expect(sentinel.ms / MIN).toBe(5.5)
    // 2.1.3-beta.40, lane LOGS40 PR 1: the Logs shots, its start hook bound
    // and three tests at the config timeout, as its close hook is; PR 4 adds a
    // fourth, the Settings Logs group and its Keep for dialog, at the config timeout too. 2.1.3-beta.42 (WAIT42 PR 4) adds a
    // fifth, a job's busy heard by main while its 50 s call runs, in an app of its own, bound 180 s.
    const logs = slots('tests/e2e/logs-page.spec.ts')
    expect({ hooks: logs.hooks, tests: logs.tests, own: logs.own }, 'the Logs spec: its start hook, then its four tests at the config timeout, as its close hook is, and the busy check with a bound of its own').toEqual({ hooks: 2, tests: 5, own: [150_000, 180_000] })
    expect(logs.ms / MIN).toBe(8)
    // 2.1.3-beta.36, Command buttons v1 PR 2: the command button shots, its
    // start hook bound and three tests at the config timeout; 2.1.3-beta.38
    // adds a fourth, the notes list, at the config timeout too.
    const commandButtons = slots('tests/e2e/command-buttons.spec.ts')
    expect({ hooks: commandButtons.hooks, tests: commandButtons.tests, own: commandButtons.own }, 'the command button spec: its start hook, then its four tests at the config timeout, as its close hook is').toEqual({ hooks: 2, tests: 4, own: [150_000] })
    expect(commandButtons.ms / MIN).toBe(5)
    // 2.1.3-beta.39, the config editor (CFG39 PR 1): its start hook bound,
    // seven tests, one with a bound of its own (the Terminal config's launch),
    // and a close hook at the config timeout.
    const configEditor = slots('tests/e2e/config-editor.spec.ts')
    expect({ hooks: configEditor.hooks, tests: configEditor.tests, own: configEditor.own }, 'the config editor spec: its start hook, then its seven tests, one with a bound of its own; its close hook takes the config\'s').toEqual({ hooks: 2, tests: 7, own: [150_000, 180_000] })
    expect(configEditor.ms / MIN).toBe(9)
    // 2.1.3-beta.37, Cloud Agents retired: the page check, two hooks and
    // three tests. From 2.1.3-beta.39 the page is the Orchestration preview:
    // its start hook has a bound of 150 s (the app, the WebGL probe and the
    // instrument) and its third test one of 120 s (four shell tabs, twenty
    // visits to the tab and back, then Earlier agents); the first two tests
    // and the close hook take the config's.
    const cloudAgents = slots('tests/e2e/cloud-agents.spec.ts')
    expect({ hooks: cloudAgents.hooks, tests: cloudAgents.tests, own: cloudAgents.own }, 'the Cloud Agents spec: its start hook, then its three tests, the third with a bound of its own; its close hook takes the config\'s').toEqual({ hooks: 2, tests: 3, own: [150_000, 120_000] })
    expect(cloudAgents.ms / MIN).toBe(6)
    // 2.1.3-beta.37 lane DR37: the sidebar group drag check, its start hook
    // bound and two tests at the config timeout, as its close hook is.
    const groupDrag = slots('tests/e2e/sidebar-group-drag.spec.ts')
    expect({ hooks: groupDrag.hooks, tests: groupDrag.tests, own: groupDrag.own }, 'the group drag spec: its start hook, then its two tests at the config timeout, as its close hook is').toEqual({ hooks: 2, tests: 2, own: [150_000] })
    expect(groupDrag.ms / MIN).toBe(4)
    // 2.1.3-beta.37, crash recovery phase 1: the hang record check, its start
    // hook and five tests with bounds of their own; its close hook takes the
    // config's.
    const hangRecord = slots('tests/e2e/hang-record.spec.ts')
    expect({ hooks: hangRecord.hooks, tests: hangRecord.tests, own: hangRecord.own }, 'the hang record spec: its start hook, then its five tests, each with a bound of its own; its close hook takes the config\'s').toEqual({ hooks: 2, tests: 5, own: [150_000, 60_000, 180_000, 300_000, 120_000, 180_000] })
    expect(hangRecord.ms / MIN).toBe(17)
    // 2.1.3-beta.38, crash recovery phase 3: the crash keepers check, three
    // Windows tests and the macOS and Linux test (skipped on this runner but
    // counted), each with a bound of its own; no hooks.
    const crashKeepers = slots('tests/e2e/crash-keepers.spec.ts')
    expect({ hooks: crashKeepers.hooks, tests: crashKeepers.tests, own: crashKeepers.own }, 'the crash keepers spec: four tests, each with a bound of its own, and no hooks').toEqual({ hooks: 0, tests: 4, own: [480_000, 480_000, 480_000, 240_000] })
    expect(crashKeepers.ms / MIN).toBe(28)
    // Three more specs the job runs, which the sum left out (found by the merge check of the title bar statuses fold):
    // the title bar statuses shots (2.1.3-beta.40, STAT40 PR 2: a start hook of 150 s, eight tests and a close hook, the
    // last ten at the describe's bound of 90 s; PR 3 adds two tests, the setup page's second start of the app with 240 s and
    // the Settings row with 120 s, so ten tests, three bounds of its own and nine slots at the describe's), the Agent tools page shots (a start hook of 180 s, a close hook of
    // 120 s, five tests of 120 s) and the strip layout check at 1280 (two hooks and nine tests, seven of them
    // with a bound of their own: six of 60 s and one of 120 s; the other four slots take the config's).
    const statuses = slots('tests/e2e/title-bar-statuses.spec.ts')
    expect({ hooks: statuses.hooks, tests: statuses.tests, own: statuses.own, described: statuses.described }, 'the title bar statuses spec: its start hook with a bound of its own, ten tests (two of them with a bound of their own) and its close hook at the describe\'s bound').toEqual({ hooks: 2, tests: 10, own: [150_000, 240_000, 120_000], described: 90_000 })
    expect(statuses.ms / MIN).toBe(22)
    const agentTools = slots('tests/e2e/agent-tools.spec.ts')
    expect({ hooks: agentTools.hooks, tests: agentTools.tests, own: agentTools.own }, 'the Agent tools spec: both hooks and its five tests, each with a bound of its own').toEqual({ hooks: 2, tests: 5, own: [180_000, 120_000, 120_000, 120_000, 120_000, 120_000, 120_000] })
    expect(agentTools.ms / MIN).toBe(15)
    const strip = slots('tests/e2e/session-strip-1280.spec.ts')
    expect({ hooks: strip.hooks, tests: strip.tests, own: strip.own }, 'the strip layout spec: both hooks and nine tests, seven slots with a bound of their own').toEqual({ hooks: 2, tests: 9, own: [60_000, 60_000, 60_000, 60_000, 60_000, 60_000, 120_000] })
    expect(strip.ms / MIN).toBe(10)
    // 2.1.3-beta.42, WAIT42 PR 6 (the splash): the forced splash check, one test with a bound of its own (90 s: the app's start, the splash's 5.2 s to 15 s, the
    // readings after it) and no hooks (the test starts and closes its own app).
    const splash = slots('tests/e2e/splash-forced.spec.ts')
    expect({ hooks: splash.hooks, tests: splash.tests, own: splash.own }, 'the forced splash spec: one test with a bound of its own, and no hooks').toEqual({ hooks: 0, tests: 1, own: [90_000] })
    expect(splash.ms / MIN).toBe(1.5)
    // 2.1.3-beta.42, WAIT42 PR 7: the session restore check, which no job ran before: its start hook (120 s) and close hook (60 s), and four tests of 90 s
    // (the hard crash's restore, a corrupt file recovered from its mirror, one with no mirror, and the update's way); 2.1.3-beta.43 (WAIT42 PR 8) adds a
    // fifth of 90 s, a choice of some in the Resume sessions window; 2.1.3-beta.44 a sixth of 150 s, with two starts of an app of its own (a card's
    // Restart, and a config with New conversation each time).
    const sessionRestore = slots('tests/e2e/session-restore.spec.ts')
    expect({ hooks: sessionRestore.hooks, tests: sessionRestore.tests, own: sessionRestore.own }, 'the session restore spec: its start hook, its close hook and six tests, each with a bound of its own').toEqual({ hooks: 2, tests: 6, own: [120_000, 60_000, 90_000, 90_000, 90_000, 90_000, 90_000, 150_000] })
    expect(sessionRestore.ms / MIN).toBe(13)
    // 2.1.3-beta.42, WAIT42 PR 7: the first launch after an update, which no job ran either: its start hook, its close hook and five tests, none with a
    // bound of its own.
    const firstLaunch = slots('tests/e2e/first-launch-whats-new.spec.ts')
    expect({ hooks: firstLaunch.hooks, tests: firstLaunch.tests, own: firstLaunch.own }, 'the first launch spec: its start hook, its close hook and five tests, all at the config\'s timeout').toEqual({ hooks: 2, tests: 5, own: [] })
    expect(firstLaunch.ms / MIN).toBe(3.5)
    // 2.1.3-beta.42, WAIT42 PR 7: the two other specs that read the start-up pages of an update in their new order (the question about
    // Codex first, then the release notes), which no job ran either. The upgrade's question: three groups, each a start hook and a close
    // hook at the config's timeout around one test bound 120 s. The stamped-ahead notes: a start hook bound 120 s, a close hook and four
    // tests.
    const upgradeQuestion = slots('tests/e2e/codex-reconfirm-upgrade.spec.ts')
    expect({ hooks: upgradeQuestion.hooks, tests: upgradeQuestion.tests, own: upgradeQuestion.own }, 'the upgrade question spec: three groups, each its two hooks and one test with a bound of its own').toEqual({ hooks: 6, tests: 3, own: [120_000, 120_000, 120_000] })
    expect(upgradeQuestion.ms / MIN).toBe(9)
    const stampedAhead = slots('tests/e2e/whats-new-stamped-ahead.spec.ts')
    expect({ hooks: stampedAhead.hooks, tests: stampedAhead.tests, own: stampedAhead.own }, 'the stamped-ahead notes spec: its start hook with a bound of its own, its close hook and four tests').toEqual({ hooks: 2, tests: 4, own: [120_000] })
    expect(stampedAhead.ms / MIN).toBe(4.5)

    // Part three (the paste part) is read from snap-windows.spec.ts: its
    // constants, and the expressions that use them, which must still be there.
    const whole = read(SPEC)
    const snap = whole.slice(whole.indexOf("test.describe('PW2:"))
    expect(snap.length, 'the spec has a PW2 group, and the groups after it are part three').toBeLessThan(whole.length)
    const num = (name: string) => Number(new RegExp(`^const ${name} = (\\d[\\d_]*)\\b`, 'm').exec(whole)?.[1]?.replace(/_/g, ''))
    const [LAUNCH, CODEX_START, PRESS, CODEX_TURN, CLAUDE_TURN, PLACEHOLDER] = ['LAUNCH_MS', 'CODEX_START_MS', 'PRESS_TEST_MS', 'CODEX_TURN_MS', 'CLAUDE_TURN_MS', 'PW1_PLACEHOLDER_BOUND_MS'].map(num)
    const presses = (/^const GRADES = \[([\d, ]+)\]/m.exec(whole)?.[1] ?? '').split(',').length
    for (const expr of ['test.setTimeout(LAUNCH_MS + 30_000)', 'test.setTimeout(4 * 2 * (PW1_PLACEHOLDER_BOUND_MS + CLAUDE_TURN_MS + 25_000) + 60_000)', 'test.setTimeout(codexPressTestMs())', 'test.setTimeout(PRESS_TEST_MS + 2 * CLAUDE_TURN_MS)']) expect(snap, expr).toContain(expr)
    // A Codex press's bound (2.1.3-beta.34, lane FL): the conversation's first
    // turn, the gate group's press 1, also has its running stage's bounds.
    const pressBound = 'const codexPressTestMs = (): number => PRESS_TEST_MS + 2 * CODEX_TURN_MS + (codexTurns().length === 0 ? CODEX_START_MS + CODEX_TURN_MS : 0)'
    expect(whole, 'the Codex press bound').toContain(pressBound)
    expect(snap.match(/test\.setTimeout\(LAUNCH_MS \+ CODEX_START_MS \+ 60_000\)/g), 'a start hook of PW1 and of each gate group').toHaveLength(3)
    expect(snap.match(/test\.afterAll\(async \(\) => \{\n\s*test\.setTimeout\(120_000\)/g), 'a close hook of PW1 and of each gate group').toHaveLength(3)
    expect(presses, 'the gate\'s presses per group').toBe(8)
    const start = LAUNCH + CODEX_START + 60_000
    const close = 120_000
    // PW2: its start hook, its test, and its close hook at the config's timeout.
    const pw2 = LAUNCH + 30_000 + 120_000 + config
    // A PW1 group: start hook, its one test, close hook.
    const pw1 = start + 4 * 2 * (PLACEHOLDER + CLAUDE_TURN + 25_000) + 60_000 + close
    // The gate's groups: start hook, eight presses, close hook; the Codex
    // group's press 1 is its conversation's first turn. GATE C4 runs twice
    // (2.1.3-beta.38, SMF38): in a direct tab, then in a tab the session
    // helper holds, each its own app and group, one text in the spec.
    const c4 = snap.slice(snap.indexOf('for (const held of [false, true] as const) {'))
    expect(c4.indexOf("test.describe(`GATE C4${held ? ' held' : ''}:"), 'GATE C4 is declared once inside the loop over the two routes').toBeGreaterThan(0)
    expect(snap.indexOf("test.describe('GATE C2 on the clipboard route")).toBeLessThan(snap.indexOf('for (const held of [false, true] as const) {'))
    const gate = start + presses * (PRESS + 2 * CODEX_TURN) + (CODEX_START + CODEX_TURN) + close + 2 * (start + presses * (PRESS + 2 * CLAUDE_TURN) + close)
    expect([pw2, pw1, gate]).toEqual([210_000, 870_000, 2_810_000])

    const build = 45 * MIN
    // 2.1.3-beta.42 (#854): the Codex right press check, its start hook and two tests with bounds of their own, its close hook too.
    const rightPress = slots('tests/e2e/codex-right-press.spec.ts')
    expect({ hooks: rightPress.hooks, tests: rightPress.tests, own: rightPress.own }, 'the Codex right press spec: both hooks and its two tests, each with a bound of its own').toEqual({ hooks: 2, tests: 2, own: [150_000, 60_000, 90_000, 90_000] })
    expect(rightPress.ms / MIN).toBe(6.5)

    // 2.1.3-beta.43: the start measure, one test with a bound of its own (600 s) and no hooks.
    const startMeasure = slots('tests/e2e/start-measure.spec.ts')
    expect({ hooks: startMeasure.hooks, tests: startMeasure.tests, own: startMeasure.own }, 'the start measure spec: one test with a bound of its own, and no hooks').toEqual({ hooks: 0, tests: 1, own: [600_000] })
    expect(startMeasure.ms / MIN).toBe(10)

    // 2.1.3-beta.44: the account view accessibility check, one test with a bound of its own (150 s) and no hooks.
    const accessibility = slots('tests/e2e/account-view-accessibility.spec.ts')
    expect({ hooks: accessibility.hooks, tests: accessibility.tests, own: accessibility.own }, 'the account view accessibility spec: one test with a bound of its own, and no hooks').toEqual({ hooks: 0, tests: 1, own: [150_000] })
    expect(accessibility.ms / MIN).toBe(2.5)

    // 2.1.3-beta.44 (#816): the window hears check, three tests with bounds of their own (90, 90 and 120 s) and no hooks.
    const windowHears = slots('tests/e2e/window-hears.spec.ts')
    expect({ hooks: windowHears.hooks, tests: windowHears.tests, own: windowHears.own }, 'the window hears spec: three tests, each with a bound of its own, and no hooks').toEqual({ hooks: 0, tests: 3, own: [90_000, 90_000, 120_000] })
    expect(windowHears.ms / MIN).toBe(5)

    // 2.1.3-beta.45: the Ask in place check, its start hook, two tests and close hook, each with a bound of its own.
    const askInPlace = slots('tests/e2e/ask-in-place.spec.ts')
    expect({ hooks: askInPlace.hooks, tests: askInPlace.tests, own: askInPlace.own }, 'the Ask in place spec: both hooks and its two tests, each with a bound of its own').toEqual({ hooks: 2, tests: 2, own: [150_000, 60_000, 90_000, 90_000] })
    expect(askInPlace.ms / MIN).toBe(6.5)

    const checks = windowHears.ms + accounts.ms + motion.ms + toast.ms + sidebar.ms + services.ms + sentinel.ms + logs.ms + commandButtons.ms + cloudAgents.ms + groupDrag.ms + hangRecord.ms + crashKeepers.ms + configEditor.ms + statuses.ms + agentTools.ms + strip.ms + splash.ms + sessionRestore.ms + firstLaunch.ms + upgradeQuestion.ms + stampedAhead.ms + rightPress.ms + startMeasure.ms + accessibility.ms + askInPlace.ms
    expect(checks / MIN).toBe(241)
    expect(minutes('')).toBe(Math.ceil((build + checks) / MIN))
    expect(minutes('probe')).toBe(Math.ceil((build + pw2 + 2 * pw1 + checks) / MIN))
    expect(minutes('gate')).toBe(Math.ceil((build + gate + checks) / MIN))
    expect([minutes(''), minutes('probe'), minutes('gate')]).toEqual([286, 319, 333])
    for (const s of job.steps) expect((s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name)).toBeUndefined()
  })
})

// Plan 2.1.3-beta.21 phase 2 (ADR-032, 2.2 and 2.3): the clipboard image
// paste's part of the Snap spec, named by one string input; with it, Claude
// Code 2.1.332 is installed from its platform package with scripts off into a
// prefix of its own, and the spec is handed the part and that folder.
describe('ci.yml: the Snap e2e dispatch\'s clipboard paste part', () => {
  it('is named by one string input that is empty unless set, and starts nothing on its own', () => {
    const input = ci.on.workflow_dispatch.inputs.snap_e2e_paste
    expect(input, 'no snap_e2e_paste dispatch input').toBeDefined()
    expect(input.type).toBe('string')
    expect(input.default).toBe('')
    expect(input.required).toBe(false)
    expect(runs(dispatch({ snap_e2e_paste: 'gate' }))).toBe(false)
    expect(runs(dispatch({ snap_e2e: true, snap_e2e_paste: 'probe' }))).toBe(true)
  })

  it('installs Claude Code 2.1.332 from its platform package, scripts off, only when the part is named, before Playwright runs', () => {
    const install = step('Install Claude Code 2.1.332 into its own prefix')
    expect(install.shell).toBe('bash')
    expect(String(install.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "$CLAUDE_PACKAGE@$CLAUDE_VERSION"')
    expect(install.env?.CLAUDE_VERSION).toBe('2.1.332')
    for (const name of ['Resolve this runner\'s Claude Code package', 'Install Claude Code 2.1.332 into its own prefix', 'Locate the installed Claude Code']) {
      const s = step(name)
      expect(evalIf(s.if, dispatch({ snap_e2e: true, snap_e2e_paste: '' })), name).toBe(false)
      expect(evalIf(s.if, dispatch({ snap_e2e: true, snap_e2e_paste: 'gate' })), name).toBe(true)
      expect(names().indexOf(name)).toBeLessThan(names().indexOf('Run the Snap end-to-end check'))
    }
    expect(step('Resolve this runner\'s Claude Code package').run).toBe('node tests/integration/claude-conformance-ci.mjs package')
    expect(String(step('Locate the installed Claude Code').run).trim()).toBe('node tests/integration/claude-conformance-ci.mjs bin "$PREFIX" "$CLAUDE_PACKAGE"')
  })

  it('hands the spec the part and the Claude Code folder, and the spec reads both', () => {
    const run = step('Run the Snap end-to-end check')
    expect(run.env?.SNAP_E2E_PASTE).toBe('${{ inputs.snap_e2e_paste }}')
    expect(run.env?.SNAP_E2E_CLAUDE).toBe('${{ steps.claudebin.outputs.dir }}')
    expect(read(SPEC)).toContain('SNAP_E2E_PASTE')
    expect(read(SPEC)).toContain('SNAP_E2E_CLAUDE')
  })

  // 2.1.3-beta.38 (SMF38, part A): GATE C4 once more with Claude Code's tab in
  // a holder of the session helper. The unpackaged app reads its helper beside
  // out/main, which this job fills only before the crash keepers check, so the
  // held group puts the build the spec is handed (SNAP_E2E_HELPER) there for
  // itself, and takes away only what it put, after its holders are ended, so
  // every check after it meets the job as before.
  it('runs GATE C4 held: the tab in a holder of the run\'s store, the helper put beside out/main and taken away after', () => {
    const spec = read(SPEC)
    const c4 = spec.slice(spec.indexOf('for (const held of [false, true] as const) {'))
    expect(spec).not.toMatch(/ThroughHelper|agentHelperDefaultOnMigrated/)
    expect(spec).toContain("const APP_HELPER = path.resolve(__dirname, '../../out/main/helper/target/release/aicc-helper.exe')")
    expect(spec).toContain("path.join(dataDir, 'helper', 'store')")
    expect(spec).toContain('r.label === sid')
    const before = c4.slice(c4.indexOf('test.beforeAll('), c4.indexOf('test.afterAll('))
    expect(before.indexOf('placed = held && putHelper()')).toBeLessThan(before.indexOf('await launchClaudePasteApp('))
    expect(before.indexOf('await openClaudePasteTab(')).toBeLessThan(before.indexOf('await holderOf('))
    // A record alone is no held tab (a holder that refused the launch keeps
    // one, its child "waiting", while the tab starts the usual way): the app
    // attached to it, its Claude Code running there, and the holder running.
    expect(spec).toContain("if (seen?.attached && seen.child === 'running') return seen")
    expect(before).toContain(".toEqual({ attached: true, child: 'running' })")
    expect(before).toContain('expect(pidRuns(holder!.holderPid)')
    const after = c4.slice(c4.indexOf('test.afterAll('), c4.indexOf('const sent: string[] = []'))
    expect(after.indexOf('endHolders(')).toBeLessThan(after.indexOf('await closeIsolatedApp(ctx)'))
    expect(after.indexOf('await closeIsolatedApp(ctx)')).toBeLessThan(after.indexOf('closed.leftoversEnded = endLeftovers(dataDir)'))
    expect(after.indexOf('closed.leftoversEnded = endLeftovers(dataDir)')).toBeLessThan(after.indexOf('if (placed) '))
    expect(after.indexOf('if (placed) ')).toBeLessThan(after.indexOf('savePaste(`${name}-closed`, closed)'))
    // What the app leaves running from its data folder (the helper's tray and
    // server, which outlive an app ended rather than quit) is ended by the
    // folder's own name (run 49286116892: the held group's data folder could
    // not be removed, EPERM, and the Services shots' start after it got no key).
    expect(spec).toContain("-like '*${folder}*'")
    // Where the crash keepers check reads it, and the job puts it, later.
    expect(String(step('Put the session helper beside the built app for the crash keepers check').run)).toContain('out/main/helper/target/release/aicc-helper.exe')
  })
})

// Review F2: #499: the same dispatch runs the
// Accounts page's layout spec against the built app, after the Snap check and
// whatever it answered, with retries off, and fails on a retried or flaky test
// as the Snap check does; its report goes into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the Accounts page layout spec', () => {
  const LAYOUT_SPEC = 'tests/e2e/accounts-page.spec.ts'

  it('runs that one spec with retries off and one worker, after the app is built, whatever the Snap check answered', () => {
    const run = step('Run the Accounts page layout check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${LAYOUT_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf('Run the Accounts page layout check'))
    expect(names().indexOf('Run the Snap end-to-end check')).toBeLessThan(names().indexOf('Run the Accounts page layout check'))
    // It measures the page against the layout constants the page draws with.
    expect(read(LAYOUT_SPEC)).toContain("from '../../src/renderer/components/accounts/layout'")
    expect(existsSync(resolve(ROOT, 'tests/e2e/account-usage-grid.spec.ts'))).toBe(false)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step('Run the Accounts page layout check')
    const check = step('Fail a layout run Playwright retried or reported flaky')
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).not.toBe(step('Run the Snap end-to-end check').env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf('Fail a layout run Playwright retried or reported flaky')).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })
})

// Plan 2.1.3-beta.32, L1.5; facts F2 and F3: the
// same dispatch runs the window's motion spec against the built app, after
// the checks above and whatever they answered, with retries off, and fails on
// a retried or flaky test as they do; its readings and its report go into the
// folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the window motion spec', () => {
  const MOTION_SPEC = 'tests/e2e/window-motion.spec.ts'
  const RUN = 'Run the window motion check'
  const CHECK = 'Fail a motion run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the app is built, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${MOTION_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a layout run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes there', () => {
    const run = step(RUN)
    const out = String(run.env?.MOTION_E2E_OUT ?? '')
    expect(out, 'MOTION_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(read(MOTION_SPEC)).toContain('process.env.MOTION_E2E_OUT')
  })

  // 2.1.3-beta.43 (#860): the chip leaves a quiet tab only after IDLE_AFTER_MS, so the spec's wait for that must be longer.
  it('waits for a quiet tab\'s working chip to go for longer than the app keeps it', () => {
    const ms = (re: RegExp, file: string) => Number(re.exec(read(file))?.[1]?.replace(/_/g, ''))
    const kept = ms(/export const IDLE_AFTER_MS = (\d[\d_]*)/, 'src/renderer/stores/activeStore.ts')
    const waited = ms(/\[data-testid="working-badge"\]`\)\)\.toHaveCount\(0, \{ timeout: (\d[\d_]*) \}\)/, MOTION_SPEC)
    expect(kept).toBeGreaterThan(0)
    expect(waited).toBeGreaterThan(kept)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named, with the Accounts check, in the text of the dispatch input that starts it', () => {
    const text = String(ci.on.workflow_dispatch.inputs.snap_e2e.description)
    expect(text).toContain('Account usage page\'s layout check')
    expect(text).toContain('window\'s motion check')
  })
})

// 2.1.3-beta.42, WAIT42 PR 6 (the splash, #825): the same dispatch runs the one spec that starts the built app with the splash forced on, after the
// window motion check and whatever the checks before it answered, with retries off, and fails on a retried or flaky test as they do. Every other spec
// keeps the splash pinned off (e2e-isolated-env.test.ts), so this is the one place the splash is on.
describe('ci.yml: the Snap e2e dispatch also runs the forced splash spec', () => {
  const SPLASH_SPEC = 'tests/e2e/splash-forced.spec.ts'
  const RUN = 'Run the forced splash check'
  const CHECK = 'Fail a forced splash run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the motion check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPLASH_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Fail a motion run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('fails the job when its report shows a retried, flaky or failed test, and keeps its report beside the others in the uploaded folder', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('the spec forces the splash on and the app\'s window shown, which no other spec does', () => {
    const spec = read(SPLASH_SPEC)
    expect(spec).toContain("CCC_FORCE_SPLASH: '1'")
    expect(spec).toContain('E2E_HEADLESS: undefined')
    for (const f of ['accounts-page', 'window-motion', 'tab-toast', 'sidebar-refresh', 'logs-page', 'agent-tools']) expect(read(`tests/e2e/${f}.spec.ts`), f).not.toContain("CCC_FORCE_SPLASH: '1'")
  })
})

// 2.1.3-beta.44 (#816): the same dispatch runs the spec of the check that the app's window hears a key at its start, after the forced splash check, with
// retries off, and fails on a retried or flaky test as they do.
describe('ci.yml: the Snap e2e dispatch also runs the window hears spec', () => {
  const RUN = 'Run the window hears check'
  const CHECK = 'Fail a window hears run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the forced splash check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx playwright test tests/e2e/window-hears.spec.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Fail a forced splash run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('fails the job when its report shows a retried, flaky or failed test, and keeps its report in the uploaded folder', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })
})

// Plan 2.1.3-beta.32, lane L19; recheck MAJOR 1: the same
// dispatch runs the tab toast spec against the built app, after the motion
// check and whatever the checks before it answered, with retries off, and
// fails on a retried or flaky test as they do; its readings, its three shots
// and its report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the tab toast layout spec', () => {
  const TOAST_SPEC = 'tests/e2e/tab-toast.spec.ts'
  const RUN = 'Run the tab toast layout check'
  const CHECK = 'Fail a toast run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the app is built, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${TOAST_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a motion run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its three shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.TAB_TOAST_E2E_OUT ?? '')
    expect(out, 'TAB_TOAST_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(TOAST_SPEC)
    expect(spec).toContain('process.env.TAB_TOAST_E2E_OUT')
    for (const file of ['tab-toast-readings.json', 'tab-toast-info.png', 'tab-toast-review.png', 'tab-toast-disconnected.png', 'tab-toast-signed-out.png', 'tab-toast-signed-out-light.png', 'tab-toast-machines-page.png', 'tab-toast-machines-page-light.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('tab toast layout check')
  })
})

// Plan 2.1.3-beta.32, lane L16: the same dispatch shoots the
// sidebar refresh against the built app, after the toast check and whatever
// the checks before it answered, with retries off, and fails on a retried or
// flaky test as they do; its readings, its four shots and its report go into
// the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the sidebar refresh spec', () => {
  const SIDEBAR_SPEC = 'tests/e2e/sidebar-refresh.spec.ts'
  const RUN = 'Run the sidebar refresh shots'
  const CHECK = 'Fail a sidebar run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the app is built, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SIDEBAR_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a toast run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its four shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.SIDEBAR_E2E_OUT ?? '')
    expect(out, 'SIDEBAR_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(SIDEBAR_SPEC)
    expect(spec).toContain('process.env.SIDEBAR_E2E_OUT')
    for (const file of ['sidebar-refresh-readings.json', 'sidebar-cards.png', 'sidebar-narrow.png', 'tab-headers.png', 'quick-start.png', 'sidebar-saved.png', 'sidebar-search.png', 'sidebar-compact-saved.png', 'sidebar-compact.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('sidebar refresh shots')
  })
})

// 2.1.3-beta.36 lane SVB: after the sidebar shots, the same dispatch runs the
// Services usage spec against the built app, with retries off, failing on a
// retried or flaky test as they do; its readings, its shots and its report go
// into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the Services usage spec', () => {
  const SERVICES_SPEC = 'tests/e2e/services-sentinel-v4.spec.ts'
  const RUN = 'Run the Services usage shots'
  const CHECK = 'Fail a Services run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the app is built, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SERVICES_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a sidebar run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.SERVICES_E2E_OUT ?? '')
    expect(out, 'SERVICES_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(SERVICES_SPEC)
    expect(spec).toContain('process.env.SERVICES_E2E_OUT')
    for (const file of ['services-sentinel-v4-readings.json', 'services-simple.png', 'services-simple-light.png', 'services-advanced.png', 'services-advanced-light.png', 'services-in-titlebar.png', 'services-short.png', 'services-short-end.png', 'services-helper-failed.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('Services usage shots')
  })
})

// 2.1.3-beta.36 lane SVS: after the Services shots, the same dispatch runs the
// Sentinel spec against the built app, with retries off, failing on a retried
// or flaky test as they do; its readings, its shots and its report go into
// the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the Sentinel spec', () => {
  const SENTINEL_SPEC = 'tests/e2e/sentinel-v4.spec.ts'
  const RUN = 'Run the Sentinel shots'
  const CHECK = 'Fail a Sentinel run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the Services shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SENTINEL_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a Services run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.SENTINEL_E2E_OUT ?? '')
    expect(out, 'SENTINEL_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(SENTINEL_SPEC)
    expect(spec).toContain('process.env.SENTINEL_E2E_OUT')
    for (const file of ['sentinel-v4-readings.json', 'sentinel-findings.png', 'sentinel-offer.png', 'sentinel-offer-findings.png', 'sentinel-in-titlebar.png', 'sentinel-checking.png', 'sentinel-marks.png', 'sentinel-settings.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('Sentinel shots')
  })
})

// 2.1.3-beta.40, lane LOGS40 PR 1: after the Sentinel shots, the same dispatch
// runs the Logs page spec against the built app, with retries off, failing on a
// retried or flaky test as they do; its readings, its three shots and its
// report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the Logs page spec', () => {
  const LOGS_SPEC = 'tests/e2e/logs-page.spec.ts'
  const RUN = 'Run the Logs shots'
  const CHECK = 'Fail a Logs run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the Sentinel shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${LOGS_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a Sentinel run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.LOGS_E2E_OUT ?? '')
    expect(out, 'LOGS_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(LOGS_SPEC)
    expect(spec).toContain('process.env.LOGS_E2E_OUT')
    for (const file of ['logs-readings.json', 'logs-list.png', 'logs-dates.png', 'logs-search.png', 'logs-outline.png', 'logs-chat.png', 'logs-plain.png', 'logs-tools.png', 'logs-head.png', 'logs-conversation-more.png', 'logs-more.png', 'logs-resume-off.png', 'logs-resume-start.png', 'logs-rename.png', 'settings-logs.png', 'settings-logs-keep.png', 'settings-logs-noroom.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('Logs shots')
  })
})

// 2.1.3-beta.40 lane STAT40 (PR 2): after the Sentinel shots, the same dispatch
// runs the title bar statuses spec against the built app, with retries off,
// failing on a retried or flaky test as they do; its readings, its shots and
// its report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the title bar statuses spec', () => {
  const STATUSES_SPEC = 'tests/e2e/title-bar-statuses.spec.ts'
  const RUN = 'Run the title bar statuses shots'
  const CHECK = 'Fail a title bar statuses run Playwright retried or reported flaky'

  /** The spec's code: its block comments and its whole-line comments dropped, so a phrase they hold stands for no step. */
  const codeOf = (spec: string) => spec.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  /**
   * Whether the spec drives the Settings row with every group un-pinned in the fly-out and with every group pinned: its code
   * waits for the saved pins to be each group's own pin over the default (an expect.poll that cannot pass without the steps).
   */
  const rowDrivesAllPins = (spec: string) => {
    const code = codeOf(spec)
    return {
      unPinAll: /\.toEqual\(\{ '\*': true, aicc: false, \[A\]: false, \[B\]: false \}\)/.test(code),
      pinAll: /\.toEqual\(\{ '\*': false, aicc: true, \[A\]: true, \[B\]: true \}\)/.test(code),
    }
  }
  /** The spec with every line of code between the line holding `from` and the line holding `to` taken out; the comments stay. */
  const codeBetweenRemoved = (spec: string, from: string, to: string) => {
    const lines = spec.split('\n')
    const a = lines.findIndex((l) => l.includes(from))
    const b = lines.findIndex((l, i) => i > a && l.includes(to))
    expect(a, `a line holds "${from}"`).toBeGreaterThan(-1)
    expect(b, `a line after it holds "${to}"`).toBeGreaterThan(a)
    return lines.filter((l, i) => i <= a || i >= b || /^\s*\/\//.test(l)).join('\n')
  }

  it('runs that one spec with retries off and one worker, after the Sentinel shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${STATUSES_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a Sentinel run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.STATUSES_E2E_OUT ?? '')
    expect(out, 'STATUSES_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(STATUSES_SPEC)
    expect(spec).toContain('process.env.STATUSES_E2E_OUT')
    expect(spec).toContain("'title-bar-statuses-readings.json'")
    expect(spec).toContain("'title-bar-statuses-1600.png'")
    for (const prefix of ['statuses-rest', 'statuses-flyout', 'statuses-pinned', 'statuses-provider', 'statuses-sentinel']) expect(spec, prefix).toContain(`'${prefix}'`)
    // PR 3: the setup page's frames and the Settings row's shots (dark, light, and with a mix of pins).
    for (const shot of ['statuses-setup-in-1600.png', 'statuses-setup-out-1600.png', 'statuses-setup-out-light-1600.png', 'statuses-settings-row-1600.png', 'statuses-settings-row-light-1600.png', 'statuses-settings-row-mix-1600.png']) expect(spec, shot).toContain(`'${shot}'`)
    // The row follows the groups the bar has: every group un-pinned over an Always shown default reads Hidden, every group pinned
    // over a Hidden default reads Always shown (the built app's fly-out, not only the unit test's).
    expect(rowDrivesAllPins(spec)).toEqual({ unPinAll: true, pinAll: true })
  })

  // The two steps are told apart from the words the spec's comments hold: a copy of the spec with the steps' code taken out
  // (their comments left) must read as driving neither.
  it('reads the un-pin all and pin all steps from the spec\'s code, not from the words its comments hold', () => {
    const spec = read(STATUSES_SPEC)
    const noUnPin = codeBetweenRemoved(spec, 'The row reads the groups the bar has, not the keys the pins hold', "// Hidden gives it up")
    expect(rowDrivesAllPins(noUnPin)).toEqual({ unPinAll: false, pinAll: true })
    const noPin = codeBetweenRemoved(spec, '// The other way: every group pinned in the fly-out', "record('settings-row'")
    expect(rowDrivesAllPins(noPin)).toEqual({ unPinAll: true, pinAll: false })
    expect(noUnPin, 'the comments of the removed steps are still there').toContain('every group un-pinned in the fly-out reads Hidden')
    expect(noPin, 'the comments of the removed steps are still there').toContain('every group pinned in the fly-out reads Always shown')
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the Logs shots', 'Run the command button shots'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('title bar statuses shots')
  })
})

// 2.1.3-beta.36, Command buttons v1 PR 2: after the Sentinel shots, the same
// dispatch runs the command button spec against the built app, with retries
// off, failing on a retried or flaky test as they do; its readings, its shots
// and its report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the command button spec', () => {
  const COMMAND_SPEC = 'tests/e2e/command-buttons.spec.ts'
  const RUN = 'Run the command button shots'
  const CHECK = 'Fail a command button run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the Sentinel shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${COMMAND_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a Sentinel run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.COMMAND_BUTTONS_E2E_OUT ?? '')
    expect(out, 'COMMAND_BUTTONS_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(COMMAND_SPEC)
    expect(spec).toContain('process.env.COMMAND_BUTTONS_E2E_OUT')
    for (const file of ['command-buttons-readings.json', 'partner-tool-rest.png', 'command-dialog-more.png', 'partner-header-this-computer.png']) expect(spec, file).toContain(`'${file}'`)
    expect(spec).toMatch(/`command-row-\$\{w\}\.png`/)
    expect(spec).toMatch(/`command-dialog-\$\{w\}\.png`/)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('command button shots')
  })
})

// 2.1.3-beta.39, the config editor (CFG39 PR 1): after the command button
// shots, the same dispatch runs the config editor spec against the built app,
// with retries off, failing on a retried or flaky test as they do; its
// readings, its shots and its report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the config editor spec', () => {
  const EDITOR_SPEC = 'tests/e2e/config-editor.spec.ts'
  const RUN = 'Run the config editor shots'
  const CHECK = 'Fail a config editor run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the command button shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${EDITOR_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a command button run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shots there', () => {
    const run = step(RUN)
    const out = String(run.env?.CONFIG_EDITOR_E2E_OUT ?? '')
    expect(out, 'CONFIG_EDITOR_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(EDITOR_SPEC)
    expect(spec).toContain('process.env.CONFIG_EDITOR_E2E_OUT')
    for (const file of ['config-editor-readings.json', 'config-editor-new-1600.png', 'config-editor-more-1280.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('the config editor shots')
  })
})

// 2.1.3-beta.37, Cloud Agents retired: after the command button shots, the
// same dispatch runs the Cloud Agents page spec against the built app, with
// retries off, failing on a retried or flaky test as they do; its report goes
// into the folder that is uploaded. The spec writes no readings or shots of
// its own, so the run hands it no readings folder.
describe('ci.yml: the Snap e2e dispatch also runs the Cloud Agents page spec', () => {
  const CLOUD_SPEC = 'tests/e2e/cloud-agents.spec.ts'
  const RUN = 'Run the Cloud Agents page check'
  const CHECK = 'Fail a Cloud Agents page run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the command button shots, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${CLOUD_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a command button run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('keeps its Playwright files in a folder inside the uploaded one, and the spec reads no readings folder from the run', () => {
    const run = step(RUN)
    const m = / --output "\$([A-Z][A-Z_]*)"$/.exec(String(run.run).trim())
    expect(m, 'the run names its --output as a quoted env variable, last').not.toBeNull()
    const out = String(run.env?.[m![1]] ?? '')
    expect(out, `${m![1]} is not set`).not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    // No readings folder is handed to the spec, so the spec must not look for one.
    expect(Object.keys(run.env ?? {}).filter((k) => /_E2E_OUT$/.test(k))).toEqual([])
    expect(read(CLOUD_SPEC)).not.toMatch(/process\.env\.[A-Z_]*E2E_OUT/)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('the Cloud Agents page check')
  })
})

// 2.1.3-beta.37 lane DR37: after the Cloud Agents page check, the same
// dispatch runs the sidebar group drag spec against the built app, with
// retries off, failing on a retried or flaky test as they do; its readings,
// its shot and its report go into the folder that is uploaded.
describe('ci.yml: the Snap e2e dispatch also runs the sidebar group drag check', () => {
  const GROUP_SPEC = 'tests/e2e/sidebar-group-drag.spec.ts'
  const RUN = 'Run the sidebar group drag check'
  const CHECK = 'Fail a sidebar group drag run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the Cloud Agents page check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${GROUP_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a Cloud Agents page run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shot there', () => {
    const run = step(RUN)
    const out = String(run.env?.GROUP_DRAG_E2E_OUT ?? '')
    expect(out, 'GROUP_DRAG_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(GROUP_SPEC)
    expect(spec).toContain('process.env.GROUP_DRAG_E2E_OUT')
    for (const file of ['group-drag-readings.json', 'group-dragged.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the Cloud Agents page check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('sidebar group drag check')
  })
})

// 2.1.3-beta.37, crash recovery phase 1 (a hang leaves its own record): the
// same dispatch runs the hang record spec against the built app, last,
// whatever the checks before it answered, with retries off, and fails on a
// retried or flaky test as they do. The watchdog runs there because the spec
// sets CCC_E2E_WATCHDOG=1 per launch, never the step for every spec.
describe('ci.yml: the Snap e2e dispatch also runs the hang record spec', () => {
  const HANG_SPEC = 'tests/e2e/hang-record.spec.ts'
  const RUN = 'Run the hang record check'
  const CHECK = 'Fail a hang record run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the sidebar group drag check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${HANG_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a sidebar group drag run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('turns the watchdog on in the spec, per launch, and never in the step or the job', () => {
    const run = step(RUN)
    expect(Object.keys(run.env ?? {})).not.toContain('CCC_E2E_WATCHDOG')
    expect(Object.keys((job as { env?: Record<string, unknown> }).env ?? {})).not.toContain('CCC_E2E_WATCHDOG')
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('CCC_E2E_WATCHDOG')
    expect(read(HANG_SPEC)).toContain("const GATE = { CCC_E2E_WATCHDOG: '1' }")
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings and its shot there', () => {
    const run = step(RUN)
    const out = String(run.env?.HANG_E2E_OUT ?? '')
    expect(out, 'HANG_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(HANG_SPEC)
    expect(spec).toContain('process.env.HANG_E2E_OUT')
    for (const file of ['hang-record-readings.json', 'hang-notice.png']) expect(spec, file).toContain(`'${file}'`)
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('hang record check')
  })
})

// 2.1.3-beta.38, crash recovery phase 3 ("Sessions outlive the app", PR 1):
// the same dispatch runs the crash keepers spec against the built app, after
// the hang record check, whatever the checks before it answered, with
// retries off, and fails on a retried or flaky test as they do. The fake CLI
// it runs as Claude Code is built with the helper.
describe('ci.yml: the Snap e2e dispatch also runs the crash keepers spec', () => {
  const CRASH_SPEC = 'tests/e2e/crash-keepers.spec.ts'
  const RUN = 'Run the crash keepers check'
  const CHECK = 'Fail a crash keepers run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the hang record check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${CRASH_SPEC} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a hang record run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('puts the session helper the job built beside out/main, where the unpackaged app reads it, just before the run', () => {
    const PUT = 'Put the session helper beside the built app for the crash keepers check'
    const put = step(PUT)
    expect(put.if).toBe('${{ !cancelled() }}')
    expect(String(put.run)).toContain('cp helper/target/release/aicc-helper.exe out/main/helper/target/release/aicc-helper.exe')
    expect(names().indexOf('Build the helper (release)')).toBeLessThan(names().indexOf(PUT))
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(PUT))
    expect(names().indexOf(PUT) + 1).toBe(names().indexOf(RUN))
    expect(read(CRASH_SPEC)).toContain("path.join(appPath, 'helper', 'target', 'release', 'aicc-helper.exe')")
  })

  it('runs the fake CLI the job built, from where the helper build puts it, and waits 150 s after each crash', () => {
    const spec = read(CRASH_SPEC)
    expect(String(step('Build the helper (release)').run).split(/\s+/)).toEqual(expect.arrayContaining(['--bin', 'aicc-fake-cli']))
    expect(spec).toContain("'../../helper/target/release/aicc-fake-cli.exe'")
    expect(spec).toContain('const AWAY_WAIT_MS = 150_000')
    expect(spec).toContain("['/pid', String(pid), '/T', '/F']")
  })

  it('hands the spec a readings folder inside the uploaded one, and the spec writes its readings there', () => {
    const run = step(RUN)
    const out = String(run.env?.CRASH_E2E_OUT ?? '')
    expect(out, 'CRASH_E2E_OUT is not set').not.toBe('')
    expect(out.startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const spec = read(CRASH_SPEC)
    expect(spec).toContain('process.env.CRASH_E2E_OUT')
    expect(spec).toContain("'crash-keepers-readings.json'")
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads that report', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    const others = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check'].map((n) => step(n).env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(others).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('crash keepers check')
  })
})

// 2.1.3-beta.42 (WAIT42 PR 7, every session back behind one cover): the session restore spec ran in no job; the same dispatch runs it against the
// built app, after the crash keepers check, whatever the checks before it answered, with retries off, and fails on a retried or flaky test as they do.
describe('ci.yml: the Snap e2e dispatch also runs the session restore spec', () => {
  const SPEC_FILE = 'tests/e2e/session-restore.spec.ts'
  const RUN = 'Run the session restore check'
  const CHECK = 'Fail a session restore run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the crash keepers check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC_FILE} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a crash keepers run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('fails the job when its report shows a retried, flaky or failed test, and its report is in the uploaded folder', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it, and the spec holds the update\'s way', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('session restore check')
    const spec = read(SPEC_FILE)
    expect(spec).toContain("savedForUpdate: { fromVersion: '2.0.0' }")
    expect(spec).toContain("getByTestId('restoring-overlay')")
  })
})

// 2.1.3-beta.42 (WAIT42 PR 7): the first launch after an update ran in no job either; the same dispatch runs it against the built app, after the
// session restore check, on the same terms: retries off, and a retried or flaky test fails the job.
describe('ci.yml: the Snap e2e dispatch also runs the first launch after an update', () => {
  const SPEC_FILE = 'tests/e2e/first-launch-whats-new.spec.ts'
  const RUN = 'Run the first launch check'
  const CHECK = 'Fail a first launch run Playwright retried or reported flaky'

  it('runs that one spec with retries off and one worker, after the session restore check, whatever the checks before it answered', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${SPEC_FILE} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(RUN))
    expect(names().indexOf('Fail a session restore run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
  })

  it('fails the job when its report shows a retried, flaky or failed test, and its report is in the uploaded folder', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(RUN)).toBeLessThan(names().indexOf(CHECK))
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it, and the spec reads the Resume sessions window before the notes', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('the first launch after an update check')
    expect(read(SPEC_FILE)).toContain("test('the Resume sessions window comes first and the notes wait behind it")
  })
})

// 2.1.3-beta.42 (WAIT42 PR 7): after an update the question about Codex now comes before the release notes, and the two specs that read
// that order ran in no job either; the same dispatch runs them after the first launch check, on the same terms.
describe.each([
  { what: 'the upgrade\'s Codex question', spec: 'tests/e2e/codex-reconfirm-upgrade.spec.ts', runName: 'Run the upgrade Codex question check', checkName: 'Fail an upgrade Codex question run Playwright retried or reported flaky', after: 'Fail a first launch run Playwright retried or reported flaky', said: 'the upgrade Codex question check', reads: 'await questionFirst(page)' },
  { what: 'the stamped-ahead release notes', spec: 'tests/e2e/whats-new-stamped-ahead.spec.ts', runName: 'Run the stamped-ahead notes check', checkName: 'Fail a stamped-ahead notes run Playwright retried or reported flaky', after: 'Fail an upgrade Codex question run Playwright retried or reported flaky', said: 'the stamped-ahead release notes check', reads: 'codexAnswered: true' },
])('ci.yml: the Snap e2e dispatch also runs $what', ({ spec, runName, checkName, after, said, reads }) => {
  it('runs that one spec with retries off and one worker, in its turn, whatever the checks before it answered', () => {
    const run = step(runName)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx playwright test ${spec} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retries=0')
    expect(cmd.split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\|/)
    expect(cmd).toMatch(/--reporter=\S*\bjson\b/)
    expect(run.shell).toBe('bash')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(names().indexOf('Build the app')).toBeLessThan(names().indexOf(runName))
    expect(names().indexOf(after)).toBeLessThan(names().indexOf(runName))
  })

  it('fails the job when its report shows a retried, flaky or failed test, and its report is in the uploaded folder', () => {
    const run = step(runName)
    const check = step(checkName)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(check.shell).toBe('bash')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(String(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).startsWith(`${String(step('Run the Snap end-to-end check').env?.SNAP_E2E_OUT)}/`)).toBe(true)
    expect(names().indexOf(runName)).toBeLessThan(names().indexOf(checkName))
    expect(names().indexOf(checkName)).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is named in the text of the dispatch input that starts it, and the spec reads the new order', () => {
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain(said)
    expect(read(spec)).toContain(reads)
  })
})

// Review of the motion step: every `playwright
// test` run clears its output folder when it starts, test-results unless
// --output names another (Playwright 1.63, runner/tasks: "clear output"), and
// the job uploads test-results at its end. A run that shares a folder with
// an earlier one therefore deletes that run's own failure files (its error
// context and attachments) before they are uploaded. So the Snap run keeps
// test-results, and each run after it writes its own folder inside the
// uploaded one.
describe('ci.yml: the Snap e2e job\'s Playwright runs do not clear each other\'s files', () => {
  const RUNS = ['Run the Snap end-to-end check', 'Run the Accounts page layout check', 'Run the window motion check', 'Run the tab toast layout check', 'Run the sidebar refresh shots', 'Run the Services usage shots', 'Run the Sentinel shots', 'Run the command button shots', 'Run the Cloud Agents page check', 'Run the sidebar group drag check', 'Run the hang record check', 'Run the crash keepers check', 'Run the Logs shots', 'Run the title bar statuses shots', 'Run the config editor shots', 'Run the Agent tools page shots', 'Run the strip layout check at 1280', 'Run the session restore check', 'Run the first launch check', 'Run the upgrade Codex question check', 'Run the stamped-ahead notes check']
  // The folder a run writes its Playwright files to: its --output, read
  // through the step's env (a shell line may not hold an expression), or the
  // default.
  const outputOf = (name: string): string => {
    const run = step(name)
    const cmd = String(run.run).trim()
    const flags = cmd.match(/--output\b/g) ?? []
    if (flags.length === 0) return 'test-results'
    expect(flags, `${name}: --output more than once`).toHaveLength(1)
    const m = / --output "\$([A-Z][A-Z_]*)"$/.exec(cmd)
    expect(m, `${name}: --output is not the last flag, as a quoted env variable: ${cmd}`).not.toBeNull()
    const dir = String(run.env?.[m![1]] ?? '')
    expect(dir, `${name}: ${m![1]} is not set in the step's env`).not.toBe('')
    return dir
  }

  it('gives no two runs one output folder, and each run after the Snap run its own folder inside the uploaded one', () => {
    const snapOut = String(step(RUNS[0]).env?.SNAP_E2E_OUT)
    const dirs = RUNS.map(outputOf)
    expect(new Set(dirs).size, JSON.stringify(dirs)).toBe(RUNS.length)
    expect(dirs[0], 'the Snap run keeps the default folder').toBe('test-results')
    for (const [i, dir] of dirs.entries()) {
      if (i > 0) expect(dir.startsWith(`${snapOut}/`), `${RUNS[i]}: ${dir}`).toBe(true)
      expect(dir, RUNS[i]).not.toBe(snapOut)
    }
    // Not the folders the motion and toast specs write their own readings
    // to, and no run's folder inside another's.
    expect(dirs).not.toContain(String(step(RUNS[2]).env?.MOTION_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[3]).env?.TAB_TOAST_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[4]).env?.SIDEBAR_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[5]).env?.SERVICES_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[6]).env?.SENTINEL_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[7]).env?.COMMAND_BUTTONS_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[9]).env?.GROUP_DRAG_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[10]).env?.HANG_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[11]).env?.CRASH_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[12]).env?.LOGS_E2E_OUT))
    expect(dirs).not.toContain(String(step(RUNS[13]).env?.STATUSES_E2E_OUT))
    for (const a of dirs.slice(1)) for (const b of dirs.slice(1)) if (a !== b) expect(a.startsWith(`${b}/`), `${a} in ${b}`).toBe(false)
  })

  it('still uploads the folder the Snap run writes to by default, and the uploaded folder holds the others', () => {
    const upload = String(step('Upload the readings').with?.path)
    expect(upload).toContain('test-results')
    expect(upload).toContain(String(step(RUNS[0]).env?.SNAP_E2E_OUT))
  })
})

// 2.1.3-beta.40 (lane SNAPD740): Snap D7 lost the app twice to an exit of its
// own (0xC0000374) and nothing was kept, as closeIsolatedApp deletes the data
// dir. Windows Error Reporting keeps a dump of electron.exe, set on the runner
// only, and the dumps are uploaded only when the job fails.
describe('ci.yml: the Snap e2e job keeps a crash dump of the app, on the runner only', () => {
  const arm = () => step('Keep a crash dump of the app')
  const dumps = '${{ runner.temp }}/app-dumps'

  it('sets LocalDumps for electron.exe before the first Playwright run, into a folder of the runner\'s own temp', () => {
    expect(arm().shell).toBe('pwsh')
    expect(arm().if, 'it runs whatever came before').toBeUndefined()
    expect(arm().env?.APP_DUMPS).toBe(dumps)
    const run = String(arm().run)
    expect(run).toContain('$key = "$wer\\LocalDumps\\electron.exe"')
    expect(run).toMatch(/-Name DumpFolder -PropertyType ExpandString -Value \$env:APP_DUMPS/)
    expect(run).toMatch(/-Name DumpCount -PropertyType DWord -Value 3 /)
    expect(run).toMatch(/-Name DumpType -PropertyType DWord -Value 0 /)
    // Private read-write memory (0x200, the heaps) and no mapped files (0x2, full memory, is not asked for).
    const flags = Number(/-Name CustomDumpFlags -PropertyType DWord -Value (0x[0-9A-Fa-f]+)/.exec(run)?.[1])
    expect(flags & 0x200, 'the heaps').toBe(0x200)
    expect(flags & 0x2, 'no full memory').toBe(0)
    // No dialog to wait on, and no key that exists emptied by New-Item -Force.
    expect(run).toContain('-Name DontShowUI -Type DWord -Value 1')
    expect(run).not.toMatch(/New-Item -Path \$(wer|key) -Force/)
    expect(names().indexOf(String(arm().name))).toBeLessThan(names().indexOf('Run the Snap end-to-end check'))
  })

  it('names and uploads the dumps only when the job failed, after the last check and before the readings\' upload', () => {
    const name = step('Name the app\'s crash dumps')
    const upload = step('Upload the app\'s crash dumps')
    for (const s of [name, upload]) expect(s.if, String(s.name)).toBe('failure()')
    expect(name.env?.APP_DUMPS).toBe(dumps)
    expect(String(upload.uses)).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(upload.with?.path).toBe(dumps)
    expect(upload.with?.name).toBe('app-dumps-${{ matrix.os }}')
    expect(upload.with?.['if-no-files-found']).toBe('ignore')
    const at = names().indexOf(String(upload.name))
    expect(at).toBeGreaterThan(names().indexOf('Fail a strip layout run Playwright retried or reported flaky'))
    expect(at).toBeLessThan(names().indexOf('Upload the readings and the report'))
  })

  it('is set nowhere else: not in another job, not in the app or its installer', () => {
    const others = Object.entries(ci.jobs).filter(([id]) => id !== 'snap-e2e').map(([, j]) => JSON.stringify(j))
    for (const j of others) expect(j).not.toContain('LocalDumps')
    for (const f of ['src/main/index.ts', 'electron-builder.yml', 'build/installer.nsh']) {
      if (existsSync(resolve(ROOT, f))) expect(read(f), f).not.toContain('LocalDumps')
    }
  })
})

// 2.1.3-beta.40 (lane QSTALL40, issue 808, round 2): the dumps above were looked at only when something else had failed the job, so a close that
// crashed the app (the abort at Node's teardown, exit code c0000409, in 2 closes of one run and 1 of the next) passed when the tree kill ended it.
// Any crash of electron.exe in the job, from the arm step on, is the job's own red now: a dump in the folder, or an Application Error event.
describe('ci.yml: the Snap e2e job fails when the app crashed in it', () => {
  const guard = () => step('Fail a run in which the app crashed')
  const dumps = '${{ runner.temp }}/app-dumps'

  it('is a step of its own, run whatever the checks before it answered, after the last check and before the dumps are named and uploaded', () => {
    expect(guard().shell).toBe('pwsh')
    expect(guard().if).toBe('${{ !cancelled() }}')
    expect(guard().env?.APP_DUMPS).toBe(dumps)
    expect(guard()['continue-on-error']).toBeUndefined()
    const at = names().indexOf(String(guard().name))
    expect(at).toBeGreaterThan(names().indexOf('Fail a strip layout run Playwright retried or reported flaky'))
    expect(at, 'the dumps it names are the ones a failed job uploads').toBeLessThan(names().indexOf("Name the app's crash dumps"))
    expect(at).toBeLessThan(names().indexOf("Upload the app's crash dumps"))
  })

  it('counts the dumps in the folder and the Application Error events of electron.exe since the arm step, and fails on either', () => {
    const run = String(guard().run)
    expect(run).toContain('Get-ChildItem -Path $env:APP_DUMPS -Filter *.dmp')
    expect(run).toContain('Get-WinEvent')
    expect(run).toContain("ProviderName = 'Application Error'")
    expect(run).toMatch(/Id\s*=\s*1000/)
    expect(run).toContain('StartTime = $since')
    expect(run).toMatch(/electron\\\.exe/)
    expect(run).toContain('$env:SNAP_E2E_CRASH_SINCE')
    expect(run).toMatch(/if \(\$events\.Count -gt 0 -or \$dumps\.Count -gt 0\)/)
    expect(run, 'a crash is the job\'s red').toMatch(/exit 1/)
  })

  it('is told when to start counting by the arm step, which writes it into the job\'s env, and counts nothing before it', () => {
    const arm = String(step('Keep a crash dump of the app').run)
    expect(arm).toContain('SNAP_E2E_CRASH_SINCE=')
    expect(arm).toContain('$env:GITHUB_ENV')
    expect(arm).toContain("ToString('o')")
  })

  it('names what it found in one line each, without a path, a user or a host', () => {
    const run = String(guard().run)
    expect(run).toContain('app crashes since the arm step')
    expect(run).not.toMatch(/\$env:(USERNAME|COMPUTERNAME|USERPROFILE)/)
  })
})

// 2.1.3-beta.45, GUIDE45: the same dispatch runs the Feature Guide's page in the built app, in a job of its own. The page shows the recorder's
// pictures, which are not in git, so the job takes them from guide-walks.yml's green runs; that reading is why it alone has `actions: read`.
describe('ci.yml: the Snap e2e dispatch also runs the Feature Guide page, in a job of its own', () => {
  const guide = ci.jobs['guide-page']
  const GUIDE_SPEC = 'tests/e2e/guide-page.spec.ts'
  const stepOf = (name: string): Step => {
    const s = guide.steps.find((x) => x.name === name)
    expect(s, `no step named "${name}"`).toBeDefined()
    return s as Step
  }

  it('runs on a dispatch with snap_e2e set and on nothing else, needs no job and is needed by none', () => {
    expect(evalIf(guide.if, dispatch({ snap_e2e: true }))).toBe(true)
    expect(evalIf(guide.if, dispatch({ snap_e2e: false, windows_tests: true }))).toBe(false)
    expect(evalIf(guide.if, push())).toBe(false)
    for (const action of ci.on.pull_request.types) expect(evalIf(guide.if, pr(action)), action).toBe(false)
    expect(guide.needs).toBeUndefined()
    for (const [id, j] of Object.entries(ci.jobs)) expect(([] as unknown[]).concat(j.needs ?? []), `${id} needs guide-page`).not.toContain('guide-page')
    expect(String(ci.on.workflow_dispatch.inputs.snap_e2e.description)).toContain('Feature Guide page check')
  })

  it('reads only, holds no secret, gives the job token to the one step that takes the pictures, and pins every action', () => {
    expect(guide.permissions).toEqual({ contents: 'read', actions: 'read' })
    expect(JSON.stringify(guide)).not.toMatch(/secrets\./)
    const withToken = guide.steps.filter((s) => /github\.token|GITHUB_TOKEN/.test(JSON.stringify(s)))
    expect(withToken.map((s) => s.name)).toEqual(['Take the recorded pictures'])
    expect(withToken[0].env).toEqual({ GH_TOKEN: '${{ github.token }}' })
    expect(withToken[0].uses).toBeUndefined()
    const used = guide.steps.filter((s) => s.uses).map((s) => String(s.uses))
    for (const u of used) expect(u).toMatch(/@[0-9a-f]{40}$/)
    expect(guide.steps.find((s) => String(s.uses).startsWith('actions/checkout@'))?.with?.['persist-credentials']).toBe(false)
  })

  it('takes only the packs of green recorder runs, lays them out with the unpacker before the build, then runs the one spec with retries off', () => {
    const take = String(stepOf('Take the recorded pictures').run)
    // The green runs of the recorder, of which only this repository's own are taken.
    expect(take).toContain('gh api "repos/$GITHUB_REPOSITORY/actions/workflows/guide-walks.yml/runs?status=success&per_page=60"')
    expect(take).toContain('node scripts/guide-walks/newest-fit.cjs --own-runs "$RUNNER_TEMP/guide-walks-runs.json" "$GITHUB_REPOSITORY"')
    expect(take).not.toContain('gh run list')
    expect(take).toContain('-R "$GITHUB_REPOSITORY"')
    expect(take).toContain('-n guide-packs')
    // Of each walk and theme only a pack recorded from the walk file of this tree (newest-fit.cjs).
    expect(take).toContain('node scripts/guide-walks/newest-fit.cjs "$RUNNER_TEMP/guide-packs" "${taken[@]}"')
    expect(take).not.toMatch(/\bcp\b/)
    expect(String(stepOf('Lay the pictures out for the build').run)).toBe('node scripts/guide-walks/unpack.cjs "$RUNNER_TEMP"/guide-packs/*.pack --pictures src/renderer/public/guide-pictures --text src/renderer/guide/pictures')
    const order = guide.steps.map((s) => String(s.name ?? s.uses))
    const at = (name: string) => order.indexOf(name)
    expect(at('Take the recorded pictures')).toBeLessThan(at('Lay the pictures out for the build'))
    expect(at('Lay the pictures out for the build')).toBeLessThan(at('Build the app'))
    expect(at('Build the app')).toBeLessThan(at('Run the guide page check'))
    expect(stepOf('Run the guide page check').run).toBe(`npx playwright test ${GUIDE_SPEC} --retries=0 --workers=1 --reporter=list,json --output "$GUIDE_RESULTS"`)
    expect(stepOf('Fail a run Playwright retried or reported flaky').run).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(stepOf('Upload the pictures and the report').if).toBe('always()')
    expect(stepOf('Upload the pictures and the report').with?.path).toBe('${{ runner.temp }}/guide-page')
  })

  it('gives the spec\'s own bounds room in the job\'s time', () => {
    const src = read(GUIDE_SPEC)
    const own = [...src.matchAll(/test\.setTimeout\((\d[\d_]*)\)/g)].map((m) => Number(m[1].replace(/_/g, '')))
    const slots = (src.match(/^\s*test\.(beforeAll|afterAll)\(/gm) ?? []).length + (src.match(/^\s*test\(/gm) ?? []).length
    expect(own, 'every hook and test names its own bound').toHaveLength(slots)
    const minutes = own.reduce((a, b) => a + b, 0) / 60_000
    // What is left is the setting up: the dependencies, the pictures and the build.
    expect(Number(guide['timeout-minutes']) - minutes).toBeGreaterThanOrEqual(20)
  })
})
