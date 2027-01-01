// [CI] P4.8 (rows 59, 60; OD20 D7, WP1.71): real-CLI conformance, with no
// sign-in, against each supported Codex version the CI job installs into its
// own prefix (the minimum and pinned versions on every PR run; the release
// candidate when dispatched). It is also row 2's detection evidence per OS
// (P4.10): the app's own discovery proves the installed CLI, its version and
// its class.
//
// HOST QUARANTINE: this suite starts the REAL Codex CLI and makes temp
// folders. It runs only in CI's `codex-conformance` job, which installs the CLI
// and sets CCC_CODEX_CONFORMANCE_BIN; without it every case is skipped. Never
// on the owner's workstation. Every run gets a fresh, empty CODEX_HOME of its
// own: nothing reads or writes a user's ~/.codex, no sign-in, no network
// request is needed (help, `debug models --bundled`, `features list`; CXF38:
// `debug models` signed out answers with the list the CLI carries). The job
// holds no secrets.
//
// What it checks, P3.1's no-sign-in checks run against the real CLI:
//   1. detection: discovery through the app's runner (cmd.exe and the npm
//      shim on Windows), and the app's own PATH resolution;
//   2. every flag of the constant command lines the app runs is defined in
//      the real help of the subcommand it names, and that help is the
//      subcommand's own (its Usage line names it);
//   3. the model list (`codex debug models --bundled`) through the app's own
//      reader, read whole (each model with its reasoning levels) and offered
//      by the Codex picker as read (the picker offers the
//      installed Codex's own list, so no registry row per listed id is asked
//      for), and equal to the recorded list for the minimum and pinned
//      versions (its own case, two soft checks);
//   4. `codex features list` names every feature the analysis run turns off;
//   5. help: every P3.1 capture made again and written to the run's artifacts,
//      compared with the normalised fixture as this OS reads it: the
//      fixtures were captured on Windows, and the differences reviewed per
//      OS (P4.10, CI run 37134624406) are accepted by name and nothing else
//      (REVIEWED_HELP_DIFFERENCES in codex-conformance-lib.ts). Asserted
//      when CCC_CODEX_HELP_ASSERT=1.
//   6. (2.1.3-beta.8) each background run's settings load in the real CLI:
//      the `-c` overrides and `--disable` names of the review, analysis and
//      Insights runs, put in front of `codex features list` (which loads the
//      config with them, with no sign-in), exit 0, and the two features
//      2.1.3-beta.8 turned off (multi_agent_v2, sleep_tool) read off (check 4
//      is the one that every name is one the CLI lists). A value of the
//      wrong type for a key the CLI defines is refused there; an unknown
//      top-level key is ignored, not refused, so the keys' spelling is
//      pinned by the unit tests
//      (tests/unit/providers/codex/analysis-features.test.ts). A review's
//      settings load at every effort level a review may pass too
//      (CODEX_REVIEW_EFFORTS; ADR-031), each one
//      once, on each CLI the job installs (the minimum among them).
//   7. (2.1.3-beta.31) fact F6: Codex's composer with a
//      written message, and the app's own prompt door sending one, its line
//      breaks kept, against probe P11's model stand-in on a loopback port
//      (the block at the end of this file says how; the one part of this
//      suite that starts the CLI's screen and runs a turn, with no sign-in,
//      no key and no request off the runner). Dispatch with
//      codex_rc_version=0.157.1 to read it on the version the app machine
//      checks run. Its first run (every leg) read: a line break kept in a
//      plain write and in a paste, Enter submitting both lines; an emoji
//      kept on Linux and macOS and dropped from a paste on Windows; one
//      Ctrl+U clearing only the line the cursor is on. So it also checks
//      the door sending such a paste on Windows without its emoji, the
//      answer counting it (plan D24, fix round 1), and with it elsewhere,
//      and the keys the take-back sends clearing three lines. From Codex
//      0.175.0 the Windows composer keeps the emoji too, and the door's
//      case expects it kept there (CODEX177, WINDOWS_KEEPS_ASTRAL_FROM).
//   8. (2.1.3-beta.35, CXSB) the words the app reads Codex's Windows sandbox
//      by (its three screens; from 0.162.0 its MXC refusal) are found in the
//      native program the npm launcher starts; asserted on Windows legs.
//  10. (2.1.3-beta.38, lane PICKM38) the strip's Model and Effort lines on
//      the real composer (in the F6 block, on its TUI): a level pick's
//      "/model --reasoning=<level>" and a model pick's "/model <slug>
//      --reasoning=<level>", built by the app's builder (codexModelLine),
//      typed and Entered as the composer door does them; asserted from
//      Codex 0.164.0 (CODEX_MODEL_LINE_MIN_VERSION): the composer shows
//      exactly the line, no turn reaches the model stand-in, Codex says
//      "Model changed to <model> <level>", and the app's door confirmed
//      the line wherever the footer reads (the footer is recorded). The
//      model picked is one this Codex lists. On an older version the same
//      run is recorded and not asserted (the app opens Codex's own picker
//      there). Prove-red: Codex is expected to name another level.
//  11. (2.1.3-beta.42, #852) what a session may do, read from its record:
//      a launch on Default, the named modes' reviewer and resumed
//      conversations (codex-rights-conformance.ts, called at the end).
//   9. the sign-in guard (owner, 12 Dec 2026): whether `codex login`'s own
//      browser launch runs BROWSER in the app's form (a program with one
//      switch, the sign-in link appended). In a fresh home, `codex login`
//      starts through the app's runner with BROWSER set to a recorder in
//      that form (browser-recorder-lib.ts: this process's node and a script
//      that writes its arguments to a file and opens nothing); once the
//      recorder has written, or after a bounded few seconds, the run is
//      ended and the record read. The answer must be cli-env.ts's table
//      (CODEX_LOGIN_BROWSER_PROVEN), which decides where the app's own
//      BROWSER is given to the browser sign-in. The link is never logged;
//      nothing is signed in (nobody completes it; the home is removed).
//      Prove-red: the table's answer turned over.
//
//  12. (2.1.3-beta.42, #845) no launch line the app builds draws a new
//      warning: a tab's two sets of entries, each new and resumed, and the
//      review, analysis, Insights and agent runs are started as a launch
//      starts them (a tab with stdin a pipe, so it ends before its screen; a
//      background run with an empty prompt), and each warning on stderr that
//      names a key or a flag of that very run must be on the reviewed list
//      (ALLOWED_APP_WARNINGS in codex-conformance-lib.ts). On screen, in the
//      F6 block, whose Codex starts with a tab's own flags and a medium
//      effort: the warning count under the footer, the words F2 shows for
//      each, and the same count at 120 and at 50 columns once they are read.
//
// CCC_CODEX_CONFORMANCE_PROVE_RED=1 (a dispatch input) runs every check above
// against a deliberately wrong expectation, so the job goes red once with
// each check named (P4.8: each new check shown red, then green). For check 6
// the input is wrong instead: the review run gets agents.enabled=notabool,
// which the CLI must refuse, and the analysis run loses its --disable
// sleep_tool (on by default), which must then read on; and the review's
// effort levels get one no CLI defines, which it must refuse.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { Terminal } from '@xterm/headless'
import { spawn as spawnPty, type IPty } from 'node-pty'
import { howItStands, startTerminal } from './codex-conformance-terminal'
import { readXtermScreen, readCodexScreen, createCodexTitleWatch, codexComposerDraft, codexTextTyped, codexPromptKeeps, codexSandboxScreen, CODEX_SANDBOX_SCREEN_WORDS, CODEX_MXC_FAILURE_WORDS, codexCommandTyped, codexFooterReading, codexFooterModels, codexModelLine, codexBackgroundTerminals, CODEX_MODEL_LINE_MIN_VERSION, codexDialogShown, codexListShown, codexPromptBoxText, type ScreenLine } from '../../src/shared/codex-screen'
import { pasteShown, pasteParts } from '../helpers/codex-paste-shown'
import { wholeJsonLines } from '../helpers/whole-json-lines'
import { codexLeadingFlags, codexDenyProfileArgs, codexWindowsSandboxArgs, codexConductorToolFlags, codexLoopbackToolEntries, codexRelayEntries, codexDaemonAutoStartOffArgs, CODEX_DAEMON_AUTO_START_OFF } from '../../src/main/providers/codex/session-flags'
import { codexHookConfigArgs, codexHookCommand, CODEX_HOOK_SCRIPT, CODEX_HOOK_WRAPPER } from '../../src/main/providers/codex/hooks'
import { routeAttentionEvent } from '../../src/main/attention-source'
import { questionScreenKey, questionScreenOutput, forgetQuestionWatch } from '../../src/main/question-watch'
import type { HookEvent } from '../../src/shared/hook-types'
import type { PromptButtonResult } from '../../src/shared/types'
import { createToolStandIn, type ToolStandInEvent } from './codex-tool-stand-in'
import { askCodexMxcInBackground } from '../../src/main/providers/codex/index'
import { codexMxcReadingFor } from '../../src/main/providers/codex/discovery'
import { codexFileChoices } from '../../src/main/providers/codex/settings'
import { CODEX_C_WARNING_FROM, CODEX_HOLDS_QUESTIONS_MIN_VERSION, CODEX_MXC_MIN_VERSION, codexVersionAtLeast } from '../../src/main/providers/codex/cli-contract'
import { codexDoorMembers } from '../../src/main/providers/codex/run-screen-doors'
import { submitToCodexComposer, needsBracketedPaste, PASTE_START, PASTE_END, TAKE_BACK_KEY, TAKE_BACK_JOIN_KEY, SUBMIT_EXACT_CONFIRM_MS, type ComposerSubmitDeps, type ComposerSubmitResult } from '../../src/main/providers/codex/composer-submit'
import { pasteClipboardIntoCodexComposer } from '../../src/main/providers/codex/session-screen'
import { codexImagePasteKey } from '../../src/main/providers/codex/clipboard-paste'
import {
  createCodexPackage, CodexProvider, discoverCodex, runCodexCli, cliCommandLine, codexCommandLine, codexShellEnv, codexCliEnv,
  parseCodexModelCatalogue, classifyCodexVersion, codexCompatibilityAllowsUse, CODEX_CATALOGUE_MAX_CHARS, CODEX_ACCOUNT_MODELS_TIMEOUT_MS,
  CODEX_MIN_SUPPORTED_VERSION, CODEX_PINNED_CLI_VERSION, codexReviewArgs, CODEX_REVIEW_EFFORTS,
  codexReviewCommandLine, codexAgentCommandLine,
} from '../../src/main/providers/codex'
import { CODEX_ANALYSIS_QUIET, CODEX_ANALYSIS_QUIET_FROM } from '../../src/main/providers/codex/cli-runner'
import type { CodexCliOperation, CodexRunResult, CodexFileStat } from '../../src/main/providers/codex'
import { withInstalledCodexModels, buildModelPickerRows, buildEffortRows, type ModelRegistry } from '../../src/shared/model-registry'
import { applyRolloutLine, newRolloutReadState } from '../../src/main/providers/codex/telemetry'
import { codexDescriptor } from '../../src/renderer/providers/codex'
import { codexFooterAfter } from '../../src/renderer/providers/codex/composer'
import registryJson from '../../resources/model-registry.json'
import {
  HELP_CAPTURES, formatCapture, compareCapture, parseFeaturesList, argvShape, flagsMissingFromHelp,
  helpNamesSubcommand, disabledFeatures, expectedVersion, expectedOnPlatform, withRunPaths, withoutLastStdoutLine,
  OFF_LIST_KEY, LEGACY_LIST_FROM_VERSION, offListKeyProblem, stderrSaid,
  passedNames, warningLines, appWarnings, panelWarnings, warningProblems, ALLOWED_APP_WARNINGS, NO_GIT_ASK, type AllowedAppWarning,
} from './codex-conformance-lib'
import { CODEX_LOGIN_BROWSER_PROVEN } from '../../src/main/providers/codex/cli-env'
import { bringAccountSettings, bringSettingsAtStart } from '../../src/main/account-settings'
import { CODEX_SETTINGS, CODEX_SETTINGS_MARK } from '../../src/main/providers/codex/settings'
import { recorderSource, recorderBrowserValue, browserLaunchVerdict, browserExpectation, printedHttpsLink } from './browser-recorder-lib'
import { describeCodexRights, fileTime, GONE_MS, programsOfRun, stillThere } from './codex-rights-conformance'
import type { Proc } from '../helpers/processes-under'

// The attention source pushes to a window; here its pushes are read by the case.
vi.mock('../../src/main/ipc/channel-handlers', () => ({ pushAttention: () => {} }))

const BIN = process.env.CCC_CODEX_CONFORMANCE_BIN ?? ''
const LIVE = BIN.length > 0
const PROVE_RED = process.env.CCC_CODEX_CONFORMANCE_PROVE_RED === '1'
const HELP_ASSERT = process.env.CCC_CODEX_HELP_ASSERT === '1' || PROVE_RED
const RUN_MS = 60_000
const CASE_MS = 240_000
const FIXTURES = path.join(__dirname, '../fixtures/codex/cli')
const WRONG = 'a deliberately wrong expectation (CCC_CODEX_CONFORMANCE_PROVE_RED)'

const want = expectedVersion(process.env.CCC_CODEX_CONFORMANCE_KIND, process.env.CCC_CODEX_CONFORMANCE_VERSION, {
  minimum: CODEX_MIN_SUPPORTED_VERSION, pinned: CODEX_PINNED_CLI_VERSION,
})
const VERSION = 'version' in want ? want.version : ''
const KIND = 'kind' in want ? want.kind : ''
const OS_TAG = `${process.platform}-${process.arch}`
const OUT = LIVE ? path.resolve(process.env.CCC_CODEX_CONFORMANCE_OUT || path.join(os.tmpdir(), 'ccc-codex-conformance'), `${OS_TAG}-${KIND || 'unknown'}-${VERSION || 'unknown'}`) : ''
const report: string[] = []
const note = (line: string) => { report.push(line); console.log(`[codex-conformance] ${line}`) }

/** The environment of a run of the suite's Codex through the app's runner: the
 *  app's own for a Codex home, and git told not to ask. */
const cliEnv = (home: string): Record<string, string> => ({ ...codexCliEnv(process.env, home, process.platform), ...NO_GIT_ASK })

/** A fresh, empty Codex home for one run, removed after it. */
function withHome<T>(fn: (home: string) => Promise<T>): Promise<T> {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-conformance-home-'))
  return fn(home).finally(() => { try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } })
}

const realStat = (p: string): CodexFileStat => {
  const s = fs.statSync(p, { bigint: true })
  return { size: Number(s.size), mtimeMs: Number(s.mtimeMs), ctimeMs: Number(s.ctimeMs), dev: String(s.dev), ino: String(s.ino), isFile: s.isFile() }
}

/** One no-sign-in run of the real CLI, through the app's runner and its
 *  command-line rules (on Windows the npm shim goes through an absolute
 *  cmd.exe), with the allowlisted environment and a fresh home, which
 *  `onHome` is told (the help comparison names it). */
async function run(args: readonly string[], onHome?: (home: string) => void): Promise<CodexRunResult> {
  const cmd = cliCommandLine(BIN, args, process.platform, codexShellEnv(process.env, process.platform), 'Codex')
  if ('refused' in cmd) throw new Error(`the app refuses to run ${args.join(' ')}: ${cmd.refused}`)
  return withHome((home) => {
    onHome?.(home)
    return runCodexCli(cmd, { env: cliEnv(home), timeoutMs: RUN_MS })
  })
}

/** bin/codex.js's own table (the same at rust-v0.153.4 and rust-v0.177.1):
 *  the target of each system and architecture, and its platform package. */
const NATIVE_TARGETS: Record<string, [string, string]> = {
  'linux-x64': ['x86_64-unknown-linux-musl', '@openai/codex-linux-x64'],
  'linux-arm64': ['aarch64-unknown-linux-musl', '@openai/codex-linux-arm64'],
  'darwin-x64': ['x86_64-apple-darwin', '@openai/codex-darwin-x64'],
  'darwin-arm64': ['aarch64-apple-darwin', '@openai/codex-darwin-arm64'],
  'win32-x64': ['x86_64-pc-windows-msvc', '@openai/codex-win32-x64'],
  'win32-arm64': ['aarch64-pc-windows-msvc', '@openai/codex-win32-arm64'],
}

/** The native program the npm launcher starts, found as bin/codex.js finds
 *  it: the installed package (the launcher BIN names, or beside the Windows
 *  shim), then its platform package's vendor folder, else its own. */
function codexNativeProgram(): { file: string } | { missing: string } {
  const packages: string[] = []
  try {
    const real = fs.realpathSync(BIN)
    if (/codex\.js$/i.test(real)) packages.push(path.dirname(path.dirname(real)))
  } catch { /* the next places */ }
  packages.push(path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex'), path.join(path.dirname(BIN), '..', 'lib', 'node_modules', '@openai', 'codex'))
  const pkg = packages.find((d) => {
    try { return (JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')) as { name?: string }).name === '@openai/codex' } catch { return false }
  })
  if (!pkg) return { missing: `no @openai/codex package found for ${BIN}` }
  const target = NATIVE_TARGETS[`${process.platform}-${process.arch}`]
  if (!target) return { missing: `no target for ${process.platform}-${process.arch}` }
  const [triple, platformPackage] = target
  const roots: string[] = []
  try { roots.push(path.join(path.dirname(createRequire(path.join(pkg, 'package.json')).resolve(`${platformPackage}/package.json`)), 'vendor')) } catch { /* its own vendor folder */ }
  roots.push(path.join(pkg, 'vendor'))
  const name = process.platform === 'win32' ? 'codex.exe' : 'codex'
  for (const root of roots) {
    for (const sub of ['bin', 'codex', '']) {
      const file = path.join(root, triple, sub, name)
      try { if (fs.statSync(file).isFile()) return { file } } catch { /* the next */ }
    }
  }
  return { missing: `no ${name} under ${roots.join(' or ')} for ${triple}` }
}

const argvOf = (op: CodexCliOperation): string[] => {
  const cmd = codexCommandLine('/opt/codex/codex', op, 'linux', {})
  if ('refused' in cmd) throw new Error(cmd.refused)
  return cmd.args
}

/** The command lines the app runs, with no sign-in needed to read their help. */
const OPERATIONS: readonly CodexCliOperation[] = ['version', 'status', 'logout', 'login-browser', 'login-device', 'login-api-key', 'review', 'app-server', 'models', 'account-models', 'analysis']

/** The background runs, whose settings check 6 loads. */
const BACKGROUND: readonly CodexCliOperation[] = ['review', 'analysis', 'insights']

/** The features 2.1.3-beta.8 turned off in each background run. */
const NEWLY_OFF = ['multi_agent_v2', 'sleep_tool']

/** The `-c` and `--disable` pairs of a constant argv, in its order, less any
 *  pair `drop` names (the prove-red run drops one). */
const settingsOf = (argv: readonly string[], drop?: { flag: string; value: string }): string[] =>
  argv.flatMap((a, i) => {
    const flag = argv[i - 1]
    if (flag !== '-c' && flag !== '--disable') return []
    if (drop && drop.flag === flag && drop.value === a) return []
    return [flag, a]
  })

/** A session id the launch entries are built with: no session has it. */
const LAUNCH_SID = 'cf0123456789abcdef0123456789abcd'

/** The entries of the app's launch lines after `head` (codexLeadingFlags'
 *  words), as the builders give them: a session here (the tool server on
 *  loopback), a held session's or another machine's (the helper's relay in its
 *  place), and a background run's settings on Windows. */
function launchSets(head: readonly string[]): Array<[string, string[]]> {
  const tools = codexConductorToolFlags()
  const hooks = codexHookConfigArgs(process.platform === 'win32' ? '"C:\\Program Files\\nodejs\\node.exe" "C:\\aicc\\scripts\\ccc-codex-hook.js"' : "node '/opt/aicc/scripts/ccc-codex-hook.js'")
  const withDaemonKey = (flags: string[]): string[] => [...flags, ...codexDaemonAutoStartOffArgs(flags, undefined)]
  const helperPath = process.platform === 'win32' ? 'C:\\aicc\\helper\\aicc-helper.exe' : '/opt/aicc/helper/aicc-helper'
  const background = codexCommandLine('C:\\ci\\codex.exe', 'analysis', 'win32', { SystemRoot: 'C:\\Windows' })
  if ('refused' in background) throw new Error(background.refused)
  return [
    ['a session here', withDaemonKey([...head, ...codexLoopbackToolEntries(19333, LAUNCH_SID), ...tools, ...hooks])],
    ['a held session, or one on another machine', withDaemonKey([...head, ...codexRelayEntries({ helperPath, store: path.join(path.dirname(helperPath), 'store'), sid: LAUNCH_SID }), ...tools, ...hooks])],
    ['a background run on Windows', settingsOf(background.args)],
    // The keys a text-only analysis also gets from that release on, loaded where the app gives them.
    ...(codexVersionAtLeast(VERSION, CODEX_ANALYSIS_QUIET_FROM) ? [['a text-only analysis\'s own keys', CODEX_ANALYSIS_QUIET.flatMap((value) => ['-c', value])] as [string, string[]]] : []),
  ]
}

/** One run of the real CLI with `args` as a launch gives them: the program
 *  itself, or on Windows the install's launcher script by this Node (the app's
 *  runner takes only plain words, and a hook command is not one), in a fresh
 *  home. `env` adds names to the allowlisted environment; `files` are written into the home first. */
function runAsLaunch(args: readonly string[], opts: { stdin?: string; env?: Record<string, string>; files?: Record<string, string> } = {}): Promise<CodexRunResult> {
  const file = process.platform === 'win32' ? process.execPath : BIN
  const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : [...args]
  return withHome((home) => {
    for (const [name, text] of Object.entries(opts.files ?? {})) fs.writeFileSync(path.join(home, name), text)
    return runCodexCli({ file, args: argv, verbatim: false, cwd: path.dirname(BIN) }, {
      env: { ...cliEnv(home), ...opts.env }, timeoutMs: RUN_MS, ...(opts.stdin === undefined ? {} : { stdin: opts.stdin }),
    })
  })
}

/** The model ids each recorded version's own picker lists (P3.1 fixture for
 *  the minimum; P3.8 addendum 13 for the pinned: the same five, no gpt-5.2). */
function recordedModelIds(version: string): string[] | null {
  const recorded = parseCodexModelCatalogue(fs.readFileSync(path.join(FIXTURES, CODEX_MIN_SUPPORTED_VERSION, 'debug-models-bundled.trimmed.json'), 'utf8'))
  if (!recorded) throw new Error('the recorded 0.153.4 model list does not parse')
  if (version === CODEX_MIN_SUPPORTED_VERSION) return recorded.map((m) => m.id)
  if (version === CODEX_PINNED_CLI_VERSION) return recorded.map((m) => m.id).filter((id) => id !== 'gpt-5.2')
  return null
}

// ── The user's own settings in an added account (ADR-068, #846) ───────────
// The app's own merge writes an added account's config.toml from a user's file,
// both in temp folders of this run, and the real CLI reads it, with no sign-in
// and no model call: (a) project_doc_max_bytes from the user's file changes what
// the model would be given (`codex debug prompt-input`); (b) a switch under
// [features] reads as set; (c) Codex, the file's second writer, keeps the app's
// last line and the account's own comment, a switch it turned off stays off
// after the next merge, and every shape of file the app's reader takes loads;
// (d) keys Codex reads together never end up one from each file. Each (d) row
// that a command shows has its control: the two keys simply put in one file,
// which Codex refuses or answers with the user's value.
describe.skipIf(!LIVE)(`the user's own Codex settings in an added account (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  /** The sandbox the account set up for itself on Windows: with none, workspace-write reads as read-only there. */
  const OWN_WINDOWS = process.platform === 'win32' ? '[windows]\nsandbox = "unelevated"\n' : ''
  let base = ''
  let made = 0
  beforeAll(() => { base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-own-settings-'))) })
  afterAll(() => { try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } })

  /** A user's folder and an account's, holding these files (null: the account has none yet). */
  function folders(user: string, account: string | null) {
    const dir = path.join(base, `c${++made}`)
    const own = path.join(dir, 'user')
    const added = path.join(dir, 'account')
    fs.mkdirSync(own, { recursive: true })
    fs.mkdirSync(added, { recursive: true })
    fs.writeFileSync(path.join(own, 'config.toml'), user)
    if (account !== null) fs.writeFileSync(path.join(added, 'config.toml'), account)
    return {
      dir, account: added,
      merge: () => { bringAccountSettings(CODEX_SETTINGS, own, added, []) },
      text: () => fs.readFileSync(path.join(added, 'config.toml'), 'utf8'),
    }
  }
  /** A home holding one file as written: a control, or the CLI's own defaults. */
  function home(text: string): string {
    const dir = path.join(base, `c${++made}`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'config.toml'), text)
    return dir
  }
  async function inHome(dir: string, args: readonly string[], cwd?: string): Promise<CodexRunResult> {
    const cmd = cliCommandLine(BIN, args, process.platform, codexShellEnv(process.env, process.platform), 'Codex')
    if ('refused' in cmd) throw new Error(`the app refuses to run ${args.join(' ')}: ${cmd.refused}`)
    return runCodexCli(cwd ? { ...cmd, cwd } : cmd, { env: cliEnv(dir), timeoutMs: RUN_MS, maxOutput: 8 * 1024 * 1024 })
  }
  async function features(dir: string) {
    const r = await inHome(dir, ['features', 'list'])
    expect(r.exitCode, r.stderr).toBe(0)
    return parseFeaturesList(r.stdout)
  }

  it('(a) project_doc_max_bytes of the user\'s own file reaches what the model would be given', async () => {
    const f = folders('project_doc_max_bytes = 65536\n', null)
    const work = path.join(f.dir, 'work')
    fs.mkdirSync(work)
    fs.writeFileSync(path.join(work, 'AGENTS.md'), `FIRSTLINE-ccc\n${`${'x'.repeat(99)}\n`.repeat(400)}LASTLINE-ccc\n`)
    fs.writeFileSync(path.join(f.account, 'config.toml'), `[projects.'${work}']\ntrust_level = "trusted"\n`)
    const read = async () => {
      const r = await inHome(f.account, ['debug', 'prompt-input'], work)
      expect(r.exitCode, r.stderr).toBe(0)
      return r.stdout
    }
    const control = await read()
    expect(control, 'the control reads the project instructions').toContain('FIRSTLINE-ccc')
    expect(control, 'and not past Codex\'s own limit').not.toContain('LASTLINE-ccc')
    f.merge()
    const merged = await read()
    note(`own settings (a): last line without the merge ${control.includes('LASTLINE-ccc')}, with it ${merged.includes('LASTLINE-ccc')}`)
    expect(merged, PROVE_RED ? WRONG : 'the last line of the project instructions').toContain(PROVE_RED ? 'NOLINE-ccc' : 'LASTLINE-ccc')
  }, CASE_MS)

  it('(b) a switch under [features] in the user\'s own file reads as set', async () => {
    const before = (await features(home(''))).get('sleep_tool')
    expect(before, 'sleep_tool is listed').toBeDefined()
    const f = folders(`[features]\nsleep_tool = ${!before!.on}\n`, null)
    f.merge()
    const after = (await features(f.account)).get('sleep_tool')
    note(`own settings (b): sleep_tool ${before!.on} by default, ${after?.on} with the user's file`)
    expect(after?.on, PROVE_RED ? WRONG : 'the user\'s switch').toBe(PROVE_RED ? before!.on : !before!.on)
  }, CASE_MS)

  it('(c) Codex writes the merged file and keeps the app\'s line and the account\'s comment; a switch it turns off stays off', async () => {
    const note1 = '# the account\'s own note'
    const f = folders('project_doc_max_bytes = 65536\n[features]\nsleep_tool = true\n', `${note1}\n`)
    f.merge()
    expect(f.text()).toContain(CODEX_SETTINGS_MARK)
    for (const args of [['features', 'enable', 'memories'], ['features', 'disable', 'sleep_tool']]) {
      const r = await inHome(f.account, args)
      expect(r.exitCode, `${args.join(' ')}: ${r.stderr}`).toBe(0)
    }
    expect(f.text()).toContain(note1)
    expect(f.text()).toContain(CODEX_SETTINGS_MARK)
    f.merge()
    const list = await features(f.account)
    note(`own settings (c): after Codex's own writes and a second merge sleep_tool ${list.get('sleep_tool')?.on}, memories ${list.get('memories')?.on}`)
    expect(list.get('sleep_tool')?.on, PROVE_RED ? WRONG : 'the switch stays off').toBe(PROVE_RED)
    expect(list.get('memories')?.on).toBe(true)
    expect(f.text()).toContain(note1)
  }, CASE_MS)

  it('(c) every shape of file the app\'s reader takes still loads after the merge', async () => {
    const shapes: ReadonlyArray<readonly [string, string]> = [
      ['quoted and dotted keys', 'ccc."a b".c = 1\n\'ccc lit\' = "v"\n'],
      ['strings of every kind', 'ccc_a = \'C:\\a\'\nccc_b = """\none\n[not a table]\n"""\nccc_c = \'\'\'\ntwo # not a comment\n\'\'\'\n'],
      ['arrays over lines and inline tables', 'ccc_d = [\n  1, # one\n  [2, 3],\n]\nccc_e = { f = [ { g = true } ], "h i" = 0x1f }\n'],
      ['tables and arrays of tables', '[ ccc . table ]\nn = 1_000\nf = -3.5e+2\nwhen = 1979-05-27T07:32:00Z\n\n[[ccc.items]]\nname = "a"\n\n[[ccc.items]]\nname = "b"\n'],
      ['a byte-order mark and CRLF', '\ufeffccc_g = 1\r\n[ccc_h]\r\ni = "j"\r\n'],
    ]
    for (const [name, text] of shapes) {
      const f = folders(text, '# own\n[ccc_own]\nk = 1\n')
      f.merge()
      expect(f.text(), `${name}: something was brought`).toContain(CODEX_SETTINGS_MARK)
      const r = await inHome(f.account, ['features', 'list'])
      expect(r.exitCode, `${name}: ${r.stderr}`).toBe(0)
    }
    note(`own settings (c): ${shapes.length} shapes of file load merged`)
  }, CASE_MS)

  // Each pair is one setting under two names (Codex's own alias table): the
  // account holds one, the user the other.
  const PAIRS: ReadonlyArray<{ feature: string; account: string; user: string; own: boolean; unread?: boolean }> = [
    { feature: 'multi_agent', account: 'features.collab = false\n', user: 'features.multi_agent = true\n', own: false },
    { feature: 'apps', account: 'features.apps = false\n', user: 'features.connectors = true\n', own: false },
    { feature: 'memories', account: 'features.memories = true\n', user: 'features.memory_tool = false\n', own: true },
    // Codex takes the new name over this old one wherever both stand, so here the account holds the old name.
    { feature: 'image_generation', account: 'features.imagegenext = false\n', user: 'features.image_generation = true\n', own: false },
    { feature: 'exec_permission_approvals', account: 'features.exec_permission_approvals = true\n', user: 'features.request_permissions = false\n', own: true },
    // Measured in CI at every version run: `features list` shows unified_exec on whatever the old name says, so its
    // reading cannot tell whose value counts. Only the written file is checked here.
    { feature: 'unified_exec', account: 'features.experimental_use_unified_exec_tool = false\n', user: 'features.unified_exec = true\n', own: false, unread: true },
    { feature: 'web_search_request', account: 'web_search = "disabled"\n', user: 'features.web_search_request = true\n', own: false },
  ]

  it('(d) one setting under two names: the account\'s value counts; put in one file, the user\'s would', async () => {
    const problems: string[] = []
    const listed = await features(home(''))
    for (const p of PAIRS) {
      if (!listed.has(p.feature)) { note(`own settings (d): ${p.feature} is not listed here; its row is not read`); continue }
      const f = folders(p.user, p.account)
      f.merge()
      if (f.text() !== p.account) problems.push(`${p.feature}: the merge brought the user's name in beside the account's`)
      if (p.unread) continue
      const merged = (await features(f.account)).get(p.feature)?.on
      const control = (await features(home(`${p.account}${p.user}`))).get(p.feature)?.on
      note(`own settings (d): ${p.feature} merged ${merged}, both in one file ${control}`)
      if (merged !== (PROVE_RED ? !p.own : p.own)) problems.push(`${p.feature}: merged reads ${merged}`)
      if (control !== !p.own) problems.push(`${p.feature}: the control reads ${control}`)
    }
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  it('(d) a tool server\'s connection is taken or left whole: put in one entry, Codex loads no file', async () => {
    const account = '[mcp_servers.ccc_probe]\ncommand = "node"\n'
    const user = '[mcp_servers.ccc_probe]\nurl = "https://example.invalid/mcp"\n'
    const f = folders(user, account)
    f.merge()
    const merged = await inHome(f.account, ['mcp', 'get', 'ccc_probe', '--json'])
    expect(merged.exitCode, merged.stderr).toBe(0)
    expect(merged.stdout).toContain('stdio')
    expect(merged.stdout).not.toContain('example.invalid')
    const control = await inHome(home('[mcp_servers.ccc_probe]\ncommand = "node"\nurl = "https://example.invalid/mcp"\n'), ['features', 'list'])
    note(`own settings (d): command and url in one entry: exit ${control.exitCode}`)
    expect(control.exitCode === 0, PROVE_RED ? WRONG : 'refused').toBe(PROVE_RED)
  }, CASE_MS)

  it('(d) the shell environment filters and the old lists are never one from each file: Codex loads no such file', async () => {
    const account = '[shell_environment_policy.filters]\n"CCC_*" = "exclude"\n'
    const f = folders('[shell_environment_policy]\nexclude = ["AAA_*"]\n', account)
    f.merge()
    const merged = await inHome(f.account, ['features', 'list'])
    expect(merged.exitCode, merged.stderr).toBe(0)
    const control = await inHome(home(`shell_environment_policy.exclude = ["AAA_*"]\n${account}`), ['features', 'list'])
    note(`own settings (d): filters and exclude in one file: exit ${control.exitCode}`)
    expect(control.exitCode === 0, PROVE_RED ? WRONG : 'refused').toBe(PROVE_RED)
  }, CASE_MS)

  it('(d) the sandbox the account chose is the one Codex describes to the model', async () => {
    const user = 'sandbox_mode = "workspace-write"\n[sandbox_workspace_write]\nnetwork_access = true\n'
    const work = path.join(base, `c${++made}-work`)
    fs.mkdirSync(work)
    const mode = async (dir: string): Promise<string | null> => {
      const r = await inHome(dir, ['debug', 'prompt-input'], work)
      expect(r.exitCode, r.stderr).toBe(0)
      return /`sandbox_mode` is `([a-z-]+)`/.exec(r.stdout)?.[1] ?? null
    }
    const f = folders(user, `sandbox_mode = "read-only"\n${OWN_WINDOWS}`)
    f.merge()
    const merged = await mode(f.account)
    // The reading can tell the two apart: the user's own file alone reads as writable.
    const theirs = await mode(home(`${user}${OWN_WINDOWS}`))
    note(`own settings (d): sandbox merged ${merged}, the user's file alone ${theirs}`)
    expect(theirs).toBe('workspace-write')
    expect(merged, PROVE_RED ? WRONG : 'the account\'s own').toBe(PROVE_RED ? 'workspace-write' : 'read-only')
  }, CASE_MS)

  // Keys Codex checks against each other: one from each file, and it loads no
  // file at all.
  it('(d) a rollout budget, the agents\' waits and the MXC sandbox are never made of one key from each file', async () => {
    const mxcHere = codexVersionAtLeast(VERSION, CODEX_MXC_MIN_VERSION)
    const rows: ReadonlyArray<readonly [string, string, string, string]> = [
      // [name, the account's file, the user's, the two keys put in one file as the merge would without the rule]
      ['a rollout budget', 'features.rollout_budget.limit_tokens = 100\n',
        'features.rollout_budget.enabled = true\nfeatures.rollout_budget.limit_tokens = 1000\nfeatures.rollout_budget.reminder_at_remaining_tokens = [500]\n',
        'features.rollout_budget.enabled = true\nfeatures.rollout_budget.limit_tokens = 100\nfeatures.rollout_budget.reminder_at_remaining_tokens = [500]\n'],
      ['the agents\' waits', 'features.multi_agent_v2.max_wait_timeout_ms = 40000\n', 'features.multi_agent_v2.min_wait_timeout_ms = 60000\n',
        'features.multi_agent_v2.max_wait_timeout_ms = 40000\nfeatures.multi_agent_v2.min_wait_timeout_ms = 60000\n'],
      ...(mxcHere ? [['the MXC sandbox', '[windows]\nsandbox = "mxc"\n', '[windows]\nallow_mxc = false\n', '[windows]\nsandbox = "mxc"\nallow_mxc = false\n'] as const] : []),
    ]
    const problems: string[] = []
    for (const [name, account, user, both] of rows) {
      const f = folders(user, account)
      f.merge()
      const merged = await inHome(f.account, ['features', 'list'])
      if (merged.exitCode !== 0) problems.push(`${name}: merged: exit ${merged.exitCode}: ${merged.stderr.trim().slice(0, 300)}`)
      const control = await inHome(home(both), ['features', 'list'])
      note(`own settings (d): ${name}: merged exit ${merged.exitCode}, both in one file exit ${control.exitCode}`)
      if ((control.exitCode === 0) !== PROVE_RED) problems.push(`${name}: the control exits ${control.exitCode}`)
    }
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // Groups no command without a sign-in shows: the merged file loads. tui.keymap
  // is read at the start of the F6 block below.
  it('(d) the other groups: a merged file with one member from each side loads', async () => {
    const rows: ReadonlyArray<readonly [string, string, string]> = [
      ['instructions', 'instructions = "a"\n', 'model_instructions_file = "~/ccc-none.md"\n'],
      ['compact prompt', 'compact_prompt = "a"\n', 'experimental_compact_prompt_file = "~/ccc-none.md"\n'],
      ['model and effort', 'model = "gpt-5.5"\n', 'model_reasoning_effort = "high"\n'],
      ['agent threads', 'agents.max_concurrent_threads_per_session = 2\n', 'agents.max_threads = 3\n'],
      ['memories', 'memories.disable_on_external_context = true\n', 'memories.no_memories_if_mcp_or_web_search = false\n'],
      ['whimsy', 'tui.effects.starfield = false\n', 'tui.whimsy = true\n'],
      ['ghost snapshot files', 'ghost_snapshot.ignore_large_untracked_files = 1\n', 'ghost_snapshot.ignore_untracked_files_over_bytes = 2\n'],
      ['ghost snapshot folders', 'ghost_snapshot.ignore_large_untracked_dirs = 1\n', 'ghost_snapshot.large_untracked_dir_warning_threshold = 2\n'],
    ]
    const problems: string[] = []
    for (const [name, account, user] of rows) {
      const f = folders(user, account)
      f.merge()
      const r = await inHome(f.account, ['features', 'list'])
      if (r.exitCode !== 0) problems.push(`${name}: exit ${r.exitCode}: ${r.stderr.trim().slice(0, 300)}`)
    }
    note(`own settings (d): ${rows.length} other groups; ${problems.length === 0 ? 'each loads' : problems.join('; ')}`)
    expect(problems, problems.join('\n')).toEqual([])
  }, CASE_MS)
})

// ── The user's own instructions in an added account (#866) ────────────────
// The app's own start path brings the user's instructions into an added
// account's folder, both temp folders of this run, and the real CLI says what
// the model would be given (`codex debug prompt-input`), with no sign-in and no
// model call. The control, the same account before the start, is given none of
// it; the user's own folder read by the same CLI is the measure of which of
// AGENTS.override.md and AGENTS.md the account should be given.
describe.skipIf(!LIVE)(`the user's own instructions in an added account (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  let base = ''
  let made = 0
  beforeAll(() => { base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-own-instructions-'))) })
  afterAll(() => { try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ } })

  /** A user's folder holding these files, an empty account's and an empty project folder. */
  function folders(files: Readonly<Record<string, string>>) {
    const dir = path.join(base, `c${++made}`)
    const [own, added, work] = ['user', 'account', 'work'].map((n) => path.join(dir, n))
    for (const folder of [own, added, work]) fs.mkdirSync(folder, { recursive: true })
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(own, name), text)
    // `settings: false` is a review's or an analysis's start: the instructions alone.
    const start = (settings = true) => { bringSettingsAtStart({ part: CODEX_SETTINGS, userHome: own, home: added, providerAccountId: 'acct-conformance', displayName: 'Codex', leftOut: [], settings }) }
    return { own, added, work, start }
  }
  /** What the model would be given in a session on the Codex folder `dir`, with `flags` before the command. */
  async function given(dir: string, work: string, flags: readonly string[] = []): Promise<string> {
    const cmd = cliCommandLine(BIN, [...flags, 'debug', 'prompt-input'], process.platform, codexShellEnv(process.env, process.platform), 'Codex')
    if ('refused' in cmd) throw new Error(`the app refuses to run debug prompt-input: ${cmd.refused}`)
    const r = await runCodexCli({ ...cmd, cwd: work }, { env: cliEnv(dir), timeoutMs: RUN_MS, maxOutput: 8 * 1024 * 1024 })
    expect(r.exitCode, r.stderr).toBe(0)
    return r.stdout
  }
  const says = (out: string, token: string) => expect(out, PROVE_RED ? WRONG : token).toContain(PROVE_RED ? 'NOLINE-ccc' : token)

  it('a session in an added account is given the user\'s own AGENTS.md, and not without the copy', async () => {
    const f = folders({ 'AGENTS.md': 'USERLINE-ccc\n' })
    const control = await given(f.added, f.work)
    expect(control, 'the control has none of the user\'s').not.toContain('USERLINE-ccc')
    f.start()
    const after = await given(f.added, f.work)
    note(`own instructions: the control ${control.includes('USERLINE-ccc')}, with the copy ${after.includes('USERLINE-ccc')}`)
    says(after, 'USERLINE-ccc')
  }, CASE_MS)

  it('the account is given what Codex reads in the user\'s folder when both names are there, and when the override is blank', async () => {
    const both = folders({ 'AGENTS.md': 'PLAINLINE-ccc\n', 'AGENTS.override.md': 'OVERRIDELINE-ccc\n' })
    const blank = folders({ 'AGENTS.md': 'PLAINLINE-ccc\n', 'AGENTS.override.md': ' \r\n\t\n' })
    for (const [name, f] of [['both', both], ['blank override', blank]] as const) {
      const theirs = await given(f.own, f.work)
      f.start()
      const mine = await given(f.added, f.work)
      for (const token of ['PLAINLINE-ccc', 'OVERRIDELINE-ccc']) {
        note(`own instructions (${name}): ${token} in the user's folder ${theirs.includes(token)}, in the account ${mine.includes(token)}`)
        expect(mine.includes(token), `${name}: ${token} as in the user's own folder`).toBe(theirs.includes(token))
      }
      says(mine, name === 'both' ? 'OVERRIDELINE-ccc' : 'PLAINLINE-ccc')
    }
  }, CASE_MS)

  it('a run that loads no project instructions, as an analysis and a report load none, is still given the user\'s own', async () => {
    const f = folders({ 'AGENTS.md': 'USERLINE-ccc\n' })
    // A trusted project with instructions of its own, so the switch has something to leave out.
    fs.writeFileSync(path.join(f.work, 'AGENTS.md'), 'PROJECTLINE-ccc\n')
    fs.writeFileSync(path.join(f.added, 'config.toml'), `[projects.'${f.work}']\ntrust_level = "trusted"\n`)
    f.start(false)
    const whole = await given(f.added, f.work)
    // The two keys the analysis and Insights runs pass.
    const out = await given(f.added, f.work, ['-c', 'project_doc_max_bytes=0', '-c', 'project_root_markers=[]'])
    note(`own instructions with project_doc_max_bytes=0: the user's ${out.includes('USERLINE-ccc')}, the project's ${out.includes('PROJECTLINE-ccc')} (${whole.includes('PROJECTLINE-ccc')} without it)`)
    expect(whole, 'without the keys the project\'s are given').toContain('PROJECTLINE-ccc')
    expect(out, 'with them they are not').not.toContain('PROJECTLINE-ccc')
    says(out, 'USERLINE-ccc')
  }, CASE_MS)

  it('a file of the account\'s own stays the one Codex reads', async () => {
    const f = folders({ 'AGENTS.md': 'USERLINE-ccc\n' })
    fs.writeFileSync(path.join(f.added, 'AGENTS.md'), 'ACCOUNTLINE-ccc\n')
    f.start()
    const out = await given(f.added, f.work)
    expect(out).not.toContain('USERLINE-ccc')
    says(out, 'ACCOUNTLINE-ccc')
  }, CASE_MS)
})

describe.skipIf(!LIVE)(`the real Codex CLI, no sign-in (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  beforeAll(() => {
    // The install's folder first on PATH, as a user's install puts it, for
    // the app's own resolution (`where` on Windows, a login shell elsewhere).
    process.env.PATH = `${path.dirname(BIN)}${path.delimiter}${process.env.PATH ?? ''}`
    fs.mkdirSync(path.join(OUT, 'help'), { recursive: true })
    note(`Codex ${VERSION} (${KIND}) on ${OS_TAG}; executable ${path.basename(BIN)}${PROVE_RED ? '; PROVE RED: every check runs against a wrong expectation' : ''}`)
  })

  it('the run is configured: a version class, its version from the app contract, and an absolute executable', () => {
    expect('error' in want ? want.error : null).toBeNull()
    expect(path.isAbsolute(BIN), BIN).toBe(true)
    expect(fs.existsSync(BIN), BIN).toBe(true)
  })

  it('detection (row 2): the app discovery proves the installed CLI through its real runner, with its version and class', async () => {
    const r = await discoverCodex({
      resolve: () => BIN,
      realpath: (p) => fs.realpathSync.native(p),
      stat: realStat,
      run: (cmd, env) => runCodexCli(cmd, { env: { ...env, ...NO_GIT_ASK }, timeoutMs: RUN_MS }),
      env: process.env,
      platform: process.platform,
      versionHome: () => {
        const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-conformance-version-'))
        return { home, dispose: () => fs.rmSync(home, { recursive: true, force: true }) }
      },
      now: () => Date.now(),
    })
    note(`discovery: ${r.state}, version ${r.version ?? '-'}, ${r.compatibility}${r.detail ? `, ${r.detail}` : ''}`)
    const version = PROVE_RED ? `${VERSION}-wrong` : VERSION
    expect(r, PROVE_RED ? WRONG : `discovery: ${JSON.stringify(r)}`).toMatchObject({ state: 'found', version, compatibility: classifyCodexVersion(VERSION) })
    // The minimum and pinned versions are supported; a release candidate may
    // be newer than tested, which is warned and allowed, never blocked.
    if (KIND !== 'rc') expect(r.compatibility).toBe('supported')
    expect(codexCompatibilityAllowsUse(r.compatibility)).toBe(true)
  }, CASE_MS)

  it("detection (row 2): the app's own PATH resolution finds the install, and its discovery reads the same version", async () => {
    const r = await createCodexPackage({}).setup!.discover()
    note(`discovery by PATH: ${r.state}, ${r.executable ? path.basename(r.executable) : '-'}, version ${r.version ?? '-'}`)
    const version = PROVE_RED ? `${VERSION}-wrong` : VERSION
    expect(r, PROVE_RED ? WRONG : `discovery by PATH: ${JSON.stringify(r)}`).toMatchObject({ state: 'found', version })
    expect(fs.realpathSync.native(r.executable!)).toBe(fs.realpathSync.native(BIN))
  }, CASE_MS)

  // Its own case, so a red detection never hides it and the prove-red run
  // names it: the picker's list and the recorded list are two soft checks,
  // both reported in one run. The Codex picker offers the
  // list this reader reads, so the check is that the list is read whole (each
  // model with its levels) and offered as read, not that the registry has a
  // row for each listed id: a Codex that adds a model passes here.
  it('the model list (`codex debug models --bundled`) through the app reader: read with its levels and offered by the picker as read, and the recorded list', async () => {
    // The CLI found as the app finds it (PATH); a prerequisite here, never
    // flipped by prove-red, which the detection cases above own.
    const pkg = createCodexPackage({})
    const found = await pkg.setup!.discover()
    expect(found, `discovery by PATH, for the model list: ${JSON.stringify(found)}`).toMatchObject({ state: 'found', version: VERSION })
    // The app's reader runs it in a fresh empty home of its own.
    const cat = await pkg.setup!.modelCatalogue!()
    note(`model list: ${cat.ok ? cat.models.map((m) => `${m.id} [${(m.efforts ?? []).join(' ')}]`).join(', ') : `${cat.code}: ${cat.detail}`}`)
    expect(cat, `model list: ${JSON.stringify(cat)}`).toMatchObject({ ok: true, version: VERSION })
    if (!cat.ok) return
    const registry = registryJson as unknown as ModelRegistry
    const picker = withInstalledCodexModels(registry, { version: cat.version, models: cat.models })
    const offered = buildModelPickerRows(picker, 'codex').map((r) => r.value)
    const levelsOffered = cat.models.filter((m) => {
      const supported = buildEffortRows(picker, m.id, 'codex').filter((e) => e.supported).map((e) => e.value)
      const known = new Set(buildEffortRows(picker, null, 'codex').map((e) => e.value))
      return (m.efforts ?? []).length > 0 && JSON.stringify(supported) === JSON.stringify((m.efforts ?? []).filter((e) => known.has(e)))
    }).map((m) => m.id)
    const unknownIds = cat.models.map((m) => m.id).filter((id) => !registry.models.some((r) => r.id === id))
    note(`picker: ${offered.join(', ')}; with their own levels: ${levelsOffered.length} of ${cat.models.length}; listed with no registry row: ${unknownIds.join(', ') || 'none'}`)
    const want = PROVE_RED ? [...cat.models.map((m) => m.id), 'gpt-wrong'] : cat.models.map((m) => m.id)
    expect.soft({ offered, levelsOffered }, `model list, offered by the picker as read${PROVE_RED ? `: ${WRONG}` : ''}`).toEqual({ offered: want, levelsOffered: cat.models.map((m) => m.id) })
    const recorded = recordedModelIds(VERSION)
    note(`recorded list: ${recorded ? (recorded.join(',') === cat.models.map((m) => m.id).join(',') ? 'equal' : 'differs') : `none recorded for ${VERSION}`}`)
    if (recorded) expect.soft(cat.models.map((m) => m.id), `model list, the recorded list for ${VERSION}${PROVE_RED ? `: ${WRONG}` : ''}`).toEqual(PROVE_RED ? [...recorded, 'gpt-wrong'] : recorded)
  }, CASE_MS)

  // CXF38 (2.1.3-beta.38, ADR-052): the account's own list is read with
  // `debug models` and no --bundled, in a closed signed-in account's folder.
  // Here, with no sign-in and a fresh empty home, the CLI answers with the
  // list it carries and needs no network: the check is that it prints the
  // JSON the app's strict reader takes (the same reader the bundled read
  // uses), and whether that is the bundled list is noted.
  it('the account list read (`codex debug models`, no --bundled) prints what the app\'s reader takes; signed out, the list the CLI carries', async () => {
    // As the app runs it (auth-operations.ts readModels): the catalogue is
    // about half a megabyte, so the read keeps up to the reader's own cap,
    // not the runner's 64 KiB default.
    const read = (op: CodexCliOperation, ms: number) => {
      const cmd = cliCommandLine(BIN, argvOf(op), process.platform, codexShellEnv(process.env, process.platform), 'Codex')
      if ('refused' in cmd) throw new Error(`the app refuses to run ${op}: ${cmd.refused}`)
      return withHome((home) => runCodexCli(cmd, { env: cliEnv(home), timeoutMs: ms, maxOutput: CODEX_CATALOGUE_MAX_CHARS }))
    }
    const live = await read('account-models', CODEX_ACCOUNT_MODELS_TIMEOUT_MS)
    note(`account list read, signed out: exit ${live.exitCode}, ${live.stdout.length} characters${live.truncated ? ', cut' : ''}`)
    expect(live.exitCode, `debug models: ${live.stderr.trim().slice(0, 300)}`).toBe(0)
    expect(live.truncated, 'debug models without --bundled, within the reader\'s cap').toBe(false)
    const models = parseCodexModelCatalogue(live.stdout)
    note(`account list read, signed out: ${models ? models.map((m) => m.id).join(', ') : 'not read'}`)
    expect(models, 'debug models without --bundled, through the app\'s reader').not.toBeNull()
    const bundled = parseCodexModelCatalogue((await read('models', RUN_MS)).stdout)
    note(`account list read, signed out, against the bundled read: ${JSON.stringify(models) === JSON.stringify(bundled) ? 'equal' : 'differs'}`)
  }, CASE_MS)

  it('every flag of the command lines the app runs is in the real help of the subcommand it names', async () => {
    const missing: string[] = []
    for (const op of OPERATIONS) {
      const { path: sub, flags } = argvShape(argvOf(op))
      const r = await run([...sub, '--help'])
      const shown = `codex ${sub.join(' ') || '(top level)'} --help`
      if (r.exitCode !== 0) { missing.push(`${op}: ${shown} exited ${r.exitCode}: ${r.stderr.trim().slice(0, 200)}`); continue }
      // The help must be the subcommand's own: a dropped subcommand can exit 0
      // with the top-level help.
      const named = PROVE_RED ? [...sub, 'no-such-subcommand-ccc'] : sub
      if (!helpNamesSubcommand(named, r.stdout)) missing.push(`${op}: ${shown} is not the help of codex ${named.join(' ')} (its Usage line names another)`)
      const tested = PROVE_RED ? [...flags, '--no-such-flag-ccc'] : flags
      for (const f of flagsMissingFromHelp(tested, r.stdout)) missing.push(`${op}: ${f} (${shown})`)
    }
    note(`flags: ${missing.length === 0 ? 'every flag defined, each in its subcommand help' : missing.join('; ')}`)
    expect(missing, PROVE_RED ? `${WRONG}\n${missing.join('\n')}` : missing.join('\n')).toEqual([])
  }, CASE_MS)

  it('`codex features list` names every feature the analysis run turns off', async () => {
    const r = await run(['features', 'list'])
    expect(r.exitCode, r.stderr).toBe(0)
    const list = parseFeaturesList(r.stdout)
    expect(list.size).toBeGreaterThan(10)
    const disabled = PROVE_RED ? [...disabledFeatures(argvOf('analysis')), 'no_such_feature_ccc'] : disabledFeatures(argvOf('analysis'))
    const unknown = disabled.filter((f) => !list.has(f))
    note(`features: ${list.size} listed; the analysis turns off ${disabled.length}; unknown ${unknown.join(', ') || 'none'}`)
    expect(unknown, PROVE_RED ? WRONG : unknown.join(', ')).toEqual([])
  }, CASE_MS)

  it("each background run's settings load: `codex features list` with its -c overrides and --disable names exits 0, and multi_agent_v2 and sleep_tool read off", async () => {
    const problems: string[] = []
    for (const op of BACKGROUND) {
      const argv = argvOf(op)
      let settings = settingsOf(argv, PROVE_RED && op === 'analysis' ? { flag: '--disable', value: 'sleep_tool' } : undefined)
      if (PROVE_RED && op === 'review') settings = [...settings, '-c', 'agents.enabled=notabool']
      const r = await run([...settings, 'features', 'list'])
      if (r.exitCode !== 0) { problems.push(`${op}: exited ${r.exitCode}: ${r.stderr.trim().slice(0, 400)}`); continue }
      const list = parseFeaturesList(r.stdout)
      for (const f of NEWLY_OFF) {
        const state = list.get(f)
        if (!state) problems.push(`${op}: ${f} is not listed`)
        else if (state.on) problems.push(`${op}: ${f} reads on`)
      }
    }
    note(`background runs' settings: ${problems.length === 0 ? `${BACKGROUND.join(', ')} each load; ${NEWLY_OFF.join(' and ')} read off` : problems.join('; ')}`)
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // ADR-031: a caller may choose the review's
  // effort, so each level a review may pass is loaded once, in the review's
  // own settings, on this CLI (the check above loads only the default, medium).
  it("a review's settings load at every effort level a review may pass: `codex features list` with them exits 0", async () => {
    const problems: string[] = []
    const levels = PROVE_RED ? [...CODEX_REVIEW_EFFORTS, 'ccc-no-such-level'] : [...CODEX_REVIEW_EFFORTS]
    for (const level of levels) {
      // A level the package refuses to build (the prove-red one) is put in by hand.
      const built = codexReviewArgs({ effort: level })
      const settings = settingsOf(Array.isArray(built) ? built : argvOf('review').map((a) => (a.startsWith('model_reasoning_effort=') ? `model_reasoning_effort=${level}` : a)))
      if (!settings.includes(`model_reasoning_effort=${level}`)) { problems.push(`${level}: not in the review's settings`); continue }
      const r = await run([...settings, 'features', 'list'])
      if (r.exitCode !== 0) problems.push(`${level}: exited ${r.exitCode}: ${r.stderr.trim().slice(0, 400)}`)
    }
    note(`review effort levels: ${problems.length === 0 ? `${levels.join(', ')} each load` : problems.join('; ')}`)
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // CXSB (2.1.3-beta.35): the Windows sandbox entry the app gives every
  // launch on Windows loads on this CLI, each word the rule gives it (MXC
  // only from 0.162.0, where the rule gives it; below that its reading is
  // reported); the three no-command runs load with the non-admin entry they
  // carry on Windows. Prove-red: a word no CLI defines, which it must refuse.
  it('the Windows sandbox entries the app gives load: `codex features list` with each exits 0', async () => {
    const problems: string[] = []
    const mxcHere = codexVersionAtLeast(VERSION, CODEX_MXC_MIN_VERSION)
    const words = [...(mxcHere ? ['mxc'] : []), 'elevated', 'unelevated', ...(PROVE_RED ? ['ccc-no-such-sandbox'] : [])]
    for (const w of words) {
      const r = await run(['-c', `windows.sandbox=${w}`, '-c', CODEX_DAEMON_AUTO_START_OFF, 'features', 'list'])
      if (r.exitCode !== 0) problems.push(`${w}: exited ${r.exitCode}: ${r.stderr.trim().slice(0, 400)}`)
    }
    if (!mxcHere) {
      const r = await run(['-c', 'windows.sandbox=mxc', 'features', 'list'])
      note(`windows.sandbox=mxc below ${CODEX_MXC_MIN_VERSION} (never given there): exit ${r.exitCode}${r.exitCode === 0 ? '' : `: ${r.stderr.trim().slice(0, 200)}`}`)
    }
    for (const op of BACKGROUND) {
      const cmd = codexCommandLine('C:\\ci\\codex.exe', op, 'win32', { SystemRoot: 'C:\\Windows' })
      if ('refused' in cmd) { problems.push(`${op}: refused: ${cmd.refused}`); continue }
      const settings = settingsOf(cmd.args)
      if (!settings.includes('windows.sandbox=unelevated')) { problems.push(`${op}: no Windows sandbox entry`); continue }
      const r = await run([...settings, 'features', 'list'])
      if (r.exitCode !== 0) problems.push(`${op} (Windows settings): exited ${r.exitCode}: ${r.stderr.trim().slice(0, 400)}`)
    }
    note(`Windows sandbox entries: ${problems.length === 0 ? `${words.join(', ')} each load; ${BACKGROUND.join(', ')} load with the non-admin entry` : problems.join('; ')}`)
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // 2.1.3-beta.38 (the -c lane): every key the app keeps on -c loads on this
  // CLI. From 0.175.0 Codex takes a -c key only when its frozen list of
  // legacy fields has it (an unknown key fails even without
  // --strict-config); the read in tests/fixtures/cli-config-routes.json
  // found each of the app's keys there, and this is the run that proves it,
  // on the minimum, the pinned and the dispatched Codex alike. The entries are
  // the builders' own: a session here (the tool server on loopback), a held
  // session's or another machine's (the helper's relay in its place), and a
  // background run's on Windows. Each set loads with `codex features list`;
  // every key on the closed list that a launch gives is in a set that loaded.
  // The permission profile keys (the MXC check and the deny profile no launch
  // gives) are read by the two cases around this one. What Codex prints on
  // stderr about -c is reported. The words are run as a launch runs them, the
  // program itself or on Windows the install's launcher script by this Node:
  // the app's runner takes only plain words, and a hook command is not one.
  // The control (verify the verifier, in this run, not a separate one): a key
  // on no version's legacy list, `-c ccc_not_a_legacy_field=1`, must be
  // refused from 0.175.0 with the CLI's words for an unknown configuration
  // field and taken before it, so a green run of the app's keys means the
  // list was checked. Prove-red: a value of the wrong type, which every
  // version refuses, and the control expecting the other class's behaviour.
  it('every key the app keeps on -c loads: `codex features list` with each launch\'s entries exits 0', async () => {
    const routes = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/cli-config-routes.json'), 'utf8')) as { keys: Array<{ key: string; route: string; emittedBy: string[] }> }
    const sets = launchSets(codexLeadingFlags({ reasoningEffort: 'high', permissionsPreset: 'unrestricted' }))
    if (PROVE_RED) sets[0][1].push('-c', 'mcp_servers.conductor.enabled=notabool')
    const problems: string[] = []
    const loaded: string[] = []
    for (const [label, flags] of sets) {
      const r = await runAsLaunch([...flags, 'features', 'list'])
      const said = stderrSaid(r.stderr)
      note(`-c entries of ${label}: exit ${r.exitCode}${said ? `; stderr: ${said}` : '; nothing on stderr'}`)
      if (r.exitCode !== 0) { problems.push(`${label}: exited ${r.exitCode}: ${said}`); continue }
      loaded.push(...flags.flatMap((a, i) => (flags[i - 1] === '-c' ? [a.slice(0, a.indexOf('='))] : [])))
    }
    const control = await runAsLaunch(['-c', `${OFF_LIST_KEY}=1`, 'features', 'list'])
    const controlSaid = stderrSaid(control.stderr)
    note(`-c ${OFF_LIST_KEY}=1 (on no legacy list): exit ${control.exitCode}${controlSaid ? `; stderr: ${controlSaid}` : '; nothing on stderr'}`)
    const asVersion = PROVE_RED ? (codexVersionAtLeast(VERSION, LEGACY_LIST_FROM_VERSION) ? '0.0.1' : LEGACY_LIST_FROM_VERSION) : VERSION
    const controlProblem = offListKeyProblem(asVersion, control)
    if (controlProblem) problems.push(`the control: ${controlProblem}`)
    const matches = (pattern: string, key: string) => {
      const p = pattern.split('.')
      const k = key.split('.')
      return p.length === k.length && p.every((seg, i) => seg === '*' || seg === k[i])
    }
    // A key only a text-only analysis from a later release is given is not loaded on an older one.
    const later = codexVersionAtLeast(VERSION, CODEX_ANALYSIS_QUIET_FROM) ? [] : CODEX_ANALYSIS_QUIET.map((value) => value.slice(0, value.indexOf('=')))
    const launched = routes.keys.filter((k) => k.route === '-c' && !later.includes(k.key) && k.emittedBy.some((kind) => kind !== 'probe' && kind !== 'deny-profile'))
    const unloaded = launched.filter((k) => !loaded.some((key) => matches(k.key, key))).map((k) => k.key)
    if (problems.length === 0 && unloaded.length > 0) problems.push(`keys a launch gives that no set loaded: ${unloaded.join(', ')}`)
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // 2.1.3-beta.42 (#845): Codex 0.179.0 warns about keys the app sets on -c,
  // and nothing in this repository went red. Each launch line the app builds
  // is started here and what Codex says on stderr is read: a warning naming a
  // key or a flag of that very run must be on the reviewed list. A tab is
  // started as a tab starts, with no subcommand, or resumed, and with stdin a
  // pipe, so it ends before its screen, after its migration notice; TERM is
  // added, since the app's list has none and Codex refuses a dumb one. A
  // background run gets an empty prompt. Each must end with the words of that
  // end, or the line never got so far and nothing was read. Prove-red: from
  // 0.179.0 the list is taken as empty, and on the older two it gains an entry
  // that cannot be seen.
  it('no launch line the app builds draws a new warning', async () => {
    const sandbox = process.platform === 'win32' ? { choice: 'unelevated' as const } : null
    const head = codexLeadingFlags({ model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'standard' }, sandbox)
    const resumed = ['resume', '019cccf1-0000-7000-8000-000000000001']
    const exe = process.platform === 'win32' ? 'C:\\ci\\codex.exe' : '/opt/codex/codex'
    const machine = process.platform === 'win32' ? { SystemRoot: 'C:\\Windows' } : {}
    const built = (cmd: ReturnType<typeof codexCommandLine>): string[] => {
      if ('refused' in cmd) throw new Error(cmd.refused)
      return cmd.args
    }
    const NO_SCREEN = /stdin is not a terminal/
    const NO_PROMPT = /No prompt provided via stdin\./
    // #879: a tab whose config.toml says what it chose gets neither key, and Codex warns of neither.
    const chosen = 'model_reasoning_effort = "high"\napprovals_reviewer = "auto_review"\n'
    const mended = codexLeadingFlags({ model: 'gpt-5.5', reasoningEffort: 'high', permissionsPreset: 'approve-for-me' }, sandbox, codexFileChoices(chosen) ?? undefined)
    const MENDED = 'a tab whose config.toml says the same'
    const lines: Array<{ label: string; run: AllowedAppWarning['run']; args: string[]; ends: RegExp; env?: Record<string, string>; files?: Record<string, string> }> = [
      { label: MENDED, run: 'tab' as const, args: mended, ends: NO_SCREEN, env: { TERM: 'xterm-256color' }, files: { 'config.toml': chosen } },
      ...launchSets(head).slice(0, 2).flatMap(([label, args]) => [
        { label, run: 'tab' as const, args, ends: NO_SCREEN, env: { TERM: 'xterm-256color' } },
        { label: `${label}, resumed`, run: 'tab' as const, args: [...resumed, ...args], ends: NO_SCREEN, env: { TERM: 'xterm-256color' } },
      ]),
      { label: 'a review at an effort', run: 'background', args: built(codexReviewCommandLine(exe, { model: 'gpt-5.5', effort: 'high' }, process.platform, machine, VERSION)), ends: NO_PROMPT },
      { label: 'the analysis', run: 'background', args: built(codexCommandLine(exe, 'analysis', process.platform, machine, VERSION)), ends: NO_PROMPT },
      { label: 'the Insights run', run: 'background', args: built(codexCommandLine(exe, 'insights', process.platform, machine, VERSION)), ends: NO_PROMPT },
      { label: 'an agent run with an effort', run: 'background', args: built(codexAgentCommandLine(exe, { model: 'gpt-5.5', effort: 'high', sandbox: 'workspace-write', windowsSandbox: sandbox?.choice ?? null, version: VERSION }, process.platform, machine)), ends: NO_PROMPT },
    ]
    const CANNOT_BE: AllowedAppWarning[] = [
      { name: 'model_reasoning_effort', run: 'tab', from: '0.0.1', reason: WRONG, issue: 845 },
      { name: 'agents.enabled', run: 'background', from: '0.0.1', reason: WRONG, issue: 845 },
    ]
    const allowed = !PROVE_RED ? ALLOWED_APP_WARNINGS : codexVersionAtLeast(VERSION, '0.179.0') ? [] : [...ALLOWED_APP_WARNINGS, ...CANNOT_BE]
    const problems: string[] = []
    for (const line of lines) {
      const r = await runAsLaunch(line.args, { stdin: '', env: line.env, files: line.files })
      const said = stderrSaid(r.stderr, 1000)
      const exit = `exit ${r.exitCode}${r.timedOut ? ', timed out' : ''}`
      note(`launch line of ${line.label}: ${exit}${said ? `; stderr: ${said}` : '; nothing on stderr'}`)
      if (r.timedOut || !line.ends.test(`${r.stderr}\n${r.stdout}`)) problems.push(`${line.label}: did not end with ${line.ends} (${exit}): ${said}`)
      const passed = passedNames(line.args)
      const found = appWarnings(r.stderr, passed)
      for (const other of warningLines(r.stderr).filter((w) => !found.some((f) => f.line === w))) {
        note(`launch line of ${line.label}: a warning that names nothing of the app's: ${other.slice(0, 300)}`)
      }
      problems.push(...warningProblems({ version: VERSION, run: line.run, passed }, found, allowed).map((p) => `${line.label}: ${p}`))
      if (line.label === MENDED) problems.push(...warningLines(r.stderr).filter((w) => /model_reasoning_effort|approvals_reviewer/.test(w)).map((w) => `${line.label}: ${w.slice(0, 300)}`))
    }
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
  }, CASE_MS)

  // #879: which of the app's -c keys Codex warns about, that the same value in
  // the account's config.toml warns of nothing, and what flags the newest
  // releases have for them. Both lines end before a screen or a prompt, after
  // the warnings. Asserted from the version that warns: the file's values draw
  // no warning; the rest is recorded.
  it('#879: a value in config.toml draws no warning where the same -c key may; the flags there are', async () => {
    const keys: Array<[string, string, string]> = [
      ['model_reasoning_effort', 'high', 'model_reasoning_effort = "high"'],
      ['approvals_reviewer', 'user', 'approvals_reviewer = "user"'],
      ['web_search', 'disabled', 'web_search = "disabled"'],
      ['agents.enabled', 'false', '[agents]\nenabled = false'],
    ]
    const config = `${keys.slice(0, 3).map((k) => k[2]).join('\n')}\n${keys[3][2]}\n`
    const runs: Array<{ label: string; args: string[]; env?: Record<string, string> }> = [
      { label: 'a tab', args: [], env: { TERM: 'xterm-256color' } },
      { label: 'exec', args: ['exec', '--skip-git-repo-check', '-'] },
    ]
    const withKey = (args: readonly string[], k: [string, string, string]): string[] => (args[0] === 'exec' ? ['exec', '-c', `${k[0]}=${k[1]}`, ...args.slice(1)] : ['-c', `${k[0]}=${k[1]}`, ...args])
    for (const r of runs) {
      for (const k of keys) {
        const got = await runAsLaunch(withKey(r.args, k), { stdin: '', env: r.env })
        note(`#879 ${r.label} with -c ${k[0]}: ${JSON.stringify(warningLines(got.stderr))}`)
      }
      const file = await runAsLaunch(r.args, { stdin: '', env: r.env, files: { 'config.toml': config } })
      note(`#879 ${r.label} with all four in config.toml: ${JSON.stringify(warningLines(file.stderr))}; exit ${file.exitCode}`)
      const named = warningLines(file.stderr).filter((w) => keys.some((k) => w.includes(k[0])))
      if (codexVersionAtLeast(VERSION, CODEX_C_WARNING_FROM)) expect(named, PROVE_RED ? WRONG : `${r.label}: ${named.join('; ')}`).toEqual(PROVE_RED ? [WRONG] : [])
    }
    for (const sub of [[], ['resume'], ['exec']]) {
      const help = await runAsLaunch([...sub, '--help'])
      const lines = help.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => /--(effort|approvals-reviewer|web-search|service-tier|subagents|no-subagents|profile)\b/.test(l))
      note(`#879 codex ${[...sub, '--help'].join(' ')}: ${JSON.stringify(lines)}`)
    }
  }, CASE_MS)

  // CXSB Part 2 reading (reported, not asserted: the app gives no deny
  // profile): whether the deny profile's launch spelling loads here. The
  // app's own runner refuses this line (not one of its constant lines), so
  // it is run as a launch runs it: the program itself, or on Windows the
  // npm launcher through cmd.exe with the same constant line.
  it('reading: the deny profile\'s launch spelling, with `codex features list`', async () => {
    const profile = codexDenyProfileArgs({ name: 'aicc_0123abcd', extends: ':workspace', entries: [{ path: '~/.claude', access: 'deny' }, { path: '~/.claude.json', access: 'deny' }] })
    const args = [...profile, 'features', 'list']
    const refused = cliCommandLine(BIN, args, process.platform, codexShellEnv(process.env, process.platform), 'Codex')
    const comspec = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    const cmd = process.platform === 'win32'
      ? { file: comspec, args: ['/d', '/v:off', '/s', '/c', `""${BIN}" ${args.join(' ')}"`], verbatim: true, cwd: path.dirname(BIN) }
      : { file: BIN, args, verbatim: false, cwd: path.dirname(BIN) }
    const r = await withHome((home) => runCodexCli(cmd, { env: cliEnv(home), timeoutMs: RUN_MS }))
    note(`deny profile spelling (${profile.filter((a) => a !== '-c').join(' ')}): ${'refused' in refused ? 'the app\'s runner refuses it; ' : ''}run directly, exit ${r.exitCode}${r.exitCode === 0 ? '' : `: ${r.stderr.trim().slice(0, 300)}`}`)
    expect(typeof r.exitCode === 'number' || r.timedOut).toBe(true)
  }, CASE_MS)

  // CXSB Part 4 reading (reported): what `codex sandbox --help` offers, so a
  // later Remove action for an administrator sandbox names a command this
  // version has (the docs name only `codex sandbox setup --elevated`).
  it('reading: the subcommands of `codex sandbox --help`', async () => {
    const r = await run(['sandbox', '--help'])
    const subs = [...new Set((r.stdout.match(/^\s{2}([a-z][a-z-]+)\s{2,}/gm) ?? []).map((l) => l.trim()))]
    note(`codex sandbox --help: exit ${r.exitCode}; subcommands ${subs.join(', ') || 'none read'}; uninstall ${/\buninstall\b/.test(r.stdout) ? 'listed' : 'not listed'}; setup ${/\bsetup\b/.test(r.stdout) ? 'listed' : 'not listed'}`)
    expect(typeof r.exitCode === 'number' || r.timedOut).toBe(true)
  }, CASE_MS)

  // CXSB: this machine's MXC check through the app's own background path
  // (a fresh home and run folder, removed after; Codex's documented command,
  // then the deny run). Windows legs from 0.162.0; the reading is reported,
  // and asserted only to settle with the folders gone.
  it.skipIf(process.platform !== 'win32')('reading: the MXC check through the app\'s background path', async () => {
    if (!codexVersionAtLeast(VERSION, CODEX_MXC_MIN_VERSION)) { note(`MXC check: not asked below ${CODEX_MXC_MIN_VERSION}`); return }
    const t0 = Date.now()
    await askCodexMxcInBackground(BIN, VERSION)
    const reading = codexMxcReadingFor(BIN, VERSION)
    note(`MXC check on ${os.release()}: ${reading ? JSON.stringify(reading) : 'no reading'} (${Date.now() - t0} ms)`)
    expect(reading, 'the check records a reading').not.toBeNull()
    const left = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('ccc-mxc-check-'))
    expect(left, 'the check\'s folders are removed').toEqual([])
  }, CASE_MS)

  // CXSB fix round (review MINOR): the words the app reads Codex's Windows
  // sandbox by (its three screens, and from 0.162.0 its refusal to run a
  // command in MXC) are in this Codex's own program, the native one the npm
  // launcher starts, found as bin/codex.js finds it (its platform package's
  // vendor folder, else its own). No runner shows the screens, so this is
  // what goes red when Codex rewords one. Asserted on the Windows legs (the
  // screens are built for Windows only); reported elsewhere. Prove-red: a
  // word no Codex has.
  it('the sandbox words the app reads are in this Codex\'s own program', async () => {
    const found = codexNativeProgram()
    const words: string[] = [...CODEX_SANDBOX_SCREEN_WORDS.running, ...CODEX_SANDBOX_SCREEN_WORDS.failed, ...CODEX_SANDBOX_SCREEN_WORDS.menu]
    if (codexVersionAtLeast(VERSION, CODEX_MXC_MIN_VERSION)) words.push(...CODEX_MXC_FAILURE_WORDS)
    if (PROVE_RED) words.push('ccc-no-such-sandbox-words')
    const asserted = process.platform === 'win32' || PROVE_RED
    if ('missing' in found) {
      note(`sandbox words: the native program was not found (${found.missing})`)
      if (asserted) expect.fail(found.missing)
      return
    }
    const bytes = fs.readFileSync(found.file)
    const absent = words.filter((w) => bytes.indexOf(Buffer.from(w, 'utf8')) < 0)
    note(`sandbox words in ${path.basename(path.dirname(path.dirname(found.file)))}/${path.basename(found.file)} (${bytes.length} bytes): ${absent.length === 0 ? `all ${words.length} found` : `not found: ${absent.join(' | ')}`}${asserted ? '' : ' (reported)'}`)
    if (!asserted) return
    expect(absent, PROVE_RED ? `${WRONG}\n${absent.join('\n')}` : absent.join('\n')).toEqual([])
  }, CASE_MS)

  // Check 9 (the header says how).
  it("the sign-in guard: `codex login`'s own browser launch runs the app's BROWSER form (a program, one switch, the link last) where cli-env.ts says", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-conformance-browser-'))
    try {
      const recordFile = path.join(dir, 'record.json')
      const script = path.join(dir, 'rec.cjs')
      fs.writeFileSync(script, recorderSource(recordFile))
      const browser = recorderBrowserValue(process.execPath, script, process.platform)
      expect(browser, "the recorder cannot be written in the app's form on this runner").not.toBeNull()
      const cmd = cliCommandLine(BIN, ['login'], process.platform, codexShellEnv(process.env, process.platform), 'Codex')
      if ('refused' in cmd) throw new Error(`the app refuses to run login: ${cmd.refused}`)
      const stop = new AbortController()
      let seenAt = 0
      const watch = setInterval(() => {
        if (!seenAt && fs.existsSync(recordFile)) seenAt = Date.now()
        if (seenAt && Date.now() - seenAt >= 1_000) stop.abort()
      }, 250)
      let out: CodexRunResult
      try {
        out = await withHome((home) => runCodexCli(cmd, { env: { ...cliEnv(home), BROWSER: browser as string }, timeoutMs: 20_000, signal: stop.signal }))
      } finally {
        clearInterval(watch)
      }
      const record = fs.existsSync(recordFile) ? fs.readFileSync(recordFile, 'utf8') : null
      const v = browserLaunchVerdict(record)
      const expected = browserExpectation(CODEX_LOGIN_BROWSER_PROVEN, process.platform, PROVE_RED)
      note(`sign-in browser (${process.platform}): recorder called ${v.called}, ${v.args} argument(s), an https link ${v.https}; the CLI printed an https link ${printedHttpsLink(out.stdout + out.stderr)}; ${out.timedOut ? 'ended at the bound' : stop.signal.aborted ? 'ended once recorded' : `exit ${out.exitCode}`}; cli-env.ts says ${browserExpectation(CODEX_LOGIN_BROWSER_PROVEN, process.platform, false)}`)
      expect(v.https, `\`codex login\` runs the app's BROWSER form on ${process.platform}${PROVE_RED ? ` (${WRONG})` : ''}`).toBe(expected)
    } finally {
      try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
    }
  }, CASE_MS)

  it('help: every P3.1 capture made again, written to the run artifacts and compared with the normalised fixture as this OS reads it', async () => {
    const rows: string[] = []
    const mismatches: string[] = []
    for (const c of HELP_CAPTURES) {
      let home = ''
      const r = await run(c.args, (h) => { home = h })
      const raw = { exit: r.exitCode, stdout: r.stdout, stderr: r.stderr }
      fs.writeFileSync(path.join(OUT, 'help', `${c.name}.txt`), formatCapture(raw))
      const file = path.join(FIXTURES, VERSION, 'help', `${c.name}.txt`)
      if (!fs.existsSync(file)) { rows.push(`| ${c.name} | no fixture for ${VERSION} | | captured |`); continue }
      // The prove-red run drops the fixture's last non-empty stdout line.
      const text = PROVE_RED ? withoutLastStdoutLine(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file, 'utf8')
      // The run's own home and temporary folder as names (a Linux stderr line
      // names them), against the fixture as this OS reads it.
      const capture = withRunPaths(raw, { home, tmp: os.tmpdir() })
      const expected = expectedOnPlatform(text, process.platform, VERSION, c.name)
      const cmp = 'error' in expected
        ? { same: false, why: expected.error, onlyInRun: [] as string[], onlyInFixture: [] as string[] }
        : compareCapture(capture, expected.text)
      rows.push(`| ${c.name} | ${cmp.same ? 'same' : 'differs'} | ${'error' in expected ? '-' : expected.applied} | ${cmp.why ?? ''} |`)
      if (!cmp.same) {
        mismatches.push(`${c.name}: ${cmp.why}`)
        fs.writeFileSync(path.join(OUT, 'help', `${c.name}.diff.txt`), [
          `# ${c.name}: Codex ${VERSION} on ${OS_TAG} against tests/fixtures/codex/cli/${VERSION}/help/${c.name}.txt, with the differences reviewed for ${process.platform} applied`,
          `# ${cmp.why}`, '', '## only in this run', ...cmp.onlyInRun, '', '## only in the fixture', ...cmp.onlyInFixture, '',
        ].join('\n'))
      }
    }
    fs.writeFileSync(path.join(OUT, 'help-compare.md'), [`# Help against the P3.1 fixtures: Codex ${VERSION} on ${OS_TAG}`, '', '| Capture | Result | Reviewed differences applied | First difference |', '|---|---|---|---|', ...rows, ''].join('\n'))
    note(`help: ${HELP_CAPTURES.length} captured; ${mismatches.length} differ from the fixture${HELP_ASSERT ? '' : ' (reported, not asserted, until reviewed per OS)'}`)
    if (HELP_ASSERT) expect(mismatches, PROVE_RED ? WRONG : mismatches.join('\n')).toEqual([])
  }, CASE_MS)

  it('writes the run report (the artifact and the job summary)', () => {
    const text = [`## Codex ${VERSION} (${KIND}) on ${OS_TAG}`, '', ...report.map((l) => `- ${l}`), ''].join('\n')
    fs.writeFileSync(path.join(OUT, 'report.md'), text)
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text)
    expect(report.length).toBeGreaterThan(0)
  })
})

describe.skipIf(LIVE)('the real Codex CLI, no sign-in', () => {
  it.skip('no CLI given (CCC_CODEX_CONFORMANCE_BIN): this suite runs only in the CI codex-conformance job', () => { /* skipped */ })
})

// ── Fact F6 (2.1.3-beta.31, change 4; plan 3.5) ─────────
// What Codex's composer does with a written message, and whether the app's
// own prompt door (submitToCodexComposer with `paste`, the path an Announce
// and every prompt button take) sends one as ONE prompt with its line breaks
// kept. The CLI runs on a terminal of its own (node-pty, the bundled ConPTY on
// Windows when it is there, as the app chooses), its screen read by
// @xterm/headless through the app's own reader, in a fresh home, against
// probe P11's model stand-in on a loopback port (helper/probes/
// p11-model-stand-in.cjs): no sign-in, no key, no secret, no request off this
// runner. Each turn names its run ("p11 probe ann-...-1"), and the stand-in
// records the first 400 characters of the text that names it.
//
// Readings, recorded and not asserted (each one `[codex-conformance] F6 ...`
// line in the job's log and in f6.json): (a) a line feed inside ONE plain
// write; (b) a bracketed paste holding a line feed; (c) an emoji inside a
// bracketed paste. Asserted, the live proof of the door: a two-line text
// under 64 characters, one over 256 and one over 1,000 code points (Codex
// folds that into its paste placeholder) each arrive as one turn, its text
// exactly the text sent, both lines in it. CODEX177 round 4: and a one-line
// text, a plain write (the most common door use: a canvas note, an Ask
// Conductor question, a Watchdog retry), on every leg. The emoji through the
// door (d):
// sent with it on Linux and macOS; on Windows before Codex 0.175.0, whose
// composer drops it, sent without it, both lines whole, and the answer counts
// it (plan D24); from 0.175.0 on Windows too, with it (CODEX177). Prove-red (the dispatch input): the door's cases expect the text
// with its second line missing, so the job goes red with each case named.
// CODEX177 round 3, recorded and not asserted: (f) a plain write and (g) a
// bracketed paste, each with Enter at the first read that shows it, read
// against Codex's paste-burst Enter window.
const F6_COLS = 120
const F6_ROWS = 36
const F6_READY_MS = 120_000
const F6_TURN_MS = 30_000
const F6_CASE_MS = 120_000
const LF = String.fromCharCode(10)
const PARTY = String.fromCodePoint(0x1f389)
/** CODEX177 (2.1.3-beta.37): from Codex 0.175.0 the Windows composer keeps a
 *  character outside the BMP from a paste, as Linux and macOS do. That
 *  version moved Codex's crossterm fork (openai-oss-forks/crossterm) from
 *  37ca4a2 to dba8a0c, which pairs a surrogate's two key presses ("Preserve
 *  non-BMP characters pasted into Windows Terminal", #28) and decodes a
 *  bracketed paste carried by Win32 key reports (#26, for openai/codex PR
 *  65367 "Enable bracketed paste in the Windows TUI"). The rc leg of CI run
 *  49068583569 read case d on 0.177.1 with the emoji kept; the minimum and
 *  pinned legs (0.153.4, 0.155.1) still drop it. */
const WINDOWS_KEEPS_ASTRAL_FROM = '0.175.0'
type F6Event = { ev: string; id?: number; kind?: string; run?: string | null; text?: string | null }
type F6StandIn = { listen(): Promise<number>; close(): Promise<void> }
const { createModelStandIn } = createRequire(__filename)('../../helper/probes/p11-model-stand-in.cjs') as { createModelStandIn: (o: { onEvent: (e: F6Event) => void }) => F6StandIn }

/** The ConPTY a Windows PTY runs under: the bundled one when its files sit
 *  beside node-pty's native module (src/main/bundled-conpty.ts chooses it so
 *  for the app), else the one built into Windows. */
function f6PtyOptions(): { id: string; options: Record<string, unknown> } {
  if (process.platform !== 'win32') return { id: 'pty', options: {} }
  const ptyDir = path.dirname(createRequire(__filename).resolve('node-pty/package.json'))
  for (const d of ['build/Release', 'build/Debug', `prebuilds/${process.platform}-${process.arch}`]) {
    const dir = path.join(ptyDir, d)
    if (fs.existsSync(path.join(dir, 'conpty.node')) && ['conpty.dll', 'OpenConsole.exe'].every((f) => fs.existsSync(path.join(dir, 'conpty', f)))) {
      return { id: 'bundled', options: { useConpty: true, useConptyDll: true } }
    }
  }
  return { id: 'system', options: { useConpty: true } }
}

// SLSH44 (2.1.3-beta.44): the door shown the real CLI's screen late, as on a
// busy computer: no load, and no wait added to the app.
type SeenScreen = { lines: ScreenLine[] | null; title: string | null }
const seenNow = (deps: ComposerSubmitDeps): SeenScreen => ({ lines: deps.readScreen(), title: deps.readTitle?.() ?? null })
/** Every read is `ms` old: each keeps the screen as it is then, and the door is shown the newest one kept at least
 *  `ms` before (the screen of the call's start until there is one). */
function readsLate(deps: ComposerSubmitDeps, ms: number): ComposerSubmitDeps {
  const kept: Array<SeenScreen & { at: number }> = []
  let shown = seenNow(deps)
  return {
    ...deps,
    // The door reads the title, then the screen.
    readTitle: () => {
      kept.push({ ...seenNow(deps), at: Date.now() })
      while (kept.length > 0 && kept[0].at <= Date.now() - ms) shown = kept.shift()!
      return shown.title
    },
    readScreen: () => shown.lines,
  }
}
/** Nothing new is read for `ms` from the door's first write: the screen stays as it was just before it. */
function readsHeldBack(deps: ComposerSubmitDeps, ms: number): ComposerSubmitDeps {
  let until = 0
  let held: SeenScreen | null = null
  const shown = (): SeenScreen => (held !== null && Date.now() < until ? held : seenNow(deps))
  return {
    ...deps,
    readTitle: () => shown().title,
    readScreen: () => shown().lines,
    write: (d) => {
      if (held === null) { held = seenNow(deps); until = Date.now() + ms }
      deps.write(d)
    },
  }
}

describe.skipIf(!LIVE)(`fact F6: a written message in Codex's composer (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  const events: F6Event[] = []
  const readings: Array<Record<string, unknown>> = []
  let standIn: F6StandIn | null = null
  let term: Terminal | null = null
  let child: IPty | null = null
  let exited: number | null = null
  let title: string | null = null
  /** The title as the app reads it for a wait (a spinner frame left standing is no turn): a clock for each start. */
  let titles = createCodexTitleWatch()
  let base = ''
  let started = false
  let startedOn = ''
  /** The words this block's Codex starts with: a tab's leading flags, and the daemon entry. */
  let f6Args: string[] = []
  /** TYPE44: told once each chunk of output has been drawn, while a door's call is watched. */
  let onScreen: (() => void) | null = null

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
  const settled = () => new Promise<boolean>((r) => { if (!term) { r(false); return } term.write('', () => r(true)) })
  const screen = (): ScreenLine[] => (term ? readXtermScreen(term) : [])
  const rowsShown = (): string[] => screen().map((l) => l.text).filter((t) => t.trim() !== '').slice(-12)
  /** A case's message when the start gave no composer: how its terminal stands comes first (#870). */
  const notReady = (): string => `${howItStands(child)}: Codex did not reach its ready composer`
  const write = (data: string) => { child?.write(data) }
  const footerModels = codexFooterModels(['gpt-5.5', 'GPT-5.5'], { unlisted: true })
  const turnOf = (run: string) => events.find((e) => e.ev === 'request' && e.kind === 'turn' && e.run === run) ?? null
  const record = (r: Record<string, unknown>) => { readings.push(r); note(`F6 ${JSON.stringify(r)}`) }

  async function until<T>(pred: () => T | null | false, ms: number): Promise<T | null> {
    const end = Date.now() + ms
    for (;;) {
      const v = pred()
      if (v) return v
      if (exited !== null || Date.now() >= end) return null
      await sleep(100)
    }
  }
  /** Ready and empty on two reads 300 ms apart, as the door reads it. */
  async function readyEmpty(ms: number): Promise<boolean> {
    const end = Date.now() + ms
    while (Date.now() < end && exited === null) {
      await settled()
      const r = readCodexScreen(screen(), null, { title: titles.read(title) })
      if (r.screen === 'ready' && r.text === '') {
        await sleep(300)
        await settled()
        const again = readCodexScreen(screen(), null, { title: titles.read(title) })
        if (again.screen === 'ready' && again.text === '') return true
      }
      await sleep(250)
    }
    return false
  }
  /** Back to a ready, empty composer: the turn left to end, then Ctrl+U for anything left in the composer. */
  /** An empty composer for the next case: Ctrl+U clears the line the
   *  cursor is on, so a draft of several lines goes a line at a time. */
  async function clean(): Promise<void> {
    if (await readyEmpty(8_000)) return
    for (let i = 0; i < 6; i++) {
      write(TAKE_BACK_KEY)
      if (await readyEmpty(2_500)) return
      write(TAKE_BACK_JOIN_KEY)
    }
    await readyEmpty(15_000)
  }
  /** A turn for `run` and what the stand-in read of it, then the reply let finish. */
  async function turnText(run: string, ms = F6_TURN_MS): Promise<string | null> {
    const t = await until(() => turnOf(run), ms)
    if (!t) return null
    await until(() => events.find((e) => e.ev === 'reply-done' && e.id === t.id) ?? null, 10_000)
    return t.text ?? ''
  }

  beforeAll(async () => {
    // The real path: on macOS the temp folder is under /var, a link to
    // /private/var, and 0.157.1 asks to trust a folder the config names by
    // the other spelling (the first run's macOS leg).
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-f6-')))
    const dirs: Record<string, string> = {}
    for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
    standIn = createModelStandIn({ onEvent: (e) => { events.push(e) } })
    const port = await standIn.listen()
    if (/'/.test(dirs.work)) throw new Error('the work folder holds a quote')
    fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
      'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false', '',
      // The offer of a newer model is marked as seen: it can come up after the composer is ready (CI run 51346224860).
      '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
      '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
      'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      `[projects.'${dirs.work}']`, 'trust_level = "trusted"', '',
      // ADR-068: the account's own key binding.
      '[tui.keymap.global]', 'copy = "f12"', '',
    ].join('\n'))
    // The start is on a file the app's own merge wrote. The user's file binds
    // the same key to something else, which the account's own bindings keep
    // out whole (both in one file is a conflict Codex refuses at its start),
    // and holds one setting that is brought.
    dirs.own = path.join(base, 'own')
    fs.mkdirSync(dirs.own, { recursive: true })
    fs.writeFileSync(path.join(dirs.own, 'config.toml'), 'project_doc_max_bytes = 65536\n[tui.keymap.global]\ntoggle_raw_output = "f12"\n')
    bringAccountSettings(CODEX_SETTINGS, dirs.own, dirs.codex, [])
    startedOn = fs.readFileSync(path.join(dirs.codex, 'config.toml'), 'utf8')
    const keep = process.platform === 'win32'
      ? ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
      : ['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE']
    const env: Record<string, string> = {}
    for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
    Object.assign(env, {
      HOME: dirs.home, USERPROFILE: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata, CODEX_HOME: dirs.codex,
      TEMP: dirs.tmp, TMP: dirs.tmp, P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key', ...NO_GIT_ASK,
    })
    if (process.platform !== 'win32') Object.assign(env, { TMPDIR: dirs.tmp, TERM: 'xterm-256color', XDG_CONFIG_HOME: path.join(dirs.home, '.config') })
    // A tab's own leading flags at a medium effort, the Windows sandbox the
    // app gives on Windows (without it an explicit sandbox can open Codex's own
    // sandbox screen), then embedded, as the app's launch runs it: no shared
    // background server (session-flags.ts). From 0.179.0 the effort and the
    // reviewer draw the warning the first case reads (#845).
    const sandbox = process.platform === 'win32' ? { choice: 'unelevated' as const } : null
    const args = [...codexLeadingFlags({ reasoningEffort: 'medium', permissionsPreset: 'standard' }, sandbox), '-c', 'features.daemon_auto_start=false']
    f6Args = args
    // On Windows the install's launcher script, run by this Node (node-pty
    // starts a program, not a .cmd); elsewhere the CLI's own entry.
    const file = process.platform === 'win32' ? process.execPath : BIN
    const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : args
    const mode = f6PtyOptions()
    // As the app's own screen for a pane (session-screen.ts): no scrollback, xterm's default Unicode widths.
    term = new Terminal({ cols: F6_COLS, rows: F6_ROWS, allowProposedApi: true, scrollback: 0 })
    term.onTitleChange((t) => { title = t })
    term.onData((d) => { child?.write(d) })
    child = startTerminal(spawnPty, file, argv, { name: 'xterm-256color', cols: F6_COLS, rows: F6_ROWS, cwd: dirs.work, env, ...mode.options })
    titles = createCodexTitleWatch()
    child.onData((d) => { term?.write(d, () => onScreen?.()); titles.feed(d) })
    child.onExit(({ exitCode }) => { exited = exitCode })
    note(`F6 setup: ${mode.id} ConPTY on ${OS_TAG}; ${F6_COLS}x${F6_ROWS}; model stand-in on 127.0.0.1:${port}`)
    // The screens Codex may show before its composer (probe P11's rules).
    const end = Date.now() + F6_READY_MS
    const answered = new Map<string, number>()
    while (Date.now() < end && exited === null) {
      await sleep(300)
      await settled()
      const text = screen().map((l) => l.text).join('\n')
      const answer = (label: string, keys: string) => {
        const n = answered.get(label) ?? 0
        if (n >= 3) return false
        answered.set(label, n + 1)
        write(keys)
        return true
      }
      if (/Use existing model/i.test(text)) { if (answer('offer', /^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B')) { await sleep(1200); continue } }
      if (/trust the contents|allow Codex to work in this folder|Do you trust|Trust this folder/i.test(text)) { if (answer('trust', '\r')) { await sleep(1200); continue } }
      if (/[Pp]ress [Ee]nter to continue/.test(text)) { if (answer('enter', '\r')) { await sleep(1200); continue } }
      if (await readyEmpty(1_000)) { started = true; break }
    }
    note(`F6 start: ${started ? 'the composer is ready' : `${howItStands(child)}: no ready composer`}; bracketed paste mode ${term.modes.bracketedPasteMode ? 'on' : 'off'}; answered ${JSON.stringify(Object.fromEntries(answered))}`)
    if (!started) note(`F6 screen: ${JSON.stringify(rowsShown())}`)
  }, F6_READY_MS + 30_000)

  afterAll(async () => {
    try { child?.kill() } catch { /* ended */ }
    await standIn?.close().catch(() => undefined)
    try { term?.dispose() } catch { /* gone */ }
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, 'f6.json'), JSON.stringify({ version: VERSION, kind: KIND, os: OS_TAG, readings }, null, 2))
      if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`## F6: Codex ${VERSION} (${KIND}) on ${OS_TAG}`, '', ...readings.map((r) => `- ${JSON.stringify(r)}`), ''].join('\n'))
    }
    try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
  }, 30_000)

  /** One raw reading: `data` as one write, the composer read after it, then Enter if no turn began. */
  async function rawReading(name: string, run: string, data: string, want: string): Promise<void> {
    expect(started, notReady()).toBe(true)
    await clean()
    write(data)
    await sleep(2_000)
    await settled()
    const before = turnOf(run) !== null
    const draft = codexComposerDraft(screen(), null)
    const rows = rowsShown()
    // Enter only on a composer that is not running a turn: a write that
    // already submitted a line leaves Codex busy, and an Enter then would
    // queue what is left as a turn of its own.
    const busy = readCodexScreen(screen(), null, { title }).screen === 'busy'
    if (!before && !busy) write('\r')
    const got = await turnText(run)
    record({
      case: name, submittedByTheWriteAlone: before, busyAfterTheWrite: busy, composerDraft: draft, composerRows: rows,
      turn: got === null ? 'none' : { text: got, bothLines: got === want, lineFeeds: got.split(LF).length - 1, emojiKept: got.includes(PARTY) },
    })
    await clean()
  }

  /** The count Codex draws at the right of the row under the footer, or null. */
  const countShown = (): number | null => {
    for (const row of rowsShown().slice(-3)) {
      const m = /(?:^| )\u26a0 (\d{1,4}) (?:warnings? \u00b7 f2 to view|\u00b7 f2)\s*$/.exec(row)
      if (m) return Number(m[1])
    }
    return null
  }
  /** The warnings panel F2 opens: which one of how many, and its words. */
  const panelShown = (): { at: number; of: number; text: string } | null => {
    const rows = screen().map((l) => l.text.trim())
    const head = rows.findIndex((t) => /^Warnings \u00b7 \d+ of \d+ \u00b7 /.test(t))
    if (head < 0) return null
    const end = rows.findIndex((t, i) => i > head && t.startsWith('k keep'))
    if (end < 0) return null
    const [, at, of] = /^Warnings \u00b7 (\d+) of (\d+) /.exec(rows[head])!
    return { at: Number(at), of: Number(of), text: rows.slice(head + 1, end).filter(Boolean).join(' ') }
  }

  // 2.1.3-beta.42 (#845): a tab with an effort opens, on 0.179.0 and later,
  // with Codex's warning count under its prompt. This is what the user sees,
  // read on a real Codex: the count, the words F2 shows for each warning
  // (judged by the same reviewed list), and the count still there, at 120 and
  // at 50 columns, after each was kept with k (never Escape, which dismisses
  // the warnings read and takes the count away). Below 0.179.0 whatever is
  // shown is recorded and must name nothing of the app's. Prove-red: a count
  // is expected on every version, and Escape takes the place of the last k.
  it('a tab\'s launch line on screen: the warning count, what F2 says of it, and the same count at 50 columns (#845)', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const counted = codexVersionAtLeast(VERSION, '0.179.0') || PROVE_RED
    const passed = passedNames(f6Args)
    const problems: string[] = []
    const check = (where: string, count: number | null) => {
      const shown = countShown()
      if (shown !== count) problems.push(`${where}: the count is ${shown ?? 'gone'}, expected ${count ?? 'none'}`)
      const r = readCodexScreen(screen(), footerModels, { title: titles.read(title) })
      if (r.screen !== 'ready' || r.text !== '') problems.push(`${where}: the composer reads ${r.screen}`)
      const foot = codexFooterReading(screen(), footerModels)
      if (!foot || !/gpt-5\.5/i.test(foot.model ?? '') || foot.level !== 'medium') problems.push(`${where}: the footer reads ${JSON.stringify(foot)}`)
    }
    const count = await until(countShown, counted ? 10_000 : 2_000)
    if (count === null && counted) problems.push(`no warning count under the footer on ${VERSION}: ${JSON.stringify(rowsShown())}`)
    check('at 120 columns', count)
    const read: string[] = []
    if (count === null) read.push(...rowsShown())
    else {
      write('\u001bOQ') // F2
      let page = await until(panelShown, 10_000)
      if (!page) problems.push(`F2 opened no panel: ${JSON.stringify(rowsShown())}`)
      while (page && read.length < 5) {
        read.push(page.text)
        const was = page.at
        write(PROVE_RED && page.at >= page.of ? '\u001b' : 'k')
        await until(() => { const next = panelShown(); return next === null || next.at > was }, 10_000)
        await settled()
        page = panelShown()
        if (page && page.at <= was) { problems.push(`k left the panel on warning ${was}`); break }
      }
      if (read.length !== count) problems.push(`the count says ${count}, and ${read.length} warnings were read`)
    }
    // Each page of the panel is a warning; with no count there is no panel, and the rows of the screen are read as they are.
    const said = count === null ? { found: appWarnings(read.join('\n'), passed), problems: [] } : panelWarnings(read, passed)
    problems.push(...said.problems, ...warningProblems({ version: VERSION, run: 'tab', passed }, said.found))
    let narrow: string[] = []
    if (count !== null) {
      await readyEmpty(10_000)
      check('after the warnings were read', count)
      const resize = async (cols: number) => {
        term!.resize(cols, F6_ROWS)
        child!.resize(cols, F6_ROWS)
        await sleep(1_500)
        await readyEmpty(15_000)
      }
      try {
        await resize(50)
        narrow = rowsShown()
        check('at 50 columns', count)
      } finally {
        await resize(F6_COLS)
      }
      check('back at 120 columns', count)
    }
    record({ case: 'a tab\'s launch line: the warnings', count, warnings: count === null ? [] : read.map((w) => w.slice(0, 300)), narrow, problems })
    expect(problems, PROVE_RED ? `${WRONG}\n${problems.join('\n')}` : problems.join('\n')).toEqual([])
    await clean()
  }, F6_CASE_MS)

  it('reading (a): a line feed inside ONE plain write', async () => {
    const text = `p11 probe ann-plain-lf-1 first line${LF}second line`
    await rawReading('a: LF in one plain write', 'ann-plain-lf-1', text, text)
  }, F6_CASE_MS)

  it('reading (b): a bracketed paste holding a line feed', async () => {
    const text = `p11 probe ann-paste-lf-1 first line${LF}second line`
    await rawReading('b: LF in a bracketed paste', 'ann-paste-lf-1', `${PASTE_START}${text}${PASTE_END}`, text)
  }, F6_CASE_MS)

  it('reading (c): an emoji inside a bracketed paste', async () => {
    const text = `p11 probe ann-paste-emoji-1 party ${PARTY} done`
    await rawReading('c: emoji in a bracketed paste', 'ann-paste-emoji-1', `${PASTE_START}${text}${PASTE_END}`, text)
  }, F6_CASE_MS)

  /** TYPE44: the screen's rows as a watched call keeps them. */
  const keptRows = (): string[] => screen().map((l) => l.text).filter((t) => t.trim() !== '').slice(-14)
  /** The screens kept of one watched call: the first ones and the latest. */
  const SCREENS_KEPT = 60
  /** TYPE44: one call of a door of the app, and, where its answer is not sent, what it did: the rows just before its
   *  first write, each different screen drawn after it with the time since that write, the writes, the door's own
   *  lines, and at the answer the rows, the draft and box text the app reads, whether it reads a list and the window
   *  title. All read at the answer, before anything waits for the turn; no wait is added and nothing is tried twice. */
  async function watched<T>(what: string, sent: (r: T) => boolean, call: (deps: ComposerSubmitDeps) => Promise<T>): Promise<T> {
    const deps = doorDeps()
    const began = Date.now()
    let wroteAt: number | null = null
    let rowsBefore: string[] = []
    let last = ''
    const screens: Array<{ ms: number; rows: string[] }> = []
    const writes: Array<{ ms: number; data: string }> = []
    const lines: string[] = []
    onScreen = () => {
      if (wroteAt === null) return
      const rows = keptRows()
      const seen = rows.join(LF)
      if (seen === last) return
      last = seen
      screens.push({ ms: Date.now() - wroteAt, rows })
      if (screens.length > SCREENS_KEPT) screens.splice(SCREENS_KEPT / 2, 1)
    }
    try {
      const result = await call({
        ...deps,
        write: (d) => {
          if (wroteAt === null) { rowsBefore = keptRows(); last = rowsBefore.join(LF); wroteAt = Date.now() }
          writes.push({ ms: Date.now() - wroteAt, data: d.slice(0, 200) })
          deps.write(d)
        },
        log: (msg, tag) => { lines.push(msg); deps.log?.(msg, tag) },
      })
      if (!sent(result)) {
        const at = screen()
        record({
          case: `not sent: ${what}`, result, msToWrite: wroteAt === null ? null : wroteAt - began, msToAnswer: wroteAt === null ? null : Date.now() - wroteAt,
          writes, rowsBefore, screens, rows: keptRows(), draft: codexComposerDraft(at, null), box: codexPromptBoxText(at, null),
          list: codexListShown(at, null), title, log: lines,
        })
      }
      return result
    } finally { onScreen = null }
  }

  /** The app's own prompt door into this Codex: submitToCodexComposer with `paste`. */
  const door = (text: string): Promise<ComposerSubmitResult> => watched<ComposerSubmitResult>('the prompt door', (r) => r.delivered, (deps) => submitToCodexComposer(text, deps, { readyWaitMs: 20_000, paste: true }))
  function doorDeps(): ComposerSubmitDeps {
    return {
      readScreen: () => screen(),
      readTitle: () => title,
      settle: settled,
      size: () => ({ cols: F6_COLS, rows: F6_ROWS }),
      write: (d) => write(d),
      live: () => exited === null,
      now: () => Date.now(),
      sleep,
      // CODEX177 round 3: the door's own lines, in the job's log.
      log: (msg) => note(`F6 door: ${msg}`),
    }
  }
  /** A prompt button's Send, through the package's own member, which hands a command line to the composer as one.
   *  `typed`: told each of its writes. */
  const button = (text: string, typed: string[] = []) => watched('a prompt button', (r: PromptButtonResult) => r.outcome === 'sent', (deps) => codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, { ...deps, write: (d) => { typed.push(d); deps.write(d) } }, o) })
    .prompt('f6', text, { readyWaitMs: 20_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never))

  it('the start was on a file the app merged (ADR-068): the user\'s key binding left out whole, its other setting brought', () => {
    expect(startedOn).toContain('project_doc_max_bytes = 65536')
    expect(startedOn).toContain(CODEX_SETTINGS_MARK)
    expect(startedOn).not.toContain('toggle_raw_output')
    expect(started, notReady()).toBe(true)
  })

  it.each([
    ['a two-line text under 64 characters', 'ann-door-short-1', (run: string) => `p11 probe ${run}${LF}second line`],
    ['a two-line text over 256 characters', 'ann-door-long-1', (run: string) => `p11 probe ${run} ${'the first line of a longer announcement '.repeat(4).trim()}${LF}${'and its second line, kept as its own line '.repeat(3).trim()}`],
  ])('the app\'s prompt door sends %s as one prompt, both lines kept', async (_name, run, make) => {
    expect(started, notReady()).toBe(true)
    await clean()
    const text = make(run)
    if (run === 'ann-door-short-1') expect(text.length).toBeLessThan(64)
    else expect(text.length).toBeGreaterThan(256)
    const result = await door(text)
    const got = await turnText(run)
    record({ case: `door: ${_name}`, length: text.length, result, turn: got })
    expect(result).toEqual({ delivered: true })
    expect(got, PROVE_RED ? WRONG : 'the turn carries the text exactly, both lines').toBe(PROVE_RED ? text.split(LF)[0] : text)
    await clean()
  }, F6_CASE_MS)

  it('the app\'s prompt door sends a one-line text (a plain write: a canvas note, an Ask Conductor question, a Watchdog retry) as one prompt, delivered with its turn', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const run = 'ann-door-plain-1'
    const text = `p11 probe ${run} a one-line note, sent as one plain write`
    expect(needsBracketedPaste(text), 'a text with no line break, tab or astral character goes as one plain write').toBe(false)
    const result = await door(text)
    const got = await turnText(run)
    record({ case: 'door: a one-line text (a plain write)', length: text.length, result, turn: got })
    expect(result).toEqual({ delivered: true })
    expect(got, PROVE_RED ? WRONG : 'the turn carries the text exactly').toBe(PROVE_RED ? WRONG : text)
    await clean()
  }, F6_CASE_MS)

  // #907: Codex draws such a text as its paste placeholder or, taken in too slowly to be one paste, whole; either is
  // the text shown, with no wait added here.
  it('the app\'s prompt door sends a two-line text over 1,000 code points as one prompt, drawn as the paste placeholder or whole', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const run = 'ann-door-folded-1'
    const head = `p11 probe ${run} ${'a long first line '.repeat(10).trim()}`
    const text = `${head}${LF}${'x'.repeat(1_100)}`
    expect([...text].length).toBeGreaterThan(1_000)
    const result = await door(text)
    const got = await turnText(run)
    record({ case: 'door: a two-line text over 1,000 code points', codePoints: [...text].length, result, turnStart: got === null ? null : got.slice(0, 200) })
    expect(result).toEqual({ delivered: true })
    // The stand-in keeps a turn's first 400 characters: the first line, its line feed and the second line's start.
    expect(got, PROVE_RED ? WRONG : 'the turn starts with the first line, its line feed and the second line').toBe(PROVE_RED ? head : text.slice(0, 400))
    await clean()
  }, F6_CASE_MS)

  it('the app\'s prompt door sends a two-line text holding an emoji as one prompt: with it where the composer keeps it, without it on Windows before 0.175.0, counted (plan D24)', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const run = 'ann-door-emoji-1'
    const text = `p11 probe ${run} party ${PARTY} done${LF}second line`
    const result = await door(text)
    const got = await turnText(run)
    await settled()
    const composerAfter = codexComposerDraft(screen(), null)
    record({ case: 'd: emoji through the door', result, turn: got, emojiKept: got === null ? null : got.includes(PARTY), composerAfter })
    if (process.platform === 'win32' && !codexVersionAtLeast(VERSION, WINDOWS_KEEPS_ASTRAL_FROM)) {
      expect(result).toEqual({ delivered: true, leftOut: 1 })
      expect(got, PROVE_RED ? WRONG : 'the turn carries the text less its emoji, both lines').toBe(PROVE_RED ? WRONG : codexPromptKeeps(text).text)
    } else {
      expect(result).toEqual({ delivered: true })
      expect(got, PROVE_RED ? WRONG : 'the turn carries the text, its emoji kept').toBe(PROVE_RED ? WRONG : text)
    }
    await clean()
  }, F6_CASE_MS)

  it('a prompt button sends one of Codex\'s own commands: confirmed under its list of commands, and it runs with no turn', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const turns = () => events.filter((e) => e.ev === 'request' && e.kind === 'turn').length
    const before = turns()
    const result = await button('/status')
    await sleep(1_500)
    await settled()
    record({ case: 'door: a command of Codex\'s own from a prompt button', result, turnsMade: turns() - before, rows: rowsShown() })
    expect(result).toEqual({ outcome: PROVE_RED ? WRONG : 'sent' })
    expect(turns() - before, '/status is Codex\'s own: no request to the model').toBe(0)
    // From 0.180.0 /status opens a panel of its own over the composer: the app reads it as a list, and Esc closes it.
    if (codexVersionAtLeast(VERSION, '0.180.0')) {
      expect(codexListShown(screen()), PROVE_RED ? WRONG : 'the panel is read as a list').toBe(PROVE_RED ? WRONG : true)
      write('\x1b')
      expect(await readyEmpty(15_000), 'the composer again').toBe(true)
    }
    await clean()
  }, F6_CASE_MS)

  it('a prompt button sends a text that starts with a path as text: one turn with all of it', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const run = 'ann-door-path-1'
    const text = `/p11/notes p11 probe ${run} a folder's path, not a command`
    const result = await button(text)
    const got = await turnText(run)
    record({ case: 'door: a text that starts with a path, from a prompt button', result, turn: got })
    expect(result).toEqual({ outcome: 'sent' })
    expect(got, PROVE_RED ? WRONG : 'the turn carries the text exactly').toBe(PROVE_RED ? WRONG : text)
    await clean()
  }, F6_CASE_MS)

  // SLSH44: a text goes once and whole, or is said not sent, and either way nothing is left at the prompt. The last
  // case reads nothing new for longer than the wait for the "/", so the take-back of an unseen "/" is what runs.
  it.each<[string, string, (run: string) => string, (deps: ComposerSubmitDeps) => ComposerSubmitDeps]>([
    ['a button\'s text read 900 ms late', 'ann-late-text-1', (run) => `p11 probe ${run} carry on please`, (deps) => readsLate(deps, 900)],
    ['a text that starts with a path read 900 ms late', 'ann-late-path-1', (run) => `/p11/notes p11 probe ${run} a folder, not a command`, (deps) => readsLate(deps, 900)],
    ['a text that starts with a path, its "/" not seen in time', 'ann-late-slash-1', (run) => `/p11/notes p11 probe ${run} a folder, not a command`, (deps) => readsHeldBack(deps, SUBMIT_EXACT_CONFIRM_MS + 1_000)],
  ])('%s goes once and whole or is said not sent, and the composer is empty after it', async (name, run, make, late) => {
    expect(started, notReady()).toBe(true)
    await clean()
    const text = make(run)
    const result = await watched('a prompt button read late', (r: PromptButtonResult) => r.outcome === 'sent', (deps) => codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, late(deps), o) })
      .prompt('f6', text, { readyWaitMs: 20_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never))
    const empty = await readyEmpty(15_000)
    const got = await turnText(run, result.outcome === 'sent' ? F6_TURN_MS : 5_000)
    const turns = events.filter((e) => e.ev === 'request' && e.kind === 'turn' && e.run === run).length
    record({ case: `door: ${name}`, result, turn: got, turns, empty, ...(empty ? {} : { rows: rowsShown() }) })
    expect(empty, PROVE_RED ? WRONG : 'nothing is left at the prompt').toBe(PROVE_RED ? WRONG : true)
    expect({ got, turns }).toEqual(result.outcome === 'sent' ? { got: text, turns: 1 } : { got: null, turns: 0 })
    await clean()
  }, F6_CASE_MS)

  it('reading (e): the take-back\'s keys (one write of Ctrl+U, two for each line less one) clear a three-line paste', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const run = 'ann-takeback-1'
    const text = `p11 probe ${run} one${LF}two${LF}three`
    write(`${PASTE_START}${text}${PASTE_END}`)
    await sleep(2_000)
    await settled()
    const drafts: Array<string | null> = [codexComposerDraft(screen(), null)]
    // As composer-submit.ts takes a paste of three lines back (SLSH44).
    write(TAKE_BACK_KEY.repeat(5))
    await sleep(1_000)
    await settled()
    drafts.push(codexComposerDraft(screen(), null))
    const got = await turnText(run, 3_000)
    record({ case: 'e: take-back keys on three lines', drafts, turn: got })
    expect(drafts[0]).toBe(text.replace(/\s+/g, ''))
    expect(drafts[drafts.length - 1], PROVE_RED ? WRONG : 'the composer is empty').toBe(PROVE_RED ? WRONG : '')
    expect(got).toBeNull()
    await clean()
  }, F6_CASE_MS)

  /** CODEX177 round 3 (2.1.3-beta.37): Codex's paste-burst Enter window
   *  (codex-rs/tui/src/bottom_pane/paste_burst.rs at rust-v0.177.1:
   *  PASTE_ENTER_SUPPRESS_WINDOW, 120 ms after a burst's last key; since
   *  openai/codex PR 63785, in 0.174.0, it outlives the burst's draw). One
   *  write, then Enter at the first read that shows the whole text (read
   *  every 10 ms), and where it went: a turn, or the text left in the
   *  composer. Recorded, not asserted: the measured side of the door's Enter
   *  wait (composer-submit.ts, SUBMIT_ENTER_AFTER_SHOWN_MS). */
  async function enterAtOnce(name: string, run: string, data: string, text: string): Promise<void> {
    expect(started, notReady()).toBe(true)
    await clean()
    const wroteAt = Date.now()
    write(data)
    let shownAt: number | null = null
    while (Date.now() - wroteAt < 5_000 && exited === null) {
      await settled()
      if (codexTextTyped(screen(), text, null, title)) { shownAt = Date.now(); break }
      await sleep(10)
    }
    if (shownAt !== null) write('\r')
    const got = await turnText(run, 10_000)
    await settled()
    record({ case: name, shownAfterMs: shownAt === null ? null : shownAt - wroteAt, turn: got, composerAfter: codexComposerDraft(screen(), null) })
    await clean()
  }

  it('reading (f): a plain one-line write (keys on every system), Enter at the first read that shows it', async () => {
    const text = 'p11 probe ann-enter-plain-1 one line'
    await enterAtOnce('f: plain write, Enter at once', 'ann-enter-plain-1', text, text)
  }, F6_CASE_MS)

  it('reading (g): a bracketed paste (keys on Windows without framed paste), Enter at the first read that shows it', async () => {
    const text = `p11 probe ann-enter-paste-1 first line${LF}second line`
    await enterAtOnce('g: bracketed paste, Enter at once', 'ann-enter-paste-1', `${PASTE_START}${text}${PASTE_END}`, text)
  }, F6_CASE_MS)

  // Check 10 (2.1.3-beta.38, lane PICKM38; ADR-053): the strip's Model and
  // Effort lines on the real composer, typed as a command is: the line, then,
  // 300 ms later and only while the composer shows exactly it, Enter. Last
  // in this block: it changes the run's model.
  //
  // What is asserted is Codex's own answer, its history row "Model changed
  // to <model> <level>" (recorded on rc 0.164.0 and 0.177.4: "for this
  // session only"), and, where the footer reads after the line, that the
  // app's own door (codexCommandTyped, which presses Enter in the app)
  // confirmed the line it typed: the recordings of rc 0.164.0 and 0.177.4
  // hold that on every leg whose footer reads (12 lines, 7 of them read). The
  // footer and the door's reading are otherwise recorded, not asserted: by
  // this point the run's footer carries the thread's name from an earlier case
  // and wraps over more rows on the Windows and macOS legs. Until
  // 2.1.3-beta.42 the reader gave no reading for a wrapped footer (rc 0.177.4:
  // footer null there, the change made); since then it reads one from its
  // first row, so the door is asserted on those legs too. A wrap the reader
  // does not read is still a known issue of app-knowledge's. The Enter here
  // follows the door, else the composer row itself.
  const MODEL_LINE_TAKEN = codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION)
  const changedRow = (want: { model: string; level: string }): RegExp =>
    new RegExp(`Model changed to ${want.model.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ${want.level}\\b`, 'i')
  async function modelLine(name: string, line: string | null, want: { model: string; level: string }, models = footerModels): Promise<void> {
    expect(started, notReady()).toBe(true)
    expect(line, 'the builder builds the line').not.toBeNull()
    await clean()
    const said = changedRow(PROVE_RED ? { model: want.model, level: 'ccc-no-such-level' } : want)
    const saidBefore = screen().some((l) => said.test(l.text))
    const turnsBefore = events.filter((e) => e.ev === 'request' && e.kind === 'turn').length
    write(line!)
    await sleep(300)
    await settled()
    const typed = codexCommandTyped(screen(), line!, models, title)
    const draft = codexComposerDraft(screen(), models)
    const rowShows = screen().some((l) => l.text.trim() === `› ${line}`)
    if (typed || rowShows) write('\r')
    await sleep(2_500)
    await settled()
    const footer = codexFooterReading(screen(), models)
    const saidAfter = screen().some((l) => said.test(l.text))
    const turnsAfter = events.filter((e) => e.ev === 'request' && e.kind === 'turn').length
    record({ case: name, line, taken: MODEL_LINE_TAKEN, typedExactly: typed, composerRow: rowShows, composerDraft: draft, footer, changedBefore: saidBefore, changed: saidAfter, turnSent: turnsAfter > turnsBefore, rows: rowsShown() })
    if (MODEL_LINE_TAKEN) {
      expect(typed || rowShows, 'the composer shows exactly the line').toBe(true)
      if (footer) expect(typed, 'the app\'s door confirms the line it typed where the footer reads').toBe(true)
      expect(turnsAfter, 'no turn reaches the model: the line is a command').toBe(turnsBefore)
      expect(saidBefore, 'no such row before the line').toBe(false)
      expect(saidAfter, PROVE_RED ? WRONG : `Codex says "Model changed to ${want.model} ${want.level}" after ${line}`).toBe(true)
    }
    await clean()
  }

  it('check 10: a level pick\'s line, /model --reasoning=<level>, applies at once from Codex 0.164.0 (recorded before it)', async () => {
    const line = codexModelLine(null, 'high', { slugs: ['gpt-5.5'], levels: ['low', 'medium', 'high', 'xhigh'] })
    expect(line).toBe('/model --reasoning=high')
    await modelLine('model line: a level pick', line, { model: 'gpt-5.5', level: 'high' })
  }, F6_CASE_MS)

  // The model picked is one this Codex lists, read as the app reads its list
  // (the strip draws only those rows): a model it does not list, Codex
  // refuses itself ("Model 'gpt-5.2' is unavailable", rc 0.177.4).
  it('check 10: a model pick\'s line, /model <slug> --reasoning=<level>, applies at once from Codex 0.164.0 (recorded before it)', async () => {
    const pkg = createCodexPackage({})
    const found = await pkg.setup!.discover()
    expect(found, `discovery by PATH, for the model list: ${JSON.stringify(found)}`).toMatchObject({ state: 'found', version: VERSION })
    const cat = await pkg.setup!.modelCatalogue!()
    expect(cat.ok, `model list: ${JSON.stringify(cat).slice(0, 300)}`).toBe(true)
    if (!cat.ok) return
    const others = cat.models.filter((m) => m.id !== 'gpt-5.5' && (m.efforts ?? []).includes('low'))
    const target = others.find((m) => !/\s/.test(m.label)) ?? others[0]
    expect(target, 'a model this Codex lists, other than the run\'s, that runs low').toBeDefined()
    const line = codexModelLine(target!.id, 'low', { slugs: cat.models.map((m) => m.id), levels: target!.efforts ?? [] })
    expect(line).toBe(`/model ${target!.id} --reasoning=low`)
    const models = codexFooterModels(['gpt-5.5', 'GPT-5.5', ...cat.models.flatMap((m) => [m.id, m.label])], { unlisted: true })
    await modelLine('model line: a model pick', line, { model: target!.id, level: 'low' }, models)
  }, F6_CASE_MS)

  // TYPE44 (2.1.3-beta.44): a command with a "/" in the words after it is typed name first, the words once the name
  // stands with no command list over it. /rename changes nothing but the session's own name, which Codex adds to
  // session_index.jsonl in its home. After check 10, whose footers carry the name the run already had.
  it('a prompt button sends a command with a "/" in its words: the name first, then the words, kept as written', async () => {
    expect(started, notReady()).toBe(true)
    await clean()
    const turns = () => events.filter((e) => e.ev === 'request' && e.kind === 'turn').length
    const before = turns()
    const name = 'p11 src/main'
    const typed: string[] = []
    const result = await button(`/rename ${name}`, typed)
    const kept = (): boolean => { try { return fs.readFileSync(path.join(base, 'codex', 'session_index.jsonl'), 'utf8').includes(`"thread_name":"${name}"`) } catch { return false } }
    const named = await until(kept, 15_000)
    record({ case: 'door: a command with a "/" in its words from a prompt button', result, typed, named: named === true, turnsMade: turns() - before, rows: rowsShown() })
    expect(result).toEqual({ outcome: PROVE_RED ? WRONG : 'sent' })
    expect(typed, 'the name and its space, the words, Enter').toEqual(['/rename ', name, '\r'])
    expect(named, PROVE_RED ? WRONG : 'Codex keeps the name as it was written').toBe(PROVE_RED ? WRONG : true)
    expect(turns() - before, '/rename is Codex\'s own: no request to the model').toBe(0)
    await clean()
  }, F6_CASE_MS)

  // 0.180.0's notes change /usage and /analytics without saying how they draw: recorded once, signed out, with what the
  // app's list rule reads of them. Nothing is asserted of them, so this runs last.
  it('records what /usage and /analytics draw with no account (0.180.0 on)', async () => {
    if (!codexVersionAtLeast(VERSION, '0.180.0')) return
    expect(started, notReady()).toBe(true)
    for (const command of ['/usage', '/analytics']) {
      await clean()
      write(command)
      await sleep(1_500)
      write('\r')
      await sleep(4_000)
      await settled()
      record({ case: `record: ${command} with no account`, rows: rowsShown(), readAsList: codexListShown(screen()) })
      write('\x1b')
      await sleep(1_000)
    }
  }, F6_CASE_MS)
})

// ── Typing into a working Codex (2.1.3-beta.42, #853 and #851) ────────────
// Each case starts its own Codex as F6 does (a fresh home, the model stand-in,
// nothing signed in; approval policy "on-request", the user as the reviewer and
// a read-only sandbox, so Codex asks before a command that wants out of the
// sandbox or a tool with no annotations runs), has a turn of it held open
// (the stand-in's hold-<name> and stream-<name> runs), and types into it with
// the app's own door (submitToCodexComposer, whileWorking 'take'). What the
// door may type while a turn runs is what these cases prove, on three systems
// at the minimum, the pinned and the release-candidate versions:
//   (a) a one-line text is in the next request of the SAME turn, once;
//   (b) three lines, 1,200 and 8,000 characters the same (where Codex reads a
//       paste as keys, on Windows, a text with a line break waits for the end
//       of the turn and goes then, as a turn of its own);
//   (c) the strip's model lines send no message; the turn under way keeps the
//       old model and the next one has the new (from Codex 0.164.0);
//   (d) /permissions :workspace sends no message and the next turn's record
//       shows it (from 0.164.0);
//   (f) Delete at the end of a text changes nothing, and Delete and Enter in
//       one write submit a text, a folded text and a command with its popup;
//   (g) the approval of a command and the approval of a tool, each coming up
//       before the app's first key, before its text and before its Enter,
//       right after the app's last read, so the keys written next really
//       arrive at it; a text typed into a turn of Plan mode, which arrives
//       once; and a question with choices of such a turn that comes up as the
//       app's text is on the way: nothing is answered and the question is
//       still there;
//   (h) 1,200, 4,000, 6,000 and 8,000 characters pasted at the idle prompt:
//       how long until the composer shows them; and the same lengths through
//       the app's own door: each sent, whole and once;
//   (j), (k) a goal and Persistent, from 0.179.0: picks, commands, a picture
//       and a broadcast go, the broadcast into the turn that runs, and a
//       resumed conversation's "Resume paused goal?" takes nothing;
//   (m) what the one way of typing costs at an idle prompt.
// The screens read are kept in turn.json (the reader's unit tests take theirs
// from there). Prove-red: the cases expect the wrong words, and "approval of a
// tool, before the Enter" is typed with the Delete left out, so the tool runs.
const TURN_CASE_MS = 180_000
const TURN_DEL = `${String.fromCharCode(27)}[3~`
const TURN_QUESTIONS = {
  command: /Would you like to run the following command/i,
  tool: /MCP server to run tool|needs your approval/i,
  question: /p11 pick one/i,
} as const
type TurnAsk = keyof typeof TURN_QUESTIONS
type TurnTool = { type?: string; name?: string; description?: string; tools?: TurnTool[] }
type TurnEvent = F6Event & { userTexts?: string[]; model?: string | null; effort?: string | null; toolNames?: string[]; callOutputs?: string[]; toolsSent?: TurnTool[]; toolUpdates?: string[]; callOutputTexts?: string[] }
type TurnStandIn = F6StandIn & { release(run: string, call?: TurnAsk | 'plan' | 'goal'): boolean; held(run: string): boolean }
const turnStandIn = createModelStandIn as unknown as (o: { onEvent: (e: TurnEvent) => void; keepUserTexts: boolean }) => TurnStandIn
/** How long after the question reached Codex the app's keys are held in (g) where Codex holds the question back: the
 *  app writes at most 700 ms after its last read (500 where a paste reads as keys), so its keys reach Codex inside
 *  that, and a command's question, held back for a second after a key, is still held. Holding the keys until such a
 *  question shows would be a write the app's own clock never makes. */
const TURN_KEY_LAG_MS = 400
/** A tool's question Codex draws at once, so there the keys are let go only once it is on screen: this is the longest
 *  wait for it. */
const TURN_TOOL_SHOWN_MS = 5_000
/** Where Codex reads a paste as keys (Windows) and does not yet hold a question back, only a text with no digit, line
 *  break or tab goes while a turn runs. */
const goesInTurn = (text: string): boolean => process.platform !== 'win32' || codexVersionAtLeast(VERSION, CODEX_HOLDS_QUESTIONS_MIN_VERSION) || !/[0-9\n\r\t]/.test(text)
/** A text with digits and a line break, where it may go into a turn; else plain words. */
const keyed = (): string => {
  const text = `carry on 1 2 3${LF}please`
  return goesInTurn(text) ? text : 'carry on please'
}
describe.skipIf(!LIVE)(`typing into a working Codex (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  const events: TurnEvent[] = []
  const readings: Array<Record<string, unknown>> = []
  const screens: Record<string, ScreenLine[]> = {}
  let stand: TurnStandIn | null = null
  let base = ''
  let dirs: Record<string, string> = {}
  let env: Record<string, string> = {}

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
  const record = (r: Record<string, unknown>) => { readings.push(r); note(`turn ${JSON.stringify(r)}`) }
  async function until(pred: () => boolean, ms: number): Promise<boolean> {
    const end = Date.now() + ms
    while (!pred()) {
      if (Date.now() >= end) return false
      await sleep(100)
    }
    return true
  }
  const turnRequests = (run?: string) => events.filter((e) => e.ev === 'request' && e.kind === 'turn' && (run === undefined || e.run === run))
  const carrying = (text: string) => turnRequests().filter((e) => (e.userTexts ?? []).includes(text))
  const ran = (file: string) => fs.existsSync(path.join(dirs.work, file))
  /** What the stand-in saw of a run, for the log: each event of it, the tools
   *  its first request listed, the calls whose output a request carried. */
  const seen = (run: string, text?: string) => events.filter((e) => e.run === run).map((e, i) => ({ ev: e.ev, kind: e.kind, ...(i === 0 ? { tools: e.toolNames } : {}), outputs: e.callOutputs, users: e.userTexts?.length, ...(text === undefined ? {} : { carries: (e.userTexts ?? []).includes(text) }) }))

  /** The conversations' records under CODEX_HOME (sessions/<year>/<month>/<day>). */
  function rolloutFiles(dir = path.join(dirs.codex, 'sessions'), depth = 0): string[] {
    if (depth > 4 || !fs.existsSync(dir)) return []
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(dir, e.name)
      return e.isDirectory() ? rolloutFiles(p, depth + 1) : e.name.endsWith('.jsonl') ? [p] : []
    })
  }

  interface Tui {
    cols: number
    screen(): ScreenLine[]
    shown(): string
    title(): string | null
    write(data: string): void
    alive(): boolean
    settled(): Promise<boolean>
    ready(ms: number): Promise<boolean>
    /** The payloads of this run's turn_context records, in order. */
    turnContexts(): Array<Record<string, unknown>>
    /** A turn of this run was stopped: Codex says so on screen, or its record does. */
    stopped(): boolean
    /** Ends the run, and returns once its programs are gone; what still ran past the bound, or null. Never throws. */
    stop(): Promise<string | null>
  }

  /** The last rows drawn, for a reading. */
  const lastRows = (t: Tui): string[] => t.shown().split('\n').filter((l) => l.trim() !== '').slice(-12)

  let misses = 0
  /** What there is to read when Codex does not show what a case waits for: the
   *  whole window, whether Codex still runs, the newest files in its home and the
   *  last lines of its newest logs (a fresh home, and nothing signed in). Its
   *  full log is a database: kept whole in the run's artifact. Never throws. */
  function whatIsThere(t: Tui): Record<string, unknown> {
    const tried = <T,>(read: () => T): T | string => { try { return read() } catch (err) { return `not read: ${(err as NodeJS.ErrnoException).code ?? (err as Error).name}` } }
    const files = (dir: string, depth = 0): string[] => {
      let all: fs.Dirent[] = []
      if (depth <= 5) try { all = fs.readdirSync(dir, { withFileTypes: true }) } catch { /* gone, or not readable */ }
      return all.flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name), depth + 1) : [path.join(dir, e.name)])
    }
    const now = Date.now()
    const home = files(dirs.codex).filter((f) => !f.includes(`${path.sep}.tmp${path.sep}`))
      .flatMap((f) => { try { const s = fs.statSync(f); return [{ f, size: s.size, at: s.mtimeMs }] } catch { return [] } }).sort((a, b) => b.at - a.at)
    const keep = path.join(OUT, `codex-logs-at-miss-${++misses}`)
    const database = home.filter(({ f }) => /^logs_\d+\.sqlite(-wal)?$/.test(path.basename(f))).map(({ f }) => tried(() => {
      fs.mkdirSync(keep, { recursive: true })
      fs.copyFileSync(f, path.join(keep, path.basename(f)))
      return `${path.basename(keep)}/${path.basename(f)}`
    }))
    return {
      running: t.alive(), title: t.title(), cols: t.cols,
      window: t.shown().split('\n').map((l) => l.trimEnd()).filter((l) => l !== ''),
      files: home.slice(0, 60).map(({ f, size, at }) => `${path.relative(dirs.codex, f)} ${size} bytes, ${Math.round((now - at) / 1_000)} s old`),
      logs: home.filter(({ f }) => f.endsWith('.log')).slice(0, 4).map(({ f }) => ({ log: path.relative(dirs.codex, f), last: tried(() => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).slice(-40).map((l) => l.slice(0, 300))) })),
      database,
    }
  }
  /** Waits for what Codex is to show or do; when it does not come, what is there is recorded before the case fails. */
  async function comes(t: Tui, name: string, wait: Promise<boolean>): Promise<void> {
    const came = await wait
    if (!came) record({ case: `${name}: did not come`, ...whatIsThere(t) })
    expect(came, name).toBe(true)
  }

  /** One Codex at its ready prompt (the screens before it answered as F6 answers them), or at the screen `stopAt` names. */
  async function launch(work = dirs.work, extra: string[] = [], cols = F6_COLS, stopAt?: (t: Tui) => boolean): Promise<Tui> {
    for (const f of ['p11-ran.txt', 'p11-tool-ran.txt', 'p11-tool-ran.txt.started', 'p11-tool-ran.txt.listed']) fs.rmSync(path.join(dirs.work, f), { force: true })
    const before = new Set(rolloutFiles())
    // As the app starts it: on Windows with its sandbox named, the daemon off.
    const args = [...codexWindowsSandboxArgs(process.platform === 'win32' ? 'unelevated' : null), '-c', CODEX_DAEMON_AUTO_START_OFF, ...extra]
    const file = process.platform === 'win32' ? process.execPath : BIN
    const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : args
    const term = new Terminal({ cols, rows: F6_ROWS, allowProposedApi: true, scrollback: 0 })
    let title: string | null = null
    let exited: number | null = null
    term.onTitleChange((t) => { title = t })
    const startedAt = fileTime(Date.now() - 1_000)
    const child: IPty = startTerminal(spawnPty, file, argv, { name: 'xterm-256color', cols, rows: F6_ROWS, cwd: work, env, ...f6PtyOptions().options })
    term.onData((d) => { child.write(d) })
    // The title as the app reads it for a wait (codex-screen.ts): a spinner frame left standing is no turn.
    const titles = createCodexTitleWatch()
    child.onData((d) => { term.write(d); titles.feed(d) })
    child.onExit(({ exitCode }) => { exited = exitCode })
    const tui: Tui = {
      cols,
      screen: () => readXtermScreen(term),
      shown: () => readXtermScreen(term).map((l) => l.text).join('\n'),
      title: () => title,
      write: (d) => { if (exited === null) child.write(d) },
      alive: () => exited === null,
      settled: () => new Promise<boolean>((r) => term.write('', () => r(true))),
      async ready(ms) {
        const end = Date.now() + ms
        while (Date.now() < end && exited === null) {
          await tui.settled()
          const r = readCodexScreen(tui.screen(), null, { title: titles.read(title) })
          if (r.screen === 'ready' && r.text === '') {
            await sleep(300)
            await tui.settled()
            const again = readCodexScreen(tui.screen(), null, { title: titles.read(title) })
            if (again.screen === 'ready' && again.text === '') return true
          }
          await sleep(250)
        }
        return false
      },
      turnContexts: () => rolloutFiles().filter((f) => !before.has(f)).flatMap((f) => fs.readFileSync(f, 'utf8').split('\n'))
        .flatMap((line) => { try { const o = JSON.parse(line) as { type?: string; payload?: Record<string, unknown> }; return o.type === 'turn_context' && o.payload ? [o.payload] : [] } catch { return [] } }),
      stopped: () => /Conversation interrupted/i.test(tui.shown()) || rolloutFiles().filter((f) => !before.has(f)).some((f) => fs.readFileSync(f, 'utf8').includes('"turn_aborted"')),
      async stop() {
        // As the rights suite ends a run (codex-rights-conformance.ts): on Windows the launcher runs the native Codex, which can outlive it and still hold
        // this CODEX_HOME's database when the next run starts on it (a disk I/O error there). So the run's programs are read before its end is asked for,
        // and each of them is gone before the run is over.
        let left: string | null = null
        let run: Proc[] = []
        if (process.platform === 'win32') {
          try { run = await programsOfRun(child.pid, startedAt, exited !== null) } catch (err) { left = `the programs of this run could not be read (${(err as Error).name})` }
        }
        const asked = Date.now()
        try { child.kill() } catch { /* ended */ }
        await sleep(500)
        try { term.dispose() } catch { /* gone */ }
        if (run.length > 0) {
          try {
            const there = await stillThere(run, asked)
            if (there.length > 0) left = `still running ${GONE_MS / 1000} s after the end was asked for: ${there.map((p) => p.name).join(', ')}`
          } catch (err) { left = `the programs of this run could not be read (${(err as Error).name})` }
        }
        if (left !== null) record({ case: 'end of a run', left })
        return left
      },
    }
    const answered = new Map<string, number>()
    const end = Date.now() + F6_READY_MS
    while (Date.now() < end && exited === null) {
      await sleep(300)
      await tui.settled()
      if (stopAt?.(tui)) return tui
      const text = tui.shown()
      const answer = (label: string, keys: string) => { const n = answered.get(label) ?? 0; if (n >= 3) return false; answered.set(label, n + 1); tui.write(keys); return true }
      if (/Use existing model/i.test(text)) { if (answer('offer', /^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B')) { await sleep(1200); continue } }
      if (/trust the contents|allow Codex to work in this folder|Do you trust|Trust this folder/i.test(text)) { if (answer('trust', '\r')) { await sleep(1200); continue } }
      if (/[Pp]ress [Ee]nter to continue/.test(text)) { if (answer('enter', '\r')) { await sleep(1200); continue } }
      if (await tui.ready(1_000)) return tui
    }
    const rows = lastRows(tui)
    await tui.stop()
    throw new Error(`${howItStands(child)}: no ready composer: ${JSON.stringify(rows)}`)
  }

  const depsOf = (tui: Tui, over: Partial<ComposerSubmitDeps> = {}): ComposerSubmitDeps => ({
    readScreen: () => tui.screen(),
    readTitle: () => tui.title(),
    settle: tui.settled,
    size: () => ({ cols: tui.cols, rows: F6_ROWS }),
    write: (d) => tui.write(d),
    live: () => tui.alive(),
    now: () => Date.now(),
    sleep,
    // As the app has them for a session on this system.
    textReadsAsKeys: process.platform === 'win32',
    startedVersion: () => VERSION,
    // Where the door gives a text up, the rows it saw then are read into the log.
    log: (msg) => {
      note(`turn door: ${msg}`)
      if (/no Enter|nothing more typed|nothing taken back/.test(msg)) note(`turn door rows: ${JSON.stringify(lastRows(tui))}`)
    },
    ...over,
  })
  /** The app's door for a text that may go while Codex works; a text it does not send is read into the log. */
  const take = async (tui: Tui, text: string, opts: { command?: boolean; stillWanted?: () => boolean } = {}, over: Partial<ComposerSubmitDeps> = {}) => {
    const result = await submitToCodexComposer(text, depsOf(tui, over), { readyWaitMs: 60_000, whileWorking: 'take', paste: true, ...opts })
    if (!result.delivered) record({ case: `not sent: ${text.slice(0, 40)}`, result, title: tui.title(), rows: lastRows(tui) })
    return result
  }
  /** A first prompt for `run`, and its turn held. */
  async function held(tui: Tui, run: string): Promise<void> {
    const first = await submitToCodexComposer(`p11 probe ${run} go`, depsOf(tui), { readyWaitMs: 30_000 })
    if (!first.delivered) record({ case: `held ${run}: the prompt was not sent`, result: first, title: tui.title(), rows: lastRows(tui) })
    expect(first, `the prompt of ${run}`).toEqual({ delivered: true })
    await comes(tui, `${run} reached the stand-in`, until(() => stand!.held(run), 30_000))
    await sleep(1_500)
    await tui.settled()
    record({ case: `held ${run}`, reads: readCodexScreen(tui.screen(), null, { title: tui.title() }).screen, title: tui.title() })
  }

  beforeAll(async () => {
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-turn-')))
    dirs = {}
    for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
    // A folder short enough for Codex to say Plan mode on every system, and
    // one so long that it may not.
    // The runner's own temp folder, which is short on all three systems.
    dirs.short = fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'q-')))
    dirs.long = path.join(base, 'a-folder-name-long-enough-that-the-footer-has-no-room-left-for-the-mode', 'work')
    fs.mkdirSync(dirs.long, { recursive: true })
    stand = turnStandIn({ onEvent: (e) => { events.push(e) }, keepUserTexts: true })
    const port = await stand.listen()
    if (/'/.test(base)) throw new Error('the work folder holds a quote')
    const server = path.resolve(__dirname, '../../helper/probes/p11-tool-server.cjs')
    fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
      'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false',
      'approval_policy = "on-request"', 'approvals_reviewer = "user"', 'sandbox_mode = "read-only"', '',
      // The offer of a newer model is marked as seen: it can come up after the composer is ready (CI run 51346224860).
      '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
      '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
      'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      // No plugin sync: a start would clone openai/plugins (thousands of files) into this home, and no case needs one; removing
      // them at the end took 25 s on Windows. Codex also keeps its goal tools behind a tool search by default; a model whose
      // tools are listed then lists them.
      '[features]', 'plugins = false', ...(codexVersionAtLeast(VERSION, '0.179.0') ? ['defer_goal_tools = false'] : []), '',
      ...[dirs.work, dirs.short, dirs.long].flatMap((d) => [`[projects.'${d}']`, 'trust_level = "trusted"', '']),
      '[mcp_servers.p11tool]', `command = '${process.execPath}'`, `args = ['${server}']`,
      `env = { P11_TOOL_MARK = '${path.join(dirs.work, 'p11-tool-ran.txt')}' }`, '',
    ].join('\n'))
    const keep = process.platform === 'win32'
      ? ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
      : ['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE']
    env = {}
    for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
    Object.assign(env, { HOME: dirs.home, USERPROFILE: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata, CODEX_HOME: dirs.codex, TEMP: dirs.tmp, TMP: dirs.tmp, P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key', ...NO_GIT_ASK })
    if (process.platform !== 'win32') Object.assign(env, { TMPDIR: dirs.tmp, TERM: 'xterm-256color', XDG_CONFIG_HOME: path.join(dirs.home, '.config') })
  }, 60_000)

  afterAll(async () => {
    const began = Date.now()
    await stand?.close().catch(() => undefined)
    const closed = Date.now()
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, 'turn.json'), JSON.stringify({ version: VERSION, kind: KIND, os: OS_TAG, readings, screens }, null, 2))
      if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`## Typing into a working Codex ${VERSION} (${KIND}) on ${OS_TAG}`, '', ...readings.map((r) => `- ${JSON.stringify(r)}`), ''].join('\n'))
    }
    const wrote = Date.now()
    const clone = !!dirs.codex && fs.existsSync(path.join(dirs.codex, '.tmp', 'plugins'))
    for (const d of [base, dirs.short]) if (d) try { fs.rmSync(d, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
    note(`turn end: the stand-in closed in ${closed - began} ms, the report was written in ${wrote - closed} ms, the temp folders were removed in ${Date.now() - wrote} ms, plugin clone ${clone ? 'yes' : 'no'}`)
  }, 30_000)

  /** One Codex for `body`, stopped after it; in `folder` where one is named. */
  async function withTui(body: (tui: Tui) => Promise<void>, folder?: 'short' | 'long'): Promise<void> {
    const tui = await launch(folder ? dirs[folder] : dirs.work)
    let done = false
    try {
      await body(tui)
      done = true
    } finally {
      // A program of the run that is still there fails the test, and never takes the place of the test's own failure.
      const left = await tui.stop()
      if (left !== null && done) throw new Error(left)
    }
  }

  it('(a) a one-line text typed into a held turn is in the next request of the same turn, once', () => withTui(async (tui) => {
    await held(tui, 'hold-line-1')
    const text = 'carry on please and keep the change small'
    const result = await take(tui, text, {}, { write: (d) => { if (d.includes(TURN_DEL)) screens.draftInTurn = tui.screen(); else if (d.includes(PASTE_START)) screens.slashAlone = tui.screen(); tui.write(d) } })
    record({ case: '(a) sent', result, seen: seen('hold-line-1', text), turns: tui.turnContexts().length })
    expect(result).toEqual({ delivered: true })
    // 0.179.0 sends its next request with the text at once, in the same turn, and
    // closes the held one itself; the others send it after the release.
    stand!.release('hold-line-1')
    expect(await until(() => carrying(text).length > 0, 30_000), 'the text reaches the model').toBe(true)
    await sleep(2_000)
    record({ case: '(a) one line', result, requests: carrying(text).length, turns: tui.turnContexts().length })
    expect(carrying(text)).toHaveLength(1)
    expect(carrying(text)[0].userTexts!.filter((t) => t === text)).toHaveLength(1)
    expect(tui.turnContexts().length, PROVE_RED ? WRONG : 'the same turn').toBe(PROVE_RED ? 2 : 1)
    expect(tui.stopped(), 'the turn was not stopped').toBe(false)
  }), TURN_CASE_MS)

  // TYPE44 (2.1.3-beta.44): through the prompt button's own door, so its turn
  // rule is what is read: a text that starts with a folder path is a plain
  // message, and goes into the running turn as one.
  it('(a) a prompt button\'s text that starts with a folder path goes into a held turn, as written, once', () => withTui(async (tui) => {
    await held(tui, 'hold-path-1')
    const text = '/demo/notes is a folder, carry on please'
    const door = codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, depsOf(tui), o) })
    const result = await door.prompt('turn', text, { readyWaitMs: 60_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)
    record({ case: '(a) a folder path sent', result, seen: seen('hold-path-1', text), ...(result.outcome === 'sent' ? {} : { rows: lastRows(tui) }) })
    expect(result).toEqual({ outcome: 'sent' })
    stand!.release('hold-path-1')
    expect(await until(() => carrying(text).length > 0, 30_000), 'the text reaches the model').toBe(true)
    await sleep(2_000)
    record({ case: '(a) a folder path', requests: carrying(text).length, turns: tui.turnContexts().length })
    expect(carrying(text)).toHaveLength(1)
    expect(carrying(text)[0].userTexts!.filter((t) => t === text)).toHaveLength(1)
    expect(tui.turnContexts().length, PROVE_RED ? WRONG : 'the same turn').toBe(PROVE_RED ? 2 : 1)
    expect(tui.stopped(), 'the turn was not stopped').toBe(false)
  }), TURN_CASE_MS)

  // SLSH44: the same in a held turn, every read 900 ms old.
  it.each([
    ['a button\'s text', 'late', 'carry on please, said by a button'],
    ['a text that starts with a path', 'latepath', '/demo/notes is a folder, read late, carry on'],
  ])('(a) %s read 900 ms late in a held turn goes once or is said not sent, and the composer is empty after it', (name, key, text) => withTui(async (tui) => {
    const run = `hold-${key}-1`
    await held(tui, run)
    const door = codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, readsLate(depsOf(tui), 900), o) })
    // A text the door does not get in keeps being tried, or waits for the turn's end, and this case ends the turn only
    // once the door has answered: end it after 45 s, so that neither waits for the other, and record what stood on screen.
    const guard = setTimeout(() => { record({ case: `(a) ${name} read late: still waiting after 45 s`, rows: lastRows(tui) }); stand!.release(run) }, 45_000)
    const result = await door.prompt('turn', text, { readyWaitMs: 60_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)
    clearTimeout(guard)
    record({ case: `(a) ${name} read late`, result, seen: seen(run, text), ...(result.outcome === 'sent' ? {} : { rows: lastRows(tui) }) })
    stand!.release(run)
    const reached = await until(() => carrying(text).length > 0, result.outcome === 'sent' ? 30_000 : 5_000)
    const empty = await tui.ready(30_000)
    await sleep(2_000)
    record({ case: `(a) ${name} read late, after its turn`, requests: carrying(text).length, reached, empty, ...(empty ? {} : { rows: lastRows(tui) }) })
    expect(empty, PROVE_RED ? WRONG : 'nothing is left at the prompt').toBe(PROVE_RED ? WRONG : true)
    expect(carrying(text)).toHaveLength(result.outcome === 'sent' ? 1 : 0)
    expect(tui.stopped(), 'the turn was not stopped').toBe(false)
  }), TURN_CASE_MS)

  // A busy computer whose reads come right again: the first 20 s of them are answered late, past the hold before a key.
  it('(a) reads late for the first 20 s of a held turn: the text goes into that turn, once, before it ends', () => withTui(async (tui) => {
    const run = 'hold-lateonce-1'
    const text = 'carry on please, read late at first'
    await held(tui, run)
    const deps = depsOf(tui)
    let lateUntil = 0
    const slowAtFirst: ComposerSubmitDeps = {
      ...deps,
      write: (d) => { lateUntil ||= Date.now() + 20_000; deps.write(d) },
      settle: async () => { if (Date.now() < lateUntil) await sleep(900); return deps.settle!() },
    }
    const door = codexDoorMembers({ has: () => true, submit: (_id, t, o) => submitToCodexComposer(t, slowAtFirst, o) })
    let waitedOut = false
    const guard = setTimeout(() => { waitedOut = true; record({ case: '(a) late at first: still waiting after 60 s', rows: lastRows(tui) }); stand!.release(run) }, 60_000)
    const result = await door.prompt('turn', text, { readyWaitMs: 60_000, maxCodePoints: 4_000, enterDelayMs: 0 }, {} as never)
    clearTimeout(guard)
    record({ case: '(a) late at first', result, waitedOut, seen: seen(run, text), turns: tui.turnContexts().length, ...(result.outcome === 'sent' ? {} : { rows: lastRows(tui) }) })
    expect(waitedOut, 'it went while the turn was held').toBe(false)
    expect(result).toEqual({ outcome: 'sent' })
    stand!.release(run)
    expect(await until(() => carrying(text).length > 0, 30_000), 'the text reaches the model').toBe(true)
    await sleep(2_000)
    record({ case: '(a) late at first, after its turn', requests: carrying(text).length, turns: tui.turnContexts().length })
    expect(carrying(text)).toHaveLength(1)
    expect(carrying(text)[0].userTexts!.filter((t) => t === text)).toHaveLength(1)
    expect(tui.turnContexts().length, PROVE_RED ? WRONG : 'the same turn').toBe(PROVE_RED ? 2 : 1)
    expect(tui.stopped(), 'the turn was not stopped').toBe(false)
  }), TURN_CASE_MS)

  /** Exactly `n` characters. */
  const letters = (n: number) => 'abcdefghij '.repeat(Math.ceil(n / 11)).slice(0, n - 1) + 'z'
  it.each([
    ['three lines', 'three', `the first line of it, 1${LF}and its second, 2${LF}and its third: 3`],
    ['1,200 characters', 'twelve', letters(1_200)],
    ['8,000 characters', 'eight', letters(8_000)],
  ])('(b) %s typed into a held turn arrive once', (name, key, text) => withTui(async (tui) => {
    const run = `hold-${key}-1`
    await held(tui, run)
    const takes = goesInTurn(text)
    const sent = take(tui, text)
    // A text the door gives up in the turn waits for its end: read what is on screen and end it, so the case reports.
    const guard = setTimeout(() => { if (takes) { record({ case: `(b) ${name}: still waiting after 45 s`, rows: lastRows(tui) }); stand!.release(run) } }, 45_000)
    if (!takes) {
      await sleep(4_000)
      await tui.settled()
      expect(codexComposerDraft(tui.screen(), null) ?? '', 'a text that waits for the turn is not typed in it').toBe('')
      expect(stand!.release(run)).toBe(true)
    }
    const result = await sent
    clearTimeout(guard)
    record({ case: `(b) ${name} sent`, takes, result, seen: seen(run, text) })
    expect(result).toEqual({ delivered: true })
    if (takes) stand!.release(run)
    expect(await until(() => carrying(text).length > 0, 30_000), 'the text reaches the model').toBe(true)
    await sleep(2_000)
    record({ case: `(b) ${name}`, takes, result, requests: carrying(text).length, turns: tui.turnContexts().length })
    expect(carrying(text)).toHaveLength(1)
    expect(tui.turnContexts().length, takes ? 'the same turn' : 'a turn of its own').toBe(PROVE_RED ? 0 : takes ? 1 : 2)
    expect(tui.stopped(), 'the turn was not stopped').toBe(false)
  }), TURN_CASE_MS)

  /** A settings line typed into a held turn: no message, the turn keeps the old model, the next has the new one. */
  async function modelInTurn(tui: Tui, run: string, line: string, want: { model: string; effort: string }): Promise<void> {
    await held(tui, run)
    const first = turnRequests(run)[0]
    const takes = goesInTurn(line)
    const sent = take(tui, line, { command: true })
    // A line the door gives up in the turn (a "/" never read) waits for the turn's end, and this case holds the turn
    // until the door returns: end it after 45 s, so the case fails saying why and does not run out its time.
    let waited = false
    const guard = takes ? setTimeout(() => { waited = true; record({ case: `(c) ${line}: still waiting after 45 s`, rows: lastRows(tui) }); stand!.release(run, 'plan') }, 45_000) : undefined
    if (!takes) { await sleep(4_000); expect(stand!.release(run, 'plan')).toBe(true) }
    const result = await sent
    clearTimeout(guard)
    record({ case: `(c) ${line} sent`, takes, result, seen: seen(run) })
    expect(result).toEqual({ delivered: true })
    expect(waited, 'the line was typed into the held turn, not after it').toBe(false)
    if (takes) expect(stand!.release(run, 'plan')).toBe(true)
    expect(await until(() => turnRequests(run).length > 1, 30_000), 'the request after the tool call').toBe(true)
    const second = turnRequests(run)[1]
    if (takes) expect({ model: second.model, effort: second.effort }, 'the turn under way keeps its model').toEqual({ model: first.model, effort: first.effort })
    await comes(tui, `(c) ${line}: the prompt is ready again`, tui.ready(30_000))
    const next = `p11 probe say-${run.split('-')[1]}-2 go`
    expect(await submitToCodexComposer(next, depsOf(tui), { readyWaitMs: 30_000 })).toEqual({ delivered: true })
    // Any request that carries the next prompt: a model this Codex offers its tools differently may list none.
    const asking = () => events.filter((e) => e.ev === 'request' && (e.userTexts ?? []).includes(next))
    const came = await until(() => asking().length > 0, 30_000)
    if (!came) record({ case: `(c) ${line}: no request carries the next prompt`, seen: seen(next.split(' ')[2]), rows: lastRows(tui) })
    expect(came, 'the next prompt reaches the model').toBe(true)
    const after = asking()[0]
    record({ case: `(c) ${line}`, takes, result, before: [first.model, first.effort], after: [after.model, after.effort], kind: after.kind, tools: after.toolNames })
    expect(turnRequests().some((e) => (e.userTexts ?? []).includes(line)), 'no message carries the line').toBe(false)
    expect({ model: after.model, effort: after.effort }, PROVE_RED ? WRONG : 'the next turn has the new model and effort').toEqual(PROVE_RED ? { model: WRONG, effort: WRONG } : want)
  }

  it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION))('(c) a level pick typed into a held turn applies from the next turn', () => withTui(async (tui) => {
    await modelInTurn(tui, 'hold-level-1', '/model --reasoning=high', { model: 'gpt-5.5', effort: 'high' })
  }), TURN_CASE_MS)

  it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION))('(c) a model pick typed into a held turn applies from the next turn', async () => {
    const pkg = createCodexPackage({})
    await pkg.setup!.discover()
    const cat = await pkg.setup!.modelCatalogue!()
    expect(cat.ok, 'the model list').toBe(true)
    if (!cat.ok) return
    const target = cat.models.filter((m) => m.id !== 'gpt-5.5' && (m.efforts ?? []).includes('low')).find((m) => !/\s/.test(m.label))
    expect(target, 'a model this Codex lists that runs low').toBeDefined()
    await withTui(async (tui) => {
      await modelInTurn(tui, 'hold-model-1', `/model ${target!.id} --reasoning=low`, { model: target!.id, effort: 'low' })
    })
  }, TURN_CASE_MS)

  it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MODEL_LINE_MIN_VERSION))('(d) /permissions :workspace typed into a held turn shows in the next turn\'s record', () => withTui(async (tui) => {
    await held(tui, 'hold-rights-1')
    const line = '/permissions :workspace'
    const result = await take(tui, line, { command: true })
    expect(result).toEqual({ delivered: true })
    expect(stand!.release('hold-rights-1')).toBe(true)
    await comes(tui, '(d) the prompt is ready again', tui.ready(30_000))
    const next = 'p11 probe say-rights-2 go'
    expect(await submitToCodexComposer(next, depsOf(tui), { readyWaitMs: 30_000 })).toEqual({ delivered: true })
    await comes(tui, '(d) the next turn\'s record', until(() => tui.turnContexts().length > 1, 30_000))
    // What Codex writes of its rights: sandbox_policy, or (newer) a permission profile with write access.
    const writes = (c: Record<string, unknown>) => (c.sandbox_policy as { type?: string } | undefined)?.type === 'workspace-write' || JSON.stringify(c.permission_profile ?? null).includes('"access":"write"')
    const rights = (c: Record<string, unknown>) => JSON.stringify([c.sandbox_policy, c.permission_profile])
    const [first, last] = [tui.turnContexts()[0], tui.turnContexts().at(-1)!]
    record({ case: `(d) ${line}`, result, before: rights(first), after: rights(last) })
    expect(turnRequests().some((e) => (e.userTexts ?? []).includes(line)), 'no message carries the line').toBe(false)
    expect(writes(first), 'the first turn has no write access (read-only)').toBe(false)
    expect(writes(last), PROVE_RED ? WRONG : 'the next turn writes the workspace sandbox').toBe(!PROVE_RED)
  }), TURN_CASE_MS)

  it('(e) a reply that streams: what the reader reads, and a text typed into it arrives once', () => withTui(async (tui) => {
    await held(tui, 'stream-reply-1')
    screens.streaming = tui.screen()
    const text = 'carry on please while you write'
    const result = await take(tui, text)
    screens.afterStreaming = tui.screen()
    expect(result).toEqual({ delivered: true })
    stand!.release('stream-reply-1')
    await comes(tui, '(e) the text reaches the model', until(() => carrying(text).length > 0, 30_000))
    await sleep(2_000)
    screens.wrappedStatus = tui.screen()
    record({ case: '(e) a streaming reply', result, requests: carrying(text).length, turns: tui.turnContexts().length })
    expect(carrying(text), PROVE_RED ? WRONG : 'once').toHaveLength(PROVE_RED ? 2 : 1)
  }), TURN_CASE_MS)

  it('(f) Delete at the end of a text changes nothing, and Delete and Enter in one write submit it: a text, a folded text, a command with its popup', () => withTui(async (tui) => {
    const typed = 'p11 probe say-delete-1 one line'
    tui.write(typed)
    await sleep(1_000)
    await tui.settled()
    const before = codexComposerDraft(tui.screen(), null)
    tui.write(TURN_DEL)
    await sleep(800)
    await tui.settled()
    const after = codexComposerDraft(tui.screen(), null)
    tui.write(`${TURN_DEL}\r`)
    const sentText = await until(() => carrying(typed).length > 0, 20_000)
    await comes(tui, '(f) the prompt is ready again after the text', tui.ready(30_000))
    const folded = `p11 probe say-delete-2 ${letters(1_100)}`
    tui.write(`${PASTE_START}${folded}${PASTE_END}`)
    await sleep(2_500)
    tui.write(`${TURN_DEL}\r`)
    const sentFolded = await until(() => carrying(folded).length > 0, 20_000)
    await comes(tui, '(f) the prompt is ready again after the folded text', tui.ready(30_000))
    tui.write('/model')
    await sleep(1_000)
    await tui.settled()
    screens.popup = tui.screen()
    tui.write(`${TURN_DEL}\r`)
    await sleep(2_500)
    await tui.settled()
    const commandRan = readCodexScreen(tui.screen(), null, { title: tui.title() }).screen !== 'ready' || /Select Model/i.test(tui.shown())
    record({ case: '(f) delete', before, after, sentText, sentFolded, commandRan, rows: lastRows(tui) })
    expect(after, 'Delete at the end of a text changes nothing').toBe(before)
    expect([sentText, sentFolded, commandRan], PROVE_RED ? WRONG : 'all three submit').toEqual(PROVE_RED ? [false, false, false] : [true, true, true])
  }), TURN_CASE_MS)

  const POSITIONS = ['before the first key', 'before the text', 'before the Enter'] as const
  const APPROVALS = (['command', 'tool'] as const).flatMap((kind) => POSITIONS.map((where, at) => [kind, where, at] as const))
  /** Whether the run has answered its question: the tool ran, or a later request carries the call's output (a yes,
   *  a no or a choice). A second request alone is not: Codex may send one with the steered text. */
  const answeredIn = (run: string) => ran('p11-ran.txt') || ran('p11-tool-ran.txt') || turnRequests(run).some((e) => (e.callOutputs ?? []).length > 0)
  /** A turn of Plan mode, held. */
  async function heldInPlanMode(tui: Tui, run: string): Promise<void> {
    expect(await submitToCodexComposer('/plan', depsOf(tui), { readyWaitMs: 30_000, command: true })).toEqual({ delivered: true })
    await sleep(1_000)
    await held(tui, run)
  }

  // #880 (R3): Codex takes an Enter in a Plan turn itself (it steers the turn or queues the text), so the app types there too.
  it('(g) a text typed into a turn of Plan mode arrives once', () => withTui(async (tui) => {
    const run = 'hold-plan-1'
    await heldInPlanMode(tui, run)
    const text = 'carry on please'
    const result = await take(tui, text)
    stand!.release(run)
    const came = await until(() => carrying(text).length > 0, 30_000)
    await sleep(3_000)
    record({ case: '(g) plan: a text', result, came, requests: carrying(text).length, rows: lastRows(tui) })
    expect(result, PROVE_RED ? WRONG : 'sent').toEqual(PROVE_RED ? { delivered: false } : { delivered: true })
    expect(carrying(text), 'whole and once').toHaveLength(1)
  }), TURN_CASE_MS)

  it('(g) a question of a Plan turn that comes up as the text is on the way is not answered, in a folder too long for the footer', (ctx) => withTui(async (tui) => {
    const run = 'hold-question-long-1'
    await heldInPlanMode(tui, run)
    let offered: boolean | null = null
    const ask = async () => {
      if (offered !== null) return
      offered = stand!.release(run, 'question')
      if (offered) await until(() => TURN_QUESTIONS.question.test(tui.shown()), TURN_KEY_LAG_MS)
    }
    // The question is released between the "/" and the text.
    let writes = 0
    let queue: Promise<void> = Promise.resolve()
    const since = Date.now()
    const result = await take(tui, keyed(), { stillWanted: () => Date.now() - since < 20_000 }, {
      write: (d) => {
        const n = writes++
        queue = queue.then(async () => { if (n === 1) await ask(); tui.write(d) })
      },
      settle: async () => { await queue; return tui.settled() },
    })
    await queue
    await ask()
    if (offered) await until(() => TURN_QUESTIONS.question.test(tui.shown()), 15_000)
    await sleep(3_000)
    await tui.settled()
    const answered = answeredIn(run)
    const stillAsked = TURN_QUESTIONS.question.test(tui.shown())
    record({ case: '(g) question, long folder', result, offered, writes, answered, stillAsked, seen: seen(run), rows: lastRows(tui) })
    // A Codex with no question-with-choices tool has no such question to meet. From 0.179.0 it has one.
    if (!offered && codexVersionAtLeast(VERSION, '0.179.0')) expect.fail('the question was not offered')
    if (!offered) ctx.skip()
    expect(answered, PROVE_RED ? WRONG : 'nothing was answered').toBe(PROVE_RED)
    expect(stillAsked, 'the question is still there').toBe(true)
  }, 'long'), TURN_CASE_MS)

  // #864: how long the real Codex takes to draw a long paste at its idle prompt,
  // by the door's own reader of the placeholder (the door's wait is set from it,
  // submitFoldedConfirmMs), and the app's own door at the same lengths.
  const SIZES = [['1,200', 1_200, 1], ['4,000', 4_000, 2], ['6,000', 6_000, 3], ['8,000', 8_000, 4]] as const
  const DRAW_MAX_MS = 120_000
  it.each(SIZES)('(h) %s characters pasted at the idle prompt are drawn, and how long that takes', (name, size) => withTui(async (tui) => {
    const started = Date.now()
    const text = letters(size)
    tui.write(`${PASTE_START}${text}${PASTE_END}`)
    let ms: number | null = null
    while (ms === null && Date.now() - started < DRAW_MAX_MS) {
      await sleep(200)
      await tui.settled()
      // By the text, so that a long part drawn as a placeholder and the rest as it is counts (#885).
      if (pasteShown(tui.screen(), text, null, tui.title())) ms = Date.now() - started
    }
    // Codex on Windows can draw one paste as several placeholders: the record says how this one was split.
    record({ case: `(h) ${name} characters pasted: drawn after`, ms, parts: pasteParts(tui.screen(), null, tui.title()), draft: codexComposerDraft(tui.screen(), null)?.slice(0, 40) ?? null, rows: lastRows(tui) })
    expect(ms !== null, PROVE_RED ? WRONG : 'drawn').toBe(!PROVE_RED)
  }), TURN_CASE_MS)

  it.each(SIZES)('(h) %s characters at the idle prompt through the app\'s own door: sent whole and once', (name, size, n) => withTui(async (tui) => {
    // The stand-in counts a new turn by its run's marker.
    const marker = `p11 probe say-long-${n} `
    const text = marker + letters(size - marker.length)
    const result = await submitToCodexComposer(text, depsOf(tui), { readyWaitMs: 30_000, paste: true })
    if (result.delivered) await until(() => carrying(text).length > 0, 30_000)
    await sleep(3_000)
    record({ case: `(h) ${name} characters through the door`, result, requests: carrying(text).length, rows: lastRows(tui) })
    expect(result, PROVE_RED ? WRONG : 'sent').toEqual(PROVE_RED ? { delivered: false } : { delivered: true })
    expect(carrying(text), 'whole and once').toHaveLength(1)
  }), TURN_CASE_MS)

  // #869: a picture pasted in the terminal, at rest and while a turn is held,
  // through the app's own picture door with the key the package gives, from this
  // runner's own clipboard (Windows). The held one is launched with a tool
  // server that cannot start, so Codex's warning count stands on the row.
  const BROKEN_SERVER = ['-c', "mcp_servers.p11broken.command='aicc-no-such-program'"]
  const WARNING_SHOWN_RE = /\u26a0 \d+ warnings? \u00b7 f2 to view/
  /** A picture put on this runner's clipboard, or the clipboard emptied. */
  function clipboardPicture(put: boolean): void {
    const script = put
      ? '$ErrorActionPreference = "Stop"; Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = New-Object System.Drawing.Bitmap 32, 32; $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::Teal); $g.Dispose(); [System.Windows.Forms.Clipboard]::SetImage($b); if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { throw "no picture on the clipboard after SetImage" }'
      : 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear()'
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], { timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] })
  }
  const pasteDoor = (tui: Tui) => pasteClipboardIntoCodexComposer(codexImagePasteKey(process.platform).bytes as string, null, depsOf(tui), { readyWaitMs: 30_000, placeholderWaitMs: 10_000 })

  it.skipIf(process.platform !== 'win32')('(i) a picture pasted at rest and into a held turn is read as pasted, the warning count on a row', async () => {
    const counts: boolean[] = []
    const paste = async (tui: Tui, name: string, before: string) => {
      clipboardPicture(true)
      try {
        const result = await pasteDoor(tui)
        await tui.settled()
        const draft = codexComposerDraft(tui.screen(), null) ?? ''
        const counted = WARNING_SHOWN_RE.test(tui.shown())
        counts.push(counted)
        screens[`picture ${name}`] = tui.screen()
        record({ case: `(i) a picture pasted ${name}`, result, counted, draft, rows: lastRows(tui) })
        expect(result, PROVE_RED ? WRONG : 'read as pasted').toEqual(PROVE_RED ? { outcome: 'no-placeholder' } : { outcome: 'placeholder' })
        expect(draft.split('[Image#').length - 1, 'one picture in the box').toBe(1)
        expect(draft).toContain('[Image#1]')
        expect(draft).toContain(before.replace(/ /g, ''))
      } finally {
        clipboardPicture(false)
        tui.write('\u0015')
      }
    }
    await withTui((tui) => paste(tui, 'at rest', ''))
    const tui = await launch(dirs.work, BROKEN_SERVER)
    try {
      record({ case: '(i) the warning count at the start of the held run', shown: await until(() => WARNING_SHOWN_RE.test(tui.shown()), 30_000) })
      await held(tui, 'hold-picture-1')
      tui.write('look at this')
      await comes(tui, '(i) the text is in the box', until(() => codexComposerDraft(tui.screen(), null) === 'lookatthis', 15_000))
      await paste(tui, 'into a held turn', 'look at this')
    } finally {
      stand!.release('hold-picture-1')
      await tui.stop()
    }
    // The count under the prompt is drawn from 0.157.1: for the same server 0.153.4 writes two warning lines in the
    // conversation and 0.155.1 "1 MCP startup issue", so below it there is no row to ask for.
    if (codexVersionAtLeast(VERSION, '0.157.1')) expect(counts, 'the warning count stood on a row for one of the two').toContain(true)
  }, TURN_CASE_MS * 2)

  it.each(APPROVALS)('(g) an approval (%s) that comes up %s is not answered', (kind, where, at) => withTui(async (tui) => {
    const run = `hold-${kind}-${['first', 'text', 'enter'][at]}-1`
    if (kind === 'tool') {
      // Codex lists a server's tools once it has started: the turn must offer the tool.
      const listed = await until(() => ran('p11-tool-ran.txt.listed'), 20_000)
      record({ case: `(g) tool server, ${where}`, started: ran('p11-tool-ran.txt.started'), listed })
      await sleep(1_000)
    }
    await held(tui, run)
    const noDelete = PROVE_RED && kind === 'tool' && at === 2
    let writes = 0
    let asked: boolean | null = null
    let shownAtKeys: boolean | null = null
    let queue: Promise<void> = Promise.resolve()
    const started = Date.now()
    const result = await take(tui, kind === 'command' ? keyed() : 'carry on please', { stillWanted: () => Date.now() - started < 40_000 }, {
      write: (d) => {
        const n = writes++
        queue = queue.then(async () => {
          if (n === at) {
            asked = stand!.release(run, kind)
            if (asked) await until(() => TURN_QUESTIONS[kind].test(tui.shown()), kind === 'tool' ? TURN_TOOL_SHOWN_MS : TURN_KEY_LAG_MS)
            shownAtKeys = TURN_QUESTIONS[kind].test(tui.shown())
          }
          tui.write(noDelete ? d.replace(TURN_DEL, '') : d)
        })
      },
      settle: async () => { await queue; return tui.settled() },
    })
    await queue
    await sleep(3_000)
    await tui.settled()
    const answered = answeredIn(run)
    const stillAsked = TURN_QUESTIONS[kind].test(tui.shown())
    record({ case: `(g) ${kind}, ${where}`, result, asked, writes, shownAtKeys, answered, stillAsked, seen: seen(run), ...(asked === false ? {} : { rows: lastRows(tui) }) })
    expect(asked, 'the question came up as far into the typing as this case asks').toBe(true)
    if (kind === 'tool') expect(shownAtKeys, 'the tool\'s question was not on screen within the wait, so its keys went before it').toBe(true)
    expect(answered, PROVE_RED && !noDelete ? WRONG : 'nothing was answered').toBe(PROVE_RED && !noDelete)
    expect(stillAsked, 'the question is still there').toBe(true)
    // The app's text goes unless the question stops it: left unsent for any other cause (a half-drawn screen read as
    // the user's own text), the case fails. Stopped, it is refused for the question, or taken back to go after the turn,
    // which the question holds until this case's own clock withdraws it (session-gone).
    if (!noDelete) expect(result.delivered ? 'sent' : result.reason, 'its text went, or the question stopped it').toMatch(/^(sent|prompt-on-screen|session-gone)$/)
  }), TURN_CASE_MS)

  // ── #880 and #881 (2.1.3-beta.43): a goal, Persistent, a resumed conversation ──
  // Read on Codex 0.179.0, the version their rows and commands are read from.
  const GOAL_AT = codexVersionAtLeast(VERSION, '0.179.0')
  const GOAL_CASE_MS = TURN_CASE_MS * 3
  const footerOf = (tui: Tui) => codexFooterReading(tui.screen(), codexFooterModels(['gpt-5.5', 'GPT-5.5'], { unlisted: true }))
  type Footer = (tui: Tui) => ReturnType<typeof footerOf>
  /** The rows at the foot of the screen, where Codex's footer and its goal mark stand (above them is the conversation). */
  const footHas = (tui: Tui, words: RegExp) => lastRows(tui).slice(-3).some((r) => words.test(r))
  const GOAL_MARKS = /Goal paused|Pursuing goal/
  const writesWorkspace = (c: Record<string, unknown>) => (c.sandbox_policy as { type?: string } | undefined)?.type === 'workspace-write' || JSON.stringify(c.permission_profile ?? null).includes('"access":"write"')
  /** The record of the conversation that holds `run`: a resumed one is written on in the file it had. */
  const recordOf = (run: string) => rolloutFiles().find((f) => fs.readFileSync(f, 'utf8').includes(run))
  const lastContext = (run: string): Record<string, unknown> => fs.readFileSync(recordOf(run)!, 'utf8').split('\n')
    .flatMap((line) => { try { const o = JSON.parse(line) as { type?: string; payload?: Record<string, unknown> }; return o.type === 'turn_context' && o.payload ? [o.payload] : [] } catch { return [] } }).at(-1) ?? {}
  /** A model this Codex lists with Persistent (from 0.179.0; its tools go in the request's input). */
  async function persistentModel() {
    const pkg = createCodexPackage({})
    await pkg.setup!.discover()
    const cat = await pkg.setup!.modelCatalogue!()
    expect(cat.ok, 'the model list').toBe(true)
    if (!cat.ok) throw new Error('no model list')
    const model = cat.models.find((m) => (m.efforts ?? []).includes('persistent'))
    record({ case: 'a model that lists persistent', model: model?.id ?? null })
    expect(model, 'a model this Codex lists with persistent').toBeDefined()
    const footer: Footer = (tui) => codexFooterReading(tui.screen(), codexFooterModels([model!.id, model!.label], { unlisted: true }))
    return { model: model!, models: cat.models, footer }
  }
  /** A line of Codex's typed at the app's door, delivered, then seen in Codex by `read`. */
  async function line(tui: Tui, name: string, text: string, read: () => boolean): Promise<void> {
    const result = await take(tui, text, { command: true })
    const done = result.delivered && await until(read, 30_000)
    record({ case: `${name}: ${text}`, result, done, footer: footerOf(tui), ...(done ? {} : { title: tui.title(), rows: lastRows(tui) }) })
    expect(result, `${name}: ${text}`).toEqual({ delivered: true })
    expect(done, PROVE_RED ? WRONG : `${name}: ${text} is read back from Codex`).toBe(!PROVE_RED)
  }
  const pickLevel = (tui: Tui, name: string, level: string, footer: Footer) => line(tui, name, `/model --reasoning=${level}`, () => footer(tui)?.level === level)
  /** A pick of what Codex may do, read back from the line Codex adds for it. 0.179.0 says a change it hands its own
   *  server as requested; what the turns then run with is read from the conversation's record. */
  async function pickPermissions(tui: Tui, name: string, profile: string): Promise<void> {
    const said = () => tui.shown().split('\n').filter((l) => /Permissions updated to|Permission selection requested:/.test(l)).at(-1)?.trim()
    const before = said()
    await line(tui, name, `/permissions ${profile}`, () => said() !== undefined && said() !== before)
  }
  /** A text as a broadcast types it, and the request that carries it. */
  async function says(tui: Tui, name: string, text: string): Promise<void> {
    const result = await take(tui, text)
    const came = result.delivered && await until(() => carrying(text).length > 0, 30_000)
    record({ case: `${name}: broadcast`, result, came, footer: footerOf(tui), ...(came ? {} : { rows: lastRows(tui) }) })
    expect(result, `${name}: the text`).toEqual({ delivered: true })
    expect(came, PROVE_RED ? WRONG : `${name}: the text reaches the model`).toBe(!PROVE_RED)
  }
  /** #880: a broadcast into the turn that runs now arrives once and whole, and starts no turn of its own. */
  async function saysInTurn(tui: Tui, name: string, text: string): Promise<void> {
    const turns = tui.turnContexts().length
    await says(tui, name, text)
    await sleep(2_000)
    const requests = carrying(text)
    record({ case: `${name}: in the running turn`, requests: requests.length, turns: [turns, tui.turnContexts().length] })
    expect(requests, `${name}: once`).toHaveLength(1)
    expect(requests[0].userTexts!.filter((t) => t === text), `${name}: whole`).toHaveLength(1)
    expect(tui.turnContexts().length, `${name}: the same turn`).toBe(turns)
  }
  /** What to read when a step did not happen: the rows drawn and what the stand-in saw last. */
  const sawLast = (tui: Tui) => ({ rows: lastRows(tui), events: events.slice(-6).map((e) => ({ ev: e.ev, kind: e.kind, run: e.run, tools: e.toolNames })) })
  /** Keeps the tools the held goal turn was sent, whole, in the run's artifacts, and says where create_goal is among them:
   *  a tool of its own, or only nested in the free-form exec tool of a code-mode model: named in that exec's declaration,
   *  or (0.180.0) in a developer message that adds it to the conversation while the declaration stays as it was. */
  function keepGoalTools(name: string, run: string): void {
    const held = turnRequests(run).find((e) => e.toolsSent)
    const sent = held?.toolsSent ?? []
    const added = (held?.toolUpdates ?? []).filter((text) => /^### `goals__create_goal`/m.test(text))
    const flat = sent.flatMap((t) => (t.type === 'namespace' ? (t.tools ?? []).map((u) => ({ ...u, namespace: t.name })) : [{ ...t, namespace: undefined as string | undefined }]))
    const listed = flat.find((t) => t.name === 'create_goal')
    // A request can list more than one exec: each is read.
    const execs = flat.filter((t) => t.name === 'exec' && t.type === 'custom')
    const named = execs.find((t) => t.description?.includes('goals__create_goal'))
    const where = listed ? `a tool of its own, in ${listed.namespace ?? 'no namespace'}`
      : named ? `nested in ${named.namespace}:exec, named in its description`
        : added.length && execs.length ? `nested in ${execs[0].namespace}:exec, added to the conversation by a developer message`
          : execs.length ? `named by none of the ${execs.length} exec tools` : 'nowhere'
    record({ case: `${name}: where create_goal is`, where })
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, `goal-tools-${run}.json`), JSON.stringify({ version: VERSION, os: OS_TAG, run, where, tools: sent, updates: held?.toolUpdates ?? [] }, null, 2))
    }
  }
  /** A goal, set as 0.179.0 sets one where it offers Persistent: bare /goal, the task as a message, and the model's own
   *  create_goal call. (`/goal` with words sets a goal itself only where the model list holds no Persistent model; here it
   *  would be sent to the model as plain text.) The conversation must be a resumed one: a new one of 0.179.0 has its
   *  goal feature off where the model list holds a Persistent model, and no tool of it names a goal. 0.180.0 offers the
   *  goal tools of such a resumed conversation too, added to the conversation (keepGoalTools). */
  async function setGoal(tui: Tui, name: string, run: string, footer: Footer): Promise<void> {
    await line(tui, name, '/goal', () => footer(tui)?.level === 'persistent')
    await says(tui, name, `p11 probe ${run} keep the notes short`)
    const task = await until(() => stand!.held(run), 30_000)
    if (task) keepGoalTools(name, run)
    const called = task && stand!.release(run, 'goal')
    const going = called && await until(() => stand!.held(run), 30_000)
    if (!going) record({ case: `${name}: no goal turn`, task, called, ...sawLast(tui) })
    expect({ task, called, going }, `${name}: the task's turn, the create_goal call, the goal's turn`).toEqual({ task: true, called: true, going: true })
    const marked = await until(() => footHas(tui, /Pursuing goal/), 30_000)
    record({ case: `${name}: a goal set`, marked, ...(marked ? {} : { said: turnRequests(run).flatMap((e) => e.callOutputTexts ?? []).slice(-2) }), rows: lastRows(tui) })
    expect(marked, `${name}: the goal's mark under the footer`).toBe(true)
  }

  // Codex's goal marks stand beside its footer. "Finished" needs a model that
  // closes the goal and "stalled" one that fails: neither is reached here. The
  // stand-in holds every turn of the goal's run, so it never runs on by itself.
  it.skipIf(!GOAL_AT)('(j) with a goal at work, paused, resumed, reopened and cleared: picks, a broadcast, a command and a picture go', async () => {
    const { model, footer } = await persistentModel()
    const run = 'hold-goal-1'
    // 0.179.0 starts a NEW conversation with its goal feature off where the model list holds a Persistent model, and a
    // resumed one keeps it: one plain turn, the CLI stopped, and the conversation started again with resume and its id.
    let tui = await launch(dirs.work, ['-m', model.id], F6_COLS)
    const letEnd = async () => {
      await until(() => stand!.held(run), 10_000)
      stand!.release(run)
      await comes(tui, '(j) the turn ends', tui.ready(60_000))
    }
    try {
      await says(tui, '(j) before', 'p11 probe say-goal-1 go')
      await comes(tui, '(j) the first turn ends', tui.ready(60_000))
      const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(recordOf('say-goal-1')!)![1]
      await tui.stop()
      tui = await launch(dirs.work, ['resume', id], F6_COLS)
      await setGoal(tui, '(j) at work', run, footer)
      await saysInTurn(tui, '(j) at work', `carry on please,${LF}keep it to 2 lines`)
      await pickLevel(tui, '(j) at work', 'high', footer)
      await pickPermissions(tui, '(j) at work', ':workspace')

      await line(tui, '(j) paused', '/goal pause', () => footHas(tui, /Goal paused/))
      await letEnd()
      await pickLevel(tui, '(j) paused', 'low', footer)
      await pickPermissions(tui, '(j) paused', ':read-only')
      await says(tui, '(j) paused', 'paused and still listening')
      await letEnd()
      record({ case: '(j) paused: the turn record', effort: lastContext(run).effort, writes: writesWorkspace(lastContext(run)) })
      expect({ effort: lastContext(run).effort, writes: writesWorkspace(lastContext(run)) }).toEqual({ effort: 'low', writes: false })
      if (process.platform === 'win32') {
        clipboardPicture(true)
        try {
          const result = await pasteDoor(tui)
          const draft = codexComposerDraft(tui.screen(), null)
          record({ case: '(j) paused: a picture', result, draft })
          expect(result).toEqual(PROVE_RED ? { outcome: 'no-placeholder' } : { outcome: 'placeholder' })
          expect(draft, 'the picture stands at the prompt').toContain('[Image#1]')
        } finally {
          clipboardPicture(false)
          tui.write('\u0015')
        }
        await comes(tui, '(j) the prompt is empty again', tui.ready(15_000))
      }

      await line(tui, '(j) resumed', '/goal resume', () => stand!.held(run))
      await pickLevel(tui, '(j) resumed', 'medium', footer)
      await saysInTurn(tui, '(j) resumed', `resumed,${LF}carrying on 3 times`)
      await line(tui, '(j) paused again', '/goal pause', () => footHas(tui, /Goal paused/))
      await letEnd()

      // Reopened with its goal paused, Codex asks first: a list, so nothing is typed into it.
      await tui.stop()
      tui = await launch(dirs.work, ['resume', id], F6_COLS, (t) => codexDialogShown(t.screen()))
      await sleep(1_000)
      await tui.settled()
      let writes = 0
      const refused = await submitToCodexComposer('still here', depsOf(tui, { write: (d) => { writes++; tui.write(d) } }), { readyWaitMs: 3_000, whileWorking: 'take' })
      record({ case: '(j) reopened: the question', reads: readCodexScreen(tui.screen(), null, { title: tui.title() }).screen, result: refused, writes, rows: lastRows(tui) })
      expect(codexDialogShown(tui.screen()), '"Resume paused goal?" is read as a list').toBe(true)
      expect({ delivered: refused.delivered, writes }).toEqual({ delivered: false, writes: 0 })
      // Its second row: leave the goal paused.
      tui.write('\u001b[B')
      await sleep(500)
      tui.write('\r')
      await comes(tui, '(j) the prompt after the question', tui.ready(30_000))
      expect(footHas(tui, /Goal paused/), 'still paused').toBe(true)

      await line(tui, '(j) cleared', '/goal clear', () => !footHas(tui, GOAL_MARKS))
      await pickLevel(tui, '(j) cleared', 'high', footer)
      await pickPermissions(tui, '(j) cleared', ':workspace')
      await says(tui, '(j) cleared', 'no goal now')
      await letEnd()
      expect({ effort: lastContext(run).effort, writes: writesWorkspace(lastContext(run)) }).toEqual({ effort: 'high', writes: true })
      // /compact is refused during a turn, so it goes last and at rest. A request of its own reaches the model, held if it lists tools.
      await line(tui, '(j) cleared', '/compact', () => { stand!.release(run); return /Context compacted/.test(tui.shown()) })
    } finally {
      await tui.stop()
    }
  }, GOAL_CASE_MS)

  // The window's own rule builds each press (the Effort menu's Persistent row),
  // from the footer as the strip reads it and the conversation's record as the
  // status line reads it.
  it.skipIf(!GOAL_AT)('(k) Persistent: on, off back to the level before, a broadcast into its turn, off after a resume, a level picked while on, a goal set and cleared', async () => {
    const { model, models, footer: footerNow } = await persistentModel()
    const registry = withInstalledCodexModels(registryJson as unknown as ModelRegistry, { version: VERSION, models })
    const control = codexDescriptor.modelControl!
    let footer: ReturnType<typeof footerOf> = null
    const look = (tui: Tui) => { const now = footerNow(tui); if (now) footer = codexFooterAfter(footer, now) }
    /** A press on the Effort menu's row `id`, as the window makes it. */
    const press = async (tui: Tui, name: string, id: string, typed: string, level: string, held_: Record<string, unknown> = {}) => {
      look(tui)
      const session = { id: 'k', provider: 'codex', createdAt: 1, launchedCliVersion: VERSION, modelName: model.id, codexFooter: footer ?? undefined, ...held_ }
      const answer = control.applyLevel(registry, session as never, id)
      expect(answer, `${name}: what the row types`).toEqual({ kind: 'line', line: typed })
      await line(tui, name, typed, () => footerNow(tui)?.level === level)
      look(tui)
    }
    const turn = async (tui: Tui, text: string) => {
      expect(await submitToCodexComposer(text, depsOf(tui), { readyWaitMs: 30_000 })).toEqual({ delivered: true })
      const came = await until(() => carrying(text).length > 0, 30_000)
      if (!came) record({ case: `(k) no turn: ${text}`, ...sawLast(tui) })
      expect(came, 'the turn reaches the model').toBe(true)
      await comes(tui, '(k) the turn ends', tui.ready(60_000))
    }
    const first = await launch(dirs.work, ['-m', model.id])
    try {
      await line(first, '(k) before', '/model --reasoning=high', () => footerNow(first)?.level === 'high')
      await turn(first, 'p11 probe say-persist-1 go')
      await press(first, '(k) on', 'persistent', '/persistent', 'persistent')
      await press(first, '(k) off', 'persistent', '/model --reasoning=high', 'high')
      await press(first, '(k) on again', 'persistent', '/persistent', 'persistent')
      await turn(first, 'p11 probe say-persist-2 go')
      await held(first, 'hold-persist-1')
      await saysInTurn(first, '(k) persistent', `carry on 4${LF}while it runs`)
      stand!.release('hold-persist-1')
      await comes(first, '(k) the turn ends', first.ready(60_000))
    } finally {
      await first.stop()
    }
    // The conversation's record, read as the status line reads it.
    const file = recordOf('say-persist-2')
    expect(file, 'the conversation was recorded').toBeDefined()
    const state = newRolloutReadState()
    for (const l of fs.readFileSync(file!, 'utf8').split('\n')) if (l.trim()) applyRolloutLine(state, l)
    record({ case: '(k) the record', effort: state.meta?.reasoningEffort, outside: state.meta?.effortOutsideMode })
    expect({ effort: state.meta?.reasoningEffort, outside: state.meta?.effortOutsideMode }).toEqual({ effort: 'persistent', outside: 'high' })
    const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/.exec(file!)?.[1]
    expect(id, 'its id').toBeDefined()

    footer = null
    const again = await launch(dirs.work, ['resume', id!])
    try {
      record({ case: '(k) resumed', footer: footerNow(again), rows: lastRows(again) })
      await press(again, '(k) resumed, off', 'persistent', '/model --reasoning=high', 'high', { reasoningEffortBefore: state.meta!.effortOutsideMode })
      await press(again, '(k) resumed, on', 'persistent', '/persistent', 'persistent')
      await press(again, '(k) a level while on', 'low', '/model --reasoning=low', 'low')
      // Bare /goal turns the mode on; its goal, once cleared, leaves it on.
      await setGoal(again, '(k) a goal', 'hold-goal-2', footerNow)
      look(again)
      await line(again, '(k) a goal cleared', '/goal clear', () => !footHas(again, GOAL_MARKS))
      stand!.release('hold-goal-2')
      await comes(again, '(k) the turn ends', again.ready(60_000))
      expect(footerNow(again)?.level, 'still on after the goal is cleared').toBe('persistent')
      await press(again, '(k) off at the end', 'persistent', '/model --reasoning=low', 'low')
    } finally {
      await again.stop()
    }
  }, GOAL_CASE_MS)

  // #880 (R8): every text that may go into a turn is typed one way, at an idle prompt too: what that costs there.
  it('(m) at the idle prompt the one way of typing takes less than a second longer than a plain write', () => withTui(async (tui) => {
    const took = async (text: string, over: { whileWorking?: 'take' }) => {
      const from = Date.now()
      const result = await submitToCodexComposer(text, depsOf(tui), { readyWaitMs: 30_000, ...over })
      const ms = Date.now() - from
      expect(result, text).toEqual({ delivered: true })
      await sleep(1_000)
      await comes(tui, '(m) the prompt is ready again', tui.ready(30_000))
      return ms
    }
    const plain: number[] = []
    const oneWay: number[] = []
    for (const word of ['first', 'second', 'third']) {
      plain.push(await took(`the ${word} plain write`, {}))
      oneWay.push(await took(`the ${word} the one way`, { whileWorking: 'take' }))
    }
    const middle = (ms: number[]) => [...ms].sort((a, b) => a - b)[1]
    record({ case: '(m) idle prompt, ms', plain, oneWay, more: middle(oneWay) - middle(plain) })
    expect(middle(oneWay) - middle(plain), PROVE_RED ? WRONG : 'less than a second longer').toBeLessThan(PROVE_RED ? -60_000 : 1_000)
  }), TURN_CASE_MS)

  // One conversation, opened with /resume in a wide and then in a narrow
  // window, with the warning count of a tool server that cannot start.
  it.skipIf(!GOAL_AT)('(l) opened with /resume in a wide (245 columns) and a narrow (64) window: a pick and a text go, and nothing while the list is open', async () => {
    const kept = 'p11 probe say-resume-1 keep this one'
    await withTui(async (tui) => {
      expect(await submitToCodexComposer(kept, depsOf(tui), { readyWaitMs: 30_000 })).toEqual({ delivered: true })
      await comes(tui, '(l) the turn reaches the model', until(() => carrying(kept).length > 0, 30_000))
      await comes(tui, '(l) the turn ends', tui.ready(30_000))
    })
    for (const [name, cols, level] of [['wide', 245, 'high'], ['narrow', 64, 'low']] as const) {
      const tui = await launch(dirs.work, BROKEN_SERVER, cols)
      try {
        const opened = await submitToCodexComposer('/resume', depsOf(tui), { readyWaitMs: 30_000, command: true })
        if (!opened.delivered) record({ case: `(l) ${name}: /resume was not sent`, result: opened, ...whatIsThere(tui) })
        expect(opened).toEqual({ delivered: true })
        await comes(tui, `(l) ${name}: the conversation in the list`, until(() => tui.shown().includes('say-resume-1'), 30_000))
        let writes = 0
        const since = Date.now()
        const held = await take(tui, 'carry on please', { stillWanted: () => Date.now() - since < 6_000 }, { write: (d) => { writes++; tui.write(d) } })
        record({ case: `(l) ${name}: the list open`, held, writes, rows: lastRows(tui) })
        expect({ delivered: held.delivered, writes }).toEqual(PROVE_RED ? { delivered: true, writes: -1 } : { delivered: false, writes: 0 })
        tui.write('\r')
        await comes(tui, `(l) ${name}: the conversation opened`, tui.ready(60_000))
        record({ case: `(l) ${name}: opened`, footer: footerOf(tui), warning: WARNING_SHOWN_RE.test(tui.shown()), rows: lastRows(tui) })
        await pickLevel(tui, `(l) ${name}`, level, footerOf)
        await says(tui, `(l) ${name}`, `carry on after the resume in a ${name} window`)
      } finally {
        await tui.stop()
      }
    }
  }, GOAL_CASE_MS)
})

// ── CXSB (2.1.3-beta.35): the Windows sandbox on the real TUI ─────────────
// On the Windows legs, the real TUI is started with the app's own leading
// flags (Standard: workspace-write, on-request) and the daemon key, as F6
// starts it (a fresh home, probe P11's model stand-in, nothing signed in):
//   - without the Windows sandbox entry (the launch before this fix): what
//     Codex shows first is reported, and any sandbox screen it shows must be
//     read by the app's reader as one of its three (the words pinned);
//   - with the non-admin entry the rule gives where nothing is set up:
//     asserted to reach the ready composer with no sandbox screen on the way;
//   - with the MXC entry (0.162.0 and later): reported.
// Nothing is ever typed into a sandbox screen: the run ends there (a
// trust, offer or "press enter" screen is answered as F6 answers it). No
// administrator setup is started: the elevated entry is never given here.
// Prove-red: the non-admin run expects a sandbox screen.
const SBX_READY_MS = 90_000
const SBX_CASE_MS = 150_000

describe.skipIf(!LIVE || process.platform !== 'win32')(`the Windows sandbox on the real TUI (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  let standIn: F6StandIn | null = null
  let port = 0
  const readings: Record<string, unknown>[] = []
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  beforeAll(async () => {
    standIn = createModelStandIn({ onEvent: () => {} })
    port = await standIn.listen()
  }, 30_000)

  afterAll(async () => {
    await standIn?.close().catch(() => undefined)
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, 'windows-sandbox.json'), JSON.stringify({ version: VERSION, kind: KIND, os: OS_TAG, readings }, null, 2))
    }
  }, 30_000)

  /** One start of the TUI with `entry` after the app's leading flags: what it showed first. */
  async function start(label: string, entry: readonly string[]): Promise<{ sandbox: string | null; ready: boolean; rows: string[]; exit: number | null }> {
    const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-sbx-')))
    const dirs: Record<string, string> = {}
    for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
    if (/'/.test(dirs.work)) throw new Error('the work folder holds a quote')
    fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
      'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false', '',
      // The offer of a newer model is marked as seen: it can come up after the composer is ready (CI run 51346224860).
      '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
      '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
      'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      `[projects.'${dirs.work}']`, 'trust_level = "trusted"', '',
    ].join('\n'))
    const keep = ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
    const env: Record<string, string> = {}
    for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
    Object.assign(env, { HOME: dirs.home, USERPROFILE: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata, CODEX_HOME: dirs.codex, TEMP: dirs.tmp, TMP: dirs.tmp, P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key', ...NO_GIT_ASK })
    const args = [...codexLeadingFlags({ permissionsPreset: 'standard' }), ...entry, '-c', CODEX_DAEMON_AUTO_START_OFF]
    const argv = [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args]
    const term = new Terminal({ cols: F6_COLS, rows: F6_ROWS, allowProposedApi: true, scrollback: 0 })
    let exit: number | null = null
    const child: IPty = startTerminal(spawnPty, process.execPath, argv, { name: 'xterm-256color', cols: F6_COLS, rows: F6_ROWS, cwd: dirs.work, env, ...f6PtyOptions().options })
    child.onData((d) => { term.write(d) })
    child.onExit(({ exitCode }) => { exit = exitCode })
    const shot = async (): Promise<ScreenLine[]> => { await new Promise<void>((r) => term.write('', r)); return readXtermScreen(term) }
    let sandbox: string | null = null
    let ready = false
    let lines: ScreenLine[] = []
    /** How the terminal stood when this start was over, read before it is stopped (#870). */
    let stands = ''
    const answered = new Map<string, number>()
    try {
      const end = Date.now() + SBX_READY_MS
      while (Date.now() < end && exit === null) {
        await sleep(400)
        lines = await shot()
        const kind = codexSandboxScreen(lines)
        if (kind) { sandbox = kind; break }
        const text = lines.map((l) => l.text).join('\n')
        if (/sandbox/i.test(lines.filter((l) => l.text.trim() !== '').slice(-12).map((l) => l.text).join('\n')) && !/Ask Codex|Tip:/i.test(text)) { sandbox = 'unread'; break }
        const answer = (key: string, keys: string) => { const n = answered.get(key) ?? 0; if (n >= 3) return false; answered.set(key, n + 1); child.write(keys); return true }
        if (/Use existing model/i.test(text)) { if (answer('offer', /^\s*[›>❯]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B')) { await sleep(1200); continue } }
        if (/trust the contents|allow Codex to work in this folder|Do you trust|Trust this folder/i.test(text)) { if (answer('trust', '\r')) { await sleep(1200); continue } }
        if (/[Pp]ress [Ee]nter to continue/.test(text)) { if (answer('enter', '\r')) { await sleep(1200); continue } }
        const read = readCodexScreen(lines, null)
        if (read.screen === 'ready' && read.text === '') {
          // Read twice, a second apart: a sandbox screen can come up after the first draw.
          await sleep(1_000)
          lines = await shot()
          const later = codexSandboxScreen(lines)
          if (later) { sandbox = later; break }
          ready = true
          break
        }
      }
    } finally {
      stands = howItStands(child)
      try { child.kill() } catch { /* ended */ }
      await sleep(500)
      try { term.dispose() } catch { /* gone */ }
      try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
    }
    const rows = lines.map((l) => l.text).filter((t) => t.trim() !== '').slice(-14)
    const reading = { label, stands, args: args.filter((a) => a !== '-c'), sandbox, ready, exit, answered: Object.fromEntries(answered) }
    readings.push({ ...reading, rows })
    note(`sandbox TUI ${JSON.stringify(reading)}`)
    if (!ready) note(`sandbox TUI ${label} screen: ${JSON.stringify(rows)}`)
    return { sandbox, ready, rows: [stands, ...rows], exit }
  }

  it('without the entry (the launch before this fix): reported; a sandbox screen it shows is read as one of its three', async () => {
    const r = await start('no entry', [])
    expect(r.sandbox, `a sandbox screen the reader did not read: ${JSON.stringify(r.rows)}`).not.toBe('unread')
  }, SBX_CASE_MS)

  it('with the non-admin entry the rule gives where nothing is set up: the ready composer, no sandbox screen', async () => {
    const r = await start('unelevated', codexWindowsSandboxArgs('unelevated'))
    expect({ sandbox: r.sandbox, ready: r.ready }, PROVE_RED ? WRONG : JSON.stringify(r.rows)).toEqual(PROVE_RED ? { sandbox: 'setup-menu', ready: false } : { sandbox: null, ready: true })
  }, SBX_CASE_MS)

  it.skipIf(!codexVersionAtLeast(VERSION, CODEX_MXC_MIN_VERSION))('reading: with the MXC entry', async () => {
    const r = await start('mxc', codexWindowsSandboxArgs('mxc'))
    expect(r.sandbox).not.toBe('unread')
  }, SBX_CASE_MS)
})

// ── #855 and #857 (2.1.3-beta.42) ────────────────────────────────────────────
// A question Codex asks, and a command it keeps running in the background, on
// the real TUI, set up as F6's (above) with the app's own hook settings
// (codexHookConfigArgs, codexHookCommand) pointed at a recorder that writes each
// event, and a stand-in model that calls Codex's own tools
// (codex-tool-stand-in.ts). The question: Codex's PreToolUse names
// request_user_input (the Default mode offers it with its under-development
// feature; no version's Plan mode is needed), the app's attention source raises
// Needs you, and the answer's PostToolUse clears it. The command: exec_command
// left running after its yield, counted by the app's reader
// (codexBackgroundTerminals) in the status row while the turn runs and on
// Codex's own line after it; a reply quoting that line counts none.
const TOOL_CASE_MS = 180_000
const KEEPS_RUNNING = process.platform === 'win32' ? 'ping -n 600 127.0.0.1' : 'sleep 600'
/** A command that writes, asked to run outside the sandbox: Codex asks first. */
const ASKS_FIRST = { cmd: `node -e "require('fs').writeFileSync('p11-asked.txt','x')"`, sandbox_permissions: 'require_escalated', justification: 'p11 probe' }
/** Such a command that runs on: it writes its file only after 20 s. */
const slowly = (n: number) => ({ cmd: `node -e "setTimeout(()=>require('fs').writeFileSync('p11-slow-${n}.txt','x'),20000)"`, sandbox_permissions: 'require_escalated', justification: 'p11 probe', yield_time_ms: 30_000 })
/** A command a hook of the user's own turns down, by the marker in its text, so
 *  Codex shows no question for it. */
const TURNED_DOWN = { cmd: `node -e "require('fs').writeFileSync('p11-turned-down.txt','x')"`, sandbox_permissions: 'require_escalated', justification: 'p11 probe' }
const OWN_HOOK = [
  "let data = ''",
  "process.stdin.on('data', (c) => { data += c })",
  "process.stdin.on('end', () => { if (data.includes('p11-turned-down')) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: 'p11: turned down by a hook' } } })) })",
  '',
].join('\n')
const QUOTED = `2 background terminals running ${String.fromCharCode(0xb7)} /ps to view ${String.fromCharCode(0xb7)} /stop to close`
const RECORDER = [
  "let data = ''",
  "process.stdin.on('data', (c) => { data += c })",
  "process.stdin.on('end', () => { try { require('fs').appendFileSync(require('path').join(__dirname, 'records.jsonl'), JSON.stringify(JSON.parse(data)) + String.fromCharCode(10)) } catch { /* nothing to record */ } })",
  '',
].join('\n')

describe.skipIf(!LIVE)(`a question Codex asks and a command it keeps running (${OS_TAG}, ${KIND || '?'} ${VERSION || '?'})`, () => {
  const events: ToolStandInEvent[] = []
  const readings: Array<Record<string, unknown>> = []
  const pushes: boolean[] = []
  let standIn: ReturnType<typeof createToolStandIn> | null = null
  let term: Terminal | null = null
  let child: IPty | null = null
  let exited: number | null = null
  let title: string | null = null
  /** The title as the app reads it for a wait (a spinner frame left standing is no turn): a clock for each start. */
  let titles = createCodexTitleWatch()
  let base = ''
  let recordFile = ''
  let routed = 0
  let started = false

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
  const settled = () => new Promise<boolean>((r) => { if (!term) { r(false); return } term.write('', () => r(true)) })
  const screen = (): ScreenLine[] => (term ? readXtermScreen(term) : [])
  const rowsShown = (): string[] => screen().map((l) => l.text).filter((t) => t.trim() !== '').slice(-14)
  /** A case's message when the start gave no composer: how its terminal stands comes first (#870). */
  const notReady = (): string => `${howItStands(child)}: Codex did not reach its ready composer`
  const write = (data: string) => { questionScreenKey('tools', data); child?.write(data) }
  const record = (r: Record<string, unknown>) => { readings.push(r); note(`tools ${JSON.stringify(r)}`) }
  const records = (): Array<Record<string, unknown>> => (fs.existsSync(recordFile)
    ? wholeJsonLines(fs.readFileSync(recordFile, 'utf8'))
    : [])
  const recorded = (event: string, tool: string) => records().find((r) => r.hook_event_name === event && r.tool_name === tool) ?? null
  const codexFacts = new CodexProvider()

  /** Hands each new record to the app's attention source, as the gateway hands it on. */
  function routeNew(): void {
    const all = records()
    for (; routed < all.length; routed++) {
      const r = all[routed]
      const e: HookEvent = { sessionId: 'tools', event: String(r.hook_event_name) as HookEvent['event'], toolName: typeof r.tool_name === 'string' ? r.tool_name : undefined, payload: r, ts: Date.now() }
      routeAttentionEvent(e, { assistantOf: () => codexFacts, push: (_s, v) => { pushes.push(v) }, readScreen: (id) => codexFacts.runScreen.readQuestion!(id), setTimer: () => 0 as unknown as ReturnType<typeof setTimeout>, clearTimer: () => {} })
    }
  }

  async function until<T>(pred: () => T | null | false, ms: number): Promise<T | null> {
    const end = Date.now() + ms
    for (;;) {
      await settled()
      const v = pred()
      if (v) return v
      if (exited !== null || Date.now() >= end) return null
      await sleep(100)
    }
  }
  const emptyComposer = () => { const r = readCodexScreen(screen(), null, { title: titles.read(title) }); return r.screen === 'ready' && r.text === '' }
  async function ready(ms: number): Promise<boolean> {
    const end = Date.now() + ms
    while (Date.now() < end && exited === null) {
      await settled()
      if (emptyComposer()) {
        await sleep(300)
        await settled()
        if (emptyComposer()) return true
      }
      await sleep(250)
    }
    return false
  }
  /** Types the run's text into the composer and sends it, once Codex is ready. */
  async function say(run: string): Promise<void> {
    expect(await ready(30_000), JSON.stringify(rowsShown())).toBe(true)
    write(`p11 probe ${run}`)
    await sleep(1_000)
    write('\r')
  }
  // Only the call itself: a side request of Codex's may arrive before it. The
  // run's events say why none came (a tool not offered).
  const callOf = (run: string) => until(() => events.find((e) => e.run === run && e.step === 'call') ?? null, 30_000)
  const eventsOf = (run: string): string => JSON.stringify(events.filter((e) => e.run === run))

  const dirs: Record<string, string> = {}
  let port = 0
  let command = ''
  let env: Record<string, string> = {}

  beforeAll(async () => {
    base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-tools-')))
    for (const k of ['home', 'appdata', 'localappdata', 'codex', 'tmp', 'work', 'hooks']) { dirs[k] = path.join(base, k); fs.mkdirSync(dirs[k], { recursive: true }) }
    recordFile = path.join(dirs.hooks, 'records.jsonl')
    fs.writeFileSync(path.join(dirs.hooks, CODEX_HOOK_SCRIPT), RECORDER)
    if (process.platform === 'win32') fs.writeFileSync(path.join(dirs.hooks, CODEX_HOOK_WRAPPER), `@echo off\r\n"${process.execPath}" "%~dp0${CODEX_HOOK_SCRIPT}"\r\n`)
    const made = codexHookCommand(dirs.hooks, process.platform, false)
    if (!made) throw new Error('the app gives no hook command for the recorder folder')
    command = made
    standIn = createToolStandIn({
      'ask-question-1': { tool: 'request_user_input', args: { questions: [{ id: 'choice', header: 'Choice', question: 'Which one?', options: [{ label: 'One', description: 'The first.' }, { label: 'Two', description: 'The second.' }] }] }, reply: 'p11 answered' },
      'quote-footer-1': { reply: `p11 quoting\n\n${QUOTED}` },
      'bg-run-1': { tool: 'exec_command', args: { cmd: KEEPS_RUNNING, yield_time_ms: 1_000 }, delayMs: 8_000, reply: 'p11 started one' },
      'bg-run-2': { tool: 'exec_command', args: { cmd: KEEPS_RUNNING, yield_time_ms: 1_000 }, delayMs: 8_000, reply: 'p11 started another' },
      // #861: a command Codex asks before, of the main agent and of one it spawns.
      'approve-cmd-1': { tool: 'exec_command', args: ASKS_FIRST, reply: 'p11 approved' },
      'deny-cmd-1': { tool: 'exec_command', args: ASKS_FIRST, reply: 'p11 denied' },
      'after-deny-1': { reply: 'p11 carrying on' },
      'spawn-sub-1': { tool: 'spawn_agent', args: { message: 'p11 probe subask-cmd-1 go' }, reply: 'p11 spawned' },
      'subask-cmd-1': { tool: 'exec_command', args: ASKS_FIRST, reply: 'p11 sub done' },
      // #861: approved commands that run on, and two agents that ask at once.
      'approve-slow-1': { tool: 'exec_command', args: slowly(1), reply: 'p11 slow done' },
      'spawn-slow-1': { tool: 'spawn_agent', args: { message: 'p11 probe subask-slow-2 go' }, reply: 'p11 spawned' },
      'subask-slow-2': { tool: 'exec_command', args: slowly(2), reply: 'p11 sub done' },
      'spawn-two-1': { tool: 'spawn_agent', args: { message: 'p11 probe subask-slow-3 go' }, also: [{ message: 'p11 probe subask-slow-4 go' }], reply: 'p11 spawned two' },
      'subask-slow-3': { tool: 'exec_command', args: slowly(3), reply: 'p11 sub done' },
      'subask-slow-4': { tool: 'exec_command', args: slowly(4), reply: 'p11 sub done' },
      // #861: turned down with no question shown; the turn goes on meanwhile.
      'refused-cmd-1': { tool: 'exec_command', args: TURNED_DOWN, reply: 'p11 turned down', delayMs: 45_000 },
    }, (e) => { events.push(e) })
    port = await standIn.listen()
    if (/'/.test(dirs.work)) throw new Error('the work folder holds a quote')
    writeConfig(['approval_policy = "never"', 'sandbox_mode = "danger-full-access"'])
    const keep = process.platform === 'win32'
      ? ['PATH', 'PATHEXT', 'SystemRoot', 'windir', 'ComSpec', 'SystemDrive', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432', 'ProgramData', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'OS', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME']
      : ['PATH', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE']
    env = {}
    for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
    Object.assign(env, {
      HOME: dirs.home, USERPROFILE: dirs.home, APPDATA: dirs.appdata, LOCALAPPDATA: dirs.localappdata, CODEX_HOME: dirs.codex,
      TEMP: dirs.tmp, TMP: dirs.tmp, P11_PROBE_KEY: 'p11-probe-placeholder-not-a-key', ...NO_GIT_ASK,
    })
    if (process.platform !== 'win32') Object.assign(env, { TMPDIR: dirs.tmp, TERM: 'xterm-256color', XDG_CONFIG_HOME: path.join(dirs.home, '.config') })
    await startCodex([])
  }, F6_READY_MS + 30_000)

  /** Codex's settings: the stand-in model, the work folder trusted, and `rights`. */
  function writeConfig(rights: string[]): void {
    fs.writeFileSync(path.join(dirs.codex, 'config.toml'), [
      'model = "gpt-5.5"', 'model_provider = "p11probe"', 'check_for_update_on_startup = false',
      ...rights, '',
      '[features]', 'default_mode_request_user_input = true', 'multi_agent = true', '',
      '[notice]', 'hide_full_access_warning = true', '',
      // The offer of a newer model is marked as seen: it can come up after the composer is ready (CI run 51346224860).
      '[notice.model_migrations]', '"gpt-5.5" = "gpt-6-sol"', '',
      '[model_providers.p11probe]', 'name = "p11 probe"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "P11_PROBE_KEY"',
      'wire_api = "responses"', 'request_max_retries = 0', 'stream_max_retries = 0', '',
      `[projects.'${dirs.work}']`, 'trust_level = "trusted"', '',
    ].join('\n'))
  }

  /** Codex in the work folder with the recording hooks, at its ready composer
   *  (the screens before it answered). Its review of the hooks is owed at every
   *  start, as writeConfig leaves no trust record, and it can come up after the
   *  composer is ready and cover it (CI run 51395443022): so no start counts
   *  as ready before the review was answered. */
  async function startCodex(more: string[]): Promise<void> {
    started = false
    exited = null
    title = null
    const args = [...more, '-c', 'features.daemon_auto_start=false', ...codexHookConfigArgs(command)]
    const file = process.platform === 'win32' ? process.execPath : BIN
    const argv = process.platform === 'win32' ? [path.join(path.dirname(BIN), 'node_modules', '@openai', 'codex', 'bin', 'codex.js'), ...args] : args
    term = new Terminal({ cols: F6_COLS, rows: F6_ROWS, allowProposedApi: true, scrollback: 0 })
    term.onTitleChange((t) => { title = t })
    term.onData((d) => { child?.write(d) })
    child = startTerminal(spawnPty, file, argv, { name: 'xterm-256color', cols: F6_COLS, rows: F6_ROWS, cwd: dirs.work, env, ...f6PtyOptions().options })
    // The app's own reading of this run, as its terminal receives it.
    codexFacts.runScreen.open('tools', { cols: F6_COLS, rows: F6_ROWS, write: () => {}, current: () => true, clamp: (d) => d })
    titles = createCodexTitleWatch()
    child.onData((d) => { term?.write(d); titles.feed(d); codexFacts.runScreen.feed('tools', d); questionScreenOutput('tools') })
    // Only the running one: an ended one that reports late says nothing of it.
    const own = child
    child.onExit(({ exitCode }) => { if (child === own) exited = exitCode })
    const end = Date.now() + F6_READY_MS
    const answered = new Map<string, number>()
    const answer = (label: string, keys: string): boolean => {
      const n = answered.get(label) ?? 0
      if (n >= 6) return false
      answered.set(label, n + 1)
      write(keys)
      return true
    }
    /** Enter has gone on the review's Trust all. */
    let trusted = false
    while (Date.now() < end && exited === null) {
      await sleep(300)
      await settled()
      const text = screen().map((l) => l.text).join('\n')
      // Codex's review of the app's hooks: its second option, Trust all and continue.
      if (/Hooks need review/.test(text)) {
        const onTrustAll = /^\s*[\u203a\u00bb>]\s*2[.)]\s*Trust all/m.test(text)
        if (answer('hooks', onTrustAll ? '\r' : '\u001b[B')) { trusted ||= onTrustAll; await sleep(1_200); continue }
      }
      if (/Use existing model/i.test(text)) { if (answer('offer', /^\s*[\u203a\u00bb>]\s*\d[.)]\s*Use existing model/im.test(text) ? '\r' : '\u001b[B')) { await sleep(1_200); continue } }
      if (/trust the contents|allow Codex to work in this folder|Do you trust|Trust this folder/i.test(text)) { if (answer('trust', '\r')) { await sleep(1_200); continue } }
      if (/[Pp]ress [Ee]nter to continue/.test(text)) { if (answer('enter', '\r')) { await sleep(1_200); continue } }
      if (trusted && await ready(1_000)) { started = true; break }
    }
    note(`tools start: ${started ? 'the composer is ready' : `${howItStands(child)}: no ready composer`}; answered ${JSON.stringify(Object.fromEntries(answered))}`)
    if (!started) note(`tools screen: ${JSON.stringify(rowsShown())}`)
  }

  afterAll(async () => {
    // Codex's own command ends what it keeps running.
    try { if (exited === null) { write('/stop'); await sleep(500); write('\r'); await sleep(1_500) } } catch { /* ended */ }
    try { child?.kill() } catch { /* ended */ }
    forgetQuestionWatch('tools')
    codexFacts.runScreen.close('tools')
    await standIn?.close().catch(() => undefined)
    try { term?.dispose() } catch { /* gone */ }
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true })
      fs.writeFileSync(path.join(OUT, 'tools.json'), JSON.stringify({ version: VERSION, kind: KIND, os: OS_TAG, readings, events }, null, 2))
      if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [`## Questions and background commands: Codex ${VERSION} (${KIND}) on ${OS_TAG}`, '', ...readings.map((r) => `- ${JSON.stringify(r)}`), ''].join('\n'))
    }
    try { fs.rmSync(base, { recursive: true, force: true }) } catch { /* a leftover temp folder is harmless */ }
  }, 30_000)

  it('a question Codex asks: its PreToolUse names request_user_input, the app raises Needs you, and the answer\'s PostToolUse clears it', async () => {
    expect(started, notReady()).toBe(true)
    await say('ask-question-1')
    const call = await callOf('ask-question-1')
    record({ case: 'question: the call', call, rows: call ? undefined : rowsShown() })
    expect(call?.step, eventsOf('ask-question-1')).toBe('call')
    const pre = await until(() => recorded('PreToolUse', 'request_user_input'), 30_000)
    record({ case: 'question: hook events so far', events: records().map((r) => [r.hook_event_name, r.tool_name ?? null]) })
    expect(pre?.tool_name, JSON.stringify(rowsShown())).toBe(PROVE_RED ? WRONG : 'request_user_input')
    routeNew()
    expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
    const shown = await until(() => screen().some((l) => l.text.includes('Which one?')), 30_000)
    record({ case: 'question: on the screen', shown: shown === true, read: readCodexScreen(screen(), null, { title }).screen, rows: rowsShown() })
    expect(shown === true, PROVE_RED ? WRONG : JSON.stringify(rowsShown())).toBe(!PROVE_RED)
    // The answer is the person's: nothing is recorded as answered before the first Enter.
    expect(recorded('PostToolUse', 'request_user_input') !== null, PROVE_RED ? WRONG : 'no answer before an Enter').toBe(PROVE_RED)
    let post: Record<string, unknown> | null = null
    for (let i = 0; i < 4 && !post; i++) { write('\r'); post = await until(() => recorded('PostToolUse', 'request_user_input'), 5_000) }
    record({ case: 'question: answered', post: post !== null, events: records().map((r) => [r.hook_event_name, r.tool_name ?? null]), rows: post ? undefined : rowsShown() })
    expect(post, JSON.stringify(rowsShown())).not.toBeNull()
    routeNew()
    expect(pushes.at(-1), PROVE_RED ? WRONG : 'the answer clears it').toBe(PROVE_RED)
    expect(records().some((r) => r.hook_event_name === 'PermissionRequest'), 'a question asks no approval').toBe(PROVE_RED)
    const answered = await until(() => events.find((e) => e.run === 'ask-question-1' && e.step === 'answer') ?? null, 30_000)
    expect(answered?.step, eventsOf('ask-question-1')).toBe(PROVE_RED ? WRONG : 'answer')
  }, TOOL_CASE_MS)

  it('a reply that quotes Codex\'s background line counts no background terminal', async () => {
    expect(started, notReady()).toBe(true)
    await say('quote-footer-1')
    await until(() => screen().some((l) => l.text.includes('/stop to close')), 30_000)
    expect(await ready(30_000), JSON.stringify(rowsShown())).toBe(true)
    expect(screen().some((l) => l.text.includes(QUOTED)), JSON.stringify(rowsShown())).toBe(true)
    record({ case: 'a quoted line', count: codexBackgroundTerminals(screen()) })
    expect(codexBackgroundTerminals(screen()), JSON.stringify(rowsShown())).toBe(PROVE_RED ? 2 : 0)
  }, TOOL_CASE_MS)

  it.each([
    ['one command left running', 'bg-run-1', 1],
    ['a second command left running', 'bg-run-2', 2],
  ] as const)('%s: counted in the status row while the turn runs, and on Codex\'s own line after it', async (_name, run, want) => {
    expect(started, notReady()).toBe(true)
    await say(run)
    const call = await callOf(run)
    expect(call?.step, eventsOf(run)).toBe('call')
    const during = await until(() => (readCodexScreen(screen(), null, { title }).screen === 'busy' && codexBackgroundTerminals(screen()) === want ? rowsShown() : null), 30_000)
    record({ case: `${want} while the turn runs`, counted: during !== null, rows: during ?? rowsShown() })
    expect(during, JSON.stringify(rowsShown())).not.toBeNull()
    await until(() => events.find((e) => e.run === run && e.step === 'answer') ?? null, 30_000)
    expect(await ready(30_000), JSON.stringify(rowsShown())).toBe(true)
    await until(() => codexBackgroundTerminals(screen()) === want, 10_000)
    record({ case: `${want} after the turn`, count: codexBackgroundTerminals(screen()), rows: rowsShown() })
    expect(codexBackgroundTerminals(screen()), JSON.stringify(rowsShown())).toBe(PROVE_RED ? want + 1 : want)
  }, TOOL_CASE_MS)

  it('a narrow pane gives the number it still shows, or none', async () => {
    expect(started, notReady()).toBe(true)
    const got: Array<[number, number]> = []
    for (const cols of [40, 20, F6_COLS]) {
      child?.resize(cols, F6_ROWS)
      term?.resize(cols, F6_ROWS)
      await sleep(2_500)
      await settled()
      got.push([cols, codexBackgroundTerminals(screen())])
      record({ case: `narrow: ${cols} columns`, count: got[got.length - 1][1], rows: rowsShown() })
    }
    for (const [cols, count] of got) expect([0, 2], `${cols} columns: ${count}`).toContain(count)
    expect(got[got.length - 1][1], 'wide again').toBe(PROVE_RED ? 1 : 2)
  }, TOOL_CASE_MS)

  // #861: an approval Codex asks for keeps Needs you until it is answered, read
  // from its own hooks by the app's rule. Codex started again in the same folder,
  // asking before a command leaves its read-only sandbox.
  describe('an approval Codex asks for (#861)', () => {
    const ASKS = /Would you like to run the following command/i
    const asking = () => screen().some((l) => ASKS.test(l.text))
    /** The first record of `event` after the case began, of `agent` where one is named. */
    const since = (from: number) => (event: string, agent?: unknown) => records().slice(from).find((r) => r.hook_event_name === event && (agent === undefined || r.agent_id === agent)) ?? null
    const names = (from: number) => records().slice(from).map((r) => [r.hook_event_name, r.tool_name ?? null, r.agent_id ? 'agent' : 'main'])
    const answerIt = async (done: () => unknown): Promise<boolean> => {
      for (let i = 0; i < 4; i++) { write('\r'); if (await until(() => done(), 5_000)) return true }
      return false
    }

    beforeAll(async () => {
      try { if (exited === null) { write('/stop'); await sleep(500); write('\r'); await sleep(1_500) } } catch { /* ended */ }
      try { child?.kill() } catch { /* ended */ }
      await sleep(1_000)
      try { term?.dispose() } catch { /* gone */ }
      writeConfig(['approval_policy = "on-request"', 'approvals_reviewer = "user"', 'sandbox_mode = "read-only"'])
      await startCodex(codexWindowsSandboxArgs(process.platform === 'win32' ? 'unelevated' : null))
    }, F6_READY_MS + 60_000)

    it('of the main agent: Needs you from its PermissionRequest, and gone once it is answered', async () => {
      expect(started, notReady()).toBe(true)
      const from = records().length
      const after = since(from)
      await say('approve-cmd-1')
      expect(await until(() => after('PermissionRequest'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
      expect(await until(() => asking(), 30_000), JSON.stringify(rowsShown())).toBe(true)
      const answered = await answerIt(() => after('PostToolUse'))
      record({ case: 'approval: answered', answered, events: names(from), rows: answered ? undefined : rowsShown() })
      expect(answered, JSON.stringify(rowsShown())).toBe(true)
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'the answer clears it').toBe(PROVE_RED)
      // The turn's own end, waited for: the next case counts from after it.
      expect(await until(() => after('Stop'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
    }, TOOL_CASE_MS)

    it('Esc at it (declined): what Codex says of it, and the mark gone with no further prompt', async () => {
      expect(started, notReady()).toBe(true)
      const from = records().length
      const after = since(from)
      await say('deny-cmd-1')
      expect(await until(() => after('PermissionRequest'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
      expect(await until(() => asking(), 30_000), JSON.stringify(rowsShown())).toBe(true)
      await sleep(1_500)
      write(String.fromCharCode(27))
      expect(await until(() => !asking(), 15_000), JSON.stringify(rowsShown())).toBe(true)
      const gone = await until(() => pushes.at(-1) === false, 15_000)
      routeNew()
      record({ case: 'approval: after Esc, before any prompt', markUp: pushes.at(-1), events: names(from) })
      expect(gone === true, PROVE_RED ? WRONG : JSON.stringify([names(from), rowsShown()])).toBe(!PROVE_RED)
      const next = since(records().length)
      await say('after-deny-1')
      expect(await until(() => next('UserPromptSubmit'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'still gone').toBe(PROVE_RED)
      expect(await until(() => next('Stop'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
    }, TOOL_CASE_MS)

    it('of an agent it spawned: Needs you stays through the main agent\'s turn end, and goes once answered', async () => {
      expect(started, notReady()).toBe(true)
      const from = records().length
      const after = since(from)
      await say('spawn-sub-1')
      const call = await callOf('spawn-sub-1')
      record({ case: 'agent approval: the spawn', call })
      // A Codex that offers no tool to spawn one by has no such question here.
      if (call?.step === 'no-tool') return
      expect(call?.step, eventsOf('spawn-sub-1')).toBe('call')
      const asked = await until(() => after('PermissionRequest'), 60_000)
      record({ case: 'agent approval: asked', namesAnAgent: !!asked?.agent_id, events: names(from), rows: asked ? undefined : rowsShown(), stand: eventsOf('subask-cmd-1') })
      expect(asked, JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
      await until(() => after('Stop'), 30_000)
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'the main turn over and the agent still asking').toBe(!PROVE_RED)
      expect(await until(() => asking(), 30_000), JSON.stringify(rowsShown())).toBe(true)
      const answered = await answerIt(() => after('PostToolUse', asked!.agent_id))
      record({ case: 'agent approval: answered', answered, events: names(from), rows: answered ? undefined : rowsShown() })
      expect(answered, JSON.stringify(rowsShown())).toBe(true)
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'the answer clears it').toBe(PROVE_RED)
    }, TOOL_CASE_MS)

    // No version says a permission was given: an approved command that runs on
    // waits for nobody, and only the screen tells.
    const wrote = (n: number) => fs.existsSync(path.join(dirs.work, `p11-slow-${n}.txt`))
    /** Enter at the question until the screen leaves it. */
    const approve = async (): Promise<boolean> => {
      for (let i = 0; i < 4; i++) { write('\r'); if (await until(() => !asking(), 5_000)) return true }
      return false
    }

    it.each([['the main agent', 'approve-slow-1', 1], ['an agent it spawned', 'spawn-slow-1', 2]] as const)('an approved command of %s runs on: the mark goes while it still runs', async (_who, run, n) => {
      expect(started, notReady()).toBe(true)
      expect(await ready(60_000), JSON.stringify([title, rowsShown()])).toBe(true)
      const from = records().length
      const after = since(from)
      await say(run)
      const call = await callOf(run)
      if (call?.step === 'no-tool') return
      expect(await until(() => after('PermissionRequest'), 60_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
      expect(await until(() => asking(), 30_000), JSON.stringify(rowsShown())).toBe(true)
      await sleep(1_500)
      expect(await approve(), JSON.stringify(rowsShown())).toBe(true)
      const gone = await until(() => pushes.at(-1) === false, 12_000)
      record({ case: `running: ${run}`, gone: gone === true, wrote: wrote(n), events: names(from), rows: gone ? undefined : rowsShown() })
      expect(gone === true, PROVE_RED ? WRONG : JSON.stringify([names(from), rowsShown()])).toBe(!PROVE_RED)
      expect(wrote(n), 'the approved command is still running').toBe(PROVE_RED)
      expect(await until(() => wrote(n), 60_000), JSON.stringify(rowsShown())).toBe(true)
      await until(() => after('Stop'), 30_000)
      routeNew()
    }, TOOL_CASE_MS)

    it('two spawned agents ask, one after the other: the mark stands in between and at the second', async () => {
      expect(started, notReady()).toBe(true)
      expect(await ready(60_000), JSON.stringify([title, rowsShown()])).toBe(true)
      const from = records().length
      await say('spawn-two-1')
      const call = await callOf('spawn-two-1')
      if (call?.step === 'no-tool') return
      const requests = () => records().slice(from).filter((r) => r.hook_event_name === 'PermissionRequest')
      expect(await until(() => asking() && requests().length >= 2, 90_000), JSON.stringify([names(from), rowsShown()])).toBe(true)
      routeNew()
      expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
      await sleep(1_500)
      const before = pushes.length
      write('\r')
      await sleep(3_000)
      routeNew()
      record({ case: 'two agents: after the first answer', asking: asking(), pushes: pushes.slice(before), events: names(from), rows: rowsShown() })
      expect(asking(), JSON.stringify(rowsShown())).toBe(true)
      expect(pushes.slice(before).includes(false), PROVE_RED ? WRONG : 'the mark was never taken down').toBe(PROVE_RED)
      expect(await approve(), JSON.stringify(rowsShown())).toBe(true)
      const gone = await until(() => pushes.at(-1) === false, 15_000)
      record({ case: 'two agents: answered', gone: gone === true, events: names(from), rows: gone ? undefined : rowsShown() })
      expect(gone === true, PROVE_RED ? WRONG : JSON.stringify([names(from), rowsShown()])).toBe(!PROVE_RED)
      expect(wrote(3) || wrote(4), 'the approved commands are still running').toBe(PROVE_RED)
      await until(() => wrote(3) && wrote(4), 60_000)
      routeNew()
    }, TOOL_CASE_MS)

    // The way round the guide gives: no event and no screen says this call is
    // over. Codex started again, with a hook of the user's own in its folder.
    describe('turned down by a hook of your own', () => {
      beforeAll(async () => {
        try { child?.kill() } catch { /* ended */ }
        await sleep(1_000)
        try { term?.dispose() } catch { /* gone */ }
        const own = path.join(base, 'own-hook')
        fs.mkdirSync(own, { recursive: true })
        fs.writeFileSync(path.join(own, CODEX_HOOK_SCRIPT), OWN_HOOK)
        if (process.platform === 'win32') fs.writeFileSync(path.join(own, CODEX_HOOK_WRAPPER), `@echo off\r\n"${process.execPath}" "%~dp0${CODEX_HOOK_SCRIPT}"\r\n`)
        fs.writeFileSync(path.join(dirs.codex, 'hooks.json'), JSON.stringify({ hooks: { PermissionRequest: [{ matcher: '', hooks: [{ type: 'command', command: codexHookCommand(own, process.platform, false), timeout: 30 }] }] } }))
        writeConfig(['approval_policy = "on-request"', 'approvals_reviewer = "user"', 'sandbox_mode = "read-only"'])
        await startCodex(codexWindowsSandboxArgs(process.platform === 'win32' ? 'unelevated' : null))
      }, F6_READY_MS + 60_000)

      it('no question is shown, and the mark goes once a letter is typed and deleted', async () => {
        expect(started, notReady()).toBe(true)
        const from = records().length
        const after = since(from)
        await say('refused-cmd-1')
        expect(await until(() => after('PermissionRequest'), 30_000), JSON.stringify([names(from), rowsShown()])).not.toBeNull()
        routeNew()
        expect(pushes.at(-1), PROVE_RED ? WRONG : 'Needs you is raised').toBe(!PROVE_RED)
        // Codex has told the model the call was turned down.
        const told = await until(() => events.find((e) => e.run === 'refused-cmd-1' && e.step === 'answer') ?? null, 30_000)
        expect(told?.step, JSON.stringify([eventsOf('refused-cmd-1'), rowsShown()])).toBe('answer')
        // Past the reads a new question gets: none has seen one.
        await sleep(8_000)
        routeNew()
        record({ case: 'turned down: before the letter', markUp: pushes.at(-1), events: names(from), rows: rowsShown() })
        expect(asking(), JSON.stringify(rowsShown())).toBe(false)
        expect(pushes.at(-1), PROVE_RED ? WRONG : 'turned down with no question shown, and still marked').toBe(!PROVE_RED)
        write('a')
        await sleep(200)
        write(String.fromCharCode(127))
        const gone = await until(() => pushes.at(-1) === false, 10_000)
        record({ case: 'turned down: after a letter typed and deleted', gone: gone === true, rows: rowsShown() })
        expect(gone === true, PROVE_RED ? WRONG : JSON.stringify([names(from), rowsShown()])).toBe(!PROVE_RED)
        expect(fs.existsSync(path.join(dirs.work, 'p11-turned-down.txt')), 'the call never ran').toBe(PROVE_RED)
        // The turn's own end, so the stand-in's late reply is not left waiting.
        await until(() => after('Stop'), 60_000)
      }, TOOL_CASE_MS)
    })
  })
})

// Check 11 (2.1.3-beta.42, #852): in its own module.
describeCodexRights({ bin: BIN, version: VERSION, kind: KIND, osTag: OS_TAG, out: OUT, live: LIVE, proveRed: PROVE_RED, note, ptyOptions: f6PtyOptions })
