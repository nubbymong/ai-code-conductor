/**
 * Remote step 1's device check (plan 2.1.3-beta.17, section A2, rule 35):
 * the app's own remote-helper code, under Node, against a
 * real Linux host over real ssh, with key sign-in only. From 2.1.3-beta.29
 * (plan section 5.7, step L5.8) also a real Mac host: the
 * remote-helper-e2e-macos job runs it there, with the Mac row's helper and
 * fake CLI, each signed ad hoc, and zsh as the account's login shell.
 *
 * Where it runs: the dispatch-only `remote-helper-e2e` job of ci.yml (a
 * localhost sshd on GitHub's Linux runner: no host and no secret), and, for a
 * host line, from a test PC that has only ssh and scp, with that job's
 * artifact as its helper and fake CLI. It is not part of any other suite:
 * vitest.config.ts does not include tests/live, so it runs only as
 *   npx vitest run --config vitest.live.config.ts tests/live/remote-helper-device.live.ts --retry=0
 * and it fails, never skips, when what it needs is not given.
 *
 * What it takes, from the environment (no secret anywhere):
 *   REMOTE_HELPER_HOSTS     a JSON file: { "host": ..., "user": ..., "port": ... }
 *   REMOTE_HELPER_BIN       the leg's helper: the static Linux one, or a Mac one signed
 *                           ad hoc (the job's build, or its artifact)
 *   REMOTE_HELPER_MANIFEST  its manifest, written by scripts/write-helper-manifest.mjs
 *                           as for the installer (the job's, or its artifact's)
 *   REMOTE_HELPER_FAKE_CLI  aicc-fake-cli for the leg's system; it is copied to a temporary
 *                           folder on the host for the session steps and removed after
 *   REMOTE_HELPER_EXPECT_RC '1' where the account's rc files were set up by the job:
 *                           a line printed by ~/.bashrc, and AICC_RC_MARK and a
 *                           `claude` on PATH that only an interactive login shell sees
 *   REMOTE_HELPER_OUT       a folder for the readings (optional)
 *   REMOTE_HELPER_ROW, REMOTE_HELPER_ARCH, REMOTE_HELPER_RC_FILE, REMOTE_HELPER_TARGET
 *                           the leg (2.1.3-beta.29): its row of the helper table and
 *                           the host's expected answers (tests/live/host-tools.ts);
 *                           in CI each is given, on a host line none is needed for
 *                           Linux x86-64
 *   REMOTE_HELPER_OTHER_BIN, REMOTE_HELPER_OTHER_MANIFEST
 *                           another build of the helper (the same source at
 *                           another version) and its manifest, for the attach
 *                           from a bridge of another build (2.1.3-beta.19);
 *                           on the CI runner, when not given, the file builds
 *                           it itself from helper/ with the job's toolchain
 *
 * In order: Add (the question, then probe, upload by standard input, the hash
 * against the manifest, version, self-test); a second install's Remove
 * refused by the owner marker; (2.1.3-beta.19 section 3) a tab's start
 * reading its account through the helper's field mode beside its host reads,
 * from a file of the run's own in the device folder: the string at the key,
 * also with a $HOME reached through a link above it, a link followed,
 * nothing for a missing key or file; a session holding the fake CLI through the
 * login shell on the launch a Claude Code tab gets from its provider package
 * (bytes in, output out, what the rc file exported, the package's CLI
 * variable and the terminal's light or dark scheme; from 2.1.3-beta.18, its
 * own settings.json and mcp.json in its own folder on the host, 0700 and
 * 0600, naming the helper's modes and nothing of the app's computer, and the
 * folder gone once its holder ended), its link's
 * ssh killed at rest and the tab back on a new link; a shell session: a
 * resize read back by `stty`, then 20,000 lines printed while its bridge on
 * the host is stopped, its link's ssh killed, and the tab back with the
 * holder's replay, each line once; (2.1.3-beta.26) a
 * Terminal only tab's launch: its login shell, interactive, in the home
 * folder with the rc files read, no session folder written, ended by exit;
 * a partner terminal's: its login shell in the session's folder with nothing
 * typed; a partner whose folder is not there: launched again in the home
 * folder, the tab told so; a Terminal only tab whose post-connect command attaches to a tmux
 * session started elsewhere (D20): attached, typed into, detached back to an
 * interactive shell with the command's variable gone, the command on no
 * wrapper's command line, and the tmux session still running after the tab
 * closed (needs tmux on the host; the CI job installs it); a Terminal only
 * tab whose post-connect command (a single program, then a loop: the #485
 * recheck) is stopped by Ctrl-C: an interactive shell in the home folder,
 * the tab not ended; one whose command exits: the tab ends with its status;
 * (ADR-030 D8) a Claude Code tab whose config has a
 * post-connect command: the command first, in the home folder, then the
 * fake CLI in the session's folder with what the command exported, the
 * command's variable gone and the command on no command line; one whose
 * command fails, or is stopped by Ctrl-C in a loop: no CLI, one line saying
 * why, and an interactive shell in its place;
 * a tab in a project folder of a git
 * checkout (2.1.3-beta.18): the project's and the checkout root's hooks in its
 * settings before the app's, and a settings file that is a link not read;
 * project files that are open to others, over the bound or (where sudo runs
 * with no password, as on the CI runner) another user's, each not read with
 * one log line; a tab in the home folder: no project or checkout file read
 * there, and (on the CI runner only) the user's own settings file read as
 * Claude Code reads it when it is a link, then put back as it was;
 * a tab's status line, hook events and tool calls (2.1.3-beta.18 section 3.2,
 * with the helper of section 3.1): the commands its settings.json and
 * mcp.json name, run on the host as Claude Code runs them, reach the app's
 * side of the tab (a status strip, a hook sink and a tool host that answers
 * each call with the tab it was served for), each once; its link's ssh then
 * killed and its new link held back until the holder let the old one go:
 * the statuses, the hook events and a tool call made meanwhile arrive once
 * the tab is back (the newest status only, the events in order, the call
 * answered by the app), and all three cross again after; two tabs on the
 * same machine at once, each one's status line, hook event and tool call on
 * its own tab only; each closed tab's hook state ended once, for its own id;
 * a running tab's folder kept by its end's removal while its holder has a
 * record (`held`), and a Check that removes a session folder whose holder is
 * gone and keeps the running tab's, naming both; the list
 * the app takes at start-up removing no folder (it did
 * from 2.1.3-beta.19 section 6.3 to 2.1.3-beta.24), and the next Check
 * removing that folder, named;
 * each closed tab's holder ended (term.end);
 * (2.1.3-beta.19 section 1.2, with section 1.1's helper) a 3 s clock session
 * ended by its clock, and an until-ended one that outlives it with no
 * connection, stays listed as until-ended, attaches again with its replay
 * and launches nothing (the host reads and the account read run again),
 * takes a status, a hook event and a tool call, and is
 * ended by End (term.end over a link of its own, then its folder); an
 * until-ended one whose holder's tree is killed on the host, which the tab
 * says is over at its first try and the list then names no more; a list and
 * an attach to an until-ended holder from a bridge of another build (an app
 * update that changed the helper: a second build of the same source at another
 * version, REMOTE_HELPER_OTHER_BIN and REMOTE_HELPER_OTHER_MANIFEST or, on the
 * CI runner, built by this file, installed by a Check as an update's would),
 * the first build's helper folder kept by that Check while its holder has a
 * record, and removed by the next Check once none has (2.1.3-beta.19);
 * (2.1.3-beta.21, probe PH1) a tab's picture into its session folder on the
 * host by file.put, read back there by its hash and gone after its end, and
 * on a link of the test's own the caps, a bad hash and a stalled upload
 * leaving nothing, and the holder's end removing the folder;
 * Remove; nothing left under ~/.aicc and no helper process of the
 * run left. The test's own execs read only what their command prints (an rc
 * file prints first).
 */
import { describe, it, expect, beforeAll, afterAll, onTestFinished } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'child_process'
import { createHash, randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { stripVTControlCharacters } from 'util'
import { RemoteMachines, type MachineStore, type RemoteMachineRecord } from '../../src/main/remote-helper/machines'
import { nodeSshRunner, execArgv, sshEnv, newNonce, readScriptResult, runScript, afterHashLine, openScriptStream, type SshRunner, type SshTarget } from '../../src/main/remote-helper/ssh-exec'
import { POST_CONNECT_CLI_WRAPPER, RemoteHelperPty, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec, remoteSessionId, tokenStartSpec, type RemoteLaunchPlan } from '../../src/main/remote-helper/session'
import { HolderConnection, openHolderLinks } from '../../src/main/session-helper/connection'
import { HelperHealthCollector } from '../../src/main/helper-health'
import { createMachineUsageReader } from '../../src/main/helper-usage'
import { PASTE_CHANNEL, PASTE_CHUNK_WAIT_MS, PASTE_PICTURE_MAX, PASTE_SESSION_MAX, encodeJsonFrame, encodeRawFrame, readRecord } from '../../src/main/session-helper/protocol'
import { askHookListen } from './hook-port'
import { checkConversationFiles } from './conversation-files'
import { plainTerminalOf, remoteLaunchOf, type RemoteSignalDeps } from '../../src/main/remote-helper'
import { pidIn } from '../helpers/started-processes'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../src/main/providers/claude/remote-launch'
import { PLUGIN_FLAT_NAMES, PLUGIN_SKILLS, PLUGIN_TREE, STAGED_SKILL_MARK } from '../../src/main/canvas/canvas-plugin-text'
import { codexRemoteLaunch, CODEX_REMOTE_ACCOUNTS } from '../../src/main/providers/codex/remote-launch'
import { submitToCodexComposer } from '../../src/main/providers/codex/composer-submit'
import { readBundledHostHelper, type BundledHostHelper } from '../../src/main/remote-helper/manifest'
import { hostTools, legOf, legTarget } from './host-tools'
import { listKept, untilEnded } from '../../src/main/remote-helper/kept'
import { fieldAnswerOf, readHostForStart, type HostAccountRead } from '../../src/main/remote-helper/host-reads'
import { readLimitsObject, type HelperLimitsReport } from '../../src/shared/helper-limits'
import { _resetMachineLimitsForTest } from '../../src/main/remote-helper/machine-limits'
import { windowShown } from '../../src/shared/usage-labels'
import { drawnFromLimits } from './drawn-limits'
import { holderLabel, scriptCommand, scriptText } from '../../src/main/remote-helper/scripts'
import { accountFolder, accountLaunchFolder, accountSettingsMergeOf, accountSettingsReadOf, prepareAccountFolder, readMachineAccounts, signOutListOnMachine, signOutOnMachine, userSettingsReadOf } from '../../src/main/remote-helper/host-accounts'

const need = (name: string): string => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set: this check needs it (see the file's header)`)
  return v
}

const OUT = process.env.REMOTE_HELPER_OUT
const readings: Record<string, unknown> = {}
/** The leg this run is on (its row, the host's expected answers, its rc
 *  file) and the host's own commands for its system (tests/live/host-tools.ts). */
const LEG = legOf()
const TOOLS = hostTools(LEG)
/** A picture's bytes: its type's own first bytes, then random ones. From helper
 *  0.5.0 (MACP41) a Mac checks them (`wrong-type`), so every system is sent a
 *  real PNG or JPEG signature; the rest is as random as it was. */
const PNG_HEAD = Buffer.from('89504e470d0a1a0a', 'hex')
const JPEG_HEAD = Buffer.from('ffd8ff', 'hex')
const pictureBytes = (head: Buffer, n: number): Buffer => Buffer.concat([head, randomBytes(Math.max(0, n - head.length))])
/** What the session's picture folder holds after a stored picture: a Mac keeps
 *  no name for it (it is put on the pasteboard, helper 0.5.0), the others the
 *  picture itself. */
const KEEPS_NAMES = LEG.os !== 'Darwin'
const note = (k: string, v: unknown) => { readings[k] = v }

let target: SshTarget
let helper: BundledHostHelper
let fakeCli: string
let remoteFakeDir = ''
/** A bridge the replay step stopped on the host, until it is let go. */
let stoppedBridge = ''
const runner = nodeSshRunner(() => 'ssh')
const expectRc = process.env.REMOTE_HELPER_EXPECT_RC === '1'

function memoryStore(): MachineStore {
  let v: unknown = null
  return { read: () => v, write: (x) => { v = JSON.parse(JSON.stringify(x)) } }
}

/** The line the test's own execs print before their command: what an rc file
 *  prints comes before it, and only what comes after it is read. */
const OWN = 'AICC-E2E-OWN'

/** The fake CLI's answer to `argv`: its count, then each argument in hex. */
const ARGV_LINE = /argv (\d+): ([0-9a-f,]*)\r?\n/

/** One plain ssh exec for the test's own steps (not the app's): the same
 *  fixed options. `out` is the command's own output, after OWN. */
function sshRun(command: string, input?: Buffer): { code: number | null; out: string; err: string } {
  const args = execArgv(target, { version: null }, `echo ${OWN}; ${command}`)
  const r = spawnSync('ssh', args, { input: input ?? Buffer.alloc(0), env: sshEnv(process.env), timeout: 60_000, maxBuffer: 16 * 1024 * 1024 })
  const raw = String(r.stdout ?? '').replace(/\r\n/g, '\n')
  const at = raw.indexOf(`${OWN}\n`)
  return { code: r.status, out: at >= 0 ? raw.slice(at + OWN.length + 1) : '', err: String(r.stderr ?? '') }
}

/** The tab's logs, kept for the readings and read by the re-attach checks. */
const sessionLogs: string[] = []
const sessionLog = (line: string) => { sessionLogs.push(line); note(`session-log-${sessionLogs.length}`, line) }

async function until(what: string, ok: () => boolean, ms = 30_000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}

let installs = 0
let inUse = 0
/** What the machine list logged (a Check's sweep line is read). */
const machineLogs: string[] = []
function machinesWith(store: MachineStore): RemoteMachines {
  installs++
  return new RemoteMachines({ runner, store, bundled: async () => ({ ok: true, helpers: [helper] }), inUse: () => inUse, log: (m) => { machineLogs.push(m); note(`log-${installs}-${Object.keys(readings).length}`, m) } })
}

/** The CI job's own runner (a localhost sshd on GitHub's Linux runner): the
 *  only place this file changes the account's own ~/.claude, and where sudo
 *  must run with no password. A host line from a test PC never does either. */
const onRunner = (): boolean => process.env.GITHUB_ACTIONS === 'true' && (target.host === '127.0.0.1' || target.host === 'localhost')

/** A settings file's text whose one hook, on Stop, runs `echo <word>`. */
const hookText = (word: string): string => JSON.stringify({ hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: `echo ${word}` }] }] } })

let machines: RemoteMachines
/** The machine list that last installed a helper there (the update case's),
 *  whose record names the helper folder on the host now; Remove goes through it. */
let current: RemoteMachines | undefined
let machine: RemoteMachineRecord
/** How many entries ~/.aicc held before the run (another install's folders stay). */
let aiccBefore = '0'
/** Whether the holders' run folder, /tmp/aicc-<uid>, was there before the run. */
let runDirBefore = ''

/** Poll a host command until it prints `want`. */
async function untilHost(what: string, command: string, want: string, ms = 10_000): Promise<void> {
  const start = Date.now()
  for (;;) {
    const got = sshRun(command).out.trim()
    if (got === want) return
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what} (last: ${got})`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** A made-up setup token. Its `tail` is what is looked for where the value must not be. */
const madeUpToken = (): { tail: string; value: string } => {
  const tail = randomBytes(48).toString('base64url')
  return { tail, value: `sk-ant-oat01-${tail}` }
}

/** A token start's program, sh text: what it was given (words and the value's hash, never the value), whether the terminal is
 *  its own, its holder, then a line at a time until `bye`. */
const tokenProgram = (mark: string): string => [
  `: ${mark}`,
  'trap \'echo caught-int\' INT',
  'case "${CLAUDE_CODE_OAUTH_TOKEN-}" in sk-ant-oat01-*) echo token-given ;; *) echo token-missing ;; esac',
  `printf %s "\${CLAUDE_CODE_OAUTH_TOKEN-}" | ${TOOLS.sha256}`,
  'echo "carrier:${AICC_SETUP_TOKEN-gone} other:${ANTHROPIC_API_KEY-gone}"',
  'set -- $(ps -o pgid= -o tpgid= -p $$)',
  'if [ "$2" = "$1" ]; then echo group-terminal; else echo "group-apart $1 $2"; fi',
  'echo "holder $PPID"',
  'echo ready-to-read',
  'while :; do if read -r line; then echo "got:$line"; if [ "$line" = bye ]; then exit 7; fi; else sleep 1; fi; done',
].join('; ')

/** One token start held by the real helper: what it showed, how it ended, and the command that counts its program there. */
function tokenTab(appPtyId: string, m: RemoteMachineRecord, spec: ReturnType<typeof tokenStartSpec>, token: { tail: string; value: string }, mark: string) {
  inUse = 1
  const pty = new RemoteHelperPty({ appPtyId, machine: m, installId: machines.installId(), runner, spec, log: sessionLog })
  const run = { pty, ...token, out: '', code: undefined as number | undefined, gone: `pgrep -f -- '${mark.replace('aicc', '[a]icc')}' | wc -l` }
  pty.onData((data) => { run.out += data })
  pty.onExit(({ exitCode }) => { run.code = exitCode })
  return run
}
type TokenTab = ReturnType<typeof tokenTab>

/** The tab ends and gives its place back. */
async function tokenTabOver(run: TokenTab): Promise<void> {
  run.pty.kill()
  await run.pty.ended
  inUse = 0
}

/** What a token tab showed, with the value taken out: the only form of it a failure text or an assertion gets. */
const tokenTabShown = (run: TokenTab): string => run.out.split(run.tail).join('(value)')

/** A wait on a token tab that ran out, with what the tab last showed, as words. */
const tokenTabFailure = (run: TokenTab, err: Error): Error => {
  const words = stripVTControlCharacters(tokenTabShown(run)).replace(/[^\x20-\x7e\n]+/g, ' ').trim()
  return new Error(`${err.message}; the tab last showed: ${words.slice(-600)}`)
}
const tokenTabShows = (run: TokenTab, what: string, ok: () => boolean): Promise<void> => until(what, ok).catch((err: Error) => { throw tokenTabFailure(run, err) })

/** A start up to where its program waits for a line; where it does not get there, its tab is ended. */
async function tokenTabReady(run: TokenTab, under: string): Promise<void> {
  await until(`the program under ${under}`, () => run.out.includes('ready-to-read')).catch(async (err: Error) => {
    await tokenTabOver(run)
    throw tokenTabFailure(run, err)
  })
}

/** What every token start's program is held to: exactly this value, no carrier, what outranks it gone, the terminal its own;
 *  Ctrl+C reaches it; it ends with its own status; and the value is never on the screen. */
async function tokenProgramHolds(run: TokenTab, under: string): Promise<void> {
  await tokenTabReady(run, under)
  for (const line of ['token-given', createHash('sha256').update(run.value).digest('hex'), 'carrier:gone other:gone', 'group-terminal']) expect(tokenTabShown(run), under).toContain(line)
  run.pty.write('\x03')
  await tokenTabShows(run, `Ctrl+C under ${under}`, () => run.out.includes('caught-int'))
  run.pty.write('bye\r')
  await tokenTabShows(run, `the end under ${under}`, () => run.code !== undefined)
  expect(run.code, under).toBe(7)
  expect(run.out.includes(run.tail), 'the value on the screen').toBe(false)
}

/** Sh text for the machine's own sh, whatever login shell the account has (fish and tcsh among them). */
const viaSh = (script: string): string => {
  if (/['!\n]/.test(script)) throw new Error('a login shell outside the sh family would read this script otherwise')
  return `/bin/sh -c '${script}'`
}

/** Looks on the host for a made-up value while the program that has it runs: the arguments of every process there, then the
 *  account's own folders and the temporary folder. The value goes to the search on its standard input, so the search carries
 *  it on no command line; a file of the test's own proves the search reads. Answers how many lines of processes it read. */
function lookOnHostFor(tail: string): number {
  const processes = sshRun('ps -A -o args=')
  expect(processes.code, processes.err).toBe(0)
  expect(processes.out.includes('aicc-helper'), 'the helper in the list of processes').toBe(true)
  expect(processes.out.includes(tail), 'the value on a process\'s command line').toBe(false)
  const control = `aicc-e2e-control-${Date.now().toString(36)}`
  const search = (pattern: string) => sshRun(viaSh('grep -rlF -D skip -f - "$HOME/.aicc" "$HOME/.claude" "${TMPDIR:-/tmp}" 2>/dev/null; true'), Buffer.from(`${pattern}\n`)).out.trim()
  try {
    sshRun(`printf %s ${control} > "$HOME/.aicc/aicc-e2e-control"`)
    expect(search(control)).toContain('aicc-e2e-control')
    expect(search(tail)).toBe('')
  } finally {
    sshRun('rm -f -- "$HOME/.aicc/aicc-e2e-control"')
  }
  return processes.out.split('\n').length
}

/**
 * Another build of the helper, for the update that changed it (2.1.3-beta.19
 * section 1.2): REMOTE_HELPER_OTHER_BIN and REMOTE_HELPER_OTHER_MANIFEST when
 * given (a host line's artifacts). On the CI runner, built here when they are
 * not: a copy of this checkout's whole helper/ folder, all but its build
 * output (target/), at another version (`<version>-e2e` in the copy's
 * Cargo.toml and Cargo.lock), with the toolchain and target the job installed
 * and --locked, in a folder of the run's own, and its manifest written by the
 * packaging's own writer (scripts/write-helper-manifest.mjs). The whole folder,
 * not a list of its files: a source file can read another of its folders at
 * compile time (tray.rs's include_bytes! of assets/tray/), and a copy without
 * that folder does not build. Its .cargo/config.toml comes too, as cargo reads
 * it in the job's own build; its tables name Windows MSVC and 32-bit ARM musl
 * targets only, so a Linux or Mac leg's build does not change.
 * Anywhere else it fails, never skips, without them.
 */
async function otherBuild(): Promise<{ manifest: string; file: string }> {
  const given = { manifest: process.env.REMOTE_HELPER_OTHER_MANIFEST, file: process.env.REMOTE_HELPER_OTHER_BIN }
  if (given.manifest && given.file) return { manifest: given.manifest, file: given.file }
  if (!onRunner()) return { manifest: need('REMOTE_HELPER_OTHER_MANIFEST'), file: need('REMOTE_HELPER_OTHER_BIN') }
  const src = path.join(__dirname, '../../helper')
  const otherDir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'aicc-other-build-'))
  // Removed when the test that asked for it ends: its Checks upload from it until then.
  onTestFinished(() => { if (path.basename(otherDir).startsWith('aicc-other-build-')) fs.rmSync(otherDir, { recursive: true, force: true }) })
  // The job's own build is in helper/target, which the copy leaves out (the
  // copy's build has its own, below); the only build output the folder holds.
  const buildOutput = new Set(['target'])
  fs.cpSync(src, otherDir, { recursive: true, filter: (from) => !buildOutput.has(path.relative(src, from)) })
  const toml = fs.readFileSync(path.join(otherDir, 'Cargo.toml'), 'utf8')
  const version = /^version = "([^"]+)"$/m.exec(toml)![1]
  const bumped = `${version}-e2e`
  const pkg = `\nversion = "${version}"\n`
  const own = `name = "aicc-helper"\nversion = "${version}"\n`
  const lock = fs.readFileSync(path.join(otherDir, 'Cargo.lock'), 'utf8')
  // Exactly one of each: the package's own version line, and its entry in the lock.
  expect([toml.split(pkg).length, lock.split(own).length]).toEqual([2, 2])
  fs.writeFileSync(path.join(otherDir, 'Cargo.toml'), toml.replace(pkg, `\nversion = "${bumped}"\n`))
  fs.writeFileSync(path.join(otherDir, 'Cargo.lock'), lock.replace(own, `name = "aicc-helper"\nversion = "${bumped}"\n`))
  // The leg's own target and row: the same file kind as the helper the job built.
  const rustTarget = legTarget()
  const built = spawnSync('cargo', ['build', '--locked', '--release', '--target', rustTarget, '--bin', 'aicc-helper'], {
    cwd: otherDir, env: { ...process.env, CARGO_TARGET_DIR: path.join(otherDir, 'target') }, encoding: 'utf8', timeout: 600_000, maxBuffer: 16 * 1024 * 1024,
  })
  note('other-build', { version: bumped, status: built.status, error: built.error?.message ?? null, stderr: String(built.stderr ?? '').slice(-4000) })
  if (built.status !== 0) throw new Error(`the other build failed (${built.error?.message ?? `exit ${built.status}`}): ${String(built.stderr ?? '').slice(-600)}`)
  const file = path.join(otherDir, 'target', rustTarget, 'release', 'aicc-helper')
  // A Mac row's file must carry a code signature (the app's Mach-O check), so
  // it is signed ad hoc, as the job signs its own build (plan section 5.6).
  if (LEG.os === 'Darwin') {
    const signed = spawnSync('codesign', ['--force', '--sign', '-', file], { encoding: 'utf8', timeout: 120_000 })
    note('other-build-signed', { status: signed.status, error: signed.error?.message ?? null, stderr: String(signed.stderr ?? '').slice(-600) })
    if (signed.status !== 0) throw new Error(`the other build was not signed (${signed.error?.message ?? `exit ${signed.status}`}): ${String(signed.stderr ?? '').slice(-600)}`)
  }
  const { hostHelperManifest } = await import('../../scripts/write-helper-manifest.mjs')
  const { HOST_HELPERS } = await import('../../scripts/verify-bundled-helper.mjs')
  const packaged = HOST_HELPERS.find((h: { id: string }) => h.id === LEG.row.id)
  if (!packaged) throw new Error(`the packaging script lists no host helper for the ${LEG.row.id} leg`)
  const made = hostHelperManifest({ [packaged.source]: fs.readFileSync(file) }, fs.readFileSync(path.join(otherDir, 'Cargo.toml'), 'utf8'), { onlyPresent: true })
  if (made.problems.length > 0 || !made.text) throw new Error(`the other build's manifest was not written: ${made.problems.join('; ')}`)
  const manifest = path.join(otherDir, 'manifest.json')
  fs.writeFileSync(manifest, made.text)
  return { manifest, file }
}

// ── a tab's status line, hook events and tool calls (2.1.3-beta.18 section 3.2) ──

type StatusLine = Parameters<RemoteSignalDeps['status']>[1]
type HookEvent = Parameters<RemoteSignalDeps['event']>[1]
/** What reached the app's side, by tab: one set for every tab, as the app has
 *  one (ipc/remote-machines-handlers.ts). */
const got = {
  status: [] as Array<{ id: string; line: StatusLine }>,
  events: [] as Array<{ id: string; e: HookEvent }>,
  served: [] as Array<{ id: string; provider: string }>,
  /** Each tab whose run ended (its hook state goes), by id. */
  ended: [] as string[],
  /** Each start's account read (2.1.3-beta.19 section 3), by tab. */
  accounts: [] as Array<{ id: string; read: HostAccountRead }>,
  /** Each answer of the limits read (PARI42 PR 8), by tab. */
  limits: [] as Array<{ id: string; report: HelperLimitsReport }>,
}
/** The app's side of a tab, with no Electron: a status strip and a hook sink
 *  that keep what they are given, and a tool host that answers each call with
 *  the tab and provider its stream was served for and the word it was sent. */
const signals: RemoteSignalDeps = {
  toolsServed: () => true,
  status: (id, line) => { got.status.push({ id, line }) },
  event: (id, e) => { got.events.push({ id, e }) },
  serve: (id, provider, link) => {
    got.served.push({ id, provider })
    link.take((m) => {
      if (Array.isArray(m) || typeof m.method !== 'string' || m.id === undefined) return
      const word = (m.params as { arguments?: { word?: unknown } } | undefined)?.arguments?.word
      link.send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `served for ${id} as ${provider}: ${String(word)}` }] } })
    }, () => { /* the stream ended */ })
    return true
  },
  ended: (id) => { got.ended.push(id) },
  account: (id, read) => { got.accounts.push({ id, read }) },
  limits: (id, report) => { got.limits.push({ id, report }) },
}
const statusOf = (id: string) => got.status.filter((s) => s.id === id).map((s) => s.line)
const accountsOf = (id: string) => got.accounts.filter((a) => a.id === id).map((a) => a.read)
const eventsOf = (id: string) => got.events.filter((x) => x.id === id).map((x) => x.e)
const servedFor = (id: string) => got.served.filter((s) => s.id === id)

/** A status as Claude Code writes it on its status line command's standard
 *  input: another session's id and paths on the host, and a field outside the
 *  keep-list, beside what the strip shows. */
const statusPayload = (name: string, n: number) => ({
  session_id: 'not-this-tab', transcript_path: '/home/someone/.claude/projects/x/t.jsonl', cwd: '/home/someone',
  model: { id: `e2e-model-${n}`, display_name: `${name} ${n}` },
  context_window: { used_percentage: 10 + n, context_window_size: 200000, current_usage: { input_tokens: 1000 * n, output_tokens: 10 * n } },
  cost: { total_cost_usd: n / 100 },
  rate_limits: { five_hour: { used_percentage: 20 + n, resets_at: 1_900_000_000 } },
  not_kept: { secret: 'never kept' },
})

/** 2.1.3-beta.25 plan phase 3: Codex's one session file for `conversation`,
 *  as Codex writes it, the conversation's text among its lines (which the
 *  hook mode never posts). */
const codexRollout = (conversation: string): string => [
  { timestamp: '2026-12-02T00:59:00.000Z', type: 'session_meta', payload: { id: conversation, cwd: '/home/someone/work', instructions: 'secret instructions' } },
  { timestamp: '2026-12-02T00:59:01.000Z', type: 'event_msg', payload: { type: 'task_started', model_context_window: 258400 } },
  { timestamp: '2026-12-02T00:59:01.100Z', type: 'turn_context', payload: { cwd: '/home/someone/work', model: 'gpt-5.5', effort: 'high', summary: 'auto' } },
  { timestamp: '2026-12-02T00:59:02.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'a secret question' }] } },
  { timestamp: '2026-12-02T01:00:00.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 12000, cached_input_tokens: 4000, output_tokens: 3000, reasoning_output_tokens: 1000, total_tokens: 15000 }, last_token_usage: { input_tokens: 9000, output_tokens: 1000 }, model_context_window: 200000 }, rate_limits: { limit_id: 'codex', plan_type: 'plus', primary: { used_percent: 12.4, window_minutes: 300, resets_at: 1764640000 }, secondary: { used_percent: 40.6, window_minutes: 10080, resets_at: 1765000000 } } } },
  { timestamp: '2026-12-02T01:00:01.000Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'the answer' }] } },
].map((l) => JSON.stringify(l)).join(String.fromCharCode(10)) + String.fromCharCode(10)

/** A runner whose execs wait while it is held: a tab's new link is held back,
 *  so a cut lasts until the test ends it. */
function gatedRunner(): { runner: SshRunner; hold(): void; release(): void } {
  let gate: Promise<void> = Promise.resolve()
  let open = () => {}
  return {
    runner: { ...runner, version: async () => { await gate; return runner.version() } },
    hold: () => { gate = new Promise<void>((r) => { open = r }) },
    release: () => open(),
  }
}

/** A tool server as Claude Code starts one: the command and arguments of the
 *  session's mcp.json, run on the host with pipes, one JSON-RPC message a
 *  line each way. Only what comes after the test's own line is read. */
class Relay {
  readonly answers: unknown[] = []
  readonly noise: string[] = []
  code: number | null | undefined
  private readonly child: ChildProcess
  private buf = ''
  private own = false
  constructor(conductor: { command: string; args: string[] }) {
    const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
    const line = [conductor.command, ...conductor.args].map(q).join(' ')
    this.child = spawn('ssh', execArgv(target, { version: null }, `echo ${OWN}; exec ${line}`), { stdio: ['pipe', 'pipe', 'pipe'], env: sshEnv(process.env) })
    this.child.stdout!.on('data', (c: Buffer) => this.take(c.toString('utf8')))
    this.child.stderr!.on('data', (c: Buffer) => { this.noise.push(`stderr: ${c.toString('utf8')}`) })
    this.child.on('close', (code) => { this.code = code })
  }
  private take(text: string): void {
    this.buf += text
    for (let at = this.buf.indexOf('\n'); at >= 0; at = this.buf.indexOf('\n')) {
      const line = this.buf.slice(0, at).replace(/\r$/, '')
      this.buf = this.buf.slice(at + 1)
      if (!this.own) { this.own = line === OWN; continue }
      try { this.answers.push(JSON.parse(line)) } catch { this.noise.push(line) }
    }
  }
  send(message: unknown): void { this.child.stdin!.write(`${JSON.stringify(message)}\n`) }
  call(id: number, word: string): void { this.send({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'e2e_echo', arguments: { word } } }) }
  /** The text of each answer to `id`. */
  answerTo(id: number): string[] {
    return this.answers
      .filter((a): a is { id: unknown; result: { content: Array<{ text: string }> } } => !Array.isArray(a) && (a as { id?: unknown }).id === id)
      .map((a) => a.result.content[0].text)
  }
  async end(): Promise<number | null | undefined> {
    this.child.stdin!.end()
    await until('the relay to exit', () => this.code !== undefined, 15_000)
    return this.code
  }
  kill(): void { if (this.code === undefined) this.child.kill() }
}
const relaysLeft: Relay[] = []

/** The commands a tab's own files on the host name: its status line command,
 *  the app's hook command (the last of each kind) and its tool server. */
function tabCommands(folder: string): { status: string; hook: (kind: string) => string; conductor: { command: string; args: string[] } } {
  const settings = JSON.parse(sshRun(`cat "${folder}/settings.json"`).out) as { statusLine: { command: string }; hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
  const mcp = JSON.parse(sshRun(`cat "${folder}/mcp.json"`).out) as { mcpServers: { conductor: { command: string; args: string[] } } }
  return { status: settings.statusLine.command, hook: (kind) => settings.hooks[kind].at(-1)!.hooks[0].command, conductor: mcp.mcpServers.conductor }
}

/** Run one of them on the host as Claude Code does, the JSON on its standard
 *  input. The status and hook modes exit 0 and print nothing, whatever happens. */
function post(command: string, payload: object): void {
  const r = sshRun(command, Buffer.from(JSON.stringify(payload)))
  expect([r.code, r.out], r.err).toEqual([0, ''])
}

// ── which host files a tab's settings take (2.1.3-beta.18 section 3.2) ──

/** A tab on the fake CLI that starts in `remotePath`: the commands of its
 *  session's Stop hooks in order, the app's own, and the lines it logged for
 *  a host file that was not read. The tab is closed and its folder gone when
 *  this returns. */
async function tabSettings(id: string, remotePath: string): Promise<{ stop: string[]; own: string; skipped: string[]; sid: string }> {
  const m: RemoteMachineRecord = { ...machine, claudePath: `${remoteFakeDir}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
  inUse = 1
  const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath } }, null, () => true, remoteSessionId(id), 100, 30)
  const before = sessionLogs.length
  const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: sessionLog })
  let out = ''
  pty.onData((x) => { out += x })
  try {
    await until(`${id}'s banner`, () => out.includes('FAKE-CLI READY'))
    const settings = JSON.parse(sshRun(`cat "${plan.helper.folder}/settings.json"`).out) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
    const stop = settings.hooks.Stop.map((e) => e.hooks[0].command)
    const skipped = sessionLogs.slice(before).filter((l) => l.includes('was not read'))
    note(`settings-${id}`, { stop, skipped })
    return { stop, own: `'${plan.helper.helperPath}' hook --store '${plan.helper.store}' --session ${plan.helper.sid}`, skipped, sid: plan.helper.sid }
  } finally {
    pty.kill()
    await pty.ended
    inUse = 0
    await untilHost(`${id}'s folder to go`, `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
  }
}

/** The line a tab logs for a host file it did not read. */
const notReadLine = (sid: string, from: string, file: string, why: string): string => `[remote-helper] ${sid}: ${from} ${file} on ${target.host} was not read (${why})`

/** On the CI runner, the home folder step's undo: the account's own
 *  ~/.claude as it was (only what the step made is removed, then what it
 *  moved aside comes back). Set once the step changed it; afterAll runs it
 *  again when the step did not get to. */
let homeUndo = ''

beforeAll(async () => {
  const hosts = JSON.parse(fs.readFileSync(need('REMOTE_HELPER_HOSTS'), 'utf8')) as { host?: unknown; user?: unknown; port?: unknown }
  target = { host: String(hosts.host), user: String(hosts.user), port: Number(hosts.port ?? 22) }
  fakeCli = need('REMOTE_HELPER_FAKE_CLI')
  // The helper and its manifest as A1's scripts make them for the installer
  // (scripts/write-helper-manifest.mjs), read by the app's own reader: the
  // file's hash against the manifest's, its version and folder from it.
  // The leg's row (plan section 5.8): RemoteMachines matches a bundled helper by its row's id.
  const bundled = await readBundledHostHelper({ manifest: need('REMOTE_HELPER_MANIFEST'), file: need('REMOTE_HELPER_BIN') }, LEG.row)
  if (!bundled.ok) throw new Error(`the helper and its manifest do not read: ${bundled.why}`)
  helper = bundled.helper
  const cargoVersion = /^version = "([^"]+)"/m.exec(fs.readFileSync(path.join(__dirname, '../../helper/Cargo.toml'), 'utf8'))![1]
  expect(helper.version).toBe(cargoVersion)
  const { version, sha256, size } = helper
  note('helper', { version, sha256, size })
  note('target', `${target.user}@${target.host}:${target.port}`)
  note('leg', { row: LEG.row.id, os: LEG.os, arch: LEG.arch, rcFile: LEG.rcFile })
  aiccBefore = sshRun('ls -A "$HOME/.aicc" 2>/dev/null | wc -l').out.trim() || '0'
  note('aicc-before', aiccBefore)
  runDirBefore = sshRun('test -e "/tmp/aicc-$(id -u)" && echo there || echo absent').out.trim()
  note('run-dir-before', runDirBefore)
  machines = machinesWith(memoryStore())
})

afterAll(() => {
  for (const r of relaysLeft) r.kill()
  if (remoteFakeDir && /^\/[A-Za-z0-9._/-]+\/aicc-e2e\.[A-Za-z0-9]+$/.test(remoteFakeDir)) {
    // A bridge the replay step stopped is let go first, whatever failed.
    if (stoppedBridge) sshRun(`kill -CONT ${stoppedBridge} 2>/dev/null; true`)
    // The home folder step's undo, when it did not get to run it: the account's ~/.claude as it was.
    if (homeUndo) sshRun(homeUndo)
    // The project step's checkout (its .git folder holds what git init made), inside this run's own folder.
    sshRun(`rm -rf -- '${remoteFakeDir}/repo'`)
    // The project files not read: the one made another user's goes by sudo
    // first (where sudo ran), then the rest. The home step's files by name
    // after its undo: a folder still holding what it moved aside stays.
    sshRun(`sudo -n rm -f -- '${remoteFakeDir}/proj/other/.claude/settings.json' 2>/dev/null; rm -rf -- '${remoteFakeDir}/proj'`)
    sshRun(`rm -f -- '${remoteFakeDir}/home/hooks.json' '${remoteFakeDir}/home/local.json'; rmdir -- '${remoteFakeDir}/home/saved' '${remoteFakeDir}/home' 2>/dev/null; true`)
    sshRun(`rm -f -- ${remoteFakeDir}/aicc-fake-cli ${remoteFakeDir}/ready ${remoteFakeDir}/go ${remoteFakeDir}/printed ${remoteFakeDir}/d8-setup.sh; rmdir -- ${remoteFakeDir}`)
  }
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, 'remote-helper-device.json'), `${JSON.stringify({ at: new Date().toISOString(), host: os.hostname(), readings }, null, 2)}\n`)
  }
})

describe('remote helper on a real host (Linux, or a Mac from 2.1.3-beta.29)', () => {
  it('adds the machine: the question first, then probe, upload, hash equal to the manifest, version and self-test', async () => {
    const configs = [{ id: 'e2e', label: 'e2e host', sessionType: 'ssh', sshConfig: { host: target.host, port: target.port, username: target.user } }]
    const q = await machines.prepare(configs, 'e2e')
    expect(q.ok, JSON.stringify(q)).toBe(true)
    if (!q.ok) return
    note('consent', q.details)
    const r = await machines.add(q.token)
    note('add', r)
    expect(r.ok, r.message).toBe(true)
    ;[machine] = machines.list()
    note('record', machine)
    // The host's own two answers are the leg's.
    expect(machine.os).toBe(LEG.os)
    expect(machine.arch).toBe(LEG.arch)
    expect(machine.helper.sha256).toBe(helper.sha256)
    if (expectRc) {
      // P6's fallback: claude is on the PATH an interactive login shell sets, not the exec's.
      expect(machine.claudePath).toMatch(/\/aicc-e2e-bin\/claude$/)
      expect(machine.check.ok, machine.check.detail).toBe(true)
    } else {
      // A Check fails for a missing CLI only when neither assistant is there (2.1.3-beta.25).
      expect(machine.check.ok || /Neither Claude Code nor Codex was found/.test(machine.check.detail ?? '')).toBe(true)
    }
    // The file there is the installer's, by its hash, in its folder, owner-only.
    const there = sshRun(`${TOOLS.sha256} "$HOME/.aicc/${machine.did}/helper/${helper.folder}/aicc-helper"; ${TOOLS.mode} "$HOME/.aicc" "$HOME/.aicc/${machine.did}" "$HOME/.aicc/${machine.did}/helper/${helper.folder}/aicc-helper"`)
    note('host-file', there.out)
    // The account's rc file prints a line first: only the command's own lines are read.
    const lines = there.out.split(/\r?\n/)
    expect(lines.find((l) => /^[0-9a-f]{64}\s/.test(l))?.slice(0, 64)).toBe(helper.sha256)
    expect(lines.filter((l) => /^[0-7]{3}$/.test(l))).toEqual(['700', '700', '700'])
  })

  // 2.1.3-beta.43: the first contact's script goes on the exec's input (`sh -s`); before, its text was in the
  // command. Both ways are run here in turn on this machine, three of each, and answer the same; the times are a reading.
  it('the first contact answers with its script on the input as it did with the script in the command (both ways timed, a reading)', () => {
    const ms: { before: number[]; now: number[] } = { before: [], now: [] }
    const answers: { before: string[]; now: string[] } = { before: [], now: [] }
    for (let k = 0; k < 3; k++) for (const way of ['before', 'now'] as const) {
      const nonce = newNonce()
      const values = [nonce, machine.did, machines.installId()]
      const command = way === 'before' ? `/bin/sh -c '${scriptText('probe')}' aicc ${values.join(' ')}` : scriptCommand('probe', values)
      const t = Date.now()
      const r = sshRun(command, way === 'now' ? Buffer.from(`${scriptText('probe')}\n`, 'ascii') : undefined)
      ms[way].push(Date.now() - t)
      const res = readScriptResult(r.out, nonce)
      expect(res?.ok, `${way}: ${r.out} ${r.err}`).toBe(true)
      answers[way].push(['os', 'arch', 'home', 'user', 'shell', 'claude', 'il-claude', 'claude-version', 'il-claude-version'].map((key) => `${key}=${res?.values.get(key) ?? ''}`).join(' '))
    }
    expect(answers.now).toEqual(answers.before)
    note('first-contact-times', ms)
    console.log(`READING ${LEG.row.id} first-contact-times ${JSON.stringify(ms)}`)
  }, 300_000)

  it('a Check passes again with nothing uploaded', async () => {
    const r = await machines.check(machine.did)
    note('check', r)
    expect(r.ok, r.message).toBe(expectRc || r.ok)
  })

  it('another install\'s Remove of the same device stops at the owner marker, and the folder stays', async () => {
    // The same device id, recorded under another install's id.
    const store = memoryStore()
    store.write({ v: 1, installId: 'e'.repeat(32), machines: [machine] })
    const other = machinesWith(store)
    const r = await other.remove(machine.did)
    note('remove-other-install', r)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/another install/)
    expect(sshRun(`test -d "$HOME/.aicc/${machine.did}" && echo there`).out).toContain('there')
  })

  it('a tab\'s start reads its account through the helper\'s field mode, beside its host reads: the string at the key, a link followed, or nothing (2.1.3-beta.19 section 3)', async () => {
    // A file of the run's own inside the device folder (never the account's
    // own ~/.claude.json; Remove takes it with the folder), named to the read
    // as a provider package names its file: a path relative to the home folder.
    const file = `.aicc/${machine.did}/e2e-account.json`
    const link = `.aicc/${machine.did}/e2e-account-link.json`
    const sid = remoteSessionId('e2e-account')
    const logs: string[] = []
    const told: HostAccountRead[] = []
    const readAs = async (f: string): Promise<HostAccountRead | undefined> => {
      const via: typeof claudeRemoteLaunch = { ...claudeRemoteLaunch, accountField: () => ({ file: f, key: 'oauthAccount.emailAddress' }) }
      const plan = remoteLaunchOf(via, machine, { model: 'e2e-model' }, null, () => true, sid, 100, 30)
      const got = await readHostForStart({ runner, machine, installId: machines.installId(), log: (x) => { logs.push(x) }, signals: { account: (r) => { told.push(r) } } }, plan, sid)
      return got.account
    }
    const write = (text: string): string => sshRun(`umask 077 && printf '%s' '${text}' > "$HOME/${file}" && echo made`).out.trim()
    // A folder of the run's own in /tmp holding one link, to the folder above
    // the home folder: a home reached through a link (/home a link to
    // /data/home, say), so $HOME as written is not the home's real path.
    let linkDir = ''
    try {
      expect(write('{"projects":{},"oauthAccount":{"emailAddress":"e2e@example.com","organizationName":"e2e"}}')).toBe('made')
      expect(await readAs(file)).toEqual({ account: 'e2e@example.com' })
      // The app's own field script with such a $HOME: the file goes to the
      // field mode relative to $HOME, which it joins to $HOME as written, so
      // the one string still comes back (the home's real path would not be
      // inside that $HOME, and the field mode would print nothing).
      linkDir = sshRun('umask 077; d=$(mktemp -d /tmp/aicc-e2e-home.XXXXXXXX) && ln -s "$(dirname "$HOME")" "$d/homes" && echo "$d"').out.trim().split('\n').pop() ?? ''
      expect(linkDir).toMatch(/^\/tmp\/aicc-e2e-home\.[A-Za-z0-9]+$/)
      const nonce = newNonce()
      const cmd = scriptCommand('field', [nonce, machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256, file, 'oauthAccount.emailAddress'])
      const linked = sshRun(`HOME="${linkDir}/homes/$(basename "$HOME")"; export HOME; [ "$(cd "$HOME" && pwd -P)" != "$HOME" ] && echo linked; ${cmd}`)
      note('account-field-linked-home', { out: linked.out, err: linked.err, code: linked.code })
      expect(linked.out.split('\n')[0], linked.err).toBe('linked')
      expect(linked.code, linked.err).toBe(0)
      expect(fieldAnswerOf(linked.out, nonce)).toEqual({ value: 'e2e@example.com' })
      // Followed as Claude Code follows it.
      expect(sshRun(`ln -s "$HOME/${file}" "$HOME/${link}" && echo made`).out.trim()).toBe('made')
      expect(await readAs(link)).toEqual({ account: 'e2e@example.com' })
      // No such key, then no such file: nothing printed, so no account; neither is a read that did not answer.
      expect(write('{"oauthAccount":{}}')).toBe('made')
      expect(await readAs(file)).toEqual({ notShown: 'no-account' })
      expect(sshRun(`rm -f -- "$HOME/${link}" "$HOME/${file}" && echo gone`).out.trim()).toBe('gone')
      expect(await readAs(file)).toEqual({ notShown: 'no-account' })
      note('account-field', { told, logs })
      expect(told).toEqual([{ account: 'e2e@example.com' }, { account: 'e2e@example.com' }, { notShown: 'no-account' }, { notShown: 'no-account' }])
      expect(logs.filter((l) => l.includes(`the account on ${target.host} was not read`))).toEqual([])
    } finally {
      sshRun(`rm -f -- "$HOME/${link}" "$HOME/${file}"`)
      if (/^\/tmp\/aicc-e2e-home\.[A-Za-z0-9]+$/.test(linkDir)) sshRun(`rm -f -- '${linkDir}/homes'; rmdir -- '${linkDir}'`)
    }
  })

  it('a session holds the fake CLI through the login shell: bytes in, output out, and what the rc file exported reaches it', async () => {
    // The folder by its physical path (2.1.3-beta.29, plan step L5.8): a Mac's
    // TMPDIR is under /var, a link to /private/var, and a shell started in the
    // folder reads it as the physical one, as Codex names its files by the
    // resolved CODEX_HOME. On Linux the two are the same.
    const up = sshRun('umask 077; d=$(mktemp -d "${TMPDIR:-/tmp}/aicc-e2e.XXXXXXXX") && cat > "$d/aicc-fake-cli" && chmod 700 "$d/aicc-fake-cli" && cd "$d" && pwd -P', fs.readFileSync(fakeCli))
    remoteFakeDir = up.out.trim().split('\n').pop() ?? ''
    expect(remoteFakeDir, up.err).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${remoteFakeDir}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    inUse = 1
    // The launch a Claude Code tab gets (2.1.3-beta.18 section 2): the Claude
    // package's remote launch through core, the program from the machine's
    // record; with its own files (section 3.2): the host's settings files are
    // read first, and its settings.json and mcp.json written into its folder.
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId('e2e-tab-1'), 100, 30, true)
    const spec = plan.spec
    note('session-1-argv', spec.argv)
    const pty = new RemoteHelperPty({ appPtyId: 'e2e-tab-1', machine: m, installId: machines.installId(), runner, spec, plan, log: sessionLog })
    const folder = plan.helper.folder
    let out = ''
    pty.onData((d) => { out += d })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      // Its own files, in its own folder on the host: the user's, 0700 and
      // 0600, naming the helper's status, hook and relay modes and nothing of
      // the app's computer.
      const modes = sshRun(`${TOOLS.modeAndUid} "${folder}" "${folder}/settings.json" "${folder}/mcp.json"; id -u`).out.trim().split('\n')
      note('session-1-files', modes)
      const uid = modes.pop()
      expect(modes).toEqual([`700 ${uid}`, `600 ${uid}`, `600 ${uid}`])
      const settings = JSON.parse(sshRun(`cat "${folder}/settings.json"`).out) as { statusLine: { command: string }; hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
      expect(settings.statusLine.command).toBe(`'${plan.helper.helperPath}' status --store '${plan.helper.store}' --session ${plan.helper.sid}`)
      expect(settings.hooks.Stop.at(-1)!.hooks[0].command).toBe(`'${plan.helper.helperPath}' hook --store '${plan.helper.store}' --session ${plan.helper.sid}`)
      const mcp = sshRun(`cat "${folder}/mcp.json"`).out
      expect(JSON.parse(mcp)).toEqual({ mcpServers: { conductor: { type: 'stdio', command: plan.helper.helperPath, args: ['mcp', '--store', plan.helper.store, '--session', plan.helper.sid] } } })
      expect(`${JSON.stringify(settings)}${mcp}`).not.toMatch(/localhost|127\.0\.0\.1|https?:|token/i)
      // 2.1.3-beta.42 (PARI42 PR 6, D45): the plugin's tree, in the session's own folder, made by the machine's `plugin` script from the
      // files the `files` exec wrote flat: each folder 0700 and each file 0600, the user's; the four flat names gone; and the CLI was
      // started with --plugin-dir on that folder, as the fake CLI's own argument list shows. The tree goes with the folder (the
      // "its folder to go" check below).
      const treeFolders = ['plugin', ...new Set(PLUGIN_TREE.flatMap(([, rel]) => { const parts = rel.split('/').slice(0, -1); return parts.map((_, i) => `plugin/${parts.slice(0, i + 1).join('/')}`) }))]
      const treeFiles = PLUGIN_TREE.map(([, rel]) => `plugin/${rel}`)
      const tree = sshRun(`${TOOLS.modeAndUid} ${[...treeFolders, ...treeFiles].map((p) => `"${folder}/${p}"`).join(' ')}; for n in ${PLUGIN_FLAT_NAMES.join(' ')}; do test -e "${folder}/$n" && echo there || echo gone; done`).out.trim().split('\n')
      note('session-1-plugin', tree)
      expect(tree, 'the plugin tree, its rights, and the flat names it was moved from').toEqual([...treeFolders.map(() => `700 ${uid}`), ...treeFiles.map(() => `600 ${uid}`), ...PLUGIN_FLAT_NAMES.map(() => 'gone')])
      pty.write('argv\r')
      await until('the CLI\'s own argument list', () => ARGV_LINE.test(out))
      const given = ARGV_LINE.exec(out)![2].split(',').map((h) => Buffer.from(h, 'hex').toString('utf8'))
      note('session-1-cli-argv', given)
      const planned = plan.first.args[plan.first.args.indexOf('--plugin-dir') + 1]
      expect(planned, 'the launch names the plugin folder').toMatch(/[\\/]plugin$/)
      expect(given[given.indexOf('--plugin-dir') + 1], 'the CLI was started with --plugin-dir on the session\'s own plugin folder').toBe(planned)
      pty.write('hello\r')
      await until('the echo', () => out.includes('echo: hello'))
      pty.write('pwd\r')
      await until('its folder', () => out.includes(`cwd: ${machine.home}`))
      // 2.1.3-beta.32 (lane L17 step L17.2): the holder's own
      // report reaches the app on this tab's connection. The collector the
      // Services overlay reads (src/main/helper-health.ts) asks it, and reads
      // this machine's helper holding the session, at helper 0.3.0 or later.
      const health = await new HelperHealthCollector({ links: openHolderLinks }).read(true)
      const mine = health.machines.find((x) => x.id === m.did)
      note('session-1-health', mine ?? null)
      expect(mine, 'no holder connection of this machine is listed').toBeDefined()
      expect(mine!.holders).toBeGreaterThanOrEqual(1)
      expect(mine!.older, 'the helper built for this run does not offer its report').toBe(0)
      expect(mine!.answered, 'no report read from the holder').toBeGreaterThanOrEqual(1)
      expect(mine!.held).toBeGreaterThanOrEqual(1)
      expect(mine!.version).not.toBeNull()
      expect(mine!.version![0] * 1_000_000 + mine!.version![1] * 1_000 + mine!.version![2]).toBeGreaterThanOrEqual(3_000)
      expect(mine!.started).toBeGreaterThan(0)
      expect(mine!.mem === null || mine!.mem > 0).toBe(true)
      // 2.1.3-beta.36 (lane SVB): the usage read reaches the holder on this
      // tab's link, as the Services overlay makes it when this machine's card
      // is opened (src/main/helper-usage.ts): two readings 400 ms apart, the
      // helper's own figures and this session's, at helper 0.4.0 or later.
      const usage = await createMachineUsageReader({ links: openHolderLinks }).read(m.did)
      note('session-1-usage', usage)
      console.log(`SVB machine usage over a real link (${LEG.row.id}, ${LEG.os} ${LEG.arch}): ${JSON.stringify({ helper: usage.helper, sessions: usage.sessions.map((x) => ({ cpu: x.cpu, mem: x.mem })) })}`)
      // A holder that gave no usage is listed with neither figure.
      expect(usage.sessions.filter((x) => x.cpu === null && x.mem === null), 'the helper built for this run gave no usage').toEqual([])
      const own = usage.sessions.find((x) => x.session === plan.helper.sid)
      expect(own, 'this session is not in its machine\'s usage').toBeDefined()
      expect(own!.mem, 'no memory read for this session').toBeGreaterThan(0)
      expect(own!.cpu, 'no CPU share read for this session').not.toBeNull()
      expect(usage.helper.mem, 'no memory read for the helper').toBeGreaterThan(0)
      expect(usage.helper.cpu, 'no CPU share read for the helper').not.toBeNull()
      // The package's CLI variable and core's terminal variable reach the program on the host.
      pty.write('env CLAUDE_CODE_DISABLE_MOUSE\r')
      await until('the package\'s variable', () => out.includes('env CLAUDE_CODE_DISABLE_MOUSE=1'))
      pty.write('env COLORFGBG\r')
      await until('the terminal\'s variable', () => out.includes('env COLORFGBG=15;0'))
      if (expectRc) {
        pty.write('env AICC_RC_MARK\r')
        await until('the rc variable', () => out.includes('env AICC_RC_MARK=from-rc'))
      }
      // The link's ssh is killed at rest: the tab comes back on a new link by
      // itself, and what is typed after reaches the same program.
      const link = pty.linkPid
      expect(link).toBeGreaterThan(0)
      process.kill(link!)
      await until('a new link', () => pty.linkPid !== undefined && pty.linkPid !== link)
      pty.write('after\r')
      await until('input after the re-attach', () => out.includes('echo: after'))
      expect(sessionLogs.some((l) => /attaching again from [1-9][0-9]*$/.test(l))).toBe(true)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'session-1.txt'), out)
    }
    // A closed tab ends its holder (term.end): nothing of the session is left,
    // its own folder included (section 3.2: removed once its holder ended).
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${folder}" && echo there || echo gone`, 'gone')
  })

  it('a shell session: a resize reaches the program (stty), and a link dropped while output waits comes back with the replay, each line once', async () => {
    const m: RemoteMachineRecord = { ...machine, claudePath: '/bin/sh', check: { at: Date.now(), ok: true } }
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: 'e2e-tab-2', machine: m, installId: machines.installId(), runner, spec: remoteLaunchSpec(m, { program: '/bin/sh', args: [], env: {} }, {}, '~', 100, 30), log: sessionLog })
    let out = ''
    pty.onData((d) => { out += d })
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    try {
      await new Promise((r) => setTimeout(r, 1500))
      pty.write('stty size\r')
      await until('the first size', () => /\b30 100\b/.test(out))
      pty.resize(120, 40)
      await new Promise((r) => setTimeout(r, 500))
      pty.write('stty size\r')
      await until('the new size', () => /\b40 120\b/.test(out))

      // The replay, made certain: the shell is told to wait for a file, the
      // link's bridge on the host is stopped (so nothing more reaches the
      // app), the shell prints 20,000 lines into the holder's ring, then the
      // link's ssh here is killed. The tab attaches again from the last byte
      // it saw, and the holder's replay brings every line, each once.
      pty.write(`touch ${d}/ready; while [ ! -e ${d}/go ]; do sleep 0.1; done; seq -f 'line %06g' 1 20000; echo flood' 'done; touch ${d}/printed\r`)
      await untilHost('the shell to wait', `test -e ${d}/ready && echo yes`, 'yes')
      const link = pty.linkPid
      expect(link).toBeGreaterThan(0)
      const pids = sshRun(`pgrep -f -- "bridge --store $HOME/[.]aicc/${machine.did}/store --session ${pty.sid}"`).out.trim().split(/\s+/).filter(Boolean)
      note('bridge-pids', pids)
      expect(pids).toHaveLength(1)
      stoppedBridge = pids[0]
      expect(sshRun(`kill -STOP ${stoppedBridge} && ps -o stat= -p ${stoppedBridge}`).out.trim()).toMatch(/^T/)
      sshRun(`touch ${d}/go`)
      await untilHost('the lines to be printed', `test -e ${d}/printed && echo yes`, 'yes', 30_000)
      expect(out).not.toContain('flood done')
      const seenBefore = (out.match(/line \d{6}/g) ?? []).length
      process.kill(link!)
      sshRun(`kill -CONT ${stoppedBridge} 2>/dev/null; true`)
      stoppedBridge = ''
      await until('the lines after the re-attach', () => out.includes('flood done'), 60_000)
      expect(pty.linkPid).not.toBe(link)
      const lines = out.match(/line \d{6}/g) ?? []
      note('replay', { seenBefore, lines: lines.length, distinct: new Set(lines).size })
      expect(new Set(lines).size).toBe(20000)
      expect(lines.length).toBe(20000)
      pty.write('echo typed after\r')
      await until('input after the replay', () => /\ntyped after/.test(out.replace(/\r/g, '')))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'session-2.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // 2.1.3-beta.44: a setup token goes to a machine in the environment of the program started there, and nowhere else. A made-up
  // one, looked for while that program runs in the arguments of every process there, in the account's own folders and the
  // temporary folder, and in the app's lines.
  it('a setup token reaches its program in its environment alone: no argument of a process there, no file and no log line holds it', async () => {
    const m: RemoteMachineRecord = { ...machine, claudePath: '/bin/sh', check: { at: Date.now(), ok: true } }
    const { tail, value } = madeUpToken()
    const plain = remoteLaunchSpec(m, { program: '/bin/sh', args: [], env: { ANTHROPIC_API_KEY: 'set-before' } }, {}, '~', 100, 30)
    const spec = tokenStartSpec(m, plain, { name: 'CLAUDE_CODE_OAUTH_TOKEN', value, clears: ['ANTHROPIC_API_KEY'], email: 'someone@example.com' })
    expect(spec.argv.join(' ')).not.toContain(tail)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: 'e2e-token-1', machine: m, installId: machines.installId(), runner, spec, log: sessionLog })
    let out = ''
    pty.onData((d) => { out += d })
    try {
      await until('the program\'s prompt', () => /[$#] /.test(out))
      // The program has the value (its hash is printed, never the value), the carrier is gone, and what outranks it is cleared.
      pty.write(`printf %s "$CLAUDE_CODE_OAUTH_TOKEN" | ${TOOLS.sha256}; echo "carrier:\${AICC_SETUP_TOKEN:-gone} other:\${ANTHROPIC_API_KEY:-gone}"\r`)
      await until('the program\'s own answer', () => out.includes(createHash('sha256').update(value).digest('hex')) && /carrier:gone other:gone/.test(out))
      note('setup-token-look', { processes: lookOnHostFor(tail), filesWithValue: 0 })
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    expect([...sessionLogs, ...machineLogs].join('\n').includes(tail), 'the value in a line the app wrote').toBe(false)
    expect(out.includes(tail), 'the value on the screen').toBe(false)
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // 2.1.3-beta.44: a token start through each login shell the machine has: the program has the token, the carrier is gone from
  // its environment, it has the terminal and Ctrl+C reaches it, and where a start-up file drops the carrier nothing is started
  // and the tab says so. A lost holder ends the program. A made-up token; the programs print words only.
  it('a setup token start through bash, zsh and dash: the program has the token and the terminal, and no token starts nothing', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const shells = sshRun('for s in bash zsh dash; do command -v "$s" || true; done').out.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('/'))
    note('token-shells', shells)
    expect(shells.some((s) => s.endsWith('/bash')), 'bash on the machine').toBe(true)
    if (machine.os === 'Darwin') expect(shells.some((s) => s.endsWith('/zsh')), 'zsh on a Mac').toBe(true)
    // Homes of the test's own. skip_global_compinit: Ubuntu's own zsh start-up would ask on the terminal about its completion
    // folders. The second home's start-up files drop the carrier, as one that clears its environment would.
    const home = `${d}/token-home`
    const cleared = `${d}/token-home-cleared`
    const made = sshRun([
      `mkdir -p '${home}' '${cleared}'`,
      `printf 'skip_global_compinit=1\\n' > '${home}/.zshenv'`,
      `printf 'skip_global_compinit=1\\nunset AICC_SETUP_TOKEN\\n' > '${cleared}/.zshenv'`,
      `printf 'unset AICC_SETUP_TOKEN\\n' > '${cleared}/.profile'`,
    ].join(' && '))
    expect(made.code, made.err).toBe(0)
    let n = 0
    const tails: string[] = []
    /** One token start through `shell`, with the home `at`. */
    const start = (shell: string, at: string) => {
      const m: RemoteMachineRecord = { ...machine, shell, shellIsSh: true, claudePath: '/bin/sh', check: { at: Date.now(), ok: true } }
      const token = madeUpToken()
      tails.push(token.tail)
      const mark = `aicc-e2e-handoff-${randomBytes(6).toString('hex')}`
      const plain = remoteLaunchSpec(m, { program: '/bin/sh', args: ['-c', tokenProgram(mark)], env: { ANTHROPIC_API_KEY: 'set-before' } }, {}, '~', 100, 30)
      const spec = tokenStartSpec(m, { ...plain, env: { ...plain.env, HOME: at, ZDOTDIR: at } }, { name: 'CLAUDE_CODE_OAUTH_TOKEN', value: token.value, clears: ['ANTHROPIC_API_KEY'], email: 'someone@example.com' })
      return tokenTab(`e2e-handoff-${++n}`, m, spec, token, mark)
    }
    for (const shell of shells) {
      const run = start(shell, home)
      try {
        await tokenProgramHolds(run, shell)
      } finally {
        await tokenTabOver(run)
      }
      // The carrier did not come through the start-up files: one sentence, exit 127, and no program.
      const none = start(shell, cleared)
      try {
        await tokenTabShows(none, `the end under ${shell} with no token`, () => none.code !== undefined && none.out.includes('did not reach this session'))
        expect(none.code, shell).toBe(127)
        expect(tokenTabShown(none), shell).toContain('The setup token did not reach this session, so nothing was started.')
        expect(tokenTabShown(none), shell).not.toContain('ready-to-read')
      } finally {
        await tokenTabOver(none)
      }
    }
    const lost = start(shells[0], home)
    await tokenTabReady(lost, shells[0])
    try {
      const holder = /holder\s+(\d+)/.exec(lost.out)?.[1] ?? ''
      expect(sshRun(`ps -o args= -p ${holder}`).out).toContain('aicc-helper')
      sshRun(`kill -9 ${holder}`)
      await untilHost('the program to end with its holder', lost.gone, '0')
    } finally {
      await tokenTabOver(lost)
    }
    for (const tail of tails) expect([...sessionLogs, ...machineLogs].join('\n').includes(tail), 'the value in a line the app wrote').toBe(false)
    await untilHost('the holders to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  }, 240_000)

  // 2.2.0-rc.1: the same start where the account's login shell is outside the sh family (fish on Linux, tcsh on a Mac). No shell
  // is in the launch: the program starts itself, the token under its own name in its environment, and what the login shell's
  // start-up file exports never reaches it. The record is the app's own: the account's login shell is changed (on the CI runner
  // alone), a Check reads it, and the shell, the file and the record are put back.
  it('a setup token start under a login shell outside the sh family: the program starts itself with the token, and has the terminal', async () => {
    // An account's login shell is changed on a runner of the run's own only: never a host line's account.
    if (!onRunner()) { note('token-direct', 'not run: the login shell is changed on the CI runner alone'); return }
    const mac = machine.os === 'Darwin'
    const before = machine.shell
    const outside = mac ? '/bin/tcsh' : sshRun('command -v fish').out.trim()
    const me = sshRun('id -un').out.trim()
    for (const word of [before, outside, me]) expect(word).toMatch(/^[A-Za-z0-9_./-]+$/)
    const loginShell = (shell: string) => sshRun(mac
      ? `sudo -n dscl . -create /Users/${me} UserShell ${shell} && sudo -n dscacheutil -flushcache`
      : `sudo -n usermod -s ${shell} ${me}`)
    // The login shell's own start-up file exports the variable the start clears, and puts the stand-in CLI's folder on PATH as a
    // person of this shell would (the leg's rc files do that for the runner's own shell only, and the app's Check looks on the
    // login shell's PATH): written and put back under the account's own shell.
    const rc = mac ? '"$HOME/.tcshrc"' : '"$HOME/.config/fish/config.fish"'
    const onPath = mac ? 'setenv PATH "${HOME}/aicc-e2e-bin:${PATH}"' : 'set -gx PATH "$HOME/aicc-e2e-bin" $PATH'
    const exported = 'from-the-start-up-file'
    const line = mac ? `setenv ANTHROPIC_API_KEY ${exported}` : `set -gx ANTHROPIC_API_KEY ${exported}`
    const keep = `${remoteFakeDir}/token-rc-keep`
    const wrote = sshRun(`mkdir -p "$(dirname ${rc})" && if [ -e ${rc} ]; then cp -p ${rc} '${keep}'; fi && printf '%s\\n' '${onPath}' '${line}' >> ${rc}`)
    expect(wrote.code, wrote.err).toBe(0)
    try {
      const set = loginShell(outside)
      expect(set.code, set.err).toBe(0)
      // The control: what this login shell starts has what its start-up file exports, the app's helper as any program.
      expect(sshRun(`env | grep -c '^ANTHROPIC_API_KEY=${exported}$'`).out.trim(), 'the login shell reads its start-up file').toBe('1')
      const checked = await machines.check(machine.did)
      expect(checked.ok, checked.message).toBe(true)
      const found = machines.get(machine.did)!
      expect([found.shell, found.shellIsSh]).toEqual([outside, false])

      const m: RemoteMachineRecord = { ...found, claudePath: '/bin/sh', check: { at: Date.now(), ok: true } }
      const token = madeUpToken()
      const mark = `aicc-e2e-handoff-${randomBytes(6).toString('hex')}`
      const program = tokenProgram(mark)
      const plain = remoteLaunchSpec(m, { program: '/bin/sh', args: ['-c', program], env: { ANTHROPIC_API_KEY: 'set-before' } }, {}, '~', 100, 30)
      // No shell is put in front: the program is what the holder starts.
      expect(plain.argv).toEqual(['/bin/sh', '-c', program])
      const spec = tokenStartSpec(m, plain, { name: 'CLAUDE_CODE_OAUTH_TOKEN', value: token.value, clears: ['ANTHROPIC_API_KEY'], email: 'someone@example.com' })
      expect(spec.argv).toEqual(plain.argv)
      const run = tokenTab('e2e-token-direct', m, spec, token, mark)
      let processes = 0
      try {
        await tokenTabReady(run, outside)
        processes = lookOnHostFor(run.tail)
        await tokenProgramHolds(run, outside)
      } finally {
        await tokenTabOver(run)
      }
      note('token-direct', { shell: outside, processes, filesWithValue: 0 })
      expect([...sessionLogs, ...machineLogs].join('\n').includes(token.tail), 'the value in a line the app wrote').toBe(false)
      await untilHost('the program to be gone', run.gone, '0')
      await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    } finally {
      const back = loginShell(before)
      const restored = sshRun(`if [ -e '${keep}' ]; then cp -p '${keep}' ${rc} && rm -f -- '${keep}'; else rm -f -- ${rc}; fi`)
      expect(back.code, back.err).toBe(0)
      expect(restored.code, restored.err).toBe(0)
    }
    // The record as it was, for the cases after this one.
    const again = await machines.check(machine.did)
    expect(again.ok, again.message).toBe(true)
    expect([machines.get(machine.did)?.shell, machines.get(machine.did)?.shellIsSh]).toEqual([before, true])
  })

  // 2.1.3-beta.26 (ADR-030 D20, parity rows Plain terminal and
  // Partner terminal): the launches the app gives a Terminal only tab, a
  // partner terminal and a Terminal only tab whose post-connect command
  // attaches to a tmux session started elsewhere (remotePlainLaunchSpec,
  // plainTerminalOf), held by the real helper on the real host. What a shell
  // line says of itself: interactive by $- (any sh-family shell); a login
  // shell by bash's own option only, read where the login shell is bash (the
  // CI runner's), and taken as given elsewhere.
  const INTERACTIVE = '$(case $- in (*i*) echo i;; (*) echo n;; esac)'
  const LOGIN = (): string => (/\/bash$/.test(machine.shell) ? '$(shopt -q login_shell && echo L || echo n)' : 'L')
  // 2.1.3-beta.37 (the remote Terminal-only folder report): in its config's
  // folder there, as a Terminal only tab on this computer opens in its own
  // (it opened in the home folder before).
  it('a Terminal only tab: its login shell, interactive, in its config\'s folder there, the rc files read; no session folder written; exit ends it', async () => {
    const id = 'e2e-plain-1'
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const plain = plainTerminalOf(id, {})
    expect(plain).toEqual({ partner: false })
    const spec = remotePlainLaunchSpec(machine, plain, { COLORFGBG: '15;0' }, d, 100, 30)
    expect(spec.cwd).toBe(d)
    note('plain-1-argv', spec.argv)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((d) => { out += d })
    pty.onExit((e) => { exited = e.exitCode })
    try {
      // Each marker reads only once the shell expanded it, never in the echo of the typed line.
      pty.write(`echo "P1:$(pwd):${LOGIN()}:${INTERACTIVE}:\${COLORFGBG}"\r`)
      await until('the shell\'s answer', () => out.includes(`P1:${d}:L:i:15;0`))
      if (expectRc) {
        expect(out).toContain(`rc file: hello from ${LEG.rcFile}`)
        pty.write('echo "R1:${AICC_RC_MARK:-unset}"\r')
        await until('the rc variable', () => out.includes('R1:from-rc'))
      }
      // No provider's launch: nothing written into a session folder there.
      const folder = remoteHelperCommands(machine, pty.sid).folder
      expect(sshRun(`test -e "${folder}" && echo there || echo gone`).out.trim()).toBe('gone')
      // exit in the shell ends the terminal, as it ends the usual path's connection.
      pty.write('exit\r')
      await until('the terminal to end', () => exited !== undefined)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'plain-1.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  it('a partner terminal: its login shell opens in the session\'s folder there, with nothing typed into it; closing it ends it', async () => {
    const id = 'e2e-plain-2-partner'
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const plain = plainTerminalOf(id, {})
    expect(plain).toEqual({ partner: true })
    const spec = remotePlainLaunchSpec(machine, plain, {}, d, 100, 30)
    expect(spec.cwd).toBe(d)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      pty.write(`echo "P2:$(pwd):${LOGIN()}"\r`)
      await until('the partner\'s folder', () => out.includes(`P2:${d}:L`))
      // The app typed nothing: the only line the shell ran is the test's own.
      expect(out).not.toMatch(/\bcd -- /)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'plain-2.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // Review fix round: the real holder answers a launch in a
  // folder that is not there with `io` and takes a later launch, so a partner
  // (index.ts gives it cwdFallback, its home folder there) opens at home, as
  // the usual path's failed cd left it, and the tab is told in one line.
  it('a partner whose folder is not on the machine: launched again in the home folder, and the tab says so in one line', async () => {
    const id = 'e2e-plain-5-partner'
    const gone = `${machine.home}/aicc-e2e-no-such-folder-${Date.now()}`
    expect(sshRun(`test -e "${gone}" && echo there || echo gone`).out.trim()).toBe('gone')
    const spec = remotePlainLaunchSpec(machine, plainTerminalOf(id, {}), {}, gone, 100, 30)
    expect(spec.cwd).toBe(gone)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', programName: 'its login shell', cwdFallback: machine.home, log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exited = e.exitCode })
    try {
      await until('the note', () => out.includes('so this terminal opened in your home folder there.]') || exited !== undefined)
      expect(exited, out).toBeUndefined()
      expect(out).toContain(`[The folder ${gone} is not on ${machine.label || machine.host}, so this terminal opened in your home folder there.]`)
      pty.write(`echo "P5:$(pwd):${LOGIN()}"\r`)
      await until('the home folder', () => out.includes(`P5:${machine.home}:L`))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'plain-5.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  it('a Terminal only tab whose post-connect command attaches to a tmux session started elsewhere (D20): attached, typed into, detached back to a shell with the command\'s variable gone; the command never on a command line; closing it leaves the tmux session running', async () => {
    // The tmux session the app did not start, on a server of the test's own.
    // tmux is found as an interactive login shell there finds it, where the
    // post-connect command runs: a plain exec's PATH on a Mac does not name
    // Homebrew's folder (2.1.3-beta.29, plan step L5.8). The test's own
    // commands name it by that path.
    const found = sshRun('exec "$SHELL" -ilc "command -v tmux || echo none" </dev/null 2>/dev/null').out.trim().split('\n').pop()?.trim()
    note('plain-3-tmux', found ?? '')
    if (!found || !found.startsWith('/')) throw new Error('tmux is not on the login PATH there: the attach step (D20) needs it (the CI job installs it)')
    const tmux = `'${found}'`
    const made = sshRun(`${tmux} -L aicc-e2e-attach new-session -d -s e2e-attach -x 100 -y 30 'echo "T3:in-$((1+1))-tmux"; exec sh' && echo made`)
    // Review fix round: the test's tmux server goes in this outer finally, so
    // an assertion that fails anywhere below never leaves it on the runner.
    try {
      expect(made.out.trim().split('\n').pop(), made.err).toBe('made')
      const id = 'e2e-plain-3'
      const command = 'tmux -L aicc-e2e-attach attach -t e2e-attach'
      const plain = plainTerminalOf(id, { postCommand: command })
      expect(plain).toEqual({ partner: false, postCommand: command })
      const spec = remotePlainLaunchSpec(machine, plain, {}, '~', 100, 30)
      note('plain-3-argv', spec.argv)
      expect(spec.argv.join(' ')).not.toContain('e2e-attach')
      inUse = 1
      const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
      let out = ''
      pty.onData((x) => { out += x })
      try {
        // Attached: tmux draws the session's own screen in the tab.
        await until('the tmux session\'s screen', () => out.includes('T3:in-2-tmux'))
        // The command is in no process's command line on the host: the wrapper's
        // shell names only its fixed text, and nothing else names the session's
        // command line text (the tmux client's own arguments aside).
        const wrappers = sshRun(`for p in $(pgrep -f -- "aicc_post_connect=[$]AICC"); do ${TOOLS.commandLine('$p')}; echo; done`).out.trim().split('\n').filter(Boolean)
        note('plain-3-wrappers', wrappers)
        expect(wrappers.length).toBeGreaterThan(0)
        for (const w of wrappers) {
          expect(w).toContain('exec "$0" -i')
          expect(w).not.toContain('e2e-attach')
        }
        pty.write('echo "T3:$((40+2))"\r')
        await until('input inside the tmux session', () => out.includes('T3:42'))
        // Detached (tmux's prefix, then d): back to a shell of the user's, interactive, with the command's variable gone.
        pty.write('\x02d')
        await until('the detach', () => /\[detached/.test(out))
        pty.write(`echo "T4:\${AICC_POST_CONNECT-unset}:${INTERACTIVE}:$(pwd)"\r`)
        await until('the shell after the command', () => out.includes(`T4:unset:i:${machine.home}`))
        expect(sshRun(`${tmux} -L aicc-e2e-attach has-session -t e2e-attach && echo alive`).out.trim()).toBe('alive')
      } finally {
        pty.kill()
        await pty.ended
        inUse = 0
        if (OUT) fs.writeFileSync(path.join(OUT, 'plain-3.txt'), out)
      }
      await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
      // Closing the tab ended its terminal and left the tmux session it attached to running, as the usual path does.
      expect(sshRun(`${tmux} -L aicc-e2e-attach has-session -t e2e-attach && echo alive`).out.trim()).toBe('alive')
    } finally {
      sshRun(`${tmux} -L aicc-e2e-attach kill-server 2>/dev/null; true`)
    }
  })

  // Review fix round, and its recheck C2 for a loop: Ctrl-C
  // while a Terminal only tab's post-connect command runs (a tail -f, a
  // watch, an inner ssh waiting on a password, a loop) leaves the tab at an
  // interactive shell in the home folder, as the usual path's typed line
  // leaves a prompt, not ended. The real host's terminal turns the Ctrl-C
  // into SIGINT for the command's foreground job; the wrapper's stop guard
  // (postConnectStopGuard: bash's EXIT trap, any other shell's INT trap)
  // starts the interactive shell. A loop is the case a trap on INT alone did
  // not cover on bash (the CI runner's login shell).
  const stopped: Array<[string, string, string]> = [
    ['e2e-plain-4', 'a single program', 'echo "T5:$((2+3))"; sleep 120'],
    ['e2e-plain-4-loop', 'a loop', 'echo "T5:$((2+3))"; while :; do sleep 120; done'],
  ]
  for (const [id, shape, command] of stopped) it(`a Terminal only tab whose post-connect command (${shape}) is stopped by Ctrl-C: an interactive shell in the home folder, the command's variables gone, the tab not ended`, async () => {
    const plain = plainTerminalOf(id, { postCommand: command })
    const spec = remotePlainLaunchSpec(machine, plain, {}, '~', 100, 30)
    note(`${id}-argv`, spec.argv)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exited = e.exitCode })
    try {
      // The command runs (its line was never typed, so the marker is its output).
      await until('the post-connect command to run', () => out.includes('T5:5'))
      // And its program is running on the host before the Ctrl-C: a Ctrl-C that
      // lands after the echo but before the shell has started `sleep` reaches no
      // program, and zsh (a Mac host's login shell) runs its INT trap only once
      // the program it then starts has ended (its TRAPS_ASYNC is off), 120 s
      // later (run 47359658149, macos-x64). The user's next Ctrl-C would end it;
      // this check is about the one that reaches a running program.
      await untilHost('the command\'s sleep to run on the host', 'pgrep -u "$(id -u)" -f -- "^sleep 120$" | wc -l', '1')
      pty.write('\x03')
      // A line typed as the SIGINT lands may be flushed by the terminal: asked again each second until the shell answers.
      const marker = `T6:unset:gone:i:${machine.home}`
      const deadline = Date.now() + 30_000
      while (!out.includes(marker)) {
        if (exited !== undefined) throw new Error(`the tab ended after Ctrl-C (exit ${exited}), where the usual path leaves a prompt`)
        if (Date.now() > deadline) throw new Error('no interactive shell answered after Ctrl-C')
        pty.write(`echo "T6:\${AICC_POST_CONNECT-unset}:\${aicc_post_connect-gone}:${INTERACTIVE}:$(pwd)"\r`)
        await new Promise((r) => setTimeout(r, 1000))
      }
      expect(exited).toBeUndefined()
      // No sleep of the command is left running for the tab.
      expect(sshRun('pgrep -u "$(id -u)" -f -- "^sleep 120$" | wc -l').out.trim()).toBe('0')
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, `${id}.txt`), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // 2.1.3-beta.37 (the zsh Ctrl-C report): a reading. A Ctrl-C that lands
  // after a post-connect command's output but before its program has the
  // terminal reaches the program's shell and not the program (a race, which
  // the check above does not run into: it waits for the program). Here that
  // case is made on purpose: SIGINT sent to the wrapper's shell alone while
  // its program runs. Read: the process groups (the program's own, and the
  // terminal's foreground group), whether the shell's stop (postConnectStopGuard)
  // ran at once or only once the program ended, and the same at the
  // interactive shell after it, as at the usual path's prompt. Each time a
  // Ctrl-C to the terminal then leaves an interactive shell, the tab not
  // ended, no program left. Readings: ctrl-c-shell-only, and a line in the
  // job's log.
  it('a Terminal only tab whose post-connect command runs, with SIGINT sent to its shell alone, as a Ctrl-C before its program has the terminal is: when the shell\'s stop runs is read, and the same at the interactive shell after it; a Ctrl-C then leaves an interactive shell each time, the tab not ended', async () => {
    const id = 'e2e-plain-7'
    const running = (sleep: string): string => `pgrep -u "$(id -u)" -f -- "^${sleep}$" | wc -l`
    // The program's shell's pid on a line of its own, then that shell's and the program's pid, ppid, process group, the terminal's foreground group, state and name.
    const groupsOf = (sleep: string): string => sshRun(`s=$(pgrep -u "$(id -u)" -f -- "^${sleep}$" | head -n 1); [ -n "$s" ] || { echo none; exit 0; }; p=$(ps -o ppid= -p "$s" | tr -d ' '); echo "shell $p"; ps -o pid=,ppid=,pgid=,tpgid=,stat=,comm= -p "$p"; ps -o pid=,ppid=,pgid=,tpgid=,stat=,comm= -p "$s"`).out.trim()
    const shellOf = (groups: string): string => {
      const pid = /^shell (\d+)$/m.exec(groups)?.[1]
      if (pid === undefined) throw new Error(`no shell read for the program: ${groups}`)
      return pid
    }
    const plain = plainTerminalOf(id, { postCommand: 'echo "T9:$((4+5))"; sleep 117' })
    const spec = remotePlainLaunchSpec(machine, plain, {}, '~', 100, 30)
    note(`${id}-argv`, spec.argv)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exited = e.exitCode })
    /** Ctrl-C to the terminal, then a line asked again each second (the terminal may flush one) until the shell answers with `marker`. */
    const ctrlCThenShell = async (line: string, marker: string): Promise<number> => {
      const from = out.length
      const at = Date.now()
      pty.write('\x03')
      while (!out.slice(from).includes(marker)) {
        if (exited !== undefined) throw new Error(`the tab ended after Ctrl-C (exit ${exited}), where the usual path leaves a prompt`)
        if (Date.now() - at > 30_000) throw new Error('no interactive shell answered after Ctrl-C')
        pty.write(line)
        await new Promise((r) => setTimeout(r, 1000))
      }
      return Date.now() - at
    }
    try {
      await until('the post-connect command to run', () => out.includes('T9:9'))
      await untilHost('the command\'s sleep to run on the host', running('sleep 117'), '1')
      const groups = groupsOf('sleep 117')
      const wrapper = shellOf(groups)
      sshRun(`kill -INT ${wrapper}`)
      await new Promise((r) => setTimeout(r, 5000))
      // The wrapper's stop starts the interactive shell in its place (exec, the same pid): its command line is then no longer the wrapper's.
      const stopAtOnce = !sshRun(`ps -ww -o args= -p ${wrapper}`).out.includes('aicc_post_connect')
      const programRanOn = sshRun(running('sleep 117')).out.trim() === '1'
      const shellMs = await ctrlCThenShell(`echo "T10:\${AICC_POST_CONNECT-unset}:\${aicc_post_connect-gone}:${INTERACTIVE}"\r`, 'T10:unset:gone:i')
      await untilHost('no sleep of the command left', running('sleep 117'), '0')
      // The interactive shell after it, as the usual path's prompt: a line typed there, its program, SIGINT to the shell alone.
      pty.write('sleep 116\r')
      await untilHost('the typed sleep to run on the host', running('sleep 116'), '1')
      const typedGroups = groupsOf('sleep 116')
      sshRun(`kill -INT ${shellOf(typedGroups)}`)
      await new Promise((r) => setTimeout(r, 3000))
      const typedRanOn = sshRun(running('sleep 116')).out.trim() === '1'
      const typedMs = await ctrlCThenShell(`echo "T11:${INTERACTIVE}"\r`, 'T11:i')
      await untilHost('no typed sleep left', running('sleep 116'), '0')
      expect(exited).toBeUndefined()
      const reading = { shell: machine.shell, wrapper: { groups, stopAtOnce, programRanOn, shellAfterCtrlCMs: shellMs }, interactive: { groups: typedGroups, programRanOn: typedRanOn, promptAfterCtrlCMs: typedMs } }
      note('ctrl-c-shell-only', reading)
      console.log(`Ctrl-C reading, SIGINT to the shell alone (${LEG.row.id}, ${LEG.os} ${LEG.arch}): ${JSON.stringify(reading)}`)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, `${id}.txt`), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // Recheck C2: `exit` in the post-connect command ends the
  // tab with its status, as it ends the usual path's connection; the stop
  // guard (bash's EXIT trap) does not turn it into a shell.
  it('a Terminal only tab whose post-connect command exits: the tab ends with its status, no shell started after it', async () => {
    const id = 'e2e-plain-6'
    const spec = remotePlainLaunchSpec(machine, plainTerminalOf(id, { postCommand: 'echo "T7:$((3+4))"; exit 3' }), {}, '~', 100, 30)
    inUse = 1
    const pty = new RemoteHelperPty({ appPtyId: id, machine, installId: machines.installId(), runner, spec, kind: 'away', log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exited = e.exitCode })
    try {
      await until('the post-connect command to run', () => out.includes('T7:7'))
      await until('the terminal to end', () => exited !== undefined)
      expect(exited).toBe(3)
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'plain-6.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // 2.1.3-beta.26 (ADR-030 D8): a Claude Code tab whose
  // config has a post-connect command, through the real helper on the real
  // host: the command runs first in the login shell, in the home folder;
  // then the CLI (the fake one) starts in the session's folder with what the
  // command exported, the command's variable gone and the command on no
  // process's command line. The launch is the app's own (remoteLaunchOf with
  // the config's command).
  it('a Claude Code tab whose config has a post-connect command (D8): the command first, in the home folder; the CLI after it in the session\'s folder, with what it exported', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const id = 'e2e-d8-1'
    const command = 'echo "D8:$((4+4)):$(pwd)"; export AICC_E2E_D8=from-command; cd /'
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath: d, postCommand: command } }, null, () => true, remoteSessionId(id), 100, 30)
    note('d8-1-argv', plan.spec.argv)
    expect(plan.spec.argv[3]).toBe(POST_CONNECT_CLI_WRAPPER)
    expect(plan.spec.argv.join(' ')).not.toContain('AICC_E2E_D8')
    const before = sessionLogs.length
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: sessionLog })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      // The command ran first, in the home folder, where the usual path types it.
      await until('the post-connect command', () => out.includes(`D8:8:${machine.home}`))
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      expect(out.indexOf(`D8:8:${machine.home}`)).toBeLessThan(out.indexOf('FAKE-CLI READY'))
      // In the session's folder, whatever folder the command moved to (the
      // CLI reads its folder as the system has it, any link resolved).
      const physical = sshRun(`cd -- "${d}" && pwd -P`).out.trim()
      pty.write('pwd\r')
      await until('its folder', () => out.includes(`cwd: ${physical}`))
      pty.write('env AICC_E2E_D8\r')
      await until('what the command exported', () => out.includes('env AICC_E2E_D8=from-command'))
      pty.write('env AICC_POST_CONNECT\r')
      await until('the command\'s variable gone', () => out.includes('env AICC_POST_CONNECT unset'))
      pty.write('env COLORFGBG\r')
      await until('the terminal\'s variable', () => out.includes('env COLORFGBG=15;0'))
      if (expectRc) {
        pty.write('env AICC_RC_MARK\r')
        await until('the rc variable', () => out.includes('env AICC_RC_MARK=from-rc'))
      }
      // The command is on no process's command line there (the wrapper's shell is the CLI now), nor in a log line.
      expect(sshRun('pgrep -u "$(id -u)" -f -- "AICC_E2E_[D]8" | wc -l').out.trim()).toBe('0')
      expect(sessionLogs.slice(before).join('\n')).not.toContain('AICC_E2E_D8')
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'd8-1.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
  })

  // The post-connect command runs
  // with none of the wrapper's positional parameters. A setup script it
  // sources with no arguments of its own, one that reads `$1` as its folder
  // (as Yocto's oe-init-build-env does) and then shifts its arguments away,
  // sees `$#` as 0, and the CLI still starts with its program and arguments
  // exactly as the launch gave them (before the fix it saw the wrapper's,
  // and its shifting left the CLI unstarted, with no line).
  it('a Claude Code tab whose post-connect command sources a setup script (D8): the script sees no arguments, and the CLI starts with its own whole', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const id = 'e2e-d8-4'
    expect(sshRun(`printf '%s\\n' 'echo "D8A:$#:\${1-none}"' 'while [ $# -gt 0 ]; do shift; done' > "${d}/d8-setup.sh" && echo made`).out.trim()).toBe('made')
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath: d, postCommand: `. "${d}/d8-setup.sh"` } }, null, () => true, remoteSessionId(id), 100, 30)
    note('d8-4-argv', plan.spec.argv)
    expect(plan.spec.argv[3]).toBe(POST_CONNECT_CLI_WRAPPER)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: sessionLog })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the setup script', () => out.includes('D8A:'))
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      expect(out).toContain('D8A:0:none')
      // Its program and arguments as it was handed them at its start, from the
      // fake CLI's own `argv` answer: each in hex, so every boundary shows, on
      // any host system (2.1.3-beta.29, plan section 5.8; a joined process
      // command line cannot show where one argument ends).
      pty.write('argv\r')
      await until('the CLI\'s own argument list', () => ARGV_LINE.test(out))
      const [, count, list] = ARGV_LINE.exec(out)!
      const argv = list.split(',').map((h) => Buffer.from(h, 'hex').toString('utf8'))
      note('d8-4-cli-argv', argv)
      expect(argv.length).toBe(Number(count))
      expect(argv).toEqual(plan.spec.argv.slice(8))
      const physical = sshRun(`cd -- "${d}" && pwd -P`).out.trim()
      pty.write('pwd\r')
      await until('its folder', () => out.includes(`cwd: ${physical}`))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      sshRun(`rm -f -- "${d}/d8-setup.sh"`)
      if (OUT) fs.writeFileSync(path.join(OUT, 'd8-4.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  // D8: on failure the tab shows the error and a plain shell (opened at
  // once, not offered: the ADR's D8 note of 2026-12-02). A command that
  // fails, or one stopped by Ctrl-C (a loop here, the case a trap on INT
  // alone did not cover on bash), starts no CLI: the tab says why in one line
  // and the user's shell, interactive, is in its place.
  const notStarted: Array<[string, string, string, boolean]> = [
    ['e2e-d8-2', 'fails', 'echo "D8F:$((1+1))"; false', false],
    ['e2e-d8-3', 'is stopped by Ctrl-C', 'echo "D8F:$((1+1))"; while :; do sleep 120; done', true],
  ]
  for (const [id, what, command, ctrlC] of notStarted) it(`a Claude Code tab whose post-connect command ${what} (D8): no CLI; one line says why, and the user's shell is in its place, the tab not ended`, async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath: d, postCommand: command } }, null, () => true, remoteSessionId(id), 100, 30)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: sessionLog })
    let out = ''
    let exited: number | undefined
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exited = e.exitCode })
    try {
      await until('the post-connect command', () => out.includes('D8F:2'))
      if (ctrlC) {
        // Only once the loop's program runs on the host: a Ctrl-C that lands
        // between the echo and the `sleep` reaches no program, and zsh (a Mac
        // host's login shell) runs its INT trap only after the program it then
        // starts has ended (the plain tabs' Ctrl-C tests above, run 47359658149).
        await untilHost('the command\'s sleep to run on the host', 'pgrep -u "$(id -u)" -f -- "^sleep 120$" | wc -l', '1')
        pty.write('\x03')
      }
      const why = ctrlC ? 'The post-connect command was stopped' : 'The post-connect command failed (exit status 1)'
      await until('the line that says why', () => out.includes(`[${why}, so ${plan.name ?? 'Claude Code'} was not started.`) || exited !== undefined)
      expect(exited, out).toBeUndefined()
      // A line typed as the shell starts may be lost: asked again each second until it answers.
      const marker = `D8S:unset:i:${machine.home}`
      const deadline = Date.now() + 30_000
      while (!out.includes(marker)) {
        if (exited !== undefined) throw new Error(`the tab ended (exit ${exited}), where a plain shell should be`)
        if (Date.now() > deadline) throw new Error('no interactive shell answered')
        pty.write(`echo "D8S:\${AICC_POST_CONNECT-unset}:${INTERACTIVE}:$(pwd)"\r`)
        await new Promise((r) => setTimeout(r, 1000))
      }
      expect(out).not.toContain('FAKE-CLI READY')
      expect(sshRun('pgrep -u "$(id -u)" -f -- "^sleep 120$" | wc -l').out.trim()).toBe('0')
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, `${id}.txt`), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
  })

  it('a tab in a project folder (2.1.3-beta.18 section 3.2): the host\'s project and checkout root hooks are in its settings before the app\'s; a link is not read, with one log line', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    // A git checkout whose root has a local settings file, and the session in
    // a subfolder whose project settings name a hook, beside a local settings
    // file that is a link. Made 0700 and 0600, as the user's own.
    const hook = (word: string) => JSON.stringify({ hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: `echo ${word}` }] }] } })
    const hasGit = sshRun('command -v git >/dev/null 2>&1 && echo yes || echo no').out.trim() === 'yes'
    note('project-git', hasGit)
    const made = sshRun(`umask 077 && cd ${d} && mkdir -p repo/.claude repo/sub/.claude && { ${hasGit ? 'git -C repo init -q' : 'true'}; } && printf '%s' '${hook('project')}' > repo/sub/.claude/settings.json && printf '%s' '${hook('root')}' > repo/.claude/settings.local.json && ln -s /etc/hostname repo/sub/.claude/settings.local.json && echo made`)
    expect(made.out.trim(), made.err).toBe('made')
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath: `${d}/repo/sub` } }, null, () => true, remoteSessionId('e2e-tab-3'), 100, 30)
    const before = sessionLogs.length
    const pty = new RemoteHelperPty({ appPtyId: 'e2e-tab-3', machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, log: sessionLog })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      const settings = JSON.parse(sshRun(`cat "${plan.helper.folder}/settings.json"`).out) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
      const stop = settings.hooks.Stop.map((e) => e.hooks[0].command)
      note('project-stop-hooks', stop)
      // The user's own come first (a host line's account may have some), then the project's, the checkout root's, the app's last.
      const own = `'${plan.helper.helperPath}' hook --store '${plan.helper.store}' --session ${plan.helper.sid}`
      // With no git on the host, no checkout root is found, so its file is not read.
      if (hasGit) expect(stop.slice(-3)).toEqual(['echo project', 'echo root', own])
      else expect(stop.slice(-2)).toEqual(['echo project', own])
      const skipped = sessionLogs.slice(before).filter((l) => l.includes('was not read'))
      expect(skipped).toEqual([`[remote-helper] ${plan.helper.sid}: cwd .claude/settings.local.json on ${target.host} was not read (link)`])
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
  })

  // The reads script's owner, mode and size answers, run by a real shell
  // (3.2's fix round: only fake answers fed the app before). Each file is a
  // regular one of the user's in its own private folder, but for what is
  // named; none of their hooks may reach the session's settings.
  it('project files open to others or over the bound are not read, with one log line each (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    // `open`: its settings.json is 300 KiB of valid JSON (over the 256 KiB
    // bound), and its settings.local.json can be written by anyone (0666).
    const big = JSON.stringify({ ...JSON.parse(hookText('big')), pad: 'x'.repeat(300 * 1024) })
    const made = sshRun(`umask 077 && mkdir -p ${d}/proj/open/.claude && cat > ${d}/proj/open/.claude/settings.json && printf '%s' '${hookText('open')}' > ${d}/proj/open/.claude/settings.local.json && chmod 666 ${d}/proj/open/.claude/settings.local.json && ${TOOLS.modeAndSize} ${d}/proj/open/.claude/settings.local.json ${d}/proj/open/.claude/settings.json`, Buffer.from(big))
    note('proj-open-files', made.out)
    expect(made.out.trim().split('\n'), made.err).toEqual([`666 ${hookText('open').length}`, `600 ${Buffer.byteLength(big)}`])
    const open = await tabSettings('e2e-tab-open', `${d}/proj/open`)
    // One comparison, so a failure shows every part that differs.
    expect({
      appLast: open.stop.at(-1) === open.own,
      big: open.stop.includes('echo big'),
      open: open.stop.includes('echo open'),
      skipped: open.skipped.filter((l) => !l.includes(`${open.sid}: home `)),
    }).toEqual({
      appLast: true,
      big: false,
      open: false,
      skipped: [notReadLine(open.sid, 'cwd', '.claude/settings.json', 'size'), notReadLine(open.sid, 'cwd', '.claude/settings.local.json', 'mode')],
    })
  })

  it('a project file of another user\'s (made so by sudo, where it runs with no password: always on the CI runner) is not read, with one log line (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const sudo = sshRun('sudo -n true >/dev/null 2>&1 && echo yes || echo no').out.trim() === 'yes'
    note('proj-sudo', sudo)
    // On the CI runner it must run: the owner answer is not left unexercised there.
    if (onRunner()) expect(sudo, 'sudo with no password on the CI runner').toBe(true)
    if (!sudo) return
    // `other`: its settings.json is made another user's (nobody); still 0600.
    const other = sshRun(`umask 077 && mkdir -p ${d}/proj/other/.claude && printf '%s' '${hookText('other')}' > ${d}/proj/other/.claude/settings.json && sudo -n chown nobody ${d}/proj/other/.claude/settings.json && ${TOOLS.ownerAndMode} ${d}/proj/other/.claude/settings.json`)
    note('proj-other-file', other.out)
    expect(other.out.trim(), other.err).toBe('nobody 600')
    const theirs = await tabSettings('e2e-tab-other', `${d}/proj/other`)
    expect({
      appLast: theirs.stop.at(-1) === theirs.own,
      other: theirs.stop.includes('echo other'),
      skipped: theirs.skipped.filter((l) => !l.includes(`${theirs.sid}: home `)),
    }).toEqual({ appLast: true, other: false, skipped: [notReadLine(theirs.sid, 'cwd', '.claude/settings.json', 'owner')] })
  })

  // A tab that starts in the home folder: that folder is the user's own
  // source, so no project or checkout file is read there. And the user's own
  // settings file is read as Claude Code reads it (3.2's fix round): a
  // dotfiles link (stow, chezmoi, Home Manager) is followed, so its hooks stay
  // in the session's settings. Only on the CI runner is ~/.claude changed for
  // that: settings.json becomes a link to a file holding a Stop hook, and a
  // settings.local.json holding another one shows no project file is read;
  // both are put back as they were.
  it('a tab in the home folder: the user\'s own settings file read as Claude Code reads it, a link followed, and no project or checkout file (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const runnerCase = onRunner()
    let set: ReturnType<typeof sshRun> | undefined
    if (runnerCase) {
      const h = `${d}/home`
      const c = '"${HOME:?}/.claude"'
      // The undo removes only what the step made (the link to this run's
      // file, a local file equal to this run's), moves back what it saved,
      // removes ~/.claude when the step made it, and says whether all of
      // that is done. Set before the step changes anything.
      homeUndo = [
        `if [ -L ${c}/settings.json ] && [ "$(readlink ${c}/settings.json)" = ${h}/hooks.json ]; then rm -f -- ${c}/settings.json; fi`,
        `if [ -f ${c}/settings.local.json ] && [ ! -L ${c}/settings.local.json ] && cmp -s ${c}/settings.local.json ${h}/local.json; then rm -f -- ${c}/settings.local.json; fi`,
        `for f in settings.json settings.local.json; do if [ -e ${h}/saved/$f ] || [ -L ${h}/saved/$f ]; then [ -e ${c}/$f ] || [ -L ${c}/$f ] || mv -- ${h}/saved/$f ${c}/$f; fi; done`,
        `if [ -e ${h}/made-dir ]; then rmdir -- ${c} && rm -f -- ${h}/made-dir; fi`,
        `n=0; for f in saved/settings.json saved/settings.local.json made-dir; do if [ -e ${h}/$f ] || [ -L ${h}/$f ]; then n=1; fi; done; [ $n = 0 ] && echo undone || echo not-undone`,
      ].join('; ')
      // Each file there now saved aside first, then the link and the local file made.
      set = sshRun([
        `umask 077; mkdir -p ${h}/saved || exit 1`,
        `printf '%s' '${hookText('home-link')}' > ${h}/hooks.json && printf '%s' '${hookText('home-local')}' > ${h}/local.json || exit 1`,
        `if [ -e ${c} ] || [ -L ${c} ]; then echo dir-there; else mkdir ${c} && touch ${h}/made-dir && echo dir-made; fi`,
        `for f in settings.json settings.local.json; do if [ -e ${c}/$f ] || [ -L ${c}/$f ]; then mv -- ${c}/$f ${h}/saved/$f || exit 1; echo saved-$f; fi; done`,
        `ln -s ${h}/hooks.json ${c}/settings.json && cp ${h}/local.json ${c}/settings.local.json && echo made`,
      ].join('; '))
      note('home-set', set.out)
    }
    try {
      if (set) expect(set.out.trim().split('\n').pop(), set.err).toBe('made')
      const home = await tabSettings('e2e-tab-home', '~')
      if (runnerCase) {
        // The user's file, a link, is read: its hook first, the app's last,
        // and no settings.local.json of the home folder between them. No
        // project or checkout file is read in the home folder: none is even
        // tried, so nothing is logged.
        expect({ stop: home.stop, skipped: home.skipped }).toEqual({ stop: ['echo home-link', home.own], skipped: [] })
      } else {
        // A host line leaves the account's own files as they are: no project
        // or checkout line, and the app's hooks last.
        expect({ appLast: home.stop.at(-1) === home.own, project: home.skipped.filter((l) => / (cwd|checkout) /.test(l)) }).toEqual({ appLast: true, project: [] })
      }
    } finally {
      if (homeUndo) {
        const undo = sshRun(homeUndo)
        note('home-undo', undo.out)
        expect(undo.out.trim(), undo.err).toBe('undone')
        homeUndo = ''
      }
    }
  })

  it('a tab\'s status line, hook events and tool calls cross the bridge to the app\'s side, each once, and again after its link\'s ssh is killed (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-tab-4'
    const gate = gatedRunner()
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner: gate.runner, spec: plan.spec, plan, signals, log: sessionLog })
    const relays: Relay[] = []
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      const cmd = tabCommands(plan.helper.folder)
      const relay = () => { const r = new Relay(cmd.conductor); relays.push(r); relaysLeft.push(r); return r }

      // The status line: cut to the keep-list and mapped by the Claude
      // package, as the tab's own (no session id, no transcript path, nothing
      // outside the keep-list).
      post(cmd.status, statusPayload('E2E Model', 1))
      await until('the first status line', () => statusOf(id).length === 1)
      expect(statusOf(id)[0]).toEqual({
        model: 'E2E Model 1', modelId: 'e2e-model-1', contextUsedPercent: 11, contextWindowSize: 200000, inputTokens: 1000, outputTokens: 10,
        costUsd: 0.01, rateLimitCurrent: 21, rateLimitCurrentResets: '2030-03-17T17:46:40.000Z',
      })
      // A hook event: cut to the keep-list (no prompt), for the tab.
      post(cmd.hook('Stop'), { hook_event_name: 'Stop', session_id: 'not-this-tab', transcript_path: '/home/someone/t.jsonl', prompt: 'never kept', stop_hook_active: false })
      await until('the first hook event', () => eventsOf(id).length === 1)
      expect([eventsOf(id)[0].kind, eventsOf(id)[0].payload]).toEqual(['Stop', { hook_event_name: 'Stop', session_id: 'not-this-tab', transcript_path: '/home/someone/t.jsonl' }])
      // A tool call: served as the tab's session, its provider's, both ways.
      const a = relay()
      a.call(1, 'first')
      await until('the first tool answer', () => a.answerTo(1).length === 1)
      expect(a.answerTo(1)).toEqual([`served for ${id} as claude: first`])
      expect(servedFor(id)).toEqual([{ id, provider: 'claude' }])

      // The link's ssh is killed, and its new link held back until the holder
      // has let the old one go (its record says it is not attached).
      const link = pty.linkPid
      expect(link).toBeGreaterThan(0)
      gate.hold()
      process.kill(link!)
      const record = `${plan.helper.store}/${plan.helper.sid}.json`
      const start = Date.now()
      for (;;) {
        let attached: unknown
        try { attached = (JSON.parse(sshRun(`cat "${record}"`).out) as { attached?: unknown }).attached } catch { attached = undefined }
        if (attached === false) break
        if (Date.now() - start > 15_000) throw new Error(`the holder did not let the link go (attached: ${String(attached)})`)
        await new Promise((r) => setTimeout(r, 250))
      }
      // Meanwhile: two statuses (the holder keeps the newest only), two hook
      // events (queued), and a tool call from a tool server started in the
      // cut: its stream is kept and the call held. A batch is answered at once
      // while the app is away (relay.rs): its answer shows the relay is away
      // and has read the call before it.
      post(cmd.status, statusPayload('E2E Model', 2))
      post(cmd.status, statusPayload('E2E Model', 3))
      post(cmd.hook('Notification'), { hook_event_name: 'Notification', session_id: 'not-this-tab', message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt', tool_input: { command: 'never kept' } })
      post(cmd.hook('Stop'), { hook_event_name: 'Stop', session_id: 'not-this-tab' })
      const b = relay()
      b.call(2, 'during')
      b.send([{ jsonrpc: '2.0', id: 99, method: 'tools/call', params: { name: 'e2e_echo', arguments: { word: 'probe' } } }])
      await until('the relay to answer the batch as away', () => b.answers.length === 1)
      expect(b.answers).toEqual([[{ jsonrpc: '2.0', id: 99, result: { content: [{ type: 'text', text: 'The app is not connected, try again shortly' }], isError: true } }]])
      expect([statusOf(id).length, eventsOf(id).length, pty.linkPid]).toEqual([1, 1, link])

      // The new link: the tab attaches again, and gets the newest status once,
      // the queued events once each in order, and the held call answered.
      gate.release()
      await until('a new link', () => pty.linkPid !== undefined && pty.linkPid !== link)
      await until('the call made in the cut to be answered', () => b.answerTo(2).length === 1)
      expect(b.answerTo(2)).toEqual([`served for ${id} as claude: during`])
      await until('the newest status', () => statusOf(id).length === 2)
      await until('the queued hook events', () => eventsOf(id).length === 3)
      expect(statusOf(id)[1].model).toBe('E2E Model 3')
      expect(eventsOf(id).slice(1).map((e) => [e.kind, e.payload])).toEqual([
        ['Notification', { hook_event_name: 'Notification', session_id: 'not-this-tab', message: 'Claude needs your permission to use Bash', notification_type: 'permission_prompt' }],
        ['Stop', { hook_event_name: 'Stop', session_id: 'not-this-tab' }],
      ])
      expect(sessionLogs.some((l) => l.includes(`${pty.sid}: the connection closed; attaching again from`))).toBe(true)

      // And all three cross again on the new link: the tool server started
      // before the cut keeps its stream.
      a.call(3, 'after')
      await until('a tool answer after the re-attach', () => a.answerTo(3).length === 1)
      expect(a.answerTo(3)).toEqual([`served for ${id} as claude: after`])
      post(cmd.status, statusPayload('E2E Model', 4))
      post(cmd.hook('SessionStart'), { hook_event_name: 'SessionStart', session_id: 'not-this-tab', source: 'resume' })
      await until('a status and a hook event after the re-attach', () => statusOf(id).length === 3 && eventsOf(id).length === 4)

      // Each once: the whole record of what reached the app's side for the tab.
      note('signals-tab-4', { status: statusOf(id), events: eventsOf(id), served: servedFor(id), a: a.answers, b: b.answers })
      expect(statusOf(id).map((s) => s.model)).toEqual(['E2E Model 1', 'E2E Model 3', 'E2E Model 4'])
      expect(eventsOf(id).map((e) => e.kind)).toEqual(['Stop', 'Notification', 'Stop', 'SessionStart'])
      const seqs = eventsOf(id).map((e) => e.seq)
      expect(seqs.every((s, i) => i === 0 || s > seqs[i - 1])).toBe(true)
      expect(a.answers.map((x) => (x as { id?: unknown }).id)).toEqual([1, 3])
      expect(b.answers.slice(1).map((x) => (x as { id?: unknown }).id)).toEqual([2])
      // Served three times, each as the tab's: the first stream, then both kept streams on the new link.
      expect(servedFor(id)).toEqual([{ id, provider: 'claude' }, { id, provider: 'claude' }, { id, provider: 'claude' }])
      expect(got.status.length + got.events.length).toBe(statusOf(id).length + eventsOf(id).length)
      // A tool server whose input ends exits 0, and printed nothing but its messages.
      for (const r of relays) expect(await r.end()).toBe(0)
      expect(relays.flatMap((r) => r.noise)).toEqual([])
    } finally {
      gate.release()
      for (const r of relays) r.kill()
      pty.kill()
      await pty.ended
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'session-4.txt'), out)
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
    // Its hook state was ended once, for its id, before its folder went.
    expect(got.ended).toEqual([id])
  })

  it('two tabs on the same machine at once: each one\'s status line, hook event and tool call reach its own tab only (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const ids = ['e2e-tab-5', 'e2e-tab-6']
    const before = { status: got.status.length, events: got.events.length, served: got.served.length }
    inUse = 2
    const tabs = ids.map((id) => {
      const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
      const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
      const tab = { id, plan, pty, out: '', relay: undefined as Relay | undefined }
      pty.onData((x) => { tab.out += x })
      return tab
    })
    try {
      for (const t of tabs) await until(`${t.id}'s banner`, () => t.out.includes('FAKE-CLI READY'))
      expect(tabs[0].plan.helper.folder).not.toBe(tabs[1].plan.helper.folder)
      for (const t of tabs) {
        const cmd = tabCommands(t.plan.helper.folder)
        post(cmd.status, statusPayload(`Model of ${t.id}`, 7))
        post(cmd.hook('Notification'), { hook_event_name: 'Notification', session_id: `cli-of-${t.id}`, message: `${t.id} needs you`, notification_type: 'permission_prompt' })
        t.relay = new Relay(cmd.conductor)
        relaysLeft.push(t.relay)
        t.relay.call(1, t.id)
      }
      for (const t of tabs) {
        await until(`${t.id}'s status, hook event and tool answer`, () => statusOf(t.id).length === 1 && eventsOf(t.id).length === 1 && t.relay!.answerTo(1).length === 1)
      }
      note('signals-two-tabs', tabs.map((t) => ({ id: t.id, status: statusOf(t.id), events: eventsOf(t.id), served: servedFor(t.id), answers: t.relay!.answers })))
      for (const t of tabs) {
        expect(statusOf(t.id).map((s) => s.model)).toEqual([`Model of ${t.id} 7`])
        expect(eventsOf(t.id).map((e) => e.payload)).toEqual([{ hook_event_name: 'Notification', session_id: `cli-of-${t.id}`, message: `${t.id} needs you`, notification_type: 'permission_prompt' }])
        expect(t.relay!.answerTo(1)).toEqual([`served for ${t.id} as claude: ${t.id}`])
        expect(servedFor(t.id)).toEqual([{ id: t.id, provider: 'claude' }])
      }
      // Nothing for any other tab.
      expect([got.status.length - before.status, got.events.length - before.events, got.served.length - before.served]).toEqual([2, 2, 2])
      for (const t of tabs) expect(await t.relay!.end()).toBe(0)
    } finally {
      for (const t of tabs) { t.relay?.kill(); t.pty.kill() }
      for (const t of tabs) await t.pty.ended
      inUse = 0
    }
    await untilHost('both holders to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    for (const t of tabs) await untilHost(`${t.id}'s folder to go`, `test -e "${t.plan.helper.folder}" && echo there || echo gone`, 'gone')
    // Each tab's hook state ended once, for its own id.
    expect(got.ended.filter((x) => ids.includes(x)).sort()).toEqual([...ids].sort())
  })

  // The end's removal and Check's sweep, run by a real shell (3.2's fix
  // round: only fake answers fed the app before). A tab's end does not remove
  // its folder while its holder still has a record (`held`): the folder is
  // the next Check's then. A Check removes each session folder whose holder
  // is gone, and keeps a running tab's.
  it('a running tab keeps its folder: its end\'s removal says held, and a Check removes only a folder whose holder is gone (2.1.3-beta.18 section 3.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-tab-7'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
    const live = plan.helper.folder
    // A folder a dropped connection could have left: a session id no tab of
    // this run has, private, with a file in it, and no holder's record.
    const stray = `${path.posix.dirname(live)}/${remoteSessionId('e2e-stray')}`
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      const made = sshRun(`umask 077 && mkdir -m 700 "${stray}" && printf x > "${stray}/settings.json" && test ! -e "${plan.helper.store}/${remoteSessionId('e2e-stray')}.json" && echo made`)
      expect(made.out.trim(), made.err).toBe('made')
      // The end's removal for the running tab: refused, its folder kept.
      const nonce = newNonce()
      const un = await runScript(runner, target, 'unsession', [nonce, machine.did, machines.installId(), plan.helper.sid])
      const res = readScriptResult(un.stdout, nonce)
      note('unsession-held', { code: un.code, values: res ? [...res.values] : null, ok: res?.ok, refused: res?.refused })
      expect([res?.ok, res?.refused], un.stderr).toEqual([false, 'held'])
      expect(sshRun(`test -f "${live}/settings.json" && echo there || echo gone`).out.trim()).toBe('there')
      // A Check: the stray folder goes, the running tab's stays.
      const logsBefore = machineLogs.length
      const r = await machines.check(machine.did)
      note('check-sweep', { r, logs: machineLogs.slice(logsBefore) })
      expect(r.ok, r.message).toBe(expectRc || r.ok)
      // Each named, the stray with the bytes of its one file.
      expect(machineLogs.slice(logsBefore)).toContain(`[remote-helper] ${target.host}: removed the session folder sessions/${remoteSessionId('e2e-stray')} (1 byte); its session has ended`)
      expect(machineLogs.slice(logsBefore)).toContain(`[remote-helper] ${target.host}: kept the session folder sessions/${plan.helper.sid}; its session is still running there`)
      expect(r.message).toMatch(/ Removed the files of (an ended session|[0-9]+ ended sessions) there \([0-9.]+ [KM]B\)\./)
      expect(sshRun(`test -e "${stray}" && echo there || echo gone; test -f "${live}/settings.json" && echo there || echo gone`).out.trim().split('\n')).toEqual(['gone', 'there'])
      // The running tab is still served after the Check.
      pty.write('still\r')
      await until('input after the Check', () => out.includes('echo: still'))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${live}" && echo there || echo gone`, 'gone')
    expect(got.ended.filter((x) => x === id)).toEqual([id])
  })

  // 6.3 (2.1.3-beta.19) had the list the app takes at
  // start-up remove a session folder whose holder is gone, unnamed, on a
  // connection the user did not start. From 2.1.3-beta.25
  // it removes none: the folder a quit leaves goes at the next Check, named.
  it('#475: the start-up list removes no session folder; the next Check removes one whose holder is gone, named, and keeps a running tab\'s', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-tab-63'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
    const live = plan.helper.folder
    // A folder a quit left: a session id no tab of this run has, private, with
    // a file in it, and no holder's record.
    const stray = `${path.posix.dirname(live)}/${remoteSessionId('e2e-quit-left')}`
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      const made = sshRun(`umask 077 && mkdir -m 700 "${stray}" && printf x > "${stray}/settings.json" && test ! -e "${plan.helper.store}/${remoteSessionId('e2e-quit-left')}.json" && echo made`)
      expect(made.out.trim(), made.err).toBe('made')
      const logs: string[] = []
      const listed = await listKept({ runner, installId: machines.installId(), log: (x) => logs.push(x) }, machine)
      note('start-up-list-63', { ok: listed.ok, logs })
      expect(listed.ok, listed.ok ? '' : listed.why).toBe(true)
      expect(logs.filter((l) => l.includes('removed'))).toEqual([])
      expect(sshRun(`test -e "${stray}" && echo there || echo gone; test -f "${live}/settings.json" && echo there || echo gone`).out.trim().split('\n')).toEqual(['there', 'there'])
      // The running tab is still served after the list.
      pty.write('still\r')
      await until('input after the list', () => out.includes('echo: still'))
      // The next Check removes the folder the quit left, named, and keeps the running tab's.
      const logsBefore = machineLogs.length
      const r = await machines.check(machine.did)
      note('check-after-start-up-list', { r, logs: machineLogs.slice(logsBefore) })
      expect(machineLogs.slice(logsBefore)).toContain(`[remote-helper] ${target.host}: removed the session folder sessions/${remoteSessionId('e2e-quit-left')} (1 byte); its session has ended`)
      expect(sshRun(`test -e "${stray}" && echo there || echo gone; test -f "${live}/settings.json" && echo there || echo gone`).out.trim().split('\n')).toEqual(['gone', 'there'])
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await untilHost('its folder to go', `test -e "${live}" && echo there || echo gone`, 'gone')
  })

  // 2.1.3-beta.19 section 1.2: a session kept until it is
  // ended, by section 1.1's helper (`hold --until-ended`), as an SSH
  // Persistent tab's is.
  it('a 3 s clock session ends by its clock; an until-ended one outlives it with no connection, stays listed, attaches again with its replay and launches nothing, takes a status, a hook event and a tool call, and End ends it (2.1.3-beta.19 section 1.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    note('logind', machine.logind)
    const dev = `$HOME/.aicc/${machine.did}`
    const bin = `${dev}/helper/${machine.helper.folder}/aicc-helper`
    // The clock kind, beta.18's: a holder with a 3 s away clock and no connection.
    const clockSid = remoteSessionId('e2e-clock-3s')
    const held = sshRun(`"${bin}" hold --store "${dev}/store" --session ${clockSid} --label e2e-clock-3s --away 3 --detach`)
    expect(held.code, held.err).toBe(0)
    const clockLine = held.out.split('\n').find((l) => l.startsWith('{'))
    const clockRecord = readRecord(JSON.parse(clockLine ?? 'null'), 'unix')
    // The record its detached start printed: the holder runs, of the clock kind.
    expect(clockRecord && [clockRecord.session, untilEnded(clockRecord), clockRecord.away]).toEqual([clockSid, false, 3])
    // The until-ended kind, an SSH Persistent tab's, on the fake CLI.
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-kept-1'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const first = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog, kind: 'until-ended' })
    let out = ''
    first.onData((x) => { out += x })
    let second: RemoteHelperPty | undefined
    const relays: Relay[] = []
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      // 2.1.3-beta.42 (lane MACP41, stage 6): a Claude launch names `pictures` on every system, and the holder, which offers
      // `picture` on a Linux host as on a Mac, writes the clipboard programs itself; the app's `files` exec writes none.
      const pictureLines = () => sessionLogs.filter((l) => l.includes('offers no way to paste a picture')).join('\n')
      expect(first.pasteStandIn, pictureLines()).toBe(true)
      first.write('before\r')
      await until('the echo', () => out.includes('echo: before'))
      // Let go, as Leave running and a quit do: no term.end.
      first.kill()
      await first.ended
      inUse = 0
      // Past the clock holder's 3 s with no connection: it has ended; the kept
      // one runs on, listed as until-ended, with nothing attached.
      await new Promise((r) => setTimeout(r, 6000))
      const listed = await listKept({ runner, installId: machines.installId(), log: sessionLog }, machine)
      expect(listed.ok, listed.ok ? '' : listed.why).toBe(true)
      if (!listed.ok) return
      note('kept-listing', listed.sessions.map((s) => ({ sid: s.session, lifetime: s.lifetime ?? null, away: s.away, attached: s.attached, child: s.child })))
      expect(listed.sessions.some((s) => s.session === clockSid)).toBe(false)
      const kept = listed.sessions.find((s) => s.session === plan.helper.sid)
      expect([kept?.lifetime, kept?.away, kept?.attached, kept?.child]).toEqual(['until-ended', null, false, 'running'])
      // While nothing is attached: a status and a hook event (kept, and queued).
      const cmd = tabCommands(plan.helper.folder)
      const statusBefore = statusOf(id).length
      const eventsBefore = eventsOf(id).length
      post(cmd.status, statusPayload('Kept', 1))
      post(cmd.hook('Stop'), { hook_event_name: 'Stop', session_id: 'not-this-tab' })
      // A re-open: the start's hold exits 3, list mode names it until-ended,
      // and the tab attaches over a new bridge, launching nothing.
      inUse = 1
      const readsBefore = accountsOf(id).length
      second = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog, kind: 'until-ended' })
      let again = ''
      second.onData((x) => { again += x })
      await until('the replay', () => again.includes('echo: before'))
      expect(second.attachedToKept).toBe(true)
      expect(sessionLogs).toContain(`[remote-helper] ${plan.helper.sid}: a session kept for this tab runs on ${target.host}; attaching to it, nothing is launched`)
      // The attach wrote no files and reads nothing for pictures (stage 6: no `standin` or `wlsock` read): the holder
      // kept from the launch above offers `picture`, so the tab takes pictures again on any system.
      expect(second.pasteStandIn, pictureLines()).toBe(true)
      // 1.1's contract: the attach ran the host reads and the field read again
      // (section 3's readHostForStart), through this machine's real helper.
      note('kept-account-reads', accountsOf(id))
      expect(readsBefore).toBe(1)
      expect(accountsOf(id)).toHaveLength(2)
      await until('the newest status', () => statusOf(id).length > statusBefore)
      expect(statusOf(id).at(-1)!.model).toBe('Kept 1')
      await until('the queued hook event', () => eventsOf(id).length === eventsBefore + 1)
      // A tool call after the re-attach, served as the tab's.
      const r = new Relay(cmd.conductor)
      relays.push(r)
      relaysLeft.push(r)
      r.call(1, 'kept')
      await until('the tool answer', () => r.answerTo(1).length === 1)
      expect(r.answerTo(1)).toEqual([`served for ${id} as claude: kept`])
      // One CLI: input reaches the one that was kept.
      second.write('after\r')
      await until('input after the re-attach', () => again.includes('echo: after'))
      expect(await r.end()).toBe(0)
      // End: term.end over a link of its own, then its folder.
      expect(await second.end()).toEqual({ ok: true })
    } finally {
      for (const r of relays) r.kill()
      first.kill()
      if (second) await second.end().catch(() => undefined)
      inUse = 0
    }
    // The bracket keeps this check's own command line from matching itself.
    await untilHost('the kept holder to end', `pgrep -f -- "--session [r]${plan.helper.sid.slice(1)}" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
  })

  // 2.1.3-beta.25 plan phase 2 (its testing methodology's
  // CI line): a Codex tab through the helper, SSH Persistent, its CLI a
  // stand-in (the fake CLI, where the machine's Check found Codex), launched
  // by the Codex package's remote launch: its one session file names the
  // helper copy its CLI runs (so a Check keeps that copy while the session is
  // kept), the hook mode reads its store and session from the CLI's
  // environment, a hook
  // event its hook command posts reaches the app's side cut to the Codex
  // keep-list, a dropped link comes back with its replay, and End ends it.
  // Plan phase 3 (fix round 1): its own connection reads its holder's screen,
  // the hook mode posts its status line from Codex's session file under the
  // CODEX_HOME it is given (numbers and labels only), and Codex's composer
  // rule types a prompt into the screen the holder there drew.
  it('a Codex tab (SSH Persistent) on a stand-in Codex: its package\'s launch, a hook event, its screen read, its status line from its session file, a prompt typed by its composer rule, a dropped link back with its replay, and End (2.1.3-beta.25 phases 2 and 3)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, codex: { path: `${d}/aicc-fake-cli`, version: '0.157.1' }, check: { at: Date.now(), ok: true } }
    const id = 'e2e-codex-1'
    const conversation = '019dd000-0001-7000-8000-0000000000e2'
    inUse = 1
    // LEFT44 (c): Codex lists skills only from its own folder, so a start puts the app's there. Here into a folder of the run's
    // own in the home (never the account's ~/.codex), by the launch's own values.
    const skillsHome = `.aicc-e2e-skills-${newNonce().slice(0, 8)}`
    const via: typeof codexRemoteLaunch = { ...codexRemoteLaunch, launch: (...a) => { const l = codexRemoteLaunch.launch(...a); return l.homeSkills ? { ...l, homeSkills: { ...l.homeSkills, home: skillsHome } } : l } }
    const skillNames = PLUGIN_SKILLS.map(([, name]) => name)
    const skillsThere = (): string[] => sshRun(`for n in ${skillNames.join(' ')}; do k="$HOME/${skillsHome}/skills/$n"; [ -f "$k/SKILL.md" ] && [ -f "$k/${STAGED_SKILL_MARK}" ] && echo "$n"; done; true`).out.split('\n').filter(Boolean)
    const options = { provider: 'codex', codexOptions: { model: 'e2e-model', permissionsPreset: 'standard' } } as const
    const plan = remoteLaunchOf(via, m, options, null, () => true, remoteSessionId(id), 100, 30, true)
    note('codex-argv', plan.spec.argv)
    expect(plan.spec.argv).toContain(`${d}/aicc-fake-cli`)
    expect(plan.first.files.map((f) => f.name)).toEqual(['codex-launch.json', ...PLUGIN_SKILLS.map(([flat]) => flat), 'sk-mark'])
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog, kind: 'until-ended' })
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the stand-in Codex\'s banner', () => out.includes('FAKE-CLI READY'))
      expect(skillsThere()).toEqual(skillNames)
      // The hook mode's store and session reach the CLI on the host.
      pty.write('env AICC_HELPER_SESSION\r')
      await until('the hook mode\'s session variable', () => out.includes(`env AICC_HELPER_SESSION=${plan.helper.sid}`))
      // Its one session file, the user's alone, names the helper copy its CLI runs.
      const modes = sshRun(`${TOOLS.modeAndUid} "${plan.helper.folder}" "${plan.helper.folder}/codex-launch.json"; id -u`).out.trim().split('\n')
      const uid = modes.pop()
      expect(modes).toEqual([`700 ${uid}`, `600 ${uid}`])
      expect(sshRun(`grep -c -F -e '/helper/${machine.helper.folder}/' "${plan.helper.folder}/codex-launch.json"`).out.trim()).not.toBe('0')
      // Its hook command as Codex runs it: the helper's hook mode by its path,
      // the store and session from the environment, the event on standard input.
      const hookEntry = plan.first.args.find((a) => a.startsWith('hooks.SessionStart='))
      expect(hookEntry).toContain(`'${plan.helper.helperPath}' hook`)
      const posted = sshRun(`AICC_HELPER_STORE='${plan.helper.store}' AICC_HELPER_SESSION=${plan.helper.sid} '${plan.helper.helperPath}' hook`, Buffer.from(JSON.stringify({ hook_event_name: 'SessionStart', session_id: conversation, source: 'startup', prompt: 'never kept' })))
      expect([posted.code, posted.out], posted.err).toEqual([0, ''])
      await until('the hook event', () => eventsOf(id).some((e) => e.kind === 'SessionStart'))
      expect(eventsOf(id).find((e) => e.kind === 'SessionStart')!.payload).toEqual({ hook_event_name: 'SessionStart', session_id: conversation })
      // 2.1.3-beta.25 plan phase 3, fix round 1: the tab's own connection
      // reads its holder's screen (the Codex launch's readsScreen), which
      // Codex's composer rule types by.
      expect(pty.screenRead, "the tab's connection acked screen and title").toBeDefined()
      const shown = await pty.screenRead!()
      expect(shown.lines.some((l) => l.text.includes(`env AICC_HELPER_SESSION=${plan.helper.sid}`))).toBe(true)
      // Plan phase 3: the status line from Codex's one session file for the
      // conversation, under the CODEX_HOME the hook's environment names, read
      // by the hook mode at a hook event: numbers and labels only, never the
      // conversation's text or a path.
      const home = `${d}/codex-home`
      const sessionFile = `${home}/sessions/2026/12/02/rollout-2026-12-02T00-59-00-${conversation}.jsonl`
      const wrote = sshRun(`umask 077; mkdir -p "${home}/sessions/2026/12/02" && cat > "${sessionFile}"`, Buffer.from(codexRollout(conversation)))
      expect(wrote.code, wrote.err).toBe(0)
      const statusBefore = statusOf(id).length
      const stop = sshRun(`AICC_HELPER_STORE='${plan.helper.store}' AICC_HELPER_SESSION=${plan.helper.sid} AICC_HELPER_STATUS_FROM=codex-session-file CODEX_HOME='${home}' '${plan.helper.helperPath}' hook`, Buffer.from(JSON.stringify({ hook_event_name: 'Stop', session_id: conversation, turn_id: 'turn-1', transcript_path: sessionFile, last_assistant_message: 'never kept' })))
      expect([stop.code, stop.out], stop.err).toEqual([0, ''])
      await until('the status line from the session file', () => statusOf(id).length > statusBefore)
      const line = statusOf(id).at(-1)!
      note('codex-status', line)
      // "N / window" is the tokens in the window (last 9000 + 1000), the share's own count, not the cumulative 12000.
      expect(line).toMatchObject({ model: 'gpt-5.5', reasoningEffort: 'high', inputTokens: 10000, contextUsedPercent: 5, outputTokens: 3000, contextWindowSize: 200000 })
      for (const never of [d, home, 'never kept', 'secret', 'the answer', '.jsonl']) expect(JSON.stringify(line)).not.toContain(never)
      await until('the Stop event', () => eventsOf(id).some((e) => e.kind === 'Stop'))
      expect(eventsOf(id).find((e) => e.kind === 'Stop')!.payload).toEqual({ hook_event_name: 'Stop', session_id: conversation, turn_id: 'turn-1' })
      // Plan phase 3: a prompt button's text, typed by Codex's composer rule
      // into the screen the holder there drew (the stand-in drawing Codex's
      // ready composer, its footer naming the tab's model), read over the
      // tab's own connection; then its Enter, which the stand-in echoes.
      pty.write('draw-codex e2e-model\r')
      const prompt = 'say hello from the e2e'
      let shot: Awaited<ReturnType<NonNullable<typeof pty.screenRead>>> | null = null
      const typed = await submitToCodexComposer(prompt, {
        settle: async () => { try { shot = await pty.screenRead!() } catch { shot = null } return shot !== null },
        readScreen: () => shot?.lines ?? null,
        readTitle: () => shot?.title ?? null,
        size: () => ({ cols: shot?.cols ?? 100, rows: shot?.rows ?? 30 }),
        write: (data) => pty.write(data),
        live: () => true,
        // CXF38: the stricter check's models (shared/codex-screen.ts CodexFooterModels).
        models: { listed: ['e2e-model'], unlisted: false },
        now: () => Date.now(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      }, { readyWaitMs: 15_000 })
      note('codex-typed', typed)
      expect(typed).toEqual({ delivered: true })
      await until('the typed prompt and its Enter', () => out.includes(`echo: ${prompt}`))
      // A dropped link: the tab comes back by itself, and what is typed after reaches the same program.
      pty.write('before\r')
      await until('the echo', () => out.includes('echo: before'))
      const link = pty.linkPid
      expect(link).toBeGreaterThan(0)
      process.kill(link!)
      await until('a new link', () => pty.linkPid !== undefined && pty.linkPid !== link)
      pty.write('after\r')
      await until('input after the re-attach', () => out.includes('echo: after'))
      // End: term.end over a link of its own, then its folder.
      expect(await pty.end()).toEqual({ ok: true })
    } finally {
      pty.kill()
      inUse = 0
      if (OUT) fs.writeFileSync(path.join(OUT, 'codex-session.txt'), out)
    }
    await untilHost('the Codex tab\'s holder to end', `pgrep -f -- "--session [r]${plan.helper.sid.slice(1)}" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
    // A start with the switches off takes the skills away (they stayed after the first tab ended).
    expect(skillsThere()).toEqual(skillNames)
    const offId = 'e2e-codex-2'
    const off = remoteLaunchOf(via, m, options, null, () => true, remoteSessionId(offId), 100, 30, false, false, { skillsOff: skillNames })
    expect(off.first.files.map((f) => f.name)).toEqual(['codex-launch.json'])
    inUse = 1
    const offPty = new RemoteHelperPty({ appPtyId: offId, machine: m, installId: machines.installId(), runner, spec: off.spec, plan: off, signals, log: sessionLog, kind: 'until-ended' })
    let offOut = ''
    offPty.onData((x) => { offOut += x })
    try {
      await until('the banner with the switches off', () => offOut.includes('FAKE-CLI READY'))
      expect(sshRun(`for n in ${skillNames.join(' ')}; do [ -e "$HOME/${skillsHome}/skills/$n" ] && echo "$n"; done; true`).out.trim()).toBe('')
      expect(await offPty.end()).toEqual({ ok: true })
    } finally {
      offPty.kill()
      inUse = 0
      sshRun(`rm -rf -- "\${HOME:?}/${skillsHome}"`)
    }
    await untilHost('its holder to end', `pgrep -f -- "--session [r]${off.helper.sid.slice(1)}" | wc -l`, '0')
  })

  it('the saved copy of the limits on the machine: read by the field mode, and sent to a tab\'s own connection by the holder\'s limits read (PARI42 PR 8)', async () => {
    // A made-up file of the run's own inside the device folder (never the account's own ~/.claude.json; Remove takes it
    // with the folder), named to the read as a provider package names its file.
    const file = `.aicc/${machine.did}/e2e-limits.json`
    const uuid = '00000000-0000-4000-8000-000000000001'
    const fetched = Date.now() - 60_000
    const doc = JSON.stringify({ oauthAccount: { accountUuid: uuid, emailAddress: 'e2e@example.com' }, cachedUsageUtilization: { fetchedAtMs: fetched, accountUuid: uuid, utilization: { limits: [{ group: 'weekly', kind: 'weekly_scoped', percent: 10, resets_at: '2030-03-17T17:46:40Z', severity: 'normal', scope: { model: { display_name: 'E2E' } } }] } } })
    expect(sshRun(`umask 077 && printf '%s' '${doc}' > "$HOME/${file}" && echo made`).out.trim()).toBe('made')
    const copy = { at: fetched, accountUuid: uuid, limits: [{ group: 'weekly', kind: 'weekly_scoped', percent: 10, resetsAt: '2030-03-17T17:46:40Z', severity: 'normal', model: 'E2E' }], extra: null }
    const account = { uuid, email: 'e2e@example.com' }
    // The field mode, by the app's own field script (an older holder's path).
    const nonce = newNonce()
    const field = sshRun(scriptCommand('field', [nonce, machine.did, machines.installId(), machine.helper.folder, machine.helper.sha256, file, 'usageLimits']))
    const read = readLimitsObject(afterHashLine(field.out, nonce).replace(/\r?\n$/, ''))
    note('limits-field', { out: field.out, err: field.err, code: field.code })
    expect([read?.copy, read?.account], field.err).toEqual([copy, account])
    // The holder's limits read, over a tab's own connection.
    const m: RemoteMachineRecord = { ...machine, claudePath: `${remoteFakeDir}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const via: typeof claudeRemoteLaunch = { ...claudeRemoteLaunch, limitsCopyFile: () => file }
    const id = 'e2e-limits-1'
    inUse = 1
    const plan = remoteLaunchOf(via, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
    try {
      await until('the copy of the limits', () => got.limits.some((l) => l.id === id))
      const sent = got.limits.find((l) => l.id === id)!.report
      note('limits-read', sent)
      expect([sent.copy, sent.account]).toEqual([copy, account])
      // Followed to what the strip draws (noteHelperLimits): the made-up window by its name, with the time it was read; its
      // reset, further ahead than a week, is left out.
      const drawn = await drawnFromLimits(id, sent, account.email)
      note('limits-drawn', drawn)
      expect(drawn.usageBuckets).toEqual([expect.objectContaining({ key: 'weekly_scoped:E2E', label: 'E2E', percent: 10, resetsAt: '', readingAt: expect.any(Number) })])
      expect(await pty.end()).toEqual({ ok: true })
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
      sshRun(`rm -f -- "$HOME/${file}"`)
    }
    await untilHost('the limits tab\'s holder to end', `pgrep -f -- "--session [r]${plan.helper.sid.slice(1)}" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
  })

  // PARI42 PR 9 (scope 5.11): the machine renews its own copy. A stand-in CLI: it answers the one usage run as Claude Code does (it
  // reads a made-up sign-in of the run's own and writes the copy), and every other call is the fake CLI's. No real sign-in, and no
  // usage address. The copy it renews is a made-up file of the run's own in the device folder, past its window's reset, so the app
  // asks for the run by its own rule (machine-limits.ts) once the session's first 30 seconds are over and its status said a version.
  it('the machine renews its own saved limits by the launch\'s one line: a made-up sign-in, once; a run that hangs ends with the session; on a Mac a Keychain only a post-connect command unlocked (PARI42 PR 9)', async () => {
    const d = `${remoteFakeDir}/reading`
    const file = `.aicc/${machine.did}/e2e-reading.json`
    const uuid = '00000000-0000-4000-8000-000000000002'
    const email = 'e2e@example.com'
    const mac = LEG.os === 'Darwin'
    const keychain = `${d}/reading.keychain-db`
    const service = 'aicc-e2e-usage'
    const password = randomBytes(12).toString('hex')
    const fileToken = `made-up-file-${randomBytes(8).toString('hex')}`
    const keychainToken = `made-up-keychain-${randomBytes(8).toString('hex')}`
    const copyText = (fetched: number | '%s', percent: number, resetsAt: string) => JSON.stringify({
      oauthAccount: { accountUuid: uuid, emailAddress: email },
      cachedUsageUtilization: { fetchedAtMs: fetched, accountUuid: uuid, utilization: { limits: [{ group: 'session', kind: 'session', percent, resets_at: resetsAt, severity: 'normal' }] } },
    }).replace('"%s"', '%s')
    const script = [
      '#!/bin/sh',
      `d='${d}'`,
      'if [ "$1" = -p ] && [ "$2" = /usage ]; then',
      '  printf \'%s\\n\' "$*" >> "$d/args"',
      `  if [ -f "$d/keychain" ]; then tok=$(security find-generic-password -s ${service} -w "$(cat "$d/keychain")" 2>/dev/null) || tok=locked`,
      '  else tok=$(cat "$d/signin"); fi',
      '  printf \'%s\\n\' "$tok" >> "$d/runs"',
      '  if [ -f "$d/hang" ]; then sleep 300 & printf \'%s\\n\' "$!" > "$d/child"; wait; fi',
      '  [ "$tok" = locked ] && exit 1',
      '  sleep 2',
      `  printf '${copyText('%s', 5, '2030-03-17T17:46:40Z')}' "$(($(date +%s) * 1000))" > "$HOME/${file}.new" && mv "$HOME/${file}.new" "$HOME/${file}"`,
      '  exit $?',
      'fi',
      `exec '${remoteFakeDir}/aicc-fake-cli' "$@"`,
      '',
    ].join('\n')
    const made = sshRun(`umask 077 && mkdir -p '${d}' && cat > '${d}/claude' && chmod 700 '${d}/claude' && printf '%s' '${fileToken}' > '${d}/signin' && echo made`, Buffer.from(script))
    expect(made.out.trim(), made.err).toBe('made')
    /** The copy as it stands before a run: read an hour ago, its window reset half an hour ago. */
    const seed = () => expect(sshRun(`umask 077 && printf '%s' '${copyText(Date.now() - 3_600_000, 80, new Date(Date.now() - 1_800_000).toISOString())}' > "$HOME/${file}" && echo made`).out.trim()).toBe('made')
    // Whole lines only: what stands after the last line end may be half written.
    const lines = (name: string) => sshRun(`cat '${d}/${name}' 2>/dev/null; true`).out.split('\n').slice(0, -1).filter(Boolean)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/claude`, check: { at: Date.now(), ok: true } }
    const via: typeof claudeRemoteLaunch = { ...claudeRemoteLaunch, limitsCopyFile: () => file }
    const runArgs = claudeRemoteLaunch.limitsReading!({ reconnect: false, cwd: d, settings: null, tools: true }, m, remoteHelperCommands(m, remoteSessionId('e2e-reading')))!.args
    /** The tab that is open, ended in the finally whatever failed: a holder left running would make the checks after this one red for
     *  what they are not. */
    const left: { tab?: { plan: RemoteLaunchPlan; pty: RemoteHelperPty } } = {}
    const open = async (id: string, extra: { postCommand?: string } = {}) => {
      seed()
      // The clocks are kept by machine and folder; a new tab of the run starts them afresh, with no wait after a reset.
      _resetMachineLimitsForTest({ random: () => 0 })
      inUse = 1
      const plan = remoteLaunchOf(via, m, { model: 'e2e-model', ssh: { host: target.host, port: target.port, username: target.user, remotePath: d, ...extra } }, null, () => true, remoteSessionId(id), 100, 30, true)
      expect(plan.spec.reading?.argv.slice(-runArgs.length)).toEqual(runArgs)
      const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
      left.tab = { plan, pty }
      await until(`${id}: the copy of the limits`, () => got.limits.some((l) => l.id === id), 60_000)
      // The session's status says its version, as Claude Code's does: a status always names its model too, and one with nothing to
      // show is not read at all.
      post(tabCommands(plan.helper.folder).status, { ...statusPayload('Reading', 1), version: '2.1.332' })
      return { plan, pty }
    }
    const renewed = (id: string) => got.limits.some((l) => l.id === id && l.report.copy?.limits[0]?.percent === 5)
    const reports = (id: string) => got.limits.filter((l) => l.id === id).map((l) => l.report)
    /** What the strip draws of one of a tab's reports, each window as the strip reads it: `not-read` (Not read) past its reset with
     *  no reading since, else its figure. */
    const shown = async (id: string, report: HelperLimitsReport) =>
      ((await drawnFromLimits(id, report, email)).usageBuckets as Array<Parameters<typeof windowShown>[0]>).map((b) => windowShown(b, Date.now()))
    const notRead = [expect.objectContaining({ kind: 'not-read' })]
    const close = async (t: { plan: RemoteLaunchPlan; pty: RemoteHelperPty }) => {
      expect(await t.pty.end()).toEqual({ ok: true })
      t.pty.kill()
      await t.pty.ended
      delete left.tab
      inUse = 0
      await untilHost('the reading tab\'s holder to end', `pgrep -f -- "--session [r]${t.plan.helper.sid.slice(1)}" | wc -l`, '0')
    }
    try {
      // A sign-in in a file.
      const one = await open('e2e-reading-file')
      // Before the run: the window is past its reset.
      expect(await shown('e2e-reading-file', reports('e2e-reading-file')[0])).toEqual(notRead)
      await until('the run', () => lines('runs').length === 1, 150_000)
      await until('the renewed figure', () => renewed('e2e-reading-file'), 60_000)
      expect(await shown('e2e-reading-file', reports('e2e-reading-file').at(-1)!)).toEqual([{ kind: 'current', percent: 5 }])
      expect(lines('runs')).toEqual([fileToken])
      expect(lines('args')).toEqual([runArgs.join(' ')])
      await close(one)

      // A run that hangs is ended with the session, with what it started.
      expect(sshRun(`touch '${d}/hang' && echo ok`).out.trim()).toBe('ok')
      const hung = await open('e2e-reading-hang')
      let child = 0
      await until('the hanging run and its child', () => (child = pidIn(sshRun(`cat '${d}/child' 2>/dev/null; true`).out) ?? 0) > 0, 150_000)
      expect(child).toBeGreaterThan(1)
      expect(sshRun(`kill -0 ${child} && echo alive`).out.trim()).toBe('alive')
      await close(hung)
      await untilHost('the run\'s child to end with the session', `kill -0 ${child} 2>/dev/null && echo alive || echo gone`, 'gone')
      expect(sshRun(`rm -f -- '${d}/hang' && echo ok`).out.trim()).toBe('ok')
      note('reading-file', { runs: lines('runs').length })

      if (mac) {
        // A throwaway keychain of the run's own with a made-up sign-in, then locked: a new connection finds it locked.
        const kc = sshRun(`security create-keychain -p '${password}' '${keychain}' && security set-keychain-settings '${keychain}' && security add-generic-password -A -a "$USER" -s ${service} -w '${keychainToken}' '${keychain}' && security lock-keychain '${keychain}' && printf '%s' '${keychain}' > '${d}/keychain' && rm -f -- '${d}/signin' && echo made`)
        expect(kc.out.trim(), kc.err).toBe('made')
        const unlock = `security unlock-keychain -p '${password}' '${keychain}' && echo ran >> '${d}/post-ran'`
        const before = lines('runs').length
        const unlocked = await open('e2e-reading-unlocked', { postCommand: unlock })
        await until('the run after the post-connect command', () => lines('runs').length === before + 1, 150_000)
        await until('the figure from the unlocked keychain', () => renewed('e2e-reading-unlocked'), 60_000)
        expect(lines('runs').at(-1)).toBe(keychainToken)
        expect(lines('post-ran')).toEqual(['ran'])
        // Recorded only, as K5 was: the same run over a connection of its own, which unlocked nothing.
        const over = sshRun(`'${d}/claude' -p /usage >/dev/null 2>&1; tail -n 1 '${d}/runs'`).out.trim()
        note('reading-keychain-new-connection', { found: over === keychainToken ? 'unlocked' : over })
        await close(unlocked)
        // The control: the same tab without the command finds the keychain locked, and the copy is not renewed.
        expect(sshRun(`security lock-keychain '${keychain}' && echo ok`).out.trim()).toBe('ok')
        const sofar = lines('runs').length
        const locked = await open('e2e-reading-locked')
        await until('the run that finds it locked', () => lines('runs').length === sofar + 1, 150_000)
        await new Promise((r) => setTimeout(r, 5_000))
        expect(lines('runs').at(-1)).toBe('locked')
        expect(renewed('e2e-reading-locked')).toBe(false)
        expect(await shown('e2e-reading-locked', reports('e2e-reading-locked').at(-1)!)).toEqual(notRead)
        await close(locked)
        note('reading-keychain', { runs: lines('runs').length })
      }
    } finally {
      if (left.tab) {
        const still = left.tab.pty
        const bounded = (p: Promise<unknown>) => Promise.race([p, new Promise((r) => setTimeout(r, 30_000))])
        // Its own faults are caught: the one above is the one to see.
        try { await bounded(still.end()) } catch { /* ended below */ }
        try { still.kill(); await bounded(still.ended) } catch { /* the files go all the same */ }
      }
      inUse = 0
      _resetMachineLimitsForTest()
      if (mac) sshRun(`security delete-keychain '${keychain}' 2>/dev/null; true`)
      if (/^\/[A-Za-z0-9._/-]+\/aicc-e2e\.[A-Za-z0-9]+\/reading$/.test(d)) sshRun(`rm -rf -- '${d}'`)
      sshRun(`rm -f -- "$HOME/${file}" "$HOME/${file}.new"`)
    }
  }, 900_000)

  // 2.1.3-beta.19 section 1.2, the Rocky host line's finding 1: the holder's
  // tree ended on the host as a restart would (the holder and its CLI killed
  // at once). The tab's re-attach reaches the machine and its bridge finds no
  // holder: the tab says the session is over at that first try (no "not back
  // yet" line, no 95 s of tries); the list then names no such session, and
  // its folder, record and socket go.
  it('a kept session whose holder\'s tree is killed on the host: the tab says it is over at its first try, and the list then names no such session (2.1.3-beta.19 section 1.2)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-kept-killed'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const sid = plan.helper.sid
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog, kind: 'until-ended' })
    let out = ''
    let exit: number | null = null
    let shownAtExit = ''
    pty.onData((x) => { out += x })
    pty.onExit((e) => { exit = e.exitCode; shownAtExit = out })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      // The holder's process id from its record; its CLI is its child.
      const rec = JSON.parse(sshRun(`cat "$HOME/.aicc/${machine.did}/store/${sid}.json"`).out) as { pid: number }
      expect(Number.isInteger(rec.pid) && rec.pid > 1).toBe(true)
      const kids = sshRun(`pgrep -P ${rec.pid} || true`).out.trim().split(/\s+/).filter((p) => /^[0-9]+$/.test(p))
      note('kept-killed-tree', { holder: rec.pid, children: kids })
      expect(kids.length).toBeGreaterThan(0)
      const logsBefore = sessionLogs.length
      const killedAt = Date.now()
      // One kill for the whole tree, as before. Its own status is kept, not
      // required: a child that ended between the list and the kill makes it
      // say non-zero with the tree as dead (run 47363670354, macos-arm64, read
      // only as an empty answer). What is required: the exec ran, and no
      // process of the tree runs after it (one its parent has not yet reaped
      // shows as a zombie, Z, and is not running). The exec's own shell ($$)
      // is in the ps list, so that an empty answer cannot be a ps that never
      // ran: ps prints a line for it, and the awk names it "ps ran".
      const tree = [String(rec.pid), ...kids]
      const killed = sshRun(`kill -KILL ${tree.join(' ')}; echo "kill $?"; sleep 0.5; ps -o pid=,stat= -p ${tree.join(',')},$$ | awk -v me=$$ '$1 == me {print "ps ran"; next} $2 !~ /^Z/ {print "running " $1}'; true`)
      note('kept-killed-kill', { code: killed.code, out: killed.out, err: killed.err.slice(-600) })
      const said = killed.out.trim().split('\n').map((l) => l.trim()).filter(Boolean)
      expect(said[0], `the kill's exec did not answer: ${killed.err.slice(-300)}`).toMatch(/^kill [0-9]+$/)
      expect(said.filter((l) => l === 'ps ran'), `ps did not list the exec's own shell: ${killed.err.slice(-300)}`).toHaveLength(1)
      expect(said.slice(1).filter((l) => l !== 'ps ran'), 'a process of the killed tree still runs').toEqual([])
      await until('the tab\'s end', () => exit !== null, 30_000)
      note('kept-killed-ms', Date.now() - killedAt)
      expect(shownAtExit).toContain(`[This tab's session on ${target.host} is over: no session helper holds it there any more (it ended there, or the machine restarted). Restart starts a new session and resumes the conversation.]`)
      expect(shownAtExit).not.toContain('The session runs on there')
      // The bound: the first try after the drop got the machine's answer.
      expect(sessionLogs.slice(logsBefore).filter((l) => l.includes(`${sid}: the link to`))).toEqual([])
    } finally {
      // Ends the holder if a check above failed before the kill; a gone one counts as ended.
      await pty.end().catch(() => undefined)
      inUse = 0
    }
    // The machine's side: list mode names no such session, and its record goes.
    // Its folder went with the End above (a holder already gone counts as ended,
    // then its folder is removed); the start-up list removes none (the 6.3 case's).
    const listed = await listKept({ runner, installId: machines.installId(), log: sessionLog }, machine)
    expect(listed.ok, listed.ok ? '' : listed.why).toBe(true)
    if (!listed.ok) return
    expect(listed.sessions.some((s) => s.session === sid)).toBe(false)
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
    await untilHost('its record to go', `test -e "$HOME/.aicc/${machine.did}/store/${sid}.json" && echo there || echo gone`, 'gone')
    await untilHost('no process of it', `pgrep -f -- "--session [r]${sid.slice(1)}" | wc -l`, '0')
  })

  it('a list and an attach to an until-ended holder from a bridge of another build: an app update that changed the helper, after its Check; the first build\'s folder stays while its holder\'s files name it, and the next Check removes it, named (2.1.3-beta.19 section 1.2)', async () => {
    const other = await readBundledHostHelper(await otherBuild(), LEG.row)
    if (!other.ok) throw new Error(`the other build and its manifest do not read: ${other.why}`)
    expect(other.helper.sha256).not.toBe(helper.sha256)
    expect(other.helper.version).not.toBe(helper.version)
    note('other-helper', { version: other.helper.version, sha256: other.helper.sha256 })
    const d = remoteFakeDir
    const m: RemoteMachineRecord = { ...machine, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-kept-2'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const first = new RemoteHelperPty({ appPtyId: id, machine: m, installId: machines.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog, kind: 'until-ended' })
    let out = ''
    first.onData((x) => { out += x })
    let later: RemoteHelperPty | undefined
    // The device folder's own entries, and its helper/ folder's, as ls lists them.
    const lsDevice = (sub: string) => sshRun(`D=${machine.did}; ls -A "$HOME/.aicc/$D${sub}"`).out.trim().split('\n').filter(Boolean).sort()
    let updated: RemoteMachines | undefined
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      first.write('kept by the first build\r')
      await until('the echo', () => out.includes('echo: kept by the first build'))
      first.kill()
      await first.ended
      // The update's Check: the other build installed beside the first, which
      // the kept holder still runs from; nothing is ended.
      const store = memoryStore()
      store.write({ v: 1, installId: machines.installId(), machines: machines.list() })
      updated = new RemoteMachines({ runner, store, bundled: async () => ({ ok: true, helpers: [other.helper] }), inUse: () => 0, log: (x) => { machineLogs.push(x) } })
      const logsBefore = machineLogs.length
      const checked = await updated.check(machine.did)
      note('other-check', { checked, logs: machineLogs.slice(logsBefore) })
      expect(checked.ok, checked.message).toBe(true)
      const after = updated.get(machine.did)!
      expect(after.helper.sha256).toBe(other.helper.sha256)
      // The first build's folder stays beside the other's while its kept
      // holder's own files name it (2.1.3-beta.19; per folder and named from
      // 2.1.3-beta.24): the Check's answer and log say so.
      const both = lsDevice('/helper')
      note('helper-folders-while-held', { helper: both, store: lsDevice('/store') })
      expect(both).toEqual([helper.folder, other.helper.folder].sort())
      expect(machineLogs.slice(logsBefore).filter((l) => l.includes('helper folder'))).toEqual([`[remote-helper] ${target.host}: kept the earlier session helper folder helper/${helper.folder}; a session kept there may still use it`])
      expect(checked.message).toContain(' Kept 1 earlier copy that a session kept there may still use; a Check after that session ends removes it.')
      // The other build's list names the first build's until-ended holder.
      const listed = await listKept({ runner, installId: machines.installId(), log: sessionLog }, after)
      expect(listed.ok, listed.ok ? '' : listed.why).toBe(true)
      if (!listed.ok) return
      const kept = listed.sessions.find((s) => s.session === plan.helper.sid)
      expect(kept?.lifetime).toBe('until-ended')
      expect(kept?.helper).toBe(helper.version)
      // And its bridge attaches to it: the replay, and input to the same CLI.
      const m2: RemoteMachineRecord = { ...after, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
      const plan2 = remoteLaunchOf(claudeRemoteLaunch, m2, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
      later = new RemoteHelperPty({ appPtyId: id, machine: m2, installId: machines.installId(), runner, spec: plan2.spec, plan: plan2, signals, log: sessionLog, kind: 'until-ended' })
      let again = ''
      later.onData((x) => { again += x })
      await until('the replay through the other build', () => again.includes('echo: kept by the first build'))
      expect(later.attachedToKept).toBe(true)
      expect(sessionLogs.filter((l) => l === `[remote-helper] ${plan.helper.sid}: a session kept for this tab runs on ${target.host}; attaching to it, nothing is launched`)).toHaveLength(1)
      later.write('through the other build\r')
      await until('input through the other build', () => again.includes('echo: through the other build'))
      expect(await later.end()).toEqual({ ok: true })
    } finally {
      first.kill()
      if (later) await later.end().catch(() => undefined)
      inUse = 0
    }
    await untilHost('the kept holder to end', `pgrep -f -- "--session [r]${plan.helper.sid.slice(1)}" | wc -l`, '0')
    // With that holder ended and no record left (list mode drops a gone
    // holder's), the next Check removes the earlier build's folder, and only
    // it: this build's folder, the owner marker, store/ and sessions/ stay
    // (2.1.3-beta.19). Remove, next, still takes everything.
    if (!updated) throw new Error('the update\'s Check did not run')
    const top = lsDevice('')
    const logsBefore = machineLogs.length
    const rechecked = await updated.check(machine.did)
    note('helper-folders-after-end', { rechecked, logs: machineLogs.slice(logsBefore), helper: lsDevice('/helper'), store: lsDevice('/store'), top: lsDevice('') })
    expect(rechecked.ok, rechecked.message).toBe(true)
    expect(lsDevice('/helper')).toEqual([other.helper.folder])
    expect(lsDevice('')).toEqual(top)
    expect(top).toEqual(expect.arrayContaining(['helper', 'owner', 'sessions', 'store']))
    // Named, with its size, in the answer and in one log line.
    const removedLines = machineLogs.slice(logsBefore).filter((l) => l.includes('removed the earlier session helper folder'))
    expect(removedLines).toHaveLength(1)
    expect(removedLines[0].startsWith(`[remote-helper] ${target.host}: removed the earlier session helper folder helper/${helper.folder} (`)).toBe(true)
    expect(removedLines[0]).toMatch(/ \([1-9][0-9]* bytes\); no session kept there uses it$/)
    expect(rechecked.message).toMatch(/ Removed 1 earlier copy of the session helper there \([0-9.]+ (MB|KB)\)\.$/)
    current = updated
  })

  // 2.1.3-beta.20 section 3 (Sign in on this machine), with stand-in account
  // folders of the run's own (their sign-in files hold no real sign-in): the
  // folder made 0700 with the app's marker and its links into ~/.claude only;
  // one read of every sign-in through the helper's field mode, which never
  // prints a token; a launch on it as the app launches, with the folder as the
  // CLI's config folder, by the second name the app gives it on Linux (#862);
  // and Sign out removing its own folder only. The CLI's own sign-out may not
  // be there (the CI runner has no claude): the folder goes all the same.
  it('a stand-in account folder: made with links into ~/.claude only, read without its token, launched on as the CLI\'s config folder, and signed out alone (2.1.3-beta.20 section 3)', async () => {
    // The machine as its list holds it now (the update case's Check put the other build there).
    const list = current ?? machines
    const rec = list.get(machine.did)!
    const tag = newNonce().slice(0, 8)
    const a = `profile-e2e-${tag}-a`
    const b = `profile-e2e-${tag}-b`
    const ctx = { runner, installId: list.installId(), log: (x: string) => { sessionLog(x) } }
    const via = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => [{ id: a, accountEmail: 'e2e-a@example.com', name: 'E2E A' }, { id: b, accountEmail: 'e2e-b@example.com', name: 'E2E B' }] }
    const folderA = accountFolder(machine, a)
    const folderB = accountFolder(machine, b)
    const c = `profile-e2e-${tag}-c`
    const folderC = accountFolder(machine, c)
    const secret = `e2e-not-a-token-${tag}`
    try {
      for (const id of [a, b]) expect(await prepareAccountFolder(ctx, rec, via, id, 'make', 'keep'), id).toEqual({ ok: true, own: [] })
      // #862: on Linux each folder has its second name, a link to itself; on a Mac there is nothing of that name.
      for (const f of [folderA, folderB]) {
        expect(sshRun(`if [ -L "${f}/.claude" ]; then readlink "${f}/.claude"; elif [ -e "${f}/.claude" ]; then echo other; else echo none; fi`).out.trim()).toBe(rec.os === 'Linux' ? '.' : 'none')
      }
      const shape = sshRun(`${TOOLS.modeAndUid} "${folderA}" "$HOME/.aicc/accounts"; id -u; cat "${folderA}/.aicc-account"; for n in projects memory agents skills commands plugins CLAUDE.md; do readlink "${folderA}/$n"; done`).out.trim().split('\n')
      note('account-folder', shape)
      const uid = shape[2]
      // The marker names the profile id and this install (2.1.3-beta.20 fix round, MAJOR-1).
      expect(shape.slice(0, 4)).toEqual([`700 ${uid}`, `700 ${uid}`, uid, `aicc-account 1 ${a} ${list.installId()}`])
      expect(shape.slice(4)).toEqual(['projects', 'memory', 'agents', 'skills', 'commands', 'plugins', 'CLAUDE.md'].map((n) => `${machine.home}/.claude/${n}`))
      // A's stand-in sign-in, holding a token the read must never print.
      const write = sshRun(`umask 077 && printf '%s' '{"oauthAccount":{"emailAddress":"e2e-a@example.com"}}' > "${folderA}/.claude.json" && printf '%s' '{"claudeAiOauth":{"accessToken":"${secret}","refreshToken":"${secret}","expiresAt":1764000000000,"subscriptionType":"max"}}' > "${folderA}/.credentials.json" && echo made`)
      expect(write.out.trim(), write.err).toBe('made')
      const nonce = newNonce()
      const raw = await runScript(runner, target, 'accounts', [nonce, rec.did, list.installId(), rec.helper.folder, rec.helper.sha256, '.claude.json', '.claude/.credentials.json', '.claude.json', '.credentials.json', 'oauthAccount.emailAddress', 'claudeAiOauth.subscriptionType,claudeAiOauth.rateLimitTier,claudeAiOauth.expiresAt'])
      note('accounts-read', raw.stdout)
      expect(raw.stdout).not.toContain(secret)
      expect(readScriptResult(raw.stdout, nonce)?.ok, raw.stdout).toBe(true)
      const read = await readMachineAccounts(ctx, rec, via)
      expect(read.ok, read.why).toBe(true)
      expect(read.accounts.find((x) => x.profileId === a)).toMatchObject({ state: 'signed-in-here', folder: true, facts: { identity: 'e2e-a@example.com', plan: 'max', expiresAt: 1764000000000 } })
      expect(read.accounts.find((x) => x.profileId === b)).toMatchObject({ state: 'not-signed-in', folder: true })
      // A refresh writes its settings copy (a link there replaced, never written through).
      expect(sshRun(`ln -s /dev/null "${folderA}/settings.json" && echo made`).out.trim()).toBe('made')
      expect(await prepareAccountFolder(ctx, rec, via, a, 'refresh', '{"theme":"dark"}\n')).toEqual({ ok: true, own: [] })
      expect(sshRun(`test -L "${folderA}/settings.json" && echo link || cat "${folderA}/settings.json"`).out.trim()).toBe('{"theme":"dark"}')
      // A launch on it, its folder named as the app's own start names it: the fake CLI sees that as its config folder.
      if (remoteFakeDir) {
        const m: RemoteMachineRecord = { ...rec, claudePath: `${remoteFakeDir}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
        const named = accountLaunchFolder(via, m, a)
        const given = named.cliConfigDir ?? named.configDir
        expect(given).toBe(rec.os === 'Linux' ? `${folderA}/.claude` : folderA)
        const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId('e2e-acct'), 100, 30, false, false, named)
        const pty = new RemoteHelperPty({ appPtyId: 'e2e-acct', machine: m, installId: list.installId(), runner, spec: plan.spec, plan, log: sessionLog })
        let out = ''
        pty.onData((d) => { out += d })
        try {
          await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
          pty.write('env CLAUDE_CONFIG_DIR\r')
          await until('its config folder', () => out.includes(`env CLAUDE_CONFIG_DIR=${given}`))
        } finally {
          pty.kill()
          await pty.ended
        }
      }
      // Sign out: A's folder goes, B's stays; then B's.
      const outA = await signOutOnMachine(ctx, rec, via, { profileId: a })
      note('sign-out-a', outA)
      expect(outA).toMatchObject({ ok: true, removed: true, gone: false })
      expect(sshRun(`test -e "${folderA}" && echo there || echo gone; test -d "${folderB}" && echo there || echo gone`).out.trim().split('\n')).toEqual(['gone', 'there'])
      expect(await signOutOnMachine(ctx, rec, via, { profileId: a })).toEqual({ ok: true, logout: null, removed: false, gone: true })
      expect(await signOutOnMachine(ctx, rec, via, { profileId: b })).toMatchObject({ ok: true, removed: true })
      expect(await prepareAccountFolder(ctx, rec, via, a, 'refresh', null)).toMatchObject({ ok: false, gone: true })
      // 2.1.3-beta.20 fix round (MAJOR-1): a folder another install made on
      // this login (its marker names that install) is named, never signed out
      // or removed, by Remove's sign-out, even when its id is on the list;
      // and a sign-in here does not make it over.
      const madeC = sshRun(`umask 077 && mkdir -p "${folderC}" && printf '%s' 'aicc-account 1 ${c} ${'e'.repeat(32)}' > "${folderC}/.aicc-account" && echo made`)
      expect(madeC.out.trim(), madeC.err).toBe('made')
      const listed = await signOutListOnMachine(ctx, rec, via, [c])
      note('sign-out-list-elsewhere', listed)
      expect(listed).toEqual({ ok: true, deviceGone: false, folders: [], left: [], elsewhere: [c], old: [] })
      expect(sshRun(`test -d "${folderC}" && echo there || echo gone`).out.trim()).toBe('there')
      expect(await prepareAccountFolder(ctx, rec, via, c, 'make', 'keep')).toMatchObject({ ok: false })
      expect((await readMachineAccounts(ctx, rec, via)).elsewhere).toEqual([c])
    } finally {
      // Whatever a failed step left: only the run's own folders, by their marker's name.
      for (const f of [folderA, folderB, folderC]) sshRun(`test -f "${f}/.aicc-account" && rm -rf -- "${f}"`)
      sshRun('rmdir -- "$HOME/.aicc/accounts" 2>/dev/null; true')
    }
  })

  // 2.1.3-beta.42 (ADR-068, #846): the user's own Codex settings of a machine reach an account's folder there, through the
  // app's own reads and account scripts in a real shell, on a stand-in Codex home of the run's own (never the user's
  // ~/.codex): both files read, composed by the one merge, written only over the file that was read.
  it('a stand-in Codex home\'s own settings reach an account folder there, written only over the file that was read (2.1.3-beta.42, #846)', async () => {
    const list = current ?? machines
    const rec = list.get(machine.did)!
    const tag = newNonce().slice(0, 8)
    const id = `acct-${tag}${newNonce().slice(0, 8)}`
    const home = `.aicc-e2e-${tag}`
    const ctx = { runner, installId: list.installId(), log: (x: string) => { sessionLog(x) } }
    const via = { ...CODEX_REMOTE_ACCOUNTS, links: { ...CODEX_REMOTE_ACCOUNTS.links, home }, profiles: async () => [{ id, name: 'E2E Codex' }] }
    const folder = accountFolder(rec, id)
    const theirs = `${rec.home}/${home}/config.toml`
    const mine = `${folder}/config.toml`
    const put = (file: string, text: string): void => {
      const r = sshRun(`umask 077 && cat > "${file}" && echo made`, Buffer.from(text))
      expect(r.out.trim(), r.err).toBe('made')
    }
    const there = (file: string): string => sshRun(`cat "${file}"`).out
    const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
    const plan = { via, options: { cwd: rec.home }, reads: [userSettingsReadOf(via)!, accountSettingsReadOf(via, rec, folder)!] } as unknown as RemoteLaunchPlan
    const compose = async () => {
      const got = await readHostForStart({ runner, machine: rec, installId: list.installId(), log: ctx.log }, plan, remoteSessionId(`e2e-cx-${tag}`))
      return accountSettingsMergeOf(via, rec, id, got.files, [])!
    }
    const textOf = (m: Awaited<ReturnType<typeof compose>>): string => {
      if ('refused' in m.merge || m.merge.text === null) throw new Error(`nothing was composed: ${JSON.stringify('refused' in m.merge ? m.merge.words : 'no change')}`)
      return m.merge.text
    }
    const write = (text: string, held: string) => prepareAccountFolder(ctx, rec, via, id, 'refresh', text, held)
    const changed = { ok: true, own: [], settingsChanged: true }
    try {
      expect(await prepareAccountFolder(ctx, rec, via, id, 'make', 'keep')).toEqual({ ok: true, own: [] })
      put(theirs, 'model = "e2e-model"\n')
      // No file of the account's: held is `-`, and the merge goes in.
      const first = await compose()
      expect(first.held).toBe('-')
      expect(textOf(first)).toContain('model = "e2e-model"')
      // The app's own last line, by its opening words: this file takes no other module of the app for it.
      expect(textOf(first)).toContain('# AI Code Conductor: from your own Codex settings.')
      expect(await write(textOf(first), first.held)).toEqual({ ok: true, own: [] })
      expect(there(mine)).toBe(textOf(first))
      // `-` again is refused now that the file is there.
      expect(await write('x = 1\n', '-')).toEqual(changed)
      expect(there(mine)).toBe(textOf(first))
      // The account's own value wins, the user's other key comes in, written over the bytes read; a file changed after the
      // read is left as it is.
      put(mine, 'model = "own"\n')
      put(theirs, 'model = "e2e-model"\nhide_agent_reasoning = true\n')
      const second = await compose()
      expect(second.held).toBe(sha('model = "own"\n'))
      put(mine, 'model = "changed"\n')
      expect(await write(textOf(second), second.held)).toEqual(changed)
      expect(there(mine)).toBe('model = "changed"\n')
      const third = await compose()
      expect(await write(textOf(third), third.held)).toEqual({ ok: true, own: [] })
      expect(there(mine)).toBe(textOf(third))
      expect(textOf(third)).toContain('model = "changed"')
      expect(textOf(third)).toContain('hide_agent_reasoning = true')
      // A link where the file goes is never written through, whatever it was read as.
      expect(sshRun(`rm -f -- "${mine}" && printf x > "${folder}/e2e-other" && ln -s "${folder}/e2e-other" "${mine}" && echo made`).out.trim()).toBe('made')
      expect(await write('y = 2\n', sha('x'))).toEqual(changed)
      expect(sshRun(`test -L "${mine}" && cat "${folder}/e2e-other"`).out).toBe('x')
      // A user's file that is there and cannot be opened is not taken for none.
      expect(sshRun(`rm -f -- "${mine}" && chmod 000 "${theirs}" && echo done`).out.trim()).toBe('done')
      const closed = await compose()
      expect('refused' in closed.merge && closed.merge.refused).toEqual({ file: 'user', why: 'unreadable' })
      // No staged file is left beside it.
      expect(sshRun(`ls -A "${folder}"`).out).not.toContain('.config.toml.')
    } finally {
      // Only the run's own folders: the account's by its marker's name, the stand-in home by the run's tag.
      sshRun(`test -f "${folder}/.aicc-account" && rm -rf -- "${folder}"`)
      sshRun(`chmod -R u+rw "\${HOME:?}/${home}" 2>/dev/null; rm -rf -- "\${HOME:?}/${home}"`)
      sshRun('rmdir -- "$HOME/.aicc/accounts" 2>/dev/null; true')
    }
  })

  // 2.1.3-beta.21 (phase 4; ADR-032; helper protocol section 15, capability
  // paste; probe PH1 on this host). The CI line: a helper tab's picture goes
  // into its session folder on the host by file.put, is read back there by
  // its hash (the folder 0700, the file 0600), replaces the one before it, and
  // is gone after the tab's end. PH1, on a link of the test's own to a holder
  // of its own: the caps (the session's 100 MiB, read from the host's own
  // folder, included) and the refused names come before a byte, a bad hash
  // and a stalled upload (the build the installers carry, 30 s) leave
  // nothing, and the holder's end removes the folder.
  it('a picture into a tab\'s session folder on the host by file.put: read back by its hash and gone after the end; the caps, a bad hash and a stalled upload leave nothing (2.1.3-beta.21, probe PH1)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
    // The machine as its list holds it now (the update case's Check put the other build there).
    const list = current ?? machines
    const rec = list.get(machine.did)!
    const m: RemoteMachineRecord = { ...rec, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-tab-paste'
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, remoteSessionId(id), 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: list.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
    const pictures = `${plan.helper.folder}/paste`
    let out = ''
    pty.onData((x) => { out += x })
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      const png = pictureBytes(PNG_HEAD, 200_000)
      const first = await pty.putPicture(png, 'png')
      expect(first.sha256).toBe(sha(png))
      // This check presses no key: end the picture's turn so the next put is not refused as taken.
      first.press.done()
      if (KEEPS_NAMES) {
        const read = sshRun(`${TOOLS.sha256} "${pictures}/${first.name}" | cut -d' ' -f1; ${TOOLS.modeAndUid} "${pictures}" "${pictures}/${first.name}"; id -u`).out.trim().split('\n')
        note('paste-tab-read', read)
        const uid = read.pop()
        expect(read).toEqual([sha(png), `700 ${uid}`, `600 ${uid}`])
      } else {
        // A Mac: stored, and the folder is empty (the picture has no name).
        expect(sshRun(`ls -A "${pictures}"`).out.trim()).toBe('')
      }
      const jpg = pictureBytes(JPEG_HEAD, 5_000)
      const second = await pty.putPicture(jpg, 'jpg')
      expect(sshRun(`ls -A "${pictures}"`).out.trim().split('\n').filter(Boolean)).toEqual(KEEPS_NAMES ? [second.name] : [])
      // Nothing was typed into the session for either.
      expect(out).not.toContain('echo:')
      note('paste-tab', { first, second })
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')

    // PH1: a holder of the test's own (no session files), on a link of its own.
    const sid = remoteSessionId('e2e-ph1')
    const own = remoteHelperCommands(rec, sid)
    const ph1Pictures = `${own.folder}/paste`
    const values = (n: string, ...rest: string[]) => [n, rec.did, list.installId(), rec.helper.folder, rec.helper.sha256, ...rest]
    const holdNonce = newNonce()
    const held = await runScript(runner, target, 'hold', values(holdNonce, sid, holderLabel('e2e-ph1'), 'away'))
    const line = afterHashLine(held.stdout, holdNonce).split(/\r?\n/).find((l) => l.startsWith('{'))
    expect(line, held.stderr).toBeDefined()
    const record = readRecord(JSON.parse(line!), 'unix')
    expect(record?.session).toBe(sid)
    const bridgeNonce = newNonce()
    const opened = await openScriptStream(runner, target, 'bridge', values(bridgeNonce, sid), bridgeNonce, 30_000)
    let conn: HolderConnection | undefined
    const ls = () => sshRun(`ls -A "${ph1Pictures}" 2>/dev/null`).out.trim().split('\n').filter(Boolean)
    const ph1: Record<string, unknown> = {}
    try {
      conn = await HolderConnection.open({ record: record!, os: 'unix', checkEndpointFolder: () => null, openStream: async () => opened.stream, helloTimeoutMs: 20_000, replyTimeoutMs: 60_000, paste: true })
      expect([conn.hello.caps.includes('paste'), conn.paste]).toEqual([true, true])
      await conn.request({ t: 'term.launch', argv: [`${d}/aicc-fake-cli`], cwd: machine.home, env: { PATH: '/usr/bin:/bin', HOME: machine.home }, cols: 80, rows: 24 })
      await conn.request({ t: 'term.attach', from: 0 })
      const data = pictureBytes(PNG_HEAD, 150_000)
      // What the folder holds after the first picture was stored: it, on
      // Windows and Linux; nothing on a Mac.
      const kept = KEEPS_NAMES ? ['paste-1.png'] : []
      // The caps and the names: each refused before a byte, the link stays.
      const refused: string[] = []
      for (const [name, size, code] of [['paste-01.png', 10, 'bad-field'], ['../paste-1.png', 10, 'bad-field'], ['paste-1.gif', 10, 'bad-field'], ['paste-1.png', 0, 'bad-field'], ['paste-1.png', PASTE_PICTURE_MAX + 1, 'too-large']] as const) {
        await expect(conn.request({ t: 'file.put', name, size, sha256: sha(data) }), `${name} ${size}`).rejects.toMatchObject({ code })
        refused.push(`${name} ${size} ${code}`)
      }
      ph1.caps = refused
      // A round trip: stored, and read back on the host by its hash.
      const stored = await conn.putFile('paste-1.png', data)
      expect(stored.sha256).toBe(sha(data))
      if (KEEPS_NAMES) expect(sshRun(`${TOOLS.sha256} "${ph1Pictures}/paste-1.png" | cut -d' ' -f1`).out.trim()).toBe(sha(data))
      ph1.roundTrip = stored.sha256
      // The session's 100 MiB, which the holder reads from its own folder on
      // the host: a sparse file there makes what it holds, with one more
      // picture of this size, one byte over. Refused before a byte, with no
      // partial file and no picture left; then the file goes.
      expect(ls()).toEqual(kept)
      // (A Mac keeps nothing in the folder, so it has no sum to cap.)
      if (KEEPS_NAMES) {
        const filler = PASTE_SESSION_MAX - 2 * data.length + 1
        expect(sshRun(`truncate -s ${filler} "${ph1Pictures}/paste-9.png" && echo made`).out.trim()).toBe('made')
        await expect(conn.request({ t: 'file.put', name: 'paste-4.png', size: data.length, sha256: sha(data) })).rejects.toMatchObject({ code: 'too-large' })
        const atCap = ls()
        expect(atCap).toEqual(['paste-1.png', 'paste-9.png'])
        expect(sshRun(`rm -f -- "${ph1Pictures}/paste-9.png" && echo gone`).out.trim()).toBe('gone')
        ph1.sessionCap = { filler, refused: 'too-large', left: atCap }
      }
      expect(ls()).toEqual(kept)
      // A bad hash: refused after the last byte, nothing new kept.
      const bad = conn.request({ t: 'file.put', name: 'paste-2.png', size: data.length, sha256: '0'.repeat(64) })
      for (let at = 0; at < data.length; at += 65536) opened.stream.write(encodeRawFrame(data.subarray(at, at + 65536), PASTE_CHANNEL))
      await expect(bad).rejects.toMatchObject({ code: 'bad-field' })
      expect(ls()).toEqual(kept)
      ph1.badHash = ls()
      // A stalled upload: timeout once its chunk wait passed, nothing new kept.
      const started = Date.now()
      const stall = conn.request({ t: 'file.put', name: 'paste-3.png', size: data.length, sha256: sha(data) })
      opened.stream.write(encodeRawFrame(data.subarray(0, 1000), PASTE_CHANNEL))
      await expect(stall).rejects.toMatchObject({ code: 'timeout' })
      const waited = Date.now() - started
      ph1.stall = { waitedMs: waited, left: ls() }
      expect(waited).toBeGreaterThanOrEqual(PASTE_CHUNK_WAIT_MS - 2_000)
      expect(ls()).toEqual(kept)
      // The holder's end removes the folder.
      await conn.request({ t: 'term.end' })
      await untilHost('PH1\'s picture folder to go', `test -e "${ph1Pictures}" && echo there || echo gone`, 'gone')
      ph1.removedAtEnd = true
    } finally {
      note('ph1', ph1)
      // A step that failed before the end: the holder is ended here, so nothing of it is left.
      if (!ph1.removedAtEnd) await conn?.request({ t: 'term.end' }).catch(() => undefined)
      conn?.close()
      opened.stream.destroy()
      // Its session folder, which its holder made for the picture, goes as a tab's does.
      const un = newNonce()
      await runScript(runner, target, 'unsession', [un, rec.did, list.installId(), sid]).catch(() => undefined)
    }
    await untilHost('PH1\'s session folder to go', `test -e "${own.folder}" && echo there || echo gone`, 'gone')
  })

  // 2.1.3-beta.42 (lane MACP41 stages 5 and 6, issue #813): the Linux holder's part of the picture request, which it offers from stage 6, so
  // the app asks for it and writes no script of its own. A Claude tab of the app's own is given the stand-in's two scripts in its session
  // folder on this host by the holder (the app's `files` exec writes none), and a launch of the test's own that names `pictures` is given
  // them the same way: the same bytes (a session id apart), the same real tools found, the same modes. A picture put into that session is
  // served through them by the helper's own `clip` mode. The real tools: where this host has no `xclip` or `wl-paste` and sudo runs with
  // no password (always on the CI runner, as the project-file test above), the test puts a program of that name in /usr/local/bin first,
  // which the holder's own search path finds, and removes it when the test ends; so both launches name `--real` and the comparison covers
  // it. On a host where sudo does not run it covers what the host has (the reading `holder-standin` says which). Linux legs only: the other
  // systems' parts are tested above and in the helper's own tests, so the test is not registered on the other legs, which then count what
  // they ran (not a test that returned at once, and not a skipped one: the job's gate, scripts/ci/vitest-ran.mjs, fails a report in which a
  // test did not pass, and a skipped one did not). What this does not show: a real Claude Code or Codex reading a picture through the
  // holder's scripts (the paste check, tests/live/remote-paste.live.ts, does).
  if (LEG.os !== 'Linux') note('holder-standin', 'not registered: not a Linux leg')
  else it('the Linux holder writes the stand-in\'s scripts from a launch\'s pictures, for the app\'s own tab and a launch of the test\'s own alike, and they serve a picture put by file.put (lane MACP41 stage 6)', async () => {
    const d = remoteFakeDir
    expect(d).toMatch(/aicc-e2e\./)
    const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
    const list = current ?? machines
    const rec = list.get(machine.did)!
    const TOOL_NAMES = ['xclip', 'wl-paste']
    // A real program of each name, put in /usr/local/bin for this test where the host has none and sudo runs with no password.
    const sudo = sshRun('sudo -n true >/dev/null 2>&1 && echo yes || echo no').out.trim() === 'yes'
    if (onRunner()) expect(sudo, 'sudo with no password on the CI runner').toBe(true)
    const installed: string[] = []
    onTestFinished(() => { for (const tool of installed) sshRun(`sudo -n rm -f /usr/local/bin/${tool}`) })
    if (sudo && onRunner()) {
      for (const tool of TOOL_NAMES) {
        if (sshRun(`command -v ${tool} >/dev/null 2>&1 && echo yes || echo no`).out.trim() === 'yes') continue
        installed.push(tool)
        const made = sshRun(`printf '#!/bin/sh\\necho real\\n' | sudo -n tee /usr/local/bin/${tool} >/dev/null && sudo -n chmod 755 /usr/local/bin/${tool} && echo made`)
        expect(made.out.trim(), made.err).toBe('made')
      }
    }
    // What the host's own search finds, which both writers must name: a path, or nothing.
    const real: Record<string, string> = {}
    for (const tool of TOOL_NAMES) real[tool] = sshRun(`command -v ${tool} || true`).out.trim()
    if (onRunner()) for (const tool of TOOL_NAMES) expect(real[tool], `a real ${tool} on the CI runner's search path`).toMatch(/^\/.*\/[^/]+$/)
    // The app's: a Claude tab, whose scripts its holder wrote (the app's `files` exec writes none), read while it is up.
    const m: RemoteMachineRecord = { ...rec, claudePath: `${d}/aicc-fake-cli`, check: { at: Date.now(), ok: true } }
    const id = 'e2e-tab-standin'
    const appSid = remoteSessionId(id)
    inUse = 1
    const plan = remoteLaunchOf(claudeRemoteLaunch, m, { model: 'e2e-model' }, null, () => true, appSid, 100, 30, true)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: m, installId: list.installId(), runner, spec: plan.spec, plan, signals, log: sessionLog })
    let out = ''
    pty.onData((x) => { out += x })
    const app: Record<string, string> = {}
    const appModes: string[] = []
    try {
      await until('the fake CLI\'s banner', () => out.includes('FAKE-CLI READY'))
      for (const tool of TOOL_NAMES) app[tool] = sshRun(`cat "${plan.helper.folder}/bin/${tool}"`).out
      appModes.push(...sshRun(`${TOOLS.modeAndUid} "${plan.helper.folder}/bin" "${plan.helper.folder}/bin/xclip" "${plan.helper.folder}/bin/wl-paste"; id -u`).out.trim().split('\n'))
    } finally {
      pty.kill()
      await pty.ended
      inUse = 0
    }
    await untilHost('the holder to end', `pgrep -f -- "--store $HOME/[.]aicc/${machine.did}/store" | wc -l`, '0')
    await untilHost('its folder to go', `test -e "${plan.helper.folder}" && echo there || echo gone`, 'gone')
    for (const tool of TOOL_NAMES) expect(app[tool], tool).toMatch(new RegExp(`^#!/bin/sh\\nexec '[^']+' clip --store '[^']+' --session '${appSid}' --as ${tool}( --real '[^']+')? -- "\\$@"\\n$`))
    // With a real tool on the host the app's script names the one the host's search finds.
    for (const tool of TOOL_NAMES) expect(app[tool].includes(` --real '${real[tool]}' -- `), `${tool}: the app's script and the real tool ${real[tool] || '(none)'}`).toBe(real[tool] !== '')

    // The holder's: a holder of the test's own (no session files) given a launch that names `pictures`.
    const sid = remoteSessionId('e2e-ph5')
    const own = remoteHelperCommands(rec, sid)
    const values = (n: string, ...more: string[]) => [n, rec.did, list.installId(), rec.helper.folder, rec.helper.sha256, ...more]
    const holdNonce = newNonce()
    const held = await runScript(runner, target, 'hold', values(holdNonce, sid, holderLabel('e2e-ph5'), 'away'))
    const line = afterHashLine(held.stdout, holdNonce).split(/\r?\n/).find((l) => l.startsWith('{'))
    expect(line, held.stderr).toBeDefined()
    const record = readRecord(JSON.parse(line!), 'unix')
    expect(record?.session).toBe(sid)
    const bridgeNonce = newNonce()
    const opened = await openScriptStream(runner, target, 'bridge', values(bridgeNonce, sid), bridgeNonce, 30_000)
    let conn: HolderConnection | undefined
    const ph5: Record<string, unknown> = {}
    try {
      conn = await HolderConnection.open({ record: record!, os: 'unix', checkEndpointFolder: () => null, openStream: async () => opened.stream, helloTimeoutMs: 20_000, replyTimeoutMs: 60_000, paste: true })
      // Offered from stage 6, in place of `wayland`: the app's rule (a tab asks for what the holder offers) gives the Linux tab the one request.
      expect([conn.hello.caps.includes('picture'), conn.picture, conn.hello.caps.includes('wayland')]).toEqual([true, true, false])
      await conn.request({ t: 'term.launch', argv: [`${d}/aicc-fake-cli`], cwd: machine.home, env: { PATH: '/usr/bin:/bin', HOME: machine.home }, cols: 80, rows: 24, pictures: 'programs' })
      await conn.request({ t: 'term.attach', from: 0 })
      const bin = `${own.folder}/bin`
      const holder: Record<string, string> = {}
      for (const tool of TOOL_NAMES) holder[tool] = sshRun(`cat "${bin}/${tool}"`).out
      const modes = sshRun(`${TOOLS.modeAndUid} "${bin}" "${bin}/xclip" "${bin}/wl-paste"; id -u; ls -A "${bin}"`).out.trim().split('\n')
      const uid = modes[3]
      expect(modes.slice(0, 3), 'bin and each script: 0700, the user\'s own').toEqual([`700 ${uid}`, `700 ${uid}`, `700 ${uid}`])
      expect(modes.slice(4).sort(), 'nothing else in bin').toEqual(['wl-paste', 'xclip'])
      expect(appModes, 'the app\'s own tab\'s folder and scripts: the same modes and owner').toEqual(modes.slice(0, 4))
      // The same bytes, a session id apart, and the same real tool named, or none where the host has none.
      for (const tool of TOOL_NAMES) expect(holder[tool].split(sid).join('SID'), tool).toBe(app[tool].split(appSid).join('SID'))
      for (const tool of TOOL_NAMES) expect(holder[tool].includes(` --real '${real[tool]}' -- `), `${tool}: the holder's script and the real tool ${real[tool] || '(none)'}`).toBe(real[tool] !== '')
      ph5.same = TOOL_NAMES.map((t) => holder[t].split('\n')[1])
      ph5.real = { found: real, put: installed, covered: TOOL_NAMES.every((t) => real[t] !== '') }
      // A picture put into that session is served through the holder's scripts by the helper's clip mode.
      const data = pictureBytes(PNG_HEAD, 120_000)
      const stored = await conn.putFile('paste-1.png', data)
      expect(stored.sha256).toBe(sha(data))
      const types = sshRun(`PATH="${bin}:$PATH" xclip -selection clipboard -o -t TARGETS; echo "exit $?"; PATH="${bin}:$PATH" wl-paste --list-types; echo "exit $?"`).out
      expect(types).toBe('image/png\nexit 0\nimage/png\nexit 0\n')
      const read = sshRun(`PATH="${bin}:$PATH" xclip -selection clipboard -o -t image/png | ${TOOLS.sha256} | cut -d' ' -f1; PATH="${bin}:$PATH" wl-paste --type image/png --no-newline | ${TOOLS.sha256} | cut -d' ' -f1`).out.trim().split('\n')
      expect(read).toEqual([sha(data), sha(data)])
      ph5.served = { types: types.trim().split('\n'), sha256: read[0] }
      // The holder's end removes the pictures; `bin` goes with the session folder, by the app's own `unsession` (below): one owner.
      await conn.request({ t: 'term.end' })
      await untilHost('PH5\'s picture folder to go', `test -e "${own.folder}/paste" && echo there || echo gone`, 'gone')
      ph5.removedAtEnd = true
    } finally {
      note('holder-standin', ph5)
      if (!ph5.removedAtEnd) await conn?.request({ t: 'term.end' }).catch(() => undefined)
      conn?.close()
      opened.stream.destroy()
      const un = newNonce()
      await runScript(runner, target, 'unsession', [un, rec.did, list.installId(), sid]).catch(() => undefined)
    }
    await untilHost('PH5\'s session folder to go', `test -e "${own.folder}" && echo there || echo gone`, 'gone')
  })

  // 2.1.3-beta.43 (ADR-061; helper protocol section 15, capability hook-http).
  // The tool events port is for the app's own computer: a holder on this host
  // is started by the app's script without --hook-port, so it refuses
  // hook.listen and listens on no TCP port.
  it('a holder on this host refuses hook.listen and opens no TCP port (2.1.3-beta.43, ADR-061)', async () => {
    const list = current ?? machines
    const rec = list.get(machine.did)!
    const sid = remoteSessionId('e2e-port')
    const values = (n: string, ...rest: string[]) => [n, rec.did, list.installId(), rec.helper.folder, rec.helper.sha256, ...rest]
    const holdNonce = newNonce()
    const held = await runScript(runner, target, 'hold', values(holdNonce, sid, holderLabel('e2e-port'), 'away'))
    const line = afterHashLine(held.stdout, holdNonce).split(/\r?\n/).find((l) => l.startsWith('{'))
    expect(line, held.stderr).toBeDefined()
    const record = readRecord(JSON.parse(line!), 'unix')!
    const pid = Number(record.pid)
    expect(pid).toBeGreaterThan(1)
    const bridgeNonce = newNonce()
    const opened = await openScriptStream(runner, target, 'bridge', values(bridgeNonce, sid), bridgeNonce, 30_000)
    try {
      const asked = await askHookListen(opened.stream)
      expect(asked.caps).toContain('hook-http')
      expect(asked.answer).toMatchObject({ t: 'error', re: 2, code: 'bad-field' })
      // The holder's own sockets, and how many of them are listening on TCP.
      // The first number is the control: the listing does see its sockets.
      const counted = sshRun(TOOLS.tcpListening(pid))
      const [sockets, listening] = counted.out.trim().split('\n').map((n) => Number(n.trim()))
      note('hook-port', { answer: asked.answer, sockets, listening })
      expect(sockets, counted.err).toBeGreaterThan(0)
      expect(listening).toBe(0)
    } finally {
      opened.stream.write(encodeJsonFrame({ t: 'term.end', id: 4 }))
      await untilHost('the holder to end', `kill -0 ${pid} 2>/dev/null && echo there || echo gone`, 'gone')
      opened.stream.destroy()
      const un = newNonce()
      await runScript(runner, target, 'unsession', [un, rec.did, list.installId(), sid]).catch(() => undefined)
    }
  })

  // 2.1.3-beta.44 (helper protocol section 15, capability conversation, helper
  // 0.7.0): a held session's own conversation files on this host.
  it('a held session\'s own conversation files: listed and read, a file that grows, is cut, is replaced, is a link or is another user\'s (2.1.3-beta.44)', async () => {
    expect(remoteFakeDir).toMatch(/aicc-e2e\./)
    const list = current ?? machines
    const sudo = sshRun('sudo -n true >/dev/null 2>&1 && echo yes || echo no').out.trim() === 'yes'
    if (onRunner()) expect(sudo, 'sudo with no password on the CI runner').toBe(true)
    note('conversation-files', await checkConversationFiles({ runner, target, rec: list.get(machine.did)!, installId: list.installId(), sh: sshRun, dir: remoteFakeDir, sudo }))
  })

  it('Remove takes it away: nothing of the run is left under ~/.aicc, and no helper process', async () => {
    // Through the list whose record names the helper folder there now (the
    // update case's second Check removed the first build's), so Remove's
    // list-then-remove runs with a helper on the host.
    const list = current ?? machines
    const held = list.get(machine.did)!.helper.folder
    expect(sshRun(`D=${machine.did}; test -f "$HOME/.aicc/$D/helper/${held}/aicc-helper" && echo there || echo gone`).out.trim()).toBe('there')
    const r = await list.remove(machine.did)
    note('remove', r)
    expect(r.ok, r.message).toBe(true)
    // pgrep -f reads every process's command line: with the device folder's
    // path written out in the command, the shell running it on the host
    // matched, and so did this test's own ssh client when the host is this
    // machine (the CI job's localhost sshd; run 45336427954's reading lists
    // both). Kept as a reading, not a check, so the record shows such a match.
    note('self-match', sshRun(`${TOOLS.processList} -- "[.]aicc/${machine.did}"; test -e "$HOME/.aicc/${machine.did}" || true`).out)
    // So the device id is given as $D: this check's own command line never
    // holds ".aicc/<did>", and the processes it lists are the run's own.
    const left = sshRun(`D=${machine.did}; ls -A "$HOME/.aicc" 2>/dev/null | wc -l; test -e "$HOME/.aicc/$D" && echo there || echo gone; ${TOOLS.processList} -- "[.]aicc/$D" || true`)
    note('left', left.out)
    // As many entries in ~/.aicc as before the run (none on a fresh account), the device folder gone, no process of the run.
    const [count, gone, ...procs] = left.out.trim().split('\n').map((l) => l.trim())
    expect([count, gone, procs]).toEqual([aiccBefore, 'gone', []])
    // The holders' run folder (/tmp/aicc-<uid>, made by Add's self-test): Remove
    // takes it away when it is empty, so a run that made it leaves none (vm:A2's
    // reading: it stayed, empty, after Remove). One that was there before the
    // run may hold another session's socket and is not checked.
    const runDirAfter = sshRun('test -e "/tmp/aicc-$(id -u)" && echo there || echo gone').out.trim()
    note('run-dir-after', runDirAfter)
    if (runDirBefore === 'absent') expect(runDirAfter).toBe('gone')
  })
})
