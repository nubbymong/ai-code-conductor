import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'

/**
 * The `quit-exit-real-cli` job of ci.yml (issue 803; inverted by QWARN40: the quit no longer
 * answers Claude Code's question about background work, and the job proves it types no key for
 * it). It installs the real Claude Code and runs it, so it must start ONLY on a dispatch that names it
 * (`quit_exit_real_cli`), never on a pull request or a push, and must not be one
 * of the checks a PR waits for. Its condition is EVALUATED here for each event,
 * the way probe-p19-job.test.ts evaluates the Probe P19 job's.
 *
 * Also pinned: the Claude Code version the job installs, the two variables the
 * integration test needs to leave its skip (without them every case is skipped,
 * and a job that ran the file without them would be green having tested
 * nothing), and that the test file itself skips without them.
 *
 * 2.2.0-rc.1: the job runs a second file, claude-quit-held.test.ts, the same quit
 * for tabs the session helper holds (every local tab of the app is one), with the
 * helper built in the job. Pinned the same way: the build, the variables that
 * take the file out of its skip, and that the file holds its tabs through the
 * app's own helper manager and quits them with the app's own functions.
 *
 * Not checked here: what the cases assert beyond the lines below (the job's own
 * run does), or that the CLI's package runs no install script (the job passes
 * --ignore-scripts; read in review).
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; id?: string; uses?: string; run?: string; env?: Record<string, string>; if?: string; 'working-directory'?: string }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; permissions?: Record<string, string>; steps: Step[] }
type Input = { type?: string; default?: unknown }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['quit-exit-real-cli']
const TEST_FILE = 'tests/integration/claude-quit-exit-question.test.ts'
const HELD_FILE = 'tests/integration/claude-quit-held.test.ts'
const HELD_STEP = 'Quit with background work in tabs the session helper holds'
/** The marker is assembled here, as host-quarantine-headers.test.ts does, so that this file stays runnable on the host. */
const MARKER = ['HOST', 'QUARANTINE'].join(' ')

const pr = (action: string, label?: string): GhaContext => ({
  github: { event_name: 'pull_request', event: { action, ...(label ? { label: { name: label } } : {}), pull_request: { number: 12, labels: [{ name: 'ci-run' }] } } },
  inputs: {},
})
const push = (): GhaContext => ({ github: { event_name: 'push', event: {} }, inputs: {} })
const dispatch = (inputs: Record<string, unknown>): GhaContext => ({
  github: { event_name: 'workflow_dispatch', event: { inputs: Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)])) } },
  inputs,
})
const runs = (ctx: GhaContext) => evalIf(job.if, ctx)
const step = (name: string): Step => {
  const s = job.steps.find((x) => x.name === name)
  if (!s) throw new Error(`the job has no step named "${name}"`)
  return s
}

describe('ci.yml: the quit-exit-real-cli job runs only on a dispatch that names it', () => {
  it('exists, on windows-2025, with read-only contents and no secret', () => {
    expect(job, 'ci.yml has no `quit-exit-real-cli` job').toBeDefined()
    expect(job['runs-on']).toBe('windows-2025')
    expect(job.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(job)).not.toMatch(/secrets\./)
  })

  it('the input is a boolean that is off unless a dispatch sets it', () => {
    expect(ci.on.workflow_dispatch.inputs.quit_exit_real_cli).toMatchObject({ type: 'boolean', default: false })
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push())).toBe(false)
  })

  it('starts on a dispatch that sets it, and on no other dispatch', () => {
    expect(runs(dispatch({ quit_exit_real_cli: true }))).toBe(true)
    expect(runs(dispatch({ quit_exit_real_cli: false }))).toBe(false)
    expect(runs(dispatch({ windows_tests: true, snap_e2e: true }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
  })

  it('is not one of the required checks, and nothing waits for it', () => {
    expect(TEST_JOB_RE.test(String(job.name))).toBe(false)
    for (const required of ['Test (windows-2025)', 'Test (macos-latest)']) expect(job.name).not.toBe(required)
    for (const [id, other] of Object.entries(ci.jobs)) {
      const needs = other.needs === undefined ? [] : ([] as string[]).concat(other.needs as string | string[])
      expect(needs, `${id} waits for quit-exit-real-cli`).not.toContain('quit-exit-real-cli')
    }
  })
})

describe('ci.yml: what the quit-exit-real-cli job claims (QWARN40)', () => {
  it('its input and its job say the new claim: three keys, no Enter, no screen read, the question still up, ended by the cap', () => {
    const said = String(ci.on.workflow_dispatch.inputs.quit_exit_real_cli.description ?? '')
    expect(said).toContain('three keys')
    expect(said).toContain('no Enter')
    expect(said).toContain('no screen read')
    expect(said).toContain('cap')
    expect(said).toContain('session helper')
    expect(said).toContain('nothing of a tab left running')
    expect(said).not.toMatch(/inside 2 s|SessionEnd hook|control with today/)
    expect(String(job.name)).toMatch(/^Quit with background work, real Claude Code \(windows-2025\)$/)
  })
})

describe('ci.yml: what the quit-exit-real-cli job runs', () => {
  it('installs Claude Code 2.1.351, the version the finding was made on, from its platform package with no install script', () => {
    const install = step('Install Claude Code 2.1.351 into its own prefix')
    expect(install.env?.CLAUDE_VERSION).toBe('2.1.351')
    expect(install.run).toContain('--ignore-scripts')
    expect(step('Resolve this runner\'s Claude Code package').run).toBe('node tests/integration/claude-conformance-ci.mjs package')
    expect(String(step('Locate the installed CLI').run).trim()).toBe('node tests/integration/claude-conformance-ci.mjs bin "$PREFIX" "$CLAUDE_PACKAGE"')
  })

  it('runs the integration test file with the variables that take it out of its skip', () => {
    const run = step('Quit a real Claude Code with a background shell running')
    expect(run.run).toBe(`npx vitest run ${TEST_FILE}`)
    expect(run.env?.CCC_QUIT_EXIT_CLAUDE_BIN).toBe('${{ steps.bin.outputs.bin }}')
    expect(String(run.env?.CCC_QUIT_EXIT_OUT)).toMatch(/^\$\{\{ runner\.temp \}\}\/.+\.json$/)
  })

  it('builds the session helper of this commit, then runs the held tabs file with the variables that take it out of its skip', () => {
    const build = step('Build the session helper')
    expect(build.id).toBe('helper')
    expect(build['working-directory']).toBe('helper')
    expect(build.run).toContain('cargo build --locked --bin aicc-helper')
    // Also after a red case in the step before: each file's result is its own.
    expect(build.if).toContain('!cancelled()')
    const held = step(HELD_STEP)
    expect(held.run).toBe(`npx vitest run ${HELD_FILE}`)
    expect(held.if).toContain('!cancelled()')
    expect(held.if).toContain("steps.helper.outcome == 'success'")
    expect(held.env?.CCC_QUIT_EXIT_CLAUDE_BIN).toBe('${{ steps.bin.outputs.bin }}')
    expect(held.env?.CCC_QUIT_HELD_HELPER).toBe('helper/target/debug/aicc-helper.exe')
    expect(String(held.env?.CCC_QUIT_HELD_OUT)).toMatch(/^\$\{\{ runner\.temp \}\}\/.+\.json$/)
    const names = job.steps.map((s) => s.name)
    expect(names.indexOf('Build the session helper')).toBeLessThan(names.indexOf(HELD_STEP))
    expect(names.indexOf(HELD_STEP)).toBeLessThan(names.indexOf('Upload the readings'))
  })

  it('uploads the readings each run wrote, also when a case failed', () => {
    const up = step('Upload the readings')
    expect(up.uses).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(String(up.if)).toContain('!cancelled()')
    expect(String((up as { with?: { path?: string } }).with?.path).trim().split('\n')).toEqual([
      String(step('Quit a real Claude Code with a background shell running').env?.CCC_QUIT_EXIT_OUT),
      String(step(HELD_STEP).env?.CCC_QUIT_HELD_OUT),
    ])
  })
})

describe(`${HELD_FILE}: it starts a real CLI and the real helper, so it is marked and skipped by default`, () => {
  const src = read(HELD_FILE)
  it('carries the quarantine header in its first 4,000 characters', () => {
    expect(src.slice(0, 4000)).toMatch(new RegExp(`^// ${MARKER}: \\S`, 'm'))
  })
  it('runs its case only when the job names the CLI and the helper, on Windows', () => {
    expect(src).toMatch(/const BIN = process\.env\.CCC_QUIT_EXIT_CLAUDE_BIN \?\? ''/)
    expect(src).toMatch(/const HELPER = process\.env\.CCC_QUIT_HELD_HELPER \?\? ''/)
    expect(src).toMatch(/const LIVE = BIN\.length > 0 && HELPER\.length > 0 && process\.platform === 'win32'/)
    expect(src).toMatch(/describe\.skipIf\(!LIVE\)\(/)
  })
  // Mutations to prove these can fail: drop the check of a held tab, call the terminals' end directly in place of the
  // app's close, or drop one of the quit's assertions.
  it('holds its tabs through the app\'s own helper manager and launch, and quits them with the app\'s own functions', () => {
    expect(src).toMatch(/new app\.SessionHelperManager\(/)
    expect(src).toMatch(/app\.pm\.spawnPty\(win, id, /)
    expect(src).toMatch(/\)\.throughHelper, [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/await app\.endSessionsForClose\(\{\n[^\n]*\n\s*gracefulExitAll: \(progress\) => app\.pm\.gracefulExitAllPty\(app\.SESSION_CAP_MS, progress\),/)
    expect(src).toMatch(/app\.pm\.killAllPty\(\)\n\s*app\.shutdownSessionHelper\(\)\n[\s\S]{0,200}app\.holdQuitForSessionHelper\(/)
  })
  it('asserts the three keys, the question left up, nothing of a tab left, whole transcripts, the quit\'s time and the next start', () => {
    expect(src).toMatch(/const THREE_KEYS = \['\\x1b', '\\x03', '\/exit\\r'\]/)
    expect(src).toMatch(/expect\.soft\(t\.writes, [^\n]*\)\.toEqual\(THREE_KEYS\)/)
    expect(src).toMatch(/expect\.soft\(looked\.at700\[t\.id\], [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\.soft\(looked\.at4900\[t\.id\], [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\.soft\(named\(left\.left\), [^\n]*\)\.toEqual\(\[\]\)/)
    // The wait for the end is timed by asking for each process id, not by reading the slow process list again and again.
    expect(src).toMatch(/const held = \(\): Proc\[\] => was\.filter\(\(p\) => alive\(p\.pid\)\)/)
    expect(src).toMatch(/expect\.soft\(named\(left\.overdue\), [^\n]*\)\.toEqual\(\[\]\)/)
    expect(src).toMatch(/goneWithin\(open\.flatMap\(\(t\) => own\.get\(t\.id\)!\.own\), 10_000\)/)
    // The cap's own kill, and not killAllPty's straight after it, ended a tab whose question was up.
    expect(src).toMatch(/expect\.soft\(h\.logs\.some\([^\n]*Graceful exit timeout for [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\.soft\(transcriptWhole\(t\), [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\.soft\(quitMs, [^\n]*\)\.toBeLessThanOrEqual\(app\.SESSION_CAP_MS \+ app\.QUIT_WAIT_MS\)/)
    expect(src).toMatch(/const next = await openTab\('quit-held-next', 0\)/)
  })
})

describe(`${TEST_FILE}: it starts a real CLI, so it is marked and skipped by default`, () => {
  const src = read(TEST_FILE)
  it('carries the quarantine header in its first 4,000 characters', () => {
    expect(src.slice(0, 4000)).toMatch(new RegExp(`^// ${MARKER}: \\S`, 'm'))
  })
  it('runs its cases only when the job names the CLI, on Windows', () => {
    expect(src).toMatch(/const BIN = process\.env\.CCC_QUIT_EXIT_CLAUDE_BIN \?\? ''/)
    expect(src).toMatch(/const LIVE = BIN\.length > 0 && process\.platform === 'win32'/)
    expect(src).toMatch(/describe\.skipIf\(!LIVE\)\(/)
  })
  // Recheck of 78f5718cf: the cases ran with no statusLine and without the hooks every local app tab has, so a status row
  // under the question's hint, or a hook's output on the screen, was unproved. The background shell case (and only it) now
  // runs with the app's own status line stanza (its deployed script and buildStatuslineSetting) and the app's per-session
  // hook set (buildHooksBlock, answered by the stand-in) written into its settings, and says so in its reading.
  // Mutations to prove these can fail: drop either line from the case, or the reading's flag, or its assertion.
  it('the background shell case runs with the app\'s status line stanza and the app\'s per-session hook set, and says so', () => {
    expect(src).toMatch(/const \{ buildHooksBlock \} = await import\('\.\.\/\.\.\/src\/main\/hooks\/session-hooks-writer'\)/)
    expect(src).toMatch(/const \{ buildStatuslineSetting \} = await import\('\.\.\/\.\.\/src\/main\/providers\/claude\/statusline-command'\)/)
    expect(src).toMatch(/const \{ deployClaudeStatuslineScript \} = await import\('\.\.\/\.\.\/src\/main\/providers\/claude\/statusline'\)/)
    const block = /if \(state === 'bg'\) \{\n([\s\S]*?)\n  \}\n/.exec(src)?.[1] ?? ''
    expect(block, 'a block for the bg state alone').toMatch(/await deployClaudeStatuslineScript\(/)
    expect(block).toMatch(/settings\.statusLine = buildStatuslineSetting\(/)
    expect(block).toMatch(/settings\.hooks = buildHooksBlock\(SID, port, /)
    expect(block).toMatch(/appSettings = true/)
    // The stand-in answers the hooks the way the app's gateway does (an empty answer), so no hook reads as a failure.
    expect(src).toMatch(/route\.startsWith\('\/hook\/'\)/)
    // The case asserts it, and the idle, SessionEnd and control cases are not given them.
    const bg = /it\('a background shell running:[\s\S]*?\n  \}, CASE_MS\)/.exec(src)?.[0] ?? ''
    expect(bg).toMatch(/expect\(r\.appSettings, [^\n]*\)\.toBe\(true\)/)
    expect(src.match(/appSettings = true/g)).toHaveLength(1)
  })

  it('counts the screen reads the quit makes, so a case can say whether the screen was read', () => {
    expect(src).toMatch(/screenRead: \(\) => \{ screenReads\+\+; return heldRows\(pane\) \}/)
    expect(src).toMatch(/out\.screenReads = screenReads/)
  })

  it('holds the two cases of its header: idle, and a background shell whose question the quit leaves unanswered', () => {
    const titles = [...src.matchAll(/^ {2}it\('((?:[^'\\]|\\.)*)'/gm)].map((m) => m[1])
    expect(titles).toHaveLength(2)
    expect(titles[0]).toMatch(/^idle:/)
    expect(titles[1]).toMatch(/^a background shell running:/)
  })

  // QWARN40: the job proves the app types no key for the question. It imports no product reader of it (a reader
  // that is gone cannot be what finds the question), writes the three keys of the package and nothing else, reads no
  // screen, finds the question still up at 700 ms and at 4,900 ms, and ends the tab by the cap's kill.
  // Mutations to prove these can fail: import the reader back, drop the three-keys assertion, the 4,900 ms read or
  // the cap's wait.
  it('imports no product reader of the question, asserts the three keys and no more, the question at 700 and 4,900 ms, and the cap\'s kill', () => {
    expect(src).not.toMatch(/readClaudeExitQuestion|claudeExitQuestionTitleShown|shared\/claude-screen/)
    expect(src).toMatch(/const THREE_KEYS = \['\\x1b', '\\x03', '\/exit\\r'\]/)
    expect(src).toMatch(/expect\(r\.writes, [^\n]*\)\.toEqual\(THREE_KEYS\)/)
    expect(src).toMatch(/expect\(r\.screenReads, [^\n]*\)\.toBe\(0\)/)
    expect(src).toMatch(/expect\(r\.questionAt700, [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\(r\.questionAt4900, [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/expect\(r\.upAt4990, [^\n]*\)\.toBe\(true\)/)
    expect(src).toMatch(/const CAP_MS = 5000/)
    expect(src).toMatch(/expect\(r\.killedGoneMs, [^\n]*\)\.not\.toBeNull\(\)/)
    expect(src).toMatch(/expect\(r\.strayExit, [^\n]*\)\.toBe\(false\)/)
    expect(src).toMatch(/expect\(r\.transcriptWhole, [^\n]*\)\.toBe\(true\)/)
    // The leftovers are printed, not asserted: this job kills through node-pty, not through the helper's holder.
    expect(src).not.toMatch(/expect\(r\.leftovers/)
    expect(src).toMatch(/QUIT-EXIT leftovers/)
  })
})
