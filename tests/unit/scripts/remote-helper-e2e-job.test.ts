import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { createHash } from 'crypto'
import { createRequire } from 'module'
import { dirname, resolve } from 'path'
// js-yaml comes in with electron-builder and is pinned in package.json's
// overrides; nothing is installed for this test.
import yaml from 'js-yaml'
import { evalIf, evalValue, type GhaContext } from '../../helpers/gha-expr'
import { TEST_JOB_RE } from '../../../scripts/release-gate.mjs'
import { judge } from '../../../scripts/ci/vitest-ran.mjs'
import { LINUX_HELPER_SOURCE, MANIFEST_SOURCE } from '../../../scripts/verify-bundled-helper.mjs'
import { isAllowedCredentialKey } from '../../../src/main/credential-key'
import { sshUserProblem, userNameFits } from '../../../src/main/remote-helper/ssh-exec'
import { userNeedsFile } from '../../../src/main/remote-helper/ssh-user-file'
import { spawnOptionsSchema } from '../../../src/main/ipc/pty-handlers'
import { remoteFolderRefusal } from '../../../src/shared/remote-names'
import { DEV_MANIFEST, HOST_HELPER_ROWS, hostHelperRowById, type HostHelperRow, type HostRowId } from '../../../src/main/remote-helper/manifest'
import { hostTools, legOf } from '../../live/host-tools'
import { createHomeChecker } from '../../helpers/home-guard-core.mjs'

/**
 * The Remote helper e2e job of ci.yml (plan 2.1.3-beta.17, section A2, rule
 * 35). It drives the app's remote-helper code against a
 * localhost sshd on the Linux runner, so it must start ONLY on a dispatch
 * that names it, never on a pull request or a push, and must not be one of
 * the checks a PR or the release gate waits for: it is section evidence, like
 * a test-machine line. vitest must run its one file with retries off, under
 * the live config (the default one does not include tests/live), and a run in
 * which no test ran, or one did not pass, must fail the job (rule 27). Its
 * condition is EVALUATED here for each event, as snap-e2e-job.test.ts does.
 *
 * Not checked here: what the live file asserts (the dispatch shows it), and
 * the steps' bash beyond the flags and files they name.
 */

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf-8').replace(/\r\n/g, '\n')
type Step = { name?: string; if?: unknown; uses?: string; run?: string; shell?: string; env?: Record<string, unknown>; with?: Record<string, unknown>; 'working-directory'?: string }
type Job = { name?: string; if?: unknown; needs?: unknown; 'runs-on'?: string; env?: Record<string, unknown>; steps: Step[]; strategy?: { 'fail-fast'?: unknown; matrix?: { include?: Entry[] } & Record<string, unknown> }; permissions?: Record<string, string>; 'continue-on-error'?: unknown; 'timeout-minutes'?: number }
/** One leg of the matrix (2.1.3-beta.29, plan section 5.7). */
type Entry = Record<string, string>
type Input = { type?: string; default?: unknown; required?: boolean }
const ci = yaml.load(read('.github/workflows/ci.yml')) as { on: { pull_request: { types: string[] }; workflow_dispatch: { inputs: Record<string, Input> } }; jobs: Record<string, Job> }
const job = ci.jobs['remote-helper-e2e']
const LIVE = 'tests/live/remote-helper-device.live.ts'
/** The live files the Linux legs run, each on its leg's row (plan section 5.8): the seven checks and, from step L5.5, the no-CLI check. */
const LIVE_FILES = ['remote-helper-device', 'remote-review', 'remote-paste', 'remote-restart', 'remote-password', 'remote-sudo', 'remote-container', 'remote-logind', 'remote-no-cli'].map((n) => `tests/live/${n}.live.ts`)

// The helper's `run` request refuses an environment that names one variable
// twice with the case ignored (helper/src/run.rs parse_request: "an environment
// name is given twice (case ignored)", exit EXIT_NOT_RUN), and the review
// check's run environment reaches the host only in that request. So the names
// a real-ci run sends must stay distinct once upper-cased. They are read from
// the sources, so no name is repeated here.
/** The names written as `NAME:` in `text`. */
const keysOf = (text: string): string[] => [...text.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((m) => m[1])
/** The names of the review check's dead-port guard (FAIL_CLOSED_ENV), in the live file's order. */
const guardNames = (live: string): string[] => keysOf(/const FAIL_CLOSED_ENV[^=]*=\s*\{([^}]*)\}/.exec(live)?.[1] ?? '')
/** Every name a real-ci run of the review check sends: the host account's and LANG (session.ts), the guard's, and the entry's own after it. */
function realCiEnvNames(live: string, session: string): string[] {
  const account = keysOf(/const hostAccountEnv = [^{]*\(\{([^}]*)\}\)/.exec(session)?.[1] ?? '')
  const lang = keysOf(/export function hostRunEnv[\s\S]*?\{ \.\.\.hostAccountEnv\(m\), ([^}]*)\}/.exec(session)?.[1] ?? '')
  const own = keysOf(/return \{ \.\.\.hostRunEnv\(m\), \.\.\.FAIL_CLOSED_ENV, ([^}]*)\}/.exec(live)?.[1] ?? '')
  return [...account, ...lang, ...guardNames(live), ...own]
}
/** The names among `names` that another one repeats once the case is ignored. */
const foldedRepeats = (names: string[]): string[] => {
  const up = names.map((n) => n.toUpperCase())
  return [...new Set(up.filter((n, i) => up.indexOf(n) !== i))]
}
/** The no-CLI check (plan decision D7, section 5.7, step L5.5). */
const NO_CLI = 'tests/live/remote-no-cli.live.ts'
/** How every live file reads its helper (plan section 5.8, step L5.7): the host helper reader, given the leg's row. */
const HOST_READ = "readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)"
/** An architecture as a computed key or an index (`{ [machine.arch]: x }`, `proof[arch]`), or as the key an own-property read asks for. */
const ARCH_KEY = /\[\s*(?:[\w$]+[!?]?\.)*arch\s*\]|hasOwnProperty\.call\([^,()]+,\s*(?:[\w$]+[!?]?\.)*arch\s*\)/
/** The Linux-only names of manifest.ts and the packaging scripts, which plan step L7.2 deleted: no live file names one again. */
const OLD_NAMES = /\b(readBundledLinuxHelpers?|BundledLinuxHelper|legLinuxRow|linuxHelperRow|LinuxHelperRow|LINUX_HELPER_ROWS|LINUX_HELPERS|helperManifest)\b/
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
  expect(job, 'ci.yml has no `remote-helper-e2e` job').toBeDefined()
  return evalIf(job.if, ctx)
}
const step = (start: string): Step => {
  const s = job.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const names = () => job.steps.map((s) => String(s.name ?? s.uses))
/** The matrix's legs, each a runner, a Rust target, a dev folder and a row of the helper table (plan section 5.7). */
const legs = (): Entry[] => job.strategy?.matrix?.include ?? []
/** Where each check step is told the helper is: the leg's own dev folder. */
const BIN = 'helper/target/${{ matrix.helper_dir }}/aicc-helper'
/** A step's `run` with the leg's values put in for its TARGET and HELPER_DIR and the quotes taken out, as the runner's shell reads it. */
const forLeg = (run: string, e: Entry) => run.replace(/"/g, '').replace(/\$TARGET\b/g, e.target).replace(/\$HELPER_DIR\b/g, e.helper_dir)

describe('ci.yml: the Remote helper e2e job runs only on a dispatch that names it', () => {
  // 2.1.3-beta.29 (plan section 5.7): one leg per Linux host system, side by side.
  it('exists once, as a matrix of Linux legs that run side by side, each named by its leg and on its own runner', () => {
    expect(job).toBeDefined()
    expect(String(job.name)).toBe('Remote helper e2e (${{ matrix.leg }})')
    expect(job['runs-on']).toBe('${{ matrix.runner }}')
    expect(job.strategy?.['fail-fast']).toBe(false)
    expect(Object.keys(job.strategy?.matrix ?? {})).toEqual(['include'])
    expect(legs().map((e) => e.leg)).toEqual(['linux-x64', 'linux-arm64'])
    // Step L5.10: the 32-bit ARM row is on HOLD (fact F2 false, and fact F14 false on this job, run 47358355166), so no entry is its, and nothing of the emulated entry is left.
    expect(legs().map((e) => e.row)).not.toContain('linux-armv7')
    expect(JSON.stringify(job)).not.toMatch(/qemu|binfmt|setarch|armv7/)
    // 2.1.3-beta.29 (plan section 5.7, step L5.4): arm64 Linux on GitHub's own arm64 runner, built natively.
    expect(legs().find((e) => e.leg === 'linux-arm64')).toMatchObject({ runner: 'ubuntu-24.04-arm', target: 'aarch64-unknown-linux-musl', arch: 'aarch64' })
    // From step L5.6 the Mac host legs are a job of their own beside it (its own pins below).
    expect(Object.entries(ci.jobs).filter(([, j]) => String(j.name ?? '').startsWith('Remote helper e2e')).map(([id]) => id)).toEqual(['remote-helper-e2e', 'remote-helper-e2e-macos', 'remote-helper-e2e-windows'])
  })

  it('names, in each leg, a runner, a Rust target, the dev folder of its row of the helper table, and that row', () => {
    expect(legs().length).toBeGreaterThan(0)
    for (const e of legs()) {
      expect(Object.keys(e).sort(), JSON.stringify(e)).toEqual(['arch', 'helper_dir', 'leg', 'no_cli', 'review_codex', 'row', 'runner', 'sshd_prefix', 'target'])
      // How its review check runs (plan section 5.7): the stand-in, or real-ci.
      expect(['stand-in', 'real-ci'], e.leg).toContain(e.review_codex)
      // What its row gives a machine with no CLI (plan decision D7): not checked, or checked.
      expect(['not-checked', 'checked'], e.leg).toContain(e.no_cli)
      // What goes in front of the sshd a step starts: empty on both Linux legs, and no step reads it (the linux-armv7 entry, which would have been emulated, is on HOLD: step L5.10).
      expect(e.sshd_prefix, e.leg).toBe('')
      expect(JSON.stringify(job.steps), e.leg).not.toContain('matrix.sshd_prefix')
      const row = hostHelperRowById(e.row)
      expect(row, `${e.leg}: ${e.row} is not a row of the helper table`).not.toBeNull()
      // The host's own `uname -m` answer the leg expects is one its row takes.
      expect(row?.arches, e.leg).toContain(e.arch)
      // A Linux leg is named by its row, runs on a Linux runner and builds a musl target.
      expect(row?.os, e.leg).toBe('Linux')
      expect(e.leg).toBe(e.row)
      expect(e.runner, e.leg).toMatch(/^ubuntu-/)
      expect(e.target, e.leg).toMatch(/^[a-z0-9_]+-unknown-linux-musl[a-z]*$/)
      expect(BIN.replace('${{ matrix.helper_dir }}', e.helper_dir), e.leg).toBe(row?.dev)
    }
    expect(new Set(legs().map((e) => e.leg)).size).toBe(legs().length)
  })

  it('never starts on a pull request, whatever the action or the labels, nor on a push', () => {
    for (const action of ci.on.pull_request.types) expect(runs(pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(runs(push()), 'push').toBe(false)
  })

  it('starts on a dispatch with remote_helper_e2e set, and on no other dispatch', () => {
    expect(runs(dispatch({ remote_helper_e2e: true }))).toBe(true)
    expect(runs(dispatch({ remote_helper_e2e: false }))).toBe(false)
    expect(runs(dispatch({}))).toBe(false)
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'remote_helper_e2e')
    expect(others.length, 'the other inputs are read from the workflow').toBeGreaterThan(2)
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    expect(runs(dispatch(all))).toBe(false)
    expect(runs(dispatch({ ...all, remote_helper_e2e: true }))).toBe(true)
  })

  it('starts neither the Snap e2e nor the Helper job, and their dispatches do not start it', () => {
    expect(evalIf(ci.jobs['snap-e2e'].if, dispatch({ remote_helper_e2e: true }))).toBe(false)
    expect(evalIf(ci.jobs['helper'].if, dispatch({ remote_helper_e2e: true }))).toBe(false)
    expect(runs(dispatch({ snap_e2e: true }))).toBe(false)
    expect(runs(dispatch({ helper: true }))).toBe(false)
  })

  it('is named by one boolean dispatch input that is off unless set', () => {
    const input = ci.on.workflow_dispatch.inputs.remote_helper_e2e
    expect(input).toBeDefined()
    expect(input.type).toBe('boolean')
    expect(input.default).toBe(false)
    expect(input.required).toBe(false)
  })

  it('is none of the required checks, not a Test job, not needed by any job, and not in release.yml or the release gate', () => {
    const name = String(job.name)
    expect(REQUIRED_CHECKS).not.toContain(name)
    expect(name.startsWith('Test (')).toBe(false)
    expect(TEST_JOB_RE.test(name)).toBe(false)
    // Nor is any leg's own name, as GitHub shows it.
    for (const e of legs()) {
      const leg = name.replace('${{ matrix.leg }}', e.leg)
      expect(leg).toBe(`Remote helper e2e (${e.leg})`)
      expect(REQUIRED_CHECKS).not.toContain(leg)
      expect(TEST_JOB_RE.test(leg)).toBe(false)
    }
    expect(job.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('remote-helper-e2e'))).toBe(false)
    expect(job['continue-on-error']).toBeUndefined()
    expect(read('.github/workflows/release.yml')).not.toMatch(/remote[-_]helper[-_]e2e|remote-helper-device/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/remote[-_ ]helper[-_ ]e2e|remote-helper-device/i)
  })
})

describe('ci.yml: the Remote helper e2e job only reads, runs its file once, and keeps its readings', () => {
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

  it('builds the static helper and the fake CLI with the lock file, as the Helper jobs build each leg\'s static helper, before the check runs', () => {
    const build = step('Build the static helper and the fake CLI')
    expect(String(build.run)).toContain('cargo build --locked --release --target "$TARGET" --bin aicc-helper --bin aicc-fake-cli')
    expect(build['working-directory']).toBe('helper')
    expect(build.env).toEqual({ TARGET: '${{ matrix.target }}', HELPER_DIR: '${{ matrix.helper_dir }}' })
    // A Linux build on every leg (each runner is ubuntu-*), which the Windows import check's scan reads from this condition.
    expect(build.if).toBe("runner.os == 'Linux'")
    const toolchain = step('Install the pinned Rust toolchain and the musl target')
    expect(String(toolchain.run)).toContain('rustup target add "$TARGET"')
    expect(toolchain.env).toEqual({ TARGET: '${{ matrix.target }}' })
    // The helper goes where release.yml hands it to the Windows package, and where a dev run reads it.
    expect(String(build.run)).toContain('cp "target/$TARGET/release/aicc-helper" "target/$HELPER_DIR/"')
    expect(LINUX_HELPER_SOURCE).toBe(`helper/target/helper-linux-musl/aicc-helper`)
    expect(hostHelperRowById('linux-x64')!.dev).toBe(LINUX_HELPER_SOURCE)
    // For each leg, the build is the one a Helper job runs for that target, into the same dev folder.
    const helperSteps = Object.entries(ci.jobs).filter(([id]) => /^helper(-|$)/.test(id)).flatMap(([, j]) => j.steps).map((s) => String(s.run ?? ''))
    for (const e of legs()) {
      const own = [`cargo build --locked --release --target ${e.target} --bin aicc-helper`, `cp target/${e.target}/release/aicc-helper target/${e.helper_dir}/`]
      expect(forLeg(String(build.run), e), e.leg).toContain(`${own[0]} --bin aicc-fake-cli`)
      expect(forLeg(String(build.run), e), e.leg).toContain(own[1])
      expect(forLeg(String(toolchain.run), e), e.leg).toContain(`rustup target add ${e.target}`)
      expect(helperSteps.some((r) => own.every((l) => r.includes(l))), `no Helper job builds ${e.target} into target/${e.helper_dir}`).toBe(true)
    }
    // 2.1.3-beta.29 (plan section 5.7, step L5.5): the hosts file right after the sshd, so the no-CLI check can run before the rc step.
    const order = ['Install the pinned Rust toolchain and the musl target', 'Build the static helper and the fake CLI', 'Install dependencies', 'Write the helper\'s manifest as for the installer', 'Provision an ephemeral key-auth sshd', 'Write the hosts file (no secret)', 'Run the no-CLI check on the machine', 'Fail the no-CLI check when no test ran, or one did not pass', 'Give the account rc files as a real one has', 'Run the remote helper device check', 'Fail a run in which no test ran, or one did not pass', 'Upload the two programs, the manifest and the readings']
    const at = order.map((n) => names().findIndex((x) => x.startsWith(n)))
    expect(at.every((i) => i >= 0), JSON.stringify(names())).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(names()[names().indexOf('Provision an ephemeral key-auth sshd') + 1]).toBe('Write the hosts file (no secret)')
  })

  it('writes the manifest with the installer\'s own script (A1\'s), which refuses a helper that is not static, and keeps a copy beside the programs', () => {
    const write = step('Write the helper\'s manifest as for the installer')
    const lines = String(write.run).trim().split('\n').map((l) => l.trim())
    expect(lines).toContain('set -euo pipefail')
    // It builds the x86-64 helper only, so the manifest lists what it has (2.1.3-beta.19: a package lists both).
    expect(lines).toContain('node scripts/write-helper-manifest.mjs --only-present')
    expect(lines.filter((l) => l.includes('write-helper-manifest'))).toHaveLength(1)
    expect(lines).toContain('cp helper/target/helper-manifest/manifest.json helper/target/remote-helper-e2e/manifest.json')
    expect(String(write.run)).not.toMatch(/\|\||continue-on-error|true\b/)
    expect(MANIFEST_SOURCE).toBe('helper/target/helper-manifest/manifest.json')
    expect(DEV_MANIFEST).toBe(MANIFEST_SOURCE)
  })

  it('runs the one live file under the live config with retries off, handing it the hosts file, the helper and its manifest, and the fake CLI', () => {
    const run = step('Run the remote helper device check')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx vitest run --config vitest.live.config.ts ${LIVE} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest.json"')
    expect(run.env?.REMOTE_HELPER_HOSTS).toBe('${{ runner.temp }}/remote-helper-e2e/hosts.json')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    expect(run.env?.REMOTE_HELPER_FAKE_CLI).toBe('helper/target/remote-helper-e2e/aicc-fake-cli')
    // The default config never picks the live file up, so no other suite runs it.
    expect(read('vitest.config.ts')).not.toMatch(/tests\/live/)
    expect(read('vitest.live.config.ts')).toContain("'tests/live/**/*.live.ts'")
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_FAKE_CLI']) expect(read(LIVE)).toContain(v)
    // The live file reads the helper through the app's own host helper reader, for its leg's row (plan step L5.7).
    expect(read(LIVE)).toContain(HOST_READ)
  })

  // 2.1.3-beta.29 (plan section 5.8): each leg's values reach the live files from the job's env, never from the host.
  it('hands every live file its leg: the row, the host\'s expected architecture, the Rust target and the rc file the rc step writes', () => {
    expect(job.env).toMatchObject({ REMOTE_HELPER_ROW: '${{ matrix.row }}', REMOTE_HELPER_ARCH: '${{ matrix.arch }}', REMOTE_HELPER_TARGET: '${{ matrix.target }}', REMOTE_HELPER_RC_FILE: '~/.bashrc' })
    // The rc file the leg names is the one whose line the rc step prints.
    expect(String(step('Give the account rc files').run)).toContain(`echo 'echo "rc file: hello from ${String(job.env?.REMOTE_HELPER_RC_FILE)}"'`)
    for (const file of LIVE_FILES) {
      const text = read(file)
      expect(text, file).toContain("from './host-tools'")
      expect(text, file).toContain('const LEG = legOf()')
      // The host helper reader, given the leg's row: RemoteMachines matches a bundled helper by its row's id (plan section 5.8, step L5.7).
      expect(text, file).toContain(HOST_READ)
      expect(text, file).toContain('let helper: BundledHostHelper')
      expect(text.match(/readBundledHostHelper\(/g)?.length, file).toBe(file === LIVE ? 2 : 1)
      expect(text, file).not.toMatch(/toBe\('Linux'\)/)
    }
    // The device check's other build: the leg's target and the leg's row, and both its reads of a helper on the leg's row.
    const device = read(LIVE)
    expect(device).toContain("spawnSync('cargo', ['build', '--locked', '--release', '--target', rustTarget, '--bin', 'aicc-helper']")
    expect(device).toContain('const rustTarget = legTarget()')
    expect(device).toContain('readBundledHostHelper(await otherBuild(), LEG.row)')
    // Its manifest by the packaging's own host table and writer, for the leg's row.
    expect(device).toContain('const packaged = HOST_HELPERS.find((h: { id: string }) => h.id === LEG.row.id)')
    expect(device).toContain('const made = hostHelperManifest(')
    expect(device).not.toMatch(/x86_64-unknown-linux-musl|LINUX_HELPERS|\bhelperManifest\(/)
    expect(device).toContain('expect(machine.os).toBe(LEG.os)')
    expect(device).toContain('expect(machine.arch).toBe(LEG.arch)')
    expect(device).toContain('expect(out).toContain(`rc file: hello from ${LEG.rcFile}`)')
    // Every leg the matrix runs reads as its own row of the table, the one the host reader is given.
    for (const e of legs()) expect(legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: e.row, REMOTE_HELPER_ARCH: e.arch, REMOTE_HELPER_TARGET: e.target, REMOTE_HELPER_RC_FILE: '~/.bashrc' }).row, e.leg).toBe(hostHelperRowById(e.row))
  })

  it('reads the leg from the environment, every value given in CI, and refuses a row or an answer the table does not have', () => {
    const ci = { GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'linux-arm64', REMOTE_HELPER_ARCH: 'aarch64', REMOTE_HELPER_RC_FILE: '~/.bashrc' }
    const arm = legOf(ci)
    expect([arm.row.id, arm.os, arm.arch, arm.rcFile]).toEqual(['linux-arm64', 'Linux', 'aarch64', '~/.bashrc'])
    expect(arm.row.path).toBe('linux-arm64/aicc-helper')
    for (const name of ['REMOTE_HELPER_ROW', 'REMOTE_HELPER_ARCH', 'REMOTE_HELPER_RC_FILE']) expect(() => legOf({ ...ci, [name]: '' }), name).toThrow(`${name} is not set`)
    // A host line that names no leg is read as the one before 2.1.3-beta.29: Linux x86-64, ~/.bashrc.
    const plain = legOf({})
    expect([plain.row.id, plain.os, plain.arch, plain.rcFile]).toEqual(['linux-x64', 'Linux', 'x86_64', '~/.bashrc'])
    // A row with two answers would need the leg's own (host-tools.ts legOf); no row of the table has two while
    // the 32-bit ARM Linux row is on HOLD (plan step L5.11).
    expect(() => legOf({ REMOTE_HELPER_ROW: 'linux-x86' })).toThrow('no row of the helper table')
    expect(() => legOf({ REMOTE_HELPER_ROW: 'linux-x64', REMOTE_HELPER_ARCH: 'aarch64' })).toThrow('does not take')
    expect(() => legOf({ REMOTE_HELPER_ROW: 'darwin-x64', REMOTE_HELPER_ARCH: 'x86_64' })).not.toThrow()
    // A Mac leg reads as its own row too: the host reader takes every row (plan step L5.7).
    expect(legOf({ REMOTE_HELPER_ROW: 'darwin-x64', REMOTE_HELPER_ARCH: 'x86_64' }).row).toBe(hostHelperRowById('darwin-x64'))
    // A Windows leg has no rc file: none is asked for in CI, and one given is
    // not read (lane L7 part 2b's fix round; run 47617824338 stopped the
    // restart and password checks here on both Windows legs).
    for (const [row, arch] of [['windows-x64', 'AMD64'], ['windows-arm64', 'ARM64']]) {
      const win = legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: row, REMOTE_HELPER_ARCH: arch })
      expect([win.row.id, win.os, win.arch, win.rcFile]).toEqual([row, 'Windows', arch, ''])
      expect(legOf({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: row, REMOTE_HELPER_ARCH: arch, REMOTE_HELPER_RC_FILE: '~/.bashrc' }).rcFile).toBe('')
    }
  })

  // legOf's two-answer rule (tests/live/host-tools.ts): a row that takes two `uname -m` answers is read only when the
  // leg gives its own, and one of the row's, never guessed. No row of the shipped table takes two while the 32-bit ARM
  // Linux row is on HOLD (plan step L5.11), so the rule is tested on a row of the tests' own (TWO_ANSWERS_ROW, never
  // shipped) through a fresh host-tools.ts loaded against the table with that row added, and only here.
  describe('a row that takes two answers', () => {
    const MANIFEST = '../../../src/main/remote-helper/manifest'
    const TWO_ANSWERS_ROW: HostHelperRow = Object.freeze({
      id: 'test-two-answers' as string as HostRowId, os: 'Linux', arches: Object.freeze(['ppc64le', 'ppc64']), name: 'Linux test row',
      path: 'test-two-answers/aicc-helper', dev: 'helper/target/test-two-answers/aicc-helper', check: Object.freeze({ kind: 'elf64', machine: 21 } as const), vendorCli: true,
    })
    let legOfTwo: typeof legOf
    beforeAll(async () => {
      vi.resetModules()
      vi.doMock(MANIFEST, async (importOriginal) => {
        const real = await importOriginal<typeof import('../../../src/main/remote-helper/manifest')>()
        const rows: readonly HostHelperRow[] = Object.freeze([...real.HOST_HELPER_ROWS, TWO_ANSWERS_ROW])
        return {
          ...real,
          HOST_HELPER_ROWS: rows,
          hostHelperRow: (os: unknown, arch: unknown) => rows.find((r) => r.os === os && r.arches.some((a) => a === arch)) ?? null,
          hostHelperRowById: (id: unknown) => rows.find((r) => r.id === id) ?? null,
        }
      })
      legOfTwo = (await import('../../live/host-tools')).legOf
    })
    afterAll(() => {
      vi.doUnmock(MANIFEST)
      vi.resetModules()
    })

    it('is a row of the tests\' own, not of the shipped table, and no shipped row takes two answers', () => {
      expect(hostHelperRowById(TWO_ANSWERS_ROW.id)).toBeNull()
      for (const row of HOST_HELPER_ROWS) expect(row.arches, row.id).toHaveLength(1)
    })

    it('needs the leg to give its own answer, in CI or not, and takes only one of the row\'s', () => {
      const row = { REMOTE_HELPER_ROW: TWO_ANSWERS_ROW.id }
      expect(() => legOfTwo(row)).toThrow('REMOTE_HELPER_ARCH is not set')
      expect(() => legOfTwo({ ...row, GITHUB_ACTIONS: 'true', REMOTE_HELPER_RC_FILE: '~/.bashrc' })).toThrow('REMOTE_HELPER_ARCH is not set')
      expect(() => legOfTwo({ ...row, REMOTE_HELPER_ARCH: 'aarch64' })).toThrow('does not take')
      for (const arch of TWO_ANSWERS_ROW.arches) {
        const leg = legOfTwo({ ...row, REMOTE_HELPER_ARCH: arch })
        expect([leg.row, leg.os, leg.arch], arch).toEqual([TWO_ANSWERS_ROW, 'Linux', arch])
      }
    })

    it('leaves a row with one answer to the plain default, as before', () => {
      expect(legOfTwo({ REMOTE_HELPER_ROW: 'linux-arm64' }).arch).toBe('aarch64')
      expect(() => legOfTwo({ GITHUB_ACTIONS: 'true', REMOTE_HELPER_ROW: 'linux-arm64' })).toThrow('REMOTE_HELPER_ARCH is not set')
    })
  })

  // 2.1.3-beta.29 (plan sections 5.2 and 5.8, step L5.7): a helper and a review proof are found by the host's row, never by its architecture alone.
  it('finds a helper and a review proof by the host\'s row in every file under tests/live: no architecture as a computed key, none of the old Linux-only names', () => {
    const files = readdirSync(resolve(ROOT, 'tests/live')).filter((n) => n.endsWith('.ts')).map((n) => `tests/live/${n}`)
    for (const f of [...LIVE_FILES, 'tests/live/host-tools.ts']) expect(files, 'the scan reads every live file').toContain(f)
    for (const file of files) {
      const text = read(file)
      expect(text.match(ARCH_KEY)?.[0], file).toBeUndefined()
      expect(text.match(OLD_NAMES)?.[0], file).toBeUndefined()
    }
    // The review check's proof table is keyed by the app's own key function, and the entry it prints names the row.
    const review = read('tests/live/remote-review.live.ts')
    expect(review).toContain('const key = reviewProofKey(m)')
    expect(review).toContain('{ proven: { ...REMOTE_REVIEW_PROVEN, [proofKey(machine)]: proof } }')
    expect(review).toContain('proven: { ...REMOTE_REVIEW_PROVEN, [key]: null },')
    expect(review).toContain("in the commit that records this PASS: '${proofKey(machine)}': Object.freeze(")
    expect(review).toContain("const entry = codexKind !== 'stand-in' ? `'${proofKey(machine)}': Object.freeze(")
    // Proved reachable: each way an architecture can be a key again is found, and a row's key is not.
    for (const bad of ['{ ...REMOTE_REVIEW_PROVEN, [machine.arch]: proof }', 'REMOTE_REVIEW_PROVEN[machine.arch]', '{ [LEG.arch]: 1 }', 'proof[arch]', 'x[machine!.arch]', 'Object.prototype.hasOwnProperty.call(REMOTE_REVIEW_PROVEN, machine.arch)']) expect(bad, bad).toMatch(ARCH_KEY)
    for (const good of ['{ [proofKey(machine)]: proof }', 'row.arches[0]', '[key]: null', 'expect(machine.arch).toBe(LEG.arch)']) expect(good, good).not.toMatch(ARCH_KEY)
    for (const bad of ['readBundledLinuxHelper(', 'type BundledLinuxHelper', 'legLinuxRow(LEG)', 'LINUX_HELPERS.find(', 'helperManifest({']) expect(bad, bad).toMatch(OLD_NAMES)
    expect('hostHelperManifest({ readBundledHostHelper(').not.toMatch(OLD_NAMES)
  })

  it('runs the host\'s own commands through host-tools.ts: on Linux the ones each check ran before, on a Mac their BSD forms', () => {
    const linux = hostTools(legOf({}))
    expect([linux.sha256, linux.modeAndUid, linux.mode, linux.ownerAndMode, linux.modeAndSize, linux.processList, linux.commandLine('$p')])
      .toEqual(['sha256sum', "stat -c '%a %u'", 'stat -c %a', "stat -c '%U %a'", "stat -c '%a %s'", 'pgrep -a -f', 'tr "\\0" " " < /proc/$p/cmdline'])
    const mac = hostTools(legOf({ REMOTE_HELPER_ROW: 'darwin-arm64' }))
    expect([mac.sha256, mac.modeAndUid, mac.mode, mac.ownerAndMode, mac.modeAndSize, mac.processList, mac.commandLine('$p')])
      .toEqual(['shasum -a 256', "stat -f '%Lp %u'", 'stat -f %Lp', "stat -f '%Su %Lp'", "stat -f '%Lp %z'", 'pgrep -l -f', 'ps -o command= -ww -p $p'])
    // The device check names none of the Linux-only forms itself.
    const device = read(LIVE)
    expect(device).toContain('const TOOLS = hostTools(LEG)')
    expect(device).not.toMatch(/sha256sum|stat -c|pgrep -a/)
  })

  // 2.1.3-beta.29 (plan section 5.8, step L5.3): a joined process command line cannot show argument boundaries.
  it('reads the CLI\'s exact argv from the fake CLI\'s own argv answer, on every leg, and reads no process\'s command line for it', () => {
    const device = read(LIVE)
    expect(device).toContain("pty.write('argv\\r')")
    expect(device).toContain('const ARGV_LINE = /argv (\\d+): ([0-9a-f,]*)\\r?\\n/')
    expect(device).toContain("const argv = list.split(',').map((h) => Buffer.from(h, 'hex').toString('utf8'))")
    expect(device).toContain('expect(argv.length).toBe(Number(count))')
    expect(device).toContain('expect(argv).toEqual(plan.spec.argv.slice(8))')
    // No read of /proc anywhere in the device check: the loose check goes through host-tools.ts.
    expect(device).not.toMatch(/\/proc\/|base64 </)
    // The fake CLI answers it (our program), and a Rust test beside the others that start it reads the answer back.
    const cli = read('helper/src/bin/aicc-fake-cli.rs')
    expect(cli).toContain('if text == "argv" {')
    expect(cli).toContain('let all: Vec<String> = std::env::args_os().map(|a| hex(&os_bytes(&a))).collect();')
    expect(cli).toContain('let _ = writeln!(out, "argv {}: {}", all.len(), all.join(","));')
    const rust = read('helper/tests/fake_cli_argv.rs')
    expect(rust).toContain('const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");')
    expect(rust).toContain('run(args, "argv\\n")')
  })

  // 2.1.3-beta.29 (plan decision D7 and section 5.7, step L5.5): a machine
  // with no assistant CLI on it, on every leg, before any CLI is on the login PATH.
  it('runs the no-CLI check on every leg before the rc step: its own live file, retries off, what the entry\'s row gives such a machine, its own report that must show a pass', () => {
    const run = step('Run the no-CLI check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx vitest run --config vitest.live.config.ts ${NO_CLI} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-no-cli.json"')
    expect(run.if).toBeUndefined()
    expect(run.env).toEqual({
      REMOTE_HELPER_HOSTS: '${{ runner.temp }}/remote-helper-e2e/hosts.json',
      REMOTE_HELPER_BIN: BIN,
      REMOTE_HELPER_MANIFEST: DEV_MANIFEST,
      REMOTE_NO_CLI_EXPECT: '${{ matrix.no_cli }}',
      REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e',
    })
    const check = step('Fail the no-CLI check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-no-cli.json')
    // Both Linux legs' rows have a vendor CLI build: not checked, the control (the row with none, 32-bit ARM, is on HOLD: step L5.10).
    expect(Object.fromEntries(legs().map((e) => [e.leg, evalValue(run.env?.REMOTE_NO_CLI_EXPECT, { matrix: e })]))).toEqual({ 'linux-x64': 'not-checked', 'linux-arm64': 'not-checked' })
    for (const e of legs()) expect(e.no_cli, e.leg).toBe(hostHelperRowById(e.row)?.vendorCli === false ? 'checked' : 'not-checked')
    // Before any CLI is on the login PATH: before the rc step and before the device check.
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    expect(at('Run the no-CLI check on the machine')).toBeGreaterThan(at('Write the hosts file (no secret)'))
    expect(at('Give the account rc files')).toBeGreaterThan(at('Fail the no-CLI check when no test ran'))
    // The live file (plan step L5.10): the machine reached; `not-checked` compared with L4.4's NO_CLI_FOUND, `checked` with its card's note; no other value taken.
    const live = read(NO_CLI)
    expect(live).toContain("need('REMOTE_NO_CLI_EXPECT')")
    expect(live).toContain("if (expect_ !== 'not-checked' && expect_ !== 'checked') throw new Error(")
    expect(live).toContain("import { NO_CLI_FOUND, RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'")
    expect(live).toContain('    expect(m?.check.detail).toBe(NO_CLI_FOUND)')
    expect(live).toContain('      expect(answer.message).toContain(NO_CLI_FOUND)')
    expect(live).toContain('    expect(view?.noCliNote).toBe(REMOTE_NO_CLI_NOTE)')
    expect(live.match(/expectWhatTheRowGives\('(add|check)', [a-z]+\)/g)).toEqual(["expectWhatTheRowGives('add', r)", "expectWhatTheRowGives('check', c)"])
    expect(live).toContain("expect(machine!.check.unreachable, 'the machine was not reached').toBeUndefined()")
    // The sentence is the constant's, never written out here (it names both assistants).
    expect(live).not.toMatch(/Neither .* was found/)
    // It names the assistants only through the imported provider ids (plan section 7.0).
    expect(live).toContain("import { PROVIDER_IDS } from '../../src/shared/providers/ids'")
    expect(live).not.toMatch(/claude code/i)
    expect(live).not.toMatch(/codex/i)
  })

  // 2.1.3-beta.21 (plan phase 6): probes PV1 and PV2 and a
  // review on the machine, after the device check, never beside it. Its
  // caller is real Claude Code 2.1.332 (plan 6.3's CI line), the one install
  // the paste check runs, made before the machine is added and Checked.
  it('then runs the review check: its own live file, retries off, the Codex its entry names (the stand-in the rc step put on the login PATH, or on a real-ci entry the installed one), its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const rc = step('Give the account rc files')
    expect(String(rc.run)).toContain('cp helper/probes/pv-codex-stand-in.cjs "$HOME/aicc-e2e-bin/codex"')
    const run = step('Run the review check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-review.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-review.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    // 2.1.3-beta.29 (plan section 5.7): the entry's mode. real-ci did not hold on linux-arm64 (plan fact F12, run 47323438162), so every entry runs the stand-in.
    expect(run.env?.REMOTE_REVIEW_CODEX).toBe('${{ matrix.review_codex }}')
    expect(Object.fromEntries(legs().map((e) => [e.leg, evalValue(run.env?.REMOTE_REVIEW_CODEX, { matrix: e })]))).toEqual({ 'linux-x64': 'stand-in', 'linux-arm64': 'stand-in' })
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    const check = step('Fail the review check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-review.json')
    // After the device check and its own verdict, before the upload.
    expect(at('Run the review check on the machine')).toBeGreaterThan(at('Fail a run in which no test ran'))
    expect(at('Fail the review check when no test ran')).toBeGreaterThan(at('Run the review check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the review check when no test ran'))
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_FAKE_CLI', 'REMOTE_REVIEW_CODEX', 'REMOTE_REVIEW_CLAUDE']) expect(read('tests/live/remote-review.live.ts')).toContain(v)
  })

  it('the review check\'s caller is the real Claude Code the job installed once, not the fake CLI, pointed at P11\'s model stand-in by the rc step\'s env file (a real-ci entry\'s step 6 asks through the fake CLI\'s tab)', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const run = step('Run the review check on the machine')
    expect(run.env?.REMOTE_REVIEW_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    // 2.1.3-beta.29 (plan section 5.7): the fake CLI on a real-ci entry only, empty on every other.
    const fake = run.env?.REMOTE_HELPER_FAKE_CLI
    expect(fake).toBe("${{ matrix.review_codex == 'real-ci' && 'helper/target/remote-helper-e2e/aicc-fake-cli' || '' }}")
    for (const e of legs()) expect(evalValue(fake, { matrix: e }), e.leg).toBe(e.review_codex === 'real-ci' ? 'helper/target/remote-helper-e2e/aicc-fake-cli' : '')
    // One install of Claude Code in the job, the paste check's, before the machine is added and Checked.
    // 2.1.3-beta.25 plan phase 5: and one of Codex, the paste check's Codex case's (below).
    expect(names().filter((n) => /^Install Claude Code/.test(n))).toHaveLength(1)
    expect(names().filter((n) => /^Install Codex/.test(n))).toHaveLength(1)
    expect(job.steps.filter((s) => /npm install\b/.test(String(s.run ?? '')))).toHaveLength(2)
    expect(at('Run the review check on the machine')).toBeGreaterThan(at('Locate the installed Claude Code'))
    expect(String(run.run)).not.toContain('npm')
    const live = read('tests/live/remote-review.live.ts')
    // The same env file the rc step reads, and P11's model stand-in with its scripted review turn.
    expect(String(step('Give the account rc files').run)).toContain(`[ -f "$HOME/.aicc-e2e-paste-env" ] && . "$HOME/.aicc-e2e-paste-env"`)
    expect(live).toContain("const ENV_FILE = '.aicc-e2e-paste-env'")
    expect(live).toContain("req('../../helper/probes/p11-model-stand-in.cjs')")
    expect(live).toContain("from './review-tool-host'")
  })

  // 2.1.3-beta.29 (plan section 5.7, step L5.4; decided, plan Q6): on a
  // real-ci entry the review check runs the real Codex the job installed,
  // against P11's model stand-in, and only the review check sees it there.
  it('on a real-ci entry puts the installed Codex on the login PATH for the review check alone: after the device check\'s verdict, and the stand-in back after the review check\'s verdict, before the paste check', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const swap = step('Put the installed Codex on the login PATH for the review check')
    const restore = step('Put the stand-in Codex back on the login PATH after the review check')
    // Both whenever the review check runs, on a real-ci entry only.
    const cond = "${{ !cancelled() && matrix.review_codex == 'real-ci' }}"
    expect(swap.if).toBe(cond)
    expect(restore.if).toBe(cond)
    expect(step('Run the review check on the machine').if).toBe('${{ !cancelled() }}')
    for (const e of legs()) for (const s of [swap, restore]) expect(evalIf(s.if, { matrix: e }), `${e.leg}: ${String(s.name)}`).toBe(e.review_codex === 'real-ci')
    // The swap: after the device check's verdict, before the review check.
    expect(at('Put the installed Codex on the login PATH')).toBeGreaterThan(at('Fail a run in which no test ran'))
    expect(at('Run the review check on the machine')).toBeGreaterThan(at('Put the installed Codex on the login PATH'))
    // The restore: after the review check's verdict, before the paste check.
    expect(at('Put the stand-in Codex back on the login PATH')).toBeGreaterThan(at('Fail the review check when no test ran'))
    expect(at('Run the clipboard paste check on the machine')).toBeGreaterThan(at('Put the stand-in Codex back on the login PATH'))
    // The swap links the login PATH's codex to the installed one, and a login shell runs it, here and over the key sshd.
    expect(swap.env).toEqual({ CODEX_BIN: '${{ runner.temp }}/rh-codex/bin/codex' })
    expect(swap.env?.CODEX_BIN).toBe(step('Run the clipboard paste check on the machine').env?.REMOTE_PASTE_CODEX)
    const sw = String(swap.run).split('\n').map((l) => l.trim())
    expect(sw).toContain('set -euo pipefail')
    expect(sw.indexOf('ln -s "$CODEX_BIN" "$HOME/aicc-e2e-bin/codex"')).toBeGreaterThan(sw.indexOf('rm -f -- "${HOME:?}/aicc-e2e-bin/codex"'))
    expect(sw.indexOf('rm -f -- "${HOME:?}/aicc-e2e-bin/codex"')).toBeGreaterThan(0)
    expect(String(swap.run)).toContain('[ "$codex_sees" = "$HOME/aicc-e2e-bin/codex codex-cli 0.157.1 " ]')
    expect(String(swap.run)).toContain('[ "$ssh_sees" = "$HOME/aicc-e2e-bin/codex codex-cli 0.157.1 " ]')
    // The restore takes the link away first (a copy through it would overwrite the installed Codex), then puts the stand-in back and checks it is the file the rc step put there.
    const re = String(restore.run).split('\n').map((l) => l.trim())
    expect(re).toContain('set -euo pipefail')
    expect(re.indexOf('cp helper/probes/pv-codex-stand-in.cjs "$HOME/aicc-e2e-bin/codex"')).toBeGreaterThan(re.indexOf('rm -f -- "${HOME:?}/aicc-e2e-bin/codex"'))
    expect(re.indexOf('rm -f -- "${HOME:?}/aicc-e2e-bin/codex"')).toBeGreaterThan(0)
    expect(String(restore.run)).toContain('cmp -s helper/probes/pv-codex-stand-in.cjs "$HOME/aicc-e2e-bin/codex"')
    expect(String(restore.run)).toContain('[ "$codex_sees" = "$HOME/aicc-e2e-bin/codex codex-cli 0.157.1 " ]')
    // Neither installs anything or signs anything in: the live file signs its own home in, on standard input.
    for (const s of [swap, restore]) expect(String(s.run)).not.toMatch(/\bnpm\b|with-api-key/)
    const live = read('tests/live/remote-review.live.ts')
    expect(live).toContain("if (kind !== 'stand-in' && kind !== 'real' && kind !== 'real-ci')")
    expect(live).toContain('OPENAI_BASE_URL: standInBase')
    // The mode's run environment fails closed: every address but the loopback goes to a dead port (its first run, 47323438162, let the made-up key reach the vendor's address), and only the real-ci branch has it.
    expect(live).toContain("if (codexKind !== 'real-ci') return hostRunEnv(m)")
    expect(live).toContain('return { ...hostRunEnv(m), ...FAIL_CLOSED_ENV, ')
    expect(live).toContain("const DEAD_PROXY = 'http://127.0.0.1:9'")
    expect(live).toContain("const LOOPBACK_ONLY = '127.0.0.1,localhost'")
    // Upper-case names, each once: the run request that carries them refuses names that differ only in case (the next case).
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY']) expect(live, k).toContain(`${k}: DEAD_PROXY`)
    expect(live).toContain('NO_PROXY: LOOPBACK_ONLY')
    expect(guardNames(live)).toEqual(['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY', 'NO_PROXY'])
    expect(live).toContain('env: codexRunEnv,')
    expect(live).toContain('login --with-api-key >/dev/null 2>&1; echo "login=$?"`, Buffer.from(`sk-e2e-${randomBytes(16).toString(\'hex\')}\\n`))')
    expect(live).toContain("const responsesSince = (from: number) => modelEvents.slice(from).filter((e) => e.ev === 'request' && e.path === '/v1/responses')")
    expect(live).toContain("if (codexKind !== 'stand-in') fakeCli = need('REMOTE_HELPER_FAKE_CLI')")
  })

  // 2.1.3-beta.29 (plan section 5.7): the helper refuses a run request whose
  // environment names a variable twice with the case ignored, so a real-ci run
  // that sent http_proxy beside HTTP_PROXY would be refused before it started
  // (and a check that wants a run to fail to connect would pass on the refusal).
  it('a real-ci run of the review check sends no environment name twice with the case ignored (the helper\'s run request refuses that)', () => {
    const live = read('tests/live/remote-review.live.ts')
    const session = read('src/main/remote-helper/session.ts')
    const names = realCiEnvNames(live, session)
    expect(foldedRepeats(names), names.join(',')).toEqual([])
    // The sources were read: the account's five names, LANG, the guard's four, the entry's two.
    expect(names.length, names.join(',')).toBe(12)
    // The rule is the helper's own: pinned at its source, so a change to it shows here.
    expect(read('helper/src/run.rs')).toContain('an environment name is given twice (case ignored)')
    // Proved reachable: a lower-case copy of a guard name, or of one the host account or the entry sends, is found.
    const withLower = live.replace('NO_PROXY: LOOPBACK_ONLY,', 'NO_PROXY: LOOPBACK_ONLY, no_proxy: LOOPBACK_ONLY,')
    expect(withLower, 'the mutant changed nothing').not.toBe(live)
    expect(foldedRepeats(realCiEnvNames(withLower, session))).toEqual(['NO_PROXY'])
    const withHome = live.replace('...FAIL_CLOSED_ENV, ', '...FAIL_CLOSED_ENV, home: m.home, ')
    expect(withHome, 'the mutant changed nothing').not.toBe(live)
    expect(foldedRepeats(realCiEnvNames(withHome, session))).toEqual(['HOME'])
  })

  // 2.1.3-beta.21 (plan block 5.3's CI line, ADR-032): a picture into a
  // Claude Code tab through the helper, with the real Claude Code 2.1.332.
  it('then runs the paste check: real Claude Code 2.1.332 from its platform package with scripts off into its own prefix, its own live file, retries off, its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const pkg = step('Resolve this runner\'s Claude Code package')
    expect(String(pkg.run).trim()).toBe('node tests/integration/claude-conformance-ci.mjs package')
    const install = step('Install Claude Code 2.1.332 into its own prefix')
    expect(String(install.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "$CLAUDE_PACKAGE@$CLAUDE_VERSION"')
    expect(install.env?.CLAUDE_VERSION).toBe('2.1.332')
    expect(install.env?.CLAUDE_PACKAGE).toBe('${{ steps.claudepkg.outputs.package }}')
    const locate = step('Locate the installed Claude Code')
    expect(String(locate.run).trim()).toBe('node tests/integration/claude-conformance-ci.mjs bin "$PREFIX" "$CLAUDE_PACKAGE"')
    expect(locate.env?.PREFIX).toBe(install.env?.PREFIX)
    // The rc step's interactive login shell reads the check's env file (the model stand-in's address), and only that shell.
    const rc = String(step('Give the account rc files').run)
    expect(rc).toContain(`echo 'case $- in *i*) [ -f "$HOME/.aicc-e2e-paste-env" ] && . "$HOME/.aicc-e2e-paste-env";; esac'`)
    expect(read('tests/live/remote-paste.live.ts')).toContain("const ENV_FILE = '.aicc-e2e-paste-env'")
    const run = step('Run the clipboard paste check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-paste.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_PASTE_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    const check = step('Fail the paste check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-paste.json')
    // Installed before any check runs; after the review check and its verdict; before the upload.
    expect(at('Locate the installed Claude Code')).toBeGreaterThan(at('Install Claude Code 2.1.332'))
    expect(at('Install Claude Code 2.1.332')).toBeGreaterThan(at('Resolve this runner\'s Claude Code package'))
    expect(at('Run the remote helper device check')).toBeGreaterThan(at('Locate the installed Claude Code'))
    expect(at('Run the clipboard paste check on the machine')).toBeGreaterThan(at('Fail the review check when no test ran'))
    expect(at('Fail the paste check when no test ran')).toBeGreaterThan(at('Run the clipboard paste check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the paste check when no test ran'))
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_PASTE_CLAUDE', 'REMOTE_PASTE_CODEX']) expect(read('tests/live/remote-paste.live.ts')).toContain(v)
  })

  // 2.1.3-beta.25 plan phase 5 (ADR-032 R4): the paste
  // check's Codex case runs a real Codex 0.157.1, installed into a prefix of
  // its own with scripts off and named by path, never on the login PATH
  // except between the swap and restore steps on a `real-ci` entry (the
  // review check's stand-in Codex stays there).
  it('the paste check\'s Codex case: real Codex 0.157.1 with scripts off into its own prefix, named to the check by path, never put on the login PATH except between the swap and restore steps on a `real-ci` entry', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const install = step('Install Codex 0.157.1 into its own prefix')
    expect(String(install.run).trim()).toBe('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "@openai/codex@$CODEX_VERSION"')
    expect(install.env?.CODEX_VERSION).toBe('0.157.1')
    expect(install.env?.PREFIX).toBe('${{ runner.temp }}/rh-codex')
    const run = step('Run the clipboard paste check on the machine')
    expect(run.env?.REMOTE_PASTE_CODEX).toBe('${{ runner.temp }}/rh-codex/bin/codex')
    expect(at('Run the clipboard paste check on the machine')).toBeGreaterThan(at('Install Codex 0.157.1'))
    expect(at('Run the remote helper device check')).toBeGreaterThan(at('Install Codex 0.157.1'))
    expect(String(step('Give the account rc files').run)).not.toContain('rh-codex')
    const live = read('tests/live/remote-paste.live.ts')
    expect(live).toContain("const CODEX_VERSION = '0.157.1'")
    expect(live).toContain("codex = need('REMOTE_PASTE_CODEX')")
  })

  // Restart Claude Code on its machine, keeping the
  // conversation, with the real Claude Code the job installed, after the
  // paste check and its verdict, before the logind check changes logind.
  it('then runs the restart check: the real Claude Code the job installed, its own live file, retries off, its own report that must show a pass, before the logind check', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const run = step('Run the restart check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-restart.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-restart.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_RESTART_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['REMOTE_HELPER_BIN', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_OUT', 'REMOTE_RESTART_CLAUDE'])
    const check = step('Fail the restart check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-restart.json')
    expect(at('Run the restart check on the machine')).toBeGreaterThan(at('Fail the paste check when no test ran'))
    expect(at('Fail the restart check when no test ran')).toBeGreaterThan(at('Run the restart check on the machine'))
    expect(at('Provision a logind that ends')).toBeGreaterThan(at('Fail the restart check when no test ran'))
    const live = read('tests/live/remote-restart.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_RESTART_CLAUDE']) expect(live).toContain(v)
    // The app's own launch, kind, restart and replace; the route's own decision; the never-hosts check.
    // (Lane L7 part 2b's third fix round: by claudeVia, which is the app's own
    // launch except under the one mutation of F10's run.)
    expect(live).toContain('remoteLaunchOf(claudeVia, m, ')
    expect(live).toContain('const claudeVia: ProviderRemoteLaunch = !(STOP_HOOK_GIT_BASH || MARK_BARE) ? claudeRemoteLaunch : {')
    expect(live).toContain("const STOP_HOOK_GIT_BASH = GIT_HIDDEN && MUTANTS.has('stop-hook-git-bash-form')")
    expect(live).toContain('const MARK_BARE = MUTANTS.has(`mark-bare@${ACCOUNT_ROLE}`)')
    expect(live).toContain("kind: 'until-ended', ...(o.replaceKept ? { replaceKept: true } : {})")
    expect(live).toContain('expect(old.endAtRestart()).toBe(true)')
    expect(live).toContain(".toEqual(['--resume', conversation])")
    expect(live).toContain('routeSshTab({ platform: \'win32\'')
    expect(live).toContain('checkTarget(target.host, ')
  })

  // 2.1.3-beta.31, lane L16.6, review recheck: the
  // extra arguments check, by its own file, on the Linux legs after the
  // restart check and its verdict, with its own verdict. The sweeps below (a
  // verdict after every vitest step, a summary row per report) do not see
  // both steps and the row taken out together; this does.
  it('then runs the extra arguments check: the real Claude Code the job installed, its own live file, retries off, its own report that must show a pass, after the restart check\'s verdict', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const run = step('Run the extra arguments check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-extra-args.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-extra-args.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_EXTRA_ARGS_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    const check = step('Fail the extra arguments check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-extra-args.json')
    expect(at('Run the extra arguments check on the machine')).toBeGreaterThan(at('Fail the restart check when no test ran'))
    expect(at('Fail the extra arguments check when no test ran')).toBeGreaterThan(at('Run the extra arguments check on the machine'))
    const live = read('tests/live/remote-extra-args.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_EXTRA_ARGS_CLAUDE']) expect(live).toContain(v)
  })

  // 2.1.3-beta.26: password sign-in through the session
  // helper, against a second sshd that takes a password and no key, after
  // the paste check and its verdict, before the upload.
  it('then runs the password sign-in check: a second sshd with password sign-in on and key sign-in off, a random password of the run given by a file\'s path only, its own live file, retries off, its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const prov = step('Provision a password sshd beside it')
    const lines = String(prov.run).trim().split('\n').map((l) => l.trim())
    expect(prov.if).toBe('${{ !cancelled() }}')
    expect(lines[0]).toBe('set -euo pipefail')
    expect(lines).toContain('umask 077')
    for (const l of ['Port 2223', 'ListenAddress 127.0.0.1', 'PasswordAuthentication yes', 'PubkeyAuthentication no', 'KbdInteractiveAuthentication no', 'PermitEmptyPasswords no', 'UsePAM no']) expect(lines, l).toContain(l)
    // The password: random, masked, into chpasswd by standard input and into a file of the run's, never into an argument.
    expect(lines).toContain('PW="$(openssl rand -hex 24)"')
    expect(lines).toContain('echo "::add-mask::$PW"')
    expect(lines).toContain(`printf '%s:%s\\n' "$(whoami)" "$PW" | sudo chpasswd`)
    expect(lines).toContain(`printf '%s' "$PW" > "$D/password"`)
    expect(lines).toContain('unset PW')
    expect(lines.filter((l) => l.includes('$PW'))).toHaveLength(3)
    // Its host key known here before the check, so the app's ssh (a known host key only, for a password) reaches it.
    expect(lines).toContain('ssh-keyscan -p 2223 -t ed25519 127.0.0.1 2>/dev/null >> ~/.ssh/known_hosts')
    const run = step('Run the password sign-in check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-password.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-password.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_PASSWORD_PORT).toBe('2223')
    expect(run.env?.REMOTE_PASSWORD_FILE).toBe('${{ runner.temp }}/sshd-password/password')
    // A key with a passphrase, its passphrase random, masked, in a 0600 file,
    // given to ssh-keygen by an askpass that reads that file, never in an argument or a variable.
    expect(run.env?.REMOTE_PASSPHRASE_HOST).toBe('aicc-passphrase')
    expect(run.env?.REMOTE_PASSPHRASE_FILE).toBe('${{ runner.temp }}/sshd-password/passphrase')
    expect(lines).toContain('PP="$(openssl rand -hex 24)"')
    expect(lines).toContain('echo "::add-mask::$PP"')
    expect(lines).toContain(`printf '%s' "$PP" > "$D/passphrase"`)
    expect(lines).toContain('unset PP')
    expect(lines.filter((l) => l.includes('$PP'))).toHaveLength(2)
    expect(lines).toContain('SSH_ASKPASS="$D/passphrase-askpass" SSH_ASKPASS_REQUIRE=force ssh-keygen -q -t ed25519 -C aicc-e2e-passphrase -f "$D/passphrase-key" < /dev/null')
    expect(lines.some((l) => l.startsWith('if ssh-keygen -y -P \'\' -f "$D/passphrase-key"') && l.includes('exit 1'))).toBe(true)
    expect(lines).toContain('cat "$D/passphrase-key.pub" >> ~/.ssh/authorized_keys')
    expect(lines.some((l) => l.startsWith("printf 'Host aicc-passphrase") && l.includes('IdentitiesOnly yes'))).toBe(true)
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['REMOTE_HELPER_BIN', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_OUT', 'REMOTE_PASSPHRASE_FILE', 'REMOTE_PASSPHRASE_HOST', 'REMOTE_PASSWORD_FILE', 'REMOTE_PASSWORD_PORT'])
    // The password's folder is not uploaded.
    expect(String(step('Upload the two programs').with?.path)).not.toContain('sshd-password')
    const check = step('Fail the password check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-password.json')
    expect(at('Provision a password sshd beside it')).toBeGreaterThan(at('Fail the paste check when no test ran'))
    expect(at('Run the password sign-in check on the machine')).toBeGreaterThan(at('Provision a password sshd beside it'))
    expect(at('Fail the password check when no test ran')).toBeGreaterThan(at('Run the password sign-in check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the password check when no test ran'))
    const live = read('tests/live/remote-password.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_PASSWORD_PORT', 'REMOTE_PASSWORD_FILE', 'REMOTE_PASSPHRASE_HOST', 'REMOTE_PASSPHRASE_FILE']) expect(live).toContain(v)
    // The app's own askpass server and the helper's askpass mode: the built helper is ssh's askpass.
    expect(live).toContain("program: () => path.resolve(need('REMOTE_HELPER_BIN'))")
    expect(live).toMatch(/new AskpassBroker\(/)
  })

  // 2.1.3-beta.26: sudo in a post-connect command and a
  // Terminal only tab's container through the session helper, after the
  // password check and its verdict, before the upload.
  it('then runs the sudo and container check: a random password of the run given by a file\'s path only, a sudoers rule that asks it for docker only, a container, its own live file, retries off, its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const prov = step('Provision a sudo that asks for a password, and a container')
    const lines = String(prov.run).trim().split('\n').map((l) => l.trim())
    expect(prov.if).toBe('${{ !cancelled() }}')
    expect(lines[0]).toBe('set -euo pipefail')
    expect(lines).toContain('umask 077')
    // The password: random, masked, into chpasswd by standard input and into a file of the run's, never into an argument.
    expect(lines).toContain('SP="$(openssl rand -hex 24)"')
    expect(lines).toContain('echo "::add-mask::$SP"')
    expect(lines).toContain(`printf '%s:%s\\n' "$(whoami)" "$SP" | sudo chpasswd`)
    expect(lines).toContain(`printf '%s' "$SP" > "$D/password"`)
    expect(lines).toContain('unset SP')
    expect(lines.filter((l) => l.includes('$SP'))).toHaveLength(3)
    // The rule: checked, after the runner's own, docker only; and sudo -n shows it before the check.
    expect(lines).toContain(`printf '%s ALL=(root) PASSWD: %s\\n' "$(whoami)" "$(command -v docker)" > "$D/sudoers"`)
    expect(lines).toContain('sudo visudo -cf "$D/sudoers"')
    expect(lines).toContain('sudo install -m 0440 -o root -g root "$D/sudoers" /etc/sudoers.d/zz-aicc-sudo-e2e')
    expect(lines.some((l) => l.startsWith('if sudo -n "$(command -v docker)" version') && l.includes('exit 1'))).toBe(true)
    expect(lines.some((l) => l.startsWith('sudo -n true ||') && l.includes('exit 1'))).toBe(true)
    expect(lines.some((l) => l.startsWith('docker run -d --name aicc-e2e-box '))).toBe(true)
    const run = step('Run the sudo and container check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-sudo.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-sudo.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_SUDO_FILE).toBe('${{ runner.temp }}/sudo-e2e/password')
    expect(run.env?.REMOTE_SUDO_CONTAINER).toBe('aicc-e2e-box')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['REMOTE_HELPER_BIN', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_OUT', 'REMOTE_SUDO_CONTAINER', 'REMOTE_SUDO_FILE'])
    // The password's folder is not uploaded.
    expect(String(step('Upload the two programs').with?.path)).not.toContain('sudo-e2e')
    const check = step('Fail the sudo check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-sudo.json')
    expect(at('Provision a sudo that asks for a password')).toBeGreaterThan(at('Fail the password check when no test ran'))
    expect(at('Run the sudo and container check on the machine')).toBeGreaterThan(at('Provision a sudo that asks for a password'))
    expect(at('Fail the sudo check when no test ran')).toBeGreaterThan(at('Run the sudo and container check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the sudo check when no test ran'))
    const live = read('tests/live/remote-sudo.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_SUDO_FILE', 'REMOTE_SUDO_CONTAINER']) expect(live).toContain(v)
    // The app's own way of making a Terminal only tab: its sudo answer, its launch; and (2.1.3-beta.39) of opening a container for a tab.
    // By the app's own functions (the ones plainTerminalPty and its container start use), never a copy of them.
    expect(live).toContain('plainTerminalLaunchOf(id, ')
    expect(live).toContain('openContainer(')
    expect(live).not.toMatch(/\bplainTerminalOf\(|\bremotePlainLaunchSpec\(/)
    expect(read('src/main/remote-helper/index.ts')).toMatch(/function plainTerminalPty\([\s\S]*?plainTerminalLaunchOf\(sessionId, sshHere, m, /)
    expect(read('src/main/remote-helper/index.ts')).toMatch(/function containerStartOf\([\s\S]*?openContainer\(cd, host, run\.entry, password\)/)
  })

  // 2.1.3-beta.39, PR 2's second round: the runner's account is in the docker group, so the first container row
  // ran the engine by the account itself and the saved-password way never ran on a real sudo (sudo-readings.json
  // said "the engine run by its user"). The second row takes the account's reach to the engine's socket away
  // (its own rule lets it change the mode), runs the way, and puts the mode back in a finally, with a fallback
  // in afterAll for a step that died between.
  it('has a container row with the account kept from the engine, the engine run under sudo with the saved password read through, the socket\'s mode put back in a finally', () => {
    const live = read('tests/live/remote-sudo.live.ts')
    const row = live.slice(live.indexOf("it('a Terminal only tab in the container with the account kept from the engine"), live.indexOf("it('a wrong saved password"))
    expect(row.length).toBeGreaterThan(500)
    // The reach is taken away by the account's own NOPASSWD rule, and read back as gone.
    expect(row).toContain('sudo -n chmod 0600 ${SOCKET}')
    expect(row).toContain('not.toContain(\'OWN-REACH:0\')')
    // The way that ran is the saved password's: the record says stdin, and the app's own line says so.
    expect(row).toContain("expect(opened.machine.container?.sudo).toBe('stdin')")
    expect(row).toContain("l.endsWith('with sudo and the config\\'s saved password')")
    // The tab reads its marker and the helper's folder goes.
    expect(row).toContain("'cat /aicc-e2e-mark\\r'")
    expect(row).toContain('NO-AICC-FOLDER')
    // The mode is put back in the row's finally and, for a row that died, in afterAll.
    const fin = row.slice(row.indexOf('} finally {'))
    expect(fin).toContain('sudo -n chmod ${was} ${SOCKET}')
    expect(live.slice(live.indexOf('afterAll(() => {'), live.indexOf('afterEach(async'))).toContain('sudo -n chmod ${socketMode} ${SOCKET}')
  })

  // 2.1.3-beta.39, PR 2's second round: the head the app sends (host-scripts.ts SUDO_STDIN_HEAD, imported, never copied) is
  // run on this runner's real sudo and the login shell ssh runs it under, and so is the same script with its sudo -n last;
  // both are read into sudo-readings.json (the second is read, not asserted: a real sudo decides for itself whether a ticket
  // made for one parent is found from another).
  it('has a row that runs the exec head the app sends on the real sudo, and reads the same script with its sudo -n last into the readings', () => {
    const live = read('tests/live/remote-sudo.live.ts')
    expect(live).toContain("import { SUDO_STDIN_HEAD } from '../../src/main/remote-helper/host-scripts'")
    const row = live.slice(live.indexOf("it('the exec head on the real sudo"), live.indexOf("it('a wrong saved password"))
    expect(row.length).toBeGreaterThan(400)
    // The head as sent is asserted under /bin/sh and under bash; the last-sudo-n variants are readings only.
    expect(row).toContain("['head-as-sent', SUDO_STDIN_HEAD, true]")
    expect(row).toContain("['head-as-sent-under-bash', withBash(SUDO_STDIN_HEAD), true]")
    expect(row).toContain("['head-with-last-sudo-n', lastSudoN(SUDO_STDIN_HEAD), false]")
    expect(row).toContain("['head-with-last-sudo-n-under-bash', withBash(lastSudoN(SUDO_STDIN_HEAD)), false]")
    expect(row).toContain("expect(got.out, name).toContain('HEAD-STATUS:0')")
    expect(row).toContain("lastSudoN = (head: string): string => head.replace('; exit $?', '')")
    expect(read('src/main/remote-helper/host-scripts.ts')).toContain('; exit $?')
  })

  // 2.1.3-beta.39, PR 2's second round (the independent review: the machine-side script's own file had never run, because
  // the `test` job does not start on a dispatch, and the head's `sudo -n` ran in place of its shell on dash and on bash 5.1
  // and later): the container script's real-shell file and the sudo head's, on every Linux entry, right after the container
  // check's verdict and before the logind check, then their verdict, and their row in the leg's summary. Each registers
  // a row for each shell that is there, so a run counts no skipped row as not passed (scripts/ci/vitest-ran.mjs).
  it('then runs the container scripts\' real-shell rows on every Linux entry, right after the container check\'s verdict, retries off, with a report of its own, then its verdict, and its row is in the summary', () => {
    const steps = job.steps
    const ids = steps.map(stepId)
    const at = ids.indexOf('Fail the container check when no test ran, or one did not pass') + 1
    expect(at).toBeGreaterThan(0)
    expect(ids[at]).toBe("Run the container scripts' real-shell rows on this runner's sh family (container script and sudo head)")
    expect(ids[at + 1]).toBe('Fail the container real-shell rows when no test ran, or one did not pass')
    expect(String(steps[at + 2].name)).toMatch(/^Provision a logind that ends/)
    const [runStep, verdict] = [steps[at], steps[at + 1]]
    for (const s of [runStep, verdict]) {
      expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
      for (const m of [entry(job, 'linux-x64'), entry(job, 'linux-arm64')]) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
    }
    const cmd = String(runStep.run).trim()
    // 2.1.3-beta.39 (CON39 PR 4): and the frame a Windows machine's container exec runs in the container's shell, which no other dispatched job reaches.
    expect(cmd).toBe('npx vitest run tests/unit/remote-helper/container-script-sh.test.ts tests/unit/remote-helper/container-exec-head-sh.test.ts tests/unit/remote-helper/windows-container-frame-sh.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-container-real-shell.json"')
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
    expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-container-real-shell.json' })
    expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'container script and sudo head real-shell rows (sh family)' vitest-container-real-shell.json")
    // Each file is a CI-only one (its first line is the quarantine header), and none skips a row on a POSIX system.
    for (const file of ['tests/unit/remote-helper/container-script-sh.test.ts', 'tests/unit/remote-helper/container-exec-head-sh.test.ts', 'tests/unit/remote-helper/windows-container-frame-sh.test.ts']) {
      const text = read(file)
      expect(text.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `), file).toBe(true)
      expect(text, file).not.toMatch(/\bit\.skipIf|\.skip\(|\.todo\(/)
    }
  })

  // 2.1.3-beta.39 (CON39 PR 4, the fix round): the head before a Mac's container exec is run by each login shell the runner has
  // (container-exec-head-sh.test.ts), and a runner has no tcsh by default, which is the shell that reads `$PATH:/` as a modifier:
  // the sshd step installs it (tcsh brings csh with it where its package gives one), before the rows run.
  it('installs tcsh in the provisioning step of every Linux entry, before the container scripts\' real-shell rows, so the login-shell rows for tcsh and csh have a shell to find', () => {
    const ids = job.steps.map(stepId)
    const prov = ids.indexOf('Provision an ephemeral key-auth sshd')
    expect(prov).toBeGreaterThan(-1)
    expect(String(job.steps[prov].run)).toMatch(/apt-get install -y -qq [^\n]*\btcsh\b/)
    expect(prov).toBeLessThan(ids.indexOf("Run the container scripts' real-shell rows on this runner's sh family (container script and sudo head)"))
  })

  // 2.1.3-beta.39 (lane CPC39): the machine step's wrapper and the head of a container exec are each run by every login shell the
  // runner has (machine-step-real-shell.test.ts: sh, dash, bash, ksh, zsh; container-exec-head-sh.test.ts: those and fish, tcsh,
  // csh), and a runner has no zsh, fish or ksh by default: the sshd step installs them with tmux and tcsh, before any of those rows run.
  it('installs zsh, fish and ksh in the provisioning step of every Linux entry, before the real-shell rows that look for them', () => {
    const ids = job.steps.map(stepId)
    const prov = ids.indexOf('Provision an ephemeral key-auth sshd')
    expect(prov).toBeGreaterThan(-1)
    const line = String(job.steps[prov].run).split('\n').find((l) => /apt-get install -y -qq/.test(l)) ?? ''
    for (const shell of ['zsh', 'fish', 'ksh']) expect(line, shell).toMatch(new RegExp(`apt-get install -y -qq [^\\n]*\\b${shell}\\b`))
    for (const after of ["Run the container scripts' real-shell rows on this runner's sh family (container script and sudo head)", "Run the machine step's real-shell rows on this runner's sh family (lane CPC39)"]) {
      expect(ids.indexOf(after), after).toBeGreaterThan(prov)
    }
  })

  // 2.1.3-beta.39 (containers under machines, PR 2): the probes of the session
  // helper inside a container, after the sudo check and its verdict, before the
  // logind check and the upload.
  it('then runs the container check: a running container and a stopped one of its own, its own live file, retries off, its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const prov = step('Provision a running container and a stopped one for the container check')
    const lines = String(prov.run).trim().split('\n').map((l) => l.trim())
    expect(prov.if).toBe('${{ !cancelled() }}')
    expect(lines[0]).toBe('set -euo pipefail')
    expect(lines).toContain("docker run -d --name aicc-e2e-probe alpine:3.20 sh -c 'exec sleep 7200'")
    // The second one is made and never started: the check starts it itself.
    expect(lines).toContain("docker create --name aicc-e2e-cold alpine:3.20 sh -c 'exec sleep 7200'")
    const run = step('Run the container check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-container.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-container.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    expect(run.env?.REMOTE_CONTAINER_RUNNING).toBe('aicc-e2e-probe')
    expect(run.env?.REMOTE_CONTAINER_STOPPED).toBe('aicc-e2e-cold')
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['REMOTE_CONTAINER_RUNNING', 'REMOTE_CONTAINER_STOPPED', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_OUT'])
    const check = step('Fail the container check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-container.json')
    expect(at('Provision a running container and a stopped one')).toBeGreaterThan(at('Fail the sudo check when no test ran'))
    expect(at('Run the container check on the machine')).toBeGreaterThan(at('Provision a running container and a stopped one'))
    expect(at('Fail the container check when no test ran')).toBeGreaterThan(at('Run the container check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the container check when no test ran'))
    const live = read('tests/live/remote-container.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_CONTAINER_RUNNING', 'REMOTE_CONTAINER_STOPPED']) expect(live).toContain(v)
    // The summary lists it beside the others.
    expect(String(step('List the checks the leg ran in its summary').run)).toContain("row 'container check' vitest-container.json")
  })

  // ADR-030 P3 on a clean-up host, its fallback: a machine
  // whose logind ends a login's processes at its end, after the sudo check
  // and its verdict, before the upload.
  it('then runs the logind check: KillUserProcesses=yes read back from logind, linger off, a third sshd whose logins are logind sessions, its own live file, retries off, its own report that must show a pass', () => {
    const at = (start: string) => names().findIndex((n) => n.startsWith(start))
    const prov = step('Provision a logind that ends a login\'s processes at its end')
    const lines = String(prov.run).trim().split('\n').map((l) => l.trim())
    expect(prov.if).toBe('${{ !cancelled() }}')
    expect(lines[0]).toBe('set -euo pipefail')
    // logind: the drop-in, re-read, and read back from logind itself, or the step fails.
    expect(lines).toContain(`printf '[Login]\\nKillUserProcesses=yes\\n' | sudo tee /etc/systemd/logind.conf.d/zz-aicc-logind-e2e.conf >/dev/null`)
    expect(lines).toContain('sudo systemctl kill -s HUP systemd-logind')
    expect(lines).toContain('[ "$(kup)" = \'b true\' ] || { echo "::error::logind did not take KillUserProcesses=yes"; exit 1; }')
    expect(lines).toContain('sudo loginctl disable-linger "$(whoami)"')
    // The sshd: its own port, key sign-in only, and UsePAM yes (the other two keep it off).
    expect(lines).toContain('Port 2224')
    expect(lines).toContain('UsePAM yes')
    expect(lines).toContain('PasswordAuthentication no')
    expect(lines).toContain('KbdInteractiveAuthentication no')
    expect(String(step('Provision an ephemeral key-auth sshd').run)).toContain('UsePAM no')
    expect(String(step('Provision a password sshd beside it').run)).toContain('UsePAM no')
    // A login there is a logind session in a scope of its own, or the step fails.
    expect(lines.some((l) => l.startsWith('case "$cg" in */session-*.scope) ;; *)') && l.includes('exit 1'))).toBe(true)
    const run = step('Run the logind check on the machine')
    const cmd = String(run.run).trim()
    expect(cmd.startsWith('npx vitest run --config vitest.live.config.ts tests/live/remote-logind.live.ts '), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-logind.json"')
    expect(run.if).toBe('${{ !cancelled() }}')
    expect(run.env?.REMOTE_LOGIND_PORT).toBe('2224')
    expect(run.env?.REMOTE_HELPER_BIN).toBe(BIN)
    expect(run.env?.REMOTE_HELPER_MANIFEST).toBe(DEV_MANIFEST)
    // The real Claude Code the job installed, for the Claude Code tab there.
    expect(run.env?.REMOTE_LOGIND_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    expect(Object.keys(run.env ?? {}).sort()).toEqual(['REMOTE_HELPER_BIN', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_MANIFEST', 'REMOTE_HELPER_OUT', 'REMOTE_LOGIND_CLAUDE', 'REMOTE_LOGIND_PORT'])
    const check = step('Fail the logind check when no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-logind.json')
    expect(at('Provision a logind that ends')).toBeGreaterThan(at('Fail the sudo check when no test ran'))
    expect(at('Run the logind check on the machine')).toBeGreaterThan(at('Provision a logind that ends'))
    expect(at('Fail the logind check when no test ran')).toBeGreaterThan(at('Run the logind check on the machine'))
    expect(at('Upload the two programs')).toBeGreaterThan(at('Fail the logind check when no test ran'))
    const live = read('tests/live/remote-logind.live.ts')
    for (const v of ['REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_BIN', 'REMOTE_HELPER_MANIFEST', 'REMOTE_LOGIND_PORT', 'REMOTE_LOGIND_CLAUDE']) expect(live).toContain(v)
    // The Claude Code tab by the app's own launch, held by the anchor, its next start by the conversation's id.
    expect(live).toContain('remoteLaunchOf(claudeRemoteLaunch, m, ')
    expect(live).toContain('kind: \'away\', anchored: true, signals: claudeSignals')
    expect(live).toContain('claudeRemoteConversation(e.payload)')
    expect(live).toContain('.toEqual([\'--resume\', conversation])')
    // The app's own Terminal only tab and the route's own decision, never a copy of them; the one-shot hold as the app's own script.
    expect(live).toContain('plainTerminalLaunchOf(id, ')
    expect(live).toContain('routeSshTab({ platform: \'win32\'')
    expect(live).toContain('runScript(runner, target, \'hold\', ')
    expect(live).toContain('checkTarget(target.host, ')
  })

  it('fails the job when no test ran or one did not pass, even after a red check step', () => {
    const check = step('Fail a run in which no test ran')
    expect(String(check.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(check.if).toBe('${{ !cancelled() }}')
    expect(check.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest.json')
    expect(judge({ numTotalTests: 0, numPassedTests: 0, numFailedTests: 0 }).ok).toBe(false)
    expect(judge({ numTotalTests: 6, numPassedTests: 5, numFailedTests: 1 }).ok).toBe(false)
    expect(judge({ numTotalTests: 2, numPassedTests: 2, numFailedTests: 0, testResults: [{ assertionResults: [{ retryCount: 1 }] }] }).ok).toBe(false)
    expect(judge({ numTotalTests: 6, numPassedTests: 6, numFailedTests: 0 }).ok).toBe(true)
  })

  it('uploads the two programs, the manifest and the readings even when a step failed, each leg under its own name', () => {
    const upload = step('Upload the two programs, the manifest and the readings')
    expect(String(upload.uses)).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('remote-helper-e2e-${{ matrix.leg }}')
    expect(String(upload.with?.path)).toContain('helper/target/remote-helper-e2e')
    expect(String(upload.with?.path)).toContain('${{ runner.temp }}/remote-helper-e2e')
    // 2.1.3-beta.37 (lane STALLDIAG): the readings of a start whose Escape press did not answer, from the app check's Playwright folder, and nothing else of it (pinned below).
    expect(String(upload.with?.path).split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['helper/target/remote-helper-e2e', '${{ runner.temp }}/remote-helper-e2e', 'test-results/**/launch-stall-*.json'])
  })

  // Plan section 5.7's acceptance (step L5.10): each leg's summary lists the
  // checks it ran, with each verdict as its report reads, and a check with
  // no report says it has none (it did not run, or ended before writing
  // one); on the macOS job also each check an entry, or every Mac entry,
  // does not run, with its reason.
  it('lists, in each leg\'s job summary, every check its job runs with its verdict, and says when one did not run', () => {
    for (const [j, stepNames, mac_] of [[job, names(), false], [mac, macNames(), true]] as const) {
      const s = j.steps.find((x) => x.name === 'List the checks the leg ran in its summary')
      expect(s, mac_ ? 'macOS job' : 'Linux job').toBeDefined()
      expect(s?.if).toBe('always()')
      expect(stepNames.indexOf('List the checks the leg ran in its summary')).toBe(stepNames.length - 2)
      expect(stepNames[stepNames.length - 1]).toBe('Upload the two programs, the manifest and the readings')
      expect(s?.env).toEqual({ OUT: '${{ runner.temp }}/remote-helper-e2e', LEG: '${{ matrix.leg }}' })
      const lines = String(s?.run).split('\n')
      // It never fails the leg itself, and writes to the job summary and the log.
      expect(lines[0]).toBe('set +e')
      expect(lines).toContain('  if [ ! -f "$OUT/$2" ]; then echo "- $1: no report (not run, or it ended before its report was written)"; return; fi')
      expect(lines).toContain('  said=$(node scripts/ci/vitest-ran.mjs "$OUT/$2" 2>&1); got=$?')
      expect(lines).toContain('} | tee -a "$GITHUB_STEP_SUMMARY"')
      // Every report a vitest step of the job writes has its row, and every row is one of them.
      const reports = j.steps.map((x) => /--outputFile\.json="\$REMOTE_HELPER_OUT\/([^"]+)"/.exec(String(x.run ?? ''))?.[1]).filter((x): x is string => !!x)
      const rows = [...String(s?.run).matchAll(/\brow '[^']+' ([\w.-]+)/g)].map((m) => m[1])
      expect(rows.length).toBeGreaterThan(0)
      expect([...rows].sort()).toEqual([...reports].sort())
    }
    // The macOS job names what an entry does not run, and what no Mac entry runs, with each reason.
    const macRun = String(mac.steps.find((x) => x.name === 'List the checks the leg ran in its summary')?.run)
    expect(macRun).toContain("if [ \"$LEG\" = macos-arm64 ]; then row 'keychain readings' vitest-keychain.json; else echo '- keychain readings: not on this entry (the macos-arm64 entry only)'; fi")
    expect(macRun).toContain("if [ \"$LEG\" = macos-arm64 ]; then row 'restart check' vitest-restart.json; else echo '- restart check: not on this entry")
    // Plan 2.1.3-beta.30, step L7.9: the password check runs on the macos-arm64 entry (the app's askpass is built for macOS, step L4.1), so no Mac entry names it as not run.
    expect(macRun).toContain("if [ \"$LEG\" = macos-arm64 ]; then row 'password check' vitest-password.json; else echo '- password check: not on this entry (the macos-arm64 entry only)'; fi")
    expect(macRun).not.toMatch(/the password check \(/)
    expect(macRun).not.toContain('not built for macOS')
    for (const c of ['the review check', 'the sudo and container check', 'the logind check', 'the no-CLI check']) expect(macRun, c).toMatch(new RegExp(`${c} \\([^)]+\\)`))
    // Lane MACP41 stage 3: the paste check runs on the macos-arm64 entry (its row), and the Intel entry names why it does not (no real assistant is installed there).
    expect(macRun).toContain("if [ \"$LEG\" = macos-arm64 ]; then row 'paste check (real Claude Code and Codex; Alt+V, Snap, a cut link, two tabs at once, an account with no desktop)' vitest-paste.json; else echo '- paste check: not on this entry (the macos-arm64 entry only: this Intel entry installs no real assistant")
    expect(macRun).not.toMatch(/the paste check \(its stand-in is Linux only\)/)
  })

  it('has a job timeout, which no step raises', () => {
    // 40 (was 30), for the restart check's real Claude Code starts.
    expect(job['timeout-minutes']).toBe(40)
    for (const s of job.steps) expect((s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name)).toBeUndefined()
  })
})

// 2.1.3-beta.29 (plan section 5.7, step L5.6): the
// Mac host legs, a job of their own, and its first part: zsh, the sshd
// cascade (fact F5), and on the macos-arm64 entry the two CLIs (fact F7) and
// the keychain readings of plan section 5.9 (fact F9).
const mac = ci.jobs['remote-helper-e2e-macos']
const macStep = (start: string): Step => {
  const s = mac.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step of the macOS job named "${start}..."`).toBeDefined()
  return s as Step
}
const macNames = () => mac.steps.map((s) => String(s.name ?? s.uses))
const macAt = (start: string) => macNames().findIndex((n) => n.startsWith(start))
const macLegs = (): Entry[] => mac.strategy?.matrix?.include ?? []
const KEYCHAIN = 'tests/live/remote-keychain.live.ts'
/** The folder check, on a Mac host only (plan decision D13, fact F11; step L5.8). */
const MAC_FOLDER = 'tests/live/remote-mac-folder.live.ts'
/** The restart check, on the Linux job and the macOS job's macos-arm64 entry (plan step L5.9). */
const RESTART = 'tests/live/remote-restart.live.ts'
const ARM64 = "${{ matrix.leg == 'macos-arm64' }}"
const ARM64_UNLESS_CANCELLED = "${{ !cancelled() && matrix.leg == 'macos-arm64' }}"
const ARM64_ALWAYS = "${{ always() && matrix.leg == 'macos-arm64' }}"
/** The job's Intel entry (plan step L5.10, fact F4), for what runs on macos-arm64 only. */
const OTHER: Entry = { leg: 'macos-x64', runner: 'macos-15-intel', target: 'x86_64-apple-darwin', helper_dir: 'helper-darwin-x64', row: 'darwin-x64', arch: 'x86_64', sshd_prefix: '' }

describe('ci.yml: the Remote helper e2e macOS job, its first part (plan section 5.7, step L5.6)', () => {
  it('starts exactly when the Linux job does, on a dispatch that names it, and is none of the required checks, needed by no job, nor in release.yml or the release gate', () => {
    expect(mac, 'ci.yml has no `remote-helper-e2e-macos` job').toBeDefined()
    expect(mac.if).toBe(job.if)
    for (const action of ci.on.pull_request.types) expect(evalIf(mac.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(mac.if, push())).toBe(false)
    expect(evalIf(mac.if, dispatch({ remote_helper_e2e: true }))).toBe(true)
    expect(evalIf(mac.if, dispatch({ remote_helper_e2e: false }))).toBe(false)
    expect(evalIf(mac.if, dispatch({ helper: true }))).toBe(false)
    expect(String(mac.name)).toBe('Remote helper e2e (${{ matrix.leg }})')
    expect(mac['runs-on']).toBe('${{ matrix.runner }}')
    expect(mac.strategy?.['fail-fast']).toBe(false)
    expect(Object.keys(mac.strategy?.matrix ?? {})).toEqual(['include'])
    for (const e of macLegs()) {
      const leg = String(mac.name).replace('${{ matrix.leg }}', e.leg)
      expect(REQUIRED_CHECKS).not.toContain(leg)
      expect(leg.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(leg)).toBe(false)
    }
    expect(mac.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('remote-helper-e2e-macos'))).toBe(false)
    expect(mac['continue-on-error']).toBeUndefined()
    // Placed directly after the Linux job (plan section 7.5); the Windows job comes next (plan 2.1.3-beta.30, step L7.2), then the Helper job.
    const ids = Object.keys(ci.jobs)
    expect(ids.indexOf('remote-helper-e2e-macos')).toBe(ids.indexOf('remote-helper-e2e') + 1)
    expect(ids.indexOf('remote-helper-e2e-windows')).toBe(ids.indexOf('remote-helper-e2e-macos') + 1)
    expect(ids.indexOf('helper')).toBe(ids.indexOf('remote-helper-e2e-windows') + 1)
    expect(mac['timeout-minutes']).toBe(40)
    // No step raises it. One step has a shorter limit of its own (2.1.3-beta.33, lane CIX): the macos-x64 entry's tmux build, so a slow build fails fast instead of eating the job.
    const limited = mac.steps.filter((s) => (s as { 'timeout-minutes'?: unknown })['timeout-minutes'] !== undefined)
    expect(limited.map((s) => s.name)).toEqual(['Build tmux from its pinned release on a cache miss (macos-x64 entry)'])
    expect((limited[0] as { 'timeout-minutes'?: unknown })['timeout-minutes']).toBe(10)
  })

  it('names, in each entry, a Mac runner, a Darwin target, the dev folder of its row of the helper table, that row, the host\'s own answer and the sshd prefix', () => {
    expect(macLegs().map((e) => e.leg)).toEqual(['macos-arm64', 'macos-x64'])
    expect(macLegs()[0]).toEqual({ leg: 'macos-arm64', runner: 'macos-latest', target: 'aarch64-apple-darwin', helper_dir: 'helper-darwin-arm64', row: 'darwin-arm64', arch: 'arm64', sshd_prefix: '' })
    // Plan step L5.10: GitHub's Intel runner, so the entry runs natively, with no sshd prefix (fact F4; the Rosetta route of fact F13 is not taken).
    expect(macLegs()[1]).toEqual(OTHER)
    expect(OTHER.runner).toBe('macos-15-intel')
    expect(macLegs().map((e) => e.sshd_prefix)).toEqual(['', ''])
    expect(new Set(macLegs().map((e) => e.row)).size).toBe(macLegs().length)
    for (const e of macLegs()) {
      expect(Object.keys(e).sort(), JSON.stringify(e)).toEqual(['arch', 'helper_dir', 'leg', 'row', 'runner', 'sshd_prefix', 'target'])
      const row = hostHelperRowById(e.row)
      expect(row, `${e.leg}: ${e.row} is not a row of the helper table`).not.toBeNull()
      expect(row?.os, e.leg).toBe('Darwin')
      expect(row?.arches, e.leg).toContain(e.arch)
      expect(e.runner, e.leg).toMatch(/^macos-/)
      expect(e.target, e.leg).toMatch(/^[a-z0-9_]+-apple-darwin$/)
      expect(BIN.replace('${{ matrix.helper_dir }}', e.helper_dir), e.leg).toBe(row?.dev)
    }
    expect(mac.env).toEqual({ REMOTE_HELPER_ROW: '${{ matrix.row }}', REMOTE_HELPER_ARCH: '${{ matrix.arch }}', REMOTE_HELPER_TARGET: '${{ matrix.target }}', REMOTE_HELPER_RC_FILE: '~/.zshrc' })
  })

  it('only reads: read permissions, no secret, a checkout that leaves no token, actions pinned by commit, no expression in a shell line', () => {
    expect(mac.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(mac)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = mac.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    // GitHub's own actions only (the cache's restore and save halves included), each pinned by commit.
    for (const u of mac.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+(\/(restore|save))?@[0-9a-f]{40}$/)
    for (const s of mac.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    expect(JSON.stringify(mac.env ?? {})).not.toContain('runner.')
  })

  it('gives the account zsh as its login shell, then tries the sshd with UsePAM yes, then no, then the system\'s Remote Login, on the loopback with key sign-in only, and records the kind that answered (fact F5)', () => {
    expect(macAt('Give the account zsh as its login shell')).toBeGreaterThan(macAt('Install dependencies'))
    expect(macAt('Provision an ephemeral key-auth sshd')).toBeGreaterThan(macAt('Give the account zsh as its login shell'))
    expect(macNames()[macAt('Provision an ephemeral key-auth sshd') + 1]).toBe('Write the hosts file (no secret)')
    const zsh = String(macStep('Give the account zsh as its login shell').run)
    expect(zsh).toContain('sudo dscl . -create "/Users/$me" UserShell /bin/zsh')
    expect(zsh).toContain('>> "$HOME/.zprofile"')
    expect(zsh).toContain('>> "$HOME/.zshrc"')
    const sshd = macStep('Provision an ephemeral key-auth sshd')
    expect((sshd as { id?: string }).id).toBe('sshd')
    expect(sshd.env?.SSHD_PREFIX).toBe('${{ matrix.sshd_prefix }}')
    const run = String(sshd.run)
    const lines = run.split('\n').map((l) => l.trim())
    // The cascade, in its order, each kind named.
    expect(lines.indexOf("if try_sshd yes; then kind='sshd, UsePAM yes'; port=2222")).toBeGreaterThan(0)
    expect(lines.indexOf("elif try_sshd no; then kind='sshd, UsePAM no'; port=2222")).toBe(lines.indexOf("if try_sshd yes; then kind='sshd, UsePAM yes'; port=2222") + 1)
    expect(lines.indexOf("elif remote_login; then kind='Remote Login (the system sshd)'; port=22")).toBe(lines.indexOf("elif try_sshd no; then kind='sshd, UsePAM no'; port=2222") + 1)
    // Started with the entry's prefix in front, on the loopback, with key sign-in only.
    expect(run).toContain('sudo $SSHD_PREFIX /usr/sbin/sshd -f "$D/sshd_config"')
    expect(run).toContain('"ListenAddress 127.0.0.1"')
    expect(run.match(/"PasswordAuthentication no"/g)).toHaveLength(2)
    expect(run.match(/"KbdInteractiveAuthentication no"/g)).toHaveLength(2)
    // The kind, the session's manager and what an exec and an interactive login shell see, kept.
    expect(run).toContain('echo "kind=$kind" >> "$GITHUB_OUTPUT"')
    expect(run).toContain('echo "port=$port" >> "$GITHUB_OUTPUT"')
    expect(run).toContain("manager=$(s 'launchctl managername' 2>&1 | tail -n 1)")
    expect(run).toContain('tee "$OUT/sshd-session.txt"')
    expect(run).toContain('[ "$il_sees" = "from-rc node" ]')
    const hosts = macStep('Write the hosts file (no secret)')
    expect(hosts.env?.PORT).toBe('${{ steps.sshd.outputs.port }}')
  })

  it('on the macos-arm64 entry only, installs the two CLIs into their own prefixes as the Linux job does', () => {
    for (const name of ['Resolve this runner\'s Claude Code package', 'Install Claude Code 2.1.332 into its own prefix', 'Locate the installed Claude Code', 'Install Codex 0.157.1 into its own prefix']) {
      const s = macStep(name)
      expect(s.if, name).toBe(ARM64)
      for (const e of macLegs()) expect(evalIf(s.if, { matrix: e }), `${e.leg}: ${name}`).toBe(e.leg === 'macos-arm64')
      expect(evalIf(s.if, { matrix: OTHER }), name).toBe(false)
      expect(s.run, name).toBe(step(name).run)
      expect(s.env, name).toEqual(step(name).env)
      expect(macAt(name), name).toBeGreaterThan(macAt('Write the hosts file (no secret)'))
    }
  })

  it('makes the throwaway keychain on the macos-arm64 entry only, its password made in the step, masked, and given to security on standard input only', () => {
    const make = macStep('Make the keychain readings\' throwaway keychain and made-up values')
    expect(make.if).toBe(ARM64)
    expect(evalIf(make.if, { matrix: OTHER })).toBe(false)
    expect(make.env).toEqual({ K: '${{ runner.temp }}/aicc-keychain' })
    expect(macAt('Make the keychain readings')).toBeGreaterThan(macAt('Install Codex 0.157.1 into its own prefix'))
    const run = String(make.run)
    const lines = run.split('\n').map((l) => l.trim())
    expect(lines).toContain('umask 077')
    // Each value made here and masked before anything prints; random hex, none shaped like a key.
    for (const v of ['pw', 'env_key', 'file_token', 'keychain_token', 'refresh']) expect(lines).toContain(`${v}=$(openssl rand -hex 24); echo "::add-mask::$${v}"`)
    // The password reaches security on standard input only: `security -i`, never a command line.
    expect(lines).toContain('printf \'create-keychain -p "%s" "%s"\\n\' "$pw" "$K/readings.keychain-db" | security -i >/dev/null 2>&1')
    expect(run).not.toMatch(/(^|[;&|(]\s*)security\s+(create|unlock)-keychain\s+-p/m)
    for (const l of lines.filter((x) => x.includes('$pw'))) expect(l, l).toMatch(/^(pw=\$\(openssl rand -hex 24\); echo "::add-mask::\$pw"|printf .*\| security -i >\/dev\/null 2>&1|printf '\{ "password".*> "\$K\/values\.json")$/)
    // The search list kept for the clean-up, the keychain added to it, and left locked.
    expect(lines).toContain('security list-keychains -d user > "$K/search-list.before"')
    expect(lines).toContain('security list-keychains -d user -s "$K/readings.keychain-db" ${list[@]+"${list[@]}"}')
    expect(lines).toContain('security lock-keychain "$K/readings.keychain-db"')
  })

  it('takes the keychain readings on the macos-arm64 entry only: its own live file, retries off, the installed CLI, its own report that must show a pass', () => {
    const run = macStep('Take the keychain readings K0 to K5')
    expect(run.if).toBe(ARM64)
    expect(evalIf(run.if, { matrix: OTHER })).toBe(false)
    const cmd = String(run.run).trim()
    expect(cmd.startsWith(`npx vitest run --config vitest.live.config.ts ${KEYCHAIN} `), cmd).toBe(true)
    expect(cmd.split(/\s+/)).toContain('--retry=0')
    expect(cmd.match(/--retry\b/g)).toHaveLength(1)
    expect(cmd).not.toMatch(/--passWithNoTests|\|\||continue-on-error/)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-keychain.json"')
    expect(run.env).toEqual({
      REMOTE_HELPER_HOSTS: '${{ runner.temp }}/remote-helper-e2e/hosts.json',
      REMOTE_KEYCHAIN_CLI: '${{ steps.claudebin.outputs.bin }}',
      REMOTE_KEYCHAIN_SERVICE: 'Claude Code-credentials',
      REMOTE_KEYCHAIN_DIR: '${{ runner.temp }}/aicc-keychain',
      REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e',
    })
    expect(macAt('Take the keychain readings')).toBe(macAt('Make the keychain readings') + 1)
    const verdict = macStep('Fail the keychain readings when no test ran, or one did not pass')
    expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    expect(verdict.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(verdict.env?.REPORT).toBe('${{ runner.temp }}/remote-helper-e2e/vitest-keychain.json')
    expect(macAt('Fail the keychain readings')).toBe(macAt('Take the keychain readings') + 1)
  })

  it('reads K6 on the macos-arm64 entry only, from a home of the run\'s own, its made-up key masked and on standard input, every other address sent to a dead port', () => {
    const k6 = macStep('Read K6')
    expect(k6.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(evalIf(k6.if, { matrix: OTHER })).toBe(false)
    const lines = String(k6.run).split('\n').map((l) => l.trim())
    expect(lines).toContain('key=$(openssl rand -hex 24); echo "::add-mask::$key"')
    expect(lines).toContain('login=0; login_said=$(printf \'%s\\n\' "$key" | s "$run login --with-api-key" 2>&1) || login=$?')
    expect(lines.filter((l) => l.includes('$key') && !l.includes('sed "s/$key/<made-up key>/g')).length).toBe(2)
    expect(lines).toContain("guard='HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost'")
    expect(lines).toContain('trap \'rm -rf -- "${H:?}"\' EXIT')
    // What the CLI said is kept only through scrub, which takes out the whole key and the part of it the CLI prints (its first 8 and last 5 characters with stars between): GitHub masks the whole key only.
    expect(lines).toContain('scrub() { sed "s/$key/<made-up key>/g; s/[0-9a-f]\\{8\\}\\*\\*\\*[0-9a-f]\\{5\\}/<made-up key>/g; s/^/  /"; }')
    expect(lines).toContain('printf \'%s\\n\' "$login_said" | scrub')
    expect(lines).toContain('printf \'%s\\n\' "$said" | scrub')
    expect(lines.filter((l) => /\$(login_said|said)\b/.test(l) && !/\| scrub$/.test(l) && !/^(login|status)=0; (login_said|said)=/.test(l))).toEqual([])
    expect(String(k6.run)).toContain('tee "$OUT/keychain-k6.txt"')
  })

  it('deletes the throwaway keychain and puts the search list back whatever happened, on the macos-arm64 entry, and the upload comes last', () => {
    const clean = macStep('Delete the throwaway keychain and put the search list back')
    expect(clean.if).toBe(ARM64_ALWAYS)
    expect(evalIf(clean.if, { matrix: macLegs()[0] })).toBe(true)
    expect(evalIf(clean.if, { matrix: OTHER })).toBe(false)
    expect(clean.env).toEqual({ K: '${{ runner.temp }}/aicc-keychain' })
    const run = String(clean.run)
    expect(run).toContain('security list-keychains -d user -s ${list[@]+"${list[@]}"}')
    expect(run).toContain('security delete-keychain "$K/readings.keychain-db"')
    expect(run).toContain('rm -rf -- "${K:?}"')
    // The runner starts bash with -e on: this step turns it off first, so a line that fails cannot stop it before the keychain is deleted.
    expect(run.split('\n')[0]).toBe('set +e -uo pipefail')
    // After every step that reads the keychain, before the upload.
    for (const n of ['Take the keychain readings', 'Fail the keychain readings', 'Read K6']) expect(macAt('Delete the throwaway keychain'), n).toBeGreaterThan(macAt(n))
    const upload = macStep('Upload the two programs, the manifest and the readings')
    expect(macAt('Upload the two programs')).toBe(macNames().length - 1)
    expect(macAt('List the checks the leg ran in its summary')).toBe(macNames().length - 2)
    expect(macAt('Upload the two programs')).toBeGreaterThan(macAt('Delete the throwaway keychain'))
    expect(String(upload.uses)).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('remote-helper-e2e-${{ matrix.leg }}')
    // As the Linux job uploads them (plan step L5.8): the two programs, the manifest and the readings, never the keychain's folder and its values.
    expect(upload.with).toEqual(step('Upload the two programs, the manifest and the readings').with)
    expect(String(upload.with?.path)).not.toContain('aicc-keychain')
  })

  it('runs no check a Mac host is not given here (each named in the job\'s comment)', () => {
    const all = JSON.stringify(mac.steps)
    // The password check is given to the macos-arm64 entry from plan 2.1.3-beta.30, step L7.9 (its pins below).
    for (const f of ['remote-review', 'remote-sudo', 'remote-logind', 'remote-no-cli']) expect(all, f).not.toContain(`tests/live/${f}.live.ts`)
    // Lane MACP41 stage 3: the paste check is given to the macos-arm64 entry (the one with real assistants); its pins are below.
    expect(all).toContain('tests/live/remote-paste.live.ts')
    expect(read('.github/workflows/ci.yml')).not.toContain('askpass is not built for macOS')
  })

  it('the keychain readings\' live file: the decision lines fixed in it, the made-up values kept out of every reading, every other address sent to a dead port, and the assistants never named in it', () => {
    const live = read(KEYCHAIN)
    for (const k of ['REMOTE_HELPER_HOSTS', 'REMOTE_KEYCHAIN_CLI', 'REMOTE_KEYCHAIN_SERVICE', 'REMOTE_KEYCHAIN_DIR']) expect(live, k).toContain(`need('${k}')`)
    expect(live).toContain("const F9_LINES = ['FILE', 'KEYCHAIN AFTER UNLOCK', 'FILE and KEYCHAIN AFTER UNLOCK', 'NEITHER', 'NOT RUN'] as const")
    expect(live).toContain("if (!carried('K0', 'env-key')) return 'NOT RUN'")
    expect(live).toContain("const afterUnlock = asNamed && carried('K2', 'keychain-token') && !carried('K3', 'keychain-token')")
    expect(live).toContain("if (!asNamed || (!asked('K1') && !asked('K2') && !asked('K3'))) return 'NOT RUN'")
    // K2 and K3 count only as named: the session read the keychain unlocked in K2 (exit 0) and locked in K3 (not 0), and each test asserts it.
    expect(live).toContain("const asNamed = r.K2?.lines['KEYCHAIN-INFO-EXIT'] === '0' && /^[1-9][0-9]*$/.test(r.K3?.lines['KEYCHAIN-INFO-EXIT'] ?? '')")
    expect(live).toContain("expect(r.lines['KEYCHAIN-INFO-EXIT'], 'K2: the keychain read unlocked in its session').toBe('0')")
    expect(live).toContain("expect(r.lines['KEYCHAIN-INFO-EXIT'], 'K3: the keychain read locked in its session').toMatch(/^[1-9][0-9]*$/)")
    expect(live).toContain("const DEAD = 'http://127.0.0.1:9'")
    expect(live).toContain('`export HTTPS_PROXY=${DEAD} HTTP_PROXY=${DEAD} ALL_PROXY=${DEAD} https_proxy=${DEAD} http_proxy=${DEAD} all_proxy=${DEAD} NO_PROXY=${NO_PROXY} no_proxy=${NO_PROXY}`')
    expect(live).toContain('fs.writeFileSync(path.join(OUT, \'keychain-readings.json\'), `${scrub(JSON.stringify(')
    // The keychain's password and the item's text reach security on standard input only.
    expect(live).not.toMatch(/security (create|unlock)-keychain -p/)
    expect(live).not.toMatch(/add-generic-password[^\n]*-w/)
    expect(live).toContain("if (target.host !== '127.0.0.1')")
    expect(live).not.toMatch(/claude code/i)
    expect(live).not.toMatch(/codex/i)
  })
})

// 2.1.3-beta.29 (plan section 5.7, step L5.8): the
// macOS job's second part, on every entry: the helper and the fake CLI built
// for the entry's target and signed ad hoc, the manifest, tmux, the fake CLI
// as `claude` on the login PATH, the device check and the folder check.
// 2.1.3-beta.33 (lane CIX): tmux from Homebrew's bottle on macos-arm64 only;
// Homebrew has no Intel Mac bottles for tmux's chain any more, so macos-x64
// builds the tmux release Homebrew ships from pinned source and keeps it in the cache.
const TMUX_BREW = 'Install tmux from Homebrew (macos-arm64 entry)'
const TMUX_X64 = [
  'Restore the tmux build from the cache (macos-x64 entry)',
  'Build tmux from its pinned release on a cache miss (macos-x64 entry)',
  'Save the tmux build to the cache (macos-x64 entry)',
  'Put the tmux build on the login PATH (macos-x64 entry)',
]
const TMUX_STEPS = [TMUX_BREW, ...TMUX_X64]
const X64_UNLESS_CANCELLED = "${{ !cancelled() && matrix.leg == 'macos-x64' }}"
const SECOND_PART = [
  'Install the pinned Rust toolchain and the entry\'s target',
  'Build the helper and the fake CLI for the entry\'s target, signed ad hoc',
  'Write the helper\'s manifest as for the installer',
  ...TMUX_STEPS,
  'Give the account\'s login PATH a claude (the fake CLI) and the stand-in Codex',
  'Run the remote helper device check',
  'Fail a run in which no test ran, or one did not pass',
  'Run the folder check on the machine (an extended attribute on ~/.aicc, and an access list it hides)',
  'Fail the folder check when no test ran, or one did not pass',
]

describe('ci.yml: the Remote helper e2e macOS job, its second part (plan section 5.7, step L5.8)', () => {
  it('runs on every entry whenever the job was not cancelled, in its order, after the keychain\'s clean-up and before the restart check and the upload', () => {
    const at = SECOND_PART.map((n) => macNames().indexOf(n))
    expect(at.every((i) => i >= 0), JSON.stringify(macNames())).toBe(true)
    expect(at).toEqual(SECOND_PART.map((_, k) => macAt('Delete the throwaway keychain') + 1 + k))
    expect(macAt('Run the restart check on the machine')).toBe(at[at.length - 1] + 1)
    // The tmux steps run on one entry each (their conditions are pinned below); every other step on every entry.
    for (const n of SECOND_PART.filter((x) => !TMUX_STEPS.includes(x))) {
      const s = macStep(n)
      expect(s.if, n).toBe('${{ !cancelled() }}')
      for (const e of [...macLegs(), OTHER]) expect(evalIf(s.if, { matrix: e }), `${e.leg}: ${n}`).toBe(true)
    }
  })

  // The toolchain and the target come over the network: one failed download does not fail the entry.
  it('tries the download of the toolchain and the target up to three times, and fails after the third', () => {
    const run = String(macStep('Install the pinned Rust toolchain and the entry\'s target').run)
    expect(run.trim().split('\n').map((l) => l.trim())).toEqual([
      'for attempt in 1 2 3; do',
      '{ rustup show active-toolchain || rustup toolchain install; } && rustup target add "$TARGET" && break',
      '[ "$attempt" = 3 ] && exit 1',
      'sleep 15',
      'done',
      'rustc --version',
    ])
  })

  it('builds the helper and the fake CLI for the entry\'s target with the lock file, each signed ad hoc as the Helper job\'s macOS build signs its helper, and keeps the signature\'s reading', () => {
    const toolchain = macStep('Install the pinned Rust toolchain and the entry\'s target')
    expect(toolchain['working-directory']).toBe('helper')
    expect(toolchain.env).toEqual({ TARGET: '${{ matrix.target }}' })
    const build = macStep('Build the helper and the fake CLI for the entry\'s target, signed ad hoc')
    expect(build['working-directory']).toBe('helper')
    expect(build.env).toEqual({ TARGET: '${{ matrix.target }}', HELPER_DIR: '${{ matrix.helper_dir }}', OUT: '${{ runner.temp }}/remote-helper-e2e' })
    const lines = String(build.run).trim().split('\n').map((l) => l.trim())
    expect(lines[0]).toBe('set -euo pipefail')
    expect(lines).toContain('cargo build --locked --release --target "$TARGET" --bin aicc-helper --bin aicc-fake-cli')
    for (const file of ['"target/$HELPER_DIR/aicc-helper"', 'target/remote-helper-e2e/aicc-fake-cli']) {
      expect(lines, file).toContain(`codesign --force --sign - ${file}`)
      expect(lines, file).toContain(`codesign --verify --strict ${file}`)
    }
    expect(lines).toContain('codesign -dv "target/$HELPER_DIR/aicc-helper" 2>&1 | tee "$OUT/helper-codesign.txt"')
    // For each entry (and the Intel one to come), the build and the signing are the Helper job's macOS build of that target, into the same dev folder.
    const darwin = ci.jobs['helper-darwin'].steps.map((s) => String(s.run ?? ''))
    for (const e of [...macLegs(), OTHER]) {
      const own = [`cargo build --locked --release --target ${e.target} --bin aicc-helper`, `cp target/${e.target}/release/aicc-helper target/${e.helper_dir}/`, `codesign --force --sign - target/${e.helper_dir}/aicc-helper`]
      expect(forLeg(String(build.run), e), e.leg).toContain(`${own[0]} --bin aicc-fake-cli`)
      for (const l of own.slice(1)) expect(forLeg(String(build.run), e), e.leg).toContain(l)
      expect(forLeg(String(toolchain.run), e), e.leg).toContain(`rustup target add ${e.target}`)
      expect(darwin.some((r) => own.every((l) => r.includes(l))), `the Helper job's macOS build does not build ${e.target} into target/${e.helper_dir}`).toBe(true)
      expect(BIN.replace('${{ matrix.helper_dir }}', e.helper_dir), e.leg).toBe(hostHelperRowById(e.row)?.dev)
    }
  })

  it('gets tmux on every entry by exactly one route: Homebrew\'s bottle on macos-arm64; on macos-x64 the cached build, built and saved on a cache miss only, then put on the login PATH (lane CIX)', () => {
    const ctx = (e: Entry, hit: string, built: string): GhaContext => ({ matrix: e, steps: { 'tmux-cache': { outputs: { 'cache-hit': hit } }, 'tmux-build': { outcome: built } } })
    const [brew, restore, build, save, put] = TMUX_STEPS.map((n) => macStep(n))
    expect(brew.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(restore.if).toBe(X64_UNLESS_CANCELLED)
    expect(put.if).toBe(X64_UNLESS_CANCELLED)
    expect(build.if).toBe("${{ !cancelled() && matrix.leg == 'macos-x64' && steps.tmux-cache.outputs.cache-hit != 'true' }}")
    expect(save.if).toBe("${{ !cancelled() && matrix.leg == 'macos-x64' && steps.tmux-build.outcome == 'success' }}")
    expect((restore as { id?: string }).id).toBe('tmux-cache')
    expect((build as { id?: string }).id).toBe('tmux-build')
    for (const e of [...macLegs(), OTHER]) {
      for (const hit of ['true', 'false', '']) {
        // One route per entry, hit or miss: never both, never neither.
        expect([brew, put].filter((s) => evalIf(s.if, ctx(e, hit, 'skipped'))).length, `${e.leg} ${hit}`).toBe(1)
        expect(evalIf(restore.if, ctx(e, hit, 'skipped')), `${e.leg} ${hit}`).toBe(e.leg === 'macos-x64')
        // Built only on the Intel entry, and only when the cache had no exact hit.
        expect(evalIf(build.if, ctx(e, hit, '')), `${e.leg} ${hit}`).toBe(e.leg === 'macos-x64' && hit !== 'true')
      }
      // Saved only after a build that succeeded: never after a failed, timed-out or skipped one.
      for (const outcome of ['success', 'failure', 'cancelled', 'skipped']) expect(evalIf(save.if, ctx(e, 'false', outcome)), `${e.leg} ${outcome}`).toBe(e.leg === 'macos-x64' && outcome === 'success')
    }
    expect(evalIf(brew.if, { matrix: OTHER })).toBe(false)
    expect(brew.env).toEqual({ HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_INSTALL_CLEANUP: '1' })
    expect(String(brew.run).split('\n').map((l) => l.trim())).toContain('brew install tmux')
    // No step of the job installs tmux from Homebrew on the Intel entry, where it builds openssl and ncurses from source.
    for (const s of mac.steps.filter((x) => /brew install/.test(String(x.run ?? '')))) expect(evalIf(s.if, { matrix: OTHER }), String(s.name)).toBe(false)
  })

  it('on macos-x64 builds the tmux release Homebrew ships from source checked against pinned SHA-256s, stops after 10 minutes, keeps the program and its jemalloc, needing nothing else, in the cache under a key that names every version, and fails with its own message when there is none (lane CIX)', () => {
    const [, restore, build, save, put] = TMUX_STEPS.map((n) => macStep(n))
    const CACHE = 'actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9'
    expect(String(restore.uses)).toBe(CACHE.replace('@', '/restore@'))
    expect(String(save.uses)).toBe(CACHE.replace('@', '/save@'))
    // The restore step takes exactly a path and a key: a lookup-only or a fail-on-cache-miss option would change what a hit does.
    expect(Object.keys(restore.with ?? {})).toEqual(['path', 'key'])
    expect(restore.with?.path).toBe('~/aicc-e2e-tmux')
    expect(save.with).toEqual({ path: restore.with?.path, key: '${{ steps.tmux-cache.outputs.cache-primary-key }}' })
    const env = build.env as Record<string, string>
    expect(Object.keys(env)).toEqual(['TMUX_VERSION', 'TMUX_SHA256', 'LIBEVENT_VERSION', 'LIBEVENT_SHA256', 'UTF8PROC_VERSION', 'UTF8PROC_SHA256', 'JEMALLOC_VERSION', 'JEMALLOC_SHA256'])
    for (const k of ['TMUX_SHA256', 'LIBEVENT_SHA256', 'UTF8PROC_SHA256', 'JEMALLOC_SHA256']) expect(env[k], k).toMatch(/^[0-9a-f]{64}$/)
    // The key names each version, a digest of the build step itself (its run text and env, as JSON, SHA-256, first 12 hex digits) and the runner, so a
    // change to any of them builds again. The digest is computed here from the step, so an edited recipe cannot keep the old key and restore a cache
    // an older recipe made: this test fails and names the new digest, which goes into the key (a hand-kept revision number could be forgotten).
    const key = String(restore.with?.key)
    const digest = createHash('sha256').update(JSON.stringify({ run: String(build.run).replace(/\r\n/g, '\n'), env: build.env })).digest('hex').slice(0, 12)
    const keyFor = (runner: string) => `remote-helper-e2e-tmux-${env.TMUX_VERSION}-libevent-${env.LIBEVENT_VERSION}-utf8proc-${env.UTF8PROC_VERSION}-jemalloc-${env.JEMALLOC_VERSION}-recipe-${digest}-${runner}-x86_64`
    expect(key, `the build step's script or settings changed: its digest is now ${digest}; put it in the restore step's key, as recipe-${digest}`).toBe(keyFor('${{ matrix.runner }}'))
    expect(evalValue(key, { matrix: OTHER })).toBe(keyFor('macos-15-intel'))
    expect(restore.with).toEqual({ path: '~/aicc-e2e-tmux', key })
    expect((put.env as Record<string, string>).TMUX_VERSION).toBe(env.TMUX_VERSION)
    // A slow build fails its own step, not the job.
    expect((build as { 'timeout-minutes'?: unknown })['timeout-minutes']).toBe(10)
    expect(Number(mac['timeout-minutes'])).toBeGreaterThan(10)
    const lines = String(build.run).trim().split('\n').map((l) => l.trim())
    expect(lines[0]).toBe('set -euo pipefail')
    expect(lines).toContain('rm -rf -- "${out:?}" "${src:?}"')
    // Each tarball from its project's own release over https, checked before anything is unpacked.
    const fetches = lines.filter((l) => l.startsWith('fetch '))
    expect(fetches).toEqual([
      'fetch tmux.tar.gz "https://github.com/tmux/tmux/releases/download/$TMUX_VERSION/tmux-$TMUX_VERSION.tar.gz"',
      'fetch libevent.tar.gz "https://github.com/libevent/libevent/releases/download/release-$LIBEVENT_VERSION/libevent-$LIBEVENT_VERSION.tar.gz"',
      'fetch utf8proc.tar.gz "https://github.com/JuliaStrings/utf8proc/archive/refs/tags/v$UTF8PROC_VERSION.tar.gz"',
      'fetch jemalloc.tar.bz2 "https://github.com/jemalloc/jemalloc/releases/download/$JEMALLOC_VERSION/jemalloc-$JEMALLOC_VERSION.tar.bz2"',
    ])
    expect(lines).toContain('fetch() { curl -fsSL --retry 3 --max-time 120 -o "$1" "$2"; }')
    const check = lines.indexOf('printf \'%s  %s\\n\' "$TMUX_SHA256" tmux.tar.gz "$LIBEVENT_SHA256" libevent.tar.gz "$UTF8PROC_SHA256" utf8proc.tar.gz "$JEMALLOC_SHA256" jemalloc.tar.bz2 | shasum -a 256 -c -')
    expect(check).toBeGreaterThan(lines.indexOf(fetches[3]))
    expect(check).toBeLessThan(lines.findIndex((l) => l.startsWith('unpack tmux')))
    expect(lines).toContain('unpack tmux tmux.tar.gz; unpack libevent libevent.tar.gz; unpack utf8proc utf8proc.tar.gz; unpack jemalloc jemalloc.tar.bz2')
    // libevent and utf8proc static, the system's ncurses; utf8proc and jemalloc on as Homebrew builds tmux on a Mac, jemalloc as Homebrew builds it
    // (unprefixed, a library of its own) into the cached tree; pkg-config searches only those two folders.
    expect(String(lines.find((l) => l.startsWith('(cd libevent')))).toContain('--disable-shared --enable-static --disable-openssl')
    expect(String(lines.find((l) => l.startsWith('(cd utf8proc')))).toContain('make -j"$cpus" libutf8proc.a')
    expect(String(lines.find((l) => l.startsWith('(cd jemalloc')))).toContain('./configure --prefix="$out" --disable-debug --with-jemalloc-prefix= --disable-static')
    expect(lines.findIndex((l) => l.startsWith('(cd jemalloc'))).toBeLessThan(lines.findIndex((l) => l.startsWith('(cd tmux')))
    const tmuxConf = String(lines.find((l) => l.startsWith('(cd tmux')))
    for (const part of ['--prefix="$out"', '--enable-utf8proc', '--enable-jemalloc', 'PKG_CONFIG_LIBDIR="$deps/lib/pkgconfig:$out/lib/pkgconfig"', 'PKG_CONFIG_PATH=', 'make install']) expect(tmuxConf, part).toContain(part)
    expect(lines).toContain('[ "$("$out/bin/tmux" -V)" = "tmux $TMUX_VERSION" ] || { echo "::error::the build is $("$out/bin/tmux" -V), not tmux $TMUX_VERSION"; exit 1; }')
    // It links the jemalloc built beside it, and nothing outside the system's libraries and the cached tree's own.
    expect(lines).toContain('own=$(otool -L "$out/bin/tmux" | tail -n +2 | awk \'{print $1}\' | grep "^$out/lib/libjemalloc" || true)')
    expect(lines).toContain('[ -n "$own" ] || { echo "::error::the tmux build does not link the jemalloc built beside it"; exit 1; }')
    expect(lines).toContain('if { otool -L "$out/bin/tmux"; otool -L "$own"; } | grep -v \':$\' | awk \'{print $1}\' | grep -vE "^(/usr/lib/|/System/Library/|$out/lib/)"; then echo "::error::the tmux build links a library outside the system\'s own and its jemalloc"; exit 1; fi')
    // The step after it says plainly when there is no tmux, checks the cached program's version, and puts it where a login shell finds Homebrew's.
    const p = String(put.run).trim().split('\n').map((l) => l.trim())
    expect(p[0]).toBe('set -euo pipefail')
    expect(p).toContain('built="$HOME/aicc-e2e-tmux/bin/tmux"')
    expect(p).toContain('[ -x "$built" ] || { echo "::error::no tmux on this entry: the cache had none and the build step made none (it stops after 10 minutes; its log says why)"; exit 1; }')
    expect(p).toContain('[ "$("$built" -V)" = "tmux $TMUX_VERSION" ] || { echo "::error::the cached tmux is $("$built" -V), not tmux $TMUX_VERSION"; exit 1; }')
    expect(p).toContain('sudo install -m 755 "$built" /usr/local/bin/tmux')
    // The login-shell probe cannot end the step silently: with pipefail and errexit, a probe that exits non-zero when it finds no tmux (or when the shell itself fails)
    // would stop the step before its message. It answers "none" itself, and a failing shell leaves an empty answer for the message to name.
    expect(p).toContain(`found=$(zsh -ilc 'command -v tmux || echo none' </dev/null 2>/dev/null | tail -n 1 || true)`)
    expect(p).toContain('echo "an interactive login shell\'s tmux: ${found:-nothing}"')
    expect(p).toContain('[ "$found" = /usr/local/bin/tmux ] || { echo "::error::an interactive login shell finds ${found:-nothing}, not /usr/local/bin/tmux"; exit 1; }')
    // The device check still finds tmux as a login shell there does, wherever it came from.
    expect(read('tests/live/remote-helper-device.live.ts')).toContain(`const found = sshRun('exec "$SHELL" -ilc "command -v tmux || echo none" </dev/null 2>/dev/null')`)
  })

  it('writes the manifest as the Linux job does, and puts on the login PATH what the Linux rc step puts there, checked over the job\'s sshd, with ~/.zshrc reading the restart check\'s env file', () => {
    expect(macStep('Write the helper\'s manifest as for the installer').run).toBe(step('Write the helper\'s manifest as for the installer').run)
    const claude = macStep('Give the account\'s login PATH a claude (the fake CLI) and the stand-in Codex')
    expect(claude.env).toEqual({ PORT: '${{ steps.sshd.outputs.port }}' })
    const lines = String(claude.run).trim().split('\n').map((l) => l.trim())
    expect(lines).toContain('cp helper/target/remote-helper-e2e/aicc-fake-cli "$HOME/aicc-e2e-bin/claude"')
    expect(lines).toContain('[ "$exec_sees" = "unset none" ] || { echo "::error::the exec sees what only a login shell should"; exit 1; }')
    expect(lines).toContain('[ "$il_sees" = "from-rc $HOME/aicc-e2e-bin/claude" ] || { echo "::error::zsh -il does not see the rc file\'s marker and claude"; exit 1; }')
    // The folder is the one the first part's ~/.zprofile puts on a login shell's PATH.
    expect(String(macStep('Give the account zsh as its login shell').run)).toContain('export PATH="$HOME/aicc-e2e-bin:%s:$PATH"')
    // Every program the Linux rc step puts in that folder, put there the same way (plan step L5.9), and the other answer it checks, from zsh -il.
    const linuxRc = String(step('Give the account rc files').run).split('\n').map((l) => l.trim())
    const puts = linuxRc.filter((l) => /^(cp|chmod) .*"\$HOME\/aicc-e2e-bin\/[a-z]+"$/.test(l))
    expect(puts).toHaveLength(3)
    for (const l of puts) expect(lines, l).toContain(l)
    const others = linuxRc.filter((l) => /^\[ "\$[a-z]+_sees" = /.test(l) && !/^\[ "\$(exec|il)_sees" = /.test(l))
    expect(others).toHaveLength(1)
    for (const l of others) expect(lines, l).toContain(l.replace('::error::bash -il ', '::error::zsh -il '))
    // ~/.zshrc (an interactive zsh's only) reads the env file the restart check writes.
    const envFile = /const ENV_FILE = '([^']+)'/.exec(read(RESTART))?.[1]
    expect(envFile).toBe('.aicc-e2e-paste-env')
    expect(lines).toContain(`echo '[ -f "$HOME/${envFile}" ] && . "$HOME/${envFile}"' >> "$HOME/.zshrc"`)
  })

  it('runs the restart check on the macos-arm64 entry only, as the Linux job runs it: the Claude Code the entry installed, after the folder check, its own report that must show a pass, then the upload (plan step L5.9)', () => {
    const restart = macStep('Run the restart check on the machine')
    expect(restart.name).toBe(step('Run the restart check on the machine').name)
    expect(restart.run).toBe(step('Run the restart check on the machine').run)
    expect(restart.env).toEqual(step('Run the restart check on the machine').env)
    expect(String(restart.run)).toContain(`tests/live/remote-restart.live.ts`)
    expect(restart.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(evalIf(restart.if, { matrix: macLegs()[0] })).toBe(true)
    expect(evalIf(restart.if, { matrix: OTHER })).toBe(false)
    const verdict = mac.steps[macAt('Run the restart check on the machine') + 1]
    expect(verdict.name).toBe('Fail the restart check when no test ran, or one did not pass')
    expect(verdict.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(verdict.env).toEqual(step('Fail the restart check when no test ran').env)
    expect(macAt('Run the restart check on the machine')).toBe(macAt('Fail the folder check when no test ran') + 1)
    // Then the session folder's real-shell rows (lane L7 part 2f's fix round) and the journals script's, both pinned below, the password sshd, the real app and the password check of plan 2.1.3-beta.30 (steps L7.6 and L7.9, pinned below), the leg's summary of the checks it ran, and the upload (step L5.10).
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 1].name)).toBe("Run the session folder's real-shell rows on this runner's sh family (lane L7 part 2f)")
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 2].name)).toBe('Fail the real-shell rows when no test ran, or one did not pass')
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 3].name)).toBe("Run the journals script's real-shell rows on this runner's sh")
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 4].name)).toBe('Fail the journals real-shell rows when no test ran, or one did not pass')
    // 2.1.3-beta.39 (lane LEG39, PR 1): the tmux re-attach step's real-shell rows and their verdict follow the journals script's.
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 5].name)).toBe("Run the tmux re-attach step's real-shell rows on this runner's sh family and tmux (lane LEG39)")
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 6].name)).toBe('Fail the tmux re-attach real-shell rows when no test ran, or one did not pass')
    // 2.1.3-beta.39 (lane CPC39): the machine step's real-shell rows and their verdict follow the tmux re-attach step's.
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 7].name)).toBe("Run the machine step's real-shell rows on this runner's sh family (lane CPC39)")
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 8].name)).toBe('Fail the machine step real-shell rows when no test ran, or one did not pass')
    // 2.1.3-beta.39 (lane LEG39, PR 4): the opens-a-shell real-shell rows and their verdict follow the machine step's.
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 9].name)).toBe("Run the opens-a-shell real-shell rows on this runner's sh family (lane LEG39, PR 4)")
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 10].name)).toBe('Fail the opens-a-shell real-shell rows when no test ran, or one did not pass')
    // Lane MACP41 stage 3: the second account with no desktop, the paste check and its verdict, and the account's removal follow (pinned below).
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 11].name)).toBe('Make a second account nobody signs in to at the desktop (macos-arm64 entry)')
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 12].name)).toMatch(/^Run the clipboard paste check on the machine/)
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 13].name)).toBe('Fail the paste check when no test ran, or one did not pass')
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 14].name)).toBe('Take the second account away again (macos-arm64 entry, always)')
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 15].name)).toBe('Provision a password sshd beside it on the Mac (macos-arm64 entry)')
    expect(String(mac.steps[macAt('Fail the restart check when no test ran') + 16].uses)).toMatch(/^actions\/setup-python@/)
    expect(macAt('List the checks the leg ran in its summary')).toBe(macAt('Fail the password check when no test ran') + 1)
    expect(macAt('Upload the two programs')).toBe(macAt('Fail the password check when no test ran') + 2)
    // The CLI it runs is the one that entry installed, before it, on the same entry.
    expect(macStep('Locate the installed Claude Code').if).toBe(ARM64)
    expect(macAt('Run the restart check on the machine')).toBeGreaterThan(macAt('Locate the installed Claude Code'))
    // The live file says where it runs, and no longer that a Mac is out of its reach.
    const live = read(RESTART)
    expect(live).toContain(" * `remote-helper-e2e-macos` job's macos-arm64 entry, a Mac host, after its")
    // A Claude Code tab on a Mac host reads no holder screen (session.ts gives one with the Linux clipboard stand-in only): its own output, drawn, is read there instead.
    expect(live).toContain('  if (!read) return readClaudeScreen(await drawnScreen(pty)).screen')
    expect(live).toContain('  pty.onData((x) => { shown[at] += x; term.write(x) })')
    expect(live).not.toContain("if (!read) return 'no-screen'")
    expect(live).not.toMatch(/a macOS or Windows machine/)
    expect(String(read('.github/workflows/ci.yml'))).not.toContain('      # a macOS or Windows machine.\n')
  })

  it('runs the picture paste check (lane MACP41, stage 3) on the macos-arm64 entry only: the real Claude Code and Codex the entry installed, a second account with no desktop, its own report that must show a pass, and the account taken away again whatever happened', () => {
    const second = macStep('Make a second account nobody signs in to at the desktop')
    expect(second.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(second.env).toEqual({ PORT: '${{ steps.sshd.outputs.port }}' })
    const made = String(second.run)
    // A local account with a home folder, its own shell, and the job's key; sshd's own group when the Mac has one.
    for (const l of ['UniqueID', 'PrimaryGroupID 20', 'UserShell /bin/zsh']) expect(made, l).toContain(l)
    expect(made).toContain('createhomedir')
    expect(made).toContain('com.apple.access_ssh')
    // Whether the account answers over ssh is read before the check starts.
    expect(made).toContain("[ \"$said\" = SECOND_UP ]")
    const run = macStep('Run the clipboard paste check on the machine')
    expect(run.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(evalIf(run.if, { matrix: macLegs()[0] })).toBe(true)
    expect(evalIf(run.if, { matrix: OTHER })).toBe(false)
    expect(run.env).toEqual({
      REMOTE_HELPER_HOSTS: '${{ runner.temp }}/remote-helper-e2e/hosts.json',
      REMOTE_HELPER_BIN: 'helper/target/${{ matrix.helper_dir }}/aicc-helper',
      REMOTE_HELPER_MANIFEST: 'helper/target/helper-manifest/manifest.json',
      REMOTE_PASTE_CLAUDE: '${{ steps.claudebin.outputs.bin }}',
      REMOTE_PASTE_CODEX: '${{ runner.temp }}/rh-codex/bin/codex',
      REMOTE_PASTE_NO_DESKTOP: 'aiccnodesk',
      REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e',
    })
    expect(String(run.run).trim()).toBe('npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-paste.json"')
    const verdict = mac.steps[macAt('Run the clipboard paste check on the machine') + 1]
    expect(verdict.name).toBe('Fail the paste check when no test ran, or one did not pass')
    expect(verdict.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-paste.json' })
    expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
    // The order: the account, the check, its verdict, the account's removal (which runs whatever happened).
    expect(macAt('Run the clipboard paste check on the machine')).toBe(macAt('Make a second account nobody signs in to at the desktop') + 1)
    const gone = mac.steps[macAt('Run the clipboard paste check on the machine') + 2]
    expect(gone.name).toBe('Take the second account away again (macos-arm64 entry, always)')
    expect(gone.if).toBe(ARM64_ALWAYS)
    expect(String(gone.run)).toContain('sudo dscl . -delete /Users/aiccnodesk')
    // The entry that installed real assistants (the one the restart check names the Claude Code of), after the installs.
    expect(macAt('Run the clipboard paste check on the machine')).toBeGreaterThan(macAt('Locate the installed Claude Code'))
    // The Intel entry's summary line names why no assistant is driven there; the arm64 entry's row reads the report.
    expect(String(mac.steps.find((x) => x.name === 'List the checks the leg ran in its summary')?.run)).toContain("row 'paste check (real Claude Code and Codex; Alt+V, Snap, a cut link, two tabs at once, an account with no desktop)' vitest-paste.json")
    // The one live file carries the claim for every system: it names no system's own paste tool, process table or socket.
    const live = read('tests/live/remote-paste.live.ts')
    expect(live).toContain('REMOTE_PASTE_NO_DESKTOP')
    expect(live).not.toMatch(/\/proc\/|bin\/xclip|clipStandIn|\.wayland\b|wl-paste|osascript|pbpaste/)
  })

  it('runs the device check as the Linux job runs it, with the entry\'s helper and fake CLI and the account\'s rc files expected, then its own verdict', () => {
    const device = macStep('Run the remote helper device check')
    expect(device.run).toBe(step('Run the remote helper device check').run)
    expect(device.env).toEqual(step('Run the remote helper device check').env)
    expect(device.env?.REMOTE_HELPER_EXPECT_RC).toBe('1')
    const verdict = mac.steps[macAt('Run the remote helper device check') + 1]
    expect(verdict.name).toBe('Fail a run in which no test ran, or one did not pass')
    expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest.json' })
    // The rc file the entry names is the one whose line the first part's zsh step writes.
    expect(String(macStep('Give the account zsh as its login shell').run)).toContain(`echo 'echo "rc file: hello from ${String(mac.env?.REMOTE_HELPER_RC_FILE)}"'`)
    // The device check on a Mac: its other build signed ad hoc, and tmux found as an interactive login shell there finds it.
    const live = read(LIVE)
    expect(live).toContain("if (LEG.os === 'Darwin') {")
    expect(live).toContain("const signed = spawnSync('codesign', ['--force', '--sign', '-', file], { encoding: 'utf8', timeout: 120_000 })")
    expect(live).toContain(`const found = sshRun('exec "$SHELL" -ilc "command -v tmux || echo none" </dev/null 2>/dev/null')`)
    expect(live).not.toMatch(/sshRun\(['`]tmux /)
    // The fake CLI's folder by its physical path (a Mac's TMPDIR is reached through a link).
    expect(live).toContain(`&& chmod 700 "$d/aicc-fake-cli" && cd "$d" && pwd -P', fs.readFileSync(fakeCli))`)
    expect(live).not.toContain("const standIn = LEG.os === 'Linux'")
    // The killed-tree test requires its exec's answer and no running process of the tree, not the kill's own status (run 47363670354).
    expect(live).toContain("      expect(said[0], `the kill's exec did not answer: ${killed.err.slice(-300)}`).toMatch(/^kill [0-9]+$/)")
    expect(live).toContain("      expect(said.slice(1).filter((l) => l !== 'ps ran'), 'a process of the killed tree still runs').toEqual([])")
    // And ps is proved to have run: the exec's own shell ($$) is in its list and must be answered once, so an empty answer is not a ps that never ran.
    expect(live).toContain("ps -o pid=,stat= -p ${tree.join(',')},$$ | awk -v me=$$ '$1 == me {print \"ps ran\"; next} $2 !~ /^Z/ {print \"running \" $1}'; true`)")
    expect(live).toContain("      expect(said.filter((l) => l === 'ps ran'), `ps did not list the exec's own shell: ${killed.err.slice(-300)}`).toHaveLength(1)")
    expect(live).not.toContain('&& echo killed`).out.trim()).toBe(\'killed\')')
    // Every Ctrl-C the file sends (the two plain-tab tests and the Claude Code tab's D8 test) waits for the command's program on the host first: zsh runs its INT trap only after a program it started ends (run 47359658149).
    // 2.1.3-beta.37: so does the Ctrl-C reading's (ctrlCThenShell, its two calls), each after the wait for its sleep.
    // 2.1.3-beta.44: the token start's case sends one, to the sh that took the login shell's place, once that program has said it waits.
    // 2.2.0-rc.1: one helper sends it for both token starts (through a login shell, and a program that starts itself).
    expect(live.match(/pty\.write\('\\x03'\)/g)).toHaveLength(4)
    expect(live).toContain("await until(`the program under ${under}`, () => run.out.includes('ready-to-read'))")
    expect(live.match(/await tokenTabReady\(run, under\)\n(?:(?![^\n]*pty\.write)[^\n]*\n)*\s+run\.pty\.write\('\\x03'\)/g)).toHaveLength(1)
    expect(live.match(/await untilHost\('the command\\'s sleep to run on the host', 'pgrep -u "\$\(id -u\)" -f -- "\^sleep 120\$" \| wc -l', '1'\)\n\s+pty\.write\('\\x03'\)/g)).toHaveLength(2)
    expect(live.match(/const ctrlCThenShell = async \(line: string, marker: string\): Promise<number> => \{\n\s+const from = out\.length\n\s+const at = Date\.now\(\)\n\s+pty\.write\('\\x03'\)/g)).toHaveLength(1)
    expect(live.match(/await ctrlCThenShell\(/g)).toHaveLength(2)
    expect(live).toMatch(/await untilHost\('the command\\'s sleep to run on the host', running\('sleep 117'\), '1'\)\n(?:(?![^\n]*ctrlCThenShell)[^\n]*\n)*\s+const shellMs = await ctrlCThenShell\(/)
    expect(live).toMatch(/await untilHost\('the typed sleep to run on the host', running\('sleep 116'\), '1'\)\n(?:(?![^\n]*ctrlCThenShell)[^\n]*\n)*\s+const typedMs = await ctrlCThenShell\(/)
    // 2.1.3-beta.42 (MACP41, stage 6): the holder offers the picture request on every system, so the tab is ready for pictures on a Linux host as on a Mac, kept or not; the app reads nothing for it.
    expect(live.match(/expect\((?:first|second)\.pasteStandIn, pictureLines\(\)\)\.toBe\(true\)/g)).toHaveLength(2)
    expect(live).not.toMatch(/clipStandInReady|standInLines/)
  })

  it('runs the folder check after the device check: its own live file, retries off, the entry\'s helper and its manifest, its own report that must show a pass; never on the Linux job', () => {
    const folder = macStep('Run the folder check on the machine')
    const cmd = String(folder.run).trim()
    expect(cmd.startsWith(`npx vitest run --config vitest.live.config.ts ${MAC_FOLDER} `), cmd).toBe(true)
    expect(cmd).toContain('--outputFile.json="$REMOTE_HELPER_OUT/vitest-folder.json"')
    expect(folder.env).toEqual({ REMOTE_HELPER_HOSTS: '${{ runner.temp }}/remote-helper-e2e/hosts.json', REMOTE_HELPER_BIN: BIN, REMOTE_HELPER_MANIFEST: DEV_MANIFEST, REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
    const verdict = mac.steps[macAt('Run the folder check on the machine') + 1]
    expect(verdict.name).toBe('Fail the folder check when no test ran, or one did not pass')
    expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-folder.json' })
    expect(macAt('Run the folder check')).toBeGreaterThan(macAt('Fail a run in which no test ran, or one did not pass'))
    expect(JSON.stringify(job.steps)).not.toContain(MAC_FOLDER)
  })

  it('the folder check\'s live file: a Mac row only, the attribute and the access list put on ~/.aicc and taken off whatever happened, the refusal the script\'s own word, F11 from what `ls -lde` printed, and the assistants never named in it', () => {
    const live = read(MAC_FOLDER)
    expect(live).toContain(HOST_READ)
    expect(live).toContain('let helper: BundledHostHelper')
    expect(live).toContain("if (LEG.os !== 'Darwin') throw new Error(")
    expect(live).toContain('const never = checkTarget(target.host, {')
    expect(live).toContain("const ENTRY = 'everyone deny delete'")
    expect(live).toContain("const NOT_PRIVATE = refusalText('aicc-folder-not-private')")
    expect(live).toContain('sshRun(`xattr -w ${MARK} e2e "$HOME/.aicc" && xattr "$HOME/.aicc"`)')
    expect(live).toContain('sshRun(`chmod +a "${ENTRY}" "$HOME/.aicc"`)')
    expect(live).toContain('ls -lde "$HOME/.aicc"')
    // `ls -l` shows `@` with the attribute, with the access list beside it too (hidden), and after it is off; the Check refused as not private.
    expect(live.match(/expect\(seen\.mode\)\.toBe\('drwx------@'\)/g)).toHaveLength(3)
    // The script a Check runs first there refuses with the private-folder word, read on its own before the Check.
    expect(live).toContain("const said = await runScript(runner, target, 'version', [nonce, machine!.did, machines.installId(), machine!.helper.folder, machine!.helper.sha256])")
    expect(live).toContain("expect(res?.refused, said.stdout.slice(0, 600)).toBe('aicc-folder-not-private')")
    expect(live.indexOf("toBe('aicc-folder-not-private')")).toBeLessThan(live.indexOf('const c = await machines.check(machine!.did)\n    note(\'check-with-access-list\''))
    expect(live).toContain('expect(c.message).toContain(NOT_PRIVATE)')
    expect(live).toContain("expect(rec?.check.detail ?? '').toContain(NOT_PRIVATE)")
    // Both taken off whatever happened.
    expect(live).toContain('chmod -N "$HOME/.aicc"; xattr -d ${MARK} "$HOME/.aicc" 2>/dev/null')
    expect(live).toContain("`F11: ${f11.without === 1 && f11.with > 1 ? 'true' : 'false'} (ls -lde printed")
    expect(live).not.toMatch(/claude/i)
    expect(live).not.toMatch(/codex/i)
  })
})

// 2.1.3-beta.29 (plan section 7.5): every vitest step of both Remote helper
// e2e jobs runs with retries off and no way to pass on zero tests, and the step
// right after it reads its own report and fails the job unless a test ran and
// every test passed. The checks above pin each step by its name; this sweep
// reads the steps themselves, so a vitest step added to either job later (the
// macOS job's second part, the next leg) that drops --retry=0 or its verdict
// turns a test red whatever it is called.
const VERDICT = 'node scripts/ci/vitest-ran.mjs "$REPORT"'

/** What is wrong with the vitest steps among `steps`, one sentence each (an empty list when none). */
function vitestProblems(steps: Step[]): string[] {
  const problems: string[] = []
  steps.forEach((s, i) => {
    const run = String(s.run ?? '').trim()
    // A step that runs vitest: one naming it as a command (npx vitest, npm exec vitest, node_modules/vitest/...), not the verdict script (vitest-ran.mjs) or a report (vitest-keychain.json) that only carries its name.
    if (!/\bvitest(?![-\w.])/.test(run)) return
    const name = String(s.name)
    if (!run.startsWith('npx vitest run ')) problems.push(`${name}: does not start with \`npx vitest run \``)
    if (run.split(/\s+/).filter((t) => t === '--retry=0').length !== 1) problems.push(`${name}: --retry=0 must be there exactly once`)
    if ((run.match(/--retry\b/g) ?? []).length !== 1) problems.push(`${name}: --retry must be there exactly once`)
    if (/--passWithNoTests|\|\||\|\s*true\b|\bset \+e\b/.test(run) || s['continue-on-error' as keyof Step] !== undefined) problems.push(`${name}: has a way to pass without the tests passing`)
    if (!run.includes('--reporter=json')) problems.push(`${name}: does not write a json report`)
    const out = /--outputFile\.json="?([^"\s]+)"?/.exec(run)?.[1]
    // The report is a file under the step's own REMOTE_HELPER_OUT (the folder the job uploads), not a path written out elsewhere.
    const inOwnOut = out !== undefined && out.startsWith('$REMOTE_HELPER_OUT/') && typeof s.env?.REMOTE_HELPER_OUT === 'string'
    const report = inOwnOut ? out.replace('$REMOTE_HELPER_OUT', String(s.env?.REMOTE_HELPER_OUT)) : undefined
    if (report === undefined) problems.push(`${name}: its report is not a file under its own REMOTE_HELPER_OUT`)
    const next = steps[i + 1]
    if (!next || String(next.run ?? '').trim() !== VERDICT) problems.push(`${name}: the step after it is not \`${VERDICT}\``)
    else {
      if (!String(next.if ?? '').includes('!cancelled()')) problems.push(`${name}: its verdict step does not run after a red check (needs !cancelled())`)
      if (report !== undefined && next.env?.REPORT !== report) problems.push(`${name}: its verdict step reads ${String(next.env?.REPORT)}, not its own report ${report}`)
      if (next['continue-on-error' as keyof Step] !== undefined) problems.push(`${name}: its verdict step may fail without failing the job`)
    }
  })
  return problems
}

describe('ci.yml: every vitest step of the Remote helper e2e jobs has retries off and its own verdict step after it', () => {
  it('holds for each step of the Linux job and the macOS job, found by what it runs, not by its name', () => {
    const count = (steps: Step[]) => steps.filter((s) => /\bvitest(?![-\w.])/.test(String(s.run ?? ''))).length
    // The eight Linux checks; on a Mac the keychain readings, the device check, the folder check and the restart check: the sweep must not match nothing.
    expect(count(job.steps)).toBeGreaterThanOrEqual(8)
    expect(count(mac.steps)).toBeGreaterThanOrEqual(4)
    expect(vitestProblems(job.steps)).toEqual([])
    expect(vitestProblems(mac.steps)).toEqual([])
  })

  it('goes red for each way a vitest step or its verdict can be weakened (the sweep proved reachable)', () => {
    const base = structuredClone(job.steps)
    expect(vitestProblems(base)).toEqual([])
    const at = base.findIndex((s) => /\bvitest(?![-\w.])/.test(String(s.run ?? '')))
    const mutate = (f: (steps: Step[], i: number) => void): string[] => {
      const steps = structuredClone(base)
      f(steps, at)
      return vitestProblems(steps)
    }
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retry=0', '') }), 'retries not set off').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retry=0', ' --retry=2') }), 'retries on').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retry=0', ' --retry=0 --retry=0') }), 'twice').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `${String(s[i].run).trim()} || true` }), 'a failure swallowed').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `${String(s[i].run).trim()} --passWithNoTests` }), 'zero tests pass').not.toEqual([])
    expect(mutate((s, i) => { s[i]['continue-on-error' as keyof Step] = true as never }), 'the step may fail').not.toEqual([])
    expect(mutate((s, i) => { s.splice(i + 1, 1) }), 'no verdict step').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].if = 'success()' }), 'a verdict that skips after a red check').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].if = undefined }), 'a verdict with no condition').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].env = { REPORT: '${{ runner.temp }}/remote-helper-e2e/another.json' } }), 'a verdict on another report').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].run = 'node scripts/ci/vitest-ran.mjs "$REPORT" || true' }), 'a verdict that cannot fail').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace('--reporter=json', '') }), 'no json report').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `cd x && ${String(s[i].run).trim()}` }), 'a step that does not start with the command').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(/ --outputFile\.json="?[^"\s]+"?/, '') }), 'no report file').not.toEqual([])
    // A report written to a path of its own, its verdict step reading that same path: the upload takes only the readings folder, so it is flagged.
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(/--outputFile\.json="?[^"\s]+"?/, '--outputFile.json=/tmp/elsewhere/report.json'); s[i + 1].env = { REPORT: '/tmp/elsewhere/report.json' } }), 'a report outside the readings folder').not.toEqual([])
    // A step that only names a report (it reads one, it does not run vitest) is not a vitest step: no false red. The other ways to run it still are.
    expect(mutate((s, i) => { s.splice(i + 2, 0, { name: 'Show the readings', run: 'cat "$REMOTE_HELPER_OUT/vitest-keychain.json"' }) }), 'a step that only names a report').toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace('npx vitest', 'npm exec vitest') }), 'run through npm exec').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace('npx vitest', 'node node_modules/vitest/vitest.mjs') }), 'run by its file').not.toEqual([])
  })
})

// Plan 2.1.3-beta.30, step L7.1 (section 6): the
// first-hour facts about a Windows host, read on GitHub's own Windows runners,
// and F21 on ubuntu-latest. Dispatch-only evidence like the jobs above, never a
// gate: none of the required checks, needed by no job, and named by an input of
// its own, so a remote helper e2e dispatch does not start it nor it them. Its
// steps hand the shared set-up script and the driver what they read, and every
// fact an entry must answer is one the driver or a step records.
const facts = ci.jobs['remote-host-facts']
const factsLinux = ci.jobs['remote-host-facts-linux']
const factsMac = ci.jobs['remote-host-facts-macos']
const FACTS_DRIVER = 'tests/live/remote-host-facts.mjs'
const FACTS_SETUP = 'tests/live/windows-host-setup.ps1'
const FACTS_OUT = '${{ runner.temp }}/remote-host-facts'
/** The first-hour facts of plan section 6 a Windows image answers (F20: its signatures part). */
const FIRST_HOUR_WINDOWS = ['F1', 'F2', 'F3', 'F4', 'F5.1', 'F6', 'F7', 'F8', 'F9', 'F14', 'F15', 'F16', 'F17', 'F18', 'F19', 'F20.signatures', 'F22']
/** F12's first-hour parts, on windows-11-arm only: the native build and tests, the x64 helper under emulation, x64 Node. */
const F12_PARTS = ['F12.build', 'F12.test', 'F12.x64-helper', 'F12.x64-node']
/** The steps of REACH41 PR 1: one F23 scenario each, and the one F24 ping step; and (MACP41 stage 7) the one F25 setup step, which has a limit of its own too. */
const REACH_STEP = /^F2[345]\b/
const factsLegs = (): Entry[] => facts?.strategy?.matrix?.include ?? []
const factsStep = (j: Job, start: string): Step => {
  const s = j.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
/** Each fact id a step of `j` records through the driver's `note`, `f12-node` or `f21`. */
function stepFactIds(j: Job): string[] {
  const ids: string[] = []
  for (const s of j.steps) {
    const run = String(s.run ?? '')
    for (const m of run.matchAll(/FACT_ID=([\w.-]+)|\$env:FACT_ID = '([\w.-]+)'/g)) ids.push(m[1] ?? m[2])
    if (run.includes(`${FACTS_DRIVER} f12-node`)) ids.push('F12.x64-node')
    if (run.includes(`${FACTS_DRIVER} f21`)) ids.push('F21')
  }
  return ids
}

describe('ci.yml: the Remote host facts jobs (plan 2.1.3-beta.30, step L7.1)', () => {
  it('start only on a dispatch that names remote_host_facts: never on a pull request or a push, nor on a dispatch of the e2e legs', () => {
    expect(facts, 'ci.yml has no `remote-host-facts` job').toBeDefined()
    expect(factsLinux, 'ci.yml has no `remote-host-facts-linux` job').toBeDefined()
    expect(factsMac, 'ci.yml has no `remote-host-facts-macos` job').toBeDefined()
    const others = Object.entries(ci.on.workflow_dispatch.inputs).filter(([name]) => name !== 'remote_host_facts')
    const all = Object.fromEntries(others.map(([name, input]) => [name, input.type === 'boolean' ? true : '1.2.3']))
    for (const j of [facts, factsLinux, factsMac]) {
      expect(j.if).toBe("github.event_name == 'workflow_dispatch' && inputs.remote_host_facts == true")
      for (const action of ci.on.pull_request.types) expect(evalIf(j.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
      expect(evalIf(j.if, push())).toBe(false)
      expect(evalIf(j.if, dispatch({ remote_host_facts: true }))).toBe(true)
      expect(evalIf(j.if, dispatch({ remote_host_facts: false }))).toBe(false)
      expect(evalIf(j.if, dispatch({}))).toBe(false)
      expect(evalIf(j.if, dispatch({ remote_helper_e2e: true }))).toBe(false)
      expect(evalIf(j.if, dispatch(all))).toBe(false)
      expect(evalIf(j.if, dispatch({ ...all, remote_host_facts: true }))).toBe(true)
    }
    // Its input starts neither e2e job.
    expect(runs(dispatch({ remote_host_facts: true }))).toBe(false)
    expect(evalIf(mac.if, dispatch({ remote_host_facts: true }))).toBe(false)
  })

  it('is named by one boolean dispatch input that is off unless set', () => {
    const input = ci.on.workflow_dispatch.inputs.remote_host_facts
    expect(input).toBeDefined()
    expect(input).toMatchObject({ type: 'boolean', required: false, default: false })
    expect((input as { description?: string }).description).toMatch(/L7\.1/)
    // The comment at the top that says which input starts which job names it too.
    const head = read('.github/workflows/ci.yml').split('\n  workflow_dispatch:\n')[0]
    expect(head.replace(/\n\s*#\s*/g, ' ')).toContain('remote-host-facts and remote-host-facts-linux when remote_host_facts is set')
  })

  it('sits in the e2e block plan section 8 gives to lane L7: directly before the Remote helper e2e jobs, away from the Helper jobs', () => {
    const ids = Object.keys(ci.jobs)
    expect(ids.indexOf('remote-host-facts-linux')).toBe(ids.indexOf('remote-host-facts') + 1)
    expect(ids.indexOf('remote-host-facts-macos')).toBe(ids.indexOf('remote-host-facts-linux') + 1)
    expect(ids.indexOf('remote-helper-e2e')).toBe(ids.indexOf('remote-host-facts-macos') + 1)
    for (const id of ['helper', 'helper-linux-arm64', 'helper-darwin']) expect(ids.indexOf(id), id).toBeGreaterThan(ids.indexOf('remote-helper-e2e-windows'))
  })

  it('is none of the required checks, not a Test job nor a Remote helper e2e leg, needed by no job, and not in release.yml or the release gate', () => {
    const names = [...factsLegs().map((e) => String(facts.name).replace('${{ matrix.leg }}', e.leg)), String(factsLinux.name), String(factsMac.name)]
    expect(names).toEqual(['Remote host facts (windows-x64)', 'Remote host facts (windows-arm64)', 'Remote host facts (linux-x64)', 'Remote host facts (macos-arm64)'])
    for (const n of names) {
      expect(REQUIRED_CHECKS).not.toContain(n)
      expect(n.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(n), n).toBe(false)
      expect(n.startsWith('Remote helper e2e'), n).toBe(false)
    }
    for (const [id, j] of [['remote-host-facts', facts], ['remote-host-facts-linux', factsLinux], ['remote-host-facts-macos', factsMac]] as const) {
      expect(j.needs, id).toBeUndefined()
      expect(Object.values(ci.jobs).some((x) => ([] as unknown[]).concat(x.needs ?? []).includes(id)), id).toBe(false)
      expect(j['continue-on-error'], id).toBeUndefined()
      expect(typeof j['timeout-minutes'], id).toBe('number')
      // A step of its own limit is a reach scenario or the ping one (REACH41, PR 1); every other step runs under the job's.
      for (const s of j.steps) {
        const limit = (s as { 'timeout-minutes'?: unknown })['timeout-minutes']
        if (REACH_STEP.test(String(s.name))) expect(typeof limit, String(s.name)).toBe('number')
        else expect(limit, String(s.name)).toBeUndefined()
      }
    }
    expect(read('.github/workflows/release.yml')).not.toMatch(/remote[-_]host[-_]facts/)
    expect(read('scripts/release-gate.mjs')).not.toMatch(/remote[-_ ]host[-_ ]facts/i)
  })

  it('runs one entry on each Windows image, each with the facts it must answer, and F21 on ubuntu-latest', () => {
    expect(String(facts.name)).toBe('Remote host facts (${{ matrix.leg }})')
    expect(facts['runs-on']).toBe('${{ matrix.runner }}')
    expect(facts.strategy?.['fail-fast']).toBe(false)
    expect(Object.keys(facts.strategy?.matrix ?? {})).toEqual(['include'])
    expect(factsLegs().map((e) => [e.leg, e.runner])).toEqual([['windows-x64', 'windows-2025'], ['windows-arm64', 'windows-11-arm']])
    const want = (e: Entry) => e.facts.split(',')
    expect(want(factsLegs()[0])).toEqual(FIRST_HOUR_WINDOWS)
    expect([...want(factsLegs()[1])].sort()).toEqual([...FIRST_HOUR_WINDOWS, ...F12_PARTS].sort())
    expect(facts.env).toMatchObject({ FACTS_LEG: '${{ matrix.leg }}' })
    expect(factsLinux['runs-on']).toBe('ubuntu-latest')
    expect(factsLinux.env).toEqual({ FACTS_LEG: 'linux-x64' })
    expect(factsMac['runs-on']).toBe('macos-15')
    expect(factsMac.env).toEqual({ FACTS_LEG: 'macos-arm64' })
    expect(factsStep(factsLinux, 'Sum up the facts journal').env?.FACTS_EXPECT).toBe('F21')
  })

  it('only reads: read permissions, no secret, a checkout that leaves no token, actions pinned by commit, no expression in a shell line', () => {
    for (const j of [facts, factsLinux, factsMac]) {
      expect(j.permissions).toEqual({ contents: 'read' })
      expect(JSON.stringify(j)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
      const checkout = j.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
      expect(checkout?.with).toEqual({ 'persist-credentials': false })
      for (const u of j.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
      for (const s of j.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
      expect(JSON.stringify(j.env ?? {})).not.toContain('runner.')
    }
  })

  it('builds the helper with the lock file, sets the runner up with the shared script under Windows PowerShell, then measures under PowerShell 7, in that order', () => {
    const order = ['Install dependencies', 'Install the pinned Rust toolchain', 'Build the session helper (debug) with the lock file', "F12: run the helper's tests natively", 'Set up the localhost sshd', 'Measure the Windows host facts over ssh', 'F20: read the signatures', 'F12: build the x64 helper', 'Set up x64 Node beside the arm64 one', "F12: install the app's packages under x64 Node", 'Keep the sshd log', 'Sum up the facts journal', 'Upload the facts journal']
    const at = order.map((n) => facts.steps.indexOf(factsStep(facts, n)))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(facts.steps[facts.steps.length - 1]).toBe(factsStep(facts, 'Upload the facts journal'))
    const build = factsStep(facts, 'Build the session helper (debug)')
    expect(build['working-directory']).toBe('helper')
    expect(String(build.run)).toContain('cargo build --locked --bin aicc-helper\n')
    // A debug build only: nothing here is packaged, so no release check applies.
    expect(JSON.stringify(facts.steps)).not.toMatch(/--release|check-pe-imports|write-helper-manifest/)
    const setup = factsStep(facts, 'Set up the localhost sshd')
    expect(setup.shell).toBe('powershell')
    expect(String(setup.run).trim()).toBe("& .\\tests\\live\\windows-host-setup.ps1 -Out $env:FACTS_OUT -Leg $env:FACTS_LEG")
    expect(setup.env).toEqual({ FACTS_OUT })
    const measure = factsStep(facts, 'Measure the Windows host facts over ssh')
    // Not bash: a bash step puts Git's own ssh first on PATH.
    expect(measure.shell).toBe('pwsh')
    expect(String(measure.run).trim()).toBe(`node ${FACTS_DRIVER} measure`)
    expect(measure.env).toEqual({ FACTS_OUT, FACTS_HOSTS: `${FACTS_OUT}/windows-hosts.json`, FACTS_HELPER: 'helper/target/debug/aicc-helper.exe', FACTS_BIN: 'C:\\aicc-facts' })
    expect(measure.if).toBeUndefined()
  })

  it('takes F12 on the windows-arm64 entry only, each part recorded rather than judged, and x64 Node set up after the measuring', () => {
    const arm = { matrix: { leg: 'windows-arm64' } }
    const x64 = { matrix: { leg: 'windows-x64' } }
    for (const n of ["F12: run the helper's tests natively", 'F12: build the x64 helper', 'Set up x64 Node beside the arm64 one', "F12: install the app's packages under x64 Node"]) {
      const s = factsStep(facts, n)
      expect(evalIf(s.if, arm), n).toBe(true)
      expect(evalIf(s.if, x64), n).toBe(false)
    }
    expect(factsStep(facts, 'Set up x64 Node beside the arm64 one').with).toEqual({ 'node-version': '24', architecture: 'x64' })
    expect(String(factsStep(facts, "F12: run the helper's tests natively").run)).toContain('cargo test --locked >')
    expect(String(factsStep(facts, 'F12: build the x64 helper').run)).toContain('cargo build --locked --bin aicc-helper --target x86_64-pc-windows-msvc')
    expect(String(factsStep(facts, "F12: install the app's packages under x64 Node").run)).toContain(`node ${FACTS_DRIVER} f12-node`)
    // The driver runs the one unit file with retries off and reads its own report.
    const driver = read(FACTS_DRIVER)
    expect(driver).toContain("'node_modules/vitest/vitest.mjs', 'run', F12_FILE, '--retry=0', '--reporter=json', `--outputFile.json=${report}`")
    expect(driver).toContain("const F12_FILE = 'tests/unit/remote-helper/manifest.test.ts'")
  })

  it('records every fact an entry must answer: each is one the driver measures or a step of the job notes', () => {
    const driver = read(FACTS_DRIVER)
    const measured = [...driver.matchAll(/await fact\('([\w.]+)'|await each\('([\w.]+)'/g)].map((m) => m[1] ?? m[2])
    const recorded = new Set([...measured, ...stepFactIds(facts)])
    for (const e of factsLegs()) for (const id of e.facts.split(',')) expect(recorded.has(id), `${e.leg}: ${id}`).toBe(true)
    expect(new Set([...stepFactIds(factsLinux)])).toEqual(new Set(['F21']))
    // F3 is measured first: no other sign-in of the standard account may make its profile before it.
    expect(measured[0]).toBe('F3')
    // The machine's DefaultShell is put back to cmd.exe whatever happened in the rounds.
    expect(driver).toMatch(/\} finally \{\s*setShell\(SHELLS\(\)\[0\]\)\s*\}/)
  })

  // 2.1.3-beta.42, lane REACH41, PR 1: facts F23 (what ssh says for each way a machine is out of reach) and F24 (the app's own ping),
  // read on the runner itself. They are evidence for the words of src/shared/machine-reach.ts, never a gate, and never a fact a leg must answer.
  it('F23 and F24: each scenario step names one the driver has, runs whatever happened with a limit of its own, and one ping step closes each job', () => {
    const driver = read(FACTS_DRIVER)
    const table = driver.slice(driver.indexOf('const REACH = {'), driver.indexOf('async function reach('))
    expect(table.length).toBeGreaterThan(200)
    const seen: Record<string, string[]> = {}
    for (const [id, j] of [['remote-host-facts', facts], ['remote-host-facts-linux', factsLinux], ['remote-host-facts-macos', factsMac]] as const) {
      const named = j.steps.filter((s) => REACH_STEP.test(String(s.name)))
      const scenarios = named.map((s) => /reach ([\w-]+)\s*$/.exec(String(s.run ?? ''))?.[1]).filter((x): x is string => !!x)
      seen[id] = scenarios
      expect(new Set(scenarios).size, `${id}: a scenario twice`).toBe(scenarios.length)
      for (const s of scenarios) expect(table, `${id}: ${s}`).toMatch(new RegExp(`^  '?${s}'?: `, 'm'))
      for (const s of named) {
        expect(s.if, String(s.name)).toBe("!cancelled()")
        expect(typeof (s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name)).toBe('number')
      }
      const pings = j.steps.filter((s) => String(s.run ?? '').includes(`${FACTS_DRIVER} ping`))
      expect(pings.length, `${id}: its ping step`).toBe(1)
      // The readings are put in the same folder the summary and the upload read.
      expect(j.steps.indexOf(pings[0]), id).toBeLessThan(j.steps.indexOf(factsStep(j, 'Sum up the facts journal')))
      for (const s of named) expect(j.steps.indexOf(s), String(s.name)).toBeLessThan(j.steps.indexOf(factsStep(j, 'Sum up the facts journal')))
    }
    // Every scenario of the table runs somewhere, and the common ones run on all three systems.
    const all = new Set(Object.values(seen).flat())
    for (const m of table.matchAll(/^  '?([\w-]+)'?: /gm)) expect(all.has(m[1]), `the table's ${m[1]} runs in no job`).toBe(true)
    for (const s of ['name', 'closed', 'silent', 'accept-close', 'accept-reset', 'accept-silent', 'wrong-key', 'jump-closed', 'cut-close']) {
      for (const [id, list] of Object.entries(seen)) expect(list, `${id}: ${s}`).toContain(s)
    }
    // Facts the journal may hold, none of which a leg must answer: a scenario that cannot be made on a system reads "not made", not "not measured".
    for (const e of factsLegs()) expect(e.facts, e.leg).not.toMatch(/F2[34]/)
    expect(factsStep(factsLinux, 'Sum up the facts journal').env?.FACTS_EXPECT).toBe('F21')
    expect(factsStep(factsMac, 'Sum up the facts journal').env?.FACTS_EXPECT).toBeUndefined()
    expect(driver).toContain("answer: `not made: ${r.notMade}`")
  })

  // 2.1.3-beta.42, lane MACP41, stage 7: fact F25, what the Check's setup script reads on each system (src/shared/machine-setup.ts), run as the app
  // runs it on the runner itself. Evidence for what each runner read, never a gate: a leg is not told it must answer it.
  it('F25: each of the three jobs runs the setup step once, whatever happened, with a limit of its own, before its summary; no leg must answer it', () => {
    const driver = read(FACTS_DRIVER)
    expect(driver).toContain("else if (command === 'setup') setup()")
    expect(driver).toContain("'tests/live/remote-setup-facts.live.ts'")
    expect(read('tests/live/remote-setup-facts.live.ts')).toContain('FACTS_SETUP_FILE')
    for (const [id, j] of [['remote-host-facts', facts], ['remote-host-facts-linux', factsLinux], ['remote-host-facts-macos', factsMac]] as const) {
      const steps = j.steps.filter((s) => String(s.run ?? '').includes(`${FACTS_DRIVER} setup`))
      expect(steps.length, `${id}: its setup step`).toBe(1)
      expect(steps[0].if, id).toBe('!cancelled()')
      expect(typeof (steps[0] as { 'timeout-minutes'?: unknown })['timeout-minutes'], id).toBe('number')
      expect(j.steps.indexOf(steps[0]), id).toBeLessThan(j.steps.indexOf(factsStep(j, 'Sum up the facts journal')))
    }
    for (const e of factsLegs()) expect(e.facts, e.leg).not.toMatch(/F25/)
    expect(factsStep(factsLinux, 'Sum up the facts journal').env?.FACTS_EXPECT).toBe('F21')
    // It changes nothing on the runner: the live file runs the app's script and reads each tool; no write, no service control, no power setting.
    const live = read('tests/live/remote-setup-facts.live.ts')
    expect(live).not.toMatch(/Set-Service|Start-Service|Stop-Service|\/change|\/setacvalueindex|\/setdcvalueindex|pmset -a|pmset -b|pmset -c|launchctl (load|unload|bootstrap|bootout|kickstart|enable|disable)|systemctl(?! is-enabled sleep\.target suspend\.target)|sudo/)
  })

  it('F23 and F24 reach no machine that is not the runner itself: the loopback, its own sshd, or an address reserved for documentation', () => {
    const driver = read(FACTS_DRIVER)
    const start = driver.indexOf('// ---------------------------------------------------------------- F23 and F24')
    const block = driver.slice(start, driver.indexOf('const command = process.argv[2]'))
    expect(block.length).toBeGreaterThan(2000)
    // Every IPv4 literal in the scenarios, the ping file and the steps is 127.0.0.1 or in 192.0.2.0/24 (RFC 5737); every name is nosuch.invalid or the runner's.
    const ping = read('tests/live/remote-ping-facts.live.ts')
    const yml = read('.github/workflows/ci.yml')
    const steps = yml.slice(yml.indexOf('# 2.1.3-beta.42 (lane REACH41, PR 1): facts F23 and F24'), yml.indexOf('  remote-helper-e2e:\n'))
    for (const [what, text] of [['the driver', block], ['the ping file', ping], ['ci.yml', steps]] as const) {
      const addresses = [...text.matchAll(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g)].map((m) => m[1])
      for (const a of addresses) expect(a === '127.0.0.1' || a.startsWith('192.0.2.') || a === '0.0.0.0', `${what}: ${a}`).toBe(true)
    }
    expect(block).toContain("const DOC = (n) => `192.0.2.${n}`")
    expect(block).toContain("'nosuch.invalid'")
    expect(ping).toContain("'2001:db8::1'")
    // Every address made on the runner is listed for its own removal: the route, rule, device and namespace each have an undo in the same scenario.
    for (const [make, undo] of [['ip route add unreachable', 'ip route del unreachable'], ['ip route add prohibit', 'ip route del prohibit'], ['route -n add -host', 'route -n delete -host'], ['New-NetFirewallRule', 'Remove-NetFirewallRule'], ['iptables -I OUTPUT', 'iptables -D OUTPUT'], ['ip netns add', 'ip netns del'], ['ip link add', 'ip link del'], ['ifconfig feth0 create', 'ifconfig feth0 destroy']]) {
      expect(block, make).toContain(make)
      expect(block, undo).toContain(undo)
    }
    // Nothing of the runner's own is read from outside: no network call but ssh and ping to the above, and nothing is written outside the readings folder.
    expect(block).not.toMatch(/https?:\/\//)
    expect(JSON.stringify(factsLinux.permissions) + JSON.stringify(factsMac.permissions)).toBe('{"contents":"read"}{"contents":"read"}')
  })

  it('keeps the journal: the summary and the upload run whatever happened, the upload takes the readings folder only, and the summary is told what to expect', () => {
    for (const [j, name] of [[facts, 'remote-host-facts-${{ matrix.leg }}'], [factsLinux, 'remote-host-facts-linux-x64'], [factsMac, 'remote-host-facts-macos-arm64']] as const) {
      const summary = factsStep(j, 'Sum up the facts journal')
      expect(summary.if).toBe('always()')
      expect(String(summary.run).trim()).toBe(`node ${FACTS_DRIVER} summary`)
      expect(summary.env?.FACTS_OUT).toBe(FACTS_OUT)
      const upload = factsStep(j, 'Upload the facts journal')
      expect(upload.if).toBe('always()')
      expect(upload.with).toEqual({ name, path: FACTS_OUT, 'if-no-files-found': 'warn', 'retention-days': 14 })
      // Every step that names the readings folder names the same one.
      for (const s of j.steps) if (s.env?.FACTS_OUT !== undefined) expect(s.env.FACTS_OUT, String(s.name)).toBe(FACTS_OUT)
    }
    expect(factsStep(facts, 'Sum up the facts journal').env?.FACTS_EXPECT).toBe('${{ matrix.facts }}')
    expect(factsStep(facts, 'Keep the sshd log').if).toBe('always()')
  })

  it('masks every throwaway password before any use, and keeps passwords and keys out of the uploaded folder', () => {
    const setup = read(FACTS_SETUP)
    // The one place a password is made: the next line that names it is its mask.
    const made = setup.indexOf('$pw = ')
    expect(made).toBeGreaterThan(-1)
    expect(setup.indexOf('$pw = ', made + 1), 'one place makes a password').toBe(-1)
    const after = setup.slice(made + '$pw = '.length)
    const uses = [...after.matchAll(/\$pw\b/g)].map((m) => m.index ?? 0)
    expect(uses.length).toBeGreaterThan(1)
    expect(after.slice(uses[0] - 'Write-Host "::add-mask::'.length, uses[0] + 4)).toBe('Write-Host "::add-mask::$pw"')
    // Passwords and keys live under the runner's temp folder, beside the readings folder and not in it.
    expect(setup).toContain("$SecretDir = Join-Path $env:RUNNER_TEMP 'aicc-secrets'")
    expect(setup).toContain("$KeyDir = Join-Path $env:RUNNER_TEMP 'aicc-keys'")
    expect(setup).not.toMatch(/Join-Path \$Out '[^']*(?:\.pw|secret|key)/i)
    // The driver hands the askpass stand-in a password file's path, and never reads one itself.
    const driver = read(FACTS_DRIVER)
    expect(driver).not.toMatch(/readFileSync\([^)]*passwordFile/)
    // F21's keyring password: made in the step, masked on the next line, then given on standard input only.
    const f21 = String(factsStep(factsLinux, 'F21: read').run).split('\n').map((l) => l.trim())
    const pw = f21.findIndex((l) => l.startsWith('pw=$('))
    expect(pw).toBeGreaterThan(-1)
    expect(f21[pw + 1]).toBe('echo "::add-mask::$pw"')
    for (const l of f21.slice(pw + 2).filter((x) => x.includes('$pw'))) expect(l, l).toMatch(/^with=\$\(printf '%s' "\$pw" \| /)
  })

  it('reads what it measured: each tagged line the scripts write carries a value, the outer shell is read by the account WMI answers, and an upload waits for the script', () => {
    const driver = read(FACTS_DRIVER)
    // The C1 module's `field` reads `<tag> <value>` lines only: a bare tag
    // read as no answer (F2's encodings and F7 in run 47488515976).
    expect(driver).not.toMatch(/WriteLine\('AICC-[A-Z0-9-]+'\)/)
    // A standard account's ssh logon is refused WMI (run 47488515976).
    expect(driver).toContain("const outer = await outerShell(acct('administrator'))")
    // F4: nothing is written before the script's ready line, except in the one round that says so.
    expect(driver).toContain("result.ready = await until(() => text.includes('AICC-READY'), 30_000)")
    expect(driver).toContain("rounds.push(await uploadRound(std, 'lines', small, true))")
    // F7: a command too long for this client to start ssh.exe with is a
    // refusal by the client, not an error that loses the shell's answer
    // (run 47492226127: "spawn ENAMETOOLONG" under every outer shell).
    expect(driver).toContain("if (err?.code !== 'ENAMETOOLONG') throw err")
    expect(driver).toContain("by: 'this Windows client'")
    // The second recipe names the account by its own name (an ordered table has no `name`).
    const setup = read(FACTS_SETUP)
    expect(setup).toContain('$psi.UserName = $Account.user')
    expect(setup).not.toMatch(/\$Account\.name\b/)
  })

  it('F4 reads the upload three ways: the console stream, a .NET reader made for overlapped reads, and a native child, and its answer names each', () => {
    // The first answer tried .NET's console stream only, a plain synchronous
    // read, on a handle F4's own probe reads as overlapped; F5.1's Node child
    // read the same handle exactly (review of run 47493358065). The fact is
    // about the reader as much as the transport, so each reader is measured.
    const driver = read(FACTS_DRIVER)
    const block = /const UPLOAD_READERS = \{([\s\S]*?)\n\}\n/.exec(driver)?.[1] ?? ''
    const readers = [...block.matchAll(/^ {2}'?([\w-]+)'?: \[/gm)].map((m) => m[1])
    expect(readers).toEqual(['lines', 'raw', 'overlapped-lines', 'overlapped-raw', 'native'])
    const f4 = /async function f4Shell[\s\S]*?\n\}\n/.exec(driver)?.[0] ?? ''
    for (const r of readers) expect(f4, r).toContain(`'${r}'`)
    for (const r of ['overlapped-lines', 'overlapped-raw', 'native']) expect(f4, r).toMatch(new RegExp(`uploadRound\\(std, '${r}', (?:d|data), false\\)`))
    // The overlapped reader: a FileStream with isAsync on the exec's own
    // standard input, the handle found by .NET calls only (C3: no Add-Type).
    const overlapped = /const OVERLAPPED_STDIN = \[([\s\S]*?)\n\]/.exec(driver)?.[1] ?? ''
    expect(overlapped).toContain("GetMethod('GetStdHandle', [Reflection.BindingFlags]'NonPublic, Static').Invoke($null, [object[]]@([int]-10))")
    expect(overlapped).toContain('[IO.FileStream]::new([Microsoft.Win32.SafeHandles.SafeFileHandle]::new($hIn, $false), [IO.FileAccess]::Read, 65536, $true)')
    expect(overlapped).not.toMatch(/Add-Type|DllImport/)
    // The native child is a Node file the bin folder holds, named by a value.
    expect(driver).toContain("writeFileSync(join(BIN, 'hash.cjs'), HASH)")
    expect(driver).toContain("`$aiccHash = ${psq(join(BIN, 'hash.cjs'))}`")
    expect(driver).toContain('const s = script(UPLOAD_READERS[reader], { values: VALUES() })')
    // Raw bytes for the raw readers, base64 lines for the rest (the native child's included).
    expect(driver).toContain("const RAW_READERS = ['raw', 'overlapped-raw']")
    expect(driver).toContain('const input = RAW_READERS.includes(reader) ? data : base64Lines(data)')
    // The answer names the reader of each round.
    const answer = /await each\('F4', [\s\S]*?\n/.exec(driver)?.[0] ?? ''
    for (const part of ['the console stream: 4 MiB as base64 lines ${upload(v.base64Lines)}', '64 KiB written before the script read ${upload(v.writtenFirst)}', 'a FileStream for overlapped reads: 4 MiB as base64 lines ${upload(v.overlapped.lines)}', 'a native child: 4 MiB as base64 lines ${upload(v.native)}']) expect(answer, part).toContain(part)
  })

  it('F1 says how the image had its sshd service before the set-up, beside how the set-up left it', () => {
    // On windows-11-arm the image had no sshd service; the first answer read
    // only the state after the set-up had added and started one ("Running").
    const driver = read(FACTS_DRIVER)
    const f1 = /async function f1\(\)[\s\S]*?\n\}\n/.exec(driver)?.[0] ?? ''
    expect(f1).toContain("const before = setup['F1-server']?.serviceBefore")
    expect(f1).toContain("const asFound = typeof before === 'string' ? before : before ? `${before.status}, ${before.startType}` : 'not read'")
    expect(f1).toContain("the service as found: ${asFound}; after the set-up: ${setup['F1-service']?.status}")
    expect(f1).not.toMatch(/; service \$\{setup\['F1-service'\]/)
    // The set-up reads it before it adds or starts anything.
    const setup = read(FACTS_SETUP)
    expect(setup).toContain("$f1.serviceBefore = if ($before) { [ordered]@{ status = \"$($before.Status)\"; startType = \"$($before.StartType)\" } } else { 'no sshd service' }")
  })

  it('F8 stops the measuring when a new logon is not back in FullLanguage after its machine variable is taken off, so no later fact answers wrongly', () => {
    const driver = read(FACTS_DRIVER)
    // Taken off, and checked by a new logon, whatever the machine-wide probe did.
    expect(driver).toMatch(/\} finally \{\s*off = program\(reg, \['delete', key, '\/v', '__PSLockdownPolicy', '\/f'\]\)[\s\S]*?after = await run\(std, probe\(\)\)\.catch\([\s\S]*?if \(lang\(after\) !== 'FullLanguage'\) stopped = `[^`]*`\s*\}/)
    // Each fact after that reads not measured, with the reason, before any measuring.
    expect(driver).toMatch(/async function fact\(id, measure\) \{\s*const t0 = Date\.now\(\)\s*if \(stopped\) \{\s*record\(id, 'not measured', \{ error: stopped \}\)\s*return\s*\}\s*try \{/)
    // The rounds under each outer shell are not started at all.
    expect(driver).toContain('if (stopped) shells = { error: stopped }\n  else try { shells = await perShell() }')
    // F8 is measured before every fact that signs in again after it.
    const order = [...driver.matchAll(/await fact\('([\w.]+)'/g)].map((m) => m[1])
    expect(order.indexOf('F8')).toBeGreaterThan(-1)
    expect(driver.indexOf("await fact('F8', f8)")).toBeLessThan(driver.indexOf('shells = await perShell()'))
  })

  it('reads an ssh that cannot be started as a fact not measured, never a crash: each place that starts ssh listens for its error event', () => {
    // Node reports ENOENT and the like as an 'error' event, not a throw; with
    // no listener the driver crashed and every fact after it went unrecorded.
    // (The accounts script's own case is run in windows-host-accounts.test.ts.)
    const driver = read(FACTS_DRIVER)
    const bodies = [...driver.matchAll(/\nfunction (\w+)\([^)]*\) \{[\s\S]*?\n\}\n/g)].filter((m) => m[1] !== 'sshSpawn' && m[0].includes('sshSpawn('))
    expect(bodies.map((m) => m[1])).toEqual(['ssh', 'uploadRound', 'echoRound'])
    for (const [body, name] of bodies) {
      expect(body, name).toContain('new Promise((resolve, reject) => {')
      expect(body, name).toMatch(/child\.on\('error', \(e\) => \{ [^}]*reject\(e\) \}\)/)
    }
    // F7 still tells a command this client cannot start ssh.exe with (a throw) from any other failure.
    expect(driver).toContain("if (err?.code !== 'ENAMETOOLONG') throw err")
  })
})

// Plan 2.1.3-beta.30, step L7.2 (C9): the
// Windows host legs, a job of their own on the same dispatch as the Linux and
// macOS jobs. Its first part sets each runner up as a Windows host and proves
// the sign-ins with a trivial script per account; no helper is connected yet.
const win = ci.jobs['remote-helper-e2e-windows']
const winLegs = (): Entry[] => win?.strategy?.matrix?.include ?? []
const winStep = (start: string): Step => {
  const s = win.steps.find((x) => String(x.name ?? '').startsWith(start))
  expect(s, `no step named "${start}..."`).toBeDefined()
  return s as Step
}
const WIN_OUT = '${{ runner.temp }}/remote-helper-e2e'
/** The Windows job's steps of step L7.6's windows-x64 run (lane L7 part 2e), in order, after F10's verdict and before the sshd log. */
const WIN_APP_STEPS = [
  'Build the app, and put the helpers beside it where it reads them (windows-x64 entry)',
  'Run the app machine check, the real app on this runner (windows-x64 entry, E1 to E9 and a saved password)',
  'Fail the app machine check when Playwright retried it, or a test did not pass',
]

describe('ci.yml: the Remote helper e2e Windows job, its first part (plan 2.1.3-beta.30, step L7.2)', () => {
  it('starts exactly when the Linux job does, and is none of the required checks, needed by no job, nor in release.yml or the release gate', () => {
    expect(win, 'ci.yml has no `remote-helper-e2e-windows` job').toBeDefined()
    expect(win.if).toBe(job.if)
    for (const action of ci.on.pull_request.types) expect(evalIf(win.if, pr(action, action === 'labeled' || action === 'unlabeled' ? 'ci-run' : undefined)), `pull_request ${action}`).toBe(false)
    expect(evalIf(win.if, push())).toBe(false)
    expect(evalIf(win.if, dispatch({ remote_helper_e2e: true }))).toBe(true)
    expect(evalIf(win.if, dispatch({ remote_helper_e2e: false }))).toBe(false)
    expect(evalIf(win.if, dispatch({ remote_host_facts: true }))).toBe(false)
    expect(String(win.name)).toBe('Remote helper e2e (${{ matrix.leg }})')
    for (const e of winLegs()) {
      const leg = String(win.name).replace('${{ matrix.leg }}', e.leg)
      expect(REQUIRED_CHECKS).not.toContain(leg)
      expect(leg.startsWith('Test (')).toBe(false)
      expect(TEST_JOB_RE.test(leg)).toBe(false)
    }
    expect(win.needs).toBeUndefined()
    expect(Object.values(ci.jobs).some((j) => ([] as unknown[]).concat(j.needs ?? []).includes('remote-helper-e2e-windows'))).toBe(false)
    expect(win['continue-on-error']).toBeUndefined()
    // Lane L7 part 2b: four rounds of the scenarios and the accounts' rounds on windows-x64.
    // 60 (lane L7 part 2b's fix round, review NIT 11; its second fix round,
    // the recheck's MINOR 4), with the reason and the jobs' real times beside it in ci.yml.
    expect(win['timeout-minutes']).toBe(60)
    expect(read('.github/workflows/ci.yml')).toContain('    # 60, not the first 40 (lane L7 part 2b\'s fix round, review NIT 11, and\n')
    expect(read('.github/workflows/ci.yml')).toContain('    # 31 s and 15 min 38 s in run 47631026768. With it, in run 47651022575:\n')
    // Lane L7 part 2e: with the app's build and the app machine check on windows-x64, the real times beside it too.
    expect(read('.github/workflows/ci.yml')).toContain('    # 16 min 19 s (x64: the build 30 s, the app machine check 69 s) and\n')
    // Part 2e's fix round (review NIT 6): the longest run so far named too, 17 min 27 s in run 47655196861
    // (and 17 min 23 s in run 47657288154), checked against CI's job start and end times.
    expect(read('.github/workflows/ci.yml')).toContain('    # 15 min 49 s (arm64); the longest of the runs up to 47657288154: the x64\n    # job of run 47655196861, 17 min 27 s (the build 32 s, the app machine\n    # check 71 s; arm64 12 min 38 s), and 17 min 23 s in run 47657288154.\n')
    // Beta.36: one step has a limit of its own, the Windows host live file's
    // (20 min; it takes 5 to 10 when well), so a hang ends the step while the
    // runner lives and its log is kept. Every other step has none.
    for (const s of win.steps) expect((s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name)).toBe(s === winStep('Run the Windows host live file') ? 20 : undefined)
    // The one input names it (plan section 5: one dispatch input for all legs).
    expect(String((ci.on.workflow_dispatch.inputs.remote_helper_e2e as { description?: string }).description)).toContain('remote-helper-e2e-windows, one per Windows host system')
    // Placed directly after the macOS job and before the Helper job.
    const ids = Object.keys(ci.jobs)
    expect(ids.indexOf('remote-helper-e2e-windows')).toBe(ids.indexOf('remote-helper-e2e-macos') + 1)
    expect(ids.indexOf('helper')).toBe(ids.indexOf('remote-helper-e2e-windows') + 1)
  })

  it('runs one entry per Windows system, each on its own runner, named by its row, the host\'s own answer and its Rust target', () => {
    expect(win['runs-on']).toBe('${{ matrix.runner }}')
    expect(win.strategy?.['fail-fast']).toBe(false)
    expect(Object.keys(win.strategy?.matrix ?? {})).toEqual(['include'])
    expect(winLegs()).toEqual([
      { leg: 'windows-x64', runner: 'windows-2025', row: 'windows-x64', arch: 'AMD64', target: 'x86_64-pc-windows-msvc' },
      { leg: 'windows-arm64', runner: 'windows-11-arm', row: 'windows-arm64', arch: 'ARM64', target: 'aarch64-pc-windows-msvc' },
    ])
    expect(win.env).toEqual({ REMOTE_HELPER_ROW: '${{ matrix.row }}', REMOTE_HELPER_ARCH: '${{ matrix.arch }}', REMOTE_HELPER_TARGET: '${{ matrix.target }}', CARGO_TERM_COLOR: 'never', CARGO_INCREMENTAL: '0' })
  })

  it('only reads: read permissions, no secret, a checkout that leaves no token, actions pinned by commit, no expression in a shell line', () => {
    expect(win.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(win)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = win.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    for (const u of win.steps.filter((s) => s.uses).map((s) => String(s.uses))) expect(u, u).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of win.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
    expect(JSON.stringify(win.env ?? {})).not.toContain('runner.')
  })

  it('builds the helper and the fake CLI with the lock file (a debug build: nothing is packaged), then sets the runner up with the shared script', () => {
    const order = ['Install dependencies', 'Install the pinned Rust toolchain', 'Build the helper and the fake CLI (debug)', 'Set up the localhost sshd', "Resolve this runner's Claude Code package", 'Install Claude Code 2.1.332 into its own prefix', 'Locate the installed Claude Code', 'Put the fake CLI and the stand-in Codex', 'Sign in as each account', 'Run the Windows host live file', 'Fail the Windows host live file', 'Keep the sshd log', 'List the set-up readings', 'Upload the two programs and the readings']
    const at = order.map((n) => win.steps.indexOf(winStep(n)))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(win.steps[win.steps.length - 1]).toBe(winStep('Upload the two programs and the readings'))
    const build = winStep('Build the helper and the fake CLI (debug)')
    expect(build['working-directory']).toBe('helper')
    expect(String(build.run)).toContain('cargo build --locked --bin aicc-helper --bin aicc-fake-cli\n')
    // Nothing is packaged or released: the one manifest written is the app machine check's dev run's (lane L7 part 2e), --only-present.
    const appBuild = winStep('Build the app, and put the helpers beside it')
    expect(JSON.stringify(win.steps.filter((s) => s !== appBuild))).not.toMatch(/--release|check-pe-imports|write-helper-manifest/)
    expect(String(appBuild.run)).not.toMatch(/--release|--package|check-pe-imports/)
    expect(String(appBuild.run).match(/write-helper-manifest/g)).toEqual(['write-helper-manifest'])
    expect(linesOf(appBuild)).toContain('node scripts/write-helper-manifest.mjs --only-present')
    const setup = winStep('Set up the localhost sshd')
    expect(setup.shell).toBe('powershell')
    expect(String(setup.run).trim()).toBe("& .\\tests\\live\\windows-host-setup.ps1 -Out $env:REMOTE_HELPER_OUT -Leg $env:REMOTE_HELPER_ROW")
    expect(setup.env).toEqual({ REMOTE_HELPER_OUT: WIN_OUT })
    // The live file is the legs' own (step L7.3), run again on windows-arm64
    // under x64 Node (step L7.8); from lane L7 part 2b's fix round the restart
    // check (E9, F11, and F10 in its own run) and the password check (E10).
    expect(win.steps.filter((s) => /\bvitest(?![-\w.])/.test(String(s.run ?? ''))).map((s) => String(s.name))).toEqual(['Run the Windows host live file', 'Run the restart check on the Windows host (E9, fact F11)', 'Run the clipboard paste check on the Windows host (real Claude Code 2.1.332 and real Codex 0.157.1)', 'Run the password sign-in check on the Windows host (E10)', "Run the Windows host live file's x64 Node round (step L7.8)", "Run fact F10's one start as the apostrophe-profile account with Git for Windows there (lane L7 part 2f's fix round)", 'Run the restart check with Git for Windows hidden (fact F10)', "Run fact F10's restart check again as the apostrophe-profile account, Git for Windows still hidden (lane L7 part 2f)"])
  })

  it('runs the legs\' own live file (step L7.3) under PowerShell 7 on the system ssh, whatever an earlier step did, and fails when no test ran or one did not pass', () => {
    const live = winStep('Run the Windows host live file')
    expect(live.if).toBe('${{ !cancelled() }}')
    expect(live.shell).toBe('pwsh')
    expect(live.env).toEqual({ REMOTE_HELPER_HOSTS: `${WIN_OUT}/windows-hosts.json`, REMOTE_HELPER_OUT: WIN_OUT, REMOTE_HELPER_BIN: 'helper/target/debug/aicc-helper.exe', REMOTE_HELPER_FAKE_CLI_DIR: 'C:\\aicc-e2e\\bin' })
    // Lane L7 part 2b: the helper the job built, and the fake CLI's folder the accounts step put on each throwaway account's Path.
    expect(String(winStep('Build the helper and the fake CLI (debug)').run)).toContain('./target/debug/aicc-helper.exe version')
    expect(live.env?.REMOTE_HELPER_FAKE_CLI_DIR).toBe(winStep('Sign in as each account').env?.ACCOUNT_BIN)
    // Beta.36: the live file's command is the same line, run once, its exit
    // code the step's; a watcher started first prints a block each 60 s and
    // ends with the step (a stop file, the step's PowerShell gone, or 1230 s),
    // and its own failure is only a warning.
    const vitestLine = 'npx vitest run --config vitest.live.config.ts tests/live/remote-windows-host.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$env:REMOTE_HELPER_OUT/vitest-windows-host.json"'
    const liveLines = linesOf(live)
    expect(liveLines.filter((l) => /\bvitest\b/.test(l) && !l.startsWith('#'))).toEqual([vitestLine])
    expect(liveLines[liveLines.indexOf(vitestLine) + 1]).toBe('$code = $LASTEXITCODE')
    expect(liveLines[liveLines.length - 1]).toBe('exit $code')
    expect(liveLines.filter((l) => /^exit\b/.test(l))).toEqual(['exit $code'])
    expect(String(live.run)).toContain("\"`\"$watchStop`\"\", 1230)")
    expect(String(live.run)).toContain("} catch { Write-Host \"::warning::the step's watcher did not start: $($_.Exception.Message)\" }")
    expect(String(live.run)).toContain("if ($watcher -and -not $watcher.WaitForExit(30000)) { Stop-Process -Id $watcher.Id -Force -ErrorAction SilentlyContinue }")
    // Lane HOSTKILL, review round: the step waits 30 s for the watcher to
    // print its end block, and a block makes three CIM calls, each of which
    // could wait its own 20 s on a stuck WMI (60 s), so the end block was
    // lost in exactly the case it is for. A block takes its CIM wait as a
    // parameter: 20 s for the start and each tick as before, 5 s for the end
    // block (15 s at most, after the 5 s the watcher sleeps between looks).
    expect(liveLines).toContain('function Write-Block([string]$why, [int]$CimSeconds = 20) {')
    expect(liveLines).toContain("if (Test-Path -LiteralPath $StopFile) { Write-Block 'end' 5; return }")
    expect(liveLines).toContain("Write-Block 'start'")
    expect(liveLines).toContain("if (((Get-Date) - $script:lastAt).TotalSeconds -ge 60) { Write-Block 'tick' }")
    const timeouts = liveLines.flatMap((l) => l.match(/-OperationTimeoutSec (?:\$CimSeconds|\d+)/g) ?? [])
    // Three in the block (its process list, memory, CPU) and the ancestry's one at 20.
    expect(timeouts.filter((t) => t === '-OperationTimeoutSec $CimSeconds')).toHaveLength(3)
    expect(timeouts.filter((t) => t === '-OperationTimeoutSec 20')).toHaveLength(1)
    expect(timeouts).toHaveLength(4)
    // Lane HOSTKILL: the runner's ancestry, printed once before anything
    // else: a bounded read (20 s, at most 24 processes up), each process's
    // name, id and alive, ending at a gone or reused parent id; its failure
    // is a warning only.
    expect(liveLines.slice(0, 2)).toEqual(['try {', '$ancRows = @{}'])
    expect(liveLines.indexOf("Write-Host ('[ancestry] ' + ($ancLine -join ' < '))")).toBeLessThan(liveLines.indexOf("$watchDir = Join-Path $env:RUNNER_TEMP 'host-live-watch'"))
    expect(liveLines).toContain("foreach ($w in (Get-CimInstance -ClassName Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate -OperationTimeoutSec 20)) { $ancRows[[int]$w.ProcessId] = $w }")
    expect(liveLines).toContain('for ($i = 0; $i -lt 24; $i++) {')
    expect(liveLines).toContain('if ($null -eq $w) { $ancLine.Add("$ancId gone"); break }')
    expect(liveLines).toContain('if ($null -ne $ancChild -and $w.CreationDate -gt $ancChild.CreationDate) { $ancLine.Add("$ancId reused: now $($w.Name), made after its child"); break }')
    expect(liveLines).toContain('$ancLine.Add("$($w.Name) $ancId alive")')
    expect(liveLines).toContain("} catch { Write-Host \"::warning::the runner's ancestry was not read: $($_.Exception.Message)\" }")
    const ran = winStep('Fail the Windows host live file')
    expect(win.steps.indexOf(ran)).toBe(win.steps.indexOf(live) + 1)
    expect(ran.if).toBe('${{ !cancelled() }}')
    expect(ran.shell).toBe('pwsh')
    expect(ran.env).toEqual({ REPORT: `${WIN_OUT}/vitest-windows-host.json` })
    expect(String(ran.run).trim()).toBe('node scripts/ci/vitest-ran.mjs $env:REPORT')
    // The file reads its Windows leg, refuses any host but the runner's own,
    // and registers the row's check only once the helper table has the row:
    // a skipped test would read as one that did not pass (vitest-ran.mjs).
    const file = read('tests/live/remote-windows-host.live.ts')
    expect(file).toContain('const LEG = windowsLegOf()')
    expect(file).toContain('checkTarget(String(hosts.host), ')
    expect(file).toContain("if (hosts.host !== '127.0.0.1') throw new Error(")
    expect(file).toContain('if (LEG.row) {')
    // The row's system by equality, as plan C8 selects a row: no case folded away.
    expect(file).toContain("expect(row.os).toBe('Windows')")
    expect(file).not.toMatch(/row\.os\)?\)\.toMatch\(/)
    expect(file).not.toMatch(/\.(?:skip|skipIf|todo|only)\(/)
    for (const id of ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E11', 'E12']) expect(file).toContain(`{ id: '${id}', what: `)
    // The summary names each scenario not run yet, from the file's readings.
    expect(String(winStep('List the set-up readings').run)).toContain("'windows-host-readings.json'")
    expect(file).toContain('const MUTANTS: ReadonlySet<string> = new Set<string>([])')
  })

  // Run 48195568386 (windows-arm64, lane L17b's fix round) failed in the set-up, at the system's ssh-keyscan:
  // "choose_kex: unsupported KEX method sntrup761x25519-sha512@openssh.com". Its sshd was the pinned download that
  // replaced a capability install that did not finish, and it had answered on both ports a moment before (the
  // set-up's own F1-service line). That is no race, so no wait or retry mends it: the host key is read from the key
  // file the config names, once sshd answers on both ports, and written as a scan writes it.
  it('puts the host key in known_hosts from sshd\'s own key file once it answers on both ports: no ssh-keyscan on Windows, whose system client can be older than the sshd put in (run 48195568386)', () => {
    const setup = read('tests/live/windows-host-setup.ps1')
    // The wait for sshd: each port tried 40 times, half a second apart, and a line naming what did not answer.
    const wait = setup.indexOf('function Test-Port([int] $Port) {')
    expect(wait).toBeGreaterThan(0)
    expect(setup.slice(wait, wait + 400)).toContain('for ($i = 0; $i -lt 40; $i++) {')
    expect(setup.slice(wait, wait + 400)).toContain('Start-Sleep -Milliseconds 500')
    const answered = setup.indexOf("if (-not ($listening.port22 -and $listening.port2223)) { throw ('sshd does not answer: ' + (ConvertTo-Json -Compress $listening)) }")
    expect(answered).toBeGreaterThan(wait)
    // The key is read after it, from the file the config's HostKey names, tried 20 times at most, and a line when none reads.
    const keyFile = setup.indexOf("$hostKeyFile = Join-Path $SshData 'ssh_host_ed25519_key.pub'")
    expect(keyFile).toBeGreaterThan(answered)
    expect(setup).toContain("'HostKey __PROGRAMDATA__/ssh/ssh_host_ed25519_key',")
    expect(setup).toContain('for ($i = 0; $i -lt 20 -and -not $hostKey; $i++) {')
    expect(setup).toContain("if (-not $hostKey) { throw ('no ssh-ed25519 host key in ' + $hostKeyFile + ' with sshd answering on both ports') }")
    // Both ports get the line a scan writes: the bare address for 22, [address]:port for the other.
    expect(setup).toContain("$address = if ($port -eq 22) { '127.0.0.1' } else { '[127.0.0.1]:' + $port }")
    expect(setup).toContain('[IO.File]::AppendAllText($known, ($address + \' \' + $hostKey + "`n"), $Utf8)')
    // No scan program runs in the script, and no Windows step of ci.yml runs one: the two set-up steps run this script and nothing else.
    expect(setup).not.toMatch(/\$SshKeyscan|ssh-keyscan\.exe|Invoke-\w+[^\n]*keyscan/i)
    const windowsSteps = Object.values(ci.jobs).flatMap((j) => j.steps).filter((s) => s.shell === 'powershell' || s.shell === 'pwsh')
    expect(windowsSteps.filter((s) => /ssh-keyscan/i.test(String(s.run ?? '')))).toEqual([])
    const setups = Object.values(ci.jobs).flatMap((j) => j.steps).filter((s) => /windows-host-setup\.ps1/.test(String(s.run ?? '')))
    expect(setups.map((s) => String(s.name))).toEqual(['Set up the localhost sshd, the throwaway accounts and the Restricted policy', 'Set up the localhost sshd, the throwaway accounts and the Restricted policy'])
    for (const s of setups) expect(String(s.run).trim()).toMatch(/^& \.\\tests\\live\\windows-host-setup\.ps1 -Out \$env:[A-Z_]+ -Leg \$env:[A-Z_]+$/)
  })

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026: any legal Windows
  // account name and folder works end to end, Sean O'Brien's included): the
  // set-up makes an account named with a space and an apostrophe, and one
  // whose profile folder holds them (made under such a name, then renamed to
  // a name the ssh command line takes); on windows-x64 both must sign in, the
  // first by an ssh config file's User (the ssh there refuses the name on its
  // command line, and the app says why, the session helper's own rule), the
  // second through the app's own ssh, its round running E8 (the hook and
  // status line commands through Git Bash, an apostrophe in them).
  it('makes the apostrophe-name and apostrophe-profile accounts and proves each on windows-x64: a sign-in by an ssh config file\'s User and the app\'s refusal in its words for the first, E1, E2, E8 and E7 for the second (lane L7 part 2f)', () => {
    const setup = read('tests/live/windows-host-setup.ps1')
    expect(setup).toMatch(/^ {2}'apostrophe-name' += "aicc O'Brien"\r?$/m)
    expect(setup).toMatch(/^ {2}'apostrophe-profile' += "aicc D'Arcy"\r?$/m)
    expect(setup).toContain("$RenamedApostrophe = 'aicc darcy'")
    expect(setup).toContain("$ProfileKeyRoles = @('space-name', 'apostrophe-name', 'apostrophe-profile')")
    expect(setup).toContain('Rename-LocalUser -Name $ap.user -NewName $RenamedApostrophe')
    expect(setup).toContain('foreach ($a in @($Accounts | Where-Object { $ProfileKeyRoles -notcontains $_.role })) {')
    // The profile made before the rename: the folder keeps the apostrophe.
    expect(setup.indexOf('$ap.profileFolder = New-ProfileOrNote $ap')).toBeLessThan(setup.indexOf('Rename-LocalUser -Name $ap.user -NewName $RenamedApostrophe'))
    // The ssh on this computer refuses the first's name on its command line; the session helper names it in a file of its own.
    expect(userNeedsFile("aicc O'Brien", [9, 5])).toBe(true)
    expect(userNeedsFile('aicc darcy', [9, 5])).toBe(false)
    expect(sshUserProblem("aicc O'Brien", [9, 5])).toBeNull()
    const file = read('tests/live/remote-windows-host.live.ts')
    expect(file).toContain("const ROUND_ACCOUNTS: readonly string[] = !X64_NODE_ROUND && LEG.id === 'windows-x64' ? ['administrator', 'non-ascii-name', 'space-name', 'non-ascii-profile', 'apostrophe-profile'] : []")
    expect(file).toContain("const mustSignIn = (role: string): boolean => role === 'standard' || role === 'administrator' || (LEG.id === 'windows-x64' && (role === 'apostrophe-name' || role === 'apostrophe-profile'))")
    expect(file).toContain('const r = byConfig ? onHostByConfig(a, TOOLS.hostFacts) : onHost(a, TOOLS.hostFacts)')
    expect(file).toContain('if (!mustSignIn(a.role) && r.status !== 0) continue')
    expect(file).toContain("const nameRefusedOnCommandLine = (a: Account): boolean => userNeedsFile(a.user, null)")
    const t1b = file.slice(file.indexOf("it('1b. "), file.indexOf("it('2. the Windows host tools"))
    expect(t1b).toContain("expect(String(g.stderr ?? '')).toContain('remote username contains invalid characters')")
    // 2.1.3-beta.44: the app's question is asked, and its own ssh signs in by the file that names the user.
    expect(t1b).toContain('expect(q.ok, JSON.stringify(q)).toBe(true)')
    expect(t1b).toContain("useKey(a)")
    expect(t1b).toContain("const r = await runScript(runner, { host: hosts.host, port: hosts.port, user: a.user }, 'probe'")
    expect(t1b).toContain('expect(res?.ok, JSON.stringify(reading.probe)).toBe(true)')
    expect(file).toContain("if (parity) await parityOn(r)")
    expect(file).toContain("const parity = role === 'apostrophe-profile'")
    expect(file).toContain("expect(cmd.hook('Stop'), 'the hook command gives the apostrophe in double quotes').toContain(`\"'\"`)")
    expect(String(winStep('List the set-up readings').run)).toContain("if ($r.'apostrophe-name') {")
  })

  it('runs step L7.8 on the windows-arm64 entry only: the x64 helper under emulation as a gate, then the live file\'s x64 Node round', () => {
    const arm = "${{ !cancelled() && matrix.leg == 'windows-arm64' }}"
    // Lane L7 part 2f's fix round: F10's one start with Git for Windows there, and its verdict, come before the hiding (pinned below).
    const order = ['Fail the password check', 'Build the x64 helper on Windows on Arm', 'Set up x64 Node beside the arm64 one', "Install the app's packages under x64 Node", "Run the Windows host live file's x64 Node round", 'Fail the x64 Node round', "Run fact F10's one start as the apostrophe-profile account with Git for Windows there", 'Fail the apostrophe-profile Git Bash run', 'Hide Git for Windows']
    const at = order.map((n) => win.steps.indexOf(winStep(n)))
    expect(at).toEqual(at.map((_, i) => at[0] + i))
    for (const n of order.slice(1, -3)) expect(winStep(n).if, n).toBe(arm)
    const emu = winStep('Build the x64 helper on Windows on Arm')
    expect(emu.shell).toBe('bash')
    expect(emu['working-directory']).toBe('helper')
    const run = String(emu.run)
    expect(run).toContain('set -euo pipefail')
    expect(run).toContain('cargo build --locked --bin aicc-helper --target x86_64-pc-windows-msvc')
    // A gate: an image that is not x64, or a version or self-test that does not exit 0, fails the step.
    expect(run).toContain('if(m!==0x8664||r.versionExit!==0||r.selftestExit!==0)process.exit(1)')
    expect(run).toContain('x64-helper-under-emulation.json')
    expect(winStep('Set up x64 Node beside the arm64 one').with).toEqual({ 'node-version': '24', architecture: 'x64' })
    expect(String(winStep("Install the app's packages under x64 Node").run)).toContain('npm ci --ignore-scripts')
    const x64 = winStep("Run the Windows host live file's x64 Node round")
    expect(x64.env).toEqual({ ...winStep('Run the Windows host live file').env, REMOTE_WINDOWS_ROUND: 'x64-node' })
    expect(String(x64.run)).toContain('tests/live/remote-windows-host.live.ts --retry=0')
    expect(String(x64.run)).toContain('vitest-windows-host-x64-node.json')
    expect(winStep('Fail the x64 Node round').env).toEqual({ REPORT: `${WIN_OUT}/vitest-windows-host-x64-node.json` })
    expect(String(winStep('Fail the x64 Node round').run).trim()).toBe('node scripts/ci/vitest-ran.mjs $env:REPORT')
    // The file refuses that round anywhere but under x64 Node on the windows-arm64 leg.
    const file = read('tests/live/remote-windows-host.live.ts')
    expect(file).toContain("const X64_NODE_ROUND = process.env.REMOTE_WINDOWS_ROUND === 'x64-node'")
    expect(file).toContain("if (X64_NODE_ROUND && (LEG.id !== 'windows-arm64' || process.arch !== 'x64')) throw new Error(")
    expect(String(winStep('List the set-up readings').run)).toContain("'windows-host-readings-x64-node.json'")
  })

  // 2.1.3-beta.39 (lane CPC39): a container config's own post-connect command runs on a Windows machine first, as a one-shot step of its
  // own through the real helper; each form the step takes (cmd.exe's one line and its file, Windows PowerShell's and PowerShell 7's encoded
  // script, Git Bash's wrapper) is run there by the live file's E14 round, under every shell the leg runs, after E13's.
  it('the Windows live file runs the machine step through the real helper under every shell it runs (E14): its status 0 and 3, the command on no process\'s command line, the cmd.exe file holding the command while it runs', () => {
    const file = read('tests/live/remote-windows-host.live.ts')
    expect(file).toContain("{ id: 'E14', what: ")
    expect(file).toContain('async function machineStepOn(r: Round, shell: ShellId): Promise<void> {')
    expect(file).toContain("it(`E14 a container config's post-connect command under ${SHELLS[shell].name} runs on the machine as a step of its own, and its exit status is what the tab is told`, async () => {")
    expect(file).toContain("ran('E14', r.name)")
    // Under every shell the leg runs: not gated to cmd.exe and Git Bash as E13 is.
    const at = file.indexOf("it(`E14 ")
    expect(file.slice(Math.max(0, at - 120), at)).not.toMatch(/if \(shell === /)
    // Both statuses are read, and the cmd.exe file form with its file.
    const round = file.slice(file.indexOf("const MARK = 'AICC-E14-MARK'"), file.indexOf('/** E6: a partner terminal opens'))
    expect(round).toContain('async function machineStepOn(r: Round, shell: ShellId): Promise<void> {')
    expect(round).toContain('expect(t.exit()).toBe(0)')
    expect(round).toContain('expect(t.exit()).toBe(3)')
    expect(round).toContain("expect(processesWith(MARK), 'the command is on no process command line').toEqual([])")
    expect(round).toContain("expect(fileText, 'the command file holds the command while the step runs').toContain(MARK)")
    // The step is the app's own (session.ts), never a form made here.
    expect(round).toContain('machineStepLaunchSpec(')
    expect(round).toContain('asStep: true')
  })

  it('runs the picture paste check (lane MACP41, stage 3) on both Windows legs after the restart check: the real Claude Code and Codex the job installed, its own report that must show a pass, never skipped', () => {
    const run = winStep('Run the clipboard paste check on the Windows host')
    expect([run.if, run.shell]).toEqual(['${{ !cancelled() }}', 'pwsh'])
    expect(run.env).toEqual({ REMOTE_HELPER_HOSTS: `${WIN_OUT}/windows-hosts.json`, REMOTE_HELPER_OUT: WIN_OUT, REMOTE_HELPER_BIN: 'helper/target/debug/aicc-helper.exe', REMOTE_PASTE_CLAUDE: '${{ steps.claudebin.outputs.bin }}', REMOTE_PASTE_CODEX: 'C:\\aicc-e2e\\codex\\codex.cmd' })
    expect(String(run.run).trim()).toBe('npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$env:REMOTE_HELPER_OUT/vitest-paste.json"')
    const verdict = winStep('Fail the paste check')
    expect([verdict.if, verdict.env]).toEqual(['${{ !cancelled() }}', { REPORT: `${WIN_OUT}/vitest-paste.json` }])
    expect(win.steps.indexOf(verdict)).toBe(win.steps.indexOf(run) + 1)
    expect(win.steps.indexOf(run)).toBe(win.steps.indexOf(winStep('Fail the restart check')) + 1)
    // A leg's summary reads its report.
    expect(String(winStep('List the set-up readings in the leg\'s summary').run)).toContain("@('vitest-paste.json', 'the paste check (real Claude Code and Codex: Alt+V, Snap, a cut link, two tabs at once)')")
    // The file asks for the Windows route's own things, by the leg: its bundle, its accounts, the model stand-in's forwarder.
    const live = read('tests/live/remote-paste.live.ts')
    for (const w of ['makeWindowsBundle(LEG.row.id, LEG.row, need(\'REMOTE_HELPER_BIN\'))', "...(WINDOWS ? { remoteOs: 'windows' } : {})", 'forwardTo(port)', "'Use non-admin sandbox'"]) expect(live, w).toContain(w)
  })

  it('runs the restart check (E9, fact F11) on both legs after the live file, then on windows-x64 the passphrase key and the password check (E10), each check followed by its own verdict (plan steps L7.5 and L7.9)', () => {
    const x64 = "${{ !cancelled() && matrix.leg == 'windows-x64' }}"
    const order = ['Fail the Windows host live file', 'Run the restart check on the Windows host', 'Fail the restart check', 'Run the clipboard paste check on the Windows host', 'Fail the paste check', 'Make a key with a passphrase', 'Run the password sign-in check on the Windows host', 'Fail the password check']
    const at = order.map((n) => win.steps.indexOf(winStep(n)))
    expect(at).toEqual(at.map((_, i) => at[0] + i))
    const restart = winStep('Run the restart check on the Windows host')
    expect([restart.if, restart.shell]).toEqual(['${{ !cancelled() }}', 'pwsh'])
    expect(restart.env).toEqual({ REMOTE_HELPER_HOSTS: `${WIN_OUT}/windows-hosts.json`, REMOTE_HELPER_OUT: WIN_OUT, REMOTE_HELPER_BIN: 'helper/target/debug/aicc-helper.exe', REMOTE_RESTART_CLAUDE: '${{ steps.claudebin.outputs.bin }}', REMOTE_RESTART_CODEX: 'C:\\aicc-e2e\\codex\\codex.cmd' })
    expect(String(restart.run).trim()).toBe('npx vitest run --config vitest.live.config.ts tests/live/remote-restart.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$env:REMOTE_HELPER_OUT/vitest-restart.json"')
    expect([winStep('Fail the restart check').if, winStep('Fail the restart check').env]).toEqual(['${{ !cancelled() }}', { REPORT: `${WIN_OUT}/vitest-restart.json` }])
    // Real Codex, pinned, into a prefix of its own (fact F11), before the access rule's step.
    const codex = winStep('Install Codex 0.157.1 into its own prefix')
    expect(codex.env).toEqual({ CODEX_VERSION: '0.157.1', PREFIX: 'C:\\aicc-e2e\\codex', NPM_CACHE: '${{ runner.temp }}/npm-rh-codex-cache' })
    expect(String(codex.run)).toContain('npm install --global --prefix "$PREFIX" --ignore-scripts --cache "$NPM_CACHE" --no-audit --no-fund "@openai/codex@$CODEX_VERSION"')
    expect(win.steps.indexOf(codex)).toBeLessThan(win.steps.indexOf(winStep('Put the fake CLI and the stand-in Codex')))
    // Each check's saved configs name the remote OS on a Windows leg: Add
    // offers a config only the helpers of the system it names (plan C12;
    // run 47619818077 stopped both checks at Add).
    const windowsConfig = "...(WINDOWS ? { remoteOs: 'windows' } : {})"
    expect(read('tests/live/remote-restart.live.ts').split(windowsConfig).length - 1).toBe(1)
    expect(read('tests/live/remote-password.live.ts').split(windowsConfig).length - 1).toBe(2)
    // The model stand-in's address the accounts step sets is the one the check forwards (plan C11).
    const check = read('tests/live/remote-restart.live.ts')
    // Run 47622189604: on a Windows leg the resumed launch's id is on the
    // .cmd CLI's exact line, not in argv; the unknown-key case names an
    // alias of 127.0.0.1, as `localhost` reaches ::1 first there.
    expect(check).toContain('expect(line).toContain(`"--resume" "${conversation}"`)')
    expect(read('tests/live/remote-password.live.ts')).toContain("const unknown = WINDOWS ? UNKNOWN_KEY_ALIAS : 'localhost'")
    // F11 (lane L7 part 2b's second fix round): its tab gets its config's own
    // options, and on windows-arm64 the version is read before the launch and
    // a launch that fails is noted as the reading, inside the reading's try.
    expect(check).toContain("codexOptions: { model: 'e2e-model', permissionsPreset: 'standard' }")
    const f11 = check.slice(check.indexOf("it('F11."), check.indexOf("it('5. End, then Remove'"))
    expect(f11.indexOf('reading.version = v.out.trim()')).toBeGreaterThan(f11.indexOf('try {'))
    expect(f11.indexOf('reading.version = v.out.trim()')).toBeLessThan(f11.indexOf('remoteLaunchOf('))
    expect(f11).toContain('reading.launch = (err as Error).message')
    // Lane L7 part 2b's third fix round (plan step L6.3): the launch takes a
    // Windows drive path (run 47631026768 read it refused on both legs), so
    // no refusal is a reading on windows-x64 any more, and the launch's hook
    // entry is asserted there in the form PowerShell reads, from the drive letter.
    // Lane L7 part 2e (part 2b's third recheck, NIT): anchored to the
    // launch's own catch, so the first-screen wait's throw below it cannot
    // stand in for it: the first `if (asserted) throw err` comes after the
    // launch's reading and before the launch is read as made.
    const launchCatch = f11.indexOf('reading.launch = (err as Error).message')
    const firstThrow = f11.indexOf('if (asserted) throw err')
    expect(launchCatch).toBeGreaterThan(0)
    expect(firstThrow).toBeGreaterThan(launchCatch)
    expect(firstThrow).toBeLessThan(f11.indexOf("reading.launch = 'made'"))
    expect(check).not.toContain('WINDOWS_HOOK_REFUSAL')
    expect(f11.indexOf("reading.launch = 'made'")).toBeGreaterThan(f11.indexOf('remoteLaunchOf('))
    expect(f11).toContain('if (asserted) expect(String(reading.hook)).toMatch(/command=([\'"])[A-Za-z]:\\/[^\'"]*\\/aicc-helper\\.exe hook\\1/)')
    // Lane L7 part 2e (plan step L6.3, lane L6's step carried here): on
    // windows-x64, real Codex through its npm shim as the space-name and the
    // non-ascii-profile accounts (each a set-up role), its hook value a TOML
    // multi-line literal on cmd.exe's line, its first screen drawn and it
    // still running; each account's reading in the leg's summary. The mutation
    // set is empty on a run that is not the mutation commit.
    const l63 = check.slice(check.indexOf("if (WINDOWS && !ONE_START && LEG.row?.id === 'windows-x64') {"))
    expect(l63).toContain("for (const role of ['space-name', 'non-ascii-profile', 'apostrophe-profile'] as const) {")
    expect(l63).toContain("if (role === 'apostrophe-profile') expect(String(reading.hook), 'the apostrophe escaped with a backtick').toContain(\"`'\")")
    expect(l63).toContain('remoteLaunchOf(codexVia(role), m, ')
    expect(l63).toContain('expect(plan.spec.argv[0]).toMatch(/\\\\cmd\\.exe$/i)')
    expect(l63).toContain(`expect(String(reading.hook)).toMatch(/command='''[A-Za-z]:\\/[^"]*'[^"]*\\/aicc-helper\\.exe hook''',/)`)
    expect(l63).toContain('expect(String(plan.spec.line)).toContain(` "${String(reading.hook)}"`)')
    expect(l63).toContain('expect(exit, JSON.stringify(reading)).toBeUndefined()')
    expect(l63).toContain('note(`L63-codex-${role}`, reading)')
    expect(check).toContain('const MUTANTS: ReadonlySet<string> = new Set<string>([])')
    const setupRoles = read('tests/live/windows-host-setup.ps1')
    for (const role of ['space-name', 'non-ascii-profile', 'apostrophe-profile']) {
      expect(setupRoles, role).toMatch(new RegExp(`^  '${role}' +=`, 'm'))
      expect(String(winStep('List the set-up readings').run), role).toContain(`'L63-codex-${role}'`)
    }
    const url = /const ACCOUNT_BASE_URL = '([^']+)'/.exec(check)?.[1]
    expect(JSON.parse(String(winStep('Sign in as each account').env?.ACCOUNT_VARIABLES))).toEqual({ ANTHROPIC_BASE_URL: url })
    // E10 on windows-x64: the key with a passphrase by the script, then the check.
    const pp = winStep('Make a key with a passphrase')
    expect([pp.if, pp.shell, String(pp.run).trim()]).toEqual([x64, 'pwsh', 'node tests/live/windows-passphrase-key.mjs'])
    const pw = winStep('Run the password sign-in check on the Windows host')
    expect([pw.if, pw.shell]).toEqual([x64, 'pwsh'])
    expect(pw.env).toEqual({ REMOTE_HELPER_HOSTS: `${WIN_OUT}/windows-hosts.json`, REMOTE_HELPER_BIN: 'helper/target/debug/aicc-helper.exe', REMOTE_PASSWORD_PORT: '2223', REMOTE_PASSPHRASE_HOST: 'aicc-passphrase', REMOTE_PASSPHRASE_FILE: '${{ runner.temp }}/aicc-secrets/passphrase', REMOTE_HELPER_OUT: WIN_OUT })
    expect(String(pw.run).trim()).toBe('npx vitest run --config vitest.live.config.ts tests/live/remote-password.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$env:REMOTE_HELPER_OUT/vitest-password.json"')
    expect([winStep('Fail the password check').if, winStep('Fail the password check').env]).toEqual([x64, { REPORT: `${WIN_OUT}/vitest-password.json` }])
    // No password and no passphrase on a command line of the job.
    for (const s of win.steps) expect(String(s.run ?? ''), String(s.name)).not.toMatch(/-N\s+["']?\$|passphrase\s*=\s*['"][0-9a-f]/i)
  })

  it('runs fact F10 last of the module checks on windows-x64: Git for Windows hidden, the restart check in its F10 mode, Git put back by a step that always runs, then its verdict, then the app machine check (lane L7 part 2e); no bash step after the hiding', () => {
    const x64 = "${{ !cancelled() && matrix.leg == 'windows-x64' }}"
    const order = ['Fail the x64 Node round', "Run fact F10's one start as the apostrophe-profile account with Git for Windows there", 'Fail the apostrophe-profile Git Bash run', 'Hide Git for Windows', 'Run the restart check with Git for Windows hidden', "Run fact F10's restart check again as the apostrophe-profile account", 'Put Git for Windows back', 'Fail the F10 run', 'Fail the apostrophe-profile F10 run', ...WIN_APP_STEPS, 'Keep the sshd log']
    const at = order.map((n) => win.steps.indexOf(winStep(n)))
    expect(at).toEqual(at.map((_, i) => at[0] + i))
    const hide = winStep('Hide Git for Windows')
    expect([hide.if, hide.shell]).toEqual([x64, 'pwsh'])
    expect(String(hide.run)).toContain('[IO.Directory]::Move($git, "$git.aicc-hidden")')
    const f10 = winStep('Run the restart check with Git for Windows hidden')
    expect(f10.if).toBe(x64)
    expect(f10.env).toEqual({ ...Object.fromEntries(Object.entries(winStep('Run the restart check on the Windows host').env ?? {}).filter(([k]) => k !== 'REMOTE_RESTART_CODEX')), REMOTE_RESTART_GIT_HIDDEN: '1' })
    expect(String(f10.run)).toContain('vitest-restart-git-hidden.json')
    const back = winStep('Put Git for Windows back')
    expect(back.if).toBe("always() && matrix.leg == 'windows-x64'")
    expect(String(back.run)).toContain('[IO.Directory]::Move("$git.aicc-hidden", $git)')
    expect(winStep('Fail the F10 run').env).toEqual({ REPORT: `${WIN_OUT}/vitest-restart-git-hidden.json` })
    // Lane L7 part 2f: the same run again, Git still hidden, as the
    // apostrophe-profile account (its profile folder holds an apostrophe),
    // its own report and verdict; the check names the account by role and
    // asserts the commands it ran gave the apostrophe in double quotes.
    const f10a = winStep("Run fact F10's restart check again as the apostrophe-profile account")
    expect(f10a.if).toBe(x64)
    expect(f10a.env).toEqual({ ...f10.env, REMOTE_RESTART_ACCOUNT: 'apostrophe-profile' })
    expect(String(f10a.run)).toBe(String(f10.run).replace('vitest-restart-git-hidden.json', 'vitest-restart-git-hidden-apostrophe.json'))
    expect(winStep('Fail the apostrophe-profile F10 run').if).toBe(x64)
    expect(winStep('Fail the apostrophe-profile F10 run').env).toEqual({ REPORT: `${WIN_OUT}/vitest-restart-git-hidden-apostrophe.json` })
    expect(String(winStep('Fail the apostrophe-profile F10 run').run).trim()).toBe('node scripts/ci/vitest-ran.mjs $env:REPORT')
    expect(String(winStep('List the set-up readings').run)).toContain("'restart-readings-git-hidden-apostrophe-profile.json'")
    // Lane L7 part 2f's fix round (the independent review's MAJOR): F10's one
    // start as the apostrophe-profile account with Git for Windows THERE, so
    // real Claude Code runs the commands (each with `"'"`) through Git Bash;
    // before the hiding, its own report and verdict, its line in the summary.
    const f10b = winStep("Run fact F10's one start as the apostrophe-profile account with Git for Windows there")
    expect([f10b.if, f10b.shell]).toEqual([x64, 'pwsh'])
    expect(f10b.env).toEqual({ ...Object.fromEntries(Object.entries(f10.env ?? {}).filter(([k]) => k !== 'REMOTE_RESTART_GIT_HIDDEN')), REMOTE_RESTART_ONE_START: '1', REMOTE_RESTART_ACCOUNT: 'apostrophe-profile' })
    expect(String(f10b.run)).toBe(String(f10.run).replace('vitest-restart-git-hidden.json', 'vitest-restart-git-bash-apostrophe.json'))
    const f10bVerdict = winStep('Fail the apostrophe-profile Git Bash run')
    expect([f10bVerdict.if, f10bVerdict.shell]).toEqual([x64, 'pwsh'])
    expect(f10bVerdict.env).toEqual({ REPORT: `${WIN_OUT}/vitest-restart-git-bash-apostrophe.json` })
    expect(String(f10bVerdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs $env:REPORT')
    expect(String(winStep('List the set-up readings').run)).toContain("@('vitest-restart-git-bash-apostrophe.json', ")
    expect(String(winStep('List the set-up readings').run)).toContain("'restart-readings-git-bash-apostrophe-profile.json'")
    const oneStart = read('tests/live/remote-restart.live.ts')
    expect(oneStart).toContain("const GIT_BASH_START = WINDOWS && !GIT_HIDDEN && process.env.REMOTE_RESTART_ONE_START === '1'")
    expect(oneStart).toContain('const ONE_START = GIT_HIDDEN || GIT_BASH_START')
    expect(oneStart).toContain("else expect(TOOLS.readExists(seen.out).get(gitBash), 'Git for Windows is there').toBe('file')")
    expect(oneStart).toContain("for (const kind of ['SessionStart', 'UserPromptSubmit', 'Stop']) expect(reading.kinds, shown).toContain(kind)")
    for (const block of ['if (WINDOWS && !ONE_START) {', '    if (!ONE_START) {', "if (WINDOWS && !ONE_START && LEG.row?.id === 'windows-x64') {"]) expect(oneStart, block).toContain(block)
    const checkFile = read('tests/live/remote-restart.live.ts')
    expect(checkFile).toContain("const ACCOUNT_ROLE = WINDOWS ? (process.env.REMOTE_RESTART_ACCOUNT || 'standard') : 'standard'")
    expect(checkFile).toContain('const std = WINDOWS ? accountOf(ACCOUNT_ROLE) : undefined')
    expect(checkFile).toContain("if (ACCOUNT_ROLE === 'apostrophe-profile') {")
    expect(checkFile).toContain("for (const c of commands) expect(c, c).toContain(`\"'\"`)")
    for (const s of win.steps.slice(win.steps.indexOf(hide))) expect(s.shell, String(s.name)).not.toBe('bash')
    // The check's F10 mode registers its own tests only (a skipped test would read as not passed).
    const check = read('tests/live/remote-restart.live.ts')
    expect(check).toContain("const GIT_HIDDEN = WINDOWS && process.env.REMOTE_RESTART_GIT_HIDDEN === '1'")
    expect(check).not.toMatch(/\.(?:skip|skipIf|todo|only)\(/)
    // The second recheck's NIT (lane L7 part 2b's third fix round): F10's
    // screen is read once its Stop hook has run (its event at the app, then
    // no longer shown running), so a failure of that hook alone is on it.
    const f10Test = check.slice(check.indexOf("it('F10."), check.indexOf("it('2. a Claude Code tab"))
    const settled = f10Test.indexOf("until('the Stop hook to be shown done'")
    expect(settled).toBeGreaterThan(f10Test.indexOf("until('the Stop hook\\'s event at the app'"))
    expect(settled).toBeGreaterThan(f10Test.indexOf("until('a hook event to name its conversation'"))
    expect(settled).toBeLessThan(f10Test.indexOf('reading.screen = await screenText(pty)'))
    expect(f10Test).toContain('expect(reading.stopHook, shown).toBeUndefined()')
  })

  it('installs the real Claude Code as the Linux job does, from its platform package with scripts off, into a prefix every account can read', () => {
    const install = winStep('Install Claude Code 2.1.332 into its own prefix')
    const linux = step('Install Claude Code 2.1.332 into its own prefix')
    expect(install.run).toBe(linux.run)
    expect(install.env).toMatchObject({ CLAUDE_VERSION: '2.1.332', CLAUDE_PACKAGE: '${{ steps.claudepkg.outputs.package }}', PREFIX: 'C:\\aicc-e2e\\claude' })
    expect(String(install.run)).toContain('--ignore-scripts')
    expect(winStep('Locate the installed Claude Code').env).toEqual({ CLAUDE_PACKAGE: '${{ steps.claudepkg.outputs.package }}', PREFIX: 'C:\\aicc-e2e\\claude' })
  })

  it('keeps the real Claude Code off the accounts\' Path, reached by its own path as on Linux, and says why (a recorded departure from L7.2\'s text)', () => {
    const prefix = String(winStep('Install Claude Code 2.1.332 into its own prefix').env?.PREFIX)
    const sign = winStep('Sign in as each account')
    const bin = String(sign.env?.ACCOUNT_BIN)
    const folder = (p: string) => p.replace(/\\+$/, '').toLowerCase()
    expect(folder(prefix)).not.toBe(folder(bin))
    expect(folder(prefix).startsWith(`${folder(bin)}\\`)).toBe(false)
    expect(folder(bin).startsWith(`${folder(prefix)}\\`)).toBe(false)
    // Nothing of the real CLI is copied into the accounts' folder; the sign-in step reaches it by its path.
    expect(String(winStep('Put the fake CLI').run)).not.toMatch(/claudebin|aicc-e2e\\claude/)
    expect(sign.env?.ACCOUNT_REAL_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    // The departure and its reason are written down beside the install step.
    const text = read('.github/workflows/ci.yml').replace(/\n\s*#\s*/g, ' ')
    expect(text).toContain('a second `claude` there would meet the fake claude.exe under the same name')
    expect(text).toContain('It is reached by its absolute path instead (ACCOUNT_REAL_CLAUDE below), as the Linux restart check reaches the real CLI (REMOTE_RESTART_CLAUDE)')
  })

  it('puts the fake CLI as claude.exe and the stand-in Codex as a shim in one folder every account can read, and nothing of the runner\'s own temp folder', () => {
    const put = String(winStep('Put the fake CLI and the stand-in Codex').run)
    expect(winStep('Put the fake CLI and the stand-in Codex').shell).toBe('pwsh')
    expect(put).toContain("Copy-Item -LiteralPath helper/target/debug/aicc-fake-cli.exe -Destination (Join-Path $bin 'claude.exe')")
    expect(put).toContain("Copy-Item -LiteralPath helper/probes/pv-codex-stand-in.cjs -Destination (Join-Path $bin 'pv-codex-stand-in.cjs')")
    expect(put).toContain("[IO.File]::WriteAllText((Join-Path $bin 'codex.cmd'), $shim")
    expect(put).toContain("& icacls.exe $root /grant '*S-1-5-32-545:(OI)(CI)RX' /T /Q")
    expect(put).not.toMatch(/RUNNER_TEMP|runner\.temp/)
  })

  it('signs in as each account with the accounts script, gives each throwaway account its Path and the model stand-in\'s loopback address, and checks the real Claude Code\'s version', () => {
    const sign = winStep('Sign in as each account')
    expect(sign.shell).toBe('pwsh')
    expect(String(sign.run).trim()).toBe('node tests/live/windows-host-accounts.mjs')
    expect(sign.if).toBeUndefined()
    expect(Object.keys(sign.env ?? {}).sort()).toEqual(['ACCOUNT_BIN', 'ACCOUNT_COMMANDS', 'ACCOUNT_REAL_CLAUDE', 'ACCOUNT_REAL_VERSION', 'ACCOUNT_VARIABLES', 'REMOTE_HELPER_OUT'])
    expect(sign.env?.REMOTE_HELPER_OUT).toBe(WIN_OUT)
    expect(sign.env?.ACCOUNT_BIN).toBe('C:\\aicc-e2e\\bin')
    const vars = JSON.parse(String(sign.env?.ACCOUNT_VARIABLES)) as Record<string, string>
    expect(Object.keys(vars)).toEqual(['ANTHROPIC_BASE_URL'])
    expect(vars.ANTHROPIC_BASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const commands = JSON.parse(String(sign.env?.ACCOUNT_COMMANDS)) as Array<{ command: string }>
    expect(commands.map((c) => c.command)).toEqual(['claude', 'codex'])
    expect(sign.env?.ACCOUNT_REAL_CLAUDE).toBe('${{ steps.claudebin.outputs.bin }}')
    expect(sign.env?.ACCOUNT_REAL_VERSION).toBe(winStep('Install Claude Code 2.1.332 into its own prefix').env?.CLAUDE_VERSION)
    // The script hands the askpass stand-in a password file's path, and reads none itself.
    const accounts = read('tests/live/windows-host-accounts.mjs')
    expect(accounts).not.toMatch(/readFileSync\([^)]*passwordFile/)
    expect(accounts).toContain("askpassEnv(ASKPASS, a.passwordFile, join(ASK_DIR, 'prompts.jsonl'))")
    // The administrator account (the runner's own) signs in, and from lane L7
    // part 2b's fix round (review MINOR 7) gets the fake CLI's folder and the
    // variable too, so its Check finds a CLI as the others' do.
    expect(accounts).not.toContain("if (a.role === 'administrator') continue")
    expect(accounts).toContain('the runner\'s own administrator account too, since lane')
    // Every tagged line it writes carries a value (the C1 module's `field` reads `<tag> <value>` only).
    expect(accounts).not.toMatch(/WriteLine\('AICC-[A-Z0-9-]+'\)/)
    // A logon's Path is the machine's, then the account's own: the folder is
    // required on it and each command found in it, never first on it.
    expect(accounts).toContain('if (pathAt < 0) bad.push(')
    expect(accounts).not.toMatch(/PATH-FIRST/)
  })

  it('keeps the readings: the sshd log and the summary whatever happened, and the upload last, each leg under its own name', () => {
    expect(winStep('Keep the sshd log').if).toBe('always()')
    const summary = winStep('List the set-up readings')
    expect(summary.if).toBe('always()')
    expect(String(summary.run)).toContain('$env:GITHUB_STEP_SUMMARY')
    expect(String(summary.run)).toContain("'ssh-program'")
    expect(String(summary.run)).toContain("'F1-server'")
    const upload = winStep('Upload the two programs and the readings')
    expect(upload.if).toBe('always()')
    expect(upload.with?.name).toBe('remote-helper-e2e-${{ matrix.leg }}')
    expect(String(upload.with?.path).split('\n').map((l) => l.trim()).filter(Boolean)).toEqual(['helper/target/debug/aicc-helper.exe', 'helper/target/debug/aicc-fake-cli.exe', WIN_OUT, 'test-results/**/launch-stall-*.json'])
  })
})

// Plan 2.1.3-beta.30, step L7.7 (section 5: the test "fails when a host row
// has no leg"; each new system lands with its own CI leg).
// Every row of the helper table is the row of exactly one entry of the three
// Remote helper e2e jobs, and every entry's row is one of the table's. Both
// Windows entries are pinned one by one above (step L7.2).
const E2E_JOBS = ['remote-helper-e2e', 'remote-helper-e2e-macos', 'remote-helper-e2e-windows'] as const
/** Every entry of the three jobs in `jobs`, with the job it is in. */
const e2eEntries = (jobs: Record<string, Job>): Array<{ job: string; entry: Entry }> =>
  E2E_JOBS.flatMap((id) => (jobs[id]?.strategy?.matrix?.include ?? []).map((entry) => ({ job: id, entry })))
/** The ids of the rows of `rows` that no entry of the three jobs names. */
function rowsWithoutLeg(jobs: Record<string, Job>, rows: readonly HostHelperRow[] = HOST_HELPER_ROWS): string[] {
  const named = new Set(e2eEntries(jobs).map((x) => x.entry.row))
  return rows.map((r) => r.id).filter((id) => !named.has(id))
}
/** Each entry whose row is not a row of `rows`, as `<job>: <leg> (<row>)`. */
function legsWithoutRow(jobs: Record<string, Job>, rows: readonly HostHelperRow[] = HOST_HELPER_ROWS): string[] {
  const ids = new Set<string>(rows.map((r) => r.id))
  return e2eEntries(jobs).filter((x) => !ids.has(x.entry.row)).map((x) => `${x.job}: ${x.entry.leg} (${x.entry.row})`)
}
/** The jobs with the entry of `row` taken out of `job`'s matrix, all else as in ci.yml. */
const without = (job: string, row: string): Record<string, Job> => {
  const copy = JSON.parse(JSON.stringify(ci.jobs)) as Record<string, Job>
  const m = copy[job].strategy!.matrix!
  m.include = (m.include ?? []).filter((e) => e.row !== row)
  return copy
}

describe('ci.yml: every row of the helper table has its own leg (plan 2.1.3-beta.30, step L7.7)', () => {
  it('names each row of the table in exactly one entry of the three Remote helper e2e jobs, and no entry names a row the table does not have', () => {
    expect(HOST_HELPER_ROWS.map((r) => r.id)).toEqual(['linux-x64', 'linux-arm64', 'darwin-arm64', 'darwin-x64', 'windows-x64', 'windows-arm64'])
    expect(rowsWithoutLeg(ci.jobs)).toEqual([])
    expect(legsWithoutRow(ci.jobs)).toEqual([])
    const rows = e2eEntries(ci.jobs).map((x) => x.entry.row)
    expect([...rows].sort()).toEqual(HOST_HELPER_ROWS.map((r) => r.id).sort())
    // Each row in the job of its own system.
    const jobOf = Object.fromEntries(e2eEntries(ci.jobs).map((x) => [x.entry.row, x.job]))
    for (const r of HOST_HELPER_ROWS) expect(jobOf[r.id], r.id).toBe({ Linux: 'remote-helper-e2e', Darwin: 'remote-helper-e2e-macos', Windows: 'remote-helper-e2e-windows' }[r.os])
  })

  it('goes red, naming the row, when an entry is taken out, a job is gone, the table gains a row with no leg, or an entry names a row the table does not have', () => {
    expect(rowsWithoutLeg(without('remote-helper-e2e-windows', 'windows-arm64'))).toEqual(['windows-arm64'])
    expect(rowsWithoutLeg(without('remote-helper-e2e', 'linux-arm64'))).toEqual(['linux-arm64'])
    expect(rowsWithoutLeg(without('remote-helper-e2e-macos', 'darwin-x64'))).toEqual(['darwin-x64'])
    const noWindowsJob = Object.fromEntries(Object.entries(ci.jobs).filter(([id]) => id !== 'remote-helper-e2e-windows'))
    expect(rowsWithoutLeg(noWindowsJob)).toEqual(['windows-x64', 'windows-arm64'])
    const newRow = { ...HOST_HELPER_ROWS[0], id: 'linux-riscv64', arches: ['riscv64'] } as unknown as HostHelperRow
    expect(rowsWithoutLeg(ci.jobs, [...HOST_HELPER_ROWS, newRow])).toEqual(['linux-riscv64'])
    const stray = JSON.parse(JSON.stringify(ci.jobs)) as Record<string, Job>
    stray['remote-helper-e2e'].strategy!.matrix!.include!.push({ ...legs()[0], leg: 'linux-riscv64', row: 'linux-riscv64' })
    expect(legsWithoutRow(stray)).toEqual(['remote-helper-e2e: linux-riscv64 (linux-riscv64)'])
  })
})

// Plan 2.1.3-beta.30, step L7.6: the real app
// (tests/e2e/remote-app-machine.spec.ts) through #519's E1 to E9, on the
// Linux job's linux-x64 entry and the macOS job's macos-arm64 entry, each
// after every module check of its entry; and step L7.9: on the linux-x64
// entry, a saved password through the app with a GNOME keyring backing
// Electron's storage (fact F21), and on the macos-arm64 entry the password
// check (tests/live/remote-password.live.ts) as the Linux job runs it, the
// direct proof of the app's askpass on macOS (step L4.1). From lane L7
// part 2e the spec runs on the Windows job's windows-x64 entry too, under
// PowerShell 7, with its saved password (DPAPI).
const APP_SPEC = 'tests/e2e/remote-app-machine.spec.ts'
/** 2.1.3-beta.38 (the upgrade migration): its real-app spec joins the app check's one Playwright run (a second run would clear the stall readings' folder first). */
const UPGRADE_SPEC = 'tests/e2e/upgrade-migration.spec.ts'
const LINUX_X64_UNLESS_CANCELLED = "${{ !cancelled() && matrix.leg == 'linux-x64' }}"
const WIN_X64_UNLESS_CANCELLED = "${{ !cancelled() && matrix.leg == 'windows-x64' }}"
const PW_VERDICT = 'node scripts/ci/playwright-no-retry.mjs "$REPORT"'
/** The verdict in PowerShell's words: there `"$REPORT"` is PowerShell's own (empty) variable, not the step's env. */
const PW_VERDICT_PWSH = 'node scripts/ci/playwright-no-retry.mjs $env:REPORT'
/** The verdict a step of shell `shell` must run. */
const verdictFor = (shell: unknown): string => (shell === 'pwsh' ? PW_VERDICT_PWSH : PW_VERDICT)
const PW_COMMAND = `npx playwright test ${APP_SPEC} ${UPGRADE_SPEC} --retries=0 --workers=1 --reporter=list,json`
const OUT_DIR = '${{ runner.temp }}/remote-helper-e2e'
/** The Linux job's steps of steps L7.6 and L7.9, in order, after the logind check's verdict and before the summary. */
const LINUX_APP_STEPS = [
  'Put logind back as the runner had it, for the app machine check (linux-x64 entry)',
  'actions/setup-python',
  'Build the app, and put the helpers beside it where it reads them (linux-x64 entry)',
  'Give the account a password of the run\'s for the app machine check, and the keyring one (linux-x64 entry)',
  'Run the app machine check, the real app on this runner (linux-x64 entry, E1 to E8 and a saved password)',
  'Fail the app machine check when Playwright retried it, or a test did not pass',
]
/** The macOS job's, after the restart check's verdict and before the summary (lane L7 part 2c: the password sshd first, then the app with a keychain of the run's). */
const MAC_APP_STEPS = [
  'Provision a password sshd beside it on the Mac (macos-arm64 entry)',
  'actions/setup-python',
  'Build the app, and put the helpers beside it where it reads them (macos-arm64 entry)',
  'Make a keychain of the run\'s, as the account\'s default, for the app machine check (macos-arm64 entry)',
  'Run the app machine check, the real app on this runner (macos-arm64 entry, E1 to E8 and a saved password)',
  'Fail the app machine check when Playwright retried it, or a test did not pass',
  'Put the account\'s default keychain and search list back, and delete the run\'s (macos-arm64 entry, always)',
  // The Linux job's own name for it, as YAML reads it (the whole of it).
  String(ci.jobs['remote-helper-e2e'].steps.find((s) => String(s.name ?? '').startsWith('Run the password sign-in check on the machine'))?.name),
  'Fail the password check when no test ran, or one did not pass',
]
/** A step's name, or for an action's step its action without the pin. */
const stepId = (s: Step) => String(s.name ?? String(s.uses ?? '').replace(/@.*$/, ''))
/** The run's lines, trimmed. */
const linesOf = (s: Step) => String(s.run ?? '').trim().split('\n').map((l) => l.trim())
/** The entry `leg` of the Linux job, or of the macOS job. */
const entry = (j: Job, leg: string): Entry => (j.strategy?.matrix?.include ?? []).find((e) => e.leg === leg) as Entry

/**
 * Each way a Playwright step of `steps` could pass without its tests
 * passing once: it is found by what it runs (`playwright test`), not by its
 * name. Retries off exactly once, one worker, a JSON report named by
 * PLAYWRIGHT_JSON_OUTPUT_NAME under the step's own REMOTE_HELPER_OUT (the
 * folder the job uploads), nothing that swallows a failure, and the step
 * after it the report's own verdict, in its shell's words (bash's, or on
 * Windows PowerShell 7's, the step's shell too), which runs after a red
 * check and on the same entries.
 */
function playwrightProblems(steps: Step[]): string[] {
  const problems: string[] = []
  steps.forEach((s, i) => {
    const run = String(s.run ?? '')
    if (!/\bplaywright\b[^\n]*\btest\b/.test(run)) return
    const name = String(s.name)
    if (run.split(/\s+/).filter((t) => t === '--retries=0').length !== 1 || (run.match(/--retries\b/g) ?? []).length !== 1) problems.push(`${name}: --retries=0 must be there exactly once`)
    if (!run.split(/\s+/).includes('--workers=1')) problems.push(`${name}: not one worker`)
    if (!/--reporter=\S*\bjson\b/.test(run)) problems.push(`${name}: does not write a json report`)
    if (/--pass-with-no-tests|\|\||\|\s*true\b|\bset \+e\b|\bexit\s+0\b|\$LASTEXITCODE\s*=|SilentlyContinue|\$ErrorActionPreference\s*=/i.test(run) || s['continue-on-error' as keyof Step] !== undefined) problems.push(`${name}: has a way to pass without the tests passing`)
    const report = String(s.env?.PLAYWRIGHT_JSON_OUTPUT_NAME ?? '')
    if (!report.startsWith(`${String(s.env?.REMOTE_HELPER_OUT)}/`) || s.env?.REMOTE_HELPER_OUT !== OUT_DIR) problems.push(`${name}: its report is not a file under its own REMOTE_HELPER_OUT`)
    const next = steps[i + 1]
    const verdict = verdictFor(s.shell)
    if (!next || String(next.run ?? '').trim() !== verdict) problems.push(`${name}: the step after it is not \`${verdict}\``)
    else if (next.shell !== s.shell) problems.push(`${name}: its verdict step runs in another shell (${String(next.shell)}, not ${String(s.shell)}), which reads its REPORT otherwise`)
    else {
      if (!String(next.if ?? '').includes('!cancelled()')) problems.push(`${name}: its verdict step does not run after a red check (needs !cancelled())`)
      if (String(next.if ?? '').replace('!cancelled() && ', '') !== String(s.if ?? '').replace('!cancelled() && ', '')) problems.push(`${name}: its verdict step does not run on the same entries`)
      if (next.env?.REPORT !== report) problems.push(`${name}: its verdict step reads ${String(next.env?.REPORT)}, not its own report ${report}`)
      if (next['continue-on-error' as keyof Step] !== undefined) problems.push(`${name}: its verdict step may fail without failing the job`)
    }
  })
  return problems
}

describe('ci.yml: the real app on the linux-x64 and macos-arm64 entries (plan 2.1.3-beta.30, step L7.6), and the saved passwords (step L7.9)', () => {
  it('runs on the Linux job\'s linux-x64 entry only, after every module check and before the summary, in its order, whenever the job was not cancelled', () => {
    const ids = job.steps.map(stepId)
    // Lane L7 part 2f's fix round: after the session folder's real-shell rows, the journals script's, (lane LEG39) the tmux re-attach step's, (lane CPC39) the machine step's and (LEG39, PR 4) the opens-a-shell rows', which follow the logind check (pinned below).
    const start = ids.indexOf('Fail the opens-a-shell real-shell rows when no test ran, or one did not pass') + 1
    expect(start - 11).toBe(ids.indexOf('Fail the logind check when no test ran, or one did not pass'))
    expect(ids.slice(start, start + LINUX_APP_STEPS.length)).toEqual(LINUX_APP_STEPS)
    expect(ids[start + LINUX_APP_STEPS.length]).toBe('List the checks the leg ran in its summary')
    for (const s of job.steps.slice(start, start + LINUX_APP_STEPS.length)) {
      expect(s.if, stepId(s)).toBe(LINUX_X64_UNLESS_CANCELLED)
      expect(evalIf(s.if, { matrix: entry(job, 'linux-x64') }), stepId(s)).toBe(true)
      expect(evalIf(s.if, { matrix: entry(job, 'linux-arm64') }), stepId(s)).toBe(false)
    }
  })

  it('runs on the macOS job\'s macos-arm64 entry only, after the restart check and before the summary, in its order: the password sshd, the app with a keychain of the run\'s, then the password check', () => {
    const ids = mac.steps.map(stepId)
    // Lane L7 part 2f's fix round: after the session folder's real-shell rows, the journals script's, (lane LEG39) the tmux re-attach step's, (lane CPC39) the machine step's and (LEG39, PR 4) the opens-a-shell rows', which follow the restart check (pinned below).
    // Lane MACP41 stage 3: the paste check's four steps (the second account, the check, its verdict, the account's removal) follow the opens-a-shell rows, before the password sshd.
    const start = ids.indexOf('Take the second account away again (macos-arm64 entry, always)') + 1
    expect(start - 15).toBe(ids.indexOf('Fail the restart check when no test ran, or one did not pass'))
    expect(ids.slice(start, start + MAC_APP_STEPS.length)).toEqual(MAC_APP_STEPS)
    expect(ids[start + MAC_APP_STEPS.length]).toBe('List the checks the leg ran in its summary')
    for (const s of mac.steps.slice(start, start + MAC_APP_STEPS.length)) {
      // The keychain's clean-up runs whatever happened; every other step whenever the job was not cancelled.
      expect(s.if, stepId(s)).toBe(stepId(s).startsWith('Put the account\'s default keychain') ? ARM64_ALWAYS : ARM64_UNLESS_CANCELLED)
      expect(evalIf(s.if, { matrix: macLegs()[0] }), stepId(s)).toBe(true)
      expect(evalIf(s.if, { matrix: OTHER }), stepId(s)).toBe(false)
    }
    // Python for the native rebuild, as the Paste e2e job sets it up, pinned.
    for (const j of [job, mac]) {
      const py = j.steps.find((s) => String(s.uses ?? '').startsWith('actions/setup-python@'))
      expect(py?.uses).toBe(ci.jobs['paste-e2e'].steps.find((s) => String(s.uses ?? '').startsWith('actions/setup-python@'))?.uses)
      expect(py?.with).toEqual({ 'python-version': '3.12' })
    }
  })

  it('puts logind back first on Linux, read back from logind itself: the logind step left KillUserProcesses=yes, under which an SSH Persistent tab is held, not kept', () => {
    const back = linesOf(step('Put logind back as the runner had it'))
    expect(back[0]).toBe('set -euo pipefail')
    // The drop-in the logind step wrote, by its own path, and logind's own answer.
    const dropIn = /printf '\[Login\]\\nKillUserProcesses=yes\\n' \| sudo tee (\S+) >\/dev\/null/.exec(String(step('Provision a logind that ends').run))?.[1]
    expect(dropIn).toBe('/etc/systemd/logind.conf.d/zz-aicc-logind-e2e.conf')
    expect(back).toContain(`sudo rm -f ${dropIn}`)
    expect(back).toContain('sudo systemctl kill -s HUP systemd-logind')
    expect(back).toContain('[ "$(kup)" = \'b false\' ] || { echo "::error::logind still ends a login\'s processes"; exit 1; }')
  })

  it('builds the app as the Paste e2e job does, and puts the entry\'s helper, its manifest and the app\'s own helper where an unpackaged app reads them (beside out/main)', () => {
    const paste = ci.jobs['paste-e2e'].steps.map((s) => String(s.run ?? '').trim())
    for (const [j, leg] of [[job, 'linux-x64'], [mac, 'macos-arm64']] as const) {
      const build = j.steps.find((s) => s.name === `Build the app, and put the helpers beside it where it reads them (${leg} entry)`) as Step
      expect(build, leg).toBeDefined()
      expect(build.env).toEqual({ HELPER_DIR: '${{ matrix.helper_dir }}' })
      const lines = linesOf(build)
      expect(lines[0]).toBe('set -euo pipefail')
      for (const l of ['pip install setuptools', 'node node_modules/electron/install.js', 'npm run build']) {
        expect(lines, `${leg}: ${l}`).toContain(l)
        expect(paste, l).toContain(l)
      }
      expect(lines.some((l) => l.startsWith('node -e ') && l.includes("require('@electron/rebuild').rebuild(") && l.includes("onlyModules: ['node-pty', 'better-sqlite3']")), leg).toBe(true)
      // node-pty's close-on-exec line goes in on the line above the rebuild (the guard is node-pty-close-on-exec.test.ts).
      expect(lines[lines.findIndex((l) => l.includes("require('@electron/rebuild').rebuild(")) - 1], leg).toBe('node scripts/node-pty-close-on-exec.mjs')
      // Where the app reads them: <app path>/<DEV_MANIFEST>, <app path>/<row's dev path>, and its own helper (session-helper/install.ts: helper/target/release).
      const e = entry(j, leg)
      const target = (p: string) => p.replace(/"/g, '').replace(/\$HELPER_DIR\b/g, e.helper_dir).replace(/\$A\b/g, 'out/main/helper/target')
      expect(lines).toContain('A=out/main/helper/target')
      const copies = lines.filter((l) => l.startsWith('cp ')).map((l) => target(l).split(/\s+/).slice(1))
      expect(copies).toEqual([
        [BIN.replace('${{ matrix.helper_dir }}', e.helper_dir), `out/main/${hostHelperRowById(e.row)!.dev}`],
        [DEV_MANIFEST, `out/main/${DEV_MANIFEST}`],
        [BIN.replace('${{ matrix.helper_dir }}', e.helper_dir), 'out/main/helper/target/release/aicc-helper'],
      ])
      expect(read('src/main/session-helper/install.ts')).toContain(": path.join(opts.appPath, 'helper', 'target', 'release', exe)")
      expect(read('src/main/remote-helper/manifest.ts')).toContain('return { manifest: path.join(opts.appPath, ...DEV_MANIFEST.split(\'/\')), file: path.join(opts.appPath, ...row.dev.split(\'/\')) }')
    }
    // On Linux: Electron's sandbox let run, and the virtual display, D-Bus and the GNOME keyring (fact F21's recipe) installed.
    const linux = linesOf(step('Build the app, and put the helpers beside it'))
    expect(linux).toContain('sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0')
    expect(linux).toContain('sudo apt-get install -y -q xvfb gnome-keyring dbus-x11')
    // On a Mac, the copies keep the entry's ad hoc signature.
    const macBuild = linesOf(macStep('Build the app, and put the helpers beside it'))
    expect(macBuild).toContain('codesign --verify --strict "$A/$HELPER_DIR/aicc-helper"')
    expect(macBuild).toContain('codesign --verify --strict "$A/release/aicc-helper"')
  })

  it('runs the spec under Playwright with retries off, one worker and a JSON report in the readings folder, each run followed by its own verdict (found by what it runs)', () => {
    const count = (steps: Step[]) => steps.filter((s) => /\bplaywright\b[^\n]*\btest\b/.test(String(s.run ?? ''))).length
    expect(count(job.steps)).toBe(1)
    expect(count(mac.steps)).toBe(1)
    expect(count(win.steps)).toBe(1)
    expect(playwrightProblems(job.steps)).toEqual([])
    expect(playwrightProblems(mac.steps)).toEqual([])
    expect(playwrightProblems(win.steps)).toEqual([])
    const linuxRun = step('Run the app machine check, the real app on this runner')
    const macRun = macStep('Run the app machine check, the real app on this runner')
    expect(String(macRun.run).trim()).toBe(PW_COMMAND)
    expect(String(linuxRun.run)).toContain(PW_COMMAND)
    for (const s of [linuxRun, macRun]) {
      expect(s.env?.REMOTE_HELPER_HOSTS).toBe(`${OUT_DIR}/hosts.json`)
      expect(s.env?.PLAYWRIGHT_JSON_OUTPUT_NAME).toBe(`${OUT_DIR}/playwright-app.json`)
    }
    expect(Object.keys(macRun.env ?? {}).sort()).toEqual(['PLAYWRIGHT_JSON_OUTPUT_NAME', 'REMOTE_APP_KEYCHAIN', 'REMOTE_APP_PASSWORD_FILE', 'REMOTE_APP_PASSWORD_PORT', 'REMOTE_APP_PASSWORD_USER', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_OUT'])
    // On a Mac: the password sshd, its account and its password file are the password check's own (made by the step before the app),
    // and the keychain is the one the keychain step made the account's default.
    const macCheck = macStep('Run the password sign-in check on the machine')
    expect(macRun.env).toMatchObject({ REMOTE_APP_PASSWORD_PORT: macCheck.env?.REMOTE_PASSWORD_PORT, REMOTE_APP_PASSWORD_FILE: macCheck.env?.REMOTE_PASSWORD_FILE, REMOTE_APP_PASSWORD_USER: macCheck.env?.REMOTE_PASSWORD_USER })
    expect(macRun.env?.REMOTE_APP_PASSWORD_FILE).toBe('${{ runner.temp }}/sshd-password/password')
    expect(macRun.env?.REMOTE_APP_PASSWORD_USER).toBe('aiccpw')
    expect(macRun.env?.REMOTE_APP_KEYCHAIN).toBe(`${String(macStep('Make a keychain of the run\'s').env?.K)}/app.keychain-db`)
    expect(Object.keys(linuxRun.env ?? {}).sort()).toEqual(['PLAYWRIGHT_JSON_OUTPUT_NAME', 'REMOTE_APP_KEYRING_FILE', 'REMOTE_APP_PASSWORD_FILE', 'REMOTE_APP_PASSWORD_PORT', 'REMOTE_APP_SECRET_SERVICE', 'REMOTE_APP_SSHD_DIR', 'REMOTE_HELPER_HOSTS', 'REMOTE_HELPER_OUT', 'REMOTE_UPGRADE_CONTAINER', 'XDG_RUNTIME_DIR'])
    // 2.1.3-beta.42 (lane REACH41, PR 2): E3b stops and starts the key sshd the job provisioned: its folder, where the job made its sshd_config and sshd.pid.
    expect(linuxRun.env?.REMOTE_APP_SSHD_DIR).toBe('${{ runner.temp }}/sshd')
    expect(read(APP_SPEC)).toContain("test('E3b: its machine out of reach past the quick tries")
    // 2.1.3-beta.39: the upgrade spec's container config starts in the container check's own container (still running).
    expect(linuxRun.env?.REMOTE_UPGRADE_CONTAINER).toBe('aicc-e2e-probe')
    const order = names()
    expect(order.findIndex((n) => n.startsWith('Run the app machine check, the real app on this runner (linux-x64'))).toBeGreaterThan(order.findIndex((n) => n.startsWith('Run the container check on the machine')))
    expect(read('tests/e2e/upgrade-migration.spec.ts')).toContain('REMOTE_UPGRADE_CONTAINER')
    // The keyring and the D-Bus session in a runtime folder of the run's, made by the password step (0700 under its umask):
    // the logind check took /run/user/<uid> away, and a keyring there made no control socket (second dispatch: basic_text).
    expect(linuxRun.env?.XDG_RUNTIME_DIR).toBe('${{ runner.temp }}/app-e2e/xdg')
    expect(linesOf(step('Give the account a password of the run\'s for the app machine check'))).toContain('mkdir -p "$D/xdg"')
    // On Linux: on a virtual display, in a D-Bus session of its own with a GNOME keyring unlocked from the keyring file (fact F21's recipe), Electron told it is on GNOME.
    const linux = String(linuxRun.run).trim()
    expect(linux.startsWith('xvfb-run -a --server-args="-screen 0 1920x1080x24" dbus-run-session -- sh -c \'')).toBe(true)
    expect(linux).toContain('eval "$(gnome-keyring-daemon --unlock --components=secrets < "$REMOTE_APP_KEYRING_FILE")"; eval "$(gnome-keyring-daemon --start --components=secrets)"; export GNOME_KEYRING_CONTROL; export XDG_CURRENT_DESKTOP=GNOME; exec ')
    expect(linuxRun.env).toMatchObject({ REMOTE_APP_PASSWORD_PORT: '2223', REMOTE_APP_SECRET_SERVICE: 'gnome-keyring', REMOTE_APP_PASSWORD_FILE: '${{ runner.temp }}/app-e2e/password', REMOTE_APP_KEYRING_FILE: '${{ runner.temp }}/app-e2e/keyring' })
    // The password sshd on 2223 is the one the password check signs in to.
    expect(step('Run the password sign-in check on the machine').env?.REMOTE_PASSWORD_PORT).toBe(linuxRun.env?.REMOTE_APP_PASSWORD_PORT)
  })

  // On the Linux job's steps (bash) and on the Windows job's (PowerShell 7, lane L7 part 2e).
  it.each([['the Linux job', () => job.steps], ['the Windows job', () => win.steps]] as const)('goes red for each way a Playwright step or its verdict can be weakened (the sweep proved reachable): %s', (_, stepsOf) => {
    const base = structuredClone(stepsOf())
    const at = base.findIndex((s) => /\bplaywright\b[^\n]*\btest\b/.test(String(s.run ?? '')))
    expect(at).toBeGreaterThan(0)
    const mutate = (f: (steps: Step[], i: number) => void): string[] => {
      const steps = structuredClone(base)
      f(steps, at)
      return playwrightProblems(steps)
    }
    const verdict = verdictFor(base[at].shell)
    const other = verdict === PW_VERDICT_PWSH ? PW_VERDICT : PW_VERDICT_PWSH
    expect(mutate(() => {})).toEqual([])
    expect(mutate((s, i) => { s[i + 1].run = other }), 'a verdict in the other shell\'s words').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].shell = s[i].shell === 'pwsh' ? 'bash' : 'pwsh' }), 'a verdict step in another shell').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `${String(s[i].run).trim()}; exit 0` }), 'a failure ended as a pass').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `$ErrorActionPreference = 'Continue'\n${String(s[i].run).trim()}\n$LASTEXITCODE = 0` }), 'a failure let through in PowerShell').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retries=0', '') }), 'retries not set off').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retries=0', ' --retries=1') }), 'retries on').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --retries=0', ' --retries=0 --retries=0') }), 'twice').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace(' --workers=1', '') }), 'more workers').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = String(s[i].run).replace('--reporter=list,json', '--reporter=list') }), 'no json report').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `${String(s[i].run).trim()} || true` }), 'a failure swallowed').not.toEqual([])
    expect(mutate((s, i) => { s[i].run = `${String(s[i].run).trim()} --pass-with-no-tests` }), 'zero tests pass').not.toEqual([])
    expect(mutate((s, i) => { s[i]['continue-on-error' as keyof Step] = true as never }), 'the step may fail').not.toEqual([])
    expect(mutate((s, i) => { s[i].env = { ...s[i].env, PLAYWRIGHT_JSON_OUTPUT_NAME: '/tmp/elsewhere/report.json' }; s[i + 1].env = { REPORT: '/tmp/elsewhere/report.json' } }), 'a report outside the readings folder').not.toEqual([])
    expect(mutate((s, i) => { s.splice(i + 1, 1) }), 'no verdict step').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].if = 'success()' }), 'a verdict that skips after a red check').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].if = '${{ !cancelled() }}' }), 'a verdict on other entries').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].env = { REPORT: `${OUT_DIR}/another.json` } }), 'a verdict on another report').not.toEqual([])
    expect(mutate((s, i) => { s[i + 1].run = `${verdict} || true` }), 'a verdict that cannot fail').not.toEqual([])
    // A step that only names the spec, and runs nothing, is not a Playwright step: no false red.
    expect(mutate((s, i) => { s.splice(i + 2, 0, { name: 'Show the report', run: 'cat "$REMOTE_HELPER_OUT/playwright-app.json"' }) })).toEqual([])
  })

  it('gives the account its passwords masked, through standard input and 0600 files only, never on a command line', () => {
    const linux = linesOf(step('Give the account a password of the run\'s for the app machine check'))
    expect(linux.slice(0, 3)).toEqual(['set -euo pipefail', 'umask 077', 'D="$RUNNER_TEMP/app-e2e"; mkdir -p "$D"'])
    for (const l of [
      'PW="$(openssl rand -hex 24)"', 'echo "::add-mask::$PW"', 'printf \'%s:%s\\n\' "$(whoami)" "$PW" | sudo chpasswd', 'printf \'%s\' "$PW" > "$D/password"',
      'KP="$(openssl rand -hex 24)"', 'echo "::add-mask::$KP"', 'printf \'%s\' "$KP" > "$D/keyring"', 'unset PW KP',
    ]) expect(linux, l).toContain(l)
    // Each value is masked before anything else reads it.
    expect(linux.indexOf('echo "::add-mask::$PW"')).toBe(linux.indexOf('PW="$(openssl rand -hex 24)"') + 1)
    expect(linux.indexOf('echo "::add-mask::$KP"')).toBe(linux.indexOf('KP="$(openssl rand -hex 24)"') + 1)
    const macPw = linesOf(macStep('Provision a password sshd beside it on the Mac (macos-arm64 entry)'))
    expect(macPw.slice(0, 2)).toEqual(['set -euo pipefail', 'umask 077'])
    expect(macPw.indexOf('echo "::add-mask::$PW"')).toBe(macPw.indexOf('PW="$(openssl rand -hex 24)"') + 1)
    expect(macPw).toContain('printf \'%s\' "$PW" > "$D/password"')
    // dscl takes the password on its standard input; passwd, if dscl does not take it, from expect reading the file.
    expect(macPw).toContain('printf \'passwd /Users/%s %s\\n\' "$u" "$(cat "$D/password")" | sudo dscl . >/dev/null 2>>"$D/set.log" || true')
    expect(macPw.some((l) => l.startsWith('sudo env PWFILE="$D/password" ME="$u" expect -c \'log_user 0; set f [open $env(PWFILE)]; set pw [read -nonewline $f]; close $f; spawn passwd $env(ME);'))).toBe(true)
    // The variable is never a word of any command but the shell's own printf and the mask.
    for (const [lines, v] of [[linux, 'PW'], [linux, 'KP'], [macPw, 'PW']] as const) {
      for (const l of lines.filter((x) => x.includes(`$${v}`))) expect(l, l).toMatch(new RegExp(`^(echo "::add-mask::\\$${v}"|printf .*"\\$${v}"( \\| sudo chpasswd| > "\\$D/(password|keyring)")|unset PW( KP)?)$`))
    }
    expect(JSON.stringify([...job.steps, ...mac.steps])).not.toMatch(/dscl \. -passwd|chpasswd -e|sysadminctl[^\n]*-newPassword/)
  })

  it('on the macos-arm64 entry, provisions a password-only sshd on 2223 as the Linux job does (UsePAM yes, a Mac\'s), signs in with the password once before the check, and makes the passphrase key\'s alias on the job\'s key sshd', () => {
    const s = macStep('Provision a password sshd beside it on the Mac (macos-arm64 entry)')
    expect(s.env).toEqual({ PORT: '${{ steps.sshd.outputs.port }}' })
    const lines = linesOf(s)
    const config = /^printf '%s\\n' (.*) > "\$D\/sshd_config"$/.exec(lines.find((l) => l.endsWith('> "$D/sshd_config"')) ?? '')?.[1] ?? ''
    for (const o of ['Port 2223', 'ListenAddress 127.0.0.1', 'PasswordAuthentication yes', 'PubkeyAuthentication no', 'KbdInteractiveAuthentication no', 'PermitEmptyPasswords no', 'UsePAM yes']) expect(config, o).toContain(`"${o}"`)
    expect(lines).toContain('if sudo /usr/sbin/sshd -t -f "$D/sshd_config" -o PerSourcePenalties=no 2>/dev/null; then echo \'PerSourcePenalties no\' >> "$D/sshd_config"; fi')
    expect(lines).toContain('ssh-keyscan -p 2223 -t ed25519 127.0.0.1 2>/dev/null >> ~/.ssh/known_hosts')
    expect(lines.some((l) => l.startsWith('signs_in() {') && l.includes('SSH_ASKPASS="$D/password-askpass" SSH_ASKPASS_REQUIRE=force ssh ') && l.includes('-p 2223 "$u@127.0.0.1" '))).toBe(true)
    // A throwaway account of the run's, made with dscl before its password is set (the runner's own holds a secure token: its password is not set without the old one).
    expect(lines).toContain('u=aiccpw')
    for (const l of ['sudo dscl . -create "/Users/$u"', 'sudo dscl . -create "/Users/$u" UniqueID "$uid"', 'sudo dscl . -create "/Users/$u" NFSHomeDirectory "/Users/$u"', 'sudo chown "$uid:20" "/Users/$u"']) expect(lines, l).toContain(l)
    expect(lines.indexOf('sudo dscl . -create "/Users/$u"')).toBeLessThan(lines.findIndex((l) => l.startsWith('printf \'passwd /Users/%s')))
    expect(lines.join('\n')).not.toMatch(/\$me\b|whoami/)
    // Its login PATH has the fake CLI as claude, as the runner's has (second dispatch: its Check found no CLI).
    expect(lines).toContain('sudo install -o "$u" -g staff -m 755 helper/target/remote-helper-e2e/aicc-fake-cli "/Users/$u/aicc-e2e-bin/claude"')
    expect(lines.some((l) => l.includes('printf \'export PATH="$HOME/aicc-e2e-bin:%s:$PATH"\\n\' "$node_dir"; } | sudo tee "/Users/$u/.zprofile" >/dev/null'))).toBe(true)
    expect(lines).toContain('sudo chown "$u:staff" "/Users/$u/.zprofile"')
    // The passphrase key, as the Linux step makes it, its alias on this job's key sshd's port.
    const linux = linesOf(step('Provision a password sshd beside it'))
    for (const l of linux.filter((x) => /passphrase/.test(x) && !x.startsWith('printf \'Host aicc-passphrase'))) expect(lines, l).toContain(l)
    expect(lines).toContain('printf \'Host aicc-passphrase\\n  HostName 127.0.0.1\\n  Port %s\\n  IdentityFile %s\\n  IdentitiesOnly yes\\n  IdentityAgent none\\n\' "$PORT" "$D/passphrase-key" >> ~/.ssh/config')
    // The check itself, and its verdict, as the Linux job runs them.
    const check = macStep('Run the password sign-in check on the machine')
    expect(check.run).toBe(step('Run the password sign-in check on the machine').run)
    // The Linux step's values, and the account the step made.
    expect(check.env).toEqual({ ...step('Run the password sign-in check on the machine').env, REMOTE_PASSWORD_USER: 'aiccpw' })
    expect(String(check.run)).toContain('tests/live/remote-password.live.ts')
    expect(macStep('Fail the password check when no test ran').env).toEqual(step('Fail the password check when no test ran').env)
    // The check signs in that account, and reads its device folder as that account, there before Remove and gone after.
    const live = read('tests/live/remote-password.live.ts')
    expect(live).toContain('user: standard ? standard.user : process.env.REMOTE_PASSWORD_USER || hosts.user }')
    expect(live).toContain("spawnSync('sudo', ['-n', '-H', '-u', target.user, 'sh', '-c', ")
    expect(live).toContain("expect(deviceFolderThere(machine.did), 'the device folder Add made is not there before Remove').toBe(true)")
    expect(live).toContain('expect(deviceFolderThere(machine.did)).toBe(false)')
    // After every module check, which do not expect the account and the key it adds, and before the app check, whose saved password
    // case signs in to it (lane L7 part 2c), as on Linux, where the app check runs after the password check's set-up too.
    expect(macAt('Provision a password sshd beside it')).toBeGreaterThan(macAt('Fail the restart check'))
    expect(macAt('Provision a password sshd beside it')).toBeLessThan(macAt('Run the app machine check'))
    const linuxAt = (start: string) => names().findIndex((n) => n.startsWith(start))
    expect(linuxAt('Provision a password sshd beside it')).toBeGreaterThanOrEqual(0)
    expect(linuxAt('Provision a password sshd beside it')).toBeLessThan(linuxAt('Run the app machine check'))
  })

  it('lists the app check and the storage the app used for the saved password in each entry\'s summary, read with the Playwright verdict', () => {
    for (const [j, leg] of [[job, 'linux-x64'], [mac, 'macos-arm64']] as const) {
      const lines = linesOf(j.steps.find((x) => x.name === 'List the checks the leg ran in its summary') as Step)
      expect(lines).toContain('pw() {')
      expect(lines).toContain('said=$(node scripts/ci/playwright-no-retry.mjs "$OUT/$2" 2>&1); got=$?')
      expect(lines.some((l) => l.startsWith(`if [ "$LEG" = ${leg} ]; then pw 'app machine check (the real app, #519 E1 to E8 and a saved password)'`) && l.includes("' playwright-app.json; else echo '- app machine check (the real app): not on this entry (the ")), leg).toBe(true)
      // The line the spec writes once it knows the storage (on a Mac, the Keychain item it found after the save).
      expect(lines, leg).toContain('if [ -f "$OUT/app-storage-backend.txt" ]; then echo "- the saved password\'s storage in the app: $(head -n 1 "$OUT/app-storage-backend.txt")"; fi')
    }
    expect(read(APP_SPEC)).toContain("if (OUT) fs.writeFileSync(path.join(OUT, 'app-storage-backend.txt'), `${backendLine}\\n`)")
  })

  it('the spec: E4b makes the machine silent (its sshd process stopped, never ended), reads the cover, the tab kept on it and the cover gone, and only then lets the process go on', () => {
    // 2.1.3-beta.42 (WAIT42 PR 7): a stopped sshd still takes a connection (the kernel does) and never answers it. An ended one refuses at once,
    // and a read of no cover passes before any cover is drawn.
    const spec = read(APP_SPEC)
    const from = spec.indexOf("test('E4b: ")
    expect(from).toBeGreaterThan(0)
    const body = spec.slice(from, spec.indexOf("test('E19: ", from))
    const order = [
      'sudo -n kill -STOP "$(cat "$SSHD_DIR/sshd.pid")"',
      "relaunch('3')",
      "getByTestId('restoring-overlay'), 'the Restoring cover was not drawn with the machine silent').toBeVisible(",
      "toEqual({ why: 'No answer', count: '0 of 1 sessions', note: '1 kept' })",
      "'the Restoring cover did not go by itself with the machine silent').toHaveCount(0",
      "'the tab is not in the list').toHaveCount(1",
      'sudo -n kill -CONT "$(cat "$SSHD_DIR/sshd.pid")"',
      "'echo: after-silence'",
    ]
    const at = order.map((w) => body.indexOf(w))
    expect(order.filter((_, i) => at[i] < 0)).toEqual([])
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // Never ended and started again here, so the process goes on in the finally block whatever the readings said.
    expect(body).not.toMatch(/sudo -n kill "|\$\(command -v sshd\)/)
    expect(body.slice(body.indexOf('} finally {'))).toContain('sudo -n kill -CONT')
    // What a script here prints is read, so bash reads no rc file first: it would for a child Node starts (its stdin is a socket), and the job's
    // ~/.bashrc prints a line of its own.
    expect(body).toContain("spawnSync('bash', ['--norc', '-c', script]")
  })

  // Which assistant the spec names is held by the legacy name gate (the WP1 gate under tests/wp1), not here.
  it('the spec: the job\'s own sshd on 127.0.0.1 only, skipped only where no hosts file is given, #519\'s E1 to E8 (E9 on windows-x64) in the app, the storage back end read, and the password in no reading', () => {
    const spec = read(APP_SPEC)
    expect(spec).toContain("const HOSTS = process.env.REMOTE_HELPER_HOSTS ?? ''")
    expect(spec).toContain("test.skip(!HOSTS, ")
    expect(spec.match(/test\.skip\(/g)).toHaveLength(1)
    expect(spec).toContain("if (hosts.host !== '127.0.0.1') throw new Error(")
    // The app closed as every isolated app is (a tree kill after a 5 s quit), or the worker's teardown waits on it.
    expect(spec).toContain('if (live) await closeIsolatedApp({ app: live.app, page: live.page, dataDir })')
    // The saved password's config has an id of the app's own shape, or the credentials door refuses the save (fifth dispatch).
    const passwordId = /const PASSWORD = \{ id: '([^']+)'/.exec(spec)?.[1]
    expect(passwordId).toBeDefined()
    expect(isAllowedCredentialKey(passwordId)).toBe(true)
    // The saved configs judged on a read made after the save: the page left and opened again, and Add waits for its new read (sixth
    // dispatch). Since 2.1.3-beta.32 (lane L6) Add is the Add panel: it waits for Fill from config to offer the saved config.
    expect(spec).toContain("  }, { message: `${what}: Fill from config does not offer the saved config`, timeout: 20_000 }).toBe(1)")
    const pwCase = spec.slice(spec.indexOf('const saved = await page.evaluate('))
    // That press is the first of the second start and goes through clickKept (issue #816): once, under its own label,
    // judged by the page's tab coming to the front, before Add, and no plain press of the page from that start to it.
    const firstPress = "await clickKept(page.locator('aside [data-tour=\"nav-insights\"]'), 'saved-password-first-press', () => expect(page.locator('[data-testid=\"page-tab\"][data-page=\"insights\"][aria-current=\"page\"]')).toBeVisible({ timeout: 10_000 }), {"
    const secondStart = pwCase.indexOf("live = await relaunch('3')")
    expect(secondStart).toBeGreaterThan(0)
    expect(pwCase.split(firstPress)).toHaveLength(2)
    expect(pwCase.indexOf(firstPress)).toBeGreaterThan(secondStart)
    expect(pwCase.indexOf(firstPress)).toBeLessThan(pwCase.indexOf('await addMachine(page, PASSWORD.id, '))
    expect(pwCase.slice(secondStart, pwCase.indexOf(firstPress))).not.toContain("openPage(page, 'insights')")
    // The case runs on a Linux and a macOS app machine, and the password one start saved is read back by the next (lane L7 part 2c);
    // from lane L7 part 2e on a Windows app machine too.
    expect(spec).toContain('const SAVED_PASSWORD_CASE = IS_LINUX || IS_MAC || IS_WIN\n')
    expect(spec).toContain("  if (SAVED_PASSWORD_CASE) {\n    test('a saved password (a Linux, macOS or Windows app machine)")
    expect(spec).not.toMatch(/if \(IS_LINUX\) \{\s*test\(/)
    const quit = pwCase.indexOf("await quitWithNoTabs('password-save')")
    expect(quit).toBeGreaterThan(0)
    expect(pwCase.indexOf("live = await relaunch('3')")).toBeGreaterThan(quit)
    expect(pwCase.indexOf("live = await relaunch('3')")).toBeLessThan(pwCase.indexOf('await addMachine(page, PASSWORD.id, '))
    // On a Mac: Playwright's mock keychain off, and the item of the storage key in the run's keychain after the save, read without its secret.
    const macReading = spec.indexOf('      if (IS_MAC) {\n        // The app\'s own home, as macOS reads it')
    expect(macReading).toBeGreaterThan(0)
    const macBeforeSave = spec.slice(macReading, spec.indexOf('const saved = await page.evaluate('))
    expect(macBeforeSave).toContain('expect(storage.mockKeychain, ')
    expect(macBeforeSave).toContain('expect(storage.available, ')
    expect(pwCase.indexOf('const item = storageKeyItem(storage.name)')).toBeGreaterThan(0)
    expect(pwCase.indexOf('const item = storageKeyItem(storage.name)')).toBeLessThan(quit)
    expect(pwCase).toContain('expect(item.found, ')
    // The app's home searches the run's keychain alone, as the account does for the check.
    expect(spec).toContain("security(['list-keychains', '-d', 'user', '-s', KEYCHAIN], home)")
    expect(spec).toContain("const r = security(['find-generic-password', '-s', service, KEYCHAIN])")
    expect(spec).toContain("const out = security(['dump-keychain', KEYCHAIN]).out")
    expect(spec).not.toMatch(/'find-generic-password'[^\]]*'-[gw]'|'dump-keychain'[^\]]*'-d'/)
    expect(spec.match(/'(find-generic-password|dump-keychain)'/g)).toHaveLength(2)
    // The app's own home given the run's keychain as its default before the first start (macOS reads a user's keychain list under HOME).
    expect(spec).toContain("if (IS_MAC) note('app-home-keychain', useRunKeychain(isolatedHomeDir(dir)))")
    // Another account's device folder is read as that account.
    expect(spec).toContain("spawnSync('sudo', ['-n', '-H', '-u', user, 'sh', '-c', ")
    for (const e of ['E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7']) expect(spec, e).toMatch(new RegExp(`\\btest\\('${e}: `))
    // Every value the run steps give it, read by it (the keyring file and the report name are the job's and Playwright's).
    for (const s of [step('Run the app machine check'), macStep('Run the app machine check')]) {
      for (const k of Object.keys(s.env ?? {}).filter((x) => !['PLAYWRIGHT_JSON_OUTPUT_NAME', 'REMOTE_APP_KEYRING_FILE', 'REMOTE_UPGRADE_CONTAINER', 'XDG_RUNTIME_DIR'].includes(x))) expect(spec, k).toContain(k)
    }
    expect(spec).toContain('safeStorage.getSelectedStorageBackend()')
    expect(spec).toContain("fs.writeFileSync(path.join(OUT, 'app-storage-backend.txt'), ")
    expect(spec).toContain("fs.writeFileSync(path.join(OUT, 'app-machine-readings.json'), leaked ? '{\"leaked\":true}' : text)")
    expect(spec).toContain("if (leaked) throw new Error('the password was found in a main-process line or a reading')")
    // Through the app's own doors: the Machines page, the sidebar's Launch, the tab's close, the quit's Save sessions, the Resume sessions window, the saved password's IPC.
    for (const door of ['[data-testid="remote-add"]', '[data-testid="remote-consent-install"]', '[data-testid="ssh-close-end"]', '[data-testid="close-dialog-save"]', '/Resume sessions/i', 'electronAPI.credentials.save(']) expect(spec, door).toContain(door)
  })

  // Lane L7 part 2e's fix round (the review's MINOR 1): E7 passes when something is ABSENT (no
  // holder left, no helper process left), so each of its two reads is first shown finding a live
  // holder, in E4, where the kept session's holder runs after the quit. The Windows patterns were new
  // in part 2e and no assertion showed them matching a process.
  it('the spec: E7\'s two "none left" reads (the machine\'s holders, any process of its folder) are the ones E4 shows finding the kept session\'s holder while it runs, so a pattern that matches no live process turns E4 red, not E7 green', () => {
    const spec = read(APP_SPEC)
    // The two reads, in the command line's own forms: `.aicc/<device>` on POSIX; on Windows the folder in backslashes.
    expect(spec).toContain('const heldOf = (did: string) => {')
    expect(spec).toContain('  const store = IS_WIN ? `\\\\aicc\\\\${did}\\\\store` : `.aicc/${did}/store`')
    expect(spec).toContain('  return processes().filter((p) => p.args.includes(store) && / hold /.test(p.args))')
    expect(spec).toContain('const helperProcessesOf = (did: string) => processes().filter((p) => p.args.includes(IS_WIN ? `\\\\aicc\\\\${did}\\\\` : `.aicc/${did}`))')
    // E7's wait (holdersGone, also the password case's) reads through heldOf, not a copy of its pattern.
    expect(spec).toContain("  const held = () => heldOf(did).map((p) => p.args.replace(machineHome, '~').slice(0, 300))")
    expect(spec.match(/\.includes\(store\)/g)).toHaveLength(1)
    const e4 = spec.slice(spec.indexOf("test('E4: "), spec.indexOf("test('E7: "))
    const e7 = spec.slice(spec.indexOf("test('E7: "), spec.indexOf('  if (SAVED_PASSWORD_CASE) {\n    test('))
    expect(e4.length).toBeGreaterThan(0)
    expect(e7.length).toBeGreaterThan(0)
    // E4: after the quit and the holder found by its session id, before the app starts again, both reads see that same process.
    const found = e4.indexOf("expect(holders.length, 'the kept session\\'s holder is not running on the machine after the quit').toBe(1)")
    const control = e4.indexOf('const seenBy = { heldOf: heldOf(run.did!).map((p) => p.pid), helperProcessesOf: helperProcessesOf(run.did!).map((p) => p.pid) }')
    expect(found).toBeGreaterThan(0)
    expect(control).toBeGreaterThan(found)
    expect(control).toBeLessThan(e4.indexOf("live = await relaunch('2')"))
    expect(e4).toContain('const blind = Object.entries(seenBy).filter(([, pids]) => !holders.every((h) => pids.includes(h.pid))).map(([name]) => name)')
    expect(e4).toContain("note('E4-holder-seen-by', { holder: holders.map((p) => p.pid), ...seenBy })")
    expect(e4).toMatch(/expect\(blind, `E7's reads of what is left do not find the kept session's holder[^`]*`\)\.toEqual\(\[\]\)/)
    // E7 reads through those same two, and judges them to be empty.
    expect(e7).toContain('const held = await holdersGone(did, 180_000)')
    expect(e7).toContain("expect(held, 'a session holder of the machine still runs after its tabs were closed').toEqual([])")
    expect(e7).toContain('helperProcessesOf(did).length > 0')
    expect(e7).toContain("expect(left, 'a helper process of the machine is still running').toEqual([])")
  })

  it('the password check\'s live file says it runs on the macos-arm64 entry too, its askpass the leg\'s own helper', () => {
    const live = read('tests/live/remote-password.live.ts')
    expect(live).not.toContain('the static Linux helper')
    expect(live).toContain("`remote-helper-e2e-macos` job's macos-arm64 entry")
    expect(live).toContain("program: () => path.resolve(need('REMOTE_HELPER_BIN')),")
  })

  it('keeps the app\'s own storage choice under Playwright on Linux and macOS: each relaunch names a helper as the next -r after the loader\'s', () => {
    const spec = read(APP_SPEC)
    expect(spec).toContain("const KEEP_STORE_CHOICE = path.resolve(__dirname, 'helpers/keep-store-choice.cjs')")
    expect(spec).toContain("const keep = SAVED_PASSWORD_CASE ? ['-r', KEEP_STORE_CHOICE] : []")
    expect(spec).toContain('args: [...keep, APP_PATH, ')
    // Not through NODE_OPTIONS: Playwright deletes it from the environment it launches Electron with (fourth dispatch).
    expect(spec).not.toContain('NODE_OPTIONS')
    // Its readings say what the app's command line holds (Linux: the storage switch; macOS: the mock keychain), and on Linux what a
    // bare Electron reads in the same session (the control); on macOS the control is the first start, which keeps the mock keychain.
    expect(spec).toContain("passwordStore: app.commandLine.getSwitchValue('password-store')")
    expect(spec).toContain("mockKeychain: a.commandLine.hasSwitch('use-mock-keychain')")
    expect(spec).toContain('asF21: probeStorage(isolatedLaunchEnv(dataDir, {}), false)')
    expect(spec).toContain('keychainControl = { ...s, item: storageKeyItem(s.name) }')
  })

  it('the helper takes away the loader\'s --password-store on every system, and on macOS its --use-mock-keychain too (or drops each when appended later), and no other switch, in Electron\'s main process only', () => {
    // The two switches it takes away are the loader's own: Playwright appends both to every app it launches.
    const loader = read('node_modules/playwright-core/lib/server/electron/loader.js')
    for (const s of ['"--password-store=basic"', '"--use-mock-keychain"']) expect(loader, s).toContain(s)
    // The helper itself, with a stand-in for Electron's command line, on the system `platform`.
    const helper = resolve(ROOT, 'tests/e2e/helpers/keep-store-choice.cjs')
    const req = createRequire(helper)
    const electronPath = req.resolve('electron')
    const was = { type: (process as { type?: string }).type, platform: Object.getOwnPropertyDescriptor(process, 'platform'), electron: req.cache[electronPath] }
    /** Load the helper on `platform`, in a process of `type`, over a command line that holds `before`, then append the loader's two switches and another; what it holds then. */
    const run = (platform: string, type: string | undefined, before: Record<string, string>) => {
      const switches = new Map(Object.entries(before))
      const commandLine = {
        hasSwitch: (name: string) => switches.has(name),
        removeSwitch: (name: string) => { switches.delete(name) },
        appendSwitch: (name: string, value?: string) => { switches.set(name, value ?? '') },
      }
      Object.defineProperty(process, 'platform', { ...was.platform, value: platform })
      ;(process as { type?: string }).type = type
      req.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: { app: { commandLine } } } as never
      delete req.cache[helper]
      req(helper)
      const after = Object.fromEntries(switches)
      commandLine.appendSwitch('password-store', 'basic')
      commandLine.appendSwitch('use-mock-keychain', '')
      commandLine.appendSwitch('disable-sync', '')
      return { after, then: Object.fromEntries(switches) }
    }
    const LOADER = { 'password-store': 'basic', 'use-mock-keychain': '', 'no-first-run': '' }
    try {
      // Linux, after the loader (the spec's order): its storage switch is taken away; the others stay (the mock keychain is a Mac switch).
      expect(run('linux', 'browser', LOADER)).toEqual({ after: { 'use-mock-keychain': '', 'no-first-run': '' }, then: { 'use-mock-keychain': '', 'no-first-run': '', 'disable-sync': '' } })
      // macOS, after the loader: the mock keychain is taken away too, so the app uses the Keychain as a user's start does.
      expect(run('darwin', 'browser', LOADER)).toEqual({ after: { 'no-first-run': '' }, then: { 'no-first-run': '', 'disable-sync': '' } })
      // Before the loader: each is dropped when it is appended.
      expect(run('linux', 'browser', {})).toEqual({ after: {}, then: { 'use-mock-keychain': '', 'disable-sync': '' } })
      expect(run('darwin', 'browser', {})).toEqual({ after: {}, then: { 'disable-sync': '' } })
      // Not Electron's main process: nothing changed, on either system.
      for (const p of ['linux', 'darwin']) expect(run(p, undefined, LOADER), p).toEqual({ after: LOADER, then: { ...LOADER, 'disable-sync': '' } })
    } finally {
      if (was.platform) Object.defineProperty(process, 'platform', was.platform)
      ;(process as { type?: string }).type = was.type
      if (was.electron) req.cache[electronPath] = was.electron
      else delete req.cache[electronPath]
      delete req.cache[helper]
    }
  })
})

// Plan 2.1.3-beta.30, step L7.6's windows-x64 run (lane L7 part 2e): the
// real app on the Windows job's windows-x64 entry under PowerShell 7, its
// machine the set-up's space-name account (lane L7 part 2f; the standard
// one before) on this runner's OpenSSH server (by its key, and by its
// password on the password-only port), and the saved
// password of step L7.9 in Electron's storage, DPAPI on Windows.
describe('ci.yml: the real app on the windows-x64 entry (plan 2.1.3-beta.30, step L7.6, lane L7 part 2e), and its saved password (step L7.9)', () => {
  const winEntry = (leg: string): Entry => winLegs().find((e) => e.leg === leg) as Entry
  const WIN_BIN = 'helper/target/debug/aicc-helper.exe'

  it('runs on the windows-x64 entry only, after F10\'s verdict and before the sshd log, in its order, under PowerShell 7, whenever the job was not cancelled', () => {
    const ids = win.steps.map(stepId)
    const start = ids.indexOf('Fail the apostrophe-profile F10 run when no test ran, or one did not pass') + 1
    expect(start).toBeGreaterThan(0)
    expect(ids.slice(start, start + WIN_APP_STEPS.length)).toEqual(WIN_APP_STEPS)
    expect(ids[start + WIN_APP_STEPS.length]).toBe('Keep the sshd log beside the readings')
    for (const s of win.steps.slice(start, start + WIN_APP_STEPS.length)) {
      expect(s.if, stepId(s)).toBe(WIN_X64_UNLESS_CANCELLED)
      expect(s.shell, stepId(s)).toBe('pwsh')
      expect(evalIf(s.if, { matrix: winEntry('windows-x64') }), stepId(s)).toBe(true)
      expect(evalIf(s.if, { matrix: winEntry('windows-arm64') }), stepId(s)).toBe(false)
    }
  })

  it('builds the app as the Snap e2e job does on Windows (no native rebuild), and puts the row\'s helper, its two console files, their manifest and the app\'s own helper where an unpackaged app reads them (beside out/main)', () => {
    const build = winStep(WIN_APP_STEPS[0])
    expect(build.env).toBeUndefined()
    const lines = linesOf(build)
    // A native command that fails stops the step (the runner's pwsh stops on an error, not on a native exit code alone).
    expect(lines[0]).toBe('$PSNativeCommandUseErrorActionPreference = $true')
    const snap = ci.jobs['snap-e2e'].steps.map((s) => String(s.run ?? '').trim())
    for (const l of ['node node_modules/electron/install.js', 'npm run build']) {
      expect(lines, l).toContain(l)
      expect(snap, l).toContain(l)
    }
    expect(String(build.run)).not.toContain('@electron/rebuild')
    // node-pty's console files for x64, from its newest version folder, as the live files' bundle takes them.
    expect(lines).toContain("$console = Join-Path (Get-ChildItem -Directory -LiteralPath node_modules/node-pty/third_party/conpty | Sort-Object -Property Name | Select-Object -Last 1).FullName 'win10-x64'")
    expect(read('tests/live/windows-bundle.ts')).toContain('const consoleVersion = fs.readdirSync(consoleRoot).sort().pop()')
    const row = hostHelperRowById('windows-x64')!
    const extra = (row.extraFiles ?? []).map((x) => x.dev)
    expect(extra).toEqual(['helper/target/helper-windows-x64/conpty/conpty.dll', 'helper/target/helper-windows-x64/conpty/OpenConsole.exe'])
    const copies = lines.filter((l) => l.startsWith('Copy-Item ')).map((l) => {
      const m = /^Copy-Item -LiteralPath (\S+) -Destination (\S+)$/.exec(l)
      expect(m, l).not.toBeNull()
      return [m![1].replace(/"/g, ''), m![2]]
    })
    expect(copies).toEqual([
      // The row where the packaging's writer reads it, from the job's helper build and node-pty.
      [WIN_BIN, row.dev],
      ['$console/conpty.dll', extra[0]],
      ['$console/OpenConsole.exe', extra[1]],
      // Then beside out/main, where the app reads the row, the manifest and its own helper.
      [row.dev, `out/main/${row.dev}`],
      [extra[0], `out/main/${extra[0]}`],
      [extra[1], `out/main/${extra[1]}`],
      [DEV_MANIFEST, `out/main/${DEV_MANIFEST}`],
      [WIN_BIN, 'out/main/helper/target/release/aicc-helper.exe'],
    ])
    // The manifest written once the row is there, before it is copied.
    const writer = lines.indexOf('node scripts/write-helper-manifest.mjs --only-present')
    expect(writer).toBeGreaterThan(lines.findIndex((l) => l.endsWith(` ${extra[1]}`)))
    expect(writer).toBeLessThan(lines.findIndex((l) => l.endsWith(` out/main/${row.dev}`)))
    expect(read('scripts/verify-bundled-helper.mjs')).toContain(`export const WINDOWS_X64_HELPER_SOURCE = '${row.dev}'`)
    expect(read('src/main/session-helper/install.ts')).toContain(": path.join(opts.appPath, 'helper', 'target', 'release', exe)")
    // The helper the job built, the live files' own.
    expect(winStep('Run the Windows host live file').env?.REMOTE_HELPER_BIN).toBe(WIN_BIN)
    // Each folder a copy lands in is made first.
    const made = (lines.find((l) => l.startsWith('New-Item -ItemType Directory -Force -Path ')) ?? '').split(/[\s,]+/)
    for (const [, to] of copies) {
      const dir = to.slice(0, to.lastIndexOf('/'))
      expect(made.some((d) => d === dir || d.startsWith(`${dir}/`)), to).toBe(true)
    }
  })

  it('runs the spec under Playwright on the set-up\'s hosts file and nothing else (the password, its file and port are the hosts file\'s), then its verdict in PowerShell\'s words', () => {
    const runStep = winStep(WIN_APP_STEPS[1])
    expect(String(runStep.run).trim()).toBe(PW_COMMAND)
    expect(runStep.env).toEqual({ REMOTE_HELPER_HOSTS: `${OUT_DIR}/windows-hosts.json`, REMOTE_HELPER_OUT: OUT_DIR, PLAYWRIGHT_JSON_OUTPUT_NAME: `${OUT_DIR}/playwright-app.json` })
    expect(runStep.env?.REMOTE_HELPER_HOSTS).toBe(winStep('Run the Windows host live file').env?.REMOTE_HELPER_HOSTS)
    const verdict = winStep(WIN_APP_STEPS[2])
    expect(String(verdict.run).trim()).toBe(PW_VERDICT_PWSH)
    expect(verdict.env).toEqual({ REPORT: `${OUT_DIR}/playwright-app.json` })
    // The row the spec checks is placed: the job's.
    expect(win.env?.REMOTE_HELPER_ROW).toBe('${{ matrix.row }}')
    const spec = read(APP_SPEC)
    for (const k of [...Object.keys(runStep.env ?? {}).filter((x) => x !== 'PLAYWRIGHT_JSON_OUTPUT_NAME'), 'REMOTE_HELPER_ROW']) expect(spec, k).toContain(`process.env.${k}`)
    // What it reads of the set-up's hosts file is what the set-up writes: the space-name account (lane L7 part 2f: a
    // name with a space; its key, SID and password file) and the password-only port.
    const setup = read('tests/live/windows-host-setup.ps1')
    expect(setup).toContain("$hosts = [ordered]@{ host = '127.0.0.1'; port = 22; passwordPort = 2223; ")
    expect(setup).toContain('$a = [ordered]@{ role = $role; user = $name; sid = $sid; key = (New-Key $role); passwordFile = $pwFile; ')
    expect(setup).toMatch(/^ {2}'space-name' += 'aicc sp'\r?$/m)
    expect(spec).toContain("const WIN_ACCOUNT = 'space-name'")
    expect(spec).toContain('const acct = (win.accounts ?? []).find((a) => a.role === WIN_ACCOUNT)')
    expect(spec).toContain("if (!/\\S \\S/.test(acct.user)) throw new Error(")
    expect(spec).toContain('passwordPort = String(win.passwordPort)')
    expect(spec).toContain('winPasswordFile = acct.passwordFile')
    expect(spec).toContain('machineHome = profileOf(acct.sid)')
    expect(spec).not.toContain("a.role === 'standard'")
  })

  it('the spec on a Windows app machine: the configs name the system, one Electron user-data folder for every relaunch (DPAPI\'s key read in a Local State of the folders the start names), the key named in this runner\'s ssh config and put back, the typed lines in the ssh shell\'s words', () => {
    const spec = read(APP_SPEC)
    expect(spec).toContain("const IS_WIN = process.platform === 'win32'")
    // Plan C12: Add offers a config only the helpers of the system it names.
    expect(spec).toContain("...(IS_WIN ? { remoteOs: 'windows' } : {})")
    // Lane L7 part 2f: the configs' folder is a drive path whose name holds a space, in the space-name
    // account's profile, which the spawn's door takes for a Windows config (the real schema, as the app
    // gives it the config: the account's name and that folder).
    expect(spec).toContain("const remoteFolder = (): string => IS_WIN ? (MUTANTS.has('folder-elsewhere') ? machineHome : FOLDER).split('\\\\').join('/') : FOLDER")
    // Its mutation switch (folder-elsewhere: the profile folder in place of the run's) is off but in a mutation run's own commit.
    expect(spec).toContain('const MUTANTS: ReadonlySet<string> = new Set<string>([])')
    expect(spec).toContain('FOLDER = path.join(machineHome, `My Work aicc-app-e2e-${RUN}`)')
    expect(spec).toContain('remotePath: remoteFolder(), ')
    expect(spawnOptionsSchema.safeParse({ ssh: { host: '127.0.0.1', port: 22, username: 'aicc sp', remotePath: 'C:/Users/aicc sp/My Work aicc-app-e2e-0123456789ab', remoteOs: 'windows' } }).success).toBe(true)
    // The bridge's ssh on Windows: found by what its C1 script names (its mode and session), under the app's
    // main process, not only its child (the part's second dispatch found none as a child; the third read it
    // two steps under), with a reading of every ssh here in E2's readings and message.
    expect(spec).toContain("const found = all.filter((p) => under(p.pid) > 0 && isSshLine(p.args) && scriptNames(p.args).mode === 'bridge' && scriptNames(p.args).session === helperSid)")
    expect(spec).toContain("if (IS_WIN) note('E2-bridge', bridgeReading)")
    // Every start after the first takes one user-data folder, as a user's starts share theirs. Not
    // what keeps the DPAPI key (that is the session data folder's Local State, which every start shares: read
    // below, and the runs' readings): the spec's own comments say so, so none claims the folder does.
    expect(spec).toContain("const userData = path.join(dataDir, IS_WIN ? WIN_RELAUNCH_USER_DATA : `electron-userdata-${tag}`)")
    expect(spec).toContain('`--user-data-dir=${userData}`')
    // The key's Local State read in the folders the saving start names (the part's third dispatch read none
    // in the user-data folder alone): their names read before the save, the files after the quit.
    const folders = spec.indexOf("electronFolders = await live!.app.evaluate(({ app }) => ({ userData: app.getPath('userData'), sessionData: app.getPath('sessionData') }))")
    expect(folders).toBeGreaterThan(0)
    expect(folders).toBeLessThan(spec.indexOf('const saved = await page.evaluate('))
    const pwCase = spec.slice(spec.indexOf('const saved = await page.evaluate('))
    const keyRead = pwCase.indexOf("const key = localStateKey([['session data', electronFolders.sessionData], ['user-data', electronFolders.userData]])")
    expect(keyRead).toBeGreaterThan(pwCase.indexOf("await quitWithNoTabs('password-save')"))
    expect(keyRead).toBeLessThan(pwCase.indexOf("live = await relaunch('3')"))
    expect(spec).toContain("try { state = JSON.parse(fs.readFileSync(path.join(folder, 'Local State'), 'utf8')) }")
    // DPAPI there for the app before the save.
    const dpapi = spec.indexOf("expect(storage.available, \"Electron's storage says it cannot encrypt: DPAPI was not there for the app\").toBe(true)")
    expect(dpapi).toBeGreaterThan(0)
    expect(dpapi).toBeLessThan(spec.indexOf('const saved = await page.evaluate('))
    // This runner's ssh config, as found, put back after the run.
    expect(spec).toContain('sshConfigAsFound = fs.existsSync(SSH_CONFIG) ? fs.readFileSync(SSH_CONFIG) : null')
    expect(spec).toContain('if (sshConfigAsFound) fs.writeFileSync(SSH_CONFIG, sshConfigAsFound)')
    // This run's post-connect command is written for cmd.exe and the PowerShells; Git Bash's is the live file's E13 round (2.1.3-beta.39, LEG39 PR 3).
    // In cmd.exe the name and value in quotes, as the live file's own (no space ends up in the value).
    expect(spec).toContain('postConnect: (): string => !IS_WIN ? `export AICC_APP_PC=${PC_MARK}` : winShell === \'cmd\' ? `set "AICC_APP_PC=${PC_MARK}"` : `$env:AICC_APP_PC = \'${PC_MARK}\'`,')
    expect(read('tests/live/remote-windows-host.live.ts')).toContain('sets: (t) => `set "AICC_E2E_MARK=from-command" & echo T5:${t}`,')
    expect(spec).toContain("sshConfig: ssh(hosts.port, { detachable: false, postCommand: SAY.postConnect() })")
    expect(spec).toContain('  throw new Error(`the machine\'s ssh shell is ${p}: ')
    // Scope, said where a reader looks (review MINOR 2 and NIT 4): the Windows runs covered ONE ssh shell
    // (cmd.exe) and ONE account a run (the standard one, the space-name one from lane L7 part 2f), the
    // PowerShell words never ran; and the DPAPI key is in the session data folder's Local State, not a
    // user-data folder's.
    expect(spec).toContain(" * What the Windows runs have covered: ONE ssh shell (the runner's, cmd.exe:")
    expect(spec).toContain(" * the readings say 'none (cmd.exe)') and ONE account a run (the standard one,\n * then the space-name one from lane L7 part 2f). The")
    expect(spec).toContain(' * have never run, green or red; they are written from the live file\'s rounds')
    expect(spec).toContain(' * The PowerShell and pwsh words below have never run, green or red.')
    expect(spec).toContain(' * (#320). On Windows the same holds for DPAPI: the npm Electron\'s key, in the\n * session data folder of the run\'s, is read;')
    expect(spec).toContain(' * all of them, as a user\'s own starts share theirs. It is NOT what keeps the\n * DPAPI-protected key: Electron keeps Local State in the session data folder')
    expect(spec).not.toContain('so the start that reads a saved password back has the Electron folders of the start that saved it')
    expect(spec).not.toContain("the npm Electron's key, in a\n * user-data folder of the run's")
  })

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026; replaces part 2e's TRIPWIRE row, which went red by
  // design when the door was widened): the spawn's IPC door takes a Windows drive path as a Windows
  // config's folder, a space and an apostrophe in it, by the shared rule (shared/remote-names.ts), and
  // still refuses what Windows forbids in a path and a control character. Lane L7 part 2g: by the
  // narrow rule (letters, digits, spaces, an apostrophe, . _ - ~ /, on Windows \ and a drive), told
  // in one sentence (remoteFolderRefusal).
  it('the spawn door takes a Windows drive path as a Windows config\'s folder, with a space and an apostrophe, and refuses what Windows forbids in a path (lane L7 part 2f)', () => {
    const door = read('src/main/ipc/pty-handlers.ts')
    expect(door).toContain('for (const issue of sshDoorIssues(s)) ctx.addIssue(')
    expect(door).not.toContain("'remote path has invalid characters')")
    const rule = read('src/shared/remote-names.ts')
    expect(rule).toContain("const windows = s.remoteOs === 'windows'")
    expect(rule).toContain('const folder = remoteFolderRefusal(s.remotePath, windows)')
    const parse = (remotePath: string, remoteOs?: 'windows') => spawnOptionsSchema.safeParse({ ssh: { host: '127.0.0.1', port: 22, username: 'aicc sp', remotePath, ...(remoteOs ? { remoteOs } : {}) } })
    for (const folder of ['C:\\Users\\aicc-std\\aicc-app-e2e-0123456789ab', 'C:/Users/aicc sp/My Work', "C:\\Users\\aicc O'Brien\\My Work"]) {
      expect(parse(folder, 'windows').success, folder).toBe(true)
    }
    for (const folder of ['C:/Users/a|b', 'C:/Users/a*b', 'C:/a:b', 'C:/a\nb']) expect(parse(folder, 'windows').success, JSON.stringify(folder)).toBe(false)
  })

  // Lane L7 part 2g (item D): E8's live refusal reads the door's own sentence, for the system its config
  // names, as the real schema gives it for the run's folder with `&x` after it; E9 opens a Terminal only
  // config (Windows), after E7 took the machine away: from 2.1.3-beta.38 (the remote cutover) it starts
  // nothing, where it took the usual SSH path until then; from 2.1.3-beta.45 the window that sets the
  // machine up stands instead of a tab.
  it('E8 reads the spawn door\'s own sentence for a folder holding &, and E9 starts nothing for a machine not added (lane L7 part 2g; 2.1.3-beta.38)', () => {
    const spec = read(APP_SPEC)
    const sentence = (os: 'windows' | 'posix') => new RegExp(`${os === 'windows' ? '\\? ' : ': '}'(The remote directory cannot hold & [^']+)'`).exec(spec.slice(spec.indexOf('const AMPERSAND_REFUSED = IS_WIN')))?.[1]?.replace(/\\\\/g, '\\')
    for (const [os, folder] of [['windows', 'C:/Users/aicc sp/My Work aicc-app-e2e-0123456789ab&x'], ['posix', '/home/runner/aicc-app-e2e-0123456789ab&x']] as const) {
      const said = sentence(os)
      expect(said, os).toBe(remoteFolderRefusal(folder, os === 'windows'))
      const parsed = spawnOptionsSchema.safeParse({ ssh: { host: '127.0.0.1', port: 22, username: 'aicc sp', remotePath: folder, ...(os === 'windows' ? { remoteOs: 'windows' } : {}) } })
      expect(parsed.success, os).toBe(false)
      expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message), os).toEqual([said])
    }
    expect(spec).toContain("{ ...base, id: AMPERSAND.id, label: AMPERSAND.label, shellOnly: true, sshConfig: ssh(hosts.port, { detachable: false, remotePath: `${remoteFolder()}&x` }) },")
    expect(spec).toContain("test('E8: a Terminal only config whose folder holds & is refused at the spawn\\'s door with its sentence, and its tab starts nothing (lane L7 part 2g)'")
    expect(spec).toContain('const want = flat(`ssh.remotePath: ${AMPERSAND_REFUSED}`)')
    expect(spec).toContain("expect(started, 'a main-process line says the refused tab started').toEqual([])")
    expect(spec).toContain("  if (IS_WIN) {\n    test('E9: with the machine removed, the start of a Terminal only config asks to set the machine up and starts nothing (lane L7 part 2g; 2.1.3-beta.45)'")
    expect(spec).toContain("await expect(setUp).toContainText('Set up this machine')")
    expect(spec).toContain("await expect(page.locator('.session-card').filter({ hasText: USUAL.label })).toHaveCount(0)")
    expect(spec.indexOf("test('E9:")).toBeGreaterThan(spec.indexOf("test('E7:"))
  })

  // Lane L7 part 2f (the owner's rule of 6 Dec 2026, and the orchestrator's decision on part 2e's
  // finding 2: widen the door): the user names the Windows legs make, a space and an apostrophe among
  // them, are taken by the spawn's door (the REAL schema) and by the session helper's rule, one rule.
  it('the spawn door and the session helper take the user names of the Windows legs\' accounts, a space and an apostrophe among them (lane L7 part 2f)', () => {
    const door = read('src/main/ipc/pty-handlers.ts')
    // Lane L7 part 2f's fix round: the shared rule for a config that names Windows, the door's
    // earlier rule widened for any other (usualPathUserNameProblem), asked with the folder's.
    expect(door).toContain('for (const issue of sshDoorIssues(s)) ctx.addIssue(')
    const rule = read('src/shared/remote-names.ts')
    expect(rule).toContain('const user = usualPathUserNameProblem(s.username, windows)')
    expect(rule).toContain("if (user) issues.push({ path: 'username', message: `username has invalid characters: ${user}` })")
    expect(door).not.toContain("username: z.string().min(1).regex(sshFieldRe, 'username has invalid characters')")
    for (const name of ['aicc-std', 'aicc sp', "aicc O'Brien", 'aicc-\u00e9l\u00e9ve', 'aicc-prof', 'aicc darcy']) {
      for (const remoteOs of [undefined, 'windows'] as const) {
        const parsed = spawnOptionsSchema.safeParse({ ssh: { host: '127.0.0.1', port: 22, username: name, remotePath: '~', ...(remoteOs ? { remoteOs } : {}) } })
        expect(parsed.success, `the door refuses ${JSON.stringify(name)} (${String(remoteOs)})`).toBe(true)
      }
      expect(userNameFits(name), `the session helper refuses ${JSON.stringify(name)}`).toBe(true)
    }
    // The ssh on this computer refuses an apostrophe on its command line (the 9.5p2 Windows ships too), so
    // the session helper names that one user in a file of its own (the live file reads both).
    expect(userNeedsFile("aicc O'Brien", [9, 5])).toBe(true)
    expect(sshUserProblem("aicc O'Brien", [9, 5])).toBeNull()
  })

  it('lists the app check, its minutes and the storage the app used in the Windows summary, on the windows-x64 entry; the other entry says it is not on it', () => {
    const lines = linesOf(winStep('List the set-up readings'))
    expect(lines).toContain("$app = Join-Path $env:REMOTE_HELPER_OUT 'playwright-app.json'")
    expect(lines).toContain("if ($env:REMOTE_HELPER_ROW -ne 'windows-x64') {")
    expect(lines).toContain("$lines += '- app machine check (the real app): not on this entry (the windows-x64 entry only)'")
    expect(lines).toContain('$lines += "- app machine check (the real app, #519 E1 to E9 and a saved password): $($v.expected) passed, $($v.unexpected) failed, $($v.flaky) retried, $($v.skipped) skipped, in $([math]::Round($v.duration / 60000, 1)) min"')
    expect(lines).toContain("$sb = Join-Path $env:REMOTE_HELPER_OUT 'app-storage-backend.txt'")
    expect(lines).toContain('if (Test-Path -LiteralPath $sb) { $lines += "- the saved password\'s storage in the app: $(Get-Content -LiteralPath $sb -TotalCount 1)" }')
    // Before the summary is written.
    expect(lines.indexOf("$sb = Join-Path $env:REMOTE_HELPER_OUT 'app-storage-backend.txt'")).toBeLessThan(lines.findIndex((l) => l.includes('$env:GITHUB_STEP_SUMMARY')))
  })
})

// Fix round of the first review of steps L7.6 and L7.9 (plan 2.1.3-beta.30,
// lane L7 part 2a): what the Mac's checks do not prove is said, a workflow
// name is never cut by a YAML comment, and the Mac's password check, which
// runs under Node after the build step has rebuilt the native modules for
// Electron's ABI, loads none of them.

/**
 * The bare module names that the files reached from `root` load as they run:
 * its value imports (`import x from`, `export ... from`, `import 'x'`,
 * `import('x')`, `require('x')`), followed through every relative one. A
 * type-only import (`import type`, `export type`) is erased and is neither
 * counted nor followed. `readSource` gives a file's text by its absolute path,
 * or undefined when there is no such file.
 */
function runtimeBareImports(root: string, readSource: (abs: string) => string | undefined): { bare: Set<string>; files: string[] } {
  const bare = new Set<string>()
  const files: string[] = []
  const seen = new Set<string>()
  const resolveRelative = (from: string, spec: string): string | undefined => {
    const base = resolve(dirname(from), spec)
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}/index.ts`]) {
      if (readSource(c) !== undefined) return c
    }
    return undefined
  }
  const visit = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const text = (readSource(file) ?? '').replace(/\r\n/g, '\n')
    files.push(file)
    const specs: string[] = []
    for (const m of text.matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm)) specs.push(m[1])
    for (const m of text.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) specs.push(m[1])
    for (const m of text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1])
    for (const spec of specs) {
      if (spec.startsWith('.')) {
        const next = resolveRelative(file, spec)
        if (next) visit(next)
      } else bare.add(spec.replace(/^node:/, ''))
    }
  }
  visit(root)
  return { bare, files }
}

/**
 * A block comment's text with its wrapped lines joined: each line break, with
 * the " * " that leads the next line, becomes one space. A phrase that a
 * negative check keeps out of a comment is matched against this, never against
 * the raw lines, or the line break that wraps it lets it through.
 */
const joinWrappedComment = (comment: string): string => comment.replace(/(?:[ \t]*\r?\n[ \t]*\*?)+[ \t]*/g, ' ')

/** What a name that the check below flags is to be made into. */
const NAME_ADVICE = 'quote the name, or keep it on one line'

/**
 * The `name:` keys of a workflow's text (a step's, a job's, any other) that YAML
 * may read as something other than what is written, as "line: why; quote the
 * name, or keep it on one line". It does not model how YAML folds a plain value
 * over lines: a wrap can land anywhere (mid-line, on the space before a " #",
 * right after the key), and each shape that is modelled is one a wrap gets past.
 * So a PLAIN name must hold its whole value on the key's own line:
 *   (a) an empty value is flagged, and so is a next non-blank line that is
 *       indented deeper than the key (a continuation, or a comment);
 *   (b) a value that holds " #", or starts with "#", is flagged: YAML ends it there;
 *   (c) for each plain name that passes (a), (b) and (d), the name js-yaml reads
 *       must be the text on the key's line (a tag, an anchor, a number or a flow
 *       value fails). The key lines are paired in order with the names js-yaml
 *       reads, so a differing count is flagged too: a `name:` line inside a
 *       script is no key;
 *   (d) a next non-blank line that is a "#" line at or left of the key's column
 *       (YAML ignores a comment's indentation, so it is no continuation to YAML)
 *       is flagged when the "#" is followed directly by a non-space character (a
 *       wrapped "#12)") or when the name opens more brackets than it closes (a
 *       wrapped "(planning" whose rest is "# 12)"). A "# " comment line under a
 *       balanced plain name is indistinguishable from an annotation in YAML and is
 *       accepted by design.
 * A quoted value (even one that continues) and a block scalar (`|`, `>`) are
 * exempt from (a) to (d): their text is read as it is written.
 */
function plainNameFaults(workflow: string): string[] {
  const lines = workflow.replace(/\r\n/g, '\n').split('\n')
  const faults: Array<{ line: number; text: string }> = []
  const keys: Array<{ line: number; value: string; checked: boolean }> = []
  lines.forEach((text, i) => {
    const key = /^([ \t]*)(-[ \t]+)?name:(?:[ \t]+(.*?))?[ \t]*$/.exec(text)
    if (!key) return
    const value = key[3] ?? ''
    if (/^['"|>]/.test(value)) {
      keys.push({ line: i + 1, value, checked: false })
      return
    }
    let next = i + 1
    while (next < lines.length && lines[next].trim() === '') next++
    const keyColumn = key[1].length + (key[2]?.length ?? 0)
    const nextText = next < lines.length ? lines[next].trimStart() : ''
    const nextIndent = next < lines.length ? lines[next].length - nextText.length : 0
    const deeper = next < lines.length && nextIndent > keyColumn
    const opens = (value.match(/[([{]/g) ?? []).length
    const closes = (value.match(/[)\]}]/g) ?? []).length
    const wrappedComment = nextText.startsWith('#') && nextIndent <= keyColumn && (/^#\S/.test(nextText) || opens > closes)
    const why =
      value === '' ? 'has no value on its own line'
      : deeper ? `goes on under its own line (${value})`
      : /(?:^|[ \t])#/.test(value) ? `holds a " #", where YAML ends it (${value})`
      : wrappedComment ? `has a "#" line under it that YAML drops, where the rest of the name may have wrapped (${nextText})`
      : ''
    if (why) faults.push({ line: i + 1, text: `${i + 1}: ${why}; ${NAME_ADVICE}` })
    keys.push({ line: i + 1, value, checked: why === '' })
  })
  const read: unknown[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node !== null && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) {
        if (k === 'name') read.push(v)
        walk(v)
      }
    }
  }
  try {
    walk(yaml.load(lines.join('\n')))
  } catch (e) {
    const at = (e as { mark?: { line: number } }).mark?.line ?? -1
    faults.push({ line: at + 1, text: `${at + 1}: YAML cannot read the workflow: ${String((e as Error).message).split('\n')[0]}` })
    return faults.sort((a, b) => a.line - b.line).map((f) => f.text)
  }
  if (read.length !== keys.length) {
    faults.push({ line: 0, text: `0: ${keys.length} name: key line(s) in the text, ${read.length} name(s) read by YAML; a name: line inside a script or a flow mapping is not a key to YAML` })
  } else {
    keys.forEach((k, i) => {
      if (k.checked && read[i] !== k.value) faults.push({ line: k.line, text: `${k.line}: is read by YAML as ${JSON.stringify(read[i])} (${k.value}); ${NAME_ADVICE}` })
    })
  }
  return faults.sort((a, b) => a.line - b.line).map((f) => f.text)
}

describe('ci.yml: names read as they are written, and the Mac\'s password check (fix round of the first review of steps L7.6 and L7.9)', () => {
  it('has no step or job name that YAML may read as cut: a plain (unquoted) name holds its whole value on its own line, with no " #" in it, or the Actions UI shows it cut', () => {
    expect(plainNameFaults(read('.github/workflows/ci.yml'))).toEqual([])
    // The password check's name, as YAML reads it, is the whole of it on both jobs.
    for (const s of [step('Run the password sign-in check on the machine'), macStep('Run the password sign-in check on the machine')]) expect(s.name).toBe('Run the password sign-in check on the machine')
  })

  // Control fixtures for the name check: a workflow of one job, with one step's name lines (or the job's) in it.
  const stepWith = (...nameLines: string[]): string => ['jobs:', '  a:', '    steps:', ...nameLines, '        run: echo hi'].join('\n')
  const jobWith = (...jobLines: string[]): string => ['jobs:', '  a:', ...jobLines, '    steps:', '      - run: echo hi'].join('\n')
  const stepName = (workflow: string): unknown => (yaml.load(workflow) as { jobs: { a: { steps: Array<{ name?: unknown }> } } }).jobs.a.steps[0].name
  const fault = (line: number, why: string): string => `${line}: ${why}; ${NAME_ADVICE}`
  const CUT = 'Run the password sign-in check on the machine (PR'
  /** The fault for a "#" line under a name, at or left of the key's column, that may be the rest of a wrapped name. */
  const hashLine = (line: number, text: string): string => fault(line, `has a "#" line under it that YAML drops, where the rest of the name may have wrapped (${text})`)

  const wraps: Array<{ shape: string; lines: string[]; flagged: string }> = [
    { shape: 'A, cut mid-line on the line it continues on', lines: ['      - name: Run the password sign-in check on the machine', '          (PR #12)'], flagged: fault(4, 'goes on under its own line (Run the password sign-in check on the machine)') },
    { shape: 'B, the wrap lands on the space before the " #"', lines: ['      - name: Run the password sign-in check on the machine (PR', '          #12)'], flagged: fault(4, `goes on under its own line (${CUT})`) },
    { shape: 'C, an empty key with the whole name on the line under it', lines: ['      - name:', '          Run the password sign-in check on the machine (PR #12)'], flagged: fault(4, 'has no value on its own line') },
    { shape: 'D, shape B with the wrapped "#12)" at the key\'s own column, where YAML reads it as a comment', lines: ['      - name: Run the password sign-in check on the machine (PR', '        #12)'], flagged: hashLine(4, '#12)') },
  ]
  for (const w of wraps) {
    it(`flags wrap shape ${w.shape}: YAML reads the name cut at "(PR"`, () => {
      const workflow = stepWith(...w.lines)
      expect(stepName(workflow)).toBe(CUT)
      expect(plainNameFaults(workflow)).toEqual([w.flagged])
    })
  }

  const exempt: Array<{ title: string; lines: string[]; name: string }> = [
    { title: 'a clean one-line name', lines: ['      - name: Run the check (planning)'], name: 'Run the check (planning)' },
    { title: 'a "#" with no space before it', lines: ['      - name: See issue#12 at https://example.test/a#b'], name: 'See issue#12 at https://example.test/a#b' },
    { title: 'a double-quoted name that holds " #"', lines: ['      - name: "Run the check (PR #12)"'], name: 'Run the check (PR #12)' },
    { title: 'a single-quoted name that holds " #"', lines: ["      - name: 'Run the check (PR #12)'"], name: 'Run the check (PR #12)' },
    { title: 'a quoted name that continues on the next line', lines: ["      - name: 'Quoted and", "          continued # not a comment'"], name: 'Quoted and continued # not a comment' },
    { title: 'a block-scalar name', lines: ['      - name: |', '          a block # scalar'], name: 'a block # scalar\n' },
    { title: 'a folded block-scalar name', lines: ['      - name: >-', '          a folded # scalar'], name: 'a folded # scalar' },
    { title: "a comment line at the key's own column under a name", lines: ['      - name: A comment line under it', '        # not a part of the name # at all'], name: 'A comment line under it' },
    // YAML cannot tell this comment from the rest of a cut name; ci.yml has one (the annotation under the installer step's name). Accepted by design.
    { title: "a spaced comment line at the key's own column under a balanced name that holds brackets", lines: ['      - name: Package the installer (release branches only)', '        # --config.npmRebuild=false: as the Windows tests do'], name: 'Package the installer (release branches only)' },
    { title: 'a spaced comment line left of the key column under a balanced name', lines: ['      - name: Run the check (planning)', '      # a note about the step'], name: 'Run the check (planning)' },
    { title: 'a name that opens a bracket it does not close, with no comment under it', lines: ['      - name: Run the check (planning'], name: 'Run the check (planning' },
  ]
  for (const e of exempt) {
    it(`flags nothing for ${e.title}, which YAML reads as it is written`, () => {
      const workflow = stepWith(...e.lines)
      expect(stepName(workflow)).toBe(e.name)
      expect(plainNameFaults(workflow)).toEqual([])
    })
  }

  const others: Array<{ title: string; workflow: string; flagged: string[] }> = [
    { title: 'a name that wraps whole onto a second line (read whole by YAML, but a wrap is not modelled)', workflow: stepWith('      - name: Wrapped but whole', '          across two lines'), flagged: [fault(4, 'goes on under its own line (Wrapped but whole)')] },
    { title: 'a comment line under a name that is deeper than its key', workflow: stepWith('      - name: Whole name', '          # a comment, deeper than the key'), flagged: [fault(4, 'goes on under its own line (Whole name)')] },
    { title: 'a name that opens a bracket it does not close, with a spaced comment line at the key column under it', workflow: stepWith('      - name: Run the check (planning', '        # 12)'), flagged: [hashLine(4, '# 12)')] },
    { title: 'a name that opens a bracket it does not close, with a spaced comment line left of the key column under it', workflow: stepWith('      - name: Run the check [planning', '      # 12]'), flagged: [hashLine(4, '# 12]')] },
    { title: 'a wrapped "#12)" left of the key column under a cut name', workflow: stepWith('      - name: Run the check (planning', '      #12)'), flagged: [hashLine(4, '#12)')] },
    { title: 'a wrapped "#12)" at column 0 under a cut name', workflow: stepWith('      - name: Run the check (planning', '#12)'), flagged: [hashLine(4, '#12)')] },
    { title: 'a wrapped "#12)" at the key column under a cut job name', workflow: jobWith('    name: Job check (planning', '    #12)'), flagged: [hashLine(3, '#12)')] },
    { title: 'a comment glued to its "#" at the key column under a balanced name (read as a wrapped "#12)")', workflow: stepWith('      - name: Run the check (planning)', '        #12'), flagged: [hashLine(4, '#12')] },
    { title: 'a wrapped "#12)" under a cut name after a blank line', workflow: stepWith('      - name: Run the check (planning', '', '        #12)'), flagged: [hashLine(4, '#12)')] },
    { title: 'a name with " #" on its own line', workflow: stepWith('      - name: Cut on its own line # a comment'), flagged: [fault(4, 'holds a " #", where YAML ends it (Cut on its own line # a comment)')] },
    { title: 'a name cut by a tab before the "#"', workflow: stepWith('      - name: Cut by a tab\t# a comment'), flagged: [fault(4, 'holds a " #", where YAML ends it (Cut by a tab\t# a comment)')] },
    { title: 'a name that starts with "#" (YAML reads it empty)', workflow: stepWith('      - name: #only a comment'), flagged: [fault(4, 'holds a " #", where YAML ends it (#only a comment)')] },
    { title: 'a job name cut by a comment', workflow: jobWith('    name: Job # cut'), flagged: [fault(3, 'holds a " #", where YAML ends it (Job # cut)')] },
    { title: 'a job name with an empty value', workflow: jobWith('    name:'), flagged: [fault(3, 'has no value on its own line')] },
    { title: 'a name with an anchor, which YAML reads without it', workflow: stepWith('      - name: &tag Tagged'), flagged: [fault(4, 'is read by YAML as "Tagged" (&tag Tagged)')] },
    { title: 'a name that YAML reads as a number', workflow: stepWith('      - name: 2026'), flagged: [fault(4, 'is read by YAML as 2026 (2026)')] },
  ]
  for (const o of others) {
    it(`flags ${o.title}`, () => {
      expect(plainNameFaults(o.workflow)).toEqual(o.flagged)
    })
  }

  it('flags a workflow that YAML cannot read, and a name: line that YAML does not read as a key', () => {
    expect(plainNameFaults(stepWith('      - name: Foo: bar'))).toEqual([expect.stringMatching(/^4: YAML cannot read the workflow: /)])
    expect(plainNameFaults(['jobs:', '  a:', '    steps:', '      - run: |', '          name: inside a script', '          echo hi'].join('\n'))).toEqual([
      '0: 1 name: key line(s) in the text, 0 name(s) read by YAML; a name: line inside a script or a flow mapping is not a key to YAML',
    ])
  })

  it('the Mac\'s password check loads neither node-pty, which the entry\'s build step rebuilt for Electron\'s ABI before it, nor better-sqlite3 (read from its live file\'s imports)', () => {
    const rebuilt = /onlyModules: \[([^\]]*)\]/.exec(String(macStep('Build the app, and put the helpers beside it').run))?.[1]
    const native = [...String(rebuilt).matchAll(/'([^']+)'/g)].map((m) => m[1])
    expect(native).toEqual(['node-pty', 'better-sqlite3'])
    // The check runs after that step, on the same entry.
    expect(macAt('Run the password sign-in check on the machine')).toBeGreaterThan(macAt('Build the app, and put the helpers beside it'))
    const live = resolve(ROOT, 'tests/live/remote-password.live.ts')
    const reached = runtimeBareImports(live, (abs) => { try { return readFileSync(abs, 'utf-8') } catch { return undefined } })
    // The walk reads the check's own sources, not nothing (it reached the app's askpass and the host tools).
    expect(reached.files.map((f) => f.replace(/\\/g, '/').replace(/^.*\/(?=src\/|tests\/)/, ''))).toEqual(expect.arrayContaining(['tests/live/remote-password.live.ts', 'src/main/remote-helper/askpass.ts', 'tests/live/host-tools.ts']))
    expect([...reached.bare].filter((m) => native.includes(m))).toEqual([])
    // Its step names the hazard where the next person reads it.
    expect(read('.github/workflows/ci.yml')).toContain('runs after the build step has rebuilt node-pty for Electron')
  })

  it('the import walk can see a native module: a value import is found through a chain of relative ones, a type-only import is not', () => {
    const tree: Record<string, string> = {
      '/r/a.ts': "import { b } from './b'\nimport type { IPty } from 'node-pty'\n",
      '/r/b.ts': "export * from './c/index'\nexport type { X } from 'better-sqlite3'\n",
      '/r/c/index.ts': "import fs from 'node:fs'\nconst db = await import('better-sqlite3')\n",
    }
    const read1 = (abs: string) => tree[abs.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
    const got = runtimeBareImports('/r/a.ts', read1)
    expect([...got.bare].sort()).toEqual(['better-sqlite3', 'fs'])
    expect(got.files).toHaveLength(3)
    const typeOnly = runtimeBareImports('/r/a.ts', (abs) => (abs.replace(/\\/g, '/').endsWith('/a.ts') ? "import type { IPty } from 'node-pty'\nimport { b } from './b'\n" : "export type { X } from 'better-sqlite3'\n"))
    expect([...typeOnly.bare]).toEqual([])
  })

  it('the wrapped-comment join lets a negative check see a claim that a comment wraps across lines (the spec\'s old header cut it after "macOS app")', () => {
    const old = " * permission (localhost is exempt, #448); a saved password on a macOS app\n * machine (the macOS job's password check, under Node: plan step L7.9).\n"
    const claim = /a saved password on a macOS app machine \(the macOS job's password check/
    expect(claim.test(old), 'the raw lines hide it').toBe(false)
    expect(claim.test(joinWrappedComment(old)), 'the joined text shows it').toBe(true)
    expect(joinWrappedComment('/**\r\n * one\r\n *   two\r\n *\r\n * three')).toBe('/** one two three')
  })

  it('says the app\'s read of a saved password from the macOS Keychain is proved by the app check (lane L7 part 2c), and no statement that it is not proved is left: the spec\'s header, the check\'s header, ci.yml and the Mac entry\'s summary', () => {
    const spec = read(APP_SPEC)
    const header = joinWrappedComment(spec.slice(0, spec.indexOf('*/')))
    expect(header).toContain("The app's read of a saved password from the macOS Keychain (credential-store.ts through Electron's safeStorage) is proved here")
    // What stays unproved is named: the packaged, signed app's own item in a user's login keychain.
    expect(header).toContain("the packaged, signed app's own item in a user's login keychain, which stays with the pre-stable pass on a real Mac")
    expect(header).not.toMatch(/not proved in CI|held by no check|reads no real Keychain/)
    expect(header).not.toMatch(/a saved password on a macOS app machine \(the macOS job's password check/)
    const live = read('tests/live/remote-password.live.ts')
    const liveHeader = joinWrappedComment(live.slice(0, live.indexOf('*/')))
    expect(liveHeader).toContain("the app's read of a saved password from the macOS Keychain is proved by that app machine check")
    expect(liveHeader).not.toMatch(/does not prove the app's read|runs with a mock keychain/)
    // The check still hands the askpass its password itself, as its header says,
    // for the unknown-key case's alias too (run 47624484088: refused, nothing observed).
    expect(live).toContain("if (typed || (t.host !== target.host && t.host !== 'localhost' && t.host !== UNKNOWN_KEY_ALIAS) || t.port !== target.port) return { none: true }")
    expect(live).toContain('if (t.user === target.user) return { password: saved }')
    // ci.yml: no comment or summary line says the Keychain read is not proved, or that the app runs with a mock keychain.
    const workflow = read('.github/workflows/ci.yml').replace(/\n[ \t]*#[ \t]?/g, ' ')
    expect(workflow).not.toMatch(/not proved on a Mac entry|What neither proves|runs with a mock keychain|with a mock keychain/)
    const lines = linesOf(mac.steps.find((x) => x.name === 'List the checks the leg ran in its summary') as Step)
    expect(lines.filter((l) => /Keychain/.test(l) && /not proved/.test(l))).toEqual([])
    expect(lines).toContain('if [ "$LEG" = macos-arm64 ]; then echo "- not on a Mac entry: the packaged, signed app\'s own Keychain item in a user\'s login keychain (the app check\'s item is made and read by the npm Electron under Playwright, in a keychain of the run\'s; the packaged app\'s stays with the pre-stable pass on a real Mac)"; fi')
  })

  it('on the macos-arm64 entry, makes a keychain of the run\'s the account\'s default before the app check, its password masked and given to security on standard input only, and puts the account\'s own back whatever happened', () => {
    const make = macStep('Make a keychain of the run\'s, as the account\'s default, for the app machine check')
    expect(make.if).toBe(ARM64_UNLESS_CANCELLED)
    expect(evalIf(make.if, { matrix: OTHER })).toBe(false)
    expect(make.env).toEqual({ K: '${{ runner.temp }}/aicc-app-keychain' })
    // Its own folder, never the keychain readings' one (the two steps' clean-ups each delete their own).
    expect(make.env?.K).not.toBe(macStep('Make the keychain readings').env?.K)
    // Directly before the app check, after the build.
    expect(macAt('Make a keychain of the run\'s')).toBe(macAt('Run the app machine check') - 1)
    expect(macAt('Make a keychain of the run\'s')).toBeGreaterThan(macAt('Delete the throwaway keychain'))
    const lines = linesOf(make)
    expect(lines.slice(0, 3)).toEqual(['set -euo pipefail', 'umask 077', 'mkdir -p "$K"'])
    // The account's default and search list kept for the clean-up, before anything changes them.
    expect(lines).toContain('security default-keychain -d user > "$K/default.before" 2>/dev/null || : > "$K/default.before"')
    expect(lines).toContain('security list-keychains -d user > "$K/search-list.before"')
    // The password: random, masked on the line it is made, given to security on standard input only, and gone after the unlock.
    expect(lines).toContain('kp=$(openssl rand -hex 24); echo "::add-mask::$kp"')
    expect(lines).toContain('printf \'create-keychain -p "%s" "%s"\\n\' "$kp" "$K/app.keychain-db" | security -i >/dev/null 2>&1')
    expect(lines).toContain('printf \'unlock-keychain -p "%s" "%s"\\n\' "$kp" "$K/app.keychain-db" | security -i >/dev/null 2>&1')
    expect(lines.indexOf('unset kp')).toBe(lines.findIndex((l) => l.startsWith('printf \'unlock-keychain')) + 1)
    for (const l of lines.filter((x) => x.includes('$kp'))) expect(l, l).toMatch(/^(kp=\$\(openssl rand -hex 24\); echo "::add-mask::\$kp"|printf '(create|unlock)-keychain -p "%s" "%s"\\n' "\$kp" "\$K\/app\.keychain-db" \| security -i >\/dev\/null 2>&1)$/)
    expect(String(make.run)).not.toMatch(/(^|[;&|(]\s*)security\s+(create|unlock)-keychain\s+-p/m)
    expect(lines.findIndex((l) => l.includes('$kp') && !l.startsWith('kp='))).toBeGreaterThan(lines.indexOf('kp=$(openssl rand -hex 24); echo "::add-mask::$kp"'))
    // Unlocked for the run (it locks itself only after two hours idle), the default and the only keychain searched (the runner's login
    // keychain, whose lock the run does not control, out of every search the app makes), each read back.
    expect(lines).toContain('security set-keychain-settings -u -t 7200 "$K/app.keychain-db"')
    expect(lines.filter((l) => l.startsWith('security list-keychains -d user -s '))).toEqual(['security list-keychains -d user -s "$K/app.keychain-db"'])
    expect(lines).toContain('[ "$searched" = "$K/app.keychain-db" ] || { echo "::error::the account\'s search list is not the run\'s keychain alone: $searched"; exit 1; }')
    expect(lines).toContain('security default-keychain -d user -s "$K/app.keychain-db"')
    expect(lines).toContain('security show-keychain-info "$K/app.keychain-db" || { echo "::error::the run\'s keychain is locked"; exit 1; }')
    expect(lines).toContain('[ "$now" = "$K/app.keychain-db" ] || { echo "::error::the account\'s default keychain is $now, not the run\'s"; exit 1; }')
    // The clean-up: after the app check's verdict, whatever happened, on that entry only; the account's own default and list back, the run's keychain deleted.
    const clean = macStep('Put the account\'s default keychain and search list back, and delete the run\'s')
    expect(clean.if).toBe(ARM64_ALWAYS)
    expect(evalIf(clean.if, { matrix: OTHER })).toBe(false)
    expect(clean.env).toEqual(make.env)
    expect(macAt('Put the account\'s default keychain')).toBe(macAt('Fail the app machine check') + 1)
    const back = linesOf(clean)
    expect(back[0]).toBe('set +e -uo pipefail')
    expect(back).toContain('security list-keychains -d user -s ${list[@]+"${list[@]}"} || echo "::warning::the search list was not put back"')
    expect(back).toContain('security default-keychain -d user -s "$was" || echo "::warning::the default keychain was not put back"')
    expect(back).toContain('security delete-keychain "$K/app.keychain-db" || echo "::warning::the run\'s keychain was not deleted"')
    expect(back).toContain('rm -rf -- "${K:?}"')
    expect(back.indexOf('security delete-keychain "$K/app.keychain-db" || echo "::warning::the run\'s keychain was not deleted"')).toBeGreaterThan(back.indexOf('security default-keychain -d user -s "$was" || echo "::warning::the default keychain was not put back"'))
    // The upload takes neither keychain folder.
    expect(String(macStep('Upload the two programs, the manifest and the readings').with?.path)).not.toMatch(/aicc-(app-)?keychain/)
  })
})

// Lane L7 part 2f's fix round (the independent review: item B's sh-family sink proof never ran,
// because the `test` job does not start on a dispatch): the session folder's real-shell file on
// every Linux and Mac entry, right after a module check and before the app check's build, then its
// own verdict and its row in the leg's summary. The file registers each system's rows on that
// system only, so a run on one counts no skipped row as not passed (scripts/ci/vitest-ran.mjs).
describe('ci.yml: the session folder\'s real-shell rows on every Linux and Mac entry (lane L7 part 2f\'s fix round)', () => {
  const RUN = 'npx vitest run tests/unit/remote-helper/session-folder-real-shell.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-folder-real-shell.json"'
  const rows: Array<[string, () => Job, string, () => Entry[]]> = [
    ['Linux', () => job, 'Fail the logind check when no test ran, or one did not pass', () => [entry(job, 'linux-x64'), entry(job, 'linux-arm64')]],
    ['macOS', () => mac, 'Fail the restart check when no test ran, or one did not pass', () => macLegs()],
  ]
  for (const [name, j, after, legs] of rows) {
    it(`runs on every ${name} entry right after "${after}", whenever the job was not cancelled, then its verdict, and its row is in the summary`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf(after) + 1
      expect(at).toBeGreaterThan(0)
      expect(ids[at]).toBe("Run the session folder's real-shell rows on this runner's sh family (lane L7 part 2f)")
      expect(ids[at + 1]).toBe('Fail the real-shell rows when no test ran, or one did not pass')
      const [runStep, verdict] = [steps[at], steps[at + 1]]
      expect(legs().length).toBe(2)
      for (const s of [runStep, verdict]) {
        expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
        for (const m of legs()) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
      }
      expect(String(runStep.run).trim()).toBe(RUN)
      expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
      expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-folder-real-shell.json' })
      expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
      expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'session folder real-shell rows (sh family, lane L7 part 2f)' vitest-folder-real-shell.json")
    })
  }

  it('the file carries the quarantine header (CI only), and registers each system\'s rows on that system only', () => {
    const file = read('tests/unit/remote-helper/session-folder-real-shell.test.ts')
    // Its first line is the quarantine header (its two words split here, so this file is not taken for one).
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain(String.raw`if (POSIX) describe('the session\'s folder through the sh family\'s wrapper, on real shells (lane L7 part 2f)', () => {`)
    expect(file).toContain(String.raw`if (WIN) describe('the session\'s folder through cmd.exe and PowerShell on a Windows machine, on the real shells (lane L7 part 2f)', () => {`)
    expect(file).not.toMatch(/describe\.skipIf/)
  })
})

// beta.33 lane V5's review round, an independent recheck: the `journals`
// script's sh block had never run on a real sh (the `test` job does not start on a dispatch, and
// the session folder's step runs another file), so its write path had only text pins behind it.
// Its file on every Linux and Mac entry, right after the session folder's verdict, then its own
// verdict and its row in the leg's summary. The file registers each system's rows on that system
// only, so a run on one counts no skipped row as not passed (scripts/ci/vitest-ran.mjs).
describe('ci.yml: the journals script\'s real-shell rows on every Linux and Mac entry', () => {
  const RUN = 'npx vitest run tests/unit/remote-helper/journals-real-shell.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-journals-real-shell.json"'
  const rows: Array<[string, () => Job, () => Entry[]]> = [
    ['Linux', () => job, () => [entry(job, 'linux-x64'), entry(job, 'linux-arm64')]],
    ['macOS', () => mac, () => macLegs()],
  ]
  for (const [name, j, legs] of rows) {
    it(`runs on every ${name} entry right after the session folder's verdict, whenever the job was not cancelled, with retries off and a report of its own, then its verdict, and its row is in the summary`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf('Fail the real-shell rows when no test ran, or one did not pass') + 1
      expect(at).toBeGreaterThan(0)
      expect(ids[at]).toBe("Run the journals script's real-shell rows on this runner's sh")
      expect(ids[at + 1]).toBe('Fail the journals real-shell rows when no test ran, or one did not pass')
      const [runStep, verdict] = [steps[at], steps[at + 1]]
      expect(legs().length).toBe(2)
      for (const s of [runStep, verdict]) {
        expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
        for (const m of legs()) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
      }
      expect(String(runStep.run).trim()).toBe(RUN)
      expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
      expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-journals-real-shell.json' })
      expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
      // Its report is its own: the session folder's verdict never reads it, and this one never reads the session folder's.
      expect(String(runStep.run)).not.toContain('vitest-folder-real-shell.json')
      expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'journals script real-shell rows (sh)' vitest-journals-real-shell.json")
    })
  }

  it('the file carries the quarantine header (CI only), registers each system\'s rows on that system only, and fails at load, not skips, where RUNNER_TEMP is missing', () => {
    const file = read('tests/unit/remote-helper/journals-real-shell.test.ts')
    // Its first line is the quarantine header (its two words split here, so this file is not taken for one).
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain("if (POSIX) describe('the journals script on a real sh', () => {")
    expect(file).toContain("if (WIN) describe('the journals script under the real powershell.exe', () => {")
    expect(file).not.toMatch(/describe\.skipIf|\bit\.skipIf|\.skip\(|\.todo\(/)
    // A POSIX run with no RUNNER_TEMP is an error at load (CI or not): it made no home, so it says nothing about the script.
    expect(file).toContain("if (POSIX && !BASE) throw new Error('RUNNER_TEMP is needed: ")
    expect(file).not.toMatch(/process\.env\.CI/)
  })

  // The first dispatch's two Linux legs (run 48451339041) ran the sh block on a real dash: seven rows passed, and the one that hands
  // the script `..` and `../<id>` was refused by the home guard, which resolves a relative argument against the spawn's working
  // folder: from the checkout, `..` is the runner's work folder, in a real home. The spawn now runs in the test home. The guard's own
  // rule is run here on the CI layout (POSIX paths, nothing on disk), over the values that row passes.
  it('the sh block\'s refused shapes (`..`, `../<id>`) are handed to the script from the test home, which the home guard accepts, and not from the checkout, which it refuses', () => {
    const file = read('tests/unit/remote-helper/journals-real-shell.test.ts')
    expect(file).toContain("cwd: h, env: { HOME: h, PATH: process.env.PATH || '/usr/bin:/bin' }")
    const missing = (): never => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }
    const checker = createHomeChecker({
      platform: 'linux',
      realRoots: ['/home/runner'],
      allowedRoots: [{ path: '/home/runner/work/_temp', kind: 'tmp' }, { path: '/home/runner/work/ai-code-conductor/ai-code-conductor', kind: 'project' }],
      fsImpl: { lstatSync: () => undefined, realpathSync: missing, readlinkSync: missing, readdirSync: () => [] },
    })
    const CHECKOUT = '/home/runner/work/ai-code-conductor/ai-code-conductor'
    const TEST_HOME = '/home/runner/work/_temp/aicc-journals-sh-0123abcd/h3'
    const OLD = '7399b534-0d3c-4b55-9f2a-0123456789ab'
    const values = ['..', '.claude', '.', 'a/b', `../${OLD.slice(3)}`, 'x', OLD.toUpperCase(), '-home-dev-work', OLD]
    for (const v of values) expect(checker.argHit(v, TEST_HOME), `from the test home: ${v}`).toBeNull()
    // The checkout is what the first dispatch used: it refuses exactly the two parent shapes.
    expect(values.filter((v) => checker.argHit(v, CHECKOUT) !== null)).toEqual(['..', `../${OLD.slice(3)}`])
    expect(checker.classify(TEST_HOME)).toBeNull()
  })

  it('a report with one skipped row fails the verdict, and one with every row passed does not (what the file\'s registration is for)', () => {
    expect(judge({ numTotalTests: 8, numPassedTests: 8, numFailedTests: 0, testResults: [] }).ok).toBe(true)
    expect(judge({ numTotalTests: 8, numPassedTests: 7, numFailedTests: 0, testResults: [] }).ok).toBe(false)
    expect(judge({ numTotalTests: 0, numPassedTests: 0, numFailedTests: 0, testResults: [] }).ok).toBe(false)
  })
})

// 2.1.3-beta.39 (lane LEG39, PR 1): an independent review found the tmux re-attach step's
// real-shell file never ran in CI (the `test` job does not start on a dispatch). Its file on
// every Linux and Mac entry, right after the journals script's verdict, then its own verdict
// and its row in the leg's summary, on the same footing as the journals script's. The file
// registers each system's rows on that system only (no skipped row fails the verdict), and
// an entry with no tmux fails its own row.
describe('ci.yml: the tmux re-attach step\'s real-shell rows on every Linux and Mac entry', () => {
  const RUN = 'npx vitest run tests/unit/remote-helper/tmux-reattach-sh.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-tmux-reattach-real-shell.json"'
  const rows: Array<[string, () => Job, () => Entry[]]> = [
    ['Linux', () => job, () => [entry(job, 'linux-x64'), entry(job, 'linux-arm64')]],
    ['macOS', () => mac, () => macLegs()],
  ]
  for (const [name, j, legs] of rows) {
    it(`runs on every ${name} entry right after the journals script's verdict, whenever the job was not cancelled, with retries off and a report of its own, then its verdict, and its row is in the summary`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf('Fail the journals real-shell rows when no test ran, or one did not pass') + 1
      expect(at).toBeGreaterThan(0)
      expect(ids[at]).toBe("Run the tmux re-attach step's real-shell rows on this runner's sh family and tmux (lane LEG39)")
      expect(ids[at + 1]).toBe('Fail the tmux re-attach real-shell rows when no test ran, or one did not pass')
      const [runStep, verdict] = [steps[at], steps[at + 1]]
      expect(legs().length).toBe(2)
      for (const s of [runStep, verdict]) {
        expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
        for (const m of legs()) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
      }
      expect(String(runStep.run).trim()).toBe(RUN)
      expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
      expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-tmux-reattach-real-shell.json' })
      expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
      // Its report is its own: neither the journals script's verdict nor the session folder's reads it, and this one reads neither.
      expect(String(runStep.run)).not.toContain('vitest-journals-real-shell.json')
      expect(String(runStep.run)).not.toContain('vitest-folder-real-shell.json')
      expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'tmux re-attach step real-shell rows (sh family and tmux, lane LEG39)' vitest-tmux-reattach-real-shell.json")
    })

    it(`installs tmux on the ${name} job before the step runs (the real-tmux rows have a tmux to find)`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf("Run the tmux re-attach step's real-shell rows on this runner's sh family and tmux (lane LEG39)")
      const installs = steps.slice(0, at).filter((s) => /\btmux\b/.test(String(s.run ?? '')) && /(apt-get install|brew install|\binstall -m 755)/.test(String(s.run ?? '')))
      expect(installs.length, 'a step before it installs tmux').toBeGreaterThan(0)
    })
  }

  it('the file carries the quarantine header (CI only), registers each system\'s rows on that system only, and fails its own row, not skips, where an e2e leg has no tmux', () => {
    const file = read('tests/unit/remote-helper/tmux-reattach-sh.test.ts')
    // Its first line is the quarantine header (its two words split here, so this file is not taken for one).
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain("if (POSIX) describe('the tmux re-attach step on real shells (2.1.3-beta.39)', () => {")
    expect(file).toContain("if (REAL_TMUX || E2E_LEG) describe('the tmux re-attach step against a real tmux (2.1.3-beta.39)', () => {")
    expect(file).toContain("if (!POSIX) describe('the tmux re-attach step on a system with no /bin/sh (2.1.3-beta.39)', () => {")
    expect(file).not.toMatch(/describe\.skipIf|\bit\.skipIf|\.skip\(|\.todo\(/)
    expect(file).toContain('const E2E_LEG = POSIX && !!process.env.REMOTE_HELPER_OUT')
    expect(file).toContain("it('has a real tmux on the runner (the remote-helper-e2e legs install one)', () => {")
  })
})

// 2.1.3-beta.39, lane CPC39: a container config's own command runs on its machine first, as a one-shot step of its own through the
// session helper; its fixed texts (the sh family's wrapper) run on every Linux and Mac entry's real shells, after the tmux re-attach
// step's rows, then their own verdict and their row in the leg's summary. The file registers each system's rows on that system only,
// so a run on one counts no skipped row as not passed (scripts/ci/vitest-ran.mjs); the Windows rows of the same file run in the
// Windows unit parts (the full suite, sharded), where it is one more file.
describe('ci.yml: the machine step\'s real-shell rows on every Linux and Mac entry (lane CPC39)', () => {
  // 2.1.3-beta.39 (lane LEG39, PR 2): the same report also holds a post-connect command on a login shell outside the sh family (post-connect-login-shells-real.test.ts).
  const RUN = 'npx vitest run tests/unit/remote-helper/machine-step-real-shell.test.ts tests/unit/remote-helper/post-connect-login-shells-real.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-machine-step-real-shell.json"'
  // Lane MACP43: the Linux legs, which install fish, run the picture folder's PATH step on the real shells in the same step.
  // #911: and, with the Berkeley csh and tcsh both there, every fixed script handed over by each.
  const LINUX_RUN = RUN.replace('post-connect-login-shells-real.test.ts ', 'post-connect-login-shells-real.test.ts tests/unit/remote-helper/picture-bin-real-shell.test.ts tests/unit/remote-helper/scripts-csh-history.test.ts ')
  const rows: Array<[string, () => Job, () => Entry[], string]> = [
    ['Linux', () => job, () => [entry(job, 'linux-x64'), entry(job, 'linux-arm64')], LINUX_RUN],
    ['macOS', () => mac, () => macLegs(), RUN],
  ]
  for (const [name, j, legs, run] of rows) {
    it(`runs on every ${name} entry right after the tmux re-attach step's verdict, whenever the job was not cancelled, with retries off and a report of its own, then its verdict, and its row is in the summary`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf('Fail the tmux re-attach real-shell rows when no test ran, or one did not pass') + 1
      expect(at).toBeGreaterThan(0)
      expect(ids[at]).toBe("Run the machine step's real-shell rows on this runner's sh family (lane CPC39)")
      expect(ids[at + 1]).toBe('Fail the machine step real-shell rows when no test ran, or one did not pass')
      const [runStep, verdict] = [steps[at], steps[at + 1]]
      expect(legs().length).toBe(2)
      for (const s of [runStep, verdict]) {
        expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
        for (const m of legs()) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
      }
      expect(String(runStep.run).trim()).toBe(run)
      expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
      expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-machine-step-real-shell.json' })
      expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
      // Its report is its own: no other real-shell verdict reads it, and this one reads none of theirs.
      for (const other of ['vitest-journals-real-shell.json', 'vitest-folder-real-shell.json', 'vitest-tmux-reattach-real-shell.json', 'vitest-container-real-shell.json']) expect(String(runStep.run)).not.toContain(other)
      expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'machine step real-shell rows (sh family, lane CPC39)' vitest-machine-step-real-shell.json")
    })
  }

  it('the file of the login shell rows carries the quarantine header (CI only), registers each shell\'s rows where the shell is, and always has a row that passes where there is none', () => {
    const file = read('tests/unit/remote-helper/post-connect-login-shells-real.test.ts')
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain("if (!POSIX || found === '') continue")
    expect(file).toContain("describe('where these rows run (LEG39 PR 2)', () => {")
    expect(file).not.toMatch(/describe\.skipIf|\bit\.skipIf|\.skip\(|\.todo\(/)
  })

  it('the Linux legs install Debian\'s csh beside tcsh, so the csh rows also run the Berkeley csh (with tcsh alone, /bin/csh answers as tcsh), and a pseudo-terminal driver is there for the Ctrl-C rows (LEG39 PR 2, review round 1)', () => {
    const yml = read('.github/workflows/ci.yml')
    expect(yml).toContain('openssh-server netcat-openbsd tmux tcsh csh zsh fish ksh')
    const file = read('tests/unit/remote-helper/post-connect-login-shells-real.test.ts')
    expect(file).toContain("'bsd-csh'")
    expect(file).toContain("from './pty-driver'")
    // The driver is Python's pty (the runners have python3), not the app's node-pty build.
    expect(read('tests/unit/remote-helper/pty-driver.ts')).toContain('import fcntl, json, os, pty, select, struct, sys, termios, time')
  })

  it('the file carries the quarantine header (CI only), and registers each system\'s rows on that system only', () => {
    const file = read('tests/unit/remote-helper/machine-step-real-shell.test.ts')
    // Its first line is the quarantine header (its two words split here, so this file is not taken for one).
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain("if (POSIX) describe('the machine step on the real sh family (CPC39: MACHINE_STEP_WRAPPER)', () => {")
    expect(file).toContain("if (WIN) describe('the machine step on the real Windows shells (CPC39)', () => {")
    expect(file).not.toMatch(/describe\.skipIf|\bit\.skipIf|\.skip\(|\.todo\(/)
  })
})

// 2.1.3-beta.39, lane LEG39 (PR 4): a CLI tab whose post-connect command opens a shell of a closed table has the CLI made that shell's own
// command, run through a fixed wrapper (session.ts POST_CONNECT_OPENS_WRAPPER). The launch runs on every Linux and Mac entry's real shells
// with stand-in programs, right after the machine step's verdict, then its own verdict and its own row in the leg's summary. Its Windows part
// is one pure row, run in the Windows unit parts (the full suite, sharded).
describe('ci.yml: the opens-a-shell real-shell rows on every Linux and Mac entry (lane LEG39, PR 4)', () => {
  const RUN = 'npx vitest run tests/unit/remote-helper/post-connect-opens-real-shell.test.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$REMOTE_HELPER_OUT/vitest-opens-real-shell.json"'
  const rows: Array<[string, () => Job, () => Entry[]]> = [
    ['Linux', () => job, () => [entry(job, 'linux-x64'), entry(job, 'linux-arm64')]],
    ['macOS', () => mac, () => macLegs()],
  ]
  for (const [name, j, legs] of rows) {
    it(`runs on every ${name} entry right after the machine step's verdict, whenever the job was not cancelled, with retries off and a report of its own, then its verdict, and its row is in the summary`, () => {
      const steps = j().steps
      const ids = steps.map(stepId)
      const at = ids.indexOf('Fail the machine step real-shell rows when no test ran, or one did not pass') + 1
      expect(at).toBeGreaterThan(0)
      expect(ids[at]).toBe("Run the opens-a-shell real-shell rows on this runner's sh family (lane LEG39, PR 4)")
      expect(ids[at + 1]).toBe('Fail the opens-a-shell real-shell rows when no test ran, or one did not pass')
      const [runStep, verdict] = [steps[at], steps[at + 1]]
      expect(legs().length).toBe(2)
      for (const s of [runStep, verdict]) {
        expect([s.if, s.shell], stepId(s)).toEqual(['${{ !cancelled() }}', 'bash'])
        for (const m of legs()) expect(evalIf(s.if, { matrix: m }), `${stepId(s)} on ${m.leg}`).toBe(true)
      }
      expect(String(runStep.run).trim()).toBe(RUN)
      expect(runStep.env).toEqual({ REMOTE_HELPER_OUT: '${{ runner.temp }}/remote-helper-e2e' })
      expect(verdict.env).toEqual({ REPORT: '${{ runner.temp }}/remote-helper-e2e/vitest-opens-real-shell.json' })
      expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs "$REPORT"')
      // Its report is its own: no other real-shell verdict reads it, and this one reads none of theirs.
      for (const other of ['vitest-journals-real-shell.json', 'vitest-folder-real-shell.json', 'vitest-tmux-reattach-real-shell.json', 'vitest-container-real-shell.json', 'vitest-machine-step-real-shell.json']) expect(String(runStep.run)).not.toContain(other)
      expect(String(steps[ids.indexOf('List the checks the leg ran in its summary')].run)).toContain("row 'opens-a-shell real-shell rows (sh family, lane LEG39 PR 4)' vitest-opens-real-shell.json")
    })
  }

  it('the file carries the quarantine header (CI only), registers its system rows on that system only, and a command the table does not take is refused on every system', () => {
    const file = read('tests/unit/remote-helper/post-connect-opens-real-shell.test.ts')
    // Its first line is the quarantine header (its two words split here, so this file is not taken for one).
    expect(file.split('\n')[0].startsWith(`// ${'HOST'} ${'QUARANTINE'}: `)).toBe(true)
    expect(file).toContain("if (POSIX) describe('a CLI tab whose command opens a shell of the table, on the real sh family (LEG39 PR 4: POST_CONNECT_OPENS_WRAPPER)', () => {")
    expect(file).toContain("describe('a command the table does not take is refused at the launch, on every system (LEG39 PR 4)', () => {")
    expect(file).not.toMatch(/describe\.skipIf|\bit\.skipIf|\.skip\(|\.todo\(/)
  })
})

// 2.1.3-beta.37, lane STALLDIAG: an app start in the app check stalled twice
// with nothing kept (CI runs 49049037190 and 48985535213). launchIsolatedApp
// now names a launch step that does not answer and keeps its readings in the
// test's output folder (tests/e2e/helpers/launch-stall.ts), under
// test-results, the folder a `playwright test` run writes to unless --output
// names another, and clears when it starts (Playwright's "clear output"). So
// each Remote helper e2e job runs Playwright once, so no later run clears it
// first, and uploads the readings from it whatever happened. Only those files,
// by name: the artifact is public, and the rest of test-results is whatever
// Playwright writes there. Its page snapshots (error-context.md) hold each
// input's value (its ARIA snapshot keeps an input's value unless it is a
// checkbox, radio or file input, a password field's too), the saved password
// case fills the Add panel's password field with the run's throwaway password,
// and a trace or a screenshot, if the config ever turned one on, would hold the
// same. A list of what to leave out is safe only until the next setting
// nobody thought of; a list of what to keep is safe whatever Playwright writes.
describe('ci.yml: each Remote helper e2e job uploads the stall readings from the app check\'s Playwright folder, and nothing else of it', () => {
  // Each job's whole upload list: the two programs (and the manifest), the run's own folder, and the stall readings by name.
  const READINGS = 'test-results/**/launch-stall-*.json'
  const UPLOADS = {
    'remote-helper-e2e': { name: 'Upload the two programs, the manifest and the readings', paths: ['helper/target/remote-helper-e2e', '${{ runner.temp }}/remote-helper-e2e', READINGS] },
    'remote-helper-e2e-macos': { name: 'Upload the two programs, the manifest and the readings', paths: ['helper/target/remote-helper-e2e', '${{ runner.temp }}/remote-helper-e2e', READINGS] },
    'remote-helper-e2e-windows': { name: 'Upload the two programs and the readings', paths: ['helper/target/debug/aicc-helper.exe', 'helper/target/debug/aicc-fake-cli.exe', WIN_OUT, READINGS] },
  } as const

  it('runs the app check as the job\'s one Playwright run, into the default folder, before the upload; the upload is the job\'s last step, whatever happened', () => {
    for (const [id, { name }] of Object.entries(UPLOADS)) {
      const j = ci.jobs[id]
      const runs = j.steps.filter((s) => /\bplaywright test\b/.test(String(s.run ?? '')))
      expect(runs.map((s) => String(s.name)), id).toHaveLength(1)
      expect(String(runs[0].run), id).toContain('playwright test tests/e2e/remote-app-machine.spec.ts ')
      expect(String(runs[0].run), id).toContain(` ${UPGRADE_SPEC} `)
      expect(String(runs[0].run), id).not.toMatch(/--output\b/)
      expect(runs[0]['working-directory'], id).toBeUndefined()
      const upload = j.steps.find((s) => s.name === name)
      expect(upload, id).toBeDefined()
      expect(j.steps.indexOf(upload!), id).toBeGreaterThan(j.steps.indexOf(runs[0]))
      expect(j.steps.indexOf(upload!), id).toBe(j.steps.length - 1)
      expect(String(upload!.uses), id).toMatch(/^actions\/upload-artifact@[0-9a-f]{40}$/)
      expect(upload!.if, id).toBe('always()')
      expect(upload!.with?.['retention-days'], id).toBe(14)
      expect(upload!.with?.['if-no-files-found'], id).toBe('warn')
    }
  })

  it('names the readings\' files and nothing else of test-results: no bare folder, no wildcard that takes more, no exclusion list that a new Playwright setting could outgrow', () => {
    for (const [id, { name, paths: expected }] of Object.entries(UPLOADS)) {
      const upload = ci.jobs[id].steps.find((s) => s.name === name)
      const paths = String(upload!.with?.path).split('\n').map((l) => l.trim()).filter(Boolean)
      // The whole list, on each of the three jobs (the Linux and Windows jobs pin theirs above as well): a line added to any of them fails here.
      expect(paths, id).toEqual(expected)
      expect(paths.filter((p) => /^!?(\.\/)?test-results/.test(p)), id).toEqual(['test-results/**/launch-stall-*.json'])
      expect(paths.filter((p) => p.startsWith('!')), id).toEqual([])
    }
  })

  it('is where the stall readings are written, under that name: the running test\'s output folder', () => {
    const helper = read('tests/e2e/helpers/electron-app.ts')
    expect(helper).toContain('test.info().outputDir')
    expect(helper).toContain('const name = `launch-stall-${path.basename(dataDir)}.json`')
    expect(read('playwright.config.ts')).not.toMatch(/\boutputDir\b/)
  })
})

// Lane MACP41, stage 3 (issue 813): the Windows to Linux probe, a job of its own.
describe('ci.yml: the Windows to Linux probe (remote-helper-e2e-wsl, lane MACP41 stage 3)', () => {
  const wsl = ci.jobs['remote-helper-e2e-wsl']
  const wslStep = (start: string): Step => {
    const s = wsl.steps.find((x) => String(x.name ?? '').startsWith(start))
    if (!s) throw new Error(`no step starting "${start}" in the probe job`)
    return s
  }

  it('is a job of its own on its own dispatch input: no other job needs it, it needs no other job, and the legs above do not name it', () => {
    expect(wsl).toBeDefined()
    expect(String(wsl.if)).toBe("github.event_name == 'workflow_dispatch' && inputs.remote_helper_wsl == true")
    const input = ci.on.workflow_dispatch.inputs.remote_helper_wsl as { type?: string; default?: unknown; description?: string }
    expect(input.type).toBe('boolean')
    expect(input.default).toBe(false)
    expect(wsl.needs).toBeUndefined()
    expect(Object.entries(ci.jobs).filter(([id, j]) => id !== 'remote-helper-e2e-wsl' && ([] as unknown[]).concat(j.needs ?? []).includes('remote-helper-e2e-wsl'))).toEqual([])
    // The other legs' input does not start it, and it does not start with theirs.
    for (const id of ['remote-helper-e2e', 'remote-helper-e2e-macos', 'remote-helper-e2e-windows']) expect(String(ci.jobs[id].if), id).not.toContain('remote_helper_wsl')
    expect(wsl['continue-on-error']).toBeUndefined()
    // Not a required check, and not in the release gate.
    expect(read('.github/workflows/release.yml')).not.toContain('remote-helper-e2e-wsl')
  })

  it('has a short job limit that no step raises, read permissions only, no secret, and a hosted Windows runner', () => {
    expect(wsl['runs-on']).toBe('windows-2025')
    // Short on purpose: WSL version 2's set-up can freeze a job (actions/runner-images #14938), and only a job limit ends one.
    expect(wsl['timeout-minutes']).toBe(30)
    for (const s of wsl.steps) expect((s as { 'timeout-minutes'?: unknown })['timeout-minutes'], String(s.name ?? s.uses)).toBeUndefined()
    expect(wsl.permissions).toEqual({ contents: 'read' })
    expect(JSON.stringify(wsl)).not.toMatch(/secrets\.|GITHUB_TOKEN|github\.token/)
    const checkout = wsl.steps.find((s) => String(s.uses ?? '').startsWith('actions/checkout@'))
    expect(checkout?.with).toEqual({ 'persist-credentials': false })
    for (const s of wsl.steps.filter((x) => x.uses)) expect(String(s.uses), String(s.uses)).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}$/)
    for (const s of wsl.steps) expect(String(s.run ?? ''), String(s.name)).not.toContain('${{')
  })

  it('takes the leg of a Linux x86-64 machine, though the app is on Windows', () => {
    expect(wsl.env).toMatchObject({ REMOTE_HELPER_ROW: 'linux-x64', REMOTE_HELPER_ARCH: 'x86_64', REMOTE_HELPER_TARGET: 'x86_64-unknown-linux-musl', REMOTE_HELPER_RC_FILE: '~/.bashrc' })
    // A job's own env cannot name the runner context (the workflow would not parse): the readings' folder is named by a step.
    expect(JSON.stringify(wsl.env ?? {})).not.toContain('runner.')
    expect(String(wslStep('Name the readings folder').run)).toContain('REMOTE_HELPER_OUT=$out')
    expect(wsl.steps.indexOf(wslStep('Name the readings folder'))).toBeLessThan(wsl.steps.indexOf(wslStep('Build the static Linux helper')))
  })

  it('downloads directly only three things, each with its checksum checked before use: the distribution (SHA-256) and the two npm tarballs (SHA-512 integrity)', () => {
    const fetchStep = wslStep('Fetch the pinned distribution')
    expect(fetchStep.env).toEqual({
      DISTRO_URL: 'https://cloud-images.ubuntu.com/wsl/releases/24.04/20240423/ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz',
      DISTRO_SHA256: '8251e27ffff381a4af5f41dcb94d867de3e0d9774a9241908ab34555d99315ea',
    })
    expect(String(fetchStep.run)).toContain('if ($got -ne $env:DISTRO_SHA256) { throw')
    // A dated folder, never the moving `current`.
    expect(String(fetchStep.env?.DISTRO_URL)).not.toContain('/current/')
    // Checked before the import.
    expect(String(fetchStep.run).indexOf('DISTRO_SHA256')).toBeLessThan(String(fetchStep.run).indexOf('--import'))
    const pkgs = String(wslStep('Fetch the pinned Claude Code and Codex tarballs').run)
    expect(pkgs).toContain('claude-code-linux-x64/-/claude-code-linux-x64-2.1.332.tgz')
    expect(pkgs).toContain('sha512-f4JWhzwYutJIHScC7/dYOPX6s28tt7ZADhsOi8zwOHq5fFPEuUeChh2NMfinSg0GrUckYxaeebC4h0DqiKzLcw==')
    expect(pkgs).toContain('codex-0.157.1-linux-x64.tgz')
    expect(pkgs).toContain('sha512-Eac8XlC0nCXSeUjDU9l8yLJ6P9evv1mO+AnvILoNwlegBC7B3AVXqJ05QcMhQX7RcJ3Lk2618ykCb2X2ui8VAQ==')
    expect(pkgs).toContain('if ($got -ne $p.integrity) { throw')
    // No other download in the job: every address it fetches by is one of these three.
    const urls = [...JSON.stringify(wsl).matchAll(/https?:\/\/[^\s'"\\]+/g)].map((m) => m[0]).filter((u) => !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(u))
    expect(urls.map((u) => u.replace(/[,;)]+$/, ''))).toEqual([
      'https://cloud-images.ubuntu.com/wsl/releases/24.04/20240423/ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz',
      'https://registry.npmjs.org/@anthropic-ai/claude-code-linux-x64/-/claude-code-linux-x64-2.1.332.tgz',
      'https://registry.npmjs.org/@openai/codex/-/codex-0.157.1-linux-x64.tgz',
    ].filter((u) => urls.some((x) => x.startsWith(u))).map((u) => urls.find((x) => x.startsWith(u))!.replace(/[,;)]+$/, '')))
  })

  // The test above counts the direct downloads. The job also installs through package managers; this names each of those.
  it('installs through package managers only what the repo pins or the distribution\'s own archive offers: npm ci, the pinned Rust toolchain, and one apt package, openssh-server', () => {
    const script = read('helper/probes/b41-wsl-setup.sh').split('\n').filter((l) => !l.trim().startsWith('#'))
    const installs = script.filter((l) => /\bapt(-get)?\b/.test(l) && /\binstall\b/.test(l))
    expect(installs, 'one install line in the set-up script').toHaveLength(1)
    const words = installs[0].trim().split(/\s+/)
    expect(words.slice(words.indexOf('install') + 1).filter((w) => !w.startsWith('-')), 'the only package named').toEqual(['openssh-server'])
    expect(script.filter((l) => /\b(pip3?|npm|npx|curl|wget|snap|dpkg|add-apt-repository|apt-key|gem|cargo)\b/.test(l)), 'no other way of fetching or installing in the set-up script').toEqual([])
    // The job's own steps: the package managers it runs, each line.
    const lines = wsl.steps.flatMap((s) => String(s.run ?? '').split('\n')).map((l) => l.trim()).filter((l) => /^(npm ci|rustup|cargo build)\b/.test(l))
    expect(lines).toEqual([
      'npm ci --ignore-scripts',
      'rustup show active-toolchain || rustup toolchain install',
      'rustup target add x86_64-unknown-linux-musl',
      'cargo build --locked --release --target x86_64-unknown-linux-musl --bin aicc-helper',
    ])
  })

  it('tries WSL version 1 first, reads the version back, and stops (not falls back unseen) when it is not 1', () => {
    const run = String(wslStep('Fetch the pinned distribution').run)
    expect(run).toContain('--set-default-version 1')
    expect(run).toContain('--version 1')
    expect(run).toContain('if ($version -ne \'1\') { throw')
    // Version 2 is not taken by this job as written: its freeze (runner-images #14938) is named where it would be.
    expect(JSON.stringify(wsl)).not.toMatch(/--set-version|--set-default-version 2/)
    expect(read('.github/workflows/ci.yml')).toContain('actions/runner-images #14938')
  })

  it('builds the static Linux helper on Windows with the toolchain\'s own linker, and writes its manifest, before the machine is set up', () => {
    const build = wslStep('Build the static Linux helper on Windows')
    expect(build['working-directory']).toBe('helper')
    expect(build.env).toEqual({ CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER: 'rust-lld' })
    expect(String(build.run)).toContain('cargo build --locked --release --target x86_64-unknown-linux-musl --bin aicc-helper')
    expect(String(wslStep('Write the helper\'s manifest').run)).toContain('node scripts/write-helper-manifest.mjs --only-present')
    expect(wsl.steps.indexOf(build)).toBeLessThan(wsl.steps.indexOf(wslStep('Set the distribution up')))
  })

  it('runs the one paste live file the other jobs run, on the Linux row, with its own verdict after it', () => {
    const run = wslStep('Run the clipboard paste check on the machine')
    expect(run.env).toEqual({
      REMOTE_HELPER_HOSTS: '${{ runner.temp }}/remote-helper-e2e/hosts.json',
      REMOTE_HELPER_BIN: 'helper/target/helper-linux-musl/aicc-helper',
      REMOTE_HELPER_MANIFEST: 'helper/target/helper-manifest/manifest.json',
    })
    expect(String(run.run)).toContain('npx vitest run --config vitest.live.config.ts tests/live/remote-paste.live.ts --retry=0 --reporter=default --reporter=json --outputFile.json="$env:REMOTE_HELPER_OUT/vitest-paste.json"')
    const verdict = wsl.steps[wsl.steps.indexOf(run) + 1]
    expect(verdict.name).toBe('Fail the paste check when no test ran, or one did not pass')
    expect(String(verdict.run).trim()).toBe('node scripts/ci/vitest-ran.mjs $env:REPORT')
    // Always: the distribution goes, and the readings are kept.
    expect(wslStep('Stop the distribution').if).toBe('always()')
    expect(wslStep('Upload the readings').if).toBe('always()')
    // The set-up inside the distribution is a file of the repo, written for sh, with line feeds.
    expect(read('helper/probes/b41-wsl-setup.sh')).not.toContain('\r')
    expect(String(wslStep('Set the distribution up').run)).toContain('helper/probes/b41-wsl-setup.sh')
  })
})

// Lane MACP41, stage 3, the review's findings: what the paste live file's assertions can tell apart. The file itself runs on
// CI only, so these read its source.
describe('tests/live/remote-paste.live.ts: each two-tabs assertion can tell the tabs apart', () => {
  /** The arguments of one call, split at its top-level commas (strings, brackets and parentheses counted). */
  const argsOf = (call: string): string[] => {
    const out: string[] = []
    let depth = 0
    let quote = ''
    let cur = ''
    for (const ch of call) {
      if (quote) { cur += ch; if (ch === quote) quote = ''; continue }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue }
      if (ch === '(' || ch === '[' || ch === '{') depth += 1
      if (ch === ')' || ch === ']' || ch === '}') depth -= 1
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue }
      cur += ch
    }
    if (cur.trim()) out.push(cur.trim())
    return out
  }
  const callsIn = (text: string): string[][] => [...text.matchAll(/await expectTook\(([^\n]*)\)\s*$/gm)].map((m) => argsOf(m[1]))
  const live = read('tests/live/remote-paste.live.ts')
  const testSix = live.slice(live.indexOf("it('6. "), live.indexOf("it('7. "))

  it('finds the four claims of the two Claude Code tabs, and the signature that takes a run as its eighth argument', () => {
    expect(live).toContain('async function expectTook(tab: Tab, label: string, p: Paste, picture: Buffer, sentence: string, from: number, others: Buffer[] = [], run?: string)')
    expect(callsIn(testSix).map((a) => `${a[0]} ${a[1]}`)).toEqual(["one 'together'", "two 'together'", "two 'together-again'", "one 'together-again'"])
  })

  it('names the tab\'s own run in every claim of the second pair too: both tabs say the same sentence there, so the other tab\'s picture in the wrong request would pass without it', () => {
    for (const a of callsIn(testSix)) {
      expect(a, `${a[0]} ${a[1]}: the eighth argument names the run`).toHaveLength(8)
      expect(a[7], `${a[0]} ${a[1]}`).toBe(`'paste-${a[0]}-1'`)
    }
  })
})

// Lane MACP41, stage 3, the review's findings: the built app's picture check (E20) must not pass on no line at all.
describe('tests/e2e/remote-app-machine.spec.ts E20: no picture path in the paste module\'s log lines, and at least one such line', () => {
  const spec = read('tests/e2e/remote-app-machine.spec.ts')
  const e20 = spec.slice(spec.indexOf("test('E20: "), spec.indexOf('// E15 (2.1.3-beta.31, lane L7): NOT the planned reproduction row.'))

  it('reads the E20 test', () => {
    expect(e20.length).toBeGreaterThan(500)
    expect(e20).toContain('closeTab(page, PICTURE.label, false)')
  })

  it('looks at every line the paste module logged since the paste (the tags [paste] and [clipboard-paste]), not the last twelve, and fails when there is none', () => {
    expect(e20).toMatch(/const pasteLines = mainLines\.slice\(pasteFrom\)\.filter\(\(l\) => \/\\\[\(paste\|clipboard-paste\)\\\]\/\.test\(l\)\)/)
    expect(e20).toMatch(/expect\(pasteLines\.length, [^\n]*\)\.toBeGreaterThan\(0\)/)
    expect(e20).toMatch(/for \(const l of pasteLines\) expect\(l, [^\n]*\)\.not\.toMatch\(/)
    expect(e20, 'the check no longer reads only the last twelve lines').not.toMatch(/for \(const l of lines\)/)
  })
})

// Lane MACP41, stage 3 (fix round 3): the Codex tab of the live check waits for its prompt as the app's door does. A spinner
// title is a turn running only while the session keeps SETTING its title (src/shared/codex-screen.ts createCodexTitleWatch),
// and the door reads that through the run's own clock (openCodexScreen's, read in each of the door's looks). A clock of the
// tab's own that every poll of a wait read let the tab through where the run's clock, last read at the paste before, held the
// next paste busy: the check could pass where the app would refuse (the recheck of fix round 2). So every look the tab takes
// goes through the run's own reading (readCodexScreenOnce: the run's holder read, the run's clock), and the one other clock
// the tab keeps is fed the same output and never read: it is only asked for the standing title (by the watch's own rule,
// which records nothing) and how long since a title was set, for the claim's reading of the placeholder and for the notes. Each wait of the tab is noted with how long it took and whether a spinner
// title was set aside, on every run, so a green run shows whether the stale title was met.
describe('tests/live/remote-paste.live.ts: the Codex tab reads its title as the app\'s door does, through the run\'s own clock', () => {
  const live = read('tests/live/remote-paste.live.ts')
  const start = live.indexOf('async function startCodex()')
  const codexTab = live.slice(start, live.indexOf('/** What one paste did, for the readings and the claims. */'))

  it('finds the Codex tab\'s start-up', () => {
    expect(start).toBeGreaterThan(0)
    expect(codexTab).toContain('ready: async () => {')
  })

  it('keeps one clock besides the run\'s, and nothing reads it: it is fed the output and asked how long since a title was set', () => {
    expect(live).toMatch(/import \{[^}]*\bcreateCodexTitleWatch\b[^}]*\} from '..\/..\/src\/shared\/codex-screen'/)
    expect(codexTab).toMatch(/const titleSetAt = createCodexTitleWatch\(\)/)
    expect(live.match(/createCodexTitleWatch\(/g), 'one watch of the tab\'s own, no more').toHaveLength(1)
    expect(live, 'no read of any clock but the run\'s').not.toMatch(/titleSetAt\.read\(/)
    expect(live, 'the clock the waits read is gone').not.toMatch(/\btitleClock\b/)
    expect(live, 'the time-since-output reading of the first mend is gone').not.toMatch(/lastDataAt/)
    // Why there is a second one at all, in one line beside it.
    expect(codexTab).toMatch(/\/\/ [^\n]*never read[^\n]*\n\s*const titleSetAt/)
  })

  it('waits through the run\'s own reading, the one the door takes: the ready wait, the readings and the start-up wait', () => {
    expect(live).toMatch(/import \{[^}]*\breadCodexScreenOnce\b[^}]*\} from '..\/..\/src\/main\/providers\/codex\/session-screen'/)
    const ready = codexTab.slice(codexTab.indexOf('ready: async () => {'), codexTab.indexOf('reading: async () => {'))
    expect(ready).toContain('await readCodexScreenOnce(id)')
    expect(ready).toContain('{ title: shot.title }')
    expect(ready).not.toMatch(/pty\.screenRead/)
    expect(ready).not.toMatch(/rows\.title/)
    const reading = codexTab.slice(codexTab.indexOf('reading: async () => {'), codexTab.indexOf('screen: async () =>'))
    expect(reading).toContain('await readCodexScreenOnce(id)')
    expect(reading).toContain('{ title: shot.title }')
    expect(reading).not.toMatch(/rows\.title/)
    const startup = codexTab.slice(codexTab.indexOf("await until('Codex\\'s ready composer on the holder\\'s screen'"))
    expect(startup).toContain('await readCodexScreenOnce(id)')
    expect(startup).toContain('{ title: shot.title }')
    expect(startup).not.toMatch(/rows\.title|pty\.screenRead/)
  })

  it('the claim\'s reading of the placeholder takes the title as the run\'s clock counts it, by the watch\'s own rule', () => {
    const remote = codexTab.slice(codexTab.indexOf('remote: {'), codexTab.indexOf('helperPasteRoute({'))
    expect(remote).toMatch(/const given = titleSetAt\.standing\(rows\.title\)/)
    expect(remote).toMatch(/codexImagePlaceholderShown\(rows\.lines as never, models\(\), given\)/)
    expect(remote).not.toMatch(/codexImagePlaceholderShown\([^)]*\brows\.title\)/)
  })

  it('keeps the title the reader was given in its readings, beside the raw one, so a next red shows both', () => {
    expect(codexTab).toMatch(/standing: visibleTitle\(/)
    expect(codexTab).toMatch(/title: visibleTitle\(rawTitle\)/)
  })

  it('feeds the clock and the run each chunk of the tab\'s output, as the app\'s output path does', () => {
    expect(codexTab).toMatch(/pty\.onData\(\(d\) => \{[^}]*titleSetAt\.feed\(d\)[^}]*feedCodexScreen\(id, d\)[^}]*\}\)/)
    expect(live).toMatch(/import \{[^}]*\bfeedCodexScreen\b[^}]*\} from '..\/..\/src\/main\/providers\/codex\/session-screen'/)
  })

  it('notes each wait of the Codex tab on every run: how long it took and whether a spinner title was set aside as stale', () => {
    // The tab carries its waits; atPrompt and the start-up wait note them.
    expect(live).toMatch(/waits\?: Array<\{ what: string; secs: number; setAside: boolean \}>/)
    const atPrompt = live.slice(live.indexOf('async function atPrompt('), live.indexOf('/** One paste through the app\'s route into'))
    expect(atPrompt).toMatch(/tab\.waits/)
    expect(atPrompt).toMatch(/note\(`\$\{tab\.id\}-waits`, tab\.waits\)/)
    expect(codexTab).toMatch(/waits\.push\(\{ what: 'start-up'/)
    expect(codexTab).toMatch(/note\(`\$\{id\}-waits`, waits\)/)
    // A spinner the clock gave no title for is what "set aside" means: noted where every look of the run passes, the holder's read.
    expect(codexTab).toMatch(/codexTitleBusy\(rows\.title\) && given === null/)
  })

  it('a paste notes whether a spinner title was set aside during it, beside its other readings', () => {
    const fire = live.slice(live.indexOf('async function fire('), live.indexOf('/** What the assistant itself showed'))
    expect(fire).toMatch(/tab\.titleSetAside\?\.\(\)/)
    expect(live).toMatch(/interface Paste \{[^}]*setAside: boolean/)
    expect(live).toMatch(/note\(`\$\{tab\.id\}-\$\{label\}`, \{[^}]*setAside: p\.setAside/)
  })

  it('has its second and third pictures into the same Codex tab after a real turn (the model stand-in answers it, no model is called), each waited for through the run\'s clock', () => {
    const seven = live.slice(live.indexOf("it('7. "), live.indexOf("it('8. "))
    expect(seven).toMatch(/await atPrompt\(codexTab\)\s*\n\s*const next = events\.length\s*\n\s*const s = await fire\(codexTab, 'snap', PIC_I/)
    const eight = live.slice(live.indexOf("it('8. "), live.indexOf('if (NO_DESKTOP)'))
    expect(eight).toMatch(/atPrompt\(codexTab\)/)
  })
})
