// [CI] Real-CLI conformance for Claude Code, with no sign-in,
// against the version the CI job installs into its own prefix (ci.yml's
// `claude-conformance`: the app's floor, and the version a dispatch asked for).
//
// HOST QUARANTINE: this suite starts the REAL Claude Code CLI. It runs only in
// CI's `claude-conformance` job, which installs the CLI and sets
// CCC_CLAUDE_CONFORMANCE_BIN; without it every case is skipped. Never on the
// owner's workstation. Every run gets a fresh, empty CLAUDE_CONFIG_DIR of the
// job's making and an environment of its own (no variable of the caller's that
// names an account, a key or a Claude folder reaches it): nothing reads or writes
// a user's ~/.claude, no sign-in, no network request of ours is needed (--version
// and --help). The job holds no secrets. The CLI's output is captured in files of
// the run's own, never pipes (see `run`: a pipe cut Claude Code 2.1.278's --help
// short on macOS).
//
// What it checks (the checks themselves are in claude-conformance-lib.mjs, tried on
// help text by claude-conformance-lib.test.ts):
//   1. the install answers `claude --version` with the version asked for; the
//      app's own reader reads it; the app's managed-launch floor check accepts it;
//   2. `claude --help` lists every switch of the reviewer's command line: its
//      constant (CLAUDE_REVIEW_ARGS) and the two a chosen model and effort add
//      (--model, --effort; claudeReviewArgs, ADR-031), and --output-format
//      still offers json;
//   3. --permission-mode offers every mode the launch picker writes;
//   4. `claude auth --help` lists login, logout and status; `claude auth login
//      --help` lists one flag per sign-in method, and --email;
//   5. 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): a Claude Code
//      the app hands the Ask Conductor mod to (askModAllowed, 2.1.337 on)
//      takes the mod's own files (ask-mod-files.ts) through `claude plugin
//      validate`; an older one is handed none (plain Ask Conductor). The
//      leg also runs the mod under that Claude Code's own test kit (`claude
//      plugin test`, ask-conductor-mod.plugin-test.ts.txt: the welcome's
//      mark, the placeholder, the spinner word, the band, both panes and the
//      tool row, each tree checked against the terminal surface's element
//      table), logs what it said, and is a gate: the run must pass (exit 0),
//      and one that does not run (the kit overruns, the CLI will not start
//      it) is red too. A run on the lane's tip showed it green, 4 pass and
//      0 fail, on windows-2025, macos-latest and ubuntu-latest, which is what
//      the gate was held for.
//   6. the sign-in guard (owner, 12 Dec 2026): whether Claude Code's own
//      browser launch runs BROWSER in the app's form (a program with one
//      switch, the sign-in link appended). In a scratch Claude folder,
//      `claude auth login --claudeai` starts with BROWSER set to a recorder
//      in that form (browser-recorder-lib.ts: this process's node and a
//      script that writes its arguments to a file and opens nothing); after
//      a bounded few seconds the CLI is ended and the record read. The
//      answer must be the table's (CLAUDE_SIGN_IN_BROWSER_PROVEN in
//      claude-conformance-lib.mjs). The CLI's link is never logged. Nothing
//      is signed in: nobody completes the sign-in, and the folder is removed.
//   7. 2.1.3-beta.40 (OPT40 PR 8, lane HOOK40 PR 1): a command hook that names
//      a program and a list of arguments (`command` and `args`), as the app
//      writes the helper's hook mode for a Claude Code at HOOK_ARGS_MIN_CLAUDE or
//      later (the larger of 2.1.139 and the oldest the app has proved)
//      (helper-hook-commands.ts helperHookEntry), is started by the CLI itself
//      with no shell: the entries the app writes, the program a copy of
//      this process's node in a folder whose name holds a space, an accent, an
//      apostrophe, $ and %, one tool call against the stand-in model
//      (helper/probes/p20-model-stand-in.cjs, no sign-in, no network), and a
//      recorder (hook-program-lib.ts) that writes the arguments it was given,
//      its input, its program and its parent. The arguments must be exactly
//      the ones written, the tool call's two events must arrive, and the parent
//      must be the CLI and no shell. The recorder also prints, for the prompt's
//      event only, the one JSON line the helper's hook mode prints to hand a
//      session's canvas decisions over (hook-handover-lib.ts; promise P8), and
//      the stand-in model is asked whether that text reached it: the CLI reads
//      the standard output of a program-form hook as it reads a shell form's.
//      At the floor and at the newest the leg runs (both are at HOOK_ARGS_MIN_CLAUDE or later).
//   8. 2.1.3-beta.43: a session on an added account starts from the account's copy of the user's settings. A settings file
//      made by the app's own functions (accountUserSettings, sessionSettings) from a made-up user file whose `env`
//      holds two names the account's copy leaves out and one it keeps, handed to the CLI with --settings: a hook of
//      one tool call against the stand-in model sees the kept name and not the others.
//
// CCC_CLAUDE_CONFORMANCE_PROVE_RED=1 (the dispatch input conformance_prove_red)
// adds to each expectation one that no CLI can meet, so the job goes red once,
// with each check named (check 6: the table's answer turned over).
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseClaudeVersion } from '../../src/main/sentinel/sentinel-version'
import { claudeReviewArgs } from '../../src/main/providers/claude/review'
import { CLAUDE_MIN_MANAGED_CLI_VERSION, CLAUDE_SETTINGS, claudeManagedCliCompatibility } from '../../src/main/providers/claude/managed-launch'
import { accountUserSettings, sessionSettings } from '../../src/main/hooks/session-settings'
import { CLI_AUTH_METHODS } from '../../src/shared/account-web-session'
import { PERMISSION_MODES } from '../../src/renderer/providers/claude/cli-options'
import { ASK_MOD_MIN_CLAUDE_CODE, askModAllowed, askModFiles } from '../../src/main/ask-conductor/ask-mod-files'
import {
  expectedVersion, reviewerFlagProblems, choiceProblems, authProblems, withProveRed, declaredSwitches, linesNaming, flagListed, flagsOfArgs,
  CLAUDE_SIGN_IN_BROWSER_PROVEN,
} from './claude-conformance-lib.mjs'
import { recorderSource, recorderBrowserValue, browserLaunchVerdict, browserExpectation, printedHttpsLink } from './browser-recorder-lib'
import http from 'node:http'
import { CLAUDE_SETUP_TOKEN } from '../../src/main/providers/claude/setup-token'
import { CLAUDE_REMOTE_ACCOUNTS } from '../../src/main/providers/claude/remote-launch'
import { endSpawned } from '../helpers/started-processes'
import { HOOK_ARGS_MIN_CLAUDE, claudeStartsHookWithArgs, helperHooksBlockFor } from '../../src/main/hooks/helper-hook-commands'
import { HELPER_HOOK_KINDS } from '../../src/main/session-helper/protocol'
import { hookProgramProblems, hookRecorderSource, readHookRecords } from './hook-program-lib'
import { HANDOVER_MARKER, handOverLine, handOverProblems } from './hook-handover-lib'

const BIN = process.env.CCC_CLAUDE_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0
const PROVE_RED = process.env.CCC_CLAUDE_CONFORMANCE_PROVE_RED === '1'
const CONFIG_DIR = process.env.CCC_CLAUDE_CONFORMANCE_CONFIG_DIR ?? ''
const RUN_MS = 60_000
const CASE_MS = 120_000
/** `claude plugin test` starts the engine's own host: longer than a --help. */
const PLUGIN_TEST_MS = 180_000

const want = expectedVersion(process.env.CCC_CLAUDE_CONFORMANCE_KIND, process.env.CCC_CLAUDE_CONFORMANCE_VERSION, { minimum: CLAUDE_MIN_MANAGED_CLI_VERSION })

// The same expectations the app holds, less the picker's `default` (it writes no
// flag for it), with one nobody can meet added when proving the job can go red.
// The reviewer's flags with a model and an effort chosen: the constant's, then
// --model and --effort.
const reviewArgs = claudeReviewArgs({ model: 'opus', effort: 'high' })
const base = {
  // A refusal here could only be a fault of this file: a flag no CLI lists makes it red.
  flags: Array.isArray(reviewArgs) ? reviewArgs : ['--ccc-review-args-refused'],
  modes: PERMISSION_MODES.map((m) => m.value).filter((v) => v !== 'default'),
  commands: ['login', 'logout', 'status'],
  methods: [...CLI_AUTH_METHODS],
  version: 'version' in want ? want.version : '',
}
const expectations = PROVE_RED ? withProveRed(base) : base

/** What the CLI gets of this process's environment: the paths and temp folders
 *  it needs to start, a Claude folder of its own, and nothing else. */
function probeEnv(): Record<string, string> {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'LANG', 'LC_ALL']
  const env: Record<string, string> = {}
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k] as string
  return { ...env, CLAUDE_CONFIG_DIR: CONFIG_DIR, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', NO_COLOR: '1', TERM: 'dumb' }
}

const OUT_PREFIX = 'ccc-claude-conformance-out-'
const MOD_PREFIX = 'ccc-claude-conformance-mod-'

/** One no-sign-in run of the real CLI: no shell, a constant argv. Its output goes to
 *  FILES of the run's own, not pipes: Claude Code 2.1.278 on macOS ends the process
 *  before a pipe is drained, and a long --help was cut short (231 of 303 lines, no
 *  --tools), while a file is written in full. The folder is removed after the run. */
function run(args: readonly string[], timeoutMs: number = RUN_MS): { exit: number | null; stdout: string; stderr: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), OUT_PREFIX))
  const outFile = path.join(dir, 'stdout.txt')
  const errFile = path.join(dir, 'stderr.txt')
  const fdOut = fs.openSync(outFile, 'w')
  const fdErr = fs.openSync(errFile, 'w')
  try {
    const r = spawnSync(BIN, [...args], { stdio: ['ignore', fdOut, fdErr], timeout: timeoutMs, env: probeEnv(), windowsHide: true, shell: false })
    if (r.error) throw new Error(`could not run ${args.join(' ') || '(no arguments)'}: ${r.error.message}`)
    fs.closeSync(fdOut)
    fs.closeSync(fdErr)
    return { exit: r.status, stdout: fs.readFileSync(outFile, 'utf8'), stderr: fs.readFileSync(errFile, 'utf8') }
  } finally {
    for (const fd of [fdOut, fdErr]) { try { fs.closeSync(fd) } catch { /* already closed */ } }
    if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith(OUT_PREFIX)) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
  }
}

const HOOK_PREFIX = 'ccc-claude-conformance-hook-'
/** The stand-in model of probe P20: a loopback endpoint that answers a prompt "p20 tool <run> <turn>: read <file>" with a Read tool call. */
const standIn = createRequire(path.join(__dirname, 'x.cjs'))('../../helper/probes/p20-model-stand-in.cjs') as {
  createModelStandIn(o: { onEvent: (e: Record<string, unknown>) => void; watch?: string[] }): { listen(): Promise<number>; close(): Promise<void> }
  FILE_MARKER: string
  FILE_NAME: string
}
/** The API key P20 gives the CLI: made up, never a real one; the stand-in takes any. */
const STAND_IN_API_KEY = 'sk-ant-p20-probe-made-up-not-a-real-key-0000'

const BROWSER_PREFIX = 'ccc-claude-conformance-browser-'
/** The names of the settings case: two the account's copy leaves out, one it keeps. The CLI itself hands the first to no
 *  program it starts, so the second is the one a prove-red dispatch sees. */
const LEFT_OUT_NAMES = ['CCR_SESSION_PROFILE', 'ANTHROPIC_BEDROCK_BASE_URL'] as const
const KEPT_NAME = 'CCC_CONFORMANCE_KEPT'
/** How long the sign-in may take to reach its browser launch. */
const BROWSER_BOUND_MS = 20_000
/** How long a launch already recorded is given to finish writing. */
const BROWSER_GRACE_MS = 1_000

/** One `-p` turn of the CLI in `work` with a settings file, against the stand-in model on `port`, which asks for one
 *  Read of `file`. The Claude folder is the run's own, past onboarding, with no sign-in. */
async function oneToolTurn(o: { root: string; work: string; claudeHome: string; file: string; settingsFile: string; version: unknown; port: number }): Promise<{ exit: number | null; cliPid: number | undefined; outFile: string; errFile: string }> {
  const proj = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true, projectOnboardingSeenCount: 1, allowedTools: [] as string[] }
  fs.writeFileSync(path.join(o.claudeHome, '.claude.json'), JSON.stringify({
    hasCompletedOnboarding: true, lastOnboardingVersion: o.version, theme: 'dark', numStartups: 1, autoUpdates: false, hasAcknowledgedCostThreshold: true,
    customApiKeyResponses: { approved: [STAND_IN_API_KEY.slice(-20)], rejected: [] },
    projects: { [o.work]: proj, [o.work.replace(/\\/g, '/')]: proj },
  }, null, 2))
  // Claude Code on Windows needs Git's bash for its own tools; the runner's Git is where Git for Windows puts it.
  const gitBash = process.platform === 'win32' ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find((p) => fs.existsSync(p)) : undefined
  const env = {
    ...probeEnv(), CLAUDE_CONFIG_DIR: o.claudeHome, ANTHROPIC_BASE_URL: `http://127.0.0.1:${o.port}`, ANTHROPIC_API_KEY: STAND_IN_API_KEY,
    DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', ...(gitBash ? { CLAUDE_CODE_GIT_BASH_PATH: gitBash } : {}),
  }
  const outFile = path.join(o.root, 'stdout.txt')
  const errFile = path.join(o.root, 'stderr.txt')
  const fdOut = fs.openSync(outFile, 'w')
  const fdErr = fs.openSync(errFile, 'w')
  let exit: number | null = null
  let cliPid: number | undefined
  try {
    const child = spawn(BIN, ['-p', `p20 tool conf1 t1: read ${o.file}`, '--settings', o.settingsFile], { cwd: o.work, stdio: ['ignore', fdOut, fdErr], env, windowsHide: true, shell: false })
    cliPid = child.pid
    const ended = new Promise<void>((resolve) => { child.once('exit', (code) => { exit = code; resolve() }); child.once('error', () => resolve()) })
    const finished = await Promise.race([ended.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), CASE_MS - 20_000))])
    if (!finished && !(await endSpawned(child, 5_000))) { try { child.kill('SIGKILL') } catch { /* already ended */ } }
    await Promise.race([ended, new Promise((r) => setTimeout(r, 10_000))])
  } finally {
    for (const fd of [fdOut, fdErr]) { try { fs.closeSync(fd) } catch { /* already closed */ } }
  }
  return { exit, cliPid, outFile, errFile }
}

/** Start the sign-in (no shell, output to the run's own files, stdin held
 *  open), wait until the recorder has written or the bound has passed, then
 *  end it through its handle. Answers the record and whether the CLI printed an https link. */
async function signInWithRecorder(dir: string, env: Record<string, string>, recordFile: string): Promise<{ record: string | null; printedLink: boolean; exit: number | null }> {
  const outFile = path.join(dir, 'stdout.txt')
  const errFile = path.join(dir, 'stderr.txt')
  const fdOut = fs.openSync(outFile, 'w')
  const fdErr = fs.openSync(errFile, 'w')
  let exit: number | null = null
  try {
    const child = spawn(BIN, ['auth', 'login', '--claudeai'], { stdio: ['pipe', fdOut, fdErr], env, windowsHide: true, shell: false })
    const ended = new Promise<void>((resolve) => { child.once('exit', (code) => { exit = code; resolve() }); child.once('error', () => resolve()) })
    const started = Date.now()
    let seenAt = 0
    let done = false
    void ended.then(() => { done = true })
    while (!done && Date.now() - started < BROWSER_BOUND_MS) {
      if (!seenAt && fs.existsSync(recordFile)) seenAt = Date.now()
      if (seenAt && Date.now() - seenAt >= BROWSER_GRACE_MS) break
      await new Promise((r) => setTimeout(r, 250))
    }
    // Ended through its own handle (tests/helpers/started-processes.ts),
    // never by a bare pid; one that outlives the ask is ended hard.
    if (!done && !(await endSpawned(child, 5_000))) { try { child.kill('SIGKILL') } catch { /* already ended */ } }
    await Promise.race([ended, new Promise((r) => setTimeout(r, 10_000))])
    try { child.stdin?.destroy() } catch { /* already closed */ }
  } finally {
    for (const fd of [fdOut, fdErr]) { try { fs.closeSync(fd) } catch { /* already closed */ } }
  }
  const read = (f: string): string => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
  const record = fs.existsSync(recordFile) ? read(recordFile) : null
  return { record, printedLink: printedHttpsLink(read(outFile) + read(errFile)), exit }
}

/** A made-up setup token: nothing of it is a real one, and it goes to no server but this case's own. */
const MADE_UP_TOKEN = `sk-ant-oat01-${'ccc-conformance-made-up-'.repeat(4)}0000`
const SETUP_PREFIX = 'ccc-claude-conformance-setup-'
/** How long a screen is given to show the words the case looks for. */
const SCREEN_BOUND_MS = 45_000

/** The CLI in a terminal of its own, for what it only draws there. `text`: what it drew, escape sequences taken out. */
function inTerminal(args: string[], env: Record<string, string>, cwd: string): { text: () => string; kill: () => void } {
  const nodePty = createRequire(path.join(__dirname, '../../package.json'))('node-pty') as { spawn(f: string, a: string[], o: Record<string, unknown>): { onData(cb: (d: string) => void): void; kill(): void } }
  const pty = nodePty.spawn(BIN, args, { name: 'xterm-256color', cols: 120, rows: 40, cwd, useConpty: true, env: { ...env, TERM: 'xterm-256color' } })
  let raw = ''
  pty.onData((d) => { raw += d })
  return {
    text: () => raw.replace(/\u001b\[\d*C/g, ' ').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007|\u001b[=>()][0-9A-Za-z]?/g, '').replace(/[ \t]+/g, ' '),
    kill: () => { try { pty.kill() } catch { /* already ended */ } },
  }
}

/** Wait until the screen says one of `words`, or the bound passes. */
async function screenSays(t: { text: () => string }, words: RegExp): Promise<boolean> {
  const started = Date.now()
  while (!words.test(t.text())) {
    if (Date.now() - started > SCREEN_BOUND_MS) return false
    await new Promise((r) => setTimeout(r, 250))
  }
  return true
}
const FIRST_RUN_WORDS = /text\s*style|select\s*login\s*method|let.s\s*get\s*started/i
const PAST_FIRST_RUN_WORDS = /trust\s*(this|the)\s*(folder|files)|\?\s*for\s*shortcuts/i

const maybe = LIVE ? describe : describe.skip

maybe('integration: the real Claude Code CLI, with no sign-in', () => {
  let help = ''
  let authHelp = ''
  let loginHelp = ''
  const printed: Record<string, { exit: number | null; stdout: string }> = {}

  beforeAll(() => {
    expect(CONFIG_DIR, 'the job did not give the CLI a folder of its own (CCC_CLAUDE_CONFORMANCE_CONFIG_DIR)').not.toBe('')
    expect('problem' in want ? want.problem : '', 'the leg was started with no usable version').toBe('')
    for (const [key, args] of [['version', ['--version']], ['help', ['--help']], ['auth', ['auth', '--help']], ['login', ['auth', 'login', '--help']]] as const) {
      printed[key] = run(args)
      console.log(`[claude-conformance] claude ${args.join(' ')}: exit ${printed[key].exit}, ${printed[key].stdout.split('\n').length} lines, ${Buffer.byteLength(printed[key].stdout)} bytes`)
    }
    help = printed.help.stdout
    authHelp = printed.auth.stdout
    loginHelp = printed.login.stdout
    console.log(`[claude-conformance] switches claude --help declares: ${declaredSwitches(help).join(' ')}`)
  }, CASE_MS)

  it('the install answers --version with the version asked for, which the app reads and accepts', () => {
    expect(printed.version.exit).toBe(0)
    const version = parseClaudeVersion(printed.version.stdout)
    console.log(`[claude-conformance] version ${version} (asked for ${'version' in want ? want.version : '?'}, kind ${'kind' in want ? want.kind : '?'})`)
    expect(version).toBe(expectations.version)
    expect(claudeManagedCliCompatibility(version).state).toBe('supported')
  }, CASE_MS)

  it('--help lists every switch of the reviewer\'s command line, and --output-format still offers json', () => {
    expect(printed.help.exit).toBe(0)
    const problems = reviewerFlagProblems(help, expectations.flags)
    // A red run says what the help did hold about each switch it could not find.
    for (const flag of flagsOfArgs(expectations.flags)) if (!flagListed(help, flag)) console.log(`[claude-conformance] ${flag} is not declared; the help lines that name it: ${JSON.stringify(linesNaming(help, flag.replace(/^-+/, '')))}`)
    expect(problems).toEqual([])
  }, CASE_MS)

  it('--permission-mode still offers every mode the launch picker writes', () => {
    expect(choiceProblems(help, '--permission-mode', expectations.modes)).toEqual([])
  }, CASE_MS)

  it('auth lists login, logout and status, and auth login lists one flag per sign-in method and --email', () => {
    expect(printed.auth.exit).toBe(0)
    expect(printed.login.exit).toBe(0)
    expect(authProblems(authHelp, loginHelp, expectations.methods, expectations.commands)).toEqual([])
  }, CASE_MS)

  it('the Ask Conductor mod: a Claude Code the app hands it to validates its files; an older one is handed none', () => {
    const version = parseClaudeVersion(printed.version.stdout)
    if (!askModAllowed(version)) {
      console.log(`[claude-conformance] Ask Conductor mod: ${version} is before ${ASK_MOD_MIN_CLAUDE_CODE}, so the app hands it no mod and starts plain Ask Conductor`)
      expect(PROVE_RED ? 'prove red' : '', 'Ask Conductor mod (prove red)').toBe('')
      return
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), MOD_PREFIX))
    try {
      for (const [rel, bytes] of askModFiles('2.1.3-beta.34')) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
        fs.writeFileSync(path.join(dir, rel), bytes)
      }
      const r = run(['plugin', 'validate', dir])
      console.log(`[claude-conformance] claude plugin validate (Ask Conductor mod, ${version}): exit ${r.exit}\n${r.stdout}\n${r.stderr}`)
      expect(r.exit).toBe(0)
      // The engine's own test kit draws the mod on the terminal surface.
      fs.mkdirSync(path.join(dir, 'tests'))
      fs.copyFileSync(path.join(__dirname, 'ask-conductor-mod.plugin-test.ts.txt'), path.join(dir, 'tests', 'ask-conductor.test.ts'))
      // A gate (the header says why): said in the log, then it must pass. A
      // run that cannot start or overruns throws out of `run` and fails the
      // leg with the reason.
      const t = run(['plugin', 'test', dir], PLUGIN_TEST_MS)
      console.log(`[claude-conformance] claude plugin test (Ask Conductor mod, ${version}): ${t.exit === 0 ? 'PASSED' : 'FAILED'} (exit ${t.exit})\n${t.stdout}\n${t.stderr}`)
      expect(t.exit, `claude plugin test (Ask Conductor mod, ${version}) exit`).toBe(0)
      expect(PROVE_RED ? 'prove red' : '', 'Ask Conductor mod (prove red)').toBe('')
    } finally {
      if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith(MOD_PREFIX)) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS + PLUGIN_TEST_MS)

  it('at the floor and later: a hook entry of a program and its arguments is started by the CLI itself, with the arguments as written and no shell between', async () => {
    const version = parseClaudeVersion(printed.version.stdout)
    if (!claudeStartsHookWithArgs(version)) {
      console.log(`[claude-conformance] hook program form: ${version} is before ${HOOK_ARGS_MIN_CLAUDE}, so the app writes it the command string and this case has nothing to start`)
      expect(PROVE_RED ? 'prove red' : '', 'the hook program form (prove red)').toBe('')
      return
    }
    // The run folder by its real (long) name: Claude Code treats a file under a Windows 8.3 short name (RUNNER~1) as outside its working folder, and asks leave to read it.
    const tmp = fs.realpathSync.native(os.tmpdir())
    const root = fs.mkdtempSync(path.join(tmp, HOOK_PREFIX))
    const events: Array<Record<string, unknown>> = []
    // The stand-in model says, for each request, whether the marker the program prints for a prompt was in it. In a prove-red dispatch the program prints
    // nothing, so the hand-over check below must go red, naming itself: the check is shown able to fail against the real CLI.
    const model = standIn.createModelStandIn({ onEvent: (e) => { events.push(e) }, watch: [HANDOVER_MARKER] })
    try {
      expect(/\s/.test(root), 'the stand-in model reads the file name out of the prompt up to a space, so the run folder must have none').toBe(false)
      const work = path.join(root, 'work')
      const records = path.join(root, 'records')
      const claudeHome = path.join(root, 'claude-home')
      for (const d of [work, records, claudeHome]) fs.mkdirSync(d)
      const file = path.join(work, standIn.FILE_NAME)
      fs.writeFileSync(file, `${standIn.FILE_MARKER}\n`)
      // The program: a copy of this node in a folder named as the hardest user folder is, standing for the helper.
      const programDir = path.join(root, "Zo\u00eb O'Brien $x %y%")
      fs.mkdirSync(programDir)
      const program = path.join(programDir, process.platform === 'win32' ? 'aicc-helper.exe' : 'aicc-helper')
      fs.copyFileSync(process.execPath, program)
      if (process.platform !== 'win32') fs.chmodSync(program, 0o755)
      const script = path.join(root, 'rec.cjs')
      fs.writeFileSync(script, hookRecorderSource(records, PROVE_RED ? undefined : handOverLine(HANDOVER_MARKER)))
      // The entries as the app writes them for this version; then the recorder's script goes first among the
      // arguments (a node copy takes its script first), and the arguments the helper would get follow it as written.
      const sid = 'agconf0123456789abcdef0123456789'
      const target = { helperPath: program, store: path.join(programDir, 'store'), sid, launcher: process.platform === 'win32' ? ('git-bash' as const) : ('sh' as const) }
      const block = helperHooksBlockFor(target, HELPER_HOOK_KINDS, version)
      expect(block, 'the app gives the program form for this version and path').not.toBeNull()
      const written = ((block as Record<string, unknown[]>).PreToolUse[0] as { hooks: Array<{ command: string; args: string[] }> }).hooks[0]
      expect(written.command).toBe(program)
      expect(written.args).toEqual(['hook', '--store', target.store, '--session', sid])
      const hooks: Record<string, unknown[]> = {}
      for (const [kind, entries] of Object.entries(block as Record<string, Array<{ matcher: string; hooks: Array<Record<string, unknown>> }>>)) {
        hooks[kind] = entries.map((e) => ({ ...e, hooks: e.hooks.map((h) => ({ ...h, args: [script, ...(h.args as string[])] })) }))
      }
      const settingsFile = path.join(root, 'settings.json')
      fs.writeFileSync(settingsFile, JSON.stringify({ hooks }, null, 2))
      const port = await model.listen()
      const { exit, cliPid, outFile, errFile } = await oneToolTurn({ root, work, claudeHome, file, settingsFile, version, port })
      // The hooks end before the CLI does; a moment for a slow runner's last record to land.
      for (let i = 0; i < 40; i++) {
        const seen = readHookRecords(records).map((r) => r.event)
        if (seen.includes('PreToolUse') && seen.includes('PostToolUse')) break
        await new Promise((r) => setTimeout(r, 250))
      }
      const read = (f: string): string => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
      const got = readHookRecords(records)
      const problems = hookProgramProblems(got, { args: written.args, program, cliPid })
      const handOver = handOverProblems(events, HANDOVER_MARKER)
      const result = events.find((e) => e.ev === 'request' && e.kind === 'result')
      console.log(`[claude-conformance] hook program form (${version}, ${process.platform}): CLI exit ${exit}, tool call sent ${events.some((e) => e.ev === 'tool-call-sent')}, tool ran ${result?.ran === true}${result?.ran === true ? '' : ` (${JSON.stringify(String(result?.excerpt ?? 'no result').slice(0, 200))})`}; the program started for ${got.map((r) => r.event).join(', ') || 'no event'}; parents ${[...new Set(got.map((r) => `${r.parent} (${r.ppid === cliPid ? 'the CLI\'s pid' : 'another pid'})`))].join(', ') || 'none'}; problems ${JSON.stringify(problems)}; hand-over (the printed context reached the model) ${JSON.stringify(handOver)}`)
      if (problems.length > 0 || result?.ran !== true) console.log(`[claude-conformance] hook program form, what the CLI printed: ${JSON.stringify((read(outFile) + read(errFile)).slice(0, 800))}`)
      expect(events.some((e) => e.ev === 'tool-call-sent'), 'the stand-in model never sent the tool call: the CLI did not reach a turn').toBe(true)
      expect(result?.ran, 'the Read tool did not run, so no hook event for it was to be had').toBe(true)
      expect(problems).toEqual([])
      // Promise P8: what a program-form hook prints for a prompt reaches the model, as a shell form's does.
      expect.soft(handOver, `the hook program's printed context reaches the model${PROVE_RED ? ' (prove red: the program printed nothing)' : ''}`).toEqual([])
      expect(PROVE_RED ? 'prove red' : '', 'the hook program form (prove red)').toBe('')
    } finally {
      await model.close().catch(() => { /* already closed */ })
      if (path.dirname(root) === tmp && path.basename(root).startsWith(HOOK_PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS + 60_000)

  it('a settings file the app makes for an added account\'s session: a hook of it sees the env name the account\'s copy keeps, and not the ones it leaves out', async () => {
    const version = parseClaudeVersion(printed.version.stdout)
    const tmp = fs.realpathSync.native(os.tmpdir())
    const root = fs.mkdtempSync(path.join(tmp, HOOK_PREFIX))
    const model = standIn.createModelStandIn({ onEvent: () => {} })
    try {
      const work = path.join(root, 'work')
      const claudeHome = path.join(root, 'claude-home')
      for (const d of [work, claudeHome]) fs.mkdirSync(d)
      const file = path.join(work, standIn.FILE_NAME)
      fs.writeFileSync(file, `${standIn.FILE_MARKER}\n`)
      // Made-up values in the user's own settings: under two names the account's copy leaves out (nothing reads either
      // here) and under one of this case's own.
      const userText = JSON.stringify({ env: Object.fromEntries([...LEFT_OUT_NAMES, KEPT_NAME].map((n) => [n, 'made-up'])) })
      // As the app makes an added account session's file. A prove-red dispatch takes the user's text as it is, so the case goes red.
      const user = PROVE_RED ? JSON.parse(userText) as Record<string, unknown> : accountUserSettings(CLAUDE_SETTINGS, userText)
      const seen = path.join(root, 'seen.json')
      const script = path.join(root, 'seen.cjs')
      fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify(${JSON.stringify([...LEFT_OUT_NAMES, KEPT_NAME])}.filter((n) => process.env[n] !== undefined)))\n`)
      const slashed = (p: string): string => p.replace(/\\/g, '/')
      const settingsFile = path.join(root, 'settings.json')
      fs.writeFileSync(settingsFile, JSON.stringify({
        ...sessionSettings(user, { workflowsOff: false, allowTools: [] }),
        hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `"${slashed(process.execPath)}" "${slashed(script)}"` }] }] },
      }, null, 2))
      const port = await model.listen()
      const { exit, outFile, errFile } = await oneToolTurn({ root, work, claudeHome, file, settingsFile, version, port })
      for (let i = 0; i < 40 && !fs.existsSync(seen); i++) await new Promise((r) => setTimeout(r, 250))
      const read = (f: string): string => { try { return fs.readFileSync(f, 'utf8') } catch { return '' } }
      console.log(`[claude-conformance] an added account session's settings file (${version}, ${process.platform}): CLI exit ${exit}; the hook saw ${read(seen) || 'nothing'}`)
      if (!fs.existsSync(seen)) console.log(`[claude-conformance] an added account session's settings file, what the CLI printed: ${JSON.stringify((read(outFile) + read(errFile)).slice(0, 800))}`)
      expect(fs.existsSync(seen), 'the hook did not run, so nothing was read').toBe(true)
      expect(JSON.parse(read(seen))).toEqual([KEPT_NAME])
    } finally {
      await model.close().catch(() => { /* already closed */ })
      if (path.dirname(root) === tmp && path.basename(root).startsWith(HOOK_PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS + 60_000)

  // 2.1.3-beta.44, the setup token a start on another machine carries. A start clears every variable that outranks a sign-in and
  // then sets the token: the CLI must send that token and no other credential.
  it('a setup token: with what outranks it cleared, as a start on a machine clears it, the CLI sends the token and nothing else', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), SETUP_PREFIX))
    const sent: string[] = []
    const server = http.createServer((req, res) => {
      req.resume()
      if (req.url?.startsWith('/v1/messages')) sent.push(`${String(req.headers.authorization ?? '')}|${String(req.headers['x-api-key'] ?? '')}`)
      // An answer the CLI does not try again.
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'ccc conformance' } }))
    })
    try {
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      const env: Record<string, string> = { ...probeEnv(), CLAUDE_CONFIG_DIR: root, ANTHROPIC_API_KEY: STAND_IN_API_KEY, ANTHROPIC_AUTH_TOKEN: 'ccc-made-up-auth-token' }
      for (const name of CLAUDE_SETUP_TOKEN.clears()) delete env[name]
      env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      env[CLAUDE_SETUP_TOKEN.envVar] = MADE_UP_TOKEN
      const child = spawn(BIN, ['-p', 'hi'], { cwd: root, stdio: ['ignore', 'ignore', 'ignore'], env, windowsHide: true, shell: false })
      const ended = new Promise<void>((resolve) => { child.once('exit', () => resolve()); child.once('error', () => resolve()) })
      const finished = await Promise.race([ended.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), RUN_MS))])
      if (!finished && !(await endSpawned(child, 5_000))) { try { child.kill('SIGKILL') } catch { /* already ended */ } }
      console.log(`[claude-conformance] setup token order (${process.platform}): ${sent.length} request(s) for a turn; each with the made-up token as its bearer: ${sent.every((h) => h === `Bearer ${MADE_UP_TOKEN}|`)}`)
      expect(sent.length, 'the CLI asked for no turn').toBeGreaterThan(0)
      expect(sent.every((h) => h === (PROVE_RED ? 'prove red' : `Bearer ${MADE_UP_TOKEN}|`))).toBe(true)
    } finally {
      server.close()
      if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith(SETUP_PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS)

  // Its account's folder on a machine may have had no first run. With the mark the app writes there (the package's own
  // `firstRun`), the CLI goes past its first-run questions. In a terminal: on the Windows legs, whose node-pty the job has.
  it.skipIf(process.platform !== 'win32')('a setup token in a folder with no first run: with the mark the app writes there, the CLI asks no first-run question', async () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), SETUP_PREFIX))
    try {
      const [file, key] = String(CLAUDE_REMOTE_ACCOUNTS.firstRun).split(':')
      const seen: Record<string, { past: boolean; asked: boolean }> = {}
      for (const marked of [false, true]) {
        const home = path.join(root, marked ? 'marked' : 'bare')
        fs.mkdirSync(home)
        if (marked && !PROVE_RED) fs.writeFileSync(path.join(home, file), `{"${key}":true}\n`)
        const env = { ...probeEnv(), CLAUDE_CONFIG_DIR: home, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', [CLAUDE_SETUP_TOKEN.envVar]: MADE_UP_TOKEN }
        const t = inTerminal([], env, home)
        try {
          await screenSays(t, new RegExp(`${FIRST_RUN_WORDS.source}|${PAST_FIRST_RUN_WORDS.source}`, 'i'))
          seen[marked ? 'marked' : 'bare'] = { past: PAST_FIRST_RUN_WORDS.test(t.text()), asked: FIRST_RUN_WORDS.test(t.text()) }
          if (marked && !seen.marked.past) console.log(`[claude-conformance] setup token first run, what the CLI drew: ${JSON.stringify(t.text().slice(-800))}`)
        } finally {
          t.kill()
        }
      }
      console.log(`[claude-conformance] setup token first run (${process.platform}): ${JSON.stringify(seen)}`)
      expect(seen.marked).toEqual({ past: true, asked: false })
    } finally {
      if (path.basename(root).startsWith(SETUP_PREFIX)) { try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS * 2)

  // Read, not judged: whether `claude setup-token` runs the app's BROWSER form when it opens its sign-in page. The app gives
  // that run no BROWSER of its own today, so the row names the account to approve as.
  it.skipIf(process.platform !== 'win32')('a setup token\'s own browser launch: what it runs is read', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), BROWSER_PREFIX))
    try {
      const recordFile = path.join(dir, 'record.json')
      const script = path.join(dir, 'rec.cjs')
      fs.writeFileSync(script, recorderSource(recordFile))
      const browser = recorderBrowserValue(process.execPath, script, process.platform)
      const home = path.join(dir, 'claude-home')
      fs.mkdirSync(home)
      const t = inTerminal([...CLAUDE_SETUP_TOKEN.args], { ...probeEnv(), CLAUDE_CONFIG_DIR: home, BROWSER: browser as string }, home)
      try {
        await screenSays({ text: () => (fs.existsSync(recordFile) ? 'recorded' : t.text()) }, /recorded|paste\s*code/i)
        const v = browserLaunchVerdict(fs.existsSync(recordFile) ? fs.readFileSync(recordFile, 'utf8') : null)
        console.log(`[claude-conformance] setup-token browser (${process.platform}): recorder called ${v.called}, ${v.args} argument(s), an https link ${v.https}; the CLI printed an https link ${printedHttpsLink(t.text())}`)
        expect(t.text().length).toBeGreaterThan(0)
        expect(PROVE_RED ? 'prove red' : '', 'the setup token browser reading (prove red)').toBe('')
      } finally {
        t.kill()
      }
    } finally {
      if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith(BROWSER_PREFIX)) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS)

  it("the sign-in guard: Claude Code's own browser launch runs the app's BROWSER form (a program, one switch, the link last) where the table says", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), BROWSER_PREFIX))
    try {
      const recordFile = path.join(dir, 'record.json')
      const script = path.join(dir, 'rec.cjs')
      fs.writeFileSync(script, recorderSource(recordFile))
      const browser = recorderBrowserValue(process.execPath, script, process.platform)
      expect(browser, "the recorder cannot be written in the app's form on this runner").not.toBeNull()
      const home = path.join(dir, 'claude-home')
      fs.mkdirSync(home)
      const env = { ...probeEnv(), CLAUDE_CONFIG_DIR: home, BROWSER: browser as string }
      const r = await signInWithRecorder(dir, env, recordFile)
      const v = browserLaunchVerdict(r.record)
      const expected = browserExpectation(CLAUDE_SIGN_IN_BROWSER_PROVEN, process.platform, PROVE_RED)
      console.log(`[claude-conformance] sign-in browser (${process.platform}): recorder called ${v.called}, ${v.args} argument(s), an https link ${v.https}; the CLI printed an https link ${r.printedLink}; exit ${r.exit ?? 'ended by the case'}; the table says ${browserExpectation(CLAUDE_SIGN_IN_BROWSER_PROVEN, process.platform, false)}`)
      expect(v.https, `Claude Code's own browser launch runs the app's BROWSER form on ${process.platform}${PROVE_RED ? ' (prove red)' : ''}`).toBe(expected)
    } finally {
      if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith(BROWSER_PREFIX)) { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } }
    }
  }, CASE_MS)
})
