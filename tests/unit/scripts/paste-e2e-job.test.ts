import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The Paste e2e (os) job of ci.yml (plan 2.1.3-beta.21 phase 3, 3.2 and 3.3;
 * ADR-032). It builds the app and runs real Claude Code
 * and Codex on the GitHub macOS and Ubuntu runners, so it must start ONLY on
 * a dispatch that names its part (`paste_e2e`: probe or readings), never on a
 * pull request or a push, and must not be one of the checks a PR or the
 * release gate waits for: it is section evidence. Playwright runs with
 * retries off, and each run's report is read by the no-retry check, which
 * runs even after a red Playwright step. On Linux the spec runs once per
 * state of the programs Claude Code reads the clipboard with, under Xvfb,
 * in the order neither, xclip, then wl-paste alone; from 2.1.3-beta.38
 * (SMF38) the readings run once more on each system with Claude Code's tab
 * in a holder of the session helper, which the job builds first. Its
 * condition is EVALUATED here for each event, as snap-e2e-job.test.ts does.
 * Red on e89996bb: no such job.
 *
 * Not checked here: what the spec asserts (the dispatch shows it).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown> }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; env?: Record<string, unknown>; steps: Step[]; strategy?: { matrix: Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: unknown }
type Input = { type?: string; default?: unknown; required?: boolean; description?: string }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['paste-e2e']

const REQUIRED_CHECKS = ['Test (windows-2025)', 'Test (macos-latest)']
const OSES = ['macos-latest', 'ubuntu-latest']
const SPEC = 'tests/e2e/paste-unix.spec.ts'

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
  expect(job, 'ci.yml has no `paste-e2e` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (name: string): Step => {
  const s = job.steps.find((x) => x.name === name)
  expect(s, `no step named "${name}"`).toBeDefined()
  return s as Step
}
const names = () => job.steps.map((s) => String(s.name ?? s.uses))
/** Every step of the job with an id, as having passed (`steps.<id>.outcome`). */
const passed = (failed: string[] = []) => Object.fromEntries(job.steps.filter((s) => s.id).map((s) => [s.id, { outcome: failed.includes(String(s.id)) ? 'failure' : 'success' }]))
/** Whether a step runs on `os` for the dispatch's part, after earlier steps passed. */
const on = (s: Step, os: 'macOS' | 'Linux', part: string, failed: string[] = []) => s.if === undefined || evalIf(s.if, { ...dispatch({ paste_e2e: part }), runner: { os }, steps: passed(failed) })

describe('ci.yml: the Paste e2e job runs only on a dispatch that names its part', () => {
  it('exists, as Paste e2e (macos-latest) and (ubuntu-latest)', () => {
    expect(job, 'ci.yml has no `paste-e2e` job').toBeDefined()
    expect(job.strategy?.matrix.os).toEqual(OSES)
    expect(OSES.map((os) => String(evalValue(job.name, { matrix: { os } })))).toEqual(['Paste e2e (macos-latest)', 'Paste e2e (ubuntu-latest)'])
    expect(OSES.map((os) => String(evalValue(job['runs-on'], { matrix: { os } })))).toEqual(OSES)
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Paste e2e')).map(([id]) => id)).toEqual(['paste-e2e'])
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push()), 'push').toBe(false)
  })

  it('starts on a dispatch with paste_e2e probe or readings, and on no other dispatch', () => {
    expect(runs(dispatch({ paste_e2e: 'probe' }))).toBe(true)
    expect(runs(dispatch({ paste_e2e: 'readings' }))).toBe(true)
    for (const v of ['', 'gate', 'true', 'probe readings']) expect(runs(dispatch({ paste_e2e: v })), JSON.stringify(v)).toBe(false)
    // GitHub compares strings without case, so the spec reads the part in lower case too.
    expect(runs(dispatch({ paste_e2e: 'PROBE' }))).toBe(true)
    expect(read(SPEC)).toContain("(process.env.PASTE_E2E ?? '').toLowerCase()")
    expect(runs(dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'paste_e2e')
    expect(others.length, 'the other inputs are read from the workflow').toBeGreaterThan(2)
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(runs(dispatch(all))).toBe(false)
    expect(runs(dispatch({ ...all, paste_e2e: 'probe' }))).toBe(true)
  })

  it('does not start the Snap e2e job, and the Snap e2e dispatch does not start it', () => {
    expect(evalIf(ci.jobs['snap-e2e'].if, dispatch({ paste_e2e: 'probe' }))).toBe(false)
    expect(runs(dispatch({ snap_e2e: true, snap_e2e_paste: 'probe' }))).toBe(false)
  })

  it('is named by one string input that is empty unless set', () => {
    const input = ci.on.workflow_dispatch.inputs.paste_e2e
    expect(input, 'no paste_e2e dispatch input').toBeDefined()
    expect(input.type).toBe('string')
    expect(input.default).toBe('')
    expect(input.required).toBe(false)
    expect(String(input.description)).toMatch(/probe.*PM1.*PM2.*PL1/)
  })

  it('is none of the required checks, not a Test job, not needed by any job, and not in release.yml or the release gate', () => {
    for (const os of OSES) {
      const name = String(evalValue(job.name, { matrix: { os } }))
      expect(REQUIRED_CHECKS).not.toContain(name)
      expect(name.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(name)).toBe(false)
    }
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('paste-e2e'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    expect(read('.github/workflows/release.yml')).not.toMatch(/paste[-_]e2e|paste-unix/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/paste[-_ ]e2e|paste-unix/i)
  })
})

describe('ci.yml: the Paste e2e job only reads, runs Playwright once per test, and keeps its readings', () => {
  it('has read-only permissions, no secret anywhere, and a checkout that leaves no token on disk', () => {
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = job.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
  })

  it('pins every action by commit', () => {
    const uses = job.steps.filter((s) => s.uses).map((s) => String(s.uses))
    expect(uses.length).toBeGreaterThanOrEqual(4)
    for (const u of uses) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
  })

  it('reads no expression in a shell line, and no runner value in the job env', () => {
    for (const s of job.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    expect(JSON.stringify(job.env ?? {})).not.toContain('runner.')
  })

  it('installs, rebuilds the native modules for Electron, builds the app and installs both CLIs before any Playwright run', () => {
    expect(step('Install dependencies').run).toBe('npm ci --ignore-scripts')
    expect(step('Install Electron binary').run).toBe('node node_modules/electron/install.js')
    expect(String(step('Rebuild native modules').run)).toContain("onlyModules: ['node-pty', 'better-sqlite3']")
    // node-pty's close-on-exec line goes in before the rebuild (the guard is node-pty-close-on-exec.test.ts).
    expect(String(step('Rebuild native modules').run).split('\n')[0]).toBe('node scripts/node-pty-close-on-exec.mjs')
    expect(step('Build the app').run).toBe('npm run build')
    const codex = step('Install Codex 0.157.1 into its own prefix')
    expect(String(codex.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "@openai/codex@$CODEX_VERSION"')
    expect(codex.env?.CODEX_VERSION).toBe('0.157.1')
    const claude = step('Install Claude Code 2.1.332 into its own prefix')
    expect(String(claude.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "$CLAUDE_PACKAGE@$CLAUDE_VERSION"')
    expect(claude.env?.CLAUDE_VERSION).toBe('2.1.332')
    const firstRun = names().findIndex((n) => n.startsWith('Run the paste end-to-end check'))
    for (const n of ['Build the app', 'Install Codex 0.157.1 into its own prefix', 'Install Claude Code 2.1.332 into its own prefix', 'Locate the installed Claude Code']) expect(names().indexOf(n), n).toBeLessThan(firstRun)
  })

  it('each Playwright run is the one spec, retries off, one worker, its JSON report read by the next step even after a red run', () => {
    const runSteps = job.steps.filter((s) => String(s.name ?? '').startsWith('Run the paste end-to-end check'))
    expect(runSteps.map((s) => s.name)).toEqual([
      'Run the paste end-to-end check (macOS)',
      'Run the paste end-to-end check, held (macOS)',
      'Run the paste end-to-end check, neither program (Linux)',
      'Run the paste end-to-end check, xclip (Linux)',
      'Run the paste end-to-end check, held, xclip (Linux)',
      'Run the paste end-to-end check, wl-paste alone (Linux)',
    ])
    for (const run of runSteps) {
      const cmd = String(run.run).trim()
      const pw = cmd.slice(cmd.indexOf('npx playwright test'))
      expect(pw.startsWith(`npx playwright test ${SPEC} `), cmd).toBe(true)
      expect(pw.split(/\s+/)).toContain('--retries=0')
      expect(pw.split(/\s+/)).toContain('--workers=1')
      expect(cmd.match(/--retries\b/g)).toHaveLength(1)
      expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\||continue-on-error/)
      expect(pw).toMatch(/--reporter=\S*\bjson\b/)
      expect(run.env?.PASTE_E2E).toBe('${{ inputs.paste_e2e }}')
      expect(run.env?.PASTE_E2E_CODEX).toBe(step('Install Codex 0.157.1 into its own prefix').env?.PREFIX)
      expect(run.env?.PASTE_E2E_CLAUDE).toBe('${{ steps.claudebin.outputs.dir }}')
      const at = job.steps.indexOf(run)
      const check = job.steps[at + 1]
      expect(String(check.name), `the step after "${run.name}"`).toMatch(/^Fail a .*run Playwright retried or reported flaky/)
      expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
      expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
      expect(String(check.if)).toContain('!cancelled()')
    }
    const reports = runSteps.map((s) => s.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(new Set(reports).size, 'each run its own report').toBe(reports.length)
    expect(read(SPEC)).toContain('PASTE_E2E_CLAUDE')
  })

  it('on Linux: under Xvfb, neither program first (both removed), then xclip, then wl-paste alone; each state named to the spec, for both parts', () => {
    const linux = job.steps.filter((s) => on(s, 'Linux', 'probe') && !on(s, 'macOS', 'probe'))
    const order = ['Let Electron\'s sandbox run (Linux)', 'Install Xvfb (Linux)', 'Remove xclip and wl-clipboard (Linux)', 'Run the paste end-to-end check, neither program (Linux)', 'Install xclip (Linux)', 'Run the paste end-to-end check, xclip (Linux)', 'Swap xclip for wl-clipboard (Linux)', 'Run the paste end-to-end check, wl-paste alone (Linux)']
    const at = order.map((n) => names().indexOf(n))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const n of order) expect(linux.map((s) => s.name), n).toContain(n)
    expect(String(step('Remove xclip and wl-clipboard (Linux)').run)).toMatch(/apt-get remove -y -q xclip wl-clipboard/)
    // Chromium's namespace sandbox, every process the runner user's, not the
    // setuid helper (run 46141007842).
    expect(String(step('Let Electron\'s sandbox run (Linux)').run).trim()).toBe('sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0')
    expect(JSON.stringify(job.steps)).not.toMatch(/chmod 4755|chrome-sandbox/)
    expect(String(step('Install xclip (Linux)').run)).toMatch(/apt-get install -y -q xclip$/)
    expect(String(step('Swap xclip for wl-clipboard (Linux)').run)).toMatch(/apt-get remove -y -q xclip\n.*apt-get install -y -q wl-clipboard/)
    const tools = { 'neither program': 'none', xclip: 'xclip', 'wl-paste alone': 'wl-paste' } as const
    for (const [label, value] of Object.entries(tools)) {
      const run = job.steps.find((s) => String(s.name).startsWith(`Run the paste end-to-end check, ${label}`))!
      expect(run.env?.PASTE_E2E_LINUX_TOOLS, label).toBe(value)
      expect(String(run.run).startsWith('xvfb-run -a '), label).toBe(true)
    }
    // Every state for both parts: readings check the hint without xclip,
    // with neither program and with wl-paste alone (PL1).
    for (const n of order) expect(on(step(n), 'Linux', 'readings'), n).toBe(true)
    // None of it on macOS, and the macOS run not on Linux.
    for (const n of order) expect(on(step(n), 'macOS', 'probe'), n).toBe(false)
    expect(on(step('Run the paste end-to-end check (macOS)'), 'Linux', 'probe')).toBe(false)
    expect(on(step('Run the paste end-to-end check (macOS)'), 'macOS', 'readings')).toBe(true)
  })

  // SMF38 review: the session helper is built before the paste runs, so a
  // direct run that waited on success() would be skipped by a red helper
  // build, which the job's order before SMF38 never allowed. Each direct run
  // waits on the setup steps before the helper's instead.
  it('a red helper build skips no direct paste run: each waits on the setup before it, not on success()', () => {
    const helperSteps = ['Install the pinned Rust toolchain', 'Build the session helper (release)', 'Put the session helper beside the built app'].map(step)
    // Nothing can name a helper step's outcome, so only an implicit success() could read one.
    for (const s of helperSteps) expect(s.id, String(s.name)).toBeUndefined()
    const setup = names().indexOf('Locate the installed Claude Code')
    expect(step('Locate the installed Claude Code').id).toBe('claudebin')
    for (const s of helperSteps) expect(job.steps.indexOf(s), String(s.name)).toBeGreaterThan(setup)
    const direct: Array<[string, 'macOS' | 'Linux', string]> = [
      ['Run the paste end-to-end check (macOS)', 'macOS', 'claudebin'],
      ['Remove xclip and wl-clipboard (Linux)', 'Linux', 'claudebin'],
      ['Run the paste end-to-end check, neither program (Linux)', 'Linux', 'noclip'],
    ]
    expect(step('Remove xclip and wl-clipboard (Linux)').id).toBe('noclip')
    for (const [n, os, waits] of direct) {
      // A status function in the condition: GitHub adds no success() to it.
      expect(String(step(n).if), n).toMatch(/!cancelled\(\)/)
      expect(String(step(n).if), n).not.toMatch(/success\(\)|always\(\)/)
      for (const part of ['probe', 'readings']) {
        expect(on(step(n), os, part), `${n} ${part}`).toBe(true)
        expect(on(step(n), os, part, [waits]), `${n} ${part}, ${waits} failed`).toBe(false)
      }
      expect(job.steps.indexOf(step(n)), n).toBeGreaterThan(job.steps.indexOf(helperSteps[2]))
    }
    // The held runs read the helper's absence as SETUP, not as the app.
    expect(read(SPEC)).toContain('SETUP, not the app: the job did not put the session helper where the app reads it')
  })

  it('uploads the readings and the reports as paste-e2e-<os> even when a step failed', () => {
    const upload = step('Upload the readings and the reports')
    expect(String(upload.uses)).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('paste-e2e-${{ matrix.os }}')
    expect(String(upload.with?.path)).toContain(String(step('Run the paste end-to-end check (macOS)').env?.PASTE_E2E_OUT))
  })

  it('has a job timeout set per part, which no step raises', () => {
    const minutes = (part: string) => Number(evalValue(job['timeout-minutes'], dispatch({ paste_e2e: part })))
    // 2.1.3-beta.38: 60 and 50, then the crash resume check's two tests
    // (agent sessions through the helper off and on, 240 s each); RECP3 PR 3
    // adds its third (nothing saved, 240 s) and the helper's release build
    // (about 5 minutes on these runners): 12 more. 2.1.3-beta.38 (SMF38): the
    // readings' held run, Linux's in the xclip state (one Claude Code tab's
    // start, 2 minutes, and its three presses, about 5): 7 more for readings
    // alone, which is the only part it runs for.
    const spec = read('tests/e2e/crash-keepers.spec.ts')
    expect(spec).toContain('test.setTimeout(240_000)')
    expect(spec).toContain("for (const route of ['off', 'on', 'default'] as const)")
    expect(minutes('probe')).toBe(80)
    expect(minutes('readings')).toBe(77)
    for (const s of job.steps) expect((s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name)).toBeUndefined()
  })
})

// 2.1.3-beta.38, crash recovery phase 3 ("Sessions outlive the app", PR 1):
// the guard on macOS and Linux, where no take-over is built: two tabs
// resumed, the app killed with SIGKILL, and the next start's Resume prompt
// offers each tab. It runs for either part, after the paste runs whatever
// they answered, under Xvfb on Linux, with retries off and its own report
// read by the no-retry check, and its own output folder.
describe('ci.yml: the Paste e2e job also runs the crash resume check', () => {
  const CRASH_SPEC = 'tests/e2e/crash-keepers.spec.ts'
  const RUN = 'Run the crash resume check'
  const CHECK = 'Fail a crash resume run Playwright retried or reported flaky'

  it('runs that one spec once on each system, under Xvfb on Linux, retries off, one worker, its own output folder, after the paste runs', () => {
    const run = step(RUN)
    const cmd = String(run.run).trim()
    const lines = cmd.split('\n').map((l) => l.trim())
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe('if [ "$RUNNER_OS" = "Linux" ]; then set -- xvfb-run -a --server-args="-screen 0 1920x1080x24"; else set --; fi')
    expect(lines[1].startsWith(`"$@" npx playwright test ${CRASH_SPEC} `), lines[1]).toBe(true)
    expect(lines[1].split(/\s+/)).toContain('--retries=0')
    expect(lines[1].split(/\s+/)).toContain('--workers=1')
    expect(cmd.match(/--retries\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--repeat-each|--last-failed|\|\||continue-on-error/)
    expect(lines[1]).toMatch(/--reporter=\S*\bjson\b/)
    expect(lines[1].endsWith(' --output "$CRASH_RESULTS"'), lines[1]).toBe(true)
    expect(String(run.env?.CRASH_RESULTS).startsWith(`${String(step('Run the paste end-to-end check (macOS)').env?.PASTE_E2E_OUT)}/`)).toBe(true)
    expect(String(run.if)).toBe('${{ !cancelled() }}')
    for (const os of ['macOS', 'Linux'] as const) for (const part of ['probe', 'readings']) expect(on(run, os, part), `${os} ${part}`).toBe(true)
    const lastPaste = names().indexOf('Fail a Linux run Playwright retried or reported flaky, wl-paste alone')
    expect(names().indexOf('Fail a macOS run Playwright retried or reported flaky')).toBeLessThan(names().indexOf(RUN))
    expect(lastPaste).toBeLessThan(names().indexOf(RUN))
    expect(read(CRASH_SPEC)).toContain("'SIGKILL'")
  })

  // Fix round 1: off Windows the next start is ended as closeIsolatedApp ends
  // a start (a close raced against 5 s, then its process group), and then
  // what the test's starts left running is swept as paste-unix.spec.ts sweeps
  // it: the vision browser the app starts at boot on this run's port is
  // detached and keeps the app's output open, so Playwright's worker teardown
  // waited past its 30 s on Linux once the next start lived through its Resume
  // (runs 49159210874 and 49160790931).
  it('ends the next start off Windows as closeIsolatedApp ends a start, not by its main process alone', () => {
    const spec = read(CRASH_SPEC)
    const cleanUp = spec.slice(spec.indexOf('async function cleanUp('), spec.indexOf('async function firstRun('))
    expect(cleanUp).toContain('if (IS_WIN) kill(pidOf(next?.app))\n  else await endStart(next?.app)')
    const end = spec.slice(spec.indexOf('async function endStart('), spec.indexOf('async function cleanUp('))
    expect(end).toMatch(/Promise\.race\(\[app\.close\(\)[^\n]*sleep\(5_000\)\]\)/)
    const groupKill = /process\.kill\(-pid, 'SIGKILL'\)/
    expect(end).toMatch(groupKill)
    expect(end.indexOf('Promise.race')).toBeLessThan(end.search(groupKill))
  })

  it('sweeps what the starts left running off Windows, the vision browser on this run\'s port included, and records it', () => {
    const spec = read(CRASH_SPEC)
    const cleanUp = spec.slice(spec.indexOf('async function cleanUp('), spec.indexOf('async function firstRun('))
    expect(cleanUp).toContain('if (!IS_WIN && dataDir) return sweepLeftovers(dataDir, tag ?? process.platform)')
    expect(cleanUp.indexOf('await closeIsolatedApp(ctx)')).toBeGreaterThan(-1)
    expect(cleanUp.indexOf('await closeIsolatedApp(ctx)')).toBeLessThan(cleanUp.indexOf('return sweepLeftovers('))
    expect(spec).toContain('const VISION_PORT = resolveCdpPort(false)')
    expect(spec).toContain('args.includes(dataDir) || args.includes(ELECTRON_DIST) || visionBrowserOfThisPort(args)')
    // The choice and the end are the shared helper's (tests/unit/e2e-leftover-sweep.test.ts): everything under a leftover goes too, by pid and start time.
    expect(spec).toContain("import { hostPipeIo, hostSweepIo, identityOf, readPipeHolders, readSweepRows, runSweep, sameProcess, startIdentity, type HeldStart, type Identity } from './helpers/leftover-sweep'")
    expect(spec).toContain('before: runningBefore,\n    starts,')
    expect(spec).toContain('const swept = await runSweep(hostSweepIo, {')
    expect(spec).toContain('runningBefore = readSweepRows().map(identityOf)')
    expect(spec).not.toMatch(/\bleftovers\(dataDir\)|processKey|runningBefore\.has\(/)
    // What it records keeps its keys (leftovers, refused, after), and adds the programs taken for running under another, and the rounds.
    expect(spec).toContain("record(`teardown-${tag}`, {\n    leftovers: shownProcesses(dataDir, swept.found),\n    refused: swept.refused,\n    after: shownProcesses(dataDir, swept.after),")
    expect(spec).toContain('    under: swept.under.map(')
    expect(spec).toContain('    rounds: swept.rounds,')
    // And, from CI run 50515915012, the programs taken for the program group of a start, and the starts' pids.
    expect(spec).toContain('    grouped: swept.grouped.map(')
    expect(spec).toContain('    starts: starts.map((s) => s.pid),')
    // Each start of the app is noted as it is made: the first (launchIsolatedApp) and the next (launchAt); a test's list starts empty.
    expect(spec).toContain('        noteStart(ctx.app)\n        current.ctx = ctx')
    expect(spec).toContain('  noteStart(app)\n  const page = await app.firstWindow()')
    expect(spec).toContain('  runningBefore = readSweepRows().map(identityOf)\n  starts = []')
    expect(spec).toContain('if (IS_WIN || !pid) return\n  starts.push(startIdentity(pid))')
    // A reading only: after the sweep, off nothing but Linux, a start that has not closed in 5 s is read for who holds its pipes, once the sweep has run.
    const sweep = spec.slice(spec.indexOf('async function sweepLeftovers('), spec.indexOf('// Linux (2.1.3-beta.38, #791)'))
    expect(sweep).toContain("if (process.platform === 'linux') {\n    for (const [i, child] of startChildren.entries()) {")
    expect(sweep).toContain('await readPipeHolders(child, hostPipeIo, (args) => args.split(dataDir).join(\'<data>\').slice(0, 160))')
    expect(sweep.indexOf('await runSweep(')).toBeLessThan(sweep.indexOf('await readPipeHolders('))
    expect(sweep.indexOf('await readPipeHolders(')).toBeLessThan(sweep.indexOf('return swept.found'))
    const test = spec.slice(spec.indexOf("test.describe('A crash offers each tab resumed (macOS, Linux)'"))
    expect(test.indexOf('noteRunningBefore()')).toBeLessThan(test.indexOf('await launchIsolatedApp('))
    expect(test).toContain("const tag = `${process.platform}-route-${route}`")
    expect(test).toContain('const swept = await cleanUp(tag)')
  })

  // 2.1.3-beta.40, CI run 50511914191: a program the vision browser started (and the two cat programs under it) was left running after the
  // sweep ended the browser, because the sweep knew a leftover by its command line alone. The one choice and end is helpers/leftover-sweep.ts's,
  // read by tests/unit/e2e-leftover-sweep.test.ts, and both specs make it through that one function.
  it('paste-unix.spec.ts ends what it leaves through the same function, and records its three readings as before', () => {
    const spec = read(SPEC)
    expect(spec).toContain("import { hostPipeIo, hostSweepIo, identityOf, readPipeHolders, readSweepRows, runSweep, startIdentity, type Identity } from './helpers/leftover-sweep'")
    expect(spec).toContain('args.includes(dataDir) || args.includes(ELECTRON_DIST) || visionBrowserOfThisPort(args)')
    expect(spec).toContain('runningBefore = readSweepRows().map(identityOf)\n  starts = []')
    expect(spec).toContain('const swept = dataDir ? await runSweep(hostSweepIo, sweepOf(dataDir))')
    expect(spec).toContain('leftovers: swept.found.map(shown), refused: swept.refused, after: swept.after.map(shown)')
    // The program group of the app's start is swept too (CI run 50515915012): noted once the app is up, handed to the sweep, and read back.
    expect(spec).toContain('before: runningBefore,\n  starts,')
    expect(spec).toContain('const appPid = ctx.app.process().pid\n  if (appPid) starts.push(startIdentity(appPid))')
    // And, on Linux, who holds the app's pipes when its start has not closed 5 s after the sweep: read from the process taken before the close, saved after the sweep.
    expect(spec).toContain('try { appChild = ctx?.app.process() } catch { /* the process is gone */ }')
    expect(spec).toContain('if (IS_LINUX && appChild) {\n    const held = await readPipeHolders(appChild, hostPipeIo,')
    expect(spec).toContain('if (held) save(`${name}-pipe-holders`, held)')
    expect(spec.indexOf('appChild = ctx?.app.process()')).toBeLessThan(spec.indexOf('await closeIsolatedApp(ctx)'))
    expect(spec.indexOf('await runSweep(hostSweepIo')).toBeLessThan(spec.indexOf('await readPipeHolders(appChild'))
    expect(spec).toContain('grouped: swept.grouped.map((p) => ({ ppid: p.ppid, pgid: p.pgid, ...shown(p) })), starts: starts.map((s) => s.pid)')
    expect(spec).not.toMatch(/process\.kill\(p\.pid|processKey|runningBefore\.has\(|\bleftovers\(dataDir/)
    // Closed first, then swept: the sweep reads what the close left.
    expect(spec.indexOf('await closeIsolatedApp(ctx)')).toBeLessThan(spec.indexOf('await runSweep(hostSweepIo'))
  })

  // 2.1.3-beta.38, #791: the check of each tab's resume list. On a Mac only
  // the primary account's tab starts: the app refuses any other Claude
  // account there (runs 49206284391, 49207503671 and 49214423493: tab B never
  // opened a list on macOS, and its log line says why). The spec expects a
  // list from each tab that can start, and reads the refusal for the one that
  // cannot, so one list on a Mac is the app's rule seen, not a list that did
  // not come and not a wait that ended by its timeout.
  it('expects a resume list from each tab the app lets start, and on a Mac reads the other tab\'s refusal in that tab', () => {
    const spec = read(CRASH_SPEC)
    expect(spec).toContain("const TABS_THAT_START = process.platform === 'darwin' ? [TAB_A] : [TAB_A, TAB_B]")
    expect(spec).toContain('await waitForResumeLists(ctx.dataDir, TABS_THAT_START)')
    // The wait ends when each of those tabs has its list; there is no fallback that accepts fewer.
    expect(spec).not.toMatch(/until\('two resume lists/)
    expect(spec).not.toContain('.catch(() => resumeLists(')
    // And the CLI it waits for is the stand-in itself, not any process under
    // the picker: the picker runs git (and, on a Mac, the developer tools'
    // license check) first, and run 49215905405 on macOS ended the wait on
    // those, listed no stand-in, and so held none to the kill check.
    expect(spec).toContain("const STAND_IN_SLEEP = 'sleep 3600'")
    expect(spec).toContain('`exec ${STAND_IN_SLEEP}`')
    expect(spec).toContain('c.ppid === picker.pid && c.args === STAND_IN_SLEEP')
    // The refusal the spec looks for is the app's own text (src/main/account-profiles.ts).
    const phrase = /const MAC_REFUSAL = '([^']+)'/.exec(spec)?.[1]
    expect(phrase, 'the spec names the refusal it looks for').toBeTruthy()
    expect(read('src/main/account-profiles.ts')).toMatch(new RegExp(`MAC_NON_PRIMARY_REFUSAL = '[^']*${String(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    expect(spec).toContain("process.platform === 'darwin'")
    // Account A is the primary one (the tab that starts on a Mac), account B is not.
    expect(spec).toMatch(/id: ACCOUNT_A, name: 'Account A'[^\n]*isPrimary: true/)
    expect(spec).not.toMatch(/id: ACCOUNT_B, name: 'Account B'[^\n]*isPrimary/)
  })

  // 2.1.3-beta.40, CI runs 50511914191 and 50515915012 (Paste e2e, ubuntu-latest, the crash resume check): the app runs `sh -c claude auth status` at
  // its start, and the stand-in used to wait there (exec sleep 3600). The test ends the app with SIGKILL, so nobody ended that sh or its sleep; each held
  // Playwright's pipes 3 and 4 (the app's output) and the worker teardown waited for them past its 30 s. The real CLI answers and exits, so the stand-in does.
  it('the CLI stand-in answers `auth status` at once as a signed-out Claude Code does, and exits, before it waits', () => {
    const spec = read(CRASH_SPEC)
    const stand = spec.slice(spec.indexOf('function standInBin('), spec.indexOf('const resumePrompt'))
    expect(spec).toContain(`const STAND_IN_AUTH_STATUS = '{"loggedIn":false}'`)
    // The form claude-cli-auth.ts parseAuthStatus reads: JSON with a boolean `loggedIn` (the answer a signed-out CLI gives, with exit 1, as the repository's other stand-ins give it).
    expect(JSON.parse(/const STAND_IN_AUTH_STATUS = '([^']+)'/.exec(spec)?.[1] ?? 'null')).toEqual({ loggedIn: false })
    expect(read('src/main/account-web/claude-cli-auth.ts')).toContain("typeof j?.loggedIn !== 'boolean'")
    expect(stand).toContain('`case "$1 $2" in \'auth status\') echo \'${STAND_IN_AUTH_STATUS}\'; exit 1;; esac`')
    // It answers before the stand-in prints its ready line and waits, and the resume lists are still told by the wait.
    expect(stand.indexOf("'auth status'")).toBeGreaterThan(-1)
    expect(stand.indexOf("'auth status'")).toBeLessThan(stand.indexOf('Crash keepers stand-in: ready'))
    expect(stand.indexOf('Crash keepers stand-in: ready')).toBeLessThan(stand.indexOf('exec ${STAND_IN_SLEEP}'))
    expect(stand).toContain('`case "$1" in --version|-v) echo "${VERSION_LINE}"; exit 0;; esac`')
  })

  // 2.1.3-beta.38, #791, the lane recheck's MINOR: nothing makes tab B's
  // refusal reach the check before the Mac check reads it. Tab B's start begins
  // when it is shown (the last step of showEach), and the refusal follows the
  // project-settings gate (55 ms later in run 49214423493), while tab A's list
  // can already be there at the wait's first look. One read right after that
  // wait held by timing only. The check waits for the line, ends the moment
  // it is there, and records how long it took. Since 2.1.3-beta.43 the app's
  // log holds only the kind of a start's error, so the check reads the
  // sentence in the tab, which it listens to before the tab starts.
  it('waits for the Mac refusal of tab B in its tab, and ends the wait the moment it is there', () => {
    const spec = read(CRASH_SPEC)
    expect(spec).toContain("await until(`tab ${TAB_B} to say its refusal`, REFUSAL_WAIT_MS,")
    expect(spec).toMatch(/const REFUSAL_WAIT_MS = \d[\d_]*\n/)
    expect(spec).toContain("if (process.platform === 'darwin') await hearTab(ctx.page, TAB_B)\n        await resumeAndShow(ctx.page)")
    // Not a single read of what the tab said.
    expect(spec).not.toMatch(/const refused = \(?await heardFrom\(/)
    expect(spec).toMatch(/record\(`tab-b-refused-\$\{tag\}`, \{ refused, msWaited: Date\.now\(\) - refusalWaitBegan \}\)/)
    expect(spec).toContain("expect.soft(refused, `tab ${TAB_B} says its start was refused: ${MAC_REFUSAL}`).toBe(true)")
  })

  // 2.1.3-beta.38, #791, the lane recheck's NIT: the timeline's times count
  // from when waitForResumeLists began (its docstring says so), which on Linux
  // is after the vision-masters read, not from when both tabs were shown. Its
  // key says what they count from.
  it('records the resume-list timeline under a key that says its times count from when the wait began', () => {
    const spec = read(CRASH_SPEC)
    expect(spec).toContain('record(`resume-list-timeline-${tag}`, { tabsThatStart: TABS_THAT_START, msAfterWaitBegan: waited.seen, missing: waited.missing })')
    expect(spec).not.toContain('msAfterBothShown')
    expect(spec).toContain('ms after the wait began')
  })

  // 2.1.3-beta.38 (RECP3 PR 3, the local default), run 49250343793: with the
  // route on or nothing saved, each tab's session is in a holder, and off
  // Windows a holder keeps its session, a resume list and its CLI included,
  // for the helper's own away clock (store::DEFAULT_AWAY_SECS, 120 s) once the
  // app is gone, by design: both Linux lists and the Mac's one still ran 10 s
  // after the kill, each in its holder, and the route off passed. The 10 s
  // check holds for the route off alone; with it on or nothing saved, each one
  // still running must run under a holder of this run's store (its parent
  // chain), so a list the app itself leaks still fails; each one's holder is
  // recorded; and the sweep's check stays in all three routes.
  it('holds the resume lists to the 10 s kill check with the route off alone, and otherwise to a holder of this run\'s store', () => {
    const spec = read(CRASH_SPEC)
    const unix = spec.slice(spec.indexOf("test.describe('A crash offers each tab resumed (macOS, Linux)'"))
    const TEN_S = "'every resume list, and the CLI under it, ended within 10 s of the kill'"
    // The 10 s check is made once, in the route-off branch.
    expect(spec.split(TEN_S)).toHaveLength(2)
    const off = unix.indexOf("if (route === 'off') {")
    const other = unix.indexOf('} else {', off)
    expect(off, 'the kill check branches on the route').toBeGreaterThan(-1)
    expect(other).toBeGreaterThan(off)
    const offBranch = unix.slice(off, other)
    expect(offBranch).toContain(`expect.soft(shownProcesses(ctx.dataDir, left), ${TEN_S}).toEqual([])`)
    // The other routes: each one still running runs under a holder of this run's store.
    const otherBranch = unix.slice(other, unix.indexOf('\n        }\n', other))
    expect(otherBranch).toContain('expect.soft(shownProcesses(ctx.dataDir, heldBy.filter((h) => h.holder === null).map((h) => h.p)),')
    expect(otherBranch).toContain("runs under a holder of this run\\'s store').toEqual([])")
    // Each one's holder is read from the same look as the leftovers, and recorded.
    expect(unix).toContain('all = liveProcesses()\n          const live = new Set(all.map((p) => p.pid))\n          left = listed.filter((p) => live.has(p.pid))')
    expect(unix).toContain('const heldBy = left.map((p) => ({ p, ...holderAbove(ctx.dataDir, p.pid, all) }))')
    expect(unix.indexOf('const heldBy = ')).toBeLessThan(unix.indexOf("if (route === 'off') {"))
    expect(unix).toMatch(/record\(`resume-lists-\$\{tag\}`, \{\n\s+listed: [^\n]+\n\s+leftAfterKill: [^\n]+\n\s+holderOfEachLeft: heldBy\.map\(\(h\) => \(\{\n\s+pid: h\.p\.pid,\n\s+holder: h\.holder,/)
    // The holder: up the parent chain, to `aicc-helper hold --store <this run's store>`.
    const above = spec.slice(spec.indexOf('function holderAbove('), spec.indexOf('\n}\n', spec.indexOf('function holderAbove(')))
    expect(above).toContain('if (holdsThisStore(dataDir, p.args)) return { holder: p.pid, chain }')
    expect(above).toContain('up = p.ppid')
    expect(spec).toContain("const storeOf = (dataDir: string) => path.join(dataDir, 'helper', 'store')")
    expect(spec).toContain('new RegExp(`(?:^|/)aicc-helper hold --store ${escapeRe(storeOf(dataDir))}(?: |$)`).test(args)')
    // ... which is where the app keeps its store and how it starts a holder.
    expect(read('src/main/session-helper/install.ts')).toContain("if (root) return join(root, 'helper')")
    const manager = read('src/main/session-helper/manager.ts')
    expect(manager).toContain("const STORE = 'store'")
    expect(manager).toContain("this.deps.exec(exe, ['hold', '--store', this.store, '--session', sid,")
    expect(read('helper/src/main.rs')).toMatch(/let mut again: Vec<String> = vec!\[\n\s+"hold"\.to_string\(\),\n\s+"--store"\.to_string\(\),\n\s+store_dir\.to_string_lossy\(\)\.into_owned\(\),/)
    // The premise: off Windows a tab's holder keeps the helper's own clock.
    expect(manager).toContain("const away = ctx.run !== true && this.os === 'windows' ? AGENT_AWAY_SECS : undefined")
    expect(read('helper/src/store.rs')).toContain('pub const DEFAULT_AWAY_SECS: u64 = 120;')
    // The sweep's check, in the finally block, for every route.
    const fin = unix.slice(unix.lastIndexOf('} finally {'))
    expect(fin).toContain("if (dataDir) expect.soft(shownProcesses(dataDir, swept.filter((p) => p.args.includes(resumePicker(dataDir)))), 'the sweep found no resume list left running').toEqual([])")
    expect(fin).not.toContain('route ===')
    // And the header says so.
    const header = spec.slice(0, spec.indexOf('*/')).replace(/\n \* ?/g, ' ')
    expect(header).toContain('with the route off, is gone within 10 s of the kill')
    expect(header).toContain('store::DEFAULT_AWAY_SECS, 120 s')
    expect(header).toContain("runs under a holder of this run's store")
  })

  // 2.1.3-beta.38 (RECP3 PR 3): agent sessions go through the session helper
  // by default, so the check's route-on and nothing-saved tests need the
  // helper the job builds, where the unpackaged app reads it. From SMF38 the
  // held paste runs need it too, so it is built before the first paste run.
  it('builds the session helper after the app and before the first paste run, and puts it beside out/main', () => {
    const toolchain = step('Install the pinned Rust toolchain')
    const build = step('Build the session helper (release)')
    const put = step('Put the session helper beside the built app')
    // Each names the job's two runners: check-pe-imports.test.ts reads a
    // cargo build limited to them as one that makes no Windows program.
    for (const s of [toolchain, build, put]) {
      expect(String(s.if), String(s.name)).toBe("${{ !cancelled() && (runner.os == 'macOS' || runner.os == 'Linux') }}")
      for (const os of ['macOS', 'Linux'] as const) for (const part of ['probe', 'readings']) expect(on(s, os, part), `${s.name} ${os} ${part}`).toBe(true)
    }
    expect(String(toolchain.run)).toContain('rustup show active-toolchain || rustup toolchain install')
    expect((toolchain as { 'working-directory'?: string })['working-directory']).toBe('helper')
    expect((build as { 'working-directory'?: string })['working-directory']).toBe('helper')
    expect(String(build.run).trim()).toBe('cargo build --locked --release --bin aicc-helper')
    expect(String(put.run).trim().split('\n').map((l) => l.trim())).toEqual([
      'mkdir -p out/main/helper/target/release',
      'cp helper/target/release/aicc-helper out/main/helper/target/release/aicc-helper',
    ])
    expect(job.env).toMatchObject({ CARGO_TERM_COLOR: 'never', CARGO_INCREMENTAL: '0' })
    const at = [toolchain, build, put].map((s) => job.steps.indexOf(s))
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(names().indexOf('Build the app')).toBeLessThan(at[0])
    const firstPaste = names().findIndex((n) => n.startsWith('Run the paste end-to-end check'))
    expect(at[2]).toBeLessThan(firstPaste)
    expect(at[2]).toBeLessThan(names().indexOf(RUN))
    expect(names(), 'one build, one put').toEqual([...new Set(names())])
    // Where the app reads it: install.ts bundledHelperPath, unpackaged.
    expect(read('src/main/session-helper/install.ts')).toContain(": path.join(opts.appPath, 'helper', 'target', 'release', exe)")
  })

  it('fails the job when its report shows a retried, flaky or failed test, and uploads it with the readings', () => {
    const run = step(RUN)
    const check = step(CHECK)
    expect(names().indexOf(CHECK)).toBe(names().indexOf(RUN) + 1)
    expect(String(check.run).trim()).toBe('node scripts/ci/playwright-no-retry.mjs "$REPORT"')
    expect(String(check.if)).toContain('!cancelled()')
    expect(check.env?.REPORT).toBe(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    const pasteReports = job.steps.filter((s) => String(s.name ?? '').startsWith('Run the paste end-to-end check')).map((s) => s.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    expect(pasteReports).not.toContain(run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME)
    const out = String(step('Run the paste end-to-end check (macOS)').env?.PASTE_E2E_OUT)
    for (const v of [run.env?.PLAYWRIGHT_JSON_OUTPUT_NAME, run.env?.CRASH_E2E_OUT]) expect(String(v).startsWith(`${out}/`), String(v)).toBe(true)
    expect(names().indexOf(CHECK)).toBeLessThan(names().indexOf('Upload the readings and the reports'))
  })

  it('is named in the text of the dispatch input that starts it', () => {
    expect(String(ci.on.workflow_dispatch.inputs.paste_e2e.description)).toContain('crash resume check')
  })
})

// 2.1.3-beta.38 (SMF38, part A): the image paste known issue says a pasted
// picture can fail to show as [Image #1] in a Claude Code tab the session
// helper holds, and no job pasted into such a tab with the real Claude Code
// (the root-cause read: every e2e seed saves the route off). The readings run
// once more on each system with the route on, Claude Code's rows only: on
// macOS after its own run, on Linux in the xclip state (with neither program,
// or wl-paste alone, Claude Code gets no key in either route). The spec
// checks the tab is in a holder of this run's store before its rows.
describe('ci.yml: the Paste e2e job reads Claude Code\'s paste in a tab the session helper holds', () => {
  const HELD_MAC = 'Run the paste end-to-end check, held (macOS)'
  const HELD_LINUX = 'Run the paste end-to-end check, held, xclip (Linux)'

  it('runs the readings once more on each system with PASTE_E2E_HELD, for readings only, whatever the run before it answered', () => {
    const mac = step(HELD_MAC)
    const linux = step(HELD_LINUX)
    for (const s of [mac, linux]) {
      expect(s.env?.PASTE_E2E_HELD, String(s.name)).toBe('1')
      for (const part of ['probe', 'readings']) for (const os of ['macOS', 'Linux'] as const) expect(on(s, os, part), `${s.name} ${os} ${part}`).toBe(part === 'readings' && (s === mac ? os === 'macOS' : os === 'Linux'))
      expect(String(s.if), String(s.name)).toContain('!cancelled()')
      const check = job.steps[job.steps.indexOf(s) + 1]
      for (const part of ['probe', 'readings']) for (const os of ['macOS', 'Linux'] as const) expect(on(check, os, part), `${check.name} ${os} ${part}`).toBe(on(s, os, part))
    }
    expect(String(mac.run).trim()).toBe(String(step('Run the paste end-to-end check (macOS)').run).trim())
    expect(linux.env?.PASTE_E2E_LINUX_TOOLS).toBe('xclip')
    expect(String(linux.run).trim()).toBe(String(step('Run the paste end-to-end check, xclip (Linux)').run).trim())
    // No other run is held.
    const others = job.steps.filter((s) => String(s.name ?? '').startsWith('Run the paste end-to-end check') && s !== mac && s !== linux)
    for (const s of others) expect(s.env?.PASTE_E2E_HELD, String(s.name)).toBeUndefined()
  })

  it('macOS: after its own run and that run\'s report check; Linux: after the xclip run and its report check, before xclip is swapped out', () => {
    expect(names().indexOf(HELD_MAC)).toBe(names().indexOf('Fail a macOS run Playwright retried or reported flaky') + 1)
    expect(names().indexOf(HELD_LINUX)).toBe(names().indexOf('Fail a Linux run Playwright retried or reported flaky, xclip') + 1)
    expect(names().indexOf(HELD_LINUX) + 2).toBe(names().indexOf('Swap xclip for wl-clipboard (Linux)'))
    for (const n of [HELD_MAC, HELD_LINUX]) expect(names().indexOf('Put the session helper beside the built app'), n).toBeLessThan(names().indexOf(n))
  })

  it('the spec seeds the route on past its one-time move, checks the tab is in a holder of this run\'s store, and reads Claude Code alone', () => {
    const spec = read(SPEC)
    expect(spec).toContain("const HELD = process.env.PASTE_E2E_HELD === '1'")
    // As crash-keepers.spec.ts seeds it (its route 'on' with the guard), over the shared seed's route off.
    expect(spec).toContain('agentSessionsThroughHelper: true, agentHelperDefaultOnMigrated: true')
    expect(read('tests/e2e/helpers/electron-app.ts')).toContain('agentSessionsThroughHelper: false, agentHelperDefaultOnMigrated: true')
    // The holder: a record of this run's store whose label is the tab's id (manager.ts starts `hold --label <the tab's id>`).
    expect(spec).toContain("path.join(dataDir, 'helper', 'store')")
    expect(spec).toContain('r.label === sid')
    expect(read('src/main/session-helper/manager.ts')).toContain("'hold', '--store', this.store, '--session', sid, '--label', label,")
    const readings = spec.slice(spec.indexOf("test.describe('paste readings:"))
    const before = readings.slice(readings.indexOf('test.beforeAll('), readings.indexOf('test.afterAll('))
    expect(before.indexOf('await openClaudeTab(')).toBeLessThan(before.indexOf('await holderOf('))
    // A record alone is no held tab (a holder that refused the launch keeps
    // one, its child "waiting", while the tab starts the usual way): the app
    // attached to it, its Claude Code running there, and the holder running.
    expect(spec).toContain("if (seen?.attached && seen.child === 'running') return seen")
    expect(before).toContain(".toEqual({ attached: true, child: 'running' })")
    expect(before).toContain('expect(running(held!.holderPid)')
    expect(before).toContain('if (!HELD) await openCodexTab(codexProject)')
    expect(readings).toContain("test.skip(HELD && cli === 'codex',")
    // The rows are the same: one loop for both CLIs, each row asserted as before.
    expect(readings).toContain(`expect(r.placeholderMs, \`\${cli} \${r.how}: "[Image #N]" within the app's wait\`).not.toBeNull()`)
    // And the helper is where the unpackaged app reads it, a SETUP failure if not.
    expect(spec).toContain("path.join(appDir, 'helper', 'target', 'release', 'aicc-helper')")
  })
})
